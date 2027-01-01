// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
/* Luma — Asistente minimalista de Wallposelenia Studio (26-11-2026).
   Diseño vectorial en cristal líquido («Cristal Nocturno»), tintado dinámicamente con --ac-1 / --ac-2.
   Sustituye a las mascotas pixel-art anteriores (Ronova y Flor) con estética limpia, compacta y profesional. */
window.PERSONAJES = {
  luma: {
    id: 'luma',
    nombre: 'Luma',
    agente: 'luma',
    rol: 'asistente minimalista de cristal',
    arte: {
      tipo: 'luma',
      alto: 58,
      altoEsc: 66,
      parpadeo: [4.2, 8.6],
      dobleParpadeo: 0.08,
    },
    voz: {
      saludo: {
        manana: ['Buenos días. Todo listo en Wallposelenia Studio.', 'Buen inicio de jornada. Estoy aquí si me necesitas.'],
        tarde: ['Buenas tardes. Tu espacio de trabajo está listo.', 'Hola. Aquí para acompañarte en lo que necesites.'],
        noche: ['Buenas noches. Ambiente nocturno listo.', 'Sesión nocturna lista. Cuando quieras, empezamos.'],
      },
      seccion: {
        inicio: 'Tu resumen diario: activa una rutina en 1 clic, rotación Día/Noche, respaldo .zip o revisa tus pendientes.',
        proyectos: 'Haz clic en cualquier fondo para aplicarlo, marca ★ como favorito o usa Modo ligero para bajar el consumo.',
        crear: 'Arrastra una ilustración (PNG/JPG/WebP) para animarla con IA o abre Vídeo/GIF para usar un clip en bucle.',
        widgets: 'Elige entre 10 widgets ornamentales, crea los tuyos o prueba efectos detrás de la figura con vista previa real.',
        animacion: 'Prueba los presets de acabado cinematográfico o ajusta FPS, Escala GPU y modo multi-monitor en Rendimiento.',
        paleta: 'Extrae la paleta del fondo, mira la vista previa de Vivaldi/VS Code y aplica o restaura sin tocar el resto.',
        etiquetar: 'Pasa el cursor sobre un objeto para previsualizar la máscara SAM. [S] guarda, [C] cierra costuras y [G] completa el fondo.',
        apps: 'Abre varias herramientas en pestañas o fíjalas con 📌 a la barra lateral. Todo corre en local sin instalar Python.',
        biblioteca: 'Tu colección de anime, juegos portables, manga/PDF y música con ecualizador. Sin dependencias extra.',
        notas: 'Tus notas y recordatorios rápidos. También puedes crearlos con «+» desde Win+Alt+Espacio.',
        juegos: 'Activa Modo Juego para máximo rendimiento y libera memoria en 1 clic sin cerrar tus apps protegidas.',
        video: 'Recorta clips locales a MP4/GIF (módulo opcional en preparación).',
        modos: 'Configura perfiles de 1 clic, controla a Luma, fija ventanas siempre encima y define reglas automáticas.',
      },
      hito: {
        50: 'Mitad completada (50 %). Buen ritmo.',
        80: '80 % listo. Solo quedan los detalles finos.',
        95: '95 % completado. Pulsa [C] para cerrar costuras.',
      },
      completa: ['Imagen completada con precisión. Puedes pasar a la siguiente.', 'Etiquetado completo. Buen trabajo.'],
      completaExtra: 'Siguiente: flecha derecha',
      guardada: 'Guardado ({pct} % completado · falta {falta} %).',
      errorGuardar: 'No se pudo guardar. Comprueba el espacio o los permisos del disco.',
      pintada: ['Región «{clase}» guardada.', '«{clase}» aplicada.', 'Zona marcada como {clase}.'],
      costuras: 'Costuras cerradas ({area} % menos huecos).',
      samArranca: 'Inicializando SAM… tardará unos segundos la primera vez.',
      samError: 'SAM no responde. Puedes continuar con el modo Regiones [M].',
      eco: { error: 'Ocurrió un inconveniente. Revisa el aviso en pantalla.' },
      vuelve: ['Luma activa de nuevo.', 'Aquí estoy.'],
      silencioOff: 'Avisos reactivados.',
      abreChat: ['¿En qué te ayudo hoy?', 'Lista. Pregúntame sobre cualquier herramienta de Wallposelenia Studio.'],
      placeholder: 'Pregunta a Luma sobre el Studio…',
      sinServidor: 'Modo local activo (sin servidor externo).',
      toca: {
        samError: 'SAM no responde. Revisa training\\sam_clic.log o usa el modo Regiones con [M].',
        sinImagen: 'Selecciona una imagen de la lista izquierda y pasa el cursor por el objeto principal.',
        poco: 'Comienza marcando la figura principal como «personaje» y luego añade pelo, ropa y rostro. [V] permite varias clases.',
        medio: 'Continúa con las partes detalladas (pelo, piel, ropa, ojos). Llevas {pct} %; guarda con [S].',
        casi: 'Casi listo ({pct} %). Pulsa [C] para cerrar costuras y revisa los huecos pequeños.',
        resto: 'Con [G] asignas lo restante a «fondo». Verifica antes que no falte ninguna parte del personaje.',
        lista: 'Imagen completa. Guarda con [S] y avanza con la flecha derecha.',
        defecto: 'Elige una sección en la barra lateral o abre una herramienta desde Apps.',
      },
      pc: {
        bateria: ['Batería baja ({pct} %). Conecta el cargador para evitar interrupciones.', 'Queda {pct} % de batería. Recomendable conectar energía.'],
        musica: ['Reproduciendo «{titulo}».', 'Ahora suena «{titulo}».'],
        tarde: ['Es tarde. Recuerda guardar tu progreso y descansar.', 'Pasada la medianoche: cuando termines, descansa bien.'],
        estirar: 'Llevas 90 minutos seguidos. Haz una pausa breve para descansar la vista.',
      },
      localQA: [
        [/fondo|wallpap|proyecto|cambiar|ligero/i, 'En Proyectos haz clic en cualquier fondo para aplicarlo, usa ★ para favoritos o pulsa Modo ligero para grabarlo en vídeo fluido de bajo consumo.'],
        [/video|v[ií]deo|gif|mp4|webm|crear/i, 'En Crear puedes arrastrar una ilustración (en la edición completa con IA) o abrir la pestaña «Desde Vídeo / GIF» para convertir un .mp4, .webm o .gif en fondo animado.'],
        [/ram|rendimiento|lento|lag|gpu|fps|monitor|pantalla/i, 'En Animación → Rendimiento puedes bajar FPS (24/30), ajustar Escala GPU (60–85 %) o activar «Solo monitor principal». Al tapar el monitor el fondo se pausa a 0 % GPU.'],
        [/widget|reloj|m[uú]sica|marco|propio|ornamental|detr[aá]s|efecto/i, 'En Widgets tienes 10 widgets ornamentales adaptados a tu barra, un creador de widgets propios (+ Añadir → Crear widget propio) y 10 efectos detrás de la figura con vista previa real.'],
        [/barra|cristal|tema|guardar.*barra|men[uú].*tema/i, 'En Barras y menú elige uno de los 12 estilos de cristal (o 0 % transparente) y pulsa «Guardar para este tema» para que cambie solo con cada fondo.'],
        [/paleta|color|vivaldi|vscode|vs code|obsidian|terminal|restaurar/i, 'En Paleta extrae los colores del fondo, revisa la vista previa Vivaldi/VS Code y aplica a tus apps. «Restaurar» revierte solo los colores tocados usando el respaldo .antes-flor.'],
        [/anime|biblioteca|serie|cap[ií]tulo|manga|pdf|cbz|ecualizador/i, 'En Apps → Biblioteca gestionas Anime/Vídeos, Juegos externos, Manga/PDF (.cbz/.pdf) y Música local con ecualizador de 5 bandas. Todo corre en Rust sin Python.'],
        [/captura|ocr|cuentagotas|grabar/i, 'En Apps → Captura puedes recortar pantalla, sacar texto con OCR nativo de Windows 11 (tecla T), usar el cuentagotas o grabar MP4/GIF (requiere FFmpeg opcional).'],
        [/mando|ps4|ps5|xbox|control|sof[aá]|rat[oó]n/i, 'En Apps → Controles pruebas mandos PS4/PS5/Xbox directos (batería, luz LED, drift) y activas el Mando multimedia global en modo Sofá o Combo seguro.'],
        [/instalar|python|ffmpeg|dependencia|requisitos|pesa/i, 'La app base no necesita Python: todo el Studio corre en Rust nativo (~25 MB). Solo es opcional FFmpeg (~90 MB) para grabar clips/miniaturas y el paquete de IA (~4,5 GB) si usas «Crear» desde ilustración.'],
        [/nota|recordatorio|pendiente/i, 'En Apps → Notas gestionas tus pendientes y alarmas. También puedes añadir una nota rápida escribiendo «+ texto» en Win+Alt+Espacio.'],
        [/juego|booster|energ[ií]a|power/i, 'En Apps → Juegos y Energía puedes activar Alto Rendimiento en 1 clic, iniciar juegos portables y liberar memoria sin tocar tus apps protegidas.'],
        [/atajo|tecla|shortcut|f1|men[uú]|prefijo/i, 'Pulsa [F1] para ver todos los atajos. Principales: [Win+Alt+Espacio] abre el menú rápido (prefijos =, +, ~, >, &, #, @), [Win+Alt+H] Solo fondo y [Alt+R] oculta/muestra a Luma.'],
        [/rotaci[oó]n|d[ií]a|noche|autom[aá]tic/i, 'En Inicio o Proyectos puedes activar la Rotación automática por intervalo (15–180 min) o el cambio automático Día/Noche por hora.'],
        [/ocult|quit|silenci|discret|escritorio/i, 'Pulsa [Alt+R] para ocultarme en el Studio, usa el botón «Luma» abajo a la izquierda o ajústame desde Apps → Modos, Luma y Ventanas.'],
        [/respald|backup|zip|export|import|otro pc/i, 'En Inicio → Respaldo puedes exportar toda tu configuración a un .zip e importarla en otro PC en segundos.'],
        [/hola|buenas|gracias|qui[eé]n eres|gu[ií]a|ayuda/i, 'Soy Luma, tu asistente en Wallposelenia Studio. Pregúntame sobre fondos, widgets, paleta, barras por tema, rendimiento, apps integradas, qué instalar o atajos.'],
      ],
    },
  },
};

