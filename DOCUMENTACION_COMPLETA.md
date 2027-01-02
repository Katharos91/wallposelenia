# Documentación Completa — Wallposelenia Studio `v1.0.5 Beta`

**Versión:** `v1.0.5 Beta` (`1.0.5-beta`) · **Autor:** Mistic_Labs · **Plataforma:** Windows 10 / Windows 11 (x64)  
**Repositorio público:** https://github.com/Katharos91/wallposelenia · **Guía visual rápida con Luma:** [`flor_shell/docs/guia.html`](flor_shell/docs/guia.html)

---

## Índice

1. [Visión y filosofía del proyecto](#1-visión-y-filosofía-del-proyecto)
2. [Arquitectura general del sistema](#2-arquitectura-general-del-sistema)
3. [Núcleo nativo en Rust (`flor_shell/src/`)](#3-núcleo-nativo-en-rust-flor_shellsrc)
4. [Protocolos internos de contenido (`flor://`, `prev://`, `vid://`, `cap://`, ...)](#4-protocolos-internos-de-contenido)
5. [Motor de fondos animados WebGL2 (`flor_shell/motor/`)](#5-motor-de-fondos-animados-webgl2)
6. [Sistema de Widgets, Bordes y Efectos detrás de la figura](#6-sistema-de-widgets-bordes-y-efectos-detrás-de-la-figura)
7. [Motor de Paleta de Colores y Restaurar fino](#7-motor-de-paleta-de-colores-y-restaurar-fino)
8. [Barras de cristal, Menú rápido (`Win+Alt+Espacio`) y Asistente Luma](#8-barras-de-cristal-menú-rápido-y-asistente-luma)
9. [Las 9 herramientas integradas activas (+ 4 en hoja de ruta)](#9-las-9-herramientas-integradas-activas)
10. [Pipeline «Crear con IA» y Mirada](#10-pipeline-crear-con-ia-y-mirada)
11. [Compatibilidad de hardware (AMD Radeon, Intel y NVIDIA) y rendimiento medido](#11-compatibilidad-de-hardware-amd-intel-y-nvidia-y-rendimiento-medido)
12. [Soporte bilingüe Español / Inglés (`ES / EN`)](#12-soporte-bilingüe-español--inglés-es--en)
13. [Instalador, distribución, seguridad y privacidad](#13-instalador-distribución-seguridad-y-privacidad)
14. [Guía para desarrolladores: compilar, probar y extender](#14-guía-para-desarrolladores-compilar-probar-y-extender)

---

## 1. Visión y filosofía del proyecto

**Wallposelenia Studio** nace para resolver cuatro problemas clásicos de las herramientas de personalización de escritorio en Windows:

1. **Consumo de GPU y RAM descontrolado:** muchos gestores de fondos animados siguen renderizando aunque tengas un juego en pantalla completa o varias ventanas tapando el monitor. Wallposelenia detecta oclusión real por monitor (incluso cuando varias ventanas pequeñas juntas cubren toda la pantalla) y congela el motor a **`0 %` GPU**, reanudando en **`~0,18 s`** al volver al escritorio.
2. **Fragmentación en 8 programas distintos:** en vez de instalar por separado un gestor de wallpapers, un dock, un lanzador tipo Spotlight, Rainmeter, un generador de temas para Vivaldi/VS Code, un capturador OCR, un mezclador de audio y DS4Windows, todo convive en **un solo binario nativo de Rust** con coherencia visual («Cristal Nocturno»).
3. **Dependencias pesadas para el usuario final:** toda la lógica principal (widgets, paleta, restaurar, barras por tema, lector Manga/PDF, portadas, optimizador, audio WASAPI, OCR WinRT, mandos XInput/WinMM) está escrita en **Rust nativo**, eliminando por completo la necesidad de instalar Python en la edición base (`3,7 MB` el instalador, `~25 MB` en disco).
4. **Privacidad radical (100 % local):** cero cuentas, cero telemetría, cero servidores obligatorios. Tus ilustraciones, vídeos, notas, capturas y ajustes viven únicamente en tu equipo.

---

## 2. Arquitectura general del sistema

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                     flor_shell.exe (Rust + Tauri v2)                     │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌─────────────────┐ │
│  │   Ventana    │ │   Ventana    │ │   Ventana    │ │    Ventanas     │ │
│  │  Wallpaper   │ │ widgets_capa │ │    barra     │ │   menu / studio │ │
│  │  (WorkerW)   │ │  (WorkerW)   │ │  (flotante)  │ │   aviso / cap   │ │
│  │ WebGL2 + 2D  │ │ Widgets Rust │ │  Cristal +   │ │  Win+Alt+Space  │ │
│  │              │ │  bajo iconos │ │  Audio Viz   │ │  Studio + Luma  │ │
│  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └────────┬────────┘ │
│         └────────────────┴────────────────┴──────────────────┘          │
│                                  │ IPC + Protocolos locales             │
│  ┌───────────────────────────────▼────────────────────────────────────┐ │
│  │  Backend Rust nativo (13 módulos, Win32 / WinRT / WASAPI / DWM)   │ │
│  │  widgets_rust · ajustes_rust · paleta_rust · restaurar ·           │ │
│  │  temas_shell · cristal · equipo · lectura_rust · portadas_rust ·   │ │
│  │  optimizar_rust · ligero · vigilante · main                        │ │
│  └───────────────────────────────┬────────────────────────────────────┘ │
└──────────────────────────────────┼──────────────────────────────────────┘
                                   │ (opcional: solo en «Crear con IA»)
                                   ▼
                 ┌─────────────────────────────────────┐
                 │  sidecar/ (Python + DirectML/CUDA)  │
                 │  31 módulos abiertos (.py),         │
                 │  Mirada incluida (partes.py)        │
                 └─────────────────────────────────────┘
```

### Separación de ventanas (por qué es rápido y estable)
- **`wp` (Fondo animado):** incrustada detrás de los iconos del escritorio mediante el truco clásico de `Progman` / `WorkerW` en Win32. Cuando `vigilar_escritorio` detecta que el usuario reinició `explorer.exe` (un `Progman` nuevo), relanza y reancla automáticamente el fondo y los widgets.
- **`widgets_capa` (Capa de widgets ornamentales Rust):** solo se crea cuando el tema activo tiene al menos 1 widget Rust; se ancla al mismo `WorkerW` **debajo de los iconos del escritorio**, con click-through inteligente y ocultamiento automático en *Solo fondo* (`Win+Alt+H`).
- **`barra` (Barra superior flotante):** ventana transparente con cristal líquido, lista de apps abiertas, métricas del equipo y visualizador WASAPI.
- **`menu` (Menú rápido `Win+Alt+Espacio`):** ventana transparente con entrada/salida suave, buscador instantáneo, prefijos y selector de estilos en vivo.
- **`studio` (Wallposelenia Studio):** ventana principal de configuración y 9 mini-apps con pestañas.

---

## 3. Núcleo nativo en Rust (`flor_shell/src/`)

El backend cuenta con **189 comandos Tauri registrados**, **33 tests unitarios** (`cargo test` 33/33) y **0 advertencias** en compilación `--release --features publico`.

| Módulo | Responsabilidad | Detalles técnicos clave |
|---|---|---|
| [`main.rs`](flor_shell/src/main.rs) | Orquestador principal, ciclo de vida Tauri, Win32 WorkerW, bandeja, atajos globales, WASAPI Loopback 32 bandas, OCR WinRT, XInput/WinMM, Biblioteca, Reglas y recuperación tras reinicio de Explorer | Hilo único COM para medios (`NPSMSvc` controlado: ~48 hilos estables), `vigilar_escritorio` con detección de oclusión multi-ventana, `spawn_blocking` para I/O sin congelar la UI. |
| [`widgets_rust.rs`](flor_shell/src/widgets_rust.rs) | Catálogo de 10 widgets ornamentales nativos + CRUD de widgets propios del usuario | Persistencia por tema en `widgets_temas.json`; widgets propios en `widgets_usuario\<slug>\widget.json` con sanitizador estricto de HTML/CSS; métricas ligeras sin despertar NVML en batería. |
| [`ajustes_rust.rs`](flor_shell/src/ajustes_rust.rs) | Lectura/escritura nativa de `escena.json` (widgets clásicos, bordes, efectos tras la figura) + kit JS embebido | Reemplaza `ajustes.py`; incluye `kit_embebido\` dentro del `.exe` mediante `include_bytes!`; guarda de forma atómica tanto en Proyectos como en el fondo instalado y soporta fondos de solo vídeo. |
| [`paleta_rust.rs`](flor_shell/src/paleta_rust.rs) | Extracción de paleta OKLab + k-means + contraste WCAG + exportador/aplicador multi-app | Genera `vivaldi_tema.zip` nativamente (escritor ZIP + `crc32fast`), parsea JSONC en VS Code/Antigravity/Cursor, aplica a Vivaldi, Windows Terminal, Obsidian, GlazeWM, Discord y Spicetify con respaldo `.antes-flor`. |
| [`restaurar.rs`](flor_shell/src/restaurar.rs) | Restauración quirúrgica de colores en cada aplicación | Devuelve únicamente las claves/bloques modificados por Wallposelenia sin sobrescribir cambios posteriores del usuario en `settings.json`, Obsidian o GlazeWM. |
| [`temas_shell.rs`](flor_shell/src/temas_shell.rs) | Persistencia por tema de barra de tareas, barra superior y menú rápido | Almacena perfiles en `temas_shell.json`; caché atómica `SHELL_GEN` (`0 %` CPU en reposo) y guardado rápido desde `Win+Alt+Espacio`. |
| [`cristal.rs`](flor_shell/src/cristal.rs) | Motor de cristal líquido y muestreo del fondo para menús y barras | Recorta y promedia la región exacta del fondo bajo cada ventana transparente para dar refracción real coherente con el wallpaper. |
| [`equipo.rs`](flor_shell/src/equipo.rs) | Telemetría del equipo (CPU, RAM, Disco C:, Red y GPU NVIDIA opcional) | Carga `nvml.dll` de forma dinámica y opcional (en AMD/Intel devuelve `gpu_hay: false` sin fallo); suelta NVML en batería para evitar despertar la dGPU. |
| [`lectura_rust.rs`](flor_shell/src/lectura_rust.rs) | Lector nativo de Manga (`.cbz`/`.zip`/carpetas) y PDF | Un solo hilo conserva abierto el documento PDF y lo libera tras 60 s de inactividad (eliminó fugas de handles: 351 → 353 en 400 páginas). |
| [`portadas_rust.rs`](flor_shell/src/portadas_rust.rs) | Buscador automático de pósters para Anime, Películas y Juegos | Consulta AniList GraphQL (anime), Steam Store (juegos) y Wikipedia/Wikimedia EN→ES (películas) en Rust puro vía `ureq`, con respaldo opcional a fotograma `ffmpeg`. |
| [`optimizar_rust.rs`](flor_shell/src/optimizar_rust.rs) | Optimizador nativo de escenas y activos pesados | Port de `optimizar_viva.py` a Rust; reescala y comprime capas pesadas para acelerar arranque y bajar VRAM. |
| [`ligero.rs`](flor_shell/src/ligero.rs) | Modo Fondo Ligero (grabador determinista WebGL2 → vídeo bucle) | Renderiza un ciclo limpio de 10 s a 30 fps con reloj propio cuadro a cuadro para que cualquier PC genere vídeos sin tirones. |
| [`vigilante.rs`](flor_shell/src/vigilante.rs) | Monitor interno de salud del proceso | Registra cada 5 min en `vigilante.log` el conteo real de hilos y handles y avisa si superan 300 hilos o 8 000 handles. |

---

## 4. Protocolos internos de contenido

Wallposelenia no levanta servidores HTTP abiertos en red; usa protocolos personalizados de Tauri v2 aislados bajo CSP estricta (`tauri.conf.json`):

| Protocolo | Uso |
|---|---|
| `flor://` | Sirve el fondo animado activo (`index.html`, `engine.js`, `shader.glsl`, texturas, `escena.json`) con cabeceras anti-caché (`no-store`). |
| `prev://` | Sirve la **vista previa real en vivo** (`preview_widgets.html`) dentro del editor de Widgets del Studio, priorizando el kit embebido. |
| `vid://` | Streaming local con soporte **HTTP `Range` (`206 Partial Content`)** para Anime/Vídeos, subtítulos `.srt`→WebVTT al vuelo, Música local, páginas de Manga/PDF y portadas. |
| `cap://` | Capturas de pantalla GDI en memoria y galería de recortes recientes. |
| `ico://` | Iconos HD extraídos nativamente de ejecutables Windows (`.exe`/`.lnk`) para el menú rápido, la barra superior y la Biblioteca de Juegos. |
| `clip://`, `vista://`, `cara://` | Miniaturas, vista rápida del fondo y carátula multimedia WinRT con cabeceras CORS locales. |

---

## 5. Motor de fondos animados WebGL2 (`flor_shell/motor/`)

Compuesto por [`engine.js`](flor_shell/motor/engine.js), [`shader.glsl`](flor_shell/motor/shader.glsl), [`scene-loader.js`](flor_shell/motor/scene-loader.js) e [`index.html`](flor_shell/motor/index.html):

- **Especialización de shaders por escena:** al cargar `escena.json`, el motor compila `#define HAY_*` únicamente para las capas presentes, evitando ramificaciones muertas por píxel.
- **Límite de capas:** hasta **20 capas de shader** simultáneas + hasta **32 capas totales** (las partículas 2D no consumen huecos de shader).
- **Malla elástica de cabello + cadenas Verlet de 4 nodos:** construye una malla de triángulos WebGL2 soldada al cráneo en lockstep con la respiración y el giro 2.5D, más mechones independientes con física de 4 nodos, cepillado táctil 2D con el cursor, sombra proyectada sobre el cuerpo y brillo sedoso direccional.
- **Acabado visual en 1 pasada GPU:** 5 presets (*Original*, *Anime Vivo*, *Nocturno Cine*, *Cristal Nítido*, *Ultra Ligero*) con CAS-lite, bloom suave y contraluz post-pelo sin framebuffers adicionales.
- **14 tipos de partículas y atmósferas:** `destellos`, `burbujas`, `polvo`, `nieve`, `lluvia`, `petalos` (`petalo`, `elipse`, `hoja`, `pluma`, `cristal`, `estrella`), `luciernagas`, `bokeh`, `fugaces`, `brasas`, **`mariposas`**, **`ondas`**, **`aurora`** y **`haces`**.
- **Gestión inteligente de energía y multimonitor:**
  - Divisor entero de VSync (`15 / 24 / 30 / 60 / 72` FPS), modo `ahorro` automático con batería y modo `juego`.
  - Intercalado de VSync y escala al 85 % en monitor secundario, o modo *Solo monitor principal* (~-50 % GPU/RAM).
  - Recuperación automática ante pérdida de contexto WebGL (`webglcontextlost`).

---

## 6. Sistema de Widgets, Bordes y Efectos detrás de la figura

### A. 10 Widgets Ornamentales Nativos en Rust (`widgets_rust.rs` + `widgets_rust.js`)
Sustituyen por completo a los antiguos widgets retro y **se sincronizan automáticamente** con el estilo de cristal de tu barra/menú (`12 estilos de joyas.js + Liso + 0 % transparente`) y con la paleta del fondo activo:

1. **Reloj Astral** — hora, fecha y fase decorativa alineada con ornamento superior SVG propio por estilo.
2. **Altar de Música** — carátula real WinRT, título/artista, progreso en vivo y visualizador WASAPI.
3. **Espectro Prisma** — barras de audio reactivas en tiempo real.
4. **Medidor Elemental** — CPU, RAM y Disco C: sin despertar NVML en batería.
5. **Calendario Lunar** — fecha actual, semana y fase lunar calculada en local.
6. **Brújula del Clima** — clima local opcional vía Open-Meteo (sin API keys).
7. **Pergamino de Notas** — notas rápidas persistentes en escritorio.
8. **Reloj de Enfoque** — temporizador Pomodoro integrado.
9. **Gema de Energía** — estado de batería/carga con aviso visual.
10. **Tarjeta de Personaje** — ficha ornamental personalizable del fondo activo.

### B. Creador de Widgets Propios (`Mis widgets`)
Cualquier usuario puede diseñar widgets propios en el Studio (modo visual sin código o HTML/CSS sanitizado) usando variables dinámicas (`{{hora}}`, `{{fecha}}`, `{{cpu}}`, `{{ram}}`, `{{disco}}`, `{{bateria}}`, `{{cancion}}`, `{{artista}}`, `{{clima}}`), guardarlos en `%LOCALAPPDATA%\FlorDeNoche\widgets_usuario\<id>\widget.json` e importarlos/exportarlos en JSON.

### C. 10 Efectos Universales detrás de la figura (`kit_embebido/rice.js`)
Auto-centrados a partir de la silueta `alpha.png` del personaje, tintados con la paleta activa y con refuerzo automático de contraste en fondos claros/pastel: `halo_divino`, `circulo_arcano`, `alas_etereas`, `aurora_liquida`, `lluvia_estelar`, `petalo_viento`, `ondas_sonoras`, `brasas_fenix`, `niebla_cristal` y `portal_prisma`.

---

## 7. Motor de Paleta de Colores y Restaurar fino

- **Extracción perceptual (OKLab):** `paleta_rust.rs` agrupa los colores dominantes de la lámina en espacio OKLab, calcula acentos primario/secundario y garantiza legibilidad de texto (contraste WCAG).
- **Vista previa en vivo (`Vivaldi | VS Code`):** muestra en el Studio una réplica fiel de cómo lucirán las pestañas, la barra lateral y el editor antes de aplicar.
- **Aplicaciones soportadas:**
  - **Vivaldi:** genera `vivaldi_tema.zip` nativo + `vivaldi_hud.css` (con detección segura de perfil y aviso si está abierto).
  - **VS Code / Antigravity / Cursor:** parser tolerante a JSONC (comentarios `//`, `/* */` y comas finales) que actualiza `workbench.colorCustomizations` preservando el resto del archivo.
  - **Windows Terminal:** esquema cromático nativo.
  - **Obsidian:** detecta bóvedas desde `obsidian.json`, genera snippet CSS y valida `appearance.json` antes de escribir.
  - **GlazeWM, Discord (Vencord/BetterDiscord) y Spicetify:** exportación y aplicación segura conservando comentarios y transparencia alfa.
- **Seguridad:** crea un único respaldo `.antes-flor` antes de la primera modificación y `restaurar.rs` permite revertir **solo** las propiedades tocadas por Wallposelenia.

---

## 8. Barras de cristal, Menú rápido y Asistente Luma

- **12 estilos de cristal elemental (`joyas.js`):** *Viento, Roca, Rayo, Hoja, Marea, Llama, Escarcha, Carmesí, Luna, Mecanismo, Abismo, Experimento* + *Liso* + deslizador de opacidad hasta **`0 %`** (solo iconos y texto nítidos).
- **Guardado por tema (`temas_shell.rs`):** cada fondo guarda su combinación de barra superior, barra de tareas y menú rápido; al cambiar de wallpaper, todo cambia en sincronía.
- **Siempre encima (`reserva.rs`):** la barra reserva su franja como la barra de tareas (AppBar), así que las ventanas maximizadas empiezan a su lado y no la tapan; con un vídeo o un juego a pantalla completa se esconde. Viene marcado; al desmarcar «Siempre visible encima de las ventanas» vuelve a vivir solo sobre el escritorio.
- **Menú rápido (`Win + Alt + Espacio`):** buscador de apps/fondos/biblioteca + 7 prefijos integrados (`=` calculadora/monedas, `+` notas/recordatorios, `~` favoritos, `>` ventanas abiertas, `&` colocar ventanas, `#` escenas, `@` biblioteca) + botón pincel para cambiar y guardar el estilo en vivo.
- **Asistente Luma (`personajes.js` + `mascota.js`):** diseño vectorial minimalista en cristal líquido tintado con la paleta activa, disponible en Studio y opcionalmente en el escritorio, con base de conocimiento local bilingüe (`ES / EN`) sin conexión.

---

## 9. Las 9 herramientas integradas activas

Todas verificadas (187 llamadas de UI ↔ 189 comandos Rust, `0` enlaces rotos) y ejecutándose en **Rust nativo sin Python**:

1. **Biblioteca:** Animes/Vídeos (pósteres auto AniList/Wikipedia, subtítulos `.srt`/`.vtt`, saltar intro `+85 s`, reanudar minuto exacto), Juegos externos/portables (icono HD, Modo Juego automático, horas jugadas), Manga/PDF (`.cbz`/`.zip`/carpetas/`.pdf` con modo Manga y Webtoon) y Música local (ecualizador 5 bandas WebAudio).
2. **Barras y menú por tema:** configuración completa de barra superior, menú rápido y barra de tareas de Windows (con puente automático a TranslucentTB si existe).
3. **Captura, OCR y Grabador:** recorte de región, pantalla completa, retraso 3 s, Cuentagotas `11×11`, **OCR nativo Windows 11 (`T`)** sin descargas, y grabador MP4/GIF *(FFmpeg opcional)*.
4. **Audio y Enfoque:** mezclador de volumen/silencio por app (WASAPI), Pomodoro circular con campana y sonido ambiental offline.
5. **Controles (PS4 / PS5 / Xbox):** XInput + WinMM DirectInput (sin DS4Windows), nivel de batería, barra LED USB, probador de drift, Mando multimedia global (*Sofá* o *Combo seguro*) y Ratón sofá.
6. **Modos, Luma y Ventanas:** perfiles 1 clic, control de Luma, fijar ventanas *Always on Top* con opacidad y reglas automáticas (`vigilar_reglas`).
7. **Monitor, Limpieza y Red:** CPU/RAM/Disco/Top procesos, limpiador seguro (`%TEMP%` y caché), ping/IP/Wi-Fi, gestor reversible de inicio de Windows y actualizador `winget`.
8. **Notas y Recordatorios:** lista sincronizada con el menú rápido (`+`).
9. **Perfilador de Juegos y Energía:** planes de energía Windows (`powercfg`), liberar RAM segura y registro de horas jugadas.

*(Otras 4 tarjetas — Recortador de Clips, Imagen IA/EXIF, Caja PDF/Ordenar y Móvil Android/QR — permanecen marcadas como **«Próximamente»** porque dependen de herramientas externas adicionales y no se activan en esta versión.)*

---

## 10. Pipeline «Crear con IA» y Mirada (100 % Open Source)

Toda la carpeta [`sidecar/`](sidecar/) es **100 % código abierto (licencia MIT con atribución Wallposelenia Studio / Mistic_Labs / Katharos91)**, dividida en dos capas claras:

- **30 módulos de física, capas y efectos (`.py`):**
  - **Física y capas:** `generar_escena.py`, `huesos.py`, `mechones.py`, `piezas.py`, `pelo_frontal.py`, `vuelo.py`, `preparar.py`, `flor_sidecar.py`.
  - **Efectos automáticos:** `efectos_fondo.py` (detector mejorado de agua y plantas sin tope artificial del 20 %, recortes CLIP sin barras grises y activación automática de `ondas`, `mariposas`, `aurora` y `haces`, calibrado contra 28 láminas únicas con 0 falsas alarmas), `orbita.py` (lunas en órbita), `fuegos.py` (pirotecnia con protección de torres y luna), `detectar_lunas.py`.
  - **Segmentación auxiliar y refinado:** `accesorios.py`, `armas_gemas.py`, `mascaras.py`, `personajes.py`, `segmentar.py`, `rellenar.py`, `separar_fondo.py`, `instancias.py`, `refinar_cuello.py`, `refinar_piel.py`, `recuperar_color.py`, `calidad.py`.
- **Módulo «Mirada» abierto ([`sidecar/studio/partes.py`](sidecar/studio/partes.py)):**
  - Motor de segmentación semántica de 14 clases para ilustración anime con voto de 3 redes DINOv2 (CUDA `partes-dino*.pt` en NVIDIA ≥ 6 GB y DirectML `partes-dino*.dml.onnx` en AMD Radeon / Intel).
  - Publicado con su código fuente completo y encabezado de autoría de **Wallposelenia Studio / Mistic_Labs / Katharos91** para que cualquiera pueda auditarlo, instalarlo en 1 clic o contribuir mejoras.

### Instalación entera y fácil (1 solo instalador)

- Al ejecutar **`WallposeleniaSetup-v1.0.5-beta.exe`**, el usuario elige:
  1. **Instalación base instantánea (`~3,6 MB`, 0 Python):** Studio + motor WebGL2 + 10 widgets Rust + paleta + barras + 9 apps + guía visual bilingüe con Luma.
  2. **Casilla opcional «Crear con IA + Mirada» (marcada por defecto mientras no esté instalado):** ejecuta [`instalar-crear-ia.ps1`](flor_shell/instalador/instalar-crear-ia.ps1), que detecta automáticamente si hay GPU **NVIDIA ≥ 6 GB (CUDA 12.6)** o **AMD Radeon / Intel (DirectML)**, crea un Python 3.11 aislado en `%LOCALAPPDATA%\FlorDeNoche\python-env`, instala las librerías, descarga los paquetes públicos de modelos desde GitHub Release `v1-beta` (`Wallposelenia-Modelos-Base.zip` + `Mirada-CUDA` o `Mirada-DML`) y HuggingFace (`CLIP` + `GroundingDINO`), y configura `FLOR_SIDECAR`, `FLOR_MODELS_DIR` y `FLOR_PYTHON` automáticamente.

---

## 11. Compatibilidad de hardware (AMD, Intel y NVIDIA) y rendimiento medido

### Matriz de compatibilidad GPU / CPU

| Componente | NVIDIA (GeForce / RTX) | AMD (Radeon RX / APU) | Intel (UHD / Iris / Arc) |
|---|---|---|---|
| **Studio + Motor WebGL2 + Widgets + Paleta + 9 Apps** | Verificado en hardware (ANGLE/D3D11) | **Compatible por arquitectura** (WebGL2/ANGLE estándar, `x86_64` MSVC; *pendiente prueba física en Radeon dedicada*) | Verificado en hardware (iGPU) |
| **Medidor GPU en barra superior (`equipo.rs`)** | Completo (°C, %, VRAM, W vía NVML) | Uso, VRAM y °C según el controlador (DXGI y contadores de Windows) | Igual que AMD; muchas iGPU no publican °C |
| **«Crear con IA» (`sidecar/`)** | **CUDA** automático si VRAM ≥ 6 GB; si no, DirectML/CPU | **DirectML (`DmlExecutionProvider`)** automático vía `onnxruntime-directml` + modelos `.dml.onnx` (LaMa en CPU) | **DirectML** automático + respaldo seguro a CPU |

### Rendimiento real medido (`vigilante.log` y pruebas de campo)
- **Estabilidad de proceso (`flor_shell.exe` tras 86 min continuos):** `48` hilos, `973` handles, `73,5 MB` RAM, `0` crashes.
- **Fondo WebGL2 visible (1 pantalla, `engranajes-nuevo`):** ~23 % GPU 3D, `~0,18 s` de reanudación tras destapar.
- **Fondo tapado por ventana maximizada / juego:** **`0 %` GPU 3D** (~10 % de 1 núcleo en espera).
- **Lector PDF (`lectura_rust.rs`):** 351 → 353 handles tras 400 páginas (sin fugas).

---

## 12. Soporte bilingüe Español / Inglés (`ES / EN`)

- **En la aplicación (`ui/i18n.js` + `ui/personajes.js`):**
  - Detección automática del idioma de Windows en el primer arranque (`en` si el sistema está en inglés, `es` en caso contrario).
  - Botón rápido **`ES / EN`** en la barra lateral del Studio que traduce al instante Studio, Menú rápido, Barra superior, Widgets ornamentales y las respuestas locales de **Luma**, sincronizando todas las ventanas abiertas mediante `localStorage['flor.lang']`.
- **En el instalador y la web:**
  - `guia_luma.html` (abierta automáticamente durante la instalación) incluye soporte bilingüe `ES / EN` en vivo.
  - Repositorio con [`README.md`](README.md) (español) y [`README.en.md`](README.en.md) (inglés), más landing bilingüe en `flor_shell/docs/` y `flor_shell/docs/en/`.

---

## 13. Instalador, distribución, seguridad y privacidad

- **Instalador público (`WallposeleniaSetup-v1.0.5-beta.exe`, `3,7 MB`):**
  - NSIS 3 Unicode + HiDPI + tema oscuro DWM (`#0E101E`), instalación por usuario en `%LOCALAPPDATA%\FlorDeNoche` (**sin permisos de administrador**).
  - Al iniciar la copia de archivos, extrae `guia_luma.html` en `$PLUGINSDIR` y la abre automáticamente en el navegador para acompañar al usuario durante la instalación (omitido en modo silencioso `/S`), además de crear el acceso directo *Guía visual con Luma* en el Menú Inicio.
  - Incluye el fondo procedural 100 % original *Aurora Nocturna* y desinstalador limpio en *Configuración → Aplicaciones* (nunca borra tus proyectos en *Documentos*).
- **Integridad y SmartScreen:** cada versión publica su archivo `.sha256` oficial junto al ejecutable en GitHub Releases para verificación en PowerShell (`Get-FileHash`).
- **CSP estricta (`tauri.conf.json`):** bloquea `object-src`, restringe `script-src` a `'self'` y limita la red externa únicamente a APIs públicas sin claves (Open-Meteo clima y tasas de cambio opcionales).

---

## 14. Guía para desarrolladores: compilar, probar y extender

### Requisitos
- Windows 10/11 (x64) con Rust estable (`msvc` toolchain) y Visual Studio Build Tools C++.

### Comandos principales
```powershell
# 1. Ejecutar las pruebas unitarias de Rust
cargo test

# 2. Comprobar compilación pública (sin yt-dlp ni dependencias externas)
cargo check -p flor_shell --features publico

# 3. Compilar ejecutable de producción
cargo build --release -p flor_shell --features publico

# 4. Empaquetar instalador NSIS (+ SHA-256)
powershell -ExecutionPolicy Bypass -File .\flor_shell\instalador\construir_instalador.ps1 -Version v1.0.5-beta -Etiqueta "v1.0.5 Beta"
```

### Cómo añadir un widget propio o un efecto de fondo nuevo
- **Widget propio:** añade una carpeta en `%LOCALAPPDATA%\FlorDeNoche\widgets_usuario\<mi-widget>\widget.json` o usa el editor integrado *Widgets → + Añadir → Crear widget propio*.
- **Efecto automático en «Crear»:** crea un módulo con `poner(salida)` en `sidecar/studio/`, pruébalo contra todo tu banco de láminas con su bloque `if __name__ == '__main__':` y conéctalo tras `escena.json guardado` en `generar_escena.py`.
