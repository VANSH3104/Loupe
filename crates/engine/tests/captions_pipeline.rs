use ai_editor_engine::captions::{
    caption_ai_tool_catalog, execute_caption_ai_tool, export_srt, export_vtt, layout_for_language,
    retime_translated_sentence, segment_words_into_lines, segment_words_into_sentences,
    AsrBackend, AudioExtractor, CancellationToken, CaptionAiToolCall, CaptionTrack, EnergyVad,
    ExportFormat, GlossaryEntry, MockAsrBackend, MockAudioExtractor, MockTranslator, ScriptKind,
    SegmenterConfig, Sentence, StrictJsonTranslator, TranslationItem, TranslationRequest,
    TranslationTone, Vad, Word,
};
use ai_editor_engine::{AgentResponse, Executor, RawOpCall, Timeline};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll, RawWaker, RawWakerVTable, Waker};

/// Minimal single-thread block_on helper so async trait tests run with zero external runtime crates.
fn block_on<F: Future>(fut: F) -> F::Output {
    fn raw_waker() -> RawWaker {
        fn no_op(_: *const ()) {}
        fn clone(_: *const ()) -> RawWaker {
            raw_waker()
        }
        static VTABLE: RawWakerVTable = RawWakerVTable::new(clone, no_op, no_op, no_op);
        RawWaker::new(std::ptr::null(), &VTABLE)
    }
    let waker = unsafe { Waker::from_raw(raw_waker()) };
    let mut cx = Context::from_waker(&waker);
    let mut pinned = Box::pin(fut);
    loop {
        match Pin::as_mut(&mut pinned).poll(&mut cx) {
            Poll::Ready(val) => return val,
            Poll::Pending => std::thread::yield_now(),
        }
    }
}

fn w(text: &str, start: f64, end: f64) -> Word {
    Word {
        text: text.to_string(),
        start,
        end,
        confidence: 0.96,
    }
}

#[test]
fn test_segmenter_punctuation_pauses_and_orphan_prevention() {
    let words = vec![
        w("Welcome", 0.0, 0.4),
        w("to", 0.42, 0.55),
        w("the", 0.57, 0.7),
        w("studio.", 0.72, 1.15),
        // Pause > 0.65s triggers a new sentence even without punctuation
        w("Today", 2.1, 2.5),
        w("we", 2.55, 2.7),
        w("build", 2.75, 3.0),
        w("offline", 3.05, 3.45),
        w("captions", 3.5, 3.95),
        w("for", 4.0, 4.15),
        w("creators", 4.2, 4.7),
        w("everywhere.", 4.75, 5.2),
    ];

    let cfg = SegmenterConfig::default();
    let sentences = segment_words_into_sentences(&words, &cfg, 1);
    assert_eq!(sentences.len(), 2);
    assert_eq!(sentences[0].id, 1);
    assert_eq!(sentences[1].id, 2);

    let lines = segment_words_into_lines(&words, "en", &cfg);
    assert!(!lines.is_empty());
    // Ensure no 1-word orphan line inside multi-line blocks
    for (block, _, _) in &lines {
        for subline in block.lines() {
            let word_count = subline.split_whitespace().count();
            if block.lines().count() > 1 {
                assert!(word_count >= 2, "Found orphan line in block: {block:?}");
            }
        }
    }
}

#[test]
fn test_segmenter_cjk_layout_limits() {
    let layout = layout_for_language("ja");
    assert_eq!(layout.script, ScriptKind::Cjk);
    assert!(layout.allow_char_wrap);
    assert_eq!(layout.max_chars_per_line, 18);

    let ar = layout_for_language("ar");
    assert!(ar.rtl);
    assert_eq!(ar.script, ScriptKind::Arabic);

    let hi = layout_for_language("hi");
    assert_eq!(hi.script, ScriptKind::Devanagari);
    assert!(hi.font_fallbacks.iter().any(|f| f.contains("Devanagari")));
}

#[test]
fn test_retimer_proportional_split_and_bounds() {
    let sent = Sentence {
        id: 1,
        start: 1.0,
        end: 6.0,
        words: vec![w("Long", 1.0, 2.0), w("sentence.", 2.0, 6.0)],
        speaker: None,
        language: None,
    };
    let cfg = SegmenterConfig::for_language("ja");
    let lines = retime_translated_sentence(
        &sent,
        "これはとても長い日本語の翻訳テスト文章です。正しく複数の字幕ブロックに分割されてタイミングが調整されます。",
        "ja",
        false,
        &cfg,
    );
    assert!(lines.len() >= 2);
    let mut prev_end = sent.start;
    for l in &lines {
        assert!(l.start >= prev_end - 1e-6);
        assert!(l.end <= sent.end + 1e-6);
        assert!(l.end - l.start >= cfg.min_line_duration_sec - 1e-6);
        prev_end = l.end;
    }
    assert!((lines.last().unwrap().end - sent.end).abs() < 1e-6);
}

