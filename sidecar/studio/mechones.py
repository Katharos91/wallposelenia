# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Mechones de pelo con física propia.

WHY (2026-09-24, el usuario: "animaciones para los cabellos como cosas independientes que sean
detectables y animables de buena forma"): el pelo era UNA zona que ondeaba entera; un mechón suelto
se movía igual que la melena de detrás. Aquí se corta el pelo en mechones y cada uno lleva su raíz,
su punta y su largo; el motor (engine.js, tipo `mechones`) le da a cada uno un resorte amortiguado.

Detección: SAM automático mirando SOLO el pelo (el resto en gris, la misma idea del usuario que con
los accesorios). En el anime cada mechón va contorneado, y SAM corta por esos contornos. Se quedan
las máscaras alargadas (un mechón, no un brillo ni media melena) sin solaparse.
Salida: mechones.json (raíz, punta, largo por mechón, normalizados) y mechones_mapa.png:
R = índice + 1, G = posición a lo largo (0 raíz .. 1 punta), B = peso (borde suave).
"""
import json
from pathlib import Path

import cv2
import numpy as np

LADO = 1024                         # SAM trabaja a este lado mayor
AREA_MIN, AREA_MAX = 0.003, 0.25    # fracción del pelo: menos es un brillo; más, media melena
EJES_MIN = 2.2                      # largo/ancho mínimo: un mechón es alargado
SOLAPE_MAX = 0.3
MAX_MECHONES = 24                   # los arrays del shader (engine.js MAX_MECHONES)
ANCHO_MAPA = 1024                   # como las zonas del motor


def _raiz_y_punta(s, cabezas):
    """(raíz, punta) en px de la máscara `s`: los extremos de su eje mayor; la raíz, el más cerca de
    una cabeza (sin cabezas, el de arriba: el pelo cuelga)."""
    ys, xs = np.nonzero(s)
    pts = np.stack([xs, ys], 1).astype(float)
    c = pts.mean(0)
    eje = np.linalg.eigh(np.cov((pts - c).T))[1][:, 1]
    proy = (pts - c) @ eje
    a, b = pts[proy.argmin()], pts[proy.argmax()]
    if cabezas:
        cab = np.array(min(cabezas, key=lambda h: np.hypot(*(c - h))))
        return (a, b) if np.hypot(*(a - cab)) <= np.hypot(*(b - cab)) else (b, a)
    return (a, b) if a[1] <= b[1] else (b, a)


def _alargamiento(s):
    ys, xs = np.nonzero(s)
    ev = np.linalg.eigvalsh(np.cov(np.stack([xs, ys]).astype(float)))
    return float(np.sqrt(ev[1] / max(ev[0], 1e-6)))


def detectar(cuerpo_bgr, pelo, cabezas, sam_path, dispositivo='cuda'):
    """[{'mascara': bool (lámina entera), 'raiz', 'punta', 'largo'}] de los mechones del pelo."""
    from segment_anything import SamAutomaticMaskGenerator, sam_model_registry
    from studio.turnos import predictor
    H, W = pelo.shape
    ys, xs = np.nonzero(pelo)
    if len(xs) < 1000:
        return []
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    esc = LADO / max(y1 - y0, x1 - x0)
    tam = (max(1, round((x1 - x0) * esc)), max(1, round((y1 - y0) * esc)))
    rgb = cv2.resize(cv2.cvtColor(cuerpo_bgr[y0:y1, x0:x1], cv2.COLOR_BGR2RGB), tam, interpolation=cv2.INTER_AREA)
    p = cv2.resize(pelo[y0:y1, x0:x1].astype(np.uint8), tam, interpolation=cv2.INTER_NEAREST) > 0
    rgb = np.where(p[..., None], rgb, 128).astype(np.uint8)
    sam = sam_model_registry['vit_b'](checkpoint=str(sam_path)).to(dispositivo)
    try:
        gen = SamAutomaticMaskGenerator(sam, points_per_side=32, points_per_batch=16, pred_iou_thresh=0.8,
                                        stability_score_thresh=0.88, min_mask_region_area=40)
        gen.predictor = predictor(sam)   # con lotes de 16, la mitad de tarjeta y las mismas máscaras
        todas = gen.generate(rgb)
    finally:
        gen = None
        del sam
    area = p.sum()
    cand = []
    for m in todas:
        s = m['segmentation'] & p
        a = s.sum()
        if AREA_MIN * area <= a <= AREA_MAX * area and a >= 0.85 * m['segmentation'].sum():
            e = _alargamiento(s)
            if e >= EJES_MIN:
                cand.append((e, s))
    lista, ocupado = [], np.zeros_like(p)
    cab_peq = [((cx - x0) * esc, (cy - y0) * esc) for cx, cy in cabezas]
    for _, s in sorted(cand, key=lambda c: -c[0]):
        if (s & ocupado).sum() > SOLAPE_MAX * s.sum() or len(lista) == MAX_MECHONES:
            continue
        s = s & ~ocupado
        ocupado |= s
        raiz, punta = _raiz_y_punta(s, cab_peq)
        grande = np.zeros((H, W), bool)
        grande[y0:y1, x0:x1] = cv2.resize(s.astype(np.uint8), (x1 - x0, y1 - y0), interpolation=cv2.INTER_NEAREST) > 0
        a_lam = lambda q: [float((x0 + q[0] / esc) / W), float((y0 + q[1] / esc) / H)]
        lista.append({'mascara': grande, 'raiz': a_lam(raiz), 'punta': a_lam(punta),
                      'largo': float(np.hypot(*(punta - raiz)) / esc / max(H, W))})
    return lista


def mapa(lista, forma):
    """(mapa BGRA uint8, zona uint8) a ANCHO_MAPA de ancho: R índice + 1, G posición en el mechón, B peso."""
    h, w = forma
    H = max(1, round(h * ANCHO_MAPA / w))
    bgra = np.zeros((H, ANCHO_MAPA, 4), np.uint8)
    bgra[..., 3] = 255                  # opaco: el navegador no premultiplica y los índices llegan exactos
    zona = np.zeros((H, ANCHO_MAPA), np.uint8)
    for k, m in enumerate(lista[:MAX_MECHONES]):
        s = cv2.resize(m['mascara'].astype(np.uint8), (ANCHO_MAPA, H), interpolation=cv2.INTER_NEAREST) > 0
        yy, xx = np.nonzero(s)
        if not len(xx):
            continue
        r = np.array(m['raiz']) * [ANCHO_MAPA, H]
        largo = max(1.0, float(np.hypot(*((np.array(m['punta']) - m['raiz']) * [ANCHO_MAPA, H]))))
        eje = (np.array(m['punta']) * [ANCHO_MAPA, H] - r) / largo
        pos = np.clip(((np.stack([xx, yy], 1) - r) @ eje) / largo, 0, 1)
        # WHY el peso con borde suave: donde se tocan dos mechones cada uno llega a la mitad y el
        # desplazamiento no salta de golpe de un ángulo a otro (se vería una costura).
        peso = np.clip(cv2.GaussianBlur(s.astype(np.float32), (0, 0), 1.5)[yy, xx], 0, 1)
        bgra[yy, xx, 2] = k + 1
        bgra[yy, xx, 1] = np.round(pos * 255).astype(np.uint8)
        bgra[yy, xx, 0] = np.round(peso * 255).astype(np.uint8)
        zona[s] = 255
    return bgra, zona


def detectar_y_guardar(salida_dir, models_dir):
    """Lo que llama el pipeline tras las máscaras. Opcional: si falla, sin mechones (no rompe nada)."""
    salida = Path(salida_dir)
    try:
        import torch
        cuerpo = cv2.imread(str(salida / 'col_cuerpo.png'), cv2.IMREAD_UNCHANGED)
        pelo = cv2.imread(str(salida / 'mascaras.png'))[:, :, 2] > 127
        from studio.accesorios import leer_caras
        caras = leer_caras(salida) + leer_caras(salida, 'nucas.json')   # de espaldas también hay cabeza: sin ella, la raíz sale en la punta
        cabezas = [(x + w / 2, y + h * 0.3) for x, y, w, h, _ in caras]
        from studio.accesorios import SAM_NOMBRE
        from studio.download_models import MODELS_DIR
        sam = (Path(models_dir) if models_dir else MODELS_DIR) / SAM_NOMBRE
        if not torch.cuda.is_available():   # WHY: SAM automático en CPU colgó el PC el 22-11; mejor sin mechones
            raise RuntimeError('sin GPU')
        lista = detectar(cuerpo[:, :, :3], pelo, cabezas, sam, 'cuda')
        bgra, zona = mapa(lista, pelo.shape)
        cv2.imwrite(str(salida / 'mechones_mapa.png'), bgra)
        cv2.imwrite(str(salida / 'mechones_zona.png'), zona)
        (salida / 'mechones.json').write_text(json.dumps(
            [{k: v for k, v in m.items() if k != 'mascara'} for m in lista]), encoding='utf-8')
        print(f"   Mechones con física propia: {len(lista)}")
    except Exception as e:
        print(f"   Sin mechones ({type(e).__name__}: {e})")
    from studio.accesorios import _soltar
    _soltar()   # WHY: SAM ya no existe, pero PyTorch guardaba sus 3 GB hasta el final de «Crear»; aquí también si falló


def demo():
    # un mechón en diagonal que cuelga de una cabeza arriba a la izquierda: raíz arriba, punta abajo,
    # y en el mapa la posición crece de la raíz a la punta
    s = np.zeros((200, 300), bool)
    for i in range(120):
        s[40 + i, 60 + i:66 + i] = True
    raiz, punta = _raiz_y_punta(s, [(50, 20)])
    assert raiz[1] < punta[1] and raiz[0] < punta[0], (raiz, punta)
    raiz2, _ = _raiz_y_punta(s, [(190, 170)])
    assert raiz2[1] > 100, 'con la cabeza abajo, la raíz es el extremo de abajo'
    assert _alargamiento(s) > EJES_MIN
    m = {'mascara': s, 'raiz': [raiz[0] / 300, raiz[1] / 200], 'punta': [punta[0] / 300, punta[1] / 200]}
    bgra, zona = mapa([m], (200, 300))
    H = bgra.shape[0]
    y_raiz, y_punta = int(45 / 200 * H), int(155 / 200 * H)
    fila = lambda y: bgra[y][bgra[y, :, 2] == 1]
    assert len(fila(y_raiz)) and len(fila(y_punta)), 'el mechón está en el mapa con índice 1'
    assert fila(y_raiz)[:, 1].mean() < 60 < 190 < fila(y_punta)[:, 1].mean(), 'la posición crece hacia la punta'
    assert zona.max() == 255 and (bgra[..., 3] == 255).all()
    print('ok: raíz y punta de un mechón, y su mapa')


if __name__ == '__main__':
    demo()
