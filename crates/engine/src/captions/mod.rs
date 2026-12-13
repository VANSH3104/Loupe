//! Offline, modular captions and multi-language translation pipeline.
//!
//! Each pipeline stage is defined as a swappable trait (`AudioExtractor`, `Vad`,
//! `AsrBackend`, `Translator`) paired with pure, deterministic layout/timing
//! functions (`Segmenter`, `Retimer`, `CaptionLayout`, `Exporter`).

pub mod ai_tools;
pub mod exporter;
pub mod layout;
pub mod retimer;
pub mod segmenter;
pub mod traits;
pub mod types;

pub use ai_tools::{
    caption_ai_tool_catalog, execute_caption_ai_tool, CaptionAiToolCall, CaptionAiToolSpec,
};
pub use exporter::{burn_in_text_overlays, export_srt, export_vtt};
pub use layout::{detect_script, layout_for_language, CaptionLayoutSpec, ScriptKind};
pub use retimer::retime_translated_sentence;
pub use segmenter::{segment_words_into_lines, segment_words_into_sentences, SegmenterConfig};
pub use traits::{
    BoxFuture, CancellationToken, EnergyVad, LocalWhisperAsr, MockAsrBackend, MockAudioExtractor,
    MockTranslator, ProgressCallback, StrictJsonTranslator, StubTranslator,
    AsrBackend, AudioChunk, AudioExtractor, SpeechRegion, TranslationBatchInput,
    TranslationItem, TranslationRequest, Translator, Vad,
};
pub use types::{
    CaptionError, CaptionLine, CaptionTrack, ClipId, ExportFormat, GlossaryEntry, PresetId,
    Sentence, Transcript, TranslationTone, Word,
};
