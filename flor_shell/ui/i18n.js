// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
/* Motor bilingüe ES / EN en vivo para Wallposelenia Studio (Studio, Menú rápido, Barra superior, Widgets y Luma).
   - Detecta inglés automáticamente en el primer arranque si Windows está en inglés.
   - Guarda la elección en localStorage['flor.lang'] y sincroniza todas las ventanas Tauri al instante.
   - Conserva el texto original español en WeakMap para poder volver ES <-> EN sin pérdida ni recarga. */
(() => {
  const KEY = 'flor.lang';
  const origTxt = new WeakMap();
  const origAttr = new WeakMap();
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  function detectarIdioma() {
    try {
      const g = localStorage.getItem(KEY);
      if (g === 'es' || g === 'en') return g;
    } catch {}
    const nav = (navigator.language || 'es').toLowerCase();
    return nav.startsWith('en') ? 'en' : 'es';
  }

  let lang = detectarIdioma();

  const DIC = {
    // Barra lateral y cabecera
    'Fondo y estudio': 'Wallpaper & Studio',
    'Personalizar tema': 'Customize Theme',
    'Utilidades': 'Utilities',
    'Inicio': 'Home',
    'Proyectos': 'Projects',
    'Crear': 'Create',
    'Etiquetar': 'Labeling',
    'Animación': 'Animation',
    'Widgets': 'Widgets',
    'Paleta': 'Palette',
    'Barras y menú': 'Bars & Menu',
    'Apps': 'Apps',
    'Atajos': 'Shortcuts',
    'Dormir': 'Sleep',
    'Luma: Activa': 'Luma: Active',
    'Luma: Oculta': 'Luma: Hidden',
    'Sin fondo puesto': 'No active wallpaper',
    'Fondo puesto': 'Active wallpaper',
    'Sin fondo': 'No wallpaper',
    'Siguiente →': 'Next →',
    'Siguiente: Widgets →': 'Next: Widgets →',
    'Siguiente: Paleta →': 'Next: Palette →',
    'Siguiente: Barras y menú →': 'Next: Bars & Menu →',
    'Volver a Proyectos': 'Back to Projects',
    'Todas': 'All',
    'Aplicar': 'Apply',
    'Descartar': 'Discard',
    'Guardar': 'Save',
    'Cancelar': 'Cancel',
    'Restaurar': 'Restore',
    'Eliminar': 'Delete',
    'Cerrar': 'Close',
    'Buscar…': 'Search…',
    'Apagado': 'Off',
    'Encendido': 'On',
    'Cambios sin aplicar': 'Unsaved changes',
    'Cambiar estilo': 'Change style',
    'Activar u ocultar a Luma en 1 clic (Alt+R)': 'Toggle Luma in 1 click (Alt+R)',
    'Guía interactiva de atajos (F1)': 'Interactive shortcuts guide (F1)',
    'Temporizador de sueño': 'Sleep timer',
    'Ir a Proyectos para elegir otro fondo': 'Go to Projects to choose another wallpaper',

    // Inicio
    'Biblioteca': 'Library',
    'Buenos días': 'Good morning',
    'Buenas tardes': 'Good afternoon',
    'Buenas noches': 'Good evening',
    'Tu escritorio hoy: rutinas en 1 clic, continuar anime, juegos y pendientes.': 'Your desktop today: 1-click routines, resume anime, games & to-dos.',
    'Modo Cine / Anime': 'Cinema / Anime Mode',
    'Activa No molestar, abre Biblioteca y prepara el ambiente nocturno.': 'Enables Do Not Disturb, opens Library, and sets a night ambiance.',
    'Pausa el fondo (0 % GPU), activa No molestar y sube a Alto rendimiento.': 'Pauses wallpaper (0% GPU), enables Do Not Disturb & High Performance.',
    'Modo Estudio': 'Focus Mode',
    'Fondo en ahorro ligero, No molestar y acceso directo a Pomodoro.': 'Light power-saving wallpaper, Do Not Disturb & Pomodoro shortcut.',
    'Modo Normal': 'Normal Mode',
    'Restaura fondo animado, quita No molestar y vuelve a Equilibrado.': 'Restores live wallpaper, disables Do Not Disturb & Balanced power.',
    'Seguir viendo': 'Continue Watching',
    'Abrir Biblioteca': 'Open Library',
    'Sin episodios en progreso': 'No episodes in progress',
    'Abre un anime en Biblioteca y aquí podrás retomarlo en 1 clic.': 'Open an anime in Library to resume it here in 1 click.',
    'Modo Sofá': 'Couch Mode',
    'Juego destacado': 'Featured Game',
    'Ver juegos': 'Browse Games',
    'Sin juegos registrados aún': 'No games added yet',
    'Añade tus juegos externos o portables en Biblioteca para lanzarlos desde aquí.': 'Add your external or portable games in Library to launch them from here.',
    'Pendientes de hoy': "Today's To-Dos",
    '0 pendientes': '0 pending',
    'Añadir pendiente rápido…': 'Add quick task…',
    'Añadir pendiente rápido...': 'Add quick task…',
    'Todo al día. Añade una tarea rápida arriba.': 'All caught up. Add a quick task above.',
    'Fondo activo y Rotación': 'Active Wallpaper & Rotation',
    'Rotación apagada': 'Rotation off',
    'Rotación activa': 'Rotation active',
    'Activa rotación automática o Día/Noche en Proyectos.': 'Enable auto-rotation or Day/Night cycle in Projects.',
    'Siguiente fondo': 'Next Wallpaper',
    'Rotación': 'Rotation',
    'Respaldo completo de tus ajustes y bibliotecas': 'Full backup of your settings & libraries',
    'Exportar .zip': 'Export .zip',
    'Importar': 'Import',
    'Salud de herramientas del PC': 'PC Tools Health',
    'Ecosistema listo': 'Ecosystem Ready',
    'Comprobar': 'Check',
    'Tu escritorio hoy': 'Your Desktop Today',
    'Rutinas en 1 clic': '1-Click Routines',
    'Estudio': 'Focus',
    'Juego': 'Gaming',
    'Noche': 'Night',
    'Normal': 'Normal',
    'Rotación automática de fondos': 'Automatic Wallpaper Rotation',
    'Respaldo portátil': 'Portable Backup',
    'Exportar respaldo (.zip)': 'Export Backup (.zip)',
    'Importar respaldo': 'Import Backup',
    'Salud del sistema': 'System Health',
    'Dependencias opcionales': 'Optional Dependencies',

    // Proyectos y Crear
    'Favoritos': 'Favorites',
    'Todos': 'All',
    'Modo ligero': 'Light Mode',
    'Fondo ligero': 'Light Wallpaper',
    'Desde Ilustración (IA)': 'From Illustration (AI)',
    'Desde Vídeo / GIF': 'From Video / GIF',
    'Elegir vídeo / GIF y crear fondo': 'Choose Video / GIF & Create Wallpaper',
    'Elegir imagen': 'Choose Image',
    'Nombre del fondo (ej. rain_tokyo)': 'Wallpaper name (e.g. rain_tokyo)',

    // Widgets y bordes
    'Perfiles:': 'Presets:',
    'Temática del fondo': 'Theme Match',
    'Cristal Ornamental': 'Ornamental Glass',
    'Barra derecha': 'Right Dock',
    'Minimal flotante': 'Minimal Floating',
    'Studio cristal': 'Studio Glass',
    'Completo': 'Full',
    'Sin widgets': 'No Widgets',
    'Imán': 'Snap',
    'Izq.': 'Left',
    'Centrar': 'Center',
    'Der.': 'Right',
    'Apilar limpio': 'Stack Clean',
    'Esconder todo →': 'Hide All →',
    'En pantalla': 'On Screen',
    '+ Añadir': '+ Add',
    'Borde y efecto': 'Border & Effect',
    'Ornamental': 'Ornamental',
    'Mis widgets': 'My Widgets',
    'Clásicos': 'Classic',
    'Temáticos': 'Thematic',
    'Universales': 'Universal',
    'Crear widget propio': 'Create Custom Widget',
    'Importar JSON': 'Import JSON',
    'Carpeta': 'Folder',
    'Borde de pantalla': 'Screen Border',
    'Filtrar borde…': 'Filter border…',
    'Efecto detrás de la figura': 'Behind-Figure Effect',
    'Intensidad': 'Intensity',
    'Velocidad': 'Speed',
    'Sin widgets colocados': 'No widgets placed',
    'Arrastra cualquier widget por el lienzo o suéltalo en un borde para esconderlo. Usa la esquina para cambiar el tamaño.': 'Drag any widget across the canvas or drop it on an edge to hide it. Use the corner to resize.',

    // Animación y Rendimiento
    'Acabado visual (1 pasada GPU)': 'Visual Finish (1 GPU Pass)',
    'Vista previa en tiempo real sobre tu fondo activo · 0 framebuffers extra.': 'Real-time preview on your active wallpaper · 0 extra framebuffers.',
    'Original': 'Original',
    'Anime Vivo': 'Vivid Anime',
    'Nocturno Cine': 'Night Cinema',
    'Cristal Nítido': 'Crisp Crystal',
    'Ultra Ligero': 'Ultra Light',
    'Rendimiento': 'Performance',
    'Capas del fondo': 'Scene Layers',
    'Personaje': 'Character',
    'Ambiente y efectos': 'Atmosphere & Effects',
    'Aplicar al fondo': 'Apply to Wallpaper',
    'Solo monitor principal': 'Primary Monitor Only',
    'Escala GPU': 'GPU Scale',

    // Paleta
    'Extraer del fondo': 'Extract from Wallpaper',
    'Guardar paleta': 'Save Palette',
    'Aplicar a apps': 'Apply to Apps',
    'Aplicar y reiniciar Vivaldi': 'Apply & Restart Vivaldi',
    'Aplicar a tus apps': 'Apply to Your Apps',
    'Vista previa': 'Live Preview',
    'No instaladas en este PC': 'Not installed on this PC',
    'Restaurar original': 'Restore Original',
    'Guardar para este tema': 'Save for This Theme',
    'Aplicar a todos los temas': 'Apply to All Themes',
    'Restablecer tema': 'Reset Theme',

    // Hub de Apps / Herramientas
    'Todo': 'All',
    'Escritorio': 'Desktop',
    'Multimedia': 'Media',
    'Archivos y PDF': 'Files & PDF',
    'Sistema y Móvil': 'System & Mobile',
    'Acceso directo': 'Quick Access',
    'Capturar / OCR': 'Capture / OCR',
    'Cuentagotas': 'Eyedropper',
    'Mando multimedia': 'Media Controller',
    'Modo Juego': 'Game Mode',
    'No molestar': 'Do Not Disturb',
    'Cafeína': 'Keep Awake',
    'Próximamente': 'Coming Soon',
    'Buscar herramienta (pdf, mando, youtube, qr…)': 'Search tool (capture, controller, audio, notes…)',
    'Biblioteca (Anime, Juegos, Manga y Música)': 'Library (Anime, Games, Manga & Music)',
    'Pósteres Crunchyroll, juegos portables, lector CBZ/PDF y música con EQ.': 'Auto posters, portable games, CBZ/PDF reader and local music with EQ.',
    'Barras y menú por tema': 'Per-Theme Bars & Menu',
    'Barra superior, menú rápido y barra de tareas guardados por cada fondo.': 'Top bar, quick menu and taskbar settings saved per wallpaper.',
    'Captura, OCR y Grabador': 'Capture, OCR & Recorder',
    'Recortes, extraer texto, cuentagotas y grabar pantalla MP4/GIF.': 'Region snips, Windows OCR text extraction, eyedropper & MP4/GIF recorder.',
    'Audio y Enfoque': 'Audio & Focus',
    'Mezclador por app, Pomodoro circular y sonido ambiental.': 'Per-app WASAPI mixer, circular Pomodoro & offline ambient sound.',
    'Controles (PS4 / PS5 / Xbox)': 'Controllers (PS4 / PS5 / Xbox)',
    'Batería, luz LED, probador en vivo, drift y ratón desde el sofá.': 'Battery, LED light bar, live tester, drift check & couch mouse.',
    'Modos, Luma y Ventanas': 'Modes, Luma & Windows',
    'Perfiles 1 clic, asistente Luma, fijar ventanas y reglas.': '1-click profiles, Luma assistant, Always-on-Top windows & auto rules.',
    'Monitor, Limpieza y Red': 'Monitor, Cleaner & Network',
    'CPU/RAM/Disco, limpiar espacio, ping, inicio y actualizar apps.': 'CPU/RAM/Disk, safe cleaner, ping, Windows startup & winget updater.',
    'Notas y Recordatorios': 'Notes & Reminders',
    'Pendientes rápidos con aviso programado sincronizados con el menú.': 'Quick tasks & scheduled reminders synced with the Quick Menu.',
    'Perfilador de Juegos y Energía': 'Game Profiler & Power',
    'Plan de energía Windows, liberar RAM antes de jugar y horas jugadas.': 'Windows power plans, safe RAM boost before gaming & playtime tracker.',
    'Recortador de Clips y Vídeo': 'Video & Clip Trimmer',
    'Recortador visual de vídeos locales y exportación a GIF/MP4 (requiere FFmpeg).': 'Visual local video trimmer & GIF/MP4 export (requires FFmpeg).',
    'Imagen IA, Conversor y EXIF': 'AI Image, Converter & EXIF',
    'Quitar fondo con IA, WebP/JPG/PNG, borrar GPS y sacar audio (módulo Python/IA).': 'AI background removal, WebP/JPG/PNG, strip GPS & extract audio (Python/AI module).',
    'Caja PDF y Orden de archivos': 'PDF Toolbox & File Organizer',
    'Unir/comprimir PDF, ordenar Descargas, duplicados y renombrar (módulo Python).': 'Merge/compress PDF, sort Downloads, duplicates & batch rename (Python module).',
    'Móvil Android, QR y Privacidad': 'Android Bridge, QR & Privacy',
    'Espejo scrcpy, QR Wi-Fi, claves y utilidades externas (requiere ADB/scrcpy).': 'scrcpy mirror, Wi-Fi QR, password generator & external tools (requires ADB/scrcpy).',
    'Ninguna herramienta coincide': 'No matching tool found',

    // Menú rápido y barra superior
    'Buscar apps, fondos o escribir = + ~ > & # @…': 'Search apps, wallpapers or type = + ~ > & # @…',
    'Aplicaciones': 'Applications',
    'Fondos': 'Wallpapers',
    'Guardar estilo para este fondo': 'Save style for this wallpaper',
    'Volumen': 'Volume',
    'Brillo': 'Brightness',
    'Solo fondo': 'Wallpaper only',
    'Abrir Studio': 'Open Studio',

    // Widgets Rust ornamentales (títulos)
    'Reloj Astral': 'Astral Clock',
    'Altar de Música': 'Music Altar',
    'Espectro Prisma': 'Prism Spectrum',
    'Medidor Elemental': 'Elemental Meter',
    'Calendario Lunar': 'Lunar Calendar',
    'Brújula del Clima': 'Weather Compass',
    'Pergamino de Notas': 'Notes Scroll',
    'Reloj de Enfoque': 'Focus Timer',
    'Gema de Energía': 'Energy Gem',
    'Tarjeta de Personaje': 'Character Card',
    'Sin reproducción': 'Nothing playing',
  };

  function traducirTexto(str) {
    if (!str || lang === 'es') return str;
    const t = str.trim();
    if (!t) return str;
    if (DIC[t]) return str.replace(t, DIC[t]);
    // Patrones dinámicos frecuentes
    let m = t.match(/^Estilo de barra y menú:\s*(.+)$/);
    if (m) return str.replace(t, `Bar & menu style: ${m[1]}`);
    m = t.match(/^No instaladas en este PC \((\d+)\)$/);
    if (m) return str.replace(t, `Not installed on this PC (${m[1]})`);
    return str;
  }

  function aplicarNodo(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const p = n.parentElement;
      if (!p || p.tagName === 'SCRIPT' || p.tagName === 'STYLE' || p.classList.contains('icono')) continue;
      if (!origTxt.has(n)) {
        const raw = n.nodeValue || '';
        if (raw.trim()) origTxt.set(n, raw);
      }
      const base = origTxt.get(n);
      if (base === undefined) continue;
      const dest = lang === 'en' ? traducirTexto(base) : base;
      if (n.nodeValue !== dest) n.nodeValue = dest;
    }
    const els = root.querySelectorAll ? root.querySelectorAll('[placeholder],[title],[aria-label]') : [];
    for (const el of els) {
      let rec = origAttr.get(el);
      if (!rec) { rec = {}; origAttr.set(el, rec); }
      for (const a of ATTRS) {
        if (!el.hasAttribute(a)) continue;
        if (!(a in rec)) rec[a] = el.getAttribute(a);
        const base = rec[a];
        const dest = lang === 'en' ? traducirTexto(base) : base;
        if (el.getAttribute(a) !== dest) el.setAttribute(a, dest);
      }
    }
  }

  let rafPend = 0;
  function programarAplicar() {
    if (rafPend) return;
    rafPend = requestAnimationFrame(() => {
      rafPend = 0;
      aplicarNodo(document.body);
      actualizarBoton();
    });
  }

  function actualizarBoton() {
    const b = document.getElementById('btn-idioma');
    if (b) {
      b.textContent = lang.toUpperCase();
      b.title = lang === 'en' ? 'Switch language (English / Español)' : 'Cambiar idioma (Español / English)';
    }
    document.documentElement.lang = lang;
  }

  function setIdioma(nuevo) {
    if (nuevo !== 'es' && nuevo !== 'en') return;
    lang = nuevo;
    try { localStorage.setItem(KEY, lang); } catch {}
    actualizarBoton();
    aplicarNodo(document.body);
    window.dispatchEvent(new CustomEvent('flor:idioma', { detail: { lang } }));
  }

  window.FlorI18n = {
    get lang() { return lang; },
    set: setIdioma,
    toggle: () => setIdioma(lang === 'es' ? 'en' : 'es'),
    t: (es, en) => (lang === 'en' ? (en || DIC[es] || es) : es),
    aplicar: () => aplicarNodo(document.body),
  };

  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY && (ev.newValue === 'es' || ev.newValue === 'en') && ev.newValue !== lang) {
      lang = ev.newValue;
      actualizarBoton();
      aplicarNodo(document.body);
      window.dispatchEvent(new CustomEvent('flor:idioma', { detail: { lang } }));
    }
  });

  function iniciar() {
    const btn = document.getElementById('btn-idioma');
    if (btn) btn.addEventListener('click', () => window.FlorI18n.toggle());
    actualizarBoton();
    if (lang === 'en') aplicarNodo(document.body);
    const obs = new MutationObserver(() => {
      if (lang === 'en') programarAplicar();
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar, { once: true });
  } else {
    iniciar();
  }
})();
