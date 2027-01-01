// Muelles: los widgets se guardan en un borde o una esquina y salen con suavidad al acercar el cursor. El fondo manda.
// En escena.json:  { "tipo": "rreloj", "muelle": "derecha" }   (sin x/y: el muelle los apila solo)
// Muelles: izquierda, derecha, arriba, abajo, arriba-izquierda, arriba-derecha, abajo-izquierda, abajo-derecha
// Opciones del widget:
//   "asoma"   (px que quedan a la vista escondido; 0 por defecto = escondido total)
//   "pestana" (true por defecto = dibuja una lengueta luminosa minimalista en el borde cuando esta escondido; false = invisible)
//   "fijo"    (true = ese muelle queda siempre abierto, alineado en ese borde)
// Opciones de escena: "muelles": { "espera": 0.65, "zona": 28, "retraso": 0.08 }
// Movimiento (Material 3): abre en 280 ms con emphasizedDecel y se guarda en 220 ms con emphasizedAccel.
const EN_ESTUDIO = window.parent !== window && !new URLSearchParams(location.search).has('pantalla');

/** cubic-bezier(x1, y1, x2, y2) como en CSS: devuelve p(t) para t en 0..1. */
export function curva(x1, y1, x2, y2) {
  const B = (t, a, b) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 18; i++) { t = (lo + hi) / 2; if (B(t, x1, x2) < x) lo = t; else hi = t; }
    return B(t, y1, y2);
  };
}
export const CURVAS = { decel: curva(0.05, 0.7, 0.1, 1), accel: curva(0.3, 0, 0.8, 0.15), rebote: curva(0.42, 1.67, 0.21, 0.9) };

const M = new Map();
export const MUELLES = ['izquierda', 'derecha', 'arriba', 'abajo', 'arriba-izquierda', 'arriba-derecha', 'abajo-izquierda', 'abajo-derecha'];

