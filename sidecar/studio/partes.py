# ============================================================================
# Wallposelenia Studio — Mirada (14-Class Anime Part Segmentation Engine)
# © 2026 Mistic_Labs / Katharos91 · https://github.com/Katharos91/wallposelenia
# Open Source (MIT) — Please keep this attribution notice in derivatives.
# ============================================================================
"""Piel, ropa y pelo con un modelo entrenado para eso (DeepLabV3+ MobileNetV3-Large, 18 MB).

Kazuhito00/Skin-Clothes-Hair-Segmentation-using-SMP, licencia MIT. Es semántico, no de
instancias: marca las tres clases en toda la imagen de una vez, así que una ilustración con
varios personajes sale resuelta sin lógica aparte.

WHY este modelo y no `u2net_cloth_seg`: el de rembg está entrenado con fotos de moda real y
sobre ilustración predice fondo puro (0 px de prenda en 4 de 5 imágenes del banco). Este está
adaptado a ilustración. Además pesa 18-19 MB en vez de 176.

WHY MobileNetV3-Large y no -Small: el variant -Small (2.16M parámetros, el que se usaba antes)
perdía casi toda la melena larga y suelta en arte de acción dinámico (banco/06-lisa: 7%→15% de
cobertura de pelo) y confundía fondo/báculo con pelo en banco/05-furina (falso positivo que
-Large no comete). Mismo repo, mismo dataset (1366 img), solo más capacidad (4.71M parámetros,
accuracy 0.86 vs 0.83 según el propio autor). Medido sobre las 6 imágenes del banco: sin
regresiones en los casos que ya andaban bien (01, 03, 04). Sigue sin captar flequillo fino
sobre la piel (pierde contra "ropa" ahí) — ver banco/06-lisa, zona de la frente.

OJO: su demo oficial umbraliza invertido (`> 0.5 -> 0`). Comprobado sobre el banco: la clase
está donde el canal supera 0.5, que es lo que se usa aquí.
"""
import hashlib
import os

import numpy as np
import onnxruntime as ort

ENTRADA = 512
MEDIA = [0.485, 0.456, 0.406]
DESV = [0.229, 0.224, 0.225]
CANAL = {'piel': 0, 'ropa': 1, 'pelo': 2}
# Modelo de 14 clases (fondo, personaje, piel, cara_ojos, pelo, ropa, accesorio, ...): la cara cuenta como piel, como en el de 3.
LADO_14 = 1024
CLASES_14 = {'piel': (2, 3), 'ropa': (5,), 'pelo': (4,)}
GRUPO_14 = np.array([0, 0, 2, 2, 3, 1, 4, 4, 0, 0, 0, 0, 0, 0], np.uint8)   # 0 otra, 1 ropa, 2 piel+cara, 3 pelo, 4 accesorio+objeto

_sesion = None


def _sesion_partes(modelo_path):
    global _sesion
    if _sesion is None:
        # WHY: GPU si el onnxruntime instalado la trae (onnxruntime-gpu); si no, CPU como antes.
        from studio import sesion_onnx
        _sesion = sesion_onnx(modelo_path)
    return _sesion


def _lineas(modelo_path):
    """Red de líneas para «partes y luego color»: FLOR_RECORTES si está (0 = apagado), si no lineas.onnx junto al modelo."""
    e = os.environ.get('FLOR_RECORTES')
    if e is not None:
        return None if e in ('', '0') else e
    f = os.path.join(os.path.dirname(os.path.abspath(modelo_path)), 'lineas.onnx')
    return f if os.path.exists(f) else None


