# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Relleno del fondo detrás de la figura con LaMa (fase 2, punto 1; 2026-09-24).

WHY: el relleno era cv2.inpaint (Telea) a 1024 px: una mancha borrosa con la forma de la figura. Con
el paralaje, al separarse figura y fondo asomaba esa silueta, así que el paralaje se dejó corto a
propósito (ver shader.glsl). LaMa continúa el fondo (texturas, líneas, cielo) dentro del hueco.
El ONNX es de entrada fija 512x512: una pasada global (la lámina entera a 512) para el interior de la
figura, que casi nunca se ve, y pasadas de detalle en casillas de CASILLA px sobre el borde de la
silueta, que es lo que el paralaje destapa.
"""
from pathlib import Path

import cv2
import numpy as np

LAMA = 'lama_fp32.onnx'
LADO = 512
CASILLA = 1024        # px de la lámina por casilla de detalle (a 512: la mitad de resolución)


def _sesion(models_dir=None):
    import torch  # noqa: F401  WHY primero: carga las DLL de CUDA; sin ellas onnxruntime cae a CPU (168 s)
    import onnxruntime as ort
    from studio.download_models import MODELS_DIR
    p = (Path(models_dir) if models_dir else MODELS_DIR) / LAMA
    if not p.exists():
        return None
    o = ort.SessionOptions()
    o.enable_cpu_mem_arena = False   # menos memoria de golpe (ver partes._piel_olvidada); misma imagen
    from studio import sesion_onnx
    return sesion_onnx(p, o)


def _lama(ses, img, hueco):
    """img 512x512 BGR uint8 y hueco 512x512 bool -> 512x512 BGR uint8 rellenado."""
    # WHY contraste 0.9 (28-12-2026): con blancos puros o zonas muy oscuras LaMa sacaba puntos y manchas de colores (guadana)
    x = (cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32).transpose(2, 0, 1)[None] / 255 - .5) * .9 + .5
    # WHY tapar el hueco: esta exportación no lo tapa por dentro y LaMa "reconstruía" lo que veía debajo
    # (en la nieve quedaba el bajo del abrigo rojo dentro del relleno).
    x = x * (1 - hueco.astype(np.float32))[None, None]
    y = ses.run(None, {'image': x, 'mask': hueco.astype(np.float32)[None, None]})[0][0].transpose(1, 2, 0)
    if y.max() <= 2:                   # según la exportación sale en 0-1 o en 0-255
        y = y * 255
    y = (y - 127.5) / .9 + 127.5
    return cv2.cvtColor(np.clip(y, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)


def _cuadrado(img, hueco):
    """Lleva img/hueco (cualquier tamaño) a 512x512 conservando la proporción; devuelve también cómo deshacerlo."""
    h, w = hueco.shape
    esc = LADO / max(h, w)
    nw, nh = max(1, round(w * esc)), max(1, round(h * esc))
    i = cv2.copyMakeBorder(cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA), 0, LADO - nh, 0, LADO - nw,
                           cv2.BORDER_REFLECT)
    # WHY reflejar también el hueco: el relleno de la imagen refleja el borde de abajo, que en la nieve
    # es el abrigo; sin marcar ese reflejo como hueco, LaMa lo veía y lo continuaba hacia arriba.
    m = cv2.copyMakeBorder(cv2.resize(hueco.astype(np.uint8), (nw, nh), interpolation=cv2.INTER_NEAREST),
                           0, LADO - nh, 0, LADO - nw, cv2.BORDER_REFLECT) > 0
    return i, m, (nw, nh)


def casillas(hueco, casilla=CASILLA):
    """(x0, y0) de las casillas que tocan el borde del hueco (ni vacías ni llenas), solapadas un 25 %."""
    h, w = hueco.shape
    if max(h, w) <= casilla:
        return []
    paso = int(casilla * 0.75)
    xs = sorted({min(x, w - casilla) for x in range(0, max(1, w - casilla) + paso, paso)}) if w > casilla else [0]
    ys = sorted({min(y, h - casilla) for y in range(0, max(1, h - casilla) + paso, paso)}) if h > casilla else [0]
    fuera = []
    for y0 in ys:
        for x0 in xs:
            f = hueco[y0:y0 + casilla, x0:x0 + casilla].mean()
            if 0.02 < f < 0.98:
                fuera.append((x0, y0))
    return fuera


def rellenar(img, hueco, models_dir=None):
    """img BGR de la lámina y hueco bool (la figura, ya dilatada) -> relleno BGR del tamaño de img, o None."""
    ses = _sesion(models_dir)
    if ses is None:
        return None
    h, w = hueco.shape
    i, m, (nw, nh) = _cuadrado(img, hueco)
    glob = cv2.resize(_lama(ses, i, m)[:nh, :nw], (w, h), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    c = min(CASILLA, max(h, w))
    acum = np.zeros((h, w, 3), np.float32)
    pesos = np.zeros((h, w), np.float32)
    for x0, y0 in casillas(hueco, c):
        trozo, hueco_t = img[y0:y0 + c, x0:x0 + c], hueco[y0:y0 + c, x0:x0 + c]
        # WHY el tamaño real del trozo: con el lado corto < CASILLA (1280x800) la casilla no es cuadrada y
        # forzarla a c x c rompía LaMa entero (caía a Telea). Con casillas completas da lo mismo que antes.
        ch, cw = hueco_t.shape
        it, mt, (tw, th) = _cuadrado(trozo, hueco_t)
        det = cv2.resize(_lama(ses, it, mt)[:th, :tw], (cw, ch), interpolation=cv2.INTER_CUBIC).astype(np.float32)
        ventana = np.outer(np.hanning(ch + 2)[1:-1], np.hanning(cw + 2)[1:-1]).astype(np.float32)   # funde las casillas
        acum[y0:y0 + ch, x0:x0 + cw] += det * ventana[..., None]
        pesos[y0:y0 + ch, x0:x0 + cw] += ventana
    peso = np.clip(pesos * 4, 0, 1)[..., None]           # donde hay detalle, manda el detalle
    detalle = acum / np.maximum(pesos, 1e-6)[..., None]
    return (glob * (1 - peso) + detalle * peso).astype(np.uint8)


def demo():
    # las casillas de detalle solo caen donde el hueco tiene borde: ni en el fondo limpio ni dentro
    hueco = np.zeros((2160, 3840), bool)
    hueco[500:1700, 1500:2500] = True
    cs = casillas(hueco)
    assert cs and all(0.02 < hueco[y:y + CASILLA, x:x + CASILLA].mean() < 0.98 for x, y in cs)
    assert not casillas(np.zeros((700, 700), bool)), 'lámina chica: basta la pasada global'
    i, m, (nw, nh) = _cuadrado(np.zeros((2160, 3840, 3), np.uint8), hueco)
    assert i.shape == (512, 512, 3) and (nw, nh) == (512, 288) and m[:nh].any()
    assert m[nh + 10, 300] == m[nh - 11, 300], 'el reflejo del hueco también es hueco'
    print(f'ok: {len(cs)} casillas de detalle en el borde, cuadrado a 512 sin deformar')


if __name__ == '__main__':
    demo()
