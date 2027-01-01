"""
Arranque del sidecar de Flor de Noche con GPU.

Ejecuta el sidecar_main.pyc original (extraído del exe empaquetado; mismo bytecode 3.11) con un
Python que tiene torch CUDA y onnxruntime-gpu, junto a la carpeta studio/ parcheada.
El exe empaquetado traía torch+cpu y onnxruntime solo CPU, y la app nunca pide --device cuda.
"""
import faulthandler
import os
import runpy
import sys
import time
from pathlib import Path

aqui = Path(__file__).resolve().parent

# WHY: la app hace estas consultas al arrancar el sidecar. sidecar_main importa rembg y torch antes
# de mirar los argumentos (~50 s en frío en este equipo); se responden aquí con la misma salida
# (un print simple, con la misma prioridad que su main) sin cargar nada.
if '--version' in sys.argv[1:]:
    print('0.1.0')
    sys.exit(0)
if '--python-path' in sys.argv[1:]:
    print(sys.executable)
    sys.exit(0)
if '--models-path' in sys.argv[1:]:
    print(Path(os.environ.get('FLOR_MODELS_DIR') or aqui / 'models'))
    sys.exit(0)

class _Doble:
    """Escribe en el flujo de siempre y además en crear.log."""

    def __init__(self, flujo, log):
        self._flujo, self._log = flujo, log

    def write(self, texto):
        try:
            self._log.write(texto)
            self._log.flush()
        except (OSError, ValueError):
            pass  # el registro nunca para el procesado
        return self._flujo.write(texto)

    def __getattr__(self, nombre):  # flush, reconfigure, isatty... van al flujo real
        return getattr(self._flujo, nombre)


# WHY: solo `prepare` usa la GPU; --version y compañía los consulta la app al arrancar y deben
# responder rápido y con stdout limpio.
if 'prepare' in sys.argv[1:]:
    # WHY: si «Crear» falla, la app solo enseña el código de salida; el motivo se perdía.
    try:
        carpeta = Path(os.environ['LOCALAPPDATA']) / 'FlorDeNoche'
        carpeta.mkdir(parents=True, exist_ok=True)
        log = open(carpeta / 'crear.log', 'w', encoding='utf-8', errors='replace')
        log.write(f'{time.ctime()}  {sys.argv[1:]}\n')
        sys.stdout, sys.stderr = _Doble(sys.stdout, log), _Doble(sys.stderr, log)
        faulthandler.enable(log)  # un cierre nativo de torch u onnxruntime no pasa por sys.stderr
    except (OSError, KeyError):
        pass
    try:
        import torch  # WHY: primero torch: carga las DLL de CUDA/cuDNN que onnxruntime-gpu también usa
        cuda = torch.cuda.is_available()
    except Exception:
        cuda = False
    if cuda:
        # WHY: segmentar.py solo añade CUDAExecutionProvider si esta variable existe.
        os.environ.setdefault('CUDA_VISIBLE_DEVICES', '0')
        # WHY: la app pasa `--device cpu` explícito (no es configurable desde su interfaz), así que
        # el ESRGAN corría en CPU aunque haya GPU. Se reemplaza el valor, no solo se añade.
        i = sys.argv.index('--device') + 1 if '--device' in sys.argv else 0
        if 0 < i < len(sys.argv):
            sys.argv[i] = 'cuda'
        else:
            sys.argv += ['--device', 'cuda']

principal = aqui / 'sidecar_main.pyc'
sys.path.insert(0, str(aqui))
sys.argv[0] = str(principal)
try:   # rehacer un fondo con una pieza que gira: se parte de la lámina sin ella (studio/sin_piezas.py)
    if 'prepare' in sys.argv[1:]:
        v = lambda n: sys.argv.index(n) + 1
        from studio.sin_piezas import lamina
        if limpia := lamina(Path(sys.argv[v('--output-dir')]) / sys.argv[v('--project-name')], sys.argv[v('--image-path')]):
            sys.argv[v('--image-path')] = str(limpia)
            print('   Se parte de la lámina sin la pieza que gira')
except Exception as e:
    print(f'   Pieza que gira: se sigue con la lámina de siempre ({type(e).__name__}: {e})')
runpy.run_path(str(principal), run_name='__main__')
