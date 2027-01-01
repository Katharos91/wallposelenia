# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""
Piel, ropa y pelo por modelo (partes.py).
Salida: mascaras.png (R = pelo), ropa_mascara.png (gris), piel_mascara.png (gris)

CASO CONOCIDO SIN ARREGLO (mechones sueltos de bajo contraste): en banco/05-furina, la hebra
de pelo que ondea lejos de la melena principal (celeste pálido sobre fondo de burbujas del
mismo tono) no la detecta el modelo de partes. Probado y descartado: (1) bajar el umbral de
confianza solo para pelo hasta 0.02 — la cobertura casi no cambia (5.7% → 7.2%) porque el
modelo nunca la puntúa como pelo ni por poco, otra clase le gana el argmax; (2) recortar más
ajustado a la cabeza en vez de la figura completa — sube la cobertura (5.7% → 12.8%) pero por
falsos positivos nuevos (pluma del sombrero, borde de burbujas), no por encontrar la hebra real.
Hace falta un modelo mejor entrenado o una heurística de relleno por proximidad a la masa de
pelo detectada, no un ajuste de parámetro.

PROBADO Y DESCARTADO (2026-09-22): portar aquí el refinado del maestro de etiquetado (espejo +
filtro guiado, ver training/etiquetar_personalizacion.py). Medido sobre columbina_4k y fondo.jpeg
tomando isnet-anime como referencia de figura: el espejo baja la cobertura 71.8% → 68.4% y cuesta
el doble de inferencia; con filtro guiado además, 66.7% y el doble de motas. La ventaja del
maestro viene de su multiescala 768/1024, y de eso ya hay equivalente aquí: `_partes_por_instancia`
corre el modelo sobre el recorte de cada figura.

