# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Generar escena.json y LivelyProperties.json
"""
import json
import os
from pathlib import Path

import cv2
import numpy as np

from studio.piezas import raiz_de

OJO_MIN = 0.008   # ancho mínimo de un ojo, fracción del ancho de la lámina (ver _brillos_de_ojos)
# las dos imágenes de pelo_frontal: el motor nuevo las usa si están; el viejo sigue con 'cuerpo'
ASSETS_PELO = {'pelo': 'pelo_rgba.png', 'cuerpoSinPelo': 'cuerpo_sin_pelo.png',
               # studio/piezas.py: con ellas el motor dibuja cada pieza encima de pelo_base/cuerpo_base
               'piezas': 'piezas.png', 'piezasIndice': 'piezas_indice.png', 'piezasInfo': 'piezas.json', 'fondoPiezas': 'fondo_piezas.jpg',
               'peloBase': 'pelo_base.png', 'cuerpoBase': 'cuerpo_base.png',
               'rigPelo': 'rig_pelo.json', 'rigTela': 'rig_telas.json'}   # studio/huesos.py
MAX_CAPAS = 20  # el motor no lee más (ver scene-loader.js); 8 hasta el 2026-09-23, 12 hasta el 24, 16 hasta el 25


def _sin_hueco(salida):
    """capa -> ¿la mueve el motor sin gastar una de sus 20 zonas de shader? Las partículas se dibujan aparte y, con piezas, los accesorios
    van con ellas (engine.js los apaga en el shader). WHY 24-12-2026: en un banquete de 7 figuras ocupaban 3 huecos y se perdían los faroles."""
    try:
        piezas = {p.get('id') for p in json.loads((Path(salida) / 'piezas.json').read_text(encoding='utf-8'))}
    except (OSError, ValueError):
        piezas = set()
    return lambda c: c.get('tipo') in PARTICULAS or c.get('id') in piezas


def _zona(salida, id_capa, mascara):
    """Escribe zonas/<id>.png: el motor usa su canal alfa como zona de la capa."""
    destino = salida / 'zonas'
    destino.mkdir(parents=True, exist_ok=True)
    rgba = np.zeros((*mascara.shape[:2], 4), np.uint8)
    rgba[:, :, :3] = 255
    rgba[:, :, 3] = mascara
    cv2.imwrite(str(destino / f'{id_capa}.png'), rgba)
    return f'zonas/{id_capa}.png'


# Huecos que las figuras secundarias dejan libres para flores, kira, plantas, agua, colgantes y faroles. WHY 24-12-2026: en un banquete,
# la respiración de 7 figuras dejaba apagados los faroles, que se notan mucho más.
HUECOS_FONDO = 6
PARTICULAS = ('burbujas', 'destellos', 'polvo', 'nieve', 'lluvia', 'petalos', 'luciernagas', 'bokeh', 'fugaces', 'brasas', 'mariposas', 'ondas', 'aurora', 'haces')


def _zona_ala(ala, figura, centro):
    """(zona uint8, ancla normalizada) para que un ala gire desde su raíz, la parte más cercana a `centro` (px).

    WHY la zona baja junto a lo demás de la figura y junto al borde de la lámina: ahí el giro rasga (medido en Remielle y Ronova).
    WHY solo los trozos grandes cuentan como «lo demás»: una mota suelta del recorte clavaba el ala por el medio."""
    h, w = ala.shape
    esc = w / 2560
    k = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(3, int(n * esc)) | 1,) * 2)
    grandes = lambda m, area: np.isin((c := cv2.connectedComponentsWithStats(m.astype(np.uint8)))[1],
                                      [i for i in range(1, c[0]) if c[2][i, 4] >= area * esc * esc])
    ala = cv2.morphologyEx(ala.astype(np.uint8), cv2.MORPH_CLOSE, k(13)) > 0
    ala |= ~ala & ~grandes(~ala, 6000) & figura            # huecos de dentro: gemas, sombras entre plumas
    resto = grandes(cv2.morphologyEx((figura & ~ala).astype(np.uint8), cv2.MORPH_OPEN, k(9)), 20000)
    zona = cv2.GaussianBlur(cv2.dilate(ala.astype(np.uint8), k(51)).astype(np.float32), (0, 0), 9 * esc)
    zona *= np.clip((cv2.distanceTransform(1 - resto.astype(np.uint8), cv2.DIST_L2, 5) - 4 * esc) / (110 * esc), 0, 1)
    yy, xx = np.mgrid[:h, :w]
    for d in (xx, w - 1 - xx, yy, h - 1 - yy):
        if (ala & (d < 3)).any():                          # solo si el ala se corta en ese borde
            zona *= np.clip(d / (200 * esc), 0.12, 1)
    ys, xs = np.nonzero(ala)
    lejos = np.hypot(xs - centro[0], ys - centro[1])
    raiz = lejos <= np.percentile(lejos, 3)
    return (np.clip(zona, 0, 1) * 255).astype(np.uint8), [float(xs[raiz].mean()) / w, float(ys[raiz].mean()) / h]


BRISA = {'mecer': 0.65, 'acc-mecer': 0.65, 'colgar': 0.45}   # capa -> cuánto recorre respecto a antes: a 3 s va más rápido y con el mismo recorrido se veía nervioso


def una_brisa(capas):
    """Un solo viento de 3 s para todo lo suelto, el del pelo y las telas con huesos (el usuario, 25-12-2026, con Frieren: «Ese es»).
    Antes cada capa iba a su ritmo: 3, 4, 4,2 y 5 s. También quita la gema blanca de una escena anterior si la nueva ya late con su color."""
    if any(c.get('id') == 'gemas-halo' and c.get('color') for c in capas):
        capas[:] = [c for c in capas if c.get('id') != 'gemas']
    for c in capas:
        k = BRISA.get(c.get('id')) if c.get('tipo') == 'mecer' else None
        if k and 'brisa' not in c:
            c.update(brisa=0.0, intensidad=round(c.get('intensidad', 1.0) * k, 3))
        if 'brisa' in c:      # ya pasó por aquí: lo que tenga ahora es lo que quiere el usuario
            continue
        if c.get('id') == 'ropa' and c.get('tipo') == 'tela' and c.get('velocidad') == 0.35:
            c.update(brisa=0.0, velocidad=0.854)   # 3 s justos en capaTela
        if str(c.get('id')).startswith('acc-mov') and c.get('tipo') == 'tela' and c.get('velocidad') == 0.5:
            c.update(brisa=0.0, velocidad=0.854, intensidad=round(c.get('intensidad', 0.5) * 0.65, 3))
    return capas


def color_gemas(lamina, mascara):
    """Color vivo «#rrggbb» del cristal, o None (blancas, solo metal o de varios colores: el halo de siempre).
    El marco viene dentro de la máscara: el dorado, el cobre y la piel (tono 5-28) no cuentan. shortcut: una gema ámbar se queda sin color."""
    px = lamina[mascara > 0.5]
    if len(px) < 50:
        return None
    hsv = cv2.cvtColor(px[None].astype(np.uint8), cv2.COLOR_BGR2HSV)[0].astype(np.float32)
    viva = (hsv[:, 1] > 90) & (hsv[:, 2] > 70) & ((hsv[:, 0] < 5) | (hsv[:, 0] > 28))
    if viva.mean() < 0.08:
        return None
    z, peso = np.exp(1j * hsv[viva, 0] * np.pi / 90), hsv[viva, 1]
    tonos = np.exp(1j * np.arange(0, 180, 3) * np.pi / 90)
    cerca = (z[:, None] * tonos.conj()).real > np.cos(np.pi / 6)      # a menos de 15 de tono
    gana = int((cerca * peso[:, None]).sum(0).argmax())
    if peso[cerca[:, gana]].sum() < 0.65 * peso.sum():      # tonos repartidos
        return None
    m = (z * peso)[cerca[:, gana]].sum()
    tono = np.uint8([[[int(round(np.angle(m) % (2 * np.pi) * 90 / np.pi)) % 180, 215, 255]]])
    b, g, r = cv2.cvtColor(tono, cv2.COLOR_HSV2BGR)[0, 0]
    return f'#{r:02x}{g:02x}{b:02x}'


def _efectos_de_accesorios(salida, cuerpo, lamina, personajes, oscura, añadir):
    """Un efecto por accesorio reconocido (efectos_acc.json, de accesorios.py): alas, armas, flores y sombrillas."""
    from studio.color_acc import es_energia, tonos
    try:
        lista = json.loads((salida / 'efectos_acc.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return                                             # proyectos de antes: sin el archivo, la escena de siempre
    h, w = cuerpo.shape[:2]
    figura, esc = cuerpo[:, :, 3] > 127, w / 2560
    piezas = [(a, cv2.imread(str(salida / a['mascara']), cv2.IMREAD_GRAYSCALE)) for a in lista]
    piezas = [(a, cv2.resize(m, (w, h), interpolation=cv2.INTER_NEAREST) > 127) for a, m in piezas if m is not None]
    piezas = [(a, m) for a, m in piezas if m.any()]
    rgb = cv2.cvtColor(lamina, cv2.COLOR_BGR2RGB)
    suave = lambda z, r: (np.clip(cv2.GaussianBlur(z.astype(np.float32), (0, 0), r * esc), 0, 1) * 255).astype(np.uint8)
    # como mucho 4 alas: con más, el brillo y el contraluz se quedaban sin sitio entre las 20 capas del motor
    alas = sorted([(a, m) for a, m in piezas if a['etiqueta'] == 'wings'], key=lambda x: -x[1].sum())[:4]
    trazos = cv2.Canny(cv2.cvtColor(lamina, cv2.COLOR_BGR2GRAY), 60, 160) > 0
    def lisa(m):
        # WHY: el bastón dorado de Navia es tan vivo y claro como un sable de luz, pero está dibujado por dentro (11 % de trazos; el sable, 0,8 %)
        dentro = cv2.erode(m.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        return dentro.any() and trazos[dentro].mean() < 0.04
    luces = [m for a, m in piezas if a['etiqueta'] in ('weapon', 'staff') and es_energia(rgb, m) and lisa(m)]
    todas = np.logical_or.reduce([m for _, m in alas]) if alas else np.zeros((h, w), bool)
    # WHY: la alita de Columbina (5 %) va sobre la cabeza, y sus chispas le caían delante de la cara; las pequeñas solo aletean
    poder = todas.sum() >= 0.08 * figura.sum() and bool(alas)
    if alas and personajes:
        an = personajes[0]['anclas']
        p, q = an.get('cabeza') or an.get('cintura'), an.get('cintura') or an.get('cabeza')
        bx, by, bw, bh = personajes[0]['bbox']
        centro = ((p[0] + q[0]) / 2 * w, (p[1] + q[1]) / 2 * h) if p else ((bx + bw / 2) * w, (by + bh / 2) * h)
        for n, (a, m) in enumerate(alas):
            zona, raiz = _zona_ala(m, figura, centro)
            añadir(f"ala-{a['id']}", 'coleta', f'Ala {n + 1}', zona, ancla=raiz, intensidad=0.55, velocidad=0.55 + 0.07 * (n % 3))
    if poder:
        # WHY la luz se retira de lo casi blanco: ahí solo quemaba el borde de las plumas
        claro = cv2.GaussianBlur(lamina.min(2).astype(np.float32), (0, 0), 6 * esc)
        añadir('alas-energia', 'aura', 'Alas: energía', suave(todas * 0.45 * np.clip((205 - claro) / 60, 0, 1), 4), umbral=40, intensidad=1.3, velocidad=0.9)
    if luces:
        hoja = np.logical_or.reduce(luces).astype(np.float32)
        halo = np.clip(cv2.GaussianBlur(hoja, (0, 0), 22 * esc) * 1.1, 0, 1) * (1 - hoja) * 0.8   # la luz sale de la hoja
        for i, tipo, peso, ajustes in (('energia', 'aura', 0.22, dict(intensidad=1.5, velocidad=1.0)),
                                       ('luz', 'latir', 0.2, dict(intensidad=0.9, velocidad=0.6, radio=1, ritmo='vela'))):
            añadir(f'armas-{i}', tipo, f'Arma de luz: {i}', (np.maximum(hoja * peso, halo) * 255).astype(np.uint8), umbral=40, **ajustes)
    gemas = [m for a, m in piezas if a['etiqueta'] == 'gem']
    if gemas:
        g = gemas[0].astype(np.float32)
        luz = np.clip(cv2.GaussianBlur(g, (0, 0), 14 * esc) * 1.6, 0, 1) * (1 - g)
        # WHY con la luz alrededor: solo con la gema encendida, en la maga (gemas de 30 px) el latido casi no se notaba
        # 25-12-2026: con color propio la luz late en su tono; sin él tomaba el de lo que hay debajo y sobre nubes salía blanca
        color = color_gemas(lamina, gemas[0])
        if color is None:
            añadir('gemas', 'latir', 'Gemas que laten', (np.maximum(g, luz * 0.45) * 255).astype(np.uint8), umbral=40, intensidad=1.0, velocidad=0.5, radio=1, ritmo='mirada')
        # el arma de metal con cristales engastados también desprende luz, por el borde
        magicas = [m for a, m in piezas if a['etiqueta'] in ('weapon', 'staff') and not any(m is l for l in luces) and (m & gemas[0]).any()]
        if magicas:
            hoja = np.logical_or.reduce(magicas).astype(np.float32)
            luz = np.maximum(luz, np.clip(cv2.GaussianBlur(hoja, (0, 0), 16 * esc) * 1.1, 0, 1) * (1 - hoja) * 0.8)
            luz = np.maximum(luz, hoja * 0.15)
        if color:
            añadir('gemas-halo', 'aura', 'Gemas que laten', (np.maximum(luz * 0.62, g * 0.9) * 255).astype(np.uint8), umbral=40, intensidad=1.6, velocidad=0.9, color=color)
        else:
            añadir('gemas-halo', 'aura', 'Gemas: halo', (np.maximum(luz, g * 0.25) * 255).astype(np.uint8), umbral=40, intensidad=1.3, velocidad=0.9)
    quietas = [m for a, m in piezas if a['etiqueta'] in ('flower', 'umbrella', 'parasol')]
    if quietas:
        añadir('acc-mecer', 'mecer', 'Flores y sombrillas', suave(cv2.dilate(np.logical_or.reduce(quietas).astype(np.uint8), np.ones((3, 3), np.uint8)), 10),
               intensidad=0.8, velocidad=0.5)
    if oscura and (poder or luces):                         # las chispas, del color de la lámina y solo si el fondo es oscuro
        origen = np.logical_or.reduce(luces) if luces else todas
        colores = tonos(rgb, origen)
        if colores:
            cabeza = personajes[0].get('cara') if personajes else None
            zona = np.logical_or.reduce([todas] + luces)
            if cabeza:                                     # que no nazcan en la columna de la cara
                x0, x1 = int((cabeza[0] - 0.5 * cabeza[2]) * w), int((cabeza[0] + 1.5 * cabeza[2]) * w)
                zona[:, max(0, x0):x1] = False
            añadir('chispas', 'brasas', 'Chispas del color de la lámina', zona.astype(np.uint8) * 255, intensidad=0.9, velocidad=0.5, colores=colores)


def _disco(forma, centro, radio_rel):
    """Máscara circular alrededor de un ancla normalizada (para la zona de la mirada)."""
    h, w = forma
    m = np.zeros((h, w), np.uint8)
    cv2.circle(m, (int(centro[0] * w), int(centro[1] * h)), max(3, int(radio_rel * max(w, h))), 255, -1)
    return m


MELENA_MIN, MELENA_SALTO = 0.20, 0.07   # parte del pelo y hueco (del lado mayor) de una melena cortada por algo delante


def _recortar_mata(mascara, anclas, forma):
    """Deja solo el pelo unido a alguna cabeza: dilata, se queda con las componentes que
    tocan un ancla y recorta la máscara a ellas.
    WHY: el modelo mete motas sueltas y restos lejanos (un mechón a 300 px de su cabeza);
    cada mota bailaba por su cuenta sobre la ropa y se veía roto. Lo unido (puntas
    incluidas) se conserva tal cual, así que las melenas largas no pierden nada.
    Con UNA cabeza también se queda la melena grande y cercana que algo de delante separa (la lanza de
    la maga cortaba el 90 % de su pelo); lo falso medido es menor (8 %) o queda más lejos.
    shortcut: con varias cabezas no se rescata nada, no se sabe de quién es; hacerlo si aparece un caso.
    """
    h, w = forma
    binaria = (mascara > 127).astype(np.uint8) * 255
    radio = max(7, round(max(w, h) * 0.02))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radio * 2 + 1, radio * 2 + 1))
    dil = cv2.dilate(binaria, kernel)
    n, etiquetas, stats, _ = cv2.connectedComponentsWithStats(dil, connectivity=8)
    if n <= 1:
        return mascara
    buenas = set()
    for a in anclas:
        ax = min(w - 1, max(0, int(a[0] * w)))
        ay = min(h - 1, max(0, int(a[1] * h)))
        if etiquetas[ay, ax] > 0:
            buenas.add(int(etiquetas[ay, ax]))
    if not buenas:
        buenas = {int(1 + np.argmax(stats[1:, cv2.CC_STAT_AREA]))}
    elif len(anclas) == 1:
        area = np.bincount(etiquetas[binaria > 0], minlength=n)
        lejos = cv2.distanceTransform((~np.isin(etiquetas, list(buenas))).astype(np.uint8), cv2.DIST_L2, 5)
        buenas |= {i for i in range(1, n) if i not in buenas and area[i] >= MELENA_MIN * area.sum()
                   and lejos[etiquetas == i].min() <= MELENA_SALTO * max(w, h)}
    limpia = np.where(np.isin(etiquetas, list(buenas)), binaria, 0).astype(np.uint8)
    return limpia


def _caras_cerradas(bgr, caras, cajas):
    """Cajas [x, y, ancho, alto] de las caras que ya están dibujadas con los ojos cerrados.

    WHY (24-12-2026): el iris no las separa (una pestaña gruesa llena el 25 % de la caja, un iris chico el 8 %). En el centro de la
    caja, un ojo cerrado es casi todo piel (25-60 % de otro color, 5 ojos) y uno abierto no (65-99 %, 21 de 22); manda el mejor ojo de la cara.
    """
    r = []
    for x, y, w, h in ([int(v) for v in c[:4]] for c in caras):
        suyas = [[int(v) for v in o] for o in cajas if x <= (o[0] + o[2]) / 2 <= x + w and y <= (o[1] + o[3]) / 2 <= y + h]
        mejilla = bgr[max(0, y + h // 2):y + int(.85 * h), max(0, x + w // 4):x + 3 * w // 4]
        if not suyas or not mejilla.size:
            continue
        lab = lambda z: cv2.cvtColor(z, cv2.COLOR_BGR2LAB).astype(np.float32).reshape(-1, 3)
        piel, abierto = np.median(lab(mejilla), axis=0), []
        for a, b, c_, d in suyas:
            qx, qy = (c_ - a) // 4, (d - b) // 4
            z = bgr[max(0, b + qy):d - qy, max(0, a + qx):c_ - qx]
            if z.size:
                abierto.append(float((np.linalg.norm((lab(z) - piel) * (.6, 1, 1), axis=1) > 22).mean()))
        if abierto and max(abierto) < 0.62:
            r.append([x, y, w, h])
    return r


def construir_capas(salida, personajes, nombre_cuerpo='col_cuerpo.png', ids_instancias=None):
    """Capas v18 a partir de las máscaras del pipeline.

    WHY: hasta ahora `generar_escena` solo emitía v17 (`efectos` con nombres fijos de Columbina),
    así que ninguna imagen nueva llegaba al motor WebGL. Esto traduce las máscaras reales a las
    capas que el motor sabe animar.
    """
    salida = Path(salida)
    leer = lambda n, gris=True: (
        cv2.imread(str(salida / n), cv2.IMREAD_GRAYSCALE if gris else cv2.IMREAD_UNCHANGED)
        if (salida / n).exists() else None)
    # el pelo en su propia capa, delante del cuerpo (pelo_frontal.py): pelo_rgba.png + cuerpo_sin_pelo.png
    from studio.pelo_frontal import generar as capa_de_pelo
    from studio.piezas import generar as separar_piezas
    if capa_de_pelo(salida):
        from studio.huesos import generar as con_huesos
        if not con_huesos(salida):   # pelo y telas con huesos (huesos.py); si no se puede, los mechones de siempre
            separar_piezas(salida)   # mechones, accesorios y primer plano, cada uno en su pieza

    mascaras_png = leer('mascaras.png', gris=False)
    pelo = mascaras_png[:, :, 2] if mascaras_png is not None else None   # BGR: R = pelo
    ropa = leer('ropa_mascara.png')
    ojos, pestanas = leer('ojos_mascara.png'), leer('pestanas_mascara.png')
    try:   # cajas del detector de ojos (accesorios.py); proyectos anteriores al 2026-09-23 no la tienen
        cajas_ojos = json.loads((salida / 'ojos.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        cajas_ojos = []
    try:   # caras de lado (accesorios._cara_tumbada): el párpado del motor solo sabe bajar en vertical
        tumbadas = json.loads((salida / 'tumbadas.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        tumbadas = []
    if ojos is not None and pestanas is None:
        pestanas = np.zeros_like(ojos)
    # WHY: con --skip-esrgan el cuerpo se llama cuerpo_rgba.png; el nombre real está en assets.
    cuerpo = leer(nombre_cuerpo, gris=False)
    if cuerpo is None or cuerpo.ndim != 3 or cuerpo.shape[2] != 4:
        return []
    alpha = cuerpo[:, :, 3]
    forma = alpha.shape[:2]
    if ojos is not None and ojos.shape == forma:
        try:
            caras_cerradas = _caras_cerradas(cuerpo[:, :, :3], json.loads((salida / 'caras.json').read_text(encoding='utf-8')), cajas_ojos)
        except (OSError, ValueError):
            caras_cerradas = []
        for x, y, cw, ch in caras_cerradas:   # ni parpadeo ni mirada
            suyos = np.zeros(forma, bool)
            suyos[max(0, y):y + ch, max(0, x):x + cw] = True
            ojos[suyos] = 0
        if caras_cerradas:
            print(f"   Caras con los ojos cerrados, sin parpadeo: {len(caras_cerradas)}")

    capas = []
    con_efectos = (salida / 'efectos_acc.json').exists() and (salida / 'efectos_acc.json').stat().st_size > 2
    sin_hueco = _sin_hueco(salida)
    def añadir(id_capa, tipo, nombre, mascara, umbral=127, **extra):
        # el tope del motor es de capas de shader: las partículas se dibujan aparte y van al final si no caben
        if mascara is None or (mascara > umbral).sum() < 64:
            return
        if tipo == 'parpadeo' and any(t[0] <= extra['ancla'][0] * mascara.shape[1] <= t[0] + t[2]
                                      and t[1] <= extra['ancla'][1] * mascara.shape[0] <= t[1] + t[3] for t in tumbadas):
            print(f"   Sin parpadeo: {id_capa} (cara tumbada)")
            (salida / 'zonas' / f'{id_capa}.png').unlink(missing_ok=True)   # si no, conservar_a_mano rescata el parpadeo de la escena anterior
            return
        aparte = lambda c: sin_hueco(c) and (con_efectos or c['tipo'] not in PARTICULAS)
        llenas = sum(not aparte(c) for c in capas)
        if len(capas) >= 32 or (llenas >= MAX_CAPAS and not aparte({'id': id_capa, 'tipo': tipo})):
            print(f"   Capa sin sitio: {id_capa}")
            return
        capas.append({'id': id_capa, 'tipo': tipo, 'nombre': nombre,
                      'zona': _zona(salida, id_capa, mascara), 'visible': True, **extra})

    # El pelo ondea por personaje, cada uno desde su propia cabeza: con una sola capa para
    # todos, el shader medía la distancia a una única ancla y el pelo del resto se deslizaba
    # en bloque en vez de nacer sujeto a su cabeza.
    # WHY solo con 1-2 personajes: cada capa de pelo gasta una de las 8; con 3+ se vuelve a
    # una sola capa para no dejar fuera respiración y mirada, que se notan más.
    if pelo is not None and 1 <= len(personajes) <= 2:
        for p in personajes:
            bx, by, bw, bh = p['bbox']
            h, w = forma
            caja = np.zeros(forma, np.uint8)
            caja[int(by * h):int((by + bh) * h), int(bx * w):int((bx + bw) * w)] = 255
            mechon = cv2.bitwise_and(pelo, pelo, mask=caja)
            cabeza_p = p['anclas'].get('cabeza')
            extra = {'ancla': cabeza_p} if cabeza_p else {}
            mechon = _recortar_mata(mechon, [cabeza_p] if cabeza_p else [], forma)
            if len(personajes) == 1:
                añadir('pelo', 'ondular', 'Pelo al viento', mechon, intensidad=0.65, velocidad=0.5,
                       direccion=0, **extra)
            else:
                añadir(f"pelo-{p['id']}", 'ondular', f"Pelo de {p['id']}", mechon, intensidad=0.65,
                       velocidad=0.5, direccion=0, **extra)
    else:
        # WHY: la ola del pelo nace en la cabeza y viaja a las puntas (como en Columbina).
        cabezas = [p['anclas']['cabeza'] for p in personajes if 'cabeza' in p['anclas']]
        if pelo is not None:
            pelo = _recortar_mata(pelo, cabezas, forma)
        cabeza = cabezas[0] if cabezas else None
        añadir('pelo', 'ondular', 'Pelo al viento', pelo, intensidad=0.65, velocidad=0.5,
               direccion=0, **({'ancla': cabeza} if cabeza else {}))
    # Mechones con física propia (mechones.py): cada uno con su resorte en el motor. La capa de pelo
    # sigue meciendo la melena entera; cada mechón suma su vaivén, que llega tarde y rebota.
    try:
        lista_m = json.loads((salida / 'mechones.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        lista_m = []
    if lista_m and (salida / 'mechones_mapa.png').exists():
        añadir('mechones', 'mechones', 'Mechones', leer('mechones_zona.png'), mapa='mechones_mapa.png',
               mechones=lista_m, intensidad=0.6, velocidad=0.5)
    # WHY tipo tela y no ondular: la ropa compartía la ola del pelo y la falda se meneaba
    # de lado como una melena (parecía que se movía la pierna). La tela cae desde la cintura.
    # WHY intensidad 0.3: la ropa cubre mucho lienzo; más fuerte cizallaba el cuello (6 px).
    cintura = personajes[0]['anclas'].get('cintura') if personajes else None
    añadir('ropa', 'tela', 'Ropa al viento', ropa, intensidad=0.3, velocidad=0.35,
           **({'ancla': cintura} if cintura else {}))

    instancias = [cv2.imread(str(salida / 'instancias' / f'{i}.png'), cv2.IMREAD_GRAYSCALE)
                  for i in (ids_instancias or [])]
    instancias = [m for m in instancias if m is not None]
    cosas = np.maximum.reduce(instancias) if instancias else None

    # WHY: respirar y mirada necesitan el centro de CADA figura; con una sola capa para todos,
    # el shader usaría un único centroide y el grupo se desplazaría en bloque en vez de respirar.
    # Solo la figura principal recibe mirada: con 8 capas de tope, gastar dos por personaje
    # secundario deja fuera al pelo o a las burbujas, que se notan mucho más.
    try:
        de_espaldas = not json.loads((salida / 'caras.json').read_text(encoding='utf-8'))      # de espaldas no hay cara que girar: se veía una sombra doble
    except (OSError, ValueError):
        de_espaldas = False
    for n, p in enumerate(personajes):
        if sum(not sin_hueco(c) for c in capas) >= MAX_CAPAS - (HUECOS_FONDO if n else 0):
            break
        bx, by, bw, bh = p['bbox']
        h, w = forma
        caja = np.zeros(forma, np.uint8)
        caja[int(by * h):int((by + bh) * h), int(bx * w):int((bx + bw) * w)] = 255
        caja_p = caja.copy()
        # WHY: la caja llegaba hasta la coronilla y la cabeza respiraba con el torso:
        # se veía toda la figura hincharse. Se corta el tercio alto (la misma regla con la
        # que detectar_personajes sitúa la cabeza) y respira solo el torso.
        # WHY también se corta por abajo (0.65): la caja llegaba a los pies y las piernas
        # respiraban con el pecho. El pecho está entre el cuello y la cintura.
        caja = np.zeros(forma, np.uint8)
        caja[int((by + 0.35 * bh) * h):int((by + 0.65 * bh) * h), int(bx * w):int((bx + bw) * w)] = 255
        torso = cv2.bitwise_and(caja, (alpha > 127).astype(np.uint8) * 255)
        # WHY: la caja de la figura incluye lo que el recorte trajera pegado (la sombrilla de
        # Navia ocupa media caja) y entonces "respiraba" toda la lámina. Cuando hay cara, el
        # torso se cuelga de ella con proporciones humanas. Ver personajes._buscar_cara.
        if p.get('torso') is not None:
            # el peso de personajes._peso_respiracion (0 cintura .. 1 hombros y arriba). WHY ensanchado
            # antes de difuminar: si el peso cae ya DENTRO de la silueta, el borde sube menos que el
            # interior y se aplasta; así el contorno sube entero y lo suave queda fuera, donde no hay figura.
            r = max(3, int(0.012 * max(h, w)))
            torso = cv2.GaussianBlur(cv2.dilate(p['torso'], np.ones((r, r), np.uint8)), (0, 0), r / 2)
        # WHY 0.45 (25-09): con el peso nuevo el shader sube hombros y cabeza ~0.2 % del alto de la
        # lámina (3-5 px); el valor viejo, 0.38, era para la escala desde el centro del torso.
        añadir(f"respira-{p['id']}", 'respirar', f"Respiración de {p['id']}", torso,
               intensidad=0.45, velocidad=0.35)
        if n == 0 and p.get('cara') and not de_espaldas:
            cerca, lejos = _zonas_giro(pelo, alpha, p['cara'], forma)
            centro = [p['cara'][0] + p['cara'][2] / 2, p['cara'][1] + p['cara'][3] / 2]
            añadir(f"giro-{p['id']}", 'giro', f"Giro de la cabeza de {p['id']} (flequillo y cara)", cerca,
                   ancla=centro, intensidad=0.6, velocidad=0.5, direccion=0)
            añadir(f"giro-atras-{p['id']}", 'giro', f"Giro de la cabeza de {p['id']} (melena de atrás)", lejos,
                   ancla=centro, intensidad=0.6, velocidad=0.5, direccion=180)
        # las demás figuras también parpadean (una capa cada una); la mirada, que gasta otra, solo la principal
        if n and p.get('cara') and ojos is not None and cv2.countNonZero(ojos) and not any(c['tipo'] == 'parpadeo' and any(
                p['cara'][0] <= (o[0] + o[2]) / 2 <= p['cara'][0] + p['cara'][2] and p['cara'][1] <= (o[1] + o[3]) / 2 <= p['cara'][1] + p['cara'][3]
                for o in c.get('ojos', [])) for c in capas):
            z = _zonas_de_cara(salida, forma, p['cara'])
            cx, cy = (p['cara'][0] + p['cara'][2] / 2) * w, (p['cara'][1] + p['cara'][3] / 2) * h
            z = z[0] if z and z[0][min(h - 1, int(cy)), min(w - 1, int(cx))] else np.zeros(forma, np.uint8)   # solo su propia cara
            if (cv2.bitwise_and(ojos, z) > 127).sum() >= 64:
                _capas_de_ojos(añadir, p['id'], cv2.bitwise_and(ojos, z), cv2.bitwise_and(pestanas, z), forma, z, cajas_ojos, mirada=False)
        if n == 0 and 'ojos' in p['anclas']:
            ojos_p = cv2.bitwise_and(ojos, caja_p) if ojos is not None else None
            # WHY (23-12-2026, Columbina): la caja de la figura principal abarcaba también la cara del fondo y el parpadeo
            # se quedaba con los dos primeros ojos: uno cerrado de una y uno solo de la otra. Con varias caras, cada una lleva
            # los suyos; la que los tiene cerrados o tapados (sin iris) no recibe ni parpadeo ni mirada.
            zonas_cara = _zonas_de_cara(salida, forma, p.get('cara'))
            if ojos is not None and zonas_cara and (len(zonas_cara) > 1 or p.get('cara')):
                hechas = len(capas)
                for i, z in enumerate(zonas_cara):
                    if (cv2.bitwise_and(ojos, z) > 127).sum() >= 64:
                        _capas_de_ojos(añadir, p['id'] + (f'-cara{i + 1}' if i else ''), cv2.bitwise_and(ojos, z),
                                       cv2.bitwise_and(pestanas, z), forma, z, cajas_ojos)
                if len(zonas_cara) > 1 or len(capas) > hechas:
                    continue   # con una sola cara y nada encontrado, siguen los respaldos de abajo
            if ojos_p is not None and (ojos_p > 127).sum() >= 64:
                _capas_de_ojos(añadir, p['id'], ojos_p, cv2.bitwise_and(pestanas, caja_p), forma,
                               caja_p, cajas_ojos)
                continue
            # WHY: el radio salía de la caja de la figura, así que con un objeto pegado (la
            # sombrilla) el disco de la mirada se hinchaba. Con cara, el radio es el de la cara.
            # WHY sin cara no hay mirada (21-12-2026): a la maga, de espaldas, se le movía un disco en la nuca.
            if not p.get('cara'):
                continue
            radio = p['cara'][2] * w / max(w, h) * 0.9
            añadir(f"mira-{p['id']}", 'mirada', f"Mirada de {p['id']}",
                   _disco(forma, p['anclas']['ojos'], radio), intensidad=0.5, velocidad=0.5)

    # Accesorios que se mueven (accesorios.json, de mayor a menor), con lo que quede de las 12 capas.
    # WHY el ancla arriba al centro de su caja: es por donde el lazo o el colgante está sujeto; la
    # tela cae desde el ancla y el péndulo gira alrededor de ella, así que la sujeción no se mueve.
    # WHY intensidades bajas: son piezas chicas junto a otras quietas (el lazo va en el sombrero).
    try:
        movibles = json.loads((salida / 'accesorios.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        movibles = []
    FUERZA = {'tela': 0.5, 'coleta': 0.35, 'ondular': 0.4}
    h, w = forma
    for a in movibles:
        mk = leer(a['mascara'])
        if mk is None:
            continue
        if mk.shape != forma:
            mk = cv2.resize(mk, (w, h), interpolation=cv2.INTER_NEAREST)
        x0, y0, x1, y1 = a['caja']
        borde = max(1, int(0.05 * max(x1 - x0, y1 - y0)))
        zona = cv2.GaussianBlur(cv2.dilate(mk, np.ones((3, 3), np.uint8)), (0, 0), borde)
        rx, ry = raiz_de(a, mk > 127, alpha > 127)
        añadir(f"acc-{a['id']}", a['tipo'], f"{a['etiqueta']} ({a['id']})", zona,
               ancla=[rx / w, ry / h], intensidad=FUERZA.get(a['tipo'], 0.4), velocidad=0.5)

    # Farolillos recortados (piezas.py, tipo 'fondo'): una sola capa para todos; con piezas no gasta zona de shader
    try:
        colgados = {k + 1 for k, p in enumerate(json.loads((salida / 'piezas.json').read_text(encoding='utf-8'))) if p['tipo'] == 'fondo'}
    except (OSError, ValueError):
        colgados = set()
    indice = leer('piezas_indice.png', gris=False)
    if colgados and indice is not None:
        zona = np.isin(indice[:, :, 2], list(colgados)).astype(np.uint8) * 255
        añadir('acc-farolillos', 'coleta', 'Farolillos que cuelgan', zona, ancla=[0.5, 0.0], intensidad=0.5, velocidad=0.45)

    fondo = leer('fondo_sin.jpg')
    if con_efectos:
        lamina = cv2.imread(str(salida / 'original_hd.png'), cv2.IMREAD_COLOR)
        lamina = cv2.resize(lamina, (w, h), interpolation=cv2.INTER_AREA) if lamina is not None else cuerpo[:, :, :3]
        # sin fondo no se sabe si es de noche: salen todos los efectos menos las chispas
        oscura = (cv2.resize(fondo, (w, h))[alpha <= 127] < 90).mean() >= NOCHE if fondo is not None and (alpha <= 127).any() else False
        try:   # un extra: si falla, la lámina sale sin él, pero sale
            _efectos_de_accesorios(salida, cuerpo, lamina, personajes, oscura, añadir)
        except Exception as e:
            print(f"   Sin efectos de accesorios ({type(e).__name__}: {e})")

    # Brillo y ambiente, con lo que quede de las 12 capas: las del personaje van antes porque se
    # notan más. WHY por lámina: antes toda imagen llevaba burbujas + destellos (lo pedía PRODUCT.md)
    # y todos los fondos se veían iguales; el usuario pidió más gama (2026-09-23).
    añadir('kira', 'kira', 'Brillo en gafas, joyas y metal', leer('brillantes_mascara.png'),
           intensidad=0.8, velocidad=0.5)
    # Fondo vivo (accesorios.fondo_vivo). Zona difuminada: el desplazamiento se apaga hacia el borde
    # en vez de rasgar la imagen por la silueta de la planta.
    # ENCENDIDAS de salida (23-12): cada zona la confirma CLIP. En una escena de antes siguen como estaban
    # (conservar_a_mano): apagadas de fábrica y apagadas por el usuario no se distinguen.
    for tipo, nombre, fuerza in (('mecer', 'Flores y ramas al viento', 0.6), ('agua', 'Agua con ondas', 1.0)):
        mk = leer(f'{tipo}_mascara.png')
        if mk is not None:
            fig = cv2.imread(str(salida / 'cuerpo_rgba.png'), cv2.IMREAD_UNCHANGED)
            if tipo == 'mecer' and fig is not None and fig.ndim == 3 and fig.shape[2] == 4:   # 25-12-2026, Frieren: las amapolas le mecían las piernas
                mk = np.where(cv2.resize(fig[..., 3], mk.shape[1::-1], interpolation=cv2.INTER_AREA) > 100, 0, mk).astype(np.uint8)
            añadir(tipo, tipo, nombre, cv2.GaussianBlur(mk, (0, 0), 0.004 * max(mk.shape)),
                   intensidad=fuerza, velocidad=0.5)
    añadir('colgar', 'mecer', 'Colgantes y punta del sombrero', leer('colgar_mascara.png'), umbral=40, intensidad=1.8, velocidad=0.45)
    añadir('fuego', 'latir', 'Llamas y faroles', leer('fuego_mascara.png'), umbral=40, intensidad=1.0, velocidad=0.5, ritmo='fuego')
    try:
        ambiente = json.loads((salida / 'ambiente.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        ambiente = {}
    fondo = leer('fondo_sin.jpg')
    fondo = cv2.resize(fondo, (w, h)) if fondo is not None else np.full((h, w), 128, np.uint8)
    libre = alpha <= 127
    oscuro = libre & (fondo < 90)
    noche = libre.any() and oscuro.sum() >= NOCHE * libre.sum()
    luz = _fuente_de_luz(fondo, libre)
    filas = np.arange(h)[:, None] / h
    zonas = {'destellos': cosas > 127 if cosas is not None else ~libre, 'burbujas': libre,
             'luciernagas': libre & (filas > 0.45), 'polvo': libre & (filas < 0.6),
             'fugaces': oscuro & (filas < 0.45), 'petalos': libre, 'bokeh': libre, 'brasas': libre,
             'nieve': np.ones((h, w), bool), 'lluvia': np.ones((h, w), bool), 'aura': _banda(alpha > 127)}
    extra = {}
    if luz:
        cx, cy, r = luz
        yy, xx = np.ogrid[:h, :w]
        # los rayos, por el fondo y fuera del disco: sobre la luna misma solo la quemarían
        zonas['rayos'] = libre & ((xx - cx) ** 2 + (yy - cy) ** 2 > (1.15 * r) ** 2)
        extra['rayos'] = {'ancla': [cx / w, cy / h]}
    chispas = any(c['id'] == 'chispas' for c in capas)
    for tipo in elegir_efectos(ambiente, noche, luz is not None):
        if tipo == 'luciernagas' and chispas:
            continue   # amarillas: chocan con las chispas del color de la lámina
        nombre, fuerza = EFECTOS[tipo]
        añadir(tipo, tipo, nombre, zonas[tipo].astype(np.uint8) * 255, intensidad=fuerza, velocidad=0.5,
               **extra.get(tipo, {}))

    # Espectro del audio (fase 2): anillo detrás del personaje principal, entre cabeza y cintura. Sin
    # el puente de audio (complementos/puente.py) no se ve; por eso va el último, con lo que sobre.
    if personajes:
        an = personajes[0]['anclas']
        cab, cin = an.get('cabeza'), an.get('cintura') or an.get('cabeza')
        if cab:
            centro = [(cab[0] + cin[0]) / 2, (cab[1] + cin[1]) / 2]
            # WHY del ancho de la figura: con 0.6 x (cabeza-cintura) el anillo quedaba DETRÁS de la
            # figura y solo asomaban dos barras (nieve, 24-09); tiene que rodearla para verse.
            radio = float(np.clip(0.75 * personajes[0]['bbox'][2] * w / h, 0.18, 0.45))
            añadir('espectro', 'espectro', 'Espectro del audio', np.full((h, w), 255, np.uint8),
                   ancla=centro, radio=radio, intensidad=0.8, velocidad=0.5)

    # El brillo de los ojos va en la capa de parpadeo (el motor lo dibuja sin capa propia).
    # WHY sin brillo donde hay un accesorio encima: a Columbina el antifaz le tapa los ojos y la
    # estrellita salía sobre el borde del antifaz.
    acc = leer('accesorios_mascara.png')
    tapado = (cv2.dilate(acc, np.ones((3, 3), np.uint8), iterations=max(1, int(0.0015 * max(h, w)))) > 127
              if acc is not None else np.zeros((h, w), bool))
    if ojos is not None:
        for c in capas:
            if c['tipo'] == 'parpadeo' and c.get('ojos'):
                c['brillos'] = [p for p in _brillos_de_ojos(cuerpo[:, :, :3], ojos, c['ojos'])
                                if not tapado[min(h - 1, int(p[1] * h)), min(w - 1, int(p[0] * w))]]
    if len(capas) > MAX_CAPAS:
        capas.sort(key=sin_hueco)   # el motor solo da zona de shader a las 20 primeras
    return capas


def _oleada(salida):
    """Por dónde empieza a florecer el marco: desde abajo si la lámina es de agua (el agua sube)."""
    try:
        amb = json.loads((salida / 'ambiente.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        amb = {}
    return 'abajo' if max(amb.get('burbujas', 0), amb.get('lluvia', 0)) >= AMBIENTE_MIN else 'arriba'


def _fuente_de_luz(fondo, libre):
    """(cx, cy, r) en px de la mancha muy clara mayor del fondo (la luna, una lámpara), o None.

    WHY del fondo y no de las lunas detectadas: en Columbina el detector de lunas encontró cuatro
    lunitas y no la luna grande que tiene detrás, que es la que ilumina la escena.
    """
    claro = ((fondo > 225) & libre).astype(np.uint8)
    n, _, st, cen = cv2.connectedComponentsWithStats(claro)
    if n < 2:
        return None
    k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    if st[k, cv2.CC_STAT_AREA] < 0.002 * fondo.size:
        return None
    return float(cen[k][0]), float(cen[k][1]), float(np.sqrt(st[k, cv2.CC_STAT_AREA] / np.pi))


def _banda(figura):
    """Borde de la figura, por fuera y un poco por dentro: la zona del contraluz (aura)."""
    r = max(3, int(0.012 * max(figura.shape)))
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    fuera = cv2.dilate(figura.astype(np.uint8), k) > 0
    dentro = cv2.erode(figura.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (r | 1, r | 1))) > 0
    return cv2.GaussianBlur((fuera & ~dentro).astype(np.float32), (0, 0), r / 2) > 0.2


def _brillos_de_ojos(bgr, ojos, cajas):
    """[x, y] normalizados del reflejo de cada ojo: el punto claro más aislado del ojo en su caja.

    WHY el top-hat y no el punto más claro: el blanco del ojo también es claro; el reflejo es un punto
    claro pequeño rodeado de iris oscuro, que es lo que el top-hat resalta. La estrellita del motor
    se enciende ahí, donde el ojo ya tiene su brillo dibujado; en otro sitio parecería una mota.
    """
    h, w = ojos.shape[:2]
    gris = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    puntos = []
    for x0, y0, x1, y1 in cajas:
        a, b, c, d = int(x0 * w), int(y0 * h), int(x1 * w), int(y1 * h)
        ojo = ojos[b:d, a:c] > 127
        # WHY el tamaño: en Columbina (ojos tapados por el antifaz) salían "ojos" de 14-18 px sobre la
        # cinta del pelo, el 0.4 % del ancho; los de Navia miden el 3-5 %. Un ojo más chico que el
        # 0.8 % tampoco luciría la estrellita.
        if ojo.sum() < 20 or c - a < OJO_MIN * w:
            continue
        k = max(3, (c - a) // 4) | 1
        realce = cv2.morphologyEx(gris[b:d, a:c], cv2.MORPH_TOPHAT, np.ones((k, k), np.uint8))
        yy, xx = np.unravel_index(np.argmax(np.where(ojo, realce, 0)), realce.shape)
        puntos.append([(a + xx) / w, (b + yy) / h])
    return puntos


# Efectos de ambiente: tipo -> (nombre en el estudio, intensidad)
EFECTOS = {'destellos': ('Destellos', 0.35), 'luciernagas': ('Luciérnagas', 0.6),
           'fugaces': ('Estrellas fugaces', 0.5), 'polvo': ('Polvo de estrellas', 0.4),
           'petalos': ('Pétalos', 0.5), 'nieve': ('Nieve', 0.5), 'lluvia': ('Lluvia', 0.5),
           'burbujas': ('Burbujas flotando', 0.5), 'bokeh': ('Luces desenfocadas', 0.6),
           'rayos': ('Rayos de luna', 0.6), 'aura': ('Contraluz', 0.5), 'brasas': ('Brasas', 0.7)}
AMBIENTE_MIN = 0.35   # probabilidad de CLIP (accesorios.ESCENAS) a partir de la que la escena "es" eso
# Noche: al menos esta fracción del fondo es oscura (gris < 90). Medido en el banco (23-09):
# Columbina 66 %; las de día, 0-25 % (Fallout, al atardecer, 25 %).
NOCHE = 0.45


def elegir_efectos(ambiente, noche, luz=False):
    """Tipos de efecto para la lámina, de más a menos propio de ella. Destellos sobre las figuras
    siempre; burbujas si las hay en el fondo, o si la lámina no pide nada propio (lo de antes).
    `noche`: fondo oscuro medido; `luz`: hay una fuente clara en el fondo (la luna)."""
    hay = lambda e: ambiente.get(e, 0) >= AMBIENTE_MIN
    efectos = ['destellos']
    if hay('noche'):                     # noche estrellada (CLIP)
        efectos += ['fugaces', 'luciernagas', 'polvo']
    elif noche:                          # oscura sin cielo: interior, ciudad de noche
        efectos += ['bokeh', 'polvo']
    if (noche or hay('noche')) and luz:
        efectos.append('rayos')
    if noche or hay('noche'):
        efectos.append('aura')
    if hay('cerezos'):
        efectos.append('petalos')
    if hay('nieve'):
        efectos.append('nieve')
    if hay('lluvia'):
        efectos.append('lluvia')
    if hay('llamas'):
        efectos.append('brasas')
    if hay('burbujas') or len(efectos) == 1:
        efectos.append('burbujas')
    return efectos


def _zonas_giro(pelo, alpha, cara, forma):
    """(cerca, lejos), uint8: lo que se acerca y lo que se aleja cuando la cabeza gira hacia el cursor.

    WHY (2026-09-25, el usuario: "trabaja ahora en el estilo 2.5D"; el documento lo pide: "entornos
    animados en 2.5D"): el paralaje movía la figura entera como una calcomanía. Un giro pequeño de la
    cabeza es paralaje DENTRO de ella: el flequillo (lo más cercano) va hacia el cursor, la cara algo
    menos y la melena de detrás al revés. WHY dos zonas y no una con 0.5 = quieto: al difuminar el
    borde de una zona con base 0.5, el anillo de transición pasa por "lejos del todo" y arrastra lo
    que haya alrededor; con dos zonas que empiezan en 0 no hay anillo.
    `cara` normalizada (x, y, ancho, alto) como en personajes.
    """
    h, w = forma
    fx, fy, fw, fh = cara[0] * w, cara[1] * h, cara[2] * w, cara[3] * h
    cx = fx + fw / 2
    yy, xx = np.ogrid[:h, :w]
    figura = alpha > 127
    pelo_b = (pelo > 127) & figura if pelo is not None else np.zeros((h, w), bool)
    cara_e = (((xx - cx) / (0.55 * fw)) ** 2 + ((yy - (fy + fh / 2)) / (0.6 * fh)) ** 2 <= 1) & figura
    flequillo = pelo_b & (np.abs(xx - cx) <= 0.6 * fw) & (yy >= fy - 0.4 * fh) & (yy <= fy + 0.55 * fh)
    cerca = np.maximum(cara_e * 0.5, flequillo * 1.0).astype(np.float32)
    # la melena que cae a los lados y detrás, hasta los hombros; la que baja más gira cada vez menos
    melena = pelo_b & ~flequillo & (np.abs(xx - cx) > 0.75 * fw) & (np.abs(xx - cx) < 3 * fw)
    lejos = melena * np.clip((fy + 3.0 * fh - yy) / (1.5 * fh), 0, 1).astype(np.float32)
    sigma = max(2.0, 0.2 * fh)
    r = int(np.ceil(4 * sigma)) + 2

    def suave(z):   # solo la caja de la zona y su margen: más lejos el desenfoque da cero
        s = np.zeros(z.shape, np.uint8)
        x, y, a, b = cv2.boundingRect((z > 0).astype(np.uint8))
        if a:
            caja = np.s_[max(0, y - r):y + b + r, max(0, x - r):x + a + r]
            s[caja] = (cv2.GaussianBlur(z[caja], (0, 0), sigma) * 255).astype(np.uint8)
        return s
    return suave(cerca), suave(lejos)


def _zonas_de_cara(salida, forma, principal, tope=3):
    """Una máscara por cara de caras.json (su caja y un margen), primero la de la figura principal y luego de mayor a menor."""
    h, w = forma
    try:
        caras = [c[:4] for c in json.loads((salida / 'caras.json').read_text(encoding='utf-8'))]
    except (OSError, ValueError):
        return []
    if principal:
        mx, my = (principal[0] + principal[2] / 2) * w, (principal[1] + principal[3] / 2) * h
        es_ella = lambda c: c[0] <= mx <= c[0] + c[2] and c[1] <= my <= c[1] + c[3]
    else:
        es_ella = lambda c: False
    zonas, lejos = [], []
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    for x, y, cw, ch in sorted(caras, key=lambda c: (not es_ella(c), -c[2] * c[3]))[:tope]:
        z = np.zeros(forma, np.uint8)
        z[max(0, int(y - 0.15 * ch)):int(y + 1.15 * ch), max(0, int(x - 0.15 * cw)):int(x + 1.15 * cw)] = 255
        zonas.append(z)
        lejos.append(np.hypot((xx - x - cw / 2) / cw, (yy - y - ch / 2) / ch))
    if len(zonas) > 1:      # caras juntas: cada ojo, de la cara más cercana
        suya = np.argmin(lejos, axis=0)
        zonas = [np.where(suya == i, z, 0).astype(np.uint8) for i, z in enumerate(zonas)]
    return zonas


def _capas_de_ojos(añadir, pid, ojos, pestanas, forma, caja_p=None, cajas_detector=None, mirada=True):
    """Mirada con solo los ojos y parpadeo con ojos + pestañas (máscaras de accesorios.py).

    WHY: la mirada movía un disco del tamaño de la cara (11% de la lámina en Navia): se
    desplazaba media cabeza. Ahora se mueve el ojo, con la zona difuminada hacia el borde para
    que el iris vaya más que el contorno y el párpado no se meta dentro.
    WHY la intensidad sale del ancho del ojo: el shader desplaza como mucho 0.008*intensidad del
    ancho de la lámina (ver `mirada` en shader.glsl); se busca ~20% del ancho del iris, que es lo
    que un iris puede correrse sin salirse; el ancho es el del iris (la máscara de ojos ya no
    lleva el párpado), así que el factor es 25 y no 15; y x2 (50) porque el motor lee la zona a
    1024 px y la difumina 10 px (~40 px en la lámina): en un ojo de 52 px de alto la zona del iris
    llega a media fuerza, y con 25 las sacadas movían el iris 1-2 px (medido con grabar.js).
    """
    h, w = forma
    n, _, est, cen = cv2.connectedComponentsWithStats((ojos > 127).astype(np.uint8), 8)
    if n <= 1:
        return
    # WHY contra la mancha mayor: la máscara trae brillos y trocitos de iris sueltos (en Navia
    # manchas de 6-13 px junto a ojos de 117 y 61) que hundían la mediana del ancho a la mitad.
    mayor = est[1:, cv2.CC_STAT_AREA].max()
    grandes = [i for i in range(1, n) if est[i, cv2.CC_STAT_AREA] >= 0.1 * mayor]
    # WHY el 0.8 % del ancho, como _brillos_de_ojos: en Columbina (ojos tapados por el antifaz) los
    # "ojos" de 14-18 px sobre la cinta del pelo parpadeaban y seguían al cursor.
    # una cara chica tiene ojos más chicos: valen si el detector vio ahí un ojo de al menos un quinto de su cara (24-12-2026, Xiao en la barca)
    cara_w = np.ptp(np.nonzero(caja_p.any(axis=0))[0]) / 1.3 if caja_p is not None and caja_p.any() else w
    vistos = [c for c in (cajas_detector or []) if c[2] - c[0] >= 0.2 * cara_w]
    grandes = [i for i in grandes if est[i, cv2.CC_STAT_WIDTH] >= OJO_MIN * w
               or any(c[0] <= cen[i][0] <= c[2] and c[1] <= cen[i][1] <= c[3] for c in vistos)]
    if not grandes:
        return
    ancho = float(np.median([est[i, cv2.CC_STAT_WIDTH] for i in grandes]))
    alto = float(np.median([est[i, cv2.CC_STAT_HEIGHT] for i in grandes]))
    centro = [float(np.mean([cen[i][0] for i in grandes])) / w, float(np.mean([cen[i][1] for i in grandes])) / h]
    suave = lambda m, r: cv2.GaussianBlur(m, (0, 0), max(1.0, r))
    k = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * max(1, int(r)) + 1,) * 2)

    zona = suave(cv2.dilate(ojos, k(0.1 * alto)), 0.25 * alto)
    if mirada:
        añadir(f"mira-{pid}", 'mirada', f"Mirada de {pid}", zona, ancla=centro,
               intensidad=round(float(np.clip(50 * ancho / w, 0.2, 1.2)), 3), velocidad=0.5)
    # Parpadeo con párpado (shader `parpado`): cada ojo lleva su caja, porque con un centro común
    # los ojos de Navia, a alturas distintas, se cerraban hacia una línea que no era la suya.
    # La zona solo marca dónde actúa: la caja del ojo más la franja del párpado de encima (0.8 de
    # su alto, donde están las pestañas) y un margen a los lados, que es por donde se difumina.
    # WHY las cajas del detector de ojos (ojos.json) y no las de la máscara: el ojo derecho de
    # Navia, medio tapado por las gafas, deja en la máscara un trozo de iris de 61x19 px y ese ojo
    # ni se cerraba; y juntando ojo + pestañas la caja subía hasta el flequillo (las pestañas
    # llevan trazos de mechón) y al parpadear se arrastraba pelo. La del detector es el ojo con su
    # línea de pestañas arriba, que es justo lo que el shader baja. La máscara queda de respaldo.
    xyxy = [c for c in (cajas_detector or [])
            if caja_p[min(h - 1, (c[1] + c[3]) // 2), min(w - 1, (c[0] + c[2]) // 2)] > 127]
    if not xyxy:
        union = cv2.bitwise_or(ojos, pestanas)
        ng, grupos, gst, _ = cv2.connectedComponentsWithStats(
            (cv2.dilate(union, k(0.25 * alto)) > 127).astype(np.uint8), 8)
        for g in sorted(range(1, ng), key=lambda g: -gst[g, cv2.CC_STAT_AREA])[:2]:
            ys, xs = np.nonzero((grupos == g) & (union > 127))
            if len(xs) >= 16:
                xyxy.append([int(xs.min()), int(ys.min()), int(xs.max() + 1), int(ys.max() + 1)])
    cajas, zona_p = [], np.zeros((h, w), np.uint8)
    # WHY la mitad del mayor: en una cara vuelta el ojo lejano es más estrecho (Columbina con pétalos: 20 px con el tope en 20,5) y guiñaba
    tope = max([c[2] - c[0] for c in xyxy], default=0)
    tope = min(OJO_MIN * w, 0.5 * tope) if tope >= OJO_MIN * w else OJO_MIN * w
    for x0, y0, x1, y1 in [c for c in xyxy if c[2] - c[0] >= tope][:2]:
        bw, bh = x1 - x0, y1 - y0
        cajas.append([round(x0 / w, 5), round(y0 / h, 5), round(x1 / w, 5), round(y1 / h, 5)])
        zona_p[max(0, int(y0 - 0.6 * bh)):int(y1 + 0.15 * bh), max(0, int(x0 - 0.3 * bw)):int(x1 + 0.3 * bw)] = 255
    # ojos cerrados o tapados: sin pestañas dibujadas en la zona, el parpadeo hace un borrón (31-12-2026, Columbina en la barca)
    pest = pestanas
    if pest is not None and pest.shape[:2] == zona_p.shape and cv2.countNonZero(((pest if pest.ndim == 2 else pest[..., 0]) > 127).astype(np.uint8) & (zona_p > 0).astype(np.uint8)) < 0.01 * cv2.countNonZero(zona_p):
        print(f"   Sin parpadeo para {pid}: los ojos no se ven abiertos")
        return
    añadir(f"parpadeo-{pid}", 'parpadeo', f"Parpadeo de {pid}", zona_p,
           ancla=centro, ojos=cajas, intensidad=1.0, velocidad=0.5)

AJUSTES_A_MANO = ('intensidad', 'velocidad', 'visible', 'direccion', 'brisa')   # brisa: sin ella, rehacer un fondo volvía a bajarle la fuerza


def conservar_a_mano(nuevas, viejas, salida):
    """Capas nuevas + lo que el usuario (o un agente) había puesto a mano en la escena anterior.

    WHY (11-12-2026): regenerar reescribía las capas desde cero y Columbina perdió sus alitas, la melena larga, las
    flores que laten y las lunas que orbitan (movimiento medido 10 -> 5,8). Ahora: una capa con el mismo id guarda la
    intensidad, la velocidad y la visibilidad de antes; una capa vieja que el generador ya no crea se queda al final,
    si su zona (y su pieza) siguen existiendo. Las capas nuevas que antes no estaban entran con sus valores.
    WHY el orden de antes y lo nuevo al final: el motor solo anima las MAX_CAPAS (20) primeras capas de shader
    (motor/scene-loader.js); con lo nuevo delante, las alitas y la melena de Columbina quedaban fuera (movimiento 9,6).
    """
    # Capas sin id: el motor ya las descarta al cargar (scene-loader.js), no hay nada que conservar.
    viejas = [c for c in (viejas or []) if isinstance(c, dict) and c.get('id')]
    if not viejas:
        return nuevas
    salida = Path(salida); usadas, vistos, quedan = set(), set(), []
    existe = lambda r: r is None or (salida / r).exists()
    for v in viejas:
        if v['id'] in vistos:      # id repetido en la escena vieja: se queda la primera
            continue
        vistos.add(v['id'])
        j = next((j for j, c in enumerate(nuevas) if j not in usadas and c.get('id') == v['id']), None)
        if j is not None:
            usadas.add(j); n = nuevas[j]
            if n.get('color') and not v.get('color'):      # el halo con color hace también de «gemas»: basta con que una de las dos estuviera encendida
                n['visible'] = any(x.get('visible', True) for x in viejas if x['id'] in ('gemas', v['id']))
            else:
                n.update({k: v[k] for k in AJUSTES_A_MANO if k in v})
            quedan.append(n)
        elif existe(v.get('zona')) and existe(v.get('pieza')):
            quedan.append(v)
    def ya_se_mueve(c):   # un ala que ya movía otra capa (hecha a mano o de antes): dos capas la moverían dos veces
        zona = lambda x: cv2.imread(str(salida / x['zona']), cv2.IMREAD_UNCHANGED) if x.get('zona') else None
        if not str(c.get('id')).startswith('ala-') or (z := zona(c)) is None:
            return False
        z = z[..., 3] > 127
        for v in quedan:
            # el pelo no mueve alas, y «mecer» nace apagada; una capa hecha a mano y apagada sí cuenta: el usuario no quiere ese movimiento
            if str(v['id']).startswith('pelo-') or (v['id'] == 'mecer' and not v.get('visible', True)):
                continue
            if v.get('tipo') in ('coleta', 'ondular', 'tela', 'mecer') and v.get('id') != 'pelo' and (m := zona(v)) is not None and m.ndim == 3 and m.shape[2] == 4:
                if (z & (cv2.resize(m[..., 3], z.shape[::-1], interpolation=cv2.INTER_NEAREST) > 127)).sum() > 0.5 * z.sum():
                    return True
        return False
    def repetida(c):   # el brillo que ya estaba hecho a mano (las espadas y las alas de Remielle): dos capas iguales brillan el doble
        if c.get('tipo') not in ('aura', 'latir') or not c.get('zona') or (z := cv2.imread(str(salida / c['zona']), cv2.IMREAD_UNCHANGED)) is None:
            return False
        z = z[..., 3] > 127
        for v in quedan:
            # «aura» es la general de la figura, automática: contaba como repetida y dejaba sin brillo el bastón y sus gemas (25-12-2026)
            if v.get('tipo') in ('aura', 'latir') and v['id'] != 'aura' and v.get('zona') and (m := cv2.imread(str(salida / v['zona']), cv2.IMREAD_UNCHANGED)) is not None and m.ndim == 3 and m.shape[2] == 4:
                if z.any() and (z & (cv2.resize(m[..., 3], z.shape[::-1], interpolation=cv2.INTER_NEAREST) > 127)).sum() > 0.5 * z.sum():
                    return True
        return False
    # WHY 24-12-2026: rehacer un fondo le ponía lluvia a Ronova y burbujas a Remielle: el ambiente de un fondo ya hecho lo eligió el usuario
    sueltas = [c for j, c in enumerate(nuevas) if j not in usadas and c.get('tipo') not in (*PARTICULAS, 'espectro') and not repetida(c)]
    if (salida / 'piezas.json').exists():   # con piezas el motor apaga la malla vieja de mechones, pero le guardaba uno de sus 20 huecos
        quedan, sueltas = ([c for c in q if c.get('tipo') != 'mechones'] for q in (quedan, sueltas))
    if (salida / 'rig_pelo.json').exists():   # con huesos, el pelo es una sola malla: una segunda capa de pelo solo gasta hueco
        if any(c.get('tipo') == 'ondular' and str(c['id']).startswith('pelo') for c in quedan):
            sueltas = [c for c in sueltas if not (c.get('tipo') == 'ondular' and str(c.get('id')).startswith('pelo'))]
    todas = quedan + [c for c in sueltas if not ya_se_mueve(c)]
    if len(todas) > 20 and any(str(c.get('id')).startswith(('ala-', 'alas-', 'armas-', 'gemas', 'acc-mecer', 'fuego', 'colgar')) for c in sueltas):
        todas.sort(key=_sin_hueco(salida))   # si no, lo nuevo caía después de las partículas y quedaba quieto
    if len(todas) > 20:
        print(f"   Aviso: la escena tiene {len(todas)} capas y el motor solo anima las 20 primeras de shader: "
              f"{[c.get('id') for c in todas[20:]]} pueden quedar quietas")
    return todas


def generar_escena(salida, assets, anclas, lunas, amplitudes, efectos, generar_previews=True,
                   personajes=None, instancias=None):
    salida = Path(salida)
    previews_dir = salida / 'previews'
    if generar_previews:
        previews_dir.mkdir(exist_ok=True)

    capas = construir_capas(salida, personajes or [], assets.get('cuerpo', 'col_cuerpo.png'),
                            ids_instancias=[i['id'] for i in (instancias or [])])
    # WHY: el sidecar compilado (sidecar_main.pyc, no editable) sigue pidiendo retrato_mascaras.png,
    # que se dejó de generar el 2026-09-22 porque nadie lo leía; `validate` avisaba "Asset no
    # encontrado". La escena solo referencia lo que existe.
    assets = {**assets, **ASSETS_PELO}
    assets = {k: v for k, v in assets.items() if (salida / v).exists()}
    escena = {
        # WHY: v18 es lo que lee el motor WebGL. Se conservan los campos de v17 (anclas,
        # amplitudes, efectos) porque el estudio y `validar` siguen esperándolos.
        'version': 18,
        'assets': assets,
        'capas': capas,
        # WHY: con el relleno de LaMa detrás de la figura ya no asoma su silueta borrosa al separarse,
        # así que la figura puede despegarse el doble del fondo (más profundidad). Ver shader.glsl.
        'paralaje': 2.0 if (Path(salida) / 'relleno_lama.txt').exists() else 1.0,
        'widgets': [
            # el marco florido del launcher del usuario (engine.js, widget `marco`), primero para que
            # quede detrás de los demás; la oleada sube desde abajo si hay agua (como Furina en el launcher)
            {'id': 'marco', 'tipo': 'marco', 'oleada': _oleada(Path(salida))},
            {'id': 'reloj', 'tipo': 'reloj', 'x': 0.04, 'y': 0.05, 'escala': 1,
             'color': '#f4f1ea', 'formato24': True, 'segundos': False, 'fecha': True},
            {'id': 'musica', 'tipo': 'musica', 'x': 0.7, 'y': 0.8, 'escala': 1,
             'color': '#f4f1ea', 'portada': True, 'barras': True},
        ],
        'anclas': anclas,
        # WHY: un juego de anclas por figura. `anclas` sigue siendo el del personaje mayor
        # para no romper a los consumidores de v17 que esperan uno solo.
        # WHY: `torso` es la máscara en memoria que usa construir_capas; no va al JSON.
        'personajes': [{k: v for k, v in p.items() if k != 'torso'} for p in (personajes or [])],
        # Cada cosa detectada (personaje, mascota, objeto) con su máscara en instancias/.
        'instancias': instancias or [],
        'lunas': lunas,
        'amplitudes': amplitudes,
        'efectos': efectos,
        'controlesPorDefecto': {
            'respiracionReal': True,
            'vientoFuerza': amplitudes.get('vientoFuerza', 1.0),
            'ropa': True,
            'retrato': True,
            'retratoMirada': True,
            'retratoOjos': True,
            'reloj': True,
            'relojEsquina': 'tl',
            'musicaWidget': True,
            'climaCoord': '',
        }
    }

    escena_path = salida / 'escena.json'
    if escena_path.exists():      # volver a crear sobre un proyecto que ya tenía escena: no perder lo hecho a mano
        try:
            vieja = json.loads(escena_path.read_text(encoding='utf-8-sig'))
            escena['capas'] = conservar_a_mano(escena['capas'], vieja.get('capas'), salida)
            escena.update({k: vieja[k] for k in ('widgets', 'modulos') if isinstance(vieja.get(k), list)})      # los widgets que el usuario colocó
        except (ValueError, OSError, AttributeError, TypeError) as e:
            ilegible = escena_path.with_name('escena.json.ilegible')
            ilegible.write_bytes(escena_path.read_bytes())
            print(f"   Escena anterior ilegible ({e}): guardada en {ilegible.name}, no se conserva nada de ella")
    una_brisa(escena['capas'])
    try:
        from studio.vuelo import poner as con_vuelo
        escena['capas'] = con_vuelo(salida, escena['capas'])
    except Exception as e:   # opcional: sin el archivo o si falla, la ropa se mueve como siempre
        print(f"   Sin vuelo de la ropa ({type(e).__name__}: {e})")
    tmp = escena_path.with_name('escena.json.tmp')      # escribir aparte y cambiar: un corte a mitad no deja la escena rota
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(escena, f, indent=2, ensure_ascii=False)
    os.replace(tmp, escena_path)
    print(f"   escena.json guardado")
    try:
        from studio.orbita import poner as con_orbita
        if n := con_orbita(salida):
            print(f"   {n} lunas en órbita")
    except Exception as e:   # opcional: sin órbita las lunas quedan quietas, como siempre
        print(f"   Sin lunas en órbita ({type(e).__name__}: {e})")
    try:
        from studio.fuegos import poner
        poner(salida)
    except Exception as e:   # sin fuegos animados, la escena ya guardada vale igual
        print(f"   Sin fuegos artificiales ({type(e).__name__}: {e})")
    try:
        from studio.efectos_fondo import poner as con_efectos_fondo
        if ef_p := con_efectos_fondo(salida, reemplazar_fondo_vivo=True):
            print(f"   Efectos de fondo: {', '.join(ef_p)}")
    except Exception as e:   # opcional: sin él, el fondo queda como antes
        print(f"   Sin efectos de fondo extra ({type(e).__name__}: {e})")

    # Generar LivelyProperties.json
    props = {
        'version': 2,
        'properties': [
            {'name': 'respiracionReal', 'type': 'bool', 'label': 'Respiración real', 'default': True},
            {'name': 'vientoFuerza', 'type': 'float', 'label': 'Fuerza del viento', 'default': amplitudes.get('vientoFuerza', 1.0), 'min': 0, 'max': 3, 'step': 0.1},
            {'name': 'ropa', 'type': 'bool', 'label': 'Ropa ondulante', 'default': True},
            {'name': 'retrato', 'type': 'bool', 'label': 'Retrato vivo', 'default': True},
            {'name': 'retratoMirada', 'type': 'bool', 'label': 'Retrato mira cursor', 'default': True},
            {'name': 'retratoOjos', 'type': 'bool', 'label': 'Ojos morados', 'default': True},
            {'name': 'reloj', 'type': 'bool', 'label': 'Reloj y fecha', 'default': True},
            {'name': 'relojEsquina', 'type': 'combo', 'label': 'Esquina del reloj', 'default': 'tl', 'options': ['tl', 'tr', 'bl', 'br']},
            {'name': 'musicaWidget', 'type': 'bool', 'label': 'Widget de música', 'default': True},
            {'name': 'climaCoord', 'type': 'string', 'label': 'Clima lat,lon (ej: 4.71,-74.07)', 'default': ''},
            # Rendimiento (2026-09-25): el motor los lee en vivo (Engine.setPropiedad); por defecto 30 fps y 20 con batería
            {'name': 'fpsMax', 'type': 'combo', 'label': 'Rendimiento: cuadros por segundo', 'default': '30',
             'options': ['15', '24', '30', '60', 'sin tope']},
            {'name': 'modo', 'type': 'combo', 'label': 'Rendimiento: modo', 'default': 'auto',
             'options': ['auto', 'normal', 'ahorro', 'juego']},
            {'name': 'ahorroBateria', 'type': 'bool', 'label': 'Rendimiento: modo ahorro automático con batería', 'default': True},
        ]
    }
    props_path = salida / 'LivelyProperties.json'
    with open(props_path, 'w', encoding='utf-8') as f:
        json.dump(props, f, indent=2, ensure_ascii=False)
    print(f"   LivelyProperties.json guardado")

    # WHY: el motor NO se copia a la raíz; la app lo pone al día en engine/. Un index.html en la raíz
    # haría que el estudio tratara el proyecto como wallpaper con motor propio y no lo actualizara.
    return escena_path


def demo():
    # las probabilidades de CLIP medidas en el banco (24-09)
    assert elegir_efectos({'dia': 0.91, 'interior': 0.08}, False, True) == ['destellos', 'burbujas'], 'Navia: de día ni rayos'
    assert elegir_efectos({'noche': 0.80, 'burbujas': 0.15}, True, True) == [
        'destellos', 'fugaces', 'luciernagas', 'polvo', 'rayos', 'aura'], 'Columbina'
    assert elegir_efectos({'interior': 0.9}, True) == ['destellos', 'bokeh', 'polvo', 'aura'], 'cuarto oscuro: bokeh'
    assert elegir_efectos({'cerezos': 0.57, 'burbujas': 0.27}, False) == ['destellos', 'petalos']
    assert elegir_efectos({'burbujas': 0.99}, False) == ['destellos', 'burbujas']
    assert elegir_efectos({}, False) == ['destellos', 'burbujas'], 'sin CLIP: lo de siempre'
    print('ok: efectos según la lámina')
    # la melena que una lanza separa de la cabeza se queda; la mota, la lejana y la de otra cabeza, no
    pelo = np.zeros((400, 600), np.uint8)
    pelo[40:80, 100:140] = pelo[40:140, 180:300] = pelo[40:44, 340:344] = pelo[300:390, 500:590] = 255
    r = _recortar_mata(pelo, [(0.2, 0.15)], pelo.shape)
    assert r[60, 120] and r[60, 240] and not r[42, 342] and not r[340, 550]
    r = _recortar_mata(pelo, [(0.2, 0.15), (0.9, 0.85)], pelo.shape)
    assert r[60, 120] and r[340, 550] and not r[60, 240]



def demo_zonas():
    # la luna: la mancha clara mayor del fondo; y el reflejo del ojo, el punto claro aislado (no el
    # blanco del ojo, que es claro pero grande)
    fondo = np.full((200, 300), 40, np.uint8)
    fondo[20:60, 200:240] = 250
    fondo[150:155, 10:15] = 250
    cx, cy, r = _fuente_de_luz(fondo, np.ones_like(fondo, bool))
    assert abs(cx - 219.5) < 1 and abs(cy - 39.5) < 1 and 20 < r < 25, (cx, cy, r)
    bgr = np.full((100, 100, 3), 60, np.uint8)
    bgr[40:60, 20:45] = 235                       # blanco del ojo (grande)
    bgr[45:60, 45:65] = 70                        # iris
    bgr[48:51, 50:53] = 255                       # reflejo
    ojos = np.zeros((100, 100), np.uint8)
    ojos[40:62, 20:70] = 255
    (x, y), = _brillos_de_ojos(bgr, ojos, [[0.2, 0.4, 0.7, 0.62]])
    assert 0.49 <= x <= 0.53 and 0.47 <= y <= 0.51, (x, y)
    banda = _banda(np.pad(np.ones((20, 20), bool), 40))
    assert banda[50, 38] and not banda[50, 50], 'el aura rodea el borde de la figura, no su centro'
    z = np.full((200, 200, 3), (200, 215, 245), np.uint8); z[70:72, 30:70] = 30   # una raya: cerrado
    assert _caras_cerradas(z, [[0, 0, 200, 200, 1]], [[30, 60, 70, 80]]) == [[0, 0, 200, 200]] and not _caras_cerradas(z, [[0, 0, 200, 200, 1]], [])
    z[62:78, 36:64] = (120, 40, 60)
    assert not _caras_cerradas(z, [[0, 0, 200, 200, 1]], [[30, 60, 70, 80]])
    print('ok: luna, reflejo de los ojos y banda del aura')
    # viento único: dos veces da lo mismo, y lo hecho a mano con otro nombre no se toca
    v = [{'id': 'mecer', 'tipo': 'mecer', 'intensidad': 1.0, 'velocidad': 0.5}, {'id': 'ropa', 'tipo': 'tela', 'velocidad': 0.35},
         {'id': 'mecer-flores', 'tipo': 'mecer', 'intensidad': 1.0}, {'id': 'gemas', 'tipo': 'latir'}, {'id': 'gemas-halo', 'tipo': 'aura', 'color': '#ff0000'}]
    uno = json.dumps(una_brisa(v)); dos = json.dumps(una_brisa(v))
    assert uno == dos and v[0]['brisa'] == 0 and v[0]['intensidad'] == 0.65 and v[1]['velocidad'] == 0.854 and 'brisa' not in v[2] and len(v) == 4
    otra = conservar_a_mano([{'id': 'mecer', 'tipo': 'mecer', 'intensidad': 1.0}], v[:1], '.')
    assert una_brisa(otra)[0]['intensidad'] == 0.65, 'rehacer no vuelve a bajar la fuerza'
    a = una_brisa([{'id': 'acc-mov1', 'tipo': 'tela', 'intensidad': 0.8, 'velocidad': 0.5}])[0]; a.update(velocidad=0.5, intensidad=0.8)
    assert una_brisa([a])[0]['intensidad'] == 0.8, 'lo que se ajusta después manda'
    halo = lambda g, h: conservar_a_mano([{'id': 'gemas-halo', 'tipo': 'aura', 'color': '#ff0000', 'intensidad': 1.6}], [{'id': 'gemas', 'tipo': 'latir', 'visible': g}, {'id': 'gemas-halo', 'tipo': 'aura', 'visible': h, 'intensidad': 1.3}], '.')
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        zona = _zona(Path(t), 'z', np.full((20, 20), 255, np.uint8)); luz = lambda i: {'id': i, 'tipo': 'aura', 'zona': zona}
        quedan = lambda v: [c['id'] for c in conservar_a_mano([luz('gemas-halo')], [luz(v)], t)]
        assert quedan('aura') == ['aura', 'gemas-halo'] and quedan('espadas-energia') == ['espadas-energia'], 'el aura general no tapa las gemas; lo hecho a mano, sí'
    assert [next(c['visible'] for c in halo(g, h) if c['id'] == 'gemas-halo') for g, h in ((1, 0), (0, 0), (0, 1))] == [True, False, True] and halo(1, 1)[-1]['intensidad'] == 1.6
    im = np.zeros((40, 40, 3), np.uint8); im[:] = (40, 30, 220); todo = np.ones((40, 40), bool)
    assert color_gemas(im, todo)[1:3] == 'ff', color_gemas(im, todo)
    im[:, :30] = (60, 140, 220); assert color_gemas(im, todo)[1:3] == 'ff' and color_gemas(im[:, :30], todo[:, :30]) is None, 'el marco dorado no cuenta'
    im[:] = (40, 30, 220); im[:, 20:] = (220, 60, 30); assert color_gemas(im, todo) is None, 'dos colores: el halo de siempre'
    im[:] = 230; assert color_gemas(im, todo) is None, 'blanca'
    print('ok: un solo viento y color de las gemas')

if __name__ == '__main__':
    demo()
    demo_zonas()
