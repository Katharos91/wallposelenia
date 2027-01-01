// Aparatos retro en pixel art para Flor de Noche (15-11-2026): 10 paneles decorados, cada uno con su animacion
// y 10 colores (`tema`). Uso: "modulos": ["widgets/retro.js"],
//   { "id": "w", "tipo": "pwalkman", "tema": "menta", "x": 0.7, "y": 0.7, "escala": 1 }
// Aparatos: pgameboy (reloj) · pflip (ajustes/sistema, se abre al acercar el cursor) · pwalkman (musica) ·
//   ptaco (calendario) · ptama (pomodoro) · ptele (clima) · pbusca (agenda) · pnota (nota) · pboombox (espectro) · ppila (bateria)
// Temas: crema menta rosa cielo lila grafito rojo sol uva noche
// Rendimiento: cada aparato se pinta en un lienzo MINUSCULO (1 unidad = 1 px, ~80x100) y se amplia sin suavizado.
// Solo se repinta cuando cambia su clave o su cuadro de animacion (2-8 por segundo, pixeles enteros).
import { registrarWidget, lienzo, fmt, datosJSON, dia, diasHasta } from './base.js';
import { texto, ancho, limpio } from './px.js';
import { muelle, CURVAS } from './muelle.js';
import { bateria, sisDe, climaDe, pomo, suena, p2, paletaAuto } from './rice.js';

const TEMAS = {
  crema:   { c: '#e8dcc0', d: '#b3a586', l: '#fff8e6', a: '#d05050', t: '#5a4e3a', lcd: '#b8c890', tin: '#283818' },
  menta:   { c: '#9fe0c0', d: '#62a888', l: '#d8fff0', a: '#ff7aa8', t: '#285040', lcd: '#b8c890', tin: '#283818' },
  rosa:    { c: '#ffa8c8', d: '#d06c94', l: '#ffe0ec', a: '#7df3ff', t: '#6a2848', lcd: '#f4d8e4', tin: '#5a1838' },
  cielo:   { c: '#9cc8f0', d: '#5c8cc0', l: '#e0f2ff', a: '#ffd84a', t: '#284868', lcd: '#c4e3fa', tin: '#1d2653' },
  lila:    { c: '#c0a8f0', d: '#8468c0', l: '#ece0ff', a: '#ffe08a', t: '#3a2868', lcd: '#dcd0f8', tin: '#2a1858' },
  grafito: { c: '#4a4e5a', d: '#2a2d36', l: '#747a8a', a: '#ff8a3a', t: '#e8e8ee', lcd: '#9aa890', tin: '#1a2010' },
  rojo:    { c: '#d84848', d: '#982828', l: '#ff8a80', a: '#ffe08a', t: '#fff0e0', lcd: '#b8c890', tin: '#283818' },
  sol:     { c: '#f0c040', d: '#b88a18', l: '#fff0a0', a: '#d84848', t: '#5a4008', lcd: '#b8c890', tin: '#283818' },
  uva:     { c: '#7a50b8', d: '#4a2c80', l: '#b090e8', a: '#7df3ff', t: '#f0e8ff', lcd: '#0f1433', tin: '#7df3ff' },
  noche:   { c: '#1d2653', d: '#0f1433', l: '#4e70bc', a: '#e5b85c', t: '#aed3f4', lcd: '#0f1433', tin: '#7df3ff' },
};
TEMAS.auto = { ...TEMAS.noche };          // `auto`: se sustituye por los colores de datos/paleta.json (ver paletaAuto en rice.js)
export const NOMBRES_TEMA = Object.keys(TEMAS);
const NEGRO = '#15161c', ROJO = '#ff4050', VERDE = '#58e088';
const R = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
/** Carcasa: esquinas cortadas, luz arriba-izquierda, sombra abajo-derecha. */
function caja(g, x, y, w, h, T, c = T.c) {
  R(g, x + 1, y, w - 2, h, c); R(g, x, y + 1, w, h - 2, c);
  R(g, x + 1, y, w - 2, 1, T.l); R(g, x, y + 1, 1, h - 2, T.l);
  R(g, x + 1, y + h - 1, w - 2, 1, T.d); R(g, x + w - 1, y + 1, 1, h - 2, T.d);
}
function disco(g, cx, cy, r, c) { g.fillStyle = c; for (let y = -r; y <= r; y++) { const w = Math.round(Math.sqrt(r * r - y * y)); g.fillRect(cx - w, cy + y, 2 * w + 1, 1); } }
function lcd(g, x, y, w, h, T) { R(g, x - 2, y - 2, w + 4, h + 4, NEGRO); R(g, x, y, w, h, T.lcd); }
const centro = (g, t, x, w, y, c, k = 1) => texto(g, t, x + Math.floor((w - ancho(t, k)) / 2), y, c, k);
function marquesina(g, t, x, y, w, c, f) {          // texto que corre dentro de [x, x+w)
  const an = ancho(t);
  if (an <= w) { texto(g, t, x, y, c); return; }
  g.save(); g.beginPath(); g.rect(x, y - 1, w, 9); g.clip();
  const d = (f * 2) % (an + 12);
  texto(g, t, x - d, y, c); texto(g, t, x - d + an + 12, y, c);
  g.restore();
}
const bajo = (motor) => { const au = motor.audio; if (!au || performance.now() - motor.ultimoAudio > 600) return 0; let s = 0; for (let i = 0; i < 6; i++) s += au[i] || 0; return Math.min(1, s / 6 * 1.6); };

