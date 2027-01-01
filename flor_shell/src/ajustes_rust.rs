// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Gestión 100 % nativa en Rust de `escena.json` (widgets clásicos, bordes de pantalla y los 10 efectos universales detrás de la figura).
//! Sustituye por completo a `ajustes.py` y embebe `rice.js`/`muelle.js`/`base.js`/`px.js`/`retro.js`/`temas.json` dentro de `flor_shell.exe`
//! para que cualquier usuario pueda usar Wallposelenia Studio sin instalar Python ni carpetas externas.

use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};

const KIT_RICE: &[u8] = include_bytes!("../kit_embebido/rice.js");
const KIT_MUELLE: &[u8] = include_bytes!("../kit_embebido/muelle.js");
const KIT_BASE: &[u8] = include_bytes!("../kit_embebido/base.js");
const KIT_PX: &[u8] = include_bytes!("../kit_embebido/px.js");
const KIT_RETRO: &[u8] = include_bytes!("../kit_embebido/retro.js");
const KIT_TEMAS: &str = include_str!("../kit_embebido/temas.json");

const RICE_IDS: &[&str] = &[
    "ragenda", "rbateria", "rcalendario", "rclima", "rcuenta", "respectro", "restado",
    "rluna", "rmusica", "rnota", "rpomodoro", "rprogreso", "rreloj", "rsaludo",
    "rsemana", "rsistema", "rvinilo",
];
const RETRO_IDS: &[&str] = &[
    "pboombox", "pbusca", "pcandy", "pflip", "pgameboy", "pnota",
    "ppila", "ptaco", "ptama", "ptele", "pwalkman",
];
const ESTILOS_RICE: &[&str] = &[
    "liquido", "studio", "anime", "fontaine", "minimal", "terminal",
    "pixel", "neon", "nord", "catppuccin", "gruvbox", "tokyo", "auto",
];
const TEMAS_RETRO: &[&str] = &[
    "crema", "menta", "rosa", "cielo", "lila", "grafito",
    "rojo", "sol", "uva", "noche", "auto",
];
const MUELLES: &[&str] = &[
    "izquierda", "derecha", "arriba", "abajo",
    "arriba-izquierda", "arriba-derecha", "abajo-izquierda", "abajo-derecha",
];
const BASICOS: &[&str] = &["marco", "efecto", "hud", "reloj", "musica", "pulso", "texto"];

/// Datos de partida de los widgets (limpios, los del instalador): nunca pisan los del fondo.
const DATOS: &[(&str, &[u8])] = &[
    ("agenda.json", include_bytes!("../kit_embebido/datos/agenda.json")),
    ("agenda_manual.json", include_bytes!("../kit_embebido/datos/agenda_manual.json")),
    ("frases.json", include_bytes!("../kit_embebido/datos/frases.json")),
    ("pomodoro.json", include_bytes!("../kit_embebido/datos/pomodoro.json")),
    ("rotacion.json", include_bytes!("../kit_embebido/datos/rotacion.json")),
];

/// Devuelve los bytes embebidos de un archivo del kit de widgets (`rice.js`, `muelle.js`, etc.).
pub fn archivo_kit_embebido(nombre: &str) -> Option<&'static [u8]> {
    match nombre {
        "rice.js" => Some(KIT_RICE),
        "muelle.js" => Some(KIT_MUELLE),
        "base.js" => Some(KIT_BASE),
        "px.js" => Some(KIT_PX),
        "retro.js" => Some(KIT_RETRO),
        _ => None,
    }
}

pub fn catalogo_json() -> Value {
    json!({
        "rice": RICE_IDS,
        "retro": RETRO_IDS,
        "estilos": ESTILOS_RICE,
        "temas": TEMAS_RETRO,
        "muelles": MUELLES,
    })
}

fn temas_doc() -> Value {
    serde_json::from_str(KIT_TEMAS.trim_start_matches('\u{feff}')).unwrap_or_else(|_| json!({}))
}

