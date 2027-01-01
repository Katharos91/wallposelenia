// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
// Motor de Flor de Noche Studio (escena v18).
// - Capas de movimiento con zona pintada: ondular, respirar y mirada van en el shader;
//   burbujas y destellos son partículas que nacen dentro de su zona.
// - Widgets de reloj y música dibujados sobre la animación.
// - En la vista previa del estudio recibe cambios por postMessage (ver index.html).
import { MAX_CAPAS, SceneLoader } from './scene-loader.js';

const TIPO_SHADER = { ondular: 1, respirar: 2, mirada: 3, agua: 4, parpadeo: 5, tela: 6, coleta: 7, kira: 8,
  rayos: 9, aura: 10, mechones: 11, espectro: 12, mecer: 13, giro: 14, coreografia: 15, rotar: 16, latir: 17 };
// Canales de la coreografía que cambian de golpe (sin interpolar): el zoom del "Hop!" es un corte seco.
const CORTE = new Set(['zoom']);
const BANDAS = 16;         // bandas del anillo del espectro
const PUENTE = 'ws://127.0.0.1:8765';   // complementos/puente.py --prueba (donde no hay host con audio)

/** 16 bandas y bajo (0-1) a partir de los bins de audio del host (128, como Lively). Mismo reparto
 * que las barras del widget de música: los graves ocupan más bandas, que es donde pasa todo. */
function bandasDeBins(bins) {
  const n = bins.length;
  const b = [];
  for (let k = 0; k < BANDAS; k++) {
    const a = Math.floor(Math.pow(k / BANDAS, 1.6) * n * 0.8);
    const z = Math.max(a + 1, Math.floor(Math.pow((k + 1) / BANDAS, 1.6) * n * 0.8));
    let m = 0;
    for (let i = a; i < z; i++) m = Math.max(m, bins[i] || 0);
    b.push(Math.min(1, m * 1.6));
  }
  return { b, bajo: Math.min(1, ((bins[0] || 0) + (bins[1] || 0) + (bins[2] || 0)) / 3 * 1.6) };
}
const MAX_PIEZAS = 32;     // los arrays del shader (u_pzRaiz...), y studio/piezas.py MAX_PIEZAS
const MAX_MECHONES = 24;   // tope de mechones con física propia (arrays del shader)
// Una textura RGBA de zonas por cada 4 capas (un canal por capa).
const ZONAS = ['u_zonasA', 'u_zonasB', 'u_zonasC', 'u_zonasD', 'u_zonasE'].slice(0, MAX_CAPAS / 4);
// Capas que viven en el lienzo 2D (partículas y atmósferas), no en el shader.
const TIPOS_PARTICULA = ['burbujas', 'destellos', 'polvo', 'nieve', 'lluvia', 'petalos', 'luciernagas', 'bokeh', 'fugaces',
  'brasas', 'mariposas', 'aurora', 'haces', 'ondas'];
// Cuántas partículas vivas por capa: base + extra * intensidad.
const MAXIMO = { burbujas: [3, 22], destellos: [3, 24], polvo: [8, 40], nieve: [20, 60], lluvia: [40, 100],
  petalos: [6, 20], luciernagas: [4, 18], bokeh: [4, 12], fugaces: [1, 1],
  brasas: [10, 34], mariposas: [2, 8], aurora: [1, 0], haces: [1, 0], ondas: [2, 6] };
// Cuánto las arrastra el viento común (fracción del ancho por segundo con ráfaga 1): lo ligero y lo
// que cae despacio más; las fugaces y los destellos no.
const EMPUJE = { petalos: 0.012, nieve: 0.007, lluvia: 0.006, polvo: 0.004, luciernagas: 0.0025, burbujas: 0.0015, bokeh: 0.0006,
  brasas: 0.0085, mariposas: 0.003 };
// WHY: la vista previa del estudio (la que se carga con ?base=) redibujaba a la frecuencia de la
// pantalla sin parar: medido el 2026-09-23, el estudio abierto y quieto gastaba ~12 % de la CPU
// (su WebView2: 6 % el proceso gráfico, 5 % el que corre el motor). Una vista previa no necesita
// más de 30 cuadros. El wallpaper del escritorio no pasa por aquí y sigue sin límite.
// WHY dentro de bucle() y no envolviendo requestAnimationFrame: así se probó antes y el motor
// dejaba de dibujar (ver index.html). Aquí el bucle sigue vivo y solo se salta el trabajo.
const FPS_VISTA_PREVIA = new URLSearchParams(location.search).has('base') ? 30 : 0;
// Rendimiento del fondo (2026-09-25, el usuario pidió "una sección de rendimiento y optimización").
// WHY 30 por defecto: el fondo dibujaba a la frecuencia de la pantalla (60 y 74 Hz aquí, un motor por
// monitor) y cada cuadro son ~3.5 ms de GPU a 1080p con 20 capas (grabar.js --medir); todo en la
// escena es lento (respirar, mecerse, ráfagas), y a 30 no se nota. Con batería, 20.
// Se cambia en escena.json ("rendimiento") o en vivo con las propiedades del fondo (setPropiedad).
const RENDIMIENTO = { fpsMax: 60, ahorroBateria: true, modo: 'auto', escala: 1 };
const VISUAL = { bloom: 0, rimLight: 0, contraste: 0, nitidez: 0, desenfoqueFondo: 0, vineta: 0, calidez: 0, grano: 0 };
// Modos (2026-09-25, el usuario: "lo más ligera posible", "un modo de ahorro de energía que vaya junto a
// la batería" y "un modo juego donde la imagen se mantiene pero pierde animaciones").
//   normal: todo, con el tope de fps.   ahorro: 15 fps, la capa WebGL al 60 % de resolución, 40 % de las
//   partículas y sin los efectos que cuestan en cada píxel.   juego: un cuadro y quieto (la GPU a 0); el
//   reloj se repinta cada 30 s.   auto: normal enchufado, ahorro con batería (si ahorroBateria).
// WHY tan agresivo: todo Flor de Noche dibuja en la gráfica INTEGRADA (medido el 25-09: el estudio abierto
// la tenía al 97 % y la NVIDIA parada), así que cada cuadro y cada píxel cuentan.
// Se cambia con la propiedad `modo`, o con modo.json en la carpeta del fondo ({"modo": "juego"}), que el
// motor mira cada 3 s: así funciona aunque el host no mande propiedades (accesos directos del escritorio).
const MODOS = ['auto', 'normal', 'ahorro', 'juego'];
const AHORRO = { fps: 15, escala: 0.6, particulas: 0.4,
  sinEfectos: ['rayos', 'kira', 'aura', 'agua', 'mecer', 'espectro'] };

/**
 * Widgets. Cada uno es `(motor, ctx, w) => caja | null`, donde `caja` es {x, y, w, h} en
 * fracción de pantalla (la usa el estudio para poder arrastrarlo).
 *
 * Abierto a propósito: `registrarWidget(tipo, fn)` añade uno nuevo sin tocar el motor. Los de
 * casa (reloj, musica, texto) se registran abajo por la misma puerta que cualquier otro.
 */
export const WIDGETS = {};

export function registrarWidget(tipo, pintar) {
  if (typeof pintar !== 'function') throw new Error(`El widget "${tipo}" necesita una función`);
  WIDGETS[tipo] = pintar;
}
const ANCHO_ZONA = 512;       // resolución a la que se leen las zonas pintadas (con suavizar r=5 + gl.LINEAR es idéntico a 1024/r=10 y 4x más rápido)
const RADIO_SUAVIZAR = 5;     // radio de suavizado de borde (~1 % del ancho, igual que 10 sobre 1024)
const PUNTOS_POR_ZONA = 3000; // candidatos para que nazcan partículas

