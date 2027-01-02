<div align="center">

**🌐 Español · [English](README.en.md)**

<img src="flor_shell/docs/assets/og_cover.png" alt="Wallposelenia Studio" width="100%" style="border-radius:16px">

# Wallposelenia Studio `v1 Beta`

### Dale vida a tu escritorio de Windows sin matar tus FPS ni instalar nada raro.

Fondos animados en **WebGL2**, **10 widgets ornamentales en Rust** (+ creador propio), **paleta automática** para Vivaldi/VS Code/Terminal/Obsidian, **menú rápido `Win + Alt + Espacio`**, **9 herramientas integradas**, selector **`ES / EN` en vivo** y **Luma** como asistente visual — todo **100 % local** y en **3,5 MB**.

<p>
  <img src="https://img.shields.io/badge/Versión-v1.0.4%20Beta-6f93ff?style=for-the-badge" alt="v1 Beta">
  <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-0ea5e9?style=for-the-badge&logo=windows" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Núcleo-Rust%20%2B%20Tauri%20v2-f97316?style=for-the-badge&logo=rust" alt="Rust + Tauri v2">
  <img src="https://img.shields.io/badge/GPU%20al%20jugar-0%25%20automático-10b981?style=for-the-badge" alt="0% GPU al jugar">
  <img src="https://img.shields.io/badge/Python%20en%20base-0%20MB-a855f7?style=for-the-badge" alt="0 MB Python">
</p>

