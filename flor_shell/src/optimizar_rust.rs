// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
//! Pre-escala la copia VIVA de un fondo a la resolución de pantalla (port de `optimizar_viva.py`).
//! Nunca toca los originales del proyecto. El alfa no se premultiplica: el RGB bajo alfa=0 se conserva.

use image::{codecs::{jpeg::JpegEncoder, png}, imageops::FilterType, ImageFormat};
use std::path::Path;

const OMITIR: &[&str] = &["miniatura.jpg", "original.jpg", "original_hd.png"];
const INDICES: &[&str] = &["piezas_indice.png", "mechones_mapa.png", "mascaras.png"];

/// `true` si lo achicó; cualquier fallo deja el archivo como estaba.
fn escalar(fp: &Path, ancho_max: u32) -> bool {
    let Some(nombre) = fp.file_name().and_then(|n| n.to_str()).map(str::to_lowercase) else { return false };
    if OMITIR.contains(&nombre.as_str()) { return false; }
    let fmt = match fp.extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() {
        Some("png") => ImageFormat::Png,
        Some("jpg" | "jpeg") => ImageFormat::Jpeg,
        _ => return false,
    };
    let Ok((w, h)) = image::image_dimensions(fp) else { return false };
    if w <= ancho_max { return false; }
    let Ok(im) = image::open(fp) else { return false };
    let alto = ((h as f64 * ancho_max as f64 / w as f64).round() as u32).max(1);
    // los mapas de ids van al vecino mas cercano: promediar inventaria ids
    let es_indice = INDICES.contains(&nombre.as_str()) || nombre.ends_with("_indice.png") || nombre.ends_with("_mapa.png");
    let chica = if es_indice { im.resize_exact(ancho_max, alto, FilterType::Nearest) } else { im.thumbnail_exact(ancho_max, alto) };
    let tmp = fp.with_extension("opt_tmp");
    let escrito = std::fs::File::create(&tmp).map_err(image::ImageError::IoError).and_then(|f| {
        let f = std::io::BufWriter::new(f);
        match fmt {
            ImageFormat::Png => chica.write_with_encoder(png::PngEncoder::new_with_quality(f, png::CompressionType::Fast, png::FilterType::Adaptive)),
            _ => chica.write_with_encoder(JpegEncoder::new_with_quality(f, 90)),
        }
    });
    let ok = escrito.is_ok() && std::fs::rename(&tmp, fp).is_ok();
    if !ok { let _ = std::fs::remove_file(&tmp); }
    ok
}

/// Raíz y `giro/` a `ancho`; las máscaras de `zonas/` a 512 (ANCHO_ZONA del motor). Devuelve cuántos achicó.
pub fn optimizar_carpeta(carpeta: &Path, ancho: u32) -> usize {
    [(carpeta.to_path_buf(), ancho), (carpeta.join("giro"), ancho), (carpeta.join("zonas"), 512)]
        .iter()
        .filter_map(|(d, lim)| std::fs::read_dir(d).ok().map(|rd| rd.flatten().filter(|e| escalar(&e.path(), *lim)).count()))
        .sum()
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn achica_sin_inventar_ids_y_respeta_originales() {
        let d = std::env::temp_dir().join(format!("wps_opt_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("zonas")).unwrap();
        let ids = image::GrayImage::from_fn(200, 100, |x, _| image::Luma([if x % 2 == 0 { 3 } else { 9 }]));
        for n in ["piezas_indice.png", "original_hd.png", "zonas/pelo.png"] { ids.save(d.join(n)).unwrap(); }
        image::RgbaImage::from_pixel(200, 100, image::Rgba([10, 20, 30, 0])).save(d.join("capa.png")).unwrap();

        assert_eq!(optimizar_carpeta(&d, 100), 2);
        let i = image::open(d.join("piezas_indice.png")).unwrap().into_luma8();
        assert_eq!(i.dimensions(), (100, 50));
        assert!(i.pixels().all(|p| p[0] == 3 || p[0] == 9));
        assert_eq!(image::open(d.join("capa.png")).unwrap().into_rgba8().get_pixel(0, 0).0, [10, 20, 30, 0]);
        assert_eq!(image::image_dimensions(d.join("original_hd.png")).unwrap(), (200, 100));
        let _ = std::fs::remove_dir_all(&d);
    }
}
