# Guía de Usuario de Wallposelenia Studio — con Luma

> **Hola, soy Luma**, tu asistente de cristal dentro de **Wallposelenia Studio**.  
> Esta guía te explica, paso a paso y sin tecnicismos, para qué sirve cada sección, qué atajos te ahorran tiempo y qué necesitas instalar (y qué **no**).

---

## 1. Qué necesitas instalar (y qué NO hace falta)

> **Luma dice:** *«La app principal ya corre en Rust nativo. No necesitas instalar Python, ni servidores locales, ni programas extra para usar casi nada.»*

| Qué quieres usar | Qué se instala | Peso aprox. |
|---|---|---|
| **Wallposelenia Studio (edición base)** — Fondos animados, widgets ornamentales y propios, paleta de Vivaldi/VS Code/apps, barras y menú de cristal, Biblioteca (juegos, manga/PDF, música), OCR, audio, mandos, notas y monitor | Solo el instalador (`WallposeleniaSetup.exe`) + WebView2 (ya viene en Windows 11/10) | **~25 MB** en disco (**0 MB de Python**) |
| **Grabador MP4/GIF y miniaturas de vídeos** *(opcional)* | **FFmpeg** (botón 1 clic desde *Inicio → Dependencias*) | ~90 MB |
| **Barra de tareas de Windows 100 % invisible** *(opcional)* | **TranslucentTB** (desde Microsoft Store; la app lo sincroniza sola si lo tienes) | ~15 MB |
| **«Crear con IA»** *(opcional, solo en edición completa)* | Modelos de segmentación/efectos aligerados + entorno Python/PyTorch aislado | **~4,5–5,5 GB** en disco |

---

## 2. Primeros 2 minutos (tu recorrido rápido)

1. **Elige un fondo en `Proyectos`:** haz clic en cualquier tarjeta para ponerlo al instante en tu escritorio. Pulsa **★** para marcar favoritos o **Modo ligero** para convertir un fondo WebGL2 en vídeo fluido de bajo consumo.
2. **Abre el Menú Rápido con `Win + Alt + Espacio`:** desde ahí lanzas apps, cambias de fondo, haces cuentas, anotas pendientes o cambias el estilo de cristal con el pincel.
3. **Personaliza tu tema en orden:** **Animación → Widgets → Paleta → Barras y menú**. Cada fondo recuerda su propia paleta, sus widgets y su configuración de barras y menú.
4. **¿Demasiado en pantalla?** Pulsa **`Win + Alt + H`** para activar *Solo fondo* (esconde temporalmente los widgets) o **`Alt + R`** para ocultarme a mí (Luma) cuando quieras silencio total.

---

## 3. Mapa completo del Studio (sección por sección)

### A. Fondo y estudio

#### 1. Inicio
> **Luma dice:** *«Tu tablero de arranque diario.»*
- **Rutinas 1 clic:** cambia de perfil (*Estudio*, *Juego*, *Noche*, *Normal*) en un toque.
- **Rotación automática:** rota tus fondos cada `15–180 min` o cambia automáticamente entre un fondo de **Día** y uno de **Noche** según la hora.
- **Respaldo portátil (`.zip`):** exporta toda tu configuración, widgets propios y preferencias en un archivo `.zip` para llevártelos a otro PC.
- **Salud de dependencias:** te avisa si falta FFmpeg (opcional) y te ofrece instalarlo en 1 clic.

#### 2. Proyectos (tus fondos)
- Haz clic para aplicar un fondo al escritorio al instante.
- **Favoritos (★)**, renombrar, abrir carpeta del proyecto o eliminar.
- **Fondo ligero (vídeo en bucle):** graba un bucle limpio de 10 s a 30 fps del fondo animado para consumir mucha menos GPU en portátiles o cuando trabajas con batería.

#### 3. Crear (nuevos fondos animados)
- **Desde Vídeo / GIF (disponible siempre):** arrastra un `.mp4`, `.webm` o `.gif` y conviértelo en fondo de escritorio con pausa automática cuando tapas el monitor.
- **Desde Ilustración con IA *(edición completa)*:** arrastra una ilustración (`PNG`/`JPG`/`WebP`) y «Crear» separa al personaje, añade respiración, mirada al cursor, parpadeo (respetando ojos cerrados), física de pelo y ropa con huesos, detecta agua, plantas/flores, lunas en órbita, fuegos artificiales y añade automáticamente **ondas en el agua**, **mariposas**, **aurora nocturna** o **haces de luz** según la escena.

---

### B. Personalizar tema (paso a paso para cada fondo)

#### 4. Animación y Rendimiento
> **Luma dice:** *«Si notas calor o ventiladores en portátil, aquí es donde ajustas el consumo.»*
- **Acabado visual (1 pasada GPU):** presets *Original*, *Anime Vivo*, *Nocturno Cine*, *Cristal Nítido* y *Ultra Ligero* en tiempo real.
- **Capas del fondo:** enciende, apaga o ajusta intensidad y velocidad de cada capa (`pelo`, `ropa`, `agua`, `plantas`, `mariposas`, `ondas`, `aurora`, `haces`, `pétalos`, `nieve`, `lluvia`, `brasas`…) o añade efectos extra al instante.
- **Rendimiento:** tope de FPS (`15/24/30/60`), **Escala GPU** (`60–100 %`), pausa automática al tapar el monitor o con batería, y **Solo monitor principal** para reducir a la mitad el consumo en doble pantalla.

