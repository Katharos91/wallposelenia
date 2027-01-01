# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Accesorios y cara de cada personaje: detector por texto sobre el personaje recortado + SAM.

El modelo de partes solo conoce piel, ropa y pelo, así que un sombrero, unas gafas o un guante
caen en la clase que puntúe más (en mi-fondo-5 el ala del sombrero y el guante oscuro salían
como pelo y ondeaban). Aquí cada personaje se recorta SIN el fondo general (sobre gris neutro,
para que la ciudad de detrás no le dé pistas falsas) y se le pregunta por accesorios concretos a
Grounding DINO; cada caja que sobrevive a los filtros pasa a SAM, que da la máscara. Lo que salga
es rígido: se quita de pelo, piel y ropa para que el shader no lo anime.

De paso sale la caja de la cara, que es lo que necesitaba personajes.py: allí la cara se deducía
como "trozo de piel cerca de la mancha de pelo", y con gafas de sol o un sombrero grande caía en
la flor del sombrero.

Medido en mi-fondo-5 (Navia): sunglasses 0.71, hat 0.64 (ala y copa, 11% de la figura), glove
0.44, flower 0.43, face 0.36. El pelo NO se puede sacar así: "hair"/"long hair" devuelven una
caja que abarca la figura entera (la melena de verdad la cruza toda), y SAM con esa caja da el
personaje completo. El pelo sigue siendo cosa del modelo de partes.

WHY una consulta por etiqueta y no un prompt con todas: juntas compiten por los mismos tokens y
las flojas ni aparecen en bruto (el guante y el lazo desaparecían con grounding-dino-base).
WHY base y no tiny: tiny daba gafas de sol en el pelo y en una manga (0.31-0.34, frente a las
buenas en 0.41); base las separa limpio. Pesa ~0.9 GB en la caché de Hugging Face.

De paso, con SAM ya cargado sobre el personaje, se CRECE EL PELO (_crecer_pelo): puntos positivos
donde el modelo de partes está seguro de que hay pelo, negativos en la ropa segura, la cara y los
accesorios, y SAM extiende siguiendo el trazo. El modelo da probabilidad de pelo 0 fuera de la
cabeza (no duda: no lo ve), así que ninguna corrección basada en su probabilidad —rescate por
color, umbral más bajo— sirve; SAM parte de lo seguro y no necesita esa probabilidad. Medido en
Navia: pelo 10% -> 18% de la figura (flequillo, mechones bajo el ala y junto a la cara).

Y cada cara detectada se ANALIZA (_analizar_cara): ojos (Grounding DINO "eye" sobre la cara +
SAM, quitando lo que tiene color de piel: un ojo cerrado es solo párpado), pestañas (el trazo del
dibujo en la franja de cada ojo), la piel de la cara (SAM con la caja y puntos de piel segura bajo
los ojos) y el flequillo que el modelo daba como frente. Esa máscara con forma de cara sustituye a
los rectángulos que protegían la cara: dejaban cortes rectos en la frente de Navia y, en Charlotte,
SAM se llevaba a pelo las mejillas que caían fuera de la caja.
WHY el flequillo por trazo y no por color: piel y pelo tienen casi el mismo color (Navia a/b
138.6/155.9 contra 141.3/158.7); probado, medio rostro se iba a pelo. Lo que los separa es que el
pelo está dibujado con mechones (densidad de trazo 0.21 contra 0.045 de la mejilla) y, donde el
flequillo es liso, SAM lo extiende desde lo que ya es pelo sin pasar de la línea de los ojos.

