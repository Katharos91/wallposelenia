# Registro de cambios — Wallposelenia Studio

## v1.0.5 Beta (01-01-2027) — `[Claude — Sonnet 5.6]`
- La barra de arriba se ve por encima de las ventanas y reserva su franja, como la barra de tareas: las maximizadas empiezan debajo. A pantalla completa se esconde. Al actualizar queda así una vez; se puede desmarcar en el Studio.
- El panel del equipo muestra la temperatura del equipo cuando Windows la publica (sin permisos de administrador).
- El instalador trae marcado «Crear con IA» si todavía no está instalado.

## v1.0.4 Beta (01-01-2027) — `[Claude — Sonnet 5.6]`
- «Crear» público hace los mismos pasos que la edición anterior: agranda primero toda la lámina, y vuelven `original_hd.png`, las lunas en órbita y lo que sale de él. Comparado en una lámina de 1920: mismos archivos y misma escena.
- La barra de progreso de «Crear» vuelve a avanzar.
- Si quedaba una edición anterior instalada, al actualizar manda la pública.
- `crear.log` anota los segundos de cada paso.

## v1.0.3 Beta (01-01-2027) — `[Claude — Sonnet 5.6]`
- El panel del equipo muestra también las gráficas AMD e Intel: nombre, uso, memoria y temperatura (si el controlador la publica).

## v1.0.2 Beta (01-01-2027) — `[Claude — Sonnet 5.6]`
- «Crear con IA» se instala dentro del propio instalador, sin abrir PowerShell.
- Actualizar desde la edición anterior ya no falla con «No module named pip».
- Las casillas del último paso del instalador se leen.

## v1.0.1 Beta (01-01-2027): licencia MIT e instalación desde cero — `[Claude — Sonnet 5.6]`
- **Licencia MIT** en todo el código propio (`LICENSE`); sustituye al acuerdo de usuario anterior. Modelos y librerías de terceros en `THIRD_PARTY_LICENSES.txt`.
- **Instalador de «Crear»:** versiones fijas (`requirements-*.lock`), modelos verificados por SHA-256, CLIP y GroundingDINO ya no bajan los pesos repetidos (unos 6 GB menos), instala Python 3.11 y Visual C++ si faltan.
- **«Crear»:** la súper-resolución va por bloques; con imágenes grandes se quedaba sin memoria de vídeo.
- **Carpeta elegida al instalar:** el programa encuentra el motor y «Crear» aunque no se instale en `%LOCALAPPDATA%`.

## v1 Beta (`1.0.0-beta.1`, 31-12-2026): paquete público sin Python + guía visual con Luma durante la instalación — `[Gemini — Gemini 4 Neon (High)]`
- **Instalador público listo (`instalador\dist\WallposeleniaSetup-v1-beta.exe`, la huella vigente está en la página de la Release):** compilado con `--features publico` (`1.0.0-beta.1`), 100 % Rust nativo sin Python (`0` scripts Python empaquetados), motor WebGL2 sincronizado y fondo de muestra *Aurora Nocturna*.
- **Guía visual interactiva con Luma (`instalador\guia_luma.html`, `docs\guia.html`, `GUIA_LUMA.md`):** 6 pasos visuales con Luma animada, capturas reales y explorador interactivo de prefijos de `Win+Alt+Espacio`. Integrada en `WallposeleniaSetup.nsi` y `WallposeleniaCompleto.nsi` para abrirse automáticamente mientras se instala y quedar en el Menú Inicio. Cerebro local de Luma actualizado en `ui\personajes.js`.
- **Sidecar «Crear» (`studio\efectos_fondo.py`):** detección mejorada de agua y plantas + `ondas`, `mariposas`, `aurora` y `haces` enganchados en `generar_escena.py` (probados contra las 28 láminas únicas del banco).

