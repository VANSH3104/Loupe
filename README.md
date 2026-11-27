# Loupe

**One space. Infinite ways to create.**

Loupe is an AI-powered, all-in-one creative platform for video editing, visual design, motion graphics, animation, and creative composition—built with **Rust**, **Tauri**, **React**, and **TypeScript**.

- **Desktop App:** Loupe Studio (`apps/web/src-tauri`)
- **Web & Editor UI:** React 19, TypeScript, Tailwind CSS, TanStack Router (`apps/web`)
- **Native Media & Filtergraph Engine:** Rust + FFmpeg (`crates/media`)
- **AI & MCP Integration:** Resource-first orchestration, provider-independent `SKILL.md` workflows, and Model Context Protocol (`scripts/mcp-server.mjs`)

## Project Structure

```text
├── apps/
│   └── web/              # Loupe web editor & Loupe Studio Tauri desktop app
├── crates/
│   ├── engine/           # Rust timeline evaluation prototypes
│   └── media/            # Native FFmpeg media probe, filtergraph & export crate
├── docs/                 # Packaging & licensing documentation
├── scripts/              # Loupe MCP bridge server (stdio <-> authenticated WS)
└── Cargo.toml            # Rust workspace
```
