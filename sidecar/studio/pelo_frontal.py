# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""El pelo en su propia capa, delante del cuerpo (documento de especificaciones §6: fondo | espectro |
cuerpo | CABELLO FRONTAL | widgets).

WHY (2026-09-25, punto 1 del documento, aprobado): pelo y cuerpo eran UNA textura, así que al mecerse
el flequillo o un mechón el shader arrastraba también la piel y la ropa que tocan (la frente se
estiraba con el flequillo). Separados, cada uno se mueve con lo suyo y el pelo pasa POR ENCIMA.

Deja en el proyecto:
  - pelo_rgba.png: solo el pelo (color de col_cuerpo, alfa de la figura por el pelo).
  - cuerpo_sin_pelo.png: la figura sin el pelo. Debajo del pelo que tapa cuerpo (flequillo sobre la
    frente, melena sobre la espalda) se rellena con los colores de alrededor; debajo del pelo que tapa
    FONDO (la melena al viento fuera de la silueta) queda transparente y se ve el fondo.
col_cuerpo.png no se toca: el motor viejo (el del estudio sin actualizar) sigue usándolo tal cual.
"""
from pathlib import Path

import cv2
import numpy as np

# Pelo "sobre cuerpo" = a menos de esto (fracción del lado mayor) de figura que no es pelo. Al mecerse,
# el pelo solo destapa unos píxeles junto a su borde: basta con rellenar esa franja.
FRANJA = 0.015


def rellenar(bgr, hueco):
    """Rellena `hueco` (bool) con los colores de alrededor, de lo grueso a lo fino (pull-push).
    WHY esto y no LaMa: lo que se destapa son franjas de pocos píxeles junto al pelo; un promedio
    multiescala de lo que rodea basta y tarda milisegundos, no minutos en CPU."""
    peso = (~hueco).astype(np.float32)
    col = bgr.astype(np.float32) * peso[..., None]
    niveles = []
    while min(peso.shape) > 4:
        niveles.append((col, peso))
        col, peso = cv2.pyrDown(col), cv2.pyrDown(peso)
    lleno = col / np.maximum(peso, 1e-6)[..., None]
    for col, peso in reversed(niveles[1:]):
        lleno = cv2.resize(lleno, (col.shape[1], col.shape[0]), interpolation=cv2.INTER_LINEAR)
        propio = np.clip(peso * 4, 0, 1)[..., None]      # donde hay dato propio, manda el dato
        lleno = col / np.maximum(peso, 1e-6)[..., None] * propio + lleno * (1 - propio)
    # el nivel fino solo agranda: dentro del hueco no tiene dato propio y fuera se copia bgr
    lleno = cv2.resize(lleno, hueco.shape[::-1], interpolation=cv2.INTER_LINEAR)
    return np.where(hueco[..., None], np.clip(lleno, 0, 255), bgr).astype(np.uint8)


def separar(cuerpo_bgra, pelo):
    """(cuerpo_sin_pelo, pelo_bgra), ambos BGRA del tamaño del cuerpo. `pelo` uint8 0-255 (máscara)."""
    h, w = pelo.shape
    alfa = cuerpo_bgra[:, :, 3]
    figura = alfa > 127
    es_pelo = (pelo > 127) & figura
    # la capa de pelo: alfa de la figura por lo que es pelo (borde suave de 1 px, como el recorte)
    suave = cv2.GaussianBlur(es_pelo.astype(np.float32), (0, 0), 0.8)
    pelo_bgra = cuerpo_bgra.copy()
    pelo_bgra[:, :, 3] = (alfa.astype(np.float32) * suave).astype(np.uint8)
    # debajo del pelo: cuerpo donde está cerca de figura que no es pelo; fuera de eso, transparente
    r = max(2, int(FRANJA * max(h, w)))                   # alcance en píxeles a cada lado
    k = np.ones((2 * r + 1, 2 * r + 1), np.uint8)
    sobre_cuerpo = es_pelo & (cv2.dilate((figura & ~es_pelo).astype(np.uint8), k) > 0)
    cuerpo = cuerpo_bgra.copy()
    cuerpo[:, :, :3] = rellenar(cuerpo_bgra[:, :, :3], es_pelo | ~figura)
    cuerpo[:, :, 3] = np.where(es_pelo & ~sobre_cuerpo, 0, alfa)
    return cuerpo, pelo_bgra


def generar(proyecto):
    """Escribe las dos capas en el proyecto. False si no hay máscara de pelo o cuerpo."""
    proyecto = Path(proyecto)
    cuerpo = cv2.imread(str(proyecto / 'col_cuerpo.png'), cv2.IMREAD_UNCHANGED)
    mascaras = cv2.imread(str(proyecto / 'mascaras.png'), cv2.IMREAD_UNCHANGED)
    if cuerpo is None or cuerpo.ndim != 3 or cuerpo.shape[2] != 4 or mascaras is None:
        return False
    pelo = mascaras[:, :, 2] if mascaras.ndim == 3 else mascaras          # BGR: R = pelo
    if pelo.shape != cuerpo.shape[:2]:
        pelo = cv2.resize(pelo, cuerpo.shape[1::-1], interpolation=cv2.INTER_NEAREST)
    if (pelo > 127).sum() < 64:
        return False
    sin_pelo, capa = separar(cuerpo, pelo)
    cv2.imwrite(str(proyecto / 'cuerpo_sin_pelo.png'), sin_pelo)
    cv2.imwrite(str(proyecto / 'pelo_rgba.png'), capa)
    return True


def demo():
    # una figura: torso (ropa roja) con una melena encima que sale por la izquierda fuera de la silueta
    h, w = 200, 300
    cuerpo = np.zeros((h, w, 4), np.uint8)
    cuerpo[60:200, 100:220] = (40, 40, 200, 255)          # torso
    cuerpo[40:180, 60:130, :3] = (30, 20, 20)             # melena oscura...
    cuerpo[40:180, 60:130, 3] = 255                       # ...que sale de la silueta por la izquierda
    pelo = np.zeros((h, w), np.uint8)
    pelo[40:180, 60:130] = 255
    sin_pelo, capa = separar(cuerpo, pelo)
    assert capa[100, 110, 3] == 255 and capa[100, 180, 3] == 0, 'la capa de pelo es solo el pelo'
    assert sin_pelo[100, 65, 3] == 0, 'melena sobre el fondo: debajo no hay cuerpo'
    assert sin_pelo[100, 127, 3] == 255, 'melena sobre el torso, junto a lo que se ve: debajo sigue el cuerpo'
    assert sin_pelo[100, 127, 2] > 150, f'relleno del color de alrededor (rojo), no del pelo: {sin_pelo[100, 127]}'
    print('ok: pelo en su capa, cuerpo debajo relleno donde hay cuerpo')


if __name__ == '__main__':
    demo()