fn tema_de(nombre: &str) -> Option<(String, Value)> {
    let base = nombre.split("_antes_").next().unwrap_or(nombre);
    let doc = temas_doc();
    let obj = doc.as_object()?;
    for (k, t) in obj {
        if let Some(arr) = t.get("fondos").and_then(Value::as_array) {
            if arr.iter().any(|x| x.as_str() == Some(base)) {
                return Some((k.clone(), t.clone()));
            }
        }
    }
    None
}

fn listar_proyectos(proyectos_dir: &Path, datos_dir: &Path) -> (Vec<String>, String) {
    let mut set = BTreeSet::new();
    for raiz in [proyectos_dir.to_path_buf(), datos_dir.join("wallpapers")] {
        if let Ok(rd) = std::fs::read_dir(&raiz) {
            for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() && p.join("escena.json").is_file() {
                    if let Some(n) = p.file_name().and_then(|s| s.to_str()) {
                        set.insert(n.to_string());
                    }
                }
            }
        }
    }
    let activo = std::fs::read_to_string(datos_dir.join("wallpaper_activo.txt"))
        .ok()
        .map(|s| s.trim_start_matches('\u{feff}').trim().to_string())
        .filter(|s| !s.is_empty())
        .and_then(|s| Path::new(&s).file_name().map(|n| n.to_string_lossy().into_owned()))
        .unwrap_or_default();
    let mut lista: Vec<String> = set.into_iter().collect();
    lista.sort_by_key(|a| a.to_lowercase());
    (lista, activo)
}

fn sitios_de(proyectos_dir: &Path, datos_dir: &Path, nombre: &str) -> Vec<PathBuf> {
    [proyectos_dir.join(nombre), datos_dir.join("wallpapers").join(nombre)]
        .into_iter()
        .filter(|d| d.join("escena.json").is_file())
        .collect()
}

fn es_solo_video(datos_dir: &Path, nombre: &str) -> bool {
    let d = datos_dir.join("wallpapers").join(nombre);
    !nombre.is_empty() && d.join("index.html").is_file() && !d.join("escena.json").is_file()
}

fn tematizar_escena(esc: &Value, tema_nom: &str, t: &Value) -> (Vec<Value>, Vec<Value>) {
    let mut ws: Vec<Value> = esc.get("widgets").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut capas: Vec<Value> = esc.get("capas").and_then(Value::as_array).cloned().unwrap_or_default();

    // Marco
    if let Some(m) = ws.iter_mut().find(|w| w.get("tipo").and_then(Value::as_str) == Some("marco")) {
        if let Some(o) = m.as_object_mut() { o.insert("variante".into(), json!(tema_nom)); }
    } else {
        ws.insert(0, json!({ "id": "marco", "tipo": "marco", "variante": tema_nom }));
    }
    // Efecto detrás de la figura
    if let Some(ef) = ws.iter_mut().find(|w| w.get("tipo").and_then(Value::as_str) == Some("efecto")) {
        if let Some(o) = ef.as_object_mut() { o.insert("forma".into(), json!(tema_nom)); }
    } else {
        ws.insert(0, json!({ "id": "efecto", "tipo": "efecto", "forma": tema_nom, "intensidad": 0.6, "velocidad": 0.5 }));
    }
    tematizar_widgets(&mut ws, t);
    // Capa de pétalos del tema
    if let Some(capa_t) = t.get("capa").and_then(Value::as_object) {
        let tipo_c = capa_t.get("tipo").and_then(Value::as_str).unwrap_or("");
        if let Some(igual) = capas.iter_mut().find(|c| c.get("tipo").and_then(Value::as_str) == Some(tipo_c)) {
            if tipo_c == "petalos" {
                if let Some(o) = igual.as_object_mut() {
                    if let Some(f) = capa_t.get("forma") { o.insert("forma".into(), f.clone()); }
                    if let Some(c) = capa_t.get("colores") { o.insert("colores".into(), c.clone()); }
                }
            }
        } else {
            let mut nueva = capa_t.clone();
            nueva.insert("id".into(), json!("extra-tema"));
            nueva.insert("visible".into(), json!(true));
            nueva.insert("extra".into(), json!(true));
            capas.push(Value::Object(nueva));
        }
    }
    (ws, capas)
}

