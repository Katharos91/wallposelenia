<div align="center">

**🌐 [Español](README.md) · English**

<img src="flor_shell/docs/assets/og_cover_en.png" alt="Wallposelenia Studio" width="100%" style="border-radius:16px">

# Wallposelenia Studio `v1.0.5 Beta`

### Bring your Windows desktop to life — without killing your FPS or installing bloated runtimes.

**WebGL2** live wallpapers, **10 native Rust ornamental widgets** (+ custom widget creator), **auto color palette** for Vivaldi / VS Code / Terminal / Obsidian, **`Win + Alt + Space` quick menu**, **9 built-in tools**, live **`ES / EN` UI toggle**, and **Luma** as your offline assistant — **100% local** in a **3.7 MB** installer.

<p>
  <img src="https://img.shields.io/badge/Version-v1.0.5%20Beta-6f93ff?style=for-the-badge" alt="v1.0.5 Beta">
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-0ea5e9?style=for-the-badge&logo=windows" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-f97316?style=for-the-badge&logo=rust" alt="Rust + Tauri v2">
  <img src="https://img.shields.io/badge/Gaming%20GPU-0%25%20Auto%20Pause-10b981?style=for-the-badge" alt="0% GPU while gaming">
  <img src="https://img.shields.io/badge/Base%20Python-0%20MB-a855f7?style=for-the-badge" alt="0 MB Python">
</p>

