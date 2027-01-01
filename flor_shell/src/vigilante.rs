// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Se mira a sí mismo cada 5 minutos: apunta hilos y handles en `vigilante.log` y avisa si se disparan
//! (el 30-12 el programa llegó a 11 000 hilos y 80 000 handles sin que nadie lo notara). Normal: ~50 y ~800.

use std::io::Write;

const TOPE_HILOS: u32 = 300;
const TOPE_HANDLES: u32 = 8_000;
const CADA: u64 = 300;

fn disparado(hilos: u32, handles: u32) -> bool { hilos > TOPE_HILOS || handles > TOPE_HANDLES }

#[cfg(windows)]
fn medir() -> (u32, u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32};
    use windows::Win32::System::Threading::{GetCurrentProcess, GetCurrentProcessId, GetProcessHandleCount};
    unsafe {
        let (mut hilos, mut handles) = (0, 0);
        let _ = GetProcessHandleCount(GetCurrentProcess(), &mut handles);
        if let Ok(foto) = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) {
            let yo = GetCurrentProcessId();
            let mut e = THREADENTRY32 { dwSize: std::mem::size_of::<THREADENTRY32>() as u32, ..Default::default() };
            let mut hay = Thread32First(foto, &mut e).is_ok();
            while hay {
                if e.th32OwnerProcessID == yo { hilos += 1; }
                hay = Thread32Next(foto, &mut e).is_ok();
            }
            let _ = CloseHandle(foto);
        }
        (hilos, handles)
    }
}

#[cfg(not(windows))]
fn medir() -> (u32, u32) { (0, 0) }

fn anotar(linea: &str) {
    let Some(base) = std::env::var_os("LOCALAPPDATA") else { return };
    let log = std::path::Path::new(&base).join("FlorDeNoche").join("vigilante.log");
    if std::fs::metadata(&log).is_ok_and(|m| m.len() > 200_000) { let _ = std::fs::rename(&log, log.with_extension("log.viejo")); }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&log) { let _ = writeln!(f, "{linea}"); }
}

/// `avisar(texto)` se llama como mucho una vez por hora mientras siga disparado.
pub fn iniciar(avisar: impl Fn(&str) + Send + 'static) {
    std::thread::spawn(move || {
        let inicio = std::time::Instant::now();
        let mut ultimo_aviso: Option<std::time::Instant> = None;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(if inicio.elapsed().as_secs() < 60 { 60 } else { CADA }));
            let (hilos, handles) = medir();
            let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
            let mal = disparado(hilos, handles);
            anotar(&format!("{unix} min={} hilos={hilos} handles={handles}{}", inicio.elapsed().as_secs() / 60, if mal { " ALERTA" } else { "" }));
            if mal && ultimo_aviso.is_none_or(|t| t.elapsed().as_secs() > 3600) {
                avisar(&format!("{hilos} hilos y {handles} handles (lo normal: ~50 y ~800). Reinícialo y revisa vigilante.log."));
                ultimo_aviso = Some(std::time::Instant::now());
            }
        }
    });
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn mide_y_solo_alerta_al_dispararse() {
        let (hilos, handles) = medir();
        assert!(hilos >= 1 && handles > 0);
        assert!(!disparado(60, 900));
        assert!(disparado(11_000, 900) && disparado(60, 80_000));
    }
}
