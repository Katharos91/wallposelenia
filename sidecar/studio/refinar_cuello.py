# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Refinado de la frontera pelo/cuello (fases 2-5 de las especificaciones).

El modelo de partes decide cada píxel por argmax a 512x512, así que en el cuello y los hombros
reclama como "pelo" zonas de piel lisa que quedan bajo la melena. Al animar, esa piel viaja con el
mechón y el cuello se deforma.

Aquí no se toca el modelo: se revisa solo la franja donde pelo y piel se tocan y se devuelve a piel
lo que tiene color de piel y no tiene trazo. La piel en estilo anime es un degradado suave; un mechón
siempre trae líneas de tinta de alto contraste que lo delimitan.

Medida para no pasarse: solo cambia píxeles que hoy son pelo, dentro de la franja de contacto, y la
decisión es por parche (16x16) más color por píxel, de modo que un parche con trazo se queda entero
como pelo aunque algún píxel suelto tenga color de piel.
"""
import cv2
import numpy as np

PARCHE = 16          # lado del parche de la sub-rejilla, en píxeles de la imagen original
BORDE_MAX = 0.06     # fracción de píxeles con trazo (Canny) que un parche de piel puede tener
RADIO_CONTACTO = 24  # ancho de la franja pelo-piel que se revisa, en píxeles
MIN_PIEL = 500       # píxeles de piel mínimos para fiarse del muestreo de color


def _perfil_piel(hsv, piel):
    """Color típico de la piel (H, S, V medianos y su dispersión) desde la zona más segura.

    WHY: se erosiona la máscara antes de muestrear para no tomar el borde, donde el color ya está
    mezclado con el pelo o la ropa y el perfil saldría corrido hacia el tono del vecino.
    """
    nucleo = cv2.erode(piel, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    if int(np.count_nonzero(nucleo)) < MIN_PIEL:
        nucleo = piel
    muestras = hsv[nucleo > 0]
    if len(muestras) < MIN_PIEL:
        return None
    h, s, v = (muestras[:, i].astype(np.float32) for i in range(3))
    # WHY: percentiles y no media±desviación; con brillos y sombras la cola larga infla el rango.
    return {
        'h': float(np.median(h)), 'dh': max(6.0, float(np.percentile(h, 90) - np.percentile(h, 10))),
        's': float(np.median(s)), 'ds': max(30.0, float(np.percentile(s, 90) - np.percentile(s, 10))),
        'v': float(np.median(v)), 'dv': max(40.0, float(np.percentile(v, 90) - np.percentile(v, 10))),
    }


def _es_color_piel(hsv, perfil):
    h = hsv[:, :, 0].astype(np.float32)
    # el tono es circular (0 y 180 son vecinos en OpenCV)
    dh = np.minimum(np.abs(h - perfil['h']), 180 - np.abs(h - perfil['h']))
    ds = np.abs(hsv[:, :, 1].astype(np.float32) - perfil['s'])
    dv = np.abs(hsv[:, :, 2].astype(np.float32) - perfil['v'])
    return (dh <= perfil['dh']) & (ds <= perfil['ds']) & (dv <= perfil['dv'])


def refinar_cuello(img_rgb, piel, pelo, parche=PARCHE, borde_max=BORDE_MAX, radio=RADIO_CONTACTO):
    """Devuelve (piel, pelo) corregidas y cuántos píxeles cambiaron de pelo a piel."""
    if not np.any(piel) or not np.any(pelo):
        return piel, pelo, 0

    # Fase 2: franja de conflicto = donde el pelo y la piel se tocan (tras el argmax no se solapan)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radio * 2 + 1, radio * 2 + 1))
    conflicto = (cv2.dilate(pelo, k) > 0) & (cv2.dilate(piel, k) > 0)
    if not np.any(conflicto):
        return piel, pelo, 0
    ys, xs = np.where(conflicto)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1

    sub = img_rgb[y0:y1, x0:x1]
    hsv = cv2.cvtColor(sub, cv2.COLOR_RGB2HSV)

    # Fase 3: perfil de color de la piel, muestreado de esta misma ilustración
    perfil = _perfil_piel(cv2.cvtColor(img_rgb, cv2.COLOR_RGB2HSV), piel)
    if perfil is None:
        return piel, pelo, 0

    # Fase 4: sub-rejilla. Trazo por parche = fracción de píxeles con borde fuerte (Canny).
    gris = cv2.cvtColor(sub, cv2.COLOR_RGB2GRAY)
    trazo = (cv2.Canny(cv2.GaussianBlur(gris, (3, 3), 0), 60, 160) > 0).astype(np.float32)
    denso = cv2.boxFilter(trazo, -1, (parche, parche), normalize=True)

    # Fase 5: pasa a piel lo que es color de piel, sin trazo alrededor y estaba marcado como pelo
    candidato = (pelo[y0:y1, x0:x1] > 0) & conflicto[y0:y1, x0:x1] & _es_color_piel(hsv, perfil) & (denso < borde_max)
    # WHY: un open pequeño quita píxeles sueltos; cambiar granos aislados solo pica la máscara.
    candidato = cv2.morphologyEx(candidato.astype(np.uint8) * 255, cv2.MORPH_OPEN,
                                 cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))) > 0
    cambiados = int(np.count_nonzero(candidato))
    if cambiados:
        piel = piel.copy()
        pelo = pelo.copy()
        piel[y0:y1, x0:x1][candidato] = 255
        pelo[y0:y1, x0:x1][candidato] = 0
    return piel, pelo, cambiados


def demo():
    """Comprobación: cuello liso mal marcado como pelo vuelve a piel; el pelo con trazo se queda."""
    img = np.zeros((200, 200, 3), np.uint8)
    img[:, :] = (235, 195, 170)                       # piel lisa en toda la imagen
    img[:60] = (60, 40, 30)                           # melena oscura arriba
    for x in range(0, 200, 6):                        # líneas de tinta dentro de la melena
        cv2.line(img, (x, 0), (x + 4, 60), (10, 10, 10), 1)

    piel = np.zeros((200, 200), np.uint8)
    piel[120:, :] = 255                               # piel reconocida solo en la parte baja
    pelo = np.zeros((200, 200), np.uint8)
    pelo[:120, :] = 255                               # el modelo reclama de más: 60 px de cuello liso

    piel2, pelo2, n = refinar_cuello(img, piel, pelo)
    assert n > 2000, f'debería recuperar el cuello liso, cambió {n}'
    assert piel2[100, 100] == 255, 'el cuello liso debe quedar como piel'
    assert pelo2[100, 100] == 0, 'el cuello liso ya no debe ser pelo'
    assert pelo2[30, 100] == 255, 'la melena con trazo debe seguir siendo pelo'
    assert piel2[30, 100] == 0, 'la melena no debe volverse piel'
    print(f'ok: {n} píxeles devueltos a piel, melena intacta')


if __name__ == '__main__':
    demo()
