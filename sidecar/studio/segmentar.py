# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Segmentación de la figura con rembg.

WHY: el modelo es `isnet-anime`, no `isnet-general-use`. El público del producto son
fanart e ilustración de personajes, que es justo para lo que se entrenó isnet-anime;
el general recorta el contorno de la melena en bloque y se come los mechones sueltos.
Pesan lo mismo (176 vs 178 MB), así que el cambio no engorda el instalador.

CASO CONOCIDO SIN ARREGLO: en láminas con efectos ambientales de la misma paleta que el
personaje (burbujas, destellos, aura — ver banco/02-sailormoon y banco/05-furina) isnet-anime
confunde el fondo con la figura; su propia máscara cruda, antes de cualquier alpha matting, ya
los funde en un solo blob. Se probó isnet-general-use como respaldo automático (elegirlo cuando
su máscara cruda forma una silueta sólida) pero en Furina "resuelve" el fondo comiéndose las
piernas y el vestido —confunde su propia piel clara con las burbujas— así que la silueta sólida
no implica silueta correcta. Sin una señal barata que distinga "silueta completa" de "silueta
confiada pero incompleta", cambiar de modelo automáticamente arriesga romper casos que hoy
funcionan. Pendiente: recorte manual de respaldo en el editor para estos casos, no un heurístico.
"""
import os
from pathlib import Path
try:
    from rembg import remove, new_session
    _error_import = None
except Exception as e:  # WHY: en el exe empaquetado falla por dependencias ocultas; conservar la causa real.
    remove = None
    new_session = None
    _error_import = f"{type(e).__name__}: {e}"

_sesiones = {}


def get_session(model_path):
    """Sesión de rembg para el .onnx dado; el nombre del modelo sale del propio archivo."""
    if new_session is None:
        raise RuntimeError("rembg no instalado. pip install rembg onnxruntime")
    nombre = Path(model_path).stem
    if nombre not in _sesiones:
        providers = ['CPUExecutionProvider']
        if os.environ.get('CUDA_VISIBLE_DEVICES'):
            providers.insert(0, 'CUDAExecutionProvider')
        # WHY: rembg busca el .onnx en U2NET_HOME; apuntarlo al modelo empaquetado evita que lo descargue.
        os.environ['U2NET_HOME'] = str(Path(model_path).parent)
        _sesiones[nombre] = new_session(model_name=nombre, providers=providers)
        import onnxruntime as ort
        if 'DmlExecutionProvider' in ort.get_available_providers():   # rembg no deja ajustar la sesión: se le cambia
            from studio import sesion_onnx
            _sesiones[nombre].inner_session = sesion_onnx(model_path)
    return _sesiones[nombre]


# WHY: el alpha matting (pymatting, CPU) resuelve un sistema del tamaño de la franja dudosa del
# trimap; en un 4000×2000 con una sombrilla semitransparente tardó 26 min y 7 GB. A 2048 px de
# lado tarda 2.5 min y, medido contra el completo, difiere en 0.27 % de los píxeles (>32 niveles),
# sin diferencia visible en el borde del sombrero. Las zonas seguras (fondo y figura) se toman de
# la máscara a resolución completa, igual que haría el trimap.
LADO_MATTING = 2048


def _alpha_con_matting(img, modelo_path):
    """Si aun así falta memoria (21-11: 7 GB libres, Chrome y otras apps abiertas), se reintenta a un lado menor, que da un alpha casi
    igual (el borde duro viene de la máscara a resolución completa)."""
    lado = LADO_MATTING
    while True:
        try:
            return _matting_a(img, modelo_path, lado)
        except MemoryError:
            if lado <= 1024:
                raise
            lado = int(lado * 0.75)
            print(f"   sin memoria para el recorte fino: reintento a {lado} px", flush=True)


def _matting_a(img, modelo_path, lado):
    import numpy as np
    from PIL import Image

    w, h = img.size
    s = lado / max(w, h)
    peq = img if s >= 1 else img.resize((round(w * s), round(h * s)), Image.LANCZOS)
    session = get_session(modelo_path)
    gruesa = remove(peq, session=session, only_mask=True)
    mascara = None if s >= 1 else np.array(remove(img, session=session, only_mask=True))
    del session
    _sesiones.clear()   # WHY antes del recorte fino: isnet no se usa más y sumaba su memoria al pico de «Crear»
    alpha = _recorte_fino(np.array(peq.convert('RGB')), np.array(gruesa))
    if mascara is None:
        return Image.fromarray(alpha)

    import cv2
    alpha = cv2.resize(alpha, (w, h), interpolation=cv2.INTER_CUBIC)
    alpha[mascara > 240] = 255
    alpha[mascara < 10] = 0
    return Image.fromarray(alpha)


def _recorte_fino(rgb, mascara):
    """El alpha fino (uint8) de `rgb` a partir de la máscara de isnet (uint8). Da lo mismo, píxel a píxel, que
    `rembg.remove(alpha_matting=True, alpha_matting_erode_size=1).split()[-1]`, con varios GB menos (17-12-2026):
      - pymatting aparta 4 GB fijos para su factorización, haga falta o no: aquí se empieza por poco y se dobla si no cabe;
      - solo cuentan los píxeles dudosos y sus vecinos: se recorta a su caja;
      - no se calcula el color de la figura, que aquí se tiraba.
    WHY umbrales 240 y 10 sin erosión: con erode_size=5 se comía los mechones y las puntas del pelo, que es justo lo que
    después tiene que ondear. Con isnet-anime el borde ya viene limpio."""
    import numpy as np
    from pymatting import estimate_alpha_cf, ichol

    trimap = np.full(mascara.shape, 128 / 255.0)
    trimap[mascara > 240] = 1.0
    trimap[mascara < 10] = 0.0
    ys, xs = np.nonzero(trimap == 128 / 255.0)
    if not len(ys):   # nada dudoso: rembg también devuelve la máscara tal cual (pymatting falla y cae a ella)
        return mascara
    m = 2   # la ventana es de 3x3: más lejos de un píxel dudoso nada influye
    caja = np.s_[max(0, ys.min() - m):ys.max() + m + 1, max(0, xs.min() - m):xs.max() + m + 1]
    if not ((trimap[caja] == 0).any() and (trimap[caja] == 1).any()):
        caja = np.s_[:, :]   # pymatting exige ver fondo y figura

    def factoriza(A):
        hueco, tope = max(1_000_000, 110 * A.shape[0]), int(4e9 / 16)   # medido: 65-105 por píxel dudoso; el tope es el de pymatting
        while True:
            try:
                return ichol(A, max_nnz=min(hueco, tope))
            except ValueError as e:
                if 'max_nnz' not in str(e) or hueco >= tope:
                    raise
                hueco *= 2

    alpha = trimap.copy()
    try:
        alpha[caja] = estimate_alpha_cf(rgb[caja] / 255.0, trimap[caja], preconditioner=factoriza)
    except ValueError:   # como rembg: sin solución, la máscara tal cual
        return mascara
    return np.clip(alpha * 255, 0, 255).astype(np.uint8)


# WHY: isnet-anime no ve la figura oscura sobre fondo oscuro. En la "biblioteca" de FLUX dejó a la
# bruja en el 1.5 % de la imagen (solo el pelo) y en "mercado-neon" perdió entera a la segunda chica.
# Aclarar la imagen (CLAHE + gamma) no lo arregla (1.6 %); el detector de instancias sí las ve, pero
# con el borde a bloques (su proto va a 1/4): el borde lo pone SAM con la caja de la instancia.
# Medido: la instancia perdida cae fuera del alpha en un 80-100 %; en palacio-submarino, bien
# recortada, un 24 % (los bloques del borde), y en festival casi nada.
FUERA_MIN = 0.35
TROZO_MIN = 0.001   # de la imagen


def _trozos_perdidos(a, inst):
    """Lo que falta de una silueta que sí está en el recorte (la lanza de Xiao en la barca): trozos gruesos, no el borde a bloques."""
    import cv2
    import numpy as np
    k = max(3, max(a.shape) // 150)
    falta = cv2.morphologyEx((inst & (a < 128)).astype(np.uint8), cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    n, et, st, _ = cv2.connectedComponentsWithStats(falta)
    return [et == i for i in range(1, n) if st[i, 4] >= TROZO_MIN * a.size]


def _sumar_perdidas(img, alpha, carpeta_modelos, siluetas=None):
    """El alpha con las figuras que isnet no vio. `img` PIL, `alpha` PIL L; devuelve PIL L. En `siluetas` deja las de personajes (bool)."""
    import cv2
    import numpy as np
    from PIL import Image
    from studio.instancias import detectar_instancias

    modelo = Path(carpeta_modelos) / 'instancias-anime.onnx'
    if not modelo.exists():
        return alpha
    rgb = np.array(img.convert('RGB'))
    a = np.array(alpha)
    perdidas, trozos = [], []
    for d in detectar_instancias(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), str(modelo)):
        inst = d['mascara'] > 127
        fuera = (inst & (a < 128)).sum() / max(1, inst.sum())
        print(f"   {d['id']}: {100 * inst.mean():.1f} % de la imagen, {100 * fuera:.0f} % fuera del recorte")
        # las menores del 1 % son transeúntes del fondo (accesorios.PERSONAJE_MIN): se quedan en el fondo
        if inst.mean() < 0.01:
            continue
        if siluetas is not None:
            siluetas.append(inst)
        if fuera > FUERA_MIN:
            perdidas.append(inst)
        else:
            trozos += [(inst, t) for t in _trozos_perdidos(a, inst)]
    if not perdidas and not trozos:
        return alpha

    from studio.accesorios import _cargar, _puntos
    sam = _cargar(carpeta_modelos)['sam']
    sam.set_image(rgb)
    r = max(3, max(a.shape) // 100)
    for inst in perdidas:
        yy, xx = np.nonzero(inst)
        caja = np.array([xx.min(), yy.min(), xx.max(), yy.max()], np.float32)
        pos = _puntos(cv2.erode(inst.astype(np.uint8), np.ones((r, r), np.uint8)) > 0, 5)
        ms, _, _ = sam.predict(point_coords=pos if len(pos) else None,
                               point_labels=np.ones(len(pos)) if len(pos) else None,
                               box=caja, multimask_output=True)
        iou = [(m & inst).sum() / max(1, (m | inst).sum()) for m in ms]
        k = int(np.argmax(iou))
        # SAM solo afina el borde: lo que se sale de la instancia (ensanchada) es SAM desbordándose
        m = ms[k] & (cv2.dilate(inst.astype(np.uint8), np.ones((r, r), np.uint8)) > 0) if iou[k] > 0.6 else inst
        print(f"   figura perdida recuperada: {100 * (m & (a < 128)).mean():.1f} % de la imagen (SAM iou {iou[k]:.2f})")
        a = np.maximum(a, (cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.0) * 255).astype(np.uint8))
    for inst, t in trozos:   # aquí la silueta sola no basta: en Columbina inventa manchas de fondo. SAM tiene que ver una cosa entera ahí
        yy, xx = np.nonzero(t)
        ms, q, _ = sam.predict(point_coords=(pos := _puntos(t, 5)), point_labels=np.ones(len(pos)),
                               box=np.array([xx.min(), yy.min(), xx.max(), yy.max()], np.float32), multimask_output=True)
        ancha = cv2.dilate(inst.astype(np.uint8), np.ones((r, r), np.uint8)) > 0
        buenas = [m > 0 for m, c in zip(ms, q) if c >= PEGADO_SAM and (m & ancha).sum() >= 0.8 * m.sum() and (m & t).sum() >= 0.6 * t.sum()]
        if buenas:
            m = max(buenas, key=lambda m: m.sum()) & ancha
            print(f"   trozo perdido recuperado: {100 * (m & (a < 128)).mean():.1f} % de la imagen")
            a = np.maximum(a, (cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.0) * 255).astype(np.uint8))
    del sam   # WHY: si no, _soltar no puede devolver su memoria
    return Image.fromarray(a)


def segmentar(imagen_path, salida_path, modelo_path):
    if remove is None:
        raise RuntimeError(f"No se pudo cargar rembg ({_error_import})")

    from PIL import Image

    img = Image.open(imagen_path).convert('RGBA')
    alpha = _alpha_con_matting(img, modelo_path)
    alpha = _sumar_perdidas(img, alpha, Path(modelo_path).parent, siluetas := [])
    guardadas = []
    alpha = _sumar_pegados(img, alpha, Path(modelo_path).parent, guardadas)
    from studio.accesorios import _soltar
    _soltar()   # por si _sumar_pegados salió antes de tiempo: Mirada necesita la tarjeta
    alpha = _quitar_sobra(img, alpha, Path(modelo_path).parent, guardadas, siluetas)
    alpha.save(salida_path)
    print(f"   Alpha guardado en: {salida_path}")
    return salida_path


# WHY (11-12-2026): lo que más se pierde de la figura son cosas PEGADAS al personaje que isnet deja fuera: las alas de
# fuego de Ronova (24 % de su figura), la sombrilla de Navia (12 %), el pelo de images extendido sobre la cama (15 %).
# detectar_accesorios no puede verlas: busca solo DENTRO del alpha. Aquí DINO mira la caja de la figura ensanchada, con
# su fondo, y SAM recorta cada caja. Se suma una máscara que queda mayormente DENTRO de la figura (sale de ella, no es
# otra cosa del fondo) y no más grande que PEGADO_FUERA de la figura. Banco de 10 láminas etiquetadas
# (training/figura/banco_figura.py): figura perdida 9,1 % -> 4,9 %, fondo colado 6,0 % -> 7,6 % (flores junto al
# pelo de Columbina). OJO: las alas de Ronova quedan al 72-75 % dentro: con PEGADO_DENTRO 0,75 ya no entran.
# Apagar con FLOR_FIGURA_PEGADOS=0.
PEGADOS = ('hat', 'wings', 'sword', 'weapon', 'umbrella', 'cape', 'tail', 'hair')
PEGADO_DENTRO, PEGADO_FUERA, PEGADO_SAM = 0.7, 0.4, 0.8
PEGADO_MARGEN, PEGADO_LADO, PEGADO_UMBRAL, PEGADO_POR_ETIQUETA = 0.25, 1024, 0.25, 4


def _elegir_pegados(a, mascaras):
    """`a` bool de la figura; `mascaras` [(bool, calidad SAM)]. Devuelve lo que hay que sumar (bool)."""
    import numpy as np
    suma, area = np.zeros_like(a), a.sum()
    for mk, q in mascaras:
        if q >= PEGADO_SAM and (mk & a).sum() >= PEGADO_DENTRO * mk.sum() and (mk & ~a).sum() <= PEGADO_FUERA * area:
            suma |= mk
    return suma & ~a


def _sumar_pegados(img, alpha, carpeta_modelos, guardadas=None):
    """El alpha con lo pegado a la figura que isnet no vio. `img` PIL, `alpha` PIL L; devuelve PIL L.
    En la lista `guardadas` deja (caja, [(máscara de SAM, calidad, nota de DINO)] de alas, armas, sombrillas y capas, [sombreros]), para _quitar_sobra."""
    import cv2
    import numpy as np
    from PIL import Image
    if os.environ.get('FLOR_FIGURA_PEGADOS', '1') == '0':
        return alpha
    a = np.array(alpha); fig = a >= 128
    if not fig.any():
        return alpha
    try:
        from studio.accesorios import _cargar, _consulta, _soltar
        m = _cargar(carpeta_modelos)
    except Exception as e:      # sin DINO/SAM instalados: el alpha de siempre
        print(f"   Sin buscar lo pegado a la figura ({type(e).__name__}: {e})")
        return alpha
    rgb = np.array(img.convert('RGB')); h, w = a.shape
    try:   # todo dentro: una figura de 1 px daba una caja vacía
        ys, xs = np.nonzero(fig); bw, bh = np.ptp(xs), np.ptp(ys)
        x0, x1 = max(0, int(xs.min() - PEGADO_MARGEN * bw)), min(w, int(xs.max() + PEGADO_MARGEN * bw))
        y0, y1 = max(0, int(ys.min() - PEGADO_MARGEN * bh)), min(h, int(ys.max() + PEGADO_MARGEN * bh))
        s = min(1, PEGADO_LADO / max(x1 - x0, y1 - y0))
        peq = cv2.resize(rgb[y0:y1, x0:x1], None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        m['sam'].set_image(peq); mascaras = []; intocables = []; cabeza = []
        for e in dict.fromkeys(PEGADOS + INTOCABLES):
            cosas = _consulta(m, peq, e, INTOCABLE_UMBRAL if guardadas is not None and e in INTOCABLES else PEGADO_UMBRAL)
            for i, (nota, b) in enumerate(cosas[:INTOCABLE_POR_ETIQUETA]):
                b = np.array(b, np.float32)
                if e in PEGADOS and i < PEGADO_POR_ETIQUETA and nota >= PEGADO_UMBRAL:
                    ms, q, _ = m['sam'].predict(box=b, multimask_output=False)
                    mk = np.zeros((h, w), bool)
                    mk[y0:y1, x0:x1] = cv2.resize(ms[0].astype(np.uint8), (x1 - x0, y1 - y0), interpolation=cv2.INTER_NEAREST) > 0
                    mascaras.append((mk, float(q[0])))
                    if e == 'hat' and q[0] >= PEGADO_SAM:   # los cuernos de Ganyu: ni las siluetas ni Mirada los ven, y DINO los llama sombrero
                        cabeza.append(ms[0])
                if guardadas is not None and e in INTOCABLES:
                    ms, q, _ = m['sam'].predict(box=b, multimask_output=True)
                    intocables += [(x, float(c), float(nota)) for x, c in zip(ms, q) if c >= PEGADO_SAM]
        if guardadas is not None:
            guardadas.append(((x0, y0, x1, y1), intocables, cabeza))
    except Exception as e:      # WHY: antes un fallo aquí (p. ej. sin memoria en la gráfica) tiraba el «Crear» entero
        print(f"   Sin buscar lo pegado a la figura ({type(e).__name__}: {e})")
        return alpha
    finally:
        _soltar()
    nuevo = _elegir_pegados(fig, mascaras)
    if nuevo.any():
        print(f"   pegado a la figura recuperado: {100 * nuevo.mean():.1f} % de la imagen")
        a = np.maximum(a, (cv2.GaussianBlur(nuevo.astype(np.float32), (0, 0), 1.0) * 255).astype(np.uint8))
    return Image.fromarray(a)


# WHY (19-12-2026): el recorte se llevaba fondo con la figura (las rosas de dos-caballeras, la luna de columbina, el paisaje
# entero de las láminas con marco). Mirada casi no confunde fondo con figura (1-3 % frente a 18-39 % del recorte), así que se
# quita lo del recorte que queda lejos de todo lo que ella ve, salvo alas, armas, sombrillas y capas, que a veces no ve.
# Medido y elegido en las mismas láminas (training/kaggle_s5/recorte/LEEME.md). Apagar con FLOR_FIGURA_SOBRA=0.
INTOCABLES, INTOCABLE_POR_ETIQUETA = ('wings', 'sword', 'weapon', 'staff', 'umbrella', 'cape'), 8
INTOCABLE_TAM, INTOCABLE_VISTO = 0.25, 0.01        # más grande que 1/4 de la figura suele ser la figura entera o el fondo
# el ala de la cabeza de Columbina saca 0,21: con nota baja vale solo si Mirada ya reconoce un 30 % (sale de la figura)
INTOCABLE_UMBRAL, INTOCABLE_VISTO_BAJA = 0.2, 0.3
SOBRA_LEJOS, SOBRA_MIN, SOBRA_MARGEN = 0.02, 0.15, 0.005   # distancias en fracción del lado largo
SOBRA_MOTA, SOBRA_FIA, SOBRA_LADO = 0.005, 0.3, 1600


def _sin_sobra(fig, visto, intocables):
    """`fig` figura de hoy, `visto` lo que Mirada reconoce, `intocables` [(bool, calidad SAM, nota DINO)]. La figura limpia, o None = dejarla."""
    import cv2
    import numpy as np
    area = fig.sum()
    if not area or not visto.any():
        return None
    lejos = cv2.distanceTransform((~visto).astype(np.uint8), cv2.DIST_L2, 5) / max(fig.shape)
    salva = np.zeros_like(fig)
    for mk, q, nota in intocables:
        t = mk.sum(); toca = INTOCABLE_VISTO if nota >= PEGADO_UMBRAL else INTOCABLE_VISTO_BAJA
        if q >= PEGADO_SAM and 0 < t <= INTOCABLE_TAM * area and (mk & fig).sum() >= PEGADO_DENTRO * t and (mk & visto).sum() >= toca * t:
            salva |= mk
    # lo intocable no cuenta como sobra: a Remielle, que solo tiene «de más» las alas, no se la toca
    if (fig & ~salva & (lejos > SOBRA_LEJOS)).sum() <= SOBRA_MIN * area:
        return None
    queda = (fig & (salva | (lejos < SOBRA_MARGEN))) | visto
    _, et = cv2.connectedComponents(queda.astype(np.uint8))
    n = np.bincount(et.ravel()); n[0] = 0
    queda = (n >= SOBRA_MOTA * n.max())[et]
    # Mirada solo sabe de personas: si casi toda la figura le es ajena (un dragón, un robot) no es fondo, es que no la entiende
    return queda if (queda & fig).sum() >= SOBRA_FIA * area else None


# WHY (24-12-2026): _sin_sobra solo salta con mucho fondo pegado y no veía la ciudad junto a Ganyu, la cubierta de la barca ni las cintas
# junto a Hu Tao: se movían con el personaje. Lo que no cubren ni las siluetas ni Mirada (un «objeto» solo si toca una silueta:
# un farol suelto no) ni las alas/armas es fondo. El borde nuevo lo pone el matting, no la silueta, que va a bloques. Apagar con FLOR_FIGURA_SILUETAS=0.
CUBRE_LEJOS, CUBRE_BANDA, CUBRE_TOPE = 0.008, 0.005, 0.45   # fracción del lado largo (dos) y de la figura


def _fondo_pegado(fig, siluetas, persona, objeto, salva):
    """bool de lo que sobra en `fig` según `siluetas` [bool], lo que Mirada ve como `persona` y como `objeto`, y `salva` (alas, armas), o None = no tocar."""
    import cv2
    import numpy as np
    if not siluetas or not fig.any():
        return None
    sil = np.any(siluetas, axis=0); et = cv2.connectedComponents((objeto & fig).astype(np.uint8))[1]; t = np.bincount(et.ravel())
    dentro = np.bincount(et[sil], minlength=len(t)) >= 0.2 * t; dentro[0] = False
    cubre = sil | persona | dentro[et] | salva
    sobra = fig & ~cubre
    lejos = cv2.distanceTransform((~cubre).astype(np.uint8), cv2.DIST_L2, 5) / max(fig.shape)
    n, et = cv2.connectedComponents(sobra.astype(np.uint8))
    gordo = np.zeros(n, bool); gordo[np.unique(et[sobra & (lejos > CUBRE_LEJOS)])] = True   # lo que solo asoma del borde es pelo o velo, no fondo
    sobra = gordo[et]
    return sobra if 0 < sobra.sum() <= CUBRE_TOPE * fig.sum() else None


def _quitar_fondo_pegado(rgb, a, siluetas, persona, objeto, salva):
    """El alpha `a` sin el fondo pegado, con el borde rehecho por matting. `rgb`, `a` a resolución completa; lo demás, a la de `persona`."""
    import cv2
    import numpy as np
    h, w = a.shape; ch, cw = persona.shape
    chica = lambda x: cv2.resize(x.astype(np.uint8), (cw, ch), interpolation=cv2.INTER_NEAREST) > 0
    fig = chica(a >= 128); sobra = _fondo_pegado(fig, [chica(s) for s in siluetas], persona, objeto, salva)
    if sobra is None:
        return a
    r = 2 * max(2, round(CUBRE_BANDA * max(cw, ch))) + 1; disco = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (r, r))
    banda = (cv2.dilate(sobra.astype(np.uint8), disco) > 0) & (cv2.dilate((fig & ~sobra).astype(np.uint8), disco) > 0)
    chico = cv2.resize(a, (cw, ch), interpolation=cv2.INTER_AREA)
    # el velo a medio transparentar que toca lo quitado, y está más cerca de ello que de la figura, también es fondo
    lejos = lambda x: cv2.distanceTransform((~x).astype(np.uint8), cv2.DIST_L2, 5)
    velo = (chico > 3) & (lejos(sobra) < lejos(fig & ~sobra)) & (cv2.dilate((fig & ~sobra).astype(np.uint8), disco) == 0)
    n, et = cv2.connectedComponents((velo | sobra).astype(np.uint8)); toca = np.zeros(n, bool); toca[np.unique(et[sobra])] = True
    sobra = toca[et]
    mascara = np.where(sobra, 0, chico).astype(np.uint8); mascara[banda & (chico >= 10)] = 128
    fino = _recorte_fino(cv2.resize(rgb, (cw, ch), interpolation=cv2.INTER_AREA), mascara)
    toca = cv2.dilate((sobra | banda).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32)
    grande = lambda x: cv2.resize(x.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
    k = grande(toca)
    print(f"   fondo pegado quitado: {100 * (sobra & fig).sum() / fig.sum():.0f} % de la figura")
    return (a * (1 - k) + np.minimum(a, grande(fino)) * k).round().astype(np.uint8)


def _quitar_sobra(img, alpha, carpeta_modelos, guardadas, siluetas=()):
    """El alpha sin el fondo que se coló en la figura. `guardadas` de _sumar_pegados: vacía (sin DINO/SAM) = no se toca nada."""
    import cv2
    import numpy as np
    from PIL import Image
    modelo = Path(carpeta_modelos) / 'partes-dino.pt'
    if os.environ.get('FLOR_FIGURA_SOBRA', '1') == '0' or not guardadas or not modelo.exists():
        return alpha
    try:
        from studio.partes import segmentar_partes
        a = np.array(alpha); h, w = a.shape; s = min(1, SOBRA_LADO / max(h, w)); tam = (max(1, round(w * s)), max(1, round(h * s)))
        chica = lambda x: cv2.resize(x.astype(np.uint8), tam, interpolation=cv2.INTER_NEAREST) > 0
        partes = segmentar_partes(np.array(img.convert('RGB')), str(modelo), piel_olvidada=False)   # la misma lámina que usará mascaras.py; aquí ropa y piel cuentan igual
        partes = {k: cv2.resize(m, tam, interpolation=cv2.INTER_NEAREST) for k, m in partes.items()}
        objeto = partes['objeto'] > 0; persona = np.any([m > 0 for k, m in partes.items() if k not in ('objeto', 'quiza')], axis=0)
        visto = persona | objeto; persona |= partes['quiza'] > 0
        (x0, y0, x1, y1), mascaras, cabeza = guardadas[0]; intocables = []
        c = [round(v * s) for v in (x0, y0, x1, y1)]
        for mk, q, nota in mascaras + [(m, 1.0, 0.0) for m in cabeza] if c[2] > c[0] and c[3] > c[1] else ():
            g = np.zeros((tam[1], tam[0]), bool)
            g[c[1]:c[3], c[0]:c[2]] = cv2.resize(mk.astype(np.uint8), (c[2] - c[0], c[3] - c[1]), interpolation=cv2.INTER_NEAREST) > 0
            intocables.append((g, q, nota))
        fig = chica(a >= 128); queda = _sin_sobra(fig, visto, intocables[:len(intocables) - len(cabeza)])
        if queda is not None:   # WHY (28-12-2026): la pierna de Odette bajo un velo; Mirada solo la da como quiza persona
            queda = queda | (fig & persona)

        def limpia(x):
            if os.environ.get('FLOR_FIGURA_SILUETAS', '1') == '0':
                return Image.fromarray(x)
            fig = chica(x >= 128); salva = np.zeros_like(fig)
            for g, q, _ in intocables:
                if q >= PEGADO_SAM and 0 < g.sum() <= INTOCABLE_TAM * fig.sum() and (g & fig).sum() >= PEGADO_DENTRO * g.sum():
                    salva |= g
            try:
                x = _quitar_fondo_pegado(np.array(img.convert('RGB')), x, siluetas, persona, objeto, salva)
            except Exception as e:   # sin esto se perdería también lo que ya limpió _sin_sobra
                print(f"   Sin quitar el fondo pegado ({type(e).__name__}: {e})")
            return Image.fromarray(x)
        if queda is None:
            return limpia(a)
        disco = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
        # con lo quitado se va el velo a medio transparentar que lo rodea y todo lo que quede a más de ~8 px de la figura;
        # lo añadido, sin los hilos de 1-2 px del contorno de Mirada
        quita = cv2.dilate((fig & ~queda).astype(np.uint8), disco(9)) * ~queda | (cv2.dilate(queda.astype(np.uint8), disco(17)) == 0)
        pone = cv2.morphologyEx((queda & ~fig).astype(np.uint8), cv2.MORPH_OPEN, disco(5))
        suave = lambda x: cv2.GaussianBlur(cv2.resize(x.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR), (0, 0), 1.0)
        nuevo = np.maximum(a * (1 - suave(quita)), suave(pone) * 255).round().astype(np.uint8)
        print(f"   fondo quitado del recorte: {100 * (fig & ~queda).sum() / fig.sum():.0f} % de la figura")
        return limpia(nuevo)
    except Exception as e:      # es una mejora: si falla, el recorte de siempre
        print(f"   Sin limpiar el recorte ({type(e).__name__}: {e})")
        return alpha


if __name__ == '__main__':   # python -m studio.segmentar
    import numpy as np
    cuadro = lambda y0, y1, x0, x1: (lambda z: (z.__setitem__(np.s_[4 * y0:4 * y1, 4 * x0:4 * x1], True), z)[1])(np.zeros((1600, 1600), bool))   # el tamaño de trabajo
    nada = np.zeros((1600, 1600), bool); chica, ciudad, farol = cuadro(100, 300, 100, 200), cuadro(150, 250, 200, 300), cuadro(20, 60, 330, 370)
    pelo = cuadro(100, 300, 198, 201)                          # asoma 4 px de la silueta: es borde, no fondo
    s = _fondo_pegado(chica | ciudad | farol, [chica], chica, farol, nada)
    assert (s == ((ciudad & ~chica) | farol)).all()            # el farol lo ve Mirada, pero no toca a nadie
    assert _fondo_pegado(chica | pelo, [chica], chica, nada, nada) is None
    assert _fondo_pegado(chica | ciudad, [chica], chica, nada, ciudad) is None
    assert _fondo_pegado(chica | ciudad, [chica], chica | ciudad, nada, nada) is None        # ropa que la silueta no vio        # un ala o un arma no se quita
    assert _fondo_pegado(chica | ciudad, [], chica, nada, nada) is None
    rgb = np.where((chica | pelo)[..., None], (220, 60, 60), (40, 60, 200)).astype(np.uint8); a = (chica | pelo | ciudad).astype(np.uint8) * 255
    b = _quitar_fondo_pegado(rgb, a, [chica], chica, nada, nada)
    assert b[800, 600] == 255 and b[800, 1040] < 5 and b[480, 801] > 200        # figura, ciudad y mechón fino junto a la silueta
    print('segmentar OK')
