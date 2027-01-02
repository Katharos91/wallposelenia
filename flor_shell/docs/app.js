(() => {
  // === CONFIGURACIÓN DE PUBLICACIÓN ===
  // Cuando subas el Release a GitHub, pon tu 'usuario/repo' aquí y la web se sincroniza sola:
  const IS_EN = (document.documentElement.lang || '').toLowerCase().startsWith('en');
  const BASE = IS_EN ? '../' : '';

  const CONFIG = {
    githubRepo: 'Katharos91/wallposelenia',
    fallbackVersion: 'v1.0.4 Beta',
    fallbackSize: IS_EN ? '3.71 MB' : '3,71 MB',
    fallbackUrl: 'https://github.com/Katharos91/wallposelenia/releases/download/v1.0.4-beta/WallposeleniaSetup-v1.0.4-beta.exe',
    fallbackSha256: '71DE1729AF736D2DB171F16D1F83F0D666FD3CC5C82F59B53572AFBB59060F12',
  };

  const T = IS_EN ? {
    pause: 'Pause',
    play: 'Play',
    heroPill: (s) => `Windows 10/11 · Complete Free Edition (${s}) · Drive Picker`,
    ctaMain: (s) => `Download Complete Edition (.exe · ${s})`,
    ctaFoot: (v) => `Download Wallposelenia Studio ${v}`,
    shaCopied: 'SHA-256 copied to clipboard',
    shaManual: 'Copy the hash shown above manually',
    cmdCopied: 'PowerShell command copied',
    cmdManual: 'Copy the command shown above manually',
    shareText: 'Download on your Windows 10/11 PC:',
    shareCopied: 'Link copied — open it on your PC',
    mbFmt: (mb) => `${mb.toFixed(2)} MB`,
  } : {
    pause: 'Pausar',
    play: 'Reproducir',
    heroPill: (s) => `Windows 10/11 · Edición Completa Gratis (${s}) · Selector de disco`,
    ctaMain: (s) => `Descargar Edición Completa (.exe · ${s})`,
    ctaFoot: (v) => `Descargar Wallposelenia Studio ${v}`,
    shaCopied: 'SHA-256 copiado al portapapeles',
    shaManual: 'Copia manualmente el hash mostrado arriba',
    cmdCopied: 'Comando PowerShell copiado',
    cmdManual: 'Copia manualmente el comando mostrado arriba',
    shareText: 'Descárgalo en tu PC Windows 10/11:',
    shareCopied: 'Enlace copiado: ábrelo en tu PC',
    mbFmt: (mb) => `${mb.toFixed(2).replace('.', ',')} MB`,
  };

  const SHOTS = {
    video:      { type: 'video', src: BASE + 'assets/hero_demo.mp4', cap: IS_EN ? 'Live demo: WebGL2 animated desktop + Win + Alt + Space quick menu' : 'Demo real en vivo: escritorio animado WebGL2 + menú rápido Win + Alt + Espacio' },
    desktop:    { type: 'img', src: BASE + 'assets/cap_desktop.webp', cap: IS_EN ? 'Clean desktop with animated wallpaper, glass widgets, and floating top bar' : 'Escritorio limpio con fondo animado, widgets de cristal y barra flotante superior' },
    menu:       { type: 'img', src: BASE + 'assets/cap_menu.webp', cap: IS_EN ? 'Quick menu (Win + Alt + Space): search, controls, music, and instant theme switching' : 'Menú rápido Win + Alt + Espacio: buscador, controles, música y cambio de tema al instante' },
    proyectos:  { type: 'img', src: BASE + 'assets/cap_proyectos.webp', cap: IS_EN ? 'Projects gallery: switch wallpapers in ~40 ms, favorites, Light Mode, and Day / Night rotation' : 'Galería de Proyectos: cambia de fondo en ~40 ms, favoritos, Modo Fondo ligero y rotación Día / Noche' },
    crear:      { type: 'img', src: BASE + 'assets/cap_crear.webp', cap: IS_EN ? '100% Local AI Creator: turn static art into live scenes (hair/cloth bones, fireworks) or use MP4/WebM/GIF' : 'Crear con IA 100 % local: anima tus ilustraciones (huesos en pelo/telas, fuegos artificiales) o usa MP4/WebM/GIF' },
    paleta:     { type: 'img', src: BASE + 'assets/cap_paleta.webp', cap: IS_EN ? 'Dynamic palette with WCAG contrast check for Vivaldi, Terminal, VS Code, and Obsidian' : 'Paleta dinámica con contraste WCAG verificado y sincronización para Vivaldi, Terminal, VS Code y Obsidian' },
    biblioteca: { type: 'img', src: BASE + 'assets/cap_biblioteca.webp', cap: IS_EN ? 'Local Anime, Movie, Game & Music library with automatic posters, Continue Watching, and Sofa Mode' : 'Biblioteca local de Anime, Juegos, Manga y Música con pósters automáticos, Seguir viendo y Modo Sofá con mando' },
    apps:       { type: 'img', src: BASE + 'assets/cap_apps.webp', cap: IS_EN ? '9 active built-in mini-apps (+ 4 coming soon): OCR, controllers, per-app audio, Pomodoro, and more' : '9 mini-apps activas (+ 4 próximamente) en pestañas: OCR y GIF, Controles PS/Xbox, Audio por app, Pomodoro, Barra flotante y más' },
    animacion:  { type: 'img', src: BASE + 'assets/cap_animacion.webp', cap: IS_EN ? 'Fine GPU control: FPS cap, resolution scale, multi-monitor, and live metrics' : 'Control fino de GPU: límite de FPS, escala, multimonitor y medición real en vivo' },
    widgets:    { type: 'img', src: BASE + 'assets/cap_widgets.webp', cap: IS_EN ? 'Visual widget editor with interactive preview and quick profiles' : 'Editor visual de widgets con vista previa interactiva y perfiles rápidos' },
    setup:      { type: 'img', src: BASE + 'assets/preview_setup.webp', cap: IS_EN ? 'Single-screen dark installer with custom drive picker, optional Local AI, and no admin required' : 'Instalador nocturno de 1 pantalla con selector de disco, Crear con IA opcional y sin permisos de administrador', contain: true },
  };

  const $ = (id) => document.getElementById(id);
  const toastEl = $('toast');
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  // Selector multimedia del Hero (Vídeo en vivo + 7 capturas)
  const stageVideo = $('stage-video');
  const stageImg = $('stage-img');
  const stageCap = $('stage-cap');
  const btnPlay = $('btn-video-toggle');
  const liveDot = $('live-dot');

  function selectShot(key) {
    const s = SHOTS[key];
    if (!s) return;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.shot === key));
    stageCap.textContent = s.cap;
    if (s.type === 'video') {
      stageImg.hidden = true;
      stageVideo.hidden = false;
      btnPlay.hidden = false;
      liveDot.hidden = false;
      stageVideo.play().catch(() => {});
      btnPlay.textContent = T.pause;
    } else {
      stageVideo.pause();
      stageVideo.hidden = true;
      btnPlay.hidden = true;
      liveDot.hidden = true;
      stageImg.hidden = false;
      stageImg.style.opacity = '0.25';
      setTimeout(() => {
        stageImg.src = s.src;
        stageImg.alt = s.cap;
        stageImg.classList.toggle('contain', !!s.contain);
        stageImg.style.opacity = '1';
      }, 90);
    }
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectShot(btn.dataset.shot));
  });

  btnPlay?.addEventListener('click', () => {
    if (stageVideo.paused) {
      stageVideo.play().catch(() => {});
      btnPlay.textContent = T.pause;
    } else {
      stageVideo.pause();
      btnPlay.textContent = T.play;
    }
  });

  // Lightbox para ampliar cualquier captura en pantalla completa
  const lb = $('lightbox');
  const lbImg = $('lb-img');
  const lbCap = $('lb-cap');
  function openLightbox(src, cap) {
    lbImg.src = src;
    lbImg.alt = cap || 'Captura de Wallposelenia Studio';
    lbCap.textContent = cap || '';
    lb.hidden = false;
  }
  function closeLightbox() { lb.hidden = true; }

  stageImg?.addEventListener('click', () => openLightbox(stageImg.src, stageCap.textContent));
  document.querySelectorAll('[data-zoom]').forEach((box) => {
    box.addEventListener('click', () => {
      const im = box.querySelector('img');
      if (im) openLightbox(im.src, im.alt);
    });
  });
  $('lb-close')?.addEventListener('click', closeLightbox);
  lb?.addEventListener('click', (e) => { if (e.target === lb) closeLightbox(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lb.hidden) closeLightbox(); });

  // Sincronización con GitHub Releases (o fallback local)
  function applyRelease(ver, url, sizeLabel) {
    const cleanVer = ver.startsWith('v') ? ver : 'v' + ver;
    $('nav-ver').textContent = cleanVer;
    $('sha-ver').textContent = cleanVer;
    $('stat-size').textContent = sizeLabel;
    $('hero-pill').textContent = T.heroPill(sizeLabel);
    $('cta-main-txt').textContent = T.ctaMain(sizeLabel);
    $('cta-foot-txt').textContent = T.ctaFoot(cleanVer);
    document.querySelectorAll('[data-download]').forEach((a) => { a.href = url; });
  }

  applyRelease(CONFIG.fallbackVersion, CONFIG.fallbackUrl, CONFIG.fallbackSize);
  $('sha-value').textContent = CONFIG.fallbackSha256;

  if (CONFIG.githubRepo) {
    const relPage = `https://github.com/${CONFIG.githubRepo}/releases`;
    $('nav-github').href = relPage;
    $('link-releases').href = relPage;
    $('link-changelog').href = `https://github.com/${CONFIG.githubRepo}/blob/main/flor_shell/CHANGELOG.md`;
    $('link-privacy').href = `https://github.com/${CONFIG.githubRepo}/blob/main/flor_shell/PRIVACY.md`;
    $('link-license').href = `https://github.com/${CONFIG.githubRepo}/blob/main/LICENSE`;
    fetch(`https://api.github.com/repos/${CONFIG.githubRepo}/releases?per_page=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((lista) => {
        const rel = lista && lista[0];
        if (!rel) return;
        const asset = (rel.assets || []).find((a) => /\.exe$/i.test(a.name) && /setup/i.test(a.name));
        if (asset && asset.browser_download_url) {
          const mb = T.mbFmt(asset.size / (1024 * 1024));
          applyRelease(rel.tag_name || CONFIG.fallbackVersion, asset.browser_download_url, mb);
        }
      })
      .catch(() => {});
  }

  // Copiar SHA-256 y comando PowerShell
  $('btn-copy-sha')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('sha-value').textContent.trim());
      showToast(T.shaCopied);
    } catch {
      showToast(T.shaManual);
    }
  });
  $('btn-copy-cmd')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('sha-cmd').textContent.trim());
      showToast(T.cmdCopied);
    } catch {
      showToast(T.cmdManual);
    }
  });

  // Navegación con flechas izquierda/derecha en las pestañas del Hero
  const tabKeys = Array.from(document.querySelectorAll('.tab-btn')).map((b) => b.dataset.shot);
  document.addEventListener('keydown', (e) => {
    if (!lb.hidden || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const active = document.querySelector('.tab-btn.active')?.dataset.shot;
    const idx = tabKeys.indexOf(active);
    if (idx === -1) return;
    const next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabKeys.length) % tabKeys.length;
    selectShot(tabKeys[next]);
  });

  // Elevación sutil de la barra de navegación al hacer scroll
  const navBar = document.querySelector('.nav-bar');
  const syncNav = () => navBar?.classList.toggle('scrolled', window.scrollY > 24);
  window.addEventListener('scroll', syncNav, { passive: true });
  syncNav();

  // Scroll-reveal suave (IntersectionObserver)
  const revealEls = document.querySelectorAll('.split, .card, .stat, .compare-wrap, .trust-panel, .ed-card, .cta-final, .faq details');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -32px 0px' });
    revealEls.forEach((el) => { el.classList.add('reveal'); io.observe(el); });
  }

  // Botón móvil para enviar el enlace al PC (tráfico de TikTok/Reels)
  const shareBtn = $('btn-share');
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) shareBtn.hidden = false;
  shareBtn?.addEventListener('click', async () => {
    const data = { title: 'Wallposelenia Studio (Windows)', text: T.shareText, url: location.href };
    if (navigator.share) { try { await navigator.share(data); return; } catch {} }
    try { await navigator.clipboard.writeText(location.href); showToast(T.shareCopied); } catch {}
  });
})();