Si falta transformers, segment_anything o algún peso (el sidecar CPU original no los trae), no se
detecta nada y el pipeline sigue exactamente como antes.
"""
import gc
import json
import os
from pathlib import Path

import cv2
import numpy as np

from studio import armas_gemas

from studio.refinar_piel import trazo_del_dibujo

DINO = 'IDEA-Research/grounding-dino-base'
DINO_CARPETA = 'grounding-dino-base'   # copia local en models/ (la pone instalar_gpu.ps1)
SAM_NOMBRE = 'sam_vit_b.pth'
# WHY los respaldos: los pesos van en models/ junto a los demás para que la app no dependa de la
# carpeta de entrenamiento ni de la caché de Hugging Face del usuario; si faltan, se usan esas.

ACCESORIOS = ('hat', 'sunglasses', 'glasses', 'glove', 'flower', 'ribbon', 'bow', 'jewelry',
              'umbrella', 'parasol', 'staff', 'weapon', 'wings')
UMBRAL = 0.28          # por debajo, en el banco, solo salía ruido
RELATIVO = 0.75        # dentro de una etiqueta, fuera lo que no llegue al 75% de la mejor
CAJA_MAX = 0.5         # una caja de más de media figura no es un accesorio: es "no lo encontré"
MASCARA_MAX = 0.4      # ni una máscara que se coma casi todo el personaje
# WHY topes por etiqueta (medido en la Columbina original, 2026-09-22): una "flor" de 0.29 se llevó
# el 24% de la figura y un "sombrero" de 0.32 la coronilla de pelo (no lleva sombrero). Los buenos
# de Navia y Charlotte: gafas 1-4%, guantes 2.6%, flores 0.3-1.5%, lazos 1.3%, sombreros 9-11%
# con 0.56-0.64. Una cosa chica no ocupa un cuarto del personaje, y un sombrero es obvio o no es.
TOPE_MASCARA = {'hat': 0.2, 'umbrella': MASCARA_MAX, 'parasol': MASCARA_MAX,
                'staff': MASCARA_MAX, 'weapon': MASCARA_MAX,
                # WHY 0.08 (11-12-2026, Columbina): la alita de la cabeza es el 5,3 % de su figura; con «wings» DINO también
                # señala las colas blancas del vestido, que miden 10-24 %.
                'wings': 0.08}
TOPE_PEQUENO = 0.05
# Alas grandes (18-12-2026, Remielle): por encima del tope de 'wings' se guardan como candidatas y decide CLIP, ya con DINO y SAM
# fuera de memoria. Medido en 22 láminas: las cuatro alas de Remielle dan 0,95-1,0; las colas de Columbina, 0,78 como mucho.
ALA_GRANDE, ALA_CLIP = (0.04, 0.4), 0.9
ALA_TEXTOS = ('feathered or magical wings', 'a dress or skirt', 'long hair', 'a cape or ribbon', 'an arm or leg', 'a person',
              'background scenery')
# Rígidos que reciben efecto propio en generar_escena (efectos_acc.json). Sombrero, gafas y guantes no: van con la cabeza y la mano.
CON_EFECTO = ('weapon', 'staff', 'flower', 'umbrella', 'parasol')
UMBRAL_ETIQUETA = {'hat': 0.4, 'umbrella': 0.4}
# Accesorios que se mueven (2026-09-23) y cómo: lazos y cintas caen como tela desde donde están
# sujetos, lo que cuelga (joyas) se balancea como péndulo, las plumas ondean. Lo demás (sombrero,
# gafas, guantes, flores, bastón) es rígido y se queda quieto. generar_escena lee accesorios.json.
MOVIBLES = {'ribbon': 'tela', 'bow': 'tela', 'jewelry': 'coleta', 'feather': 'ondular', 'wings': 'ondular'}
# Piezas que reflejan la luz: el brillo "kira" del motor solo barre estas (un sombrero de fieltro o
# un guante no brillan). Van a brillantes_mascara.png.
BRILLANTES = ('sunglasses', 'glasses', 'jewelry', 'staff', 'weapon')
# Qué escena es, para elegir los efectos de ambiente (ver generar_escena.elegir_efectos). Lo decide
# CLIP sobre la lámina entera. WHY CLIP y no DINO: DINO, con una sola etiqueta, siempre encuentra
# algo; a la Navia de día le dio nieve 0.51, lluvia 0.52 y cielo nocturno 0.65. CLIP reparte la
# probabilidad entre escenas y acertó las 8 láminas del banco (24-09): Navia día 0.91, Columbina
# noche 0.80, furina_burbujas burbujas 0.99, dos_personajes cerezos 0.57 (las rosas), FLUX noche.
CLIP = 'openai/clip-vit-large-patch14'
CLIP_CARPETA = 'clip-vit-large-patch14'
ESCENAS = {'noche': 'an anime illustration at night with a starry sky',
           'dia': 'an anime illustration on a bright sunny day',
           'cerezos': 'an anime illustration with cherry blossom petals falling',
           'nieve': 'an anime illustration with snow falling in winter',
           'lluvia': 'an anime illustration with rain falling',
           'burbujas': 'an anime illustration with floating bubbles underwater',
           'interior': 'an anime illustration inside a room',
           'llamas': 'an anime illustration surrounded by burning flames and fire'}
# Lo que se mueve fuera de los personajes (2026-09-25, del "sí a todo"): flores y ramas que se mecen,
# agua con ondas. DINO localiza y SAM pone el borde; la presencia la decide una puntuación alta
# (con una etiqueta DINO siempre encuentra algo, ver ESCENAS).
FONDO_VIVO = {'mecer': ('flowers', 'tree branches', 'leaves', 'bush', 'grass'),
              'agua': ('water', 'lake', 'river', 'sea', 'fountain pool')}
FONDO_UMBRAL = 0.25    # solo propone; decide CLIP (23-12): DINO llamaba agua al cielo y flores al bosque nevado
FONDO_TEXTOS = {'agua': ('water, a lake, a river or a pond', 'the sea or ocean waves', 'a wet street with reflections', 'a fountain'),
                'mecer': ('flowers', 'a bush or leaves', 'tree branches with blossoms', 'grass or a flower field'),
                'otro': ('the sky', 'clouds', 'the night sky with stars', 'a nebula or galaxy', 'the moon', 'snow on the ground',
                         'a snowy forest with tree trunks', 'a tree trunk', 'a building or a street', 'a person', 'long hair',
                         'clothes or fabric', 'a curtain', 'an abstract background', 'bubbles', 'fireworks', 'feathers or wings', 'a hat',
                         'lanterns or lights')}
FONDO_CLIP = {'agua': 0.4, 'mecer': 0.8}   # 16 láminas: agua buena 0.44-0.60; plantas buenas desde 0.81, bosque nevado 0.76
FONDO_MIN = {'agua': 0.02, 'mecer': 0.002}   # por debajo: una burbuja (1,4 %), una chispa de fuegos artificiales
FONDO_MAX = 0.2        # más de un quinto de la lámina es «el fondo entero», no una planta ni un estanque
PERSONAJE_MIN = 0.01   # instancias por debajo de esto (transeúntes del fondo) no se miran
# WHY: en mi-fondo-5 "weapon" encajó el mango de la sombrilla en diagonal, y la caja de un palo en
# diagonal contiene medio torso: SAM devolvió la blusa entera (13% de la figura) con 0.76 de
# confianza. Todas las buenas del banco dan >= 0.84. Si SAM duda de qué objeto es, no se usa.
SAM_MIN = 0.8
# WHY (10-12-2026): con SAM_MIN no basta. En prueba-navia "weapon" (el bastón en diagonal) pasó con >= 0.8 y su máscara
# era la blusa con la mano (15.7 % de la figura, quieta en la animación). Un palo es largo y estrecho: el rectángulo
# girado que lo encierra mide al menos PALO_PROPORCION veces más de largo que de ancho. Sombrillas aparte (tienen tela).
PALOS = ('staff', 'weapon')
PALO_PROPORCION = 3.0


def es_piel(mk, piel):
    """Un «accesorio» que se mueve y es sobre todo piel es un trozo de cuerpo (27-12-2026: la cadena del muslo, 76 % piel)."""
    return bool((mk & piel).sum() > 0.5 * mk.sum())


def llamas(img_rgb, figura):
    """Máscara 0..1 de las llamas pintadas: rojo-naranja-amarillo vivo y claro fuera de la figura. Solo si CLIP ve fuego:
    por color solo, un atardecer también pasaría."""
    hsv = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2HSV)
    calido = ((hsv[..., 0] <= 30) | (hsv[..., 0] >= 172)) & (hsv[..., 1] > 90) & ~figura
    vivo = np.clip((hsv[..., 2].astype(np.float32) - 170) / 70, 0, 1) * calido
    return cv2.GaussianBlur(vivo, (0, 0), max(1.0, 0.003 * img_rgb.shape[1]))


def sin_llamas_falsas(ambiente, img_rgb, figura):
    """Quita «llamas» si no hay amarillo vivo fuera de la figura, y reparte su parte entre las demás escenas.

    WHY (27-12-2026): CLIP ve fuego en alas y ojos rojos (0,62-0,88). Amarillo vivo medido: Cinderella 7,7 % de la
    lámina; esas tres, 0,02 %."""
    p = ambiente.get('llamas', 0)
    hsv = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2HSV)
    amarillo = (hsv[..., 0] >= 10) & (hsv[..., 0] <= 32) & (hsv[..., 1] > 90) & (hsv[..., 2] > 220) & ~figura
    if p == 0 or amarillo.mean() >= 0.01:
        return ambiente
    return {k: 0.0 if k == 'llamas' else round(v / max(1e-6, 1 - p), 3) for k, v in ambiente.items()}


def _proporcion(mk):
    """Largo / ancho del rectángulo girado mínimo que encierra la máscara."""
    pts = cv2.findNonZero(mk.astype(np.uint8))
    (_, _), (a, b), _ = cv2.minAreaRect(pts)
    return max(a, b) / max(min(a, b), 1.0)

OJO_MAX = 0.25        # una caja de "ojo" de más de un cuarto de la cara no es un ojo
# WHY 0.15: el ojo cerrado (guiño) de Charlotte puntúa 0.21, y con corte en 0.20 entraba unas veces
# sí y otras no. Lo que evita que se cuele una lente de las gafas es exigir la misma altura.
OJO_UMBRAL = 0.15
OJO_ALTURA = 0.25     # el segundo ojo, a menos de esta fracción del alto de la cara del primero
# WHY 0.62 (17-12-2026): en `lluvia` y `prueba-auto` la boca salía como ojo y todo lo de encima, media cara, pasaba a pelo. En 18
# proyectos los ojos caen entre 0,21 y 0,58 del alto de la cara y esas bocas en 0,64-0,79. Una cara boca abajo se queda sin ojos.
# OJO_ALTO: con el margen de arriba, en `palacio-submarino` salía un ojo en el nacimiento del pelo (0,01).
OJO_ALTO, OJO_BAJO = 0.12, 0.62
# Cabeza inclinada (22-12-2026): en `navidad` el ojo de abajo cae a 0,70 del alto y las reglas de arriba lo tiraban: guiñaba. En 24
# láminas todo lo que no es un ojo puntúa 0,41 o menos; dos cajas por encima de esto y a 45° o menos entre sí son los dos ojos.
OJO_SEGURO = 0.45
OJO_PAREJA = 0.25     # nota mínima del segundo ojo cuando solo sale uno y su pareja está en diagonal, al otro lado de la cara
PIEL_CARA_MAX = 0.9   # ni una piel de cara mayor que su caja: con 1.05x SAM se llevaba la melena
# Adornos del sombrero: se buscan DENTRO de su caja, donde no compiten con el resto del personaje.
# En Navia el lazo crema del sombrero salía como pelo porque la máscara del sombrero no lo cubría.
ADORNOS = ('bow', 'ribbon', 'feather')

# Crecer pelo: núcleo = máscara erosionada esta fracción del lado del recorte (9 px a 1024)
NUCLEO = 0.008
PUNTOS_PELO, PUNTOS_ROPA = 8, 6
# ponytail: por encima de los ojos de la caja de la cara suele haber flequillo, no frente; la piel
# de ahí puede pasar a pelo. Si un personaje con frente despejada la pierde, subir este corte.
CARA_PROTEGIDA_DESDE = 0.35
# Una cara mide al menos esto de la raíz del área de su figura. WHY: en furina_burbujas (banco,
# 23-09) un remolino de 20 px sobre un objeto salió como cara con 0.30, más puntuación que la de
# Navia (0.295), y al objeto le creció pelo. Las 5 caras reales del banco miden 0.15-0.29; la
# falsa, 0.028. Es relativo a la figura, no en px: una figura diminuta tiene la cara diminuta.
CARA_MIN = 0.06
# WHY (21-12-2026): la maga está de espaldas y Mirada le vio una cara en la nuca (0,068): giraba y miraba. De las 24 caras de las
# 21 láminas del examen es la única sin un solo píxel de ojo ni de pestaña. Solo se aplica a las chicas: una cara grande con
# gafas, venda o flequillo tampoco enseña los ojos.
CARA_SIN_OJOS = 0.09


def es_nuca(caja, area_figura, ojos, pestanas):
    """¿Esta «cara» (xyxy) es chica para su figura y no tiene ojos ni pestañas?"""
    lado = np.sqrt((caja[2] - caja[0]) * (caja[3] - caja[1]))
    return not ojos.any() and not pestanas.any() and lado < CARA_SIN_OJOS * np.sqrt(area_figura)


UNE = 0.03        # un mechón delante parte la cara: se unen los trozos separados menos que esto de esa raíz

# Mirada no cuenta el flequillo y Grounding DINO sí; mirada, torso y flequillo se calibraron con las cajas de DINO.
# Medianas de los 20 proyectos (comparar.py): cuánto crecer por izquierda, arriba, derecha y abajo, en fracción de la caja.
MARGEN = (0.07, 0.17, 0.07, 0.0)   # izquierda y derecha iguales: una lámina en espejo tiene que dar lo mismo


def cajas_de_cara(cara, propio, pelo=None):
    """[caja xyxy] de las caras dentro de `propio` (bool las dos, mismo tamaño), la mejor primero: con `pelo`, la que más pelo
    tiene alrededor (en furina-burbujas la cara más grande es la del peluche); sin él, la mayor."""
    m = (cara & propio).astype(np.uint8); lado = np.sqrt(max(1, propio.sum())); k = max(3, int(UNE * lado)) | 1
    n, et = cv2.connectedComponents(cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8)))
    r = []
    for i in range(1, n):
        ys, xs = np.nonzero((et == i) & (m > 0))
        if len(xs) < 20: continue
        # percentiles y no mínimos: un hilo de píxeles sueltos no debe agrandar la caja, y de ella cuelgan mirada y torso
        x0, x1 = np.percentile(xs, (1, 99)); y0, y1 = np.percentile(ys, (1, 99)); c = [float(x0), float(y0), float(x1 + 1), float(y1 + 1)]
        if np.sqrt((c[2] - c[0]) * (c[3] - c[1])) >= CARA_MIN * lado:
            w, h = c[2] - c[0], c[3] - c[1]; c = [c[0] - MARGEN[0] * w, c[1] - MARGEN[1] * h, c[2] + MARGEN[2] * w, c[3] + MARGEN[3] * h]
            c = [max(0.0, c[0]), max(0.0, c[1]), min(float(m.shape[1]), c[2]), min(float(m.shape[0]), c[3])]
            a, b, d, e = int(max(0, c[0] - .4 * w)), int(max(0, c[1] - .4 * h)), int(c[2] + .4 * w), int(c[3] + .2 * h)
            r.append((float(pelo[b:e, a:d].mean()) if pelo is not None else len(xs), c))
    return [c for _, c in sorted(r, reverse=True)]


_modelos = {}


def _recordar_backbone(det):
    """El backbone de imagen de DINO no mira el texto, y aquí se pregunta etiqueta por etiqueta sobre
    la misma imagen: se guarda la última salida. Sin CUDA era ~1/3 del tiempo de DINO, el paso que
    más tarda de «Crear»."""
    import torch
    original = det.model.backbone.forward
    ultimo = []

    def forward(pixeles, mascara):
        if not (ultimo and ultimo[0].shape == pixeles.shape and torch.equal(ultimo[0], pixeles)
                and torch.equal(ultimo[1], mascara)):
            ultimo.clear()   # que no convivan la salida vieja y la nueva
            ultimo[:] = [pixeles, mascara, *original(pixeles, mascara)]
        # WHY copias: el modelo añade niveles a la lista de posiciones; sin copiar crecería en cada llamada.
        return list(ultimo[2]), list(ultimo[3])

    det.model.backbone.forward = forward
    return det


def _cargar(models_dir):
    if 'dino' not in _modelos:
        os.environ.setdefault('HF_HUB_DISABLE_SYMLINKS_WARNING', '1')
        import torch
        from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor
        from segment_anything import sam_model_registry
        from studio.download_models import MODELS_DIR
        from studio.turnos import predictor
        dev = 'cuda' if torch.cuda.is_available() else 'cpu'
        base = Path(models_dir) if models_dir else MODELS_DIR
        local = base / DINO_CARPETA
        origen = str(local) if (local / 'model.safetensors').exists() else DINO
        try:   # WHY: sin red, from_pretrained se queda reintentando antes de caer a la caché
            proc = AutoProcessor.from_pretrained(origen, local_files_only=True)
            det = AutoModelForZeroShotObjectDetection.from_pretrained(origen, local_files_only=True)
        except OSError:
            proc = AutoProcessor.from_pretrained(DINO)
            det = AutoModelForZeroShotObjectDetection.from_pretrained(DINO)
        sam = base / SAM_NOMBRE
        _modelos.update(dev=dev, proc=proc, dino=_recordar_backbone(det.to(dev).eval()),
                        sam=predictor(sam_model_registry['vit_b'](checkpoint=str(sam)).to(dev)))
    return _modelos


def _soltar():
    """El documento pide descargar los modelos al acabar; aquí son ~1.3 GB de VRAM."""
    if 'dino' in _modelos:
        # WHY: el atajo de _recordar_backbone se apunta a sí mismo; sin quitarlo, ~400 MB seguían ocupados.
        _modelos['dino'].model.backbone.__dict__.pop('forward', None)
    _modelos.clear()
    gc.collect()
    try:
        import torch
        torch.cuda.empty_cache()
    except Exception:
        pass


def _elegir_cara(dets, area_figura):
    """La cara de la figura: la más chica de las que tienen tamaño de cara, o None.

    WHY la más chica y no la de más puntuación: la mejor en Navia era cara+melena (861x916 px) y la
    mirada y el torso, que se escalan con la cara, salían al 22% y al 19% de la lámina. La ajustada
    (588x519) cae en los ojos. El piso (CARA_MIN) evita que la más chica sea un adorno o un dibujo.
    """
    lado = lambda b: np.sqrt((b[2] - b[0]) * (b[3] - b[1]))
    return min((d for d in dets if d[1] == 'face' and lado(d[2]) >= CARA_MIN * np.sqrt(area_figura)),
               default=None, key=lambda d: lado(d[2]))


def _iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def _filtrar(dets, area_recorte):
    """dets = [(score, etiqueta, caja xyxy)]. Quita cajas-comodín, flojas y duplicadas."""
    dets = sorted(d for d in dets if d[0] >= UMBRAL
                  and (d[2][2] - d[2][0]) * (d[2][3] - d[2][1]) <= CAJA_MAX * area_recorte)
    dets.reverse()
    mejor = {}
    for s, e, _ in dets:
        mejor.setdefault(e, s)
    quedan = []
    for s, e, b in dets:
        if s < RELATIVO * mejor[e]:
            continue
        # misma etiqueta y casi la misma caja = la misma cosa; distinta etiqueta y la MISMA caja
        # = el detector nombrando lo mismo dos veces (joyas en las gafas, sombrilla en el sombrero)
        if any(_iou(b, b2) > (0.5 if e == e2 else 0.6) for _, e2, b2 in quedan):
            continue
        quedan.append((s, e, b))
    return quedan


def _consulta(m, img, etiqueta, umbral=UMBRAL):
    """[(score, caja xyxy)] de UNA etiqueta en `img`, de mayor a menor."""
    import torch
    from PIL import Image
    im = Image.fromarray(img)
    entrada = m['proc'](images=im, text=etiqueta + '.', return_tensors='pt').to(m['dev'])
    with torch.no_grad():
        salida = m['dino'](**entrada)
    r = m['proc'].post_process_grounded_object_detection(
        salida, entrada.input_ids, threshold=umbral, text_threshold=0.2,
        target_sizes=[im.size[::-1]])[0]
    return sorted(zip(r['scores'].tolist(), r['boxes'].tolist()), reverse=True)


def _detectar(m, img, cara=True):
    return [(s, e, b) for e in ACCESORIOS + (('face',) if cara else ()) for s, b in _consulta(m, img, e)]


def _ambiente(models_dir, fondo):
    """{escena: probabilidad} de ESCENAS para el fondo sin la figura, o {} si no hay CLIP.

    WHY: todos los fondos llevaban burbujas y destellos fuera la lámina que fuera (2026-09-23, el
    usuario: "una gama de animaciones más y brillos distintos"). Se mira el fondo y no la lámina
    entera: importa el ambiente, no las flores del vestido. En CPU: es una sola imagen (~2 s) y así
    no compite por la VRAM con DINO y SAM.
    """
    try:
        import torch
        from PIL import Image
        from transformers import CLIPModel, CLIPProcessor
        from studio.download_models import MODELS_DIR
        local = (Path(models_dir) if models_dir else MODELS_DIR) / CLIP_CARPETA
        origen = str(local) if (local / 'config.json').exists() else CLIP
        modelo = CLIPModel.from_pretrained(origen, local_files_only=True).eval()
        proc = CLIPProcessor.from_pretrained(origen, local_files_only=True)
        with torch.no_grad():
            e = proc(text=list(ESCENAS.values()), images=Image.fromarray(fondo), return_tensors='pt', padding=True)
            prob = modelo(**e).logits_per_image.softmax(-1)[0].tolist()
    except Exception as e:   # los efectos de ambiente son un extra: sin CLIP, los de siempre
        print(f"   Sin ambiente ({type(e).__name__}: {e})")
        return {}
    return {k: round(p, 3) for k, p in zip(ESCENAS, prob)}


def _alas_de_cabeza(m, img, fig, cara):
    """Plumas junto a la cara: en la figura entera DINO las mete en una caja de media lámina (Columbina con pétalos, 23-12-2026).
    (recortes sobre la figura, que deciden si hay alas; máscaras sobre el dibujo entero, que dan su forma), o None."""
    x, y, bw, bh = cara[:4]
    lado, cx, cy = max(bw, bh), x + bw / 2, y + bh / 2

    def mira(fuente, lejos, abajo, nota, minimo, talla):
        x0, y0 = int(max(0, cx - lejos * lado)), int(max(0, cy - 3 * lado))
        q = fuente[y0:int(cy + abajo * lado), x0:int(cx + lejos * lado)]
        e = talla / max(q.shape[:2]) if talla else 1
        q = cv2.resize(q, None, fx=e, fy=e, interpolation=cv2.INTER_CUBIC if e > 1 else cv2.INTER_AREA) if talla else q
        m['sam'].set_image(q)
        vistas = []
        for t in ('wings', 'feather'):
            for _, b in _consulta(m, q, t, 0.2)[:8]:
                for k, s in zip(*m['sam'].predict(box=np.array(b), multimask_output=True)[:2]):
                    if s >= nota and minimo(k, x0, y0, e) and not any((k & v).sum() > 0.85 * (k | v).sum() for v in vistas):
                        vistas.append(k > 0)
        return [(q, k, x0, y0, e) for k in vistas]

    recorte = lambda k, x0, y0: k & fig[y0:y0 + k.shape[0], x0:x0 + k.shape[1]]
    en_figura = mira(np.where(fig[..., None], img, 128).astype(np.uint8), 3, 2, 0.8,
                     lambda k, x0, y0, e: 0.003 * fig.sum() < recorte(k, x0, y0).sum() < 0.08 * fig.sum(), None)
    if not en_figura:
        return None
    en_figura = [(q, recorte(k, x0, y0)) for q, k, x0, y0, _ in en_figura]
    formas = mira(img, 4, 1.6, 0.6, lambda k, x0, y0, e: 0.03 * (lado * e) ** 2 < k.sum() < 0.3 * k.size, 1024)
    return (en_figura, formas, (cx, cy, lado)) if formas else None


def _plumas(q, mk, cx, cy, lado):
    """[(máscara, raíz)] de las plumas de `mk`: su color dominante (fuera flores y pelo), en trozos que nacen en la cabeza."""
    lab = cv2.cvtColor(q, cv2.COLOR_RGB2LAB).astype(np.float32)
    suyo = mk & (np.sqrt((((lab - np.median(lab[mk], 0)) * (0.5, 1.3, 1.3)) ** 2).sum(2)) < 30)
    n, etq, est, _ = cv2.connectedComponentsWithStats(suyo.astype(np.uint8), connectivity=4)
    yy, xx = np.mgrid[:mk.shape[0], :mk.shape[1]]
    lejos = np.hypot(xx - cx, yy - cy) / lado
    salida, filo = [], np.ones((2 * max(1, round(0.02 * lado)) + 1,) * 2, np.uint8)
    for i in range(1, n):
        t = etq == i
        if (est[i, 4] < 0.03 * lado ** 2 or lejos[t].min() > 1.5
                or cv2.distanceTransform(t.astype(np.uint8), cv2.DIST_L2, 3).max() < 0.03 * lado):
            continue
        base = t & (lejos <= np.quantile(lejos[t], 0.05))
        filo_suyo = (cv2.dilate(t.astype(np.uint8), filo) > 0) & mk & ((etq == 0) | t)   # con su línea de contorno
        salida.append((filo_suyo, (float(np.median(xx[base])), float(np.median(yy[base])))))
    return salida


def _clip(models_dir, recortes, textos, gpu=False):
    """[[probabilidad de cada texto]] de cada recorte RGB, según CLIP (en CPU, como _ambiente); ceros si no hay CLIP.
    `gpu`: en la tarjeta si la hay; con las 22 gemas de la maga, en CPU eran 16 s más."""
    try:
        import torch
        from PIL import Image
        from transformers import CLIPModel, CLIPProcessor
        from studio.download_models import MODELS_DIR
        local = (Path(models_dir) if models_dir else MODELS_DIR) / CLIP_CARPETA
        origen = str(local) if (local / 'config.json').exists() else CLIP
        donde = 'cuda' if gpu and torch.cuda.is_available() else 'cpu'
        modelo = CLIPModel.from_pretrained(origen, local_files_only=True).eval().to(donde)
        proc = CLIPProcessor.from_pretrained(origen, local_files_only=True)
        salen = []
        with torch.no_grad():
            for i in range(0, len(recortes), 16):      # de 16 en 16: con 60 zonas de golpe se llenaba la tarjeta
                e = proc(text=['an anime illustration of ' + t for t in textos], images=[Image.fromarray(r) for r in recortes[i:i + 16]],
                         return_tensors='pt', padding=True).to(donde)
                salen += modelo(**e).logits_per_image.softmax(-1).tolist()
        if donde == 'cuda':   # PyTorch guarda lo soltado, y Windows lo cuenta como memoria del equipo
            modelo = e = None
            gc.collect()
            torch.cuda.empty_cache()
        return salen
    except Exception as e:   # sin CLIP, las alas grandes se quedan fuera, como antes
        print(f"   Sin CLIP para alas, gemas y fondo ({type(e).__name__}: {e})")
        return [[0.0] * len(textos)] * len(recortes)


def _son_alas(models_dir, recortes, textos=None, gpu=False):
    """[probabilidad de ser lo primero de `textos` (unas alas)] de cada recorte RGB."""
    return [p[0] for p in _clip(models_dir, recortes, textos or ALA_TEXTOS, gpu)]


def _con_entorno(img_rgb, mk, veces, lado=336):
    """Recorte cuadrado de `veces` el tamaño de la máscara, con lo que la rodea; en gris lo que cae fuera de la lámina."""
    h, w = mk.shape
    x, y, bw, bh = cv2.boundingRect(mk.astype(np.uint8))
    l = int(veces * max(bw, bh)) + 2
    x0, y0 = x + bw // 2 - l // 2, y + bh // 2 - l // 2
    r = np.full((l, l, 3), 128, np.uint8)
    xa, ya, xb, yb = max(0, x0), max(0, y0), min(w, x0 + l), min(h, y0 + l)
    r[ya - y0:yb - y0, xa - x0:xb - x0] = img_rgb[ya:yb, xa:xb]
    return cv2.resize(r, (lado, lado), interpolation=cv2.INTER_AREA)


def _alas_falsas(img_rgb, movibles, raices, models_dir):
    """{id(máscara)} de las 'wings' de DINO que no son alas. WHY 24-12-2026: una serpiente al cuello aleteaba y se rasgaba; con su entorno,
    las falsas sacan hasta 0,26 y las de verdad desde 0,78. Las de `raices` ya las juzgó CLIP al buscarlas en la cabeza."""
    alas = [mk for e, mk in movibles if e == 'wings' and id(mk) not in raices]
    if not alas:
        return set()
    notas = _clip(models_dir, [_con_entorno(img_rgb, mk, 1.3) for mk in alas], ALA_TEXTOS)
    falsas = {id(mk) for mk, p in zip(alas, notas) if sum(p) > 0 and p[0] < 0.5}      # todo ceros: no hay CLIP, como antes
    print(f"   Alas de los adornos: {', '.join(f'{p[0]:.2f}' for p in notas)} ({len(falsas)} no lo son)")
    return falsas


def _candidatas_fondo(m, img_rgb, personas):
    """[(tipos que la propusieron, cuánto llena su caja, máscara)] de lo que hay fuera de `personas` (bool, los personajes).
    WHY en la lámina y no en fondo_sin: las peonías del primer plano de jardin-palacio van en el recorte, y LaMa las borra del fondo."""
    fuera = cv2.dilate(personas.astype(np.uint8), np.ones((15, 15), np.uint8)) == 0
    m['sam'].set_image(img_rgb)
    salen = []
    for tipo, etiquetas in FONDO_VIVO.items():
        for e in etiquetas:
            for _, caja in _consulta(m, img_rgb, e, FONDO_UMBRAL)[:8]:
                ms, sc, _ = m['sam'].predict(box=np.array(caja), multimask_output=True)   # las tres: la grande suele ser «todo»
                x0, y0, x1, y1 = (max(0, int(v)) for v in caja)
                for mk, nota in zip(ms.astype(bool) & fuera, sc):
                    if nota < 0.6 or not FONDO_MIN[tipo] <= mk.mean() <= FONDO_MAX:
                        continue
                    llena, chica = float(mk[y0:max(y1, y0 + 1), x0:max(x1, x0 + 1)].mean()), mk[::4, ::4]
                    igual = next((c for c in salen if (c[2][::4, ::4] & chica).sum() > 0.92 * (c[2][::4, ::4] | chica).sum()), None)
                    if igual:
                        igual[0].add(tipo)
                        igual[1] = max(igual[1], llena)
                    else:
                        salen.append([{tipo}, llena, mk.copy()])   # copia: la vista retenía las tres de SAM
    return salen


def _elegir_fondo(candidatas, notas, entorno):
    """{'agua', 'mecer'} -> [máscaras] que CLIP confirma. `notas`: por candidata, las probabilidades de FONDO_TEXTOS en orden;
    `entorno`: lo mismo con lo de alrededor a la vista. WHY solo para el agua: la calle mojada suelta es una mancha (0.41) y en su
    calle es 0.80; en las plantas el entorno engaña (la sombrilla de `lluvia` también sale «calle mojada»)."""
    na, nm = len(FONDO_TEXTOS['agua']), len(FONDO_TEXTOS['mecer'])
    quedan = {'agua': [], 'mecer': []}
    for (tipos, llena, mk), p, pe in zip(candidatas, notas, entorno):
        baja = np.nonzero(mk)[0].mean() > 0.5 * mk.shape[0]      # el agua está abajo; arriba es cielo o una luna
        if 'agua' in tipos and mk.mean() >= FONDO_MIN['agua'] and baja and any(sum(q[:na]) >= FONDO_CLIP['agua'] and int(np.argmax(q)) < na for q in (p, pe)):
            quedan['agua'].append(mk)
        elif 'mecer' in tipos and llena >= 0.2 and sum(p[na:na + nm]) >= FONDO_CLIP['mecer']:   # poco llena: motas sueltas y la luna
            quedan['mecer'].append(mk)
    return quedan


def fondo_vivo(img_rgb, candidatas, salida_dir, models_dir=None):
    """Escribe mecer_mascara.png y agua_mascara.png (negras si no hay) con las `candidatas` que confirma CLIP. Va con DINO y SAM ya soltados."""
    def cuadro(img, mk):      # WHY cuadrado: CLIP recorta el centro, y en una franja ancha el centro es el personaje tapado
        x, y, w, h = cv2.boundingRect(mk.astype(np.uint8))
        lado = max(w, h)
        r, dy, dx = np.full((lado, lado, 3), 128, np.uint8), (lado - h) // 2, (lado - w) // 2
        r[dy:dy + h, dx:dx + w] = img[y:y + h, x:x + w]
        return cv2.resize(r, (448, 448), interpolation=cv2.INTER_AREA)
    recortes = [cuadro(np.where(mk[..., None], img_rgb, 128), mk) for _, _, mk in candidatas] + [cuadro(img_rgb, mk) for _, _, mk in candidatas]
    textos, n = [t for g in FONDO_TEXTOS.values() for t in g], len(candidatas)
    notas = _clip(models_dir, recortes, textos, True) if recortes else []
    quedan = _elegir_fondo(candidatas, notas[:n], notas[n:])
    unir = lambda ms: np.logical_or.reduce(ms) if ms else np.zeros(img_rgb.shape[:2], bool)
    agua = unir(quedan['agua'])
    for tipo, mk in (('agua', agua), ('mecer', unir(quedan['mecer']) & ~agua)):   # nada se mueve por dos sitios
        print(f"   Fondo vivo, {tipo}: {100 * mk.mean():.1f} % de la lámina, {len(quedan[tipo])} de {len(candidatas)} zonas")
        cv2.imwrite(str(Path(salida_dir) / f'{tipo}_mascara.png'), mk.astype(np.uint8) * 255)


# Luces y colgantes (24-12, biblioteca): DINO propone, CLIP decide. Solo se buscan en 6 trozos (los pequeños) si la lámina entera ya da alguno.
LUZ_CONSULTAS = ('lantern', 'flame', 'hanging ball')
LUZ_TEXTOS = {'luz': ('a glowing lantern', 'a flame or fire', 'a lit candle', 'a lamp that is turned on'),
              'cuelga': ('a dark glass ball hanging from a string', 'a hanging ornament', 'a dark lantern that is off'),
              'otro': ('a soap bubble', 'the moon', 'an eye', 'a flower', 'a jewel', 'a neon sign', 'a window', 'fireworks', 'a book', 'a person', 'a hat', 'a cat',
                       'hair', 'clothes or fabric', 'an abstract background', 'a building', 'a planet or a moon phase', 'feathers or wings',
                       'a metal gear', 'leaves')}
PUNTA_APOYADA = 0.25
LUZ_VIVA = (1, 2)      # llama o vela a la vista: se deforma. Un farolillo de papel solo cambia de luz, o se le arruga el borde
# ¿Cuelga o está apoyado? Con más entorno que LUZ_TEXTOS; cuentan los dos primeros. WHY 24-12-2026: `_al_aire` solo acierta sobre fondo liso.
# Medido en 6 láminas: en estantes hasta 0,50, sobre el agua 0,10; los que cuelgan entre vigas y cortinas, 0,59-0,96.
CUELGA_TEXTOS = ('a paper lantern hanging from a string', 'lanterns hanging from the ceiling or the eaves', 'a sky lantern floating in the air',
                 'a lantern standing on a shelf or a table', 'a lantern standing on the ground', 'a lantern floating on the water',
                 'a lantern held in a hand', 'a lamp fixed to a wall or a pillar', 'a building or a roof')
CUELGA_CLIP = 0.6
LUZ_CLIP = 0.8         # faroles 0.8-1.0; el abanico rojo y los fuegos artificiales de festival, 0.7


def _candidatas_luces(m, img_rgb, personas):
    """[(caja, máscara)] de faroles, llamas y bolas que cuelgan fuera de `personas`. Va después de _candidatas_fondo: SAM ya tiene la lámina."""
    h, w = personas.shape
    def busca(x0, y0, x1, y1, umbral):
        for e in LUZ_CONSULTAS:
            for s, b in _consulta(m, img_rgb[y0:y1, x0:x1], e, umbral)[:20]:
                b = [b[0] + x0, b[1] + y0, b[2] + x0, b[3] + y0]
                # cortado por el borde del trozo (no por el de la lámina): lo ve entero el trozo de al lado. Con 4 px se coló medio farolillo en festival
                corta = any(abs(b[k] - v) < 0.012 * w and v not in (0, h if k in (1, 3) else w) for k, v in enumerate((x0, y0, x1, y1)))
                if not corta and 0.0002 < (b[2] - b[0]) * (b[3] - b[1]) / (w * h) < 0.08:
                    yield s, b
    cajas = list(busca(0, 0, w, h, 0.25))
    if not cajas:
        return []
    for y in (0, 0.45):
        for x in (0, 0.3, 0.6):
            cajas += busca(int(x * w), int(y * h), int((x + 0.4) * w), int((y + 0.55) * h), 0.3)
    distintas = []
    for _, b in sorted(cajas, key=lambda c: -c[0]):
        if all(_iou(b, r) < 0.5 for r in distintas):
            distintas.append(b)
    salen = []
    for b in distintas[:70]:
        mk = _mascara_sam(m['sam'], b, ~personas)
        if mk is not None and 0.00015 < mk.mean() < 0.08:
            salen.append((b, mk))
    return salen


def _al_aire(bordes, mk):
    """¿Tiene aire liso alrededor (y encima, salvo el hilo)? Separa lo que cuelga de lo apoyado, y si es liso, moverlo no arrastra nada."""
    x, y, bw, bh = cv2.boundingRect(mk.astype(np.uint8))
    r = max(6, int(0.35 * bh))
    x0, y0, x1, y1 = max(0, x - r), max(0, y - bh), min(mk.shape[1], x + bw + r), min(mk.shape[0], y + bh + r)
    if y < 4 or y + bh + r > mk.shape[0]:
        return False       # cortado por el marco: no se ve de qué cuelga
    trozo = mk[y0:y1, x0:x1].astype(np.uint8)
    lejos = cv2.dilate(trozo, np.ones((9, 9), np.uint8)) == 0
    lejos[:y - y0, int(x + 0.4 * bw) - x0:int(x + 0.6 * bw) - x0 + 1] = False      # el hilo
    return bool(lejos.any()) and float(bordes[y0:y1, x0:x1][lejos].mean()) < 0.02      # biblioteca: colgadas hasta 0.015, en estantes desde 0.028


def _farolillo(mk):
    """(máscara, enganche [x, y] en 0..1) para que piezas.py lo recorte: sin agujeros y con 2 px de aire, para que el filo no salga mordido."""
    h, w = mk.shape
    lleno = np.zeros((h, w), np.uint8)
    cv2.drawContours(lleno, cv2.findContours(mk.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], -1, 1, cv2.FILLED)
    lleno = cv2.dilate(lleno, np.ones((5, 5), np.uint8)) > 0
    ys, xs = np.nonzero(mk)
    arriba = ys <= ys.min() + 0.05 * (ys.max() - ys.min())
    return lleno, [float(xs[arriba].mean() / w), float(ys.min() / h)]


def _punta_sombrero(img_rgb, sombrero, figura):
    """0..1 a lo largo de la punta fina de un sombrero (0 donde nace), o None. La punta es lo estrecho que nace arriba; el ala, lo estrecho de abajo."""
    if not sombrero.any():
        return None
    x, y, bw, bh = cv2.boundingRect(sombrero.astype(np.uint8))
    lado = max(3, int(0.17 * bw)) | 1
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (lado, lado))
    gordo = cv2.morphologyEx(np.pad(sombrero.astype(np.uint8), lado, mode='edge'), cv2.MORPH_OPEN, k)[lado:-lado, lado:-lado]
    if not gordo.any():
        return None
    n, etq, est, _ = cv2.connectedComponentsWithStats((sombrero & (gordo == 0)).astype(np.uint8), connectivity=8)
    for i in sorted(range(1, n), key=lambda i: -est[i][4]):
        if est[i][1] > y + 0.15 * bh or max(est[i][2], est[i][3]) < 0.2 * bw:
            continue
        s = etq == i
        lab = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
        if np.linalg.norm(np.median(lab[s], 0) - np.median(lab[sombrero & ~s], 0)) > 45:
            continue       # en furina-burbujas era un rizo blanco pegado al sombrero azul
        borde = (cv2.dilate(s.astype(np.uint8), np.ones((lado // 4 * 2 + 1,) * 2, np.uint8)) > 0) & ~sombrero
        if not borde.any() or figura[borde].mean() > PUNTA_APOYADA:
            continue       # descansa en el pelo (el lazo de dos-caballeras): al mecerla lo arrastraría
        nace = s & (cv2.dilate(gordo, np.ones((5, 5), np.uint8)) > 0)
        if not nace.any():
            continue
        yy, xx = np.nonzero(nace)
        ys, xs = np.nonzero(s)
        d = np.hypot(xs - xx.mean(), ys - yy.mean())
        g = np.zeros(sombrero.shape, np.float32)
        g[ys, xs] = np.clip(d / max(1.0, d.max()), 0, 1)
        r = max(3, int(0.03 * bw))
        ancha = cv2.dilate(g, np.ones((2 * r + 1, 2 * r + 1), np.uint8))
        ancha[sombrero & ~s] = 0         # la copa y el ala no se mueven con ella
        return cv2.GaussianBlur(ancha, (0, 0), r / 2)
    return None


def luces_y_colgantes(img_rgb, candidatas, personas, figura, sombrero, salida_dir, models_dir=None):
    """Escribe fuego_mascara.png (llama viva y el resplandor que da), colgar_mascara.png (la punta del sombrero) y farolillos.json con su índice
    (lo que cuelga, para piezas.py). Sin DINO ni SAM."""
    h, w = img_rgb.shape[:2]
    recortes = []
    for _, mk in candidatas:         # con su entorno: un farol suelto en gris parece un frasco
        recortes.append(_con_entorno(img_rgb, mk, 1.5))
    notas = _clip(models_dir, recortes, [t for g in LUZ_TEXTOS.values() for t in g], True) if recortes else []
    nl, nc = len(LUZ_TEXTOS['luz']), len(LUZ_TEXTOS['cuelga'])
    gris = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2GRAY)
    bordes = (cv2.Canny(gris, 60, 160) > 0) & ~personas      # el pelo que pasa por delante no es un estante
    libre = 1 - cv2.GaussianBlur(personas.astype(np.float32), (0, 0), 0.003 * w)
    brillo = np.clip((img_rgb.max(2).astype(np.float32) - 165) / 75, 0, 1) * np.clip((gris.astype(np.float32) - 95) / 90, 0, 1)
    contexto = _clip(models_dir, [_con_entorno(img_rgb, mk, 2.6) for _, mk in candidatas], CUELGA_TEXTOS, True) if recortes else []
    farolillos, mapa = [], np.zeros((h, w), np.uint8)
    fuego, colgar, cuantos = np.zeros((h, w), np.float32), np.zeros((h, w), np.float32), [0, 0]
    for (_, mk), p, c in zip(candidatas, notas, contexto):
        luz, cuelga = sum(p[:nl]), sum(p[nl:nl + nc])
        if luz >= LUZ_CLIP and (vivo := np.where(mk, brillo, 0)).max() > 0.5 and (vivo > 0.5).sum() > 0.02 * mk.sum():   # un farol apagado no arde
            lado = np.sqrt(mk.sum())
            halo = np.clip(cv2.GaussianBlur(vivo, (0, 0), 0.45 * lado) * 1.2, 0, 1) * 0.4
            if int(np.argmax(p)) not in LUZ_VIVA:
                vivo = vivo * 0.5
            fuego = np.maximum(fuego, np.maximum(cv2.GaussianBlur(vivo, (0, 0), max(1.0, 0.02 * lado)), halo))
            cuantos[0] += 1
        # lo que va en el recorte de la figura lo lleva ella (el abanico de festival): no cuelga del techo
        if luz + cuelga >= 0.85 and (mk & figura).sum() < 0.5 * mk.sum() and cv2.boundingRect(mk.astype(np.uint8))[1] >= 4 \
                and (_al_aire(bordes, mk) or sum(c[:2]) >= CUELGA_CLIP):
            farolillos.append(_farolillo(mk))
            cuantos[1] += 1
    fuego = fuego * libre
    farolillos.sort(key=lambda f: -f[0].sum())
    for i, (mk, _) in enumerate(farolillos):
        mapa[mk & (mapa == 0)] = i + 1
    cv2.imwrite(str(Path(salida_dir) / 'farolillos_indice.png'), mapa)
    (Path(salida_dir) / 'farolillos.json').write_text(json.dumps([{'indice': i + 1, 'raiz': z} for i, (_, z) in enumerate(farolillos)]), encoding='utf-8')
    punta = _punta_sombrero(img_rgb, sombrero, figura)
    if punta is not None:
        colgar = np.maximum(colgar, punta)
    print(f"   Luces: {cuantos[0]} faroles o llamas, {cuantos[1]} colgantes de {len(candidatas)}; punta de sombrero: {'sí' if punta is not None else 'no'}")
    for nombre, z in (('fuego', fuego), ('colgar', colgar)):
        cv2.imwrite(str(Path(salida_dir) / f'{nombre}_mascara.png'), (np.clip(z, 0, 1) * 255).astype(np.uint8))


def _caja(mk, margen=0):
    """El rectángulo de lo marcado en `mk` (que no esté vacía), con margen y sin salirse."""
    x, y, a, b = cv2.boundingRect(mk.astype(np.uint8))
    return slice(max(0, y - margen), min(mk.shape[0], y + b + margen)), slice(max(0, x - margen), min(mk.shape[1], x + a + margen))


def _mahalanobis_ab(lab, muestra):
    """Distancia de cada píxel (canales a y b de Lab) al color de `muestra` (N x 2)."""
    inv = np.linalg.inv(np.cov(muestra.T) + np.eye(2) * 4)
    d = lab[..., 1:] - muestra.mean(0)
    return np.sqrt(np.einsum('...i,ij,...j->...', d, inv, d))


def _borde_por_trazo(semilla_pelo, semilla_piel, dudosa, trazo):
    """Reparte `dudosa` entre pelo y piel inundando desde las dos semillas (watershed); las líneas
    del dibujo hacen de dique, así que el borde cae donde el artista dibujó la punta del mechón.
    Devuelve la parte de `dudosa` que queda como pelo. Trabaja solo en la caja de lo que decide."""
    zona = dudosa | semilla_pelo | semilla_piel
    if not dudosa.any() or not semilla_pelo.any() or not semilla_piel.any():
        return np.zeros_like(dudosa)
    from skimage.segmentation import watershed
    ys, xs = np.nonzero(zona)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    elev = cv2.GaussianBlur(trazo[y0:y1, x0:x1].astype(np.float32), (0, 0), 1.0)
    marcas = np.zeros(elev.shape, np.int32)
    marcas[semilla_piel[y0:y1, x0:x1]] = 1
    marcas[semilla_pelo[y0:y1, x0:x1]] = 2
    etq = watershed(elev, marcas, mask=zona[y0:y1, x0:x1])
    pelo = np.zeros_like(dudosa)
    pelo[y0:y1, x0:x1] = etq == 2
    return pelo & dudosa


def _elegir_ojos(dets, a0, b0, fw, fh):
    """Hasta dos cajas de ojo de `dets` [(score, caja xyxy)], de mayor a menor, para la cara en (a0, b0) de fw x fh."""
    en_su_sitio = lambda b: b0 + OJO_ALTO * fh <= (b[1] + b[3]) / 2 <= b0 + OJO_BAJO * fh   # si no, es la boca, o pelo
    sueltas = []
    for s, b in dets:
        if (b[2] - b[0]) * (b[3] - b[1]) <= OJO_MAX * fw * fh and not any(_iou(b, o) > 0.3 for _, o in sueltas):
            sueltas.append((s, b))
    seguras = [b for s, b in sueltas if s >= OJO_SEGURO]
    if len(seguras) == 2 and any(map(en_su_sitio, seguras)):
        (p, q) = seguras
        if abs(p[1] + p[3] - q[1] - q[3]) <= abs(p[0] + p[2] - q[0] - q[2]):
            return seguras
    cajas = []
    for _, b in dets:
        if (b[2] - b[0]) * (b[3] - b[1]) > OJO_MAX * fw * fh or any(_iou(b, o) > 0.3 for o in cajas):
            continue
        if not en_su_sitio(b):
            continue
        if cajas and abs((b[1] + b[3]) - (cajas[0][1] + cajas[0][3])) / 2 > OJO_ALTURA * fh:
            continue
        cajas.append(b)
        if len(cajas) == 2:
            break
    if len(cajas) == 1:   # cabeza inclinada con notas flojas (23-12, Columbina con pétalos: el otro ojo, a 0,63 del alto, se perdía y guiñaba)
        o = cajas[0]
        cx, cy, area = (o[0] + o[2]) / 2, (o[1] + o[3]) / 2, (o[2] - o[0]) * (o[3] - o[1])
        for s, b in dets:
            dx, dy, a = (b[0] + b[2]) / 2 - cx, (b[1] + b[3]) / 2 - cy, (b[2] - b[0]) * (b[3] - b[1])
            if (s >= OJO_PAREJA and abs(dy) <= abs(dx) and 0.3 * fw <= abs(dx) <= 0.8 * fw and area / 3 <= a <= 3 * area
                    and a <= OJO_MAX * fw * fh and b0 + OJO_ALTO * fh <= cy + dy <= b0 + 0.66 * fh
                    and (cx - a0 - fw / 2) * (cx + dx - a0 - fw / 2) < 0):   # uno a cada lado de la cara
                return [o, b]
    return cajas


def _cara_tumbada(dets, cajas, a0, b0, fw, fh, notas_cara):
    """¿Está la cara de lado (más de 45°)? `dets` y `cajas` son la entrada y la salida de _elegir_ojos; `notas_cara()` da la nota de
    cara tal cual y la mejor de las dos giradas 90°. WHY (26-12-2026): en «images-1» el párpado bajaba en vertical sobre un ojo tumbado."""
    centro = lambda b: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
    area = lambda b: (b[2] - b[0]) * (b[3] - b[1])
    empinada = lambda p, q: abs(centro(p)[1] - centro(q)[1]) > abs(centro(p)[0] - centro(q)[0])
    derecha = 0.0   # nota de la pareja de ojos que ya salió a lo ancho; solo la contradice otra con más nota, y con la cara de acuerdo
    if len(cajas) == 2 and _iou(*cajas) <= 0.3 and not empinada(*cajas):
        derecha = min(s for s, b in dets if b in cajas)
    dudosa = False
    dentro = [(s, b) for s, b in dets if s >= OJO_PAREJA and area(b) <= OJO_MAX * fw * fh
              and a0 <= centro(b)[0] <= a0 + fw and b0 <= centro(b)[1] <= b0 + fh]
    for i, (segura, p) in enumerate(dentro):
        for s, q in dentro[i + 1:]:   # vienen de mayor a menor nota: `s` es la menor de las dos
            talla = min(area(p), area(q)) / max(area(p), area(q))
            lejos = np.hypot(centro(p)[0] - centro(q)[0], centro(p)[1] - centro(q)[1]) >= 0.3 * min(fw, fh)
            if segura < 0.35 or s <= derecha or talla < 0.2 or not lejos or not empinada(p, q):
                continue
            if not derecha and s >= 0.35 and talla >= 1 / 3:
                return True
            dudosa = True   # puede ser un ojo y la boca de un perfil: decide si la cara se reconoce mejor girada
    if not dudosa:
        return False
    recta, girada = notas_cara()
    return girada >= recta + 0.15


def _notas_cara(m, solo, a0, b0, fw, fh):
    """(nota de cara tal cual, la mejor girada 90° a un lado o al otro) del recorte cuadrado de la cara."""
    r, cx, cy = int(0.75 * max(fw, fh)), a0 + fw // 2, b0 + fh // 2
    q = cv2.copyMakeBorder(solo, r, r, r, r, cv2.BORDER_CONSTANT, value=(128,) * 3)[cy:cy + 2 * r, cx:cx + 2 * r]
    nota = lambda g: max((s for s, _ in _consulta(m, np.ascontiguousarray(np.rot90(q, g)), 'face', 0.15)), default=0.0)
    return nota(0), max(nota(1), nota(3))


def _analizar_cara(m, solo, fig, cara, pelo, piel, acc, trazo, flequillo=None):
    """(piel de la cara, ojos, pestañas, flequillo, cajas de los ojos, si está tumbada) de UNA cara, en coords del
    recorte: máscaras bool y cajas xyxy del detector (ojo con sus pestañas; las usa el parpadeo).
    `cara` = caja xyxy; `pelo`, `piel`, `acc`, `trazo` = bool del recorte; `flequillo` = lo que Mirada ve como pelo."""
    H, W = fig.shape
    a0, b0, a1, b1 = (int(v) for v in cara)
    fw, fh = max(1, a1 - a0), max(1, b1 - b0)
    vacio = np.zeros(fig.shape, bool)
    sam = m['sam']
    if m.get('dev') == 'cuda':   # lo apartado por DINO y SAM hasta aquí; se suma a las máscaras de abajo
        import torch
        torch.cuda.empty_cache()

    # ojos: se buscan sobre la cara ampliada, no sobre el personaje (ahí un ojo es diminuto)
    e0, f0 = max(0, int(a0 - 0.2 * fw)), max(0, int(b0 - 0.2 * fh))
    e1, f1 = min(W, int(a1 + 0.2 * fw)), min(H, int(b1 + 0.1 * fh))
    dets = [(s, [b[0] + e0, b[1] + f0, b[2] + e0, b[3] + f0]) for s, b in _consulta(m, solo[f0:f1, e0:e1], 'eye', OJO_UMBRAL)]
    cajas = _elegir_ojos(dets, a0, b0, fw, fh)
    tumbada = _cara_tumbada(dets, cajas, a0, b0, fw, fh, lambda: _notas_cara(m, solo, a0, b0, fw, fh))
    ojos, pest = vacio.copy(), vacio.copy()
    for b in cajas:
        ms, sc, _ = sam.predict(box=np.array(b), multimask_output=True)
        ojos |= ms[int(sc.argmax())] & fig
        bw, bh = b[2] - b[0], b[3] - b[1]
        franja = vacio.copy()   # de la mitad del ojo hacia arriba: ahí va la línea de pestañas
        franja[max(0, int(b[1] - 0.5 * bh)):int(b[1] + 0.55 * bh),
               max(0, int(b[0] - 0.25 * bw)):int(b[2] + 0.25 * bw)] = True
        pest |= franja & trazo & ~acc
    # WHY (25-12-2026): la franja es un rectángulo y un flequillo está lleno de trazos: del 34 al 88 % de las «pestañas» eran pelo.
    # Se borraban del pelo y quedaban pegadas a la cara: medio flequillo se mecía y el otro no, cortado en línea recta.
    if flequillo is not None:
        pest &= ~flequillo
    ojos &= ~pest
    centros_ojos = np.array([[(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] for b in cajas], np.float32).reshape(-1, 2)

    # piel de la cara: la segura está de la línea de los ojos hacia abajo (encima suele ir flequillo)
    linea = int(min(b[1] for b in cajas)) if cajas else int(b0 + 0.4 * fh)
    bajo = vacio.copy()
    bajo[linea:] = True
    enc = vacio.copy()
    enc[b0:b1, a0:a1] = True
    cerca = vacio.copy()
    cerca[max(0, int(b0 - 0.6 * fh)):int(b1 + 0.3 * fh), max(0, int(a0 - 0.6 * fw)):int(a1 + 0.6 * fw)] = True
    r = max(2, int(0.06 * fw))
    ero = lambda x: cv2.erode(x.astype(np.uint8), np.ones((r, r), np.uint8)) > 0
    pos = _puntos(ero(piel & enc & bajo & ~ojos & ~pest & ~acc), 5)
    if len(pos) < 2:
        return vacio, ojos, pest, vacio, cajas, tumbada
    neg = np.concatenate([_puntos(ero(pelo & cerca & ~(enc & bajo)), 6), _puntos(acc & cerca, 3), centros_ojos])
    ms, sc, _ = sam.predict(point_coords=np.concatenate([pos, neg]),
                            point_labels=np.r_[np.ones(len(pos)), np.zeros(len(neg))],
                            box=np.array([a0, b0, a1, b1]), multimask_output=True)
    area = [(ms[k] & fig).sum() for k in range(3)]
    ok = [k for k in range(3) if area[k] <= PIEL_CARA_MAX * fw * fh] or [int(np.argmin(area))]
    piel_cara = ms[max(ok, key=lambda k: sc[k])] & fig & ~acc & ~ojos & ~pest

    # ojo = lo que NO tiene el color de la piel de esta cara: un ojo cerrado es solo párpado
    en_lab = lambda s: cv2.cvtColor(solo[s], cv2.COLOR_RGB2LAB).astype(np.float32)
    piel_baja = piel_cara & bajo
    if piel_baja.sum() > 50 and ojos.any():
        s = _caja(piel_baja)
        muestra = en_lab(s)[piel_baja[s]][:, 1:]
        s = _caja(ojos)
        ojos[s] &= _mahalanobis_ab(en_lab(s), muestra) > 3

    # flequillo 1: lo que dentro de la "piel" tiene densidad de trazo de pelo (mechones dibujados)
    flequillo = vacio.copy()
    nucleo_pelo, piel_segura = ero(pelo & cerca & ~enc), ero(piel_cara & bajo)
    v = max(5, int(0.12 * fw)) | 1
    dens = np.zeros(fig.shape, np.float32)
    if (piel_cara | nucleo_pelo).any():
        s = _caja(piel_cara | nucleo_pelo)
        ancha = _caja(piel_cara | nucleo_pelo, v // 2)
        d = cv2.boxFilter((trazo[ancha] & ~ojos[ancha] & ~pest[ancha]).astype(np.float32), -1, (v, v))
        y, x = s[0].start - ancha[0].start, s[1].start - ancha[1].start
        dens[s] = d[y:y + s[0].stop - s[0].start, x:x + s[1].stop - s[1].start]
    if piel_segura.sum() > 50 and nucleo_pelo.sum() > 50:
        ds, dh = float(np.median(dens[piel_segura])), float(np.median(dens[nucleo_pelo]))
        if dh > 1.5 * ds + 0.01:
            f = cv2.medianBlur(((dens > (ds + dh) / 2) & piel_cara).astype(np.uint8) * 255, 5) > 127
            flequillo |= f & ~(bajo & enc)
    # flequillo 2: donde es liso, SAM lo extiende desde el pelo de encima de los ojos
    pos2 = _puntos(ero((pelo | flequillo) & ~bajo & cerca & fig & ~acc), 6)
    if len(pos2) >= 3:
        neg2 = np.concatenate([_puntos(piel_segura, 4), _puntos(acc & cerca, 4), centros_ojos])
        ms2, sc2, _ = sam.predict(point_coords=np.concatenate([pos2, neg2]),
                                  point_labels=np.r_[np.ones(len(pos2)), np.zeros(len(neg2))],
                                  box=np.array([max(0, a0 - 0.3 * fw), max(0, b0 - 0.6 * fh),
                                                min(W, a1 + 0.3 * fw), linea]),
                                  multimask_output=True)
        flequillo |= ms2[int(sc2.argmax())] & piel_cara & ~bajo

    # borde del flequillo por el TRAZO (idea del usuario): lo de arriba cortaba en recto a la altura
    # de los ojos. En la franja que va de las cejas a la mitad de los ojos se deja de decidir por
    # filas: el pelo inunda desde arriba y desde los lados, la piel desde abajo, y cada píxel se queda
    # con quien llegue primero sin cruzar una línea dibujada.
    if cajas:
        alto_ojo = float(np.mean([b[3] - b[1] for b in cajas]))
        medio = int(np.mean([(b[1] + b[3]) / 2 for b in cajas]))
        franja = vacio.copy()
        franja[max(0, int(linea - 1.2 * alto_ojo)):medio] = True
        cabeza = (piel_cara | flequillo) & ~ojos & ~pest & ~acc
        dudosa = cabeza & franja & cerca
        encima = vacio.copy()
        encima[:max(0, int(linea - 1.2 * alto_ojo))] = True
        semilla_pelo = ((flequillo & encima) | (pelo & cerca & ~cabeza)) & ~acc
        debajo = vacio.copy()
        debajo[medio:] = True
        semilla_piel = piel_cara & debajo & ~ojos & ~pest
        nuevo = _borde_por_trazo(semilla_pelo, semilla_piel, dudosa, trazo)
        flequillo = (flequillo & ~dudosa) | nuevo
        piel_cara = (piel_cara & ~dudosa) | (dudosa & ~nuevo)
    return piel_cara & ~flequillo, ojos, pest, flequillo, cajas, tumbada


def _mascara_sam(sam, caja, fig):
    """De las tres propuestas de SAM, la mayor que cae dentro de su caja: con la de más
    puntuación el sombrero se quedaba en el ala (4.8%) y perdía la copa (11% entera)."""
    ms, sc, _ = sam.predict(box=np.array(caja), multimask_output=True)
    if sc.max() < SAM_MIN:
        return None
    x0, y0, x1, y1 = (int(v) for v in caja)
    total = lambda k: max(1, int((ms[k] & fig).sum()))
    dentro = lambda k: (ms[k][y0:y1, x0:x1] & fig[y0:y1, x0:x1]).sum() / total(k)
    k = max((k for k in range(3) if dentro(k) > 0.9), key=lambda k: ms[k].sum(),
            default=int(sc.argmax()))
    mk = ms[k] & fig
    return mk if mk.any() else None   # WHY: vacía tumbaba «Crear» más adelante (minAreaRect y xs.min() de nada)


def _puntos(mascara, k):
    """k puntos (x, y) repartidos por la máscara, cada uno DENTRO de ella."""
    yy, xx = np.nonzero(mascara)
    if len(yy) < k * 20:
        return np.zeros((0, 2), np.float32)
    datos = np.stack([xx, yy], 1).astype(np.float32)
    if len(datos) > 20000:     # k-means sobre millones de píxeles no aporta nada y tarda
        datos = datos[np.random.default_rng(0).choice(len(datos), 20000, replace=False)]
    _, _, centros = cv2.kmeans(datos, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0),
                               3, cv2.KMEANS_PP_CENTERS)
    # el centro de una máscara con forma de C puede caer fuera: se lleva al píxel más cercano
    return np.array([datos[np.argmin(((datos - c) ** 2).sum(1))] for c in centros], np.float32)


def _pegado_a(nuevo, base):
    """Lo de `nuevo` que toca a `base` (conectividad 8). Las islas sueltas son SAM equivocándose:
    en Navia eran 3018 px de manchas en mitad del vestido."""
    _, etq = cv2.connectedComponents((nuevo | base).astype(np.uint8), connectivity=8)
    return nuevo & np.isin(etq, list(set(np.unique(etq[base])) - {0}))


def _crecer_pelo(sam, fig, pelo, ropa, acc, cara, protegida=None):
    """Pelo nuevo (bool, coords del recorte) con SAM ya puesto sobre el recorte. `cara` = caja
    (x0, y0, x1, y1) del recorte o None. Máscara vacía si no hay pelo seguro del que partir."""
    r = max(3, int(NUCLEO * max(fig.shape)))
    ero = lambda x: cv2.erode(x.astype(np.uint8), np.ones((r, r), np.uint8)) > 0
    pos = _puntos(ero(pelo & ~acc), PUNTOS_PELO)
    if len(pos) < 3:
        return np.zeros(fig.shape, bool)
    neg = [_puntos(ero(ropa & ~acc), PUNTOS_ROPA), _puntos(acc, 4)]
    # WHY la máscara de _analizar_cara y el rectángulo solo de respaldo: el rectángulo dejaba cortes
    # rectos en la frente y no cubría las mejillas de Charlotte, que SAM se llevaba a pelo.
    rect = protegida is None
    protegida = np.zeros(fig.shape, bool) if rect else protegida
    if cara is not None:
        x0, y0, x1, y1 = (int(v) for v in cara)
        neg.append(np.array([[(x0 + x1) / 2, (y0 + y1) / 2]], np.float32))
        if rect:
            protegida[y0 + int((y1 - y0) * CARA_PROTEGIDA_DESDE):y1, x0:x1] = True
    neg = np.concatenate(neg)
    ms, sc, _ = sam.predict(point_coords=np.concatenate([pos, neg]),
                            point_labels=np.r_[np.ones(len(pos)), np.zeros(len(neg))],
                            multimask_output=True)
    validas = [k for k in range(3) if (ms[k] & fig).sum() < 0.6 * fig.sum()]
    if not validas:
        return np.zeros(fig.shape, bool)
    nuevo = ms[max(validas, key=lambda k: sc[k])] & fig & ~acc & ~protegida & ~pelo
    return _pegado_a(nuevo, pelo)


def _solo_el_palo(mk, cuerpo):
    """El arma larga sin el trozo de personaje que SAM le pegó (la lanza de la barca se llevaba medio Xiao): donde pisa cuerpo, solo
    queda la franja del palo, que sigue la recta de lo que no es cuerpo."""
    fuera = mk & ~cuerpo
    if (mk & cuerpo).sum() <= 0.25 * mk.sum() or fuera.sum() < 64:
        return mk
    ys, xs = np.nonzero(fuera)
    yt, xt = np.nonzero(mk)
    largo = np.hypot(np.ptp(xt), np.ptp(yt))
    if np.hypot(np.ptp(xs), np.ptp(ys)) < 0.6 * largo:   # de lo de fuera (una punta, un adorno) no sale la recta del palo
        return mk
    vx, vy, cx, cy = cv2.fitLine(np.stack([xs, ys], 1).astype(np.float32)[::max(1, len(xs) // 20000)], cv2.DIST_L1, 0, 0.01, 0.01).ravel()
    yy, xx = np.mgrid[:mk.shape[0], :mk.shape[1]]
    lejos = np.abs((xx - cx) * vy - (yy - cy) * vx)
    return fuera | (mk & (lejos <= 0.012 * largo))


def _es_melena(rgb, mk, pelo):
    """¿Lo que DINO llama ala es una coleta? Mirada lo da por pelo y tiene el color del resto de la melena (la de Zhongli, que sale
    de detrás del abrigo). Las alas blancas de Columbina también van etiquetadas como pelo a ratos, pero su color no se parece."""
    resto = pelo & ~mk
    if (mk & pelo).sum() < 0.7 * mk.sum() or resto.sum() < 200:
        return False
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32) * (.6, 1, 1)
    a, b = np.median(lab[mk], 0), lab[resto]
    return bool(np.linalg.norm(a - np.median(b, 0)) < 55)   # medido el 24-12-2026: la coleta 32, las alas de verdad de 92 a 108; las cintas oscuras 33-39, por eso solo se mira en «alas»


def detectar_accesorios(img_rgb, figura, salida_dir, models_dir=None, partes=None, crecer=True, ya=None, cara_mirada=None):
    """dict con, del tamaño de la lámina: 'accesorios', 'pelo_extra', 'piel_cara', 'ojos',
    'pestanas' (bool), y 'caras' [(x, y, ancho, alto, score)].

    Lee las instancias que ya dejó mascaras._partes_por_instancia en `salida_dir/instancias`.
    Escribe accesorios_mascara.png, ojos_mascara.png, pestanas_mascara.png y caras.json.
    `partes` = {'pelo', 'ropa', 'piel'} (uint8 0/255): si viene, crece el pelo y analiza las caras.
    `ya` (bool): accesorios que ya encontró Mirada (mascaras.accesorios_de_mirada); se suman a los de aquí.
    `cara_mirada` (bool): la clase cara_ojos de Mirada; si viene, la caja de la cara sale de ahí y no se pregunta a DINO.
    """
    h, w = figura.shape
    acc = np.zeros((h, w), bool) if ya is None else ya.copy()
    pelo_extra, piel_cara = np.zeros((h, w), bool), np.zeros((h, w), bool)
    ojos, pestanas = np.zeros((h, w), bool), np.zeros((h, w), bool)
    cajas_ojos = []   # xyxy en px de la lámina, para el parpadeo (generar_escena lee ojos.json)
    movibles = []     # (etiqueta, máscara bool de la lámina) de los accesorios que se mueven
    rigidos = np.zeros((h, w), bool)   # accesorios que no se mueven (sombrero, flor, gafas...)
    sombrero, piernas = np.zeros((h, w), bool), np.zeros((h, w), bool)
    brillo = np.zeros((h, w), bool)    # los que reflejan la luz (BRILLANTES), para el kira
    ambiente = {}
    gemas = []   # (figura, [máscaras de posibles gemas]), para CLIP
    de_cabeza, raices, plumas = [], {}, np.zeros((h, w), bool)   # candidatas junto a la cara; por dónde se sujeta cada una; las que entran
    alas, con_efecto = [], []   # candidatas a ala grande; (etiqueta, máscara) de los rígidos con efecto

    def guardar_movible(etiqueta, mk, x0, y0):
        if etiqueta not in MOVIBLES:
            return
        completa = np.zeros((h, w), bool)
        completa[y0:y0 + mk.shape[0], x0:x0 + mk.shape[1]] = mk
        # el mismo lazo sale a veces como "bow" y como "ribbon": si ya hay uno casi igual, se queda ese
        if not any((completa & otro).sum() > 0.5 * min(completa.sum(), otro.sum()) for _, otro in movibles):
            movibles.append((etiqueta, completa))
    caras, nucas, tumbadas = [], [], []
    salida = lambda: {'accesorios': acc, 'caras': caras, 'pelo_extra': pelo_extra,
                      'piel_cara': piel_cara, 'ojos': ojos, 'pestanas': pestanas, 'plumas': plumas}
    try:
        m = _cargar(models_dir)
    except Exception as e:
        print(f"   Sin accesorios ({type(e).__name__}: {e})")
        return salida()
    trazo = trazo_del_dibujo(img_rgb)

    mascaras = [cv2.imread(str(p), cv2.IMREAD_GRAYSCALE)
                for p in sorted((Path(salida_dir) / 'instancias').glob('*.png'))]
    mascaras = [x > 127 for x in mascaras if x is not None and x.shape == (h, w)] or [figura]
    try:
        for inst in mascaras:
            propio = inst & figura
            if propio.sum() < PERSONAJE_MIN * h * w:
                continue
            ys, xs = np.nonzero(propio)
            x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
            fig = propio[y0:y1, x0:x1]
            # la idea del usuario: el detector ve SOLO al personaje, sin el fondo general
            solo = np.where(fig[..., None], img_rgb[y0:y1, x0:x1], 128).astype(np.uint8)
            dets = _filtrar(_detectar(m, solo, cara_mirada is None), fig.size)
            m['sam'].set_image(solo)
            for s, etiqueta, b in dets:
                if etiqueta == 'face':
                    continue
                if s < UMBRAL_ETIQUETA.get(etiqueta, UMBRAL):
                    print(f"   Descartado: {etiqueta} {s:.2f} (poca confianza para esta etiqueta)")
                    continue
                mk = _mascara_sam(m['sam'], b, fig)
                if mk is None or mk.sum() > TOPE_MASCARA.get(etiqueta, TOPE_PEQUENO) * fig.sum():
                    print(f"   Descartado: {etiqueta} {s:.2f} (SAM no la separa del resto)")
                    continue
                if etiqueta in PALOS and _proporcion(mk) < PALO_PROPORCION:
                    print(f"   Descartado: {etiqueta} {s:.2f} (no es un palo: proporción {_proporcion(mk):.1f})")
                    continue
                if etiqueta == 'hat' and partes is not None:   # DINO llama sombrero a la melena de Xiao: casi todo pelo, y casi todo el pelo
                    pe = partes['pelo'][y0:y1, x0:x1] > 127
                    if (mk & pe).sum() > 0.7 * mk.sum() and (mk & pe).sum() > 0.5 * (pe & fig).sum():
                        print(f"   Descartado: hat {s:.2f} (es el pelo)")
                        continue
                if etiqueta in MOVIBLES and partes is not None and es_piel(mk, partes['piel'][y0:y1, x0:x1] > 127):
                    print(f"   Descartado: {etiqueta} {s:.2f} (es sobre todo piel: se movería un trozo de cuerpo)")
                    continue
                if (etiqueta == 'wings' and partes is not None and _es_melena(solo, mk, partes['pelo'][y0:y1, x0:x1] > 127)
                        and _clip(models_dir, [_con_entorno(solo, mk, 1.3)], ALA_TEXTOS)[0][0] < 0.9):   # un ala blanca en melena blanca: decide CLIP
                    print(f"   Descartado: {etiqueta} {s:.2f} (es una coleta)")
                    continue
                acc[y0:y1, x0:x1] |= mk
                guardar_movible(etiqueta, mk, x0, y0)
                if etiqueta not in MOVIBLES:
                    rigidos[y0:y1, x0:x1] |= mk
                if etiqueta in CON_EFECTO:
                    completa = np.zeros((h, w), bool)
                    completa[y0:y1, x0:x1] = mk
                    con_efecto.append((etiqueta, completa))
                if etiqueta in BRILLANTES:
                    brillo[y0:y1, x0:x1] |= mk
                print(f"   Accesorio: {etiqueta} {s:.2f} ({100 * mk.sum() / fig.sum():.1f}% de su figura)")
                if etiqueta == 'hat':
                    sombrero[y0:y1, x0:x1] |= mk
                    hx0, hy0, hx1, hy1 = (max(0, int(v)) for v in b)
                    for adorno in ADORNOS:
                        for s2, b2 in _consulta(m, solo[hy0:hy1, hx0:hx1], adorno, 0.3)[:2]:
                            b2 = [b2[0] + hx0, b2[1] + hy0, b2[2] + hx0, b2[3] + hy0]
                            if (b2[2] - b2[0]) * (b2[3] - b2[1]) > 0.5 * (hx1 - hx0) * (hy1 - hy0):
                                continue
                            mk2 = _mascara_sam(m['sam'], b2, fig)
                            if mk2 is not None and mk2.sum() <= TOPE_PEQUENO * fig.sum():
                                acc[y0:y1, x0:x1] |= mk2
                                guardar_movible(adorno, mk2, x0, y0)
                                print(f"   Adorno del sombrero: {adorno} {s2:.2f} "
                                      f"({100 * mk2.sum() / fig.sum():.1f}% de su figura)")
            visto = {k: getattr(m['sam'], k) for k in ('features', 'original_size', 'input_size', 'is_image_set')}
            try:   # un extra: si falla, la lámina sale con los accesorios de siempre
                consulta, joyas = (lambda im, e, u: _consulta(m, im, e, u)), []
                for s, mk, js in armas_gemas.armas(consulta, m['sam'], solo, fig, _iou):
                    for j in js:
                        c = np.zeros((h, w), bool); c[y0:y1, x0:x1] = j; joyas.append(c)
                    if partes is not None:
                        mk = _solo_el_palo(mk, np.any([partes[k][y0:y1, x0:x1] > 127 for k in ('pelo', 'ropa', 'piel')], axis=0))
                    completa = np.zeros((h, w), bool)
                    completa[y0:y1, x0:x1] = mk
                    if any((completa & o).sum() > 0.5 * min(completa.sum(), o.sum()) for e, o in con_efecto if e in PALOS):
                        continue   # ya la había visto la búsqueda normal
                    acc |= completa; rigidos |= completa; brillo |= completa
                    con_efecto.append(('weapon', completa))
                    print(f"   Accesorio: arma en diagonal {s:.2f} ({100 * mk.sum() / fig.sum():.1f}% de su figura)")
                for c in armas_gemas.gemas(consulta, m['sam'], img_rgb, propio):
                    if not any((c & o).sum() > 0.5 * min(c.sum(), o.sum()) for o in joyas):
                        joyas.append(c)
                gemas.append((propio, joyas))
            except Exception as e:
                print(f"   Sin armas en diagonal ni gemas ({type(e).__name__}: {e})")
            vars(m['sam']).update(visto)   # las dos búsquedas de arriba dejan en SAM otra imagen
            del visto                      # si no, _soltar no puede devolver su memoria
            # piernas con media, bota o pantalón: vienen como ropa y el rig de telas las hacía ondear (24-12-2026). «boots» coge mangas; «pants», faldas
            for _, b in _consulta(m, solo, 'leg', 0.35)[:4]:
                if (b[2] - b[0]) * (b[3] - b[1]) > 0.5 * fig.size:
                    continue
                ms, sc, _ = m['sam'].predict(box=np.array(b), multimask_output=True)   # la mejor, no la mayor: la mayor se traía la falda y la gasa de Columbina
                mk = ms[int(sc.argmax())] & fig if sc.max() >= SAM_MIN else None
                if mk is not None and mk.sum() <= 0.3 * fig.sum():
                    piernas[y0:y1, x0:x1] |= mk
                    print(f"   Pierna quieta: {100 * mk.sum() / fig.sum():.1f}% de su figura")
            # WHY una consulta aparte: _filtrar compara las notas entre sí y se comía la cuarta ala de Remielle; aquí decide CLIP
            for _, b in _consulta(m, solo, 'wings', 0.25)[:8]:
                mk = _mascara_sam(m['sam'], b, fig)
                if mk is not None and ALA_GRANDE[0] <= mk.sum() / fig.sum() <= ALA_GRANDE[1]:   # sin _es_melena: un ala blanca en melena blanca pasa por coleta; decide CLIP abajo (ALA_CLIP)
                    completa = np.zeros((h, w), bool)
                    completa[y0:y1, x0:x1] = mk
                    if not any((completa & o).sum() > 0.5 * min(completa.sum(), o.sum()) for o in alas):
                        alas.append(completa)
            if cara_mirada is None:
                cara = _elegir_cara(dets, fig.sum())
            else:
                pelo_l = partes['pelo'][y0:y1, x0:x1] > 127 if partes is not None else None
                cara = next(((1.0, 'face', c) for c in cajas_de_cara(cara_mirada[y0:y1, x0:x1], fig, pelo_l)), None)
            descartadas = [d for d in dets if d[1] == 'face' and d is not cara and
                           np.sqrt((d[2][2] - d[2][0]) * (d[2][3] - d[2][1])) < CARA_MIN * np.sqrt(fig.sum())]
            for d in descartadas:
                print(f"   Descartada: cara de {int(d[2][2] - d[2][0])}x{int(d[2][3] - d[2][1])} px "
                      f"(demasiado chica para su figura)")
            if cara:
                bx0, by0, bx1, by1 = cara[2]
                nueva = (int(x0 + bx0), int(y0 + by0), int(bx1 - bx0), int(by1 - by0), round(cara[0], 3))
                caja_l = lambda c: [c[0], c[1], c[0] + c[2], c[1] + c[3]]
                # WHY: el detector de instancias puede partir a un personaje en dos trozos solapados
                # (la Columbina original) y la misma cara salía dos veces, analizada dos veces.
                if any(_iou(caja_l(nueva), caja_l(c)) > 0.5 for c in caras):
                    print(f"   Cara repetida, se ignora: {nueva}")
                    cara = None
                else:
                    caras.append(nueva)
                    print(f"   Cara detectada: {caras[-1]}")
            if partes is not None:
                corte = lambda k: (partes[k][y0:y1, x0:x1] > 127) & fig
                acc_l = acc[y0:y1, x0:x1]
                tr = trazo[y0:y1, x0:x1] & fig
                proteger, fleq = None, np.zeros(fig.shape, bool)
                fleq_mirada = corte('pelo') if cara_mirada is not None else None   # los modelos viejos toman pestañas por pelo
                if cara:
                    pc, oj, pe, fleq, _, _ = _analizar_cara(m, solo, fig, cara[2], corte('pelo'), corte('piel'), acc_l, tr, fleq_mirada)
                    if pc.any():
                        proteger = pc | oj | pe
                # crecer=False con el modelo de 14 clases: ver mascaras.generar_mascaras
                extra = (_crecer_pelo(m['sam'], fig, corte('pelo') | fleq, corte('ropa'), acc_l,
                                      cara[2] if cara else None, proteger) if crecer else np.zeros(fig.shape, bool))
                if cara:
                    # WHY una segunda pasada con el pelo ya crecido: el flequillo liso se extiende desde
                    # el pelo de encima de los ojos, y antes de crecer apenas había (en Navia salían
                    # 10 000 px de flequillo en vez de ~160 000).
                    pc, oj, pe, fleq, cj, tumbada = _analizar_cara(m, solo, fig, cara[2], corte('pelo') | extra | fleq,
                                                          corte('piel'), acc_l, tr, fleq_mirada)
                    if es_nuca(cara[2], fig.sum(), oj, pe):
                        nucas.append(caras.pop())   # no es cara, pero sí dice dónde está la cabeza
                        print(f"   Descartada: {nucas[-1]} (sin ojos ni pestañas: está de espaldas)")
                        cara, fleq = None, np.zeros(fig.shape, bool)
                if cara:
                    if tumbada:
                        tumbadas.append(caras[-1])
                        print(f"   Cara tumbada, sin parpadeo: {caras[-1]}")
                    cajas_ojos += [[int(x0 + b[0]), int(y0 + b[1]), int(x0 + b[2]), int(y0 + b[3])] for b in cj]
                    piel_cara[y0:y1, x0:x1] |= pc
                    ojos[y0:y1, x0:x1] |= oj
                    pestanas[y0:y1, x0:x1] |= pe
                    print(f"   Cara analizada: piel {pc.sum()} px, ojos {oj.sum()} px, pestañas {pe.sum()} px, "
                          f"flequillo {fleq.sum()} px")
                pelo_extra[y0:y1, x0:x1] |= extra | fleq
                if extra.any():
                    print(f"   Pelo crecido con SAM: {100 * extra.sum() / fig.sum():.1f}% de su figura")
        for c in caras:
            try:
                x, y, bw, bh = c[:4]
                propio = max(mascaras, key=lambda i: i[y:y + bh, x:x + bw].sum()) & figura
                if any(e == 'wings' and (mk & propio).any() for e, mk in movibles):
                    continue   # las de este personaje ya se encontraron por el camino normal
                hay = _alas_de_cabeza(m, img_rgb, propio, c)
                if hay:
                    de_cabeza.append((*hay, propio))
            except Exception as e:
                print(f"   Sin alas de cabeza ({type(e).__name__}: {e})")
        try:   # un extra: si falla, la lámina sale sin flores que se mecen ni agua
            candidatas = _candidatas_fondo(m, img_rgb, np.logical_or.reduce(mascaras))
        except Exception as e:
            print(f"   Sin fondo vivo ({type(e).__name__}: {e})")
            candidatas = []
        try:
            luces = _candidatas_luces(m, img_rgb, np.logical_or.reduce(mascaras))
        except Exception as e:
            print(f"   Sin luces ({type(e).__name__}: {e})")
            luces = []
    finally:
        _soltar()
    try:
        fondo_vivo(img_rgb, candidatas, salida_dir, models_dir)
    except Exception as e:
        print(f"   Sin fondo vivo ({type(e).__name__}: {e})")
    try:
        luces_y_colgantes(img_rgb, luces, np.logical_or.reduce(mascaras), figura, sombrero, salida_dir, models_dir)
    except Exception as e:
        print(f"   Sin luces ({type(e).__name__}: {e})")
    fondo = cv2.imread(str(Path(salida_dir) / 'fondo_sin.jpg'))
    if fondo is not None:   # WHY aquí: CLIP son 1,6 GB, y con DINO y SAM aún cargados «Crear» llegaba al límite de memoria
        ambiente = _ambiente(models_dir, cv2.cvtColor(fondo, cv2.COLOR_BGR2RGB))
        ambiente = sin_llamas_falsas(ambiente, img_rgb, figura)
        print(f"   Ambiente del fondo: {ambiente}")
        ruta = str(Path(salida_dir) / 'fuego_mascara.png')
        if ambiente.get('llamas', 0) >= 0.35:
            z = (llamas(img_rgb, figura) * 255).astype(np.uint8)
            previo = cv2.imread(ruta, cv2.IMREAD_GRAYSCALE)
            if previo is not None and previo.shape == z.shape:   # los faroles que ya marcó luces_y_colgantes
                z = np.maximum(previo, z)
            cv2.imwrite(ruta, z)
            print(f"   Llamas: {100 * (z > 40).mean():.1f} % de la lámina")
        try:
            from studio.fuegos import CLIP_LAMINA, TEXTOS
            hay = _clip(models_dir, [img_rgb], TEXTOS)[0][0]
            (Path(salida_dir) / 'fuegos.json').unlink(missing_ok=True)
            if hay >= CLIP_LAMINA:   # los busca fuegos.py cuando la escena está hecha
                (Path(salida_dir) / 'fuegos.json').write_text(json.dumps({'clip': round(hay, 3)}), encoding='utf-8')
        except Exception as e:
            print(f"   Sin buscar fuegos artificiales ({type(e).__name__}: {e})")

    if alas:
        cajas = [cv2.boundingRect(a.astype(np.uint8)) for a in alas]
        notas = _son_alas(models_dir, [np.where(a[..., None], img_rgb, 128).astype(np.uint8)[y:y + bh, x:x + bw]
                                       for a, (x, y, bw, bh) in zip(alas, cajas)])
        print(f"   Alas grandes: {', '.join(f'{n:.2f}' for n in notas)} (entran desde {ALA_CLIP})")
        for a, nota in zip(alas, notas):
            if nota >= ALA_CLIP and partes is not None and (a & (partes['ropa'] > 127)).sum() > 0.5 * a.sum():
                print(f"   Descartado: ala grande {nota:.2f} (es ropa)")   # WHY 30-12: CLIP llamó alas al vestido; las de verdad, <10 % ropa
            elif nota >= ALA_CLIP:
                acc |= a
                con_efecto.append(('wings', a))
                movibles = [(e, mk) for e, mk in movibles if (mk & a).sum() <= 0.5 * mk.sum()]   # la misma ala, vista como pequeña
    for en_figura, formas, (cx, cy, lado), propio in de_cabeza:
        if any(e == 'wings' and (mk & propio).any() for e, mk in con_efecto):
            continue   # este personaje ya tiene alas grandes
        recorta = lambda q, k: (lambda x, y, bw, bh: np.where(k[..., None], q, 128).astype(np.uint8)[y:y + bh, x:x + bw])(*cv2.boundingRect(k.astype(np.uint8)))
        notas = _son_alas(models_dir, [recorta(v[0], v[1]) for v in (*en_figura, *formas)])
        si, notas = max(notas[:len(en_figura)]), notas[len(en_figura):]
        print(f"   Alas en la cabeza: {si:.2f} (entran desde {ALA_CLIP})")
        if si < ALA_CLIP or max(notas) < ALA_CLIP:
            continue
        q, k, x0, y0, e = formas[int(np.argmax(notas))]
        for t, raiz in _plumas(q, k, (cx - x0) * e, (cy - y0) * e, lado * e):
            bw, bh = min(w - x0, round(t.shape[1] / e)), min(h - y0, round(t.shape[0] / e))
            una = np.zeros((h, w), bool)
            una[y0:y0 + bh, x0:x0 + bw] = cv2.resize(t.astype(np.float32), (bw, bh), interpolation=cv2.INTER_AREA) > 0.5
            una &= ~(ojos | pestanas | piel_cara | plumas)
            if una.any():
                movibles.append(('wings', una))
                raices[id(una)] = [raiz[0] / e + x0, raiz[1] / e + y0]
                acc |= una
                plumas |= una
    if any(c for _, c in gemas):
        try:
            mk, n = armas_gemas.elige_gemas(img_rgb, gemas, lambda r: _son_alas(models_dir, r, armas_gemas.GEMA_TEXTOS))   # en el procesador: en la tarjeta CLIP ocupaba el doble
            print(f"   Gemas: {n}")
            if n:
                con_efecto.append(('gem', mk))
        except Exception as e:
            print(f"   Sin gemas ({type(e).__name__}: {e})")
        _soltar()   # WHY: CLIP miró las gemas en la tarjeta y dejaba ahí 1,9 GB
    for nombre, mk in (('accesorios', acc), ('ojos', ojos), ('pestanas', pestanas), ('brillantes', brillo)):
        cv2.imwrite(str(Path(salida_dir) / f'{nombre}_mascara.png'), mk.astype(np.uint8) * 255)
    (Path(salida_dir) / 'ambiente.json').write_text(json.dumps(ambiente), encoding='utf-8')
    (Path(salida_dir) / 'caras.json').write_text(json.dumps(caras), encoding='utf-8')
    (Path(salida_dir) / 'tumbadas.json').write_text(json.dumps(tumbadas), encoding='utf-8')
    (Path(salida_dir) / 'nucas.json').write_text(json.dumps(nucas), encoding='utf-8')
    (Path(salida_dir) / 'ojos.json').write_text(json.dumps(cajas_ojos), encoding='utf-8')
    carpeta = Path(salida_dir) / 'accesorios'
    cv2.imwrite(str(Path(salida_dir) / 'piernas_mascara.png'), piernas.astype(np.uint8) * 255)
    carpeta.mkdir(exist_ok=True)
    for viejo in carpeta.glob('*.png'):
        viejo.unlink()
    fijos = []
    for etiqueta, mk in con_efecto:
        if etiqueta == 'flower' and (mk & cv2.dilate(sombrero.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)).any():
            continue   # cosida al sombrero: si se mece sola, se despega
        nombre = f'accesorios/fx{len(fijos) + 1}.png'
        cv2.imwrite(str(Path(salida_dir) / nombre), mk.astype(np.uint8) * 255)
        fijos.append({'id': f'fx{len(fijos) + 1}', 'etiqueta': etiqueta, 'mascara': nombre})
    (Path(salida_dir) / 'efectos_acc.json').write_text(json.dumps(fijos), encoding='utf-8')
    # WHY: buscando adornos dentro del sombrero, la rosa azul de Navia salió como "bow" y como
    # "ribbon", y habría ondeado como tela; esa misma rosa ya era una flor (rígida). Un movible que
    # es sobre todo un accesorio rígido ya aceptado, es ese rígido. Se decide aquí, al final,
    # porque los adornos del sombrero se buscan antes de aceptar la flor.
    quedan, falsas = [], _alas_falsas(img_rgb, movibles, raices, models_dir)
    for etiqueta, mk in movibles:
        if id(mk) in falsas:
            continue
        if (mk & rigidos).sum() > 0.5 * mk.sum():
            print(f"   {etiqueta} no se mueve: es casi entero un accesorio rígido ya detectado")
        else:
            quedan.append((etiqueta, mk))
    lista = []
    for n, (etiqueta, mk) in enumerate(sorted(quedan, key=lambda e: -e[1].sum())):
        ys, xs = np.nonzero(mk)
        nombre = f'accesorios/mov{n + 1}.png'
        cv2.imwrite(str(Path(salida_dir) / nombre), mk.astype(np.uint8) * 255)
        lista.append({'id': f'mov{n + 1}', 'etiqueta': etiqueta, 'tipo': MOVIBLES[etiqueta], 'mascara': nombre,
                      'caja': [int(xs.min()), int(ys.min()), int(xs.max() + 1), int(ys.max() + 1)],
                      **({'raiz': raices[id(mk)]} if id(mk) in raices else {})})
    (Path(salida_dir) / 'accesorios.json').write_text(json.dumps(lista, ensure_ascii=False), encoding='utf-8')
    if lista:
        print(f"   Accesorios con movimiento: {', '.join(e['etiqueta'] + '->' + e['tipo'] for e in lista)}")
    return salida()


def leer_caras(salida_dir, nombre='caras.json'):
    """Las caras (o las nucas, nucas.json) que dejó detectar_accesorios, o [] si no se corrió."""
    p = Path(salida_dir) / nombre
    try:
        return [tuple(c) for c in json.loads(p.read_text(encoding='utf-8'))]
    except (OSError, ValueError):
        return []


def demo():
    lam = np.full((200, 200, 3), 60, np.uint8); lam[:, :100] = (90, 50, 30); lam[120:180, 20:60] = 245
    pe = np.zeros((200, 200), bool); pe[10:190, 10:90] = True; col, ala, tela = (np.zeros_like(pe) for _ in range(3)); col[20:100, 20:40] = ala[120:180, 20:60] = tela[20:100, 120:140] = True
    assert _es_melena(lam, col, pe) and not _es_melena(lam, ala, pe) and not _es_melena(lam, tela, pe), 'coleta sí; ala blanca y tela oscura, no'
    """Los filtros, que es la lógica propia (el resto son los modelos)."""
    import torch
    from types import SimpleNamespace
    vistas = []
    falso = SimpleNamespace(forward=lambda p, m: (vistas.append(1), ([p * 2], [m]))[1])
    memo = _recordar_backbone(SimpleNamespace(model=SimpleNamespace(backbone=falso))).model.backbone.forward
    a, mask = torch.ones(1, 3, 4, 4), torch.ones(1, 4, 4)
    memo(a, mask)[1].append('nivel extra')
    r = memo(a.clone(), mask)
    assert len(vistas) == 1 and len(r[1]) == 1, 'misma imagen: sin recalcular y sin arrastrar lo añadido'
    assert memo(a * 3, mask)[0][0][0, 0, 0, 0] == 6 and len(vistas) == 2, 'otra imagen: se recalcula'
    import gc
    import weakref

    class Backbone:   # con forward de verdad: el SimpleNamespace de arriba no forma el ciclo
        def forward(self, p, m):
            return [p], [m]

    det = SimpleNamespace(model=SimpleNamespace(backbone=Backbone()))
    vivo = weakref.ref(det.model.backbone)
    _modelos['dino'] = _recordar_backbone(det)
    del det
    gc.disable()
    try:
        _soltar()
        assert vivo() is None, 'al soltar, el detector se libera sin esperar al recolector'
    finally:
        gc.enable()
    area = 1000 * 1000
    dets = [
        (0.71, 'sunglasses', [400, 300, 600, 380]),
        (0.34, 'sunglasses', [100, 700, 250, 850]),    # floja frente a la buena -> fuera
        (0.34, 'jewelry', [402, 298, 598, 382]),       # la misma caja que las gafas -> fuera
        (0.64, 'hat', [100, 0, 800, 300]),
        (0.44, 'staff', [0, 0, 1000, 1000]),           # caja-comodín (toda la figura) -> fuera
        (0.43, 'flower', [300, 50, 400, 150]),
        (0.33, 'flower', [700, 400, 750, 450]),        # 0.33 >= 0.75*0.43: otra flor, se queda
        (0.20, 'glove', [500, 500, 600, 600]),         # bajo el umbral -> fuera
    ]
    quedan = [(e, s) for s, e, _ in _filtrar(dets, area)]
    assert quedan == [('sunglasses', 0.71), ('hat', 0.64), ('flower', 0.43), ('flower', 0.33)], quedan
    assert _iou([0, 0, 10, 10], [0, 0, 10, 10]) > 0.99 and _iou([0, 0, 1, 1], [5, 5, 6, 6]) == 0
    # caras: gana la más chica con tamaño de cara; el remolino de 20 px (furina_burbujas) no cuenta
    caras = [(0.30, 'face', [378, 1057, 398, 1080]), (0.29, 'face', [100, 100, 688, 618]),
             (0.40, 'face', [0, 0, 900, 950])]
    assert _elegir_cara(caras, 2000 * 2000)[2] == [100, 100, 688, 618]
    assert _elegir_cara(caras[:1], 700 * 1400) is None, 'sola, la falsa tampoco vale'
    # cabeza inclinada (números de `navidad`): los dos ojos y no la boca; con el de abajo dudoso, como siempre: uno
    alto, bajo_, boca = [1734, 389, 1848, 472], [1892, 520, 1991, 581], [1774, 590, 1817, 619]
    cara_n = (1681, 304, 319, 353)
    assert _elegir_ojos([(0.69, bajo_), (0.66, alto), (0.34, boca)], *cara_n) == [bajo_, alto], 'inclinada: los dos ojos'
    assert _elegir_ojos([(0.66, alto), (0.40, bajo_)], *cara_n) == [alto], 'el de abajo, dudoso: fuera'
    assert _elegir_ojos([(0.66, alto), (0.60, boca)], *cara_n) == [alto], 'la boca queda debajo, a más de 45 grados'
    petalos = [(0.37, [724, 311, 745, 330]), (0.35, [700, 233, 826, 369]), (0.29, [758, 279, 793, 305]), (0.22, [721, 307, 747, 332])]
    assert len(_elegir_ojos(petalos, 718, 254, 90, 105)) == 2, 'inclinada con notas flojas: los dos ojos'
    # cara tumbada: dos ojos uno encima del otro, sí; el ojo y la boca de una cara derecha, no
    de_lado = [(0.60, [60, 26, 119, 87]), (0.41, [4, 121, 43, 145])]   # «images-1», cara de 189x170
    assert _cara_tumbada(de_lado, [de_lado[0][1]], 0, 0, 189, 170, lambda: (0.37, 0.64)), 'images-1: tumbada'
    assert not _cara_tumbada(de_lado, [de_lado[0][1]], 0, 0, 189, 170, lambda: (0.64, 0.37)), 'dudosa y mejor derecha: no'
    assert not _cara_tumbada([(0.66, alto), (0.60, boca)], [alto], *cara_n, lambda: (0, 1)), 'la boca es chica: no es el otro ojo'
    assert not _cara_tumbada([(0.69, bajo_), (0.66, alto)], [bajo_, alto], *cara_n, lambda: (0, 1)), 'inclinada no es tumbada'
    nada, algo = np.zeros((4, 4), bool), np.eye(4, dtype=bool)
    assert es_nuca([0, 0, 68, 68], 1000 ** 2, nada, nada), 'chica y sin ojos: nuca'
    assert not es_nuca([0, 0, 68, 68], 1000 ** 2, nada, algo), 'ojos cerrados: es cara'
    assert not es_nuca([0, 0, 150, 150], 1000 ** 2, nada, nada), 'grande con venda: es cara'

    # crecer pelo: lo que SAM añade pegado al pelo se queda; la isla suelta en el vestido, no
    base = np.zeros((100, 100), bool)
    base[10:30, 10:30] = True
    nuevo = np.zeros((100, 100), bool)
    nuevo[10:30, 30:50] = True
    nuevo[70:80, 70:80] = True
    pegado = _pegado_a(nuevo, base)
    assert pegado[20, 40] and not pegado[75, 75], 'solo sobrevive lo que toca al pelo de partida'
    pts = _puntos(base, 4)
    assert len(pts) == 4 and all(base[int(y), int(x)] for x, y in pts), 'los puntos caen dentro'
    # ojo contra párpado: un iris azul queda lejos del color de la piel; el párpado, cerca
    piel_ab = np.random.default_rng(1).normal([150, 150], 2, (300, 2)).astype(np.float32)
    lab = np.zeros((1, 2, 3), np.float32)
    lab[0, 0, 1:], lab[0, 1, 1:] = (150, 151), (120, 100)
    dist = _mahalanobis_ab(lab, piel_ab)[0]
    assert dist[0] < 3 < dist[1], f'párpado cerca y iris lejos de la piel: {dist}'
    # borde por trazo: una línea dibujada separa pelo (arriba) de piel (abajo) aunque la franja
    # dudosa la cruce en diagonal; sin la línea el corte sería una recta a media altura
    dud = np.zeros((60, 60), bool)
    dud[10:50] = True
    lin = np.zeros((60, 60), bool)
    for x in range(60):
        lin[20 + x // 3, x] = True                 # contorno de mechón en diagonal
    sp, sk = np.zeros((60, 60), bool), np.zeros((60, 60), bool)
    sp[:10], sk[50:] = True, True
    pl = _borde_por_trazo(sp, sk, dud & ~lin, lin)
    assert pl[15, 5] and pl[25, 50] and not pl[30, 5] and not pl[45, 50], 'el borde sigue la línea'
    # fondo vivo: el agua abajo y con texto de agua; las plantas, compactas; el cielo y las motas sueltas, fuera
    z = lambda y0, y1: np.pad(np.ones((y1 - y0, 40), bool), ((y0, 100 - y1), (0, 60)))
    nota = lambda t, v: [v if x == t else (1 - v) / 26 for g in FONDO_TEXTOS.values() for x in g]
    mar, flor, cielo = 'the sea or ocean waves', 'flowers', 'the sky'
    casos = [({'agua'}, .5, z(80, 95)), ({'agua'}, .5, z(5, 20)), ({'agua'}, .5, z(80, 95)), ({'mecer'}, .5, z(60, 70)), ({'mecer'}, .1, z(60, 70)), ({'mecer'}, .5, z(60, 70))]
    nada = nota(cielo, .6)
    q = _elegir_fondo(casos, [nota(mar, .6), nota(mar, .6), nada, nota(flor, .9), nota(flor, .9), nota(flor, .6)], [nada] * 6)
    assert (len(q['agua']), len(q['mecer'])) == (1, 1), 'fondo vivo: solo lo que confirma CLIP'
    assert len(_elegir_fondo(casos[2:3], [nada], [nota(mar, .8)])['agua']) == 1, 'la calle mojada se reconoce por su entorno'
    # colgantes: al aire se balancea y en un estante no
    bola = cv2.circle(np.zeros((300, 300), np.uint8), (150, 150), 20, 1, -1) > 0
    estante = np.zeros((300, 300), bool)
    estante[174:178] = True
    assert _al_aire(np.zeros((300, 300), bool), bola) and not _al_aire(estante, bola), 'colgado o apoyado'
    hueca = bola.copy()
    hueca[148:152, 148:152] = False
    llena, raiz = _farolillo(hueca)
    assert llena[150, 150] and llena.sum() > bola.sum() and abs(raiz[0] - 0.5) < 0.01 and abs(raiz[1] - 130 / 300) < 0.01, 'se recorta entero y cuelga de arriba'
    # sombrero: la punta caída de arriba, no el ala de abajo; sin punta, nada
    gorro, liso = np.zeros((300, 300), np.uint8), np.zeros((300, 300, 3), np.uint8)
    cv2.rectangle(gorro, (20, 235), (280, 250), 1, -1)
    cv2.rectangle(gorro, (100, 120), (200, 240), 1, -1)
    assert _punta_sombrero(liso, gorro > 0, gorro > 0) is None, 'el ala no es una punta'
    cv2.line(gorro, (105, 125), (30, 125), 1, 12)
    pt = _punta_sombrero(liso, gorro > 0, gorro > 0)
    assert _punta_sombrero(liso, gorro > 0, np.ones((300, 300), bool)) is None, 'apoyada en el pelo no se mece'
    cortado = np.zeros((300, 300), bool)
    cortado[0:120, 100:200] = True
    assert _punta_sombrero(liso, cortado, cortado) is None, 'un sombrero cortado por arriba no tiene punta'
    assert pt is not None and pt[125, 30] > 0.7 and pt[180, 150] < 0.05 and pt[245, 30] < 0.05, 'la punta se mece, la copa no'
    pa = np.zeros((300, 300), bool); pa[:, 145:151] = True; cu = np.zeros((300, 300), bool); cu[100:200, 100:200] = True   # palo con medio cuerpo pegado
    so = _solo_el_palo(pa | cu, cu)
    assert so[pa].all() and so.sum() < 1.6 * pa.sum() and (_solo_el_palo(cu | pa[::-1], cu | pa) == (cu | pa)).all()
    print('ok: filtros de accesorios, caras, crecimiento del pelo, ojo contra párpado y borde por trazo')


if __name__ == '__main__':
    demo()