def _dml(modelo_path, entradas, formas):
    """Las mismas redes por DirectML: cualquier gráfica con DirectX 12 (AMD, Intel o NVIDIA sin CUDA), con `onnxruntime-directml`.
    Archivos `partes-dino[-2|-3].dml.onnx`, a media precisión (27-12-2026: 1,2 s por entrada en una RTX 3050, 99,5 % igual que CUDA;
    en AMD sin medir). None si no se puede: entonces sigue el camino de siempre."""
    raiz = os.path.splitext(str(modelo_path))[0]
    redes = [f for f in (f'{raiz}{i}.dml.onnx' for i in ('', '-2', '-3')) if os.path.exists(f)]
    if not redes or 'DmlExecutionProvider' not in ort.get_available_providers():
        return None
    suma, n = None, 0
    for f in redes:
        try:
            op = ort.SessionOptions()
            op.enable_mem_pattern = False   # lo pide DirectML
            ses = ort.InferenceSession(f, op, providers=[('DmlExecutionProvider', {'performance_preference': 'high_performance',
                                                          'device_filter': 'gpu'}), 'CPUExecutionProvider'])
            if ses.get_providers()[0] != 'DmlExecutionProvider':
                raise RuntimeError('DirectML no arrancó')
            probs = []
            for x, (th, tw) in zip(entradas, formas):
                y = ses.run(None, {'x': x})[0][0][:, :th, :tw]   # fuera el relleno antes de calcular
                e = np.exp(y - y.max(0))
                probs.append(e / e.sum(0))
            del ses
            if not all(np.isfinite(p).all() for p in probs):
                print(f'   Partes: salida rara de {os.path.basename(f)}, no entra en el voto')
                continue
        except Exception as e:   # WHY todo: sin memoria o driver viejo; con las redes que ya salieron basta
            print(f'   Partes: DirectML falla con {os.path.basename(f)} ({type(e).__name__}: {(str(e).strip().splitlines() or [""])[-1][:120]})')
            break
        suma = probs if suma is None else [a + b for a, b in zip(suma, probs)]
        n += 1
    if not n:
        return None
    print(f'   Partes: Mirada en la gráfica (DirectML), {n} de 3 redes')
    return [s / n for s in suma]


def _dino(modelo_path, entradas, formas):
    """Mirada DINOv2 (`partes-dino.pt`, TorchScript, 15-12-2026: training\\kaggle_s5). Probabilidades [14, 1024, 1024] de cada entrada.
    WHY torch y no ONNX: el onnxruntime instalado es solo CPU y ahí su atención pide ~7 GB; así son 0,6 GB de GPU y ~1 s por
    entrada. El modelo se suelta al acabar: SAM viene detrás y no cabían los dos en la GPU.
    Sin GPU son ~30 s por entrada: solo se hace la primera (la lámina entera) y se devuelve una lista de una.
    Voto (18-12-2026, training\\kaggle_s5\\voto): si al lado están `partes-dino-2.pt` y `-3.pt`, cada probabilidad es la media de las
    tres. 19 oros 0,674 -> 0,690 (mejor en 11, peor en 1). Quitar esos dos archivos = volver a una. Van de una en una por la GPU."""
    import torch

    def corre(xs, donde, modelo=modelo_path):
        m = torch.jit.load(str(modelo), map_location=donde).eval()

        def pasa(lote, seguro=False):   # las entradas en bloques de `lote`; cada salida se recorta a su lámina antes de bajar de la gráfica
            r = []
            with torch.inference_mode():
                for i in range(0, len(xs), lote):
                    x = torch.from_numpy(np.concatenate(xs[i:i + lote])).to(donde)
                    media = not seguro and donde == 'cuda' and next(m.parameters()).dtype == torch.float32
                    with torch.autocast('cuda', dtype=torch.float16, enabled=media):
                        y = m(x)
                    r += [q[:, :th, :tw].float().softmax(0).cpu().numpy() for q, (th, tw) in zip(y, formas[i:i + lote])]
            return r

        if donde == 'cuda' and len(xs) > 1 and torch.cuda.mem_get_info()[0] >= 2.2 * 2**30:
            try:
                return pasa(len(xs))
            except RuntimeError as e:   # el fondo animado comparte los 6 GB
                print(f'   Partes: no caben juntas ({type(e).__name__}), van de una en una')
            torch.cuda.empty_cache()   # WHY fuera del except: ahí la traza aún sujeta los tensores
            return pasa(1, seguro=True)   # como antes del parche: de una en una y sin media precisión
        return pasa(1)

    def vota(probs):
        raiz, ext = os.path.splitext(str(modelo_path))
        extra = [f for f in (f'{raiz}-{i}{ext}' for i in (2, 3)) if os.path.exists(f)]
        if not extra:
            return probs
        try:
            suma = [p.copy() for p in probs]
            for f in extra:
                torch.cuda.empty_cache()   # la red anterior ya se soltó: que no ocupe en los 6 GB
                for s, q in zip(suma, corre(entradas, 'cuda', f)):
                    if q.shape != s.shape or not np.isfinite(q).all():
                        raise ValueError(f'salida rara de {os.path.basename(f)}')
                    s += q
            for s in suma:
                s /= 1 + len(extra)
            return suma
        except Exception as e:   # WHY todo: el voto es una mejora; con un archivo roto o sin memoria vale la primera sola
            print(f'   Partes: sin voto ({type(e).__name__}: {(str(e).strip().splitlines() or [""])[-1][:120]})')
            return probs

    if not torch.cuda.is_available():
        r = _dml(modelo_path, entradas, formas)
        if r is not None:
            return r
        print('   Partes: SIN GRÁFICA, Mirada va por el procesador (más lento y sin voto)')
    if torch.cuda.is_available():
        try:
            return vota(corre(entradas, 'cuda'))
        except RuntimeError as e:   # WHY no OutOfMemoryError: si falta memoria dentro del TorchScript llega como RuntimeError
            print(f'   Partes: la GPU falla ({type(e).__name__}: {(str(e).strip().splitlines() or [""])[-1][:120]}); sigue en el procesador (~30 s)')
        finally:
            try:
                torch.cuda.empty_cache()
            except RuntimeError:   # con el driver caído también falla esto: que no tape el resultado ni la vuelta a CPU
                pass
    return corre(entradas[:1], 'cpu')