#### 5. Widgets y Bordes (con vista previa real en vivo)
> **Luma dice:** *«Todo lo que ves en la vista previa 16:9 es exactamente lo que aparece en tu escritorio, debajo de los iconos.»*
- **En pantalla:** arrastra cualquier widget por el lienzo, cambia su tamaño desde la esquina o suéltalo en el borde para esconderlo (sale al acercar el cursor). Usa **Imán**, **Alinear** y **Apilar limpio**.
- **+ Añadir:**
  - **Ornamental (10 widgets nativos en Rust):** *Reloj Astral*, *Altar de Música* (con carátula y espectro real), *Espectro Prisma*, *Medidor Elemental* (CPU/RAM/Disco sin despertar la GPU dedicada), *Calendario Lunar*, *Brújula del Clima*, *Pergamino de Notas*, *Reloj de Enfoque*, *Gema de Energía* y *Tarjeta de Personaje*. **Se adaptan automáticamente** al estilo de cristal y opacidad que elijas en *Barras y menú*.
  - **Mis widgets (creador propio):** crea tus propios widgets visuales o con HTML/CSS seguro y variables dinámicas (`{{hora}}`, `{{cpu}}`, `{{ram}}`, `{{cancion}}`, etc.), o importa/exporta en JSON desde `widgets_usuario\`.
  - **Clásicos:** los widgets de lienzo tradicionales.
- **Borde y efecto:**
  - **Borde de pantalla** (*Clásicos* y *Temáticos* con buscador y vista previa al pasar el cursor).
  - **Efecto detrás de la figura** (*Universales* — 10 efectos adaptados a cualquier fondo con refuerzo de contraste en fondos claros — y *Temáticos*).

#### 6. Paleta de colores
> **Luma dice:** *«Sincronizo los colores de tu fondo con tus apps y siempre guardo copia antes de tocar nada.»*
- Extrae automáticamente la paleta armónica del fondo activo (en espacio perceptual OKLab con contraste legible).
- **Vista previa en vivo (`Vivaldi | VS Code`):** mira cómo quedará antes de aplicar.
- **Aplicar a tus apps (100 % nativo, con respaldo `.antes-flor`):** **Vivaldi** (tema `.zip` + HUD CSS), **VS Code / Antigravity / Cursor**, **Windows Terminal**, **Obsidian**, **GlazeWM**, **Discord** y **Spicetify**.
- **Restaurar fino:** devuelve únicamente los colores que tocó Wallposelenia, sin borrar tus demás ajustes.

#### 7. Barras y menú por tema
> **Luma dice:** *«Cada fondo puede tener su propia barra superior, barra de tareas y menú rápido.»*
- **12 estilos de cristal elemental** (*Viento, Roca, Rayo, Hoja, Marea, Llama, Escarcha, Carmesí, Luna, Mecanismo, Abismo, Experimento*) + **Liso** + transparencia hasta **`0 %`** (iconos y texto flotando nítidos sin fondo).
- **Barra superior flotante:** apps abiertas, reproductor con 4 visualizadores de audio (*Líquido, Barras, Anillo, Chispas*), métricas del equipo, calendario, clima, temporizador y recordatorios.
- **Barra de tareas de Windows:** modo normal, transparente, acrílico, isla flotante, alineación o auto-ocultar (con puente automático a *TranslucentTB* si está instalado).
- Pulsa **Guardar para este tema** (también disponible dentro de `Win + Alt + Espacio`) para que al cambiar de fondo cambien solas las barras y los widgets ornamentales.

---

### C. Apps y Utilidades integradas (todas activas en Rust nativo)

Abre cualquier herramienta desde **Apps** en la barra lateral; puedes mantener varias abiertas en pestañas arriba y fijar hasta 6 favoritas en la barra lateral con el icono de chincheta (**📌**).

| Herramienta | Qué hace | ¿Requiere algo externo? |
|---|---|---|
| **Biblioteca** | **Animes/Vídeos** (pósteres automáticos AniList/Wikipedia, subtítulos `.srt`/`.vtt`, saltar intro `+85 s`, reanudar minuto exacto), **Juegos externos/portables** (icono HD, Modo Juego automático 0 % GPU, contador de horas), **Manga y PDF** (`.cbz`/`.zip`/carpetas/`.pdf` con modo Manga Der→Izq y Webtoon) y **Música local** (ecualizador real de 5 bandas). | Nada *(FFmpeg opcional solo para miniaturas de vídeo)* |
| **Captura, OCR y Grabador** | Recorte de región, pantalla completa o con retraso `3 s`, **Cuentagotas** con lupa `11×11` y copia de `#HEX`, **OCR nativo de Windows 11** (tecla `T` para copiar texto de cualquier imagen) y **Grabador de pantalla MP4/GIF**. | Solo FFmpeg para grabar MP4/GIF *(captura, cuentagotas y OCR = 0 externos)* |
| **Audio y Enfoque** | Mezclador de volumen y silencio **por aplicación** (WASAPI real), **Pomodoro circular** con campana y **sonido ambiental** offline (lluvia, ruido marrón, viento). | Nada |
| **Controles (PS4 / PS5 / Xbox)** | Batería real, barra de luz LED en DualShock/DualSense, probador de botones y *drift* en vivo, **Mando multimedia global** (modo *Sofá* o *Combo seguro* `Share/Back + botón` para controlar música/vídeo sin molestar en juegos) y **Ratón desde el sofá**. | Nada *(funciona directo por USB/Bluetooth sin DS4Windows)* |
| **Modos, Luma y Ventanas** | Perfiles 1 clic, mostrar/ocultar o silenciar a **Luma** (Studio y escritorio), fijar cualquier ventana *Siempre encima* con opacidad (`25–100 %`) y **Reglas automáticas** (pausar fondo en batería, al abrir juegos/OBS o por horario nocturno). | Nada |
| **Monitor, Limpieza y Red** | CPU, RAM, Disco, batería y Top procesos; limpiador seguro de `%TEMP%` y caché de miniaturas; diagnóstico de red/ping; gestor reversible de programas al inicio de Windows y actualizador con `winget`. | Nada |
| **Notas y Recordatorios** | Pendientes con aviso programado sincronizados con el menú rápido (`+`). | Nada |
| **Perfilador de Juegos y Energía** | Cambiar plan de energía de Windows en 1 clic, liberar RAM segura antes de jugar y resumen de horas jugadas. | Nada |

