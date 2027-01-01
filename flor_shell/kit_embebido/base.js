// Base comun de la familia de widgets "vidrio de Fontaine" (Vitral, 2026-09-30).
// Un widget nuevo = UN archivo en widgets/ que importa esto y llama a registrarVidrio(); ver reloj.js
// (el mas corto) y LEEME.md. Aqui vive TODO lo comun: panel de cristal, cache, atenuado con el
// cursor, margen de pantalla, lectura de JSON locales y el hueco que se ve en el estudio.
//
// Por que el import dinamico: se resuelve contra el MISMO engine.js que carga la pagina (raiz en el
// fondo real, engine/ en la vista previa del estudio); un `from '../engine.js'` caeria en otra
// instancia del modulo en la vista previa y el registro no afectaria al motor que dibuja.
const { registrarWidget } = await import(new URL('./engine.js', location.href).href);
export { registrarWidget };

export const C = { crema: '#f6f1e4', oro: '#d9c28a', azul: '#8fc0ff', rosa: '#f29ab3', noche: '#101830', tenue: 'rgba(246,241,228,0.80)' };
export const FD = '"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif';
export const FT = '"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif';
const EN_ESTUDIO = window.parent !== window && !new URLSearchParams(location.search).has('pantalla'); // en la vista previa del estudio no se atenua con el cursor

const FMT = {};
/** Intl.DateTimeFormat cacheado (crear uno por llamada cuesta decenas de microsegundos). */
export const fmt = (opc) => (FMT[JSON.stringify(opc)] ||= new Intl.DateTimeFormat('es', opc));
export const mayus1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
export const rgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0xd9c28a;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };
const MEDIR = lienzo(1, 1).getContext('2d');

/** Medianoche local de una fecha 'AAAA-MM-DD' (o null). Evita el desfase UTC de `new Date('2026-10-05')`. */
export function dia(txt) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(txt || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
export const hoy0 = (ahora = Date.now()) => { const d = new Date(ahora); d.setHours(0, 0, 0, 0); return d; };
/** Dias de calendario entre hoy y la fecha (negativo = ya paso). */
export const diasHasta = (fecha, ahora = Date.now()) => Math.round((fecha - hoy0(ahora)) / 864e5);

/** Texto en mayusculas pequenas con espaciado: las etiquetas de cada widget. Devuelve su ancho. */
export function etiqueta(g, s, texto, x, y, color = C.oro, px = 13) {
  g.save();
  g.font = `700 ${px * s}px ${FT}`;
  g.letterSpacing = `${px * 0.18 * s}px`;
  g.fillStyle = color;
  g.textAlign = 'left';
  g.fillText(texto.toUpperCase(), x, y);
  const w = g.measureText(texto.toUpperCase()).width;
  g.restore();
  return w;
}

/** Corta con "..." para que quepa en `max` px con la fuente actual de `g`. */
export function recortar(g, texto, max) {
  if (g.measureText(texto).width <= max) return texto;
  let t = texto;
  while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

/** Parte un texto en lineas de `max` px (maximo `n`; la ultima se corta con "..."). */
export function envolver(g, texto, max, n = 3) {
  const lineas = [];
  for (const parrafo of String(texto).split('\n')) {
    let actual = '';
    for (const palabra of parrafo.split(/\s+/)) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (actual && g.measureText(prueba).width > max) { lineas.push(actual); actual = palabra; } else actual = prueba;
    }
    lineas.push(actual);
  }
  if (lineas.length > n) { lineas.length = n; lineas[n - 1] = recortar(g, lineas[n - 1] + ' …', max); }
  return lineas;
}

/** Panel de vidrio oscuro: tinte azul noche, brillo diagonal, filete dorado y luz en el borde de arriba. */
export function vidrio(g, x, y, w, h, r, s, acento, fondo) {
  g.save();
  g.shadowColor = 'rgba(2,5,16,0.42)';
  g.shadowBlur = 24 * s;
  g.shadowOffsetY = 7 * s;
  if (typeof fondo === 'string') g.fillStyle = fondo;
  else {
    const t = g.createLinearGradient(0, y, 0, y + h);
    t.addColorStop(0, 'rgba(18,27,54,0.72)');
    t.addColorStop(1, 'rgba(8,12,28,0.80)');
    g.fillStyle = t;
  }
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.restore();
  g.save();
  g.beginPath(); g.roundRect(x, y, w, h, r); g.clip();
  const brillo = g.createLinearGradient(x, y, x + w * 0.7, y + h);
  brillo.addColorStop(0, 'rgba(190,215,255,0.11)');
  brillo.addColorStop(0.45, 'rgba(190,215,255,0.02)');
  brillo.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = brillo;
  g.fillRect(x, y, w, h);
  g.restore();
  const filete = g.createLinearGradient(x, y, x + w, y + h);
  filete.addColorStop(0, `rgba(${acento},0.55)`);
  filete.addColorStop(0.5, `rgba(${acento},0.16)`);
  filete.addColorStop(1, `rgba(${acento},0.34)`);
  g.strokeStyle = filete;
  g.lineWidth = Math.max(1, s);
  g.beginPath(); g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.10)';                 // luz del borde superior
  g.beginPath(); g.moveTo(x + r, y + 1.5); g.lineTo(x + w - r, y + 1.5); g.stroke();
}

