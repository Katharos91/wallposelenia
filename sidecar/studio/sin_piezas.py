# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Rehacer un fondo que ya tiene una pieza que gira (capa `rotar`: las lunas de Columbina, el ventilador): sus imágenes llevaban la pieza
borrada a mano y «Crear» volvía a sacarlas de la lámina original, así que salía doble, una girando y otra quieta (24-12-2026).
`lamina(proyecto, imagen)` -> ruta de la lámina sin la pieza, o None si no hace falta. El parche se guarda para las veces siguientes."""
import json
from pathlib import Path

import cv2
import numpy as np

NOMBRE, PARCHE = 'lamina_sin_piezas.png', 'parche_sin_piezas.png'   # el parche: lo que hay detrás de la pieza, con alfa


def _lee(ruta, modo, talla):
    m = cv2.imread(str(ruta), modo)
    return None if m is None else m if m.shape[:2] == talla else cv2.resize(m, talla[::-1], interpolation=cv2.INTER_CUBIC)


def lamina(proyecto, imagen):
    d = Path(proyecto)
    try:
        e = json.loads((d / 'escena.json').read_text(encoding='utf-8-sig'))
        if not any(c.get('tipo') == 'rotar' and c.get('pieza') and (d / c['pieza']).exists() for c in e['capas']):
            return None
        a = e['assets']
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None
    o, nueva = cv2.imread(str(d / 'original_hd.png')), cv2.imread(str(imagen))
    if o is None or nueva is None:
        return None
    t = o.shape[:2]; parche = _lee(d / PARCHE, -1, t)
    if parche is None:
        junta = lambda f, c: None if f is None or c is None or c.ndim != 3 or c.shape[2] != 4 else c[..., :3] * (c[..., 3:] / 255.) + f * (1 - c[..., 3:] / 255.)
        limpia = junta(_lee(d / a.get('fondo', ''), 1, t), _lee(d / a.get('cuerpo', ''), -1, t))
        normal = junta(_lee(d / 'fondo_sin.jpg', 1, t), _lee(d / 'col_cuerpo.png', -1, t))
        if limpia is None or normal is None:
            return None
        m = cv2.morphologyEx((np.abs(limpia - normal).sum(2) > 30).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        if not .0005 < m.mean() < .4:
            return None            # las imágenes son las normales (o son otra cosa): no hay nada borrado que copiar
        parche = np.dstack([limpia.clip(0, 255).astype(np.uint8), cv2.dilate(m, np.ones((9, 9), np.uint8)) * 255])
    p, q, z = [cv2.resize(x, (64, 64), interpolation=cv2.INTER_AREA).astype(int) for x in (o, nueva, parche[..., 3])]
    if np.abs(p - q)[z < 8].mean() > 12:
        return None                # otra lámina con el mismo nombre
    if not (d / PARCHE).exists() and not cv2.imwrite(str(d / PARCHE), parche):
        return None
    # se borra sobre la imagen que da el usuario, no sobre la de antes: puede traerla retocada
    k = cv2.resize(parche, nueva.shape[1::-1], interpolation=cv2.INTER_CUBIC) if nueva.shape[:2] != t else parche
    m = k[..., 3] > 127; nueva[m] = k[m][:, :3]
    return d / NOMBRE if cv2.imwrite(str(d / NOMBRE), nueva) else None


def demo():
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        d = Path(t); (d / 'giro').mkdir()
        base = cv2.GaussianBlur(np.random.default_rng(1).integers(0, 255, (300, 400, 3), np.uint8), (0, 0), 12); con = base.copy(); cv2.circle(con, (80, 80), 20, (255, 255, 255), -1)
        fig = np.dstack([con, np.zeros((300, 400), np.uint8)]); fig[100:280, 200:300, 3] = 255
        for n, x in (('original_hd.png', con), ('l.png', con), ('fondo_sin.jpg', con), ('fondo_orb.png', base), ('col_cuerpo.png', fig), ('giro/a.png', con)):
            cv2.imwrite(str(d / n), x)
        pon = lambda capas, fondo: (d / 'escena.json').write_text(json.dumps({'capas': capas, 'assets': {'fondo': fondo, 'cuerpo': 'col_cuerpo.png'}}))
        pon([{'tipo': 'pelo'}], 'fondo_orb.png'); assert lamina(d, d / 'l.png') is None, 'sin pieza que gire no se toca'
        g = [{'tipo': 'rotar', 'pieza': 'giro/a.png'}]
        pon(g, 'fondo_sin.jpg'); assert lamina(d, d / 'l.png') is None, 'con las imágenes normales no hay nada que copiar'
        cv2.imwrite(str(d / 'otra.png'), con // 3); pon(g, 'fondo_orb.png'); assert lamina(d, d / 'otra.png') is None, 'otra lámina con el mismo nombre'
        r = lamina(d, d / 'l.png'); x = cv2.imread(str(r)); assert np.abs(x.astype(int) - base).max() < 40 and (x[200:, 220:] == con[200:, 220:]).all(), 'fuera la pieza, lo demás igual'
        cv2.imwrite(str(d / 'original_hd.png'), x); pon(g, 'fondo_sin.jpg'); con[250:270, 350:370] = (0, 0, 255); cv2.imwrite(str(d / 'l.png'), con); x = cv2.imread(str(lamina(d, d / 'l.png')))
        assert (x[250:270, 350:370] == (0, 0, 255)).all() and np.abs(x[60:100, 60:100].astype(int) - base[60:100, 60:100]).max() < 40, 'la segunda vez: el retoque del usuario se queda y la pieza sigue fuera'
    print('ok: la lámina sin la pieza que gira')


if __name__ == '__main__':
    demo()
