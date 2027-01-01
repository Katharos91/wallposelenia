# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Armas en diagonal y gemas (19-12-2026). Las usa accesorios.detectar_accesorios con DINO y SAM ya cargados.

WHY las armas: la caja de una lanza o espada en diagonal ocupa hasta el 72 % de la figura; _filtrar la tiraba (CAJA_MAX) y SAM,
con esa caja, dudaba (0,73). Aquí se gira la imagen para que la diagonal quede horizontal, se amplía esa franja y se vuelve a
preguntar: ahí la lanza es un objeto largo y tumbado, y SAM la saca entera (0,89).
WHY las gemas: son 0,1-1 % de la figura; en la lámina entera DINO casi no las ve. Se buscan por ventanas y decide CLIP."""
import cv2
import numpy as np

ARMA_TEXTOS = ('weapon', 'sword', 'spear')
ARMA_UMBRAL = 0.4        # «staff» no cuenta: da 0,77 a una figura entera sin nada en la mano (Ronova)
ARMA_CAJA = (0.1, 0.9)   # fracción del recorte; más de 0,9 es «toda la figura», no un arma
FRANJA = (2048, 426)     # la franja girada; cubre 1,06 x 0,22 de la diagonal
ARMA_LARGO = 0.55        # lo que mide como poco el arma, en fracción de la diagonal
ARMA_PROPORCION = 4.5
GEMA_PALABRAS = ('gemstone', 'crystal')
GEMA_UMBRAL = 0.25
GEMA_CLIP, HERMANA_CLIP = 0.6, 0.25   # 19-12: en la maga las gemas dan 0,26-1 y los trozos de ropa, 0,15 o menos
SUELTA = 0.65            # lo apagada que puede ser otra gema respecto a la segura
FRIOS = (35, 165)        # tonos (OpenCV, 0-180) desde los que se buscan más gemas: verde a morado
GEMA_AREA = (0.0001, 0.02)    # fracción de la figura
GEMA_TEXTOS = ('a shiny gemstone or crystal jewel', 'a flower or petals', 'an eye', 'a gold or metal ornament', 'hair', 'cloth or clothing',
               'a button', 'skin', 'a soap bubble or water drop', 'background scenery', 'a ribbon or bow')


def eje(mk):
    """(largo, ancho) del rectángulo girado que encierra la máscara."""
    (_, _), (a, b), _ = cv2.minAreaRect(cv2.findNonZero(mk.astype(np.uint8)))
    return max(a, b), max(min(a, b), 1.0)


def _en_franja(consulta, sam, solo, fig, caja, sube):
    """(nota de SAM, máscara, [máscaras de sus posibles gemas]) del arma tumbada en la franja de una diagonal de `caja`, o None. `sube`: hacia arriba a la derecha."""
    x0, y0, x1, y1 = caja; W, H = FRANJA
    p, q = np.array([x0, y1 if sube else y0], float), np.array([x1, y0 if sube else y1], float)
    largo = np.linalg.norm(q - p); d = (q - p) / largo; n = np.array([-d[1], d[0]]); alto = 1.06 * H / W
    o = p - d * 0.03 * largo - n * alto / 2 * largo
    m = cv2.getAffineTransform(np.float32([o, o + d * 1.06 * largo, o + n * alto * largo]), np.float32([[0, 0], [W, 0], [0, H]]))
    tira = cv2.warpAffine(solo, m, (W, H), flags=cv2.INTER_CUBIC, borderValue=(128, 128, 128))
    dentro = cv2.warpAffine(fig.astype(np.uint8), m, (W, H), flags=cv2.INTER_NEAREST) > 0
    cajas = [b for e in ARMA_TEXTOS for _, b in consulta(tira, e, 0.25)[:3] if b[2] - b[0] >= ARMA_LARGO * W and b[3] - b[1] <= 0.8 * H]
    if not cajas:
        return None
    sam.set_image(tira)
    buenas = []
    for b in cajas:
        ms, sc, _ = sam.predict(box=np.array(b), multimask_output=True)
        for mk, s in zip(ms, sc):
            mk = mk & dentro
            if s >= 0.8 and mk.sum() > 500:
                # suelta las motas: solo lo que forma el cuerpo largo
                mk = cv2.morphologyEx(mk.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 25), np.uint8))
                c = cv2.connectedComponentsWithStats(mk); mk = c[1] == 1 + int(np.argmax(c[2][1:, 4])); a, l = eje(mk)
                if a >= ARMA_LARGO * W and a / l >= ARMA_PROPORCION:
                    buenas.append((float(s), mk))
    if not buenas:
        return None
    s, mk = max(buenas, key=lambda x: x[0])
    vuelta = lambda z: (cv2.warpAffine(z.astype(np.uint8) * 255, m, fig.shape[::-1], flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP) > 127) & fig
    joyas = []
    for e in GEMA_PALABRAS:
        for _, b in consulta(tira, e, GEMA_UMBRAL)[:12]:
            if (b[2] - b[0]) * (b[3] - b[1]) <= 0.3 * mk.sum():
                ms, sc, _ = sam.predict(box=np.array(b), multimask_output=True); g = ms[int(sc.argmax())] & mk
                if sc.max() >= 0.8 and 100 < g.sum() <= 0.15 * mk.sum():
                    joyas.append(vuelta(g))
    return s, vuelta(mk), joyas


def armas(consulta, sam, solo, fig, iou):
    """[(nota, máscara bool, [posibles gemas])] de las armas largas en diagonal. Deja en `sam` otra imagen: hay que volver a poner la suya."""
    vistas, r = [], []
    for s, e, b in sorted(((s, e, b) for e in ARMA_TEXTOS for s, b in consulta(solo, e, ARMA_UMBRAL)), reverse=True):
        q = (b[2] - b[0]) * (b[3] - b[1]) / fig.size
        if not ARMA_CAJA[0] <= q <= ARMA_CAJA[1] or any(iou(b, o) > 0.6 for o in vistas):
            continue
        vistas.append(b)
        dos = [x for x in (_en_franja(consulta, sam, solo, fig, b, k) for k in (False, True)) if x]
        if dos:
            nota, mk, joyas = max(dos, key=lambda x: x[0])
            if not any((mk & o).sum() > 0.5 * min(mk.sum(), o.sum()) for _, o, _ in r):
                r.append((nota, mk, joyas))
    return r


def ventanas(caja, lado_min=640):
    """Ventanas cuadradas solapadas que cubren `caja` (x0, y0, x1, y1), de media caja de lado."""
    x0, y0, x1, y1 = caja; lado = max(lado_min, int(max(x1 - x0, y1 - y0) * 0.45))
    pasos = lambda a, b: [a] if b - a <= lado else [int(v) for v in np.linspace(a, b - lado, int(np.ceil((b - a - lado) / (lado * 0.7))) + 1)]
    return [(x, y, min(x1, x + lado), min(y1, y + lado)) for y in pasos(y0, y1) for x in pasos(x0, x1)]


def cerca(fig):
    """La figura y un halo: las joyas que flotan junto a ella cuentan; las luces del fondo, no."""
    r = max(3, int(0.012 * max(fig.shape)))
    return cv2.dilate(fig.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))) > 0


def gemas(consulta, sam, img, fig):
    """[máscara bool] de lo que puede ser una gema en la figura o pegado a ella; falta que CLIP decida."""
    r, zona, area = [], cerca(fig), fig.sum()
    ys, xs = np.nonzero(zona)
    for x0, y0, x1, y1 in ventanas((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)):
        dentro = zona[y0:y1, x0:x1]
        if dentro.mean() < 0.03:
            continue
        v = img[y0:y1, x0:x1]
        cajas = [(s, b) for e in GEMA_PALABRAS for s, b in consulta(v, e, GEMA_UMBRAL)[:20]
                 if (b[2] - b[0]) * (b[3] - b[1]) <= 2 * GEMA_AREA[1] * area
                 and dentro[min(dentro.shape[0] - 1, int((b[1] + b[3]) / 2)), min(dentro.shape[1] - 1, int((b[0] + b[2]) / 2))]]
        if not cajas:
            continue
        sam.set_image(v)
        for _, b in sorted(cajas, reverse=True):
            ms, sc, _ = sam.predict(box=np.array(b), multimask_output=True); mk = ms[int(sc.argmax())] & dentro; n = int(mk.sum())
            if sc.max() < 0.8 or not GEMA_AREA[0] * area <= n <= GEMA_AREA[1] * area:
                continue
            c = np.zeros(fig.shape, bool); c[y0:y1, x0:x1] = mk
            if not any((c & o).sum() > 0.5 * min(n, o.sum()) for o in r):
                r.append(c)
    return r


def recorte_gema(img, mk):
    """El trozo de lámina que se le enseña a CLIP: la pieza con un poco de alrededor."""
    x, y, a, b = cv2.boundingRect(mk.astype(np.uint8)); q = int(0.35 * max(a, b)) + 6
    return img[max(0, y - q):y + b + q, max(0, x - q):x + a + q]


def color_gema(img, mk):
    """(tono OpenCV, saturación, valor) medianos de la pieza, o None si no es de color vivo distinto del de alrededor."""
    r = max(3, int(0.4 * np.sqrt(mk.sum()))); x, y, a, b = cv2.boundingRect(mk.astype(np.uint8))
    s = np.s_[max(0, y - r):y + b + r, max(0, x - r):x + a + r]; mk, v = mk[s], img[s].copy()
    aro = (cv2.dilate(mk.astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0) & ~mk
    hsv = cv2.cvtColor(v, cv2.COLOR_RGB2HSV); vivos = mk & (hsv[..., 1] >= 90) & (hsv[..., 2] >= 60)
    if vivos.sum() < 0.35 * mk.sum() or not aro.any():
        return None
    lab = cv2.cvtColor(v, cv2.COLOR_RGB2LAB).astype(np.float32)
    if np.linalg.norm((np.median(lab[mk], 0) - np.median(lab[aro], 0)) * (0.5, 1, 1)) < 12:
        return None
    ang = hsv[..., 0][vivos] * np.pi / 90
    return float(np.angle(np.exp(1j * ang).mean()) * 90 / np.pi % 180), float(np.median(hsv[..., 1][vivos])), float(np.median(hsv[..., 2][vivos]))


def hermanas(img, fig, seguras):
    """[máscara bool] de más gemas del color de las seguras: piezas pequeñas, compactas, casi tan vivas y que destacan de su
    alrededor. Falta que CLIP las confirme."""
    if not seguras:
        return []
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV).astype(np.int16); zona, r = cerca(fig), []
    hay = np.logical_or.reduce(seguras)
    for mk in seguras:
        c = color_gema(img, mk)
        # WHY solo tonos fríos: el oro, el pelo, la piel y los labios son cálidos y salían trozos suyos (Navia, la princesa del jardín)
        if c is None or not FRIOS[0] <= c[0] <= FRIOS[1]:
            continue
        m = zona & (np.abs(hsv[..., 0] - c[0]) <= 8) & (hsv[..., 1] >= max(100, SUELTA * c[1])) & (hsv[..., 2] >= max(80, SUELTA * c[2]))
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        n, etq, st, _ = cv2.connectedComponentsWithStats(m)
        for k in range(1, n):
            x, y, a, b, area = st[k]
            if not 0.1 * mk.sum() <= area <= 5 * mk.sum():
                continue
            trozo = (etq[y:y + b, x:x + a] == k).astype(np.uint8)
            casco = cv2.convexHull(cv2.findNonZero(trozo)); largo, ancho = eje(trozo)
            if largo > 3.2 * ancho or area < 0.68 * cv2.contourArea(casco):
                continue
            pieza = np.zeros(fig.shape, np.uint8)   # el casco: los brillos blancos de dentro también son gema
            cv2.drawContours(pieza, [casco + np.int32((x, y))], -1, 1, -1); pieza = pieza > 0
            if not (pieza & hay).any() and color_gema(img, pieza):
                r.append(pieza); hay = hay | pieza
    return r


def elige_gemas(img, por_figura, clip):
    """Las gemas (bool, del tamaño de la lámina) de [(figura, candidatas)]. `clip(recortes)` da la nota de ser gema de cada recorte."""
    todas = np.zeros(img.shape[:2], bool); cuantas = 0
    for fig, cand in por_figura:
        sin_repetir = []   # la misma gema sale como «gemstone» y como «crystal», y en la franja del arma y en las ventanas
        for c in cand:
            if color_gema(img, c) and not any((c & o).sum() > 0.5 * min(c.sum(), o.sum()) for o in sin_repetir):
                sin_repetir.append(c)
        cand = sin_repetir
        seguras = [c for c, n in zip(cand, clip([recorte_gema(img, c) for c in cand])) if n >= GEMA_CLIP] if cand else []
        mas = hermanas(img, fig, seguras)
        if mas:
            mas = [c for c, n in zip(mas, clip([recorte_gema(img, c) for c in mas])) if n >= HERMANA_CLIP]
        for c in seguras + mas:
            todas |= c; cuantas += 1
    return todas, cuantas
