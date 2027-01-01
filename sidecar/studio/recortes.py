# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Recortes por color con las líneas del dibujo como barrera, y a cada recorte la clase que más votos tiene del modelo
de 14 clases (idea del usuario, 11-12-2026). Solo con FLOR_RECORTES=<lineas.onnx> (la red de líneas C,
training\\kaggle_lineas\\salida_c); sin esa variable partes.py no cambia.

Medido contra los oros (training\\kaggle_e_lineas\\recortes_color.py), modelo solo -> recortes + voto:
dibujo de Navia (línea limpia) 0,27 -> 0,34; Navia pintada 0,41 -> 0,40 (dentro del ruido de 0,03).
Partes y luego color (idea del usuario, 11-12, partes_luego_color.py): de los recortes donde el modelo está seguro se aprende
el color de cada parte EN ESA LÁMINA, y cada recorte decide con voto + color: dibujo 0,40, Navia pintada 0,43. Es lo que usa.
El corte es el de training\\piezas_lineas.piezas (copiado: el sidecar no importa de training)."""
import cv2
import numpy as np

LADO = 1280           # escala a la que se entrenó la red de líneas
CORTE_MAX = 2048      # los recortes se hacen a la resolución de la lámina, hasta este lado (más grande = más lento)
COLOR = 20            # salto Lab que ya separa dos recortes
HUECO = 2             # cierra huecos de línea de hasta 2*HUECO px
AREA_MIN = 15         # px a LADO: por debajo es mota
PUREZA = 0.5          # un recorte toma la clase mayoritaria si la tiene al menos la mitad de sus píxeles
SEGURO = 0.8          # recortes de los que se aprende el color de su parte
ALFA = 0.4            # peso del voto del modelo frente al color (0,4 voto, 0,6 color: lo mejor en los dos oros)
GAUSS = 3             # gaussianas por parte (el pelo tiene luz y sombra)
VOTO_MIN = float(__import__('os').environ.get('FLOR_RECORTES_VOTO', 0.05))   # el color no lleva un recorte a una clase con menos votos
_SES = {}


def _tinta(onnx, rgb):
    import onnxruntime as ort
    if onnx not in _SES:
        o = ort.SessionOptions()
        o.enable_cpu_mem_arena = False   # menos memoria de golpe (ver partes._piel_olvidada)
        from studio import sesion_onnx
        _SES[onnx] = sesion_onnx(onnx, o)
    h, w = rgb.shape[:2]; H, W = -(-h // 16) * 16, -(-w // 16) * 16
    x = np.pad(rgb.astype(np.float32) / 255, ((0, H - h), (0, W - w), (0, 0)), mode='reflect').transpose(2, 0, 1)[None]
    return _SES[onnx].run(None, {'imagen': x})[0][0, 0, :h, :w]


def cortar(bgr, tinta):
    """Recortes (int32, 1..n) cerrados por la línea o por un salto de color."""
    lab = cv2.GaussianBlur(cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32), (0, 0), 1.5)
    g = np.sqrt(sum(cv2.Sobel(lab[..., c], cv2.CV_32F, 1, 0) ** 2 + cv2.Sobel(lab[..., c], cv2.CV_32F, 0, 1) ** 2 for c in range(3)))
    linea = (np.maximum(tinta, np.clip(g / COLOR, 0, 1)) > 0.35).astype(np.uint8)
    semilla = (cv2.distanceTransform(1 - linea, cv2.DIST_L2, 3) > HUECO).astype(np.uint8)
    n, etq, st, _ = cv2.connectedComponentsWithStats(semilla, connectivity=4)
    grandes = np.nonzero(st[:, cv2.CC_STAT_AREA] >= AREA_MIN)[0]; grandes = grandes[grandes != 0]
    nuevo = np.zeros(n, np.int32); nuevo[grandes] = np.arange(1, len(grandes) + 1)
    marcas = nuevo[etq]
    cv2.watershed(bgr, marcas)
    marcas[marcas < 1] = 0
    if (marcas == 0).any():          # bordes del watershed y huecos: al recorte más cercano
        _, idx = cv2.distanceTransformWithLabels((marcas == 0).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
        ys, xs = np.nonzero(marcas); fuente = np.zeros(idx.max() + 1, np.int32)
        fuente[idx[ys, xs]] = marcas[ys, xs]; marcas = np.where(marcas == 0, fuente[idx], marcas)
    return marcas


def votar(clases, recortes, pureza=PUREZA):
    """Cada recorte toma su clase mayoritaria si llega a `pureza`; si no, se queda lo que dijo el modelo píxel a píxel."""
    n = int(recortes.max()) + 1; k = int(clases.max()) + 1
    cuenta = np.zeros((n, k), np.int64); np.add.at(cuenta, (recortes.ravel(), clases.ravel()), 1)
    ok = cuenta.max(1) >= pureza * np.maximum(cuenta.sum(1), 1)
    return np.where(ok[recortes], cuenta.argmax(1)[recortes], clases).astype(clases.dtype)


def _gmm(x, k, rng):
    """k gaussianas sacadas de k-means (este OpenCV no trae cv2.ml); devuelve una función de log-verosimilitud en numpy."""
    _, et, _ = cv2.kmeans(x.astype(np.float32), k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5), 3,
                          cv2.KMEANS_PP_CENTERS)
    et = et.ravel(); grupos = [x[et == j] for j in range(k) if (et == j).sum() > 10]
    pesos = [len(g) / len(x) for g in grupos]; mu = [g.mean(0) for g in grupos]
    cov = [np.cov(g.T) + 1.0 * np.eye(3) for g in grupos]       # +1 en la diagonal: un color casi plano no da varianza 0
    inv = [np.linalg.inv(c) for c in cov]; logdet = [np.linalg.slogdet(c)[1] for c in cov]
    def ll(z):
        t = np.stack([np.log(max(w, 1e-12)) - 0.5 * (ld + np.einsum('ij,jk,ik->i', z - m, iv, z - m) + 3 * np.log(2 * np.pi))
                      for w, m, iv, ld in zip(pesos, mu, inv, logdet)], 1)
        mx = t.max(1, keepdims=True); return (mx + np.log(np.exp(t - mx).sum(1, keepdims=True))).ravel()
    return ll


def color_y_voto(bgr, clases, rec, alfa=ALFA):
    """Partes primero, luego color: el color de cada clase se aprende de los recortes seguros de esta lámina, y cada recorte
    elige la clase con alfa*log(voto) + (1-alfa)*log(prob. de su color)."""
    rng = np.random.default_rng(0)
    lab = cv2.cvtColor(cv2.GaussianBlur(bgr, (0, 0), 1.0), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float64)
    r, c = rec.ravel(), clases.ravel(); n, k = int(r.max()) + 1, int(c.max()) + 1
    voto = np.zeros((n, k)); np.add.at(voto, (r, c), 1); voto /= np.maximum(voto.sum(1), 1)[:, None]
    gana, seguro = voto.argmax(1), voto.max(1) >= SEGURO
    muestra = rng.permutation(len(r))[:200000]; cuenta = np.maximum(np.bincount(r[muestra], minlength=n), 1)
    logc = np.full((n, k), -1e9)
    for j in range(k):
        px = np.nonzero(seguro[r] & (gana[r] == j))[0]
        if len(px) < 200:
            continue
        ll = _gmm(lab[rng.choice(px, min(len(px), 20000), replace=False)], min(GAUSS, len(px) // 100), rng)
        logc[:, j] = np.bincount(r[muestra], ll(lab[muestra]), n) / cuenta
    pc = np.exp(logc - logc.max(1, keepdims=True)); pc /= pc.sum(1, keepdims=True)
    punt = alfa * np.log(voto + 1e-3) + (1 - alfa) * np.log(pc + 1e-6)
    # WHY: en Columbina la luna (100 % fondo para el modelo) pasó entera a piel por su color pálido. El color solo decide
    # entre clases que el modelo ya ve en ese recorte.
    punt[(voto < VOTO_MIN) & (np.arange(k) != gana[:, None])] = -np.inf
    return punt.argmax(1)[rec].astype(clases.dtype)


def por_recortes(img_rgb, clases, onnx):
    """clases: uint8 por píxel al tamaño de img_rgb. Devuelve las clases votadas por recorte, mismo tamaño.
    WHY dos escalas: la red de líneas va a 1280 (la de su entrenamiento), pero los recortes a la resolución de la lámina;
    cortando a 1280 una lámina de 2000 px los recortes se funden y Navia pintada bajaba de 0,43 a 0,32."""
    h, w = img_rgb.shape[:2]
    def a_lado(lado):
        s = lado / max(h, w); return (max(1, round(w * s)), max(1, round(h * s))), s
    t_lin, s_lin = a_lado(LADO); t_cor, s_cor = a_lado(min(CORTE_MAX, max(h, w)))
    peq = cv2.resize(img_rgb, t_lin, interpolation=cv2.INTER_AREA if s_lin < 1 else cv2.INTER_LINEAR)
    tinta = cv2.resize(_tinta(onnx, peq), t_cor, interpolation=cv2.INTER_LINEAR)
    bgr = cv2.cvtColor(img_rgb if t_cor == (w, h) else cv2.resize(img_rgb, t_cor, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2BGR)
    v = color_y_voto(bgr, cv2.resize(clases, t_cor, interpolation=cv2.INTER_NEAREST), cortar(bgr, tinta))
    return v if t_cor == (w, h) else cv2.resize(v, (w, h), interpolation=cv2.INTER_NEAREST)


if __name__ == '__main__':      # autocomprobación del voto y del corte por color
    e0 = np.array([[1, 1, 1, 2]], np.uint8); p0 = np.zeros((1, 4), np.int32)
    assert (votar(e0, p0, 0.7) == 1).all() and (votar(e0, p0, 0.8) == e0).all()
    b = np.zeros((80, 80, 3), np.uint8); b[:, 40:] = (0, 0, 255)
    r = cortar(b, np.zeros((80, 80), np.float32)); assert r[40, 10] != r[40, 70], 'dos colores deben dar dos recortes'
    # dos recortes del mismo color rojo; el modelo duda en el segundo (60 % clase 2) pero su color es el de la clase 1
    b = np.zeros((40, 80, 3), np.uint8); b[:, :] = (0, 0, 200); b[:, 60:] = (200, 0, 0)
    b = (b.astype(int) + np.random.default_rng(1).integers(-6, 7, b.shape)).clip(0, 255).astype(np.uint8)
    rec = np.zeros((40, 80), np.int32); rec[:, 30:60] = 1; rec[:, 60:] = 2
    cl = np.ones((40, 80), np.uint8); cl[:, 60:] = 2; cl[:, 30:42] = 1; cl[:, 42:60] = 2
    v = color_y_voto(b, cl, rec); assert (v[:, 30:60] == 1).all() and (v[:, 60:] == 2).all(), 'el color debe arreglar el recorte dudoso'
    print('ok')
