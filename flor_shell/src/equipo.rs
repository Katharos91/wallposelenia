// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Estado del equipo para el panel de la barra de arriba: gráfica (NVML en NVIDIA; si no, lo que da Windows), memoria, disco y red.
//! Nada de esto pide permisos de administrador; la temperatura del procesador sí los pediría, por eso no está. (27-12-2026 — [Claude])
// shortcut: una sola gráfica (la primera NVIDIA; si no, la de más memoria propia). Con varias que vigilar, devolver una lista.
use std::{ffi::c_void, sync::{Mutex, OnceLock}, time::Instant};
use windows::{core::{s, w, PCSTR}, Win32::{Foundation::HMODULE, NetworkManagement::{IpHelper::*, Ndis::IfOperStatusUp}, System::{LibraryLoader::*, Performance::*, SystemInformation::*}, Foundation::LUID, Graphics::Dxgi::*}};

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
/// AMD, Intel o NVIDIA sin NVML: nombre y memoria por DXGI, temperatura por D3DKMT y uso por los contadores
/// «GPU Engine», las mismas fuentes que el Administrador de tareas. `None` = no hay gráfica con memoria propia ni integrada.
fn otra() -> Option<serde_json::Value> {
    let (nombre, luid, total) = adaptador()?;
    let (uso, usada) = contadores(&format!("luid_0x{:08X}_0x{:08X}", luid.HighPart as u32, luid.LowPart));
    Some(serde_json::json!({ "nombre": nombre, "temp": temperatura(luid), "uso": uso, "usada": usada, "total": (total > 0).then_some(total), "vatios": None::<f64> }))
}

/// La gráfica de verdad con más memoria propia (las de software no cuentan).
fn adaptador() -> Option<(String, LUID, u64)> {
    // sin caché: tras reiniciarse el controlador Windows le cambia el LUID
    unsafe {
        let f: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        (0..).map_while(|i| f.EnumAdapters1(i).ok()).filter_map(|a| a.GetDesc1().ok())
            .filter(|d| d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0 && d.VendorId != 0x1414)
            .max_by_key(|d| d.DedicatedVideoMemory)
            .map(|d| {
                let fin = d.Description.iter().position(|c| *c == 0).unwrap_or(d.Description.len());
                (String::from_utf16_lossy(&d.Description[..fin]), d.AdapterLuid, d.DedicatedVideoMemory as u64)
            })
    }
}

