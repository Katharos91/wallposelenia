// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
/* ============================================================================
 * Wallposelenia Studio · Renderizador compartido de Widgets Rust (Cristal Líquido Ornamental)
 * Usado por:
 *   - ui/widgets_capa.html (escritorio real, transparente y sin foco)
 *   - ui/studio.html       (lienzo 16:9, catálogo en vivo y creador visual)
 * ============================================================================ */
(function (global) {
  'use strict';

  const ESTILO_ID = 'wr-estilos-v1';

  const CSS_BASE = `
.wr-card {
  --wr-pan: var(--base, #10141f);
  --wr-ac: var(--ac-1, #b89cff);
  --wr-ac2: var(--ac-2, #7cc4ff);
  --wr-vidrio: 68%;
  --wr-txt: var(--txt, #f5f2ff);
  --wr-mut: rgba(236, 232, 255, 0.72);
  position: relative;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border-radius: 20px;
  color: var(--wr-txt);
  font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
  background:
    radial-gradient(120% 95% at 88% -10%, color-mix(in oklab, var(--wr-ac) 24%, transparent), transparent 58%),
    radial-gradient(95% 85% at 10% 108%, color-mix(in oklab, var(--wr-ac2) 18%, transparent), transparent 56%),
    linear-gradient(156deg,
      color-mix(in oklab, var(--wr-pan) var(--wr-vidrio), transparent),
      color-mix(in oklab, color-mix(in oklab, var(--wr-pan) 76%, #000) calc(var(--wr-vidrio) + 10%), transparent));
  border: 1px solid color-mix(in oklab, var(--wr-ac) 40%, rgba(255,255,255,0.22));
  box-shadow:
    0 14px 34px rgba(5, 6, 16, 0.48),
    0 0 26px -6px color-mix(in oklab, var(--wr-ac) 38%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 0.30),
    inset 0 -1px 0 rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(18px) saturate(160%);
  -webkit-backdrop-filter: blur(18px) saturate(160%);
  overflow: hidden;
  user-select: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 15px 16px 13px;
}
.wr-card.wr-sin-fondo {
  background: transparent !important;
  border-color: transparent !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92), 0 0 4px rgba(0, 0, 0, 0.85);
}
.wr-card.wr-sin-fondo::before { display: none; }
.wr-card[data-orn="roca"], .wr-card[data-orn="mecanismo"], .wr-card[data-orn="gema"] { border-radius: 15px; }
.wr-card[data-orn="carmesi"], .wr-card[data-orn="experimento"] { border-radius: 14px; }
.wr-card[data-orn="luna"], .wr-card[data-orn="lunar"], .wr-card[data-orn="marea"], .wr-card[data-orn="abismo"] { border-radius: 22px; }
.wr-card[data-orn="liso"], .wr-card[data-orn="limpio"] {
  border-radius: 18px;
  border-color: color-mix(in oklab, var(--wr-ac) 26%, rgba(255,255,255,0.22));
}
.wr-card[data-orn="carmesi"] {
  box-shadow: 0 14px 36px rgba(10, 0, 4, 0.62), 0 0 28px -5px rgba(255, 51, 72, 0.45), inset 0 1px 0 rgba(255, 190, 196, 0.28);
}
.wr-card[data-orn="llama"] {
  box-shadow: 0 14px 36px rgba(18, 4, 0, 0.56), 0 0 28px -5px rgba(255, 138, 60, 0.44), inset 0 1px 0 rgba(255, 224, 178, 0.32);
}
.wr-card[data-orn="escarcha"] {
  box-shadow: 0 14px 34px rgba(4, 14, 28, 0.5), 0 0 28px -5px rgba(191, 234, 255, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.48);
}
.wr-orn-crest {
  position: absolute;
  top: 2px;
  left: 50%;
  transform: translateX(-50%);
  display: block;
  pointer-events: none;
  filter: drop-shadow(0 0 6px color-mix(in oklab, var(--wr-ac) 70%, transparent));
}
.wr-card::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(132deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.03) 34%, transparent 56%, rgba(255,255,255,0.06) 100%);
  pointer-events: none;
  z-index: 1;
}
.wr-card[data-orn="prisma"] {
  border-color: color-mix(in srgb, var(--wr-ac2) 52%, rgba(255,255,255,0.34));
  box-shadow:
    0 14px 34px rgba(5, 6, 16, 0.48),
    0 0 28px -5px color-mix(in srgb, var(--wr-ac2) 44%, transparent),
    inset 0 1px 0 rgba(255,255,255,0.44),
    inset 0 0 22px -10px color-mix(in srgb, var(--wr-ac) 50%, transparent);
}
.wr-card[data-orn="gema"] {
  border-radius: 16px;
  border-color: color-mix(in srgb, var(--wr-ac) 48%, rgba(255,255,255,0.28));
  box-shadow:
    0 16px 36px rgba(4, 5, 14, 0.52),
    0 0 26px -4px color-mix(in srgb, var(--wr-ac) 42%, transparent),
    inset 0 1px 0 rgba(255,255,255,0.4),
    inset 0 0 0 1px color-mix(in srgb, var(--wr-ac2) 22%, transparent);
}
.wr-card[data-orn="lunar"] {
  border-radius: 22px;
}
.wr-card[data-orn="limpio"] {
  border-radius: 18px;
  border-color: rgba(255, 255, 255, 0.22);
}
.wr-orn-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}
.wr-orn-c {
  position: absolute;
  display: block;
}
.wr-orn-tl { top: 7px; left: 7px; }
.wr-orn-tr { top: 7px; right: 7px; }
.wr-orn-bl { bottom: 7px; left: 7px; }
.wr-orn-br { bottom: 7px; right: 7px; }
.wr-orn-tc { top: 3px; left: 50%; transform: translateX(-50%); }
.wr-body {
  position: relative;
  z-index: 3;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  min-height: 0;
}
.wr-row {
  display: flex;
  align-items: center;
  gap: 13px;
  min-width: 0;
  width: 100%;
  height: 100%;
}
.wr-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: color-mix(in srgb, var(--wr-ac) 74%, #ffffff);
  opacity: 0.94;
  white-space: nowrap;
}
.wr-tag-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--wr-ac);
  box-shadow: 0 0 8px var(--wr-ac);
  flex: none;
}
.wr-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  background: color-mix(in srgb, var(--wr-ac) 18%, rgba(255,255,255,0.08));
  border: 1px solid color-mix(in srgb, var(--wr-ac) 34%, rgba(255,255,255,0.14));
  color: #f6f3ff;
  white-space: nowrap;
}
.wr-cut {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 1. Reloj Astral */
.wr-clock-left { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.wr-clock-time {
  display: flex;
  align-items: baseline;
  gap: 2px;
  line-height: 0.96;
  letter-spacing: -0.03em;
  text-shadow: 0 0 22px color-mix(in srgb, var(--wr-ac) 48%, transparent);
}
.wr-clock-hh { font-size: 46px; font-weight: 300; }
.wr-clock-sep { font-size: 38px; font-weight: 300; opacity: 0.72; color: var(--wr-ac); transform: translateY(-2px); }
.wr-clock-mm { font-size: 46px; font-weight: 700; }
.wr-clock-ss { font-size: 13px; font-weight: 600; opacity: 0.72; margin-left: 4px; color: color-mix(in srgb, var(--wr-ac2) 70%, #fff); }
.wr-clock-date { font-size: 11.5px; color: var(--wr-mut); letter-spacing: 0.06em; text-transform: uppercase; margin-top: 2px; }
.wr-clock-orb { width: 88px; flex: none; display: flex; flex-direction: column; align-items: center; gap: 3px; }
.wr-clock-phase { font-size: 9.5px; color: var(--wr-mut); text-align: center; line-height: 1.15; }

/* 2. Altar de Música */
.wr-vinyl-wrap {
  position: relative;
  width: 82px;
  height: 82px;
  flex: none;
  display: grid;
  place-items: center;
}
.wr-vinyl-halo {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  background: conic-gradient(from 0deg, color-mix(in srgb, var(--wr-ac) 65%, transparent), transparent 36%, color-mix(in srgb, var(--wr-ac2) 65%, transparent) 66%, transparent 94%);
  filter: blur(5px);
  opacity: 0.65;
}
.wr-vinyl-disc {
  position: relative;
  width: 78px;
  height: 78px;
  border-radius: 50%;
  background:
    radial-gradient(circle at center, rgba(255,255,255,0.2) 0 10%, transparent 11%),
    repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0 1px, rgba(12,12,24,0.88) 1px 4px);
  border: 1.5px solid color-mix(in srgb, var(--wr-ac) 52%, rgba(255,255,255,0.3));
  display: grid;
  place-items: center;
  overflow: hidden;
  box-shadow: 0 6px 18px rgba(0,0,0,0.45);
}
.wr-vinyl-disc.girando { animation: wrSpin 14s linear infinite; }
@keyframes wrSpin { to { transform: rotate(360deg); } }
.wr-vinyl-art {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  object-fit: cover;
  border: 1.5px solid rgba(255,255,255,0.55);
  box-shadow: 0 0 14px color-mix(in srgb, var(--wr-ac) 55%, transparent);
}
.wr-vinyl-fallback {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 30% 25%, var(--wr-ac), color-mix(in srgb, var(--wr-ac2) 60%, #1c1534));
  border: 1.5px solid rgba(255,255,255,0.5);
}
.wr-music-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.wr-music-title { font-size: 15px; font-weight: 700; line-height: 1.2; text-shadow: 0 1px 10px rgba(0,0,0,0.4); }
.wr-music-artist { font-size: 11.5px; color: var(--wr-mut); }
.wr-music-bars { display: flex; align-items: flex-end; justify-content: space-between; gap: 4px; height: 24px; margin-top: 4px; }
.wr-music-bar {
  width: 6px;
  border-radius: 99px;
  min-height: 4px;
  background: linear-gradient(180deg, #ffffff, var(--wr-ac) 45%, var(--wr-ac2));
  box-shadow: 0 0 8px color-mix(in srgb, var(--wr-ac) 55%, transparent);
  transition: height 75ms ease-out;
}
.wr-prog-track {
  height: 4px;
  width: 100%;
  border-radius: 99px;
  background: rgba(255,255,255,0.12);
  overflow: hidden;
  margin-top: 2px;
}
.wr-prog-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--wr-ac), var(--wr-ac2), #ffffff);
  box-shadow: 0 0 10px var(--wr-ac);
}

/* 3. Espectro Prisma */
.wr-spec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.wr-spec-wrap { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 2px; min-height: 62px; }
.wr-spec-top, .wr-spec-bot { display: flex; gap: 3px; width: 100%; }
.wr-spec-top { align-items: flex-end; height: 42px; }
.wr-spec-bot { align-items: flex-start; height: 18px; opacity: 0.42; filter: blur(0.4px); }
.wr-spec-col {
  flex: 1;
  border-radius: 99px 99px 2px 2px;
  min-height: 3px;
  background: linear-gradient(180deg, #ffffff 0%, var(--wr-ac) 42%, var(--wr-ac2) 100%);
  box-shadow: 0 0 10px color-mix(in srgb, var(--wr-ac) 52%, transparent);
  transition: height 65ms ease-out;
}
.wr-spec-col.mir {
  border-radius: 2px 2px 99px 99px;
  background: linear-gradient(180deg, var(--wr-ac2), transparent);
  box-shadow: none;
}
.wr-spec-axis {
  height: 1.5px;
  width: 100%;
  background: linear-gradient(90deg, transparent, var(--wr-ac), #ffffff, var(--wr-ac2), transparent);
  opacity: 0.8;
}

/* 4. Medidor Elemental */
.wr-orbs-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; width: 100%; align-items: center; margin-top: 4px; }
.wr-orb-item { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.wr-orb-box { position: relative; width: 72px; height: 72px; display: grid; place-items: center; }
.wr-orb-val { position: absolute; font-size: 15px; font-weight: 700; letter-spacing: -0.02em; }
.wr-orb-val small { font-size: 9px; font-weight: 600; opacity: 0.72; }
.wr-orb-lbl { font-size: 10px; font-weight: 700; letter-spacing: 0.12em; color: var(--wr-mut); text-transform: uppercase; }

/* 5. Calendario Lunar */
.wr-cal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.wr-cal-mes { font-size: 15px; font-weight: 700; letter-spacing: 0.02em; text-transform: capitalize; }
.wr-cal-div { height: 1px; width: 100%; margin-bottom: 8px; background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--wr-ac) 58%, rgba(255,255,255,0.2)), transparent); }
.wr-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; text-align: center; }
.wr-cal-dow { font-size: 9.5px; font-weight: 700; color: color-mix(in srgb, var(--wr-ac) 74%, #fff); opacity: 0.85; padding-bottom: 4px; }
.wr-cal-day {
  font-size: 11.5px;
  height: 25px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  color: rgba(245, 242, 255, 0.86);
}
.wr-cal-day.otro { opacity: 0.24; }
.wr-cal-day.hoy {
  font-weight: 800;
  color: #ffffff;
  background: linear-gradient(135deg, var(--wr-ac), var(--wr-ac2));
  box-shadow: 0 0 14px color-mix(in srgb, var(--wr-ac) 72%, transparent), inset 0 1px 0 rgba(255,255,255,0.55);
}

/* 6. Brújula de Clima */
.wr-wx-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
.wr-wx-temp { font-size: 40px; font-weight: 300; line-height: 1; letter-spacing: -0.04em; text-shadow: 0 0 18px color-mix(in srgb, var(--wr-ac) 42%, transparent); }
.wr-wx-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wr-wx-cond { font-size: 13px; font-weight: 600; }
.wr-wx-city { font-size: 11px; color: var(--wr-mut); }
.wr-wx-rose { width: 64px; height: 64px; flex: none; opacity: 0.92; }

/* 7. Pergamino de Notas */
.wr-scroll-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.wr-scroll-list { display: flex; flex-direction: column; gap: 6px; flex: 1; justify-content: flex-start; min-height: 0; }
.wr-scroll-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  line-height: 1.3;
  padding: 5px 8px;
  border-radius: 10px;
  background: rgba(255,255,255,0.055);
  border: 1px solid rgba(255,255,255,0.08);
}
.wr-scroll-star { color: var(--wr-ac); font-size: 11px; flex: none; text-shadow: 0 0 8px var(--wr-ac); }

/* 8. Reloj de Enfoque */
.wr-pom-ring { position: relative; width: 88px; height: 88px; flex: none; display: grid; place-items: center; }
.wr-pom-time { position: absolute; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
.wr-pom-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.wr-pom-gems { display: flex; gap: 6px; align-items: center; }
.wr-gem-dot {
  width: 9px;
  height: 9px;
  transform: rotate(45deg);
  border-radius: 2px;
  border: 1px solid color-mix(in srgb, var(--wr-ac) 65%, #fff);
  background: rgba(255,255,255,0.08);
}
.wr-gem-dot.on {
  background: linear-gradient(135deg, #ffffff, var(--wr-ac));
  box-shadow: 0 0 10px var(--wr-ac);
}

/* 9. Gema de Energía */
.wr-bat-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 10px; }
.wr-bat-pct { font-size: 28px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; }
.wr-bat-pct small { font-size: 12px; font-weight: 500; opacity: 0.72; }
.wr-bat-shell {
  position: relative;
  height: 24px;
  width: 100%;
  border-radius: 12px;
  padding: 3px;
  box-sizing: border-box;
  background: rgba(6, 7, 16, 0.56);
  border: 1px solid color-mix(in srgb, var(--wr-ac) 45%, rgba(255,255,255,0.22));
  box-shadow: inset 0 2px 6px rgba(0,0,0,0.45);
  overflow: hidden;
}
.wr-bat-fill {
  height: 100%;
  border-radius: 8px;
  background: linear-gradient(90deg, var(--wr-ac), var(--wr-ac2) 72%, #ffffff);
  box-shadow: 0 0 16px color-mix(in srgb, var(--wr-ac) 68%, transparent);
  position: relative;
  transition: width 300ms ease;
}
.wr-bat-fill::after {
  content: "";
  position: absolute;
  inset: 2px 4px auto 4px;
  height: 4px;
  border-radius: 99px;
  background: rgba(255,255,255,0.45);
}

/* 10. Tarjeta de Personaje */
.wr-char-frame {
  position: relative;
  width: 82px;
  height: 82px;
  flex: none;
  display: grid;
  place-items: center;
}
.wr-char-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--wr-ac) 68%, #fff);
  box-shadow: 0 0 16px color-mix(in srgb, var(--wr-ac) 46%, transparent);
}
.wr-char-img {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  object-fit: cover;
  object-position: center 22%;
  border: 1.5px solid rgba(255,255,255,0.48);
}
.wr-char-fallback {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 30% 25%, var(--wr-ac), color-mix(in srgb, var(--wr-ac2) 50%, #19152e));
  font-size: 26px;
}
.wr-char-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.wr-char-name { font-size: 16px; font-weight: 700; line-height: 1.18; }
.wr-char-quote { font-size: 11.5px; color: var(--wr-mut); line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

/* Widgets propios del usuario */
.wr-usr-val { font-size: 28px; font-weight: 700; line-height: 1.08; letter-spacing: -0.02em; margin: 3px 0; text-shadow: 0 0 16px color-mix(in srgb, var(--wr-ac) 40%, transparent); }
.wr-usr-sub { font-size: 11.5px; color: var(--wr-mut); }
.wr-usr-custom { width: 100%; height: 100%; overflow: hidden; }
`;

  function inyectarEstilos(doc) {
    const d = doc || document;
    if (!d.getElementById(ESTILO_ID)) {
      const st = d.createElement('style');
      st.id = ESTILO_ID;
      st.textContent = CSS_BASE;
      (d.head || d.documentElement).appendChild(st);
    }
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function faseLunar(fecha) {
    const ref = Date.UTC(2000, 0, 6, 18, 14, 0);
    const sinodico = 29.53058867;
    const dias = (fecha.getTime() - ref) / 86400000;
    const edad = ((dias % sinodico) + sinodico) % sinodico;
    const f = edad / sinodico;
    let nombre = 'Luna nueva';
    if (f >= 0.03 && f < 0.22) nombre = 'Creciente';
    else if (f >= 0.22 && f < 0.28) nombre = 'Cuarto crec.';
    else if (f >= 0.28 && f < 0.47) nombre = 'Gibosa crec.';
    else if (f >= 0.47 && f < 0.53) nombre = 'Luna llena';
    else if (f >= 0.53 && f < 0.72) nombre = 'Gibosa meng.';
    else if (f >= 0.72 && f < 0.78) nombre = 'Cuarto meng.';
    else if (f >= 0.78 && f < 0.97) nombre = 'Menguante';
    return { f, nombre, pct: Math.round((1 - Math.cos(f * Math.PI * 2)) * 50) };
  }

  function svgLuna(f, tam) {
    const r = (tam || 22) / 2;
    const cx = r, cy = r, rad = r - 2;
    const k = Math.cos(f * Math.PI * 2); // 1 nueva, -1 llena
    const rx = Math.abs(k) * rad;
    const creciendo = f < 0.5;
    const sweepTerm = (creciendo ? k > 0 : k < 0) ? 0 : 1;
    const d = creciendo
      ? `M ${cx} ${cy - rad} A ${rad} ${rad} 0 0 1 ${cx} ${cy + rad} A ${rx.toFixed(2)} ${rad} 0 0 ${sweepTerm} ${cx} ${cy - rad} Z`
      : `M ${cx} ${cy - rad} A ${rad} ${rad} 0 0 0 ${cx} ${cy + rad} A ${rx.toFixed(2)} ${rad} 0 0 ${1 - sweepTerm} ${cx} ${cy - rad} Z`;
    return `<svg width="${tam}" height="${tam}" viewBox="0 0 ${tam} ${tam}" aria-hidden="true">
      <circle cx="${cx}" cy="${cy}" r="${rad}" fill="rgba(255,255,255,0.09)" stroke="var(--wr-ac)" stroke-opacity="0.45" stroke-width="1"/>
      <path d="${d}" fill="url(#wrMoonG)" opacity="0.96"/>
      <defs><linearGradient id="wrMoonG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="var(--wr-ac)"/></linearGradient></defs>
    </svg>`;
  }

  // Los 12 estilos de joyas de barra de tareas y menú rápido (idénticos a ui/joyas.js)
  const ESTILOS_SHELL = {
    viento:      { nombre: 'Viento',      pan: '#0b3b3a', ac: '#7ff0d0', ac2: '#f4c868' },
    roca:        { nombre: 'Roca',        pan: '#2c1c08', ac: '#ffc75a', ac2: '#f59e3d' },
    rayo:        { nombre: 'Rayo',        pan: '#1d0f3d', ac: '#c48bff', ac2: '#7bd4ff' },
    hoja:        { nombre: 'Hoja',        pan: '#0e2c14', ac: '#a6ec5c', ac2: '#5eead4' },
    marea:       { nombre: 'Marea',       pan: '#082a55', ac: '#6ccbff', ac2: '#c8f0ff' },
    llama:       { nombre: 'Llama',       pan: '#360d06', ac: '#ff8a3c', ac2: '#ffd06b' },
    escarcha:    { nombre: 'Escarcha',    pan: '#12304d', ac: '#bfeaff', ac2: '#7cc4ff' },
    carmesi:     { nombre: 'Carmesí',     pan: '#190307', ac: '#ff3348', ac2: '#ff9aa2' },
    luna:        { nombre: 'Luna nueva',  pan: '#1b1640', ac: '#d6c8ff', ac2: '#8fd4ff' },
    mecanismo:   { nombre: 'Mecanismo',   pan: '#0f2140', ac: '#8dbcf5', ac2: '#f0cb78' },
    abismo:      { nombre: 'Abismo',      pan: '#071a3a', ac: '#58b4ff', ac2: '#e24a68' },
    experimento: { nombre: 'Experimento', pan: '#04262b', ac: '#3ff3e0', ac2: '#8cf5ff' },
  };

  function crestShell(orn) {
    const lineL = `<line x1="2" y1="8" x2="48" y2="8" stroke="var(--wr-ac)" stroke-opacity="0.52" stroke-width="1.1"/>`;
    const lineR = `<line x1="92" y1="8" x2="138" y2="8" stroke="var(--wr-ac)" stroke-opacity="0.52" stroke-width="1.1"/>`;
    if (orn === 'viento') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M4 10 Q28 4 50 9 M136 10 Q112 4 90 9" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.72" stroke-width="1.2"/>
        <path d="M62 12 C62 4 65 2 70 2 C75 2 78 4 78 12" fill="none" stroke="var(--wr-ac2)" stroke-width="1.6"/>
        <line x1="67" y1="4" x2="67" y2="12" stroke="var(--wr-ac)" stroke-width="1"/><line x1="70" y1="3" x2="70" y2="12" stroke="#fff" stroke-width="1"/><line x1="73" y1="4" x2="73" y2="12" stroke="var(--wr-ac)" stroke-width="1"/>
        <circle cx="53" cy="8" r="2.2" fill="#fff" opacity="0.85"/><circle cx="87" cy="8" r="2.2" fill="#fff" opacity="0.85"/>
      </svg>`;
    }
    if (orn === 'roca') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M6 8 H44 V5 H50 V11 H56 M134 8 H96 V5 H90 V11 H84" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.78" stroke-width="1.3"/>
        <polygon points="70,1 78,8 70,15 62,8" fill="var(--wr-ac)" stroke="#fff" stroke-opacity="0.6" stroke-width="0.8"/>
        <polygon points="70,4 74,8 70,12 66,8" fill="#fff" opacity="0.75"/>
      </svg>`;
    }
    if (orn === 'rayo') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <polyline points="4,9 22,9 28,5 36,11 44,7 55,8" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.78" stroke-width="1.2"/>
        <polyline points="136,9 118,9 112,5 104,11 96,7 85,8" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.78" stroke-width="1.2"/>
        <circle cx="70" cy="8" r="6" fill="none" stroke="var(--wr-ac)" stroke-width="1.2"/>
        <circle cx="70" cy="4.8" r="1.7" fill="#fff"/><circle cx="67.2" cy="9.8" r="1.7" fill="var(--wr-ac)"/><circle cx="72.8" cy="9.8" r="1.7" fill="var(--wr-ac2)"/>
      </svg>`;
    }
    if (orn === 'hoja') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M8 9 Q28 4 54 9 M132 9 Q112 4 86 9" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.68" stroke-width="1.2"/>
        <path d="M70 13 C62 10 58 4 64 2 C68 4 70 8 70 13 Z" fill="var(--wr-ac)"/>
        <path d="M70 13 C78 10 82 4 76 2 C72 4 70 8 70 13 Z" fill="var(--wr-ac2)"/>
        <circle cx="70" cy="11" r="2" fill="#fff"/>
      </svg>`;
    }
    if (orn === 'marea') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M6 10 Q18 5 30 10 T54 10 M86 10 Q98 5 110 10 T134 10" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.76" stroke-width="1.3"/>
        <path d="M70 1 C75 7 76 11 70 14 C64 11 65 7 70 1 Z" fill="var(--wr-ac)" stroke="#fff" stroke-opacity="0.75" stroke-width="0.9"/>
        <circle cx="68.5" cy="8.5" r="1.3" fill="#fff"/>
      </svg>`;
    }
    if (orn === 'llama') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        ${lineL}${lineR}
        <path d="M58 13 A12 12 0 0 1 82 13" fill="none" stroke="var(--wr-ac2)" stroke-width="1.2"/>
        <circle cx="70" cy="11" r="5" fill="var(--wr-ac)"/>
        <g stroke="var(--wr-ac2)" stroke-width="1.3" stroke-linecap="round">
          <line x1="70" y1="1" x2="70" y2="4"/><line x1="61" y1="4" x2="63.5" y2="6.5"/><line x1="79" y1="4" x2="76.5" y2="6.5"/>
        </g>
      </svg>`;
    }
    if (orn === 'escarcha') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        ${lineL}${lineR}
        <polygon points="70,1 73,9 70,14 67,9" fill="#fff"/>
        <polygon points="62,4 66,11 62,13 59,9" fill="var(--wr-ac)" opacity="0.88"/>
        <polygon points="78,4 81,9 78,13 74,11" fill="var(--wr-ac)" opacity="0.88"/>
      </svg>`;
    }
    if (orn === 'carmesi') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M6 8 Q20 13 34 8 Q46 13 58 8 M82 8 Q94 13 106 8 Q120 13 134 8" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.72" stroke-width="1.1"/>
        <line x1="56" y1="12" x2="84" y2="4" stroke="var(--wr-ac)" stroke-width="1.6"/>
        <line x1="56" y1="4" x2="84" y2="12" stroke="var(--wr-ac)" stroke-width="1.6"/>
        <polygon points="70,2 75,8 70,14 65,8" fill="#180205" stroke="var(--wr-ac)" stroke-width="1.3"/>
        <polygon points="70,5 72.5,8 70,11 67.5,8" fill="var(--wr-ac)"/>
      </svg>`;
    }
    if (orn === 'luna') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M8 10 Q24 5 44 10 M96 10 Q116 5 132 10" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.65" stroke-width="1.1"/>
        <path d="M52 10 Q60 5 64 11 M88 10 Q80 5 76 11" fill="none" stroke="#fff" stroke-opacity="0.72" stroke-width="1.2"/>
        <path d="M64 4 A6.5 6.5 0 1 0 76 4 A5.2 5.2 0 1 1 64 4 Z" fill="#fff"/>
        <circle cx="70" cy="4.5" r="1.4" fill="var(--wr-ac2)"/>
      </svg>`;
    }
    if (orn === 'mecanismo') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        ${lineL}${lineR}
        <circle cx="70" cy="8" r="5.5" fill="none" stroke="var(--wr-ac)" stroke-width="1.5" stroke-dasharray="2.2 1.6"/>
        <circle cx="70" cy="8" r="2.2" fill="var(--wr-ac2)"/>
        <circle cx="58" cy="9" r="3" fill="none" stroke="var(--wr-ac2)" stroke-width="1.1" stroke-dasharray="1.6 1.4"/>
        <circle cx="82" cy="9" r="3" fill="none" stroke="var(--wr-ac2)" stroke-width="1.1" stroke-dasharray="1.6 1.4"/>
      </svg>`;
    }
    if (orn === 'abismo') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <path d="M6 9 Q30 5 54 9 M86 9 Q110 5 134 9" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.76" stroke-width="1.2"/>
        <ellipse cx="70" cy="8" rx="11" ry="5.5" fill="none" stroke="var(--wr-ac)" stroke-width="1.3"/>
        <polygon points="70,3.5 73.5,8 70,12.5 66.5,8" fill="var(--wr-ac2)"/>
      </svg>`;
    }
    if (orn === 'experimento') {
      return `<svg class="wr-orn-crest" width="140" height="16" viewBox="0 0 140 16">
        <polyline points="4,9 26,9 32,4 37,13 42,7 54,9" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.85" stroke-width="1.2"/>
        <polyline points="86,9 98,7 103,13 108,4 114,9 136,9" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.85" stroke-width="1.2"/>
        <polygon points="70,2 76,5 76,11 70,14 64,11 64,5" fill="rgba(4,38,43,0.9)" stroke="var(--wr-ac)" stroke-width="1.3"/>
        <polygon points="65.5,8.5 74.5,8.5 74.5,10.5 70,13 65.5,10.5" fill="var(--wr-ac)" opacity="0.85"/>
      </svg>`;
    }
    return '';
  }

  function svgOrnamento(orn) {
    if (!orn || orn === 'limpio' || orn === 'liso') return '';
    if (ESTILOS_SHELL[orn]) {
      const recto = orn === 'roca' || orn === 'mecanismo' || orn === 'experimento' || orn === 'carmesi';
      const tl = recto
        ? `<polyline points="2,20 2,7 7,2 30,2" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.72" stroke-width="1.3"/>`
        : `<path d="M2 20 C2 7 7 2 22 2 H34" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.72" stroke-width="1.3"/>`;
      const br = recto
        ? `<polyline points="34,2 34,15 29,20 6,20" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.68" stroke-width="1.3"/>`
        : `<path d="M34 2 C34 15 29 20 14 20 H2" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.68" stroke-width="1.3"/>`;
      return `<div class="wr-orn-layer" aria-hidden="true">
        <svg class="wr-orn-c wr-orn-tl" width="36" height="22" viewBox="0 0 36 22">${tl}</svg>
        <svg class="wr-orn-c wr-orn-br" width="36" height="22" viewBox="0 0 36 22">${br}</svg>
        ${crestShell(orn)}
      </div>`;
    }
    if (orn === 'lunar') {
      return `<div class="wr-orn-layer" aria-hidden="true">
        <svg class="wr-orn-c wr-orn-tl" width="38" height="22" viewBox="0 0 38 22">
          <path d="M2 20 V6 Q2 2 6 2 H34" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.72" stroke-width="1.3"/>
          <circle cx="6" cy="6" r="2" fill="#fff" opacity="0.85"/>
        </svg>
        <svg class="wr-orn-c wr-orn-br" width="38" height="22" viewBox="0 0 38 22">
          <path d="M36 2 V16 Q36 20 32 20 H4" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.65" stroke-width="1.3"/>
          <circle cx="32" cy="16" r="2" fill="var(--wr-ac2)" opacity="0.88"/>
        </svg>
        <svg class="wr-orn-c wr-orn-tc" width="76" height="12" viewBox="0 0 76 12">
          <line x1="2" y1="6" x2="28" y2="6" stroke="var(--wr-ac)" stroke-opacity="0.38" stroke-width="1"/>
          <line x1="48" y1="6" x2="74" y2="6" stroke="var(--wr-ac)" stroke-opacity="0.38" stroke-width="1"/>
          <path d="M38 1.5 A4.5 4.5 0 1 0 42.5 8.5 A3.5 3.5 0 1 1 38 1.5 Z" fill="var(--wr-ac)" opacity="0.85"/>
        </svg>
      </div>`;
    }
    if (orn === 'prisma') {
      return `<div class="wr-orn-layer" aria-hidden="true">
        <svg class="wr-orn-c wr-orn-tl" width="40" height="24" viewBox="0 0 40 24">
          <polyline points="2,22 2,10 10,2 38,2" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.78" stroke-width="1.4"/>
        </svg>
        <svg class="wr-orn-c wr-orn-br" width="40" height="24" viewBox="0 0 40 24">
          <polyline points="38,2 38,14 30,22 2,22" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.78" stroke-width="1.4"/>
        </svg>
        <svg class="wr-orn-c wr-orn-tc" width="84" height="10" viewBox="0 0 84 10">
          <line x1="4" y1="5" x2="35" y2="5" stroke="var(--wr-ac2)" stroke-opacity="0.6" stroke-width="1.4" stroke-linecap="round"/>
          <line x1="49" y1="5" x2="80" y2="5" stroke="var(--wr-ac)" stroke-opacity="0.6" stroke-width="1.4" stroke-linecap="round"/>
          <polygon points="42,1 46,5 42,9 38,5" fill="#fff" opacity="0.88"/>
        </svg>
      </div>`;
    }
    if (orn === 'gema') {
      return `<div class="wr-orn-layer" aria-hidden="true">
        <svg class="wr-orn-c wr-orn-tl" width="32" height="22" viewBox="0 0 32 22"><path d="M2 20 L2 9 L9 2 L30 2" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.78" stroke-width="1.4"/></svg>
        <svg class="wr-orn-c wr-orn-tr" width="32" height="22" viewBox="0 0 32 22"><path d="M30 20 L30 9 L23 2 L2 2" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.65" stroke-width="1.4"/></svg>
        <svg class="wr-orn-c wr-orn-bl" width="32" height="22" viewBox="0 0 32 22"><path d="M2 2 L2 13 L9 20 L30 20" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.65" stroke-width="1.4"/></svg>
        <svg class="wr-orn-c wr-orn-br" width="32" height="22" viewBox="0 0 32 22"><path d="M30 2 L30 13 L23 20 L2 20" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.78" stroke-width="1.4"/></svg>
        <svg class="wr-orn-c wr-orn-tc" width="14" height="12" viewBox="0 0 14 12"><polygon points="7,1 12,6 7,11 2,6" fill="var(--wr-ac)" opacity="0.85"/></svg>
      </div>`;
    }
    // filigrana (por defecto)
    return `<div class="wr-orn-layer" aria-hidden="true">
      <svg class="wr-orn-c wr-orn-tl" width="42" height="24" viewBox="0 0 42 24"><path d="M2 22 C2 6 6 2 22 2 H40" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.72" stroke-width="1.3"/></svg>
      <svg class="wr-orn-c wr-orn-tr" width="42" height="24" viewBox="0 0 42 24"><path d="M40 22 C40 6 36 2 20 2 H2" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.48" stroke-width="1.1"/></svg>
      <svg class="wr-orn-c wr-orn-bl" width="42" height="24" viewBox="0 0 42 24"><path d="M2 2 C2 18 6 22 22 22 H40" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.48" stroke-width="1.1"/></svg>
      <svg class="wr-orn-c wr-orn-br" width="42" height="24" viewBox="0 0 42 24"><path d="M40 2 C40 18 36 22 20 22 H2" fill="none" stroke="var(--wr-ac2)" stroke-opacity="0.72" stroke-width="1.3"/></svg>
      <svg class="wr-orn-c wr-orn-tc" width="76" height="12" viewBox="0 0 76 12">
        <line x1="2" y1="6" x2="30" y2="6" stroke="var(--wr-ac)" stroke-opacity="0.42" stroke-width="1"/>
        <line x1="46" y1="6" x2="74" y2="6" stroke="var(--wr-ac)" stroke-opacity="0.42" stroke-width="1"/>
        <path d="M38 1.5 l3.2 4.5 l-3.2 4.5 l-3.2 -4.5 Z" fill="#fff" opacity="0.78"/>
      </svg>
    </div>`;
  }

  function svgAnillo(pct, r, idGrad) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const c = 2 * Math.PI * r;
    const off = c * (1 - p / 100);
    const sz = r * 2 + 14;
    const mid = sz / 2;
    const ang = (-90 + p * 3.6) * Math.PI / 180;
    const dx = mid + r * Math.cos(ang);
    const dy = mid + r * Math.sin(ang);
    return `<svg width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" aria-hidden="true">
      <defs>
        <linearGradient id="${idGrad}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="var(--wr-ac)"/>
          <stop offset="100%" stop-color="var(--wr-ac2)"/>
        </linearGradient>
      </defs>
      <circle cx="${mid}" cy="${mid}" r="${r}" fill="none" stroke="rgba(255,255,255,0.11)" stroke-width="5.5"/>
      <circle cx="${mid}" cy="${mid}" r="${r}" fill="none" stroke="url(#${idGrad})" stroke-width="5.5" stroke-linecap="round"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 ${mid} ${mid})"/>
      <circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="3.4" fill="#ffffff"/>
    </svg>`;
  }

  function svgClima(codigo, esNoche) {
    const c = Number(codigo) || 0;
    if (c >= 51) {
      return `<svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
        <path d="M13 27h21a7 7 0 0 0 .8-13.9A10 10 0 0 0 15.5 11 8 8 0 0 0 13 27Z" fill="rgba(235,240,255,0.9)" stroke="var(--wr-ac2)" stroke-width="1.2"/>
        <line x1="16" y1="31" x2="14" y2="38" stroke="var(--wr-ac2)" stroke-width="2" stroke-linecap="round"/>
        <line x1="23" y1="31" x2="21" y2="39" stroke="var(--wr-ac)" stroke-width="2" stroke-linecap="round"/>
        <line x1="30" y1="31" x2="28" y2="38" stroke="var(--wr-ac2)" stroke-width="2" stroke-linecap="round"/>
      </svg>`;
    }
    if (c >= 2) {
      return `<svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
        <circle cx="17" cy="17" r="7.5" fill="var(--wr-ac)" opacity="0.88"/>
        <path d="M14 33h21a7 7 0 0 0 .7-13.9A9.5 9.5 0 0 0 17.5 16 7.5 7.5 0 0 0 14 33Z" fill="rgba(244,242,255,0.92)" stroke="var(--wr-ac2)" stroke-width="1.2"/>
      </svg>`;
    }
    if (esNoche) {
      return `<svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
        <path d="M27 10 A12 12 0 1 0 36 28 A9.5 9.5 0 1 1 27 10 Z" fill="var(--wr-ac)" stroke="#fff" stroke-opacity="0.45" stroke-width="1"/>
        <path d="M33 12 l1.5 3.2 l3.2 1.5 l-3.2 1.5 l-1.5 3.2 l-1.5 -3.2 l-3.2 -1.5 l3.2 -1.5 Z" fill="#fff"/>
      </svg>`;
    }
    return `<svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
      <circle cx="23" cy="23" r="9.5" fill="var(--wr-ac)" stroke="#fff" stroke-opacity="0.55" stroke-width="1.3"/>
      <g stroke="var(--wr-ac2)" stroke-width="2" stroke-linecap="round" opacity="0.9">
        <line x1="23" y1="5" x2="23" y2="9"/><line x1="23" y1="37" x2="23" y2="41"/>
        <line x1="5" y1="23" x2="9" y2="23"/><line x1="37" y1="23" x2="41" y2="23"/>
        <line x1="10.5" y1="10.5" x2="13.5" y2="13.5"/><line x1="32.5" y1="32.5" x2="35.5" y2="35.5"/>
        <line x1="35.5" y1="10.5" x2="32.5" y2="13.5"/><line x1="13.5" y1="32.5" x2="10.5" y2="35.5"/>
      </g>
    </svg>`;
  }

  function svgBrujula() {
    return `<svg class="wr-wx-rose" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="24" fill="none" stroke="var(--wr-ac)" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="2 3"/>
      <circle cx="32" cy="32" r="16" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
      <polygon points="32,7 35,28 32,32 29,28" fill="var(--wr-ac)"/>
      <polygon points="32,57 35,36 32,32 29,36" fill="rgba(255,255,255,0.45)"/>
      <polygon points="57,32 36,29 32,32 36,35" fill="var(--wr-ac2)" opacity="0.8"/>
      <polygon points="7,32 28,29 32,32 28,35" fill="rgba(255,255,255,0.35)"/>
      <circle cx="32" cy="32" r="3" fill="#ffffff"/>
    </svg>`;
  }

  function datosDemo(temaNombre) {
    const ahora = new Date();
    const hh = String(ahora.getHours()).padStart(2, '0');
    const mm = String(ahora.getMinutes()).padStart(2, '0');
    const ss = String(ahora.getSeconds()).padStart(2, '0');
    const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const h = ahora.getHours();
    const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
    const audio = [];
    for (let i = 0; i < 32; i++) {
      audio.push(0.22 + 0.56 * Math.abs(Math.sin(i * 0.42 + 0.9)) * (0.65 + 0.35 * Math.cos(i * 0.25)));
    }
    return {
      hora: `${hh}:${mm}`,
      hh, mm, ss,
      fecha: `${dias[ahora.getDay()]} ${ahora.getDate()} ${meses[ahora.getMonth()]}`,
      saludo,
      cpu: 24,
      ram: 52,
      gpu: 31,
      bateria: 86,
      cargando: true,
      cancion: 'Nocturne of the Moon',
      artista: 'Columbina · OST',
      sonando: true,
      progreso: 58,
      caratula: '',
      tema: temaNombre || 'Columbina',
      retrato: '',
      clima_temp: 21,
      clima_desc: 'Despejado',
      clima_cod: 0,
      ciudad: 'Tu ciudad',
      notas: ['Pulir tema astral del escritorio', 'Revisar animación de pelo', 'Probar nuevo widget propio'],
      enfoque_seg: 25 * 60,
      enfoque_total: 25 * 60,
      enfoque_rondas: 2,
      audio,
    };
  }

  function sustituirTexto(plantilla, vars) {
    return String(plantilla || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => {
      const v = vars[k];
      return v == null ? '' : String(v);
    });
  }

  function sanitizarHtmlCliente(crudo) {
    return String(crudo || '')
      .replace(/<\s*(script|iframe|object|embed|link|meta|base|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|link|meta|base|form)[^>]*\/?>/gi, '')
      .replace(/\son[a-z]+\s*=/gi, ' data-blk=')
      .replace(/javascript:/gi, '#bloqueado:');
  }

  function scopeCss(css, attrSelector) {
    if (!css || !css.trim()) return '';
    return css
      .replace(/@import[^;]*;?/gi, '')
      .replace(/([^{}@]+)\{/g, (m, sel) => {
        const s = sel.trim();
        if (!s || s.startsWith('@') || s.startsWith('from') || s.startsWith('to') || /^\d+%/.test(s)) return m;
        const prefixed = s.split(',').map(p => `${attrSelector} ${p.trim()}`).join(', ');
        return `${prefixed} {`;
      });
  }

  function varsDeDatos(d, inst) {
    return {
      hora: d.hora || '12:00',
      fecha: d.fecha || '',
      saludo: d.saludo || 'Hola',
      cpu: Math.round(Number(d.cpu) || 0),
      ram: Math.round(Number(d.ram) || 0),
      gpu: Math.round(Number(d.gpu) || 0),
      bateria: d.bateria == null ? 100 : Math.round(Number(d.bateria)),
      cancion: d.cancion || 'Sin reproducción',
      artista: d.artista || '—',
      tema: d.tema || 'Wallposelenia',
      clima: `${d.clima_temp != null ? Math.round(d.clima_temp) : 21}°`,
      ciudad: d.ciudad || 'Local',
      texto: (inst && inst.texto) || '',
    };
  }

  function renderContenido(def, inst, d) {
    const tipo = def.id;
    const ahora = new Date();
    const luna = faseLunar(ahora);
    const uid = (inst && inst.id_inst ? inst.id_inst : tipo).replace(/[^a-zA-Z0-9_-]/g, '_');

    if (tipo === 'w_reloj_astral') {
      const mins = ahora.getHours() * 60 + ahora.getMinutes();
      const frac = mins / 1440;
      const ang = Math.PI * (1 - frac); // izquierda a derecha en semicírculo
      const sx = 42 + 30 * Math.cos(ang);
      const sy = 44 - 30 * Math.sin(ang);
      return `<div class="wr-row">
        <div class="wr-clock-left">
          <div class="wr-tag"><span class="wr-tag-dot"></span>ASTRAL</div>
          <div class="wr-clock-time">
            <span class="wr-clock-hh">${esc(d.hh || '12')}</span>
            <span class="wr-clock-sep">:</span>
            <span class="wr-clock-mm">${esc(d.mm || '00')}</span>
            <span class="wr-clock-ss">${esc(d.ss || '00')}</span>
          </div>
          <div class="wr-clock-date wr-cut">${esc(d.fecha || '')}</div>
        </div>
        <div class="wr-clock-orb">
          <svg width="86" height="48" viewBox="0 0 86 48" aria-hidden="true">
            <path d="M13 42 A30 30 0 0 1 73 42" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2" stroke-dasharray="2 3"/>
            <path d="M13 42 A30 30 0 0 1 ${sx.toFixed(1)} ${sy.toFixed(1)}" fill="none" stroke="var(--wr-ac)" stroke-width="2.4" stroke-linecap="round"/>
            <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.2" fill="#ffffff"/>
            <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="8" fill="var(--wr-ac)" opacity="0.32"/>
          </svg>
          <div style="display:flex;align-items:center;gap:5px;margin-top:2px">
            ${svgLuna(luna.f, 18)}
            <span class="wr-clock-phase">${esc(luna.nombre)}</span>
          </div>
        </div>
      </div>`;
    }

    if (tipo === 'w_altar_musica') {
      const bars = [];
      const aud = Array.isArray(d.audio) && d.audio.length ? d.audio : null;
      for (let i = 0; i < 12; i++) {
        const v = aud ? (aud[Math.min(aud.length - 1, Math.floor(i * aud.length / 12))] || 0.12) : 0.18;
        const h = Math.max(16, Math.min(100, Math.round((d.sonando ? v : 0.12) * 100)));
        bars.push(`<span class="wr-music-bar" data-mb="${i}" style="height:${h}%"></span>`);
      }
      const art = d.caratula
        ? `<img class="wr-vinyl-art" src="${esc(d.caratula)}" alt="" onerror="this.style.display='none'">`
        : `<div class="wr-vinyl-fallback"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>`;
      const spinDelay = d.sonando ? ` style="animation-delay:-${((Date.now() / 1000) % 14).toFixed(2)}s"` : '';
      return `<div class="wr-row">
        <div class="wr-vinyl-wrap">
          <div class="wr-vinyl-halo"></div>
          <div class="wr-vinyl-disc ${d.sonando ? 'girando' : ''}"${spinDelay}>${art}</div>
        </div>
        <div class="wr-music-info">
          <div class="wr-tag"><span class="wr-tag-dot"></span>${d.sonando ? 'REPRODUCIENDO' : 'EN PAUSA'}</div>
          <div class="wr-music-title wr-cut">${esc(d.cancion || 'Sin música activa')}</div>
          <div class="wr-music-artist wr-cut">${esc(d.artista || 'Abre Spotify o YouTube')}</div>
          <div class="wr-prog-track"><div class="wr-prog-fill" style="width:${Math.max(4, Math.min(100, Number(d.progreso) || 0))}%"></div></div>
          <div class="wr-music-bars">${bars.join('')}</div>
        </div>
      </div>`;
    }

    if (tipo === 'w_espectro_prisma') {
      const aud = Array.isArray(d.audio) && d.audio.length ? d.audio : null;
      const top = [], bot = [];
      for (let i = 0; i < 24; i++) {
        const v = aud ? (aud[Math.min(aud.length - 1, Math.floor(i * aud.length / 24))] || 0.1) : 0.18;
        const h = Math.max(10, Math.min(100, Math.round(v * 100)));
        top.push(`<span class="wr-spec-col" data-sp="${i}" style="height:${h}%"></span>`);
        bot.push(`<span class="wr-spec-col mir" data-spm="${i}" style="height:${Math.max(10, Math.round(h * 0.72))}%"></span>`);
      }
      return `<div class="wr-spec-head">
        <div class="wr-tag"><span class="wr-tag-dot"></span>ESPECTRO PRISMA</div>
        <span class="wr-pill wr-cut" style="max-width:170px">♪ ${esc(d.cancion || 'Audio vivo')}</span>
      </div>
      <div class="wr-spec-wrap">
        <div class="wr-spec-top">${top.join('')}</div>
        <div class="wr-spec-axis"></div>
        <div class="wr-spec-bot">${bot.join('')}</div>
      </div>`;
    }

    if (tipo === 'w_medidor_elemental') {
      const tercerLbl = d.gpu != null ? 'GPU' : (d.disco != null ? 'SSD' : 'BAT');
      const tercerVal = Math.round(Number(d.gpu != null ? d.gpu : (d.disco != null ? d.disco : d.bateria)) || 0);
      const items = [
        { k: 'CPU', v: Math.round(Number(d.cpu) || 0) },
        { k: 'RAM', v: Math.round(Number(d.ram) || 0) },
        { k: tercerLbl, v: tercerVal },
      ];
      return `<div class="wr-tag" style="margin-bottom:2px"><span class="wr-tag-dot"></span>MEDIDOR ELEMENTAL</div>
      <div class="wr-orbs-grid">
        ${items.map((it, idx) => `<div class="wr-orb-item">
          <div class="wr-orb-box">
            ${svgAnillo(it.v, 28, `wrOrb_${uid}_${idx}`)}
            <span class="wr-orb-val">${it.v}<small>%</small></span>
          </div>
          <span class="wr-orb-lbl">${it.k}</span>
        </div>`).join('')}
      </div>`;
    }

    if (tipo === 'w_calendario_lunar') {
      const anio = ahora.getFullYear(), mes = ahora.getMonth(), hoy = ahora.getDate();
      const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
      const primero = new Date(anio, mes, 1);
      const offset = (primero.getDay() + 6) % 7; // lunes=0
      const diasMes = new Date(anio, mes + 1, 0).getDate();
      const diasAnt = new Date(anio, mes, 0).getDate();
      const celdas = [];
      for (let i = 0; i < 42; i++) {
        const num = i - offset + 1;
        if (num < 1) celdas.push(`<span class="wr-cal-day otro">${diasAnt + num}</span>`);
        else if (num > diasMes) celdas.push(`<span class="wr-cal-day otro">${num - diasMes}</span>`);
        else celdas.push(`<span class="wr-cal-day${num === hoy ? ' hoy' : ''}">${num}</span>`);
      }
      return `<div class="wr-cal-head">
        <span class="wr-cal-mes">${esc(meses[mes])} ${anio}</span>
        <span class="wr-pill">${svgLuna(luna.f, 14)} ${esc(luna.nombre)}</span>
      </div>
      <div class="wr-cal-div"></div>
      <div class="wr-cal-grid">
        ${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(x => `<span class="wr-cal-dow">${x}</span>`).join('')}
        ${celdas.join('')}
      </div>`;
    }

    if (tipo === 'w_brujula_clima') {
      const esNoche = ahora.getHours() < 6 || ahora.getHours() >= 19;
      const temp = d.clima_temp != null ? Math.round(Number(d.clima_temp)) : 21;
      return `<div class="wr-row">
        <div class="wr-wx-left">
          ${svgClima(d.clima_cod, esNoche)}
          <div class="wr-wx-temp">${temp}°</div>
          <div class="wr-wx-meta">
            <div class="wr-tag"><span class="wr-tag-dot"></span>CLIMA</div>
            <div class="wr-wx-cond wr-cut">${esc(d.clima_desc || 'Despejado')}</div>
            <div class="wr-wx-city wr-cut">${esc((inst && inst.texto) || d.ciudad || 'Tu ciudad')}</div>
          </div>
        </div>
        ${svgBrujula()}
      </div>`;
    }

    if (tipo === 'w_pergamino_notas') {
      const lineasCustom = inst && inst.texto && inst.texto.trim()
        ? inst.texto.split(/\r?\n|\|/).map(s => s.trim()).filter(Boolean)
        : null;
      const notas = lineasCustom || (Array.isArray(d.notas) && d.notas.length ? d.notas : ['Añade notas desde el Menú rápido', 'O escribe una frase en el inspector']);
      return `<div class="wr-scroll-head">
        <div class="wr-tag"><span class="wr-tag-dot"></span>PERGAMINO DE NOTAS</div>
        <span class="wr-pill">${notas.length}</span>
      </div>
      <div class="wr-scroll-list">
        ${notas.slice(0, 3).map(n => `<div class="wr-scroll-item"><span class="wr-scroll-star">✦</span><span class="wr-cut">${esc(typeof n === 'string' ? n : (n.texto || n.titulo || ''))}</span></div>`).join('')}
      </div>`;
    }

    if (tipo === 'w_reloj_enfoque') {
      const seg = Math.max(0, Number(d.enfoque_seg != null ? d.enfoque_seg : 1500));
      const tot = Math.max(60, Number(d.enfoque_total || 1500));
      const pct = Math.round(((tot - seg) / tot) * 100) || 68;
      const mm = String(Math.floor(seg / 60)).padStart(2, '0');
      const ss = String(Math.floor(seg % 60)).padStart(2, '0');
      const rondas = Number(d.enfoque_rondas || 2);
      return `<div class="wr-row">
        <div class="wr-pom-ring">
          ${svgAnillo(pct, 36, `wrPom_${uid}`)}
          <span class="wr-pom-time">${mm}:${ss}</span>
        </div>
        <div class="wr-pom-info">
          <div class="wr-tag"><span class="wr-tag-dot"></span>ENFOQUE ASTRAL</div>
          <div style="font-size:13.5px;font-weight:700" class="wr-cut">${esc((inst && inst.texto) || 'Sesión profunda')}</div>
          <div class="wr-pom-gems">${[0, 1, 2, 3].map(i => `<span class="wr-gem-dot${i < rondas ? ' on' : ''}"></span>`).join('')}</div>
          <div style="font-size:10.5px;color:var(--wr-mut)">Ciclo ${rondas}/4 · Pomodoro</div>
        </div>
      </div>`;
    }

    if (tipo === 'w_gema_energia') {
      const pct = d.bateria == null ? 100 : Math.max(0, Math.min(100, Math.round(Number(d.bateria))));
      const estado = d.bateria == null ? 'Corriente directa' : (d.cargando ? '⚡ Cargando' : 'En batería');
      return `<div class="wr-bat-head">
        <div>
          <div class="wr-tag"><span class="wr-tag-dot"></span>GEMA DE ENERGÍA</div>
          <div style="font-size:11px;color:var(--wr-mut);margin-top:2px">${esc(estado)}</div>
        </div>
        <div class="wr-bat-pct">${pct}<small>%</small></div>
      </div>
      <div class="wr-bat-shell"><div class="wr-bat-fill" style="width:${Math.max(6, pct)}%"></div></div>`;
    }

    if (tipo === 'w_tarjeta_personaje') {
      const frase = (inst && inst.texto && inst.texto.trim()) || 'Que la noche guarde tu ritmo.';
      const img = d.retrato
        ? `<img class="wr-char-img" src="${esc(d.retrato)}" alt="" onerror="this.style.display='none'">`
        : `<div class="wr-char-fallback">✦</div>`;
      return `<div class="wr-row">
        <div class="wr-char-frame">
          <div class="wr-char-ring"></div>
          ${img}
        </div>
        <div class="wr-char-info">
          <div class="wr-tag"><span class="wr-tag-dot"></span>${esc(d.saludo || 'Buenas noches')} ✦</div>
          <div class="wr-char-name wr-cut">${esc(d.tema || 'Wallposelenia')}</div>
          <div class="wr-char-quote">${esc(frase)}</div>
        </div>
      </div>`;
    }

    // Widget propio del usuario (visual declarativo o HTML/CSS sanitizado)
    const vars = varsDeDatos(d, inst);
    if (def.html_custom && def.html_custom.trim()) {
      const scopeId = `wrc_${uid}`;
      const htmlVars = sustituirTexto(sanitizarHtmlCliente(def.html_custom), Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, esc(v)])));
      const css = def.css_custom ? `<style>${scopeCss(def.css_custom, `[data-wr-scope="${scopeId}"]`)}</style>` : '';
      return `${css}<div class="wr-usr-custom" data-wr-scope="${scopeId}">${htmlVars}</div>`;
    }
    const tit = sustituirTexto(def.titulo || def.nombre || 'MI WIDGET', vars);
    const val = sustituirTexto(def.valor || '{{hora}}', vars);
    const sub = sustituirTexto((inst && inst.texto) || def.subtitulo || '', vars);
    const barraStr = def.barra ? sustituirTexto(def.barra, vars) : '';
    const barraNum = barraStr ? parseFloat(barraStr.replace(/[^0-9.]/g, '')) : NaN;
    return `<div class="wr-tag"><span class="wr-tag-dot"></span><span class="wr-cut">${esc(tit)}</span></div>
      <div class="wr-usr-val wr-cut">${esc(val)}</div>
      ${sub ? `<div class="wr-usr-sub wr-cut">${esc(sub)}</div>` : ''}
      ${Number.isFinite(barraNum) ? `<div class="wr-prog-track" style="margin-top:8px"><div class="wr-prog-fill" style="width:${Math.max(2, Math.min(100, barraNum))}%"></div></div>` : ''}`;
  }

  function resolverEstiloEfectivo(def, inst, shellCfg) {
    const pick = (inst && inst.ornamento) || (def && def.ornamento) || (shellCfg && shellCfg.estilo) || '';
    if (pick && pick !== 'auto') return pick;
    return 'liso';
  }

  function renderHtml(def, inst, datos, paleta, shellCfg) {
    const d = Object.assign(datosDemo(datos && datos.tema), datos || {});
    const eff = resolverEstiloEfectivo(def, inst, shellCfg);
    const st = ESTILOS_SHELL[eff] || null;
    const ac1 = (inst && inst.acento) || (def && def.acento) || (st && st.ac) || (paleta && paleta.ac1) || '';
    const ac2 = (inst && inst.acento) ? ((paleta && paleta.ac2) || (st && st.ac2) || '') : ((st && st.ac2) || (paleta && paleta.ac2) || '');
    const pan = (st && st.pan) || (paleta && paleta.base) || '';
    const barraOp = shellCfg && shellCfg.opacidad != null ? Number(shellCfg.opacidad) : 68;
    const sinFondo = barraOp <= 0;
    const vidrioPct = Math.max(24, Math.min(92, Math.round(barraOp)));
    const op = inst && inst.opacidad != null ? Math.max(0.2, Math.min(1, inst.opacidad / 100)) : 1;
    const style = [
      pan ? `--wr-pan:${pan}` : '',
      ac1 ? `--wr-ac:${ac1}` : '',
      ac2 ? `--wr-ac2:${ac2}` : '',
      `--wr-vidrio:${vidrioPct}%`,
      op < 0.999 ? `opacity:${op.toFixed(2)}` : '',
    ].filter(Boolean).join(';');
    return `<div class="wr-card${sinFondo ? ' wr-sin-fondo' : ''}" data-tipo="${esc(def.id)}" data-orn="${esc(eff)}" style="${style}">
      ${sinFondo ? '' : svgOrnamento(eff)}
      <div class="wr-body">${renderContenido(def, inst || {}, d)}</div>
    </div>`;
  }

  function actualizarAudioEnDom(raiz, bandas) {
    if (!raiz || !Array.isArray(bandas) || !bandas.length) return;
    raiz.querySelectorAll('.wr-music-bar[data-mb]').forEach((el) => {
      const i = Number(el.dataset.mb) || 0;
      const v = bandas[Math.min(bandas.length - 1, Math.floor(i * bandas.length / 12))] || 0.08;
      el.style.height = `${Math.max(14, Math.min(100, Math.round(v * 100)))}%`;
    });
    raiz.querySelectorAll('.wr-spec-col[data-sp]').forEach((el) => {
      const i = Number(el.dataset.sp) || 0;
      const v = bandas[Math.min(bandas.length - 1, Math.floor(i * bandas.length / 24))] || 0.08;
      el.style.height = `${Math.max(10, Math.min(100, Math.round(v * 100)))}%`;
    });
    raiz.querySelectorAll('.wr-spec-col[data-spm]').forEach((el) => {
      const i = Number(el.dataset.spm) || 0;
      const v = bandas[Math.min(bandas.length - 1, Math.floor(i * bandas.length / 24))] || 0.08;
      el.style.height = `${Math.max(10, Math.min(100, Math.round(v * 72)))}%`;
    });
  }

  global.WidgetsRust = {
    inyectarEstilos,
    datosDemo,
    renderHtml,
    actualizarAudioEnDom,
    faseLunar,
    ESTILOS_SHELL,
    resolverEstiloEfectivo,
    ORNAMENTOS: [
      { id: '', nombre: 'Como la barra y el menú (auto)' },
      { id: 'liso', nombre: 'Liso (cristal limpio)' },
      { id: 'viento', nombre: 'Viento · Lira y brisa' },
      { id: 'roca', nombre: 'Roca · Gema de ámbar' },
      { id: 'rayo', nombre: 'Rayo · Tomoe eléctrico' },
      { id: 'hoja', nombre: 'Hoja · Enredadera viva' },
      { id: 'marea', nombre: 'Marea · Gota y olas' },
      { id: 'llama', nombre: 'Llama · Sol y brasas' },
      { id: 'escarcha', nombre: 'Escarcha · Tiara de hielo' },
      { id: 'carmesi', nombre: 'Carmesí · Hojas y rubí' },
      { id: 'luna', nombre: 'Luna nueva · Alas astrales' },
      { id: 'mecanismo', nombre: 'Mecanismo · Engranajes' },
      { id: 'abismo', nombre: 'Abismo · Anillo cósmico' },
      { id: 'experimento', nombre: 'Experimento · Celda y pulso' },
      { id: 'filigrana', nombre: 'Filigrana clásica' },
      { id: 'lunar', nombre: 'Lunar clásico' },
      { id: 'prisma', nombre: 'Prisma clásico' },
      { id: 'gema', nombre: 'Gema clásica' },
    ],
    VARIABLES: [
      { k: '{{hora}}', d: 'Hora actual' },
      { k: '{{fecha}}', d: 'Fecha' },
      { k: '{{cpu}}', d: 'CPU %' },
      { k: '{{ram}}', d: 'RAM %' },
      { k: '{{gpu}}', d: 'GPU %' },
      { k: '{{bateria}}', d: 'Batería %' },
      { k: '{{cancion}}', d: 'Canción' },
      { k: '{{artista}}', d: 'Artista' },
      { k: '{{tema}}', d: 'Fondo activo' },
      { k: '{{saludo}}', d: 'Saludo' },
      { k: '{{clima}}', d: 'Clima °' },
      { k: '{{ciudad}}', d: 'Ciudad' },
    ],
  };
})(window);