def _lienzo(img_rgb):
    """(entrada 1x3x1024x1024, alto, ancho): la imagen a lo largo 1024 sin deformar, arriba a la izquierda, resto negro."""
    import cv2

    h, w = img_rgb.shape[:2]
    k = LADO_14 / max(h, w)
    hh, ww = max(1, round(h * k)), max(1, round(w * k))
    lienzo = np.zeros((LADO_14, LADO_14, 3), np.float32)
    lienzo[:hh, :ww] = cv2.resize(img_rgb, (ww, hh), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR)
    return ((lienzo / 255.0 - MEDIA) / DESV).transpose(2, 0, 1).astype('float32')[None], hh, ww


TROZO = 0.62         # lado de cada uno de los 4 trozos ampliados, en fracción de la lámina
PESO_ACC = 4.0       # Mirada casi no se equivoca al decir «accesorio», pero se calla mucho


def _piel_olvidada(img_rgb, entrada, gana, piel, modelo_path):
    """Segunda opinión (15-12-2026): piel que DINOv2 llama ropa y la Mirada anterior (`partes-14clases.onnx`) sí ve (bool).
    Nació por el hombro de Navia. Semilla segura (anterior > 0,7, DINOv2 > 0,02 y el color dice piel) que crece por la zona
    dudosa conectada (anterior > 0,5). WHY semilla: sin ella la rodilla del vestido blanco de `melena-blanca` salía piel.
    19 oros (kaggle_s5\\ajuste5.py): piel 0,790 -> 0,800; mejor en 6, peor en 4 (la que más, -0,04).
    Si falta la anterior o lineas.onnx, o algo falla, no añade nada."""
    import cv2

    anterior = os.path.join(os.path.dirname(os.path.abspath(modelo_path)), 'partes-14clases.onnx')
    lineas = _lineas(modelo_path)
    if not lineas or not os.path.exists(anterior):
        return np.zeros(gana.shape, bool)
    try:
        from studio import recortes
        hh, ww = gana.shape
        # WHY sin _sesion_partes: esa no se suelta nunca, y detrás vienen SAM y CLIP justos de memoria
        o = ort.SessionOptions()
        o.enable_cpu_mem_arena = False   # WHY: con la reserva de ONNX pedía 2,3 GB de golpe y «Crear» moría detrás; así 0,55
        s = ort.InferenceSession(anterior, o, providers=['CPUExecutionProvider'])
        q = np.asarray(s.run(None, {s.get_inputs()[0].name: entrada})[0])[0, :, :hh, :ww]
        del s
        abre = lambda m: cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0
        e = np.exp(q - q.max(axis=0))
        if not abre((gana == 5) & (e[2:4].sum(axis=0) / e.sum(axis=0) > 0.7) & (piel > 0.02)).any():
            return np.zeros(gana.shape, bool)
        g = cv2.resize(GRUPO_14[q.argmax(axis=0)], img_rgb.shape[1::-1], interpolation=cv2.INTER_NEAREST)
        color = cv2.resize(np.asarray(recortes.por_recortes(img_rgb, g, lineas)).astype(np.uint8), (ww, hh), interpolation=cv2.INTER_NEAREST) == 2
        recortes._SES.clear()   # igual: suelta la red de líneas
        q = np.exp(q - q.max(axis=0))
        q = q[2:4].sum(axis=0) / q.sum(axis=0)
        duda = (gana == 5) & color
        semilla = abre(duda & (q > 0.7) & (piel > 0.02))
        _, et = cv2.connectedComponents((semilla | abre(duda & (q > 0.5))).astype(np.uint8))
        return np.isin(et, np.unique(et[semilla]))
    except Exception as e:   # WHY todo: es un retoque; sin memoria (os error 1455) las máscaras de DINOv2 valen igual
        print(f'   Partes: sin segunda opinión de la piel ({type(e).__name__}: {str(e)[:120]})')
        return np.zeros(gana.shape, bool)


