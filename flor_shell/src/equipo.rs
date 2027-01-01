// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Estado del equipo para el panel de la barra de arriba: gráfica (NVML, viene con el controlador de NVIDIA), memoria, disco y red.
//! Nada de esto pide permisos de administrador; la temperatura del procesador sí los pediría, por eso no está. (27-12-2026 — [Claude])
// shortcut: solo la primera gráfica NVIDIA; sin ella el panel no la enseña. Si hace falta AMD o Intel, usar los contadores «GPU Engine».
use std::{ffi::c_void, sync::{Mutex, OnceLock}, time::Instant};
use windows::{core::{s, w, PCSTR}, Win32::{Foundation::HMODULE, NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp}, System::{LibraryLoader::*, SystemInformation::*}}};

type Dev = *mut c_void;
#[derive(Clone, Copy)]
struct Nvml {
    abrir: unsafe extern "C" fn() -> i32,
    cerrar: unsafe extern "C" fn() -> i32,
    dame: unsafe extern "C" fn(u32, *mut Dev) -> i32,
    nombre: unsafe extern "C" fn(Dev, *mut u8, u32) -> i32,
    temp: unsafe extern "C" fn(Dev, i32, *mut u32) -> i32,
    uso: unsafe extern "C" fn(Dev, *mut [u32; 2]) -> i32,      // [gráfica %, memoria %]
    memoria: unsafe extern "C" fn(Dev, *mut [u64; 3]) -> i32,  // [total, libre, usada] en bytes
    vatios: unsafe extern "C" fn(Dev, *mut u32) -> i32,        // milivatios
}
fn nvml() -> Option<Nvml> {
    static N: OnceLock<Option<Nvml>> = OnceLock::new();
    *N.get_or_init(|| unsafe {
        let h: HMODULE = LoadLibraryExW(w!("nvml.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?;
        // SAFETY: cada firma es la de nvml.h; una función que falte deja sin gráfica en vez de llamar a la nada
        unsafe fn f<T: Copy>(h: HMODULE, n: PCSTR) -> Option<T> { GetProcAddress(h, n).map(|p| std::mem::transmute_copy(&p)) }
        Some(Nvml { abrir: f(h, s!("nvmlInit_v2"))?, cerrar: f(h, s!("nvmlShutdown"))?, dame: f(h, s!("nvmlDeviceGetHandleByIndex_v2"))?, nombre: f(h, s!("nvmlDeviceGetName"))?,
            temp: f(h, s!("nvmlDeviceGetTemperature"))?, uso: f(h, s!("nvmlDeviceGetUtilizationRates"))?, memoria: f(h, s!("nvmlDeviceGetMemoryInfo"))?, vatios: f(h, s!("nvmlDeviceGetPowerUsage"))? })
    })
}
/// `leer` = false la suelta: preguntarle a la gráfica del portátil la despierta, y con batería eso se paga.
fn grafica(leer: bool) -> Option<serde_json::Value> {
    static ABIERTA: Mutex<Option<(usize, String)>> = Mutex::new(None);
    let n = nvml()?;
    let mut g = ABIERTA.lock().unwrap_or_else(|e| e.into_inner());
    unsafe {
        if !leer { if g.take().is_some() { (n.cerrar)(); } return None; }
        if g.is_none() {
            if (n.abrir)() != 0 { return None; }
            let (mut d, mut b): (Dev, _) = (std::ptr::null_mut(), [0u8; 96]);
            if (n.dame)(0, &mut d) != 0 { (n.cerrar)(); return None; }
            let _ = (n.nombre)(d, b.as_mut_ptr(), 96);
            *g = Some((d as usize, String::from_utf8_lossy(b.split(|c| *c == 0).next().unwrap_or(&[])).into_owned()));
        }
        let (d, nombre) = g.as_ref().map(|(d, n)| (*d as Dev, n.clone()))?;
        let (mut t, mut u, mut m, mut w) = (0, [0; 2], [0; 3], 0);
        if (n.temp)(d, 0, &mut t) != 0 { g.take(); (n.cerrar)(); return None; }   // el controlador se reinició: la próxima vez se abre de nuevo
        let (hay_uso, hay_mem, hay_w) = ((n.uso)(d, &mut u) == 0, (n.memoria)(d, &mut m) == 0, (n.vatios)(d, &mut w) == 0);
        Some(serde_json::json!({ "nombre": nombre, "temp": t, "uso": hay_uso.then_some(u[0]), "usada": hay_mem.then_some(m[2]), "total": hay_mem.then_some(m[0]), "vatios": hay_w.then_some(w as f64 / 1000.0) }))
    }
}
/// Bytes recibidos y enviados desde el arranque por las tarjetas de verdad (sin túneles ni filtros, que contarían dos veces).
fn red() -> Option<(u64, u64)> {
    unsafe {
        let mut t = std::ptr::null_mut();
        if GetIfTable2(&mut t).is_err() || t.is_null() { return None; }
        let filas = std::slice::from_raw_parts((*t).Table.as_ptr(), (*t).NumEntries as usize);
        let r = filas.iter().filter(|f| f.InterfaceAndOperStatusFlags._bitfield & 3 == 1 && f.OperStatus == IfOperStatusUp)
            .fold((0u64, 0u64), |a, f| (a.0.wrapping_add(f.InOctets), a.1.wrapping_add(f.OutOctets)));
        FreeMibTable(t as *const _);
        Some(r)
    }
}
/// Bytes por segundo desde la vez anterior.
fn ritmo(antes: (u64, u64), ahora: (u64, u64), seg: f64) -> (f64, f64) {
    let f = |a: u64, b: u64| if seg > 0.0 { b.saturating_sub(a) as f64 / seg } else { 0.0 };   // al cambiar de red el contador puede bajar
    (f(antes.0, ahora.0), f(antes.1, ahora.1))
}

/// `grafica`: que la lea aunque esté con batería (el panel está abierto).
#[tauri::command]
pub async fn equipo(window: tauri::WebviewWindow, abierto: bool) -> Result<serde_json::Value, String> {
    super::solo_desde(&window, &["barra"])?;
    static ANTES: Mutex<Option<(Instant, (u64, u64))>> = Mutex::new(None);
    let (cpu, ram, _, enchufado) = super::leer_metricas_nativas();
    let mut m = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    let hay = unsafe { GlobalMemoryStatusEx(&mut m) }.is_ok();
    let ahora = red().map(|r| (Instant::now(), r));
    let antes = std::mem::replace(&mut *ANTES.lock().unwrap_or_else(|e| e.into_inner()), ahora);
    let v = antes.zip(ahora).map(|(a, b)| ritmo(a.1, b.1, (b.0 - a.0).as_secs_f64()));
    let leer = abierto || enchufado;
    Ok(serde_json::json!({ "cpu": cpu.round(), "ram": ram.round(), "ram_usada": hay.then(|| m.ullTotalPhys - m.ullAvailPhys), "ram_total": hay.then_some(m.ullTotalPhys),
        "gpu": grafica(leer), "gpu_hay": nvml().is_some(), "gpu_duerme": !leer, "disco": super::leer_disco_c_pct(), "baja": v.map(|v| v.0), "sube": v.map(|v| v.1) }))
}

#[cfg(test)]
mod pruebas {
    use super::*;
    #[test]
    fn ritmo_de_red() {
        assert_eq!(ritmo((100, 50), (300, 50), 2.0), (100.0, 0.0));
        assert_eq!(ritmo((300, 50), (100, 60), 1.0), (0.0, 10.0));
        assert_eq!(ritmo((0, 0), (9, 9), 0.0), (0.0, 0.0));
    }
    #[test]
    fn lee_y_suelta_la_grafica() {
        assert!(red().is_some());
        for _ in 0..2 {
            if let Some(g) = grafica(true) {   // en un PC sin NVIDIA no hay nada que comprobar
                assert!((1..120).contains(&g["temp"].as_u64().unwrap()), "{g}");
                assert!(g["usada"].as_u64() <= g["total"].as_u64() && !g["nombre"].as_str().unwrap().is_empty(), "{g}");
            }
            assert!(grafica(false).is_none());
        }
    }
}
