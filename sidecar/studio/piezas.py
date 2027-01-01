# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Cada cosa que se mueve por su cuenta, en su propia pieza: los mechones del pelo, los accesorios que
cuelgan y los objetos del primer plano.

WHY (2026-09-25, el usuario: "hacer todo en capas separadas, y la del cabello por mechones separados"):
un mechón o un lazo se movían desplazando la textura de debajo, así que arrastraban lo que tocaban (el
pelo de al lado, la ropa) y no podían destapar nada. Como pieza, se dibuja ENCIMA con su propio giro y
debajo queda el pelo o el cuerpo rellenado.

WHY todas en UNA textura con un índice y no una textura por pieza: la gráfica es la integrada y el
shader tiene pocas unidades de textura; con índice son 2 lecturas más por píxel, haya 3 piezas o 32.

Deja en el proyecto (lo lee el motor si están; si no, todo sigue como antes):
  - piezas.png: el color de todas las piezas (de col_cuerpo), alfa = figura por pieza.
  - piezas_indice.png: R = índice + 1 de la pieza que hay en ese píxel; G = posición a lo largo (0 raíz
    .. 1 punta: lo que dobla); B = índice + 1 de la pieza MÁS CERCANA dentro de `BANDA` (para buscar
    hacia atrás: el píxel al que llega la punta al girar está fuera de su sitio de reposo). A = 255
    siempre: con alfa < 255 el navegador premultiplica y los índices llegan cambiados.
  - piezas.json: tipo, pivote (raiz), largo y cómo se mueve cada una.
  - pelo_base.png y cuerpo_base.png: las capas de pelo_frontal SIN las piezas, rellenadas debajo.
