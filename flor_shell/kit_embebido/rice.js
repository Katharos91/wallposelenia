// Kit "rice" de Flor de Noche (15-11-2026): 10 utilidades x 10 estilos, en un solo modulo.
// Uso en escena.json:  "modulos": ["widgets/rice.js"],
//   "widgets": [{ "id": "r1", "tipo": "rreloj", "estilo": "liquido", "x": 0.04, "y": 0.05, "escala": 1 }]
// Utilidades: rreloj rcalendario rsistema rbateria rmusica respectro rclima ragenda rnota rpomodoro rcuenta
// Estilos:    liquido fontaine minimal terminal pixel neon nord catppuccin gruvbox tokyo
// Rendimiento: cada widget se pinta UNA vez en un bitmap y solo se repinta cuando cambia su clave
// (minuto, dato). Lo que cambia cada cuadro (barras, segundos) va en `vivo`, sin sombras ni desenfoque.
// El cristal liquido desenfoca una FOTO pequena del fondo (1/8) que se rehace cada `refresco` s
// (5 por defecto; 0 = una sola vez): no hay backdrop-filter por cuadro.
import { muelle, CURVAS } from './muelle.js';
import { registrarWidget, fmt, mayus1, rgb, lienzo, dia, diasHasta, recortar, envolver, datosJSON } from './base.js';

const SANS = '"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif';
const MONO = '"Cascadia Mono","Cascadia Code",Consolas,"Courier New",monospace';
const EN_ESTUDIO = window.parent !== window && !new URLSearchParams(location.search).has('pantalla');
const MEDIR = lienzo(1, 1).getContext('2d');
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); };
const a = (hex, al) => `rgba(${rgb(hex).join(',')},${al})`;
const p2 = (n) => String(n).padStart(2, '0');

// ---------- foto del fondo para el cristal liquido ----------
const FOTO = { c: null, g: null, t: -1e9, tick: 0, ok: false };
function foto(motor, cada) {
  const gl = motor.canvasGL;
  if (!gl || !gl.width || gl.style.display === 'none') return FOTO;
  const ahora = performance.now();
  if (FOTO.ok && (cada <= 0 || ahora - FOTO.t < cada * 1000)) return FOTO;
  const w = Math.max(128, Math.round(motor.canvasUI.width / 4)), h = Math.max(72, Math.round(motor.canvasUI.height / 4));
  if (!FOTO.c || FOTO.c.width !== w || FOTO.c.height !== h) { FOTO.c = lienzo(w, h); FOTO.g = FOTO.c.getContext('2d'); }
  try { FOTO.g.drawImage(gl, 0, 0, w, h); FOTO.ok = true; FOTO.tick++; } catch { FOTO.ok = false; }
  FOTO.t = ahora;
  return FOTO;
}

// ---------- paneles ----------
// Una sola sombra para todos (end-4: offset 0,2 · 20 px). Alfa 0,25 y no su 12,5 %: aqui el panel flota sobre una ilustracion, no sobre el escritorio.
// Cuesta cero por cuadro: se pinta al repintar el dato, dentro del bitmap del widget.
const SOMBRA = { al: 0.25, blur: 20, dy: 2 };
function sombra(g, s, al = SOMBRA.al, blur = SOMBRA.blur, dy = SOMBRA.dy) { g.shadowColor = `rgba(2,5,16,${al})`; g.shadowBlur = blur * s; g.shadowOffsetY = dy * s; }
function plano(fondo, borde, sombraAl = SOMBRA.al) {
  return (g, bw, bh, s, E, ac) => {
    g.save(); sombra(g, s, sombraAl); g.fillStyle = fondo; rr(g, 0, 0, bw, bh, E.r * s); g.fill(); g.restore();
    if (borde) { g.strokeStyle = borde === 'ac' ? a(ac, 0.35) : borde; g.lineWidth = Math.max(1, s); rr(g, 0.5, 0.5, bw - 1, bh - 1, E.r * s); g.stroke(); }
  };
}
// Brillo (luminancia relativa, lineal) de lo que hay detras del widget, sacado de la foto pequena: media con algo del maximo
// para que un reflejo claro tambien cuente. Se calcula al repintar el bitmap (cada `refresco` s), no por cuadro.
function brilloDetras(f, bw, bh) {
  const k = f.c.width / f.W, x = Math.max(0, Math.floor(f.x * k)), y = Math.max(0, Math.floor(f.y * k));
  const w = Math.max(1, Math.min(f.c.width - x, Math.ceil(bw * k))), h = Math.max(1, Math.min(f.c.height - y, Math.ceil(bh * k)));
  let d; try { d = f.c.getContext('2d').getImageData(x, y, w, h).data; } catch { return 0.5; }
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  let suma = 0, max = 0;
  for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]); suma += l; if (l > max) max = l; }
  return 0.7 * suma / (d.length / 4) + 0.3 * max;
}
// Cuanto se apaga la foto del fondo para que la letra blanca se lea a 4,5:1. Se apaga su propio color en vez de pintar gris encima.
export const apaga = (L) => Math.min(1, 0.40 / Math.max(L, 1e-4) ** (1 / 2.2));

// Cristal liquido v4 (27-12-2026, Claude): la foto apenas se desenfoca y en el canto se curva como en una gota (anillos que
// muestran cada vez mas de lo de fuera); encima, brillo en dos esquinas, filo prismatico y luz recogida abajo.
function cristal(g, bw, bh, s, E, ac, f, tinte, filo) {
  const r = Math.min(E.r * 1.25 * s, bh / 2), ac2 = E.ac2 || ac;
  g.save(); g.shadowColor = 'rgba(2,4,14,0.36)'; g.shadowBlur = 24 * s; g.shadowOffsetY = 9 * s;
  g.fillStyle = f && f.ok ? 'rgba(6,10,22,0.5)' : tinte(0.5); rr(g, 0, 0, bw, bh, r); g.fill(); g.restore();

  g.save(); rr(g, 0, 0, bw, bh, r); g.clip();
  if (f && f.ok) {
    const k = f.c.width / f.W, H = f.c.height / k, curva = Math.max(0, Math.min(26 * s, f.x, f.y, f.W - f.x - bw, H - f.y - bh)), m = curva + 14 * s;
    const lw = bw + 2 * m, lh = bh + 2 * m, foto = lienzo(Math.ceil(lw), Math.ceil(lh)), q = foto.getContext('2d');
    const luzF = apaga(brilloDetras(f, bw, bh)); q.filter = `blur(${Math.max(1, 5 * s)}px) brightness(${luzF.toFixed(3)}) saturate(${(1.35 + 0.7 * (1 - luzF)).toFixed(2)})`; q.drawImage(f.c, (f.x - m) * k, (f.y - m) * k, lw * k, lh * k, 0, 0, lw, lh);
    q.filter = 'none'; q.globalCompositeOperation = 'destination-over'; q.fillStyle = tinte(0.5); q.fillRect(0, 0, lw, lh);
    const N = 14, canto = Math.min(20 * s, bh * 0.3);
    for (let i = 0; i <= N; i++) {
      const u = i / N, d = curva * (1 - u) ** 2.2, zx = 1 + 2 * d / bw, zy = 1 + 2 * d / bh, e = u * canto;
      g.save(); rr(g, e, e, bw - 2 * e, bh - 2 * e, r - e); g.clip();
      g.drawImage(foto, bw / 2 - lw / 2 / zx, bh / 2 - lh / 2 / zy, lw / zx, lh / zy); g.restore();
    }
    g.fillStyle = tinte(0.13); g.fillRect(0, 0, bw, bh);
  } else { g.fillStyle = a(E.panel || '#0a0e1a', 0.8); g.fillRect(0, 0, bw, bh); }

  // luz recogida abajo y brillo de arriba
  g.globalCompositeOperation = 'lighter';
  const luz = g.createRadialGradient(bw * 0.72, bh * 1.15, 0, bw * 0.72, bh * 1.15, bw * 0.6);
  luz.addColorStop(0, a(ac, 0.26)); luz.addColorStop(1, a(ac, 0)); g.fillStyle = luz; g.fillRect(0, 0, bw, bh);
  const v = g.createLinearGradient(0, 0, 0, bh * 0.45); v.addColorStop(0, 'rgba(255,255,255,0.15)'); v.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = v; g.fillRect(0, 0, bw, bh);
  // grosor del vidrio: luz blanda pegada al canto
  g.filter = `blur(${Math.max(1, 3.5 * s)}px)`; g.strokeStyle = 'rgba(255,255,255,0.26)'; g.lineWidth = 5 * s; rr(g, 0, 0, bw, bh, r); g.stroke(); g.filter = 'none';
  g.restore();

  // filo: dos esquinas encendidas, y a cada lado un hilo de color como en un prisma
  const brillo = (c0, c1, c2) => { const l = g.createLinearGradient(0, 0, bw, bh); l.addColorStop(0, c0); l.addColorStop(0.34, c1); l.addColorStop(0.66, c1); l.addColorStop(1, c2); return l; };
  g.save(); g.lineWidth = Math.max(1, 1.2 * s);
  for (const [d, c0, c2] of [[1.9, 'rgba(90,220,255,0.55)', 'rgba(255,190,110,0.45)'], [3, 'rgba(255,120,220,0.32)', 'rgba(120,150,255,0.32)']]) { g.strokeStyle = brillo(c0, 'rgba(255,255,255,0)', c2); rr(g, d * s, d * s, bw - 2 * d * s, bh - 2 * d * s, r - d * s); g.stroke(); }
  g.strokeStyle = brillo('rgba(255,255,255,0.95)', 'rgba(255,255,255,0.22)', filo || 'rgba(255,255,255,0.7)');
  rr(g, 0.6, 0.6, bw - 1.2, bh - 1.2, r); g.stroke(); g.restore();
}
const PANEL = {
  liquido(g, bw, bh, s, E, ac, f) { cristal(g, bw, bh, s, E, ac, f, (al) => `rgba(14,18,32,${al})`); },
  // `auto` = cristal liquido tenido con la paleta del fondo, y el tinte se ajusta solo al brillo de lo que hay detras
  auto(g, bw, bh, s, E, ac, f) { cristal(g, bw, bh, s, E, ac, f, (al) => a(E.panel, al), 'rgba(255,255,255,0.72)'); },
  fontaine(g, bw, bh, s, E, ac) {
    const r = E.r * s;
    g.save(); sombra(g, s);
    const t = g.createLinearGradient(0, 0, 0, bh); t.addColorStop(0, 'rgba(18,27,54,0.74)'); t.addColorStop(1, 'rgba(8,12,28,0.82)');
    g.fillStyle = t; rr(g, 0, 0, bw, bh, r); g.fill(); g.restore();
    const f = g.createLinearGradient(0, 0, bw, bh); f.addColorStop(0, a(ac, 0.55)); f.addColorStop(0.5, a(ac, 0.16)); f.addColorStop(1, a(ac, 0.34));
    g.strokeStyle = f; g.lineWidth = Math.max(1, s); rr(g, 0.5, 0.5, bw - 1, bh - 1, r); g.stroke();
  },
  minimal() {},
  terminal(g, bw, bh, s, E, ac) {
    g.save(); sombra(g, s); g.fillStyle = 'rgba(8,10,12,0.90)'; rr(g, 0, 0, bw, bh, E.r * s); g.fill(); g.restore();
    g.fillStyle = a(ac, 0.9); g.fillRect(0, 0, bw, Math.max(2, 3 * s));
    g.strokeStyle = a(ac, 0.35); g.lineWidth = Math.max(1, s); rr(g, 0.5, 0.5, bw - 1, bh - 1, E.r * s); g.stroke();
  },
  pixel(g, bw, bh, s, E, ac) {
    const k = Math.max(2, Math.round(4 * s));
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(k * 1.5, k * 1.5, bw, bh);    // sombra dura
    g.fillStyle = '#1d2653'; g.fillRect(0, 0, bw, bh);
    g.fillStyle = ac; g.fillRect(0, 0, bw, k); g.fillRect(0, bh - k, bw, k); g.fillRect(0, 0, k, bh); g.fillRect(bw - k, 0, k, bh);
    g.fillStyle = '#aed3f4'; g.fillRect(k, k, bw - 2 * k, Math.max(1, k / 2));
  },
  neon(g, bw, bh, s, E, ac) {
    const r = E.r * s;
    g.save(); g.shadowColor = a(ac, 0.9); g.shadowBlur = 22 * s; g.fillStyle = 'rgba(14,6,30,0.80)'; rr(g, 0, 0, bw, bh, r); g.fill(); g.restore();
    const f = g.createLinearGradient(0, 0, bw, bh); f.addColorStop(0, ac); f.addColorStop(1, E.ac2);
    g.strokeStyle = f; g.lineWidth = Math.max(1.5, 2 * s); rr(g, 1, 1, bw - 2, bh - 2, r); g.stroke();
  },
  nord: plano('rgba(46,52,64,0.92)', 'rgba(216,222,233,0.10)'),
  catppuccin: plano('rgba(30,30,46,0.90)', 'rgba(205,214,244,0.10)'),
  gruvbox(g, bw, bh, s, E, ac) {
    plano('rgba(40,40,40,0.93)', null)(g, bw, bh, s, E, ac);
    g.fillStyle = ac; g.fillRect(0, 0, Math.max(3, 5 * s), bh);
  },
  tokyo(g, bw, bh, s, E, ac) {
    plano('rgba(26,27,38,0.90)', null)(g, bw, bh, s, E, ac);
    const f = g.createLinearGradient(0, 0, bw, 0); f.addColorStop(0, ac); f.addColorStop(1, E.ac2);
    g.strokeStyle = f; g.lineWidth = Math.max(1, 1.5 * s); rr(g, 0.75, 0.75, bw - 1.5, bh - 1.5, E.r * s); g.stroke();
  },
  // Estilo Studio (24-11-2026 — [Gemini — Gemini 4 Neon]): exactamente la misma superficie, halo radial y borde fino que Flor de Noche Studio
  studio(g, bw, bh, s, E, ac) {
    const r = E.r * s, base = E.panel || '#10141f';
    g.save(); sombra(g, s);
    g.fillStyle = a(base, 0.90); rr(g, 0, 0, bw, bh, r); g.fill(); g.restore();
    g.save(); rr(g, 0, 0, bw, bh, r); g.clip();
    const rad = g.createRadialGradient(bw * 0.88, -bh * 0.12, 0, bw * 0.88, -bh * 0.12, Math.max(bw, bh) * 0.95);
    rad.addColorStop(0, a(ac, 0.22)); rad.addColorStop(0.65, a(ac, 0.04)); rad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rad; g.fillRect(0, 0, bw, bh);
    g.fillStyle = a(ac, 0.92); rr(g, 0, Math.min(18 * s, bh * 0.22), Math.max(2.5, 3 * s), Math.max(12 * s, bh - Math.min(36 * s, bh * 0.44)), 3 * s); g.fill();
    g.restore();
    g.strokeStyle = a(E.fg, 0.14); g.lineWidth = Math.max(1, s); rr(g, 0.5, 0.5, bw - 1, bh - 1, r); g.stroke();
  },
  // Estilo Anime ornamental (24-11-2026 — [Gemini — Gemini 4 Neon]): doble filo fino y adornos de esquina con los dos acentos de la paleta
  anime(g, bw, bh, s, E, ac) {
    const r = E.r * s, base = E.panel || '#120d1a';
    g.save(); sombra(g, s);
    const gr = g.createLinearGradient(0, 0, bw, bh); gr.addColorStop(0, a(base, 0.88)); gr.addColorStop(1, a(base, 0.95));
    g.fillStyle = gr; rr(g, 0, 0, bw, bh, r); g.fill(); g.restore();
    g.strokeStyle = a(ac, 0.62); g.lineWidth = Math.max(1, 1.4 * s); rr(g, 1, 1, bw - 2, bh - 2, r); g.stroke();
    const m = 5 * s;
    g.strokeStyle = a(E.ac2, 0.32); g.lineWidth = Math.max(1, s); rr(g, m, m, bw - 2 * m, bh - 2 * m, Math.max(2, r - m * 0.6)); g.stroke();
    // pequeños diamantes en las cuatro esquinas interiores
    g.fillStyle = ac;
    for (const [cx, cy] of [[m + 5 * s, m + 5 * s], [bw - m - 5 * s, m + 5 * s], [m + 5 * s, bh - m - 5 * s], [bw - m - 5 * s, bh - m - 5 * s]]) {
      g.save(); g.translate(cx, cy); g.rotate(Math.PI / 4); g.fillRect(-2.5 * s, -2.5 * s, 5 * s, 5 * s); g.restore();
    }
  },
};

// ---------- estilos: paleta, fuentes, radio y forma del reloj ----------
// Escala unica de radios (Quickshell de end-4: small 12, normal 17, large 23, full = pildora); recto = estilos de terminal.
const RADIO = { recto: 4, chico: 14, normal: 21, grande: 26, pildora: 99 };
const ESTILOS = {
  liquido:    { fd: SANS, ft: SANS, wd: 300, r: RADIO.grande, fg: '#ffffff', tenue: 'rgba(255,255,255,0.78)', ac: '#ffffff', ac2: '#bfe3ff', ok: '#9ff0c0', mal: '#ffb0b8', pista: 'rgba(255,255,255,0.22)', reloj: 'digital', vivo: true, barraR: 99 },
  fontaine:   { fd: SANS, ft: SANS, wd: 340, r: RADIO.normal, fg: '#f6f1e4', tenue: 'rgba(246,241,228,0.80)', ac: '#d9c28a', ac2: '#8fc0ff', ok: '#8fc0ff', mal: '#f29ab3', pista: 'rgba(217,194,138,0.28)', reloj: 'barra', barraR: 0 },
  minimal:    { fd: SANS, ft: SANS, wd: 200, r: 0, fg: '#ffffff', tenue: 'rgba(255,255,255,0.85)', ac: '#ffffff', ac2: '#ffffff', ok: '#ffffff', mal: '#ffd0d0', pista: 'rgba(255,255,255,0.30)', reloj: 'apilado', sinPanel: true, barraR: 99 },
  terminal:   { fd: MONO, ft: MONO, wd: 400, r: RADIO.recto, fg: '#d6ffd9', tenue: 'rgba(160,220,170,0.85)', ac: '#5fff87', ac2: '#5fd7ff', ok: '#5fff87', mal: '#ff5f5f', pista: 'rgba(95,255,135,0.20)', reloj: 'terminal', barraR: 0, prompt: true },
  pixel:      { fd: MONO, ft: MONO, wd: 700, r: 0, fg: '#f4efe2', tenue: '#aed3f4', ac: '#e5b85c', ac2: '#ff8fb8', ok: '#7fe0a0', mal: '#ff8fb8', pista: '#33407a', reloj: 'segmentos', barraR: 0, duro: true, mayus: true },
  neon:       { fd: SANS, ft: SANS, wd: 600, r: RADIO.chico, fg: '#ffffff', tenue: 'rgba(230,210,255,0.85)', ac: '#ff3df2', ac2: '#2de2ff', ok: '#2de2ff', mal: '#ff3d6e', pista: 'rgba(255,61,242,0.22)', reloj: 'contorno', barraR: 2, brillo: true },
  nord:       { fd: SANS, ft: SANS, wd: 400, r: RADIO.chico, fg: '#eceff4', tenue: '#d8dee9', ac: '#88c0d0', ac2: '#81a1c1', ok: '#a3be8c', mal: '#bf616a', pista: '#434c5e', reloj: 'analogico', barraR: 3 },
  catppuccin: { fd: SANS, ft: SANS, wd: 600, r: RADIO.normal, fg: '#cdd6f4', tenue: '#a6adc8', ac: '#cba6f7', ac2: '#f5c2e7', ok: '#a6e3a1', mal: '#f38ba8', pista: '#313244', reloj: 'anillo', barraR: 99 },
  gruvbox:    { fd: MONO, ft: MONO, wd: 700, r: RADIO.recto, fg: '#ebdbb2', tenue: '#bdae93', ac: '#fabd2f', ac2: '#fe8019', ok: '#b8bb26', mal: '#fb4934', pista: '#504945', reloj: 'palabras', barraR: 0, mayus: true },
  tokyo:      { fd: SANS, ft: SANS, wd: 700, r: RADIO.chico, fg: '#c0caf5', tenue: '#9aa5ce', ac: '#7aa2f7', ac2: '#bb9af7', ok: '#9ece6a', mal: '#f7768e', pista: '#292e42', reloj: 'bloques', barraR: 4 },
  studio:     { fd: SANS, ft: SANS, wd: 600, r: 16, fg: '#f2f4f8', tenue: '#c9ceda', ac: '#9bb8ff', ac2: '#d9a0e0', ok: '#9ff0c0', mal: '#ffb0b8', pista: 'rgba(155,184,255,0.22)', reloj: 'digital', barraR: 99, panel: '#10141f', usaPaleta: true },
  anime:      { fd: SANS, ft: SANS, wd: 500, r: 14, fg: '#f6f1f4', tenue: '#d0c4ce', ac: '#ff7e79', ac2: '#1bd5b0', ok: '#9ff0c0', mal: '#ffb0b8', pista: 'rgba(255,126,121,0.22)', reloj: 'anillo', barraR: 99, panel: '#120c14', usaPaleta: true },
};
// `auto` (Etapa 4): los colores salen de datos/paleta.json (herramientas/paleta.py los saca de la lamina y comprueba el contraste).
// Sin ese archivo se ve con una paleta neutra oscura. Cambiar la lamina y regenerar la paleta se nota en <= 60 s.
ESTILOS.auto = { fd: SANS, ft: SANS, wd: 500, r: RADIO.normal, fg: '#f2f4f8', tenue: '#c9ceda', ac: '#9bb8ff', ac2: '#d9a0e0', ok: '#9ff0c0', mal: '#ffb0b8', pista: 'rgba(155,184,255,0.25)', reloj: 'digital', barraR: 99, panel: '#10141f', pv: 0, vivo: true };
for (const n in ESTILOS) ESTILOS[n].n = n;
export const NOMBRES_ESTILO = Object.keys(ESTILOS);
let AUTO = ESTILOS.auto, AUTO_V = -1, PALETA = null;
function cargarAuto(motor) {
  const d = datosJSON(motor, 'datos/paleta.json', 60000);
  if (!d.valor || !d.valor.rice || d.v === AUTO_V) return;
  AUTO_V = d.v; PALETA = d.valor;
  const r = d.valor.rice;
  // roles Material You (paleta.py): la pista de barras y anillos es el "contenedor primario", no el acento al 25 %
  const ro = d.valor.roles || {};
  AUTO = { ...ESTILOS.auto, panel: r.panel, fg: r.fg, tenue: r.tenue, ac: r.ac, ac2: r.ac2, ok: r.ok, mal: r.mal,
           pista: ro.contenedor_primario ? a(ro.contenedor_primario, 0.85) : a(r.ac, 0.25), pv: d.v };
}
/** Tema retro `auto`: la carcasa y la pantalla de la paleta (o null si aun no hay paleta). */
export function paletaAuto(motor) { cargarAuto(motor); return PALETA?.retro ? { ...PALETA.retro, v: AUTO_V } : null; }
const estiloDe = (w) => {
  if (w.estilo === 'auto') return AUTO;
  const base = ESTILOS[w.estilo] || ESTILOS.liquido;
  if (base.usaPaleta && PALETA?.rice) {
    const r = PALETA.rice, ro = PALETA.roles || {};
    return { ...base, panel: r.panel, fg: r.fg, tenue: r.tenue, ac: r.ac, ac2: r.ac2, ok: r.ok, mal: r.mal,
             pista: ro.contenedor_primario ? a(ro.contenedor_primario, 0.85) : a(r.ac, 0.24), pv: AUTO_V };
  }
  return base;
};

// ---------- piezas comunes ----------
function tinta(g, s, E, ac) {            // sombra del texto segun el estilo (se llama una vez antes de pintar)
  if (E.sinPanel) { g.shadowColor = 'rgba(2,5,18,0.78)'; g.shadowBlur = 20 * s; g.shadowOffsetY = 3 * s; }
  else if (E.brillo) { g.shadowColor = a(ac, 0.9); g.shadowBlur = 10 * s; g.shadowOffsetY = 0; }
  else if (E.n === 'liquido' || E.n === 'auto' || E.n === 'studio') { g.shadowColor = 'rgba(0,0,0,0.34)'; g.shadowBlur = 8 * s; g.shadowOffsetY = 1.5 * s; }
  else g.shadowColor = 'transparent';
}
const F = (E, px, s, peso) => `${peso || 400} ${px * s}px ${E.ft}`;
const FD = (E, px, s) => `${E.wd} ${px * s}px ${E.fd}`;
function pildoraEtiqueta(g, E, s, texto, cx, y, color, px = 11.5) {
  g.save();
  g.font = `700 ${px * s}px ${E.ft}`;
  g.letterSpacing = `${px * 0.18 * s}px`;
  const txt = texto.toUpperCase();
  const tw = g.measureText(txt).width;
  const pw = tw + 22 * s, ph = (px + 11) * s, x = cx - pw / 2;
  g.shadowColor = 'transparent';
  g.fillStyle = a(color, 0.16);
  rr(g, x, y, pw, ph, ph / 2); g.fill();
  g.strokeStyle = a(color, 0.44); g.lineWidth = Math.max(1, s);
  rr(g, x + 0.5, y + 0.5, pw - 1, ph - 1, ph / 2); g.stroke();
  g.fillStyle = E.vivo ? E.fg : color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(txt, cx + px * 0.08 * s, y + ph / 2 + 0.5 * s);
  g.letterSpacing = '0px';
  g.restore();
}
function textoGradV(g, E, ac, y0, y1) {
  if (E.duro || E.n === 'terminal') return E.fg;
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(0.68, E.fg || '#f2f4f8');
  gr.addColorStop(1, a(ac, 0.92));
  return gr;
}
function lbl(g, E, s, t, x, y, color, px = 12) {
  g.font = `700 ${px * s}px ${E.ft}`; g.fillStyle = color; g.letterSpacing = `${px * 0.16 * s}px`;
  const txt = E.prompt ? `~/${t.toLowerCase()}` : t.toUpperCase();
  g.fillText(txt, x, y); const w = g.measureText(txt).width; g.letterSpacing = '0px'; return w;
}
function barra(g, E, s, x, y, w, h, f, color, conPunta = false) {
  f = Math.max(0, Math.min(1, f || 0));
  if (E.duro || E.n === 'terminal') {                          // segmentos
    const n = Math.max(6, Math.round(w / (9 * s))), paso = w / n;
    for (let i = 0; i < n; i++) { g.fillStyle = i < Math.round(f * n) ? color : E.pista; g.fillRect(x + i * paso, y, paso - Math.max(1, 2 * s), h); }
    return;
  }
  const rad = E.barraR * s;
  g.fillStyle = 'rgba(255,255,255,0.12)'; rr(g, x, y, w, h, rad); g.fill();
  if (f > 0) {
    const fw = Math.max(h, w * f);
    const gr = g.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, color); gr.addColorStop(1, E.ac2 || color);
    g.fillStyle = gr; rr(g, x, y, fw, h, rad); g.fill();
    if (conPunta) {
      g.save();
      g.shadowColor = E.ac2 || color; g.shadowBlur = 8 * s;
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(x + fw - h * 0.35, y + h / 2, Math.max(2.5, h * 0.9), 0, 7); g.fill();
      g.restore();
    }
  }
}

function colocar(motor, w, bw, bh, s) {
  const W = motor.canvasUI.width, H = motor.canvasUI.height, m = 12 * s;
  return [Math.round(Math.max(m, Math.min(w.x * W, W - bw - m))), Math.round(Math.max(m, Math.min(w.y * H, H - bh - m)))];
}
function atenuar(motor, w, x, y, bw, bh, dt) {
  const W = motor.canvasUI.width, H = motor.canvasUI.height, m = 10 * (H / 1080);
  const mx = motor.mouse[0] * W, my = motor.mouse[1] * H;
  const encima = !EN_ESTUDIO && !motor.mostrarHuecos && w.atenuar !== false && mx > x - m && mx < x + bw + m && my > y - m && my < y + bh + m;
  w._h = encima ? (w._h || 0) + dt : 0;                  // comodidad: solo se aparta si el cursor se QUEDA encima (0,5 s), no al pasar
  const meta = encima && w._h > 0.5 ? 0.22 : 1;
  w._at = dt > 0 ? (w._at ?? 1) + (meta - (w._at ?? 1)) * (1 - Math.exp(-dt * 9)) : meta;
  return w._at;
}

// Borde degradado que gira (hyprlock/HyDE, RICES_REFERENCIAS tabla 1) SOLO en el widget de muelle que tiene el cursor encima:
// marca cual es el "activo". Una vuelta cada 3 s a 8 pasos por segundo; aparece y se va en ~200 ms. "girar": false lo apaga.
function borde(ctx, motor, w, x, y, bw, bh, s, E, ac, dt, tp) {
  const W = motor.canvasUI.width, H = motor.canvasUI.height, mx = motor.mouse[0] * W, my = motor.mouse[1] * H;
  const encima = !EN_ESTUDIO && w.girar !== false && mx > x && mx < x + bw && my > y && my < y + bh;
  w._g = (w._g || 0) + ((encima ? 1 : 0) - (w._g || 0)) * (1 - Math.exp(-(dt || 0.016) * 15));
  if (w._g < 0.02) return;
  const ang = Math.floor(tp / 125) * (Math.PI / 12) - Math.PI / 2, cx = x + bw / 2, cy = y + bh / 2;   // 24 pasos = 3 s
  const gr = ctx.createConicGradient(ang, cx, cy);
  gr.addColorStop(0, a(ac, 1)); gr.addColorStop(0.2, a(E.ac2, 0.95)); gr.addColorStop(0.45, 'rgba(255,255,255,0.08)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.08)'); gr.addColorStop(0.8, a(E.ac2, 0.95)); gr.addColorStop(1, a(ac, 1));
  ctx.save(); ctx.globalAlpha *= w._g; ctx.strokeStyle = gr; ctx.lineWidth = Math.max(2.5, 3.5 * s);
  ctx.shadowColor = a(ac, 0.9); ctx.shadowBlur = 14 * s;          // halo: un solo trazo por cuadro y en un solo widget
  rr(ctx, x + 1, y + 1, bw - 2, bh - 2, E.r * s); ctx.stroke(); ctx.restore();
}

/**
 * def: nominal(s,w) -> [bw,bh] · clave(motor,w,ahora) · medir(g,s,w,E,motor,ahora) -> {bw,bh,...}
 *      pintar(g,s,w,m,E,ac,motor,ahora) · vivo?(ctx,x,y,s,w,m,E,ac,motor,dt,ahora,alfa) · presente?(motor,w)
 */
let ORDEN = 0;
function registrarRice(tipo, def) {
  registrarWidget(tipo, (motor, ctx, w, dt = 0.016) => {
    const s = motor.escalaWidget(w), W = motor.canvasUI.width, H = motor.canvasUI.height;
    if (w.estilo === 'auto' || ESTILOS[w.estilo]?.usaPaleta) cargarAuto(motor);
    sincronizarMediosLocal(motor);
    const E = estiloDe(w), ac = w.color || E.ac, ahora = Date.now();
    const [nbw, nbh] = def.nominal(s, w);
    const nominal = { x: w.x, y: w.y, w: nbw / W, h: nbh / H };
    if (def.presente) {
      const hay = !!def.presente(motor, w) || motor.mostrarHuecos;
      w._m = dt > 0 ? (w._m ?? 0) + ((hay ? 1 : 0) - (w._m ?? 0)) * (1 - Math.exp(-dt * 7)) : (hay ? 1 : 0);
      if (!hay && w._m < 0.02) return nominal;
    }
    const kc = `${def.clave(motor, w, ahora)}|${s.toFixed(3)}|${E.n}${E.pv ?? ''}|${ac}|${w.ancho}`;
    if (!w._k || w._k.kc !== kc) w._k = { kc, m: def.medir(MEDIR, s, w, E, motor, ahora), c: w._k?.c };
    const k = w._k, { bw, bh } = k.m;
    const mu = muelle(motor, w, bw, bh, s, dt, ctx, ac, E.ac2); // guardado en un borde: sale al acercar el cursor
    if (mu?.ocultar) return { x: mu.x / W, y: mu.y / H, w: bw / W, h: bh / H };
    const [x, y] = mu ? [mu.x, mu.y] : colocar(motor, w, bw, bh, s);
    const conFoto = E.vivo && w.fondo !== false;
    const f = conFoto ? foto(motor, w.refresco ?? 5) : null;
    const fx = mu ? mu.xo : x, fy = mu ? mu.yo : y;            // el cristal se calcula en su sitio abierto: no se repinta al deslizar
    const kb = `${kc}|${conFoto ? `${f.tick}|${fx}|${fy}` : ''}|${w.fondo}`;
    if (k.kb !== kb) {
      const pad = Math.ceil(40 * s), cw = Math.ceil(bw + 2 * pad), ch = Math.ceil(bh + 2 * pad);
      const c = k.c && k.c.width === cw && k.c.height === ch ? k.c : lienzo(cw, ch);
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch); g.translate(pad, pad);
      g.imageSmoothingEnabled = true;
      if (w.fondo !== false && !E.sinPanel) PANEL[E.n](g, bw, bh, s, E, ac, f && { c: f.c, ok: f.ok, W, x: fx, y: fy });
      g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      tinta(g, s, w.fondo === false ? { sinPanel: true } : E, ac);
      def.pintar(g, s, w, k.m, E, ac, motor, ahora);
      k.c = c; k.pad = pad; k.kb = kb;
    }
    // entrada escalonada como el "popin" de end-4: 300 ms con emphasizedDecel, crece de 93 % a 100 % y sube 10 px,
    // 50 ms entre widgets ("animar": false la apaga); de noche brilla un poco menos
    const tp = performance.now();
    if (w._t0 === undefined) w._t0 = tp + (ORDEN++ % 10) * 50;
    const e = w.animar === false || EN_ESTUDIO ? 1 : Math.max(0, Math.min(1, (tp - w._t0) / 300)), suave = CURVAS.decel(e);
    const hr = new Date(ahora).getHours(), noche = w.noche !== false && (hr >= 22 || hr < 6) ? 0.85 : 1;
    const alfaMuelle = mu && mu.asoma <= 0 ? Math.min(1, mu.abierto / 0.22) : 1;
    const alfa = (mu ? alfaMuelle : atenuar(motor, w, x, y, bw, bh, dt)) * (def.presente ? w._m : 1) * suave * noche, ye = y + (mu ? 0 : Math.round((1 - suave) * 10 * s));
    const alfaTotal = alfa * (motor._alfaWidgets ?? 1);
    ctx.save(); ctx.globalAlpha = alfaTotal;
    if (suave < 1 && !mu) { const z = 0.93 + 0.07 * suave, cx = x + bw / 2, cy = ye + bh / 2; ctx.translate(cx, cy); ctx.scale(z, z); ctx.translate(-cx, -cy); }
    ctx.drawImage(k.c, x - k.pad, ye - k.pad);
    if (def.vivo) def.vivo(ctx, x, ye, s, w, k.m, E, ac, motor, dt, ahora, alfaTotal);
    if (mu && E.vivo) borde(ctx, motor, w, x, ye, bw, bh, s, E, ac, dt, tp);
    ctx.restore();
    return { x: mu ? x / W : w.x, y: mu ? y / H : w.y, w: bw / W, h: bh / H };
  });
}

