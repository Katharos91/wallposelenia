# Arma los tres paquetes que descarga instalar-crear-ia.ps1 y los sube a la release.
# Uso (en el PC que ya tiene los modelos, con GitHub CLI y "gh auth login" hecho):
#   powershell -ExecutionPolicy Bypass -File .\publicar-modelos.ps1
#   -SoloArmar  crea los .zip sin subirlos
param(
    [string]$ModelosDir = "$env:LOCALAPPDATA\FlorDeNoche\modelos",
    [string]$Salida = "$env:TEMP\wallposelenia-modelos",
    [string]$Tag = 'v1-beta',
    [string]$Repo = 'Katharos91/wallposelenia',
    [string]$Tar = "$env:SystemRoot\System32\tar.exe",   # bsdtar de Windows: Compress-Archive falla con archivos grandes
    [switch]$SoloArmar
)
$ErrorActionPreference = 'Stop'

# Solo pesos (fuera respaldos .bak/.antes). CLIP y GroundingDINO son carpetas: se bajan de HuggingFace.
$pesos = @(Get-ChildItem -LiteralPath $ModelosDir -File | Where-Object { $_.Extension -in '.onnx', '.pth', '.pt' } | ForEach-Object Name)

$redes = '', '-2', '-3'
$paquetes = [ordered]@{
    'Wallposelenia-Modelos-Base.zip'        = @($pesos | Where-Object { $_ -notlike 'partes-dino*' })
    'Wallposelenia-Modelos-Mirada-CUDA.zip' = @($redes | ForEach-Object { "partes-dino$_.pt" })
    # partes-dino.pt tambien aqui: sin el, mascaras.py no activa Mirada, y es el respaldo por procesador
    'Wallposelenia-Modelos-Mirada-DML.zip'  = @('partes-dino.pt') + @($redes | ForEach-Object { "partes-dino$_.dml.onnx" })
}

$obligatorios = 'sam_vit_b.pth', 'isnet-anime.onnx', 'instancias-anime.onnx', 'anime_6B.pth', 'lama_fp32.onnx'
$faltan = @(@($obligatorios) + @($paquetes['Wallposelenia-Modelos-Mirada-CUDA.zip']) + @($paquetes['Wallposelenia-Modelos-Mirada-DML.zip']) |
    Where-Object { $_ -notin $pesos } | Select-Object -Unique)
if ($faltan) { throw "Faltan modelos en ${ModelosDir}: $($faltan -join ', ')" }

New-Item -ItemType Directory -Force $Salida | Out-Null
$zips = foreach ($nombre in $paquetes.Keys) {
    $zip = Join-Path $Salida $nombre
    Write-Host "`n$nombre : $($paquetes[$nombre] -join ', ')"
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
    $archivos = $paquetes[$nombre]
    & $Tar -a -c -f $zip -C $ModelosDir @archivos
    if ($LASTEXITCODE) { throw "No pude crear $nombre" }
    if ((Get-Item -LiteralPath $zip).Length -ge 2GB) { throw "$nombre pesa 2 GB o mas y GitHub no lo acepta" }
    $zip
}

if ($SoloArmar) { Write-Host "`nListo en $Salida (sin subir)."; return }
Write-Host "`nVas a PUBLICAR estos pesos en https://github.com/$Repo (publico). Revisa la lista y sus licencias."
if ((Read-Host 'Escribe SI para subirlos') -cne 'SI') { Write-Host "No se subio nada. Los .zip estan en $Salida."; return }
& gh release upload $Tag @zips --repo $Repo --clobber
if ($LASTEXITCODE) { throw 'gh no pudo subir los paquetes' }
Write-Host 'Subidos.'
