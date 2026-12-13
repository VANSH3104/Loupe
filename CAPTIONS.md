# Offline Captions & Multi-Language Translation Pipeline

`crates/engine/src/captions/` implements a modular, CapCut-style offline captioning and multi-language translation pipeline built on `Operation` + `Inverse` undo/redo.

## Architecture

1. **Master Data Model** (`types.rs`):
   - `Transcript` stores `Sentence`s with stable `u64` IDs, word-level `Word` timestamps, optional `speaker`, and optional per-sentence `language` override.
   - `CaptionTrack`s reference `transcript_id` and `sentence_id` — the source `Transcript` is the single timing master.
   - Editing a master `Sentence` (`EditSentence`) marks dependent `CaptionTrack`s `stale = true`.

2. **Swappable Trait Stages** (`traits.rs`):
   - `AudioExtractor` (`MockAudioExtractor`, seam for FFmpeg 16 kHz mono extraction respecting trims & speed)
   - `Vad` (`EnergyVad`)
   - `AsrBackend` (`LocalWhisperAsr` with `merge_chunk_words`, `MockAsrBackend`)
   - `Translator` (`StrictJsonTranslator` with JSON validation, length-ratio sanity checks, single strict retry, glossary enforcement, and flagged fallback; `StubTranslator`, `MockTranslator`)

3. **Pure Deterministic Stages**:
   - `Segmenter` (`segmenter.rs`): groups words into sentences (punctuation + pause threshold) and 1–2 line blocks without 1-word orphans.
   - `Retimer` (`retimer.rs`): splits translated sentences and distributes `[sentence.start, sentence.end]` proportionally by script-weighted character count.
   - `CaptionLayout` (`layout.rs`): script detection (`Latin`, `Devanagari`, `Arabic`, `Cjk`), RTL flag, font fallback chains, and per-language max-char limits.
   - `Exporter` (`exporter.rs`): `.srt`, `.vtt`, and `burn_in_text_overlays` (producing normal `TextOverlay` items on `Timeline`, with optional bilingual line 2).

4. **Undoable Ops & AI Tools** (`ops/captions_ops.rs`, `captions/ai_tools.rs`):
   - Registered ops: `generate_transcript`, `edit_sentence`, `create_caption_track`, `translate_track`, `retranslate_stale`, `apply_caption_style`, `export_captions`.
   - AI tool catalog (`get_caption_ai_tools` / `dispatch_caption_ai_tool` in Tauri): `generate_captions`, `translate_captions`, `set_caption_style`, `export_captions`.

## Adding a New ASR or Translator Backend

Implement `AsrBackend` or `Translator` in `crates/engine/src/captions/traits.rs` (or your own crate), returning `BoxFuture<'a, Result<..., CaptionError>>` and honoring `CancellationToken`. No changes to `Timeline`, `ops/captions_ops.rs`, or UI code are required.