// =====================================================================================
// 1. RELOJ — diez formas; cada estilo trae la suya y `forma` la cambia
// =====================================================================================
const NUM = ['doce', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once'];
const UNI = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const minTxt = (m) => (m < 30 ? UNI[m] : ['treinta', 'cuarenta', 'cincuenta'][Math.floor(m / 10) - 3] + (m % 10 ? ' y ' + UNI[m % 10] : ''));
export function horaEnPalabras(h, m) {
  const hh = NUM[h % 12], art = h % 12 === 1 ? 'la' : 'las';
  if (m === 0) return [`${art} ${hh}`, 'en punto'];
  if (m === 15) return [`${art} ${hh}`, 'y cuarto'];
  if (m === 30) return [`${art} ${hh}`, 'y media'];
  return [`${art} ${hh}`, `y ${minTxt(m)}`];
}
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abfgcd' };
function siete(g, d, x, y, w, h, t, on, off) {
  const P = { a: [t, 0, w - 2 * t, t], b: [w - t, t, t, h / 2 - 1.5 * t], c: [w - t, h / 2 + t / 2, t, h / 2 - 1.5 * t], d: [t, h - t, w - 2 * t, t],
    e: [0, h / 2 + t / 2, t, h / 2 - 1.5 * t], f: [0, t, t, h / 2 - 1.5 * t], g: [t, h / 2 - t / 2, w - 2 * t, t] };
  for (const k in P) { g.fillStyle = SEG[d].includes(k) ? on : off; g.fillRect(x + P[k][0], y + P[k][1], P[k][2], P[k][3]); }
}
function horaDe(w, ahora) {
  const d = new Date(ahora); let h = d.getHours();
  if (w.formato24 === false) h = h % 12 || 12;
  return { d, h, mi: d.getMinutes(), se: d.getSeconds(), txt: `${p2(h)}:${p2(d.getMinutes())}`,
    dia: fmt({ weekday: 'long' }).format(d), fecha: fmt({ day: 'numeric', month: 'long' }).format(d), corta: fmt({ weekday: 'short', day: 'numeric', month: 'short' }).format(d) };
}
function horaDoblePeso(g, E, s, t, cx, y, px, ac) {
  const hh = p2(t.h), mm = p2(t.mi);
  const fH = `600 ${px * s}px ${E.fd}`, fM = `250 ${px * s}px ${E.fd}`, fC = `300 ${px * 0.88 * s}px ${E.fd}`;
  g.font = fH; const wH = g.measureText(hh).width;
  g.font = fC; const wC = g.measureText(':').width + 6 * s;
  g.font = fM; const wM = g.measureText(mm).width;
  const x0 = cx - (wH + wC + wM) / 2;
  g.textAlign = 'left';
  g.font = fH; g.fillStyle = '#ffffff'; g.fillText(hh, x0, y);
  g.font = fC; g.fillStyle = a(ac, 0.85); g.fillText(':', x0 + wH + 3 * s, y - px * 0.08 * s);
  g.font = fM; g.fillStyle = textoGradV(g, E, ac, y - px * 0.78 * s, y + 6 * s); g.fillText(mm, x0 + wH + wC, y);
}
const RELOJ = {
  digital: { tam: [300, 134], pintar(g, s, w, m, E, ac, t) {
    horaDoblePeso(g, E, s, t, m.bw / 2, 78 * s, 72, ac);
    if (w.fecha !== false) pildoraEtiqueta(g, E, s, `${t.dia}, ${t.fecha}`, m.bw / 2, 92 * s, ac, 10.5); } },
  barra: { tam: [330, 150], pintar(g, s, w, m, E, ac, t) {
    g.fillStyle = ac; g.font = FD(E, 92, s); g.fillText(t.txt, 24 * s, 92 * s);
    barra(g, E, s, 28 * s, 104 * s, m.bw - 56 * s, Math.max(2, 2 * s), t.se / 60 + 0.001, ac);
    lbl(g, E, s, t.dia, 28 * s, 132 * s, ac, 13); g.font = F(E, 17, s); g.fillStyle = E.fg; g.textAlign = 'right'; g.fillText(t.fecha, m.bw - 28 * s, 132 * s); } },
  apilado: { tam: [230, 300], pintar(g, s, w, m, E, ac, t) {
    g.font = `${E.wd} ${150 * s}px ${E.fd}`; g.fillStyle = E.fg; g.fillText(p2(t.h), 10 * s, 128 * s);
    g.fillStyle = ac === E.fg ? 'rgba(255,255,255,0.62)' : ac; g.fillText(p2(t.mi), 10 * s, 254 * s);
    g.font = F(E, 17, s, 600); g.fillStyle = E.tenue; g.letterSpacing = `${3 * s}px`; g.fillText(t.corta.toUpperCase(), 16 * s, 288 * s); g.letterSpacing = '0px'; } },
  terminal: { tam: [330, 170], pintar(g, s, w, m, E, ac, t) {
    g.font = F(E, 15, s); g.fillStyle = E.tenue; g.fillText('❯ date +%H:%M', 20 * s, 34 * s);
    g.font = `700 ${72 * s}px ${E.fd}`; g.fillStyle = ac; g.fillText(t.txt, 18 * s, 104 * s);
    g.font = F(E, 15, s); g.fillStyle = E.tenue; g.fillText('❯ date +%A', 20 * s, 132 * s);
    g.fillStyle = E.fg; g.fillText(`${t.dia} ${t.fecha}`, 20 * s, 154 * s); } },
  segmentos: { tam: [340, 160], pintar(g, s, w, m, E, ac, t) {
    const dw = 52 * s, dh = 92 * s, th = Math.max(3, Math.round(9 * s)), y = 24 * s; let x = 26 * s;
    g.fillStyle = '#0d1330'; g.fillRect(16 * s, 14 * s, m.bw - 32 * s, dh + 20 * s);
    for (const [i, ch] of [...t.txt].entries()) {
      if (ch === ':') { g.fillStyle = ac; g.fillRect(x + 4 * s, y + dh * 0.28, th, th); g.fillRect(x + 4 * s, y + dh * 0.64, th, th); x += 26 * s; }
      else { siete(g, +ch, x, y, dw, dh, th, i < 2 ? E.fg : ac, '#1a2350'); x += dw + 12 * s; }
    }
    g.font = `700 ${15 * s}px ${E.ft}`; g.fillStyle = E.tenue; g.fillText(t.corta.toUpperCase(), 20 * s, 148 * s); } },
  contorno: { tam: [340, 150], pintar(g, s, w, m, E, ac, t) {
    g.font = `700 ${92 * s}px ${E.fd}`; g.textAlign = 'center'; g.lineJoin = 'round';
    const gr = g.createLinearGradient(0, 0, m.bw, 0); gr.addColorStop(0, ac); gr.addColorStop(1, E.ac2);
    g.shadowColor = ac; g.shadowBlur = 18 * s; g.strokeStyle = gr; g.lineWidth = 2.5 * s; g.strokeText(t.txt, m.bw / 2, 96 * s);
    g.shadowBlur = 8 * s; g.font = F(E, 16, s, 600); g.fillStyle = E.fg; g.letterSpacing = `${3 * s}px`; g.fillText(t.corta.toUpperCase(), m.bw / 2, 128 * s); g.letterSpacing = '0px'; } },
  analogico: { tam: [210, 250], pintar(g, s, w, m, E, ac, t) {
    const cx = m.bw / 2, cy = 104 * s, R = 82 * s;
    g.strokeStyle = E.pista; g.lineWidth = 3 * s; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    for (let i = 0; i < 12; i++) { const an = i * Math.PI / 6, l = i % 3 ? 6 : 12; g.strokeStyle = i % 3 ? E.tenue : E.fg; g.lineWidth = (i % 3 ? 1.5 : 3) * s;
      g.beginPath(); g.moveTo(cx + Math.sin(an) * (R - l * s - 4 * s), cy - Math.cos(an) * (R - l * s - 4 * s)); g.lineTo(cx + Math.sin(an) * (R - 4 * s), cy - Math.cos(an) * (R - 4 * s)); g.stroke(); }
    const mano = (an, l, gr, c) => { g.strokeStyle = c; g.lineWidth = gr * s; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(an) * l * s, cy - Math.cos(an) * l * s); g.stroke(); };
    mano(((t.d.getHours() % 12) + t.mi / 60) * Math.PI / 6, 44, 5, E.fg); mano(t.mi * Math.PI / 30, 66, 3.5, ac);
    g.fillStyle = ac; g.beginPath(); g.arc(cx, cy, 5 * s, 0, 7); g.fill();
    g.font = F(E, 16, s, 500); g.fillStyle = E.tenue; g.textAlign = 'center'; g.fillText(t.corta, cx, 228 * s); } },
  anillo: { tam: [236, 256], pintar(g, s, w, m, E, ac, t) {
    const cx = m.bw / 2, cy = 112 * s, R = 86 * s, f = (t.d.getHours() * 60 + t.mi) / 1440;
    const ang = -Math.PI / 2 + f * 2 * Math.PI;
    g.save(); g.shadowColor = 'transparent';
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.arc(cx, cy, R - 4 * s, 0, 7); g.fill();
    g.lineWidth = 9 * s; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    const gr = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R); gr.addColorStop(0, ac); gr.addColorStop(1, E.ac2 || ac);
    g.shadowColor = a(ac, 0.72); g.shadowBlur = 12 * s;
    g.strokeStyle = gr; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, ang); g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R, 3.6 * s, 0, 7); g.fill();
    g.restore();
    g.textAlign = 'center'; g.font = FD(E, 48, s); g.fillStyle = textoGradV(g, E, ac, cy - 28 * s, cy + 16 * s); g.fillText(t.txt, cx, cy + 10 * s);
    g.font = F(E, 12.5, s, 700); g.fillStyle = ac; g.fillText(`${Math.round(f * 100)} % DEL DÍA`, cx, cy + 36 * s);
    pildoraEtiqueta(g, E, s, t.corta, cx, 214 * s, ac, 11.5); } },
  palabras: { tam: [360, 160], pintar(g, s, w, m, E, ac, t) {
    const [l1, l2] = horaEnPalabras(t.d.getHours(), t.mi);
    g.font = F(E, 14, s, 700); g.fillStyle = E.tenue; g.fillText(t.d.getHours() % 12 === 1 ? 'ES' : 'SON', 24 * s, 34 * s);
    g.font = `700 ${40 * s}px ${E.fd}`; g.fillStyle = ac; g.fillText(recortar(g, l1.toUpperCase(), m.bw - 44 * s), 22 * s, 78 * s);
    g.font = `700 ${26 * s}px ${E.fd}`; g.fillStyle = E.fg; g.fillText(recortar(g, l2.toUpperCase(), m.bw - 44 * s), 24 * s, 112 * s);
    g.font = F(E, 14, s); g.fillStyle = E.tenue; g.fillText(`${t.corta} · ${t.txt}`.toUpperCase(), 24 * s, 142 * s); } },
  bloques: { tam: [350, 170], pintar(g, s, w, m, E, ac, t) {
    const bw = 66 * s, bh = 96 * s, y = 20 * s; let x = 20 * s;
    g.font = `${E.wd} ${70 * s}px ${E.fd}`; g.textAlign = 'center';
    for (const [i, ch] of [...t.txt.replace(':', '')].entries()) {
      g.fillStyle = E.pista; rr(g, x, y, bw, bh, 10 * s); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, y + bh / 2 - s, bw, Math.max(1, 2 * s));
      g.fillStyle = i < 2 ? E.fg : ac; g.fillText(ch, x + bw / 2, y + 72 * s);
      x += bw + (i === 1 ? 26 : 8) * s;
    }
    g.fillStyle = ac; g.beginPath(); g.arc(20 * s + 2 * bw + 21 * s, y + 34 * s, 4 * s, 0, 7); g.arc(20 * s + 2 * bw + 21 * s, y + 62 * s, 4 * s, 0, 7); g.fill();
    g.font = F(E, 15, s, 600); g.fillStyle = E.tenue; g.textAlign = 'left'; g.fillText(`${mayus1(t.dia)}, ${t.fecha}`, 22 * s, 150 * s); } },
  // como la pantalla de bloqueo de hyprlock: hora protagonista con contraste de peso y proporcion estilizada
  grande: { tam: [380, 178], pintar(g, s, w, m, E, ac, t) {
    pildoraEtiqueta(g, E, s, t.dia, m.bw / 2, 16 * s, ac, 11);
    horaDoblePeso(g, E, s, t, m.bw / 2, 128 * s, 108, ac);
    if (w.fecha !== false) {
      g.textAlign = 'center';
      g.font = F(E, 14.5, s, 500); g.fillStyle = E.tenue; g.letterSpacing = `${1.4 * s}px`;
      g.fillText(mayus1(t.fecha), m.bw / 2, 154 * s); g.letterSpacing = '0px';
    } } },
};
export const FORMAS_RELOJ = Object.keys(RELOJ);
const formaDe = (w) => RELOJ[w.forma] || RELOJ[estiloDe(w).reloj];
registrarRice('rreloj', {
  nominal: (s, w) => formaDe(w).tam.map((v) => v * s),
  clave: (motor, w, ahora) => `${Math.floor(ahora / 60000)}|${w.forma}|${w.formato24}|${w.fecha !== false}`,
  medir: (g, s, w) => { const [bw, bh] = formaDe(w).tam; return { bw: Math.round(bw * s), bh: Math.round(bh * s) }; },
  pintar: (g, s, w, m, E, ac, motor, ahora) => formaDe(w).pintar(g, s, w, m, E, ac, horaDe(w, ahora)),
  vivo(ctx, x, y, s, w, m, E, ac, motor, dt, ahora) {          // lo unico por cuadro: el segundero
    if (w.segundos === false) return;
    const f = (ahora % 60000) / 60000, forma = w.forma || E.reloj;
    if (forma === 'analogico') {
      const cx = x + m.bw / 2, cy = y + 104 * s, an = f * 2 * Math.PI;
      ctx.strokeStyle = E.mal; ctx.lineWidth = Math.max(1, 1.5 * s); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(an) * 72 * s, cy - Math.cos(an) * 72 * s); ctx.stroke();
    } else if (forma === 'barra') { ctx.fillStyle = ac; ctx.fillRect(x + 28 * s + (m.bw - 56 * s) * f - 1.5 * s, y + 101 * s, 3 * s, 8 * s); }
    else if (forma === 'digital' || forma === 'bloques' || forma === 'contorno' || forma === 'grande') {
      const bx = x + 32 * s, by = y + m.bh - 10 * s, bw = m.bw - 64 * s, bh = Math.max(2, 2.5 * s);
      ctx.save(); ctx.fillStyle = 'rgba(255,255,255,0.10)'; rr(ctx, bx, by, bw, bh, bh); ctx.fill();
      const fw = Math.max(bh, bw * f);
      const gr = ctx.createLinearGradient(bx, 0, bx + bw, 0); gr.addColorStop(0, ac); gr.addColorStop(1, E.ac2 || ac);
      ctx.fillStyle = gr; rr(ctx, bx, by, fw, bh, bh); ctx.fill();
      ctx.shadowColor = E.ac2 || ac; ctx.shadowBlur = 7 * s;
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx + fw, by + bh / 2, Math.max(2.2, 2.6 * s), 0, 7); ctx.fill();
      ctx.restore();
    } else if (forma === 'terminal') { if (ahora % 1000 < 500) { ctx.fillStyle = ac; ctx.fillRect(x + m.bw - 34 * s, y + 141 * s, 9 * s, 16 * s); } }
  },
});

// =====================================================================================
// 2. CALENDARIO
// =====================================================================================
registrarRice('rcalendario', {
  nominal: (s) => [300 * s, 290 * s],
  clave: (motor, w, ahora) => `${new Date(ahora).toDateString()}|${w.agenda === '' ? 0 : datosJSON(motor, w.agenda || 'datos/agenda.json').v}`,
  medir: (g, s) => ({ bw: Math.round(300 * s), bh: Math.round(290 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const hoy = new Date(ahora), y = hoy.getFullYear(), mes = hoy.getMonth(), ini = (new Date(y, mes, 1).getDay() + 6) % 7, n = new Date(y, mes + 1, 0).getDate();
    const ev = new Set(((w.agenda === '' ? null : datosJSON(motor, w.agenda || 'datos/agenda.json').valor)?.eventos || []).filter((e) => !e.hecha).map((e) => e.fecha));
    lbl(g, E, s, fmt({ month: 'long' }).format(hoy), 22 * s, 36 * s, ac, 15);
    g.font = F(E, 14, s); g.fillStyle = E.tenue; g.textAlign = 'right'; g.fillText(String(y), m.bw - 22 * s, 36 * s);
    const cw = (m.bw - 36 * s) / 7, x0 = 18 * s; g.textAlign = 'center';
    g.font = F(E, 12, s, 700); ['L', 'M', 'X', 'J', 'V', 'S', 'D'].forEach((d, i) => { g.fillStyle = i > 4 ? ac : E.tenue; g.fillText(d, x0 + cw * (i + 0.5), 64 * s); });
    for (let d = 1; d <= n; d++) {
      const c = (ini + d - 1) % 7, f = Math.floor((ini + d - 1) / 7), cx = x0 + cw * (c + 0.5), cy = 92 * s + f * 34 * s, esHoy = d === hoy.getDate();
      if (esHoy) { g.save(); g.shadowColor = a(ac, 0.72); g.shadowBlur = 10 * s; const grH = g.createLinearGradient(cx - 14 * s, cy - 18 * s, cx + 14 * s, cy + 10 * s); grH.addColorStop(0, ac); grH.addColorStop(1, E.ac2 || ac); g.fillStyle = grH; if (E.duro || E.r < 6) g.fillRect(cx - 15 * s, cy - 19 * s, 30 * s, 28 * s); else { rr(g, cx - 15 * s, cy - 19 * s, 30 * s, 28 * s, 10 * s); g.fill(); } g.restore(); }
      g.font = F(E, 15, s, esHoy ? 700 : 400); g.fillStyle = esHoy ? (E.n === 'liquido' || E.n === 'minimal' ? '#10182c' : '#101018') : c > 4 ? E.tenue : E.fg;
      g.fillText(String(d), cx, cy);
      if (ev.has(`${y}-${p2(mes + 1)}-${p2(d)}`) && !esHoy) { g.fillStyle = E.ac2; g.fillRect(cx - 2 * s, cy + 5 * s, 4 * s, 4 * s); }
    }
  },
});

// =====================================================================================
// 3. SISTEMA (nativo de flor_shell via window.__florEstado; respaldo en datos/sistema.json)  ·  4. BATERIA
// =====================================================================================
const BAT = { v: null, pedido: false };
function bateria() {
  const loc = window.__florEstado;
  if (loc && typeof loc.bat === 'number' && Date.now() - (loc.t || 0) < 20000) {
    return { nivel: Math.round(loc.bat), cargando: !!loc.cargando };
  }
  if (!BAT.pedido && navigator.getBattery) { BAT.pedido = true;
    navigator.getBattery().then((b) => { const f = () => { BAT.v = { nivel: Math.round(b.level * 100), cargando: b.charging }; }; f(); b.onlevelchange = f; b.onchargingchange = f; }).catch(() => {}); }
  return BAT.v;
}
const sisDe = (motor, w) => {
  const loc = window.__florEstado;
  if (loc && typeof loc.cpu === 'number' && Date.now() - (loc.t || 0) < 20000) {
    return { d: loc, v: Math.floor((loc.t || 0) / 1000) };
  }
  const f = datosJSON(motor, w.fuente || 'datos/sistema.json', 30000);
  const d = f.valor && Date.now() - (f.valor.t || 0) < (w.caduca || 600) * 1000 ? f.valor : null;
  return { d, v: f.v };
};
registrarRice('rsistema', {
  nominal: (s) => [300 * s, 152 * s],
  clave: (motor, w, ahora) => { const { d, v } = sisDe(motor, w); return `${v}|${d ? `${Math.round(d.cpu || 0)}-${Math.round(d.ram || 0)}-${d.disco ?? 'x'}` : 'x'}|${Math.floor(ahora / 60000)}|${navigator.onLine}|${w.forma}`; },
  medir: (g, s) => ({ bw: Math.round(300 * s), bh: Math.round(152 * s) }),
  pintar(g, s, w, m, E, ac, motor) {
    const { d } = sisDe(motor, w);
    lbl(g, E, s, 'Sistema', 22 * s, 34 * s, ac);
    const online = !!navigator.onLine;
    const redTxt = d?.red || (online ? 'En línea' : 'Sin red');
    g.font = F(E, 12, s, 600); g.fillStyle = E.tenue; g.textAlign = 'right'; g.fillText(redTxt, m.bw - 22 * s, 34 * s);
    const rw = g.measureText(redTxt).width;
    g.save(); g.shadowColor = online ? E.ok : E.mal; g.shadowBlur = 6 * s; g.fillStyle = online ? E.ok : E.mal;
    g.beginPath(); g.arc(m.bw - 29 * s - rw, 30 * s, 3.2 * s, 0, 7); g.fill(); g.restore();
    const datos = [['CPU', d?.cpu, ac], ['RAM', d?.ram, E.ac2 || ac], ['DISCO', d?.disco, E.ok || ac]];
    // "forma": "anillos" (medidores circulares luminosos; por defecto en estilos redondeados) o "barras"
    if ((w.forma || (E.duro || E.r < 6 ? 'barras' : 'anillos')) === 'anillos') {
      datos.forEach(([n, v, cBase], i) => {
        const cx = (58 + i * 92) * s, cy = 86 * s, R = 29 * s, ok = typeof v === 'number';
        const crit = ok && v > 85, col = crit ? E.mal : cBase, frac = ok ? Math.min(1, Math.max(0, v / 100)) : 0;
        const ang = -Math.PI / 2 + frac * 2 * Math.PI;
        g.save(); g.shadowColor = 'transparent';
        g.fillStyle = 'rgba(0,0,0,0.24)'; g.beginPath(); g.arc(cx, cy, R - 3 * s, 0, 7); g.fill();
        g.lineWidth = 6.5 * s; g.lineCap = 'round';
        g.strokeStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
        if (ok && frac > 0.01) {
          const gr = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
          gr.addColorStop(0, col); gr.addColorStop(1, crit ? E.mal : '#ffffff');
          g.shadowColor = a(col, 0.72); g.shadowBlur = 10 * s;
          g.strokeStyle = gr; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2, ang); g.stroke();
          g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R, 2.8 * s, 0, 7); g.fill();
        }
        g.restore();
        g.textAlign = 'center'; g.font = F(E, 18, s, 700); g.fillStyle = crit ? E.mal : E.fg;
        g.fillText(ok ? `${Math.round(v)}%` : '--', cx, cy + 6.5 * s);
        g.font = F(E, 11, s, 700); g.fillStyle = E.tenue; g.letterSpacing = `${1.4 * s}px`;
        g.fillText(n, cx, 137 * s); g.letterSpacing = '0px';
      });
      return;
    }
    datos.forEach(([n, v], i) => {
      const y = 66 * s + i * 34 * s, ok = typeof v === 'number';
      g.textAlign = 'left'; g.font = F(E, 13, s, 700); g.fillStyle = E.tenue; g.fillText(n, 22 * s, y);
      g.textAlign = 'right'; g.font = F(E, 15, s, 600); g.fillStyle = ok && v > 85 ? E.mal : E.fg; g.fillText(ok ? `${Math.round(v)} %` : '--', m.bw - 22 * s, y);
      g.save(); g.shadowColor = 'transparent'; barra(g, E, s, 78 * s, y - 9 * s, m.bw - 160 * s, 8 * s, ok ? v / 100 : 0, ok && v > 85 ? E.mal : ac); g.restore();
    });
  },
});
registrarRice('rbateria', {
  nominal: (s, w) => [(w.ancho || 300) * s, 88 * s],
  clave: () => { const b = bateria(); return b ? `${b.nivel}|${b.cargando}` : 'sin'; },
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 300) * s), bh: Math.round(88 * s) }),
  pintar(g, s, w, m, E, ac) {
    const b = bateria(), n = b ? b.nivel : null, col = n !== null && n <= 20 && !b.cargando ? E.mal : b?.cargando ? E.ok : ac;
    lbl(g, E, s, 'Batería', 20 * s, 30 * s, ac, 11);
    const estTxt = b ? (b.cargando ? 'CARGANDO' : n <= 20 ? 'BAJA' : 'EN USO') : 'SIN DATO';
    g.font = F(E, 10.5, s, 700); g.fillStyle = col; g.textAlign = 'right'; g.fillText(estTxt, m.bw - 20 * s, 30 * s);
    g.save(); g.shadowColor = col; g.shadowBlur = 6 * s; g.fillStyle = col;
    g.beginPath(); g.arc(m.bw - 27 * s - g.measureText(estTxt).width, 26 * s, 3 * s, 0, 7); g.fill(); g.restore();
    g.textAlign = 'left'; g.font = `700 ${28 * s}px ${E.fd}`; g.fillStyle = textoGradV(g, E, col, 36 * s, 68 * s);
    const numTxt = n === null ? '--' : `${n}`;
    g.fillText(numTxt, 20 * s, 66 * s);
    const wn = g.measureText(numTxt).width; g.font = F(E, 14, s, 700); g.fillStyle = E.tenue; g.fillText('%', 24 * s + wn, 66 * s);
    const bx = 94 * s, by = 52 * s, bw = m.bw - 114 * s, bh = 8 * s;
    g.save(); g.shadowColor = 'transparent';
    g.fillStyle = 'rgba(255,255,255,0.12)'; rr(g, bx, by, bw, bh, bh); g.fill();
    if (n !== null && n > 0) {
      const fw = Math.max(bh, bw * n / 100);
      const gr = g.createLinearGradient(bx, 0, bx + bw, 0); gr.addColorStop(0, col); gr.addColorStop(1, E.ac2 || col);
      g.shadowColor = a(col, 0.7); g.shadowBlur = 9 * s;
      g.fillStyle = gr; rr(g, bx, by, fw, bh, bh); g.fill();
    }
    g.restore();
  },
});

// =====================================================================================
// 5. MUSICA  ·  6. ESPECTRO (sincronizado en local desde window.__florEstado.medios)
// =====================================================================================
let MEDIO_CLAVE = '';
function sincronizarMediosLocal(motor) {
  const m = window.__florEstado?.medios;
  if (!m) { if (motor._medioLocal) { motor.cancion = null; motor._medioLocal = false; } return; }
  const clave = `${m.titulo || ''}|${m.artista || ''}`;
  const ahora = performance.now();
  if (clave !== MEDIO_CLAVE || !motor.cancion) {
    MEDIO_CLAVE = clave;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `http://cara.localhost/${Date.now()}`;
    motor.cancion = { titulo: m.titulo || 'Sonando', artista: m.artista || '', sonando: !!m.sonando, pos: +m.pos || 0, dur: +m.dur || 0, tPos: ahora, portada: img };
    motor._medioLocal = true;
  } else if (motor._medioLocal && motor.cancion) {
    motor.cancion.sonando = !!m.sonando;
    if (typeof m.pos === 'number') { motor.cancion.pos = m.pos; motor.cancion.tPos = ahora; }
    if (typeof m.dur === 'number') motor.cancion.dur = m.dur;
  }
}
const suena = (motor) => motor.cancion || (motor.audio && performance.now() - motor.ultimoAudio < 600);
function barrasVivas(ctx, w, motor, dt, x, base, ancho, alto, n, s, E, ac, alfa) {
  const b = (w._b && w._b.length === n ? w._b : (w._b = new Float32Array(n).fill(0.04)));
  const vivo = motor.audio && performance.now() - motor.ultimoAudio < 600;
  const sonando = !vivo && motor.cancion?.sonando === true;
  const paso = ancho / n, k = 1 - Math.exp(-Math.max(0.001, dt) * 14), t = performance.now() * 0.001;
  for (let i = 0; i < n; i++) {
    let obj = 0.04;
    if (vivo) {
      const idx = Math.min(motor.audio.length - 1, Math.floor((i / n) * motor.audio.length));
      obj = Math.min(1, (motor.audio[idx] || 0) * 1.15);
    } else if (sonando) {
      const f = i / Math.max(1, n - 1), env = Math.sin(f * Math.PI);
      const onda = 0.42 + 0.28 * Math.sin(t * 4.2 + i * 0.55) + 0.20 * Math.sin(t * 7.3 - i * 0.9) + 0.14 * Math.cos(t * 11.1 + i * 1.3);
      obj = Math.max(0.08, Math.min(0.95, onda * (0.45 + 0.55 * env)));
    }
    b[i] += (obj - b[i]) * k;
    let h = Math.max(2 * s, b[i] * alto);
    ctx.fillStyle = i % 2 ? (E.ac2 || ac) : ac; ctx.globalAlpha = alfa * (0.48 + b[i] * 0.52);
    if (E.duro || E.n === 'terminal' || E.n === 'gruvbox') { const u = 5 * s; h = Math.max(u, Math.round(h / u) * u); for (let yy = 0; yy < h; yy += u) ctx.fillRect(x + i * paso, base - yy - u + s, paso * 0.72, u - s); }
    else { const bwBar = Math.max(2, paso * 0.62); rr(ctx, x + i * paso, base - h, bwBar, h, bwBar / 2); ctx.fill(); }
  }
  ctx.globalAlpha = alfa;
}
registrarRice('rmusica', {
  nominal: (s, w) => [(w.ancho || 300) * s, 98 * s],
  presente: (motor, w) => w.siempre || suena(motor),
  clave: (motor) => { const c = motor.cancion; return `${c?.titulo}|${c?.artista}|${!!c?.sonando}|${!!(c?.portada?.complete && c.portada.naturalWidth)}`; },
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 300) * s), bh: Math.round(98 * s) }),
  pintar(g, s, w, m, E, ac, motor) {
    const c = motor.cancion, ok = !!(c?.portada?.complete && c.portada.naturalWidth), l = 70 * s, mg = 14 * s, r = E.duro ? 0 : Math.min(E.r, 13) * s;
    // Bano ambiental sutil de la portada dentro del cristal (estilo Dynamic Island)
    if (ok && !E.sinPanel && !E.duro) {
      g.save(); rr(g, 0, 0, m.bw, m.bh, E.r * s); g.clip();
      g.globalAlpha = 0.24; g.filter = `blur(${Math.round(18 * s)}px) saturate(1.9)`;
      g.drawImage(c.portada, -10 * s, -10 * s, m.bw * 0.65, m.bh + 20 * s);
      g.filter = 'none'; g.restore();
    }
    g.save(); g.shadowColor = 'rgba(0,0,0,0.42)'; g.shadowBlur = 12 * s; g.shadowOffsetY = 4 * s;
    rr(g, mg, mg, l, l, r); g.fillStyle = a(ac, 0.18); g.fill(); g.restore();
    g.save(); g.shadowColor = 'transparent'; rr(g, mg, mg, l, l, r); g.clip();
    if (ok) g.drawImage(c.portada, mg, mg, l, l); else { g.fillStyle = a(ac, 0.25); g.fillRect(mg, mg, l, l); g.fillStyle = E.fg; g.font = F(E, 28, s, 700); g.textAlign = 'center'; g.fillText('♪', mg + l / 2, mg + l / 2 + 10 * s); }
    g.restore();
    g.save(); g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = Math.max(1, s); rr(g, mg + 0.5, mg + 0.5, l - 1, l - 1, r); g.stroke(); g.restore();
    const tx = mg + l + 13 * s, max = m.bw - tx - 15 * s;
    g.font = F(E, 15.5, s, 700); g.fillStyle = E.fg; g.fillText(recortar(g, c?.titulo || 'Sin reproducción', max - 14 * s), tx, mg + 18 * s);
    g.save(); g.shadowColor = c?.sonando ? E.ok : 'transparent'; g.shadowBlur = 7 * s;
    g.fillStyle = c?.sonando ? E.ok : E.tenue; g.beginPath(); g.arc(m.bw - 17 * s, mg + 12 * s, 3.5 * s, 0, 7); g.fill(); g.restore();
    g.font = F(E, 12.5, s, 500); g.fillStyle = E.tenue; g.fillText(recortar(g, c?.artista || (c ? (c.sonando ? 'Reproduciendo' : 'En pausa') : 'Spotify · Vivaldi'), max), tx, mg + 36 * s);
    m.tx = tx; m.max = max;
  },
  vivo(ctx, x, y, s, w, m, E, ac, motor, dt, ahora, alfa) {
    const c = motor.cancion;
    if (c?.dur > 0 && m.tx) {
      const elap = c.sonando ? (performance.now() - (c.tPos || performance.now())) / 1000 : 0;
      const pos = Math.max(0, Math.min(c.dur, (c.pos || 0) + elap));
      const py = y + 58 * s;
      ctx.save(); ctx.globalAlpha = alfa;
      barra(ctx, E, s, x + m.tx, py, m.max, 4 * s, pos / c.dur, ac, true);
      ctx.restore();
    }
    if (w.barras !== false && m.tx) barrasVivas(ctx, w, motor, dt, x + m.tx, y + m.bh - 13 * s, m.max, c?.dur > 0 ? 18 * s : 24 * s, 24, s, E, ac, alfa);
  },
});
registrarRice('respectro', {
  nominal: (s, w) => [(w.ancho || 420) * s, 120 * s],
  presente: (motor, w) => w.siempre || suena(motor),
  clave: () => 'e',
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 420) * s), bh: Math.round(120 * s) }),
  pintar(g, s, w, m, E, ac) { g.save(); g.shadowColor = 'transparent'; g.fillStyle = E.pista; g.fillRect(20 * s, m.bh - 20 * s, m.bw - 40 * s, Math.max(1, s)); g.restore(); },
  vivo(ctx, x, y, s, w, m, E, ac, motor, dt, ahora, alfa) { barrasVivas(ctx, w, motor, dt, x + 20 * s, y + m.bh - 22 * s, m.bw - 40 * s, m.bh - 44 * s, w.barras || 40, s, E, ac, alfa); },
});