/** Marcas de forma (no solo color): rombo, triangulo, circulo. */
export function marca(g, forma, cx, cy, r, color) {
  g.fillStyle = color;
  g.beginPath();
  if (forma === 'rombo') { g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath(); }
  else if (forma === 'triangulo') { g.moveTo(cx, cy - r); g.lineTo(cx + r, cy + r * 0.8); g.lineTo(cx - r, cy + r * 0.8); g.closePath(); }
  else g.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
  g.fill();
}

// --- datos locales (JSON junto a escena.json) ------------------------------------------------
const FUENTES = new Map();
/**
 * Lee `ruta` (relativa a la carpeta de la escena) como mucho cada `cadaMs`, sin bloquear el cuadro.
 * Devuelve {valor, v}: `valor` es el JSON (o null si no existe), `v` sube solo cuando cambia, para
 * que la cache del widget se rehaga. Llamarla en cada cuadro es barato.
 */
export function datosJSON(motor, ruta, cadaMs = 60000) {
  const url = new URL((motor.base || '') + ruta, location.href).href;
  let f = FUENTES.get(url);
  if (!f) FUENTES.set(url, f = { valor: null, v: 0, t: -1e9, pidiendo: false, texto: 'null' });
  const ahora = performance.now();
  if (!f.pidiendo && ahora - f.t > cadaMs) {
    f.pidiendo = true;
    f.t = ahora;
    fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : 'null'))
      .catch(() => 'null')
      .then((txt) => {
        let j = null;
        try { j = JSON.parse(txt); } catch { j = null; }
        const norm = JSON.stringify(j);
        if (norm !== f.texto) { f.texto = norm; f.valor = j; f.v++; }
        f.pidiendo = false;
      });
  }
  return f;
}

// --- colocacion y atenuado -----------------------------------------------------------------
/** 0..1: baja a 0.22 mientras el cursor esta encima, para poder ver el arte que tapa. */
function atenuar(motor, w, cx, cy, cw, ch, dt) {
  const W = motor.canvasUI.width, H = motor.canvasUI.height;
  const m = 10 * (H / 1080);
  const [mx, my] = [motor.mouse[0] * W, motor.mouse[1] * H];
  const encima = !EN_ESTUDIO && !motor.mostrarHuecos && w.atenuar !== false && mx > cx - m && mx < cx + cw + m && my > cy - m && my < cy + ch + m;
  const meta = encima ? 0.22 : 1;
  w._at = dt > 0 ? (w._at ?? 1) + (meta - (w._at ?? 1)) * (1 - Math.exp(-dt * 9)) : meta;
  return w._at;
}

/** Posicion en pixeles sin salirse de la pantalla (otro monitor, vertical). Enteros: el bitmap no se difumina. */
function colocar(motor, w, cw, ch, s) {
  const W = motor.canvasUI.width, H = motor.canvasUI.height, m = 12 * s;
  return [
    Math.round(Math.max(m, Math.min(w.x * W, W - cw - m))),
    Math.round(Math.max(m, Math.min(w.y * H, H - ch - m))),
  ];
}