/** def: tam [W,H] en unidades · fps(motor,w) · clave(motor,w,ahora) · pintar(g,T,w,motor,ahora,f) */
let ORDEN = 0;
const EN_ESTUDIO = window.parent !== window;
function registrarRetro(tipo, def) {
  registrarWidget(tipo, (motor, ctx, w, dt = 0.016) => {
    const s = motor.escalaWidget(w), u = Math.max(2, Math.round(3 * s)), W = motor.canvasUI.width, H = motor.canvasUI.height;
    const [gw, gh] = def.tam, bw = gw * u, bh = gh * u, T = w.tema === 'auto' ? (paletaAuto(motor) || TEMAS.auto) : TEMAS[w.tema] || TEMAS.crema, ahora = Date.now();
    const fps = def.fps ? def.fps(motor, w) : 0, f = fps ? Math.floor(performance.now() / 1000 * fps) : 0;
    const clave = `${def.clave ? def.clave(motor, w, ahora) : ''}|${w.tema}${T.v ?? ''}|${f}`;
    let k = w._r;
    if (!k) { const c = lienzo(gw + 3, gh + 3); k = w._r = { c, g: c.getContext('2d'), clave: null }; }
    if (k.clave !== clave) {
      const g = k.g;
      g.clearRect(0, 0, gw + 3, gh + 3);
      def.pintar(g, T, w, motor, ahora, f);
      g.globalCompositeOperation = 'destination-over';        // sombra dura: la silueta 2 unidades abajo-derecha
      g.globalAlpha = 0.45; g.filter = 'brightness(0)'; g.drawImage(k.c, 2, 2); g.filter = 'none'; g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      k.clave = clave;
    }
    const m = 4 * u, mu = muelle(motor, w, bw, bh, s, dt);     // guardado en un borde: sale al acercar el cursor
    const x = mu ? mu.x : Math.round(Math.max(m, Math.min(w.x * W, W - bw - m))), y = mu ? mu.y : Math.round(Math.max(m, Math.min(w.y * H, H - bh - m)));
    // --- animacion y comodidad (todo en pasos de pixel entero; "animar": false lo apaga) ---
    const t = performance.now(), quieto = w.animar === false || EN_ESTUDIO || motor.mostrarHuecos;
    if (w._t0 === undefined) w._t0 = t + (ORDEN++ % 10) * 90;                  // entrada escalonada: uno tras otro
    let dx = 0, dy = 0, alfa = 1;
    if (!quieto) {
      const e = Math.min(1, (t - w._t0) / 400);                                // 400 ms: el "rebote al clic" de end-4
      if (e < 0) { w._caja = [x, y, bw, bh]; return { x: w.x, y: w.y, w: bw / W, h: bh / H }; }
      if (e < 1 && !mu) { dy = Math.round((CURVAS.rebote(e) - 1) * 30) * u; alfa = Math.min(1, e * 3); }   // cae y rebota (curva expresiva de end-4)
      const enc = cerca(motor, w, 0);
      w._h = enc ? (w._h || 0) + dt : 0;
      if (enc) { dy -= 2 * u; if (w._h < 0.4) dx = [u, -u, u, 0][Math.floor(w._h * 10) % 4]; }                 // se levanta y da un meneo
      // comodidad: si dejas el cursor encima mas de 1,2 s se vuelve translucido para ver el arte ("asomar": false lo quita)
      const meta = enc && w._h > 1.2 && w.asomar !== false && !def.siempreVisible && !mu ? 0.22 : 1;
      w._al = (w._al ?? 1) + (meta - (w._al ?? 1)) * (1 - Math.exp(-dt * 8));
      alfa *= w._al;
    }
    const hr = new Date(ahora).getHours();
    if (w.noche !== false && (hr >= 22 || hr < 6)) alfa *= 0.82;               // de noche brilla menos
    ctx.save(); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = alfa;
    ctx.drawImage(k.c, x + dx, y + dy, (gw + 3) * u, (gh + 3) * u);
    ctx.restore();
    w._caja = [x, y, bw, bh];
    return { x: mu ? x / W : w.x, y: mu ? y / H : w.y, w: bw / W, h: bh / H };
  });
}
const cerca = (motor, w, margen) => { const b = w._caja; if (!b) return false; const mx = motor.mouse[0] * motor.canvasUI.width, my = motor.mouse[1] * motor.canvasUI.height; return mx > b[0] - margen && mx < b[0] + b[2] + margen && my > b[1] - margen && my < b[1] + b[3] + margen; };
const hora = (w, ahora) => { const d = new Date(ahora); let h = d.getHours(); if (w.formato24 === false) h = h % 12 || 12; return { d, t: `${p2(h)}:${p2(d.getMinutes())}` }; };
const DIAS = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'], MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

