# Contributing to Loupe

Thanks for contributing to **Loupe**! Loupe is an AI-native desktop and web video editor built with **Rust**, **Tauri**, **React 19**, **TypeScript**, and **WebGL2**.

## Prerequisites

- **Node.js** 20+ and **pnpm** 9+
- **Rust** toolchain (`rustup`, Cargo) for desktop/Tauri and media crates
- **FFmpeg** (used by `crates/media` and native export/probe commands)

## Local Setup

```bash
# 1. Clone and install JS dependencies
pnpm install

# 2. Run the web editor
pnpm dev

# 3. Run the Tauri desktop app (optional)
pnpm desktop
```

## Project Layout

| Path | Purpose |
| --- | --- |
| `apps/web/src/components/` | Studio UI (Timeline, VideoPlayer, Inspector, Dashboard, Settings) |
| `apps/web/src/lib/intelligence/` | AI agent loop, tools, macros, quality verifier, and internal skills |
| `apps/web/src/lib/scene/` | `svg-canvas`, `canvas-2d`, `three-3d`, and `glsl` scene renderers |
| `apps/web/src-tauri/` | Tauri v2 desktop backend & native media/TTS/bundle commands |
| `crates/engine/` & `crates/media/` | Rust timeline & FFmpeg probe/filtergraph crates |
| `skills/loupe/sub-skills/` | Auto-discovered `SKILL.md` playbooks for in-app AI & external CLIs |
| `scripts/mcp-server.mjs` | Authenticated MCP bridge (`stdio` <-> WebSocket `127.0.0.1:9876`) |

## Adding New AI Sub-Skills

To add a new editing playbook without modifying TypeScript imports, create a directory under `skills/loupe/sub-skills/<skill-id>/SKILL.md` with valid YAML frontmatter (`id`, `name`, `version`, `description`, `intents`, `keywords`, and `allowedOperations`). `skill-registry.ts` auto-discovers it on build.

## Verification Checklist

Before opening a pull request, run:

```bash
# Run web test suite (Vitest)
pnpm test

# Build web app
pnpm --filter @ai-editor/web build

# Check Rust workspace (when modifying crates/ or src-tauri/)
cargo check --workspace
```

## Pull Request Guidelines

- Keep commits focused and descriptive (`feat(...)`, `fix(...)`, `polish(...)`).
- Do not commit project bundles (`.loupe/`) or local `.env` secrets.
- Include screenshots or short clips for UI, timeline, or renderer changes.
- See [LICENSE](LICENSE) for licensing terms.