function hexRgba(hex, al) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x80acef;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${al})`;
}

function dibujarPestana(ctx, W, H, s, d, vertical, ac, ac2) {
  if (!ctx || d.pestanaT === d.t) return;
  d.pestanaT = d.t;
  if (d.ab >= 0.88) return;
  const [cx, cy, cw, ch] = d.caja;
  const vis = 1 - Math.min(1, d.ab / 0.88);
  const activo = d.enBorde;
  const alfa = vis * (activo ? 0.96 : 0.62);
  if (alfa < 0.02) return;
  const c1 = ac || '#80acef', c2 = ac2 || c1;
  ctx.save();
  ctx.globalAlpha *= alfa;
  let px, py, pw, ph, gr;
  if (vertical) {
    ph = Math.min(110 * s, Math.max(46 * s, ch * 0.26));
    pw = Math.max(3, (activo ? 5.5 : 3.8) * s);
    px = d.der ? W - pw - 2.5 * s : 2.5 * s;
    py = Math.max(16 * s, Math.min(H - ph - 16 * s, cy + (ch - ph) / 2));
    gr = ctx.createLinearGradient(0, py, 0, py + ph);
  } else {
    pw = Math.min(132 * s, Math.max(54 * s, cw * 0.26));
    ph = Math.max(3, (activo ? 5.5 : 3.8) * s);
    px = Math.max(16 * s, Math.min(W - pw - 16 * s, cx + (cw - pw) / 2));
    py = d.aba ? H - ph - 2.5 * s : 2.5 * s;
    gr = ctx.createLinearGradient(px, 0, px + pw, 0);
  }
  gr.addColorStop(0, hexRgba(c1, 0.22));
  gr.addColorStop(0.28, hexRgba(c1, 0.95));
  gr.addColorStop(0.5, 'rgba(255,255,255,0.98)');
  gr.addColorStop(0.72, hexRgba(c2, 0.95));
  gr.addColorStop(1, hexRgba(c2, 0.22));
  ctx.shadowColor = hexRgba(c1, activo ? 0.95 : 0.65);
  ctx.shadowBlur = (activo ? 14 : 7) * s;
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, Math.min(pw, ph) / 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Posicion de un widget dentro de su muelle. Llamar una vez por cuadro y widget.
 * Devuelve { x, y, xo, yo, abierto, asoma, ocultar } en pixeles, o null si no usa muelle.
 */
export function muelle(motor, w, bw, bh, s, dt, ctx, ac, ac2) {
  if (!MUELLES.includes(w.muelle)) return null;
  const W = motor.canvasUI.width, H = motor.canvasUI.height, ahora = performance.now();
  let d = M.get(w.muelle);
  if (!d) M.set(w.muelle, d = { items: new Map(), ab: 0, meta: 0, desde: 0, t0: 0, fuera: 0, llama: 0, t: 0, pestanaT: -1, caja: [0, 0, 0, 0], enBorde: false });
  const id = w.id || w.tipo;
  d.items.set(id, { bw, bh, asoma: w.asoma, pestana: w.pestana, fijo: !!w.fijo, visto: ahora });
  const lado = w.muelle, vertical = !(lado === 'arriba' || lado === 'abajo'), sep = Math.round(12 * s), mar = Math.round(16 * s);
  if (ahora - d.t > 4) {
    for (const [k, it] of d.items) if (ahora - it.visto > 500) d.items.delete(k);
    const its = [...d.items.values()];
    const largo = its.reduce((a, it) => a + (vertical ? it.bh : it.bw), 0) + sep * (its.length - 1);
    const grueso = Math.max(...its.map((it) => (vertical ? it.bw : it.bh)));
    const der = lado.includes('derecha'), aba = lado.startsWith('abajo') || lado === 'abajo';
    let x0, y0;
    if (vertical) {
      x0 = der ? W - mar - grueso : mar;
      y0 = lado === 'izquierda' || lado === 'derecha'
        ? Math.round((H - largo) / 2)
        : aba ? H - mar - largo : mar;
    } else {
      x0 = Math.round((W - largo) / 2);
      y0 = aba ? H - mar - grueso : mar;
    }
    d.caja = [x0, y0, vertical ? grueso : largo, vertical ? largo : grueso];
    d.der = der; d.aba = aba; d.grueso = grueso;
    d.fijo = EN_ESTUDIO || motor.mostrarHuecos || its.some((it) => it.fijo);
    d.quierePestana = its.some((it) => it.pestana !== false);
    const cfg = motor.escena?.muelles || {};
    const zona = (cfg.zona ?? 28) * s;
    const espera = cfg.espera ?? 0.65;
    const retraso = cfg.retraso ?? 0.08;
    const mx = motor.mouse[0] * W, my = motor.mouse[1] * H;
    const [cx, cy, cw, ch] = d.caja;
    const holgAbierto = 56 * s;
    const holgBorde = 96 * s;
    const enPantalla = mx >= -2 && mx <= W + 2 && my >= -2 && my <= H + 2;
    const enCaja = enPantalla && mx > cx - holgAbierto && mx < cx + cw + holgAbierto && my > cy - holgAbierto && my < cy + ch + holgAbierto;
    const enBorde = enPantalla && (vertical
      ? (der ? mx >= W - zona && mx <= W + 2 : mx >= -2 && mx <= zona) && my >= cy - holgBorde && my <= cy + ch + holgBorde
      : (aba ? my >= H - zona && my <= H + 2 : my >= -2 && my <= zona) && mx >= cx - holgBorde && mx <= cx + cw + holgBorde);
    d.enBorde = enBorde;
    const llamado = d.meta ? enCaja || enBorde : enBorde;
    const paso = d.t ? Math.min(0.25, Math.max(0.004, (ahora - d.t) / 1000)) : 0.016;
    d.fuera = llamado ? 0 : d.fuera + paso;
    d.llama = llamado ? d.llama + paso : 0;
    const meta = d.fijo || (d.meta ? llamado || d.fuera < espera : d.llama >= retraso) ? 1 : 0;
    if (meta !== d.meta) { d.meta = meta; d.desde = d.ab; d.t0 = ahora; }
    const p = Math.min(1, (ahora - d.t0) / (meta ? 280 : 220));
    d.ab = d.desde + (meta - d.desde) * (meta ? CURVAS.decel : CURVAS.accel)(p);
    d.t = ahora;
  }
  if (!d.fijo && d.quierePestana && ctx) dibujarPestana(ctx, W, H, s, d, vertical, ac, ac2);

  let antes = 0;
  for (const [k, it] of d.items) { if (k === id) break; antes += (vertical ? it.bh : it.bw) + sep; }
  const [cx, cy, cw, ch] = d.caja;
  let x = vertical ? (d.der ? cx + cw - bw : cx) : cx + antes;
  let y = vertical ? cy + antes : (d.aba ? cy + ch - bh : cy);
  const xo = x, yo = y;
  const asomaPx = Math.max(0, Number(w.asoma ?? 0));
  const asoma = asomaPx * s;
  const suave = 1 - d.ab;
  const margenExtra = asomaPx <= 0 ? Math.round(10 * s) : 0;
  if (vertical) x += Math.round((d.der ? 1 : -1) * suave * (bw + mar + margenExtra - asoma));
  else y += Math.round((d.aba ? 1 : -1) * suave * (bh + mar + margenExtra - asoma));
  const ocultar = !d.fijo && asomaPx <= 0 && d.ab < 0.008;
  return { x, y, xo, yo, abierto: d.ab, asoma: asomaPx, ocultar };
}