/// Aparta lo que tapa las esquinas del borde y suma el widget a juego (port de `tematizar` de ajustes.py).
fn tematizar_widgets(ws: &mut Vec<Value>, t: &Value) {
    let num = |w: &Value, k: &str, d: f64| w.get(k).and_then(Value::as_f64).unwrap_or(d);
    let tipo = |w: &Value| w.get("tipo").and_then(Value::as_str).unwrap_or("").to_string();
    let completo = |w: &Value| matches!(tipo(w).as_str(), "marco" | "efecto");
    let anclado = |w: &Value| match w.get("muelle") {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::String(m)) => !m.is_empty(),
        _ => true,
    };
    for w in ws.iter_mut() {
        if matches!(tipo(w).as_str(), "reloj" | "rreloj") && num(w, "x", 0.0) < 0.115 && num(w, "y", 0.0) < 0.16 {
            w["y"] = json!(0.2);
        } else if !completo(w) && !anclado(w) && num(w, "x", 1.0) < 0.115 && num(w, "y", 0.0) > 0.7 {
            w["x"] = json!(0.125);
        }
    }
    let Some(widget) = t.get("widget").and_then(Value::as_str) else { return };
    if ws.iter().any(|w| tipo(w) == widget) { return; }
    let mut nuevo = json!({ "id": "tema", "tipo": widget, "estilo": "auto", "color": t.get("color"), "escala": 1 });
    let musica = (widget == "rvinilo").then(|| ws.iter().position(|w| matches!(tipo(w).as_str(), "musica" | "rmusica"))).flatten();
    if let Some(i) = musica {
        for k in ["x", "y", "muelle"] {
            if let Some(v) = ws[i].get(k) { nuevo[k] = v.clone(); }
        }
        ws[i] = nuevo;
        return;
    }
    let reloj = ws.iter().find(|w| matches!(tipo(w).as_str(), "reloj" | "rreloj")).cloned().unwrap_or_else(|| json!({}));
    let bajo = ((num(&reloj, "y", 0.03) + 0.17).min(0.6) * 1000.0).round() / 1000.0;
    let sitios = [(num(&reloj, "x", 0.04), bajo), (0.04, 0.6), (0.8, 0.22), (0.8, 0.42), (0.6, 0.6)];
    let libre = |x: f64, y: f64| ws.iter().filter(|w| !completo(w) && !anclado(w))
        .all(|w| (num(w, "x", 9.0) - x).abs() > 0.09 || (num(w, "y", 9.0) - y).abs() > 0.16);
    let (x, y) = sitios.into_iter().find(|p| libre(p.0, p.1)).unwrap_or(sitios[0]);
    nuevo["x"] = json!(x);
    nuevo["y"] = json!(y);
    ws.push(nuevo);
}

/// Respaldo de una sola vez y entero o nada.
fn respaldar(escena: &Path, sufijo: &str) -> Result<(), String> {
    let bak = escena.with_file_name(format!("escena.json{sufijo}"));
    if bak.exists() { return Ok(()); }
    let tmp = escena.with_file_name("escena.json.tmp");
    std::fs::copy(escena, &tmp).and_then(|_| std::fs::rename(&tmp, &bak)).map_err(|e| format!("no pude respaldar escena.json: {e}"))
}

