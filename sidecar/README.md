# Sidecar «Crear con IA»

Pipeline que convierte una ilustración estática en una escena viva de Wallposelenia (`escena.json` + capas, huesos y efectos automáticos).

## Qué hay aquí

- **30 módulos abiertos (`.py`):**
  - **Escena y movimiento:** `generar_escena.py`, `huesos.py`, `mechones.py`, `piezas.py`, `pelo_frontal.py`, `vuelo.py`
  - **Efectos automáticos:** `efectos_fondo.py` (agua, plantas, `ondas`, `mariposas`, `aurora`, `haces`), `orbita.py` (lunas en órbita), `fuegos.py` (pirotecnia), `detectar_lunas.py`
  - **Análisis y refinado:** `accesorios.py`, `armas_gemas.py`, `mascaras.py`, `personajes.py`, `segmentar.py`, `rellenar.py`, `separar_fondo.py`, `instancias.py`, `refinar_cuello.py`, `refinar_piel.py`, `recuperar_color.py`, `calidad.py`
- **Mirada (módulo nativo compilado, propietario):**
  - `studio/partes.cp311-win_amd64.pyd` — binario nativo x64 (Python 3.11, Windows) listo para ejecutarse sin exponer el código fuente de la red ni su lógica de entrenamiento.
  - `studio/partes.pyi` — firmas de tipos públicas para editores e IDEs.
  - *Derechos reservados:* prohibida la ingeniería inversa o redistribución independiente de `partes.cp311-win_amd64.pyd` y de sus pesos entrenados.
