(() => {
  'use strict';
  const engine = window.EightEightEffects;
  if (!engine || !(CSS.supports('backdrop-filter', 'blur(.8px)') ||
      CSS.supports('-webkit-backdrop-filter', 'blur(.8px)'))) return;
  const padding = 3;
  const contourWidth = .8;
  const cache = new WeakMap();
  const owners = [...document.querySelectorAll('.gold-text-light')].filter(owner =>
    !owner.parentElement?.closest('.gold-text-light') && owner.textContent.trim());

  function scaleFor(element) {
    let x = 1, y = 1;
    for (let node = element; node; node = node.parentElement) {
      const transform = getComputedStyle(node).transform;
      if (transform && transform !== 'none') {
        const matrix = new DOMMatrixReadOnly(transform);
        x *= Math.hypot(matrix.a, matrix.b);
        y *= Math.hypot(matrix.c, matrix.d);
      }
    }
    return {x: x || 1, y: y || 1};
  }
  function canvasFor(width, height, ratio) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.textBaseline = 'alphabetic';
    context.fillStyle = context.strokeStyle = '#fff';
    context.lineWidth = contourWidth * 2;
    context.lineJoin = 'round';
    return {canvas, context};
  }
  function maskFor(owner, box, scale, width, height, ratio) {
    const core = canvasFor(width, height, ratio);
    const outline = canvasFor(width, height, ratio);
    const range = document.createRange();
    try {
      const walker = document.createTreeWalker(owner, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent.trim() || node.parentElement.closest('[aria-hidden="true"]')) continue;
        const style = getComputedStyle(node.parentElement);
        const font = style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        for (const ctx of [core.context, outline.context]) {
          ctx.font = font;
          ctx.direction = style.direction;
          ctx.fontKerning = 'normal';
        }
        const metrics = core.context.measureText('Hg');
        const fontHeight = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent;
        const ascent = Number.isFinite(fontHeight) && fontHeight > 0
          ? metrics.fontBoundingBoxAscent / fontHeight : .8;
        let offset = 0;
        for (const character of node.textContent) {
          range.setStart(node, offset);
          offset += character.length;
          range.setEnd(node, offset);
          if (!character.trim()) continue;
          const rect = range.getBoundingClientRect();
          if (!(rect.width > 0 && rect.height > 0)) continue;
          const glyph = style.textTransform === 'uppercase' ? character.toUpperCase()
            : style.textTransform === 'lowercase' ? character.toLowerCase() : character;
          const x = padding + (rect.left - box.left) / scale.x;
          const baseline = padding + (rect.top - box.top + rect.height * ascent) / scale.y;
          // Character positions come from the existing DOM. No wrapping, text
          // replacement, spacing, opacity or foreground filter is introduced.
          outline.context.strokeText(glyph, x, baseline);
          core.context.fillText(glyph, x, baseline);
        }
      }
      // Keep only the 0.8px OUTER glyph band. The mask is alpha data; its white
      // pixels are never painted as a visible white edge or background colour.
      outline.context.globalCompositeOperation = 'destination-out';
      outline.context.setTransform(1, 0, 0, 1, 0, 0);
      outline.context.drawImage(core.canvas, 0, 0);
      return `url("${outline.canvas.toDataURL('image/png')}")`;
    } finally {
      range.detach?.();
      // The PNG mask owns the result. Safari need not keep two large canvas
      // backing stores for every visited paragraph until garbage collection.
      core.canvas.width = core.canvas.height = 0;
      outline.canvas.width = outline.canvas.height = 0;
    }
  }
  const nearbyOwners = new Set();
  const pendingOwners = new Set();
  let pendingTask = false;
  const idle = callback => 'requestIdleCallback' in window
    ? requestIdleCallback(callback, {timeout: 1200}) : setTimeout(callback, 32);
  function pump() {
    if (pendingTask || !pendingOwners.size || engine.navigationActive || document.hidden) return;
    pendingTask = true;
    idle(() => {
      pendingTask = false;
      if (engine.navigationActive || document.hidden) return;
      const owner = pendingOwners.values().next().value;
      pendingOwners.delete(owner);
      if (nearbyOwners.has(owner)) {
        try { prepare(owner); }
        catch (error) { console.warn('Eight&Eight: text backdrop skipped', error); }
      }
      pump();
    });
  }
  function queue(owner) { pendingOwners.add(owner); pump(); }
  function prepare(owner) {
    const box = owner.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return;
    const style = getComputedStyle(owner);
    if (style.visibility === 'hidden') return;
    const scale = scaleFor(owner);
    const width = box.width / scale.x + padding * 2;
    const height = box.height / scale.y + padding * 2;
    // This mask blurs only the background outside the live, sharp glyphs.
    const ratio = Math.min(3, Math.max(1, devicePixelRatio || 1),
      Math.sqrt(2 * 1024 * 1024 / (width * height)));
    const key = [width.toFixed(3), height.toFixed(3), ratio, style.font,
      style.letterSpacing, style.lineHeight, style.textTransform, owner.textContent].join('|');
    const previous = cache.get(owner);
    if (previous?.key === key) return;
    const mask = maskFor(owner, box, scale, width, height, ratio);
    const layer = previous?.layer || document.createElement('span');
    if (!previous) {
      layer.className = 'text-backdrop-outline';
      layer.setAttribute('aria-hidden', 'true');
      if (style.position === 'static') owner.style.position = 'relative';
      owner.prepend(layer);
    }
    layer.style.width = `${width}px`;
    layer.style.height = `${height}px`;
    layer.style.maskImage = layer.style.webkitMaskImage = mask;
    cache.set(owner, {key, layer});
  }
  // Build one nearby text mask in idle time; hide distant backdrop filters so
  // long pages do not keep dozens of compositor surfaces active while moving.
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const owner = entry.target;
        const layer = cache.get(owner)?.layer;
        if (entry.isIntersecting) {
          nearbyOwners.add(owner);
          if (layer) layer.style.display = '';
          queue(owner);
        } else {
          nearbyOwners.delete(owner);
          pendingOwners.delete(owner);
          if (layer) layer.style.display = 'none';
        }
      }
    }, {rootMargin: '50% 0px'});
    for (const owner of owners) observer.observe(owner);
  } else for (const owner of owners) { nearbyOwners.add(owner); queue(owner); }
  function measure() { for (const owner of nearbyOwners) queue(owner); }
  engine.subscribe({measure, navigation(active) { if (!active) pump(); }});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pump(); });
  document.fonts?.ready.then(engine.invalidate);
})();
