# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
# Flor de Noche Studio Package
import os

import cv2
import numpy as np


# WHY: en Windows cv2.imread/imwrite no abren rutas con tildes o ñ (devuelven None / False sin lanzar nada) y
# «Crear» moría en el primer paso. Se cambian aquí una vez para todo el procesado: el archivo lo abre Python
# y OpenCV solo codifica y descodifica.
def _imread(ruta, flags=cv2.IMREAD_COLOR):
    try:
        datos = np.fromfile(ruta, np.uint8)
    except OSError:
        return None
    return cv2.imdecode(datos, flags) if datos.size else None


def _imwrite(ruta, img, params=()):
    ok, datos = cv2.imencode(os.path.splitext(str(ruta))[1], img, params)
    if ok:
        try:
            datos.tofile(ruta)
        except OSError:
            return False
    return ok


_imread_cv2 = cv2.imread
cv2.imread, cv2.imwrite = _imread, _imwrite


class _ConRespaldo:
    """Sesión DirectML que, si falla al correr (sin memoria, operación no soportada), sigue en el procesador."""

    def __init__(self, ses, cpu):
        self._ses, self._cpu = ses, cpu

    def __getattr__(self, nombre):
        return getattr(self._ses, nombre)

    def run(self, *a):
        try:
            return self._ses.run(*a)
        except Exception as e:
            if self._cpu is None:
                raise
            print(f'   DirectML falla ({type(e).__name__}: {str(e)[:120]}); sigue en el procesador')
            self._ses, self._cpu = self._cpu(), None
            return self._ses.run(*a)


def sesion_onnx(ruta, opciones=None):
    """InferenceSession en la gráfica que haya: CUDA; si no, DirectML (AMD, Intel); si no, el procesador."""
    import onnxruntime as ort
    hay = ort.get_available_providers()
    cpu = lambda: ort.InferenceSession(str(ruta), opciones, providers=['CPUExecutionProvider'])
    if 'CUDAExecutionProvider' in hay:
        return ort.InferenceSession(str(ruta), opciones, providers=['CUDAExecutionProvider', 'CPUExecutionProvider'])
    if 'DmlExecutionProvider' not in hay or 'lama' in os.path.basename(str(ruta)).lower():
        return cpu()   # LaMa: DirectML no sabe uno de sus MatMul (27-12-2026) y abrirlo en balde tarda
    o = opciones or ort.SessionOptions()
    o.enable_mem_pattern = False   # lo pide DirectML
    try:
        ses = ort.InferenceSession(str(ruta), o, providers=[('DmlExecutionProvider', {'performance_preference': 'high_performance',
                                                             'device_filter': 'gpu'}), 'CPUExecutionProvider'])
    except Exception as e:
        print(f'   DirectML no abre {os.path.basename(str(ruta))} ({type(e).__name__}); va por el procesador')
        return cpu()
    return _ConRespaldo(ses, cpu)


def _demo():
    """python studio/__init__.py : rutas con tildes, y para cualquier formato lo mismo que leía OpenCV."""
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        carpeta = os.path.join(d, 'Imágenes ñ 絵')
        os.mkdir(carpeta)
        color = np.random.randint(0, 255, (7, 5, 4), np.uint8)
        casos = {'rgba.png': color, 'color.png': color[..., :3], 'gris.png': color[..., 0],
                 'hondo.png': color[..., 0].astype(np.uint16) * 257, 'FOTO.JPG': color[..., :3]}
        for nombre, img in casos.items():
            ruta, simple = os.path.join(carpeta, 'lámina ' + nombre), os.path.join(d, nombre)
            assert _imwrite(ruta, img) and _imwrite(simple, img), nombre
            for modo in ((), (cv2.IMREAD_GRAYSCALE,), (cv2.IMREAD_UNCHANGED,)):
                esperado = _imread_cv2(simple, *modo)
                assert np.array_equal(_imread(ruta, *modo), esperado), (nombre, modo)
        assert _imread(os.path.join(carpeta, 'no-esta.png')) is None
        open(os.path.join(d, 'vacio.png'), 'wb').close()
        assert _imread(os.path.join(d, 'vacio.png')) is None
        assert _imwrite(os.path.join(d, 'no', 'existe.png'), color) is False
    print('rutas con tildes: bien')


if __name__ == '__main__':
    _demo()
