/* Extras modulares de Wallposelenia Studio (24-11-2026 — [Gemini — Gemini 4 Neon]):
   1. Mezclador de audio maestro + por app (WASAPI nativo con nombres reales de salida)
   2. Pomodoro con anillo SVG, contador diario, campana WebAudio + Sonido ambiental local
   3. Controles / Mandos (PS4 DualShock 4, PS5 DualSense, Xbox, Switch) con diagrama SVG vivo + drift + modo multimedia
   4. Biblioteca local de Anime y Vídeos con hero «Seguir viendo», carátulas ffmpeg, orden, progreso y atajos de reproductor
   5. Sistema y Utilidades: Modos 1 clic, Ventanas (Always on Top + Opacidad), Monitor + Top RAM, Snippets/Portapapeles y Conversor de imágenes */
(() => {
  const inv = window.Flor.inv;
  const $ = (i) => document.getElementById(i);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const toast = (m, err) => window.aviso?.(m, err);
  const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtT = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sc = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sc).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(sc).padStart(2, '0')}`;
  };

  /* ==================== ESPACIO DE APPS INTEGRADAS CON PESTAÑAS + PIN EN BARRA LATERAL ==================== */
  // Apps bloqueadas en v1.0 por depender de módulos externos no incluidos (Python/rembg/pypdf/FFmpeg/scrcpy)
  const APPS_PROXIMAMENTE = new Set(['video', 'imagen', 'pdf', 'puente']);
  let herrActiva = null, hubCat = 'todo', monTimer = 0;
  let appsAbiertas = []; // lista de IDs abiertos en pestañas ('biblioteca', 'notas', ...)
  let appsFijas = (() => {
    try {
      const a = JSON.parse(localStorage.getItem('flor.appsFijas') || 'null');
      if (Array.isArray(a)) return a.filter((id) => !APPS_PROXIMAMENTE.has(id));
    } catch {}
    return ['biblioteca'];
  })();
  const APP_META = {
    biblioteca: ['Biblioteca', 'Anime, juegos externos, manga/PDF y música local con ecualizador.', '\uE714'],
    barra:      ['Barra de tareas', 'Transparencia sin opacar iconos, isla flotante y posición.', '\uE8A0'],
    captura:    ['Captura, OCR y GIF', 'Recortes, extraer texto, cuentagotas y grabar pantalla MP4/GIF.', '\uE7EF'],
    audio:      ['Audio y Enfoque', 'Mezclador por app, Pomodoro circular y sonido ambiental.', '\uE767'],
    controles:  ['Controles PS4/Xbox', 'Batería, luz LED, probador en vivo, drift y ratón desde el sofá.', '\uE7FC'],
    modos:      ['Modos y Luma', 'Perfiles 1 clic, asistente Luma, fijar ventanas y reglas.', '\uE737'],
    sistema:    ['Monitor y Red', 'CPU/RAM/Disco, limpiar espacio, ping, inicio y winget.', '\uE9D9'],
    video:      ['Descargador y Clips', 'Bajar vídeos/listas/MP3 con yt-dlp y recortador visual.', '\uE896'],
    imagen:     ['Imagen IA y EXIF', 'Quitar fondo con IA, WebP/JPG/PNG, borrar GPS y sacar audio.', '\uEE71'],
    pdf:        ['Caja PDF y Archivos', 'Unir/comprimir PDF, ordenar Descargas, duplicados y renombrar.', '\uE8F4'],
    puente:     ['Móvil Android y QR', 'Espejo scrcpy, instalar mpv, QR Wi-Fi, claves y snippets.', '\uE8EA'],
    notas:      ['Notas y Recordatorios', 'Pendientes rápidos con aviso programado sincronizados con el menú.', '\uE70B'],
    gaming:     ['Juegos y Energía', 'Plan de energía Windows, liberar RAM antes de jugar y horas jugadas.', '\uE945'],
  };
  // Edición pública 1.0: oculta yt-dlp (mantiene Recortador de Clips local y toda la Biblioteca/Música/Juegos)
  inv('modo_publico').then((esPub) => {
    if (!esPub) return;
    APP_META.video = ['Recortador de Clips', 'Recortador visual de vídeos locales y exportación a GIF/MP4.', '\uE78A'];
    const tile = document.querySelector('#hub-grid .hub-tile[data-hopen="video"]');
    if (tile) {
      const b = tile.querySelector('b'); if (b) b.textContent = APP_META.video[0];
      const sm = tile.querySelector('small'); if (sm) sm.textContent = APP_META.video[1];
    }
    const ytCard = $('yt-url')?.closest('.panel, .card, section');
    if (ytCard) ytCard.hidden = true;
    const musYt = $('mus-yt-q')?.closest('.panel, .card, .mus-yt-box, .fila-yt, div');
    if (musYt && musYt.querySelector('#mus-yt-btn')) musYt.hidden = true;
  }).catch(() => {});
  function guardarAppsFijas() { try { localStorage.setItem('flor.appsFijas', JSON.stringify(appsFijas)); } catch {} }
  let appsFijasFirma = '';
  function pintarAppsFijas() {
    const box = $('riel-apps-fijas'); if (!box) return;
    const firma = appsFijas.join(',');
    if (firma !== appsFijasFirma || box.childElementCount !== appsFijas.length) {
      appsFijasFirma = firma;
      box.textContent = '';
      const frag = document.createDocumentFragment();
      appsFijas.forEach((id) => {
        if (APPS_PROXIMAMENTE.has(id)) return;
        const m = APP_META[id]; if (!m) return;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'riel-fija';
        b.dataset.fid = id;
        b.setAttribute('aria-current', String(seccionStudioActual === 'apps' && herrActiva === id));
        b.innerHTML = `<span class="icono">${m[2]}</span><span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${m[0]}</span>`;
        b.onclick = () => abrirMiniApp(id, true);
        frag.append(b);
      });
      box.append(frag);
      // Actualizar iconos de chincheta en las tarjetas del cajón solo cuando cambian las fijas
      $$('#hub-grid .hub-tile').forEach((tile) => {
        const id = tile.dataset.hopen;
        if (APPS_PROXIMAMENTE.has(id)) {
          tile.classList.add('bloqueada');
          tile.setAttribute('aria-disabled', 'true');
          return;
        }
        let pin = tile.querySelector('.hub-pin');
        if (!pin) {
          pin = document.createElement('span'); pin.className = 'hub-pin'; pin.role = 'button';
          pin.innerHTML = '&#xE718;';
          pin.onclick = (ev) => { ev.stopPropagation(); alternarPinApp(id); };
          const flecha = tile.querySelector('.hub-flecha');
          if (flecha) tile.insertBefore(pin, flecha); else tile.append(pin);
        }
        const on = appsFijas.includes(id);
        pin.classList.toggle('on', on);
        pin.title = on ? 'Desfijar de la barra lateral' : 'Fijar en la barra lateral';
      });
    } else {
      for (const b of box.children) {
        b.setAttribute('aria-current', String(seccionStudioActual === 'apps' && herrActiva === b.dataset.fid));
      }
    }
    requestAnimationFrame(() => window.moverGuiaRiel?.());
  }
  function alternarPinApp(id) {
    if (!APP_META[id] || APPS_PROXIMAMENTE.has(id)) return;
    if (appsFijas.includes(id)) {
      appsFijas = appsFijas.filter((x) => x !== id);
      toast(`${APP_META[id][0]} quitada de la barra lateral`);
    } else {
      appsFijas = [...appsFijas, id].slice(0, 6);
      toast(`${APP_META[id][0]} fijada en la barra lateral`);
    }
    guardarAppsFijas();
    pintarAppsFijas();
    const pin = document.querySelector(`#hub-grid .hub-tile[data-hopen="${id}"] .hub-pin`);
    if (pin) window.dispararPop?.(pin);
  }
  let ultAppNueva = null;
  function pintarTabBarApps() {
    const bar = $('apps-tabbar'); if (!bar) return;
    const guiaExistente = bar.querySelector(':scope > .pildora-guia');
    bar.textContent = '';
    if (guiaExistente) bar.append(guiaExistente);
    const bHub = document.createElement('button'); bHub.type = 'button'; bHub.className = 'app-tab';
    bHub.setAttribute('aria-selected', String(!herrActiva));
    bHub.innerHTML = '<span class="icono">&#xE74C;</span>Todas las apps';
    bHub.onclick = () => volverAlHub();
    bar.append(bHub);
    appsAbiertas.forEach((id) => {
      const m = APP_META[id]; if (!m) return;
      const tab = document.createElement('button'); tab.type = 'button'; tab.className = 'app-tab' + (ultAppNueva === id ? ' nueva' : '');
      tab.setAttribute('aria-selected', String(herrActiva === id));
      tab.innerHTML = `<span class="icono">${m[2]}</span><span>${m[0]}</span><span class="app-tab-x" title="Cerrar pestaña">×</span>`;
      tab.onclick = () => abrirMiniApp(id, false);
      tab.querySelector('.app-tab-x').onclick = (ev) => { ev.stopPropagation(); cerrarMiniApp(id); };
      bar.append(tab);
    });
    ultAppNueva = null;
    requestAnimationFrame(() => window.moverPildora?.(bar, '.app-tab[aria-selected="true"]', !guiaExistente));
    pintarAppsFijas();
  }
  function pararMonitor() { if (monTimer) { clearInterval(monTimer); monTimer = 0; } }
  function cargarModuloHerr(id) {
    if (id === 'biblioteca') { cargarBiblioteca(); pararMonitor(); pararLoopMando(); return; }
    if (id === 'captura') cargarGrabEstado();
    if (id === 'audio') cargarAudio();
    if (id === 'controles') { cargarControles(); cargarMandoMediaCfg(); iniciarLoopMando(); }
    else { pararLoopMando(); }
    if (id === 'modos') { cargarVentanasUtil(); cargarReglas(); cargarMascotaUI(); }
    if (id === 'sistema') {
      cargarMonitor(); cargarLimpieza(); cargarRed(); cargarInicioWin();
      pararMonitor();
      monTimer = setInterval(cargarMonitor, 4500);
    } else {
      pararMonitor();
    }
    if (id === 'puente') { cargarOssApps(); cargarSnippetsYClip(); }
    if (id === 'notas') cargarNotasStudio();
    if (id === 'gaming') cargarPerfiladorJuegos();
  }
  function animarEntrada(el, cls = 'entra-panel') {
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.classList.remove('entra-panel', 'entra-derecha', 'entra-escala');
    requestAnimationFrame(() => {
      el.classList.add(cls);
      el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
    });
  }
  function renderVistaApps() {
    const vBib = document.querySelector('[data-vista="biblioteca"]');
    const vHer = document.querySelector('[data-vista="herramientas"]');
    const hub = $('herr-hub'), nav = $('herr-nav-bar');
    if (nav) nav.hidden = true; // reemplazada por la barra superior de pestañas .apps-tabbar
    if (!herrActiva) {
      if (vBib) vBib.hidden = true;
      if (vHer) vHer.hidden = false;
      if (hub) { hub.hidden = false; animarEntrada(hub, 'entra-panel'); }
      $$('[data-hpanel]').forEach((p) => (p.hidden = true));
      window.limpiarCabAcciones?.();
      window.ponerTitulosVista?.('Apps integradas', '9 mini-apps activas en pestañas (+ 4 próximamente) · también disponibles en Win+Alt+Espacio.');
      requestAnimationFrame(() => {
        window.moverPildora?.($('hub-cats'), '[aria-pressed="true"]', !$('hub-cats')?.querySelector(':scope > .pildora-guia'));
        window.animarCascada?.($('hub-grid'), '.hub-tile', 14, 18);
      });
    } else if (herrActiva === 'biblioteca') {
      if (vHer) vHer.hidden = true;
      if (vBib) { vBib.hidden = false; animarEntrada(vBib, 'entra-panel'); }
      window.montarCabBiblioteca?.();
      window.ponerTitulosVista?.('Biblioteca', 'Anime y vídeos, juegos portables/externos, manga/PDF y música local con ecualizador.');
      requestAnimationFrame(() => window.moverPildora?.($('bib-modo-tabs'), '[aria-pressed="true"]', !$('bib-modo-tabs')?.querySelector(':scope > .pildora-guia')));
    } else {
      if (vBib) vBib.hidden = true;
      if (vHer) vHer.hidden = false;
      if (hub) hub.hidden = true;
      let activoEl = null;
      $$('[data-hpanel]').forEach((p) => {
        const show = p.dataset.hpanel === herrActiva;
        p.hidden = !show;
        if (show) activoEl = p;
      });
      if (activoEl) {
        animarEntrada(activoEl, 'entra-panel');
        requestAnimationFrame(() => window.animarCascada?.(activoEl, '.herr-card', 8, 24));
      }
      window.limpiarCabAcciones?.();
      const m = APP_META[herrActiva];
      if (m) window.ponerTitulosVista?.(m[0], m[1]);
    }
    pintarTabBarApps();
    sincronizarMiniMusica();
  }
  function abrirMiniApp(id, navegar = true) {
    if (!APP_META[id]) return;
    if (APPS_PROXIMAMENTE.has(id)) {
      toast(`${APP_META[id][0]} — Próximamente`);
      return;
    }
    if (!appsAbiertas.includes(id)) { appsAbiertas.push(id); ultAppNueva = id; }
    herrActiva = id;
    if (navegar && window.vistaActual?.() !== 'apps') {
      window.irSeccion?.('apps');
      return; // mostrar('apps') llamara a alEntrarApps()
    }
    seccionStudioActual = 'apps';
    renderVistaApps();
    const c = $('cuerpo'); if (c) c.scrollTop = 0;
    cargarModuloHerr(id);
  }
  function cerrarMiniApp(id) {
    appsAbiertas = appsAbiertas.filter((x) => x !== id);
    if (herrActiva === id) {
      herrActiva = appsAbiertas.length ? appsAbiertas[appsAbiertas.length - 1] : null;
      if (!herrActiva) { pararMonitor(); pararLoopMando(); }
      else cargarModuloHerr(herrActiva);
    }
    renderVistaApps();
  }
  function abrirHerramienta(id) { abrirMiniApp(id, true); }
  function volverAlHub() {
    herrActiva = null;
    pararMonitor();
    pararLoopMando();
    renderVistaApps();
    const c = $('cuerpo'); if (c) c.scrollTop = 0;
  }
  function filtrarHub() {
    const q = ($('hub-buscar')?.value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let vis = 0;
    $$('#hub-grid .hub-tile').forEach((tile) => {
      const catOk = hubCat === 'todo' || tile.dataset.hcat === hubCat;
      const txt = ((tile.textContent || '') + ' ' + (tile.dataset.hkeys || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const qOk = !q || q.split(/\s+/).every((tok) => txt.includes(tok));
      const show = catOk && qOk;
      tile.hidden = !show;
      if (show) vis++;
    });
    const vac = $('hub-vacio');
    if (vac) vac.hidden = vis > 0;
  }
  $$('#hub-grid [data-hopen]').forEach((b) => { b.onclick = () => abrirHerramienta(b.dataset.hopen); });
  $$('#hub-cats [data-hcat]').forEach((b) => {
    b.onclick = () => {
      hubCat = b.dataset.hcat;
      $$('#hub-cats [data-hcat]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      window.moverPildora?.($('hub-cats'), '[aria-pressed="true"]');
      filtrarHub();
      window.animarCascada?.($('hub-grid'), '.hub-tile', 14, 16);
    };
  });
  $('hub-buscar')?.addEventListener('input', filtrarHub);
  $('hub-buscar')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      const first = document.querySelector('#hub-grid .hub-tile:not([hidden])');
      if (first) { ev.preventDefault(); abrirHerramienta(first.dataset.hopen); }
    } else if (ev.key === 'Escape' && $('hub-buscar').value) {
      ev.preventDefault();
      $('hub-buscar').value = '';
      filtrarHub();
    }
  });
  $('herr-volver')?.addEventListener('click', volverAlHub);
  $$('[data-rapida]').forEach((b) => {
    b.onclick = () => {
      const r = b.dataset.rapida;
      if (r === 'cap-region') $('cap-region')?.click();
      else if (r === 'cap-color') $('cap-color')?.click();
      else if (r === 'modo-juego') document.querySelector('#modos-grid [data-modo="juego"]')?.click();
      else if (r === 'mando-media') toggleMandoMediaRapido();
    };
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !herrActiva) return;
    if (document.querySelector('dialog[open]')) return;
    if (document.querySelector('[data-vista="herramientas"][hidden]')) return;
    ev.preventDefault();
    volverAlHub();
  });

  /* ==================== 1. MEZCLADOR DE AUDIO MAESTRO + POR APP ==================== */
  async function cargarAudio() {
    const box = $('audio-sesiones'), mBox = $('audio-maestro');
    if (!box) return;
    try {
      const r = await inv('audio_sesiones');
      const devs = $('audio-devs');
      const list = r.dispositivos || [];
      const act = list.find((d) => d.activo) || list[0];
      if (devs) {
        devs.textContent = act ? act.nombre : (list.length ? `${list.length} salidas` : 'Sin salidas');
        if (devs.textContent.length > 34) { devs.title = devs.textContent; devs.textContent = devs.textContent.slice(0, 32) + '…'; }
      }
      if (mBox && r.maestro) {
        mBox.textContent = '';
        const card = document.createElement('div'); card.className = 'audio-maestro';
        const top = document.createElement('div'); top.className = 'separa';
        const nom = document.createElement('div'); nom.className = 'audio-app-nom';
        nom.innerHTML = `<span class="icono" style="color:var(--ac-1)">&#xE767;</span><b>Volumen general</b>`;
        let mudoM = !!r.maestro.mudo;
        const mut = document.createElement('button'); mut.type = 'button'; mut.className = 'boton fantasma solo-icono chico';
        mut.title = mudoM ? 'Quitar silencio general' : 'Silenciar todo';
        mut.innerHTML = `<span class="icono">${mudoM ? '&#xE74F;' : '&#xE767;'}</span>`;
        mut.onclick = async () => {
          mudoM = !mudoM;
          mut.innerHTML = `<span class="icono">${mudoM ? '&#xE74F;' : '&#xE767;'}</span>`;
          await inv('sonido', { silencio: mudoM, osd: false }).catch(() => {});
        };
        top.append(nom, mut);
        const slRow = document.createElement('div'); slRow.className = 'anim-sl-row';
        const sl = document.createElement('input'); sl.type = 'range'; sl.className = 'deslizador'; sl.min = 0; sl.max = 100; sl.value = r.maestro.volumen;
        const num = document.createElement('span'); num.className = 'num'; num.textContent = r.maestro.volumen + ' %';
        sl.style.setProperty('--v', r.maestro.volumen + '%');
        sl.oninput = () => {
          const v = +sl.value;
          sl.style.setProperty('--v', v + '%');
          num.textContent = v + ' %';
          inv('sonido', { volumen: v / 100, silencio: false, osd: false }).catch(() => {});
        };
        slRow.append(sl, num);
        card.append(top, slRow);
        mBox.append(card);
      }

      const ses = r.sesiones || [];
      box.textContent = '';
      if (!ses.length) {
        box.innerHTML = '<p class="tenue" style="padding:8px 0">No hay aplicaciones reproduciendo audio ahora mismo. Abre música, un navegador o un juego y pulsa Actualizar.</p>';
        return;
      }
      ses.forEach((s) => {
        const row = document.createElement('div'); row.className = 'audio-app-fila';
        const top = document.createElement('div'); top.className = 'separa';
        const nom = document.createElement('div'); nom.className = 'audio-app-nom';
        nom.innerHTML = `<span class="punto-est ${s.activo ? 'on' : ''}"></span><b></b>`;
        nom.querySelector('b').textContent = s.nombre;
        const mut = document.createElement('button'); mut.type = 'button'; mut.className = 'boton fantasma solo-icono chico';
        mut.title = s.mudo ? 'Quitar silencio' : 'Silenciar';
        mut.innerHTML = `<span class="icono">${s.mudo ? '&#xE74F;' : '&#xE767;'}</span>`;
        let mudo = !!s.mudo;
        mut.onclick = async () => {
          mudo = !mudo;
          mut.innerHTML = `<span class="icono">${mudo ? '&#xE74F;' : '&#xE767;'}</span>`;
          await inv('audio_sesion_poner', { pid: s.pid, silencio: mudo }).catch(() => {});
        };
        top.append(nom, mut);

        const slRow = document.createElement('div'); slRow.className = 'anim-sl-row';
        const sl = document.createElement('input'); sl.type = 'range'; sl.className = 'deslizador'; sl.min = 0; sl.max = 100; sl.value = s.volumen;
        const num = document.createElement('span'); num.className = 'num'; num.textContent = s.volumen + ' %';
        sl.style.setProperty('--v', s.volumen + '%');
        sl.oninput = () => {
          const v = +sl.value;
          sl.style.setProperty('--v', v + '%');
          num.textContent = v + ' %';
          inv('audio_sesion_poner', { pid: s.pid, volumen: v / 100, silencio: false }).catch(() => {});
        };
        slRow.append(sl, num);
        row.append(top, slRow);
        box.append(row);
      });
    } catch (e) {
      box.innerHTML = `<p class="tenue">No se pudo leer el mezclador WASAPI: ${escH(e)}</p>`;
    }
  }
  $('audio-refrescar')?.addEventListener('click', cargarAudio);
  $('audio-win-sonido')?.addEventListener('click', () => inv('abrir_ajustes_win', { pagina: 'sound' }).catch(() => {}));

  /* ==================== 2. POMODORO (ANILLO SVG + CONTADOR + CAMPANA) + AMBIENTE ==================== */
  const POM_CIRC = 326.73;
  const hoyKey = () => 'ptrp_pom_' + new Date().toISOString().slice(0, 10);
  const leerPomHoy = () => { try { return Number(localStorage.getItem(hoyKey()) || 0); } catch { return 0; } };
  const sumarPomHoy = () => { const n = leerPomHoy() + 1; try { localStorage.setItem(hoyKey(), String(n)); } catch {} return n; };

  let pomFoco = 25, pomDesc = 5, pomFase = 'foco', pomRest = 25 * 60, pomInt = null;
  let ac = null, ambNodo = null, ambGain = null, ambActual = 'off';

  function campanaPom() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      const t = ac.currentTime;
      [587.33, 880].forEach((freq, idx) => {
        const osc = ac.createOscillator(), g = ac.createGain();
        osc.type = 'sine'; osc.frequency.setValueAtTime(freq, t + idx * 0.16);
        g.gain.setValueAtTime(0.001, t + idx * 0.16);
        g.gain.exponentialRampToValueAtTime(0.16, t + idx * 0.16 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.16 + 0.9);
        osc.connect(g); g.connect(ac.destination);
        osc.start(t + idx * 0.16); osc.stop(t + idx * 0.16 + 0.95);
      });
    } catch {}
  }

  function pintaPom() {
    if ($('pom-reloj')) $('pom-reloj').textContent = fmtT(pomRest);
    if ($('pom-fase')) $('pom-fase').textContent = pomFase === 'foco' ? 'Bloque de enfoque' : 'Descanso';
    if ($('pom-btn')) $('pom-btn').innerHTML = pomInt ? '<span class="icono">&#xE769;</span>Pausar' : '<span class="icono">&#xE768;</span>Iniciar';
    if ($('pom-hoy')) { const h = leerPomHoy(); $('pom-hoy').textContent = `${h} ${h === 1 ? 'bloque' : 'bloques'} hoy`; }
    const prog = $('pom-prog');
    if (prog) {
      const tot = (pomFase === 'foco' ? pomFoco : pomDesc) * 60 || 1;
      const frac = Math.max(0, Math.min(1, pomRest / tot));
      prog.style.strokeDashoffset = (POM_CIRC * (1 - frac)).toFixed(2);
      prog.style.stroke = pomFase === 'foco' ? 'var(--ac-1)' : 'var(--ac-2)';
    }
  }
  function pararPom() { if (pomInt) { clearInterval(pomInt); pomInt = null; } pintaPom(); }
  $('pom-btn')?.addEventListener('click', () => {
    if (pomInt) return pararPom();
    if ($('pom-dnd')?.checked && pomFase === 'foco') inv('control', { accion: 'dnd' }).catch(() => {});
    pomInt = setInterval(() => {
      pomRest--;
      if (pomRest <= 0) {
        campanaPom();
        if (pomFase === 'foco') sumarPomHoy();
        pomFase = pomFase === 'foco' ? 'descanso' : 'foco';
        pomRest = (pomFase === 'foco' ? pomFoco : pomDesc) * 60;
        toast(pomFase === 'descanso' ? '¡Bloque completado! Toma un descanso.' : '¡Fin del descanso! De vuelta al enfoque.');
        pararPom();
      }
      pintaPom();
    }, 1000);
    pintaPom();
  });
  $('pom-reset')?.addEventListener('click', () => { pararPom(); pomFase = 'foco'; pomRest = pomFoco * 60; pintaPom(); });
  $$('#pom-presets [data-pom]').forEach((b) => {
    b.onclick = () => {
      const [f, d] = b.dataset.pom.split(',').map(Number);
      pomFoco = f; pomDesc = d; pomFase = 'foco'; pomRest = f * 60;
      $$('#pom-presets [data-pom]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      pararPom();
    };
  });
  pintaPom();

  function pararAmb() {
    if (ambNodo) { try { ambNodo.stop(); ambNodo.disconnect(); } catch {} ambNodo = null; }
    ambActual = 'off';
    $$('#amb-modos [data-amb]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.amb === 'off'));
  }
  function ponerAmb(tipo) {
    if (tipo === 'off' || tipo === ambActual) return pararAmb();
    pararAmb();
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const len = ac.sampleRate * 3;
    const buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (tipo === 'marron') { last = (last + 0.02 * w) / 1.02; out[i] = last * 3.2; }
        else if (tipo === 'lluvia') { last = (last + 0.08 * w) / 1.08; out[i] = last * 1.4 + w * 0.14; }
        else { last = (last + 0.015 * w) / 1.015; out[i] = last * 2.4 * (0.65 + 0.35 * Math.sin(i / (ac.sampleRate * 0.7))); }
      }
    }
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const flt = ac.createBiquadFilter();
    flt.type = tipo === 'viento' ? 'bandpass' : 'lowpass';
    flt.frequency.value = tipo === 'marron' ? 320 : tipo === 'lluvia' ? 1400 : 480;
    flt.Q.value = tipo === 'viento' ? 1.8 : 0.7;
    ambGain = ac.createGain();
    const vol = (+($('amb-vol')?.value || 35)) / 100;
    ambGain.gain.value = vol * 0.45;
    src.connect(flt); flt.connect(ambGain); ambGain.connect(ac.destination);
    src.start();
    ambNodo = src; ambActual = tipo;
    $$('#amb-modos [data-amb]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.amb === tipo));
  }
  $$('#amb-modos [data-amb]').forEach((b) => { b.onclick = () => ponerAmb(b.dataset.amb); });
  $('amb-vol')?.addEventListener('input', (e) => {
    const v = +e.target.value;
    e.target.style.setProperty('--v', v + '%');
    if ($('amb-vol-n')) $('amb-vol-n').textContent = v + ' %';
    if (ambGain) ambGain.gain.value = (v / 100) * 0.45;
  });

  /* ==================== 3. CONTROLES / MANDOS (CONTROL MULTIMEDIA GLOBAL + SVG + BATERÍA + LED) ==================== */
  let rafMando = 0, mmCfg = { multimedia: false, combo_seguro: false, raton: false, osd: true };
  function pintarMandoMediaCfg(r) {
    if (!r) return;
    mmCfg = {
      multimedia: !!r.multimedia,
      combo_seguro: !!r.combo_seguro,
      raton: !!r.raton,
      osd: r.osd !== false,
    };
    if ($('mando-media-sw')) $('mando-media-sw').checked = mmCfg.multimedia;
    if ($('mando-raton-sw')) $('mando-raton-sw').checked = mmCfg.raton;
    if ($('mando-osd-sw')) $('mando-osd-sw').checked = mmCfg.osd;
    $$('#mm-modos [data-mmodo]').forEach((b) => {
      const esCombo = b.dataset.mmodo === 'combo';
      b.setAttribute('aria-pressed', esCombo === mmCfg.combo_seguro ? 'true' : 'false');
    });
    const hubBtn = $('hub-mando-media');
    if (hubBtn) hubBtn.setAttribute('aria-pressed', mmCfg.multimedia ? 'true' : 'false');
    const est = $('mm-estado');
    if (est) {
      if (r.conectado) {
        est.className = 'chip ok';
        est.innerHTML = `<span class="punto"></span>Mando listo · ${r.fuente || 'Detectado'}`;
      } else {
        est.className = 'chip';
        est.innerHTML = `<span class="punto"></span>${mmCfg.multimedia ? 'Activo · esperando mando' : 'Apagado · sin mando conectado'}`;
      }
    }
  }
  async function cargarMandoMediaCfg() {
    try { pintarMandoMediaCfg(await inv('mando_media_leer')); } catch {}
  }
  async function guardarMandoMediaCfg(parcial = {}) {
    const next = { ...mmCfg, ...parcial };
    try {
      const r = await inv('mando_media_guardar', {
        multimedia: !!next.multimedia,
        comboSeguro: !!next.combo_seguro,
        raton: !!next.raton,
        osd: !!next.osd,
      });
      pintarMandoMediaCfg(r);
      return r;
    } catch (e) { toast(String(e), true); }
  }
  async function toggleMandoMediaRapido() {
    await cargarMandoMediaCfg();
    const on = !mmCfg.multimedia;
    await guardarMandoMediaCfg({ multimedia: on });
    toast(on ? (mmCfg.combo_seguro ? 'Mando multimedia global activo (Share/Back + botón)' : 'Mando multimedia global activo (Modo Sofá)') : 'Mando multimedia global apagado');
  }
  $('mando-media-sw')?.addEventListener('change', (e) => {
    const on = e.target.checked;
    guardarMandoMediaCfg({ multimedia: on });
    toast(on ? 'Control multimedia global activo (funciona incluso con Studio cerrado)' : 'Control multimedia global apagado');
  });
  $('mando-raton-sw')?.addEventListener('change', (e) => {
    const on = e.target.checked;
    guardarMandoMediaCfg({ raton: on });
    toast(on ? 'Ratón global desde el sofá activo (Stick izq mueve · ✕ clic · ○ clic der)' : 'Ratón desde el sofá apagado');
  });
  $('mando-osd-sw')?.addEventListener('change', (e) => {
    guardarMandoMediaCfg({ osd: e.target.checked });
  });
  $$('#mm-modos [data-mmodo]').forEach((b) => {
    b.onclick = () => {
      const combo = b.dataset.mmodo === 'combo';
      guardarMandoMediaCfg({ combo_seguro: combo });
      toast(combo ? 'Modo Combo seguro: mantén Share / Back + botón (no interfiere al jugar)' : 'Modo Sofá directo: un botón controla tu multimedia');
    };
  });

  function hexARgb(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec((hex || '').trim());
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 126, 121];
  }
  async function aplicarLedMando(hex) {
    const [r, g, b] = hexARgb(hex);
    try {
      const res = await inv('mando_led', { r, g, b, rumble: false });
      toast(`LED de ${res.modelo} cambiado a ${res.hex}`);
    } catch (e) { toast(String(e), true); }
  }
  $('led-aplicar')?.addEventListener('click', () => aplicarLedMando($('led-color')?.value || '#ff7e79'));
  $$('.led-dot').forEach((d) => {
    d.onclick = () => {
      if ($('led-color')) $('led-color').value = d.dataset.led;
      aplicarLedMando(d.dataset.led);
    };
  });
  $('led-sync-pal')?.addEventListener('click', () => {
    const acHex = getComputedStyle(document.documentElement).getPropertyValue('--ac-1').trim() || '#ff7e79';
    if ($('led-color') && /^#[0-9a-f]{6}$/i.test(acHex)) $('led-color').value = acHex;
    aplicarLedMando(acHex);
  });

  async function cargarControles() {
    const box = $('ctrl-dispositivos'); if (!box) return;
    try {
      const r = await inv('controles_estado');
      const chips = $('ctrl-compat');
      if (chips) {
        chips.innerHTML = [
          `<span class="chip ${r.vigem ? 'ok' : ''}"><span class="punto"></span>ViGEmBus ${r.vigem ? 'instalado' : 'no instalado'}</span>`,
          `<span class="chip ${r.ds4windows ? 'ok' : ''}"><span class="punto"></span>DS4Windows ${r.ds4windows ? 'listo' : 'opcional'}</span>`,
          `<span class="chip ${r.steam ? 'ok' : ''}"><span class="punto"></span>Steam Input ${r.steam ? 'detectado' : 'no detectado'}</span>`,
        ].join('');
      }
      const list = r.dispositivos || [];
      box.textContent = '';
      if (!list.length) {
        box.innerHTML = '<p class="tenue">No se detectó ningún mando por USB/Bluetooth en Windows todavía. Conecta tu control PS4/PS5/Xbox por cable o pulsa «Emparejar Bluetooth».</p>';
      } else {
        list.forEach((d) => {
          const el = document.createElement('div'); el.className = 'ctrl-dev-item';
          const batChip = d.bateria != null ? `<span class="chip ${d.bateria > 20 ? 'ok' : 'mal'}">${d.bateria}% bat</span>` : '';
          el.innerHTML = `<span class="icono" style="color:var(--ac-1); font-size:18px">&#xE7FC;</span><div><b></b><small></small></div><div class="fila-flex">${batChip}<span class="chip ok"><span class="punto"></span>${d.conexion}</span></div>`;
          el.querySelector('b').textContent = d.tipo;
          el.querySelector('small').textContent = d.nombre;
          box.append(el);
        });
      }
    } catch {}
  }

  function dibujaStick(cvId, x, y, lblId, driftId) {
    const cv = $(cvId); if (!cv) return;
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height, cx = w / 2, cy = h / 2, rad = w * 0.42;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.arc(cx, cy, rad * 0.08, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();
    const px = cx + x * rad, py = cy + y * rad;
    const acCol = getComputedStyle(document.documentElement).getPropertyValue('--ac-1').trim() || '#ff7e79';
    ctx.strokeStyle = acCol; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
    ctx.fillStyle = acCol; ctx.beginPath(); ctx.arc(px, py, 5.5, 0, Math.PI * 2); ctx.fill();
    const mag = Math.min(100, Math.round(Math.hypot(x, y) * 100));
    if ($(lblId)) $(lblId).textContent = `${x.toFixed(2)}, ${y.toFixed(2)} (${mag}%)`;
    const db = $(driftId);
    if (db) {
      db.classList.remove('aviso', 'mal');
      if (mag <= 3) db.textContent = `Centrado (${mag}%)`;
      else if (mag <= 9) { db.classList.add('aviso'); db.textContent = `Leve (${mag}%)`; }
      else if (mag < 35) { db.classList.add('mal'); db.textContent = `Posible drift (${mag}%)`; }
      else { db.textContent = `En movimiento (${mag}%)`; }
    }
  }

  function loopMando() {
    const gps = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const gp = gps[0];
    const est = $('mando-live-est');
    const btnsBox = $('mando-botones');
    const svg = $('mando-svg');
    if (!gp) {
      if (est) est.textContent = 'Esperando señal de mando… pulsa cualquier botón del control conectado (PS4 / PS5 / Xbox).';
      dibujaStick('stick-l', 0, 0, 'stick-l-val', 'drift-l');
      dibujaStick('stick-r', 0, 0, 'stick-r-val', 'drift-r');
      if (svg) $$('.btn-svg.on', svg).forEach((el) => el.classList.remove('on'));
      if (btnsBox && !btnsBox.childElementCount) btnsBox.innerHTML = '<span class="ayuda">Los botones se iluminan aquí y en el diagrama al pulsarlos.</span>';
    } else {
      const esPS = /054c|dualshock|dualsense|playstation|wireless controller/i.test(gp.id);
      if (est) est.textContent = `${esPS ? 'PlayStation' : 'Gamepad'} activo: ${gp.id}`;
      if ($('svg-b0')) {
        $('svg-b0').textContent = esPS ? '✕' : 'A';
        $('svg-b1').textContent = esPS ? '○' : 'B';
        $('svg-b2').textContent = esPS ? '□' : 'X';
        $('svg-b3').textContent = esPS ? '△' : 'Y';
      }
      dibujaStick('stick-l', gp.axes[0] || 0, gp.axes[1] || 0, 'stick-l-val', 'drift-l');
      dibujaStick('stick-r', gp.axes[2] || 0, gp.axes[3] || 0, 'stick-r-val', 'drift-r');
      const l2 = Math.round(((gp.buttons[6]?.value) || 0) * 100), r2 = Math.round(((gp.buttons[7]?.value) || 0) * 100);
      if ($('trig-l2')) $('trig-l2').style.width = l2 + '%';
      if ($('trig-r2')) $('trig-r2').style.width = r2 + '%';
      if ($('trig-l2-n')) $('trig-l2-n').textContent = `${esPS ? 'L2' : 'LT'} ${l2}%`;
      if ($('trig-r2-n')) $('trig-r2-n').textContent = `${esPS ? 'R2' : 'RT'} ${r2}%`;
      const etq = esPS
        ? ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Opt', 'L3', 'R3', '↑', '↓', '←', '→', 'PS']
        : ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Home'];
      if (btnsBox) {
        if (btnsBox.dataset.modo !== (esPS ? 'ps' : 'xb')) {
          btnsBox.dataset.modo = esPS ? 'ps' : 'xb';
          btnsBox.innerHTML = etq.map((l, i) => `<span class="mando-btn-pill" data-bi="${i}">${l}</span>`).join('');
        }
        etq.forEach((_, i) => {
          const on = !!gp.buttons[i]?.pressed || (i === 6 && l2 > 12) || (i === 7 && r2 > 12);
          const el = btnsBox.children[i];
          if (el) el.classList.toggle('on', on);
          if (svg) svg.querySelector(`.btn-svg[data-bi="${i}"]`)?.classList.toggle('on', on);
        });
      }
    }
    rafMando = requestAnimationFrame(loopMando);
  }
  function iniciarLoopMando() { if (!rafMando) rafMando = requestAnimationFrame(loopMando); }
  function pararLoopMando() { if (rafMando) { cancelAnimationFrame(rafMando); rafMando = 0; } }

  $('ctrl-bt')?.addEventListener('click', () => inv('abrir_ajustes_win', { pagina: 'bluetooth' }).catch(() => {}));
  $('ctrl-joy')?.addEventListener('click', () => inv('abrir_ajustes_win', { pagina: 'joy' }).catch(() => {}));
  $('ctrl-ds4')?.addEventListener('click', () => inv('abrir_ajustes_win', { pagina: 'ds4windows' }).catch(() => {}));
  $('ctrl-refrescar')?.addEventListener('click', cargarControles);
  $('ctrl-vibrar')?.addEventListener('click', async () => {
    const gp = (navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [])[0];
    if (!gp) return toast('Pulsa primero cualquier botón de tu mando para activarlo', true);
    const act = gp.vibrationActuator || gp.hapticActuators?.[0];
    if (act?.playEffect) {
      await act.playEffect('dual-rumble', { duration: 450, strongMagnitude: 0.75, weakMagnitude: 0.55 }).catch(() => {});
      toast('Vibración enviada al mando');
    } else toast('Este mando o driver no expone vibración por WebView', true);
  });
  window.addEventListener('gamepadconnected', () => { toast('Mando conectado'); cargarControles(); });
  window.addEventListener('gamepaddisconnected', () => { toast('Mando desconectado'); cargarControles(); });

  /* ==================== 4. BIBLIOTECA (ANIME/VÍDEOS + JUEGOS EXTERNOS) ==================== */
  let bibModo = 'media';
  let bibData = null, bibFiltro = 'todo', bibOrden = 'nombre', bibSerieActiva = null, epActual = null, epListaActual = [], ultimoGuardado = 0;

  function sincronizarCabBib() {
    if ($('btn-bib-anadir')) $('btn-bib-anadir').hidden = bibModo !== 'media';
    if ($('btn-bib-recargar')) $('btn-bib-recargar').hidden = bibModo !== 'media';
    if ($('btn-jue-anadir')) $('btn-jue-anadir').hidden = bibModo !== 'juegos';
    if ($('btn-jue-escanear')) $('btn-jue-escanear').hidden = bibModo !== 'juegos';
    if ($('btn-lec-arch')) $('btn-lec-arch').hidden = bibModo !== 'lectura';
    if ($('btn-lec-carp')) $('btn-lec-carp').hidden = bibModo !== 'lectura';
    if ($('btn-mus-anadir')) $('btn-mus-anadir').hidden = bibModo !== 'musica';
    if ($('btn-mus-recargar')) $('btn-mus-recargar').hidden = bibModo !== 'musica';
  }
  function ponModoBib(m) {
    bibModo = ['media', 'juegos', 'lectura', 'musica'].includes(m) ? m : 'media';
    $$('#bib-modo-tabs [data-bmodo]').forEach((b) => {
      const on = b.dataset.bmodo === bibModo;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.classList.toggle('activo', on);
    });
    requestAnimationFrame(() => window.moverPildora?.($('bib-modo-tabs'), '[aria-pressed="true"]'));
    const paneles = { media: $('bib-media-wrap'), juegos: $('bib-juegos'), lectura: $('bib-lectura'), musica: $('bib-musica') };
    Object.entries(paneles).forEach(([k, el]) => {
      if (!el) return;
      const show = k === bibModo;
      el.hidden = !show;
      if (show) animarEntrada(el, 'entra-panel');
    });
    sincronizarCabBib();
    sincronizarMiniMusica();
    if (bibModo === 'juegos') cargarJuegos();
    else if (bibModo === 'lectura') cargarLectura();
    else if (bibModo === 'musica') cargarMusica();
    else cargarBiblioteca();
  }
  $$('#bib-modo-tabs [data-bmodo]').forEach((b) => { b.onclick = () => ponModoBib(b.dataset.bmodo); });

  const bibAutoIntentadas = new Set();
  let bibAutoEnCurso = false;
  async function autoPortadasSilencioso() {
    if (bibAutoEnCurso || !bibData) return;
    const faltan = (bibData.series || []).filter((s) => !s.poster_custom && !s.poster_hex && s.id && !bibAutoIntentadas.has(s.id));
    if (!faltan.length) return;
    faltan.forEach((s) => bibAutoIntentadas.add(s.id));
    bibAutoEnCurso = true;
    try {
      const r = await inv('biblioteca_auto_portadas');
      if (r && r.descargadas > 0) {
        bibPosterVer = Date.now();
        bibData = await inv('biblioteca_leer');
        pintarBiblioteca();
      }
    } catch {}
    finally { bibAutoEnCurso = false; }
  }

  async function cargarBiblioteca() {
    if (bibModo === 'juegos') return cargarJuegos();
    if (bibModo === 'lectura') return cargarLectura();
    if (bibModo === 'musica') return cargarMusica();
    try {
      bibData = await inv('biblioteca_leer');
      pintarBiblioteca();
      autoPortadasSilencioso();
    } catch (e) { toast('No se pudo leer la biblioteca: ' + e, true); }
  }

  function pintarCarpetasBib() {
    const box = $('bib-carpetas'); if (!box || !bibData) return;
    box.textContent = '';
    (bibData.carpetas || []).forEach((c) => {
      const ch = document.createElement('span'); ch.className = 'chip bib-dir-chip';
      const nom = c.split(/[\\/]/).filter(Boolean).pop() || c;
      ch.title = c;
      ch.innerHTML = `<span class="icono" style="font-size:12px">&#xE8B7;</span><span></span><button type="button" title="Quitar carpeta" aria-label="Quitar carpeta">×</button>`;
      ch.querySelector('span:nth-child(2)').textContent = nom;
      ch.querySelector('button').onclick = async () => {
        bibData = await inv('biblioteca_quitar_carpeta', { ruta: c });
        bibSerieActiva = null; pintarBiblioteca();
      };
      box.append(ch);
    });
    const nSer = (bibData.series || []).length;
    const nVid = (bibData.sueltos || []).length + (bibData.series || []).reduce((a, s) => a + (s.total || 0), 0);
    if (nSer || nVid) {
      const st = document.createElement('span'); st.className = 'chip'; st.style.marginLeft = 'auto';
      st.textContent = `${nSer} ${nSer === 1 ? 'serie' : 'series'} · ${nVid} ${nVid === 1 ? 'vídeo' : 'vídeos'}`;
      box.append(st);
    }
  }

  function limpiarTitVid(s) {
    const raw = String(s || '').trim();
    const limpio = raw
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\((?:1080p|720p|480p|4k|bd|bluray|dvd|sub|dub|latino|castellano|x264|x265|hevc|10bit|aac|flac)[^)]*\)/gi, ' ')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-–·]+|[\s\-–·]+$/g, '');
    return limpio || raw;
  }

  function abrirReproductor(ep, lista = []) {
    epActual = ep; epListaActual = lista;
    if (!ep.html5) {
      inv('biblioteca_progreso', { ruta: ep.ruta, visto: true }).catch(() => {});
      inv('biblioteca_abrir_externo', { ruta: ep.ruta }).then(() => toast('Abriendo en reproductor externo: ' + limpiarTitVid(ep.nombre))).catch((e) => toast(String(e), true));
      return;
    }
    const dlg = $('dlg-video'), vid = $('bib-video');
    cancelarCuentaSig();
    $('dlg-vid-tit').textContent = limpiarTitVid(ep.nombre);
    const idx = lista.findIndex((x) => x.ruta === ep.ruta);
    const prox = idx >= 0 && idx + 1 < lista.length ? lista[idx + 1] : null;
    const sig = $('dlg-vid-sig');
    if (sig) {
      sig.hidden = !prox;
      sig.onclick = () => prox && abrirReproductor(prox, lista);
    }
    const VELS = [0.75, 1, 1.25, 1.5, 2];
    const ponerVel = (v) => {
      vid.playbackRate = v;
      try { localStorage.setItem('bib_vel', String(v)); } catch {}
      if ($('dlg-vid-vel')) $('dlg-vid-vel').textContent = `${v}×`;
    };
    const velGuardada = parseFloat(localStorage.getItem('bib_vel') || '1');
    ponerVel(VELS.includes(velGuardada) ? velGuardada : 1);
    if ($('dlg-vid-vel')) {
      $('dlg-vid-vel').onclick = () => {
        const i = VELS.indexOf(vid.playbackRate);
        const nx = VELS[(i + 1) % VELS.length];
        ponerVel(nx);
        toast(`Velocidad ${nx}×`);
      };
    }
    if ($('dlg-vid-sub')) {
      $('dlg-vid-sub').onclick = async () => {
        try {
          const sub = await inv('biblioteca_cargar_subtitulo');
          if (!sub || !sub.vtt) return;
          if (subBlobUrl) { URL.revokeObjectURL(subBlobUrl); subBlobUrl = null; }
          subBlobUrl = URL.createObjectURL(new Blob([sub.vtt], { type: 'text/vtt;charset=utf-8' }));
          vid.querySelectorAll('track').forEach((t) => t.remove());
          const tr = document.createElement('track');
          tr.kind = 'subtitles'; tr.label = sub.nombre || 'Externo'; tr.srclang = 'es'; tr.default = true;
          tr.src = subBlobUrl;
          vid.append(tr);
          setTimeout(() => { if (vid.textTracks?.[0]) vid.textTracks[0].mode = 'showing'; }, 60);
          toast('Subtítulo cargado: ' + (sub.nombre || 'externo'));
        } catch (e) { toast(String(e), true); }
      };
    }
    if ($('dlg-vid-intro')) {
      $('dlg-vid-intro').onclick = () => {
        vid.currentTime = Math.min(vid.duration || 1e9, vid.currentTime + 85);
        toast('Saltando intro (+85 s)');
      };
    }
    $('dlg-vid-ext').onclick = () => inv('biblioteca_abrir_externo', { ruta: ep.ruta, pos: vid.currentTime || ep.pos || 0 }).catch((e) => toast(String(e), true));
    vid.querySelectorAll('track').forEach((t) => t.remove());
    if (subBlobUrl) { URL.revokeObjectURL(subBlobUrl); subBlobUrl = null; }
    vid.src = `http://vid.localhost/play/${ep.hex}`;
    if (ep.tiene_sub) {
      const tr = document.createElement('track');
      tr.kind = 'subtitles'; tr.label = 'Español'; tr.srclang = 'es'; tr.default = true;
      tr.src = `http://vid.localhost/sub/${ep.hex}`;
      vid.append(tr);
    }
    vid.onerror = () => {
      if (!epActual || !vid.getAttribute('src')) return;
      const r = epActual.ruta, nom = epActual.nombre;
      cerrarReproductor();
      toast(`Códec no soportado en el visor interno · abriendo «${nom}» en reproductor externo…`);
      inv('biblioteca_abrir_externo', { ruta: r, pos: ep.pos > 3 ? ep.pos : null }).catch((e) => toast(String(e), true));
    };
    vid.onloadedmetadata = () => {
      if (ep.pos > 3 && ep.pos < (vid.duration || 1e9) - 10) vid.currentTime = ep.pos;
      const v0 = parseFloat(localStorage.getItem('bib_vel') || '1');
      if (VELS.includes(v0)) vid.playbackRate = v0;
      if (vid.textTracks?.[0]) vid.textTracks[0].mode = 'showing';
    };
    ultimoGuardado = 0;
    vid.ontimeupdate = () => {
      if (!epActual || !vid.duration) return;
      const ahora = Date.now();
      if (ahora - ultimoGuardado < 4000) return;
      ultimoGuardado = ahora;
      const visto = vid.currentTime / vid.duration > 0.9;
      inv('biblioteca_progreso', { ruta: epActual.ruta, visto, pos: vid.currentTime, dur: vid.duration }).catch(() => {});
    };
    vid.onended = () => {
      if (epActual) inv('biblioteca_progreso', { ruta: epActual.ruta, visto: true, pos: 0, dur: vid.duration || 0 }).catch(() => {});
      if (sleepModo === 'ep' && sleepActivo) {
        ejecutarSleepTimer();
        return;
      }
      if ($('dlg-vid-auto')?.checked && prox) {
        iniciarCuentaSig(prox, lista);
      } else {
        cargarBiblioteca();
      }
    };
    if (!dlg.open) dlg.showModal();
    vid.play().catch(() => {});
  }
  let subBlobUrl = null, tCuentaSig = 0;
  function cancelarCuentaSig() {
    clearInterval(tCuentaSig); tCuentaSig = 0;
    const ov = $('dlg-vid-next-ov');
    if (ov) ov.hidden = true;
  }
  function iniciarCuentaSig(prox, lista) {
    cancelarCuentaSig();
    const ov = $('dlg-vid-next-ov'), lbl = $('dlg-vid-next-lbl'), tit = $('dlg-vid-next-tit');
    if (!ov) { abrirReproductor(prox, lista); return; }
    let seg = 5;
    if (tit) tit.textContent = prox.nombre;
    if (lbl) lbl.textContent = `Siguiente episodio en ${seg} s`;
    ov.hidden = false;
    $('dlg-vid-next-ya').onclick = () => { cancelarCuentaSig(); abrirReproductor(prox, lista); };
    $('dlg-vid-next-no').onclick = () => { cancelarCuentaSig(); cargarBiblioteca(); };
    tCuentaSig = setInterval(() => {
      seg -= 1;
      if (seg <= 0) { cancelarCuentaSig(); abrirReproductor(prox, lista); return; }
      if (lbl) lbl.textContent = `Siguiente episodio en ${seg} s`;
    }, 1000);
  }
  function cerrarReproductor() {
    cancelarCuentaSig();
    const vid = $('bib-video');
    if (epActual && vid?.duration) {
      inv('biblioteca_progreso', { ruta: epActual.ruta, visto: vid.currentTime / vid.duration > 0.9, pos: vid.currentTime, dur: vid.duration }).catch(() => {});
    }
    if (subBlobUrl) { URL.revokeObjectURL(subBlobUrl); subBlobUrl = null; }
    if (vid) { vid.pause(); vid.querySelectorAll('track').forEach((t) => t.remove()); vid.removeAttribute('src'); vid.load(); }
    if ($('dlg-video')?.open) $('dlg-video').close();
    cargarBiblioteca();
  }
  $('dlg-vid-cerrar')?.addEventListener('click', cerrarReproductor);
  $('dlg-video')?.addEventListener('keydown', (e) => {
    const vid = $('bib-video'); if (!vid) return;
    if (e.key === ' ') { e.preventDefault(); vid.paused ? vid.play().catch(() => {}) : vid.pause(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); vid.currentTime = Math.min(vid.duration || 1e9, vid.currentTime + 10); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); vid.currentTime = Math.max(0, vid.currentTime - 10); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); vid.volume = Math.min(1, +(vid.volume + 0.1).toFixed(2)); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); vid.volume = Math.max(0, +(vid.volume - 0.1).toFixed(2)); }
    else if (e.key === ']') { e.preventDefault(); const v = Math.min(2, +(vid.playbackRate + 0.25).toFixed(2)); vid.playbackRate = v; if ($('dlg-vid-vel')) $('dlg-vid-vel').textContent = `${v}×`; toast(`Velocidad ${v}×`); }
    else if (e.key === '[') { e.preventDefault(); const v = Math.max(0.5, +(vid.playbackRate - 0.25).toFixed(2)); vid.playbackRate = v; if ($('dlg-vid-vel')) $('dlg-vid-vel').textContent = `${v}×`; toast(`Velocidad ${v}×`); }
    else if (e.key.toLowerCase() === 's') { e.preventDefault(); $('dlg-vid-intro')?.click(); }
    else if (e.key.toLowerCase() === 'f') { e.preventDefault(); document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : vid.requestFullscreen?.().catch(() => {}); }
    else if (e.key.toLowerCase() === 'n' && !$('dlg-vid-sig')?.hidden) { e.preventDefault(); $('dlg-vid-sig').click(); }
    else if (e.key === 'Escape') { e.preventDefault(); cerrarReproductor(); }
  });

  let bibDetGrupo = '__ALL__';
  function pintarDetalleSerie(serie, resetGrupo = true) {
    const det = $('bib-detalle'), gr = $('bib-principal');
    if (!serie) {
      const volvia = !det.hidden;
      det.hidden = true; gr.hidden = false;
      if (volvia) animarEntrada(gr, 'entra-panel');
      return;
    }
    const entrando = det.hidden;
    det.hidden = false; gr.hidden = true;
    if (entrando) animarEntrada(det, 'entra-derecha');
    if (resetGrupo) bibDetGrupo = '__ALL__';
    $('bib-det-tit').textContent = serie.titulo;
    const pctSerie = serie.total ? Math.round(serie.vistos / serie.total * 100) : 0;
    $('bib-det-sub').textContent = `${serie.vistos} de ${serie.total} episodios vistos (${pctSerie} %)`;

    // Banner difuminado + póster vertical 2:3 estilo Crunchyroll
    const posterSrc = serie.poster_custom ? `http://vid.localhost/sposter/${encodeURIComponent(serie.poster_custom)}?v=${bibPosterVer}`
      : (serie.poster_hex ? `http://vid.localhost/poster/${serie.poster_hex}` : (serie.thumb_hex ? `http://vid.localhost/thumb/${serie.thumb_hex}` : ''));
    const bgEl = $('bib-det-bg'), portImg = $('bib-det-port-img');
    if (bgEl) bgEl.style.backgroundImage = posterSrc ? `url("${posterSrc}")` : '';
    if (portImg) {
      if (posterSrc) { portImg.style.display = ''; portImg.src = posterSrc; }
      else { portImg.style.display = 'none'; }
    }

    // Botón principal «Continuar / Ver» apunta al primer episodio sin terminar
    const proxEp = (serie.episodios || []).find((e) => !e.visto && e.pos > 3)
      || (serie.episodios || []).find((e) => !e.visto)
      || (serie.episodios || [])[0];
    const btnPlay = $('bib-det-play');
    if (btnPlay && proxEp) {
      const etq = proxEp.pos > 3 && !proxEp.visto ? `Continuar ${proxEp.ep ? 'Cap ' + proxEp.ep : proxEp.nombre.slice(0, 22)}` : `Ver ${proxEp.ep ? 'Cap ' + proxEp.ep : proxEp.nombre.slice(0, 22)}`;
      btnPlay.innerHTML = `<span class="icono">&#xE768;</span>${etq}`;
      btnPlay.onclick = () => abrirReproductor(proxEp, serie.episodios);
    }

    if ($('bib-det-portada')) {
      $('bib-det-portada').onclick = async () => {
        try {
          const nom = await inv('biblioteca_serie_portada', { serie: serie.id });
          if (nom) { bibPosterVer = Date.now(); toast('Portada actualizada'); cargarBiblioteca(); }
        } catch (e) { toast(String(e), true); }
      };
    }
    if ($('bib-det-carpeta')) {
      $('bib-det-carpeta').onclick = () => inv('abrir_carpeta_ruta', { ruta: serie.id }).catch((e) => toast(String(e), true));
    }
    $$('#bib-det-estados [data-sest]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sest === (serie.estado || '')));
    $$('#bib-det-estados [data-sest]').forEach((b) => {
      b.onclick = async () => {
        const nv = serie.estado === b.dataset.sest ? '' : b.dataset.sest;
        serie.estado = nv;
        await inv('biblioteca_serie_estado', { serie: serie.id, estado: nv });
        pintarDetalleSerie(serie, false);
      };
    });

    // Pestañas interactivas de temporada / sección (Temporada 1, Temporada 2, Películas, Especiales)
    const grupos = [...new Set((serie.episodios || []).map((e) => e.grupo).filter(Boolean))];
    const tabsBox = $('bib-det-tabs');
    if (tabsBox) {
      if (grupos.length >= 2) {
        tabsBox.hidden = false;
        tabsBox.textContent = '';
        [['__ALL__', `Todas (${serie.episodios.length})`], ...grupos.map((g) => [g, `${g} (${serie.episodios.filter((e) => e.grupo === g).length})`])].forEach(([val, lbl]) => {
          const bt = document.createElement('button');
          bt.type = 'button'; bt.className = 'pal-tab-btn';
          bt.textContent = lbl;
          bt.setAttribute('aria-pressed', bibDetGrupo === val ? 'true' : 'false');
          bt.onclick = () => { bibDetGrupo = val; pintarDetalleSerie(serie, false); };
          tabsBox.append(bt);
        });
      } else {
        tabsBox.hidden = true;
      }
    }

    const epsVis = bibDetGrupo === '__ALL__' ? serie.episodios : serie.episodios.filter((e) => e.grupo === bibDetGrupo);
    const list = $('bib-ep-lista'); list.textContent = '';
    let ultGrupo = null;
    epsVis.forEach((ep) => {
      if (bibDetGrupo === '__ALL__' && ep.grupo && ep.grupo !== ultGrupo) {
        ultGrupo = ep.grupo;
        const hd = document.createElement('div');
        hd.style.cssText = 'margin:10px 0 2px; font:650 var(--fs-sm)/1.2 var(--f-titulo); color:var(--ac-1); letter-spacing:.02em;';
        hd.textContent = ep.grupo;
        list.append(hd);
      }
      const row = document.createElement('div'); row.className = 'bib-ep-fila' + (ep.visto ? ' visto' : '');
      const pct = ep.dur > 0 ? Math.min(100, Math.round(ep.pos / ep.dur * 100)) : (ep.visto ? 100 : 0);
      row.innerHTML = `<div class="bib-ep-thumb"><img loading="lazy" src="http://vid.localhost/thumb/${ep.hex}" alt="" data-fallo="ocultar">${pct > 0 ? `<span class="bib-bar"><i style="width:${pct}%"></i></span>` : ''}</div>
        <div class="bib-ep-info"><b></b><small>${ep.ep ? `Episodio ${ep.ep} · ` : ''}${(ep.ext || 'MP4').toUpperCase()}${ep.tiene_sub ? ' · SUB' : ''} · ${ep.tam_mb ?? 0} MB${ep.pos > 3 && !ep.visto ? ` · ${fmtT(ep.pos)}` : ''}</small></div>
        <div class="fila-flex"><button type="button" class="boton chico b-play"><span class="icono">&#xE768;</span>${ep.html5 ? (ep.pos > 3 && !ep.visto ? 'Reanudar' : 'Ver') : 'Abrir'}</button><button type="button" class="boton fantasma solo-icono chico b-ext" title="Abrir en reproductor externo"><span class="icono">&#xE8A7;</span></button><button type="button" class="boton fantasma solo-icono chico b-chk" title="${ep.visto ? 'Marcar pendiente' : 'Marcar visto'}"><span class="icono">${ep.visto ? '&#xE73E;' : '&#xE739;'}</span></button></div>`;
      const bEl = row.querySelector('b');
      bEl.textContent = limpiarTitVid(ep.nombre);
      bEl.title = ep.nombre;
      row.querySelector('.b-play').onclick = () => abrirReproductor(ep, serie.episodios);
      row.querySelector('.bib-ep-thumb').onclick = () => abrirReproductor(ep, serie.episodios);
      row.querySelector('.b-ext').onclick = () => inv('biblioteca_abrir_externo', { ruta: ep.ruta }).catch((e) => toast(String(e), true));
      row.querySelector('.b-chk').onclick = async () => {
        ep.visto = !ep.visto;
        await inv('biblioteca_progreso', { ruta: ep.ruta, visto: ep.visto, pos: ep.visto ? 0 : ep.pos, dur: ep.dur });
        serie.vistos = serie.episodios.filter((x) => x.visto).length;
        pintarDetalleSerie(serie, false);
      };
      list.append(row);
    });
  }
  $('bib-volver')?.addEventListener('click', () => { bibSerieActiva = null; pintarBiblioteca(); });

  function pintarBiblioteca() {
    if (!bibData) return;
    pintarCarpetasBib();
    if (bibSerieActiva) {
      const s = (bibData.series || []).find((x) => x.id === bibSerieActiva);
      if (s) return pintarDetalleSerie(s, false);
      bibSerieActiva = null;
    }
    pintarDetalleSerie(null);
    const q = ($('bib-buscar')?.value || '').trim().toLowerCase();
    const seg = bibData.seguir || [];

    // Hero «Seguir viendo» con el último episodio reproducido
    const hero = $('bib-hero');
    if (hero) {
      const topEp = !q && seg.length ? seg[0] : null;
      hero.hidden = !topEp;
      if (topEp) {
        const pct = topEp.dur > 0 ? Math.min(100, Math.round(topEp.pos / topEp.dur * 100)) : 0;
        const hImg = $('bib-hero-img');
        hImg.style.display = '';
        hImg.src = `http://vid.localhost/thumb/${topEp.hex}`;
        $('bib-hero-bar').style.width = pct + '%';
        $('bib-hero-tit').textContent = limpiarTitVid(topEp.nombre);
        $('bib-hero-tit').title = topEp.nombre;
        $('bib-hero-sub').textContent = `${topEp.serie ? topEp.serie + ' · ' : ''}Te quedaste en ${fmtT(topEp.pos)}${topEp.dur ? ' / ' + fmtT(topEp.dur) : ''}`;
        const playFn = () => abrirReproductor(topEp, [topEp]);
        $('bib-hero-play').onclick = playFn;
        $('bib-hero-thumb').onclick = playFn;
        $('bib-hero-ext').onclick = () => inv('biblioteca_abrir_externo', { ruta: topEp.ruta }).catch((e) => toast(String(e), true));
      }
    }

    const segBox = $('bib-seguir-wrap'), segGrid = $('bib-seguir');
    if (segBox && segGrid) {
      const restoSeg = seg.slice(1);
      segBox.hidden = !restoSeg.length || !!q;
      segGrid.textContent = '';
      restoSeg.forEach((ep) => {
        const pct = ep.dur > 0 ? Math.min(100, Math.round(ep.pos / ep.dur * 100)) : 0;
        const c = document.createElement('button'); c.type = 'button'; c.className = 'bib-card';
        c.innerHTML = `<span class="bib-mini"><img loading="lazy" src="http://vid.localhost/thumb/${ep.hex}" alt="" data-fallo="ocultar"><span class="bib-play-ico">&#xE768;</span><span class="bib-bar"><i style="width:${pct}%"></i></span><span class="chip insignia">${fmtT(ep.pos)}</span></span><span class="bib-tit"></span><small class="bib-sub"></small>`;
        const titEl = c.querySelector('.bib-tit');
        titEl.textContent = limpiarTitVid(ep.nombre);
        titEl.title = ep.nombre;
        c.querySelector('.bib-sub').textContent = ep.serie || (ep.ext || 'MP4').toUpperCase();
        c.onclick = () => abrirReproductor(ep, [ep]);
        segGrid.append(c);
      });
    }

    const serGrid = $('bib-series-grid'), serWrap = $('bib-series-wrap');
    const grid = $('bib-grid'), suelWrap = $('bib-sueltos-wrap');
    if (!grid) return;
    if (serGrid) serGrid.textContent = '';
    grid.textContent = '';
    const series = (bibData.series || []).filter((s) => {
      if (q && !s.titulo.toLowerCase().includes(q)) return false;
      if (bibFiltro === 'videos') return false;
      if (bibFiltro === 'viendo') return s.estado === 'viendo' || (s.vistos > 0 && s.vistos < s.total);
      if (bibFiltro === 'favorito') return s.estado === 'favorito';
      return true;
    }).sort((a, b) => {
      const ta = a.titulo || a.nombre || '', tb = b.titulo || b.nombre || '';
      if (bibOrden === 'episodios') return ((b.total || 0) - (a.total || 0)) || ta.localeCompare(tb, 'es');
      if (bibOrden === 'progreso') return ((b.vistos > 0 && b.vistos < b.total ? 1 : 0) - (a.vistos > 0 && a.vistos < a.total ? 1 : 0)) || ta.localeCompare(tb, 'es');
      return ta.localeCompare(tb, 'es');
    });
    const sueltos = (bibData.sueltos || []).filter((v) => {
      if (q && !v.nombre.toLowerCase().includes(q)) return false;
      if (bibFiltro === 'series' || bibFiltro === 'viendo' || bibFiltro === 'favorito') return false;
      return true;
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    // Pósteres verticales 2:3 estilo Crunchyroll para Animes / Series
    if (serWrap) serWrap.hidden = !series.length;
    if ($('bib-series-cnt')) $('bib-series-cnt').textContent = `${series.length} ${series.length === 1 ? 'serie' : 'series'}`;
    series.forEach((s) => {
      const c = document.createElement('button'); c.type = 'button'; c.className = 'bib-poster-card';
      const src = s.poster_custom ? `http://vid.localhost/sposter/${encodeURIComponent(s.poster_custom)}?v=${bibPosterVer}`
        : (s.poster_hex ? `http://vid.localhost/poster/${s.poster_hex}` : (s.thumb_hex ? `http://vid.localhost/thumb/${s.thumb_hex}` : ''));
      const pct = s.total ? Math.round(s.vistos / s.total * 100) : 0;
      const estTag = s.estado === 'favorito' ? '<span class="chip ac">★</span>' : (s.estado ? `<span class="chip">${s.estado}</span>` : '');
      c.innerHTML = `${src ? `<img loading="lazy" src="${src}" alt="" data-fallo="ocultar">` : ''}
        <span class="bib-poster-scrim"></span>
        <span class="bib-poster-top"><span class="chip ac">${s.vistos}/${s.total} ep</span>${estTag}</span>
        <span class="bib-poster-play">&#xE768;</span>
        <span class="bib-poster-info"><b></b><small>${s.total === 1 ? 'Película / OVA' : `${s.total} episodios`}</small></span>
        ${pct > 0 ? `<span class="bib-bar"><i style="width:${pct}%"></i></span>` : ''}`;
      c.querySelector('b').textContent = s.titulo;
      c.onclick = () => { bibSerieActiva = s.id; pintarDetalleSerie(s, true); };
      (serGrid || grid).append(c);
    });

    if (suelWrap) suelWrap.hidden = !sueltos.length;
    if ($('bib-sueltos-cnt')) $('bib-sueltos-cnt').textContent = `${sueltos.length} ${sueltos.length === 1 ? 'vídeo' : 'vídeos'}`;
    sueltos.forEach((v) => {
      const c = document.createElement('button'); c.type = 'button'; c.className = 'bib-card';
      const pct = v.dur > 0 ? Math.min(100, Math.round(v.pos / v.dur * 100)) : (v.visto ? 100 : 0);
      c.innerHTML = `<span class="bib-mini"><img loading="lazy" src="http://vid.localhost/thumb/${v.hex}" alt="" data-fallo="ocultar"><span class="bib-play-ico">&#xE768;</span><span class="chip insignia">${(v.ext || 'MP4').toUpperCase()}</span>${pct > 0 ? `<span class="bib-bar"><i style="width:${pct}%"></i></span>` : ''}</span><span class="bib-tit"></span><small class="bib-sub">${v.tam_mb ?? 0} MB${v.visto ? ' · Visto' : ''}</small>`;
      c.querySelector('.bib-tit').textContent = v.nombre;
      c.onclick = () => abrirReproductor(v, sueltos);
      grid.append(c);
    });

    $('bib-vacio').hidden = series.length > 0 || sueltos.length > 0;
  }

  $$('#bib-filtros [data-bf]').forEach((b) => {
    b.onclick = () => {
      bibFiltro = b.dataset.bf;
      $$('#bib-filtros [data-bf]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      pintarBiblioteca();
    };
  });
  $('bib-orden')?.addEventListener('change', (e) => { bibOrden = e.target.value; pintarBiblioteca(); });
  $('bib-buscar')?.addEventListener('input', pintarBiblioteca);
  $('bib-anadir-empty')?.addEventListener('click', () => anadirCarpetaBib());

  async function anadirCarpetaBib() {
    try {
      const r = await inv('biblioteca_elegir_carpeta');
      if (r) { toast('Carpeta añadida: ' + r); cargarBiblioteca(); }
    } catch (e) { toast('No se pudo elegir carpeta: ' + e, true); }
  }

  /* ==================== 4B. BIBLIOTECA DE JUEGOS EXTERNOS / PORTABLES ==================== */
  let jueData = null, jueFiltro = 'todo', jueEditId = null;
  const fmtHoras = (seg) => {
    seg = Number(seg || 0);
    if (seg < 60) return 'Sin tiempo registrado';
    const m = Math.round(seg / 60);
    if (m < 60) return `${m} min jugados`;
    const h = Math.floor(m / 60), rm = m % 60;
    return rm ? `${h} h ${rm} min` : `${h} h jugadas`;
  };
  const hexUtf8 = (s) => [...new TextEncoder().encode(String(s || ''))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let bibPosterVer = Date.now();
  const portadaJuegoHtml = (j) => {
    if (j.portada) {
      return `<img class="cover" loading="lazy" src="http://vid.localhost/gcover/${encodeURIComponent(j.portada)}?v=${bibPosterVer}" alt="" data-fallo="quitar">`;
    }
    return `<img class="ico-hd" loading="lazy" src="http://ico.localhost/${hexUtf8(j.exe)}" alt="" data-fallo="ocultar">`;
  };

  async function cargarJuegos() {
    try {
      jueData = await inv('juegos_leer');
      if ($('jue-auto-sw')) $('jue-auto-sw').checked = jueData.modo_juego_auto !== false;
      pintarJuegos();
    } catch (e) { toast('No se pudo leer la biblioteca de juegos: ' + e, true); }
  }

  async function lanzarJuego(j) {
    try {
      await inv('juego_lanzar', { id: j.id });
      cargarJuegos();
    } catch (e) { toast(String(e), true); }
  }

  function abrirEditJuego(j) {
    jueEditId = j.id;
    $('dj-nombre').value = j.nombre || '';
    $('dj-cat').value = j.categoria || 'PC';
    $('dj-args').value = j.args || '';
    $('dj-exe').value = j.exe || '';
    $('dlg-juego').showModal();
  }
  $('dj-cancel')?.addEventListener('click', () => $('dlg-juego').close());
  $('dj-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!jueEditId) return;
    try {
      await inv('juego_guardar', {
        juego: { id: jueEditId, nombre: $('dj-nombre').value, categoria: $('dj-cat').value, args: $('dj-args').value }
      });
      $('dlg-juego').close();
      toast('Juego actualizado');
      cargarJuegos();
    } catch (err) { toast(String(err), true); }
  });
  $('dj-borrar')?.addEventListener('click', async () => {
    if (!jueEditId) return;
    await inv('juego_borrar', { id: jueEditId }).catch(() => {});
    $('dlg-juego').close();
    toast('Quitado de la biblioteca (tus archivos en disco siguen intactos)');
    cargarJuegos();
  });

  function pintarJuegos() {
    if (!jueData) return;
    const grid = $('jue-grid'); if (!grid) return;
    const q = ($('jue-buscar')?.value || '').trim().toLowerCase();
    const corriendo = new Set(jueData.corriendo || []);
    const todos = [...(jueData.juegos || [])];

    // Hero «Último jugado»
    const hero = $('jue-hero');
    if (hero) {
      const rec = [...todos].filter((j) => (j.ultimo_t || 0) > 0).sort((a, b) => (b.ultimo_t || 0) - (a.ultimo_t || 0))[0];
      hero.hidden = !rec || !!q;
      if (rec && !q) {
        $('jue-hero-media').innerHTML = portadaJuegoHtml(rec);
        $('jue-hero-media').onclick = () => lanzarJuego(rec);
        $('jue-hero-tit').textContent = rec.nombre;
        $('jue-hero-sub').textContent = `${rec.categoria || 'PC'} · ${fmtHoras(rec.jugado_seg)}${rec.veces ? ` · ${rec.veces} ${rec.veces === 1 ? 'sesión' : 'sesiones'}` : ''}`;
        $('jue-hero-play').onclick = () => lanzarJuego(rec);
        $('jue-hero-dir').onclick = () => inv('abrir_carpeta_ruta', { ruta: rec.exe }).catch((e) => toast(String(e), true));
      }
    }

    const vis = todos.filter((j) => {
      if (q && !(j.nombre || '').toLowerCase().includes(q) && !(j.categoria || '').toLowerCase().includes(q)) return false;
      if (jueFiltro === 'favorito') return !!j.favorito;
      if (jueFiltro !== 'todo') return (j.categoria || 'PC') === jueFiltro;
      return true;
    }).sort((a, b) => (b.favorito ? 1 : 0) - (a.favorito ? 1 : 0) || (b.ultimo_t || 0) - (a.ultimo_t || 0) || (a.nombre || '').localeCompare(b.nombre || '', 'es'));

    grid.textContent = '';
    vis.forEach((j) => {
      const vivo = corriendo.has(j.id);
      const card = document.createElement('div'); card.className = 'jue-card' + (vivo ? ' corriendo' : '');
      const port = document.createElement('div'); port.className = 'jue-portada';
      port.innerHTML = `${portadaJuegoHtml(j)}
        <span class="chip ${vivo ? 'ok' : ''} insignia">${vivo ? '<span class="punto"></span>Jugando' : (j.categoria || 'PC')}</span>
        <button type="button" class="jue-fav ${j.favorito ? 'on' : ''}" title="${j.favorito ? 'Quitar de favoritos' : 'Marcar favorito'}">★</button>`;
      port.onclick = (ev) => { if (ev.target.closest('.jue-fav')) return; lanzarJuego(j); };
      port.querySelector('.jue-fav').onclick = async () => {
        j.favorito = !j.favorito;
        await inv('juego_guardar', { juego: { id: j.id, favorito: j.favorito } }).catch(() => {});
        pintarJuegos();
      };

      const info = document.createElement('div'); info.className = 'jue-info';
      const b = document.createElement('b'); b.textContent = j.nombre; b.title = j.nombre;
      const sm = document.createElement('small'); sm.textContent = fmtHoras(j.jugado_seg);
      info.append(b, sm);

      const pie = document.createElement('div'); pie.className = 'jue-pie';
      const btnPlay = document.createElement('button'); btnPlay.type = 'button'; btnPlay.className = 'boton primario chico';
      btnPlay.innerHTML = `<span class="icono">&#xE768;</span>${vivo ? 'En curso' : 'Jugar'}`;
      btnPlay.onclick = () => lanzarJuego(j);

      const acc = document.createElement('div'); acc.className = 'jue-acc';
      const mkI = (ico, tit, fn) => {
        const bt = document.createElement('button'); bt.type = 'button'; bt.className = 'boton fantasma solo-icono chico'; bt.title = tit;
        bt.innerHTML = `<span class="icono">${ico}</span>`; bt.onclick = fn; return bt;
      };
      acc.append(
        mkI('&#xE8B9;', 'Cambiar portada', async () => {
          const nom = await inv('juego_elegir_portada', { id: j.id }).catch((e) => { toast(String(e), true); return null; });
          if (nom) { toast('Portada actualizada'); cargarJuegos(); }
        }),
        mkI('&#xE838;', 'Abrir carpeta del juego', () => inv('abrir_carpeta_ruta', { ruta: j.exe }).catch((e) => toast(String(e), true))),
        mkI('&#xE70F;', 'Editar juego', () => abrirEditJuego(j)),
      );
      pie.append(btnPlay, acc);
      card.append(port, info, pie);
      grid.append(card);
    });

    $('jue-vacio').hidden = vis.length > 0;
  }

  async function anadirJuego() {
    try {
      const r = await inv('juego_elegir_exe');
      if (r) { toast('Añadido: ' + r.nombre); ponModoBib('juegos'); }
    } catch (e) { toast(String(e), true); }
  }
  async function escanearJuegos() {
    try {
      const r = await inv('juegos_escanear_carpeta');
      if (r && !r.cancelado) {
        toast(r.agregados ? `${r.agregados} juego${r.agregados === 1 ? '' : 's'} añadido${r.agregados === 1 ? '' : 's'}` : 'No se encontraron ejecutables nuevos en esa carpeta');
        ponModoBib('juegos');
      }
    } catch (e) { toast(String(e), true); }
  }

  $$('#jue-filtros [data-jf]').forEach((b) => {
    b.onclick = () => {
      jueFiltro = b.dataset.jf;
      $$('#jue-filtros [data-jf]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      pintarJuegos();
    };
  });
  $('jue-buscar')?.addEventListener('input', pintarJuegos);
  $('jue-auto-sw')?.addEventListener('change', (e) => {
    inv('juegos_cfg', { modoJuegoAuto: e.target.checked }).catch(() => {});
    toast(e.target.checked ? 'Modo Juego automático activado (0 % GPU al jugar)' : 'Modo Juego automático desactivado');
  });
  $('jue-anadir-empty')?.addEventListener('click', anadirJuego);
  $('jue-escanear-empty')?.addEventListener('click', escanearJuegos);
  window.__TAURI__?.event?.listen?.('juegos_actualizados', () => { if (bibModo === 'juegos') cargarJuegos(); });

  /* ==================== 4C. LECTOR DE MANGA (.cbz/.zip/carpetas) Y PDF ==================== */
  let lecLista = [], lecItem = null, lecPag = 0, lecModo = 'manga', lecZoom = 100;

  async function cargarLectura() {
    try {
      lecLista = await inv('lectura_leer');
      pintarLectura();
    } catch (e) { toast(String(e), true); }
  }

  function pintarLectura() {
    const grid = $('lec-grid'); if (!grid) return;
    const q = ($('lec-buscar')?.value || '').trim().toLowerCase();
    const vis = (lecLista || []).filter((x) => !q || (x.titulo || '').toLowerCase().includes(q));
    if ($('lec-cuenta')) $('lec-cuenta').textContent = `${vis.length} ${vis.length === 1 ? 'título' : 'títulos'}`;
    grid.textContent = '';
    vis.forEach((it) => {
      const card = document.createElement('div'); card.className = 'lec-card';
      const pct = it.total ? Math.min(100, Math.round(((it.pag || 0) + 1) / it.total * 100)) : 0;
      const tipoLbl = it.tipo === 'pdf' ? 'PDF' : (it.tipo === 'cbz' ? 'CBZ' : 'Manga');
      const port = document.createElement('div'); port.className = 'lec-port';
      port.innerHTML = `<img loading="lazy" src="http://vid.localhost/lpag/${it.hex}/0" alt="" data-fallo="ocultar">
        <span class="chip ac insignia">${tipoLbl}</span>
        ${pct > 0 ? `<span class="bib-bar"><i style="width:${pct}%"></i></span>` : ''}`;
      port.onclick = () => abrirLector(it);

      const info = document.createElement('div'); info.className = 'jue-info';
      const b = document.createElement('b'); b.textContent = it.titulo; b.title = it.titulo;
      const sm = document.createElement('small'); sm.textContent = `Pág ${(it.pag || 0) + 1} / ${it.total}`;
      info.append(b, sm);

      const pie = document.createElement('div'); pie.className = 'jue-pie';
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'boton primario chico';
      btn.innerHTML = '<span class="icono">&#xE82D;</span>Leer';
      btn.onclick = () => abrirLector(it);
      const del = document.createElement('button'); del.type = 'button'; del.className = 'boton fantasma solo-icono chico';
      del.title = 'Quitar de la estantería';
      del.innerHTML = '<span class="icono">&#xE74D;</span>';
      del.onclick = async () => { lecLista = await inv('lectura_quitar', { id: it.id }); pintarLectura(); };
      pie.append(btn, del);
      card.append(port, info, pie);
      grid.append(card);
    });
    if ($('lec-vacio')) $('lec-vacio').hidden = vis.length > 0;
  }

  function pintarPaginaLector() {
    if (!lecItem) return;
    const vis = $('lec-visor');
    vis.style.setProperty('--lec-zoom', lecZoom + '%');
    if ($('lec-zval')) $('lec-zval').textContent = lecZoom + ' %';
    if ($('lec-pag-lbl')) $('lec-pag-lbl').textContent = `Página ${lecPag + 1} / ${lecItem.total}`;
    vis.textContent = '';
    if (lecModo === 'vertical') {
      const desde = lecPag, hasta = Math.min(lecItem.total, lecPag + 8);
      for (let i = desde; i < hasta; i++) {
        const img = document.createElement('img');
        img.src = `http://vid.localhost/lpag/${lecItem.hex}/${i}`;
        img.alt = `Página ${i + 1}`;
        vis.append(img);
      }
      if (hasta < lecItem.total) {
        const mas = document.createElement('button'); mas.type = 'button'; mas.className = 'boton primario';
        mas.textContent = `Cargar siguientes páginas (${hasta + 1}–${Math.min(lecItem.total, hasta + 8)})`;
        mas.onclick = () => { lecPag = hasta; guardarProgresoLector(); pintarPaginaLector(); vis.scrollTop = 0; };
        vis.append(mas);
      }
    } else {
      const img = document.createElement('img');
      img.src = `http://vid.localhost/lpag/${lecItem.hex}/${lecPag}`;
      img.alt = `Página ${lecPag + 1}`;
      img.onclick = () => cambiarPagLector(1);
      vis.append(img);
      // Precargar la pagina siguiente en silencio para pasar paginas sin espera
      if (lecPag + 1 < lecItem.total) { const pre = new Image(); pre.src = `http://vid.localhost/lpag/${lecItem.hex}/${lecPag + 1}`; }
    }
    vis.scrollTop = 0;
  }
  function guardarProgresoLector() {
    if (!lecItem) return;
    lecItem.pag = lecPag; lecItem.modo = lecModo;
    inv('lectura_progreso', { id: lecItem.id, pag: lecPag, modo: lecModo }).catch(() => {});
  }
  function cambiarPagLector(delta) {
    if (!lecItem) return;
    const paso = lecModo === 'vertical' ? delta * 8 : delta;
    const nv = Math.max(0, Math.min(lecItem.total - 1, lecPag + paso));
    if (nv !== lecPag) { lecPag = nv; guardarProgresoLector(); pintarPaginaLector(); }
  }
  function abrirLector(it) {
    lecItem = it;
    lecPag = Math.max(0, Math.min((it.total || 1) - 1, it.pag || 0));
    lecModo = it.modo || (it.tipo === 'pdf' ? 'vertical' : 'manga');
    $('lec-dlg-tit').textContent = it.titulo;
    $$('#lec-modos [data-lmodo]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lmodo === lecModo));
    pintarPaginaLector();
    if (!$('dlg-lector').open) $('dlg-lector').showModal();
  }
  $$('#lec-modos [data-lmodo]').forEach((b) => {
    b.onclick = () => {
      lecModo = b.dataset.lmodo;
      $$('#lec-modos [data-lmodo]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      guardarProgresoLector(); pintarPaginaLector();
    };
  });
  $('lec-calido')?.addEventListener('click', (e) => {
    const on = !$('lec-visor').classList.contains('calido');
    $('lec-visor').classList.toggle('calido', on);
    e.currentTarget.setAttribute('aria-pressed', on);
  });
  $('lec-zmenos')?.addEventListener('click', () => { lecZoom = Math.max(50, lecZoom - 10); pintarPaginaLector(); });
  $('lec-zmas')?.addEventListener('click', () => { lecZoom = Math.min(160, lecZoom + 10); pintarPaginaLector(); });
  $('lec-ant')?.addEventListener('click', () => cambiarPagLector(-1));
  $('lec-sig')?.addEventListener('click', () => cambiarPagLector(1));
  $('lec-cerrar')?.addEventListener('click', () => { $('dlg-lector').close(); cargarLectura(); });
  $('dlg-lector')?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); cambiarPagLector(lecModo === 'manga' ? -1 : 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); cambiarPagLector(lecModo === 'manga' ? 1 : -1); }
    else if (e.key === 'Escape') { e.preventDefault(); $('dlg-lector').close(); cargarLectura(); }
  });
  $('lec-buscar')?.addEventListener('input', pintarLectura);
  async function anadirLecturaArchivo() {
    try {
      const r = await inv('lectura_anadir_archivo');
      if (r) { toast(`Añadido: ${r.titulo} (${r.total} págs)`); ponModoBib('lectura'); }
    } catch (e) { toast(String(e), true); }
  }
  async function anadirLecturaCarpeta() {
    try {
      const r = await inv('lectura_anadir_carpeta');
      if (r) { toast(`Añadido: ${r.titulo} (${r.total} págs)`); ponModoBib('lectura'); }
    } catch (e) { toast(String(e), true); }
  }
  $('lec-arch-empty')?.addEventListener('click', anadirLecturaArchivo);
  $('lec-carp-empty')?.addEventListener('click', anadirLecturaCarpeta);

  /* ==================== 4D. REPRODUCTOR DE MÚSICA LOCAL + ECUALIZADOR 5 BANDAS ==================== */
  let musData = null, musPistasVis = [], musIdx = -1, musShuf = false, musRep = false;
  let musCtx = null, musFiltros = [], musAn = null, musRaf = 0;

  function asegurarAudioEq() {
    if (musCtx) { if (musCtx.state === 'suspended') musCtx.resume(); return; }
    const el = $('mus-audio'); if (!el) return;
    musCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = musCtx.createMediaElementSource(el);
    const freqs = [60, 230, 910, 3600, 14000];
    musFiltros = freqs.map((f, i) => {
      const flt = musCtx.createBiquadFilter();
      flt.type = i === 0 ? 'lowshelf' : (i === 4 ? 'highshelf' : 'peaking');
      flt.frequency.value = f;
      flt.Q.value = 1.1;
      flt.gain.value = 0;
      return flt;
    });
    musAn = musCtx.createAnalyser();
    musAn.fftSize = 128;
    src.connect(musFiltros[0]);
    for (let i = 0; i < musFiltros.length - 1; i++) musFiltros[i].connect(musFiltros[i + 1]);
    musFiltros[musFiltros.length - 1].connect(musAn);
    musAn.connect(musCtx.destination);
  }

  function loopVizMusica() {
    const cv = $('mus-viz'), el = $('mus-audio');
    if (!cv || !musAn || !el || el.paused) { musRaf = 0; return; }
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const data = new Uint8Array(musAn.frequencyBinCount);
    musAn.getByteFrequencyData(data);
    ctx.clearRect(0, 0, w, h);
    const ac1 = getComputedStyle(document.documentElement).getPropertyValue('--ac-1').trim() || '#ff7e79';
    const ac2 = getComputedStyle(document.documentElement).getPropertyValue('--ac-2').trim() || '#1bd5b0';
    const grd = ctx.createLinearGradient(0, 0, w, 0);
    grd.addColorStop(0, ac1); grd.addColorStop(1, ac2);
    ctx.fillStyle = grd;
    const n = 36, bw = (w - (n - 1) * 3) / n;
    for (let i = 0; i < n; i++) {
      const v = data[Math.min(data.length - 1, Math.floor(i * 1.3))] / 255;
      const bh = Math.max(4, v * (h - 10));
      ctx.beginPath();
      ctx.roundRect(i * (bw + 3), h - bh - 4, bw, bh, 3);
      ctx.fill();
    }
    musRaf = requestAnimationFrame(loopVizMusica);
  }

  async function cargarMusica() {
    try {
      musData = await inv('musica_leer');
      pintarMusica();
    } catch (e) { toast(String(e), true); }
  }
  async function anadirCarpetaMusica() {
    try {
      const r = await inv('musica_anadir_carpeta');
      if (r) { toast('Carpeta de música añadida'); cargarMusica(); }
    } catch (e) { toast(String(e), true); }
  }

  function tocarPistaIdx(idx) {
    if (!musPistasVis.length) return;
    musIdx = ((idx % musPistasVis.length) + musPistasVis.length) % musPistasVis.length;
    const p = musPistasVis[musIdx];
    const el = $('mus-audio'); if (!el) return;
    asegurarAudioEq();
    el.src = `http://vid.localhost/aud/${p.hex}`;
    if ($('mus-tit')) $('mus-tit').textContent = p.nombre;
    if ($('mus-album')) $('mus-album').textContent = `${p.album} · ${p.ext}`;
    el.play().then(() => {
      if ($('mus-play')) $('mus-play').innerHTML = '<span class="icono">&#xE769;</span>Pausar';
      if (!musRaf) musRaf = requestAnimationFrame(loopVizMusica);
      sincronizarMiniMusica();
    }).catch(() => {});
    pintarMusicaLista();
    sincronizarMiniMusica();
  }

  function pintarMusicaLista() {
    const box = $('mus-lista'); if (!box || !musData) return;
    const q = ($('mus-buscar')?.value || '').trim().toLowerCase();
    const actualRuta = musPistasVis[musIdx]?.ruta || '';
    musPistasVis = (musData.pistas || []).filter((p) => !q || p.nombre.toLowerCase().includes(q) || p.album.toLowerCase().includes(q));
    musIdx = musPistasVis.findIndex((p) => p.ruta === actualRuta);
    if ($('mus-cuenta')) $('mus-cuenta').textContent = `${musPistasVis.length} pistas`;
    box.textContent = '';
    musPistasVis.forEach((p, i) => {
      const row = document.createElement('button'); row.type = 'button';
      row.className = 'mus-fila' + (i === musIdx ? ' sonando' : '');
      row.innerHTML = `<span class="icono" style="color:${i === musIdx ? 'var(--ac-1)' : 'var(--txt-3)'}">${i === musIdx ? '&#xE768;' : '&#xE8D6;'}</span><div style="min-width:0"><b></b><small></small></div><span class="chip">${p.ext} · ${p.tam_mb} MB</span>`;
      row.querySelector('b').textContent = p.nombre;
      row.querySelector('small').textContent = p.album;
      row.onclick = () => tocarPistaIdx(i);
      box.append(row);
    });
    if ($('mus-vacio')) $('mus-vacio').hidden = musPistasVis.length > 0;
  }

  function pintarMusica() {
    if (!musData) return;
    const cb = $('mus-carpetas');
    if (cb) {
      cb.textContent = '';
      (musData.carpetas || []).forEach((c) => {
        const ch = document.createElement('span'); ch.className = 'chip bib-dir-chip'; ch.title = c;
        const nom = c.split(/[\\/]/).filter(Boolean).pop() || c;
        ch.innerHTML = `<span class="icono" style="font-size:12px">&#xE8B7;</span><span></span><button type="button" title="Quitar carpeta">×</button>`;
        ch.querySelector('span:nth-child(2)').textContent = nom;
        ch.querySelector('button').onclick = async () => { musData = await inv('musica_quitar_carpeta', { ruta: c }); pintarMusica(); };
        cb.append(ch);
      });
    }
    pintarMusicaLista();
  }

  $('mus-play')?.addEventListener('click', () => {
    const el = $('mus-audio'); if (!el) return;
    if (!el.src && musPistasVis.length) return tocarPistaIdx(0);
    if (el.paused) {
      asegurarAudioEq();
      el.play().then(() => { $('mus-play').innerHTML = '<span class="icono">&#xE769;</span>Pausar'; if (!musRaf) musRaf = requestAnimationFrame(loopVizMusica); }).catch(() => {});
    } else {
      el.pause();
      $('mus-play').innerHTML = '<span class="icono">&#xE768;</span>Reproducir';
    }
  });
  $('mus-ant')?.addEventListener('click', () => tocarPistaIdx(musIdx > 0 ? musIdx - 1 : musPistasVis.length - 1));
  $('mus-sig')?.addEventListener('click', () => tocarPistaIdx(musShuf ? Math.floor(Math.random() * musPistasVis.length) : musIdx + 1));
  $('mus-shuf')?.addEventListener('click', (e) => { musShuf = !musShuf; e.currentTarget.setAttribute('aria-pressed', musShuf); });
  $('mus-rep')?.addEventListener('click', (e) => { musRep = !musRep; e.currentTarget.setAttribute('aria-pressed', musRep); });
  $('mus-audio')?.addEventListener('timeupdate', () => {
    const el = $('mus-audio'); if (!el?.duration) return;
    const pct = Math.round((el.currentTime / el.duration) * 1000);
    if ($('mus-seek')) { $('mus-seek').value = pct; $('mus-seek').style.setProperty('--v', (pct / 10) + '%'); }
    if ($('mus-tiempo')) $('mus-tiempo').textContent = `${fmtT(el.currentTime)} / ${fmtT(el.duration)}`;
  });
  $('mus-audio')?.addEventListener('ended', () => {
    if (musRep) { $('mus-audio').currentTime = 0; $('mus-audio').play().catch(() => {}); }
    else if (musPistasVis.length) tocarPistaIdx(musShuf ? Math.floor(Math.random() * musPistasVis.length) : musIdx + 1);
  });
  $('mus-seek')?.addEventListener('input', (e) => {
    const el = $('mus-audio'); if (!el?.duration) return;
    el.currentTime = (Number(e.target.value) / 1000) * el.duration;
  });
  $$('#mus-eq [data-eqi]').forEach((inp) => {
    inp.oninput = () => {
      const i = Number(inp.dataset.eqi), g = Number(inp.value);
      if ($('eq-v' + i)) $('eq-v' + i).textContent = `${g > 0 ? '+' : ''}${g} dB`;
      if (musFiltros[i]) musFiltros[i].gain.value = g;
    };
  });
  $$('#mus-eq-presets [data-eq]').forEach((b) => {
    b.onclick = () => {
      const vals = b.dataset.eq.split(',').map(Number);
      $$('#mus-eq-presets [data-eq]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      vals.forEach((g, i) => {
        const inp = document.querySelector(`#mus-eq [data-eqi="${i}"]`);
        if (inp) inp.value = g;
        if ($('eq-v' + i)) $('eq-v' + i).textContent = `${g > 0 ? '+' : ''}${g} dB`;
        if (musFiltros[i]) musFiltros[i].gain.value = g;
      });
    };
  });
  $('mus-buscar')?.addEventListener('input', pintarMusicaLista);
  $('mus-anadir-empty')?.addEventListener('click', anadirCarpetaMusica);

  /* ==================== 5. SISTEMA Y UTILIDADES (4.ª SUB-PESTAÑA) ==================== */
  // 5A. Modos de escritorio en 1 clic
  $$('#modos-grid [data-modo]').forEach((b) => {
    b.onclick = async () => {
      const modo = b.dataset.modo;
      b.disabled = true;
      try {
        const r = await inv('modo_escritorio', { modo });
        $$('#modos-grid [data-modo]').forEach((x) => x.setAttribute('aria-pressed', x === b));
        if ($('modo-actual-chip')) $('modo-actual-chip').textContent = r.titulo;
        toast(`${r.titulo} aplicado`);
      } catch (e) { toast('No se pudo aplicar el modo: ' + e, true); }
      finally { b.disabled = false; }
    };
  });

  // 5B. Fijar ventanas encima (Always on Top) y Opacidad
  async function cargarVentanasUtil() {
    const box = $('win-lista'); if (!box) return;
    try {
      const wins = await inv('ventanas_detalle');
      box.textContent = '';
      if (!wins.length) { box.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">No hay otras ventanas abiertas.</p>'; return; }
      wins.forEach((w) => {
        const row = document.createElement('div'); row.className = 'win-fila';
        const top = document.createElement('div'); top.className = 'win-top';
        const tit = document.createElement('span'); tit.className = 'win-tit'; tit.textContent = w.titulo; tit.title = w.titulo;
        let pinOn = !!w.encima;
        const pin = document.createElement('button'); pin.type = 'button'; pin.className = 'boton chico win-pin';
        pin.setAttribute('aria-pressed', pinOn);
        pin.innerHTML = `<span class="icono">&#xE718;</span>${pinOn ? 'Fijada' : 'Fijar'}`;
        pin.onclick = async () => {
          pinOn = !pinOn;
          try {
            await inv('ventana_ajustar', { hwnd: w.hwnd, encima: pinOn });
            pin.setAttribute('aria-pressed', pinOn);
            pin.innerHTML = `<span class="icono">&#xE718;</span>${pinOn ? 'Fijada' : 'Fijar'}`;
            toast(pinOn ? `Fijada encima: ${w.titulo}` : `Liberada: ${w.titulo}`);
          } catch (e) { pinOn = !pinOn; toast(String(e), true); }
        };
        top.append(tit, pin);

        const slRow = document.createElement('div'); slRow.className = 'anim-sl-row';
        const sl = document.createElement('input'); sl.type = 'range'; sl.className = 'deslizador'; sl.min = 25; sl.max = 100; sl.step = 5; sl.value = w.opacidad;
        const num = document.createElement('span'); num.className = 'num'; num.textContent = w.opacidad + ' %';
        sl.style.setProperty('--v', ((w.opacidad - 25) / 75 * 100) + '%');
        sl.oninput = () => {
          const v = +sl.value;
          sl.style.setProperty('--v', ((v - 25) / 75 * 100) + '%');
          num.textContent = v + ' %';
          inv('ventana_ajustar', { hwnd: w.hwnd, opacidad: v }).catch(() => {});
        };
        slRow.append(sl, num);
        row.append(top, slRow);
        box.append(row);
      });
    } catch (e) { box.innerHTML = `<p class="tenue">${escH(e)}</p>`; }
  }
  $('win-refrescar')?.addEventListener('click', cargarVentanasUtil);

  // 5C. Monitor de sistema + Top 8 procesos RAM
  async function cargarMonitor() {
    if (!$('mon-cpu')) return;
    try {
      const m = await inv('sistema_monitor');
      $('mon-cpu').textContent = `${Math.round(m.cpu_pct || 0)} %`;
      $('mon-cpu-b').style.width = `${Math.min(100, m.cpu_pct || 0)}%`;
      $('mon-ram').textContent = `${Math.round(m.ram_pct || 0)} %`;
      $('mon-ram-b').style.width = `${Math.min(100, m.ram_pct || 0)}%`;
      $('mon-ram-s').textContent = `${m.ram_usada_gb} / ${m.ram_total_gb} GB`;
      const dk = m.disco || {};
      $('mon-disk').textContent = `${Math.round(dk.usado_pct || 0)} %`;
      $('mon-disk-b').style.width = `${Math.min(100, dk.usado_pct || 0)}%`;
      $('mon-disk-s').textContent = `${dk.libre_gb ?? '--'} GB libres de ${dk.total_gb ?? '--'} GB`;
      if (m.bateria != null) {
        $('mon-bat').textContent = `${m.bateria} %`;
        $('mon-bat-b').style.width = `${m.bateria}%`;
        $('mon-bat-s').textContent = m.cargando ? 'Cargando' : 'En batería';
      } else {
        $('mon-bat').textContent = 'AC';
        $('mon-bat-b').style.width = '100%';
        $('mon-bat-s').textContent = 'Escritorio (corriente)';
      }
      const pl = $('mon-procs');
      if (pl) {
        pl.textContent = '';
        (m.procesos || []).forEach((p) => {
          const row = document.createElement('div'); row.className = 'proc-fila';
          const b = document.createElement('b'); b.textContent = p.nombre;
          const sp = document.createElement('span'); sp.textContent = `${p.ram_mb} MB`;
          row.append(b, sp); pl.append(row);
        });
      }
    } catch {}
  }
  $('mon-refrescar')?.addEventListener('click', cargarMonitor);

  // 5D. Snippets persistentes + Portapapeles visual
  let snippets = [];
  function pintarSnippets() {
    const box = $('snip-lista'); if (!box) return;
    box.textContent = '';
    if (!snippets.length) {
      box.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">Guarda textos frecuentes (correos, comandos, firmas) para copiarlos en 1 clic.</p>';
      return;
    }
    snippets.forEach((s) => {
      const it = document.createElement('div'); it.className = 'snip-item';
      const info = document.createElement('div'); info.style.minWidth = '0';
      const b = document.createElement('b'); b.textContent = s.titulo;
      const p = document.createElement('p'); p.textContent = s.texto; p.title = s.texto;
      info.append(b, p);
      const acc = document.createElement('div'); acc.className = 'fila-flex';
      const cp = document.createElement('button'); cp.type = 'button'; cp.className = 'boton chico'; cp.innerHTML = '<span class="icono">&#xE8C8;</span>Copiar';
      cp.onclick = () => inv('snippet_copiar', { texto: s.texto }).catch(() => {});
      const del = document.createElement('button'); del.type = 'button'; del.className = 'boton fantasma solo-icono chico'; del.title = 'Eliminar'; del.innerHTML = '<span class="icono">&#xE74D;</span>';
      del.onclick = async () => {
        snippets = await inv('snippets_guardar', { lista: snippets.filter((x) => x.id !== s.id) });
        pintarSnippets();
      };
      acc.append(cp, del);
      it.append(info, acc);
      box.append(it);
    });
  }
  async function cargarSnippetsYClip() {
    try { snippets = await inv('snippets_leer'); pintarSnippets(); } catch {}
    const ct = $('clip-tira'); if (!ct) return;
    try {
      const items = await inv('portapapeles');
      ct.textContent = '';
      if (!items?.length) { ct.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">Aún no hay elementos recientes en el portapapeles.</p>'; return; }
      items.slice(0, 12).forEach(([id, txt, esImg]) => {
        const c = document.createElement('button'); c.type = 'button'; c.className = 'clip-card';
        if (esImg) {
          c.innerHTML = `<img src="http://clip.localhost/${id}" alt="Imagen copiada" loading="lazy"><span>Imagen #${id}</span>`;
          c.onclick = () => inv('pegar', { id, pegar: false }).then(() => toast('Imagen copiada al portapapeles')).catch(() => {});
        } else {
          const sp = document.createElement('span'); sp.className = 'clip-txt'; sp.textContent = txt;
          c.append(sp);
          c.onclick = () => inv('snippet_copiar', { texto: txt }).catch(() => {});
        }
        ct.append(c);
      });
    } catch {}
  }
  $('snip-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const tit = ($('snip-tit')?.value || '').trim();
    const txt = ($('snip-txt')?.value || '').trim();
    if (!txt) return toast('Escribe un texto para el snippet', true);
    try {
      snippets = await inv('snippets_guardar', { lista: [{ id: Date.now(), titulo: tit || txt.slice(0, 22), texto: txt }, ...snippets] });
      $('snip-tit').value = ''; $('snip-txt').value = '';
      pintarSnippets(); toast('Snippet guardado');
    } catch (err) { toast(String(err), true); }
  });
  $('clip-refrescar')?.addEventListener('click', cargarSnippetsYClip);

  // 5E. Conversor y compresor local de imágenes
  let convRuta = '', convFmt = 'webp';
  $('conv-elegir')?.addEventListener('click', async () => {
    try {
      const r = await inv('elegir_imagen');
      if (!r) return;
      convRuta = r;
      $('conv-ruta').value = r.split(/[\\/]/).pop() || r;
      $('conv-ruta').title = r;
      $('conv-run').disabled = false;
      $('conv-res').hidden = true;
    } catch (e) { toast(String(e), true); }
  });
  $$('#conv-fmts [data-cfmt]').forEach((b) => {
    b.onclick = () => {
      convFmt = b.dataset.cfmt;
      $$('#conv-fmts [data-cfmt]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    };
  });
  $('conv-cal')?.addEventListener('input', (e) => {
    const v = +e.target.value;
    e.target.style.setProperty('--v', ((v - 40) / 58 * 100) + '%');
    if ($('conv-cal-n')) $('conv-cal-n').textContent = v + ' %';
  });
  $('conv-run')?.addEventListener('click', async () => {
    if (!convRuta) return;
    const btn = $('conv-run'); btn.disabled = true;
    try {
      const mw = Number($('conv-ancho')?.value || 0);
      const cal = Number($('conv-cal')?.value || 84);
      const r = await inv('imagen_convertir', { ruta: convRuta, formato: convFmt, calidad: cal, maxAncho: mw > 0 ? mw : null });
      const box = $('conv-res');
      box.hidden = false;
      const ahorroTxt = r.ahorro_pct >= 0 ? `(${r.ahorro_pct} % más ligera)` : `(${Math.abs(r.ahorro_pct)} % mayor)`;
      box.innerHTML = `<span><b>${escH(r.nombre)}</b> · ${r.antes_kb} KB → ${r.despues_kb} KB ${escH(ahorroTxt)}</span><button type="button" class="boton chico" id="conv-abrir-carp"><span class="icono">&#xE838;</span>Ver archivo</button>`;
      $('conv-abrir-carp').onclick = () => inv('abrir_carpeta_ruta', { ruta: r.ruta }).catch(() => {});
      toast('Imagen convertida: ' + r.nombre);
    } catch (e) { toast(String(e), true); }
    finally { btn.disabled = false; }
  });

  // 5F. Grabador rápido de pantalla / GIF (ffmpeg gdigrab)
  let grabFmt = 'mp4', grabInt = 0, grabActiva = false, grabUltRuta = '';
  $$('#grab-fmts [data-gfmt]').forEach((b) => {
    b.onclick = () => {
      grabFmt = b.dataset.gfmt;
      $$('#grab-fmts [data-gfmt]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    };
  });
  function pintarGrabUI(on, segs = 0, fmt = '') {
    grabActiva = on;
    const btn = $('grab-btn'), est = $('grab-est');
    if (btn) {
      btn.innerHTML = on ? '<span class="icono">&#xE71A;</span>Detener y guardar' : '<span class="icono">&#xE7C8;</span>Grabar pantalla';
      btn.classList.toggle('peligro', on);
      btn.classList.toggle('primario', !on);
    }
    if (est) {
      est.innerHTML = on ? `<span class="rec-dot"></span>Grabando ${fmt.toUpperCase()} · ${fmtT(segs)}` : 'Listo · Vídeos\\Wallposelenia';
    }
  }
  async function cargarGrabEstado() {
    try {
      const r = await inv('grabacion_estado');
      pintarGrabUI(!!r.grabando, r.segundos || 0, r.formato || grabFmt);
      if (r.grabando && !grabInt) {
        let s = r.segundos || 0;
        grabInt = setInterval(() => pintarGrabUI(true, ++s, r.formato || grabFmt), 1000);
      }
    } catch {}
  }
  $('grab-btn')?.addEventListener('click', async () => {
    const btn = $('grab-btn'); btn.disabled = true;
    try {
      if (!grabActiva) {
        const alt = Number($('grab-alt')?.value || 720);
        await inv('grabacion_iniciar', { formato: grabFmt, altura: alt });
        let s = 0;
        pintarGrabUI(true, 0, grabFmt);
        if (grabInt) clearInterval(grabInt);
        grabInt = setInterval(() => pintarGrabUI(true, ++s, grabFmt), 1000);
      } else {
        if (grabInt) { clearInterval(grabInt); grabInt = 0; }
        if ($('grab-est')) $('grab-est').textContent = grabFmt === 'gif' ? 'Generando GIF optimizado…' : 'Finalizando vídeo…';
        const r = await inv('grabacion_detener');
        grabUltRuta = r.ruta;
        pintarGrabUI(false);
        if ($('grab-ver')) $('grab-ver').hidden = false;
        toast(`Guardado: ${r.nombre} (${r.tam_kb} KB)`);
      }
    } catch (e) { toast(String(e), true); pintarGrabUI(false); }
    finally { btn.disabled = false; }
  });
  $('grab-ver')?.addEventListener('click', () => grabUltRuta && inv('abrir_carpeta_ruta', { ruta: grabUltRuta }).catch(() => {}));

  // 5G. Recortador visual de clips con línea de tiempo (MP4 / GIF desde cualquier vídeo o anime)
  let clipVidRuta = '', clipVidFmt = 'mp4', clipFinPrev = 0;
  const parseHMS = (s) => {
    const p = String(s || '0').trim().split(':').map(Number);
    if (p.some(Number.isNaN)) return 0;
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    if (p.length === 2) return p[0] * 60 + p[1];
    return p[0] || 0;
  };
  const fmtHMS = (sec) => {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  $('clip-vid-elegir')?.addEventListener('click', async () => {
    try {
      const r = await inv('video_elegir_archivo');
      if (!r) return;
      clipVidRuta = r;
      $('clip-vid-ruta').value = r.split(/[\\/]/).pop() || r;
      $('clip-vid-ruta').title = r;
      $('clip-vid-run').disabled = false;
      $('clip-vid-res').hidden = true;
      const pv = $('clip-vid-prev'), pw = $('clip-prev-wrap'), mb = $('clip-mark-bar');
      if (pv && pw) {
        pv.src = `http://vid.localhost/clip/${hexUtf8(r)}`;
        pw.hidden = false;
        if (mb) mb.hidden = false;
        pv.onloadedmetadata = () => {
          if ($('clip-dur-chip')) $('clip-dur-chip').textContent = fmtHMS(pv.duration || 0);
          $('clip-vid-ini').value = '00:00:00';
          $('clip-vid-fin').value = fmtHMS(Math.min(15, Math.floor(pv.duration || 10)));
        };
      }
    } catch (e) { toast(String(e), true); }
  });
  $('clip-mark-ini')?.addEventListener('click', () => {
    const pv = $('clip-vid-prev'); if (!pv) return;
    $('clip-vid-ini').value = fmtHMS(pv.currentTime);
    if (parseHMS($('clip-vid-fin').value) <= pv.currentTime) {
      $('clip-vid-fin').value = fmtHMS(Math.min(pv.duration || pv.currentTime + 10, pv.currentTime + 10));
    }
    toast('Inicio marcado en ' + $('clip-vid-ini').value);
  });
  $('clip-mark-fin')?.addEventListener('click', () => {
    const pv = $('clip-vid-prev'); if (!pv) return;
    $('clip-vid-fin').value = fmtHMS(pv.currentTime);
    toast('Fin marcado en ' + $('clip-vid-fin').value);
  });
  $('clip-prev-tramo')?.addEventListener('click', () => {
    const pv = $('clip-vid-prev'); if (!pv) return;
    const ini = parseHMS($('clip-vid-ini').value), fin = parseHMS($('clip-vid-fin').value);
    pv.currentTime = ini;
    clipFinPrev = fin > ini ? fin : 0;
    pv.play().catch(() => {});
  });
  $('clip-vid-prev')?.addEventListener('timeupdate', () => {
    const pv = $('clip-vid-prev');
    if (clipFinPrev > 0 && pv && pv.currentTime >= clipFinPrev) {
      pv.pause(); clipFinPrev = 0;
    }
  });
  $$('#clip-vid-fmts [data-vfmt]').forEach((b) => {
    b.onclick = () => {
      clipVidFmt = b.dataset.vfmt;
      $$('#clip-vid-fmts [data-vfmt]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    };
  });
  $('clip-vid-run')?.addEventListener('click', async () => {
    if (!clipVidRuta) return;
    const btn = $('clip-vid-run'); btn.disabled = true;
    try {
      const r = await inv('video_recortar', {
        ruta: clipVidRuta, inicio: $('clip-vid-ini').value, fin: $('clip-vid-fin').value, formato: clipVidFmt
      });
      const box = $('clip-vid-res');
      box.hidden = false;
      box.innerHTML = `<span><b>${escH(r.nombre)}</b> · ${r.tam_kb} KB</span><button type="button" class="boton chico" id="clip-vid-abrir"><span class="icono">&#xE838;</span>Ver archivo</button>`;
      $('clip-vid-abrir').onclick = () => inv('abrir_carpeta_ruta', { ruta: r.ruta }).catch(() => {});
      toast('Clip guardado: ' + r.nombre);
    } catch (e) { toast(String(e), true); }
    finally { btn.disabled = false; }
  });

  // 5H. Reglas automáticas inteligentes
  async function cargarReglas() {
    try {
      const r = await inv('reglas_leer');
      if ($('reg-bat')) $('reg-bat').checked = !!r.bateria_ahorro;
      if ($('reg-jue')) $('reg-jue').checked = !!r.juegos_pausa;
      if ($('reg-jue-list')) $('reg-jue-list').value = r.juegos_lista || '';
      if ($('reg-est')) $('reg-est').checked = !!r.estudio_ahorro;
      if ($('reg-est-list')) $('reg-est-list').value = r.estudio_lista || '';
      if ($('reg-noc')) $('reg-noc').checked = !!r.noche_auto;
      if ($('reg-noc-d')) $('reg-noc-d').value = r.noche_desde ?? 22;
      if ($('reg-noc-h')) $('reg-noc-h').value = r.noche_hasta ?? 6;
    } catch {}
  }
  $('reg-guardar')?.addEventListener('click', async () => {
    try {
      await inv('reglas_guardar', {
        cfg: {
          bateria_ahorro: !!$('reg-bat')?.checked,
          juegos_pausa: !!$('reg-jue')?.checked,
          juegos_lista: $('reg-jue-list')?.value || '',
          estudio_ahorro: !!$('reg-est')?.checked,
          estudio_lista: $('reg-est-list')?.value || '',
          noche_auto: !!$('reg-noc')?.checked,
          noche_desde: Number($('reg-noc-d')?.value || 22),
          noche_hasta: Number($('reg-noc-h')?.value || 6),
        }
      });
      toast('Reglas automáticas guardadas y activas');
    } catch (e) { toast(String(e), true); }
  });

  // 5I. Limpiador seguro + Diagnóstico de Red + Programas de inicio de Windows
  async function cargarRed() {
    try {
      const r = await inv('red_diagnostico');
      if ($('red-ad')) $('red-ad').textContent = `${r.adaptador || '--'} (${r.enlace || '--'})`;
      if ($('red-ip')) $('red-ip').textContent = r.ip || 'Sin IP';
      const fmtP = (v) => (v >= 0 ? `${v} ms` : 'Sin respuesta');
      if ($('red-p1')) $('red-p1').textContent = fmtP(r.ping_cf);
      if ($('red-p2')) $('red-p2').textContent = fmtP(r.ping_google);
    } catch {}
  }
  $('red-probar')?.addEventListener('click', () => { toast('Midiendo red y ping…'); cargarRed(); });

  async function cargarLimpieza() {
    try {
      const r = await inv('limpieza_escanear');
      if ($('limp-total')) $('limp-total').textContent = `${r.total_mb} MB liberables`;
      if ($('limp-temp-l')) $('limp-temp-l').textContent = `Archivos temporales (%TEMP%) · ${r.temp_mb} MB (${r.temp_archivos})`;
      if ($('limp-thumbs-l')) $('limp-thumbs-l').textContent = `Miniaturas de Biblioteca · ${r.thumbs_mb} MB (${r.thumbs_archivos})`;
    } catch {}
  }
  $('limp-scan')?.addEventListener('click', cargarLimpieza);
  $('limp-run')?.addEventListener('click', async () => {
    const t = !!$('limp-temp')?.checked, th = !!$('limp-thumbs')?.checked;
    if (!t && !th) return toast('Marca al menos una opción para limpiar', true);
    const btn = $('limp-run'); btn.disabled = true;
    try {
      const r = await inv('limpieza_ejecutar', { incluirTemp: t, incluirThumbs: th });
      toast(`Liberados ${r.liberado_mb} MB (${r.borrados} archivos)`);
      cargarLimpieza();
    } catch (e) { toast(String(e), true); }
    finally { btn.disabled = false; }
  });

  async function cargarInicioWin() {
    const box = $('ini-lista'); if (!box) return;
    try {
      const list = await inv('inicio_windows_leer');
      box.textContent = '';
      if (!list.length) { box.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">No hay programas de usuario configurados al inicio.</p>'; return; }
      list.forEach((it) => {
        const row = document.createElement('div'); row.className = 'inicio-fila';
        const info = document.createElement('div'); info.style.minWidth = '0';
        const b = document.createElement('b'); b.textContent = it.nombre + (it.es_ptrp ? ' (Wallposelenia)' : '');
        const sm = document.createElement('small'); sm.textContent = it.comando; sm.title = it.comando;
        info.append(b, sm);
        const sw = document.createElement('label'); sw.className = 'interruptor';
        sw.innerHTML = `<input type="checkbox" role="switch" ${it.activo ? 'checked' : ''}><span class="pista"><span class="perilla"></span></span>`;
        sw.querySelector('input').onchange = async (ev) => {
          const on = ev.target.checked;
          try {
            await inv('inicio_windows_toggle', { nombre: it.nombre, comando: it.comando, activar: on });
            toast(on ? `Activado al inicio: ${it.nombre}` : `Pausado del inicio: ${it.nombre}`);
          } catch (err) { ev.target.checked = !on; toast(String(err), true); }
        };
        row.append(info, sw);
        box.append(row);
      });
    } catch (e) { box.innerHTML = `<p class="tenue">${escH(e)}</p>`; }
  }
  $('ini-refrescar')?.addEventListener('click', cargarInicioWin);

  function cargarSistemaYRed() {
    cargarVentanasUtil();
    cargarMonitor();
    cargarReglas();
    cargarLimpieza();
    cargarRed();
    cargarInicioWin();
  }

  /* ==================== 6. PAQUETE OPEN SOURCE (winget, yt-dlp, rembg/EXIF, PDF, Descargas/Duplicados) ==================== */
  // 6A. Actualizador winget
  $('wg-buscar')?.addEventListener('click', async () => {
    const btn = $('wg-buscar'), list = $('wg-lista'), est = $('wg-est');
    btn.disabled = true;
    if (est) est.textContent = 'Consultando catálogo de winget… (tarda unos segundos)';
    try {
      const apps = await inv('winget_actualizaciones');
      list.textContent = '';
      if (!apps.length) {
        if (est) est.textContent = '¡Todo está al día! No hay actualizaciones pendientes en winget.';
        return;
      }
      if (est) est.textContent = `${apps.length} ${apps.length === 1 ? 'aplicación tiene' : 'aplicaciones tienen'} actualización disponible:`;
      apps.forEach((a) => {
        const row = document.createElement('div'); row.className = 'oss-fila';
        const info = document.createElement('div'); info.style.minWidth = '0';
        const b = document.createElement('b'); b.textContent = a.nombre; b.title = a.id;
        const sm = document.createElement('small'); sm.textContent = `${a.actual} → ${a.nueva}  (${a.id})`;
        info.append(b, sm);
        const up = document.createElement('button'); up.type = 'button'; up.className = 'boton chico';
        up.innerHTML = '<span class="icono">&#xE896;</span>Actualizar';
        up.onclick = async () => {
          up.disabled = true; up.textContent = 'Actualizando…';
          try {
            await inv('winget_actualizar', { id: a.id });
            up.textContent = '✓ Listo';
          } catch (e) { up.disabled = false; up.textContent = 'Reintentar'; toast(String(e), true); }
        };
        row.append(info, up);
        list.append(row);
      });
    } catch (e) { if (est) est.textContent = String(e); toast(String(e), true); }
    finally { btn.disabled = false; }
  });

  // 6B. Descargador universal yt-dlp
  let ytModo = 'video';
  $$('#yt-modos [data-ytm]').forEach((b) => {
    b.onclick = () => {
      ytModo = b.dataset.ytm;
      $$('#yt-modos [data-ytm]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      if ($('yt-cal')) $('yt-cal').disabled = ytModo === 'audio';
    };
  });
  function actualizarProgYt(d) {
    const cajas = [
      { box: $('yt-prog'), tit: $('yt-prog-tit'), bar: $('yt-prog-bar'), fase: $('yt-prog-fase'), pct: $('yt-prog-pct') },
      { box: $('mus-yt-prog'), tit: $('mus-yt-prog-tit'), bar: $('mus-yt-prog-bar'), fase: $('mus-yt-prog-fase'), pct: $('mus-yt-prog-pct') },
    ];
    if (!d || d.tipo === 'fin' || d.tipo === 'cancelado' || d.tipo === 'error') {
      cajas.forEach((c) => { if (c.box) c.box.hidden = true; });
      return;
    }
    const pct = Math.max(0, Math.min(100, Number(d.pct || 0)));
    const tot = Number(d.total || 1), idx = Number(d.indice || 1);
    const pref = tot > 1 ? `[${idx}/${tot}] ` : '';
    const tit = `${pref}${d.titulo || 'Descargando…'}`;
    const det = [d.fase || 'descargando', d.vel, d.eta ? `falta ${d.eta}` : ''].filter(Boolean).join(' · ');
    cajas.forEach((c) => {
      if (!c.box) return;
      c.box.hidden = false;
      if (c.tit) c.tit.textContent = tit;
      if (c.bar) c.bar.style.width = `${pct}%`;
      if (c.fase) c.fase.textContent = det;
      if (c.pct) c.pct.textContent = `${pct.toFixed(pct < 100 ? 1 : 0)} %`;
    });
  }
  window.__TAURI__?.event?.listen?.('yt_progreso', (ev) => actualizarProgYt(ev.payload));
  $$('[data-yt-cancelar]').forEach((b) => {
    b.onclick = async () => {
      await inv('oss_yt_cancelar').catch(() => {});
      actualizarProgYt({ tipo: 'cancelado' });
      toast('Descarga cancelada');
    };
  });
  $('yt-url')?.addEventListener('input', () => {
    const v = ($('yt-url')?.value || '').trim();
    if ($('yt-lista-sw') && /([?&]list=|\/playlist\b)/i.test(v)) {
      $('yt-lista-sw').checked = true;
    }
  });
  $('yt-run')?.addEventListener('click', async () => {
    const url = ($('yt-url')?.value || '').trim();
    if (!url) return toast('Pega un enlace o escribe un nombre para buscar', true);
    if (!/^https?:\/\//i.test(url)) return buscarYouTubeUI(url, $('yt-buscar-res'), false);
    const btn = $('yt-run'); btn.disabled = true; btn.innerHTML = '<span class="icono">&#xE896;</span>Descargando…';
    actualizarProgYt({ tipo: 'progreso', pct: 3, titulo: 'Conectando con yt-dlp…', fase: 'analizando', indice: 1, total: 1 });
    try {
      const r = await inv('oss_yt_bajar_biblioteca', {
        url,
        modo: ytModo,
        calidad: $('yt-cal')?.value || '1080',
        lista: !!$('yt-lista-sw')?.checked,
        rango: ($('yt-rango')?.value || '').trim() || null,
        cookies: ($('yt-cookies')?.value || '').trim() || null,
      });
      const box = $('yt-res'); box.hidden = false;
      box.innerHTML = `<span><b>${r.nombre}</b> · ${r.tam_mb} MB</span><button type="button" class="boton chico" id="yt-abrir"><span class="icono">&#xE838;</span>Ver carpeta</button>`;
      $('yt-abrir').onclick = () => inv('abrir_carpeta_ruta', { ruta: r.ruta }).catch(() => {});
      $('yt-url').value = '';
      if (ytModo === 'audio') await cargarMusica(); else await cargarBiblioteca();
      cargarIndiceOmni(true);
    } catch (e) { toast(String(e), true); }
    finally {
      actualizarProgYt({ tipo: 'fin' });
      btn.disabled = false;
      btn.innerHTML = '<span class="icono">&#xE896;</span>Descargar URL';
    }
  });

  // 6C. Imagen IA (rembg), EXIF y Extractor de audio
  function mostrarResOss(boxId, txt, ruta) {
    const box = $(boxId); if (!box) return;
    box.hidden = false;
    box.innerHTML = `<span></span><button type="button" class="boton chico"><span class="icono">&#xE838;</span>Ver archivo</button>`;
    box.querySelector('span').textContent = txt;
    box.querySelector('button').onclick = () => inv('abrir_carpeta_ruta', { ruta }).catch(() => {});
  }
  $('oss-rembg-btn')?.addEventListener('click', async () => {
    const btn = $('oss-rembg-btn'); btn.disabled = true;
    try {
      const ruta = await inv('elegir_imagen'); if (!ruta) return;
      toast('Quitando fondo con IA (rembg)…');
      const r = await inv('oss_rembg', { ruta });
      mostrarResOss('oss-img-res', `${r.nombre} (${r.tam_kb} KB)`, r.ruta);
    } catch (e) { toast(String(e), true); }
    finally { btn.disabled = false; }
  });
  $('oss-exif-btn')?.addEventListener('click', async () => {
    const btn = $('oss-exif-btn'); btn.disabled = true;
    try {
      const ruta = await inv('elegir_imagen'); if (!ruta) return;
      const r = await inv('oss_exif', { ruta });
      mostrarResOss('oss-img-res', `${r.nombre} · ${r.campos_borrados} metadatos borrados`, r.ruta);
    } catch (e) { toast(String(e), true); }
    finally { btn.disabled = false; }
  });
  async function extraerAudioVid(formato) {
    try {
      const ruta = await inv('video_elegir_archivo'); if (!ruta) return;
      toast(`Extrayendo audio ${formato.toUpperCase()}…`);
      const r = await inv('oss_extraer_audio', { ruta, formato });
      mostrarResOss('oss-img-res', `${r.nombre} (${r.tam_mb} MB)`, r.ruta);
    } catch (e) { toast(String(e), true); }
  }
  $('oss-aud-mp3')?.addEventListener('click', () => extraerAudioVid('mp3'));
  $('oss-aud-wav')?.addEventListener('click', () => extraerAudioVid('wav'));

  // 6D. Caja PDF privada
  async function correrPdf(accion, tipo, mult) {
    try {
      const rutas = await inv('oss_pdf_elegir', { tipo, multiple: mult });
      if (!rutas?.length) return;
      const r = await inv('oss_pdf_accion', { accion, rutas, paginas: $('pdf-pags')?.value || '' });
      const info = r.ahorro_pct != null ? `${r.nombre} · ${r.antes_kb}→${r.despues_kb} KB (${r.ahorro_pct}% menos)` : `${r.nombre} · ${r.paginas} págs (${r.tam_kb} KB)`;
      mostrarResOss('pdf-res', info, r.ruta);
    } catch (e) { toast(String(e), true); }
  }
  $('pdf-unir')?.addEventListener('click', () => correrPdf('unir', 'pdf', true));
  $('pdf-comprimir')?.addEventListener('click', () => correrPdf('comprimir', 'pdf', false));
  $('pdf-imgs')?.addEventListener('click', () => correrPdf('imgs', 'img', true));
  $('pdf-dividir')?.addEventListener('click', () => correrPdf('dividir', 'pdf', false));

  // 6E. Ordenar Descargas + Buscador de duplicados exactos y archivos pesados
  let ordCarpeta = '';
  $('ord-carp-btn')?.addEventListener('click', async () => {
    const c = await inv('oss_carpeta_elegir').catch(() => null);
    if (!c) return;
    ordCarpeta = c;
    if ($('ord-carp-lbl')) $('ord-carp-lbl').innerHTML = `Carpeta objetivo: <b>${c}</b>`;
    if ($('ord-run-btn')) $('ord-run-btn').hidden = true;
    if ($('ord-chips')) $('ord-chips').textContent = '';
  });
  $('ord-plan-btn')?.addEventListener('click', async () => {
    try {
      const r = await inv('oss_descargas', { carpeta: ordCarpeta || null, aplicar: false });
      const ch = $('ord-chips'); ch.textContent = '';
      Object.entries(r.categorias || {}).forEach(([k, v]) => {
        const s = document.createElement('span'); s.className = 'chip'; s.textContent = `${k}: ${v}`;
        ch.append(s);
      });
      if ($('ord-run-btn')) $('ord-run-btn').hidden = !r.total;
      if (!r.total) toast('No hay archivos sueltos por organizar en esa carpeta');
    } catch (e) { toast(String(e), true); }
  });
  $('ord-run-btn')?.addEventListener('click', async () => {
    try {
      const r = await inv('oss_descargas', { carpeta: ordCarpeta || null, aplicar: true });
      if ($('ord-run-btn')) $('ord-run-btn').hidden = true;
      if ($('ord-chips')) $('ord-chips').innerHTML = `<span class="chip ok">✓ ${r.movidos} archivos ordenados</span>`;
    } catch (e) { toast(String(e), true); }
  });
  $('dup-scan-btn')?.addEventListener('click', async () => {
    const btn = $('dup-scan-btn'), box = $('dup-lista');
    btn.disabled = true;
    box.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">Analizando archivos y calculando hashes SHA256…</p>';
    try {
      const r = await inv('oss_duplicados', { carpeta: ordCarpeta || null });
      box.textContent = '';
      const dups = r.duplicados || [];
      if (dups.length) {
        const tit = document.createElement('span'); tit.className = 'chip ac';
        tit.textContent = `${dups.length} grupos duplicados · ${r.ahorro_mb} MB recuperables`;
        box.append(tit);
        dups.forEach((g) => {
          // Mostrar los archivos sobrantes (conservando el primero intacto)
          g.archivos.slice(1).forEach((a) => {
            const row = document.createElement('div'); row.className = 'oss-fila';
            const info = document.createElement('div'); info.style.minWidth = '0';
            const b = document.createElement('b'); b.textContent = `Duplicado: ${a.nombre}`; b.title = a.ruta;
            const sm = document.createElement('small'); sm.textContent = `${g.tam_mb} MB · igual a ${g.archivos[0].nombre}`;
            info.append(b, sm);
            const del = document.createElement('button'); del.type = 'button'; del.className = 'boton peligro chico';
            del.innerHTML = '<span class="icono">&#xE74D;</span>Papelera';
            del.onclick = async () => {
              await inv('oss_papelera', { ruta: a.ruta }).then(() => row.remove()).catch((e) => toast(String(e), true));
            };
            row.append(info, del);
            box.append(row);
          });
        });
      } else {
        const ok = document.createElement('span'); ok.className = 'chip ok';
        ok.textContent = `Sin duplicados exactos (${r.escaneados} archivos analizados)`;
        box.append(ok);
      }
      if ((r.pesados || []).length) {
        const h = document.createElement('span'); h.className = 'etiqueta'; h.style.marginTop = '6px';
        h.textContent = 'Más pesados en esta carpeta';
        box.append(h);
        r.pesados.slice(0, 5).forEach((p) => {
          const row = document.createElement('div'); row.className = 'oss-fila';
          const info = document.createElement('div'); info.style.minWidth = '0';
          const b = document.createElement('b'); b.textContent = p.nombre; b.title = p.ruta;
          const sm = document.createElement('small'); sm.textContent = `${p.tam_mb} MB`;
          info.append(b, sm);
          const ver = document.createElement('button'); ver.type = 'button'; ver.className = 'boton chico';
          ver.innerHTML = '<span class="icono">&#xE838;</span>Ver';
          ver.onclick = () => inv('abrir_carpeta_ruta', { ruta: p.ruta }).catch(() => {});
          row.append(info, ver);
          box.append(row);
        });
      }
    } catch (e) { box.innerHTML = `<p class="tenue">${escH(e)}</p>`; }
    finally { btn.disabled = false; }
  });

  /* ==================== 7. PRIVACIDAD, QR, RENOMBRADOR Y PUENTE ANDROID / OPEN SOURCE ==================== */
  // 7A. Puente Android + Instalador Open Source 1 clic (winget)
  const OSS_CAT = [
    ['mpv', 'mpv (Anime .mkv / .ass / Anime4K)', 'shinchiro.mpv'],
    ['scrcpy', 'scrcpy (Espejo Android + ADB)', 'Genymobile.scrcpy'],
    ['localsend', 'LocalSend (AirDrop Wi-Fi local)', 'LocalSend.LocalSend'],
    ['pandoc', 'Pandoc (Markdown ↔ Word ↔ PDF)', 'JohnMacFarlane.Pandoc'],
  ];
  async function cargarOssApps() {
    try {
      const r = await inv('oss_apps_estado');
      const and = r.android || {};
      const est = $('and-estado');
      if (est) {
        if (and.conectado) {
          est.className = 'chip ok';
          est.innerHTML = `<span class="punto"></span>Conectado: ${and.modelo}${and.bateria != null ? ` · ${and.bateria}% batería` : ''}`;
        } else if (and.adb) {
          est.className = 'chip';
          est.innerHTML = '<span class="punto"></span>ADB listo · conecta tu teléfono con Depuración USB';
        } else {
          est.className = 'chip';
          est.innerHTML = '<span class="punto"></span>Instala scrcpy (1 clic abajo) para activar espejo y envío ADB';
        }
      }
      const box = $('oss-apps-lista');
      if (box) {
        box.textContent = '';
        OSS_CAT.forEach(([k, nom, pkg]) => {
          const ok = !!r.apps?.[k];
          const row = document.createElement('div'); row.className = 'oss-fila';
          const info = document.createElement('div'); info.style.minWidth = '0';
          const b = document.createElement('b'); b.textContent = nom;
          const sm = document.createElement('small'); sm.textContent = pkg;
          info.append(b, sm);
          if (ok) {
            const ch = document.createElement('span'); ch.className = 'chip ok'; ch.innerHTML = '<span class="punto"></span>Instalado';
            row.append(info, ch);
          } else {
            const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'boton chico';
            btn.innerHTML = '<span class="icono">&#xE896;</span>Instalar';
            btn.onclick = async () => {
              btn.disabled = true; btn.textContent = 'Instalando…';
              try { await inv('oss_instalar_winget', { pkg }); cargarOssApps(); }
              catch (e) { btn.disabled = false; btn.textContent = 'Reintentar'; toast(String(e), true); }
            };
            row.append(info, btn);
          }
          box.append(row);
        });
      }
    } catch {}
  }
  $('oss-apps-ref')?.addEventListener('click', cargarOssApps);
  $('and-scrcpy')?.addEventListener('click', () => inv('android_accion', { accion: 'scrcpy' }).catch((e) => toast(String(e), true)));
  $('and-enviar')?.addEventListener('click', () => inv('android_accion', { accion: 'enviar_archivo' }).catch((e) => toast(String(e), true)));
  $('and-localsend')?.addEventListener('click', () => inv('android_accion', { accion: 'localsend' }).catch((e) => toast(String(e), true)));

  // 7B. Generador QR 100 % local
  let qrModo = 'texto';
  $$('#qr-modos [data-qrm]').forEach((b) => {
    b.onclick = () => {
      qrModo = b.dataset.qrm;
      $$('#qr-modos [data-qrm]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      if ($('qr-inp-texto')) $('qr-inp-texto').hidden = qrModo !== 'texto';
      if ($('qr-inp-wifi')) $('qr-inp-wifi').hidden = qrModo !== 'wifi';
    };
  });
  function textoQrActual() {
    if (qrModo === 'wifi') {
      const s = ($('qr-ssid')?.value || '').trim();
      const p = ($('qr-pass')?.value || '').trim();
      if (!s) return '';
      return `WIFI:T:WPA;S:${s.replace(/([\\;,:"])/g, '\\$1')};P:${p.replace(/([\\;,:"])/g, '\\$1')};;`;
    }
    return ($('qr-texto')?.value || '').trim();
  }
  async function generarQr(guardar) {
    const texto = textoQrActual();
    if (!texto) return toast(qrModo === 'wifi' ? 'Escribe el nombre del Wi-Fi (SSID)' : 'Escribe un enlace o texto', true);
    const usarPal = !!$('qr-paleta')?.checked;
    const ac = getComputedStyle(document.documentElement).getPropertyValue('--ac-1').trim();
    const color = usarPal && /^#[0-9a-f]{6}$/i.test(ac) ? ac : '#111111';
    try {
      const r = await inv('oss_qr', { texto, color, guardar });
      const box = $('qr-prev');
      if (box) box.innerHTML = `<img src="${r.data_url}" alt="Código QR generado">`;
      if (guardar && r.ruta) toast('QR guardado en Imágenes\\Wallposelenia');
    } catch (e) { toast(String(e), true); }
  }
  $('qr-gen')?.addEventListener('click', () => generarQr(false));
  $('qr-save')?.addEventListener('click', () => generarQr(true));

  // 7C. Contraseñas seguras + Verificador SHA256/MD5
  function generarClave() {
    const len = Number($('pass-len')?.value || 18);
    let chars = 'abcdefghijkmnopqrstuvwxyz';
    if ($('pass-may')?.checked) chars += 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    if ($('pass-num')?.checked) chars += '23456789';
    if ($('pass-sim')?.checked) chars += '!@#$%&*-_+?';
    const arr = new Uint32Array(len);
    crypto.getRandomValues(arr);
    let out = '';
    for (let i = 0; i < len; i++) out += chars[arr[i] % chars.length];
    if ($('pass-out')) $('pass-out').textContent = out;
    const bits = Math.round(len * Math.log2(chars.length));
    const f = $('pass-fuerza');
    if (f) {
      f.className = 'chip ' + (bits >= 80 ? 'ok' : (bits >= 55 ? 'ac' : 'mal'));
      f.textContent = bits >= 80 ? `Muy fuerte (${bits} bits)` : (bits >= 55 ? `Buena (${bits} bits)` : `Corta (${bits} bits)`);
    }
  }
  $('pass-len')?.addEventListener('input', (e) => {
    const v = +e.target.value;
    e.target.style.setProperty('--v', ((v - 8) / 32 * 100) + '%');
    if ($('pass-len-n')) $('pass-len-n').textContent = v;
    generarClave();
  });
  ['pass-gen', 'pass-may', 'pass-num', 'pass-sim'].forEach((id) => $(id)?.addEventListener('click', generarClave));
  $('pass-cop')?.addEventListener('click', () => {
    const t = $('pass-out')?.textContent || '';
    if (t) inv('snippet_copiar', { texto: t }).catch(() => {});
  });
  generarClave();

  let ultHash = null;
  function comprobarHash() {
    const esp = ($('hash-esperado')?.value || '').trim().toLowerCase();
    const chip = $('hash-match');
    if (!chip || !ultHash || !esp) { if (chip) chip.hidden = true; return; }
    chip.hidden = false;
    const ok = esp === ultHash.sha256.toLowerCase() || esp === ultHash.md5.toLowerCase();
    chip.className = 'chip ' + (ok ? 'ok' : 'mal');
    chip.textContent = ok ? '✓ Coincide' : '✕ No coincide';
  }
  $('hash-elegir')?.addEventListener('click', async () => {
    try {
      const ruta = await inv('oss_elegir_cualquier_archivo');
      if (!ruta) return;
      toast('Calculando SHA256 y MD5…');
      ultHash = await inv('oss_hash_archivo', { ruta });
      if ($('hash-sha')) { $('hash-sha').hidden = false; $('hash-sha').textContent = `SHA256 (${ultHash.nombre}): ${ultHash.sha256}`; }
      if ($('hash-md5')) { $('hash-md5').hidden = false; $('hash-md5').textContent = `MD5 (${ultHash.tam_mb} MB): ${ultHash.md5}`; }
      comprobarHash();
    } catch (e) { toast(String(e), true); }
  });
  $('hash-esperado')?.addEventListener('input', comprobarHash);

  // 7D. Renombrador masivo con vista previa
  let renCarpeta = '';
  $('ren-carp-btn')?.addEventListener('click', async () => {
    const c = await inv('oss_carpeta_elegir').catch(() => null);
    if (!c) return;
    renCarpeta = c;
    if ($('ren-carp-lbl')) $('ren-carp-lbl').innerHTML = `Carpeta: <b>${c}</b>`;
    if ($('ren-plan')) $('ren-plan').disabled = false;
    if ($('ren-aplicar')) $('ren-aplicar').hidden = true;
    if ($('ren-lista')) $('ren-lista').textContent = '';
  });
  async function correrRenombrado(aplicar) {
    if (!renCarpeta) return;
    try {
      const r = await inv('oss_renombrar', {
        carpeta: renCarpeta,
        buscar: $('ren-buscar')?.value || '',
        reemplazar: $('ren-reemp')?.value || '',
        quitarCorchetes: !!$('ren-corch')?.checked,
        numerar: !!$('ren-num')?.checked,
        prefijo: $('ren-pref')?.value || '',
        aplicar,
      });
      const box = $('ren-lista'); box.textContent = '';
      if (aplicar) {
        if ($('ren-aplicar')) $('ren-aplicar').hidden = true;
        box.innerHTML = `<span class="chip ok">✓ ${r.aplicados} archivos renombrados</span>`;
        return;
      }
      if (!r.total) {
        if ($('ren-aplicar')) $('ren-aplicar').hidden = true;
        box.innerHTML = '<span class="tenue" style="font-size:var(--fs-xs)">Ningún archivo cambiaría con esas reglas.</span>';
        return;
      }
      if ($('ren-aplicar')) $('ren-aplicar').hidden = false;
      (r.cambios || []).forEach((c) => {
        const row = document.createElement('div'); row.className = 'oss-fila';
        const info = document.createElement('div'); info.style.minWidth = '0';
        const b = document.createElement('b'); b.textContent = c.despues;
        const sm = document.createElement('small'); sm.textContent = `Antes: ${c.antes}`;
        info.append(b, sm); row.append(info); box.append(row);
      });
    } catch (e) { toast(String(e), true); }
  }
  $('ren-plan')?.addEventListener('click', () => correrRenombrado(false));
  $('ren-aplicar')?.addEventListener('click', () => correrRenombrado(true));

  /* ==================== 8. DESCUBRIMIENTO RÁPIDO (OMNI-BÚSQUEDA, AUTO-DETECTAR, PORTADAS, DRAG&DROP, YTSEARCH) ==================== */
  let omniItems = [], omniCargado = false;
  async function cargarIndiceOmni(forzar = false) {
    if (omniCargado && !forzar) return;
    try {
      const r = await inv('biblioteca_buscar_global');
      omniItems = r?.items || [];
      omniCargado = true;
    } catch {}
  }
  async function abrirItemOmni(it) {
    if (!it) return;
    const res = $('bib-omni-res');
    if (res) res.hidden = true;
    if (it.tipo === 'juego') {
      try {
        await inv('juego_lanzar', { id: it.id });
        toast(`Lanzando ${it.titulo}…`);
      } catch (e) { toast(String(e), true); }
    } else if (it.tipo === 'anime') {
      ponModoBib('media');
      if (!bibData) await cargarBiblioteca();
      const s = (bibData?.series || []).find((x) => x.id === it.serie || x.clave === it.serie || x.titulo === it.titulo);
      if (s) pintarDetalleSerie(s);
      else if (it.ruta) inv('biblioteca_abrir_externo', { ruta: it.ruta, pos: it.pos > 3 ? it.pos : null }).catch((e) => toast(String(e), true));
    } else if (it.tipo === 'video') {
      if (it.ruta) inv('biblioteca_abrir_externo', { ruta: it.ruta, pos: it.pos > 3 ? it.pos : null }).catch((e) => toast(String(e), true));
    } else if (it.tipo === 'musica') {
      ponModoBib('musica');
      await cargarMusica();
      const idx = (musPistasVis || []).findIndex((p) => p.ruta === it.ruta || p.nombre === it.titulo);
      if (idx >= 0) tocarPistaIdx(idx);
      else if (it.ruta) inv('biblioteca_abrir_externo', { ruta: it.ruta, pos: null }).catch(() => {});
    } else if (it.tipo === 'manga') {
      ponModoBib('lectura');
      await cargarLectura();
      const l = (lecLista || []).find((x) => x.id === it.id || x.titulo === it.titulo);
      if (l) abrirLector(l);
    }
  }
  function pintarOmni() {
    const qRaw = ($('bib-omni-q')?.value || '').trim();
    const box = $('bib-omni-res');
    if (!box) return;
    if (!qRaw) { box.hidden = true; box.textContent = ''; return; }
    const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const toks = norm(qRaw).split(/\s+/).filter(Boolean);
    const hits = omniItems.filter((it) => {
      const hay = norm(`${it.titulo} ${it.sub || ''} ${it.tipo}`);
      return toks.every((t) => hay.includes(t));
    }).slice(0, 12);
    box.hidden = false;
    box.textContent = '';
    if (!hits.length) {
      box.innerHTML = `<div class="separa"><span class="tenue" style="font-size:var(--fs-xs)">Nada en tu Biblioteca coincide con «${qRaw}».</span><button type="button" class="boton chico" id="omni-ir-yt"><span class="icono">&#xE721;</span>Buscar en YouTube</button></div>`;
      $('omni-ir-yt')?.addEventListener('click', () => {
        ponModoBib('musica');
        if ($('mus-yt-q')) { $('mus-yt-q').value = qRaw; $('mus-yt-btn')?.click(); }
      });
      return;
    }
    const icoMap = { juego: '\uE7FC', anime: '\uE714', video: '\uE714', musica: '\uE8D6', manga: '\uE82D' };
    const etqMap = { juego: 'Juego', anime: 'Anime', video: 'Vídeo', musica: 'Música', manga: 'Manga / PDF' };
    hits.forEach((it) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'bib-omni-item';
      btn.innerHTML = `<span class="bib-omni-ico">${icoMap[it.tipo] || '\uE714'}</span><div style="min-width:0"><b></b><small></small></div><span class="chip">${etqMap[it.tipo] || it.tipo}</span>`;
      btn.querySelector('b').textContent = it.titulo;
      btn.querySelector('small').textContent = it.sub || '';
      btn.onclick = () => abrirItemOmni(it);
      box.append(btn);
    });
    box._hits = hits;
  }
  $('bib-omni-q')?.addEventListener('focus', () => cargarIndiceOmni());
  $('bib-omni-q')?.addEventListener('input', async () => {
    if (!omniCargado) await cargarIndiceOmni();
    pintarOmni();
  });
  $('bib-omni-q')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      const hits = $('bib-omni-res')?._hits || [];
      if (hits.length) { ev.preventDefault(); abrirItemOmni(hits[0]); }
    } else if (ev.key === 'Escape') {
      $('bib-omni-q').value = '';
      pintarOmni();
    }
  });

  $('btn-bib-auto')?.addEventListener('click', async () => {
    const btn = $('btn-bib-auto');
    if (btn) btn.disabled = true;
    toast('Escaneando carpetas de Vídeos, Música, Descargas y Juegos…');
    try {
      const r = await inv('biblioteca_autodetectar');
      const partes = [];
      if (r.videos_carpetas) partes.push(`${r.videos_carpetas} carpeta(s) de vídeo`);
      if (r.musica_carpetas) partes.push(`${r.musica_carpetas} carpeta(s) de música`);
      if (r.juegos_nuevos) partes.push(`${r.juegos_nuevos} juego(s)`);
      if (r.lectura_nuevos) partes.push(`${r.lectura_nuevos} manga/PDF`);
      toast(partes.length ? `Detectado: ${partes.join(' · ')}` : 'Todo lo estándar ya estaba en tu Biblioteca');
      await Promise.all([cargarBiblioteca(), cargarJuegos(), cargarLectura(), cargarMusica()]);
      cargarIndiceOmni(true);
    } catch (e) { toast(String(e), true); }
    finally { if (btn) btn.disabled = false; }
  });

  $('btn-bib-portadas')?.addEventListener('click', async () => {
    bibAutoIntentadas.clear();
    const btn = $('btn-bib-portadas');
    if (btn) btn.disabled = true;
    toast('Buscando portadas oficiales en AniList (anime) y Steam (juegos)…');
    try {
      const r = await inv('biblioteca_auto_portadas');
      bibPosterVer = Date.now();
      toast(r.descargadas ? `${r.descargadas} portada(s) descargada(s) automáticamente` : 'Todos tus animes y juegos ya tenían portada (o no hubo coincidencia)');
      await Promise.all([cargarBiblioteca(), cargarJuegos()]);
      cargarIndiceOmni(true);
    } catch (e) { toast(String(e), true); }
    finally { if (btn) btn.disabled = false; }
  });

  async function buscarYouTubeUI(q, box, soloAudio) {
    q = (q || '').trim();
    if (!q || !box) return toast('Escribe un nombre de canción, artista o vídeo', true);
    box.hidden = false;
    box.innerHTML = '<span class="tenue" style="font-size:var(--fs-xs)">Buscando en YouTube…</span>';
    try {
      const r = await inv('oss_yt_buscar', { consulta: q });
      const lista = r?.resultados || [];
      box.textContent = '';
      if (!lista.length) { box.innerHTML = '<span class="tenue" style="font-size:var(--fs-xs)">Sin resultados.</span>'; return; }
      lista.forEach((it) => {
        const row = document.createElement('div'); row.className = 'yt-res-item';
        const info = document.createElement('div'); info.style.minWidth = '0';
        const b = document.createElement('b'); b.textContent = it.titulo; b.title = it.titulo;
        const sm = document.createElement('small'); sm.textContent = `${it.canal || 'YouTube'}${it.duracion ? ' · ' + it.duracion : ''}`;
        info.append(b, sm);
        const acts = document.createElement('div'); acts.className = 'fila-flex';
        const mkBtn = (txt, modo) => {
          const bt = document.createElement('button'); bt.type = 'button';
          bt.className = modo === 'audio' ? 'boton primario chico' : 'boton chico';
          bt.innerHTML = `<span class="icono">&#xE896;</span>${txt}`;
          bt.onclick = async () => {
            bt.disabled = true;
            actualizarProgYt({ tipo: 'progreso', pct: 3, titulo: it.titulo, fase: 'preparando…', indice: 1, total: 1 });
            try {
              const d = await inv('oss_yt_bajar_biblioteca', {
                url: it.url,
                modo,
                calidad: $('yt-cal')?.value || '1080',
                lista: false,
                rango: null,
                cookies: ($('yt-cookies')?.value || '').trim() || null,
              });
              toast(`¡Listo! ${d.nombre} añadido a tu Biblioteca`);
              if (modo === 'audio') await cargarMusica(); else await cargarBiblioteca();
              cargarIndiceOmni(true);
            } catch (e) { toast(String(e), true); }
            finally { actualizarProgYt({ tipo: 'fin' }); bt.disabled = false; }
          };
          return bt;
        };
        if (soloAudio) acts.append(mkBtn('Bajar MP3', 'audio'));
        else { acts.append(mkBtn('MP3', 'audio'), mkBtn('MP4', 'video')); }
        row.append(info, acts);
        box.append(row);
      });
    } catch (e) { box.innerHTML = `<span class="tenue">${e}</span>`; toast(String(e), true); }
  }
  $('mus-yt-btn')?.addEventListener('click', () => buscarYouTubeUI($('mus-yt-q')?.value, $('mus-yt-res'), true));
  $('mus-yt-q')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('mus-yt-btn')?.click(); } });
  $('yt-buscar-btn')?.addEventListener('click', () => buscarYouTubeUI($('yt-url')?.value, $('yt-buscar-res'), false));
  $('yt-url')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const v = ($('yt-url')?.value || '').trim();
      if (v && !/^https?:\/\//i.test(v)) { e.preventDefault(); buscarYouTubeUI(v, $('yt-buscar-res'), false); }
    }
  });

  window.__TAURI__?.event?.listen?.('tauri://drag-drop', async (e) => {
    if (document.querySelector('[data-vista="biblioteca"][hidden]')) return;
    const paths = e.payload?.paths || (Array.isArray(e.payload) ? e.payload : []);
    if (!paths.length) return;
    try {
      const r = await inv('biblioteca_soltar_ruta', { rutas: paths });
      if (r.total > 0) {
        toast(`Añadido a Biblioteca: ${(r.agregados || []).join(' · ')}`);
        await Promise.all([cargarBiblioteca(), cargarJuegos(), cargarLectura(), cargarMusica()]);
        cargarIndiceOmni(true);
      }
    } catch (err) { toast(String(err), true); }
  });

  /* ==================== 9. CONTROL RÁPIDO DE ASISTENTE LUMA ==================== */
  let mascCfg = { studio: 'luma', discreto: true, escritorio: { activa: false, personaje: 'luma' } };
  function pintarMascotaUI(c) {
    if (!c || !c.escritorio) return;
    mascCfg = c;
    const enStudio = c.studio && c.studio !== 'ninguno';
    const enEsc = !!c.escritorio.activa;
    const discreto = c.discreto !== false;
    const alguna = enStudio || enEsc;
    const btnRiel = $('riel-mascota'), lblRiel = $('riel-mascota-lbl');
    if (btnRiel) btnRiel.setAttribute('aria-pressed', alguna ? 'true' : 'false');
    if (lblRiel) lblRiel.textContent = alguna ? 'Luma: Activa' : 'Luma: Oculta';
    if ($('masc-studio-sw')) $('masc-studio-sw').checked = enStudio;
    if ($('masc-esc-sw')) $('masc-esc-sw').checked = enEsc;
    if ($('masc-discreto-sw')) $('masc-discreto-sw').checked = discreto;
    const bAll = $('masc-toggle-todas');
    if (bAll) bAll.innerHTML = `<span class="icono">&#xE734;</span>${alguna ? 'Ocultar Luma' : 'Activar Luma'}`;
  }
  async function cargarMascotaUI() {
    try { pintarMascotaUI(await inv('mascota_cfg_leer')); } catch {}
  }
  async function guardarMascotaUI(nueva, msg) {
    try {
      const r = await inv('mascota_cfg_guardar', { cfg: nueva });
      pintarMascotaUI(r);
      if (msg) toast(msg);
    } catch (e) { toast(String(e), true); }
  }
  async function alternarMascotaGlobal() {
    await cargarMascotaUI();
    const alguna = (mascCfg.studio && mascCfg.studio !== 'ninguno') || !!mascCfg.escritorio.activa;
    if (alguna) {
      await guardarMascotaUI({ studio: 'ninguno', discreto: mascCfg.discreto !== false, escritorio: { ...mascCfg.escritorio, activa: false, personaje: 'luma' } }, 'Luma ocultada (Studio y escritorio)');
    } else {
      await guardarMascotaUI({ studio: 'luma', discreto: mascCfg.discreto !== false, escritorio: { ...mascCfg.escritorio, activa: false, personaje: 'luma' } }, 'Luma activada en el Studio');
    }
  }
  $('riel-mascota')?.addEventListener('click', alternarMascotaGlobal);
  $('masc-toggle-todas')?.addEventListener('click', alternarMascotaGlobal);
  $('masc-studio-sw')?.addEventListener('change', (e) => {
    guardarMascotaUI({ ...mascCfg, studio: e.target.checked ? 'luma' : 'ninguno' }, e.target.checked ? 'Luma activada en el Studio' : 'Luma oculta en el Studio');
  });
  $('masc-esc-sw')?.addEventListener('change', (e) => {
    guardarMascotaUI({ ...mascCfg, escritorio: { ...mascCfg.escritorio, activa: e.target.checked, personaje: 'luma' } }, e.target.checked ? 'Luma activada en el escritorio' : 'Luma oculta del escritorio');
  });
  $('masc-discreto-sw')?.addEventListener('change', (e) => {
    guardarMascotaUI({ ...mascCfg, discreto: e.target.checked }, e.target.checked ? 'Luma en modo discreto' : 'Luma con notas contextuales activas');
  });
  window.__TAURI__?.event?.listen?.('mascota-cfg', (e) => pintarMascotaUI(e.payload));
  cargarMascotaUI();

  /* ==================== 10. NOTAS RÁPIDAS Y RECORDATORIOS + PERFILADOR DE JUEGOS Y ENERGÍA ==================== */
  let notasData = [], notasFiltro = 'pend';
  function pintarNotasStudio() {
    const box = $('notas-lista'); if (!box) return;
    const pend = notasData.filter((n) => !n.hecha).length;
    if ($('notas-cnt')) $('notas-cnt').textContent = `${pend} ${pend === 1 ? 'pendiente' : 'pendientes'}`;
    const vis = notasData.filter((n) => (notasFiltro === 'pend' ? !n.hecha : notasFiltro === 'hechas' ? !!n.hecha : true)).slice().reverse();
    box.textContent = '';
    if (!vis.length) {
      box.innerHTML = `<p class="tenue" style="font-size:var(--fs-xs); padding:8px 2px">${notasFiltro === 'hechas' ? 'Aún no hay tareas completadas.' : 'Sin pendientes. Añade uno arriba o desde Win+Alt+Espacio con «+».'}</p>`;
      return;
    }
    vis.forEach((n) => {
      const row = document.createElement('div'); row.className = 'nota-fila' + (n.hecha ? ' hecha' : '');
      const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = !!n.hecha; chk.style.accentColor = 'var(--ac-1)'; chk.style.width = '16px'; chk.style.height = '16px';
      chk.onchange = async () => { notasData = await inv('nota_marcar', { id: n.id }).catch(() => notasData); pintarNotasStudio(); };
      const mid = document.createElement('div'); mid.style.minWidth = '0';
      const txt = document.createElement('div'); txt.className = 'nota-txt'; txt.textContent = n.texto;
      const meta = document.createElement('div'); meta.className = 'nota-meta';
      const fCrea = n.creada ? new Date(n.creada).toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      const fAv = n.aviso ? ` · ⏰ ${new Date(n.aviso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}${n.avisada ? ' (avisado)' : ''}` : '';
      meta.textContent = fCrea + fAv;
      mid.append(txt, meta);
      const del = document.createElement('button'); del.type = 'button'; del.className = 'boton fantasma solo-icono chico'; del.title = 'Eliminar';
      del.innerHTML = '<span class="icono">&#xE74D;</span>';
      del.onclick = async () => { notasData = await inv('nota_borrar', { id: n.id }).catch(() => notasData); pintarNotasStudio(); };
      row.append(chk, mid, del);
      box.append(row);
    });
  }
  async function cargarNotasStudio() {
    try { notasData = await inv('notas_leer') || []; pintarNotasStudio(); } catch {}
  }
  $('nota-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = ($('nota-txt')?.value || '').trim();
    if (!t) return;
    const mins = Number($('nota-aviso')?.value || 0);
    const aviso = mins > 0 ? Date.now() + mins * 60000 : null;
    try {
      notasData = await inv('nota_anadir', { texto: t, aviso });
      $('nota-txt').value = '';
      if ($('nota-aviso')) $('nota-aviso').value = '0';
      pintarNotasStudio();
      toast(mins > 0 ? `Recordatorio programado en ${mins} min` : 'Nota guardada');
    } catch (err) { toast(String(err), true); }
  });
  $$('#notas-filtros [data-nf]').forEach((b) => {
    b.onclick = () => {
      notasFiltro = b.dataset.nf;
      $$('#notas-filtros [data-nf]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      pintarNotasStudio();
    };
  });
  $('notas-refrescar')?.addEventListener('click', cargarNotasStudio);

  async function cargarPerfiladorJuegos() {
    try {
      const p = await inv('energia_plan_leer');
      const cur = p?.plan || 'equilibrado';
      $$('#gam-planes [data-plan]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.plan === cur ? 'true' : 'false'));
      if ($('gam-plan-chip')) $('gam-plan-chip').textContent = { alto: 'Alto rendimiento', equilibrado: 'Equilibrado', ahorro: 'Economizador' }[cur] || cur;
    } catch {}
    try {
      const m = await inv('sistema_monitor');
      const box = $('gam-ram-lista');
      if (box) {
        box.textContent = '';
        const procs = (m?.top_ram || []).slice(0, 8);
        const protegidos = new Set(['system','registry','smss.exe','csrss.exe','wininit.exe','services.exe','lsass.exe','svchost.exe','dwm.exe','explorer.exe','flor_shell.exe','msedgewebview2.exe','audiodg.exe']);
        if (!procs.length) box.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">Sin procesos pesados detectados.</p>';
        procs.forEach((pr) => {
          const row = document.createElement('div'); row.className = 'ram-kill-fila';
          const b = document.createElement('b'); b.textContent = pr.nombre;
          const mb = document.createElement('span'); mb.textContent = `${pr.mb} MB`;
          if (pr.pid <= 4 || protegidos.has((pr.nombre || '').toLowerCase())) {
            const tag = document.createElement('span'); tag.className = 'chip'; tag.textContent = 'Protegido';
            row.append(b, mb, tag);
          } else {
            const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'boton peligro chico'; btn.textContent = 'Cerrar';
            btn.onclick = async () => {
              btn.disabled = true;
              try {
                await inv('proceso_cerrar', { pid: pr.pid, nombre: pr.nombre });
                toast(`${pr.nombre} cerrado (${pr.mb} MB liberados)`);
                cargarPerfiladorJuegos();
              } catch (err) { toast(String(err), true); btn.disabled = false; }
            };
            row.append(b, mb, btn);
          }
          box.append(row);
        });
      }
    } catch {}
    try {
      const jd = await inv('juegos_leer');
      const lista = (jd?.juegos || []).slice().sort((a, b) => (b.tiempo_seg || 0) - (a.tiempo_seg || 0));
      const totSeg = lista.reduce((s, j) => s + (j.tiempo_seg || 0), 0);
      if ($('gam-jue-total')) $('gam-jue-total').textContent = `${(totSeg / 3600).toFixed(1)} h totales`;
      const box = $('gam-jue-stats');
      if (box) {
        box.textContent = '';
        if (!lista.length) {
          box.innerHTML = '<p class="tenue" style="font-size:var(--fs-xs)">Añade tus juegos externos en <b>Biblioteca → Juegos externos</b> para ver aquí sus horas jugadas.</p>';
        } else {
          const maxS = Math.max(60, ...lista.map((j) => j.tiempo_seg || 0));
          lista.slice(0, 8).forEach((j) => {
            const pct = Math.min(100, Math.round((j.tiempo_seg || 0) / maxS * 100));
            const row = document.createElement('div'); row.className = 'jue-stat-fila';
            row.innerHTML = `<div class="separa" style="gap:8px"><b style="font-size:var(--fs-sm); overflow:hidden; text-overflow:ellipsis; white-space:nowrap"></b><button type="button" class="boton primario chico"><span class="icono">&#xE768;</span>Jugar</button></div><div class="mon-bar"><i style="width:${Math.max(4, pct)}%"></i></div><small class="tenue" style="font-size:11px">${j.categoria || 'PC'} · ${fmtHoras(j.tiempo_seg)}</small>`;
            row.querySelector('b').textContent = j.nombre;
            row.querySelector('button').onclick = () => lanzarJuego(j);
            box.append(row);
          });
        }
      }
    } catch {}
  }
  $$('#gam-planes [data-plan]').forEach((b) => {
    b.onclick = async () => {
      try {
        await inv('energia_plan_poner', { plan: b.dataset.plan });
        toast('Plan de energía aplicado');
        cargarPerfiladorJuegos();
      } catch (e) { toast(String(e), true); }
    };
  });
  $('gam-ram-ref')?.addEventListener('click', cargarPerfiladorJuegos);
  $('gam-boost-btn')?.addEventListener('click', async () => {
    try {
      await inv('modo_escritorio', { modo: 'juego' });
      await inv('energia_plan_poner', { plan: 'alto' }).catch(() => {});
      toast('Boost activado: Fondo en pausa (0 % GPU) + No molestar + Alto rendimiento');
      cargarPerfiladorJuegos();
    } catch (e) { toast(String(e), true); }
  });

  /* ==================== 11. MINI-MÚSICA PERSISTENTE + SLEEP TIMER + MODO SOFÁ (MANDO EN BIBLIOTECA) ==================== */
  let seccionStudioActual = 'inicio';
  function sincronizarMiniMusica() {
    const bar = $('mini-mus-bar'), el = $('mus-audio');
    if (!bar || !el) return;
    const p = musPistasVis[musIdx];
    const tienePista = !!(el.src && p);
    const enVistaMusica = seccionStudioActual === 'apps' && herrActiva === 'biblioteca' && bibModo === 'musica';
    bar.hidden = !tienePista || enVistaMusica;
    if (tienePista) {
      if ($('mini-mus-tit')) $('mini-mus-tit').textContent = p.nombre;
      if ($('mini-mus-sub')) $('mini-mus-sub').textContent = `${p.album || 'Música local'}${el.paused ? ' · En pausa' : ' · Sonando'}`;
      if ($('mini-mus-play')) $('mini-mus-play').innerHTML = el.paused ? '<span class="icono">&#xE768;</span>' : '<span class="icono">&#xE769;</span>';
    }
  }
  $('mus-audio')?.addEventListener('play', sincronizarMiniMusica);
  $('mus-audio')?.addEventListener('pause', sincronizarMiniMusica);
  $('mini-mus-play')?.addEventListener('click', () => $('mus-play')?.click());
  $('mini-mus-ant')?.addEventListener('click', () => $('mus-ant')?.click());
  $('mini-mus-sig')?.addEventListener('click', () => $('mus-sig')?.click());
  $('mini-mus-ir')?.addEventListener('click', () => {
    window.irSeccion?.('biblioteca');
    setTimeout(() => { ponModoBib('musica'); sincronizarMiniMusica(); }, 80);
  });

  // Temporizador de sueño (Sleep Timer)
  let sleepActivo = false, sleepModo = '30', sleepAccion = 'pausar', sleepRest = 0, sleepInt = 0;
  function pintarSleepUI() {
    const lbl = $('riel-sleep-lbl'), vLbl = $('dlg-vid-sleep-lbl'), ch = $('sleep-estado-chip'), can = $('sleep-cancelar');
    if (!sleepActivo) {
      if (lbl) lbl.textContent = 'Dormir';
      if (vLbl) vLbl.textContent = 'Dormir';
      if (ch) { ch.className = 'chip'; ch.textContent = 'Inactivo'; }
      if (can) can.hidden = true;
      return;
    }
    const txt = sleepModo === 'ep' ? 'Fin ep.' : `${Math.floor(sleepRest / 60)}:${String(sleepRest % 60).padStart(2, '0')}`;
    if (lbl) lbl.textContent = txt;
    if (vLbl) vLbl.textContent = txt;
    if (ch) { ch.className = 'chip ac'; ch.textContent = sleepModo === 'ep' ? `Al acabar el episodio · ${sleepAccion}` : `Quedan ${txt} · ${sleepAccion}`; }
    if (can) can.hidden = false;
  }
  function cancelarSleepTimer(silencioso = false) {
    if (sleepInt) { clearInterval(sleepInt); sleepInt = 0; }
    sleepActivo = false; sleepRest = 0;
    pintarSleepUI();
    if (!silencioso) toast('Temporizador de sueño cancelado');
  }
  async function ejecutarSleepTimer() {
    const acc = sleepAccion;
    cancelarSleepTimer(true);
    try { $('bib-video')?.pause(); $('mus-audio')?.pause(); } catch {}
    try { await inv('sistema_dormir_accion', { accion: acc }); }
    catch (e) { toast(String(e), true); }
  }
  $$('#sleep-tiempos [data-smin]').forEach((b) => {
    b.onclick = () => {
      sleepModo = b.dataset.smin;
      $$('#sleep-tiempos [data-smin]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  $$('#sleep-acciones [data-sacc]').forEach((b) => {
    b.onclick = () => {
      sleepAccion = b.dataset.sacc;
      $$('#sleep-acciones [data-sacc]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  $('sleep-activar')?.addEventListener('click', () => {
    if (sleepInt) { clearInterval(sleepInt); sleepInt = 0; }
    sleepActivo = true;
    if (sleepModo !== 'ep') {
      sleepRest = Math.max(1, Number(sleepModo) || 30) * 60;
      sleepInt = setInterval(() => {
        sleepRest--;
        if (sleepRest <= 0) ejecutarSleepTimer();
        else pintarSleepUI();
      }, 1000);
    }
    pintarSleepUI();
    $('dlg-sleep')?.close();
    toast(sleepModo === 'ep' ? 'Temporizador activado: al terminar este episodio' : `Temporizador de sueño activado (${sleepModo} min)`);
  });
  $('sleep-cancelar')?.addEventListener('click', () => { cancelarSleepTimer(false); $('dlg-sleep')?.close(); });
  $('dlg-vid-sleep')?.addEventListener('click', () => $('dlg-sleep')?.showModal());

  // Modo Sofá (navegación con mando PS4 / PS5 / Xbox dentro de Biblioteca y reproductor)
  let sofaActivo = false, sofaTimer = 0, sofaIdx = 0, sofaUltMov = 0, sofaPrevBtns = [];
  function itemsSofaVisibles() {
    if (seccionStudioActual !== 'apps' || herrActiva !== 'biblioteca') return [];
    let sel = '.bib-poster-card, .bib-card';
    if (bibModo === 'media' && !$('bib-detalle')?.hidden) sel = '#bib-det-play, .bib-ep-fila .b-play';
    else if (bibModo === 'juegos') sel = '.jue-card .boton.primario';
    else if (bibModo === 'lectura') sel = '.lec-card .boton.primario';
    else if (bibModo === 'musica') sel = '.mus-fila';
    return [...document.querySelectorAll(sel)].filter((el) => el.offsetParent !== null);
  }
  function pintarFocoSofa(scroll = true) {
    document.querySelectorAll('.sofa-foco').forEach((e) => e.classList.remove('sofa-foco'));
    if (!sofaActivo || $('dlg-video')?.open) return;
    const list = itemsSofaVisibles();
    if (!list.length) return;
    sofaIdx = Math.max(0, Math.min(list.length - 1, sofaIdx));
    const el = list[sofaIdx];
    const target = el.closest('.bib-poster-card, .bib-card, .bib-ep-fila, .jue-card, .lec-card, .mus-fila') || el;
    target.classList.add('sofa-foco');
    if (scroll) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function activarSofa(on) {
    sofaActivo = !!on;
    if ($('btn-bib-sofa')) $('btn-bib-sofa').setAttribute('aria-pressed', String(sofaActivo));
    if ($('sofa-hud')) $('sofa-hud').hidden = !sofaActivo;
    if (sofaActivo) {
      sofaIdx = 0;
      pintarFocoSofa(true);
      if (!sofaTimer) sofaTimer = setInterval(pollSofaGamepad, 55);
      toast('Modo Sofá activo: usa el D-Pad / Stick y ✕ / ○ en tu mando');
    } else {
      if (sofaTimer) { clearInterval(sofaTimer); sofaTimer = 0; }
      document.querySelectorAll('.sofa-foco').forEach((e) => e.classList.remove('sofa-foco'));
    }
  }
  function pollSofaGamepad() {
    if (!sofaActivo || !document.hasFocus()) return;
    const gp = (navigator.getGamepads ? [...navigator.getGamepads()] : []).find(Boolean);
    if (!gp) return;
    const b = gp.buttons.map((x) => !!(x && x.pressed));
    const edge = (i) => b[i] && !sofaPrevBtns[i];
    const ahora = performance.now();
    const axX = gp.axes[0] || 0, axY = gp.axes[1] || 0;
    const izq = b[14] || axX < -0.55, der = b[15] || axX > 0.55;
    const arr = b[12] || axY < -0.55, aba = b[13] || axY > 0.55;

    // Controles dentro del reproductor de vídeo (#dlg-video)
    if ($('dlg-video')?.open) {
      const vid = $('bib-video');
      if (vid) {
        if (edge(0)) { vid.paused ? vid.play().catch(() => {}) : vid.pause(); }       // ✕ / A: Play/Pausa
        else if (edge(1)) { cerrarReproductor(); }                                     // ○ / B: Cerrar
        else if (edge(3)) { $('dlg-vid-intro')?.click(); }                             // △ / Y: Saltar intro +85s
        else if (edge(2)) { document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : vid.requestFullscreen?.().catch(() => {}); }
        else if (edge(5) && !$('dlg-vid-sig')?.hidden) { $('dlg-vid-sig').click(); }   // R1: Siguiente ep
        else if ((izq || der) && ahora - sofaUltMov > 220) {
          sofaUltMov = ahora;
          vid.currentTime = Math.max(0, Math.min(vid.duration || 1e9, vid.currentTime + (der ? 10 : -10)));
        }
      }
      sofaPrevBtns = b;
      return;
    }

    // Navegación por pestañas de Biblioteca (L1 / R1)
    const tabs = ['media', 'juegos', 'lectura', 'musica'];
    if (edge(4) || edge(5)) {
      const cur = tabs.indexOf(bibModo);
      const nx = tabs[(cur + (edge(5) ? 1 : tabs.length - 1)) % tabs.length];
      ponModoBib(nx); sofaIdx = 0; setTimeout(() => pintarFocoSofa(true), 120);
    } else if (edge(0)) {
      const list = itemsSofaVisibles();
      list[sofaIdx]?.click();
      setTimeout(() => { sofaIdx = 0; pintarFocoSofa(true); }, 120);
    } else if (edge(1)) {
      if (bibModo === 'media' && !$('bib-detalle')?.hidden) { $('bib-volver')?.click(); setTimeout(() => pintarFocoSofa(true), 80); }
      else activarSofa(false);
    } else if ((izq || der || arr || aba) && ahora - sofaUltMov > 175) {
      sofaUltMov = ahora;
      const list = itemsSofaVisibles();
      if (list.length) {
        const pasoFila = (bibModo === 'musica' || (bibModo === 'media' && !$('bib-detalle')?.hidden)) ? 1 : 4;
        if (der) sofaIdx = Math.min(list.length - 1, sofaIdx + 1);
        else if (izq) sofaIdx = Math.max(0, sofaIdx - 1);
        else if (aba) sofaIdx = Math.min(list.length - 1, sofaIdx + pasoFila);
        else if (arr) sofaIdx = Math.max(0, sofaIdx - pasoFila);
        pintarFocoSofa(true);
      }
    }
    sofaPrevBtns = b;
  }
  $('btn-bib-sofa')?.addEventListener('click', () => activarSofa(!sofaActivo));
  $('sofa-hud-off')?.addEventListener('click', () => activarSofa(false));

  window.__TAURI__?.event?.listen?.('ocr_resultado', (e) => {
    const t = String(e.payload || '');
    const box = $('ocr-ultimo');
    if (box && t) { box.hidden = false; box.textContent = t; }
  });

  window.Extras = {
    cargarBiblioteca,
    anadirCarpetaBib,
    cargarJuegos,
    anadirJuego,
    escanearJuegos,
    anadirLecturaArchivo,
    anadirLecturaCarpeta,
    cargarMusica,
    anadirCarpetaMusica,
    sincronizarCabBib,
    cargarAudio,
    cargarControles,
    cargarUtilidades: cargarSistemaYRed,
    abrirHerramienta,
    abrirMiniApp,
    cerrarMiniApp,
    volverAlHub,
    irTabBib: (m) => { abrirMiniApp('biblioteca', true); ponModoBib(m); sincronizarMiniMusica(); },
    reproducirEp: (ep) => { abrirMiniApp('biblioteca', true); abrirReproductor(ep, [ep]); },
    activarSofa,
    alEntrarApps: () => {
      cargarMandoMediaCfg();
      renderVistaApps();
      if (herrActiva) cargarModuloHerr(herrActiva);
    },
    alCambiarSeccion: (n) => {
      seccionStudioActual = n;
      sincronizarMiniMusica();
      pintarAppsFijas();
      if (n !== 'apps' && sofaActivo) activarSofa(false);
    },
    alEntrarHerramientas: () => {
      cargarMandoMediaCfg();
      renderVistaApps();
      if (herrActiva) cargarModuloHerr(herrActiva);
    },
    alSalirHerramientas: () => { pararLoopMando(); pararMonitor(); },
  };
  pintarAppsFijas();
  if (document.querySelector('[data-vista="biblioteca"]:not([hidden])')) cargarBiblioteca();
})();
