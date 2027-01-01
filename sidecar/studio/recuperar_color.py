# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Super-resolución con ESRGAN (anime_6B) + recuperación de color original
"""
import torch
import cv2
import numpy as np
from PIL import Image
from pathlib import Path

class RRDBNet(torch.nn.Module):
    """Arquitectura oficial de Real-ESRGAN (basicsr); anime_6B usa 6 bloques RRDB."""

    def __init__(self, in_nc=3, out_nc=3, nf=64, nb=6, gc=32):
        super().__init__()
        self.conv_first = torch.nn.Conv2d(in_nc, nf, 3, 1, 1)
        self.body = torch.nn.Sequential(*[RRDB(nf, gc) for _ in range(nb)])
        self.conv_body = torch.nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up1 = torch.nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up2 = torch.nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_hr = torch.nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_last = torch.nn.Conv2d(nf, out_nc, 3, 1, 1)
        self.lrelu = torch.nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x):
        feat = self.conv_first(x)
        feat = feat + self.conv_body(self.body(feat))
        feat = self.lrelu(self.conv_up1(torch.nn.functional.interpolate(feat, scale_factor=2, mode='nearest')))
        feat = self.lrelu(self.conv_up2(torch.nn.functional.interpolate(feat, scale_factor=2, mode='nearest')))
        return self.conv_last(self.lrelu(self.conv_hr(feat)))


class RRDB(torch.nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.rdb1 = ResidualDenseBlock(nf, gc)
        self.rdb2 = ResidualDenseBlock(nf, gc)
        self.rdb3 = ResidualDenseBlock(nf, gc)

    def forward(self, x):
        return self.rdb3(self.rdb2(self.rdb1(x))) * 0.2 + x

class ResidualDenseBlock(torch.nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.conv1 = torch.nn.Conv2d(nf, gc, 3, 1, 1)
        self.conv2 = torch.nn.Conv2d(nf + gc, gc, 3, 1, 1)
        self.conv3 = torch.nn.Conv2d(nf + 2*gc, gc, 3, 1, 1)
        self.conv4 = torch.nn.Conv2d(nf + 3*gc, gc, 3, 1, 1)
        self.conv5 = torch.nn.Conv2d(nf + 4*gc, nf, 3, 1, 1)
        self.lrelu = torch.nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x):
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat([x, x1], 1)))
        x3 = self.lrelu(self.conv3(torch.cat([x, x1, x2], 1)))
        x4 = self.lrelu(self.conv4(torch.cat([x, x1, x2, x3], 1)))
        x5 = self.conv5(torch.cat([x, x1, x2, x3, x4], 1))
        # WHY: residual escalado como en basicsr; al revés (x * 0.2 + x5) cada bloque amplifica el ruido
        # y la imagen sale con manchas y texturas falsas.
        return x5 * 0.2 + x

def _cargar_modelo(modelo_path, device):
    model = RRDBNet().to(device)
    state = torch.load(modelo_path, map_location=device)
    model.load_state_dict(state['params_ema'] if 'params_ema' in state else state, strict=True)
    model.eval()
    return model


def _detalle_con_color(sr_rgb, original_rgb):
    """Luminancia nítida de ESRGAN + color del original (ambas imágenes al mismo tamaño).

    WHY: el croma de ESRGAN sobre un JPEG comprimido mete destellos de colores en zonas claras,
    y mezclar con el original desenfocado deja todo borroso."""
    sr_ycc = cv2.cvtColor(sr_rgb, cv2.COLOR_RGB2YCrCb).astype(np.float32)
    orig_ycc = cv2.cvtColor(original_rgb, cv2.COLOR_RGB2YCrCb).astype(np.float32)
    luma = sr_ycc[..., 0] + (cv2.GaussianBlur(orig_ycc[..., 0], (0, 0), 2) - cv2.GaussianBlur(sr_ycc[..., 0], (0, 0), 2))
    ycc = np.dstack([np.clip(luma, 0, 255), orig_ycc[..., 1], orig_ycc[..., 2]]).astype(np.uint8)
    return cv2.cvtColor(ycc, cv2.COLOR_YCrCb2RGB)


def _esrgan_por_bloques(model, rgb, device, bloque=256, margen=16):
    """ESRGAN x4 por bloques con margen, para que imágenes grandes no agoten la memoria."""
    h, w = rgb.shape[:2]
    salida = np.zeros((h * 4, w * 4, 3), np.uint8)
    for y in range(0, h, bloque):
        for x in range(0, w, bloque):
            y0, x0 = max(0, y - margen), max(0, x - margen)
            y1, x1 = min(h, y + bloque + margen), min(w, x + bloque + margen)
            t = torch.from_numpy(rgb[y0:y1, x0:x1].astype(np.float32) / 255.0).permute(2, 0, 1).unsqueeze(0).to(device)
            with torch.no_grad():
                sr = (model(t).clamp(0, 1).squeeze(0).permute(1, 2, 0).cpu().numpy() * 255).astype(np.uint8)
            oy, ox = (y - y0) * 4, (x - x0) * 4
            bh, bw = min(bloque, h - y) * 4, min(bloque, w - x) * 4
            salida[y * 4:y * 4 + bh, x * 4:x * 4 + bw] = sr[oy:oy + bh, ox:ox + bw]
    return salida


def mejorar_imagen(original_path, salida_path, modelo_path, device='cpu', ancho_objetivo=2560):
    """Sube la resolución de TODA la ilustración (fondo y personaje) antes de separarla.

    WHY: con imágenes pequeñas (p. ej. 736 px) el fondo quedaba borroso a pantalla completa aunque
    se mejorara el personaje; mejorar primero la imagen entera sube la calidad de todo."""
    original = cv2.cvtColor(cv2.imread(str(original_path)), cv2.COLOR_BGR2RGB)
    h, w = original.shape[:2]
    # Calidad de la entrada (studio/calidad.py), a calidad.json del proyecto: qué le pasa a la lámina.
    import json
    from studio.calidad import BLOQUES_ALTO, medir
    cal = medir(cv2.cvtColor(original, cv2.COLOR_RGB2BGR), Path(original_path).stat().st_size)
    (Path(salida_path).parent / 'calidad.json').write_text(json.dumps(cal, indent=1, ensure_ascii=False),
                                                           encoding='utf-8')
    print(f"   Calidad de la lámina: {cal['nivel']}")
    for aviso in cal['avisos']:
        print(f"     - {aviso}")
    if w > ancho_objetivo and cal['bloques_jpeg'] > BLOQUES_ALTO:
        # WHY: un JPEG machacado y más grande de lo que hace falta (la Navia: 4000 px en 0.97 MB) tiene
        # menos detalle del que dicen sus píxeles; bajarlo a ancho_objetivo promedia los bloques 8x8 y,
        # de paso, todo el pipeline trabaja con 2.4 veces menos píxeles. Las pantallas son de 1080p.
        tamano = (ancho_objetivo, round(h * ancho_objetivo / w))
        cv2.imwrite(str(salida_path), cv2.cvtColor(cv2.resize(original, tamano, interpolation=cv2.INTER_AREA),
                                                   cv2.COLOR_RGB2BGR))
        print(f"   JPEG muy comprimido: bajado a {tamano[0]}x{tamano[1]} para limpiar los bloques")
        return salida_path
    if w >= ancho_objetivo:
        cv2.imwrite(str(salida_path), cv2.cvtColor(original, cv2.COLOR_RGB2BGR))
        return salida_path
    device = torch.device(device)
    sr = _esrgan_por_bloques(_cargar_modelo(modelo_path, device), original, device)
    if device.type == 'cuda':
        torch.cuda.empty_cache()   # WHY: el modelo ya no existe, pero dejaba hasta 3,4 GB apartados durante todo el recorte
    ancho = min(w * 4, ancho_objetivo)
    tamano = (ancho, round(h * ancho / w))
    sr = cv2.resize(sr, tamano, interpolation=cv2.INTER_AREA)
    original_hd = cv2.resize(original, tamano, interpolation=cv2.INTER_LANCZOS4)
    cv2.imwrite(str(salida_path), cv2.cvtColor(_detalle_con_color(sr, original_hd), cv2.COLOR_RGB2BGR))
    print(f"   Imagen mejorada a {tamano[0]}x{tamano[1]}: {salida_path}")
    return salida_path


def recuperar_color(cuerpo_path, original_path, salida_path, modelo_path, device='cpu'):
    device = torch.device(device)
    model = RRDBNet().to(device)
    state = torch.load(modelo_path, map_location=device)
    model.load_state_dict(state['params_ema'] if 'params_ema' in state else state, strict=True)
    model.eval()

    # Cargar cuerpo (RGBA)
    cuerpo = cv2.imread(str(cuerpo_path), cv2.IMREAD_UNCHANGED)
    # WHY: OpenCV lee en BGR y el modelo espera RGB; sin convertir, el resultado sale con tonos cruzados.
    if cuerpo.shape[2] == 4:
        alpha = cuerpo[:, :, 3]
        cuerpo_rgb = cv2.cvtColor(cuerpo[:, :, :3], cv2.COLOR_BGR2RGB)
    else:
        alpha = None
        cuerpo_rgb = cv2.cvtColor(cuerpo, cv2.COLOR_BGR2RGB)

    # ESRGAN x4
    with torch.no_grad():
        tensor = torch.from_numpy(cuerpo_rgb.astype(np.float32) / 255.0).permute(2, 0, 1).unsqueeze(0).to(device)
        sr = model(tensor).clamp(0, 1)
        sr_np = (sr.squeeze(0).permute(1, 2, 0).cpu().numpy() * 255).astype(np.uint8)

    # Redimensionar a x2 (mitad de x4)
    h, w = sr_np.shape[:2]
    sr_x2 = cv2.resize(sr_np, (w//2, h//2), interpolation=cv2.INTER_LANCZOS4)

    # Recuperar color: el detalle nítido (luminancia) sale de ESRGAN y el color del original.
    # WHY: mezclar con el original desenfocado dejaba la figura borrosa, y el croma de ESRGAN sobre
    # un JPEG comprimido mete destellos de colores en zonas claras como el pelo blanco.
    original = cv2.cvtColor(cv2.imread(str(original_path)), cv2.COLOR_BGR2RGB)
    original_x2 = cv2.resize(original, (sr_x2.shape[1], sr_x2.shape[0]), interpolation=cv2.INTER_LANCZOS4)
    result = _detalle_con_color(sr_x2, original_x2)



    # Aplicar alpha si existe
    if alpha is not None:
        alpha_resized = cv2.resize(alpha, (result.shape[1], result.shape[0]), interpolation=cv2.INTER_LANCZOS4)
        result_rgba = cv2.cvtColor(result, cv2.COLOR_RGB2RGBA)
        result_rgba[:, :, 3] = alpha_resized
        cv2.imwrite(str(salida_path), cv2.cvtColor(result_rgba, cv2.COLOR_RGBA2BGRA))
    else:
        cv2.imwrite(str(salida_path), cv2.cvtColor(result, cv2.COLOR_RGB2BGR))

    print(f"   Color recuperado guardado en: {salida_path}")
    return salida_path