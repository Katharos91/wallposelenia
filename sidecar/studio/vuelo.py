# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Vuelo de capas, faldas, lazos y velos (25-12-2026): una capa «mecer» que crece de la raíz a la punta de cada tela suelta.

Sale del vuelo que el usuario aprobó en Frieren («Ese es»), pero sin marcar nada a mano: usa los huesos de telas (rig_telas.json, huesos.py).
Quietos: lo que no es tela (piel, piernas, pelo, armas) y lo que toca, las telas cortas y las medias oscuras tomadas por falda.
Es opcional: sin este archivo, «Crear» sigue igual. Prueba: python -m studio.vuelo
shortcut: un vestido apoyado en el suelo también ondea por el borde; si molesta, bajarle la fuerza o apagar la capa «vuelo».
"""
import json
from pathlib import Path

import cv2
import numpy as np


def paso(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def zona(salida):
    """Máscara 0-1 del vuelo, o None si no hay telas sueltas que muevan algo."""
    D = Path(salida)
    if not all((D / f).exists() for f in ('rig_telas.json', 'piel_mascara.png')):      # sin saber dónde está la piel, movería la cara o las manos
        return None
    r = json.loads((D / 'rig_telas.json').read_text(encoding='utf-8'))
    J, na, n = r['J'], r['nActivos'], 101                    # n: columnas de la rejilla del motor
    fig = cv2.imread(str(D / 'cuerpo_rgba.png'), -1)
    lamina = cv2.imread(str(D / 'original_hd.png'))
    if fig is None or lamina is None or fig.ndim != 3 or not na or len(r['uv']) // 2 % n:
        return None
    fig = fig[..., 3]
    H, W = fig.shape
    e = W / 2560

    def lee(nombre):
        m = cv2.imread(str(D / nombre), 0)
        return np.zeros((H, W), bool) if m is None else cv2.resize(m, (W, H), interpolation=0) > 127
    piel = (lee('piel_mascara.png') | lee('piernas_mascara.png')) & (fig > 100)
    tela = lee('ropa_mascara.png') & (fig > 100) & ~piel
    cad, par, pe = (np.array(r[k], float).reshape(-1, 4) for k in ('cad', 'par', 'peso'))
    largo, uv = np.array(r['largo']), np.array(r['uv']).reshape(-1, 2)[:na]
    # 0 en la raíz y 1 en la punta; las cadenas cortas casi no cuentan
    hondo = (pe * np.clip(par / (J - 1), 0, 1) * paso(largo[cad.astype(int)], .09, .2)).sum(1)
    # punta de otro color que la raíz de su cadena: no es la misma tela
    lab = cv2.cvtColor(cv2.resize(cv2.GaussianBlur(lamina, (0, 0), 4), (W, H)).astype(np.float32) / 255, cv2.COLOR_BGR2LAB)
    y, x = np.clip(((1 - uv[:, 1]) * (H - 1)).astype(int), 0, H - 1), np.clip((uv[:, 0] * (W - 1)).astype(int), 0, W - 1)
    color, c0 = lab[y, x], cad[:, 0].astype(int)
    for c in set(c0):
        suya, raiz = c0 == c, (c0 == c) & (par[:, 0] < .45 * J)
        if raiz.any():
            hondo[suya] *= 1 - paso(np.linalg.norm(color[suya] - np.median(color[raiz], 0), axis=1), 28, 50)
    # piernas con media oscura: por debajo de la fila más ancha de la figura, donde ya es menos de la mitad de ancha y casi negra
    ancho = np.convolve((fig > 100).sum(1).astype(float), np.ones(41) / 41, 'same')
    y0 = int(ancho.argmax())
    hondo[(y > y0) & (ancho[y] < .55 * ancho[y0]) & (color[:, 0] < 32)] = 0
    g, hay = np.zeros(len(r['uv']) // 2, np.float32), np.zeros(len(r['uv']) // 2, np.float32)
    g[r['rejilla']], hay[r['rejilla']] = hondo, 1
    g, hay = (cv2.GaussianBlur(q.reshape(-1, n), (0, 0), 1.1) for q in (g, hay))
    g = cv2.resize(np.where(hay > .05, g / np.maximum(hay, .05), 0).astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
    solido = cv2.morphologyEx(((fig > 100) & ~tela).astype(np.uint8), cv2.MORPH_OPEN, np.ones((int(9 * e) | 1,) * 2)) | piel   # sin las líneas finas del dibujo, pero con todos los dedos
    z = paso(g, .25, .9) * paso(cv2.distanceTransform(1 - solido, cv2.DIST_L2, 5), 14 * e, 150 * e)
    z *= 1 - paso(cv2.distanceTransform(1 - tela.astype(np.uint8), cv2.DIST_L2, 5), 30 * e, 110 * e)      # fuera de la tela se apaga
    # las flores de delante no se arrastran con el bajo del vestido (en el jardín, hasta 35 px)
    plantas = cv2.morphologyEx((lee('mecer_mascara.png') & (fig <= 100)).astype(np.uint8), cv2.MORPH_OPEN, np.ones((int(9 * e) | 1,) * 2))
    z *= 1 - .85 * cv2.GaussianBlur(cv2.dilate(plantas, np.ones((int(15 * e) | 1,) * 2)).astype(np.float32), (0, 0), 7 * e)
    # la tela que corta el borde de la lámina no tiene bajo suelto: chaquetas, mochilas y kimonos de medio cuerpo se quedan quietos ahí
    yy, xx = np.mgrid[:H, :W]
    for d in (yy, H - 1 - yy, xx, W - 1 - xx):
        if (tela & (d < 4)).any():
            z = z * paso(d, 40 * e, 330 * e)
    z = cv2.GaussianBlur(z.astype(np.float32), (0, 0), 14 * e)
    return z if (z > .3).mean() > .008 else None      # menos que eso eran puños y dobleces sueltos


def poner(salida, capas):
    """Capas con el vuelo puesto detrás de «ropa». Si no cabe entre las 20 del motor, no lo pone; lo ajustado a mano se conserva."""
    from studio.generar_escena import _sin_hueco, _zona
    antes = next((c for c in capas if c.get('id') == 'vuelo'), {})
    resto = [c for c in capas if c.get('id') != 'vuelo']
    z = zona(salida)
    gratis = _sin_hueco(salida)
    if z is None or sum(not gratis(c) for c in resto) >= 20:
        return capas if antes and z is not None else resto
    capa = {'id': 'vuelo', 'tipo': 'mecer', 'nombre': 'Vuelo de la ropa', 'intensidad': 1.6, 'velocidad': 0.5, 'brisa': 0.0, 'visible': True}
    capa.update(antes)
    capa['zona'] = _zona(Path(salida), 'vuelo', (z * 255).astype(np.uint8))
    i = capas.index(antes) if antes else next((j + 1 for j, c in enumerate(resto) if c.get('id') == 'ropa'), 1)
    print(f'   Vuelo de la ropa: {(z > .3).mean() * 100:.1f} % de la lámina')
    return resto[:i] + [capa] + resto[i:]


def demo():
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        D = Path(t); W, H = 1280, 736; n, f = 101, 58
        assert zona(D) is None, 'sin telas'
        fig = np.zeros((H, W, 4), np.uint8); fig[100:600, 400:900] = 255; im = np.full((H, W, 3), 240, np.uint8); tela = fig[..., 3].copy(); tela[:, :560] = 0
        for a, b in (('cuerpo_rgba.png', fig), ('original_hd.png', im), ('ropa_mascara.png', tela), ('piel_mascara.png', tela * 0)): cv2.imwrite(str(D / a), b)
        yy, xx = np.mgrid[:f, :n]; u, v = xx / (n - 1), yy / (f - 1); ok = (u > .45) & (u < .7) & (v > .2) & (v < .8); idx = np.flatnonzero(ok)
        uv = np.c_[u.ravel(), 1 - v.ravel()]; uv = np.r_[uv[idx], uv[~ok.ravel()]]; k = len(idx); cero = [0] * 3
        r = dict(J=11, nActivos=k, largo=[.4], uv=uv.ravel().tolist(), rejilla=idx.tolist(), cad=[0] * 4 * k,
                 par=[q for p in (v.ravel()[idx] - .2) / .6 * 10 for q in (float(p), *cero)], peso=[1, 0, 0, 0] * k)
        (D / 'rig_telas.json').write_text(json.dumps(r)); z = zona(D)
        assert z[560, 800] > .6 and z[180, 800] < .05 and z[560, 480] < .05 and z[700, 100] == 0, (z[560, 800], z[180, 800], z[560, 480])
        cs = poner(D, [{'id': 'respirar', 'tipo': 'respirar'}, {'id': 'ropa', 'tipo': 'tela'}, {'id': 'x', 'tipo': 'agua'}])
        assert [c['id'] for c in cs] == ['respirar', 'ropa', 'vuelo', 'x']; cs[2]['intensidad'] = .5
        assert [(c['id'], c.get('intensidad')) for c in poner(D, cs)][2] == ('vuelo', .5) and len(poner(D, cs)) == 4, 'rehacer conserva lo hecho a mano'
        movida = [cs[2], *cs[:2], cs[3]]; assert [c['id'] for c in poner(D, movida)][0] == 'vuelo', 'y su sitio'
        lleno = [{'id': f'a{i}', 'tipo': 'agua'} for i in range(20)]; assert poner(D, lleno) == lleno, 'sin sitio no se pone'
        im[400:] = 10; cv2.imwrite(str(D / 'original_hd.png'), im); z = zona(D); assert z is None or z[560, 800] < .1, 'punta de otro color'
    print('ok: vuelo de la ropa')


if __name__ == '__main__':
    demo()