## 31-12-2026: widgets, paleta y optimizador sin Python (widgets, efectos tras la figura, paleta y barras por tema) — `[Gemini — Gemini 4 Neon (High)]`
**«Crear» (sidecar instalado) `[Claude — Sonnet 5.6]`:** lunas en órbita automáticas (`studio/orbita.py`) y sin parpadeo con ojos cerrados (`_capas_de_ojos`). Sin llevar al paquete.
**Paleta y Widgets siguen al fondo puesto `[Claude — Sonnet 5.6]`:** se quedaban con el primer fondo cargado (`ui/studio.html`). Instalado; sin verificar en pantalla. Respaldo `flor_shell.exe.antes-paleta-31-12`.
**Reinicio del Explorador `[Claude — Sonnet 5.6]`:** `vigilar_escritorio` detecta un Progman nuevo y relanza la app (`relanzar`, `main.rs`). `cargo test` 33/33, instalado; Probado reiniciando el Explorador (1 pantalla): la app se relanzó y recuperó fondo y widgets. Respaldo `flor_shell.exe.antes-explorador-31-12`.
**Widgets bajo los iconos `[Claude — Sonnet 5.6]`:** la capa `widgets_capa` cuelga del mismo WorkerW que el fondo (`bajo_iconos`, `main.rs`). Instalado junto con el arreglo de fondo de solo vídeo; verificado con captura en 1 pantalla. Sin probar: 2 pantallas, reinicio del Explorador. Respaldo `flor_shell.exe.antes-bajo-iconos-31-12`.
**Fondo de solo vídeo `[Claude — Sonnet 5.6]`:** con uno puesto, Widgets enseñaba otro fondo y «Aplicar» daba «proyecto desconocido» (fallo del port). Arreglado en `ajustes_rust.rs`; `cargo test` 33/33. Prueba Intel/NVIDIA sin cambiar código: con fondo de vídeo, Intel usa 41 % de núcleo y 697 MB frente a 82 % y 1463 MB; falta repetir con el motor animado.
**Instalado con vigilante `[Claude — Sonnet 5.6]`:** `src/vigilante.rs` apunta hilos y handles cada 5 min en `%LOCALAPPDATA%\FlorDeNoche\vigilante.log` y avisa sobre 300 hilos u 8000 handles. Incluye el arreglo de la fuga del PDF. `cargo test` 32/32. Respaldo `flor_shell.exe.antes-vigilante-31-12`. Medido (1 pantalla, `engranajes-nuevo`): visible 79 % de un núcleo y ~23 % de GPU 3D; tapado ~10 % y 0 %; 938 MB; 47 hilos, ~800 handles.
**Fuga de handles en el lector de PDF `[Claude — Sonnet 5.6]`:** dejaba 1 por página (330 → 642 en 300 páginas). Ahora un solo hilo conserva el documento abierto (lo suelta a los 60 s sin uso): 351 → 353 en 400 páginas.
**Instalado 15:05 `[Claude — Sonnet 5.6]`:** lo de Anty y las dos tandas de arreglos juntos (SHA-256 `E3CFBDE2A830D0DD…`, respaldo `flor_shell.exe.antes-mas-rust-31-12`). Arranca y responde; falta probar la interfaz.
**Segunda tanda `[Claude — Sonnet 5.6]`:** «Restaurar» devuelve solo lo que cambió la paleta (`restaurar.rs`); guardar widgets escribe en las dos carpetas o deshace; lector de manga/PDF (`lectura_rust.rs`) y portadas (`portadas_rust.rs`) sin Python; el motor de la app vieja solo se copia si no hay motor propio. `caja_oss.py` queda para las herramientas en «Próximamente» y yt-dlp. Nuevas dependencias: `ureq`, `flate2`.
**Corrección `[Claude — Sonnet 5.6]`:** no es «100 % autocontenido»: portadas, manga/PDF y yt-dlp siguen con `caja_oss.py`, «Crear» con el sidecar, FFmpeg es externo y `instalar` aún copia el motor de `C:\Program Files\Flor de Noche` si existe. Arreglado sobre el port: Obsidian ya no pisa un `appearance.json` ilegible; Terminal y Obsidian no escriben sin respaldo; GlazeWM restaura, recarga y conserva comentarios y alfa; vuelven el widget y la disposición del tema, los `datos/*.json`, la paleta `auto` y `.antes-tema`. `optimizar_viva.py` portado a `src/optimizar_rust.rs`. `cargo test` 28/28.
Instalado en `%LOCALAPPDATA%\FlorDeNoche\flor_shell.exe` (`6,19 MB`, SHA-256 `9359395F33C3522F…`, con respaldo `flor_shell.exe.antes-widgets-rust-31-12` y rollback en `C:\personalizacion\rust\_respaldo_widgets_rust_31-12\rollback.ps1`) — `[Gemini — Gemini 4 Neon (High)]`. Verificado con `cargo test` (25/25 OK sin advertencias en esta compilación), `cargo check --features prueba`, pruebas reales de VS Code/Vivaldi y capturas visuales en Chrome CDP. *Nota:* los arreglos concurrentes de `[Claude — Sonnet 5.6]` (`optimizar_rust.rs`, `.antes-tema` y blindajes de Obsidian/GlazeWM/Terminal, 28/28 tests) entraron en `src/` mientras corría esta compilación y quedan listos en el código para la siguiente recompilación incremental.
- **Barras y menú por tema (`src/temas_shell.rs`, `menu.html`, `barra.html`, `studio.html`):** guarda barra de tareas, barra superior y menú rápido por cada fondo en `temas_shell.json`, con guardado rápido desde `Win+Alt+Espacio` y caché atómica `SHELL_GEN` (0 % CPU en reposo).
- **10 nuevos widgets ornamentales en Rust + widgets propios (`src/widgets_rust.rs`, `ui/widgets_rust.js`, `ui/widgets_capa.html`):** sustituyen a los retro; se adaptan en vivo a los 12 estilos de barra/menú (`joyas.js`) + `Liso` + `0 %` transparente, e incluyen creador visual/HTML en Studio (`widgets_usuario\`).
- **10 nuevos efectos universales detrás de la figura (`kit_embebido/rice.js`, `rice_widgets/widgets/rice.js`):** auto-centrados con `alpha.png`, adaptados a la paleta de cualquier fondo y con refuerzo automático de contraste en fondos claros; vista previa real en vivo (`prev://` + `preview_widgets.html`, `tauri.conf.json` CSP actualizado).
- **100 % Rust nativo sin Python (`src/ajustes_rust.rs`, `src/paleta_rust.rs`, `src/main.rs`):** `ajustes` (con `rice.js` embebido dentro del ejecutable) y `paleta` completa (extracción OKLab/WCAG, exportación `vivaldi_tema.zip` y aplicación directa a Vivaldi, VS Code/Antigravity/Cursor con JSONC, Windows Terminal, Obsidian, GlazeWM, Discord y Spicetify) ya funcionan sin instalar Python ni carpetas externas.
- **Revisión UX de Studio:** corregido bug `esc()` en `mostrarResApps`, nueva vista previa en vivo `Vivaldi | VS Code` en Paleta, apps no instaladas plegadas aparte, `#pie-anim` sin flotar sobre capas y subtítulo limpio en Barras y menú.

## 30-12-2026: el escritorio ya no acumula miles de hilos — `[Claude — Sonnet 5.6]`
Instalado solo en el PC del usuario. A los 68 minutos seguía en 43 hilos y 2 % de CPU: se da por arreglado. Sin probar: subir el volumen con música, enchufar auriculares y reiniciar el Explorador.
- `flor_shell` pedía el gestor de medios de Windows en cada lectura; con el servicio `NPSMSvc` llegaron a unos 15 000 hilos cada uno. Ahora se pide una vez (reintento como mucho cada 30 s) y `con_com` cierra COM.
- Sin mando conectado se mira cada 400 ms (antes 24) y sin mascota cada 500 ms (antes 30).
- Medido al instalar: de 11 130 hilos y 80 632 handles a unos 55 y 880; el servicio de medios, de 6 646 hilos a 70–220.
- Volver atrás: cerrar, y renombrar `%LOCALAPPDATA%\FlorDeNoche\flor_shell.exe.antes-hilos` a `flor_shell.exe`. Fuente anterior: `respaldos\antes-hilos-com-30-12\main.rs`.
- Del plan de optimización quedan sin hacer: elegir gráfica, shader, cerrar Studio del todo y el resto de sondeos (`vigilar_escritorio` no se frena: el fondo tiene que volver al instante).

## 30 y 31-12-2026: «Crear» reconoce y gasta mejor — `[Claude — Sonnet 5.6]`
Instalado solo en el PC del usuario.
- Redes de reconocimiento nuevas (s11): alas, manos y piernas que antes se escapaban; la nota de accesorios del examen baja de 0,466 a 0,397.
- **Mirada rápida y alas falsas (`.antes-opt`):** 28,8 → 15,4 s por llamada; la VRAM sube de 570 a 1345 MB y la RAM no cambia. Un «ala grande» que Mirada ve >50 % ropa se descarta.
- **«Crear», recorte (`segmentar.py.antes-opt2`):** `_sumar_pegados` 22 → 10 s y recorte fino 93,8 → 53,0 s (Cenicienta); salidas idénticas (53/53 y 66/66).
- **«Crear», tres micro-arreglos (`.antes-opt3`):** `rellenar` 11,8 → 6,4 s (Cenicienta) y 6,9 → 3,5 s (2560); `_zonas_giro` 13,3 → 4,5 s aislado; salidas idénticas. El tiempo total varía ±100 s entre corridas y no prueba nada.
- **RAM pico (`accesorios.py.antes-opt4`):** 8734 → 7445 MB en 2560; en Cenicienta 9933 → 9556, cerca del ruido. Una corrida por lámina; salidas idénticas.

## Sin empaquetar (21 al 27-12-2026) — `[Claude — Opus 5.6]` · `[Gemini — Gemini Neon (Medium)]`
Instalado solo en el PC del usuario. El motor con huesos y pirotecnia ya está también en `flor_shell\motor`, de donde salen los paquetes (24–26-12).
- **27-12 (noche), menú rápido nuevo:** una sola ventana de cristal con todo su contenido, doce estilos a elegir con el pincel, volumen y brillo en cápsulas, y logos propios en las nueve apps.
- **27-12 (noche), música en la barra de arriba:** cuatro efectos que siguen el sonido (Líquido, Barras, Anillo y Chispas) o ninguno.
- **27-12 (noche), fondos con nombre y miniatura:** sin guiones ni nombres de descarga, y la miniatura que falte se crea sola.
- **27-12 (noche), «Personalizar» en el Studio:** Widgets, Animación, Paleta y Barra de tareas, juntas. La escena «cine» ya no quita la barra.
- **27-12 (noche), arreglos del menú:** las flechas siguen respondiendo tras elegir un estilo, el cristal ya no se queda con el fondo anterior y un estilo guardado que ya no exista no deja el menú sin color.
- **27-12, barra de arriba nueva:** de cristal, con las apps abiertas, música y panel del equipo. Se despliegan calendario, clima, temporizador, recordatorios, fondos, capturas y escenas.
- **27-12, cristal en la barra de tareas de Windows:** 12 diseños a elegir en el Studio, en todas las pantallas.
- **27-12, dos pantallas:** «Extender» y «Duplicar» ya tienen en cuenta la escala de Windows. Falta probarlo dentro del programa.
- **27-12, fondo más ligero:** el motor corría sin tope de cuadros; ahora se queda en 60 (72 en una pantalla de 144 Hz), y los widgets, los pétalos y las partículas se repintan uno de cada dos cuadros. Gasta alrededor de un 20 % menos de procesador con dos pantallas.
- **27-12, widgets y bordes:** cristal líquido en todos los widgets, marcos nuevos en varios fondos y el conjunto «velada».
- **26-12, «Crear»:** las caras tumbadas no parpadean, no pone lunas falsas sobre la figura y rellena los huecos estrechos del cuerpo.
- **26-12 (noche), publicidad y capturas actualizadas `[Gemini — Gemini Neon (Medium)]`:** renovadas todas las pautas de campaña ES/EN, landing web (`docs/` y `web/`), `README.md`/`README.en.md`, los 19 gráficos PNG ES/EN y 7 capturas reales frescas (`cap_desktop`, `cap_menu`, `cap_proyectos`, `cap_crear`, `cap_widgets`, `cap_animacion`, `cap_apps`) bajo el posicionamiento de una sola edición completa gratuita y 100 % local.
- **26-12, Modo Fondo ligero (`src/ligero.rs`, `ligero.html`, `ligero.js`):** graba cualquier fondo WebGL2 como vídeo en bucle (`<nombre>-ligero`, 30 fps, 10 s) con reloj determinista para que incluso en PCs modestos salga fluido sin tirones, respetando la pausa automática por monitor tapado.
- **26-12, efectos de «Crear» instalados:** fuegos artificiales automáticos (`fuegos.py`) con protección de edificios/luna, vuelo de capas/faldas (`vuelo.py`), una sola brisa sincronizada y halos/gemas con color propio.
- **25-12, programa nuevo (`flor_shell.exe`):** al destapar el fondo vuelve a moverse en ~0,18 s (antes 1 s de media y hasta 2,2). También se para con varias ventanas que juntas cubren el monitor, y con todos los monitores tapados no recibe cursor, datos ni audio. Lleva además la detección del perfil de Vivaldi del 20-12, que no se había instalado.
- **25-12:** si se cae el proceso de la tarjeta gráfica, el fondo se recarga solo; antes quedaban las flores sobre blanco hasta reiniciar (`index.html` de los dos motores y de los fondos).
- **24-12:** «Solo fondo» (Win+Alt+H) oculta los widgets también en `engranajes`, `engranajes-nuevo`, `006ktim…` y en los fondos que se creen.
- **23-12:** «Crear» mueve el pelo y las telas con huesos, da a cada cara sus ojos, aletea las alas y une los mechones cortados.
- **22-12:** parpadean los dos ojos con la cabeza inclinada.
- **21-12:** sin cara falsa en la nuca; se mueve la melena entera.

## v1.1.3 privada (2026-12-19) — `[Claude — Opus 5.5]`
- **Instalador de una pantalla:** `instalador\WallposeleniaCompleto.nsi` (nuevo, solo edición completa): disco con su espacio libre, «Crear con IA», arranque con Windows y lo que va a ocupar; si no cabe, lo dice y bloquea el botón. El avance se cuenta en palabras (`instalar.ps1 -Ventana -Barra`) y un fallo ofrece reintentar. `WallposeleniaSetup.nsi` vuelve a ser solo la edición pública.
- **Menos espacio:** CLIP y SAM van en media precisión en disco (`ptrp-instalar\aligerar.py`; se cargan en float32) y fuera `partes-dino-2/-3`, que solo votan con CUDA. `_assets` pasa de 4,5 a 3,25 GB. Grounding DINO sigue entero: aligerado perdía 3 de 42 cajas en columbina.
- **Espacio pedido de verdad:** la comprobación de las librerías de «Crear» baja de 6 a 1,8 GB (instaladas ocupan 1,2).
- FFmpeg ya no se instala solo (lo ofrece Inicio); WebView2 y Visual C++, solo si faltan.

## v1.1.2 privada (2026-12-19) — `[Claude — Opus 5.5]`
- **Elegir disco al instalar:** el asistente completo pregunta la carpeta e `instalar.ps1 -Destino` pone allí programa, modelos y Python; `%LOCALAPPDATA%\FlorDeNoche` queda como enlace (junction). Si ya estaba instalado, lo mueve. `desinstalar.ps1` borra la carpeta real y luego el enlace. `carpeta.txt` recuerda la elección.
- Los fondos y ajustes (`%APPDATA%\com.flordenoche.studio`) siguen en C:. No admite USB, red ni carpetas con otras cosas.

## v1.1.1 privada (2026-12-19) — `[Claude — Opus 5.5]`
- **Arreglo en PC limpio:** instalada sin «Crear», la v1.1.0 no ponía Python y fallaban paleta, ajustes de widgets y herramientas. El instalador lleva ahora `python-base.zip` (Python 3.11 + numpy, OpenCV, Pillow, pypdf, pypdfium2, yt-dlp; lo arma `ptrp-instalar\python-base.ps1`) y lo deja en `%LOCALAPPDATA%\FlorDeNoche\python`, donde `buscar_python()` ya miraba. Sin cambios en Rust.
- **«Crear» va al final y ya no usa `uv`/winget:** si falla la descarga, el estudio queda instalado; lo descargado se guarda en `_python-env` y sigue la próxima vez. El aviso dice el motivo.
- **Actualizar con solo el `.exe`:** si los modelos ya están instalados, no hace falta `_assets`.
- Incluye el «Crear» del 19-12 con lanzas y gemas. El programa (`flor_shell.exe`) es el mismo de la v1.1.0.

## v1.1.0 privada (2026-12-19) — `[Claude — Opus 5.5]`
- **Versión de lanzamiento privada** en `C:\Wallposelenia_Lanzamiento_v1.1.0` (instalador `Instalar.cmd`): programa del 17-12, motor del 18-12, «Crear» con Mirada (voto de tres), efectos por accesorio y recorte sin fondo colado del 19-12, y cinco fondos (Remielle, `50048679`, columbina, `mi-fondo-5`, `furina-burbujas`). No es pública: los fondos son de otros autores.
- **`ptrp-instalar\empaquetar.ps1`:** recoge lo instalado en `%LOCALAPPDATA%\FlorDeNoche` (antes, el «Crear» viejo de Program Files) y el motor de `flor_shell\motor`; opciones `-Destino` y `-Fondos`. `instalar.ps1` usa `_assets` si está al lado y se niega a correr donde haya `dev.json`.
- **Instalador `.exe` de la edición completa:** `WallposeleniaSetup-1.1.0.exe` (151 MB), con el asistente de Gemini y el paquete de `ptrp-instalar` dentro; los modelos de «Crear» van en `_assets` al lado. Se genera con `instalador\construir_completo.ps1`; `WallposeleniaSetup.nsi` sin `/DPAQUETE` sigue dando la edición pública idéntica. `instalar.ps1`: nuevas opciones `-SinCrear` y `-SinAbrir`.

## v1.0.1 / actualización 2026-12-17 — `[Gemini — Gemini 4 Neon (High)]`
- **Portadas automáticas silenciosas (`ui/extras.js`):** al abrir **Biblioteca**, escanear, soltar una carpeta o terminar una descarga, el Studio busca automáticamente las portadas faltantes en segundo plano (una vez por serie en la sesión; el botón manual **Portadas auto** fuerza reintento).
- **Respaldo de pósters para películas no-anime (`caja_oss.py`):** cuando AniList no tiene coincidencia, consulta **Wikipedia/Wikimedia (EN → ES)** sin API keys antes de caer al fotograma local de `ffmpeg`.
- **Anti-caché reforzado en la edición pública (`src/main.rs`):** cabeceras `Cache-Control: no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0` y recarga con `?t=` al cambiar de tema para eliminar cualquier mezcla de capas entre fondos.
- **Paquete de lanzamiento y documentación:** landing page `docs/` con Open Graph/Twitter Card/JSON-LD, *scroll-reveal*, bloque de ediciones, copias locales de licencias (sin 404), capturas de la edición pública (Biblioteca y Apps), portadas `og_cover.png` y `thumbnail_youtube.png`, vídeos promocionales 26 s (16:9, 9:16 y Hero), `.gitignore`, `LAUNCH_KIT_REDES.md`, `RELEASE_NOTES_v1.0.0.md` y documentación maestra `ESTADO_2026-12-17.md`.

## v1.0.0 (2026-12-16)
- **Motor WebGL2 especializado por escena:** desenrollado de capas activas, `textureLod` y divisor entero exacto de VSync (72–144 FPS sostenidos a 1080p sin judder 3:2).
- **Multimonitor inteligente:** espera limpia del estirado al escritorio virtual + intercalado de VSync y escala 85 % en monitor secundario.
- **Cambio de tema instantáneo y apertura sub-segundo:** ruta rápida en `poner_fondo` (`~40–150 ms`) y arranque frío de Studio paralelizado (`~0,99–1,26 s`, antes `6,09 s`).
- **Primeros pasos y control en Crear:** tarjeta de bienvenida automática para perfiles nuevos (0 fondos) y botón **Cancelar** que detiene el árbol del sidecar limpiamente.
- **Actualizador público por HTTPS + SHA-256:** soporta feed JSON público y GitHub Releases API sin requerir `gh.exe`, verificando el hash SHA-256 antes de ejecutar el instalador.
- **Menor memoria y diagnóstico:** `Cache-Control: no-store` en `flor://` para evitar picos de caché HTTP en WebView2 y registro versionado `ultimo_crash.log`.
- **Endurecimiento de seguridad:** guarda `solo_desde` en todos los comandos sensibles, CORS cerrado a `http://tauri.localhost` / `http://flor.localhost`, CSP sin comodines y escape HTML en vistas dinámicas.
- **Empaquetado público NSIS:** instalador de doble clic sin permisos de administrador (`1,95 MB`), edición pública sin `yt-dlp`, documentación y licencias incluidas.
