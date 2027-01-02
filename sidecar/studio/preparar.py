#!/usr/bin/env python3
# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Flor de Noche - Estudio CLI
Prepara una ilustración para el motor de wallpaper genérico.
"""

import argparse
import json
import os
import shutil
import sys
import time
from pathlib import Path

from studio.download_models import ensure_model
from studio.segmentar import segmentar
from studio.separar_fondo import separar_fondo
from studio.recuperar_color import mejorar_imagen
from studio.mascaras import generar_mascaras
from studio.detectar_lunas import detectar_lunas
from studio.generar_escena import generar_escena


class ProgressTracker:
    """Avisa cada paso al empezarlo y anota cuánto tardó (queda en crear.log).

    Con `en_json` el aviso es la línea que lee la interfaz: {"type": "progress", "step", "total", "message", "percent"}."""

    def __init__(self, total_steps, en_json=False):
        self.total, self.current, self.en_json, self.nombre = total_steps, 0, en_json, None
        self.start_time = self.step_start = time.time()

    def _cierra(self):
        if self.nombre:
            print(f"   {self.nombre} ({time.time() - self.step_start:.1f}s)", flush=True)
        self.step_start = time.time()

    def _avisa(self, mensaje, pct):
        if self.en_json:
            # el salto delante: si algo dejó una línea a medias, la interfaz descartaría el aviso
            print('\n' + json.dumps({'type': 'progress', 'step': self.current, 'total': self.total,
                                     'message': mensaje, 'percent': pct}), flush=True)
        else:
            print(f"[{self.current}/{self.total}] {mensaje}", flush=True)

    def step(self, nombre):
        self._cierra()
        self.current += 1
        self.nombre = nombre
        self._avisa(nombre + '...', (self.current - 1) / self.total * 100)   # 100 solo al terminar

    def done(self):
        self._cierra()
        self.nombre = None
        print(f"   Completado en {time.time() - self.start_time:.1f}s", flush=True)
        self._avisa('Completado', 100.0)


def main():
    parser = argparse.ArgumentParser(
        prog='flor-estudio',
        description='Prepara arte para el motor Flor de Noche',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Ejemplos:
  flor-estudio preparar arte.jpg --salida ./mi-wallpaper
  flor-estudio preparar arte.png -o ./wallpaper --device cuda
  flor-estudio validar ./mi-wallpaper/escena.json
  flor-estudio editor ./mi-wallpaper/escena.json  # Abre editor visual en navegador
        """
    )
    subparsers = parser.add_subparsers(dest='comando', required=True)

    # Comando preparar
    prep = subparsers.add_parser('preparar', help='Procesa una imagen completa')
    prep.add_argument('imagen', help='Ruta a la ilustración original (JPG/PNG)')
    prep.add_argument('-o', '--salida', default='./wallpaper_out', help='Directorio de salida')
    prep.add_argument('--modelo-isnet', default='auto', help='Modelo ONNX (auto=descargar si falta)')
    prep.add_argument('--modelo-esrgan', default='auto', help='Modelo ESRGAN .pth (auto=descargar si falta)')
    prep.add_argument('--models-dir', default=None, help='Directorio de modelos (default: ./models)')
    prep.add_argument('--device', choices=['cpu', 'cuda'], default='cpu', help='Dispositivo para torch')
    prep.add_argument('--skip-segmentar', action='store_true', help='Saltar segmentación (usa alpha existente)')
    prep.add_argument('--skip-esrgan', action='store_true', help='Saltar super-resolución')
    prep.add_argument('--fuerza-viento', type=float, default=1.0, help='Amplitud base del viento')
    prep.add_argument('--fuerza-ropa', type=float, default=1.0, help='Amplitud base de la ropa')
    prep.add_argument('--no-preview', action='store_true', help='No generar vistas previas PNG')
    prep.add_argument('--verbose', '-v', action='store_true', help='Salida detallada')

    # Comando validar
    val = subparsers.add_parser('validar', help='Valida un escena.json existente')
    val.add_argument('escena', help='Ruta a escena.json')

    # Comando preview
    prev = subparsers.add_parser('preview', help='Genera vistas previas de máscaras/anclas')
    prev.add_argument('escena', help='Ruta a escena.json')
    prev.add_argument('-o', '--salida', default='./previews', help='Directorio de salida')

    # Comando editor (lanza servidor local)
    ed = subparsers.add_parser('editor', help='Abre editor visual en navegador')
    ed.add_argument('escena', help='Ruta a escena.json')
    ed.add_argument('-p', '--puerto', type=int, default=8765, help='Puerto del servidor')
    ed.add_argument('--no-browser', action='store_true', help='No abrir navegador automáticamente')

    args = parser.parse_args()

    if args.comando == 'preparar':
        return cmd_preparar(args)
    elif args.comando == 'validar':
        return cmd_validar(args)
    elif args.comando == 'preview':
        return cmd_preview(args)
    elif args.comando == 'editor':
        return cmd_editor(args)
    return 0


