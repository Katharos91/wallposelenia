// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! «Restaurar» devuelve SOLO lo que cambió la paleta; lo que el usuario editó después se queda.
//! `ahora` es el archivo actual y `antes` el respaldo `.antes-flor`.

use serde_json::{json, Value};
use std::path::Path;

const TEMA: &str = "Flor de Noche";
const VIVALDI_IDS: [&str; 2] = ["flordenoche-activo", "250f9e79-28c0-5b46-921d-76ac7217411c"];

/// Deja `ruta` como en `antes` (la quita si no existía).
fn reponer(ahora: &mut Value, antes: &Value, ruta: &[&str]) {
    let (ultima, padres) = ruta.split_last().expect("ruta vacia");
    let viejo = ruta.iter().try_fold(antes, |v, k| v.get(k)).cloned();
    let mut n = ahora;
    for k in padres {
        if viejo.is_none() && n.get(k).is_none() { return; }
        let Some(o) = n.as_object_mut() else { return };
        n = o.entry(k.to_string()).or_insert_with(|| json!({}));
    }
    let Some(o) = n.as_object_mut() else { return };
    match viejo {
        Some(v) => { o.insert(ultima.to_string(), v); }
        None => { o.remove(*ultima); }
    }
}

pub fn terminal(ahora: &mut Value, antes: &Value) {
    for lista in ["schemes", "themes"] {
        if let Some(a) = ahora.get_mut(lista).and_then(Value::as_array_mut) {
            a.retain(|x| x["name"] != TEMA);
        }
    }
    // si el usuario eligió otro tema después, ese manda
    if ahora["theme"] == TEMA { reponer(ahora, antes, &["theme"]); }
    if ahora.pointer("/profiles/defaults/colorScheme").is_some_and(|v| v == TEMA) {
        reponer(ahora, antes, &["profiles", "defaults", "colorScheme"]);
    }
}

/// `nuestras` = las claves de color que escribe la paleta; las que el usuario añadió después se quedan.
pub fn editor(ahora: &mut Value, antes: &Value, nuestras: &[String]) {
    const K: &str = "workbench.colorCustomizations";
    let mut res = antes[K].as_object().cloned().unwrap_or_default();
    for (k, v) in ahora[K].as_object().into_iter().flatten() {
        if !nuestras.contains(k) { res.insert(k.clone(), v.clone()); }
    }
    let Some(o) = ahora.as_object_mut() else { return };
    if res.is_empty() && antes.get(K).is_none() { o.remove(K); } else { o.insert(K.into(), Value::Object(res)); }
}

pub fn obsidian(ahora: &mut Value, antes: &Value) {
    if let Some(a) = ahora.get_mut("enabledCssSnippets").and_then(Value::as_array_mut) {
        a.retain(|x| x != "ptrp_paleta");
    }
    if ahora["theme"] == "obsidian" { reponer(ahora, antes, &["theme"]); }
}

pub fn vivaldi(ahora: &mut Value, antes: &Value) {
    if let Some(a) = ahora.pointer_mut("/vivaldi/themes/user").and_then(Value::as_array_mut) {
        a.retain(|t| !VIVALDI_IDS.iter().any(|id| t["id"] == *id));
    }
    let nuestro = ahora.pointer("/vivaldi/themes/current").is_some_and(|v| VIVALDI_IDS.iter().any(|id| v == id));
    if nuestro {
        reponer(ahora, antes, &["vivaldi", "themes", "current"]);
        reponer(ahora, antes, &["vivaldi", "theme", "schedule"]);
    }
    // solo si sigue apuntando a nuestra carpeta
    if ahora.pointer("/vivaldi/appearance/css_ui_mods_directory").and_then(Value::as_str).is_some_and(|d| d.ends_with("vivaldi_css")) {
        reponer(ahora, antes, &["vivaldi", "appearance", "css_ui_mods_directory"]);
    }
}