// 1. CONSOLA PORTATIL = reloj (los dos puntos laten y un bichito camina por la pantalla)
registrarRetro('pgameboy', {
  tam: [62, 96], fps: () => 2, clave: (m, w, ahora) => Math.floor(ahora / 60000),
  pintar(g, T, w, motor, ahora, f) {
    const h = hora(w, ahora);
    caja(g, 0, 0, 62, 96, T);
    R(g, 5, 5, 52, 44, T.d); R(g, 6, 6, 50, 42, '#3a3d4a');
    lcd(g, 11, 10, 40, 32, T);
    centro(g, f % 2 ? h.t : h.t.replace(':', ' '), 11, 40, 14, T.tin);
    centro(g, `${DIAS[h.d.getDay()]} ${h.d.getDate()}`, 11, 40, 24, T.tin);
    const px = 13 + (f % 34), py = 36 + (f % 2);                               // el bichito
    R(g, px, py, 4, 3, T.tin); R(g, px + 1, py + 3, 1, 1, T.tin); R(g, px + 3, py + 3, 1, 1, T.tin); R(g, px + 1, py + 1, 1, 1, T.lcd);
    R(g, 8, 44, 3, 1, ROJO); texto(g, 'RELOJ', 14, 51, T.t);
    R(g, 10, 68, 15, 5, NEGRO); R(g, 15, 63, 5, 15, NEGRO); R(g, 16, 69, 3, 3, '#3a3d4a');   // cruceta
    disco(g, 43, 73, 4, T.a); disco(g, 53, 66, 4, T.a); R(g, 42, 71, 2, 1, T.l); R(g, 52, 64, 2, 1, T.l);
    R(g, 22, 85, 7, 2, T.d); R(g, 33, 85, 7, 2, T.d);
    for (let i = 0; i < 4; i++) R(g, 46 + i * 3, 86, 1, 6, T.d);
  },
});

