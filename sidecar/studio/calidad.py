# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Calidad de la lámina de entrada: resolución, compresión JPEG, nitidez y trazo del dibujo.

WHY (2026-09-25, el usuario: "la IA debe identificar las imágenes con menos calidad y trazos"): el
pipeline trataba igual una ilustración limpia que un JPEG machacado de Pinterest. El tamaño en píxeles
engaña: la Navia de referencia mide 4000x2000 pero pesa 0.97 MB (0.12 bytes por píxel), así que su
detalle real es mucho menor y está llena de bloques de 8x8. Esto lo mide para que `mejorar_imagen`
decida (subir resolución, o bajarla para limpiar bloques) y queda en calidad.json del proyecto.
"""
import cv2
import numpy as np

# Medidas a 1024 px de ancho: así los umbrales no dependen del tamaño de la lámina.
ANCHO_MEDIDA = 1024
# bordes de bloque 18 % más marcados que el resto = JPEG muy comprimido. Medido (25-09): la Navia de
# referencia (4000 px en 0.97 MB) da 1.24; el resto de láminas del usuario y las de FLUX, 1.00-1.11.
BLOQUES_ALTO = 1.18
NITIDEZ_BAJA = 60.0    # varianza del laplaciano a 1024 px; las láminas limpias del banco dan >150
# fracción de píxeles de línea oscura fina. ponytail: aún no separa bien (medido 0.004-0.031 en láminas que
# todas tienen línea); solo avisa en el extremo. Afinarlo con láminas pintadas sin línea.
TRAZO_DEBIL = 0.004


def _bloques_jpeg(gris):
    """Cuánto más saltan los píxeles en las fronteras de la rejilla 8x8 que dentro de los bloques.
    ~1.0 sin compresión visible; >1.25, bloques que se ven. Se mide en la imagen ORIGINAL (sin escalar),
    que es donde está la rejilla."""
    g = gris.astype(np.float32)
    dx = np.abs(np.diff(g, axis=1))
    col = np.arange(dx.shape[1])
    borde, dentro = dx[:, col % 8 == 7].mean(), dx[:, col % 8 != 7].mean()
    return float(borde / max(dentro, 1e-3))


def medir(bgr, bytes_archivo=None):
    """dict con las medidas, el nivel ('alta' | 'media' | 'baja') y avisos para la persona."""
    h, w = bgr.shape[:2]
    gris = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    bloques = _bloques_jpeg(gris)
    peq = cv2.resize(gris, (ANCHO_MEDIDA, round(ANCHO_MEDIDA * h / w)), interpolation=cv2.INTER_AREA)
    nitidez = float(cv2.Laplacian(peq, cv2.CV_32F).var())
    # trazo: líneas oscuras finas (black-hat) que además son borde
    fino = cv2.morphologyEx(peq, cv2.MORPH_BLACKHAT, np.ones((5, 5), np.uint8)) > 25
    trazo = float((fino & (cv2.Canny(peq, 60, 160) > 0)).mean())
    bpp = round(bytes_archivo / (h * w), 3) if bytes_archivo else None
    avisos = []
    if min(h, w) < 900:
        avisos.append(f'resolución baja ({w}x{h}): se sube con ESRGAN antes de recortar')
    if bloques > BLOQUES_ALTO:
        avisos.append(f'JPEG muy comprimido (bloques {bloques:.2f}): se limpia antes de recortar')
    if nitidez < NITIDEZ_BAJA:
        avisos.append(f'imagen blanda (nitidez {nitidez:.0f}): bordes de recorte menos precisos')
    if trazo < TRAZO_DEBIL:
        avisos.append(f'poco trazo a línea ({100 * trazo:.1f} %): los bordes que salen del dibujo (flequillo, '
                      f'piel) se apoyan menos en las líneas')
    malos = sum([min(h, w) < 900, bloques > BLOQUES_ALTO, nitidez < NITIDEZ_BAJA])
    return {'ancho': w, 'alto': h, 'bytes_por_pixel': bpp, 'bloques_jpeg': round(bloques, 3),
            'nitidez': round(nitidez, 1), 'trazo': round(trazo, 4),
            'nivel': 'alta' if malos == 0 else ('media' if malos == 1 else 'baja'), 'avisos': avisos}


def demo():
    rng = np.random.default_rng(0)
    # una "ilustración" limpia: fondo liso con líneas negras finas
    limpia = np.full((800, 1200, 3), 200, np.uint8)
    for k in range(40):
        y = int(rng.integers(0, 800))
        cv2.line(limpia, (0, y), (1199, (y + 300) % 800), (20, 20, 20), 2)
    m = medir(limpia)
    assert m['bloques_jpeg'] < BLOQUES_ALTO and m['trazo'] > TRAZO_DEBIL, m
    # la misma, machacada en JPEG de calidad 10
    ok, buf = cv2.imencode('.jpg', cv2.GaussianBlur(limpia, (0, 0), 0.8) + rng.integers(0, 12, limpia.shape, dtype=np.uint8),
                           [cv2.IMWRITE_JPEG_QUALITY, 8])
    mala = medir(cv2.imdecode(buf, cv2.IMREAD_COLOR), len(buf))
    assert mala['bloques_jpeg'] > m['bloques_jpeg'], (mala, m)
    # pequeña
    assert 'resolución baja' in ' '.join(medir(cv2.resize(limpia, (600, 400)))['avisos'])
    print('ok: calidad', m['nivel'], '| jpeg', mala['bloques_jpeg'], mala['nivel'])


if __name__ == '__main__':
    demo()
