// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Fondo ligero (26-12-2026): graba un fondo animado como vídeo en bucle y lo deja como un proyecto aparte, `<nombre>-ligero`.
//! Una ventana pequeña dibuja el motor cuadro a cuadro (reloj propio: un PC lento tarda más, pero no graba sus tirones) y manda
//! cada cuadro por `graba://` a ffmpeg. El fondo original no se toca; cerrar la ventana cancela.
use super::*;
use std::process::{Child, ChildStdin};

const FPS: u32 = 30;
const SEGUNDOS: u32 = 10;
const MAX_CUADRO: usize = 32 * 1024 * 1024;

struct Grabacion { nombre: String, raiz: PathBuf, tmp: PathBuf, hijo: Child, entrada: Entrada }
/// Con candado propio: escribir puede esperar a FFmpeg y, mientras, cerrar la ventana tiene que poder cancelar.
type Entrada = std::sync::Arc<Mutex<Option<ChildStdin>>>;
#[derive(Default)]
pub struct Ligero(Mutex<Option<Grabacion>>);

fn sin_consola(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(c, 0x0800_0000);
    c
}

/// La página de un fondo de vídeo o GIF: uno por monitor (como el motor) y parado en los monitores tapados.
pub fn pagina(medio: &str) -> String {
    let etiqueta = if medio.ends_with(".gif") { "img" } else { "video" };
    include_str!("ligero.html").replace("__MEDIO__", medio).replace("__ETIQUETA__", etiqueta)
}

/// Tamaño del vídeo: el del monitor principal, sin pasar de 1920 de ancho y en números pares (los pide yuv420p).
fn medidas(w: u32, h: u32) -> (u32, u32) {
    let (w, h) = (w.max(2), h.max(2));
    let ancho = w.min(1920);
    (ancho & !1, ((h as u64 * ancho as u64 / w as u64) as u32).max(2) & !1)
}

#[tauri::command]
pub async fn fondo_ligero(window: tauri::WebviewWindow, app: AppHandle, nombre: String) -> Result<(), String> {
    solo_desde(&window, &["studio"])?;
    if !es_hijo(&nombre) { return Err("nombre de proyecto inválido".into()); }
    let raiz = datos_dir()?.join("wallpapers").join(&nombre);
    if !raiz.join("index.html").is_file() { return Err("ponlo de fondo una vez antes de grabarlo".into()); }
    if !raiz.join("escena.json").is_file() { return Err("este fondo ya es un vídeo".into()); }
    let ffmpeg = buscar_binario_oss("ffmpeg.exe").ok_or("hace falta FFmpeg: instálalo desde Salud del sistema")?;
    let raiz = raiz.canonicalize().map_err(|e| e.to_string())?;
    let (w, h) = app.primary_monitor().ok().flatten().map_or((1920, 1080), |m| medidas(m.size().width, m.size().height));
    let tmp = flor(&format!("fondo-ligero-{}.mp4", ahora_ms())).ok_or("sin %LOCALAPPDATA%")?;
    {
        let est = app.state::<Ligero>();
        let mut g = est.0.lock().unwrap();
        // la ventana sigue abierta mientras se guarda el vídeo anterior
        if g.is_some() || app.get_webview_window("graba").is_some() { return Err("ya se está grabando un fondo".into()); }
        let mut c = Command::new(ffmpeg);
        // La matriz de color va explícita: el JPEG usa bt601 y sin esto el vídeo sale con otro tono que el fondo.
        c.args(["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", &FPS.to_string(), "-i", "-",
                "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "19",
                "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", "-an"])
            .arg(&tmp).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
        let mut hijo = sin_consola(&mut c).spawn().map_err(|e| format!("no pude iniciar FFmpeg: {e}"))?;
        let entrada = std::sync::Arc::new(Mutex::new(hijo.stdin.take()));
        *g = Some(Grabacion { nombre: nombre.clone(), raiz, tmp, hijo, entrada });
    }
    let guion = include_str!("ligero.js").replace("__W__", &w.to_string()).replace("__H__", &h.to_string())
        .replace("__FPS__", &FPS.to_string()).replace("__SEGUNDOS__", &SEGUNDOS.to_string());
    let url = if cfg!(windows) { "http://graba.localhost/index.html?pantalla=99" } else { "graba://localhost/index.html?pantalla=99" };
    let v = WebviewWindowBuilder::new(&app, "graba", WebviewUrl::External(url.parse().unwrap()))
        .title(format!("Grabando «{nombre}»: cierra esta ventana para cancelar"))
        .inner_size(640.0, (640.0 * h as f64 / w as f64).round()).resizable(false)
        .initialization_script(guion.as_str())
        .build();
    match v {
        Ok(v) => {
            v.on_window_event(move |ev| if matches!(ev, tauri::WindowEvent::Destroyed) { cancelar(&app); });
            Ok(())
        }
        Err(e) => { cancelar(&app); Err(e.to_string()) }
    }
}

fn descartar(mut g: Grabacion) {
    let _ = g.hijo.kill();
    let _ = g.hijo.wait();
    let _ = std::fs::remove_file(&g.tmp);
}