// 1b. TELEFONO CANDYBAR = reloj (traido del kit pixel de jardin-palacio, 16-11): pantallita con senal, pila, hora y fecha; teclado 3x4.
registrarRetro('pcandy', {
  tam: [48, 100], fps: () => 1, clave: (m, w, ahora) => `${Math.floor(ahora / 60000)}|${bateria()?.nivel}`,
  pintar(g, T, w, motor, ahora, f) {
    const h = hora(w, ahora), b = bateria();
    R(g, 38, 0, 3, 8, T.d);                                                        // antena
    caja(g, 0, 6, 48, 94, T);
    R(g, 18, 10, 12, 2, T.d);                                                      // auricular
    lcd(g, 5, 16, 38, 30, T);
    for (let i = 0; i < 4; i++) R(g, 8 + i * 2, 22 - i, 1, i + 1, T.tin);           // senal
    const n = b ? Math.ceil(b.nivel / 34) : 3;
    R(g, 34, 18, 7, 4, T.tin); R(g, 35, 19, 5, 2, T.lcd); for (let i = 0; i < n; i++) R(g, 35 + i * 2, 19, 1, 2, T.tin); R(g, 41, 19, 1, 2, T.tin);
    centro(g, f % 2 ? h.t : h.t.replace(':', ' '), 5, 38, 27, T.tin);
    centro(g, `${DIAS[h.d.getDay()]} ${h.d.getDate()}`, 5, 38, 37, T.tin);
    R(g, 8, 52, 11, 4, T.a); R(g, 29, 52, 11, 4, T.d);                             // teclas de llamada
    for (let fi = 0; fi < 4; fi++) for (let co = 0; co < 3; co++) { R(g, 8 + co * 12, 61 + fi * 8, 8, 5, T.l); R(g, 8 + co * 12, 65 + fi * 8, 8, 1, T.d); }
    R(g, 20, 94, 8, 1, T.d);                                                       // microfono
  },
});

// 2. TELEFONO DE TAPITA = ajustes / sistema. Cerrado muestra la hora en la pantallita; al acercar el cursor se abre.
registrarRetro('pflip', {
  siempreVisible: true, tam: [50, 104], fps: () => 8,
  clave(motor, w, ahora) {
    const quiere = w.fijo || motor.mostrarHuecos || cerca(motor, w, 60) ? 3 : 0, t = performance.now();
    if (w._ab === undefined) w._ab = quiere;
    if (w._ab !== quiere && t - (w._abt || 0) > 90) { w._ab += Math.sign(quiere - w._ab); w._abt = t; }   // un paso cada ~90 ms
    const b = bateria();
    return `${w._ab}|${Math.floor(ahora / 60000)}|${sisDe(motor, w).v}|${b?.nivel}|${b?.cargando}`;
  },
  pintar(g, T, w, motor, ahora) {
    const ab = w._ab || 0, h = hora(w, ahora), { d } = sisDe(motor, w), b = bateria();
    caja(g, 0, 54, 50, 50, T);                                                 // cuerpo con teclado
    for (let f = 0; f < 4; f++) for (let c = 0; c < 3; c++) { R(g, 7 + c * 13, 66 + f * 9, 10, 6, T.l); R(g, 7 + c * 13, 71 + f * 9, 10, 1, T.d); }
    R(g, 19, 58, 12, 5, T.a); R(g, 6, 59, 9, 3, VERDE); R(g, 35, 59, 9, 3, ROJO);
    R(g, 3, 52, 44, 4, T.d);                                                   // bisagra
    const alto = [0, 20, 38, 52][ab];
    if (ab === 0) {                                                            // tapa cerrada sobre el cuerpo
      caja(g, 0, 54, 50, 50, T); R(g, 44, 46, 2, 9, T.d);
      lcd(g, 12, 64, 26, 13, T); centro(g, h.t.replace(':', ''), 12, 26, 67, T.tin);
      disco(g, 25, 90, 4, T.d); R(g, 23, 89, 5, 1, T.l); texto(g, 'FLOR', 13, 96, T.d);
      return;
    }
    caja(g, 0, 54 - alto, 50, alto, T);                                        // tapa abierta (crece hacia arriba)
    R(g, 44, 54 - alto - 7, 2, 8, T.d);
    if (ab < 3) { R(g, 5, 54 - alto + 4, 40, alto - 8, NEGRO); return; }
    lcd(g, 4, 8, 42, 40, T);
    texto(g, 'AJUSTES', 4, 10, T.tin);
    [['CPU', d?.cpu], ['RAM', d?.ram], ['BAT', b?.nivel]].forEach(([n, v], i) => {
      const y = 20 + i * 9;
      texto(g, n, 5, y, T.tin);
      R(g, 24, y + 1, 21, 5, T.tin); R(g, 25, y + 2, 19, 3, T.lcd);
      if (typeof v === 'number') R(g, 25, y + 2, Math.round(19 * Math.min(100, v) / 100), 3, T.tin);
    });
  },
});

