# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Color de un accesorio: ¿es de luz (sable) o de metal?, y de qué tono van sus chispas. Solo numpy.

Examen: C:/personalizacion/agentes/v4/encargos/color_acc/examen.py"""
import colorsys

import numpy as np


def _revisar(rgb, mascara):
    if rgb.ndim != 3 or rgb.shape[2] != 3 or rgb.dtype != np.uint8 or mascara.shape != rgb.shape[:2] or mascara.dtype != bool:
        raise ValueError('rgb uint8 (H, W, 3) y máscara bool (H, W)')


def _sv(px):
    """Saturación y valor (0-255) de píxeles (N, 3)."""
    v = px.max(1).astype(np.float32)
    return 255 * (v - px.min(1)) / np.maximum(v, 1), v


def es_energia(rgb, mascara, sat_min=90, val_min=200, salto=60):
    """True si la pieza es de color vivo, muy clara y bastante más clara que lo que la rodea."""
    _revisar(rgb, mascara)
    if not mascara.any():
        return False
    h, w = mascara.shape
    r = max(4, round(0.02 * max(h, w)))
    ys, xs = np.flatnonzero(mascara.any(1)), np.flatnonzero(mascara.any(0))
    caja = np.s_[max(0, ys[0] - r):ys[-1] + r + 1, max(0, xs[0] - r):xs[-1] + r + 1]
    trozo, dentro = rgb[caja], mascara[caja]
    if dentro.all():
        return False
    s, v = _sv(trozo[dentro])
    claro = float(np.median(v))
    return bool(np.median(s) >= sat_min and claro >= val_min and claro - np.median(trozo[~dentro].max(1)) >= salto)


def tonos(rgb, mascara, n=4):
    """`n` colores '#rrggbb' luminosos del tono dominante de la pieza, o [] si no tiene color."""
    _revisar(rgb, mascara)
    if n < 1:
        raise ValueError('n >= 1')
    px = rgb[mascara]
    s, v = _sv(px)
    vivos = (s >= 70) & (v >= 120)
    if vivos.sum() < 50:
        return []
    px, peso = px[vivos].astype(np.float32), (s * v)[vivos]
    r, g, b = px.T
    maximo = px.max(1)
    c = maximo - px.min(1)
    tono = 60 * np.where(maximo == r, ((g - b) / c) % 6, np.where(maximo == g, (b - r) / c + 2, (r - g) / c + 4))
    hist = np.bincount((tono / 5).astype(int) % 72, peso, 72)
    pico = 5 * int(np.argmax(sum(np.roll(hist, k) for k in range(-2, 3)))) + 2.5     # ventana de 25 grados, circular
    cerca = (tono - pico + 180) % 360 - 180
    uso = np.abs(cerca) <= 15
    base = pico + np.average(cerca[uso], weights=peso[uso])
    salida = []
    for t in np.linspace(0, 1, n):
        rr, gg, bb = colorsys.hsv_to_rgb((base + 24 * (t - 0.5)) % 360 / 360, (165 - 110 * t) / 255, 1.0)
        salida.append('#%02x%02x%02x' % tuple(round(255 * x) for x in (rr, gg, bb)))
    return salida
