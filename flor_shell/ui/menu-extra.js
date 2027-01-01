/* Comodidades del menú rápido (24-11-2026). Se carga ANTES del script de menu.html y usa sus funciones (inv, norm, buscar, esc, estado, refrescar, pintar, est, VENTANAS, FONDOS)
   cuando se llaman, no al cargar. Prefijos nuevos:  +  notas y recordatorios · ~  favoritos y proyectos · &  colocar la ventana de antes · #  escenas.
   Y `=` ahora también convierte unidades y monedas, hace porcentajes, fechas y funciones (sqrt, sin, log…). Los datos los guarda Rust en %LOCALAPPDATA%\FlorDeNoche. */
window.EXTRA = (() => {
  'use strict';
  const PREFIJOS = '+~&#';
  const TITULO = { '+': 'Notas', '~': 'Favoritos', '&': 'Colocar ventana', '#': 'Escenas' };
  let NOTAS = [], FAVS = [], ESCENAS = [];
  const num = (n, d = 6) => Number(n).toLocaleString('es', { maximumFractionDigits: d });
  const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ICONO = { nota: '\uE70B', check: '\uE73E', mas: '\uE710', carpeta: '\uE8B7', ventana: '\uE7C4', calc: '\uE8EF', escena: '\uE713', reloj: '\uE916' };

  async function cargar() {
    try { [NOTAS, FAVS, ESCENAS] = await Promise.all([inv('notas_leer'), inv('favoritos_leer'), inv('escenas_leer')]); } catch (e) {}
  }

  /* ================= = calculadora ampliada ================= */
  const U = {                                           // [categoria, factor a la unidad base]; temperatura aparte
    mm: ['l', 0.001], cm: ['l', 0.01], m: ['l', 1], km: ['l', 1000], in: ['l', 0.0254], ft: ['l', 0.3048], yd: ['l', 0.9144], mi: ['l', 1609.344],
    mg: ['m', 1e-6], g: ['m', 0.001], kg: ['m', 1], t: ['m', 1000], lb: ['m', 0.45359237], oz: ['m', 0.028349523125],
    ml: ['v', 0.001], cl: ['v', 0.01], l: ['v', 1], gal: ['v', 3.785411784],
    cm2: ['a', 1e-4], m2: ['a', 1], ha: ['a', 1e4], km2: ['a', 1e6], ft2: ['a', 0.09290304], acre: ['a', 4046.8564224],
    'm/s': ['s', 1], 'km/h': ['s', 1 / 3.6], mph: ['s', 0.44704], kn: ['s', 0.514444],
    ms: ['t', 0.001], s: ['t', 1], min: ['t', 60], h: ['t', 3600], d: ['t', 86400], sem: ['t', 604800],
    b: ['d', 1], kb: ['d', 1e3], mb: ['d', 1e6], gb: ['d', 1e9], tb: ['d', 1e12], kib: ['d', 1024], mib: ['d', 1048576], gib: ['d', 1073741824], tib: ['d', 1099511627776],
    c: ['T', 0], f: ['T', 0], k: ['T', 0],
  };
  const ALIAS = { milimetro: 'mm', milimetros: 'mm', centimetro: 'cm', centimetros: 'cm', metro: 'm', metros: 'm', kilometro: 'km', kilometros: 'km', pulgada: 'in', pulgadas: 'in', inch: 'in', '"': 'in',
    pie: 'ft', pies: 'ft', yarda: 'yd', yardas: 'yd', milla: 'mi', millas: 'mi', gramo: 'g', gramos: 'g', kilo: 'kg', kilos: 'kg', kilogramo: 'kg', kilogramos: 'kg', tonelada: 't', toneladas: 't', libra: 'lb', libras: 'lb', onza: 'oz', onzas: 'oz',
    mililitro: 'ml', mililitros: 'ml', litro: 'l', litros: 'l', galon: 'gal', galones: 'gal', hectarea: 'ha', hectareas: 'ha', acres: 'acre', metros2: 'm2', 'm²': 'm2', 'km²': 'km2', 'cm²': 'cm2',
    nudo: 'kn', nudos: 'kn', kmh: 'km/h', milisegundo: 'ms', milisegundos: 'ms', segundo: 's', segundos: 's', seg: 's', minuto: 'min', minutos: 'min', hora: 'h', horas: 'h', dia: 'd', dias: 'd', semana: 'sem', semanas: 'sem',
    byte: 'b', bytes: 'b', celsius: 'c', '°c': 'c', centigrados: 'c', fahrenheit: 'f', '°f': 'f', kelvin: 'k', '°k': 'k', '°': 'c' };
  const NOMBRE_U = { l: 'm', v: 'l', a: 'm²', s: 'm/s', t: 's', d: 'B', m: 'kg' };
  const unidad = (t) => { t = sinTildes(t.trim()); const c = ALIAS[t] || t; return U[c] ? c : (U[c.replace(/s$/, '')] ? c.replace(/s$/, '') : null); };
  const aTemp = (v, de, a) => { const k = de === 'c' ? v + 273.15 : de === 'f' ? (v - 32) * 5 / 9 + 273.15 : v; return a === 'c' ? k - 273.15 : a === 'f' ? (k - 273.15) * 9 / 5 + 32 : k; };
  const MONEDA = { dolar: 'USD', dolares: 'USD', euro: 'EUR', euros: 'EUR', libras: null };
  const codigoMoneda = (t) => { t = sinTildes(t.trim()); return MONEDA[t] || (/^[a-z]{3}$/.test(t) && !U[t] ? t.toUpperCase() : null); };

  /* tasas de cambio: una sola consulta pública (open.er-api.com, sin clave ni datos tuyos), guardada 12 h */
  let tasas = (() => { try { return JSON.parse(localStorage.getItem('ptrp.tasas')) || null; } catch (e) { return null; } })(), consultando = false, fallo = false;
  function pedirTasas() {
    if (consultando || (tasas && Date.now() - tasas.t < 12 * 3600e3)) return;
    consultando = true; fallo = false;
    fetch('https://open.er-api.com/v6/latest/USD').then((r) => r.json()).then((j) => {
      if (j && j.rates) { tasas = { t: Date.now(), r: j.rates }; try { localStorage.setItem('ptrp.tasas', JSON.stringify(tasas)); } catch (e) {} } else fallo = true;
    }).catch(() => { fallo = true; }).finally(() => { consultando = false; if (/^\s*=/.test(document.getElementById('q')?.value || '') && typeof pintar === 'function') pintar(); });
  }

  const N = '(-?(?:\\d+[.,]?\\d*|[.,]\\d+))';
  const aNum = (s) => parseFloat(String(s).replace(',', '.'));
  const FN = { sqrt: 'Math.sqrt', raiz: 'Math.sqrt', sin: 'Math.sin', cos: 'Math.cos', tan: 'Math.tan', asin: 'Math.asin', acos: 'Math.acos', atan: 'Math.atan', log: 'Math.log10', ln: 'Math.log', abs: 'Math.abs', round: 'Math.round', floor: 'Math.floor', ceil: 'Math.ceil', pi: 'Math.PI', e: 'Math.E' };
  /** Aritmetica con funciones: solo cifras, operadores y los nombres de FN (nada más pasa), así que no hay nada que ejecutar aparte de matemáticas. */
  function evaluar(s) {
    let e = sinTildes(s).replace(/,/g, '.').replace(/\^/g, '**').replace(/×/g, '*').replace(/÷/g, '/').replace(/(\d+(?:\.\d+)?)\s*°/g, '($1*pi/180)').trim();
    if (!e) return null;
    const resto = e.replace(/\b([a-z]+)\b/g, (m) => (FN[m] ? '' : '#'));
    if (resto.includes('#') || !/^[\d\s.+\-*/%(),]*$/.test(resto.replace(/\*\*/g, '*'))) return null;
    e = e.replace(/\b([a-z]+)\b/g, (m) => FN[m]);
    try { const v = Function(`"use strict";return (${e})`)(); return Number.isFinite(v) ? +v.toPrecision(12) : null; } catch (er) { return null; }
  }
  const FECHA = (d) => d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const diaDe = (d, m, a) => { const h = new Date(); h.setHours(0, 0, 0, 0); let f = new Date(a ? (a < 100 ? 2000 + a : a) : h.getFullYear(), m - 1, d); if (!a && f < h) f = new Date(h.getFullYear() + 1, m - 1, d); return f; };

  /** Devuelve {n, sub, v} o null. */
  function calcular2(s) {
    const t = sinTildes(s).trim(); let m;
    if (!t) return null;
    // fechas: hoy + 30 dias · dias hasta 25/12 · dias entre 1/1 y 1/3
    if ((m = t.match(/^hoy\s*([+-])\s*(\d+)\s*(dias?|semanas?|meses|mes|anos?)$/))) {
      const f = new Date(), k = +m[2] * (m[1] === '-' ? -1 : 1); if (/^dia/.test(m[3])) f.setDate(f.getDate() + k); else if (/^sem/.test(m[3])) f.setDate(f.getDate() + 7 * k); else if (/^mes/.test(m[3])) f.setMonth(f.getMonth() + k); else f.setFullYear(f.getFullYear() + k);
      return { n: FECHA(f), sub: 'Enter copia la fecha', v: f.toLocaleDateString('es') };
    }
    if ((m = t.match(/^dias?\s+hasta\s+(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/))) {
      const h = new Date(); h.setHours(0, 0, 0, 0); const d = Math.round((diaDe(+m[1], +m[2], m[3] ? +m[3] : 0) - h) / 864e5); return { n: `${num(d)} día${d === 1 ? '' : 's'}`, sub: `hasta el ${FECHA(diaDe(+m[1], +m[2], m[3] ? +m[3] : 0))}`, v: String(d) };
    }
    if ((m = t.match(/^dias?\s+entre\s+(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\s+y\s+(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/))) {
      const a = diaDe(+m[1], +m[2], m[3] ? +m[3] : 0), b = diaDe(+m[4], +m[5], m[6] ? +m[6] : 0), d = Math.round((b - a) / 864e5); return { n: `${num(d)} día${Math.abs(d) === 1 ? '' : 's'}`, sub: 'entre las dos fechas', v: String(d) };
    }
    // porcentajes: 15% de 200 · 200 + 15% · 200 - 15%
    if ((m = t.match(new RegExp(`^${N}\\s*%\\s*de\\s*${N}$`)))) { const v = aNum(m[1]) * aNum(m[2]) / 100; return { n: num(v), sub: `${m[1]} % de ${m[2]}`, v: String(+v.toPrecision(12)) }; }
    if ((m = t.match(new RegExp(`^${N}\\s*([+-])\\s*${N}\\s*%$`)))) { const b = aNum(m[1]), p = aNum(m[3]), v = b + (m[2] === '-' ? -1 : 1) * b * p / 100; return { n: num(v), sub: `${m[1]} ${m[2]} ${m[3]} %`, v: String(+v.toPrecision(12)) }; }
    // sistemas de numeracion: 255 en hex · 0xff en dec · 1010 en bin (el numero se lee en decimal salvo 0x / 0b)
    if ((m = t.match(/^(0x[0-9a-f]+|0b[01]+|\d+)\s+(?:en|a|to)\s+(hex|bin|oct|dec)$/))) {
      const v = Number(m[1]), r = { hex: '0x' + v.toString(16).toUpperCase(), bin: '0b' + v.toString(2), oct: '0o' + v.toString(8), dec: String(v) }[m[2]];
      if (Number.isFinite(v)) return { n: r, sub: `${m[1]} en ${m[2]}`, v: r };
    }
    // unidades y monedas: 5 km en mi · 100 usd en cop · 20 c en f
    if ((m = s.trim().match(new RegExp(`^${N}\\s*([^\\s\\d][^\\s]*?)\\s+(?:en|a|to|in|->|→)\\s+(\\S+)$`, 'i')))) {
      const v = aNum(m[1]), de = unidad(m[2]), a = unidad(m[3]);
      if (de && a) {
        if (U[de][0] !== U[a][0]) return { n: 'No se pueden convertir', sub: `«${m[2]}» y «${m[3]}» miden cosas distintas` };
        const r = U[de][0] === 'T' ? aTemp(v, de, a) : v * U[de][1] / U[a][1];
        const txt = `${num(r, 6)} ${m[3]}`; return { n: txt, sub: `${num(v)} ${m[2]} → ${m[3]}`, v: String(+r.toPrecision(10)) };
      }
      const cd = codigoMoneda(m[2]), ca = codigoMoneda(m[3]);
      if (cd && ca) {
        pedirTasas();
        if (!tasas) return { n: fallo ? 'No pude consultar las tasas' : 'Consultando tasas de cambio…', sub: fallo ? 'Hace falta internet la primera vez' : 'Un momento', v: null };
        const r = tasas.r; if (!r[cd] || !r[ca]) return { n: 'Moneda desconocida', sub: `${!r[cd] ? cd : ca} no está en las tasas` };
        const res = v / r[cd] * r[ca];
        return { n: `${num(res, 2)} ${ca}`, sub: `${num(v)} ${cd} → ${ca} · tasas de hace ${hace(Date.now() - tasas.t)}`, v: String(+res.toFixed(2)) };
      }
    }
    const v = evaluar(s);
    return v === null ? null : { n: `= ${num(v, 12)}`, sub: 'Enter copia el resultado', v: String(v) };
  }
  function filaCalc(resto) {
    const r = calcular2(resto);
    if (r) return { t: 'calc', i: ICONO.calc, n: r.n.startsWith('=') ? r.n : '= ' + r.n, sub: r.sub, v: r.v };
    return { t: 'calc', v: null, i: ICONO.calc, n: 'Escribe una cuenta o una conversión', sub: '= 5 km en mi · = 100 usd en cop · = 15% de 200 · = hoy + 30 dias · = sqrt(2) · = 255 en hex' };
  }

  /* ================= + notas y recordatorios ================= */
  const DIAS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  /** «llamar a Ana en 30 min» · «pagar luz mañana a las 9» · «reunión el lunes 8:30» → { texto, cuando (ms) | null } */
  function parseCuando(entrada) {
    let texto = entrada.trim(), cuando = null, m;
    const quita = (re) => { texto = texto.replace(re, ' ').replace(/\s{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim(); };
    const ahora = new Date();
    const hora = (str) => {                                      // «9», «9:30», «9 pm», «18h»
      const h = str.match(/(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i); if (!h) return null;
      let hh = +h[1], mm = h[2] ? +h[2] : 0; const ap = (h[3] || '').toLowerCase();
      if (ap.startsWith('p') && hh < 12) hh += 12; if (ap.startsWith('a') && hh === 12) hh = 0;
      return hh < 24 && mm < 60 ? [hh, mm] : null;
    };
    if ((m = texto.match(/\ben\s+(\d+(?:[.,]\d+)?)\s*(minutos?|min|m|horas?|h|d[ií]as?|d|semanas?)\b/i))) {
      const n = parseFloat(m[1].replace(',', '.')), u = sinTildes(m[2])[0] === 'm' ? 60e3 : sinTildes(m[2])[0] === 'h' ? 3600e3 : sinTildes(m[2])[0] === 'd' ? 864e5 : 7 * 864e5;
      cuando = Date.now() + n * u; quita(m[0]); return { texto, cuando };
    }
    let dia = null;
    if ((m = texto.match(/\b(pasado\s+ma[ñn]ana)\b/i))) { dia = 2; quita(m[0]); }
    else if ((m = texto.match(/\b(ma[ñn]ana)\b/i))) { dia = 1; quita(m[0]); }
    else if ((m = texto.match(/\b(hoy)\b/i))) { dia = 0; quita(m[0]); }
    else if ((m = texto.match(/\b(?:el\s+)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i))) {
      const k = DIAS[sinTildes(m[1])]; dia = (k - ahora.getDay() + 7) % 7 || 7; quita(m[0]);
    }
    let hm = null;
    if ((m = texto.match(/\b(?:a\s+las?|@)\s*(\d{1,2}(?:[:.h]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?)/i)) || (m = texto.match(/\b(\d{1,2}[:.h]\d{2}\s*(?:am|pm)?)\b/i))) { hm = hora(m[1]); if (hm) quita(m[0]); }
    if (dia === null && !hm) return { texto, cuando: null };
    const f = new Date(ahora); f.setSeconds(0, 0);
    if (dia !== null) f.setDate(f.getDate() + dia);
    if (hm) f.setHours(hm[0], hm[1]); else if (dia !== null) f.setHours(9, 0);
    if (dia === null && f <= ahora) f.setDate(f.getDate() + 1);     // «a las 8» ya pasado hoy = mañana
    if (f <= ahora) return { texto, cuando: null };
    return { texto, cuando: f.getTime() };
  }
  const cuandoTxt = (ms) => new Date(ms).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function filasNotas(resto, q) {
    const filas = [];
    if (resto) { const p = parseCuando(resto); filas.push({ x: 'nota_nueva', i: ICONO.mas, n: `Añadir: ${p.texto || resto}`, sub: p.cuando ? `Aviso: ${cuandoTxt(p.cuando)}` : 'Nota sin aviso · añade «en 30 min», «mañana 9:00» o «el lunes a las 8» para que te avise', texto: p.texto || resto, aviso: p.cuando }); }
    const lista = [...NOTAS].sort((a, b) => (a.hecha === b.hecha ? 0 : a.hecha ? 1 : -1) || (a.aviso || Infinity) - (b.aviso || Infinity) || b.creada - a.creada);
    for (const n of buscar(lista, (x) => x.texto, q)) {
      filas.push({ x: 'nota', id: n.id, i: n.hecha ? ICONO.check : n.aviso ? ICONO.reloj : ICONO.nota, n: n.texto, hecha: n.hecha,
        sub: n.hecha ? 'hecha · Enter la reabre · Mayús+Enter la borra' : `${n.aviso ? `⏰ ${cuandoTxt(n.aviso)}${n.avisada ? ' (ya avisada)' : ''}` : 'sin aviso'} · Enter la marca hecha · Mayús+Enter la borra` });
    }
    if (!resto && !NOTAS.length) filas.push({ t: 'nada', i: ICONO.nota, n: 'Sin notas', sub: 'Escribe + comprar pilas · + llamar a Ana en 30 min · + pagar luz mañana 9:00' });
    return filas;
  }

  /* ================= ~ favoritos y proyectos ================= */
  const nombreDe = (ruta) => ruta.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ruta;
  function filasFavs(resto, q) {
    const filas = [];
    if (resto.startsWith('+')) { const ruta = resto.slice(1).trim().replace(/^"|"$/g, ''); filas.push({ x: 'fav_add', ruta, i: ICONO.mas, n: ruta ? `Añadir favorito: ${ruta}` : 'Escribe la ruta: ~ +C:\\mis\\carpeta', sub: ruta ? `Se llamará «${nombreDe(ruta)}»` : '' }); return filas; }
    if (resto.startsWith('-')) {
      const nom = norm(resto.slice(1).trim()); return buscar(FAVS, (f) => f.nombre, nom).map((f) => ({ x: 'fav_del', ruta: f.ruta, i: '\uE74D', n: `Quitar «${f.nombre}»`, sub: f.ruta }));
    }
    for (const f of buscar(FAVS, (f) => `${f.nombre} ${f.ruta}`, q)) filas.push({ x: 'fav', ruta: f.ruta, i: ICONO.carpeta, n: f.nombre, sub: f.ruta });
    filas.push({ t: 'nada', i: ICONO.carpeta, n: 'Enter explorador · Mayús+Enter terminal · Alt+Enter VS Code', sub: '~ +ruta añade un favorito · ~ -nombre lo quita' });
    return filas;
  }

  /* ================= & colocar la ventana de antes ================= */
  const COLOCAR = [['izq', 'Mitad izquierda'], ['der', 'Mitad derecha'], ['arriba', 'Mitad de arriba'], ['abajo', 'Mitad de abajo'], ['esq_si', 'Esquina superior izquierda'], ['esq_sd', 'Esquina superior derecha'],
    ['esq_ii', 'Esquina inferior izquierda'], ['esq_id', 'Esquina inferior derecha'], ['centro', 'Centrar'], ['max', 'Maximizar'], ['restaurar', 'Restaurar'], ['minimizar', 'Minimizar'], ['otro_monitor', 'Pasar al otro monitor']];
  function filasColocar(q) {
    const objetivo = (typeof VENTANAS !== 'undefined' && VENTANAS[0]) || null;
    if (!objetivo) return [{ t: 'nada', i: ICONO.ventana, n: 'No hay ninguna ventana que colocar', sub: '' }];
    return buscar(COLOCAR, ([, n]) => n, q).map(([a, n]) => ({ x: 'win', hwnd: objetivo[0], accion: a, i: ICONO.ventana, n, sub: `Ventana: ${objetivo[1].slice(0, 70)}` }));
  }

  /* ================= # escenas ================= */
  const resumenEscena = (e) => e.descripcion || [e.fondo && `fondo ${e.fondo}`, e.brillo != null && `brillo ${e.brillo} %`, e.volumen != null && `volumen ${e.volumen} %`, e.dnd != null && (e.dnd ? 'sin avisos' : 'con avisos'), e.cafeina && 'pantalla encendida', e.barra === false && 'sin barra', e.apps && `${e.apps.length} app${e.apps.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  function filasEscenas(resto, q) {
    const g = resto.match(/^guardar\s+(.+)$/i), b = resto.match(/^borrar\s+(.+)$/i);
    if (g) return [{ x: 'escena_guardar', nombre: g[1].trim(), i: ICONO.mas, n: `Guardar cómo está todo ahora como «${g[1].trim()}»`, sub: 'Fondo, brillo, volumen, sin avisos, cafeína, ahorro y barra' }];
    if (b) return buscar(ESCENAS, (e) => e.nombre, norm(b[1])).map((e) => ({ x: 'escena_borrar', nombre: e.nombre, i: '\uE74D', n: `Borrar la escena «${e.nombre}»`, sub: resumenEscena(e) }));
    const filas = buscar(ESCENAS, (e) => e.nombre, q).map((e) => ({ x: 'escena', escena: e, i: ICONO.escena, n: e.nombre, sub: resumenEscena(e) }));
    filas.push({ t: 'nada', i: ICONO.escena, n: '# guardar nombre  ·  # borrar nombre', sub: 'Guarda cómo tienes todo ahora; las apps de cada escena se editan en escenas.json' });
    return filas;
  }
  async function aplicarEscena(e) {
    const quiere = [['ahorro', 2], ['cafeina', 4], ['dnd', 5], ['barra', 6]];
    for (const [k, i] of quiere) if (e[k] != null && !!est[i] !== !!e[k]) await inv('control', { accion: k });     // las ordenes del menu alternan: solo se pulsa si hay que cambiar
    if (e.fondo && FONDOS.includes(e.fondo) && est[0] !== e.fondo) await inv('cambiar_fondo', { nombre: e.fondo });
    if (e.brillo != null) await inv('brillo', { valor: e.brillo }).catch(() => {});
    if (e.volumen != null) await inv('sonido', { volumen: e.volumen / 100, silencio: false }).catch(() => {});
    for (const ruta of e.apps || []) await inv('abrir_app', { ruta, admin: false }).catch(() => {});
    await refrescar(); estado(`Escena «${e.nombre}» aplicada.`);
  }
  const instantanea = (nombre) => {
    const e = { nombre, dnd: !!est[5], cafeina: !!est[4], ahorro: !!est[2], barra: !!est[6] };
    if (est[0]) e.fondo = est[0];
    const br = document.getElementById('bri'), vo = document.getElementById('vol');
    if (br && !document.getElementById('brilloF')?.hidden) e.brillo = +br.value; if (vo && !vo.disabled) e.volumen = +vo.value;
    return e;
  };

  /* ================= la página pide filas y manda lo que se elige ================= */
  function filas(p, resto, q) {
    if (p === '+') return filasNotas(resto, q);
    if (p === '~') return filasFavs(resto, q);
    if (p === '&') return filasColocar(q);
    if (p === '#') return filasEscenas(resto, q);
    return [];
  }
  async function activar(it, admin, alt) {
    const limpiar = (t) => { document.getElementById('q').value = t; sel = 0; pintar(); };
    if (it.x === 'nota_nueva') { NOTAS = await inv('nota_anadir', { texto: it.texto, aviso: it.aviso }); estado(it.aviso ? `Nota guardada; te aviso ${cuandoTxt(it.aviso)}.` : 'Nota guardada.'); limpiar('+'); }
    else if (it.x === 'nota') { NOTAS = await (admin ? inv('nota_borrar', { id: it.id }) : inv('nota_marcar', { id: it.id })); pintar(); }
    else if (it.x === 'fav') await inv('abrir_en', { ruta: it.ruta, modo: alt ? 'editor' : admin ? 'terminal' : 'explorador' });
    else if (it.x === 'fav_add') { if (!it.ruta) return; FAVS = await inv('favoritos_guardar', { lista: [...FAVS, { nombre: nombreDe(it.ruta), ruta: it.ruta }] }); estado(`«${nombreDe(it.ruta)}» añadido a favoritos.`); limpiar('~'); }
    else if (it.x === 'fav_del') { FAVS = await inv('favoritos_guardar', { lista: FAVS.filter((f) => f.ruta !== it.ruta) }); estado('Quitado de favoritos.'); limpiar('~'); }
    else if (it.x === 'win') await inv('colocar_ventana', { hwnd: it.hwnd, accion: it.accion });
    else if (it.x === 'escena') await aplicarEscena(it.escena);
    else if (it.x === 'escena_guardar') { const nueva = instantanea(it.nombre); ESCENAS = await inv('escenas_guardar', { lista: [...ESCENAS.filter((e) => norm(e.nombre) !== norm(it.nombre)), nueva] }); estado(`Escena «${it.nombre}» guardada.`); limpiar('#'); }
    else if (it.x === 'escena_borrar') { ESCENAS = await inv('escenas_guardar', { lista: ESCENAS.filter((e) => e.nombre !== it.nombre) }); estado(`Escena «${it.nombre}» borrada.`); limpiar('#'); }
  }

  return { prefijos: PREFIJOS, titulos: TITULO, cargar, filas, activar, filaCalc, parseCuando, calcular2, evaluar };
})();
