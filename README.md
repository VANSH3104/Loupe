<div align="center">
  <img src="apps/web/public/loupe-wordmark.svg" alt="Loupe" height="44" />
  <p><strong>One space. Infinite ways to create.</strong></p>
  <p>
    A cross-platform, AI-native video editor built for human editors and AI agents.
  </p>
  <p>
    <a href="#about">About</a> •
    <a href="#highlights">Highlights</a> •
    <a href="#build-from-source">Build from Source</a> •
    <a href="CONTRIBUTING.md">Contributing</a>
  </p>
  <br />
  <img src=".github/assets/loupe-preview.png" alt="Loupe Studio" width="100%" />
</div>

---

## About

**Loupe** gives you a fast multi-track NLE timeline, a single-context WebGL2 compositor, procedural motion-graphics `<Scene>` nodes, local Whisper captions, and an AI Director that edits the exact same timeline you do.

Every project is saved as a human- and agent-readable `<project-name>.loupe/` folder (`project.json`, `timeline.tsx`, `timeline.d.ts`, `AGENTS.md`, `media/`, `cache/`)—so your timeline stays portable, versionable, and open to both manual editing and AI tools.

**Good for:** Reels & Shorts, YouTube talking-head videos, product demos, explainers, and motion-graphic edits.  
**Also for agents:** Built-in multi-provider AI Director (`Gemini`, `OpenAI`, `Anthropic`, `Ollama`, custom endpoints) plus a local **MCP server** (`scripts/mcp-server.mjs`) so external CLIs like Claude Code can inspect frames and edit the live timeline.

---

## Highlights

- **Multi-Track Timeline & WebGL2 Compositor** — Dedicated **Scene**, **Text**, **Captions**, **Effects**, **Video** (`v1` / `v2+`), and **Audio** (`a1` / `a2+`) tracks with snapping (`S`), close gaps (`G`), `J`/`L` shuttle, centered zoom (`⌘+` / `⌘-` / `⌘0` / `⇧Z`), and hardware-accelerated GLSL transitions.
- **Procedural `<Scene>` Nodes (`svg-canvas`, `canvas-2d`, `three-3d`, `glsl`)** — Create animated SVG diagrams, cards, data visuals, 3D scenes, or custom GLSL shaders that render live at 60fps and stay directly editable in the **Scene Code** inspector.
- **Multi-Source B-Roll & Auto-Cutout** — Search stock media (`Pexels`, `Pixabay`, `Coverr`, `Unsplash`, or custom providers), import video URLs via `yt-dlp`, or isolate subjects with one-click `autoCutout` matting and a dedicated **B-Roll Overlay** inspector.
- **Auto-Captions & Transcript** — In-browser Whisper transcription, `.SRT` / `.VTT` / `.ASS` export, categorized caption styles, and safe-zone protection.
- **Voiceover & Offline/Cloud TTS** — Generate speech from script in the **Voice** panel using local system/Tauri voices (`synthesize_tts_wav`) or configured providers (`OpenAI`, `ElevenLabs`, custom).
- **Color Grading & Effects** — Real-time color adjustments (`contrast`, `saturation`, `brightness`, `temperature`, `exposure`, `highlights`, `shadows`, `vignette`, `filmGrain`), `.cube` LUTs, and customizable GLSL video effects.
- **Auto-Discovered `SKILL.md` Playbooks** — Drop a `SKILL.md` into `skills/loupe/sub-skills/` (including `editorial-collage`, `broll-director`, `talking-head-editing`, `color-grading`, and `captions-subtitles`) and both the in-app AI and external MCP agents pick it up automatically.

---

## Download

<a href="https://github.com/VANSH3104/Loupe/releases/latest">
  <img src="https://img.shields.io/badge/Download-Latest%20Release-FF4D6D?style=for-the-badge" alt="Download Latest Release" />
</a>

Prebuilt cross-platform desktop installers are available on [GitHub Releases](https://github.com/VANSH3104/Loupe/releases/latest).

> **Note (Unsigned Preview Builds):**
> - **macOS**: If macOS blocks opening the app, run `xattr -dr com.apple.quarantine "/Applications/Loupe Studio.app"` in Terminal.
> - **Windows**: If SmartScreen prompts, click **More info › Run anyway**.

---

## Build from Source

### Prerequisites
- **Node.js** 20+ and **pnpm** 9+
- **Rust** (`rustup`, Cargo) for Tauri desktop and native crates
- **FFmpeg** (7+ recommended):
  - **macOS**: `brew install ffmpeg`
  - **Windows**: Download a `win64-gpl-shared` build and point `FFMPEG_DIR` to it
  - **Linux**: Install `ffmpeg` / `libav*` dev packages from your distro

```bash
# 1. Install JS dependencies
pnpm install

# 2. Run the web editor
pnpm dev

# 3. Run the Tauri desktop app
pnpm desktop

# 4. Run the test suite (Vitest)
pnpm test

# 5. Build the web app
pnpm --filter @ai-editor/web build
```

---

## Project Structure

```text
├── apps/
│   └── web/                      # Web editor & Tauri desktop app (@ai-editor/web)
│       ├── src/components/       # Timeline, VideoPlayer, Inspector, Dashboard, Settings
│       ├── src/lib/intelligence/ # AI loop, tools, macros, quality verifier & core skills
│       ├── src/lib/scene/        # svg-canvas, canvas-2d, three-3d, glsl renderers
│       └── src-tauri/            # Tauri v2 desktop backend, FFmpeg & local TTS
├── crates/
│   ├── engine/                   # Rust timeline evaluation crate
│   └── media/                    # Native FFmpeg probe, filtergraph & export crate
├── skills/loupe/sub-skills/      # Auto-discovered SKILL.md playbooks
├── scripts/mcp-server.mjs        # Authenticated MCP bridge
├── CONTRIBUTING.md               # Setup, skill authoring & PR checklist
└── LICENSE                       # Project license
```

---

## How to Contribute

The fastest way to help is to grab a build from **Releases** (or run from source), cut a real video with it, and open an issue when something breaks or feels rough.

Ready to submit code or a new `SKILL.md` playbook? Read [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Released under the [LICENSE](LICENSE).