// =====================================================================================
// 7. CLIMA (opcional y apagado: sin "activo": true + lat/lon no hace NINGUNA peticion; Open-Meteo, sin clave)
// =====================================================================================
const WMO = [[0, 'Despejado', '☀'], [3, 'Nubes', '☁'], [48, 'Niebla', '≋'], [57, 'Llovizna', '☂'], [67, 'Lluvia', '☂'], [77, 'Nieve', '❄'], [82, 'Chubascos', '☂'], [86, 'Nieve', '❄'], [99, 'Tormenta', '⚡']];
const CLIMA = new Map();
function climaDe(w) {
  if (!w.activo || typeof w.lat !== 'number' || typeof w.lon !== 'number') return null;
  const id = `rice.clima.${w.lat.toFixed(2)},${w.lon.toFixed(2)}`;
  let c = CLIMA.get(id);
  if (!c) { c = { v: 0, d: null, t: 0, pidiendo: false }; try { c.d = JSON.parse(localStorage.getItem(id)); } catch { c.d = null; } CLIMA.set(id, c); }
  if (!c.pidiendo && Date.now() - c.t > (w.cadaMin || 30) * 60000) {
    c.pidiendo = true; c.t = Date.now();
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${w.lat.toFixed(2)}&longitude=${w.lon.toFixed(2)}&current=temperature_2m,apparent_temperature,weather_code&timezone=auto`, { referrerPolicy: 'no-referrer', credentials: 'omit' })
      .then((r) => r.json()).then((j) => { c.d = { t: Date.now(), temp: j.current.temperature_2m, sens: j.current.apparent_temperature, cod: j.current.weather_code }; c.v++; try { localStorage.setItem(id, JSON.stringify(c.d)); } catch { /* sin almacenamiento */ } })
      .catch(() => {}).finally(() => { c.pidiendo = false; });
  }
  return c;
}
registrarRice('rclima', {
  nominal: (s) => [280 * s, 120 * s],
  clave: (motor, w, ahora) => `${climaDe(w)?.v}|${w.activo}|${Math.floor(ahora / 600000)}`,
  medir: (g, s) => ({ bw: Math.round(280 * s), bh: Math.round(120 * s) }),
  pintar(g, s, w, m, E, ac) {
    const d = climaDe(w)?.d;
    lbl(g, E, s, w.ciudad || 'Clima', 22 * s, 34 * s, ac);
    if (!d) { g.font = F(E, 15, s); g.fillStyle = E.tenue; g.fillText(w.activo ? 'Sin conexión' : 'Apagado (activo: true + lat/lon)', 22 * s, 76 * s); return; }
    const [, nombre, icono] = WMO.find(([c]) => d.cod <= c) || WMO[1];
    g.font = FD(E, 50, s); g.fillStyle = E.fg; g.fillText(`${Math.round(d.temp)}°`, 20 * s, 92 * s);
    g.font = `400 ${40 * s}px "Segoe UI Symbol",sans-serif`; g.fillStyle = ac; g.textAlign = 'right'; g.fillText(icono, m.bw - 22 * s, 66 * s);
    g.font = F(E, 14, s, 600); g.fillStyle = E.fg; g.fillText(nombre, m.bw - 22 * s, 88 * s);
    g.font = F(E, 12, s); g.fillStyle = E.tenue; g.fillText(`Sensación ${Math.round(d.sens)}°${Date.now() - d.t > 3 * 3600e3 ? ' · dato viejo' : ''}`, m.bw - 22 * s, 106 * s);
  },
});

// =====================================================================================
// 8. AGENDA (datos/agenda.json)  ·  9. NOTA (texto fijo o datos/frases.json)
// =====================================================================================
registrarRice('ragenda', {
  nominal: (s, w) => [340 * s, (64 + (w.maximo || 4) * 34) * s],
  clave: (motor, w, ahora) => `${datosJSON(motor, w.fuente || 'datos/agenda.json').v}|${new Date(ahora).toDateString()}`,
  medir(g, s, w, E, motor, ahora) {
    const ev = (datosJSON(motor, w.fuente || 'datos/agenda.json').valor?.eventos || []).filter((e) => !e.hecha && dia(e.fecha))
      .map((e) => ({ ...e, n: diasHasta(dia(e.fecha), ahora) })).filter((e) => e.n >= -3 && e.n <= (w.dias || 30)).sort((p, q) => p.n - q.n).slice(0, w.maximo || 4);
    return { ev, bw: Math.round(340 * s), bh: Math.round((58 + Math.max(1, ev.length) * 34) * s) };
  },
  pintar(g, s, w, m, E, ac) {
    lbl(g, E, s, w.titulo || 'Agenda', 22 * s, 34 * s, ac);
    if (!m.ev.length) { g.font = F(E, 15, s); g.fillStyle = E.tenue; g.fillText('Nada pendiente', 22 * s, 70 * s); return; }
    m.ev.forEach((e, i) => {
      const y = 68 * s + i * 34 * s, col = e.n < 0 ? E.mal : e.n <= 1 ? ac : E.tenue, cuando = e.n < 0 ? 'VENCIDA' : e.n === 0 ? 'HOY' : e.n === 1 ? 'MAÑANA' : `${e.n} D`;
      g.save(); g.shadowColor = 'transparent'; g.fillStyle = e.tipo === 'examen' ? E.mal : e.tipo === 'entrega' ? ac : E.ac2; g.fillRect(22 * s, y - 13 * s, 4 * s, 18 * s); g.restore();
      g.textAlign = 'right'; g.font = F(E, 12, s, 700); g.fillStyle = col; g.fillText(cuando, m.bw - 22 * s, y);
      const wc = g.measureText(cuando).width; g.textAlign = 'left'; g.font = F(E, 15, s, 500); g.fillStyle = E.fg; g.fillText(recortar(g, e.titulo || '', m.bw - 76 * s - wc), 36 * s, y);
    });
  },
});
const FRASES = ['Un paso cada día.', 'Primero lo importante.', 'Hecho es mejor que perfecto.'];
// 11. CUENTA ATRAS (traida del kit de Vitral, 16-11): dias que faltan a `fecha` y, con `desde`, barra de lo recorrido.
registrarRice('rcuenta', {
  nominal: (s, w) => [(w.ancho || 300) * s, 128 * s],
  clave: (motor, w, ahora) => `${w.fecha}|${w.desde}|${w.titulo}|${new Date(ahora).toDateString()}`,
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 300) * s), bh: Math.round(128 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    lbl(g, E, s, w.titulo || 'Cuenta atrás', 22 * s, 34 * s, ac);
    const f = dia(w.fecha);
    if (!f) { g.font = F(E, 15, s); g.fillStyle = E.tenue; g.fillText('Falta "fecha": AAAA-MM-DD', 22 * s, 76 * s); return; }
    const n = diasHasta(f, ahora);
    g.font = FD(E, 48, s); g.fillStyle = n < 0 ? E.tenue : E.fg; g.fillText(String(Math.abs(n)), 20 * s, 84 * s);
    const wn = g.measureText(String(Math.abs(n))).width;
    g.font = F(E, 15, s, 600); g.fillStyle = E.tenue;
    g.fillText(n === 0 ? 'es hoy' : n < 0 ? (n === -1 ? 'día desde' : 'días desde') : (n === 1 ? 'día' : 'días'), 30 * s + wn, 82 * s);
    const d0 = dia(w.desde);
    if (d0 && f > d0) {
      const k = Math.max(0, Math.min(1, (ahora - d0) / (f - d0))), x = 22 * s, y = 100 * s, bw = m.bw - 44 * s, h = 6 * s, r = Math.min(E.barraR, 3) * s;
      g.fillStyle = E.pista; rr(g, x, y, bw, h, r); g.fill();
      g.fillStyle = ac; rr(g, x, y, Math.max(h, bw * k), h, r); g.fill();
    }
  },
});

registrarRice('rnota', {
  nominal: (s, w) => [(w.ancho || 320) * s, 130 * s],
  clave: (motor, w, ahora) => `${w.texto}|${w.texto ? 0 : datosJSON(motor, w.fuente || 'datos/frases.json', 300000).v}|${new Date(ahora).toDateString()}`,
  medir(g, s, w, E, motor, ahora) {
    let txt = w.texto, autor = w.autor || '';
    if (!txt) { const j = datosJSON(motor, w.fuente || 'datos/frases.json', 300000).valor; const l = Array.isArray(j?.frases) && j.frases.length ? j.frases : FRASES;
      const f = l[Math.floor(hoy(ahora) / 864e5) % l.length]; txt = typeof f === 'string' ? f : f.texto; autor = (typeof f === 'object' && f.autor) || ''; }
    const bw = Math.round((w.ancho || 320) * s); g.font = F(E, 17, s, 500);
    const lin = envolver(g, txt, bw - 44 * s, w.lineas || 4);
    return { lin, autor, bw, bh: Math.round((58 + lin.length * 24 + (autor ? 22 : 0)) * s) };
  },
  pintar(g, s, w, m, E, ac) {
    lbl(g, E, s, w.titulo || 'Nota', 22 * s, 34 * s, ac);
    g.font = F(E, 17, s, 500); g.fillStyle = E.fg; m.lin.forEach((l, i) => g.fillText(l, 22 * s, 66 * s + i * 24 * s));
    if (m.autor) { g.font = F(E, 13, s); g.fillStyle = E.tenue; g.fillText(`— ${m.autor}`, 22 * s, 66 * s + m.lin.length * 24 * s); }
  },
});
const hoy = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() - d.getTimezoneOffset() * 60000; };

// =====================================================================================
// 10. POMODORO (sin clics: bloques pegados a la hora; datos/pomodoro.json {inicio, foco, descanso} lo cambia)
// =====================================================================================
function pomo(motor, w, ahora) {
  const j = datosJSON(motor, w.fuente || 'datos/pomodoro.json', 15000).valor;
  const foco = (j?.foco || w.foco || 25) * 60000, des = (j?.descanso || w.descanso || 5) * 60000, ciclo = foco + des;
  const t0 = j?.inicio ? ahora - j.inicio : ahora - new Date(ahora).setMinutes(0, 0, 0) + new Date(ahora).getHours() * 3600e3;
  const t = ((t0 % ciclo) + ciclo) % ciclo, enFoco = t < foco;
  return { enFoco, resto: enFoco ? foco - t : ciclo - t, f: enFoco ? t / foco : (t - foco) / des };
}
registrarRice('rpomodoro', {
  nominal: (s) => [250 * s, 120 * s],
  clave: (motor, w, ahora) => `${pomo(motor, w, ahora).enFoco}`,
  medir: (g, s) => ({ bw: Math.round(250 * s), bh: Math.round(120 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const p = pomo(motor, w, ahora);
    lbl(g, E, s, p.enFoco ? 'Foco' : 'Descanso', 122 * s, 44 * s, p.enFoco ? ac : E.ok, 13);
    g.save(); g.shadowColor = 'transparent'; g.strokeStyle = E.pista; g.lineWidth = 8 * s; g.beginPath(); g.arc(62 * s, 60 * s, 38 * s, 0, 7); g.stroke();
    g.fillStyle = p.enFoco ? ac : E.ok;                                  // forma ademas de color: punto = foco, pausa = descanso
    if (p.enFoco) { g.beginPath(); g.arc(62 * s, 60 * s, 9 * s, 0, 7); g.fill(); } else { g.fillRect(53 * s, 50 * s, 6 * s, 20 * s); g.fillRect(65 * s, 50 * s, 6 * s, 20 * s); }
    g.restore();
  },
  vivo(ctx, x, y, s, w, m, E, ac, motor, dt, ahora) {                    // arco y MM:SS: sin sombra, cada cuadro
    const p = pomo(motor, w, ahora), col = p.enFoco ? ac : E.ok, seg = Math.ceil(p.resto / 1000);
    ctx.strokeStyle = col; ctx.lineWidth = 8 * s; ctx.lineCap = E.duro ? 'butt' : 'round';
    ctx.beginPath(); ctx.arc(x + 62 * s, y + 60 * s, 38 * s, -Math.PI / 2, -Math.PI / 2 + p.f * 2 * Math.PI); ctx.stroke();
    ctx.font = FD(E, 40, s); ctx.fillStyle = E.fg; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(`${p2(Math.floor(seg / 60))}:${p2(seg % 60)}`, x + 120 * s, y + 90 * s);
  },
});

// =====================================================================================
// 11. RESUMEN STUDIO (todo-en-uno: hora + CPU/RAM + bateria + pista en una pastilla limpia)
// =====================================================================================
registrarRice('restado', {
  nominal: (s, w) => [(w.ancho || 560) * s, 60 * s],
  clave: (motor, w, ahora) => {
    const d = new Date(ahora), sis = sisDe(motor, w).d, b = bateria(), c = motor.cancion;
    return `${d.getHours()}:${d.getMinutes()}|${sis ? `${Math.round(sis.cpu || 0)}-${Math.round(sis.ram || 0)}` : 'x'}|${b?.nivel}|${c?.titulo || ''}`;
  },
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 560) * s), bh: Math.round(60 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const d = new Date(ahora), sis = sisDe(motor, w).d, b = bateria(), c = motor.cancion;
    const hora = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const y = m.bh * 0.5 + 6 * s;
    let x = 22 * s;
    g.textAlign = 'left';
    g.fillStyle = ac; g.beginPath(); g.arc(x, m.bh * 0.5, 4 * s, 0, 7); g.fill();
    x += 14 * s;
    g.font = F(E, 20, s, 700); g.fillStyle = E.fg; g.fillText(hora, x, y); x += g.measureText(hora).width + 16 * s;
    const sep = () => { g.fillStyle = a(E.fg, 0.16); g.fillRect(x, 16 * s, Math.max(1, s), m.bh - 32 * s); x += 14 * s; };
    sep();
    const cpu = typeof sis?.cpu === 'number' ? `${Math.round(sis.cpu)}%` : '--';
    const ram = typeof sis?.ram === 'number' ? `${Math.round(sis.ram)}%` : '--';
    const met = `CPU ${cpu}  ·  RAM ${ram}`;
    g.font = F(E, 13.5, s, 600); g.fillStyle = E.tenue; g.fillText(met, x, y - 1 * s); x += g.measureText(met).width + 14 * s;
    if (b) {
      sep();
      const bt = `${b.cargando ? '⚡' : ''}${b.nivel}%`;
      g.font = F(E, 13.5, s, 600); g.fillStyle = b.nivel <= 20 && !b.cargando ? E.mal : b.cargando ? E.ok : E.fg;
      g.fillText(bt, x, y - 1 * s); x += g.measureText(bt).width + 14 * s;
    }
    if (c?.titulo && m.bw - x > 80 * s) {
      sep();
      g.font = F(E, 13.5, s, 600); g.fillStyle = ac; g.fillText('♪', x, y - 1 * s); x += 14 * s;
      g.fillStyle = E.fg; g.fillText(recortar(g, c.titulo, m.bw - x - 18 * s), x, y - 1 * s);
    }
  },
});

// =====================================================================================
// 12. LUNA  ·  13. PROGRESO DEL TIEMPO  ·  14. SEMANA  ·  15. SALUDO  ·  16. VINILO  (gama del 25-12)
// =====================================================================================
const SINODICO = 29.530588853;
/** 0 = nueva, 0.5 = llena. shortcut: lunacion media, hasta ~14 h de error; pasar a las series de Meeus si algun dia se muestra la hora. */
export const faseLunar = (t) => ((((t - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % SINODICO + SINODICO) % SINODICO) / SINODICO;
const LUNA = ['Luna nueva', 'Creciente', 'Cuarto creciente', 'Gibosa creciente', 'Luna llena', 'Gibosa menguante', 'Cuarto menguante', 'Menguante'];
function pintarLuna(g, cx, cy, R, f) {
  const c = Math.cos(2 * Math.PI * f), mengua = f > 0.5;
  g.save(); g.shadowColor = 'transparent'; g.translate(cx, cy);
  g.fillStyle = 'rgba(28,32,52,0.88)'; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  g.beginPath(); g.arc(0, 0, R, -Math.PI / 2, Math.PI / 2, mengua); g.ellipse(0, 0, R * Math.abs(c), R, 0, Math.PI / 2, -Math.PI / 2, (c > 0) !== mengua); g.closePath();
  g.save(); g.shadowColor = 'rgba(205,228,255,0.8)'; g.shadowBlur = R * 0.42; g.fillStyle = '#eef5ff'; g.fill(); g.restore();
  g.clip();
  const l = g.createRadialGradient(-R * 0.25, -R * 0.3, R * 0.1, 0, 0, R * 1.05);
  l.addColorStop(0, '#ffffff'); l.addColorStop(0.7, '#e3edfd'); l.addColorStop(1, '#a5bbe2');
  g.fillStyle = l; g.fillRect(-R, -R, 2 * R, 2 * R);
  g.fillStyle = 'rgba(112,138,190,0.30)';
  for (const [x, y, r] of [[-0.35, -0.32, 0.26], [0.12, -0.42, 0.19], [0.36, -0.05, 0.23], [-0.12, 0.1, 0.16], [-0.42, 0.28, 0.15], [0.2, 0.46, 0.2], [0.58, 0.32, 0.1]]) { g.beginPath(); g.arc(x * R, y * R, r * R, 0, 7); g.fill(); }
  g.restore();
}
registrarRice('rluna', {
  nominal: (s) => [270 * s, 118 * s],
  clave: (motor, w, ahora) => Math.floor(ahora / 36e5),
  medir: (g, s) => ({ bw: Math.round(270 * s), bh: Math.round(118 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const f = faseLunar(ahora), luz = Math.round((1 - Math.cos(2 * Math.PI * f)) * 50), aLlena = f < 0.5, dias = Math.round(((aLlena ? 0.5 : 1) - f) * SINODICO);
    pintarLuna(g, 59 * s, 59 * s, 37 * s, f);
    g.font = F(E, 17, s, 700); g.fillStyle = E.fg; g.fillText(recortar(g, LUNA[Math.round(f * 8) % 8], m.bw - 126 * s), 112 * s, 46 * s);
    g.font = F(E, 13.5, s, 500); g.fillStyle = E.tenue; g.fillText(`Iluminada al ${luz} %`, 112 * s, 68 * s);
    g.fillStyle = ac; g.font = F(E, 13, s, 600); g.fillText(`${aLlena ? 'Llena' : 'Nueva'} ${dias < 1 ? 'hoy' : dias === 1 ? 'en 1 día' : `en ${dias} días`}`, 112 * s, 89 * s);
  },
});

/** Fraccion transcurrida de [dia, semana (lunes), mes, ano]. */
export function avance(t) {
  const d = new Date(t), y = d.getFullYear(), me = d.getMonth(), dia1 = (d.getHours() * 60 + d.getMinutes()) / 1440;
  const n = (q) => Date.UTC(q.getFullYear(), q.getMonth(), q.getDate()) / 864e5, a0 = new Date(y, 0, 1);
  return [dia1, ((d.getDay() + 6) % 7 + dia1) / 7, (d.getDate() - 1 + dia1) / new Date(y, me + 1, 0).getDate(), (n(d) - n(a0) + dia1) / (n(new Date(y + 1, 0, 1)) - n(a0))];
}
registrarRice('rprogreso', {
  nominal: (s, w) => [(w.ancho || 300) * s, 158 * s],
  clave: (motor, w, ahora) => Math.floor(ahora / 6e4),
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 300) * s), bh: Math.round(158 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const d = new Date(ahora), rot = ['Día', 'Semana', mayus1(fmt({ month: 'long' }).format(d)), String(d.getFullYear())];
    avance(ahora).forEach((f, i) => {
      const y = (32 + i * 33) * s;
      g.textAlign = 'left'; g.font = F(E, 13, s, 600); g.fillStyle = E.fg; g.fillText(rot[i], 20 * s, y);
      g.textAlign = 'right'; g.fillStyle = i ? E.tenue : ac; g.fillText(`${Math.floor(f * 100)} %`, m.bw - 20 * s, y);
      g.save(); g.shadowColor = 'transparent'; barra(g, E, s, 20 * s, y + 8 * s, m.bw - 40 * s, 6 * s, f, ac); g.restore();
    });
  },
});

/** Numero de semana ISO 8601 (la 1 es la que contiene el primer jueves). */
export function semanaISO(t) {
  const j = new Date(t); j.setHours(0, 0, 0, 0); j.setDate(j.getDate() + 4 - (j.getDay() || 7));
  return Math.ceil((Math.round((j - new Date(j.getFullYear(), 0, 1)) / 864e5) + 1) / 7);
}
registrarRice('rsemana', {
  nominal: (s) => [392 * s, 112 * s],
  clave: (motor, w, ahora) => new Date(ahora).toDateString(),
  medir: (g, s) => ({ bw: Math.round(392 * s), bh: Math.round(112 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const d = new Date(ahora), lunes = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7), cw = (m.bw - 28 * s) / 7, hoyD = (d.getDay() + 6) % 7;
    lbl(g, E, s, fmt({ month: 'long' }).format(d), 20 * s, 29 * s, ac, 13);
    g.font = F(E, 12.5, s, 600); g.fillStyle = E.tenue; g.textAlign = 'right'; g.fillText(`Semana ${semanaISO(ahora)}`, m.bw - 20 * s, 29 * s);
    g.textAlign = 'center';
    for (let i = 0; i < 7; i++) {
      const q = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + i), cx = 14 * s + cw * (i + 0.5), es = i === hoyD;
      if (es) { g.save(); g.shadowColor = a(ac, 0.6); g.shadowBlur = 10 * s; g.fillStyle = ac; rr(g, cx - 21 * s, 42 * s, 42 * s, 56 * s, E.duro ? 0 : Math.min(13, E.r || 13) * s); g.fill(); g.restore(); g.save(); g.shadowColor = 'transparent'; }
      g.font = F(E, 11.5, s, 700); g.fillStyle = es ? 'rgba(16,16,24,0.78)' : i > 4 ? ac : E.tenue; g.fillText('LMXJVSD'[i], cx, 60 * s);
      g.font = F(E, 19, s, es ? 700 : 500); g.fillStyle = es ? '#101018' : i < hoyD ? E.tenue : E.fg; g.fillText(String(q.getDate()), cx, 85 * s);
      if (es) g.restore();
    }
  },
});

// cielo por hora: [hora, arriba, abajo]; entre dos filas se mezcla
const CIELO = [[0, '#0b1030', '#27305e'], [5, '#1b2150', '#5a4a86'], [6.5, '#4a5fa8', '#ffb38a'], [9, '#4d9be8', '#bfe3ff'], [15, '#3f8fe0', '#cfe9ff'], [17.5, '#5a62b8', '#ff9d6e'], [19, '#2a2560', '#a2567f'], [21, '#0b1030', '#27305e'], [24, '#0b1030', '#27305e']];
const mez = (p, q, k) => { const u = rgb(p), v = rgb(q); return `rgb(${u.map((n, i) => Math.round(n + (v[i] - n) * k)).join(',')})`; };
registrarRice('rsaludo', {
  nominal: (s) => [350 * s, 116 * s],
  clave: (motor, w, ahora) => Math.floor(ahora / 3e5),
  medir: (g, s) => ({ bw: Math.round(350 * s), bh: Math.round(116 * s) }),
  pintar(g, s, w, m, E, ac, motor, ahora) {
    const d = new Date(ahora), h = d.getHours() + d.getMinutes() / 60, sol = h >= 6 && h < 18.5, i = CIELO.findIndex((c) => c[0] > h), p = CIELO[i - 1], q = CIELO[i], k = (h - p[0]) / (q[0] - p[0]);
    const x = 14 * s, y = 14 * s, an = 100 * s, al = m.bh - 28 * s;
    g.save(); g.shadowColor = 'transparent'; rr(g, x, y, an, al, E.duro ? 0 : Math.min(E.r || 14, 16) * s); g.clip();
    const cielo = g.createLinearGradient(0, y, 0, y + al); cielo.addColorStop(0, mez(p[1], q[1], k)); cielo.addColorStop(1, mez(p[2], q[2], k)); g.fillStyle = cielo; g.fillRect(x, y, an, al);
    const u = sol ? (h - 6) / 12.5 : ((h - 18.5 + 24) % 24) / 11.5, ax = x + an * (0.12 + 0.76 * u), ay = y + al * (0.72 - 0.5 * Math.sin(Math.PI * u));
    if (sol) { const b = g.createRadialGradient(ax, ay, 0, ax, ay, 34 * s); b.addColorStop(0, 'rgba(255,250,220,1)'); b.addColorStop(0.28, 'rgba(255,240,180,0.95)'); b.addColorStop(0.34, 'rgba(255,232,160,0.4)'); b.addColorStop(1, 'rgba(255,232,160,0)'); g.fillStyle = b; g.fillRect(x, y, an, al); }
    else { g.fillStyle = '#fff'; for (let n = 0; n < 16; n++) { g.globalAlpha = 0.35 + 0.6 * ((n * 0.37) % 1); g.fillRect(x + an * ((n * 0.618) % 1), y + al * 0.7 * ((n * 0.414) % 1), 1.5 * s, 1.5 * s); } g.globalAlpha = 1; pintarLuna(g, ax, ay, 10 * s, faseLunar(ahora)); }
    g.fillStyle = 'rgba(14,18,40,0.42)'; g.beginPath(); g.moveTo(x, y + al); g.lineTo(x, y + al * 0.8); g.quadraticCurveTo(x + an * 0.3, y + al * 0.6, x + an * 0.55, y + al * 0.8); g.quadraticCurveTo(x + an * 0.8, y + al * 0.68, x + an, y + al * 0.82); g.lineTo(x + an, y + al); g.fill();
    g.restore();
    const tx = x + an + 18 * s, max = m.bw - tx - 16 * s;
    g.font = F(E, 23, s, 700); g.fillStyle = E.fg; g.fillText(recortar(g, h >= 5 && h < 12 ? 'Buenos días' : h >= 12 && h < 19 ? 'Buenas tardes' : 'Buenas noches', max), tx, 55 * s);
    g.font = F(E, 13.5, s, 500); g.fillStyle = E.tenue; g.fillText(recortar(g, mayus1(fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(d)), max), tx, 79 * s);
  },
});

registrarRice('rvinilo', {
  nominal: (s, w) => [(w.ancho || 330) * s, 132 * s],
  presente: (motor, w) => w.siempre || suena(motor),
  clave: (motor) => { const c = motor.cancion; return `${c?.titulo}|${c?.artista}|${!!(c?.portada?.complete && c.portada.naturalWidth)}`; },
  medir: (g, s, w) => ({ bw: Math.round((w.ancho || 330) * s), bh: Math.round(132 * s) }),
  pintar(g, s, w, m, E, ac, motor) {
    const c = motor.cancion, R = 54 * s, tx = 142 * s, max = m.bw - tx - 18 * s;
    const d = m.disco = lienzo(2 * R, 2 * R), q = d.getContext('2d'); q.translate(R, R);     // el disco se hornea y luego solo gira
    q.fillStyle = '#0d0d12'; q.beginPath(); q.arc(0, 0, R - 1, 0, 7); q.fill();
    q.lineWidth = Math.max(0.6, 0.7 * s);
    for (let r = R * 0.46; r < R * 0.96; r += 2.6 * s) { q.strokeStyle = `rgba(255,255,255,${0.05 + 0.05 * Math.abs(Math.sin(r))})`; q.beginPath(); q.arc(0, 0, r, 0, 7); q.stroke(); }
    const br = q.createConicGradient(0.6, 0, 0); for (const [o, al] of [[0, 0], [0.08, 0.26], [0.16, 0], [0.5, 0], [0.58, 0.2], [0.66, 0], [1, 0]]) br.addColorStop(o, `rgba(255,255,255,${al})`);
    q.fillStyle = br; q.beginPath(); q.arc(0, 0, R * 0.97, 0, 7); q.fill();
    q.save(); q.beginPath(); q.arc(0, 0, R * 0.42, 0, 7); q.clip();
    if (c?.portada?.complete && c.portada.naturalWidth) q.drawImage(c.portada, -R * 0.42, -R * 0.42, R * 0.84, R * 0.84);
    else { q.fillStyle = ac; q.fillRect(-R, -R, 2 * R, 2 * R); q.fillStyle = 'rgba(255,255,255,0.35)'; q.fillRect(-R * 0.3, -R * 0.24, R * 0.6, R * 0.05); }
    q.restore(); q.fillStyle = '#0d0d12'; q.beginPath(); q.arc(0, 0, R * 0.045, 0, 7); q.fill();
    lbl(g, E, s, 'Sonando', tx, 38 * s, ac, 11);
    g.font = F(E, 16, s, 700); g.fillStyle = E.fg; envolver(g, c?.titulo || 'Sin reproducción', max, 2).forEach((t, i) => g.fillText(t, tx, (62 + i * 20) * s));
    g.font = F(E, 12.5, s, 500); g.fillStyle = E.tenue; g.fillText(recortar(g, c?.artista || 'Spotify · Vivaldi', max), tx, 110 * s);
  },
  vivo(ctx, x, y, s, w, m, E, ac, motor, dt) {
    if (!m.disco) return;
    const c = motor.cancion, R = 54 * s, cx = x + 66 * s, cy = y + m.bh / 2;
    w._v = (w._v || 0) + ((c?.sonando ? 1 : 0) - (w._v || 0)) * (1 - Math.exp(-dt * 1.6));     // arranca y frena con inercia
    w._gd = ((w._gd || 0) + dt * 1.7 * w._v) % (2 * Math.PI);
    ctx.save(); ctx.translate(cx, cy);
    ctx.save(); ctx.rotate(w._gd); ctx.drawImage(m.disco, -R, -R); ctx.restore();
    const f = c?.dur > 0 ? Math.min(1, ((c.pos || 0) + (c.sonando ? (performance.now() - (c.tPos || performance.now())) / 1000 : 0)) / c.dur) : 0.25;
    ctx.translate(R * 0.98, -R * 0.86); ctx.rotate(0.12 + (0.2 + 0.24 * f) * w._v);              // el brazo baja al sonar y avanza con la pista
    ctx.strokeStyle = '#dcdfe8'; ctx.lineWidth = 3 * s; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, R * 1.02); ctx.lineTo(-R * 0.16, R * 1.24); ctx.stroke();
    ctx.fillStyle = ac; ctx.beginPath(); ctx.arc(0, 0, 5.5 * s, 0, 7); ctx.fill();
    ctx.restore();
  },
});

// =====================================================================================
// 17. MAS PETALOS  ·  18. MAS BORDES: amplian el motor DESDE FUERA. Cada fondo lleva su propio engine.js (hay 5 versiones,
// algunas a mano) y este archivo ya se copia solo al guardar: asi la gama llega a todos sin pisar ninguno.
// =====================================================================================
const { Engine, WIDGETS } = await import(new URL('./engine.js', location.href).href);
const HORNO = new Map();
/** Lienzo cuadrado con el origen en el centro, pintado una sola vez. */
function hornear(clave, lado, pinta) {
  let c = HORNO.get(clave);
  if (!c) { c = lienzo(lado, lado); const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); pinta(g); HORNO.set(clave, c); }
  return c;
}
const cara = (p, min, k = 1) => Math.max(min, Math.abs(Math.cos((p.vuelco || 0) * k)));

/**
 * forma -> { tonos, nace: factores sobre lo que da el motor {tam, baja, vvuelco}, pinta(g, r, color) mirando a +x,
 *            mueve(p, t, v) -> [dx, dy, angulo, ancho3d] (dx, dy en fraccion de pantalla) }. Cada una cae a su manera.
 */
const PETALOS = {
  rosa: {                                  // pesado y acunado: se mece como una cuna
    tonos: ['#c2183c', '#e0486a', '#f3a3b5', '#97122f'], nace: { tam: 1.15, baja: 1.3, vvuelco: 0.8 },
    mueve: (p, t, v) => { const w = t * 1.5 + p.fase; return [Math.sin(w) * 0.010 * v, -Math.abs(Math.cos(w)) * 0.006, p.fase + 0.85 * Math.sin(w), cara(p, 0.36)]; },
    pinta(g, r, col) {
      const f = new Path2D(`M${-r} 0C${-r * 0.78} ${-r * 0.3} ${-r * 0.5} ${-r * 0.98} ${r * 0.3} ${-r * 0.96}C${r * 0.82} ${-r * 0.94} ${r * 1.04} ${-r * 0.5} ${r * 0.84} ${-r * 0.06}L${r * 0.84} ${r * 0.06}C${r * 1.04} ${r * 0.5} ${r * 0.82} ${r * 0.94} ${r * 0.3} ${r * 0.96}C${-r * 0.5} ${r * 0.98} ${-r * 0.78} ${r * 0.3} ${-r} 0Z`);
      const l = g.createRadialGradient(-r * 0.95, 0, 0, -r * 0.6, 0, r * 1.6);
      l.addColorStop(0, mez(col, '#fff0c8', 0.75)); l.addColorStop(0.2, mez(col, '#4a0018', 0.3)); l.addColorStop(0.62, mez(col, col, 0)); l.addColorStop(1, mez(col, '#ffffff', 0.3));
      g.fillStyle = l; g.fill(f); g.clip(f);
      const o = g.createLinearGradient(0, -r, 0, r); o.addColorStop(0, 'rgba(255,255,255,0.30)'); o.addColorStop(0.35, 'rgba(255,255,255,0)'); o.addColorStop(0.6, 'rgba(40,0,16,0)'); o.addColorStop(1, 'rgba(40,0,16,0.38)');   // cuenco: luz arriba, sombra abajo
      g.fillStyle = o; g.fillRect(-r, -r, 2.1 * r, 2 * r);
      g.fillStyle = mez(col, '#ffffff', 0.55); g.globalAlpha = 0.8; g.beginPath(); g.moveTo(r * 0.25, -r); g.quadraticCurveTo(r * 0.92, -r * 0.6, r * 0.76, 0); g.quadraticCurveTo(r * 0.95, r * 0.5, r * 0.5, r); g.lineTo(r * 1.2, r); g.lineTo(r * 1.2, -r); g.fill();   // labio vuelto
    },
  },
  loto: {                                  // largo y ligero: planea ancho de lado a lado
    tonos: ['#fbd3e4', '#f4a9cb', '#fff4fa', '#e98bb8'], nace: { tam: 1.3, baja: 0.78, vvuelco: 0.6 },
    mueve: (p, t, v) => { const w = t * 0.75 + p.fase; return [Math.sin(w) * 0.026 * v, Math.cos(2 * w) * 0.010, (p.giro > 0 ? 0 : Math.PI) + Math.cos(w) * 0.75, cara(p, 0.42)]; },
    pinta(g, r, col) {
      const f = new Path2D(`M${-r} 0C${-r * 0.55} ${-r * 0.62} ${r * 0.42} ${-r * 0.62} ${r * 1.12} 0C${r * 0.42} ${r * 0.62} ${-r * 0.55} ${r * 0.62} ${-r} 0Z`);
      const l = g.createLinearGradient(-r, 0, r * 1.1, 0); l.addColorStop(0, '#fffbe9'); l.addColorStop(0.4, mez(col, '#ffffff', 0.45)); l.addColorStop(1, mez(col, '#b0326e', 0.3));
      g.fillStyle = l; g.fill(f); g.clip(f);
      g.strokeStyle = mez(col, '#a03068', 0.45); g.lineWidth = Math.max(0.6, r * 0.045); g.globalAlpha = 0.5;
      for (const k of [-0.34, -0.17, 0, 0.17, 0.34]) { g.beginPath(); g.moveTo(-r * 0.9, 0); g.quadraticCurveTo(0, k * r * 1.9, r * 1.05, 0); g.stroke(); }
      g.globalAlpha = 0.5; g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-r * 0.05, -r * 0.3, r * 0.6, r * 0.11, 0.05, 0, 7); g.fill();
    },
  },
  flor: {                                  // flor entera: baja plana, girando como un molinillo
    tonos: ['#ffffff', '#ffd0e0', '#fff0c4', '#e4d2ff'], nace: { tam: 1.05, baja: 0.72, vvuelco: 0.5 },
    mueve: (p, t, v) => [Math.sin(t * 1.1 + p.fase) * p.amp * v, 0, p.fase + t * p.giro * 1.5, 0.76 + 0.24 * Math.cos(p.vuelco || 0)],
    pinta(g, r, col) {
      for (let k = 0; k < 5; k++) {
        g.save(); g.rotate(k * 2 * Math.PI / 5);
        const l = g.createLinearGradient(0, 0, r, 0); l.addColorStop(0, mez(col, '#d0406e', 0.55)); l.addColorStop(0.4, mez(col, col, 0)); l.addColorStop(1, mez(col, '#ffffff', 0.5));
        g.fillStyle = l; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(r * 0.2, -r * 0.62, r * 0.86, -r * 0.62, r * 1.02, -r * 0.16); g.lineTo(r * 0.88, 0); g.lineTo(r * 1.02, r * 0.16); g.bezierCurveTo(r * 0.86, r * 0.62, r * 0.2, r * 0.62, 0, 0); g.fill();
        g.strokeStyle = 'rgba(170,60,100,0.28)'; g.lineWidth = Math.max(0.5, r * 0.03); g.stroke(); g.restore();
      }
      g.fillStyle = '#ffcf4d'; g.beginPath(); g.arc(0, 0, r * 0.17, 0, 7); g.fill();
      for (let k = 0; k < 8; k++) { const q = k * Math.PI / 4 + 0.3; g.beginPath(); g.arc(Math.cos(q) * r * 0.32, Math.sin(q) * r * 0.32, r * 0.045, 0, 7); g.fill(); }
    },
  },
  arce: {                                  // hoja de arce: cae en espiral
    tonos: ['#d9381e', '#f08a24', '#b3201a', '#e8b23a'], nace: { tam: 1.35, baja: 1.05, vvuelco: 1.1 },
    mueve: (p, t, v) => { const w = p.fase + t * 2.3 * Math.sign(p.giro || 1); return [Math.cos(w) * 0.012 * v, Math.sin(w) * 0.010, w * 0.8, cara(p, 0.3)]; },
    pinta(g, r, col) {
      const M = [[1.1, 0], [0.8, 0.13], [0.86, 0.29], [0.46, 0.21], [0.68, 0.5], [0.53, 0.55], [0.58, 0.86], [0.36, 0.74], [0.24, 0.96], [-0.1, 0.52], [-0.28, 0.58], [-0.2, 0.05]];
      const l = g.createRadialGradient(-r * 0.15, 0, 0, 0, 0, r * 1.1); l.addColorStop(0, mez(col, '#ffe08a', 0.5)); l.addColorStop(0.55, mez(col, col, 0)); l.addColorStop(1, mez(col, '#4a0a06', 0.32));
      g.fillStyle = l; g.lineJoin = 'round'; g.beginPath(); for (const [x, y] of M) g.lineTo(x * r, y * r); for (const [x, y] of [...M].reverse()) g.lineTo(x * r, -y * r); g.closePath(); g.fill();
      g.strokeStyle = mez(col, '#4a0a06', 0.45); g.lineCap = 'round'; g.lineWidth = Math.max(0.7, r * 0.06); g.beginPath(); g.moveTo(-r * 0.95, r * 0.08); g.quadraticCurveTo(-r * 0.5, 0, -r * 0.18, 0);
      for (const [x, y] of [[0.95, 0], [0.5, 0.68], [0.5, -0.68]]) { g.moveTo(-r * 0.18, 0); g.lineTo(x * r, y * r); } g.stroke();
    },
  },
  ginkgo: {                                // abanico de ginkgo: zigzag rapido
    tonos: ['#f3c93a', '#e6b422', '#ffe27a', '#cfd15a'], nace: { tam: 1.2, baja: 1.12, vvuelco: 0.9 },
    mueve: (p, t, v) => { const w = t * 1.9 + p.fase; return [Math.asin(Math.sin(w)) * 0.010 * v, Math.cos(2 * w) * 0.004, p.fase + Math.cos(w) * 0.95, cara(p, 0.34)]; },
    pinta(g, r, col) {
      const l = g.createRadialGradient(-r * 0.4, 0, r * 0.1, -r * 0.4, 0, r * 1.4); l.addColorStop(0, mez(col, '#7d8a1e', 0.42)); l.addColorStop(0.45, mez(col, col, 0)); l.addColorStop(1, mez(col, '#fff6cf', 0.45));
      g.fillStyle = l; g.beginPath(); g.moveTo(-r * 0.42, 0); g.quadraticCurveTo(-r * 0.05, -r * 0.42, r * 0.12, -r * 0.98); g.quadraticCurveTo(r * 0.42, -r * 0.92, r * 0.56, -r * 0.7); g.quadraticCurveTo(r * 0.86, -r * 0.55, r * 0.92, -r * 0.14); g.lineTo(r * 0.5, 0);
      g.lineTo(r * 0.92, r * 0.14); g.quadraticCurveTo(r * 0.86, r * 0.55, r * 0.56, r * 0.7); g.quadraticCurveTo(r * 0.42, r * 0.92, r * 0.12, r * 0.98); g.quadraticCurveTo(-r * 0.05, r * 0.42, -r * 0.42, 0); g.fill();
      g.strokeStyle = mez(col, '#7a6410', 0.5); g.lineCap = 'round'; g.lineWidth = Math.max(0.5, r * 0.03); g.globalAlpha = 0.5;
      g.beginPath(); for (let k = -4; k <= 4; k++) { if (!k) continue; g.moveTo(-r * 0.4, 0); g.lineTo(-r * 0.4 + Math.cos(k * 0.24) * r * 1.12, Math.sin(k * 0.24) * r * 1.12); } g.stroke();
      g.globalAlpha = 1; g.lineWidth = Math.max(0.7, r * 0.07); g.beginPath(); g.moveTo(-r * 0.4, 0); g.quadraticCurveTo(-r * 0.75, r * 0.03, -r * 1.05, r * 0.16); g.stroke();
    },
  },
  diente: {                                // semilla de diente de leon: vertical y hacia arriba con el viento
    tonos: ['#ffffff', '#fff6e4', '#eef4ff'], nace: { tam: 1.7, baja: -0.42, vvuelco: 1 },
    mueve: (p, t, v) => { const w = t * 0.6 + p.fase; return [(Math.sin(w) + 0.4 * Math.sin(w * 2.3)) * 0.018 * v, Math.sin(w * 1.7) * 0.008, Math.cos(w) * 0.3 * v, 1]; },
    pinta(g, r, col) {
      g.strokeStyle = mez(col, col, 0); g.fillStyle = g.strokeStyle; g.lineCap = 'round'; g.lineWidth = Math.max(0.6, r * 0.035);
      for (let k = -7; k <= 7; k++) {
        const q = -Math.PI / 2 + k * 0.19, L = r * (0.82 - 0.012 * k * k), x = Math.cos(q) * L, y = Math.sin(q) * L;
        g.globalAlpha = 0.72; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(x * 0.5, y * 0.68, x, y); g.stroke();
        g.globalAlpha = 0.95; g.beginPath(); g.arc(x, y, Math.max(0.6, r * 0.045), 0, 7); g.fill();
      }
      g.globalAlpha = 0.85; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, r * 0.72); g.stroke();
      g.globalAlpha = 1; g.fillStyle = '#8a6a48'; g.beginPath(); g.ellipse(0, r * 0.82, r * 0.06, r * 0.17, 0, 0, 7); g.fill();
    },
  },
};
export const FORMAS_PETALO = Object.keys(PETALOS);

// contorno del marco: el mismo trazado sirve para pintar (Path2D) y para sembrar cosas a lo largo (getPointAtLength)
function contorno(W, H, m, r) {
  const d = `M${m + r} ${m}H${W - m - r}A${r} ${r} 0 0 1 ${W - m} ${m + r}V${H - m - r}A${r} ${r} 0 0 1 ${W - m - r} ${H - m}H${m + r}A${r} ${r} 0 0 1 ${m} ${H - m - r}V${m + r}A${r} ${r} 0 0 1 ${m + r} ${m}Z`;
  const v = document.createElementNS('http://www.w3.org/2000/svg', 'path'); v.setAttribute('d', d);
  const P = v.getTotalLength();
  return { camino: new Path2D(d), P, en(u) { const l = ((u % P) + P) % P, p = v.getPointAtLength(l), q = v.getPointAtLength(Math.min(P, l + 1)), o = v.getPointAtLength(Math.max(0, l - 1)); return [p.x, p.y, Math.atan2(q.y - o.y, q.x - o.x)]; } };
}
/** Luz que recorre el contorno: cuatro guiones con la misma cabeza y cola cada vez mas larga. */
function luzBorde(c, e, u, largo, color, al) {
  c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = color; c.lineCap = 'round'; c.globalAlpha = al * 0.32;
  for (let k = 1; k <= 4; k++) { const l = e.P * largo * k / 4; c.lineWidth = (3.4 - k * 0.6) * e.s; c.setLineDash([l, e.P - l]); c.lineDashOffset = l - (((u % 1) + 1) % 1) * e.P; c.stroke(e.camino); }
  c.restore();
}
const semilla = (n) => () => (n = (n * 16807) % 2147483647) / 2147483647;      // azar repetible: el marco sale igual en cada arranque
const poner = (c, sp, x, y, ang, z) => { c.save(); c.translate(x, y); c.rotate(ang); c.scale(z, z); c.drawImage(sp, -sp.width / 2, -sp.height / 2); c.restore(); };
const hojaRosal = (s) => hornear(`hoja${s}`, 60 * s, (g) => { const r = 24 * s, l = g.createLinearGradient(0, -r * 0.5, 0, r * 0.5); l.addColorStop(0, '#6fae6a'); l.addColorStop(1, '#2c6340'); g.fillStyle = l; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(r * 0.45, -r * 0.62, r, 0); g.quadraticCurveTo(r * 0.45, r * 0.62, 0, 0); g.fill(); g.strokeStyle = 'rgba(210,240,200,0.55)'; g.lineWidth = s; g.beginPath(); g.moveTo(0, 0); g.lineTo(r * 0.92, 0); g.stroke(); });
const rosaEntera = (s, col) => hornear(`rosa${s}${col}`, 92 * s, (g) => {
  const R = 40 * s;
  for (let k = 0; k < 17; k++) {                                              // petalos de fuera a dentro, en angulo aureo
    const f = 1 - k / 18, q = k * 2.39996, d = R * 0.46 * f, rp = R * (0.2 + 0.42 * f), x = Math.cos(q) * d, y = Math.sin(q) * d;
    const l = g.createRadialGradient(x * 0.3, y * 0.3, rp * 0.1, x, y, rp); l.addColorStop(0, mez(col, '#2a0010', 0.55)); l.addColorStop(0.7, mez(col, '#ffffff', 0.04 + 0.1 * f)); l.addColorStop(1, mez(col, '#ffffff', 0.42));
    g.fillStyle = l; g.beginPath(); g.ellipse(x, y, rp, rp * 0.86, q + Math.PI / 2, 0, 7); g.fill();
  }
  g.strokeStyle = mez(col, '#2a0010', 0.6); g.lineWidth = 1.6 * s; g.lineCap = 'round'; g.beginPath(); for (let q = 0; q < 9; q += 0.3) g.lineTo(Math.cos(q) * q * 1.05 * s, Math.sin(q) * q * 1.05 * s); g.stroke();
});
function engranaje(s, R, dientes) {
  return hornear(`eng${s}|${R}`, (R + 9) * 2 * s, (g) => {
    const r = R * s, h = 5 * s, l = g.createLinearGradient(-r, -r, r, r); l.addColorStop(0, '#fbe3a6'); l.addColorStop(0.45, '#c79a4a'); l.addColorStop(1, '#6e4a1c');
    g.fillStyle = l; g.shadowColor = 'rgba(10,6,0,0.55)'; g.shadowBlur = 5 * s; g.beginPath();
    for (let k = 0; k < dientes; k++) { const p = 2 * Math.PI / dientes, q = k * p; for (const [u, v] of [[-0.3, -h], [-0.17, h], [0.17, h], [0.3, -h]]) g.lineTo(Math.cos(q + u * p) * (r + v), Math.sin(q + u * p) * (r + v)); }
    g.closePath(); const rad = R > 26 ? 5 : 3;
    for (let k = 0; k < rad; k++) { const q = k * 2 * Math.PI / rad, x = Math.cos(q) * r * 0.55, y = Math.sin(q) * r * 0.55, z = r * (rad === 5 ? 0.2 : 0.22); g.moveTo(x + z, y); g.arc(x, y, z, 0, 7); }
    g.fill('evenodd'); g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(255,240,200,0.6)'; g.lineWidth = s; g.beginPath(); g.arc(0, 0, r * 0.84, 0, 7); g.stroke();
    g.fillStyle = '#4a3012'; g.beginPath(); g.arc(0, 0, r * 0.17, 0, 7); g.fill(); g.fillStyle = '#fbe3a6'; g.beginPath(); g.arc(0, 0, r * 0.09, 0, 7); g.fill();
  });
}

/** variante -> { fijo?(g, e): lo que no se mueve, una vez; vivo(c, e, t): 20 veces/s (5 en ahorro) }. e: {W, H, s, m, P, en, camino, pal, ac, ac2, bajo, viento}. */
const MARCOS = {
  glicina: {                               // racimos que cuelgan de la enredadera de arriba, mas largos hacia las esquinas
    fijo(g, e) {
      const { s, W, m } = e, az = semilla(7);
      for (const [dy, an, col] of [[0, 5, '#5b4030'], [3, 3, '#7a5a42']]) { g.strokeStyle = col; g.lineWidth = an * s; g.lineCap = 'round'; g.beginPath(); for (let x = -10; x <= W + 10; x += 12 * s) g.lineTo(x, m + dy * s + Math.sin(x / (46 * s) + dy) * 6 * s); g.stroke(); }
      e.ramos = Array.from({ length: 24 }, (_, i) => { const u = (i + 0.2 + 0.6 * az()) / 24, k = Math.abs(2 * u - 1); return { x: u * W, n: Math.round(6 + 17 * k ** 1.8 + 4 * az()), f: az() * 6.3, z: 0.85 + 0.35 * az() }; });
      const h = hojaRosal(s); for (let i = 0; i < 46; i++) poner(g, h, az() * W, m + (az() * 10 - 4) * s, 0.35 + az() * 2.4, 0.55 + az() * 0.5);
    },
    vivo(c, e, t) {
      const { s, m } = e, sp = ['#7d5bc6', '#a98be8', '#dccbff'].map((col) => hornear(`gli${s}${col}`, 22 * s, (g) => { g.fillStyle = col; for (const [x, y] of [[-3.6, -2], [3.6, -2], [0, 3.4]]) { g.beginPath(); g.ellipse(x * s, y * s, 4.4 * s, 5 * s, x * 0.12, 0, 7); g.fill(); } g.fillStyle = 'rgba(255,250,214,0.9)'; g.beginPath(); g.arc(0, 0, 1.5 * s, 0, 7); g.fill(); }));
      for (const q of e.ramos) {
        let x = q.x, y = m + 4 * s, an = 0;
        for (let i = 0; i < q.n; i++) {
          an += Math.sin(t * 1.15 + q.f - i * 0.2) * 0.011 * (0.5 + 0.7 * e.viento);
          x += Math.sin(an) * 9.5 * s; y += Math.cos(an) * 9.5 * s;
          const f = i / q.n, an2 = (1 - f) * 7.5 * s * q.z, z = q.z * (1.08 - 0.62 * f), d = sp[f < 0.3 ? 2 : f < 0.7 ? 1 : 0];
          for (const l of f > 0.85 ? [0] : [-1, 1]) poner(c, d, x + l * an2, y + (i % 2) * l * 2 * s, an + l * 0.4, z);
        }
      }
    },
  },
  rosal: {                                 // tallo doble con espinas y rosas en las esquinas; hojas al viento
    fijo(g, e) {
      const { s, P } = e;
      for (const [f, col] of [[0, '#274a30'], [Math.PI, '#3d6b43']]) {
        g.strokeStyle = col; g.lineWidth = 3.2 * s; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath();
        for (let u = 0; u <= P; u += 9 * s) { const [x, y, q] = e.en(u), d = Math.sin(u / P * 2 * Math.PI * Math.round(P / (150 * s)) + f) * 5.5 * s; g.lineTo(x - Math.sin(q) * d, y + Math.cos(q) * d); }
        g.closePath(); g.stroke();
      }
      g.fillStyle = '#a9c79a'; for (let i = 0, u = 20 * s; u < P; u += 58 * s, i++) { const [x, y, q] = e.en(u), k = i % 2 ? 1 : -1, n = q + k * Math.PI / 2; g.beginPath(); g.moveTo(x + Math.cos(q) * 3 * s, y + Math.sin(q) * 3 * s); g.lineTo(x + Math.cos(n) * 11 * s, y + Math.sin(n) * 11 * s); g.lineTo(x - Math.cos(q) * 3 * s, y - Math.sin(q) * 3 * s); g.fill(); }
      const az = semilla(11); e.hojas = Array.from({ length: Math.round(P / (92 * s)) }, (_, i) => { const p = e.en((i + az() * 0.6) * 92 * s); return { x: p[0], y: p[1], q: p[2] + (i % 2 ? 1 : -1) * (0.6 + az() * 0.7), f: az() * 6.3, z: 0.7 + az() * 0.45 }; });
    },
    vivo(c, e, t) {
      const { s, W, H } = e, h = hojaRosal(s), v = 0.05 + 0.08 * e.viento;
      for (const q of e.hojas) poner(c, h, q.x, q.y, q.q + Math.sin(t * 1.3 + q.f) * v, q.z);
      const R = [['#c2183c', 40, 40, 1.12], ['#e0486a', 104, 26, 0.72], ['#a3142f', 26, 104, 0.66], ['#f3a3b5', 84, 74, 0.46]];
      for (const [ex, ey, dx, dy] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]]) R.forEach(([col, x, y, z], k) => poner(c, rosaEntera(s, col), ex + dx * x * s, ey + dy * y * s, k + Math.sin(t * 0.7 + k + ex) * 0.05, z * (1 + 0.025 * Math.sin(t * 1.2 + k * 1.7 + ey))));
      luzBorde(c, e, t * 0.03, 0.05, '#ffd7df', 0.6);
    },
  },
  hielo: {                                 // helechos de escarcha que crecen desde las esquinas y destellan
    fijo(g, e) {
      const { s, W, H } = e, az = semilla(23); e.puntas = [];
      const L = 120 * s;                                                       // vaho en los cuatro lados
      for (const [x0, y0, x1, y1] of [[0, 0, 0, L], [0, H, 0, H - L], [0, 0, L, 0], [W, 0, W - L, 0]]) { const l = g.createLinearGradient(x0, y0, x1, y1); l.addColorStop(0, 'rgba(214,236,255,0.34)'); l.addColorStop(0.4, 'rgba(200,228,255,0.10)'); l.addColorStop(1, 'rgba(200,228,255,0)'); g.fillStyle = l; g.fillRect(0, 0, W, H); }
      g.lineCap = g.lineJoin = 'round'; const finas = new Path2D();            // las barbas menores van todas en un solo trazo: son miles
      // helecho: tallo que se curva y barbas inclinadas hacia la punta; nacen repartidos por los dos lados de cada esquina
      const rama = (x, y, q, l, n, giro) => {
        const k = Math.max(4, Math.round(l / (9 * s))), c = n ? new Path2D() : finas; c.moveTo(x, y);
        for (let i = 0; i < k; i++) {
          const f = i / k; x += Math.cos(q) * l / k; y += Math.sin(q) * l / k; q += giro / k; c.lineTo(x, y);
          if (n) for (const d of [-1, 1]) rama(x, y, q + d * (0.62 + 0.2 * az()), l * (0.34 - 0.27 * f) * (0.7 + 0.5 * az()), n - 1, d * -0.35);
        }
        if (n) { g.strokeStyle = `rgba(240,249,255,${0.2 + 0.26 * n})`; g.lineWidth = 0.95 * n * s; g.stroke(c); }
        if (n === 2) e.puntas.push([x, y, az() * 6.3]);
      };
      for (const [x, y, dx, dy] of [[0, 0, 1, 1], [W, 0, -1, 1], [W, H, -1, -1], [0, H, 1, -1]]) for (let i = 0; i < 9; i++) {
        const lado = i % 2, d = (12 + i * 34 + 22 * az()) * s, hacia = 0.5 + 0.55 * az(), q = lado ? Math.atan2(dy * hacia, dx) : Math.atan2(dy, dx * hacia);
        rama(lado ? x : x + dx * d, lado ? y + dy * d : y, q, (190 - i * 13 + 50 * az()) * s, 2, (az() - 0.5) * 1.3);
      }
      for (let u = 0; u < e.P; u += (70 + 80 * az()) * s) { const [x, y, q] = e.en(u), n = q + Math.PI / 2, l = (26 + 44 * az()) * s; rama(x - Math.cos(n) * e.m, y - Math.sin(n) * e.m, n + (az() - 0.5) * 0.9, l, 1, (az() - 0.5) * 1.2); if (az() < 0.35) e.puntas.push([x + Math.cos(n) * l * 0.6, y + Math.sin(n) * l * 0.6, az() * 6.3]); }
      g.strokeStyle = 'rgba(232,246,255,0.42)'; g.lineWidth = 0.7 * s; g.stroke(finas);
      g.globalCompositeOperation = 'destination-over'; g.filter = `blur(${3 * s}px)`; g.drawImage(e.fijo, 0, 0); g.filter = 'none';
    },
    vivo(c, e, t, motor) {
      for (const [x, y, f] of e.puntas) { const b = Math.sin(t * 1.4 + f * 3) ** 9; if (b > 0.05) { c.save(); c.globalCompositeOperation = 'lighter'; motor.estrella(c, x, y, 11 * e.s * b, f, b, '230,246,255'); c.restore(); } }
      luzBorde(c, e, -t * 0.035, 0.06, '#cfeaff', 0.55);
    },
  },
  marea: {                                 // tres olas al pie con espuma y burbujas; suben con los graves
    vivo(c, e, t) {
      const { s, W, H, m } = e, sube = 1 + 0.35 * e.bajo, ac = e.pal?.ac || '#3f8fe8', ac2 = e.pal?.ac2 || '#6fd6f2';
      c.save(); const l = c.createLinearGradient(0, H, 0, H * 0.35); l.addColorStop(0, a(ac2, 0.75)); l.addColorStop(1, a(ac2, 0)); c.strokeStyle = l; c.lineWidth = 2 * s; c.beginPath(); c.moveTo(m, H); c.lineTo(m, H * 0.35); c.moveTo(W - m, H); c.lineTo(W - m, H * 0.35); c.stroke(); c.restore();
      [[100, 13, 880, 0.5, ac2, 0.30], [78, 11, 640, -0.7, ac, 0.42], [54, 9, 470, 0.95, ac2, 0.58]].forEach(([alto, amp, largo, vel, col, al], k) => {
        const ola = (x) => H - (alto * sube + amp * (0.7 + 0.4 * e.viento) * (Math.sin(x / (largo * s) * 2 * Math.PI + t * vel + k) + 0.28 * Math.sin(x / (largo * 0.46 * s) * 2 * Math.PI - t * vel * 1.7))) * s;
        const g = c.createLinearGradient(0, H - (alto + 20) * sube * s, 0, H); g.addColorStop(0, a(col, al)); g.addColorStop(1, a(col, al * 0.35));
        c.fillStyle = g; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W + 18 * s; x += 18 * s) c.lineTo(x, ola(x)); c.lineTo(W, H); c.fill();
        c.strokeStyle = `rgba(255,255,255,${0.35 + 0.2 * k})`; c.lineWidth = (1.2 + 0.6 * k) * s; c.beginPath(); for (let x = 0; x <= W + 18 * s; x += 18 * s) c.lineTo(x, ola(x)); c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.7)'; for (let i = 0; i < 26; i++) { const x = (((i * 0.618 + t * vel * 0.012) % 1) + 1) % 1 * W, b = Math.sin(t * 1.6 + i * 2.1 + k); if (b > 0) { c.globalAlpha = b * 0.8; c.beginPath(); c.arc(x, ola(x) + (2 + (i % 4) * 3) * s, (1 + (i % 3) * 0.7) * s, 0, 7); c.fill(); } } c.globalAlpha = 1;
      });
      c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = s;
      for (let i = 0; i < 16; i++) { const f = (t * (0.07 + (i % 5) * 0.02) + i * 0.37) % 1; c.globalAlpha = Math.sin(Math.PI * f) * 0.8; c.beginPath(); c.arc(((i * 0.618) % 1) * W + Math.sin(t * 1.5 + i) * 10 * s, H - (30 + 190 * f) * s, (2 + (i % 4) * 1.6) * s, 0, 7); c.stroke(); }
      c.globalAlpha = 1;
    },
  },
  encaje: {                                // ondas de encaje con calados; un brillo las recorre
    fijo(g, e) {
      const { s, P } = e, n = Math.round(P / (46 * s)), paso = P / n;
      g.shadowColor = 'rgba(20,12,30,0.55)'; g.shadowBlur = 5 * s; g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const [x, y, q] = e.en(i * paso); g.save(); g.translate(x, y); g.rotate(q);
        g.fillStyle = 'rgba(255,248,238,0.20)'; g.strokeStyle = 'rgba(255,250,242,0.92)'; g.lineWidth = 1.8 * s;
        g.beginPath(); g.arc(0, 0, paso / 2, 0, Math.PI); g.fill(); g.stroke();
        g.lineWidth = s; g.beginPath(); g.arc(0, 0, paso * 0.33, 0, Math.PI); g.stroke();
        for (let k = 0; k < 5; k++) { const u = Math.PI * (k + 0.5) / 5; g.beginPath(); g.arc(Math.cos(u) * paso * 0.415, Math.sin(u) * paso * 0.415, 1.9 * s, 0, 7); g.stroke(); }
        for (let k = 0; k < 5; k++) { const u = k * 2 * Math.PI / 5 + Math.PI / 2; g.beginPath(); g.ellipse(Math.cos(u) * 4.2 * s, 7.4 * s + Math.sin(u) * 4.2 * s, 3.2 * s, 1.7 * s, u, 0, 7); g.stroke(); }
        g.restore();
        const [px, py] = e.en((i + 0.5) * paso); g.fillStyle = '#fffaf2'; g.beginPath(); g.arc(px, py, 2.8 * s, 0, 7); g.fill();
      }
      g.strokeStyle = 'rgba(255,250,242,0.9)'; g.lineWidth = 2 * s; g.stroke(e.camino);
    },
    vivo(c, e, t) {                         // `source-atop`: el brillo solo cae sobre el hilo
      const { W, H, ac } = e, u = ((t * 0.16) % 1.5 - 0.25) * (W + H), l = c.createLinearGradient(u - 260 * e.s, 0, u, 260 * e.s);
      l.addColorStop(0, a(ac, 0)); l.addColorStop(0.5, a(ac, 0.95)); l.addColorStop(1, a(ac, 0));
      c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = l; c.fillRect(0, 0, W, H); c.restore();
    },
  },
  relojeria: {                             // engranajes de laton que avanzan a golpe de segundo
    fijo(g, e) {
      const { s, P } = e; g.shadowColor = 'rgba(10,6,0,0.6)'; g.shadowBlur = 5 * s;
      g.strokeStyle = '#b98a3e'; g.lineWidth = 3.4 * s; g.stroke(e.camino); g.strokeStyle = 'rgba(255,232,176,0.9)'; g.lineWidth = s; g.stroke(e.camino);
      g.fillStyle = '#f0d08a'; for (let u = 0; u < P; u += P / Math.round(P / (120 * s))) { const [x, y] = e.en(u); g.beginPath(); g.arc(x, y, 3.4 * s, 0, 7); g.fill(); }
    },
    vivo(c, e, t) {
      const { s, W, H } = e, f = Math.min(1, (t % 1) / 0.3), golpe = Math.floor(t) + (f < 1 ? 1 - (1 - f) ** 3 + 0.18 * Math.sin(Math.PI * f) : 1);   // escape: salta, se pasa un pelo y para
      for (const [ex, ey, dx, dy] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]]) {
        const q = golpe * (2 * Math.PI / 48) * dx * dy, X = (x) => ex + dx * x * s, Y = (y) => ey + dy * y * s;
        poner(c, engranaje(s, 21, 9), X(126), Y(37), -q * 24 / 9 + 0.35, 1);
        poner(c, engranaje(s, 33, 14), X(33), Y(133), -q * 24 / 14 + 0.12, 1);
        poner(c, engranaje(s, 56, 24), X(48), Y(45), q, 1);
      }
      luzBorde(c, e, golpe / 60, 0.045, '#ffe2a0', 0.9);
    },
  },
};
// ---------- 19. UN BORDE POR LAMINA: la tematica de cada fondo (temas.json dice cual va con cual). Todo en unidades de 1080p. ----------
const TAU = 2 * Math.PI;
const molde = (e, n, lado, pinta) => { const c = hornear(`${n}|${e.k}`, lado * e.k, (g) => { g.scale(e.k, e.k); g.lineCap = g.lineJoin = 'round'; pinta(g); }); c.u = e.k; return c; };
const pega = (c, sp, x, y, ang = 0, z = 1, fx = 1) => { c.save(); c.translate(x, y); c.rotate(ang); c.scale(z * fx / sp.u, z / sp.u); c.drawImage(sp, -sp.width / 2, -sp.height / 2); c.restore(); };
const enU = (e, sp) => { sp.u = e.k; return sp; };
/** Las cuatro esquinas en espejo: (0,0) es la esquina y +x,+y van hacia dentro. k: 0 arriba-izq, 1 arriba-der, 2 abajo-izq, 3 abajo-der. */
const esq = (c, e, fn) => [[0, 0, 1, 1], [e.W, 0, -1, 1], [0, e.H, 1, -1], [e.W, e.H, -1, -1]].forEach(([x, y, i, j], k) => { c.save(); c.translate(x, y); c.scale(i, j); fn(k); c.restore(); });
const filo = (g, e, ...tr) => { g.save(); for (const [col, an, d] of tr) { g.strokeStyle = col; g.lineWidth = an; g.setLineDash(d || []); g.stroke(e.camino); } g.restore(); };
const halo = (c, x, y, r, col, al) => { const l = c.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, a(col, al)); l.addColorStop(1, a(col, 0)); c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = l; c.fillRect(x - r, y - r, 2 * r, 2 * r); c.restore(); };
const cuelga = (c, e, t, x, largo, sp, z = 1, col = 'rgba(38,24,22,0.9)') => { c.save(); c.translate(x, -4); c.rotate(Math.sin(t * 1.1 + x) * 0.05 * (0.6 + 0.6 * e.viento)); c.strokeStyle = col; c.lineWidth = 1.7; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, largo); c.stroke(); pega(c, sp, 0, largo + sp.height / sp.u * z / 2 - 5 * z, 0, z); c.restore(); };
const linea = (g, col, an, ...p) => { g.strokeStyle = col; g.lineWidth = an; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
const disco = (g, col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const grad = (g, x0, y0, x1, y1, ...cs) => { const l = g.createLinearGradient(x0, y0, x1, y1); cs.forEach((c, i) => l.addColorStop(i / (cs.length - 1), c)); return l; };

// ----- figuras (mirando a +x o de pie; se hornean una vez) -----
const mPluma = (e, base, punta, ojo) => molde(e, `pl${base}${punta}${ojo || ''}`, 130, (g) => {
  g.fillStyle = grad(g, -56, 0, 58, 0, base, base, punta); g.beginPath(); g.moveTo(-50, 1); g.bezierCurveTo(-28, -20, 28, -22, 60, -3); g.bezierCurveTo(36, 13, -20, 17, -50, 1); g.fill();
  g.globalAlpha = 0.34; for (let i = 0; i < 17; i++) { const x = -40 + i * 5.4, h = 13 * Math.sin(Math.PI * (i + 2) / 20); linea(g, i % 5 ? 'rgba(255,255,255,0.7)' : 'rgba(20,8,16,0.8)', 0.8, x, 0, x + 9, -h); linea(g, 'rgba(20,8,16,0.55)', 0.8, x, 1, x + 9, h * 0.72); }
  g.globalAlpha = 1; linea(g, mez(punta, '#ffffff', 0.55), 1.5, -62, 5, -40, 1, 0, -1.5, 52, -3);
  if (ojo) { disco(g, '#1a0508', 34, -3, 10); disco(g, ojo, 34, -3, 7.4); disco(g, '#ffd9a8', 35, -4, 3.2); }
});
const mBurbuja = (e) => molde(e, 'bur', 60, (g) => { const l = g.createRadialGradient(-5, -6, 4, 0, 0, 27); l.addColorStop(0, 'rgba(255,255,255,0.10)'); l.addColorStop(0.72, 'rgba(170,215,255,0.16)'); l.addColorStop(0.92, 'rgba(225,200,255,0.55)'); l.addColorStop(1, 'rgba(190,240,255,0.85)'); disco(g, l, 0, 0, 27); g.strokeStyle = 'rgba(42,92,190,0.55)'; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, 27, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 20, 3.5, 4.5); g.stroke(); disco(g, 'rgba(255,255,255,0.8)', 11, 12, 2.4); });
const mFlor = (e, col, r = 20) => molde(e, `fl${col}${r}`, r * 2.3, (g) => PETALOS.flor.pinta(g, r, col));
const mHoja = (e) => enU(e, hojaRosal(e.k)), mRosa = (e, col) => enU(e, rosaEntera(e.k, col));
const mFarolillo = (e, col) => molde(e, `fa${col}`, 120, (g) => {
  g.fillStyle = '#2a1512'; g.fillRect(-13, -50, 26, 7); g.fillRect(-13, 21, 26, 7);
  const l = g.createRadialGradient(0, -10, 2, 0, -10, 40); l.addColorStop(0, '#fff3c4'); l.addColorStop(0.35, mez(col, '#ffd27a', 0.6)); l.addColorStop(1, col); g.fillStyle = l; g.beginPath(); g.ellipse(0, -11, 33, 34, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(80,10,5,0.38)'; g.lineWidth = 1; for (let y = -36; y < 20; y += 7) { const w = 33 * Math.sqrt(1 - ((y + 11) / 34) ** 2); g.beginPath(); g.moveTo(-w, y); g.quadraticCurveTo(0, y + 5, w, y); g.stroke(); }
  linea(g, '#d9a441', 1.6, 0, 28, 0, 38); for (let k = -2; k <= 2; k++) linea(g, col, 1.5, 0, 38, k * 2.6, 58);
});
const mFarol = (e) => molde(e, 'farol', 100, (g) => {
  linea(g, '#1c1626', 3, 0, -48, 0, -36); g.fillStyle = '#2b2236'; g.beginPath(); g.moveTo(-20, -24); g.lineTo(-9, -37); g.lineTo(9, -37); g.lineTo(20, -24); g.fill();
  const l = g.createRadialGradient(0, 6, 2, 0, 4, 32); l.addColorStop(0, '#fff6d0'); l.addColorStop(0.4, '#ffb347'); l.addColorStop(1, '#c9511a'); g.fillStyle = l; g.fillRect(-16, -24, 32, 52);
  for (const x of [-16, 0, 16]) linea(g, '#2b2236', 3, x, -24, x, 28); g.fillStyle = '#2b2236'; g.fillRect(-21, 27, 42, 8);
});
const mEspada = (e) => molde(e, 'esp', 330, (g) => {
  g.fillStyle = grad(g, 0, -6, 0, 6, '#ffffff', '#c9d6ea', '#7f8fb0'); g.beginPath(); g.moveTo(-66, -6); g.lineTo(138, -4); g.lineTo(160, 0); g.lineTo(138, 4); g.lineTo(-66, 6); g.fill(); linea(g, 'rgba(80,95,130,0.7)', 1.2, -60, 0, 130, 0);
  g.strokeStyle = '#e0b04a'; g.lineWidth = 6; g.beginPath(); g.moveTo(-60, -24); g.quadraticCurveTo(-74, 0, -60, 24); g.stroke(); linea(g, '#8e1f3c', 9, -76, 0, -120, 0); for (let x = -80; x > -118; x -= 8) linea(g, '#e8c46a', 1.6, x, -4, x - 3, 4); disco(g, '#e0b04a', -128, 0, 8); disco(g, '#fff0c0', -130, -2, 2.6);
});
const mCopo = (e) => molde(e, 'copo', 90, (g) => { for (let k = 0; k < 6; k++) { g.save(); g.rotate(k * TAU / 6); linea(g, '#f4fbff', 2.6, 0, 0, 38, 0); for (const [x, l] of [[13, 7], [23, 11], [31, 6]]) for (const d of [-1, 1]) linea(g, '#e2f2ff', 2, x, 0, x + l * 0.7, d * l); g.restore(); } disco(g, '#ffffff', 0, 0, 3.4); });
const mPelota = (e) => molde(e, 'pel', 110, (g) => { for (let k = 0; k < 6; k++) { g.fillStyle = ['#ff6fb1', '#fff3f8', '#1fb5bd'][k % 3]; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 48, k * TAU / 6, (k + 1) * TAU / 6); g.fill(); } const l = g.createRadialGradient(-16, -18, 4, 0, 0, 50); l.addColorStop(0, 'rgba(255,255,255,0.65)'); l.addColorStop(0.45, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(70,10,80,0.42)'); disco(g, l, 0, 0, 48); disco(g, '#fff3f8', 0, 0, 7); });
const mAla = (e, c1, c2) => molde(e, `ala${c1}`, 70, (g) => { const l = g.createRadialGradient(0, 0, 2, 0, 0, 34); l.addColorStop(0, '#fffafc'); l.addColorStop(0.55, c1); l.addColorStop(1, c2); g.fillStyle = l; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(6, -30, 34, -34, 31, -12); g.bezierCurveTo(30, -2, 12, 1, 0, 0); g.bezierCurveTo(22, 2, 26, 18, 15, 24); g.bezierCurveTo(6, 26, 1, 10, 0, 0); g.fill(); g.strokeStyle = 'rgba(120,40,80,0.45)'; g.lineWidth = 1; g.stroke(); disco(g, 'rgba(255,255,255,0.85)', 24, -17, 2.6); });
const mPez = (e, col) => molde(e, `pez${col}`, 64, (g) => { g.fillStyle = col; g.beginPath(); g.moveTo(-13, 0); g.lineTo(-29, -11); g.quadraticCurveTo(-23, 0, -29, 11); g.fill(); g.fillStyle = grad(g, 0, -11, 0, 11, mez(col, '#ffffff', 0.45), col, mez(col, '#4a1000', 0.35)); g.beginPath(); g.moveTo(-16, 0); g.quadraticCurveTo(2, -17, 25, 0); g.quadraticCurveTo(2, 15, -16, 0); g.fill(); linea(g, 'rgba(255,255,255,0.75)', 3, 5, -7.5, 4, 7); disco(g, '#fff', 16, -2, 3); disco(g, '#1a1020', 17, -2, 1.7); });
const mNube = (e) => molde(e, 'nube', 340, (g) => { for (const [x, y, r] of [[-118, 40, 34], [118, 40, 34], [0, 40, 60], [-78, 16, 48], [78, 18, 46], [-30, -8, 52], [36, -4, 48], [-4, 26, 54]]) { const l = g.createRadialGradient(x - r * 0.25, y - r * 0.45, r * 0.1, x, y, r); l.addColorStop(0, 'rgba(244,248,255,0.95)'); l.addColorStop(0.55, 'rgba(178,200,244,0.75)'); l.addColorStop(1, 'rgba(96,124,196,0)'); disco(g, l, x, y, r); } });
const mLazo = (e) => molde(e, 'lazo', 170, (g) => {
  for (const d of [-1, 1]) { g.save(); g.scale(d, 1); g.fillStyle = grad(g, 0, 0, 40, 70, '#f3c45e', '#c98a2b'); g.beginPath(); g.moveTo(2, 4); g.quadraticCurveTo(20, 34, 26, 72); g.lineTo(36, 58); g.lineTo(50, 66); g.quadraticCurveTo(36, 26, 8, 0); g.fill(); g.fillStyle = grad(g, 0, -40, 70, 20, '#fff0b8', '#f0bc4e', '#b9781f'); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(20, -48, 82, -46, 74, -4); g.bezierCurveTo(70, 30, 22, 22, 0, 0); g.fill(); g.strokeStyle = 'rgba(120,70,14,0.55)'; g.lineWidth = 1.4; g.stroke(); g.beginPath(); g.moveTo(6, -2); g.quadraticCurveTo(34, -20, 58, -10); g.stroke(); g.restore(); }
  g.fillStyle = grad(g, 0, -12, 0, 12, '#ffe9a6', '#c98a2b'); g.beginPath(); g.ellipse(0, 0, 11, 13, 0, 0, 7); g.fill();
});
const mSombrero = (e) => molde(e, 'somb', 170, (g) => {
  g.fillStyle = grad(g, -44, 0, 44, 0, '#5a86e8', '#2b4ba8', '#152a6e'); g.beginPath(); g.moveTo(-38, 34); g.quadraticCurveTo(-34, -10, -46, -50); g.quadraticCurveTo(0, -62, 46, -50); g.quadraticCurveTo(34, -10, 38, 34); g.fill();
  g.fillStyle = '#0f1f55'; g.beginPath(); g.moveTo(-38, 34); g.lineTo(-37, 14); g.quadraticCurveTo(0, 24, 37, 14); g.lineTo(38, 34); g.fill(); linea(g, '#f0cf7a', 2, -37, 14, -18, 18, 0, 19.5, 18, 18, 37, 14);
  g.fillStyle = grad(g, 0, 26, 0, 50, '#5a86e8', '#1b3486'); g.beginPath(); g.ellipse(0, 37, 70, 13, 0, 0, 7); g.fill(); g.strokeStyle = '#f0cf7a'; g.lineWidth = 1.8; g.stroke();
  g.fillStyle = grad(g, 0, -30, 0, 8, '#e8fbff', '#53b8f2'); g.beginPath(); g.moveTo(0, -32); g.quadraticCurveTo(15, -8, 0, 2); g.quadraticCurveTo(-15, -8, 0, -32); g.fill();
});
const mVela = (e, h) => molde(e, `vela${h}`, 160, (g) => { g.fillStyle = grad(g, -12, 0, 12, 0, '#fff4da', '#f1d3a0', '#b98a55'); g.beginPath(); g.moveTo(-11, 78); g.lineTo(-11, 78 - h); g.quadraticCurveTo(-5, 74 - h, 0, 78 - h); g.quadraticCurveTo(6, 82 - h, 11, 77 - h); g.lineTo(11, 78); g.fill(); g.fillStyle = '#fff4da'; g.beginPath(); g.ellipse(-8, 90 - h, 3.4, 13, 0, 0, 7); g.fill(); linea(g, '#3a2418', 2, 0, 78 - h, 1, 70 - h); });
const mLlama = (e) => molde(e, 'llama', 60, (g) => { const l = g.createRadialGradient(0, 9, 1, 0, 3, 22); l.addColorStop(0, '#fffbe6'); l.addColorStop(0.4, '#ffd257'); l.addColorStop(0.8, 'rgba(255,122,30,0.85)'); l.addColorStop(1, 'rgba(255,80,10,0)'); g.fillStyle = l; g.beginPath(); g.moveTo(0, -23); g.bezierCurveTo(12, -4, 12, 15, 0, 17); g.bezierCurveTo(-12, 15, -9, -2, 0, -23); g.fill(); });
const mEsfera = (e) => molde(e, 'esfera', 260, (g) => {
  g.strokeStyle = grad(g, -110, -110, 110, 110, '#fff0b8', '#d9a441', '#8a5a18'); g.lineWidth = 13; g.beginPath(); g.arc(0, 0, 108, 0, 7); g.stroke(); disco(g, 'rgba(14,32,84,0.80)', 0, 0, 101); g.strokeStyle = 'rgba(240,207,122,0.8)'; g.lineWidth = 1.6; for (const r of [96, 70, 40]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  g.fillStyle = '#ffe9a6'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 17px Georgia,serif'; ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, k) => { g.save(); g.rotate(k * TAU / 12); g.fillText(n, 0, -84); g.restore(); });
  for (let k = 0; k < 60; k++) { g.save(); g.rotate(k * TAU / 60); linea(g, '#f0cf7a', k % 5 ? 1 : 2.4, 0, -101, 0, -96); g.restore(); } for (let k = 0; k < 8; k++) { g.save(); g.rotate(k * TAU / 8); g.fillStyle = k % 2 ? '#f0cf7a' : '#7fc4f5'; g.beginPath(); g.moveTo(0, -38); g.lineTo(5, -8); g.lineTo(-5, -8); g.fill(); g.restore(); }
});
const mEngraneCian = (e, R, d) => molde(e, `ec${R}`, (R + 12) * 2, (g) => { g.strokeStyle = '#8fe8ff'; g.fillStyle = 'rgba(38,140,200,0.34)'; g.shadowColor = '#2fb8ff'; g.shadowBlur = 8 * e.k; g.lineWidth = 2; g.beginPath(); for (let k = 0; k < d; k++) { const p = TAU / d, q = k * p; for (const [u, v] of [[-0.3, -7], [-0.18, 6], [0.18, 6], [0.3, -7]]) g.lineTo(Math.cos(q + u * p) * (R + v), Math.sin(q + u * p) * (R + v)); } g.closePath(); g.moveTo(R * 0.7, 0); g.arc(0, 0, R * 0.7, 0, 7); g.fill('evenodd'); g.stroke(); for (let k = 0; k < 6; k++) { const q = k * TAU / 6; linea(g, '#8fe8ff', R * 0.06, Math.cos(q) * R * 0.2, Math.sin(q) * R * 0.2, Math.cos(q) * R * 0.7, Math.sin(q) * R * 0.7); } g.lineWidth = 2; g.beginPath(); g.arc(0, 0, R * 0.2, 0, 7); g.stroke(); });
const NEON = { nota: 'M-6 14a7 5 0 1 0 6 5V-16L16 -20V8M10 13a7 5 0 1 0 6 -5M0 -8L16 -12', corazon: 'M0 18C-26 0 -18 -20 -6 -17C-2 -16 0 -12 0 -9C0 -12 2 -16 6 -17C18 -20 26 0 0 18Z', estrella: 'M0 -20L6 -6L20 -6L9 3L13 18L0 9L-13 18L-9 3L-20 -6L-6 -6Z', cuenco: 'M-20 -2H20C19 12 10 18 0 18C-10 18 -19 12 -20 -2ZM-8 -8C-12 -13 -4 -15 -8 -21M2 -8C-2 -13 6 -15 2 -21M12 -8C8 -13 16 -15 12 -21', cascos: 'M-17 4V-2A17 17 0 0 1 17 -2V4M-17 2H-11V16H-17ZM17 2H11V16H17Z' };
const mLetrero = (e, n, col) => molde(e, `neo${n}${col}`, 100, (g) => { g.fillStyle = 'rgba(12,10,28,0.80)'; g.beginPath(); g.roundRect(-32, -36, 64, 72, 9); g.fill(); g.shadowColor = col; g.shadowBlur = 12 * e.k; g.strokeStyle = col; g.lineWidth = 3; g.stroke(); const p = new Path2D(NEON[n]); g.lineWidth = 3.4; g.stroke(p); g.stroke(p); g.shadowBlur = 0; g.strokeStyle = '#ffffff'; g.lineWidth = 1.2; g.stroke(p); });
const rosetaVitral = (g, R) => { for (let a1 = 3; a1 > 0; a1--) { const r = R * a1 / 3, n = 3 + a1 * 3; for (let k = 0; k < n; k++) { g.fillStyle = [['#c8372d', '#f2a33a', '#7a1f4a'], ['#ffd277', '#d9542b', '#f7b84a'], ['#fff0c0', '#ffb347', '#ffe08a']][3 - a1][k % 3]; g.globalAlpha = 0.82; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r, k * Math.PI / 2 / n, (k + 1) * Math.PI / 2 / n); g.fill(); g.globalAlpha = 1; g.strokeStyle = '#2a1a14'; g.lineWidth = 3.4; g.stroke(); } } g.strokeStyle = '#d9a441'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, R + 4, 0, Math.PI / 2); g.stroke(); };
const cadena = (g, e, c1, c2) => { for (let u = 0, i = 0; u < e.P; u += 17, i++) { const [x, y, q] = e.en(u); g.save(); g.translate(x, y); g.rotate(q); g.lineWidth = 3; g.strokeStyle = i % 2 ? c1 : c2; g.beginPath(); g.ellipse(0, 0, 11, i % 2 ? 6 : 2.4, 0, 0, 7); g.stroke(); g.restore(); } };
const flora = (c, e, t, ps) => { for (const [sp, x, y, z, r = 0] of ps) pega(c, sp, x, y, r + Math.sin(t * 0.9 + x) * 0.05, z * (1 + 0.02 * Math.sin(t * 1.2 + y))); };
const suben = (c, e, t, n, alto, fn) => { for (let i = 0; i < n; i++) { const f = (t * (0.035 + (i % 5) * 0.012) + i * 0.37) % 1, lado = i % 2; fn((lado ? e.W - 1 : 0) + (lado ? -1 : 1) * (18 + ((i * 0.618) % 1) * 78 + Math.sin(t * 1.3 + i) * 9), e.H + 20 - f * alto, Math.sin(Math.PI * f), i); } };
const chispas = (c, e, t, motor, n, col) => { c.save(); c.globalCompositeOperation = 'lighter'; for (let i = 0; i < n; i++) { const b = Math.sin(t * 1.3 + i * 2.4) ** 7; if (b > 0.06) { const [x, y] = e.en((i * 0.618 % 1) * e.P); motor.estrella(c, x + Math.sin(i * 9) * 26, y + Math.cos(i * 7) * 26, 12 * b, i, b, col); } } c.restore(); };

const TEMAS = {
  ojo: {                                   // 006ktim...: el ojo rojo, sus zarcillos y las cadenas
    fijo(g, e) { cadena(g, e, '#5d6b94', '#2c3558'); },
    vivo(c, e, t, motor) {
      const [mx, my] = motor.mouseSuave || [0.5, 0.5];
      esq(c, e, (k) => {
        for (let i = 0; i < 6; i++) { c.strokeStyle = ['#7d0d1c', '#c21a2b', '#ff4a4a'][i % 3]; c.lineWidth = 7 - i * 0.8; c.beginPath(); const q = 0.08 + i * 0.27; for (let r = 40; r <= 215 - 14 * Math.abs(i - 2.5); r += 11) { const o = q + Math.sin(r / 34 - t * 1.1 + i * 1.7) * 0.09 * (r / 110); c.lineTo(Math.cos(o) * r, Math.sin(o) * r); } c.stroke(); }
        const cierra = Math.max(0.06, 1 - Math.max(0, 1 - Math.abs(((t + k * 0.13) % 6.5) - 0.2) / 0.16));
        c.save(); c.translate(64, 62); c.rotate(Math.PI / 4); halo(c, 0, 0, 90, '#ff2a2a', 0.4); c.scale(1, cierra);
        c.beginPath(); c.moveTo(-54, 0); c.quadraticCurveTo(0, -46, 54, 0); c.quadraticCurveTo(0, 46, -54, 0); c.fillStyle = '#f3cfc4'; c.fill(); c.save(); c.clip();
        c.rotate(-Math.PI / 4); const ix = (mx - 0.5) * 26 * (k % 2 ? -1 : 1), iy = (my - 0.5) * 20 * (k > 1 ? -1 : 1), l = c.createRadialGradient(ix, iy, 2, ix, iy, 21); l.addColorStop(0, '#ffb08a'); l.addColorStop(0.35, '#ff2f2f'); l.addColorStop(1, '#5c0612'); disco(c, l, ix, iy, 21); disco(c, '#1b0207', ix, iy, 6.5); motor.estrella(c, ix, iy, 15, 0, 0.95, '255,240,230'); c.restore();
        c.strokeStyle = '#4a0612'; c.lineWidth = 6; c.stroke(); c.restore();
      });
      luzBorde(c, e, t * 0.03, 0.06, '#ff3b3b', 0.8);
    },
  },
  carmesi: {                               // Ronova y 50048679: sus alas de llama roja y la gema de su pasador
    fijo(g, e) { filo(g, e, ['rgba(16,3,7,0.9)', 7], ['#8d1023', 3], ['#ff8d86', 1.1]); },
    vivo(c, e, t) {
      const ala = molde(e, 'alallama', 236, (g) => {
        g.translate(-108, 0); const f = new Path2D('M0 8C44 -40 128 -56 214 -14C176 -20 150 -8 128 8C92 32 40 34 0 22Z');
        g.shadowColor = '#ff2a3c'; g.shadowBlur = 9 * e.k; g.fillStyle = grad(g, 0, 0, 212, 0, '#1d0206', '#7d0a1b', '#d81a33', '#ff6d62'); g.fill(f); g.shadowBlur = 0;
        g.save(); g.clip(f); for (let i = 0; i < 5; i++) { g.strokeStyle = `rgba(255,${120 + i * 14},${112 + i * 10},${0.5 - i * 0.05})`; g.lineWidth = 1.5; g.beginPath(); g.moveTo(14 + i * 20, 24 - i * 2); g.quadraticCurveTo(66 + i * 26, 6 - i * 5, 118 + i * 26, -34 + i * 3); g.stroke(); } g.restore();
        g.strokeStyle = 'rgba(255,170,160,0.9)'; g.lineWidth = 1.5; g.stroke(f); });
      const gema = molde(e, 'gemaron', 96, (g) => { const f = (z) => { g.beginPath(); g.moveTo(-42 * z, 0); g.quadraticCurveTo(-8 * z, -5 * z, 0, -19 * z); g.quadraticCurveTo(8 * z, -5 * z, 42 * z, 0); g.quadraticCurveTo(8 * z, 5 * z, 0, 19 * z); g.quadraticCurveTo(-8 * z, 5 * z, -42 * z, 0); g.fill(); };
        g.shadowColor = '#ff2438'; g.shadowBlur = 8 * e.k; g.fillStyle = '#14040a'; f(1); g.shadowBlur = 0; g.fillStyle = grad(g, 0, -16, 0, 16, '#ff7a70', '#d3142c', '#6b0717'); f(0.82); g.fillStyle = '#fff3f0'; f(0.44); g.fillStyle = '#c40f27'; f(0.27); });
      esq(c, e, (k) => {
        halo(c, 40, 40, 220, '#ff1e2e', 0.30 + 0.09 * Math.sin(t * 1.1 + k));
        for (const m of [0, 1]) { c.save(); if (m) { c.rotate(Math.PI / 2); c.scale(1, -1); } for (let i = 3; i >= 0; i--) { const q = 0.10 + i * 0.205 + Math.sin(t * 0.9 + i * 0.6 + k) * 0.03 * (0.6 + 0.6 * e.viento), z = 1.02 - i * 0.17; pega(c, ala, 4 + Math.cos(q) * 104 * z, 6 + Math.sin(q) * 104 * z, q, z); } c.restore(); }
        pega(c, gema, 44, 44, Math.PI / 4, 1.05); halo(c, 44, 44, 60, '#ff5a5a', 0.30 + 0.18 * Math.sin(t * 1.6 + k));
        for (let i = 0; i < 6; i++) { const u = (t * 0.06 + i * 0.167) % 1, d = 60 + 230 * u; halo(c, d * Math.cos(0.3 + i * 0.2) + 8 * Math.sin(t + i), d * Math.sin(0.3 + i * 0.2), 9, '#ff6a58', 0.95 * Math.sin(Math.PI * u)); }
      });
      luzBorde(c, e, -t * 0.03, 0.06, '#ff6a60', 0.9);
    },
  },
  serafin: {                               // Remielle: alas blancas, anillos de oro dentados y luz magenta
    fijo(g, e) { filo(g, e, ['rgba(60,20,90,0.6)', 5], ['#f6cfe9', 1.6]); },
    vivo(c, e, t) { const f = mPluma(e, '#f4ecff', '#ffb3dc'), h = mPluma(e, '#cdb6f0', '#f7e6ff'); esq(c, e, (k) => { for (const [R, w, d] of [[196, 5, 1], [168, 2.4, -1]]) { c.save(); c.rotate(t * 0.06 * d); c.strokeStyle = '#d9b25c'; c.lineWidth = w; c.beginPath(); c.arc(0, 0, R, 0, 7); c.stroke(); c.lineWidth = 7; c.setLineDash([5, R * TAU / 72 - 5]); c.beginPath(); c.arc(0, 0, R + d * 6, 0, 7); c.stroke(); c.restore(); } halo(c, 30, 30, 190, '#ff6fd0', 0.28); const b = Math.sin(t * 0.9 + k) * 0.05; for (const m of [0, 1]) { c.save(); if (m) { c.rotate(Math.PI / 2); c.scale(1, -1); } for (const [sp, n, L, z] of [[h, 6, 1, 1.75], [f, 5, 0.72, 1.3], [f, 4, 0.46, 0.9]]) for (let i = 0; i < n; i++) { const q = 0.05 + i * 0.118 + b * (1 + i * 0.25), R = (104 - i * 9) * L + 14; pega(c, sp, 6 + Math.cos(q) * R, 12 + Math.sin(q) * R, q, z * (1 - i * 0.07)); } c.restore(); } }); luzBorde(c, e, t * 0.05, 0.09, '#ff7fe0', 0.95); luzBorde(c, e, 0.5 + t * 0.05, 0.09, '#8fb8ff', 0.8); },
  },
  brujeria: {                              // biblioteca: estantes de libros, faroles y el gato
    fijo(g, e) {
      const az = semilla(31); filo(g, e, ['rgba(26,14,48,0.7)', 5], ['#8f6be0', 1.6]);
      for (const d of [0, 1]) { g.save(); if (d) { g.translate(e.W, 0); g.scale(-1, 1); } for (let x = 6, i = 0; x < 330; i++) { const w = 13 + az() * 15, h = (128 - x * 0.2) * (0.72 + 0.32 * az()), col = ['#5b2d8f', '#2f4a9e', '#8f2d5b', '#2a6f7a', '#7a4a22'][Math.floor(az() * 5)]; g.fillStyle = grad(g, x, 0, x + w, 0, mez(col, '#ffffff', 0.25), col, mez(col, '#0a0618', 0.55)); g.beginPath(); g.roundRect(x, e.H - h, w - 1.5, h + 4, 2.5); g.fill(); g.fillStyle = '#e8c46a'; g.fillRect(x + 1, e.H - h + 11, w - 3.5, 2.2); g.fillRect(x + 1, e.H - h + 17, w - 3.5, 1.2); if (i % 2) g.fillRect(x + w / 2 - 1.5, e.H - h * 0.55, 3, 13); x += w; } g.restore(); }
    },
    vivo(c, e, t, motor) {
      const f = mFarol(e); [[0.035, 60, 1.15], [0.085, 24, 0.85], [0.13, 92, 0.7]].forEach(([u, l, z], i) => [u, 1 - u].forEach((v) => { cuelga(c, e, t, v * e.W, l, f, z, '#2b2236'); halo(c, v * e.W, l + 50 * z, 110 * z, '#ff9a3c', 0.42 + 0.08 * Math.sin(t * 7 + i * 3 + v) * Math.sin(t * 3.1 + i)); }));
      c.save(); c.translate(e.W - 118, e.H - 92); c.fillStyle = '#120c20'; c.beginPath(); c.ellipse(0, -22, 23, 27, 0, 0, 7); c.fill(); c.beginPath(); c.arc(-5, -56, 16, 0, 7); c.fill(); for (const d of [-1, 1]) { c.beginPath(); c.moveTo(-5 + d * 14, -61); c.lineTo(-5 + d * 14, -84); c.lineTo(-5 + d * 1, -70); c.fill(); }   // gato
      c.strokeStyle = '#120c20'; c.lineWidth = 8; c.lineCap = 'round'; c.beginPath(); c.moveTo(18, -6); c.bezierCurveTo(48, 0, 52 + 8 * Math.sin(t * 1.4), -26, 40 + 15 * Math.sin(t * 1.4 + 0.6), -54); c.stroke(); if (t % 5 > 0.16) for (const d of [-1, 1]) { c.fillStyle = '#ffd34d'; c.beginPath(); c.ellipse(-5 + d * 6.5, -57, 3.1, 3.8, 0, 0, 7); c.fill(); c.fillStyle = '#120c20'; c.fillRect(-5.7 + d * 6.5, -60, 1.5, 6); } c.restore();
      chispas(c, e, t, motor, 18, '205,170,255'); luzBorde(c, e, t * 0.03, 0.05, '#b48cff', 0.7);
    },
  },
  capilla: {                               // catedral: rosetones de vitral arriba, velas y rosas abajo
    fijo(g, e) { filo(g, e, ['rgba(50,24,8,0.7)', 6], ['#e8b85a', 2.4]); esq(g, e, (k) => { if (k < 2) rosetaVitral(g, 150); }); },
    vivo(c, e, t) { esq(c, e, (k) => { if (k < 2) { halo(c, 40, 40, 240, '#ffb347', 0.26 + 0.05 * Math.sin(t * 0.8 + k)); return; } c.save(); c.scale(1, -1); [[34, 108], [66, 74], [98, 92], [130, 52]].forEach(([x, h], i) => { pega(c, mVela(e, h), x, -80); const b = 1 + 0.10 * Math.sin(t * 9 + i * 2 + k) * Math.sin(t * 4.3 + i), y = -h - 19; halo(c, x, y, 70 * b, '#ffa63c', 0.42); pega(c, mLlama(e), x, y, Math.sin(t * 3.4 + i * 2) * 0.09, b); }); flora(c, e, t, [[mRosa(e, '#c2183c'), 34, -26, 1], [mRosa(e, '#e0384a'), 88, -20, 0.8], [mRosa(e, '#a3142f'), 134, -14, 0.62], [mRosa(e, '#c2183c'), 170, -8, 0.42]]); c.restore(); }); luzBorde(c, e, t * 0.03, 0.06, '#ffd27a', 0.8); },
  },
  hanami: {                                // cerezos: ramas cargadas y campanillas de viento
    fijo(g, e) { filo(g, e, ['rgba(255,255,255,0.75)', 3.4], ['#f08db0', 1.4]); esq(g, e, (k) => { if (k > 1) return; linea(g, '#5b3a3c', 11, -6, 44, 60, 40, 130, 58); linea(g, '#5b3a3c', 6, 130, 58, 210, 50, 290, 66); linea(g, '#5b3a3c', 6, 60, 40, 92, 96, 84, 158); linea(g, '#7a5150', 2.4, 0, 41, 60, 37, 130, 55, 210, 47); }); },
    vivo(c, e, t) {
      const F = ['#ffd0e0', '#ffb7d0', '#ffffff'].map((q) => mFlor(e, q)), s = molde(e, 'furin', 110, (g) => { g.fillStyle = grad(g, 0, -46, 0, 0, 'rgba(240,252,255,0.95)', 'rgba(96,172,236,0.85)'); g.beginPath(); g.arc(0, -20, 25, Math.PI * 0.9, TAU + 0.32); g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 1.6; g.stroke(); disco(g, '#ff7fa6', -9, -24, 4.4); disco(g, '#ff7fa6', 8, -17, 3.4); linea(g, '#e8688f', 1.4, 0, -20, 0, 14); g.fillStyle = grad(g, 0, 15, 0, 48, '#ffe6ee', '#ff9dbd'); g.beginPath(); g.roundRect(-6, 15, 12, 32, 2); g.fill(); disco(g, '#ffffff', 0, 39, 2.6); });
      esq(c, e, (k) => { if (k > 1) { flora(c, e, t, [[F[1], 24, 20, 1], [F[0], 60, 14, 0.8], [F[2], 20, 58, 0.72], [F[1], 92, 10, 0.5]]); return; } const az = semilla(5 + k); for (let i = 0; i < 30; i++) { const u = az(), [x, y] = i % 3 ? [u * 300, 44 + u * 20] : [70 + u * 22, 60 + u * 110]; pega(c, F[i % 3], x + (az() - 0.5) * 44, y + (az() - 0.5) * 46, az() * 6 + Math.sin(t * 1.1 + i) * 0.07, 0.55 + az() * 0.6); } });
      for (const u of [0.19, 0.81]) cuelga(c, e, t * 1.4, u * e.W, 46, s, 1, '#e8688f'); luzBorde(c, e, t * 0.03, 0.05, '#ffb3cc', 0.8);
    },
  },
  lunar: {                                 // columbina: el hilo con cuentas y las lunas blancas de la lamina, flores de la rama y lotos azules
    fijo(g, e) {
      filo(g, e, ['rgba(70,150,255,0.30)', 6], ['rgba(236,247,255,0.92)', 1.5]);
      esq(g, e, (k) => { if (k > 1) return; g.shadowColor = '#7cc8ff'; g.shadowBlur = 7 * e.k;
        for (const [R, an] of k ? [[118, 1.8], [132, 0.9]] : [[118, 1.8], [132, 0.9], [196, 1.1]])      // a la derecha esta el retrato: sin orbita larga
          { g.strokeStyle = 'rgba(236,247,255,0.9)'; g.lineWidth = an; g.beginPath(); g.arc(0, 0, R, 0.08, Math.PI / 2 - 0.08); g.stroke(); }
        for (const [R, q, z] of [[118, 0.22, 3.2], [118, 1.35, 3.2], [132, 0.62, 2], [132, 0.95, 2], ...(k ? [] : [[196, 0.3, 2.6], [196, 0.78, 3.4], [196, 1.27, 2.6]])]) disco(g, '#ffffff', R * Math.cos(q), R * Math.sin(q), z); });
    },
    vivo(c, e, t, motor) {
      const luna = (R) => molde(e, `luna${R}`, R * 2.4, (g) => { const l = g.createRadialGradient(R * 0.2, R * 0.2, 0, 0, 0, R); l.addColorStop(0, '#ffffff'); l.addColorStop(0.75, '#f4fbff'); l.addColorStop(1, '#bfe4ff'); g.save(); g.shadowColor = '#9fdcff'; g.shadowBlur = 7 * e.k; disco(g, l, 0, 0, R); g.restore(); g.beginPath(); g.arc(0, 0, R, 0, 7); g.clip(); g.fillStyle = grad(g, -R, -R, 0, 0, '#0f4f86', '#3fa3cf'); g.beginPath(); g.arc(0, 0, R + 1, 0, 7); g.arc(R * 0.34, R * 0.34, R * 1.02, 0, 7, true); g.fill('evenodd'); });
      const gota = molde(e, 'gotaluna', 60, (g) => { g.fillStyle = grad(g, -8, -18, 8, 18, '#ffffff', '#8fd8ff', '#2f7fe0'); g.beginPath(); g.moveTo(0, -20); g.bezierCurveTo(3, -8, 10, 0, 10, 8); g.arc(0, 8, 10, 0, Math.PI); g.bezierCurveTo(-10, 0, -3, -8, 0, -20); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1; g.stroke(); disco(g, 'rgba(255,255,255,0.95)', -3.5, 5, 2.4); });
      const rama = (n, col) => molde(e, `rama${n}`, 52, (g) => { g.shadowColor = '#6fc4ff'; g.shadowBlur = 5 * e.k; for (let i = 0; i < 5; i++) { g.save(); g.rotate(i * TAU / 5); g.fillStyle = grad(g, 0, 0, 0, -20, '#5aa9f2', col, '#ffffff'); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-13, -7, -10, -21, -2, -20); g.lineTo(0, -17); g.lineTo(2, -20); g.bezierCurveTo(10, -21, 13, -7, 0, 0); g.fill(); g.restore(); } g.shadowBlur = 0; for (let i = 0; i < 5; i++) { const q = i * TAU / 5 + 0.6; linea(g, 'rgba(255,255,255,0.9)', 0.9, 0, 0, 7 * Math.cos(q), 7 * Math.sin(q)); disco(g, '#ffffff', 7 * Math.cos(q), 7 * Math.sin(q), 1.3); } });
      const F = [rama(0, '#dff1ff'), rama(1, '#b9dcff')];
      const cor = molde(e, 'azul', 70, (g) => { for (const q of [-0.95, 0.95, -0.45, 0.45, 0]) { g.save(); g.rotate(q); g.fillStyle = grad(g, 0, 6, 0, -30, '#eafcff', '#57c4ff', '#1f74e8'); g.beginPath(); g.moveTo(0, 8); g.bezierCurveTo(-13, -6, -9, -26, 0, -30); g.bezierCurveTo(9, -26, 13, -6, 0, 8); g.fill(); g.restore(); } });
      esq(c, e, (k) => {
        if (k < 2) {
          halo(c, 30, 30, 210, '#4aa8ff', 0.30 + 0.06 * Math.sin(t * 0.7 + k));
          pega(c, luna(34), 50, 50, Math.sin(t * 0.25 + k) * 0.12);
          for (const [R, r0, fase] of k ? [[118, 11, 0]] : [[118, 13, 0], [196, 9, 2.4]]) { const q = Math.PI / 4 + 0.52 * Math.sin(t * 0.16 + fase + k * 1.7), x = R * Math.cos(q), y = R * Math.sin(q); halo(c, x, y, r0 * 3.4, '#bfe6ff', 0.5); pega(c, luna(r0), x, y); }
          flora(c, e, t, [[F[0], 104, 16, 0.82], [F[1], 134, 26, 0.6], [F[0], 160, 13, 0.5], [F[1], 16, 104, 0.82], [F[0], 26, 134, 0.6], [F[1], 13, 160, 0.5]]);
          return;
        }
        c.save(); c.scale(1, -1);
        [[18, 150], [46, 104], [74, 168], [104, 82], [134, 122], [168, 62], [204, 92], [240, 44], [282, 60], [326, 30]].forEach(([x, h], i) => { const d = Math.sin(t * 0.9 + i * 0.7) * h * 0.07 * (0.6 + 0.6 * e.viento); c.strokeStyle = grad(c, 0, 0, 0, -h, 'rgba(30,110,200,0.15)', '#4fb4ff'); c.lineWidth = 2.2; c.beginPath(); c.moveTo(x, 0); c.quadraticCurveTo(x, -h * 0.5, x + d, -h); c.stroke(); halo(c, x + d, -h - 6, 46, '#3fa8ff', 0.42 + 0.16 * Math.sin(t * 1.3 + i)); pega(c, cor, x + d, -h - 4, d * 0.012, 0.62 + 0.3 * ((i * 0.618) % 1)); });
        for (let i = 0; i < 7; i++) { const u = (t * 0.07 + i * 0.143) % 1, x = 24 + 280 * ((i * 0.618) % 1) + 12 * Math.sin(t * 0.8 + i * 2); halo(c, x, -60 - 210 * u, 9, '#dff4ff', 0.9 * Math.sin(Math.PI * u)); }
        c.restore();
      });
      [[212, 26, 0.62], [246, 58, 0.85], [280, 18, 0.55]].forEach(([x, l, z]) => { for (const X of [x, e.W - x]) cuelga(c, e, t * 0.9, X, l, gota, z, 'rgba(236,247,255,0.8)'); });
      for (const q of [0, 0.5]) luzBorde(c, e, q + t * 0.025, 0.05, '#cfeaff', 0.9);
      chispas(c, e, t, motor, 18, '215,235,255');
    },
  },
  duelo: {                                 // dos-caballeras: espadas cruzadas, rosas y destellos
    fijo(g, e) { filo(g, e, ['rgba(120,30,90,0.45)', 6], ['#ffe9b0', 2.6]); },
    vivo(c, e, t, motor) { const s = mEspada(e); esq(c, e, (k) => { pega(c, s, 142, 34, 0.09, 0.92); pega(c, s, 34, 142, Math.PI / 2 - 0.09, 0.92); const f = ((t * 0.28 + k * 0.25) % 1) * 1.6; if (f < 1) { c.save(); c.globalCompositeOperation = 'lighter'; const b = Math.sin(Math.PI * f); motor.estrella(c, 90 + f * 195, 29 + f * 18, 20 * b, f * 2, b, '255,255,255'); motor.estrella(c, 29 + f * 18, 90 + f * 195, 20 * b, f * 2, b, '255,255,255'); c.restore(); } flora(c, e, t, [[mHoja(e), 92, 74, 1, 0.6], [mHoja(e), 70, 96, 1, 1.0], [mRosa(e, '#ff8fb4'), 48, 48, 1.15], [mRosa(e, '#ffc29a'), 100, 30, 0.6], [mRosa(e, '#ffd6e4'), 30, 100, 0.6]]); }); chispas(c, e, t, motor, 24, '255,235,250'); luzBorde(c, e, t * 0.04, 0.06, '#ffd6f0', 0.9); },
  },
  mecanismo: {                             // engranajes: ruedas de luz cian que engranan y pulsos por el circuito
    fijo(g, e) { filo(g, e, ['rgba(8,30,60,0.6)', 6], ['#5fd4ff', 1.8], ['rgba(190,245,255,0.9)', 1, [26, 14, 4, 14]]); esq(g, e, () => { g.shadowColor = '#2fb8ff'; g.shadowBlur = 8 * e.k; for (const [r, d] of [[178, [40, 12]], [190, [3, 9]]]) { g.setLineDash(d); g.strokeStyle = 'rgba(120,220,255,0.8)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r, 0, Math.PI / 2); g.stroke(); } g.setLineDash([]); linea(g, '#5fd4ff', 1.8, 190, 40, 236, 40, 254, 58, 330, 58); disco(g, '#c8f6ff', 330, 58, 4); linea(g, '#5fd4ff', 1.8, 40, 190, 40, 236, 58, 254, 58, 330); disco(g, '#c8f6ff', 58, 330, 4); }); },
    vivo(c, e, t) { const A = mEngraneCian(e, 104, 26), B = mEngraneCian(e, 36, 9), v = t * 0.16; esq(c, e, (k) => { halo(c, 20, 20, 210, '#1f9dff', 0.24 + 0.1 * e.bajo); pega(c, A, 18, 18, v + k, 1); pega(c, B, 158, 40, -v * 26 / 9 + 0.1, 1); pega(c, B, 40, 158, -v * 26 / 9 + 0.35, 1); }); for (const q of [0, 0.25, 0.5, 0.75]) luzBorde(c, e, q + t * 0.045, 0.035, '#8fe8ff', 1); },
  },
  matsuri: {                               // festival: farolillos encendidos y fuegos artificiales
    fijo(g, e) { filo(g, e, ['rgba(60,8,12,0.7)', 6], ['#f2b04a', 2.2]); },
    vivo(c, e, t) {
      const L = [mFarolillo(e, '#d8301f'), mFarolillo(e, '#f06a1c')];
      c.strokeStyle = '#3a1712'; c.lineWidth = 3; c.beginPath(); for (let u = 0; u <= 1.001; u += 0.01) c.lineTo(u * e.W, 6 + 20 * Math.abs(Math.sin(u * Math.PI * 7))); c.stroke();
      [[0.03, 40, 1.15], [0.08, 14, 0.85], [0.128, 62, 0.95], [0.178, 22, 0.7], [0.228, 8, 0.55]].forEach(([u, l, z], i) => [u, 1 - u].forEach((v) => { cuelga(c, e, t, v * e.W, l, L[i % 2], z, '#3a1712'); halo(c, v * e.W, l + 46 * z, 100 * z, '#ff8a2a', 0.34 + 0.07 * Math.sin(t * 2.2 + i + v * 5)); }));
      for (let i = 0; i < 4; i++) { const f = ((t * 0.32 + i * 0.27) % 1), n = Math.floor(t * 0.32 + i * 0.27), x = (i % 2 ? 0.93 - 0.06 * ((n * 0.618) % 1) : 0.07 + 0.06 * ((n * 0.414) % 1)) * e.W, y = 330 + 240 * ((n * 0.732 + i * 0.3) % 1), R = 78 * (1 - (1 - f) ** 3); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = (1 - f) ** 1.3; for (let k = 0; k < 22; k++) { const q = k * TAU / 22; linea(c, ['#ff5a4a', '#ffd25a', '#ff9be0'][(n + k % 2) % 3], 2.2, x + Math.cos(q) * R * 0.66, y + Math.sin(q) * R * 0.66 + 16 * f * f, x + Math.cos(q) * R, y + Math.sin(q) * R + 22 * f * f); } c.restore(); }
      luzBorde(c, e, t * 0.035, 0.05, '#ffb347', 0.85);
    },
  },
  burbujeo: {                              // furina-burbujas: chisteras que sueltan pompas
    fijo(g, e) { filo(g, e, ['rgba(255,255,255,0.75)', 4], ['#4f8df0', 1.8]); },
    vivo(c, e, t) { const b = mBurbuja(e); esq(c, e, (k) => { if (k < 2) [[34, 32, 1.1], [82, 24, 0.62], [28, 84, 0.7], [118, 38, 0.4], [70, 64, 0.5], [40, 128, 0.42]].forEach(([x, y, z], i) => pega(c, b, x + Math.sin(t * 0.8 + i * 2) * 4, y + Math.cos(t * 0.9 + i) * 4, 0, z)); }); suben(c, e, t, 26, 900, (x, y, al, i) => { c.globalAlpha = Math.min(1, al * 2.2); pega(c, b, x, y, 0, 0.28 + ((i * 0.414) % 1) * 0.62); }); c.globalAlpha = 1; const s = mSombrero(e); pega(c, s, 78, e.H - 50, -0.2 + Math.sin(t * 0.8) * 0.03, 1); pega(c, s, e.W - 78, e.H - 50, 0.2 - Math.sin(t * 0.8) * 0.03, 1); luzBorde(c, e, t * 0.04, 0.06, '#9fd4ff', 0.9); },
  },
  opera: {                                 // furina-sombrero: esferas doradas que dan la hora, abanicos y gotas
    fijo(g, e) { filo(g, e, ['rgba(14,32,84,0.8)', 6], ['#f0cf7a', 2.4]); esq(g, e, (k) => { if (!k) return; if (k === 1) g.scale(0.62, 0.62); for (let i = 0; i < 7; i++) { const q = i * Math.PI / 2 / 7; g.fillStyle = grad(g, 0, 0, Math.cos(q) * 130, Math.sin(q) * 130, '#1b3486', i % 2 ? '#e9c46a' : '#3f7fe0'); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, i % 2 ? 112 : 132, q, q + Math.PI / 14 * 1.02); g.fill(); g.strokeStyle = '#f0cf7a'; g.lineWidth = 2; g.stroke(); } }); },
    vivo(c, e, t) { const d = location.hostname.startsWith('graba') ? new Date(2026, 0, 1, 10, 9, 36) : new Date(), m = d.getMinutes() + d.getSeconds() / 60, h = d.getHours() % 12 + m / 60, D = mEsfera(e); for (const x of [92]) { pega(c, D, x, 88, 0, 0.8);      /* solo a la izquierda: a la derecha tapaba el logotipo de la lamina */ c.save(); c.translate(x, 88); c.lineCap = 'round'; for (const [q, l, an, col] of [[h / 12, 40, 5.5, '#fff0b8'], [m / 60, 62, 3.6, '#fff0b8'], [d.getSeconds() / 60, 68, 1.6, '#7fd0ff']]) { c.save(); c.rotate(q * TAU); linea(c, col, an, 0, 10, 0, -l); c.restore(); } disco(c, '#f0cf7a', 0, 0, 6); c.restore(); } for (let i = 0; i < 16; i++) { const f = (t * (0.10 + (i % 4) * 0.03) + i * 0.29) % 1, u = (i * 0.618) % 1, x = (i % 2 ? 1 - u * 0.07 : u * 0.07) * e.W, y = 190 + f * 720; c.globalAlpha = Math.sin(Math.PI * f); c.fillStyle = grad(c, 0, y - 12, 0, y + 6, '#e8fbff', '#53b8f2'); c.beginPath(); c.moveTo(x, y - 13); c.quadraticCurveTo(x + 8, y + 1, x, y + 6); c.quadraticCurveTo(x - 8, y + 1, x, y - 13); c.fill(); } c.globalAlpha = 1; luzBorde(c, e, t * 0.03, 0.06, '#ffe9a6', 0.9); },
  },
  cuarto: {                                // images: pop rosa y turquesa, pelotas y cinta que camina
    fijo(g, e) { filo(g, e, ['#fff3f8', 9]); esq(g, e, () => { g.fillStyle = '#ff6fb1'; g.beginPath(); g.moveTo(0, 0); g.lineTo(150, 0); g.quadraticCurveTo(40, 40, 0, 150); g.fill(); for (let y = 0; y < 5; y++) for (let x = 0; x < 5 - y; x++) disco(g, '#fff3f8', 14 + x * 22, 14 + y * 22, 3); linea(g, '#1fb5bd', 6, 170, 26, 184, 44, 198, 26, 212, 44, 226, 26, 240, 44); linea(g, '#1fb5bd', 6, 26, 170, 44, 184, 26, 198, 44, 212, 26, 226, 44, 240); }); },
    vivo(c, e, t) { c.save(); c.lineCap = 'butt'; c.lineWidth = 6; c.setLineDash([26, 26]); c.lineDashOffset = -t * 26; c.strokeStyle = '#ff6fb1'; c.stroke(e.camino); c.lineDashOffset = 26 - t * 26; c.strokeStyle = '#1fb5bd'; c.stroke(e.camino); c.restore(); const p = mPelota(e); esq(c, e, (k) => { const b = Math.abs(Math.sin(t * 1.5 + k * 0.8)); pega(c, p, 74, 74 + (k > 1 ? b * 12 : -b * 6), Math.sin(t * 0.5 + k) * 0.8, 0.9); c.fillStyle = '#ffe14d'; for (const [x, y, z] of [[140, 60, 11], [60, 142, 9]]) { c.beginPath(); for (let i = 0; i < 10; i++) { const q = i * TAU / 10 + t * 0.4 + k, r = i % 2 ? z * 0.48 : z; c.lineTo(x + Math.cos(q) * r, y + Math.sin(q) * r); } c.fill(); } }); },
  },
  jardinreal: {                            // jardin-palacio: peonias y mariposas que recorren el borde
    fijo(g, e) { filo(g, e, ['rgba(255,255,255,0.8)', 4], ['#e9b96a', 1.8]); const h = mHoja(e), az = semilla(17); for (let u = 0; u < e.P; u += 64) { const [x, y, q] = e.en(u); pega(g, h, x, y, q + (az() < 0.5 ? 1 : -1) * (0.5 + az() * 0.6), 0.55 + az() * 0.3); } },
    vivo(c, e, t) { esq(c, e, (k) => { const z = k > 1 ? 1.18 : 0.72; c.save(); c.scale(z, z); flora(c, e, t, [[mHoja(e), 124, 60, 1.2, 0.4], [mHoja(e), 60, 124, 1.2, 1.2], [mRosa(e, '#ff9dbb'), 46, 44, 1.25], [mRosa(e, '#ffc4d6'), 116, 28, 0.86], [mRosa(e, '#ff7fa6'), 28, 116, 0.86], [mRosa(e, '#fff0f4'), 94, 88, 0.56], [mFlor(e, '#ffffff', 16), 164, 22, 0.8], [mFlor(e, '#ffffff', 16), 22, 164, 0.8]]); c.restore(); }); const w = [mAla(e, '#ffb3d1', '#f0689a'), mAla(e, '#bfe0ff', '#7fa8f0')]; for (let i = 0; i < 9; i++) { const [x, y] = e.en((i / 9 + t * 0.006 * (i % 2 ? 1 : -1)) * e.P), X = x + Math.sin(t * 0.7 + i * 3) * 24 + (x < 60 ? 32 : x > e.W - 60 ? -32 : 0), Y = y + Math.cos(t * 0.9 + i * 2) * 20 + (y < 60 ? 32 : -26), f = 0.25 + 0.75 * Math.abs(Math.sin(t * 5.2 + i * 1.7)), q = Math.sin(t * 0.6 + i) * 0.45; for (const d of [-1, 1]) pega(c, w[i % 2], X, Y, q, 0.66, d * f); c.save(); c.translate(X, Y); c.rotate(q); linea(c, '#5a3048', 2.4, 0, -8, 0, 9); c.restore(); } luzBorde(c, e, t * 0.03, 0.05, '#ffe0b0', 0.8); },
  },
  aguacero: {                              // lluvia: paraguas transparente, gotas que resbalan, ondas y neon mojado
    fijo(g, e) { esq(g, e, (k) => { if (k > 1) return; g.save(); g.beginPath(); g.moveTo(0, 0); const n = 5, R = 200; for (let i = 0; i <= n; i++) { const q = i * Math.PI / 2 / n; if (!i) g.lineTo(R, 0); else { const m = (i - 0.5) * Math.PI / 2 / n; g.quadraticCurveTo(Math.cos(m) * R * 0.86, Math.sin(m) * R * 0.86, Math.cos(q) * R, Math.sin(q) * R); } } g.closePath(); g.fillStyle = 'rgba(190,225,255,0.17)'; g.fill(); g.strokeStyle = 'rgba(225,242,255,0.85)'; g.lineWidth = 2; g.stroke(); for (let i = 0; i <= n; i++) { const q = i * Math.PI / 2 / n; linea(g, 'rgba(235,246,255,0.7)', 1.6, 0, 0, Math.cos(q) * (R + 7), Math.sin(q) * (R + 7)); disco(g, '#eef8ff', Math.cos(q) * (R + 7), Math.sin(q) * (R + 7), 3); } g.restore(); }); },
    vivo(c, e, t) {
      const fl = Math.sin(t * 13) * Math.sin(t * 2.1) > 0.82 ? 0.45 : 1; const neon = (n, pinta) => { const l = e[n] ||= (() => { const k = lienzo(e.W * e.k, e.H * e.k), g = k.getContext('2d'); g.scale(e.k, e.k); pinta(g); return k; })(); c.drawImage(l, 0, 0, e.W, e.H); };
      c.save(); c.globalAlpha = fl; neon('rosa', (g) => { g.shadowColor = '#ff3d8b'; g.shadowBlur = 12 * e.k; filo(g, e, ['#ff5fa2', 2.6]); }); c.restore();
      neon('cian', (g) => { g.translate(e.W / 2, e.H / 2); g.scale(1 - 18 / e.W, 1 - 18 / e.H); g.translate(-e.W / 2, -e.H / 2); g.shadowColor = '#25c8ff'; g.shadowBlur = 10 * e.k; filo(g, e, ['#5fdcff', 1.8]); });
      for (let i = 0; i < 44; i++) { const u = (i * 0.618) % 1, x = (i % 2 ? 1 - u * 0.09 : u * 0.09) * e.W, T = t * (0.05 + (i % 5) * 0.018) + i * 0.31, f = T % 1, y = (f + 0.03 * Math.sin(f * 40 + i)) * e.H, r = 3 + (i % 4) * 1.4; c.strokeStyle = 'rgba(210,235,255,0.20)'; c.lineWidth = r * 0.8; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 60 - 40 * (i % 3)); c.stroke(); disco(c, 'rgba(205,232,255,0.55)', x, y, r); disco(c, 'rgba(255,255,255,0.95)', x - r * 0.3, y - r * 0.35, r * 0.32); }
      for (let i = 0; i < 16; i++) { const f = (t * 0.55 + i * 0.37) % 1, n = Math.floor(t * 0.55 + i * 0.37); c.strokeStyle = `rgba(${i % 2 ? '255,150,200' : '150,225,255'},${(1 - f) * 0.85})`; c.lineWidth = 2; c.beginPath(); c.ellipse(((n * 0.618 + i * 0.271) % 1) * e.W, e.H - 16 - (i % 4) * 13, 6 + 46 * f, 2 + 11 * f, 0, 0, 7); c.stroke(); }
    },
  },
  nocturno: {                              // melena-blanca: movil de luna y estrellas, nubes y flores al pie
    fijo(g, e) { filo(g, e, ['rgba(190,210,255,0.55)', 1.6]); },
    vivo(c, e, t, motor) {
      const n = mNube(e); for (const [x, y, z, v] of [[40, 40, 1.05, 0], [230, 14, 0.7, 2], [e.W - 40, 40, 1.05, 1], [e.W - 230, 14, 0.7, 3]]) { c.globalAlpha = 0.86; pega(c, n, x + Math.sin(t * 0.16 + v) * 22, e.H - y + Math.sin(t * 0.3 + v) * 3, 0, z, x > e.W / 2 ? -1 : 1); } c.globalAlpha = 1;
      const F = ['#ffc2e2', '#ff9fd0', '#e8c6ff'].map((q) => mFlor(e, q, 17)); for (let i = 0; i < 26; i++) { const u = (i * 0.618) % 1, x = (i % 2 ? 1 - u * 0.2 : u * 0.2) * e.W, h = 12 + (1 - u) * 62 * ((i * 0.414) % 1 + 0.3), d = Math.sin(t + i) * 5; linea(c, 'rgba(120,150,190,0.8)', 1.6, x, e.H, x + d, e.H - h); pega(c, F[i % 3], x + d, e.H - h, i, 0.55 + 0.35 * ((i * 0.732) % 1)); }
      const L = molde(e, 'creciente', 100, (g) => { g.save(); g.shadowColor = '#cfe0ff'; g.shadowBlur = 14 * e.k; g.fillStyle = grad(g, 0, -34, 0, 34, '#fffdf2', '#f3e3b4'); g.beginPath(); g.arc(0, 0, 34, -Math.PI / 2 - 0.25, Math.PI / 2 + 0.25); g.arc(-13, 0, 29.5, Math.PI / 2 - 0.12, -Math.PI / 2 + 0.12, true); g.fill(); g.restore(); }), S = molde(e, 'astro', 46, (g) => { g.fillStyle = grad(g, 0, -18, 0, 18, '#ffffff', '#ffe9a8'); g.beginPath(); for (let i = 0; i < 10; i++) { const q = i * TAU / 10 - Math.PI / 2, r = i % 2 ? 8 : 18; g.lineTo(Math.cos(q) * r, Math.sin(q) * r); } g.closePath(); g.fill(); });
      for (const m of [0, 1]) [[0.032, 88, S, 0.9], [0.062, 34, S, 0.6], [0.098, 56, L, 1.1], [0.138, 128, S, 0.7], [0.172, 40, S, 0.95], [0.206, 80, S, 0.5]].forEach(([u, l, sp, z]) => cuelga(c, e, t, (m ? 1 - u : u) * e.W, l, sp, z, 'rgba(210,224,255,0.75)')); chispas(c, e, t, motor, 18, '225,235,255');
    },
  },
  callejon: {                              // mercado-neon: letreros que parpadean, cables y farolillos
    fijo(g, e) { esq(g, e, (k) => { if (k > 1) return; for (let i = 0; i < 4; i++) { g.strokeStyle = '#0c0a1c'; g.lineWidth = 3 + i * 0.6; g.beginPath(); g.moveTo(-10, 60 + i * 26); g.quadraticCurveTo(150 + i * 40, 90 + i * 12, 420 + i * 60, -10); g.stroke(); } }); filo(g, e, ['rgba(12,10,28,0.8)', 7]); g.shadowColor = '#ff2f7d'; g.shadowBlur = 12 * e.k; filo(g, e, ['#ff5f9e', 2.4]); },
    vivo(c, e, t) { const S = [['nota', '#ff4f9a', 0.035, 84, 1.1], ['cuenco', '#ffb03a', 0.085, 30, 0.9], ['cascos', '#3fd8ff', 0.135, 66, 1], ['corazon', '#ff4f9a', 0.965, 84, 1.1], ['estrella', '#ffe14d', 0.915, 30, 0.9], ['cascos', '#b07bff', 0.865, 66, 1]], f = mFarolillo(e, '#e0301f'); for (const u of [0.18, 0.215, 0.785, 0.82]) { cuelga(c, e, t, u * e.W, 10, f, 0.6); halo(c, u * e.W, 38, 60, '#ff6a2a', 0.4); } S.forEach(([n, col, u, l, z], i) => { const on = Math.sin(t * 17 + i * 5) * Math.sin(t * 1.3 + i * 2.7) > 0.86 ? 0.4 : 1; cuelga(c, e, t * 0.6, u * e.W, l, mLetrero(e, n, col), z, '#0c0a1c'); halo(c, u * e.W, l + 46 * z, 110 * z, col, 0.36 * on * (0.85 + 0.4 * e.bajo)); }); luzBorde(c, e, t * 0.06, 0.08, '#5fdcff', 1); luzBorde(c, e, 0.5 + t * 0.06, 0.08, '#ffb03a', 0.9); },
  },
  rosazul: {                               // mi-fondo-*, navia: lazo dorado, rosas azules y filigrana
    fijo(g, e) { filo(g, e, ['rgba(110,66,14,0.7)', 6.4], ['#f3c45e', 3.4], ['#fff3c8', 1]); esq(g, e, () => { g.strokeStyle = '#e2a93c'; g.lineWidth = 3.4; g.lineCap = 'round'; for (const m of [0, 1]) { g.save(); if (m) { g.rotate(Math.PI / 2); g.scale(1, -1); } g.beginPath(); g.moveTo(80, 30); g.bezierCurveTo(140, 74, 196, 66, 200, 40); g.bezierCurveTo(202, 22, 176, 24, 180, 42); g.moveTo(186, 60); g.bezierCurveTo(230, 72, 262, 52, 256, 32); g.bezierCurveTo(250, 20, 236, 28, 242, 40); g.stroke(); disco(g, '#2f8f94', 270, 14, 6); disco(g, '#c9fff6', 268, 12, 2); g.restore(); } }); },
    vivo(c, e, t, motor) { esq(c, e, (k) => { c.save(); c.translate(56, 54); c.rotate(-Math.PI / 4 + Math.sin(t * 0.9 + k) * 0.035); pega(c, mLazo(e), 0, 8, 0, 1.12); c.restore(); flora(c, e, t, [[mHoja(e), 84, 44, 0.8, 0.2], [mHoja(e), 44, 84, 0.8, 1.35], [mRosa(e, '#2f5fae'), 54, 52, 0.86], [mRosa(e, '#5f93d8'), 118, 26, 0.48], [mRosa(e, '#5f93d8'), 26, 118, 0.48]]); }); chispas(c, e, t, motor, 16, '255,236,180'); luzBorde(c, e, t * 0.035, 0.07, '#fff0b0', 1); },
  },
  invernal: {                              // nieve: carambanos arriba, nieve al pie y copos que giran
    fijo(g, e) { const az = semilla(41); filo(g, e, ['rgba(225,242,255,0.6)', 1.6]); for (let x = -4; x < e.W; ) { const w = 15 + 34 * az() ** 1.6, u = Math.abs(2 * x / e.W - 1), h = w * (0.7 + 1.5 * az()) * (0.45 + 0.95 * u ** 1.4) + 5; g.fillStyle = grad(g, 0, 0, 0, h, 'rgba(250,253,255,0.95)', 'rgba(170,212,245,0.75)', 'rgba(215,240,255,0.55)'); g.beginPath(); g.moveTo(x, -2); g.lineTo(x + w, -2); g.quadraticCurveTo(x + w * 0.62, h * 0.5, x + w * 0.5, h); g.quadraticCurveTo(x + w * 0.36, h * 0.5, x, -2); g.fill(); linea(g, 'rgba(255,255,255,0.8)', 1, x + w * 0.4, 3, x + w * 0.48, h * 0.7); x += w * 0.86; }
      for (const [al, k, col] of [[1, 0, 'rgba(176,205,235,0.85)'], [0.72, 2, 'rgba(248,252,255,0.97)']]) { g.fillStyle = col; g.beginPath(); g.moveTo(0, e.H); for (let x = 0; x <= e.W + 12; x += 12) { const u = Math.abs(2 * x / e.W - 1); g.lineTo(x, e.H - (16 + 84 * u ** 2.4) * al - 7 * Math.sin(x / 90 + k) - 4 * Math.sin(x / 37 + k)); } g.lineTo(e.W, e.H); g.fill(); } },
    vivo(c, e, t, motor) { const f = mCopo(e); esq(c, e, (k) => [[58, 74, 1.3, 1], [126, 104, 0.7, -1], [44, 152, 0.62, 1], [186, 82, 0.42, -1]].forEach(([x, y, z, d], i) => { c.globalAlpha = 0.92; pega(c, f, x, y + (k > 1 ? 52 : 0), t * 0.18 * d + i, z); })); c.globalAlpha = 1; chispas(c, e, t, motor, 26, '235,247,255'); luzBorde(c, e, t * 0.025, 0.05, '#dff1ff', 0.7); },
  },
  arrecife: {                              // palacio-submarino: corales, algas que ondean y peces
    fijo(g, e) { const az = semilla(29); filo(g, e, ['rgba(120,240,225,0.5)', 1.8]); g.lineCap = 'round'; const coral = (x, y, q, l, w, col, n) => { const x2 = x + Math.cos(q) * l, y2 = y + Math.sin(q) * l; linea(g, col, w, x, y, x2, y2); if (n) for (const d of [-0.45, 0.42]) coral(x2, y2, q + d + (az() - 0.5) * 0.4, l * (0.74 + 0.14 * az()), w * 0.72, col, n - 1); else disco(g, mez(col, '#ffffff', 0.5), x2, y2, w * 0.75); }; for (const d of [0, 1]) { g.save(); g.translate(d * e.W, e.H + 4); g.scale(d ? -1 : 1, 1); for (const [x, l, w, col] of [[210, 24, 8, '#c94f9e'], [34, 46, 15, '#ff7a5c'], [124, 34, 11, '#e85fa8'], [78, 26, 9, '#ffb15c'], [268, 16, 6, '#ff7a5c']]) coral(x, 0, -Math.PI / 2 + (az() - 0.5) * 0.2, l, w, col, 5); g.fillStyle = grad(g, 0, -30, 0, 0, '#2f6f6a', '#123c40'); g.beginPath(); g.moveTo(0, 0); for (let x = 0; x < 340; x += 20) g.lineTo(x, -26 * (1 - x / 340) - 8 * Math.abs(Math.sin(x / 26))); g.lineTo(340, 0); g.fill(); g.restore(); } },
    vivo(c, e, t) { c.save(); c.globalCompositeOperation = 'lighter'; for (let i = 0; i < 7; i++) { const x = (i + 0.5 + 0.2 * Math.sin(t * 0.2 + i)) / 7 * e.W; c.fillStyle = grad(c, 0, 0, 0, 210, `rgba(150,255,235,${0.13 + 0.06 * Math.sin(t * 0.7 + i * 2)})`, 'rgba(150,255,235,0)'); c.beginPath(); c.moveTo(x - 26, 0); c.lineTo(x + 26, 0); c.lineTo(x + 90, 210); c.lineTo(x + 6, 210); c.fill(); } c.restore();
      esq(c, e, (k) => { if (k < 2) return; c.save(); c.scale(1, -1); [[12, 210], [58, 150], [160, 120], [240, 84], [300, 54]].forEach(([x, h], i) => { c.strokeStyle = i % 2 ? '#3fae8a' : '#23846e'; c.lineWidth = 7; c.beginPath(); for (let u = 0; u <= 1; u += 0.1) c.lineTo(x + Math.sin(t * 1.2 - u * 3.4 + i) * 20 * u, -u * h); c.stroke(); }); c.restore(); });
      const P = ['#ff8a3c', '#ffb84d', '#ff6f6f'].map((q) => mPez(e, q)); for (let i = 0; i < 11; i++) { const d = i % 2 ? 1 : -1, f = (((t * (0.012 + (i % 3) * 0.004) * d + i * 0.37) % 1) + 1) % 1, arriba = i % 4 === 3, x = f * (e.W + 120) - 60, y = (arriba ? 60 : e.H - 60 - (i % 5) * 22) + Math.sin(t * 1.1 + i * 2) * 11; pega(c, P[i % 3], x, y, Math.cos(t * 1.1 + i * 2) * 0.12 * d + Math.sin(t * 9 + i) * 0.04, 0.62 + (i % 4) * 0.15, d); } const b = mBurbuja(e); suben(c, e, t, 18, 800, (x, y, al, i) => { c.globalAlpha = al; pega(c, b, x, y, 0, 0.16 + (i % 4) * 0.08); }); c.globalAlpha = 1; luzBorde(c, e, t * 0.03, 0.06, '#8ffff0', 0.7); },
  },
  velada: {                                // images-1: encaje negro y lazos rojos arriba, candelabros y rosas abajo
    fijo(g, e) {
      filo(g, e, ['rgba(18,6,10,0.85)', 6], ['#c9a45e', 1.8]);
      esq(g, e, (k) => {
        if (k > 1) { for (const [an, col] of [[7, '#1d1012'], [2, '#a8743f']]) { linea(g, col, an, 104, 0, 104, 96); g.beginPath(); g.moveTo(104, 34); g.bezierCurveTo(60, 20, 40, 44, 44, 78); g.moveTo(104, 34); g.bezierCurveTo(148, 20, 168, 44, 164, 78); g.stroke(); g.beginPath(); g.arc(76, 52, 13, 0, 5); g.moveTo(145, 52); g.arc(132, 52, 13, 0, 5); g.stroke(); } for (const [x, y] of [[44, 80], [104, 98], [164, 80]]) { g.fillStyle = grad(g, x - 20, 0, x + 20, 0, '#5a2a24', '#c98a52', '#3a1816'); g.beginPath(); g.ellipse(x, y, 20, 6, 0, 0, 7); g.fill(); } return; }
        for (const d of [0, 1]) { g.save(); if (d) { g.rotate(Math.PI / 2); g.scale(1, -1); } for (let i = 0; i < 13; i++) { const x = 16 + i * 27, r = 27 - i * 1.4; g.fillStyle = 'rgba(16,8,14,0.88)'; g.beginPath(); g.arc(x, 0, r, 0, Math.PI); g.fill(); g.strokeStyle = 'rgba(214,190,196,0.55)'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, 0, r - 4, 0, Math.PI); g.stroke(); for (let j = 1; j < 5; j++) disco(g, 'rgba(226,204,210,0.5)', x + Math.cos(j * Math.PI / 5) * r * 0.55, Math.sin(j * Math.PI / 5) * r * 0.55, 1.7); } g.restore(); }
      });
    },
    vivo(c, e, t) {
      const lazo = molde(e, 'lazorojo', 190, (g) => { for (const d of [-1, 1]) { g.save(); g.scale(d, 1); g.fillStyle = grad(g, 0, -30, 70, 24, '#ff5a5a', '#c2182c', '#6d0a18'); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(18, -46, 84, -44, 76, -4); g.bezierCurveTo(70, 26, 24, 22, 0, 0); g.fill(); g.strokeStyle = 'rgba(70,4,14,0.55)'; g.lineWidth = 1.6; for (const y of [-14, -4, 6]) { g.beginPath(); g.moveTo(8, y * 0.3); g.quadraticCurveTo(34, y - 6, 56, y); g.stroke(); } g.restore(); } g.fillStyle = grad(g, 0, -12, 0, 12, '#ff6a62', '#8e0f20'); g.beginPath(); g.ellipse(0, 0, 11, 13, 0, 0, 7); g.fill(); });
      esq(c, e, (k) => {
        if (k < 2) {   // cintas que cuelgan del lazo y se mecen con el viento del fondo
          for (const [x0, y0, L, f, w] of [[30, 44, 250, 0, 13], [46, 40, 180, 1.7, 10]]) { const p = (u, d) => [x0 + d * w * (1 - 0.25 * u) * (0.55 + 0.45 * Math.cos(u * 7 - t * 1.3 + f)) + Math.sin(u * 4.2 - t * 1.3 + f) * 13 * u * (0.6 + 0.5 * e.viento), y0 + u * L]; c.fillStyle = grad(c, 0, y0, 0, y0 + L, '#8e0f20', '#e23a44', '#9c1226', '#d92c3a'); c.beginPath(); for (let i = 0; i <= 18; i++) c.lineTo(...p(i / 18, -0.5)); const [mx, my] = p(0.94, 0); c.lineTo(mx, my); for (let i = 18; i >= 0; i--) c.lineTo(...p(i / 18, 0.5)); c.fill(); }
          pega(c, lazo, 40, 38, -0.7 + Math.sin(t * 0.9 + k) * 0.03, 0.72); return;
        }
        c.save(); c.scale(1, -1); [[44, 80, 56], [104, 98, 76], [164, 80, 44]].forEach(([x, y, h], i) => { pega(c, mVela(e, h), x, -y - 78); const b = 1 + 0.10 * Math.sin(t * 9 + i * 2 + k) * Math.sin(t * 4.3 + i), Y = -y - h - 18; halo(c, x, Y, 92 * b, '#ff9a3c', 0.46); pega(c, mLlama(e), x, Y, Math.sin(t * 3.4 + i * 2) * 0.09, b); });
        flora(c, e, t, [[mRosa(e, '#a00c1c'), 30, -20, 1.05], [mRosa(e, '#5e0610'), 84, -14, 0.8], [mRosa(e, '#b8101e'), 134, -16, 0.9], [mRosa(e, '#7a0914'), 184, -10, 0.62], [mRosa(e, '#a00c1c'), 220, -6, 0.42]]); c.restore();
      });
      luzBorde(c, e, t * 0.03, 0.06, '#ffc27a', 0.85); luzBorde(c, e, 0.5 + t * 0.03, 0.05, '#ff5a5a', 0.8);
    },
  },
  ocaso: {                                 // prueba-auto: la capa amarilla al viento, bandada y arcos del puerto
    fijo(g, e) { filo(g, e, ['rgba(60,50,86,0.55)', 5], ['#f2dcb8', 1.8]); esq(g, e, (k) => { g.strokeStyle = 'rgba(66,58,96,0.85)'; for (const [r, w] of [[210, 7], [184, 2.4], [160, 2.4]]) { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI / 2); g.stroke(); } for (let i = 1; i < 6; i++) { const q = i * Math.PI / 12; linea(g, 'rgba(66,58,96,0.85)', 2.4, Math.cos(q) * 160, Math.sin(q) * 160, Math.cos(q) * 210, Math.sin(q) * 210); } const l = g.createRadialGradient(0, 0, 10, 0, 0, 150); l.addColorStop(0, 'rgba(255,232,170,0.9)'); l.addColorStop(0.5, 'rgba(255,184,140,0.45)'); l.addColorStop(1, 'rgba(220,150,190,0)'); g.fillStyle = l; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 154, 0, Math.PI / 2); g.fill(); }); },
    vivo(c, e, t) { for (const [y0, al, f, x0] of [[46, 30, 0, 0], [e.H - 42, 26, 2, 1]]) { const L = e.W * 0.42, y = (x, k) => y0 + Math.sin(x / 120 - t * 1.5 + f) * 15 * (0.3 + x / L) + k * al * (1 - 0.72 * x / L) + Math.sin(x / 47 - t * 2.3) * 4 * k; c.save(); if (x0) { c.translate(e.W, 0); c.scale(-1, 1); } c.fillStyle = grad(c, 0, 0, L, 0, '#f7cf3c', '#ffe88a', '#e6a91c', 'rgba(255,226,120,0.25)'); c.beginPath(); for (let x = -10; x <= L; x += 16) c.lineTo(x, y(x, -0.5)); for (let x = L; x >= -10; x -= 16) c.lineTo(x, y(x, 0.5)); c.fill(); c.strokeStyle = 'rgba(255,250,214,0.8)'; c.lineWidth = 1.6; c.beginPath(); for (let x = -10; x <= L; x += 16) c.lineTo(x, y(x, -0.18)); c.stroke(); c.restore(); }
      c.strokeStyle = 'rgba(58,48,80,0.9)'; c.lineCap = 'round'; for (let i = 0; i < 9; i++) { const f = (t * 0.014 + i * 0.021) % 1, x = e.W * (1.05 - 1.1 * f) + (i % 3) * 14, y = 96 + (i % 5) * 17 + Math.sin(t * 0.8 + i) * 7, a1 = Math.sin(t * 6 + i * 1.3) * 6, z = 9 + (i % 3) * 2; c.lineWidth = 2.2; c.beginPath(); c.moveTo(x - z, y - a1); c.quadraticCurveTo(x - z * 0.4, y - 4, x, y); c.quadraticCurveTo(x + z * 0.4, y - 4, x + z, y - a1); c.stroke(); } luzBorde(c, e, t * 0.03, 0.06, '#ffe6a0', 0.85); },
  },
};
const unidades = (e) => (e.u ||= { W: e.W / e.s, H: 1080, s: 1, k: e.s, ac: e.ac, ac2: e.ac2, ...contorno(e.W / e.s, 1080, 14, 24) });
for (const n in TEMAS) MARCOS[n] = {
  fijo: (g, e) => { g.scale(e.s, e.s); g.lineCap = g.lineJoin = 'round'; TEMAS[n].fijo(g, unidades(e)); },
  vivo: (c, e, t, motor) => { const u = unidades(e); u.viento = e.viento; u.bajo = e.bajo; c.save(); c.scale(e.s, e.s); c.lineCap = c.lineJoin = 'round'; TEMAS[n].vivo(c, u, t, motor); c.restore(); },
};
export const VARIANTES_MARCO = Object.keys(MARCOS);

if (!Engine.prototype._gama) {             // el modulo puede cargarse dos veces (rice.js y la vista previa): se envuelve una sola vez
  Engine.prototype._gama = true;
  const nacer0 = Engine.prototype.nacer, petalo0 = Engine.prototype.dibujarPetalo, marco0 = WIDGETS.marco; Engine.prototype._petalo0 = petalo0;
  Engine.prototype.nacer = function (capa, zona, alAzar) {
    const p = nacer0.call(this, capa, zona, alAzar), q = capa.tipo === 'petalos' && PETALOS[p.forma];
    if (q) { if (!capa.colores?.length) p.color = q.tonos[Math.floor(Math.random() * q.tonos.length)]; for (const k in q.nace) p[k] *= q.nace[k]; }
    return p;
  };
  Engine.prototype.dibujarPetalo = function (ctx, p, alto) {
    if (this._efecto && !this._efecto.roto && this.escena?.widgets?.some((w) => w.tipo === 'efecto')) {   // los pinta el efecto en su capa, recortados por la figura
      if (this._detrasT !== this.tiempo) { this._detrasT = this.tiempo; this._detras = []; }
      this._detras.push([p, alto]); return;
    }
    const q = PETALOS[p.forma];
    if (!q) return petalo0.call(this, ctx, p, alto);
    const z = p.z || 1, k = p.vida / p.dura, alfa = Math.min(1, k * 5, (1 - k) * 4) * (p.primerPlano ? 0.7 : 0.72 + 0.28 * Math.min(1, z));
    if (alfa <= 0.01) return;
    const [dx, dy, ang, an] = q.mueve(p, this.tiempo, 0.75 + 0.38 * this.viento), [x, y] = this.aPantallaProf(p.x + dx * z, p.y + dy * z, z);
    const r = Math.max(1, p.tam * alto * (0.68 + 0.45 * z)), R = 12 * 2 ** Math.max(0, Math.min(3, Math.ceil(Math.log2(r / 12))));   // 12, 24, 48 o 96: encoger de golpe un dibujo grande lo dejaria dentado
    const sp = hornear(`${p.forma}|${p.color}|${R}`, R * 2.5, (g) => q.pinta(g, R, p.color));
    ctx.save(); ctx.globalAlpha = alfa * (0.74 + 0.26 * an); ctx.translate(x, y); ctx.rotate(ang + (p.angExtra || 0)); ctx.scale(r / R, r / R * an); ctx.drawImage(sp, -sp.width / 2, -sp.height / 2); ctx.restore();
  };
  registrarWidget('marco', (motor, ctx, w, dt) => {
    const B = MARCOS[w.variante];
    if (!B) return marco0(motor, ctx, w, dt);
    const W = motor.canvasUI.width, H = motor.canvasUI.height, pal = motor._paletaWidget(), ac = pal?.ac || '#ff7e79', ac2 = pal?.ac2 || '#1bd5b0', clave = [W, H, w.variante, ac, ac2].join('|');
    let e = motor._marcoGama;
    if (e?.clave !== clave) {
      const s = H / 1080, m = 14 * s;
      e = motor._marcoGama = { clave, W, H, s, m, pal, ac, ac2, t: -1, lienzo: lienzo(W, H), fijo: B.fijo && lienzo(W, H), ...contorno(W, H, m, 24 * s) };
      B.fijo?.(e.fijo.getContext('2d'), e);
    }
    if (motor.tiempo - e.t >= (motor.modoActivo === 'ahorro' ? 1 / 5 : 1 / 20) || motor.tiempo < e.t) {
      const c = e.lienzo.getContext('2d'); e.t = motor.tiempo; e.bajo = motor.espectro?.bajo || 0; e.viento = motor.viento || 0;
      c.clearRect(0, 0, W, H); if (e.fijo) c.drawImage(e.fijo, 0, 0);
      B.vivo(c, e, motor.tiempo, motor);
    }
    ctx.drawImage(e.lienzo, 0, 0);
    return null;
  });
}

// ---------- 20. UN EFECTO POR LAMINA: widget de pantalla completa `efecto` (el cargador de escenas descarta tipos de capa que no conoce; los widgets no). ----------
// `detras` pasa por detras de la figura (recortado con alpha.png, solo lectura); `frente`, por delante. `foco`: punto de la lamina (0..1) del que nace. Unidades de 1080p.
const LUZ = (c, fn) => { c.save(); c.globalCompositeOperation = 'lighter'; fn(); c.restore(); };
const suave = (f) => f * f * (3 - 2 * f), tope = (f) => Math.max(0, Math.min(1, f)), uno = (x) => ((x % 1) + 1) % 1;
const anillo = (c, x, y, rx, ry, col, al, an) => { if (rx <= 0 || ry <= 0) return; c.strokeStyle = a(col, tope(al)); c.lineWidth = an; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.stroke(); };
const mote = (e, col) => molde(e, `mote${col}`, 40, (g) => { const l = g.createRadialGradient(0, 0, 0, 0, 0, 19); l.addColorStop(0, '#ffffff'); l.addColorStop(0.18, a(col, 0.95)); l.addColorStop(0.45, a(col, 0.28)); l.addColorStop(1, a(col, 0)); disco(g, l, 0, 0, 19); });
const con = (c, al, fn) => { c.save(); c.globalAlpha *= tope(al); fn(); c.restore(); };

/** Haz de luz sin cantos: campana a lo ancho y desvanecido a lo largo, horneado una vez por color y abertura. */
const hazS = (c, x, y, q, largo, w0, w1, col, al) => {
  const k = Math.round(Math.min(1, w0 / w1) * 20) / 20, s = hornear(`hazS${col}${k}`, 256, (g) => {
    const d = g.createImageData(256, 256), [r, v, b] = rgb(col);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const f = i / 255, m = k + (1 - k) * f, n = (j - 127.5) / 127.5 / m, o = (j * 256 + i) * 4; d.data[o] = r; d.data[o + 1] = v; d.data[o + 2] = b; d.data[o + 3] = 255 * Math.exp(-n * n * 4.5) * (1 - f) ** 1.3 * tope(f * 14) * tope((1 - Math.abs(j - 127.5) / 127.5) * 6); }
    g.putImageData(d, 0, 0);
  });
  c.save(); c.globalAlpha *= tope(al); c.translate(x, y); c.rotate(q); c.drawImage(s, 0, -w1 * 1.6, largo, w1 * 3.2); c.restore();
};
/** Petalos del conjunto. Sin contorno, nervios ni brillo de plastico: volumen por degradado y borde fundido. */
const suelto = (g, r, col, curva, muesca) => {                     // petalo visto de lado: `curva` lo comba, `muesca` es la del cerezo
  g.filter = `blur(${r * 0.05}px)`; const l = g.createLinearGradient(-r, 0, r, 0); l.addColorStop(0, mez(col, '#ffffff', 0.55)); l.addColorStop(0.45, mez(col, col, 0)); l.addColorStop(1, mez(col, '#ffffff', 0.25));
  const f = new Path2D(`M${-r} ${r * curva}C${-r * 0.5} ${-r * 0.75} ${r * 0.55} ${-r * 0.72} ${r} ${-r * 0.16}${muesca ? `L${r * 0.8} 0L${r} ${r * 0.16}` : `Q${r * 1.12} 0 ${r} ${r * 0.16}`}C${r * 0.5} ${r * 0.62} ${-r * 0.4} ${r * (0.62 - curva)} ${-r} ${r * curva}Z`);
  g.fillStyle = l; g.fill(f); g.globalCompositeOperation = 'source-atop'; g.filter = `blur(${r * 0.16}px)`; g.fillStyle = mez(col, '#201030', 0.35); g.globalAlpha = 0.30; g.beginPath(); g.ellipse(0, r * 0.62, r * 1.1, r * 0.42, 0, 0, 7); g.fill();
};
const plumon = (g, r, col) => {                                   // pluma de verdad: barbas finas a los dos lados de un raquis curvo
  g.lineCap = 'round'; const en = (f) => [(-1.15 + 2.3 * f) * r, Math.sin(f * 2.6) * r * 0.34 - r * 0.2];
  for (const lado of [-1, 1]) for (let i = 0; i < 90; i++) { const f = i / 89, [x, y] = en(0.14 + 0.84 * f), L = r * (lado > 0 ? 0.5 : 0.36) * Math.sin(Math.PI * (0.12 + 0.86 * f)) ** 0.7 * (1 - 0.16 * (Math.sin(i * 12.9) > 0.86)); g.strokeStyle = mez(col, '#ffffff', 0.1 + 0.4 * f + 0.1 * Math.sin(i * 7.3)); g.globalAlpha = 0.55; g.lineWidth = r * 0.055; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + L * 0.35, y + lado * L * 0.55, x + L * 0.95, y + lado * L * 0.8); g.stroke(); }
  g.globalAlpha = 0.7; g.strokeStyle = mez(col, '#ffffff', 0.6); g.lineWidth = r * 0.035; g.beginPath(); for (let i = 0; i <= 12; i++) g.lineTo(...en(i / 12)); g.stroke();
};
const sinRayas = (g, r, col, forma) => { g.stroke = () => {}; g.filter = `blur(${r * 0.045}px)`; PETALOS[forma].pinta(g, r, col); };
const SUAVES = {                                                   // forma: [tamaño, luz (suma) o materia, dibujo(g, r, color, variante)]
  loto: [0.62, true, (g, r, col, v) => { disco(g, (() => { const l = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.45); l.addColorStop(0, a('#4aa8ff', 0.5)); l.addColorStop(1, a('#4aa8ff', 0)); return l; })(), 0, 0, r * 1.45); suelto(g, r, col === '#ffffff' ? '#c4e6ff' : col, 0.12 + v * 0.14); }],
  flor: [0.72, false, (g, r, col, v) => suelto(g, r, col, v * 0.13, true)],
  rosa: [0.85, false, (g, r, col, v) => suelto(g, r, col, 0.05 + v * 0.1)],
  arce: [0.8, false, (g, r, col) => sinRayas(g, r, col, 'arce')], ginkgo: [0.8, false, (g, r, col) => sinRayas(g, r, col, 'ginkgo')],
  pluma: [1.6, false, plumon], diente: [0.8, true, (g, r, col) => { g.filter = `blur(${r * 0.02}px)`; PETALOS.diente.pinta(g, r, col); }],
};
const petalosDetras = (motor, c, e) => {
  if (motor._detrasT !== motor.tiempo) return; const s = motor.canvasUI.height / 1080;
  for (const [p, alto] of motor._detras) {
    const S = SUAVES[p.forma], z = p.z || 1, k = p.vida / p.dura, al = Math.min(1, k * 5, (1 - k) * 4) * (0.7 + 0.25 * Math.min(1, z)); if (al <= 0.01) continue;
    const mueve = PETALOS[p.forma]?.mueve, [dx, dy, ang, an] = mueve ? mueve(p, motor.tiempo, 0.75 + 0.38 * motor.viento) : [Math.sin(motor.tiempo * 1.15 + p.fase) * (p.amp || 0.008), 0, p.fase + motor.tiempo * (p.giro || 1) * 0.6, cara(p, 0.4)];
    const [X, Y] = motor.aPantallaProf(p.x + dx * z, p.y + dy * z, z), x = X / s, y = Y / s, r0 = p.tam * alto / s * (0.68 + 0.45 * z);
    if (!S) { c.save(); c.scale(1 / s, 1 / s); motor._petalo0.call(motor, c, p, alto); c.restore(); continue; }
    const r = Math.max(2, r0 * S[0]), v = Math.floor(uno(p.fase * 0.7) * 3), sp = hornear(`suave${p.forma}${p.color}${v}`, 150, (g) => S[2](g, 44, p.color, v));
    c.save(); c.globalAlpha = al * (0.7 + 0.3 * an); if (S[1]) c.globalCompositeOperation = 'lighter'; c.translate(x, y); c.rotate(ang + (p.angExtra || 0)); c.scale(r / 44, r / 44 * an); c.drawImage(sp, -75, -75); c.restore();
  }
};
const soplo = (e, col) => molde(e, `soplo${col}`, 110, (g) => suelto(g, 34, col, 0.16, true));   // petalo que arrastra el viento del propio efecto

const palEf = (motor) => {
  const pal = motor._paletaWidget?.() || {};
  return [pal.ac || '#b494ff', pal.ac2 || pal.ac || '#6fd4ff'];
};
const esFondoClaro = (motor) => {
  if (motor._fondoClaro != null) return motor._fondoClaro;
  const f = motor.canvasGL; if (!f || !f.width) return false;
  try { motor._fondoClaro = brilloDetras(f, 32, 18) > 0.34; } catch { motor._fondoClaro = false; }
  return motor._fondoClaro;
};
const centroEf = (motor, e, ySesgo = 0) => {
  const r = recorte(motor);
  const cx = r.cx ?? 0.5, cy = tope((r.cy ?? 0.46) + ySesgo), rad = r.rad ?? 0.28;
  const [X, Y] = e.p(cx, cy);
  return [X, Y, Math.max(200, rad * e.H)];
};

const EFECTOS = {
  // ===== 10 EFECTOS UNIVERSALES (funcionan en cualquier fondo, centrados tras la figura y adaptados a su paleta) =====
  halo_divino: { foco: [0.5, 0.42], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), [X, Y, R] = centroEf(motor, e, -0.08), pulso = 1 + 0.08 * Math.sin(t * 1.1) + e.bajo * 0.25;
    if (esFondoClaro(motor)) {
      const r1 = R * 0.92 * pulso, r2 = R * 1.12 * pulso;
      anillo(c, X, Y, r1, r1, '#101428', 0.34, 16);
      anillo(c, X, Y, r2, r2, '#101428', 0.24, 6);
    }
    LUZ(c, () => {
      halo(c, X, Y, R * 1.75 * pulso, ac1, 0.34);
      halo(c, X, Y, R * 0.95 * pulso, '#ffffff', 0.22);
      for (let i = 0; i < 16; i++) {
        const q = i * TAU / 16 + t * 0.045, b = 0.22 + 0.14 * Math.sin(t * 1.3 + i * 1.7);
        hazS(c, X + Math.cos(q) * R * 0.35, Y + Math.sin(q) * R * 0.35, q, R * 2.4, 10, 74, i % 2 ? ac1 : ac2, b + e.bajo * 0.15);
      }
      // Anillo eclipse y corona astral rotatoria
      const r1 = R * 0.92 * pulso, r2 = R * 1.12 * pulso;
      anillo(c, X, Y, r1, r1, '#ffffff', 0.68, 4.5);
      anillo(c, X, Y, r1, r1, ac1, 0.55, 14);
      anillo(c, X, Y, r2, r2, ac2, 0.45, 2.2);
      c.save(); c.translate(X, Y); c.rotate(t * 0.12);
      c.setLineDash([18, 26]); anillo(c, 0, 0, r2 * 1.07, r2 * 1.07, ac1, 0.55, 2.4); c.setLineDash([]);
      for (let i = 0; i < 8; i++) {
        const q = i * TAU / 8, rx = Math.cos(q) * r2, ry = Math.sin(q) * r2;
        motor.estrella(c, rx, ry, (18 + 8 * Math.sin(t * 2 + i)) * (i % 2 ? 0.7 : 1.15), q, 0.9, '255,250,235');
      }
      c.restore();
      const m = mote(e, ac2);
      for (let i = 0; i < 36; i++) {
        const f = uno(t * (0.045 + (i % 4) * 0.01) + i * 0.618), q = i * 2.399 + t * 0.15, rr = R * (0.55 + 1.45 * f);
        con(c, Math.sin(Math.PI * f) * 0.85, () => pega(c, m, X + Math.cos(q) * rr, Y + Math.sin(q) * rr, 0, 0.22 + 0.35 * uno(i * 0.414)));
      }
    });
  } },
  circulo_arcano: { foco: [0.5, 0.48], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), [X, Y, R] = centroEf(motor, e, -0.02), sc = Math.max(0.72, Math.min(1.35, R / 310));
    const R_TXT = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
    const base = (g, col) => { g.shadowColor = col; g.shadowBlur = 14 * e.k; g.strokeStyle = mez(col, '#ffffff', 0.42); g.fillStyle = mez(col, '#ffffff', 0.78); };
    const A = molde(e, `arcA${ac1}`, 880, (g) => {
      base(g, ac1);
      for (const [r, w] of [[420, 6], [404, 2], [338, 3.6], [326, 1.5]]) { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
      g.font = '700 46px "Segoe UI Historic","Segoe UI Symbol",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      [...R_TXT].forEach((ch, i) => { g.save(); g.rotate(i * TAU / 24); g.fillText(ch, 0, -372); g.restore(); });
    });
    const B = molde(e, `arcB${ac2}`, 720, (g) => {
      base(g, ac2); g.lineWidth = 4;
      for (const o of [0, Math.PI / 3]) { g.beginPath(); for (let i = 0; i < 4; i++) g.lineTo(Math.cos(o + i * TAU / 3) * 320, Math.sin(o + i * TAU / 3) * 320); g.stroke(); }
      for (let i = 0; i < 6; i++) { const q = i * TAU / 6; g.beginPath(); g.arc(Math.cos(q) * 320, Math.sin(q) * 320, 20, 0, TAU); g.stroke(); }
      for (const r of [190, 178, 96]) { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); }
    });
    const pul = 0.88 + 0.12 * Math.sin(t * 1.4) + e.bajo * 0.18;
    if (esFondoClaro(motor)) {
      halo(c, X, Y, 470 * sc, '#0c1022', 0.34);
      con(c, 0.65 * pul, () => { pega(c, A, X, Y, t * 0.11, sc); pega(c, B, X, Y, -t * 0.17, sc); });
    }
    LUZ(c, () => {
      halo(c, X, Y, 540 * sc, ac1, 0.28 * pul);
      con(c, pul, () => { pega(c, A, X, Y, t * 0.11, sc); pega(c, B, X, Y, -t * 0.17, sc); });
      const m = mote(e, ac1);
      for (let i = 0; i < 28; i++) {
        const f = uno(t * (0.055 + (i % 4) * 0.012) + i * 0.618);
        con(c, Math.sin(Math.PI * f) * 0.9, () => pega(c, m, X + (uno(i * 0.414) - 0.5) * 980 * sc, Y + 420 * sc - f * 820 * sc, 0, 0.28 + 0.36 * uno(i * 0.732)));
      }
    });
  } },
  alas_etereas: { foco: [0.5, 0.45], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), [X, Y, R] = centroEf(motor, e, -0.02), resp = Math.sin(t * 1.15) * 0.09 + e.bajo * 0.08;
    const pluma = (col) => molde(e, `alaP${col}`, 240, (g) => {
      const l = grad(g, -100, 0, 110, 0, a(col, 0.08), a(col, 0.75), '#ffffff');
      g.fillStyle = l; g.beginPath(); g.moveTo(-105, 0); g.quadraticCurveTo(-20, -34, 108, -4); g.quadraticCurveTo(116, 0, 108, 4); g.quadraticCurveTo(-20, 34, -105, 0); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2; g.beginPath(); g.moveTo(-90, 0); g.lineTo(100, 0); g.stroke();
    });
    const p1 = pluma(ac1), p2 = pluma(ac2), m = mote(e, ac1);
    LUZ(c, () => {
      halo(c, X, Y, R * 1.7, ac1, 0.28 + 0.08 * Math.sin(t * 1.2));
      for (const lado of [-1, 1]) {
        for (let capa = 0; capa < 2; capa++) {
          const n = capa === 0 ? 9 : 7;
          for (let i = 0; i < n; i++) {
            const u = i / (n - 1);
            const angBase = -0.95 + u * 1.48 + resp * (1 - u * 0.45) + capa * 0.08;
            const len = (capa === 0 ? 1.05 : 0.72) * (1.28 - 0.55 * u) * (R / 250);
            const ox = X + lado * (58 + capa * 18 + u * 30), oy = Y - 20 + u * 88;
            const br = 0.55 + 0.35 * Math.sin(t * 1.8 - u * 3.5 + capa);
            c.save(); c.translate(ox, oy); c.scale(lado, 1); c.rotate(angBase);
            con(c, br * (capa === 0 ? 0.82 : 0.65), () => pega(c, (i + capa) % 2 ? p1 : p2, 130 * len, 0, 0, len * 1.35, 0.68));
            c.restore();
          }
        }
      }
      for (let i = 0; i < 34; i++) {
        const f = uno(t * (0.05 + (i % 5) * 0.01) + i * 0.618), lado = i % 2 ? 1 : -1;
        const x = X + lado * (120 + uno(i * 0.414) * 520) + Math.sin(t + i) * 32, y = Y + 260 - f * 680;
        con(c, Math.sin(Math.PI * f) * 0.85, () => pega(c, m, x, y, 0, 0.22 + 0.32 * uno(i * 0.732)));
      }
    });
  } },
  aurora_liquida: { foco: [0.5, 0.38], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), ac3 = mez(ac1, '#ffffff', 0.45);
    LUZ(c, () => {
      const bandas = [
        [0.20, ac1, 0.46, 0.65, 220],
        [0.36, ac2, 0.42, -0.52, 260],
        [0.52, ac3, 0.28, 0.42, 190],
      ];
      for (const [yf, col, al, vel, alt] of bandas) {
        c.save();
        c.filter = `blur(${16 * e.k}px)`;
        const pts = [];
        for (let i = 0; i <= 28; i++) {
          const u = i / 28, x = -120 + u * (e.W + 240);
          const y = e.H * yf + Math.sin(u * 4.2 + t * vel) * 95 + Math.cos(u * 7.0 - t * vel * 0.65) * 46;
          pts.push([x, y]);
        }
        const gr = c.createLinearGradient(0, e.H * yf - alt, 0, e.H * yf + alt * 1.1);
        gr.addColorStop(0, a(col, 0));
        gr.addColorStop(0.32, a(col, al * (1 + e.bajo * 0.35)));
        gr.addColorStop(0.68, a(col, al * 0.36));
        gr.addColorStop(1, a(col, 0));
        c.fillStyle = gr;
        c.beginPath();
        pts.forEach(([x, y], idx) => (idx ? c.lineTo(x, y - alt * 0.55) : c.moveTo(x, y - alt * 0.55)));
        for (let i = pts.length - 1; i >= 0; i--) c.lineTo(pts[i][0], pts[i][1] + alt * 0.72);
        c.closePath();
        c.fill();
        // Filo superior luminoso de la cortina
        c.filter = `blur(${4 * e.k}px)`;
        c.strokeStyle = a(mez(col, '#ffffff', 0.55), al * 0.9);
        c.lineWidth = 4;
        c.beginPath();
        pts.forEach(([x, y], idx) => (idx ? c.lineTo(x, y - alt * 0.12) : c.moveTo(x, y - alt * 0.12)));
        c.stroke();
        c.restore();
      }
      const m = mote(e, ac2);
      for (let i = 0; i < 48; i++) {
        const b = 0.25 + 0.75 * Math.max(0, Math.sin(t * (1.2 + (i % 4) * 0.3) + i * 2.1)) ** 3;
        con(c, b * 0.9, () => pega(c, m, uno(i * 0.618 + t * 0.004) * e.W, uno(i * 0.414) * e.H * 0.82, 0, 0.22 + 0.34 * uno(i * 0.732)));
      }
    });
  } },
  lluvia_estelar: { foco: [0.5, 0.45], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), m1 = mote(e, ac1), m2 = mote(e, ac2);
    LUZ(c, () => {
      for (let i = 0; i < 88; i++) {
        const x = uno(i * 0.618) * e.W, y = uno(i * 0.414) * e.H;
        const b = 0.25 + 0.75 * Math.max(0, Math.sin(t * (1.4 + (i % 5) * 0.35) + i * 2.7)) ** 3;
        con(c, b * 0.92, () => pega(c, i % 2 ? m1 : m2, x, y, 0, 0.20 + 0.38 * uno(i * 0.732)));
        if (i % 9 === 0 && b > 0.55) motor.estrella(c, x, y, 22 * b, t * 0.4 + i, b * 0.85, '255,252,245');
      }
      const ang = 0.52;
      for (let i = 0; i < 14; i++) {
        const vel = 0.22 + (i % 4) * 0.06, T = t * vel + i * 0.29, f = uno(T), n = Math.floor(T);
        const sx = (uno(i * 0.732 + n * 0.29) * 1.25 - 0.12) * e.W, sy = (uno(i * 0.414 + n * 0.53) * 0.72 - 0.18) * e.H;
        const dist = f * 1180, x = sx + Math.cos(ang) * dist, y = sy + Math.sin(ang) * dist;
        const al = tope(f * 6) * tope((1 - f) * 3.5);
        if (al <= 0.02) continue;
        const col = i % 2 ? ac1 : ac2, largo = 320 + 220 * uno(i * 0.51);
        hazS(c, x, y, ang + Math.PI, largo, 9, 34, col, al * 0.95);
        hazS(c, x, y, ang + Math.PI, largo * 0.65, 4, 12, '#ffffff', al);
        halo(c, x, y, 56, col, al * 0.9);
        motor.estrella(c, x, y, 38 * al, t * 1.6 + i, al, '255,252,245');
      }
    });
  } },
  petalo_viento: { foco: [0.5, 0.48], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor);
    const cols = [mez(ac1, '#ffffff', 0.3), ac1, mez(ac2, '#ffb6d9', 0.5)];
    const S = cols.map((q) => soplo(e, q)), m = mote(e, ac2);
    LUZ(c, () => {
      for (let i = 0; i < 5; i++) {
        const y0 = e.H * (0.14 + i * 0.18), fase = t * (0.42 + i * 0.07) + i * 1.8;
        c.strokeStyle = a(i % 2 ? ac1 : ac2, 0.32); c.lineWidth = 6; c.beginPath();
        for (let k = 0; k <= 44; k++) { const u = k / 44, x = -60 + u * (e.W + 120), y = y0 + Math.sin(u * 5.6 + fase) * 86; if (!k) c.moveTo(x, y); else c.lineTo(x, y); }
        c.stroke();
      }
    });
    for (let i = 0; i < 6; i++) {
      const T = t * 0.11 + i * 0.21, f = uno(T) * 1.85 - 0.1, n = Math.floor(T), y0 = 120 + uno(n * 0.414 + i * 0.618) * 740, r = 74 + 58 * uno(n * 0.3 + i * 0.7), u0 = 0.24 + 0.42 * uno(n * 0.55 + i * 0.2);
      for (let j = 0; j < 36; j++) {
        const h = uno(j * 0.618), u = f - 0.45 * h; if (u < -0.02 || u > 1.05) continue;
        const k = suave(tope((u - u0) / 0.18)) * TAU, d = (uno(j * 0.414) - 0.5) * (62 + 190 * h);
        const x = -140 + u * (e.W + 280) + Math.sin(k) * (r + d), y = y0 + Math.sin(u * 5 + i + n) * 76 - (1 - Math.cos(k)) * (r + d * 0.5) + d;
        con(c, 0.96 * (1 - h * 0.45), () => {
          if (j % 5 === 0) pega(c, m, x, y, 0, 0.32 + 0.36 * uno(j * 0.3));
          else pega(c, S[j % 3], x, y, t * (1.1 + j % 3) + j, 0.34 + 0.44 * uno(j * 0.732), 0.38 + 0.62 * Math.abs(Math.cos(t * 2.2 + j * 2)));
        });
      }
    }
  } },
  ondas_sonoras: { foco: [0.5, 0.48], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), [X, Y, R] = centroEf(motor, e, -0.02);
    const aud = motor.audio;
    LUZ(c, () => {
      halo(c, X, Y, R * (1.45 + e.bajo * 0.6), ac1, 0.24 + e.bajo * 0.25);
      // Anillos líquidos expandiéndose desde la figura
      for (let i = 0; i < 4; i++) {
        const f = uno(t * 0.22 + i / 4), rad = R * (0.45 + 1.85 * f), al = Math.sin(Math.PI * f) * (0.52 + e.bajo * 0.35);
        anillo(c, X, Y, rad, rad, i % 2 ? ac1 : ac2, al, 5 * (1 - f) + 1.2);
      }
      // Corona armónica de 32 bandas radiales
      const baseR = R * 0.88;
      for (let i = 0; i < 32; i++) {
        const q = (i / 32) * TAU - Math.PI / 2 + t * 0.08;
        const vAud = aud && aud.length ? (aud[i % aud.length] || 0) : 0;
        const v = Math.max(vAud, 0.16 + 0.14 * Math.sin(t * 2.6 + i * 0.55));
        const l = 28 + v * R * 0.72;
        const x0 = X + Math.cos(q) * baseR, y0 = Y + Math.sin(q) * baseR;
        const x1 = X + Math.cos(q) * (baseR + l), y1 = Y + Math.sin(q) * (baseR + l);
        const gr = c.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, a(ac1, 0.25)); gr.addColorStop(0.7, a(i % 2 ? ac1 : ac2, 0.88)); gr.addColorStop(1, '#ffffff');
        c.strokeStyle = gr; c.lineWidth = 5.5; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      }
    });
  } },
  brasas_fenix: { foco: [0.5, 0.55], detras(c, e, t, motor) {
    const [X, Y, R] = centroEf(motor, e, 0.08), b = 0.5 + 0.5 * Math.sin(t * 1.4) + e.bajo * 0.3;
    const m1 = mote(e, '#ff6828'), m2 = mote(e, '#ffd068');
    LUZ(c, () => {
      halo(c, X, e.H * 0.92, R * 2.3, '#ff4818', 0.26 + 0.12 * b);
      halo(c, X, Y, R * 1.45, '#ff8e38', 0.20 + 0.10 * b);
      for (let i = 0; i < 68; i++) {
        const vel = 0.055 + (i % 5) * 0.018, f = uno(t * vel + i * 0.618);
        const x0 = uno(i * 0.414) * e.W, x = x0 + Math.sin(f * 8 + t * 1.2 + i) * (42 + 60 * f);
        const y = e.H + 40 - f * (e.H + 140), al = Math.sin(Math.PI * f) * (0.65 + 0.35 * Math.sin(t * 4 + i));
        const sc = (0.16 + 0.42 * uno(i * 0.732)) * (1 - 0.35 * f);
        con(c, al, () => pega(c, i % 3 ? m1 : m2, x, y, 0, sc));
        if (i % 4 === 0 && al > 0.2) {
          c.strokeStyle = a('#ffaa55', al * 0.45); c.lineWidth = 2;
          c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.cos(f * 8 + i) * 18, y + 32); c.stroke();
        }
      }
    });
  } },
  niebla_cristal: { foco: [0.5, 0.68], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), m1 = mote(e, ac2), m2 = mote(e, '#ffe484');
    // Capas de niebla lunar baja
    for (const [yf, al, vel, col] of [[0.68, 0.34, 48, ac1], [0.82, 0.42, -72, ac2], [0.95, 0.46, 95, mez(ac1, '#ffffff', 0.45)]]) {
      for (let k = 0; k < 5; k++) {
        const x = uno(k / 5 + t * vel / (e.W + 900) * 0.5) * (e.W + 900) - 450, y = e.H * yf + Math.sin(t * 0.4 + k * 2) * 28;
        c.save(); c.translate(x, y); c.scale(1, 0.28);
        const l = c.createRadialGradient(0, 0, 0, 0, 0, 520);
        l.addColorStop(0, a(col, al)); l.addColorStop(0.55, a(col, al * 0.48)); l.addColorStop(1, a(col, 0));
        c.fillStyle = l; c.fillRect(-520, -520, 1040, 1040); c.restore();
      }
    }
    // Luciérnagas luminosas con halo bokeh dorado/celeste
    LUZ(c, () => {
      for (let i = 0; i < 54; i++) {
        const x = uno(i * 0.618 + Math.sin(t * 0.08 + i) * 0.04) * e.W;
        const y = e.H * (0.14 + 0.80 * uno(i * 0.414)) + Math.sin(t * (0.6 + (i % 4) * 0.2) + i * 2) * 44;
        const b = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * (1.3 + (i % 5) * 0.35) + i * 3.1)) ** 2;
        const col = i % 2 ? '#ffe07a' : ac2;
        halo(c, x, y, 56 + 38 * uno(i * 0.3), col, 0.45 * b);
        con(c, b, () => pega(c, i % 2 ? m2 : m1, x, y, 0, 0.34 + 0.48 * uno(i * 0.732)));
      }
    });
  } },
  portal_prisma: { foco: [0.5, 0.48], detras(c, e, t, motor) {
    const [ac1, ac2] = palEf(motor), [X, Y, R] = centroEf(motor, e, -0.02);
    const gema = (col) => molde(e, `pris${col}`, 96, (g) => {
      const l = grad(g, -26, -38, 26, 38, '#ffffff', col, mez(col, '#101028', 0.35));
      g.fillStyle = l; g.beginPath(); g.moveTo(0, -40); g.lineTo(25, 0); g.lineTo(0, 40); g.lineTo(-25, 0); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.88)'; g.lineWidth = 2.2; g.stroke();
    });
    const g1 = gema(ac1), g2 = gema(ac2);
    if (esFondoClaro(motor)) {
      halo(c, X, Y, R * 1.55, '#0c1024', 0.32);
      for (let i = 0; i < 4; i++) {
        const rx = R * (0.78 + i * 0.36), ry = rx * (0.56 + 0.14 * Math.sin(t * 0.6 + i));
        c.save(); c.translate(X, Y); c.rotate(t * (i % 2 ? 0.14 : -0.18) + i * 0.65);
        anillo(c, 0, 0, rx, ry, '#0e1428', 0.34 - i * 0.05, 8 - i);
        c.restore();
      }
    }
    LUZ(c, () => {
      halo(c, X, Y, R * 1.85, ac1, 0.38 + e.bajo * 0.25);
      for (let i = 0; i < 4; i++) {
        const rx = R * (0.78 + i * 0.36), ry = rx * (0.56 + 0.14 * Math.sin(t * 0.6 + i));
        c.save(); c.translate(X, Y); c.rotate(t * (i % 2 ? 0.14 : -0.18) + i * 0.65);
        anillo(c, 0, 0, rx, ry, i % 2 ? ac1 : ac2, 0.78 - i * 0.10, 5.5 - i * 0.7);
        anillo(c, 0, 0, rx, ry, '#ffffff', 0.42 - i * 0.05, 1.8);
        c.restore();
      }
      for (let i = 0; i < 28; i++) {
        const q = t * (0.28 + (i % 3) * 0.08) + i * TAU / 28, z = Math.sin(q);
        const rx = R * (0.95 + 0.75 * uno(i * 0.618)), ry = rx * 0.46;
        const x = X + Math.cos(q) * rx, y = Y + Math.sin(q) * ry + Math.cos(t + i) * 28;
        const sc = (0.55 + 0.62 * uno(i * 0.414)) * (0.8 + 0.3 * z);
        con(c, 0.72 + 0.28 * (0.5 + 0.5 * z), () => pega(c, i % 2 ? g1 : g2, x, y, t * 0.9 + i, sc));
        if (i % 3 === 0) motor.estrella(c, x, y, 30 * sc, t + i, 0.85, '255,255,255');
      }
    });
  } },

  // ===== 22 EFECTOS TEMÁTICOS POR LÁMINA =====
  ojo: { foco: [0.37, 0.40], detras(c, e, t, motor) {           // el ojo gigante late: la sangre corre encendida por sus propios tentaculos y los ojos pequeños parpadean de luz
    const [X, Y] = e.foco, p = uno(t * 0.38), L = Math.max(0, 1 - Math.abs(p - 0.07) / 0.07) + 0.7 * Math.max(0, 1 - Math.abs(p - 0.24) / 0.08) + e.bajo * 0.6;
    halo(c, X, Y, 300 + 80 * L, '#ff1a2a', 0.16 + 0.34 * tope(L));
    enciende(motor, c, e, 'rojo', ROJO, (g) => { g.fillStyle = a('#ff3038', 0.10 + 0.30 * tope(L)); g.fillRect(0, 0, 1920, 1080); ondas(g, 710, 432, 0.72, 1500, t * 0.38 / 3, 3, '#ff5a50', 1, 330); });
    LUZ(c, () => [[0.250, 0.276], [0.474, 0.230], [0.252, 0.385], [0.272, 0.496], [0.469, 0.454]].forEach(([x, y], i) => { const b = Math.max(0, Math.sin(t * 1.5 - i * 1.25)) ** 6; if (b > 0.02) { const q = e.p(x, y); halo(c, ...q, 74, '#ff4a4a', 0.9 * b); motor.estrella(c, ...q, 34 * b, 0.3, b, '255,220,210'); } }));
  } },
  carmesi: { foco: [0.49, 0.44], detras(c, e, t, motor) {       // sus alas pintadas se encienden desde la raiz hasta la punta, en latidos, y sueltan brasas
    const b = 0.5 + 0.5 * Math.sin(t * 0.9), raiz = [[620, 600], [1110, 600]];
    LUZ(c, () => { halo(c, ...e.p(0.20, 0.30), 420, '#ff1828', 0.16 + 0.14 * b); halo(c, ...e.p(0.59, 0.33), 300, '#ff1828', 0.14 + 0.12 * b); });
    enciende(motor, c, e, 'rojo', ROJO, (g) => { g.fillStyle = a('#ff2a30', 0.14 + 0.16 * b + e.bajo * 0.3); g.fillRect(0, 0, 1920, 1080); for (const [x, y] of raiz) ondas(g, x, y, 1, 820, t * 0.16, 2, '#ff8068', 1, 260); });
    LUZ(c, () => { const m = mote(e, '#ff4a4a'); for (let i = 0; i < 44; i++) { const f = uno(t * (0.05 + (i % 5) * 0.012) + i * 0.618), [x, y] = i % 3 ? e.p(0.10 + 0.24 * uno(i * 0.414), 0.52) : e.p(0.56 + 0.10 * uno(i * 0.414), 0.52); con(c, Math.sin(Math.PI * f), () => pega(c, m, x + Math.sin(t + i) * 26 + (i % 3 ? -1 : 1) * 150 * f, y - 640 * f, 0, 0.3 + (i % 4) * 0.13)); } });
  } },
  serafin: { foco: [0.49, 0.115], detras(c, e, t) {             // la luz sube por sus dos espadas y por sus alas; no se añade ninguna espada
    halo(c, ...e.foco, 330, '#ffe2b0', 0.34 + 0.16 * Math.sin(t * 0.8)); halo(c, ...e.p(0.545, 0.42), 620, '#ff7ad8', 0.16 + 0.08 * Math.sin(t * 0.8 + 1));
  }, frente(c, e, t, motor) {
    const HOJAS = [[1254, 560, 1512, 1110, 34], [846, 566, 448, 1018, 17]], alas = (r, g, b, x, y) => (Math.min(r, g, b) - 118) / 60 * tope((0.62 - y) / 0.05) * tope((x - 0.235) / 0.02) * Math.max(tope((0.468 - x) / 0.02), tope((x - 0.645) / 0.02), tope((0.115 - y) / 0.02));
    enciende(motor, c, e, 'alas', alas, (g) => { for (const [x, y] of [[905, 330], [1210, 330]]) ondas(g, x, y, 1, 1000, t * 0.15, 2, '#ffc4f2', 0.85, 240); }, { img: 'original_hd.png' });
    enciende(motor, c, e, 'hojas', (r, g, b, x, y) => { let d = 9; for (const [x0, y0, x1, y1, w] of HOJAS) { const X = x * 1920 - x0, Y = y * 1080 - y0, L = Math.hypot(x1 - x0, y1 - y0), f = (X * (x1 - x0) + Y * (y1 - y0)) / L, q = Math.abs(X * (y1 - y0) - Y * (x1 - x0)) / L; if (f > -8 && f < L + 12) d = Math.min(d, q / (w + f * 0.03)); } return Math.min((r - g - 30) / 50, (1.25 - d) * 4); }, (g) => {
      HOJAS.forEach(([x0, y0, x1, y1], i) => { g.save(); g.translate(x0, y0); g.rotate(Math.atan2(y1 - y0, x1 - x0)); const L = Math.hypot(x1 - x0, y1 - y0); g.fillStyle = a('#ff5ec8', 0.22 + 0.12 * Math.sin(t * 1.6 + i)); g.fillRect(-20, -90, L + 60, 180); for (const o of [0, 0.5]) { const f = uno(t * 0.42 + i * 0.3 + o) * 1.5 - 0.25, l = g.createLinearGradient((f - 0.24) * L, 0, (f + 0.07) * L, 0); l.addColorStop(0, 'rgba(255,150,225,0)'); l.addColorStop(0.75, 'rgba(255,240,252,1)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect((f - 0.24) * L, -90, 0.31 * L, 180); } g.restore(); });
    }, { img: 'original_hd.png' });
    LUZ(c, () => { const m = mote(e, '#ff8fe0'); HOJAS.forEach(([x0, y0, x1, y1, w], i) => { const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy); for (let j = 0; j < 34; j++) { const T = t * (0.34 + 0.05 * (j % 4)) + j * 0.618, f = uno(T), n = Math.floor(T), h = 0.05 + 0.92 * uno(j * 0.414 + n * 0.27), l = j % 2 ? 1 : -1, sale = w * 0.8 + 88 * f ** 0.7, x = x0 + dx * h - dy / L * l * sale, y = y0 + dy * h + dx / L * l * sale - 60 * f * f; const p = e.p(x / 1920, y / 1080); con(c, (1 - f) * tope(f * 8), () => pega(c, m, p[0], p[1], 0, 0.22 + 0.3 * uno(j * 0.732))); }
        const g = uno(t * 0.42 + i * 0.3) * 1.5 - 0.25, b = Math.max(0, 1 - Math.abs(g - 1) / 0.12); if (b > 0.02 && i) { const p = e.p(x1 / 1920, y1 / 1080); halo(c, ...p, 90, '#ff8fe0', b); motor.estrella(c, ...p, 60 * b, 0.4, b, '255,225,245'); } });
      [[1306, 228], [1356, 180], [1390, 120], [1450, 96], [1508, 70], [1566, 46], [746, 240], [786, 278]].forEach(([x, y], i) => { const b = Math.max(0, Math.sin(t * 1.3 - i * 0.8)) ** 5; if (b < 0.03) return; const p = e.p(x / 1920, y / 1080); halo(c, ...p, 66, '#ff7ae6', 0.8 * b); motor.estrella(c, ...p, 38 * b, 0.3, b, '255,230,250'); }); });
  } },
  brujeria: { foco: [0.555, 0.50], detras(c, e, t) {            // circulo magico con runas detras de la bruja
    const [X, Y] = e.foco, R = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ'; const base = (g) => { g.shadowColor = '#a468ff'; g.shadowBlur = 14 * e.k; g.strokeStyle = '#d9bcff'; g.fillStyle = '#f0e2ff'; };
    const A = molde(e, 'runasA', 880, (g) => { base(g); for (const [r, w] of [[420, 7], [406, 2.5], [340, 4]]) { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); } g.font = '700 54px "Segoe UI Historic","Segoe UI Symbol",serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; [...R].forEach((x, i) => { g.save(); g.rotate(i * TAU / 24); g.fillText(x, 0, -374); g.restore(); }); });
    const B = molde(e, 'runasB', 700, (g) => { base(g); g.lineWidth = 5; for (const o of [0, Math.PI / 3]) { g.beginPath(); for (let i = 0; i < 4; i++) g.lineTo(Math.cos(o + i * TAU / 3) * 326, Math.sin(o + i * TAU / 3) * 326); g.stroke(); } for (let i = 0; i < 6; i++) { const q = i * TAU / 6; g.beginPath(); g.arc(Math.cos(q) * 326, Math.sin(q) * 326, 17, 0, 7); g.stroke(); } for (const r of [186, 176]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); } });
    const al = 0.9 + 0.1 * Math.sin(t * 1.1); LUZ(c, () => { halo(c, X, Y, 520, '#8f4dff', 0.24 + 0.08 * Math.sin(t * 1.1)); con(c, al, () => { pega(c, A, X, Y, t * 0.10); pega(c, B, X, Y, -t * 0.16); });
      for (let i = 0; i < 16; i++) { const f = uno(t * 0.07 + i * 0.618), r = molde(e, `runa${i}`, 60, (g) => { base(g); g.font = '600 40px "Segoe UI Historic","Segoe UI Symbol",serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText([...R][i], 0, 0); }); con(c, Math.sin(Math.PI * f) * 0.9, () => pega(c, r, X + (uno(i * 0.414) - 0.5) * 1250, Y + 430 - f * 760, Math.sin(t * 0.8 + i) * 0.3, 0.6 + 0.5 * uno(i * 0.3))); } });
  } },
  capilla: { foco: [0.515, 0.26], detras(c, e, t, motor) {             // la vidriera derrama luz de colores sobre la nave
    enciende(motor, c, e, 'petalos', (r, g, b, x, y) => (r - g * 1.2 - 30) / 80 * tope((y - 0.72) / 0.08), (g) => { ['#ffcf5a', '#b04aff', '#ff6fb0', '#5a8fff', '#ffa040', '#ff5a8a'].forEach((col, i) => { const x = 960 + (i - 2.5) * 270 + 90 * Math.sin(t * 0.3 + i * 1.7), y = 940 + 60 * Math.sin(t * 0.22 + i * 2.3); g.save(); g.translate(x, y); g.scale(1, 0.5); halo(g, 0, 0, 270, col, 0.8 + 0.2 * Math.sin(t * 0.8 + i)); g.restore(); }); });   // manchas de color de la vidriera sobre los petalos del suelo
    const [X, Y] = e.foco, K = ['#ffb347', '#ff5a3c', '#ffd98a', '#b04aff', '#ffcf5a', '#ff6f9a', '#ffe6a8', '#ff8a3c', '#5a8fff'];
    LUZ(c, () => { K.forEach((col, i) => { const q = 0.35 + i * (2.44 / 8) + Math.sin(t * 0.13 + i) * 0.05, al = 0.46 + 0.22 * Math.sin(t * 0.5 + i * 1.7); hazS(c, X + Math.cos(q) * 60, Y + 40, q, 1150, 34, 118, col, al); });
      [[0.122, 0.545], [0.215, 0.62], [0.878, 0.535], [0.792, 0.61], [0.735, 0.655], [0.698, 0.68]].forEach(([x, y], i) => halo(c, ...e.p(x, y), 130 - i * 13, '#ffb04a', 0.34 + 0.16 * Math.sin(t * 5 + i * 2) * Math.sin(t * 3.1 + i)));
      const m = mote(e, '#ffd27a'); for (let i = 0; i < 60; i++) { const x = uno(i * 0.618 + Math.sin(t * 0.05 + i) * 0.02) * e.W, y = uno(i * 0.414 - t * 0.008 * (1 + i % 3)) * e.H; con(c, 0.3 + 0.5 * Math.sin(t * 0.9 + i * 2.1), () => pega(c, m, x, y, 0, 0.16 + (i % 4) * 0.07)); } });
  } },
  hanami: { foco: [0.5, 0.4], detras(c, e, t) {                 // rachas de petalos que hacen un rizo en el aire: el viento se ve por lo que arrastra
    const S = ['#ffb3cc', '#ffd9e6', '#ff93b8'].map((q) => soplo(e, q));
    for (let i = 0; i < 5; i++) { const T = t * 0.10 + i * 0.29, f = uno(T) * 1.9 - 0.1, n = Math.floor(T), y0 = 150 + uno(n * 0.414 + i * 0.618) * 600, r = 70 + 50 * uno(n * 0.3 + i * 0.7), u0 = 0.3 + 0.35 * uno(n * 0.55 + i * 0.2);
      for (let j = 0; j < 40; j++) { const h = uno(j * 0.618), u = f - 0.42 * h; if (u < -0.02 || u > 1.05) continue; const k = suave(tope((u - u0) / 0.18)) * TAU, d = (uno(j * 0.414) - 0.5) * (50 + 170 * h), x = -160 + u * (e.W + 320) + Math.sin(k) * (r + d), y = y0 + Math.sin(u * 5 + i + n) * 70 - (1 - Math.cos(k)) * (r + d * 0.5) + d; con(c, 0.95 * (1 - h * 0.6), () => pega(c, S[j % 3], x, y, t * (1 + j % 3) + j, 0.20 + 0.34 * uno(j * 0.732), 0.35 + 0.65 * Math.abs(Math.cos(t * 2.4 + j * 2)))); } }
  } },
  lunar: { foco: [0.484, 0.741], detras(c, e, t, motor) {       // el estanque responde a la luna: la luz recorre las ondas pintadas y suben hilos hasta ella
    const [X, Y] = e.foco, [LX, LY] = e.p(0.545, 0.36), m = mote(e, '#8fd0ff');
    enciende(motor, c, e, 'agua', (r, g, b, x, y) => (Math.max(g, b) - 70) / 110 * tope((y - 0.60) / 0.06) * tope((0.74 - Math.hypot((x - 0.5) * 1.35, y - 0.74)) / 0.12), (g) => ondas(g, 940, 810, 0.70, 760, t * 0.075, 4, '#8fe0ff', 0.95, 90));
    LUZ(c, () => { halo(c, LX, LY, 560, '#a8ccff', 0.12 + 0.08 * Math.sin(t * 0.7));
      for (let i = 0; i < 30; i++) { const f = uno(t * (0.045 + (i % 4) * 0.008) + i * 0.618), b = suave(f), en = (g) => { const h = suave(tope(g)), q = i * 2.4 + g * 7; return [X + (LX - X) * h + Math.cos(q) * 330 * (1 - h) ** 1.2, Y + (LY - Y) * h + Math.sin(q) * 90 * (1 - h)]; }, al = Math.sin(Math.PI * f); c.lineWidth = 3.4; for (let j = 0; j < 9; j++) { const [x, y] = en(f - j * 0.008), [x2, y2] = en(f - (j + 1) * 0.008); c.strokeStyle = a('#a8dcff', al * 0.6 * (1 - j / 9)); c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); } const [x, y] = en(f); con(c, al, () => pega(c, m, x, y, 0, 1.0 - 0.4 * b)); } });
  } },
  duelo: { foco: [0.4646, 0.870], detras(c, e, t) {               // resplandor de cuento detras y, cada poco, dos tajos que se cruzan con chispas
    const [X, Y] = [e.W * 0.5, e.H * 0.42]; LUZ(c, () => { for (let i = 0; i < 20; i++) hazS(c, X, Y, i * TAU / 20 + t * 0.035, 1250, 6, 88, i % 2 ? '#ffe0f2' : '#fff2c0', 0.20 + 0.06 * Math.sin(t + i)); });
  }, frente(c, e, t, motor) {                                  // un brillo recorre cada hoja y al cruzarse saltan chispas y petalos
    const [X, Y] = e.foco, p = uno(t / 4.4) * 4.4, u = tope((p - 0.15) / 0.6) ** 1.7, g = tope((p - 0.75) / 2.4), s = molde(e, 'petduelo', 44, (x) => { x.fillStyle = grad(x, -16, 0, 18, 0, '#ff5f95', '#ffd0df'); x.beginPath(); x.moveTo(-17, 0); x.quadraticCurveTo(-2, -15, 17, -5); x.lineTo(12, 0); x.lineTo(17, 5); x.quadraticCurveTo(-2, 15, -17, 0); x.fill(); });
    LUZ(c, () => { if (p > 0.15 && g === 0) for (const [px, py] of [[0.934, 0.434], [0.0885, 0.258]]) { const [x0, y0] = e.p(px, py), x = x0 + (X - x0) * u, y = y0 + (Y - y0) * u, q = Math.atan2(Y - y0, X - x0); hazS(c, x, y, q + Math.PI, 260 * tope(u * 3), 9, 2, '#fff6dc', 0.95); motor.estrella(c, x, y, 46, q, 1, '255,250,230'); halo(c, x, y, 90, '#ffe6a8', 0.8); }
      if (g > 0) { const f = (1 - g) ** 3; halo(c, X, Y, 420, '#fff0c0', 0.95 * f); motor.estrella(c, X, Y, 250 * f, 0.4 * g, f, '255,250,230'); anillo(c, X, Y, 60 + 760 * (1 - f), 60 + 760 * (1 - f), '#ffd98a', 0.9 * f, 2 + 12 * f);
        for (let i = 0; i < 46; i++) { const q = i * 2.399, r = (140 + 560 * uno(i * 0.618)) * (1 - f), x = X + Math.cos(q) * r, y = Y + Math.sin(q) * r + 260 * g * g; c.strokeStyle = a(i % 3 ? '#ffd98a' : '#ffffff', (1 - g) ** 1.4); c.lineWidth = 4 * (1 - g) + 0.5; c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.cos(q) * 46 * (1 - g), y - Math.sin(q) * 46 * (1 - g) - 18 * g); c.stroke(); } } });
    if (g > 0) for (let i = 0; i < 24; i++) { const q = -Math.PI * (0.04 + 0.92 * uno(i * 0.618)), r = (260 + 520 * uno(i * 0.414)) * (1 - (1 - g) ** 2.2); con(c, 2 * (1 - g), () => pega(c, s, X + Math.cos(q) * r + Math.sin(t * 2 + i) * 18, Y + Math.sin(q) * r + 420 * g * g, t * 2.4 + i, 0.8 + 0.7 * uno(i * 0.3), Math.cos(t * 4 + i))); }
  } },
  mecanismo: { foco: [0.6048, 0.456], detras(c, e, t, motor) {   // la luz recorre los engranajes pintados, diente a diente: enciende sus propios pixeles, asi no puede descuadrarse
    // medidos en la lamina a 1920x1080: centro, alto/ancho, inclinacion, radios, vueltas por paso, luces a la vez
    const R = [[1161.3, 492.5, 1.102, 1.22, 215, 352, -1 / 24, 3], [1161.3, 492.5, 1.102, 1.22, 372, 566, 1 / 24, 3], [1757, 782.7, 1, 0, 0, 166, -1 / 8, 2]];
    const f = uno(t * 0.7), tic = Math.floor(t * 0.7) + suave(tope(f / 0.45)), pulso = (1 - f) ** 2 * 0.22 + e.bajo * 0.3;
    enciende(motor, c, e, 'claro', (r, g) => (g - 95) / 130, (g, k) => {
    for (const [x, y, alto, inc, r0, r1, v, n] of R) {
      g.setTransform(k, 0, 0, k, 0, 0); g.translate(x, y); g.rotate(inc); g.scale(1, alto);
      const q = g.createConicGradient(tic * v * TAU - inc, 0, 0); for (let i = 0; i < n; i++) for (const [d, al] of [[0, 0.10], [0.42, 0.14], [0.66, 0.55], [0.76, 1], [0.86, 0.55], [0.98, 0.10]]) q.addColorStop((i + d) / n, `rgba(150,236,255,${Math.min(1, al + pulso)})`); q.addColorStop(1, `rgba(150,236,255,${0.10 + pulso})`);
      g.beginPath(); g.arc(0, 0, r1, 0, TAU); if (r0) g.arc(0, 0, r0, 0, TAU, true); g.fillStyle = q; if (!r0) { g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over'; } g.fill();
    }
    });
  } },
  matsuri: { foco: [0.5, 0.5], detras(c, e, t) {                // linternas de papel que se sueltan y suben al cielo
    const s = molde(e, 'linterna', 120, (g) => { const l = grad(g, 0, -44, 0, 42, '#e8604a', '#ff9a62', '#ffe9b8'); g.filter = `blur(${2.2 * e.k}px)`; g.shadowColor = '#ff7a4a'; g.shadowBlur = 20 * e.k; g.fillStyle = l; g.beginPath(); g.moveTo(-26, 40); g.lineTo(-32, -26); g.quadraticCurveTo(0, -58, 32, -26); g.lineTo(26, 40); g.quadraticCurveTo(0, 47, -26, 40); g.fill(); g.shadowBlur = 0; g.strokeStyle = 'rgba(140,50,10,0.35)'; g.lineWidth = 1.6; for (const x of [-12, 12]) { g.beginPath(); g.moveTo(x, 42); g.lineTo(x * 1.2, -40); g.stroke(); } disco(g, 'rgba(255,255,230,0.95)', 0, 34, 7); });
    const L = Array.from({ length: 22 }, (_, i) => i).sort((p, q) => uno(p * 0.618) - uno(q * 0.618)); for (const i of L) { const z = 0.22 + 0.95 * uno(i * 0.618), T = t * (0.014 + 0.022 * z) + i * 0.414, f = uno(T), n = Math.floor(T), x = uno(i * 0.732 + n * 0.27) * e.W + Math.sin(t * 0.35 + i * 2) * 46 * z, y = e.H + 90 - f * (e.H + 200), al = tope(f * 9) * tope((1 - f) * 5) * (0.55 + 0.45 * z); halo(c, x, y, 105 * z, '#ff8a2a', 0.45 * al); con(c, al, () => pega(c, s, x, y, Math.sin(t * 0.6 + i) * 0.11, z)); }
  } },
  burbujeo: { foco: [0.672, 0.370], detras(c, e, t, motor) {    // la ola pintada fluye, suelta gotas, y las burbujas pintadas giran su brillo
    const [X, Y] = e.foco, b = mBurbuja(e);
    enciende(motor, c, e, 'ola', (r, g, b, x, y) => (b - r - 12) / 45 * tope((0.30 - Math.hypot((x - 0.672) * 1.78, y - 0.37)) / 0.05) * tope((x - 0.60) / 0.03) * tope((0.40 - y) / 0.04), (g) => { g.lineCap = 'butt'; for (let k = 0; k < 10; k++) { const r = 128 + (k * 61) % 160, q0 = t * (1.25 - r / 420) + k * 2.2, [col, w, al] = k % 2 ? ['#3a78ee', 30, 0.75] : ['#ffffff', 20, 1]; for (let i = 0; i < 26; i++) { g.strokeStyle = a(col, al * Math.sin(Math.PI * (i + 0.5) / 26)); g.lineWidth = w * Math.sin(Math.PI * (i + 0.5) / 26); g.beginPath(); g.arc(1290, 400, r, q0 + i * 0.062, q0 + i * 0.062 + 0.066); g.stroke(); } } }, { mezcla: 'source-over' });
    [[1295, 80, 25], [1455, 95, 32], [1510, 110, 60], [1765, 165, 23], [1595, 275, 35], [1360, 230, 25], [1530, 400, 53], [1760, 370, 52], [1810, 320, 45]].forEach(([x, y, r], i) => { const p = e.p(x / 1920, y / 1080), q = t * 0.9 + i * 1.3, f = Math.max(0, Math.sin(t * 1.1 + i * 2.1)) ** 8; c.lineWidth = r * 0.13; for (const [o, l, al] of [[0, 1.1, 0.95], [Math.PI, 0.5, 0.6]]) { c.strokeStyle = `rgba(255,255,255,${al})`; c.beginPath(); c.arc(p[0], p[1], r * 0.78, q + o, q + o + l); c.stroke(); } if (f > 0.03) { const s = [p[0] - r * 0.4, p[1] - r * 0.45]; halo(c, ...s, r * 1.7, '#ffffff', 0.8 * f); motor.estrella(c, ...s, r * 1.2 * f, 0.2, f, '255,255,255'); } });
    for (let i = 0; i < 40; i++) { const f = uno(t * (0.13 + (i % 5) * 0.02) + i * 0.618), q = -1.9 + 2.3 * uno(i * 0.414) + f * 0.9, r = 235 + f * (170 + 150 * uno(i * 0.3)); con(c, 1.3 * (1 - f) * tope(f * 8), () => { if (i % 3) disco(c, i % 2 ? '#3f8df0' : '#ffffff', X + Math.cos(q) * r, Y + Math.sin(q) * r * 0.92 + 160 * f * f, (3 + 7 * uno(i * 0.732)) * (1 - f * 0.6)); else pega(c, b, X + Math.cos(q) * r, Y + Math.sin(q) * r * 0.92 - 60 * f, 0, 0.18 + 0.32 * uno(i * 0.3)); }); }
  } },
  opera: { foco: [0.514, 0.193], detras(c, e, t, motor) {               // focos de teatro que barren el escenario y el gran reloj marcando el segundo
    const f = uno(t), m = mote(e, '#ffe6a0'), tic = Math.floor(t) + suave(tope(f / 0.25));
    enciende(motor, c, e, 'esfera', (r, g) => (g - 125) / 115, (g) => { const q = g.createConicGradient(tic * TAU / 12 - Math.PI / 2, 987, 208); for (const [d, al] of [[0, 0.05], [0.55, 0.05], [0.90, 0.6], [0.985, 1], [1, 0.05]]) q.addColorStop(d, `rgba(255,214,110,${al})`); g.fillStyle = q; g.beginPath(); g.arc(987, 208, 340, 0, 7); g.fill(); ondas(g, 987, 208, 1, 360, f * 0.98, 1, '#fff0b8', 0.8, 70); });   // una aguja de luz da la vuelta a la esfera a golpes de segundo
    LUZ(c, () => {
      [[0.10, '#ffe2a0', 0, 1], [0.42, '#8fd8ff', 2.1, 0.8], [0.72, '#fff0c8', 4.0, 1.1], [0.97, '#7fe0e0', 5.2, 0.9]].forEach(([x, col, o, v]) => { const q = Math.PI / 2 + Math.sin(t * 0.32 * v + o) * 0.62; hazS(c, x * e.W, -60, q, 1420, 16, 170, col, 0.44 + e.bajo * 0.2); const px = x * e.W + Math.cos(q) * 1130, py = -60 + Math.sin(q) * 1130; c.save(); c.translate(px, Math.min(py, e.H - 40)); c.scale(1, 0.26); halo(c, 0, 0, 230, col, 0.55); c.restore(); });
      for (let i = 0; i < 46; i++) con(c, 0.35 + 0.5 * Math.sin(t * 1.1 + i * 2.3), () => pega(c, m, uno(i * 0.618 + t * 0.003) * e.W, uno(i * 0.414 - t * 0.012) * e.H, 0, 0.18 + (i % 4) * 0.08)); });
  } },
  cuarto: { foco: [0.356, 0.384], detras(c, e, t, motor) {      // el telefono se enciende con cada mensaje y sueltan luz las estrellas y conejos de la colcha
    const [X, Y] = e.foco, b = Math.max(0, Math.sin(t * 1.6)) ** 4; halo(c, X, Y, 150 + 70 * b, '#bfe9ff', 0.30 + 0.5 * b);
    for (let i = 0; i < 7; i++) { const f = uno(t * 0.10 + i / 7), k = i % 3, col = ['#ff8fd0', '#9fefff', '#ffe58a'][k], s = molde(e, `luzmsj${k}`, 90, (g) => { g.shadowColor = col; g.shadowBlur = 16 * e.k; g.fillStyle = g.strokeStyle = a(col, 0.9); g.lineWidth = 4; g.filter = `blur(${0.8 * e.k}px)`; const p = new Path2D(NEON[['corazon', 'corazon', 'estrella'][k]]); g.fill(p); }); LUZ(c, () => con(c, Math.sin(Math.PI * f) * 0.95, () => pega(c, s, X + Math.sin(f * 5 + i * 2) * 46 + 90 * f, Y - 20 - 330 * f, Math.sin(t + i) * 0.2, 0.55 + 0.5 * f))); }
  } },
  jardinreal: { foco: [0.545, 0.5], espiral(c, e, t, lado, motor) {   // polvo de hadas que sube en espiral alrededor de la princesa
    const [X] = e.foco, s = mote(e, '#ffc24a'), r = mote(e, '#ff8fbe'); { for (const k of [0, 1, 2]) { const f0 = uno(t * 0.075 + k / 3); for (let i = 0; i < 130; i++) { const u = f0 * 1.45 - i * 0.0034; if (u < 0 || u > 1) continue; const q = u * TAU * 2.6 + k * TAU / 3, z = Math.sin(q); if ((z > 0) !== (lado > 0) || (lado > 0 && u > 0.42)) continue; const R = 520 * (1 - 0.55 * u), x = X + Math.cos(q) * R + Math.sin(i * 12.9) * (4 + i * 0.22), y = e.H * (1.0 - 0.96 * u) + z * 62 + Math.cos(i * 7.7) * (4 + i * 0.2) + i * 0.25, b = (1 - i / 130); con(c, b * (0.7 + 0.3 * Math.sin(t * 6 + i * 2)), () => pega(c, i % 4 ? s : r, x, y, 0, (0.55 + 1.05 * b * b) * (1 + 0.3 * z))); if (i % 6 === 0) halo(c, x, y, 50 + 50 * b, '#ffc860', 0.16 * b); if (i === 0) { halo(c, x, y, 90, '#ffd27a', 0.45); motor.estrella(c, x, y, 78, t, 1, '255,250,226'); } } } }
  }, detras(c, e, t, motor) { this.espiral(c, e, t, -1, motor); }, frente(c, e, t, motor) { this.espiral(c, e, t, 1, motor); } },
  aguacero: { foco: [0.65, 0.68], detras(c, e, t, motor) {      // los letreros pintados zumban y sus reflejos tiemblan en el suelo mojado; cortinas de lluvia que cruzan
    const S = [[212, 220, 190], [416, 300, 150], [50, 450, 110], [330, 500, 210], [1722, 360, 190], [1774, 370, 130], [1656, 440, 100], [1470, 580, 110]], w = molde(e, 'brillo', 200, (g) => { g.scale(1, 0.16); disco(g, (() => { const l = g.createRadialGradient(0, 0, 0, 0, 0, 98); l.addColorStop(0, '#ffffff'); l.addColorStop(1, 'rgba(255,255,255,0)'); return l; })(), 0, 0, 98); });
    enciende(motor, c, e, 'neon', (r, g, b, x, y) => { const M = Math.max(r, g, b), s = M - Math.min(r, g, b); return y < 0.60 ? (s - 80) / 90 * tope((0.60 - y) / 0.04) : (M - 60) / 90 * tope((y - 0.70) / 0.08); }, (g) => {
      S.forEach(([x, y, r], i) => { const on = Math.sin(t * 9 + i * 5) * Math.sin(t * 0.9 + i * 2.7) > 0.8 ? 0.1 : 0.6 + 0.4 * Math.sin(t * 1.7 + i * 2); halo(g, x, y, r * 1.5, '#ffffff', on); });
      for (let i = 0; i < 260; i++) { const f = uno(i * 0.618), y = 750 + 330 * f, x = uno(i * 0.414) * 1920 + Math.sin(t * 1.3 + i) * 40, b = Math.max(0, Math.sin(t * (1.6 + (i % 5) * 0.3) + i * 2.4)); con(g, b, () => { g.translate(x, y + Math.sin(t * 2 + i) * 6); g.scale(1, 0.45); pega(g, w, 0, 0, 0, 0.55 + 0.75 * f); }); }
    }, { propio: true, veces: 3 });
    LUZ(c, () => {
      for (let i = 0; i < 120; i++) { const v = uno(i * 0.618), u = uno(i * 0.414 + t * (1.0 + 0.5 * v)), r = 0.5 + 0.5 * Math.sin(t * 0.55 + uno(i * 0.732) * 7), x = uno(i * 0.732) * (e.W + 260) - 60 - u * 110, y = u * (e.H + 160) - 80, L = 46 + 60 * v; c.strokeStyle = `rgba(205,232,255,${(0.10 + 0.42 * r) * (0.5 + 0.5 * v)})`; c.lineWidth = 1.1 + 1.2 * v; c.beginPath(); c.moveTo(x, y); c.lineTo(x + L * 0.1, y - L); c.stroke(); } });
  } },
  nocturno: { foco: [0.67, 0.11], detras(c, e, t) {             // corona de la luna, rayos lentos y el camino de plata sobre el mar
    const [X, Y] = e.foco, [, my] = e.p(0, 0.715), [, fy] = e.p(0, 0.85), m = molde(e, 'plata', 90, (g) => { g.scale(1, 0.16); const l = g.createRadialGradient(0, 0, 0, 0, 0, 44); l.addColorStop(0, '#ffffff'); l.addColorStop(0.4, 'rgba(214,230,255,0.8)'); l.addColorStop(1, 'rgba(170,205,255,0)'); disco(g, l, 0, 0, 44); });
    LUZ(c, () => { { const l = c.createRadialGradient(X, Y, 168, X, Y, 420), b = 0.8 + 0.2 * Math.sin(t * 0.6); [['#dfeaff', 0, 0.42], ['#bcd6ff', 0.20, 0.20], ['#ffe6c4', 0.36, 0.15], ['#cfeedd', 0.50, 0.12], ['#a9c8ff', 0.66, 0.12], ['#c3b4ff', 0.82, 0.07], ['#c3b4ff', 1, 0]].forEach(([q, p, al]) => l.addColorStop(p, a(q, al * b))); c.fillStyle = l; c.beginPath(); c.arc(X, Y, 420, 0, 7); c.arc(X, Y, 168, 7, 0, true); c.fill(); } for (let i = 0; i < 14; i++) { const q = i * TAU / 14 + t * 0.022; hazS(c, X + Math.cos(q) * 164, Y + Math.sin(q) * 164, q, 760, 14, 62, '#cfe0ff', 0.14 + 0.09 * Math.sin(t * 0.6 + i * 2.2)); }
      for (let i = 0; i < 120; i++) { const f = uno(i * 0.618), y = my + (fy - my) * f, b = Math.max(0, Math.sin(t * (1.1 + (i % 5) * 0.22) + i * 2.4)) ** 5; if (b > 0.03) con(c, b, () => pega(c, m, X + (uno(i * 0.414) - 0.5) * (110 + 620 * f) * (0.6 + 0.4 * Math.sin(i)), y, 0, 0.35 + 0.9 * f)); } });
  } },
  callejon: { foco: [0.5, 0.36], detras(c, e, t, motor) {       // la musica que comparten: letreros y farolillos pintados laten al compas y un hilo de neon une los auriculares
    const lat = Math.max(0, Math.sin(t * 4.2)) ** 3 + e.bajo, neon = (r, g, b, x, y) => ((Math.max(r, g, b) - Math.min(r, g, b)) - 95) / 60 * (Math.max(r, g, b) > 190 ? 1 : 0.4) * tope((0.74 - y) / 0.05);
    enciende(motor, c, e, 'neon', neon, (g) => { g.fillStyle = `rgba(255,255,255,${0.03 + 0.12 * lat})`; g.fillRect(0, 0, 1920, 1080); ondas(g, 960, 400, 1, 1100, t * 0.35, 2, '#ffffff', 0.42, 260); }, { propio: true });
    const [x0, y0] = e.p(0.36, 0.30), [x1, y1] = e.p(0.64, 0.30), amp = 0.3 + 0.3 * Math.abs(Math.sin(t * 2.1)) + e.bajo, en = (f, k) => { const q = Math.PI * (1 - f), o = (Math.sin(f * 30 - t * 6 + k * 1.4) * 20 + Math.sin(f * 61 + t * 8 + k) * 9) * Math.sin(Math.PI * f) * amp * 1.5; return [(x0 + x1) / 2 + Math.cos(q) * ((x1 - x0) / 2), (y0 + y1) / 2 - Math.sin(q) * (215 + o)]; };
    LUZ(c, () => [['#ff4f9a', 0], ['#3fd8ff', 1]].forEach(([col, k]) => { for (const [an, al] of [[22, 0.07], [11, 0.13], [2.6, 0.8]]) { const l = c.createLinearGradient(x0, 0, x1, 0); l.addColorStop(0, a(col, 0)); l.addColorStop(0.25, a(col, al)); l.addColorStop(0.75, a(col, al)); l.addColorStop(1, a(col, 0)); c.strokeStyle = l; c.lineWidth = an; c.beginPath(); for (let i = 0; i <= 110; i++) c.lineTo(...en(i / 110, k)); c.stroke(); } }));
  } },
  rosazul: { foco: [0.284, 0.19], detras(c, e, t, motor) {      // el sol recorre las fachadas pintadas y el viento suelta petalos azules con polvo de oro
    enciende(motor, c, e, 'sol', (r, g, b) => (r - b - 18) / 60 * tope((r - 170) / 40), (g) => { for (const o of [0, 0.5]) { const f = uno(t * 0.09 + o) * 1.7 - 0.35, l = g.createLinearGradient(f * 1920, 0, f * 1920 + 620, 240); l.addColorStop(0, 'rgba(255,226,150,0)'); l.addColorStop(0.5, 'rgba(255,226,150,0.55)'); l.addColorStop(1, 'rgba(255,226,150,0)'); g.fillStyle = l; g.fillRect(0, 0, 1920, 1080); } });
    const S = ['#3565b8', '#5f93d8', '#2a4f96'].map((q) => soplo(e, q)), m = mote(e, '#ffd67a');
    for (let i = 0; i < 4; i++) { const T = t * 0.085 + i * 0.25, f = uno(T) * 1.7, n = Math.floor(T), y0 = 200 + 560 * uno(n * 0.414 + i * 0.618); for (let j = 0; j < 24; j++) { const h = uno(j * 0.618), u = f - 0.5 * h; if (u < 0 || u > 1.05) continue; const x = e.W * (0.34 + 0.72 * u), y = y0 + Math.sin(u * 6 + i * 2) * 110 + (uno(j * 0.414) - 0.5) * (60 + 240 * u) + 90 * u * u; con(c, tope(u * 6) * (1 - h * 0.5), () => { if (j % 3) pega(c, S[j % 2 ? 0 : 1 + (j % 4 > 1)], x, y, t * (0.8 + j % 3 * 0.5) + j, 0.24 + 0.36 * uno(j * 0.732), 0.35 + 0.65 * Math.abs(Math.cos(t * 1.9 + j * 2))); else pega(c, m, x, y, 0, 0.25 + 0.3 * uno(j * 0.3 + t * 0.2)); }); } }
  }, frente(c, e, t, motor) { const b = Math.max(0, Math.sin(t * 0.9)) ** 3; halo(c, ...e.foco, 120, '#5f9cff', 0.45 * b); [[0.427, 0.262], [0.345, 0.535], [0.412, 0.57]].forEach(([x, y], i) => { const k = Math.max(0, Math.sin(t * 1.2 - i * 1.4)) ** 6, p = e.p(x, y); if (k > 0.03) { halo(c, ...p, 46, '#7fc4ff', 0.8 * k); motor.estrella(c, ...p, 34 * k, 0.3, k, '225,240,255'); } }); } },
  invernal: { foco: [0.462, 0.30], detras(c, e, t) {            // ventisca a rachas detras y el vaho de la respiracion delante
    const raf = tope(0.5 + 0.7 * Math.sin(t * 0.5)) ** 1.4; for (const [y, al, v] of [[0.62, 0.30, 90], [0.78, 0.42, 150], [0.92, 0.5, 220]]) for (let k = 0; k < 4; k++) { const x = uno(k / 4 + t * v / (e.W + 900) * 0.6) * (e.W + 900) - 450; c.save(); c.translate(x, y * e.H); c.scale(1, 0.17); const l = c.createRadialGradient(0, 0, 0, 0, 0, 430); l.addColorStop(0, `rgba(240,248,255,${al * (0.35 + 0.65 * raf)})`); l.addColorStop(1, 'rgba(240,248,255,0)'); c.fillStyle = l; c.fillRect(-430, -430, 860, 860); c.restore(); }
    const s = molde(e, 'racha', 200, (g) => { g.scale(1, 0.085); const l = g.createRadialGradient(30, 0, 0, 0, 0, 96); l.addColorStop(0, 'rgba(255,255,255,0.95)'); l.addColorStop(0.5, 'rgba(240,248,255,0.4)'); l.addColorStop(1, 'rgba(240,248,255,0)'); disco(g, l, 0, 0, 96); }), cp = mote(e, '#e8f3ff');   // nieve arrastrada: copos con estela fundida
    for (let i = 0; i < 150; i++) { const z = 0.3 + 0.8 * uno(i * 0.618), f = uno(i * 0.414 + t * (0.10 + 0.16 * z)), x = f * (e.W + 300) - 150, y = uno(i * 0.732) * e.H + Math.sin(f * 9 + i) * 60 + f * 130; con(c, (0.06 + 0.32 * raf) * (0.4 + 0.6 * z), () => pega(c, s, x - 24 * z, y - 3 * z, 0.13 + 0.26 * Math.cos(f * 9 + i), 0.28 + 0.42 * raf * z)); con(c, 0.45 + 0.4 * z, () => pega(c, cp, x, y, 0, 0.10 + 0.22 * z)); }
  }, frente(c, e, t) { const [X, Y] = e.foco, s = molde(e, 'vaho', 160, (g) => { for (const [x, y, r] of [[0, 0, 60], [-22, -14, 40], [24, 8, 38]]) { const l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, 'rgba(255,255,255,0.42)'); l.addColorStop(1, 'rgba(255,255,255,0)'); disco(g, l, x, y, r); } }); for (let i = 0; i < 6; i++) { const f = (uno(t / 4.4) * 4.4 - i * 0.16) / 2.6; if (f > 0 && f < 1) con(c, Math.sin(Math.PI * f ** 0.6) * 0.75, () => pega(c, s, X - 26 - 190 * f ** 0.7 - i * 5, Y - 46 * f - i * 4, f * 1.2 + i, 0.16 + 1.0 * f)); } } },
  arrecife: { foco: [0.51, 0.50], banco(c, e, t, lado) {        // banco de peces de plata que gira alrededor de la princesa
    const [X, Y] = e.foco, s = molde(e, 'plateado', 50, (g) => { g.fillStyle = grad(g, 0, -8, 0, 8, '#f4fffd', '#9fe6e0', '#3f9ea6'); g.beginPath(); g.moveTo(-10, 0); g.quadraticCurveTo(4, -10, 21, 0); g.quadraticCurveTo(4, 9, -10, 0); g.lineTo(-21, -7); g.lineTo(-17, 0); g.lineTo(-21, 7); g.closePath(); g.fill(); disco(g, '#0f3a40', 14, -1.5, 1.6); });
    for (let i = 0; i < 170; i++) { const v = uno(i * 0.618), g = uno(i * 0.414), q = t * (0.30 + 0.03 * Math.sin(i)) + v * TAU * 0.78, z = Math.sin(q); if ((z > 0) !== (lado > 0) || (lado > 0 && g < 0.45)) continue; const rx = 640 + (g - 0.5) * 230 + 40 * Math.sin(q * 3 + t), x = X + Math.cos(q) * rx, y = Y + 60 + z * 150 + (g - 0.5) * 210 + Math.sin(q * 2 + t * 0.6) * 46, dx = -Math.sin(q), b = 0.55 + 0.45 * Math.sin(t * 3 + i * 1.7); con(c, 0.45 + 0.55 * b, () => pega(c, s, x, y, Math.atan2(Math.cos(q) * 150, Math.abs(dx) * rx) * Math.sign(dx || 1), 0.5 + 0.28 * (1 + z) * 0.9, dx < 0 ? -1 : 1)); }
  }, detras(c, e, t) { this.banco(c, e, t, -1); }, frente(c, e, t) { this.banco(c, e, t, 1); } },
  velada: { foco: [0.556, 0.427], detras(c, e, t, motor) {      // las velas pintadas titilan y su luz barre el mantel; el brillo corre por las cintas rojas
    const V = [[132, 431, 1], [172, 567, 1], [95, 690, 0.8], [10, 411, 0.9], [12, 537, 0.9]].map(([x, y, z], i) => [x, y, z * (0.78 + 0.16 * Math.sin(t * 7.1 + i * 2.1) * Math.sin(t * 3.3 + i) + 0.12 * Math.sin(t * 1.3 + i * 1.7) + e.bajo * 0.4)]);
    enciende(motor, c, e, 'mantel', (r, g, b) => (0.3 * r + 0.59 * g + 0.11 * b - 34) / 120 * tope((r - b + 26) / 26), (g) => { for (const [x, y, z] of V) halo(g, x, y, 720, '#ff9440', 0.25 * z); ondas(g, 120, 545, 1, 1900, t * 0.09, 2, '#ffb060', 0.55, 420); }, { suaviza: 2 });
    enciende(motor, c, e, 'cintas', ROJO, (g) => { for (const [x, y] of [[110, 545], [1920, 200]]) ondas(g, x, y, 1, 1500, t * 0.14, 2, '#ff5a4a', 1, 260); });
    LUZ(c, () => { for (const [x, y, z] of V) { const p = e.p(x / 1920, y / 1080); halo(c, ...p, 150, '#ff8a30', 0.62 * z); halo(c, ...p, 46, '#fff0c0', 0.9 * z); }
      const m = mote(e, '#ffb45a'); for (let i = 0; i < 40; i++) { const f = uno(t * (0.045 + (i % 5) * 0.012) + i * 0.618), [x, y] = e.p(V[i % 5][0] / 1920, V[i % 5][1] / 1080); con(c, Math.sin(Math.PI * f) * 0.9, () => pega(c, m, x + 60 + f * (260 + 90 * (i % 4)) + Math.sin(t * 0.8 + i) * 30, y - 300 * f * (0.4 + uno(i * 0.414)) + Math.sin(i * 7) * 90, 0, 0.22 + (i % 4) * 0.12)); } });
  }, frente(c, e, t, motor) {                                    // la rosa late como una brasa y las gemas del antifaz destellan
    const b = 0.5 + 0.5 * Math.sin(t * 1.5) + e.bajo * 0.5, [X, Y] = e.p(1067 / 1920, 461 / 1080);
    enciende(motor, c, e, 'rosa', (r, g, b, x, y) => ROJO(r, g, b) * tope((132 - Math.hypot(x * 1920 - 1067, y * 1080 - 455)) / 26), (g) => { g.fillStyle = a('#ffffff', 0.10 + 0.45 * b); g.fillRect(880, 280, 380, 360); ondas(g, 1060, 480, 1, 190, t * 0.24, 2, '#ffffff', 0.9, 60); }, { propio: true, img: 'original_hd.png' });
    enciende(motor, c, e, 'gemas', (r, g, b, x, y) => Math.min((g - r - 25) / 45, (g - 80) / 50) * tope((0.61 - x) / 0.01) * tope((x - 0.42) / 0.01) * tope((0.28 - y) / 0.01) * tope((y - 0.09) / 0.01), (g) => { g.fillStyle = a('#3fe8e0', 0.18 + 0.12 * Math.sin(t * 1.1)); g.fillRect(780, 80, 400, 230); const f = uno(t * 0.2) * 1.8 - 0.4, l = g.createLinearGradient(830 + f * 290, 290, 910 + f * 290, 330); l.addColorStop(0, 'rgba(160,255,250,0)'); l.addColorStop(0.5, 'rgba(230,255,253,1)'); l.addColorStop(1, 'rgba(160,255,250,0)'); g.fillStyle = l; g.fillRect(780, 80, 400, 230); }, { img: 'original_hd.png' });
    LUZ(c, () => { halo(c, X, Y, 210, '#ff4a30', 0.08 + 0.14 * b);
      [[889, 236, 0], [1050, 168, 0.45]].forEach(([x, y, o]) => { const k = Math.max(0, Math.sin((t * 0.2 + o) * TAU)) ** 10, p = e.p(x / 1920, y / 1080); if (k < 0.03) return; halo(c, ...p, 70, '#5ff0ea', 0.7 * k); motor.estrella(c, ...p, 46 * k, 0.3, k, '214,255,252'); });
      const m = mote(e, '#ff6a3a'); for (let i = 0; i < 26; i++) { const f = uno(t * (0.10 + (i % 4) * 0.025) + i * 0.618); con(c, tope(f * 6) * (1 - f), () => pega(c, m, X + (uno(i * 0.414) - 0.5) * 130 + Math.sin(t * 1.4 + i) * 22 * f, Y - 20 - 250 * f, 0, 0.2 + 0.3 * uno(i * 0.732))); } });
  } },
  ocaso: { foco: [0.22, 0.395], detras(c, e, t, motor) {       // el faro del puerto: su haz barre el cielo y el sol centellea en el agua
    const [X, Y] = e.foco, q = t * 0.8, k = Math.cos(q), d = Math.sin(q); for (const s of [1, -1]) { const L = 1700 * Math.abs(k) + 60, cerca = s * d; for (const [col, z, al] of [['#ff9a3c', 1.3, 0.55], ['#fff2c0', 0.7, 0.9]]) hazS(c, X, Y, k * s > 0 ? 0.04 : Math.PI - 0.04, L, 7 * z, (30 + 130 * Math.abs(k)) * z, col, al * (0.6 + 0.4 * Math.abs(k))); if (cerca > 0.8) { const b = (cerca - 0.8) / 0.2; halo(c, X, Y, 120 + 300 * b, '#ff9a2e', 0.95 * b); motor.estrella(c, X, Y, 170 * b, 0.2, b, '255,250,225'); } }
    LUZ(c, () => { halo(c, X, Y, 60, '#ffe9a6', 0.8);
      const m = molde(e, 'oroagua', 90, (g) => { g.scale(1, 0.14); const l = g.createRadialGradient(0, 0, 0, 0, 0, 44); l.addColorStop(0, '#fffdf0'); l.addColorStop(0.4, 'rgba(255,224,150,0.85)'); l.addColorStop(1, 'rgba(255,190,110,0)'); disco(g, l, 0, 0, 44); }); for (let i = 0; i < 80; i++) { const f = uno(i * 0.618), [x, y] = e.p(0.40 + (uno(i * 0.414) - 0.5) * (0.16 + 0.16 * f), 0.66 + 0.13 * f), b = Math.max(0, Math.sin(t * (1.2 + (i % 5) * 0.25) + i * 2.4)) ** 5; if (b > 0.03) con(c, b, () => pega(c, m, x, y, 0, 0.35 + 0.6 * f)); } });
  } },
};
export const FORMAS_EFECTO = Object.keys(EFECTOS);
/** Recorte de la figura a 480 px, una vez por fondo (también calcula el centro y radio de la silueta para centrar efectos universales). */
const recorte = (motor) => motor._recorte ||= (() => {
  const r = { cx: 0.5, cy: 0.46, rad: 0.28 }, im = new Image();
  im.onload = () => {
    const w = 480, h = Math.round(w * im.naturalHeight / im.naturalWidth), k = lienzo(w, h), g = k.getContext('2d', { willReadFrequently: true });
    g.filter = 'blur(1.2px)'; g.drawImage(im, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h), px = d.data;
    let sx = 0, sy = 0, cnt = 0, minX = w, maxX = 0, minY = h, maxY = 0;
    for (let i = 0, n = 0; i < px.length; i += 4, n++) {
      const al = px[i];
      px[i + 3] = al;
      if (al > 90) {
        const x = n % w, y = (n / w) | 0;
        sx += x; sy += y; cnt++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (cnt > 200) {
      r.cx = tope(sx / cnt / w);
      r.cy = tope((minY * 0.35 + (sy / cnt) * 0.65) / h);
      r.rad = Math.max(0.18, Math.min(0.42, Math.hypot(maxX - minX, maxY - minY) / (2.4 * h)));
    }
    g.filter = 'none'; g.putImageData(d, 0, 0); r.k = k;
  };
  im.src = motor.url('alpha.png');
  return r;
})();   // sin alpha.png el efecto sale igual, sin recortar
/** Lo pintado en el fondo (sin la figura) que elige `sel(r, g, b, x, y)`, a 1280 px y una vez por fondo. */
const laminaLuz = (motor, clave, sel, img, suaviza = 0) => (motor._laminaLuz ||= {})[clave] ||= (() => { const r = {}, im = new Image(); im.onload = () => { const k = lienzo(1280, 720), g = k.getContext('2d', { willReadFrequently: true }); if (suaviza) g.filter = `blur(${suaviza}px)`; g.drawImage(im, 0, 0, 1280, 720); g.filter = 'none'; const d = g.getImageData(0, 0, 1280, 720), p = d.data; for (let i = 0, n = 0; i < p.length; i += 4, n++) p[i + 3] = 255 * suave(tope(sel(p[i], p[i + 1], p[i + 2], (n % 1280) / 1280, Math.floor(n / 1280) / 720))); g.putImageData(d, 0, 0); r.k = k; }; im.src = motor.url(img || motor.escena.assets?.fondo || 'fondo_sin.jpg'); return r; })();
/** Enciende esos pixeles con lo que dibuje `pinta(g, k)` en medidas de la lamina a 1920x1080: la luz tiene la forma de lo pintado y no puede descuadrarse. `propio`: con su mismo color. */
const enciende = (motor, c, e, clave, sel, pinta, { propio = false, mezcla = 'lighter', veces = 1, img, suaviza } = {}) => {
  const m = laminaLuz(motor, clave, sel, img, suaviza).k; if (!m) return;
  const l = (e.luces ||= {})[clave] ||= lienzo(m.width * e.luz, m.height * e.luz), g = l.getContext('2d'), k = l.width / 1920;
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, l.width, l.height);
  g.setTransform(k, 0, 0, k, 0, 0); pinta(g, k);
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = propio ? 'source-in' : 'destination-in'; g.drawImage(m, 0, 0, l.width, l.height);
  const [cx, cy] = motor.cubrir(), z = 0.0025 * (motor.escena.paralaje || 1), M = motor.mouseSuave, D = motor.cabezaDeriva, u = (M[0] + D[0] - 0.5) * cx * z, v = (M[1] + D[1] - 0.5) * cy * z, [x0, y0] = e.p(u, v), [x1, y1] = e.p(1 + u, 1 + v);   // el fondo se corre con el raton (shader: pFondo) y la luz con el
  c.save(); c.globalCompositeOperation = mezcla; for (let i = 0; i < veces; i++) c.drawImage(l, x0, y0, x1 - x0, y1 - y0); c.restore();
};
/** Anillos de luz que salen de (x, y) y recorren lo pintado; `alto`: aplastado por la perspectiva. */
const ondas = (g, x, y, alto, R, fase, n, col, al, w) => { g.save(); g.translate(x, y); g.scale(1, alto); for (let i = 0; i < n; i++) { const f = uno(fase + i / n), r = f * R, r0 = Math.max(0, r - w), l = g.createRadialGradient(0, 0, r0, 0, 0, r + w * 0.45), k = al * tope(f * 6) * (1 - f) ** 0.7; l.addColorStop(0, a(col, 0)); l.addColorStop((r - r0) / (r + w * 0.45 - r0), a(col, k)); l.addColorStop(1, a(col, 0)); g.fillStyle = l; g.beginPath(); g.arc(0, 0, r + w * 0.45, 0, 7); g.fill(); } g.restore(); };
const ROJO = (r, g, b) => (r - Math.max(g, b) * 1.25 - 28) / 70;
registrarWidget('efecto', (motor, ctx, w, dt) => {
  const E = EFECTOS[w.forma]; if (!E) return null;
  const W = motor.canvasUI.width, H = motor.canvasUI.height, ah = motor.modoActivo === 'ahorro', clave = [W, H, w.forma, w.foco, ah].join('|'); let e = motor._efecto;
  if (e?.clave !== clave) {
    const s = H / 1080, q = Math.min(1, (ah ? 800 : 1280) / W), p = (x, y) => { const [i, j] = motor.aPantalla(x, y); return [i / s, j / s]; };   // a 1280 de ancho: son luces y formas suaves, no texto
    e = motor._efecto = { clave, W: W / s, H: 1080, k: s * q, p, foco: p(...(w.foco || E.foco)), luz: ah ? 0.5 : 1, t: e?.t ?? 7, ult: -1, lienzo: lienzo(W * q, H * q) };
  }
  if (e.roto) return null;
  const paso = motor.tiempo - e.ult;
  if (paso >= 1 / 31 || paso < 0) {
    e.t += Math.min(0.2, Math.max(0, paso)) * (0.4 + 1.2 * (w.velocidad ?? 0.5)); e.ult = motor.tiempo; e.bajo = motor.espectro?.bajo || 0;
    const c = e.lienzo.getContext('2d'), m = recorte(motor).k; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, e.lienzo.width, e.lienzo.height);
    try {
      c.save(); c.scale(e.k, e.k); c.lineCap = c.lineJoin = 'round';
      E.detras?.(c, e, e.t, motor); petalosDetras(motor, c, e);
      if (m) { const [x0, y0] = e.p(0, 0), [x1, y1] = e.p(1, 1); c.globalCompositeOperation = 'destination-out'; c.drawImage(m, x0, y0, x1 - x0, y1 - y0); c.globalCompositeOperation = 'source-over'; }
      E.frente?.(c, e, e.t, motor); c.restore();
    } catch (err) { e.roto = true; console.error('efecto', w.forma, err); return null; }                                         // una vez en consola, no en cada cuadro
  }
  ctx.save(); ctx.globalAlpha *= Math.min(1, 0.35 + 1.1 * (w.intensidad ?? 0.6)); ctx.drawImage(e.lienzo, 0, 0, W, H); ctx.restore();
  return null;
});

// datos compartidos con el kit de aparatos retro (retro.js)
export { bateria, sisDe, climaDe, pomo, suena, WMO, a as alfaHex, p2 };
