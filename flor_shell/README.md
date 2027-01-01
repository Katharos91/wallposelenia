# Wallposelenia Studio

> **Publicador:** **Mistic_Labs** · 🌐 [English](README.en.md)

**Wallposelenia Studio** *(por **Mistic_Labs**)* es un estudio de escritorio completo y 100 % local para **Windows 10 y 11** construido con **Rust + Tauri v2 + WebGL2** — **una sola edición completa y gratuita**, sin cuentas ni suscripciones.

## Características principales (Edición Completa)
- **Fondos animados por GPU hasta 144 Hz:** motor WebGL2 con especialización de shader por escena, malla elástica y **huesos en pelo y telas**, partículas, **pirotecnia/fuegos artificiales**, halos con color propio y sincronización exacta por divisor de VSync.
- **0 % GPU al jugar y reanudación en ~0,18 s:** pausa automática cuando un juego, una ventana maximizada o varias ventanas juntas cubren el monitor; corta cursor, datos y audio cuando todos los monitores están tapados y se autorrecupera si se cae el driver de vídeo.
- **«Crear con IA» 100 % local (opcional en el instalador):** convierte tus ilustraciones estáticas en fondos vivos en tu propia PC — huesos en pelo y telas, vuelo automático de faldas/capas/lazos en una sola brisa, fuegos artificiales con protección de edificios/luna, halos de gemas y parpadeo con cabeza inclinada.
- **Modo «Fondo ligero»:** hornea cualquier fondo animado WebGL2 a un vídeo en bucle fluido (`30 fps`, reloj propio sin tirones incluso en PCs modestos) manteniendo la pausa por monitor tapado.
- **Barra superior flotante, Menú rápido (`Win+Alt+Espacio`) y Solo fondo (`Win+Alt+H`):** buscador de apps, cambio instantáneo de tema (~40–150 ms), rutinas (*Cine, Juego, Estudio*), atajo para ocultar widgets al instante y prefijo `@` para tu biblioteca. La barra y el menú son de cristal líquido; el menú y la barra de tareas de Windows tienen además doce estilos.
- **Paleta dinámica del escritorio:** detección automática del perfil de **Vivaldi**, extracción con contraste WCAG verificado y aplicación con respaldo automático para **Vivaldi, Windows Terminal, Obsidian, VS Code y GlazeWM** (más exportación a Firefox/Zen, Discord/Vencord, Spicetify y CSS).
- **Biblioteca local y 9 mini-apps activas (+ 4 próximamente):** anime, películas, juegos externos, manga/PDF y música con **portadas automáticas silenciosas** (AniList, Wikipedia/Wikimedia y respaldo offline `ffmpeg`), **Modo Sofá** (mandos PS4/PS5/Xbox), Captura/OCR, Mezclador WASAPI, Pomodoro, Notas y Monitor del sistema.
- **100 % local y privado:** tus archivos, temas y configuraciones se quedan en tu equipo.

## Requisitos
- **Windows 10 (1903+) o Windows 11** de 64 bits.
- **Microsoft Edge WebView2 Runtime** (incluido por defecto en Windows 11).
- GPU compatible con Direct3D 11 / WebGL2 (integrada o dedicada).
- *Opcional:* `FFmpeg` para Modo Fondo ligero y miniaturas de vídeo (ofrecido desde Inicio).

## Instalación y desinstalación
- **Instalador de 1 pantalla con selector de disco:** elige en qué disco instalar programa, Python base y la casilla opcional de **«Crear con IA»** local (~3,25 GB aligerados en disco), comprobando espacio libre real y **sin pedir permisos de administrador**.
- Incluye el fondo animado procedural original **Aurora Nocturna** para que el escritorio cobre vida desde el primer segundo.
- **Nota sobre Windows SmartScreen:** al ser un proyecto independiente sin certificado de firma comercial, Windows puede mostrar *"Windows protegió su PC"* la primera vez. Verifica el `.sha256` oficial y haz clic en **Más información → Ejecutar de todas formas**.
- Para desinstalar, usa **Configuración de Windows → Aplicaciones instaladas → Wallposelenia Studio** (limpia incluso instalaciones en otro disco y protege tus proyectos).

## Privacidad y seguridad
Consulta [PRIVACY.md](PRIVACY.md), [LICENSE.txt](LICENSE.txt) y [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).
