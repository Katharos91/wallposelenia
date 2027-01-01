# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Separar fondo y figura con inpaint
"""
import cv2
import numpy as np
from PIL import Image
from pathlib import Path

def endurecer_alpha(alpha, borde=15, dentro=60):
    """Opaco por dentro y suave solo en el borde de la silueta.

    WHY: el alpha matting deja medios tonos también en el interior de zonas grandes y planas
    (la sombrilla crema de Navia: dos tercios de los píxeles semitransparentes no están en el
    borde). Al componer la figura sobre el fondo relleno, esas zonas dejan ver el emborronado
    del inpaint. Los mechones y el antialias del contorno viven en los primeros píxeles del
    borde, así que ahí se respeta el alfa original.
    """
    base = (alpha > dentro).astype(np.uint8)
    # WHY: el fondo son las componentes vacías que TOCAN el borde del lienzo, no la esquina
    # (0,0): en esta lámina la esquina cae dentro de la figura y endurecía el fondo entero.
    n, etiquetas = cv2.connectedComponents((1 - base).astype(np.uint8), connectivity=4)
    del_borde = set(np.unique(np.concatenate([
        etiquetas[0], etiquetas[-1], etiquetas[:, 0], etiquetas[:, -1]]))) - {0}
    interior = (~np.isin(etiquetas, list(del_borde))).astype(np.uint8)
    lejos_del_borde = cv2.distanceTransform(interior, cv2.DIST_L2, 3) > borde
    duro = alpha.copy()
    duro[lejos_del_borde] = 255
    return duro


def soltar_tenue(alpha):
    """Fuera de la figura lo que el recorte dejó a medias (alfa <= 127) en una zona ancha: es fondo.

    WHY (24-12-2026): en láminas cargadas el recorte cogía a medias edificios y postes junto a la figura; se borraban de fondo_sin
    y la figura los pintaba casi transparentes: en un puente nevado desapareció una pagoda. El antialias y los mechones son finos
    y no pasan la apertura. Un velo tenue de verdad se queda pintado en el fondo: se ve igual, pero quieto.
    """
    k = max(5, round(0.006 * max(alpha.shape))) | 1
    tenue = ((alpha > 0) & (alpha <= 127)).astype(np.uint8)
    ancha = cv2.morphologyEx(tenue, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    suelta = alpha.copy()
    suelta[(cv2.dilate(ancha, np.ones((k, k), np.uint8)) > 0) & (tenue > 0)] = 0
    return suelta


FONDO_PLANO = 6.0


def separar_fondo(imagen_original, alpha_path, salida_dir):
    salida_dir = Path(salida_dir)
    img = cv2.imread(str(imagen_original))
    alpha = cv2.imread(str(alpha_path), cv2.IMREAD_GRAYSCALE)

    if img is None or alpha is None:
        raise ValueError("No se pudo cargar imagen o alpha")

    h, w = img.shape[:2]
    alpha = cv2.resize(alpha, (w, h))
    # WHY: ver endurecer_alpha. Las zonas planas y grandes quedaban a medio transparente (el 6.75%
    # del lienzo en la lámina de Navia) y dejaban ver el relleno emborronado del fondo.
    alpha = soltar_tenue(endurecer_alpha(alpha))

    # Máscara binaria de la figura
    _, mascara = cv2.threshold(alpha, 127, 255, cv2.THRESH_BINARY)

    # Relleno dentro de la silueta para fondo_sin: LaMa si está (studio/rellenar.py), si no Telea.
    # WHY el hueco incluye el borde semitransparente (alfa > 20) y se ensancha ~0.6 % del lado: el
    # antialias del contorno y los mechones finos traen colores de la figura; con el hueco justo
    # (alfa > 127 y 5 px) asomaban el contorno del pelo y el bajo del abrigo en la lámina de nieve.
    # Un hueco mayor no se nota: LaMa lo rellena y solo se ve lo que destapa el paralaje.
    hueco = cv2.dilate((alpha > 20).astype(np.uint8), np.ones((3, 3), np.uint8),
                       iterations=max(3, round(0.006 * max(h, w)))) > 0
    # WHY (26-09): en una lámina de fondo LISO (retrato sobre blanco), LaMa se inventaba manchas grises con la
    # forma de la figura, y al moverse la cabeza (coreografía) asomaban. Si lo que se ve del fondo es plano,
    # el hueco se rellena con su color. FONDO_PLANO: desviación por canal (0-255) del fondo visible.
    fuera = img[~hueco]
    plano = fuera.size > 0 and float(fuera.std(axis=0).max()) < FONDO_PLANO
    relleno = None
    if plano:
        relleno = np.empty_like(img)
        relleno[:] = np.median(fuera, axis=0).astype(np.uint8)
        print("   Fondo liso: relleno con su color")
    else:
        try:
            from studio.rellenar import rellenar
            relleno = rellenar(img, hueco)
        except Exception as e:   # el relleno de siempre antes que no tener fondo
            print(f"   LaMa no disponible ({type(e).__name__}: {e}); relleno con Telea")
            relleno = None
    if plano:
        (salida_dir / 'relleno_lama.txt').write_text('liso', encoding='utf-8')   # limpio: admite el paralaje doble
    elif relleno is not None:
        print("   Fondo rellenado con LaMa")
        # generar_escena lo lee: con un relleno limpio la escena admite el doble de paralaje
        (salida_dir / 'relleno_lama.txt').write_text('LaMa', encoding='utf-8')
    else:
        # WHY: con imágenes grandes el inpaint a resolución completa tarda minutos; se rellena a menor
        # resolución y ese relleno solo se usa dentro de la silueta (el resto conserva la nitidez).
        escala = min(1.0, 1024 / w)
        peq = cv2.resize(img, (round(w * escala), round(h * escala)), interpolation=cv2.INTER_AREA)
        mascara_peq = cv2.resize(mascara, (peq.shape[1], peq.shape[0]), interpolation=cv2.INTER_NEAREST)
        mascara_peq = cv2.dilate(mascara_peq, np.ones((5, 5), np.uint8))
        relleno = cv2.resize(cv2.inpaint(peq, mascara_peq, 3, cv2.INPAINT_TELEA), (w, h), interpolation=cv2.INTER_CUBIC)
    # WHY el hueco y no la máscara (26-09): fundiendo con la máscara (alfa > 127 + 4 px) quedaba en fondo_sin la
    # línea del contorno de la figura (el antialias entre alfa 20 y 127), un fantasma que asomaba al moverse.
    borde = cv2.GaussianBlur(hueco.astype(np.float32), (0, 0), 3)[..., None]
    fondo_sin = (img.astype(np.float32) * (1 - borde) + relleno.astype(np.float32) * borde).astype(np.uint8)
    cv2.imwrite(str(salida_dir / 'fondo_sin.jpg'), fondo_sin, [cv2.IMWRITE_JPEG_QUALITY, 95])
    print(f"   fondo_sin.jpg guardado")

    # Cuerpo con alpha (RGBA)
    cuerpo_rgba = cv2.cvtColor(img, cv2.COLOR_BGR2BGRA)
    cuerpo_rgba[:, :, 3] = alpha
    cv2.imwrite(str(salida_dir / 'cuerpo_rgba.png'), cuerpo_rgba)
    print(f"   cuerpo_rgba.png guardado")

    return salida_dir / 'fondo_sin.jpg', salida_dir / 'cuerpo_rgba.png'


def demo():
    a = np.zeros((400, 1000), np.uint8)
    a[100:300, 100:300] = 255          # figura
    a[100:300, 300:303] = 90           # su antialias
    a[50:350, 500:700] = 90            # un edificio cogido a medias
    a[200:203, 303:480] = 90           # un mechón fino
    b = soltar_tenue(a)
    assert not b[50:350, 500:700].any() and (b[:, :490] == a[:, :490]).all()
    print('ok: lo ancho y tenue vuelve al fondo; borde y mechones se quedan')


if __name__ == '__main__':
    demo()