// 3. WALKMAN = musica (los carretes giran cuando suena; el titulo corre por la etiqueta)
registrarRetro('pwalkman', {
  tam: [86, 60], fps: (motor) => (suena(motor) ? 6 : 0),
  clave: (motor) => `${motor.cancion?.titulo}|${!!suena(motor)}`,
  pintar(g, T, w, motor, ahora, f) {
    const on = !!suena(motor), c = motor.cancion;
    caja(g, 0, 4, 86, 56, T);
    R(g, 60, 0, 3, 5, NEGRO); R(g, 61, 0, 1, 2, T.a);                          // clavija de auriculares
    R(g, 6, 9, 60, 34, NEGRO); R(g, 8, 11, 56, 30, '#2c2f3a');                 // ventana del casete
    R(g, 10, 13, 52, 9, '#f4efe2'); R(g, 10, 20, 52, 2, T.a);
    marquesina(g, c?.titulo || (on ? 'SONANDO' : 'SIN CINTA'), 12, 14, 48, NEGRO, f);
    R(g, 18, 26, 36, 12, '#15161c');
    for (const cx of [25, 47]) {                                               // carretes: 4 posiciones de los radios
      disco(g, cx, 32, 5, '#f4efe2'); disco(g, cx, 32, 2, NEGRO);
      const p = on ? f % 4 : 0, r = [[0, -4], [3, -3], [4, 0], [3, 3]][p];
      R(g, cx + r[0], 32 + r[1], 1, 1, NEGRO); R(g, cx - r[0], 32 - r[1], 1, 1, NEGRO);
    }
    R(g, 31, 30, 10, 4, '#5a3a22');
    ['<', '>', '*'].forEach((s, i) => { const x = 8 + i * 15, activo = i === 1 && on; R(g, x, 47, 12, 8, activo ? T.a : T.l); R(g, x, 54, 12, 1, T.d); texto(g, s, x + 4, 48, activo ? '#fff' : T.t); });
    for (let i = 0; i < 5; i++) R(g, 71, 12 + i * 5, 10, 2, T.d);              // rejilla y rueda de volumen
    disco(g, 76, 48, 5, T.d); R(g, 75, 44 + (on ? f % 3 : 0), 2, 2, T.l);
    R(g, 56, 47, 2, 2, on ? VERDE : T.d);
  },
});

// 4. CALENDARIO DE TACO = calendario (la esquina de la hoja se levanta de vez en cuando)
registrarRetro('ptaco', {
  tam: [58, 70], fps: () => 1,
  clave: (motor, w, ahora) => `${new Date(ahora).toDateString()}|${w.agenda === '' ? 0 : datosJSON(motor, w.agenda || 'datos/agenda.json').v}`,
  pintar(g, T, w, motor, ahora, f) {
    const d = new Date(ahora), sube = f % 6 === 0;
    const ev = ((w.agenda === '' ? null : datosJSON(motor, w.agenda || 'datos/agenda.json').valor)?.eventos || []).filter((e) => !e.hecha && dia(e.fecha) && diasHasta(dia(e.fecha), ahora) >= 0)
      .sort((p, q) => dia(p.fecha) - dia(q.fecha))[0];
    R(g, 3, 8, 54, 62, T.d); R(g, 1, 6, 54, 62, '#d8d0bc');                    // hojas de debajo
    R(g, 0, 4, 54, 62, '#fbf6e8');
    R(g, 0, 4, 54, 14, T.a); centro(g, `${MESES[d.getMonth()]} ${d.getFullYear()}`, 0, 54, 8, '#fff');
    for (const x of [12, 40]) { R(g, x, 0, 3, 8, '#8a8f98'); R(g, x, 0, 3, 1, '#d8dce4'); }
    centro(g, String(d.getDate()), 0, 54, 22, NEGRO, 3);
    centro(g, DIAS[d.getDay()], 0, 54, 46, T.a);
    if (ev) marquesina(g, `${diasHasta(dia(ev.fecha), ahora) === 0 ? 'HOY' : diasHasta(dia(ev.fecha), ahora) + 'D'} ${limpio(ev.titulo)}`, 3, 56, 48, '#6a6258', f);
    else centro(g, 'LIBRE', 0, 54, 56, '#a8a090');
    const k = sube ? 9 : 5;                                                    // esquina doblada
    g.fillStyle = '#d8d0bc'; for (let i = 0; i < k; i++) g.fillRect(54 - k + i, 66 - i - 1, k - i, 1);
    g.clearRect(54 - k, 66, k, 0);
  },
});