/// Lee los widgets y catálogo de un proyecto sin lanzar Python (< 2 ms).
pub fn leer(proyectos_dir: &Path, datos_dir: &Path, proyecto_opt: Option<&str>) -> Result<Value, String> {
    let (mut lista, activo) = listar_proyectos(proyectos_dir, datos_dir);
    let elegido = proyecto_opt
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| (!activo.is_empty()).then(|| activo.clone()))
        .or_else(|| lista.first().cloned())
        .unwrap_or_default();

    // un fondo de solo vídeo no tiene escena.json pero sí admite widgets Rust: sin él en la lista, el
    // desplegable enseñaba otro fondo y parecía que se editaba ese
    if es_solo_video(datos_dir, &elegido) && !lista.contains(&elegido) { lista.push(elegido.clone()); }

    let mut out = catalogo_json();
    let obj = out.as_object_mut().unwrap();
    obj.insert("proyectos".into(), json!(lista));
    obj.insert("activo".into(), json!(activo));
    obj.insert("proyecto".into(), json!(elegido));

    let sitios = if elegido.is_empty() { Vec::new() } else { sitios_de(proyectos_dir, datos_dir, &elegido) };
    let Some(prim) = sitios.first() else {
        obj.insert("widgets".into(), json!([]));
        obj.insert("tema".into(), Value::Null);
        return Ok(out);
    };
    let raw = std::fs::read_to_string(prim.join("escena.json")).map_err(|e| e.to_string())?;
    let esc: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())?;
    let widgets = esc.get("widgets").cloned().unwrap_or_else(|| json!([]));
    let tema_val = tema_de(&elegido).map(|(tn, td)| {
        let (ws_t, _) = tematizar_escena(&esc, &tn, &td);
        json!({ "nombre": tn, "widgets": ws_t })
    });
    obj.insert("widgets".into(), widgets);
    obj.insert("tema".into(), tema_val.unwrap_or(Value::Null));
    Ok(out)
}

