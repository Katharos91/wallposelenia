# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Separa la figura en personajes y sitúa las anclas de cada uno.

El pipeline asumía UN personaje y las anclas eran literales del arte de Columbina
(`cintura: [0.457, 0.35]`, y una `joya` que solo existe en esa ilustración). Una lámina con
cuatro figuras salía con una sola cabeza, en el sitio equivocado.

Las máscaras de pelo, ropa y piel ya son multi-personaje porque el modelo es semántico; aquí
se reparten por componente conexa del recorte, que es lo que separa una figura de otra.
"""
import cv2
import numpy as np

AREA_MINIMA = 0.004  # fracción del lienzo por debajo de la cual es un adorno, no un personaje
MAX_PERSONAJES = 8

# Una cara es un trozo de piel pequeño que cuelga de la masa de pelo de la cabeza. Los límites son
# fracción del área de SU figura: por encima de CARA_MAX no es una cara sino una tela o un objeto de
# color piel (en la lámina de Navia el modelo da la sombrilla crema como piel, y ocupa el 13%).
CARA_MIN, CARA_MAX = 0.0015, 0.06
PELO_CABEZA = 0.45   # fracción alta de la figura donde se busca la masa de pelo de la cabeza
VENTANA = 1.6        # se eligen los candidatos hasta 1.6x la distancia del más cercano

# WHY de esta regla y no otras (todas medidas sobre la lámina de Navia, que es el caso difícil:
# lleva gafas de sol, Charlotte tiene los ojos cerrados y su guante oscuro sale como pelo):
#  - "trozo de piel con pelo alrededor" elegía la mano (0.28 de pelo alrededor por el guante,
#    frente a 0.14 de la cara);
#  - "pelo encima" también elegía la mano (1.00 contra 0.53);
#  - buscar el par de ojos no encuentra ninguna de las dos caras, por las gafas y los ojos cerrados;
#  - la distancia a la masa de pelo sí separa: cara 0.66, mano 1.29 (en unidades de raíz del área
#    de esa masa), y en Charlotte su cara es la más cercana de las tres candidatas.


def _masa_de_pelo(propio, pelo):
    """(centro, escala) de la masa de pelo de la cabeza dentro de la figura, o None."""
    filas = np.flatnonzero(propio.any(axis=1))
    if len(filas) == 0:
        return None
    banda = np.zeros_like(propio)
    banda[filas[0]:filas[0] + max(1, int((filas[-1] - filas[0] + 1) * PELO_CABEZA))] = True
    n, _, stats, centros = cv2.connectedComponentsWithStats(((pelo > 127) & propio & banda).astype(np.uint8), 8)
    if n <= 1:
        return None
    i = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    area = float(stats[i, cv2.CC_STAT_AREA])
    if area < 0.01 * propio.sum():   # cuatro motas sueltas no son una cabeza
        return None
    return centros[i], np.sqrt(area)


def _buscar_cara(propio, piel, pelo):
    """(x, y, ancho, alto, máscara) de la cara dentro de la figura `propio`, o None."""
    area_figura = float(propio.sum())
    cabeza = _masa_de_pelo(propio, pelo)
    if area_figura <= 0 or cabeza is None:
        return None
    (cx_pelo, cy_pelo), escala = cabeza

    n, etiquetas, stats, centros = cv2.connectedComponentsWithStats(((piel > 127) & propio).astype(np.uint8), 8)
    candidatos = []
    for i in range(1, n):
        area = stats[i, cv2.CC_STAT_AREA]
        if not (CARA_MIN * area_figura <= area <= CARA_MAX * area_figura):
            continue
        x, y, bw, bh = (stats[i, c] for c in (cv2.CC_STAT_LEFT, cv2.CC_STAT_TOP,
                                              cv2.CC_STAT_WIDTH, cv2.CC_STAT_HEIGHT))
        if bw < 8 or bh < 8 or not 0.4 <= bw / bh <= 2.5:   # una cara no es un hilo ni una franja
            continue
        cx, cy = centros[i]
        if cy < cy_pelo - escala:      # la cara cuelga de la cabeza, no flota por encima
            continue
        candidatos.append((np.hypot(cx - cx_pelo, cy - cy_pelo) / escala, -area, i, (x, y, bw, bh)))
    if not candidatos:
        return None
    # de los que están cerca de la cabeza, el mayor: así una oreja o un trozo de frente sueltos
    # no le ganan a la cara entera.
    cerca = min(candidatos)[0] * VENTANA
    d, _, i, (x, y, bw, bh) = min((c for c in candidatos if c[0] <= cerca), key=lambda c: c[1])
    return int(x), int(y), int(bw), int(bh), etiquetas[y:y + bh, x:x + bw] == i


def _cara_de(propio, caras, piel):
    """La cara detectada (accesorios.py) cuyo centro cae dentro de `propio`, con el mismo formato
    que _buscar_cara, o None. WHY: la heurística de _buscar_cara se pierde con gafas de sol y
    sombreros grandes (mi-fondo-5: la mirada acababa en la flor del sombrero); un detector de caras
    no depende de que la piel y el pelo salgan bien del modelo de partes."""
    dentro = [c for c in (caras or ())
              if propio[min(propio.shape[0] - 1, int(c[1] + c[3] / 2)),
                        min(propio.shape[1] - 1, int(c[0] + c[2] / 2))]]
    if not dentro:
        return None
    x, y, bw, bh = (int(v) for v in max(dentro, key=lambda c: c[4])[:4])
    x, y = max(0, x), max(0, y)
    sub = (piel[y:y + bh, x:x + bw] > 127) & propio[y:y + bh, x:x + bw]
    if sub.sum() < 400:     # sin piel a la vista (gafas, mano delante): vale la figura en la caja
        sub = propio[y:y + bh, x:x + bw]
    return x, y, sub.shape[1], sub.shape[0], sub


def _centroide(mascara, norm):
    """Centroide normalizado de una máscara, o None si está vacía."""
    m = cv2.moments((mascara > 127).astype(np.uint8), binaryImage=True)
    if m['m00'] < 1:
        return None
    w, h = norm
    return [float(m['m10'] / m['m00']) / w, float(m['m01'] / m['m00']) / h]


def _cintura(sub, x0, y0, norm):
    """Fila más estrecha del tercio medio de la figura."""
    h, w = sub.shape[:2]
    desde, hasta = int(h * 0.30), max(int(h * 0.30) + 1, int(h * 0.60))
    filas = (sub[desde:hasta] > 0)
    anchos = filas.sum(axis=1).astype(float)
    anchos[anchos == 0] = np.inf
    if not np.isfinite(anchos).any():
        return None
    fila = desde + int(np.argmin(anchos))
    xs = np.flatnonzero(sub[fila] > 0)
    W, H = norm
    return [float(x0 + xs.mean()) / W, float(y0 + fila) / H]


def _peso_respiracion(propio, y_hombros, y_cintura):
    """uint8 (0-255) de la figura `propio`: cuánto sube cada píxel al inspirar.

    WHY (2026-09-25, el usuario: "la respiración más suave y menos artificial"): antes respiraba una
    caja de torso que el shader inflaba desde su centro, como un globo, con la cabeza quieta y el
    cuello estirándose. Ahora, como el "breath" de Live2D: 0 de la cintura para abajo, 1 de los
    hombros para arriba (cuello, cabeza, pelo y lo que lleve en alto suben juntos) y una rampa
    suave entre medias, que es donde el pecho se abre.
    """
    filas = np.arange(propio.shape[0], dtype=np.float32)[:, None]
    rampa = np.clip((y_cintura - filas) / max(1.0, y_cintura - y_hombros), 0.0, 1.0)
    rampa = rampa * rampa * (3 - 2 * rampa)
    return (propio * rampa * 255).astype(np.uint8)


def _cortes_por_valle(columnas, ancho_minimo):
    """Columnas donde el perfil del recorte se hunde entre dos figuras que se tocan.

    ponytail: heurística de proyección vertical; vale para personajes de pie uno al lado de
    otro, que es el caso común de una lámina. Si hace falta separar figuras superpuestas o
    tumbadas, el salto es a un modelo de segmentación de instancias (CartoonSegmentation).
    """
    cortes = []
    i = ancho_minimo
    while i < len(columnas) - ancho_minimo:
        ventana = columnas[i - ancho_minimo:i + ancho_minimo + 1]
        if columnas[i] == ventana.min() and columnas[i] < 0.45 * max(ventana[0], ventana[-1]):
            cortes.append(i)
            i += ancho_minimo  # WHY: un valle ancho no debe generar un corte por columna
        i += 1
    return cortes


def _separar(propio, ancho_minimo):
    """Divide una componente que agrupa varias figuras pegadas; devuelve máscaras booleanas."""
    # WHY: el perfil se mide solo en la banda de las cabezas. Abajo las faldas y capas se
    # solapan y no dejan valle, pero arriba los personajes casi siempre están separados.
    filas = np.flatnonzero(propio.any(axis=1))
    if len(filas) == 0:
        return [propio]
    alto = filas[-1] - filas[0] + 1
    banda = propio[filas[0]:filas[0] + max(1, int(alto * 0.40))]
    columnas = banda.sum(axis=0).astype(float)
    cortes = _cortes_por_valle(columnas, ancho_minimo)
    if not cortes:
        return [propio]
    trozos = []
    for a, b in zip([0] + cortes, cortes + [propio.shape[1]]):
        trozo = np.zeros_like(propio)
        trozo[:, a:b] = propio[:, a:b]
        if trozo.sum() > 0:
            trozos.append(trozo)
    return trozos


def _separar_por_caras(propio, caras):
    """Reparte una pieza entre las caras detectadas que caen dentro: cada píxel, a la más cercana.

    WHY: en dos_personajes (banco, 23-09) las dos figuras se solapan también en la banda de las
    cabezas, así que _separar no encuentra valle y salía UN personaje con las dos caras dentro: el
    de la izquierda se quedaba sin respiración, mirada ni parpadeo. Dos caras del detector son dos
    personajes (las falsas pequeñas ya las quita accesorios.CARA_MIN).
    ponytail: reparto por cercanía a la cara (Voronoi); un brazo que cruza hasta el otro lado se
    va con el otro personaje. Para la respiración y la mirada, que cuelgan de la cara, no importa.
    """
    alto, ancho = propio.shape
    centros = [(c[0] + c[2] / 2, c[1] + c[3] / 2) for c in (caras or ())]
    centros = [(x, y) for x, y in centros if propio[min(alto - 1, int(y)), min(ancho - 1, int(x))]]
    if len(centros) < 2:
        return [propio]
    ys, xs = np.nonzero(propio)
    duena = np.argmin([(xs - x) ** 2 + (ys - y) ** 2 for x, y in centros], axis=0)
    trozos = []
    for i in range(len(centros)):
        trozo = np.zeros_like(propio)
        trozo[ys[duena == i], xs[duena == i]] = True
        trozos.append(trozo)
    return trozos


def detectar_personajes(alpha, pelo, piel, ropa=None, caras=None, instancias=None, nucas=None):
    """Lista de personajes con bbox y anclas normalizadas (0-1), de arriba-izquierda.

    `alpha` es el canal alfa del recorte; `pelo`, `piel` y `ropa` las máscaras del modelo de partes.
    `caras`: las cajas de accesorios.detectar_accesorios (x, y, ancho, alto, score); si una cae en
    la figura, manda sobre la heurística de _buscar_cara. `instancias`: máscaras (0/255) del
    detector de instancias; lo que no cae en ninguna no es de nadie. `nucas`: cabezas de quien está
    de espaldas (accesorios.es_nuca): cuentan como cabeza en todo, pero el personaje sale sin `cara`.
    """
    de_frente, caras = caras, [*(caras or ()), *(nucas or ())]
    h, w = alpha.shape[:2]
    # Probado y descartado: buscar las figuras en piel+ropa+pelo en vez de en el recorte. La
    # idea era evitar las figuras fantasma que salen cuando el recorte se queda con burbujas y
    # objetos (Furina). Medido sobre el banco empeoró: la lámina de cuatro pasó de 4 aciertos a
    # 3, porque la máscara de partes es irregular y se pierde una figura. El recorte separa peor
    # los objetos pero da cuerpos más completos.
    binaria = (alpha > 127).astype(np.uint8)
    n, etiquetas, stats, _ = cv2.connectedComponentsWithStats(binaria, connectivity=8)

    candidatos = sorted(
        (i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= AREA_MINIMA * h * w),
        key=lambda i: -stats[i, cv2.CC_STAT_AREA],
    )[:MAX_PERSONAJES]

    # WHY: en una lámina los personajes se tocan, así que una sola componente conexa puede
    # contener a los cuatro. Se parte por los valles del perfil de columnas.
    piezas = []
    for i in candidatos:
        piezas += _separar(etiquetas == i, max(8, int(w * 0.05)))
    piezas = sorted(piezas, key=lambda m: -m.sum())[:MAX_PERSONAJES]
    # WHY: un brazo extendido o una capa suelta quedan al otro lado de un valle y entraban como
    # personaje propio. Se mide contra la pieza mayor, no contra el lienzo: un personaje de fondo
    # es pequeño en la imagen pero no comparado con el resto de su figura.
    if piezas:
        minima = 0.22 * piezas[0].sum()
        # WHY: el umbral relativo dejaba fuera a los personajes de fondo (Charlotte, al lado de
        # una Navia que ocupa media lámina). Si la pieza tiene cara, es un personaje aunque sea
        # pequeña; si no, sigue mandando el tamaño, que es lo que descarta brazos y capas sueltas.
        # WHY la heurística de cara solo sin detector: en la lámina de nieve (24-09) la melena que
        # vuela a un lado quedó separada por un valle, _buscar_cara le vio una cara y salió un
        # segundo personaje con el pelo anclado a una cabeza inventada; el detector veía una sola.
        # WHY: las peonías del primer plano de jardin-palacio entran en el recorte (bien: son primer
        # plano) y, sin cara pero grandes, salían como "personaje1". El detector de instancias solo
        # ve a la chica. Lo que cae casi entero fuera de toda instancia no es un personaje ni es DE
        # un personaje: ni cuenta ni se une a nadie (sigue en el recorte, con su paralaje).
        # Y una instancia es UNA persona: un trozo sin cara cuya instancia ya tiene un trozo con cara es
        # de esa persona (la cola del vestido de palacio-submarino, partida por un valle, salía como
        # "personaje2"). Sin cara en su instancia sí cuenta: alguien de espaldas.
        con_instancias = bool(caras and instancias)
        dueno = [None] * len(piezas)
        if con_instancias:
            inst = [(cv2.resize(mi, alpha.shape[1::-1], interpolation=cv2.INTER_NEAREST)
                     if mi.shape[:2] != alpha.shape[:2] else mi) > 127 for mi in instancias]
            for k, m in enumerate(piezas):
                comun = [(m & mi).sum() for mi in inst]
                if max(comun) >= 0.3 * m.sum():
                    dueno[k] = int(np.argmax(comun))
        de_alguien = lambda k: not con_instancias or dueno[k] is not None
        cara = [_cara_de(m, caras, piel) is not None for m in piezas]
        ocupadas = {dueno[k] for k in range(len(piezas)) if cara[k]} - {None}
        vale = [cara[k] or (m.sum() >= minima and de_alguien(k) and dueno[k] not in ocupadas)
                or (not caras and _buscar_cara(m, piel, pelo) is not None) for k, m in enumerate(piezas)]
        quedan = [k for k, v in enumerate(vale) if v]
        # WHY unir y no tirar: lo que se descarta (un brazo, una melena al viento) es de alguien; si
        # se tira, su pelo se queda sin capa que lo mueva. Va con la pieza aceptada más cercana de
        # su misma instancia, si la hay.
        for k in range(len(piezas)):
            if not vale[k] and quedan and de_alguien(k):
                c = np.argwhere(piezas[k]).mean(axis=0)
                suyas = [j for j in quedan if dueno[j] is not None and dueno[j] == dueno[k]] or quedan
                j = min(suyas, key=lambda j: np.hypot(*(np.argwhere(piezas[j][::8, ::8]).mean(axis=0) * 8 - c)))
                piezas[j] = piezas[j] | piezas[k]
        piezas = [piezas[j] for j in quedan]
    # Se reparte por caras DESPUÉS del filtro de tamaño: si no, al partir la figura mayor en dos
    # baja el umbral y un trozo sin cara (el borde izquierdo de dos_personajes) entraba como tercero.
    piezas = [t for m in piezas for t in _separar_por_caras(m, caras)][:MAX_PERSONAJES]
    # Izquierda a derecha, que es como los lee una persona.
    piezas.sort(key=lambda m: np.flatnonzero(m.any(axis=0))[0])

    personajes = []
    for orden, propio in enumerate(piezas):
        cols, filas = np.flatnonzero(propio.any(axis=0)), np.flatnonzero(propio.any(axis=1))
        x0, y0 = int(cols[0]), int(filas[0])
        bw, bh = int(cols[-1] - cols[0] + 1), int(filas[-1] - filas[0] + 1)
        # WHY: la cabeza está en el tercio alto de ESA figura, no de la imagen: en una lámina
        # con varios personajes cada uno empieza a una altura distinta.
        alto_cabeza = np.zeros_like(propio)
        alto_cabeza[y0:y0 + max(1, int(bh * 0.35)), x0:x0 + bw] = True
        cabeza_zona = propio & alto_cabeza

        pelo_cabeza = (pelo > 127) & cabeza_zona
        piel_cabeza = (piel > 127) & cabeza_zona
        # Cabeza: el conjunto pelo+piel de arriba. Ojos: solo la piel (la cara), algo por encima
        # de su centro, que es donde caen los ojos en un rostro de anime.
        cabeza = _centroide((pelo_cabeza | piel_cabeza).astype(np.uint8) * 255, (w, h))
        ojos = _centroide(piel_cabeza.astype(np.uint8) * 255, (w, h)) or cabeza
        if ojos is not None:
            ojos = [ojos[0], max(0.0, ojos[1] - 0.04 * bh / h)]
        recorte = propio[y0:y0 + bh, x0:x0 + bw].astype(np.uint8)
        cintura = _cintura(recorte, x0, y0, (w, h))

        # WHY: con un objeto grande de color piel dentro de la figura (la sombrilla crema de
        # Navia ocupa el 13% y el modelo la da como piel), el centroide de piel de la banda alta
        # cae en el objeto y la mirada acaba en el ala del sombrero. Anclar a la cara lo evita:
        # la cara se busca como trozo de piel pequeño rodeado de pelo. Ver _buscar_cara.
        cara = _cara_de(propio, de_frente, piel)
        nuca = None if cara else _cara_de(propio, nucas, piel)
        cara = cara or nuca or _buscar_cara(propio, piel, pelo)
        datos = {'id': f'personaje{orden + 1}', 'bbox': [x0 / w, y0 / h, bw / w, bh / h]}
        if cara is not None:
            fx, fy, fw, fh, _ = cara
            if nuca is None:   # sin `cara` no hay giro ni mirada; las anclas sí salen de la nuca
                datos['cara'] = [fx / w, fy / h, fw / w, fh / h]
            # los ojos de un rostro de anime caen algo por encima del centro de la cara
            ojos = [(fx + fw / 2) / w, (fy + fh * 0.42) / h]
            cabeza = [(fx + fw / 2) / w, (fy - fh * 0.25) / h]
            # WHY: la cintura salía de la fila más estrecha de la figura, y con la sombrilla
            # dentro de la figura esa fila cae en ella (x 0.26 en vez de 0.38). La x viene de la
            # cara; la y se conserva si la fila estrecha cae por debajo de la barbilla.
            y_cintura = cintura[1] * h if cintura else 0
            if not (fy + fh * 1.4 < y_cintura < fy + fh * 5):
                y_cintura = min(h - 1.0, fy + fh * 3.2)
            cintura = [(fx + fw / 2) / w, y_cintura / h]
            datos['torso'] = _peso_respiracion(propio, fy + fh * 1.25, y_cintura)
        else:
            # sin cara, proporciones de figura de pie: hombros a un quinto, cintura algo por encima de la mitad
            y_cin = cintura[1] * h if cintura else y0 + 0.55 * bh
            datos['torso'] = _peso_respiracion(propio, y0 + 0.2 * bh, max(y_cin, y0 + 0.35 * bh))
        datos['anclas'] = {k: v for k, v in (('cabeza', cabeza), ('ojos', ojos), ('cintura', cintura))
                           if v is not None}
        personajes.append(datos)
    return personajes


def demo():
    # dos figuras solapadas en una sola mancha, sin valle entre las cabezas, con una cara cada una
    mancha = np.zeros((200, 300), bool)
    mancha[20:200, 40:260] = True
    caras = [(60, 30, 40, 40, 0.7), (190, 20, 40, 40, 0.7)]
    izq, der = _separar_por_caras(mancha, caras)
    assert izq[50, 80] and der[40, 210] and not izq[40, 210], 'cada cara se queda su lado'
    assert (izq | der).sum() == mancha.sum() and not (izq & der).any(), 'reparto sin huecos ni solapes'
    assert len(_separar_por_caras(mancha, caras[:1])) == 1, 'con una sola cara no se parte'
    assert len(_separar_por_caras(mancha, [(0, 0, 10, 10, 0.9)] + caras[:1])) == 1, 'la cara de fuera no cuenta'
    # con detector de caras, un trozo sin cara (la melena al viento) se une al personaje, no es otro
    alpha = np.zeros((200, 300), np.uint8)
    alpha[40:200, 150:230] = 255                  # el cuerpo, con su cara
    alpha[40:70, 60:120] = 255                    # la melena al viento (chica), separada por un valle
    ps = detectar_personajes(alpha, np.zeros_like(alpha), np.zeros_like(alpha), caras=[(165, 45, 40, 40, 0.8)])
    assert len(ps) == 1 and ps[0]['bbox'][0] < 0.25, [p['bbox'] for p in ps]
    # de espaldas: la nuca coloca la cabeza igual que una cara, pero el personaje sale sin cara
    es = detectar_personajes(alpha, np.zeros_like(alpha), np.zeros_like(alpha), nucas=[(165, 45, 40, 40, 0.8)])
    assert len(es) == 1 and 'cara' in ps[0] and 'cara' not in es[0] and es[0]['anclas'] == ps[0]['anclas'], es
    # las flores grandes del primer plano, fuera de toda instancia: ni personaje ni pegadas a ella
    flores = alpha.copy()
    flores[120:200, 0:110] = 255
    chica = np.zeros_like(alpha)                  # la instancia: el cuerpo y su melena
    chica[35:200, 140:240] = 255
    chica[35:75, 55:125] = 255
    ps = detectar_personajes(flores, np.zeros_like(alpha), np.zeros_like(alpha),
                             caras=[(165, 45, 40, 40, 0.8)], instancias=[chica])
    assert len(ps) == 1 and 0.15 < ps[0]['bbox'][0] < 0.25, [p['bbox'] for p in ps]
    # la cola del vestido, grande y partida por un valle, en la MISMA instancia que la cara: es suya
    cola = np.zeros((200, 300), np.uint8)
    cola[40:200, 60:130] = 255                    # el cuerpo, con su cara
    cola[120:200, 180:280] = 255                  # la cola del vestido
    sirena = np.zeros_like(cola)
    sirena[30:200, 50:290] = 255
    ps = detectar_personajes(cola, np.zeros_like(cola), np.zeros_like(cola),
                             caras=[(75, 45, 40, 40, 0.8)], instancias=[sirena])
    assert len(ps) == 1 and ps[0]['bbox'][2] > 0.7, [p['bbox'] for p in ps]
    # ...pero en OTRA instancia sin cara es otra persona (de espaldas)
    otra = np.zeros_like(cola)
    otra[110:200, 170:290] = 255
    ps = detectar_personajes(cola, np.zeros_like(cola), np.zeros_like(cola),
                             caras=[(75, 45, 40, 40, 0.8)], instancias=[sirena & ~otra, otra])
    assert len(ps) == 2, [p['bbox'] for p in ps]
    print('ok: reparto de una figura entre sus caras; lo que no es de nadie no es personaje; '
          'una instancia, una persona')


if __name__ == '__main__':
    demo()