def resolve_model_path(arg_value, model_name, models_dir):
    """Resuelve 'auto' -> descarga, o usa ruta dada."""
    if arg_value == 'auto':
        return ensure_model(model_name, models_dir)
    return Path(arg_value)


def cmd_preparar(args):
    imagen = Path(args.imagen).resolve()
    if not imagen.exists():
        print(f"❌ Imagen no encontrada: {imagen}")
        return 1

    salida = Path(args.salida).resolve()
    salida.mkdir(parents=True, exist_ok=True)

    models_dir = Path(args.models_dir).resolve() if args.models_dir else (Path(__file__).parent.parent / 'models').resolve()

    print(f"🎨 Procesando: {imagen}")
    print(f"📁 Salida: {salida}")
    if args.verbose:
        print(f"📦 Modelos: {models_dir}")
        print(f"⚙️  Device: {args.device}")

    tracker = ProgressTracker(6 if not args.skip_esrgan else 5, getattr(args, 'json', False))

    # 1. Super-resolución de TODA la lámina. Va primero: el resto (y lunas, vuelo, huesos) trabaja sobre original_hd.png.
    if not args.skip_esrgan:
        tracker.step("Mejorando la resolución de la imagen")
        try:
            esrgan_path = resolve_model_path(args.modelo_esrgan, 'anime_6B.pth', models_dir)
            imagen = Path(mejorar_imagen(imagen, salida / 'original_hd.png', str(esrgan_path), args.device))
        except Exception as e:
            print(f"\n❌ Error en ESRGAN: {e}")
            return 1

    # 2. Segmentar
    if not args.skip_segmentar:
        tracker.step("Segmentando figura (rembg)")
        try:
            isnet_path = resolve_model_path(args.modelo_isnet, 'isnet-anime.onnx', models_dir)
            alpha_path = segmentar(imagen, salida / 'alpha.png', str(isnet_path))
        except Exception as e:
            print(f"\n❌ Error en segmentación: {e}")
            return 1
    else:
        tracker.step("Saltando segmentación")
        alpha_path = salida / 'alpha.png'
        if not alpha_path.exists():
            print("❌ No existe alpha.png y --skip-segmentar activado")
            return 1

    # 3. Separar fondo
    tracker.step("Separando fondo y figura")
    try:
        fondo_sin, cuerpo = separar_fondo(imagen, alpha_path, salida)
    except Exception as e:
        print(f"\n❌ Error separando fondo: {e}")
        return 1
    # WHY: la escena siempre referencia col_cuerpo.png; sin él no hay capas ni animación.
    cuerpo_hr = salida / 'col_cuerpo.png'
    shutil.copy2(cuerpo, cuerpo_hr)

    # 4. Generar máscaras
    tracker.step("Generando máscaras")
    try:
        mascaras = generar_mascaras(cuerpo_hr, salida, models_dir=models_dir)
    except Exception as e:
        print(f"\n❌ Error generando máscaras: {e}")
        return 1

    # 5. Detectar lunas y anclas (sin ellas la escena sigue siendo válida)
    tracker.step("Detectando lunas y anclas")
    try:
        lunas, anclas, personajes, instancias = detectar_lunas(imagen, cuerpo_hr, salida, models_dir=models_dir)
    except Exception as e:
        print(f"   Sin lunas ni anclas automáticas: {e}")
        lunas, anclas, personajes, instancias = [], {}, [], []

    # 6. Generar escena.json
    tracker.step("Generando escena.json")
    try:
        escena_path = generar_escena(
            salida=salida,
            assets={
                'fondo': 'fondo_sin.jpg',
                'cuerpo': 'col_cuerpo.png',
                'mascaras': 'mascaras.png',
                'retrato_mascaras': 'retrato_mascaras.png',
                'ropa_mascara': 'ropa_mascara.png',
                'piel_mascara': 'piel_mascara.png',
            },
            anclas=anclas,
            personajes=personajes,
            instancias=instancias,
            lunas=lunas,
            amplitudes={
                'respiracionReal': 1.95,
                'vientoFuerza': args.fuerza_viento,
                'ropa': args.fuerza_ropa,
                'retratoMirada': 1.0,
            },
            efectos=['respiracion', 'pelo', 'agua', 'flores', 'ropa', 'retrato', 'ojos', 'reloj', 'musica', 'clima'],
            generar_previews=not args.no_preview,
        )
    except Exception as e:
        print(f"\n❌ Error generando escena: {e}")
        return 1

    tracker.done()

    print(f"\n✅ Listo. Escena generada en: {escena_path}")
    print(f"📋 Próximos pasos:")
    print(f"   1. Revisa las vistas previas en {salida}/previews/")
    print(f"   2. Edita máscaras/anclas con: flor-estudio editor {escena_path}")
    print(f"   3. Instala en Lively: .\\install.ps1 -WallpaperSource {salida} -WallpaperName {salida.name}")
    print(f"   4. En Lively: selecciona → Personalizar → Restaurar valores")

    return 0


