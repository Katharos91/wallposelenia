// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Lector de manga/PDF sin Python: carpeta de imágenes, `.cbz`/`.zip` (flate2) y PDF (Windows.Data.Pdf).

use serde_json::{json, Value};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const EXT_IMG: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];
const TOPE_PAGINA: u64 = 200 * 1024 * 1024; // contra zips que se inflan sin fin

fn es_imagen(n: &str) -> bool {
    Path::new(n).extension().and_then(|e| e.to_str()).is_some_and(|e| EXT_IMG.contains(&e.to_ascii_lowercase().as_str()))
}

/// Orden natural: «2.jpg» antes que «10.jpg» (tramos de texto y número).
fn clave(s: &str) -> Vec<(String, u128)> {
    let mut v = Vec::new();
    let (mut txt, mut num) = (String::new(), String::new());
    for c in s.to_lowercase().chars() {
        if c.is_ascii_digit() { num.push(c); continue; }
        if !num.is_empty() { v.push((std::mem::take(&mut txt), num.parse().unwrap_or(u128::MAX))); num.clear(); }
        txt.push(c);
    }
    v.push((txt, num.parse().unwrap_or(0)));
    v
}

fn ordenar<T>(v: &mut [T], nombre: impl Fn(&T) -> &str) {
    v.sort_by_cached_key(|x| clave(nombre(x)));
}

struct Entrada { nombre: String, metodo: u16, comprimido: u64, pos: u64 }

fn u16le(b: &[u8], i: usize) -> u16 { u16::from_le_bytes([b[i], b[i + 1]]) }
fn u32le(b: &[u8], i: usize) -> u32 { u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]) }

/// Imágenes del directorio central de un zip, ordenadas. Sin zip64.
fn indice_zip(f: &mut std::fs::File) -> Result<Vec<Entrada>, String> {
    let io = |e: std::io::Error| e.to_string();
    let largo = f.seek(SeekFrom::End(0)).map_err(io)?;
    let cola = largo.min(65_557);
    f.seek(SeekFrom::Start(largo - cola)).map_err(io)?;
    let mut b = vec![0; cola as usize];
    f.read_exact(&mut b).map_err(io)?;
    let fin = (0..b.len().saturating_sub(21)).rev().find(|&i| b[i..i + 4] == *b"PK\x05\x06").ok_or("no es un zip válido")?;
    let (tam, ini) = (u32le(&b, fin + 12), u32le(&b, fin + 16));
    if ini == u32::MAX || u64::from(tam) > largo.min(64 << 20) { return Err("zip demasiado grande (zip64)".into()); }
    f.seek(SeekFrom::Start(ini.into())).map_err(io)?;
    let mut d = vec![0; tam as usize];
    f.read_exact(&mut d).map_err(io)?;
    let (mut v, mut i) = (Vec::new(), 0usize);
    while i + 46 <= d.len() && d[i..i + 4] == *b"PK\x01\x02" {
        let (n, extra, com) = (u16le(&d, i + 28) as usize, u16le(&d, i + 30) as usize, u16le(&d, i + 32) as usize);
        let Some(crudo) = d.get(i + 46..i + 46 + n) else { break };
        let nombre = String::from_utf8_lossy(crudo).into_owned();
        if es_imagen(&nombre) && !nombre.contains("__MACOSX") {
            v.push(Entrada { nombre, metodo: u16le(&d, i + 10), comprimido: u32le(&d, i + 20).into(), pos: u32le(&d, i + 42).into() });
        }
        i += 46 + n + extra + com;
    }
    ordenar(&mut v, |e| &e.nombre);
    Ok(v)
}

fn extraer(f: &mut std::fs::File, e: &Entrada) -> Result<Vec<u8>, String> {
    let io = |x: std::io::Error| x.to_string();
    let mut cab = [0u8; 30];
    f.seek(SeekFrom::Start(e.pos)).map_err(io)?;
    f.read_exact(&mut cab).map_err(io)?;
    if cab[..4] != *b"PK\x03\x04" { return Err("zip dañado".into()); }
    f.seek(SeekFrom::Current(i64::from(u16le(&cab, 26)) + i64::from(u16le(&cab, 28)))).map_err(io)?;
    let datos = f.take(e.comprimido);
    let mut out = Vec::new();
    match e.metodo {
        0 => datos.take(TOPE_PAGINA + 1).read_to_end(&mut out),
        8 => flate2::read::DeflateDecoder::new(datos).take(TOPE_PAGINA + 1).read_to_end(&mut out),
        m => return Err(format!("compresión zip no soportada ({m})")),
    }.map_err(io)?;
    if out.len() as u64 > TOPE_PAGINA { return Err("página demasiado grande".into()); }
    Ok(out)
}