/// Guarda `widgets` en `escena.json` del proyecto y de la copia viva en `wallpapers/`,
/// copiando el kit de `rice.js` embebido en `flor_shell.exe` (0 dependencias externas).
pub fn guardar(proyectos_dir: &Path, datos_dir: &Path, nombre: &str, widgets: &Value, con_tema: bool) -> Result<Value, String> {
    let arr = widgets.as_array().ok_or_else(|| "widgets debe ser una lista".to_string())?;
    let validos: HashSet<&str> = RICE_IDS.iter().chain(RETRO_IDS.iter()).chain(BASICOS.iter()).copied().collect();
    let retro_set: HashSet<&str> = RETRO_IDS.iter().copied().collect();
    let mut usa_retro = false;
    let mut limpios: Vec<Value> = Vec::with_capacity(arr.len());
    for (i, item) in arr.iter().enumerate() {
        let mut obj = item.as_object().ok_or_else(|| "widget no válido".to_string())?.clone();
        let tipo = obj.get("tipo").and_then(Value::as_str).ok_or_else(|| "widget sin tipo".to_string())?;
        if !validos.contains(tipo) {
            return Err(format!("tipo de widget no válido: {tipo}"));
        }
        if retro_set.contains(tipo) { usa_retro = true; }
        if !obj.contains_key("id") {
            obj.insert("id".into(), json!(format!("{tipo}{i}")));
        }
        limpios.push(Value::Object(obj));
    }

    let sitios = sitios_de(proyectos_dir, datos_dir, nombre);
    if sitios.is_empty() {
        if !es_solo_video(datos_dir, nombre) { return Err("proyecto desconocido".into()); }
        if !limpios.is_empty() { return Err("este fondo es solo vídeo: admite los widgets Rust, no los clásicos ni el borde".into()); }
        return Ok(json!({ "ok": true, "sitios": [] }));
    }
    let tema_info = if con_tema { tema_de(nombre) } else { None };
    // todas las copias preparadas antes de escribir ninguna
    let mut listas = Vec::new();
    for dir in &sitios {
        let esc_path = dir.join("escena.json");
        let raw = std::fs::read_to_string(&esc_path).map_err(|e| e.to_string())?;
        let mut esc: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())?;
        let Some(esc_obj) = esc.as_object_mut() else {
            return Err("escena.json corrupto".into());
        };
        let mut mods: Vec<Value> = esc_obj
            .get("modulos")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter(|m| !matches!(m.as_str(), Some("widgets/rice.js") | Some("widgets/retro.js")))
            .collect();
        mods.push(json!("widgets/rice.js"));
        if usa_retro { mods.push(json!("widgets/retro.js")); }
        esc_obj.insert("modulos".into(), Value::Array(mods));
        if let Some((ref tn, ref td)) = tema_info {
            let (_, capas) = tematizar_escena(&Value::Object(esc_obj.clone()), tn, td);
            esc_obj.insert("capas".into(), Value::Array(capas));
        }
        esc_obj.insert("widgets".into(), Value::Array(limpios.clone()));

        let txt = serde_json::to_string_pretty(&esc).map_err(|e| e.to_string())?;
        listas.push((dir, txt));
    }
    // primero todo lo que puede fallar (respaldos, modulos, datos y el .tmp); al final solo renombrar
    for (dir, txt) in &listas {
        let esc_path = dir.join("escena.json");
        respaldar(&esc_path, ".antes-ajustes")?;
        if tema_info.is_some() { respaldar(&esc_path, ".antes-tema")?; }
        // Copiar módulos embebidos en el binario al directorio widgets/ del fondo
        let w_dir = dir.join("widgets");
        std::fs::create_dir_all(&w_dir).map_err(|e| e.to_string())?;
        for (nom, bytes, no_pisar) in [
            ("rice.js", KIT_RICE, false),
            ("muelle.js", KIT_MUELLE, false),
            ("retro.js", KIT_RETRO, false),
            ("base.js", KIT_BASE, true),
            ("px.js", KIT_PX, true),
        ] {
            let dst = w_dir.join(nom);
            if no_pisar && dst.exists() { continue; }
            std::fs::write(&dst, bytes).map_err(|e| e.to_string())?;
        }
        let d_dir = dir.join("datos");
        std::fs::create_dir_all(&d_dir).map_err(|e| e.to_string())?;
        for (nom, bytes) in DATOS {
            let dst = d_dir.join(nom);
            if !dst.exists() { std::fs::write(&dst, bytes).map_err(|e| e.to_string())?; }
        }
        let tmp = dir.join("escena.json.tmp");
        std::fs::write(&tmp, txt).map_err(|e| e.to_string())?;
    }
    // leer lo viejo de todos antes del primer renombrado: así el deshacer nunca se queda a medias
    let originales = listas.iter().map(|(d, _)| std::fs::read(d.join("escena.json")).map_err(|e| e.to_string())).collect::<Result<Vec<_>, _>>()?;
    let mut viejas: Vec<(PathBuf, Vec<u8>)> = Vec::new();
    for ((dir, _), vieja) in listas.iter().zip(originales) {
        let esc_path = dir.join("escena.json");
        if let Err(e) = std::fs::rename(dir.join("escena.json.tmp"), &esc_path) {
            let fallos = viejas.iter().filter(|(p, b)| crate::restaurar::guardar_bytes(p, b).is_err()).count();
            let resto = if fallos == 0 { "se deshizo lo anterior".to_string() } else { format!("{fallos} sin deshacer: usa escena.json.antes-ajustes") };
            return Err(format!("no pude guardar {}: {e}; {resto}", esc_path.display()));
        }
        viejas.push((esc_path, vieja));
    }
    let hechos: Vec<String> = listas.iter().map(|(d, _)| d.to_string_lossy().into_owned()).collect();
    Ok(json!({ "ok": true, "sitios": hechos }))
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn fondo_de_solo_video_se_lee_y_no_falla_al_aplicar_sin_clasicos() {
        let d = std::env::temp_dir().join(format!("wps_video_{}", std::process::id()));
        let v = d.join("datos").join("wallpapers").join("peli");
        std::fs::create_dir_all(&v).unwrap();
        std::fs::write(v.join("index.html"), "x").unwrap();
        let (proy, datos) = (d.join("proyectos"), d.join("datos"));
        assert!(leer(&proy, &datos, Some("peli")).unwrap()["proyectos"].as_array().unwrap().contains(&json!("peli")));
        assert!(guardar(&proy, &datos, "peli", &json!([]), false).is_ok());
        assert!(guardar(&proy, &datos, "peli", &json!([{"tipo": "reloj"}]), false).unwrap_err().contains("vídeo"));
        assert!(guardar(&proy, &datos, "otro", &json!([]), false).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn todos_los_temas_como_ajustes_py() {
        let doc = temas_doc();
        for (n, t) in doc.as_object().unwrap() {
            let cargada = json!({ "widgets": [{"tipo": "marco"}, {"tipo": "reloj", "x": 0.04, "y": 0.08}, {"tipo": "musica", "x": 0, "y": 0.8}],
                                  "capas": [{"tipo": "petalos", "id": "p"}] });
            for esc in [json!({}), cargada] {
                let (ws, capas) = tematizar_escena(&esc, n, t);
                assert_eq!(ws[0]["forma"], json!(n));
                assert!(ws.iter().any(|w| w["tipo"] == t["widget"]), "{n}: sin widget del tema");
                for w in ws.iter().filter(|w| w["tipo"] != "marco" && w["tipo"] != "efecto") {
                    let (x, y) = (w["x"].as_f64().unwrap(), w["y"].as_f64().unwrap());
                    assert!(!(x < 0.115 && !(y > 0.16 && y < 0.7)), "{n}: {w} bajo una esquina");
                }
                assert_eq!(capas.iter().filter(|c| c["tipo"] == t["capa"]["tipo"]).count(), 1, "{n}");
                let otra = tematizar_escena(&json!({ "widgets": ws.clone(), "capas": capas.clone() }), n, t);
                assert_eq!(otra, (ws, capas), "{n}: repetirlo no acumula");
            }
        }
    }

    #[test]
    fn leer_y_guardar_ajustes_en_rust_con_kit_embebido() {
        let dir = std::env::temp_dir().join(format!("wps_ajustes_rust_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let proy = dir.join("proyectos");
        let datos = dir.join("datos");
        let wp = datos.join("wallpapers").join("prueba_fondo");
        std::fs::create_dir_all(&wp).unwrap();
        std::fs::write(wp.join("escena.json"), r#"{"modulos":[],"widgets":[],"capas":[]}"#).unwrap();
        std::fs::write(datos.join("wallpaper_activo.txt"), wp.to_string_lossy().as_bytes()).unwrap();

        let leido = leer(&proy, &datos, None).unwrap();
        assert_eq!(leido["proyecto"], "prueba_fondo");
        assert_eq!(leido["activo"], "prueba_fondo");
        assert!(leido["rice"].as_array().unwrap().len() >= 15);

        let guard = guardar(
            &proy,
            &datos,
            "prueba_fondo",
            &json!([
                { "id": "marco", "tipo": "marco", "variante": "lunar" },
                { "id": "efecto", "tipo": "efecto", "forma": "halo_divino", "intensidad": 0.8, "velocidad": 0.5 }
            ]),
            false,
        ).unwrap();
        assert_eq!(guard["ok"], true);
        assert!(wp.join("escena.json.antes-ajustes").is_file());
        assert!(wp.join("widgets").join("rice.js").is_file());

        let leido2 = leer(&proy, &datos, Some("prueba_fondo")).unwrap();
        assert_eq!(leido2["widgets"].as_array().unwrap().len(), 2);
        assert_eq!(leido2["widgets"][1]["forma"], "halo_divino");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
