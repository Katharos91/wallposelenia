// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Motor 100 % nativo en Rust para extracción de paletas en OKLab (k-means + contraste WCAG >= 4.5:1),
//! exportación completa (incluido `vivaldi_tema.zip`) y aplicación directa a Windows Terminal, Obsidian,
//! GlazeWM, Discord y Spicetify — cero dependencia de Python, NumPy ni OpenCV.

use serde_json::{json, Value};
use std::io::Cursor;
use std::path::{Path, PathBuf};

const ALFA_PANEL: f64 = 0.88;

fn lin_s(c: f64) -> f64 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}
fn gam_s(c: f64) -> f64 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.0031308 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 }
}
fn rgb_oklab(rgb: [f64; 3]) -> [f64; 3] {
    let (r, g, b) = (lin_s(rgb[0]), lin_s(rgb[1]), lin_s(rgb[2]));
    let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
    let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
    let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
    [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
}
fn oklab_rgb(l: f64, a: f64, b: f64) -> [f64; 3] {
    let l_ = (l + 0.3963377774 * a + 0.2158037573 * b).powi(3);
    let m_ = (l - 0.1055613458 * a - 0.0638541728 * b).powi(3);
    let s_ = (l - 0.0894841775 * a - 1.291485548 * b).powi(3);
    [
        gam_s(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
        gam_s(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
        gam_s(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
    ]
}
fn rgb_a_hex(rgb: [f64; 3]) -> String {
    let ch = |v: f64| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{:02x}{:02x}{:02x}", ch(rgb[0]), ch(rgb[1]), ch(rgb[2]))
}
pub fn hex_a_rgb(h: &str) -> [f64; 3] {
    if h.len() == 7 && h.starts_with('#') {
        let r = u8::from_str_radix(&h[1..3], 16).unwrap_or(16) as f64 / 255.0;
        let g = u8::from_str_radix(&h[3..5], 16).unwrap_or(20) as f64 / 255.0;
        let b = u8::from_str_radix(&h[5..7], 16).unwrap_or(31) as f64 / 255.0;
        return [r, g, b];
    }
    [0.06, 0.08, 0.12]
}
fn lum(rgb: [f64; 3]) -> f64 {
    0.2126 * lin_s(rgb[0]) + 0.7152 * lin_s(rgb[1]) + 0.0722 * lin_s(rgb[2])
}
pub fn contraste(a: &str, b: &str) -> f64 {
    let (la, lb) = (lum(hex_a_rgb(a)), lum(hex_a_rgb(b)));
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}
pub fn mezcla(a: &str, b: &str, t: f64) -> String {
    let (ra, rb) = (hex_a_rgb(a), hex_a_rgb(b));
    let t = t.clamp(0.0, 1.0);
    rgb_a_hex([
        ra[0] * t + rb[0] * (1.0 - t),
        ra[1] * t + rb[1] * (1.0 - t),
        ra[2] * t + rb[2] * (1.0 - t),
    ])
}
fn lch(l: f64, mut c: f64, h_deg: f64) -> String {
    let rad = h_deg.to_radians();
    let (ca, sa) = (rad.cos(), rad.sin());
    let (mut av, mut bv) = (0.0, 0.0);
    for _ in 0..40 {
        av = c * ca;
        bv = c * sa;
        let l_ = (l + 0.3963377774 * av + 0.2158037573 * bv).powi(3);
        let m_ = (l - 0.1055613458 * av - 0.0638541728 * bv).powi(3);
        let s_ = (l - 0.0894841775 * av - 1.291485548 * bv).powi(3);
        let lin = [
            4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
            -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
            -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
        ];
        if lin.iter().all(|&v| (-0.002..=1.002).contains(&v)) {
            break;
        }
        c *= 0.93;
    }
    rgb_a_hex(oklab_rgb(l, av, bv))
}
fn ajustar(mut l: f64, c: f64, h: f64, fondo: &str, minimo: f64, paso: f64) -> String {
    for _ in 0..60 {
        let cand = lch(l, c, h);
        if contraste(&cand, fondo) >= minimo {
            return cand;
        }
        l += paso;
    }
    lch(l.clamp(0.05, 0.99), c * 0.3, h)
}
fn dist_hue(a: f64, b: f64) -> f64 {
    let d = (a - b).abs() % 360.0;
    d.min(360.0 - d)
}

/// Construye la estructura completa `paleta.json` (roles, rice, retro, contraste, vivaldi) a partir de 5 hex.
pub fn construir_paleta_manual(fondo: &str, acento: &str, acento2: &str, claro: &str, oscuro: &str, origen: &str, vivaldi_opc: Option<Value>) -> Value {
    let ef = mezcla(fondo, "#ffffff", ALFA_PANEL);
    let ok = ajustar(0.80, 0.13, 150.0, &ef, 4.5, 0.015);
    let mal = ajustar(0.74, 0.15, 20.0, &ef, 4.5, 0.015);
    let mut tenue = mezcla(claro, fondo, 0.80);
    if contraste(&tenue, &ef) < 4.5 {
        tenue = mezcla(claro, fondo, 0.90);
    }
    let lf = rgb_oklab(hex_a_rgb(fondo));
    let l1 = rgb_oklab(hex_a_rgb(acento));
    let l2 = rgb_oklab(hex_a_rgb(acento2));
    let ho = (lf[2].atan2(lf[1]).to_degrees() + 360.0) % 360.0;
    let co = lf[1].hypot(lf[2]);
    let h1 = (l1[2].atan2(l1[1]).to_degrees() + 360.0) % 360.0;
    let c1 = l1[1].hypot(l1[2]);
    let h2 = (l2[2].atan2(l2[1]).to_degrees() + 360.0) % 360.0;
    let c2 = l2[1].hypot(l2[2]);

    let cont1 = lch(0.34, (c1 * 0.55).clamp(0.04, 0.10), h1);
    let sobre1 = ajustar(0.92, (c1 * 0.35).clamp(0.02, 0.07), h1, &cont1, 4.5, 0.015);
    let sobre_prim = if contraste(oscuro, acento) >= 4.5 { oscuro } else { "#000000" };
    let sup_alta = lch((lf[0] + 0.07).clamp(0.18, 0.36), co.min(0.09), ho);

    let mut out = json!({
        "fondo": fondo, "acento": acento, "acento2": acento2, "claro": claro, "oscuro": oscuro,
        "origen": origen,
        "rice": { "panel": fondo, "fg": claro, "tenue": tenue, "ac": acento, "ac2": acento2, "ok": ok, "mal": mal },
        "roles": {
            "primario": acento, "sobre_primario": sobre_prim,
            "contenedor_primario": cont1, "sobre_contenedor_primario": sobre1,
            "secundario": acento2, "contenedor_secundario": lch(0.32, (c2 * 0.5).clamp(0.03, 0.09), h2),
            "superficie": fondo, "superficie_alta": sup_alta,
            "contorno": lch(0.62, (co * 0.6).min(0.05), ho), "contorno_suave": lch(0.40, (co * 0.6).min(0.05), ho)
        },
        "contraste": {
            "texto/panel": (contraste(claro, &ef) * 100.0).round() / 100.0,
            "acento/panel": (contraste(acento, &ef) * 100.0).round() / 100.0,
            "acento2/panel": (contraste(acento2, &ef) * 100.0).round() / 100.0,
        }
    });
    if let Some(v) = vivaldi_opc {
        if v.is_object() {
            out.as_object_mut().unwrap().insert("vivaldi".into(), v);
        }
    }
    out
}

/// Extrae una paleta de 5 colores en OKLab directamente desde un archivo PNG/JPEG usando k-means determinista (< 25 ms, cero Python).
pub fn extraer_paleta_imagen(ruta: &Path, origen: &str) -> Result<Value, String> {
    let img = image::open(ruta).map_err(|e| format!("no pude abrir {}: {e}", ruta.display()))?;
    let small = img.thumbnail(140, 140).to_rgb8();
    let mut px: Vec<[f64; 3]> = Vec::with_capacity((small.width() * small.height()) as usize);
    for p in small.pixels() {
        px.push(rgb_oklab([p[0] as f64 / 255.0, p[1] as f64 / 255.0, p[2] as f64 / 255.0]));
    }
    if px.is_empty() {
        return Err("imagen vacía".into());
    }
    // K-Means (k = 8) con inicialización determinista espaciada (rápido y reproducible)
    const K: usize = 8;
    let mut cen = [[0.0f64; 3]; K];
    for i in 0..K {
        cen[i] = px[(i * px.len()) / K];
    }
    let mut lbl = vec![0usize; px.len()];
    for _ in 0..18 {
        let mut sums = [[0.0f64; 3]; K];
        let mut cnts = [0usize; K];
        for (idx, p) in px.iter().enumerate() {
            let mut best = 0;
            let mut bd = f64::INFINITY;
            for (k, c) in cen.iter().enumerate() {
                let d = (p[0] - c[0]).powi(2) + (p[1] - c[1]).powi(2) + (p[2] - c[2]).powi(2);
                if d < bd { bd = d; best = k; }
            }
            lbl[idx] = best;
            sums[best][0] += p[0]; sums[best][1] += p[1]; sums[best][2] += p[2];
            cnts[best] += 1;
        }
        let mut delta = 0.0f64;
        for k in 0..K {
            if cnts[k] > 0 {
                let n = cnts[k] as f64;
                let nv = [sums[k][0] / n, sums[k][1] / n, sums[k][2] / n];
                delta = delta.max((nv[0] - cen[k][0]).abs() + (nv[1] - cen[k][1]).abs() + (nv[2] - cen[k][2]).abs());
                cen[k] = nv;
            }
        }
        if delta < 1e-4 { break; }
    }
    let mut cnts = [0usize; K];
    for &l in &lbl { cnts[l] += 1; }
    let total = px.len() as f64;

    // Fondo y oscuro desde la mitad más oscura de la lámina
    let mut ls: Vec<f64> = px.iter().map(|p| p[0]).collect();
    ls.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let med = ls[ls.len() / 2];
    let (mut mo, mut mn) = ([0.0; 3], 0.0);
    for p in &px {
        if p[0] <= med { mo[0] += p[0]; mo[1] += p[1]; mo[2] += p[2]; mn += 1.0; }
    }
    if mn > 0.0 { mo[0] /= mn; mo[1] /= mn; mo[2] /= mn; }
    let co = mo[1].hypot(mo[2]);
    let ho = (mo[2].atan2(mo[1]).to_degrees() + 360.0) % 360.0;
    let fondo = lch((mo[0] * 0.45).clamp(0.14, 0.27), (co * 0.8).min(0.09), ho);
    let oscuro = lch(0.13, (co * 0.5).min(0.05), ho);

    let mut claro_i = 0;
    for k in 1..K { if cen[k][0] > cen[claro_i][0] { claro_i = k; } }
    let claro_c = cen[claro_i][1].hypot(cen[claro_i][2]);
    let claro_h = (cen[claro_i][2].atan2(cen[claro_i][1]).to_degrees() + 360.0) % 360.0;
    let claro = lch(0.965, (claro_c * 0.3).min(0.03), claro_h);
    let ef = mezcla(&fondo, "#ffffff", ALFA_PANEL);

    // Acentos: croma alto con presencia; el segundo con tono distinto (>= 45°)
    let mut orden: Vec<(usize, f64, f64, f64)> = (0..K)
        .map(|k| {
            let c = cen[k][1].hypot(cen[k][2]);
            let h = (cen[k][2].atan2(cen[k][1]).to_degrees() + 360.0) % 360.0;
            let score = c * (cnts[k] as f64 / total).sqrt();
            (k, score, c, h)
        })
        .filter(|x| x.2 > 0.05)
        .collect();
    orden.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let (h1, c1, l1) = if let Some(&(k, _, c, h)) = orden.first() {
        (h, c, cen[k][0])
    } else {
        (claro_h, 0.10, 0.80)
    };
    let (h2, c2, l2) = if let Some(&(k, _, c, h)) = orden.iter().find(|x| dist_hue(x.3, h1) >= 45.0) {
        (h, c, cen[k][0])
    } else {
        ((h1 + 150.0) % 360.0, c1.max(0.10), 0.78)
    };
    let acento = ajustar(l1.clamp(0.74, 0.90), c1.clamp(0.09, 0.20), h1, &ef, 4.5, 0.015);
    let acento2 = ajustar(l2.clamp(0.72, 0.90), c2.clamp(0.08, 0.18), h2, &ef, 4.5, 0.015);

    Ok(construir_paleta_manual(
        &fondo, &acento, &acento2, &claro, &oscuro, origen,
        Some(json!({ "accentOnWindow": true, "transparencyTabs": true, "incluirFondo": true, "radius": 10 })),
    ))
}

/// Escritor ZIP minimalista (método Store, 100 % estándar, cero dependencias extra fuera de `crc32fast`).
fn escribir_zip_store(entradas: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();
    for (nom, data) in entradas {
        let nb = nom.as_bytes();
        let crc = crc32fast::hash(data);
        let len = data.len() as u32;
        let offset = out.len() as u32;
        out.extend_from_slice(&0x04034b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version
        out.extend_from_slice(&0u16.to_le_bytes());  // flags
        out.extend_from_slice(&0u16.to_le_bytes());  // method = store
        out.extend_from_slice(&0u32.to_le_bytes());  // time/date
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&len.to_le_bytes());
        out.extend_from_slice(&len.to_le_bytes());
        out.extend_from_slice(&(nb.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(nb);
        out.extend_from_slice(data);

        central.extend_from_slice(&0x02014b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&len.to_le_bytes());
        central.extend_from_slice(&len.to_le_bytes());
        central.extend_from_slice(&(nb.len() as u16).to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(nb);
    }
    let cd_offset = out.len() as u32;
    let cd_size = central.len() as u32;
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x06054b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&(entradas.len() as u16).to_le_bytes());
    out.extend_from_slice(&(entradas.len() as u16).to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

pub fn exportar_todos_archivos(p: &Value, carpeta_export: &Path, imagen: Option<&Path>, nombre: &str, vivaldi_uuid: &str, vscode_cols: &Value) {
    let _ = std::fs::create_dir_all(carpeta_export);
    let gs = |k: &str, d: &'static str| p.get(k).and_then(Value::as_str).unwrap_or(d);
    let (fondo, acento, acento2, claro, oscuro) = (
        gs("fondo", "#10141f"), gs("acento", "#9bb8ff"), gs("acento2", "#d9a0e0"),
        gs("claro", "#f2f4f8"), gs("oscuro", "#0a0d14"),
    );
    let sup = p.get("roles").and_then(|r| r.get("superficie_alta")).and_then(Value::as_str)
        .map(String::from).unwrap_or_else(|| mezcla(fondo, "#ffffff", 0.92));
    let sobre = p.get("roles").and_then(|r| r.get("sobre_primario")).and_then(Value::as_str).unwrap_or(oscuro);
    let tenue = p.get("rice").and_then(|r| r.get("tenue")).and_then(Value::as_str)
        .map(String::from).unwrap_or_else(|| mezcla(claro, fondo, 0.72));
    let opc = p.get("vivaldi").and_then(Value::as_object);
    let radio = opc.and_then(|o| o.get("radius")).and_then(Value::as_i64).unwrap_or(10).clamp(0, 14);
    let en_ventana = opc.and_then(|o| o.get("accentOnWindow")).and_then(Value::as_bool).unwrap_or(true);
    let transp = opc.and_then(|o| o.get("transparencyTabs")).and_then(Value::as_bool).unwrap_or(true);
    let inc_bg = opc.and_then(|o| o.get("incluirFondo")).and_then(Value::as_bool).unwrap_or(true) && imagen.is_some_and(Path::is_file);

    let _ = std::fs::write(carpeta_export.join("paleta.css"), format!(
        "/* Paleta de Wallposelenia Studio ({nombre}) */\n:root {{\n  --fn-fondo: {fondo};\n  --fn-acento: {acento};\n  --fn-acento2: {acento2};\n  --fn-claro: {claro};\n  --fn-oscuro: {oscuro};\n}}\n"
    ));
    let viv_css = format!(
        "/* Vivaldi CSS Mod — Flor de Noche ({nombre}) */\n:root, #browser {{\n  --fn-fondo: {fondo};\n  --fn-superficie: {sup};\n  --fn-acento: {acento};\n  --fn-acento2: {acento2};\n  --fn-claro: {claro};\n  --fn-oscuro: {oscuro};\n  --fn-sobre-acento: {sobre};\n  --fn-radio: {radio}px;\n}}\n#browser .UrlBar-AddressField {{\n  border-color: color-mix(in oklab, var(--fn-claro) 16%, transparent);\n  background-color: color-mix(in oklab, var(--fn-oscuro) 82%, var(--fn-fondo));\n}}\n#browser .UrlBar-AddressField:focus-within {{\n  border-color: var(--fn-acento);\n  box-shadow: 0 0 0 2px color-mix(in oklab, var(--fn-acento) 32%, transparent);\n}}\n"
    );
    let _ = std::fs::write(carpeta_export.join("vivaldi_hud.css"), &viv_css);
    let _ = std::fs::write(
        carpeta_export.join("vscode_tema.json"),
        serde_json::to_string_pretty(&json!({ "workbench.colorCustomizations": vscode_cols })).unwrap_or_default(),
    );
    let _ = std::fs::write(carpeta_export.join("obsidian_paleta.css"), obsidian_css(p, nombre));
    let _ = std::fs::write(carpeta_export.join("firefox_zen_userChrome.css"), format!(
        "/* Firefox / Zen userChrome.css — Wallposelenia ({nombre}) */\n:root {{\n  --toolbar-bgcolor: {fondo} !important;\n  --lwt-accent-color: {oscuro} !important;\n  --toolbar-color: {claro} !important;\n  --toolbar-field-background-color: {oscuro} !important;\n  --toolbar-field-color: {claro} !important;\n  --toolbar-field-focus-border-color: {acento} !important;\n  --tab-selected-bgcolor: {sup} !important;\n  --lwt-tab-line-color: {acento} !important;\n  --zen-primary-color: {acento} !important;\n}}\n"
    ));
    let _ = std::fs::write(carpeta_export.join("spicetify_color.ini"), format!(
        "; Spicetify color.ini — Wallposelenia ({nombre})\n[ptrp]\ntext = {}\nsubtext = {}\nmain = {}\nsidebar = {}\nplayer = {}\ncard = {}\nshadow = 000000\nselected-row = {}\nbutton = {}\nbutton-active = {}\n",
        claro.trim_start_matches('#').to_uppercase(),
        tenue.trim_start_matches('#').to_uppercase(),
        oscuro.trim_start_matches('#').to_uppercase(),
        fondo.trim_start_matches('#').to_uppercase(),
        fondo.trim_start_matches('#').to_uppercase(),
        sup.trim_start_matches('#').to_uppercase(),
        acento.trim_start_matches('#').to_uppercase(),
        acento.trim_start_matches('#').to_uppercase(),
        acento2.trim_start_matches('#').to_uppercase(),
    ));
    let _ = std::fs::write(carpeta_export.join("discord_vencord.theme.css"), format!(
        "/**\n * @name Flor de Noche · {nombre}\n * @author Wallposelenia Studio\n * @version 1.0.0\n */\n:root, .theme-dark {{\n  --bg-overlay-app-frame: {oscuro};\n  --background-primary: {fondo};\n  --background-secondary: {oscuro};\n  --background-floating: {sup};\n  --background-accent: {acento};\n  --text-normal: {claro};\n  --text-muted: {tenue};\n  --brand-experiment: {acento};\n  --mention-foreground: {acento2};\n}}\n"
    ));
    let _ = std::fs::write(carpeta_export.join("glazewm_colores.yaml"), format!(
        "# Fragmento GlazeWM v3 ({nombre})\nwindow_effects:\n  focused_window:\n    border:\n      enabled: true\n      color: '{acento}'\n  other_windows:\n    border:\n      enabled: true\n      color: '{fondo}'\n"
    ));
    let esq_wt = terminal_esquema_json(p);
    let _ = std::fs::write(
        carpeta_export.join("windows_terminal_esquema.json"),
        serde_json::to_string_pretty(&esq_wt).unwrap_or_default(),
    );

    let viv_json = serde_json::to_string_pretty(&json!({
        "version": 1, "engineVersion": 1, "id": vivaldi_uuid,
        "name": format!("Flor de Noche · {nombre}"), "url": "",
        "colorBg": fondo, "colorFg": claro, "colorAccentBg": acento,
        "colorHighlightBg": acento2, "colorWindowBg": oscuro,
        "accentOnWindow": en_ventana, "accentFromPage": false,
        "accentSaturationLimit": 0.85, "preferSystemAccent": false,
        "colorPosition": if en_ventana { "tabbar" } else { "unified" },
        "contrast": 0, "radius": radio,
        "alpha": if transp { 0.78 } else { 1.0 }, "blur": if transp { 10 } else { 0 },
        "dimBlurred": false, "simpleScrollbar": false,
        "transparencyTabBar": transp, "transparencyTabs": transp,
        "backgroundImage": if inc_bg { "background.jpg" } else { "" },
        "backgroundPosition": "stretch", "backgroundSource": "", "defaultBackground": ""
    })).unwrap_or_default();
    let _ = std::fs::write(carpeta_export.join("vivaldi_tema.json"), &viv_json);

    let mut bg_jpg: Option<Vec<u8>> = None;
    if inc_bg {
        if let Some(im_path) = imagen {
            if let Ok(im) = image::open(im_path) {
                let im2 = if im.width() > 1920 { im.thumbnail(1920, 1080) } else { im };
                let mut cur = Cursor::new(Vec::new());
                if im2.to_rgb8().write_to(&mut cur, image::ImageFormat::Jpeg).is_ok() {
                    bg_jpg = Some(cur.into_inner());
                }
            }
        }
    }
    let zip_bytes = if let Some(ref bg) = bg_jpg {
        escribir_zip_store(&[("settings.json", viv_json.as_bytes()), ("background.jpg", bg.as_slice())])
    } else {
        escribir_zip_store(&[("settings.json", viv_json.as_bytes())])
    };
    let _ = std::fs::write(carpeta_export.join("vivaldi_tema.zip"), zip_bytes);
}

fn terminal_esquema_json(p: &Value) -> Value {
    let gs = |k: &str, d: &'static str| p.get(k).and_then(Value::as_str).unwrap_or(d);
    let (fondo, acento, claro, oscuro) = (
        gs("fondo", "#10141f"), gs("acento", "#9bb8ff"), gs("claro", "#f2f4f8"), gs("oscuro", "#0a0d14"),
    );
    let ref_c = mezcla(fondo, "#ffffff", ALFA_PANEL);
    let red = ajustar(0.76, 0.12, 20.0, &ref_c, 4.5, 0.015);
    let green = ajustar(0.76, 0.12, 145.0, &ref_c, 4.5, 0.015);
    let yellow = ajustar(0.76, 0.12, 95.0, &ref_c, 4.5, 0.015);
    let blue = ajustar(0.76, 0.12, 255.0, &ref_c, 4.5, 0.015);
    let purple = ajustar(0.76, 0.12, 320.0, &ref_c, 4.5, 0.015);
    let cyan = ajustar(0.76, 0.12, 205.0, &ref_c, 4.5, 0.015);
    json!({
        "name": "Flor de Noche",
        "background": oscuro, "foreground": claro, "cursorColor": acento, "selectionBackground": fondo,
        "black": oscuro, "white": claro,
        "brightBlack": mezcla(claro, oscuro, 0.35), "brightWhite": "#ffffff",
        "red": red, "green": green, "yellow": yellow, "blue": blue, "purple": purple, "cyan": cyan,
        "brightRed": mezcla(&red, "#ffffff", 0.8),
        "brightGreen": mezcla(&green, "#ffffff", 0.8),
        "brightYellow": mezcla(&yellow, "#ffffff", 0.8),
        "brightBlue": mezcla(&blue, "#ffffff", 0.8),
        "brightPurple": mezcla(&purple, "#ffffff", 0.8),
        "brightCyan": mezcla(&cyan, "#ffffff", 0.8),
    })
}

fn obsidian_css(p: &Value, nombre: &str) -> String {
    let gs = |k: &str, d: &'static str| p.get(k).and_then(Value::as_str).unwrap_or(d);
    let (fondo, acento, acento2, claro, oscuro) = (
        gs("fondo", "#10141f"), gs("acento", "#9bb8ff"), gs("acento2", "#d9a0e0"),
        gs("claro", "#f2f4f8"), gs("oscuro", "#0a0d14"),
    );
    let sup = p.get("roles").and_then(|r| r.get("superficie_alta")).and_then(Value::as_str)
        .map(String::from).unwrap_or_else(|| mezcla(fondo, "#ffffff", 0.92));
    let sobre = p.get("roles").and_then(|r| r.get("sobre_primario")).and_then(Value::as_str).unwrap_or(oscuro);
    let tenue = p.get("rice").and_then(|r| r.get("tenue")).and_then(Value::as_str)
        .map(String::from).unwrap_or_else(|| mezcla(claro, fondo, 0.72));
    format!(
        "/* Snippet de paleta generado por Wallposelenia Studio ({nombre}) */\n\
         .theme-dark, .theme-light {{\n\
           color-scheme: dark;\n\
           --background-primary: {oscuro};\n\
           --background-primary-alt: {fondo};\n\
           --background-secondary: {fondo};\n\
           --background-secondary-alt: {sup};\n\
           --titlebar-background: {oscuro};\n\
           --titlebar-background-focused: {fondo};\n\
           --ribbon-background: {oscuro};\n\
           --tab-container-background: {oscuro};\n\
           --tab-background-active: {fondo};\n\
           --text-normal: {claro};\n\
           --text-muted: {tenue};\n\
           --text-accent: {acento};\n\
           --text-accent-hover: {acento2};\n\
           --color-accent: {acento};\n\
           --interactive-accent: {acento};\n\
           --text-on-accent: {sobre};\n\
         }}\n"
    )
}

fn wt_settings_path() -> Option<PathBuf> {
    let ld = PathBuf::from(std::env::var("LOCALAPPDATA").ok()?);
    if let Ok(rd) = std::fs::read_dir(ld.join("Packages")) {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with("Microsoft.WindowsTerminal_") {
                let c = e.path().join("LocalState").join("settings.json");
                if c.is_file() { return Some(c); }
            }
        }
    }
    let alt = ld.join("Microsoft").join("Windows Terminal").join("settings.json");
    alt.is_file().then_some(alt)
}

fn obsidian_vaults() -> Vec<PathBuf> {
    let Ok(ad) = std::env::var("APPDATA") else { return Vec::new() };
    let ob = Path::new(&ad).join("obsidian").join("obsidian.json");
    let Ok(txt) = std::fs::read_to_string(&ob) else { return Vec::new() };
    let Ok(v) = serde_json::from_str::<Value>(txt.trim_start_matches('\u{feff}')) else { return Vec::new() };
    v.get("vaults")
        .and_then(Value::as_object)
        .map(|m| m.values().filter_map(|x| x.get("path").and_then(Value::as_str).map(PathBuf::from)).filter(|p| p.is_dir()).collect())
        .unwrap_or_default()
}

/// Aplica paleta nativamente a Windows Terminal (esquema + barra de pestañas), con respaldo `.antes-flor`.
pub fn aplicar_terminal_nativo(p: &Value, strip_jsonc: fn(&str) -> String) -> Value {
    let Some(fp) = wt_settings_path() else {
        return json!({ "ok": false, "msg": "Windows Terminal no encontrado" });
    };
    let bak = fp.with_file_name("settings.json.antes-flor");
    if !bak.exists() && std::fs::copy(&fp, &bak).is_err() {
        return json!({ "ok": false, "msg": "No pude respaldar settings.json: no lo toco" });
    }
    let Ok(raw) = std::fs::read_to_string(&fp) else {
        return json!({ "ok": false, "msg": "No pude leer settings.json de Windows Terminal" });
    };
    let limpio = strip_jsonc(raw.trim_start_matches('\u{feff}'));
    let Ok(mut doc) = serde_json::from_str::<Value>(&limpio) else {
        return json!({ "ok": false, "msg": "settings.json de Windows Terminal tiene un error de sintaxis" });
    };
    let Some(obj) = doc.as_object_mut() else {
        return json!({ "ok": false, "msg": "settings.json no es objeto JSON" });
    };
    let mut schemes: Vec<Value> = obj.get("schemes").and_then(Value::as_array).cloned().unwrap_or_default()
        .into_iter().filter(|s| s.get("name").and_then(Value::as_str) != Some("Flor de Noche")).collect();
    schemes.push(terminal_esquema_json(p));
    obj.insert("schemes".into(), Value::Array(schemes));

    let prof = obj.entry("profiles").or_insert_with(|| json!({}));
    if !prof.is_object() { *prof = json!({}); }
    let defs = prof.as_object_mut().unwrap().entry("defaults").or_insert_with(|| json!({}));
    if !defs.is_object() { *defs = json!({}); }
    defs.as_object_mut().unwrap().insert("colorScheme".into(), json!("Flor de Noche"));

    let fondo = p.get("fondo").and_then(Value::as_str).unwrap_or("#10141f");
    let oscuro = p.get("oscuro").and_then(Value::as_str).unwrap_or("#0a0d14");
    let mut themes: Vec<Value> = obj.get("themes").and_then(Value::as_array).cloned().unwrap_or_default()
        .into_iter().filter(|t| t.get("name").and_then(Value::as_str) != Some("Flor de Noche")).collect();
    themes.push(json!({
        "name": "Flor de Noche",
        "window": { "applicationTheme": "dark", "useMica": false },
        "tabRow": { "background": oscuro, "unfocusedBackground": oscuro },
        "tab": { "background": fondo, "unfocusedBackground": oscuro, "showCloseButton": "hover" }
    }));
    obj.insert("themes".into(), Value::Array(themes));
    obj.insert("theme".into(), json!("Flor de Noche"));

    let tmp = fp.with_file_name("settings.json.flor-tmp");
    match serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())
        .and_then(|s| std::fs::write(&tmp, s).and_then(|_| std::fs::rename(&tmp, &fp)).map_err(|e| e.to_string()))
    {
        Ok(()) => json!({ "ok": true, "msg": "Aplicado directo a Windows Terminal (consola y pestañas)" }),
        Err(e) => json!({ "ok": false, "msg": e }),
    }
}

pub fn restaurar_terminal_nativo(strip_jsonc: fn(&str) -> String) -> Value {
    let Some(fp) = wt_settings_path() else {
        return json!({ "ok": false, "msg": "Windows Terminal no encontrado" });
    };
    let bak = fp.with_file_name("settings.json.antes-flor");
    if !bak.is_file() { return json!({ "ok": false, "msg": "No había respaldo previo en Windows Terminal" }); }
    match crate::restaurar::archivo(&fp, &bak, strip_jsonc, crate::restaurar::terminal) {
        Ok(()) => json!({ "ok": true, "msg": "Colores de Windows Terminal como antes; tus demás cambios siguen" }),
        Err(e) => json!({ "ok": false, "msg": e }),
    }
}

/// Aplica snippet CSS nativamente a todas las bóvedas detectadas de Obsidian.
pub fn aplicar_obsidian_nativo(p: &Value, nombre: &str) -> Value {
    let vaults = obsidian_vaults();
    if vaults.is_empty() {
        return json!({ "ok": false, "msg": "No se detectaron bóvedas de Obsidian" });
    }
    let css = obsidian_css(p, nombre);
    let mut n_ok = 0usize;
    let mut malas = 0usize;
    for v in &vaults {
        let ap_fp = v.join(".obsidian").join("appearance.json");
        let mut ap = if ap_fp.is_file() {
            // ilegible = no se toca: escribir `{}` encima borraria la apariencia del usuario
            let Some(ap) = leer_objeto(&ap_fp) else { malas += 1; continue; };
            let bak = ap_fp.with_file_name("appearance.json.antes-flor");
            if !bak.exists() && std::fs::copy(&ap_fp, &bak).is_err() { malas += 1; continue; }
            ap
        } else {
            json!({})
        };
        let sn_dir = v.join(".obsidian").join("snippets");
        if std::fs::create_dir_all(&sn_dir).is_err() { continue; }
        if std::fs::write(sn_dir.join("ptrp_paleta.css"), &css).is_err() { continue; }
        let obj = ap.as_object_mut().unwrap();
        let mut en: Vec<Value> = obj.get("enabledCssSnippets").and_then(Value::as_array).cloned().unwrap_or_default();
        if !en.iter().any(|x| x.as_str() == Some("ptrp_paleta")) {
            en.push(json!("ptrp_paleta"));
        }
        obj.insert("enabledCssSnippets".into(), Value::Array(en));
        obj.insert("theme".into(), json!("obsidian"));
        if let Ok(txt) = serde_json::to_string_pretty(&ap) {
            let tmp = ap_fp.with_file_name("appearance.json.flor-tmp");
            if std::fs::write(&tmp, txt).and_then(|_| std::fs::rename(&tmp, &ap_fp)).is_ok() { n_ok += 1; }
        }
    }
    let aviso = if malas > 0 { format!("; {malas} sin tocar: appearance.json ilegible o sin respaldo") } else { String::new() };
    json!({ "ok": n_ok > 0, "msg": format!("Snippet ptrp_paleta.css activado en {n_ok} bóvedas de Obsidian{aviso}") })
}

fn leer_objeto(p: &Path) -> Option<Value> {
    let s = std::fs::read_to_string(p).ok()?;
    serde_json::from_str::<Value>(s.trim_start_matches('\u{feff}')).ok().filter(Value::is_object)
}

pub fn restaurar_obsidian_nativo() -> Value {
    let vaults = obsidian_vaults();
    let mut n_ok = 0usize;
    for v in &vaults {
        let sn = v.join(".obsidian").join("snippets").join("ptrp_paleta.css");
        if sn.is_file() { let _ = std::fs::remove_file(&sn); }
        let ap_fp = v.join(".obsidian").join("appearance.json");
        let bak = ap_fp.with_file_name("appearance.json.antes-flor");
        if bak.is_file() {
            if crate::restaurar::archivo(&ap_fp, &bak, str::to_string, crate::restaurar::obsidian).is_ok() { n_ok += 1; }
        } else if let Some(mut ap) = leer_objeto(&ap_fp) {
            // no existía appearance.json antes: solo se quita el snippet
            if let Some(arr) = ap.get_mut("enabledCssSnippets").and_then(Value::as_array_mut) {
                arr.retain(|x| x.as_str() != Some("ptrp_paleta"));
            }
            if let Ok(s) = serde_json::to_string_pretty(&ap) {
                if std::fs::write(&ap_fp, s).is_ok() { n_ok += 1; }
            }
        }
    }
    json!({ "ok": n_ok > 0, "msg": if n_ok > 0 { format!("Snippet quitado de {n_ok} bóvedas de Obsidian") } else { "Sin cambios previos en Obsidian".into() } })
}

/// Aplica paleta nativamente a Discord (Vencord/Vesktop/BetterDiscord), Spicetify o GlazeWM.
pub fn aplicar_otra_app_nativo(app: &str, p: &Value, carpeta_export: &Path) -> Value {
    let ad = PathBuf::from(std::env::var("APPDATA").unwrap_or_default());
    let hm = PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default());
    match app {
        "discord" => {
            let mut n = 0usize;
            for d in [ad.join("Vencord").join("themes"), ad.join("Vesktop").join("themes"), ad.join("BetterDiscord").join("themes")] {
                if d.is_dir() && std::fs::copy(carpeta_export.join("discord_vencord.theme.css"), d.join("FlorDeNoche.theme.css")).is_ok() {
                    n += 1;
                }
            }
            if n > 0 { json!({ "ok": true, "msg": "Tema copiado a carpeta themes de Discord" }) }
            else { json!({ "ok": true, "aviso": true, "msg": "Vencord/Vesktop no detectado: tema listo en export" }) }
        }
        "spicetify" => {
            let dst = ad.join("spicetify").join("Themes").join("ptrp");
            if ad.join("spicetify").join("Themes").is_dir() {
                match std::fs::create_dir_all(&dst).and_then(|_| std::fs::copy(carpeta_export.join("spicetify_color.ini"), dst.join("color.ini"))) {
                    Ok(_) => json!({ "ok": true, "msg": "Tema copiado a Spicetify\\Themes\\ptrp" }),
                    Err(e) => json!({ "ok": false, "msg": format!("No pude copiar el tema a Spicetify: {e}") }),
                }
            } else {
                json!({ "ok": true, "aviso": true, "msg": "Spicetify no detectado: color.ini listo en export" })
            }
        }
        "glazewm" => {
            let Some(fp) = glazewm_config(&hm, &ad) else { return json!({ "ok": false, "msg": "config.yaml de GlazeWM no encontrado" }); };
            let bak = fp.with_file_name("config.yaml.antes-flor");
            if !bak.exists() && std::fs::copy(&fp, &bak).is_err() {
                return json!({ "ok": false, "msg": "No pude respaldar config.yaml: no lo toco" });
            }
            let Ok(raw) = std::fs::read_to_string(&fp) else { return json!({ "ok": false, "msg": "No pude leer config.yaml" }); };
            let ac = p.get("acento").and_then(Value::as_str).unwrap_or("#9bb8ff");
            let fd = p.get("fondo").and_then(Value::as_str).unwrap_or("#10141f");
            let tmp = fp.with_file_name("config.yaml.flor-tmp");
            if let Err(e) = std::fs::write(&tmp, colorear_glazewm(&raw, Some(ac), Some(fd))).and_then(|_| std::fs::rename(&tmp, &fp)) {
                return json!({ "ok": false, "msg": format!("No pude escribir config.yaml: {e}") });
            }
            recargar_glazewm();
            json!({ "ok": true, "msg": "Bordes actualizados en config.yaml de GlazeWM" })
        }
        _ => json!({ "ok": false, "msg": format!("app no soportada: {app}") }),
    }
}

fn glazewm_config(hm: &Path, ad: &Path) -> Option<PathBuf> {
    [hm.join(".glzr").join("glazewm").join("config.yaml"), ad.join("glzr.io").join("glazewm").join("config.yaml")]
        .into_iter().find(|x| x.is_file())
}

/// Cambia solo los `color: '#rrggbb'` de `focused_window`/`other_windows`; comentarios y finales de linea quedan.
fn colorear_glazewm(raw: &str, acento: Option<&str>, fondo: Option<&str>) -> String {
    let mut color: Option<&str> = None;
    let mut out = String::with_capacity(raw.len());
    for ln in raw.split_inclusive('\n') {
        let t = ln.trim();
        if t == "focused_window:" { color = acento; }
        else if t == "other_windows:" { color = fondo; }
        else if !t.is_empty() && !ln.starts_with(char::is_whitespace) && !ln.starts_with("window_effects") { color = None; }
        if let (Some(c), true) = (color, t.starts_with("color:")) {
            if let Some(h) = ln.find('#') {
                let cifras = ln[h + 1..].bytes().take_while(u8::is_ascii_hexdigit).count();
                if cifras == 6 || cifras == 8 {
                    out.push_str(&format!("{}{c}{}", &ln[..h], &ln[h + 7..]));
                    continue;
                }
            }
        }
        out.push_str(ln);
    }
    out
}

/// (color de la ventana enfocada, color de las demás) de un `config.yaml`.
fn colores_glazewm(raw: &str) -> (Option<String>, Option<String>) {
    let (mut bloque, mut f, mut o) = (0, None, None);
    for ln in raw.lines() {
        let t = ln.trim();
        if t == "focused_window:" { bloque = 1; }
        else if t == "other_windows:" { bloque = 2; }
        else if !t.is_empty() && !ln.starts_with(char::is_whitespace) && !ln.starts_with("window_effects") { bloque = 0; }
        if !t.starts_with("color:") { continue; }
        let Some(h) = ln.find('#') else { continue };
        let Some(c) = ln.get(h..h + 7) else { continue };
        if bloque == 1 { f = Some(c.to_string()); }
        if bloque == 2 { o = Some(c.to_string()); }
    }
    (f, o)
}

fn recargar_glazewm() {
    let local = PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default());
    let exe = [
        PathBuf::from(r"C:\Program Files\glzr.io\GlazeWM\glazewm.exe"),
        PathBuf::from(r"C:\Program Files\GlazeWM\glazewm.exe"),
        local.join(r"Programs\GlazeWM\glazewm.exe"),
    ].into_iter().find(|p| p.is_file()).unwrap_or_else(|| PathBuf::from("glazewm"));
    let mut c = std::process::Command::new(exe);
    c.args(["command", "wm-reload-config"]);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
    let _ = c.spawn(); // sin GlazeWM abierto el cliente solo falla
}

pub fn restaurar_glazewm_nativo() -> Value {
    let ad = PathBuf::from(std::env::var("APPDATA").unwrap_or_default());
    let hm = PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default());
    let Some(fp) = glazewm_config(&hm, &ad) else { return json!({ "ok": false, "msg": "config.yaml de GlazeWM no encontrado" }); };
    let bak = fp.with_file_name("config.yaml.antes-flor");
    if !bak.is_file() { return json!({ "ok": false, "msg": "No había respaldo previo en GlazeWM" }); }
    let (Ok(antes), Ok(ahora)) = (std::fs::read_to_string(&bak), std::fs::read_to_string(&fp)) else {
        return json!({ "ok": false, "msg": "No pude leer config.yaml o su respaldo" });
    };
    let (acento, fondo) = colores_glazewm(&antes);
    let tmp = fp.with_file_name("config.yaml.flor-tmp");
    let nuevo = colorear_glazewm(&ahora, acento.as_deref(), fondo.as_deref());
    match std::fs::write(&tmp, nuevo).and_then(|_| std::fs::rename(&tmp, &fp)) {
        Ok(()) => { crate::restaurar::apartar(&bak); recargar_glazewm(); json!({ "ok": true, "msg": "Bordes de GlazeWM como antes; tus demás cambios siguen" }) }
        Err(e) => json!({ "ok": false, "msg": e.to_string() }),
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn glazewm_solo_cambia_los_colores_de_borde() {
        let y = "window_effects:\r\n  focused_window:\r\n    border:\r\n\r\n      color: '#111111' # mio\r\n  other_windows:\r\n    color: '#222222ee'\r\ngaps:\r\n  color: '#333333'\r\n";
        let esperado = y.replace("'#111111'", "'#aaaaaa'").replace("#222222", "#bbbbbb");
        assert_eq!(colorear_glazewm(y, Some("#aaaaaa"), Some("#bbbbbb")), esperado);
    }

    #[test]
    fn extrae_paleta_oklab_con_contraste_wcag_y_zip_valido() {
        let dir = std::env::temp_dir().join(format!("wps_paleta_rust_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // Imagen sintética 32x32 (noche índigo + luna lavanda + flor cian)
        let mut img = image::RgbImage::new(32, 32);
        for (x, y, px) in img.enumerate_pixels_mut() {
            *px = if x < 16 && y < 16 { image::Rgb([18, 22, 48]) }
            else if x >= 16 && y < 16 { image::Rgb([190, 145, 255]) }
            else { image::Rgb([85, 210, 245]) };
        }
        let im_path = dir.join("test.png");
        img.save(&im_path).unwrap();

        let pal = extraer_paleta_imagen(&im_path, "test_luna").unwrap();
        let c_txt = pal["contraste"]["texto/panel"].as_f64().unwrap();
        let c_ac = pal["contraste"]["acento/panel"].as_f64().unwrap();
        assert!(c_txt >= 4.5, "contraste texto/panel debe ser >= 4.5, fue {c_txt}");
        assert!(c_ac >= 4.5, "contraste acento/panel debe ser >= 4.5, fue {c_ac}");

        let exp = dir.join("export");
        exportar_todos_archivos(&pal, &exp, Some(&im_path), "test_luna", "250f9e79-28c0-5b46-921d-76ac7217411c", &json!({}));
        assert!(exp.join("vivaldi_tema.zip").is_file());
        assert!(exp.join("vscode_tema.json").is_file());
        assert!(exp.join("windows_terminal_esquema.json").is_file());
        assert!(exp.join("obsidian_paleta.css").is_file());
        let zb = std::fs::read(exp.join("vivaldi_tema.zip")).unwrap();
        assert_eq!(&zb[0..4], b"PK\x03\x04");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
