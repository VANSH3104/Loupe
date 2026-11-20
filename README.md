# AI Video Editor

An open-source, AI-powered video editor built with **Rust** and **TypeScript**.

## Architecture

- **Core & Desktop Engine (`apps/desktop` & `crates/`):** High-performance Rust engine.
- **Web & Editor UI (`apps/web`):** React 19, TypeScript, Tailwind CSS, TanStack Router.
- **AI Agent Integration:** Prompt-driven video editing (transcription, auto-cuts, scene detection, declarative timeline manipulation).

## Project Structure

```
├── apps/
│   ├── desktop/      # Rust Desktop application
│   └── web/          # TypeScript / React web interface & timeline UI
├── crates/           # Core Rust media & audio processing crates
├── Cargo.toml        # Rust workspace
└── moon.yml          # Workspace task runner
```