#[test]
fn test_translator_validation_retry_and_fallback() {
    let items = vec![
        TranslationItem {
            sentence_id: 1,
            text: "Hello world.".into(),
            prev_context: None,
            next_context: Some("Next line.".into()),
        },
        TranslationItem {
            sentence_id: 2,
            text: "Next line.".into(),
            prev_context: Some("Hello world.".into()),
            next_context: None,
        },
    ];

    let mut drop_once = HashSet::new();
    drop_once.insert(2);
    let mut map = HashMap::new();
    map.insert(("hi".into(), 1), "नमस्ते दुनिया।".into());
    map.insert(("hi".into(), 2), "अगली पंक्ति।".into());

    let translator = StrictJsonTranslator::new(MockTranslator {
        map,
        drop_ids_once: drop_once,
    });
    let req = TranslationRequest {
        source_language: "en".into(),
        target_language: "hi".into(),
        items: items.clone(),
        glossary: vec![GlossaryEntry {
            source: "Studio".into(),
            target: "Studio".into(),
        }],
        tone: TranslationTone::Natural,
        strict_retry: false,
    };

    let cancel = CancellationToken::new();
    let repaired = block_on(translator.translate_with_repair(&req, &cancel)).unwrap();
    assert_eq!(repaired.len(), 2);
    assert!(!repaired[0].flagged);
    assert!(!repaired[1].flagged);
    assert_eq!(repaired[1].text, "अगली पंक्ति।");

    // Verify validate_batch catches missing, empty, and extra IDs.
    let bad_missing = ai_editor_engine::captions::TranslationBatchInput {
        translations: HashMap::from([(1, "नमस्ते".into())]),
    };
    assert!(StrictJsonTranslator::<MockTranslator>::validate_batch(&items, &bad_missing, "hi").is_err());

    let bad_empty = ai_editor_engine::captions::TranslationBatchInput {
        translations: HashMap::from([(1, "  ".into()), (2, "ठीक".into())]),
    };
    assert!(StrictJsonTranslator::<MockTranslator>::validate_batch(&items, &bad_empty, "hi").is_err());

    let bad_extra = ai_editor_engine::captions::TranslationBatchInput {
        translations: HashMap::from([(1, "एक".into()), (2, "दो".into()), (99, "extra".into())]),
    };
    assert!(StrictJsonTranslator::<MockTranslator>::validate_batch(&items, &bad_extra, "hi").is_err());
}

#[test]
fn test_golden_srt_and_vtt_output() {
    let track = CaptionTrack {
        language: "en".into(),
        transcript_id: 1,
        lines: vec![
            ai_editor_engine::captions::CaptionLine {
                sentence_id: 1,
                text: "Hello world.".into(),
                start: 0.5,
                end: 2.25,
                flagged: false,
            },
            ai_editor_engine::captions::CaptionLine {
                sentence_id: 2,
                text: "Second line.".into(),
                start: 2.5,
                end: 4.0,
                flagged: false,
            },
        ],
        style_preset: "bold-pop".into(),
        stale: false,
        bilingual_with: None,
        karaoke: false,
    };

    let expected_srt = "\
1
00:00:00,500 --> 00:00:02,250
Hello world.

2
00:00:02,500 --> 00:00:04,000
Second line.
";
    assert_eq!(export_srt(&track), expected_srt);

    let expected_vtt = "\
WEBVTT

00:00:00.500 --> 00:00:02.250
Hello world.

00:00:02.500 --> 00:00:04.000
Second line.
";
    assert_eq!(export_vtt(&track), expected_vtt);
}