fn cancelar(app: &AppHandle) {
    let g = app.state::<Ligero>().0.lock().unwrap().take();
    if let Some(g) = g {
        descartar(g);
        contar(app, Err("Grabación cancelada".into()));
    }
}

fn contar(app: &AppHandle, r: Result<String, String>) {
    use tauri::Emitter;
    let _ = app.emit("fondo-ligero", match &r { Ok(n) => serde_json::json!({ "ok": true, "nombre": n }), Err(e) => serde_json::json!({ "ok": false, "error": e }) });
    match r { Ok(n) => avisar(app, "Fondo ligero listo", &n, 2800), Err(e) => avisar(app, "Fondo ligero", &e, 2800) }
}

/// Protocolo `graba`: sirve el fondo que se graba y recibe sus cuadros. Solo le contesta a la ventana de grabar.
pub fn responder(app: &AppHandle, ventana: &str, req: &tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let di = |c: u16| Response::builder().status(c).body(Vec::new()).unwrap();
    if ventana != "graba" { return di(403); }
    let est = app.state::<Ligero>();
    let camino = req.uri().path();
    if req.method() != tauri::http::Method::POST {
        let raiz = est.0.lock().unwrap().as_ref().map(|g| g.raiz.clone());
        return match raiz { Some(r) if camino != "/pantallas.json" => servir(&r, camino), _ => di(404) };
    }
    match camino {
        "/__cuadro" => {
            use std::io::Write;
            let b = req.body();
            if !b.starts_with(&[0xFF, 0xD8]) || b.len() > MAX_CUADRO { return di(400); }
            let Some(entrada) = est.0.lock().unwrap().as_ref().map(|g| g.entrada.clone()) else { return di(409) };
            let bien = entrada.lock().unwrap().as_mut().is_some_and(|e| e.write_all(b).is_ok());
            di(if bien { 204 } else { 500 })
        }
        "/__fin" | "/__error" => {
            let Some(g) = est.0.lock().unwrap().take() else { return di(409) };
            let r = if camino == "/__fin" { terminar(app, g) } else {
                let e = String::from_utf8_lossy(req.body()).chars().take(200).collect();
                descartar(g);
                Err(e)
            };
            if let Some(v) = app.get_webview_window("graba") { let _ = v.close(); }
            contar(app, r);
            di(204)
        }
        _ => di(404),
    }
}

fn terminar(app: &AppHandle, g: Grabacion) -> Result<String, String> {
    let Grabacion { nombre, raiz, tmp, mut hijo, entrada } = g;
    entrada.lock().unwrap().take(); // fin de los cuadros: FFmpeg cierra el archivo
    let bien = hijo.wait().is_ok_and(|e| e.success());
    let r = if bien { publicar(&nombre, &raiz, &tmp) } else { Err("FFmpeg no pudo crear el vídeo".into()) };
    let _ = std::fs::remove_file(&tmp);
    let (nuevo, destino) = r?;
    *app.state::<Cfg>().raiz.lock().unwrap() = Some(destino.canonicalize().map_err(|e| e.to_string())?);
    refrescar(app);
    Ok(nuevo)
}

/// Crea (o pone al día) el proyecto `<nombre>-ligero` y lo instala. Nunca pisa una carpeta que no sea de vídeo.
fn publicar(nombre: &str, raiz: &Path, video: &Path) -> Result<(String, PathBuf), String> {
    let e = |e: std::io::Error| e.to_string();
    let nuevo = format!("{nombre}-ligero");
    let proy = proyectos_dir()?.join(&nuevo);
    if proy.exists() && !proy.join("video_bg.html").is_file() { return Err(format!("ya hay otro proyecto llamado «{nuevo}»")); }
    let nueva = !proy.exists();
    let r = escribir(raiz, video, &proy).map_err(e).and_then(|_| instalar(&proy));
    if r.is_err() && nueva { let _ = std::fs::remove_dir_all(&proy); } // a medias, el nombre quedaría ocupado
    Ok((nuevo, r?))
}

fn escribir(raiz: &Path, video: &Path, proy: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(proy.join("datos"))?;
    std::fs::copy(video, proy.join("fondo.mp4.nuevo"))?;
    std::fs::rename(proy.join("fondo.mp4.nuevo"), proy.join("fondo.mp4"))?;
    for f in ["miniatura.jpg", "datos/paleta.json"] {
        if raiz.join(f).is_file() { std::fs::copy(raiz.join(f), proy.join(f))?; }
    }
    std::fs::write(proy.join("index.html"), pagina("fondo.mp4"))?;
    std::fs::write(proy.join("video_bg.html"), b"1")
}

#[cfg(test)]
mod pruebas {
    #[test]
    fn medidas_pares_y_con_tope() {
        assert_eq!(super::medidas(1920, 1080), (1920, 1080));
        assert_eq!(super::medidas(1366, 768), (1366, 768));
        assert_eq!(super::medidas(3840, 2160), (1920, 1080));
        assert_eq!(super::medidas(2560, 1601), (1920, 1200));
    }
}
