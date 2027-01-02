# Construye el instalador publico NSIS: WallposeleniaSetup-<Version>.exe
# Uso: .\construir_instalador.ps1 [-Version v1-beta] [-Etiqueta "v1 Beta"] [-SinCompilar]
param(
    [string]$Version = 'v1.0.1-beta',
    [string]$Etiqueta = 'v1.0.1 Beta',
    [switch]$SinCompilar
)
$ErrorActionPreference = 'Stop'

$instDir = $PSScriptRoot
$root    = Split-Path $instDir -Parent
$wsRoot  = Split-Path $root -Parent
$stage   = Join-Path $instDir 'stage'
$dist    = Join-Path $instDir 'dist'
$basePtrp = 'C:\personalizacion\ptrp-instalar'

# 1. Compilar flor_shell.exe en modo publico (sin yt-dlp)
if (-not $SinCompilar) {
    Write-Host "[1/4] Compilando flor_shell.exe (--release --features publico)..." -ForegroundColor Cyan
    Push-Location $root
    try {
        cargo build --release --features publico
        if ($LASTEXITCODE -ne 0) { throw "cargo build fallo con codigo $LASTEXITCODE" }
    } finally { Pop-Location }
}

$exe = Join-Path $wsRoot 'target\release\flor_shell.exe'
if (-not (Test-Path $exe)) { $exe = Join-Path $root 'target\release\flor_shell.exe' }
if (-not (Test-Path $exe)) { throw "No encontre flor_shell.exe compilado" }

# 2. Preparar carpeta limpia de staging (cero archivos personales ni dev.json)
Write-Host "[2/4] Preparando staging limpio en $stage..." -ForegroundColor Cyan
if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage, (Join-Path $stage 'motor'), (Join-Path $stage 'scripts'), $dist | Out-Null

Copy-Item -LiteralPath $exe -Destination (Join-Path $stage 'flor_shell.exe') -Force
foreach ($doc in 'README.md', 'GUIA_LUMA.md', 'LICENSE.txt', 'PRIVACY.md', 'THIRD_PARTY_LICENSES.txt', 'CHANGELOG.md') {
    Copy-Item -LiteralPath (Join-Path $root $doc) -Destination (Join-Path $stage $doc) -Force
}
Copy-Item -LiteralPath (Join-Path $instDir 'guia_luma.html') -Destination (Join-Path $stage 'guia_luma.html') -Force
foreach ($f in 'instalar-crear-ia.ps1', 'requirements-directml.lock', 'requirements-nvidia.lock') {
    Copy-Item -LiteralPath (Join-Path $instDir $f) -Destination (Join-Path $stage $f) -Force
}

# Sidecar abierto (incluye Mirada partes.py + efectos_fondo.py) para «Crear con IA»
$sidecarSrc = Join-Path $wsRoot 'sidecar'
if (Test-Path $sidecarSrc) {
    $sidecarDst = Join-Path $stage 'sidecar\gpu'
    New-Item -ItemType Directory -Force (Join-Path $sidecarDst 'studio') | Out-Null
    Copy-Item -LiteralPath (Join-Path $sidecarSrc 'flor_sidecar.py') -Destination (Join-Path $sidecarDst 'flor_sidecar.py') -Force
    Get-ChildItem (Join-Path $sidecarSrc 'studio') -Filter '*.py' -File | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $sidecarDst "studio\$($_.Name)") -Force
    }
}

# Motor: plantillas base + nuestro motor especializado vivo (sin parches ni respaldos de desarrollo)
$motorBase = Join-Path $basePtrp 'motor'
if (Test-Path $motorBase) {
    Get-ChildItem $motorBase -File | Where-Object { $_.Name -notmatch '\.antes|\.bak|parche|LEEME\.md' } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stage "motor\$($_.Name)") -Force }
}
Get-ChildItem (Join-Path $root 'motor') -File | Where-Object { $_.Name -notmatch '\.antes|\.bak|parche|LEEME\.md' } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stage "motor\$($_.Name)") -Force }

# En v1 Beta todo corre en Rust nativo (widgets, paleta, lectura, portadas, optimizar): no se empaquetan scripts Python.
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$utf8Bom   = New-Object System.Text.UTF8Encoding($true)
# Copia UTF-8 con BOM para que NSIS MUI_PAGE_LICENSE muestre tildes y comillas sin mojibake
[IO.File]::WriteAllText((Join-Path $instDir 'arte\LICENSE_nsis.txt'), [IO.File]::ReadAllText((Join-Path $root 'LICENSE.txt'), $utf8NoBom), $utf8Bom)
[IO.File]::WriteAllText((Join-Path $stage 'version.json'), ("{`"version`": `"$Version`", `"etiqueta`": `"$Etiqueta`", `"repo`": `"Katharos91/wallposelenia`"}"), $utf8NoBom)

# Fondo procedural de muestra 100% original (sin arte de terceros)
$muestraSrc = Join-Path $instDir 'muestra\aurora-nocturna'
if (Test-Path $muestraSrc) {
    $muestraDst = Join-Path $stage 'muestra\aurora-nocturna'
    New-Item -ItemType Directory -Force $muestraDst | Out-Null
    Copy-Item -Path (Join-Path $muestraSrc '*') -Destination $muestraDst -Recurse -Force
}

# 3. Buscar makensis.exe (local portable primero, luego sistema)
$localNsis = Get-ChildItem (Join-Path $instDir 'tools') -Recurse -Filter 'makensis.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
$makensis = @(
    $localNsis,
    (Get-Command makensis -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
    'C:\Program Files (x86)\NSIS\makensis.exe',
    'C:\Program Files\NSIS\makensis.exe'
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $makensis) { throw "No encuentro makensis.exe (instala NSIS o ponlo en instalador\tools)" }

# 4. Compilar instalador NSIS
$outExe = Join-Path $dist "WallposeleniaSetup-$Version.exe"
Write-Host "[3/4] Empaquetando instalador NSIS -> $outExe..." -ForegroundColor Cyan
& $makensis /V2 /INPUTCHARSET UTF8 "/DAPP_VERSION=$Etiqueta" "/DSTAGE_DIR=$stage" "/DOUT_FILE=$outExe" (Join-Path $instDir 'WallposeleniaSetup.nsi')
if ($LASTEXITCODE -ne 0) { throw "makensis fallo con codigo $LASTEXITCODE" }

# 5. Calcular SHA256 y resumen
$info = Get-Item -LiteralPath $outExe
$sha  = (Get-FileHash -LiteralPath $outExe -Algorithm SHA256).Hash
[IO.File]::WriteAllText("$outExe.sha256", "$sha  $($info.Name)`n", $utf8NoBom)
Write-Host "[4/4] LISTO: $($info.FullName)" -ForegroundColor Green
Write-Host ("      Tamaño: {0:N2} MB | SHA256: {1}" -f ($info.Length / 1MB), $sha) -ForegroundColor Green