/// Grados según el controlador (WDDM 2.4 o posterior); `None` si no los publica.
fn temperatura(luid: LUID) -> Option<u32> {
    // Estructuras de d3dkmthk.h
    #[repr(C)] struct Abrir { luid: LUID, adaptador: u32 }
    #[repr(C)] struct Consulta { adaptador: u32, tipo: u32, datos: *mut c_void, bytes: u32 }
    #[repr(C)] #[derive(Default)] struct Perf { indice: u32, mem_hz: u64, mem_max: u64, mem_oc: u64, ancho_mem: u64, ancho_pcie: u64, ventilador: u32, potencia: u32, temperatura: u32, estado: u8 }
    type F<T> = unsafe extern "system" fn(*mut T) -> i32;
    unsafe {
        let h: HMODULE = LoadLibraryExW(w!("gdi32.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?;
        let abrir: F<Abrir> = std::mem::transmute(GetProcAddress(h, s!("D3DKMTOpenAdapterFromLuid"))?);
        let preguntar: F<Consulta> = std::mem::transmute(GetProcAddress(h, s!("D3DKMTQueryAdapterInfo"))?);
        let cerrar: F<u32> = std::mem::transmute(GetProcAddress(h, s!("D3DKMTCloseAdapter"))?);
        let mut a = Abrir { luid, adaptador: 0 };
        if abrir(&mut a) < 0 { return None; }
        let mut p = Perf::default();
        let mut q = Consulta { adaptador: a.adaptador, tipo: 62 /* KMTQAITYPE_ADAPTERPERFDATA */, datos: (&raw mut p).cast(), bytes: size_of::<Perf>() as u32 };
        let r = preguntar(&mut q);
        cerrar(&mut a.adaptador);
        (r >= 0 && p.temperatura > 0).then_some(p.temperatura / 10)
    }
}

/// (uso %, bytes de memoria de vídeo ocupados) de una gráfica. El uso es el del motor más cargado y sale desde la segunda lectura.
fn contadores(luid: &str) -> (Option<u32>, Option<u64>) {
    static Q: Mutex<Option<(usize, usize, usize)>> = Mutex::new(None);
    let mut q = Q.lock().unwrap_or_else(|e| e.into_inner());
    unsafe {
        if q.is_none() {
            let (mut c, mut uso, mut mem) = Default::default();
            if PdhOpenQueryW(None, 0, &mut c) != 0 { return (None, None); }
            if PdhAddEnglishCounterW(c, w!(r"\GPU Engine(*)\Utilization Percentage"), 0, &mut uso) != 0
                || PdhAddEnglishCounterW(c, w!(r"\GPU Adapter Memory(*)\Dedicated Usage"), 0, &mut mem) != 0 { PdhCloseQuery(c); return (None, None); }
            *q = Some((c.0 as usize, uso.0 as usize, mem.0 as usize));
        }
        let Some((c, uso, mem)) = *q else { return (None, None) };
        if PdhCollectQueryData(PDH_HQUERY(c as *mut c_void)) != 0 { PdhCloseQuery(PDH_HQUERY(c as *mut c_void)); *q = None; return (None, None); }
        // cada proceso tiene su fila por motor: se suman las de un mismo motor y manda el más cargado
        let mut motores = std::collections::HashMap::<String, f64>::new();
        for (n, v) in filas(PDH_HCOUNTER(uso as *mut c_void), luid) {
            if let Some((_, motor)) = n.split_once("_phys_") { *motores.entry(motor.to_owned()).or_default() += v; }
        }
        let usada = filas(PDH_HCOUNTER(mem as *mut c_void), luid);
        (motores.values().copied().reduce(f64::max).map(|v| v.round().min(100.0) as u32),
         (!usada.is_empty()).then(|| usada.iter().map(|f| f.1).sum::<f64>() as u64))
    }
}

/// Filas (instancia, valor) de un contador con comodín que son de esa gráfica.
unsafe fn filas(c: PDH_HCOUNTER, luid: &str) -> Vec<(String, f64)> {
    let (mut bytes, mut n) = (0u32, 0u32);
    unsafe {
        PdhGetFormattedCounterArrayW(c, PDH_FMT_DOUBLE, &mut bytes, &mut n, None);
        if bytes == 0 { return Vec::new(); }
        let mut buf = vec![0u64; (bytes as usize).div_ceil(8)];   // u64 para que quede alineado
        let p = buf.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        if PdhGetFormattedCounterArrayW(c, PDH_FMT_DOUBLE, &mut bytes, &mut n, Some(p)) != 0 { return Vec::new(); }
        std::slice::from_raw_parts(p, n as usize).iter()
            .filter(|f| f.FmtValue.CStatus <= 1)   // solo datos válidos o nuevos
            .filter_map(|f| Some((f.szName.to_string().ok()?, f.FmtValue.Anonymous.doubleValue)))
            .filter(|(nombre, _)| nombre.to_ascii_lowercase().contains(&luid.to_ascii_lowercase())).collect()
    }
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

/// Grados de la zona térmica más caliente según Windows (no pide administrador). Es la de la placa o el procesador,
/// según el equipo; muchos de sobremesa no la publican.
fn temperatura_equipo() -> Option<u32> {
    static Q: Mutex<Option<(usize, usize)>> = Mutex::new(None);
    let mut q = Q.lock().unwrap_or_else(|e| e.into_inner());
    unsafe {
        if q.is_none() {
            let (mut c, mut t) = Default::default();
            if PdhOpenQueryW(None, 0, &mut c) != 0 { return None; }
            if PdhAddEnglishCounterW(c, w!(r"\Thermal Zone Information(*)\High Precision Temperature"), 0, &mut t) != 0 { PdhCloseQuery(c); return None; }
            *q = Some((c.0 as usize, t.0 as usize));
        }
        let (c, t) = (*q)?;
        if PdhCollectQueryData(PDH_HQUERY(c as *mut c_void)) != 0 { return None; }
        grados(filas(PDH_HCOUNTER(t as *mut c_void), "").iter().map(|f| f.1))
    }
}

/// De décimas de kelvin a °C, la más alta de las creíbles.
fn grados(decimas_k: impl Iterator<Item = f64>) -> Option<u32> {
    decimas_k.map(|k| k / 10.0 - 273.15).filter(|c| (1.0..120.0).contains(c)).reduce(f64::max).map(|c| c.round() as u32)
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
        "gpu": grafica(leer).or_else(|| if leer { otra() } else { None }), "gpu_hay": nvml().is_some() || adaptador().is_some(), "gpu_duerme": !leer, "temp_equipo": temperatura_equipo(), "disco": super::leer_disco_c_pct(), "baja": v.map(|v| v.0), "sube": v.map(|v| v.1) }))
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
    fn temperatura_del_equipo() {
        assert_eq!(grados([3282.0, 2732.0, 0.0].into_iter()), Some(55));
        assert_eq!(grados([0.0].into_iter()), None);
        println!("zona térmica: {:?}", temperatura_equipo());
    }
    #[test]
    fn lee_la_grafica_sin_nvml() {
        let Some((_, _, total)) = adaptador() else { return };   // en un PC sin gráfica no hay nada que comprobar
        otra();
        std::thread::sleep(std::time::Duration::from_millis(1100));   // el uso necesita dos lecturas
        let g = otra().unwrap();
        println!("sin NVML: {g}");
        assert!(g["temp"].is_null() || (1..120).contains(&g["temp"].as_u64().unwrap()), "{g}");
        assert!(g["uso"].is_null() || g["uso"].as_u64().unwrap() <= 100, "{g}");
        assert!(total == 0 || g["usada"].as_u64() <= Some(total), "{g}");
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
