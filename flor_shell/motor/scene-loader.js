// Carga y normaliza escena.json (v18). Las escenas v17 (efectos fijos de Columbina) se abren
// sin capas y conservan sus widgets.
// WHY 12 y no 8 (2026-09-23): con 8 no cabían a la vez pelo, ropa, burbujas, destellos, respiración
// de cada personaje, mirada y parpadeo (se caía la respiración del secundario), ni los accesorios
// con movimiento. El motor lleva tres texturas de zonas (4 capas por textura).
// WHY 16 (2026-09-24): con el kira, los efectos de ambiente, los rayos y el aura no cabían en 12
// (Columbina ya iba por 10). Una textura de zonas más.
export const MAX_CAPAS = 20;
// OJO: una capa de un tipo que no esté aquí se descarta al cargar, sin avisar. Al añadir un tipo al
// motor (TIPO_SHADER / TIPOS_PARTICULA en engine.js), añadirlo también aquí.
export const TIPOS = ['ondular', 'respirar', 'mirada', 'burbujas', 'destellos', 'agua', 'parpadeo', 'polvo', 'tela',
  'nieve', 'lluvia', 'petalos', 'coleta', 'kira', 'luciernagas', 'bokeh', 'fugaces', 'rayos', 'aura', 'mechones', 'espectro', 'mecer', 'giro', 'coreografia', 'secuencia', 'rotar', 'latir',
  'brasas', 'mariposas', 'aurora', 'haces', 'ondas'];

export class SceneLoader {
  static async load(path) {
    const resp = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' });
    if (!resp.ok) throw new Error(`No se pudo cargar ${path}: ${resp.status}`);
    return SceneLoader.validate(await resp.json());
  }

  static validate(s = {}) {
    // Las 20 primeras capas shader usan u_zonasA..E (MAX_CAPAS); efectos 2D añadidos por el usuario pueden vivir hasta 32.
    const capas = (Array.isArray(s.capas) ? s.capas : [])
      .filter((c) => c && c.id && TIPOS.includes(c.tipo))
      .slice(0, 32)
      .map((c) => ({ intensidad: 0.5, velocidad: 0.5, direccion: 0, visible: true, ...c }));
    const lunas = (Array.isArray(s.lunas) ? s.lunas : [])
      .filter((l) => l && typeof l.x === 'number' && typeof l.y === 'number')
      .slice(0, 8)
      .map((l) => ({ r: 0.08, intensidad: 1, ...l }));
    return {
      ...s,
      version: 18,
      assets: { fondo: 'fondo_sin.jpg', cuerpo: 'col_cuerpo.png', ...(s.assets || {}) },
      capas,
      lunas,
      widgets: Array.isArray(s.widgets) ? s.widgets : SceneLoader.widgetsDeV17(s),
    };
  }

  static widgetsDeV17(s) {
    const c = s.controlesPorDefecto || {};
    const widgets = [];
    if (c.reloj !== false) {
      widgets.push({ id: 'reloj', tipo: 'reloj', x: 0.04, y: 0.05, escala: 1, color: '#f4f1ea', formato24: true, segundos: false, fecha: true });
    }
    if (c.musicaWidget) {
      widgets.push({ id: 'musica', tipo: 'musica', x: 0.7, y: 0.8, escala: 1, color: '#f4f1ea', portada: true, barras: true });
    }
    return widgets;
  }
}
