# Sidecar «Crear con IA» + Mirada (100 % Open Source)

Pipeline completo de Wallposelenia Studio que convierte cualquier ilustración estática en una escena animada en tiempo real (`escena.json` + capas, huesos, pelo, ropa y efectos automáticos).

## Qué incluye (31 módulos abiertos en Python)

- **Mirada (`studio/partes.py`):** segmentación semántica de 14 clases para ilustración anime con voto de 3 redes DINOv2 (CUDA automático en NVIDIA ≥ 6 GB y DirectML automático en AMD Radeon / Intel).
- **Escena y movimiento:** `generar_escena.py`, `preparar.py`, `flor_sidecar.py`, `huesos.py`, `mechones.py`, `piezas.py`, `pelo_frontal.py`, `vuelo.py`.
- **Efectos automáticos:** `efectos_fondo.py` (agua, plantas, `ondas`, `mariposas`, `aurora`, `haces`), `orbita.py` (lunas en órbita), `fuegos.py` (pirotecnia), `detectar_lunas.py`.
- **Análisis y refinado:** `accesorios.py`, `armas_gemas.py`, `mascaras.py`, `personajes.py`, `segmentar.py`, `rellenar.py`, `separar_fondo.py`, `instancias.py`, `refinar_cuello.py`, `refinar_piel.py`, `recuperar_color.py`, `calidad.py`.

## Instalación automática en 1 clic

Marca la casilla **«Crear con IA + Mirada»** en el instalador de la [última versión](https://github.com/Katharos91/wallposelenia/releases), o ejecuta en PowerShell:

```powershell
irm https://raw.githubusercontent.com/Katharos91/wallposelenia/main/flor_shell/instalador/instalar-crear-ia.ps1 | iex
```

---
<sub>© 2026 Mistic_Labs / Katharos91 · Licencia MIT (conservar encabezado de atribución en derivados).</sub>
