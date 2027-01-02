# ============================================================================
# Wallposelenia Studio - (c) 2026 Mistic_Labs / Katharos91 - Licencia MIT
# https://github.com/Katharos91/wallposelenia
# ============================================================================
# Instalador del modulo "Crear con IA + Mirada" (NVIDIA CUDA / AMD-Intel DirectML).
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\instalar-crear-ia.ps1
# O directo desde PowerShell:
#   irm https://raw.githubusercontent.com/Katharos91/wallposelenia/main/flor_shell/instalador/instalar-crear-ia.ps1 | iex
# Se puede volver a ejecutar: lo que ya esta bien no se descarga otra vez.
# Este archivo va en ASCII sin BOM a proposito (con BOM, "irm | iex" falla).
param(
    [string]$BaseDir = "$env:LOCALAPPDATA\FlorDeNoche",
    [string]$ReleaseTag = "v1-beta",
    [string]$Repo = "Katharos91/wallposelenia"
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$env:HF_HUB_DISABLE_PROGRESS_BARS = '1'   # las barras llenan de basura el detalle del instalador
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

# $ErrorActionPreference no corta cuando falla un .exe (pip, python): se mira su codigo de salida
function Comprobar($que) {
    if ($LASTEXITCODE) { throw "Fallo $que (codigo $LASTEXITCODE). Revisa el error de arriba y vuelve a ejecutar este instalador." }
}

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "  Wallposelenia Studio - Instalador Crear con IA + Mirada" -ForegroundColor Cyan
Write-Host "  NVIDIA CUDA 12.6  |  AMD Radeon e Intel DirectML" -ForegroundColor DarkCyan
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""

$modelosDir = Join-Path $BaseDir "modelos"
$sidecarDir = Join-Path $BaseDir "sidecar"
$gpuDir     = Join-Path $sidecarDir "gpu"
$venvDir    = Join-Path $BaseDir "python-env"
$tmpDir     = Join-Path $env:TEMP "wallposelenia-ia-setup"
New-Item -ItemType Directory -Force $BaseDir, $modelosDir, $gpuDir, $tmpDir | Out-Null

# 1. Detectar GPU (NVIDIA >= 6 GB -> CUDA 12.6, resto -> DirectML)
$usarCuda = $false
$gpuInfo = "CPU / DirectML"
try {
    if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {
        $linea = & nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits 2>$null | Select-Object -First 1
        $vramStr, $gpuName = "$linea".Split(',', 2)
        $vramMb = 0
        if ([int]::TryParse("$vramStr".Trim(), [ref]$vramMb)) {
            $usarCuda = $vramMb -ge 5800
            $destino = if ($usarCuda) { "CUDA 12.6" } else { "DirectML, menos de 6 GB" }
            $gpuInfo = "$("$gpuName".Trim()) ($vramMb MB -> $destino)"
        }
    } else {
        $gpus = (Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ", "
        if ($gpus) { $gpuInfo = "$gpus -> DirectML" }
    }
} catch {}
Write-Host "[1/5] GPU detectada: $gpuInfo" -ForegroundColor Green

# 2. Localizar o instalar Python 3.11 (las versiones fijas de las librerias son para 3.11)
function Es-Python311($exe) {
    # WindowsApps: el "python" de un Windows limpio es el atajo a la Microsoft Store, no un Python
    if (-not $exe -or $exe -like "*\WindowsApps\*" -or -not (Test-Path $exe)) { return $false }
    $ErrorActionPreference = 'Continue'   # PowerShell 5.1: un aviso por stderr no debe contar como "no sirve"
    try { return "$(& $exe -c "import sys; print(sys.version_info[0]*100+sys.version_info[1])" 2>$null)".Trim() -eq "311" } catch { return $false }
}
function Buscar-Python311 {
    $cands = @(
        "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe",
        "$env:ProgramFiles\Python311\python.exe"
    )
    try { $cands += "$(& py -3.11 -c "import sys; print(sys.executable)" 2>$null)".Trim() } catch {}
    $cands += @(Get-Command python -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
    foreach ($c in $cands) { if (Es-Python311 $c) { return $c } }
    return $null
}

$pyVenv = Join-Path $venvDir "Scripts\python.exe"
if ((Test-Path $venvDir) -and -not (Es-Python311 $pyVenv)) {
    Write-Host "      El entorno anterior no es de Python 3.11 o esta roto: se rehace." -ForegroundColor Gray
    Remove-Item -LiteralPath $venvDir -Recurse -Force
}
# Un entorno de la edicion anterior puede venir sin pip: se le pone, y si no se deja, se rehace
function Tiene-Pip {
    $ErrorActionPreference = 'Continue'
    & $pyVenv -m pip --version *> $null
    return $LASTEXITCODE -eq 0
}
if ((Test-Path $pyVenv) -and -not (Tiene-Pip)) {
    Write-Host "      Al entorno anterior le falta pip: se instala." -ForegroundColor Gray
    try { & $pyVenv -m ensurepip *> $null } catch {}
    if (-not (Tiene-Pip)) { Remove-Item -LiteralPath $venvDir -Recurse -Force }
}
if (-not (Test-Path $pyVenv)) {
    $pyBase = Buscar-Python311
    if (-not $pyBase -and (Get-Command winget -ErrorAction SilentlyContinue)) {
        Write-Host "[2/5] Instalando Python 3.11 (winget)..." -ForegroundColor Yellow
        try { & winget install -e --id Python.Python.3.11 --scope user --silent --accept-package-agreements --accept-source-agreements } catch {}
        $pyBase = Buscar-Python311
    }
    if (-not $pyBase) {
        Write-Host "[2/5] Instalando Python 3.11 (python.org)..." -ForegroundColor Yellow
        $pyExe = Join-Path $tmpDir "python-3.11.9-amd64.exe"
        Invoke-WebRequest -Uri "https://www.python.org/ftp/python/3.11.9/python-3.11.9-amd64.exe" -OutFile $pyExe -UseBasicParsing
        $firma = Get-AuthenticodeSignature $pyExe
        if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notlike "*Python Software Foundation*") {
            throw "El instalador de Python descargado no tiene una firma valida; no se ejecuta."
        }
        Start-Process -FilePath $pyExe -ArgumentList "/quiet", "InstallAllUsers=0", "Include_launcher=0", "PrependPath=0" -Wait
        $pyBase = Buscar-Python311
    }
    if (-not $pyBase) {
        throw "No se encontro Python 3.11. Instalalo desde https://www.python.org/downloads/release/python-3119/ y vuelve a ejecutar este instalador."
    }
    Write-Host "      Creando entorno aislado en $venvDir..." -ForegroundColor Gray
    & $pyBase -m venv $venvDir
    Comprobar "al crear el entorno de Python"
}
Write-Host "[2/5] Python listo: $pyVenv" -ForegroundColor Green

# PyTorch y ONNX Runtime necesitan el runtime de Visual C++, que un Windows limpio puede no traer
if (-not (Test-Path "$env:SystemRoot\System32\vcruntime140_1.dll") -or -not (Test-Path "$env:SystemRoot\System32\msvcp140.dll")) {
    Write-Host "      Instalando Microsoft Visual C++ Redistributable (pide permiso de administrador)..." -ForegroundColor Yellow
    $vc = Join-Path $tmpDir "vc_redist.x64.exe"
    Invoke-WebRequest -Uri "https://aka.ms/vs/17/release/vc_redist.x64.exe" -OutFile $vc -UseBasicParsing
    $firma = Get-AuthenticodeSignature $vc
    if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notlike "*Microsoft Corporation*") {
        throw "El redistribuible descargado no tiene una firma valida; no se ejecuta."
    }
    $p = Start-Process -FilePath $vc -ArgumentList "/install", "/quiet", "/norestart" -Verb RunAs -Wait -PassThru
    if ($p.ExitCode -notin 0, 1638, 3010) { throw "Visual C++ Redistributable no se instalo (codigo $($p.ExitCode))." }
    if ($p.ExitCode -eq 3010) { Write-Host "      Windows pide reiniciar para terminar de instalar Visual C++." -ForegroundColor Yellow }
}

# 3. Librerias con version y huella fijas (requirements-*.lock)
Write-Host "[3/5] Instalando librerias de IA (varios GB la primera vez)..." -ForegroundColor Yellow
$lockNombre = if ($usarCuda) { "requirements-nvidia.lock" } else { "requirements-directml.lock" }
$lock = if ($PSScriptRoot) { Join-Path $PSScriptRoot $lockNombre } else { "" }
if (-not $lock -or -not (Test-Path $lock)) {
    $lock = Join-Path $tmpDir $lockNombre
    Invoke-WebRequest -Uri "https://raw.githubusercontent.com/$Repo/main/flor_shell/instalador/$lockNombre" -OutFile $lock -UseBasicParsing
}
& $pyVenv -m pip --disable-pip-version-check install --quiet --upgrade pip
Comprobar "al actualizar pip"
# las tres variantes de onnxruntime comparten carpeta: si hay una que no toca, se quitan todas antes de instalar.
# Con la correcta ya puesta no se toca nada, para que repetir sin red no deje el entorno roto.
$ort = if ($usarCuda) { "onnxruntime-gpu" } else { "onnxruntime-directml" }
$hay = "$(& $pyVenv -c "import importlib.metadata as m; print(' '.join(sorted({d.metadata['Name'] for d in m.distributions() if d.metadata['Name'].startswith('onnxruntime')})))")".Trim()
if ($hay -and $hay -ne $ort) {
    & $pyVenv -m pip --disable-pip-version-check uninstall --quiet -y onnxruntime onnxruntime-gpu onnxruntime-directml
    Comprobar "al quitar la version anterior de onnxruntime"
}
& $pyVenv -m pip --disable-pip-version-check install --progress-bar off --no-deps --require-hashes -r $lock
Comprobar "al instalar las librerias"
$proveedor = if ($usarCuda) { "CUDAExecutionProvider" } else { "DmlExecutionProvider" }
& $pyVenv -c "import sys, onnxruntime as o; sys.exit(0 if sys.argv[1] in o.get_available_providers() else 1)" $proveedor
Comprobar "al comprobar la grafica ($proveedor no esta disponible)"

# 4. Codigo del sidecar (viene con el programa; si no, se baja del repositorio)
if (-not (Test-Path (Join-Path $gpuDir "studio\partes.py"))) {
    Write-Host "[4/5] Descargando el codigo del sidecar..." -ForegroundColor Yellow
    $repoZip = Join-Path $tmpDir "repo.zip"
    Invoke-WebRequest -Uri "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile $repoZip -UseBasicParsing
    $repoExt = Join-Path $tmpDir "repo"
    if (Test-Path $repoExt) { Remove-Item $repoExt -Recurse -Force }
    Expand-Archive -Path $repoZip -DestinationPath $repoExt -Force
    $raiz = Get-ChildItem $repoExt -Directory | Select-Object -First 1
    Copy-Item (Join-Path $raiz.FullName "sidecar\*") $gpuDir -Recurse -Force
} else {
    Write-Host "[4/5] Codigo del sidecar ya presente." -ForegroundColor Green
}

# 5. Modelos (GitHub Release + Hugging Face), comprobados por su huella SHA-256
Write-Host "[5/5] Descargando modelos de IA en $modelosDir..." -ForegroundColor Yellow
$baseUrl = "https://github.com/$Repo/releases/download/$ReleaseTag"
$huellas = @{
    "lineas.onnx"                = "af4ac23a759b095803828dcae776084272b4e2595eab0d1e6e132df377f22005"
    "anime_6B.pth"               = "f872d837d3c90ed2e05227bed711af5671a6fd1c9f7d7e91c911a61f155e99da"
    "partes-piel-ropa-pelo.onnx" = "b3764c6a44e6e51089ce1e8dd007c4276099f7d4eac88aae1d73b339de6be5f2"
    "partes-14clases.onnx"       = "8c2f1e1ab3be487b51b9ca666b8b2c0e63e56f7fbe04d950d80b77bec1a68ae3"
    "isnet-anime.onnx"           = "f15622d853e8260172812b657053460e20806f04b9e05147d49af7bed31a6e99"
    "lama_fp32.onnx"             = "1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6"
    "instancias-anime.onnx"      = "8826c0b7f1785f78c8a9f5f4804f227c7cadc7770b7ecb629a8a7da394703433"
    "sam_vit_b.pth"              = "ec2df62732614e57411cdcf32a23ffdf28910380d03139ee0f4fcbe91eb8c912"
    "partes-dino.pt"             = "0480d3a9154e3fb2837e6897a723c7d4be71087db1eb97da5e1f6f5e438aef4f"
    "partes-dino-2.pt"           = "2a646b74e43760d68fb13b814210cf9452f7590e04b0b8da18db0373b89cf9d3"
    "partes-dino-3.pt"           = "ab4f363d42e6bacc2700a306838d95f16adb04dfd3bb577482e5c5e2de850c92"
    "partes-dino.dml.onnx"       = "e20a08a5955346893166d0dbc5a2ce4a3e9505fa6807a8e5c94eb07111f8bb83"
    "partes-dino-2.dml.onnx"     = "97e06402f528e94851319407b9bfffb38b9140cee105225a43ede60c4ee9cf85"
    "partes-dino-3.dml.onnx"     = "b41f8f01a4edc92820f5fed78b274c93b35e1805a539fb3a24d989192e2413bd"
}

function Descargar-Modelo($nombre) {
    $dest = Join-Path $modelosDir $nombre
    if ((Test-Path $dest) -and (Get-FileHash $dest -Algorithm SHA256).Hash -eq $huellas[$nombre]) {
        Write-Host "      [OK] $nombre" -ForegroundColor DarkGreen
        return
    }
    $tmp = "$dest.tmp"
    Write-Host "      Descargando $nombre..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri "$baseUrl/$nombre" -OutFile $tmp -UseBasicParsing
    if ((Get-FileHash $tmp -Algorithm SHA256).Hash -ne $huellas[$nombre]) {
        Remove-Item -LiteralPath $tmp -Force
        throw "$nombre llego danado o no es el publicado. Vuelve a ejecutar este instalador."
    }
    Move-Item -LiteralPath $tmp -Destination $dest -Force
}

$modelos = @("lineas.onnx", "anime_6B.pth", "partes-piel-ropa-pelo.onnx", "partes-14clases.onnx",
             "isnet-anime.onnx", "lama_fp32.onnx", "instancias-anime.onnx", "sam_vit_b.pth", "partes-dino.pt")
# partes-dino.pt tambien en DirectML: sin el, mascaras.py no activa Mirada
$modelos += if ($usarCuda) { "partes-dino-2.pt", "partes-dino-3.pt" } else { "partes-dino.dml.onnx", "partes-dino-2.dml.onnx", "partes-dino-3.dml.onnx" }
foreach ($m in $modelos) { Descargar-Modelo $m }

# CLIP y GroundingDINO: solo los pesos safetensors y su configuracion, de una revision fija
Write-Host "      Comprobando CLIP y GroundingDINO (Hugging Face)..." -ForegroundColor Cyan
$pyHf = @'
import sys
from pathlib import Path
from huggingface_hub import snapshot_download
for repo, rev, carpeta in [('openai/clip-vit-large-patch14', '32bd64288804d66eefd0ccbe215aa642df71cc41', 'clip-vit-large-patch14'),
                           ('IDEA-Research/grounding-dino-base', '12bdfa3120f3e7ec7b434d90674b3396eccf88eb', 'grounding-dino-base')]:
    snapshot_download(repo_id=repo, revision=rev, local_dir=str(Path(sys.argv[1]) / carpeta),
                      allow_patterns=['*.json', '*.txt', 'model.safetensors'])
    print('      [OK]', carpeta)
'@
$hfScript = Join-Path $tmpDir "hf.py"
[IO.File]::WriteAllText($hfScript, $pyHf)
& $pyVenv $hfScript $modelosDir
Comprobar "al descargar CLIP / GroundingDINO"

# Lanzador del sidecar (rutas relativas: una ruta con tildes en ASCII quedaba rota)
$cmdPath = Join-Path $sidecarDir "flor-estudio-sidecar.cmd"
$cmdBody = "@echo off`r`n`"%~dp0..\python-env\Scripts\python.exe`" `"%~dp0gpu\flor_sidecar.py`" %*`r`n"
[IO.File]::WriteAllText($cmdPath, $cmdBody, [System.Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $gpuDir "python.txt"), $pyVenv, (New-Object System.Text.UTF8Encoding($false)))  # sin BOM: Rust no lo quita

# La app busca en %LOCALAPPDATA%\FlorDeNoche y junto a su .exe; solo otra carpeta necesita variables
if ($BaseDir.TrimEnd('\') -ne "$env:LOCALAPPDATA\FlorDeNoche" -and -not (Test-Path (Join-Path $BaseDir "flor_shell.exe"))) {
    [Environment]::SetEnvironmentVariable("FLOR_SIDECAR", $cmdPath, "User")
    [Environment]::SetEnvironmentVariable("FLOR_MODELS_DIR", $modelosDir, "User")
    [Environment]::SetEnvironmentVariable("FLOR_PYTHON", $pyVenv, "User")
}

Remove-Item $tmpDir -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Green
Write-Host "  LISTO! Crear con IA + Mirada instalado correctamente." -ForegroundColor Green
Write-Host "  Reinicia Wallposelenia Studio para usar Crear." -ForegroundColor Green
Write-Host "==============================================================" -ForegroundColor Green
