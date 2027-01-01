# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Quita de la máscara de piel las telas del mismo tono (sombrillas, capas, vestidos crema).

El modelo de partes decide por argmax entre tres sigmoides y no tiene ninguna clase para
accesorios, así que una tela pintada con el tono de la piel se va entera a "piel". Medido en
banco/mi-fondo-5 (Navia): el 83% de toda la piel detectada era la sombrilla crema — 1.08M px en
un solo componente — mientras la cara de verdad era el 1%.

WHY no basta el color: la sombrilla y la cara de esa lámina son el MISMO tono (H 14/S 118/V 234
contra H 12/S 140/V 228). Un filtro de color las da por iguales. Lo que sí las separa es la
textura por sub-rejilla: la cara lleva ojos, nariz y pestañas, y la tela es una extensión lisa
(trazo por parche 0.060 contra 0.027; desviación local 7.2 contra 4.2).

WHY tres condiciones y no solo la textura: un brazo o una pierna desnudos también son lisos, y
un umbral de textura a secas se los come. Solo se degrada un componente de piel que además
(a) no toca la cara y (b) es grande para ser una parte del cuerpo suelta. Con eso una mano o un
muslo se salvan aunque sean lisos, porque son chicos o cuelgan de la cadena de la figura.

La referencia es siempre la cara de ESTA lámina (personajes._buscar_cara), no un umbral fijo:
cada ilustración tiene su paleta y su nivel de detalle.

WHY se parte la piel por el TRAZO del dibujo antes de decidir (idea del usuario, 2026-09-22): en
mi-fondo-5 la sombrilla crema, el hombro, el cuello y la cara salían del modelo como UN solo trozo
de piel, del mismo tono, y la regla de "no tocar el trozo de la cara" protegía la sombrilla entera
(o, con la cara equivocada, se llevaba la cara a ropa). El color no los separa; el contorno que el
artista dibujó entre ellos sí. Con las líneas engordadas 1 px la sombrilla queda en su trozo (13%
de la figura), aparte del hombro (3%) y de la mano con el bastón (2%). Se usa el black-hat de la
luminancia, no Canny: marca la línea oscura una vez, no sus dos bordes, y no depende del brillo
absoluto (sirve igual para trazo negro que para trazo marrón sobre piel).