_ultima = (None, None)   # (huella, resultado de la red): «Crear» pide dos veces la misma lámina


def _segmentar_dino(img_rgb, modelo_path, piel_olvidada=True):
    """La lámina entera + 4 trozos ampliados (2x2 con solape), 15-12-2026. Medido en los 19 oros (kaggle_s5\\ajuste3.py) contra la
    lámina entera sola: piel 0,771 -> 0,790 (mejor en 14, peor en 2), ropa 0,783 -> 0,799, pelo 0,794 -> 0,806, accesorio
    0,205 -> 0,224. WHY accesorio y objeto solo de la lámina entera: en un trozo se pierde qué es el objeto (0,205 -> 0,176)."""
    import cv2

    global _ultima
    h, w = img_rgb.shape[:2]
    base, hh, ww = _lienzo(img_rgb)
    h_ = hashlib.blake2b(f'{modelo_path}|{img_rgb.shape}|{img_rgb.dtype}'.encode(), digest_size=16)
    h_.update(np.ascontiguousarray(img_rgb))
    huella = h_.digest()
    if _ultima[0] == huella:
        print('   Partes: misma lámina, no se repite la red')
        gana, piel, quiza = _ultima[1]
        return _acaba(img_rgb, modelo_path, base, gana.copy(), piel, quiza.copy(), piel_olvidada)
    cajas = [(round(fy * h), round(fx * w), round((fy + TROZO) * h), round((fx + TROZO) * w))
             for fy in (0, 1 - TROZO) for fx in (0, 1 - TROZO)]
    trozos = [_lienzo(img_rgb[y0:y1, x0:x1]) for y0, x0, y1, x1 in cajas]
    probs = _dino(modelo_path, [base] + [t[0] for t in trozos], [(hh, ww)] + [(t[1], t[2]) for t in trozos])
    p = probs[0][:, :hh, :ww]
    acc = np.minimum(p[6:8] * PESO_ACC, 1.0)
    if len(probs) > 1:
        suma, peso = np.zeros_like(p), np.zeros((hh, ww), np.float32)
        for q, (_, th, tw), (y0, x0, y1, x1) in zip(probs[1:], trozos, cajas):
            Y0, X0, Y1, X1 = round(y0 * hh / h), round(x0 * ww / w), round(y1 * hh / h), round(x1 * ww / w)
            Y1, X1 = max(Y1, Y0 + 1), max(X1, X0 + 1)
            q = np.stack([cv2.resize(c[:th, :tw], (X1 - X0, Y1 - Y0)) for c in q])
            # cada trozo pesa menos cerca de su borde: ahí le falta contexto y, además, así no se ve la costura
            by, bx = (np.minimum(np.arange(n), np.arange(n)[::-1]) + 1.0 for n in q.shape[1:])
            d = np.minimum(by[:, None], bx[None]).astype(np.float32)
            suma[:, Y0:Y1, X0:X1] += q * d
            peso[Y0:Y1, X0:X1] += d
        p = (p + suma / peso) / 2
    p = p.copy()
    # «quizá persona» para el recorte: basta un 10 % entre personaje, piel, cara, pelo y ropa (medido el 24-12: el fondo de verdad no llega)
    quiza = cv2.resize((p[1:6].sum(axis=0) > 0.1).astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST) * 255
    p[6:8] = acc
    gana, piel = p.argmax(axis=0).astype(np.uint8), p[2:4].sum(axis=0)
    if len(probs) > 1:   # sin gráfica solo sale la lámina entera: eso no se guarda
        _ultima = (huella, (gana.copy(), piel, quiza.copy()))
    return _acaba(img_rgb, modelo_path, base, gana, piel, quiza, piel_olvidada)