fn imagenes_de(dir: &Path) -> Result<Vec<(String, PathBuf)>, String> {
    let mut v: Vec<(String, PathBuf)> = std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten()
        .filter(|e| e.path().is_file())
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .filter(|(n, _)| es_imagen(n))
        .collect();
    ordenar(&mut v, |e| &e.0);
    Ok(v)
}

/// PDF con el motor de Windows, en UN solo hilo que conserva el último documento abierto: esperar a WinRT en el
/// hilo de la interfaz la bloquearía, y abrir el archivo en cada página dejaba un handle colgado cada vez.
#[cfg(windows)]
fn pdf(ruta: &Path, pagina: Option<u32>) -> Result<(u32, Vec<u8>), String> {
    use std::sync::{mpsc, Mutex, OnceLock};
    use windows::Data::Pdf::PdfDocument;
    type Pedido = (PathBuf, Option<u32>, mpsc::Sender<Result<(u32, Vec<u8>), String>>);
    static HILO: OnceLock<Mutex<mpsc::Sender<Pedido>>> = OnceLock::new();
    let tx = HILO.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<Pedido>();
        std::thread::spawn(move || {
            let mut abierto: Option<(PathBuf, Option<std::time::SystemTime>, PdfDocument)> = None;
            loop {
                match rx.recv_timeout(std::time::Duration::from_secs(60)) {
                    Ok((ruta, pagina, resp)) => {
                        let _ = resp.send(leer_pdf(&mut abierto, ruta, pagina).map_err(|e| format!("no pude abrir el PDF: {e}")));
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => abierto = None, // suelta el archivo
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        });
        Mutex::new(tx)
    });
    let (resp, espera) = mpsc::channel();
    let fallo = || "falló el lector de PDF".to_string();
    tx.lock().map_err(|_| fallo())?.send((ruta.to_path_buf(), pagina, resp)).map_err(|_| fallo())?;
    espera.recv().map_err(|_| fallo())?
}

#[cfg(windows)]
fn leer_pdf(
    abierto: &mut Option<(PathBuf, Option<std::time::SystemTime>, windows::Data::Pdf::PdfDocument)>,
    ruta: PathBuf,
    pagina: Option<u32>,
) -> windows::core::Result<(u32, Vec<u8>)> {
    use windows::{core::HSTRING, Data::Pdf::{PdfDocument, PdfPageRenderOptions}, Storage::StorageFile,
        Storage::Streams::{DataReader, InMemoryRandomAccessStream}};
    let fecha = std::fs::metadata(&ruta).and_then(|m| m.modified()).ok();
    if !abierto.as_ref().is_some_and(|(r, f, _)| *r == ruta && *f == fecha) {
        *abierto = None;
        let archivo = StorageFile::GetFileFromPathAsync(&HSTRING::from(ruta.as_os_str()))?.get()?;
        let doc = PdfDocument::LoadFromFileAsync(&archivo)?.get()?;
        *abierto = Some((ruta, fecha, doc));
    }
    let Some((_, _, doc)) = abierto.as_ref() else { return Ok((0, Vec::new())) };
    let total = doc.PageCount()?;
    let Some(n) = pagina.filter(|n| *n < total) else { return Ok((total, Vec::new())) };
    let p = doc.GetPage(n)?;
    let op = PdfPageRenderOptions::new()?;
    op.SetDestinationWidth((p.Size()?.Width * 1.8).round() as u32)?;
    let s = InMemoryRandomAccessStream::new()?;
    p.RenderWithOptionsToStreamAsync(&s, &op)?.get()?;
    let largo = s.Size()? as u32;
    let r = DataReader::CreateDataReader(&s.GetInputStreamAt(0)?)?;
    r.LoadAsync(largo)?.get()?;
    let mut b = vec![0; largo as usize];
    r.ReadBytes(&mut b)?;
    r.Close()?;
    s.Close()?;
    p.Close()?;
    Ok((total, b))
}

#[cfg(not(windows))]
fn pdf(_: &Path, _: Option<u32>) -> Result<(u32, Vec<u8>), String> { Err("PDF solo en Windows".into()) }

fn ext(p: &Path) -> String { p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase() }

pub fn info(ruta: &Path) -> Result<Value, String> {
    let (tipo, total) = if ruta.is_dir() {
        ("dir", imagenes_de(ruta)?.len())
    } else {
        match ext(ruta).as_str() {
            "cbz" | "zip" => ("cbz", indice_zip(&mut std::fs::File::open(ruta).map_err(|e| e.to_string())?)?.len()),
            "pdf" => ("pdf", pdf(ruta, None)?.0 as usize),
            _ => return Err("Formato no soportado (usa .cbz, .zip, .pdf o carpeta de imágenes)".into()),
        }
    };
    let titulo = if ruta.is_file() { ruta.file_stem() } else { ruta.file_name() };
    Ok(json!({ "tipo": tipo, "titulo": titulo.map(|s| s.to_string_lossy()), "total": total }))
}

/// Escribe la página `pag` (desde 0) en `out`, entera o nada.
pub fn pagina(ruta: &Path, pag: usize, out: &Path) -> Result<(), String> {
    let fuera = || "Página fuera de rango".to_string();
    let bytes = if ruta.is_dir() {
        std::fs::read(&imagenes_de(ruta)?.get(pag).ok_or_else(fuera)?.1).map_err(|e| e.to_string())?
    } else if ext(ruta) == "pdf" {
        let (_, b) = pdf(ruta, u32::try_from(pag).ok())?;
        if b.is_empty() { return Err(fuera()); }
        b
    } else {
        let mut f = std::fs::File::open(ruta).map_err(|e| e.to_string())?;
        let v = indice_zip(&mut f)?;
        extraer(&mut f, v.get(pag).ok_or_else(fuera)?)?
    };
    crate::restaurar::guardar_bytes(out, &bytes)
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use std::io::Write;

    #[test]
    fn cbz_en_orden_natural() {
        let d = std::env::temp_dir().join(format!("wps_lect_{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        // zip mínimo hecho a mano: «p10.png» guardado, «p2.png» comprimido
        let mut def = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        def.write_all(b"dos dos dos dos").unwrap();
        let entradas = [("p10.png", 0u16, b"diez".to_vec(), 4u32), ("p2.png", 8, def.finish().unwrap(), 15)];
        let (mut z, mut central) = (Vec::new(), Vec::new());
        for (n, m, data, real) in &entradas {
            let pos = z.len() as u32;
            let mut c = vec![20, 0, 0, 0];
            c.extend(m.to_le_bytes());
            c.extend([0; 8]); // hora, fecha y crc
            c.extend((data.len() as u32).to_le_bytes());
            c.extend(real.to_le_bytes());
            c.extend((n.len() as u16).to_le_bytes());
            c.extend([0, 0]);
            z.extend(b"PK\x03\x04"); z.extend(&c); z.extend(n.bytes()); z.extend(data);
            central.extend(b"PK\x01\x02"); central.extend([20, 0]); central.extend(&c); central.extend([0; 10]);
            central.extend(pos.to_le_bytes()); central.extend(n.bytes());
        }
        let ini = z.len() as u32;
        z.extend(&central);
        z.extend(b"PK\x05\x06"); z.extend([0, 0, 0, 0, 2, 0, 2, 0]);
        z.extend((central.len() as u32).to_le_bytes()); z.extend(ini.to_le_bytes()); z.extend([0, 0]);
        let cbz = d.join("tomo.cbz");
        std::fs::write(&cbz, z).unwrap();

        assert_eq!(info(&cbz).unwrap(), json!({ "tipo": "cbz", "titulo": "tomo", "total": 2 }));
        let out = d.join("p.jpg");
        pagina(&cbz, 0, &out).unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), b"dos dos dos dos");
        pagina(&cbz, 1, &out).unwrap();
        assert_eq!(std::fs::read(&out).unwrap(), b"diez");
        assert!(pagina(&cbz, 2, &out).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