BORRADO (2026-09-22): las máscaras de agua, flores y retrato (melena/franja/iris). Eran rangos HSV
con la ROI clavada a la lámina original de Columbina (`img[:h//2, w//2:]` para el retrato) y NADIE
las leía: generar_escena.py y detectar_lunas.py toman solo el canal del pelo, y el único consumidor
de los canales G/B era un preview de depuración. En cualquier otra ilustración pintaban manchas sin
sentido que encima parecían resultado al mirar los previews.
"""
import cv2
import numpy as np
from pathlib import Path

from studio import partes
from studio.download_models import ensure_model
from studio.accesorios import detectar_accesorios
from studio.personajes import _buscar_cara, _cara_de
from studio.refinar_cuello import refinar_cuello
from studio.refinar_piel import refinar_piel

# Fracción de la imagen por debajo de la cual un componente conexo es una mota y no una zona.
# WHY dos valores: el pelo es lo único con estructura fina de verdad (mechones y puntas sueltas),
# así que lleva un tope 4x más bajo que la piel y la ropa, que son manchas grandes y compactas.
MOTA = 2e-4
MOTA_PELO = 5e-5


def quitar_motas(mask, min_frac=MOTA):
    """Quita los componentes conexos más chicos que `min_frac` de la imagen -> (máscara, nº quitados).

    WHY: el open morfológico de limpiar_mascara mata píxeles sueltos pero deja vivas las manchas
    de 50-300 px, y el modelo de partes instalado trae casi el doble de esas que el original
    (93 contra 55 por lámina, medido con training/medir_cobertura.py). Son justo las que el
    shader acaba ondeando en mitad del vestido o del fondo de la figura.

    ponytail: el tope es relativo a la lámina entera, así que un personaje secundario muy chico
    (en mi-fondo-5 ocupa el 2%) puede perder trozos suyos que sí eran zona. Si eso molesta, pasar
    el tope relativo a la caja de su instancia, que _partes_por_instancia ya tiene a mano.
    """
    n, etiquetas, est, _ = cv2.connectedComponentsWithStats((mask > 127).astype(np.uint8), 8)
    if n <= 1:
        return mask, 0
    chicos = np.flatnonzero(est[1:, cv2.CC_STAT_AREA] < min_frac * mask.size) + 1
    if not len(chicos):
        return mask, 0
    mask = mask.copy()
    mask[np.isin(etiquetas, chicos)] = 0
    return mask, int(len(chicos))


# Islas de piel dentro del pelo (ver islas_a_pelo). Medido en mi-fondo-5: con >= 75 % de pelo
# alrededor salen 113 islas (1.2 % de la figura); con 60 % entraba la piel de la cara bajo el
# flequillo (2 % de la figura, 66 % de pelo alrededor).
ISLA_PELO = 0.75      # fracción mínima de pelo en el anillo alrededor de la isla
ISLA_MAX = 0.005      # una isla no pasa de esta fracción de la figura


def islas_a_pelo(piel, pelo, figura, proteger):
    """Pasa a pelo los trozos chicos de piel rodeados de pelo -> (piel, pelo, px cambiados).

    WHY: el modelo marca como piel manchas claras dentro de los mechones (a la derecha de la cara
    de Navia); dejaban huecos quietos en el pelo que ondea. Una isla chica casi toda rodeada de pelo
    es pelo. `proteger` (piel de las caras, ojos, pestañas) nunca se toca: la cara de Charlotte es
    chica y está rodeada de pelo.
    """
    n, et, est, _ = cv2.connectedComponentsWithStats((piel > 127).astype(np.uint8), 8)
    tope = ISLA_MAX * max(1, int(figura.sum()))
    r = max(3, round(0.0015 * max(piel.shape)))
    k = np.ones((2 * r + 1, 2 * r + 1), np.uint8)
    cambiar = np.zeros(piel.shape, bool)
    for i in range(1, n):
        x, y, w, h, a = est[i]
        if a > tope:
            continue
        x0, y0 = max(0, x - r), max(0, y - r)
        x1, y1 = min(piel.shape[1], x + w + r), min(piel.shape[0], y + h + r)
        comp = et[y0:y1, x0:x1] == i
        if (comp & proteger[y0:y1, x0:x1]).any():
            continue
        anillo = (cv2.dilate(comp.astype(np.uint8), k) > 0) & ~comp & figura[y0:y1, x0:x1]
        if anillo.any() and (pelo[y0:y1, x0:x1][anillo] > 127).mean() >= ISLA_PELO:
            cambiar[y0:y1, x0:x1] |= comp
    n_px = int(cambiar.sum())
    if n_px:
        piel, pelo = piel.copy(), pelo.copy()
        piel[cambiar], pelo[cambiar] = 0, 255
    return piel, pelo, n_px


def accesorios_de_mirada(acc, obj, figura):
    """Lo que Mirada llama accesorio u objeto y es de la figura (bool). Se suma a lo que encuentra Grounding DINO.

    WHY la regla de los objetos: en el fondo también hay (los farolillos de `festival` asoman entre los mechones). Se juntan los
    cercanos y el grupo solo vale si la mitad o más cae dentro de la figura: los farolillos se van, espadas y mochilas se quedan.
    """
    r = max(1, round(0.015 * np.hypot(*figura.shape) / 4))   # a 1/4 de tamaño: el kernel entero tardaría segundos
    obj = obj > 127
    sal = (acc > 127) & figura
    if obj.any():
        # x255 y `> 0`: con 0/1, INTER_AREA redondeaba a 0 una espada de pocos px de ancho y se perdía
        chico = cv2.resize(obj.astype(np.uint8) * 255, [max(1, n // 4) for n in figura.shape[::-1]], interpolation=cv2.INTER_AREA)
        n, et = cv2.connectedComponents(cv2.dilate((chico > 0).astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)))
        et = cv2.resize(et.astype(np.int32).astype(np.float32), figura.shape[::-1], interpolation=cv2.INTER_NEAREST).astype(np.int32)
        todo, dentro = np.bincount(et[obj], minlength=n), np.bincount(et[obj & figura], minlength=n)
        vale = dentro >= 0.5 * np.maximum(todo, 1)
        vale[0] = False
        sal |= obj & figura & vale[et]
    return quitar_motas(sal.astype(np.uint8) * 255)[0] > 127


def completar_figura(cuerpo_path, salida_dir, falta, ala=None):
    """La punta de un ala que el recorte dejó en el fondo pasa a la figura; si no, se queda flotando quieta al moverse el ala."""
    if falta.sum() < 30:
        return False
    cuerpo = cv2.imread(str(cuerpo_path), cv2.IMREAD_UNCHANGED)
    fondo = cv2.imread(str(Path(salida_dir) / 'fondo_sin.jpg'))
    if cuerpo is None or cuerpo.ndim != 3 or cuerpo.shape[2] != 4 or fondo is None:
        return False
    suave = cv2.GaussianBlur(falta.astype(np.float32), (0, 0), 0.8)
    cuerpo[:, :, 3] = np.maximum(cuerpo[:, :, 3], np.round(np.where(falta, np.maximum(suave, 0.55), suave) * 255)).astype(np.uint8)
    r = max(3, round(0.004 * max(falta.shape)))
    if ala is not None:   # el borde viejo del recorte, medio transparente, dejaba una raya cruzando la pluma
        dentro = cv2.erode(ala.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        cuerpo[:, :, 3][dentro & (cv2.dilate(falta.astype(np.uint8), np.ones((4 * r + 1,) * 2, np.uint8)) > 0)] = 255
    hueco = cv2.dilate(falta.astype(np.uint8), np.ones((2 * r + 1,) * 2, np.uint8))
    hueco = cv2.resize(hueco, fondo.shape[1::-1], interpolation=cv2.INTER_NEAREST) > 0
    try:
        from studio.rellenar import rellenar
        relleno = rellenar(fondo, hueco)
        if relleno is None:
            raise ValueError('sin LaMa')
    except Exception as e:
        print(f"   Punta del ala: relleno con Telea ({type(e).__name__}: {e})")
        relleno = cv2.inpaint(fondo, hueco.astype(np.uint8), 5, cv2.INPAINT_TELEA)
    borde = cv2.GaussianBlur(hueco.astype(np.float32), (0, 0), 2)[..., None]
    cv2.imwrite(str(Path(salida_dir) / 'fondo_sin.jpg'), (fondo * (1 - borde) + relleno * borde).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95])
    cv2.imwrite(str(cuerpo_path), cuerpo)
    print(f"   Punta del ala: {int(falta.sum())} px pasan del fondo a la figura")
    return True


def generar_mascaras(cuerpo_path, salida_dir, models_dir=None):
    salida_dir = Path(salida_dir)
    # WHY: sin IMREAD_UNCHANGED se perdía el alfa de col_cuerpo.png, así que el `shape[2] == 4`
    # de más abajo nunca se cumplía y la ropa acababa cubriendo TODO el fondo transparente.
    img = cv2.imread(str(cuerpo_path), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ValueError(f"No se pudo cargar {cuerpo_path}")
    if img.ndim == 3 and img.shape[2] == 4:
        alpha = img[:, :, 3]
        img = cv2.cvtColor(img[:, :, :3], cv2.COLOR_BGR2RGB)
    else:
        img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        alpha = np.full(img.shape[:2], 255, np.uint8)
    h, w = img.shape[:2]
    # WHY: `alpha > 0` contaba el fleco semitransparente que deja el alpha matting, así que
    # las máscaras se derramaban por el fondo. separar_fondo ya binariza en 127; mismo umbral.
    figura = alpha > 127

    # --- Piel, ropa y pelo: un modelo entrenado para las tres clases (ver partes.py) ---
    # WHY: derivar el pelo restando ropa y piel salía invertido. El rubio cae dentro del rango
    # de piel en YCrCb, así que "pelo" acababa siendo la ropa. Aquí cada clase se predice.
    # WHY el de 14 clases si está (08-12-2026): ropa 0,65 -> 0,74 de IoU frente al profesor SAM 3; sin él, el de siempre.
    # Y por delante, si está, la Mirada DINOv2 (15-12-2026). Para volver atrás basta con quitar partes-dino.pt.
    for nombre in ('partes-dino.pt', 'partes-14clases.onnx', 'partes-piel-ropa-pelo.onnx'):
        try:
            modelo_partes = ensure_model(nombre, models_dir)
            break
        except FileNotFoundError:
            if nombre == 'partes-piel-ropa-pelo.onnx':
                raise
    # WHY lámina entera y sin crecer pelo con el de 14 clases (08-12-2026, medido contra el oro de Navia corregido por el
    # usuario, training\medir_oro.py): por instancia baja piel 0,67 -> 0,53 y pelo 0,59 -> 0,44 (entra a 1024 sin deformar,
    # el recorte solo lo saca de lo que vio al entrenar), y el pelo que crece SAM se comía la sombrilla, el hombro y en
    # Columbina el vestido entero. Con los dos cambios la media sube 0,39 -> 0,42. El modelo viejo sigue igual.
    catorce = nombre != 'partes-piel-ropa-pelo.onnx'
    dino = nombre == 'partes-dino.pt'
    partes_ = _partes_por_instancia(img, figura, modelo_partes, salida_dir, models_dir, entera=catorce)
    recortar = lambda m: limpiar_mascara(m, kernel=5, dilate=2) * figura
    piel, motas_piel = quitar_motas(recortar(partes_['piel']))
    # WHY: el dilate de la limpieza se sale del contorno; fuera de la figura el shader
    # estaría desplazando fondo, que es lo que hace que el pelo se vea "pegado".
    ropa_mask, motas_ropa = quitar_motas(recortar(partes_['ropa']))
    # WHY: el pelo lleva su propia limpieza fina (open 3, close para tapar huecos, dilate 1).
    # Con el kernel 5 genérico los mechones sueltos y las puntas desaparecían de la máscara
    # y luego no había nada que ondear en el shader.
    pelo_mask, motas_pelo = quitar_motas(
        limpiar_mascara(partes_['pelo'], kernel=3, dilate=1, close=True) * figura, MOTA_PELO)
    if motas_piel or motas_ropa or motas_pelo:
        print(f"   Motas quitadas: {motas_piel} de piel, {motas_ropa} de ropa, {motas_pelo} de pelo")

    # WHY: el modelo de partes no tiene clase para accesorios y reparte sombrero, gafas o guantes
    # entre pelo, piel y ropa (en mi-fondo-5 el ala del sombrero y el guante ondeaban como pelo).
    # Se detectan aparte sobre cada personaje recortado y se quedan quietos. Ver accesorios.py.
    res = detectar_accesorios(img, figura, salida_dir, models_dir,
                              partes={'pelo': pelo_mask, 'ropa': ropa_mask, 'piel': piel}, crecer=not catorce,
                              ya=accesorios_de_mirada(partes_['accesorio'], partes_['objeto'], figura) if dino else None,
                              cara_mirada=partes_['cara'] > 127 if dino else None)
    acc, caras, pelo_extra = res['accesorios'], res['caras'], res['pelo_extra']
    if res.get('plumas') is not None:
        completar_figura(cuerpo_path, salida_dir, res['plumas'] & ~figura, res['plumas'])
    if acc.any():
        antes = [int((m > 127).sum()) for m in (piel, ropa_mask, pelo_mask)]
        for m in (piel, ropa_mask, pelo_mask):
            m[acc] = 0
        quitado = [a - int((m > 127).sum()) for a, m in zip(antes, (piel, ropa_mask, pelo_mask))]
        print(f"   Accesorios fuera de las zonas: {quitado[0]} px de piel, {quitado[1]} de ropa, "
              f"{quitado[2]} de pelo")
    # WHY antes de refinar_piel: el flequillo que el modelo daba como piel toca la cara y quedaba
    # protegido como si fuera frente. Ya como pelo, la piel de referencia es solo la de verdad.
    if pelo_extra.any():
        pelo_mask[pelo_extra] = 255
        ropa_mask[pelo_extra] = 0
        piel[pelo_extra] = 0
    # WHY la piel de la cara manda sobre el modelo: la barbilla y la boca de Navia, bajo las gafas,
    # salían como ropa. Ojos y pestañas salen de todas las zonas: tienen su propia máscara.
    piel_cara = res['piel_cara']
    if piel_cara.any():
        piel[piel_cara] = 255
        ropa_mask[piel_cara] = 0
        pelo_mask[piel_cara] = 0
    for m in (piel, ropa_mask, pelo_mask):
        m[res['ojos'] | res['pestanas']] = 0

    # WHY antes que refinar_cuello: una tela del tono de la piel (sombrilla, capa) se va entera a
    # "piel" y envenena el muestreo de color; refinar_cuello saca su perfil de piel de esa misma
    # máscara, así que si no se limpia primero calibra contra la tela. Ver refinar_piel.py.
    # WHY TODAS las caras detectadas y no la mejor: refinar_piel nunca toca el trozo de piel que
    # toca la cara, pero solo miraba una. En mi-fondo-5 la mejor era la de Charlotte (0.66) y la
    # cara, el cuello y el hombro de Navia —pegados a la sombrilla crema en un mismo trozo— se
    # fueron a ropa: la piel bajó del 28% al 4% de la figura y la cara habría ondeado como tela.
    # refinar_piel además parte la piel por el trazo del dibujo, así que la sombrilla ya no va en
    # el mismo trozo que la cara.
    cara = np.zeros(figura.shape, bool)
    for c in caras:
        una = _cara_de(figura, [c], piel)
        if una:
            x, y, bw, bh, sub = una
            cara[y:y + bh, x:x + bw] |= sub
    cara |= piel_cara
    if not cara.any():
        cara = _buscar_cara(figura, piel, pelo_mask)
    # WHY no con DINOv2: ya separa piel y tela, y este paso le borraba el brazo entero a melena-blanca (piel 9 % -> 2 %).
    if not dino:
        piel, ropa_mask, degradados = refinar_piel(img, figura, piel, ropa_mask, cara)
        if degradados:
            print(f"   Refinado piel/tela: {degradados} px de tela del tono de la piel pasados a ropa")

    # WHY: el argmax del modelo reclama como pelo la piel lisa del cuello y los hombros que queda
    # bajo la melena; al animar, esa piel viaja con el mechón. Ver refinar_cuello.py.
    pelo_antes = pelo_mask
    piel, pelo_mask, cambiados = refinar_cuello(img, piel, pelo_mask)
    # WHY: refinar_cuello es para el cuello y los hombros. Con el flequillo ya decidido como pelo
    # (liso, claro, junto a la frente) lo moteaba de piel: en Navia devolvía 95 000 px en vez de
    # 26 000. No deshace lo que SAM y el análisis de la cara ya decidieron que es pelo.
    volver = pelo_extra & (pelo_antes > 127) & (pelo_mask <= 127)
    if volver.any():
        pelo_mask, piel = pelo_mask.copy(), piel.copy()
        pelo_mask[volver], piel[volver] = 255, 0
        cambiados -= int(volver.sum())
    if cambiados:
        print(f"   Refinado pelo/cuello: {cambiados} px devueltos a piel")

    proteger = cv2.dilate((piel_cara | res['ojos'] | res['pestanas']).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    piel, pelo_mask, n_islas = islas_a_pelo(piel, pelo_mask, figura, proteger)
    if n_islas:
        print(f"   Islas de piel dentro del pelo pasadas a pelo: {n_islas} px")

    # WHY sigue siendo una imagen de 3 canales con el pelo en R aunque G y B queden a cero: es lo
    # que leen generar_escena.py y detectar_lunas.py (`mascaras_png[:, :, 2]` sobre un cv2.imread,
    # que entrega BGR). Cambiar el formato obligaría a tocar el sidecar compilado.
    mascaras_rgb = np.zeros((h, w, 3), np.uint8)
    mascaras_rgb[:, :, 0] = pelo_mask
    cv2.imwrite(str(salida_dir / 'mascaras.png'), cv2.cvtColor(mascaras_rgb, cv2.COLOR_RGB2BGR))
    print(f"   mascaras.png guardado (R=pelo)")

    # --- Ropa: vestido/cola/velo (gris), ya calculada arriba ---
    cv2.imwrite(str(salida_dir / 'ropa_mascara.png'), ropa_mask)
    print(f"   ropa_mascara.png guardado")

    # WHY: la piel la necesita detectar_lunas para situar cabeza y ojos de cada personaje.
    cv2.imwrite(str(salida_dir / 'piel_mascara.png'), piel)
    print(f"   piel_mascara.png guardado")

    # Mechones con física propia (mechones.py): necesita el pelo ya guardado. Si falla, sin mechones.
    from studio.mechones import detectar_y_guardar
    detectar_y_guardar(salida_dir, models_dir)

    return {
        'mascaras': 'mascaras.png',
        'ropa_mascara': 'ropa_mascara.png',
        'piel_mascara': 'piel_mascara.png',
        'ojos_mascara': 'ojos_mascara.png',
        'pestanas_mascara': 'pestanas_mascara.png',
    }

def _partes_por_instancia(img_rgb, figura, modelo_partes, salida_dir, models_dir, entera=False):
    """Corre el modelo de partes sobre el recorte de CADA cosa y compone el resultado.

    WHY: el modelo entra a 512x512. En una ilustración apaisada el pelo de un personaje ocupa
    poquísimos píxeles de esa entrada y se pierde: medido sobre Furina, la misma región da
    7730 px de pelo desde la imagen completa y 10923 desde su recorte (1.4x). Correrlo por
    instancia le da al pelo la resolución que necesita sin añadir ningún modelo.
    """
    h, w = img_rgb.shape[:2]
    try:
        from studio.instancias import detectar_instancias
        cosas = detectar_instancias(cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR),
                                    ensure_model('instancias-anime.onnx', models_dir))
    except Exception as e:
        print(f"   Partes sobre la imagen completa (sin instancias: {type(e).__name__})")
        cosas = []

    if not cosas or entera:   # con `entera` las instancias se guardan igual: las leen accesorios y lunas
        r = partes.segmentar_partes(img_rgb, modelo_partes)
        for viejo in (Path(salida_dir) / 'instancias').glob('*.png'):   # al rehacer en la misma carpeta no queda el corte anterior
            viejo.unlink()
        for d in instancias_fiables(cosas, r.get('cara')):
            (Path(salida_dir) / 'instancias').mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(Path(salida_dir) / 'instancias' / f"{d['id']}.png"), d['mascara'])
        return r

    # WHY: detectar_lunas las reutiliza en vez de volver a pasar el detector.
    dir_inst = Path(salida_dir) / 'instancias'
    dir_inst.mkdir(parents=True, exist_ok=True)
    total = {k: np.zeros((h, w), np.uint8) for k in ('piel', 'ropa', 'pelo')}
    for d in cosas:
        cv2.imwrite(str(dir_inst / f"{d['id']}.png"), d['mascara'])
        x0, y0, x1, y1 = d['caja'].astype(int)
        mx, my = int((x1 - x0) * 0.06), int((y1 - y0) * 0.06)
        x0, y0 = max(0, x0 - mx), max(0, y0 - my)
        x1, y1 = min(w, x1 + mx), min(h, y1 + my)
        if x1 - x0 < 16 or y1 - y0 < 16:
            continue
        sub = partes.segmentar_partes(img_rgb[y0:y1, x0:x1], modelo_partes)
        propia = d['mascara'][y0:y1, x0:x1] > 127
        for k, m in sub.items():
            # Cada clase se queda dentro de SU cosa: así el pelo de una figura no invade a la otra.
            total[k][y0:y1, x0:x1] |= ((m > 127) & propia).astype(np.uint8) * 255
    return total


def instancias_fiables(cosas, cara):
    """[] si las instancias dejan fuera la cara que ve Mirada: entonces se trabaja con la figura entera.

    WHY (27-12-2026, Cinderella entre llamas): el detector dio como personaje un 76 % de la lámina con solo un 1 % de la
    cara; salió sin parpadeo ni huesos."""
    if not cosas or cara is None or (cara > 127).mean() < 0.002:   # una cara de cuatro píxeles (de espaldas) no decide
        return cosas
    c = cara > 127
    dentro = np.logical_or.reduce([d['mascara'] > 127 for d in cosas])[c].mean()
    if dentro >= 0.5:
        return cosas
    print(f"   Instancias descartadas: solo tienen el {100 * dentro:.0f} % de la cara; se usa la figura entera")
    return []


def limpiar_mascara(mask, kernel=3, dilate=0, close=False):
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kernel, kernel))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, k)
    if close:
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k)
    if dilate > 0:
        kd = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate*2+1, dilate*2+1))
        mask = cv2.dilate(mask, kd)
    return mask


def demo_accesorios():
    """Un objeto de la figura se queda; uno del fondo que asoma un poco por la figura, no."""
    fig = np.zeros((800, 800), bool); fig[200:600, 200:600] = True
    obj = np.zeros((800, 800), np.uint8)
    obj[300:380, 300:380] = 255                              # en la mano
    obj[500:560, 590:780] = 255                              # farolillo del fondo, asoma 10 px
    obj[410:413, 210:500] = 255                              # una espada de 3 px de ancho
    acc = np.zeros((800, 800), np.uint8); acc[220:260, 400:460] = 255
    m = accesorios_de_mirada(acc, obj, fig)
    assert m[340, 340] and m[240, 430] and m[411, 300], 'el objeto de la mano, la espada fina y el accesorio se quedan'
    assert not m[530, 595] and not (m & ~fig).any(), 'el farolillo no es de la figura'
    print('ok: accesorios de Mirada')


def demo_islas():
    """Una mancha de piel en mitad del pelo pasa a pelo; la cara protegida y la piel grande, no."""
    fig = np.ones((300, 300), bool)
    pelo = np.zeros((300, 300), np.uint8); pelo[:150] = 255
    piel = np.zeros((300, 300), np.uint8)
    piel[40:60, 40:60] = 255; pelo[40:60, 40:60] = 0          # isla dentro del pelo
    piel[40:60, 200:220] = 255; pelo[40:60, 200:220] = 0      # igual, pero es una cara protegida
    piel[150:300, :] = 255                                    # piel grande, abajo
    prot = np.zeros((300, 300), bool); prot[40:60, 200:220] = True
    p2, h2, n = islas_a_pelo(piel, pelo, fig, prot)
    assert p2[50, 50] == 0 and h2[50, 50] == 255, 'la isla debía pasar a pelo'
    assert p2[50, 210] == 255, 'la cara protegida no se toca'
    assert p2[250, 150] == 255, 'la piel grande no es una isla'
    print(f'ok: isla a pelo ({n} px), cara y piel grande intactas')


def demo():
    """Las motas se van, la zona grande se queda. El open solo NO las quita: por eso existe esto."""
    m = np.zeros((1000, 1000), np.uint8)
    cv2.rectangle(m, (100, 100), (500, 600), 255, -1)      # zona de verdad: 20% de la imagen
    for x, y in [(700, 200), (800, 400), (650, 700), (900, 850)]:
        cv2.circle(m, (x, y), 8, 255, -1)                  # motas de ~200 px

    tras_open = limpiar_mascara(m, kernel=5)
    assert tras_open[200, 700] == 255, 'el open de 5 px no quita una mota de 16 px de diámetro'

    limpia, n = quitar_motas(tras_open)
    assert n == 4, f'debían irse las 4 motas, se fueron {n}'
    assert limpia[300, 300] == 255, 'la zona grande debe quedarse entera'
    assert limpia[200, 700] == 0 and limpia[850, 900] == 0, 'las motas debían desaparecer'

    # Un componente por encima del tope se queda: el umbral es relativo al tamaño de la imagen,
    # no un "fuera todo lo que sea chico".
    grande = np.zeros((1000, 1000), np.uint8)
    cv2.circle(grande, (500, 500), 12, 255, -1)            # ~450 px > 2e-4 * 1e6 = 200
    _, n2 = quitar_motas(grande)
    assert n2 == 0, 'un componente por encima del tope no es una mota'
    print(f'ok: {n} motas quitadas, zona intacta, y lo que supera el tope se respeta')


if __name__ == '__main__':
    demo()
    demo_islas()
    demo_accesorios()