// 5. MASCOTA VIRTUAL = pomodoro (salta en foco, duerme en descanso)
registrarRetro('ptama', {
  tam: [56, 66], fps: () => 2, clave: (motor, w, ahora) => Math.floor(ahora / 1000),
  pintar(g, T, w, motor, ahora, f) {
    const p = pomo(motor, w, ahora), seg = Math.ceil(p.resto / 1000);
    const filas = [16, 26, 34, 40, 44, 48, 50, 52, 54, 54, 56, 56, 56, 56, 56, 56, 56, 54, 54, 52, 50, 48, 44, 40, 34, 26, 16];   // huevo
    filas.forEach((an, i) => { const y = Math.round(i * 66 / filas.length), h = Math.ceil(66 / filas.length); R(g, 28 - an / 2, y, an, h, T.c); R(g, 28 - an / 2, y, 2, h, T.l); R(g, 28 + an / 2 - 2, y, 2, h, T.d); });
    lcd(g, 11, 16, 34, 28, T);
    const y0 = 20 + (p.enFoco && f % 2 ? -2 : 0);
    if (p.enFoco) { R(g, 23, y0, 10, 8, T.tin); R(g, 25, y0 + 2, 2, 2, T.lcd); R(g, 29, y0 + 2, 2, 2, T.lcd); R(g, 24, y0 + 8, 2, 2, T.tin); R(g, 30, y0 + 8, 2, 2, T.tin); R(g, 21, y0 + 3, 2, 2, T.tin); R(g, 33, y0 + 3, 2, 2, T.tin); }
    else { R(g, 22, 25, 12, 6, T.tin); R(g, 24, 28, 3, 1, T.lcd); R(g, 29, 28, 3, 1, T.lcd); texto(g, f % 2 ? 'Z' : ' Z', 34, 17, T.tin); }
    centro(g, `${p2(Math.floor(seg / 60))}:${p2(seg % 60)}`, 11, 34, 35, T.tin);
    centro(g, p.enFoco ? 'FOCO' : 'PAUSA', 0, 56, 6, T.t);
    for (const x of [16, 28, 40]) { disco(g, x, 53, 3, T.a); R(g, x - 1, 51, 2, 1, T.l); }
  },
});

// 6. TELE DE TUBO = clima (lluvia que cae, sol que late; sin dato muestra nieve de estatica)
const ICONO = (g, cod, x, y, f, c) => {
  if (cod <= 0) { disco(g, x + 6, y + 6, 4, c); const r = f % 2 ? 7 : 6; for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) R(g, x + 6 + dx * r, y + 6 + dy * r, 1, 1, c); }
  else { R(g, x + 2, y + 5, 10, 4, c); R(g, x + 4, y + 3, 6, 2, c); R(g, x + 1, y + 7, 12, 2, c);
    if (cod > 48 && cod < 90) for (let i = 0; i < 3; i++) R(g, x + 3 + i * 4, y + 10 + ((f + i) % 3), 1, 2, c);
    if (cod >= 95) { R(g, x + 6, y + 10, 2, 2, c); R(g, x + 5, y + 12, 2, 2, c); } }
};
registrarRetro('ptele', {
  tam: [78, 76], fps: () => 4, clave: (motor, w) => `${climaDe(w)?.v}|${w.activo}`,
  pintar(g, T, w, motor, ahora, f) {
    const d = climaDe(w)?.d;
    R(g, 30, 0, 1, 12, '#8a8f98'); R(g, 31, 1, 1, 2, '#8a8f98'); for (let i = 0; i < 10; i++) { R(g, 30 - i, 11 - i, 1, 1, '#8a8f98'); R(g, 31 + i, 11 - i, 1, 1, '#8a8f98'); }
    caja(g, 0, 12, 78, 58, T); R(g, 8, 70, 6, 4, T.d); R(g, 64, 70, 6, 4, T.d);
    R(g, 5, 17, 52, 48, NEGRO); R(g, 7, 19, 48, 44, d ? T.lcd : '#3a3d4a');
    if (d) {
      centro(g, String(Math.round(d.temp)), 8, 26, 24, T.tin, 2); texto(g, "'", 32, 23, T.tin, 2);
      ICONO(g, d.cod, 39, 23, f, T.tin);
      marquesina(g, limpio(w.ciudad || 'CLIMA'), 9, 44, 44, T.tin, f);
      texto(g, `ST ${Math.round(d.sens)}`, 9, 53, T.tin);
    } else {
      for (let i = 0; i < 90; i++) { const n = (i * 7919 + f * 104729) % 2112; R(g, 7 + (n % 48), 19 + Math.floor(n / 48), 2, 1, i % 3 ? '#9a9da8' : '#f4f4f8'); }
      R(g, 10, 36, 42, 11, NEGRO); centro(g, w.activo ? 'SIN RED' : 'APAGADO', 7, 48, 38, '#f4f4f8');
    }
    for (let y = 19; y < 63; y += 2) { g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(7, y, 48, 1); }       // lineas del tubo
    disco(g, 67, 25, 4, T.d); R(g, 66, 21, 2, 3, T.l); disco(g, 67, 38, 4, T.d); R(g, 69, 37, 2, 2, T.l);
    for (let i = 0; i < 6; i++) R(g, 62, 47 + i * 3, 11, 1, T.d);
    R(g, 62, 66, 2, 2, d ? VERDE : ROJO);
  },
});

