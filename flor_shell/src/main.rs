// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
// Shell de Flor de Noche, reconstruido el 07-11-2026: el original (Tauri 0.1.0) no tenia
// codigo fuente. Hace lo que el LEEME_CLAUDE del sidecar describe: sirve la carpeta del
// proyecto (motor + escena) a una ventana y la pega al escritorio (WorkerW), con bandeja.
//
// Uso:  flor_shell --carpeta <proyecto> [--ventana]
//   sin --carpeta lee %APPDATA%\com.flordenoche.studio\wallpaper_activo.txt
//   --ventana: ventana normal (para mirar/depurar sin tocar el escritorio)
//       flor_shell preparar <imagen> <nombre> [--salida <carpeta>] [--instalar]
//   lanza el sidecar (ilustracion -> proyecto con zonas) y reenvia su progreso por stdout;
//   --instalar ademas lo deja como fondo activo
//       flor_shell instalar <proyecto>   (solo lo segundo: proyecto + motor -> wallpapers\ y activo)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, Mutex},
};
use tauri::{
    Emitter,
    http::Response,
    image::Image,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder,
};

#[cfg(windows)]
mod cristal;
#[cfg(windows)]
mod equipo;
mod reserva;
mod ajustes_rust;
mod ligero;
mod lectura_rust;
mod optimizar_rust;
mod portadas_rust;
mod restaurar;
mod vigilante;
mod paleta_rust;
mod temas_shell;
mod widgets_rust;
use temas_shell::{AlmacenShell, BarraTareasCfg};

struct Cfg {
    ventana: bool,
    raiz: Mutex<Option<PathBuf>>, // proyecto servido ahora (canonicalizado: es la jaula de lo que se puede servir)
}
struct Ocupado(AtomicBool); // un solo sidecar a la vez: la segmentacion llega a ~7 GB de RAM
// lo que el menu (Win+Alt+Espacio) fuerza sobre el modo del motor, mas los interruptores del centro de control
struct Control { pausa: AtomicBool, ahorro: AtomicBool, cafeina: AtomicBool, dnd: AtomicBool, solo_fondo: AtomicBool }

fn carpeta_de(args: &[String]) -> Result<PathBuf, String> {
    let ruta = match args.iter().position(|a| a == "--carpeta") {
        Some(i) => args.get(i + 1).cloned().ok_or("falta el valor de --carpeta")?,
        None => {
            let appdata = std::env::var("APPDATA").map_err(|_| "sin %APPDATA%")?;
            let txt = Path::new(&appdata).join("com.flordenoche.studio").join("wallpaper_activo.txt");
            std::fs::read_to_string(&txt).map_err(|e| format!("no leo {}: {e}", txt.display()))?
        }
    };
    let raiz = Path::new(ruta.trim()).canonicalize().map_err(|e| format!("carpeta invalida: {e}"))?;
    if !raiz.join("index.html").is_file() {
        return Err(format!("{} no tiene index.html (¿es un proyecto con motor?)", raiz.display()));
    }
    Ok(raiz)
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json",
        "css" => "text/css",
        "glsl" | "txt" | "md" => "text/plain; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

/// Sirve un archivo de la carpeta del proyecto. Rechaza todo lo que salga de ella.
// shortcut: sin percent-decoding ni Range; hoy ningun archivo del motor lo necesita, añadirlo si hay audio/video.
/// Protocolo `prev://localhost/<proyecto>/<archivo>` para vista previa REAL de widgets, bordes y efectos en el Studio.
/// Sirve `preview_widgets.html`, los módulos más recientes de `rice_widgets/widgets/` (o del fondo) y los assets del fondo.
fn prev_protocolo(app: &AppHandle, uri_path: &str) -> Response<Vec<u8>> {
    let trimmed = uri_path.trim_start_matches('/');
    let Some((proy_raw, resto)) = trimmed.split_once('/') else {
        return Response::builder().status(404).body(Vec::new()).unwrap();
    };
    let proy = decodificar_url_seg(proy_raw);
    if !es_hijo(&proy) || resto.contains("..") {
        return Response::builder().status(403).body(Vec::new()).unwrap();
    }
    if resto == "__prev.html" {
        return Response::builder()
            .header("Content-Type", "text/html; charset=utf-8")
            .header("Cache-Control", "no-store")
            .body(include_bytes!("../ui/preview_widgets.html").to_vec())
            .unwrap();
    }
    let dir_wp = datos_dir().ok().map(|d| d.join("wallpapers").join(&proy)).filter(|d| d.is_dir());
    let dir_pr = proyectos_dir().ok().map(|d| d.join(&proy)).filter(|d| d.is_dir());
    let Some(dir_raw) = dir_wp.or(dir_pr) else {
        return Response::builder().status(404).body(Vec::new()).unwrap();
    };
    let Ok(dir) = dir_raw.canonicalize() else {
        return Response::builder().status(404).body(Vec::new()).unwrap();
    };
    // Módulos de widgets: prioriza kit dev si existe, luego el kit embebido en flor_shell.exe (cero dependencias externas), y por último los del fondo.
    if let Some(nom_w) = resto.strip_prefix("widgets/") {
        if es_hijo(nom_w) {
            let dev_cands = [
                dev_ruta("scripts").and_then(|d| d.parent().map(|p| p.join("widgets").join(nom_w))),
                Some(PathBuf::from(r"C:\personalizacion\rice_widgets\widgets").join(nom_w)),
            ];
            for cand in dev_cands.into_iter().flatten() {
                if cand.is_file() {
                    if let Ok(bytes) = std::fs::read(&cand) {
                        return Response::builder()
                            .header("Content-Type", mime(&cand))
                            .header("Cache-Control", "no-store")
                            .body(bytes)
                            .unwrap();
                    }
                }
            }
            if let Some(emb) = ajustes_rust::archivo_kit_embebido(nom_w) {
                return Response::builder()
                    .header("Content-Type", "application/javascript; charset=utf-8")
                    .header("Cache-Control", "no-store")
                    .body(emb.to_vec())
                    .unwrap();
            }
            let local_cands = [
                Some(dir.join("widgets").join(nom_w)),
                app.state::<Cfg>().raiz.lock().unwrap().as_ref().map(|r| r.join("widgets").join(nom_w)),
            ];
            for cand in local_cands.into_iter().flatten() {
                if cand.is_file() {
                    if let Ok(bytes) = std::fs::read(&cand) {
                        return Response::builder()
                            .header("Content-Type", mime(&cand))
                            .header("Cache-Control", "no-store")
                            .body(bytes)
                            .unwrap();
                    }
                }
            }
        }
    }
    if resto == "engine.js" && !dir.join("engine.js").is_file() {
        if let Some(r_act) = app.state::<Cfg>().raiz.lock().unwrap().clone() {
            return servir(&r_act, "/engine.js");
        }
    }
    servir(&dir, &format!("/{resto}"))
}

fn decodificar_url_seg(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Ok(h1), Ok(h2)) = (
                std::str::from_utf8(&bytes[i + 1..i + 2]).and_then(|x| Ok(u8::from_str_radix(x, 16))),
                std::str::from_utf8(&bytes[i + 2..i + 3]).and_then(|x| Ok(u8::from_str_radix(x, 16))),
            ) {
                if let (Ok(a), Ok(b)) = (h1, h2) {
                    out.push((a << 4) | b);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_string())
}

fn servir(raiz: &Path, uri_path: &str) -> Response<Vec<u8>> {
    let rel = uri_path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    let dentro = raiz.join(rel).canonicalize().ok().filter(|p| p.starts_with(raiz) && p.is_file());
    match dentro.and_then(|p| std::fs::read(&p).ok().map(|b| (p, b))) {
        Some((p, bytes)) => {
            // no-store evita que WebView2 mezcle texturas cacheadas al cambiar fondos o acumule RAM en caché HTTP
            Response::builder()
                .header("Content-Type", mime(&p))
                .header("Cache-Control", "no-store, no-cache, must-revalidate")
                .header("Pragma", "no-cache")
                .header("Expires", "0")
                .body(bytes)
                .unwrap()
        }
        None => Response::builder().status(404).body(Vec::new()).unwrap(),
    }
}

/// El WorkerW donde va el fondo. En Windows 11 24H2+ es hijo de Progman. Antes (23H2, Windows 10) los iconos
/// (SHELLDLL_DefView) pasan a un WorkerW suelto y el fondo va en el WorkerW siguiente: colgado de Progman queda
/// tapado por ese y se ve el escritorio sin animar.
#[cfg(windows)]
unsafe fn workerw_del_fondo(progman: windows::Win32::Foundation::HWND) -> Option<windows::Win32::Foundation::HWND> {
    use windows::{core::w, Win32::UI::WindowsAndMessaging::FindWindowExW};
    if let Ok(hijo) = FindWindowExW(Some(progman), None, w!("WorkerW"), None) { return Some(hijo); }
    let mut anterior = None;
    while let Ok(suelto) = FindWindowExW(None, anterior, w!("WorkerW"), None) {
        if FindWindowExW(Some(suelto), None, w!("SHELLDLL_DefView"), None).is_ok() {
            return FindWindowExW(None, Some(suelto), w!("WorkerW"), None).ok();
        }
        anterior = Some(suelto);
    }
    None
}

#[cfg(windows)]
fn pegar_al_escritorio(hwnd: isize) -> Result<(), String> {
    use windows::{core::w, Win32::{Foundation::*, UI::WindowsAndMessaging::*}};
    unsafe {
        // Al iniciar sesion el escritorio puede tardar: se reintenta hasta ~20 s antes de rendirse.
        let mut progman = Err(windows::core::Error::empty());
        for _ in 0..40 {
            progman = FindWindowW(w!("Progman"), None);
            if progman.is_ok() { break; }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
        let progman = progman.map_err(|e| e.to_string())?;
        let mut r = 0usize;
        let _ = SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(0x1), SMTO_NORMAL, 1000, Some(&mut r));
        let mut destino = progman;
        for _ in 0..20 { // el WorkerW aparece tras el mensaje, no siempre al instante
            if let Some(w) = workerw_del_fondo(progman) { destino = w; break; }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        let h = HWND(hwnd as *mut _);
        // SetParent devuelve HWND(0) si la ventana no tenía padre previo (éxito normal, LastError == 0).
        SetLastError(WIN32_ERROR(0));
        if let Err(e) = SetParent(h, Some(destino)) {
            if GetLastError().0 != 0 {
                return Err(e.to_string());
            }
        }
        let (ancho, alto) = (GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
        SetWindowPos(h, Some(HWND_BOTTOM), 0, 0, ancho, alto, SWP_NOACTIVATE | SWP_SHOWWINDOW)
            .map_err(|e| e.to_string())
    }
}

/// Cuelga la ventana del escritorio como el fondo y la coloca en `pos` (coordenadas de pantalla).
#[cfg(windows)]
fn bajo_iconos(hwnd: isize, pos: tauri::PhysicalPosition<i32>, tam: tauri::PhysicalSize<u32>) -> Result<(), String> {
    use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};
    pegar_al_escritorio(hwnd)?;
    let (x0, y0) = unsafe { (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN)) };
    unsafe { SetWindowPos(HWND(hwnd as *mut _), Some(HWND_TOP), pos.x - x0, pos.y - y0, tam.width as i32, tam.height as i32, SWP_NOACTIVATE | SWP_SHOWWINDOW) }
        .map_err(|e| e.to_string())
}

/// ¿Hay una ventana maximizada o a pantalla completa encima del escritorio? Entonces el fondo no se ve y se puede pausar.
// shortcut: solo con UN monitor (con varios, una ventana maximizada tapa solo uno); añadir comparacion por monitor si hace falta.
#[cfg(windows)]
fn escritorio_tapado() -> bool {
    use windows::Win32::{Foundation::RECT, UI::WindowsAndMessaging::*};
    unsafe {
        if GetSystemMetrics(SM_CMONITORS) != 1 {
            return false;
        }
        let h = GetForegroundWindow();
        if h.0.is_null() || IsIconic(h).as_bool() {
            return false;
        }
        let mut clase = [0u16; 64];
        let n = GetClassNameW(h, &mut clase).max(0) as usize;
        // El propio escritorio y la barra de tareas son "primer plano" cuando no hay ventanas: no tapan nada.
        if matches!(String::from_utf16_lossy(&clase[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
            return false;
        }
        let mut r = RECT::default();
        if GetWindowRect(h, &mut r).is_err() {
            return false;
        }
        IsZoomed(h).as_bool()
            || (r.right - r.left >= GetSystemMetrics(SM_CXSCREEN) && r.bottom - r.top >= GetSystemMetrics(SM_CYSCREEN))
    }
}

/// Todos los monitores tapados (lo pone `mandar_modo`): nadie ve el fondo, asi que ni el cursor ni los datos ni el audio lo despiertan.
static FONDO_TAPADO: AtomicBool = AtomicBool::new(false);

/// ¿Cubren entre todos los `rects` el area `m`, sin dejar ni una rendija? Todo en [izq, arriba, der, abajo].
/// Corta el area por los bordes de las ventanas: cada trozo tiene que caer entero dentro de alguna.
fn cubierto(m: [i32; 4], rects: &[[i32; 4]]) -> bool {
    let cortes = |a: usize| {
        let mut v: Vec<i32> = rects.iter().flat_map(|r| [r[a], r[a + 2]]).filter(|c| (m[a]..=m[a + 2]).contains(c)).chain([m[a], m[a + 2]]).collect();
        v.sort();
        v.dedup();
        v
    };
    let (xs, ys) = (cortes(0), cortes(1));
    xs.windows(2).all(|x| ys.windows(2).all(|y| rects.iter().any(|r| r[0] <= x[0] && r[2] >= x[1] && r[1] <= y[0] && r[3] >= y[1])))
}

/// Monitores tapados por una ventana maximizada o a pantalla completa, o por varias que juntas lo cubren (lado a lado), esten delante o no:
/// rectangulos [x, y, ancho, alto] en pixeles fisicos, ordenados.
#[cfg(windows)]
fn monitores_tapados() -> Vec<[i32; 4]> {
    use windows::core::BOOL;
    use windows::Win32::{Foundation::*, Graphics::{Dwm::*, Gdi::*}, UI::WindowsAndMessaging::*};
    unsafe extern "system" fn cb(h: HWND, l: LPARAM) -> BOOL {
        if !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() { return BOOL(1); }
        let mut clase = [0u16; 64];
        let n = GetClassNameW(h, &mut clase).max(0) as usize;
        if matches!(String::from_utf16_lossy(&clase[..n]).as_str(), "Progman" | "WorkerW") {
            // EnumWindows va de arriba abajo: lo que esta detras de los iconos del escritorio (Win+D lo sube) no tapa nada
            return BOOL(FindWindowExW(Some(h), None, windows::core::w!("SHELLDLL_DefView"), None).is_err() as i32);
        }
        // overlays (avisos, mascota, el de la grafica...), herramientas y capas que no se activan "cubren" sin tapar
        let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
        if ex & (WS_EX_TRANSPARENT.0 | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) != 0 { return BOOL(1); }
        let maximizada = IsZoomed(h).as_bool();
        // "con capas" y sin maximizar puede ser un overlay invisible; maximizada (Claude y otras Electron) si tapa
        if !maximizada && ex & WS_EX_LAYERED.0 != 0 { return BOOL(1); }
        // ventanas ocultas por Windows (apps suspendidas, otro escritorio virtual) siguen figurando como visibles
        let mut oculta: u32 = 0;
        let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut oculta as *mut u32 as _, 4);
        if oculta != 0 { return BOOL(1); }
        let mut r = RECT::default();
        let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetWindowRect(h, &mut r).is_err() || !GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi).as_bool() { return BOOL(1); }
        // sin los ~7 px invisibles que Windows suma a cada borde: taparian rendijas que si se ven
        let mut real = RECT::default();
        if DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut real as *mut RECT as _, std::mem::size_of::<RECT>() as u32).is_ok() { r = real; }
        let m = mi.rcMonitor;
        let (v, sueltas) = &mut *(l.0 as *mut Vistas);
        let p = [m.left, m.top, m.right - m.left, m.bottom - m.top];
        if maximizada || (r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom) {
            if !v.contains(&p) { v.push(p); }
        } else {
            let a = mi.rcWork; // sin la barra de tareas: las ventanas acopladas llegan hasta ella
            sueltas.push((p, [a.left, a.top, a.right, a.bottom], [r.left, r.top, r.right, r.bottom]));
        }
        BOOL(1)
    }
    // (monitores tapados, ventanas normales: su monitor, el area util de ese monitor y la ventana)
    type Vistas = (Vec<[i32; 4]>, Vec<([i32; 4], [i32; 4], [i32; 4])>);
    let mut vistas: Vistas = Default::default();
    unsafe { let _ = EnumWindows(Some(cb), LPARAM(&mut vistas as *mut _ as isize)); }
    let (mut v, sueltas) = vistas;
    let rects: Vec<_> = sueltas.iter().map(|s| s.2).collect();
    let mut monitores: Vec<_> = sueltas.iter().map(|s| (s.0, s.1)).collect();
    monitores.sort();
    monitores.dedup();
    for (p, area) in monitores {
        if !v.contains(&p) && cubierto(area, &rects) { v.push(p); }
    }
    v.sort();
    v
}

/// Cada 2 s, o en cuanto se tapa o destapa un monitor, manda al motor el modo y que monitores estan tapados: con varios monitores la pagina del fondo pone en `juego` (pausa el
/// dibujo, solo el reloj) el motor de cada uno que lo este; el modo entero pasa a `juego` solo si lo estan todos.
/// Se reenvia siempre: es barato (el motor ignora el modo repetido) y asi sobrevive a recargar el fondo.
/// La pausa y el ahorro del menu mandan sobre `auto`; `juego` es el modo del motor que solo deja el reloj. Devuelve los tapados que mando.
fn mandar_modo(app: &AppHandle) -> Vec<[i32; 4]> {
    let c = app.state::<Control>();
    #[cfg(windows)]
    let (tapados, monitores) = (monitores_tapados(), unsafe { windows::Win32::UI::WindowsAndMessaging::GetSystemMetrics(windows::Win32::UI::WindowsAndMessaging::SM_CMONITORS) });
    #[cfg(not(windows))]
    let (tapados, monitores) = (Vec::<[i32; 4]>::new(), 1);
    let tapado = !tapados.is_empty() && tapados.len() as i32 >= monitores;
    FONDO_TAPADO.store(tapado, Ordering::Relaxed);
    let juego_bib = !app.state::<JuegosActivos>().ids.lock().unwrap().is_empty();
    let modo = if c.pausa.load(Ordering::SeqCst) || tapado || juego_bib { "juego" } else if c.ahorro.load(Ordering::SeqCst) { "ahorro" } else { "auto" };
    let sf = c.solo_fondo.load(Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("wp") {
        let lista = serde_json::to_string(&tapados).unwrap_or_else(|_| "[]".into());
        let _ = w.eval(format!("window.__florTapadas&&window.__florTapadas({lista});window.__florSoloFondo&&window.__florSoloFondo({sf});window.livelyPropertyListener&&window.livelyPropertyListener('modo','{modo}')"));
    }
    tapados
}

fn alternar_solo_fondo(app: &AppHandle) {
    let on = !app.state::<Control>().solo_fondo.fetch_xor(true, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("wp") {
        let _ = w.eval(format!("window.__florSoloFondo&&window.__florSoloFondo({on})"));
    }
    #[cfg(windows)]
    {
        if let Some(b) = app.get_webview_window("barra") {
            if on { ocultar(&b); } else if !barra_apagada() { mostrar_sin_foco(&b); }
        }
        if let Some(m) = app.get_webview_window("mascota") {
            if on { ocultar(&m); } else { mostrar_sin_foco(&m); }
        }
        if let Some(wc) = app.get_webview_window("widgets_capa") {
            if on { ocultar(&wc); } else if !escritorio_tapado() { mostrar_sin_foco(&wc); al_fondo(&wc); }
        }
    }
    avisar(app, if on { "Modo solo fondo" } else { "Widgets visibles" }, if on { "Win+Alt+H para volver" } else { "" }, 1200);
}

#[cfg(windows)]
fn vigilar_escritorio(app: AppHandle) {
    std::thread::spawn(move || {
        let mut barra_vista = true;
        let mut wc_vista = true;
        let mut antes = Vec::new();
        let mut pasos = 0;
        let mut escritorio = escritorio_actual();
        let mut medidas = None;
        loop {
            // Al destapar, el fondo tiene que volver al instante: se mira 10 veces por segundo y solo se avisa si algo cambio.
            // El repaso entero sigue cada 2 s, para que el modo sobreviva a recargar el fondo.
            std::thread::sleep(std::time::Duration::from_millis(100));
            // «siempre encima»: solo se esconde con algo a pantalla completa. Va antes del atajo de abajo porque pasar de
            // maximizada a pantalla completa no cambia los monitores tapados.
            if app.state::<BarraTareasEstado>().0.lock().unwrap().barra_encima {
                if let Some(b) = app.get_webview_window("barra") {
                    if let Ok(h) = b.hwnd() {
                        let h = windows::Win32::Foundation::HWND(h.0 as *mut _);
                        let ver = !reserva::pantalla_completa(h) && !app.state::<Control>().solo_fondo.load(Ordering::SeqCst);
                        // se mira la ventana y no `barra_vista`: una barra recién rehecha (cambió la resolución) nace visible
                        if ver != unsafe { windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(h) }.as_bool() {
                            if ver { mostrar_sin_foco(&b) } else { ocultar(&b) }
                        }
                        barra_vista = ver;
                    }
                }
            }
            let ahora = monitores_tapados();
            pasos += 1;
            if ahora == antes && pasos < 20 { continue; }
            antes = mandar_modo(&app);
            pasos = 0;
            // otro monitor, resolución o zoom: la barra (y su franja) se hacen de nuevo a la medida
            let cfg = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
            if let Some(g) = geom_barra(&app, &cfg.barra_pos) {
                if medidas.replace((cfg.barra_pos.clone(), g)).is_some_and(|(pos, v)| pos == cfg.barra_pos && v != g)
                    && app.get_webview_window("barra").is_some() { recolocar_barra(&app, &cfg, true); }
            }
            // sin Progman es que el Explorador está caído: se espera al nuevo
            if let Some(nuevo) = escritorio_actual() {
                if escritorio.is_some_and(|v| v != nuevo) {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    relanzar(&app);
                }
                escritorio = Some(nuevo);
            }
            // sin «siempre encima» la barra vive sobre el escritorio: con una ventana maximizada no se ve, asi que se oculta (cero GPU).
            if let Some(b) = app.get_webview_window("barra") {
                let encima = app.state::<BarraTareasEstado>().0.lock().unwrap().barra_encima;
                if !encima {
                    let ver = !escritorio_tapado() && !app.state::<Control>().solo_fondo.load(Ordering::SeqCst);
                    if ver != barra_vista {
                        barra_vista = ver;
                        if ver { mostrar_sin_foco(&b) } else { ocultar(&b) }
                    }
                    if ver { al_fondo(&b); }
                }
            }
            if let Some(wc) = app.get_webview_window("widgets_capa") {
                let ver_wc = !escritorio_tapado() && !app.state::<Control>().solo_fondo.load(Ordering::SeqCst);
                if ver_wc != wc_vista {
                    wc_vista = ver_wc;
                    if ver_wc { mostrar_sin_foco(&wc); } else { ocultar(&wc); }
                }
                if ver_wc { al_fondo(&wc); }
            }
            leer_avisos(&app);
            // ya pasaron todos los avisos: fuera la ventana (cero GPU). Sin is_visible(): Tauri no se entera de ShowWindow directo.
            let hasta = &app.state::<Avisos>().hasta;
            let h = hasta.load(Ordering::SeqCst);
            if h != 0 && ahora_ms() > h && hasta.compare_exchange(h, 0, Ordering::SeqCst, Ordering::SeqCst).is_ok() {
                if let Some(a) = app.get_webview_window("aviso") { ocultar(&a); }
            }
        }
    });
}

// ---------- avisos: toasts de 7 s y OSD de 1 s (end-4), arriba al centro, bajo la barra ----------
// Otros programas (Miku, la mascota, scripts) avisan dejando un .txt en %LOCALAPPDATA%\FlorDeNoche\avisos
// (1a linea = titulo, el resto = texto), o con `flor_shell avisar "titulo" "texto"`. La pagina los recoge con
// `avisos_pendientes` y los pinta como texto: nada de lo que llega se evalua como codigo.
// historial: los ultimos 50 toasts (no los OSD), tambien los que No molestar callo. Se guarda en
// %LOCALAPPDATA%\FlorDeNoche\historial_avisos.json para que sobreviva a reiniciar (los avisos son de Miku y scripts, no privados).
fn historial_ruta() -> Option<PathBuf> {
    flor("historial_avisos.json")
}
fn historial_leer() -> Vec<(String, String, u64)> {
    historial_ruta().and_then(|r| std::fs::read(r).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}
fn historial_guardar(h: &[(String, String, u64)]) {
    if let (Some(r), Ok(b)) = (historial_ruta(), serde_json::to_vec(h)) {
        let tmp = r.with_extension("tmp");                    // escribir aparte y renombrar: un corte no deja el .json a medias
        if std::fs::write(&tmp, b).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
}
struct Avisos { cola: Mutex<Vec<(String, String, u64)>>, hasta: std::sync::atomic::AtomicU64, historial: Mutex<Vec<(String, String, u64)>> }
/// %LOCALAPPDATA%\FlorDeNoche\<n>: la carpeta de flor_shell (avisos, historial y marcas de ajustes).
fn flor(n: &str) -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok().map(|l| Path::new(&l).join("FlorDeNoche").join(n));
    // WHY: el instalador deja elegir carpeta; lo que no esta en %LOCALAPPDATA% se busca junto al .exe
    if local.as_ref().is_some_and(|p| p.exists()) { return local; }
    let junto = std::env::current_exe().ok().and_then(|e| Some(e.parent()?.join(n))).filter(|p| p.exists());
    junto.or(local)
}
/// Una "marca" es un archivo vacio que recuerda un ajuste tras reiniciar (sin_barra, sin_esquina, no_molestar).
fn marca(n: &str) -> bool { flor(n).is_some_and(|p| p.exists()) }
fn poner_marca(n: &str, si: bool) {
    if let Some(p) = flor(n) { let _ = if si { std::fs::write(p, b"") } else { std::fs::remove_file(p) }; }
}
fn ahora_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
fn avisos_dir() -> Option<PathBuf> {
    flor("avisos")
}
static AVISO_WIN_LOCK: Mutex<()> = Mutex::new(());

fn avisar(app: &AppHandle, titulo: &str, texto: &str, dur_ms: u64) {
    let av = app.state::<Avisos>();
    let (titulo, texto): (String, String) = (titulo.chars().take(80).collect(), texto.chars().take(300).collect());
    if dur_ms > 1500 {                                       // toast (no OSD): al historial; se calla con No molestar o pantalla completa
        let mut h = av.historial.lock().unwrap();
        h.push((titulo.clone(), texto.clone(), ahora_ms()));
        if h.len() > 50 { h.remove(0); }
        historial_guardar(&h);
        drop(h);
        if app.state::<Control>().dnd.load(Ordering::SeqCst) || pantalla_ocupada() { return; }
    }
    av.cola.lock().unwrap().push((titulo, texto, dur_ms));
    av.hasta.fetch_max(ahora_ms() + dur_ms + 600, Ordering::SeqCst);
    // Siempre fuera del hilo UI principal: WebviewWindowBuilder::build() en un comando sincrono o evento de bandeja bloquea WebView2 en Windows.
    let app_w = app.clone();
    std::thread::spawn(move || {
        let _g = AVISO_WIN_LOCK.lock().unwrap();
        let w = match app_w.get_webview_window("aviso") {
            Some(w) => w,
            None => {
                let Some(m) = app_w.primary_monitor().ok().flatten() else { return };
                let esc = m.scale_factor();
                let (tam, pos) = (m.size().to_logical::<f64>(esc), m.position().to_logical::<f64>(esc));
                let Ok(w) = WebviewWindowBuilder::new(&app_w, "aviso", WebviewUrl::App("aviso.html".into()))
                    .title("Wallposelenia · avisos")
                    .inner_size(440.0, 330.0)
                    .position(pos.x + (tam.width - 440.0) / 2.0, pos.y + 46.0)
                    .decorations(false).transparent(true).shadow(false).resizable(false)
                    .always_on_top(true).skip_taskbar(true).focused(false).visible(false)
                    .build() else { return };
                let _ = w.set_ignore_cursor_events(true);       // no tapa clics: los avisos solo se miran
                #[cfg(windows)]
                sin_foco(&w);
                w
            }
        };
        mostrar_sin_foco(&w);
        let _ = w.eval("window.revisar&&revisar()");           // si la pagina aun carga, ella misma llama a revisar() al terminar
    });
}
/// Recoge hasta 3 avisos por vuelta de la carpeta (los borra al leerlos).
fn leer_avisos(app: &AppHandle) {
    let Some(d) = avisos_dir() else { return };
    let Ok(rd) = std::fs::read_dir(&d) else { return };
    let mut fs: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "txt")).collect();
    fs.sort();
    for p in fs.into_iter().take(3) {
        let txt = std::fs::read(&p).ok().filter(|b| b.len() <= 4096).map(|b| String::from_utf8_lossy(&b).into_owned());
        let _ = std::fs::remove_file(&p);
        if let Some(t) = txt {
            let (titulo, texto) = t.split_once('\n').unwrap_or((&t, ""));
            avisar(app, titulo.trim(), texto.trim(), 7000);
        }
    }
}
#[tauri::command]
fn avisos_pendientes(app: AppHandle) -> Vec<(String, String, u64)> {
    std::mem::take(&mut *app.state::<Avisos>().cola.lock().unwrap())
}
/// `flor_shell avisar <titulo> [texto]`: deja el aviso en la carpeta; la instancia que corre lo muestra en <= 2 s.
fn avisar_cli(args: &[String]) -> Result<(), String> {
    let titulo = args.get(2).ok_or("uso: flor_shell avisar <titulo> [texto]")?;
    let d = avisos_dir().ok_or("sin %LOCALAPPDATA%")?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let texto = args.get(3).map(String::as_str).unwrap_or("");
    std::fs::write(d.join(format!("{}-{}.txt", ahora_ms(), std::process::id())), format!("{titulo}\n{texto}")).map_err(|e| e.to_string())
}

/// Menu de energia (patron wlogout). Apagar, reiniciar y salir piden confirmacion en la pagina (segundo clic).
#[tauri::command]
async fn energia(window: tauri::WebviewWindow, app: AppHandle, accion: String) -> Result<(), String> {
    if window.label() == "barra" { if !matches!(accion.as_str(), "bloquear" | "suspender") { return Err("desde la barra solo bloquear o suspender".into()); } }
    else { solo_desde(&window, &["menu", "studio"])?; }
    let (prog, args): (&str, Vec<&str>) = match accion.as_str() {
        "bloquear" => ("rundll32.exe", vec!["user32.dll,LockWorkStation"]),
        "suspender" => ("powershell.exe", vec!["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]),
        "hibernar" => ("shutdown.exe", vec!["/h"]),
        "salir" => ("shutdown.exe", vec!["/l"]),
        "reiniciar" => ("shutdown.exe", vec!["/r", "/t", "0"]),
        "apagar" => ("shutdown.exe", vec!["/s", "/t", "0"]),
        _ => return Err("accion de energia desconocida".into()),
    };
    if let Some(w) = app.get_webview_window("menu") {
        let _ = w.hide();
    }
    let mut c = Command::new(prog);
    c.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Barra superior con islas (ui/barra.html), como la barra flotante de end-4 (40 px, radio 17, margen 8).
/// No es "siempre encima": queda justo sobre el escritorio, debajo de las ventanas, y no roba el foco al hacerle clic.
fn barra_apagada() -> bool { marca("sin_barra") }
const BARRA_ALTO: f64 = 560.0;
/// Deja la ventana de la barra en esas piezas [x, y, ancho, alto] (px logicos): fuera de ellas ni se ve ni recibe clics.
fn recortar_barra(w: &tauri::WebviewWindow, zonas: &[[i32; 4]], esc: f64) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::{Foundation::HWND, Graphics::Gdi::*};
        let h = HWND(w.hwnd().map_err(|e| e.to_string())?.0 as *mut _);
        let px = |v: i32| (v as f64 * esc).round() as i32;
        let total = CreateRectRgn(0, 0, 0, 0);
        for z in zonas {
            let r = CreateRectRgn(px(z[0]), px(z[1]), px(z[0].saturating_add(z[2])), px(z[1].saturating_add(z[3])));
            CombineRgn(Some(total), Some(total), Some(r), RGN_OR);
            let _ = DeleteObject(r.into());
        }
        // si sale bien, la region pasa a ser de Windows; si no, hay que soltarla
        if SetWindowRgn(h, Some(total), true) == 0 { let _ = DeleteObject(total.into()); return Err("no pude recortar la barra".into()); }
    }
    Ok(())
}
#[tauri::command]
fn barra_zonas(window: tauri::WebviewWindow, zonas: Vec<[i32; 4]>) -> Result<(), String> {
    solo_desde(&window, &["barra"])?;
    if zonas.is_empty() || zonas.len() > 8 { return Err("zonas no validas".into()); }
    recortar_barra(&window, &zonas, window.scale_factor().map_err(|e| e.to_string())?)
}

fn geom_barra(app: &AppHandle, pos_borde: &str) -> Option<(f64, f64, f64, f64, f64)> {
    let m = app.primary_monitor().ok().flatten()?;
    let esc = m.scale_factor();
    let (tam, pos) = (m.size().to_logical::<f64>(esc), m.position().to_logical::<f64>(esc));
    let (x, y, bw, bh) = match pos_borde {
        // mas alta que la barra: dentro se despliega la musica. `barra_zonas` recorta lo que no se usa, y ahi los clics pasan.
        "abajo" => (pos.x + 8.0, pos.y + tam.height - 8.0 - BARRA_ALTO, tam.width - 16.0, BARRA_ALTO),
        "izquierda" => (pos.x + 6.0, pos.y + 8.0, 56.0, tam.height - 16.0),
        "derecha" => (pos.x + tam.width - 62.0, pos.y + 8.0, 56.0, tam.height - 16.0),
        _ => (pos.x + 8.0, pos.y + 4.0, tam.width - 16.0, BARRA_ALTO),
    };
    Some((x, y, bw, bh, esc))
}

fn recolocar_barra(app: &AppHandle, cfg: &BarraTareasCfg, recrear: bool) {
    if recrear {
        let _ = en_hilo_ventanas(app, |app| {
            if let Some(w) = app.get_webview_window("barra") { cerrar_y_esperar(app, w); }
            poner_barra_ya(app);
        }).join();
        return;
    }
    if let Some(w) = app.get_webview_window("barra") {
        let _ = w.eval(format!(
            "window.configBarra&&configBarra({:?},{},{:?})",
            cfg.barra_pos, cfg.barra_opacidad, cfg.barra_efecto
        ));
    }
}

/// Un solo hilo a la vez crea o alterna ventanas: una ventana a medio crear aun no sale en `get_webview_window`, y sin candado
/// dos ordenes seguidas abrian cada una la suya (25-11: tres Studios apilados). Siempre en un hilo aparte: crearla en el hilo
/// de la interfaz cuelga WebView2, y ese hilo nunca debe esperar este candado. Quien necesite la ventana ya hecha hace `join()`
/// (solo desde comandos `async`).
static VENTANAS_LOCK: Mutex<()> = Mutex::new(());
fn en_hilo_ventanas(app: &AppHandle, f: impl FnOnce(&AppHandle) + Send + 'static) -> std::thread::JoinHandle<()> {
    let app = app.clone();
    std::thread::spawn(move || {
        let _g = VENTANAS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        f(&app);
    })
}

/// `close()` solo encola el cierre: dentro del candado se espera (hasta 2 s) a que la ventana desaparezca, para que la siguiente
/// orden no la vea todavia puesta. Solo desde `en_hilo_ventanas` (el hilo de la interfaz queda libre para cerrarla).
fn cerrar_y_esperar(app: &AppHandle, w: tauri::WebviewWindow) {
    let nombre = w.label().to_string();
    let _ = w.close();
    for _ in 0..100 {
        if app.get_webview_window(&nombre).is_none() { return; }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
}

fn poner_barra(app: &AppHandle) -> std::thread::JoinHandle<()> {
    en_hilo_ventanas(app, poner_barra_ya)
}
fn poner_barra_ya(app: &AppHandle) {
    if app.get_webview_window("barra").is_some() {
        let cfg = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
        recolocar_barra(app, &cfg, false);
        return;
    }
    let cfg = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
    let Some((x, y, bw, bh, esc)) = geom_barra(app, &cfg.barra_pos) else { return };
    let creada = WebviewWindowBuilder::new(app, "barra", WebviewUrl::App("barra.html".into()))
        .title("Wallposelenia · barra")
        .inner_size(bw, bh)
        .position(x, y)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(cfg.barra_encima)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .build();
    match creada {
        Ok(w) => {
            let _ = w.set_size(tauri::PhysicalSize::new((bw * esc).round() as u32, (bh * esc).round() as u32));
            let _ = w.set_position(tauri::PhysicalPosition::new((x * esc).round() as i32, (y * esc).round() as i32));
            #[cfg(windows)]
            sin_titulo_fantasma(&w);
            // hasta que la pagina diga sus piezas, solo la franja: nunca un rectangulo invisible que se coma los clics
            let _ = match cfg.barra_pos.as_str() {
                "izquierda" | "derecha" => Ok(()),
                "abajo" => recortar_barra(&w, &[[0, BARRA_ALTO as i32 - 48, bw as i32, 48]], esc),
                _ => recortar_barra(&w, &[[0, 0, bw as i32, 48]], esc),
            };
            if !cfg.barra_encima { al_fondo(&w); }
            #[cfg(windows)]
            if cfg.barra_encima { reservar_sitio(&w, cfg.barra_pos.clone(), esc, (x, y)); }
        }
        Err(e) => eprintln!("no pude poner la barra: {e}"),
    }
}
/// La barra «siempre encima» aparta su franja (ver reserva.rs). `en`: su sitio, en px lógicos.
#[cfg(windows)]
fn reservar_sitio(w: &tauri::WebviewWindow, borde: String, esc: f64, en: (f64, f64)) {
    let v = w.clone();
    let _ = w.run_on_main_thread(move || {
        let Ok(h) = v.hwnd() else { return };
        let g = (reserva::grosor(&borde) * esc).round() as i32;
        let en = ((en.0 * esc).round() as i32, (en.1 * esc).round() as i32);
        if !reserva::reservar(windows::Win32::Foundation::HWND(h.0 as *mut _), &borde, g, en) { eprintln!("la barra no pudo reservar su sitio"); }
    });
}
fn alternar_barra(app: &AppHandle) -> std::thread::JoinHandle<()> {
    en_hilo_ventanas(app, |app| {
        let nueva = match app.get_webview_window("barra") {
            Some(w) => { poner_marca("sin_barra", true); cerrar_y_esperar(app, w); false }
            None => { poner_marca("sin_barra", false); poner_barra_ya(app); true }
        };
        let tema = activo(app.clone());
        let mut cur = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
        cur.barra_activa = nueva;
        *app.state::<BarraTareasEstado>().0.lock().unwrap() = cur.clone();
        SHELL_GEN.fetch_add(1, Ordering::Release);
        barra_tareas_guardar_disco(&cur);
        if let Some(st) = app.try_state::<TemasShellEstado>() {
            let mut alm = st.0.lock().unwrap();
            alm.guardar(tema.as_deref(), cur);
            temas_shell_guardar_disco(&alm);
        }
        emitir_shell_cfg(app, None);
    })
}
/// Sin foco ni boton en Alt+Tab (la barra y los avisos).
#[cfg(windows)]
fn sin_foco(w: &tauri::WebviewWindow) {
    use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};
    let Ok(h) = w.hwnd() else { return };
    let h = HWND(h.0 as *mut _);
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        let quiero = ex | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize;
        if ex != quiero {
            SetWindowLongPtrW(h, GWL_EXSTYLE, quiero);
        }
    }
}
/// Con la ventana recortada Windows pinta el "activar/desactivar" como en XP: una barra de titulo blanca que asoma en los margenes de cada pieza.
/// `lParam = -1` es la forma documentada de atender WM_NCACTIVATE sin repintar el marco. (27-12-2026, [Claude])
#[cfg(windows)]
fn sin_titulo_fantasma(w: &tauri::WebviewWindow) {
    use windows::Win32::{Foundation::{HWND, LPARAM, LRESULT, WPARAM}, UI::{Shell::{DefSubclassProc, SetWindowSubclass}, WindowsAndMessaging::WM_NCACTIVATE}};
    unsafe extern "system" fn proc(h: HWND, m: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
        unsafe { DefSubclassProc(h, m, w, if m == WM_NCACTIVATE { LPARAM(-1) } else { l }) }
    }
    let v = w.clone();
    let _ = w.run_on_main_thread(move || {
        if let Ok(h) = v.hwnd() { let _ = unsafe { SetWindowSubclass(HWND(h.0 as *mut _), Some(proc), 1, 0) }; }
    });
}
/// Mostrar sin activar: el show() de Tauri usa SW_SHOW, que activa la ventana y le quita el foco a la app en uso.
fn mostrar_sin_foco(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};
        if let Ok(h) = w.hwnd() {
            unsafe { let _ = ShowWindow(HWND(h.0 as *mut _), SW_SHOWNOACTIVATE); }
            return;
        }
    }
    let _ = w.show();
}
/// Ocultar con Win32, pareja de mostrar_sin_foco (el hide() de Tauri lleva su propia cuenta de visibilidad y no la ve).
fn ocultar(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};
        if let Ok(h) = w.hwnd() {
            unsafe { let _ = ShowWindow(HWND(h.0 as *mut _), SW_HIDE); }
            return;
        }
    }
    let _ = w.hide();
}
/// Sin foco, y en el z-order justo encima del escritorio (Progman): debajo de cualquier ventana.
#[cfg(windows)]
fn al_fondo(w: &tauri::WebviewWindow) {
    use windows::{core::w, Win32::{Foundation::HWND, UI::WindowsAndMessaging::*}};
    sin_foco(w);
    let Ok(h) = w.hwnd() else { return };
    let h = HWND(h.0 as *mut _);
    unsafe {
        // Win+D / Win+M la minimizan como a cualquier ventana (queda en -32000): se restaura sin robar el foco.
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_SHOWNOACTIVATE);
        }
        // Ya colgada del escritorio (capa de widgets): solo quedar por encima del fondo, dentro de su padre.
        if GetAncestor(h, GA_PARENT) != GetDesktopWindow() {
            let _ = SetWindowPos(h, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            return;
        }
        // HWND_BOTTOM la meteria DEBAJO de Progman (invisible): se pone detras de la ventana que esta justo encima de Progman.
        let Ok(progman) = FindWindowW(w!("Progman"), None) else { return };
        let Ok(encima) = GetWindow(progman, GW_HWNDPREV) else { return };
        if encima != h {                                      // si ya es ella, ya esta en su sitio
            let _ = SetWindowPos(h, Some(encima), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }
}
#[cfg(not(windows))]
fn al_fondo(_w: &tauri::WebviewWindow) {}

/// Datos de sistema que escribe la tarea FlorDeNoche-Sistema en el fondo activo (datos/sistema.json), para la barra.
/// Métricas del equipo 100 % nativas en Win32 (CPU %, RAM %, batería %, cargando) sin scripts PowerShell ni localhost.
#[cfg(windows)]
fn leer_metricas_nativas() -> (f64, f64, Option<u8>, bool) {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::{Power::*, SystemInformation::*, Threading::*};
    static PREV_CPU: Mutex<Option<(u64, u64, std::time::Instant, f64)>> = Mutex::new(None);
    let ft_u64 = |f: FILETIME| ((f.dwHighDateTime as u64) << 32) | (f.dwLowDateTime as u64);

    let mut ram = 0.0f64;
    let mut mem = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    unsafe {
        if GlobalMemoryStatusEx(&mut mem).is_ok() {
            ram = mem.dwMemoryLoad as f64;
        }
    }

    let mut cpu = 0.0f64;
    let (mut idle, mut kern, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    unsafe {
        if GetSystemTimes(Some(&mut idle), Some(&mut kern), Some(&mut user)).is_ok() {
            let i = ft_u64(idle);
            let tot = ft_u64(kern).saturating_add(ft_u64(user));
            let mut prev = PREV_CPU.lock().unwrap();
            // la piden la barra, los widgets y el menu: dos seguidas medirian unos milisegundos (saldria 0 o 100)
            if let Some((_, _, t, v)) = *prev { if t.elapsed().as_millis() < 400 { cpu = v; } }
            if let Some((pi, pt, _, _)) = prev.filter(|p| p.2.elapsed().as_millis() >= 400) {
                let di = i.saturating_sub(pi);
                let dt = tot.saturating_sub(pt);
                if dt > 0 {
                    cpu = ((dt.saturating_sub(di)) as f64 / dt as f64 * 100.0).clamp(0.0, 100.0);
                }
            }
            if prev.is_none_or(|p| p.2.elapsed().as_millis() >= 400) { *prev = Some((i, tot, std::time::Instant::now(), cpu)); }
        }
    }

    let mut bat = None;
    let mut cargando = false;
    let mut pwr = SYSTEM_POWER_STATUS::default();
    unsafe {
        if GetSystemPowerStatus(&mut pwr).is_ok() {
            if pwr.BatteryLifePercent <= 100 {
                bat = Some(pwr.BatteryLifePercent);
            }
            cargando = pwr.ACLineStatus == 1;
        }
    }
    (cpu, ram, bat, cargando)
}

#[cfg(not(windows))]
fn leer_metricas_nativas() -> (f64, f64, Option<u8>, bool) { (0.0, 0.0, None, false) }

/// El gestor de medios se pide una sola vez: cada pedido nuevo quedaba registrado en el servicio de Windows y, al
/// acumularse, los dos procesos llegaban a miles de hilos (30-12-2026). El candado se sostiene tambien al pedirlo,
/// para que dos hilos no registren dos, y salga bien o mal no se pide otro antes de 30 s.
#[cfg(windows)]
static GESTOR_MEDIOS: Mutex<(Option<std::time::Instant>, Option<windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager>)> = Mutex::new((None, None));

#[cfg(windows)]
fn gestor_medios() -> windows::core::Result<windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager> {
    let mut g = GESTOR_MEDIOS.lock().unwrap_or_else(|e| e.into_inner());
    let reciente = g.0.is_some_and(|t| t.elapsed().as_secs() < 30);
    if let Some(m) = g.1.as_ref() {
        // si el servicio se reinicio, se pide otro
        if reciente || m.GetSessions().is_ok() { return Ok(m.clone()); }
    }
    if reciente { return Err(windows::Win32::Foundation::E_FAIL.into()); }
    g.0 = Some(std::time::Instant::now());
    // el gestor guardado se usa desde hilos de paso: el MTA no puede cerrarse mientras viva el programa
    static MTA: std::sync::Once = std::sync::Once::new();
    MTA.call_once(|| { let _ = unsafe { windows::Win32::System::Com::CoIncrementMTAUsage() }; });
    let m = windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.get()?;
    g.1 = Some(m.clone());
    Ok(m)
}

/// Elige la mejor sesion multimedia de Windows: primero cualquier sesion que este sonando (Playing),
/// y si no, la sesion actual o la primera que tenga titulo.
#[cfg(windows)]
fn sesion_medios_activa() -> windows::core::Result<Option<windows::Media::Control::GlobalSystemMediaTransportControlsSession>> {
    use windows::Media::Control::*;
    let m = gestor_medios()?;
    if let Ok(lista) = m.GetSessions() {
        let n = lista.Size().unwrap_or(0);
        for i in 0..n {
            if let Ok(s) = lista.GetAt(i) {
                let playing = s.GetPlaybackInfo().ok()
                    .and_then(|info| info.PlaybackStatus().ok())
                    .map_or(false, |st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
                if playing {
                    return Ok(Some(s));
                }
            }
        }
    }
    if let Ok(s) = m.GetCurrentSession() {
        return Ok(Some(s));
    }
    if let Ok(lista) = m.GetSessions() {
        if lista.Size().unwrap_or(0) > 0 {
            return Ok(lista.GetAt(0).ok());
        }
    }
    Ok(None)
}

/// Lee la pista actual de Windows (GSMTC: titulo, artista, sonando, posicion y duracion).
/// Requiere COM inicializado en el hilo llamador.
#[cfg(windows)]
fn leer_medios_nativos() -> Option<serde_json::Value> {
    use windows::Media::Control::*;
    let s = sesion_medios_activa().ok()??;
    let p = s.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let titulo = p.Title().ok().map(|x| x.to_string()).unwrap_or_default();
    let artista = p.Artist().ok().map(|x| x.to_string()).unwrap_or_default();
    if titulo.is_empty() && artista.is_empty() { return None; }
    let sonando = s.GetPlaybackInfo().ok()
        .and_then(|i| i.PlaybackStatus().ok())
        .map_or(false, |st| st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
    let (pos, dur) = s.GetTimelineProperties().ok().map(|tl| {
        let p = tl.Position().ok().map(|d| d.Duration as f64 / 10_000_000.0).unwrap_or(0.0);
        let e = tl.EndTime().ok().map(|d| d.Duration as f64 / 10_000_000.0).unwrap_or(0.0);
        (p.max(0.0), e.max(0.0))
    }).unwrap_or((0.0, 0.0));
    let app_id = s.SourceAppUserModelId().ok().map(|x| x.to_string()).unwrap_or_default();
    Some(serde_json::json!({ "titulo": titulo, "artista": artista, "sonando": sonando, "pos": pos, "dur": dur, "app": app_id }))
}
#[cfg(not(windows))]
fn leer_medios_nativos() -> Option<serde_json::Value> { None }

#[cfg(windows)]
fn leer_disco_c_pct() -> Option<u8> {
    use std::time::{Duration, Instant};
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            lpDirectoryName: *const u16,
            lpFreeBytesAvailableToCaller: *mut u64,
            lpTotalNumberOfBytes: *mut u64,
            lpTotalNumberOfFreeBytes: *mut u64,
        ) -> i32;
    }
    static CACHE: Mutex<Option<(Instant, Option<u8>)>> = Mutex::new(None);
    if let Ok(g) = CACHE.lock() {
        if let Some((t, v)) = *g {
            if t.elapsed() < Duration::from_secs(30) {
                return v;
            }
        }
    }
    let ruta: Vec<u16> = "C:\\\0".encode_utf16().collect();
    let (mut libre_usr, mut total, mut libre) = (0u64, 0u64, 0u64);
    let ok = unsafe { GetDiskFreeSpaceExW(ruta.as_ptr(), &mut libre_usr, &mut total, &mut libre) };
    let val = if ok != 0 && total > 0 {
        let usado = total.saturating_sub(libre);
        Some(((usado as f64 / total as f64) * 100.0).round().clamp(0.0, 100.0) as u8)
    } else {
        None
    };
    if let Ok(mut g) = CACHE.lock() {
        *g = Some((Instant::now(), val));
    }
    val
}

/// Empuja cada 1,5 s las metricas reales del PC y los medios de Windows hacia la ventana `wp` (`window.__florEstado`):
/// asi los widgets de sistema, bateria y musica funcionan 100 % en local dentro de flor_shell.
#[cfg(windows)]
fn enviar_estado_wp(app: AppHandle) {
    std::thread::spawn(move || {
        unsafe { let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); }
        let _ = leer_metricas_nativas(); // primera muestra base para el delta de CPU
        loop {
            std::thread::sleep(std::time::Duration::from_millis(1500));
            if app.state::<Control>().pausa.load(Ordering::Relaxed) || FONDO_TAPADO.load(Ordering::Relaxed) { continue; }
            let Some(wp) = app.get_webview_window("wp") else { continue };
            let (cpu, ram, bat, cargando) = leer_metricas_nativas();
            let disco = leer_disco_c_pct();
            let medios = leer_medios_nativos();
            let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
            let payload = serde_json::json!({
                "t": t, "cpu": cpu.round(), "ram": ram.round(), "disco": disco, "bat": bat, "cargando": cargando, "medios": medios
            });
            let _ = wp.eval(&format!("window.__florEstado={payload};"));
        }
    });
}

/// La barra y la capa de widgets Rust piden el sonido por separado para no pisarse.
static BARRA_AUDIO: AtomicBool = AtomicBool::new(false);
static WIDGETS_AUDIO: AtomicBool = AtomicBool::new(false);
#[tauri::command]
fn barra_audio(window: tauri::WebviewWindow, si: bool) -> Result<(), String> {
    solo_desde(&window, &["barra", "widgets_capa"])?;
    if window.label() == "widgets_capa" {
        WIDGETS_AUDIO.store(si, Ordering::Relaxed);
    } else {
        BARRA_AUDIO.store(si, Ordering::Relaxed);
    }
    Ok(())
}

/// Captura el audio real de salida de Windows via WASAPI Loopback y envia 32 bandas de frecuencia
/// a `wp` (`window.__florAudio([...])`) a ~25 Hz cuando suena algo. Se reconecta solo si cambia el dispositivo.
#[cfg(windows)]
fn capturar_audio_wp(app: AppHandle) {
    use windows::Win32::{Media::Audio::*, System::Com::*};
    const N: usize = 256;
    const BANDAS: usize = 32;
    std::thread::spawn(move || {
        unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
        // Ventana Hann precalculada
        let hann: [f32; N] = std::array::from_fn(|i| 0.5 * (1.0 - (2.0 * std::f32::consts::PI * i as f32 / (N - 1) as f32).cos()));
        // Frecuencias objetivo logaritmicas de 55 Hz a 12 kHz
        let freqs: [f32; BANDAS] = std::array::from_fn(|b| 55.0 * (12000.0f32 / 55.0).powf(b as f32 / (BANDAS - 1) as f32));

        loop {
            let pide_audio = BARRA_AUDIO.load(Ordering::Relaxed) || WIDGETS_AUDIO.load(Ordering::Relaxed);
            if !pide_audio && (app.state::<Control>().pausa.load(Ordering::Relaxed) || app.get_webview_window("wp").is_none()) {
                std::thread::sleep(std::time::Duration::from_millis(500));
                continue;
            }
            let res: windows::core::Result<()> = (|| unsafe {
                let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
                let dev = en.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
                let client: IAudioClient = dev.Activate(CLSCTX_ALL, None)?;
                let fmt_ptr = client.GetMixFormat()?;
                let fmt = *fmt_ptr;
                let sr = (fmt.nSamplesPerSec as f32).max(8000.0);
                let canales = (fmt.nChannels as usize).max(1);
                let bits = fmt.wBitsPerSample;
                let es_float = fmt.wFormatTag == 3 || (fmt.wFormatTag == 0xFFFE && bits == 32);
                client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 400_000, 0, fmt_ptr, None)?;
                CoTaskMemFree(Some(fmt_ptr as *const _));
                let cap: IAudioCaptureClient = client.GetService()?;
                client.Start()?;

                // Precalcular tabla cos/sin para las 32 bandas sobre la tasa de muestreo real
                let mut cos_t = vec![0.0f32; BANDAS * N];
                let mut sin_t = vec![0.0f32; BANDAS * N];
                for (b, &f) in freqs.iter().enumerate() {
                    let w = 2.0 * std::f32::consts::PI * (f / sr).min(0.48);
                    for i in 0..N {
                        let a = w * i as f32;
                        cos_t[b * N + i] = a.cos() * hann[i];
                        sin_t[b * N + i] = a.sin() * hann[i];
                    }
                }

                let mut anillo = [0.0f32; N];
                let mut pos = 0usize;
                let mut silencios = 0u32;
                let mut agc = 0.08f32;
                let (mut vuelta, mut ocupada) = (0u32, false);

                loop {
                    std::thread::sleep(std::time::Duration::from_millis(38));
                    // cada destino con su condicion: el fondo, si se ve y no esta en pausa; la barra, si lo pide y no hay un juego a pantalla completa
                    if vuelta % 40 == 0 { ocupada = pantalla_ocupada(); }
                    vuelta = vuelta.wrapping_add(1);
                    let barra = if BARRA_AUDIO.load(Ordering::Relaxed) && !ocupada { app.get_webview_window("barra") } else { None };
                    let wcapa = if WIDGETS_AUDIO.load(Ordering::Relaxed) && !ocupada && !FONDO_TAPADO.load(Ordering::Relaxed) {
                        app.get_webview_window("widgets_capa")
                    } else { None };
                    let pausa = app.state::<Control>().pausa.load(Ordering::Relaxed);
                    let wp = app.get_webview_window("wp");
                    if wp.is_none() && !BARRA_AUDIO.load(Ordering::Relaxed) && !WIDGETS_AUDIO.load(Ordering::Relaxed) { break; }   // con un juego delante se espera aqui, sin reabrir el dispositivo
                    let wp = wp.filter(|_| !pausa && !FONDO_TAPADO.load(Ordering::Relaxed));
                    if barra.is_none() && wp.is_none() && wcapa.is_none() {
                        if pausa { std::thread::sleep(std::time::Duration::from_millis(250)); }
                        continue;
                    }

                    let mut leidos = 0usize;
                    let mut energia = 0.0f32;
                    loop {
                        let pkt = cap.GetNextPacketSize()?;
                        if pkt == 0 { break; }
                        let mut data_ptr = std::ptr::null_mut();
                        let mut frames = 0u32;
                        let mut flags = 0u32;
                        cap.GetBuffer(&mut data_ptr, &mut frames, &mut flags, None, None)?;
                        let f_n = frames as usize;
                        let mudo = (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0;
                        if mudo || data_ptr.is_null() {
                            for _ in 0..f_n {
                                anillo[pos] = 0.0;
                                pos = (pos + 1) % N;
                            }
                        } else if es_float {
                            let slice = std::slice::from_raw_parts(data_ptr as *const f32, f_n * canales);
                            for fr in 0..f_n {
                                let mut s = 0.0f32;
                                for ch in 0..canales { s += slice[fr * canales + ch]; }
                                s /= canales as f32;
                                energia += s * s;
                                anillo[pos] = s;
                                pos = (pos + 1) % N;
                            }
                        } else if bits == 16 {
                            let slice = std::slice::from_raw_parts(data_ptr as *const i16, f_n * canales);
                            for fr in 0..f_n {
                                let mut s = 0.0f32;
                                for ch in 0..canales { s += slice[fr * canales + ch] as f32 / 32768.0; }
                                s /= canales as f32;
                                energia += s * s;
                                anillo[pos] = s;
                                pos = (pos + 1) % N;
                            }
                        }
                        cap.ReleaseBuffer(frames)?;
                        leidos += f_n;
                    }

                    let rms = if leidos > 0 { (energia / leidos as f32).sqrt() } else { 0.0 };
                    if rms < 0.0008 {
                        silencios += 1;
                        if silencios > 18 {
                            continue; // en silencio total no gasta evals
                        }
                    } else {
                        silencios = 0;
                    }

                    // Ordenar anillo cronologicamente y calcular magnitud de cada una de las 32 bandas
                    let mut ord = [0.0f32; N];
                    for i in 0..N { ord[i] = anillo[(pos + i) % N]; }
                    let mut bins = [0.0f32; BANDAS];
                    let mut pico = 0.0f32;
                    for b in 0..BANDAS {
                        let (mut re, mut im) = (0.0f32, 0.0f32);
                        let base = b * N;
                        for i in 0..N {
                            let x = ord[i];
                            re += x * cos_t[base + i];
                            im += x * sin_t[base + i];
                        }
                        // Realce suave de medios/agudos para espectro equilibrado
                        let mag = (re * re + im * im).sqrt() / (N as f32 * 0.25) * (1.0 + (b as f32 / BANDAS as f32) * 1.4);
                        bins[b] = mag;
                        if mag > pico { pico = mag; }
                    }
                    agc = (agc * 0.96).max(pico).clamp(0.035, 1.5);
                    let mut js = String::with_capacity(260);
                    js.push_str("window.__florAudio&&window.__florAudio([");
                    for (i, v) in bins.iter().enumerate() {
                        if i > 0 { js.push(','); }
                        let norm = (v / agc).clamp(0.0, 1.0);
                        js.push_str(&format!("{:.3}", norm));
                    }
                    js.push_str("]);");
                    for w in [wp, barra, wcapa].into_iter().flatten() { let _ = w.eval(&js); }
                }
                let _ = client.Stop();
                Ok(())
            })();
            if res.is_err() {
                std::thread::sleep(std::time::Duration::from_secs(2));
            }
        }
    });
}

#[tauri::command]
fn sistema_actual(app: AppHandle) -> Option<String> {
    let (cpu, ram, bat, cargando) = leer_metricas_nativas();
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let _ = app;
    Some(serde_json::json!({ "t": t, "cpu": cpu.round(), "ram": ram.round(), "bat": bat, "cargando": cargando }).to_string())
}

// async: un comando sincrono que crea la ventana del menu cuelga el hilo principal (visto el 16-11 al pulsar la flor de la barra)
#[tauri::command]
async fn abrir_menu(app: AppHandle) {
    alternar_menu(&app);
}

/// Atajo global Win+Alt+Espacio: abre o cierra el menu. RegisterHotKey necesita su propio bucle de mensajes.
#[cfg(windows)]
fn atajo_menu(app: AppHandle) {
    use windows::Win32::UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*};
    std::thread::spawn(move || unsafe {
        if RegisterHotKey(None, 1, MOD_WIN | MOD_ALT | MOD_NOREPEAT, 0x20 /* VK_SPACE */).is_err() {
            eprintln!("el atajo Win+Alt+Espacio ya lo usa otro programa: el menu queda solo en la bandeja");
        }
        let _ = RegisterHotKey(None, 2, MOD_WIN | MOD_ALT | MOD_NOREPEAT, 0x48 /* VK_H */);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            if msg.message == WM_HOTKEY {
                match msg.wParam.0 {
                    2 => alternar_solo_fondo(&app),
                    _ => alternar_menu(&app),
                }
            }
        }
    });
}

fn hex_rgb(s: &str) -> Option<(u8, u8, u8)> {
    let h = s.trim().strip_prefix('#')?;
    if h.len() != 6 { return None; }
    Some((
        u8::from_str_radix(&h[0..2], 16).ok()?,
        u8::from_str_radix(&h[2..4], 16).ok()?,
        u8::from_str_radix(&h[4..6], 16).ok()?,
    ))
}

fn paleta_activa_app(app: &AppHandle) -> Option<String> {
    let raiz = app.state::<Cfg>().raiz.lock().unwrap().clone()?;
    std::fs::read_to_string(raiz.join("datos").join("paleta.json")).ok()
}

/// Colores (panel, fg) de la paleta del fondo activo, o noche azulada por defecto.
fn colores_paleta(app: &AppHandle) -> ((u8, u8, u8), (u8, u8, u8)) {
    let def = ((16, 20, 31), (242, 244, 248));
    let Some(txt) = paleta_activa_app(app) else { return def };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) else { return def };
    let rice = v.get("rice");
    let panel = rice.and_then(|r| r.get("panel")).and_then(|s| s.as_str()).and_then(hex_rgb).unwrap_or(def.0);
    let fg = rice.and_then(|r| r.get("fg")).and_then(|s| s.as_str()).and_then(hex_rgb).unwrap_or(def.1);
    (panel, fg)
}

/// Hoja CSS :root con las variables de la paleta activa para el protocolo etq:// (Etiquetar).
fn paleta_css_activa(app: &AppHandle) -> String {
    let Some(txt) = paleta_activa_app(app) else { return String::new() };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) else { return String::new() };
    let Some(rice) = v.get("rice").and_then(|r| r.as_object()) else { return String::new() };
    let mut out = String::from(":root {");
    for k in ["panel", "fg", "tenue", "ac", "ac2", "ok", "mal"] {
        if let Some(val) = rice.get(k).and_then(|s| s.as_str()) {
            if val.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'#' | b'(' | b')' | b',' | b'.' | b' ' | b'%' | b'-')) {
                out.push_str(&format!(" --{k}: {val};"));
            }
        }
    }
    out.push_str(" }\n");
    out
}

/// Sin el color de acento de Windows en el borde y la barra de titulo: tiñe la barra de titulo con la paleta del fondo activo,
/// para que todas las ventanas (Studio, Etiquetar y menú) vayan a juego con la misma estética.
#[cfg(windows)]
fn sin_acento_paleta(app: &AppHandle, w: &tauri::WebviewWindow) {
    use windows::Win32::Graphics::Dwm::*;
    let Ok(h) = w.hwnd() else { return };
    let hw = windows::Win32::Foundation::HWND(h.0);
    let ((pr, pg, pb), (fr, fg, fb)) = colores_paleta(app);
    let ninguno: u32 = 0xFFFF_FFFE; // DWMWA_COLOR_NONE
    let oscuro: u32 = ((pb as u32) << 16) | ((pg as u32) << 8) | (pr as u32); // COLORREF = 0x00BBGGRR
    let claro: u32 = ((fb as u32) << 16) | ((fg as u32) << 8) | (fr as u32);
    unsafe {
        let _ = DwmSetWindowAttribute(hw, DWMWA_BORDER_COLOR, &ninguno as *const u32 as _, 4);
        let _ = DwmSetWindowAttribute(hw, DWMWA_CAPTION_COLOR, &oscuro as *const u32 as _, 4);
        let _ = DwmSetWindowAttribute(hw, DWMWA_TEXT_COLOR, &claro as *const u32 as _, 4);
    }
}
#[cfg(not(windows))]
fn sin_acento_paleta(_app: &AppHandle, _w: &tauri::WebviewWindow) {}

/// Reaplica la barra de titulo y notifica a las superficies abiertas cuando cambia el fondo activo.
fn actualizar_tema_ventanas(app: &AppHandle) {
    for nombre in ["studio", "menu", "etiquetas"] {
        if let Some(w) = app.get_webview_window(nombre) {
            sin_acento_paleta(app, &w);
        }
    }
    let _ = app.emit("paleta", ());
}

/// Menú rápido (Win+Alt+Espacio, ui/menu.html): ventana transparente sin marco con la carta flotando
/// y animaciones reales 100 % GPU (pre-calentada oculta para abrir en <15 ms sin flash).
fn crear_ventana_menu(app: &AppHandle, visible: bool) -> Option<tauri::WebviewWindow> {
    let url = if visible { "menu.html" } else { "menu.html?pre=1" };
    let creada = WebviewWindowBuilder::new(app, "menu", WebviewUrl::App(url.into()))
        .title("Wallposelenia Studio")
        .inner_size(1024.0, 712.0)
        .center()
        .visible(visible)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .build();
    match creada {
        Ok(w) => {
            let w2 = w.clone();
            w.on_window_event(move |ev| {
                if let tauri::WindowEvent::Focused(false) = ev {
                    if w2.is_visible().unwrap_or(false) {
                        let _ = w2.eval("window.cerrarSuave?cerrarSuave(true):window.__TAURI__.core.invoke('cerrar_menu')");
                    }
                }
            });
            if visible {
                let _ = w.set_focus();
            }
            Some(w)
        }
        Err(e) => {
            eprintln!("no pude abrir el menu: {e}");
            None
        }
    }
}
fn precalentar_menu(app: AppHandle) {
    std::thread::spawn(move || {
        // Esperar 3.5 s para no competir con el arranque del fondo ni su intro
        std::thread::sleep(std::time::Duration::from_millis(3500));
        en_hilo_ventanas(&app, |a| {
            if a.get_webview_window("menu").is_none() {
                let _ = crear_ventana_menu(a, false);
            }
        });
    });
}
fn alternar_menu(app: &AppHandle) {
    en_hilo_ventanas(app, alternar_menu_ya);
}
fn alternar_menu_ya(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("menu") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.eval("window.cerrarSuave?cerrarSuave(false):window.__TAURI__.core.invoke('cerrar_menu')");
        } else {
            let _ = w.center();
            let _ = w.show();
            let _ = w.set_focus();
            let _ = w.eval("window.abrir&&abrir()");
        }
        return;
    }
    let _ = crear_ventana_menu(app, true);
}

/// El fondo vive detras de los iconos y no recibe eventos de raton: se le manda la posicion del cursor
/// (pixeles fisicos desde la esquina del escritorio virtual) a ~30 Hz, solo cuando cambia. El motor la espera en `__florMouse`.
// shortcut: sondeo cada 33 ms (sin hook de raton); si se nota el coste, subir el intervalo o usar un hook de bajo nivel.
#[cfg(windows)]
fn enviar_cursor(app: AppHandle) {
    use windows::Win32::{Foundation::POINT, UI::WindowsAndMessaging::*};
    std::thread::spawn(move || {
        let mut ult = (i32::MIN, i32::MIN);
        let (mut en_esquina, mut armada) = (0u32, true);
        loop {
            std::thread::sleep(std::time::Duration::from_millis(33));
            let mut p = POINT::default();
            if unsafe { GetCursorPos(&mut p) }.is_err() {
                continue;
            }
            // esquina caliente (end-4): quedarse ~250 ms en la esquina de arriba a la izquierda abre el menu.
            // No con un juego o video a pantalla completa; hay que salir de la esquina para volver a armarla. `sin_esquina` la apaga.
            if p.x <= 0 && p.y <= 0 {
                en_esquina += 1;
                if armada && en_esquina >= 8 && !marca("sin_esquina") && !pantalla_ocupada() {
                    armada = false;
                    let a = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        if !a.get_webview_window("menu").is_some_and(|m| m.is_visible().unwrap_or(false)) { alternar_menu(&a); }
                    });
                }
            } else {
                en_esquina = 0;
                if p.x > 40 || p.y > 40 { armada = true; }
            }
            let (x, y) = unsafe { (p.x - GetSystemMetrics(SM_XVIRTUALSCREEN), p.y - GetSystemMetrics(SM_YVIRTUALSCREEN)) };
            if (x, y) == ult || FONDO_TAPADO.load(Ordering::Relaxed) {
                continue;
            }
            ult = (x, y);
            if let Some(w) = app.get_webview_window("wp") {
                let _ = w.eval(format!("window.__florMouse&&window.__florMouse({x},{y})"));
            }
        }
    });
}

fn poner(app: &AppHandle) -> std::thread::JoinHandle<()> {
    en_hilo_ventanas(app, poner_ya)
}
fn poner_ya(app: &AppHandle) {
    if app.get_webview_window("wp").is_some() || app.state::<Cfg>().raiz.lock().unwrap().is_none() {
        return;
    }
    let ventana = app.state::<Cfg>().ventana;
    let url = if cfg!(windows) { "http://flor.localhost/index.html" } else { "flor://localhost/index.html" };
    let mut b = WebviewWindowBuilder::new(app, "wp", WebviewUrl::External(url.parse().unwrap()))
        .title("Wallposelenia Studio")
        .skip_taskbar(!ventana);
    b = if ventana {
        b.inner_size(1280.0, 720.0)
    } else {
        b.decorations(false).visible(false).focused(false).shadow(false)
    };
    match b.build() {
        Ok(w) if !ventana => {
            #[cfg(windows)]
            if let Ok(h) = w.hwnd() {
                let raw = h.0 as isize;
                // No retener VENTANAS_LOCK mientras Progman/WorkerW responde: así barra, mascota y Studio abren al instante.
                std::thread::spawn(move || {
                    if let Err(e) = pegar_al_escritorio(raw) {
                        eprintln!("no pude pegar la ventana al escritorio: {e}");
                        let _ = w.show(); // mejor una ventana visible que un fondo perdido
                    }
                });
            }
            #[cfg(not(windows))]
            let _ = w.show();
        }
        Ok(_) => {}
        Err(e) => eprintln!("no pude crear la ventana: {e}"),
    }
}

/// Corre el sidecar (ver `sidecar_exe`) y reenvia sus lineas (progreso en JSON) por stdout.
fn preparar(args: &[String]) -> Result<(), String> {
    let uso = "uso: flor_shell preparar <imagen> <nombre> [--salida <carpeta>]";
    let imagen = args.get(2).ok_or(uso)?;
    let nombre = args.get(3).ok_or(uso)?;
    if !Path::new(imagen).is_file() {
        return Err(format!("no existe la imagen {imagen}"));
    }
    let salida = match args.iter().position(|a| a == "--salida") {
        Some(i) => PathBuf::from(args.get(i + 1).ok_or(uso)?),
        None => proyectos_dir()?,
    };
    lanzar_sidecar(imagen, &salida, nombre, None, |l| println!("{l}"))?;
    if args.iter().any(|a| a == "--instalar") {
        instalar(&salida.join(nombre))?;
    }
    Ok(())
}

/// Carpeta donde el estudio guarda los proyectos (OneDrive si existe; en otro PC usa Documentos o %APPDATA% auto-creada).
fn proyectos_dir() -> Result<PathBuf, String> {
    let perfil = std::env::var("USERPROFILE").map_err(|_| "sin %USERPROFILE%")?;
    let d1 = Path::new(&perfil).join(r"OneDrive\Documentos\Flor de Noche\Proyectos");
    if d1.is_dir() { return Ok(d1); }
    let d2 = Path::new(&perfil).join(r"Documents\Flor de Noche\Proyectos");
    if d2.is_dir() { return Ok(d2); }
    let d3 = datos_dir()?.join("proyectos");
    let _ = std::fs::create_dir_all(&d3);
    Ok(d3)
}

/// Rutas que solo existen en el PC de desarrollo (kit rice_widgets, carpeta training): viven en
/// %LOCALAPPDATA%\FlorDeNoche\dev.json ({"scripts": ..., "etiquetas": ...}), no compiladas en el exe que se reparte.
fn dev_ruta(clave: &str) -> Option<PathBuf> {
    json_lee("dev.json")?.get(clave)?.as_str().map(PathBuf::from)
}

/// Busca Python: FLOR_PYTHON -> el entorno del instalador (python-env, de requirements.lock) -> python suelto -> Anaconda -> PATH.
fn buscar_python() -> PathBuf {
    if let Ok(p) = std::env::var("FLOR_PYTHON") {
        let pb = PathBuf::from(p);
        if pb.is_file() { return pb; }
    }
    for rel in [r"python-env\Scripts\python.exe", r"python\python.exe"] {
        if let Some(p) = flor(rel).filter(|p| p.is_file()) { return p; }
    }
    if let Some(p) = std::env::var_os("USERPROFILE").map(|u| Path::new(&u).join(r"anaconda3\python.exe")).filter(|p| p.is_file()) { return p; }
    PathBuf::from("python")
}

/// Busca un script auxiliar: %LOCALAPPDATA%\FlorDeNoche\scripts\... (lo pone el instalador) -> la carpeta `scripts` de dev.json.
fn buscar_script(rel: &str) -> PathBuf {
    let instalado = flor(&format!(r"scripts\{rel}")).unwrap_or_else(|| PathBuf::from(rel));
    if instalado.is_file() { return instalado; }
    dev_ruta("scripts").map(|d| d.join(rel)).filter(|p| p.is_file()).unwrap_or(instalado)
}

/// Un nombre de proyecto solo puede ser una carpeta simple: nada de separadores ni `..`.
fn nombre_valido(n: &str) -> bool {
    !n.is_empty() && n.len() <= 60 && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Modelos de reconocimiento: FLOR_MODELS_DIR -> %LOCALAPPDATA%\FlorDeNoche\modelos -> los de la app vieja.
fn modelos_dir() -> PathBuf {
    if let Some(p) = std::env::var_os("FLOR_MODELS_DIR") { return PathBuf::from(p); }
    flor("modelos").filter(|p| p.is_dir()).unwrap_or_else(|| PathBuf::from(r"C:\Program Files\Flor de Noche\models"))
}

/// Lanzador del sidecar: FLOR_SIDECAR -> %LOCALAPPDATA%\FlorDeNoche\sidecar (.exe o .cmd abierto) -> app vieja.
fn sidecar_exe() -> PathBuf {
    if let Some(p) = std::env::var_os("FLOR_SIDECAR") { return PathBuf::from(p); }
    // el .cmd (instalación pública) manda sobre el .exe que haya dejado una edición anterior
    flor(r"sidecar\flor-estudio-sidecar.cmd").filter(|p| p.is_file())
        .or_else(|| flor(r"sidecar\flor-estudio-sidecar.exe").filter(|p| p.is_file()))
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files\Flor de Noche\bin\flor-estudio-sidecar.exe"))
}

/// Corre el sidecar y llama a `on_linea` por cada linea de su stdout (progreso en JSON incluido).
/// Registra su PID en `pid_slot` (si se pasa) para permitir cancelarlo limpiamente desde Studio.
fn lanzar_sidecar(imagen: &str, salida: &Path, nombre: &str, pid_slot: Option<&Mutex<Option<u32>>>, mut on_linea: impl FnMut(&str)) -> Result<(), String> {
    let sidecar = sidecar_exe();
    let modelos = modelos_dir();

    // El lanzador cambia --device cpu por cuda si hay GPU, como hacia la app.
    let mut cmd = Command::new(&sidecar);
    cmd.args(["prepare", "--image-path", imagen, "--output-dir"])
        .arg(salida)
        .args(["--project-name", nombre, "--device", "cpu", "--json"])
        .env("FLOR_MODELS_DIR", modelos)
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000); // CREATE_NO_WINDOW: sin consola parpadeando
    let mut hijo = cmd.spawn().map_err(|e| format!("no pude lanzar {}: {e}", sidecar.display()))?;
    if let Some(slot) = pid_slot {
        *slot.lock().unwrap() = Some(hijo.id());
    }
    let salida_hijo = hijo.stdout.take().ok_or("sin stdout del sidecar")?;
    for linea in BufReader::new(salida_hijo).lines().map_while(Result::ok) {
        on_linea(&linea);
    }
    let estado = hijo.wait().map_err(|e| e.to_string())?;
    let fue_cancelado = pid_slot.map_or(false, |slot| slot.lock().unwrap().take().is_none());
    if fue_cancelado {
        Err("Procesado cancelado por el usuario".into())
    } else if estado.success() {
        Ok(())
    } else {
        Err(format!("el sidecar termino con {estado}"))
    }
}

fn copiar_carpeta(de: &Path, a: &Path) -> Result<(), String> {
    std::fs::create_dir_all(a).map_err(|e| format!("{}: {e}", a.display()))?;
    for entrada in std::fs::read_dir(de).map_err(|e| format!("{}: {e}", de.display()))?.flatten() {
        let destino = a.join(entrada.file_name());
        if entrada.path().is_dir() {
            copiar_carpeta(&entrada.path(), &destino)?;
        } else {
            std::fs::copy(entrada.path(), &destino).map_err(|e| format!("{}: {e}", destino.display()))?;
        }
    }
    Ok(())
}

/// Deja un proyecto listo como fondo: copia proyecto + motor a wallpapers\<nombre> y lo marca como activo
/// (lo mismo que hacia la app; ver LEEME_CLAUDE del sidecar §1 punto 9). No toca el proyecto original.
/// Si el proyecto trae imagen pero no miniatura, la del destino es de la imagen anterior: fuera, y leer_miniatura la rehace.
// shortcut: si al destino le queda un original.jpg viejo y el proyecto solo trae original_hd.png, sale del viejo.
fn olvidar_miniatura(proyecto: &Path, destino: &Path) {
    let hay = |f: &str| proyecto.join(f).is_file();
    if !hay("miniatura.jpg") && (hay("original.jpg") || hay("original_hd.png")) { let _ = std::fs::remove_file(destino.join("miniatura.jpg")); }
}

fn instalar(proyecto: &Path) -> Result<PathBuf, String> {
    let nombre = proyecto.file_name().ok_or("ruta de proyecto invalida")?;
    let es_video = proyecto.join("video_bg.html").is_file() || proyecto.join("index.html").is_file() && !proyecto.join("escena.json").is_file();
    if !es_video && !proyecto.join("escena.json").is_file() {
        return Err(format!("{} no tiene escena.json (¿termino `preparar`?)", proyecto.display()));
    }
    let motor = Path::new(r"C:\Program Files\Flor de Noche\engine");
    let datos = Path::new(&std::env::var("APPDATA").map_err(|_| "sin %APPDATA%")?).join("com.flordenoche.studio");
    let destino = datos.join("wallpapers").join(nombre);
    copiar_carpeta(proyecto, &destino)?;
    olvidar_miniatura(proyecto, &destino);
    if !es_video {
        if motor.is_dir() && !flor("motor").is_some_and(|m| m.join("engine.js").is_file()) {
            copiar_carpeta(motor, &destino)?;
        }
        // Parches propios del motor (o motor completo portable instalado en %LOCALAPPDATA%\FlorDeNoche\motor): se superponen siempre.
        if let Some(parches) = flor("motor").filter(|p| p.is_dir()) {
            copiar_carpeta(&parches, &destino)?;
        }
        // Pre-escalar la copia viva recién instalada a 1080p (nunca toca originales 4K en OneDrive; fallo no bloquea).
        optimizar_rust::optimizar_carpeta(&destino, 1920);
    }
    let _ = std::fs::write(destino.join(".instalado_ts"), b"ok");
    std::fs::write(datos.join("wallpaper_activo.txt"), destino.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    println!("{}", destino.display());
    Ok(destino)
}

fn ultimo_mtime(dir: &Path) -> Option<std::time::SystemTime> {
    let mut max_t: Option<std::time::SystemTime> = None;
    let Ok(rd) = std::fs::read_dir(dir) else { return None };
    for e in rd.flatten() {
        let p = e.path();
        let t = if p.is_dir() {
            ultimo_mtime(&p)
        } else {
            e.metadata().ok().and_then(|m| m.modified().ok())
        };
        if let Some(ts) = t {
            if max_t.is_none_or(|cur| ts > cur) { max_t = Some(ts); }
        }
    }
    max_t
}

/// Si `wallpapers\<nombre>` ya existe y es al menos tan reciente como el proyecto fuente,
/// sincroniza solo parches del motor si hace falta (<2 ms) y evita recopiar cientos de MB + correr Python (~8.4 s).
fn fondo_instalado_al_dia(proyecto: &Path, destino: &Path) -> bool {
    let idx = destino.join("index.html");
    if !idx.is_file() { return false; }
    let es_video = proyecto.join("video_bg.html").is_file() || (proyecto.join("index.html").is_file() && !proyecto.join("escena.json").is_file());
    if !es_video && !destino.join("escena.json").is_file() { return false; }
    let marca = destino.join(".instalado_ts").metadata().ok().and_then(|m| m.modified().ok())
        .or_else(|| idx.metadata().ok().and_then(|m| m.modified().ok()));
    let Some(t_dest) = marca else { return false };
    if let Some(t_src) = ultimo_mtime(proyecto) {
        if t_src > t_dest { return false; }
    }
    if !es_video {
        if let Some(parches) = flor("motor") {
            if let Ok(rd) = std::fs::read_dir(&parches) {
                for e in rd.flatten() {
                    let p = e.path();
                    if !p.is_file() { continue; }
                    let dp = destino.join(e.file_name());
                    let m_src = e.metadata().ok().and_then(|m| m.modified().ok());
                    let m_dst = dp.metadata().ok().and_then(|m| m.modified().ok());
                    if m_src.is_some_and(|s| m_dst.is_none_or(|d| s > d)) {
                        let _ = std::fs::copy(&p, &dp);
                    }
                }
            }
        }
    }
    true
}

const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const VALOR: &str = "FlorDeNoche"; // mismo nombre que la app vieja: asi al iniciar sesion arranca solo uno

fn leer_arranque() -> Option<String> {
    let s = Command::new("reg").args(["query", RUN, "/v", VALOR]).output().ok()?;
    String::from_utf8_lossy(&s.stdout).lines().find_map(|l| l.split_once("REG_SZ").map(|(_, v)| v.trim().to_string()))
}

fn escribir_arranque(valor: Option<&str>) -> Result<(), String> {
    let mut c = Command::new("reg");
    match valor {
        Some(v) => c.args(["add", RUN, "/v", VALOR, "/t", "REG_SZ", "/d", v, "/f"]),
        None => c.args(["delete", RUN, "/v", VALOR, "/f"]),
    };
    let s = c.output().map_err(|e| format!("reg.exe: {e}"))?;
    if s.status.success() { Ok(()) } else { Err(format!("reg.exe fallo: {}", String::from_utf8_lossy(&s.stderr).trim())) }
}

/// `arranque on|off|estado`. `on` copia este exe a %LOCALAPPDATA%\FlorDeNoche (el de target\ se bloquea al compilar)
/// y toma la entrada Run de la app vieja, guardando su valor para que `off` lo devuelva.
fn arranque(args: &[String]) -> Result<(), String> {
    let datos = Path::new(&std::env::var("LOCALAPPDATA").map_err(|_| "sin %LOCALAPPDATA%")?).join("FlorDeNoche");
    let respaldo = datos.join("arranque_anterior.txt");
    match args.get(2).map(String::as_str) {
        Some("on") => {
            std::fs::create_dir_all(&datos).map_err(|e| e.to_string())?;
            let destino = datos.join("flor_shell.exe");
            let actual = leer_arranque();
            if let Some(a) = actual.as_deref().filter(|a| !a.contains("flor_shell")) {
                std::fs::write(&respaldo, a).map_err(|e| e.to_string())?;
            }
            let yo = std::env::current_exe().map_err(|e| e.to_string())?;
            if yo != destino {
                std::fs::copy(&yo, &destino).map_err(|e| format!("no pude copiar a {} (¿esta corriendo? cierralo): {e}", destino.display()))?;
            }
            escribir_arranque(Some(&format!("\"{}\"", destino.display())))?;
            println!("arranque activado: {}", leer_arranque().unwrap_or_default());
            Ok(())
        }
        Some("off") => {
            match std::fs::read_to_string(&respaldo) {
                Ok(anterior) => {
                    escribir_arranque(Some(anterior.trim()))?;
                    let _ = std::fs::remove_file(&respaldo);
                }
                Err(_) => escribir_arranque(None)?,
            }
            println!("arranque ahora: {}", leer_arranque().unwrap_or_else(|| "(sin entrada)".into()));
            Ok(())
        }
        Some("estado") | None => {
            println!("{}", leer_arranque().unwrap_or_else(|| "(sin entrada)".into()));
            Ok(())
        }
        Some(_) => Err("uso: flor_shell arranque on|off|estado".into()),
    }
}

/// Una sola instancia (el arranque + un doble clic harian dos ventanas pegadas al escritorio).
#[cfg(windows)]
fn ya_hay_otra() -> bool {
    use windows::{core::w, Win32::{Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS}, System::Threading::CreateMutexW}};
    // un relevo (ver `relanzar`) espera a que el proceso anterior suelte el candado
    let mut esperas = if std::env::var_os(RELEVO).is_some() { 100 } else { 0 };
    std::env::remove_var(RELEVO);
    loop {
        // El manejador se queda abierto a proposito hasta que el proceso muere: eso es el candado.
        let candado = unsafe { CreateMutexW(None, false, w!("Local\\FlorDeNocheShell")) };
        if unsafe { GetLastError() } != ERROR_ALREADY_EXISTS { return false; }
        if esperas == 0 { return true; }
        esperas -= 1;
        if let Ok(h) = candado { unsafe { let _ = CloseHandle(h); } }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

#[cfg(windows)]
const RELEVO: &str = "FLOR_RELEVO";

/// Si el Explorador se reinicia, se lleva el fondo y los widgets (colgaban de su escritorio): se arranca de nuevo.
#[cfg(windows)]
fn relanzar(app: &AppHandle) {
    let Ok(exe) = std::env::current_exe() else { return };
    let args = std::env::args_os().skip(1).filter(|a| a != "--estudio");
    if std::process::Command::new(exe).args(args).env(RELEVO, "1").spawn().is_ok() { app.exit(0); }
}

#[cfg(windows)]
fn escritorio_actual() -> Option<isize> {
    use windows::{core::w, Win32::UI::WindowsAndMessaging::FindWindowW};
    unsafe { FindWindowW(w!("Progman"), None) }.ok().map(|h| h.0 as isize)
}

/// Seccion que el Studio debe mostrar al abrirse (la pagina la pide con `seccion_inicial`: un `#` en la URL de `WebviewUrl::App` se codificaria).
struct Inicio(Mutex<String>);

/// Studio unificado (ui/studio.html): UNA ventana con barra lateral (proyectos | crear | widgets | animacion | paleta | etiquetar) que reúne toda la app.
/// Si ya esta abierta, la trae al frente y le dice a que seccion ir. Se crea oculta y la pagina la muestra con `studio_listo` (sin parpadeo).
/// Studio pre-calentado y ocultable: se crea oculto en segundo plano tras el arranque (como el menu)
/// y al cerrarlo solo se oculta + recorta working set, asi abrirlo desde Win+Alt+Espacio es instantaneo (<20 ms).
static STUDIO_CARGADO: AtomicBool = AtomicBool::new(false);
static STUDIO_PENDIENTE_MOSTRAR: AtomicBool = AtomicBool::new(false);

fn recortar_memoria_proceso() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

fn crear_ventana_studio(app: &AppHandle, mostrar_al_cargar: bool) {
    if app.get_webview_window("studio").is_some() {
        return;
    }
    STUDIO_CARGADO.store(false, Ordering::SeqCst);
    let url = if mostrar_al_cargar { "studio.html" } else { "studio.html?pre=1" };
    let ((pr, pg, pb), _) = colores_paleta(app);
    let creada = WebviewWindowBuilder::new(app, "studio", WebviewUrl::App(url.into()))
        .title("Wallposelenia Studio")
        .inner_size(1240.0, 720.0)
        .min_inner_size(960.0, 580.0)
        .center()
        .visible(false)
        // la pagina pinta su propio fondo (sistema.css): sin transparencia ni Mica, y el color de arranque usa la paleta activa
        .background_color(tauri::window::Color(pr, pg, pb, 255))
        .theme(Some(tauri::Theme::Dark))
        .build();
    match creada {
        Ok(w) => {
            sin_acento_paleta(app, &w);
            let w_ev = w.clone();
            w.on_window_event(move |ev| match ev {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    STUDIO_PENDIENTE_MOSTRAR.store(false, Ordering::SeqCst);
                    let _ = w_ev.hide();
                    recortar_memoria_proceso();
                }
                tauri::WindowEvent::Destroyed => {
                    STUDIO_CARGADO.store(false, Ordering::SeqCst);
                    STUDIO_PENDIENTE_MOSTRAR.store(false, Ordering::SeqCst);
                    recortar_memoria_proceso();
                }
                _ => {}
            });
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(3000));
                if STUDIO_PENDIENTE_MOSTRAR.swap(false, Ordering::SeqCst) {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            });
        }
        Err(e) => eprintln!("no pude abrir el studio: {e}"),
    }
}

fn precalentar_studio(app: AppHandle) {
    std::thread::spawn(move || {
        // Esperar 6.5 s para no competir con el arranque del fondo ni del menu rapido (3.5 s)
        std::thread::sleep(std::time::Duration::from_millis(6500));
        en_hilo_ventanas(&app, |a| {
            if a.get_webview_window("studio").is_none() {
                crear_ventana_studio(a, false);
            }
        });
    });
}

fn abrir_studio(app: &AppHandle, seccion: &str) {
    let seccion = seccion.to_string();
    en_hilo_ventanas(app, move |app| abrir_studio_ya(app, &seccion));
}
fn abrir_studio_ya(app: &AppHandle, seccion: &str) {
    let seccion = if seccion == "herramientas" { "apps" } else if matches!(seccion, "inicio" | "proyectos" | "crear" | "widgets" | "animacion" | "paleta" | "biblioteca" | "apps" | "etiquetar") { seccion } else { "inicio" };
    *app.state::<Inicio>().0.lock().unwrap() = seccion.to_string();
    STUDIO_PENDIENTE_MOSTRAR.store(true, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("studio") {
        if STUDIO_CARGADO.load(Ordering::SeqCst) {
            sin_acento_paleta(app, &w);
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            let _ = app.emit_to("studio", "ir", seccion);
            STUDIO_PENDIENTE_MOSTRAR.store(false, Ordering::SeqCst);
        } else {
            let _ = app.emit_to("studio", "ir", seccion);
        }
        return;
    }
    crear_ventana_studio(app, true);
}

#[tauri::command]
fn seccion_inicial(inicio: tauri::State<Inicio>) -> String {
    inicio.0.lock().unwrap().clone()
}

struct AppPendiente(Mutex<Option<String>>);

fn abrir_miniapp_interno(app: &AppHandle, id: &str) {
    *app.state::<AppPendiente>().0.lock().unwrap() = Some(id.to_string());
    if app.get_webview_window("studio").is_some() {
        let _ = app.emit_to("studio", "abrir_app", id.to_string());
    }
    abrir_studio(app, "apps");
}

#[tauri::command]
fn abrir_miniapp(app: AppHandle, id: String) {
    abrir_miniapp_interno(&app, &id);
}

#[tauri::command]
fn app_inicial(st: tauri::State<AppPendiente>) -> Option<String> {
    st.0.lock().unwrap().take()
}

/// La unica imagen que el protocolo `vista` puede servir: la que el usuario acaba de elegir o soltar en «Crear» (la vista previa).
struct Elegida(Mutex<Option<PathBuf>>);

fn extension_imagen_ok(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp"))
}

/// Registra la imagen elegida para su vista previa. Solo .png/.jpg/.jpeg/.webp que existan; nada mas se sirve por `vista`.
#[tauri::command]
fn recordar_imagen(elegida: tauri::State<Elegida>, ruta: String) -> Result<(), String> {
    let p = PathBuf::from(&ruta);
    if !extension_imagen_ok(&p) || !p.is_file() {
        return Err("la imagen debe ser un .png, .jpg o .webp que exista".into());
    }
    *elegida.0.lock().unwrap() = Some(p);
    Ok(())
}

/// Protocolo `vista`: devuelve los bytes de la imagen registrada con `recordar_imagen` (hasta 60 MB), y nada mas.
fn vista_imagen(app: &AppHandle) -> Response<Vec<u8>> {
    let ruta = app.state::<Elegida>().0.lock().unwrap().clone();
    let nada = |c: u16| Response::builder().status(c).body(Vec::new()).unwrap();
    let Some(p) = ruta else { return nada(404) };
    match std::fs::metadata(&p) {
        Ok(m) if m.len() <= 60 * 1024 * 1024 => {}
        Ok(_) => return nada(413),
        Err(_) => return nada(404),
    }
    let tipo = match p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png", Some("webp") => "image/webp", _ => "image/jpeg",
    };
    match std::fs::read(&p) {
        Ok(b) => Response::builder().header("Content-Type", tipo).header("Cache-Control", "no-store").body(b).unwrap(),
        Err(_) => nada(404),
    }
}

/// Selector de archivos nativo de Windows (el de siempre, con la ventana del Studio como dueña). `None` si se cancela.
#[cfg(windows)]
fn dialogo_abrir_imagen(dueno: Option<isize>) -> Result<Option<String>, String> {
    use windows::{core::w, Win32::{Foundation::HWND, System::Com::*, UI::Shell::{Common::COMDLG_FILTERSPEC, FileOpenDialog, IFileOpenDialog, SIGDN_FILESYSPATH}}};
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let r = (|| -> windows::core::Result<Option<String>> {
            let dlg: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            dlg.SetTitle(w!("Elige una ilustración"))?;
            dlg.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: w!("Imágenes (png, jpg, webp)"), pszSpec: w!("*.png;*.jpg;*.jpeg;*.webp") }])?;
            if dlg.Show(dueno.map(|h| HWND(h as _))).is_err() {
                return Ok(None); // cancelado
            }
            let nombre = dlg.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let s = nombre.to_string().ok();
            CoTaskMemFree(Some(nombre.0 as _));
            Ok(s)
        })();
        CoUninitialize();
        r.map_err(|e| e.to_string())
    }
}
#[cfg(not(windows))]
fn dialogo_abrir_imagen(_d: Option<isize>) -> Result<Option<String>, String> { Err("solo en Windows".into()) }

#[tauri::command]
async fn elegir_imagen(app: AppHandle) -> Result<Option<String>, String> {
    #[cfg(windows)]
    let dueno = app.get_webview_window("studio").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let dueno = None;
    tauri::async_runtime::spawn_blocking(move || dialogo_abrir_imagen(dueno)).await.map_err(|e| e.to_string())?
}

/// Proyectos con la fecha de su escena (segundos desde 1970), para ordenar por recientes.
#[tauri::command]
fn proyectos_info() -> Result<Vec<(String, u64)>, String> {
    let mut mapa: std::collections::HashMap<String, u64> = std::collections::HashMap::new();
    let mut escanear = |raiz: PathBuf| {
        if let Ok(rd) = std::fs::read_dir(raiz) {
            for e in rd.flatten() {
                let p = e.path();
                let marca = if p.join("escena.json").is_file() { p.join("escena.json") }
                    else if p.join("video_bg.html").is_file() { p.join("video_bg.html") }
                    else { continue };
                let Some(nom) = e.file_name().into_string().ok() else { continue };
                if nom.contains("_antes_") { continue; }
                let t = std::fs::metadata(&marca).ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|mt| mt.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                mapa.entry(nom).and_modify(|x| { if t > *x { *x = t; } }).or_insert(t);
            }
        }
    };
    if let Ok(pd) = proyectos_dir() { escanear(pd); }
    if let Ok(dd) = datos_dir() { escanear(dd.join("wallpapers")); }
    let mut v: Vec<(String, u64)> = mapa.into_iter().collect();
    v.sort_by_key(|(n, _)| n.to_lowercase());
    Ok(v)
}

/// La pagina ya pinto: marcar listo y mostrar solo si alguien pidio abrir el Studio (si se pre-calento, queda oculto).
#[tauri::command]
fn studio_listo(app: AppHandle) {
    STUDIO_CARGADO.store(true, Ordering::SeqCst);
    if STUDIO_PENDIENTE_MOSTRAR.swap(false, Ordering::SeqCst) {
        if let Some(w) = app.get_webview_window("studio") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
}

/// Si el wallpaper ya esta puesto lo recarga (sirve la raiz nueva); si no, lo pone.
fn refrescar(app: &AppHandle) {
    match app.get_webview_window("wp") {
        Some(w) => { let _ = w.eval("location.replace('http://flor.localhost/?t=' + Date.now())"); }
        None => { poner(app); }
    }
}

/// Una carpeta hija simple (sin separadores ni `..`): lo unico que se acepta como nombre desde la interfaz.
fn es_hijo(n: &str) -> bool {
    !n.is_empty() && n != ".." && n != "." && !n.contains(['/', '\\', ':'])
}

#[tauri::command]
fn proyectos() -> Result<Vec<String>, String> {
    Ok(proyectos_info()?.into_iter().map(|(n, _)| n).collect())
}

#[tauri::command]
fn activo(app: AppHandle) -> Option<String> {
    let raiz = app.state::<Cfg>().raiz.lock().unwrap().clone()?;
    raiz.file_name()?.to_str().map(String::from)
}

#[derive(Default)]
struct SidecarPid(Mutex<Option<u32>>);

/// Procesa una ilustracion en segundo plano. Emite `progreso` (cada linea del sidecar) y `terminado` ([ok, mensaje]).
#[tauri::command]
fn procesar(window: tauri::WebviewWindow, app: AppHandle, imagen: String, nombre: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    if !nombre_valido(&nombre) {
        return Err("el nombre admite solo letras, numeros, - y _ (maximo 60)".into());
    }
    let ext_ok = Path::new(&imagen).extension().and_then(|e| e.to_str())
        .is_some_and(|e| matches!(e.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp"));
    if !ext_ok || !Path::new(&imagen).is_file() {
        return Err("la imagen debe ser un .png, .jpg o .webp que exista".into());
    }
    let salida = proyectos_dir()?;
    if salida.join(&nombre).join("escena.json").is_file() {
        return Err(format!("ya hay un proyecto «{nombre}»: elige otro nombre"));
    }
    if app.state::<Ocupado>().0.swap(true, Ordering::SeqCst) {
        return Err("ya se esta procesando otra imagen".into());
    }
    std::thread::spawn(move || {
        let r = lanzar_sidecar(&imagen, &salida, &nombre, Some(&app.state::<SidecarPid>().0), |l| { let _ = app.emit("progreso", l); });
        *app.state::<SidecarPid>().0.lock().unwrap() = None;
        app.state::<Ocupado>().0.store(false, Ordering::SeqCst);
        let _ = app.emit("terminado", (r.is_ok(), r.err().unwrap_or(nombre)));
    });
    Ok(())
}

/// Cancela un procesado en curso en «Crear» cerrando el árbol de procesos del sidecar sin dejar procesos huérfanos.
#[tauri::command]
async fn cancelar_procesar(window: tauri::WebviewWindow, app: AppHandle) -> Result<bool, String> {
    solo_desde(&window, &["studio"])?;
    let pid = app.state::<SidecarPid>().0.lock().unwrap().take();
    let Some(pid) = pid else { return Ok(false); };
    let _ = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .creation_flags(0x0800_0000)
                .status();
        }
    }).await;
    Ok(true)
}

/// Copia proyecto + motor a wallpapers\, lo marca activo y lo muestra.
/// Ruta rápida (<100 ms): si ya está instalado y sin cambios respecto al proyecto, cambia al instante sin recopiar ni re-escalar.
#[tauri::command]
async fn poner_fondo(app: AppHandle, nombre: String) -> Result<(), String> {
    if !es_hijo(&nombre) {
        return Err("nombre de proyecto invalido".into());
    }
    let proj = proyectos_dir()?.join(&nombre);
    let datos = datos_dir()?;
    let dest_cand = datos.join("wallpapers").join(&nombre);
    let destino = if fondo_instalado_al_dia(&proj, &dest_cand) {
        std::fs::write(datos.join("wallpaper_activo.txt"), dest_cand.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
        dest_cand
    } else {
        tauri::async_runtime::spawn_blocking(move || instalar(&proj))
            .await
            .map_err(|e| e.to_string())??
    };
    let raiz = destino.canonicalize().map_err(|e| e.to_string())?;
    *app.state::<Cfg>().raiz.lock().unwrap() = Some(raiz);
    refrescar(&app);
    aplicar_tema_shell_actual(&app, &nombre).await;
    sincronizar_widgets_capa(&app);
    actualizar_tema_ventanas(&app);
    paleta_auto_aplicar_bg(&nombre);
    Ok(())
}

fn datos_dir() -> Result<PathBuf, String> {
    Ok(Path::new(&std::env::var("APPDATA").map_err(|_| "sin %APPDATA%")?).join("com.flordenoche.studio"))
}

/// Fondos instalados (wallpapers\<n>\index.html), sin las copias de respaldo `_antes_`.
#[tauri::command]
fn fondos() -> Result<Vec<String>, String> {
    let mut v: Vec<String> = std::fs::read_dir(datos_dir()?.join("wallpapers"))
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.path().join("index.html").is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| !n.contains("_antes_"))
        .collect();
    v.sort_by_key(|n| n.to_lowercase());
    Ok(v)
}

/// Cambia a un fondo ya instalado sin reiniciar el proceso: nueva raiz + recarga (como lo haria la app).
// async: con el fondo quitado, refrescar() CREA la ventana y eso, desde un comando sincrono, bloquea el hilo principal en Windows
#[tauri::command]
async fn cambiar_fondo(app: AppHandle, nombre: String) -> Result<(), String> {
    if !es_hijo(&nombre) || !fondos()?.contains(&nombre) {
        return Err("ese fondo no esta instalado".into());
    }
    let dir = datos_dir()?.join("wallpapers").join(&nombre);
    std::fs::write(datos_dir()?.join("wallpaper_activo.txt"), dir.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    *app.state::<Cfg>().raiz.lock().unwrap() = Some(dir.canonicalize().map_err(|e| e.to_string())?);
    refrescar(&app);
    aplicar_tema_shell_actual(&app, &nombre).await;
    sincronizar_widgets_capa(&app);
    actualizar_tema_ventanas(&app);
    paleta_auto_aplicar_bg(&nombre);
    Ok(())
}

fn recorrer_lnk(d: &Path, v: &mut Vec<(String, String)>, nivel: u8) {
    let Ok(rd) = std::fs::read_dir(d) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() && nivel < 3 {
            recorrer_lnk(&p, v, nivel + 1);
        } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
            let n = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let l = n.to_lowercase();
            if !l.contains("uninstall") && !l.contains("desinstal") {
                v.push((n, p.to_string_lossy().into_owned()));
            }
        }
    }
}

/// Apps de la Store (empaquetadas): la carpeta virtual shell:AppsFolder, la misma que usa el menu Inicio.
/// Solo las que tienen AUMID (`Paquete!App`); las de escritorio ya salen por su .lnk. Cache de 60 s (enumerar cuesta ~100 ms).
#[cfg(windows)]
fn apps_tienda() -> Vec<(String, String)> {
    static CACHE: std::sync::OnceLock<Mutex<(u64, Vec<(String, String)>)>> = std::sync::OnceLock::new();
    let c = CACHE.get_or_init(Default::default);
    if let Ok(g) = c.lock() {
        if !g.1.is_empty() && ahora_ms() - g.0 < 60_000 { return g.1.clone(); }
    }
    let v = con_com(|| unsafe {
        use windows::{core::{w, PWSTR}, Win32::{System::Com::CoTaskMemFree, UI::Shell::*}};
        let texto = |p: PWSTR| { let s = p.to_string().unwrap_or_default(); CoTaskMemFree(Some(p.0 as *const _)); s };
        let carpeta: IShellItem = SHCreateItemFromParsingName(w!("shell:AppsFolder"), None)?;
        let en: IEnumShellItems = carpeta.BindToHandler(None, &BHID_EnumItems)?;
        let mut v = Vec::new();
        loop {
            let (mut it, mut n) = ([None], 0u32);
            if en.Next(&mut it, Some(&mut n)).is_err() || n == 0 { break; }
            let Some(i) = it[0].take() else { break };
            let (Ok(nom), Ok(id)) = (i.GetDisplayName(SIGDN_NORMALDISPLAY), i.GetDisplayName(SIGDN_PARENTRELATIVEPARSING)) else { continue };
            let (nom, id) = (texto(nom), texto(id));
            let l = nom.to_lowercase();
            if id.contains('!') && !id.contains(char::is_whitespace) && !l.contains("uninstall") && !l.contains("desinstal") {
                v.push((nom, format!(r"shell:AppsFolder\{id}")));
            }
        }
        Ok(v)
    }).unwrap_or_default();
    if let Ok(mut g) = c.lock() { *g = (ahora_ms(), v.clone()); }
    v
}
#[cfg(not(windows))]
fn apps_tienda() -> Vec<(String, String)> { Vec::new() }

/// Apps del menu Inicio: accesos .lnk del usuario y de todos, mas las de la Store que no tengan ya un .lnk con el mismo nombre.
#[tauri::command]
fn apps() -> Vec<(String, String)> {
    let mut v = Vec::new();
    for var in ["ProgramData", "APPDATA"] {
        if let Ok(b) = std::env::var(var) {
            recorrer_lnk(&Path::new(&b).join(r"Microsoft\Windows\Start Menu\Programs"), &mut v, 0);
        }
    }
    v.extend(apps_tienda());                                    // va despues: con nombre repetido gana el .lnk
    v.sort_by_key(|(n, _)| n.to_lowercase());                   // sort estable: el .lnk sigue delante del repetido
    v.dedup_by(|a, b| a.0.eq_ignore_ascii_case(&b.0));
    v
}

// async: con admin, ShellExecute espera al dialogo de UAC y no debe colgar el hilo principal
#[tauri::command]
async fn abrir_app(window: tauri::WebviewWindow, app: AppHandle, ruta: String, admin: Option<bool>) -> Result<(), String> {
    solo_desde(&window, &["studio", "menu", "barra"])?;
    if window.label() == "barra" && admin == Some(true) { return Err("desde la barra no se abre nada como administrador".into()); }
    if !apps().iter().any(|(_, r)| *r == ruta) {
        return Err("esa app no esta en el menu Inicio".into()); // solo accesos de la lista, nada de rutas sueltas
    }
    cerrar_menu(app);
    if admin == Some(true) {
        #[cfg(windows)]
        unsafe {
            use windows::{core::{w, HSTRING, PCWSTR}, Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}};
            let r = ShellExecuteW(None, w!("runas"), &HSTRING::from(ruta.as_str()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
            if r.0 as isize <= 32 {
                return Err("no se abrio como administrador (cancelado o sin permiso)".into());
            }
        }
        return Ok(());
    }
    Command::new("explorer.exe").arg(&ruta).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Prefijo `?` del lanzador: busca en la web con el navegador por defecto.
#[tauri::command]
fn buscar_web(app: AppHandle, q: String) -> Result<(), String> {
    let cod: String = q.trim().bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    if cod.is_empty() {
        return Err("escribe algo despues de ?".into());
    }
    Command::new("explorer.exe").arg(format!("https://www.google.com/search?q={cod}")).spawn().map_err(|e| e.to_string())?;
    cerrar_menu(app);
    Ok(())
}

/// Lo que ejecuta, borra, instala o cambia el arranque de Windows solo lo piden las ventanas que lo usan (studio, menu):
/// si otra (barra, aviso, captura, mascota) tuviera un fallo de HTML, no llega a esos comandos. La etiqueta la pone Tauri, no la pagina.
fn solo_desde(w: &tauri::WebviewWindow, ventanas: &[&str]) -> Result<(), String> {
    if ventanas.contains(&w.label()) { Ok(()) } else { Err(format!("la ventana «{}» no puede pedir esto", w.label())) }
}

/// Prefijo `$` del lanzador: corre la orden en una consola nueva que se queda abierta (cmd /k) para ver la salida.
#[tauri::command]
fn ejecutar(app: AppHandle, window: tauri::WebviewWindow, orden: String) -> Result<(), String> {
    solo_desde(&window, &["menu"])?;
    if orden.trim().is_empty() {
        return Err("escribe una orden despues de $".into());
    }
    let mut c = Command::new("cmd.exe");
    c.arg("/k");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.raw_arg(&orden).creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
    }
    c.spawn().map_err(|e| e.to_string())?;
    cerrar_menu(app);
    Ok(())
}

/// ico://<ruta del .lnk en hex> -> icono PNG de 64 px, cacheado en memoria (la 1a vez cuesta unos ms por app).
fn icono(uri_path: &str) -> Response<Vec<u8>> {
    static CACHE: std::sync::OnceLock<Mutex<std::collections::HashMap<String, Vec<u8>>>> = std::sync::OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    let h = uri_path.trim_start_matches('/');
    let ruta = (h.len() % 2 == 0)
        .then(|| (0..h.len()).step_by(2).map(|i| u8::from_str_radix(&h[i..i + 2], 16).ok()).collect::<Option<Vec<u8>>>())
        .flatten()
        .and_then(|b| String::from_utf8(b).ok())
        .filter(|r| lnk_del_menu(r) || EXES_ABIERTOS.lock().unwrap().contains(r) || (r.starts_with(r"shell:AppsFolder\") && apps_tienda().iter().any(|(_, x)| x == r)));
    let png = ruta.and_then(|r| {
        if let Some(b) = cache.lock().unwrap().get(&r) {
            return Some(b.clone());
        }
        let b = icono_png(&r)?;
        cache.lock().unwrap().insert(r, b.clone());
        Some(b)
    });
    match png {
        Some(b) => Response::builder().header("Content-Type", "image/png").header("Cache-Control", "max-age=3600").body(b).unwrap(),
        None => Response::builder().status(404).body(Vec::new()).unwrap(),
    }
}
/// Solo .lnk que viven dentro de las carpetas del menu Inicio (las mismas que lee `apps`).
fn lnk_del_menu(ruta: &str) -> bool {
    let p = Path::new(ruta);
    if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
        return false;
    }
    let Ok(c) = p.canonicalize() else { return false };
    ["ProgramData", "APPDATA"].iter()
        .filter_map(|v| std::env::var(v).ok())
        .filter_map(|b| Path::new(&b).join(r"Microsoft\Windows\Start Menu\Programs").canonicalize().ok())
        .any(|raiz| c.starts_with(raiz))
}
#[cfg(windows)]
fn icono_png(ruta: &str) -> Option<Vec<u8>> {
    use windows::{core::HSTRING, Win32::{Foundation::SIZE, Graphics::Gdi::*, System::Com::*, UI::Shell::*}};
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let r = (|| {
            let f: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(ruta), None).ok()?;
            let hb = f.GetImage(SIZE { cx: 64, cy: 64 }, SIIGBF_ICONONLY).ok()?;
            let mut bm = BITMAP::default();
            GetObjectW(hb.into(), size_of::<BITMAP>() as i32, Some(&mut bm as *mut BITMAP as *mut _));
            let (w, h) = (bm.bmWidth, bm.bmHeight.abs());
            let mut bi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1,
                    biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
                ..Default::default()
            };
            let mut px = vec![0u8; (w * h * 4).max(0) as usize];
            let dc = GetDC(None);
            let n = GetDIBits(dc, hb, 0, h as u32, Some(px.as_mut_ptr().cast()), &mut bi, DIB_RGB_COLORS);
            ReleaseDC(None, dc);
            let _ = DeleteObject(hb.into());
            if n != h || w <= 0 {
                return None;
            }
            let sin_alfa = px.chunks(4).all(|p| p[3] == 0); // iconos viejos sin canal alfa: opacos
            for p in px.chunks_mut(4) {
                p.swap(0, 2); // BGRA -> RGBA
                if sin_alfa {
                    p[3] = 255;
                } else if p[3] > 0 && p[3] < 255 {
                    let a = p[3] as u32;
                    for c in &mut p[..3] { *c = ((*c as u32 * 255) / a).min(255) as u8; } // GDI da alfa premultiplicado
                }
            }
            let mut out = Vec::new();
            {
                let mut e = png::Encoder::new(&mut out, w as u32, h as u32);
                e.set_color(png::ColorType::Rgba);
                e.set_depth(png::BitDepth::Eight);
                e.write_header().ok()?.write_image_data(&px).ok()?;
            }
            Some(out)
        })();
        if com {
            CoUninitialize();
        }
        r
    }
}
#[cfg(not(windows))]
fn icono_png(_ruta: &str) -> Option<Vec<u8>> { None }

/// [fondo activo, pausa, ahorro, fondo puesto, cafeina, no molestar, barra puesta]
#[tauri::command]
fn estado_menu(app: AppHandle) -> (Option<String>, bool, bool, bool, bool, bool, bool, bool) {
    let c = app.state::<Control>();
    (activo(app.clone()), c.pausa.load(Ordering::SeqCst), c.ahorro.load(Ordering::SeqCst), app.get_webview_window("wp").is_some(),
     c.cafeina.load(Ordering::SeqCst), c.dnd.load(Ordering::SeqCst), !barra_apagada(), c.solo_fondo.load(Ordering::SeqCst))
}

// ---------- centro de control (RICES_MENUS.md, bloque B): sonido, brillo, cafeina, No molestar, reproductor ----------
/// Juego, video o presentacion a pantalla completa: los toasts se callan solos (como el "auto-DND" de los rices).
#[cfg(windows)]
fn pantalla_ocupada() -> bool {
    use windows::Win32::UI::Shell::*;
    matches!(unsafe { SHQueryUserNotificationState() }, Ok(QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE))
}
#[cfg(not(windows))]
fn pantalla_ocupada() -> bool { false }

/// COM/WinRT en un hilo propio (MTA): los comandos de Tauri no traen COM iniciado y `.get()` bloquea.
#[cfg(windows)]
fn con_com<T: Send + 'static>(f: impl FnOnce() -> windows::core::Result<T> + Send + 'static) -> Result<T, String> {
    std::thread::spawn(move || {
        use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
        struct Com(bool);
        impl Drop for Com { fn drop(&mut self) { if self.0 { unsafe { CoUninitialize() } } } }
        let _com = Com(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok());
        f().map_err(|e| e.message().to_string())   // el error se vuelve texto antes de cerrar COM
    }).join().map_err(|_| "fallo interno".to_string())?
}
#[cfg(windows)]
fn volumen_de(flujo: windows::Win32::Media::Audio::EDataFlow) -> windows::core::Result<windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume> {
    use windows::Win32::{Media::Audio::*, System::Com::*};
    unsafe {
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        en.GetDefaultAudioEndpoint(flujo, eMultimedia)?.Activate(CLSCTX_ALL, None)
    }
}
/// Volumen de la salida por defecto (0..1) y silencio; si llegan, primero los pone. Devuelve [volumen, silencio, micro mudo (None = sin micro)].
#[tauri::command]
async fn sonido(app: AppHandle, volumen: Option<f32>, silencio: Option<bool>, osd: Option<bool>) -> Result<(f32, bool, Option<bool>), String> {
    #[cfg(windows)]
    let r = con_com(move || unsafe {
        use windows::Win32::Media::Audio::*;
        let v = volumen_de(eRender)?;
        if let Some(x) = volumen { v.SetMasterVolumeLevelScalar(x.clamp(0.0, 1.0), std::ptr::null())?; }
        if let Some(m) = silencio { v.SetMute(m, std::ptr::null())?; }
        let mic = volumen_de(eCapture).and_then(|m| m.GetMute()).ok().map(|b| b.as_bool());
        Ok((v.GetMasterVolumeLevelScalar()?, v.GetMute()?.as_bool(), mic))
    });
    #[cfg(not(windows))]
    let r: Result<(f32, bool, Option<bool>), String> = Err("solo en Windows".into());
    if let (Some(true), Ok((v, mudo, _))) = (osd, &r) {          // la rueda sobre la barra: OSD de 1 s como en end-4
        let t = if *mudo { "Volumen silenciado".to_string() } else { format!("Volumen {} %", (v * 100.0).round()) };
        avisar(&app, &t, "", 1000);
    }
    r
}
#[cfg(windows)]
fn alternar_mic() -> Result<bool, String> {
    con_com(|| unsafe {
        let v = volumen_de(windows::Win32::Media::Audio::eCapture)?;
        let mudo = !v.GetMute()?.as_bool();
        v.SetMute(mudo, std::ptr::null())?;
        Ok(mudo)
    })
}
#[cfg(not(windows))]
fn alternar_mic() -> Result<bool, String> { Err("solo en Windows".into()) }

/// Brillo de la pantalla del portatil por WMI (0..100); si llega `valor`, primero lo pone. None = sin control (monitor externo).
// shortcut: PowerShell tarda ~0,5 s por llamada; si se mueve mucho el control, pasar a WMI/COM directo.
#[tauri::command]
async fn brillo(valor: Option<u32>) -> Option<u32> {
    let ps = match valor {
        Some(n) => format!("Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods -EA Stop | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{{Timeout=0;Brightness=[byte]{}}} | Out-Null; ", n.min(100)),
        None => String::new(),
    } + "(Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness -EA Stop | Select-Object -First 1).CurrentBrightness";
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-Command", &ps]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = c.output().ok().filter(|o| o.status.success())?;
    String::from_utf8_lossy(&out.stdout).trim().parse().ok()
}

/// Cafeina: mientras esta encendida, ni la pantalla se apaga ni el equipo se suspende. Un hilo sostiene la peticion.
#[cfg(windows)]
fn cafeina_hilo(app: AppHandle) {
    use windows::Win32::System::Power::*;
    std::thread::spawn(move || unsafe {
        SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED);
        while app.state::<Control>().cafeina.load(Ordering::SeqCst) { std::thread::sleep(std::time::Duration::from_secs(1)); }
        SetThreadExecutionState(ES_CONTINUOUS);
    });
}
#[cfg(not(windows))]
fn cafeina_hilo(_app: AppHandle) {}

/// Lo que suena ahora en cualquier app que use los controles multimedia de Windows (Spotify, navegadores...).
/// `accion`: play | sig | ant. Devuelve [titulo, artista, sonando, app] o None si no suena nada.
#[tauri::command]
async fn medios(accion: Option<String>) -> Result<Option<(String, String, bool, String)>, String> {
    #[cfg(windows)]
    return con_com(move || {
        use windows::Media::Control::*;
        let Some(s) = sesion_medios_activa()? else { return Ok(None) };
        match accion.as_deref() {
            Some("play") => { s.TryTogglePlayPauseAsync()?.get()?; }
            Some("sig") => { s.TrySkipNextAsync()?.get()?; }
            Some("ant") => { s.TrySkipPreviousAsync()?.get()?; }
            _ => {}
        }
        let p = s.TryGetMediaPropertiesAsync()?.get()?;
        let sonando = s.GetPlaybackInfo()?.PlaybackStatus()? == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;
        Ok(Some((p.Title()?.to_string(), p.Artist()?.to_string(), sonando, s.SourceAppUserModelId()?.to_string())))
    });
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}
/// Por donde va la cancion: [segundos, duracion], o None si la app no lo cuenta (directos, algunas paginas).
#[tauri::command]
async fn medios_tiempo() -> Result<Option<(f64, f64)>, String> {
    #[cfg(windows)]
    return con_com(|| {
        use windows::Media::Control::*;
        let Some(s) = sesion_medios_activa()? else { return Ok(None) };
        let t = s.GetTimelineProperties()?;
        let (ini, fin) = (t.StartTime()?.Duration, t.EndTime()?.Duration);
        if fin <= ini { return Ok(None); }
        let mut p = t.Position()?.Duration - ini;
        // la app solo avisa de vez en cuando: si esta sonando, se suma lo que ha pasado desde su ultimo aviso
        if s.GetPlaybackInfo()?.PlaybackStatus()? == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
            let ahora = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| (d.as_nanos() / 100) as i64) + 116_444_736_000_000_000;
            let visto = t.LastUpdatedTime()?.UniversalTime;
            if visto > 0 { p += (ahora - visto).max(0); }
        }
        Ok(Some((p.clamp(0, fin - ini) as f64 / 1e7, (fin - ini) as f64 / 1e7)))
    });
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}
/// cara://<lo-que-sea> -> caratula de lo que suena ahora (la ruta solo sirve para que la pagina no use la cache).
fn caratula(origen: Option<&str>) -> Response<Vec<u8>> {
    let allow = match origen {
        Some("http://flor.localhost") => "http://flor.localhost",
        _ => "http://tauri.localhost",
    };
    #[cfg(windows)]
    let r = con_com(|| {
        use windows::Storage::Streams::*;
        let Some(s) = sesion_medios_activa()? else { return Ok((Vec::new(), String::new())) };
        let st = s.TryGetMediaPropertiesAsync()?.get()?.Thumbnail()?.OpenReadAsync()?.get()?;
        let n = st.Size()?.min(8 << 20) as u32;                 // una caratula no pasa de 8 MB
        let r = DataReader::CreateDataReader(&st.GetInputStreamAt(0)?)?;
        r.LoadAsync(n)?.get()?;
        let mut b = vec![0u8; n as usize];
        r.ReadBytes(&mut b)?;
        Ok((b, st.ContentType()?.to_string()))
    });
    #[cfg(not(windows))]
    let r: Result<(Vec<u8>, String), String> = Err(String::new());
    match r {
        Ok((b, t)) if !b.is_empty() => {
            let t = if t.starts_with("image/") { t } else { "image/png".into() };
            Response::builder()
                .header("Content-Type", t)
                .header("Cache-Control", "no-store")
                .header("Access-Control-Allow-Origin", allow)
                .body(b)
                .unwrap()
        }
        _ => Response::builder().status(404).header("Access-Control-Allow-Origin", allow).body(Vec::new()).unwrap(),
    }
}

// ---------- portapapeles con historial (RICES_MENUS.md 3.3, bloque C): `;` en el menu ----------
// Se vigila con GetClipboardSequenceNumber cada 600 ms (sin ventana de mensajes). Lo que un gestor de contrasenas marca
// como privado (ExcludeClipboardContentFromMonitorProcessing / CanIncludeInClipboardHistory = 0) NO se guarda.
// shortcut: historial solo en memoria (30 textos, 5 imagenes); nada se escribe a disco a proposito (puede haber datos privados).
struct Clip { id: u64, texto: Option<String>, dib: Option<Vec<u8>>, t: u64 }
struct Porta(Mutex<Vec<Clip>>);

#[cfg(windows)]
fn leer_portapapeles() -> Option<(Option<String>, Option<Vec<u8>>)> {
    use windows::{core::w, Win32::{Foundation::*, System::{DataExchange::*, Memory::*, Ole::*}}};
    unsafe {
        let mut abierto = false;
        for _ in 0..5 {                                        // otro programa puede tenerlo abierto un instante
            if OpenClipboard(None).is_ok() { abierto = true; break; }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        if !abierto { return None; }
        let leer = |f: u32| -> Option<Vec<u8>> {
            let h = GetClipboardData(f).ok()?;
            let g = HGLOBAL(h.0);
            let n = GlobalSize(g);
            if n == 0 || n > 64 << 20 { return None; }
            let p = GlobalLock(g) as *const u8;
            if p.is_null() { return None; }
            let v = std::slice::from_raw_parts(p, n).to_vec();
            let _ = GlobalUnlock(g);
            Some(v)
        };
        let privado = IsClipboardFormatAvailable(RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"))).is_ok()
            || leer(RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory"))).is_some_and(|v| v.get(..4) == Some(&[0, 0, 0, 0]));
        let r = if privado { None } else if let Some(b) = leer(CF_UNICODETEXT.0 as u32) {
            let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&c| c != 0).take(20_000).collect();
            let s = String::from_utf16_lossy(&u);
            (!s.trim().is_empty()).then_some((Some(s), None))
        } else {
            leer(CF_DIB.0 as u32).filter(|d| d.len() <= 40 << 20).map(|d| (None, Some(d)))
        };
        let _ = CloseClipboard();
        r
    }
}

#[cfg(windows)]
fn vigilar_portapapeles(app: AppHandle) {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    std::thread::spawn(move || {
        let mut visto = unsafe { GetClipboardSequenceNumber() };
        let mut id = 0u64;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(600));
            let n = unsafe { GetClipboardSequenceNumber() };
            if n == visto { continue; }
            visto = n;
            let Some((texto, dib)) = leer_portapapeles() else { continue };
            let st = app.state::<Porta>();
            let mut v = st.0.lock().unwrap();
            v.retain(|c| !(texto.is_some() && c.texto == texto) && !(dib.is_some() && c.dib == dib));   // repetido: sube arriba
            id += 1;
            v.insert(0, Clip { id, texto, dib, t: ahora_ms() });
            let mut imgs = 0;
            v.retain(|c| c.dib.is_none() || { imgs += 1; imgs <= 5 });
            v.truncate(30);
        }
    });
}

/// [id, texto (vacio si es imagen), es imagen, ms]
#[tauri::command]
fn portapapeles(app: AppHandle) -> Vec<(u64, String, bool, u64)> {
    app.state::<Porta>().0.lock().unwrap().iter()
        .map(|c| (c.id, c.texto.as_deref().map(|s| s.chars().take(300).collect()).unwrap_or_default(), c.dib.is_some(), c.t)).collect()
}
#[tauri::command]
fn borrar_portapapeles(app: AppHandle) {
    app.state::<Porta>().0.lock().unwrap().clear();
}

/// Pone en el portapapeles el elemento `id` (o el `texto`, p. ej. un emoji), cierra el menu y, si `pegar`, manda Ctrl+V
/// a la ventana que queda delante (la de antes de abrir el menu), como cliphist + wtype.
#[tauri::command]
async fn pegar(app: AppHandle, id: Option<u64>, texto: Option<String>, pegar: bool) -> Result<(), String> {
    let (t, d) = match id {
        Some(id) => {
            let st = app.state::<Porta>();
            let v = st.0.lock().unwrap();
            let c = v.iter().find(|c| c.id == id).ok_or("ya no esta en el historial")?;
            (c.texto.clone(), c.dib.clone())
        }
        None => (Some(texto.ok_or("nada que pegar")?), None),
    };
    cerrar_menu(app);
    #[cfg(windows)]
    unsafe {
        use windows::Win32::{Foundation::*, System::{DataExchange::*, Memory::*, Ole::*}, UI::Input::KeyboardAndMouse::*};
        let (fmt, bytes): (u32, Vec<u8>) = match (t, d) {
            (Some(s), _) => (CF_UNICODETEXT.0 as u32, s.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect()),
            (None, Some(d)) => (CF_DIB.0 as u32, d),
            _ => return Err("vacio".into()),
        };
        OpenClipboard(None).map_err(|e| e.message().to_string())?;
        let puesto = (|| -> windows::core::Result<()> {
            EmptyClipboard()?;
            let g = GlobalAlloc(GMEM_MOVEABLE, bytes.len())?;
            let p = GlobalLock(g) as *mut u8;
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
            let _ = GlobalUnlock(g);
            SetClipboardData(fmt, Some(HANDLE(g.0)))?;          // desde aqui el portapapeles es el dueno de la memoria
            Ok(())
        })();
        let _ = CloseClipboard();
        puesto.map_err(|e| e.message().to_string())?;
        if pegar {
            std::thread::sleep(std::time::Duration::from_millis(150));   // que el foco vuelva a la ventana de antes
            let tecla = |vk: VIRTUAL_KEY, arriba: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT {
                wVk: vk, dwFlags: if arriba { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, ..Default::default() } } };
            SendInput(&[tecla(VK_CONTROL, false), tecla(VK_V, false), tecla(VK_V, true), tecla(VK_CONTROL, true)], std::mem::size_of::<INPUT>() as i32);
        }
    }
    Ok(())
}

/// clip://<id> -> miniatura PNG (hasta 320 px de ancho) de una imagen del historial. DIB de 24/32 bits sin compresion.
fn clip_png(app: &AppHandle, uri_path: &str) -> Response<Vec<u8>> {
    let id: u64 = uri_path.trim_start_matches('/').parse().unwrap_or(0);
    let dib = app.state::<Porta>().0.lock().unwrap().iter().find(|c| c.id == id).and_then(|c| c.dib.clone());
    match dib.and_then(|d| dib_a_png(&d, 320)) {
        Some(b) => Response::builder().header("Content-Type", "image/png").header("Cache-Control", "max-age=600").body(b).unwrap(),
        None => Response::builder().status(404).body(Vec::new()).unwrap(),
    }
}
fn dib_a_png(d: &[u8], max_ancho: u32) -> Option<Vec<u8>> {
    let u32_ = |o: usize| d.get(o..o + 4).map(|b| u32::from_le_bytes(b.try_into().unwrap()));
    let (tam_cab, w, h) = (u32_(0)? as usize, u32_(4)? as i32, u32_(8)? as i32);
    let bpp = u16::from_le_bytes(d.get(14..16)?.try_into().ok()?) as usize;
    let comp = u32_(16)?;
    if !(bpp == 24 || bpp == 32) || !(comp == 0 || comp == 3) || w <= 0 || h == 0 || w > 16384 || h.abs() > 16384 { return None; }
    let (w, alto) = (w as usize, h.unsigned_abs() as usize);
    let ini = tam_cab + if comp == 3 && tam_cab == 40 { 12 } else { 0 };
    let paso = (w * bpp).div_ceil(32) * 4;
    if d.len() < ini + paso * alto { return None; }
    let k = (w as f64 / max_ancho as f64).max(1.0);
    let (nw, nh) = (((w as f64) / k) as usize, ((alto as f64) / k).max(1.0) as usize);
    let mut rgb = Vec::with_capacity(nw * nh * 3);
    for y in 0..nh {
        let sy = ((y as f64 * k) as usize).min(alto - 1);
        let fila = if h > 0 { alto - 1 - sy } else { sy };          // DIB normal = de abajo arriba
        for x in 0..nw {
            let o = ini + fila * paso + ((x as f64 * k) as usize).min(w - 1) * (bpp / 8);
            rgb.extend_from_slice(&[d[o + 2], d[o + 1], d[o]]);
        }
    }
    let mut out = Vec::new();
    {
        let mut e = png::Encoder::new(&mut out, nw as u32, nh as u32);
        e.set_color(png::ColorType::Rgb);
        e.set_depth(png::BitDepth::Eight);
        e.write_header().ok()?.write_image_data(&rgb).ok()?;
    }
    Some(out)
}

/// Milisegundos desde que se encendio el equipo (energia: "encendido hace...").
#[tauri::command]
fn encendido() -> u64 {
    #[cfg(windows)]
    return unsafe { windows::Win32::System::SystemInformation::GetTickCount64() };
    #[cfg(not(windows))]
    0
}

#[tauri::command]
fn historial(app: AppHandle) -> Vec<(String, String, u64)> {
    app.state::<Avisos>().historial.lock().unwrap().iter().rev().cloned().collect()
}
#[tauri::command]
fn borrar_historial(app: AppHandle) {
    let st = app.state::<Avisos>();
    let mut h = st.historial.lock().unwrap();
    h.clear();
    historial_guardar(&h);
}

/// Paleta `auto` del fondo activo (datos/paleta.json) para teñir el menu con el mismo color que los widgets.
#[tauri::command]
fn paleta_activa(app: AppHandle) -> Option<String> {
    let raiz = app.state::<Cfg>().raiz.lock().unwrap().clone()?;
    std::fs::read_to_string(raiz.join("datos").join("paleta.json")).ok()
}

// Los ajustes de widgets viven ahora en la seccion «widgets» del Studio (ui/studio.html); ui/ajustes.html y ui/estudio.html se retiraron a respaldos en F7.
/// Lee (`widgets` = None) o guarda los widgets/bordes/efectos de un proyecto 100 % en Rust nativo
/// (sin Python, con `rice.js` embebido en `flor_shell.exe`). Si se guarda el fondo puesto, lo recarga al instante.
#[tauri::command]
async fn ajustes(app: AppHandle, proyecto: Option<String>, widgets: Option<serde_json::Value>, tema: Option<bool>) -> Result<serde_json::Value, String> {
    if proyecto.as_deref().is_some_and(|p| !es_hijo(p)) {
        return Err("proyecto no valido".into());
    }
    let pd = proyectos_dir()?;
    let dd = datos_dir()?;
    let v = match (&proyecto, &widgets) {
        (Some(p), Some(w)) => {
            let (p_cl, w_cl, t_cl) = (p.clone(), w.clone(), tema.unwrap_or(false));
            tauri::async_runtime::spawn_blocking(move || ajustes_rust::guardar(&pd, &dd, &p_cl, &w_cl, t_cl))
                .await
                .map_err(|e| e.to_string())??
        }
        (p, _) => {
            let p_cl = p.clone();
            tauri::async_runtime::spawn_blocking(move || ajustes_rust::leer(&pd, &dd, p_cl.as_deref()))
                .await
                .map_err(|e| e.to_string())??
        }
    };
    let puesto = proyecto == activo(app.clone());
    let pide_auto = widgets.as_ref().and_then(|w| w.as_array())
        .is_some_and(|w| w.iter().any(|x| x["estilo"] == "auto" || x["tema"] == "auto"));
    if let (true, Some(p)) = (pide_auto, proyecto.clone()) {
        // estilo `auto` sin paleta: generarla (el CSS vivo de Vivaldi, solo si el fondo esta puesto)
        let _ = tauri::async_runtime::spawn_blocking(move || {
            if proyectos_dir().is_ok_and(|d| d.join(&p).join("datos").join("paleta.json").is_file()) { return; }
            if let (_, Some(img)) = proyecto_paleta_y_imagen(&p) {
                if let Ok(pal) = paleta_rust::extraer_paleta_imagen(&img, &p) {
                    let _ = paleta_escribir_y_exportar_nativo(&p, &pal, Some(&img), puesto);
                }
            }
        }).await;
    }
    if widgets.is_some() && puesto {
        refrescar(&app);
    }
    Ok(v)
}

/// Herramienta de paleta de colores (Vivaldi .zip/CSS, Windows Terminal, GlazeWM, CSS y el propio Studio):
/// corre rice_widgets\herramientas\paleta.py en local (--leer / --extraer / --guardar), sin localhost.
#[cfg(windows)]
fn proceso_vivaldi_ruta() -> Option<PathBuf> {
    use windows::core::{BOOL, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};
    unsafe extern "system" fn cb(hw: HWND, lparam: LPARAM) -> BOOL {
        let found = &mut *(lparam.0 as *mut Option<PathBuf>);
        if !IsWindowVisible(hw).as_bool() { return BOOL(1); }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hw, Some(&mut pid));
        if pid == 0 { return BOOL(1); }
        if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut buf = [0u16; 320];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
            let _ = CloseHandle(h);
            if ok {
                let ruta = String::from_utf16_lossy(&buf[..len as usize]);
                if ruta.to_ascii_lowercase().ends_with("\\vivaldi.exe") {
                    *found = Some(PathBuf::from(ruta));
                    return BOOL(0);
                }
            }
        }
        BOOL(1)
    }
    let mut found: Option<PathBuf> = None;
    unsafe { let _ = EnumWindows(Some(cb), LPARAM(&mut found as *mut Option<PathBuf> as isize)); }
    found
}
#[cfg(not(windows))]
fn proceso_vivaldi_ruta() -> Option<PathBuf> { None }

fn proceso_vivaldi_abierto() -> bool { proceso_vivaldi_ruta().is_some() }

fn proceso_vivaldi_existe() -> bool {
    if proceso_vivaldi_abierto() { return true; }
    #[cfg(windows)]
    {
        let mut c = Command::new("tasklist");
        c.args(["/FI", "IMAGENAME eq vivaldi.exe", "/NH"]);
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        if let Ok(out) = c.output() {
            return String::from_utf8_lossy(&out.stdout).to_ascii_lowercase().contains("vivaldi.exe");
        }
    }
    false
}

/// Encuentra todos los archivos `Preferences` de perfiles de Vivaldi (Default, Profile 1, Vivaldi Snapshot, etc.).
fn vivaldi_perfiles() -> Vec<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let ld = Path::new(&local);
    let mut out = Vec::new();
    let mut vistos = std::collections::HashSet::new();
    for base in [ld.join("Vivaldi").join("User Data"), ld.join("Vivaldi Snapshot").join("User Data")] {
        if !base.is_dir() { continue; }
        let mut orden = Vec::new();
        if let Ok(ls) = std::fs::read_to_string(base.join("Local State")) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(ls.trim_start_matches('\u{feff}')) {
                if let Some(lu) = v.get("profile").and_then(|p| p.get("last_used")).and_then(|s| s.as_str()) {
                    if !lu.is_empty() { orden.push(base.join(lu).join("Preferences")); }
                }
            }
        }
        orden.push(base.join("Default").join("Preferences"));
        if let Ok(rd) = std::fs::read_dir(&base) {
            let mut subs: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
            subs.sort();
            for s in subs {
                let pf = s.join("Preferences");
                if pf.is_file() { orden.push(pf); }
            }
        }
        for pf in orden {
            if pf.is_file() {
                let k = pf.to_string_lossy().to_ascii_lowercase();
                if vistos.insert(k) { out.push(pf); }
            }
        }
    }
    out
}

fn vivaldi_exe_ruta(previa: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = previa {
        if p.is_file() { return Some(p.to_path_buf()); }
    }
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let ld = Path::new(&local);
    for cand in [
        ld.join(r"Vivaldi\Application\vivaldi.exe"),
        PathBuf::from(r"C:\Program Files\Vivaldi\Application\vivaldi.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Vivaldi\Application\vivaldi.exe"),
        ld.join(r"Vivaldi Snapshot\Application\vivaldi.exe"),
    ] {
        if cand.is_file() { return Some(cand); }
    }
    None
}

const VIVALDI_ACTIVO_ID: &str = "250f9e79-28c0-5b46-921d-76ac7217411c";

fn vivaldi_base32_clave(img_low: &str) -> String {
    const ALF: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let fnv = |seed: u64| -> u64 {
        let mut h = seed;
        for b in img_low.as_bytes() {
            h ^= *b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        h
    };
    let mut bytes = [0u8; 20];
    bytes[0..8].copy_from_slice(&fnv(0xcbf29ce484222325).to_be_bytes());
    bytes[8..16].copy_from_slice(&fnv(0x84222325cbf29ce4).to_be_bytes());
    bytes[16..20].copy_from_slice(&fnv(0xaf63dc4c8601ec8c).to_be_bytes()[0..4]);
    let mut out = String::with_capacity(32);
    for chunk in bytes.chunks_exact(5) {
        let n = ((chunk[0] as u64) << 32) | ((chunk[1] as u64) << 24) | ((chunk[2] as u64) << 16) | ((chunk[3] as u64) << 8) | (chunk[4] as u64);
        for shift in (0..8).rev() {
            out.push(ALF[((n >> (shift * 5)) & 31) as usize] as char);
        }
    }
    out
}

fn respaldo_unico_rust(p: &Path) {
    if let Some(nom) = p.file_name().and_then(|n| n.to_str()) {
        let bak = p.with_file_name(format!("{nom}.antes-flor"));
        if p.is_file() && !bak.exists() {
            let _ = std::fs::copy(p, bak);
        }
    }
}

fn escribir_atomico(p: &Path, contenido: &str) -> std::io::Result<()> {
    let tmp = p.with_file_name(format!("{}.flor-tmp", p.file_name().and_then(|n| n.to_str()).unwrap_or("tmp")));
    std::fs::write(&tmp, contenido)?;
    if std::fs::rename(&tmp, p).is_err() {
        let _ = std::fs::remove_file(p);
        std::fs::rename(&tmp, p)?;
    }
    Ok(())
}

fn registrar_imagen_vivaldi_rust(pref_path: &Path, imagen: &Path) -> String {
    let Ok(abs) = imagen.canonicalize() else { return String::new() };
    let img_str = abs.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let ext = abs.extension().and_then(|e| e.to_str()).map(|s| format!(".{}", s.to_ascii_lowercase())).unwrap_or_default();
    if !matches!(ext.as_str(), ".png" | ".jpg" | ".jpeg" | ".webp") { return String::new(); }
    let Some(dir) = pref_path.parent() else { return String::new() };
    let fm_path = dir.join("file_mapping.json");
    let mut fm = if fm_path.is_file() {
        respaldo_unico_rust(&fm_path);
        std::fs::read_to_string(&fm_path).ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(s.trim_start_matches('\u{feff}')).ok())
            .unwrap_or_else(|| serde_json::json!({}))
    } else {
        serde_json::json!({})
    };
    if !fm.is_object() { fm = serde_json::json!({}); }
    let mappings = fm.as_object_mut().unwrap()
        .entry("mappings").or_insert_with(|| serde_json::json!({}));
    if !mappings.is_object() { *mappings = serde_json::json!({}); }
    let map_obj = mappings.as_object_mut().unwrap();
    let img_low = img_str.to_ascii_lowercase();
    for (k, v) in map_obj.iter() {
        if v.get("local_path").and_then(|s| s.as_str()).is_some_and(|p| p.eq_ignore_ascii_case(&img_low)) {
            return format!("chrome://vivaldi-data/local-image/{k}");
        }
    }
    let clave = format!("{}{}", vivaldi_base32_clave(&img_low), ext);
    map_obj.insert(clave.clone(), serde_json::json!({ "local_path": img_str }));
    if let Ok(txt) = serde_json::to_string_pretty(&fm) {
        let _ = escribir_atomico(&fm_path, &txt);
    }
    format!("chrome://vivaldi-data/local-image/{clave}")
}

fn cerrar_vivaldi_suave_rust() -> bool {
    #[cfg(windows)]
    {
        let mut c = Command::new("taskkill");
        c.args(["/IM", "vivaldi.exe"]);
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        let _ = c.output();
        let inicio = std::time::Instant::now();
        let mut forzado = false;
        while inicio.elapsed() < std::time::Duration::from_secs(7) {
            if !proceso_vivaldi_existe() {
                std::thread::sleep(std::time::Duration::from_millis(450));
                return true;
            }
            if !forzado && inicio.elapsed() > std::time::Duration::from_millis(4200) && !proceso_vivaldi_abierto() {
                // Todas las ventanas visibles cerraron; limpiar procesos auxiliares en segundo plano que retienen Preferences
                let mut cf = Command::new("taskkill");
                cf.args(["/F", "/IM", "vivaldi.exe"]);
                std::os::windows::process::CommandExt::creation_flags(&mut cf, 0x0800_0000);
                let _ = cf.output();
                forzado = true;
            }
            std::thread::sleep(std::time::Duration::from_millis(300));
        }
        return !proceso_vivaldi_existe();
    }
    #[cfg(not(windows))]
    { false }
}

fn vivaldi_hud_css_rust(p: &serde_json::Value, nombre: &str) -> String {
    let gs = |k: &str, d: &'static str| p.get(k).and_then(|v| v.as_str()).unwrap_or(d);
    let fondo = gs("fondo", "#10141f");
    let acento = gs("acento", "#9bb8ff");
    let acento2 = gs("acento2", "#d9a0e0");
    let claro = gs("claro", "#f2f4f8");
    let oscuro = gs("oscuro", "#0a0d14");
    let sup = p.get("roles").and_then(|r| r.get("superficie_alta")).and_then(|v| v.as_str()).unwrap_or(fondo);
    let sobre = p.get("roles").and_then(|r| r.get("sobre_primario")).and_then(|v| v.as_str()).unwrap_or(oscuro);
    let radio = p.get("vivaldi").and_then(|v| v.get("radius")).and_then(|v| v.as_i64()).unwrap_or(10).clamp(0, 14);
    format!(
        "/* Vivaldi CSS Mod — Flor de Noche ({nombre}) */\n:root, #browser {{\n  --fn-fondo: {fondo};\n  --fn-superficie: {sup};\n  --fn-acento: {acento};\n  --fn-acento2: {acento2};\n  --fn-claro: {claro};\n  --fn-oscuro: {oscuro};\n  --fn-sobre-acento: {sobre};\n  --fn-radio: {radio}px;\n}}\n#browser .UrlBar-AddressField {{\n  border-color: color-mix(in oklab, var(--fn-claro) 16%, transparent);\n  background-color: color-mix(in oklab, var(--fn-oscuro) 82%, var(--fn-fondo));\n}}\n#browser .UrlBar-AddressField:focus-within {{\n  border-color: var(--fn-acento);\n  box-shadow: 0 0 0 2px color-mix(in oklab, var(--fn-acento) 32%, transparent);\n}}\n"
    )
}

fn proyecto_paleta_y_imagen(proyecto: &str) -> (Option<serde_json::Value>, Option<PathBuf>) {
    let mut cands = Vec::new();
    if let Ok(dd) = datos_dir() { cands.push(dd.join("wallpapers").join(proyecto)); }
    if let Ok(pd) = proyectos_dir() { cands.push(pd.join(proyecto)); }
    let pal = cands.iter()
        .find_map(|d| std::fs::read_to_string(d.join("datos").join("paleta.json")).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s.trim_start_matches('\u{feff}')).ok());
    let img = ["original.jpg", "original_hd.png", "fondo_sin.jpg", "fondo_sin_orb.jpg", "miniatura.jpg"]
        .iter()
        .find_map(|f| cands.iter().map(|d| d.join(f)).find(|p| p.is_file()));
    (pal, img)
}

fn paleta_aplicar_vivaldi_nativo(proyecto: &str, reiniciar: bool) -> serde_json::Value {
    let (Some(p), img) = proyecto_paleta_y_imagen(proyecto) else {
        return serde_json::json!({ "ok": false, "msg": "Primero guarda o extrae una paleta para este proyecto." });
    };
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let css_dir = Path::new(&local).join("FlorDeNoche").join("vivaldi_css");
    let _ = std::fs::create_dir_all(&css_dir);
    let _ = std::fs::write(css_dir.join("vivaldi_hud.css"), vivaldi_hud_css_rust(&p, proyecto));

    let perfiles = vivaldi_perfiles();
    if perfiles.is_empty() {
        return serde_json::json!({ "ok": true, "aviso": true, "msg": "No se detectó ningún perfil de Vivaldi en este PC (CSS guardado en FlorDeNoche\\vivaldi_css)" });
    }
    let mut reabrir = false;
    let mut ruta_prev: Option<PathBuf> = None;
    if proceso_vivaldi_existe() {
        if reiniciar {
            ruta_prev = proceso_vivaldi_ruta();
            if !cerrar_vivaldi_suave_rust() {
                return serde_json::json!({ "ok": true, "aviso": true, "msg": "Vivaldi no terminó de cerrarse (¿diálogo de confirmación abierto?). Ciérralo y vuelve a pulsar Aplicar." });
            }
            reabrir = true;
        } else {
            return serde_json::json!({ "ok": true, "aviso": true, "msg": "Vivaldi está abierto: usa «Aplicar y reiniciar Vivaldi» o cierra Vivaldi y pulsa Aplicar" });
        }
    }

    let opc = p.get("vivaldi").and_then(|v| v.as_object());
    let radio = opc.and_then(|o| o.get("radius")).and_then(|v| v.as_i64()).unwrap_or(10).clamp(0, 14);
    let en_ventana = opc.and_then(|o| o.get("accentOnWindow")).and_then(|v| v.as_bool()).unwrap_or(true);
    let desde_pag = opc.and_then(|o| o.get("accentFromPage")).and_then(|v| v.as_bool()).unwrap_or(false);
    let transp = opc.and_then(|o| o.get("transparencyTabs")).and_then(|v| v.as_bool()).unwrap_or(true);
    let incluir_fondo = opc.and_then(|o| o.get("incluirFondo")).and_then(|v| v.as_bool()).unwrap_or(true);
    let gs = |k: &str, d: &str| p.get(k).and_then(|v| v.as_str()).unwrap_or(d).to_string();
    let fondo = gs("fondo", "#10141f");
    let claro = gs("claro", "#f2f4f8");
    let acento = gs("acento", "#9bb8ff");
    let acento2 = gs("acento2", "#d9a0e0");
    let oscuro = gs("oscuro", "#0a0d14");

    let mut con_bg = false;
    let mut n_perf = 0usize;
    let mut ultimo_err = String::new();
    for fp in &perfiles {
        respaldo_unico_rust(fp);
        let Ok(raw) = std::fs::read_to_string(fp) else { ultimo_err = "no pude leer Preferences".into(); continue; };
        let Ok(mut d) = serde_json::from_str::<serde_json::Value>(raw.trim_start_matches('\u{feff}')) else {
            ultimo_err = "Preferences de Vivaldi no es JSON válido".into();
            continue;
        };
        if !d.is_object() { continue; }
        let mut bg_url = String::new();
        if incluir_fondo {
            if let Some(im) = img.as_deref() {
                bg_url = registrar_imagen_vivaldi_rust(fp, im);
                if !bg_url.is_empty() { con_bg = true; }
            }
        }
        let viv_th = serde_json::json!({
            "version": 1,
            "engineVersion": 1,
            "id": VIVALDI_ACTIVO_ID,
            "name": format!("Flor de Noche ({proyecto})"),
            "url": "",
            "colorBg": fondo,
            "colorFg": claro,
            "colorAccentBg": acento,
            "colorHighlightBg": acento2,
            "colorWindowBg": oscuro,
            "accentOnWindow": en_ventana,
            "accentFromPage": desde_pag,
            "accentSaturationLimit": 0.85,
            "preferSystemAccent": false,
            "colorPosition": if en_ventana { "tabbar" } else { "unified" },
            "contrast": 0,
            "radius": radio,
            "alpha": if transp { 0.78 } else { 1.0 },
            "blur": if transp { 10 } else { 0 },
            "dimBlurred": false,
            "simpleScrollbar": false,
            "transparencyTabBar": transp,
            "transparencyTabs": transp,
            "backgroundImage": bg_url,
            "backgroundPosition": "stretch",
            "backgroundSource": "",
            "defaultBackground": ""
        });
        let root_obj = d.as_object_mut().unwrap();
        let viv_root = root_obj.entry("vivaldi").or_insert_with(|| serde_json::json!({}));
        if !viv_root.is_object() { *viv_root = serde_json::json!({}); }
        let viv_obj = viv_root.as_object_mut().unwrap();

        let th_root = viv_obj.entry("themes").or_insert_with(|| serde_json::json!({}));
        if !th_root.is_object() { *th_root = serde_json::json!({}); }
        let th_obj = th_root.as_object_mut().unwrap();
        let mut usr_list: Vec<serde_json::Value> = th_obj.get("user").and_then(|u| u.as_array()).cloned().unwrap_or_default()
            .into_iter()
            .filter(|t| !matches!(t.get("id").and_then(|s| s.as_str()), Some("flordenoche-activo") | Some(VIVALDI_ACTIVO_ID)))
            .collect();
        usr_list.push(viv_th);
        th_obj.insert("user".into(), serde_json::Value::Array(usr_list));
        th_obj.insert("current".into(), serde_json::Value::String(VIVALDI_ACTIVO_ID.into()));

        let theme_node = viv_obj.entry("theme").or_insert_with(|| serde_json::json!({}));
        if !theme_node.is_object() { *theme_node = serde_json::json!({}); }
        let sched = theme_node.as_object_mut().unwrap().entry("schedule").or_insert_with(|| serde_json::json!({}));
        if !sched.is_object() { *sched = serde_json::json!({}); }
        let sched_obj = sched.as_object_mut().unwrap();
        if sched_obj.get("enabled").is_some_and(|v| v.is_string()) {
            sched_obj.remove("enabled");
        }
        let o_s = sched_obj.entry("o_s").or_insert_with(|| serde_json::json!({}));
        if !o_s.is_object() { *o_s = serde_json::json!({}); }
        let os_obj = o_s.as_object_mut().unwrap();
        os_obj.insert("light".into(), serde_json::Value::String(VIVALDI_ACTIVO_ID.into()));
        os_obj.insert("dark".into(), serde_json::Value::String(VIVALDI_ACTIVO_ID.into()));
        if let Some(tl) = sched_obj.get_mut("timeline").and_then(|v| v.as_array_mut()) {
            for item in tl {
                if let Some(obj) = item.as_object_mut() {
                    if obj.contains_key("themeId") {
                        obj.insert("themeId".into(), serde_json::Value::String(VIVALDI_ACTIVO_ID.into()));
                    }
                }
            }
        }
        let app_node = viv_obj.entry("appearance").or_insert_with(|| serde_json::json!({}));
        if !app_node.is_object() { *app_node = serde_json::json!({}); }
        app_node.as_object_mut().unwrap().insert("css_ui_mods_directory".into(), serde_json::Value::String(css_dir.to_string_lossy().to_string()));

        match serde_json::to_string(&d).map_err(|e| e.to_string()).and_then(|s| escribir_atomico(fp, &s).map_err(|e| e.to_string())) {
            Ok(()) => n_perf += 1,
            Err(e) => ultimo_err = e,
        }
    }
    if n_perf == 0 {
        return serde_json::json!({ "ok": false, "msg": if ultimo_err.is_empty() { "No se pudo actualizar Preferences de Vivaldi".into() } else { ultimo_err } });
    }
    let suf_bg = if con_bg { " (con fondo)" } else { "" };
    let suf_p = if n_perf > 1 { format!(" ({n_perf} perfiles)") } else { String::new() };
    if reabrir {
        if let Some(exe) = vivaldi_exe_ruta(ruta_prev.as_deref()) {
            let mut c = Command::new(exe);
            #[cfg(windows)]
            std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0000_0008 | 0x0000_0200);
            let _ = c.spawn();
        }
        serde_json::json!({ "ok": true, "msg": format!("Tema aplicado en Vivaldi{suf_bg}{suf_p} y navegador reabierto") })
    } else {
        serde_json::json!({ "ok": true, "msg": format!("Tema aplicado directo en Vivaldi{suf_bg}{suf_p} (ábrelo para verlo)") })
    }
}

fn paleta_restaurar_vivaldi_nativo() -> serde_json::Value {
    let perfiles = vivaldi_perfiles();
    if perfiles.is_empty() {
        return serde_json::json!({ "ok": false, "msg": "No se detectó Vivaldi en este PC" });
    }
    if proceso_vivaldi_existe() {
        return serde_json::json!({ "ok": false, "msg": "Cierra Vivaldi primero para restaurar Preferences" });
    }
    let mut n_ok = 0usize;
    for fp in &perfiles {
        let bak = fp.with_file_name("Preferences.antes-flor");
        if bak.is_file() && restaurar::archivo(fp, &bak, str::to_string, restaurar::vivaldi).is_ok() {
            n_ok += 1;
        }
    }
    if n_ok > 0 {
        serde_json::json!({ "ok": true, "msg": format!("Restaurado desde .antes-flor ({n_ok} perfil{})", if n_ok > 1 { "es" } else { "" }) })
    } else {
        serde_json::json!({ "ok": false, "msg": "No había respaldo previo" })
    }
}

/// Mezcla dos colores `#rrggbb` (`t` = peso de `a`, 0..=1).
fn mezcla_hex_rust(a: &str, b: &str, t: f64) -> String {
    let parse = |h: &str| -> (f64, f64, f64) {
        if h.len() == 7 && h.starts_with('#') {
            let r = u8::from_str_radix(&h[1..3], 16).unwrap_or(16) as f64;
            let g = u8::from_str_radix(&h[3..5], 16).unwrap_or(20) as f64;
            let bl = u8::from_str_radix(&h[5..7], 16).unwrap_or(31) as f64;
            (r, g, bl)
        } else {
            (16.0, 20.0, 31.0)
        }
    };
    let (r1, g1, b1) = parse(a);
    let (r2, g2, b2) = parse(b);
    let t = t.clamp(0.0, 1.0);
    let ch = |x: f64, y: f64| -> u8 { (x * t + y * (1.0 - t)).round().clamp(0.0, 255.0) as u8 };
    format!("#{:02x}{:02x}{:02x}", ch(r1, r2), ch(g1, g2), ch(b1, b2))
}

/// Limpia comentarios JSONC (`//`, `/* */`) y comas colgantes fuera de cadenas para leer `settings.json` de VS Code sin corromper globs como `"**/*.pyc"`.
fn strip_jsonc_rust(txt: &str) -> String {
    let bytes = txt.as_bytes();
    let mut sin = String::with_capacity(txt.len());
    let mut i = 0;
    let mut en_str = false;
    while i < bytes.len() {
        if en_str {
            let ch = txt[i..].chars().next().unwrap();
            sin.push(ch);
            if ch == '\\' && i + 1 < bytes.len() {
                i += ch.len_utf8();
                let next = txt[i..].chars().next().unwrap();
                sin.push(next);
                i += next.len_utf8();
                continue;
            }
            if ch == '"' {
                en_str = false;
            }
            i += ch.len_utf8();
            continue;
        }
        if bytes[i] == b'"' {
            en_str = true;
            sin.push('"');
            i += 1;
            continue;
        }
        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'/' {
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        let ch = txt[i..].chars().next().unwrap();
        sin.push(ch);
        i += ch.len_utf8();
    }
    // Quitar comas colgantes antes de `}` o `]` fuera de cadenas
    let sb = sin.as_bytes();
    let mut out = String::with_capacity(sin.len());
    let mut j = 0;
    en_str = false;
    while j < sb.len() {
        if en_str {
            let ch = sin[j..].chars().next().unwrap();
            out.push(ch);
            if ch == '\\' && j + 1 < sb.len() {
                j += ch.len_utf8();
                let next = sin[j..].chars().next().unwrap();
                out.push(next);
                j += next.len_utf8();
                continue;
            }
            if ch == '"' { en_str = false; }
            j += ch.len_utf8();
            continue;
        }
        if sb[j] == b'"' {
            en_str = true;
            out.push('"');
            j += 1;
            continue;
        }
        if sb[j] == b',' {
            let mut k = j + 1;
            while k < sb.len() && sb[k].is_ascii_whitespace() { k += 1; }
            if k < sb.len() && (sb[k] == b'}' || sb[k] == b']') {
                j += 1;
                continue;
            }
        }
        let ch = sin[j..].chars().next().unwrap();
        out.push(ch);
        j += ch.len_utf8();
    }
    out
}

fn vscode_colores_rust(p: &serde_json::Value) -> serde_json::Value {
    let gs = |k: &str, d: &'static str| p.get(k).and_then(|v| v.as_str()).unwrap_or(d);
    let fondo = gs("fondo", "#10141f");
    let oscuro = gs("oscuro", "#0a0d14");
    let claro = gs("claro", "#f2f4f8");
    let acento = gs("acento", "#9bb8ff");
    let acento2 = gs("acento2", "#d9a0e0");
    let sup = p.get("roles").and_then(|r| r.get("superficie_alta")).and_then(|v| v.as_str())
        .map(String::from).unwrap_or_else(|| mezcla_hex_rust(fondo, "#ffffff", 0.92));
    let sobre = p.get("roles").and_then(|r| r.get("sobre_primario")).and_then(|v| v.as_str())
        .unwrap_or(oscuro).to_string();
    let tenue = p.get("rice").and_then(|r| r.get("tenue")).and_then(|v| v.as_str())
        .map(String::from).unwrap_or_else(|| mezcla_hex_rust(claro, fondo, 0.72));
    let borde = mezcla_hex_rust(claro, fondo, 0.14);
    let sel = mezcla_hex_rust(acento, fondo, 0.24);
    let hover = mezcla_hex_rust(claro, fondo, 0.08);
    let linea = mezcla_hex_rust(fondo, oscuro, 0.70);
    let btn_hov = mezcla_hex_rust(acento, "#ffffff", 0.85);
    let pares: [(&str, &str); 41] = [
        ("focusBorder", acento),
        ("foreground", claro),
        ("editor.background", oscuro),
        ("editor.foreground", claro),
        ("editor.selectionBackground", &sel),
        ("editor.lineHighlightBackground", &linea),
        ("editorCursor.foreground", acento),
        ("sideBar.background", fondo),
        ("sideBar.foreground", &tenue),
        ("sideBar.border", &borde),
        ("sideBarTitle.foreground", claro),
        ("activityBar.background", oscuro),
        ("activityBar.foreground", acento),
        ("activityBar.inactiveForeground", &tenue),
        ("activityBarBadge.background", acento),
        ("activityBarBadge.foreground", &sobre),
        ("titleBar.activeBackground", fondo),
        ("titleBar.activeForeground", claro),
        ("titleBar.inactiveBackground", oscuro),
        ("titleBar.border", &borde),
        ("statusBar.background", fondo),
        ("statusBar.foreground", &tenue),
        ("statusBar.border", &borde),
        ("tab.activeBackground", oscuro),
        ("tab.inactiveBackground", fondo),
        ("tab.activeForeground", claro),
        ("tab.activeBorderTop", acento),
        ("tab.border", &borde),
        ("editorGroupHeader.tabsBackground", fondo),
        ("panel.background", fondo),
        ("panel.border", &borde),
        ("panelTitle.activeBorder", acento),
        ("button.background", acento),
        ("button.foreground", &sobre),
        ("button.hoverBackground", &btn_hov),
        ("input.background", &sup),
        ("input.foreground", claro),
        ("input.border", &borde),
        ("list.activeSelectionBackground", &sel),
        ("list.activeSelectionForeground", claro),
        ("list.hoverBackground", &hover),
    ];
    let mut m = serde_json::Map::with_capacity(43);
    for (k, v) in pares {
        m.insert(k.into(), serde_json::Value::String(v.into()));
    }
    m.insert("badge.background".into(), serde_json::Value::String(acento2.into()));
    m.insert("badge.foreground".into(), serde_json::Value::String(sobre));
    serde_json::Value::Object(m)
}

fn ruta_settings_editor(app_id: &str) -> Option<(PathBuf, &'static str)> {
    let appdata = std::env::var("APPDATA").ok()?;
    let (carp, nom) = match app_id {
        "vscode" => ("Code", "VS Code"),
        "antigravity" => ("Antigravity", "Antigravity"),
        "cursor" => ("Cursor", "Cursor"),
        _ => return None,
    };
    Some((Path::new(&appdata).join(carp).join("User").join("settings.json"), nom))
}

fn paleta_aplicar_editor_nativo(proyecto: &str, app_id: &str) -> serde_json::Value {
    let Some((fp, nom)) = ruta_settings_editor(app_id) else {
        return serde_json::json!({ "ok": false, "msg": "editor no soportado" });
    };
    let (Some(p), _) = proyecto_paleta_y_imagen(proyecto) else {
        return serde_json::json!({ "ok": false, "msg": "Primero guarda o extrae una paleta para este proyecto." });
    };
    let user_dir = fp.parent();
    if !fp.is_file() && !user_dir.is_some_and(|d| d.is_dir()) {
        return serde_json::json!({ "ok": false, "msg": format!("{nom} no detectado en este PC") });
    }
    let mut doc = if fp.is_file() {
        respaldo_unico_rust(&fp);
        let Ok(raw) = std::fs::read_to_string(&fp) else {
            return serde_json::json!({ "ok": false, "msg": format!("No pude leer settings.json de {nom}") });
        };
        let limpio = strip_jsonc_rust(raw.trim_start_matches('\u{feff}'));
        match serde_json::from_str::<serde_json::Value>(&limpio) {
            Ok(v) if v.is_object() => v,
            Ok(_) => serde_json::json!({}),
            Err(e) => return serde_json::json!({ "ok": false, "msg": format!("settings.json de {nom} tiene un error de sintaxis: {e}") }),
        }
    } else {
        serde_json::json!({})
    };
    doc.as_object_mut().unwrap().insert("workbench.colorCustomizations".into(), vscode_colores_rust(&p));
    match serde_json::to_string_pretty(&doc).map_err(|e| e.to_string()).and_then(|s| escribir_atomico(&fp, &s).map_err(|e| e.to_string())) {
        Ok(()) => serde_json::json!({ "ok": true, "msg": format!("Aplicado directo a {nom} (se actualiza al instante)") }),
        Err(e) => serde_json::json!({ "ok": false, "msg": format!("No pude guardar settings.json de {nom}: {e}") }),
    }
}

fn paleta_restaurar_editor_nativo(app_id: &str) -> serde_json::Value {
    let Some((fp, nom)) = ruta_settings_editor(app_id) else {
        return serde_json::json!({ "ok": false, "msg": "editor no soportado" });
    };
    let bak = fp.with_file_name("settings.json.antes-flor");
    if bak.is_file() {
        return match restaurar::archivo(&fp, &bak, strip_jsonc_rust, |a, b| {
            let nuestras: Vec<String> = vscode_colores_rust(&serde_json::json!({})).as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default();
            restaurar::editor(a, b, &nuestras)
        }) {
            Ok(()) => serde_json::json!({ "ok": true, "msg": format!("Colores de {nom} como antes; tus demás cambios siguen") }),
            Err(e) => serde_json::json!({ "ok": false, "msg": e }),
        };
    }
    if fp.is_file() {
        if let Ok(raw) = std::fs::read_to_string(&fp) {
            let limpio = strip_jsonc_rust(raw.trim_start_matches('\u{feff}'));
            if let Ok(mut doc) = serde_json::from_str::<serde_json::Value>(&limpio) {
                if let Some(obj) = doc.as_object_mut() {
                    if obj.remove("workbench.colorCustomizations").is_some() {
                        if let Ok(s) = serde_json::to_string_pretty(&doc) {
                            if escribir_atomico(&fp, &s).is_ok() {
                                return serde_json::json!({ "ok": true, "msg": format!("Colores personalizados quitados de {nom}") });
                            }
                        }
                    }
                }
            }
        }
    }
    serde_json::json!({ "ok": false, "msg": format!("No había cambios previos en {nom}") })
}

fn paleta_destinos_proyecto(proyecto: &str) -> Vec<PathBuf> {
    let mut destinos = Vec::new();
    if let Ok(dd) = datos_dir() {
        let w = dd.join("wallpapers").join(proyecto);
        if w.is_dir() { destinos.push(w.join("datos")); }
    }
    if let Ok(pd) = proyectos_dir() {
        let p = pd.join(proyecto);
        if p.is_dir() { destinos.push(p.join("datos")); }
    }
    destinos
}

fn paleta_escribir_y_exportar_nativo(proyecto: &str, pal: &serde_json::Value, img: Option<&Path>, css_vivo: bool) -> Result<serde_json::Value, String> {
    let destinos = paleta_destinos_proyecto(proyecto);
    if destinos.is_empty() { return Err("No existe la carpeta del proyecto.".into()); }
    let txt = serde_json::to_string_pretty(pal).map_err(|e| e.to_string())?;
    let vsc_cols = vscode_colores_rust(pal);
    for d in &destinos {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        std::fs::write(d.join("paleta.json"), &txt).map_err(|e| e.to_string())?;
        paleta_rust::exportar_todos_archivos(pal, &d.join("export"), img, proyecto, VIVALDI_ACTIVO_ID, &vsc_cols);
    }
    // Actualizar vivaldi_hud.css vivo si ya existe la carpeta
    if let Some(css_dir) = flor("vivaldi_css").filter(|_| css_vivo) {
        if css_dir.is_dir() {
            let _ = std::fs::write(css_dir.join("vivaldi_hud.css"), vivaldi_hud_css_rust(pal, proyecto));
        }
    }
    Ok(paleta_leer_rapido(proyecto).unwrap_or_else(|| serde_json::json!({
        "existe": true, "proyecto": proyecto, "tiene_imagen": img.is_some(), "paleta": pal,
        "export": { "archivos": {} }, "apps": detectar_apps_paleta_rust()
    })))
}

fn paleta_extraer_nativo(proyecto: &str) -> Result<serde_json::Value, String> {
    let (_, img) = proyecto_paleta_y_imagen(proyecto);
    let Some(img_path) = img else {
        return Err("Este proyecto no tiene ilustración para extraer colores.".into());
    };
    let pal = paleta_rust::extraer_paleta_imagen(&img_path, proyecto)?;
    paleta_escribir_y_exportar_nativo(proyecto, &pal, Some(&img_path), true)
}

fn paleta_guardar_nativo(proyecto: &str, datos: &serde_json::Value) -> Result<serde_json::Value, String> {
    let hex = |k: &str, d: &'static str| -> String {
        let s = datos.get(k).and_then(|v| v.as_str()).unwrap_or(d).trim();
        if s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit()) { s.to_ascii_lowercase() } else { d.into() }
    };
    let fondo = hex("fondo", "#10141f");
    let acento = hex("acento", "#9bb8ff");
    let acento2 = hex("acento2", "#d9a0e0");
    let claro = hex("claro", "#f2f4f8");
    let oscuro = hex("oscuro", "#0a0d14");
    let viv = datos.get("vivaldi").cloned().unwrap_or_else(|| serde_json::json!({ "accentOnWindow": true, "transparencyTabs": true, "incluirFondo": true, "radius": 10 }));
    let pal = paleta_rust::construir_paleta_manual(&fondo, &acento, &acento2, &claro, &oscuro, proyecto, Some(viv));
    let (_, img) = proyecto_paleta_y_imagen(proyecto);
    paleta_escribir_y_exportar_nativo(proyecto, &pal, img.as_deref(), true)
}

fn paleta_aplicar_lista_nativo(proyecto: &str, lista: &[&str], reiniciar_vivaldi: bool) -> serde_json::Map<String, serde_json::Value> {
    let mut resultados = serde_json::Map::new();
    let (pal_opt, img) = proyecto_paleta_y_imagen(proyecto);
    let pal = match pal_opt {
        Some(p) => p,
        None => match paleta_extraer_nativo(proyecto).ok().and_then(|v| v.get("paleta").cloned()) {
            Some(p) => p,
            None => {
                for a in lista {
                    resultados.insert((*a).into(), serde_json::json!({ "ok": false, "msg": "Primero guarda o extrae una paleta para este proyecto." }));
                }
                return resultados;
            }
        }
    };
    let destinos = paleta_destinos_proyecto(proyecto);
    let exp_dir = destinos.first().map(|d| d.join("export")).unwrap_or_else(|| std::env::temp_dir().join("wps_export"));
    paleta_rust::exportar_todos_archivos(&pal, &exp_dir, img.as_deref(), proyecto, VIVALDI_ACTIVO_ID, &vscode_colores_rust(&pal));
    for &app in lista {
        let r = match app {
            "vivaldi" => paleta_aplicar_vivaldi_nativo(proyecto, reiniciar_vivaldi),
            "vscode" | "antigravity" | "cursor" => paleta_aplicar_editor_nativo(proyecto, app),
            "terminal" => paleta_rust::aplicar_terminal_nativo(&pal, strip_jsonc_rust),
            "obsidian" => paleta_rust::aplicar_obsidian_nativo(&pal, proyecto),
            "glazewm" | "discord" | "spicetify" => paleta_rust::aplicar_otra_app_nativo(app, &pal, &exp_dir),
            _ => serde_json::json!({ "ok": false, "msg": format!("app no soportada: {app}") }),
        };
        resultados.insert(app.into(), r);
    }
    resultados
}

fn paleta_restaurar_lista_nativo(lista: &[&str]) -> serde_json::Map<String, serde_json::Value> {
    let mut resultados = serde_json::Map::new();
    for &app in lista {
        let r = match app {
            "vivaldi" => paleta_restaurar_vivaldi_nativo(),
            "vscode" | "antigravity" | "cursor" => paleta_restaurar_editor_nativo(app),
            "terminal" => paleta_rust::restaurar_terminal_nativo(strip_jsonc_rust),
            "obsidian" => paleta_rust::restaurar_obsidian_nativo(),
            "glazewm" => paleta_rust::restaurar_glazewm_nativo(),
            _ => serde_json::json!({ "ok": false, "msg": format!("Sin respaldo previo en {app}") }),
        };
        resultados.insert(app.into(), r);
    }
    resultados
}

fn detectar_apps_paleta_rust() -> serde_json::Value {
    let appdata = std::env::var("APPDATA").unwrap_or_default();
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    let ad = Path::new(&appdata);
    let ld = Path::new(&local);
    let hm = Path::new(&home);

    // Windows Terminal
    let mut wt_path: Option<PathBuf> = None;
    if let Ok(rd) = std::fs::read_dir(ld.join("Packages")) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with("Microsoft.WindowsTerminal_") {
                let cand = e.path().join("LocalState").join("settings.json");
                if cand.is_file() { wt_path = Some(cand); break; }
            }
        }
    }
    if wt_path.is_none() {
        let c = ld.join("Microsoft").join("Windows Terminal").join("settings.json");
        if c.is_file() { wt_path = Some(c); }
    }
    let wt_res = wt_path.as_ref().is_some_and(|p| p.with_file_name("settings.json.antes-flor").is_file());

    // GlazeWM
    let gwm = [hm.join(".glzr").join("glazewm").join("config.yaml"), ad.join("glzr.io").join("glazewm").join("config.yaml")]
        .into_iter().find(|p| p.is_file());
    let gwm_res = gwm.as_ref().is_some_and(|p| p.with_file_name("config.yaml.antes-flor").is_file());

    // Editores (VS Code, Antigravity, Cursor)
    let chk_ed = |carp: &str| {
        let s = ad.join(carp).join("User").join("settings.json");
        let det = s.is_file() || s.parent().is_some_and(|p| p.is_dir());
        let resp = s.with_file_name("settings.json.antes-flor").is_file();
        serde_json::json!({ "detectada": det, "respaldo": resp })
    };
    let agy_s = ad.join("Antigravity").join("User").join("settings.json");
    let agy_det = agy_s.is_file();

    // Obsidian vaults
    let mut obs_vaults = 0usize;
    let obs_json = ad.join("obsidian").join("obsidian.json");
    if let Ok(txt) = std::fs::read_to_string(&obs_json) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
            if let Some(obj) = v.get("vaults").and_then(|x| x.as_object()) {
                for (_, item) in obj {
                    if let Some(p) = item.get("path").and_then(|x| x.as_str()) {
                        if Path::new(p).is_dir() { obs_vaults += 1; }
                    }
                }
            }
        }
    }

    // Vivaldi (cualquier perfil: Default, Profile 1, Vivaldi Snapshot...)
    let viv_perfs = vivaldi_perfiles();
    let viv_det = !viv_perfs.is_empty();
    let viv_res = viv_perfs.iter().any(|p| p.with_file_name("Preferences.antes-flor").is_file());
    let viv_open = viv_det && proceso_vivaldi_existe();

    // Discord (Vencord) & Spicetify
    let disc_det = [ad.join("Vencord").join("themes"), ad.join("Vesktop").join("themes")].iter().any(|p| p.is_dir());
    let spic_det = ad.join("spicetify").join("config-xpui.ini").is_file();

    serde_json::json!({
        "terminal":    { "detectada": wt_path.is_some(), "respaldo": wt_res },
        "glazewm":     { "detectada": gwm.is_some(),     "respaldo": gwm_res },
        "vscode":      chk_ed("Code"),
        "antigravity": { "detectada": agy_det,           "respaldo": agy_s.with_file_name("settings.json.antes-flor").is_file() },
        "cursor":      chk_ed("Cursor"),
        "obsidian":    { "detectada": obs_vaults > 0,    "vaults": obs_vaults, "respaldo": false },
        "vivaldi":     { "detectada": viv_det,           "abierta": viv_open,  "respaldo": viv_res },
        "discord":     { "detectada": disc_det,          "respaldo": false },
        "spicetify":   { "detectada": spic_det,          "respaldo": false },
    })
}

/// Lectura ultrarrápida (<15 ms) de paleta guardada sin lanzar Python; si aún no existe paleta.json devuelve una paleta por defecto.
fn paleta_leer_rapido(proyecto: &str) -> Option<serde_json::Value> {
    let mut cands = Vec::new();
    if let Ok(dd) = datos_dir() { cands.push(dd.join("wallpapers").join(proyecto)); }
    if let Ok(pd) = proyectos_dir() { cands.push(pd.join(proyecto)); }
    let tiene_img = ["original.jpg", "original_hd.png", "fondo_sin.jpg", "fondo_sin_orb.jpg", "miniatura.jpg"]
        .iter().any(|f| cands.iter().any(|d| d.join(f).is_file()));
    let Some(base) = cands.iter().find(|d| d.join("datos").join("paleta.json").is_file()) else {
        let p_def = serde_json::json!({
            "fondo": "#10141f", "acento": "#9bb8ff", "acento2": "#d9a0e0", "claro": "#f2f4f8", "oscuro": "#0a0d14",
            "origen": proyecto,
            "vivaldi": { "accentOnWindow": true, "transparencyTabs": true, "incluirFondo": true, "radius": 10 }
        });
        return Some(serde_json::json!({
            "existe": false,
            "proyecto": proyecto,
            "tiene_imagen": tiene_img,
            "paleta": p_def,
            "export": { "archivos": { "vivaldi_hud.css": vivaldi_hud_css_rust(&p_def, proyecto) } },
            "apps": detectar_apps_paleta_rust(),
        }));
    };
    let pal_txt = std::fs::read_to_string(base.join("datos").join("paleta.json")).ok()?;
    let paleta: serde_json::Value = serde_json::from_str(pal_txt.trim_start_matches('\u{feff}')).ok()?;
    let mut archivos = serde_json::Map::new();
    let exp_dir = base.join("datos").join("export");
    if exp_dir.is_dir() {
        for nom in [
            "vivaldi_tema.json", "vivaldi_hud.css", "vscode_tema.json", "obsidian_paleta.css",
            "firefox_zen_userChrome.css", "spicetify_color.ini", "discord_vencord.theme.css",
            "windows_terminal_esquema.json", "glazewm_colores.yaml", "paleta.css",
        ] {
            if let Ok(txt) = std::fs::read_to_string(exp_dir.join(nom)) {
                archivos.insert(nom.to_string(), serde_json::Value::String(txt));
            }
        }
    }
    Some(serde_json::json!({
        "existe": true,
        "proyecto": proyecto,
        "tiene_imagen": tiene_img,
        "paleta": paleta,
        "export": { "archivos": archivos },
        "apps": detectar_apps_paleta_rust(),
    }))
}

fn paleta_auto_ruta() -> Option<PathBuf> { flor("paleta_auto.json") }

#[tauri::command]
fn paleta_auto_leer() -> serde_json::Value {
    paleta_auto_ruta()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({ "activa": false, "apps": "" }))
}

#[tauri::command]
fn paleta_auto_guardar(activa: bool, apps: String) -> Result<(), String> {
    let r = paleta_auto_ruta().ok_or("sin ruta local")?;
    if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
    let apps_ok: String = apps.chars().filter(|c| c.is_ascii_lowercase() || *c == ',').collect();
    let body = serde_json::json!({ "activa": activa, "apps": apps_ok }).to_string();
    std::fs::write(r, body).map_err(|e| e.to_string())
}

fn paleta_auto_aplicar_bg(nombre: &str) {
    let cfg = paleta_auto_leer();
    if !cfg.get("activa").and_then(|v| v.as_bool()).unwrap_or(false) { return; }
    let apps = cfg.get("apps").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if apps.is_empty() || !es_hijo(nombre) { return; }
    let proy = nombre.to_string();
    std::thread::spawn(move || {
        let lista: Vec<&str> = apps.split(',').map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
        if !lista.is_empty() {
            let _ = paleta_aplicar_lista_nativo(&proy, &lista, false);
        }
    });
}

#[tauri::command]
async fn paleta_herramienta(
    app: AppHandle,
    accion: String,
    proyecto: String,
    datos: Option<serde_json::Value>,
    apps: Option<String>,
    reiniciar_vivaldi: Option<bool>,
) -> Result<serde_json::Value, String> {
    if accion != "restaurar" && !es_hijo(&proyecto) {
        return Err("proyecto no valido".into());
    }
    match accion.as_str() {
        "leer" => paleta_leer_rapido(&proyecto).ok_or_else(|| "no pude leer la paleta".into()),
        "extraer" => {
            let proy_cl = proyecto.clone();
            let v = tauri::async_runtime::spawn_blocking(move || paleta_extraer_nativo(&proy_cl))
                .await.map_err(|e| e.to_string())??;
            if Some(proyecto) == activo(app.clone()) {
                actualizar_tema_ventanas(&app);
                refrescar(&app);
            }
            Ok(v)
        }
        "guardar" => {
            let proy_cl = proyecto.clone();
            let dat = datos.unwrap_or_else(|| serde_json::json!({}));
            let v = tauri::async_runtime::spawn_blocking(move || paleta_guardar_nativo(&proy_cl, &dat))
                .await.map_err(|e| e.to_string())??;
            if Some(proyecto) == activo(app.clone()) {
                actualizar_tema_ventanas(&app);
                refrescar(&app);
            }
            Ok(v)
        }
        "aplicar" => {
            let proy_cl = proyecto.clone();
            let apps_s = apps.unwrap_or_else(|| "vivaldi,vscode".into());
            let rein = reiniciar_vivaldi == Some(true);
            let res = tauri::async_runtime::spawn_blocking(move || {
                let lista: Vec<&str> = apps_s.split(',').map(|s| s.trim())
                    .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_lowercase()))
                    .collect();
                let res = paleta_aplicar_lista_nativo(&proy_cl, &lista, rein);
                serde_json::json!({ "ok": true, "resultados": res, "apps": detectar_apps_paleta_rust() })
            }).await.map_err(|e| e.to_string())?;
            Ok(res)
        }
        "restaurar" => {
            let apps_s = apps.unwrap_or_else(|| "vivaldi,vscode,terminal,obsidian".into());
            let res = tauri::async_runtime::spawn_blocking(move || {
                let lista: Vec<&str> = apps_s.split(',').map(|s| s.trim())
                    .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_lowercase()))
                    .collect();
                let res = paleta_restaurar_lista_nativo(&lista);
                serde_json::json!({ "ok": true, "resultados": res, "apps": detectar_apps_paleta_rust() })
            }).await.map_err(|e| e.to_string())?;
            Ok(res)
        }
        _ => Err("accion de paleta desconocida".into()),
    }
}

/// Lee o ajusta los parámetros estéticos de animación (paralaje y capas: visible, intensidad, velocidad, forma, ritmo)
/// en escena.json (OneDrive + copia viva), sin tocar jamás texturas ni zonas. Respaldo único escena.json.antes-anim.
#[tauri::command]
fn escena_anim(app: AppHandle, proyecto: Option<String>, cambios: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    let act = activo(app.clone());
    let lista = proyectos().unwrap_or_default();
    let nom = match proyecto {
        Some(p) if !p.is_empty() => {
            if !es_hijo(&p) { return Err("proyecto no valido".into()); }
            p
        }
        _ => act.clone().or_else(|| lista.first().cloned()).ok_or("no hay proyectos")?,
    };
    let proy_dir = proyectos_dir()?.join(&nom);
    let viva_dir = datos_dir()?.join("wallpapers").join(&nom);
    let mut dirs = Vec::new();
    if proy_dir.join("escena.json").is_file() { dirs.push(proy_dir); }
    if viva_dir.join("escena.json").is_file() { dirs.push(viva_dir); }
    if dirs.is_empty() { return Err("ese proyecto no tiene escena.json".into()); }

    if let Some(c) = cambios {
        for d in &dirs {
            let fp = d.join("escena.json");
            let bak = d.join("escena.json.antes-anim");
            if !bak.exists() { let _ = std::fs::copy(&fp, &bak); }
            let txt = std::fs::read_to_string(&fp).map_err(|e| e.to_string())?;
            let mut esc: serde_json::Value = serde_json::from_str(&txt).map_err(|e| e.to_string())?;
            if let Some(par) = c.get("paralaje").and_then(|v| v.as_f64()) {
                esc["paralaje"] = serde_json::json!((par.clamp(0.0, 5.0) * 100.0).round() / 100.0);
            }
            if let Some(rend) = c.get("rendimiento").and_then(|v| v.as_object()) {
                let mut cur = esc.get("rendimiento").and_then(|v| v.as_object()).cloned().unwrap_or_default();
                if let Some(fps) = rend.get("fpsMax").and_then(|v| v.as_u64()) {
                    cur.insert("fpsMax".into(), serde_json::json!(fps.min(120)));
                }
                if let Some(escala) = rend.get("escala").and_then(|v| v.as_f64()) {
                    cur.insert("escala".into(), serde_json::json!((escala.clamp(0.5, 1.0) * 100.0).round() / 100.0));
                }
                if let Some(modo) = rend.get("modo").and_then(|v| v.as_str()) {
                    if matches!(modo, "auto" | "normal" | "ahorro" | "juego") {
                        cur.insert("modo".into(), serde_json::json!(modo));
                    }
                }
                if let Some(ah) = rend.get("ahorroBateria").and_then(|v| v.as_bool()) {
                    cur.insert("ahorroBateria".into(), serde_json::json!(ah));
                }
                esc["rendimiento"] = serde_json::Value::Object(cur);
            }
            if let Some(vis) = c.get("visual").and_then(|v| v.as_object()) {
                let mut cur = esc.get("visual").and_then(|v| v.as_object()).cloned().unwrap_or_default();
                for k in ["bloom", "rimLight", "contraste", "nitidez", "desenfoqueFondo", "vineta", "grano"] {
                    if let Some(val) = vis.get(k).and_then(|v| v.as_f64()) {
                        cur.insert(k.into(), serde_json::json!((val.clamp(0.0, 1.0) * 1000.0).round() / 1000.0));
                    }
                }
                if let Some(val) = vis.get("calidez").and_then(|v| v.as_f64()) {
                    cur.insert("calidez".into(), serde_json::json!((val.clamp(-1.0, 1.0) * 1000.0).round() / 1000.0));
                }
                esc["visual"] = serde_json::Value::Object(cur);
            }
            if let (Some(arr_c), Some(arr_e)) = (c.get("capas").and_then(|v| v.as_array()), esc.get_mut("capas").and_then(|v| v.as_array_mut())) {
                // Primero eliminar capas extra marcadas con eliminar: true (nunca borra capas con zona pintada)
                arr_e.retain(|x| {
                    let Some(id) = x.get("id").and_then(|v| v.as_str()) else { return true; };
                    let es_extra = x.get("extra").and_then(|v| v.as_bool()).unwrap_or(false)
                        || x.get("zona").and_then(|v| v.as_str()).map(|s| s.is_empty()).unwrap_or(true);
                    let pedir_borrar = arr_c.iter().any(|it| {
                        it.get("id").and_then(|v| v.as_str()) == Some(id)
                            && it.get("eliminar").and_then(|v| v.as_bool()).unwrap_or(false)
                    });
                    !(es_extra && pedir_borrar)
                });
                for item in arr_c {
                    let Some(id) = item.get("id").and_then(|v| v.as_str()) else { continue };
                    if item.get("eliminar").and_then(|v| v.as_bool()).unwrap_or(false) { continue; }
                    if let Some(dst) = arr_e.iter_mut().find(|x| x.get("id").and_then(|v| v.as_str()) == Some(id)) {
                        if let Some(vis) = item.get("visible").and_then(|v| v.as_bool()) {
                            dst["visible"] = serde_json::json!(vis);
                        }
                        if let Some(int) = item.get("intensidad").and_then(|v| v.as_f64()) {
                            dst["intensidad"] = serde_json::json!((int.clamp(0.0, 2.5) * 1000.0).round() / 1000.0);
                        }
                        if let Some(vel) = item.get("velocidad").and_then(|v| v.as_f64()) {
                            dst["velocidad"] = serde_json::json!((vel.clamp(0.05, 3.0) * 1000.0).round() / 1000.0);
                        }
                        if let Some(forma) = item.get("forma").and_then(|v| v.as_str()) {
                            if matches!(forma, "hoja" | "elipse" | "petalo" | "pluma" | "cristal" | "estrella" | "rosa" | "loto" | "flor" | "arce" | "ginkgo" | "diente") {
                                dst["forma"] = serde_json::json!(forma);
                            }
                        }
                        if let Some(ritmo) = item.get("ritmo").and_then(|v| v.as_str()) {
                            if matches!(ritmo, "suave" | "vela" | "neon") {
                                dst["ritmo"] = serde_json::json!(ritmo);
                            }
                        }
                    } else if arr_e.len() < 32 {
                        // Nueva capa de efecto 2D añadida desde Studio -> Animación (funciona con zona completa automática)
                        let tipo = item.get("tipo").and_then(|v| v.as_str()).unwrap_or("");
                        let valido = matches!(
                            tipo,
                            "petalos" | "brasas" | "mariposas" | "aurora" | "haces" | "ondas"
                            | "nieve" | "lluvia" | "polvo" | "bokeh" | "destellos"
                            | "luciernagas" | "fugaces" | "burbujas"
                        );
                        if valido && id.len() <= 48 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
                            let vis = item.get("visible").and_then(|v| v.as_bool()).unwrap_or(true);
                            let int = (item.get("intensidad").and_then(|v| v.as_f64()).unwrap_or(0.65).clamp(0.0, 2.5) * 1000.0).round() / 1000.0;
                            let vel = (item.get("velocidad").and_then(|v| v.as_f64()).unwrap_or(0.55).clamp(0.05, 3.0) * 1000.0).round() / 1000.0;
                            let mut nueva = serde_json::json!({
                                "id": id,
                                "tipo": tipo,
                                "visible": vis,
                                "intensidad": int,
                                "velocidad": vel,
                                "extra": true
                            });
                            if tipo == "petalos" {
                                if let Some(forma) = item.get("forma").and_then(|v| v.as_str()) {
                                    if matches!(forma, "hoja" | "elipse" | "petalo" | "pluma" | "cristal" | "estrella" | "rosa" | "loto" | "flor" | "arce" | "ginkgo" | "diente") {
                                        nueva["forma"] = serde_json::json!(forma);
                                    }
                                }
                            }
                            arr_e.push(nueva);
                        }
                    }
                }
            }
            let out = serde_json::to_string_pretty(&esc).map_err(|e| e.to_string())?;
            std::fs::write(&fp, out.as_bytes()).map_err(|e| e.to_string())?;
        }
        if Some(nom.clone()) == act {
            refrescar(&app);
        }
    }

    let txt = std::fs::read_to_string(dirs[0].join("escena.json")).map_err(|e| e.to_string())?;
    let esc: serde_json::Value = serde_json::from_str(&txt).map_err(|e| e.to_string())?;
    let paralaje = esc.get("paralaje").and_then(|v| v.as_f64()).unwrap_or(1.0);
    let capas: Vec<serde_json::Value> = esc.get("capas").and_then(|v| v.as_array()).map(|arr| {
        arr.iter().map(|c| serde_json::json!({
            "id": c.get("id").and_then(|v| v.as_str()).unwrap_or(""),
            "tipo": c.get("tipo").and_then(|v| v.as_str()).unwrap_or(""),
            "visible": c.get("visible").and_then(|v| v.as_bool()).unwrap_or(true),
            "intensidad": c.get("intensidad").and_then(|v| v.as_f64()).unwrap_or(0.5),
            "velocidad": c.get("velocidad").and_then(|v| v.as_f64()).unwrap_or(0.5),
            "forma": c.get("forma").and_then(|v| v.as_str()),
            "ritmo": c.get("ritmo").and_then(|v| v.as_str()),
            "extra": c.get("extra").and_then(|v| v.as_bool()).unwrap_or(false),
        })).collect()
    }).unwrap_or_default();
    let rendimiento = esc.get("rendimiento").cloned().unwrap_or_else(|| serde_json::json!({
        "fpsMax": 60, "escala": 1.0, "modo": "auto", "ahorroBateria": true
    }));
    let visual = esc.get("visual").cloned().unwrap_or_else(|| serde_json::json!({
        "bloom": 0.0, "rimLight": 0.0, "contraste": 0.0, "nitidez": 0.0,
        "desenfoqueFondo": 0.0, "vineta": 0.0, "calidez": 0.0, "grano": 0.0
    }));
    Ok(serde_json::json!({
        "proyecto": nom, "activo": act, "proyectos": lista, "paralaje": paralaje,
        "capas": capas, "rendimiento": rendimiento, "visual": visual
    }))
}

/// Abre en el Explorador la carpeta datos\export del proyecto (seleccionando vivaldi_tema.zip si existe).
#[tauri::command]
fn abrir_carpeta_export(proyecto: String) -> Result<(), String> {
    if !es_hijo(&proyecto) {
        return Err("proyecto no valido".into());
    }
    let viva = datos_dir()?.join("wallpapers").join(&proyecto).join("datos").join("export");
    let proy = proyectos_dir()?.join(&proyecto).join("datos").join("export");
    let exp = if viva.join("vivaldi_tema.zip").is_file() {
        viva
    } else if proy.join("vivaldi_tema.zip").is_file() {
        proy
    } else if viva.is_dir() {
        viva
    } else if proy.is_dir() {
        proy
    } else {
        return Err("Aún no se exportó ninguna paleta para este proyecto.".into());
    };
    let zip = exp.join("vivaldi_tema.zip");
    let mut c = Command::new("explorer.exe");
    if zip.is_file() {
        c.arg(format!("/select,{}", zip.to_string_lossy()));
    } else {
        c.arg(&exp);
    }
    c.spawn().map_err(|e| format!("no pude abrir el explorador: {e}"))?;
    Ok(())
}

// async por lo mismo: poner, estudio y barra crean ventanas
#[tauri::command]
async fn control(app: AppHandle, accion: String) -> Result<(), String> {
    let c = app.state::<Control>();
    match accion.as_str() {
        "pausa" => {
            let p = !c.pausa.fetch_xor(true, Ordering::SeqCst);
            mandar_modo(&app);
            avisar(&app, if p { "Fondo en pausa" } else { "Fondo en marcha" }, "", 1000);
        }
        "ahorro" => {
            let a = !c.ahorro.fetch_xor(true, Ordering::SeqCst);
            mandar_modo(&app);
            avisar(&app, if a { "Modo ahorro" } else { "Modo normal" }, "", 1000);
        }
        "recargar" => refrescar(&app),
        "poner" => { let _ = poner(&app).join(); }
        "quitar" => { if let Some(w) = app.get_webview_window("wp") { let _ = w.close(); } }
        "estudio" => abrir_studio(&app, "inicio"),
        "crear" => abrir_studio(&app, "crear"),
        "etiquetas" => abrir_studio(&app, "etiquetar"),
        "etiquetas_ventana" => abrir_etiquetas(&app),
        "animacion" => abrir_studio(&app, "animacion"),
        "paleta" => abrir_studio(&app, "paleta"),
        "biblioteca" => abrir_miniapp_interno(&app, "biblioteca"),
        "herramientas" | "apps" => abrir_studio(&app, "apps"),
        "ajustes" => abrir_studio(&app, "widgets"),
        "captura_region" => { let _ = capturar_pantalla(app.clone(), "region".into(), None).await?; }
        "captura_completa" => { let _ = capturar_pantalla(app.clone(), "completa".into(), None).await?; }
        "cuentagotas" => { let _ = capturar_pantalla(app.clone(), "color".into(), None).await?; }
        "barra_tareas_alternar" => {
            let mut cur = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
            cur.modo = if cur.modo == "normal" { "transparente".into() } else { "normal".into() };
            let _ = barra_tareas_guardar(app.clone(), cur.to_json(), None).await?;
            avisar(&app, if cur.modo == "normal" { "Barra de tareas: normal" } else { "Barra de tareas: transparente" }, "", 1000);
        }
        "barra" => { let _ = alternar_barra(&app).join(); }
        "solo_fondo" => alternar_solo_fondo(&app),
        "mascota" => alternar_mascota(&app),
        "cafeina" => {
            let on = !c.cafeina.fetch_xor(true, Ordering::SeqCst);
            if on { cafeina_hilo(app.clone()); }
            avisar(&app, if on { "Cafeína: la pantalla no se apaga" } else { "Cafeína apagada" }, "", 1000);
        }
        "dnd" => {
            let on = !c.dnd.fetch_xor(true, Ordering::SeqCst);
            poner_marca("no_molestar", on);                       // persiste tras reiniciar, como en swaync
            avisar(&app, if on { "No molestar" } else { "Avisos activados" }, "", 1000);
        }
        "esquina" => {
            let quitar = !marca("sin_esquina");
            poner_marca("sin_esquina", quitar);
            avisar(&app, if quitar { "Esquina caliente apagada" } else { "Esquina caliente encendida" }, "", 1000);
        }
        "mic" => {
            let mudo = alternar_mic().map_err(|_| "no hay micrófono".to_string())?;
            avisar(&app, if mudo { "Micrófono silenciado" } else { "Micrófono activo" }, "", 1000);
        }
        _ => return Err("accion desconocida".into()),
    }
    Ok(())
}

#[tauri::command]
fn cerrar_menu(app: AppHandle) {
    if let Some(w) = app.get_webview_window("menu") {
        let _ = w.hide();
    }
}

/// Lee miniatura.jpg de un fondo; si no la tiene (los que instala el Studio desde una imagen), la hace una vez.
fn leer_miniatura(d: &Path) -> Option<Vec<u8>> {
    static UNA: Mutex<()> = Mutex::new(());   // menu, barra y Studio la piden a la vez
    let m = d.join("miniatura.jpg");
    if let Ok(b) = std::fs::read(&m) { return Some(b); }
    let _g = UNA.lock().unwrap_or_else(|e| e.into_inner());
    if !m.is_file() {
        let o = ["original.jpg", "original_hd.png"].iter().map(|f| d.join(f)).find(|p| p.is_file())?;
        let tmp = d.join("miniatura.tmp.jpg");   // aparte y renombrar: un corte no deja media imagen
        // con `image` y no con ffmpeg: el instalador no lo trae. El formato se mira por el contenido, no por la extension.
        let img = image::ImageReader::open(&o).ok()?.with_guessed_format().ok()?.decode().ok()?;
        let ok = img.thumbnail(384, 4096).to_rgb8().save_with_format(&tmp, image::ImageFormat::Jpeg).is_ok();
        if !ok || std::fs::rename(&tmp, &m).is_err() { let _ = std::fs::remove_file(&tmp); return None; }
    }
    std::fs::read(&m).ok()
}

/// mini://<fondo> -> wallpapers\<fondo>\miniatura.jpg
fn miniatura(uri_path: &str) -> Response<Vec<u8>> {
    let n = uri_path.trim_start_matches('/');
    let bytes = (es_hijo(n)).then(|| datos_dir().ok()).flatten()
        .and_then(|d| leer_miniatura(&d.join("wallpapers").join(n)));
    match bytes {
        Some(b) => Response::builder().header("Content-Type", "image/jpeg").header("Cache-Control", "max-age=300").body(b).unwrap(),
        None => Response::builder().status(404).body(Vec::new()).unwrap(),
    }
}

// ---- Etiquetado de regiones (22-11-2026): protocolo etq:// ----
// Sirve la herramienta (ui\etiquetas.html) y los datos de training\regiones_sam, y guarda lo corregido en training\etiquetas_oro.
// Misma API que training\herramienta_etiquetas.py (el servidor de Python), asi la pagina es la misma en los dos. Todo local:
// solo lee y escribe bajo FLOR_ETIQUETAS_DIR (por defecto la carpeta training del export) y los ids se validan (nada de `..`).
const CLASES_ETQ: [&str; 14] = ["fondo", "personaje", "piel", "cara_ojos", "pelo", "ropa", "accesorio", "objeto", "animal",
                                "estructura", "vegetacion", "luz_efecto", "texto", "cielo_suelo"];

/// Carpeta de entrenamiento: FLOR_ETIQUETAS_DIR o `etiquetas` de dev.json. Fuera del PC de desarrollo no hay, y Etiquetar se oculta.
fn etq_raiz() -> Option<PathBuf> {
    std::env::var_os("FLOR_ETIQUETAS_DIR").map(PathBuf::from).or_else(|| dev_ruta("etiquetas")).filter(|p| p.is_dir())
}

/// `serie/nombre` simple: dos tramos de letras, numeros y `-_.`, sin `..`.
fn etq_id_valido(id: &str) -> bool {
    let mut p = id.split('/');
    let (Some(a), Some(b), None) = (p.next(), p.next(), p.next()) else { return false };
    let ok = |s: &str, extra: &[char]| !s.is_empty() && !s.contains("..") && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(&c));
    ok(a, &['-']) && ok(b, &['_', '-', '.'])
}

fn etq_decodificar(s: &str) -> String {
    let b = s.as_bytes();
    let (mut o, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        let hex = (b[i] == b'%' && i + 2 < b.len()).then(|| std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok())).flatten();
        match hex {
            Some(v) => { o.push(v); i += 3; }
            None => { o.push(b[i]); i += 1; }
        }
    }
    String::from_utf8_lossy(&o).into_owned()
}

fn etq_param(q: &str, k: &str) -> Option<String> {
    q.split('&').find_map(|kv| { let (a, v) = kv.split_once('=')?; (a == k).then(|| etq_decodificar(v)) })
}

fn etq_resp(cod: u16, tipo: &str, cuerpo: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(cod)
        .header("Content-Type", tipo)
        .header("Cache-Control", "no-store")
        .header("Access-Control-Allow-Origin", "http://tauri.localhost")
        .body(cuerpo)
        .unwrap()
}

fn etq_datos(raiz: &Path, id: &str, sufijo: &str) -> PathBuf {
    raiz.join("regiones_sam").join(format!("{id}{sufijo}"))
}

fn etq_guardadas(raiz: &Path, id: &str) -> Option<serde_json::Value> {
    std::fs::read_to_string(raiz.join("etiquetas_oro").join(format!("{id}.json"))).ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("etiquetas").cloned())
}

/// Regiones etiquetadas en modo ciego (sin ver la sugerencia): sirven como prueba sin sesgo.
fn etq_ciegas(raiz: &Path, id: &str) -> serde_json::Value {
    std::fs::read_to_string(raiz.join("etiquetas_oro").join(format!("{id}.json"))).ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("ciegas").cloned())
        .filter(|c| c.is_array())
        .unwrap_or_else(|| serde_json::json!([]))
}

fn etq_hechas(raiz: &Path, id: &str) -> usize {
    etq_guardadas(raiz, id).and_then(|e| e.as_object().map(|o| o.values().filter(|x| x.as_str().map_or(false, |s| !s.is_empty())).count())).unwrap_or(0)
}

fn etiquetas(app: &AppHandle, req: &tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let Some(raiz) = etq_raiz() else { return etq_resp(404, "text/plain", b"sin carpeta de entrenamiento".to_vec()) };
    let uri = req.uri();
    let q = uri.query().unwrap_or("");
    let con_id = || etq_param(q, "id").filter(|i| etq_id_valido(i) && etq_datos(&raiz, i, "_datos.json").is_file());
    // Mapa por pixel: v=2 = formato con varias clases por pixel (R,G = bits de clase, B = ignorar); sin v, el primer formato (una clase por pixel).
    let sufijo_mapa = if etq_param(q, "v").as_deref() == Some("2") { "_mapa2.png" } else { "_mapa.png" };
    match (req.method().as_str(), uri.path()) {
        #[cfg(tiene_etiquetas)]
        ("GET", "/") => etq_resp(200, "text/html; charset=utf-8", include_bytes!("../ui/etiquetas.html").to_vec()),
        #[cfg(not(tiene_etiquetas))]
        ("GET", "/") => etq_resp(404, "text/plain; charset=utf-8", b"herramienta interna no incluida en el repositorio abierto".to_vec()),
        ("GET", "/sistema.css") => etq_resp(200, "text/css; charset=utf-8", include_bytes!("../ui/sistema.css").to_vec()),   // F5: el mismo sistema de diseño que el Studio
        ("GET", "/paleta.css") => etq_resp(200, "text/css; charset=utf-8", paleta_css_activa(app).into_bytes()),            // paleta activa en vivo para Etiquetar
        ("GET", "/api/cola") => {
            let ids: Vec<String> = std::fs::read_to_string(raiz.join("cola_oro.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
            let v: Vec<serde_json::Value> = ids.iter().filter(|i| etq_id_valido(i) && etq_datos(&raiz, i, "_datos.json").is_file())
                .map(|i| serde_json::json!({ "id": i, "hechas": etq_hechas(&raiz, i), "mapa": raiz.join("etiquetas_oro").join(format!("{i}_mapa.png")).is_file() || raiz.join("etiquetas_oro").join(format!("{i}_mapa2.png")).is_file() })).collect();
            etq_resp(200, "application/json", serde_json::to_vec(&v).unwrap_or_default())
        }
        ("GET", "/api/imagen") => match con_id() {
            Some(i) => match std::fs::read_to_string(etq_datos(&raiz, &i, "_datos.json")).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()) {
                Some(mut d) => {
                    d["etiquetas"] = etq_guardadas(&raiz, &i).unwrap_or_else(|| serde_json::json!({}));
                    d["ciegas"] = etq_ciegas(&raiz, &i);
                    etq_resp(200, "application/json", serde_json::to_vec(&d).unwrap_or_default())
                }
                None => etq_resp(500, "text/plain", b"datos ilegibles".to_vec()),
            },
            None => etq_resp(400, "text/plain", b"id no valido".to_vec()),
        },
        ("GET", "/api/vista") | ("GET", "/api/ids") => match con_id() {
            Some(i) => {
                let (sufijo, tipo) = if uri.path() == "/api/vista" { ("_vista.jpg", "image/jpeg") } else { ("_ids.png", "image/png") };
                match std::fs::read(etq_datos(&raiz, &i, sufijo)) {
                    Ok(b) => etq_resp(200, tipo, b),
                    Err(_) => etq_resp(404, "text/plain", b"falta el fichero".to_vec()),
                }
            }
            None => etq_resp(400, "text/plain", b"id no valido".to_vec()),
        },
        ("POST", "/api/guardar") => {
            if req.body().len() > 2_000_000 {
                return etq_resp(413, "text/plain", b"demasiado grande".to_vec());
            }
            let Ok(c) = serde_json::from_slice::<serde_json::Value>(req.body()) else { return etq_resp(400, "text/plain", b"json no valido".to_vec()) };
            let id = c.get("id").and_then(|v| v.as_str()).unwrap_or("");
            if !etq_id_valido(id) || !etq_datos(&raiz, id, "_datos.json").is_file() {
                return etq_resp(400, "text/plain", b"id no valido".to_vec());
            }
            let mut limpias = serde_json::Map::new();                  // solo clases conocidas, "ignorar" o vacio
            if let Some(o) = c.get("etiquetas").and_then(|e| e.as_object()) {
                for (k, v) in o {
                    if v.as_str().map_or(false, |s| s.is_empty() || s == "ignorar" || CLASES_ETQ.contains(&s)) {
                        limpias.insert(k.clone(), v.clone());
                    }
                }
            }
            let hechas = limpias.values().filter(|v| v.as_str().map_or(false, |s| !s.is_empty())).count();
            let dst = raiz.join("etiquetas_oro").join(format!("{id}.json"));
            if let Some(p) = dst.parent() { let _ = std::fs::create_dir_all(p); }
            let tmp = dst.with_extension("tmp");
            // solo cuentan como ciegas las regiones que siguen etiquetadas
            let ciegas: Vec<u64> = c.get("ciegas").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_u64())
                .filter(|n| limpias.get(&n.to_string()).and_then(|v| v.as_str()).map_or(false, |s| !s.is_empty() && s != "ignorar")).collect()).unwrap_or_default();
            let cuerpo = serde_json::to_vec_pretty(&serde_json::json!({ "id": id, "etiquetas": limpias, "ciegas": ciegas })).unwrap_or_default();
            if std::fs::write(&tmp, cuerpo).and_then(|_| std::fs::rename(&tmp, &dst)).is_err() {
                return etq_resp(500, "text/plain", b"no pude guardar".to_vec());
            }
            etq_resp(200, "application/json", serde_json::to_vec(&serde_json::json!({ "ok": true, "hechas": hechas })).unwrap_or_default())
        }
        // Modo Clic (24-11): mapa de clases por pixel (PNG; R = 0 sin etiquetar, 1..14 = clase, 15 = ignorar). La pagina lo pinta y lo manda tal cual.
        ("GET", "/api/mapa") => match con_id() {
            Some(i) => match std::fs::read(raiz.join("etiquetas_oro").join(format!("{i}{sufijo_mapa}"))) {
                Ok(b) => etq_resp(200, "image/png", b),
                Err(_) => etq_resp(404, "text/plain", b"sin mapa".to_vec()),
            },
            None => etq_resp(400, "text/plain", b"id no valido".to_vec()),
        },
        ("POST", "/api/mapa") => match con_id() {
            Some(i) if req.body().len() <= 6_000_000 && req.body().starts_with(b"\x89PNG\r\n\x1a\n") => {
                let dst = raiz.join("etiquetas_oro").join(format!("{i}{sufijo_mapa}"));
                if let Some(p) = dst.parent() { let _ = std::fs::create_dir_all(p); }
                let tmp = dst.with_extension("tmp");
                if std::fs::write(&tmp, req.body()).and_then(|_| std::fs::rename(&tmp, &dst)).is_err() {
                    return etq_resp(500, "text/plain", b"no pude guardar".to_vec());
                }
                etq_resp(200, "application/json", b"{\"ok\":true}".to_vec())
            }
            _ => etq_resp(400, "text/plain", b"mapa no valido".to_vec()),
        },
        // Arranca (si hace falta) el servidor de SAM por clic y dice si ya contesta.
        ("GET", "/api/sam") => etq_resp(200, "application/json", serde_json::to_vec(&serde_json::json!({ "estado": sam_clic_asegurar(&raiz) })).unwrap_or_default()),
        _ => etq_resp(404, "text/plain", b"no existe".to_vec()),
    }
}

// ---- Comodidades del menu rapido (24-11-2026): notas y recordatorios, favoritos, escenas y colocar ventanas ----
// Los datos viven en %LOCALAPPDATA%\FlorDeNoche\{notas,favoritos,escenas}.json. La logica de escribir y buscar esta en ui\menu-extra.js; aqui solo se guarda, se vigilan los
// recordatorios (suenan aunque el menu este cerrado) y se hace lo que solo Rust puede (abrir carpetas con otro programa, mover ventanas).
static DATOS_MENU: Mutex<()> = Mutex::new(());      // un solo hilo escribe estos ficheros a la vez

fn json_lee(nombre: &str) -> Option<serde_json::Value> {
    flor(nombre).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str(&t).ok())
}
fn json_escribe(nombre: &str, v: &serde_json::Value) {
    let Some(p) = flor(nombre) else { return };
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    let tmp = p.with_extension("tmp");
    if std::fs::write(&tmp, serde_json::to_vec_pretty(v).unwrap_or_default()).is_ok() { let _ = std::fs::rename(&tmp, &p); }
}
fn lista_de(nombre: &str) -> Vec<serde_json::Value> { json_lee(nombre).and_then(|v| v.as_array().cloned()).unwrap_or_default() }

// --- notas y recordatorios: {id, texto, creada, aviso (ms o null), avisada, hecha} ---
#[tauri::command]
fn notas_leer() -> Vec<serde_json::Value> { let _g = DATOS_MENU.lock().unwrap(); lista_de("notas.json") }
#[tauri::command]
fn nota_anadir(texto: String, aviso: Option<u64>) -> Result<Vec<serde_json::Value>, String> {
    let texto: String = texto.trim().chars().take(300).collect();
    if texto.is_empty() { return Err("la nota esta vacia".into()); }
    let _g = DATOS_MENU.lock().unwrap();
    let mut l = lista_de("notas.json");
    let id = ahora_ms();
    l.push(serde_json::json!({ "id": id, "texto": texto, "creada": id, "aviso": aviso, "avisada": false, "hecha": false }));
    while l.len() > 500 { l.remove(0); }
    json_escribe("notas.json", &serde_json::Value::Array(l.clone()));
    Ok(l)
}
#[tauri::command]
fn nota_marcar(id: u64) -> Vec<serde_json::Value> {
    let _g = DATOS_MENU.lock().unwrap();
    let mut l = lista_de("notas.json");
    for n in l.iter_mut().filter(|n| n["id"].as_u64() == Some(id)) { let h = n["hecha"].as_bool().unwrap_or(false); n["hecha"] = (!h).into(); }
    json_escribe("notas.json", &serde_json::Value::Array(l.clone()));
    l
}
#[tauri::command]
fn nota_borrar(window: tauri::WebviewWindow, id: u64) -> Result<Vec<serde_json::Value>, String> {
    solo_desde(&window, &["menu", "studio", "barra"])?;
    let _g = DATOS_MENU.lock().unwrap();
    let mut l = lista_de("notas.json");
    let de_barra = window.label() == "barra";   // la barra solo quita sus temporizadores
    l.retain(|n| n["id"].as_u64() != Some(id) || (de_barra && !n["texto"].as_str().unwrap_or("").starts_with("Temporizador de ")));
    json_escribe("notas.json", &serde_json::Value::Array(l.clone()));
    Ok(l)
}
/// Cada 15 s mira si algun recordatorio ya toca: lo avisa (aviso del Studio + evento para las mascotas) y lo marca como avisado. Si el PC estaba apagado, suena al arrancar.
fn notas_vigila(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(15));
        let vencidas: Vec<String> = {
            let _g = DATOS_MENU.lock().unwrap();
            let mut l = lista_de("notas.json");
            let ahora = ahora_ms();
            let mut v = Vec::new();
            for n in l.iter_mut() {
                if n["hecha"].as_bool() != Some(true) && n["avisada"].as_bool() != Some(true) && n["aviso"].as_u64().map_or(false, |t| t <= ahora) {
                    n["avisada"] = true.into();
                    v.push(n["texto"].as_str().unwrap_or("").to_string());
                }
            }
            if !v.is_empty() { json_escribe("notas.json", &serde_json::Value::Array(l)); }
            v
        };
        for t in vencidas {
            avisar(&app, "Recordatorio", &t, 15000);
            let _ = app.emit("ptrp-recordatorio", t);
        }
    });
}

// --- favoritos: {nombre, ruta}; la primera vez salen las carpetas conocidas que existan ---
#[tauri::command]
fn favoritos_leer() -> Vec<serde_json::Value> {
    let _g = DATOS_MENU.lock().unwrap();
    if let Some(v) = json_lee("favoritos.json").and_then(|v| v.as_array().cloned()) { return v; }
    let perfil = std::env::var("USERPROFILE").unwrap_or_default();
    let cand: Vec<(&str, String)> = vec![
        ("Descargas", format!(r"{perfil}\Downloads")), ("Documentos", format!(r"{perfil}\Documents")), ("Escritorio", format!(r"{perfil}\Desktop"))];
    let l: Vec<serde_json::Value> = cand.into_iter().filter(|(_, r)| Path::new(r).exists()).map(|(n, r)| serde_json::json!({ "nombre": n, "ruta": r })).collect();
    json_escribe("favoritos.json", &serde_json::Value::Array(l.clone()));
    l
}
#[tauri::command]
fn favoritos_guardar(lista: Vec<serde_json::Value>) -> Result<Vec<serde_json::Value>, String> {
    let limpia: Vec<serde_json::Value> = lista.iter().take(80).filter_map(|f| {
        let n: String = f.get("nombre")?.as_str()?.trim().chars().take(60).collect();
        let r: String = f.get("ruta")?.as_str()?.trim().chars().take(300).collect();
        (!n.is_empty() && !r.is_empty() && !r.contains('"')).then(|| serde_json::json!({ "nombre": n, "ruta": r }))
    }).collect();
    let _g = DATOS_MENU.lock().unwrap();
    json_escribe("favoritos.json", &serde_json::Value::Array(limpia.clone()));
    Ok(limpia)
}
/// Abre una ruta que ya existe: en el explorador, en una terminal (Windows Terminal o consola) o en VS Code. Sin shell de por medio y sin comillas en la ruta.
#[tauri::command]
fn abrir_en(window: tauri::WebviewWindow, app: AppHandle, ruta: String, modo: String) -> Result<(), String> {
    solo_desde(&window, &["menu"])?;
    let p = PathBuf::from(&ruta);
    if ruta.contains('"') || !p.exists() { return Err(format!("no encuentro «{ruta}»")); }
    let carpeta = if p.is_dir() { p.clone() } else { p.parent().map(|x| x.to_path_buf()).unwrap_or_else(|| p.clone()) };
    cerrar_menu(app);
    let mut c = match modo.as_str() {
        "explorador" => { let mut c = Command::new("explorer.exe"); if p.is_dir() { c.arg(&p); } else { c.arg(format!("/select,{}", p.display())); } c }
        "terminal" => { let mut c = Command::new("wt.exe"); c.args(["-d", "."]).current_dir(&carpeta); c } // wt parte su linea por `;`: la ruta no va en ella
        // code.cmd directo y no `cmd /c code`: Rust escapa bien los .cmd, y cmd /c ejecutaria el `&` de una carpeta «x&calc»
        "editor" => { let mut c = Command::new(buscar_binario_oss("code.cmd").ok_or("no encuentro VS Code (code.cmd en el PATH)")?); c.arg(&p); c }
        _ => return Err("modo desconocido".into()),
    };
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
    c.spawn().map(|_| ()).or_else(|e| {
        if modo == "terminal" {                       // sin Windows Terminal: una consola de siempre en esa carpeta
            let mut c2 = Command::new("cmd.exe");
            c2.current_dir(&carpeta);                 // sin la ruta en la linea de ordenes: nada que cmd pueda interpretar
            #[cfg(windows)]
            std::os::windows::process::CommandExt::creation_flags(&mut c2, 0x0000_0010); // CREATE_NEW_CONSOLE
            c2.spawn().map(|_| ()).map_err(|e2| e2.to_string())
        } else { Err(format!("no pude abrirlo: {e}")) }
    })
}

// --- escenas: {nombre, descripcion?, fondo?, brillo?, volumen?, dnd?, cafeina?, ahorro?, barra?, apps?[]}; la pagina las aplica con las ordenes que ya existen ---
#[tauri::command]
fn escenas_leer() -> Vec<serde_json::Value> {
    let _g = DATOS_MENU.lock().unwrap();
    if let Some(v) = json_lee("escenas.json").and_then(|v| v.as_array().cloned()) { return v; }
    let l: Vec<serde_json::Value> = vec![
        serde_json::json!({ "nombre": "trabajo", "descripcion": "Sin avisos, pantalla siempre encendida, brillo 85 %", "brillo": 85, "dnd": true, "cafeina": true, "ahorro": false }),
        serde_json::json!({ "nombre": "noche", "descripcion": "Brillo 30 %, volumen 25 %, sin avisos", "brillo": 30, "volumen": 25, "dnd": true, "cafeina": false }),
        serde_json::json!({ "nombre": "cine", "descripcion": "Sin avisos, pantalla encendida, volumen 50 %", "brillo": 60, "volumen": 50, "dnd": true, "cafeina": true }),
        serde_json::json!({ "nombre": "libre", "descripcion": "Todo normal: avisos, barra, brillo 70 %", "brillo": 70, "dnd": false, "cafeina": false, "barra": true, "ahorro": false }),
    ];
    json_escribe("escenas.json", &serde_json::Value::Array(l.clone()));
    l
}
#[tauri::command]
fn escenas_guardar(lista: Vec<serde_json::Value>) -> Result<Vec<serde_json::Value>, String> {
    let limpia: Vec<serde_json::Value> = lista.iter().take(30).filter_map(|e| {
        let nombre: String = e.get("nombre")?.as_str()?.trim().chars().take(40).collect();
        if nombre.is_empty() { return None; }
        let mut o = serde_json::Map::new();
        o.insert("nombre".into(), nombre.into());
        if let Some(d) = e.get("descripcion").and_then(|d| d.as_str()) { o.insert("descripcion".into(), d.chars().take(120).collect::<String>().into()); }
        if let Some(f) = e.get("fondo").and_then(|f| f.as_str()).filter(|f| !f.is_empty() && f.chars().count() <= 80 && !f.contains(['\\', '/', ':'])) { o.insert("fondo".into(), f.into()); }
        for k in ["brillo", "volumen"] { if let Some(n) = e.get(k).and_then(|n| n.as_u64()) { o.insert(k.into(), n.min(100).into()); } }
        for k in ["dnd", "cafeina", "ahorro", "barra"] { if let Some(b) = e.get(k).and_then(|b| b.as_bool()) { o.insert(k.into(), b.into()); } }
        if let Some(a) = e.get("apps").and_then(|a| a.as_array()) {
            let apps: Vec<serde_json::Value> = a.iter().filter_map(|x| x.as_str()).filter(|x| !x.is_empty() && x.chars().count() <= 300).take(10).map(|x| x.into()).collect();
            if !apps.is_empty() { o.insert("apps".into(), apps.into()); }
        }
        Some(serde_json::Value::Object(o))
    }).collect();
    let _g = DATOS_MENU.lock().unwrap();
    json_escribe("escenas.json", &serde_json::Value::Array(limpia.clone()));
    Ok(limpia)
}

// --- colocar ventanas (prefijo `&` del menu): mitades, esquinas, centro, maximizar y pasar a otro monitor, respetando la barra de tareas y los bordes invisibles de Windows ---
#[tauri::command]
fn colocar_ventana(app: AppHandle, hwnd: isize, accion: String) -> Result<(), String> {
    cerrar_menu(app);
    #[cfg(windows)]
    unsafe {
        use windows::core::BOOL;
        use windows::Win32::{Foundation::*, Graphics::{Dwm::*, Gdi::*}, UI::WindowsAndMessaging::*};
        let h = HWND(hwnd as *mut core::ffi::c_void);
        if !IsWindow(Some(h)).as_bool() { return Err("la ventana ya no existe".into()); }
        let area = |m: HMONITOR| -> RECT { let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() }; let _ = GetMonitorInfoW(m, &mut mi); mi.rcWork };
        match accion.as_str() {
            "max" => { let _ = ShowWindow(h, SW_MAXIMIZE); return Ok(()); }
            "restaurar" => { let _ = ShowWindow(h, SW_RESTORE); return Ok(()); }
            "minimizar" => { let _ = ShowWindow(h, SW_MINIMIZE); return Ok(()); }
            _ => {}
        }
        let maximizada = IsZoomed(h).as_bool();
        if maximizada || IsIconic(h).as_bool() { let _ = ShowWindow(h, SW_RESTORE); }
        let mut actual = RECT::default();
        let _ = GetWindowRect(h, &mut actual);
        let mon = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
        let wa = area(mon);
        let (x, y);
        let (mut w, mut al);
        let (aw, aa) = (wa.right - wa.left, wa.bottom - wa.top);
        let (mw, ma) = (aw / 2, aa / 2);
        match accion.as_str() {
            "izq" => { x = wa.left; y = wa.top; w = mw; al = aa; }
            "der" => { x = wa.left + mw; y = wa.top; w = aw - mw; al = aa; }
            "arriba" => { x = wa.left; y = wa.top; w = aw; al = ma; }
            "abajo" => { x = wa.left; y = wa.top + ma; w = aw; al = aa - ma; }
            "esq_si" => { x = wa.left; y = wa.top; w = mw; al = ma; }
            "esq_sd" => { x = wa.left + mw; y = wa.top; w = aw - mw; al = ma; }
            "esq_ii" => { x = wa.left; y = wa.top + ma; w = mw; al = aa - ma; }
            "esq_id" => { x = wa.left + mw; y = wa.top + ma; w = aw - mw; al = aa - ma; }
            "centro" => {
                w = (actual.right - actual.left).min(aw * 9 / 10); al = (actual.bottom - actual.top).min(aa * 9 / 10);
                if w > aw * 7 / 10 { w = aw * 7 / 10; } if al > aa * 8 / 10 { al = aa * 8 / 10; }
                x = wa.left + (aw - w) / 2; y = wa.top + (aa - al) / 2;
            }
            "otro_monitor" => {
                // el siguiente monitor de la lista, con la misma posicion y tamaño relativos
                let mut ms: Vec<HMONITOR> = Vec::new();
                unsafe extern "system" fn cb(m: HMONITOR, _: HDC, _: *mut RECT, l: LPARAM) -> BOOL { (&mut *(l.0 as *mut Vec<HMONITOR>)).push(m); BOOL(1) }
                let _ = EnumDisplayMonitors(None, None, Some(cb), LPARAM(&mut ms as *mut _ as isize));
                if ms.len() < 2 { if maximizada { let _ = ShowWindow(h, SW_MAXIMIZE); } return Err("solo hay un monitor".into()); }
                let k = ms.iter().position(|m| *m == mon).unwrap_or(0);
                let nuevo = ms[(k + 1) % ms.len()]; let na = area(nuevo);
                let (fx, fy) = ((actual.left - wa.left) as f64 / aw as f64, (actual.top - wa.top) as f64 / aa as f64);
                let (fw, fa) = ((actual.right - actual.left) as f64 / aw as f64, (actual.bottom - actual.top) as f64 / aa as f64);
                let (naw, naa) = (na.right - na.left, na.bottom - na.top);
                x = na.left + (fx.clamp(0.0, 0.9) * naw as f64) as i32; y = na.top + (fy.clamp(0.0, 0.9) * naa as f64) as i32;
                w = ((fw.min(1.0)) * naw as f64) as i32; al = ((fa.min(1.0)) * naa as f64) as i32;
            }
            _ => return Err("accion desconocida".into()),
        }
        // Windows deja un borde invisible alrededor de las ventanas: se compensa para que queden pegadas de verdad
        let mut marco = RECT::default();
        let _ = DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut marco as *mut RECT as _, std::mem::size_of::<RECT>() as u32);
        let (il, it, ir, ib) = if marco.right > marco.left { (marco.left - actual.left, marco.top - actual.top, actual.right - marco.right, actual.bottom - marco.bottom) } else { (0, 0, 0, 0) };
        let _ = SetWindowPos(h, None, x - il, y - it, w + il + ir, al + it + ib, SWP_NOZORDER | SWP_NOACTIVATE);
        if accion == "otro_monitor" && maximizada { let _ = ShowWindow(h, SW_MAXIMIZE); }
        Ok(())
    }
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}

// ---- Asistente minimalista Luma (26-11-2026) ----
// Ventana propia de ptrp (ui\mascota.html): transparente, siempre encima, sin barra de tareas ni foco. El raton la atraviesa salvo sobre sus piezas: la pagina manda sus
// rectangulos con `mascota_zonas` y un hilo mira el cursor para quitar o poner el «clic a traves». Ajustes en %LOCALAPPDATA%\FlorDeNoche\mascota.json.
const MASCOTAS: [&str; 1] = ["luma"];
const MASCOTA_AN: f64 = 348.0;
const MASCOTA_AL: f64 = 520.0;

#[derive(Default)]
struct MascotaEstado { zonas: Mutex<Vec<[f64; 4]>> }

fn mascota_cfg_sanea(v: &serde_json::Value) -> serde_json::Value {
    let personaje = |x: Option<&str>, def: &str| x.filter(|s| MASCOTAS.contains(s)).unwrap_or(def).to_string();
    let studio = match v.get("studio").and_then(|s| s.as_str()) { Some("ninguno") => "ninguno".to_string(), s => personaje(s, "luma") };
    let discreto = v.get("discreto").and_then(|b| b.as_bool()).unwrap_or(true);
    let e = v.get("escritorio").cloned().unwrap_or(serde_json::Value::Null);
    serde_json::json!({ "studio": studio, "discreto": discreto, "escritorio": {
        "activa": e.get("activa").and_then(|a| a.as_bool()).unwrap_or(false),
        "personaje": personaje(e.get("personaje").and_then(|s| s.as_str()), "luma"),
        "x": e.get("x").and_then(|x| x.as_i64()), "y": e.get("y").and_then(|y| y.as_i64()) } })
}
fn mascota_cfg() -> serde_json::Value {
    let v = flor("mascota.json").and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(serde_json::Value::Null);
    mascota_cfg_sanea(&v)
}
fn mascota_cfg_escribe(v: &serde_json::Value) {
    let Some(p) = flor("mascota.json") else { return };
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    let tmp = p.with_extension("tmp");
    if std::fs::write(&tmp, serde_json::to_vec_pretty(v).unwrap_or_default()).is_ok() { let _ = std::fs::rename(&tmp, &p); }
}
#[tauri::command]
fn mascota_cfg_leer() -> serde_json::Value { mascota_cfg() }

static MASCOTA_WIN_LOCK: Mutex<()> = Mutex::new(());

/// Guarda los ajustes (la posicion la lleva Rust: se conserva la que habia), abre o cierra la ventana del escritorio y avisa a todas las paginas.
#[tauri::command]
async fn mascota_cfg_guardar(app: AppHandle, cfg: serde_json::Value) -> serde_json::Value {
    let mut nueva = mascota_cfg_sanea(&cfg);
    let actual = mascota_cfg();
    nueva["escritorio"]["x"] = actual["escritorio"]["x"].clone();
    nueva["escritorio"]["y"] = actual["escritorio"]["y"].clone();
    mascota_cfg_escribe(&nueva);
    mascota_aplica(&app, &nueva);
    let _ = app.emit("mascota-cfg", nueva.clone());
    nueva
}
fn mascota_aplica(app: &AppHandle, cfg: &serde_json::Value) {
    let activa = cfg["escritorio"]["activa"].as_bool().unwrap_or(false);
    let app_w = app.clone();
    let cfg_c = cfg.clone();
    // Siempre fuera del hilo UI principal: crear WebView2 en un comando sincrono o evento de bandeja bloquea Windows.
    std::thread::spawn(move || {
        let _g = MASCOTA_WIN_LOCK.lock().unwrap();
        match (activa, app_w.get_webview_window("mascota")) {
            (true, None) => abrir_mascota(&app_w, &cfg_c),
            (false, Some(w)) => { let _ = w.close(); }
            _ => {}
        }
    });
}
fn alternar_mascota(app: &AppHandle) {
    let mut c = mascota_cfg();
    let activa = !c["escritorio"]["activa"].as_bool().unwrap_or(false);
    c["escritorio"]["activa"] = activa.into();
    mascota_cfg_escribe(&c);
    mascota_aplica(app, &c);
    let _ = app.emit("mascota-cfg", c);
    avisar(app, if activa { "Luma activada en el escritorio" } else { "Luma oculta del escritorio" }, "", 1200);
}
fn abrir_mascota(app: &AppHandle, cfg: &serde_json::Value) {
    if let Some(w) = app.get_webview_window("mascota") { mostrar_sin_foco(&w); return; }
    let Some(m) = app.primary_monitor().ok().flatten() else { return };
    let esc = m.scale_factor();
    let a = m.work_area();
    let (pw, ph) = ((MASCOTA_AN * esc) as i32, (MASCOTA_AL * esc) as i32);
    // donde se quedo la vez anterior, si sigue habiendo pantalla ahi; si no, abajo a la derecha del area de trabajo (sobre la barra de tareas)
    let en_pantalla = |x: i64, y: i64| app.available_monitors().ok().map_or(false, |ms| ms.iter().any(|m| {
        let a = m.work_area(); let (ax, ay, aw, ah) = (a.position.x as i64, a.position.y as i64, a.size.width as i64, a.size.height as i64);
        x + 200 > ax && x < ax + aw - 100 && y > ay - 80 && y < ay + ah }));
    let (x, y) = match (cfg["escritorio"]["x"].as_i64(), cfg["escritorio"]["y"].as_i64()) {
        (Some(x), Some(y)) if en_pantalla(x, y) => (x as i32, y as i32),
        _ => (a.position.x + a.size.width as i32 - pw - 12, a.position.y + a.size.height as i32 - ph),
    };
    let creada = WebviewWindowBuilder::new(app, "mascota", WebviewUrl::App("mascota.html".into()))
        .title("Wallposelenia · mascota")
        .inner_size(MASCOTA_AN, MASCOTA_AL)
        .decorations(false).transparent(true).shadow(false).resizable(false)
        .skip_taskbar(true).always_on_top(true).focused(false).focusable(false)
        .position(x as f64 / esc, y as f64 / esc)
        .build();   // visible desde el principio y sin foco: NO se muestra a mano con ShowWindow/estilos propios, porque `set_ignore_cursor_events` hace que tao recalcule los estilos y la volvia a ocultar
    match creada {
        Ok(w) => { let _ = w.set_position(tauri::PhysicalPosition::new(x, y)); }
        Err(e) => eprintln!("no pude abrir la mascota del escritorio: {e}"),
    }
}
/// Rectangulos (en px CSS de la ventana: x, y, ancho, alto) donde el raton SI debe llegar a la mascota; fuera de ellos lo atraviesa.
#[tauri::command]
fn mascota_zonas(app: AppHandle, zonas: Vec<[f64; 4]>) {
    *app.state::<MascotaEstado>().zonas.lock().unwrap() = zonas.into_iter().take(12).collect();
}
/// Area de trabajo (sin la barra de tareas) del monitor donde esta la mascota y su ventana, en pixeles fisicos: para que la pagina sepa por donde puede pasear.
#[tauri::command]
fn mascota_area(app: AppHandle) -> Option<serde_json::Value> {
    let w = app.get_webview_window("mascota")?;
    let m = w.current_monitor().ok()??;
    let a = m.work_area();
    let (p, s) = (w.outer_position().ok()?, w.outer_size().ok()?);
    Some(serde_json::json!({ "x": a.position.x, "y": a.position.y, "w": a.size.width, "h": a.size.height, "vx": p.x, "vy": p.y, "vw": s.width, "vh": s.height, "esc": w.scale_factor().unwrap_or(1.0) }))
}
#[tauri::command]
fn mascota_mover(app: AppHandle, x: i32, y: i32) {
    if let Some(w) = app.get_webview_window("mascota") { let _ = w.set_position(tauri::PhysicalPosition::new(x, y)); }
}
/// Hilo de la mascota: (1) deja pasar el clic al escritorio salvo sobre sus piezas; (2) recuerda donde la dejaste (cuando lleva ~1 s quieta).
fn mascota_vigila(app: AppHandle) {
    std::thread::spawn(move || {
        use std::time::{Duration, Instant};
        let (mut ignora, mut ultima, mut quieta, mut guardada): (Option<bool>, Option<(i32, i32)>, Instant, Option<(i32, i32)>) = (None, None, Instant::now(), None);
        loop {
            std::thread::sleep(Duration::from_millis(30));
            let Some(w) = app.get_webview_window("mascota") else { ignora = None; ultima = None; guardada = None; std::thread::sleep(Duration::from_millis(470)); continue };
            let (Ok(c), Ok(p), Ok(esc)) = (app.cursor_position(), w.inner_position(), w.scale_factor()) else { continue };
            let dentro = {
                let estado = app.state::<MascotaEstado>();
                let z = estado.zonas.lock().unwrap();
                let (cx, cy) = ((c.x - p.x as f64) / esc, (c.y - p.y as f64) / esc);
                z.iter().any(|r| cx >= r[0] && cx <= r[0] + r[2] && cy >= r[1] && cy <= r[1] + r[3])
            };
            if ignora != Some(!dentro) { let _ = w.set_ignore_cursor_events(!dentro); ignora = Some(!dentro); }
            let pos = (p.x, p.y);
            if ultima != Some(pos) { ultima = Some(pos); quieta = Instant::now(); }
            else if quieta.elapsed() > Duration::from_millis(900) && guardada != Some(pos) {
                guardada = Some(pos);
                let mut cfg = mascota_cfg(); cfg["escritorio"]["x"] = pos.0.into(); cfg["escritorio"]["y"] = pos.1.into(); mascota_cfg_escribe(&cfg);
            }
        }
    });
}

// ---- Luma, la asistente minimalista del Studio (26-11-2026) ----
// Si el servidor local del Elenco corre en este PC (127.0.0.1:8765), usa su canal sereno (`flor`) con contexto de Luma.
// En otro PC sin servidor local, mascota.js responde directamente con su asistente integrado local.
#[tauri::command]
async fn ronova_charla(texto: String, historial: Vec<(String, String)>, contexto: String, agente: Option<String>) -> Result<String, String> {
    let _ = agente;
    let backend = "flor".to_string();
    tauri::async_runtime::spawn_blocking(move || charla_elenco(&texto, &historial, &contexto, &backend)).await.map_err(|e| e.to_string())?
}

fn charla_elenco(texto: &str, historial: &[(String, String)], contexto: &str, agente: &str) -> Result<String, String> {
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpStream};
    use std::time::Duration;
    let corta = |s: &str, n: usize| s.chars().take(n).collect::<String>();
    let hist: Vec<serde_json::Value> = historial.iter().rev().take(12).rev()
        .filter(|(r, _)| r == "user" || r == "assistant")
        .map(|(r, c)| serde_json::json!({ "role": r, "content": corta(c, 600) })).collect();
    let cuerpo = serde_json::json!({ "agente": agente, "texto": corta(texto, 600), "historial": hist, "contexto": corta(contexto, 2800), "modo": "" }).to_string();
    // En otro PC, cualquier programa podria escuchar en 8765 y llevarse la charla: solo se llama si este PC lo marca
    // (archivo %LOCALAPPDATA%\FlorDeNoche\elenco_local o variable FLOR_ELENCO). Sin eso, la pagina responde en local.
    if std::env::var_os("FLOR_ELENCO").is_none() && !flor("elenco_local").is_some_and(|p| p.is_file()) {
        return Err("Elenco local no activado".into());
    }
    let dir = SocketAddr::from(([127, 0, 0, 1], 8765));
    let mut s =TcpStream::connect_timeout(&dir, Duration::from_millis(1500)).map_err(|_| "no responde en 127.0.0.1:8765".to_string())?;
    let _ = s.set_write_timeout(Some(Duration::from_secs(5)));
    let _ = s.set_read_timeout(Some(Duration::from_secs(75)));
    let peticion = format!("POST /api/charla HTTP/1.1\r\nHost: 127.0.0.1:8765\r\nX-Accion: si\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", cuerpo.len());
    s.write_all(peticion.as_bytes()).and_then(|_| s.write_all(cuerpo.as_bytes())).map_err(|e| e.to_string())?;
    let mut crudo = Vec::new();
    s.take(2_000_000).read_to_end(&mut crudo).map_err(|e| format!("sin respuesta a tiempo ({e})"))?;
    let sep = crudo.windows(4).position(|w| w == b"\r\n\r\n").ok_or("respuesta incompleta")?;
    let cabecera = String::from_utf8_lossy(&crudo[..sep]);
    let codigo: u16 = cabecera.split_whitespace().nth(1).and_then(|c| c.parse().ok()).unwrap_or(0);
    let j: serde_json::Value = serde_json::from_slice(&crudo[sep + 4..]).map_err(|_| format!("respuesta no válida ({codigo})"))?;
    if codigo == 200 {
        Ok(j.get("texto").and_then(|t| t.as_str()).filter(|t| !t.trim().is_empty()).unwrap_or("…").to_string())
    } else {
        Err(j.get("error").and_then(|e| e.as_str()).map(str::to_string).unwrap_or_else(|| format!("el servidor respondió {codigo}")))
    }
}

const SAM_CLIC_PUERTO: u16 = 8766;

/// "listo" si sam_clic.py ya contesta; si no lo lanza (una sola vez) y devuelve "arrancando". Muere con el Studio (--padre) o a los 15 min sin uso.
fn sam_clic_asegurar(raiz: &Path) -> &'static str {
    use std::net::{SocketAddr, TcpStream};
    static LANZADO: Mutex<Option<std::time::Instant>> = Mutex::new(None);
    let dir = SocketAddr::from(([127, 0, 0, 1], SAM_CLIC_PUERTO));
    if TcpStream::connect_timeout(&dir, std::time::Duration::from_millis(150)).is_ok() { return "listo"; }
    let mut l = LANZADO.lock().unwrap();
    if l.map_or(false, |t| t.elapsed() < std::time::Duration::from_secs(40)) { return "arrancando"; }   // ya se lanzo: el modelo tarda unos segundos en cargar
    // El mismo Python con GPU que usa el sidecar (sidecar\gpu\python.txt).
    let py = std::env::var_os("FLOR_SAM_PY").map(PathBuf::from)
        .or_else(|| sidecar_exe().parent().and_then(|d| std::fs::read_to_string(d.join(r"gpu\python.txt")).ok()).map(|s| PathBuf::from(s.trim())))
        .unwrap_or_else(|| PathBuf::from("python"));
    let log = std::fs::File::create(raiz.join("sam_clic.log")).ok();
    let mut c = Command::new(py);
    c.arg(raiz.join("sam_clic.py")).arg("--padre").arg(std::process::id().to_string()).current_dir(raiz).stdin(Stdio::null())
        .env("FLOR_MODELS_DIR", modelos_dir());
    if let Some(f) = log { if let Ok(g) = f.try_clone() { c.stdout(g); } c.stderr(f); }
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
    match c.spawn() {
        Ok(_) => { *l = Some(std::time::Instant::now()); "arrancando" }
        Err(e) => { eprintln!("no pude lanzar sam_clic: {e}"); "error" }
    }
}

fn abrir_etiquetas(app: &AppHandle) {
    en_hilo_ventanas(app, abrir_etiquetas_ya);
}
fn abrir_etiquetas_ya(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("etiquetas") {
        sin_acento_paleta(app, &w);
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let ((pr, pg, pb), _) = colores_paleta(app);
    let url = if cfg!(windows) { "http://etq.localhost/" } else { "etq://localhost/" };
    let creada = WebviewWindowBuilder::new(app, "etiquetas", WebviewUrl::External(url.parse().unwrap()))
        .title("Wallposelenia · Etiquetar regiones")
        .inner_size(1280.0, 720.0)         // 820 se salia por debajo de la barra de tareas (pantalla 1080p al 125 %); 720 es lo que usa el Studio
        .min_inner_size(1000.0, 560.0)
        .center()
        .background_color(tauri::window::Color(pr, pg, pb, 255)) // como el Studio: paleta activa desde el primer cuadro
        .theme(Some(tauri::Theme::Dark))
        .build();
    match creada {
        Ok(w) => sin_acento_paleta(app, &w),
        Err(e) => eprintln!("no pude abrir el etiquetado: {e}"),
    }
}

// ---------- Herramientas nativas: Barra de tareas de Windows, Menú rápido y Barra superior por tema (src/temas_shell.rs) ----------

struct BarraTareasEstado(Mutex<BarraTareasCfg>);
struct TemasShellEstado(Mutex<AlmacenShell>);
/// Contador de generación para evitar locks y clones de `BarraTareasCfg` en los bucles de vigilancia en reposo.
pub(crate) static SHELL_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn barra_tareas_ruta() -> Option<PathBuf> { flor("barra_tareas.json") }
fn temas_shell_ruta() -> Option<PathBuf> { flor("temas_shell.json") }

fn temas_shell_cargar_disco() -> AlmacenShell {
    let Some(r_temas) = temas_shell_ruta() else { return AlmacenShell::default() };
    let r_legado = barra_tareas_ruta();
    let existe_temas = r_temas.is_file();
    let mut alm = temas_shell::cargar_en(&r_temas, r_legado.as_deref(), barra_apagada());
    if !existe_temas {
        #[cfg(windows)]
        { alm.por_defecto.auto_ocultar = barra_tareas_leer_autohide(); }
    }
    // Una sola vez (v1.0.5): la barra pasa a verse encima de las ventanas, ahora que reserva su sitio y no tapa.
    // Quien la quiera solo en el escritorio la vuelve a desmarcar y se respeta.
    if !marca("barra_reserva") {
        alm.por_defecto.barra_encima = true;
        alm.por_tema.values_mut().for_each(|c| c.barra_encima = true);
        temas_shell_guardar_disco(&alm);
        poner_marca("barra_reserva", true);
    }
    alm
}

fn temas_shell_guardar_disco(alm: &AlmacenShell) {
    if let Some(r) = temas_shell_ruta() {
        let _ = temas_shell::guardar_en(&r, alm);
    }
}

#[cfg_attr(not(feature = "prueba"), allow(dead_code))]
fn barra_tareas_cargar_disco() -> BarraTareasCfg {
    let mut cfg = barra_tareas_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .map(|v| BarraTareasCfg::from_json(&v))
        .unwrap_or_default();
    #[cfg(windows)]
    { cfg.auto_ocultar = barra_tareas_leer_autohide(); }
    cfg
}

fn barra_tareas_guardar_disco(cfg: &BarraTareasCfg) {
    if let Some(r) = barra_tareas_ruta() {
        temas_shell::guardar_legado_en(&r, cfg);
    }
}

#[cfg(windows)]
fn barra_tareas_leer_autohide() -> bool {
    use windows::Win32::UI::Shell::*;
    unsafe {
        let mut abd = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() };
        (SHAppBarMessage(ABM_GETSTATE, &mut abd) & (ABS_AUTOHIDE as usize)) != 0
    }
}

#[cfg(windows)]
fn barra_tareas_poner_autohide(on: bool) {
    use windows::Win32::{Foundation::LPARAM, UI::{Shell::*, WindowsAndMessaging::FindWindowW}};
    use windows::core::w;
    unsafe {
        let Ok(hw) = FindWindowW(w!("Shell_TrayWnd"), None) else { return };
        let mut abd = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: hw,
            lParam: LPARAM(if on { ABS_AUTOHIDE as isize } else { 0 }),
            ..Default::default()
        };
        let _ = SHAppBarMessage(ABM_SETSTATE, &mut abd);
    }
}

#[cfg(windows)]
fn barra_tareas_poner_alineacion(al: &str) {
    use std::os::windows::process::CommandExt;
    use windows::Win32::{Foundation::*, UI::WindowsAndMessaging::*};
    let val = if al == "izquierda" { "0" } else { "1" };
    let mut c = Command::new("reg.exe");
    c.args(["add", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "/v", "TaskbarAl", "/t", "REG_DWORD", "/d", val, "/f"]);
    c.creation_flags(0x0800_0000);
    let _ = c.status();
    let msg: Vec<u16> = "TraySettings\0".encode_utf16().collect();
    unsafe {
        let _ = SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, WPARAM(0), LPARAM(msg.as_ptr() as isize), SMTO_ABORTIFHUNG, 500, None);
    }
}

fn ttb_info_sin_cache() -> Option<(PathBuf, Option<String>)> {
    if let Ok(loc) = std::env::var("LOCALAPPDATA") {
        let pkgs = PathBuf::from(&loc).join("Packages");
        if let Ok(rd) = std::fs::read_dir(&pkgs) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if n.to_ascii_lowercase().contains("translucenttb") {
                    // TranslucentTB Store lee RoamingState\settings.json (no LocalState)
                    return Some((e.path().join("RoamingState").join("settings.json"), Some(n)));
                }
            }
        }
    }
    if let Ok(roa) = std::env::var("APPDATA") {
        let p = PathBuf::from(roa).join("TranslucentTB").join("settings.json");
        if p.parent().is_some_and(|d| d.is_dir()) { return Some((p, None)); }
    }
    None
}

/// Cachea la ruta de TranslucentTB durante 60 s para no escanear `%LOCALAPPDATA%\Packages` en cada lectura/guardado.
fn ttb_info() -> Option<(PathBuf, Option<String>)> {
    static CACHE: std::sync::OnceLock<Mutex<Option<(std::time::Instant, Option<(PathBuf, Option<String>)>)>>> = std::sync::OnceLock::new();
    let m = CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(g) = m.lock() {
        if let Some((t, ref v)) = *g {
            if t.elapsed() < std::time::Duration::from_secs(60) {
                return v.clone();
            }
        }
    }
    let res = ttb_info_sin_cache();
    if let Ok(mut g) = m.lock() {
        *g = Some((std::time::Instant::now(), res.clone()));
    }
    res
}

fn ttb_settings_ruta() -> Option<PathBuf> { ttb_info().map(|(p, _)| p) }

#[cfg(windows)]
fn ttb_esta_corriendo() -> bool {
    use std::os::windows::process::CommandExt;
    let mut c = Command::new("tasklist");
    c.args(["/FI", "IMAGENAME eq TranslucentTB.exe", "/NH"]).creation_flags(0x0800_0000);
    c.output().ok().is_some_and(|o| String::from_utf8_lossy(&o.stdout).to_ascii_lowercase().contains("translucenttb.exe"))
}

#[cfg(windows)]
fn ttb_asegurar_activo(pfn: &Option<String>) {
    static VERIFICADO: std::sync::OnceLock<Mutex<Option<std::time::Instant>>> = std::sync::OnceLock::new();
    let m = VERIFICADO.get_or_init(|| Mutex::new(None));
    if let Ok(g) = m.lock() {
        if g.is_some_and(|t| t.elapsed() < std::time::Duration::from_secs(15)) {
            return;
        }
    }
    if ttb_esta_corriendo() {
        if let Ok(mut g) = m.lock() { *g = Some(std::time::Instant::now()); }
        return;
    }
    if let Some(pkg) = pfn {
        let _ = Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{pkg}!TranslucentTB")).spawn();
        if let Ok(mut g) = m.lock() { *g = Some(std::time::Instant::now()); }
    }
}

fn ttb_escribir_config(app: &AppHandle, cfg: &BarraTareasCfg) -> bool {
    let Some((fp, pfn)) = ttb_info() else { return false };
    let ((r, g, b), _) = colores_paleta(app);
    let alfa = ((cfg.opacidad.min(100) as u32) * 255 / 100) as u8;
    let hex_col = |a: u8| format!("#{r:02X}{g:02X}{b:02X}{a:02X}");
    let (acc, col) = match cfg.modo.as_str() {
        "transparente" | "isla" => ("clear", "#00000000".to_string()),
        "acrilico" => ("acrylic", hex_col(alfa.max(24))),
        "blur" => ("blur", hex_col(alfa)),
        _ => ("normal", "#00000000".to_string()),
    };
    let crudo = std::fs::read_to_string(&fp).unwrap_or_default();
    let limpio: String = crudo.lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n");
    let mut doc: serde_json::Value = serde_json::from_str(&limpio).unwrap_or_else(|_| serde_json::json!({}));
    doc["desktop_appearance"] = serde_json::json!({
        "accent": acc, "color": col, "show_peek": false, "show_line": false, "blur_radius": 9.0
    });
    if let Some(vw) = doc.get_mut("visible_window_appearance").and_then(|v| v.as_object_mut()) {
        vw.insert("enabled".into(), serde_json::json!(false));
        vw.insert("accent".into(), serde_json::json!(acc));
        vw.insert("color".into(), serde_json::json!(col));
        vw.insert("show_line".into(), serde_json::json!(false));
    }
    if let Some(mw) = doc.get_mut("maximized_window_appearance").and_then(|v| v.as_object_mut()) {
        mw.insert("enabled".into(), serde_json::json!(cfg.dinamica && acc != "normal"));
        mw.insert("accent".into(), serde_json::json!("acrylic"));
        mw.insert("color".into(), serde_json::json!(hex_col(225)));
        mw.insert("show_line".into(), serde_json::json!(false));
    } else {
        doc["maximized_window_appearance"] = serde_json::json!({
            "enabled": cfg.dinamica && acc != "normal", "accent": "acrylic", "color": hex_col(225),
            "show_peek": true, "show_line": false, "blur_radius": 9.0,
            "rules": { "window_class": {}, "window_title": {}, "process_name": {} }
        });
    }
    if let Some(p) = fp.parent() { let _ = std::fs::create_dir_all(p); }
    let ok = std::fs::write(&fp, serde_json::to_string_pretty(&doc).unwrap_or_default()).is_ok();
    #[cfg(windows)]
    if ok && acc != "normal" {
        ttb_asegurar_activo(&pfn);
    }
    ok
}

#[cfg(windows)]
fn aplicar_hw_barra_win11(hw: windows::Win32::Foundation::HWND, ocultar_total: bool, flotante: bool) {
    use windows::Win32::{Foundation::*, Graphics::Gdi::*, UI::WindowsAndMessaging::*};
    unsafe {
        if ocultar_total {
            let _ = ShowWindow(hw, SW_HIDE);
            return;
        }
        if !IsWindowVisible(hw).as_bool() {
            let _ = ShowWindow(hw, SW_SHOW);
        }
        // NUNCA atenuar iconos con WS_EX_LAYERED: restaurar siempre alfa 100 % nitido
        let ex = GetWindowLongW(hw, GWL_EXSTYLE);
        if (ex & (WS_EX_LAYERED.0 as i32)) != 0 {
            let _ = SetLayeredWindowAttributes(hw, COLORREF(0), 255, LWA_ALPHA);
            SetWindowLongW(hw, GWL_EXSTYLE, ex & !(WS_EX_LAYERED.0 as i32));
        }
        if flotante {
            let mut r = RECT::default();
            if GetWindowRect(hw, &mut r).is_ok() {
                let w = (r.right - r.left).max(100);
                let h = (r.bottom - r.top).max(24);
                let mx = (w / 18).clamp(16, 120);
                let rgn = CreateRoundRectRgn(mx, 3, w - mx, h - 3, 24, 24);
                if !rgn.is_invalid() {
                    let _ = SetWindowRgn(hw, Some(rgn), true);
                }
            }
        } else {
            let _ = SetWindowRgn(hw, None, true);
        }
    }
}

#[cfg(windows)]
fn aplicar_barra_tareas(_app: &AppHandle, cfg: &BarraTareasCfg) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW};
    use windows::core::w;
    let tapado = cfg.dinamica && escritorio_tapado();
    let ocultar_total = cfg.modo == "oculta";
    let flotante = !ocultar_total && !tapado && (cfg.flotante || cfg.modo == "isla");
    unsafe {
        if let Ok(hw) = FindWindowW(w!("Shell_TrayWnd"), None) {
            if !hw.0.is_null() { aplicar_hw_barra_win11(hw, ocultar_total, flotante); }
        }
        let mut prev = HWND::default();
        while let Ok(sec) = FindWindowExW(None, Some(prev), w!("Shell_SecondaryTrayWnd"), None) {
            if sec.0.is_null() { break; }
            aplicar_hw_barra_win11(sec, ocultar_total, flotante);
            prev = sec;
        }
    }
}

#[cfg(windows)]
fn barra_tareas_restaurar_normal() {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW};
    use windows::core::w;
    unsafe {
        if let Ok(hw) = FindWindowW(w!("Shell_TrayWnd"), None) {
            if !hw.0.is_null() { aplicar_hw_barra_win11(hw, false, false); }
        }
        let mut prev = HWND::default();
        while let Ok(sec) = FindWindowExW(None, Some(prev), w!("Shell_SecondaryTrayWnd"), None) {
            if sec.0.is_null() { break; }
            aplicar_hw_barra_win11(sec, false, false);
            prev = sec;
        }
    }
}

#[cfg(windows)]
fn vigilar_barra_tareas(app: AppHandle) {
    std::thread::spawn(move || {
        // Al arrancar, asegurar que los iconos de Windows queden 100 % nitidos (sin WS_EX_LAYERED residual)
        let mut gen = SHELL_GEN.load(Ordering::Acquire);
        let mut cfg = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
        aplicar_barra_tareas(&app, &cfg);
        if cfg.modo != "normal" { let _ = ttb_escribir_config(&app, &cfg); }
        loop {
            std::thread::sleep(std::time::Duration::from_millis(500));
            let g_act = SHELL_GEN.load(Ordering::Acquire);
            if g_act != gen {
                gen = g_act;
                cfg = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
            }
            if cfg.modo == "oculta" || cfg.modo == "isla" || cfg.flotante {
                aplicar_barra_tareas(&app, &cfg);
            }
        }
    });
}

fn shell_cfg_respuesta(app: &AppHandle, tema_opt: Option<&str>, ttb_ok: bool) -> serde_json::Value {
    let tema_activo = activo(app.clone());
    let tema_obj = tema_opt
        .filter(|t| temas_shell::tema_valido(t))
        .map(String::from)
        .or_else(|| tema_activo.clone());
    let (cfg, personalizado, lista_pers) = if let Some(st) = app.try_state::<TemasShellEstado>() {
        let alm = st.0.lock().unwrap();
        let (c, p) = alm.resolver(tema_obj.as_deref());
        (c, p, alm.temas_personalizados())
    } else {
        (app.state::<BarraTareasEstado>().0.lock().unwrap().clone(), false, Vec::new())
    };
    let mut v = cfg.to_json();
    #[cfg(windows)]
    { v["tema_claro"] = serde_json::json!(cristal::tema_claro()); }
    v["ttb_detectado"] = serde_json::json!(ttb_ok || ttb_settings_ruta().is_some());
    v["barra_visible"] = serde_json::json!(app.get_webview_window("barra").is_some());
    v["tema"] = serde_json::json!(tema_obj);
    v["tema_activo"] = serde_json::json!(tema_activo);
    v["tema_personalizado"] = serde_json::json!(personalizado);
    v["temas_personalizados"] = serde_json::json!(lista_pers);
    v
}

fn emitir_shell_cfg(app: &AppHandle, tema_opt: Option<&str>) {
    let payload = shell_cfg_respuesta(app, tema_opt, false);
    let _ = app.emit("shell_cfg", payload);
}

/// Aplica en vivo únicamente las partes del shell que realmente cambiaron (cero I/O o spawns redundantes).
async fn aplicar_shell_cfg(app: &AppHandle, nuevo: BarraTareasCfg, emitir: bool, cambio_tema: bool) -> bool {
    let previo = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
    let cambio_algo = nuevo != previo;
    if cambio_algo {
        *app.state::<BarraTareasEstado>().0.lock().unwrap() = nuevo.clone();
        SHELL_GEN.fetch_add(1, Ordering::Release);
        barra_tareas_guardar_disco(&nuevo);
    }
    let cambio_ttb = nuevo.modo != previo.modo
        || nuevo.opacidad != previo.opacidad
        || nuevo.dinamica != previo.dinamica
        || (cambio_tema && nuevo.modo != "normal");
    let ttb_ok = if cambio_ttb {
        ttb_escribir_config(app, &nuevo)
    } else {
        ttb_settings_ruta().is_some()
    };
    #[cfg(windows)]
    {
        if nuevo.auto_ocultar != previo.auto_ocultar {
            barra_tareas_poner_autohide(nuevo.auto_ocultar);
        }
        if nuevo.alineacion != previo.alineacion {
            barra_tareas_poner_alineacion(&nuevo.alineacion);
        }
        if nuevo.modo != previo.modo || nuevo.flotante != previo.flotante || nuevo.dinamica != previo.dinamica {
            aplicar_barra_tareas(app, &nuevo);
        }
    }
    let recrear_barra = nuevo.barra_pos != previo.barra_pos || nuevo.barra_encima != previo.barra_encima;
    let cambio_barra = recrear_barra || nuevo.barra_opacidad != previo.barra_opacidad || nuevo.barra_efecto != previo.barra_efecto;
    if nuevo.barra_activa != previo.barra_activa {
        poner_marca("sin_barra", !nuevo.barra_activa);
    }
    let en_solo_fondo = app.try_state::<Control>().is_some_and(|c| c.solo_fondo.load(Ordering::SeqCst));
    let modo_ventana = app.try_state::<Cfg>().is_some_and(|c| c.ventana);
    if !nuevo.barra_activa {
        if let Some(w) = app.get_webview_window("barra") {
            let _ = en_hilo_ventanas(app, move |a| cerrar_y_esperar(a, w)).join();
        }
    } else if !en_solo_fondo && !modo_ventana {
        if app.get_webview_window("barra").is_none() {
            let _ = poner_barra(app).join();
        } else if recrear_barra {
            recolocar_barra(app, &nuevo, true);
        } else if cambio_barra && !emitir {
            recolocar_barra(app, &nuevo, false);
        }
    }
    if emitir && (cambio_algo || cambio_tema) {
        emitir_shell_cfg(app, None);
    }
    ttb_ok
}

/// Al cambiar de fondo/tema, carga automáticamente su perfil guardado (o el por defecto) y lo aplica en vivo.
async fn aplicar_tema_shell_actual(app: &AppHandle, nombre: &str) {
    let Some(st) = app.try_state::<TemasShellEstado>() else { return };
    let (cfg, _) = st.0.lock().unwrap().resolver(Some(nombre));
    let _ = aplicar_shell_cfg(app, cfg, true, true).await;
}

#[tauri::command]
fn barra_tareas_leer(app: AppHandle, tema: Option<String>) -> serde_json::Value {
    shell_cfg_respuesta(&app, tema.as_deref(), false)
}

#[tauri::command]
async fn barra_tareas_guardar(app: AppHandle, cfg: serde_json::Value, tema: Option<String>) -> Result<serde_json::Value, String> {
    let tema_activo = activo(app.clone());
    let objetivo = tema
        .filter(|t| temas_shell::tema_valido(t))
        .or_else(|| tema_activo.clone());
    let es_activo = objetivo == tema_activo;
    let nuevo = if let Some(st) = app.try_state::<TemasShellEstado>() {
        let mut alm = st.0.lock().unwrap();
        let (c, _) = alm.parchar(objetivo.as_deref(), &cfg);
        temas_shell_guardar_disco(&alm);
        c
    } else {
        BarraTareasCfg::from_json(&cfg)
    };
    let ttb_ok = if es_activo {
        aplicar_shell_cfg(&app, nuevo, true, false).await
    } else {
        emitir_shell_cfg(&app, None);
        false
    };
    Ok(shell_cfg_respuesta(&app, objetivo.as_deref(), ttb_ok))
}

#[tauri::command]
async fn barra_tareas_parche(window: tauri::WebviewWindow, app: AppHandle, cambios: serde_json::Value, tema: Option<String>) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio", "menu", "barra"])?;
    barra_tareas_guardar(app, cambios, tema).await
}

#[tauri::command]
async fn barra_tareas_aplicar_todos(window: tauri::WebviewWindow, app: AppHandle, cfg: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio", "menu"])?;
    let tema_activo = activo(app.clone());
    let nuevo = {
        let st = app.state::<TemasShellEstado>();
        let mut alm = st.0.lock().unwrap();
        let (mut base, _) = alm.resolver(tema_activo.as_deref());
        if let Some(ref c) = cfg {
            base.aplicar_parche(c);
        }
        alm.aplicar_a_todos(base.clone());
        temas_shell_guardar_disco(&alm);
        base
    };
    let ttb_ok = aplicar_shell_cfg(&app, nuevo, true, true).await;
    Ok(shell_cfg_respuesta(&app, None, ttb_ok))
}

#[tauri::command]
async fn barra_tareas_restablecer_tema(window: tauri::WebviewWindow, app: AppHandle, tema: Option<String>) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio", "menu"])?;
    let tema_activo = activo(app.clone());
    let objetivo = tema
        .filter(|t| temas_shell::tema_valido(t))
        .or_else(|| tema_activo.clone())
        .ok_or_else(|| "no hay un tema activo para restablecer".to_string())?;
    let es_activo = tema_activo.as_deref() == Some(objetivo.as_str());
    let restaurado = {
        let st = app.state::<TemasShellEstado>();
        let mut alm = st.0.lock().unwrap();
        let def = alm.restablecer_tema(&objetivo);
        temas_shell_guardar_disco(&alm);
        def
    };
    let ttb_ok = if es_activo {
        aplicar_shell_cfg(&app, restaurado, true, true).await
    } else {
        emitir_shell_cfg(&app, None);
        false
    };
    Ok(shell_cfg_respuesta(&app, Some(&objetivo), ttb_ok))
}

// ---------- Widgets nativos en Rust (10 diseños ornamentales + widgets propios del usuario) ----------

struct WidgetsRustEstado(Mutex<widgets_rust::AlmacenWidgets>);

fn widgets_rust_almacen_ruta() -> Option<PathBuf> {
    flor("widgets_temas.json")
}

fn widgets_rust_cargar_disco() -> widgets_rust::AlmacenWidgets {
    widgets_rust_almacen_ruta()
        .map(|p| widgets_rust::cargar_almacen_en(&p))
        .unwrap_or_default()
}

fn widgets_rust_guardar_disco(alm: &widgets_rust::AlmacenWidgets) {
    if let Some(p) = widgets_rust_almacen_ruta() {
        let _ = widgets_rust::guardar_almacen_en(&p, alm);
    }
}

fn widgets_usuario_dir() -> Result<PathBuf, String> {
    let dir = flor("widgets_usuario").ok_or_else(|| "sin %LOCALAPPDATA%".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn poner_widgets_capa_ya(app: &AppHandle) {
    if app.get_webview_window("widgets_capa").is_some() {
        let _ = app.emit("widgets_rust_cfg", ());
        return;
    }
    let Some(m) = app.primary_monitor().ok().flatten() else { return };
    let esc = m.scale_factor();
    let pos = m.position();
    let tam = m.size();
    let creada = WebviewWindowBuilder::new(app, "widgets_capa", WebviewUrl::App("widgets_capa.html".into()))
        .title("Wallposelenia · widgets")
        .inner_size(tam.width as f64 / esc, tam.height as f64 / esc)
        .position(pos.x as f64 / esc, pos.y as f64 / esc)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(false)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .build();
    match creada {
        Ok(w) => {
            let _ = w.set_size(tauri::PhysicalSize::new(tam.width, tam.height));
            let _ = w.set_position(tauri::PhysicalPosition::new(pos.x, pos.y));
            let _ = w.set_ignore_cursor_events(true);
            #[cfg(windows)]
            {
                sin_titulo_fantasma(&w);
                sin_foco(&w);
                // bajo los iconos: en el mismo WorkerW que el fondo y por encima de él
                if let Err(e) = w.hwnd().map_err(|e| e.to_string()).and_then(|h| bajo_iconos(h.0 as isize, *pos, *tam)) {
                    eprintln!("flor_shell: widgets sobre los iconos ({e})");
                }
                al_fondo(&w);
                if escritorio_tapado() || app.state::<Control>().solo_fondo.load(Ordering::SeqCst) {
                    ocultar(&w);
                }
            }
        }
        Err(e) => eprintln!("no pude crear la capa de widgets Rust: {e}"),
    }
}

/// Abre, actualiza o cierra la ventana transparente `widgets_capa` según si el fondo activo tiene widgets Rust colocados.
fn sincronizar_widgets_capa(app: &AppHandle) {
    if app.state::<Cfg>().ventana {
        return;
    }
    let tema = activo(app.clone());
    let hay = app
        .try_state::<WidgetsRustEstado>()
        .map(|st| !st.0.lock().unwrap().leer(tema.as_deref()).is_empty())
        .unwrap_or(false);
    if hay {
        en_hilo_ventanas(app, poner_widgets_capa_ya);
    } else {
        WIDGETS_AUDIO.store(false, Ordering::Relaxed);
        if let Some(w) = app.get_webview_window("widgets_capa") {
            en_hilo_ventanas(app, move |a| {
                cerrar_y_esperar(a, w);
            });
        }
    }
}

#[tauri::command]
fn widgets_rust_catalogo() -> Vec<serde_json::Value> {
    let mut todos = widgets_rust::catalogo_integrado();
    if let Ok(dir) = widgets_usuario_dir() {
        todos.extend(widgets_rust::cargar_usuario_en(&dir));
    }
    todos.into_iter().map(|w| w.to_json()).collect()
}

#[tauri::command]
fn widgets_rust_leer(app: AppHandle, tema: Option<String>) -> Vec<serde_json::Value> {
    let objetivo = tema
        .filter(|t| temas_shell::tema_valido(t))
        .or_else(|| activo(app.clone()));
    let Some(st) = app.try_state::<WidgetsRustEstado>() else {
        return Vec::new();
    };
    let res = st
        .0
        .lock()
        .unwrap()
        .leer(objetivo.as_deref())
        .into_iter()
        .map(|i| i.to_json())
        .collect();
    res
}

#[tauri::command]
fn widgets_rust_guardar(window: tauri::WebviewWindow, app: AppHandle, lista: Vec<serde_json::Value>, tema: Option<String>) -> Result<Vec<serde_json::Value>, String> {
    solo_desde(&window, &["studio", "menu"])?;
    let tema_activo = activo(app.clone());
    let objetivo = tema
        .filter(|t| temas_shell::tema_valido(t))
        .or_else(|| tema_activo.clone())
        .ok_or_else(|| "no hay un tema seleccionado".to_string())?;
    let limpias: Vec<widgets_rust::WidgetInst> = lista
        .iter()
        .take(24)
        .filter_map(widgets_rust::WidgetInst::from_json)
        .collect();
    if let Some(st) = app.try_state::<WidgetsRustEstado>() {
        let mut alm = st.0.lock().unwrap();
        alm.guardar(&objetivo, limpias.clone());
        widgets_rust_guardar_disco(&alm);
    }
    if tema_activo.as_deref() == Some(objetivo.as_str()) {
        sincronizar_widgets_capa(&app);
    }
    let _ = app.emit("widgets_rust_cfg", ());
    Ok(limpias.into_iter().map(|i| i.to_json()).collect())
}

#[tauri::command]
fn widgets_rust_crear_usuario(window: tauri::WebviewWindow, app: AppHandle, def: serde_json::Value) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let dir = widgets_usuario_dir()?;
    let creado = widgets_rust::guardar_usuario_en(&dir, &def)?;
    let _ = app.emit("widgets_rust_cfg", ());
    Ok(creado.to_json())
}

#[tauri::command]
fn widgets_rust_borrar_usuario(window: tauri::WebviewWindow, app: AppHandle, id: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    let dir = widgets_usuario_dir()?;
    widgets_rust::borrar_usuario_en(&dir, &id)?;
    let _ = app.emit("widgets_rust_cfg", ());
    Ok(())
}

#[tauri::command]
fn widgets_rust_abrir_carpeta(window: tauri::WebviewWindow) -> Result<String, String> {
    solo_desde(&window, &["studio"])?;
    let dir = widgets_usuario_dir()?;
    let guia = dir.join("LEEME_WIDGETS.txt");
    if !guia.exists() {
        let _ = std::fs::write(
            &guia,
            "Wallposelenia Studio - Carpeta de widgets propios\r\n\
             ================================================\r\n\r\n\
             Cada carpeta aqui dentro es un widget propio con un archivo widget.json.\r\n\
             Tambien puedes crear widgets visualmente desde Studio > Widgets > + Anadir > Mis widgets.\r\n\r\n\
             Variables disponibles en titulo, valor, subtitulo, barra o plantilla.html:\r\n\
             {{hora}}, {{fecha}}, {{saludo}}, {{cpu}}, {{ram}}, {{gpu}}, {{bateria}}, {{cancion}}, {{artista}}, {{tema}}, {{clima}}, {{ciudad}}\r\n\r\n\
             Ornamentos disponibles: filigrana, lunar, prisma, gema, limpio\r\n",
        );
    }
    #[cfg(windows)]
    {
        let _ = Command::new("explorer").arg(&dir).spawn();
    }
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
async fn widgets_rust_importar(window: tauri::WebviewWindow, app: AppHandle) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let dest_dir = widgets_usuario_dir()?;
    let res: Result<Option<String>, String> = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let ps = r#"
Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Importar widget propio (widget.json)'
$d.Filter = 'Widget Wallposelenia (widget.json)|*.json'
if ($d.ShowDialog() -ne 'OK') { exit 0 }
Write-Output $d.FileName
"#;
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", ps])
                .creation_flags(0x0800_0000);
            let o = c.output().map_err(|e| e.to_string())?;
            let ruta = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if ruta.is_empty() { return Ok(None); }
            let p = PathBuf::from(&ruta);
            let txt = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
            let mut val: serde_json::Value = serde_json::from_str(&txt).map_err(|e| format!("JSON no válido: {e}"))?;
            if let Some(parent) = p.parent() {
                if let Some(html_f) = val.get("plantilla").and_then(|v| v.as_str()).filter(|s| !s.is_empty() && !s.contains("..") && !s.contains(['/', '\\'])) {
                    if let Ok(h) = std::fs::read_to_string(parent.join(html_f)) {
                        val["html_custom"] = serde_json::json!(h);
                    }
                }
                if let Some(css_f) = val.get("estilo").and_then(|v| v.as_str()).filter(|s| !s.is_empty() && !s.contains("..") && !s.contains(['/', '\\'])) {
                    if let Ok(cs) = std::fs::read_to_string(parent.join(css_f)) {
                        val["css_custom"] = serde_json::json!(cs);
                    }
                }
            }
            let creado = widgets_rust::guardar_usuario_en(&dest_dir, &val)?;
            Ok(Some(creado.id))
        }
        #[cfg(not(windows))]
        Err("solo en Windows".into())
    }).await.map_err(|e| e.to_string())?;
    let Some(id) = res? else { return Ok(serde_json::json!({ "cancelado": true })); };
    let _ = app.emit("widgets_rust_cfg", ());
    avisar(&app, "Widget importado", "Ya está disponible en Mis widgets", 2000);
    Ok(serde_json::json!({ "ok": true, "id": id }))
}

/// Instantánea ligera (<2 ms) con los datos vivos para los widgets Rust del escritorio y Studio.
#[tauri::command]
async fn widgets_rust_datos(app: AppHandle) -> serde_json::Value {
    let tema = activo(app.clone()).unwrap_or_default();
    let (cpu, ram, bat, cargando) = leer_metricas_nativas();
    let disco = leer_disco_c_pct();
    let notas: Vec<String> = notas_leer()
        .into_iter()
        .filter(|n| !n.get("hecha").and_then(|v| v.as_bool()).unwrap_or(false))
        .filter_map(|n| n.get("texto").and_then(|v| v.as_str()).map(String::from))
        .take(3)
        .collect();
    let mut cancion = String::new();
    let mut artista = String::new();
    let mut sonando = false;
    let mut progreso = 0.0f64;
    if let Ok(Some((tit, art, play, _))) = medios(None).await {
        cancion = tit;
        artista = art;
        sonando = play;
        if let Ok(Some((pos, dur))) = medios_tiempo().await {
            if dur > 0.5 {
                progreso = (pos / dur * 100.0).clamp(0.0, 100.0);
            }
        }
    }
    serde_json::json!({
        "tema": tema,
        "cpu": cpu.round(),
        "ram": ram.round(),
        "disco": disco,
        "bateria": bat,
        "cargando": cargando,
        "cancion": cancion,
        "artista": artista,
        "sonando": sonando,
        "progreso": progreso.round(),
        "notas": notas,
    })
}

// ---------- Captura de pantalla (completa / región / cuentagotas) ----------

struct CapturaFrame {
    w: u32,
    h: u32,
    bgra: Vec<u8>,
    png: Vec<u8>,
    modo: String,
    studio_estaba: bool,
}

struct CapturaCache(Mutex<Option<CapturaFrame>>);

/// Carpeta de la app en Imágenes, Vídeos y Música.
const CARPETA_USUARIO: &str = "Wallposelenia";

/// Hasta el 10-12 la app se llamaba ptrp y guardaba en `Imágenes\ptrp`, `Vídeos\ptrp` y `Música\ptrp`: lo mueve a la carpeta nueva.
/// Si un archivo ya existe en la nueva no se pisa: se queda en la vieja, que solo se borra si queda vacía.
fn mudar_carpetas_viejas(home: &std::path::Path) {
    for sub in ["Pictures", "Videos", "Music"] {
        let (vieja, nueva) = (home.join(sub).join("ptrp"), home.join(sub).join(CARPETA_USUARIO));
        if !vieja.is_dir() { continue; }
        if !nueva.exists() && std::fs::rename(&vieja, &nueva).is_ok() { continue; }
        let _ = std::fs::create_dir_all(&nueva);
        for e in std::fs::read_dir(&vieja).into_iter().flatten().flatten() {
            let destino = nueva.join(e.file_name());
            if !destino.exists() { let _ = std::fs::rename(e.path(), destino); }
        }
        let _ = std::fs::remove_dir(&vieja);
    }
}

#[cfg(test)]
mod pruebas_mudanza {
    #[test]
    fn mueve_sin_pisar() {
        let h = std::env::temp_dir().join(format!("wps_mudanza_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&h);
        let (vp, nv, vm) = (h.join("Pictures/ptrp"), h.join("Videos/Wallposelenia"), h.join("Music/ptrp"));
        for d in [&vp, &nv, &vm, &h.join("Videos/ptrp")] { std::fs::create_dir_all(d).unwrap(); }
        std::fs::write(vp.join("a.png"), "a").unwrap();
        std::fs::write(h.join("Videos/ptrp/v.mp4"), "viejo").unwrap();
        std::fs::write(h.join("Videos/ptrp/x.mp4"), "x").unwrap();
        std::fs::write(nv.join("v.mp4"), "nuevo").unwrap();
        super::mudar_carpetas_viejas(&h);
        assert_eq!(std::fs::read_to_string(h.join("Pictures/Wallposelenia/a.png")).unwrap(), "a");
        assert!(!vp.exists() && !vm.exists() && h.join("Music/Wallposelenia").is_dir());
        assert_eq!(std::fs::read_to_string(nv.join("v.mp4")).unwrap(), "nuevo");
        assert!(nv.join("x.mp4").exists() && h.join("Videos/ptrp/v.mp4").exists());
        let _ = std::fs::remove_dir_all(&h);
    }
}

fn capturas_dir() -> PathBuf {
    let home = std::env::var("USERPROFILE").unwrap_or_else(|_| ".".into());
    let d = PathBuf::from(home).join("Pictures").join(CARPETA_USUARIO);
    let _ = std::fs::create_dir_all(&d);
    d
}

fn colores_recientes_ruta() -> Option<PathBuf> { flor("colores_recientes.json") }

fn colores_recientes_leer() -> Vec<String> {
    colores_recientes_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn colores_recientes_agregar(hex: &str) {
    let mut v = colores_recientes_leer();
    v.retain(|c| !c.eq_ignore_ascii_case(hex));
    v.insert(0, hex.to_uppercase());
    v.truncate(14);
    if let (Some(r), Ok(s)) = (colores_recientes_ruta(), serde_json::to_string(&v)) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let _ = std::fs::write(r, s);
    }
}

fn bgra_a_png(bgra: &[u8], full_w: u32, full_h: u32, rx: u32, ry: u32, rw: u32, rh: u32) -> Result<Vec<u8>, String> {
    let rw = rw.min(full_w.saturating_sub(rx)).max(1);
    let rh = rh.min(full_h.saturating_sub(ry)).max(1);
    let mut rgba = Vec::with_capacity((rw * rh * 4) as usize);
    for row in 0..rh {
        let base = (((ry + row) * full_w + rx) * 4) as usize;
        for col in 0..rw {
            let i = base + (col * 4) as usize;
            if i + 3 < bgra.len() {
                rgba.push(bgra[i + 2]);
                rgba.push(bgra[i + 1]);
                rgba.push(bgra[i]);
                rgba.push(255);
            }
        }
    }
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, rw, rh);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    let mut wr = enc.write_header().map_err(|e| e.to_string())?;
    wr.write_image_data(&rgba).map_err(|e| e.to_string())?;
    drop(wr);
    Ok(out)
}

#[cfg(windows)]
fn bgra_a_dib(bgra: &[u8], full_w: u32, full_h: u32, rx: u32, ry: u32, rw: u32, rh: u32) -> Vec<u8> {
    use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;
    let rw = rw.min(full_w.saturating_sub(rx)).max(1);
    let rh = rh.min(full_h.saturating_sub(ry)).max(1);
    let hdr = BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: rw as i32,
        biHeight: rh as i32, // bottom-up para CF_DIB estandar
        biPlanes: 1,
        biBitCount: 32,
        biCompression: 0,
        biSizeImage: rw * rh * 4,
        ..Default::default()
    };
    let mut out = Vec::with_capacity(std::mem::size_of::<BITMAPINFOHEADER>() + (rw * rh * 4) as usize);
    let hdr_bytes = unsafe { std::slice::from_raw_parts(&hdr as *const _ as *const u8, std::mem::size_of::<BITMAPINFOHEADER>()) };
    out.extend_from_slice(hdr_bytes);
    for row in (0..rh).rev() {
        let start = (((ry + row) * full_w + rx) * 4) as usize;
        let end = start + (rw * 4) as usize;
        if end <= bgra.len() { out.extend_from_slice(&bgra[start..end]); }
    }
    out
}

#[cfg(windows)]
fn poner_portapapeles(fmt: u32, bytes: &[u8]) -> Result<(), String> {
    use windows::Win32::{Foundation::HANDLE, System::{DataExchange::*, Memory::*}};
    unsafe {
        let mut abierto = false;
        for _ in 0..8 {
            if OpenClipboard(None).is_ok() { abierto = true; break; }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        if !abierto { return Err("no se pudo abrir el portapapeles".into()); }
        let res = (|| -> windows::core::Result<()> {
            EmptyClipboard()?;
            let g = GlobalAlloc(GMEM_MOVEABLE, bytes.len())?;
            let p = GlobalLock(g) as *mut u8;
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
            let _ = GlobalUnlock(g);
            SetClipboardData(fmt, Some(HANDLE(g.0)))?;
            Ok(())
        })();
        let _ = CloseClipboard();
        res.map_err(|e| e.message().to_string())
    }
}

#[cfg(windows)]
fn capturar_monitor_virtual() -> Result<(i32, i32, u32, u32, Vec<u8>), String> {
    use windows::Win32::Graphics::Gdi::*;
    use windows::Win32::UI::WindowsAndMessaging::*;
    unsafe {
        let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1) as u32;
        let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1) as u32;
        let hdc = GetDC(None);
        if hdc.0.is_null() { return Err("GetDC falló".into()); }
        let mem = CreateCompatibleDC(Some(hdc));
        let bmp = CreateCompatibleBitmap(hdc, vw as i32, vh as i32);
        let old = SelectObject(mem, bmp.into());
        let ok = BitBlt(mem, 0, 0, vw as i32, vh as i32, Some(hdc), vx, vy, ROP_CODE(SRCCOPY.0 | CAPTUREBLT.0)).is_ok();
        let mut bi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: vw as i32,
                biHeight: -(vh as i32), // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bgra = vec![0u8; (vw * vh * 4) as usize];
        let lines = if ok { GetDIBits(mem, bmp, 0, vh, Some(bgra.as_mut_ptr().cast()), &mut bi, DIB_RGB_COLORS) } else { 0 };
        SelectObject(mem, old);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(mem);
        ReleaseDC(None, hdc);
        if !ok || lines == 0 { return Err("no se pudo capturar la pantalla".into()); }
        Ok((vx, vy, vw, vh, bgra))
    }
}

fn guardar_png_captura(png_bytes: &[u8]) -> Result<PathBuf, String> {
    let dir = capturas_dir();
    let ts = ahora_ms();
    let fp = dir.join(format!("captura_{ts}.png"));
    std::fs::write(&fp, png_bytes).map_err(|e| format!("no pude guardar la captura: {e}"))?;
    Ok(fp)
}

fn cap_protocolo(app: &AppHandle, uri_path: &str) -> Response<Vec<u8>> {
    let p = uri_path.trim_start_matches('/').split('?').next().unwrap_or("");
    if p == "ultima.png" {
        let bytes = app.state::<CapturaCache>().0.lock().unwrap().as_ref().map(|f| f.png.clone());
        return match bytes {
            Some(b) => Response::builder().header("Content-Type", "image/png").header("Access-Control-Allow-Origin", "http://tauri.localhost").header("Cache-Control", "no-store").body(b).unwrap(),
            None => Response::builder().status(404).body(Vec::new()).unwrap(),
        };
    }
    if let Some(nom) = p.strip_prefix("archivo/") {
        if es_hijo(nom) {
            let fp = capturas_dir().join(nom);
            if let Ok(b) = std::fs::read(&fp) {
                return Response::builder().header("Content-Type", "image/png").header("Cache-Control", "max-age=60").body(b).unwrap();
            }
        }
    }
    Response::builder().status(404).body(Vec::new()).unwrap()
}

#[tauri::command]
async fn capturar_pantalla(app: AppHandle, modo: String, retraso_ms: Option<u64>) -> Result<serde_json::Value, String> {
    if let Some(m) = app.get_webview_window("menu") { let _ = m.hide(); }
    let studio_estaba = app.get_webview_window("studio").and_then(|s| s.is_visible().ok()).unwrap_or(false);
    if studio_estaba {
        if let Some(s) = app.get_webview_window("studio") { let _ = s.hide(); }
    }
    let espera = retraso_ms.unwrap_or(220).clamp(180, 10_000);
    std::thread::sleep(std::time::Duration::from_millis(espera));

    #[cfg(windows)]
    let (vx, vy, vw, vh, bgra) = capturar_monitor_virtual()?;
    #[cfg(not(windows))]
    let (vx, vy, vw, vh, bgra) = (0, 0, 1, 1, vec![0u8; 4]);

    let png_bytes = bgra_a_png(&bgra, vw, vh, 0, 0, vw, vh)?;
    if modo == "completa" {
        let fp = guardar_png_captura(&png_bytes)?;
        #[cfg(windows)]
        {
            let dib = bgra_a_dib(&bgra, vw, vh, 0, 0, vw, vh);
            let _ = poner_portapapeles(windows::Win32::System::Ole::CF_DIB.0 as u32, &dib);
        }
        if studio_estaba {
            if let Some(s) = app.get_webview_window("studio") { let _ = s.show(); let _ = s.set_focus(); }
        }
        let nom = fp.file_name().and_then(|n| n.to_str()).unwrap_or("captura.png").to_string();
        avisar(&app, "Captura guardada y copiada", &nom, 4000);
        return Ok(serde_json::json!({ "ok": true, "archivo": nom, "ruta": fp.to_string_lossy() }));
    }

    *app.state::<CapturaCache>().0.lock().unwrap() = Some(CapturaFrame {
        w: vw, h: vh, bgra, png: png_bytes, modo: modo.clone(), studio_estaba,
    });
    if let Some(old) = app.get_webview_window("captura") { let _ = old.close(); }
    let esc = app.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0);
    let creada = WebviewWindowBuilder::new(&app, "captura", WebviewUrl::App("captura.html".into()))
        .title("Wallposelenia · captura")
        .position(vx as f64 / esc, vy as f64 / esc)
        .inner_size(vw as f64 / esc, vh as f64 / esc)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .build();
    match creada {
        Ok(w) => { let _ = w.set_focus(); Ok(serde_json::json!({ "ok": true, "abierto": true })) }
        Err(e) => {
            if studio_estaba { if let Some(s) = app.get_webview_window("studio") { let _ = s.show(); } }
            Err(format!("no pude abrir el selector de captura: {e}"))
        }
    }
}

#[tauri::command]
fn captura_info(app: AppHandle) -> serde_json::Value {
    let st = app.state::<CapturaCache>();
    let g = st.0.lock().unwrap();
    match g.as_ref() {
        Some(f) => serde_json::json!({ "modo": f.modo, "w": f.w, "h": f.h }),
        None => serde_json::json!({ "modo": "region", "w": 1920, "h": 1080 }),
    }
}

#[tauri::command]
fn captura_cerrar(app: AppHandle) {
    if let Some(w) = app.get_webview_window("captura") { let _ = w.close(); }
    let restaurar = app.state::<CapturaCache>().0.lock().unwrap().take().is_some_and(|f| f.studio_estaba);
    if restaurar {
        if let Some(s) = app.get_webview_window("studio") { let _ = s.show(); let _ = s.set_focus(); }
    }
}

#[tauri::command]
fn captura_recortar(app: AppHandle, x: i32, y: i32, w: i32, h: i32, guardar: bool, usar_en_crear: bool) -> Result<serde_json::Value, String> {
    if let Some(win) = app.get_webview_window("captura") { let _ = win.close(); }
    let frame = app.state::<CapturaCache>().0.lock().unwrap().take().ok_or("no hay captura en memoria")?;
    let rx = x.max(0) as u32;
    let ry = y.max(0) as u32;
    let rw = w.max(1) as u32;
    let rh = h.max(1) as u32;

    #[cfg(windows)]
    {
        let dib = bgra_a_dib(&frame.bgra, frame.w, frame.h, rx, ry, rw, rh);
        let _ = poner_portapapeles(windows::Win32::System::Ole::CF_DIB.0 as u32, &dib);
    }

    let mut ruta_guardada: Option<PathBuf> = None;
    if guardar || usar_en_crear {
        let png = bgra_a_png(&frame.bgra, frame.w, frame.h, rx, ry, rw, rh)?;
        ruta_guardada = Some(guardar_png_captura(&png)?);
    }

    if usar_en_crear {
        if let Some(ref fp) = ruta_guardada {
            *app.state::<Elegida>().0.lock().unwrap() = Some(fp.clone());
            abrir_studio(&app, "crear");
            let _ = app.emit_to("studio", "imagen_elegida", fp.to_string_lossy().to_string());
        }
    } else if frame.studio_estaba {
        if let Some(s) = app.get_webview_window("studio") { let _ = s.show(); let _ = s.set_focus(); }
        let _ = app.emit_to("studio", "capturas_actualizadas", ());
    }

    let msg = match &ruta_guardada {
        Some(fp) => fp.file_name().and_then(|n| n.to_str()).unwrap_or("captura.png").to_string(),
        None => format!("{rw}×{rh} px en el portapapeles"),
    };
    avisar(&app, if guardar { "Recorte guardado y copiado" } else { "Recorte copiado" }, &msg, 3500);
    Ok(serde_json::json!({ "ok": true, "ruta": ruta_guardada.map(|p| p.to_string_lossy().to_string()) }))
}

#[tauri::command]
fn captura_copiar_color(app: AppHandle, hex: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("captura") { let _ = win.close(); }
    let restaurar = app.state::<CapturaCache>().0.lock().unwrap().take().is_some_and(|f| f.studio_estaba);
    let h = hex.trim().to_uppercase();
    #[cfg(windows)]
    {
        let u16s: Vec<u8> = h.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
        poner_portapapeles(windows::Win32::System::Ole::CF_UNICODETEXT.0 as u32, &u16s)?;
    }
    colores_recientes_agregar(&h);
    if restaurar {
        if let Some(s) = app.get_webview_window("studio") { let _ = s.show(); let _ = s.set_focus(); }
        let _ = app.emit_to("studio", "capturas_actualizadas", ());
    }
    avisar(&app, &format!("Color copiado: {h}"), "Listo en el portapapeles", 3000);
    Ok(())
}

#[tauri::command]
fn capturas_recientes() -> serde_json::Value {
    let dir = capturas_dir();
    let mut items: Vec<(u64, String)> = std::fs::read_dir(&dir)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let nom = e.file_name().to_str()?.to_string();
            if !nom.to_ascii_lowercase().ends_with(".png") { return None; }
            let t = e.metadata().ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
            Some((t, nom))
        })
        .collect();
    items.sort_by(|a, b| b.0.cmp(&a.0));
    items.truncate(12);
    serde_json::json!({
        "carpeta": dir.to_string_lossy(),
        "capturas": items.into_iter().map(|(t, n)| serde_json::json!({ "nombre": n, "t": t })).collect::<Vec<_>>(),
        "colores": colores_recientes_leer(),
    })
}

#[tauri::command]
fn captura_accion(app: AppHandle, nombre: String, accion: String) -> Result<(), String> {
    let dir = capturas_dir();
    if accion == "carpeta" {
        let mut c = Command::new("explorer.exe");
        if !nombre.is_empty() && es_hijo(&nombre) && dir.join(&nombre).is_file() {
            c.arg(format!("/select,{}", dir.join(&nombre).to_string_lossy()));
        } else {
            c.arg(&dir);
        }
        c.spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    if !es_hijo(&nombre) { return Err("nombre inválido".into()); }
    let fp = dir.join(&nombre);
    if !fp.is_file() { return Err("el archivo ya no existe".into()); }
    match accion.as_str() {
        "borrar" => {
            std::fs::remove_file(&fp).map_err(|e| e.to_string())?;
        }
        "crear" => {
            *app.state::<Elegida>().0.lock().unwrap() = Some(fp.clone());
            abrir_studio(&app, "crear");
            let _ = app.emit_to("studio", "imagen_elegida", fp.to_string_lossy().to_string());
        }
        "copiar" => {
            let bytes = std::fs::read(&fp).map_err(|e| e.to_string())?;
            let dec = png::Decoder::new(std::io::Cursor::new(bytes));
            let mut reader = dec.read_info().map_err(|e| e.to_string())?;
            let sz = reader.output_buffer_size().ok_or("imagen PNG demasiado grande")?;
            let mut buf = vec![0u8; sz];
            let info = reader.next_frame(&mut buf).map_err(|e| e.to_string())?;
            let mut bgra = Vec::with_capacity((info.width * info.height * 4) as usize);
            match info.color_type {
                png::ColorType::Rgba => {
                    for ch in buf[..info.buffer_size()].chunks_exact(4) { bgra.extend_from_slice(&[ch[2], ch[1], ch[0], ch[3]]); }
                }
                png::ColorType::Rgb => {
                    for ch in buf[..info.buffer_size()].chunks_exact(3) { bgra.extend_from_slice(&[ch[2], ch[1], ch[0], 255]); }
                }
                _ => return Err("formato PNG no soportado para portapapeles".into()),
            }
            #[cfg(windows)]
            {
                let dib = bgra_a_dib(&bgra, info.width, info.height, 0, 0, info.width, info.height);
                poner_portapapeles(windows::Win32::System::Ole::CF_DIB.0 as u32, &dib)?;
            }
        }
        _ => return Err("acción desconocida".into()),
    }
    Ok(())
}

// ---------- Cambiador rápido de ventanas abiertas (prefijo `w` en menu.html) ----------

#[tauri::command]
fn ventanas_abiertas() -> Vec<(isize, String)> {
    #[cfg(windows)]
    {
        use windows::core::BOOL;
        use windows::Win32::{Foundation::*, Graphics::Dwm::*, UI::WindowsAndMessaging::*};
        let mut lista: Vec<(isize, String)> = Vec::new();
        unsafe extern "system" fn cb(hw: HWND, lparam: LPARAM) -> BOOL {
            if !IsWindowVisible(hw).as_bool() { return BOOL(1); }
            let ex = GetWindowLongW(hw, GWL_EXSTYLE) as u32;
            if (ex & WS_EX_TOOLWINDOW.0) != 0 { return BOOL(1); }
            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(hw, DWMWA_CLOAKED, &mut cloaked as *mut u32 as _, 4);
            if cloaked != 0 { return BOOL(1); }
            let n = GetWindowTextLengthW(hw);
            if n <= 0 { return BOOL(1); }
            let mut buf = vec![0u16; (n + 1) as usize];
            let k = GetWindowTextW(hw, &mut buf);
            if k > 0 {
                let tit = String::from_utf16_lossy(&buf[..k as usize]).trim().to_string();
                if !tit.is_empty() && tit != "Program Manager" && tit != "Windows Input Experience" && !tit.starts_with("Wallposelenia ·") {
                    let v = &mut *(lparam.0 as *mut Vec<(isize, String)>);
                    v.push((hw.0 as isize, tit));
                }
            }
            BOOL(1)
        }
        unsafe { let _ = EnumWindows(Some(cb), LPARAM(&mut lista as *mut _ as isize)); }
        lista
    }
    #[cfg(not(windows))]
    Vec::new()
}

/// Programas con ventana abierta que ha visto `barra_apps`: los unicos .exe de los que se da el icono.
static EXES_ABIERTOS: Mutex<std::collections::BTreeSet<String>> = Mutex::new(std::collections::BTreeSet::new());
/// Las mismas ventanas que ensena la barra de tareas, con su programa: [ventana, titulo, exe, activa]. En orden, la de encima primero.
#[tauri::command]
async fn barra_apps(window: tauri::WebviewWindow) -> Result<Vec<(isize, String, String, bool)>, String> {
    solo_desde(&window, &["barra"])?;
    #[cfg(windows)]
    unsafe {
        use windows::{core::PWSTR, Win32::{Foundation::*, System::Threading::*, UI::WindowsAndMessaging::*}};
        let delante = GetForegroundWindow();
        let v: Vec<_> = ventanas_abiertas().into_iter().filter_map(|(id, titulo)| {
            let h = HWND(id as *mut _);
            let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
            // con dueno son dialogos; sin activar o atravesables son capas como la de NVIDIA
            let es_app = ex & WS_EX_APPWINDOW.0 != 0 || (ex & (WS_EX_NOACTIVATE.0 | WS_EX_TRANSPARENT.0) == 0 && GetWindow(h, GW_OWNER).map_or(true, |d| d.is_invalid()));
            if !es_app { return None; }
            let mut pid = 0;
            GetWindowThreadProcessId(h, Some(&mut pid));
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let (mut buf, mut n) = ([0u16; 1024], 1024);
            let ok = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n).is_ok();
            let _ = CloseHandle(p);
            ok.then(|| (id, titulo, String::from_utf16_lossy(&buf[..n as usize]), h == delante))
        }).collect();
        *EXES_ABIERTOS.lock().unwrap() = v.iter().map(|x| x.2.clone()).collect();
        return Ok(v);
    }
    #[cfg(not(windows))]
    Ok(Vec::new())
}

// async: si el otro programa esta colgado, restaurarlo espera, y no puede esperar el hilo de la interfaz
#[tauri::command]
async fn enfocar_ventana(app: AppHandle, hwnd: isize) -> Result<(), String> {
    cerrar_menu(app);
    #[cfg(windows)]
    unsafe {
        use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};
        let hw = HWND(hwnd as *mut core::ffi::c_void);
        if !IsWindow(Some(hw)).as_bool() { return Err("esa ventana ya se cerró".into()); }
        if IsIconic(hw).as_bool() { let _ = ShowWindow(hw, SW_RESTORE); }
        let _ = AllowSetForegroundWindow(ASFW_ANY);
        // desde la barra (que nunca toma el foco) Windows puede negarse: se le pide unido al hilo que lo tiene ahora
        if !SetForegroundWindow(hw).as_bool() || GetForegroundWindow() != hw {
            use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
            let (yo, otro) = (GetCurrentThreadId(), GetWindowThreadProcessId(GetForegroundWindow(), None));
            let unido = otro != 0 && otro != yo && AttachThreadInput(yo, otro, true).as_bool();
            let _ = BringWindowToTop(hw);
            let _ = SetForegroundWindow(hw);
            if unido { let _ = AttachThreadInput(yo, otro, false); }
        }
    }
    Ok(())
}

// ---------- Mezclador de audio por app (WASAPI), OCR nativo Win11, Mandos (PS4/PS5/Xbox) y Biblioteca Anime/Vídeos (24-11-2026 — [Gemini — Gemini 4 Neon]) ----------

#[cfg(windows)]
fn nombre_proceso_pid(pid: u32) -> String {
    use windows::Win32::{Foundation::CloseHandle, System::Threading::*};
    use windows::core::PWSTR;
    if pid == 0 { return "Sonidos del sistema".into(); }
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return format!("App ({pid})");
        };
        let mut buf = vec![0u16; 520];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(h);
        if ok && len > 0 {
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            return Path::new(&full).file_stem().and_then(|s| s.to_str()).unwrap_or(&full).to_string();
        }
    }
    format!("App ({pid})")
}

#[cfg(windows)]
fn nombre_dispositivo_audio_reg(id: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let guid = id.rsplit('.').next()?.trim();
    if !guid.starts_with('{') || !guid.ends_with('}') { return None; }
    let clave = format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render\{guid}\Properties");
    let mut c = Command::new("reg.exe");
    c.args(["query", &clave]).creation_flags(0x0800_0000);
    let out = c.output().ok()?;
    let txt = String::from_utf8_lossy(&out.stdout);
    let mut friendly: Option<String> = None;
    let mut desc: Option<String> = None;
    for l in txt.lines() {
        let low = l.to_ascii_lowercase();
        if low.contains("{a45c254e-df1c-4efd-8020-67d146a850e0},2") {
            if let Some(pos) = l.find("REG_SZ") { friendly = Some(l[pos + 6..].trim().to_string()); }
        } else if low.contains("{b3f8fa53-0004-438e-9003-51a46e139bfc},6") {
            if let Some(pos) = l.find("REG_SZ") { desc = Some(l[pos + 6..].trim().to_string()); }
        }
    }
    match (friendly, desc) {
        (Some(f), Some(d)) if !f.is_empty() && !d.is_empty() && !f.contains(&d) => Some(format!("{f} ({d})")),
        (Some(f), _) if !f.is_empty() => Some(f),
        (_, Some(d)) if !d.is_empty() => Some(d),
        _ => None,
    }
}

#[tauri::command]
async fn audio_sesiones() -> Result<serde_json::Value, String> {   // async: lanza reg.exe (~340 ms) y no debe parar las ventanas
    #[cfg(windows)]
    {
        use std::collections::BTreeMap;
        use windows::core::Interface;
        use windows::Win32::{Media::Audio::*, System::Com::*};
        let mut sesiones_map: BTreeMap<u32, serde_json::Value> = BTreeMap::new();
        let mut dispositivos: Vec<serde_json::Value> = Vec::new();
        let mut maestro_vol: u32 = 100;
        let mut maestro_mudo: bool = false;
        let res: windows::core::Result<()> = (|| unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let def_dev = en.GetDefaultAudioEndpoint(eRender, eConsole)?;
            let def_id = def_dev.GetId().ok().and_then(|p| p.to_string().ok()).unwrap_or_default();

            if let Ok(mv) = volumen_de(eRender) {
                maestro_vol = (mv.GetMasterVolumeLevelScalar().unwrap_or(1.0) * 100.0).round() as u32;
                maestro_mudo = mv.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            }

            // Listar dispositivos de salida activos con nombre real del registro
            if let Ok(col) = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
                let n = col.GetCount().unwrap_or(0);
                for i in 0..n {
                    if let Ok(dev) = col.Item(i) {
                        let id = dev.GetId().ok().and_then(|p| p.to_string().ok()).unwrap_or_default();
                        let nom = nombre_dispositivo_audio_reg(&id).unwrap_or_else(|| format!("Salida de audio {}", i + 1));
                        dispositivos.push(serde_json::json!({ "id": id, "nombre": nom, "activo": id == def_id }));
                    }
                }
            }

            // Sesiones de audio por app
            let mgr: IAudioSessionManager2 = def_dev.Activate(CLSCTX_ALL, None)?;
            let sess_enum = mgr.GetSessionEnumerator()?;
            let count = sess_enum.GetCount()?;
            for i in 0..count {
                let Ok(ctl) = sess_enum.GetSession(i) else { continue };
                let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() else { continue };
                let state = ctl.GetState().unwrap_or(AudioSessionStateInactive);
                if state == AudioSessionStateExpired { continue; }
                let pid = ctl2.GetProcessId().unwrap_or(0);
                let Ok(vol) = ctl.cast::<ISimpleAudioVolume>() else { continue };
                let v = (vol.GetMasterVolume().unwrap_or(1.0) * 100.0).round() as u32;
                let mudo = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
                let disp = ctl.GetDisplayName().ok().and_then(|p| {
                    let s = p.to_string().ok();
                    CoTaskMemFree(Some(p.0 as _));
                    s
                }).unwrap_or_default();
                let mut nombre = nombre_proceso_pid(pid);
                if !disp.is_empty() && !disp.starts_with('@') {
                    nombre = disp;
                }
                let activo = state == AudioSessionStateActive;
                // Si una app tiene varias sesiones, priorizar la activa
                if let Some(prev) = sesiones_map.get(&pid) {
                    if prev["activo"].as_bool() == Some(true) && !activo { continue; }
                }
                sesiones_map.insert(pid, serde_json::json!({
                    "pid": pid, "nombre": nombre, "volumen": v, "mudo": mudo, "activo": activo
                }));
            }
            Ok(())
        })();
        if let Err(e) = res { return Err(e.message().to_string()); }
        let mut sesiones: Vec<serde_json::Value> = sesiones_map.into_values().collect();
        sesiones.sort_by(|a, b| b["activo"].as_bool().cmp(&a["activo"].as_bool()).then_with(|| a["nombre"].as_str().cmp(&b["nombre"].as_str())));
        Ok(serde_json::json!({
            "sesiones": sesiones,
            "dispositivos": dispositivos,
            "maestro": { "volumen": maestro_vol, "mudo": maestro_mudo }
        }))
    }
    #[cfg(not(windows))]
    Ok(serde_json::json!({ "sesiones": [], "dispositivos": [], "maestro": { "volumen": 100, "mudo": false } }))
}

#[tauri::command]
fn audio_sesion_poner(pid: u32, volumen: Option<f32>, silencio: Option<bool>) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::core::Interface;
        use windows::Win32::{Media::Audio::*, System::Com::*};
        let res: windows::core::Result<()> = (|| unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eConsole)?;
            let mgr: IAudioSessionManager2 = dev.Activate(CLSCTX_ALL, None)?;
            let se = mgr.GetSessionEnumerator()?;
            for i in 0..se.GetCount()? {
                let Ok(ctl) = se.GetSession(i) else { continue };
                let Ok(ctl2) = ctl.cast::<IAudioSessionControl2>() else { continue };
                if ctl2.GetProcessId().unwrap_or(u32::MAX) != pid { continue; }
                if let Ok(vol) = ctl.cast::<ISimpleAudioVolume>() {
                    if let Some(v) = volumen { let _ = vol.SetMasterVolume(v.clamp(0.0, 1.0), std::ptr::null()); }
                    if let Some(m) = silencio { let _ = vol.SetMute(m, std::ptr::null()); }
                }
            }
            Ok(())
        })();
        res.map_err(|e| e.message().to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn abrir_ajustes_win(pagina: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        match pagina.as_str() {
            "bluetooth" => { Command::new("explorer.exe").arg("ms-settings:bluetooth").spawn().map_err(|e| e.to_string())?; }
            "sound" => { Command::new("explorer.exe").arg("ms-settings:sound").spawn().map_err(|e| e.to_string())?; }
            "joy" => { Command::new("control.exe").arg("joy.cpl").spawn().map_err(|e| e.to_string())?; }
            "ds4windows" => {
                let cands = [
                    PathBuf::from(r"C:\Program Files\DS4Windows\DS4Windows.exe"),
                    PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join(r"DS4Windows\DS4Windows.exe"),
                ];
                if let Some(p) = cands.into_iter().find(|p| p.is_file()) {
                    Command::new(p).spawn().map_err(|e| e.to_string())?;
                } else {
                    Command::new("explorer.exe").arg("https://ds4-windows.com/").spawn().map_err(|e| e.to_string())?;
                }
            }
            _ => return Err("página no permitida".into()),
        }
    }
    Ok(())
}

// ---------- OCR nativo de Windows 11 sobre un recorte de captura ----------

#[tauri::command]
async fn captura_ocr(app: AppHandle, x: i32, y: i32, w: i32, h: i32) -> Result<serde_json::Value, String> {
    if let Some(win) = app.get_webview_window("captura") { let _ = win.close(); }
    let frame = app.state::<CapturaCache>().0.lock().unwrap().take().ok_or("no hay captura en memoria")?;
    let rx = x.max(0) as u32;
    let ry = y.max(0) as u32;
    let rw = w.max(1) as u32;
    let rh = h.max(1) as u32;
    let png = bgra_a_png(&frame.bgra, frame.w, frame.h, rx, ry, rw, rh)?;
    let tmp = std::env::temp_dir().join(format!("ptrp_ocr_{}.png", ahora_ms()));
    std::fs::write(&tmp, &png).map_err(|e| e.to_string())?;

    let script = format!(
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
         Add-Type -AssemblyName System.Runtime.WindowsRuntime; \
         $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]; \
         function Await($op, $t) {{ $m = $asTask.MakeGenericMethod($t); $tk = $m.Invoke($null, @($op)); $tk.Wait(); $tk.Result }} \
         [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null; \
         [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null; \
         [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null; \
         $f = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:FLOR_RUTA)) ([Windows.Storage.StorageFile]); \
         $st = Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream]); \
         $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder]); \
         $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap]); \
         $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages(); \
         $res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult]); \
         Write-Output ($res.Lines | ForEach-Object {{ $_.Text }}) -Separator \"`n\"; \
         $st.Dispose()"
    );
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", &script]).env("FLOR_RUTA", &tmp); // fuera del script: un usuario O’Brien rompia las comillas
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().map_err(|e| format!("OCR falló: {e}"))?;
    let _ = std::fs::remove_file(&tmp);
    let texto = String::from_utf8_lossy(&out.stdout).trim().to_string();

    if !texto.is_empty() {
        #[cfg(windows)]
        {
            let u16s: Vec<u8> = texto.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
            let _ = poner_portapapeles(windows::Win32::System::Ole::CF_UNICODETEXT.0 as u32, &u16s);
        }
    }
    if frame.studio_estaba {
        if let Some(s) = app.get_webview_window("studio") { let _ = s.show(); let _ = s.set_focus(); }
    }
    let _ = app.emit_to("studio", "ocr_resultado", &texto);
    if texto.is_empty() {
        avisar(&app, "OCR sin texto detectado", "Prueba con una zona más nítida", 3000);
    } else {
        let resumen: String = texto.chars().take(90).collect();
        avisar(&app, "Texto extraído y copiado", &resumen, 4500);
    }
    Ok(serde_json::json!({ "ok": true, "texto": texto }))
}

// ---------- Detección nativa de mandos (PS4 / PS5 / Xbox / Switch / Bluetooth) ----------

#[tauri::command]
async fn controles_estado() -> Result<serde_json::Value, String> {
    let vigem = Path::new(r"C:\Program Files\Nefarius Software Solutions\ViGEm Bus Driver").is_dir();
    let ds4 = Path::new(r"C:\Program Files\DS4Windows\DS4Windows.exe").is_file()
        || PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join(r"DS4Windows\DS4Windows.exe").is_file();
    let steam = Path::new(r"C:\Program Files (x86)\Steam\steam.exe").is_file();
    let mut dispositivos: Vec<serde_json::Value> = Vec::new();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $d = Get-PnpDevice -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match 'VID_054C&PID_(05C4|09CC|0CE6|0DF2|0BA0)|VID_045E&PID_(028E|02EA|0B12|0B13|02FD|02FF)|VID_057E&PID_(2009|2006|2007)|VID_2DC8|IG_00' -or $_.FriendlyName -match 'Wireless Controller|DualSense|DualShock|Xbox.*Controller|Pro Controller|Gamepad|XBOX 360 For Windows' } | ForEach-Object { $bat = $null; try { $p = Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue; if ($p -and $p.Data -ne $null) { $bat = [int]$p.Data } } catch {}; [pscustomobject]@{ FriendlyName=$_.FriendlyName; InstanceId=$_.InstanceId; Class=$_.Class; Battery=$bat } }; if ($d) { @($d) | ConvertTo-Json -Compress } else { '[]' }"#;
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).creation_flags(0x0800_0000);
        if let Ok(o) = c.output() {
            let txt = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
                let arr = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else if v.is_object() { vec![v] } else { vec![] };
                let mut vistos_id = std::collections::HashSet::new();
                for it in arr {
                    let id = it["InstanceId"].as_str().unwrap_or("").to_uppercase();
                    if id.contains("{00001200-") || id.contains("SYNTHETICGAMEPAD") { continue; }
                    let nom = it["FriendlyName"].as_str().unwrap_or("Mando HID").to_string();
                    let bat = it["Battery"].as_u64().filter(|&b| b <= 100);
                    let es_bt = id.starts_with("BTHENUM") || id.contains("BTHLE") || id.contains("{00001124-");
                    let conexion = if es_bt { "Bluetooth" } else { "USB" };
                    let tipo = if id.contains("054C") && (id.contains("05C4") || id.contains("09CC")) { "PS4 DualShock 4" }
                        else if id.contains("054C") && (id.contains("0CE6") || id.contains("0DF2")) { "PS5 DualSense" }
                        else if id.contains("045E") || nom.to_ascii_lowercase().contains("xbox") { "Xbox" }
                        else if id.contains("057E") { "Nintendo Switch" }
                        else if id.contains("2DC8") { "8BitDo" }
                        else if nom.to_ascii_lowercase().contains("wireless controller") { "PS4 / PS5 Wireless" }
                        else { "Mando HID" };
                    let clave = format!("{tipo}|{conexion}");
                    if !vistos_id.insert(clave) && bat.is_none() { continue; }
                    let nom_limpio = if nom.to_ascii_lowercase().contains("dispositivo de juego") || nom.to_ascii_lowercase().contains("bluetooth hid") {
                        tipo.to_string()
                    } else { nom };
                    dispositivos.push(serde_json::json!({ "nombre": nom_limpio, "tipo": tipo, "conexion": conexion, "id": id, "bateria": bat }));
                }
            }
        }
    }
    Ok(serde_json::json!({ "dispositivos": dispositivos, "vigem": vigem, "ds4windows": ds4, "steam": steam }))
}

// ---------- Biblioteca de Anime y Vídeos locales + protocolo vid:// con Range y miniaturas ffmpeg ----------

fn bib_ruta() -> Option<PathBuf> { flor("biblioteca.json") }
fn bib_thumbs_dir() -> PathBuf {
    let d = flor("bib_thumbs").unwrap_or_else(|| std::env::temp_dir().join("ptrp_thumbs"));
    let _ = std::fs::create_dir_all(&d);
    d
}

fn bib_cargar() -> serde_json::Value {
    let mut doc: serde_json::Value = bib_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if !doc["carpetas"].is_array() {
        let mut defs = Vec::new();
        if let Ok(home) = std::env::var("USERPROFILE") {
            let v = PathBuf::from(&home).join("Videos");
            if v.is_dir() { defs.push(serde_json::json!(v.to_string_lossy().to_string())); }
        }
        doc["carpetas"] = serde_json::json!(defs);
    }
    if !doc["progreso"].is_object() { doc["progreso"] = serde_json::json!({}); }
    if !doc["estados"].is_object() { doc["estados"] = serde_json::json!({}); }
    doc
}

fn bib_guardar(doc: &serde_json::Value) {
    if let (Some(r), Ok(s)) = (bib_ruta(), serde_json::to_string_pretty(doc)) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let tmp = r.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
}

fn hex_encode_str(s: &str) -> String {
    s.as_bytes().iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_decode_str(h: &str) -> Option<String> {
    if !h.is_ascii() || h.len() % 2 != 0 { return None; }
    let mut bytes = Vec::with_capacity(h.len() / 2);
    for i in (0..h.len()).step_by(2) {
        bytes.push(u8::from_str_radix(&h[i..i + 2], 16).ok()?);
    }
    String::from_utf8(bytes).ok()
}

fn es_video(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        matches!(e.to_ascii_lowercase().as_str(), "mp4" | "mkv" | "webm" | "avi" | "mov" | "m4v")
    })
}

fn numero_episodio(nombre: &str) -> Option<u32> {
    let low = nombre.to_ascii_lowercase();
    let bytes = low.as_bytes();
    // 1) Patrones explícitos: s01e05, ep05, cap 05, capitulo 5, especial 2, part 2, - 05 (solo &[u8], 100 % seguro con UTF-8)
    for i in 0..bytes.len() {
        let rest = &bytes[i..];
        let es_marcador = (bytes[i] == b'e' && i > 0 && (bytes[i - 1].is_ascii_digit() || bytes[i - 1] == b' '))
            || rest.starts_with(b"ep")
            || rest.starts_with(b"x0")
            || rest.starts_with(b"- ")
            || rest.starts_with(b"cap")
            || rest.starts_with(b"especial")
            || rest.starts_with(b"ova")
            || rest.starts_with(b"part");
        if es_marcador {
            let mut j = i + 1;
            while j < bytes.len() && !bytes[j].is_ascii_digit() && j < i + 12 { j += 1; }
            let mut num = 0u32;
            let mut dig = 0;
            while j < bytes.len() && bytes[j].is_ascii_digit() && dig < 4 {
                num = num * 10 + (bytes[j] - b'0') as u32;
                j += 1; dig += 1;
            }
            if dig > 0 && num > 0 && num < 2000 && !matches!(num, 480 | 720 | 1080 | 264 | 265) { return Some(num); }
        }
    }
    // 2) Respaldo: primer número razonable del nombre (ej. Strawberry01, Strawberry-13, Strawberry7)
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let mut num = 0u32;
            let mut dig = 0;
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() && dig < 5 {
                num = num * 10 + (bytes[i] - b'0') as u32;
                i += 1; dig += 1;
            }
            let es_prefijo_temp = start > 0 && matches!(bytes[start - 1], b't' | b's') && (start == 1 || !bytes[start - 2].is_ascii_alphabetic());
            if !es_prefijo_temp && dig > 0 && num > 0 && num < 1000 && !matches!(num, 480 | 720 | 264 | 265) {
                return Some(num);
            }
        } else {
            i += 1;
        }
    }
    None
}

fn es_carpeta_ignorable(nom: &str) -> bool {
    nom.starts_with('.') || nom.starts_with('$') || matches!(
        nom.to_ascii_lowercase().as_str(),
        "node_modules" | "__pycache__" | "target" | "venv" | ".git" | "appdata" | "windows" | "program files"
    )
}

fn recolectar_videos(dir: &Path, prof: usize, salida: &mut Vec<PathBuf>) {
    if prof > 6 || salida.len() > 600 { return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if salida.len() > 600 { break; }
        let p = e.path();
        let nom = e.file_name().to_string_lossy().to_string();
        if es_carpeta_ignorable(&nom) { continue; }
        if p.is_dir() {
            recolectar_videos(&p, prof + 1, salida);
        } else if es_video(&p) {
            salida.push(p);
        }
    }
}

fn es_subcarpeta_temporada(nom: &str) -> bool {
    let n = nom.trim().to_ascii_lowercase();
    matches!(
        n.as_str(),
        "pelicula" | "película" | "peliculas" | "películas" | "movies" | "movie" | "ova" | "ovas"
        | "especial" | "especiales" | "special" | "specials"
        | "extras" | "capitulos" | "capítulos" | "episodios" | "episodes" | "bd" | "dvd"
        | "latino" | "sub" | "dub" | "castellano" | "video" | "videos"
    ) || n.starts_with("season") || n.starts_with("temporada")
      || (n.starts_with('s') && n.len() <= 3 && n[1..].bytes().all(|b| b.is_ascii_digit()))
}

fn orden_grupo_anime(g: &str) -> (u8, String) {
    let n = g.trim().to_ascii_lowercase();
    if n.is_empty() { return (0, String::new()); }
    if n.starts_with("temporada") || n.starts_with("season") || (n.starts_with('s') && n.len() <= 3) {
        return (1, n);
    }
    if n.contains("pelic") || n.contains("pelíc") || n.contains("movie") { return (2, n); }
    if n.contains("ova") { return (3, n); }
    if n.contains("especial") || n.contains("special") { return (4, n); }
    (5, n)
}

fn hash_fnv1a(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() { h ^= *b as u64; h = h.wrapping_mul(0x100000001b3); }
    h
}

fn ruta_en_biblioteca(p: &Path) -> bool {
    let doc = bib_cargar();
    let Ok(canon) = p.canonicalize() else { return false };
    doc["carpetas"].as_array().into_iter().flatten().filter_map(|v| v.as_str()).any(|c| {
        Path::new(c).canonicalize().is_ok_and(|rc| canon.starts_with(rc))
    })
}

fn bib_posters_dir() -> PathBuf {
    let d = flor("bib_posters").unwrap_or_else(|| std::env::temp_dir().join("ptrp_bib_posters"));
    let _ = std::fs::create_dir_all(&d);
    d
}
fn juegos_portadas_dir() -> PathBuf {
    let d = flor("juegos_portadas").unwrap_or_else(|| std::env::temp_dir().join("ptrp_jportadas"));
    let _ = std::fs::create_dir_all(&d);
    d
}
fn lector_cache_dir() -> PathBuf {
    let d = flor("lector_cache").unwrap_or_else(|| std::env::temp_dir().join("ptrp_lcache"));
    let _ = std::fs::create_dir_all(&d);
    d
}

fn buscar_subtitulo(vid: &Path) -> Option<PathBuf> {
    let dir = vid.parent()?;
    let stem = vid.file_stem()?.to_str()?;
    for suf in [".vtt", ".es.vtt", ".spa.vtt", ".srt", ".es.srt", ".spa.srt", ".es-419.srt", ".lat.srt"] {
        let p = dir.join(format!("{stem}{suf}"));
        if p.is_file() { return Some(p); }
    }
    let stem_low = stem.to_ascii_lowercase();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
            if ext != "srt" && ext != "vtt" { continue; }
            let n = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
            if n == stem_low || n.starts_with(&format!("{stem_low}.")) { return Some(p); }
        }
    }
    None
}

fn srt_a_vtt(bytes: &[u8]) -> String {
    let raw = match std::str::from_utf8(bytes) {
        Ok(s) => s.to_string(),
        Err(_) => bytes.iter().map(|&b| b as char).collect(),
    };
    let limpio = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n");
    if limpio.trim_start().starts_with("WEBVTT") { return limpio; }
    let mut out = String::from("WEBVTT\n\n");
    for linea in limpio.lines() {
        if linea.contains("-->") {
            // 00:01:23,456 --> 00:01:26,789  ==>  00:01:23.456 --> 00:01:26.789
            let mut conv = String::with_capacity(linea.len());
            let mut it = linea.chars().peekable();
            while let Some(ch) = it.next() {
                if ch == ',' && it.peek().is_some_and(|c| c.is_ascii_digit()) { conv.push('.'); }
                else { conv.push(ch); }
            }
            out.push_str(&conv);
        } else {
            out.push_str(linea);
        }
        out.push('\n');
    }
    out
}

fn vid_protocolo(req: &tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = req.uri().path().trim_start_matches('/').split('?').next().unwrap_or("");
    if let Some(rest) = path.strip_prefix("lpag/") {
        let mut sp = rest.splitn(2, '/');
        let (Some(hex), Some(pag_s)) = (sp.next(), sp.next()) else {
            return Response::builder().status(400).body(Vec::new()).unwrap();
        };
        let (Some(ruta_s), Ok(pag)) = (hex_decode_str(hex), pag_s.parse::<usize>()) else {
            return Response::builder().status(400).body(Vec::new()).unwrap();
        };
        if !ruta_en_lectura(&ruta_s) {
            return Response::builder().status(403).body(Vec::new()).unwrap();
        }
        let cache = lector_cache_dir().join(format!("{:016x}_p{pag}.jpg", hash_fnv1a(&ruta_s)));
        if !cache.is_file() {
            let _ = lectura_rust::pagina(Path::new(&ruta_s), usize::try_from(pag).unwrap_or(0), &cache);
        }
        return match std::fs::read(&cache) {
            Ok(b) => {
                let mime = if b.starts_with(b"\x89PNG") { "image/png" }
                    else if b.starts_with(b"RIFF") { "image/webp" }
                    else { "image/jpeg" };
                Response::builder().header("Content-Type", mime).header("Cache-Control", "max-age=3600").body(b).unwrap()
            }
            Err(_) => Response::builder().status(404).body(Vec::new()).unwrap(),
        };
    }
    if let Some(hex) = path.strip_prefix("aud/") {
        use std::io::{Read, Seek, SeekFrom};
        let Some(ruta_s) = hex_decode_str(hex) else { return Response::builder().status(400).body(Vec::new()).unwrap(); };
        let fp = PathBuf::from(&ruta_s);
        if !fp.is_file() || !ruta_en_musica(&fp) {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        }
        let Ok(mut f) = std::fs::File::open(&fp) else { return Response::builder().status(500).body(Vec::new()).unwrap(); };
        let total = f.metadata().map(|m| m.len()).unwrap_or(0);
        if total == 0 { return Response::builder().status(404).body(Vec::new()).unwrap(); }
        let mime = match fp.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
            "flac" => "audio/flac",
            "wav" => "audio/wav",
            "ogg" | "opus" => "audio/ogg",
            "m4a" | "aac" => "audio/mp4",
            _ => "audio/mpeg",
        };
        let range_hdr = req.headers().get("range").and_then(|v| v.to_str().ok()).unwrap_or("");
        let (start, end) = if let Some(spec) = range_hdr.strip_prefix("bytes=") {
            let mut sp = spec.split('-');
            let s = sp.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
            let e_req = sp.next().and_then(|x| x.parse::<u64>().ok());
            let max_chunk = 2 * 1024 * 1024u64;
            let e = e_req.unwrap_or((s + max_chunk).min(total.saturating_sub(1))).min(total.saturating_sub(1));
            (s.min(e), e)
        } else {
            (0, total.saturating_sub(1))
        };
        let len = end.saturating_sub(start) + 1;
        let mut buf = vec![0u8; len as usize];
        if f.seek(SeekFrom::Start(start)).is_err() || f.read_exact(&mut buf).is_err() {
            return Response::builder().status(500).body(Vec::new()).unwrap();
        }
        return Response::builder()
            .status(if range_hdr.is_empty() { 200 } else { 206 })
            .header("Content-Type", mime)
            .header("Accept-Ranges", "bytes")
            .header("Access-Control-Allow-Origin", "http://tauri.localhost")
            .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")
            .header("Content-Range", format!("bytes {start}-{end}/{total}"))
            .header("Content-Length", len.to_string())
            .body(buf)
            .unwrap();
    }
    if let Some(nom) = path.strip_prefix("gcover/").or_else(|| path.strip_prefix("sposter/")) {
        if nom.is_empty() || nom.contains(['/', '\\', ':']) || nom.contains("..") {
            return Response::builder().status(400).body(Vec::new()).unwrap();
        }
        let dir = if path.starts_with("gcover/") { juegos_portadas_dir() } else { bib_posters_dir() };
        let fp = dir.join(nom);
        let mime = match fp.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
            "png" => "image/png",
            "webp" => "image/webp",
            _ => "image/jpeg",
        };
        return match std::fs::read(&fp) {
            Ok(b) => Response::builder().header("Content-Type", mime).header("Cache-Control", "max-age=3600").body(b).unwrap(),
            Err(_) => Response::builder().status(404).body(Vec::new()).unwrap(),
        };
    }

    if let Some(hex) = path.strip_prefix("sub/") {
        let Some(ruta_s) = hex_decode_str(hex) else { return Response::builder().status(400).body(Vec::new()).unwrap(); };
        let fp = PathBuf::from(&ruta_s);
        if !fp.is_file() || !ruta_en_biblioteca(&fp) {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        }
        let Some(sub) = buscar_subtitulo(&fp) else {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        };
        let Ok(bytes) = std::fs::read(&sub) else {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        };
        let vtt = srt_a_vtt(&bytes);
        return Response::builder()
            .header("Content-Type", "text/vtt; charset=utf-8")
            .header("Access-Control-Allow-Origin", "http://tauri.localhost")
            .body(vtt.into_bytes())
            .unwrap();
    }

    if let Some(hex) = path.strip_prefix("thumb/") {
        let Some(ruta_s) = hex_decode_str(hex) else { return Response::builder().status(400).body(Vec::new()).unwrap(); };
        let fp = PathBuf::from(&ruta_s);
        if !fp.is_file() || !ruta_en_biblioteca(&fp) {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        }
        // 1) Si existe poster.jpg / cover.jpg / folder.jpg en la carpeta, usarlo para portadas de serie si se pide ?poster
        let thumb_fp = bib_thumbs_dir().join(format!("{:016x}.jpg", hash_fnv1a(&ruta_s)));
        if !thumb_fp.is_file() {
            static THUMB_LOCK: Mutex<()> = Mutex::new(());
            let _tg = THUMB_LOCK.lock().unwrap();
            if !thumb_fp.is_file() {
                let mut c = Command::new("ffmpeg");
                c.args(["-y", "-ss", "00:00:05", "-i"]).arg(&fp).args(["-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5"]).arg(&thumb_fp);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    c.creation_flags(0x0800_0000);
                }
                let _ = c.output();
                if !thumb_fp.is_file() {
                    let mut c2 = Command::new("ffmpeg");
                    c2.args(["-y", "-ss", "00:00:00", "-i"]).arg(&fp).args(["-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5"]).arg(&thumb_fp);
                    #[cfg(windows)]
                    {
                        use std::os::windows::process::CommandExt;
                        c2.creation_flags(0x0800_0000);
                    }
                    let _ = c2.output();
                }
            }
        }
        return match std::fs::read(&thumb_fp) {
            Ok(b) => Response::builder().header("Content-Type", "image/jpeg").header("Cache-Control", "max-age=3600").body(b).unwrap(),
            Err(_) => Response::builder().status(404).body(Vec::new()).unwrap(),
        };
    }

    if let Some(hex) = path.strip_prefix("poster/") {
        let Some(ruta_s) = hex_decode_str(hex) else { return Response::builder().status(400).body(Vec::new()).unwrap(); };
        let fp = PathBuf::from(&ruta_s);
        if !fp.is_file() || !ruta_en_biblioteca(&fp) {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        }
        let mime = if ruta_s.to_ascii_lowercase().ends_with(".png") { "image/png" } else { "image/jpeg" };
        return match std::fs::read(&fp) {
            Ok(b) => Response::builder().header("Content-Type", mime).header("Cache-Control", "max-age=3600").body(b).unwrap(),
            Err(_) => Response::builder().status(404).body(Vec::new()).unwrap(),
        };
    }

    if let Some(hex) = path.strip_prefix("play/").or_else(|| path.strip_prefix("clip/")) {
        use std::io::{Read, Seek, SeekFrom};
        let es_clip = path.starts_with("clip/");
        let Some(ruta_s) = hex_decode_str(hex) else { return Response::builder().status(400).body(Vec::new()).unwrap(); };
        let fp = PathBuf::from(&ruta_s);
        if !fp.is_file() || (!es_clip && !ruta_en_biblioteca(&fp)) || (es_clip && !es_video(&fp)) {
            return Response::builder().status(404).body(Vec::new()).unwrap();
        }
        let Ok(mut f) = std::fs::File::open(&fp) else { return Response::builder().status(500).body(Vec::new()).unwrap(); };
        let total = f.metadata().map(|m| m.len()).unwrap_or(0);
        if total == 0 { return Response::builder().status(404).body(Vec::new()).unwrap(); }
        let mime = match fp.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
            "webm" => "video/webm",
            "mkv" => "video/x-matroska",
            "mov" => "video/quicktime",
            _ => "video/mp4",
        };
        let range_hdr = req.headers().get("range").and_then(|v| v.to_str().ok()).unwrap_or("");
        let (start, end) = if let Some(spec) = range_hdr.strip_prefix("bytes=") {
            let mut sp = spec.split('-');
            let s = sp.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
            let e_req = sp.next().and_then(|x| x.parse::<u64>().ok());
            let max_chunk = 4 * 1024 * 1024u64;
            let e = e_req.unwrap_or((s + max_chunk).min(total.saturating_sub(1))).min(total.saturating_sub(1));
            (s.min(e), e)
        } else {
            let e = (2 * 1024 * 1024u64).min(total.saturating_sub(1));
            (0, e)
        };
        let len = end.saturating_sub(start) + 1;
        let mut buf = vec![0u8; len as usize];
        if f.seek(SeekFrom::Start(start)).is_err() || f.read_exact(&mut buf).is_err() {
            return Response::builder().status(500).body(Vec::new()).unwrap();
        }
        return Response::builder()
            .status(if range_hdr.is_empty() { 200 } else { 206 })
            .header("Content-Type", mime)
            .header("Accept-Ranges", "bytes")
            .header("Access-Control-Allow-Origin", "http://tauri.localhost")
            .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")
            .header("Content-Range", format!("bytes {start}-{end}/{total}"))
            .header("Content-Length", len.to_string())
            .body(buf)
            .unwrap();
    }
    Response::builder().status(404).body(Vec::new()).unwrap()
}

fn biblioteca_leer_sync() -> serde_json::Value {
    use std::collections::{BTreeMap, HashSet};
    let doc = bib_cargar();
    let carpetas: Vec<String> = doc["carpetas"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    let progreso = &doc["progreso"];
    let estados = &doc["estados"];

    let mut por_carpeta: BTreeMap<String, Vec<(PathBuf, PathBuf)>> = BTreeMap::new();
    let mut vistos_arch: HashSet<String> = HashSet::new();
    for c in &carpetas {
        let base = Path::new(c);
        if !base.is_dir() { continue; }
        let mut vids = Vec::new();
        recolectar_videos(base, 0, &mut vids);
        for v in vids {
            let key_arch = v.to_string_lossy().to_ascii_lowercase();
            if !vistos_arch.insert(key_arch) { continue; }
            let mut dir_serie = v.parent().unwrap_or(base);
            // Si el vídeo vive dentro de subcarpeta genérica ("peliculas", "Season 1", "OVAs"...), subir al nombre real del anime
            if dir_serie != base {
                let nom_dir = dir_serie.file_name().and_then(|s| s.to_str()).unwrap_or("");
                if es_subcarpeta_temporada(nom_dir) {
                    if let Some(abuelo) = dir_serie.parent() {
                        if abuelo != base && abuelo.starts_with(base) {
                            dir_serie = abuelo;
                        }
                    }
                }
            }
            let nom_serie = dir_serie.file_name().and_then(|s| s.to_str()).unwrap_or("").trim();
            let es_reel = nom_serie.to_ascii_lowercase().starts_with("reel_");
            // Unificar series con el mismo nombre aunque vivan en carpetas distintas o difieran en mayúsculas/minúsculas
            let clave = if dir_serie == base || es_reel || nom_serie.is_empty() {
                "__SUELTOS__".to_string()
            } else {
                nom_serie.to_ascii_lowercase()
            };
            let sd = dir_serie.to_path_buf();
            por_carpeta.entry(clave).or_default().push((v, sd));
        }
    }

    let mk_ep = |p: &Path, serie_dir: Option<&Path>| {
        let ruta = p.to_string_lossy().to_string();
        let nom = p.file_stem().and_then(|s| s.to_str()).unwrap_or("vídeo").to_string();
        let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
        let tam = p.metadata().map(|m| m.len()).unwrap_or(0);
        let pr = &progreso[&ruta];
        let grupo = match (serie_dir, p.parent()) {
            (Some(sd), Some(par)) if par != sd => {
                let raw = par.file_name().and_then(|s| s.to_str()).unwrap_or("");
                let mut ch = raw.chars();
                match ch.next() {
                    Some(c) if c.is_lowercase() => format!("{}{}", c.to_uppercase(), ch.as_str()),
                    _ => raw.to_string(),
                }
            }
            _ => String::new(),
        };
        serde_json::json!({
            "ruta": ruta, "hex": hex_encode_str(&ruta), "nombre": nom, "ext": ext, "grupo": grupo,
            "ep": numero_episodio(&nom), "tam_mb": (tam as f64 / 1_048_576.0).round() as u64,
            "html5": matches!(ext.as_str(), "mp4" | "webm" | "mov" | "m4v"),
            "tiene_sub": buscar_subtitulo(p).is_some(),
            "visto": pr["visto"].as_bool().unwrap_or(false),
            "pos": pr["pos"].as_f64().unwrap_or(0.0),
            "dur": pr["dur"].as_f64().unwrap_or(0.0),
            "ultimo_t": pr["ultimo_t"].as_u64().unwrap_or(0),
        })
    };

    let mut series: Vec<serde_json::Value> = Vec::new();
    let mut sueltos: Vec<serde_json::Value> = Vec::new();
    let mut seguir: Vec<serde_json::Value> = Vec::new();

    for (clave_norm, mut vids) in por_carpeta {
        if clave_norm == "__SUELTOS__" {
            vids.sort_by(|(a, _), (b, _)| {
                let na = a.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                let nb = b.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                numero_episodio(na).unwrap_or(9999).cmp(&numero_episodio(nb).unwrap_or(9999)).then_with(|| na.cmp(nb))
            });
            for (p, _) in vids {
                let it = mk_ep(&p, None);
                if it["ultimo_t"].as_u64().unwrap_or(0) > 0 && !it["visto"].as_bool().unwrap_or(false) {
                    seguir.push(it.clone());
                }
                sueltos.push(it);
            }
        } else {
            // Elegir la carpeta principal (la que tenga más episodios) y el mejor nombre capitalizado
            let mut conteo_dirs: BTreeMap<PathBuf, usize> = BTreeMap::new();
            for (_, sd) in &vids {
                *conteo_dirs.entry(sd.clone()).or_insert(0) += 1;
            }
            let par = conteo_dirs.iter()
                .max_by_key(|(d, cnt)| (*cnt, d.file_name().and_then(|s| s.to_str()).map(|s| s.chars().filter(|c| c.is_uppercase()).count()).unwrap_or(0)))
                .map(|(d, _)| d.clone())
                .unwrap_or_else(|| vids[0].1.clone());
            let clave = par.to_string_lossy().to_string();

            vids.sort_by(|(a, sda), (b, sdb)| {
                let ga = a.parent().filter(|&p| p != sda.as_path()).and_then(|p| p.file_name()).and_then(|s| s.to_str()).unwrap_or("");
                let gb = b.parent().filter(|&p| p != sdb.as_path()).and_then(|p| p.file_name()).and_then(|s| s.to_str()).unwrap_or("");
                let na = a.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                let nb = b.file_stem().and_then(|s| s.to_str()).unwrap_or("");
                orden_grupo_anime(ga).cmp(&orden_grupo_anime(gb))
                    .then_with(|| numero_episodio(na).unwrap_or(9999).cmp(&numero_episodio(nb).unwrap_or(9999)))
                    .then_with(|| na.cmp(nb))
            });
            let raw_tit = conteo_dirs.keys()
                .filter_map(|d| d.file_name().and_then(|s| s.to_str()))
                .max_by_key(|s| s.chars().filter(|c| c.is_uppercase()).count())
                .unwrap_or("Serie");
            let mut chars = raw_tit.chars();
            let titulo = match chars.next() {
                Some(c) if c.is_lowercase() => format!("{}{}", c.to_uppercase(), chars.as_str()),
                _ => raw_tit.to_string(),
            };
            let poster_custom = ["jpg", "png", "webp"].iter()
                .map(|ext| format!("{:016x}.{ext}", hash_fnv1a(&clave)))
                .find(|f| bib_posters_dir().join(f).is_file());
            let poster = conteo_dirs.keys().find_map(|d| {
                ["poster.jpg", "cover.jpg", "folder.jpg", "poster.png", "cover.png", "folder.png"]
                    .iter().map(|f| d.join(f)).find(|p| p.is_file())
                    .map(|p| hex_encode_str(&p.to_string_lossy()))
            });
            let eps: Vec<serde_json::Value> = vids.iter().map(|(p, sd)| mk_ep(p, Some(sd.as_path()))).collect();
            let vistos = eps.iter().filter(|e| e["visto"].as_bool() == Some(true)).count();
            for e in &eps {
                if e["ultimo_t"].as_u64().unwrap_or(0) > 0 && !e["visto"].as_bool().unwrap_or(false) {
                    let mut c = e.clone();
                    c["serie"] = serde_json::json!(titulo);
                    seguir.push(c);
                }
            }
            series.push(serde_json::json!({
                "id": clave, "titulo": titulo, "poster_hex": poster, "poster_custom": poster_custom,
                "thumb_hex": eps.first().and_then(|e| e["hex"].as_str()),
                "total": eps.len(), "vistos": vistos,
                "estado": estados[&clave].as_str().unwrap_or(""),
                "episodios": eps,
            }));
        }
    }
    seguir.sort_by(|a, b| b["ultimo_t"].as_u64().unwrap_or(0).cmp(&a["ultimo_t"].as_u64().unwrap_or(0)));
    seguir.truncate(8);
    serde_json::json!({ "carpetas": carpetas, "series": series, "sueltos": sueltos, "seguir": seguir })
}

#[tauri::command]
async fn biblioteca_leer() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(biblioteca_leer_sync)
        .await
        .unwrap_or_else(|_| serde_json::json!({ "carpetas": [], "series": [], "sueltos": [], "seguir": [] }))
}

#[tauri::command]
async fn biblioteca_elegir_carpeta() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Elige una carpeta de animes o vídeos para Wallposelenia'; $d.UseDescriptionForTitle = $true; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }"#;
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
        let out = c.output().map_err(|e| e.to_string())?;
        let sel = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if sel.is_empty() || !Path::new(&sel).is_dir() { return Ok(None); }
        let mut doc = bib_cargar();
        let arr = doc["carpetas"].as_array_mut().unwrap();
        if !arr.iter().any(|x| x.as_str().is_some_and(|s| s.eq_ignore_ascii_case(&sel))) {
            arr.push(serde_json::json!(sel));
            bib_guardar(&doc);
        }
        return Ok(Some(sel));
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn biblioteca_quitar_carpeta(ruta: String) -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(move || {
        let mut doc = bib_cargar();
        if let Some(arr) = doc["carpetas"].as_array_mut() {
            arr.retain(|x| !x.as_str().is_some_and(|s| s.eq_ignore_ascii_case(&ruta)));
        }
        bib_guardar(&doc);
        biblioteca_leer_sync()
    })
    .await
    .unwrap_or_else(|_| serde_json::json!({ "carpetas": [], "series": [], "sueltos": [], "seguir": [] }))
}

#[tauri::command]
fn biblioteca_progreso(ruta: String, visto: Option<bool>, pos: Option<f64>, dur: Option<f64>) {
    let mut doc = bib_cargar();
    let cur = doc["progreso"][&ruta].clone();
    let v = visto.unwrap_or_else(|| cur["visto"].as_bool().unwrap_or(false));
    let p = pos.unwrap_or_else(|| cur["pos"].as_f64().unwrap_or(0.0));
    let d = dur.unwrap_or_else(|| cur["dur"].as_f64().unwrap_or(0.0));
    doc["progreso"][&ruta] = serde_json::json!({ "visto": v, "pos": p, "dur": d, "ultimo_t": ahora_ms() });
    bib_guardar(&doc);
}

#[tauri::command]
fn biblioteca_serie_estado(serie: String, estado: String) {
    let mut doc = bib_cargar();
    doc["estados"][&serie] = serde_json::json!(estado);
    bib_guardar(&doc);
}

#[tauri::command]
fn biblioteca_abrir_externo(window: tauri::WebviewWindow, ruta: String, pos: Option<f64>) -> Result<(), String> {
    solo_desde(&window, &["studio", "menu"])?;
    let p = Path::new(&ruta);
    if !p.is_file() || (!ruta_en_biblioteca(p) && !ruta_en_musica(p)) { return Err("archivo fuera de la biblioteca".into()); }
    // las carpetas salen de biblioteca.json, que puede venir de un respaldo ajeno: sin mpv lo abre explorer, que ejecutaria un programa.
    // Solo video o audio, mirado en la ruta real (Windows abre «x.exe.» como «x.exe»).
    if !p.canonicalize().is_ok_and(|c| es_video(&c) || es_audio(&c)) {
        return Err("solo se abren vídeos y música de la biblioteca".into());
    }
    #[cfg(windows)]
    {
        if let Some(mpv) = buscar_binario_oss("mpv.exe") {
            let mut c = Command::new(mpv);
            if let Some(sec) = pos.filter(|&x| x > 3.0) {
                c.arg(format!("--start={:.0}", sec));
            }
            c.arg(p).spawn().map_err(|e| e.to_string())?;
            return Ok(());
        }
        Command::new("explorer.exe").arg(p).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---------- Utilidades de sistema: Ventanas (Always on Top + Opacidad), Monitor + Top RAM, Snippets, Conversor de imágenes y Modos 1 clic (24-11-2026 — [Gemini — Gemini 4 Neon]) ----------

#[tauri::command]
fn abrir_carpeta_ruta(ruta: String) -> Result<(), String> {
    let p = PathBuf::from(&ruta);
    if ruta.contains('"') || !p.exists() { return Err("ruta no encontrada".into()); }
    #[cfg(windows)]
    {
        let mut c = Command::new("explorer.exe");
        if p.is_dir() { c.arg(&p); } else { c.arg(format!("/select,{}", p.display())); }
        c.spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn ventanas_detalle() -> Vec<serde_json::Value> {
    #[cfg(windows)]
    {
        use windows::core::BOOL;
        use windows::Win32::{Foundation::*, Graphics::Dwm::*, UI::WindowsAndMessaging::*};
        let mut lista: Vec<serde_json::Value> = Vec::new();
        unsafe extern "system" fn cb(hw: HWND, lparam: LPARAM) -> BOOL {
            if !IsWindowVisible(hw).as_bool() { return BOOL(1); }
            let ex = GetWindowLongW(hw, GWL_EXSTYLE) as u32;
            if (ex & WS_EX_TOOLWINDOW.0) != 0 { return BOOL(1); }
            let mut cloaked: u32 = 0;
            let _ = DwmGetWindowAttribute(hw, DWMWA_CLOAKED, &mut cloaked as *mut u32 as _, 4);
            if cloaked != 0 { return BOOL(1); }
            let n = GetWindowTextLengthW(hw);
            if n <= 0 { return BOOL(1); }
            let mut buf = vec![0u16; (n + 1) as usize];
            let k = GetWindowTextW(hw, &mut buf);
            if k > 0 {
                let tit = String::from_utf16_lossy(&buf[..k as usize]).trim().to_string();
                if !tit.is_empty() && tit != "Program Manager" && tit != "Windows Input Experience" && !tit.starts_with("Wallposelenia ·") {
                    let encima = (ex & WS_EX_TOPMOST.0) != 0;
                    let mut opacidad: u8 = 100;
                    if (ex & WS_EX_LAYERED.0) != 0 {
                        let mut alpha: u8 = 255;
                        let mut flags = LAYERED_WINDOW_ATTRIBUTES_FLAGS(0);
                        if GetLayeredWindowAttributes(hw, None, Some(&mut alpha), Some(&mut flags)).is_ok()
                            && (flags.0 & LWA_ALPHA.0) != 0
                        {
                            opacidad = ((alpha as u32 * 100 + 127) / 255).clamp(25, 100) as u8;
                        }
                    }
                    let v = &mut *(lparam.0 as *mut Vec<serde_json::Value>);
                    v.push(serde_json::json!({
                        "hwnd": hw.0 as isize, "titulo": tit, "encima": encima, "opacidad": opacidad
                    }));
                }
            }
            BOOL(1)
        }
        unsafe { let _ = EnumWindows(Some(cb), LPARAM(&mut lista as *mut _ as isize)); }
        lista
    }
    #[cfg(not(windows))]
    Vec::new()
}

#[tauri::command]
fn ventana_ajustar(hwnd: isize, encima: Option<bool>, opacidad: Option<u8>) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::{Foundation::*, UI::WindowsAndMessaging::*};
        let hw = HWND(hwnd as *mut core::ffi::c_void);
        if !IsWindow(Some(hw)).as_bool() { return Err("la ventana ya no existe".into()); }
        if let Some(on) = encima {
            let z = if on { HWND_TOPMOST } else { HWND_NOTOPMOST };
            SetWindowPos(hw, Some(z), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
                .map_err(|e| format!("no pude fijar la ventana: {e}"))?;
        }
        if let Some(op) = opacidad {
            let pct = op.clamp(25, 100);
            let ex = GetWindowLongW(hw, GWL_EXSTYLE);
            if pct >= 100 {
                if (ex & (WS_EX_LAYERED.0 as i32)) != 0 {
                    let _ = SetLayeredWindowAttributes(hw, COLORREF(0), 255, LWA_ALPHA);
                    SetWindowLongW(hw, GWL_EXSTYLE, ex & !(WS_EX_LAYERED.0 as i32));
                }
            } else {
                if (ex & (WS_EX_LAYERED.0 as i32)) == 0 {
                    SetWindowLongW(hw, GWL_EXSTYLE, ex | (WS_EX_LAYERED.0 as i32));
                }
                let a = ((pct as u32 * 255) / 100).clamp(64, 255) as u8;
                SetLayeredWindowAttributes(hw, COLORREF(0), a, LWA_ALPHA)
                    .map_err(|e| format!("no pude cambiar opacidad: {e}"))?;
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}

#[tauri::command]
async fn sistema_monitor() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (cpu, ram_pct, bateria, cargando) = leer_metricas_nativas();
        let (mut ram_usada_gb, mut ram_total_gb) = (0.0f64, 0.0f64);
        #[cfg(windows)]
        unsafe {
            use windows::Win32::System::SystemInformation::*;
            let mut mem = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
            if GlobalMemoryStatusEx(&mut mem).is_ok() {
                let tot = mem.ullTotalPhys as f64 / 1_073_741_824.0;
                let lib = mem.ullAvailPhys as f64 / 1_073_741_824.0;
                ram_total_gb = (tot * 10.0).round() / 10.0;
                ram_usada_gb = ((tot - lib).max(0.0) * 10.0).round() / 10.0;
            }
        }
        let mut disco = serde_json::json!({ "libre_gb": 0.0, "total_gb": 0.0, "usado_pct": 0.0 });
        let mut procesos: Vec<serde_json::Value> = Vec::new();
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $d=Get-PSDrive -Name C -ErrorAction SilentlyContinue; $pr=Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 Name,Id,@{N='mb';E={[math]::Round($_.WorkingSet64/1MB,0)}}; [pscustomobject]@{ disco = if($d){ @{ libre=[math]::Round($d.Free/1GB,1); usado=[math]::Round($d.Used/1GB,1) } } else { $null }; procesos = @($pr) } | ConvertTo-Json -Depth 4 -Compress"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).creation_flags(0x0800_0000);
            if let Ok(o) = c.output() {
                let txt = String::from_utf8_lossy(&o.stdout).trim().to_string();
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
                    if let Some(d) = v.get("disco").filter(|x| x.is_object()) {
                        let lib = d["libre"].as_f64().unwrap_or(0.0);
                        let usa = d["usado"].as_f64().unwrap_or(0.0);
                        let tot = ((lib + usa) * 10.0).round() / 10.0;
                        let pct = if tot > 0.0 { (usa / tot * 100.0).round() } else { 0.0 };
                        disco = serde_json::json!({ "libre_gb": lib, "total_gb": tot, "usado_pct": pct });
                    }
                    if let Some(arr) = v["procesos"].as_array() {
                        for p in arr {
                            procesos.push(serde_json::json!({
                                "nombre": p["Name"].as_str().unwrap_or("?"),
                                "pid": p["Id"].as_u64().unwrap_or(0),
                                "ram_mb": p["mb"].as_u64().unwrap_or(0),
                            }));
                        }
                    }
                }
            }
        }
        Ok(serde_json::json!({
            "cpu_pct": cpu.round(),
            "ram_pct": ram_pct.round(),
            "ram_usada_gb": ram_usada_gb,
            "ram_total_gb": ram_total_gb,
            "bateria": bateria,
            "cargando": cargando,
            "disco": disco,
            "procesos": procesos,
        }))
    }).await.map_err(|e| e.to_string())?
}

fn snippets_ruta() -> Option<PathBuf> { flor("snippets.json") }

#[tauri::command]
fn snippets_leer() -> Vec<serde_json::Value> {
    if let Some(v) = snippets_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_array().cloned())
    {
        return v;
    }
    vec![
        serde_json::json!({ "id": 1, "titulo": "Saludo rápido", "texto": "¡Hola! Te comparto los detalles por aquí:" }),
        serde_json::json!({ "id": 2, "titulo": "Separador de notas", "texto": "────────────────────────────" }),
    ]
}

#[tauri::command]
fn snippets_guardar(lista: Vec<serde_json::Value>) -> Result<Vec<serde_json::Value>, String> {
    let limpia: Vec<serde_json::Value> = lista.iter().take(60).filter_map(|it| {
        let tit: String = it.get("titulo")?.as_str()?.trim().chars().take(60).collect();
        let txt: String = it.get("texto")?.as_str()?.trim().chars().take(2000).collect();
        if txt.is_empty() { return None; }
        let id = it.get("id").and_then(|x| x.as_u64()).unwrap_or_else(ahora_ms);
        Some(serde_json::json!({ "id": id, "titulo": if tit.is_empty() { "Fragmento".to_string() } else { tit }, "texto": txt }))
    }).collect();
    if let (Some(r), Ok(s)) = (snippets_ruta(), serde_json::to_string_pretty(&limpia)) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let tmp = r.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
    Ok(limpia)
}

#[tauri::command]
fn snippet_copiar(app: AppHandle, texto: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let u16s: Vec<u8> = texto.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
        poner_portapapeles(windows::Win32::System::Ole::CF_UNICODETEXT.0 as u32, &u16s)?;
    }
    let res: String = texto.chars().take(64).collect();
    avisar(&app, "Copiado al portapapeles", &res, 2200);
    Ok(())
}

#[tauri::command]
async fn imagen_convertir(window: tauri::WebviewWindow, app: AppHandle, ruta: String, formato: String, calidad: Option<u8>, max_ancho: Option<u32>) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let res = tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
        let src = PathBuf::from(&ruta);
        if !src.is_file() { return Err("no encontré la imagen".into()); }
        let ext_in = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
        if !matches!(ext_in.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp" | "avif" | "jfif") {
            return Err("el archivo no es una imagen compatible".into());
        }
        let fmt = match formato.to_ascii_lowercase().as_str() {
            "webp" => "webp",
            "jpg" | "jpeg" => "jpg",
            "png" => "png",
            _ => return Err("formato no soportado (usa webp, jpg o png)".into()),
        };
        let q = calidad.unwrap_or(85).clamp(10, 100);
        let antes = src.metadata().map(|m| m.len()).unwrap_or(0);
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("imagen");
        let dir = src.parent().unwrap_or_else(|| Path::new("."));
        let mut dst = dir.join(format!("{stem}_ptrp.{fmt}"));
        let mut idx = 2u32;
        while dst.exists() && idx < 99 {
            dst = dir.join(format!("{stem}_ptrp_{idx}.{fmt}"));
            idx += 1;
        }

        let mut c = Command::new("ffmpeg");
        c.args(["-y", "-i"]).arg(&src);
        if let Some(mw) = max_ancho.filter(|&w| w >= 128 && w <= 8192) {
            c.args(["-vf", &format!("scale='min({mw},iw)':-2")]);
        }
        match fmt {
            "webp" => { c.args(["-c:v", "libwebp", "-quality", &q.to_string()]); }
            "jpg" => {
                // ffmpeg qscale 2 (mejor) .. 28 (más ligero)
                let qv = (31u32.saturating_sub((q as u32 * 29) / 100)).clamp(2, 28);
                c.args(["-q:v", &qv.to_string()]);
            }
            "png" => { c.args(["-compression_level", "9"]); }
            _ => {}
        }
        c.arg(&dst);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        let out = c.output().map_err(|e| format!("ffmpeg no disponible: {e}"))?;
        if !out.status.success() || !dst.is_file() {
            let err = String::from_utf8_lossy(&out.stderr);
            let ult = err.lines().last().unwrap_or("error desconocido");
            return Err(format!("no pude convertir la imagen: {ult}"));
        }
        let despues = dst.metadata().map(|m| m.len()).unwrap_or(0);
        let antes_kb = (antes as f64 / 1024.0).round() as u64;
        let despues_kb = (despues as f64 / 1024.0).round() as u64;
        let ahorro_pct = if antes > 0 { ((1.0 - (despues as f64 / antes as f64)) * 100.0).round() as i64 } else { 0 };
        Ok(serde_json::json!({
            "ok": true,
            "ruta": dst.to_string_lossy().to_string(),
            "nombre": dst.file_name().and_then(|s| s.to_str()).unwrap_or(""),
            "antes_kb": antes_kb,
            "despues_kb": despues_kb,
            "ahorro_pct": ahorro_pct,
        }))
    }).await.map_err(|e| e.to_string())??;
    let nom = res["nombre"].as_str().unwrap_or("imagen");
    let ahorro = res["ahorro_pct"].as_i64().unwrap_or(0);
    let sub = if ahorro >= 0 { format!("{} KB ({ahorro} % más ligera)", res["despues_kb"]) } else { format!("{} KB", res["despues_kb"]) };
    avisar(&app, &format!("Guardada {nom}"), &sub, 3500);
    Ok(res)
}

#[tauri::command]
async fn modo_escritorio(app: AppHandle, modo: String) -> Result<serde_json::Value, String> {
    let (titulo, desc, pausa, ahorro, dnd, tb_modo, auto_oc, barra_ver, barra_op, vol): (
        &str, &str, bool, bool, bool, &str, bool, bool, u8, f32
    ) = match modo.as_str() {
        "estudio" => ("Modo Estudio", "Fondo en ahorro · Sin avisos · Volumen 40 %", false, true, true, "transparente", false, true, 45, 0.40),
        "juego" => ("Modo Juego", "Fondo en pausa (0 % GPU) · Sin avisos · Barra oculta", true, true, true, "transparente", true, false, 0, 0.75),
        "noche" => ("Modo Noche", "Fondo suave · Sin avisos · Barra sutil · Volumen 25 %", false, true, true, "transparente", false, true, 22, 0.25),
        "normal" => ("Modo Normal", "Fondo completo · Avisos activos · Barra equilibrada", false, false, false, "transparente", false, true, 66, 0.65),
        _ => return Err("modo desconocido".into()),
    };
    {
        let c = app.state::<Control>();
        c.pausa.store(pausa, Ordering::Relaxed);
        c.ahorro.store(ahorro, Ordering::Relaxed);
        c.dnd.store(dnd, Ordering::Relaxed);
        poner_marca("no_molestar", dnd);
    }
    mandar_modo(&app);
    // Ajustar barra de tareas y barra flotante
    let mut tb = app.state::<BarraTareasEstado>().0.lock().unwrap().clone();
    tb.modo = tb_modo.into();
    tb.auto_ocultar = auto_oc;
    tb.barra_opacidad = barra_op;
    tb.barra_activa = barra_ver;
    let _ = barra_tareas_guardar(app.clone(), tb.to_json(), None).await;
    let _ = sonido(app.clone(), Some(vol), Some(false), Some(false)).await;
    avisar(&app, titulo, desc, 3800);
    Ok(serde_json::json!({ "ok": true, "modo": modo, "titulo": titulo, "desc": desc }))
}

// ---------- Portada personalizada para series de Biblioteca + Biblioteca de Juegos Externos / Portables (24-11-2026 — [Gemini — Gemini 4 Neon]) ----------

#[tauri::command]
async fn biblioteca_serie_portada(app: AppHandle, serie: String) -> Result<Option<String>, String> {
    let Some(img) = elegir_imagen(app).await? else { return Ok(None) };
    let src = PathBuf::from(&img);
    if !src.is_file() { return Err("imagen no encontrada".into()); }
    let ext = match src.extension().and_then(|e| e.to_str()).unwrap_or("jpg").to_ascii_lowercase().as_str() {
        "png" => "png",
        "webp" => "webp",
        _ => "jpg",
    };
    let dir = bib_posters_dir();
    let h = format!("{:016x}", hash_fnv1a(&serie));
    for e in ["jpg", "png", "webp"] {
        let _ = std::fs::remove_file(dir.join(format!("{h}.{e}")));
    }
    let nom = format!("{h}.{ext}");
    std::fs::copy(&src, dir.join(&nom)).map_err(|e| e.to_string())?;
    Ok(Some(nom))
}

#[derive(Default)]
struct JuegosActivos {
    ids: Mutex<Vec<String>>,
    prev_estado: Mutex<Option<(bool, bool, bool)>>,
}

static JUEGOS_LOCK: Mutex<()> = Mutex::new(());

fn juegos_ruta() -> Option<PathBuf> { flor("juegos.json") }

fn juegos_cargar() -> serde_json::Value {
    let mut doc: serde_json::Value = juegos_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if !doc["juegos"].is_array() { doc["juegos"] = serde_json::json!([]); }
    if !doc["modo_juego_auto"].is_boolean() { doc["modo_juego_auto"] = serde_json::json!(true); }
    doc
}

fn juegos_guardar_disco(doc: &serde_json::Value) {
    if let (Some(r), Ok(s)) = (juegos_ruta(), serde_json::to_string_pretty(doc)) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let tmp = r.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
}

fn limpiar_nombre_juego(p: &Path) -> String {
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("Juego");
    let low = stem.to_ascii_lowercase();
    let generico = matches!(low.as_str(), "game" | "start" | "play" | "launcher" | "main" | "client" | "win64-shipping" | "shipping")
        || low.ends_with("-win64-shipping")
        || low.ends_with("_x64")
        || low.ends_with("64");
    let raw = if generico {
        p.parent().and_then(|d| d.file_name()).and_then(|s| s.to_str()).unwrap_or(stem)
    } else {
        stem
    };
    raw.replace(['_', '.'], " ").trim().to_string()
}

fn es_exe_basura(p: &Path) -> bool {
    let nom = p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
    if !nom.ends_with(".exe") { return true; }
    let malas = [
        "unins", "setup", "install", "redist", "vcredist", "dxsetup", "directx", "dotnet",
        "crash", "updater", "update", "helper", "qtwebengine", "cef", "easyanticheat",
        "battleye", "ue4prereq", "ueprereq", "unitycrash", "7z", "7za", "ffmpeg", "ffprobe",
        "python", "node", "cmd", "powershell", "config", "settings", "register", "activation",
        "report", "diagnostic", "webview", "notification", "vc_redist", "oalinst", "physx",
    ];
    malas.iter().any(|m| nom.contains(m))
}

fn detectar_portada_junto_exe(id: &str, exe: &Path) -> Option<String> {
    let dir = exe.parent()?;
    let cands = ["cover.jpg", "cover.png", "cover.webp", "poster.jpg", "poster.png", "banner.jpg", "banner.png", "folder.jpg", "icon.png"];
    for c in cands {
        let p = dir.join(c);
        if p.is_file() {
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("jpg");
            let nom = format!("{id}.{ext}");
            if std::fs::copy(&p, juegos_portadas_dir().join(&nom)).is_ok() {
                return Some(nom);
            }
        }
    }
    None
}

fn inferir_categoria_juego(exe: &Path) -> &'static str {
    let full = exe.to_string_lossy().to_ascii_lowercase();
    if full.contains("emul") || full.contains("retroarch") || full.contains("dolphin") || full.contains("pcsx2") || full.contains("ryujinx") || full.contains("yuzu") || full.contains("cemu") || full.contains("ppsspp") || full.contains("rpcs3") {
        "Emulador"
    } else if full.contains("portable") {
        "Portable"
    } else if full.contains("itch") || full.contains("indie") {
        "Indie"
    } else {
        "PC"
    }
}

fn crear_entrada_juego(exe_path: &Path, args: String) -> serde_json::Value {
    let id = format!("g_{}_{:x}", ahora_ms(), hash_fnv1a(&exe_path.to_string_lossy()) & 0xffff);
    let nombre = limpiar_nombre_juego(exe_path);
    let portada = detectar_portada_junto_exe(&id, exe_path).unwrap_or_default();
    let cat = inferir_categoria_juego(exe_path);
    serde_json::json!({
        "id": id,
        "nombre": nombre,
        "exe": exe_path.to_string_lossy().to_string(),
        "args": args,
        "categoria": cat,
        "portada": portada,
        "favorito": false,
        "jugado_seg": 0,
        "ultimo_t": 0,
        "veces": 0,
    })
}

#[tauri::command]
fn juegos_leer(app: AppHandle) -> serde_json::Value {
    let _g = JUEGOS_LOCK.lock().unwrap();
    let mut doc = juegos_cargar();
    let corriendo = app.state::<JuegosActivos>().ids.lock().unwrap().clone();
    doc["corriendo"] = serde_json::json!(corriendo);
    doc
}

#[tauri::command]
fn juegos_cfg(modo_juego_auto: bool) -> serde_json::Value {
    let _g = JUEGOS_LOCK.lock().unwrap();
    let mut doc = juegos_cargar();
    doc["modo_juego_auto"] = serde_json::json!(modo_juego_auto);
    juegos_guardar_disco(&doc);
    doc
}

#[tauri::command]
async fn juego_elegir_exe() -> Result<Option<serde_json::Value>, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Añadir juego externo o portable a Wallposelenia'; $d.Filter = 'Juegos y ejecutables (*.exe;*.lnk;*.bat;*.cmd)|*.exe;*.lnk;*.bat;*.cmd|Todos (*.*)|*.*'; if ($d.ShowDialog() -eq 'OK') { $p = $d.FileName; $args = ''; if ($p -match '\.lnk$') { try { $sh = New-Object -ComObject WScript.Shell; $sc = $sh.CreateShortcut($p); if ($sc.TargetPath -and (Test-Path $sc.TargetPath)) { $p = $sc.TargetPath; $args = $sc.Arguments } } catch {} } [pscustomobject]@{ exe=$p; args=$args } | ConvertTo-Json -Compress }"#;
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
        let out = c.output().map_err(|e| e.to_string())?;
        let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if txt.is_empty() { return Ok(None); }
        let v: serde_json::Value = serde_json::from_str(&txt).map_err(|_| "no se pudo leer la selección".to_string())?;
        let exe_s = v["exe"].as_str().unwrap_or("").trim().to_string();
        let args_s = v["args"].as_str().unwrap_or("").trim().to_string();
        let exe = PathBuf::from(&exe_s);
        if !exe.is_file() { return Err("el archivo elegido no existe".into()); }

        let _g = JUEGOS_LOCK.lock().unwrap();
        let mut doc = juegos_cargar();
        let arr = doc["juegos"].as_array_mut().unwrap();
        if let Some(ex) = arr.iter().find(|j| j["exe"].as_str().is_some_and(|s| s.eq_ignore_ascii_case(&exe_s))) {
            return Ok(Some(ex.clone()));
        }
        let nuevo = crear_entrada_juego(&exe, args_s);
        arr.push(nuevo.clone());
        juegos_guardar_disco(&doc);
        return Ok(Some(nuevo));
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn juegos_escanear_carpeta() -> Result<serde_json::Value, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Elige una carpeta donde tengas juegos portables o externos'; $d.UseDescriptionForTitle = $true; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }"#;
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
        let out = c.output().map_err(|e| e.to_string())?;
        let sel = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if sel.is_empty() || !Path::new(&sel).is_dir() {
            return Ok(serde_json::json!({ "cancelado": true, "agregados": 0 }));
        }

        // Recorrer subcarpetas hasta profundidad 2 buscando el ejecutable principal por carpeta
        let mut encontrados: Vec<PathBuf> = Vec::new();
        let mut buscar_en = |dir: &Path| {
            let Ok(rd) = std::fs::read_dir(dir) else { return };
            let mut exes: Vec<PathBuf> = Vec::new();
            let mut subdirs: Vec<PathBuf> = Vec::new();
            for e in rd.flatten() {
                let p = e.path();
                if p.is_file() && !es_exe_basura(&p) { exes.push(p); }
                else if p.is_dir() { subdirs.push(p); }
            }
            // Preferir el .exe más grande de cada carpeta de juego
            if !exes.is_empty() {
                exes.sort_by_key(|p| std::cmp::Reverse(p.metadata().map(|m| m.len()).unwrap_or(0)));
                encontrados.push(exes[0].clone());
            }
            for sd in subdirs.into_iter().take(80) {
                let nom = sd.file_name().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
                if matches!(nom.as_str(), "_commonredist" | "redist" | "directx" | "engine" | "movies" | "data" | "assets" | "audio" | "shaders" | "logs" | "saves" | "mono" | "monobleedingedge") {
                    continue;
                }
                let Ok(rd2) = std::fs::read_dir(&sd) else { continue };
                let mut ex2: Vec<PathBuf> = rd2.flatten().map(|e| e.path()).filter(|p| p.is_file() && !es_exe_basura(p)).collect();
                if !ex2.is_empty() {
                    ex2.sort_by_key(|p| std::cmp::Reverse(p.metadata().map(|m| m.len()).unwrap_or(0)));
                    encontrados.push(ex2[0].clone());
                } else {
                    // Juegos Unreal Engine: <Juego>\Binaries\Win64\*.exe
                    let win64 = sd.join("Binaries").join("Win64");
                    if let Ok(rd3) = std::fs::read_dir(&win64) {
                        let mut ex3: Vec<PathBuf> = rd3.flatten().map(|e| e.path()).filter(|p| p.is_file() && !es_exe_basura(p)).collect();
                        if !ex3.is_empty() {
                            ex3.sort_by_key(|p| std::cmp::Reverse(p.metadata().map(|m| m.len()).unwrap_or(0)));
                            encontrados.push(ex3[0].clone());
                        }
                    }
                }
            }
        };
        buscar_en(Path::new(&sel));

        let _g = JUEGOS_LOCK.lock().unwrap();
        let mut doc = juegos_cargar();
        let arr = doc["juegos"].as_array_mut().unwrap();
        let mut agregados = 0usize;
        for exe in encontrados.into_iter().take(60) {
            let s = exe.to_string_lossy().to_string();
            if arr.iter().any(|j| j["exe"].as_str().is_some_and(|x| x.eq_ignore_ascii_case(&s))) {
                continue;
            }
            arr.push(crear_entrada_juego(&exe, String::new()));
            agregados += 1;
        }
        if agregados > 0 { juegos_guardar_disco(&doc); }
        return Ok(serde_json::json!({ "cancelado": false, "agregados": agregados, "carpeta": sel }));
    }
    #[cfg(not(windows))]
    Ok(serde_json::json!({ "cancelado": true, "agregados": 0 }))
}

#[tauri::command]
fn juego_guardar(juego: serde_json::Value) -> Result<serde_json::Value, String> {
    let id = juego["id"].as_str().ok_or("falta id")?.to_string();
    let _g = JUEGOS_LOCK.lock().unwrap();
    let mut doc = juegos_cargar();
    let arr = doc["juegos"].as_array_mut().unwrap();
    let item = arr.iter_mut().find(|j| j["id"].as_str() == Some(id.as_str())).ok_or("juego no encontrado")?;
    if let Some(n) = juego.get("nombre").and_then(|v| v.as_str()) {
        let t = n.trim();
        if !t.is_empty() { item["nombre"] = serde_json::json!(t.chars().take(80).collect::<String>()); }
    }
    if let Some(a) = juego.get("args").and_then(|v| v.as_str()) {
        item["args"] = serde_json::json!(a.trim().chars().take(240).collect::<String>());
    }
    if let Some(c) = juego.get("categoria").and_then(|v| v.as_str()) {
        item["categoria"] = serde_json::json!(c.trim().chars().take(32).collect::<String>());
    }
    if let Some(f) = juego.get("favorito").and_then(|v| v.as_bool()) {
        item["favorito"] = serde_json::json!(f);
    }
    let copia = item.clone();
    juegos_guardar_disco(&doc);
    Ok(copia)
}

#[tauri::command]
fn juego_borrar(window: tauri::WebviewWindow, id: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let _g = JUEGOS_LOCK.lock().unwrap();
    let mut doc = juegos_cargar();
    if let Some(arr) = doc["juegos"].as_array_mut() {
        for j in arr.iter().filter(|j| j["id"].as_str() == Some(id.as_str())) {
            if let Some(p) = j["portada"].as_str().filter(|s| !s.is_empty() && es_hijo(s)) {
                let _ = std::fs::remove_file(juegos_portadas_dir().join(p));
            }
        }
        arr.retain(|j| j["id"].as_str() != Some(id.as_str()));
    }
    juegos_guardar_disco(&doc);
    Ok(doc)
}

#[tauri::command]
async fn juego_elegir_portada(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let Some(img) = elegir_imagen(app).await? else { return Ok(None) };
    let src = PathBuf::from(&img);
    if !src.is_file() { return Err("imagen no encontrada".into()); }
    let ext = match src.extension().and_then(|e| e.to_str()).unwrap_or("jpg").to_ascii_lowercase().as_str() {
        "png" => "png",
        "webp" => "webp",
        _ => "jpg",
    };
    let dir = juegos_portadas_dir();
    let nom = format!("{id}_{}.{ext}", ahora_ms() % 10000);
    std::fs::copy(&src, dir.join(&nom)).map_err(|e| e.to_string())?;
    let _g = JUEGOS_LOCK.lock().unwrap();
    let mut doc = juegos_cargar();
    if let Some(arr) = doc["juegos"].as_array_mut() {
        if let Some(j) = arr.iter_mut().find(|j| j["id"].as_str() == Some(id.as_str())) {
            if let Some(ant) = j["portada"].as_str().filter(|s| !s.is_empty()) {
                let _ = std::fs::remove_file(dir.join(ant));
            }
            j["portada"] = serde_json::json!(nom);
            juegos_guardar_disco(&doc);
        }
    }
    Ok(Some(nom))
}

#[tauri::command]
async fn juego_lanzar(window: tauri::WebviewWindow, app: AppHandle, id: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio", "menu"])?;
    let (nombre, exe_s, args_s, auto_modo, confirmar) = {
        let _g = JUEGOS_LOCK.lock().unwrap();
        let doc = juegos_cargar();
        let auto = doc["modo_juego_auto"].as_bool().unwrap_or(true);
        let j = doc["juegos"].as_array().and_then(|a| a.iter().find(|x| x["id"].as_str() == Some(id.as_str()))).ok_or("juego no encontrado")?;
        (
            j["nombre"].as_str().unwrap_or("Juego").to_string(),
            j["exe"].as_str().unwrap_or("").to_string(),
            j["args"].as_str().unwrap_or("").to_string(),
            auto,
            j["confirmar"].as_bool().unwrap_or(false),
        )
    };
    let (exe_res, args_lnk) = resolver_lnk_win(Path::new(&exe_s));
    let exe = exe_res;
    let args_s = if args_s.trim().is_empty() && !args_lnk.is_empty() { args_lnk } else { args_s };
    if !exe.is_file() { return Err(format!("no encuentro el ejecutable: {}", exe.display())); }
    if confirmar {
        // Viene de un respaldo importado (config_importar_zip): el permiso lo da la persona en un dialogo de Windows, no la pagina.
        // Fuera del hilo principal (no congela las ventanas), uno a la vez, y sin NUL: MessageBox cortaria el texto ahi y esconderia el .exe.
        #[cfg(windows)]
        {
            static DIALOGO: AtomicBool = AtomicBool::new(false);
            if DIALOGO.swap(true, Ordering::SeqCst) { return Err("ya hay un aviso abierto".into()); }
            let dueno = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
            let txt = format!("«{nombre}» viene de un respaldo importado.\n\n¿Ejecutar este programa?\n\n{exe_s} {args_s}").replace('\0', "");
            let si = tauri::async_runtime::spawn_blocking(move || unsafe {
                use windows::{core::HSTRING, Win32::{Foundation::HWND, UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONWARNING, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO}}};
                MessageBoxW(Some(HWND(dueno as *mut _)), &HSTRING::from(txt), &HSTRING::from("Wallposelenia: juego importado"), MB_YESNO | MB_ICONWARNING | MB_TOPMOST | MB_SETFOREGROUND) == IDYES
            }).await;
            DIALOGO.store(false, Ordering::SeqCst);
            if !si.unwrap_or(false) { return Err("lanzamiento cancelado".into()); }
        }
        let _g = JUEGOS_LOCK.lock().unwrap();
        let mut doc = juegos_cargar();
        if let Some(j) = doc["juegos"].as_array_mut().and_then(|a| a.iter_mut().find(|x| x["id"].as_str() == Some(id.as_str()))) {
            if let Some(o) = j.as_object_mut() { o.remove("confirmar"); }
        }
        juegos_guardar_disco(&doc);
    }

    // Rust escapa los argumentos de .bat/.cmd si los lanza el mismo; con `cmd /c` explicito no lo haria
    let mut cmd = Command::new(&exe);
    if let Some(dir) = exe.parent() { cmd.current_dir(dir); }
    for tok in args_s.split_whitespace() { cmd.arg(tok); }
    let mut child = cmd.spawn().map_err(|e| format!("no pude lanzar {nombre}: {e}"))?;

    // Activar Modo Juego automático si está habilitado (pausa fondo = 0% GPU + No molestar)
    let act = app.state::<JuegosActivos>();
    {
        let mut ids = act.ids.lock().unwrap();
        if ids.is_empty() && auto_modo {
            let c = app.state::<Control>();
            let prev = (c.pausa.load(Ordering::Relaxed), c.ahorro.load(Ordering::Relaxed), c.dnd.load(Ordering::Relaxed));
            *act.prev_estado.lock().unwrap() = Some(prev);
            c.pausa.store(true, Ordering::Relaxed);
            c.ahorro.store(true, Ordering::Relaxed);
            c.dnd.store(true, Ordering::Relaxed);
            mandar_modo(&app);
        }
        if !ids.contains(&id) { ids.push(id.clone()); }
    }
    let msg_sub = if auto_modo { "Modo Juego activo · Fondo en pausa (0 % GPU)" } else { "Lanzado desde Wallposelenia" };
    avisar(&app, &format!("Jugando a {nombre}"), msg_sub, 3400);
    let _ = app.emit("juegos_actualizados", ());

    let app_h = app.clone();
    let id_h = id.clone();
    let nom_h = nombre.clone();
    std::thread::spawn(move || {
        let inicio = std::time::Instant::now();
        let _ = child.wait();
        let segs = inicio.elapsed().as_secs();
        {
            let _g = JUEGOS_LOCK.lock().unwrap();
            let mut doc = juegos_cargar();
            if let Some(arr) = doc["juegos"].as_array_mut() {
                if let Some(j) = arr.iter_mut().find(|x| x["id"].as_str() == Some(id_h.as_str())) {
                    let prev_s = j["jugado_seg"].as_u64().unwrap_or(0);
                    let prev_v = j["veces"].as_u64().unwrap_or(0);
                    j["jugado_seg"] = serde_json::json!(prev_s + segs);
                    j["veces"] = serde_json::json!(prev_v + 1);
                    j["ultimo_t"] = serde_json::json!(ahora_ms());
                    juegos_guardar_disco(&doc);
                }
            }
        }
        let act = app_h.state::<JuegosActivos>();
        let restaurar = {
            let mut ids = act.ids.lock().unwrap();
            ids.retain(|x| x != &id_h);
            if ids.is_empty() { act.prev_estado.lock().unwrap().take() } else { None }
        };
        if let Some((p, a, d)) = restaurar {
            let c = app_h.state::<Control>();
            c.pausa.store(p, Ordering::Relaxed);
            c.ahorro.store(a, Ordering::Relaxed);
            c.dnd.store(d, Ordering::Relaxed);
            mandar_modo(&app_h);
        }
        let _ = app_h.emit("juegos_actualizados", ());
        if segs >= 60 {
            let mins = segs / 60;
            avisar(&app_h, &format!("Sesión terminada · {nom_h}"), &format!("{mins} min jugados · Fondo restaurado"), 3600);
        } else if restaurar.is_some() {
            avisar(&app_h, "Modo Juego finalizado", "Fondo animado restaurado", 2400);
        }
    });

    Ok(serde_json::json!({ "ok": true, "id": id, "nombre": nombre }))
}

// ---------- Grabador de pantalla / GIF y Recortador de vídeos (ffmpeg) (24-11-2026 — [Gemini — Gemini 4 Neon]) ----------

struct GrabacionActiva {
    child: std::process::Child,
    ruta_tmp: PathBuf,
    ruta_final: PathBuf,
    formato: String,
    inicio: std::time::Instant,
}

#[derive(Default)]
struct GrabadorEstado(Mutex<Option<GrabacionActiva>>);

fn carpeta_grabaciones() -> PathBuf {
    let base = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
    let d = base.join("Videos").join(CARPETA_USUARIO);
    let _ = std::fs::create_dir_all(&d);
    d
}

#[tauri::command]
fn grabacion_estado(app: AppHandle) -> serde_json::Value {
    let est = app.state::<GrabadorEstado>();
    let g = est.0.lock().unwrap();
    match &*g {
        Some(a) => serde_json::json!({
            "grabando": true,
            "segundos": a.inicio.elapsed().as_secs(),
            "formato": a.formato,
            "ruta": a.ruta_final.to_string_lossy().to_string(),
        }),
        None => serde_json::json!({ "grabando": false, "segundos": 0, "formato": "", "ruta": "" }),
    }
}

#[tauri::command]
fn grabacion_iniciar(app: AppHandle, formato: String, altura: Option<u32>) -> Result<serde_json::Value, String> {
    let fmt = if formato.eq_ignore_ascii_case("gif") { "gif" } else { "mp4" };
    let alt = altura.unwrap_or(if fmt == "gif" { 480 } else { 720 }).clamp(360, 1080);
    let est = app.state::<GrabadorEstado>();
    let mut guard = est.0.lock().unwrap();
    if guard.is_some() { return Err("ya hay una grabación en curso".into()); }
    let dir = carpeta_grabaciones();
    let ts = ahora_ms();
    let ruta_final = dir.join(format!("clip_{ts}.{fmt}"));
    let ruta_tmp = if fmt == "gif" { dir.join(format!("clip_{ts}_tmp.mp4")) } else { ruta_final.clone() };
    let fps = if fmt == "gif" { "15" } else { "30" };

    let mut c = Command::new("ffmpeg");
    c.args(["-y", "-f", "gdigrab", "-framerate", fps, "-i", "desktop",
            "-vf", &format!("scale=-2:{alt}"),
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-movflags", "+faststart"])
     .arg(&ruta_tmp)
     .stdin(Stdio::piped())
     .stdout(Stdio::null())
     .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let child = c.spawn().map_err(|e| format!("no pude iniciar ffmpeg: {e}"))?;
    *guard = Some(GrabacionActiva {
        child, ruta_tmp, ruta_final: ruta_final.clone(), formato: fmt.into(), inicio: std::time::Instant::now(),
    });
    avisar(&app, "Grabación iniciada", &format!("Capturando pantalla en {} ({alt}p)", fmt.to_uppercase()), 2500);
    Ok(serde_json::json!({ "ok": true, "formato": fmt, "ruta": ruta_final.to_string_lossy().to_string() }))
}

#[tauri::command]
async fn grabacion_detener(app: AppHandle) -> Result<serde_json::Value, String> {
    let activa = app.state::<GrabadorEstado>().0.lock().unwrap().take().ok_or("no había ninguna grabación activa")?;
    let res = tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
        use std::io::Write;
        let mut child = activa.child;
        if let Some(mut sin) = child.stdin.take() {
            let _ = sin.write_all(b"q\n");
            let _ = sin.flush();
        }
        for _ in 0..60 {
            if matches!(child.try_wait(), Ok(Some(_))) { break; }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();

        if !activa.ruta_tmp.is_file() {
            return Err("no se pudo guardar la grabación".into());
        }
        if activa.formato == "gif" {
            let mut c = Command::new("ffmpeg");
            c.args(["-y", "-i"]).arg(&activa.ruta_tmp)
             .args(["-vf", "fps=12,scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer"])
             .arg(&activa.ruta_final);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                c.creation_flags(0x0800_0000);
            }
            let o = c.output().map_err(|e| format!("error convirtiendo a GIF: {e}"))?;
            let _ = std::fs::remove_file(&activa.ruta_tmp);
            if !o.status.success() || !activa.ruta_final.is_file() {
                return Err("falló la conversión a GIF".into());
            }
        }
        let tam_kb = activa.ruta_final.metadata().map(|m| (m.len() as f64 / 1024.0).round() as u64).unwrap_or(0);
        let nom = activa.ruta_final.file_name().and_then(|s| s.to_str()).unwrap_or("clip").to_string();
        Ok(serde_json::json!({
            "ok": true,
            "ruta": activa.ruta_final.to_string_lossy().to_string(),
            "nombre": nom,
            "tam_kb": tam_kb,
            "segundos": activa.inicio.elapsed().as_secs(),
        }))
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "Grabación guardada", &format!("{} ({} KB)", res["nombre"].as_str().unwrap_or(""), res["tam_kb"]), 3800);
    Ok(res)
}

#[tauri::command]
async fn video_elegir_archivo() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Elegir vídeo para recortar clip'; $d.Filter = 'Vídeos (*.mp4;*.mkv;*.webm;*.mov;*.avi)|*.mp4;*.mkv;*.webm;*.mov;*.avi|Todos (*.*)|*.*'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }"#;
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
        let out = c.output().map_err(|e| e.to_string())?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Ok((!s.is_empty()).then_some(s));
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn video_recortar(window: tauri::WebviewWindow, app: AppHandle, ruta: String, inicio: String, fin: String, formato: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let res = tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
        let src = PathBuf::from(&ruta);
        if !src.is_file() { return Err("no encontré el vídeo".into()); }
        let ini = inicio.trim().to_string();
        let fn_t = fin.trim().to_string();
        let valido_t = |s: &str| !s.is_empty() && s.len() <= 12 && s.chars().all(|c| c.is_ascii_digit() || c == ':' || c == '.');
        if !valido_t(&ini) || !valido_t(&fn_t) {
            return Err("usa tiempos válidos como 00:00:10 o 15".into());
        }
        let fmt = if formato.eq_ignore_ascii_case("gif") { "gif" } else { "mp4" };
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("clip");
        let dir = src.parent().unwrap_or_else(|| Path::new("."));
        let mut dst = dir.join(format!("{stem}_clip.{fmt}"));
        let mut k = 2u32;
        while dst.exists() && k < 99 { dst = dir.join(format!("{stem}_clip_{k}.{fmt}")); k += 1; }

        let mut c = Command::new("ffmpeg");
        c.args(["-y", "-ss", &ini, "-to", &fn_t, "-i"]).arg(&src);
        if fmt == "gif" {
            c.args(["-vf", "fps=14,scale=560:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer"]);
        } else {
            c.args(["-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-movflags", "+faststart"]);
        }
        c.arg(&dst);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000);
        }
        let out = c.output().map_err(|e| format!("ffmpeg no disponible: {e}"))?;
        if !out.status.success() || !dst.is_file() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!("no pude recortar el clip: {}", err.lines().last().unwrap_or("error")));
        }
        let tam_kb = dst.metadata().map(|m| (m.len() as f64 / 1024.0).round() as u64).unwrap_or(0);
        Ok(serde_json::json!({
            "ok": true,
            "ruta": dst.to_string_lossy().to_string(),
            "nombre": dst.file_name().and_then(|s| s.to_str()).unwrap_or(""),
            "tam_kb": tam_kb,
        }))
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "Clip creado", &format!("{} ({} KB)", res["nombre"].as_str().unwrap_or(""), res["tam_kb"]), 3500);
    Ok(res)
}

// ---------- Mando PS4/PS5: Barra LED directa USB HID + Modo Ratón desde el sofá (Win32 SendInput) ----------

#[tauri::command]
async fn mando_led(r: u8, g: u8, b: u8, rumble: Option<bool>) -> Result<serde_json::Value, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
            use std::io::Write;
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-PnpDevice -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match '^HID\\VID_054C&PID_(05C4|09CC|0CE6|0DF2)' } | ForEach-Object { $_.InstanceId }"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let ids: Vec<String> = String::from_utf8_lossy(&out.stdout).lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect();
            if ids.is_empty() {
                return Err("Conecta tu mando PS4 (DualShock 4) o PS5 (DualSense) por cable USB para cambiar la barra de luz directamente (por Bluetooth usa DS4Windows).".into());
            }
            let rmb = if rumble == Some(true) { 140u8 } else { 0u8 };
            for id in ids {
                let es_ds5 = id.to_ascii_uppercase().contains("0CE6") || id.to_ascii_uppercase().contains("0DF2");
                let dev_path = format!(r"\\?\{}#{{4d1e55b2-f16f-11cf-88cb-001111000030}}", id.replace('\\', "#"));
                if let Ok(mut f) = std::fs::OpenOptions::new().read(true).write(true).open(&dev_path) {
                    let ok = if es_ds5 {
                        let mut pkt = [0u8; 48];
                        pkt[0] = 0x02;
                        pkt[1] = 0x03; // vibración
                        pkt[2] = 0x04; // LED color
                        pkt[3] = rmb;
                        pkt[4] = rmb;
                        pkt[45] = r;
                        pkt[46] = g;
                        pkt[47] = b;
                        f.write_all(&pkt).is_ok()
                    } else {
                        let mut pkt = [0u8; 32];
                        pkt[0] = 0x05;
                        pkt[1] = 0xFF;
                        pkt[2] = 0x04;
                        pkt[4] = rmb;
                        pkt[5] = rmb;
                        pkt[6] = r;
                        pkt[7] = g;
                        pkt[8] = b;
                        f.write_all(&pkt).is_ok()
                    };
                    if ok {
                        return Ok(serde_json::json!({ "ok": true, "modelo": if es_ds5 { "PS5 DualSense" } else { "PS4 DualShock 4" }, "hex": format!("#{r:02X}{g:02X}{b:02X}") }));
                    }
                }
            }
            Err("Windows bloqueó el acceso exclusivo HID del mando (si tienes Steam Input o DS4Windows controlando el LED, desactiva el control de luz allí).".into())
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}

#[tauri::command]
fn mando_raton(dx: i32, dy: i32, clic: Option<String>, rueda: Option<i32>) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Input::KeyboardAndMouse::*;
        let mut inputs: Vec<INPUT> = Vec::new();
        if dx != 0 || dy != 0 {
            inputs.push(INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE, time: 0, dwExtraInfo: 0 } },
            });
        }
        if let Some(c) = clic.as_deref() {
            let (dn, up) = match c {
                "izq" => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
                "der" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
                _ => (MOUSE_EVENT_FLAGS(0), MOUSE_EVENT_FLAGS(0)),
            };
            if dn.0 != 0 {
                inputs.push(INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dwFlags: dn, ..Default::default() } } });
                inputs.push(INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dwFlags: up, ..Default::default() } } });
            }
        }
        if let Some(w) = rueda.filter(|&x| x != 0) {
            inputs.push(INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 { mi: MOUSEINPUT { mouseData: w as u32, dwFlags: MOUSEEVENTF_WHEEL, ..Default::default() } },
            });
        }
        if !inputs.is_empty() {
            let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        }
    }
}

// ---------- Control multimedia global + Ratón sofá nativo en Rust (XInput + DirectInput PS4/PS5/HID) ----------

#[derive(Clone)]
struct MandoMediaCfg {
    multimedia: bool,
    combo_seguro: bool,
    raton: bool,
    osd: bool,
    conectado: bool,
    fuente: String,
    ultima_accion: String,
}

impl Default for MandoMediaCfg {
    fn default() -> Self {
        Self {
            multimedia: false,
            combo_seguro: false,
            raton: false,
            osd: true,
            conectado: false,
            fuente: String::new(),
            ultima_accion: String::new(),
        }
    }
}

struct MandoMediaEstado(Mutex<MandoMediaCfg>);

fn mando_media_ruta() -> Option<PathBuf> { flor("mando_media.json") }

fn mando_media_cargar_disco() -> MandoMediaCfg {
    let mut c = MandoMediaCfg::default();
    if let Some(p) = mando_media_ruta() {
        if let Ok(t) = std::fs::read_to_string(&p) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) {
                c.multimedia = v["multimedia"].as_bool().unwrap_or(false);
                c.combo_seguro = v["combo_seguro"].as_bool().unwrap_or(false);
                c.raton = v["raton"].as_bool().unwrap_or(false);
                c.osd = v["osd"].as_bool().unwrap_or(true);
            }
        }
    }
    c
}

fn mando_media_guardar_disco(c: &MandoMediaCfg) {
    if let Some(p) = mando_media_ruta() {
        let j = serde_json::json!({
            "multimedia": c.multimedia,
            "combo_seguro": c.combo_seguro,
            "raton": c.raton,
            "osd": c.osd,
        });
        if let Ok(s) = serde_json::to_string_pretty(&j) {
            let _ = std::fs::write(&p, s.as_bytes());
        }
    }
}

fn mando_media_json(c: &MandoMediaCfg) -> serde_json::Value {
    serde_json::json!({
        "multimedia": c.multimedia,
        "combo_seguro": c.combo_seguro,
        "raton": c.raton,
        "osd": c.osd,
        "conectado": c.conectado,
        "fuente": c.fuente,
        "ultima_accion": c.ultima_accion,
    })
}

#[tauri::command]
fn mando_media_leer(est: tauri::State<'_, MandoMediaEstado>) -> serde_json::Value {
    let g = est.0.lock().unwrap();
    mando_media_json(&g)
}

#[tauri::command]
async fn mando_media_guardar(
    app: AppHandle,
    est: tauri::State<'_, MandoMediaEstado>,
    multimedia: bool,
    combo_seguro: bool,
    raton: bool,
    osd: bool,
) -> Result<serde_json::Value, String> {
    let snap = {
        let mut g = est.0.lock().unwrap();
        let cambio_media = g.multimedia != multimedia;
        g.multimedia = multimedia;
        g.combo_seguro = combo_seguro;
        g.raton = raton;
        g.osd = osd;
        mando_media_guardar_disco(&g);
        (mando_media_json(&g), cambio_media)
    };
    if snap.1 && osd {
        let titulo = if multimedia { "Mando multimedia activo" } else { "Mando multimedia apagado" };
        let sub = if multimedia && combo_seguro { "Mantén Share/Back + botón" } else if multimedia { "Modo Sofá directo · global" } else { "" };
        avisar(&app, titulo, sub, 1600);
    }
    Ok(snap.0)
}

#[cfg(windows)]
fn enviar_tecla_vk(vk: u16) {
    unsafe {
        use windows::Win32::UI::Input::KeyboardAndMouse::*;
        let ins = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), ..Default::default() } },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), dwFlags: KEYEVENTF_KEYUP, ..Default::default() } },
            },
        ];
        let _ = SendInput(&ins, std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(windows)]
fn ajustar_volumen_delta(delta: f32) -> Option<(u32, bool)> {
    con_com(move || unsafe {
        use windows::Win32::Media::Audio::*;
        let v = volumen_de(eRender)?;
        let cur = v.GetMasterVolumeLevelScalar()?;
        let nxt = (cur + delta).clamp(0.0, 1.0);
        v.SetMasterVolumeLevelScalar(nxt, std::ptr::null())?;
        if delta > 0.0 { let _ = v.SetMute(false, std::ptr::null()); }
        let mudo = v.GetMute()?.as_bool();
        Ok(((nxt * 100.0).round() as u32, mudo))
    }).ok()
}

#[cfg(windows)]
fn alternar_silencio_sistema() -> Option<bool> {
    con_com(|| unsafe {
        use windows::Win32::Media::Audio::*;
        let v = volumen_de(eRender)?;
        let mudo = !v.GetMute()?.as_bool();
        v.SetMute(mudo, std::ptr::null())?;
        Ok(mudo)
    }).ok()
}

#[cfg(windows)]
fn vigilar_mando_multimedia(app: AppHandle) {
    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryA(lp_lib_file_name: *const u8) -> *mut std::ffi::c_void;
        fn GetProcAddress(h_module: *mut std::ffi::c_void, lp_proc_name: *const u8) -> *mut std::ffi::c_void;
    }
    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct XInputGamepad {
        w_buttons: u16,
        b_left_trigger: u8,
        b_right_trigger: u8,
        s_thumb_lx: i16,
        s_thumb_ly: i16,
        s_thumb_rx: i16,
        s_thumb_ry: i16,
    }
    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct XInputState {
        dw_packet_number: u32,
        gamepad: XInputGamepad,
    }
    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct JoyInfoEx {
        dw_size: u32,
        dw_flags: u32,
        dw_xpos: u32,
        dw_ypos: u32,
        dw_zpos: u32,
        dw_rpos: u32,
        dw_upos: u32,
        dw_vpos: u32,
        dw_buttons: u32,
        dw_button_number: u32,
        dw_pov: u32,
        dw_reserved1: u32,
        dw_reserved2: u32,
    }
    type FnXInputGetState = unsafe extern "system" fn(u32, *mut XInputState) -> u32;
    type FnJoyGetPosEx = unsafe extern "system" fn(u32, *mut JoyInfoEx) -> u32;

    #[derive(Default, Clone, Copy)]
    struct Lectura {
        conectado: bool,
        fuente: &'static str,
        play_pausa: bool,
        ant: bool,
        sig: bool,
        up: bool,
        down: bool,
        left: bool,
        right: bool,
        mute: bool,
        pantalla: bool,
        clic_izq: bool,
        clic_der: bool,
        combo_mod: bool,
        lx: f32,
        ly: f32,
        ry: f32,
    }

    fn dz(v: f32, dead: f32) -> f32 {
        if v.abs() < dead { 0.0 } else { v.signum() * ((v.abs() - dead) / (1.0 - dead)).powf(1.6) }
    }

    std::thread::spawn(move || {
        let fn_xinput: Option<FnXInputGetState> = unsafe {
            let mut h = LoadLibraryA(b"xinput1_4.dll\0".as_ptr());
            if h.is_null() { h = LoadLibraryA(b"xinput1_3.dll\0".as_ptr()); }
            if h.is_null() { h = LoadLibraryA(b"xinput9_1_0.dll\0".as_ptr()); }
            if h.is_null() { None } else {
                let p = GetProcAddress(h, b"XInputGetState\0".as_ptr());
                if p.is_null() { None } else { Some(std::mem::transmute::<*mut std::ffi::c_void, FnXInputGetState>(p)) }
            }
        };
        let fn_joy: Option<FnJoyGetPosEx> = unsafe {
            let h = LoadLibraryA(b"winmm.dll\0".as_ptr());
            if h.is_null() { None } else {
                let p = GetProcAddress(h, b"joyGetPosEx\0".as_ptr());
                if p.is_null() { None } else { Some(std::mem::transmute::<*mut std::ffi::c_void, FnJoyGetPosEx>(p)) }
            }
        };

        let leer_xi = |id: u32| -> Option<Lectura> {
            let f = fn_xinput?;
            let mut st = XInputState::default();
            if unsafe { f(id, &mut st) } != 0 { return None; }
            let b = st.gamepad.w_buttons;
            Some(Lectura {
                conectado: true,
                fuente: "XInput (Xbox / DS4Windows)",
                play_pausa: (b & 0x8000) != 0 || (b & 0x0010) != 0,
                ant: (b & 0x0100) != 0,
                sig: (b & 0x0200) != 0,
                up: (b & 0x0001) != 0,
                down: (b & 0x0002) != 0,
                left: (b & 0x0004) != 0,
                right: (b & 0x0008) != 0,
                mute: (b & 0x0040) != 0,
                pantalla: (b & 0x4000) != 0,
                clic_izq: (b & 0x1000) != 0,
                clic_der: (b & 0x2000) != 0,
                combo_mod: (b & 0x0020) != 0,
                lx: st.gamepad.s_thumb_lx as f32 / 32768.0,
                ly: -(st.gamepad.s_thumb_ly as f32 / 32768.0),
                ry: -(st.gamepad.s_thumb_ry as f32 / 32768.0),
            })
        };
        let leer_wm = |id: u32| -> Option<Lectura> {
            let f = fn_joy?;
            let mut ji = JoyInfoEx {
                dw_size: std::mem::size_of::<JoyInfoEx>() as u32,
                dw_flags: 0x0000_00FF,
                ..Default::default()
            };
            if unsafe { f(id, &mut ji) } != 0 { return None; }
            let b = ji.dw_buttons;
            let pov = ji.dw_pov;
            let pov_ok = pov < 36000;
            Some(Lectura {
                conectado: true,
                fuente: "DirectInput (PS4 / PS5 / HID)",
                play_pausa: (b & 0x0008) != 0 || (b & 0x0200) != 0, // △ o Options
                ant: (b & 0x0010) != 0,                              // L1
                sig: (b & 0x0020) != 0,                              // R1
                up: pov_ok && (pov <= 4500 || pov >= 31500),
                right: pov_ok && (4500..=13500).contains(&pov),
                down: pov_ok && (13500..=22500).contains(&pov),
                left: pov_ok && (22500..=31500).contains(&pov),
                mute: (b & 0x0400) != 0,                             // L3
                pantalla: (b & 0x0001) != 0,                         // □
                clic_izq: (b & 0x0002) != 0,                         // ✕
                clic_der: (b & 0x0004) != 0,                         // ○
                combo_mod: (b & 0x0100) != 0,                        // Share / Create
                lx: (ji.dw_xpos as f32 - 32768.0) / 32768.0,
                ly: (ji.dw_ypos as f32 - 32768.0) / 32768.0,
                ry: (ji.dw_rpos as f32 - 32768.0) / 32768.0,
            })
        };

        // Recordar slot conectado para NO sondear slots desconectados de XInput 160 veces/s
        let mut slot_activo: Option<(bool, u32)> = None;
        let mut ultimo_escaneo = std::time::Instant::now() - std::time::Duration::from_secs(5);
        let mut leer = || -> Lectura {
            if let Some((es_xi, id)) = slot_activo {
                if let Some(l) = if es_xi { leer_xi(id) } else { leer_wm(id) } {
                    return l;
                }
                slot_activo = None;
            }
            if ultimo_escaneo.elapsed().as_millis() < 1400 {
                return Lectura::default();
            }
            ultimo_escaneo = std::time::Instant::now();
            for id in 0..4u32 {
                if let Some(l) = leer_xi(id) { slot_activo = Some((true, id)); return l; }
            }
            for id in 0..8u32 {
                if let Some(l) = leer_wm(id) { slot_activo = Some((false, id)); return l; }
            }
            Lectura::default()
        };

        let mut prev = Lectura::default();
        let mut last_vol = std::time::Instant::now() - std::time::Duration::from_secs(1);
        let mut last_seek = std::time::Instant::now() - std::time::Duration::from_secs(1);
        let mut tick: u64 = 0;

        loop {
            let (media_on, combo_on, raton_on, osd_on) = {
                let est = app.state::<MandoMediaEstado>();
                let g = est.0.lock().unwrap();
                (g.multimedia, g.combo_seguro, g.raton, g.osd)
            };

            if !media_on && !raton_on {
                tick = tick.wrapping_add(1);
                if tick % 5 == 0 {
                    let cur = leer();
                    let est = app.state::<MandoMediaEstado>();
                    let mut g = est.0.lock().unwrap();
                    g.conectado = cur.conectado;
                    g.fuente = cur.fuente.to_string();
                }
                prev = Lectura::default();
                std::thread::sleep(std::time::Duration::from_millis(240));
                continue;
            }

            let cur = leer();
            {
                let est = app.state::<MandoMediaEstado>();
                let mut g = est.0.lock().unwrap();
                if g.conectado != cur.conectado || g.fuente != cur.fuente {
                    g.conectado = cur.conectado;
                    g.fuente = cur.fuente.to_string();
                }
            }

            if cur.conectado {
                let mut accion_lbl: Option<String> = None;
                let permite_media = media_on && (!combo_on || cur.combo_mod);

                if permite_media {
                    if cur.play_pausa && !prev.play_pausa {
                        enviar_tecla_vk(0xB3); // VK_MEDIA_PLAY_PAUSE
                        accion_lbl = Some("▶ Reproducir / Pausa".into());
                    } else if cur.ant && !prev.ant {
                        enviar_tecla_vk(0xB1); // VK_MEDIA_PREV_TRACK
                        accion_lbl = Some("⏮ Pista anterior".into());
                    } else if cur.sig && !prev.sig {
                        enviar_tecla_vk(0xB0); // VK_MEDIA_NEXT_TRACK
                        accion_lbl = Some("⏭ Siguiente pista".into());
                    } else if cur.mute && !prev.mute {
                        if let Some(m) = alternar_silencio_sistema() {
                            accion_lbl = Some(if m { "🔇 Volumen silenciado".into() } else { "🔊 Sonido activado".into() });
                        }
                    } else if cur.pantalla && !prev.pantalla {
                        enviar_tecla_vk(0x46); // F (YouTube / Anime / VLC / mpv / Netflix)
                        accion_lbl = Some("⛶ Pantalla completa".into());
                    }

                    let ahora = std::time::Instant::now();
                    if cur.up && (!prev.up || ahora.duration_since(last_vol).as_millis() >= 165) {
                        last_vol = ahora;
                        if let Some((pct, _)) = ajustar_volumen_delta(0.05) {
                            accion_lbl = Some(format!("🔊 Volumen {pct} %"));
                        }
                    } else if cur.down && (!prev.down || ahora.duration_since(last_vol).as_millis() >= 165) {
                        last_vol = ahora;
                        if let Some((pct, _)) = ajustar_volumen_delta(-0.05) {
                            accion_lbl = Some(format!("🔉 Volumen {pct} %"));
                        }
                    }

                    if cur.left && (!prev.left || ahora.duration_since(last_seek).as_millis() >= 280) {
                        last_seek = ahora;
                        enviar_tecla_vk(0x25); // VK_LEFT
                        accion_lbl = Some("⏪ Retroceder".into());
                    } else if cur.right && (!prev.right || ahora.duration_since(last_seek).as_millis() >= 280) {
                        last_seek = ahora;
                        enviar_tecla_vk(0x27); // VK_RIGHT
                        accion_lbl = Some("⏩ Adelantar".into());
                    }
                }

                if raton_on {
                    let dx = (dz(cur.lx, 0.20) * 18.0).round() as i32;
                    let dy = (dz(cur.ly, 0.20) * 18.0).round() as i32;
                    let clic = if cur.clic_izq && !prev.clic_izq {
                        Some("izq".to_string())
                    } else if cur.clic_der && !prev.clic_der {
                        Some("der".to_string())
                    } else {
                        None
                    };
                    let rueda = if tick % 2 == 0 {
                        let sc = (-dz(cur.ry, 0.24) * 55.0).round() as i32;
                        if sc != 0 { Some(sc) } else { None }
                    } else {
                        None
                    };
                    if dx != 0 || dy != 0 || clic.is_some() || rueda.is_some() {
                        mando_raton(dx, dy, clic, rueda);
                    }
                }

                if let Some(lbl) = accion_lbl {
                    {
                        let est = app.state::<MandoMediaEstado>();
                        est.0.lock().unwrap().ultima_accion = lbl.clone();
                    }
                    if osd_on {
                        avisar(&app, &lbl, "Mando multimedia", 950);
                    }
                }
            }

            prev = cur;
            tick = tick.wrapping_add(1);
            // sin mando conectado no hace falta mirar 42 veces por segundo
            std::thread::sleep(std::time::Duration::from_millis(if prev.conectado { 24 } else { 400 }));
        }
    });
}

// ---------- Reglas automáticas inteligentes (batería, juegos, estudio, horario nocturno) ----------

static REGLAS_LOCK: Mutex<()> = Mutex::new(());

fn reglas_ruta() -> Option<PathBuf> { flor("reglas.json") }

fn reglas_cargar() -> serde_json::Value {
    let mut doc: serde_json::Value = reglas_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if !doc["bateria_ahorro"].is_boolean() { doc["bateria_ahorro"] = serde_json::json!(false); }
    if !doc["juegos_pausa"].is_boolean() { doc["juegos_pausa"] = serde_json::json!(false); }
    if !doc["juegos_lista"].is_string() {
        doc["juegos_lista"] = serde_json::json!("obs64, valorant, genshinimpact, starrail, zenlesszonezero, eldenring, cs2, pcsx2-qt, ryujinx, dolphin, rpcs3, osu!");
    }
    if !doc["estudio_ahorro"].is_boolean() { doc["estudio_ahorro"] = serde_json::json!(false); }
    if !doc["estudio_lista"].is_string() { doc["estudio_lista"] = serde_json::json!("code, cursor, obsidian, notion, winword, anki"); }
    if !doc["noche_auto"].is_boolean() { doc["noche_auto"] = serde_json::json!(false); }
    if !doc["noche_desde"].is_u64() { doc["noche_desde"] = serde_json::json!(22); }
    if !doc["noche_hasta"].is_u64() { doc["noche_hasta"] = serde_json::json!(6); }
    doc
}

#[tauri::command]
fn reglas_leer() -> serde_json::Value {
    let _g = REGLAS_LOCK.lock().unwrap();
    reglas_cargar()
}

#[tauri::command]
fn reglas_guardar(cfg: serde_json::Value) -> Result<serde_json::Value, String> {
    let _g = REGLAS_LOCK.lock().unwrap();
    let mut doc = reglas_cargar();
    for k in ["bateria_ahorro", "juegos_pausa", "estudio_ahorro", "noche_auto"] {
        if let Some(b) = cfg.get(k).and_then(|v| v.as_bool()) { doc[k] = serde_json::json!(b); }
    }
    for k in ["juegos_lista", "estudio_lista"] {
        if let Some(s) = cfg.get(k).and_then(|v| v.as_str()) { doc[k] = serde_json::json!(s.chars().take(400).collect::<String>()); }
    }
    for k in ["noche_desde", "noche_hasta"] {
        if let Some(n) = cfg.get(k).and_then(|v| v.as_u64()) { doc[k] = serde_json::json!(n.min(23)); }
    }
    if let (Some(r), Ok(s)) = (reglas_ruta(), serde_json::to_string_pretty(&doc)) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let tmp = r.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
    Ok(doc)
}

#[cfg(windows)]
fn proceso_primer_plano() -> String {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    unsafe {
        let hw = GetForegroundWindow();
        if hw.0.is_null() { return String::new(); }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hw, Some(&mut pid));
        if pid == 0 { return String::new(); }
        nombre_proceso_pid(pid).to_ascii_lowercase()
    }
}

#[cfg(windows)]
fn vigilar_reglas(app: AppHandle) {
    std::thread::spawn(move || {
        use std::os::windows::process::CommandExt;
        use windows::Win32::System::{Power::*, SystemInformation::GetLocalTime};
        let mut auto_pausa = false;
        let mut auto_ahorro = false;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(5));
            let r = {
                let _g = REGLAS_LOCK.lock().unwrap();
                reglas_cargar()
            };
            let bat_on = r["bateria_ahorro"].as_bool().unwrap_or(false);
            let jue_on = r["juegos_pausa"].as_bool().unwrap_or(false);
            let est_on = r["estudio_ahorro"].as_bool().unwrap_or(false);
            let noc_on = r["noche_auto"].as_bool().unwrap_or(false);
            if !bat_on && !jue_on && !est_on && !noc_on {
                if auto_pausa || auto_ahorro {
                    let c = app.state::<Control>();
                    if auto_pausa { c.pausa.store(false, Ordering::Relaxed); auto_pausa = false; }
                    if auto_ahorro { c.ahorro.store(false, Ordering::Relaxed); auto_ahorro = false; }
                    mandar_modo(&app);
                }
                continue;
            }
            // No interferir si hay un juego lanzado desde Biblioteca
            if !app.state::<JuegosActivos>().ids.lock().unwrap().is_empty() { continue; }

            let mut pedir_pausa = false;
            let mut pedir_ahorro = false;

            if jue_on {
                let lista: Vec<String> = r["juegos_lista"].as_str().unwrap_or("")
                    .split(',').map(|s| s.trim().trim_end_matches(".exe").to_ascii_lowercase()).filter(|s| !s.is_empty()).collect();
                if !lista.is_empty() {
                    let fg = proceso_primer_plano();
                    if lista.iter().any(|x| fg == *x) {
                        pedir_pausa = true;
                    } else {
                        let mut c = Command::new("tasklist");
                        c.args(["/FO", "CSV", "/NH"]).creation_flags(0x0800_0000);
                        if let Ok(o) = c.output() {
                            let low = String::from_utf8_lossy(&o.stdout).to_ascii_lowercase();
                            if lista.iter().any(|x| low.contains(&format!("\"{x}.exe\""))) {
                                pedir_pausa = true;
                            }
                        }
                    }
                }
            }
            if est_on && !pedir_pausa {
                let fg = proceso_primer_plano();
                if !fg.is_empty() {
                    let lista: Vec<String> = r["estudio_lista"].as_str().unwrap_or("")
                        .split(',').map(|s| s.trim().trim_end_matches(".exe").to_ascii_lowercase()).filter(|s| !s.is_empty()).collect();
                    if lista.iter().any(|x| fg == *x) { pedir_ahorro = true; }
                }
            }
            if bat_on && !pedir_pausa {
                let mut pwr = SYSTEM_POWER_STATUS::default();
                unsafe {
                    if GetSystemPowerStatus(&mut pwr).is_ok() && pwr.ACLineStatus == 0 {
                        pedir_ahorro = true;
                    }
                }
            }
            if noc_on && !pedir_pausa {
                let st = unsafe { GetLocalTime() };
                let h = st.wHour as u64;
                let d = r["noche_desde"].as_u64().unwrap_or(22);
                let ha = r["noche_hasta"].as_u64().unwrap_or(6);
                let en_noche = if d <= ha { h >= d && h < ha } else { h >= d || h < ha };
                if en_noche { pedir_ahorro = true; }
            }

            let mut cambio = false;
            let c = app.state::<Control>();
            if pedir_pausa && !auto_pausa {
                c.pausa.store(true, Ordering::Relaxed);
                auto_pausa = true;
                cambio = true;
            } else if !pedir_pausa && auto_pausa {
                c.pausa.store(false, Ordering::Relaxed);
                auto_pausa = false;
                cambio = true;
            }
            if pedir_ahorro && !auto_ahorro {
                c.ahorro.store(true, Ordering::Relaxed);
                auto_ahorro = true;
                cambio = true;
            } else if !pedir_ahorro && auto_ahorro {
                c.ahorro.store(false, Ordering::Relaxed);
                auto_ahorro = false;
                cambio = true;
            }
            if cambio { mandar_modo(&app); }
        }
    });
}

// ---------- Mantenimiento rápido: Inicio de Windows (HKCU\Run), Limpiador seguro y Diagnóstico de Red ----------

fn inicio_pausado_ruta() -> Option<PathBuf> { flor("inicio_pausado.json") }

fn inicio_pausado_leer() -> serde_json::Map<String, serde_json::Value> {
    inicio_pausado_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

fn inicio_pausado_guardar(m: &serde_json::Map<String, serde_json::Value>) {
    if let (Some(r), Ok(s)) = (inicio_pausado_ruta(), serde_json::to_string_pretty(&serde_json::Value::Object(m.clone()))) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let _ = std::fs::write(&r, s);
    }
}

#[tauri::command]
async fn inicio_windows_leer() -> Result<Vec<serde_json::Value>, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<Vec<serde_json::Value>, String> {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $p = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue; $res = @(); if ($p) { $p.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { $res += [pscustomobject]@{ nombre=$_.Name; comando=[string]$_.Value } } }; if ($res.Count -gt 0) { $res | ConvertTo-Json -Compress } else { '[]' }"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let mut lista: Vec<serde_json::Value> = Vec::new();
            let mut vistos = std::collections::HashSet::new();
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
                let arr = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else if v.is_object() { vec![v] } else { vec![] };
                for it in arr {
                    let nom = it["nombre"].as_str().unwrap_or("").to_string();
                    let cmd = it["comando"].as_str().unwrap_or("").to_string();
                    if nom.is_empty() { continue; }
                    vistos.insert(nom.to_ascii_lowercase());
                    let es_ptrp = nom.to_ascii_lowercase().contains("flordenoche") || cmd.to_ascii_lowercase().contains("flor_shell");
                    lista.push(serde_json::json!({ "nombre": nom, "comando": cmd, "activo": true, "es_ptrp": es_ptrp }));
                }
            }
            for (nom, val) in inicio_pausado_leer() {
                if vistos.contains(&nom.to_ascii_lowercase()) { continue; }
                let cmd = val.as_str().unwrap_or("").to_string();
                let es_ptrp = nom.to_ascii_lowercase().contains("flordenoche") || cmd.to_ascii_lowercase().contains("flor_shell");
                lista.push(serde_json::json!({ "nombre": nom, "comando": cmd, "activo": false, "es_ptrp": es_ptrp }));
            }
            lista.sort_by(|a, b| b["activo"].as_bool().cmp(&a["activo"].as_bool()).then_with(|| a["nombre"].as_str().cmp(&b["nombre"].as_str())));
            Ok(lista)
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(Vec::new())
}

#[tauri::command]
async fn inicio_windows_toggle(window: tauri::WebviewWindow, nombre: String, comando: String, activar: bool) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    if nombre.trim().is_empty() || nombre.contains(['\\', '"']) { return Err("nombre no válido".into()); }
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
            use std::os::windows::process::CommandExt;
            let clave = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
            let mut pausados = inicio_pausado_leer();
            if activar {
                let cmd_real = pausados.remove(&nombre).and_then(|v| v.as_str().map(String::from)).unwrap_or(comando);
                let mut c = Command::new("reg.exe");
                c.args(["add", clave, "/v", &nombre, "/t", "REG_SZ", "/d", &cmd_real, "/f"]).creation_flags(0x0800_0000);
                let st = c.status().map_err(|e| e.to_string())?;
                if !st.success() { return Err("no pude reactivar la entrada de inicio".into()); }
                inicio_pausado_guardar(&pausados);
            } else {
                pausados.insert(nombre.clone(), serde_json::json!(comando));
                inicio_pausado_guardar(&pausados);
                let mut c = Command::new("reg.exe");
                c.args(["delete", clave, "/v", &nombre, "/f"]).creation_flags(0x0800_0000);
                let _ = c.status();
            }
            Ok(())
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(())
}

fn sumar_dir_seguro(dir: &Path, prof: usize, archivos: &mut u64, bytes: &mut u64) {
    if prof > 3 { return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() { sumar_dir_seguro(&p, prof + 1, archivos, bytes); }
        else if let Ok(m) = e.metadata() { *archivos += 1; *bytes += m.len(); }
    }
}

fn limpiar_dir_seguro(dir: &Path, prof: usize, borrados: &mut u64, bytes: &mut u64) {
    if prof > 3 { return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            limpiar_dir_seguro(&p, prof + 1, borrados, bytes);
            let _ = std::fs::remove_dir(&p);
        } else {
            let tam = e.metadata().map(|m| m.len()).unwrap_or(0);
            if std::fs::remove_file(&p).is_ok() {
                *borrados += 1;
                *bytes += tam;
            }
        }
    }
}

#[tauri::command]
async fn limpieza_escanear() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (mut ta, mut tb) = (0u64, 0u64);
        sumar_dir_seguro(&std::env::temp_dir(), 0, &mut ta, &mut tb);
        let (mut ca, mut cb) = (0u64, 0u64);
        sumar_dir_seguro(&bib_thumbs_dir(), 0, &mut ca, &mut cb);
        let mb = |b: u64| ((b as f64 / 1_048_576.0) * 10.0).round() / 10.0;
        Ok(serde_json::json!({
            "temp_archivos": ta, "temp_mb": mb(tb),
            "thumbs_archivos": ca, "thumbs_mb": mb(cb),
            "total_mb": mb(tb + cb),
        }))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn limpieza_ejecutar(window: tauri::WebviewWindow, app: AppHandle, incluir_temp: bool, incluir_thumbs: bool) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let res = tauri::async_runtime::spawn_blocking(move || {
        let (mut borrados, mut bytes) = (0u64, 0u64);
        if incluir_temp { limpiar_dir_seguro(&std::env::temp_dir(), 0, &mut borrados, &mut bytes); }
        if incluir_thumbs { limpiar_dir_seguro(&bib_thumbs_dir(), 0, &mut borrados, &mut bytes); }
        let mb = ((bytes as f64 / 1_048_576.0) * 10.0).round() / 10.0;
        serde_json::json!({ "borrados": borrados, "liberado_mb": mb })
    }).await.map_err(|e| e.to_string())?;
    avisar(&app, "Limpieza completada", &format!("{} MB liberados ({} archivos)", res["liberado_mb"], res["borrados"]), 3500);
    Ok(res)
}

#[tauri::command]
async fn red_diagnostico() -> Result<serde_json::Value, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $ad = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and $_.HardwareInterface -eq $true } | Select-Object -First 1; $ip = if ($ad) { (Get-NetIPAddress -InterfaceIndex $ad.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1).IPAddress } else { '' }; $gw = if ($ad) { (Get-NetRoute -InterfaceIndex $ad.ifIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object -First 1).NextHop } else { '' }; $ping = { param($h) try { $p = New-Object System.Net.NetworkInformation.Ping; $r = $p.Send($h, 1200); if ($r.Status -eq 'Success') { [int]$r.RoundtripTime } else { -1 } } catch { -1 } }; [pscustomobject]@{ adaptador = if($ad){$ad.Name}else{'Sin conexión'}; enlace = if($ad){$ad.LinkSpeed}else{'--'}; ip = $ip; gateway = $gw; ping_cf = (& $ping '1.1.1.1'); ping_google = (& $ping '8.8.8.8') } | ConvertTo-Json -Compress"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            serde_json::from_str(&txt).map_err(|_| "no se pudo leer el estado de la red".into())
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(serde_json::json!({ "adaptador": "N/A", "enlace": "--", "ip": "", "gateway": "", "ping_cf": -1, "ping_google": -1 }))
}

// ---------- Paquete Open Source local (yt-dlp, rembg, EXIF, PDF, Audio, Descargas/Duplicados, winget, Lector Manga/PDF) (24-11-2026 — [Gemini — Gemini 4 Neon]) ----------

fn python_oss() -> PathBuf { buscar_python() }

fn script_caja_oss() -> PathBuf { buscar_script(r"herramientas\caja_oss.py") }

fn ejecutar_caja_oss(args: &[&str]) -> Result<serde_json::Value, String> {
    let sc = script_caja_oss();
    if !sc.is_file() { return Err("no encontré caja_oss.py".into()); }
    let mut c = Command::new(python_oss());
    c.arg(&sc).args(args).env("PYTHONIOENCODING", "utf-8");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let out = c.output().map_err(|e| format!("no pude ejecutar Python: {e}"))?;
    let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let v: serde_json::Value = serde_json::from_str(&txt).map_err(|_| {
        let err = String::from_utf8_lossy(&out.stderr);
        format!("error ejecutando herramienta: {}", err.lines().last().unwrap_or("respuesta vacía"))
    })?;
    if v["ok"].as_bool() == Some(false) {
        return Err(v["error"].as_str().unwrap_or("operación fallida").to_string());
    }
    Ok(v)
}

#[tauri::command]
fn modo_publico() -> bool {
    cfg!(feature = "publico")
}

#[tauri::command]
async fn oss_ytdlp(window: tauri::WebviewWindow, app: AppHandle, url: String, modo: String, calidad: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    #[cfg(feature = "publico")]
    {
        let _ = (app, url, modo, calidad);
        return Err("Descarga de vídeos no disponible en la edición pública".into());
    }
    #[cfg(not(feature = "publico"))]
    {
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "ytdlp", "--url", &url, "--modo", &modo, "--calidad", &calidad])
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "Descarga completa", &format!("{} ({} MB)", res["nombre"].as_str().unwrap_or(""), res["tam_mb"]), 4000);
    Ok(res)
    }
}

#[tauri::command]
async fn oss_rembg(app: AppHandle, ruta: String) -> Result<serde_json::Value, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "rembg", "--ruta", &ruta])
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "Fondo eliminado con IA", res["nombre"].as_str().unwrap_or("imagen PNG lista"), 3600);
    Ok(res)
}

#[tauri::command]
async fn oss_exif(app: AppHandle, ruta: String) -> Result<serde_json::Value, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "exif", "--ruta", &ruta])
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "Metadatos EXIF borrados", &format!("{} ({} campos eliminados)", res["nombre"].as_str().unwrap_or(""), res["campos_borrados"]), 3600);
    Ok(res)
}

#[tauri::command]
async fn oss_extraer_audio(app: AppHandle, ruta: String, formato: String) -> Result<serde_json::Value, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "extraer_audio", "--ruta", &ruta, "--formato", &formato])
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "Audio extraído", &format!("{} ({} MB)", res["nombre"].as_str().unwrap_or(""), res["tam_mb"]), 3500);
    Ok(res)
}

#[tauri::command]
async fn oss_pdf_elegir(tipo: String, multiple: bool) -> Result<Vec<String>, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<Vec<String>, String> {
            use std::os::windows::process::CommandExt;
            let filtro = if tipo == "img" {
                "Imágenes (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp"
            } else {
                "Documentos PDF (*.pdf)|*.pdf"
            };
            let mult = if multiple { "$true" } else { "$false" };
            let ps = format!(
                "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; \
                 $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = '{filtro}'; $d.Multiselect = {mult}; \
                 if ($d.ShowDialog() -eq 'OK') {{ @($d.FileNames) | ConvertTo-Json -Compress }} else {{ '[]' }}"
            );
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-STA", "-Command", &ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let v: serde_json::Value = serde_json::from_str(&txt).unwrap_or(serde_json::json!([]));
            let arr = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else if v.is_string() { vec![v] } else { vec![] };
            Ok(arr.into_iter().filter_map(|x| x.as_str().map(String::from)).collect())
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(Vec::new())
}

#[tauri::command]
async fn oss_pdf_accion(window: tauri::WebviewWindow, app: AppHandle, accion: String, rutas: Vec<String>, paginas: Option<String>) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let acc = match accion.as_str() {
        "unir" => "pdf_unir",
        "dividir" => "pdf_dividir",
        "comprimir" => "pdf_comprimir",
        "imgs" => "pdf_imgs",
        _ => return Err("acción PDF no soportada".into()),
    };
    let rutas_json = serde_json::to_string(&rutas).unwrap_or_else(|_| "[]".into());
    let pags = paginas.unwrap_or_default();
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", acc, "--rutas", &rutas_json, "--paginas", &pags])
    }).await.map_err(|e| e.to_string())??;
    avisar(&app, "PDF listo", res["nombre"].as_str().unwrap_or("archivo guardado"), 3600);
    Ok(res)
}

#[tauri::command]
async fn oss_carpeta_elegir() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<Option<String>, String> {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Elige una carpeta para analizar u organizar'; $d.UseDescriptionForTitle = $true; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            Ok((!s.is_empty()).then_some(s))
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn oss_descargas(window: tauri::WebviewWindow, app: AppHandle, carpeta: Option<String>, aplicar: bool) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let carp = carpeta.unwrap_or_default();
    let acc = if aplicar { "descargas_organizar" } else { "descargas_plan" };
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", acc, "--carpeta", &carp])
    }).await.map_err(|e| e.to_string())??;
    if aplicar {
        avisar(&app, "Carpeta organizada", &format!("{} archivos clasificados en subcarpetas", res["movidos"]), 3500);
    }
    Ok(res)
}

#[tauri::command]
async fn oss_duplicados(window: tauri::WebviewWindow, carpeta: Option<String>) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let carp = carpeta.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "duplicados", "--carpeta", &carp])
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn oss_papelera(window: tauri::WebviewWindow, app: AppHandle, ruta: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    let p = PathBuf::from(&ruta);
    if !p.is_file() { return Err("archivo no encontrado".into()); }
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
            use std::os::windows::process::CommandExt;
            // la ruta va por variable de entorno: dentro de comillas, PowerShell tambien cierra con ‘ ’ (nombres de archivo validos)
            let ps = "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:FLOR_RUTA, 'OnlyErrorDialogs', 'SendToRecycleBin')";
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).env("FLOR_RUTA", &ruta).creation_flags(0x0800_0000);
            let o = c.output().map_err(|e| e.to_string())?;
            if !o.status.success() { return Err("no pude mover el archivo a la Papelera".into()); }
            Ok(())
        }).await.map_err(|e| e.to_string())??;
    }
    let nom = p.file_name().and_then(|s| s.to_str()).unwrap_or("archivo");
    avisar(&app, "Movido a la Papelera", nom, 2600);
    Ok(())
}

// ---------- Actualizador de apps con winget ----------

#[tauri::command]
async fn winget_actualizaciones() -> Result<Vec<serde_json::Value>, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<Vec<serde_json::Value>, String> {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("winget");
            c.args(["upgrade", "--accept-source-agreements", "--disable-interactivity"]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| format!("winget no disponible: {e}"))?;
            let txt = String::from_utf8_lossy(&out.stdout);
            let mut lista: Vec<serde_json::Value> = Vec::new();
            let mut empezo = false;
            for linea in txt.lines() {
                let l = linea.trim();
                if l.starts_with("---") { empezo = true; continue; }
                if !empezo || l.is_empty() || l.starts_with("La siguiente") || l.contains("actualizaciones disponibles") || l.contains("upgrades available") {
                    continue;
                }
                // Separar columnas por 2+ espacios (formato tabular de winget)
                let cols: Vec<&str> = l.split("  ").map(str::trim).filter(|s| !s.is_empty()).collect();
                if cols.len() >= 4 {
                    let nombre = cols[0];
                    let id = cols[1];
                    let actual = cols[2];
                    let nueva = cols[3];
                    if id.contains('.') && !id.contains(' ') {
                        lista.push(serde_json::json!({
                            "nombre": nombre, "id": id, "actual": actual, "nueva": nueva
                        }));
                    }
                }
            }
            Ok(lista)
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(Vec::new())
}

#[tauri::command]
async fn winget_actualizar(window: tauri::WebviewWindow, app: AppHandle, id: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    if id.is_empty() || id.contains([' ', '"', '&', '|', ';']) { return Err("ID de paquete no válido".into()); }
    #[cfg(windows)]
    {
        let id2 = id.clone();
        let ok = tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("winget");
            c.args(["upgrade", "--id", &id2, "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"])
             .creation_flags(0x0800_0000);
            let st = c.status().map_err(|e| e.to_string())?;
            Ok(st.success())
        }).await.map_err(|e| e.to_string())??;
        if ok {
            avisar(&app, "Aplicación actualizada", &id, 3500);
            return Ok(serde_json::json!({ "ok": true, "id": id }));
        }
        return Err(format!("winget no pudo actualizar {id} en silencio (puede estar abierta o requerir administrador)"));
    }
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}

// ---------- Lector de Manga (.cbz / .zip / carpetas) y PDF (3.ª pestaña de Biblioteca) ----------

static LECTURA_LOCK: Mutex<()> = Mutex::new(());

fn lectura_ruta() -> Option<PathBuf> { flor("lectura.json") }

fn lectura_cargar() -> Vec<serde_json::Value> {
    lectura_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

fn lectura_guardar_disco(lista: &[serde_json::Value]) {
    if let (Some(r), Ok(s)) = (lectura_ruta(), serde_json::to_string_pretty(&serde_json::Value::Array(lista.to_vec()))) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let tmp = r.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
}

fn ruta_en_lectura(ruta: &str) -> bool {
    let _g = LECTURA_LOCK.lock().unwrap();
    lectura_cargar().iter().any(|x| x["ruta"].as_str().is_some_and(|s| s.eq_ignore_ascii_case(ruta)))
}

#[tauri::command]
fn lectura_leer() -> Vec<serde_json::Value> {
    let _g = LECTURA_LOCK.lock().unwrap();
    let mut l = lectura_cargar();
    for it in l.iter_mut() {
        if let Some(r) = it["ruta"].as_str() {
            it["hex"] = serde_json::json!(hex_encode_str(r));
        }
    }
    l
}

fn lectura_registrar(ruta: &str) -> Result<serde_json::Value, String> {
    let info = lectura_rust::info(Path::new(ruta))?;
    let total = info["total"].as_u64().unwrap_or(0);
    if total == 0 { return Err("no encontré páginas o imágenes en esa ruta".into()); }
    let titulo = info["titulo"].as_str().unwrap_or("Lectura").to_string();
    let tipo = info["tipo"].as_str().unwrap_or("cbz").to_string();
    let _g = LECTURA_LOCK.lock().unwrap();
    let mut l = lectura_cargar();
    if let Some(ex) = l.iter().find(|x| x["ruta"].as_str().is_some_and(|s| s.eq_ignore_ascii_case(ruta))) {
        let mut c = ex.clone();
        c["hex"] = serde_json::json!(hex_encode_str(ruta));
        return Ok(c);
    }
    let item = serde_json::json!({
        "id": format!("l_{}_{:x}", ahora_ms(), hash_fnv1a(ruta) & 0xffff),
        "titulo": titulo,
        "ruta": ruta,
        "hex": hex_encode_str(ruta),
        "tipo": tipo,
        "total": total,
        "pag": 0,
        "modo": if tipo == "pdf" { "vertical" } else { "manga" },
        "ultimo_t": ahora_ms(),
    });
    l.insert(0, item.clone());
    lectura_guardar_disco(&l);
    Ok(item)
}

#[tauri::command]
async fn lectura_anadir_archivo() -> Result<Option<serde_json::Value>, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<Option<serde_json::Value>, String> {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Añadir Manga (.cbz / .zip) o PDF a Wallposelenia'; $d.Filter = 'Manga y PDF (*.cbz;*.zip;*.pdf)|*.cbz;*.zip;*.pdf'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let sel = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if sel.is_empty() { return Ok(None); }
            Ok(Some(lectura_registrar(&sel)?))
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn lectura_anadir_carpeta() -> Result<Option<serde_json::Value>, String> {
    let Some(carp) = oss_carpeta_elegir().await? else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || Ok(Some(lectura_registrar(&carp)?)))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn lectura_progreso(id: String, pag: u64, modo: Option<String>) {
    let _g = LECTURA_LOCK.lock().unwrap();
    let mut l = lectura_cargar();
    if let Some(it) = l.iter_mut().find(|x| x["id"].as_str() == Some(id.as_str())) {
        it["pag"] = serde_json::json!(pag);
        if let Some(m) = modo { it["modo"] = serde_json::json!(m); }
        it["ultimo_t"] = serde_json::json!(ahora_ms());
        lectura_guardar_disco(&l);
    }
}

#[tauri::command]
fn lectura_quitar(id: String) -> Vec<serde_json::Value> {
    let _g = LECTURA_LOCK.lock().unwrap();
    let mut l = lectura_cargar();
    l.retain(|x| x["id"].as_str() != Some(id.as_str()));
    lectura_guardar_disco(&l);
    l
}

// ---------- Música Local (4.ª pestaña Biblioteca) + Privacidad/QR/Renombrador + Puente Android & Ecosistema Open Source (24-11-2026 — [Gemini — Gemini 4 Neon]) ----------

static MUSICA_LOCK: Mutex<()> = Mutex::new(());

fn musica_ruta() -> Option<PathBuf> { flor("musica.json") }

fn musica_cargar() -> serde_json::Value {
    let mut doc: serde_json::Value = musica_ruta()
        .and_then(|r| std::fs::read_to_string(r).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    if !doc["carpetas"].is_array() {
        let mut defs = Vec::new();
        if let Ok(home) = std::env::var("USERPROFILE") {
            let m = PathBuf::from(&home).join("Music");
            if m.is_dir() { defs.push(serde_json::json!(m.to_string_lossy().to_string())); }
        }
        doc["carpetas"] = serde_json::json!(defs);
    }
    doc
}

fn musica_guardar(doc: &serde_json::Value) {
    if let (Some(r), Ok(s)) = (musica_ruta(), serde_json::to_string_pretty(doc)) {
        if let Some(p) = r.parent() { let _ = std::fs::create_dir_all(p); }
        let tmp = r.with_extension("tmp");
        if std::fs::write(&tmp, s).is_ok() { let _ = std::fs::rename(&tmp, &r); }
    }
}

fn ruta_en_musica(p: &Path) -> bool {
    let _g = MUSICA_LOCK.lock().unwrap();
    let doc = musica_cargar();
    let Ok(canon) = p.canonicalize() else { return false };
    doc["carpetas"].as_array().into_iter().flatten().filter_map(|v| v.as_str()).any(|c| {
        Path::new(c).canonicalize().is_ok_and(|rc| canon.starts_with(rc))
    })
}

fn es_audio(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
        matches!(e.to_ascii_lowercase().as_str(), "mp3" | "flac" | "wav" | "ogg" | "m4a" | "opus" | "aac")
    })
}

fn recolectar_audios(dir: &Path, prof: usize, salida: &mut Vec<PathBuf>) {
    if prof > 6 || salida.len() > 600 { return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if salida.len() > 600 { break; }
        let p = e.path();
        let nom = e.file_name().to_string_lossy().to_string();
        if es_carpeta_ignorable(&nom) { continue; }
        if p.is_dir() { recolectar_audios(&p, prof + 1, salida); }
        else if es_audio(&p) { salida.push(p); }
    }
}

fn musica_leer_sync() -> serde_json::Value {
    use std::collections::HashSet;
    let carpetas: Vec<String> = {
        let _g = MUSICA_LOCK.lock().unwrap();
        musica_cargar()["carpetas"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect()
    };
    let mut pistas: Vec<serde_json::Value> = Vec::new();
    let mut vistos: HashSet<String> = HashSet::new();
    for c in &carpetas {
        let base = Path::new(c);
        if !base.is_dir() { continue; }
        let mut arr = Vec::new();
        recolectar_audios(base, 0, &mut arr);
        for p in arr {
            let ruta = p.to_string_lossy().to_string();
            if !vistos.insert(ruta.to_ascii_lowercase()) { continue; }
            let nom = p.file_stem().and_then(|s| s.to_str()).unwrap_or("Pista").to_string();
            let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_uppercase();
            let album = p.parent().and_then(|d| d.file_name()).and_then(|s| s.to_str()).unwrap_or("Música").to_string();
            let tam_mb = ((p.metadata().map(|m| m.len()).unwrap_or(0) as f64 / 1_048_576.0) * 10.0).round() / 10.0;
            pistas.push(serde_json::json!({
                "ruta": ruta, "hex": hex_encode_str(&ruta), "nombre": nom, "album": album, "ext": ext, "tam_mb": tam_mb
            }));
        }
    }
    pistas.sort_by(|a, b| a["album"].as_str().cmp(&b["album"].as_str()).then_with(|| a["nombre"].as_str().cmp(&b["nombre"].as_str())));
    serde_json::json!({ "carpetas": carpetas, "pistas": pistas })
}

#[tauri::command]
async fn musica_leer() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(musica_leer_sync)
        .await
        .unwrap_or_else(|_| serde_json::json!({ "carpetas": [], "pistas": [] }))
}

#[tauri::command]
async fn musica_anadir_carpeta() -> Result<Option<String>, String> {
    let Some(sel) = oss_carpeta_elegir().await? else { return Ok(None) };
    let _g = MUSICA_LOCK.lock().unwrap();
    let mut doc = musica_cargar();
    let arr = doc["carpetas"].as_array_mut().unwrap();
    if !arr.iter().any(|x| x.as_str().is_some_and(|s| s.eq_ignore_ascii_case(&sel))) {
        arr.push(serde_json::json!(sel));
        musica_guardar(&doc);
    }
    Ok(Some(sel))
}

#[tauri::command]
async fn musica_quitar_carpeta(ruta: String) -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(move || {
        {
            let _g = MUSICA_LOCK.lock().unwrap();
            let mut doc = musica_cargar();
            if let Some(arr) = doc["carpetas"].as_array_mut() {
                arr.retain(|x| !x.as_str().is_some_and(|s| s.eq_ignore_ascii_case(&ruta)));
            }
            musica_guardar(&doc);
        }
        musica_leer_sync()
    })
    .await
    .unwrap_or_else(|_| serde_json::json!({ "carpetas": [], "pistas": [] }))
}

// ---------- Privacidad (Hash SHA256/MD5), Renombrador masivo y Generador QR ----------

#[tauri::command]
async fn oss_elegir_cualquier_archivo() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        return tauri::async_runtime::spawn_blocking(move || -> Result<Option<String>, String> {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Elige un archivo'; $d.Filter = 'Todos los archivos (*.*)|*.*'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            Ok((!s.is_empty()).then_some(s))
        }).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn oss_hash_archivo(ruta: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "hash_archivo", "--ruta", &ruta])
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn oss_renombrar(window: tauri::WebviewWindow, 
    app: AppHandle, carpeta: String, buscar: String, reemplazar: String,
    quitar_corchetes: bool, numerar: bool, prefijo: String, aplicar: bool
) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let acc = if aplicar { "renombrar_aplicar" } else { "renombrar_plan" };
    let qc = if quitar_corchetes { "1" } else { "0" };
    let nm = if numerar { "1" } else { "0" };
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&[
            "--accion", acc, "--carpeta", &carpeta, "--buscar", &buscar, "--reemplazar", &reemplazar,
            "--quitar_corchetes", qc, "--numerar", nm, "--prefijo", &prefijo
        ])
    }).await.map_err(|e| e.to_string())??;
    if aplicar {
        avisar(&app, "Renombrado completado", &format!("{} archivos actualizados", res["aplicados"]), 3200);
    }
    Ok(res)
}

#[tauri::command]
async fn oss_qr(app: AppHandle, texto: String, color: Option<String>, guardar: Option<bool>) -> Result<serde_json::Value, String> {
    let col = color.unwrap_or_else(|| "#111111".into());
    let out_s = if guardar == Some(true) {
        let base = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
        base.join("Pictures").join(CARPETA_USUARIO).join(format!("qr_{}.png", ahora_ms())).to_string_lossy().to_string()
    } else {
        String::new()
    };
    let res = tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "qr_generar", "--texto", &texto, "--color", &col, "--out", &out_s])
    }).await.map_err(|e| e.to_string())??;
    if guardar == Some(true) {
        avisar(&app, "Código QR guardado", "Guardado en Imágenes\\Wallposelenia", 3000);
    }
    Ok(res)
}

// ---------- Puente Android (ADB / scrcpy) + Ecosistema Open Source 1 clic (mpv, scrcpy, LocalSend, Pandoc) ----------

fn buscar_binario_oss(exe: &str) -> Option<PathBuf> {
    if let Ok(path_v) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_v) {
            let p = dir.join(exe);
            if p.is_file() { return Some(p); }
        }
    }
    let loc = std::env::var("LOCALAPPDATA").unwrap_or_default();
    let cands = [
        PathBuf::from(&loc).join("Microsoft").join("WinGet").join("Links").join(exe),
        PathBuf::from(&loc).join("Android").join("Sdk").join("platform-tools").join(exe),
        PathBuf::from(r"C:\platform-tools").join(exe),
        PathBuf::from(r"C:\Program Files\LocalSend").join(exe),
        PathBuf::from(r"C:\Program Files\Pandoc").join(exe),
    ];
    for c in cands { if c.is_file() { return Some(c); } }
    let pkgs = PathBuf::from(&loc).join("Microsoft").join("WinGet").join("Packages");
    if let Ok(rd) = std::fs::read_dir(&pkgs) {
        for e in rd.flatten() {
            let p1 = e.path().join(exe);
            if p1.is_file() { return Some(p1); }
            if let Ok(rd2) = std::fs::read_dir(e.path()) {
                for e2 in rd2.flatten() {
                    let p2 = e2.path().join(exe);
                    if p2.is_file() { return Some(p2); }
                }
            }
        }
    }
    None
}

#[tauri::command]
async fn oss_apps_estado() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mpv = buscar_binario_oss("mpv.exe").is_some();
        let scrcpy = buscar_binario_oss("scrcpy.exe").is_some();
        let localsend = buscar_binario_oss("localsend_app.exe").is_some()
            || Path::new(r"C:\Program Files\LocalSend\localsend_app.exe").is_file();
        let pandoc = buscar_binario_oss("pandoc.exe").is_some();
        let adb_bin = buscar_binario_oss("adb.exe");
        let mut android = serde_json::json!({ "adb": adb_bin.is_some(), "conectado": false });
        #[cfg(windows)]
        if let Some(adb) = adb_bin {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new(&adb);
            c.args(["devices", "-l"]).creation_flags(0x0800_0000);
            if let Ok(o) = c.output() {
                let txt = String::from_utf8_lossy(&o.stdout);
                if let Some(linea) = txt.lines().skip(1).find(|l| l.contains("device") && !l.contains("unauthorized") && !l.contains("offline")) {
                    let modelo = linea.split_whitespace()
                        .find_map(|t| t.strip_prefix("model:"))
                        .unwrap_or("Android")
                        .replace('_', " ");
                    let mut bat: Option<u32> = None;
                    let mut cb = Command::new(&adb);
                    cb.args(["shell", "dumpsys", "battery"]).creation_flags(0x0800_0000);
                    if let Ok(ob) = cb.output() {
                        for bl in String::from_utf8_lossy(&ob.stdout).lines() {
                            if let Some(v) = bl.trim().strip_prefix("level:") {
                                bat = v.trim().parse().ok();
                            }
                        }
                    }
                    android = serde_json::json!({ "adb": true, "conectado": true, "modelo": modelo, "bateria": bat });
                }
            }
        }
        Ok(serde_json::json!({
            "apps": { "mpv": mpv, "scrcpy": scrcpy, "localsend": localsend, "pandoc": pandoc },
            "android": android
        }))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn oss_instalar_winget(window: tauri::WebviewWindow, app: AppHandle, pkg: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let permitidos = [
        "shinchiro.mpv", "Genymobile.scrcpy", "LocalSend.LocalSend", "JohnMacFarlane.Pandoc",
        "Gyan.FFmpeg", "yt-dlp.yt-dlp", "Python.Python.3.12",
    ];
    if !permitidos.contains(&pkg.as_str()) { return Err("paquete no permitido".into()); }
    avisar(&app, "Instalando con winget…", &format!("Descargando {pkg} en segundo plano"), 3500);
    #[cfg(windows)]
    {
        let pkg2 = pkg.clone();
        let ok = tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("winget");
            c.args(["install", "--id", &pkg2, "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"])
             .creation_flags(0x0800_0000);
            let st = c.status().map_err(|e| e.to_string())?;
            Ok(st.success())
        }).await.map_err(|e| e.to_string())??;
        if ok {
            avisar(&app, "Instalación completa", &format!("{pkg} ya está listo en Wallposelenia"), 3800);
            return Ok(serde_json::json!({ "ok": true, "pkg": pkg }));
        }
        return Err(format!("winget no terminó de instalar {pkg} (puede requerir confirmación o ya estar instalado)"));
    }
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}

/// Version instalada y repositorio de donde salio (version.json lo escribe instalar.ps1). Sin el no hay aviso de version nueva.
fn origen_instalado() -> Option<(String, String, bool)> {
    let v = json_lee("version.json")?;
    let repo = v.get("repo")?.as_str()?.to_string();
    // va a gh como argumento: solo dueño/nombre, sin partes vacias ni que empiecen por `-` (gh lo tomaria como opcion)
    let partes: Vec<&str> = repo.split('/').collect();
    let valido = partes.len() == 2 && partes.iter().all(|p| !p.is_empty() && !p.starts_with(['-', '.']) && p.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)));
    valido.then(|| (v.get("version").and_then(|x| x.as_str()).unwrap_or("").to_string(), repo, v.get("sin_inicio").and_then(|x| x.as_bool()).unwrap_or(false)))
}

/// "v0.10.0" es mas nueva que "v0.9.1": se comparan los numeros, no el texto.
fn version_mas_nueva(a: &str, b: &str) -> bool {
    let n = |s: &str| s.trim().trim_start_matches('v').split('.').map(|x| x.split('-').next().unwrap_or("").parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    n(a) > n(b)
}

/// Busca una versión nueva:
/// 1) Si `version.json` trae `"feed": "https://.../latest.json"`, consulta ese JSON público por HTTPS (sin gh.exe).
/// 2) Si trae `"repo": "dueno/nombre"` y no es `"privado": true`, consulta GitHub Releases API pública por HTTPS (sin gh.exe).
/// 3) Si es repo privado, cae al flujo con `gh.exe`.
#[tauri::command]
async fn actualizacion_buscar() -> Option<serde_json::Value> {
    let v = json_lee("version.json")?;
    let actual = v.get("version").and_then(|x| x.as_str()).unwrap_or(env!("CARGO_PKG_VERSION")).to_string();
    let feed = v.get("feed").and_then(|x| x.as_str()).filter(|u| u.starts_with("https://")).map(String::from);
    let privado = v.get("privado").and_then(|x| x.as_bool()).unwrap_or(false);

    if let Some(feed_url) = feed {
        return tauri::async_runtime::spawn_blocking(move || -> Option<serde_json::Value> {
            let ps = "$ProgressPreference='SilentlyContinue'; try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Uri $env:FLOR_FEED).Content } catch {}";
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).env("FLOR_FEED", &feed_url);
            #[cfg(windows)]
            std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
            let o = c.output().ok().filter(|o| o.status.success())?;
            let j: serde_json::Value = serde_json::from_slice(&o.stdout).ok()?;
            let nueva = j.get("version").and_then(|x| x.as_str())?.trim().to_string();
            let url = j.get("url").and_then(|x| x.as_str()).filter(|u| u.starts_with("https://")).map(String::from)?;
            let sha256 = j.get("sha256").and_then(|x| x.as_str()).unwrap_or("").trim().to_string();
            version_mas_nueva(&nueva, &actual).then(|| serde_json::json!({
                "actual": actual, "nueva": nueva, "url": url, "sha256": sha256, "modo": "https"
            }))
        }).await.ok().flatten();
    }

    let (actual_r, repo, _) = origen_instalado()?;
    if !privado {
        // GitHub Releases API pública por HTTPS (sin gh.exe)
        let api_url = format!("https://api.github.com/repos/{repo}/releases?per_page=1");
        if let Some(res) = tauri::async_runtime::spawn_blocking(move || -> Option<serde_json::Value> {
            let ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 8 -Headers @{'User-Agent'='WallposeleniaStudio'} -Uri $env:FLOR_FEED).Content } catch {}";
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-NonInteractive", "-Command", ps]).env("FLOR_FEED", &api_url);
            #[cfg(windows)]
            std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
            let o = c.output().ok().filter(|o| o.status.success())?;
            // lista, no /latest: /latest ignora las pre-release (la v1 Beta lo es)
            let lista: serde_json::Value = serde_json::from_slice(&o.stdout).ok()?;
            let j = lista.get(0)?;
            let nueva = j.get("tag_name").and_then(|x| x.as_str())?.trim().to_string();
            let exe = j.get("assets").and_then(|a| a.as_array()).and_then(|arr| {
                arr.iter().find(|it| it["name"].as_str().is_some_and(|n| n.ends_with(".exe") && n.to_lowercase().contains("setup")))
            });
            let exe_url = exe.and_then(|it| it["browser_download_url"].as_str()).filter(|u| u.starts_with("https://")).map(String::from);
            let sha256 = exe.and_then(|it| it["digest"].as_str()).and_then(|d| d.strip_prefix("sha256:")).unwrap_or("");
            version_mas_nueva(&nueva, &actual_r).then(|| serde_json::json!({
                "actual": actual_r, "nueva": nueva, "url": exe_url, "sha256": sha256, "modo": if exe_url.is_some() { "https" } else { "gh" }
            }))
        }).await.ok().flatten() {
            return Some(res);
        }
    }

    let gh = buscar_binario_oss("gh.exe")?;
    let (actual_g, repo_g, _) = origen_instalado()?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut c = Command::new(gh);
        c.args(["release", "view", "--repo", &repo_g, "--json", "tagName", "-q", ".tagName"]);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        let o = c.output().ok().filter(|o| o.status.success())?;
        let ultima = String::from_utf8_lossy(&o.stdout).trim().to_string();
        version_mas_nueva(&ultima, &actual_g).then(|| serde_json::json!({ "actual": actual_g, "nueva": ultima, "modo": "gh" }))
    }).await.ok().flatten()
}

/// Instala una actualización:
/// - Modo público HTTPS (`url` empieza por `https://` y acaba en `.exe`): descarga el instalador NSIS,
///   verifica SHA-256 (si se proporcionó) y lo lanza directo sin consola ni gh.exe.
/// - Modo privado: baja la etiqueta con `gh` y corre `instalar.ps1`.
#[tauri::command]
fn actualizacion_instalar(window: tauri::WebviewWindow, tag: String, url: Option<String>, sha256: Option<String>) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    if tag.is_empty() || tag.starts_with('-') || !tag.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return Err("versión no válida".into());
    }
    if let Some(u) = url.filter(|u| u.starts_with("https://") && u.to_ascii_lowercase().ends_with(".exe")) {
        let dir = flor("_actualizar").ok_or("sin %LOCALAPPDATA%")?;
        let _ = std::fs::create_dir_all(&dir);
        let dst = dir.join(format!("WallposeleniaSetup-{tag}.exe"));
        let sha_exp = sha256.unwrap_or_default().trim().to_ascii_uppercase();
        if !sha_exp.is_empty() && (sha_exp.len() != 64 || !sha_exp.chars().all(|c| c.is_ascii_hexdigit())) {
            return Err("SHA-256 inválido".into());
        }
        let ps = "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; \
                  Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri $env:FLOR_URL -OutFile $env:FLOR_DST; \
                  if ($env:FLOR_SHA) { $h=(Get-FileHash -Algorithm SHA256 -LiteralPath $env:FLOR_DST).Hash.ToUpper(); \
                    if ($h -ne $env:FLOR_SHA) { Remove-Item -LiteralPath $env:FLOR_DST -Force; throw 'SHA-256 no coincide' } }; \
                  Start-Process -FilePath $env:FLOR_DST";
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps])
            .env("FLOR_URL", &u).env("FLOR_DST", &dst).env("FLOR_SHA", &sha_exp);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
        return c.spawn().map(|_| ()).map_err(|e| format!("no pude descargar la actualización: {e}"));
    }
    let (_, repo, sin_inicio) = origen_instalado().ok_or("esta copia no tiene origen de actualización configurado")?;
    let dir = flor("_actualizar").ok_or("sin %LOCALAPPDATA%")?;
    let ps = "$ErrorActionPreference = 'Stop'; $d = $env:PTRP_DIR; \
              if ((Test-Path $d) -and -not (Test-Path (Join-Path $d '.git'))) { Remove-Item -LiteralPath $d -Recurse -Force }; \
              if (Test-Path $d) { git -C $d fetch --depth 1 origin tag $env:PTRP_TAG; if (-not $LASTEXITCODE) { git -C $d checkout -f $env:PTRP_TAG } } \
              else { gh repo clone $env:PTRP_REPO $d -- --depth 1 --branch $env:PTRP_TAG }; \
              if ($LASTEXITCODE) { throw 'No pude bajar la version nueva (hace falta git y gh con acceso al repositorio).' }; \
              if ($env:PTRP_SIN_INICIO -eq '1') { & (Join-Path $d 'instalar.ps1') -Repo $env:PTRP_REPO -SinInicio } else { & (Join-Path $d 'instalar.ps1') -Repo $env:PTRP_REPO }";
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-NoExit", "-Command", ps])
        .env("PTRP_DIR", &dir).env("PTRP_REPO", &repo).env("PTRP_TAG", &tag).env("PTRP_SIN_INICIO", if sin_inicio { "1" } else { "0" });
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0000_0010); // CREATE_NEW_CONSOLE
    c.spawn().map(|_| ()).map_err(|e| format!("no pude abrir PowerShell: {e}"))
}

#[cfg(test)]
mod pruebas_version {
    use super::version_mas_nueva as v;
    #[test]
    fn compara_numeros() {
        assert!(v("v1.0.0", "v1-beta") && v("v2-beta", "v1-beta") && !v("v1-beta", "v1-beta"));
        assert!(v("v1.0.1-beta", "v1-beta") && v("v1.0.2", "v1.0.1-beta"));
        assert!(v("v0.3.0", "v0.2.0") && v("v0.10.0", "v0.9.1") && v("v1.0", "v0.99.0") && v("0.2.1", "v0.2.0"));
        assert!(!v("v0.2.0", "v0.2.0") && !v("v0.1.9", "v0.2.0") && !v("", "v0.2.0"));
    }
}

#[tauri::command]
async fn salud_dependencias() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
        let ffmpeg_ok = buscar_binario_oss("ffmpeg.exe").is_some();
        #[cfg(not(feature = "publico"))]
        let py = buscar_python();
        #[cfg(not(feature = "publico"))]
        let py_ok = py.is_file() || {
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let mut c = Command::new(&py);
                c.arg("--version").creation_flags(0x0800_0000);
                c.output().map(|o| o.status.success()).unwrap_or(false)
            }
            #[cfg(not(windows))]
            { false }
        };
        #[cfg(not(feature = "publico"))]
        let ytdlp_ok = {
            let mut ok = buscar_binario_oss("yt-dlp.exe").is_some();
            if !ok && py_ok {
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    let mut c = Command::new(&py);
                    c.args(["-c", "import yt_dlp"]).creation_flags(0x0800_0000);
                    ok = c.output().map(|o| o.status.success()).unwrap_or(false);
                }
            }
            ok
        };
        let scrcpy_ok = buscar_binario_oss("scrcpy.exe").is_some();
        #[allow(unused_mut)]
        let mut items = vec![
            serde_json::json!({ "id": "ffmpeg", "nombre": "FFmpeg", "uso": "Clips, portadas y fondos desde vídeo", "ok": ffmpeg_ok, "pkg": "Gyan.FFmpeg" }),
            #[cfg(not(feature = "publico"))]
            serde_json::json!({ "id": "python", "nombre": "Python", "uso": "Descargas de YouTube (yt-dlp)",      "ok": py_ok,     "pkg": "Python.Python.3.12" }),
            serde_json::json!({ "id": "scrcpy", "nombre": "scrcpy", "uso": "Espejo de pantalla Android",          "ok": scrcpy_ok, "pkg": "Genymobile.scrcpy" }),
        ];
        #[cfg(not(feature = "publico"))]
        items.insert(1, serde_json::json!({ "id": "ytdlp", "nombre": "yt-dlp", "uso": "Descargador YouTube, listas y MP3", "ok": ytdlp_ok, "pkg": "yt-dlp.yt-dlp" }));
        Ok(serde_json::json!({ "items": items }))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn biblioteca_cargar_subtitulo() -> Result<Option<serde_json::Value>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || -> Result<Option<serde_json::Value>, String> {
            use std::os::windows::process::CommandExt;
            let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = 'Elegir subtítulo (.srt / .vtt)'; $d.Filter = 'Subtítulos (*.srt;*.vtt)|*.srt;*.vtt|Todos (*.*)|*.*'; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }"#;
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-STA", "-Command", ps]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            let sel = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if sel.is_empty() || !Path::new(&sel).is_file() { return Ok(None); }
            let bytes = std::fs::read(&sel).map_err(|e| e.to_string())?;
            let vtt = srt_a_vtt(&bytes);
            let nombre = Path::new(&sel).file_name().and_then(|s| s.to_str()).unwrap_or("subtítulo").to_string();
            Ok(Some(serde_json::json!({ "nombre": nombre, "vtt": vtt })))
        }).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
async fn android_accion(window: tauri::WebviewWindow, app: AppHandle, accion: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    #[cfg(windows)]
    {
        match accion.as_str() {
            "scrcpy" => {
                let sc = buscar_binario_oss("scrcpy.exe").ok_or("Instala scrcpy primero (botón 1 clic aquí mismo)")?;
                let mut c = Command::new(sc);
                c.args(["--window-title", "Wallposelenia · Espejo Android"]);
                std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000);
                c.spawn().map_err(|e| format!("no pude lanzar scrcpy: {e}"))?;
                avisar(&app, "Espejo Android abierto", "Controla tu celular con ratón y teclado", 3000);
                Ok(serde_json::json!({ "ok": true }))
            }
            "localsend" => {
                let ls = buscar_binario_oss("localsend_app.exe")
                    .or_else(|| { let p = PathBuf::from(r"C:\Program Files\LocalSend\localsend_app.exe"); p.is_file().then_some(p) })
                    .ok_or("Instala LocalSend primero (botón 1 clic aquí mismo)")?;
                Command::new(ls).spawn().map_err(|e| e.to_string())?;
                Ok(serde_json::json!({ "ok": true }))
            }
            "enviar_archivo" => {
                let adb = buscar_binario_oss("adb.exe").ok_or("No encuentro adb.exe (instala scrcpy para tener ADB listo)")?;
                let Some(ruta) = oss_elegir_cualquier_archivo().await? else { return Ok(serde_json::json!({ "ok": false, "cancelado": true })) };
                let r2 = ruta.clone();
                let res = tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
                    use std::os::windows::process::CommandExt;
                    let mut c = Command::new(adb);
                    c.args(["push", &r2, "/sdcard/Download/"]).creation_flags(0x0800_0000);
                    let o = c.output().map_err(|e| e.to_string())?;
                    if !o.status.success() { return Err("ADB falló: comprueba que el teléfono esté conectado con depuración USB".into()); }
                    Ok(())
                }).await.map_err(|e| e.to_string())?;
                res?;
                let nom = Path::new(&ruta).file_name().and_then(|s| s.to_str()).unwrap_or("archivo");
                avisar(&app, "Enviado al teléfono", &format!("{nom} → /sdcard/Download/"), 3500);
                Ok(serde_json::json!({ "ok": true, "nombre": nom }))
            }
            _ => Err("acción desconocida".into()),
        }
    }
    #[cfg(not(windows))]
    Err("solo en Windows".into())
}

// ---------- Descubrimiento rápido: Auto-detección, Buscador Global, Auto-portadas (AniList/Steam), Drag&Drop y ytsearch ----------

fn carpeta_contiene_ext(dir: &Path, pred: fn(&Path) -> bool, prof: usize) -> bool {
    let Ok(rd) = std::fs::read_dir(dir) else { return false };
    let mut dirs = Vec::new();
    for e in rd.flatten().take(180) {
        let p = e.path();
        if p.is_file() && pred(&p) { return true; }
        if p.is_dir() && prof > 0 { dirs.push(p); }
    }
    for d in dirs.into_iter().take(24) {
        if carpeta_contiene_ext(&d, pred, prof - 1) { return true; }
    }
    false
}

fn registrar_carpeta_bib(dir: &Path) -> bool {
    let s = dir.to_string_lossy().to_string();
    let mut doc = bib_cargar();
    let arr = doc["carpetas"].as_array_mut().unwrap();
    if arr.iter().any(|x| x.as_str().is_some_and(|c| c.eq_ignore_ascii_case(&s))) {
        return false;
    }
    arr.push(serde_json::json!(s));
    bib_guardar(&doc);
    true
}

fn registrar_carpeta_musica(dir: &Path) -> bool {
    let s = dir.to_string_lossy().to_string();
    let _g = MUSICA_LOCK.lock().unwrap();
    let mut doc = musica_cargar();
    let arr = doc["carpetas"].as_array_mut().unwrap();
    if arr.iter().any(|x| x.as_str().is_some_and(|c| c.eq_ignore_ascii_case(&s))) {
        return false;
    }
    arr.push(serde_json::json!(s));
    musica_guardar(&doc);
    true
}

fn escanear_juegos_en_dir(dir: &Path) -> usize {
    let mut encontrados: Vec<PathBuf> = Vec::new();
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    let mut exes: Vec<PathBuf> = Vec::new();
    let mut subdirs: Vec<PathBuf> = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        if p.is_file() && !es_exe_basura(&p) { exes.push(p); }
        else if p.is_dir() { subdirs.push(p); }
    }
    if !exes.is_empty() {
        exes.sort_by_key(|p| std::cmp::Reverse(p.metadata().map(|m| m.len()).unwrap_or(0)));
        encontrados.push(exes[0].clone());
    }
    for sd in subdirs.into_iter().take(80) {
        let nom = sd.file_name().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
        if matches!(nom.as_str(), "_commonredist" | "redist" | "directx" | "engine" | "movies" | "data" | "assets" | "audio" | "shaders" | "logs" | "saves" | "mono" | "monobleedingedge" | "windows" | "program files") {
            continue;
        }
        let Ok(rd2) = std::fs::read_dir(&sd) else { continue };
        let mut ex2: Vec<PathBuf> = rd2.flatten().map(|e| e.path()).filter(|p| p.is_file() && !es_exe_basura(p)).collect();
        if !ex2.is_empty() {
            ex2.sort_by_key(|p| std::cmp::Reverse(p.metadata().map(|m| m.len()).unwrap_or(0)));
            encontrados.push(ex2[0].clone());
        } else {
            let win64 = sd.join("Binaries").join("Win64");
            if let Ok(rd3) = std::fs::read_dir(&win64) {
                let mut ex3: Vec<PathBuf> = rd3.flatten().map(|e| e.path()).filter(|p| p.is_file() && !es_exe_basura(p)).collect();
                if !ex3.is_empty() {
                    ex3.sort_by_key(|p| std::cmp::Reverse(p.metadata().map(|m| m.len()).unwrap_or(0)));
                    encontrados.push(ex3[0].clone());
                }
            }
        }
    }
    if encontrados.is_empty() { return 0; }
    let _g = JUEGOS_LOCK.lock().unwrap();
    let mut doc = juegos_cargar();
    let arr = doc["juegos"].as_array_mut().unwrap();
    let mut agregados = 0usize;
    for exe in encontrados.into_iter().take(60) {
        let s = exe.to_string_lossy().to_string();
        if arr.iter().any(|j| j["exe"].as_str().is_some_and(|x| x.eq_ignore_ascii_case(&s))) {
            continue;
        }
        arr.push(crear_entrada_juego(&exe, String::new()));
        agregados += 1;
    }
    if agregados > 0 { juegos_guardar_disco(&doc); }
    agregados
}

#[tauri::command]
async fn biblioteca_autodetectar(app: AppHandle) -> Result<serde_json::Value, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        let home = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from(r"C:\Users\Public"));
        let mut vid_n = 0usize;
        let mut mus_n = 0usize;
        let mut jue_n = 0usize;
        let mut lec_n = 0usize;

        let mut cand_vid = vec![
            home.join("Videos"),
            home.join("Videos").join(CARPETA_USUARIO),
            home.join("Animes"),
            home.join("Anime"),
            home.join("Desktop").join("Animes"),
            PathBuf::from(r"C:\Animes"),
            PathBuf::from(r"C:\Anime"),
            PathBuf::from(r"D:\Animes"),
            PathBuf::from(r"D:\Anime"),
            PathBuf::from(r"D:\Videos"),
            PathBuf::from(r"E:\Animes"),
            PathBuf::from(r"E:\Anime"),
        ];
        let mut cand_mus = vec![
            home.join("Music"),
            home.join("Music").join(CARPETA_USUARIO),
            PathBuf::from(r"D:\Musica"),
            PathBuf::from(r"D:\Music"),
            PathBuf::from(r"E:\Musica"),
        ];
        let mut cand_jue = vec![
            home.join("Games"),
            home.join("Juegos"),
            PathBuf::from(r"C:\Games"),
            PathBuf::from(r"C:\Juegos"),
            PathBuf::from(r"D:\Games"),
            PathBuf::from(r"D:\Juegos"),
            PathBuf::from(r"E:\Games"),
            PathBuf::from(r"E:\Juegos"),
        ];
        // Detectar subcarpetas de anime/música/juegos dentro de Descargas sin contaminar con clips sueltos de Downloads
        if let Ok(rd) = std::fs::read_dir(home.join("Downloads")) {
            for e in rd.flatten().take(120) {
                let p = e.path();
                if !p.is_dir() { continue; }
                let nom = e.file_name().to_string_lossy().to_ascii_lowercase();
                if nom.contains("anime") || nom.contains("serie") || nom.contains("pelic") || nom.contains("movie") {
                    cand_vid.push(p);
                } else if nom.contains("music") || nom.contains("músic") || nom.contains("ost") || nom.contains("album") {
                    cand_mus.push(p);
                } else if nom.contains("juego") || nom.contains("game") {
                    cand_jue.push(p);
                }
            }
        }
        for d in cand_vid {
            if d.is_dir() && carpeta_contiene_ext(&d, es_video, 5) && registrar_carpeta_bib(&d) {
                vid_n += 1;
            }
        }
        for d in cand_mus {
            if d.is_dir() && carpeta_contiene_ext(&d, es_audio, 4) && registrar_carpeta_musica(&d) {
                mus_n += 1;
            }
        }
        for d in cand_jue {
            if d.is_dir() { jue_n += escanear_juegos_en_dir(&d); }
        }

        let cand_lec = [home.join("Downloads"), home.join("Documents"), PathBuf::from(r"D:\Manga"), PathBuf::from(r"C:\Manga")];
        let mut encontrados_lec: Vec<PathBuf> = Vec::new();
        for d in cand_lec {
            let Ok(rd) = std::fs::read_dir(&d) else { continue };
            for e in rd.flatten().take(120) {
                let p = e.path();
                if p.is_file() && p.extension().and_then(|s| s.to_str()).is_some_and(|x| matches!(x.to_ascii_lowercase().as_str(), "cbz" | "pdf")) {
                    encontrados_lec.push(p);
                }
            }
        }
        encontrados_lec.sort_by_key(|p| std::cmp::Reverse(p.metadata().and_then(|m| m.modified()).ok()));
        let ya_lec = lectura_leer();
        for p in encontrados_lec.into_iter().take(12) {
            let rs = p.to_string_lossy().to_string();
            if ya_lec.iter().any(|x| x["ruta"].as_str().is_some_and(|r| r.eq_ignore_ascii_case(&rs))) { continue; }
            if lectura_registrar(&rs).is_ok() { lec_n += 1; }
        }

        serde_json::json!({
            "videos_carpetas": vid_n,
            "musica_carpetas": mus_n,
            "juegos_nuevos": jue_n,
            "lectura_nuevos": lec_n,
        })
    }).await.map_err(|e| e.to_string())?;
    let total = res["videos_carpetas"].as_u64().unwrap_or(0)
        + res["musica_carpetas"].as_u64().unwrap_or(0)
        + res["juegos_nuevos"].as_u64().unwrap_or(0)
        + res["lectura_nuevos"].as_u64().unwrap_or(0);
    avisar(&app, "Detección automática", &format!("{total} elementos o carpetas añadidos"), 2800);
    Ok(res)
}

#[tauri::command]
async fn biblioteca_buscar_global(app: AppHandle) -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(move || {
        let mut items: Vec<serde_json::Value> = Vec::new();
        let juegos = juegos_leer(app);
        for j in juegos["juegos"].as_array().into_iter().flatten() {
            items.push(serde_json::json!({
                "tipo": "juego",
                "id": j["id"],
                "titulo": j["nombre"].as_str().unwrap_or("Juego"),
                "sub": j["categoria"].as_str().unwrap_or("PC"),
                "exe": j["exe"].as_str().unwrap_or(""),
            }));
        }
        let bib = biblioteca_leer_sync();
        for s in bib["series"].as_array().into_iter().flatten() {
            let eps = s["episodios"].as_array();
            let sig = eps.and_then(|a| a.iter().find(|e| !e["visto"].as_bool().unwrap_or(false)).or_else(|| a.first()));
            let ruta = sig.and_then(|e| e["ruta"].as_str()).unwrap_or("");
            let pos = sig.and_then(|e| e["pos"].as_f64()).unwrap_or(0.0);
            items.push(serde_json::json!({
                "tipo": "anime",
                "titulo": s["titulo"].as_str().unwrap_or("Serie"),
                "sub": format!("{}/{} ep", s["vistos"].as_u64().unwrap_or(0), s["total"].as_u64().unwrap_or(0)),
                "serie": s["id"].as_str().unwrap_or(""),
                "ruta": ruta,
                "pos": pos,
            }));
        }
        for v in bib["sueltos"].as_array().into_iter().flatten().take(120) {
            items.push(serde_json::json!({
                "tipo": "video",
                "titulo": v["nombre"].as_str().unwrap_or("Vídeo"),
                "sub": v["ext"].as_str().unwrap_or("mp4").to_uppercase(),
                "ruta": v["ruta"].as_str().unwrap_or(""),
                "pos": v["pos"].as_f64().unwrap_or(0.0),
            }));
        }
        let mus = musica_leer_sync();
        for p in mus["pistas"].as_array().into_iter().flatten().take(200) {
            items.push(serde_json::json!({
                "tipo": "musica",
                "titulo": p["nombre"].as_str().unwrap_or("Pista"),
                "sub": p["album"].as_str().unwrap_or("Música"),
                "ruta": p["ruta"].as_str().unwrap_or(""),
                "hex": p["hex"].as_str().unwrap_or(""),
            }));
        }
        for l in lectura_leer().into_iter().take(100) {
            items.push(serde_json::json!({
                "tipo": "manga",
                "id": l["id"],
                "titulo": l["titulo"].as_str().unwrap_or("Lectura"),
                "sub": format!("{} págs", l["total"].as_u64().unwrap_or(0)),
                "ruta": l["ruta"].as_str().unwrap_or(""),
            }));
        }
        serde_json::json!({ "items": items })
    })
    .await
    .unwrap_or_else(|_| serde_json::json!({ "items": [] }))
}

#[tauri::command]
async fn biblioteca_auto_portadas(app: AppHandle) -> Result<serde_json::Value, String> {
    let app_cl = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        let mut descargadas = 0usize;
        let mut errores = 0usize;
        let mut detalles: Vec<String> = Vec::new();
        let mut cupo = 12usize;

        // 1. Series de anime sin portada en bib_posters
        let bib = biblioteca_leer_sync();
        let pdir = bib_posters_dir();
        for s in bib["series"].as_array().into_iter().flatten() {
            if cupo == 0 { break; }
            let Some(clave) = s["id"].as_str() else { continue };
            let Some(titulo) = s["titulo"].as_str() else { continue };
            let h = format!("{:016x}", hash_fnv1a(clave));
            if ["jpg", "png", "webp"].iter().any(|e| pdir.join(format!("{h}.{e}")).is_file()) {
                continue;
            }
            cupo -= 1;
            let dst = pdir.join(format!("{h}.jpg"));
            let extra = s["episodios"].as_array().and_then(|a| a.first()).and_then(|e| e["nombre"].as_str()).unwrap_or("");
            match portadas_rust::buscar(false, titulo, extra, &dst) {
                Ok(v) => {
                    descargadas += 1;
                    detalles.push(format!("Anime: {v}"));
                }
                Err(_) => {
                    // Respaldo offline con ffmpeg: extrae un fotograma nítido del primer episodio
                    let ep_ruta = s["episodios"].as_array().and_then(|a| a.first()).and_then(|e| e["ruta"].as_str());
                    let mut capturada = false;
                    #[cfg(windows)]
                    if let (Some(ff), Some(ep)) = (buscar_binario_oss("ffmpeg.exe"), ep_ruta) {
                        use std::os::windows::process::CommandExt;
                        for ts in ["00:01:20", "00:00:08", "00:00:01"] {
                            let mut c = Command::new(&ff);
                            c.args(["-y", "-ss", ts, "-i", ep, "-frames:v", "1", "-vf", "scale=520:-2", "-q:v", "3", &dst.to_string_lossy()])
                             .creation_flags(0x0800_0000);
                            if c.output().map(|o| o.status.success()).unwrap_or(false) && dst.is_file() && std::fs::metadata(&dst).map(|m| m.len() > 2048).unwrap_or(false) {
                                capturada = true;
                                break;
                            }
                        }
                    }
                    if capturada {
                        descargadas += 1;
                        detalles.push(format!("Fotograma local: {titulo}"));
                    } else {
                        errores += 1;
                    }
                }
            }
        }

        // 2. Juegos externos sin portada
        let jdir = juegos_portadas_dir();
        let juegos_lista: Vec<(String, String)> = {
            let _g = JUEGOS_LOCK.lock().unwrap();
            let doc = juegos_cargar();
            doc["juegos"].as_array().into_iter().flatten().filter_map(|j| {
                let port = j["portada"].as_str().unwrap_or("");
                if !port.is_empty() && jdir.join(port).is_file() { return None; }
                Some((j["id"].as_str()?.to_string(), j["nombre"].as_str()?.to_string()))
            }).collect()
        };
        for (id, nombre) in juegos_lista {
            if cupo == 0 { break; }
            cupo -= 1;
            let nom_arch = format!("{id}_{}.jpg", ahora_ms() % 10000);
            let dst = jdir.join(&nom_arch);
            match portadas_rust::buscar(true, &nombre, "", &dst) {
                Ok(v) => {
                    let _g = JUEGOS_LOCK.lock().unwrap();
                    let mut doc = juegos_cargar();
                    if let Some(arr) = doc["juegos"].as_array_mut() {
                        if let Some(j) = arr.iter_mut().find(|x| x["id"].as_str() == Some(id.as_str())) {
                            j["portada"] = serde_json::json!(nom_arch);
                            juegos_guardar_disco(&doc);
                        }
                    }
                    descargadas += 1;
                    detalles.push(format!("Juego: {v}"));
                }
                Err(_) => { errores += 1; }
            }
        }

        serde_json::json!({ "descargadas": descargadas, "errores": errores, "detalles": detalles })
    }).await.map_err(|e| e.to_string())?;
    avisar(&app_cl, "Portadas automáticas", &format!("{} portadas descargadas", res["descargadas"].as_u64().unwrap_or(0)), 3000);
    Ok(res)
}

#[cfg(windows)]
fn resolver_lnk_win(ruta: &Path) -> (PathBuf, String) {
    if !ruta.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("lnk")) {
        return (ruta.to_path_buf(), String::new());
    }
    use std::os::windows::process::CommandExt;
    let ps = r#"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; try { $sh = New-Object -ComObject WScript.Shell; $sc = $sh.CreateShortcut($env:FLOR_LNK); if ($sc.TargetPath -and (Test-Path $sc.TargetPath)) { [pscustomobject]@{ exe=$sc.TargetPath; args=$sc.Arguments } | ConvertTo-Json -Compress } } catch {}"#;
    let mut c = Command::new("powershell.exe");
    c.env("FLOR_LNK", ruta.as_os_str()).args(["-NoProfile", "-Command", ps]).creation_flags(0x0800_0000);
    if let Ok(out) = c.output() {
        let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) {
            if let Some(ex) = v["exe"].as_str().filter(|s| !s.is_empty()) {
                let args = v["args"].as_str().unwrap_or("").trim().to_string();
                return (PathBuf::from(ex), args);
            }
        }
    }
    (ruta.to_path_buf(), String::new())
}

#[cfg(not(windows))]
fn resolver_lnk_win(ruta: &Path) -> (PathBuf, String) { (ruta.to_path_buf(), String::new()) }

#[tauri::command]
async fn biblioteca_soltar_ruta(app: AppHandle, rutas: Vec<String>) -> Result<serde_json::Value, String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        let mut agregados: Vec<String> = Vec::new();
        for r in rutas.into_iter().take(20) {
            let p = PathBuf::from(&r);
            if !p.exists() { continue; }
            if p.is_file() {
                let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
                if matches!(ext.as_str(), "exe" | "lnk" | "bat" | "cmd") {
                    let (exe_real, args_real) = resolver_lnk_win(&p);
                    let exe_str = exe_real.to_string_lossy().to_string();
                    let _g = JUEGOS_LOCK.lock().unwrap();
                    let mut doc = juegos_cargar();
                    let arr = doc["juegos"].as_array_mut().unwrap();
                    if !arr.iter().any(|j| j["exe"].as_str().is_some_and(|x| x.eq_ignore_ascii_case(&exe_str))) {
                        let mut ent = crear_entrada_juego(&exe_real, args_real);
                        if ext == "lnk" {
                            if let Some(stem) = p.file_stem().and_then(|s| s.to_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                                ent["nombre"] = serde_json::json!(stem);
                            }
                        }
                        let nom_ag = ent["nombre"].as_str().unwrap_or("juego").to_string();
                        arr.push(ent);
                        juegos_guardar_disco(&doc);
                        agregados.push(format!("Juego: {nom_ag}"));
                    }
                } else if matches!(ext.as_str(), "cbz" | "zip" | "pdf") {
                    if lectura_registrar(&r).is_ok() {
                        agregados.push(format!("Lectura: {}", p.file_name().and_then(|s| s.to_str()).unwrap_or("archivo")));
                    }
                } else if es_audio(&p) {
                    if let Some(par) = p.parent() {
                        registrar_carpeta_musica(par);
                        agregados.push(format!("Música: {}", par.file_name().and_then(|s| s.to_str()).unwrap_or("carpeta")));
                    }
                } else if es_video(&p) {
                    if let Some(par) = p.parent() {
                        registrar_carpeta_bib(par);
                        agregados.push(format!("Vídeo: {}", par.file_name().and_then(|s| s.to_str()).unwrap_or("carpeta")));
                    }
                }
            } else if p.is_dir() {
                if carpeta_contiene_ext(&p, es_video, 2) {
                    registrar_carpeta_bib(&p);
                    agregados.push(format!("Anime/Vídeos: {}", p.file_name().and_then(|s| s.to_str()).unwrap_or("carpeta")));
                } else if carpeta_contiene_ext(&p, es_audio, 2) {
                    registrar_carpeta_musica(&p);
                    agregados.push(format!("Música: {}", p.file_name().and_then(|s| s.to_str()).unwrap_or("carpeta")));
                } else {
                    let jn = escanear_juegos_en_dir(&p);
                    if jn > 0 {
                        agregados.push(format!("{jn} juego(s) en {}", p.file_name().and_then(|s| s.to_str()).unwrap_or("carpeta")));
                    } else if lectura_registrar(&r).is_ok() {
                        agregados.push(format!("Manga: {}", p.file_name().and_then(|s| s.to_str()).unwrap_or("carpeta")));
                    }
                }
            }
        }
        serde_json::json!({ "ok": true, "total": agregados.len(), "agregados": agregados })
    }).await.map_err(|e| e.to_string())?;
    if res["total"].as_u64().unwrap_or(0) > 0 {
        avisar(&app, "Añadido a tu Biblioteca", &format!("{} elementos listos", res["total"]), 2600);
    }
    Ok(res)
}

#[tauri::command]
async fn oss_yt_buscar(consulta: String) -> Result<serde_json::Value, String> {
    #[cfg(feature = "publico")]
    {
        let _ = consulta;
        return Err("Búsqueda de descargas no disponible en la edición pública".into());
    }
    #[cfg(not(feature = "publico"))]
    tauri::async_runtime::spawn_blocking(move || {
        ejecutar_caja_oss(&["--accion", "yt_buscar", "--texto", &consulta])
    }).await.map_err(|e| e.to_string())?
}

#[derive(Default)]
struct YtDescargaEstado(Mutex<Option<u32>>);

#[tauri::command]
async fn oss_yt_cancelar(app: AppHandle) -> bool {
    let pid = app.state::<YtDescargaEstado>().0.lock().unwrap().take();
    let Some(pid) = pid else { return false };
    let _ = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .creation_flags(0x0800_0000)
                .output();
        }
    }).await;
    let _ = app.emit("yt_progreso", serde_json::json!({ "tipo": "cancelado" }));
    true
}

#[tauri::command]
async fn oss_yt_bajar_biblioteca(window: tauri::WebviewWindow, 
    app: AppHandle,
    url: String,
    modo: String,
    calidad: Option<String>,
    lista: Option<bool>,
    rango: Option<String>,
    cookies: Option<String>,
) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    #[cfg(feature = "publico")]
    {
        let _ = (app, url, modo, calidad, lista, rango, cookies);
        return Err("Descarga de vídeos no disponible en la edición pública".into());
    }
    #[cfg(not(feature = "publico"))]
    {
    let cal = calidad.unwrap_or_else(|| "1080".into());
    let modo_c = modo.clone();
    let es_lista = if lista.unwrap_or(false) { "1" } else { "0" }.to_string();
    let rango_s = rango.unwrap_or_default();
    let cookies_s = cookies.unwrap_or_default();
    let app_ev = app.clone();

    let res = tauri::async_runtime::spawn_blocking(move || {
        use std::io::{BufRead, BufReader};
        let sc = script_caja_oss();
        if !sc.is_file() { return Err("no encontré caja_oss.py".into()); }
        let mut cmd = Command::new(python_oss());
        cmd.arg(&sc)
            .args([
                "--accion", "ytdlp_stream",
                "--url", &url,
                "--modo", &modo_c,
                "--calidad", &cal,
                "--lista", &es_lista,
                "--rango", &rango_s,
                "--cookies", &cookies_s,
            ])
            .env("PYTHONIOENCODING", "utf-8")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = cmd.spawn().map_err(|e| format!("no pude iniciar yt-dlp: {e}"))?;
        let pid = child.id();
        *app_ev.state::<YtDescargaEstado>().0.lock().unwrap() = Some(pid);

        let mut ultimo_fin: Option<serde_json::Value> = None;
        let mut ultimo_err: Option<String> = None;
        if let Some(stdout) = child.stdout.take() {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let t = line.trim();
                if !t.starts_with('{') { continue; }
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(t) {
                    if v["tipo"].as_str() == Some("progreso") {
                        let _ = app_ev.emit("yt_progreso", &v);
                    } else if v["ok"].as_bool() == Some(true) {
                        ultimo_fin = Some(v);
                    } else if v["ok"].as_bool() == Some(false) {
                        ultimo_err = Some(v["error"].as_str().unwrap_or("Error descargando").to_string());
                    }
                }
            }
        }
        let mut stderr_txt = String::new();
        if let Some(mut se) = child.stderr.take() {
            use std::io::Read;
            let _ = se.read_to_string(&mut stderr_txt);
        }
        let status = child.wait().ok();
        let fue_cancelado = {
            let st = app_ev.state::<YtDescargaEstado>();
            let mut g = st.0.lock().unwrap();
            let era_este = *g == Some(pid);
            if era_este { *g = None; }
            !era_este
        };

        if fue_cancelado {
            return Err("Descarga cancelada".into());
        }
        if let Some(v) = ultimo_fin {
            if let Some(raiz) = v["carpeta_raiz"].as_str() {
                let p = Path::new(raiz);
                if p.is_dir() {
                    if modo_c == "audio" { registrar_carpeta_musica(p); } else { registrar_carpeta_bib(p); }
                }
            } else if let Some(r) = v["ruta"].as_str() {
                if let Some(par) = Path::new(r).parent() {
                    if modo_c == "audio" { registrar_carpeta_musica(par); } else { registrar_carpeta_bib(par); }
                }
            }
            let _ = app_ev.emit("yt_progreso", &v);
            return Ok(v);
        }
        let _ = app_ev.emit("yt_progreso", serde_json::json!({ "tipo": "error" }));
        if let Some(e) = ultimo_err { return Err(e); }
        let msg = stderr_txt.trim();
        Err(if !msg.is_empty() { msg.chars().take(240).collect() } else { format!("yt-dlp terminó con estado {:?}", status) })
    }).await.map_err(|e| e.to_string())??;

    let destino = if modo == "audio" { "Biblioteca → Música" } else { "Biblioteca → Animes y Vídeos" };
    avisar(&app, "Descarga completada", &format!("{} · {destino}", res["nombre"].as_str().unwrap_or("")), 3600);
    Ok(res)
    }
}

#[tauri::command]
async fn energia_plan_leer() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("powercfg");
            c.args(["/getactivescheme"]).creation_flags(0x0800_0000);
            if let Ok(o) = c.output() {
                let s = String::from_utf8_lossy(&o.stdout).to_ascii_lowercase();
                let plan = if s.contains("8c5e7fda") || s.contains("e9a42b02") { "alto" }
                    else if s.contains("a1841308") { "ahorro" }
                    else { "equilibrado" };
                return serde_json::json!({ "plan": plan, "raw": String::from_utf8_lossy(&o.stdout).trim() });
            }
        }
        serde_json::json!({ "plan": "equilibrado", "raw": "" })
    })
    .await
    .unwrap_or_else(|_| serde_json::json!({ "plan": "equilibrado", "raw": "" }))
}

#[tauri::command]
async fn energia_plan_poner(window: tauri::WebviewWindow, app: AppHandle, plan: String) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let p_c = plan.clone();
    let ok: Result<(), String> = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let guids: &[&str] = match p_c.as_str() {
                "alto" => &["8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", "e9a42b02-d5df-448d-aa00-03f14749eb61"],
                "ahorro" => &["a1841308-3541-4fab-bc81-f71556f20b4a"],
                _ => &["381b4222-f694-41f0-9685-ff5bb260df2e"],
            };
            for g in guids {
                let mut c = Command::new("powercfg");
                c.args(["/setactive", g]).creation_flags(0x0800_0000);
                if c.status().is_ok_and(|s| s.success()) { return Ok(()); }
            }
            return Err("Este equipo usa modo de energía moderno (Modern Standby) o no tiene ese plan activado.".into());
        }
        #[cfg(not(windows))]
        Err("solo en Windows".into())
    }).await.map_err(|e| e.to_string())?;
    ok?;
    let etq = match plan.as_str() { "alto" => "Alto rendimiento", "ahorro" => "Economizador", _ => "Equilibrado" };
    avisar(&app, "Plan de energía", etq, 1800);
    Ok(serde_json::json!({ "ok": true, "plan": plan }))
}

#[tauri::command]
async fn proceso_cerrar(window: tauri::WebviewWindow, app: AppHandle, pid: u32, nombre: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    // el nombre se lee del PID, no del que manda la pagina; si Windows no deja leerlo (procesos protegidos), no se toca
    #[cfg(windows)]
    let real = nombre_proceso_pid(pid);
    #[cfg(not(windows))]
    let real = nombre.trim_end_matches(".exe").to_string();
    let low = real.to_ascii_lowercase();
    if pid <= 4 || real.starts_with("App (") || matches!(
        low.as_str(),
        "system" | "registry" | "smss" | "csrss" | "wininit" | "services" | "lsass"
        | "svchost" | "dwm" | "explorer" | "flor_shell" | "msedgewebview2" | "audiodg"
    ) {
        return Err("Proceso protegido del sistema: no se puede cerrar desde aquí.".into());
    }
    let nom_c = nombre.clone();
    let res: Result<(), String> = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("taskkill");
            c.args(["/PID", &pid.to_string(), "/F"]).creation_flags(0x0800_0000);
            let out = c.output().map_err(|e| e.to_string())?;
            if out.status.success() { Ok(()) } else { Err("No se pudo cerrar el proceso (puede requerir permisos de administrador)".into()) }
        }
        #[cfg(not(windows))]
        Err("solo en Windows".into())
    }).await.map_err(|e| e.to_string())?;
    res?;
    avisar(&app, "Proceso cerrado", &format!("{nom_c} cerrado para liberar RAM"), 2200);
    Ok(())
}

/// Envía ajustes visuales o de rendimiento en vivo al wallpaper activo sin recargarlo (26-11-2026 — [Gemini — Gemini 4 Neon]).
#[tauri::command]
fn fondo_preview_vivo(
    app: AppHandle,
    visual: Option<serde_json::Value>,
    escala: Option<f64>,
    fps_max: Option<u32>,
    modo: Option<String>,
    paralaje: Option<f64>,
    capas: Option<serde_json::Value>,
) {
    let Some(w) = app.get_webview_window("wp") else { return };
    let mut js = String::new();
    if let Some(v) = visual {
        if let Ok(s) = serde_json::to_string(&v) {
            js.push_str(&format!("window.livelyPropertyListener&&window.livelyPropertyListener('visual',{s});"));
        }
    }
    if let Some(e) = escala {
        let e = e.clamp(0.5, 1.0);
        js.push_str(&format!("window.livelyPropertyListener&&window.livelyPropertyListener('escala',{e:.2});"));
    }
    if let Some(f) = fps_max {
        js.push_str(&format!("window.livelyPropertyListener&&window.livelyPropertyListener('fpsMax',{});", f.min(120)));
    }
    if let Some(m) = modo {
        if matches!(m.as_str(), "auto" | "normal" | "ahorro" | "juego") {
            js.push_str(&format!("window.livelyPropertyListener&&window.livelyPropertyListener('modo','{m}');"));
        }
    }
    if let Some(p) = paralaje {
        let p = p.clamp(0.0, 5.0);
        js.push_str(&format!("window.livelyPropertyListener&&window.livelyPropertyListener('paralaje',{p:.2});"));
    }
    if let Some(cs) = capas {
        if let Ok(s) = serde_json::to_string(&cs) {
            js.push_str(&format!("window.livelyPropertyListener&&window.livelyPropertyListener('capas',{s});"));
        }
    }
    if !js.is_empty() {
        let _ = w.eval(&js);
    }
}

/// Mide en vivo RAM y procesos del motor FlorDeNoche + respaldos antiguos `.antes-*` (26-11-2026 — [Gemini — Gemini 4 Neon]).
#[tauri::command]
async fn motor_rendimiento_leer() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(|| {
        let mut flor_mb = 0.0_f64;
        let mut wv_mb = 0.0_f64;
        let mut wv_cnt = 0_u32;
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let ps = "$f=(Get-Process flor_shell -EA SilentlyContinue|Measure-Object WorkingSet64 -Sum).Sum; \
                      $w=Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\"|Where-Object{$_.CommandLine -like '*FlorDeNoche*'}; \
                      $ws=0;$wc=0;foreach($p in $w){$gp=Get-Process -Id $p.ProcessId -EA SilentlyContinue;if($gp){$ws+=$gp.WorkingSet64;$wc++}}; \
                      Write-Output \"$([math]::Round($f/1MB,1))|$([math]::Round($ws/1MB,1))|$wc\"";
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps]).creation_flags(0x0800_0000);
            if let Ok(o) = c.output() {
                let s = String::from_utf8_lossy(&o.stdout);
                let parts: Vec<&str> = s.trim().split('|').collect();
                if parts.len() == 3 {
                    flor_mb = parts[0].replace(',', ".").parse().unwrap_or(0.0);
                    wv_mb = parts[1].replace(',', ".").parse().unwrap_or(0.0);
                    wv_cnt = parts[2].parse().unwrap_or(0);
                }
            }
        }
        let (mut bak_cnt, mut bak_bytes) = (0_u32, 0_u64);
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let dir = Path::new(&local).join("FlorDeNoche");
            if let Ok(rd) = std::fs::read_dir(&dir) {
                for ent in rd.flatten() {
                    let nom = ent.file_name().to_string_lossy().to_string();
                    if nom.starts_with("flor_shell.exe.antes-") {
                        bak_cnt += 1;
                        bak_bytes += ent.metadata().map(|m| m.len()).unwrap_or(0);
                    }
                }
            }
        }
        serde_json::json!({
            "flor_mb": flor_mb,
            "webview_mb": wv_mb,
            "total_mb": ((flor_mb + wv_mb) * 10.0).round() / 10.0,
            "webview_procesos": wv_cnt,
            "respaldos_cnt": bak_cnt,
            "respaldos_mb": ((bak_bytes as f64 / 1_048_576.0) * 10.0).round() / 10.0,
        })
    })
    .await
    .unwrap_or_else(|_| serde_json::json!({ "total_mb": 0, "webview_procesos": 0, "respaldos_cnt": 0, "respaldos_mb": 0 }))
}

/// Limpia copias viejas `flor_shell.exe.antes-*` conservando las 2 más recientes + `.antes-estabilidad-claude`.
#[tauri::command]
async fn limpiar_respaldos_flor(window: tauri::WebviewWindow, app: AppHandle) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let res: Result<(u32, f64, u32), String> = tauri::async_runtime::spawn_blocking(|| {
        let local = std::env::var("LOCALAPPDATA").map_err(|_| "sin %LOCALAPPDATA%")?;
        let dir = Path::new(&local).join("FlorDeNoche");
        let mut items: Vec<(std::time::SystemTime, u64, PathBuf, String)> = Vec::new();
        for ent in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let nom = ent.file_name().to_string_lossy().to_string();
            if !nom.starts_with("flor_shell.exe.antes-") { continue; }
            let meta = ent.metadata().map_err(|e| e.to_string())?;
            let mt = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
            items.push((mt, meta.len(), ent.path(), nom));
        }
        items.sort_by(|a, b| b.0.cmp(&a.0));
        let mut borrados = 0_u32;
        let mut bytes = 0_u64;
        let mut conservados = 0_u32;
        for (idx, (_mt, len, path, nom)) in items.into_iter().enumerate() {
            if idx < 2 || nom == "flor_shell.exe.antes-estabilidad-claude" {
                conservados += 1;
                continue;
            }
            if std::fs::remove_file(&path).is_ok() {
                borrados += 1;
                bytes += len;
            }
        }
        let mb = ((bytes as f64 / 1_048_576.0) * 10.0).round() / 10.0;
        Ok((borrados, mb, conservados))
    }).await.map_err(|e| e.to_string())?;
    let (borrados, mb, conservados) = res?;
    avisar(&app, "Respaldos limpiados", &format!("{borrados} copias viejas eliminadas ({mb} MB liberados)"), 2400);
    Ok(serde_json::json!({ "borrados": borrados, "mb_liberados": mb, "conservados": conservados }))
}

/* ---------- Rotación automática + Día/Noche + Aplicar a todos + Sleep Timer + Respaldo .zip (26-11-2026 — [Gemini — Gemini 4 Neon]) ---------- */

fn rotacion_ruta() -> Option<PathBuf> { flor("rotacion.json") }

fn rotacion_cargar_disco() -> serde_json::Value {
    let mut doc = rotacion_ruta()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));
    if !doc["activa"].is_boolean() { doc["activa"] = serde_json::json!(false); }
    if !doc["modo"].is_string() { doc["modo"] = serde_json::json!("intervalo"); }
    if !doc["minutos"].is_u64() { doc["minutos"] = serde_json::json!(60); }
    if !doc["al_iniciar"].is_boolean() { doc["al_iniciar"] = serde_json::json!(false); }
    if !doc["solo_favoritos"].is_boolean() { doc["solo_favoritos"] = serde_json::json!(false); }
    if !doc["favoritos"].is_array() { doc["favoritos"] = serde_json::json!([]); }
    if !doc["fondo_dia"].is_string() { doc["fondo_dia"] = serde_json::json!(""); }
    if !doc["fondo_noche"].is_string() { doc["fondo_noche"] = serde_json::json!(""); }
    if !doc["hora_dia"].is_u64() { doc["hora_dia"] = serde_json::json!(7); }
    if !doc["hora_noche"].is_u64() { doc["hora_noche"] = serde_json::json!(19); }
    doc
}

#[tauri::command]
fn rotacion_leer() -> serde_json::Value {
    let mut doc = rotacion_cargar_disco();
    doc["fondos"] = serde_json::json!(fondos().unwrap_or_default());
    doc
}

#[tauri::command]
fn rotacion_guardar(cfg: serde_json::Value) -> Result<serde_json::Value, String> {
    let mut doc = rotacion_cargar_disco();
    for k in ["activa", "al_iniciar", "solo_favoritos"] {
        if let Some(v) = cfg.get(k).and_then(|x| x.as_bool()) { doc[k] = serde_json::json!(v); }
    }
    if let Some(m) = cfg.get("modo").and_then(|x| x.as_str()) {
        if m == "intervalo" || m == "dia_noche" { doc["modo"] = serde_json::json!(m); }
    }
    if let Some(mins) = cfg.get("minutos").and_then(|x| x.as_u64()) {
        doc["minutos"] = serde_json::json!(mins.clamp(5, 1440));
    }
    for k in ["hora_dia", "hora_noche"] {
        if let Some(h) = cfg.get(k).and_then(|x| x.as_u64()) { doc[k] = serde_json::json!(h.min(23)); }
    }
    for k in ["fondo_dia", "fondo_noche"] {
        if let Some(s) = cfg.get(k).and_then(|x| x.as_str()) { doc[k] = serde_json::json!(s); }
    }
    if let Some(arr) = cfg.get("favoritos").and_then(|x| x.as_array()) {
        let limp: Vec<String> = arr.iter().filter_map(|x| x.as_str().map(String::from)).collect();
        doc["favoritos"] = serde_json::json!(limp);
    }
    if let Some(p) = rotacion_ruta() {
        let out = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
        std::fs::write(p, out.as_bytes()).map_err(|e| e.to_string())?;
    }
    doc["fondos"] = serde_json::json!(fondos().unwrap_or_default());
    Ok(doc)
}

fn elegir_siguiente_fondo(app: &AppHandle, solo_favs: bool) -> Option<String> {
    let todos = fondos().unwrap_or_default();
    if todos.is_empty() { return None; }
    let cfg = rotacion_cargar_disco();
    let favs: Vec<String> = cfg["favoritos"].as_array()
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).filter(|n| todos.contains(n)).collect())
        .unwrap_or_default();
    let pool = if solo_favs && favs.len() >= 2 { favs } else { todos };
    let actual = activo(app.clone()).unwrap_or_default();
    if pool.len() == 1 { return Some(pool[0].clone()); }
    let idx = pool.iter().position(|x| x == &actual).map(|i| (i + 1) % pool.len()).unwrap_or(0);
    Some(pool[idx].clone())
}

#[tauri::command]
async fn fondo_siguiente(app: AppHandle, solo_favoritos: Option<bool>) -> Result<String, String> {
    let sf = solo_favoritos.unwrap_or_else(|| rotacion_cargar_disco()["solo_favoritos"].as_bool().unwrap_or(false));
    let next = elegir_siguiente_fondo(&app, sf).ok_or("No hay fondos instalados para rotar")?;
    cambiar_fondo(app.clone(), next.clone()).await?;
    let _ = app.emit_to("studio", "fondo_actualizado", next.clone());
    avisar(&app, "Fondo cambiado", &next, 1600);
    Ok(next)
}

#[cfg(windows)]
fn vigilar_rotacion(app: AppHandle) {
    std::thread::spawn(move || {
        use windows::Win32::System::SystemInformation::GetLocalTime;
        // Rotacion al iniciar si el usuario la activo (espera 10s tras arrancar)
        std::thread::sleep(std::time::Duration::from_secs(10));
        let cfg0 = rotacion_cargar_disco();
        if cfg0["activa"].as_bool().unwrap_or(false) && cfg0["al_iniciar"].as_bool().unwrap_or(false) {
            let sf = cfg0["solo_favoritos"].as_bool().unwrap_or(false);
            if let Some(next) = elegir_siguiente_fondo(&app, sf) {
                let a2 = app.clone();
                tauri::async_runtime::spawn(async move {
                    if cambiar_fondo(a2.clone(), next.clone()).await.is_ok() {
                        let _ = a2.emit_to("studio", "fondo_actualizado", next);
                    }
                });
            }
        }
        let mut ultimo_cambio = std::time::Instant::now();
        let mut ult_franja: Option<bool> = None; // Some(true)=dia, Some(false)=noche
        loop {
            std::thread::sleep(std::time::Duration::from_secs(30));
            let cfg = rotacion_cargar_disco();
            if !cfg["activa"].as_bool().unwrap_or(false) {
                ultimo_cambio = std::time::Instant::now();
                ult_franja = None;
                continue;
            }
            // No interrumpir si hay juego o pantalla completa
            if escritorio_tapado() { continue; }
            let modo = cfg["modo"].as_str().unwrap_or("intervalo");
            if modo == "dia_noche" {
                let st = unsafe { GetLocalTime() };
                let h = st.wHour as u64;
                let hd = cfg["hora_dia"].as_u64().unwrap_or(7);
                let hn = cfg["hora_noche"].as_u64().unwrap_or(19);
                let es_dia = if hd < hn { h >= hd && h < hn } else { h >= hd || h < hn };
                if ult_franja != Some(es_dia) {
                    ult_franja = Some(es_dia);
                    let objetivo = if es_dia { cfg["fondo_dia"].as_str() } else { cfg["fondo_noche"].as_str() }.unwrap_or("").to_string();
                    let act = activo(app.clone()).unwrap_or_default();
                    if !objetivo.is_empty() && objetivo != act && fondos().unwrap_or_default().contains(&objetivo) {
                        let a2 = app.clone();
                        tauri::async_runtime::spawn(async move {
                            if cambiar_fondo(a2.clone(), objetivo.clone()).await.is_ok() {
                                let _ = a2.emit_to("studio", "fondo_actualizado", objetivo.clone());
                                avisar(&a2, if es_dia { "Modo Día" } else { "Modo Noche" }, &objetivo, 2000);
                            }
                        });
                    }
                }
            } else {
                let mins = cfg["minutos"].as_u64().unwrap_or(60).max(5);
                if ultimo_cambio.elapsed().as_secs() >= mins * 60 {
                    ultimo_cambio = std::time::Instant::now();
                    let sf = cfg["solo_favoritos"].as_bool().unwrap_or(false);
                    if let Some(next) = elegir_siguiente_fondo(&app, sf) {
                        let a2 = app.clone();
                        tauri::async_runtime::spawn(async move {
                            if cambiar_fondo(a2.clone(), next.clone()).await.is_ok() {
                                let _ = a2.emit_to("studio", "fondo_actualizado", next);
                            }
                        });
                    }
                }
            }
        }
    });
}

/// Aplica el acabado visual y/o perfil de rendimiento actual a TODOS los fondos (OneDrive + copia viva).
#[tauri::command]
async fn escena_aplicar_todos(
    app: AppHandle,
    visual: Option<serde_json::Value>,
    rendimiento: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let n: u32 = tauri::async_runtime::spawn_blocking(move || -> Result<u32, String> {
        let mut dirs: Vec<PathBuf> = Vec::new();
        if let Ok(pd) = proyectos_dir() {
            if let Ok(rd) = std::fs::read_dir(pd) {
                for e in rd.flatten() { if e.path().join("escena.json").is_file() { dirs.push(e.path()); } }
            }
        }
        if let Ok(dd) = datos_dir() {
            let wp = dd.join("wallpapers");
            if let Ok(rd) = std::fs::read_dir(wp) {
                for e in rd.flatten() { if e.path().join("escena.json").is_file() { dirs.push(e.path()); } }
            }
        }
        let mut tocados = 0_u32;
        for d in dirs {
            let fp = d.join("escena.json");
            let bak = d.join("escena.json.antes-anim");
            if !bak.exists() { let _ = std::fs::copy(&fp, &bak); }
            let Ok(txt) = std::fs::read_to_string(&fp) else { continue };
            let Ok(mut esc) = serde_json::from_str::<serde_json::Value>(&txt) else { continue };
            if let Some(ref rend) = rendimiento {
                if let Some(obj) = rend.as_object() {
                    let mut cur = esc.get("rendimiento").and_then(|v| v.as_object()).cloned().unwrap_or_default();
                    if let Some(fps) = obj.get("fpsMax").and_then(|v| v.as_u64()) { cur.insert("fpsMax".into(), serde_json::json!(fps.min(120))); }
                    if let Some(e) = obj.get("escala").and_then(|v| v.as_f64()) { cur.insert("escala".into(), serde_json::json!((e.clamp(0.5, 1.0) * 100.0).round() / 100.0)); }
                    if let Some(m) = obj.get("modo").and_then(|v| v.as_str()) { if matches!(m, "auto" | "normal" | "ahorro" | "juego") { cur.insert("modo".into(), serde_json::json!(m)); } }
                    if let Some(ah) = obj.get("ahorroBateria").and_then(|v| v.as_bool()) { cur.insert("ahorroBateria".into(), serde_json::json!(ah)); }
                    esc["rendimiento"] = serde_json::Value::Object(cur);
                }
            }
            if let Some(ref vis) = visual {
                if let Some(obj) = vis.as_object() {
                    let mut cur = esc.get("visual").and_then(|v| v.as_object()).cloned().unwrap_or_default();
                    for k in ["bloom", "rimLight", "contraste", "nitidez", "desenfoqueFondo", "vineta", "grano"] {
                        if let Some(val) = obj.get(k).and_then(|v| v.as_f64()) { cur.insert(k.into(), serde_json::json!((val.clamp(0.0, 1.0) * 1000.0).round() / 1000.0)); }
                    }
                    if let Some(val) = obj.get("calidez").and_then(|v| v.as_f64()) { cur.insert("calidez".into(), serde_json::json!((val.clamp(-1.0, 1.0) * 1000.0).round() / 1000.0)); }
                    esc["visual"] = serde_json::Value::Object(cur);
                }
            }
            if let Ok(out) = serde_json::to_string_pretty(&esc) {
                if std::fs::write(&fp, out.as_bytes()).is_ok() { tocados += 1; }
            }
        }
        Ok(tocados)
    }).await.map_err(|e| e.to_string())??;
    refrescar(&app);
    avisar(&app, "Aplicado a todos los fondos", &format!("Actualizadas {n} carpetas de escena"), 2200);
    Ok(serde_json::json!({ "ok": true, "actualizados": n }))
}

/// Acciones del Temporizador de sueño (Sleep Timer): pausar medios, apagar pantalla o suspender el PC.
#[tauri::command]
async fn sistema_dormir_accion(window: tauri::WebviewWindow, app: AppHandle, accion: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    match accion.as_str() {
        "pausar" => {
            #[cfg(windows)]
            {
                use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VK_MEDIA_STOP};
                unsafe {
                    keybd_event(VK_MEDIA_STOP.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
                    keybd_event(VK_MEDIA_STOP.0 as u8, 0, KEYEVENTF_KEYUP, 0);
                }
            }
            if let Some(w) = app.get_webview_window("wp") {
                let _ = w.eval("window.livelyPropertyListener&&window.livelyPropertyListener('modo','juego');");
            }
            avisar(&app, "Temporizador de sueño", "Reproducción y fondo pausados", 2400);
            Ok(())
        }
        "pantalla" => {
            avisar(&app, "Temporizador de sueño", "Apagando pantalla…", 1200);
            tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(std::time::Duration::from_millis(600));
                #[cfg(windows)]
                unsafe {
                    use windows::Win32::Foundation::{LPARAM, WPARAM};
                    use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, HWND_BROADCAST, SC_MONITORPOWER, WM_SYSCOMMAND};
                    let _ = PostMessageW(Some(HWND_BROADCAST), WM_SYSCOMMAND, WPARAM(SC_MONITORPOWER as usize), LPARAM(2));
                }
            });
            Ok(())
        }
        "suspender" => {
            avisar(&app, "Temporizador de sueño", "Suspendiendo equipo…", 1500);
            tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(std::time::Duration::from_millis(900));
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    let mut c = Command::new("rundll32.exe");
                    c.args(["powrprof.dll,SetSuspendState", "0,1,0"]).creation_flags(0x0800_0000);
                    let _ = c.spawn();
                }
            });
            Ok(())
        }
        _ => Err("acción de sueño desconocida".into()),
    }
}

/// Exporta todas las configuraciones JSON de Wallposelenia a un archivo `.zip` elegido por el usuario.
#[tauri::command]
async fn config_exportar_zip(app: AppHandle) -> Result<serde_json::Value, String> {
    let res: Result<Option<(String, u32)>, String> = tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let local = std::env::var("LOCALAPPDATA").map_err(|_| "sin %LOCALAPPDATA%")?;
            let flor_dir = Path::new(&local).join("FlorDeNoche");
            let ps = r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.IO.Compression.FileSystem
$d = New-Object System.Windows.Forms.SaveFileDialog
$d.Title = 'Guardar respaldo de Wallposelenia Studio'
$d.Filter = 'Respaldo Wallposelenia (*.zip)|*.zip'
$d.FileName = 'wallposelenia_respaldo_' + (Get-Date -Format 'yyyy-MM-dd') + '.zip'
if ($d.ShowDialog() -ne 'OK') { exit 0 }
$zip = $d.FileName
if (Test-Path $zip) { Remove-Item $zip -Force }
$files = @('biblioteca.json','juegos.json','musica.json','lectura.json','notas.json','favoritos.json','escenas.json','reglas.json','barra_tareas.json','temas_shell.json','widgets_temas.json','mando_media.json','mascota.json','snippets.json','rotacion.json')
$arch = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
$cnt = 0
foreach ($f in $files) {
  $p = Join-Path $env:FLOR_DIR $f
  if (Test-Path $p) { [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($arch, $p, $f) | Out-Null; $cnt++ }
}
$arch.Dispose()
Write-Output "$zip|$cnt"
"#;
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", ps])
                .env("FLOR_DIR", &flor_dir)
                .creation_flags(0x0800_0000);
            let o = c.output().map_err(|e| e.to_string())?;
            let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if s.is_empty() { return Ok(None); }
            let (ruta, cnt) = s.split_once('|').unwrap_or((&s, "0"));
            Ok(Some((ruta.to_string(), cnt.parse().unwrap_or(0))))
        }
        #[cfg(not(windows))]
        Err("solo en Windows".into())
    }).await.map_err(|e| e.to_string())?;
    let Some((ruta, cnt)) = res? else { return Ok(serde_json::json!({ "cancelado": true })); };
    avisar(&app, "Respaldo exportado", &format!("{cnt} archivos guardados en ZIP"), 2400);
    Ok(serde_json::json!({ "ok": true, "ruta": ruta, "archivos": cnt }))
}

/// Restaura configuraciones JSON desde un respaldo `.zip` de Wallposelenia (guardando copia de seguridad previa).
#[tauri::command]
async fn config_importar_zip(window: tauri::WebviewWindow, app: AppHandle) -> Result<serde_json::Value, String> {
    solo_desde(&window, &["studio"])?;
    let juegos_antes = juegos_ruta().and_then(|r| std::fs::read(r).ok());
    let res: Result<Option<u32>, String> = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let local = std::env::var("LOCALAPPDATA").map_err(|_| "sin %LOCALAPPDATA%")?;
            let flor_dir = Path::new(&local).join("FlorDeNoche");
            let ps = r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.IO.Compression.FileSystem
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Elegir respaldo .zip de Wallposelenia Studio'
$d.Filter = 'Respaldo Wallposelenia (*.zip)|*.zip'
if ($d.ShowDialog() -ne 'OK') { exit 0 }
$allow = @('biblioteca.json','juegos.json','musica.json','lectura.json','notas.json','favoritos.json','escenas.json','reglas.json','barra_tareas.json','temas_shell.json','widgets_temas.json','mando_media.json','mascota.json','snippets.json','rotacion.json')
$arch = [System.IO.Compression.ZipFile]::OpenRead($d.FileName)
$cnt = 0
foreach ($e in $arch.Entries) {
  if ($allow -contains $e.FullName) {
    $dst = Join-Path $env:FLOR_DIR $e.FullName
    if (Test-Path $dst) { Copy-Item $dst ($dst + '.antes-import') -Force }
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, $dst, $true)
    $cnt++
  }
}
$arch.Dispose()
Write-Output $cnt
"#;
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", ps])
                .env("FLOR_DIR", &flor_dir)
                .creation_flags(0x0800_0000);
            let o = c.output().map_err(|e| e.to_string())?;
            // Antes de mirar si salio bien: aunque la extraccion fallara a medias, juegos.json ya puede ser el ajeno.
            // Un respaldo ajeno trae rutas de .exe: cada juego importado pide permiso la primera vez que se lanza (juego_lanzar).
            if juegos_ruta().and_then(|r| std::fs::read(r).ok()) != juegos_antes {
                let _g = JUEGOS_LOCK.lock().unwrap();
                let mut doc = juegos_cargar();
                for j in doc["juegos"].as_array_mut().into_iter().flatten() { j["confirmar"] = serde_json::json!(true); }
                juegos_guardar_disco(&doc);
            }
            let s = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if s.is_empty() { return Ok(None); }
            Ok(Some(s.parse().unwrap_or(0)))
        }
        #[cfg(not(windows))]
        Err("solo en Windows".into())
    }).await.map_err(|e| e.to_string())?;
    let Some(cnt) = res? else { return Ok(serde_json::json!({ "cancelado": true })); };
    if let Some(st) = app.try_state::<TemasShellEstado>() {
        let nuevo_alm = temas_shell_cargar_disco();
        let tema_act = activo(app.clone());
        let (cfg_act, _) = nuevo_alm.resolver(tema_act.as_deref());
        *st.0.lock().unwrap() = nuevo_alm;
        let _ = aplicar_shell_cfg(&app, cfg_act, true, true).await;
    }
    if let Some(st) = app.try_state::<WidgetsRustEstado>() {
        *st.0.lock().unwrap() = widgets_rust_cargar_disco();
        sincronizar_widgets_capa(&app);
    }
    avisar(&app, "Respaldo restaurado", &format!("{cnt} archivos importados (copia previa guardada)"), 2600);
    Ok(serde_json::json!({ "ok": true, "archivos": cnt }))
}

/* ---------- Multi-monitor (-50 % RAM/GPU) + Gestión de Proyectos + Fondos desde Vídeo MP4/WebM/GIF (26-11-2026 — [Gemini — Gemini 4 Neon]) ---------- */

/// Pantallas en pixeles reales: x, y, ancho, alto, principal.
fn monitores_de(app: &AppHandle) -> Vec<(i32, i32, i32, i32, bool)> {
    let principal = app.primary_monitor().ok().flatten().map(|m| *m.position());
    app.available_monitors().unwrap_or_default().iter()
        .map(|m| (m.position().x, m.position().y, m.size().width as i32, m.size().height as i32, Some(*m.position()) == principal))
        .collect()
}

/// Sin pantallas.json el motor estira un solo lienzo sobre todos los monitores (fondo recien creado o instalado).
/// Esto es lo que se le sirve entonces: duplicar, que es lo que la interfaz da por puesto. `(x, y, ancho, alto, principal)`.
fn pantallas_por_defecto(monitores: &[(i32, i32, i32, i32, bool)]) -> Option<serde_json::Value> {
    if monitores.len() < 2 { return None; }
    let x = monitores.iter().map(|m| m.0).min()?;
    let y = monitores.iter().map(|m| m.1).min()?;
    let w = monitores.iter().map(|m| m.0 + m.2).max()? - x;
    let h = monitores.iter().map(|m| m.1 + m.3).max()? - y;
    let pantallas: Vec<_> = monitores.iter()
        .map(|&(x, y, w, h, principal)| serde_json::json!({ "x": x, "y": y, "w": w, "h": h, "principal": principal }))
        .collect();
    Some(serde_json::json!({ "modo": "duplicar", "escritorio": { "x": x, "y": y, "w": w, "h": h }, "pantallas": pantallas }))
}

#[tauri::command]
async fn pantallas_modo_leer() -> serde_json::Value {
    tauri::async_runtime::spawn_blocking(|| {
        let mut modo = "duplicar".to_string();
        let mut monitores = 1_usize;
        if let Ok(dd) = datos_dir() {
            let wp = dd.join("wallpapers");
            if let Ok(rd) = std::fs::read_dir(&wp) {
                for ent in rd.flatten() {
                    let pj = ent.path().join("pantallas.json");
                    if let Ok(s) = std::fs::read_to_string(&pj) {
                        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                            if let Some(m) = v.get("modo").and_then(|x| x.as_str()) { modo = m.to_string(); }
                            if let Some(a) = v.get("pantallas").and_then(|x| x.as_array()) { monitores = a.len().max(1); }
                            break;
                        }
                    }
                }
            }
        }
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CMONITORS};
            let n = unsafe { GetSystemMetrics(SM_CMONITORS) };
            if n > 0 { monitores = n as usize; }
        }
        serde_json::json!({ "modo": modo, "monitores": monitores })
    })
    .await
    .unwrap_or_else(|_| serde_json::json!({ "modo": "duplicar", "monitores": 1 }))
}

#[tauri::command]
async fn pantallas_modo_guardar(app: AppHandle, modo: String) -> Result<serde_json::Value, String> {
    if !matches!(modo.as_str(), "principal" | "duplicar" | "extender") {
        return Err("modo de pantallas no valido".into());
    }
    let base_json = pantallas_por_defecto(&monitores_de(&app));   // None con una sola pantalla: se conserva la medida guardada
    let m_c = modo.clone();
    let tocados: u32 = tauri::async_runtime::spawn_blocking(move || -> Result<u32, String> {
        let dd = datos_dir()?;
        let wp = dd.join("wallpapers");
        let mut n = 0_u32;
        if let Ok(rd) = std::fs::read_dir(&wp) {
            for ent in rd.flatten() {
                let dir = ent.path();
                if !dir.is_dir() || !dir.join("index.html").is_file() { continue; }
                let pj = dir.join("pantallas.json");
                let mut doc = if let Ok(s) = std::fs::read_to_string(&pj) {
                    serde_json::from_str::<serde_json::Value>(&s).ok().or_else(|| base_json.clone())
                } else {
                    base_json.clone()
                };
                if let Some(ref mut v) = doc {
                    v["modo"] = serde_json::json!(m_c);
                    // si la medida guardada no es la de ahora, el motor la descarta y estira un solo fondo entre las pantallas
                    if let Some(b) = &base_json { for k in ["escritorio", "pantallas"] { v[k] = b[k].clone(); } }
                    if let Ok(out) = serde_json::to_string_pretty(v) {
                        if std::fs::write(&pj, out.as_bytes()).is_ok() { n += 1; }
                    }
                }
            }
        }
        Ok(n)
    }).await.map_err(|e| e.to_string())??;
    refrescar(&app);
    let etq = match modo.as_str() { "principal" => "Solo monitor principal (-50 % RAM/GPU)", "extender" => "Extender en ambos", _ => "Duplicar en ambos" };
    avisar(&app, "Multi-monitor actualizado", etq, 2200);
    Ok(serde_json::json!({ "ok": true, "modo": modo, "actualizados": tocados }))
}

#[tauri::command]
fn proyecto_abrir_carpeta(nombre: String) -> Result<(), String> {
    if !es_hijo(&nombre) { return Err("nombre no valido".into()); }
    let p1 = proyectos_dir().ok().map(|d| d.join(&nombre)).filter(|p| p.is_dir());
    let p2 = datos_dir().ok().map(|d| d.join("wallpapers").join(&nombre)).filter(|p| p.is_dir());
    let target = p1.or(p2).ok_or("carpeta del proyecto no encontrada")?;
    #[cfg(windows)]
    { let _ = Command::new("explorer.exe").arg(&target).spawn(); }
    Ok(())
}

#[tauri::command]
async fn proyecto_renombrar(window: tauri::WebviewWindow, app: AppHandle, nombre: String, nuevo: String) -> Result<String, String> {
    solo_desde(&window, &["studio"])?;
    if !es_hijo(&nombre) || !nombre_valido(&nuevo) { return Err("nombre no valido (solo letras, números, - y _)".into()); }
    if nombre == nuevo { return Ok(nuevo); }
    let era_activo = activo(app.clone()).as_deref() == Some(nombre.as_str());
    let (n_c, nv_c) = (nombre.clone(), nuevo.clone());
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        if let Ok(pd) = proyectos_dir() {
            let a = pd.join(&n_c); let b = pd.join(&nv_c);
            if a.is_dir() {
                if b.exists() { return Err("Ya existe un proyecto con ese nombre".into()); }
                std::fs::rename(&a, &b).map_err(|e| e.to_string())?;
            }
        }
        if let Ok(dd) = datos_dir() {
            let a = dd.join("wallpapers").join(&n_c); let b = dd.join("wallpapers").join(&nv_c);
            if a.is_dir() && !b.exists() {
                let _ = std::fs::rename(&a, &b);
            }
        }
        Ok(())
    }).await.map_err(|e| e.to_string())??;
    if let Some(st) = app.try_state::<TemasShellEstado>() {
        let mut alm = st.0.lock().unwrap();
        if alm.renombrar(&nombre, &nuevo) {
            temas_shell_guardar_disco(&alm);
        }
    }
    if let Some(st) = app.try_state::<WidgetsRustEstado>() {
        let mut alm = st.0.lock().unwrap();
        if alm.renombrar(&nombre, &nuevo) {
            widgets_rust_guardar_disco(&alm);
        }
    }
    if era_activo {
        let _ = cambiar_fondo(app.clone(), nuevo.clone()).await;
    }
    avisar(&app, "Proyecto renombrado", &format!("{nombre} → {nuevo}"), 1800);
    Ok(nuevo)
}

#[tauri::command]
async fn proyecto_eliminar(window: tauri::WebviewWindow, app: AppHandle, nombre: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    if !es_hijo(&nombre) { return Err("nombre no valido".into()); }
    if activo(app.clone()).as_deref() == Some(nombre.as_str()) {
        return Err("No puedes eliminar el fondo que está puesto ahora mismo. Cambia a otro fondo primero.".into());
    }
    let n_c = nombre.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        if let Ok(pd) = proyectos_dir() {
            let a = pd.join(&n_c);
            if a.is_dir() { std::fs::remove_dir_all(&a).map_err(|e| e.to_string())?; }
        }
        if let Ok(dd) = datos_dir() {
            let a = dd.join("wallpapers").join(&n_c);
            if a.is_dir() { let _ = std::fs::remove_dir_all(&a); }
        }
        Ok(())
    }).await.map_err(|e| e.to_string())??;
    if let Some(st) = app.try_state::<TemasShellEstado>() {
        let mut alm = st.0.lock().unwrap();
        if alm.eliminar(&nombre) {
            temas_shell_guardar_disco(&alm);
        }
    }
    if let Some(st) = app.try_state::<WidgetsRustEstado>() {
        let mut alm = st.0.lock().unwrap();
        if alm.eliminar(&nombre) {
            widgets_rust_guardar_disco(&alm);
        }
    }
    avisar(&app, "Proyecto eliminado", &nombre, 1800);
    Ok(())
}

/// Crea un fondo animado en 1 clic desde cualquier vídeo .mp4/.webm/.mov o .gif (funciona en cualquier PC sin sidecar IA).
#[tauri::command]
async fn proyecto_crear_video(app: AppHandle, nombre: String) -> Result<serde_json::Value, String> {
    let limpio: String = nombre.trim().chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else if c == ' ' { '_' } else { '-' })
        .take(50).collect();
    if !nombre_valido(&limpio) { return Err("Escribe un nombre válido para el fondo (letras, números, guion)".into()); }
    let nom_c = limpio.clone();
    let res: Result<Option<PathBuf>, String> = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let ps = r#"
Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Elegir vídeo o GIF para fondo animado'
$d.Filter = 'Vídeos y GIF (*.mp4;*.webm;*.mov;*.gif)|*.mp4;*.webm;*.mov;*.gif'
if ($d.ShowDialog() -ne 'OK') { exit 0 }
Write-Output $d.FileName
"#;
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", ps]).creation_flags(0x0800_0000);
            let o = c.output().map_err(|e| e.to_string())?;
            let ruta = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if ruta.is_empty() { return Ok(None); }
            let src = PathBuf::from(&ruta);
            let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("mp4").to_ascii_lowercase();
            let proy = proyectos_dir()?.join(&nom_c);
            std::fs::create_dir_all(&proy).map_err(|e| e.to_string())?;
            let media_nom = format!("fondo.{ext}");
            std::fs::copy(&src, proy.join(&media_nom)).map_err(|e| e.to_string())?;
            let es_gif = ext == "gif";
            let html = ligero::pagina(&media_nom);
            std::fs::write(proy.join("index.html"), html.as_bytes()).map_err(|e| e.to_string())?;
            std::fs::write(proy.join("video_bg.html"), b"1").map_err(|e| e.to_string())?;
            // Extraer miniatura.jpg con ffmpeg si existe
            if !es_gif {
                let mut ff = Command::new("ffmpeg");
                ff.args(["-y", "-ss", "00:00:01", "-i"]).arg(proy.join(&media_nom))
                    .args(["-vframes", "1", "-vf", "scale=480:-1", "-q:v", "4"]).arg(proy.join("miniatura.jpg"))
                    .creation_flags(0x0800_0000);
                let _ = ff.status();
            }
            let dest = instalar(&proy)?;
            Ok(Some(dest))
        }
        #[cfg(not(windows))]
        Err("solo en Windows".into())
    }).await.map_err(|e| e.to_string())?;
    let Some(dest) = res? else { return Ok(serde_json::json!({ "cancelado": true })); };
    *app.state::<Cfg>().raiz.lock().unwrap() = Some(dest.canonicalize().map_err(|e| e.to_string())?);
    refrescar(&app);
    actualizar_tema_ventanas(&app);
    avisar(&app, "Fondo de vídeo creado", &limpio, 2200);
    Ok(serde_json::json!({ "ok": true, "nombre": limpio }))
}

fn main() {
    std::panic::set_hook(Box::new(|info| {
        if let Some(p) = flor("ultimo_crash.log") {
            let loc = info.location().map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column())).unwrap_or_default();
            let msg = format!("[{}] v{} PANIC en {loc}: {info}\n", ahora_ms(), env!("CARGO_PKG_VERSION"));
            let _ = std::fs::write(p, msg.as_bytes());
        }
    }));
    // Con windows_subsystem="windows" no hay consola propia: se engancha la del padre (si la hay) para ver mensajes.
    #[cfg(windows)]
    unsafe {
        let _ = windows::Win32::System::Console::AttachConsole(windows::Win32::System::Console::ATTACH_PARENT_PROCESS);
    }
    let args: Vec<String> = std::env::args().collect();
    // Prueba aislada: solo el cristal, sin tocar ajustes, fondo ni TranslucentTB. `prueba-cristal <efecto> <segundos>`
    #[cfg(feature = "prueba")]
    if args.get(1).is_some_and(|a| a == "prueba-cristal") {
        let cfg = BarraTareasCfg { modo: "transparente".into(), flotante: false, cristal: args[2].clone(), ..barra_tareas_cargar_disco() };
        let seg: u64 = args[3].parse().unwrap();
        tauri::Builder::default()
            .manage(Cfg { ventana: true, raiz: Mutex::new(Some(carpeta_de(&[]).unwrap())) })
            .manage(BarraTareasEstado(Mutex::new(cfg)))
            .invoke_handler(tauri::generate_handler![cristal::cristal_fondo])
            .setup(move |app| {
                cristal::vigilar(app.handle().clone());
                std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(seg)); std::process::exit(0); });
                Ok(())
            })
            .run(tauri::generate_context!()).unwrap();
        return;
    }
    // `prueba-barra <segundos> <opacidad>`: la barra de arriba sola, con datos de verdad, sin tocar ajustes ni el fondo
    #[cfg(feature = "prueba")]
    if args.get(1).is_some_and(|a| a == "prueba-barra") {
        let cfg = BarraTareasCfg { barra_pos: "arriba".into(), barra_encima: args.get(4).is_some_and(|a| a == "encima"), barra_opacidad: args[3].parse().unwrap(), ..barra_tareas_cargar_disco() };
        let seg: u64 = args[2].parse().unwrap();
        tauri::Builder::default()
            .manage(Cfg { ventana: true, raiz: Mutex::new(Some(carpeta_de(&[]).unwrap())) })
            .manage(BarraTareasEstado(Mutex::new(cfg)))
            .manage(Control { pausa: AtomicBool::new(false), ahorro: AtomicBool::new(false), cafeina: AtomicBool::new(false), dnd: AtomicBool::new(false), solo_fondo: AtomicBool::new(false) })
            .manage(Avisos { cola: Mutex::new(Vec::new()), hasta: std::sync::atomic::AtomicU64::new(0), historial: Mutex::new(Vec::new().into()) })
            .manage(JuegosActivos::default())
            .invoke_handler(tauri::generate_handler![barra_audio, apps, encendido, ventanas_abiertas, fondos, escenas_leer, notas_leer, equipo::equipo, brillo, cristal::cristal_fondo, barra_zonas, barra_apps, enfocar_ventana, medios, medios_tiempo, sonido, paleta_activa, estado_menu, barra_tareas_leer, sistema_actual])
            .register_asynchronous_uri_scheme_protocol("mini", |_ctx, req, resp| { let p = req.uri().path().to_string(); std::thread::spawn(move || resp.respond(miniatura(&p))); })
        .register_asynchronous_uri_scheme_protocol("prev", |ctx, req, resp| {
            let app = ctx.app_handle().clone();
            let path = req.uri().path().to_string();
            std::thread::spawn(move || resp.respond(prev_protocolo(&app, &path)));
        })
            .register_asynchronous_uri_scheme_protocol("cara", |_ctx, _req, resp| { std::thread::spawn(move || resp.respond(caratula(None))); })
            .register_asynchronous_uri_scheme_protocol("ico", |_ctx, req, resp| { let p = req.uri().path().to_string(); std::thread::spawn(move || resp.respond(icono(&p))); })
            .setup(move |app| {
                poner_barra(app.handle()); capturar_audio_wp(app.handle().clone()); let _ = crear_ventana_menu(app.handle(), false);
                #[cfg(windows)]
                vigilar_escritorio(app.handle().clone());   // así la prueba ve también el esconderse a pantalla completa
                std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(seg)); std::process::exit(0); });
                Ok(())
            })
            .run(tauri::generate_context!()).unwrap();
        return;
    }
    let orden = match args.get(1).map(String::as_str) {
        Some("preparar") => Some(preparar(&args)),
        Some("arranque") => Some(arranque(&args)),
        Some("avisar") => Some(avisar_cli(&args)),
        Some("instalar") => Some(args.get(2).ok_or("uso: flor_shell instalar <proyecto>".to_string()).and_then(|p| instalar(Path::new(p))).map(|_| ())),
        _ => None,
    };
    if let Some(r) = orden {
        if let Err(e) = r {
            eprintln!("flor_shell: {e}");
            std::process::exit(1);
        }
        return;
    }
    #[cfg(windows)]
    if ya_hay_otra() {
        return;
    }
    // Sin fondo activo (primera vez) no es un error: se abre el estudio para crear uno.
    let raiz = carpeta_de(&args).map_err(|e| eprintln!("flor_shell: {e}")).ok();
    let abrir_estudio_al_inicio = raiz.is_none() || args.iter().any(|a| a == "--estudio");
    let cfg = Cfg { ventana: args.iter().any(|a| a == "--ventana"), raiz: Mutex::new(raiz) };

    // 21-11: sin esto el WebView2 del fondo se dibuja en la grafica integrada (Intel UHD: ~78 % de 3D y tirones de 90-180 ms con dos monitores);
    // con el parametro va a la NVIDIA (~25 %, 30 fps clavados). Solo afecta a este proceso y a sus hijos, antes de crear la primera ventana.
    #[cfg(windows)]
    {
        let previo = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !previo.contains("force_high_performance_gpu") {
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", format!("{previo} --force_high_performance_gpu").trim());
        }
    }

    let tema_ini = temas_shell::tema_de_raiz(cfg.raiz.lock().unwrap().as_deref());
    let almacen_shell = temas_shell_cargar_disco();
    let (cfg_shell_ini, _) = almacen_shell.resolver(tema_ini.as_deref());
    poner_marca("sin_barra", !cfg_shell_ini.barra_activa);

    tauri::Builder::default()
        .manage(cfg)
        .manage(Ocupado(AtomicBool::new(false)))
        .manage(Control { pausa: AtomicBool::new(false), ahorro: AtomicBool::new(false), cafeina: AtomicBool::new(false),
                          dnd: AtomicBool::new(marca("no_molestar")), solo_fondo: AtomicBool::new(false) })
        .manage(Avisos { cola: Mutex::new(Vec::new()), hasta: std::sync::atomic::AtomicU64::new(0), historial: Mutex::new(historial_leer()) })
        .invoke_handler(tauri::generate_handler![barra_audio, proyectos, activo, procesar, poner_fondo,
            fondos, cambiar_fondo, apps, abrir_app, estado_menu, paleta_activa, control, cerrar_menu, sistema_actual, abrir_menu,
            avisos_pendientes, energia, buscar_web, ejecutar, sonido, brillo, medios, medios_tiempo, barra_zonas, barra_apps, historial, borrar_historial,
            portapapeles, borrar_portapapeles, pegar, encendido, ajustes, escena_anim, paleta_herramienta, paleta_auto_leer, paleta_auto_guardar, abrir_carpeta_export,
            barra_tareas_leer, barra_tareas_guardar, barra_tareas_parche, barra_tareas_aplicar_todos, barra_tareas_restablecer_tema,
            widgets_rust_catalogo, widgets_rust_leer, widgets_rust_guardar, widgets_rust_crear_usuario, widgets_rust_borrar_usuario, widgets_rust_importar, widgets_rust_abrir_carpeta, widgets_rust_datos,
            capturar_pantalla, captura_info, captura_cerrar, captura_recortar, captura_copiar_color, captura_ocr, capturas_recientes, captura_accion, ventanas_abiertas, enfocar_ventana,
            audio_sesiones, audio_sesion_poner, abrir_ajustes_win, controles_estado,
            biblioteca_leer, biblioteca_elegir_carpeta, biblioteca_quitar_carpeta, biblioteca_progreso, biblioteca_serie_estado, biblioteca_abrir_externo, biblioteca_serie_portada,
            juegos_leer, juegos_cfg, juego_elegir_exe, juegos_escanear_carpeta, juego_guardar, juego_borrar, juego_elegir_portada, juego_lanzar,
            grabacion_estado, grabacion_iniciar, grabacion_detener, video_elegir_archivo, video_recortar,
            mando_led, mando_raton, mando_media_leer, mando_media_guardar, reglas_leer, reglas_guardar,
            inicio_windows_leer, inicio_windows_toggle, limpieza_escanear, limpieza_ejecutar, red_diagnostico,
            oss_ytdlp, oss_rembg, oss_exif, oss_extraer_audio, oss_pdf_elegir, oss_pdf_accion, oss_carpeta_elegir, oss_descargas, oss_duplicados, oss_papelera,
            winget_actualizaciones, winget_actualizar,
            lectura_leer, lectura_anadir_archivo, lectura_anadir_carpeta, lectura_progreso, lectura_quitar,
            musica_leer, musica_anadir_carpeta, musica_quitar_carpeta,
            oss_elegir_cualquier_archivo, oss_hash_archivo, oss_renombrar, oss_qr,
            oss_apps_estado, oss_instalar_winget, salud_dependencias, biblioteca_cargar_subtitulo, android_accion,
            biblioteca_autodetectar, biblioteca_buscar_global, biblioteca_auto_portadas, biblioteca_soltar_ruta, oss_yt_buscar, oss_yt_bajar_biblioteca, oss_yt_cancelar,
            energia_plan_leer, energia_plan_poner, proceso_cerrar,
            fondo_preview_vivo, motor_rendimiento_leer, limpiar_respaldos_flor,
            rotacion_leer, rotacion_guardar, fondo_siguiente, escena_aplicar_todos, sistema_dormir_accion, config_exportar_zip, config_importar_zip,
            abrir_miniapp, app_inicial,
            pantallas_modo_leer, pantallas_modo_guardar, proyecto_abrir_carpeta, proyecto_renombrar, proyecto_eliminar, proyecto_crear_video, ligero::fondo_ligero, cristal::cristal_fondo, equipo::equipo,
            abrir_carpeta_ruta, ventanas_detalle, ventana_ajustar, sistema_monitor, snippets_leer, snippets_guardar, snippet_copiar, imagen_convertir, modo_escritorio,
            seccion_inicial, studio_listo, recordar_imagen, elegir_imagen, proyectos_info, ronova_charla, mascota_cfg_leer, mascota_cfg_guardar, mascota_zonas, mascota_area, mascota_mover,
            notas_leer, nota_anadir, nota_marcar, nota_borrar, favoritos_leer, favoritos_guardar, abrir_en, escenas_leer, escenas_guardar, colocar_ventana,
            actualizacion_buscar, actualizacion_instalar, modo_publico, cancelar_procesar])
        .manage(Inicio(Mutex::new("inicio".into())))
        .manage(SidecarPid::default())
        .manage(ligero::Ligero::default())
        .manage(AppPendiente(Mutex::new(None)))
        .manage(Elegida(Mutex::new(None)))
        .manage(MascotaEstado::default())
        .manage(TemasShellEstado(Mutex::new(almacen_shell)))
        .manage(WidgetsRustEstado(Mutex::new(widgets_rust_cargar_disco())))
        .manage(BarraTareasEstado(Mutex::new(cfg_shell_ini)))
        .manage(CapturaCache(Mutex::new(None)))
        .manage(JuegosActivos::default())
        .manage(GrabadorEstado::default())
        .manage(YtDescargaEstado::default())
        .manage(MandoMediaEstado(Mutex::new(mando_media_cargar_disco())))
        .manage(Porta(Mutex::new(Vec::new())))
        .register_uri_scheme_protocol("clip", |ctx, req| clip_png(ctx.app_handle(), req.uri().path()))
        .register_uri_scheme_protocol("cap", |ctx, req| cap_protocolo(ctx.app_handle(), req.uri().path()))
        .register_asynchronous_uri_scheme_protocol("vid", |_ctx, req, resp| {
            std::thread::spawn(move || resp.respond(vid_protocolo(&req)));
        })
        .register_asynchronous_uri_scheme_protocol("graba", |ctx, req, resp| {
            let (app, ventana) = (ctx.app_handle().clone(), ctx.webview_label().to_string());
            std::thread::spawn(move || resp.respond(ligero::responder(&app, &ventana, &req)));
        })
        .register_asynchronous_uri_scheme_protocol("mini", |_ctx, req, resp| { let p = req.uri().path().to_string(); std::thread::spawn(move || resp.respond(miniatura(&p))); })
        .register_asynchronous_uri_scheme_protocol("prev", |ctx, req, resp| {
            let app = ctx.app_handle().clone();
            let path = req.uri().path().to_string();
            std::thread::spawn(move || resp.respond(prev_protocolo(&app, &path)));
        })
        .register_uri_scheme_protocol("vista", |ctx, _req| vista_imagen(ctx.app_handle()))
        .register_uri_scheme_protocol("etq", |ctx, req| etiquetas(ctx.app_handle(), &req))
        .register_asynchronous_uri_scheme_protocol("cara", |_ctx, req, resp| {
            let origen = req.headers().get("origin").and_then(|v| v.to_str().ok()).map(String::from);
            std::thread::spawn(move || resp.respond(caratula(origen.as_deref())));
        })
        // asincrono: pedir ~40 iconos a la vez por COM no debe frenar el hilo principal
        .register_asynchronous_uri_scheme_protocol("ico", |_ctx, req, resp| {
            let p = req.uri().path().to_string();
            std::thread::spawn(move || resp.respond(icono(&p)));
        })
        // asíncrono: las texturas 4K del fondo se leen en paralelo fuera del hilo UI para arrancar mucho más rápido
        .register_asynchronous_uri_scheme_protocol("flor", |ctx, req, resp| {
            let raiz = ctx.app_handle().state::<Cfg>().raiz.lock().unwrap().clone();
            let path = req.uri().path().to_string();
            match raiz {
                Some(r) => {
                    if path == "/__tema.json" {
                        let nombre = r.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
                        let pal: serde_json::Value = std::fs::read_to_string(r.join("datos").join("paleta.json"))
                            .ok()
                            .and_then(|s| serde_json::from_str(&s).ok())
                            .unwrap_or(serde_json::Value::Null);
                        let body = serde_json::json!({ "nombre": nombre, "paleta": pal }).to_string();
                        resp.respond(
                            Response::builder()
                                .header("Content-Type", "application/json")
                                .header("Cache-Control", "no-store")
                                .body(body.into_bytes())
                                .unwrap(),
                        );
                        return;
                    }
                    if path == "/pantallas.json" && !r.join("pantallas.json").exists() {
                        if let Some(j) = pantallas_por_defecto(&monitores_de(ctx.app_handle())) {
                            resp.respond(Response::builder().header("Content-Type", "application/json").body(j.to_string().into_bytes()).unwrap());
                            return;
                        }
                    }
                    std::thread::spawn(move || resp.respond(servir(&r, &path)));
                }
                None => resp.respond(Response::builder().status(404).body(Vec::new()).unwrap()),
            }
        })
        .setup(move |app| {
            if let Ok(home) = std::env::var("USERPROFILE") { mudar_carpetas_viejas(std::path::Path::new(&home)); }
            let h = app.handle().clone();
            vigilante::iniciar(move |t| avisar(&h, "Wallposelenia se está cargando", t, 9000));
            let menu = Menu::with_items(app, &[
                &MenuItem::with_id(app, "menu", "Menú (Win+Alt+Espacio)", true, None::<&str>)?,
                &MenuItem::with_id(app, "solo_fondo", "Solo fondo — ocultar widgets (Win+Alt+H)", true, None::<&str>)?,
                &MenuItem::with_id(app, "barra", "Barra superior (poner/quitar)", true, None::<&str>)?,
                &MenuItem::with_id(app, "mascota", "Asistente Luma en escritorio (mostrar/ocultar)", true, None::<&str>)?,
                &MenuItem::with_id(app, "estudio", "Abrir el Studio", true, None::<&str>)?,
                &MenuItem::with_id(app, "crear", "Crear un fondo…", true, None::<&str>)?,
                &MenuItem::with_id(app, "ajustes", "Widgets del fondo", true, None::<&str>)?,
                &MenuItem::with_id(app, "animacion", "Animación y efectos", true, None::<&str>)?,
                &MenuItem::with_id(app, "paleta", "Paleta y Vivaldi", true, None::<&str>)?,
                &MenuItem::with_id(app, "biblioteca", "Biblioteca (Anime y vídeos)", true, None::<&str>)?,
                &MenuItem::with_id(app, "herramientas", "Herramientas y barra de tareas", true, None::<&str>)?,
                &MenuItem::with_id(app, "mando_media", "Mando multimedia (activar/desactivar)", true, None::<&str>)?,
                &MenuItem::with_id(app, "captura_region", "Capturar región", true, None::<&str>)?,
                &MenuItem::with_id(app, "etiquetas", "Etiquetar regiones", etq_raiz().is_some(), None::<&str>)?, // solo con carpeta de entrenamiento
                &MenuItem::with_id(app, "poner", "Poner wallpaper", true, None::<&str>)?,
                &MenuItem::with_id(app, "quitar", "Quitar wallpaper", true, None::<&str>)?,
                &MenuItem::with_id(app, "salir", "Salir", true, None::<&str>)?,
            ])?;
            TrayIconBuilder::new()
                .icon(Image::from_bytes(include_bytes!("../icons/icon.png"))?)
                .tooltip("Wallposelenia Studio")
                .menu(&menu)
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "menu" => alternar_menu(app),
                    "solo_fondo" => alternar_solo_fondo(app),
                    "barra" => { alternar_barra(app); }
                    "mascota" => alternar_mascota(app),
                    "estudio" => abrir_studio(app, "inicio"),
                    "crear" => abrir_studio(app, "crear"),
                    "ajustes" => abrir_studio(app, "widgets"),
                    "animacion" => abrir_studio(app, "animacion"),
                    "etiquetas" => abrir_studio(app, "etiquetar"),
                    "paleta" => abrir_studio(app, "paleta"),
                    "biblioteca" => abrir_studio(app, "biblioteca"),
                    "herramientas" => abrir_studio(app, "herramientas"),
                    "mando_media" => {
                        let (on, combo, osd) = {
                            let est = app.state::<MandoMediaEstado>();
                            let mut g = est.0.lock().unwrap();
                            g.multimedia = !g.multimedia;
                            mando_media_guardar_disco(&g);
                            (g.multimedia, g.combo_seguro, g.osd)
                        };
                        if osd {
                            let t = if on { "Mando multimedia activo" } else { "Mando multimedia apagado" };
                            let s = if on && combo { "Mantén Share/Back + botón" } else if on { "Modo Sofá directo · global" } else { "" };
                            avisar(app, t, s, 1600);
                        }
                    }
                    "captura_region" => {
                        let a = app.clone();
                        tauri::async_runtime::spawn(async move { let _ = capturar_pantalla(a, "region".into(), None).await; });
                    }
                    "poner" => { poner(app); }
                    "quitar" => {
                        if let Some(w) = app.get_webview_window("wp") {
                            let _ = w.close();
                        }
                    }
                    "salir" => {
                        #[cfg(windows)]
                        barra_tareas_restaurar_normal();
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;
            poner(app.handle());
            #[cfg(windows)]
            if !app.state::<Cfg>().ventana {
                vigilar_escritorio(app.handle().clone());
                enviar_cursor(app.handle().clone());
                enviar_estado_wp(app.handle().clone());
                capturar_audio_wp(app.handle().clone());
            }
            #[cfg(windows)]
            {
                atajo_menu(app.handle().clone());
                precalentar_menu(app.handle().clone());
                precalentar_studio(app.handle().clone());
                vigilar_portapapeles(app.handle().clone());
                vigilar_barra_tareas(app.handle().clone());
                cristal::vigilar(app.handle().clone());
                vigilar_reglas(app.handle().clone());
                vigilar_mando_multimedia(app.handle().clone());
                vigilar_rotacion(app.handle().clone());
            }
            if !app.state::<Cfg>().ventana && !barra_apagada() {
                poner_barra(app.handle());
            }
            sincronizar_widgets_capa(app.handle());
            mascota_vigila(app.handle().clone());
            notas_vigila(app.handle().clone());
            mascota_aplica(app.handle(), &mascota_cfg());
            if abrir_estudio_al_inicio {
                abrir_studio(app.handle(), "inicio");
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al iniciar flor_shell")
        .run(|_app, ev| {
            // Quitar el wallpaper cierra la ventana, pero la bandeja sigue viva.
            if let RunEvent::ExitRequested { api, code, .. } = ev {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}

/// Con ventanas ocultas propias reproduce el escritorio anterior a 24H2, que este PC no tiene.
#[cfg(all(test, windows))]
mod pruebas {
    use windows::{core::{w, PCWSTR}, Win32::{Foundation::*, UI::WindowsAndMessaging::*}};

    unsafe extern "system" fn nada(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT { DefWindowProcW(h, m, w, l) }

    #[test]
    fn miniatura_vieja_se_olvida() {
        let d = std::env::temp_dir().join(format!("flor_olvida_{}", std::process::id()));
        let (p, q) = (d.join("proyecto"), d.join("destino"));
        std::fs::create_dir_all(&p).unwrap();
        std::fs::create_dir_all(&q).unwrap();
        let m = q.join("miniatura.jpg");
        std::fs::write(&m, b"vieja").unwrap();
        super::olvidar_miniatura(&p, &q);
        assert!(m.exists());                                   // sin imagen de origen no se podria rehacer
        std::fs::write(p.join("original_hd.png"), b"x").unwrap();
        std::fs::write(p.join("miniatura.jpg"), b"suya").unwrap();
        super::olvidar_miniatura(&p, &q);
        assert!(m.exists());                                   // el proyecto trae la suya
        std::fs::remove_file(p.join("miniatura.jpg")).unwrap();
        super::olvidar_miniatura(&p, &q);
        assert!(!m.exists());
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn miniatura_se_hace_una_vez() {
        use {super::leer_miniatura, std::path::Path};
        let d = std::env::temp_dir().join(format!("flor_mini_{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        assert!(leer_miniatura(&d).is_none());                                   // sin imagen de origen no hay nada que hacer
        std::fs::write(d.join("original.jpg"), b"rota").unwrap();
        assert!(leer_miniatura(&d).is_none() && !d.join("miniatura.tmp.jpg").exists());
        std::fs::remove_file(d.join("original.jpg")).unwrap();
        std::fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("icons").join("icon.png"), d.join("original_hd.png")).unwrap();
        let hilos: Vec<_> = (0..3).map(|_| { let d = d.clone(); std::thread::spawn(move || leer_miniatura(&d)) }).collect();   // menu, barra y Studio
        let v: Vec<_> = hilos.into_iter().map(|h| h.join().unwrap().unwrap()).collect();
        assert!(v[0].starts_with(&[0xFF, 0xD8]) && v[0] == v[1] && v[1] == v[2]);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn ventanas_lado_a_lado_tapan() {
        use super::{cubierto, monitores_tapados};
        let m = [0, 0, 1920, 1032];
        assert!(cubierto(m, &[[-7, 0, 967, 1039], [953, 0, 1927, 1039]]), "dos mitades");
        assert!(!cubierto(m, &[[-7, 0, 967, 1039]]), "solo media pantalla");
        assert!(!cubierto(m, &[[0, 0, 955, 1032], [965, 0, 1920, 1032]]), "hueco de 10 px en medio");
        assert!(!cubierto(m, &[[25, 25, 1895, 1007]]), "ventana flotante con el fondo asomando por los bordes");
        assert!(cubierto(m, &[[0, 0, 960, 1032], [960, 0, 1920, 500], [960, 500, 1920, 1032]]), "media y dos cuartos");
        assert!(cubierto([-1920, 0, 0, 1032], &[[-1920, 0, 0, 1080]]), "monitor a la izquierda del principal");
        assert!(!cubierto(m, &[]), "escritorio vacio");
        #[cfg(windows)]
        {
            let t = std::time::Instant::now();
            let mut v = Vec::new();
            for _ in 0..200 { v = monitores_tapados(); }
            println!("tapados ahora {v:?}; {:.3} ms por mirada", t.elapsed().as_secs_f64() * 5.0);
        }
    }

    #[test]
    fn pantallas_sin_json() {
        assert!(super::pantallas_por_defecto(&[(0, 0, 1920, 1080, true)]).is_none());
        // segundo monitor a la izquierda: el escritorio empieza en x negativa
        let j = super::pantallas_por_defecto(&[(0, 0, 1920, 1080, true), (-1920, 0, 1920, 1080, false)]).unwrap();
        assert_eq!(j["escritorio"], serde_json::json!({ "x": -1920, "y": 0, "w": 3840, "h": 1080 }));
        assert_eq!(j["modo"], "duplicar");
        assert_eq!(j["pantallas"][1]["principal"], false);
    }

    #[test]
    fn strip_jsonc_y_colores_vscode() {
        let crudo = "{\n  // comentario linea\n  \"files.exclude\": { \"**/*.pyc\": true, }, /* bloque */\n  \"editor.fontSize\": 14, // inline\n}\n";
        let limpio = super::strip_jsonc_rust(crudo);
        let parsed: serde_json::Value = serde_json::from_str(&limpio).expect("debe parsear JSONC de VS Code");
        assert_eq!(parsed["files.exclude"]["**/*.pyc"], true);
        assert_eq!(parsed["editor.fontSize"], 14);

        let pal = serde_json::json!({
            "fondo": "#10141f", "oscuro": "#0a0d14", "claro": "#f2f4f8",
            "acento": "#80acef", "acento2": "#d283d3"
        });
        let cols = super::vscode_colores_rust(&pal);
        assert_eq!(cols["editor.background"], "#0a0d14");
        assert_eq!(cols["sideBar.background"], "#10141f");
        assert_eq!(cols["focusBorder"], "#80acef");
        assert_eq!(cols["badge.background"], "#d283d3");
        assert!(cols.as_object().unwrap().len() >= 38);
    }

    #[test]
    fn workerw_del_fondo_en_los_dos_escritorios() {
        unsafe {
            for clase in [w!("WorkerW"), w!("SHELLDLL_DefView")] {
                RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(nada), lpszClassName: clase, ..Default::default() });
            }
            let crear = |clase: PCWSTR, padre: Option<HWND>| {
                let estilo = if padre.is_some() { WS_CHILD } else { WS_POPUP };
                CreateWindowExW(Default::default(), clase, None, estilo, 0, 0, 1, 1, padre, None, None, None).unwrap()
            };
            let progman = crear(w!("STATIC"), None);
            // Antes de 24H2: iconos en un WorkerW suelto, el fondo es el WorkerW de debajo (creado antes).
            let fondo = crear(w!("WorkerW"), None);
            let iconos = crear(w!("WorkerW"), None);
            crear(w!("SHELLDLL_DefView"), Some(iconos));
            assert_eq!(super::workerw_del_fondo(progman), Some(fondo));
            // 24H2+: manda el WorkerW hijo de Progman.
            let hijo = crear(w!("WorkerW"), Some(progman));
            assert_eq!(super::workerw_del_fondo(progman), Some(hijo));
        }
    }
}
