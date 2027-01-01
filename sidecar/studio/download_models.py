# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Ubicación de los modelos de IA. Van empaquetados con la app; nunca se descargan.
"""
import os
from pathlib import Path

# WHY: la app Tauri pasa FLOR_MODELS_DIR (resources/models); en desarrollo se usa python/models.
MODELS_DIR = Path(os.environ.get('FLOR_MODELS_DIR') or Path(__file__).parent.parent / 'models')

MODELS = ['isnet-anime.onnx', 'partes-piel-ropa-pelo.onnx', 'instancias-anime.onnx', 'anime_6B.pth']


def ensure_model(model_name, models_dir=None):
    """Retorna Path al modelo empaquetado o falla con un mensaje claro."""
    model_path = Path(models_dir or MODELS_DIR) / model_name
    if not model_path.exists():
        raise FileNotFoundError(
            f"Falta el modelo {model_name} en {model_path.parent}. Reinstala Flor de Noche Studio."
        )
    return model_path


def ensure_all_models(models_dir=None):
    """Verifica que todos los modelos estén presentes."""
    for name in MODELS:
        ensure_model(name, models_dir)


if __name__ == '__main__':
    ensure_all_models()
    print(f"Modelos OK en {MODELS_DIR}")
