/* Luma — Motor minimalista de asistente para Wallposelenia Studio y Escritorio (26-11-2026).
   - Pure vector SVG en cristal líquido («Cristal Nocturno»), tintado con --ac-1 / --ac-2.
   - 0 % animaciones CSS infinitas (cumple regla de reposo CPU mínimo).
   - Discreta por defecto: solo micro-gestos visuales silenciosos y avisos útiles/importantes; clic abre panel rápido + chat (con respaldo local inteligente). */
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i);
  const T = window.__TAURI__, PJ = window.PERSONAJES;
  const ESC = document.documentElement.dataset.mascota === 'escritorio';
  const MODO = ESC ? 'escritorio' : 'studio';
  const inv = (c, a) => T.core.invoke(c, a);
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) {} return null; };
  const azar = (a) => a[Math.floor(Math.random() * a.length)];
  const fmt = (s, d = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (d[k] !== undefined ? d[k] : m));
  const reducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esp = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- estado ---------- */
  let P = PJ.luma;
  let cfg = { studio: 'luma', discreto: true, escritorio: { activa: false, personaje: 'luma' } };
  let arte = null, listo = false;
  const E = {
    pose: 'base', prioridad: -1, ultimaBurbuja: 0, hasta: 0, seccion: null, vistas: {},
    etq: { pct: null, id: '', sam: '' }, avisados: {}, historial: [], hablando: false,
    ultimoUso: Date.now(), dormida: false, tBurbuja: 0, tPose: 0, tParp: 0, tPensando: 0,
    pc: { bat: 0, titulo: '', musicaT: 0, tardeDia: '', estirar: Date.now() },
  };
  let silencio = leer(`mascota_silencio_${MODO}`) === '1';
  let oculta = MODO === 'studio' && leer('ronova_oculta') === '1';

  /* ---------- SVG minimalista de Luma (cristal líquido + flor geométrica nocturna + ojos de luz) ---------- */
  const OJOS_POSE = {
    base:     '<rect class="luma-ojo" x="31.2" y="37.2" width="4.1" height="7.6" rx="2.05"/><rect class="luma-ojo" x="44.7" y="37.2" width="4.1" height="7.6" rx="2.05"/>',
    parpadeo: '<rect class="luma-ojo" x="30.6" y="40.3" width="5.2" height="1.5" rx="0.75"/><rect class="luma-ojo" x="44.2" y="40.3" width="5.2" height="1.5" rx="0.75"/>',
    feliz:    '<path class="luma-ojo-trazo" d="M30.4 42.3 Q33.2 37.6 36.1 42.3"/><path class="luma-ojo-trazo" d="M43.9 42.3 Q46.8 37.6 49.6 42.3"/>',
    atenta:   '<rect class="luma-ojo" x="31.0" y="36.4" width="4.3" height="8.8" rx="2.15"/><rect class="luma-ojo" x="44.7" y="36.4" width="4.3" height="8.8" rx="2.15"/>',
    saludo:   '<path class="luma-ojo-trazo" d="M30.4 42.1 Q33.2 37.8 36.0 42.1"/><rect class="luma-ojo" x="44.7" y="37.2" width="4.1" height="7.6" rx="2.05"/>',
    sorpresa: '<circle class="luma-ojo" cx="33.2" cy="40.8" r="2.9"/><circle class="luma-ojo" cx="46.8" cy="40.8" r="2.9"/>',
    triste:   '<path class="luma-ojo-trazo suave" d="M30.8 42.4 L35.8 40.3"/><path class="luma-ojo-trazo suave" d="M44.2 40.3 L49.2 42.4"/>',
    dormida:  '<path class="luma-ojo-trazo dormido" d="M30.8 41.2 Q33.3 42.5 35.8 41.2"/><path class="luma-ojo-trazo dormido" d="M44.2 41.2 Q46.7 42.5 49.2 41.2"/>',
    pensando: '<circle class="luma-ojo" cx="33.2" cy="41" r="2.1"/><circle class="luma-ojo" cx="40" cy="41" r="1.7" opacity="0.65"/><circle class="luma-ojo" cx="46.8" cy="41" r="2.1"/>',
  };

  const ANGULO_NODO = { base: 0, atenta: 32, feliz: -28, saludo: -18, sorpresa: 45, triste: 115, dormida: 180, pensando: 90 };

  function crearMiniEmblemaSVG() {
    return `<svg class="luma-mini-svg" viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" stroke-opacity="0.28" stroke-width="2"/>
      <path d="M40 12 C49 12 68 31 68 40 C68 49 49 68 40 68 C31 68 12 49 12 40 C12 31 31 12 40 12 Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="2.2"/>
      <rect x="31" y="36.5" width="4.4" height="8" rx="2.2" fill="currentColor"/>
      <rect x="44.6" y="36.5" width="4.4" height="8" rx="2.2" fill="currentColor"/>
    </svg>`;
  }

  function crearLumaArte(a) {
    const tam = ESC ? (a.altoEsc || 66) : (a.alto || 58);
    const el = document.createElement('div');
    el.className = 'ro-arte luma-arte';
    el.style.setProperty('--ro-alto', tam + 'px');
    const uid = 'lm' + Math.random().toString(36).slice(2, 7);
    el.innerHTML = `
      <svg class="luma-svg" viewBox="0 0 80 80" width="${tam}" height="${tam}" aria-hidden="true">
        <defs>
          <radialGradient id="${uid}-aura" cx="50%" cy="46%" r="50%">
            <stop offset="0%" stop-color="var(--ac-1, #b8c8ff)" stop-opacity="0.52"/>
            <stop offset="58%" stop-color="var(--ac-2, #8aa4ff)" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="var(--ac-1, #b8c8ff)" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="${uid}-vidrio" x1="16%" y1="10%" x2="86%" y2="92%">
            <stop offset="0%" stop-color="#222a3d" stop-opacity="0.96"/>
            <stop offset="52%" stop-color="#131826" stop-opacity="0.97"/>
            <stop offset="100%" stop-color="#0b0e17" stop-opacity="0.98"/>
          </linearGradient>
          <linearGradient id="${uid}-tint" x1="18%" y1="12%" x2="82%" y2="88%">
            <stop offset="0%" stop-color="var(--ac-1, #b8c8ff)" stop-opacity="0.28"/>
            <stop offset="55%" stop-color="var(--ac-2, #8aa4ff)" stop-opacity="0.06"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.02"/>
          </linearGradient>
          <linearGradient id="${uid}-borde" x1="12%" y1="8%" x2="88%" y2="92%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.58"/>
            <stop offset="42%" stop-color="var(--ac-1, #b8c8ff)" stop-opacity="0.62"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.14"/>
          </linearGradient>
          <linearGradient id="${uid}-brillo" x1="25%" y1="0%" x2="55%" y2="100%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.42"/>
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
          </linearGradient>
          <filter id="${uid}-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="1.45" result="b"/>
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>

        <!-- Halo ambiental sutil -->
        <circle class="luma-aura" cx="40" cy="40" r="37" fill="url(#${uid}-aura)"/>

        <!-- Anillo orbital fino (sin animación CSS infinita) -->
        <g class="luma-orbita">
          <circle cx="40" cy="40" r="34.5" fill="none" stroke="url(#${uid}-borde)" stroke-opacity="0.48" stroke-width="0.9"/>
          <circle class="luma-nodo" cx="64.4" cy="15.6" r="2.2" fill="var(--ac-1, #b8c8ff)" filter="url(#${uid}-glow)"/>
        </g>

        <!-- Silueta geométrica de Flor de Cristal (4 pétalos suaves + núcleo facetado) -->
        <path class="luma-cuerpo" d="M40 10.5 C46.5 10.5 52.8 18.2 57.3 22.7 C61.8 27.2 69.5 33.5 69.5 40 C69.5 46.5 61.8 52.8 57.3 57.3 C52.8 61.8 46.5 69.5 40 69.5 C33.5 69.5 27.2 61.8 22.7 57.3 C18.2 52.8 10.5 46.5 10.5 40 C10.5 33.5 18.2 27.2 22.7 22.7 C27.2 18.2 33.5 10.5 40 10.5 Z"
              fill="url(#${uid}-vidrio)" stroke="url(#${uid}-borde)" stroke-width="1.2"/>

        <!-- Tinte translúcido de la paleta activa -->
        <path d="M40 12.2 C46 12.2 51.8 19.3 56.1 23.6 C60.4 27.9 67.8 34 67.8 40 C67.8 46 60.4 52.1 56.1 56.4 C51.8 60.7 46 67.8 40 67.8 C34 67.8 28.2 60.7 23.9 56.4 C19.6 52.1 12.2 46 12.2 40 C12.2 34 19.6 27.9 23.9 23.6 C28.2 19.3 34 12.2 40 12.2 Z"
              fill="url(#${uid}-tint)"/>

        <!-- Faceta interior minimalista + reflejo superior de vidrio líquido -->
        <path d="M40 17 L63 40 L40 63 L17 40 Z" fill="none" stroke="#ffffff" stroke-opacity="0.09" stroke-width="0.75"/>
        <path d="M23.5 28 C29 19 35 15 40 15 C45 15 51 19 56.5 28 C49 24.2 31 24.2 23.5 28 Z" fill="url(#${uid}-brillo)"/>

        <!-- Emblema superior (micro-rombo de luz) -->
        <path class="luma-cresta" d="M40 17.5 L42.2 21.2 L40 24.4 L37.8 21.2 Z" fill="var(--ac-1, #b8c8ff)" fill-opacity="0.88"/>

        <!-- Ojos minimalistas de luz -->
        <g class="luma-ojos" filter="url(#${uid}-glow)">${OJOS_POSE.base}</g>
      </svg>`;

    const gOjos = el.querySelector('.luma-ojos');
    const gOrbita = el.querySelector('.luma-orbita');
    let actualPose = 'base';

    return {
      el,
      pintar: (p) => {
        actualPose = OJOS_POSE[p] ? p : 'base';
        gOjos.innerHTML = OJOS_POSE[actualPose];
        const ang = ANGULO_NODO[actualPose] ?? 0;
        gOrbita.style.transform = `rotate(${ang}deg)`;
      },
      parpadear: async () => {
        if (actualPose !== 'base' && actualPose !== 'atenta') return;
        const vez = async () => {
          gOjos.innerHTML = OJOS_POSE.parpadeo;
          await esp(135);
          if (actualPose === 'base' || actualPose === 'atenta') gOjos.innerHTML = OJOS_POSE[actualPose];
        };
        await vez();
        if (Math.random() < (a.dobleParpadeo || 0)) { await esp(130); await vez(); }
      },
      boca: null,
      voltea: () => {},
    };
  }

  /* ---------- piezas de la página ---------- */
  const raiz = document.createElement('div');
  raiz.id = 'ronova';
  raiz.dataset.pose = 'base';
  raiz.dataset.modo = MODO;
  raiz.dataset.personaje = 'luma';
  raiz.innerHTML = `
    <div class="ro-chat" id="ro-chat" hidden role="dialog" aria-label="Asistente Luma">
      <header>
        <span class="luma-hdr-id">${crearMiniEmblemaSVG()}<span id="ro-nombre">Luma</span> <small id="ro-estado"></small></span>
        <button class="boton fantasma chico" id="ro-cerrar-chat" type="button" aria-label="Cerrar asistente">✕</button>
      </header>
      <div class="ro-hist" id="ro-hist" aria-live="polite"></div>
      <form class="ro-form" id="ro-form" autocomplete="off">
        <input class="campo" id="ro-texto" aria-label="Escribe a Luma" maxlength="400">
        <button class="boton primario chico" type="submit">Enviar</button>
      </form>
      <div class="ro-acciones">
        <button class="boton chico" id="ro-toca" type="button">¿Qué toca?</button>
        ${MODO === 'studio' ? '<button class="boton chico" id="ro-atajos" type="button">Atajos (F1)</button>' : ''}
        <button class="boton chico" id="ro-silencio" type="button" aria-pressed="false"></button>
        <button class="boton fantasma chico" id="ro-oculta" type="button"></button>
      </div>
      <details class="ro-ajustes" id="ro-ajustes"><summary>Preferencias de Luma</summary>
        <label class="ro-chk"><input type="checkbox" id="ro-chk-studio" checked> Mostrar en el Studio</label>
        <label class="ro-chk"><input type="checkbox" id="ro-chk-esc"> Mostrar en el escritorio</label>
        <label class="ro-chk"><input type="checkbox" id="ro-chk-discreto" checked> Modo discreto (solo avisos útiles)</label>
      </details>
    </div>
    <div class="ro-burbuja" id="ro-burbuja" hidden role="status"><p id="ro-burbuja-t"></p></div>
    <button class="ro-cuerpo" id="ro-cuerpo" type="button" aria-expanded="false"></button>`;

  const llamar = document.createElement('button');
  llamar.id = 'ro-llamar';
  llamar.type = 'button';
  llamar.hidden = true;
  document.body.append(raiz);
  if (MODO === 'studio') document.body.append(llamar);

  /* ---------- montar Luma ---------- */
  function ponerPersonaje() {
    P = PJ.luma;
    arte = crearLumaArte(P.arte);
    E.pose = 'base';
    raiz.dataset.pose = 'base';
    raiz.dataset.personaje = 'luma';
    const c = $('ro-cuerpo');
    c.textContent = '';
    c.append(arte.el);
    c.setAttribute('aria-label', 'Luma, asistente minimalista. Pulsa para abrir');
    c.title = MODO === 'studio' ? 'Luma · clic para abrir (Alt+R oculta)' : 'Luma · clic para abrir · arrastra para mover';
    $('ro-nombre').textContent = P.nombre;
    $('ro-texto').placeholder = P.voz.placeholder;
    $('ro-oculta').textContent = MODO === 'studio' ? 'Ocultar' : 'Quitar del escritorio';
    llamar.title = 'Mostrar Luma (Alt+R)';
    llamar.setAttribute('aria-label', 'Mostrar Luma');
    llamar.innerHTML = crearMiniEmblemaSVG();
    arte.pintar('base');
    E.historial = [];
    $('ro-hist').textContent = '';
  }

  function pose(p, ms) {
    if (!p) p = 'base';
    clearTimeout(E.tPose);
    if (p !== E.pose) {
      E.pose = p;
      raiz.dataset.pose = p;
      arte.pintar(p);
      if (!reducido() && p !== 'dormida' && p !== 'pensando') {
        arte.el.classList.remove('salta');
        void arte.el.offsetWidth;
        arte.el.classList.add('salta');
      }
    }
    if (ms && p !== 'base') E.tPose = setTimeout(() => pose('base'), ms);
  }

  /* Flotación ultra-ligera a pasos discretos (1.05 Hz, cero animaciones CSS infinitas, ~0% CPU en reposo) */
  const FLOTA = [0, -1, -2, -1];
  let tic = 0;
  setInterval(() => {
    if (!arte) return;
    if (!oculta && !document.hidden && !reducido() && E.pose !== 'dormida') {
      arte.el.style.translate = `0 ${FLOTA[++tic % FLOTA.length]}px`;
    } else {
      arte.el.style.translate = '';
    }
  }, 950);

  function parpadeo() {
    clearTimeout(E.tParp);
    const [a, b] = P.arte.parpadeo || [4.2, 8.6];
    E.tParp = setTimeout(() => {
      if ((E.pose === 'base' || E.pose === 'atenta') && !oculta && !document.hidden) arte.parpadear();
      parpadeo();
    }, (a + Math.random() * (b - a)) * 1000);
  }

  const POSE_DE = [
    [/duerm|sue[ñn]o|descans/i, 'dormida'],
    [/listo|perfecto|complet|bien hecho|excelente|genial/i, 'feliz'],
    [/hola|buenos|buenas/i, 'saludo'],
    [/error|fall|inconveniente|no responde|bater[ií]a baja/i, 'triste'],
    [/\?/, 'atenta'],
  ];
  const poseDe = (t) => { for (const [re, p] of POSE_DE) if (re.test(t)) return p; return 'base'; };

  /* ---------- burbuja compacta (respeta modo discreto) ---------- */
  function decir(texto, p = 'base', prioridad = 1, extra) {
    if (MODO === 'studio' && cfg.studio === 'ninguno') return false;
    const ahora = Date.now();
    // En modo discreto: los avisos de prioridad < 2 solo hacen un micro-gesto visual limpio sin burbuja
    if (cfg.discreto !== false && prioridad < 2 && $('ro-chat').hidden) {
      if (!oculta && p && p !== 'base') pose(p, 2200);
      return false;
    }
    if (oculta && prioridad < 2) return false;
    if (silencio && prioridad < 2) return false;
    if (prioridad < 2 && ahora - E.ultimaBurbuja < 10000) return false;
    if (!$('ro-burbuja').hidden && ahora < E.hasta && prioridad < E.prioridad) return false;
    if (oculta) mostrarMascota();
    if (!$('ro-chat').hidden) {
      E.ultimaBurbuja = ahora;
      mensaje('ella', texto + (extra ? ' (' + extra + ')' : ''));
      pose(p, 3500);
      return true;
    }
    const b = $('ro-burbuja');
    $('ro-burbuja-t').textContent = texto;
    b.querySelector('small')?.remove();
    if (extra) { const s = document.createElement('small'); s.textContent = extra; b.append(s); }
    b.hidden = false;
    E.ultimaBurbuja = ahora;
    E.prioridad = prioridad;
    const ms = Math.min(9500, 3200 + texto.length * 46);
    E.hasta = ahora + ms;
    clearTimeout(E.tBurbuja);
    E.tBurbuja = setTimeout(cerrarBurbuja, ms);
    pose(p, ms);
    zonas();
    return true;
  }
  function cerrarBurbuja() { $('ro-burbuja').hidden = true; E.prioridad = -1; zonas(); }
  $('ro-burbuja').addEventListener('mouseenter', () => clearTimeout(E.tBurbuja));
  $('ro-burbuja').addEventListener('mouseleave', () => { E.tBurbuja = setTimeout(cerrarBurbuja, 2200); });
  $('ro-burbuja').addEventListener('click', cerrarBurbuja);

  /* ---------- visible / oculta / silencio ---------- */
  function mostrarMascota() {
    oculta = false; guardar('ronova_oculta', '0');
    raiz.hidden = false; llamar.hidden = true;
    document.body.classList.add('con-ronova');
    zonas();
  }
  function ocultarMascota() {
    if (MODO === 'escritorio') { guardarCfg({ ...cfg, escritorio: { ...cfg.escritorio, activa: false } }); return; }
    oculta = true; guardar('ronova_oculta', '1');
    raiz.hidden = true; llamar.hidden = false;
    document.body.classList.remove('con-ronova');
    cerrarChat(); cerrarBurbuja();
  }
  function pintarSilencio() {
    const b = $('ro-silencio');
    b.textContent = silencio ? 'Reactivar avisos' : 'Silenciar';
    b.setAttribute('aria-pressed', String(silencio));
    $('ro-estado').textContent = silencio ? '· silenciada' : (cfg.discreto !== false ? '· discreta' : '· activa');
  }
  $('ro-silencio').onclick = () => {
    silencio = !silencio;
    guardar(`mascota_silencio_${MODO}`, silencio ? '1' : '0');
    pintarSilencio();
    if (silencio) cerrarBurbuja();
    else decir(P.voz.silencioOff, 'feliz', 2);
  };
  $('ro-oculta').onclick = ocultarMascota;
  $('ro-atajos')?.addEventListener('click', () => { cerrarChat(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true })); });
  llamar.onclick = () => { mostrarMascota(); pose('saludo', 1800); };
  if (MODO === 'studio') {
    document.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        if (cfg.studio === 'ninguno') { guardarCfg({ ...cfg, studio: 'luma' }); return; }
        oculta ? llamar.click() : ocultarMascota();
      }
    });
  }

  /* ---------- ajustes ---------- */
  function pintarAjustes() {
    if ($('ro-chk-studio')) $('ro-chk-studio').checked = cfg.studio !== 'ninguno';
    if ($('ro-chk-esc')) $('ro-chk-esc').checked = !!cfg.escritorio?.activa;
    if ($('ro-chk-discreto')) $('ro-chk-discreto').checked = cfg.discreto !== false;
    pintarSilencio();
  }
  async function guardarCfg(nueva) {
    try {
      const r = await inv('mascota_cfg_guardar', { cfg: nueva });
      aplicarCfg(r);
    } catch (e) {
      decir('No se pudo guardar el ajuste: ' + String(e?.message || e).slice(0, 70), 'triste', 2);
    }
  }
  const leeFormulario = () => ({
    studio: $('ro-chk-studio')?.checked ? 'luma' : 'ninguno',
    discreto: $('ro-chk-discreto')?.checked !== false,
    escritorio: { activa: !!$('ro-chk-esc')?.checked, personaje: 'luma' },
  });
  ['ro-chk-studio', 'ro-chk-esc', 'ro-chk-discreto'].forEach((i) => $(i)?.addEventListener('change', () => guardarCfg(leeFormulario())));

  function aplicarCfg(c) {
    if (!c || !c.escritorio) return;
    const antesQuitada = MODO === 'studio' && cfg.studio === 'ninguno';
    cfg = c;
    pintarAjustes();
    if (MODO === 'studio' && c.studio === 'ninguno') {
      oculta = true; raiz.hidden = true; llamar.hidden = true;
      document.body.classList.remove('con-ronova');
      cerrarChat(); cerrarBurbuja();
      return;
    }
    if (MODO === 'studio' && antesQuitada) {
      mostrarMascota();
      parpadeo();
      pose('saludo', 1800);
    }
  }

  /* ---------- panel de conversación + respaldo local inteligente ---------- */
  function cerrarChat() { $('ro-chat').hidden = true; $('ro-cuerpo').setAttribute('aria-expanded', 'false'); zonas(); }
  function abrirChat() {
    $('ro-chat').hidden = false;
    $('ro-cuerpo').setAttribute('aria-expanded', 'true');
    cerrarBurbuja();
    pintarAjustes();
    if (!$('ro-hist').children.length) mensaje('ella', azar(P.voz.abreChat));
    if (MODO === 'escritorio') inv('mascota_area').then((a) => { if (a) asegurarVisible(a); }).catch(() => {});
    setTimeout(() => { $('ro-texto').focus(); zonas(); }, 30);
  }
  function mensaje(quien, texto, clase) {
    const m = document.createElement('div');
    m.className = 'ro-msg ' + quien + (clase ? ' ' + clase : '');
    m.textContent = texto;
    $('ro-hist').append(m);
    $('ro-hist').scrollTop = 1e6;
    zonas();
    return m;
  }
  $('ro-cuerpo').onclick = () => { if (arrastrando) return; $('ro-chat').hidden ? abrirChat() : cerrarChat(); };
  $('ro-cerrar-chat').onclick = cerrarChat;

  const MANUAL = {
    inicio: 'Resumen diario con 4 rutinas en 1 clic, continuar anime, juego destacado, notas pendientes, rotación de fondos y respaldo .zip.',
    proyectos: 'Galería de fondos animados. Clic aplica el fondo, ★ marca favoritos, y cada tarjeta permite abrir carpeta, renombrar o eliminar.',
    crear: 'Crea fondos animados desde una ilustración (PNG/JPG/WebP) o desde la pestaña «Desde Vídeo / GIF» (.mp4/.webm/.gif).',
    widgets: 'Posiciona reloj, reproductor de música y marco arrastrándolos sobre la vista previa y pulsa Aplicar.',
    animacion: 'Presets de acabado visual en vivo (Bloom, Rim Light, CAS, Profundidad 2.5D) + panel de Rendimiento (FPS, Escala GPU, Solo monitor principal -50 % RAM).',
    paleta: 'Extrae colores de tu fondo activo y sincronízalos con el Studio, Vivaldi y tu terminal.',
    etiquetar: 'Segmentación interactiva SAM: clic izquierdo suma, derecho resta, [S] guarda, [C] cierra costuras, [G] completa fondo, [M] modo Regiones.',
    apps: '13 mini-apps integradas con barra de pestañas (Biblioteca, Descargador, Notas, Juegos y Energía, Controles, PDF, Imágenes, Modos, etc.) y acceso directo desde [Win+Alt+Espacio].',
  };

  function contexto() {
    const sec = E.seccion || 'inicio';
    const etq = sec === 'etiquetar' && E.etq.pct != null ? ` Imagen actual al ${E.etq.pct.toFixed(0)} %.` : '';
    return `Eres Luma, la asistente minimalista y profesional de «${window.NOMBRE_APP || 'Wallposelenia Studio'}». ` +
      `Habla en español, con tono sereno, claro, breve y profesional (1 o 2 frases, sin jerga anime ni dramatismo). ` +
      `Sección actual: ${sec}.${etq} ` +
      `Manual real del programa: ${Object.entries(MANUAL).map(([k, v]) => k + ': ' + v).join(' ')} ` +
      'Las teclas van entre corchetes [S], [C], [F1], sin asteriscos ni negritas.';
  }

  function respuestaLocal(texto) {
    for (const [re, r] of (P.voz.localQA || [])) if (re.test(texto)) return r;
    const t = toca();
    return `${t.texto} (Pulsa [F1] para ver todos los atajos.)`;
  }

  async function preguntar(texto) {
    if (E.hablando || !texto.trim()) return;
    E.hablando = true;
    actividad();
    mensaje('tu', texto);
    const espera = mensaje('ella', 'Pensando…', 'espera');
    pose('pensando');
    try {
      let r = '';
      for (let intento = 0; intento < 2; intento++) {
        r = await inv('ronova_charla', { texto, historial: E.historial.slice(-10), contexto: contexto(), agente: 'luma' });
        if (!/\*/.test(r)) break;
      }
      r = String(r).replace(/\*+/g, '').trim();
      espera.remove();
      mensaje('ella', r || respuestaLocal(texto));
      E.historial.push(['user', texto], ['assistant', r]);
      pose(poseDe(r), 4500);
    } catch (e) {
      // En otro PC sin el servidor local del Elenco, Luma responde de forma útil e instantánea localmente
      espera.remove();
      const loc = respuestaLocal(texto);
      mensaje('ella', loc);
      E.historial.push(['user', texto], ['assistant', loc]);
      pose('atenta', 3500);
    }
    E.hablando = false;
  }
  $('ro-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('ro-texto').value;
    $('ro-texto').value = '';
    preguntar(t);
  });
  $('ro-toca').onclick = () => { const t = toca(); mensaje('ella', t.texto); pose(t.pose, 4000); };

  /* ---------- qué toca ahora ---------- */
  function toca() {
    const s = E.seccion, e = E.etq, V = P.voz;
    if (s === 'etiquetar') {
      if (e.sam === 'error') return { texto: V.toca.samError, pose: 'triste' };
      if (e.pct == null) return { texto: V.toca.sinImagen, pose: 'atenta' };
      const p = e.pct, d = { pct: p.toFixed(0) };
      if (p < 5) return { texto: fmt(V.toca.poco, d), pose: 'atenta' };
      if (p < 85) return { texto: fmt(V.toca.medio, d), pose: 'base' };
      if (p < 97) return { texto: fmt(V.toca.casi, d), pose: 'atenta' };
      if (p < 99.5) return { texto: fmt(V.toca.resto, d), pose: 'atenta' };
      return { texto: fmt(V.toca.lista, d), pose: 'feliz' };
    }
    return { texto: V.seccion[s] || V.toca.defecto, pose: 'atenta' };
  }

  /* ---------- eventos ---------- */
  function reenviar(tipo, d) {
    if (MODO === 'studio' && cfg.escritorio?.activa && T.event) T.event.emit('mascota-evento', { tipo, d }).catch(() => {});
  }
  function seccion(n, remoto) {
    if (!remoto) { E.seccion = n; reenviar('seccion', { n }); }
    actividad();
    if (MODO === 'escritorio') { if (remoto) E.seccion = n; return; }
    // En modo discreto: solo un micro-gesto sutil al cambiar de vista, sin burbujas invasivas
    if (cfg.discreto !== false) { if (!oculta) pose('atenta', 1100); return; }
    const ahora = Date.now(), V = P.voz;
    if (V.seccion[n] && (!E.vistas[n] || ahora - E.vistas[n] > 20 * 60000)) {
      setTimeout(() => { if (E.seccion === n && decir(V.seccion[n], 'atenta', 0)) E.vistas[n] = ahora; }, 650);
    }
  }

  const HITOS = [50, 80, 95];
  function evento(tipo, d = {}, remoto) {
    if (!remoto) reenviar('evento', { tipo, d });
    actividad();
    const V = P.voz;
    switch (tipo) {
      case 'progreso': {
        E.etq.pct = d.pct; E.etq.id = d.id || E.etq.id; const k = (d.id || '') + ':';
        for (const h of HITOS) if (d.pct >= h && !E.avisados[k + h]) { E.avisados[k + h] = 1; if (d.pct < 99.5 && E.avisados[k + 'previo']) decir(V.hito[h], 'feliz', 1); }
        E.avisados[k + 'previo'] = 1; break;
      }
      case 'guardada': E.etq.pct = d.pct ?? E.etq.pct;
        if (!d.ok) decir(V.errorGuardar, 'triste', 2);
        else if (d.completa) decir(azar(V.completa), 'feliz', 2, V.completaExtra);
        else decir(fmt(V.guardada, { pct: (d.pct ?? 0).toFixed(0), falta: (100 - (d.pct ?? 0)).toFixed(0) }), 'atenta', 1); break;
      case 'pintada': if (Math.random() < 0.25) decir(fmt(azar(V.pintada), { clase: d.clase }), 'base', 1); break;
      case 'costuras': decir(fmt(V.costuras, { area: d.area }), 'feliz', 1); break;
      case 'sam': E.etq.sam = d.estado;
        if (d.estado === 'arrancando') decir(V.samArranca, 'atenta', 1);
        else if (d.estado === 'error') decir(V.samError, 'triste', 2); break;
      case 'error': decir(d.texto || V.eco.error, 'triste', 2); break;
      default: break;
    }
  }

  function eco(texto, error, remoto) {
    if (!remoto) reenviar('eco', { texto, error });
    if (error) { pose('triste', 2800); return; }
    if (/listo|creado|puesto|aplicad|guardad|terminad|extra[ií]d|activad/i.test(String(texto))) pose('feliz', 2200);
  }

  if (MODO === 'studio') window.addEventListener('message', (e) => { if (e.origin === 'http://etq.localhost' && e.data && e.data.tipo === 'flor-ronova') evento(e.data.evento, e.data); });
  if (MODO === 'escritorio' && T.event) T.event.listen('mascota-evento', (e) => {
    const { tipo, d } = e.payload || {};
    if (tipo === 'seccion') seccion(d.n, true); else if (tipo === 'evento') evento(d.tipo, d.d, true); else if (tipo === 'eco') eco(d.texto, d.error, true);
  });
  if (T.event) T.event.listen('mascota-cfg', (e) => aplicarCfg(e.payload));
  if (T.event) T.event.listen('ptrp-recordatorio', (e) => { decir('Recordatorio: ' + String(e.payload).slice(0, 120), 'atenta', 2); });

  /* ---------- actividad y reposo ---------- */
  function despertar() { if (E.dormida) { E.dormida = false; pose('atenta', 1200); } }
  function actividad() { E.ultimoUso = Date.now(); despertar(); }
  ['pointerdown', 'keydown'].forEach((n) => document.addEventListener(n, () => { E.ultimoUso = Date.now(); if (E.dormida) despertar(); }, { passive: true }));
  setInterval(() => {
    const inactivo = Date.now() - E.ultimoUso;
    if (!E.dormida && inactivo > 10 * 60000 && !oculta) { E.dormida = true; cerrarBurbuja(); pose('dormida'); }
  }, 25000);

  /* ---------- modo escritorio: anclada donde la coloques, arrastrable y vigilante de batería ---------- */
  let arrastrando = false, ultZonasSig = '';
  function zonas() {
    if (!ESC) return;
    const zs = ['ro-cuerpo', 'ro-burbuja', 'ro-chat'].map($)
      .filter((el) => el && !el.hidden && el.offsetParent !== null)
      .map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left - 4), Math.round(r.top - 4), Math.round(r.width + 8), Math.round(r.height + 8)]; });
    const sig = JSON.stringify(zs);
    if (sig === ultZonasSig) return;
    ultZonasSig = sig;
    inv('mascota_zonas', { zonas: zs }).catch(() => {});
  }
  function asegurarVisible(a) {
    const e = a.esc, der = a.vx + a.vw; let x = a.vx;
    if (der > a.x + a.w) x -= der - (a.x + a.w);
    const r = $('ro-chat').getBoundingClientRect();
    const chatIzq = a.vx + r.left * e;
    if (chatIzq < a.x) x += a.x - chatIzq;
    if (x !== a.vx) inv('mascota_mover', { x: Math.round(x), y: a.vy }).catch(() => {});
  }
  async function vigilaPc() {
    const ahora = Date.now();
    try {
      const s = JSON.parse((await inv('sistema_actual')) || 'null');
      if (s && s.bat != null && !s.cargando && s.bat <= 15 && ahora - E.pc.bat > 30 * 60000 && decir(fmt(azar(P.voz.pc.bateria), { pct: s.bat }), 'triste', 2)) E.pc.bat = ahora;
    } catch (e) {}
    if (cfg.discreto === false) {
      const h = new Date(), dia = h.toDateString();
      if (h.getHours() < 4 && E.pc.tardeDia !== dia && decir(azar(P.voz.pc.tarde), 'dormida', 1)) E.pc.tardeDia = dia;
      if (ahora - E.pc.estirar > 90 * 60000 && !E.dormida && decir(P.voz.pc.estirar, 'atenta', 1)) E.pc.estirar = ahora;
    }
  }
  if (ESC) {
    const c = $('ro-cuerpo'); let abajo = null;
    c.addEventListener('pointerdown', (e) => { if (e.button === 0) abajo = { x: e.clientX, y: e.clientY }; });
    c.addEventListener('pointermove', (e) => {
      if (abajo && Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) > 6) {
        abajo = null; arrastrando = true;
        try { T.window.getCurrentWindow().startDragging(); } catch (er) {}
        setTimeout(() => { arrastrando = false; }, 650);
      }
    });
    c.addEventListener('pointerup', () => { abajo = null; });
    new ResizeObserver(zonas).observe(raiz);
    setInterval(zonas, 1500);
    window.addEventListener('load', zonas);
  }

  /* ---------- arranque ---------- */
  const API = {
    decir, evento: (t, d) => evento(t, d),
    seccion: (n) => { E.seccion = n; if (listo) seccion(n); },
    toca, ocultar: ocultarMascota, mostrar: mostrarMascota,
    preguntar, pc: vigilaPc, cfg: () => cfg, guardarCfg,
  };
  window.Mascota = API;
  window.Luma = API;
  window.Ronova = API; // alias de compatibilidad interno

  (async () => {
    try { cfg = await inv('mascota_cfg_leer'); } catch (e) {}
    const quitadaStudio = MODO === 'studio' && cfg.studio === 'ninguno';
    ponerPersonaje();
    pintarAjustes();
    parpadeo();
    listo = true;
    if (quitadaStudio) {
      oculta = true; raiz.hidden = true; llamar.hidden = true;
      document.body.classList.remove('con-ronova');
      return;
    }
    if (MODO === 'studio') {
      if (oculta) { raiz.hidden = true; llamar.hidden = false; }
      else document.body.classList.add('con-ronova');
    }
    if (MODO === 'studio' && typeof window.vistaActual === 'function') E.seccion = window.vistaActual();
    else if (MODO === 'studio' && typeof actual === 'string') E.seccion = actual;

    // En modo discreto: solo un gesto luminoso silencioso de bienvenida; si no es discreto, saluda brevemente
    const h = new Date().getHours();
    setTimeout(() => {
      if (oculta) return;
      if (cfg.discreto !== false) pose('saludo', 1600);
      else decir(azar(P.voz.saludo[h < 12 ? 'manana' : h < 20 ? 'tarde' : 'noche']), 'saludo', 2);
    }, 1100);
    if (ESC) { zonas(); setTimeout(vigilaPc, 12000); setInterval(vigilaPc, 60000); }
  })();

  if (MODO === 'studio') {
    const _aviso = window.aviso;
    if (typeof _aviso === 'function') window.aviso = (t, er) => { _aviso(t, er); eco(t, er); };
  }
})();