// 7. BUSCA = agenda (el proximo evento corre por la pantalla; la luz parpadea si es hoy o manana)
registrarRetro('pbusca', {
  tam: [84, 42], fps: () => 4, clave: (motor, w, ahora) => `${datosJSON(motor, w.fuente || 'datos/agenda.json').v}|${new Date(ahora).toDateString()}`,
  pintar(g, T, w, motor, ahora, f) {
    const ev = (datosJSON(motor, w.fuente || 'datos/agenda.json').valor?.eventos || []).filter((e) => !e.hecha && dia(e.fecha)).map((e) => ({ ...e, n: diasHasta(dia(e.fecha), ahora) }))
      .filter((e) => e.n >= 0).sort((p, q) => p.n - q.n);
    caja(g, 0, 4, 84, 38, T); R(g, 20, 0, 44, 5, T.d); R(g, 22, 1, 40, 1, T.l);     // pinza del cinturon
    lcd(g, 7, 11, 58, 20, T);
    const e = ev[0];
    texto(g, e ? (e.n === 0 ? 'HOY' : e.n === 1 ? 'MANANA' : `EN ${e.n} DIAS`) : 'AGENDA', 9, 12, T.tin);
    marquesina(g, e ? limpio(e.titulo) : 'NADA PENDIENTE', 9, 22, 54, T.tin, f);
    if (ev.length > 1) texto(g, `+${ev.length - 1}`, 54, 12, T.tin);
    const urge = e && e.n <= 1;
    R(g, 71, 12, 6, 6, NEGRO); R(g, 72, 13, 4, 4, urge && f % 2 ? ROJO : urge ? '#7a1820' : T.d);
    R(g, 71, 23, 6, 8, T.a); R(g, 71, 30, 6, 1, T.d);
    for (let i = 0; i < 5; i++) R(g, 9 + i * 4, 35, 2, 3, T.d);
    texto(g, 'BEEP', 34, 34, T.d);
  },
});

// 8. NOTA ADHESIVA con chincheta = nota (sin animacion: cero coste)
registrarRetro('pnota', {
  tam: [72, 66], clave: (motor, w, ahora) => `${w.texto}|${w.texto ? 0 : datosJSON(motor, w.fuente || 'datos/frases.json', 300000).v}|${new Date(ahora).toDateString()}`,
  pintar(g, T, w, motor, ahora) {
    let txt = w.texto;
    if (!txt) { const l = datosJSON(motor, w.fuente || 'datos/frases.json', 300000).valor?.frases; const fr = Array.isArray(l) && l.length ? l[Math.floor(ahora / 864e5) % l.length] : 'Un paso cada dia'; txt = typeof fr === 'string' ? fr : fr.texto; }
    R(g, 0, 5, 72, 61, T.c); R(g, 0, 5, 72, 2, T.l); R(g, 0, 64, 72, 2, T.d);
    g.fillStyle = T.d; for (let i = 0; i < 8; i++) g.fillRect(72 - 8 + i, 66 - i - 1, 8 - i, 1);
    g.clearRect(72 - 3, 63, 3, 3);
    disco(g, 36, 5, 4, T.a); R(g, 34, 3, 2, 2, '#fff'); R(g, 36, 9, 1, 3, '#8a8f98');
    const lin = []; let act = '';
    for (const pal of limpio(txt).split(/\s+/)) { if (act && (act + ' ' + pal).length > 11) { lin.push(act); act = pal; } else act = act ? act + ' ' + pal : pal; }
    lin.push(act);
    lin.slice(0, 5).forEach((l, i) => texto(g, l.slice(0, 11), 4, 15 + i * 10, T.t));
  },
});