"""
import json
from pathlib import Path

import cv2
import numpy as np

from studio.pelo_frontal import FRANJA, rellenar

MAX_PIEZAS = 32          # los arrays del shader (u_pzRaiz...)
BANDA = 0.012            # hasta dónde (fracción del lado mayor) puede llegar una pieza al moverse
OBJETO_MIN = 0.003       # fracción de la lámina: lo de primer plano más pequeño no es pieza
MOVIMIENTO = {'tela': 'pendulo', 'coleta': 'pendulo', 'ondular': 'pendulo'}


def _eje(mascara, raiz, punta):
    """0..1 a lo largo del eje raíz->punta, para cada píxel de la máscara (float32 del tamaño)."""
    yy, xx = np.nonzero(mascara)
    pos = np.zeros(mascara.shape, np.float32)
    largo = max(1.0, float(np.hypot(punta[0] - raiz[0], punta[1] - raiz[1])))
    eje = (np.array(punta, np.float32) - raiz) / largo
    pos[yy, xx] = np.clip(((np.stack([xx, yy], 1) - np.array(raiz, np.float32)) @ eje) / largo, 0, 1)
    return pos


def _mechones(proyecto, forma, pelo):
    """Los mechones de mechones.json a resolución completa, dentro del pelo."""
    try:
        lista = json.loads((proyecto / 'mechones.json').read_text(encoding='utf-8'))
        mapa = cv2.imread(str(proyecto / 'mechones_mapa.png'), cv2.IMREAD_UNCHANGED)
    except (OSError, ValueError):
        return []
    if mapa is None:
        return []
    h, w = forma
    salida = []
    for k, m in enumerate(lista):
        # WHY lineal y umbral, no el vecino más cercano: el mapa va a 1024 px y a 2560 el borde entre
        # dos mechones salía en escalones
        s = cv2.resize((mapa[:, :, 2] == k + 1).astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR) > 0.5
        s &= pelo
        if s.sum() < 50:
            continue
        raiz = (m['raiz'][0] * w, m['raiz'][1] * h)
        punta = (m['punta'][0] * w, m['punta'][1] * h)
        salida.append((s, _eje(s, raiz, punta), {'tipo': 'mechon', 'mov': 'mechon', 'raiz': m['raiz'],
                                                 'largo': m.get('largo', 0.1)}))
    return salida


ALAS = ('wings', 'feather')
AMP_ALA = 0.34      # giro en radianes, antes de la intensidad de su capa (los demás accesorios: 0,07 en el motor)


def _resto(a, mascara, figura):
    """(figura sin el ala ni el reborde fino que la rodea, radio de ese reborde)"""
    x0, y0, x1, y1 = a['caja']
    r = max(2, min(int(0.03 * max(x1 - x0, y1 - y0)), int(0.004 * mascara.shape[1])))      # con tope: un ala grande no se lleva dedos ni cintas
    return cv2.morphologyEx((figura & ~mascara).astype(np.uint8), cv2.MORPH_OPEN, np.ones((2 * r + 1,) * 2, np.uint8)), r


def raiz_de(a, mascara, figura):
    """Por dónde está sujeto un accesorio (px). Un lazo o un colgante, arriba al centro; un ala o una pluma, por donde toca
    a la figura (23-12-2026: a Columbina se le sujetaba el ala por la punta y no se veía moverse)."""
    if a.get('raiz'):      # puesta a mano: un ala rodeada de pelo toca la figura por todas partes
        return tuple(map(float, a['raiz']))
    x0, y0, x1, y1 = a['caja']
    if a.get('etiqueta') in ALAS:
        resto, r = _resto(a, mascara, figura)
        yy, xx = np.nonzero(mascara & (cv2.dilate(resto, np.ones((2 * r + 1,) * 2, np.uint8)) > 0))
        if len(xx) >= 20:
            return float(np.median(xx)), float(np.median(yy))
    return (x0 + x1) / 2, y0


def _partes_ala(s):
    """Un ala doble (dos abanicos con una muesca en medio) -> (las dos piezas, la junta); entera -> ([s], None).
    Se corta desde el fondo de la muesca (el entrante más hondo del contorno) hasta el borde de enfrente más cercano."""
    n = cv2.morphologyEx(s.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    contornos = cv2.findContours(n, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
    if not contornos:
        return [s], None
    c = max(contornos, key=cv2.contourArea)
    talla = max(cv2.boundingRect(c)[2:])
    puntos = c.reshape(-1, 2).astype(int)
    casco = cv2.convexHull(c, returnPoints=False)
    entrantes = cv2.convexityDefects(c, np.sort(casco, axis=0)[::-1]) if len(casco) > 3 else None
    if entrantes is None:
        return [s], None
    ini, fin, fondo, prof = max(entrantes.reshape(-1, 4), key=lambda e: e[3])
    if prof / 256 < 0.2 * talla:
        return [s], None
    v = puntos[fondo]
    fuera = (puntos[ini] + puntos[fin]) / 2 - v                       # hacia dónde se abre la muesca
    otros = puntos[((puntos - v) @ fuera) < -0.87 * np.linalg.norm(fuera) * np.linalg.norm(puntos - v, axis=1)]
    if not len(otros):
        return [s], None
    b = otros[np.argmin(((otros - v) ** 2).sum(1))]
    junta = np.zeros(s.shape, np.uint8)
    cv2.line(junta, tuple(map(int, v)), tuple(map(int, b)), 1, 3)
    isla = np.zeros(s.shape, np.uint8)
    cv2.drawContours(isla, [c], -1, 1, -1)      # el corte tiene que partir ESTA isla; las sueltas no cuentan como abanico
    total, etq = cv2.connectedComponents((s & (isla > 0) & (junta == 0)).astype(np.uint8), connectivity=4)
    if total < 3:
        return [s], None
    tallas = np.bincount(etq.ravel(), minlength=total)[1:]
    dos = np.argsort(tallas)[::-1][:2] + 1
    if tallas[dos[1] - 1] < 0.06 * s.sum():
        return [s], None
    lejos = [cv2.distanceTransform((etq != k).astype(np.uint8), cv2.DIST_L2, 5) for k in dos]
    primera = lejos[0] <= lejos[1]
    return [s & primera, s & ~primera], junta


def _accesorios(proyecto, forma, figura):
    """Los accesorios que se mueven (accesorios.json): cuelgan del centro de arriba de su caja."""
    try:
        lista = json.loads((proyecto / 'accesorios.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return []
    h, w = forma
    salida = []
    for a in lista:
        m = cv2.imread(str(proyecto / a['mascara']), cv2.IMREAD_GRAYSCALE)
        if m is None:
            continue
        if m.shape != (h, w):
            m = cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST)
        s = (m > 127) & figura
        if s.sum() < 50:
            continue
        x0, y0, x1, y1 = a['caja']
        raiz = raiz_de(a, s, figura)
        aire = None
        if a.get('etiqueta') in ALAS:      # las puntas que la máscara no alcanzó van con el ala; detrás de lo que asoma se ve el fondo
            resto, r = _resto(a, s, figura)
            cerca = cv2.dilate(s.astype(np.uint8), np.ones((6 * r + 1,) * 2, np.uint8)) > 0
            s = s | (figura & ~(resto > 0) & cerca)
            n = max(3, int(0.0625 * max(x1 - x0, y1 - y0)))      # a 1/8: el cierre es media ala y a tamaño real tarda segundos
            q = cv2.copyMakeBorder(cv2.resize(resto, (w // 8, h // 8), interpolation=cv2.INTER_AREA), n, n, n, n, cv2.BORDER_CONSTANT)
            q = cv2.morphologyEx(q, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)))[n:-n, n:-n]
            aire = s & ~(cv2.resize(q, (w, h), interpolation=cv2.INTER_NEAREST) > 0)
        bajo = np.zeros_like(s)
        partes, junta = _partes_ala(s) if aire is not None else ([s], None)
        if junta is not None:      # bajo la junta sigue el ala pintada: al separarse los abanicos no se abre una rendija
            n = max(3, int(0.06 * max(x1 - x0, y1 - y0)))
            bajo = s & (cv2.dilate(junta, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * n + 1,) * 2)) > 0)
            aire = aire & ~bajo
        for t in partes:
            yy, xx = np.nonzero(t)
            if len(partes) > 1:      # cada abanico, desde su propia base
                raiz = raiz_de({**a, 'caja': [xx.min(), yy.min(), xx.max() + 1, yy.max() + 1]}, t, (figura & ~s) | t)
            lejos = int(np.argmax((xx - raiz[0]) ** 2 + (yy - raiz[1]) ** 2))
            eje = _eje(np.ones_like(t) if aire is not None else t, raiz, (xx[lejos], yy[lejos]))
            # el motor dobla con el cuadrado de la posición: con la raíz, el ala gira desde la base y no se enrosca la punta
            salida.append((t, np.sqrt(eje) if aire is not None else eje,
                           {'tipo': 'accesorio', 'id': f"acc-{a['id']}", 'mov': MOVIMIENTO.get(a['tipo'], 'pendulo'),
                            'raiz': [raiz[0] / w, raiz[1] / h], 'largo': (y1 - y0) / h,
                            **({'amp': AMP_ALA, 'aire': aire & t, 'bajo': bajo & t} if aire is not None else {})}))
    return salida


def _farolillos(proyecto, forma, figura):
    """Lo que cuelga en el fondo (farolillos.json y su índice, de accesorios.luces_y_colgantes): gira rígido desde arriba, detrás de la figura."""
    try:
        lista = json.loads((proyecto / 'farolillos.json').read_text(encoding='utf-8'))
        mapa = cv2.imread(str(proyecto / 'farolillos_indice.png'), cv2.IMREAD_GRAYSCALE)
    except (OSError, ValueError):
        return []
    if mapa is None or not (proyecto / 'fondo_sin.jpg').exists():
        return []
    h, w = forma
    mapa = cv2.resize(mapa, (w, h), interpolation=cv2.INTER_NEAREST)
    salida = []
    for f in lista:
        s = (mapa == f['indice']) & ~figura
        if s.sum() < 50:
            continue
        alto = np.nonzero(s)[0].max() - f['raiz'][1] * h      # desde el enganche, aunque la figura tape la parte de arriba
        # el giro, con tope: la punta no puede salirse de la BANDA donde el motor busca la pieza
        giro = min(0.09, 0.6 * BANDA * max(h, w) / max(1, alto))
        salida.append((s, s.astype(np.float32), {'tipo': 'fondo', 'id': 'acc-farolillos', 'mov': 'pendulo', 'raiz': f['raiz'], 'largo': float(alto / h), 'giro': float(giro)}))
    return salida


def _objetos(proyecto, forma, figura):
    """Lo del recorte que no es de nadie (las peonías de jardin-palacio): primer plano, más paralaje."""
    h, w = forma
    gente = np.zeros((h, w), bool)
    for p in sorted((proyecto / 'instancias').glob('*.png')):
        m = cv2.imread(str(p), cv2.IMREAD_GRAYSCALE)
        if m is not None:
            gente |= (cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST) if m.shape != (h, w) else m) > 127
    if not gente.any():
        return []
    # Lo que queda fuera de las personas (ensanchadas) Y toca el borde de la lámina: el primer plano va
    # cortado por el marco. WHY el borde: el abanico de festival también se sale de la instancia de la
    # chica, pero lo lleva en la mano (como objeto, con más paralaje, se separaba de ella); las peonías
    # del jardín, en cambio, tocan el bajo del vestido en el recorte, así que "no toca a nadie" las perdía.
    r = max(3, int(0.01 * max(h, w)))
    resto = figura & (cv2.dilate(gente.astype(np.uint8), np.ones((2 * r + 1,) * 2, np.uint8)) == 0)
    n, etq, est, _ = cv2.connectedComponentsWithStats(resto.astype(np.uint8), connectivity=8)
    salida = []
    for i in range(1, n):
        x, y, bw, bh, area = est[i]
        # ponytail: solo una ESQUINA de abajo (borde inferior y un lateral) y como mucho el 10 %. Medido en 4
        # láminas (25-09): las peonías del jardín tocan abajo e izquierda; lo demás que salía eran trozos
        # de FONDO que isnet metió en el recorte (el agua y el cielo de Columbina, las rosas de las esquinas
        # de arriba de dos-caballeras, burbujas de Furina: solo abajo, solo un lado o arriba), y como primer
        # plano resbalaban por encima de la escena. Deja fuera algún primer plano de verdad; mejor eso.
        abajo, lado = y + bh >= h, x == 0 or x + bw >= w
        if area < OBJETO_MIN * h * w or area > 0.10 * h * w or not (abajo and lado):
            continue
        s = etq == i
        salida.append((s, np.ones((h, w), np.float32) * s, {'tipo': 'objeto', 'mov': 'objeto',
                                                             'raiz': [(x + bw / 2) / w, (y + bh) / h],
                                                             'largo': bh / h}))
    return salida


def _sin(capa_bgra, quitar):
    """La capa sin las piezas: color rellenado debajo; alfa solo donde queda cerca de lo que no se quita."""
    h, w = quitar.shape
    alfa = capa_bgra[:, :, 3]
    resto = (alfa > 127) & ~quitar
    r = max(2, int(FRANJA * max(h, w)))
    cerca = cv2.dilate(resto.astype(np.uint8), np.ones((2 * r + 1,) * 2, np.uint8)) > 0
    base = capa_bgra.copy()
    base[:, :, :3] = rellenar(capa_bgra[:, :, :3], ~resto)
    base[:, :, 3] = np.where(quitar & ~cerca, 0, alfa)
    return base


def generar(proyecto):
    """Escribe las piezas. False si falta la capa de pelo (pelo_frontal) o no hay nada que separar."""
    proyecto = Path(proyecto)
    cuerpo = cv2.imread(str(proyecto / 'col_cuerpo.png'), cv2.IMREAD_UNCHANGED)
    pelo = cv2.imread(str(proyecto / 'pelo_rgba.png'), cv2.IMREAD_UNCHANGED)
    sin_pelo = cv2.imread(str(proyecto / 'cuerpo_sin_pelo.png'), cv2.IMREAD_UNCHANGED)
    if cuerpo is None or pelo is None or sin_pelo is None or cuerpo.shape[2] != 4:
        return False
    h, w = cuerpo.shape[:2]
    figura = cuerpo[:, :, 3] > 127
    todas = (_mechones(proyecto, (h, w), pelo[:, :, 3] > 64) + _accesorios(proyecto, (h, w), figura)
             + _objetos(proyecto, (h, w), figura) + _farolillos(proyecto, (h, w), figura))[:MAX_PIEZAS]
    if not todas:
        return False
    idx = np.zeros((h, w), np.uint8)
    pos = np.zeros((h, w), np.float32)
    for k, (s, g, _) in enumerate(todas):
        libre = s & (idx == 0)                     # si se solapan, se queda la primera
        idx[libre] = k + 1
        pos[libre] = g[libre]
    # la pieza más cercana (y su posición) en la banda de alrededor: para buscar hacia atrás
    semillas = idx > 0
    dist, etq = cv2.distanceTransformWithLabels((~semillas).astype(np.uint8), cv2.DIST_L2, 5,
                                                labelType=cv2.DIST_LABEL_PIXEL)
    sy, sx = np.nonzero(semillas)                  # etiqueta L = semilla L-1, en orden de barrido
    banda_px = BANDA * (2 if any('amp' in m for _, _, m in todas) else 1)      # un ala llega el doble de lejos
    cerca = (dist <= max(3.0, banda_px * max(h, w))) & (etq > 0)
    donde = np.clip(etq - 1, 0, len(sy) - 1)
    banda = np.where(cerca, idx[sy[donde], sx[donde]], 0).astype(np.uint8)
    pos_banda = np.where(cerca, pos[sy[donde], sx[donde]], 0)
    for k, (_, g, m) in enumerate(todas):          # el ala gira mucho: fuera de ella, su propio eje y no el del píxel más cercano, que da un filo dentado
        if 'amp' in m:
            pos_banda = np.where(banda == k + 1, g, pos_banda)
    indice = np.zeros((h, w, 4), np.uint8)
    indice[:, :, 2] = idx                                          # R (BGR): la pieza de este píxel
    indice[:, :, 1] = np.round(np.where(semillas, pos, pos_banda) * 255).astype(np.uint8)   # G
    indice[:, :, 0] = banda                                        # B: la más cercana
    indice[:, :, 3] = 255
    color = cuerpo.copy()
    suave = cv2.GaussianBlur(semillas.astype(np.float32), (0, 0), 0.8)
    color[:, :, 3] = (cuerpo[:, :, 3].astype(np.float32) * suave).astype(np.uint8)
    (proyecto / 'fondo_piezas.jpg').unlink(missing_ok=True)
    de_fondo = np.isin(idx, [k + 1 for k, (_, _, m) in enumerate(todas) if m['tipo'] == 'fondo'])
    if de_fondo.any():
        fondo = cv2.resize(cv2.imread(str(proyecto / 'fondo_sin.jpg')), (w, h), interpolation=cv2.INTER_AREA)
        color[de_fondo, :3] = fondo[de_fondo]
        color[de_fondo, 3] = (255 * suave[de_fondo]).astype(np.uint8)
        r = max(2, int(0.003 * w))      # y su borde: si se queda pintado, asoma una silueta quieta al girar
        limpio = rellenar(fondo, cv2.dilate(de_fondo.astype(np.uint8), np.ones((2 * r + 1,) * 2, np.uint8)) > 0)
        cv2.imwrite(str(proyecto / 'fondo_piezas.jpg'), limpio, [cv2.IMWRITE_JPEG_QUALITY, 95])
    de_pelo = np.isin(idx, [k + 1 for k, (_, _, m) in enumerate(todas) if m['tipo'] == 'mechon'])
    cv2.imwrite(str(proyecto / 'piezas.png'), color)
    cv2.imwrite(str(proyecto / 'piezas_indice.png'), indice)
    cv2.imwrite(str(proyecto / 'pelo_base.png'), _sin(pelo, de_pelo))
    base = _sin(sin_pelo, semillas & ~de_pelo & ~de_fondo)
    for k, (_, _, m) in enumerate(todas):
        aire = m.pop('aire', None)
        if aire is not None:
            aire, bajo = aire & (idx == k + 1), m.pop('bajo') & (idx == k + 1)      # solo lo suyo: lo que comparte con otra pieza es de la primera
            base[bajo] = cuerpo[bajo]
            borde = max(4, int(0.004 * w))      # y el filo medio transparente de alrededor, que se quedaba quieto como una miga
            base[aire | (cv2.dilate(aire.astype(np.uint8), np.ones((2 * borde + 1,) * 2, np.uint8)) > 0) & ~figura, 3] = 0
    cv2.imwrite(str(proyecto / 'cuerpo_base.png'), base)
    (proyecto / 'piezas.json').write_text(json.dumps([m for _, _, m in todas], indent=1), encoding='utf-8')
    return True


def demo():
    import tempfile
    h, w = 120, 160
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp)
        cuerpo = np.zeros((h, w, 4), np.uint8)
        cuerpo[20:120, 40:120] = (60, 60, 200, 255)          # figura roja
        cuerpo[20:90, 50:60, :3] = (20, 20, 20)              # un mechón oscuro
        pelo = np.zeros((h, w, 4), np.uint8)
        pelo[20:90, 45:75] = (35, 35, 35, 255)              # melena oscura...
        pelo[20:90, 50:60, :3] = (20, 20, 20)                # ...con el mechón dentro
        cv2.imwrite(str(p / 'col_cuerpo.png'), cuerpo)
        cv2.imwrite(str(p / 'pelo_rgba.png'), pelo)
        cv2.imwrite(str(p / 'cuerpo_sin_pelo.png'), cuerpo)
        mapa = np.zeros((h, w, 4), np.uint8)
        mapa[20:90, 50:60, 2] = 1
        cv2.imwrite(str(p / 'mechones_mapa.png'), mapa)
        (p / 'mechones.json').write_text(json.dumps([{'raiz': [55 / w, 20 / h], 'punta': [55 / w, 90 / h],
                                                       'largo': 70 / h}]))
        assert generar(p)
        ind = cv2.imread(str(p / 'piezas_indice.png'), cv2.IMREAD_UNCHANGED)
        assert ind[50, 55, 2] == 1 and ind[50, 30, 2] == 0, 'R: el mechón está en su sitio'
        assert ind[88, 55, 1] > ind[25, 55, 1], 'G crece de la raíz a la punta'
        assert ind[50, 61, 0] == 1 and ind[50, 61, 2] == 0, 'B: la banda de alrededor apunta al mechón'
        base = cv2.imread(str(p / 'pelo_base.png'), cv2.IMREAD_UNCHANGED)
        assert base[50, 51, 3] == 255 and base[50, 51, 2] < 60, f'debajo del mechón queda pelo oscuro: {base[50, 51]}'
        assert json.loads((p / 'piezas.json').read_text())[0]['tipo'] == 'mechon'
        # un farolillo del fondo: pieza aparte, borrado del fondo que va debajo, y la figura no se toca
        antes = cv2.imread(str(p / 'cuerpo_base.png'), cv2.IMREAD_UNCHANGED)
        fondo, far = np.full((h, w, 3), 90, np.uint8), np.zeros((h, w), np.uint8)
        fondo[30:60, 5:25], far[30:60, 5:25] = (0, 200, 255), 1
        cv2.imwrite(str(p / 'fondo_sin.jpg'), fondo, [cv2.IMWRITE_JPEG_QUALITY, 100])
        cv2.imwrite(str(p / 'farolillos_indice.png'), far)
        (p / 'farolillos.json').write_text(json.dumps([{'indice': 1, 'raiz': [15 / w, 30 / h]}]))
        assert generar(p)
        far = json.loads((p / 'piezas.json').read_text())[1]
        assert far['tipo'] == 'fondo' and far['giro'] > 0 and 'amp' not in far
        assert cv2.imread(str(p / 'piezas.png'))[45, 15, 2] > 240 and cv2.imread(str(p / 'fondo_piezas.jpg'))[45, 15, 2] < 130
        assert (cv2.imread(str(p / 'cuerpo_base.png'), cv2.IMREAD_UNCHANGED) == antes).all()
    fig = np.zeros((200, 200), bool); fig[100:200, 40:160] = True                      # cabeza y, encima, un ala
    ala = np.zeros_like(fig); ala[20:100, 80:120] = True
    a = {'etiqueta': 'wings', 'caja': [80, 20, 120, 100]}
    assert raiz_de(a, ala, fig | ala)[1] > 90, 'el ala se sujeta por donde toca la cabeza, no por la punta'
    assert raiz_de({**a, 'etiqueta': 'ribbon'}, ala, fig | ala) == (100, 20), 'un lazo sigue colgando de arriba'
    doble = np.zeros((200, 200), np.uint8)
    cv2.fillPoly(doble, [np.array([[100, 180], [30, 20], [105, 150]]), np.array([[100, 180], [180, 40], [105, 150]])], 1)
    cv2.circle(doble, (103, 170), 14, 1, -1)
    partes, junta = _partes_ala(doble > 0)
    assert len(partes) == 2 and junta is not None and partes[0][30, 36] != partes[0][60, 165], 'el ala doble sale en dos abanicos'
    assert ((partes[0] | partes[1]) == (doble > 0)).all() and not (partes[0] & partes[1]).any(), 'sin perder ni repetir píxeles'
    islas = np.zeros((200, 200), np.uint8)
    cv2.fillPoly(islas, [np.array([[100, 180], [30, 20], [60, 100], [20, 110]])], 1)
    cv2.rectangle(islas, (150, 20), (190, 80), 1, -1)
    total = _partes_ala(islas > 0)
    assert sum(t.sum() for t in total[0]) == (islas > 0).sum(), 'con trozos sueltos no se pierde nada'
    entera = np.zeros((200, 200), np.uint8)
    cv2.fillPoly(entera, [np.array([[100, 180], [30, 20], [130, 150]])], 1)
    assert len(_partes_ala(entera > 0)[0]) == 1, 'un ala entera no se corta'
    print('ok: piezas (mechón en su capa, banda de búsqueda, pelo debajo)')


if __name__ == '__main__':
    demo()