> **Nota sobre tarjetas con candado «Próximamente»:** *Recortador de Clips*, *Imagen IA/EXIF*, *Caja PDF/Ordenar* y *Móvil Android/QR* aparecen bloqueadas a propósito porque dependen de herramientas externas adicionales y llegarán como módulos opcionales en una versión futura.

---

## 4. Menú rápido (`Win + Alt + Espacio`) — trucos y prefijos

> **Luma dice:** *«Es la forma más rápida de usar Wallposelenia sin abrir el Studio.»*

Escribe directamente el nombre de una app o usa estos prefijos al inicio de la caja de búsqueda:

| Prefijo | Qué hace | Ejemplo |
|---|---|---|
| *(texto normal)* | Busca y abre apps instaladas, fondos y elementos de tu Biblioteca | `vivaldi`, `columbina` |
| **`=`** | Calculadora, porcentajes, conversiones de unidades/monedas y fechas | `= 15% de 240`, `= 50 usd a cop` |
| **`+`** | Crea una nota rápida o recordatorio | `+ revisar informe 18:00` |
| **`~`** | Abre tus enlaces y carpetas favoritas | `~` |
| **`>`** | Cambia rápidamente entre tus ventanas abiertas | `> code` |
| **`&`** | Acomoda la ventana anterior (mitad izquierda/derecha, centrada, pantalla completa) | `& izq` |
| **`#`** | Lanza una escena / grupo de apps en 1 clic | `# estudio` |
| **`@`** | Busca directamente en tu Biblioteca (juegos, anime, música, manga) | `@ frieren` |

---

## 5. Atajos de teclado esenciales

| Atajo | Acción |
|---|---|
| **`Win + Alt + Espacio`** | Abrir / cerrar el Menú rápido |
| **`Win + Alt + H`** | Modo *Solo fondo* (ocultar / mostrar widgets del escritorio) |
| **`Alt + R`** | Ocultar / mostrar a **Luma** dentro del Studio |
| **`F1`** | Ver el cuadro de atajos dentro del Studio |
| **`Esc`** | Cerrar paneles, menú rápido o volver al Hub de Apps |
| **`T`** *(en captura)* | Extraer texto de la región con OCR |
| **`S`** *(en vídeo)* | Saltar intro (`+85 s`) |

---

## 6. Preguntas frecuentes (resueltas por Luma)

- **¿Consume mucha GPU mientras juego o veo vídeos?**  
  No. En cuanto una ventana maximizada (o varias ventanas juntas) tapan el monitor, el motor pausa el renderizado a **`0 %` GPU**. Además puedes activar *Modo Juego* o reglas automáticas para pausar el fondo al abrir tus juegos.
- **¿Qué pasa si reinicio el Explorador de Windows (`explorer.exe`)?**  
  Wallposelenia detecta el reinicio automáticamente y vuelve a colocar tu fondo animado y tus widgets debajo de los iconos en segundos.
- **¿Cómo vuelvo atrás si cambio la paleta de VS Code o Vivaldi?**  
  En **Paleta → Restaurar** se restaura exactamente lo que modificó Wallposelenia usando los respaldos `.antes-flor`, sin perder tus extensiones ni otros ajustes.
- **¿Dónde hablo contigo dentro de la app?**  
  Haz clic sobre mí (**Luma**) en la esquina del Studio y pregúntame sobre cualquier sección, atajo, rendimiento o herramienta: funciono **100 % en local**, sin enviar datos fuera de tu PC.
