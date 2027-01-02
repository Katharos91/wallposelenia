// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! La barra «siempre encima» reserva su franja como la barra de tareas (AppBar): las ventanas maximizadas empiezan
//! debajo, así que ni ellas la tapan ni ella tapa a nadie. Con un vídeo o un juego a pantalla completa se esconde.
//! (01-01-2027 — [Claude])
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    UI::{Shell::*, WindowsAndMessaging::*},
};

/// Mensaje que Windows manda a la ventana reservada; solo hace falta para registrarla.
// shortcut: no se atiende ABN_POSCHANGED; si otra barra de escritorio se mueve al mismo borde, reabrir la nuestra.
const AVISO: u32 = WM_APP + 41;
const SUBCLASE: usize = 2;

/// Grosor visible de la barra en cada borde, en px lógicos (las medidas de `geom_barra`).
pub fn grosor(borde: &str) -> f64 {
    match borde { "abajo" => 56.0, "izquierda" | "derecha" => 62.0, _ => 52.0 }
}

fn datos(h: HWND) -> APPBARDATA {
    APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, hWnd: h, uCallbackMessage: AVISO, ..Default::default() }
}

fn monitor(h: HWND) -> Option<RECT> {
    let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe { GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi).as_bool().then_some(mi.rcMonitor) }
}

/// Franja de `g` px contada desde el lado `borde` de `r`.
fn franja(r: RECT, borde: &str, g: i32) -> RECT {
    match borde {
        "abajo" => RECT { top: r.bottom - g, ..r },
        "izquierda" => RECT { right: r.left + g, ..r },
        "derecha" => RECT { left: r.right - g, ..r },
        _ => RECT { bottom: r.top + g, ..r },
    }
}

/// Dos coordenadas de pantalla en el dato que Windows guarda con la subclase.
fn junta(x: i32, y: i32) -> usize { (x as u32 as u64 | (y as u32 as u64) << 32) as usize }
fn separa(d: usize) -> (i32, i32) { (d as u64 as u32 as i32, (d as u64 >> 32) as u32 as i32) }

