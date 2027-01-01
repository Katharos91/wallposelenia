# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Una máscara por cosa: personajes, mascotas y objetos, cada uno por separado.

RTMDet-Ins de CartoonSegmentation (pesos MIT). El recorte de `segmentar.py` dice qué es primer
plano; esto dice QUÉ cosa es cada parte, que es lo que permite darle un efecto propio a cada una.

El ONNX entrega la cabeza cruda, así que aquí se decodifica a mano:
  - scores/bboxes/coeffs por stride (8, 16, 32) al estilo YOLO,
  - los 169 `coeffs` de cada detección son los pesos de tres convoluciones 1x1 encadenadas que
    se aplican sobre `mask_proto` (8 canales) más dos canales de coordenadas relativas.
Orden real en mmdet: TODOS los pesos y después TODOS los sesgos, con las coordenadas DELANTE
del proto. Equivocarse en eso da máscaras vacías, no un error.
"""
import cv2
import numpy as np
import onnxruntime as ort

ENTRADA = 640
STRIDES = (8, 16, 32)
MEDIA = np.array([103.53, 116.28, 123.675], np.float32)   # BGR, como mmdet
DESV = np.array([57.375, 57.12, 58.395], np.float32)
CONFIANZA = 0.12     # se filtra después por las reglas de limpieza, no por el umbral
IOU_NMS = 0.55
CONTENIDA = 0.85     # fracción de una máscara que cae dentro de otra
PROPORCION = 0.20    # contenida y por debajo de esto = objeto aparte; por encima = duplicado
MAX_INSTANCIAS = 8


def _ses(modelo_path):
    """WHY sin guardarla: «Crear» la usa tres veces, separadas por los modelos grandes; abrirla es ~1 s y así no les quita memoria."""
    # WHY: GPU si el onnxruntime instalado la trae (onnxruntime-gpu); si no, CPU como antes.
    o = ort.SessionOptions()
    o.enable_cpu_mem_arena = False   # WHY: la reserva de ONNX se quedaba ocupada entre llamada y llamada
    from studio import sesion_onnx
    return sesion_onnx(modelo_path, o)


def _letterbox(img):
    h, w = img.shape[:2]
    e = min(ENTRADA / w, ENTRADA / h)
    nw, nh = int(round(w * e)), int(round(h * e))
    lienzo = np.full((ENTRADA, ENTRADA, 3), 114, np.uint8)
    lienzo[:nh, :nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
    return lienzo, e


def _nms(cajas, puntos):
    orden = puntos.argsort()[::-1]
    quedan = []
    area = lambda b: (b[..., 2] - b[..., 0]) * (b[..., 3] - b[..., 1])
    while len(orden):
        i = orden[0]
        quedan.append(i)
        if len(orden) == 1:
            break
        x1 = np.maximum(cajas[i, 0], cajas[orden[1:], 0])
        y1 = np.maximum(cajas[i, 1], cajas[orden[1:], 1])
        x2 = np.minimum(cajas[i, 2], cajas[orden[1:], 2])
        y2 = np.minimum(cajas[i, 3], cajas[orden[1:], 3])
        inter = np.clip(x2 - x1, 0, None) * np.clip(y2 - y1, 0, None)
        iou = inter / (area(cajas[i]) + area(cajas[orden[1:]]) - inter + 1e-9)
        orden = orden[1:][iou < IOU_NMS]
    return quedan


def _mascara_dinamica(coef, proto, px, py, stride):
    c, ph, pw = proto.shape
    ys, xs = np.mgrid[0:ph, 0:pw].astype(np.float32)
    rel = np.clip(np.stack([px - (xs + 0.5) * 8.0, py - (ys + 0.5) * 8.0]) / (stride * 8.0), -1, 1)
    x = np.concatenate([rel, proto], 0).reshape(c + 2, -1)
    w1, w2, w3 = coef[0:80].reshape(8, 10), coef[80:144].reshape(8, 8), coef[144:152].reshape(1, 8)
    b1, b2, b3 = coef[152:160], coef[160:168], coef[168:169]
    x = np.maximum(w1 @ x + b1[:, None], 0)
    x = np.maximum(w2 @ x + b2[:, None], 0)
    return 1 / (1 + np.exp(-(w3 @ x + b3[:, None])[0].reshape(ph, pw)))


def _limpiar(brutas):
    """Quita duplicados y uniones, y saca los objetos contenidos de su contenedor.

    Reglas medidas sobre el banco (5 de 5 imágenes correctas):
      - muy contenida en otra y PEQUEÑA respecto a ella  -> objeto aparte: se queda y se RESTA
        del contenedor (la mascota que Furina lleva en brazos).
      - muy contenida y GRANDE                           -> la misma cosa detectada dos veces.
      - ENVUELVE a una ya aceptada y es mayor            -> unión ("las dos chicas a la vez").
        Funciona porque las uniones siempre puntúan menos que las detecciones individuales.
    """
    quedan = []
    for d in sorted(brutas, key=lambda x: -x['confianza']):
        m = d['mascara'] > 127
        area = int(m.sum())
        if area == 0:
            continue
        fuera = False
        for otra in quedan:
            mo = otra['mascara'] > 127
            area_otra = int(mo.sum())
            if area_otra == 0:
                continue
            comun = int((m & mo).sum())
            if comun / area >= CONTENIDA:
                if area >= PROPORCION * area_otra:
                    fuera = True
                    break
                otra['mascara'] = (mo & ~m).astype(np.uint8) * 255
                otra['contiene'] = otra.get('contiene', []) + [d['id']]
            elif comun / area_otra >= CONTENIDA and area > area_otra * 1.2:
                fuera = True
                break
        if not fuera:
            quedan.append(d)
    return quedan


def detectar_instancias(img_bgr, modelo_path, confianza=CONFIANZA):
    """Lista de {id, mascara, caja, confianza}, de mayor a menor área, ya limpias."""
    h, w = img_bgr.shape[:2]
    lb, escala = _letterbox(img_bgr)
    x = ((lb.astype(np.float32) - MEDIA) / DESV).transpose(2, 0, 1)[None]
    s = _ses(modelo_path)
    salidas = {o.name: v for o, v in zip(s.get_outputs(), s.run(None, {'input': x}))}
    proto = salidas['mask_proto'][0]

    cajas, puntos, coefs, centros = [], [], [], []
    for st in STRIDES:
        p = 1 / (1 + np.exp(-salidas[f'scores.stride{st}'][0, 0]))
        bb, cf = salidas[f'bboxes.stride{st}'][0], salidas[f'coeffs.stride{st}'][0]
        for gy, gx in zip(*np.nonzero(p > confianza)):
            px, py = (gx + 0.5) * st, (gy + 0.5) * st
            l, t, r, b = bb[:, gy, gx]
            cajas.append([px - l, py - t, px + r, py + b])
            puntos.append(p[gy, gx])
            coefs.append(cf[:, gy, gx])
            centros.append((px, py, st))
    if not cajas:
        return []

    cajas, puntos = np.array(cajas, np.float32), np.array(puntos, np.float32)
    brutas = []
    for n, i in enumerate(_nms(cajas, puntos)[:16]):
        m = _mascara_dinamica(coefs[i], proto, *centros[i])
        m = cv2.resize(m, (ENTRADA, ENTRADA), interpolation=cv2.INTER_LINEAR)
        m = m[:int(round(h * escala)), :int(round(w * escala))]
        m = (cv2.resize(m, (w, h), interpolation=cv2.INTER_LINEAR) > 0.5).astype(np.uint8) * 255
        brutas.append({'id': f'inst{n + 1}', 'mascara': m, 'caja': cajas[i] / escala,
                       'confianza': float(puntos[i])})

    limpias = _limpiar(brutas)
    limpias.sort(key=lambda d: -(d['mascara'] > 127).sum())
    for n, d in enumerate(limpias):
        d['id'] = f'cosa{n + 1}'
    return limpias[:MAX_INSTANCIAS]