def _acaba(img_rgb, modelo_path, base, gana, piel, quiza, piel_olvidada):
    import cv2

    h, w = img_rgb.shape[:2]
    if piel_olvidada:
        gana[_piel_olvidada(img_rgb, base, gana, piel, modelo_path)] = 2
    gana = cv2.resize(gana, (w, h), interpolation=cv2.INTER_NEAREST)
    return {'quiza': quiza} | {nombre: np.isin(gana, cs).astype(np.uint8) * 255
            for nombre, cs in {**CLASES_14, 'accesorio': (6,), 'objeto': (7,), 'cara': (3,)}.items()}


def _segmentar_14(img_rgb, s, lineas=None):
    """Modelo de 14 clases (`partes-14clases.onnx`, 08-12-2026: DeepLabV3+ EfficientNet-B4 entrenado con SAM 3 de profesor,
    `training\\entrenar_e.py`). Entrada fija 1024x1024: la imagen a lo largo 1024 SIN deformar y el resto relleno de negro,
    como en su entrenamiento (aug_test). Softmax: cada píxel ya tiene una sola clase."""
    import cv2

    h, w = img_rgb.shape[:2]
    k = LADO_14 / max(h, w)
    hh, ww = max(1, round(h * k)), max(1, round(w * k))
    lienzo = np.zeros((LADO_14, LADO_14, 3), np.float32)
    lienzo[:hh, :ww] = cv2.resize(img_rgb, (ww, hh), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR)
    x = ((lienzo / 255.0 - MEDIA) / DESV).transpose(2, 0, 1).astype('float32')[None]
    gana = np.array(s.run(None, {s.get_inputs()[0].name: x})[0])[0, :, :hh, :ww].argmax(axis=0)
    gana = cv2.resize(gana.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST)
    if lineas:      # 11-12-2026, «partes y luego color» (recortes.py): oros dibujo 0,54→0,60, Navia 0,41→0,44, Columbina 0,42→0,45
        from studio import recortes
        # WHY grupos: el color de cada parte se aprende y se vota con las 5 que se miden (otra, ropa, piel+cara, pelo,
        # accesorio+objeto), como en el oro; con las 14 sueltas la cara, el fondo y «personaje» se robaban la piel (0,23)
        g = recortes.por_recortes(img_rgb, GRUPO_14[gana], lineas)
        return {nombre: (g == k).astype(np.uint8) * 255 for nombre, k in (('ropa', 1), ('piel', 2), ('pelo', 3))}
    return {nombre: np.isin(gana, cs).astype(np.uint8) * 255 for nombre, cs in CLASES_14.items()}


def segmentar_partes(img_rgb, modelo_path, umbral=0.5, piel_olvidada=True):
    """dict con las máscaras uint8 (0/255) de piel, ropa y pelo, al tamaño de img_rgb."""
    import cv2

    # WHY sin «partes y luego color»: con DINOv2 resta (19 oros 0,657 -> 0,623; PLAN_modelo_propio.md 3l).
    if str(modelo_path).endswith('.pt'):
        return _segmentar_dino(img_rgb, modelo_path, piel_olvidada)
    s = _sesion_partes(modelo_path)
    if s.get_outputs()[0].shape[1] == 14:
        return _segmentar_14(img_rgb, s, _lineas(modelo_path))
    h, w = img_rgb.shape[:2]
    x = cv2.resize(img_rgb, (ENTRADA, ENTRADA), interpolation=cv2.INTER_AREA)
    x = ((x / 255.0 - MEDIA) / DESV).transpose(2, 0, 1).astype('float32')[None]
    s = _sesion_partes(modelo_path)
    salida = np.array(s.run(None, {s.get_inputs()[0].name: x})).squeeze()
    # WHY: los tres canales son sigmoides independientes, no un softmax, así que se solapan:
    # con umbral suelto la ropa reclamaba también cara y pelo (84% de la figura) mientras el
    # pelo se quedaba corto. Cada píxel va a la clase que puntúa más alto, y solo si supera
    # el umbral; el resto queda sin asignar, que es lo correcto para accesorios y fondo.
    gana = salida.argmax(axis=0)
    fuerte = salida.max(axis=0) > umbral
    return {
        nombre: cv2.resize(((gana == c) & fuerte).astype(np.uint8) * 255, (w, h),
                           interpolation=cv2.INTER_NEAREST)
        for nombre, c in CANAL.items()
    }