**[Descargar v1.0.4 Beta (3,5 MB)](https://github.com/Katharos91/wallposelenia/releases/tag/v1.0.4-beta) · [Guía visual con Luma](flor_shell/docs/guia.html) · [Documentación completa](DOCUMENTACION_COMPLETA.md) · [Novedades](flor_shell/CHANGELOG.md)**

</div>

---

## Así se ve en tu escritorio

<table>
  <tr>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_desktop.webp" alt="Escritorio vivo">
      <br><sub><b>Escritorio vivo</b> — Fondo WebGL2, barra superior de cristal y widgets bajo los iconos.</sub>
    </td>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_menu.webp" alt="Menú rápido Win+Alt+Espacio">
      <br><sub><b>Menú rápido (<code>Win + Alt + Espacio</code>)</b> — Apps, fondos, calculadora <code>=</code>, notas <code>+</code> y pincel de cristal.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_widgets.webp" alt="Editor visual de widgets">
      <br><sub><b>Widgets y bordes en vivo</b> — 10 widgets ornamentales en Rust, creador propio y efectos tras la figura.</sub>
    </td>
    <td width="50%">
      <img src="flor_shell/docs/assets/cap_paleta.webp" alt="Paleta automática multi-app">
      <br><sub><b>Paleta automática</b> — Sincroniza colores con Vivaldi, VS Code, Terminal, Obsidian y Discord con <i>Restaurar</i> seguro.</sub>
    </td>
  </tr>
</table>

---

## Por qué la gente se queda con Wallposelenia

- **0 % GPU cuando juegas o trabajas:** al tapar el monitor con un juego o ventanas maximizadas, el motor se congela al instante y vuelve en `~0,18 s` al destaparlo. Incluye **Modo Fondo Ligero** (vídeo fluido 30 fps) para portátiles.
- **Un instalador de 3,5 MB, sin Python ni permisos de admin:** todo el Studio, widgets, paleta, barras, lector Manga/PDF, portadas y herramientas corren en **Rust nativo**.
- **Tu escritorio entero combina solo:** elige uno de los **12 estilos de cristal elemental** (o `0 %` transparente), guárdalo por tema y tus barras, menú rápido y widgets ornamentales cambian juntos al cambiar de fondo.
- **Luma te guía mientras instalas:** mientras corre el instalador, se abre una guía visual interactiva de 6 pasos para que en 1 minuto sepas usar todo.
- **9 utilidades integradas sin instalar apps extra:**
  - **Biblioteca local:** Anime/Vídeos (pósters automáticos + subtítulos + `S` saltar intro), **Juegos externos** (Modo Juego 0 % GPU + contador de horas), **Manga/PDF** (`.cbz`/`.pdf`) y **Música local** con ecualizador de 5 bandas.
  - **Captura + OCR nativo de Windows 11 (`T`)** + Cuentagotas `11×11` + Grabador MP4/GIF *(FFmpeg opcional)*.
  - **Audio y Enfoque:** mezclador de volumen por app (WASAPI), Pomodoro circular y sonido ambiental offline.
  - **Controles PS4 / PS5 / Xbox directos** (sin DS4Windows): batería, barra LED, probador de drift, mando multimedia global y ratón desde el sofá.
  - **Modos 1 clic, Ventanas Always-on-Top, Reglas automáticas, Notas, Monitor y Energía.**

---

## Cómo está organizado este repositorio

Diseñado para entenderse en 10 segundos:

```text
wallposelenia/
├── flor_shell/                  ← Aplicación principal en Rust + Tauri v2
│   ├── src/                     ← Código nativo (widgets, paleta, barras, biblioteca, audio, mandos)
│   ├── ui/                      ← Studio, menú rápido, barra superior flotante y asistente Luma
│   ├── motor/                   ← Motor WebGL2 de fondos animados (engine.js + shader.glsl)
│   ├── kit_embebido/            ← Kit de widgets clásicos y efectos detrás de la figura
│   ├── instalador/              ← Instalador NSIS (v1 Beta), guía visual de Luma y fondo de muestra
│   └── docs/                    ← Landing web oficial y guía interactiva (guia.html)
└── sidecar/                     ← Motor «Crear con IA» (anima ilustraciones estáticas)
    └── studio/                  ← 31 módulos 100 % abiertos (.py), incluyendo Mirada (partes.py) y efectos automáticos
```

---

## Instalar en 10 segundos (para usuarios)

### Opción 1 — Pegar una línea en PowerShell (recomendada)

Abre **PowerShell** en Windows 10/11, pega esto y pulsa `Enter`:

```powershell
$f="$env:TEMP\WallposeleniaSetup-v1.0.4-beta.exe"; Invoke-WebRequest "https://github.com/Katharos91/wallposelenia/releases/download/v1.0.4-beta/WallposeleniaSetup-v1.0.4-beta.exe" -OutFile $f; Start-Process $f
```

### Opción 2 — Descarga directa

1. Descarga **[`WallposeleniaSetup-v1.0.4-beta.exe`](https://github.com/Katharos91/wallposelenia/releases/tag/v1.0.4-beta)** (`3,71 MB`) desde [Releases](https://github.com/Katharos91/wallposelenia/releases).
2. Ejecútalo (no pide administrador ni Python). Marca la casilla opcional **«Crear con IA + Mirada»** si quieres instalar también el módulo de IA y los modelos automáticamente (NVIDIA CUDA o AMD/Intel DirectML). Mientras se instala, **Luma** abrirá la guía visual interactiva.
3. Pulsa **`Win + Alt + Espacio`** cuando quieras para abrir el menú rápido, o **`Win + Alt + H`** para ocultar los widgets.

### Instalar o añadir «Crear con IA + Mirada» en 1 clic (NVIDIA CUDA / AMD-Intel DirectML)

El instalador trae marcado **«Crear con IA + Mirada»** mientras no esté instalado; si lo desmarcaste o falló, vuelve a abrir el instalador. También puedes pegar esta línea en PowerShell:

```powershell
irm https://raw.githubusercontent.com/Katharos91/wallposelenia/main/flor_shell/instalador/instalar-crear-ia.ps1 | iex
```

> **Verificar integridad (SHA-256 oficial):**
> ```powershell
> Get-FileHash "$env:TEMP\WallposeleniaSetup-v1.0.4-beta.exe" -Algorithm SHA256
> # Debe coincidir con el archivo .sha256 publicado junto al instalador en la Release
> ```
> **Nota de opcionales:** el único complemento opcional en la edición base es **FFmpeg** (instalable en 1 clic desde *Inicio*) si quieres grabar pantalla en MP4/GIF o sacar miniaturas automáticas de vídeos.

---

## Compilar desde el código fuente (para desarrolladores)

Solo necesitas **Rust (MSVC)** y Windows 10/11 (WebView2 ya viene en el sistema):

```powershell
# 1. Ejecutar la suite de pruebas (33 tests)
cargo test

# 2. Compilar la edición pública en release
cargo build --release -p flor_shell --features publico

# 3. (Opcional) Generar el instalador NSIS v1 Beta
powershell -ExecutionPolicy Bypass -File .\flor_shell\instalador\construir_instalador.ps1
```

---

## Código abierto y licencia (100 % Open Source)

- **Todo el código es abierto bajo licencia MIT ([LICENSE](LICENSE)):** la aplicación en Rust (`flor_shell/src`), la interfaz bilingüe y Luma (`flor_shell/ui`), el motor WebGL2 (`flor_shell/motor`), el instalador unificado (`flor_shell/instalador`), la web y los **31 módulos del pipeline de IA** en `sidecar/studio/`, **incluyendo «Mirada» (`sidecar/studio/partes.py`)** y los efectos automáticos (`efectos_fondo.py`, `huesos.py`, `mechones.py`, `orbita.py`, `fuegos.py`, `vuelo.py`).
- **Marca de autoría:** todos los módulos llevan el encabezado de autoría de **Wallposelenia Studio / Mistic_Labs / Katharos91** — agradecemos conservar esta atribución en derivados y forks.

---

<div align="center">
<sub>Hecho por <b>Mistic_Labs</b> con Rust, Tauri v2 y WebGL2 · <a href="flor_shell/PRIVACY.md">Privacidad (100 % local)</a> · <a href="flor_shell/THIRD_PARTY_LICENSES.txt">Licencias de terceros</a></sub>
</div>
