// Kit "pixel retro" para widgets de Flor de Noche (Furina + Sekai, estetica telefono/handheld de los 2000).
// Todo se dibuja en una rejilla de baja resolucion (1 unidad = P px de pantalla, enteros) y se amplia sin
// suavizado: nada de antialias. Fuente propia 5x7 (no depende de ninguna tipografia instalada).
// Un widget = un archivo que llama a registrarPixel(); ver pxreloj.js.
import { registrarVidrio, lienzo, fmt, mayus1, datosJSON } from './base.js';
export { fmt, mayus1, datosJSON };

export const K = {
  noche: '#0F1433', navy: '#1D2653', azul: '#4E70BC', cielo: '#AED3F4', oro: '#E5B85C',
  rosa: '#FF8FC4', cian: '#7DF3FF', blanco: '#F4F8FF', lcd: '#C4E3FA', papel: '#F6EBC8',
};

const RAW = {
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#', B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.', D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####', F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.', H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.', J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#', L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#', N: '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.', P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#', R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.', T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.', V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#', X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..', Z: '#####/....#/...#./..#../.#.../#..../#####',
  0: '.###./#...#/#..##/#.#.#/##..#/#...#/.###.', 1: '..#../.##../..#../..#../..#../..#../.###.',
  2: '.###./#...#/....#/...#./..#../.#.../#####', 3: '.###./#...#/....#/..##./....#/#...#/.###.',
  4: '...#./..##./.#.#./#..#./#####/...#./...#.', 5: '#####/#..../####./....#/....#/#...#/.###.',
  6: '..##./.#.../#..../####./#...#/#...#/.###.', 7: '#####/....#/...#./..#../.#.../.#.../.#...',
  8: '.###./#...#/#...#/.###./#...#/#...#/.###.', 9: '.###./#...#/#...#/.####/....#/...#./.##..',
  ':': '...../..#../..#../...../..#../..#../.....', '.': '...../...../...../...../...../.##../.##..',
  ',': '...../...../...../...../.##../..#../.#...', '-': '...../...../...../#####/...../...../.....',
  '/': '....#/....#/...#./..#../.#.../#..../#....', '!': '..#../..#../..#../..#../..#../...../..#..',
  '?': '.###./#...#/....#/...#./..#../...../..#..', '%': '##..#/##..#/...#./..#../.#.../#..##/#..##',
  '+': '...../..#../..#../#####/..#../..#../.....', '>': '#..../.#.../..#../...#./..#../.#.../#....',
  '<': '....#/...#./..#../.#.../..#../...#./....#', "'": '..#../..#../...../...../...../...../.....',
  '_': '...../...../...../...../...../...../#####', '*': '...../#.#.#/.###./#####/.###./#.#.#/.....',
  '~': '..###/..#.#/..#../..#../.##../###../.##..', '&': '.#.#./#####/#####/#####/.###./..#../.....',
  '(': '...#./..#../.#.../.#.../.#.../..#../...#.', ')': '.#.../..#../...#./...#./...#./..#../.#...',
};
const G = {};
for (const [c, f] of Object.entries(RAW)) G[c] = f.split('/');

export const limpio = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
/** Ancho en unidades de un texto a escala `k`. */
export const ancho = (t, k = 1) => { t = limpio(t); return t.length ? (t.length * 6 - 1) * k : 0; };
/** Texto en la rejilla: (x, y) arriba-izquierda; k = factor entero. Devuelve su ancho. */
export function texto(g, t, x, y, c, k = 1) {
  t = limpio(t); g.fillStyle = c;
  let cx = x;
  for (const ch of t) {
    if (ch !== ' ') {
      const gl = G[ch] || G['?'];
      for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) if (gl[r][q] === '#') g.fillRect(cx + q * k, y + r * k, k, k);
    }
    cx += 6 * k;
  }
  return ancho(t, k);
}
export const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
/** Rectangulo con las 4 esquinas cortadas 1 unidad (la silueta "pixel"). */
export const forma = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x + 1, y, w - 2, h); g.fillRect(x, y + 1, w, h - 2); };

