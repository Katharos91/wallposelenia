// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Configuración unificada de barra de tareas, menú rápido y barra superior guardada por tema (fondo) en Rust.
//!
//! Persiste en `%LOCALAPPDATA%\FlorDeNoche\temas_shell.json` con estructura:
//! `{ "version": 1, "por_defecto": { ... }, "por_tema": { "<fondo>": { ... } } }`.
//! Al iniciar por primera vez migra automáticamente `barra_tareas.json` y la marca `sin_barra`.

use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;

/// Efectos visuales disponibles para el espectro de música en la barra superior (`ui/barra.html`).
pub const EFECTOS_MUSICA: [&str; 5] = ["Líquido", "Barras", "Anillo", "Chispas", "Sin efecto"];

#[cfg(not(windows))]
const ESTILOS_FALLBACK: [&str; 13] = [
    "liso", "viento", "roca", "rayo", "hoja", "marea", "llama",
    "escarcha", "carmesi", "luna", "mecanismo", "abismo", "experimento",
];

/// Valida un estilo de cristal/menú (`"liso"` o uno de los 12 estilos de `ui/joyas.js`).
pub fn estilo_valido(e: &str) -> bool {
    #[cfg(windows)]
    {
        crate::cristal::valido(e)
    }
    #[cfg(not(windows))]
    {
        ESTILOS_FALLBACK.contains(&e)
    }
}

pub fn efecto_musica_valido(e: &str) -> bool {
    EFECTOS_MUSICA.contains(&e)
}

/// Comprueba que el nombre de un tema/fondo sea un nombre de carpeta seguro (sin rutas ni caracteres raros).
pub fn tema_valido(nombre: &str) -> bool {
    !nombre.is_empty()
        && nombre.chars().count() <= 120
        && !nombre.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
        && nombre != "."
        && nombre != ".."
}

/// Extrae el nombre del fondo activo a partir de su carpeta raíz (`wallpapers/<nombre>`).
pub fn tema_de_raiz(raiz: Option<&Path>) -> Option<String> {
    let nom = raiz?.file_name()?.to_str()?.trim();
    tema_valido(nom).then(|| nom.to_string())
}

/// Configuración unificada de las 3 superficies del shell para un tema (fondo):
/// 1. Barra de tareas de Windows
/// 2. Menú rápido (`Win+Alt+Espacio`)
/// 3. Barra flotante superior de Wallposelenia
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BarraTareasCfg {
    // --- 1. Barra de tareas de Windows ---
    pub modo: String,       // "normal" | "transparente" | "acrilico" | "blur" | "isla" | "oculta"
    pub opacidad: u8,       // 20..=100
    pub flotante: bool,     // recorta esquinas redondeadas + margen lateral (SetWindowRgn)
    pub alineacion: String, // "centro" | "izquierda" (TaskbarAl oficial de Win11)
    pub dinamica: bool,     // opaca y completa cuando hay ventana maximizada
    pub auto_ocultar: bool,
    pub cristal: String,    // "" = sin cristal | "liso" | 12 estilos (src/cristal.rs)
    // --- 2. Menú rápido (ui/menu.html) ---
    pub menu_estilo: String, // "" = seguir a la barra de tareas | "liso" = sin estilo | 12 estilos
    // --- 3. Barra flotante superior (ui/barra.html) ---
    pub barra_activa: bool,
    pub barra_pos: String,    // "arriba" | "abajo" | "izquierda" | "derecha"
    pub barra_opacidad: u8,   // 0..=100 (--vidrio de barra.html)
    pub barra_encima: bool,   // true = siempre visible encima de ventanas
    pub barra_efecto: String, // "Líquido" | "Barras" | "Anillo" | "Chispas" | "Sin efecto"
}

impl Default for BarraTareasCfg {
    fn default() -> Self {
        Self {
            modo: "normal".into(),
            opacidad: 62,
            flotante: false,
            alineacion: "centro".into(),
            dinamica: true,
            auto_ocultar: false,
            cristal: String::new(),
            menu_estilo: String::new(),
            barra_activa: true,
            barra_pos: "arriba".into(),
            barra_opacidad: 66,
            barra_encima: false,
            barra_efecto: "Líquido".into(),
        }
    }
}

impl BarraTareasCfg {
    /// El cristal va detrás de la barra: solo tiene sentido si es transparente y entera (sin recorte de isla).
    pub fn cristal_activo(&self) -> bool {
        !self.cristal.is_empty() && self.modo == "transparente" && !self.flotante
    }

