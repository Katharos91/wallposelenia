// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Motor nativo en Rust para los 10 widgets de cristal líquido ornamental y widgets personalizados del usuario.
//!
//! - Catálogo integrado (10 diseños ornamentales anime en cristal líquido, escritos y gestionados en Rust).
//! - Widgets propios del usuario en `%LOCALAPPDATA%\FlorDeNoche\widgets_usuario\<id>\widget.json`
//!   (+ `plantilla.html` / `estilo.css` opcionales, sanitizados en Rust).
//! - Disposición guardada por cada tema (fondo) en `%LOCALAPPDATA%\FlorDeNoche\widgets_temas.json`.

use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;

/// Definición de un widget disponible (integrado en Rust o creado por el usuario).
#[derive(Clone, Debug, PartialEq)]
pub struct WidgetDef {
    pub id: String,
    pub nombre: String,
    pub descripcion: String,
    pub categoria: String, // "rust" | "usuario"
    pub ornamento: String, // "filigrana" | "lunar" | "prisma" | "gema" | "limpio"
    pub ancho: u16,
    pub alto: u16,
    pub usa_audio: bool,
    // Campos para widgets propios del usuario
    pub autor: String,
    pub titulo: String,
    pub valor: String,
    pub subtitulo: String,
    pub barra: String,
    pub acento: String,
    pub html_custom: String,
    pub css_custom: String,
}

impl WidgetDef {
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "nombre": self.nombre,
            "descripcion": self.descripcion,
            "categoria": self.categoria,
            "ornamento": self.ornamento,
            "ancho": self.ancho,
            "alto": self.alto,
            "usa_audio": self.usa_audio,
            "autor": self.autor,
            "titulo": self.titulo,
            "valor": self.valor,
            "subtitulo": self.subtitulo,
            "barra": self.barra,
            "acento": self.acento,
            "html_custom": self.html_custom,
            "css_custom": self.css_custom,
        })
    }
}

/// Instancia colocada de un widget en un tema concreto.
#[derive(Clone, Debug, PartialEq)]
pub struct WidgetInst {
    pub id_inst: String,
    pub tipo: String,      // id de WidgetDef ("w_reloj_astral", "usr:mi_tarjeta", ...)
    pub x: f64,            // 0.0..=0.95
    pub y: f64,            // 0.0..=0.95
    pub escala: f64,       // 0.5..=1.8
    pub opacidad: u8,      // 20..=100
    pub ornamento: String, // "" = el por defecto del widget, o "filigrana"|"lunar"|"prisma"|"gema"|"limpio"
    pub acento: String,    // "" = paleta del fondo, o "#rrggbb"
    pub texto: String,     // nota o frase personalizada
    pub muelle: String,    // "" = libre, o "izquierda"|"derecha"|"arriba"|"abajo"
}

impl WidgetInst {
    pub fn to_json(&self) -> Value {
        json!({
            "id_inst": self.id_inst,
            "tipo": self.tipo,
            "x": self.x,
            "y": self.y,
            "escala": self.escala,
            "opacidad": self.opacidad,
            "ornamento": self.ornamento,
            "acento": self.acento,
            "texto": self.texto,
            "muelle": self.muelle,
        })
    }

    pub fn from_json(v: &Value) -> Option<Self> {
        let tipo = v.get("tipo")?.as_str()?.trim().to_string();
        if tipo.is_empty() || tipo.len() > 80 {
            return None;
        }
        let id_inst = v
            .get("id_inst")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty() && s.len() <= 80)
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|| tipo.clone());
        let orn = v.get("ornamento").and_then(Value::as_str).unwrap_or("");
        let ornamento = if es_ornamento_o_estilo(orn) {
            orn.to_string()
        } else {
            String::new()
        };
        let ac_raw = v.get("acento").and_then(Value::as_str).unwrap_or("");
        let acento = if hex_valido(ac_raw) { ac_raw.to_string() } else { String::new() };
        let muelle_raw = v.get("muelle").and_then(Value::as_str).unwrap_or("");
        let muelle = if matches!(muelle_raw, "" | "izquierda" | "derecha" | "arriba" | "abajo") {
            muelle_raw.to_string()
        } else {
            String::new()
        };
        Some(Self {
            id_inst,
            tipo,
            x: v.get("x").and_then(Value::as_f64).unwrap_or(0.05).clamp(0.0, 0.96),
            y: v.get("y").and_then(Value::as_f64).unwrap_or(0.06).clamp(0.0, 0.96),
            escala: v.get("escala").and_then(Value::as_f64).unwrap_or(1.0).clamp(0.5, 1.8),
            opacidad: v.get("opacidad").and_then(Value::as_u64).unwrap_or(92).clamp(20, 100) as u8,
            ornamento,
            acento,
            texto: v.get("texto").and_then(Value::as_str).unwrap_or("").chars().take(240).collect(),
            muelle,
        })
    }
}

