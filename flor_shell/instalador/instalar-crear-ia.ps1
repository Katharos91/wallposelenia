# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
# Instalador 1-clic del módulo «Crear con IA + Mirada» (NVIDIA CUDA / AMD-Intel DirectML).
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\instalar-crear-ia.ps1
# O directo desde PowerShell:
#   irm https://raw.githubusercontent.com/Katharos91/wallposelenia/main/flor_shell/instalador/instalar-crear-ia.ps1 | iex
param(
    [string]$BaseDir = "$env:LOCALAPPDATA\FlorDeNoche",
    [string]$ReleaseTag = "v1-beta",
    [string]$Repo = "Katharos91/wallposelenia"
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# $ErrorActionPreference no corta cuando falla un .exe (pip, python): se mira su codigo de salida
function Comprobar($que) {
    if ($LASTEXITCODE) { throw "Fallo $que (codigo $LASTEXITCODE). Revisa el error de arriba y vuelve a ejecutar este instalador." }
}

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "  Wallposelenia Studio · Instalador Crear con IA + Mirada" -ForegroundColor Cyan
Write-Host "  NVIDIA CUDA 12.6  |  AMD Radeon & Intel DirectML" -ForegroundColor DarkCyan
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""

$modelosDir = Join-Path $BaseDir "modelos"
$sidecarDir = Join-Path $BaseDir "sidecar"
$gpuDir     = Join-Path $sidecarDir "gpu"
$venvDir    = Join-Path $BaseDir "python-env"
$tmpDir     = Join-Path $env:TEMP "wallposelenia-ia-setup"
New-Item -ItemType Directory -Force $BaseDir, $modelosDir, $gpuDir, $tmpDir | Out-Null

# 1. Detectar GPU (NVIDIA >= 6 GB -> CUDA 12.6, resto AMD/Intel -> DirectML)
$usarCuda = $false
$gpuInfo = "CPU / DirectML"
try {
    $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if ($smi) {
        $vramStr = (& nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1).Trim()
        $gpuName = (& nvidia-smi --query-gpu=name --format=csv,noheader 2>$null | Select-Object -First 1).Trim()
        $vramMb = 0
        if ([int]::TryParse($vramStr, [ref]$vramMb)) {
            if ($vramMb -ge 5800) {
                $usarCuda = $true
                $gpuInfo = "$gpuName ($vramMb MB VRAM -> CUDA 12.6)"
            } else {
                $gpuInfo = "$gpuName ($vramMb MB VRAM < 6 GB -> DirectML)"
            }
        }
    } else {
        $gpus = (Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ", "
        if ($gpus) { $gpuInfo = "$gpus -> DirectML (AMD/Intel)" }
    }
} catch {}
Write-Host "[1/5] GPU detectada: $gpuInfo" -ForegroundColor Green

# 2. Localizar o instalar Python 3.11 (aislado, sin tocar tu Python de sistema)
function Buscar-Python311 {
    $cands = @(
        (Join-Path $venvDir "Scripts\python.exe"),
        "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe",
        "C:\Program Files\Python311\python.exe"
    )
    foreach ($c in $cands) { if (Test-Path $c) { return $c } }
    try {
        $py311 = (& py -3.11 -c "import sys; print(sys.executable)" 2>$null).Trim()
        if ($py311 -and (Test-Path $py311)) { return $py311 }
    } catch {}
    $cmdPy = Get-Command python -ErrorAction SilentlyContinue
    if ($cmdPy) {
        $ver = (& $cmdPy.Source -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null).Trim()
        if ($ver -eq "3.11" -or $ver -eq "3.12") { return $cmdPy.Source }
    }
    return $null
}

$pyBase = Buscar-Python311
if (-not $pyBase) {
    Write-Host "[2/5] Instalando Python 3.11 (winget)..." -ForegroundColor Yellow
    $wg = Get-Command winget -ErrorAction SilentlyContinue
    if ($wg) {
        & winget install -e --id Python.Python.3.11 --scope user --silent --accept-package-agreements --accept-source-agreements
        $pyBase = Buscar-Python311
    }
}
if (-not $pyBase) {
    throw "No se encontro Python 3.11. Instalalo desde https://www.python.org/downloads/release/python-3119/ y vuelve a ejecutar este instalador."
}
Write-Host "[2/5] Python base listo: $pyBase" -ForegroundColor Green

$pyVenv = Join-Path $venvDir "Scripts\python.exe"
if (-not (Test-Path $pyVenv)) {
    Write-Host "      Creando entorno aislado en $venvDir..." -ForegroundColor Gray
    & $pyBase -m venv $venvDir
    Comprobar "al crear el entorno de Python"
}

# 3. Instalar dependencias Python (CUDA o DirectML)
Write-Host "[3/5] Instalando librerias de IA (esto toma unos minutos la primera vez)..." -ForegroundColor Yellow
& $pyVenv -m pip install --upgrade pip --quiet
Comprobar "al instalar las librerias (pip)"

if ($usarCuda) {
    & $pyVenv -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126
    Comprobar "al instalar las librerias (pip)"
    & $pyVenv -m pip install onnxruntime-gpu
    Comprobar "al instalar las librerias (pip)"
} else {
    & $pyVenv -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
    Comprobar "al instalar las librerias (pip)"
    & $pyVenv -m pip install onnxruntime-directml
    Comprobar "al instalar las librerias (pip)"
}

& $pyVenv -m pip install numpy scipy Pillow opencv-python-headless scikit-learn scikit-image rembg segment-anything transformers huggingface_hub safetensors timm
Comprobar "al instalar las librerias (pip)"

# 4. Asegurar codigo fuente abierto de sidecar/ (incluyendo Mirada partes.py)
if (-not (Test-Path (Join-Path $gpuDir "studio\partes.py"))) {
    Write-Host "[4/5] Descargando codigo abierto del sidecar (Mirada + efectos)..." -ForegroundColor Yellow
    $repoZip = Join-Path $tmpDir "repo.zip"
    Invoke-WebRequest -Uri "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile $repoZip -UseBasicParsing
    $repoExt = Join-Path $tmpDir "repo"
    if (Test-Path $repoExt) { Remove-Item $repoExt -Recurse -Force }
    Expand-Archive -Path $repoZip -DestinationPath $repoExt -Force
    $srcSidecar = Get-ChildItem $repoExt -Directory | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName "sidecar" }
    Copy-Item (Join-Path $srcSidecar "*") $gpuDir -Recurse -Force
} else {
    Write-Host "[4/5] Codigo del sidecar (incluyendo Mirada) ya presente." -ForegroundColor Green
}

# 5. Descargar modelos individuales (Base + Mirada CUDA/DirectML desde GitHub Release + CLIP/GroundingDINO desde HuggingFace)
Write-Host "[5/5] Descargando modelos de IA y Mirada en $modelosDir..." -ForegroundColor Yellow
$baseUrl = "https://github.com/$Repo/releases/download/$ReleaseTag"

function Descargar-Modelo($nombreArchivo) {
    $dest = Join-Path $modelosDir $nombreArchivo
    if ((Test-Path $dest) -and (Get-Item $dest).Length -gt 1000000) {
        Write-Host "      [OK] $nombreArchivo ya instalado." -ForegroundColor DarkGreen
        return
    }
    $tmp = "$dest.tmp"
    Write-Host "      Descargando $nombreArchivo..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri "$baseUrl/$nombreArchivo" -OutFile $tmp -UseBasicParsing
    Move-Item -LiteralPath $tmp -Destination $dest -Force
}

$modelosBase = @(
    "lineas.onnx",
    "anime_6B.pth",
    "partes-piel-ropa-pelo.onnx",
    "partes-14clases.onnx",
    "isnet-anime.onnx",
    "lama_fp32.onnx",
    "instancias-anime.onnx",
    "sam_vit_b.pth"
)
foreach ($m in $modelosBase) { Descargar-Modelo $m }

if ($usarCuda) {
    foreach ($m in @("partes-dino-2.pt", "partes-dino-3.pt", "partes-dino.pt")) { Descargar-Modelo $m }
} else {
    # partes-dino.pt tambien en DirectML: sin el, mascaras.py no activa Mirada DINOv2 y sirve de respaldo por CPU
    foreach ($m in @("partes-dino.pt", "partes-dino.dml.onnx", "partes-dino-2.dml.onnx", "partes-dino-3.dml.onnx")) { Descargar-Modelo $m }
}

# Modelos publicos de HuggingFace (CLIP + GroundingDINO)
Write-Host "      Verificando CLIP y GroundingDINO (HuggingFace)..." -ForegroundColor Cyan
& $pyVenv -c "
import os
from pathlib import Path
from huggingface_hub import snapshot_download
m = Path(r'$modelosDir')
for repo_id, folder in [('openai/clip-vit-large-patch14', 'clip-vit-large-patch14'), ('IDEA-Research/grounding-dino-base', 'grounding-dino-base')]:
    dst = m / folder
    if (dst / 'config.json').exists():
        print('      [OK]', folder, 'ya instalado.')
    else:
        print('      Descargando', repo_id, '...')
        snapshot_download(repo_id=repo_id, local_dir=str(dst), local_dir_use_symlinks=False)
"
Comprobar "al descargar CLIP / GroundingDINO"

# Crear lanzador abierto flor-estudio-sidecar.cmd y registrar variables de entorno de usuario
$cmdPath = Join-Path $sidecarDir "flor-estudio-sidecar.cmd"
# rutas relativas al .cmd: con un usuario con tilde o n, la ruta completa en ASCII quedaba rota
$cmdBody = "@echo off`r`n`"%~dp0..\python-env\Scripts\python.exe`" `"%~dp0gpu\flor_sidecar.py`" %*`r`n"
[IO.File]::WriteAllText($cmdPath, $cmdBody, [System.Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $gpuDir "python.txt"), $pyVenv, (New-Object System.Text.UTF8Encoding($false)))  # sin BOM: Rust no lo quita

[Environment]::SetEnvironmentVariable("FLOR_SIDECAR", $cmdPath, "User")
[Environment]::SetEnvironmentVariable("FLOR_MODELS_DIR", $modelosDir, "User")
[Environment]::SetEnvironmentVariable("FLOR_PYTHON", $pyVenv, "User")

Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Green
Write-Host "  LISTO! Crear con IA + Mirada instalado correctamente." -ForegroundColor Green
Write-Host "  Reinicia Wallposelenia Studio para usar «Crear»." -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Green