function hueco(motor, ctx, w, bw, bh, s, texto) {
  const [x, y] = colocar(motor, w, bw, bh, s);
  ctx.save();
  ctx.fillStyle = 'rgba(16,24,48,0.62)';                    // fondo oscuro: el hueco se lee sobre arte claro
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 18 * s); ctx.fill();
  ctx.setLineDash([6 * s, 6 * s]);
  ctx.strokeStyle = 'rgba(217,194,138,0.8)';
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 18 * s); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(233,236,245,0.85)';
  ctx.font = `400 ${16 * s}px ${FT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, x + 18 * s, y + bh / 2);
  ctx.restore();
}

/**
 * Registra un widget de cristal. `def`:
 *   color            acento por defecto (hex); el campo `color` de la escena lo cambia
 *   nominal(s, w)    [ancho, alto] aproximado en px: el hueco del estudio y la caja si no se dibuja
 *   clave(motor, w, ahora)  texto barato; cuando cambia, el widget se vuelve a pintar entero
 *   medir(g, s, w, motor, ahora)  -> {bw, bh, ...lo que haga falta}; `g` solo sirve para measureText
 *   pintar(g, s, w, m, motor, ahora)  dibuja el contenido; (0,0) es la esquina del panel
 *   vivo?(ctx, x, y, s, w, m, motor, dt, ahora, alfa)  lo que cambia cada cuadro (barras, progreso)
 *   activo?(motor, w)    false = no se dibuja (el estudio muestra un hueco con `textoHueco`)
 *   presente?(motor, w)  como activo, pero con fundido (la musica cuando suena algo)
 */
export function registrarVidrio(tipo, def) {
  registrarWidget(tipo, (motor, ctx, w, dt = 0.016) => {
    const s = motor.escalaWidget(w);
    const W = motor.canvasUI.width, H = motor.canvasUI.height;
    const [nbw, nbh] = def.nominal(s, w);
    const cajaNominal = { x: w.x, y: w.y, w: nbw / W, h: nbh / H };
    if (def.activo && !def.activo(motor, w)) {
      if (motor.mostrarHuecos) hueco(motor, ctx, w, nbw, nbh, s, def.textoHueco || tipo);
      return cajaNominal;
    }
    if (def.presente) {
      const hay = !!def.presente(motor, w);
      w._m = dt > 0 ? (w._m ?? 0) + ((hay ? 1 : 0) - (w._m ?? 0)) * (1 - Math.exp(-dt * 7)) : (hay ? 1 : 0);
      if (!hay && w._m < 0.02) {
        if (motor.mostrarHuecos) hueco(motor, ctx, w, nbw, nbh, s, def.textoHueco || tipo);
        return cajaNominal;
      }
    }
    const ahora = Date.now();
    const color = w.color || def.color || C.oro;
    const clave = `${def.clave(motor, w, ahora)}|${s.toFixed(3)}|${color}|${w.fondo}|${w.ancho}`;
    let k = w._v;
    if (!k || k.clave !== clave) {
      const m = def.medir(MEDIR, s, w, motor, ahora);
      const pad = Math.ceil(36 * s);
      const cw = Math.ceil(m.bw + 2 * pad), ch = Math.ceil(m.bh + 2 * pad);
      // se reutiliza el lienzo si el tamano no cambia (el pomodoro se repinta cada segundo)
      const c = k && k.c.width === cw && k.c.height === ch ? k.c : lienzo(cw, ch);
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cw, ch);
      g.translate(pad, pad);
      if (w.fondo !== false) vidrio(g, 0, 0, m.bw, m.bh, 20 * s, s, rgb(color).join(','), w.fondo);
      else { g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 16 * s; g.shadowOffsetY = 2 * s; }
      g.textBaseline = 'alphabetic';
      g.textAlign = 'left';
      def.pintar(g, s, w, m, motor, ahora, color);
      k = w._v = { clave, c, pad, m, color };
    }
    const { bw, bh } = k.m;
    const [x, y] = colocar(motor, w, bw, bh, s);
    const a = atenuar(motor, w, x, y, bw, bh, dt) * (def.presente ? w._m : 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(k.c, x - k.pad, y - k.pad);
    if (def.vivo) def.vivo(ctx, x, y, s, w, k.m, motor, dt, ahora, a, k.color);
    ctx.restore();
    return { x: w.x, y: w.y, w: bw / W, h: bh / H };
  });
}