/// Reserva la franja en el monitor de `h` y deja la ventana fija en `en` (corrida si ese borde ya lo ocupaba otra barra).
/// Se suelta sola al destruirse la ventana. Llamar desde el hilo de la ventana.
pub fn reservar(h: HWND, borde: &str, g: i32, en: (i32, i32)) -> bool {
    let Some(m) = monitor(h) else { return false };
    let pedida = franja(m, borde, g);
    let mut d = datos(h);
    d.uEdge = match borde { "abajo" => ABE_BOTTOM, "izquierda" => ABE_LEFT, "derecha" => ABE_RIGHT, _ => ABE_TOP };
    d.rc = pedida;
    let sitio = |r: RECT| (en.0 + r.left - pedida.left, en.1 + r.top - pedida.top);
    unsafe {
        if SHAppBarMessage(ABM_NEW, &mut d) == 0 { return false; }
        SHAppBarMessage(ABM_QUERYPOS, &mut d);
        d.rc = franja(d.rc, borde, g);   // QUERYPOS solo mueve el lado del borde: el grosor se vuelve a poner
        // antes de apartar la franja: al hacerlo Windows empuja fuera a las ventanas que la pisan, la barra incluida
        let (x, y) = sitio(d.rc);
        if !SetWindowSubclass(h, Some(fija), SUBCLASE, junta(x, y)).as_bool() {
            SHAppBarMessage(ABM_REMOVE, &mut d);   // sin subclase nadie la soltaría
            return false;
        }
        SHAppBarMessage(ABM_SETPOS, &mut d);
        let (x, y) = sitio(d.rc);                  // SETPOS también puede correr la franja
        let _ = SetWindowSubclass(h, Some(fija), SUBCLASE, junta(x, y));
        let _ = SetWindowPos(h, None, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }
    true
}

unsafe extern "system" fn fija(h: HWND, m: u32, w: WPARAM, l: LPARAM, id: usize, sitio: usize) -> LRESULT {
    unsafe {
        if m == WM_WINDOWPOSCHANGING {
            let p = &mut *(l.0 as *mut WINDOWPOS);
            if p.flags.0 & SWP_NOMOVE.0 == 0 { (p.x, p.y) = separa(sitio); }
        } else if m == WM_NCDESTROY {
            SHAppBarMessage(ABM_REMOVE, &mut datos(h));
            let _ = RemoveWindowSubclass(h, Some(fija), id);
        }
        DefSubclassProc(h, m, w, l)
    }
}

/// ¿La ventana activa cubre entero el monitor de `barra`? Con la franja reservada, una maximizada no lo hace.
pub fn pantalla_completa(barra: HWND) -> bool {
    unsafe {
        let h = GetForegroundWindow();
        if h.0.is_null() || IsIconic(h).as_bool() { return false; }
        let mut pid = 0;
        GetWindowThreadProcessId(h, Some(&mut pid));
        if pid == std::process::id() { return false; }   // el menú, la captura o la propia barra no son «pantalla completa»
        let mut clase = [0u16; 64];
        let n = GetClassNameW(h, &mut clase).max(0) as usize;
        if matches!(String::from_utf16_lossy(&clase[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") { return false; }
        if MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST) != MonitorFromWindow(barra, MONITOR_DEFAULTTONEAREST) { return false; }
        let (Some(m), mut r) = (monitor(h), RECT::default()) else { return false };
        GetWindowRect(h, &mut r).is_ok() && r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn coordenadas_en_un_solo_dato() {
        for p in [(0, 0), (10, 5), (-1920, 1068), (3840, -40)] { assert_eq!(separa(junta(p.0, p.1)), p); }
    }

    #[test]
    fn franja_de_cada_borde() {
        let r = RECT { left: 0, top: 0, right: 1920, bottom: 1080 };
        assert_eq!(franja(r, "arriba", 52), RECT { bottom: 52, ..r });
        assert_eq!(franja(r, "abajo", 56), RECT { top: 1024, ..r });
        assert_eq!(franja(r, "izquierda", 62), RECT { right: 62, ..r });
        assert_eq!(franja(r, "derecha", 62), RECT { left: 1858, ..r });
    }

    /// De verdad contra Windows: reservar baja el área útil y cerrar la ventana la devuelve.
    #[test]
    fn reserva_y_suelta_en_el_escritorio() {
        if std::env::var_os("CI").is_some() { return; }   // el runner no tiene escritorio que reservar
        let area = || {
            std::thread::sleep(std::time::Duration::from_millis(700));
            let mut r = RECT::default();
            unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, Some((&raw mut r).cast()), Default::default()).unwrap() };
            r
        };
        unsafe {
            // como la app: sin esto Windows traduce las medidas por el zoom de pantalla
            use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let antes = area();
            let h = CreateWindowExW(Default::default(), windows::core::w!("STATIC"), None, WS_POPUP, 0, 0, 10, 10, None, None, None, None).unwrap();
            let puesta = reservar(h, "arriba", 60, (0, 0));
            let con = area();
            // la ventana se queda donde se le dijo aunque Windows u otro intente moverla
            let _ = SetWindowPos(h, None, 40, 90, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
            let mut r = RECT::default();
            GetWindowRect(h, &mut r).unwrap();
            DestroyWindow(h).unwrap();
            let despues = area();
            assert!(puesta, "Windows no aceptó la barra");
            assert_eq!((r.left, r.top), (0, 0), "la barra se movió: {r:?}");
            println!("antes {antes:?} con {con:?} despues {despues:?}");
            assert_eq!(con.top, antes.top + 60, "{antes:?} {con:?}");
            assert_eq!(despues, antes);
        }
    }
}