**[Download v1.0.5 Beta (3.7 MB)](https://github.com/Katharos91/wallposelenia/releases/tag/v1.0.5-beta) · [Luma Visual Guide](flor_shell/docs/guia.html) · [Full Technical Docs](DOCUMENTACION_COMPLETA.md) · [Changelog](flor_shell/CHANGELOG.md)**

</div>

---

## See it in action

<table>
  <tr>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_desktop.webp" alt="Live Desktop">
      <br><sub><b>Living Desktop</b> — WebGL2 animated wallpaper, crystal top bar & widgets beneath desktop icons.</sub>
    </td>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_menu.webp" alt="Quick Menu Win+Alt+Space">
      <br><sub><b>Quick Menu (<code>Win + Alt + Space</code>)</b> — Apps, wallpapers, calculator <code>=</code>, notes <code>+</code> & live crystal brush.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_widgets.webp" alt="Visual Widget Editor">
      <br><sub><b>Live Widgets & Borders</b> — 10 native Rust ornamental widgets, custom creator & behind-figure effects.</sub>
    </td>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_paleta.webp" alt="Auto Multi-App Palette">
      <br><sub><b>Auto Color Palette</b> — Syncs OKLab colors with Vivaldi, VS Code, Terminal, Obsidian & Discord with safe Restore.</sub>
    </td>
  </tr>
</table>

---

## Why Wallposelenia

- **0% GPU while gaming or working:** detects fullscreen games, maximized windows, or tiled windows covering the monitor and freezes rendering immediately — resuming in `~0.18s`. Includes **Light Video Mode** (smooth 30 fps loop) for laptops.
- **3.7 MB installer, zero Python, no admin required:** Studio, widgets, palette, bars, Manga/PDF reader, auto posters, and all 9 built-in tools run in **native Rust**.
- **Works across NVIDIA, AMD & Intel:** the base Studio runs on standard WebGL2 / Direct3D 11 (`ANGLE`) via WebView2; the AI Creator sidecar automatically uses **CUDA** (NVIDIA) or **DirectML** (AMD Radeon / Intel) with safe CPU fallback.
- **Your whole desktop matches automatically:** pick from **12 elemental crystal styles** (or `0%` transparent), save per theme, and your bars, quick menu, and ornamental widgets switch together with each wallpaper.
- **Bilingual `ES / EN` built right in:** auto-detects English Windows and includes a live 1-click **`ES / EN`** switcher in the sidebar (Studio, Quick Menu, Top Bar, Widgets & Luma).
- **Luma guides you while installing:** an interactive 6-step visual guide opens automatically during setup.
- **9 active offline utilities:**
  - **Local Library:** Anime/Videos (auto posters + `.srt`/`.vtt` subtitles + `S` skip intro), **External Games** (auto Game Mode + playtime tracker), **Manga/PDF** (`.cbz`/`.pdf`), and **Local Music** with 5-band EQ.
  - **Capture + Native Windows 11 OCR (`T`)** + `11×11` Eyedropper + MP4/GIF Recorder *(optional FFmpeg)*.
  - **Audio & Focus:** per-app WASAPI volume mixer, circular Pomodoro & offline ambient sound.
  - **Direct PS4 / PS5 / Xbox Controllers** (no DS4Windows): battery, DualSense/DS4 LED bar, drift check, global media controls & couch mouse.
  - **1-Click Modes, Always-on-Top Windows, Auto Rules, Notes, Monitor & Power Profiler.**

---

## Repository map

```text
wallposelenia/
├── flor_shell/                  ← Main Windows app in Rust + Tauri v2
│   ├── src/                     ← Native backend (widgets, palette, bars, manga/PDF, audio, controllers)
│   ├── ui/                      ← Studio UI, Quick Menu, Top Bar, Luma & live ES/EN i18n
│   ├── motor/                   ← WebGL2 animation engine (engine.js + shader.glsl)
│   ├── kit_embebido/            ← Embedded classic widgets & behind-figure effects
│   ├── instalador/              ← Public NSIS installer, Luma visual guide & sample wallpaper
│   └── docs/                    ← Landing page (ES/EN) & interactive guide
├── sidecar/                     ← Local AI Creator pipeline (bones, hair, water, plants, fireworks, moons)
│   └── studio/                  ← 31 open-source Python modules, including Mirada (partes.py) & auto-effects
└── DOCUMENTACION_COMPLETA.md    ← Deep technical & user reference
```

---

## Install in 10 seconds

### Option 1 — One-line PowerShell install (recommended)

Open **PowerShell** on Windows 10/11, paste this line and press `Enter`:

```powershell
$f="$env:TEMP\WallposeleniaSetup-v1.0.5-beta.exe"; Invoke-WebRequest "https://github.com/Katharos91/wallposelenia/releases/download/v1.0.5-beta/WallposeleniaSetup-v1.0.5-beta.exe" -OutFile $f; Start-Process $f
```

### Option 2 — Direct download

1. Download **[`WallposeleniaSetup-v1.0.5-beta.exe`](https://github.com/Katharos91/wallposelenia/releases/tag/v1.0.5-beta)** (`3.72 MB`) from [Releases](https://github.com/Katharos91/wallposelenia/releases).
2. Run it (no admin, no Python). Tick the optional **"Crear con IA + Mirada"** box if you also want automatic AI Creator + model setup (NVIDIA CUDA or AMD/Intel DirectML). **Luma** opens the interactive visual guide while it installs.
3. Press **`Win + Alt + Space`** anytime for the Quick Menu, or **`Win + Alt + H`** for Wallpaper-Only mode.

### Add AI Creator + Mirada anytime in 1 click (NVIDIA CUDA / AMD-Intel DirectML)

The installer has **«Crear con IA + Mirada»** checked while it is not installed; if you unchecked it or it failed, run the installer again. You can also paste this one-liner in PowerShell:

```powershell
irm https://raw.githubusercontent.com/Katharos91/wallposelenia/main/flor_shell/instalador/instalar-crear-ia.ps1 | iex
```

> **Optional add-on:** only **FFmpeg** (1-click install from *Home*) is optionally needed if you want MP4/GIF screen recording or auto video thumbnails.

---

## Build from source

Requirements: **Rust (MSVC toolchain)** on Windows 10/11 (WebView2 is built into Windows).

```powershell
# 1. Run unit tests (33 tests)
cargo test

# 2. Build public release binary
cargo build --release -p flor_shell --features publico

# 3. (Optional) Build NSIS installer
powershell -ExecutionPolicy Bypass -File .\flor_shell\instalador\construir_instalador.ps1
```

---

## 100% Open Source License (MIT)

- **Fully open source under MIT ([LICENSE](LICENSE)):** the Rust app (`flor_shell/src`), bilingual UI & Luma (`flor_shell/ui`), WebGL2 engine (`flor_shell/motor`), unified NSIS installer (`flor_shell/instalador`), web docs, and all **31 AI pipeline modules** in `sidecar/studio/` — **including «Mirada» (`sidecar/studio/partes.py`)** and automatic background effects (`efectos_fondo.py`).
- **Authorship header:** every source module includes the **Wallposelenia Studio / Mistic_Labs / Katharos91** attribution header — please preserve it in forks and derivatives.

---

<div align="center">
<sub>Built by <b>Mistic_Labs</b> with Rust, Tauri v2 &amp; WebGL2 · <a href="flor_shell/PRIVACY.md">Privacy (100% local)</a> · <a href="flor_shell/THIRD_PARTY_LICENSES.txt">Third-Party Licenses</a></sub>
</div>
