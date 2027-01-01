# Wallposelenia Studio

> **Publisher:** **Mistic_Labs** · 🌐 [Español](README.md)

**Wallposelenia Studio** is a complete, 100% local desktop studio for **Windows 10 (1903+) & Windows 11 (64-bit)** built with **Rust + Tauri v2 + WebGL2** — **one complete free edition**, with no accounts or subscriptions.

> **Language note:** The desktop app interface and installer are currently in **Spanish** (with clear icons throughout). Full in-app English localization is planned next.

## Key Features (Complete Edition)
- **GPU live wallpapers up to 144 Hz:** specialized WebGL2 shaders, **bone-driven hair & cloth physics**, automatic skirt/cape flow in a unified breeze, **fireworks/pyrotechnics**, per-gem colored halos, and exact VSync divisor timing.
- **0% GPU in games & ~0.18s instant resume:** automatically pauses when a game, maximized window, or multiple windows cover a monitor; stops cursor/data/audio polling when all monitors are covered, and auto-recovers if the GPU process restarts.
- **100% Local AI Creator («Crear»):** optional module in the installer (~3.25 GB compressed models) to turn your own static illustrations into live scenes locally with zero cloud uploads.
- **Light Wallpaper Mode:** bakes any WebGL2 scene into a stutter-free looping video (`30 fps`, deterministic clock so even low-end PCs render smoothly) while keeping per-monitor occlusion pause.
- **Floating top bar, Quick Menu (`Win+Alt+Space`) & Wallpaper-Only (`Win+Alt+H`):** instant app launcher, ~40–150 ms theme switcher, routines, `@` library search, and instant widget hiding. The top bar and the menu are liquid glass; the menu and the Windows taskbar also come in twelve styles.
- **Dynamic desktop palette:** automatic **Vivaldi** profile detection, WCAG-checked colors, and 1-click apply (with backups) for **Vivaldi, Windows Terminal, VS Code, Obsidian, and GlazeWM**.
- **Local Library & 9 active mini-apps (+ 4 coming soon):** anime, movies, music, and portable games with silent background posters (**AniList**, **Wikipedia/Wikimedia**, offline **FFmpeg** fallback), **Sofa Mode** (PS4/PS5/Xbox controllers), Capture/OCR, WASAPI Audio, Pomodoro, Notes, and System Monitor.
- **100% local & private:** no accounts, no telemetry, no admin rights required.

## Requirements
- **Windows 10 (1903+) or Windows 11** (64-bit)
- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11)
- Direct3D 11 / WebGL2 compatible GPU (integrated or dedicated)

## Install & Uninstall
- **Single-screen installer with custom drive picker:** pick any drive with live free-space checks, toggle optional **Local AI Creator** (~3.25 GB compressed), **no admin rights required**.
- Includes the original procedural starter wallpaper **Aurora Nocturna**.
- **Windows SmartScreen note:** because this is an unsigned independent release, Windows may show *"Windows protected your PC"* on first run. Verify the official `.sha256`, then click **More info → Run anyway**.
- Uninstall cleanly anytime from **Windows Settings → Installed apps → Wallposelenia Studio**.

## Privacy & License
See [PRIVACY.md](PRIVACY.md), [LICENSE.txt](LICENSE.txt), and [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).
