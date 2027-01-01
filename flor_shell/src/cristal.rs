// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Cristal animado detras de la barra de tareas de Windows (27-12-2026 — [Claude]).
//! Por cada barra (la principal y la de cada pantalla mas), una ventana transparente y sin clics va pegada justo debajo en el orden de ventanas y la sigue cuando se esconde o asoma;
//! ui/cristal.html dibuja una pieza de cristal bajo cada grupo de botones. La barra tiene que ser transparente (TranslucentTB).
// shortcut: hasta 4 barras, abajo, y con el fondo repetido en cada pantalla; con el fondo en «extender» el cristal de cada una ensena la foto entera.
use std::{sync::{atomic::{AtomicBool, Ordering}, Mutex}, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use windows::{core::{w, PCWSTR}, Win32::{Foundation::*, Graphics::Gdi::*, UI::WindowsAndMessaging::*}};

/// Los mismos nombres que `EF` de ui/cristal.html, mas el cristal quieto.
const EFECTOS: [&str; 13] = ["liso", "viento", "roca", "rayo", "hoja", "marea", "llama", "escarcha", "carmesi", "luna", "mecanismo", "abismo", "experimento"];
pub fn valido(e: &str) -> bool { EFECTOS.contains(&e) }

const TOPE: usize = 4;
/// Una ventana por barra; la primera es la de la pantalla principal.
const NOMBRES: [&str; TOPE] = ["cristal", "cristal-2", "cristal-3", "cristal-4"];
/// De cada barra, tramos [izq, der] de botones, en pixeles desde su borde izquierdo, y a que barra pertenecen: al quitar una pantalla o reiniciarse
/// el Explorador, otra barra ocupa el sitio y las medidas viejas no le valen.
static TRAMOS: Mutex<[(isize, Vec<[i32; 2]>); TOPE]> = Mutex::new([const { (0, Vec::new()) }; TOPE]);
/// La barra esta quieta y entera a la vista: solo entonces se miden sus botones.
static MEDIBLE: [AtomicBool; TOPE] = [const { AtomicBool::new(false) }; TOPE];

/// Las barras de tareas de ahora: la principal y luego las demas, de izquierda a derecha para que cada una conserve su sitio en la lista.
fn barras() -> Vec<HWND> {
    unsafe {
        let mut otras = Vec::new();
        let mut h = None;
        while let Ok(b) = FindWindowExW(None, h, w!("Shell_SecondaryTrayWnd"), PCWSTR::null()) {
            let mut r = RECT::default();
            if GetWindowRect(b, &mut r).is_ok() { otras.push((r.left, r.top, b)); }
            h = Some(b);
            if otras.len() > 16 { break; }
        }
        otras.sort_by_key(|o| (o.0, o.1));
        // sin la principal (el Explorador se esta reiniciando) no hay lista: si no, una secundaria ocuparia su sitio
        let Ok(p) = FindWindowW(w!("Shell_TrayWnd"), None) else { return Vec::new() };
        std::iter::once(p).chain(otras.into_iter().map(|o| o.2)).take(TOPE).collect()
    }
}

/// Junta los botones que estan cerca; si salen mas de 4 grupos (el tope del sombreador) une los mas proximos.
fn agrupar(mut v: Vec<[i32; 2]>, hueco: i32) -> Vec<[i32; 2]> {
    v.sort();
    let mut g: Vec<[i32; 2]> = Vec::new();
    for t in v {
        match g.last_mut() {
            Some(u) if t[0] - u[1] < hueco => u[1] = u[1].max(t[1]),
            _ => g.push(t),
        }
    }
    while g.len() > 4 {
        let i = (1..g.len()).min_by_key(|&i| g[i][0] - g[i - 1][1]).unwrap();
        g[i - 1][1] = g[i][1];
        g.remove(i);
    }
    g
}

/// Botones de la barra por UI Automation (inicio, buscador, aplicaciones, bandeja, reloj).
fn medir(auto: &windows::Win32::UI::Accessibility::IUIAutomation, barra: HWND) -> windows::core::Result<Vec<[i32; 2]>> {
    use windows::Win32::UI::Accessibility::*;
    unsafe {
        let mut r = RECT::default();
        GetWindowRect(barra, &mut r)?;
        let alto = r.bottom - r.top;
        let pide = auto.CreateCacheRequest()?;
        pide.AddProperty(UIA_BoundingRectanglePropertyId)?;
        let boton = auto.CreatePropertyCondition(UIA_ControlTypePropertyId, &UIA_ButtonControlTypeId.0.into())?;
        let lista = auto.ElementFromHandle(barra)?.FindAllBuildCache(TreeScope_Descendants, &boton, &pide)?;
        let mut v = Vec::new();
        for i in 0..lista.Length()? {
            let b = lista.GetElement(i)?.CachedBoundingRectangle()?;
            let ancho = b.right - b.left;
            // fuera: «mostrar escritorio» (una rendija), lo que Windows guarda plegado y lo que no esta dentro de la barra
            if ancho * 3 > alto && ancho < (r.right - r.left) / 2 && b.left >= r.left && b.right <= r.right && b.top >= r.top - 2 && b.bottom <= r.bottom + 2 {
                v.push([b.left - r.left, b.right - r.left]);
            }
        }
        Ok(agrupar(v, alto * 2 / 3))
    }
}

/// Hilo aparte: UI Automation habla con el Explorador y puede tardar; la ventana no debe esperarla.
fn medidor() {
    use windows::Win32::{System::Com::*, UI::Accessibility::*};
    std::thread::spawn(|| unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let mut auto: Option<IUIAutomation> = None;
        let mut prisa = 20;   // la primera medida corre prisa; si no sale en 20 intentos, al ritmo normal para no cargar al Explorador
        loop {
            // hay una barra a la vista sin medir
            let falta = { let t = TRAMOS.lock().unwrap(); (0..TOPE).any(|i| t[i].1.is_empty() && MEDIBLE[i].load(Ordering::Relaxed)) };
            if !falta { prisa = 20; }
            std::thread::sleep(Duration::from_millis(if falta && prisa > 0 { 60 } else if falta || (0..TOPE).any(|i| MEDIBLE[i].load(Ordering::Relaxed)) { 1200 } else { 100 }));
            if (0..TOPE).all(|i| !MEDIBLE[i].load(Ordering::Relaxed)) { continue; }
            prisa -= (falta && prisa > 0) as i32;
            if auto.is_none() { auto = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok(); }
            let Some(a) = &auto else { continue };
            for (i, b) in barras().into_iter().enumerate() {
                if !MEDIBLE[i].load(Ordering::Relaxed) || (falta && prisa > 0 && !TRAMOS.lock().unwrap()[i].1.is_empty()) { continue; }
                // si falla o la barra empezo a esconderse a mitad de la medida, valen las medidas anteriores
                if let Ok(t) = medir(a, b) { if !t.is_empty() && MEDIBLE[i].load(Ordering::Relaxed) { TRAMOS.lock().unwrap()[i] = (b.0 as isize, t); } }
            }
        }
    });
}

