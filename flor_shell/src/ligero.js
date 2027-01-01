// Va dentro de la ventana de grabar, antes que la página del fondo. Dibuja el motor cuadro a cuadro y manda cada uno a `graba`.
(() => {
  const W = __W__, H = __H__, FPS = __FPS__, SEG = __SEGUNDOS__;
  // La ventana es pequeña, pero el motor tiene que dibujar al tamaño del vídeo.
  for (const [k, v] of [['innerWidth', W], ['innerHeight', H], ['devicePixelRatio', 1]]) Object.defineProperty(window, k, { configurable: true, get: () => v });
  const FUNDIDO = FPS, CUADROS = SEG * FPS, DECORADO = new Set(['marco', 'efecto']);
  const manda = async (ruta, cuerpo) => { const r = await fetch(ruta, { method: 'POST', body: cuerpo }); if (!r.ok) throw new Error('se cortó la grabación (' + r.status + ')'); };

  async function grabar() {
    const limite = Date.now() + 90000;
    while (!window.florDeNoche?.engine) {
      if (Date.now() > limite) throw new Error('el fondo no llegó a cargar');
      await new Promise((r) => setTimeout(r, 100));
    }
    const e = window.florDeNoche.engine;
    e.pausar(true);
    e.setModo('normal');
    e.pausar(true);
    e._esSecundaria = false;
    // Reloj, música y datos del PC quedarían clavados en el vídeo: solo se graban los adornos.
    e.escena.widgets = (e.escena.widgets || []).filter((w) => DECORADO.has(w.tipo));
    e.resize();
    const raton = [...e.mouse], t0 = performance.now();
    let reloj = 0;
    performance.now = () => t0 + reloj;
    const paso = () => { reloj += 1000 / FPS; e.mouse = [...raton]; e.cuadro(1 / FPS); };

    const letrero = document.createElement('div');
    letrero.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99;padding:10px 14px;background:rgba(7,10,20,.85);color:#f4f1ea;font:14px "Segoe UI",sans-serif';
    letrero.setAttribute('role', 'status');
    document.body.append(letrero);

    const lienzo = new OffscreenCanvas(W, H), x = lienzo.getContext('2d');
    const foto = () => lienzo.convertToBlob({ type: 'image/jpeg', quality: 0.97 });
    for (let i = 0; i < 5 * FPS; i++) paso();              // que las partículas y el pelo ya estén en marcha
    // El motor no se repite solo: el último segundo se funde con el que va justo antes del primer cuadro, y el bucle cierra sin salto.
    const previos = [];
    for (let i = 0; i < FUNDIDO + CUADROS; i++) {
      paso();
      x.globalAlpha = 1;
      x.drawImage(e.canvasGL, 0, 0, W, H);
      x.drawImage(e.canvasUI, 0, 0, W, H);
      if (i < FUNDIDO) { previos.push(await foto()); continue; }
      const k = i - CUADROS;
      if (k >= 0) {
        const b = await createImageBitmap(previos[k]);
        x.globalAlpha = (k + 1) / (FUNDIDO + 1);
        x.drawImage(b, 0, 0);
        b.close();
      }
      // arrayBuffer y no Blob: WebView2 no entrega los Blob a los protocolos propios
      await manda('/__cuadro', await (await foto()).arrayBuffer());
      letrero.textContent = 'Grabando ' + Math.round(100 * (i - FUNDIDO + 1) / CUADROS) + ' % · cierra esta ventana para cancelar';
    }
    letrero.textContent = 'Guardando…';
    await manda('/__fin', 'x');
  }
  window.addEventListener('load', () => grabar().catch((err) => manda('/__error', String(err.message || err)).catch(() => {})));
})();
