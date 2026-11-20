# AI Editor Desktop

Built with [GPUI](https://www.gpui.rs).

## Running

```sh
cargo run -p ai-editor-desktop
```

## Platform requirements

- **macOS**: Xcode command line tools (Metal renderer).
- **Windows**: no extra dependencies (Win32 + DirectWrite).
- **Linux**: renders via Vulkan (Blade), windows via Wayland or X11 (both enabled by default).
