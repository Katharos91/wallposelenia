# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Lunas que orbitan (31-12-2026): si la lámina trae varios discos sobre un mismo aro, se recortan y giran solos.

El detector de lunas busca discos brillantes; las de media cara oscura se le escapan. Aquí se mira el borde circular
y se exige que al menos cuatro caigan sobre una elipse (una coincidencia suelta no basta: los copos de nieve se
descartan por tamaño). Las que pisan la figura no se tocan: habría que repintar sus capas.
"""
import json
import os
from pathlib import Path

import cv2
import numpy as np

_ANG = np.linspace(0, 2 * np.pi, 90, endpoint=False)
ANCHO = 1920


def _discos(g, min_cubre, param2):
    """[(cubre, x, y, r)] de discos con borde fuerte y radial, sin solaparse."""
    gx, gy = cv2.Scharr(g, cv2.CV_32F, 1, 0), cv2.Scharr(g, cv2.CV_32F, 0, 1)
    mag = np.hypot(gx, gy) + 1e-6
    h, w = g.shape
    c = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, dp=1.2, minDist=20, param1=60, param2=param2, minRadius=10, maxRadius=60)
    out = []
    for x, y, r in ([] if c is None else c[0]):
        xs, ys = (x + r * np.cos(_ANG)).astype(int), (y + r * np.sin(_ANG)).astype(int)
        ok = (xs >= 0) & (xs < w) & (ys >= 0) & (ys < h)
        if ok.mean() < .6:
            continue
        xs, ys = xs[ok], ys[ok]
        radial = np.abs(gx[ys, xs] * np.cos(_ANG[ok]) + gy[ys, xs] * np.sin(_ANG[ok])) / mag[ys, xs]
        cubre = float(np.mean((mag[ys, xs] > 150) & (radial > .9)))
        if cubre >= min_cubre:
            out.append((cubre, float(x), float(y), float(r)))
    el = []
    for q in sorted(out, reverse=True):
        if all(np.hypot(q[1] - e[1], q[2] - e[2]) > max(q[3], e[3]) for e in el):
            el.append(q)
    return el


def _lejos(elipse, puntos):
    """Distancia relativa de cada punto a la elipse (0 = encima)."""
    (cx, cy), (a, b), t = elipse
    th = np.radians(t)
    d = np.asarray(puntos, float) - (cx, cy)
    u = d @ (np.cos(th), np.sin(th))
    v = d @ (-np.sin(th), np.cos(th))
    return np.abs(np.hypot(u / (a / 2), v / (b / 2)) - 1)


def buscar_aro(img):
    """(elipse, [(x, y, r)]) en píxeles de `img`, o None. `elipse` como la de cv2.fitEllipse."""
    s = ANCHO / img.shape[1]
    g = cv2.medianBlur(cv2.cvtColor(cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY), 5)
    grandes = [d for d in _discos(g, .65, 18) if d[3] >= .0065 * ANCHO]
    if len(grandes) < 4:
        return None
    P = np.array([(d[1], d[2]) for d in grandes], np.float32)
    rng = np.random.default_rng(0)
    mejor, dentro = None, []
    for _ in range(3000):
        k = min(5, len(P))
        if k == 5:
            try:
                e = cv2.fitEllipseDirect(P[rng.choice(len(P), 5, replace=False)])
            except cv2.error:
                continue
        else:       # con cuatro no hay elipse única: se prueba un círculo por tres de ellas
            e = _circulo(P[rng.choice(len(P), 3, replace=False)])
            if e is None:
                continue
        a, b = e[1]
        if not (.25 * ANCHO < a < 2.3 * ANCHO and .25 * ANCHO < b < 2.3 * ANCHO and min(a, b) / max(a, b) > .6):
            continue
        cerca = list(np.where(_lejos(e, P) < .035)[0])
        if len(cerca) > len(dentro):
            mejor, dentro = e, cerca
    if len(dentro) < 4:
        return None
    lunas = [grandes[i][1:] for i in dentro]
    if max(l[2] for l in lunas) < .015 * ANCHO:
        return None
    # el aro solo demuestra que hay órbita: gira el plano entero, así que cada luna recorre su propia elipse
    lunas += [d[1:] for d in grandes if all(np.hypot(d[1] - x, d[2] - y) > max(d[3], r) for x, y, r in lunas)]
    # segunda pasada: sabido el aro, se aceptan bordes más flojos que caigan justo encima
    for d in _discos(g, .45, 14):
        if d[3] >= .0065 * ANCHO and _lejos(mejor, [(d[1], d[2])])[0] < .05 and \
                all(np.hypot(d[1] - x, d[2] - y) > max(d[3], r) for x, y, r in lunas):
            lunas.append(d[1:])
    (cx, cy), (a, b), t = mejor
    return ((cx / s, cy / s), (a / s, b / s), t), [(x / s, y / s, r / s) for x, y, r in lunas]


def _circulo(tres):
    (x1, y1), (x2, y2), (x3, y3) = tres.astype(float)
    d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2))
    if abs(d) < 1e-6:
        return None
    q = [x * x + y * y for x, y in ((x1, y1), (x2, y2), (x3, y3))]
    cx = (q[0] * (y2 - y3) + q[1] * (y3 - y1) + q[2] * (y1 - y2)) / d
    cy = (q[0] * (x3 - x2) + q[1] * (x1 - x3) + q[2] * (x2 - x1)) / d
    r = np.hypot(x1 - cx, y1 - cy)
    return ((cx, cy), (2 * r, 2 * r), 0.0)


def _lee(ruta, modo=cv2.IMREAD_COLOR):
    return cv2.imdecode(np.fromfile(ruta, np.uint8), modo)


def _escribe(ruta, img, *params):
    cv2.imencode(Path(ruta).suffix, img, list(params))[1].tofile(ruta)


def poner(salida):
    """Añade la capa `rotar` al proyecto ya generado. Devuelve cuántas lunas orbitan (0 = no se tocó nada)."""
    salida = Path(salida)
    ruta = salida / 'escena.json'
    escena = json.loads(ruta.read_text(encoding='utf-8-sig'))
    if any(c.get('tipo') == 'rotar' for c in escena['capas']):      # el motor admite una sola
        return 0
    img = _lee(salida / 'original_hd.png')
    fondo_p = salida / escena['assets'].get('fondo', 'fondo_sin.jpg')
    fondo = _lee(fondo_p)
    if img is None or fondo is None or not (hallado := buscar_aro(img)):
        return 0
    elipse, lunas = hallado
    h, w = img.shape[:2]
    cuerpo = _lee(salida / escena['assets'].get('cuerpo', 'col_cuerpo.png'), cv2.IMREAD_UNCHANGED)
    figura = cv2.resize(cuerpo[:, :, 3], (w, h)) > 127 if cuerpo is not None and cuerpo.shape[-1] == 4 else np.zeros((h, w), bool)
    mascara = np.zeros((h, w), np.uint8)
    libres = []
    for x, y, r in lunas:
        disco = np.zeros((h, w), np.uint8)
        cv2.circle(disco, (round(x), round(y)), round(r * 1.04), 255, -1)
        if figura[disco > 0].mean() < .2:
            mascara |= disco
            libres.append((x, y, r))
    if len(libres) < 3:
        return 0
    (cx, cy), (a, b), t = elipse
    mayor, menor, giro = (a, b, t) if a >= b else (b, a, t + 90)
    forma = max(menor / mayor, .9)                                  # más achatada, los discos se deforman al girar
    g = np.radians(giro)
    lejos = max(np.hypot((x - cx) * np.cos(g) + (y - cy) * np.sin(g), (-(x - cx) * np.sin(g) + (y - cy) * np.cos(g)) / forma) + r * 1.6
                for x, y, r in libres)

    pieza = np.dstack([img, cv2.GaussianBlur(mascara, (0, 0), 1.2)])
    (salida / 'giro').mkdir(exist_ok=True)
    _escribe(salida / 'giro' / 'lunas.png', pieza)
    (salida / 'zonas').mkdir(exist_ok=True)
    vacia = np.full((288, 512, 4), 255, np.uint8)
    vacia[:, :, 3] = 0                                              # alfa 0: nada queda fijo delante
    _escribe(salida / 'zonas' / 'rotar-lunas.png', vacia)

    fh, fw = fondo.shape[:2]
    hueco = cv2.resize(mascara, (fw, fh), interpolation=cv2.INTER_NEAREST)
    hueco = cv2.dilate(hueco, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * (fw // 300) + 1,) * 2))
    copia = fondo_p.with_name(fondo_p.name + '.antes-orbita')
    if not copia.exists():
        copia.write_bytes(fondo_p.read_bytes())
    _escribe(fondo_p, cv2.inpaint(fondo, hueco, 7, cv2.INPAINT_TELEA), cv2.IMWRITE_JPEG_QUALITY, 95)

    escena['lunas'] = [l for l in escena.get('lunas', []) if mascara[min(h - 1, int(l['y'] * h)), min(w - 1, int(l['x'] * w))] == 0]
    escena['capas'].append({'id': 'rotar-lunas', 'nombre': 'Lunas que orbitan', 'tipo': 'rotar', 'pieza': 'giro/lunas.png',
                            'zona': 'zonas/rotar-lunas.png', 'centro': [cx / w, cy / h], 'elipse': [forma, giro % 180],
                            'radio': float(lejos) / w, 'aspas': 1, 'plantilla': 0,
                            'vueltas': 1 / 90, 'velocidad': 0.5, 'intensidad': 0.2, 'delante': True, 'visible': True})
    tmp = ruta.with_name('escena.json.tmp')
    tmp.write_text(json.dumps(escena, indent=2, ensure_ascii=False), encoding='utf-8')
    os.replace(tmp, ruta)
    return len(libres)


if __name__ == '__main__':      # comprobación: seis discos sobre un aro se hallan; repartidos al azar, no
    def lamina(puntos):
        m = np.full((1080, 1920, 3), 40, np.uint8)
        for x, y in puntos:
            cv2.circle(m, (int(x), int(y)), 34, (200, 200, 200), -1)
        return m
    aro = [(960 + 700 * np.cos(a), 540 + 440 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 7)[:-1]]
    hallado = buscar_aro(lamina(aro))
    assert hallado and len(hallado[1]) == 6, hallado
    assert buscar_aro(lamina([(200, 200), (500, 900), (900, 150), (1500, 800)])) is None
    print('orbita: bien')
