# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Generar vistas previas de máscaras y anclas sobre la imagen
"""
import cv2
import numpy as np
from PIL import Image
from pathlib import Path

def generar_previews(escena, base_dir, salida_dir):
    salida_dir = Path(salida_dir)
    salida_dir.mkdir(parents=True, exist_ok=True)

    # Cargar imagen base (fondo_sin o cuerpo)
    assets = escena.get('assets', {})
    base_img_path = base_dir / assets.get('fondo', 'fondo_sin.jpg')
    if not base_img_path.exists():
        base_img_path = base_dir / assets.get('cuerpo', 'col_cuerpo.png')

    base = cv2.imread(str(base_img_path))
    if base is None:
        print("   ⚠ No se encontró imagen base para previews")
        return
    h, w = base.shape[:2]

    # 1. Máscaras RGB superpuestas
    for mask_key, label in [('mascaras', 'mascaras_RGB'), ('ropa_mascara', 'ropa_GRIS')]:
        mask_path = base_dir / assets.get(mask_key, '')
        if mask_path.exists():
            mask = cv2.imread(str(mask_path))
            if mask_key == 'ropa_mascara':
                mask = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR)
            overlay = cv2.addWeighted(base, 0.6, mask, 0.4, 0)
            cv2.imwrite(str(salida_dir / f'preview_{label}.png'), overlay)

    # 2. Anclas
    vis = base.copy()
    for name, (x, y) in escena.get('anclas', {}).items():
        cx, cy = int(x * w), int(y * h)
        cv2.circle(vis, (cx, cy), 10, (255, 0, 255), -1)
        cv2.putText(vis, name, (cx + 12, cy), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 0, 255), 2)
    cv2.imwrite(str(salida_dir / 'preview_anclas.png'), vis)

    # 3. Lunas
    vis = base.copy()
    for luna in escena.get('lunas', []):
        cx, cy = int(luna['x'] * w), int(luna['y'] * h)
        r = int(luna['r'] * max(w, h))
        cv2.circle(vis, (cx, cy), r, (0, 255, 255), 2)
    cv2.imwrite(str(salida_dir / 'preview_lunas.png'), vis)

    # 4. Mapa de efectos (qué píxeles afecta cada efecto)
    if 'mascaras' in assets:
        mask = cv2.imread(str(base_dir / assets['mascaras']))
        if mask is not None:
            effect_map = np.zeros((h, w, 3), np.uint8)
            effect_map[:, :, 0] = mask[:, :, 0]  # R = pelo → respiracion/pelo
            effect_map[:, :, 1] = mask[:, :, 1]  # G = agua → agua
            effect_map[:, :, 2] = mask[:, :, 2]  # B = flores → flores
            cv2.imwrite(str(salida_dir / 'preview_efectos_map.png'), effect_map)

    print(f"   Vistas previas generadas en {salida_dir}")