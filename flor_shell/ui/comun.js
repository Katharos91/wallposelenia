// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
// Nombre visible del programa (24-11-2026). Los textos fijos de las paginas ya lo llevan; esto lo usan los que se arman en JavaScript y Ronova.
var NOMBRE_APP = 'Wallposelenia';
// Como se lee un fondo; su carpeta no cambia, porque temas.json y las escenas la buscan por ese nombre.
// shortcut: titulos a mano para cuatro carpetas con nombre de descarga; si llegan mas, guardar el titulo junto al fondo.
var TITULOS = { '006ktimhgy1ijitx5qylpj34ng2kre87': 'Ojo carmesí', '50048679': 'Alas carmesí', 'images': 'Cuarto rosa', 'images-1': 'Velada' };
var nomFondo = (f) => { if (Object.hasOwn(TITULOS, f)) return TITULOS[f]; const s = f.replace(/[-_]+/g, ' ').trim(); return s ? s[0].toUpperCase() + s.slice(1) : f; };
// La CSP prohibe onerror="..." en el HTML: las imagenes dicen con data-fallo / data-carga que hacer (load y error no burbujean, se oyen en captura).
document.addEventListener('error', (e) => {
  const i = e.target;
  if (!(i instanceof HTMLImageElement)) return;
  const f = i.dataset.fallo;
  if (f === 'ocultar') i.style.display = 'none';
  else if (f === 'invisible') i.style.visibility = 'hidden';
  else if (f === 'quitar') i.remove();
  else if (f === 'sin-miniatura') { const s = document.createElement('span'); s.className = 'sin'; s.textContent = 'sin miniatura'; i.replaceWith(s); }
}, true);
document.addEventListener('load', (e) => {
  const i = e.target;
  if (!(i instanceof HTMLImageElement)) return;
  if (i.dataset.fallo === 'invisible') i.style.visibility = '';
  if (i.dataset.carga === 'quitar-sig') i.nextElementSibling?.remove();
}, true);
// Lo que comparten el menu, la barra y los avisos: la paleta del fondo activo y el cristal con el fondo detras.
window.Flor = (() => {
  const inv = (c, a) => window.__TAURI__.core.invoke(c, a);
  const raiz = document.documentElement.style;
  let fondo = null;

  /** Colores `auto` del fondo activo (datos/paleta.json, los mismos de los widgets) y sus roles Material You como variables CSS. */
  async function paleta() {
    try {
      const p = JSON.parse(await inv('paleta_activa') || 'null');
      if (!p?.rice) return null;
      for (const k of ['panel', 'fg', 'tenue', 'ac', 'ac2', 'ok', 'mal']) if (p.rice[k]) raiz.setProperty('--' + k, p.rice[k]);
      for (const [k, v] of Object.entries(p.roles || {})) raiz.setProperty('--' + k.replace(/_/g, '-'), v);
      return p;
    } catch { return null; }
  }

  /** Cristal con el fondo detras. Una ventana transparente no ve el escritorio (backdrop-filter no llega), asi que en cada `.vidrio`
   *  se pinta la miniatura del fondo activo, desenfocada y colocada donde esa pieza esta en la pantalla. Es estatica: el fondo animado
   *  se mueve poco y desenfocado no se nota. Llamar al cargar y cuando cambie el fondo o se cree una pieza. */
  function cristal(nombre = fondo) {
    fondo = nombre;
    if (!fondo) return;
    const url = `url("http://mini.localhost/${encodeURIComponent(fondo)}")`, m = 24;   // m = margen para que el desenfoque no deje bordes
    for (const el of document.querySelectorAll('.vidrio')) {
      let t = el.querySelector(':scope > .tras');
      if (!t) { t = document.createElement('span'); t.className = 'tras'; el.prepend(t); }
      const r = el.getBoundingClientRect();
      t.style.backgroundImage = url;
      t.style.backgroundSize = `${screen.width}px ${screen.height}px`;
      t.style.backgroundPosition = `${m - window.screenX - r.left}px ${m - window.screenY - r.top}px`;
    }
  }
  return { inv, paleta, cristal };
})();
