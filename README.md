# Loupe

**One space. Infinite ways to create.**

Loupe is an AI-powered video editor and motion studio built with **Rust**, **Tauri**, **React 19**, and **TypeScript**. It combines a multi-track NLE timeline, real-time canvas compositor, dynamic shader/animation registries, in-browser Whisper transcription, and a multi-turn AI Director.

## Key Features

- **Multi-Track Timeline & Compositor**: Dedicated **Captions**, **Text**, **Effects**, **Grid**, **Video**, and **Audio** tracks with snapping, split/trim, drag-to-create-track, and live preview in `VideoPlayer`.
- **Captions & Transcript**:
  - Dedicated **Caption** timeline nodes synced with timestamped transcript cues.
  - Categorized **Caption Presets** (`Behind Subject AI`, `Dynamic`, `Creator`, `Editorial`, `Custom`) with composable options (`Entrance`, `Highlight Mode`, `Background`, `Exit`, `Case & Font`), JSON import/export, and `Show More` category views.
  - Browser Whisper auto-transcription, `.SRT`/`.VTT`/`.ASS` import/export, and multi-language translation (including regional Indian & global languages).
- **Text, Motion & Effects**:
  - **Text & Titles**: Typography controls, background & layout options, `Behind Person (AI Mask)`, and title presets.
  - **Effects Panel (`Video` | `Text` | `Motion`)**: Trackable Video Effects (`Light & Film`, `Stylize`, `Distort`, `Backgrounds`, `Custom`) with an interactive **Effect Inspector** (`Amount`, `Fade in/out`, `Apply to`, dynamic `Parameters`, `Animate In & Out`, and editable GLSL shader code), plus Sucrase-compiled **Text Effects** and **Text Motions** (`In`, `Loop`, `Out`) with JSON import/export.
- **AI Director, Playground & MCP (`scripts/mcp-server.mjs`)**:
  - **Interactive Mode**: Searches existing presets via `suggest_assets` and displays visual cards in `AgentChoiceOverlay`. If a new custom asset is needed, asks permission first and stages it inside the non-destructive **AI Playground** (`open_ai_playground` / `update_playground_draft`) with live frame preview, Before/After comparison, parameter sliders, draft undo/redo history, and explicit **Add to Timeline**, **Save to Template (+ Apply)**, or **Discard** actions.
  - **Auto Mode**: Strictly reuse-only—automatically applies the best matching existing preset without interrupting, and blocks all custom asset creation and Playground sessions.
  - **Safe Disconnect Cleanup**: Uncommitted Playground drafts are isolated from `timeline.tsx`, `project.json`, and `.loupe/library/`, and are automatically cleaned up if the MCP bridge (`ws://127.0.0.1:9876`) session is abandoned.

## Project Structure

```text
├── apps/
│   └── web/                  # Loupe web editor & Loupe Studio Tauri desktop app
│       ├── src/components/   # Timeline, VideoPlayer, CopilotPanel, Sidebar panels
│       ├── src/lib/          # Dynamic registries, captions engine, AI agent & tools
│       └── src-tauri/        # Tauri desktop shell
├── crates/
│   ├── engine/               # Rust timeline evaluation prototypes
│   └── media/                # Native FFmpeg media probe, filtergraph & export crate
├── scripts/                  # Loupe MCP bridge server (stdio <-> authenticated WS)
└── Cargo.toml                # Rust workspace
```

## Development

```bash
# Install dependencies
pnpm install

# Start web editor dev server
pnpm --filter web dev

# Type-check web app
npx tsc -p apps/web/tsconfig.json --noEmit

# Run tests
pnpm --filter web test
```
