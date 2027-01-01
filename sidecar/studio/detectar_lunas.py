# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Detectar lunas con transformada de Hough + medir anclas clave
"""
import cv2
import numpy as np
from PIL import Image
from pathlib import Path

from studio.personajes import detectar_personajes

# WHY: Hough sobre el 4K completo tardaba 49 min (crece con área × radio) y aun así devolvía ~2000
# "círculos" de los que se tomaban los 4 primeros: lunas sobre ropa, caras y edificios. Ahora Hough
# solo propone, a 1024 px, y se acepta un candidato si es un disco brillante que supera a su borde
# exterior en casi todo el contorno. Encuentra las fases lunares de Columbina y descarta las
# figuras; todavía se le escapan lunas tapadas por el personaje (su borde no es un círculo entero).
LADO_LUNAS = 1024
_ANGULOS = np.linspace(0, 2 * np.pi, 48, endpoint=False)


def _lunas_verificadas(img, maximo=4):
    """Lunas como (cx, cy, r) en píxeles de `img`."""
    h, w = img.shape[:2]
    s = min(1.0, LADO_LUNAS / max(w, h))
    peq = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    brillo = cv2.GaussianBlur(cv2.cvtColor(peq, cv2.COLOR_BGR2HSV)[:, :, 2], (5, 5), 0).astype(np.float32)
    ph, pw = brillo.shape
    circulos = cv2.HoughCircles(cv2.medianBlur(cv2.cvtColor(peq, cv2.COLOR_BGR2GRAY), 5), cv2.HOUGH_GRADIENT,
                                dp=1.2, minDist=6, param1=100, param2=25, minRadius=4, maxRadius=min(pw, ph) // 3)
    if circulos is None:
        return []
    candidatas = []
    for cx, cy, r in circulos[0]:
        def anillo(k):
            xs = np.clip((cx + k * r * np.cos(_ANGULOS)).astype(int), 0, pw - 1)
            ys = np.clip((cy + k * r * np.sin(_ANGULOS)).astype(int), 0, ph - 1)
            return brillo[ys, xs]
        dentro, fuera = anillo(0.75), anillo(1.25)
        cubre = np.mean(dentro - fuera > 25)
        centro = brillo[int(np.clip(cy, 0, ph - 1)), int(np.clip(cx, 0, pw - 1))]
        if cubre >= 0.8 and dentro.mean() > 150 and centro > 140:
            candidatas.append((cubre * (dentro.mean() - fuera.mean()), cx, cy, r))
    candidatas.sort(reverse=True)
    elegidas = []
    for _, cx, cy, r in candidatas:
        # un centro dentro de otra luna ya elegida es la misma luna
        if all(np.hypot(cx - x, cy - y) > max(r, rr) * 0.6 for x, y, rr in elegidas):
            elegidas.append((cx, cy, r))
        if len(elegidas) == maximo:
            break
    return [(int(round(cx / s)), int(round(cy / s)), int(round(r / s))) for cx, cy, r in elegidas]

def _sobre_figura(alpha, cx, cy, r):
    """¿Más de medio disco cae sobre la figura recortada? Entonces es una cara o una manga clara, no una luna.
    WHY (26-12-2026): en «images-1» tres de las cuatro lunas eran la cara, el hombro y la máscara. En 26 fondos, casi todas dan 0 o 1."""
    disco = np.zeros(alpha.shape, np.uint8)
    cv2.circle(disco, (cx, cy), max(1, r), 1, -1)
    return bool((alpha[disco > 0] > 127).mean() > 0.5)


def detectar_lunas(imagen_original, cuerpo_path, salida_dir, models_dir=None):
    salida_dir = Path(salida_dir)
    img = cv2.imread(str(imagen_original))
    if img is None:
        raise ValueError(f"No se pudo cargar {imagen_original}")
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape[:2]

    cuerpo = cv2.imread(str(cuerpo_path), cv2.IMREAD_UNCHANGED)
    alpha = cuerpo[:, :, 3] if cuerpo is not None and cuerpo.ndim == 3 and cuerpo.shape[2] == 4 else None
    lunas = []
    for (cx, cy, r) in _lunas_verificadas(img):
        if alpha is not None and alpha.shape == (h, w) and _sobre_figura(alpha, cx, cy, r):
            print(f"   Descartada: luna en ({cx}, {cy}) r={r} (está sobre la figura)")
            continue
        # Normalizar a 0-1
        lunas.append({
            'x': cx / w,
            'y': cy / h,
            'r': r / max(w, h),
            'intensidad': 1.0
        })
        print(f"   Luna detectada: ({cx}, {cy}) r={r} -> norm=({cx/w:.3f}, {cy/h:.3f}, {r/max(w,h):.3f})")

    # --- Cada cosa por separado: personajes, mascotas y objetos ---
    # WHY: el recorte solo dice qué es primer plano. Con instancias, la mascota que Furina lleva
    # en brazos deja de estar pegada a ella y cada cosa puede recibir su propio efecto.
    instancias, mascaras_inst = [], []
    try:
        from studio.download_models import ensure_model
        from studio.instancias import detectar_instancias
        dir_inst = salida_dir / 'instancias'
        dir_inst.mkdir(parents=True, exist_ok=True)
        for d in detectar_instancias(img, ensure_model('instancias-anime.onnx', models_dir)):
            cv2.imwrite(str(dir_inst / f"{d['id']}.png"), d['mascara'])
            mascaras_inst.append(d['mascara'])
            x0, y0, x1, y1 = d['caja']
            instancias.append({'id': d['id'], 'mascara': f"instancias/{d['id']}.png",
                               'confianza': round(d['confianza'], 3),
                               'bbox': [float(x0) / w, float(y0) / h,
                                        float(x1 - x0) / w, float(y1 - y0) / h]})
        print(f"   {len(instancias)} cosa(s) separada(s)")
    except Exception as e:
        # WHY: sin instancias el pipeline sigue con el recorte entero, como antes.
        instancias, mascaras_inst = [], []     # si falló a medias, una lista parcial descartaría personajes
        print(f"   Sin instancias: {type(e).__name__}: {e}")

    # --- Personajes y sus anclas ---
    # WHY: esto eran cuatro literales copiados del arte de Columbina (incluida una `joya` que
    # solo existe ahí). Ahora sale de la figura recortada y hay un juego de anclas por personaje.
    personajes = []
    if alpha is not None:
        leer = lambda n, canal=None: (
            cv2.imread(str(salida_dir / n), cv2.IMREAD_UNCHANGED) if (salida_dir / n).exists() else None)
        mascaras_png = leer('mascaras.png')
        pelo = mascaras_png[:, :, 2] if mascaras_png is not None else np.zeros(gray.shape, np.uint8)
        plano = lambda m: (m[:, :, 0] if m is not None and m.ndim == 3 else m)
        piel = plano(leer('piel_mascara.png'))
        ropa = plano(leer('ropa_mascara.png'))
        vacia = np.zeros(gray.shape, np.uint8)
        from studio.accesorios import leer_caras
        personajes = detectar_personajes(alpha, pelo,
                                         piel if piel is not None else vacia,
                                         ropa if ropa is not None else vacia,
                                         caras=leer_caras(salida_dir), instancias=mascaras_inst,
                                         nucas=leer_caras(salida_dir, 'nucas.json'))
        print(f"   {len(personajes)} personaje(s) detectado(s)")

    # WHY: los consumidores de escena v17 esperan un único juego de anclas; se les da el del
    # personaje más grande, y `personajes` lleva el detalle de todos.
    anclas = personajes[0]['anclas'] if personajes else {}

    # Guardar visualización
    vis = img.copy()
    for luna in lunas:
        cx = int(luna['x'] * w)
        cy = int(luna['y'] * h)
        r = int(luna['r'] * max(w, h))
        cv2.circle(vis, (cx, cy), r, (0, 255, 255), 2)
    for p in personajes:
        bx, by, bw, bh = p['bbox']
        cv2.rectangle(vis, (int(bx*w), int(by*h)), (int((bx+bw)*w), int((by+bh)*h)), (0, 200, 255), 2)
        cv2.putText(vis, p['id'], (int(bx*w)+4, int(by*h)+18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0,200,255), 1)
        for name, (x, y) in p['anclas'].items():
            cv2.circle(vis, (int(x*w), int(y*h)), 6, (255, 0, 255), -1)
            cv2.putText(vis, name, (int(x*w)+8, int(y*h)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255,0,255), 1)
    # WHY: previews/ lo crea generar_escena, que corre después; sin esto imwrite fallaba callado.
    (salida_dir / 'previews').mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(salida_dir / 'previews' / 'lunas_anclas.png'), vis)

    return lunas, anclas, personajes, instancias