// Soporte automático en inglés para Luma cuando localStorage['flor.lang'] === 'en'
(() => {
  const EN = {
    saludo: {
      manana: ['Good morning. Everything is ready in Wallposelenia Studio.', 'Ready for the day. Click me anytime if you need help.'],
      tarde: ['Good afternoon. Your desktop workspace is ready.', 'Hi there. Ask me anything about Wallposelenia Studio.'],
      noche: ['Good evening. Night session ready.', 'Night mode ready. Let me know whenever you want to start.'],
    },
    seccion: {
      inicio: 'Your daily overview: 1-click routines, Day/Night wallpaper rotation, portable .zip backup & system health.',
      proyectos: 'Click any wallpaper to apply it instantly, star ★ favorites, or create a low-GPU Light Video Mode loop.',
      crear: 'Drop an illustration (in the full AI edition) or open Video/GIF to turn any clip into a live wallpaper.',
      widgets: 'Choose from 10 native Rust ornamental widgets, build your own, or preview behind-figure effects live.',
      animacion: 'Try 1-pass cinematic presets or tune FPS cap, GPU scale & multi-monitor power saving.',
      paleta: 'Extract a theme palette, preview Vivaldi & VS Code live, and apply or restore safely with .antes-flor backups.',
      apps: 'Open multiple built-in tools in tabs or pin favorites with 📌. Everything active runs natively with 0 Python.',
      biblioteca: 'Local Anime/Video, portable Games, Manga/PDF reader and 5-band EQ Music — all offline.',
      notas: 'Quick tasks and scheduled reminders, also available via «+» in Win+Alt+Space.',
      juegos: 'Enable Game Mode for 0% wallpaper GPU usage, switch Windows power plans and track playtime.',
      modos: '1-click desk profiles, Luma controls, Always-on-Top windows and automatic rules.',
    },
    vuelve: ['Luma is back.', 'Here whenever you need me.'],
    silencioOff: 'Notifications re-enabled.',
    abreChat: ['How can I help?', 'Ready. Ask me about wallpapers, widgets, palette, shortcuts or apps.'],
    placeholder: 'Ask Luma about Wallposelenia…',
    sinServidor: 'Local offline mode active.',
    localQA: [
      [/wallpap|project|light mode|switch/i, 'In Projects, click any wallpaper to apply it, star ★ favorites, or click Light Mode for a smooth low-GPU 30 fps loop.'],
      [/video|gif|mp4|webm|create/i, 'In Create → Video / GIF, drop any .mp4, .webm or .gif to turn it into a live wallpaper with automatic 0% GPU pause.'],
      [/ram|gpu|fps|lag|slow|battery|monitor/i, 'In Animation → Performance you can cap FPS (24/30), lower GPU Scale (60–85%), or use Primary Monitor Only. Fullscreen games automatically pause the wallpaper to 0% GPU.'],
      [/widget|clock|music|border|custom|behind/i, 'In Widgets you have 10 native Rust ornamental widgets that auto-match your bar style, a Custom Widget creator, and 10 universal behind-figure effects with live preview.'],
      [/bar|menu|crystal|theme|taskbar/i, 'In Bars & Menu pick from 12 elemental crystal styles (or 0% transparent) and click Save for This Theme so each wallpaper keeps its own look.'],
      [/palette|color|vivaldi|vscode|vs code|obsidian|terminal|restore/i, 'In Palette extract colors from the active wallpaper, check the live Vivaldi/VS Code preview, apply, or use fine Restore (.antes-flor) anytime.'],
      [/library|anime|manga|pdf|cbz|music|eq/i, 'In Apps → Library manage Anime/Videos, external Games, Manga/PDF (.cbz/.pdf) and local Music with a 5-band EQ — 100% Rust, zero Python.'],
      [/capture|ocr|eyedropper|record/i, 'In Apps → Capture snip regions, extract text with native Windows 11 OCR (press T), pick colors, or record MP4/GIF (optional FFmpeg).'],
      [/controller|ps4|ps5|xbox|gamepad|couch/i, 'In Apps → Controllers connect PS4/PS5/Xbox gamepads directly (battery, LED bar, drift test, global media controls & couch mouse — no DS4Windows needed).'],
      [/install|python|ffmpeg|size|amd|nvidia/i, 'Base edition is 100% Rust (~25 MB on disk, 0 MB Python) and works on NVIDIA, AMD and Intel via WebGL2. Only FFmpeg (~90 MB) is optional for MP4/GIF recording.'],
      [/shortcut|key|f1|prefix/i, 'Press [F1] for all shortcuts. Essentials: [Win+Alt+Space] Quick Menu (prefixes = + ~ > & # @), [Win+Alt+H] Wallpaper Only, [Alt+R] toggle Luma.'],
      [/hello|hi|help|who are you|guide/i, 'I am Luma, your offline assistant in Wallposelenia Studio. Ask me about wallpapers, widgets, palettes, performance, tools or shortcuts!'],
    ],
  };
  const ES = window.PERSONAJES.luma.voz;
  function aplicarIdiomaLuma(lang) {
    const esEn = lang === 'en';
    const v = window.PERSONAJES.luma.voz;
    if (esEn) {
      v.saludo = EN.saludo; v.seccion = { ...ES.seccion, ...EN.seccion };
      v.vuelve = EN.vuelve; v.silencioOff = EN.silencioOff; v.abreChat = EN.abreChat;
      v.placeholder = EN.placeholder; v.sinServidor = EN.sinServidor; v.localQA = EN.localQA;
    } else {
      Object.assign(v, ES);
    }
  }
  const initLang = (() => {
    try { const g = localStorage.getItem('flor.lang'); if (g) return g; } catch {}
    return (navigator.language || '').toLowerCase().startsWith('en') ? 'en' : 'es';
  })();
  const ES_CLONE = { ...ES, seccion: { ...ES.seccion } };
  if (initLang === 'en') aplicarIdiomaLuma('en');
  window.addEventListener('flor:idioma', (ev) => {
    if (ev.detail?.lang === 'en') aplicarIdiomaLuma('en');
    else Object.assign(window.PERSONAJES.luma.voz, ES_CLONE);
  });
})();
