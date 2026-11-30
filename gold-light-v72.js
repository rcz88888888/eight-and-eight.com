(() => {
  'use strict';

  const frameSelector = [
    '.hero-card', '.section', '.section-label', '.partner-grid', '.partner-slot',
    '.service-grid', '.service-grid article', '.principles', '.principles div',
    '.process', '.contact-panel', '.contact-box', '.footer', '.topbar',
    '.wallpaper-end', '.contact-links a', '.footer a', '.site-nav'
  ].join(',');
  const frames = [...document.querySelectorAll(frameSelector)];
  // Isolate text owned by bordered boxes before adding glyph-only clipping.
  // Do not clip the owner: that would also hide its frame or images.
  const framedText = [];
  const frameWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (frameWalker.nextNode()) {
    const node = frameWalker.currentNode;
    if (node.textContent.trim() && node.parentElement?.matches(frameSelector) &&
        !node.parentElement.closest('.topbar, .site-nav, .wallpaper-end')) framedText.push(node);
  }
  for (const node of framedText) {
    const glyphs = document.createElement('span');
    glyphs.className = 'banner-text-glyphs';
    node.replaceWith(glyphs);
    glyphs.appendChild(node);
  }

  const textNodes = [...document.querySelectorAll(
    'h1,h2,h3,h4,h5,h6,p,li,a,button,label,small,strong,em,blockquote,figcaption,dt,dd,th,td'
  )].filter(element => !element.closest('.wordmark, .menu-toggle') && !element.matches(frameSelector));
  // Include EVERY real text owner, not just a list of semantic tags.
  // This also captures section-label divs, process/principle spans and footer.
  const textOwners = new Set(textNodes);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const owner = node.parentElement;
    if (!node.textContent.trim() || !owner ||
        owner.closest('script, style, noscript, template, svg, .wordmark, .menu-toggle, [hidden], [aria-hidden="true"]')) continue;
    if (!textOwners.has(owner)) {
      // Newly covered labels keep their existing dimensions and frame geometry.
      owner.classList.add('gold-text-coverage');
      textOwners.add(owner);
      textNodes.push(owner);
    }
  }
  const portfolioLogos = [...document.querySelectorAll('.partner-slot img')];
  const lightTargets = new Set([
    ...frames,
    ...document.querySelectorAll('.site-nav a, .wordmark-logo, .wordmark')
  ]);
  const targets = [...lightTargets];
  const contentLayer = document.querySelector('.content-scroll');
  const bannerMask = contentLayer?.querySelector('.banner-content-mask');
  const bannerFieldLines = bannerMask?.appendChild(document.createElement('div'));
  if (bannerFieldLines) bannerFieldLines.className = 'banner-field-lines';
  const bannerFrames = frames.filter(frame =>
    contentLayer?.contains(frame) && !frame.matches('a, .wallpaper-end'));
  const borderSides = ['Top', 'Right', 'Bottom', 'Left'];
  const nav = document.querySelector('.site-nav');
  const header = document.querySelector('.topbar');
  const bannerBlur = header?.querySelector('.banner-blur');
  const bannerWordmark = header?.querySelector('.wordmark-logo');
  const lastPaint = new WeakMap();
  function paint(element, name, value) {
    let previous = lastPaint.get(element);
    if (!previous) { previous = {}; lastPaint.set(element, previous); }
    if (previous[name] === value) return;
    previous[name] = value;
    element.style.setProperty(name, value);
  }
  function syncBrowserColor() {
    const color = getComputedStyle(document.documentElement)
      .getPropertyValue('--page-cream').trim() || '#fdfcfa';
    // Use the page ground, never the banner ornament's champagne/gold.
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      if (meta.getAttribute('content') !== color) meta.setAttribute('content', color);
    }
    for (const element of [document.documentElement, document.body]) {
      if (element.style.getPropertyValue('background-color') !== color)
        element.style.setProperty('background-color', color, 'important');
    }
  }
  function clearBackdropBehindWordmark() {
    if (!bannerBlur || !bannerWordmark) return;
    const surface = bannerBlur.getBoundingClientRect();
    const logo = bannerWordmark.getBoundingClientRect();
    if (!(surface.width > 0 && surface.height > 0 && logo.width > 0 && logo.height > 0)) return;
    const left = Math.max(0, Math.min(surface.width, logo.left - surface.left));
    const right = Math.max(left, Math.min(surface.width, logo.right - surface.left));
    const top = Math.max(0, Math.min(surface.height, logo.top - surface.top));
    const bottom = Math.max(top, Math.min(surface.height, logo.bottom - surface.top));
    // Keep the existing banner blur outside the logo. Inside its viewport,
    // show the live wallpaper, field lines, rain, rings and original logos.
    // This clips only the blur output; it never moves or duplicates the scene.
    const outline = `polygon(evenodd, 0px 0px, ${surface.width}px 0px, ${surface.width}px ${surface.height}px, 0px ${surface.height}px, 0px 0px, ${left}px ${top}px, ${left}px ${bottom}px, ${right}px ${bottom}px, ${right}px ${top}px, ${left}px ${top}px)`;
    paint(bannerBlur, '-webkit-clip-path', outline);
    paint(bannerBlur, 'clip-path', outline);
  }
  function cacheGeometry() {
    const head = header?.getBoundingClientRect();
    const menuOpen = header?.classList.contains('menu-expanded');
    const menuBox = menuOpen ? nav?.getBoundingClientRect() : null;
    if (contentLayer) {
      paint(contentLayer, '--content-start', `${head?.height || 0}px`);
      // Share the banner's actual outer edge, including fractional CSS pixels.
      // A shortened mask exposes text/logos inside its border; rounding outward
      // instead paints a cream hairline below it. The same edge works for the
      // expanded menu without adding its height to the header a second time.
      const cut = Math.max(head?.bottom || 0, menuBox?.bottom || 0);
      paint(contentLayer, '--content-cut', `${Math.max(0, cut)}px`);
    }
    clearBackdropBehindWordmark();
  }
  function measureBannerFieldLines() {
    if (!bannerFieldLines) return;
    const scroll = window.scrollY;
    const outlines = [];
    for (const frame of bannerFrames) {
      const style = getComputedStyle(frame);
      if (!borderSides.some(side => parseFloat(style[`border${side}Width`]) > 0)) continue;
      const {left, top, width, height} = frame.getBoundingClientRect();
      if (!width || !height) continue;
      const outline = document.createElement('span');
      Object.assign(outline.style, {
        left: `${left}px`, top: `${top + scroll}px`, width: `${width}px`, height: `${height}px`,
        borderStyle: style.borderStyle, borderColor: style.borderColor, borderRadius: style.borderRadius
      });
      outlines.push(outline);
    }
    bannerFieldLines.replaceChildren(...outlines);
  }

  lightTargets.forEach(element => element.classList.add('gold-light-target'));
  textNodes.forEach(element => {
    element.classList.add('gold-text-light');
    if (!element.matches(frameSelector) && !element.closest('.topbar, .site-nav, .wallpaper-end')) {
      element.classList.add('banner-occluded-text');
    }
  });
  portfolioLogos.forEach(element => element.classList.add('banner-occluded-logo'));

  const mobilePortrait = matchMedia('(orientation: portrait) and (max-width: 600px)');
  let bannerStroke;
  function syncPortraitStrokes() {
    const devicePixel = 1 / (window.devicePixelRatio || 1);
    const measurements = frames.map(frame => {
      if (mobilePortrait.matches) return {frame};
      const style = getComputedStyle(frame);
      const widths = borderSides.map(side => parseFloat(style['border' + side + 'Width']) || 0);
      const missing = Math.max(0, 4 / 3 - Math.max(...widths));
      if (!widths.some(Boolean) || missing <= .02) return {frame};
      // One device pixel with partial coverage avoids a second width rounding.
      const padding = widths.map(width => width ? devicePixel + 'px' : '0px').join(' ');
      const radius = [
        ['TopLeft', 0, 3], ['TopRight', 0, 1], ['BottomRight', 2, 1], ['BottomLeft', 2, 3]
      ].map(([corner, vertical, horizontal]) => {
        const outer = parseFloat(style['border' + corner + 'Radius']) || 0;
        return Math.max(0, outer - Math.max(widths[vertical], widths[horizontal])) + 'px';
      }).join(' ');
      return {frame, padding, radius, opacity: String(Math.min(1, missing / devicePixel)),
        color: style['border' + borderSides[widths.findIndex(Boolean)] + 'Color'],
        needsPosition: style.position === 'static'};
    });
    for (const {frame, padding, radius, opacity, color, needsPosition} of measurements) {
      if (!padding) {
        frame.classList.remove('portrait-stroke-edge', 'portrait-stroke-host');
        if (frame === header && bannerStroke) {
          bannerStroke.remove();
          bannerStroke = undefined;
        }
        continue;
      }
      paint(frame, '--portrait-stroke-padding', padding);
      paint(frame, '--portrait-inner-radius', radius);
      paint(frame, '--portrait-stroke-opacity', opacity);
      paint(frame, '--portrait-stroke-color', color);
      if (needsPosition) frame.classList.add('portrait-stroke-host');
      if (frame !== header) {
        frame.classList.add('portrait-stroke-edge');
      } else if (!bannerStroke) {
        bannerStroke = document.createElement('span');
        bannerStroke.className = 'portrait-stroke-banner';
        bannerStroke.setAttribute('aria-hidden', 'true');
        header.append(bannerStroke);
      }
    }
  }

  const engine = window.EightEightEffects;
  if (!engine) return;
  engine.subscribe({
    measure() {
      syncBrowserColor(); cacheGeometry(); syncPortraitStrokes();
      measureBannerFieldLines();
    },
    paint(state) {
      if (bannerFieldLines) paint(bannerFieldLines, 'transform', `translateY(${-state.scroll}px)`);
    }
  });
  // Native lazy image loading and the light renderer prepare nearby photos.
  if (nav) {
    let wasOpen = nav.classList.contains('open');
    new MutationObserver(() => {
      const open = nav.classList.contains('open');
      if (open !== wasOpen) { wasOpen = open; engine.invalidate(); }
    }).observe(nav, {attributes: true, attributeFilter: ['class']});
    nav.addEventListener('scroll', engine.invalidate, {passive: true});
  }
})();
