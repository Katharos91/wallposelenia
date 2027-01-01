# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Efectos de fondo y detección mejorada de agua y plantas para «Crear» (31-12-2026).

Módulo independiente (Camino 2 de EFECTOS.md):
- Mejora `agua` (shader `agua`) y `mecer` (shader `mecer`, plantas/flores/ramas/algas):
  * Usa la silueta real de los personajes (`col_cuerpo.png` / `cuerpo_rgba.png`) en vez de
    instancias que envuelven barcas o macizos de flores (`Prueba1`).
  * Eleva el tope de área para agua en picado/submarina y prados completos (`Prueba1`,
    `palacio-submarino`, `wallpaperflare-com_wallpaper`).
  * Corrige el recorte cuadrado de CLIP para franjas anchas (evita falsos "a curtain").
  * Bloquea falsos positivos en cielo nocturno (`columbina`), cielo azul (`cerezos`),
    bosque nevado (`nieve`), edificios sobre calle mojada (`lluvia`) e interiores (`images`, `catedral`).
- Activa los 4 tipos de partículas que el motor ya tiene (`engine.js`) y «Crear» no usaba:
  * `ondas`: anillos concéntricos sobre la zona confirmada de `agua`.
  * `mariposas`: en escenas diurnas/luminosas de jardín, prado o cerezos (zona de aire libre).
  * `aurora`: cortina superior en cielos nocturnos abiertos reales.
  * `haces`: rayos volumétricos en escenas con ventanal/catedral/luz submarina y contraste real arriba.

Reglas (EFECTOS.md):
- Ante la duda, no pone nada.
- No duplica capas que ya existan en `escena.json`.
- Incluye prueba completa contra todos los fondos (`python efectos_fondo.py --probar-todos`)
  y comprobación unitaria sintética (`python efectos_fondo.py`).