    pub fn to_json(&self) -> Value {
        json!({
            "modo": self.modo,
            "opacidad": self.opacidad,
            "flotante": self.flotante,
            "alineacion": self.alineacion,
            "dinamica": self.dinamica,
            "auto_ocultar": self.auto_ocultar,
            "cristal": self.cristal,
            "menu_estilo": self.menu_estilo,
            "barra_activa": self.barra_activa,
            "barra_pos": self.barra_pos,
            "barra_opacidad": self.barra_opacidad,
            "barra_encima": self.barra_encima,
            "barra_efecto": self.barra_efecto,
        })
    }

    /// Construye una configuración completa desde JSON, usando valores por defecto para campos ausentes.
    pub fn from_json(v: &Value) -> Self {
        let mut cfg = Self::default();
        cfg.aplicar_parche(v);
        cfg
    }

    /// Aplica únicamente los campos presentes y válidos en `v`, conservando el resto intacto.
    pub fn aplicar_parche(&mut self, v: &Value) {
        let Some(obj) = v.as_object() else { return };

        if let Some(m) = obj.get("modo").and_then(Value::as_str) {
            if matches!(m, "normal" | "transparente" | "acrilico" | "blur" | "isla" | "oculta") {
                self.modo = m.to_string();
            }
        }
        if let Some(n) = obj.get("opacidad").and_then(Value::as_u64) {
            self.opacidad = n.clamp(20, 100) as u8;
        }
        if let Some(b) = obj.get("flotante").and_then(Value::as_bool) {
            self.flotante = b;
        }
        if let Some(al) = obj.get("alineacion").and_then(Value::as_str) {
            if matches!(al, "izquierda" | "centro") {
                self.alineacion = al.to_string();
            }
        }
        if let Some(b) = obj.get("dinamica").and_then(Value::as_bool) {
            self.dinamica = b;
        }
        if let Some(b) = obj.get("auto_ocultar").and_then(Value::as_bool) {
            self.auto_ocultar = b;
        }
        if let Some(c) = obj.get("cristal").and_then(Value::as_str) {
            self.cristal = if c.is_empty() {
                String::new()
            } else if estilo_valido(c) {
                c.to_string()
            } else {
                self.cristal.clone()
            };
        }
        if let Some(me) = obj.get("menu_estilo").and_then(Value::as_str) {
            self.menu_estilo = if me.is_empty() {
                String::new()
            } else if estilo_valido(me) {
                me.to_string()
            } else {
                self.menu_estilo.clone()
            };
        }
        if let Some(b) = obj.get("barra_activa").and_then(Value::as_bool) {
            self.barra_activa = b;
        }
        if let Some(bp) = obj.get("barra_pos").and_then(Value::as_str) {
            if matches!(bp, "arriba" | "abajo" | "izquierda" | "derecha") {
                self.barra_pos = bp.to_string();
            }
        }
        if let Some(n) = obj.get("barra_opacidad").and_then(Value::as_u64) {
            self.barra_opacidad = n.min(100) as u8;
        }
        if let Some(b) = obj.get("barra_encima").and_then(Value::as_bool) {
            self.barra_encima = b;
        }
        if let Some(ef) = obj.get("barra_efecto").and_then(Value::as_str) {
            if efecto_musica_valido(ef) {
                self.barra_efecto = ef.to_string();
            }
        }
    }
}

/// Almacén en memoria y disco de perfiles por tema + configuración por defecto.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AlmacenShell {
    pub por_defecto: BarraTareasCfg,
    pub por_tema: BTreeMap<String, BarraTareasCfg>,
}

impl AlmacenShell {
    pub fn from_json(v: &Value) -> Self {
        let Some(obj) = v.as_object() else {
            return Self::default();
        };
        if obj.contains_key("por_defecto") || obj.contains_key("por_tema") {
            let por_defecto = obj
                .get("por_defecto")
                .map(BarraTareasCfg::from_json)
                .unwrap_or_default();
            let mut por_tema = BTreeMap::new();
            if let Some(mapa) = obj.get("por_tema").and_then(Value::as_object) {
                for (k, val) in mapa {
                    if tema_valido(k) {
                        let mut c = por_defecto.clone();
                        c.aplicar_parche(val);
                        por_tema.insert(k.clone(), c);
                    }
                }
            }
            Self { por_defecto, por_tema }
        } else {
            // Compatibilidad con formato plano legado (`barra_tareas.json`)
            Self {
                por_defecto: BarraTareasCfg::from_json(v),
                por_tema: BTreeMap::new(),
            }
        }
    }