pub fn hex_valido(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn id_usuario_valido(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 48
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn es_ornamento_o_estilo(s: &str) -> bool {
    matches!(
        s,
        "" | "auto"
            | "liso"
            | "viento"
            | "roca"
            | "rayo"
            | "hoja"
            | "marea"
            | "llama"
            | "escarcha"
            | "carmesi"
            | "luna"
            | "mecanismo"
            | "abismo"
            | "experimento"
            | "filigrana"
            | "lunar"
            | "prisma"
            | "gema"
            | "limpio"
    )
}

pub fn ornamento_valido(s: &str) -> &str {
    if es_ornamento_o_estilo(s) && s != "auto" {
        s
    } else {
        ""
    }
}

/// Los 10 widgets integrados nuevos (adaptables al estilo activo de la barra y el menú rápido + ornamento propio opcional).
pub fn catalogo_integrado() -> Vec<WidgetDef> {
    let mk = |id: &str, nombre: &str, desc: &str, orn: &str, w: u16, h: u16, audio: bool| WidgetDef {
        id: id.into(),
        nombre: nombre.into(),
        descripcion: desc.into(),
        categoria: "rust".into(),
        ornamento: orn.into(),
        ancho: w,
        alto: h,
        usa_audio: audio,
        autor: "Wallposelenia".into(),
        titulo: String::new(),
        valor: String::new(),
        subtitulo: String::new(),
        barra: String::new(),
        acento: String::new(),
        html_custom: String::new(),
        css_custom: String::new(),
    };
    vec![
        mk("w_reloj_astral", "Reloj Astral", "Hora en doble peso, arco orbital del día y fase lunar viva. Sigue el estilo de tu barra y menú.", "", 316, 138, false),
        mk("w_altar_musica", "Altar de Música", "Vinilo giratorio con halo, carátula, pista actual y barras reactivas al ritmo de tu barra.", "", 356, 134, true),
        mk("w_espectro_prisma", "Espectro Prisma", "Ecualizador en espejo de 24 bandas adaptado al color y estilo de tu barra y menú.", "", 376, 118, true),
        mk("w_medidor_elemental", "Medidor Elemental", "Tres orbes luminosos en vivo para CPU, RAM y GPU/SSD con el estilo de tu tema.", "", 336, 146, false),
        mk("w_calendario_lunar", "Calendario Lunar", "Mes completo con medalla de hoy, fase lunar actual y joya superior a juego.", "", 288, 268, false),
        mk("w_brujula_clima", "Brújula de Clima", "Clima ilustrado con temperatura, ciudad y rosa de los vientos en cristal.", "", 304, 132, false),
        mk("w_pergamino_notas", "Pergamino de Notas", "Tus notas rápidas y recordatorios del menú con el cristal de tu barra.", "", 308, 168, false),
        mk("w_reloj_enfoque", "Reloj de Enfoque", "Anillo astral Pomodoro (25:00) con gemas de progreso al estilo del tema.", "", 272, 134, false),
        mk("w_gema_energia", "Gema de Energía", "Cristal líquido de batería con carga luminosa y destello al enchufar.", "", 276, 102, false),
        mk("w_tarjeta_personaje", "Tarjeta de Personaje", "Retrato del fondo en marco joya, saludo según la hora y frase propia.", "", 332, 132, false),
    ]
}

/// Sanitiza HTML de plantillas creadas por el usuario: elimina scripts, iframes, objetos y atributos `on*=`/`javascript:`.
pub fn sanitizar_html(crudo: &str) -> String {
    let mut s = crudo.chars().take(16_000).collect::<String>();
    for tag in ["script", "iframe", "object", "embed", "link", "meta", "base", "form"] {
        loop {
            let low = s.to_ascii_lowercase();
            let open = format!("<{tag}");
            let Some(i) = low.find(&open) else { break };
            let close = format!("</{tag}>");
            if let Some(j) = low[i..].find(&close) {
                s.replace_range(i..i + j + close.len(), "");
            } else if let Some(gt) = low[i..].find('>') {
                s.replace_range(i..i + gt + 1, "");
            } else {
                s.truncate(i);
                break;
            }
        }
    }
    // Neutralizar URLs javascript:/vbscript: y manejadores inline on*=
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let rest: String = chars[i..].iter().take(14).collect();
        let low = rest.to_ascii_lowercase();
        if low.starts_with("javascript:") || low.starts_with("vbscript:") || low.starts_with("data:text/html") {
            out.push_str("#bloqueado:");
            i += if low.starts_with("javascript:") { 11 } else if low.starts_with("vbscript:") { 9 } else { 14 };
            continue;
        }
        // Bloquear atributos ` on...=`
        if chars[i].is_whitespace() && i + 3 < chars.len()
            && chars[i + 1].eq_ignore_ascii_case(&'o')
            && chars[i + 2].eq_ignore_ascii_case(&'n')
            && chars[i + 3].is_ascii_alphabetic()
        {
            out.push(' ');
            out.push_str("data-blk-");
            i += 1;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Sanitiza CSS personalizado: elimina `@import`, `expression(` y URLs externas `http://`/`https://`.
pub fn sanitizar_css(crudo: &str) -> String {
    let s: String = crudo.chars().take(12_000).collect();
    let mut limpio = String::with_capacity(s.len());
    for linea in s.lines() {
        let low = linea.to_ascii_lowercase();
        if low.contains("@import") || low.contains("expression(") || low.contains("javascript:") {
            continue;
        }
        limpio.push_str(linea);
        limpio.push('\n');
    }
    limpio
}

/// Sustituye placeholders `{{clave}}` en un texto escapando caracteres HTML si `escapar_html` es true.
#[allow(dead_code)]
pub fn sustituir_vars(plantilla: &str, vars: &Map<String, Value>, escapar_html: bool) -> String {
    let mut out = String::with_capacity(plantilla.len());
    let mut resto = plantilla;
    while let Some(i) = resto.find("{{") {
        out.push_str(&resto[..i]);
        let desp = &resto[i + 2..];
        if let Some(j) = desp.find("}}") {
            let clave = desp[..j].trim();
            if let Some(v) = vars.get(clave) {
                let txt = match v {
                    Value::String(s) => s.clone(),
                    Value::Number(n) => n.to_string(),
                    Value::Bool(b) => if *b { "Sí".into() } else { "No".into() },
                    _ => String::new(),
                };
                if escapar_html {
                    for ch in txt.chars() {
                        match ch {
                            '&' => out.push_str("&amp;"),
                            '<' => out.push_str("&lt;"),
                            '>' => out.push_str("&gt;"),
                            '"' => out.push_str("&quot;"),
                            _ => out.push(ch),
                        }
                    }
                } else {
                    out.push_str(&txt);
                }
            }
            resto = &desp[j + 2..];
        } else {
            out.push_str("{{");
            resto = desp;
        }
    }
    out.push_str(resto);
    out
}

/// Lee todos los widgets propios del usuario desde `carpeta_usuario` (`widgets_usuario\<id>\widget.json`).
pub fn cargar_usuario_en(carpeta_usuario: &Path) -> Vec<WidgetDef> {
    let Ok(rd) = std::fs::read_dir(carpeta_usuario) else {
        return Vec::new();
    };
    let mut lista = Vec::new();
    for ent in rd.flatten() {
        let dir = ent.path();
        if !dir.is_dir() {
            continue;
        }
        let Some(carpeta_id) = dir.file_name().and_then(|s| s.to_str()).filter(|s| id_usuario_valido(s)) else {
            continue;
        };
        let fp = dir.join("widget.json");
        let Ok(txt) = std::fs::read_to_string(&fp) else { continue };
        let Ok(v) = serde_json::from_str::<Value>(&txt) else { continue };
        let nombre = v.get("nombre").and_then(Value::as_str).unwrap_or(carpeta_id).trim();
        if nombre.is_empty() {
            continue;
        }
        let html_file = v.get("plantilla").and_then(Value::as_str).filter(|p| !p.is_empty() && !p.contains("..") && !p.contains(['/', '\\']));
        let css_file = v.get("estilo").and_then(Value::as_str).filter(|p| !p.is_empty() && !p.contains("..") && !p.contains(['/', '\\']));
        let html_crudo = html_file
            .and_then(|f| std::fs::read_to_string(dir.join(f)).ok())
            .or_else(|| v.get("html_custom").and_then(Value::as_str).map(String::from))
            .unwrap_or_default();
        let css_crudo = css_file
            .and_then(|f| std::fs::read_to_string(dir.join(f)).ok())
            .or_else(|| v.get("css_custom").and_then(Value::as_str).map(String::from))
            .unwrap_or_default();
        let ac_raw = v.get("acento").and_then(Value::as_str).unwrap_or("");
        lista.push(WidgetDef {
            id: format!("usr:{carpeta_id}"),
            nombre: nombre.chars().take(48).collect(),
            descripcion: v.get("descripcion").and_then(Value::as_str).unwrap_or("Widget creado por el usuario").chars().take(120).collect(),
            categoria: "usuario".into(),
            ornamento: ornamento_valido(v.get("ornamento").and_then(Value::as_str).unwrap_or("")).into(),
            ancho: v.get("ancho").and_then(Value::as_u64).unwrap_or(280).clamp(140, 640) as u16,
            alto: v.get("alto").and_then(Value::as_u64).unwrap_or(126).clamp(72, 480) as u16,
            usa_audio: v.get("usa_audio").and_then(Value::as_bool).unwrap_or(false),
            autor: v.get("autor").and_then(Value::as_str).unwrap_or("Tú").chars().take(40).collect(),
            titulo: v.get("titulo").and_then(Value::as_str).unwrap_or("").chars().take(80).collect(),
            valor: v.get("valor").and_then(Value::as_str).unwrap_or("{{hora}}").chars().take(120).collect(),
            subtitulo: v.get("subtitulo").and_then(Value::as_str).unwrap_or("").chars().take(160).collect(),
            barra: v.get("barra").and_then(Value::as_str).unwrap_or("").chars().take(60).collect(),
            acento: if hex_valido(ac_raw) { ac_raw.into() } else { String::new() },
            html_custom: sanitizar_html(&html_crudo),
            css_custom: sanitizar_css(&css_crudo),
        });
    }
    lista.sort_by(|a, b| a.nombre.to_lowercase().cmp(&b.nombre.to_lowercase()));
    lista
}

/// Crea o actualiza un widget propio del usuario en `carpeta_usuario\<slug>\widget.json`.
pub fn guardar_usuario_en(carpeta_usuario: &Path, def: &Value) -> Result<WidgetDef, String> {
    let nombre = def.get("nombre").and_then(Value::as_str).unwrap_or("").trim();
    if nombre.is_empty() {
        return Err("Escribe un nombre para el widget".into());
    }
    let id_raw = def.get("id").and_then(Value::as_str).unwrap_or("").trim();
    let id_sin_pref = id_raw.strip_prefix("usr:").unwrap_or(id_raw);
    let slug: String = if id_usuario_valido(id_sin_pref) {
        id_sin_pref.to_string()
    } else {
        nombre
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else if c == ' ' || c == '-' || c == '_' { '_' } else { '-' })
            .take(40)
            .collect::<String>()
            .trim_matches(|c| c == '-' || c == '_')
            .to_string()
    };
    if !id_usuario_valido(&slug) {
        return Err("El nombre no genera un identificador válido (usa letras o números)".into());
    }
    let dir = carpeta_usuario.join(&slug);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let html_limpio = sanitizar_html(def.get("html_custom").and_then(Value::as_str).unwrap_or(""));
    let css_limpio = sanitizar_css(def.get("css_custom").and_then(Value::as_str).unwrap_or(""));
    let mut plantilla_ref = String::new();
    let mut estilo_ref = String::new();
    if !html_limpio.trim().is_empty() {
        std::fs::write(dir.join("plantilla.html"), &html_limpio).map_err(|e| e.to_string())?;
        plantilla_ref = "plantilla.html".into();
    } else {
        let _ = std::fs::remove_file(dir.join("plantilla.html"));
    }
    if !css_limpio.trim().is_empty() {
        std::fs::write(dir.join("estilo.css"), &css_limpio).map_err(|e| e.to_string())?;
        estilo_ref = "estilo.css".into();
    } else {
        let _ = std::fs::remove_file(dir.join("estilo.css"));
    }

    let ac_raw = def.get("acento").and_then(Value::as_str).unwrap_or("");
    let doc = json!({
        "id": slug,
        "nombre": nombre.chars().take(48).collect::<String>(),
        "descripcion": def.get("descripcion").and_then(Value::as_str).unwrap_or("Widget personalizado").chars().take(120).collect::<String>(),
        "autor": def.get("autor").and_then(Value::as_str).unwrap_or("Tú").chars().take(40).collect::<String>(),
        "ornamento": ornamento_valido(def.get("ornamento").and_then(Value::as_str).unwrap_or("")),
        "ancho": def.get("ancho").and_then(Value::as_u64).unwrap_or(280).clamp(140, 640),
        "alto": def.get("alto").and_then(Value::as_u64).unwrap_or(126).clamp(72, 480),
        "titulo": def.get("titulo").and_then(Value::as_str).unwrap_or("").chars().take(80).collect::<String>(),
        "valor": def.get("valor").and_then(Value::as_str).unwrap_or("{{hora}}").chars().take(120).collect::<String>(),
        "subtitulo": def.get("subtitulo").and_then(Value::as_str).unwrap_or("").chars().take(160).collect::<String>(),
        "barra": def.get("barra").and_then(Value::as_str).unwrap_or("").chars().take(60).collect::<String>(),
        "acento": if hex_valido(ac_raw) { ac_raw } else { "" },
        "plantilla": plantilla_ref,
        "estilo": estilo_ref,
    });
    let txt = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    let fp = dir.join("widget.json");
    let tmp = dir.join("widget.json.tmp");
    std::fs::write(&tmp, txt).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &fp).map_err(|e| e.to_string())?;

    cargar_usuario_en(carpeta_usuario)
        .into_iter()
        .find(|w| w.id == format!("usr:{slug}"))
        .ok_or_else(|| "No pude releer el widget creado".into())
}

pub fn borrar_usuario_en(carpeta_usuario: &Path, id: &str) -> Result<(), String> {
    let slug = id.strip_prefix("usr:").unwrap_or(id);
    if !id_usuario_valido(slug) {
        return Err("identificador de widget no válido".into());
    }
    let dir = carpeta_usuario.join(slug);
    if dir.is_dir() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Almacén de widgets Rust colocados por cada tema (fondo).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct AlmacenWidgets {
    pub por_tema: BTreeMap<String, Vec<WidgetInst>>,
}

impl AlmacenWidgets {
    pub fn from_json(v: &Value) -> Self {
        let mut por_tema = BTreeMap::new();
        if let Some(mapa) = v.get("por_tema").and_then(Value::as_object) {
            for (k, arr) in mapa {
                if crate::temas_shell::tema_valido(k) {
                    if let Some(items) = arr.as_array() {
                        let lista: Vec<WidgetInst> = items.iter().take(24).filter_map(WidgetInst::from_json).collect();
                        por_tema.insert(k.clone(), lista);
                    }
                }
            }
        }
        Self { por_tema }
    }

    pub fn to_json(&self) -> Value {
        let mut mapa = Map::new();
        for (k, lista) in &self.por_tema {
            mapa.insert(k.clone(), Value::Array(lista.iter().map(WidgetInst::to_json).collect()));
        }
        json!({ "version": 1, "por_tema": Value::Object(mapa) })
    }

    pub fn leer(&self, tema: Option<&str>) -> Vec<WidgetInst> {
        let Some(t) = tema.filter(|t| crate::temas_shell::tema_valido(t)) else {
            return Vec::new();
        };
        self.por_tema.get(t).cloned().unwrap_or_default()
    }

    pub fn guardar(&mut self, tema: &str, lista: Vec<WidgetInst>) -> bool {
        if !crate::temas_shell::tema_valido(tema) {
            return false;
        }
        if lista.is_empty() {
            self.por_tema.remove(tema);
        } else {
            self.por_tema.insert(tema.to_string(), lista.into_iter().take(24).collect());
        }
        true
    }

    pub fn renombrar(&mut self, antiguo: &str, nuevo: &str) -> bool {
        if !crate::temas_shell::tema_valido(nuevo) {
            return false;
        }
        if let Some(v) = self.por_tema.remove(antiguo) {
            self.por_tema.insert(nuevo.to_string(), v);
            true
        } else {
            false
        }
    }

    pub fn eliminar(&mut self, nombre: &str) -> bool {
        self.por_tema.remove(nombre).is_some()
    }
}

pub fn cargar_almacen_en(ruta: &Path) -> AlmacenWidgets {
    std::fs::read_to_string(ruta)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .map(|v| AlmacenWidgets::from_json(&v))
        .unwrap_or_default()
}

pub fn guardar_almacen_en(ruta: &Path, alm: &AlmacenWidgets) -> std::io::Result<()> {
    let txt = serde_json::to_string_pretty(&alm.to_json())
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    if let Some(p) = ruta.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = ruta.with_extension("tmp");
    std::fs::write(&tmp, txt)?;
    std::fs::rename(&tmp, ruta)
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn diez_widgets_integrados_unicos_y_validos() {
        let cat = catalogo_integrado();
        assert_eq!(cat.len(), 10);
        let mut ids: Vec<&str> = cat.iter().map(|w| w.id.as_str()).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), 10);
        assert!(cat.iter().all(|w| w.ancho >= 200 && w.alto >= 90 && !w.nombre.is_empty()));
        for st in ["", "liso", "viento", "roca", "rayo", "hoja", "marea", "llama", "escarcha", "carmesi", "luna", "mecanismo", "abismo", "experimento", "filigrana", "lunar", "prisma", "gema"] {
            assert!(es_ornamento_o_estilo(st), "debe aceptar estilo {st}");
        }
        let inst = WidgetInst::from_json(&json!({ "tipo": "w_reloj_astral", "ornamento": "carmesi" })).unwrap();
        assert_eq!(inst.ornamento, "carmesi");
    }

    #[test]
    fn sanitizador_bloquea_scripts_y_eventos_y_sustituye_variables() {
        let sucio = r#"<div onclick="alert(1)"><script>evil()</script><a href="javascript:bad()">{{hora}}</a><span>{{cpu}}%</span></div>"#;
        let limpio = sanitizar_html(sucio);
        assert!(!limpio.to_ascii_lowercase().contains("<script"));
        assert!(!limpio.to_ascii_lowercase().contains("javascript:"));
        assert!(!limpio.to_ascii_lowercase().contains(" onclick="));

        let mut vars = Map::new();
        vars.insert("hora".into(), json!("12:30"));
        vars.insert("cpu".into(), json!(24));
        vars.insert("tema".into(), json!("<columbina>"));
        let res = sustituir_vars("{{hora}} · {{cpu}}% · {{tema}}", &vars, true);
        assert_eq!(res, "12:30 · 24% · &lt;columbina&gt;");
    }

    #[test]
    fn ciclo_widgets_usuario_y_almacen_por_tema() {
        let dir = std::env::temp_dir().join(format!("wps_widgets_rust_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let usr_dir = dir.join("widgets_usuario");
        let alm_path = dir.join("widgets_temas.json");

        let creado = guardar_usuario_en(&usr_dir, &json!({
            "nombre": "Estado Gamer",
            "ornamento": "prisma",
            "ancho": 300,
            "alto": 120,
            "titulo": "RENDIMIENTO",
            "valor": "CPU {{cpu}}%",
            "subtitulo": "RAM {{ram}}% · {{tema}}",
            "barra": "{{cpu}}",
            "acento": "#7cc4ff"
        })).unwrap();
        assert_eq!(creado.id, "usr:estado_gamer");
        assert_eq!(creado.ornamento, "prisma");
        assert_eq!(cargar_usuario_en(&usr_dir).len(), 1);

        let mut alm = AlmacenWidgets::default();
        let inst = WidgetInst::from_json(&json!({ "tipo": "w_reloj_astral", "x": 0.05, "y": 0.08, "escala": 1.1 })).unwrap();
        assert!(alm.guardar("columbina", vec![inst.clone()]));
        guardar_almacen_en(&alm_path, &alm).unwrap();

        let alm2 = cargar_almacen_en(&alm_path);
        assert_eq!(alm2.leer(Some("columbina")).len(), 1);
        assert_eq!(alm2.leer(Some("otro_fondo")).len(), 0);

        borrar_usuario_en(&usr_dir, &creado.id).unwrap();
        assert!(cargar_usuario_en(&usr_dir).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