/// Lee ambos, aplica `f`, escribe entero o nada y aparta el respaldo para que el próximo «aplicar» tome uno nuevo.
pub fn archivo(fp: &Path, bak: &Path, limpiar: fn(&str) -> String, f: impl Fn(&mut Value, &Value)) -> Result<(), String> {
    let leer = |p: &Path| -> Result<Value, String> {
        let raw = std::fs::read_to_string(p).map_err(|e| e.to_string())?;
        serde_json::from_str::<Value>(&limpiar(raw.trim_start_matches('\u{feff}')))
            .ok().filter(Value::is_object)
            .ok_or_else(|| format!("{} no se puede leer como JSON: no lo toco", p.display()))
    };
    let (mut ahora, antes) = (leer(fp)?, leer(bak)?);
    f(&mut ahora, &antes);
    let txt = serde_json::to_string_pretty(&ahora).map_err(|e| e.to_string())?;
    let mut tmp = fp.as_os_str().to_owned();
    tmp.push(".flor-tmp");
    std::fs::write(&tmp, txt).and_then(|_| std::fs::rename(&tmp, fp)).map_err(|e| e.to_string())?;
    apartar(bak);
    Ok(())
}

/// Temporal propio de cada escritura: dos peticiones al mismo destino no se pisan.
pub fn temporal(out: &Path) -> std::path::PathBuf {
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let mut t = out.as_os_str().to_owned();
    t.push(format!(".{}-{}.tmp", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    t.into()
}

/// Escribe entero o nada.
pub fn guardar_bytes(out: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(d) = out.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    let tmp = temporal(out);
    std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, out)).map_err(|e| { let _ = std::fs::remove_file(&tmp); e.to_string() })
}

pub fn apartar(bak: &Path) {
    let mut usado = bak.as_os_str().to_owned();
    usado.push(".usado");
    let _ = std::fs::rename(bak, usado);
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn restaurar_conserva_lo_editado_despues() {
        let antes = json!({ "theme": "dark", "profiles": { "defaults": {} } });
        let mut t = json!({ "theme": TEMA, "schemes": [{"name": TEMA}, {"name": "mio"}], "keybindings": [1],
                            "profiles": { "defaults": { "colorScheme": TEMA, "font": "x" } } });
        terminal(&mut t, &antes);
        assert_eq!(t, json!({ "theme": "dark", "schemes": [{"name": "mio"}], "keybindings": [1], "profiles": { "defaults": { "font": "x" } } }));

        let nuestras = ["a".to_string()];
        let mut e = json!({ "editor.fontSize": 20, "workbench.colorCustomizations": {"a": 1} });
        editor(&mut e, &json!({}), &nuestras);
        assert_eq!(e, json!({ "editor.fontSize": 20 }));
        let mut e = json!({ "workbench.colorCustomizations": {"a": 1, "nuevo": 2} });
        editor(&mut e, &json!({ "workbench.colorCustomizations": {"a": 0, "viejo": 3} }), &nuestras);
        assert_eq!(e, json!({ "workbench.colorCustomizations": {"a": 0, "viejo": 3, "nuevo": 2} }));

        let mut o = json!({ "theme": "moonstone", "enabledCssSnippets": ["mio", "ptrp_paleta"] });
        obsidian(&mut o, &json!({ "theme": "obsidian" }));
        assert_eq!(o, json!({ "theme": "moonstone", "enabledCssSnippets": ["mio"] }));

        let mut v = json!({ "otra": 1, "vivaldi": { "themes": { "current": VIVALDI_IDS[1], "user": [{"id": VIVALDI_IDS[1]}, {"id": "nuevo"}] },
                            "appearance": { "css_ui_mods_directory": "x/vivaldi_css" } } });
        vivaldi(&mut v, &json!({ "vivaldi": { "themes": { "current": "v1" } } }));
        assert_eq!(v, json!({ "otra": 1, "vivaldi": { "themes": { "current": "v1", "user": [{"id": "nuevo"}] }, "appearance": {} } }));
    }
}
