fn main() {
    println!("cargo:rustc-check-cfg=cfg(tiene_etiquetas)");
    println!("cargo:rerun-if-changed=ui/etiquetas.html");
    if std::path::Path::new("ui/etiquetas.html").is_file() {
        println!("cargo:rustc-cfg=tiene_etiquetas");
    }
    tauri_build::build()
}