def cmd_validar(args):
    import json
    escena_path = Path(args.escena).resolve()
    if not escena_path.exists():
        print(f"❌ Archivo no encontrado: {escena_path}")
        return 1

    with open(escena_path, 'r', encoding='utf-8') as f:
        escena = json.load(f)

    print(f"✅ {escena_path} es JSON válido")
    print(f"   Versión: {escena.get('version', '?')}")
    print(f"   Assets: {list(escena.get('assets', {}).keys())}")
    print(f"   Anclas: {list(escena.get('anclas', {}).keys())}")
    print(f"   Lunas: {len(escena.get('lunas', []))}")
    print(f"   Efectos: {escena.get('efectos', [])}")
    print(f"   Controles: {list(escena.get('controlesPorDefecto', {}).keys())}")

    # Verificar archivos
    base = escena_path.parent
    all_ok = True
    for key, path in escena.get('assets', {}).items():
        full = base / path
        status = "✅" if full.exists() else "❌"
        if not full.exists():
            all_ok = False
        print(f"   {status} {key}: {path}")

    # Validar estructura básica
    required = ['assets', 'anclas', 'amplitudes', 'efectos']
    for req in required:
        if req not in escena:
            print(f"   ⚠ Falta campo requerido: {req}")
            all_ok = False

    return 0 if all_ok else 1


def cmd_preview(args):
    import json
    from studio.preview import generar_previews
    escena_path = Path(args.escena).resolve()
    salida = Path(args.salida).resolve()
    with open(escena_path, 'r', encoding='utf-8') as f:
        escena = json.load(f)
    generar_previews(escena, escena_path.parent, salida)
    print(f"✅ Vistas previas en: {salida}")
    return 0


def cmd_editor(args):
    """Lanza servidor HTTP local y abre editor en navegador."""
    import http.server
    import socketserver
    import webbrowser
    import threading
    from pathlib import Path

    escena_path = Path(args.escena).resolve()
    if not escena_path.exists():
        print(f"❌ Escena no encontrada: {escena_path}")
        return 1

    base_dir = escena_path.parent
    editor_dir = Path(__file__).parent.parent / 'editor'

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(base_dir), **kwargs)

        def end_headers(self):
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            super().end_headers()

    os.chdir(base_dir)
    port = args.puerto

    def run_server():
        with socketserver.TCPServer(("127.0.0.1", port), Handler) as httpd:
            print(f"🌐 Servidor en http://localhost:{port}/")
            print(f"📁 Sirviendo: {base_dir}")
            print(f"🎨 Editor: http://localhost:{port}/editor/")
            httpd.serve_forever()

    server_thread = threading.Thread(target=run_server, daemon=True)
    server_thread.start()

    time.sleep(0.5)
    editor_url = f"http://localhost:{port}/editor/#{escena_path.relative_to(base_dir)}"
    print(f"🔗 Abriendo editor: {editor_url}")

    if not args.no_browser:
        webbrowser.open(editor_url)

    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\n👋 Servidor detenido")
    return 0


if __name__ == '__main__':
    sys.exit(main())