    pub fn to_json(&self) -> Value {
        let mut mapa = Map::new();
        for (k, cfg) in &self.por_tema {
            mapa.insert(k.clone(), cfg.to_json());
        }
        json!({
            "version": 1,
            "por_defecto": self.por_defecto.to_json(),
            "por_tema": Value::Object(mapa),
        })
    }

    /// Devuelve la configuración efectiva para `tema` y si tiene un perfil propio guardado (`true`) o hereda `por_defecto` (`false`).
    pub fn resolver(&self, tema: Option<&str>) -> (BarraTareasCfg, bool) {
        if let Some(t) = tema.filter(|t| tema_valido(t)) {
            if let Some(cfg) = self.por_tema.get(t) {
                return (cfg.clone(), true);
            }
        }
        (self.por_defecto.clone(), false)
    }

    /// Guarda la configuración completa para `tema` (o en `por_defecto` si no hay tema activo).
    /// Devuelve `true` si quedó guardado como perfil propio de un tema.
    pub fn guardar(&mut self, tema: Option<&str>, cfg: BarraTareasCfg) -> bool {
        if let Some(t) = tema.filter(|t| tema_valido(t)) {
            self.por_tema.insert(t.to_string(), cfg);
            true
        } else {
            self.por_defecto = cfg;
            false
        }
    }

    /// Aplica un parche parcial sobre la configuración efectiva de `tema` y la guarda.
    pub fn parchar(&mut self, tema: Option<&str>, cambios: &Value) -> (BarraTareasCfg, bool) {
        let (mut cfg, _) = self.resolver(tema);
        cfg.aplicar_parche(cambios);
        let pers = self.guardar(tema, cfg.clone());
        (cfg, pers)
    }

    /// Borra la personalización de `tema` para que vuelva a heredar `por_defecto`.
    pub fn restablecer_tema(&mut self, tema: &str) -> BarraTareasCfg {
        self.por_tema.remove(tema);
        self.por_defecto.clone()
    }

    /// Establece `cfg` como configuración por defecto global y limpia los perfiles propios para que todos los temas la usen.
    pub fn aplicar_a_todos(&mut self, cfg: BarraTareasCfg) {
        self.por_defecto = cfg;
        self.por_tema.clear();
    }

    /// Si se renombra un fondo/proyecto, traslada su perfil guardado al nombre nuevo.
    pub fn renombrar(&mut self, antiguo: &str, nuevo: &str) -> bool {
        if !tema_valido(nuevo) {
            return false;
        }
        if let Some(cfg) = self.por_tema.remove(antiguo) {
            self.por_tema.insert(nuevo.to_string(), cfg);
            true
        } else {
            false
        }
    }

    /// Si se elimina un fondo/proyecto, limpia su perfil guardado.
    pub fn eliminar(&mut self, nombre: &str) -> bool {
        self.por_tema.remove(nombre).is_some()
    }

    /// Lista ordenada de temas que tienen una configuración propia guardada.
    pub fn temas_personalizados(&self) -> Vec<String> {
        self.por_tema.keys().cloned().collect()
    }
}

/// Carga `temas_shell.json`; si aún no existe, migra `barra_tareas.json` y la marca `sin_barra`.
pub fn cargar_en(ruta_temas: &Path, ruta_legado: Option<&Path>, barra_apagada_legado: bool) -> AlmacenShell {
    if let Ok(s) = std::fs::read_to_string(ruta_temas) {
        if let Ok(v) = serde_json::from_str::<Value>(&s) {
            return AlmacenShell::from_json(&v);
        }
    }
    let mut por_defecto = ruta_legado
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .map(|v| BarraTareasCfg::from_json(&v))
        .unwrap_or_default();
    if barra_apagada_legado {
        por_defecto.barra_activa = false;
    }
    AlmacenShell {
        por_defecto,
        por_tema: BTreeMap::new(),
    }
}

/// Escritura atómica en disco (`.tmp` + rename) para no corromper el JSON ante cierres bruscos.
pub fn guardar_en(ruta_temas: &Path, almacen: &AlmacenShell) -> std::io::Result<()> {
    let txt = serde_json::to_string_pretty(&almacen.to_json())
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    if let Some(p) = ruta_temas.parent() {
        std::fs::create_dir_all(p)?;
    }
    let tmp = ruta_temas.with_extension("tmp");
    std::fs::write(&tmp, txt)?;
    std::fs::rename(&tmp, ruta_temas)
}