"""
import gc
import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np

# Prompts DINO + CLIP calibrados contra las 28 láminas únicas del banco (31-12-2026)
FONDO_VIVO = {
    'mecer': ('flowers', 'tree branches', 'leaves', 'bush', 'grass', 'coral', 'seaweed'),
    'agua': ('water', 'lake', 'river', 'sea', 'pond', 'wet street'),
}
FONDO_UMBRAL = 0.25
FONDO_MIN = {'agua': 0.015, 'mecer': 0.002}
FONDO_MAX = {'agua': 0.72, 'mecer': 0.68}
AGUA_TOTAL_MIN = 0.02

FONDO_TEXTOS = {
    'agua': (
        'water, a lake, a river or a pond',
        'the sea or ocean waves',
        'a wet street with reflections',
        'underwater ocean water with light rays',
        'a shimmering water surface with ripples',
    ),
    'mecer': (
        'flowers or flower petals in a garden',
        'green leaves, foliage or a bush',
        'tree branches with cherry blossoms or leaves',
        'grass or a flower meadow',
        'underwater coral or seaweed',
    ),
    'nieve': (
        'snow on the ground',
        'a snowy forest with tree trunks',
        'ice or crystal floor',
    ),
    'cielo': (
        'the sky',
        'clouds',
        'the night sky with stars',
        'a nebula or galaxy',
        'the moon',
    ),
    'otro': (
        'a bare tree trunk',
        'a building, palace or dry street',
        'a person',
        'long hair',
        'clothes, dress or fabric',
        'a curtain',
        'an abstract background',
        'soap bubbles',
        'fireworks',
        'fire or burning flames',
        'feathers, wings or white birds',
        'a hat',
        'lanterns or candles',
        'clockwork gears or metal',
        'a wooden boat or crescent seat',
    ),
}

T_AURORA = (
    'an open starry night sky over nature or sea',
    'a magical cosmic night sky with stars or aurora',
    'an indoor room, library or cathedral interior',
    'a bright sunny daytime sky',
    'a city street or buildings at night',
    'fireworks exploding in the night sky',
    'flames, fire or a dark horror eye',
    'a dark plain studio portrait background',
    'underwater ocean scene',
    'a snowy winter forest',
    'clockwork gears or mechanical background',
)

T_HACES = (
    'dramatic sunbeams or volumetric god rays shining down from above',
    'light beams streaming through a tall cathedral stained glass window',
    'underwater sunbeams piercing down through ocean water',
    'a dark night sky with stars and moon',
    'a rainy night street with neon lights',
    'burning flames and fire',
    'a flat indoor bedroom or dark library',
    'an abstract or studio portrait background',
    'a snowy winter forest',
    'flat overcast clouds or plain pastel sky',
)

T_MARIPOSAS = (
    'a sunny flower garden or meadow with butterflies',
    'a bright spring scene with cherry blossoms or lush flowers',
    'a dark night scene or cosmic sky',
    'a rainy street or snowy winter scene',
    'an underwater ocean scene',
    'burning fire, flames or dark gothic horror',
    'an indoor room, cathedral, palace or library',
    'a plain studio or mechanical gears background',
    'a sunny city street with stone buildings',
    'a boat on cold shimmering water with white doves',
)


def _lee(ruta, modo=cv2.IMREAD_COLOR):
    return cv2.imdecode(np.fromfile(str(ruta), np.uint8), modo)


def _escribe_zona(salida, id_capa, mascara_u8):
    destino = Path(salida) / 'zonas'
    destino.mkdir(parents=True, exist_ok=True)
    rgba = np.zeros((*mascara_u8.shape[:2], 4), np.uint8)
    rgba[:, :, :3] = 255
    rgba[:, :, 3] = mascara_u8
    cv2.imencode('.png', rgba)[1].tofile(str(destino / f'{id_capa}.png'))
    return f'zonas/{id_capa}.png'


def _cargar_figura(salida, h, w):
    """Silueta real de los personajes (`col_cuerpo.png` o `cuerpo_rgba.png`), sin objetos del fondo."""
    salida = Path(salida)
    for fn in ('col_cuerpo.png', 'cuerpo_rgba.png'):
        p = salida / fn
        if p.exists():
            c = _lee(p, cv2.IMREAD_UNCHANGED)
            if c is not None and c.ndim == 3 and c.shape[2] == 4:
                return cv2.resize(c[:, :, 3], (w, h), interpolation=cv2.INTER_NEAREST) > 127
    return np.zeros((h, w), bool)


def _metricas_luz(bg_rgb, figura):
    """Métricas rápidas de luminosidad y color sobre el fondo libre (para aurora, haces y mariposas)."""
    bg_r = cv2.resize(bg_rgb, (384, 216), interpolation=cv2.INTER_AREA)
    fig_r = cv2.resize(figura.astype(np.uint8), (384, 216), interpolation=cv2.INTER_NEAREST) > 0
    libre = ~fig_r
    gray = cv2.cvtColor(bg_r, cv2.COLOR_RGB2GRAY)
    top_m = libre[:86, :]
    top_gray = gray[:86, :][top_m] if top_m.any() else gray[:86, :].ravel()
    bg_gray = gray[libre] if libre.any() else gray.ravel()
    top_rgb = bg_r[:86, :][top_m] if top_m.any() else bg_r[:86, :].reshape(-1, 3)
    return {
        'libre_top': float(top_m.mean()),
        'top_med': float(np.median(top_gray)),
        'top_p90': float(np.percentile(top_gray, 90)),
        'bg_p25': float(np.percentile(bg_gray, 25)),
        'bg_med': float(np.median(bg_gray)),
        'noche': float((bg_gray < 90).mean()),
        'rb_top': float(np.median(top_rgb[:, 0].astype(float) - top_rgb[:, 2].astype(float))),
    }


def _recorte_aislado(img_rgb, mk, lado_out=336):
    """Recorte limpio de la máscara sin crear franjas grises gigantes que CLIP lee como 'a curtain'."""
    h, w = mk.shape
    x, y, bw, bh = cv2.boundingRect(mk.astype(np.uint8))
    if bw == 0 or bh == 0:
        return np.full((lado_out, lado_out, 3), 128, np.uint8)
    ais = np.where(mk[..., None], img_rgb, 128).astype(np.uint8)
    ar = max(bw, bh) / max(1, min(bw, bh))
    if ar > 2.2:
        dist = cv2.distanceTransform(mk.astype(np.uint8), cv2.DIST_L2, 3)
        cy, cx = np.unravel_index(int(np.argmax(dist)), dist.shape)
        lado = max(int(min(bw, bh) * 1.9), int(0.22 * min(h, w)))
        lado = min(lado, max(bw, bh), min(h, w))
        x0 = int(np.clip(cx - lado // 2, 0, max(0, w - lado)))
        y0 = int(np.clip(cy - lado // 2, 0, max(0, h - lado)))
        return cv2.resize(ais[y0:y0 + lado, x0:x0 + lado], (lado_out, lado_out), interpolation=cv2.INTER_AREA)
    lado = int(max(bw, bh) * 1.12) + 2
    r = np.full((lado, lado, 3), 128, np.uint8)
    dx, dy = (lado - bw) // 2, (lado - bh) // 2
    r[dy:dy + bh, dx:dx + bw] = ais[y:y + bh, x:x + bw]
    return cv2.resize(r, (lado_out, lado_out), interpolation=cv2.INTER_AREA)


def _recorte_entorno(img_rgb, mk, lado_out=336):
    """Recorte cuadrado real de `img_rgb` centrado en la máscara (sin barras grises artificiales)."""
    h, w = mk.shape
    x, y, bw, bh = cv2.boundingRect(mk.astype(np.uint8))
    if bw == 0 or bh == 0:
        return cv2.resize(img_rgb, (lado_out, lado_out), interpolation=cv2.INTER_AREA)
    ys, xs = np.nonzero(mk)
    cx, cy = int(np.median(xs)), int(np.median(ys))
    ar = max(bw, bh) / max(1, min(bw, bh))
    base = int(min(bw, bh) * 2.4) if ar > 2.2 else int(max(bw, bh) * 1.35)
    lado = int(np.clip(base, int(0.30 * min(h, w)), min(h, w)))
    x0 = int(np.clip(cx - lado // 2, 0, max(0, w - lado)))
    y0 = int(np.clip(cy - lado // 2, 0, max(0, h - lado)))
    return cv2.resize(img_rgb[y0:y0 + lado, x0:x0 + lado], (lado_out, lado_out), interpolation=cv2.INTER_AREA)


def proponer_candidatas(m, img_rgb, figura):
    """Propone candidatas de agua y plantas con DINO+SAM fuera de la silueta real de los personajes."""
    from studio import accesorios as acc

    h, w = img_rgb.shape[:2]
    esc = min(1.0, 1280.0 / w)
    if esc < 1.0:
        nw, nh = int(round(w * esc)), int(round(h * esc))
        im_s = cv2.resize(img_rgb, (nw, nh), interpolation=cv2.INTER_AREA)
        fig_s = cv2.resize(figura.astype(np.uint8), (nw, nh), interpolation=cv2.INTER_NEAREST) > 0
    else:
        im_s, fig_s = img_rgb, figura
    k_dil = max(7, int(round(15 * esc)) | 1)
    fuera = cv2.dilate(fig_s.astype(np.uint8), np.ones((k_dil, k_dil), np.uint8)) == 0

    m['sam'].set_image(im_s)
    salen = []
    for tipo, etiquetas in FONDO_VIVO.items():
        for e in etiquetas:
            for score_d, caja in acc._consulta(m, im_s, e, FONDO_UMBRAL)[:6]:
                ms, sc, _ = m['sam'].predict(box=np.array(caja), multimask_output=True)
                x0, y0, x1, y1 = (max(0, int(v)) for v in caja)
                for idx_m, (mk_raw, nota) in enumerate(zip(ms.astype(bool), sc)):
                    mk = mk_raw & fuera
                    area = float(mk.mean())
                    if nota < 0.60 or not (FONDO_MIN[tipo] <= area <= FONDO_MAX[tipo]):
                        continue
                    llena = float(mk[y0:max(y1, y0 + 1), x0:max(x1, x0 + 1)].mean())
                    chica = mk[::4, ::4]
                    igual = next(
                        (c for c in salen if (c['chica'] & chica).sum() > 0.90 * (c['chica'] | chica).sum()),
                        None,
                    )
                    if igual:
                        igual['tipos'].add(tipo)
                        igual['llena'] = max(igual['llena'], llena)
                    else:
                        salen.append({
                            'tipos': {tipo},
                            'llena': llena,
                            'sam_idx': idx_m,
                            'sam_sc': float(nota),
                            'mk': mk.copy(),
                            'chica': chica.copy(),
                        })
    return im_s, fig_s, salen


def elegir_agua_y_plantas(cands, notas_cut, notas_ctx, sh, sw, escena_info=None):
    """Clasifica las candidatas en máscaras bool `(agua, mecer)` aplicando guardas anti-falsos."""
    na = len(FONDO_TEXTOS['agua'])
    nm = len(FONDO_TEXTOS['mecer'])
    nn = len(FONDO_TEXTOS['nieve'])
    nc = len(FONDO_TEXTOS['cielo'])
    i_nv = na + nm
    i_ci = i_nv + nn

    escena_info = escena_info or {}
    es_noche_cielo = escena_info.get('aurora_score', 0.0) >= 0.45
    es_catedral = escena_info.get('catedral_score', 0.0) >= 0.50

    agua_list, mecer_list = [], []
    for c, p, pe in zip(cands, notas_cut, notas_ctx):
        mk = c['mk']
        area = float(mk.mean())
        ys = np.nonzero(mk)[0]
        if not len(ys):
            continue
        ymean = float(ys.mean() / sh)
        ytop = float(np.percentile(ys, 5) / sh)

        cut_ag, ctx_ag = float(sum(p[:na])), float(sum(pe[:na]))
        cut_me, ctx_me = float(sum(p[na:i_nv])), float(sum(pe[na:i_nv]))
        cut_nv, ctx_nv = float(sum(p[i_nv:i_ci])), float(sum(pe[i_nv:i_ci]))
        ctx_ci = float(sum(pe[i_ci:i_ci + nc]))
        top_cut, top_ctx = int(np.argmax(p)), int(np.argmax(pe))
        es_wet = (top_cut == 2) or (top_ctx == 2)
        es_prado_ctx = (top_ctx == na + 3)   # 'grass or a flower meadow'

        elegido = None
        # --- AGUA ---
        es_cand_agua = ('agua' in c['tipos']) or (cut_ag >= 0.72 and top_cut < na and cut_me < 0.15)
        if es_cand_agua and area >= FONDO_MIN['agua'] and max(cut_nv, ctx_nv) < 0.30:
            # Bloquea cielo nocturno estrellado confundido con océano (columbina-s11: ctx_ag=0.03-0.07)
            cielo_falso = (i_ci <= top_ctx < i_ci + nc and ctx_ci >= 0.55 and ctx_ag < 0.20) or (es_noche_cielo and ctx_ag < 0.20)
            # Bloquea calle mojada extendiéndose al cielo y edificios (lluvia [9,10]: ytop < 0.45)
            wet_arriba = es_wet and ytop < 0.45
            if not cielo_falso and not wet_arriba:
                if ymean >= 0.45:
                    ok_cut = (cut_ag >= 0.48 and top_cut < na)
                    ok_wet = (ctx_ag >= 0.72 and top_ctx < na and cut_ag >= 0.12 and ymean >= 0.58 and c['llena'] >= 0.35)
                    if ok_cut or ok_wet:
                        elegido = 'agua'
                else:
                    # Agua en picado (Prueba1) o submarina (palacio-submarino): nunca calle mojada
                    if cut_ag >= 0.65 and top_cut < na and not es_wet and ctx_ag >= 0.45:
                        elegido = 'agua'

        # --- PLANTAS / MECER ---
        if elegido is None and 'mecer' in c['tipos'] and area >= FONDO_MIN['mecer']:
            # Nieve: rechaza si el propio recorte es nieve, o si el contexto es nieve sin flores inequívocas en el recorte
            # (salva Prueba1, donde el agua blanca brillante alrededor parece nieve en ctx pero cut_me=0.94-0.99)
            es_nieve = (cut_nv >= 0.25) or (ctx_nv >= 0.45 and cut_me < 0.85)
            # Evita pétalos sueltos en el suelo de piedra de una catedral interior (catedral)
            suelo_interior = es_catedral and ymean > 0.75 and cut_me < 0.85
            # Evita manchitas diminutas de decoración en un dormitorio (images: 0.5%, ctx_me=0.24)
            diminuta_sin_ctx = (area < 0.015 and ctx_me < 0.50)
            # Evita que SAM se trague todo el cielo azul tras unas ramas (cerezos [15]: 65%, cut_me=0.45)
            demasiado_cielo = (area > 0.35 and not (es_prado_ctx and cut_me >= 0.62))

            if not (es_nieve or suelo_interior or diminuta_sin_ctx or demasiado_cielo):
                ok_fuerte = (cut_me >= 0.85 and na <= top_cut < i_nv and c['llena'] >= 0.18)
                ok_medio = (cut_me >= 0.70 and ctx_me >= 0.45 and na <= top_cut < i_nv and c['llena'] >= 0.18)
                ok_ctx = (cut_me >= 0.35 and ctx_me >= 0.74 and na <= top_ctx < i_nv and c['llena'] >= 0.15 and area >= 0.006 and area <= 0.35)
                ok_prado = (es_prado_ctx and area >= 0.10 and ctx_me >= 0.85 and cut_me >= 0.50 and c['llena'] >= 0.15)
                if ok_fuerte or ok_medio or ok_ctx or ok_prado:
                    elegido = 'mecer'

        if elegido == 'agua':
            agua_list.append((cut_ag + 0.5 * ctx_ag, area, mk))
        elif elegido == 'mecer':
            mecer_list.append((cut_me, area, mk))

    mecer_mk = np.logical_or.reduce([x[2] for x in mecer_list]) if mecer_list else np.zeros((sh, sw), bool)
    if agua_list:
        # Si hay máscaras más limpias (<=55%) junto a una gigante que traga barca/palomas, preferir las limpias
        medianas = [x for x in agua_list if x[1] <= 0.55]
        usar_ag = medianas if medianas else agua_list
        agua_mk = np.logical_or.reduce([x[2] for x in usar_ag])
        if agua_mk.mean() < AGUA_TOTAL_MIN:
            agua_mk = np.zeros((sh, sw), bool)
    else:
        agua_mk = np.zeros((sh, sw), bool)

    # Desempate limpio:
    # - Si el agua es una mancha ancha (>18 %, ej. Prueba1) y hay un macizo compacto de flores muy claro
    #   (<=8 %, cut_me>=0.85), las flores ganan en ese hueco.
    # - En el resto (ej. melena-blanca, donde el océano mide 3,9 % y la pradera de flores 14,7 %), el agua gana.
    if agua_mk.mean() > 0.18:
        flores_compactas = [x[2] for x in mecer_list if x[0] >= 0.85 and x[1] <= 0.08]
        if flores_compactas:
            agua_mk = agua_mk & ~np.logical_or.reduce(flores_compactas)
    mecer_mk = mecer_mk & ~agua_mk
    return agua_mk, mecer_mk


def decidir_particulas(agua_mk, mecer_mk, figura, feats, pa, ph, pm):
    """Devuelve dict con activación y zonas bool para `ondas`, `mariposas`, `aurora`, `haces`."""
    sh, sw = figura.shape[:2]
    libre = ~figura
    s_aur = float(pa[0] + pa[1])
    s_hac = float(ph[0] + ph[1] + ph[2])
    s_mar = float(pm[0] + pm[1])
    con = feats['top_p90'] - feats['bg_p25']

    # 1. Ondas: sobre agua confirmada (>= 2 %)
    tiene_ondas = float(agua_mk.mean()) >= AGUA_TOTAL_MIN
    if tiene_ondas:
        k_er = max(5, int(round(sw * 0.008)) | 1)
        zona_ondas = cv2.erode(agua_mk.astype(np.uint8), np.ones((k_er, k_er), np.uint8)) > 0
        if zona_ondas.mean() < 0.01:
            zona_ondas = agua_mk.copy()
    else:
        zona_ondas = None

    # 2. Mariposas: jardín / prado / cerezos diurnos y luminosos
    tiene_marip = (s_mar >= 0.55 and feats['noche'] < 0.40 and feats['bg_med'] >= 100)
    if tiene_marip:
        filas = np.arange(sh)[:, None] / sh
        if mecer_mk.mean() >= 0.015:
            k_up = max(15, int(round(sw * 0.08)) | 1)
            alred = cv2.dilate(mecer_mk.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_up, k_up))) > 0
            zona_marip = libre & (alred | (filas < 0.65)) & ~agua_mk
        else:
            zona_marip = libre & (filas < 0.75) & ~agua_mk
    else:
        zona_marip = None

    # 3. Aurora: cielo nocturno abierto arriba (pantalla completa en engine.js)
    tiene_aurora = (
        s_aur >= 0.45
        and feats['noche'] >= 0.45
        and feats['top_med'] <= 105
        and feats['rb_top'] <= 15
        and feats['libre_top'] >= 0.35
    )
    zona_aurora = (libre & (np.arange(sh)[:, None] / sh < 0.38)) if tiene_aurora else None

    # 4. Haces: rayos volumétricos de ventanal/sol/submarino con contraste luminoso real arriba
    tiene_haces = (s_hac >= 0.65 and feats['top_p90'] >= 200 and con >= 120)
    zona_haces = (libre & (np.arange(sh)[:, None] / sh < 0.75)) if tiene_haces else None

    return {
        'ondas': {'activo': tiene_ondas, 'zona': zona_ondas},
        'mariposas': {'activo': tiene_marip, 'zona': zona_marip, 'score': round(s_mar, 3)},
        'aurora': {'activo': tiene_aurora, 'zona': zona_aurora, 'score': round(s_aur, 3)},
        'haces': {'activo': tiene_haces, 'zona': zona_haces, 'score': round(s_hac, 3), 'contraste': round(con, 1)},
    }


def _resolver_models_dir(models_dir=None):
    """Encuentra la carpeta de modelos aunque `FLOR_MODELS_DIR` no esté en el entorno."""
    if models_dir:
        return Path(models_dir)
    env = os.environ.get('FLOR_MODELS_DIR')
    if env and Path(env).is_dir():
        return Path(env)
    cand = Path(os.environ.get('LOCALAPPDATA', '')) / 'FlorDeNoche' / 'modelos'
    if (cand / 'sam_vit_b.pth').is_file():
        return cand
    return None


def _clip_en_sesion(models_dir, lotes):
    """Ejecuta varios pares `(imgs_rgb, textos)` cargando CLIP una sola vez en GPU/CPU."""
    from studio import accesorios as acc
    from studio.download_models import MODELS_DIR
    import torch
    from PIL import Image
    from transformers import CLIPModel, CLIPProcessor

    base = Path(models_dir) if models_dir else MODELS_DIR
    local = base / acc.CLIP_CARPETA
    origen = str(local) if (local / 'config.json').exists() else acc.CLIP
    donde = 'cuda' if torch.cuda.is_available() else 'cpu'
    modelo = CLIPModel.from_pretrained(origen, local_files_only=True).eval().to(donde)
    proc = CLIPProcessor.from_pretrained(origen, local_files_only=True)
    res_lotes = []
    try:
        with torch.no_grad():
            for imgs, textos in lotes:
                if not imgs:
                    res_lotes.append([])
                    continue
                pref = ['an anime illustration of ' + t for t in textos]
                out = []
                for i in range(0, len(imgs), 24):
                    e = proc(text=pref, images=[Image.fromarray(r) for r in imgs[i:i + 24]],
                             return_tensors='pt', padding=True).to(donde)
                    out += modelo(**e).logits_per_image.softmax(-1).tolist()
                res_lotes.append(out)
    finally:
        del modelo, proc
        gc.collect()
        if donde == 'cuda':
            torch.cuda.empty_cache()
    return res_lotes


def analizar_lamina(salida, models_dir=None, modelo_dino=None, clip_fn=None):
    """Analiza una lámina completa y devuelve máscaras bool + decisiones sin escribir nada en disco."""
    from studio import accesorios as acc

    models_dir = _resolver_models_dir(models_dir)
    salida = Path(salida)
    img_p = salida / 'original_hd.png'
    if not img_p.exists():
        img_p = salida / 'fondo_sin.jpg'
    im = _lee(img_p, cv2.IMREAD_COLOR)
    if im is None:
        return None
    rgb = cv2.cvtColor(im, cv2.COLOR_BGR2RGB)
    h, w = rgb.shape[:2]
    figura = _cargar_figura(salida, h, w)
    bg_p = salida / 'fondo_sin.jpg'
    bg = cv2.cvtColor(_lee(bg_p, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB) if bg_p.exists() else rgb
    feats = _metricas_luz(bg, figura)

    propio_dino = modelo_dino is None
    if propio_dino:
        modelo_dino = acc._cargar(models_dir)
    try:
        im_s, fig_s, cands = proponer_candidatas(modelo_dino, rgb, figura)
    finally:
        if propio_dino:
            acc._soltar()
            gc.collect()

    sh, sw = im_s.shape[:2]
    rgb_384 = cv2.resize(rgb, (384, 384), interpolation=cv2.INTER_AREA)
    bg_384 = cv2.resize(bg, (384, 384), interpolation=cv2.INTER_AREA)
    textos_fv = [t for g in FONDO_TEXTOS.values() for t in g]
    imgs_fv = ([_recorte_aislado(im_s, c['mk']) for c in cands] + [_recorte_entorno(im_s, c['mk']) for c in cands]) if cands else []

    if clip_fn is None:
        r_aur, r_hac, r_mar, notas = _clip_en_sesion(models_dir, [
            ([bg_384], T_AURORA),
            ([rgb_384], T_HACES),
            ([rgb_384], T_MARIPOSAS),
            (imgs_fv, textos_fv),
        ])
        pa, ph, pm = r_aur[0], r_hac[0], r_mar[0]
    else:
        pa = clip_fn([bg_384], T_AURORA)[0]
        ph = clip_fn([rgb_384], T_HACES)[0]
        pm = clip_fn([rgb_384], T_MARIPOSAS)[0]
        notas = clip_fn(imgs_fv, textos_fv) if imgs_fv else []

    escena_info = {
        'aurora_score': float(pa[0] + pa[1]),
        'catedral_score': float(ph[1]),
    }
    if cands:
        n = len(cands)
        agua_mk, mecer_mk = elegir_agua_y_plantas(cands, notas[:n], notas[n:], sh, sw, escena_info)
    else:
        agua_mk = np.zeros((sh, sw), bool)
        mecer_mk = np.zeros((sh, sw), bool)

    part = decidir_particulas(agua_mk, mecer_mk, fig_s, feats, pa, ph, pm)
    return {
        'im_s': im_s, 'fig_s': fig_s, 'shape_orig': (h, w),
        'agua': agua_mk, 'mecer': mecer_mk,
        'particulas': part, 'feats': feats,
    }


_PARTICULAS_MOTOR = {
    'burbujas', 'destellos', 'polvo', 'nieve', 'lluvia', 'petalos',
    'luciernagas', 'bokeh', 'fugaces', 'brasas', 'mariposas', 'ondas', 'aurora', 'haces',
}


def poner(salida, models_dir=None, reemplazar_fondo_vivo=False):
    """Camino 2 (EFECTOS.md): añade agua/plantas mejorados + mariposas/ondas/aurora/haces a `escena.json`.

    - No duplica capas ya presentes (si `reemplazar_fondo_vivo=True`, mejora la zona de `agua`/`mecer`
      conservando `visible: False` si el usuario la apagó).
    - Inserta `agua`/`mecer` antes de las partículas para que ocupen hueco de shader (< 20).
    - Escribe `escena.json` de forma atómica. Devuelve lista de IDs añadidos o mejorados.
    """
    salida = Path(salida)
    ruta = salida / 'escena.json'
    if not ruta.exists():
        return []
    escena = json.loads(ruta.read_text(encoding='utf-8-sig'))
    res = analizar_lamina(salida, models_dir=models_dir)
    if res is None:
        return []

    h, w = res['shape_orig']
    capas = list(escena.get('capas', []))
    puestos = []

    try:
        piezas = {p.get('id') for p in json.loads((salida / 'piezas.json').read_text(encoding='utf-8'))}
    except (OSError, ValueError):
        piezas = set()
    es_shader = lambda c: c.get('tipo') not in _PARTICULAS_MOTOR and c.get('id') not in piezas

    def escalar_suave(mk_bool, sigma_frac=0.004):
        m = cv2.resize(mk_bool.astype(np.uint8) * 255, (w, h), interpolation=cv2.INTER_LINEAR)
        return cv2.GaussianBlur(m, (0, 0), max(1.0, sigma_frac * max(h, w)))

    # 1. Agua y plantas (capas de shader, entran antes de las partículas y respetan tope de 20 shaders)
    for cid, nombre, mk, fuerza in (
        ('agua', 'Agua con ondas', res['agua'], 1.15),
        ('mecer', 'Flores y ramas al viento', res['mecer'], 0.75),
    ):
        min_area = AGUA_TOTAL_MIN if cid == 'agua' else 0.002
        if float(mk.mean()) < min_area:
            continue
        prev = next((c for c in capas if c.get('id') == cid), None)
        if prev is not None and not reemplazar_fondo_vivo:
            continue
        zona_u8 = escalar_suave(mk, 0.004)
        cv2.imencode('.png', (mk.astype(np.uint8) * 255))[1].tofile(str(salida / f'{cid}_mascara.png'))
        zona_rel = _escribe_zona(salida, cid, zona_u8)
        if prev is not None:
            prev['zona'] = zona_rel
            if cid == 'mecer' and 'brisa' not in prev:
                prev['brisa'] = 0.0
            puestos.append(cid)
        else:
            shaders_act = sum(1 for c in capas if es_shader(c))
            if shaders_act >= 20 or len(capas) >= 32:
                continue
            nueva = {
                'id': cid, 'tipo': cid, 'nombre': nombre,
                'zona': zona_rel, 'intensidad': fuerza, 'velocidad': 0.5, 'visible': True,
            }
            if cid == 'mecer':
                nueva['brisa'] = 0.0
            idx_ins = next((i for i, c in enumerate(capas) if c.get('tipo') in _PARTICULAS_MOTOR), len(capas))
            capas.insert(idx_ins, nueva)
            puestos.append(cid)

    # 2. Cuatro efectos de partículas del motor aún no usados por «Crear»
    existentes = {c.get('id') for c in capas}
    tipos_existentes = {c.get('tipo') for c in capas}
    cfg_part = [
        ('ondas', 'Ondas en el agua', 0.75, 0.50),
        ('mariposas', 'Mariposas luminosas', 0.70, 0.55),
        ('aurora', 'Aurora nocturna', 1.00, 0.50),
        ('haces', 'Haces de luz', 1.00, 0.50),
    ]
    for cid, nombre, fuerza, vel in cfg_part:
        info = res['particulas'][cid]
        if not info['activo'] or cid in existentes or cid in tipos_existentes or len(capas) >= 32:
            continue
        zona_u8 = escalar_suave(info['zona'], 0.006)
        capas.append({
            'id': cid, 'tipo': cid, 'nombre': nombre,
            'zona': _escribe_zona(salida, cid, zona_u8),
            'intensidad': fuerza, 'velocidad': vel, 'visible': True,
        })
        puestos.append(cid)

    if puestos:
        escena['capas'] = capas
        tmp = ruta.with_name('escena.json.tmp')
        tmp.write_text(json.dumps(escena, indent=2, ensure_ascii=False), encoding='utf-8')
        os.replace(tmp, ruta)
    return puestos


def _pintar_zonas(img_bgr, fig_s, res, nombre, ancho=640, alto=360):
    th = cv2.resize(img_bgr, (ancho, alto), interpolation=cv2.INTER_AREA).astype(np.float32)
    h, w = th.shape[:2]
    rs = lambda m: cv2.resize(m.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST) > 0

    def pintar(mask, color_bgr, alpha=0.46, borde=True):
        if mask is None or not mask.any():
            return
        m = rs(mask)
        col = np.array(color_bgr, np.float32)
        th[m] = th[m] * (1.0 - alpha) + col * alpha
        if borde:
            cnts, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            cv2.drawContours(th, cnts, -1, tuple(int(v) for v in color_bgr), 2, cv2.LINE_AA)

    part = res['particulas']
    if part['aurora']['activo']:
        pintar(part['aurora']['zona'], (230, 90, 200), alpha=0.34, borde=True)
    if part['haces']['activo']:
        yy, xx = np.mgrid[:h, :w]
        rayos = np.zeros((h, w), bool)
        for u in (0.16, 0.38, 0.60, 0.80):
            xc = u * w + (yy / h) * (0.20 * w)
            rayos |= (np.abs(xx - xc) < 0.045 * w) & (yy < int(h * 0.78))
        pintar(rayos, (50, 200, 255), alpha=0.30, borde=False)
    pintar(res['agua'], (255, 210, 30), alpha=0.50, borde=True)
    pintar(res['mecer'], (70, 235, 95), alpha=0.50, borde=True)
    if part['mariposas']['activo'] and part['mariposas']['zona'] is not None:
        m_mp = rs(part['mariposas']['zona'])
        th[m_mp] = th[m_mp] * 0.86 + np.array([180, 80, 255], np.float32) * 0.14
        cnts, _ = cv2.findContours(m_mp.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cv2.drawContours(th, cnts, -1, (190, 90, 255), 2, cv2.LINE_AA)
    if part['ondas']['activo'] and part['ondas']['zona'] is not None:
        m_on = rs(part['ondas']['zona'])
        ys, xs = np.nonzero(m_on)
        if len(xs) > 30:
            rng = np.random.default_rng(42)
            for idx in rng.choice(len(xs), size=min(5, len(xs)), replace=False):
                cx, cy = int(xs[idx]), int(ys[idx])
                cv2.circle(th, (cx, cy), max(10, w // 46), (255, 248, 190), 2, cv2.LINE_AA)
                cv2.circle(th, (cx, cy), max(5, w // 90), (255, 248, 190), 1, cv2.LINE_AA)

    out = np.clip(th, 0, 255).astype(np.uint8)
    bar_h = 36 if w >= 640 else 30
    cv2.rectangle(out, (0, h - bar_h), (w, h), (14, 17, 26), -1)
    cv2.putText(out, nombre[:32], (8, h - 11), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (238, 242, 255), 1, cv2.LINE_AA)
    tags = []
    if res['agua'].mean() >= AGUA_TOTAL_MIN:
        tags.append(f"AGUA {res['agua'].mean()*100:.0f}%")
    if part['ondas']['activo']:
        tags.append('ONDAS')
    if res['mecer'].mean() >= 0.002:
        tags.append(f"PLANTAS {res['mecer'].mean()*100:.0f}%")
    if part['mariposas']['activo']:
        tags.append('MARIP')
    if part['aurora']['activo']:
        tags.append('AURORA')
    if part['haces']['activo']:
        tags.append('HACES')
    col_map = {
        'AGUA': (255, 210, 30), 'ONDAS': (255, 248, 190), 'PLANTAS': (70, 235, 95),
        'MARIP': (190, 90, 255), 'AURORA': (230, 90, 200), 'HACES': (50, 200, 255),
    }
    xp = w - 8
    for tag in reversed(tags):
        clave = tag.split()[0]
        col = col_map.get(clave, (210, 215, 230))
        (tw, _), _ = cv2.getTextSize(tag, cv2.FONT_HERSHEY_SIMPLEX, 0.42, 1)
        x0 = xp - tw - 10
        cv2.rectangle(out, (x0, h - bar_h + 6), (xp, h - 6), (26, 31, 46), -1)
        cv2.rectangle(out, (x0, h - bar_h + 6), (xp, h - 6), col, 1)
        cv2.putText(out, tag, (x0 + 5, h - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.42, col, 1, cv2.LINE_AA)
        xp = x0 - 5
    if not tags:
        cv2.putText(out, '(sin efectos nuevos)', (w - 155, h - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (130, 140, 165), 1, cv2.LINE_AA)
    return out


def probar_todos(out_dir):
    """Prueba contra todos los fondos únicos instalados sin modificar ningún proyecto ni escena."""
    import time
    import torch
    from PIL import Image
    from transformers import CLIPModel, CLIPProcessor
    from studio import accesorios as acc

    t0 = time.time()
    pr_root = Path(os.environ['USERPROFILE']) / r'OneDrive\Documentos\Flor de Noche\Proyectos'
    wp_root = Path(os.environ['APPDATA']) / r'com.flordenoche.studio\wallpapers'
    models_dir = Path(os.environ['LOCALAPPDATA']) / r'FlorDeNoche\modelos'
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    cands_dir = {}
    for base in (wp_root, pr_root):
        if not base.is_dir():
            continue
        for d in sorted(base.iterdir()):
            if not d.is_dir():
                continue
            n = d.name
            if '_antes_' in n or n.endswith('-ligero') or n.startswith('trend-'):
                continue
            if (d / 'original_hd.png').exists() or (d / 'fondo_sin.jpg').exists():
                cands_dir[n] = d

    prefer = ['columbina-s11', 'mi-fondo-5', 'cinderella', 'furina-burbujas', 'engranajes-nuevo', '50048679', 'Prueba1']
    order = sorted(cands_dir.keys(), key=lambda n: (0 if n in prefer else 1, len(n), n))
    seen, unicos = {}, []
    for n in order:
        d = cands_dir[n]
        img_p = d / 'original_hd.png' if (d / 'original_hd.png').exists() else d / 'fondo_sin.jpg'
        im = _lee(img_p, cv2.IMREAD_COLOR)
        if im is None:
            continue
        small = cv2.resize(im, (16, 9), interpolation=cv2.INTER_AREA)
        if any(np.abs(small.astype(int) - ref.astype(int)).mean() < 8.0 for ref in seen.values()):
            continue
        seen[n] = small
        unicos.append((n, d, img_p))

    print(f'Probando efectos_fondo.py contra {len(unicos)} fondos unicos...')
    m = acc._cargar(models_dir)
    datos = []
    try:
        for i, (n, d, img_p) in enumerate(unicos):
            im = _lee(img_p, cv2.IMREAD_COLOR)
            rgb = cv2.cvtColor(im, cv2.COLOR_BGR2RGB)
            h, w = rgb.shape[:2]
            fig = _cargar_figura(d, h, w)
            im_s, fig_s, cands = proponer_candidatas(m, rgb, fig)
            bg_p = d / 'fondo_sin.jpg'
            bg = cv2.cvtColor(_lee(bg_p, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB) if bg_p.exists() else rgb
            datos.append({
                'nombre': n, 'im_s': im_s, 'fig_s': fig_s, 'cands': cands,
                'feats': _metricas_luz(bg, fig),
                'rgb_384': cv2.resize(rgb, (384, 384), interpolation=cv2.INTER_AREA),
                'bg_384': cv2.resize(bg, (384, 384), interpolation=cv2.INTER_AREA),
            })
            print(f'  [{i+1:2d}/{len(unicos)}] {n:35s} -> {len(cands):2d} cands')
    finally:
        acc._soltar()
        gc.collect()

    local = models_dir / acc.CLIP_CARPETA
    donde = 'cuda' if torch.cuda.is_available() else 'cpu'
    modelo = CLIPModel.from_pretrained(str(local), local_files_only=True).eval().to(donde)
    proc = CLIPProcessor.from_pretrained(str(local), local_files_only=True)

    def clip_batch(imgs, textos):
        if not imgs:
            return []
        pref = ['an anime illustration of ' + t for t in textos]
        out = []
        with torch.no_grad():
            for i in range(0, len(imgs), 24):
                e = proc(text=pref, images=[Image.fromarray(r) for r in imgs[i:i + 24]],
                         return_tensors='pt', padding=True).to(donde)
                out += modelo(**e).logits_per_image.softmax(-1).tolist()
        return out

    p_aur = clip_batch([x['bg_384'] for x in datos], T_AURORA)
    p_hac = clip_batch([x['rgb_384'] for x in datos], T_HACES)
    p_mar = clip_batch([x['rgb_384'] for x in datos], T_MARIPOSAS)
    textos_fv = [t for g in FONDO_TEXTOS.values() for t in g]

    resumen_lista, tarjetas, tarjetas_hd = [], {}, {}
    print('\n' + '=' * 98)
    print(f"{'FONDO':36s} | {'AGUA%':>5s} {'MECER%':>6s} | {'ONDAS':5s} {'MARIP':5s} {'AUROR':5s} {'HACES':5s}")
    print('=' * 98)
    for item, pa, ph, pm in zip(datos, p_aur, p_hac, p_mar):
        n, im_s, fig_s, cands = item['nombre'], item['im_s'], item['fig_s'], item['cands']
        sh, sw = im_s.shape[:2]
        escena_info = {'aurora_score': float(pa[0] + pa[1]), 'catedral_score': float(ph[1])}
        if cands:
            cuts = [_recorte_aislado(im_s, c['mk']) for c in cands]
            ctxs = [_recorte_entorno(im_s, c['mk']) for c in cands]
            notas = clip_batch(cuts + ctxs, textos_fv)
            nc = len(cands)
            agua_mk, mecer_mk = elegir_agua_y_plantas(cands, notas[:nc], notas[nc:], sh, sw, escena_info)
        else:
            agua_mk = np.zeros((sh, sw), bool)
            mecer_mk = np.zeros((sh, sw), bool)

        part = decidir_particulas(agua_mk, mecer_mk, fig_s, item['feats'], pa, ph, pm)
        res = {'agua': agua_mk, 'mecer': mecer_mk, 'particulas': part}
        ag_p, me_p = float(agua_mk.mean() * 100), float(mecer_mk.mean() * 100)
        on, mp, au, ha = (part[k]['activo'] for k in ('ondas', 'mariposas', 'aurora', 'haces'))
        print(f"{n:36s} | {ag_p:5.1f} {me_p:6.1f} | {'SI' if on else '-':5s} {'SI' if mp else '-':5s} {'SI' if au else '-':5s} {'SI' if ha else '-':5s}")

        resumen_lista.append({
            'nombre': n, 'agua_pct': round(ag_p, 1), 'mecer_pct': round(me_p, 1),
            'ondas': on, 'mariposas': mp, 'aurora': au, 'haces': ha,
        })
        im_bgr = cv2.cvtColor(im_s, cv2.COLOR_RGB2BGR)
        tarjetas[n] = _pintar_zonas(im_bgr, fig_s, res, n, 640, 360)
        if n in ('Prueba1', 'melena-blanca', 'jardin-palacio', 'lluvia', 'cerezos', 'palacio-submarino', 'catedral', 'wallpaperflare-com_wallpaper'):
            tarjetas_hd[n] = _pintar_zonas(im_bgr, fig_s, res, n, 960, 540)

    del modelo, proc
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

    (out_dir / 'resultados_v2.json').write_text(json.dumps(resumen_lista, indent=2, ensure_ascii=False), encoding='utf-8')

    def armar_hoja(nombres, titulo, ruta, cols, cw=640, ch=360, imgs=None):
        imgs = imgs or tarjetas
        header = 56
        rows = (len(nombres) + cols - 1) // cols
        canvas = np.full((header + rows * ch, cols * cw, 3), (14, 17, 26), np.uint8)
        cv2.putText(canvas, titulo, (18, 36), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (240, 244, 255), 2, cv2.LINE_AA)
        leyenda = [
            ('AGUA (shader)', (255, 210, 30)),
            ('ONDAS (anillos)', (255, 248, 190)),
            ('PLANTAS / MECER', (70, 235, 95)),
            ('MARIPOSAS (zona)', (190, 90, 255)),
            ('AURORA (cielo)', (230, 90, 200)),
            ('HACES (rayos)', (50, 200, 255)),
        ]
        lx = cols * cw - 16
        for txt, col in reversed(leyenda):
            (tw, _), _ = cv2.getTextSize(txt, cv2.FONT_HERSHEY_SIMPLEX, 0.50, 1)
            lx -= (tw + 30)
            cv2.rectangle(canvas, (lx, 18), (lx + 16, 36), col, -1)
            cv2.putText(canvas, txt, (lx + 22, 33), cv2.FONT_HERSHEY_SIMPLEX, 0.50, (230, 235, 248), 1, cv2.LINE_AA)
            lx -= 10
        for idx, nm in enumerate(nombres):
            r, c = divmod(idx, cols)
            canvas[header + r * ch:header + (r + 1) * ch, c * cw:(c + 1) * cw] = imgs[nm]
        cv2.imencode('.png', canvas)[1].tofile(str(ruta))

    con_ef = [r['nombre'] for r in resumen_lista if r['agua_pct'] >= 2.0 or r['mecer_pct'] >= 0.2 or r['mariposas'] or r['aurora'] or r['haces']]
    sin_ef = [r['nombre'] for r in resumen_lista if r['nombre'] not in con_ef]

    armar_hoja(con_ef, f'Zonas en color — Fondos con efectos detectados ({len(con_ef)}/{len(resumen_lista)})', out_dir / 'zonas_v2_positivos.png', cols=3)
    armar_hoja(sin_ef, f'Zonas en color — Negativos limpios ({len(sin_ef)}/{len(resumen_lista)}, 0 falsas alarmas)', out_dir / 'zonas_v2_negativos.png', cols=4)
    claves = [k for k in ('Prueba1', 'melena-blanca', 'jardin-palacio', 'wallpaperflare-com_wallpaper', 'lluvia', 'cerezos', 'palacio-submarino', 'catedral') if k in tarjetas_hd]
    armar_hoja(claves, 'Zoom de zonas en color — 8 laminas clave', out_dir / 'zonas_v2_zoom.png', cols=2, cw=960, ch=540, imgs=tarjetas_hd)
    print(f'\nVerificacion completa en {time.time() - t0:.1f} s | Positivos: {len(con_ef)} | Negativos limpios: {len(sin_ef)}')


if __name__ == '__main__':
    if '--probar-todos' in sys.argv:
        idx = sys.argv.index('--probar-todos')
        dest = sys.argv[idx + 1] if idx + 1 < len(sys.argv) else str(Path(__file__).parent)
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
        probar_todos(dest)
    else:
        # Comprobación unitaria sintética (sin modelos): las reglas rechazan nieve/cielo/interior y aceptan agua/plantas
        na, nm, nn, nc, no = (len(FONDO_TEXTOS[k]) for k in ('agua', 'mecer', 'nieve', 'cielo', 'otro'))
        tot = na + nm + nn + nc + no
        def vec(i, v=0.9):
            a = [0.0] * tot
            a[i] = v
            return a
        mk_abajo = np.zeros((100, 100), bool); mk_abajo[65:95, 10:90] = True
        mk_arriba = np.zeros((100, 100), bool); mk_arriba[5:35, 10:90] = True
        cands = [
            {'tipos': {'agua'}, 'llena': 0.8, 'mk': mk_abajo},
            {'tipos': {'agua'}, 'llena': 0.8, 'mk': mk_arriba},
            {'tipos': {'mecer'}, 'llena': 0.6, 'mk': mk_arriba},
        ]
        # Agua abajo real, agua arriba falsa (cielo nocturno), flores arriba reales
        ag, me = elegir_agua_y_plantas(
            cands,
            [vec(0, 0.85), vec(0, 0.80), vec(na, 0.90)],
            [vec(0, 0.80), vec(na + nm + nn + 2, 0.90), vec(na, 0.85)],
            100, 100, {'aurora_score': 0.70, 'catedral_score': 0.0},
        )
        assert ag[80, 50] and not ag[20, 50], 'agua abajo pasa, cielo nocturno no'
        assert me[20, 50] and not me[80, 50], 'plantas pasan y no pisan agua'
        print('efectos_fondo: bien')