// 9. RADIOCASETE = espectro (los conos laten con los graves; barras en el centro)
registrarRetro('pboombox', {
  tam: [112, 64], fps: (motor) => (suena(motor) ? 8 : 0), clave: (motor) => `${!!suena(motor)}`,
  pintar(g, T, w, motor, ahora, f) {
    const on = !!suena(motor), b = bajo(motor), au = on && motor.audio ? motor.audio : null;
    R(g, 16, 0, 80, 3, T.d); R(g, 16, 0, 3, 12, T.d); R(g, 93, 0, 3, 12, T.d);       // asa
    caja(g, 0, 10, 112, 54, T);
    for (const cx of [20, 92]) { disco(g, cx, 40, 15, NEGRO); disco(g, cx, 40, 13, '#3a3d4a'); disco(g, cx, 40, 6 + Math.round(b * 5), T.a); disco(g, cx, 40, 2, NEGRO); }
    lcd(g, 40, 16, 32, 18, T);
    for (let i = 0; i < 8; i++) { const v = au ? Math.min(1, (au[Math.floor(Math.pow(i / 8, 1.6) * au.length * 0.8)] || 0) * 1.6) : 0.08, h = Math.max(1, Math.round(v * 16)); R(g, 41 + i * 4, 33 - h, 3, h, T.tin); }
    R(g, 40, 40, 32, 14, NEGRO); disco(g, 48, 47, 3, '#f4efe2'); disco(g, 64, 47, 3, '#f4efe2'); R(g, 48 + (on ? f % 2 : 0), 46, 1, 1, NEGRO); R(g, 64 + (on ? f % 2 : 0), 46, 1, 1, NEGRO);
    for (let i = 0; i < 4; i++) R(g, 41 + i * 8, 57, 6, 4, i === 1 && on ? T.a : T.l);
    R(g, 76, 14, 2, 2, on ? VERDE : T.d);
  },
});

// 10. PILA = bateria (burbujas que suben al cargar; parpadea en rojo si esta baja)
registrarRetro('ppila', {
  tam: [36, 72], fps: () => { const b = bateria(); return b && (b.cargando || b.nivel <= 20) ? 4 : 0; }, clave: () => { const b = bateria(); return `${b?.nivel}|${b?.cargando}`; },
  pintar(g, T, w, motor, ahora, f) {
    const b = bateria(), n = b ? b.nivel : 0, baja = b && n <= 20 && !b.cargando;
    R(g, 12, 0, 12, 5, '#b8bcc8'); R(g, 13, 0, 10, 1, '#f0f2f8');
    caja(g, 0, 4, 36, 68, T);
    R(g, 5, 10, 26, 44, NEGRO); R(g, 6, 11, 24, 42, '#22252e');
    const h = Math.round(42 * n / 100), col = baja ? (f % 2 ? ROJO : '#7a1820') : b?.cargando ? VERDE : T.a;
    R(g, 6, 53 - h, 24, h, col); if (h > 2) R(g, 6, 53 - h, 24, 1, '#ffffff66');
    if (b?.cargando) for (let i = 0; i < 4; i++) { const y = 52 - ((f * 2 + i * 11) % Math.max(4, h)); if (y > 53 - h) R(g, 9 + i * 6, y, 2, 2, '#ffffffaa'); }
    R(g, 7, 12, 2, 40, 'rgba(255,255,255,0.18)');
    centro(g, b ? `${n}%` : '--', 0, 36, 59, T.t);
    if (b?.cargando) { R(g, 28, 58, 3, 3, VERDE); }
  },
});