/// El texto de la barra es oscuro con el tema claro de Windows, y el cristal esta calculado para texto blanco.
pub fn tema_claro() -> bool {
    use windows::Win32::System::Registry::*;
    let (mut v, mut n) = (0u32, 4u32);
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"), w!("SystemUsesLightTheme"),
            RRF_RT_REG_DWORD, None, Some(&mut v as *mut u32 as _), Some(&mut n)).is_ok() && v != 0
    }
}

/// ¿Un juego o un video a pantalla completa ocupa el monitor `m`? Una ventana maximizada normal no cuenta: la barra puede asomar encima.
fn pantalla_completa(m: &RECT) -> bool {
    unsafe {
        let h = GetForegroundWindow();
        if h.0.is_null() || IsIconic(h).as_bool() { return false; }
        let mut c = [0u16; 64];
        let n = GetClassNameW(h, &mut c).max(0) as usize;
        if matches!(String::from_utf16_lossy(&c[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "XamlExplorerHostIslandWindow" | "Windows.UI.Core.CoreWindow") { return false; }
        let mut r = RECT::default();
        if GetWindowRect(h, &mut r).is_err() { return false; }
        let marco = GetWindowLongW(h, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
        r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom && !(marco && IsZoomed(h).as_bool())
    }
}

fn crear(app: &AppHandle, i: usize) {
    let b = WebviewWindowBuilder::new(app, NOMBRES[i], WebviewUrl::App("cristal.html".into()))
        .title("Wallposelenia · cristal").inner_size(100.0, 100.0).position(0.0, 0.0)
        .decorations(false).transparent(true).shadow(false).resizable(false).always_on_top(true).skip_taskbar(true)
        .focused(false).focusable(false).visible(false);
    #[cfg(feature = "prueba")]
    let b = b.data_directory(std::env::temp_dir().join("wps_prueba_cristal"));
    match b.build() {
        Ok(w) => { let _ = w.set_ignore_cursor_events(true); super::sin_foco(&w); }
        Err(e) => eprintln!("no pude poner el cristal: {e}"),
    }
}

#[derive(Default)]
struct Vista { visible: bool, puesto: [i32; 4], orden: Option<Instant>, mirado: Option<Instant>, estorba: bool, enviado: String, cuando: Option<Instant> }

fn mandar(w: &tauri::WebviewWindow, v: &mut Vista, s: String) {
    // se repite cada 2 s porque la pagina puede haberse recargado; ella ignora lo que ya tiene
    if s != v.enviado || v.cuando.is_none_or(|t| t.elapsed() > Duration::from_secs(2)) {
        let _ = w.eval(format!("window.cristal&&cristal({s})"));
        v.enviado = s;
        v.cuando = Some(Instant::now());
    }
}

fn quitar_de_la_vista(w: &tauri::WebviewWindow, v: &mut Vista, i: usize) {
    MEDIBLE[i].store(false, Ordering::Relaxed);
    if v.visible { super::ocultar(w); v.visible = false; }
    mandar(w, v, r#"{"pausa":true}"#.into());
}

/// Una vuelta del vigilante para la barra `i` (`None`: esa barra ya no existe). Devuelve los ms hasta la siguiente.
fn paso(app: &AppHandle, v: &mut Vista, i: usize, barra: Option<HWND>, cfg: &super::BarraTareasCfg) -> u64 {
    let ventana = app.get_webview_window(NOMBRES[i]);
    // la de la principal espera escondida si el Explorador se reinicia; las otras se van con su pantalla
    if !cfg.cristal_activo() || (barra.is_none() && i > 0) {
        if let Some(w) = ventana {
            let _ = super::en_hilo_ventanas(app, |app| super::cerrar_y_esperar(app, w)).join();
        }
        MEDIBLE[i].store(false, Ordering::Relaxed);
        TRAMOS.lock().unwrap()[i].1.clear();
        *v = Vista::default();
        return 300;
    }
    let Some(w) = ventana else {
        *v = Vista::default();
        let _ = super::en_hilo_ventanas(app, move |app| crear(app, i)).join();
        return if app.get_webview_window(NOMBRES[i]).is_some() { 50 } else { 5000 };
    };
    let Ok(h) = w.hwnd() else { return 500 };
    let h = HWND(h.0 as *mut _);
    unsafe {
        let (mut r, mut mi) = (RECT::default(), MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() });
        let barra = match barra {
            Some(b) if GetWindowRect(b, &mut r).is_ok() && GetMonitorInfoW(MonitorFromWindow(b, MONITOR_DEFAULTTONEAREST), &mut mi).as_bool() => b,
            _ => { quitar_de_la_vista(&w, v, i); TRAMOS.lock().unwrap()[i].1.clear(); return 500; }
        };
        { let mut t = TRAMOS.lock().unwrap(); if t[i].0 != barra.0 as isize { t[i] = (barra.0 as isize, Vec::new()); } }
        let (m, ancho, alto) = (mi.rcMonitor, r.right - r.left, r.bottom - r.top);
        if v.mirado.is_none_or(|t| t.elapsed() > Duration::from_millis(400)) {
            v.mirado = Some(Instant::now());
            // con una ventana maximizada se queda: medido el 27-12, TranslucentTB no siempre vuelve solida la barra y los iconos quedan sobre el texto de la ventana
            v.estorba = pantalla_completa(&m) || tema_claro();
        }
        let a_la_vista = m.bottom - r.top;
        // con algo a pantalla completa en este monitor, Windows le quita a la barra el «siempre encima» aunque el foco este en otro
        let encima = GetWindowLongW(barra, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
        if v.estorba || !encima || a_la_vista <= alto / 12 || alto < 20 || ancho * 10 < (m.right - m.left) * 9 || r.bottom < m.bottom - 2 || !IsWindowVisible(barra).as_bool() {
            quitar_de_la_vista(&w, v, i);
            return 30;
        }
        // unidades del dibujo: la barra mide 60 y encima quedan 26 para lo que sobresale
        let k = alto as f64 / 60.0;
        let al = (86.0 * k).round() as i32;
        let sitio = [r.left, r.bottom - al, ancho, al];
        let movida = v.puesto != sitio;
        // al pasar a una pantalla con otra escala, Windows le cambia el tamano por su cuenta despues de colocarla
        let mut real = RECT::default();
        let torcida = GetWindowRect(h, &mut real).is_ok() && [real.left, real.top, real.right - real.left, real.bottom - real.top] != sitio;
        let descolocada = (torcida || GetWindow(barra, GW_HWNDNEXT).ok() != Some(h)) && v.orden.is_none_or(|t| t.elapsed() > Duration::from_millis(150));
        if movida || !v.visible || descolocada {
            let _ = SetWindowPos(h, Some(barra), sitio[0], sitio[1], sitio[2], sitio[3], SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER);
            (v.puesto, v.visible, v.orden) = (sitio, true, Some(Instant::now()));
        }
        MEDIBLE[i].store(!movida && r.bottom <= m.bottom, Ordering::Relaxed);
        let an = ancho as f64 / k;
        let piezas: Vec<[f64; 4]> = TRAMOS.lock().unwrap()[i].1.iter().map(|t| {
            let (a, b) = ((t[0] as f64 / k - 8.0).max(6.0), (t[1] as f64 / k + 8.0).min(an - 6.0));
            [a, 30.0, (b - a).max(52.0), 52.0]
        }).collect();
        let al_dibujo = al as f64 / k;
        mandar(&w, v, serde_json::json!({ "efecto": cfg.cristal, "K": k, "An": an, "Al": al_dibujo, "Mh": (m.bottom - m.top) as f64 / k, "piezas": piezas }).to_string());
        if movida { 8 } else { 30 }
    }
}

pub fn vigilar(app: AppHandle) {
    medidor();
    std::thread::spawn(move || {
        let mut v: [Vista; TOPE] = Default::default();
        let mut toca = [Instant::now(); TOPE];   // cada barra a su ritmo: una escondida no frena a la que se mueve
        let mut gen = 0u64;
        let mut cfg = app.state::<super::BarraTareasEstado>().0.lock().unwrap().clone();
        loop {
            let g_act = super::SHELL_GEN.load(Ordering::Acquire);
            if g_act != gen {
                gen = g_act;
                cfg = app.state::<super::BarraTareasEstado>().0.lock().unwrap().clone();
            }
            // se buscan en cada vuelta: si el Explorador se reinicia o se enchufa una pantalla, las barras son otras ventanas
            let b = if cfg.cristal_activo() { barras() } else { Vec::new() };
            for i in 0..TOPE {
                if Instant::now() >= toca[i] { toca[i] = Instant::now() + Duration::from_millis(paso(&app, &mut v[i], i, b.get(i).copied(), &cfg)); }
            }
            let falta = toca.iter().min().unwrap().saturating_duration_since(Instant::now());
            std::thread::sleep(falta.clamp(Duration::from_millis(1), Duration::from_millis(300)));
        }
    });
}

/// Bytes de la imagen del fondo activo para ui/cristal.html y ui/barra.html; en los fondos de video, el propio video (la pagina saca un cuadro).
#[tauri::command]
pub async fn cristal_fondo(window: tauri::WebviewWindow, app: AppHandle) -> Result<tauri::ipc::Response, String> {
    if !matches!(window.label(), "barra" | "menu") { super::solo_desde(&window, &NOMBRES)?; }
    let raiz = app.state::<super::Cfg>().raiz.lock().unwrap().clone().ok_or("no hay fondo activo")?;
    ["original_hd.png", "original.jpg", "fondo.mp4", "fondo.webm", "fondo.gif", "fondo_sin.jpg", "miniatura.jpg"].iter().map(|n| raiz.join(n))
        .find(|p| p.metadata().is_ok_and(|m| m.is_file() && m.len() < 120 << 20))
        .and_then(|p| std::fs::read(p).ok()).map(tauri::ipc::Response::new).ok_or_else(|| "el fondo no tiene imagen".into())
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn agrupa_la_barra_real() {
        // medida del 27-12 (125 %): clima, inicio + aplicaciones, bandeja + reloj
        let v = vec![[1348, 1403], [8, 198], [517, 572], [572, 853], [853, 1348], [1516, 1556], [1556, 1803], [1813, 1900]];
        assert_eq!(agrupar(v, 40), [[8, 198], [517, 1403], [1516, 1900]]);
        assert_eq!(agrupar(vec![], 40), Vec::<[i32; 2]>::new());
        assert_eq!(agrupar((0..6).map(|i| [i * 200, i * 200 + 50 + i]).collect(), 40).len(), 4);
    }
    #[test]
    fn cada_barra_con_su_ventana() {
        assert_eq!(TRAMOS.lock().unwrap().len(), NOMBRES.len());
        assert!(NOMBRES.iter().all(|n| n.starts_with("cristal")), "el permiso de capabilities/default.json es cristal*");
        assert!(barras().len() <= TOPE);
    }
    #[test]
    fn solo_efectos_conocidos() { assert!(valido("marea") && valido("liso") && !valido("") && !valido("otro")); }
}
