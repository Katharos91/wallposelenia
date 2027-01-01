// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Portadas sin Python: AniList y Wikipedia para anime/películas, Steam y Wikipedia para juegos.

use serde_json::{json, Value};
use std::{collections::BTreeSet, io::Read, path::Path, time::Duration};

const TOPE: u64 = 20 << 20;
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ptrp-studio/1.0";
const RUIDO: &[&str] = &["1080p", "720p", "4k", "x264", "x265", "hevc", "repack", "portable", "gog", "bd", "latino", "castellano", "sub", "dub", "movie", "ova", "especial"];
const BASURA: &[&str] = &["donation", "soundtrack", "ost", "artbook", "demo", "dlc", "supporter", "upgrade", "beta", "playtest"];

/// Quita corchetes, paréntesis y etiquetas de ripeo del nombre.
fn limpiar(s: &str) -> String {
    let mut plano = String::new();
    let mut nivel = 0u32;
    for c in s.chars() {
        match c {
            '[' | '(' => { nivel += 1; plano.push(' '); }
            ']' | ')' => nivel = nivel.saturating_sub(1),
            '.' | '_' | '-' => plano.push(' '),
            _ if nivel == 0 => plano.push(c),
            _ => {}
        }
    }
    let numerado = |p: &str| ["cap", "ep", "t"].iter().any(|pre| p.strip_prefix(pre).is_some_and(|r| !r.is_empty() && r.bytes().all(|b| b.is_ascii_digit())));
    plano.split_whitespace()
        .filter(|p| { let m = p.to_lowercase(); !RUIDO.contains(&m.as_str()) && !numerado(&m) })
        .collect::<Vec<_>>().join(" ")
}

fn palabras(s: &str) -> BTreeSet<String> {
    s.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|t| t.len() >= 2).map(String::from).collect()
}

fn agente() -> ureq::Agent { ureq::AgentBuilder::new().timeout(Duration::from_secs(12)).user_agent(UA).build() }

fn leer_json(r: Result<ureq::Response, ureq::Error>) -> Option<Value> {
    serde_json::from_reader(r.ok()?.into_reader().take(4 << 20)).ok()
}

fn wikipedia(a: &ureq::Agent, lang: &str, busqueda: &str, exigir: &BTreeSet<String>) -> Option<(String, String)> {
    let v = leer_json(a.get(&format!("https://{lang}.wikipedia.org/w/api.php"))
        .query("action", "query").query("format", "json").query("generator", "search")
        .query("gsrsearch", busqueda).query("gsrlimit", "4")
        .query("prop", "pageimages").query("piprop", "thumbnail").query("pithumbsize", "600").call())?;
    let mut paginas: Vec<&Value> = v.pointer("/query/pages")?.as_object()?.values().collect();
    paginas.sort_by_key(|p| p["index"].as_u64().unwrap_or(99));
    paginas.into_iter().find_map(|p| {
        let src = p.pointer("/thumbnail/source")?.as_str()?;
        let titulo = p["title"].as_str().unwrap_or("");
        let vale = exigir.is_empty() || !exigir.is_disjoint(&palabras(titulo));
        (vale && !src.to_lowercase().ends_with(".svg")).then(|| (src.to_string(), titulo.to_string()))
    })
}

fn anime(a: &ureq::Agent, q: &str) -> Option<(String, String)> {
    let cuerpo = json!({ "query": "query($q:String){Media(search:$q,type:ANIME){title{romaji english}coverImage{extraLarge large}}}", "variables": { "q": q } });
    let v = leer_json(a.post("https://graphql.anilist.co").set("Content-Type", "application/json").send_string(&cuerpo.to_string()))?;
    let m = v.pointer("/data/Media")?;
    let img = m.pointer("/coverImage/extraLarge").and_then(Value::as_str).or_else(|| m.pointer("/coverImage/large").and_then(Value::as_str))?;
    let t = m.pointer("/title/english").and_then(Value::as_str).or_else(|| m.pointer("/title/romaji").and_then(Value::as_str)).unwrap_or(q);
    Some((img.to_string(), t.to_string()))
}

fn juego(a: &ureq::Agent, q: &str) -> Option<(String, String)> {
    let buscado = palabras(q);
    let v = leer_json(a.get("https://store.steampowered.com/api/storesearch/").query("term", q).query("l", "spanish").query("cc", "US").call());
    let steam = v.as_ref().and_then(|v| v["items"].as_array()).and_then(|items| items.iter().take(8).find_map(|it| {
        let nombre = it["name"].as_str()?;
        let n = palabras(nombre);
        if BASURA.iter().any(|b| n.contains(*b)) { return None; }
        if !buscado.is_empty() && (buscado.intersection(&n).count() as f64) < 0.7 * buscado.len() as f64 { return None; }
        Some((format!("https://cdn.akamai.steamstatic.com/steam/apps/{}/header.jpg", it["id"].as_u64()?), nombre.to_string()))
    }));
    // juegos fuera de Steam
    steam.or_else(|| wikipedia(a, "en", &format!("{q} video game"), &BTreeSet::new()))
}

/// Descarga la portada a `out` y devuelve el título encontrado.
pub fn buscar(es_juego: bool, titulo: &str, extra: &str, out: &Path) -> Result<String, String> {
    let limpio = Some(limpiar(titulo)).filter(|s| !s.is_empty()).unwrap_or_else(|| titulo.trim().to_string());
    if limpio.is_empty() { return Err("Falta el título".into()); }
    let a = agente();
    let hallada = if es_juego {
        juego(&a, &limpio)
    } else {
        let extra = limpiar(extra);
        anime(&a, &limpio)
            .or_else(|| (!extra.is_empty() && !extra.eq_ignore_ascii_case(&limpio)).then(|| anime(&a, &extra)).flatten())
            .or_else(|| wikipedia(&a, "en", &format!("{limpio} film"), &palabras(&limpio)))
            .or_else(|| wikipedia(&a, "es", &format!("{limpio} película"), &palabras(&limpio)))
    };
    let (url, nombre) = hallada.ok_or_else(|| format!("No se encontró portada para «{limpio}»"))?;
    let mut bytes = Vec::new();
    a.get(&url).call().map_err(|e| e.to_string())?.into_reader().take(TOPE + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    // nunca pisar una portada buena con HTML, un cuerpo vacío o uno cortado
    if bytes.len() as u64 > TOPE || image::guess_format(&bytes).is_err() { return Err(format!("la portada de «{nombre}» no es una imagen válida")); }
    crate::restaurar::guardar_bytes(out, &bytes)?;
    Ok(nombre)
}

#[cfg(test)]
mod pruebas {
    #[test]
    fn limpia_nombres_de_ripeo() {
        assert_eq!(super::limpiar("[Grupo] Frieren_-_ep05 (1080p) latino"), "Frieren");
    }
}