/// Mantiene espejo de la configuración activa en `barra_tareas.json` por compatibilidad.
pub fn guardar_legado_en(ruta_legado: &Path, cfg: &BarraTareasCfg) {
    if let Ok(s) = serde_json::to_string_pretty(&cfg.to_json()) {
        if let Some(p) = ruta_legado.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        let tmp = ruta_legado.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() {
            let _ = std::fs::rename(&tmp, ruta_legado);
        }
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn validacion_campos_y_limites() {
        let cfg = BarraTareasCfg::from_json(&json!({
            "modo": "invalido",
            "opacidad": 5,
            "alineacion": "izquierda",
            "cristal": "marea",
            "menu_estilo": "mecanismo",
            "barra_activa": false,
            "barra_pos": "abajo",
            "barra_opacidad": 250,
            "barra_encima": true,
            "barra_efecto": "Anillo"
        }));
        assert_eq!(cfg.modo, "normal");
        assert_eq!(cfg.opacidad, 20);
        assert_eq!(cfg.alineacion, "izquierda");
        assert_eq!(cfg.cristal, "marea");
        assert_eq!(cfg.menu_estilo, "mecanismo");
        assert!(!cfg.barra_activa);
        assert_eq!(cfg.barra_pos, "abajo");
        assert_eq!(cfg.barra_opacidad, 100);
        assert!(cfg.barra_encima);
        assert_eq!(cfg.barra_efecto, "Anillo");

        // Valores desconocidos en estilo o efecto no pisan los válidos
        let mut c2 = cfg.clone();
        c2.aplicar_parche(&json!({ "cristal": "inventado", "menu_estilo": "falso", "barra_efecto": "ruido" }));
        assert_eq!(c2.cristal, "marea");
        assert_eq!(c2.menu_estilo, "mecanismo");
        assert_eq!(c2.barra_efecto, "Anillo");

        // Cadena vacía limpia cristal y menu_estilo (volver a heredar / sin cristal)
        c2.aplicar_parche(&json!({ "cristal": "", "menu_estilo": "" }));
        assert_eq!(c2.cristal, "");
        assert_eq!(c2.menu_estilo, "");
    }

    #[test]
    fn aislamiento_por_tema_y_respaldo_por_defecto() {
        let mut alm = AlmacenShell::default();
        alm.por_defecto.modo = "transparente".into();
        alm.por_defecto.cristal = "luna".into();

        // Tema sin perfil hereda por_defecto
        let (c_nav, pers_nav) = alm.resolver(Some("navia"));
        assert!(!pers_nav);
        assert_eq!(c_nav.cristal, "luna");

        // Parche en columbina solo cambia columbina
        let (c_col, pers_col) = alm.parchar(Some("columbina"), &json!({
            "cristal": "marea",
            "menu_estilo": "carmesi",
            "barra_pos": "abajo",
            "barra_efecto": "Chispas",
            "barra_activa": false
        }));
        assert!(pers_col);
        assert_eq!(c_col.modo, "transparente"); // heredado antes del parche
        assert_eq!(c_col.cristal, "marea");
        assert_eq!(c_col.menu_estilo, "carmesi");
        assert_eq!(c_col.barra_pos, "abajo");
        assert_eq!(c_col.barra_efecto, "Chispas");
        assert!(!c_col.barra_activa);

        // navia sigue heredando por_defecto
        let (c_nav2, pers_nav2) = alm.resolver(Some("navia"));
        assert!(!pers_nav2);
        assert_eq!(c_nav2.cristal, "luna");
        assert_eq!(c_nav2.menu_estilo, "");
        assert!(c_nav2.barra_activa);

        // Restablecer columbina la devuelve a por_defecto
        let rest = alm.restablecer_tema("columbina");
        assert_eq!(rest.cristal, "luna");
        assert!(!alm.resolver(Some("columbina")).1);
    }

    #[test]
    fn aplicar_a_todos_y_ciclo_de_vida_proyecto() {
        let mut alm = AlmacenShell::default();
        alm.parchar(Some("furina"), &json!({ "cristal": "marea", "menu_estilo": "marea" }));
        assert!(alm.renombrar("furina", "furina-burbujas"));
        assert!(!alm.resolver(Some("furina")).1);
        assert_eq!(alm.resolver(Some("furina-burbujas")).0.cristal, "marea");

        alm.parchar(Some("columbina"), &json!({ "cristal": "luna" }));
        assert_eq!(alm.temas_personalizados(), vec!["columbina", "furina-burbujas"]);

        assert!(alm.eliminar("columbina"));
        assert_eq!(alm.temas_personalizados(), vec!["furina-burbujas"]);

        let mut global = BarraTareasCfg::default();
        global.modo = "transparente".into();
        global.cristal = "escarcha".into();
        global.menu_estilo = "liso".into();
        global.barra_efecto = "Barras".into();
        alm.aplicar_a_todos(global.clone());
        assert!(alm.temas_personalizados().is_empty());
        assert_eq!(alm.resolver(Some("furina-burbujas")), (global.clone(), false));
        assert_eq!(alm.resolver(Some("tema-nuevo")), (global, false));
    }

    #[test]
    fn migracion_desde_legado_y_persistencia_disco() {
        let dir = std::env::temp_dir().join(format!("wps_temas_shell_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let legado = dir.join("barra_tareas.json");
        let temas = dir.join("temas_shell.json");

        std::fs::write(&legado, r#"{"modo":"transparente","opacidad":50,"cristal":"rayo","barra_pos":"derecha","barra_opacidad":40,"barra_encima":true}"#).unwrap();

        // Sin temas_shell.json -> migra legado + sin_barra = true
        let mut alm = cargar_en(&temas, Some(&legado), true);
        assert_eq!(alm.por_defecto.modo, "transparente");
        assert_eq!(alm.por_defecto.cristal, "rayo");
        assert_eq!(alm.por_defecto.barra_pos, "derecha");
        assert_eq!(alm.por_defecto.barra_opacidad, 40);
        assert!(alm.por_defecto.barra_encima);
        assert!(!alm.por_defecto.barra_activa);
        assert_eq!(alm.por_defecto.barra_efecto, "Líquido");

        // Guardar tema y releer desde disco
        alm.parchar(Some("velada"), &json!({ "cristal": "carmesi", "menu_estilo": "carmesi", "barra_activa": true, "barra_efecto": "Chispas" }));
        guardar_en(&temas, &alm).unwrap();

        let alm2 = cargar_en(&temas, Some(&legado), false);
        assert_eq!(alm2, alm);
        let (v, pers) = alm2.resolver(Some("velada"));
        assert!(pers);
        assert_eq!(v.cristal, "carmesi");
        assert_eq!(v.menu_estilo, "carmesi");
        assert!(v.barra_activa);
        assert_eq!(v.barra_efecto, "Chispas");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn tema_de_raiz_filtra_nombres_seguros() {
        assert_eq!(tema_de_raiz(Some(Path::new(r"C:\datos\wallpapers\columbina"))), Some("columbina".into()));
        assert_eq!(tema_de_raiz(None), None);
        assert!(!tema_valido(""));
        assert!(!tema_valido("../otro"));
        assert!(!tema_valido("a/b"));
        assert!(tema_valido("006ktimhgy1ijitx5qylpj34ng2kre87"));
    }

    #[test]
    fn rendimiento_almacen_100_temas() {
        use std::time::Instant;
        let dir = std::env::temp_dir().join(format!("wps_temas_bench_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let temas = dir.join("temas_shell.json");

        let mut alm = AlmacenShell::default();
        for i in 0..100 {
            alm.parchar(
                Some(&format!("tema_{i:03}")),
                &json!({
                    "modo": "transparente",
                    "cristal": if i % 2 == 0 { "luna" } else { "marea" },
                    "menu_estilo": "mecanismo",
                    "barra_efecto": "Chispas",
                    "barra_opacidad": (i % 100) as u64
                }),
            );
        }

        let t0 = Instant::now();
        for i in 0..10_000 {
            let k = format!("tema_{:03}", i % 100);
            let (c, pers) = alm.resolver(Some(&k));
            assert!(pers && !c.cristal.is_empty());
        }
        let d_resolver = t0.elapsed();

        let t1 = Instant::now();
        guardar_en(&temas, &alm).unwrap();
        let d_guardar = t1.elapsed();

        let t2 = Instant::now();
        let alm2 = cargar_en(&temas, None, false);
        let d_cargar = t2.elapsed();
        assert_eq!(alm2.por_tema.len(), 100);

        let tam = std::fs::metadata(&temas).unwrap().len();
        eprintln!(
            "[bench temas_shell] 100 temas ({tam} B): 10k resolver={:?} ({:.2} us/op), guardar={:?}, cargar={:?}",
            d_resolver,
            d_resolver.as_secs_f64() * 1e6 / 10_000.0,
            d_guardar,
            d_cargar
        );
        // Incluso en compilación debug sin optimizaciones debe ir holgado
        assert!(d_resolver.as_millis() < 500, "resolver demasiado lento: {d_resolver:?}");
        assert!(d_guardar.as_millis() < 250, "guardar demasiado lento: {d_guardar:?}");
        assert!(d_cargar.as_millis() < 250, "cargar demasiado lento: {d_cargar:?}");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