Lo degradado pasa a `ropa`, no a fondo: una sombrilla o una capa siguen siendo parte de la
figura y el shader las anima como tela, que es lo correcto.
"""
import os

import cv2
import numpy as np

PARCHE = 16           # lado de la sub-rejilla, igual que refinar_cuello
MIN_FRACCION = 0.04   # un componente de piel por debajo de esto es una mano, un pie: no se toca
MARGEN_TEXTURA = 0.55 # se degrada si su detalle no llega ni a esta fracción del de la cara
MIN_CARA = 400        # píxeles mínimos de cara para fiarse del perfil
# Trazo: se mide con la lámina reducida a TRAZO_LADO de lado, para que "una línea" sea del mismo
# grosor en píxeles en cualquier resolución. Medido en mi-fondo-5 (4000x2000).
TRAZO_LADO = 2048
TRAZO_GROSOR = 9      # líneas de hasta este grosor (px, a TRAZO_LADO)
TRAZO_CONTRASTE = 14  # niveles de L que la línea debe ser más oscura que su entorno


def _textura(img_rgb, parche=PARCHE):
    """(trazo por parche, desviación local de color). Lo que distingue una cara de una tela lisa."""
    gris = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2GRAY)
    trazo = (cv2.Canny(cv2.GaussianBlur(gris, (3, 3), 0), 60, 160) > 0).astype(np.float32)
    denso = cv2.boxFilter(trazo, -1, (parche, parche), normalize=True)

    lab = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    mu = cv2.boxFilter(lab, -1, (parche, parche))
    var = cv2.boxFilter(lab * lab, -1, (parche, parche)) - mu * mu
    desv = np.sqrt(np.clip(var, 0, None)).mean(axis=2)
    return denso, desv


_SES_TRAZO = {}


def _trazo_red(img_rgb, onnx, lado=1280, umbral=0.35):
    """Prueba del 09-12-2026, solo con FLOR_TRAZO_RED=<lineas.onnx>: la red de líneas C (training\\kaggle_lineas,
    entrenada a 1280 px de lado) en vez del black-hat. Mismo contrato: bool engordado 1 px, al tamaño de img_rgb."""
    import onnxruntime as ort
    if onnx not in _SES_TRAZO:
        _SES_TRAZO[onnx] = ort.InferenceSession(onnx, providers=[
            p for p in ('CUDAExecutionProvider', 'CPUExecutionProvider') if p in ort.get_available_providers()])
    h, w = img_rgb.shape[:2]
    s = lado / max(h, w)
    peq = cv2.resize(img_rgb, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR)
    ph, pw = peq.shape[:2]; H, W = -(-ph // 16) * 16, -(-pw // 16) * 16
    x = np.pad(peq.astype(np.float32) / 255, ((0, H - ph), (0, W - pw), (0, 0)), mode='reflect').transpose(2, 0, 1)[None]
    lineas = (_SES_TRAZO[onnx].run(None, {'imagen': x})[0][0, 0, :ph, :pw] > umbral).astype(np.uint8)
    lineas = cv2.dilate(lineas, np.ones((3, 3), np.uint8))
    return cv2.resize(lineas, (w, h), interpolation=cv2.INTER_NEAREST) > 0


def trazo_del_dibujo(img_rgb, lado=TRAZO_LADO, grosor=TRAZO_GROSOR, contraste=TRAZO_CONTRASTE):
    """Máscara bool de las líneas del dibujo (lo que es más oscuro que su entorno inmediato),
    engordadas 1 px para cerrar los huecos de un trazo pictórico, al tamaño de img_rgb."""
    if os.environ.get('FLOR_TRAZO_RED'):
        return _trazo_red(img_rgb, os.environ['FLOR_TRAZO_RED'])
    h, w = img_rgb.shape[:2]
    s = min(1.0, lado / max(h, w))
    peq = cv2.resize(img_rgb, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA)
    L = cv2.cvtColor(peq, cv2.COLOR_RGB2LAB)[:, :, 0]
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (grosor, grosor))
    lineas = (cv2.morphologyEx(L, cv2.MORPH_BLACKHAT, k) > contraste).astype(np.uint8)
    lineas = cv2.dilate(lineas, np.ones((3, 3), np.uint8))
    return cv2.resize(lineas, (w, h), interpolation=cv2.INTER_NEAREST) > 0


def _cara_completa(cara, forma):
    """Acepta lo que devuelve personajes._buscar_cara —(x, y, ancho, alto, máscara recortada a su
    caja)— o una máscara ya del tamaño de la lámina, y devuelve siempre la del tamaño completo."""
    if cara is None:
        return None
    if isinstance(cara, tuple):
        x, y, bw, bh, sub = cara
        completa = np.zeros(forma, bool)
        completa[y:y + bh, x:x + bw] = sub
        return completa
    return np.asarray(cara) > 0


def refinar_piel(img_rgb, figura, piel, ropa, cara_mask,
                 min_fraccion=MIN_FRACCION, margen=MARGEN_TEXTURA):
    """Devuelve (piel, ropa, píxeles degradados). `cara_mask` viene de personajes._buscar_cara."""
    cara = _cara_completa(cara_mask, piel.shape[:2])
    if cara is None or int(np.count_nonzero(cara)) < MIN_CARA:
        return piel, ropa, 0
    area_figura = int(np.count_nonzero(figura))
    if area_figura <= 0:
        return piel, ropa, 0

    denso, desv = _textura(img_rgb)
    # Perfil de detalle de la cara de esta lámina. Mediana y no media: los brillos especulares
    # y el borde del pelo meten valores extremos que corren la media.
    cara_denso = float(np.median(denso[cara]))
    cara_desv = float(np.median(desv[cara]))
    # WHY no se abandona si la densidad de trazo de la cara es 0: en una cara pictórica (Navia, a
    # 4000 px) Canny no marca casi nada en parches de 16 px y la mediana sale 0; antes eso cortaba
    # aquí y la sombrilla nunca se degradaba. Sin esa medida decide solo la desviación de color,
    # que sí separa (cara 4.72 contra sombrilla 1.33).
    if cara_desv <= 0:
        return piel, ropa, 0

    # WHY conectividad 4: con 8 la piel se colaba en diagonal por las esquinas del trazo.
    trazo = trazo_del_dibujo(img_rgb)
    n, etiquetas, est, _ = cv2.connectedComponentsWithStats(((piel > 127) & ~trazo).astype(np.uint8), 4)
    if n <= 1:
        return piel, ropa, 0
    ids_cara = set(np.unique(etiquetas[cara])) - {0}

    degradar = np.zeros_like(piel, dtype=bool)
    for c in range(1, n):
        if c in ids_cara:
            continue                                    # nunca tocar el trozo que ES la cara
        area = est[c, cv2.CC_STAT_AREA]
        if area < min_fraccion * area_figura:
            continue                                    # mano, pie, oreja: demasiado chico, se deja
        comp = etiquetas == c
        if ((cara_denso <= 0 or np.median(denso[comp]) < margen * cara_denso)
                and np.median(desv[comp]) < margen * cara_desv):
            degradar |= comp

    # las líneas que bordean lo degradado se van con ello: si no, la sombrilla quedaba en ropa
    # con su dibujo interior todavía marcado como piel. Alcance = una línea engordada (~4 px a
    # TRAZO_LADO), pasado a los píxeles de esta lámina.
    if degradar.any():
        r = int(np.ceil(4 / min(1.0, TRAZO_LADO / max(piel.shape[:2]))))
        cerca = cv2.dilate(degradar.astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0
        degradar |= cerca & (piel > 127) & trazo
    degradados = int(np.count_nonzero(degradar))
    if degradados:
        piel = piel.copy()
        ropa = ropa.copy()
        piel[degradar] = 0
        ropa[degradar] = 255
    return piel, ropa, degradados


def demo():
    """Una tela lisa grande del color de la piel se degrada; la cara y una mano chica se quedan."""
    img = np.full((400, 400, 3), (60, 60, 70), np.uint8)          # fondo
    piel = np.zeros((400, 400), np.uint8)
    ropa = np.zeros((400, 400), np.uint8)
    figura = np.zeros((400, 400), bool)

    # cara: tono piel CON detalle (ojos y boca)
    img[20:90, 160:240] = (235, 190, 170)
    cv2.circle(img, (180, 50), 6, (20, 20, 30), -1)
    cv2.circle(img, (220, 50), 6, (20, 20, 30), -1)
    cv2.line(img, (185, 75), (215, 75), (30, 20, 20), 3)
    for x in range(160, 240, 5):                                   # pestañas / trazo fino
        cv2.line(img, (x, 30), (x + 2, 38), (25, 25, 35), 1)
    piel[20:90, 160:240] = 255
    cara = np.zeros((400, 400), np.uint8)
    cara[20:90, 160:240] = 255

    # tela grande y lisa del MISMO tono que la piel: es lo que hay que degradar
    img[150:380, 40:360] = (235, 190, 170)
    piel[150:380, 40:360] = 255

    # mano: mismo tono, lisa, pero chica -> debe sobrevivir por tamaño
    img[110:140, 330:370] = (235, 190, 170)
    piel[110:140, 330:370] = 255

    figura[:] = piel > 0
    piel2, ropa2, n = refinar_piel(img, figura, piel, ropa, cara)

    assert n > 50000, f'la tela lisa debía degradarse, degradó {n}'
    assert piel2[60, 200] == 255, 'la cara debe seguir siendo piel'
    assert piel2[250, 200] == 0, 'la tela lisa ya no debe ser piel'
    assert ropa2[250, 200] == 255, 'la tela lisa debe pasar a ropa'
    assert piel2[125, 350] == 255, 'la mano chica debe sobrevivir'
    # Varias caras en una máscara del tamaño de la lámina (así la pasa mascaras.py): la tela que
    # toca a CUALQUIERA de ellas se protege, no solo la que toca a la primera.
    dos = cara > 0
    dos[150:170, 40:80] = True           # segunda cara, pegada a la tela en el mismo trozo
    _, _, n2 = refinar_piel(img, figura, piel, ropa, dos)
    assert n2 == 0, f'la tela pegada a la segunda cara no debía degradarse, degradó {n2}'
    # Tela del MISMO tono pegada a la cara, separada solo por el contorno dibujado: sin partir por
    # el trazo formaba un trozo con la cara y se protegía entera (la sombrilla de Navia).
    img3, piel3 = img.copy(), piel.copy()
    img3[90:150, 160:240] = (235, 190, 170)
    piel3[90:150, 160:240] = 255
    cv2.line(img3, (160, 92), (239, 92), (30, 20, 20), 3)
    fig3 = piel3 > 0
    piel3b, _, n3 = refinar_piel(img3, fig3, piel3, ropa, cara)
    assert piel3b[60, 200] == 255, 'la cara debe seguir siendo piel'
    assert piel3b[250, 200] == 0 and piel3b[120, 200] == 0, 'la tela tras el contorno debía pasar a ropa'
    assert piel3b[92, 200] == 0, 'la línea que la bordea se va con ella'
    print(f'ok: {n} px de tela a ropa, cara y mano intactas; la segunda cara protege; '
          f'el contorno separa la tela pegada a la cara ({n3} px)')


if __name__ == '__main__':
    demo()