/** Marco: sombra dura, filete noche > oro/acento > cuerpo con trama de puntos y luz rosa arriba. */
export function marco(g, x, y, w, h, acento = K.oro, cuerpo = K.navy) {
  forma(g, x + 2, y + 2, w, h, 'rgba(5,8,25,0.45)');
  forma(g, x, y, w, h, K.noche);
  forma(g, x + 1, y + 1, w - 2, h - 2, acento);
  forma(g, x + 2, y + 2, w - 4, h - 4, cuerpo);
  g.fillStyle = 'rgba(174,211,244,0.08)';                     // trama de puntos (damero)
  for (let j = 0; j < h - 4; j++) for (let i = (j & 1); i < w - 4; i += 2) g.fillRect(x + 2 + i, y + 2 + j, 1, 1);
  rect(g, x + 3, y + 3, w - 6, 1, K.rosa);                    // luz de arriba
  rect(g, x + 3, y + h - 4, w - 6, 1, K.azul);                // sombra interior de abajo
}
/** Barra de titulo: oro > rosa con transicion tramada, rombo y texto. Alto 9. */
export function barra(g, x, y, w, t, acento = K.oro) {
  rect(g, x, y, w, 9, acento);
  const ini = Math.floor(w * 0.5);
  for (let i = ini; i < w; i++) {                              // degradado a rosa con damero
    const f = (i - ini) / (w - ini);
    for (let j = 0; j < 9; j++) if (f > 0.66 || (f > 0.33 && ((i + j) & 1) === 0) || (f > 0.12 && ((i + j) & 3) === 0)) rect(g, x + i, y + j, 1, 1, K.rosa);
  }
  rect(g, x + 4, y + 2, 1, 1, K.navy); rect(g, x + 3, y + 3, 3, 1, K.navy); rect(g, x + 2, y + 4, 5, 1, K.navy);   // rombo
  rect(g, x + 3, y + 5, 3, 1, K.navy); rect(g, x + 4, y + 6, 1, 1, K.navy);
  texto(g, t, x + 10, y + 1, K.navy);
}

/**
 * Registra un widget pixel. `def`: color, nominal(P, w) [u anchas, u altas], clave(motor, w, ahora),
 * medir(P, w, motor, ahora) -> {u, v, ...}, pintar(g, u, v, m, w, motor, ahora, color) dibuja en la
 * rejilla (0,0 = esquina del marco), vivo?(ctx, x, y, P, w, m, motor, dt, ahora, alfa, color),
 * presente?/activo?/textoHueco como en base.js.
 */
export function registrarPixel(tipo, def) {
  const Pde = (s) => Math.max(2, Math.round(3 * s));
  registrarVidrio(tipo, {
    pixel: true,
    color: def.color || K.oro,
    textoHueco: def.textoHueco,
    activo: def.activo,
    presente: def.presente,
    nominal: (s, w) => { const P = Pde(s), [u, v] = def.nominal(P, w); return [u * P, v * P]; },
    clave: def.clave,
    medir(g, s, w, motor, ahora) {
      const P = Pde(s), m = def.medir(P, w, motor, ahora);
      return Object.assign(m, { P, bw: m.u * P, bh: m.v * P });
    },
    pintar(g, s, w, m, motor, ahora, color) {
      const c = lienzo(m.u, m.v), lg = c.getContext('2d');
      def.pintar(lg, m.u, m.v, m, w, motor, ahora, color);
      g.imageSmoothingEnabled = false;
      g.drawImage(c, 0, 0, m.u * m.P, m.v * m.P);
    },
    vivo: def.vivo && ((ctx, x, y, s, w, m, motor, dt, ahora, a, color) => {
      ctx.imageSmoothingEnabled = false;
      def.vivo(ctx, x, y, m.P, w, m, motor, dt, ahora, a, color);
    }),
  });
}
