(() => {
  const startRampSeconds = 1.8;
  const stopRampSeconds = 2.8;
  const maxRingSpeed = 45 * 2 * Math.PI / 60;
  const maxFrameSeconds = .05;
  const rampSpeed = t => t * t * (3 - 2 * t);
  // Integral of smoothstep velocity, with zero acceleration at both ends.
  const rampTravel = t => t ** 3 * (1 - t / 2);

  function createTrip(start, end, velocity) {
    const distance = Math.abs(end - start);
    const direction = Math.sign(end - start);
    const startSpeed = velocity * direction;
    const speedForDistance = (2 * distance - startSpeed * startRampSeconds) /
      (startRampSeconds + stopRampSeconds);
    const speed = Math.min(maxRingSpeed, Math.max(startSpeed, speedForDistance));
    const accelerationSeconds = speed > startSpeed ? startRampSeconds : 0;
    const accelerationDistance = (startSpeed + speed) * accelerationSeconds / 2;
    // A moved anchor can leave less than a full ramp's stopping distance.
    const brakeSeconds = accelerationSeconds ? stopRampSeconds : Math.min(stopRampSeconds, 2 * distance / speed);
    const cruiseDistance = Math.max(0, distance - accelerationDistance - speed * brakeSeconds / 2);
    const duration = accelerationSeconds + cruiseDistance / speed + brakeSeconds;
    return {
      duration,
      sample(seconds) {
        if (seconds < accelerationSeconds) {
          const progress = seconds / accelerationSeconds;
          const speedChange = speed - startSpeed;
          return {
            angle: start + direction * (startSpeed * seconds + speedChange * accelerationSeconds * rampTravel(progress)),
            velocity: direction * (startSpeed + speedChange * rampSpeed(progress))
          };
        }
        const remaining = duration - seconds;
        if (remaining <= brakeSeconds) {
          const progress = Math.max(0, remaining) / brakeSeconds;
          return {
            angle: end - direction * speed * brakeSeconds * rampTravel(progress),
            velocity: direction * speed * rampSpeed(progress)
          };
        }
        return {
          angle: start + direction * (accelerationDistance + speed * (seconds - accelerationSeconds)),
          velocity: direction * speed
        };
      }
    };
  }

  const root = document.scrollingElement || document.documentElement;
  const scrollPosition = () => window.scrollY;
  const scrollTo = options => window.scrollTo(options);
  let active = null;
  let destinationDirty = true;
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => { destinationDirty = true; });
    observer.observe(document.querySelector('.site-shell'));
  }
  window.addEventListener('resize', () => { destinationDirty = true; }, {passive: true});

  const cancel = () => {
    if (!active) return;
    const session = active;
    active = null;
    if(session.frame)cancelAnimationFrame(session.frame);
    clearTimeout(session.watchdog);
    session.stopDriver?.();
    document.documentElement.dataset.menuNavigation = 'idle';
    if (session.previousBehavior) {
      root.style.setProperty('scroll-behavior', session.previousBehavior, session.previousPriority);
    } else {
      root.style.removeProperty('scroll-behavior');
    }
  };

  const destinationFor = target => {
    if (target.id === 'top') return 0;
    const header = document.querySelector('.topbar');
    const position = header ? getComputedStyle(header).position : '';
    const headerHeight = header && (position === 'sticky' || position === 'fixed')
      ? header.getBoundingClientRect().height : 0;
    const margin = Math.max(headerHeight + 16, parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
    const limit = Math.max(0, root.scrollHeight - window.innerHeight);
    return Math.min(limit, Math.max(0, scrollPosition() + target.getBoundingClientRect().top - margin));
  };

  const finish = (target, hash) => {
    try {
      // History/focus restrictions must not strand the animation driver.
      try {
        if (window.location.hash !== hash) window.history.pushState(null, '', hash);
      } catch { /* The destination remains usable without a history entry. */ }
      const hadTabindex = target.hasAttribute('tabindex');
      if (!hadTabindex) target.setAttribute('tabindex', '-1');
      target.setAttribute('data-navigation-destination', '');
      try { target.focus({ preventScroll: true }); } catch { /* Optional focus. */ }
      if (!hadTabindex) target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
    } finally { cancel(); }
  };

  // All in-page navigation: menu entries, the header wordmark and Back to top.
  document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const hash = link.getAttribute('href');
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (!target) return;
      event.preventDefault();
      cancel();
      document.querySelector('.site-nav')?.classList.remove('open');
      const toggle = document.querySelector('.menu-toggle');
      toggle?.setAttribute('aria-expanded', 'false');
      toggle?.setAttribute('aria-label', 'Open navigation');
      active = {
        frame: 0,
        startedAt: performance.now(),
        lastStepAt: performance.now(),
        previousBehavior: root.style.getPropertyValue('scroll-behavior'),
        previousPriority: root.style.getPropertyPriority('scroll-behavior')
      };
      // Avoid the browser applying a second easing to every animation frame.
      root.style.setProperty('scroll-behavior', 'auto', 'important');
      const session = active;
      document.documentElement.dataset.menuNavigation = 'active';
      let lastFrameTime;
      let elapsed = 0;
      let velocity = 0;
      let destination;
      let trip;
      const engine = window.EightEightEffects;
      let mapping;
      const advance = now => {
        if (active !== session) return;
        // After a delayed frame, continue with a short step so the page
        // cannot skip a visible part of the route to catch up with the clock.
        const frameSeconds = lastFrameTime === undefined ? 0 :
          Math.min(maxFrameSeconds, Math.max(0, (now - lastFrameTime) / 1000));
        lastFrameTime = now;
        if (!trip || destinationDirty) {
          const nextDestination = destinationFor(target);
          destinationDirty = false;
          if (!trip || Math.abs(nextDestination - destination) > 1) {
            destination = nextDestination;
            const scrollRange = Math.max(1, root.scrollHeight - window.innerHeight);
            mapping = engine?.createRingScrollMapping?.() ?? {
              angleAtScroll: scroll => scroll / scrollRange * 16 * Math.PI,
              scrollAtAngle: angle => angle / (16 * Math.PI) * scrollRange
            };
            const start = scrollPosition();
            const startAngle = mapping.angleAtScroll(start);
            const endAngle = mapping.angleAtScroll(destination);
            if (Math.abs(destination - start) < 1 || Math.abs(endAngle - startAngle) < 1e-9 ||
                window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
              scrollTo({top: destination, behavior: 'auto'});
              finish(target, hash);
              return;
            }
            // Use the current speed when a layout change moves the anchor.
            trip = createTrip(startAngle, endAngle, velocity);
            elapsed = 0;
          }
        }
        elapsed += frameSeconds;
        if (elapsed >= trip.duration) {
          scrollTo({top: destinationFor(target), behavior: 'instant'});
          finish(target, hash);
        } else {
          const sample = trip.sample(elapsed);
          velocity = sample.velocity;
          scrollTo({top: mapping.scrollAtAngle(sample.angle), behavior: 'instant'});
          if (!session.stopDriver) session.frame = requestAnimationFrame(step);
        }
      };
      const step = now => {
        if (active !== session) return;
        session.lastStepAt = performance.now();
        try {
          // A moving lazy-load anchor or sustained overload must not trap a
          // navigation indefinitely. Normal trips retain their exact timing.
          if (session.lastStepAt - session.startedAt > 30000) {
            scrollTo({top: destinationFor(target), behavior: 'instant'});
            finish(target, hash);
          } else advance(now);
        } catch (error) {
          console.warn('Eight&Eight: completing navigation without graphics', error);
          try {
            scrollTo({top: destinationFor(target), behavior: 'instant'});
            finish(target, hash);
          } finally { cancel(); }
        }
      };
      const watch = () => {
        if (active !== session) return;
        if (document.hidden) { cancel(); return; }
        // Keep links working if the graphics frame clock stops after a driver
        // or GPU fault. Use one scheduler at a time; never reload the page.
        if (session.stopDriver && performance.now() - session.lastStepAt > 1500) {
          const stop = session.stopDriver;
          session.stopDriver = null;
          stop();
          lastFrameTime = undefined;
          session.frame = requestAnimationFrame(step);
        }
        session.watchdog = setTimeout(watch, 1000);
      };
      if(engine?.addFrameDriver)session.stopDriver=engine.addFrameDriver(step);
      else session.frame=requestAnimationFrame(step);
      session.watchdog = setTimeout(watch, 1000);
    });
  });

  // A new gesture or navigation immediately returns control to the visitor.
  for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'popstate', 'hashchange']) {
    window.addEventListener(type, cancel, { passive: true, capture: true });
  }
  window.addEventListener('keydown', event => {
    if (event.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || '')) return;
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Escape'].includes(event.key)) cancel();
  });
  window.addEventListener('pagehide', cancel, {passive: true});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  });
})();
