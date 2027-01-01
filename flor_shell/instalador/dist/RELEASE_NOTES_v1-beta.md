# Wallposelenia Studio — v1 Beta (`1.0.0-beta.1`)

Primera beta pública 100 % nativa en **Rust + Tauri v2 + WebGL2** para Windows 10 y Windows 11.

- **Instalador:** `WallposeleniaSetup-v1-beta.exe` (**3,52 MB**, sin permisos de administrador, **0 MB de Python**)
- **SHA-256:** `BB489986B5F45A51E12A62D7DA6A1BD097AF032D80DB7A162B971D85F8BD940A`

```powershell
Get-FileHash .\WallposeleniaSetup-v1-beta.exe -Algorithm SHA256
```

## Novedades principales de v1 Beta

- **Guía visual interactiva con Luma durante la instalación:** mientras el instalador copia los archivos, Luma abre automáticamente una guía visual interactiva (`guia_luma.html`) de 6 pasos con capturas reales, explorador interactivo de prefijos de `Win+Alt+Espacio` y atajos esenciales (y queda guardada en tu Menú Inicio).
- **100 % Rust nativo sin Python:** widgets, bordes, paleta multi-app, restaurar fino, barras y menú por tema, lector de Manga/PDF sin fugas de handles, portadas automáticas y optimizador corren dentro de `flor_shell.exe`.
- **10 nuevos widgets ornamentales en Rust + creador de widgets propios:** se adaptan automáticamente a los 12 estilos de cristal de las barras y el menú (`+ Liso + 0 % transparente`) y viven siempre debajo de los iconos del escritorio.
- **10 efectos universales detrás de la figura + vista previa real en vivo (`prev://`):** ves en el Studio exactamente lo que quedará en tu escritorio antes de pulsar *Aplicar*.
- **Paleta multi-app con vista previa `Vivaldi | VS Code` y Restaurar fino:** aplica colores OKLab a Vivaldi, VS Code, Antigravity, Cursor, Windows Terminal, Obsidian, GlazeWM, Discord y Spicetify guardando respaldo `.antes-flor`.
- **Barras y menú rápido (`Win + Alt + Espacio`) guardados por tema:** barra superior flotante con visualizador de audio, barra de tareas de cristal y menú rápido con prefijos (`= + ~ > & # @`).
- **9 mini-apps activas en Rust nativo:** Biblioteca (Anime/Vídeos, Juegos externos con Modo Juego 0 % GPU, Manga/PDF, Música con EQ 5 bandas), Captura + OCR nativo Windows 11 + Cuentagotas, Mezclador WASAPI + Pomodoro, Controles PS4/PS5/Xbox directos (sin DS4Windows), Modos/Luma/Ventanas, Monitor/Red/Limpieza, Notas y Perfilador de Juegos/Energía.
- **Estabilidad y rendimiento medidos:** pausa automática a `0 %` GPU al tapar el monitor (vuelve en ~0,18 s), recuperación automática tras reiniciar el Explorador de Windows, Modo Fondo ligero (vídeo en bucle 30 fps) y vigilante integrado de hilos/handles.

## Qué se instala (y opcionales)
- **Base incluida (~25 MB en disco):** `flor_shell.exe`, motor WebGL2, fondo de muestra *Aurora Nocturna* y guía visual con Luma. Solo requiere WebView2 (ya incluido en Windows 11/10).
- **FFmpeg (opcional, ~90 MB):** instalable en 1 clic desde *Inicio* únicamente si quieres grabar pantalla en MP4/GIF o sacar miniaturas automáticas de vídeos locales.