/** Desenfoque de caja separable sobre un canal alfa: suaviza el borde de las zonas pintadas. */
function suavizar(a, w, h, r, tmpBuf = null) {
  const tmp = (tmpBuf && tmpBuf.length === a.length) ? tmpBuf : new Uint8Array(a.length);
  const out = new Uint8Array(a.length);
  const invN = 1 / (r * 2 + 1);
  for (let y = 0; y < h; y++) {
    const fila = y * w;
    let s = 0;
    for (let x = -r; x <= r; x++) s += a[fila + (x < 0 ? 0 : (x >= w ? w - 1 : x))];
    for (let x = 0; x < w; x++) {
      tmp[fila + x] = (s * invN) | 0;
      const xr = x + r + 1, xl = x - r;
      s += a[fila + (xr < w ? xr : w - 1)] - a[fila + (xl > 0 ? xl : 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[(y < 0 ? 0 : (y >= h ? h - 1 : y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = (s * invN) | 0;
      const yb = y + r + 1, yt = y - r;
      s += tmp[(yb < h ? yb : h - 1) * w + x] - tmp[(yt > 0 ? yt : 0) * w + x];
    }
  }
  return out;
}

export class Engine {
  /** `base` antepone una ruta a escena, imágenes y zonas (la vista previa del estudio usa "../"). */
  constructor(canvasGL, canvasUI, escena, base = '') {
    this.base = base;
    this.canvasGL = canvasGL;
    this.canvasUI = canvasUI;
    this.ui = canvasUI.getContext('2d');
    this.escena = SceneLoader.validate(escena);
    this.gl = null;
    this.corriendo = false;
    this.tiempo = 0;
    this.ultimo = performance.now();
    this.fps = 60;
    this.rendimiento = { ...RENDIMIENTO, ...(this.escena.rendimiento || {}) };
    this.visual = { ...VISUAL, ...(this.escena.visual || {}) };
    this._glSucio = true;
    this._sprites = {};
    this._buf = {
      tipos: new Int32Array(MAX_CAPAS),
      params: new Float32Array(MAX_CAPAS * 4),
      centros: new Float32Array(MAX_CAPAS * 2),
      radios: new Float32Array(MAX_CAPAS),
      ojoA: new Float32Array(MAX_CAPAS * 4),
      ojoB: new Float32Array(MAX_CAPAS * 4),
      extra: new Float32Array(MAX_CAPAS),
      enPelo: new Float32Array(MAX_CAPAS),
      pzRaiz: new Float32Array(MAX_PIEZAS * 2),
      pzAng: new Float32Array(MAX_PIEZAS),
      pzDesp: new Float32Array(MAX_PIEZAS * 2),
      pzTipo: new Float32Array(MAX_PIEZAS),
      cad0: new Float32Array(MAX_PIEZAS * 2),
      cad1: new Float32Array(MAX_PIEZAS * 2),
      cad2: new Float32Array(MAX_PIEZAS * 2),
      cad3: new Float32Array(MAX_PIEZAS * 2),
      mRaiz: new Float32Array(MAX_MECHONES * 2),
      mAng: new Float32Array(MAX_MECHONES),
      bandasCero: new Float32Array(BANDAS),
    };
    this.mallaPelo = null;
    this.datosMallaPelo = null;
    this.fboPelo = null;
    this.texPeloMalla = null;
    this.fboPeloTam = [0, 0];
    this.vaoQuad = null;
    this.progPelo = null;
    this.uPelo = null;
    this.enBateria = false;
    this.modo = MODOS.includes(this.rendimiento.modo) ? this.rendimiento.modo : 'auto';
    this.modoActivo = 'normal';       // el efectivo (auto ya resuelto); lo cambia revisarModo()
    this.relojJuego = null;           // en modo juego, el temporizador que repinta los widgets
    this.proximo = 0;                 // reservado (compat)
    // Desfase por monitor (?pantalla=1,2...) para que dos pantallas no dibujen en el mismo vsync
    const _qs = new URLSearchParams(location.search);
    const _numPant = parseInt(_qs.get('pantalla') || '0', 10) || 0;
    this._esSecundaria = _numPant > 0 && !_qs.has('principal');
    this._vsyncTick = _numPant > 0 ? (_numPant - 1) : 0;
    this._primerCuadro = false;
    this._hz = 0;
    this._hzUltimo = 0;
    this._hzMuestras = [];
    this._hzTicks = 0;
    this._spriteLuna = null;
    this.viento = 1;                  // la ráfaga común (moverViento)
    this.vientoFuerza = +((this.escena.controlesPorDefecto || {}).vientoFuerza ?? 1);
    this.inercia = [0, 0];            // puntas respecto al cuerpo (moverInercia)
    this.seguidor = null;             // resorte que sigue al cuerpo: {x, v}
    try {   // navigator.getBattery no existe en todos los hosts: sin él, como enchufado
      navigator.getBattery?.().then((b) => {
        const mirar = () => { this.enBateria = !b.charging; this.revisarModo(); };
        mirar();
        b.addEventListener('chargingchange', mirar);
      }).catch(() => {});
    } catch { /* sin batería conocida */ }
    this.mouse = [0.5, 0.5];        // pantalla, normalizado, origen arriba-izquierda
    this.mouseSuave = [0.5, 0.5];   // el que usa la mirada (ver bucle)
    this.mouseVel = [0, 0];         // velocidad suavizada del cursor (brisa táctil en mechones y partículas)
    this.cabezaDeriva = [0, 0];     // micro-vida 2.5D de la cabeza cuando el cursor descansa
    this._parp = new Map();         // máquina de estados orgánica de parpadeo por capa
    this._vientoPrev = 1;
    this._airePrev = 0.5;
    // Mirada viva: con el cursor quieto, los ojos saltan a puntos cercanos (sacadas) y se quedan
    // un rato en cada uno, como hace una persona. Ver cuadro().
    this.mirada = [0.5, 0.5];
    this.sacada = [0, 0];
    this.ultimoMouse = [0.5, 0.5];
    this.quietoDesde = 0;
    this.proximaSacada = 0;
    this.imagen = { w: 16, h: 9 };
    this.zonas = new Map();         // id -> { alpha, w, h, puntos, centro, url }
    this.particulas = new Map();    // id -> []
    this.resaltada = null;
    this.mostrarHuecos = false;     // el estudio lo activa en el paso Widgets
    this.cancion = null;
    this.audio = null;
    this.ultimoAudio = -1e9;
    this.barrasSuave = new Array(28).fill(0.04);
  }

  async start() {
    this.initGL();
    // Paralelizar shader.glsl + máscaras de zonas + mapas extra (mechones/rotar) + imágenes principales en un solo lote
    const shaderP = this.gl
      ? fetch('shader.glsl', { cache: 'no-store' }).then((r) => {
          if (!r.ok) throw new Error('No se pudo cargar shader.glsl');
          return r.text();
        })
      : Promise.resolve(null);
    const urlsZonas = [...new Set(this.escena.capas.map((c) => c.zona).filter(Boolean))];
    const preZonas = new Map();
    const zonasPreP = Promise.all(urlsZonas.map(async (u) => {
      preZonas.set(u, await this.cargarImagen(this.url(u)));
    }));
    const capaM = this.escena.capas.find((c) => c.tipo === 'mechones' && c.mapa);
    const capaR = this.escena.capas.find((c) => c.tipo === 'rotar' && c.pieza);
    const mechPreP = this.gl && capaM ? this.cargarImagen(this.url(capaM.mapa)) : Promise.resolve(null);
    const rotPreP = this.gl && capaR ? this.cargarImagen(this.url(capaR.pieza), 'color') : Promise.resolve(null);
    const [shaderTxt, , , imgMechones, imgRot] = await Promise.all([
      shaderP, this.cargarImagenes(), zonasPreP, mechPreP, rotPreP,
    ]);
    await this.cargarZonas(preZonas, {
      urlM: capaM ? capaM.mapa : null, imgM: imgMechones,
      urlR: capaR ? capaR.pieza : null, imgR: imgRot,
    });
    if (this.gl && shaderTxt) {
      this.compilar(shaderTxt);
    }
    this.resize();
    window.addEventListener('resize', () => this.resize());
    if (!FPS_VISTA_PREVIA) {
      this.leerModoArchivo();
      setInterval(() => this.leerModoArchivo(), 3000);
    }
    this.corriendo = true;
    this.ultimo = performance.now();
    this._bucleFn = (ts) => this.bucle(ts);
    window.__florAudio = (bins) => this.setAudio(bins);   // audio real WASAPI Loopback desde flor_shell (Rust)
    requestAnimationFrame((ts) => {
      this.bucle(ts);
      // Crossfade suave del canvas WebGL sobre miniatura.jpg (cero parpadeo al aparecer)
      this.canvasGL.classList.add('listo');
      setTimeout(() => { document.body.style.backgroundImage = 'none'; }, 700);
    });
    this.revisarModo();               // el modo de partida (escena, batería) ya con todo cargado
  }

  pausar(pausar) {
    if (pausar) {
      this.corriendo = false;
    } else if (!this.corriendo && this.modoActivo !== 'juego') {   // en modo juego solo lo despierta revisarModo
      this.corriendo = true;
      this.ultimo = performance.now();
      this.proximo = 0;
      this._hzUltimo = 0;
      requestAnimationFrame(this._bucleFn || ((ts) => this.bucle(ts)));
    }
  }

  // ---------------------------------------------------------------------------
  // Carga
  // ---------------------------------------------------------------------------

  initGL() {
    const gl = this.canvasGL.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      this.canvasGL.style.display = 'none';
      return;
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.gl = gl;
  }

  url(ruta) {
    return !ruta || /^(data:|blob:|https?:|asset:)/.test(ruta) ? ruta : this.base + ruta;
  }

  /** `reducir`: 'color' | 'indice' baja la imagen al tamaño de la pantalla (ver anchoTextura). Una lámina 4K en una
   * pantalla 1080p gastaba ~32 MB de GPU por textura, ~300 MB en total, sin ganar nada visible. 'indice' usa vecino
   * más cercano porque sus canales son números de pieza, no colores. Devuelve un ImageBitmap con naturalWidth/Height
   * de la imagen ORIGINAL: el motor solo los usa para la proporción (this.imagen). */
  cargarImagen(src, reducir = null) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = async () => {
        const ancho = reducir ? this.anchoTextura() : 0;
        if (!ancho || img.naturalWidth <= ancho) return resolve(img);
        try {
          const bmp = await createImageBitmap(img, {
            resizeWidth: ancho, resizeHeight: Math.max(1, Math.round(img.naturalHeight * ancho / img.naturalWidth)),
            resizeQuality: reducir === 'indice' ? 'pixelated' : 'high',
            // WHY: el motor activa UNPACK_FLIP_Y_WEBGL (línea ~199), que WebGL aplica a <img> pero NO a ImageBitmap:
            // sin esto la lámina reducida sale boca abajo (visto el 08-11).
            imageOrientation: 'flipY',
            // WHY: estos PNG guardan la imagen ENTERA en RGB y usan el alfa solo como máscara (el 100 % de los píxeles
            // transparentes lleva color, medido en columbina). Por defecto el navegador premultiplica y borra ese color:
            // salían trazos blancos en el hombro, la boca con contornos y sombras grises (visto el 08-11).
            premultiplyAlpha: 'none' });
          bmp.naturalWidth = img.naturalWidth;
          bmp.naturalHeight = img.naturalHeight;
          resolve(bmp);
        } catch { resolve(img); }   // sin createImageBitmap o sin memoria: la imagen entera, como antes
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  /** Ancho máximo de textura en píxeles: la pantalla (1:1; con 1,25 de margen ahorraba 22 MB menos y no se distinguía). Se cambia en
   * escena.json ("rendimiento": {"texturaMax": n}); 0 = sin reducir. screen.width y no innerWidth: al cargar,
   * la ventana del fondo aún no tiene su tamaño final. */
  anchoTextura() {
    const t = this.rendimiento.texturaMax;
    if (t !== undefined) return +t || 0;
    return Math.ceil(screen.width * (window.devicePixelRatio || 1));
  }

  async cargarImagenes() {
    const a = this.escena.assets;
    const { fondo, cuerpo, pelo, cuerpoSinPelo } = a;
    const conPelo = Boolean(pelo && cuerpoSinPelo && !this.sinCapaPelo);
    const tienePiezas = Boolean(conPelo && a.piezas && a.piezasIndice && a.piezasInfo && a.peloBase && a.cuerpoBase);
    const capaSec = this.escena.capas.find((c) => c.tipo === 'secuencia');
    const capaCoreo = this.escena.capas.find((c) => c.tipo === 'coreografia');
    const secP = capaSec && capaSec.atlas ? this.cargarImagen(this.url(capaSec.atlas)) : Promise.resolve(null);
    const gestoP = capaCoreo && capaCoreo.gesto ? this.cargarImagen(this.url(capaCoreo.gesto), 'color') : Promise.resolve(null);

    this.rigPelo = a.rigPelo ? await fetch(this.url(a.rigPelo), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
    this.rigTela = a.rigTela ? await fetch(this.url(a.rigTela), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
    this.pirotecnia = a.pirotecnia ? await fetch(this.url(a.pirotecnia), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
    this.pasoFuegos = null;
    if (this.pirotecnia) {
      this.imgFuegos = await Promise.all([this.cargarImagen(this.url(this.pirotecnia.luz)), this.cargarImagen(this.url(this.pirotecnia.indice))]).catch(() => null);
      if (!this.imgFuegos || this.imgFuegos.includes(null)) this.pirotecnia = null;
    }
    this.mallaTela = null;
    this.mallaFleq = null;
    this.rigFlequillo = a.rigFlequillo ? await fetch(this.url(a.rigFlequillo), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
    this.imgMedias = a.medias ? await this.cargarImagen(this.url(a.medias)).catch(() => null) : null;
    this.piezas = null;
    this.imgFondo = this.imgCuerpo = this.imgPelo = this.imgSinPelo = this.imgPiezas = this.imgPiezasIdx = null;

    if (tienePiezas) {
      // Ruta rápida: cuando hay piezas, col_cuerpo/pelo_rgba/cuerpo_sin_pelo (~38 MB en 4K) se descartaban;
      // cargamos directo [fondo, piezas, piezasIndice, peloBase, cuerpoBase, piezasInfo] en un solo lote paralelo.
      const [fImg, pImg, pIdx, pb, cb, info, sImg, gImg] = await Promise.all([
        // con farolillos recortados, el fondo sin ellos; si faltara, el de siempre (se verían dobles, no huecos)
        (a.fondoPiezas ? this.cargarImagen(this.url(a.fondoPiezas), 'color') : Promise.resolve(null)).then((f) => f || this.cargarImagen(this.url(fondo), 'color')),
        this.cargarImagen(this.url(a.piezas), 'color'),
        this.cargarImagen(this.url(a.piezasIndice), 'indice'),
        this.cargarImagen(this.url(a.peloBase), 'color'),
        this.cargarImagen(this.url(a.cuerpoBase), 'color'),
        fetch(this.url(a.piezasInfo), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        secP, gestoP,
      ]);
      this.imgFondo = fImg;
      this.imgSecuencia = sImg;
      this.imgGesto = gImg;
      if (pImg && pIdx && pb && cb && Array.isArray(info) && info.length) {
        [this.imgPiezas, this.imgPiezasIdx, this.imgPelo, this.imgSinPelo] = [pImg, pIdx, pb, cb];
        this.piezas = info.slice(0, MAX_PIEZAS);
        this.estadoPiezas = this.piezas.map(() => ({ ang: 0, vel: 0, desp: [0, 0] }));
      } else {
        // Respaldo si faltó algún archivo de piezas: cerrar parciales y caer al modo cuerpo/pelo normal
        for (const x of [pImg, pIdx, pb, cb]) x?.close?.();
        if (a.fondoPiezas) { this.imgFondo?.close?.(); this.imgFondo = await this.cargarImagen(this.url(fondo), 'color'); }
        [this.imgCuerpo, this.imgPelo, this.imgSinPelo] = await Promise.all([
          this.cargarImagen(this.url(cuerpo), 'color'),
          this.cargarImagen(this.url(pelo), 'color'),
          this.cargarImagen(this.url(cuerpoSinPelo), 'color'),
        ]);
        if (!this.imgPelo || !this.imgSinPelo) {
          this.imgPelo?.close?.(); this.imgSinPelo?.close?.();
          this.imgPelo = this.imgSinPelo = null;
        }
      }
    } else {
      const [fImg, cImg, pImg, spImg, sImg, gImg] = await Promise.all([
        this.cargarImagen(this.url(fondo), 'color'),
        this.cargarImagen(this.url(cuerpo), 'color'),
        conPelo ? this.cargarImagen(this.url(pelo), 'color') : null,
        conPelo ? this.cargarImagen(this.url(cuerpoSinPelo), 'color') : null,
        secP, gestoP,
      ]);
      [this.imgFondo, this.imgCuerpo, this.imgPelo, this.imgSinPelo, this.imgSecuencia, this.imgGesto] = [fImg, cImg, pImg, spImg, sImg, gImg];
      if (!this.imgPelo || !this.imgSinPelo) {
        this.imgPelo?.close?.(); this.imgSinPelo?.close?.();
        this.imgPelo = this.imgSinPelo = null;
      }
    }
    const base = this.imgFondo || this.imgSinPelo || this.imgCuerpo;
    if (!base) throw new Error('No se encontró la imagen de fondo');
    this.imagen = { w: base.naturalWidth || base.width, h: base.naturalHeight || base.height };
    // WHY: el bokeh se tiñe con la luz que hay donde nace; con un color fijo todas las láminas
    // tendrían el mismo bokeh, que es justo la queja (2026-09-23: "brillos distintos").
    if (this.imgFondo) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = Math.max(1, Math.round(64 * this.imagen.h / this.imagen.w));
      const cc = c.getContext('2d', { willReadFrequently: true });
      cc.drawImage(this.imgFondo, 0, 0, c.width, c.height);
      const fig = this.imgCuerpo || this.imgSinPelo;
      if (fig) cc.drawImage(fig, 0, 0, c.width, c.height);
      if (!this.imgCuerpo && this.imgPelo) cc.drawImage(this.imgPelo, 0, 0, c.width, c.height);
      this.muestra = { w: c.width, h: c.height, datos: cc.getImageData(0, 0, c.width, c.height).data };
    }
    if (this.gl) {
      this.texFondo = this.textura(this.imgFondo);
      this.texCuerpo = this.textura(this.imgSinPelo || this.imgCuerpo);
      this.texPelo = this.imgPelo ? this.textura(this.imgPelo) : this.textura(null);
      this.texPiezas = this.piezas ? this.textura(this.imgPiezas) : this.textura(null);
      // el índice, sin interpolar: sus canales son números de pieza
      this.texPiezasIdx = this.piezas ? this.textura(this.imgPiezasIdx, 1, 1, true) : this.textura(null, 1, 1, true);
      this.texSecuencia = this.imgSecuencia ? this.textura(this.imgSecuencia) : this.textura(null);
      this.texGesto = this.imgGesto ? this.textura(this.imgGesto) : this.textura(null);
      // Extraer cajas y esqueletos de reposo de la malla de pelo y mechones ANTES de soltar los ImageBitmap
      this.datosMallaPelo = this.analizarMallaPelo();
      // Con WebGL las imágenes ya viven en la GPU: se suelta la copia de CPU de los ImageBitmap (las <img> enteras no
      // tienen close). Quedan como objetos, así que `this.imgPelo ? 1 : 0` sigue valiendo. Sin GL (dibujarPlano) se conservan.
      for (const k of ['imgFondo', 'imgCuerpo', 'imgPelo', 'imgSinPelo', 'imgPiezas', 'imgPiezasIdx', 'imgGesto', 'imgSecuencia']) this[k]?.close?.();
    }
  }

  /** `cercano`: sin interpolar, para mapas cuyos canales son índices (el de mechones). */
  textura(fuente, w = 1, h = 1, cercano = false) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (fuente instanceof Uint8Array) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, fuente);
    } else if (fuente) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fuente);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, cercano ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, cercano ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  async cargarZonas(precargadas = null, preExtras = null) {
    const vigentes = new Set();
    await Promise.all(this.escena.capas.map(async (capa, idx) => {
      vigentes.add(capa.id);
      const previa = this.zonas.get(capa.id);
      if (previa && previa.url === capa.zona) return;
      const imgPre = precargadas && capa.zona && precargadas.has(capa.zona) ? precargadas.get(capa.zona) : undefined;
      await this.leerZona(capa.id, capa.zona, imgPre, capa.tipo, idx < MAX_CAPAS);
    }));
    for (const id of [...this.zonas.keys()]) if (!vigentes.has(id)) this.zonas.delete(id);
    this.subirZonas();
    this._zonaCanvas = this._zonaCtx = this._blurTmp = this._bfsVisto = this._bfsPila = null;
    // Mapa de mechones (una capa de mechones por escena): R = índice + 1, G = posición a lo largo del
    // mechón (0 raíz, 1 punta), B = peso. Cada mechón con su estado de resorte (ángulo y velocidad).
    const capaM = this.escena.capas.find((c) => c.tipo === 'mechones' && c.mapa);
    const urlM = capaM ? capaM.mapa : null;
    if (this.gl && (urlM !== this.urlMechones || !this.texMechones)) {
      const img = (preExtras && urlM && preExtras.urlM === urlM)
        ? preExtras.imgM
        : (urlM ? await this.cargarImagen(this.url(urlM)) : null);
      if (this.texMechones) this.gl.deleteTexture(this.texMechones);
      this.texMechones = this.textura(img, 1, 1, true);
      img?.close?.();
      this.urlMechones = urlM;
      this.mechones = (capaM ? capaM.mechones || [] : []).slice(0, MAX_MECHONES).map(() => ({ ang: 0, vel: 0 }));
    }
    // Pieza que gira (capa `rotar`, 17-11, sidecar_src\escena_viva\LEEME.md): una por escena. `pieza` es UNA aspa limpia
    // (RGBA, tamano de la lamina); el shader la repite `aspas` veces en su plano (elipse) y la gira. Lo fijo es la zona.
    // shortcut: una pieza giratoria por escena; si hace falta mas de una, pasar a una textura por capa.
    const capaR = this.escena.capas.find((c) => c.tipo === 'rotar' && c.pieza);
    const urlR = capaR ? capaR.pieza : null;
    if (this.gl && (urlR !== this.urlRot || !this.texRot)) {
      const img = (preExtras && urlR && preExtras.urlR === urlR)
        ? preExtras.imgR
        : (urlR ? await this.cargarImagen(this.url(urlR), 'color') : null);
      if (this.texRot) this.gl.deleteTexture(this.texRot);
      this.texRot = this.textura(img);
      img?.close?.();
      this.urlRot = img ? urlR : null;
    }
    if (this.escena.capas.some((c) => c.tipo === 'espectro')) this.conectarPuente();
  }

  /** Estado del espectro y, de respaldo, el puente de prueba. WHY el puente solo de respaldo: la app
   * ya captura el audio del sistema y lo entrega como Lively (setAudio, 128 bins); el puente sirve
   * donde no hay host (vista previa, grabadora). Sin ninguno de los dos el espectro no se ve. */
  conectarPuente() {
    if (this.espectro) return;
    this.espectro = { b: new Float32Array(BANDAS), bajo: 0 };
    this.puente = null;
    // WHY solo con ?puente: en el fondo de verdad el audio llega de la app; sin esto el motor
    // reintentaba el WebSocket cada 5 s para nada.
    if (!new URLSearchParams(location.search).has('puente')) return;
    const abrir = () => {
      let ws;
      try { ws = new WebSocket(PUENTE); } catch (e) { return; }
      ws.onmessage = (e) => { try { this.puente = JSON.parse(e.data); } catch (err) { /* marco raro */ } };
      ws.onclose = () => { this.puente = null; setTimeout(abrir, 5000); };
    };
    abrir();
  }

  /** Suaviza el audio: sube rápido (el golpe se ve) y baja despacio (no parpadea). */
  moverAudio(dt) {
    if (!this.espectro) return;
    const hostVivo = this.audio && performance.now() - this.ultimoAudio < 600;
    const crudo = hostVivo ? bandasDeBins(this.audio) : (this.puente || { b: [], bajo: 0 });
    const sube = 1 - Math.exp(-dt * 25), baja = 1 - Math.exp(-dt * 6);
    for (let i = 0; i < BANDAS; i++) {
      const v = crudo.b[i] || 0;
      this.espectro.b[i] += (v - this.espectro.b[i]) * (v > this.espectro.b[i] ? sube : baja);
    }
    const v = crudo.bajo || 0;
    this.espectro.bajo += (v - this.espectro.bajo) * (v > this.espectro.bajo ? sube : baja);
  }

  /** La ráfaga común (~0.3-1.6, media ~0.95) de pelo, mechones, telas, plantas y partículas.
   * WHY suma de senos de periodos que no casan: sale un viento que nunca se repite igual, con calmas y
   * rachas, y es barato (se calcula una vez por cuadro, no por píxel). vientoFuerza (propiedad del
   * fondo) lo escala; 0 = sin viento. */
  moverViento() {
    const t = this.tiempo;
    // Envolvente orgánica de calma -> brisa -> ráfaga viva para que pelo, ropa, pétalos, brasas y marco respiren al unísono
    const oleada = Math.pow(0.5 + 0.5 * Math.sin(t * 0.13 + 0.6), 3.0) * 0.45;
    const r = 0.88 + oleada + 0.26 * Math.sin(t * 0.21) + 0.17 * Math.sin(t * 0.57 + 1.3)
      + 0.09 * Math.sin(t * 1.13 + 2.1) + 0.06 * Math.sin(t * 2.3 + 0.4);
    this.viento = r * this.vientoFuerza;
  }

  /** Inercia (2026-09-25): cuando la figura se mueve (cursor y balanceo de reposo), las puntas del pelo,
   * los mechones y el bajo de la falda llegan tarde, se pasan un poco y vuelven. Es un resorte que
   * sigue al desplazamiento del cuerpo; u_inercia es cuánto se queda atrás. Las mismas cuentas que el
   * shader para mover el cuerpo (pCuerpo): cursor·0.0045·paralaje + reposo. */
  moverInercia(dt) {
    const [cx, cy] = this.cubrir();
    const mx = (this.mouseSuave[0] + this.cabezaDeriva[0] - 0.5) * cx + 0.5;
    const my = 1 - ((this.mouseSuave[1] + this.cabezaDeriva[1] - 0.5) * cy + 0.5);
    const par = +(this.escena.paralaje || 1);
    const t = this.tiempo;
    const respCapa = this.escena.capas.find((c) => c.tipo === 'respirar' && c.visible !== false);
    const aireAct = respCapa ? this.aireDe(respCapa, 0) : 0.5;
    const dAire = dt > 0 ? Math.max(-0.4, Math.min(0.4, (aireAct - this._airePrev) / Math.max(0.008, dt))) : 0;
    const dViento = dt > 0 ? Math.max(-0.6, Math.min(0.6, (this.viento - this._vientoPrev) / Math.max(0.008, dt))) : 0;
    this._airePrev = aireAct;
    this._vientoPrev = this.viento;
    const cuerpo = [(mx - 0.5) * 0.0045 * par + Math.sin(t * 0.31) * 0.0008 + dViento * 0.0022,
      (my - 0.5) * 0.0045 * par + Math.sin(t * 0.23 + 1.3) * 0.0006 - dAire * 0.0036];
    // el cabeceo de la coreografía también arrastra las puntas: una fracción de lo que se mueve la cabeza
    // (entero, en un cabeceo de 11° la punta se quedaba ~100 px atrás y se despegaba)
    if (this.coreo && (this.coreo.cab || this.coreo.desl[0] || this.coreo.desl[1])) {
      const c = this.coreo;
      cuerpo[0] -= (Math.sin(c.cab) * (c.piv[1] - c.centro[1]) / (this.imagen.w / this.imagen.h) + c.desl[0]) * (c.arrastre ?? 0.2);
      cuerpo[1] += c.desl[1] * (c.arrastre ?? 0.2);
    }
    if (!this.seguidor || dt <= 0) {
      this.seguidor = { x: [...cuerpo], v: [0, 0] };
    } else {
      // ~1.1 Hz y poco amortiguado (0.3): llega tarde y rebota una vez, como pelo con peso
      const w0 = 2 * Math.PI * 1.1, z = 0.3, pasos = Math.ceil(dt * 120), h = dt / pasos;
      const s = this.seguidor;
      for (let n = 0; n < pasos; n++) {
        for (const k of [0, 1]) {
          s.v[k] += (-w0 * w0 * (s.x[k] - cuerpo[k]) - 2 * z * w0 * s.v[k]) * h;
          s.x[k] += s.v[k] * h;
        }
      }
    }
    this.inercia = [this.seguidor.x[0] - cuerpo[0], this.seguidor.x[1] - cuerpo[1]];
  }

  /** El aire de una capa de respirar en este instante (0 espirado .. ~1.15 inspirado): lo lee el shader
   * en u_extra. Coseno con la fase deformada (inspira el 45 % del ciclo, espira el 55 %, sin esquinas),
   * ~4.5 s por respiración, y ni el ritmo ni la hondura son de metrónomo (senos lentos). */
  aireDe(capa, i) {
    const t = this.tiempo * (0.25 + 1.75 * (capa.velocidad ?? 0.35)) + i * 1.7;
    const lento = (a, b) => 0.5 + 0.5 * Math.sin(t * a + b) * Math.cos(t * a * 0.37 + b * 1.7);
    const p = ((t * 0.26 + 0.3 * lento(0.05, i)) % 1 + 1) % 1;
    const q = p + 0.535 * Math.sin(2 * Math.PI * p) / (2 * Math.PI);
    return (0.5 - 0.5 * Math.cos(2 * Math.PI * q)) * (0.85 + 0.3 * lento(0.11, i + 9));
  }

  /** Parpadeo humano orgánico por capa (06-12-2026 — [Gemini — Gemini 4 Neon (High)]):
   * intervalos irregulares (2.4–6.2 s), ~22 % de parpadeo doble natural, cierre rápido (65 ms) y apertura sedosa (175 ms). */
  avanzarParpadeos(dt) {
    if (dt <= 0) return;
    for (const capa of this.escena.capas) {
      if (capa.tipo !== 'parpadeo' || capa.visible === false) continue;
      let st = this._parp.get(capa.id);
      if (!st) {
        st = { fase: 'espera', t: 0, espera: 1.4 + Math.random() * 2.6, doble: false, valor: 0 };
        this._parp.set(capa.id, st);
      }
      const vel = Math.max(0.4, 0.5 + (capa.velocidad ?? 0.5));
      st.t += dt;
      if (st.fase === 'espera') {
        st.valor = 0;
        if (st.t >= st.espera / vel) {
          st.fase = 'cerrando';
          st.t = 0;
          if (!st.enDoble) st.doble = Math.random() < 0.22;
        }
      } else if (st.fase === 'cerrando') {
        const u = Math.min(1, st.t / 0.065);
        st.valor = u * u;
        if (u >= 1) { st.fase = 'pausa'; st.t = 0; }
      } else if (st.fase === 'pausa') {
        st.valor = 1;
        if (st.t >= 0.026) { st.fase = 'abriendo'; st.t = 0; }
      } else {
        const u = Math.min(1, st.t / 0.175);
        const inv = 1 - u;
        st.valor = inv * inv * inv;
        if (u >= 1) {
          st.valor = 0;
          st.fase = 'espera';
          st.t = 0;
          if (st.doble) {
            st.doble = false;
            st.enDoble = true;
            st.espera = 0.12 + Math.random() * 0.07;
          } else {
            st.enDoble = false;
            st.espera = 2.5 + Math.random() * 3.8;
          }
        }
      }
    }
  }

  parpadeoVal(id) {
    const st = this._parp.get(id);
    return st ? st.valor : 0;
  }

  /** Coreografía (2026-09-25, el trend "Her boyfriend's a loser / Hop!": animación tipo Live2D de UN dibujo).
   * Capa `coreografia` con `claves: [[t, canal, valor], ...]` (segundos dentro del ciclo) que mueve lo que
   * ya hay: `cabeceo` (grados; la cabeza se inclina desde `pivote`, el cuello), `dx`/`dy` (la cabeza se
   * desliza, en anchos de cara; y + abajo), `parpado`
   * (0-1, se suma al parpadeo), `giro` (-1..1, se suma al cursor del giro 2.5D), `sonrojo` (0-1, tiñe la
   * zona de la capa: las mejillas), `zoom` (cámara hacia `centro`, la cara; corte seco) e `impulso`
   * (golpe a los resortes del pelo y las piezas cuando el reloj pasa por esa clave). `ciclo` segundos y
   * `pausa` quieta después; se repite. Sin `pivote`/`centro`, salen de la cara del personaje.
   * WHY en el motor y no un vídeo: el trend es justo esto, un solo dibujo deformado a ritmo. */
  moverCoreo(dt) {
    const capa = this.escena.capas.find((c) => c.tipo === 'coreografia' && c.visible !== false);
    const antes = this.tauCoreo;
    this.coreo = null;
    this.tauCoreo = undefined;
    if (!capa) return;
    if (!this.canalesCoreo || this.canalesCoreo.capa !== capa) {   // claves agrupadas por canal y ordenadas
      const canales = {};
      for (const [t, que, v] of capa.claves || []) (canales[que] ||= []).push([+t, +v]);
      Object.values(canales).forEach((l) => l.sort((a, b) => a[0] - b[0]));
      this.canalesCoreo = { capa, canales };
    }
    const canales = this.canalesCoreo.canales;
    const ciclo = +capa.ciclo || 3.3, total = ciclo + Math.max(0, +capa.pausa || 0);
    const tau = ((this.tiempo - (+capa.inicio || 0)) % total + total) % total;
    const valor = (que, neutro) => {
      const l = canales[que];
      if (!l || !l.length || tau > ciclo || tau < l[0][0]) return neutro;
      let k = 0;
      while (k + 1 < l.length && l[k + 1][0] <= tau) k++;
      if (k + 1 >= l.length || CORTE.has(que)) return l[k][1];
      const f = (tau - l[k][0]) / Math.max(1e-6, l[k + 1][0] - l[k][0]);
      return l[k][1] + (l[k + 1][1] - l[k][1]) * f * f * (3 - 2 * f);
    };
    // impulsos: las claves que el reloj acaba de cruzar (también al dar la vuelta al ciclo)
    if (dt > 0 && antes !== undefined) {
      const cruza = (t) => (antes <= tau ? t > antes && t <= tau : t > antes || t <= tau);
      for (const [t, v] of canales.impulso || []) {
        if (!cruza(t)) continue;
        (this.estadoPiezas || []).forEach((e, k) => { e.vel += v * (0.8 + 0.4 * ((k * 0.618) % 1)); });
        (this.mechones || []).forEach((e) => { e.vel += v; });
        if (this.seguidor) this.seguidor.v[1] += v * 0.01;
      }
    }
    this.tauCoreo = tau;
    const pj = (this.escena.personajes || []).find((p) => p.id === capa.personaje) || (this.escena.personajes || [])[0];
    const [fx, fy, fw, fh] = (pj && pj.cara) || [0.4, 0.2, 0.2, 0.2];
    const bb = (pj && pj.bbox) || [0, 0, 1, 1];
    const cx = fx + fw / 2, cy = fy + fh / 2;
    const int = capa.intensidad ?? 1;
    const cab = valor('cabeceo', 0) * Math.PI / 180 * int;
    const asp = this.imagen.w / this.imagen.h;
    const desl = [valor('dx', 0) * fw * int, valor('dy', 0) * fw * asp * int];   // en uv de la imagen, y abajo
    // El pelo lejos de la cara sigue a la cabeza con un resorte: llega tarde y se pasa un poco al volver, como las
    // coletas de Teto (17-20° cuando la cara se inclina 5°). ~1.6 Hz, z 0.35. El sombrero va con la cabeza.
    const obj = [cab, desl[0], desl[1]];
    if (!this.lagCoreo || dt <= 0) this.lagCoreo = { x: [...obj], v: [0, 0, 0] };
    else {
      const w0 = 2 * Math.PI * (capa.retrasoHz ?? 1.6), z = 0.35, pasos = Math.ceil(dt * 120), h = dt / pasos;
      const L = this.lagCoreo;
      for (let n = 0; n < pasos; n++) {
        for (let k = 0; k < 3; k++) {
          L.v[k] += (-w0 * w0 * (L.x[k] - obj[k]) - 2 * z * w0 * L.v[k]) * h;
          L.x[k] += L.v[k] * h;
        }
      }
    }
    this.coreo = {
      cab, desl, lag: [...this.lagCoreo.x],
      parp: valor('parpado', 0), sonrojo: valor('sonrojo', 0), giro: valor('giro', 0), zoom: valor('zoom', 1),
      // Gesto (27-09, "Op!"): 0-1, cuánto se ve la capa de puchero; el fundido corto lo dan las propias
      // teclas (dos claves pocos cuadros aparte), igual que el sonrojo, sin nada nuevo en `valor()`.
      gesto: valor('gesto', 0),
      centro: capa.centro || [cx, cy],
      // WHY el cuello y no el pecho (26-09): en los clips la cara se desliza e inclina y los hombros casi no se
      // mueven (~1°, 1 % del cuadro); girando desde el pecho, todo el retrato giraba como un bloque
      piv: capa.pivote || [cx, cy + 0.62 * fh],
      // x del personaje, y altura (de la imagen, y abajo) donde el cabeceo es 0 (base del cuello) y donde ya es
      // entero (barbilla); y a qué distancia del centro de la cara el pelo empieza a ir con retraso y ya va entero
      caja: capa.caja || [bb[0], bb[0] + bb[2], cy + 0.85 * fh, cy + 0.45 * fh],
      retraso: capa.retraso || [0.3 * fh, 0.7 * fh],
      arrastre: capa.arrastre,
      enCiclo: tau <= ciclo,   // en su ciclo la coreografía manda en los ojos: sin parpadeo propio a destiempo
    };
  }

  /** Secuencia (2026-09-27, capa "secuencia"): el trend se redibuja en dos, no se deforma. `cols`x`rows`
   * cuadrícula del atlas, `cuadros` cuántas celdas usa (en orden, fila a fila), `fps` cuadros por segundo
   * (14.7 = 29.4/2, "en dos"). `ciclo`/`pausa`/`inicio` como la coreografía; el cuadro vigente se
   * calcula aquí y solo se sube al shader como el rectángulo del atlas (`u_secRect`) y la caja donde
   * reemplaza a la figura (`u_secCaja`): nada de deformación. */
  moverSecuencia() {
    const capa = this.escena.capas.find((c) => c.tipo === 'secuencia' && c.visible !== false);
    this.sec = null;
    if (!capa || !capa.caja) return;
    const fps = Math.max(0.01, +capa.fps || 12);
    const cuadros = Math.max(1, +capa.cuadros || 1);
    const cols = Math.max(1, +capa.cols || 1), rows = Math.max(1, +capa.rows || 1);
    const ciclo = +capa.ciclo || cuadros / fps, total = ciclo + Math.max(0, +capa.pausa || 0);
    const tau = ((this.tiempo - (+capa.inicio || 0)) % total + total) % total;
    if (tau > ciclo) return;
    // +1e-6: tau*fps cae justo en el entero (fps del reloj = fps de grabar.js en la prueba) y el
    // redondeo de punto flotante duplicaba un cuadro y se saltaba el siguiente (medido, 27-09).
    const idx = Math.min(cuadros - 1, Math.floor(tau * fps + 1e-6));
    const col = idx % cols, fila = Math.floor(idx / cols);
    const u0 = col / cols, u1 = (col + 1) / cols;
    const y0 = fila / rows, y1 = (fila + 1) / rows;   // en la imagen del atlas, fila 0 arriba
    this.sec = { caja: capa.caja, rect: [u0, u1, 1 - y1, 1 - y0] };
  }

  /** Piezas: cada mechón usa una cadena física acoplada de 4 nodos (raíz → medio-alto → medio-bajo → punta)
   * que genera curvas en S reales, latigazo en las puntas, olas de viento propagadas espacialmente y cepillado
   * táctil 2D con el cursor; mantiene e.ang sincronizado para respaldo/coreografía y accesorios/objetos intactos. */
  moverPiezas(dt) {
    if (!this.piezas || dt <= 0) return;
    const capas = this.escena.capas;
    const mech = capas.find((c) => c.tipo === 'mechones');
    const ondPelo = capas.find((c) => c.tipo === 'ondular' && /^(pelo|melena|cabello)/i.test(c.id))
      || capas.find((c) => c.tipo === 'ondular');
    const dirRad = ((ondPelo && ondPelo.direccion) || 0) * Math.PI / 180;
    const dirX = Math.cos(dirRad), dirY = Math.sin(dirRad);
    const asp = Math.max(0.2, this.imagen.w / this.imagen.h);
    const [cx, cy] = this.cubrir();
    const curX = (this.mouseSuave[0] - 0.5) * cx + 0.5;
    const curY = (this.mouseSuave[1] - 0.5) * cy + 0.5;
    const curUVx = curX, curUVy = 1 - curY;
    const cursor = [(this.mouseSuave[0] - 0.5) * cx, -((this.mouseSuave[1] - 0.5) * cy)];
    const speedCur = Math.hypot(this.mouseVel[0], this.mouseVel[1]);
    const par = +(this.escena.paralaje || 1);
    const bajo = this.espectro ? this.espectro.bajo : 0;
    const pasos = Math.min(4, Math.max(1, Math.ceil(dt * (this.modoActivo === 'ahorro' ? 30 : 60))));
    const h = dt / pasos;
    const spines = this.mallaPelo && this.mallaPelo.spines;
    this.piezas.forEach((p, k) => {
      const e = this.estadoPiezas[k];
      const capa = p.tipo === 'mechon' ? mech : capas.find((c) => c.id === p.id);
      if (p.fijo || (capa && capa.visible === false)) {
        e.ang = 0; e.vel = 0; e.desp = [0, 0];
        if (e.cad) for (let j = 0; j < 3; j++) { e.cad[j].x = 0; e.cad[j].y = 0; e.cad[j].vx = 0; e.cad[j].vy = 0; }
        return;
      }
      if (p.mov === 'objeto') e.desp = [cursor[0] * 0.0045 * par * 0.8, cursor[1] * 0.0045 * par * 0.8];
      const fuerza = capa ? (capa.intensidad ?? 0.5) : 0.5;
      const ritmo = 0.25 + 1.75 * ((capa && capa.velocidad) ?? 0.5);
      const largo = Math.max(0.03, p.largo || 0.1);
      // --- Cadena de 4 nodos (Verlet / resortes acoplados) para mechones de pelo ---
      if (p.tipo === 'mechon' && spines && spines[k]) {
        const sp = spines[k];
        if (!e.cad) e.cad = [{ x: 0, y: 0, vx: 0, vy: 0 }, { x: 0, y: 0, vx: 0, vy: 0 }, { x: 0, y: 0, vx: 0, vy: 0 }];
        const n1 = e.cad[0], n2 = e.cad[1], n3 = e.cad[2];
        const nodos = [n1, n2, n3];
        // Cepillado táctil 2D fluido sobre los 3 nodos vivos del mechón (sin despegar piezas recortadas)
        if (speedCur > 0.03) {
          for (let j = 0; j < 3; j++) {
            const px = sp.pts[j + 1][0] + nodos[j].x;
            const py = sp.pts[j + 1][1] + nodos[j].y;
            const ddx = (px - curUVx) * asp, ddy = py - curUVy;
            const dist = Math.hypot(ddx, ddy);
            const radioT = 0.16;
            if (dist < radioT) {
              const peso = Math.pow(1 - dist / radioT, 1.25) * (0.40 + 0.60 * (j + 1) / 3) * (0.55 + 0.45 * fuerza);
              const invD = dist > 1e-4 ? 1 / dist : 0;
              const ix = (this.mouseVel[0] * 0.12 + ddx * invD * 0.045) * peso;
              const iy = (-this.mouseVel[1] * 0.12 + ddy * invD * 0.045) * peso;
              nodos[j].vx += Math.max(-0.55, Math.min(0.55, ix / asp)) * dt * 24;
              nodos[j].vy += Math.max(-0.55, Math.min(0.55, iy)) * dt * 24;
            }
          }
        }
        // Frecuencias naturales decrecientes raíz -> punta: curvas en S sedosas sin romper continuidad con pelo_base
        const wBase = 2 * Math.PI * 0.68 / Math.sqrt(largo / 0.12);
        const w1 = Math.min(10.5, Math.max(2.6, wBase * 1.15));
        const w2 = w1 * 0.74;
        const w3 = w1 * 0.56;
        const ampUV = Math.min(0.016, (0.0052 + largo * 0.088) * (0.45 + 0.72 * fuerza));
        // Vector perpendicular al mechón en reposo (dirección natural de balanceo libre)
        const tx = (sp.pts[3][0] - sp.pts[0][0]) * asp;
        const ty = sp.pts[3][1] - sp.pts[0][1];
        const tLen = Math.max(0.02, Math.hypot(tx, ty));
        const perpX = (-ty / tLen) / asp, perpY = tx / tLen;
        const faseEsp = sp.pts[0][0] * 4.4 * (dirX || 1) - sp.pts[0][1] * 1.6;
        const empujeRaf = Math.max(0, this.viento - 0.64) * 0.36;
        const inerciaX = this.inercia[0] * 0.95, inerciaY = this.inercia[1] * 0.95;
        for (let step = 1; step <= pasos; step++) {
          const t = (this.tiempo - dt + step * h) * ritmo;
          // Onda viajera de viento que cruza la melena + armónico lento + latigazo suave en la punta
          const ola1 = Math.sin(t * 1.38 - faseEsp + k * 0.32) * 0.66 + Math.sin(t * 0.60 - faseEsp * 0.7 + 1.4) * 0.34;
          const ola2 = Math.sin(t * 1.38 - faseEsp - 0.68 + k * 0.32) * 0.64 + Math.sin(t * 0.60 - faseEsp * 0.7 + 0.8) * 0.36;
          const ola3 = Math.sin(t * 1.38 - faseEsp - 1.38 + k * 0.32) * 0.60 + Math.sin(t * 2.45 - faseEsp * 1.3 + k * 1.7) * 0.22;
          const brisa = (0.48 + 0.52 * this.viento) * (1 + bajo * 0.30);
          const v1 = (empujeRaf * 0.38 + ola1) * ampUV * 0.30 * brisa;
          const v2 = (empujeRaf * 0.74 + ola2) * ampUV * 0.68 * brisa;
          const v3 = (empujeRaf * 1.02 + ola3) * ampUV * 1.00 * brisa;
          // Mezcla dirección global del viento + balanceo perpendicular natural del mechón
          const mx1 = (dirX / asp * 0.52 + perpX * 0.48), my1 = (dirY * 0.52 + perpY * 0.48);
          const obj1x = mx1 * v1 + inerciaX * 0.22;
          const obj1y = my1 * v1 + Math.abs(v1) * 0.10 + inerciaY * 0.22;
          const obj2x = n1.x * 1.02 + mx1 * (v2 - v1 * 0.62) + inerciaX * 0.52;
          const obj2y = n1.y * 1.02 + my1 * (v2 - v1 * 0.62) + Math.abs(v2) * 0.12 + inerciaY * 0.52;
          const obj3x = n2.x + (n2.x - n1.x) * 0.28 + mx1 * (v3 - v2 * 0.58) + inerciaX * 0.82;
          const obj3y = n2.y + (n2.y - n1.y) * 0.28 + my1 * (v3 - v2 * 0.58) + Math.abs(v3) * 0.14 + inerciaY * 0.82;
          // Integración resorte-amortiguador acoplado
          n1.vx += (-w1 * w1 * (n1.x - obj1x) - 2 * 0.32 * w1 * n1.vx) * h;
          n1.vy += (-w1 * w1 * (n1.y - obj1y) - 2 * 0.32 * w1 * n1.vy) * h;
          n1.x += n1.vx * h; n1.y += n1.vy * h;

          n2.vx += (-w2 * w2 * (n2.x - obj2x) - 2 * 0.28 * w2 * n2.vx) * h;
          n2.vy += (-w2 * w2 * (n2.y - obj2y) - 2 * 0.28 * w2 * n2.vy) * h;
          n2.x += n2.vx * h; n2.y += n2.vy * h;

          n3.vx += (-w3 * w3 * (n3.x - obj3x) - 2 * 0.26 * w3 * n3.vx) * h;
          n3.vy += (-w3 * w3 * (n3.y - obj3y) - 2 * 0.26 * w3 * n3.vy) * h;
          n3.x += n3.vx * h; n3.y += n3.vy * h;

          // Restricción suave de longitud de segmento (2 pasadas) para arquear sin estirarse como goma
          for (let it = 0; it < 2; it++) {
            let p0x = sp.pts[0][0], p0y = sp.pts[0][1];
            for (let j = 0; j < 3; j++) {
              const cj = nodos[j];
              const qx = sp.pts[j + 1][0] + cj.x, qy = sp.pts[j + 1][1] + cj.y;
              const dx = (qx - p0x) * asp, dy = qy - p0y;
              const dist = Math.hypot(dx, dy);
              const targetL = sp.lens[j];
              if (dist > 1e-4 && targetL > 1e-4) {
                const maxL = targetL * 1.06, minL = targetL * 0.93;
                let corr = 0;
                if (dist > maxL) corr = (maxL - dist) / dist;
                else if (dist < minL) corr = (minL - dist) / dist;
                if (corr !== 0) {
                  cj.x += (dx * corr * 0.65) / asp;
                  cj.y += dy * corr * 0.65;
                }
              }
              p0x = sp.pts[j + 1][0] + cj.x;
              p0y = sp.pts[j + 1][1] + cj.y;
            }
          }
        }
        // Tope cohesivo: mantiene las curvas S y el cepillado táctil sin separar fragmentos ni abrir huecos de inpaint
        const lim = Math.min(0.020, Math.max(0.0085, largo * 0.20));
        for (let j = 0; j < 3; j++) {
          const d = Math.hypot(nodos[j].x * asp, nodos[j].y);
          const lj = lim * ((j + 1) / 3);
          if (d > lj) { const s = lj / d; nodos[j].x *= s; nodos[j].y *= s; }
        }
        // Sincronizar ángulo equivalente para respaldo/coreografía
        e.ang = Math.atan2(n3.x * asp, Math.max(0.04, largo)) * 0.85;
        return;
      }
      // --- Respaldo clásico (accesorios, primer plano y escenas sin malla) ---
      if (speedCur > 0.08 && p.mov !== 'objeto' && p.raiz) {
        const mxP = p.punta ? (p.raiz[0] + p.punta[0]) * 0.5 : p.raiz[0];
        const myP = p.punta ? (p.raiz[1] + p.punta[1]) * 0.5 : p.raiz[1] + largo * 0.5;
        const dist = Math.hypot(curX - mxP, curY - myP);
        if (dist < 0.14) {
          const peso = (1 - dist / 0.14) * fuerza;
          const imp = Math.max(-0.45, Math.min(0.45, this.mouseVel[0] * 0.22 * peso));
          e.vel += imp * dt * 12;
        }
      }
      const w0 = p.mov === 'mechon' ? 2 * Math.PI * 0.55 / Math.sqrt(largo / 0.15)
        : 2 * Math.PI * (p.mov === 'objeto' ? 0.3 : 0.8);
      const amp = p.giro ? +p.giro : p.amp ? +p.amp : p.mov === 'mechon' ? 0.12 : (p.mov === 'objeto' ? 0.012 : 0.07);
      for (let n = 1; n <= pasos; n++) {
        const t = (this.tiempo - dt + n * h) * ritmo;
        const rafaga = Math.sin(t * 0.7 + k * 0.9) * 0.6 + Math.sin(t * 0.31 + 1.7 + k) * 0.4;
        // `amp` solo lo llevan las alas (piezas.py): además de la ráfaga, un aleteo de unos 2,5 s
        const objetivo = (p.amp ? rafaga * 0.45 + Math.sin(t * 2.2 + k * 0.8) * 0.75 : rafaga + Math.sin(t * 1.3 + k * 2.1) * 0.25) * amp * fuerza * this.viento;
        e.vel += (-w0 * w0 * (e.ang - objetivo) - 2 * 0.22 * w0 * e.vel) * h;
        e.ang += e.vel * h;
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Malla independiente de cabello + cadenas Verlet (08-12-2026)
  // ---------------------------------------------------------------------------

  /** Lee una imagen en un canvas pequeño siempre en orientación UV WebGL (fila 0 = abajo, v=0). */
  extraerPixelsUV(img, maxW, cercano = false) {
    if (!img) return null;
    const iw = img.width || img.naturalWidth || 1;
    const ih = img.height || img.naturalHeight || 1;
    const w = Math.min(maxW, iw);
    const h = Math.max(1, Math.round(w * ih / iw));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = !cercano;
    // WHY: ImageBitmap de cargarImagen ya viene con imageOrientation:'flipY' (fila 0 = abajo = v=0);
    // HTMLImageElement viene de arriba hacia abajo, así que lo invertimos al dibujar.
    const esBitmap = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;
    if (!esBitmap) {
      ctx.translate(0, h);
      ctx.scale(1, -1);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return { w, h, datos: ctx.getImageData(0, 0, w, h).data };
  }

  /** Analiza imgPelo e imgPiezasIdx una sola vez en la carga para extraer cajas y esqueletos de 4 nodos. */
  analizarMallaPelo() {
    if (!this.imgPelo) return null;
    const peloPx = this.extraerPixelsUV(this.imgPelo, 192, false);
    if (!peloPx) return null;
    let px0 = 1, py0 = 1, px1 = 0, py1 = 0, hayAlpha = false;
    const { w: pw, h: ph, datos: pd } = peloPx;
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        if (pd[(y * pw + x) * 4 + 3] > 6) {
          hayAlpha = true;
          const u = x / pw, v = y / ph;
          if (u < px0) px0 = u; if (u > px1) px1 = u;
          if (v < py0) py0 = v; if (v > py1) py1 = v;
        }
      }
    }
    if (!hayAlpha) return null;
    const pad = 0.02;
    const cajaPelo = [Math.max(0, px0 - pad), Math.max(0, py0 - pad), Math.min(1, px1 + pad), Math.min(1, py1 + pad)];
    let idxPx = null;
    const spines = [];
    const cajasPz = [];
    if (this.piezas && this.piezas.length && this.imgPiezasIdx) {
      idxPx = this.extraerPixelsUV(this.imgPiezasIdx, 256, true);
      if (idxPx) {
        const { w: iw, h: ih, datos: id } = idxPx;
        const np = this.piezas.length;
        const acc = Array.from({ length: np }, () => ({
          x0: 1, y0: 1, x1: 0, y1: 0, n: 0,
          bins: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
        }));
        for (let y = 0; y < ih; y++) {
          const v = (y + 0.5) / ih;
          for (let x = 0; x < iw; x++) {
            const off = (y * iw + x) * 4;
            const k = id[off] - 1;
            if (k < 0 || k >= np) continue;
            if (this.piezas[k].tipo !== 'mechon') continue;
            const a = acc[k];
            const u = (x + 0.5) / iw;
            const g = id[off + 1] / 255;
            if (u < a.x0) a.x0 = u; if (u > a.x1) a.x1 = u;
            if (v < a.y0) a.y0 = v; if (v > a.y1) a.y1 = v;
            a.n++;
            const bi = g < 0.25 ? 0 : (g < 0.55 ? 1 : (g < 0.80 ? 2 : 3));
            a.bins[bi][0] += u; a.bins[bi][1] += v; a.bins[bi][2]++;
          }
        }
        const asp = Math.max(0.2, this.imagen.w / this.imagen.h);
        for (let k = 0; k < np; k++) {
          const p = this.piezas[k];
          const a = acc[k];
          if (p.tipo !== 'mechon' || a.n < 4) { spines[k] = null; cajasPz[k] = null; continue; }
          const rUV = p.raiz ? [p.raiz[0], 1 - p.raiz[1]] : [(a.x0 + a.x1) * 0.5, a.y1];
          const bPt = (i) => a.bins[i][2] > 0 ? [a.bins[i][0] / a.bins[i][2], a.bins[i][1] / a.bins[i][2]] : null;
          const p0 = rUV;
          let p3 = bPt(3) || bPt(2) || bPt(1) || [rUV[0], Math.max(0, rUV[1] - (p.largo || 0.08))];
          const lerpPt = (A, B, t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
          const p1 = bPt(1) || lerpPt(p0, p3, 0.34);
          const p2 = bPt(2) || lerpPt(p0, p3, 0.68);
          const pts = [p0, p1, p2, p3];
          const lens = [
            Math.max(0.008, Math.hypot((p1[0] - p0[0]) * asp, p1[1] - p0[1])),
            Math.max(0.008, Math.hypot((p2[0] - p1[0]) * asp, p2[1] - p1[1])),
            Math.max(0.008, Math.hypot((p3[0] - p2[0]) * asp, p3[1] - p2[1])),
          ];
          spines[k] = { pts, lens, largo: p.largo || (lens[0] + lens[1] + lens[2]) };
          const padP = 0.014;
          cajasPz[k] = [Math.max(0, a.x0 - padP), Math.max(0, a.y0 - padP), Math.min(1, a.x1 + padP), Math.min(1, a.y1 + padP)];
        }
      }
    }
    return { peloPx, cajaPelo, idxPx, spines, cajasPz };
  }

  /** Construye los VAO/VBO WebGL2 de la malla elástica principal y las mallas Verlet de cada mechón. */
  construirMallasPelo() {
    const gl = this.gl;
    const d = this.datosMallaPelo;
    if (!gl || !d || !this.progPelo) return;
    if (this.rigPelo) { this.construirRigPelo(); return; }
    const asp = Math.max(0.2, this.imagen.w / this.imagen.h);
    const [x0, y0, x1, y1] = d.cajaPelo;
    const GX = 26, GY = 26;
    // Buscar solo la capa principal de pelo (id empieza por 'pelo'): capas de cuerpo como melena-larga
    // o alitas van sincronizadas por el desplazamiento corporal `d` en ambos shaders para no abrir grietas.
    const capaP = this.escena.capas.find((c) => ['ondular', 'coleta'].includes(c.tipo) && c.id.startsWith('pelo'))
      || this.escena.capas.find((c) => c.tipo === 'ondular');
    const zP = capaP ? this.zonas.get(capaP.id) : null;
    const ancla = (capaP && capaP.ancla) || (zP && zP.centro) || [(x0 + x1) * 0.5, 1 - (y0 + y1) * 0.75];
    const anclaUV = [ancla[0], 1 - ancla[1]];
    const radioP = Math.max(0.12, (zP && zP.radio) || Math.hypot((x1 - x0) * asp, y1 - y0) * 0.65);

    const leerZonaUV = (z, u, v) => {
      if (!z || !z.alpha) return 1;
      const ix = Math.max(0, Math.min(z.w - 1, Math.round(u * (z.w - 1))));
      const iy = Math.max(0, Math.min(z.h - 1, Math.round((1 - v) * (z.h - 1))));
      return z.alpha[iy * z.w + ix] / 255;
    };
    const leerPeloAlpha = (u, v) => {
      const { w, h, datos } = d.peloPx;
      const ix = Math.max(0, Math.min(w - 1, Math.round(u * (w - 1))));
      const iy = Math.max(0, Math.min(h - 1, Math.round(v * (h - 1))));
      return datos[(iy * w + ix) * 4 + 3];
    };

    // 1. Malla elástica principal (pelo_base / pelo_rgba): estrictamente acotada a zonas/pelo.png
    // para que cualquier trozo de ropa/pecho/cuello que cayera en pelo_base quede 100 % inmóvil y soldado al cuerpo.
    const nVerts = (GX + 1) * (GY + 1);
    const uvBase = new Float32Array(nVerts * 2);
    const infoBase = new Float32Array(nVerts * 4);
    const pesos = new Float32Array(nVerts);
    const activo = new Uint8Array(nVerts);
    const capasExtra = [];
    for (let gy = 0; gy <= GY; gy++) {
      const v = y0 + (y1 - y0) * (gy / GY);
      for (let gx = 0; gx <= GX; gx++) {
        const u = x0 + (x1 - x0) * (gx / GX);
        const idx = gy * (GX + 1) + gx;
        uvBase[idx * 2] = u;
        uvBase[idx * 2 + 1] = v;
        const mRaw = leerZonaUV(zP, u, v);
        // Suavizado estricto: fuera de zonas/pelo.png (mRaw < 0.06) => mZona = 0 (cero deriva en pecho/ropa)
        const mZona = Math.max(0, Math.min(1, (mRaw - 0.06) / 0.42));
        const mSuave = mZona * mZona * (3 - 2 * mZona);
        const dn = Math.hypot((u - anclaUV[0]) * asp, v - anclaUV[1]) / radioP;
        const tDist = Math.max(0, Math.min(1, (dn - 0.08) / 0.88));
        const caida = v < anclaUV[1] ? 1.0 + Math.min(0.25, (anclaUV[1] - v) * 0.5) : 0.80;
        const w = Math.min(1, Math.pow(tDist, 1.38) * caida * mSuave);
        pesos[idx] = w;
        infoBase[idx * 4] = -1;
        infoBase[idx * 4 + 1] = w;
        infoBase[idx * 4 + 2] = 0;
        infoBase[idx * 4 + 3] = 0;
      }
    }
    // Suavizado espacial (3 pasadas) del campo de pesos para eliminar saltos bruscos en máscaras
    // con huecos ("queso suizo") y evitar cualquier cizallamiento o estiramiento diagonal de triángulos.
    // Los vértices estrictamente fuera de zona (pesos == 0, ej. pecho/ropa) permanecen en 0.
    const rowP = GX + 1;
    const pTmp = new Float32Array(nVerts);
    for (let pass = 0; pass < 3; pass++) {
      for (let gy = 0; gy <= GY; gy++) {
        for (let gx = 0; gx <= GX; gx++) {
          const i = gy * rowP + gx;
          if (pesos[i] <= 0.001) { pTmp[i] = 0; continue; }
          let s = pesos[i] * 2.0, c = 2.0;
          if (gx > 0) { s += pesos[i - 1]; c += 1; }
          if (gx < GX) { s += pesos[i + 1]; c += 1; }
          if (gy > 0) { s += pesos[i - rowP]; c += 1; }
          if (gy < GY) { s += pesos[i + rowP]; c += 1; }
          pTmp[i] = s / c;
        }
      }
      pesos.set(pTmp);
    }
    for (let i = 0; i < nVerts; i++) infoBase[i * 4 + 1] = pesos[i];
    const idxBase = [];
    for (let gy = 0; gy < GY; gy++) {
      for (let gx = 0; gx < GX; gx++) {
        const i00 = gy * (GX + 1) + gx;
        const i10 = i00 + 1;
        const i01 = i00 + (GX + 1);
        const i11 = i01 + 1;
        const uc = (uvBase[i00 * 2] + uvBase[i11 * 2]) * 0.5;
        const vc = (uvBase[i00 * 2 + 1] + uvBase[i11 * 2 + 1]) * 0.5;
        if (leerPeloAlpha(uc, vc) > 2 || leerPeloAlpha(uvBase[i00 * 2], uvBase[i00 * 2 + 1]) > 4
          || leerPeloAlpha(uvBase[i10 * 2], uvBase[i10 * 2 + 1]) > 4
          || leerPeloAlpha(uvBase[i01 * 2], uvBase[i01 * 2 + 1]) > 4
          || leerPeloAlpha(uvBase[i11 * 2], uvBase[i11 * 2 + 1]) > 4) {
          idxBase.push(i00, i10, i11, i00, i11, i01);
          activo[i00] = activo[i10] = activo[i01] = activo[i11] = 1;
        }
      }
    }

    const vaoBase = gl.createVertexArray();
    gl.bindVertexArray(vaoBase);
    const vboUvB = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboUvB);
    gl.bufferData(gl.ARRAY_BUFFER, uvBase, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const vboInfB = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboInfB);
    gl.bufferData(gl.ARRAY_BUFFER, infoBase, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);

    const dispBase = new Float32Array(nVerts * 4);
    const vboDispB = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vboDispB);
    gl.bufferData(gl.ARRAY_BUFFER, dispBase, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);

    const iboB = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iboB);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idxBase), gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    // 2. Mallas individuales de mechones Verlet (todas empaquetadas en 1 solo VAO/draw call)
    let vaoStrands = null, countStrands = 0;
    if (d.idxPx && d.spines && d.spines.some(Boolean)) {
      const { w: iw, h: ih, datos: id } = d.idxPx;
      // Ordenar de más largo a más corto para que los flequillos delanteros se superpongan sobre los largos
      const orden = [];
      for (let k = 0; k < d.spines.length; k++) if (d.spines[k] && d.cajasPz[k]) orden.push(k);
      orden.sort((a, b) => (d.spines[b].largo || 0) - (d.spines[a].largo || 0));

      const uvS = [], infoS = [], idxS = [];
      const leerG = (u, v, k, sp) => {
        const ix = Math.max(0, Math.min(iw - 1, Math.round(u * (iw - 1))));
        const iy = Math.max(0, Math.min(ih - 1, Math.round(v * (ih - 1))));
        const off = (iy * iw + ix) * 4;
        if (id[off] - 1 === k) return id[off + 1] / 255;
        // En el borde de 1 celda, buscar el píxel más cercano del mechón k para no colapsar g a 0
        let mejorG = -1, mejorD = 99;
        for (let oy = -2; oy <= 2; oy++) {
          const yy = iy + oy;
          if (yy < 0 || yy >= ih) continue;
          for (let ox = -2; ox <= 2; ox++) {
            const xx = ix + ox;
            if (xx < 0 || xx >= iw) continue;
            const o2 = (yy * iw + xx) * 4;
            if (id[o2] - 1 === k) {
              const dd = ox * ox + oy * oy;
              if (dd < mejorD) { mejorD = dd; mejorG = id[o2 + 1] / 255; }
            }
          }
        }
        if (mejorG >= 0) return mejorG;
        // Proyección sobre el eje raíz->punta como respaldo suave en el margen exterior
        const r = sp.pts[0], t = sp.pts[3];
        const dx = (t[0] - r[0]) * asp, dy = t[1] - r[1];
        const len2 = Math.max(1e-5, dx * dx + dy * dy);
        return Math.max(0, Math.min(1, ((u - r[0]) * asp * dx + (v - r[1]) * dy) / len2));
      };
      const celdaTieneK = (u0, v0, u1, v1, k) => {
        const ax = Math.max(0, Math.floor(u0 * iw) - 1), bx = Math.min(iw - 1, Math.ceil(u1 * iw) + 1);
        const ay = Math.max(0, Math.floor(v0 * ih) - 1), by = Math.min(ih - 1, Math.ceil(v1 * ih) + 1);
        for (let y = ay; y <= by; y++) {
          for (let x = ax; x <= bx; x++) {
            if (id[(y * iw + x) * 4] - 1 === k) return true;
          }
        }
        return false;
      };

      for (const k of orden) {
        const [sx0, sy0, sx1, sy1] = d.cajasPz[k];
        const sp = d.spines[k];
        const SX = 8, SY = 12;
        const baseV = uvS.length / 2;
        for (let gy = 0; gy <= SY; gy++) {
          const v = sy0 + (sy1 - sy0) * (gy / SY);
          for (let gx = 0; gx <= SX; gx++) {
            const u = sx0 + (sx1 - sx0) * (gx / SX);
            const g = leerG(u, v, k, sp);
            uvS.push(u, v);
            infoS.push(k, g, 0, 1);
          }
        }
        for (let gy = 0; gy < SY; gy++) {
          const cv0 = sy0 + (sy1 - sy0) * (gy / SY), cv1 = sy0 + (sy1 - sy0) * ((gy + 1) / SY);
          for (let gx = 0; gx < SX; gx++) {
            const cu0 = sx0 + (sx1 - sx0) * (gx / SX), cu1 = sx0 + (sx1 - sx0) * ((gx + 1) / SX);
            if (!celdaTieneK(cu0, cv0, cu1, cv1, k)) continue;
            const i00 = baseV + gy * (SX + 1) + gx;
            const i10 = i00 + 1;
            const i01 = i00 + (SX + 1);
            const i11 = i01 + 1;
            idxS.push(i00, i10, i11, i00, i11, i01);
          }
        }
      }
      if (idxS.length > 0) {
        vaoStrands = gl.createVertexArray();
        gl.bindVertexArray(vaoStrands);
        const vboUvS = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vboUvS);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvS), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        const vboInfS = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vboInfS);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(infoS), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);

        gl.disableVertexAttribArray(2);
        gl.vertexAttrib4f(2, 0, 0, 0, 0);

        const iboS = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iboS);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxS.length > 65535 ? new Uint32Array(idxS) : new Uint16Array(idxS), gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        countStrands = idxS.length;
      }
    }

    this.mallaPelo = {
      lista: idxBase.length > 0,
      GX, GY, nVerts,
      caja: d.cajaPelo,
      uvBase, pesos, activo, capasExtra,
      dx: new Float32Array(nVerts),
      dy: new Float32Array(nVerts),
      vx: new Float32Array(nVerts),
      vy: new Float32Array(nVerts),
      tmpX: new Float32Array(nVerts),
      tmpY: new Float32Array(nVerts),
      dispBase,
      vaoBase, vboDispB,
      countBase: idxBase.length,
      vaoStrands,
      countStrands,
      idxTypeStrands: countStrands > 65535 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      spines: d.spines || [],
    };
    // Soltar copias temporales de píxeles de CPU
    this.datosMallaPelo = null;
  }

  /** Interpola el desplazamiento actual de la malla principal de pelo en cualquier UV (para soldar raíces de mechones). */
  muestrearMallaPelo(u, v) {
    const m = this.mallaPelo;
    if (!m || !m.lista) return [0, 0];
    const [x0, y0, x1, y1] = m.caja;
    const fx = Math.max(0, Math.min(m.GX, (u - x0) / Math.max(1e-4, x1 - x0) * m.GX));
    const fy = Math.max(0, Math.min(m.GY, (v - y0) / Math.max(1e-4, y1 - y0) * m.GY));
    const ix = Math.min(m.GX - 1, Math.floor(fx)), iy = Math.min(m.GY - 1, Math.floor(fy));
    const tx = fx - ix, ty = fy - iy;
    const row = m.GX + 1;
    const i00 = iy * row + ix, i10 = i00 + 1, i01 = i00 + row, i11 = i01 + 1;
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
    return [
      m.dx[i00] * w00 + m.dx[i10] * w10 + m.dx[i01] * w01 + m.dx[i11] * w11,
      m.dy[i00] * w00 + m.dy[i10] * w10 + m.dy[i01] * w01 + m.dy[i11] * w11,
    ];
  }

  // --- Esqueleto del pelo (rig_pelo.json, 22-12-2026): cadenas de huesos con resorte de ángulo y una malla continua. ---
  construirRigPelo() {
    const gl = this.gl, r = this.rigPelo;
    const nV = r.uv.length / 2, N = r.n, J = r.J;
    const f = (a) => Float32Array.from(a);
    const info = new Float32Array(nV * 4);
    for (let i = 0; i < nV; i++) { info[i * 4] = -1; info[i * 4 + 1] = r.flex[i]; }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = (loc, dim, datos, uso) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, datos, uso);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, dim, gl.FLOAT, false, 0, 0);
      return b;
    };
    vbo(0, 2, f(r.uv), gl.STATIC_DRAW);
    vbo(1, 4, info, gl.STATIC_DRAW);
    const dispBase = new Float32Array(nV * 4);
    const vboDispB = vbo(2, 4, dispBase, gl.DYNAMIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(r.tri), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.mallaPelo = {
      lista: true, spines: [], vaoBase: vao, vboDispB, dispBase, countBase: r.tri.length, vaoStrands: null, countStrands: 0,
      rig: { nV, N, J, C: f(r.cadenas), L: f(r.largo), brio: r.brio && f(r.brio), uv: f(r.uv), cad: Uint8Array.from(r.cad), par: f(r.par), peso: f(r.peso), flex: f(r.flex), fx: f(r.fx), fy: f(r.fy), vec: Uint16Array.from(r.vec),
        th: new Float32Array(N * J), vt: new Float32Array(N * J), ph: new Float32Array(N * J), vp: new Float32Array(N * J),
        X: new Float32Array(N * J), Y: new Float32Array(N * J), Z: new Float32Array(N * J), T: new Float32Array(N * J), d: new Float32Array(nV * 2), d2: new Float32Array(nV * 2) },
    };
    this.datosMallaPelo = null;
  }

  moverRigPelo(dt, m = this.mallaPelo) {
    const g = m.rig, { nV, N, J, C, L, uv, cad, par, peso, flex, vec, th, vt, ph, vp, X, Y, Z, T, d } = g;
    const capaP = this.escena.capas.find((c) => c.tipo === 'ondular' && c.id.startsWith('pelo')) || this.escena.capas.find((c) => c.tipo === 'ondular');
    const fuerza = capaP && capaP.visible === false ? 0 : (capaP ? (capaP.intensidad ?? 0.65) : 0.6);
    const ritmo = 0.25 + 1.75 * (capaP ? (capaP.velocidad ?? 0.5) : 0.5);
    const dir = ((capaP && capaP.direccion) || 0) * Math.PI / 180;
    const asp = this.imagen.w / this.imagen.h, t = this.tiempo * ritmo;
    // receta medida en la referencia (22-12): un solo vaivén de 3 s para todo, que baja por la pieza (la punta llega tarde)
    const PERIODO = 3, OLA = 13, GIRO = m === this.mallaPelo ? 0.038 : 0.075;
    const om = 2 * Math.PI / PERIODO * ritmo / 1.125, racha = 0.88 + 0.12 * Math.sin(this.tiempo * 0.37) + 0.2 * (this.viento - 0.5);
    const [cx, cy] = this.cubrir();
    const curX = ((this.mouseSuave[0] - 0.5) * cx + 0.5) * asp, curY = 1 - ((this.mouseSuave[1] - 0.5) * cy + 0.5);
    const vel = Math.hypot(this.mouseVel[0], this.mouseVel[1]);
    const brisa = (0.45 + 0.75 * this.viento + (this.espectro ? this.espectro.bajo * 0.3 : 0)) || 0.9;     // un dato roto no puede quedarse en los resortes
    const inX = this.inercia[0] * asp, inY = this.inercia[1];
    const pasos = Math.min(4, Math.max(1, Math.ceil(dt * 60))), h = Math.min(0.033, dt / pasos);
    for (let c = 0; c < N; c++) {
      const fase0 = c * 1.13, blando = g.brio ? g.brio[c] : Math.min(1, L[c] / 0.30);
      for (let s = 0; s < pasos; s++) {
        const c0 = c * J * 2, c1 = c0 + (J - 1) * 2, tx = C[c1] - C[c0], ty = C[c1 + 1] - C[c0 + 1];
        const cr = (tx * Math.sin(dir) - ty * Math.cos(dir)) / (Math.hypot(tx, ty) || 1), lado = cr >= 0 ? Math.max(cr, 0.6) : Math.min(cr, -0.6);
        let lar = 0;
        let ang = 0;                                       // cada hueso gira sobre el anterior: la punta llega tarde
        for (let j = 0; j < J - 1; j++) {
          const i = c * J + j, a = i * 2, q = j / (J - 2);
          const ex = C[a + 2] - C[a], ey = C[a + 3] - C[a + 1], l = Math.hypot(ex, ey) || 1e-6;
          const cs = Math.cos(ang), sn = Math.sin(ang), bx = (ex * cs - ey * sn) / l, by = (ex * sn + ey * cs) / l;
          const x = C[a], y = C[a + 1];
          lar += l;
          const fi = om * this.tiempo - lar * OLA - (C[c0] + C[c0 + 1]) * 0.5 + fase0 * 0.06;
          const w = Math.sin(fi) * racha, o = Math.sin(fi * 2 + fase0) * 0.10 * q;
          let giro = 0;
          if (vel > 0.03) {
            const dx = X[i] - curX, dy = Y[i] - curY, r2 = dx * dx + dy * dy;
            if (r2 < 0.03) giro = Math.max(-1.5, Math.min(1.5, (bx * -this.mouseVel[1] - by * this.mouseVel[0]) * 1.1)) * (1 - r2 / 0.03);
          }
          const suelta = Math.min(1, j * 0.5) * (0.35 + 0.65 * q) * blando;
          const meta = ((lado * w + o) * GIRO * brisa * fuerza * suelta + ((bx * inY - by * inX) * 26 + giro) * 0.07 * suelta) || 0;
          const k = 34 - 20 * q, am = 2 * 0.42 * Math.sqrt(k);
          vt[i] += (k * (meta - th[i]) - am * vt[i]) * h;
          th[i] += vt[i] * h;
          // profundidad: el mechón se acerca y se aleja, más despacio
          const mz = (Math.sin(t * 0.83 + fase0 * 1.7 - q * 1.9) * 0.7 + w * 0.4) * 0.10 * suelta * brisa * fuerza;
          vp[i] += (k * 0.6 * (mz - ph[i]) - am * 0.8 * vp[i]) * h;
          ph[i] += vp[i] * h;
          ang += th[i];
        }
      }
      let x = C[c * J * 2], y = C[c * J * 2 + 1], z = 0, ang = 0, fi = 0;
      for (let j = 0; j < J; j++) {
        const i = c * J + j, a = i * 2;
        X[i] = x; Y[i] = y; Z[i] = z;
        if (j < J - 1) {
          ang += th[i]; fi += ph[i];
          const ex = C[a + 2] - C[a], ey = C[a + 3] - C[a + 1], cs = Math.cos(ang) * Math.cos(fi), sn = Math.sin(ang) * Math.cos(fi);
          x += ex * cs - ey * sn; y += ex * sn + ey * cs; z += Math.hypot(ex, ey) * Math.sin(fi);
        }
        T[i] = ang;
      }
    }
    const TOPE = 0.045, out = m.dispBase;
    for (let i = 0; i < nV; i++) {
      const px = uv[i * 2] * asp, py = uv[i * 2 + 1];
      let sx = 0, sy = 0, sz = 0;
      for (let k = 0; k < 4; k++) {
        const w = peso[i * 4 + k];
        if (w < 0.001) continue;
        const p = par[i * 4 + k], j = Math.min(J - 2, p | 0), u = p - j, a = cad[i * 4 + k] * J + j, b = a + 1;
        const rx = C[a * 2] * (1 - u) + C[b * 2] * u, ry = C[a * 2 + 1] * (1 - u) + C[b * 2 + 1] * u;
        const ta = j > 0 ? T[a - 1] * 0.5 + T[a] * 0.5 : T[a] * 0.5, tb = T[a] * 0.5 + T[b] * 0.5, an = ta * (1 - u) + tb * u;
        const zz = Z[a] * (1 - u) + Z[b] * u, e = 1 + zz * 1.6, cs = Math.cos(an) * e, sn = Math.sin(an) * e, ox = px - rx, oy = py - ry;
        sx += w * (X[a] * (1 - u) + X[b] * u + ox * cs - oy * sn - px);
        sy += w * (Y[a] * (1 - u) + Y[b] * u + ox * sn + oy * cs - py);
        sz += w * zz;
      }
      const r = Math.hypot(sx, sy), e = flex[i] * (r > 1e-6 ? TOPE * Math.tanh(r / TOPE) / r : 1);
      d[i * 2] = sx * e; d[i * 2 + 1] = sy * e;
      out[i * 4 + 2] = Math.min(1.5, r * 26); out[i * 4 + 3] = sx * 30 + sz * 14;
    }
    // tres repasos con los vecinos: mechones contiguos se acompañan y ningún triángulo se dobla
    let de = d, a2 = g.d2;
    for (let n = 0; n < 3; n++) {
      for (let i = 0; i < nV; i++) {
        let sx = de[i * 2] * 4, sy = de[i * 2 + 1] * 4;
        for (let k = i * 8; k < i * 8 + 8; k++) { const v = vec[k] * 2; sx += de[v]; sy += de[v + 1]; }
        a2[i * 2] = sx / 12; a2[i * 2 + 1] = sy / 12;
      }
      [de, a2] = [a2, de];
    }
    for (let i = 0; i < nV; i++) { out[i * 4] = de[i * 2] / asp * g.fx[i]; out[i * 4 + 1] = de[i * 2 + 1] * g.fy[i]; }
  }

  // --- Fuegos artificiales (pirotecnia.json, 24-12-2026): los que ya están pintados se abren, titilan, caen y se apagan, detrás de la figura. ---
  construirFuegos() {
    const gl = this.gl, sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('fuegos', gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
      out vec2 v_uv; void main() { v_uv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0); gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0); }`));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; precision highp int; in vec2 v_uv; out vec4 o;
      uniform sampler2D u_f, u_l, u_i; uniform int u_n; uniform float u_asp, u_t, u_vivo;
      uniform vec4 u_a[24], u_b[24], u_c[24], u_d[24];   // a: centro, radio, 1 si es cohete (d.xy = su base) · b: frente, cola, brillo, escala · c: color, fogonazo · d: chispa que sube (x, y, brillo), caída
      float azar(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      vec3 trazo(vec2 p) { return (texture(u_l, p).rgb * 255.0 - 128.0) / 127.5; }      // con signo: también lo oscuro que el dibujo pone entre rayos
      int dueno(vec2 p) { return int(texelFetch(u_i, ivec2(p * vec2(textureSize(u_i, 0))), 0).r * 255.0 + 0.5) - 1; }
      float chispas(vec2 q) {      // puntos de tamaño, sitio y ritmo distintos; casi la mitad de los huecos, vacíos
        vec2 ce = floor(q), en = fract(q) - 0.2 - 0.6 * vec2(azar(ce + 3.1), azar(ce + 7.7)); float az = azar(ce);
        return az < 0.42 ? 0.0 : exp(-dot(en, en) * (12.0 + 40.0 * azar(ce + 1.7))) * pow(0.5 + 0.5 * sin(u_t * (5.0 + 9.0 * az) + az * 90.0), 2.0);
      }
      vec3 pinta(int k, vec2 src, float r) {
        vec4 b = u_b[k]; if (b.z <= 0.001) return vec3(0.0);
        float ve = smoothstep(b.x, b.x - 0.16, r) * smoothstep(b.y - 0.30, b.y, r);
        float cab = exp(-pow((r - b.x + 0.10) / 0.09, 2.0)) * step(b.x, 1.24);          // la punta que avanza, más viva
        vec2 q = src * vec2(u_asp, 1.0); float h = chispas(mat2(0.82, 0.57, -0.57, 0.82) * q * 118.0) + chispas(mat2(0.31, -0.95, 0.95, 0.31) * q * 163.0 + 40.0);
        float edad = smoothstep(0.02, 0.9, b.y);
        float tit = 1.0 + (h * 2.6 - 0.62) * (0.10 + 0.90 * edad) * smoothstep(0.2, 0.8, r) * u_vivo;     // chispitas sueltas que se encienden y se apagan
        vec3 l = trazo(src);
        // donde toca a otra explosión que ahora está apagada, el borde se difumina en vez de quedar recortado
        vec2 v = texelFetch(u_i, ivec2(src * vec2(textureSize(u_i, 0))), 0).gb; int ve2 = int(v.y * 255.0 + 0.5) - 1;
        if (ve2 >= 0) l *= mix(smoothstep(0.0, 1.0, v.x), 1.0, clamp(u_b[ve2].z, 0.0, 1.0) * smoothstep(0.7, 1.2, u_b[ve2].x) * (1.0 - smoothstep(0.7, 1.2, u_b[ve2].y)));
        return l * ve * b.z * mix(1.0, max(0.0, tit) * (1.0 + 0.9 * cab), step(0.0, l.r + l.g + l.b));
      }
      void main() {
        vec2 A = vec2(u_asp, 1.0); int yo = dueno(v_uv);
        vec3 base = texture(u_f, v_uv).rgb, luz = vec3(0.0); if (yo >= 0) base -= trazo(v_uv);
        if (yo >= 0 && u_a[yo].w > 0.5) {
          vec4 d = u_d[yo]; vec2 eje = (u_a[yo].xy - d.xy) * A;
          luz += pinta(yo, v_uv, clamp(dot((v_uv - d.xy) * A, eje) / dot(eje, eje), 0.0, 1.2));
        }
        for (int k = 0; k < u_n; k++) {
          vec4 a = u_a[k]; if (a.w > 0.5) continue;
          vec2 rel = (v_uv - a.xy) * A; float d2 = dot(rel, rel) / (a.z * a.z); if (d2 > 2.6) continue;
          vec4 b = u_b[k], c = u_c[k], d = u_d[k];
          float g = exp(-d2 * 2.2); base *= 1.0 - 0.16 * g * (1.0 - min(1.0, b.z));
          if (c.w > 0.01) luz += c.rgb * c.w * (0.55 * g + 0.9 * exp(-d2 * 90.0));
          if (d.z > 0.0) {      // la chispa que sube, con su estela
            vec2 q = (v_uv - d.xy) * A / a.z; float an = 0.010 + 0.012 * smoothstep(0.0, -0.45, q.y);
            luz += (c.rgb * 0.7 + 0.3) * d.z * (exp(-dot(q, q) / 0.0007) + 0.65 * step(q.y, 0.0) * exp(-q.x * q.x / (an * an)) * exp(q.y * 6.0));
          }
          if (b.z <= 0.001) continue;
          vec2 src = a.xy + (rel / b.w) / A + vec2(0.0, d.w * sqrt(d2));
          if (src.x < 0.0 || src.x > 1.0 || src.y < 0.0 || src.y > 1.0 || dueno(src) != k) continue;
          luz += pinta(k, src, length((src - a.xy) * A) / a.z);
        }
        o = vec4(clamp(base + luz, 0.0, 1.0), 1.0);
      }`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error('fuegos', gl.getProgramInfoLog(prog)); this.pirotecnia = null; return; }
    const w = Math.min(1920, this.imagen.w), h = Math.round(w * this.imagen.h / this.imagen.w);
    gl.activeTexture(gl.TEXTURE21); const tL = this.textura(this.imgFuegos[0]);
    gl.activeTexture(gl.TEXTURE22); const tI = this.textura(this.imgFuegos[1], 1, 1, true);
    for (const x of this.imgFuegos) x?.close?.();
    gl.activeTexture(gl.TEXTURE0); const tex = this.textura(null);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const u = {}; for (const n of ['u_f', 'u_l', 'u_i', 'u_n', 'u_asp', 'u_t', 'u_vivo', 'u_a', 'u_b', 'u_c', 'u_d']) u[n] = gl.getUniformLocation(prog, n);
    this.pasoFuegos = { prog, vao: gl.createVertexArray(), tex, fbo, w, h, tL, tI, u, a: new Float32Array(96), b: new Float32Array(96), c: new Float32Array(96), d: new Float32Array(96) };
  }

  /** Dónde va cada explosión en este instante: sube la chispa, se abre, titila, cae apagándose de dentro afuera y descansa. */
  tiemposFuegos(m) {
    const L = this.pirotecnia.fuegos, quieto = this.pirotecnia.quieto;
    L.slice(0, 24).forEach((f, k) => {
      const j = k * 4, esC = f.tipo === 'cohete', T = f.periodo || 7.5;
      const u = (((this.tiempo + (f.fase || 0) * T) % T) + T) % T, sube = esC ? 0 : 0.95, e = u - sube;
      const abre = esC ? 1.9 : 3.7, dura = T - sube - (f.pausa ?? 0.15), cae = Math.max(0.6, dura - abre);
      let fr = 2, co = 0, br = 1, es = 1, fo = 0, ca = 0, cx = 0, cy = 0, cb = 0;
      if (!quieto) {
        if (e < 0) { br = 0; const p = 1 - (e / sube) ** 2; cx = f.c[0]; cy = 1 - f.c[1] - f.r * 1.1 * (1 - p); cb = Math.min(1, u * 6) * Math.min(1, -e * 9); }
        else {
          const q = Math.max(0, e - abre) / cae;
          fr = esC ? 1.3 * Math.min(1, e / 0.75) ** 0.8 : 1.3 * (1 - Math.exp(-e * 3.4)) + 0.02 * e;
          es = esC ? 1 : 0.90 + 0.10 * (1 - Math.exp(-e * 2.6)) + 0.010 * e;
          fo = esC ? 0 : Math.exp(-e * 4.2); co = 1.45 * q; ca = esC ? 0 : 0.045 * q * q; br = q >= 1 ? 0 : 1 - q * q * 0.65;
        }
      }
      m.a.set([f.c[0], 1 - f.c[1], f.r, esC ? 1 : 0], j); m.b.set([fr, co, br, es], j);
      m.c.set([...f.color, fo * (f.fogonazo ?? 0.55)], j); m.d.set(esC ? [f.base[0], 1 - f.base[1], 0, 0] : [cx, cy, cb, ca], j);
    });
    return Math.min(24, L.length);
  }

  dibujarFuegos() {
    const gl = this.gl;
    if (!this.pasoFuegos) this.construirFuegos();
    const m = this.pasoFuegos; if (!m) return;
    const n = this.tiemposFuegos(m);
    gl.activeTexture(gl.TEXTURE21); gl.bindTexture(gl.TEXTURE_2D, m.tL); gl.activeTexture(gl.TEXTURE22); gl.bindTexture(gl.TEXTURE_2D, m.tI);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texFondo);
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo); gl.viewport(0, 0, m.w, m.h); gl.disable(gl.BLEND); gl.useProgram(m.prog);
    gl.uniform1i(m.u.u_f, 0); gl.uniform1i(m.u.u_l, 21); gl.uniform1i(m.u.u_i, 22); gl.uniform1i(m.u.u_n, n);
    gl.uniform1f(m.u.u_asp, this.imagen.w / this.imagen.h); gl.uniform1f(m.u.u_t, this.tiempo % 600); gl.uniform1f(m.u.u_vivo, this.pirotecnia.quieto ? 0 : 1);
    for (const k of 'abcd') gl.uniform4fv(m.u['u_' + k], m[k]);
    gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvasGL.width, this.canvasGL.height);
    gl.bindTexture(gl.TEXTURE_2D, m.tex); gl.useProgram(this.prog);
  }

  // --- Huesos de las telas (rig_telas.json, 22-12-2026): el cuerpo se dibuja en una malla y esa textura hace de cuerpo. ---
  construirRigTela() {
    const gl = this.gl, r = this.rigTela, f = (a) => Float32Array.from(a), nT = r.uv.length / 2, NJ = r.n * r.J;
    const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, `#version 300 es
      layout(location = 0) in vec2 a_uv; layout(location = 1) in vec4 a_disp; out vec2 v_uv;
      void main() { v_uv = a_uv; vec2 p = a_uv + a_disp.xy;
        if (a_uv.y < 0.0005) p.y = min(p.y, 0.0); if (a_uv.y > 0.9995) p.y = max(p.y, 1.0);     // el borde nunca entra: dejaría píxeles viejos
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; in vec2 v_uv; uniform sampler2D u_tex, u_med; uniform float u_t, u_hay; out vec4 o;
      // medias: r tela, g encaje, b recorrido del pie al muslo (reflejo en la mitad alta). Un brillo de seda las recorre cada 7,5 s.
      void main() { o = texture(u_tex, v_uv);
        if (u_hay < 0.5) return;
        vec3 m = texture(u_med, v_uv).rgb;
        if (m.r + m.g < 0.004) return;
        float refl = step(0.5, m.b), s = fract(m.b * 1.9999) , lum = dot(o.rgb, vec3(0.299, 0.587, 0.114));
        float p = fract((u_t - refl * 0.55) / 7.5) * 2.1 - 0.35;
        float a = (s - p) / 0.13, b = (s - p + 0.24) / 0.05, banda = exp(-a * a) + 0.4 * exp(-b * b);
        float respira = 0.5 + 0.5 * sin(u_t * 1.0472 - s * 4.0);
        float seda = m.r * (0.46 * banda + 0.05 * respira) * (0.30 + 0.70 * lum) * (1.0 - 0.10 * refl);
        float hilo = m.g * (0.30 * banda + 0.13 * pow(0.5 + 0.5 * sin(v_uv.x * 95.0 + v_uv.y * 60.0 - u_t * 2.0944), 4.0));
        o.rgb = 1.0 - (1.0 - o.rgb) * (1.0 - clamp(vec3(0.90, 0.97, 1.0) * seda + vec3(1.0, 0.95, 0.86) * hilo, 0.0, 1.0)); }`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error('telas', gl.getProgramInfoLog(prog)); this.rigTela = null; return; }
    const vao = gl.createVertexArray(), dispBase = new Float32Array(nT * 4);
    gl.bindVertexArray(vao);
    const vbo = (loc, dim, datos, uso) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, datos, uso);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, dim, gl.FLOAT, false, 0, 0); return b; };
    vbo(0, 2, f(r.uv), gl.STATIC_DRAW);
    const vboDisp = vbo(1, 4, dispBase, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(r.tri), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const w = Math.min(2560, this.imagen.w), h = Math.round(w * this.imagen.h / this.imagen.w);
    gl.activeTexture(gl.TEXTURE1);
    const tex = this.textura(null);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let texMedias = null;
    if (this.imgMedias) { gl.activeTexture(gl.TEXTURE20); texMedias = this.textura(this.imgMedias); gl.activeTexture(gl.TEXTURE1); }
    const z = () => new Float32Array(NJ);
    this.mallaTela = { prog, vao, vboDisp, dispBase, cuenta: r.tri.length, tex, fbo, w, h, u: gl.getUniformLocation(prog, 'u_tex'), uMed: gl.getUniformLocation(prog, 'u_med'), uT: gl.getUniformLocation(prog, 'u_t'), uHay: gl.getUniformLocation(prog, 'u_hay'), texMedias,
      rig: { nV: r.nActivos, N: r.n, J: r.J, C: f(r.cadenas), L: f(r.largo), uv: f(r.uv), cad: Uint8Array.from(r.cad), par: f(r.par), peso: f(r.peso), flex: f(r.flex), fx: f(r.fx), fy: f(r.fy),
        vec: Uint16Array.from(r.vec), th: z(), vt: z(), ph: z(), vp: z(), X: z(), Y: z(), Z: z(), T: z(), d: new Float32Array(nT * 2), d2: new Float32Array(nT * 2) } };
  }

  /** Flequillo: un solo desplazamiento sumado a la capa del pelo y a la del cuerpo, porque sus puntas están repartidas entre las dos. */
  moverFlequillo(dt) {
    const r = this.rigFlequillo, mt = this.mallaTela, mp = this.mallaPelo;
    if (!r || !mt || !mp || !mp.rig) return;
    if (!this.mallaFleq) {
      const f = (a) => Float32Array.from(a), z = () => new Float32Array(r.n * r.J), nV = r.nActivos;
      const nd = (r.vec.reduce((a, b) => Math.max(a, b), 0) + 1) * 2;     // los vecinos quietos también se leen
      const gx = 100, clave = (u, v) => Math.round(u * gx) + ':' + Math.round(v * 1e4), mapa = (uv, n) => { const o = new Map(); for (let i = 0; i < n; i++) o.set(clave(uv[i * 2], uv[i * 2 + 1]), i); return o; };
      const dP = mapa(mp.rig.uv, mp.rig.nV), dT = mapa(mt.rig.uv, mt.rig.nV), aP = new Int32Array(nV), aT = new Int32Array(nV);
      for (let i = 0; i < nV; i++) { const k = clave(r.uv[i * 2], r.uv[i * 2 + 1]); aP[i] = dP.get(k) ?? -1; aT[i] = dT.get(k) ?? -1; }
      this.mallaFleq = { aP, aT, dispBase: new Float32Array(nV * 4), rig: { nV, N: r.n, J: r.J, C: f(r.cadenas), L: f(r.largo), uv: f(r.uv), cad: Uint8Array.from(r.cad), par: f(r.par), peso: f(r.peso), flex: f(r.flex), fx: f(r.fx), fy: f(r.fy),
        vec: Uint16Array.from(r.vec), th: z(), vt: z(), ph: z(), vp: z(), X: z(), Y: z(), Z: z(), T: z(), d: new Float32Array(nd), d2: new Float32Array(nd) } };
    }
    const m = this.mallaFleq, D = m.dispBase;
    this.moverRigPelo(dt, m);
    for (let i = 0; i < m.rig.nV; i++) {
      const p = m.aP[i] * 4, t = m.aT[i] * 4;
      if (p >= 0) { mp.dispBase[p] += D[i * 4]; mp.dispBase[p + 1] += D[i * 4 + 1]; }
      if (t >= 0) { mt.dispBase[t] += D[i * 4]; mt.dispBase[t + 1] += D[i * 4 + 1]; }
    }
  }

  /** Pinta el cuerpo con las telas desplazadas y la deja en la unidad 1, donde el shader lee u_cuerpo. */
  dibujarTela() {
    const gl = this.gl;
    if (!this.mallaTela && this.rigTela) this.construirRigTela();
    const m = this.mallaTela;
    if (!m) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texCuerpo);
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
    gl.viewport(0, 0, m.w, m.h);
    gl.disable(gl.BLEND);
    gl.useProgram(m.prog);
    gl.uniform1i(m.u, 1);
    gl.uniform1f(m.uHay, m.texMedias ? 1 : 0);
    if (m.texMedias) { gl.uniform1i(m.uMed, 20); gl.uniform1f(m.uT, this.tiempo); }     // unidad 20: ningún otro programa la usa
    gl.bindVertexArray(m.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vboDisp);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.dispBase, 0, m.rig.nV * 4);
    gl.drawElements(gl.TRIANGLES, m.cuenta, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvasGL.width, this.canvasGL.height);
    gl.bindTexture(gl.TEXTURE_2D, m.tex);
    gl.useProgram(this.prog);
  }

  /** Física elástica por vértice de la melena principal (ola viajera multi-capa + cepillado 2D + cohesión sedosa). */
  moverMallaPelo(dt) {
    const m = this.mallaPelo;
    if (!m || !m.lista || dt <= 0) return;
    if (m.rig) { this.moverRigPelo(dt); return; }
    const capas = this.escena.capas;
    const capaP = capas.find((c) => c.tipo === 'ondular' && c.id.startsWith('pelo'))
      || capas.find((c) => c.tipo === 'ondular');
    const activa = !capaP || capaP.visible !== false;
    const fuerza = activa ? (capaP ? (capaP.intensidad ?? 0.65) : 0.6) : 0;
    const ritmo = 0.25 + 1.75 * (capaP ? (capaP.velocidad ?? 0.5) : 0.5);
    const dirRad = ((capaP && capaP.direccion) || 0) * Math.PI / 180;
    const asp = Math.max(0.2, this.imagen.w / this.imagen.h);
    const dirX = Math.cos(dirRad), dirY = Math.sin(dirRad);
    const perpX = -dirY, perpY = dirX;
    const [cx, cy] = this.cubrir();
    const curUVx = (this.mouseSuave[0] - 0.5) * cx + 0.5;
    const curUVy = 1 - ((this.mouseSuave[1] - 0.5) * cy + 0.5);
    const speedCur = Math.hypot(this.mouseVel[0], this.mouseVel[1]);
    const bajo = this.espectro ? this.espectro.bajo : 0;
    const brisa = (0.48 + 0.52 * this.viento) * (1 + bajo * 0.28);
    const empuje = Math.max(0, this.viento - 0.64) * 0.42;
    const t = this.tiempo * ritmo;
    const inX = this.inercia[0] * 1.05, inY = this.inercia[1] * 1.05;
    const h = Math.min(0.033, dt);
    const kRes = 22.0, cAmort = 4.6;
    const { GX, GY, nVerts, uvBase, pesos, activo, dx, dy, vx, vy, tmpX, tmpY, dispBase } = m;

    for (let i = 0; i < nVerts; i++) {
      if (!activo[i]) continue;
      const w = pesos[i];
      if (w < 0.002) { dx[i] = dy[i] = vx[i] = vy[i] = 0; continue; }
      const u = uvBase[i * 2], v = uvBase[i * 2 + 1];
      const fase = t * 1.48 - (u * 4.0 * (dirX || 1) - v * 2.0);
      const vaiven = empuje + Math.sin(fase) * 0.72 + Math.sin(fase * 0.53 + 1.3) * 0.28 + Math.sin(fase * 2.1 + u * 4.5) * 0.09 * w;
      const lat = Math.sin(fase * 0.76 + 0.9) * 0.28;
      const amp = 0.0145 * fuerza * brisa * w;
      const tx = ((dirX * vaiven + perpX * lat) / asp) * amp + inX * w;
      const ty = (dirY * vaiven + perpY * lat) * amp + inY * w;
      // Cepillado 2D táctil fluido con el cursor sobre la melena (cohesivo, sin rasgar islas)
      if (speedCur > 0.03) {
        const ddx = (u + dx[i] - curUVx) * asp, ddy = v + dy[i] - curUVy;
        const dist = Math.hypot(ddx, ddy);
        if (dist < 0.155) {
          const pf = Math.pow(1 - dist / 0.155, 1.25) * w * (0.45 + 0.55 * Math.max(0.35, fuerza));
          const invD = dist > 1e-4 ? 1 / dist : 0;
          vx[i] += Math.max(-0.55, Math.min(0.55, (this.mouseVel[0] * 0.13 + ddx * invD * 0.045) * pf / asp)) * h * 24;
          vy[i] += Math.max(-0.55, Math.min(0.55, (-this.mouseVel[1] * 0.13 + ddy * invD * 0.045) * pf)) * h * 24;
        }
      }
      vx[i] += (-kRes * (dx[i] - tx) - cAmort * vx[i]) * h;
      vy[i] += (-kRes * (dy[i] - ty) - cAmort * vy[i]) * h;
      dx[i] += vx[i] * h;
      dy[i] += vy[i] * h;
    }

    // 2 pasadas Jacobi de cohesión entre vecinos para garantizar suavidad sedosa sin ningún pliegue ni estiramiento
    const row = GX + 1;
    for (let pass = 0; pass < 2; pass++) {
      for (let gy = 0; gy <= GY; gy++) {
        for (let gx = 0; gx <= GX; gx++) {
          const i = gy * row + gx;
          if (!activo[i] || pesos[i] < 0.002) { tmpX[i] = 0; tmpY[i] = 0; continue; }
          let sx = dx[i] * 2.0, sy = dy[i] * 2.0, sw = 2.0;
          if (gx > 0 && activo[i - 1]) { sx += dx[i - 1]; sy += dy[i - 1]; sw += 1; }
          if (gx < GX && activo[i + 1]) { sx += dx[i + 1]; sy += dy[i + 1]; sw += 1; }
          if (gy > 0 && activo[i - row]) { sx += dx[i - row]; sy += dy[i - row]; sw += 1; }
          if (gy < GY && activo[i + row]) { sx += dx[i + row]; sy += dy[i + row]; sw += 1; }
          const nx = sx / sw, ny = sy / sw;
          const lim = 0.024 * pesos[i];
          const mag = Math.hypot(nx * asp, ny);
          const esc = mag > lim ? lim / mag : 1;
          tmpX[i] = nx * esc;
          tmpY[i] = ny * esc;
        }
      }
      dx.set(tmpX);
      dy.set(tmpY);
    }
    for (let i = 0; i < nVerts; i++) {
      const o = i * 4;
      dispBase[o] = dx[i];
      dispBase[o + 1] = dy[i];
      dispBase[o + 2] = Math.min(1.5, Math.hypot(dx[i] * asp, dy[i]) * 30 + Math.hypot(vx[i] * asp, vy[i]) * 3.5);
      dispBase[o + 3] = dx[i] * asp * 36;
    }
  }

  /** Física de los mechones: cada uno es un resorte amortiguado que sigue un viento con ráfagas, con
   * su propio desfase; los largos oscilan más despacio (como un péndulo) y los cortos más rápido.
   * WHY resorte y no un seno: el mechón llega tarde al viento, se pasa un poco y vuelve; eso es lo
   * que lo hace parecer pelo con peso y no una onda (el usuario, 2026-09-24: "cosas independientes
   * que sean detectables y animables de buena forma"). */
  moverMechones(dt) {
    const capa = this.escena.capas.find((c) => c.tipo === 'mechones' && c.visible !== false);
    if (!capa || !this.mechones || !this.mechones.length || dt <= 0) return;
    const pasos = Math.ceil(dt * 60);                   // subpasos de 1/60 s: estable a cualquier fps
    const h = dt / pasos;
    const ritmo = 0.25 + 1.75 * (capa.velocidad ?? 0.5);
    const [cx, cy] = this.cubrir();
    const curX = (this.mouseSuave[0] - 0.5) * cx + 0.5;
    const curY = (this.mouseSuave[1] - 0.5) * cy + 0.5;
    const speedCur = Math.hypot(this.mouseVel[0], this.mouseVel[1]);
    if (speedCur > 0.08) {
      const fuerza = capa.intensidad ?? 0.5;
      (capa.mechones || []).forEach((m, k) => {
        const e = this.mechones[k];
        if (!e || !m.raiz) return;
        const mxM = m.punta ? (m.raiz[0] + m.punta[0]) * 0.5 : m.raiz[0];
        const myM = m.punta ? (m.raiz[1] + m.punta[1]) * 0.5 : m.raiz[1];
        const dist = Math.hypot(curX - mxM, curY - myM);
        if (dist < 0.14) {
          const peso = (1 - dist / 0.14) * fuerza;
          e.vel += Math.max(-0.45, Math.min(0.45, this.mouseVel[0] * 0.22 * peso)) * dt * 12;
        }
      });
    }
    for (let n = 1; n <= pasos; n++) {
      const t = (this.tiempo - dt + n * h) * ritmo;
      const rafaga = Math.sin(t * 0.7) * 0.6 + Math.sin(t * 0.31 + 1.7) * 0.4;
      (capa.mechones || []).forEach((m, k) => {
        const e = this.mechones[k];
        if (!e) return;
        const w0 = 2 * Math.PI * 0.55 / Math.sqrt(Math.max(0.03, m.largo || 0.15) / 0.15);
        const objetivo = (rafaga + Math.sin(t * 1.3 + k * 2.1) * 0.25) * 0.12 * (capa.intensidad ?? 0.5) * this.viento;
        e.vel += (-w0 * w0 * (e.ang - objetivo) - 2 * 0.22 * w0 * e.vel) * h;
        e.ang += e.vel * h;
      });
    }
  }

  /** Lee la zona pintada (se usa su canal alfa) y precalcula centro y puntos de nacimiento. */
  async leerZona(id, url, imgPrecargada = undefined, tipo = null, enShader = true) {
    const img = imgPrecargada !== undefined ? imgPrecargada : (url ? await this.cargarImagen(this.url(url)) : null);
    const w = ANCHO_ZONA;
    const h = Math.max(1, Math.round(ANCHO_ZONA * this.imagen.h / this.imagen.w));
    const nPx = w * h;
    const alpha = new Uint8Array(nPx);
    const capaRef = tipo ? null : this.escena.capas.find((c) => c.id === id);
    const tipoEf = tipo || (capaRef && capaRef.tipo) || '';
    const esParticula = !tipoEf || TIPOS_PARTICULA.includes(tipoEf);
    const puntos = [];
    let sx = 0, sy = 0, total = 0;
    let mx0 = w, my0 = h, mx1 = -1, my1 = -1;
    if (img) {
      if (!this._zonaCanvas || this._zonaCanvas.width !== w || this._zonaCanvas.height !== h) {
        this._zonaCanvas = document.createElement('canvas');
        this._zonaCanvas.width = w;
        this._zonaCanvas.height = h;
        this._zonaCtx = this._zonaCanvas.getContext('2d', { willReadFrequently: true });
      }
      const ctx = this._zonaCtx;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const datos = ctx.getImageData(0, 0, w, h).data;
      const invW = 1 / w, invH = 1 / h;
      let vistos = 0;
      for (let y = 0; y < h; y++) {
        const fila = y * w;
        for (let x = 0; x < w; x++) {
          const p = fila + x;
          const a = datos[(p << 2) + 3];
          alpha[p] = a;
          if (a < 128) continue;
          sx += x * a; sy += y * a; total += a;
          if (x < mx0) mx0 = x;
          if (x > mx1) mx1 = x;
          if (y < my0) my0 = y;
          if (y > my1) my1 = y;
          // Muestreo por depósito SOLO en capas de partículas (las capas de shader nunca leen `puntos`)
          if (esParticula && ((x | y) & 1) === 0) {
            vistos++;
            if (puntos.length < PUNTOS_POR_ZONA * 2) puntos.push(x * invW, y * invH);
            else {
              const j = (Math.random() * vistos) | 0;
              if (j < PUNTOS_POR_ZONA) { puntos[j * 2] = x * invW; puntos[j * 2 + 1] = y * invH; }
            }
          }
        }
      }
      // Si la zona de partículas era muy fina y el paso 2x2 dejó pocos puntos, muestrear todos
      if (esParticula && total > 0 && puntos.length < 64) {
        puntos.length = 0;
        vistos = 0;
        for (let p = 0; p < nPx; p++) {
          if (alpha[p] < 128) continue;
          const x = (p % w) * invW, y = ((p / w) | 0) * invH;
          vistos++;
          if (puntos.length < PUNTOS_POR_ZONA * 2) puntos.push(x, y);
          else {
            const j = (Math.random() * vistos) | 0;
            if (j < PUNTOS_POR_ZONA) { puntos[j * 2] = x; puntos[j * 2 + 1] = y; }
          }
        }
      }
    }
    const cxNorm = total ? (sx / total) / w : 0.5;
    const cyNorm = total ? (sy / total) / h : 0.5;
    // WHY: el centro y el radio se miden sobre la misma ancla (mancha mayor); el shader
    // normaliza la distancia por el radio para que cualquier melena respire igual.
    const centro = (total && !esParticula) ? this.anclaDeZona(alpha, w, h, cxNorm, cyNorm) : [cxNorm, cyNorm];
    let alphaFinal = alpha;
    if (total && enShader) {
      if (!this._blurTmp || this._blurTmp.length !== nPx) this._blurTmp = new Uint8Array(nPx);
      alphaFinal = suavizar(alpha, w, h, RADIO_SUAVIZAR, this._blurTmp);
    }
    this.zonas.set(id, {
      // WHY: un borde duro hace que respiración, mirada y viento rasguen la imagen en el límite de la zona.
      url, alpha: alphaFinal, w, h,
      puntos: new Float32Array(puntos),
      centro,
      radio: (total && !esParticula) ? this.radioDeZona(alpha, w, h, centro) : 0.3,
      // WHY: lo que cae (nieve, lluvia, pétalos) renace al salir por abajo de este marco.
      marco: mx1 >= 0 ? [mx0 / w, my0 / h, mx1 / w, my1 / h] : [0, 0, 1, 1],
    });
    this.particulas.set(id, []);
  }

  /** Centroide de la mancha conexa mayor; si no hay, el centroide global.
   * Submuestreado a 1/4 (~128×72) con pila tipada Int32Array: idéntico en [0..1] y ~60× más rápido. */
  anclaDeZona(alpha, w, h, cx, cy) {
    const paso = w >= 256 ? 4 : 1;
    const sw = Math.max(1, (w / paso) | 0);
    const sh = Math.max(1, (h / paso) | 0);
    const nGrid = sw * sh;
    if (!this._bfsVisto || this._bfsVisto.length < nGrid) {
      this._bfsVisto = new Uint8Array(nGrid);
      this._bfsPila = new Int32Array(nGrid);
    }
    const visto = this._bfsVisto;
    const pila = this._bfsPila;
    visto.fill(0, 0, nGrid);
    const esOn = (sx, sy) => alpha[(sy * paso) * w + (sx * paso)] >= 128;
    let mejorN = 0, mejorSx = 0, mejorSy = 0;
    for (let gy = 0; gy < sh; gy++) {
      for (let gx = 0; gx < sw; gx++) {
        const idx = gy * sw + gx;
        if (visto[idx] || !esOn(gx, gy)) continue;
        let top = 0, n = 0, bx = 0, by = 0;
        visto[idx] = 1;
        pila[top++] = idx;
        while (top > 0) {
          const q = pila[--top];
          const qx = q % sw, qy = (q / sw) | 0;
          n++; bx += qx; by += qy;
          if (qx > 0 && !visto[q - 1] && esOn(qx - 1, qy)) { visto[q - 1] = 1; pila[top++] = q - 1; }
          if (qx + 1 < sw && !visto[q + 1] && esOn(qx + 1, qy)) { visto[q + 1] = 1; pila[top++] = q + 1; }
          if (qy > 0 && !visto[q - sw] && esOn(qx, qy - 1)) { visto[q - sw] = 1; pila[top++] = q - sw; }
          if (qy + 1 < sh && !visto[q + sw] && esOn(qx, qy + 1)) { visto[q + sw] = 1; pila[top++] = q + sw; }
        }
        if (n > mejorN) { mejorN = n; mejorSx = bx; mejorSy = by; }
      }
    }
    return mejorN ? [(mejorSx / mejorN + 0.5) / sw, (mejorSy / mejorN + 0.5) / sh] : [cx, cy];
  }

  /** Distancia máxima (con aspecto) desde el centro a la zona; el shader la usa de regla. */
  radioDeZona(alpha, w, h, centro) {
    const asp = Math.max(0.2, this.imagen.w / this.imagen.h);
    const invW = 1 / w, invH = 1 / h;
    const cx = centro[0], cy = centro[1];
    let maxD2 = 0;
    for (let y = 0; y < h; y += 2) {
      const fila = y * w;
      const dy = y * invH - cy;
      const dy2 = dy * dy;
      for (let x = 0; x < w; x += 2) {
        if (alpha[fila + x] < 128) continue;
        const dx = (x * invW - cx) * asp;
        const d2 = dx * dx + dy2;
        if (d2 > maxD2) maxD2 = d2;
      }
    }
    return Math.max(0.05, Math.sqrt(maxD2));
  }

  /** Caja [x0, y0, x1, y1] normalizada de la zona pintada. */
  marcoDeZona(alpha, w, h) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (alpha[y * w + x] < 128) continue;
      const nx = x / w, ny = y / h;
      if (nx < x0) x0 = nx; if (nx > x1) x1 = nx;
      if (ny < y0) y0 = ny; if (ny > y1) y1 = ny;
    }
    return [x0, y0, x1, y1];
  }

  /** Empaqueta las zonas en texturas RGBA de 4 capas cada una (un canal por capa). */
  subirZonas() {
    if (!this.gl) return;
    const w = ANCHO_ZONA;
    const h = Math.max(1, Math.round(ANCHO_ZONA * this.imagen.h / this.imagen.w));
    const datos = ZONAS.map(() => new Uint8Array(w * h * 4));
    this.escena.capas.slice(0, MAX_CAPAS).forEach((capa, i) => {
      const z = this.zonas.get(capa.id);
      if (!z || z.w !== w || z.h !== h) return;
      const destino = datos[i >> 2];
      const canal = i % 4;
      for (let p = 0; p < w * h; p++) destino[p * 4 + canal] = z.alpha[p];
    });
    const gl = this.gl;
    (this.texZonas || []).forEach((t) => gl.deleteTexture(t));
    this.texZonas = datos.map((d) => this.textura(d, w, h));
  }

  /** Construye los #define y el bloque desenrollado de capas activas para esta escena.
   * Elimina el bucle dinamico de 20 capas + switch de 17 ramas + postproceso muerto en ANGLE/D3D11. */
  construirEspecializacionShader() {
    const capas = this.escena.capas || [];
    const nCapas = Math.min(capas.length, MAX_CAPAS);
    const ahorro = this.modoActivo === 'ahorro';
    const v = this.visual || VISUAL;
    const bancos = [0, 0, 0, 0, 0];
    const canales = ['x', 'y', 'z', 'w'];
    const nombresBanco = ['zA', 'zB', 'zC', 'zD', 'zE'];
    const lineas = [];
    const activos = [];
    let hayCoreo = false, haySec = false, hayRotar = false;
    let hayAgua = false, hayLatir = false, hayKira = false, hayRayos = false, hayAura = false, hayEspectro = false;
    const hayResalte = Boolean(FPS_VISTA_PREVIA || this.resaltada);

    for (let i = 0; i < nCapas; i++) {
      const c = capas[i];
      if (!c) continue;
      if (c.tipo === 'coreografia') hayCoreo = true;
      if (c.tipo === 'secuencia') haySec = true;
      const inactiva = c.visible === false
        || (ahorro && AHORRO.sinEfectos.includes(c.tipo))
        || (this.piezas && (c.tipo === 'mechones' || this.piezas.some((p) => p.id === c.id)));
      const tp = inactiva ? 0 : (TIPO_SHADER[c.tipo] || 0);
      if (tp === 16 && this.urlRot) hayRotar = true;
      if (hayResalte) {
        bancos[i >> 2] = 1;
        const mExpr = `${nombresBanco[i >> 2]}.${canales[i & 3]}`;
        lineas.push(`  if (${i} == u_resaltada) resalte = ${mExpr};`);
      }
      if (!tp || tp === 16) continue;
      bancos[i >> 2] = 1;
      const mExpr = `${nombresBanco[i >> 2]}.${canales[i & 3]}`;
      activos.push(`${i}:${tp}`);
      if (tp === 1) lineas.push(`  if (${mExpr} > 0.004) capaOndular(${i}, ${mExpr}, uv, d, dP);`);
      else if (tp === 2) lineas.push(`  if (${mExpr} > 0.004) capaRespirar(${i}, ${mExpr}, uv, d);`);
      else if (tp === 3) lineas.push(`  if (${mExpr} > 0.004) capaMirada(${i}, ${mExpr}, dB);`);
      else if (tp === 4) { hayAgua = true; lineas.push(`  if (${mExpr} > 0.004) capaAgua(${i}, ${mExpr}, uv, d, dF, aguaBrillo);`); }
      else if (tp === 5) lineas.push(`  if (${mExpr} > 0.004) capaParpadeo(${i}, ${mExpr}, uv, d, dB);`);
      else if (tp === 6) lineas.push(`  if (${mExpr} > 0.004) capaTela(${i}, ${mExpr}, uv, dB);`);
      else if (tp === 7) lineas.push(`  if (${mExpr} > 0.004) capaColeta(${i}, ${mExpr}, uv, d, dP);`);
      else if (tp === 8) { hayKira = true; lineas.push(`  if (${mExpr} > 0.004) capaKira(${i}, ${mExpr}, uv, kira);`); }
      else if (tp === 9) { hayRayos = true; lineas.push(`  if (${mExpr} > 0.004) capaRayos(${i}, ${mExpr}, uv, rayos);`); }
      else if (tp === 10) { hayAura = true; lineas.push(`  if (${mExpr} > 0.004) capaAura(${i}, ${mExpr}, uv, aura);`); }
      else if (tp === 11) lineas.push(`  if (${mExpr} > 0.004) capaMechones(${i}, ${mExpr}, uv, dP);`);
      else if (tp === 12) { hayEspectro = true; lineas.push(`  if (${mExpr} > 0.004) capaEspectro(${i}, ${mExpr}, uv, espectro, latido, contornoAudio, latidoCentro);`); }
      else if (tp === 13) lineas.push(`  if (${mExpr} > 0.004) capaMecer(${i}, ${mExpr}, uv, d, dF);`);
      else if (tp === 14) lineas.push(`  if (${mExpr} > 0.004) capaGiro(${i}, ${mExpr}, d);`);
      else if (tp === 15) { hayCoreo = true; lineas.push(`  if (${mExpr} > 0.004) sonrojo = ${mExpr};`); }
      else if (tp === 17) { hayLatir = true; lineas.push(`  if (${mExpr} > 0.004) { if (u_param[${i}].z > 4.0) capaFuego(${i}, ${mExpr}, uv, d, dF, fuego); else capaLatir(${i}, ${mExpr}, uv, pantalla); }`); }
    }

    const flags = {
      HAY_COREO: hayCoreo ? 1 : 0,
      HAY_SEC: haySec ? 1 : 0,
      HAY_ROTAR: hayRotar ? 1 : 0,
      HAY_PIEZAS: (this.piezas && this.piezas.length) ? 1 : 0,
      HAY_PELO_MALLA: (this.mallaPelo && this.mallaPelo.lista) ? 1 : 0,
      HAY_PELO: this.imgPelo ? 1 : 0,
      HAY_RIM: ((!ahorro && (+v.rimLight || 0) > 0.01) || hayEspectro || hayAura) ? 1 : 0,
      HAY_VIS_BOKEH: (!ahorro && (+v.desenfoqueFondo || 0) > 0.01) ? 1 : 0,
      HAY_VIS_CAS: (!ahorro && (+v.nitidez || 0) > 0.01) ? 1 : 0,
      HAY_VIS_BLOOM: (!ahorro && (+v.bloom || 0) > 0.01) ? 1 : 0,
      HAY_VIS_COLOR: ((+v.contraste || 0) > 0.005 || Math.abs(+v.calidez || 0) > 0.005 || (+v.vineta || 0) > 0.005 || (+v.grano || 0) > 0.005) ? 1 : 0,
      HAY_RESALTE: hayResalte ? 1 : 0,
      HAY_AGUA: hayAgua ? 1 : 0,
      HAY_LATIR: hayLatir ? 1 : 0,
      HAY_KIRA: hayKira ? 1 : 0,
      HAY_RAYOS: hayRayos ? 1 : 0,
      HAY_AURA: hayAura ? 1 : 0,
      HAY_ESPECTRO: hayEspectro ? 1 : 0,
      HAY_BANCO_A: bancos[0],
      HAY_BANCO_B: bancos[1],
      HAY_BANCO_C: bancos[2],
      HAY_BANCO_D: bancos[3],
      HAY_BANCO_E: bancos[4],
    };
    const firma = activos.join(',') + '|' + Object.values(flags).join('');
    return { flags, lineas, firma };
  }

  recompilarPrincipal(esp = null) {
    const gl = this.gl;
    if (!gl || !this._shaderFuente) return;
    const e = esp || this.construirEspecializacionShader();
    const defs = Object.entries(e.flags).map(([k, val]) => `#define ${k} ${val}`).join('\n')
      + '\n#define CAPAS_DESENROLLADAS 1\n';
    let fsSrc = this._shaderFuente.replace(/^#version\s+300\s+es\s*/m, `#version 300 es\n${defs}`);
    if (fsSrc.includes('/*__CAPAS__*/')) {
      fsSrc = fsSrc.replace('/*__CAPAS__*/', e.lineas.join('\n'));
    } else {
      fsSrc = fsSrc.replace('#define CAPAS_DESENROLLADAS 1\n', '');
    }
    const sombreador = (tipo, src) => {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const vs = `#version 300 es
      layout(location = 0) in vec2 a_pos; out vec2 v_uv;
      void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;
    const prog = gl.createProgram();
    const sV = sombreador(gl.VERTEX_SHADER, vs);
    const sF = sombreador(gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(prog, sV);
    gl.attachShader(prog, sF);
    gl.linkProgram(prog);
    gl.deleteShader(sV);
    gl.deleteShader(sF);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Programa: ' + gl.getProgramInfoLog(prog));
    if (this.prog) gl.deleteProgram(this.prog);
    gl.useProgram(prog);
    this.prog = prog;
    this._shaderFirma = e.firma;

    if (!this.vaoQuad) {
      this.vaoQuad = gl.createVertexArray();
      gl.bindVertexArray(this.vaoQuad);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    this.u = {};
    for (const n of ['u_fondo', 'u_cuerpo', ...ZONAS, 'u_mechones', 'u_mRaiz', 'u_mAng', 'u_bandas', 'u_bajo', 'u_extra', 'u_pelo', 'u_hayPelo', 'u_peloMalla', 'u_hayPeloMalla', 'u_enPelo', 'u_piezas', 'u_piezasIdx', 'u_npiezas', 'u_pzRaiz', 'u_pzAng',
      'u_pzDesp', 'u_pzTipo', 'u_aspecto', 'u_viento', 'u_inercia', 'u_paralaje', 'u_cubrir', 'u_tiempo', 'u_mouse',
      'u_ncapas', 'u_tipo', 'u_param', 'u_centro', 'u_radio', 'u_resaltada', 'u_ojoA', 'u_ojoB', 'u_mirada',
      'u_coreo', 'u_coreoPiv', 'u_coreoCaja', 'u_coreoMov', 'u_coreoLag', 'u_camara', 'u_coreoOjos',
      'u_secuencia', 'u_secActiva', 'u_secCaja', 'u_secRect', 'u_gesto', 'u_coreoGesto',
      'u_rot', 'u_hayRot', 'u_rotC', 'u_rotA', 'u_rotAi', 'u_rotP', 'u_rotR', 'u_rotCapa', 'u_rotS', 'u_rotDel', 'u_tam',
      'u_visA', 'u_visB', 'u_invTam']) {
      this.u[n] = gl.getUniformLocation(prog, n);
    }
    this._glSucio = true;
  }

  compilar(fuente) {
    this._shaderFuente = fuente;
    // Compilar y construir la malla de pelo ANTES de especializar el shader principal para conocer HAY_PELO_MALLA.
    this.compilarMallaPelo();
    this.construirMallasPelo();
    this.recompilarPrincipal();
  }

  /** Programa WebGL2 dedicado para la malla elástica de cabello + mechones con cadenas Verlet de 4 nodos. */
  compilarMallaPelo() {
    const gl = this.gl;
    if (!gl) return;
    const sombreador = (tipo, src) => {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('ShaderPelo: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const vs = `#version 300 es
      precision highp float;
      layout(location = 0) in vec2 a_uv;
      layout(location = 1) in vec4 a_info; // x=k (-1 base), y=g/w, z=extra, w=kind (0 base, 1 mechon)
      layout(location = 2) in vec4 a_disp; // xy=desp malla base, z=bend, w=tilt

      uniform sampler2D u_zonasA;
      uniform sampler2D u_zonasB;
      uniform sampler2D u_zonasC;
      uniform sampler2D u_zonasD;
      uniform sampler2D u_zonasE;
      uniform int u_ncapas;
      uniform int u_tipo[20];
      uniform vec4 u_param[20];
      uniform vec2 u_centro[20];
      uniform float u_radio[20];
      uniform float u_enPelo[20];
      uniform float u_extra[20];
      uniform vec4 u_ojoA[20];
      uniform vec4 u_ojoB[20];
      uniform float u_aspecto;
      uniform float u_viento;
      uniform vec2 u_inercia;
      uniform float u_paralaje;
      uniform vec2 u_cubrir;
      uniform float u_tiempo;
      uniform vec2 u_mouse;
      uniform vec3 u_camara;
      uniform vec4 u_coreo;
      uniform float u_coreoOjos;
      uniform vec3 u_latido;   // xy=centro, z=fuerza
      uniform vec2 u_cad0[32]; // raíz soldada a la malla base
      uniform vec2 u_cad1[32]; // nodo 1 Verlet
      uniform vec2 u_cad2[32]; // nodo 2 Verlet
      uniform vec2 u_cad3[32]; // nodo 3 (punta) Verlet

      out vec2 v_uv;
      out float v_kind;
      out float v_k;
      out float v_g;
      out float v_bend;
      out float v_tilt;

      float canal(vec4 v, int c) {
        if (c == 0) return v.x;
        if (c == 1) return v.y;
        if (c == 2) return v.z;
        return v.w;
      }

      float parpado(vec4 caja, vec2 uv, float p) {
        float ancho = caja.z - caja.x;
        if (ancho <= 0.0 || p <= 0.0) return 0.0;
        float alto = caja.w - caja.y;
        float banda = alto * 0.3;
        float piel = alto * 0.5;
        float u = (uv.x - (caja.x + caja.z) * 0.5) / (ancho * 0.5);
        float lados = 1.0 - smoothstep(0.85, 1.25, abs(u));
        float s = p * (alto - banda) * 1.05 * (1.0 - 0.3 * u * u) * lados;
        if (s <= 0.0) return 0.0;
        float techo = caja.w + piel;
        if (uv.y > techo || uv.y < caja.w - banda - s) return 0.0;
        if (uv.y < caja.w - s) return s;
        return techo - (techo - uv.y) * piel / (piel + s) - uv.y;
      }

      // Cara inclinada (Columbina con pétalos, 23-12-2026: 35 grados): el párpado recto arrastraba el flequillo. Baja en los ejes del ojo.
      vec2 parpadoInclinado(vec4 caja, vec2 uv, float p, vec2 cs, vec2 asp) {
        vec2 t = (caja.zw - caja.xy) * asp;
        float doble = cs.x * cs.x - cs.y * cs.y, suma = dot(t, t), dif = abs(doble) < 0.2 ? 0.0 : (t.x * t.x - t.y * t.y) / doble;
        float a = sqrt(max(0.5 * (suma + dif), 0.0)), b = sqrt(max(0.5 * (suma - dif), 0.3025 * a * a));
        vec2 r = (uv - 0.5 * (caja.xy + caja.zw)) * asp;
        float s = parpado(vec4(-a, -b, a, b) * 0.5, vec2(dot(r, cs), dot(r, vec2(-cs.y, cs.x))), p);
        return vec2(-cs.y, cs.x) * s / asp;
      }

      vec2 parpados(vec4 a, vec4 b, vec2 uv, vec2 ya, float p) {
        vec2 asp = vec2(max(0.2, u_aspecto), 1.0);
        vec2 eje = (a.xy + a.zw - b.xy - b.zw) * asp;
        if (eje.x < 0.0) eje = -eje;
        float giro = b.z > b.x && dot(eje, eje) > 0.0 ? atan(eje.y, eje.x) : 0.0;
        if (abs(giro) < 0.3) return vec2(0.0, parpado(a, uv, p) + parpado(b, uv, p));
        vec2 cs = vec2(cos(giro * 0.7), sin(giro * 0.7));   // la línea de los ojos exagera la inclinación de cada uno
        uv += ya;   // respirar y girar ya han movido el ojo: en una cara pequeña, su caja quieta se comía las pestañas
        return parpadoInclinado(a, uv, p, cs, asp) + parpadoInclinado(b, uv, p, cs, asp);
      }

      void main() {
        vec2 uv = a_uv;
        vec2 d = vec2(0.0);
        vec4 zA = u_ncapas > 0 ? texture(u_zonasA, uv) : vec4(0.0);
        vec4 zB = u_ncapas > 4 ? texture(u_zonasB, uv) : vec4(0.0);
        vec4 zC = u_ncapas > 8 ? texture(u_zonasC, uv) : vec4(0.0);
        vec4 zD = u_ncapas > 12 ? texture(u_zonasD, uv) : vec4(0.0);
        vec4 zE = u_ncapas > 16 ? texture(u_zonasE, uv) : vec4(0.0);
        for (int i = 0; i < 20; i++) {
          if (i >= u_ncapas) break;
          int tp = u_tipo[i];
          bool esCuerpo = tp == 2 || tp == 14 || tp == 5 || ((tp == 1 || tp == 7) && u_enPelo[i] < 0.5);
          if (!esCuerpo) continue;
          float m = i < 4 ? canal(zA, i) : (i < 8 ? canal(zB, i - 4) : (i < 12 ? canal(zC, i - 8) : (i < 16 ? canal(zD, i - 12) : canal(zE, i - 16))));
          if (m < 0.004) continue;
          float fuerza = u_param[i].x;
          float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
          if (tp == 1) {
            float asp = max(0.2, u_param[i].w);
            vec2 rel = (uv - u_centro[i]) * vec2(asp, 1.0);
            float dn = length(rel) / max(0.05, u_radio[i]);
            float punta = smoothstep(0.0, 1.0, dn);
            punta *= punta;
            float desfase = 0.5 * sin(atan(rel.y, rel.x) * 3.0);
            float rafaga = u_viento;
            float fase = t * 1.8 - dn * 1.6 + desfase;
            float empujeViento = max(0.0, rafaga - 0.68) * 0.52;
            float vaiven = empujeViento + sin(fase) * 0.78 + sin(fase * 0.53 + 1.3) * 0.30 + sin(fase * 2.15 + desfase * 2.0) * 0.11 * punta;
            vec2 dir = vec2(cos(u_param[i].z), sin(u_param[i].z));
            d += (dir * vaiven + vec2(-dir.y, dir.x) * sin(fase * 0.72 + 0.9) * 0.26) * (0.45 + 0.55 * rafaga) * punta * 0.0145 * fuerza * m;
            d += u_inercia * punta * m;
          } else if (tp == 7) {
            vec2 relC = uv - u_centro[i];
            float aspC = max(0.2, u_param[i].w);
            vec2 relA = relC * vec2(aspC, 1.0);
            float dnC = clamp(length(relA) / max(0.05, u_radio[i]), 0.0, 1.5);
            float flex = 0.25 + 0.75 * smoothstep(0.0, 0.58, dnC);
            float brisaC = 0.55 + 0.50 * u_viento;
            float empujeC = (u_viento - 0.85) * 0.24;
            float balanceo = (empujeC + sin(t * 0.9) * 0.68 + sin(t * 1.7 + 1.3) * 0.30) * 0.085 * brisaC * fuerza * flex;
            float cs = cos(balanceo), sn = sin(balanceo);
            d += (vec2(relA.x * cs - relA.y * sn, relA.x * sn + relA.y * cs) / vec2(aspC, 1.0) - relC) * m;
            d += u_inercia * min(1.0, dnC * dnC) * m;
          } else if (tp == 2) {
            float aire = u_extra[i];
            d.y -= aire * 0.0052 * fuerza * m;
            d.x -= (uv.x - u_centro[i].x) * aire * 0.02 * fuerza * 4.0 * m * (1.0 - m);
            d.x += (uv.y - u_centro[i].y) * (aire - 0.5) * 0.0032 * fuerza * m;
          } else if (tp == 14) {
            vec2 haciaG = (u_mouse - u_centro[i]) * vec2(max(0.2, u_param[i].w), 1.0);
            haciaG /= max(1.0, length(haciaG) * 2.0);
            d -= haciaG / vec2(max(0.2, u_param[i].w), 1.0) * m * cos(u_param[i].z) * 0.02 * fuerza;
            d -= vec2(u_coreo.w * 0.05, 0.0) * m * cos(u_param[i].z);
          } else if (tp == 5) {
            float parpAuto = u_extra[i];
            if (parpAuto < 0.0) {
              float ciclo = fract(t * 0.0625 + float(i) * 0.13);
              parpAuto = smoothstep(0.0, 0.02, ciclo) * (1.0 - smoothstep(0.02, 0.06, ciclo));
            }
            float parp = parpAuto * (1.0 - u_coreoOjos);
            if (u_ojoA[i].z > u_ojoA[i].x) {
              float p = max(parp * min(fuerza, 1.0), u_coreo.y);
              d += parpados(u_ojoA[i], u_ojoB[i], uv, d, p);
            }
          }
        }

        vec2 deltaHair = vec2(0.0);
        float bend = 0.0;
        float tilt = 0.0;
        if (a_info.w < 0.5) {
          deltaHair = a_disp.xy;
          bend = a_disp.z;
          tilt = a_disp.w;
        } else {
          int k = clamp(int(a_info.x + 0.5), 0, 31);
          float g = clamp(a_info.y, 0.0, 1.0);
          float u1 = 1.0 - g;
          vec2 c0 = u_cad0[k];
          vec2 c1 = u_cad1[k];
          vec2 c2 = u_cad2[k];
          vec2 c3 = u_cad3[k];
          // Curva Bézier cúbica sobre los 4 nodos Verlet: curvas en S reales con raíz soldada
          deltaHair = c0 + 3.0 * u1 * u1 * g * c1 + 3.0 * u1 * g * g * c2 + g * g * g * c3;
          bend = clamp(length(c3 - 2.0 * c2 + c1) * 26.0 + length(c3) * 8.0, 0.0, 1.5);
          tilt = (c3.x - c1.x) * 32.0;
        }

        vec2 cursor = u_mouse - vec2(0.5);
        vec2 reposo = vec2(sin(u_tiempo * 0.31) * 0.0008, sin(u_tiempo * 0.23 + 1.3) * 0.0006);
        vec2 p = uv + deltaHair;
        p = u_latido.xy + (p - u_latido.xy) / max(0.01, 1.0 - u_latido.z);
        p -= (d + cursor * 0.0045 * u_paralaje + reposo);
        vec2 uvCam = u_camara.xy + (p - u_camara.xy) * max(u_camara.z, 0.01);
        vec2 scr = (uvCam - 0.5) / max(u_cubrir, vec2(0.01)) + 0.5;
        gl_Position = vec4(scr * 2.0 - 1.0, 0.0, 1.0);
        v_uv = uv;
        v_kind = a_info.w;
        v_k = a_info.x;
        v_g = a_info.y;
        v_bend = bend;
        v_tilt = tilt;
      }`;

    const fs = `#version 300 es
      precision highp float;
      in vec2 v_uv;
      in float v_kind;
      in float v_k;
      in float v_g;
      in float v_bend;
      in float v_tilt;
      out vec4 outColor;

      uniform sampler2D u_pelo;
      uniform sampler2D u_piezas;
      uniform sampler2D u_piezasIdx;
      uniform vec2 u_invImg;
      uniform float u_tiempo;
      uniform float u_sheen;

      void main() {
        vec4 s;
        if (v_kind < 0.5) {
          s = texture(u_pelo, v_uv);
        } else {
          float target = v_k + 1.0;
          vec2 stepPx = 0.75 / max(vec2(1.0), vec2(textureSize(u_piezasIdx, 0)));
          // Antialiasing de 4 sub-muestras exactas sobre los téxeles reales de u_piezasIdx
          float c0 = step(abs(texture(u_piezasIdx, v_uv + vec2( stepPx.x,  stepPx.y)).r * 255.0 - target), 0.5);
          float c1 = step(abs(texture(u_piezasIdx, v_uv + vec2(-stepPx.x,  stepPx.y)).r * 255.0 - target), 0.5);
          float c2 = step(abs(texture(u_piezasIdx, v_uv + vec2( stepPx.x, -stepPx.y)).r * 255.0 - target), 0.5);
          float c3 = step(abs(texture(u_piezasIdx, v_uv + vec2(-stepPx.x, -stepPx.y)).r * 255.0 - target), 0.5);
          float cov = (c0 + c1 + c2 + c3) * 0.25;
          if (cov < 0.01) discard;
          s = texture(u_piezas, v_uv);
          s.a *= cov;
        }
        if (s.a < 0.004) discard;
        // Brillo sedoso dinámico anime (solo en altas luces del cabello al flexionar y recibir brisa)
        vec3 rgb = s.rgb;
        if (u_sheen > 0.01) {
          float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
          float altas = smoothstep(0.32, 0.76, lum);
          float olaBrillo = 0.5 + 0.5 * sin(v_uv.x * 20.0 + v_uv.y * 6.0 + v_tilt * 2.1 - u_tiempo * 1.15);
          float sheen = altas * clamp((0.08 + 0.18 * v_bend) * (0.50 + 0.50 * olaBrillo), 0.0, 0.28)
                      * (0.42 + 0.58 * smoothstep(0.08, 0.88, v_g)) * u_sheen;
          rgb = min(vec3(1.0), rgb + (rgb * 0.55 + vec3(0.45, 0.50, 0.62)) * sheen);
        }
        outColor = vec4(rgb * s.a, s.a);
      }`;

    const prog = gl.createProgram();
    gl.attachShader(prog, sombreador(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, sombreador(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('ProgramaPelo: ' + gl.getProgramInfoLog(prog));
    this.progPelo = prog;
    this.uPelo = {};
    for (const n of [...ZONAS, 'u_ncapas', 'u_tipo', 'u_param', 'u_centro', 'u_radio', 'u_enPelo', 'u_extra', 'u_ojoA', 'u_ojoB',
      'u_aspecto', 'u_viento', 'u_inercia', 'u_paralaje', 'u_cubrir', 'u_tiempo', 'u_mouse', 'u_camara', 'u_coreo', 'u_coreoOjos',
      'u_latido', 'u_cad0', 'u_cad1', 'u_cad2', 'u_cad3', 'u_pelo', 'u_piezas', 'u_piezasIdx', 'u_invImg', 'u_sheen']) {
      this.uPelo[n] = gl.getUniformLocation(prog, n);
    }
  }

  /** Crea o redimensiona el FBO de la malla independiente de cabello al tamaño de canvasGL. */
  asegurarFboPelo() {
    const gl = this.gl;
    if (!gl) return;
    const w = Math.max(1, this.canvasGL.width), h = Math.max(1, this.canvasGL.height);
    if (this.fboPelo && this.fboPeloTam[0] === w && this.fboPeloTam[1] === h) return;
    if (!this.fboPelo) this.fboPelo = gl.createFramebuffer();
    if (!this.texPeloMalla) this.texPeloMalla = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texPeloMalla);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboPelo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texPeloMalla, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboPeloTam = [w, h];
  }

  /** Dibuja la malla elástica de pelo + todos los mechones Verlet en fboPelo (premultiplicado RGBA). */
  dibujarMallaPelo(mx, my, cx, cy, nCapas, latCx, latCy, latVal, co) {
    const gl = this.gl;
    const m = this.mallaPelo;
    if (!gl || !m || !m.lista || !this.progPelo) return;
    this.asegurarFboPelo();
    const b = this._buf;
    const u = this.uPelo;
    const aspImg = this.imagen.w / this.imagen.h;

    // Desvincular unidad 14 antes de escribir en fboPelo para evitar feedback loops en WebGL2
    gl.activeTexture(gl.TEXTURE14);
    gl.bindTexture(gl.TEXTURE_2D, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboPelo);
    gl.viewport(0, 0, this.fboPeloTam[0], this.fboPeloTam[1]);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.progPelo);

    // Reutiliza exactamente las unidades de textura del shader principal (2, 3, 4 y 7..11)
    gl.uniform1i(u.u_pelo, 2);
    gl.uniform1i(u.u_piezas, 3);
    gl.uniform1i(u.u_piezasIdx, 4);
    for (let z = 0; z < ZONAS.length; z++) gl.uniform1i(u[ZONAS[z]], 7 + z);

    gl.uniform1i(u.u_ncapas, nCapas);
    gl.uniform1iv(u.u_tipo, b.tipos);
    gl.uniform4fv(u.u_param, b.params);
    gl.uniform2fv(u.u_centro, b.centros);
    gl.uniform1fv(u.u_radio, b.radios);
    gl.uniform1fv(u.u_enPelo, b.enPelo);
    gl.uniform1fv(u.u_extra, b.extra);
    gl.uniform4fv(u.u_ojoA, b.ojoA);
    gl.uniform4fv(u.u_ojoB, b.ojoB);
    gl.uniform1f(u.u_aspecto, aspImg);
    gl.uniform1f(u.u_viento, this.viento);
    gl.uniform2f(u.u_inercia, this.inercia[0], this.inercia[1]);
    gl.uniform1f(u.u_paralaje, this.escena.paralaje || 1);
    gl.uniform2f(u.u_cubrir, cx, cy);
    gl.uniform1f(u.u_tiempo, this.tiempo);
    gl.uniform2f(u.u_mouse, mx, my);
    gl.uniform3f(u.u_camara, co ? co.centro[0] : 0.5, co ? 1 - co.centro[1] : 0.5, co ? co.zoom : 1);
    gl.uniform4f(u.u_coreo, co ? co.cab : 0, co ? co.parp : 0, co ? co.sonrojo : 0, co ? co.giro : 0);
    gl.uniform1f(u.u_coreoOjos, co && co.enCiclo ? 1 : 0);
    gl.uniform3f(u.u_latido, latCx, latCy, latVal);
    gl.uniform2f(u.u_invImg, 1 / Math.max(1, this.imagen.w), 1 / Math.max(1, this.imagen.h));
    gl.uniform1f(u.u_sheen, this.modoActivo === 'ahorro' ? 0 : 1);

    // 1. Malla elástica de la melena principal (actualiza desplazamientos dinámicos ~4 KB)
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vboDispB);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.dispBase);
    gl.bindVertexArray(m.vaoBase);
    gl.drawElements(gl.TRIANGLES, m.countBase, gl.UNSIGNED_SHORT, 0);

    // 2. Mallas individuales de mechones Verlet (1 solo draw call para todos los mechones)
    if (m.vaoStrands && m.countStrands > 0 && this.piezas) {
      b.cad0.fill(0); b.cad1.fill(0); b.cad2.fill(0); b.cad3.fill(0);
      for (let k = 0; k < this.piezas.length; k++) {
        const p = this.piezas[k];
        const e = this.estadoPiezas[k];
        const sp = m.spines[k];
        if (!p || p.fijo || !e || !e.cad || !sp) continue;
        // Soldar raíz del mechón al desplazamiento real de la malla de pelo bajo su raíz
        const rDisp = this.muestrearMallaPelo(sp.pts[0][0], sp.pts[0][1]);
        b.cad0[k * 2] = rDisp[0]; b.cad0[k * 2 + 1] = rDisp[1];
        b.cad1[k * 2] = e.cad[0].x; b.cad1[k * 2 + 1] = e.cad[0].y;
        b.cad2[k * 2] = e.cad[1].x; b.cad2[k * 2 + 1] = e.cad[1].y;
        b.cad3[k * 2] = e.cad[2].x; b.cad3[k * 2 + 1] = e.cad[2].y;
      }
      gl.uniform2fv(u.u_cad0, b.cad0);
      gl.uniform2fv(u.u_cad1, b.cad1);
      gl.uniform2fv(u.u_cad2, b.cad2);
      gl.uniform2fv(u.u_cad3, b.cad3);
      gl.bindVertexArray(m.vaoStrands);
      gl.drawElements(gl.TRIANGLES, m.countStrands, m.idxTypeStrands, 0);
    }

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvasGL.width, this.canvasGL.height);
  }

  // ---------------------------------------------------------------------------
  // Cambios en vivo (vista previa del estudio)
  // ---------------------------------------------------------------------------

  aplicarEscena(escena) {
    this.escena = SceneLoader.validate(escena);
    this.rendimiento = { ...RENDIMIENTO, ...(this.escena.rendimiento || {}) };
    this.visual = { ...VISUAL, ...(this.escena.visual || {}) };
    this._glSucio = true;
    this.resize();
    return this.cargarZonas();
  }

  async setZona(id, url) {
    const capa = this.escena.capas.find((c) => c.id === id);
    if (capa) capa.zona = url;
    await this.leerZona(id, url);
    this.subirZonas();
    this._glSucio = true;
  }

  resaltar(id) {
    this.resaltada = id || null;
    this._glSucio = true;
  }

  // ---------------------------------------------------------------------------
  // Lunas
  // ---------------------------------------------------------------------------

  /** Sprite pre-horneado de halo+disco lunar (192x192): evita 2 createRadialGradient por luna cada cuadro. */
  spriteLuna() {
    if (this._spriteLuna) return this._spriteLuna;
    const S = 192, c = S / 2, R = S / 2, r = R / 2.2;
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const gctx = cv.getContext('2d');
    const halo = gctx.createRadialGradient(c, c, r * 0.4, c, c, R);
    halo.addColorStop(0, 'rgba(180,220,255,0.10)');
    halo.addColorStop(0.55, 'rgba(170,210,255,0.07)');
    halo.addColorStop(1, 'rgba(170,210,255,0)');
    gctx.fillStyle = halo;
    gctx.beginPath();
    gctx.arc(c, c, R, 0, Math.PI * 2);
    gctx.fill();
    const disco = gctx.createRadialGradient(c, c, r * 0.1, c, c, r);
    disco.addColorStop(0, 'rgba(235,245,255,0.10)');
    disco.addColorStop(0.8, 'rgba(225,240,255,0.04)');
    disco.addColorStop(1, 'rgba(225,240,255,0)');
    gctx.fillStyle = disco;
    gctx.beginPath();
    gctx.arc(c, c, r, 0, Math.PI * 2);
    gctx.fill();
    this._spriteLuna = cv;
    return cv;
  }

  /** Halo pulsante + flotación sobre cada luna detectada (escena.lunas).
   * WHY procedural y no PNGs: las lunas ya están pintadas en el fondo; lo que se anima
   * es su luz (como en el prototipo lunas/index.html: flote 6s + brillo 4s), así funciona
   * con cualquier ilustración sin recortes extra. */
  dibujarLunas(ctx) {
    const lunas = Array.isArray(this.escena.lunas) ? this.escena.lunas : [];
    if (!lunas.length) return;
    const altoImagen = this.canvasUI.height / this.cubrir()[1];
    const spr = this.spriteLuna();
    const prevAlpha = ctx.globalAlpha;
    for (let i = 0; i < lunas.length; i++) {
      const luna = lunas[i];
      if (!luna || typeof luna.x !== 'number' || typeof luna.y !== 'number') continue;
      const intensidad = typeof luna.intensidad === 'number' ? luna.intensidad : 1;
      if (intensidad <= 0) continue;
      // Flotación suave (igual que el prototipo: ±8px a 6s) + brillo pulsante (4s).
      const fx = Math.cos(this.tiempo * (Math.PI * 2 / 6) + i * 1.7) * 0.003;
      const fy = Math.sin(this.tiempo * (Math.PI * 2 / 6) + i * 1.1) * 0.004;
      const brillo = 0.75 + 0.25 * Math.sin(this.tiempo * (Math.PI * 2 / 4) + i * 2.1);
      const [x, y] = this.aPantalla(luna.x + fx, luna.y + fy);
      const r = Math.max(2, (luna.r || 0.08) * altoImagen);
      const R = r * 2.2;
      const alfa = brillo * intensidad;
      ctx.globalAlpha = alfa > 1 ? 1 : alfa;
      ctx.drawImage(spr, x - R, y - R, R * 2, R * 2);
    }
    ctx.globalAlpha = prevAlpha;
  }

  // ---------------------------------------------------------------------------
  // Bucle
  // ---------------------------------------------------------------------------

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, +(this.rendimiento.dprMax || 2));
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    this.canvasUI.width = w;
    this.canvasUI.height = h;
    // en ahorro (o con escala personalizada 60-100 %) la capa WebGL dibuja a menor resolución y los widgets siguen nítidos;
    // en monitor secundario duplicado usar 0.85x ahorra ~28 % de fillrate sin perder nitidez en widgets.
    const escBase = Math.max(0.5, Math.min(1, +(this.rendimiento.escala || 1)));
    const escPant = this._esSecundaria ? Math.min(escBase, 0.85) : escBase;
    const esc = this.modoActivo === 'ahorro' ? Math.min(escPant, AHORRO.escala) : escPant;
    this.escalaGL = esc;
    this.canvasGL.width = Math.max(1, Math.round(w * esc));
    this.canvasGL.height = Math.max(1, Math.round(h * esc));
    if (this.gl) {
      this.gl.viewport(0, 0, this.canvasGL.width, this.canvasGL.height);
      if (this.mallaPelo && this.mallaPelo.lista) this.asegurarFboPelo();
    }
    this._glSucio = true;
  }

  /** Escala para que la imagen cubra la pantalla sin deformarse (recorta lo que sobra). */
  cubrir() {
    const sa = this.canvasUI.width / this.canvasUI.height;
    const ia = this.imagen.w / this.imagen.h;
    return sa > ia ? [1, ia / sa] : [sa / ia, 1];
  }

  /** Coordenada de imagen (0..1, origen arriba) a píxeles del lienzo. */
  aPantalla(x, y) {
    const [cx, cy] = this.cubrir();
    return [((x - 0.5) / cx + 0.5) * this.canvasUI.width, ((y - 0.5) / cy + 0.5) * this.canvasUI.height];
  }

  /** Cuadros por segundo máximos ahora mismo (0 = sin tope). */
  fpsTope() {
    if (FPS_VISTA_PREVIA) return FPS_VISTA_PREVIA;
    if (this.modoActivo === 'ahorro') return AHORRO.fps;
    return +this.rendimiento.fpsMax || 0;
  }

  /** normal | ahorro | juego: el modo pedido con 'auto' resuelto por la batería. */
  modoEfectivo() {
    if (this.modo !== 'auto') return this.modo;
    return this.enBateria && this.rendimiento.ahorroBateria ? 'ahorro' : 'normal';
  }

  setModo(modo) {
    if (!MODOS.includes(modo) || modo === this.modo) return;
    this.modo = modo;
    this.revisarModo();
  }

  /** Aplica el cambio de modo efectivo: resolución de la capa WebGL, y en juego, parar tras un cuadro. */
  revisarModo() {
    const nuevo = this.modoEfectivo();
    if (nuevo === this.modoActivo) return;
    const antes = this.modoActivo;
    this.modoActivo = nuevo;
    this.resize();
    if (nuevo === 'juego') {
      if (this.gl || this.canvasUI) this.cuadro(0);     // el último cuadro se queda en pantalla
      this.pausar(true);
      // el reloj no puede quedarse parado: cada 30 s solo los widgets (nada de GPU)
      this.relojJuego = setInterval(() => {
        const ctx = this.ui;
        ctx.clearRect(0, 0, this.canvasUI.width, this.canvasUI.height);
        this.dibujarLunas(ctx);
        this.dibujarWidgets(ctx, 0);
      }, 30000);
    } else if (antes === 'juego') {
      clearInterval(this.relojJuego);
      this.relojJuego = null;
      this.pausar(false);
    }
  }

  /** modo.json de la carpeta del fondo (lo escriben los accesos directos del escritorio). */
  async leerModoArchivo() {
    try {
      const r = await fetch(this.url('modo.json') + '?t=' + Date.now(), { cache: 'no-store' });
      // si el host ya manda el modo, el archivo no opina: releerlo cada 3 s deshacia su pausa y su ahorro
      if (r.ok) { const { modo } = await r.json(); if (!this.modoDelHost) this.setModo(modo); }
    } catch { /* sin archivo: el modo de siempre */ }
  }

  /** Propiedades del fondo en vivo (el host las manda con livelyPropertyListener). */
  setPropiedad(nombre, valor) {
    if (nombre === 'fpsMax') this.rendimiento.fpsMax = valor === 'sin tope' ? 0 : +valor || 0;
    else if (nombre === 'ahorroBateria') { this.rendimiento.ahorroBateria = !!valor; this.revisarModo(); }
    else if (nombre === 'modo') { this.modoDelHost = true; this.setModo(String(valor)); }
    else if (nombre === 'vientoFuerza') this.vientoFuerza = +valor;
    else if (nombre === 'escala') {
      const e = Math.max(0.5, Math.min(1, +valor || 1));
      if (e !== this.rendimiento.escala) { this.rendimiento.escala = e; this.resize(); }
    } else if (nombre === 'paralaje') {
      this.escena.paralaje = Math.max(0, Math.min(5, +valor || 0));
      this._glSucio = true;
    } else if (nombre === 'visual') {
      try {
        const obj = typeof valor === 'string' ? JSON.parse(valor) : valor;
        if (obj && typeof obj === 'object') {
          this.visual = { ...VISUAL, ...this.visual, ...obj };
          this._glSucio = true;
        }
      } catch {}
    } else if (nombre === 'capas') {
      try {
        const arr = typeof valor === 'string' ? JSON.parse(valor) : valor;
        if (Array.isArray(arr) && Array.isArray(this.escena.capas)) {
          const porId = new Map(arr.map((c) => [c.id, c]));
          for (const capa of this.escena.capas) {
            const nv = porId.get(capa.id);
            if (!nv) continue;
            if (nv.visible !== undefined) capa.visible = !!nv.visible;
            if (nv.intensidad !== undefined) capa.intensidad = +nv.intensidad;
            if (nv.velocidad !== undefined) capa.velocidad = +nv.velocidad;
            if (nv.forma !== undefined) capa.forma = nv.forma;
            if (nv.ritmo !== undefined) capa.ritmo = nv.ritmo;
          }
          this._glSucio = true;
        }
      } catch {}
    }
  }

  bucle(ts) {
    if (!this.corriendo) return;
    const ahora = ts || performance.now();
    // Detectar frecuencia real del monitor (60/75/120/144/165/240 Hz) para usar un divisor entero
    // exacto de vsync: elimina el judder 3:2 (e.g. 60 fps flotante en monitor 144 Hz alternaba 13.9/20.8 ms).
    if (this._hzUltimo > 0) {
      const dr = ahora - this._hzUltimo;
      if (dr >= 3 && dr <= 40) {
        if (!this._hz || this._hzTicks >= 240) {
          this._hzMuestras.push(dr);
          const meta = this._hz ? 12 : 6;
          if (this._hzMuestras.length >= meta) {
            const ord = this._hzMuestras.slice().sort((a, b) => a - b);
            // Percentil 20 (muestras rapidas) evita confundir cuadros pesados de GPU con una bajada de Hz del monitor
            const refDt = ord[Math.floor(ord.length * 0.2)];
            let det = Math.max(30, Math.min(240, Math.round(1000 / refDt)));
            for (const std of [60, 74, 75, 90, 100, 120, 144, 165, 240]) {
              if (Math.abs(det - std) / std <= 0.08) { det = std; break; }
            }
            if (!this._hz || det >= this._hz || ord[0] > (1000 / this._hz) * 1.35) {
              this._hz = det;
            }
            this._hzMuestras.length = 0;
            this._hzTicks = 0;
          }
        } else {
          this._hzTicks++;
        }
      }
    }
    this._hzUltimo = ahora;

    const tope = this.fpsTope();
    const hz = this._hz || 60;
    // En pantalla secundaria dentro de un escritorio >=100 Hz (p. ej. 144 Hz principal + 74 Hz secundario),
    // limitar a mitad de vsync intercalado (72 FPS exactos) para no desperdiciar GPU ni frenar al principal.
    const skipMin = (this._esSecundaria && hz >= 100) ? 2 : 1;
    const skip = tope ? Math.max(skipMin, Math.round(hz / tope)) : skipMin;
    if (this._primerCuadro && skip > 1) {
      this._vsyncTick = (this._vsyncTick + 1) % skip;
      if (this._vsyncTick !== 0) {
        requestAnimationFrame(this._bucleFn);
        return;
      }
    }
    this._primerCuadro = true;
    const dt = Math.min(0.08, Math.max(0.001, (ahora - this.ultimo) / 1000));
    this.ultimo = ahora;
    // WHY (27-12-2026): particulas y widgets son la mitad del gasto; por encima de 50 cuadros/s su lienzo se repinta uno si y uno no
    this._par2D = !this._par2D;
    this._salta2D = this._par2D && hz / skip > 50;
    this.cuadro(dt);
    this._salta2D = false;
    requestAnimationFrame(this._bucleFn);
  }

  /** Dibuja un cuadro avanzando el reloj `dt` segundos.
   * WHY separado de bucle(): la grabadora (sidecar_src/grabar.js) pausa el motor y llama aquí a
   * mano con un dt fijo, así saca el fotograma exacto de un parpadeo aunque Chrome dibuje lento. */
  cuadro(dt) {
    this.tiempo += dt;
    if (dt > 0) this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    // WHY: el host reenvía el cursor a saltos (30 muestras/s); sin suavizar, la mirada tiembla.
    const k = 1 - Math.exp(-dt * 6);
    const prevMx = this.mouseSuave[0], prevMy = this.mouseSuave[1];
    this.mouseSuave[0] += (this.mouse[0] - this.mouseSuave[0]) * k;
    this.mouseSuave[1] += (this.mouse[1] - this.mouseSuave[1]) * k;
    if (dt > 0.001) {
      const kv = 1 - Math.exp(-dt * 10);
      const vx = Math.max(-4, Math.min(4, (this.mouseSuave[0] - prevMx) / dt));
      const vy = Math.max(-4, Math.min(4, (this.mouseSuave[1] - prevMy) / dt));
      this.mouseVel[0] += (vx - this.mouseVel[0]) * kv;
      this.mouseVel[1] += (vy - this.mouseVel[1]) * kv;
    }
    // WHY sacadas: sin cursor (o con el cursor quieto, lo normal en un fondo de escritorio) los ojos
    // se quedaban clavados y el retrato parecía una foto. A los 2.5 s de quietud la mirada salta a
    // un punto cercano cada 1-4 s; la cabeza 2.5D sigue suavemente un 28 % detrás con micro-vaivén vivo.
    if (this.mouse[0] !== this.ultimoMouse[0] || this.mouse[1] !== this.ultimoMouse[1]) {
      this.ultimoMouse = [this.mouse[0], this.mouse[1]];
      this.quietoDesde = this.tiempo;
      this.sacada = [0, 0];
    } else if (this.tiempo - this.quietoDesde > 2.2 && this.tiempo >= this.proximaSacada) {
      this.sacada = [(Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.35];
      this.proximaSacada = this.tiempo + 1.1 + Math.random() * 2.9;
    }
    const enReposo = (this.tiempo - this.quietoDesde) > 2.0;
    const objCabX = enReposo ? (this.sacada[0] * 0.28 + Math.sin(this.tiempo * 0.37) * 0.055) : 0;
    const objCabY = enReposo ? (this.sacada[1] * 0.22 + Math.cos(this.tiempo * 0.29 + 0.8) * 0.035) : 0;
    const kc = 1 - Math.exp(-dt * 1.8);
    this.cabezaDeriva[0] += (objCabX - this.cabezaDeriva[0]) * kc;
    this.cabezaDeriva[1] += (objCabY - this.cabezaDeriva[1]) * kc;
    const km = 1 - Math.exp(-dt * 18);
    this.moverViento();
    this.avanzarParpadeos(dt);
    this.moverCoreo(dt);
    this.moverSecuencia();
    this.moverInercia(dt);
    this.moverMallaPelo(dt);
    if (this.mallaTela && dt > 0) this.moverRigPelo(dt, this.mallaTela);
    if (dt > 0) this.moverFlequillo(dt);
    this.moverMechones(dt);
    this.moverPiezas(dt);
    this.moverAudio(dt);
    this.mirada[0] += (this.mouseSuave[0] + this.sacada[0] - this.mirada[0]) * km;
    this.mirada[1] += (this.mouseSuave[1] + this.sacada[1] - this.mirada[1]) * km;

    // WHY: un cuadro con error no debe detener la animación ni borrar los widgets para siempre.
    try {
      if (this.canvasUI.width && this.canvasUI.height) {
        if (this.gl) this.dibujarGL();
        this._dt2D = (this._dt2D || 0) + dt;
        if (this._salta2D) return;
        dt = this._dt2D; this._dt2D = 0;
        const ctx = this.ui;
        ctx.clearRect(0, 0, this.canvasUI.width, this.canvasUI.height);
        if (!this.gl) this.dibujarPlano(ctx);
        // la cámara de la coreografía acerca también lo del lienzo 2D (partículas, brillo de los ojos,
        // lunas), no los widgets
        ctx.save();
        if (this.coreo && this.coreo.zoom !== 1) {
          const [zx, zy] = this.aPantalla(...this.coreo.centro);
          ctx.translate(zx, zy);
          ctx.scale(this.coreo.zoom, this.coreo.zoom);
          ctx.translate(-zx, -zy);
        }
        // con el bajo, las partículas se aceleran (documento de especificaciones, "bass bump")
        this.dibujarParticulas(ctx, dt * (1 + 0.8 * (this.espectro ? this.espectro.bajo : 0)));
        this.dibujarBrillosOjos(ctx);
        this.dibujarLunas(ctx);
        ctx.restore();
        this.dibujarWidgets(ctx, dt);
      }
    } catch (err) {
      console.error('Cuadro omitido:', err);
    }
  }

  dibujarGL() {
    const gl = this.gl;
    if (this._glSucio && this._shaderFuente) {
      const esp = this.construirEspecializacionShader();
      if (esp.firma !== this._shaderFirma) this.recompilarPrincipal(esp);
    }
    gl.useProgram(this.prog);
    const b = this._buf;
    const capas = this.escena.capas;
    const nCapas = Math.min(capas.length, MAX_CAPAS);
    const [cx, cy] = this.cubrir();
    const mx = (this.mouseSuave[0] + this.cabezaDeriva[0] - 0.5) * cx + 0.5;
    const my = 1 - ((this.mouseSuave[1] + this.cabezaDeriva[1] - 0.5) * cy + 0.5);

    if (this._glSucio) {
      b.tipos.fill(0);
      b.params.fill(0);
      b.centros.fill(0);
      b.radios.fill(0);
      b.ojoA.fill(0);
      b.ojoB.fill(0);
      b.enPelo.fill(0);
      b.mRaiz.fill(0);
      let resaltada = -1;
      const aspImg = this.imagen.w / this.imagen.h;
      for (let i = 0; i < nCapas; i++) {
        const capa = capas[i];
        b.tipos[i] = capa.visible === false || (this.modoActivo === 'ahorro' && AHORRO.sinEfectos.includes(capa.tipo))
          || (this.piezas && (capa.tipo === 'mechones' || this.piezas.some((p) => p.id === capa.id)))
          ? 0 : (TIPO_SHADER[capa.tipo] || 0);
        const dirRad = (capa.tipo === 'latir' ? ({ vela: 90, neon: 180, fuego: 270 }[capa.ritmo] || 0) : (capa.direccion || 0)) * Math.PI / 180;
        b.params[i * 4] = capa.intensidad;
        b.params[i * 4 + 1] = capa.velocidad;
        b.params[i * 4 + 2] = dirRad;
        b.params[i * 4 + 3] = aspImg;
        const z = this.zonas.get(capa.id);
        const c = capa.ancla || (z ? z.centro : [0.5, 0.5]);
        b.centros[i * 2] = c[0];
        b.centros[i * 2 + 1] = 1 - c[1];
        b.radios[i] = z && z.radio ? z.radio : 0.3;
        if (Array.isArray(capa.ojos)) {
          const a = capa.ojos[0], ob = capa.ojos[1];
          if (a) { b.ojoA[i * 4] = a[0]; b.ojoA[i * 4 + 1] = 1 - a[3]; b.ojoA[i * 4 + 2] = a[2]; b.ojoA[i * 4 + 3] = 1 - a[1]; }
          if (ob) { b.ojoB[i * 4] = ob[0]; b.ojoB[i * 4 + 1] = 1 - ob[3]; b.ojoB[i * 4 + 2] = ob[2]; b.ojoB[i * 4 + 3] = 1 - ob[1]; }
        }
        b.enPelo[i] = capa.tipo === 'mechones' || (['ondular', 'coleta'].includes(capa.tipo) && capa.id.startsWith('pelo')) ? 1 : 0;
        if (capa.id === this.resaltada) resaltada = i;
      }

      if (!this.texMechones) this.texMechones = this.textura(null, 1, 1, true);
      if (!this.texPelo) this.texPelo = this.textura(null);
      if (!this.texPiezas) this.texPiezas = this.textura(null);
      if (!this.texPiezasIdx) this.texPiezasIdx = this.textura(null, 1, 1, true);
      if (!this.texSecuencia) this.texSecuencia = this.textura(null);
      if (!this.texGesto) this.texGesto = this.textura(null);
      if (!this.texRot) this.texRot = this.textura(null);
      gl.useProgram(this.prog);
      const unidades = [[this.texFondo, 'u_fondo'], [this.texCuerpo, 'u_cuerpo'], [this.texPelo, 'u_pelo'],
        [this.texPiezas, 'u_piezas'], [this.texPiezasIdx, 'u_piezasIdx'], [this.texSecuencia, 'u_secuencia'],
        [this.texGesto, 'u_gesto'], ...this.texZonas.map((t, k) => [t, ZONAS[k]]), [this.texMechones, 'u_mechones'],
        [this.texRot, 'u_rot']];
      for (let u = 0; u < unidades.length; u++) {
        gl.activeTexture(gl.TEXTURE0 + u);
        gl.bindTexture(gl.TEXTURE_2D, unidades[u][0]);
        gl.uniform1i(this.u[unidades[u][1]], u);
      }

      gl.uniform1i(this.u.u_ncapas, nCapas);
      gl.uniform1iv(this.u.u_tipo, b.tipos);
      gl.uniform4fv(this.u.u_param, b.params);
      gl.uniform2fv(this.u.u_centro, b.centros);
      gl.uniform1fv(this.u.u_radio, b.radios);
      gl.uniform4fv(this.u.u_ojoA, b.ojoA);
      gl.uniform4fv(this.u.u_ojoB, b.ojoB);
      gl.uniform1i(this.u.u_resaltada, resaltada);
      gl.uniform1fv(this.u.u_enPelo, b.enPelo);
      gl.uniform1f(this.u.u_hayPelo, this.imgPelo ? 1 : 0);
      gl.uniform1f(this.u.u_aspecto, aspImg);
      gl.uniform1f(this.u.u_paralaje, this.escena.paralaje || 1);

      const capaM = capas.find((c) => c.tipo === 'mechones');
      const mList = (capaM && capaM.mechones) || [];
      for (let k = 0; k < Math.min(mList.length, MAX_MECHONES); k++) {
        b.mRaiz[k * 2] = mList[k].raiz[0];
        b.mRaiz[k * 2 + 1] = 1 - mList[k].raiz[1];
      }
      gl.uniform2fv(this.u.u_mRaiz, b.mRaiz);

      const np = this.piezas ? this.piezas.length : 0;
      gl.uniform1i(this.u.u_npiezas, np);
      if (np) {
        for (let k = 0; k < np; k++) {
          const p = this.piezas[k];
          b.pzRaiz[k * 2] = p.raiz[0];
          b.pzRaiz[k * 2 + 1] = 1 - p.raiz[1];
          b.pzTipo[k] = p.tipo === 'mechon' ? 0 : (p.tipo === 'objeto' ? 2 : (p.tipo === 'fondo' ? 3 : 1));
        }
        gl.uniform2fv(this.u.u_pzRaiz, b.pzRaiz);
        gl.uniform1fv(this.u.u_pzTipo, b.pzTipo);
      }
      this._glSucio = false;
    }

    // rotar: elipse A = R(phi)·diag(1, r) del plano de la pieza a la imagen, en pixeles de la lamina (y hacia abajo)
    let iR = -1;
    for (let i = 0; i < nCapas; i++) { if (capas[i].tipo === 'rotar') { iR = i; break; } }
    const cR = iR >= 0 ? capas[iR] : null;
    const hayRot = cR && cR.visible !== false && this.urlRot && this.modoActivo !== 'juego';
    gl.uniform1f(this.u.u_hayRot, hayRot ? 1 : 0);
    if (hayRot) {
      const [W, H] = [this.imagen.w, this.imagen.h];
      const [r, fi] = cR.elipse || [1, 0];
      const f = fi * Math.PI / 180, co = Math.cos(f), si = Math.sin(f);
      const A = [co, -si * r, si, r * co];
      const det = A[0] * A[3] - A[1] * A[2];
      const vueltas = cR.vueltas ?? (0.1 + 1.4 * (cR.velocidad ?? 0.5));
      const porCuadro = 2 * Math.PI * vueltas / Math.max(15, this.fpsTope() || 30);
      gl.uniform2f(this.u.u_rotC, cR.centro[0] * W, cR.centro[1] * H);
      gl.uniform4f(this.u.u_rotA, ...A);
      gl.uniform4f(this.u.u_rotAi, A[3] / det, -A[1] / det, -A[2] / det, A[0] / det);
      gl.uniform4f(this.u.u_rotP, (cR.plantilla || 0) * Math.PI / 180, 2 * Math.PI / (cR.aspas || 4),
        (this.tiempo * 2 * Math.PI * vueltas) % (2 * Math.PI), porCuadro * (0.4 + (cR.intensidad ?? 0.6)));
      gl.uniform1f(this.u.u_rotR, (cR.radio || 0.5) * W);
      gl.uniform1i(this.u.u_rotCapa, iR);
      const [sx, sy, se, sf] = cR.sombra || [0, 0, 1, 0];
      gl.uniform4f(this.u.u_rotS, sx * W, sy * H, se || 1, this.modoActivo === 'ahorro' ? 0 : sf);
      gl.uniform1f(this.u.u_rotDel, cR.delante ? 1 : 0);
      gl.uniform2f(this.u.u_tam, W, H);
    }

    for (let i = 0; i < nCapas; i++) {
      const capa = capas[i];
      b.extra[i] = capa.tipo === 'aura' && /^#[0-9a-f]{6}$/i.test(capa.color || '') ? -1 - parseInt(capa.color.slice(1), 16)      // negativo: no choca con ningún radio
        : capa.tipo === 'mecer' ? (Number.isFinite(capa.brisa) ? 10 + ((capa.brisa % 6.2832) + 6.2832) % 6.2832 : 0)      // retraso en radianes
        : capa.tipo === 'respirar' ? this.aireDe(capa, i)
        : (capa.tipo === 'parpadeo' ? this.parpadeoVal(capa.id) : (capa.radio || 0));
    }
    gl.uniform1fv(this.u.u_extra, b.extra);
    gl.uniform1f(this.u.u_viento, this.viento);
    gl.uniform2f(this.u.u_inercia, this.inercia[0], this.inercia[1]);

    const np = this.piezas ? this.piezas.length : 0;
    if (np) {
      for (let k = 0; k < np; k++) {
        const e = this.estadoPiezas[k];
        b.pzAng[k] = e.ang;
        b.pzDesp[k * 2] = e.desp[0];
        b.pzDesp[k * 2 + 1] = e.desp[1];
      }
      gl.uniform1fv(this.u.u_pzAng, b.pzAng);
      gl.uniform2fv(this.u.u_pzDesp, b.pzDesp);
    }
    if (this.mechones && this.mechones.length) {
      for (let k = 0; k < Math.min(this.mechones.length, MAX_MECHONES); k++) b.mAng[k] = this.mechones[k].ang;
      gl.uniform1fv(this.u.u_mAng, b.mAng);
    }

    gl.uniform2f(this.u.u_cubrir, cx, cy);
    gl.uniform1f(this.u.u_tiempo, this.tiempo);
    gl.uniform2f(this.u.u_mouse, mx, my);
    gl.uniform2f(this.u.u_mirada, (this.mirada[0] - 0.5) * cx + 0.5, 1 - ((this.mirada[1] - 0.5) * cy + 0.5));
    gl.uniform1fv(this.u.u_bandas, this.espectro ? this.espectro.b : b.bandasCero);
    gl.uniform1f(this.u.u_bajo, this.espectro ? this.espectro.bajo : 0);

    const co = this.coreo;
    gl.uniform4f(this.u.u_coreo, co ? co.cab : 0, co ? co.parp : 0, co ? co.sonrojo : 0, co ? co.giro : 0);
    gl.uniform2f(this.u.u_coreoPiv, co ? co.piv[0] : 0.5, co ? 1 - co.piv[1] : 0.5);
    gl.uniform4f(this.u.u_coreoCaja, co ? co.caja[0] : 0, co ? co.caja[1] : 1, co ? 1 - co.caja[2] : 0, co ? 1 - co.caja[3] : 1);
    gl.uniform1f(this.u.u_coreoOjos, co && co.enCiclo ? 1 : 0);
    gl.uniform4f(this.u.u_coreoMov, co ? co.desl[0] : 0, co ? -co.desl[1] : 0, co ? co.retraso[0] : 2, co ? co.retraso[1] : 3);
    gl.uniform3f(this.u.u_coreoLag, co ? co.lag[0] : 0, co ? co.lag[1] : 0, co ? -co.lag[2] : 0);
    gl.uniform3f(this.u.u_camara, co ? co.centro[0] : 0.5, co ? 1 - co.centro[1] : 0.5, co ? co.zoom : 1);
    gl.uniform1f(this.u.u_coreoGesto, co ? co.gesto : 0);

    const sec = this.sec;
    gl.uniform1f(this.u.u_secActiva, sec ? 1 : 0);
    gl.uniform4f(this.u.u_secCaja, sec ? sec.caja[0] : 0, sec ? sec.caja[2] : 1, sec ? 1 - sec.caja[3] : 0, sec ? 1 - sec.caja[1] : 1);
    gl.uniform4f(this.u.u_secRect, sec ? sec.rect[0] : 0, sec ? sec.rect[1] : 1, sec ? sec.rect[2] : 0, sec ? sec.rect[3] : 1);

    // Acabado cinematografico 1-pasada (en modo ahorro se apagan los multi-tap para conservar bateria)
    const v = this.visual || VISUAL;
    const ah = this.modoActivo === 'ahorro';
    if (this.u.u_visA) gl.uniform4f(this.u.u_visA, ah ? 0 : +v.bloom || 0, ah ? 0 : +v.rimLight || 0, +v.contraste || 0, ah ? 0 : +v.nitidez || 0);
    if (this.u.u_visB) gl.uniform4f(this.u.u_visB, ah ? 0 : +v.desenfoqueFondo || 0, +v.vineta || 0, +v.calidez || 0, +v.grano || 0);
    if (this.u.u_invTam) gl.uniform2f(this.u.u_invTam, 1 / Math.max(1, this.canvasGL.width), 1 / Math.max(1, this.canvasGL.height));

    // Pase independiente de malla de pelo + mechones Verlet a fboPelo (se desactiva durante cabeceo de coreo/secuencia)
    const coreoActiva = !!(co && (Math.abs(co.cab) > 1e-4 || Math.abs(co.desl[0]) > 1e-4 || Math.abs(co.desl[1]) > 1e-4));
    const usarMallaPelo = !!(this.mallaPelo && this.mallaPelo.lista && this.progPelo && !coreoActiva && !sec);
    if (usarMallaPelo) {
      let latVal = 0, latCx = 0.5, latCy = 0.5;
      const bajo = this.espectro ? this.espectro.bajo : 0;
      if (bajo > 0.001) {
        for (let i = 0; i < nCapas; i++) {
          if (b.tipos[i] === 12) {
            latVal = bajo * 0.012 * b.params[i * 4];
            latCx = b.centros[i * 2];
            latCy = b.centros[i * 2 + 1];
            break;
          }
        }
      }
      this.dibujarMallaPelo(mx, my, cx, cy, nCapas, latCx, latCy, latVal, co);
      gl.useProgram(this.prog);
    }
    if (this.pirotecnia) this.dibujarFuegos();
    if (this.rigTela) this.dibujarTela();     // en cada cuadro: el bloque de texturas de arriba solo corre cuando algo cambia
    gl.activeTexture(gl.TEXTURE14);
    gl.bindTexture(gl.TEXTURE_2D, usarMallaPelo && this.texPeloMalla ? this.texPeloMalla : this.texPelo);
    if (this.u.u_peloMalla) gl.uniform1i(this.u.u_peloMalla, 14);
    if (this.u.u_hayPeloMalla) gl.uniform1f(this.u.u_hayPeloMalla, usarMallaPelo ? 1 : 0);

    gl.bindVertexArray(this.vaoQuad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /** Sin WebGL: la imagen quieta, con partículas y widgets encima. */
  dibujarPlano(ctx) {
    const [x0, y0] = this.aPantalla(0, 0);
    const [x1, y1] = this.aPantalla(1, 1);
    if (this.imgFondo) ctx.drawImage(this.imgFondo, x0, y0, x1 - x0, y1 - y0);
    if (this.imgCuerpo) ctx.drawImage(this.imgCuerpo, x0, y0, x1 - x0, y1 - y0);
  }

  // ---------------------------------------------------------------------------
  // Partículas
  // ---------------------------------------------------------------------------

  /** Coordenada en pantalla aplicando paralaje de profundidad 3D (z: 0.48 fondo .. 1.36 primer plano). */
  aPantallaProf(x, y, z = 1) {
    const par = +(this.escena.paralaje || 1);
    const prof = (z - 0.85) * 0.016 * Math.min(2.2, par);
    const ox = (this.mouseSuave[0] + this.cabezaDeriva[0] - 0.5) * prof;
    const oy = (this.mouseSuave[1] + this.cabezaDeriva[1] - 0.5) * prof * 0.7;
    return this.aPantalla(x + ox, y + oy);
  }

  /** Zona completa de respaldo (0..1) para efectos 2D añadidos desde el Studio sin PNG de zona. */
  zonaCompleta() {
    if (this._zonaFull) return this._zonaFull;
    const puntos = [];
    for (let i = 0; i < 600; i++) puntos.push(Math.random(), Math.random());
    this._zonaFull = { puntos, marco: [0, 0, 1, 1], centro: [0.5, 0.5], radio: 0.5 };
    return this._zonaFull;
  }

  dibujarParticulas(ctx, dt) {
    const [cx, cy] = this.cubrir();
    const altoImagen = this.canvasUI.height / cy;
    // el viento sopla hacia donde apunta el pelo (dirección de la primera capa que ondula)
    const haciaX = Math.cos(((this.escena.capas.find((c) => c.tipo === 'ondular') || {}).direccion || 0) * Math.PI / 180);
    const curX = (this.mouseSuave[0] - 0.5) * cx + 0.5;
    const curY = (this.mouseSuave[1] - 0.5) * cy + 0.5;
    const speedCur = Math.hypot(this.mouseVel[0], this.mouseVel[1]);
    const amortEstela = Math.exp(-dt * 3.4);
    for (const capa of this.escena.capas) {
      if (capa.visible === false || !TIPOS_PARTICULA.includes(capa.tipo)) continue;
      // Efectos atmosféricos de pantalla completa (no necesitan lista de partículas)
      if (capa.tipo === 'aurora') { this.dibujarAurora(ctx, capa); continue; }
      if (capa.tipo === 'haces') { this.dibujarHaces(ctx, capa); continue; }
      const zMap = this.zonas.get(capa.id);
      const zona = (zMap && zMap.puntos.length > 0) ? zMap : this.zonaCompleta();
      const lista = this.particulas.get(capa.id) || [];
      const [base, extra] = MAXIMO[capa.tipo];
      const maximo = Math.round((base + extra * capa.intensidad) * (this.modoActivo === 'ahorro' ? AHORRO.particulas : 1));
      while (lista.length < maximo) lista.push(this.nacer(capa, zona, true));
      const conEstela = speedCur > 0.06 && (capa.tipo === 'petalos' || capa.tipo === 'nieve' || capa.tipo === 'polvo'
        || capa.tipo === 'luciernagas' || capa.tipo === 'burbujas' || capa.tipo === 'brasas' || capa.tipo === 'mariposas');

      for (let i = 0; i < lista.length; i++) {
        const p = lista[i];
        p.vida += dt;
        const profVel = 0.72 + 0.42 * (p.z || 1);
        p.x += (EMPUJE[capa.tipo] || 0) * this.viento * haciaX * profVel * dt;
        // Estela aerodinámica suave al pasar el ratón entre partículas cercanas
        if (conEstela) {
          const dx = p.x - curX, dy = p.y - curY;
          const dist2 = dx * dx + dy * dy;
          if (dist2 < 0.015 && dist2 > 1e-6) {
            const dist = Math.sqrt(dist2);
            const peso = (1 - dist / 0.122) * profVel;
            const kRep = capa.tipo === 'mariposas' ? 0.08 : 0.045;
            p.wx = Math.max(-0.26, Math.min(0.26, (p.wx || 0) + (this.mouseVel[0] * 0.09 + (dx / dist) * kRep) * peso * dt * 8));
            p.wy = Math.max(-0.26, Math.min(0.26, (p.wy || 0) + (this.mouseVel[1] * 0.09 + (dy / dist) * kRep) * peso * dt * 8));
            if (capa.tipo === 'petalos') {
              p.wGiro = Math.max(-6, Math.min(6, (p.wGiro || 0) + (this.mouseVel[0] - this.mouseVel[1] * 0.5) * 2.8 * peso * dt * 8));
            }
          }
        }
        if (p.wGiro) {
          p.wGiro *= amortEstela;
          if (Math.abs(p.wGiro) < 0.02) p.wGiro = 0;
        }
        if (p.wx || p.wy) {
          p.x += (p.wx || 0) * dt;
          p.y += (p.wy || 0) * dt;
          p.wx *= amortEstela;
          p.wy *= amortEstela;
          if (Math.abs(p.wx) < 1e-4) p.wx = 0;
          if (Math.abs(p.wy) < 1e-4) p.wy = 0;
        }
        // WHY: lo que cae (nieve, lluvia, pétalos) renace al salir por abajo de su zona,
        // no por reloj: así el flujo es continuo aunque la zona sea una franja.
        const salio = (p.baja && zona.marco && p.y > zona.marco[3]) || (capa.tipo === 'brasas' && p.y < -0.05);
        if (p.vida >= p.dura || salio) {
          if (lista.length > maximo) { lista.splice(i--, 1); continue; }
          lista[i] = this.nacer(capa, zona, false);
          continue;
        }
        if (capa.tipo === 'burbujas') {
          p.y -= p.sube * dt;
          this.dibujarBurbuja(ctx, p, altoImagen);
        } else if (capa.tipo === 'polvo') {
          p.y -= p.sube * dt;
          p.x += Math.sin(this.tiempo * 0.7 + p.fase) * 0.0006 * profVel;
          this.dibujarPolvo(ctx, p, altoImagen);
        } else if (capa.tipo === 'nieve') {
          p.y += p.baja * dt;
          this.dibujarNieve(ctx, p, altoImagen);
        } else if (capa.tipo === 'lluvia') {
          p.y += p.baja * dt;
          p.x += (p.vx || 0) * (0.75 + 0.35 * this.viento) * dt;
          this.dibujarLluvia(ctx, p, altoImagen, zona.marco);
        } else if (capa.tipo === 'petalos') {
          // Física aerodinámica: al girar de plano planea y frena su caída; en ráfagas fuertes hace remolino ascendente
          const vv = (p.vvuelco || 1.1) + Math.abs(p.wGiro || 0) * 0.6;
          p.vuelco = (p.vuelco || 0) + vv * (0.85 + 0.25 * this.viento) * dt;
          p.angExtra = (p.angExtra || 0) + (p.wGiro || 0) * dt;
          const plano = Math.abs(Math.cos(p.vuelco));
          const freno = 0.56 + 0.72 * (1 - plano);
          const eleva = this.viento > 1.14 ? -0.022 * (this.viento - 1.14) * Math.max(0.3, 1.35 - (p.z || 1) * 0.5) : 0;
          p.y += (p.baja * freno + eleva) * dt;
          p.x += Math.sin(p.vuelco) * 0.011 * profVel * dt;
          this.dibujarPetalo(ctx, p, altoImagen);
        } else if (capa.tipo === 'brasas') {
          const bajo = this.espectro ? this.espectro.bajo : 0;
          p.y -= p.sube * (1 + bajo * 0.8 + Math.max(0, this.viento - 0.8) * 0.4) * dt;
          p.x += Math.sin(this.tiempo * (2.2 + p.frec) + p.fase) * p.amp * dt;
          this.dibujarBrasa(ctx, p, altoImagen);
        } else if (capa.tipo === 'mariposas') {
          const a = this.tiempo * p.frec + p.fase;
          p.x += (Math.cos(a) * 0.024 + Math.sin(a * 0.43) * 0.015) * p.velM * dt;
          p.y += (Math.sin(a * 1.3) * 0.016 - 0.004) * p.velM * dt;
          if (p.x < -0.06) p.x = 1.05; if (p.x > 1.06) p.x = -0.05;
          if (p.y < -0.06) p.y = 1.05; if (p.y > 1.06) p.y = -0.05;
          this.dibujarMariposa(ctx, p, altoImagen);
        } else if (capa.tipo === 'ondas') {
          this.dibujarOnda(ctx, p, altoImagen);
        } else if (capa.tipo === 'luciernagas') {
          this.dibujarLuciernaga(ctx, p, altoImagen);
        } else if (capa.tipo === 'bokeh') {
          p.y -= p.sube * dt;
          this.dibujarBokeh(ctx, p, altoImagen);
        } else if (capa.tipo === 'fugaces') {
          this.dibujarFugaz(ctx, p, altoImagen);
        } else {
          this.dibujarDestello(ctx, p, altoImagen);
        }
      }
      this.particulas.set(capa.id, lista);
    }
  }

  nacer(capa, zona, alAzar) {
    const k = Math.floor(Math.random() * (zona.puntos.length / 2)) * 2;
    const vel = 0.3 + capa.velocidad * 1.4;
    const dura = capa.tipo === 'burbujas' ? 4 + Math.random() * 6
      : capa.tipo === 'polvo' ? 6 + Math.random() * 6
      : capa.tipo === 'nieve' ? 12 + Math.random() * 6
      : capa.tipo === 'lluvia' ? 2
      : capa.tipo === 'petalos' ? 9 + Math.random() * 5
      : capa.tipo === 'brasas' ? 4.5 + Math.random() * 5.5
      : capa.tipo === 'mariposas' ? 12 + Math.random() * 10
      : capa.tipo === 'ondas' ? (2.6 + Math.random() * 2.4) / vel
      : capa.tipo === 'luciernagas' ? 8 + Math.random() * 8
      : capa.tipo === 'bokeh' ? 10 + Math.random() * 10
      : capa.tipo === 'fugaces' ? (4 + Math.random() * 10) / vel   // casi todo es espera
      : 0.7 + Math.random() * 1.2;
    const z = 0.48 + Math.random() * 0.88;
    const base = {
      x: zona.puntos[k],
      y: zona.puntos[k + 1],
      z,
      wx: 0,
      wy: 0,
      fase: Math.random() * Math.PI * 2,
      vida: alAzar ? Math.random() * dura : 0,
      dura,
      baja: 0,
      vx: 0,
    };
    if (capa.tipo === 'nieve') {
      return {
        ...base,
        tam: (0.004 + Math.random() * 0.006) * (0.6 + capa.intensidad * 0.8),
        baja: (0.02 + Math.random() * 0.03) * vel,
        amp: 0.004 + Math.random() * 0.008,
      };
    }
    if (capa.tipo === 'lluvia') {
      return {
        ...base,
        tam: 0.02 + Math.random() * 0.03,
        baja: (0.45 + Math.random() * 0.4) * vel,
        vx: -(0.03 + Math.random() * 0.05) * vel,
      };
    }
    if (capa.tipo === 'luciernagas') {
      return {
        ...base,
        tam: (0.005 + Math.random() * 0.005) * (0.6 + capa.intensidad * 0.8),
        amp: 0.01 + Math.random() * 0.02,
        frec: (0.05 + Math.random() * 0.08) * vel,
        color: this.colorDe(base.x, base.y, 0.45),
      };
    }
    if (capa.tipo === 'bokeh') {
      return {
        ...base,
        tam: (0.02 + Math.random() * 0.04) * (0.6 + capa.intensidad * 0.8),
        sube: (0.002 + Math.random() * 0.004) * vel,
        color: this.colorDe(base.x, base.y),
      };
    }
    if (capa.tipo === 'fugaces') {
      const ang = 0.25 + Math.random() * 0.35;          // radianes por debajo de la horizontal
      return {
        ...base,
        dx: (Math.random() < 0.5 ? -1 : 1) * Math.cos(ang),
        dy: Math.sin(ang),
        largo: 0.1 + Math.random() * 0.1,               // estela, en fracción del alto
      };
    }
    if (capa.tipo === 'brasas') {
      const pal = this._paletaWidget();
      return {
        ...base,
        y: alAzar ? base.y : (0.72 + Math.random() * 0.30),
        tam: (0.0028 + Math.random() * 0.0052) * (0.65 + capa.intensidad * 0.75),
        sube: (0.042 + Math.random() * 0.068) * vel,
        amp: 0.012 + Math.random() * 0.024,
        frec: Math.random() * 2.2,
        propio: !!capa.colores?.length,
        color: capa.colores?.length ? capa.colores[Math.floor(Math.random() * capa.colores.length)] : Math.random() < 0.55 ? (pal?.ac || '#ff6b4a') : '#ffb347',
        cola: null,
      };
    }
    if (capa.tipo === 'mariposas') {
      const pal = this._paletaWidget();
      const tonos = [pal?.ac || '#ff9bb8', pal?.ac2 || '#89d4ff', '#ffe29a', '#e6c2ff'];
      return {
        ...base,
        tam: (0.009 + Math.random() * 0.008) * (0.65 + capa.intensidad * 0.65),
        frec: 0.45 + Math.random() * 0.65,
        velM: (0.65 + Math.random() * 0.75) * vel,
        aleteo: 5.5 + Math.random() * 3.5,
        color: tonos[Math.floor(Math.random() * tonos.length)],
      };
    }
    if (capa.tipo === 'ondas') {
      const pal = this._paletaWidget();
      return {
        ...base,
        tam: (0.045 + Math.random() * 0.065) * (0.6 + capa.intensidad * 0.8),
        color: Math.random() < 0.55 ? (pal?.ac || '#9bb8ff') : (pal?.ac2 || '#d9a0e0'),
      };
    }
    if (capa.tipo === 'petalos') {
      const forma = capa.forma || 'petalo';   // 'petalo' | 'elipse' | 'hoja' | 'pluma' | 'cristal' | 'estrella'
      const hoja = forma === 'hoja';
      const primerPlano = Math.random() < 0.16;
      const zPet = primerPlano ? (1.28 + Math.random() * 0.34) : base.z;
      const pal = this._paletaWidget();
      const tonos = Array.isArray(capa.colores) && capa.colores.length ? capa.colores
        : hoja ? ['#ae0e1b', '#d9242c', '#7e0617', '#ee3f4c']
        : forma === 'cristal' ? ['#b8e8ff', '#e4d4ff', '#ffffff', pal?.ac2 || '#9ad4ff']
        : forma === 'estrella' ? ['#fff6d6', pal?.ac || '#ffd2a8', pal?.ac2 || '#b8dcff', '#ffffff']
        : forma === 'pluma' ? ['#f8f4ff', '#e8dcff', '#ffe8f0', '#dcebff']
        : ['#f6c6d4', '#eba4ba', '#fce0e9', '#e28fb0'];
      return {
        ...base,
        z: zPet,
        primerPlano,
        tam: (0.0085 + Math.random() * 0.0125) * (0.6 + capa.intensidad * 0.8),
        baja: (0.028 + Math.random() * 0.038) * vel * (primerPlano ? 1.18 : 1),
        amp: 0.006 + Math.random() * 0.011,
        giro: (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 1.5),
        color: tonos[Math.floor(Math.random() * tonos.length)],
        hoja,
        forma,
        vuelco: Math.random() * 6.2832,            // fase del volteo en 3D
        vvuelco: 0.9 + Math.random() * 1.4,        // velocidad del volteo
        wGiro: 0,
        angExtra: 0,
        cola: null,                                // estela ligera de 4 posiciones (se rellena in-place)
      };
    }
    return {
      ...base,
      tam: capa.tipo === 'burbujas'
        ? (0.01 + Math.random() * Math.random() * 0.045) * (0.6 + capa.intensidad * 0.8)
        : capa.tipo === 'polvo'
          ? (0.0025 + Math.random() * 0.005) * (0.6 + capa.intensidad * 0.8)
          : (0.006 + Math.random() * 0.012) * (0.6 + capa.intensidad * 0.8),
      sube: capa.tipo === 'polvo'
        ? (0.004 + Math.random() * 0.006) * vel
        : (0.012 + Math.random() * 0.025) * vel,
      // WHY: siempre blanco cálido, todos los fondos brillaban igual ("brillos distintos"); teñido con
      // el color de donde nace, cada lámina tiene los suyos (casi blancos: siguen siendo luz).
      color: (capa.tipo === 'destellos' || capa.tipo === 'polvo') ? this.colorDe(base.x, base.y, 0.65) : null,
      dura: capa.tipo === 'burbujas' || capa.tipo === 'polvo' ? dura : dura / vel,
    };
  }

  /** Sprite pre-horneado de burbuja iridiscente (evita createRadialGradient por partícula cada cuadro). */
  spriteBurbuja() {
    if (this._sprites._burbuja) return this._sprites._burbuja;
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const gctx = c.getContext('2d');
    const r = 44, cx = 48, cy = 48;
    const g = gctx.createRadialGradient(cx, cy, r * 0.52, cx, cy, r);
    g.addColorStop(0, 'rgba(235,246,255,0.02)');
    g.addColorStop(0.76, 'rgba(205,235,255,0.09)');
    g.addColorStop(0.92, 'rgba(245,220,255,0.22)');
    g.addColorStop(1, 'rgba(220,248,255,0.38)');
    gctx.fillStyle = g;
    gctx.beginPath();
    gctx.arc(cx, cy, r, 0, Math.PI * 2);
    gctx.fill();
    gctx.lineWidth = 1.6;
    gctx.strokeStyle = 'rgba(255,255,255,0.26)';
    gctx.stroke();
    gctx.beginPath();
    gctx.arc(cx, cy, r * 0.72, Math.PI * 1.08, Math.PI * 1.44);
    gctx.lineWidth = 3.2;
    gctx.lineCap = 'round';
    gctx.strokeStyle = 'rgba(255,255,255,0.68)';
    gctx.stroke();
    gctx.beginPath();
    gctx.arc(cx + r * 0.34, cy + r * 0.36, r * 0.09, 0, Math.PI * 2);
    gctx.fillStyle = 'rgba(210,245,255,0.34)';
    gctx.fill();
    this._sprites._burbuja = c;
    return c;
  }

  /** Sprite pre-horneado de disco bokeh cremoso (0 gradientes por cuadro). */
  spriteBokeh(clave, rgb) {
    let sp = this._sprites[clave];
    if (sp) return sp;
    if (Object.keys(this._sprites).length > 48) this._sprites = {};
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const gctx = c.getContext('2d');
    const g = gctx.createRadialGradient(48, 48, 0, 48, 48, 46);
    g.addColorStop(0, `rgba(${rgb},0.34)`);
    g.addColorStop(0.76, `rgba(${rgb},0.48)`);
    g.addColorStop(0.92, `rgba(${rgb},0.84)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    gctx.fillStyle = g;
    gctx.beginPath();
    gctx.arc(48, 48, 46, 0, Math.PI * 2);
    gctx.fill();
    this._sprites[clave] = c;
    return c;
  }

  dibujarBurbuja(ctx, p, altoImagen) {
    const z = p.z || 1;
    const vaiven = Math.sin(this.tiempo * 1.3 + p.fase) * 0.004 * z;
    const [x, y] = this.aPantallaProf(p.x + vaiven, p.y, z);
    const r = p.tam * altoImagen * (0.72 + 0.38 * z);
    const t = p.vida / p.dura;
    const alfa = Math.min(1, t * 5, (1 - t) * 3) * (0.68 + 0.32 * Math.min(1, z));
    if (alfa <= 0 || r < 0.8) return;
    const sp = this.spriteBurbuja();
    ctx.save();
    ctx.globalAlpha = alfa;
    ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  dibujarDestello(ctx, p, altoImagen) {
    const [x, y] = this.aPantalla(p.x, p.y);
    const brillo = Math.sin(Math.PI * (p.vida / p.dura));
    this.estrella(ctx, x, y, p.tam * altoImagen * brillo, p.fase + this.tiempo * 0.4, brillo,
      p.color ? p.color.join(',') : '255,250,232');
  }

  /** Estrella de cuatro puntas con núcleo (destellos y brillo de los ojos). */
  estrella(ctx, x, y, r, giro, alfa, rgb) {
    if (r < 0.5) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(giro);
    ctx.globalAlpha = alfa;
    ctx.fillStyle = `rgba(${rgb},0.95)`;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const radio = i % 2 === 0 ? r : r * 0.18;
      const ang = (i / 8) * Math.PI * 2;
      ctx.lineTo(Math.cos(ang) * radio, Math.sin(ang) * radio);
    }
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = alfa * 0.35;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Brillo de los ojos: sincronizado con el parpadeo humano real (parpadeoVal); mantiene un sutil
   * destello vivo constante sobre el reflejo del iris + estrellita intermitente suave. */
  dibujarBrillosOjos(ctx) {
    this.escena.capas.forEach((capa, i) => {
      if (capa.tipo !== 'parpadeo' || capa.visible === false || !Array.isArray(capa.brillos)) return;
      if (this.coreo && this.coreo.parp > 0.15) return;   // ni con el párpado de la coreografía bajado
      const parp = this.parpadeoVal(capa.id);
      if (parp > 0.14) return;
      const abierto = 1 - parp / 0.14;
      const s = (this.tiempo / 6.3 + i * 0.37) % 1;
      const destello = s < 0.12 ? Math.sin(Math.PI * s / 0.12) : 0;
      const vivo = 0.14 + 0.10 * Math.sin(this.tiempo * 2.1 + i * 1.7);
      const caja = Array.isArray(capa.ojos) && capa.ojos[0];
      const ancho = caja ? this.aPantalla(caja[2], 0)[0] - this.aPantalla(caja[0], 0)[0] : 20;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [bx, by] of capa.brillos) {
        const [x, y] = this.aPantalla(bx, by);
        if (destello > 0.02) {
          this.estrella(ctx, x, y, Math.max(3, ancho * 0.34) * destello, 0.3 + s * 2.2, destello * abierto, '255,255,255');
        } else {
          const sp = this.spriteGlow('ojo', '245,250,255');
          const r = Math.max(2.2, ancho * 0.22);
          ctx.globalAlpha = vivo * abierto;
          ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
        }
      }
      ctx.restore();
    });
  }

  /** Sprite radial pre-horneado 64x64: evita crear miles de createRadialGradient por segundo y da brillo mas sedoso. */
  spriteGlow(clave, rgb) {
    let sp = this._sprites[clave];
    if (sp) return sp;
    if (Object.keys(this._sprites).length > 36) this._sprites = {};
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const gctx = c.getContext('2d');
    const g = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(255,255,255,0.98)`);
    g.addColorStop(0.24, `rgba(${rgb},0.78)`);
    g.addColorStop(0.55, `rgba(${rgb},0.22)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 64, 64);
    this._sprites[clave] = c;
    return c;
  }

  /** Polvo estelar: motas con profundidad 3D que derivan lento, titilan y responden a la brisa del cursor. */
  dibujarPolvo(ctx, p, altoImagen) {
    const z = p.z || 1;
    const [x, y] = this.aPantallaProf(p.x, p.y, z);
    const ciclo = Math.sin(Math.PI * (p.vida / p.dura));
    const titila = 0.65 + 0.35 * Math.sin(this.tiempo * 3 + p.fase * 3);
    const r = p.tam * altoImagen * 3.1 * (0.68 + 0.42 * z);
    const alfa = Math.max(0, ciclo * titila * (0.52 + 0.30 * Math.min(1, z)));
    if (alfa <= 0.01 || r < 0.8) return;
    const q = p.color ? p.color.map((v) => v & 0xe0) : [235, 240, 255];
    const sp = this.spriteGlow('p' + q[0] + '_' + q[1] + '_' + q[2], q.join(','));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alfa;
    ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  /** Nieve: copos con profundidad 3D, vaivén orgánico por ráfagas y sprite cacheado. */
  dibujarNieve(ctx, p, altoImagen) {
    const z = p.z || 1;
    const vaiven = Math.sin(this.tiempo * 0.95 + p.fase) * (p.amp || 0.006) * (0.7 + 0.35 * this.viento) * z;
    const [x, y] = this.aPantallaProf(p.x + vaiven, p.y, z);
    const r = Math.max(0.9, p.tam * altoImagen * 1.15 * (0.68 + 0.44 * z));
    const t = p.vida / p.dura;
    const alfa = Math.min(1, t * 6, (1 - t) * 4) * (0.58 + 0.36 * Math.min(1, z));
    if (alfa <= 0.01) return;
    const sp = this.spriteGlow('nieve', '240,247,255');
    ctx.save();
    ctx.globalAlpha = alfa;
    ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  /** Lluvia: capas por profundidad con inclinación reactiva a las ráfagas de viento y ligero destello al caer. */
  dibujarLluvia(ctx, p, altoImagen, marco) {
    const z = p.z || 1;
    const inclin = (p.vx || 0) * (0.045 + 0.025 * this.viento);
    const [x, y] = this.aPantallaProf(p.x, p.y, z);
    const [x2, y2] = this.aPantallaProf(p.x + inclin, p.y - p.tam * (0.75 + 0.35 * z), z);
    const t = p.vida / p.dura;
    const alfa = Math.min(1, t * 8) * (0.18 + 0.22 * Math.min(1, z));
    if (alfa <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alfa;
    ctx.strokeStyle = 'rgba(186,216,246,1)';
    ctx.lineWidth = Math.max(0.85, altoImagen * 0.0011 * (0.65 + 0.55 * z));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x, y);
    ctx.stroke();
    // Sutil salpicadura al tocar el borde inferior de la zona de lluvia
    if (marco && p.y > marco[3] - 0.028 && z > 0.85) {
      const f = Math.max(0, 1 - (marco[3] - p.y) / 0.028);
      const rx = Math.max(2, altoImagen * 0.006 * f);
      ctx.globalAlpha = alfa * (1 - f) * 0.85;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, rx * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Actualiza la mini-estela in-place (4 puntos, 0 asignaciones por cuadro) y dibuja un halo de trayectoria. */
  trazarEstelaPetalo(ctx, p, x, y, r, alfa, color) {
    if (this.modoActivo === 'ahorro') return;
    if (!p.cola) { p.cola = [x, y, x, y, x, y, x, y]; return; }
    const dx = x - p.cola[0], dy = y - p.cola[1];
    if (dx * dx + dy * dy > 16000) { p.cola = [x, y, x, y, x, y, x, y]; return; } // reinicio si renació
    p.cola[6] = p.cola[4]; p.cola[7] = p.cola[5];
    p.cola[4] = p.cola[2]; p.cola[5] = p.cola[3];
    p.cola[2] = p.cola[0]; p.cola[3] = p.cola[1];
    p.cola[0] = x; p.cola[1] = y;
    const dist = Math.hypot(x - p.cola[6], y - p.cola[7]);
    if (dist < 2.2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(x, y, p.cola[6], p.cola[7]);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = g;
    ctx.globalAlpha = Math.min(0.45, alfa * (0.24 + Math.min(0.22, dist * 0.008)));
    ctx.lineWidth = Math.max(1.2, r * 0.42);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(p.cola[2], p.cola[3], p.cola[6], p.cola[7]);
    ctx.stroke();
    ctx.restore();
  }

  /** Pétalo en forma de hoja afilada (opción `forma: 'hoja'`): estela de brasa, filo incandescente y destello al voltear. */
  dibujarHoja(ctx, p, x, y, r, alfa) {
    const t = this.tiempo, giro = p.giro || 1;
    const bajo = this.espectro ? this.espectro.bajo : 0;
    const ang = 1.15 + Math.sin(t * 0.9 * giro + p.fase) * 0.85 + (p.angExtra || 0) + (p.wx || 0) * 4;
    const ancho = Math.max(0.16, Math.abs(Math.cos(p.vuelco || 0)));
    const destello = ancho > 0.84 ? (ancho - 0.84) / 0.16 : 0;
    const L = r * 2.7, W = r * 0.84;
    this.trazarEstelaPetalo(ctx, p, x, y, r, alfa * (0.75 + bajo * 0.6), p.color || '#ee3f4c');
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(1, ancho);
    ctx.globalAlpha = alfa * (0.58 + 0.42 * ancho);
    ctx.shadowColor = p.color;
    ctx.shadowBlur = this.modoActivo === 'ahorro' ? 0 : r * (1.0 + 0.9 * ancho + bajo * 0.8);
    const g = ctx.createLinearGradient(-L * 0.55, 0, L * 0.58, 0);
    g.addColorStop(0, 'rgba(34,2,8,0.96)');
    g.addColorStop(0.38, p.color);
    g.addColorStop(0.82, 'rgba(255,112,102,0.96)');
    g.addColorStop(1, 'rgba(255,232,216,0.98)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-L * 0.56, 0);
    ctx.bezierCurveTo(-L * 0.28, -W * 1.28, L * 0.30, -W * 0.94, L * 0.60, 0);
    ctx.bezierCurveTo(L * 0.30, W * 0.94, -L * 0.28, W * 1.28, -L * 0.56, 0);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // Borde luminoso fino superior
    ctx.globalAlpha = alfa * (0.42 + 0.35 * destello) * ancho;
    ctx.strokeStyle = 'rgba(255,228,218,0.95)';
    ctx.lineWidth = Math.max(0.65, r * 0.075);
    ctx.beginPath();
    ctx.moveTo(-L * 0.44, 0);
    ctx.quadraticCurveTo(0, -W * 0.06, L * 0.50, 0);
    ctx.stroke();
    // Chispa especular al cruzar el ángulo de luz
    if (destello > 0.15) {
      ctx.globalAlpha = alfa * destello * 0.72;
      ctx.fillStyle = 'rgba(255,248,242,0.95)';
      ctx.beginPath();
      ctx.ellipse(L * 0.16, -W * 0.14, L * 0.18, W * 0.22, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Pétalos y formas aéreas (`petalo` | `hoja` | `pluma` | `cristal`) con planeo 3D, profundidad y brillo especular. */
  dibujarPetalo(ctx, p, altoImagen) {
    const z = p.z || 1;
    const vaiven = Math.sin(this.tiempo * 1.15 + p.fase) * (p.amp || 0.008) * (0.75 + 0.38 * this.viento) * z;
    const [x, y] = this.aPantallaProf(p.x + vaiven, p.y, z);
    const r = Math.max(1, p.tam * altoImagen * (0.68 + 0.45 * z));
    const t = p.vida / p.dura;
    const baseAlfa = p.primerPlano ? 0.62 : (0.66 + 0.28 * Math.min(1, z));
    const alfa = Math.min(1, t * 5, (1 - t) * 4) * baseAlfa;
    if (alfa <= 0.01) return;
    if (p.hoja || p.forma === 'hoja') { this.dibujarHoja(ctx, p, x, y, r, alfa); return; }
    const ancho3d = Math.max(0.24, Math.abs(Math.cos(p.vuelco || 0)));
    const destello = ancho3d > 0.86 ? (ancho3d - 0.86) / 0.14 : 0;
    const ang = p.fase + this.tiempo * (p.giro || 1) + (p.angExtra || 0);
    if (p.forma === 'estrella') {
      this.trazarEstelaPetalo(ctx, p, x, y, r * 0.65, alfa * 0.65, p.color || '#fff2c2');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rgb = p.color === '#ffffff' ? '255,255,255' : '255,238,200';
      this.estrella(ctx, x, y, r * (0.95 + 0.35 * destello), ang, alfa * (0.72 + 0.28 * destello), rgb);
      ctx.restore();
      return;
    }
    if (p.forma === 'cristal') {
      this.trazarEstelaPetalo(ctx, p, x, y, r * 0.75, alfa * 0.7, p.color || '#b8e8ff');
      ctx.save();
      ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1, ancho3d);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alfa * (0.65 + 0.35 * destello);
      const gc = ctx.createLinearGradient(-r, -r * 0.4, r, r * 0.4);
      gc.addColorStop(0, '#ffffff'); gc.addColorStop(0.5, p.color || '#b8e8ff'); gc.addColorStop(1, 'rgba(180,210,255,0.45)');
      ctx.fillStyle = gc;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 1.15, 0); ctx.lineTo(0, r * 0.55); ctx.lineTo(-r * 1.15, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      return;
    }
    if (p.forma === 'pluma') {
      ctx.save();
      ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1, ancho3d);
      ctx.globalAlpha = alfa * (0.68 + 0.32 * ancho3d);
      const gp = ctx.createLinearGradient(-r * 1.4, 0, r * 1.4, 0);
      gp.addColorStop(0, 'rgba(255,255,255,0.2)'); gp.addColorStop(0.35, p.color || '#f8f4ff'); gp.addColorStop(1, '#ffffff');
      ctx.fillStyle = gp;
      ctx.beginPath();
      ctx.moveTo(-r * 1.4, 0);
      ctx.bezierCurveTo(-r * 0.7, -r * 0.58, r * 0.65, -r * 0.48, r * 1.35, 0);
      ctx.bezierCurveTo(r * 0.65, r * 0.44, -r * 0.7, r * 0.52, -r * 1.4, 0);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = Math.max(0.6, r * 0.06);
      ctx.beginPath(); ctx.moveTo(-r * 1.3, 0); ctx.quadraticCurveTo(0, -r * 0.06, r * 1.2, 0); ctx.stroke();
      ctx.restore();
      return;
    }
    // Pétalo floral esculpido con degradado de base luminosa a punta saturada, nervadura y brillo nacarado
    if (p.primerPlano || Math.abs(p.wGiro || 0) > 1.2) {
      this.trazarEstelaPetalo(ctx, p, x, y, r * 0.6, alfa * 0.55, p.color || '#f6c6d4');
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(1, ancho3d);
    ctx.globalAlpha = alfa * (0.64 + 0.36 * ancho3d);
    const gp = ctx.createLinearGradient(-r, 0, r, 0);
    gp.addColorStop(0, 'rgba(255,248,252,0.96)');
    gp.addColorStop(0.42, p.color || '#f6c6d4');
    gp.addColorStop(1, p.color || '#e28fb0');
    ctx.fillStyle = gp;
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.bezierCurveTo(-r * 0.58, -r * 0.76, r * 0.54, -r * 0.70, r * 1.04, -r * 0.14);
    ctx.quadraticCurveTo(r * 0.74, 0, r * 1.04, r * 0.14);
    ctx.bezierCurveTo(r * 0.54, r * 0.70, -r * 0.58, r * 0.76, -r, 0);
    ctx.closePath();
    ctx.fill();
    // Reflejo nacarado + nervio fino central
    ctx.globalAlpha = alfa * (0.44 + 0.42 * destello) * ancho3d;
    ctx.fillStyle = 'rgba(255,250,254,0.92)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.24, -r * 0.14, r * 0.40, r * 0.18, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alfa * 0.34 * ancho3d;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(0.5, r * 0.055);
    ctx.beginPath();
    ctx.moveTo(-r * 0.78, 0);
    ctx.quadraticCurveTo(0, -r * 0.04, r * 0.62, 0);
    ctx.stroke();
    ctx.restore();
  }

  /** Color de la lámina en (x, y), aclarado `blanco` (0-1): una luz es más clara que lo que tiene detrás. */
  colorDe(x, y, blanco = 0.55) {
    const m = this.muestra;
    if (!m) return [255, 240, 220];
    const i = (Math.min(m.h - 1, Math.floor(y * m.h)) * m.w + Math.min(m.w - 1, Math.floor(x * m.w))) * 4;
    return [0, 1, 2].map((k) => Math.round(m.datos[i + k] + (255 - m.datos[i + k]) * blanco));
  }

  /** Luciérnagas: luces suaves con profundidad 3D armonizadas con la escena usando sprite cacheado. */
  dibujarLuciernaga(ctx, p, altoImagen) {
    const z = p.z || 1;
    const t = this.tiempo * p.frec * 6.2832 + p.fase;
    const [x, y] = this.aPantallaProf(p.x + (Math.sin(t) + 0.3 * Math.sin(t * 2.3)) * p.amp,
      p.y + Math.cos(t * 0.8) * p.amp * 0.6, z);
    const pulso = 0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin(this.tiempo * 2.2 + p.fase * 5), 2);
    const alfa = Math.sin(Math.PI * (p.vida / p.dura)) * pulso * (0.68 + 0.32 * Math.min(1, z));
    const r = p.tam * altoImagen * 5.0 * (0.72 + 0.38 * z);
    if (alfa < 0.02 || r < 1.2) return;
    // Mezcla suave entre calidez de luciernaga y color ambiental de la lamina
    const base = p.color || [235, 255, 160];
    const q = [Math.round((base[0] * 0.45 + 245 * 0.55)) & 0xe0, Math.round((base[1] * 0.45 + 242 * 0.55)) & 0xe0, Math.round((base[2] * 0.45 + 145 * 0.55)) & 0xe0];
    const sp = this.spriteGlow('l' + q[0] + '_' + q[1] + '_' + q[2], q.join(','));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alfa;
    ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  /** Bokeh: discos desenfocados con profundidad 3D y sprite pre-horneado (0 gradientes por cuadro). */
  dibujarBokeh(ctx, p, altoImagen) {
    const z = p.z || 1;
    const [x, y] = this.aPantallaProf(p.x + Math.sin(this.tiempo * 0.2 + p.fase) * 0.01, p.y, z);
    const r = p.tam * altoImagen * (0.75 + 0.42 * z);
    const t = p.vida / p.dura;
    const alfa = Math.min(1, t * 4, (1 - t) * 4) * (0.16 + 0.09 * Math.min(1, z));
    if (alfa <= 0.01 || r < 1) return;
    const q = (p.color || [235, 240, 255]).map((v) => v & 0xe0);
    const sp = this.spriteBokeh('b' + q[0] + '_' + q[1] + '_' + q[2], q.join(','));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alfa;
    ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  /** Estrella fugaz: pasa casi toda su vida oculta y cruza en el último segundo con su estela. */
  dibujarFugaz(ctx, p, altoImagen) {
    const CRUCE = 0.9;
    const f = (p.vida - (p.dura - CRUCE)) / CRUCE;
    if (f <= 0) return;
    const asp = this.imagen.w / this.imagen.h;         // x va en fracción del ancho, y del alto
    const avance = p.largo * 2 * f;
    const [x1, y1] = this.aPantalla(p.x + p.dx * avance / asp, p.y + p.dy * avance);
    const [x0, y0] = this.aPantalla(p.x + p.dx * (avance - p.largo) / asp, p.y + p.dy * (avance - p.largo));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, f * 6, (1 - f) * 3);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(190,215,255,0)');
    g.addColorStop(1, 'rgba(255,255,255,0.95)');
    ctx.strokeStyle = g;
    ctx.lineWidth = Math.max(1.5, altoImagen * 0.003);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    // Estrella de 4 puntas en la cabeza + halo suave
    const r = altoImagen * 0.009;
    this.estrella(ctx, x1, y1, r * 1.45, this.tiempo * 1.8 + p.fase, 0.9, '255,252,245');
    const halo = ctx.createRadialGradient(x1, y1, 0, x1, y1, r * 1.4);
    halo.addColorStop(0, 'rgba(255,255,255,0.92)');
    halo.addColorStop(1, 'rgba(200,225,255,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x1, y1, r * 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Brasas ascendentes: chispas calientes que suben en espiral con estela incandescente y latido de brasa. */
  dibujarBrasa(ctx, p, altoImagen) {
    const z = p.z || 1;
    const [x, y] = this.aPantallaProf(p.x, p.y, z);
    const t = p.vida / p.dura;
    const titila = 0.68 + 0.32 * Math.sin(this.tiempo * 12 + p.fase * 5);
    const alfa = Math.min(1, t * 6, (1 - t) * 2.5) * titila * (0.68 + 0.32 * Math.min(1, z));
    const r = Math.max(1.1, p.tam * altoImagen * (0.7 + 0.48 * z));
    if (alfa <= 0.02) return;
    this.trazarEstelaPetalo(ctx, p, x, y, r * 0.85, alfa * 0.9, p.color || '#ff7b4a');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alfa;
    const sp = this.spriteGlow('br_' + (p.propio ? 'p' : '') + (p.color || 'f'), p.propio ? [1, 3, 5].map((k) => parseInt(p.color.slice(k, k + 2), 16)).join(',') : p.color === '#ffb347' ? '255,180,72' : '255,105,78');
    const R = r * 3.4;
    ctx.drawImage(sp, x - R, y - R, R * 2, R * 2);
    ctx.fillStyle = t < 0.35 ? (p.propio ? '#fff0f8' : '#fff9e6') : (p.color || '#ff6b4a');
    ctx.beginPath();
    ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Mariposas luminosas: doble ala en 3D con aleteo real, vuelo errático orgánico y halo de paleta. */
  dibujarMariposa(ctx, p, altoImagen) {
    const z = p.z || 1;
    const [x, y] = this.aPantallaProf(p.x, p.y, z);
    const t = p.vida / p.dura;
    const alfa = Math.min(1, t * 5, (1 - t) * 4) * (0.68 + 0.3 * Math.min(1, z));
    const r = Math.max(3, p.tam * altoImagen * (0.72 + 0.42 * z));
    if (alfa <= 0.02) return;
    const ala = 0.22 + 0.78 * Math.abs(Math.sin(this.tiempo * (p.aleteo || 7) + p.fase));
    const rumbo = Math.sin(this.tiempo * (p.frec || 0.7) + p.fase) * 0.65 + (p.wx || 0) * 3.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rumbo);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alfa * 0.85;
    if (this.modoActivo !== 'ahorro') { ctx.shadowColor = p.color; ctx.shadowBlur = r * 1.4; }
    ctx.fillStyle = p.color || '#ff9bb8';
    for (const lado of [-1, 1]) {
      ctx.save();
      ctx.scale(lado * ala, 1);
      // Ala superior
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(r * 0.45, -r * 1.05, r * 1.35, -r * 0.72, r * 0.92, 0.05 * r);
      ctx.quadraticCurveTo(r * 0.45, r * 0.15, 0, 0);
      ctx.fill();
      // Ala inferior
      ctx.globalAlpha = alfa * 0.62;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(r * 0.75, r * 0.15, r * 0.82, r * 0.88, r * 0.18, r * 0.75);
      ctx.quadraticCurveTo(0, r * 0.4, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = alfa * 0.95;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.12, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Ondas de luz: anillos concéntricos suaves que nacen y se expanden como gotas luminosas. */
  dibujarOnda(ctx, p, altoImagen) {
    const z = p.z || 1;
    const [x, y] = this.aPantallaProf(p.x, p.y, z);
    const f = p.vida / p.dura;
    const e = 1 - Math.pow(1 - f, 2.2);
    const r = Math.max(2, p.tam * altoImagen * e * (0.75 + 0.4 * z));
    const alfa = Math.sin(Math.PI * f) * (1 - f * 0.5) * 0.46;
    if (alfa <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alfa;
    ctx.strokeStyle = p.color || '#9bb8ff';
    ctx.lineWidth = Math.max(1, (2.2 - f * 1.4) * (altoImagen / 1080));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    if (r > 10) {
      ctx.globalAlpha = alfa * 0.45;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Cortina de aurora luminosa: bandas sedosas con los acentos de la paleta ondulando en el cielo. */
  dibujarAurora(ctx, capa) {
    if (this.modoActivo === 'ahorro') return;
    const W = this.canvasUI.width, H = this.canvasUI.height;
    const pal = this._paletaWidget();
    const ac = pal?.ac || '#9bb8ff', ac2 = pal?.ac2 || '#1bd5b0';
    const t = this.tiempo * (0.25 + (capa.velocidad ?? 0.5) * 0.75);
    const fuerza = Math.min(1.6, capa.intensidad ?? 0.6) * (0.85 + (this.espectro ? this.espectro.bajo * 0.35 : 0));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let b = 0; b < 3; b++) {
      const yBase = H * (0.14 + b * 0.085);
      const amp = H * (0.045 + b * 0.018);
      const col = b % 2 === 0 ? ac : ac2;
      const g = ctx.createLinearGradient(0, yBase - amp * 2.2, 0, yBase + amp * 2.6);
      g.addColorStop(0, col + '00');
      g.addColorStop(0.45, col + '36');
      g.addColorStop(0.7, '#ffffff18');
      g.addColorStop(1, col + '00');
      ctx.fillStyle = g;
      ctx.globalAlpha = Math.min(0.55, 0.22 * fuerza);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const segs = 12;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const x = u * W;
        const y = yBase + Math.sin(u * 4.2 + t * (0.65 + b * 0.2) + b * 1.7) * amp
                + Math.cos(u * 7.5 - t * 0.45 + b) * amp * 0.42;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, yBase + amp * 2.8);
      ctx.lineTo(0, yBase + amp * 2.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Haces volumétricos diagonales (God-rays de atmósfera) respirando despacio sobre cualquier lámina. */
  dibujarHaces(ctx, capa) {
    if (this.modoActivo === 'ahorro') return;
    const W = this.canvasUI.width, H = this.canvasUI.height;
    const pal = this._paletaWidget();
    const ac = pal?.ac || '#ffe6c8', ac2 = pal?.ac2 || '#b8dcff';
    const t = this.tiempo * (0.2 + (capa.velocidad ?? 0.5) * 0.65);
    const fuerza = Math.min(1.6, capa.intensidad ?? 0.55);
    const mx = (this.mouseSuave[0] - 0.5) * W * 0.06;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 5; k++) {
      const u = (k + 0.5) / 5;
      const xTop = W * (0.08 + u * 0.84) + Math.sin(t * 0.42 + k * 1.9) * W * 0.04 + mx;
      const anchoTop = W * (0.045 + (k % 2) * 0.025);
      const anchoBot = anchoTop * 3.1;
      const desvio = W * 0.24 + Math.cos(t * 0.3 + k) * W * 0.03;
      const resp = 0.45 + 0.55 * Math.sin(t * 0.72 + k * 2.1);
      const col = k % 2 === 0 ? ac : ac2;
      const g = ctx.createLinearGradient(xTop, 0, xTop + desvio, H * 0.92);
      g.addColorStop(0, col + '44');
      g.addColorStop(0.55, col + '18');
      g.addColorStop(1, col + '00');
      ctx.fillStyle = g;
      ctx.globalAlpha = Math.min(0.45, 0.19 * resp * fuerza);
      ctx.beginPath();
      ctx.moveTo(xTop - anchoTop * 0.5, -10);
      ctx.lineTo(xTop + anchoTop * 0.5, -10);
      ctx.lineTo(xTop + desvio + anchoBot * 0.5, H + 10);
      ctx.lineTo(xTop + desvio - anchoBot * 0.5, H + 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Widgets
  // ---------------------------------------------------------------------------

  dibujarWidgets(ctx, dt = 0.016) {
    const ahora = performance.now();
    const dts = this._tWid ? Math.min(0.1, Math.max(0.001, (ahora - this._tWid) / 1000)) : 0.016;
    this._tWid = ahora;
    const meta = this.soloFondo && !this.mostrarHuecos ? 0 : 1;
    this._alfaWidgets = this._alfaWidgets == null ? meta : this._alfaWidgets + (meta - this._alfaWidgets) * (1 - Math.exp(-dts * 16));
    if (this._alfaWidgets < 0.01) { this.cajasWidgets = []; return; }
    const cajas = [];
    ctx.save();
    ctx.globalAlpha *= this._alfaWidgets;
    for (const w of this.escena.widgets) {
      if (w.visible === false) continue;
      const pinta = WIDGETS[w.tipo];
      if (!pinta) continue;
      // WHY: un cuadro con un widget roto no debe tumbar el resto ni dejar el reloj a medias.
      let caja = null;
      try {
        caja = pinta(this, ctx, w, dt);
      } catch (err) {
        console.error(`Widget "${w.id}" (${w.tipo}) omitido:`, err);
      }
      if (caja) cajas.push({ id: w.id, ...caja });
    }
    ctx.restore();
    this.cajasWidgets = cajas;
  }

  /** Datos que puede usar un widget de texto. Añadir aquí es todo lo que hace falta. */
  datos() {
    const ahora = new Date();
    return {
      hora: ahora.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }),
      horaSegundos: ahora.toLocaleTimeString('es'),
      fecha: ahora.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }),
      fechaCorta: ahora.toLocaleDateString('es'),
      dia: String(ahora.getDate()),
      mes: ahora.toLocaleDateString('es', { month: 'long' }),
      anio: String(ahora.getFullYear()),
      cancion: this.cancion?.titulo || '',
      artista: this.cancion?.artista || '',
      fps: String(Math.round(this.fps)),
    };
  }

  escalaWidget(w) {
    return (w.escala || 1) * this.canvasUI.height / 1080;
  }

  sombra(ctx, s) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14 * s;
    ctx.shadowOffsetY = 2 * s;
  }

  _paletaWidget() {
    if (this._palW !== undefined) return this._palW;
    this._palW = null;
    fetch('datos/paleta.json').then((r) => r.ok ? r.json() : null).then((j) => { if (j?.rice) this._palW = j.rice; }).catch(() => {});
    return null;
  }

  _sincronizarMediosLocal() {
    const m = window.__florEstado?.medios;
    if (!m) { if (this._medioLocal) { this.cancion = null; this._medioLocal = false; } return; }
    const cl = `${m.titulo || ''}|${m.artista || ''}`;
    const ahora = performance.now();
    if (cl !== this._medioClave || !this.cancion) {
      this._medioClave = cl;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = `http://cara.localhost/${Date.now()}`;
      this.cancion = { titulo: m.titulo || 'Sonando', artista: m.artista || '', sonando: !!m.sonando, pos: +m.pos || 0, dur: +m.dur || 0, tPos: ahora, portada: img };
      this._medioLocal = true;
    } else if (this._medioLocal && this.cancion) {
      this.cancion.sonando = !!m.sonando;
      if (typeof m.pos === 'number') { this.cancion.pos = m.pos; this.cancion.tPos = ahora; }
      if (typeof m.dur === 'number') this.cancion.dur = m.dur;
    }
  }

  dibujarReloj(ctx, w) {
    const s = this.escalaWidget(w);
    const x = w.x * this.canvasUI.width;
    const y = w.y * this.canvasUI.height;
    const pal = this._paletaWidget();
    const ahora = new Date();
    const hora = ahora.toLocaleTimeString('es', {
      hour: '2-digit', minute: '2-digit', second: w.segundos ? '2-digit' : undefined, hour12: w.formato24 === false,
    });
    const fechaBruta = ahora.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
    const fecha = fechaBruta.charAt(0).toUpperCase() + fechaBruta.slice(1);
    const conFecha = w.fecha !== false;
    const esStudio = w.estilo === 'studio';
    const colTxt = (!w.color || w.color === 'auto') ? (pal?.fg || '#f4f1ea') : w.color;
    const colAc = pal?.ac || '#9bb8ff';
    ctx.save();
    ctx.textBaseline = 'top';
    const pesoH = esStudio ? 600 : 300;
    ctx.font = `${pesoH} ${88 * s}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;
    const anchoHora = ctx.measureText(hora).width;
    ctx.font = `400 ${24 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    const anchoFecha = conFecha ? ctx.measureText(fecha).width : 0;
    const ancho = Math.max(anchoHora, anchoFecha);
    const alto = conFecha ? 132 * s : 96 * s;
    if (esStudio) {
      const bx = x - 22 * s, by = y - 14 * s, bw = ancho + 44 * s, bh = alto + 28 * s;
      ctx.fillStyle = pal?.panel ? `${pal.panel}e0` : 'rgba(16,20,31,0.88)';
      this.rectRedondo(ctx, bx, by, bw, bh, 18 * s);
      ctx.fill();
      ctx.fillStyle = colAc;
      this.rectRedondo(ctx, bx, by + 18 * s, Math.max(3, 4 * s), bh - 36 * s, 3 * s);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = Math.max(1, s);
      this.rectRedondo(ctx, bx + 0.5, by + 0.5, bw - 1, bh - 1, 18 * s);
      ctx.stroke();
    } else if (w.fondo !== false) {
      ctx.fillStyle = typeof w.fondo === 'string' ? w.fondo : (pal?.panel ? `${pal.panel}66` : 'rgba(7,10,20,0.28)');
      this.rectRedondo(ctx, x - 16 * s, y - 10 * s, ancho + 32 * s, alto + 20 * s, 18 * s);
      ctx.fill();
    }
    this.sombra(ctx, s);
    ctx.fillStyle = colTxt;
    ctx.font = `${pesoH} ${88 * s}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(hora, x, y);
    if (conFecha) {
      ctx.fillStyle = esStudio ? (pal?.tenue || colTxt) : colTxt;
      ctx.font = `400 ${24 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(fecha, x + 4 * s, y + 100 * s);
    }
    ctx.restore();
    return { x: w.x, y: w.y, w: ancho / this.canvasUI.width, h: alto / this.canvasUI.height };
  }

  dibujarMusica(ctx, w, dt = 0.016) {
    this._sincronizarMediosLocal();
    const s = this.escalaWidget(w);
    const pal = this._paletaWidget();
    const vivo = this.audio && performance.now() - this.ultimoAudio < 600;
    const sonando = !vivo && this.cancion?.sonando === true;
    const ancho = 440 * s;
    const alto = 128 * s;
    const x = w.x * this.canvasUI.width;
    const y = w.y * this.canvasUI.height;
    const caja = { x: w.x, y: w.y, w: ancho / this.canvasUI.width, h: alto / this.canvasUI.height };
    // WHY: sin canción ni sonido el widget se oculta salvo que el usuario active `siempre: true` o en vista previa.
    if (!this.cancion && !vivo && !w.siempre) return this.mostrarHuecos ? this.dibujarHuecoMusica(ctx, x, y, ancho, alto, s, caja) : caja;

    ctx.save();
    ctx.fillStyle = pal?.panel ? `${pal.panel}dc` : 'rgba(12,14,22,0.82)';
    this.rectRedondo(ctx, x, y, ancho, alto, 18 * s);
    ctx.fill();
    ctx.strokeStyle = pal?.ac ? `${pal.ac}55` : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, 1.2 * s);
    ctx.stroke();
    let texto = x + 18 * s;
    if (w.portada !== false) {
      const portadaOk = this.cancion?.portada?.complete && this.cancion.portada.naturalWidth;
      this.rectRedondo(ctx, x + 16 * s, y + 16 * s, 96 * s, 96 * s, 12 * s);
      if (portadaOk) {
        ctx.save();
        ctx.clip();
        ctx.drawImage(this.cancion.portada, x + 16 * s, y + 16 * s, 96 * s, 96 * s);
        ctx.restore();
      } else {
        ctx.fillStyle = pal?.ac ? `${pal.ac}28` : 'rgba(255,255,255,0.10)';
        ctx.fill();
        ctx.fillStyle = (!w.color || w.color === 'auto') ? (pal?.fg || '#f4f1ea') : w.color;
        ctx.globalAlpha = 0.85;
        ctx.font = `600 ${40 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(this.cancion ? (this.cancion.titulo || '♪').charAt(0).toUpperCase() : '♪', x + 64 * s, y + 65 * s);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
      }
      texto = x + 128 * s;
    }
    const color = (!w.color || w.color === 'auto') ? (pal?.fg || '#f4f1ea') : w.color;
    const colBarra = pal?.ac || color;
    const colOk = pal?.ok || '#9ff0c0';
    const zona = x + ancho - texto - 16 * s;
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;
    ctx.font = `600 ${21 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    this.textoCortado(ctx, this.cancion?.titulo || (vivo ? 'Audio del sistema' : 'Sin reproducción'), texto, y + 16 * s, zona - 22 * s);
    // Punto de estado (sonando / pausa)
    ctx.fillStyle = (sonando || vivo) ? colOk : (pal?.tenue || 'rgba(255,255,255,0.45)');
    ctx.beginPath(); ctx.arc(x + ancho - 22 * s, y + 27 * s, 4.5 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.74;
    ctx.font = `400 ${16 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    this.textoCortado(ctx, this.cancion?.artista || (this.cancion ? (this.cancion.sonando ? 'Reproduciendo' : 'En pausa') : 'Pon música en Spotify o Vivaldi'), texto, y + 44 * s, zona);
    ctx.globalAlpha = 1;
    // Progreso real de GSMTC (cuando hay duracion > 0)
    const dur = this.cancion?.dur || 0;
    if (dur > 0) {
      const elap = this.cancion.sonando ? (performance.now() - (this.cancion.tPos || performance.now())) / 1000 : 0;
      const pos = Math.max(0, Math.min(dur, (this.cancion.pos || 0) + elap));
      const frac = pos / dur;
      const py = y + 70 * s;
      const fmtT = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      this.rectRedondo(ctx, texto, py, zona, 4 * s, 2 * s); ctx.fill();
      ctx.fillStyle = colBarra;
      this.rectRedondo(ctx, texto, py, Math.max(4 * s, zona * frac), 4 * s, 2 * s); ctx.fill();
      ctx.font = `500 ${11 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = pal?.tenue || color; ctx.globalAlpha = 0.85;
      ctx.fillText(fmtT(pos), texto, py + 7 * s);
      ctx.textAlign = 'right'; ctx.fillText(fmtT(dur), texto + zona, py + 7 * s); ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
    if (w.barras !== false) {
      const n = 28;
      const paso = zona / n;
      const k = 1 - Math.exp(-Math.max(0.001, dt) * 14);
      const t = performance.now() * 0.001;
      const altoMax = dur > 0 ? 22 * s : 34 * s;
      for (let i = 0; i < n; i++) {
        let objetivo = 0.04;
        if (vivo) {
          const idx = Math.min(this.audio.length - 1, Math.floor((i / n) * this.audio.length));
          objetivo = Math.min(1, (this.audio[idx] || 0) * 1.15);
        } else if (sonando) {
          const f = i / Math.max(1, n - 1), env = Math.sin(f * Math.PI);
          objetivo = Math.max(0.08, Math.min(0.9, (0.4 + 0.28 * Math.sin(t * 4.4 + i * 0.55) + 0.2 * Math.sin(t * 7.5 - i * 0.9)) * (0.45 + 0.55 * env)));
        }
        this.barrasSuave[i] += (objetivo - (this.barrasSuave[i] ?? 0.04)) * k;
        const v = this.barrasSuave[i];
        const h = Math.max(2 * s, v * altoMax);
        ctx.fillStyle = colBarra;
        ctx.globalAlpha = 0.55 + v * 0.45;
        ctx.fillRect(texto + i * paso, y + 114 * s - h, Math.max(1.5, paso * 0.62), h);
      }
    }
    ctx.restore();
    return caja;
  }

  dibujarHuecoMusica(ctx, x, y, ancho, alto, s, caja) {
    ctx.save();
    ctx.setLineDash([6 * s, 6 * s]);
    ctx.strokeStyle = 'rgba(217,194,138,0.6)';
    ctx.lineWidth = 1.5 * s;
    this.rectRedondo(ctx, x, y, ancho, alto, 18 * s);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(233,236,245,0.75)';
    ctx.font = `400 ${18 * s}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText('Aquí aparece la canción que suena', x + 20 * s, y + alto / 2);
    ctx.restore();
    return caja;
  }

  rectRedondo(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  textoCortado(ctx, texto, x, y, max) {
    let t = texto;
    while (t.length > 1 && ctx.measureText(t).width > max) t = t.slice(0, -2);
    ctx.fillText(t === texto ? t : t + '…', x, y);
  }

  // ---------------------------------------------------------------------------
  // Datos del sistema (el host los entrega con la API compatible con Lively)
  // ---------------------------------------------------------------------------

  setCancion(json) {
    let d = null;
    try { d = json ? JSON.parse(json) : null; } catch { d = null; }
    const titulo = d && String(d.Title || '').trim();
    if (!titulo) { this.cancion = null; return; }
    const thumb = d.Thumbnail ? String(d.Thumbnail) : '';
    let portada = this.cancion && this.cancion.thumb === thumb ? this.cancion.portada : null;
    if (!portada && thumb) {
      portada = new Image();
      portada.src = thumb.startsWith('data:') ? thumb : 'data:image/png;base64,' + thumb;
    }
    this.cancion = { titulo, artista: String(d.Artist || d.AlbumArtist || '').trim(), thumb, portada };
  }

  setAudio(bins) {
    if (!bins || !bins.length) return;
    this.audio = bins;
    this.ultimoAudio = performance.now();
  }

  getStatus() {
    return {
      webgl: !!this.gl,
      fps: Math.round(this.fps),
      escalaGL: this.escalaGL || 1,
      resolucionGL: [this.canvasGL.width, this.canvasGL.height],
      modoActivo: this.modoActivo,
      capas: this.escena.capas.length,
      lunas: (this.escena.lunas || []).length,
      widgets: this.escena.widgets.length,
      cancion: this.cancion?.titulo || null,
      visual: this.visual,
    };
  }
}

// ---------------------------------------------------------------------------
// Widgets de casa. Se registran por la misma puerta que uno de fuera.
// ---------------------------------------------------------------------------

registrarWidget('reloj', (motor, ctx, w) => motor.dibujarReloj(ctx, w));
registrarWidget('musica', (motor, ctx, w) => motor.dibujarMusica(ctx, w));

/**
 * Widget de texto: se define con datos, sin escribir código.
 *
 *   { id, tipo: 'texto', x, y, escala, color,
 *     lineas: ['{hora}', '{fecha}'],        // {campo} se sustituye por motor.datos()
 *     tamanos: [88, 24],                    // px a 1080p, uno por línea (opcional)
 *     pesos: [300, 400],                    // grosor por línea (opcional)
 *     alineado: 'left' | 'center' | 'right',
 *     fondo: 'rgba(7,10,20,0.46)' }         // opcional, caja detrás
 *
 * Con esto se cubren relojes distintos, contadores, frases y etiquetas sin tocar el motor.
 * Lo que NO puede es dibujar formas ni animarse por su cuenta: para eso hace falta registrar
 * un widget propio con `registrarWidget`.
 */
registrarWidget('texto', (motor, ctx, w) => {
  const s = motor.escalaWidget(w);
  const datos = motor.datos();
  const lineas = (Array.isArray(w.lineas) ? w.lineas : [String(w.lineas ?? '')])
    .map((t) => String(t).replace(/\{(\w+)\}/g, (_, k) => datos[k] ?? ''));
  const tamanos = w.tamanos || lineas.map((_, i) => (i === 0 ? 64 : 24));
  const pesos = w.pesos || lineas.map((_, i) => (i === 0 ? 300 : 400));
  const fuente = (i) => `${pesos[i] ?? 400} ${(tamanos[i] ?? 24) * s}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;

  let ancho = 0, alto = 0;
  lineas.forEach((t, i) => {
    ctx.font = fuente(i);
    ancho = Math.max(ancho, ctx.measureText(t).width);
    alto += (tamanos[i] ?? 24) * 1.25 * s;
  });

  const x = w.x * motor.canvasUI.width;
  const y = w.y * motor.canvasUI.height;
  ctx.save();
  if (w.fondo) {
    ctx.fillStyle = w.fondo;
    motor.rectRedondo(ctx, x - 14 * s, y - 10 * s, ancho + 28 * s, alto + 20 * s, 16 * s);
    ctx.fill();
  }
  motor.sombra(ctx, s);
  ctx.fillStyle = w.color || '#f4f1ea';
  ctx.textBaseline = 'top';
  ctx.textAlign = w.alineado || 'left';
  const dx = w.alineado === 'center' ? ancho / 2 : w.alineado === 'right' ? ancho : 0;
  let cursor = y;
  lineas.forEach((t, i) => {
    ctx.font = fuente(i);
    ctx.fillText(t, x + dx, cursor);
    cursor += (tamanos[i] ?? 24) * 1.25 * s;
  });
  ctx.restore();
  return { x: w.x, y: w.y, w: ancho / motor.canvasUI.width, h: alto / motor.canvasUI.height };
});

/**
 * HUD (fase 2, 2026-09-24): reloj y datos en un marco biselado a 45° con retícula, al estilo del
 * documento de especificaciones. Auto-reveal: con el cursor lejos se pliega a sus cuatro esquinas;
 * al acercarse, se despliega. `fijo: true` lo deja siempre abierto.
 *   { id, tipo: 'hud', x, y, escala, color: '#9fe8ff', fijo: false }
 */
registrarWidget('hud', (motor, ctx, w, dt = 0.016) => {
  const s = motor.escalaWidget(w);
  const W = motor.canvasUI.width;
  const H = motor.canvasUI.height;
  const x = w.x * W;
  const y = w.y * H;
  const ancho = 400 * s;
  const alto = 138 * s;
  const b = 16 * s;                                   // bisel de las esquinas
  const mx = motor.mouse[0] * W;
  const my = motor.mouse[1] * H;
  const lejos = Math.hypot(Math.max(x - mx, 0, mx - x - ancho), Math.max(y - my, 0, my - y - alto));
  const abierto = w.fijo || motor.mostrarHuecos || lejos < 180 * s;
  // WHY guardado en el widget y suavizado: abrir y cerrar de golpe parpadea al rozar el borde.
  w._abierto = (w._abierto ?? 0) + ((abierto ? 1 : 0) - (w._abierto ?? 0)) * (1 - Math.exp(-dt * 8));
  const r = w._abierto;
  const color = w.color || '#9fe8ff';
  const esquina = (px, py, sx, sy) => {             // escuadra biselada, siempre visible
    ctx.beginPath();
    ctx.moveTo(px + sx * (b + 26 * s), py);
    ctx.lineTo(px + sx * b, py);
    ctx.lineTo(px, py + sy * b);
    ctx.lineTo(px, py + sy * (b + 26 * s));
    ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.shadowColor = color;
  ctx.shadowBlur = 8 * s * r;
  ctx.globalAlpha = 0.35 + 0.65 * r;
  esquina(x, y, 1, 1);
  esquina(x + ancho, y, -1, 1);
  esquina(x, y + alto, 1, -1);
  esquina(x + ancho, y + alto, -1, -1);
  if (r > 0.02) {
    ctx.globalAlpha = r;
    ctx.shadowBlur = 0;
    ctx.beginPath();                                  // panel biselado
    ctx.moveTo(x + b, y); ctx.lineTo(x + ancho - b, y); ctx.lineTo(x + ancho, y + b);
    ctx.lineTo(x + ancho, y + alto - b); ctx.lineTo(x + ancho - b, y + alto); ctx.lineTo(x + b, y + alto);
    ctx.lineTo(x, y + alto - b); ctx.lineTo(x, y + b); ctx.closePath();
    ctx.fillStyle = 'rgba(5,8,16,0.42)';
    ctx.fill();
    ctx.globalAlpha = r * 0.25;                       // retícula
    for (let gx = x + 20 * s; gx < x + ancho; gx += 20 * s) ctx.fillRect(gx, y + alto - 12 * s, 1, 4 * s);
    ctx.fillRect(x + 12 * s, y + alto - 18 * s, ancho - 24 * s, 1);
    ctx.globalAlpha = r;
    const ahora = new Date();
    const hora = ahora.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    const fecha = ahora.toLocaleDateString('es', { weekday: 'short', day: '2-digit', month: 'short' }).toUpperCase();
    ctx.fillStyle = color;
    ctx.textBaseline = 'top';
    ctx.font = `300 ${64 * s}px "Cascadia Code", "Segoe UI Mono", Consolas, monospace`;
    ctx.fillText(hora, x + 22 * s, y + 18 * s);
    ctx.font = `400 ${15 * s}px "Cascadia Code", Consolas, monospace`;
    ctx.fillText(fecha, x + 26 * s, y + 92 * s);
    // micro-detalles: segundos en barra, fps y la canción si suena
    const seg = ahora.getSeconds() / 60;
    ctx.fillRect(x + ancho - 150 * s, y + 30 * s, 120 * s * seg, 3 * s);
    ctx.globalAlpha = r * 0.7;
    ctx.fillText(`SEG ${String(ahora.getSeconds()).padStart(2, '0')}  FPS ${String(Math.round(motor.fps)).padStart(3, '0')}`,
      x + ancho - 150 * s, y + 42 * s);
    if (motor.cancion?.titulo) ctx.fillText(`♪ ${motor.cancion.titulo}`.slice(0, 28), x + ancho - 150 * s, y + 64 * s);
  }
  ctx.restore();
  return { x: w.x, y: w.y, w: ancho / W, h: alto / H };
});

// ---------------------------------------------------------------------------
// Marco florido (fase 2, 2026-09-24). La idea es del usuario: el borde de su launcher
// (launcher/.../ui/BordeAdo.kt, marcoFlorido), portado al fondo de escritorio.
//
// Un marco de pantalla COMPUESTO, no un patrón: el peso en las cuatro esquinas, una corona de lunas
// arriba en el centro, tres filetes siguiendo el contorno y un jardín de anémonas de tres tamaños y
// tres tonos que florece en oleada. Cada flor abre en un cuarto del ciclo y cierra en la mitad: así
// florece en vez de latir. Los colores salen de la propia lámina (su tono más vivo, sus oscuros y
// sus claros), igual que en el launcher salen del tema: cada fondo tiene su borde.
//   { id, tipo: "marco", oleada: "arriba" | "abajo" | "izquierda", tono?: "#rrggbb" }
// WHY en un lienzo aparte a 15 cuadros/s: son ~50 flores y ~100 hojas, y la floración es lenta;
// redibujarlas en cada cuadro del fondo gastaría CPU para nada.
// ---------------------------------------------------------------------------

const az = (s) => { const x = Math.sin(s * 127.1) * 43758.545; return x - Math.floor(x); };
const mezclar = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgba = (c, al = 1) => `rgba(${c[0]},${c[1]},${c[2]},${al})`;

/** La curva de floración del launcher: abre en un cuarto, se sostiene y cierra en la mitad. */
function abrirFlor(reloj, fase) {
  const f = (((reloj - fase * 0.62) % 1) + 1) % 1;
  return f < 0.24 ? f / 0.24 : f < 0.5 ? 1 : Math.max(0, 1 - (f - 0.5) / 0.5);
}

/** El contorno: rectángulo redondeado recorrido desde el centro de arriba en sentido horario. */
function contornoMarco(W, H, m, r) {
  const cx = W / 2;
  const tramos = [];
  const recta = (a, b) => tramos.push({ recta: true, a, b, largo: Math.hypot(b[0] - a[0], b[1] - a[1]) });
  const arco = (c, a0, a1) => tramos.push({ recta: false, c, a0, a1, largo: Math.abs(a1 - a0) * r });
  recta([cx, m], [W - m - r, m]);
  arco([W - m - r, m + r], -Math.PI / 2, 0);
  recta([W - m, m + r], [W - m, H - m - r]);
  arco([W - m - r, H - m - r], 0, Math.PI / 2);
  recta([W - m - r, H - m], [m + r, H - m]);
  arco([m + r, H - m - r], Math.PI / 2, Math.PI);
  recta([m, H - m - r], [m, m + r]);
  arco([m + r, m + r], Math.PI, Math.PI * 1.5);
  recta([m + r, m], [cx, m]);
  const total = tramos.reduce((s, t) => s + t.largo, 0);
  const esquinas = [];
  let visto = 0;
  for (const t of tramos) { if (!t.recta) esquinas.push((visto + t.largo / 2) / total); visto += t.largo; }
  const punto = (u) => {
    let d = (((u % 1) + 1) % 1) * total;
    for (const t of tramos) {
      if (d <= t.largo) {
        const f = t.largo ? d / t.largo : 0;
        if (t.recta) return [t.a[0] + (t.b[0] - t.a[0]) * f, t.a[1] + (t.b[1] - t.a[1]) * f];
        const ang = t.a0 + (t.a1 - t.a0) * f;
        return [t.c[0] + Math.cos(ang) * r, t.c[1] + Math.sin(ang) * r];
      }
      d -= t.largo;
    }
    return [cx, m];
  };
  // normal hacia dentro: la perpendicular a la tangente que mira al centro de la pantalla
  const dentro = (u) => {
    const p = punto(u), q = punto(u + 0.0005);
    let n = [-(q[1] - p[1]), q[0] - p[0]];
    const l = Math.hypot(n[0], n[1]) || 1;
    n = [n[0] / l, n[1] / l];
    return n[0] * (W / 2 - p[0]) + n[1] * (H / 2 - p[1]) > 0 ? n : [-n[0], -n[1]];
  };
  return { punto, dentro, esquinas };
}

/** Dónde va cada cosa, una vez: siete flores por esquina y unas pocas en los lados y junto a la corona. */
function sembrarMarco(esquinas) {
  const flores = [], hojas = [], minis = [];
  const siembra = (centro, cuantas, radio, idx) => {
    for (let k = 0; k < cuantas; k++) {
      const s = az(centro * 97 + k * 13 + idx);
      const d = (k / cuantas - 0.5) * 2 * radio + (s - 0.5) * radio * 0.35;
      const u = (((centro + d) % 1) + 1) % 1;
      flores.push({ u, esc: k % 5 === 0 ? 0.95 + s * 0.25 : k % 3 === 0 ? 0.62 + s * 0.2 : 0.34 + s * 0.22,
        tono: k % 3, hondo: 0.35 + s * 0.75 });
      hojas.push({ u: (u + 0.008) % 1, esc: 0.4 + s * 0.7, giro: s * 6.28, hondo: 0.2 + s * 1.5, oscura: k % 2 === 0 });
      hojas.push({ u: (u - 0.009 + 1) % 1, esc: 0.35 + s * 0.6, giro: s * 4.4 + 2, hondo: 0.15 + s * 1.2, oscura: k % 3 === 0 });
      if (k % 2 === 0) minis.push({ u: (u + 0.004) % 1, esc: 0.3 + s * 0.25, hondo: 0.9 + s * 1.1 });
    }
  };
  esquinas.forEach((c, i) => siembra(c, 7, 0.03, i));
  // en mitad de cada lado, entre dos esquinas
  esquinas.forEach((c, i) => {
    const sig = esquinas[(i + 1) % 4] + (i === 3 ? 1 : 0);
    siembra(((c + sig) / 2) % 1, 2, 0.012, i + 9);
  });
  [0.015, 0.985].forEach((c, i) => siembra(c, 2, 0.008, i + 20));   // junto a la corona
  flores.sort((a, b) => a.esc - b.esc);        // las grandes al final: van delante
  return { flores, hojas, minis };
}

/** La paleta del marco, compuesta con la de la lámina: sus oscuros, sus claros y su tono más vivo. */
function paletaMarco(motor, tonoHex) {
  let hondo = [27, 20, 32], luz = [247, 240, 224], tono = [221, 148, 101];
  const m = motor.muestra;
  if (m) {
    const px = [];
    for (let i = 0; i < m.datos.length; i += 4) px.push([m.datos[i], m.datos[i + 1], m.datos[i + 2]]);
    const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    const media = (a) => [0, 1, 2].map((k) => Math.round(a.reduce((s, c) => s + c[k], 0) / a.length));
    px.sort((a, b) => lum(a) - lum(b));
    const n = Math.max(1, Math.floor(px.length * 0.1));
    hondo = media(px.slice(0, n));
    luz = media(px.slice(-n));
    const viveza = (c) => { const mx = Math.max(...c), mn = Math.min(...c); return mx ? ((mx - mn) / 255) * (mx / 255) : 0; };
    tono = media([...px].sort((a, b) => viveza(b) - viveza(a)).slice(0, Math.max(1, Math.floor(px.length * 0.05))));
  }
  if (tonoHex) tono = [1, 3, 5].map((i) => parseInt(tonoHex.slice(i, i + 2), 16));
  return { fronda: mezclar(hondo, tono, 0.2), fronda2: mezclar(hondo, tono, 0.36), tallo: mezclar(hondo, tono, 0.52),
    t1: tono, t2: mezclar(tono, luz, 0.44), t3: mezclar(tono, luz, 0.84),
    corazon: mezclar(tono, [255, 214, 130], 0.6), linea: mezclar(tono, luz, 0.72) };
}

function petaloMarco(c, x, y, tam, ang, relleno) {
  c.save(); c.translate(x, y); c.rotate(ang);
  c.beginPath(); c.moveTo(0, -tam);
  c.quadraticCurveTo(tam * 0.95, -tam * 0.1, 0, tam * 0.6);
  c.quadraticCurveTo(-tam * 0.95, -tam * 0.1, 0, -tam);
  c.fillStyle = relleno; c.fill(); c.restore();
}

function hojaMarco(c, x, y, tam, ang, relleno) {
  c.save(); c.translate(x, y); c.rotate(ang);
  c.beginPath(); c.moveTo(0, -tam);
  c.quadraticCurveTo(tam * 0.55, 0, 0, tam * 0.9);
  c.quadraticCurveTo(-tam * 0.55, 0, 0, -tam);
  c.fillStyle = relleno; c.fill(); c.restore();
}

/** La anémona: seis pétalos; la corona de dentro solo pasada la mitad y los estambres al final. */
function florMarco(c, x, y, r, ap, pal, tono) {
  if (ap <= 0.02) return;
  const ab = Math.max(0, (ap - 0.14) / 0.86);
  if (ab < 0.12) { petaloMarco(c, x, y, r * 0.42, 0.3, rgba(pal.fronda2)); return; }   // capullo
  for (let k = 0; k < 6; k++) {
    const a = k * 1.047 + (1 - ab) * 0.6, d = r * 0.42 * ab;
    petaloMarco(c, x + Math.cos(a - 1.571) * d, y + Math.sin(a - 1.571) * d, r * 0.68 * (0.28 + 0.72 * ab), a, rgba(tono));
  }
  const dentro = Math.max(0, (ab - 0.45) / 0.55);
  if (dentro > 0.05) {
    for (let k = 0; k < 5; k++) {
      const a = k * 1.257 + 0.6, d = r * 0.24 * dentro;
      petaloMarco(c, x + Math.cos(a - 1.571) * d, y + Math.sin(a - 1.571) * d, r * 0.34 * dentro, a,
        rgba(mezclar(tono, pal.linea, 0.35)));
    }
  }
  c.beginPath(); c.arc(x, y, r * 0.2 * ap, 0, Math.PI * 2); c.fillStyle = rgba(pal.corazon); c.fill();
  if (ap > 0.5 && r > 10) {
    const e = (ap - 0.5) / 0.5;
    c.strokeStyle = rgba(pal.corazon);
    c.lineWidth = Math.max(0.6, r * 0.05);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.257 + 0.2;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * r * 0.34 * e, y + Math.sin(a) * r * 0.34 * e); c.stroke();
    }
  }
}

function pintarMarco(est, tiempo, oleada) {
  const { lienzo, W, H, s, guia, jardin, pal, m, r } = est;
  const c = lienzo.getContext('2d');
  c.clearRect(0, 0, W, H);
  const reloj = tiempo / 14;                         // una floración cada 14 s
  const fase = (u, p) => (oleada === 'abajo' ? Math.abs(u - 0.5) * 2 : oleada === 'izquierda' ? p[0] / W : Math.min(u, 1 - u) * 2);
  // la verja: tres filetes siguiendo el contorno (es lo que hace que se lea como marco)
  [[0, 1.3, 0.9], [3.2, 0.6, 0.42], [6.2, 0.5, 0.25]].forEach(([o, lw, al]) => {
    const oo = o * s;
    c.beginPath();
    c.roundRect(m + oo, m + oo, W - 2 * (m + oo), H - 2 * (m + oo), Math.max(2, r - oo));
    c.strokeStyle = rgba(pal.linea, al);
    c.lineWidth = lw * 1.6 * s;
    c.stroke();
  });
  const k = 1.7 * s;                                 // dp del launcher -> px del escritorio
  for (const h of jardin.hojas) {
    const p = guia.punto(h.u), n = guia.dentro(h.u), d = (4 + h.hondo * 10) * k;
    hojaMarco(c, p[0] + n[0] * d, p[1] + n[1] * d, (4 + h.esc * 7) * k, h.giro, rgba(h.oscura ? pal.fronda : pal.fronda2));
  }
  for (const f of jardin.flores) {
    const p = guia.punto(f.u), n = guia.dentro(f.u), d = (5 + f.hondo * 9) * k;
    const q = [p[0] + n[0] * d, p[1] + n[1] * d];
    c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]);
    c.strokeStyle = rgba(pal.tallo, 0.8); c.lineWidth = 1.2 * s; c.stroke();
    florMarco(c, q[0], q[1], (5 + 11 * f.esc) * k, abrirFlor(reloj, fase(f.u, q)), pal, [pal.t1, pal.t2, pal.t3][f.tono]);
  }
  for (const mi of jardin.minis) {
    const p = guia.punto(mi.u), n = guia.dentro(mi.u), d = mi.hondo * 8 * k, ap = abrirFlor(reloj, fase(mi.u, p) + 0.08);
    if (ap <= 0.05) continue;
    const x = p[0] + n[0] * d, y = p[1] + n[1] * d, rr = (3 + mi.esc * 6) * k;
    for (let j = 0; j < 5; j++) {
      const a = j * 1.257;
      petaloMarco(c, x + Math.cos(a - 1.571) * rr * 0.3 * ap, y + Math.sin(a - 1.571) * rr * 0.3 * ap, rr * 0.5 * ap, a, rgba(pal.t3));
    }
  }
  // la corona: una banda de lunas arriba en el centro, que se llenan de izquierda a derecha con la floración
  const lunas = 7, ancho = Math.min(W * 0.3, 320 * s), alto = 26 * s, rl = 6 * s, prog = abrirFlor(reloj, 0);
  for (let i = 0; i < lunas; i++) {
    const t = (i + 0.5) / lunas;
    const lx = W / 2 - ancho / 2 + t * ancho, ly = m + 6 * s + alto - Math.sin(t * Math.PI) * alto;
    c.beginPath(); c.arc(lx, ly, rl, 0, Math.PI * 2); c.fillStyle = rgba(pal.fronda2); c.fill();
    const llena = Math.min(1, Math.max(0, prog * lunas - i));
    if (llena > 0.01) {
      c.save(); c.beginPath(); c.arc(lx, ly, rl, 0, Math.PI * 2); c.clip();
      c.fillStyle = rgba(pal.corazon); c.fillRect(lx - rl, ly - rl, 2 * rl * llena, 2 * rl); c.restore();
    }
    c.beginPath(); c.arc(lx, ly, rl, 0, Math.PI * 2); c.strokeStyle = rgba(pal.linea); c.lineWidth = 1.2 * s; c.stroke();
  }
}

/** Punto (x, y) a lo largo del perímetro redondeado (u en 0..1) para cometas de luz sedosos en el marco. */
function puntoContornoRect(W, H, m, r, u) {
  const uu = ((u % 1) + 1) % 1;
  const tw = Math.max(1, W - 2 * m - 2 * r);
  const th = Math.max(1, H - 2 * m - 2 * r);
  const arc = 0.5 * Math.PI * r;
  const per = 2 * (tw + th) + 4 * arc;
  let d = uu * per;
  if (d < tw) return [m + r + d, m];
  d -= tw;
  if (d < arc) { const a = -Math.PI / 2 + d / r; return [W - m - r + Math.cos(a) * r, m + r + Math.sin(a) * r]; }
  d -= arc;
  if (d < th) return [W - m, m + r + d];
  d -= th;
  if (d < arc) { const a = d / r; return [W - m - r + Math.cos(a) * r, H - m - r + Math.sin(a) * r]; }
  d -= arc;
  if (d < tw) return [W - m - r - d, H - m];
  d -= tw;
  if (d < arc) { const a = Math.PI / 2 + d / r; return [m + r + Math.cos(a) * r, H - m - r + Math.sin(a) * r]; }
  d -= arc;
  if (d < th) return [m, H - m - r - d];
  d -= th;
  const a = Math.PI + d / r;
  return [m + r + Math.cos(a) * r, m + r + Math.sin(a) * r];
}

/** Cometa de luz sedosa recorriendo el perímetro redondeado del marco (cabeza brillante + cola en degradado). */
function trazarCometaBorde(c, W, H, m, r, uCabeza, largoU, dir, col, s, alfa, ahorro) {
  const pasos = 18;
  const [hx, hy] = puntoContornoRect(W, H, m, r, uCabeza);
  const [tx, ty] = puntoContornoRect(W, H, m, r, uCabeza - dir * largoU);
  c.save();
  c.globalCompositeOperation = 'lighter';
  const g = c.createLinearGradient(tx, ty, hx, hy);
  g.addColorStop(0, col + '00');
  g.addColorStop(0.65, col + '99');
  g.addColorStop(1, '#ffffffea');
  c.strokeStyle = g;
  c.lineWidth = Math.max(1.8, 2.6 * s);
  c.lineCap = 'round';
  c.globalAlpha = alfa;
  if (!ahorro) { c.shadowColor = col; c.shadowBlur = 10 * s; }
  c.beginPath();
  for (let k = 0; k <= pasos; k++) {
    const [px, py] = puntoContornoRect(W, H, m, r, uCabeza - dir * largoU * (1 - k / pasos));
    if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
  }
  c.stroke();
  // Cabeza especular suave
  c.shadowBlur = 0;
  const rg = c.createRadialGradient(hx, hy, 0, hx, hy, 7 * s);
  rg.addColorStop(0, 'rgba(255,255,255,0.95)');
  rg.addColorStop(0.35, col + 'bb');
  rg.addColorStop(1, col + '00');
  c.fillStyle = rg;
  c.beginPath();
  c.arc(hx, hy, 7 * s, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function pintarMarcoVariante(est, tiempo, variante, palRice, motor) {
  const { W, H, s } = est;
  const c = est.lienzo.getContext('2d');
  c.clearRect(0, 0, W, H);
  const ac = palRice?.ac || '#ff7e79';
  const ac2 = palRice?.ac2 || '#1bd5b0';
  const m = 14 * s, r = 24 * s;
  const bajo = motor?.espectro ? motor.espectro.bajo : 0;
  const viento = motor ? motor.viento : 1;
  const ahorro = motor?.modoActivo === 'ahorro';
  const curX = motor ? motor.mouseSuave[0] * W : W * 0.5;
  const curY = motor ? motor.mouseSuave[1] * H : H * 0.5;

  c.save();
  // Marco base fino con degradado vivo entre acento 1 y acento 2
  const shift = 0.5 + 0.16 * Math.sin(tiempo * 0.45);
  const gr = c.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, ac + '8c');
  gr.addColorStop(shift, 'rgba(255,255,255,0.16)');
  gr.addColorStop(1, ac2 + '8c');
  c.strokeStyle = gr;
  c.lineWidth = Math.max(1.2, (1.6 + bajo * 0.7) * s);
  c.beginPath();
  c.roundRect(m, m, W - 2 * m, H - 2 * m, r);
  c.stroke();

  // Sub-marco interior hairline ultra-fino para sensación de cristal en profundidad
  const m2 = m + 5.5 * s;
  c.strokeStyle = 'rgba(255,255,255,0.055)';
  c.lineWidth = Math.max(0.8, s);
  c.beginPath();
  c.roundRect(m2, m2, W - 2 * m2, H - 2 * m2, Math.max(8, r - 5 * s));
  c.stroke();

  if (variante === 'studio') {
    // 2 cometas luminosos opuestos recorriendo el perímetro redondeado del marco
    const vel = 0.068 + bajo * 0.035;
    trazarCometaBorde(c, W, H, m, r, tiempo * vel, 0.075 + bajo * 0.025, 1, ac, s, 0.88, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.5 - tiempo * vel * 0.82, 0.062 + bajo * 0.02, -1, ac2, s, 0.78, ahorro);

    // Muescas centrales sutiles arriba/abajo que respiran con el ritmo del bajo
    const muesca = (22 + 12 * Math.sin(tiempo * 1.1) + 24 * bajo) * s;
    c.save();
    c.lineCap = 'round';
    c.lineWidth = Math.max(1.5, 2.0 * s);
    c.strokeStyle = ac + '99';
    c.beginPath();
    c.moveTo(W * 0.5 - muesca, m); c.lineTo(W * 0.5 + muesca, m);
    c.moveTo(W * 0.5 - muesca * 0.75, H - m); c.lineTo(W * 0.5 + muesca * 0.75, H - m);
    c.stroke();
    c.restore();

    // Esquinas luminosas cristalinas: respiran suave y brillan más al acercar el cursor
    const esquinas = [[m, m, 1, 1, ac], [W - m, m, -1, 1, ac2], [m, H - m, 1, -1, ac2], [W - m, H - m, -1, -1, ac]];
    for (let idx = 0; idx < esquinas.length; idx++) {
      const [ex, ey, dx, dy, colE] = esquinas[idx];
      const prox = Math.max(0, 1 - Math.hypot(curX - ex, curY - ey) / (Math.min(W, H) * 0.38));
      const resp = 0.5 + 0.5 * Math.sin(tiempo * 1.25 + idx * 1.57);
      const L = (40 + 7 * resp + 14 * prox + 10 * bajo) * s;
      c.save();
      c.strokeStyle = colE;
      c.lineWidth = Math.max(2, (2.6 + prox * 1.1 + bajo * 0.8) * s);
      c.lineCap = 'round';
      if (!ahorro) { c.shadowColor = colE; c.shadowBlur = (8 + 10 * prox + 8 * bajo) * s; }
      c.beginPath();
      c.moveTo(ex, ey + dy * L); c.lineTo(ex, ey + dy * r);
      c.quadraticCurveTo(ex, ey, ex + dx * r, ey); c.lineTo(ex + dx * L, ey);
      c.stroke();
      // Punto de luz fino interior en la curva de cada esquina
      c.shadowBlur = 0;
      c.fillStyle = '#ffffffcc';
      c.globalAlpha = 0.35 + 0.45 * prox + 0.2 * resp;
      c.beginPath();
      c.arc(ex + dx * (r * 0.44), ey + dy * (r * 0.44), (1.7 + prox * 1.1) * s, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  } else if (variante === 'alas') {
    // Cometas carmesí/acento recorriendo el marco entre las alas de esquina
    const vel = 0.08 + bajo * 0.04;
    trazarCometaBorde(c, W, H, m, r, tiempo * vel, 0.085, 1, ac, s, 0.92, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.5 + tiempo * vel, 0.085, 1, ac2, s, 0.82, ahorro);

    // Hojas afiladas estilo Ronova acopladas a la brisa común (viento) y el bajo, con chispas en las puntas
    const pulso = 0.92 + 0.08 * Math.sin(tiempo * 1.4) + bajo * 0.12;
    const esquinas = [[m + 18 * s, m + 18 * s, 0.78], [W - m - 18 * s, m + 18 * s, 2.36], [m + 18 * s, H - m - 18 * s, -0.78], [W - m - 18 * s, H - m - 18 * s, -2.36]];
    for (let idx = 0; idx < esquinas.length; idx++) {
      const [cx, cy, ang0] = esquinas[idx];
      const prox = Math.max(0, 1 - Math.hypot(curX - cx, curY - cy) / (Math.min(W, H) * 0.36));
      for (const [da, len, col] of [[-0.44, 46, ac], [0, 62, ac], [0.44, 40, ac2]]) {
        c.save();
        c.translate(cx, cy);
        const mece = Math.sin(tiempo * 1.15 + da * 3 + idx) * (0.045 + 0.025 * viento) + (viento - 0.9) * 0.04;
        c.rotate(ang0 + da + mece);
        const L = len * s * (pulso + prox * 0.14), an = L * 0.25;
        if (!ahorro) { c.shadowColor = col; c.shadowBlur = (10 + prox * 8) * s; }
        const g = c.createLinearGradient(0, 0, L, 0);
        g.addColorStop(0, col + '33'); g.addColorStop(0.48, col + 'dd'); g.addColorStop(0.85, '#ff9c94ee'); g.addColorStop(1, '#ffffffea');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(L * 0.45, -an, L, 0);
        c.quadraticCurveTo(L * 0.45, an, 0, 0);
        c.fill();
        // Nervio luminoso central
        c.shadowBlur = 0;
        c.strokeStyle = 'rgba(255,240,235,0.75)';
        c.lineWidth = Math.max(0.7, 0.9 * s);
        c.beginPath();
        c.moveTo(L * 0.12, 0); c.lineTo(L * 0.88, 0);
        c.stroke();
        c.restore();
      }
      // Chispas de brasa desprendiéndose suavemente desde cada esquina
      if (!ahorro) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 3; k++) {
          const fase = (tiempo * (0.34 + k * 0.11) + idx * 0.27 + k * 0.37) % 1;
          const dist = (28 + fase * 54) * s;
          const ang = ang0 + (k - 1) * 0.36 + Math.sin(tiempo * 2 + k * 4) * 0.14;
          const sx = cx + Math.cos(ang) * dist, sy = cy + Math.sin(ang) * dist;
          const al = Math.sin(Math.PI * fase) * 0.78;
          c.globalAlpha = al;
          c.fillStyle = k === 1 ? '#ffffff' : ac;
          c.beginPath();
          c.arc(sx, sy, (1.4 + (1 - fase) * 1.4) * s, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      }
    }
  } else if (variante === 'cyber') {
    // Marco HUD táctico con chaflanes a 45°, marcas de telemetría y barrido escáner en laterales
    const ch = 28 * s;
    c.clearRect(0, 0, W, H);
    const oct = (pad, cut) => {
      c.beginPath();
      c.moveTo(pad + cut, pad); c.lineTo(W - pad - cut, pad); c.lineTo(W - pad, pad + cut);
      c.lineTo(W - pad, H - pad - cut); c.lineTo(W - pad - cut, H - pad); c.lineTo(pad + cut, H - pad);
      c.lineTo(pad, H - pad - cut); c.lineTo(pad, pad + cut); c.closePath();
    };
    c.strokeStyle = ac + '66'; c.lineWidth = Math.max(1.2, 1.5 * s); oct(m, ch); c.stroke();
    c.strokeStyle = ac2 + '33'; c.lineWidth = Math.max(0.8, s); oct(m + 6 * s, ch - 3 * s); c.stroke();
    // Esquinas tácticas dobles + ticks de telemetría
    const esqC = [[m, m, 1, 1, ac], [W - m, m, -1, 1, ac2], [m, H - m, 1, -1, ac2], [W - m, H - m, -1, -1, ac]];
    for (let i = 0; i < 4; i++) {
      const [ex, ey, dx, dy, colE] = esqC[i];
      const prox = Math.max(0, 1 - Math.hypot(curX - ex, curY - ey) / (Math.min(W, H) * 0.35));
      const L = (58 + 14 * prox + 10 * bajo) * s;
      c.save();
      c.strokeStyle = colE; c.lineWidth = Math.max(2, (2.6 + prox) * s);
      if (!ahorro) { c.shadowColor = colE; c.shadowBlur = (9 + 8 * prox) * s; }
      c.beginPath();
      c.moveTo(ex, ey + dy * L); c.lineTo(ex, ey + dy * ch);
      c.lineTo(ex + dx * ch, ey); c.lineTo(ex + dx * L, ey);
      c.stroke();
      // Barras de telemetría cerca del chaflán
      c.shadowBlur = 0; c.fillStyle = colE;
      for (let t = 0; t < 4; t++) {
        c.globalAlpha = 0.32 + 0.65 * Math.abs(Math.sin(tiempo * 2.2 + t * 0.9 + i));
        c.fillRect(ex + dx * (L + (8 + t * 7) * s) - (dx < 0 ? 4 * s : 0), ey + dy * 4 * s - (dy < 0 ? 3 * s : 0), 4 * s, 3 * s);
      }
      c.restore();
    }
    // Haz escáner vertical en ambos bordes laterales
    const sy = m + ch + ((tiempo * 0.22) % 1) * (H - 2 * (m + ch));
    const sy2 = H - m - ch - ((tiempo * 0.22 + 0.5) % 1) * (H - 2 * (m + ch));
    for (const [bx, by, colS] of [[m, sy, ac], [W - m, sy2, ac2]]) {
      const sg = c.createLinearGradient(bx, by - 55 * s, bx, by + 55 * s);
      sg.addColorStop(0, colS + '00'); sg.addColorStop(0.5, '#ffffffea'); sg.addColorStop(1, colS + '00');
      c.strokeStyle = sg; c.lineWidth = 3 * s;
      c.beginPath(); c.moveTo(bx, Math.max(m + ch, by - 55 * s)); c.lineTo(bx, Math.min(H - m - ch, by + 55 * s)); c.stroke();
    }
  } else if (variante === 'cristal') {
    // Cristal líquido prismático: doble bisel refractivo, gemas rombo en esquinas y destellos irisados
    const vel = 0.058 + bajo * 0.03;
    trazarCometaBorde(c, W, H, m, r, tiempo * vel, 0.095, 1, ac, s, 0.9, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.33 + tiempo * vel * 0.9, 0.075, 1, '#ffffff', s, 0.65, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.66 - tiempo * vel * 0.85, 0.09, -1, ac2, s, 0.85, ahorro);
    const esqG = [[m + 18 * s, m + 18 * s, ac], [W - m - 18 * s, m + 18 * s, ac2], [m + 18 * s, H - m - 18 * s, ac2], [W - m - 18 * s, H - m - 18 * s, ac]];
    for (let i = 0; i < 4; i++) {
      const [gx, gy, colG] = esqG[i];
      const prox = Math.max(0, 1 - Math.hypot(curX - gx, curY - gy) / (Math.min(W, H) * 0.34));
      const rr = (12 + 3 * Math.sin(tiempo * 1.4 + i) + 5 * prox + 4 * bajo) * s;
      c.save();
      c.translate(gx, gy);
      c.rotate(Math.PI / 4 + Math.sin(tiempo * 0.7 + i * 1.5) * 0.14);
      if (!ahorro) { c.shadowColor = colG; c.shadowBlur = (12 + 8 * prox) * s; }
      const gg = c.createLinearGradient(-rr, -rr, rr, rr);
      gg.addColorStop(0, '#ffffffea'); gg.addColorStop(0.45, colG + 'cc'); gg.addColorStop(1, ac2 + '88');
      c.fillStyle = gg;
      c.beginPath(); c.moveTo(0, -rr); c.lineTo(rr * 0.72, 0); c.lineTo(0, rr); c.lineTo(-rr * 0.72, 0); c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = Math.max(0.9, s); c.stroke();
      c.restore();
    }
  } else if (variante === 'estelar') {
    // Constelación astronómica: líneas finas de estrellas en las 4 esquinas, titileo y fugaces en el borde
    const vel = 0.075 + bajo * 0.03;
    trazarCometaBorde(c, W, H, m, r, tiempo * vel, 0.09, 1, ac, s, 0.92, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.5 + tiempo * vel * 0.78, 0.07, -1, ac2, s, 0.8, ahorro);
    const estrella4 = (x, y, rad, al, col) => {
      c.save(); c.translate(x, y); c.globalAlpha = al; c.fillStyle = col;
      c.beginPath();
      for (let k = 0; k < 8; k++) { const R = k % 2 ? rad * 0.22 : rad, a = k * Math.PI / 4; c.lineTo(Math.cos(a) * R, Math.sin(a) * R); }
      c.closePath(); c.fill(); c.restore();
    };
    const esqS = [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]];
    for (let i = 0; i < 4; i++) {
      const [ex, ey, dx, dy] = esqS[i];
      const pts = [[18, 18], [56, 24], [88, 14], [26, 58], [16, 94]].map(([px, py]) => [ex + dx * px * s, ey + dy * py * s]);
      c.save();
      c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = Math.max(0.8, s);
      c.beginPath();
      c.moveTo(pts[2][0], pts[2][1]); c.lineTo(pts[1][0], pts[1][1]); c.lineTo(pts[0][0], pts[0][1]);
      c.lineTo(pts[3][0], pts[3][1]); c.lineTo(pts[4][0], pts[4][1]);
      c.stroke();
      c.restore();
      pts.forEach(([px, py], k) => {
        const tw = 0.45 + 0.55 * Math.sin(tiempo * (1.8 + k * 0.45) + i * 2.1 + k * 1.3);
        estrella4(px, py, (k === 0 ? 7.5 : 4.5) * s * (0.75 + 0.35 * tw), tw * 0.92, k % 2 ? '#ffffff' : (i % 2 ? ac2 : ac));
      });
    }
  } else if (variante === 'barroco') {
    // Filigrana ornamental estilo Fontaine / Lacrima: doble moldura, volutas en esquinas y medallones centrales
    const oro = ac;
    const mIn = m + 7 * s;
    c.strokeStyle = oro + '55'; c.lineWidth = Math.max(0.9, 1.1 * s);
    c.beginPath(); c.roundRect(mIn, mIn, W - 2 * mIn, H - 2 * mIn, Math.max(8, r - 6 * s)); c.stroke();
    trazarCometaBorde(c, W, H, m, r, tiempo * 0.048, 0.075, 1, oro, s, 0.8, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.5 + tiempo * 0.048, 0.075, 1, '#fff2cc', s, 0.72, ahorro);
    const esqB = [[m + 6 * s, m + 6 * s, 1, 1], [W - m - 6 * s, m + 6 * s, -1, 1], [m + 6 * s, H - m - 6 * s, 1, -1], [W - m - 6 * s, H - m - 6 * s, -1, -1]];
    for (let i = 0; i < 4; i++) {
      const [ex, ey, dx, dy] = esqB[i];
      const br = 0.75 + 0.25 * Math.sin(tiempo * 1.1 + i * 1.4);
      c.save();
      c.strokeStyle = oro; c.globalAlpha = br; c.lineWidth = Math.max(1.5, 2.0 * s); c.lineCap = 'round';
      if (!ahorro) { c.shadowColor = oro; c.shadowBlur = 7 * s; }
      // Voluta principal + contra-curva barroca
      c.beginPath();
      c.moveTo(ex + dx * 68 * s, ey);
      c.bezierCurveTo(ex + dx * 30 * s, ey, ex + dx * 18 * s, ey + dy * 34 * s, ex + dx * 36 * s, ey + dy * 36 * s);
      c.moveTo(ex, ey + dy * 68 * s);
      c.bezierCurveTo(ex, ey + dy * 30 * s, ex + dx * 34 * s, ey + dy * 18 * s, ex + dx * 36 * s, ey + dy * 36 * s);
      c.stroke();
      // Rombo central de esquina
      c.fillStyle = '#fff4d6';
      c.beginPath();
      c.moveTo(ex + dx * 18 * s, ey + dy * 10 * s); c.lineTo(ex + dx * 26 * s, ey + dy * 18 * s);
      c.lineTo(ex + dx * 18 * s, ey + dy * 26 * s); c.lineTo(ex + dx * 10 * s, ey + dy * 18 * s);
      c.closePath(); c.fill();
      c.restore();
    }
    // Medallones romboidales en los centros superior e inferior
    for (const my of [m, H - m]) {
      const rx = 14 * s, ry = 6.5 * s;
      c.save(); c.fillStyle = oro + 'dd'; c.strokeStyle = '#fff4d6cc'; c.lineWidth = s;
      c.beginPath(); c.moveTo(W / 2 - rx, my); c.lineTo(W / 2, my - ry); c.lineTo(W / 2 + rx, my); c.lineTo(W / 2, my + ry); c.closePath();
      c.fill(); c.stroke(); c.restore();
    }
  } else if (variante === 'neon') {
    // Tubo de neón doble con parpadeo orgánico sutil + espectro reactivo integrado en el borde inferior
    const fl = 0.88 + 0.12 * Math.sin(tiempo * 9.5) * Math.sin(tiempo * 2.3);
    c.save();
    if (!ahorro) { c.shadowColor = ac; c.shadowBlur = (14 + 12 * bajo) * s; }
    c.strokeStyle = ac; c.globalAlpha = fl; c.lineWidth = Math.max(2, (2.6 + bajo * 1.4) * s);
    c.beginPath(); c.roundRect(m, m, W - 2 * m, H - 2 * m, r); c.stroke();
    c.strokeStyle = '#ffffffcc'; c.shadowBlur = 0; c.lineWidth = Math.max(0.8, s);
    c.beginPath(); c.roundRect(m, m, W - 2 * m, H - 2 * m, r); c.stroke();
    c.restore();
    trazarCometaBorde(c, W, H, m, r, tiempo * (0.11 + bajo * 0.06), 0.11, 1, ac2, s, 0.95, ahorro);
    // Ecualizador de 16 micro-barras espejado en el centro del borde inferior
    const bandas = motor?.espectro?.b;
    const nB = 16, pasoB = 10 * s, anchoT = nB * 2 * pasoB;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let k = 0; k < nB; k++) {
      const nv = bandas ? (bandas[k] || 0) : (0.12 + 0.10 * Math.sin(tiempo * 2.6 + k * 0.6));
      const hB = Math.max(3 * s, (6 + nv * 38) * s);
      const colB = k < nB / 2 ? ac : ac2;
      c.fillStyle = colB;
      c.globalAlpha = 0.45 + 0.5 * Math.min(1, nv + 0.2);
      const xR = W * 0.5 + (k + 0.5) * pasoB, xL = W * 0.5 - (k + 1.5) * pasoB;
      c.fillRect(xR, H - m - hB, 4 * s, hB);
      c.fillRect(xL, H - m - hB, 4 * s, hB);
    }
    c.restore();
  } else if (variante === 'sakura') {
    // Ramas estilizadas de cerezo en esquinas opuestas con flores de 5 pétalos meciéndose con el viento
    trazarCometaBorde(c, W, H, m, r, tiempo * 0.05, 0.07, 1, '#f8c8da', s, 0.72, ahorro);
    const florSak = (fx, fy, rr, rot, al) => {
      c.save(); c.translate(fx, fy); c.rotate(rot); c.globalAlpha = al;
      for (let p = 0; p < 5; p++) {
        c.rotate((Math.PI * 2) / 5);
        c.fillStyle = p % 2 ? '#ffd9e6' : '#f4a8c4';
        c.beginPath(); c.ellipse(0, -rr * 0.58, rr * 0.36, rr * 0.55, 0, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = '#fff5c8'; c.beginPath(); c.arc(0, 0, rr * 0.22, 0, Math.PI * 2); c.fill();
      c.restore();
    };
    const meceS = Math.sin(tiempo * 1.1) * 0.04 * (0.6 + 0.4 * viento);
    for (const [ox, oy, sx, sy] of [[W - m, m, -1, 1], [m, H - m, 1, -1]]) {
      c.save();
      c.translate(ox, oy); c.rotate(meceS * sx);
      c.strokeStyle = 'rgba(92,52,68,0.78)'; c.lineWidth = 2.6 * s; c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(sx * 70 * s, sy * 22 * s, sx * 135 * s, sy * 48 * s); c.stroke();
      c.lineWidth = 1.6 * s;
      c.beginPath(); c.moveTo(sx * 45 * s, sy * 16 * s); c.quadraticCurveTo(sx * 64 * s, sy * 54 * s, sx * 42 * s, sy * 92 * s); c.stroke();
      const flores = [[32, 14, 11], [78, 30, 14], [122, 46, 10], [54, 52, 12], [44, 84, 9]];
      flores.forEach(([fx, fy, fr], k) => {
        const resp = 0.92 + 0.08 * Math.sin(tiempo * 1.5 + k * 1.3);
        florSak(sx * fx * s, sy * fy * s, fr * s * resp, tiempo * 0.15 + k, 0.92);
      });
      c.restore();
    }
  } else if (variante === 'fuego') {
    // Brasas vivas: gradiente incandescente inferior, oleadas laterales y chispas subiendo del marco
    const gf = c.createLinearGradient(0, H, 0, H - 140 * s);
    gf.addColorStop(0, ac + '55'); gf.addColorStop(0.45, ac + '18'); gf.addColorStop(1, ac + '00');
    c.fillStyle = gf;
    c.fillRect(m, H - 140 * s, W - 2 * m, 140 * s - m);
    trazarCometaBorde(c, W, H, m, r, 0.5 + tiempo * (0.08 + bajo * 0.05), 0.12, 1, ac, s, 0.95, ahorro);
    trazarCometaBorde(c, W, H, m, r, 0.5 - tiempo * (0.075 + bajo * 0.04), 0.11, -1, '#ffb347', s, 0.88, ahorro);
    if (!ahorro) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 18; k++) {
        const fase = (tiempo * (0.24 + (k % 5) * 0.07) + k * 0.19) % 1;
        const bx = m + 30 * s + ((k * 0.6180339) % 1) * (W - 2 * m - 60 * s) + Math.sin(tiempo * 2.5 + k * 3) * 18 * s * (0.6 + 0.4 * viento);
        const by = H - m - fase * (135 + 45 * bajo) * s;
        const al = Math.sin(Math.PI * fase) * 0.85;
        c.globalAlpha = al;
        c.fillStyle = k % 3 === 0 ? '#fff2c2' : (k % 2 ? '#ff8b4a' : ac);
        c.beginPath();
        c.arc(bx, by, (1.5 + (1 - fase) * 2.2) * s, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
  }
  c.restore();
}

registrarWidget('marco', (motor, ctx, w) => {
  const W = motor.canvasUI.width;
  const H = motor.canvasUI.height;
  const est = motor._marco || (motor._marco = {});
  const variante = w.variante || 'florido';
  if (!est.lienzo || est.W !== W || est.H !== H || est.tonoHex !== w.tono || est.variante !== variante || (!est.pal && variante === 'florido')) {
    if (variante === 'florido' && !motor.muestra) return null;
    const s = H / 1080;
    Object.assign(est, { W, H, s, m: 14 * s, r: 42 * s, tonoHex: w.tono, variante, t: -1 });
    est.lienzo = document.createElement('canvas');
    est.lienzo.width = W;
    est.lienzo.height = H;
    if (variante === 'florido') {
      est.guia = contornoMarco(W, H, est.m, est.r);
      est.jardin = sembrarMarco(est.guia.esquinas);
      est.pal = paletaMarco(motor, w.tono);
    }
  }
  const paso = motor.modoActivo === 'ahorro' ? 1 / 5 : (variante === 'florido' ? 1 / 15 : 1 / 20);
  if (motor.tiempo - est.t >= paso || motor.tiempo < est.t) {
    if (variante === 'florido') {
      pintarMarco(est, motor.tiempo, w.oleada || 'arriba');
      // Sutil brillo de rocío viajando por el contorno floral
      const cF = est.lienzo.getContext('2d');
      const acF = motor._paletaWidget()?.ac || '#f6d9e2';
      trazarCometaBorde(cF, W, H, est.m, est.r, motor.tiempo * 0.045, 0.055, 1, acF, est.s, 0.55, motor.modoActivo === 'ahorro');
    } else {
      pintarMarcoVariante(est, motor.tiempo, variante, motor._paletaWidget(), motor);
    }
    est.t = motor.tiempo;
  }
  ctx.drawImage(est.lienzo, 0, 0);
  return null;
});