#[test]
fn test_end_to_end_pipeline_mock_asr_to_hindi_and_japanese_srt_plus_undo() {
    let cancel = CancellationToken::new();
    let extractor = MockAudioExtractor {
        sample_rate: 16_000,
        duration_sec: 6.0,
    };
    let clip_id = "clip_1".to_string();
    let audio = block_on(extractor.extract(&clip_id, "fixture.mp4", 0.0, 6.0, 0.0, 1.0, &cancel))
        .unwrap();

    let vad = EnergyVad::default();
    let regions = vad.detect_speech(&audio).unwrap();
    assert!(!regions.is_empty());

    let asr = MockAsrBackend {
        detected_language: "en".into(),
        words: vec![
            w("Welcome", 0.2, 0.7),
            w("to", 0.75, 0.9),
            w("Loupe.", 0.95, 1.5),
            w("Edit", 2.2, 2.7),
            w("faster", 2.75, 3.2),
            w("offline.", 3.25, 3.9),
        ],
    };
    let (lang, words) = block_on(asr.transcribe(&audio, &regions, None, &cancel, None)).unwrap();
    assert_eq!(lang, "en");

    let sentences = segment_words_into_sentences(&words, &SegmenterConfig::default(), 1);
    assert_eq!(sentences.len(), 2);

    let mut tl = Timeline::new();

    // 1. Commit master transcript + source track via Op
    Executor::apply_plan(
        &mut tl,
        AgentResponse {
            ops: vec![RawOpCall {
                name: "generate_transcript".into(),
                args: json!({
                    "clip": clip_id,
                    "language": "en",
                    "sentences": sentences,
                    "style_preset": "bold-pop"
                }),
            }],
            message: None,
        },
    )
    .unwrap();
    assert_eq!(tl.transcripts.len(), 1);
    assert_eq!(tl.caption_tracks.len(), 1);

    // 2. Translate into Hindi & Japanese via Ops
    let hi_map = HashMap::from([
        (1_u64, "लूप में आपका स्वागत है।".to_string()),
        (2_u64, "ऑफ़लाइन तेज़ी से संपादित करें।".to_string()),
    ]);
    let ja_map = HashMap::from([
        (1_u64, "Loupeへようこそ。".to_string()),
        (2_u64, "オフラインで高速編集。".to_string()),
    ]);

    Executor::apply_plan(
        &mut tl,
        AgentResponse {
            ops: vec![
                RawOpCall {
                    name: "translate_track".into(),
                    args: json!({
                        "transcript_id": 1,
                        "target_language": "hi",
                        "style_preset": "classic-bottom",
                        "translated_sentences": hi_map
                    }),
                },
                RawOpCall {
                    name: "translate_track".into(),
                    args: json!({
                        "transcript_id": 1,
                        "target_language": "ja",
                        "style_preset": "classic-bottom",
                        "translated_sentences": ja_map
                    }),
                },
            ],
            message: None,
        },
    )
    .unwrap();

    // 3. Edit master sentence -> marks dependent tracks stale, and undo restores cleanly
    let edit_res = Executor::apply_plan(
        &mut tl,
        AgentResponse {
            ops: vec![RawOpCall {
                name: "edit_sentence".into(),
                args: json!({
                    "transcript_id": 1,
                    "sentence_id": 1,
                    "new_text": "Welcome to Loupe Studio."
                }),
            }],
            message: None,
        },
    )
    .unwrap();
    assert!(tl.caption_tracks.iter().all(|c| c.stale));
    for inv in edit_res.undo_stack.into_iter().rev() {
        inv.undo(&mut tl).unwrap();
    }
    assert!(tl.caption_tracks.iter().all(|c| !c.stale));

    // 4. Export Hindi & Japanese SRT and assert monotonic non-overlapping timestamps
    for lang_code in ["hi", "ja"] {
        Executor::apply_plan(
            &mut tl,
            AgentResponse {
                ops: vec![RawOpCall {
                    name: "export_captions".into(),
                    args: json!({ "track": lang_code, "format": "srt", "burn_in": true }),
                }],
                message: None,
            },
        )
        .unwrap();
        let srt = tl
            .exported_captions
            .get(&format!("{lang_code}:Srt"))
            .expect("SRT exported");
        assert!(srt.contains("-->"));
        let track = tl.caption_tracks.iter().find(|c| c.language == lang_code).unwrap();
        let mut prev_end = 0.0;
        for line in &track.lines {
            assert!(line.start >= prev_end - 1e-6);
            assert!(line.end > line.start);
            prev_end = line.end;
        }
    }

    // 5. Verify AI tool catalog mapping
    let catalog = caption_ai_tool_catalog();
    assert_eq!(catalog.len(), 4);
    let (op, args) = execute_caption_ai_tool(CaptionAiToolCall::ExportCaptions {
        language: "hi".into(),
        format: ExportFormat::Srt,
    });
    assert_eq!(op, "export_captions");
    assert_eq!(args["track"], "hi");
}
