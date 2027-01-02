# Wallposelenia Studio — `v1 Beta` (`ES / EN` · 100 % Open Source)

Un solo instalador fácil y completo para Windows 10/11 (**NVIDIA, AMD Radeon e Intel**), bilingüe **Español / Inglés** y con **Mirada (IA de 14 clases)** 100 % código abierto.

## Descarga rápida · Quick Install

- **Instalador unificado:** `WallposeleniaSetup-v1.0.1-beta.exe` (**3,67 MB**, sin permisos de administrador, sin Python en la base)
- **SHA-256 oficial:** `378691F1D765EA2091BA355658C640D5E02E18293F541085295FC3AAAB7335AE`

### 1 línea en PowerShell (recomendada)

```powershell
$f="$env:TEMP\WallposeleniaSetup-v1.0.1-beta.exe"; Invoke-WebRequest "https://github.com/Katharos91/wallposelenia/releases/download/v1.0.1-beta/WallposeleniaSetup-v1.0.1-beta.exe" -OutFile $f; Start-Process $f
```

### Verificar integridad (SHA-256)

```powershell
Get-FileHash "$env:TEMP\WallposeleniaSetup-v1.0.1-beta.exe" -Algorithm SHA256
```

## Qué incluye esta versión · What's New

- **Interfaz bilingüe en vivo (`ES / EN`):** detección automática de Windows en inglés + botón `ES / EN` sincronizado en Studio, Menú rápido, Barra superior, Widgets y Luma.
- **Guía visual interactiva con Luma:** se abre automáticamente mientras se instala (6 pasos en español e inglés).
- **10 widgets ornamentales nativos en Rust + creador de widgets propios:** 12 estilos adaptables al fondo, `0 MB` de Python, guardados independientemente por tema junto a las barras y el menú rápido.
- **Paleta OKLab multi-app con restauración limpia:** Vivaldi, VS Code, Windows Terminal, Obsidian y Discord en 1 clic.
- **Mirada 100 % Open Source + instalador 1-clic «Crear con IA»:**
  - Marca la casilla **«Crear con IA + Mirada»** dentro del instalador (o usa el acceso directo *Instalar Crear con IA (Mirada)* en Menú Inicio).
  - Detecta automáticamente **NVIDIA CUDA 12.6** (VRAM ≥ 6 GB) o **AMD Radeon / Intel DirectML** y descarga los modelos adjuntos en este Release (verificados por SHA-256) más CLIP y GroundingDINO de Hugging Face. Cuenta con 5 a 8 GB de descarga.
- **Documentación completa:** [DOCUMENTACION_COMPLETA.md](https://github.com/Katharos91/wallposelenia/blob/main/DOCUMENTACION_COMPLETA.md) · [README (English)](https://github.com/Katharos91/wallposelenia/blob/main/README.en.md)
