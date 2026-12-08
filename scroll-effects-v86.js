(() => {
  'use strict';
  const root = document.documentElement;
  const scrollPosition = () => window.scrollY;
  const contentShell = document.querySelector('.site-shell');
  // Measure actual content, never the animation layer which follows the viewport.
  const scrollHeight = () => contentShell
    ? Math.max(root.clientHeight, contentShell.offsetTop + contentShell.offsetHeight)
    : (document.scrollingElement || root).scrollHeight;
  const background = document.querySelector('.background-layers');
  let logos = document.querySelector('.main-logo-canvas');
  const main = document.querySelector('.parallax-logo');
  const openingLogo = document.querySelector('.hero-static-logo');
  const openingStage = openingLogo?.closest('.logo-stage');
  const navigation = document.querySelector('.site-nav');
  let lastHeroAngle;
  const bannerMask = document.querySelector('.banner-content-mask');
  let bannerFeed = document.querySelector('.banner-logo-feed');
  const outlineLayer=document.createElement('div');
  outlineLayer.className='main-logo-outline-layer';
  outlineLayer.setAttribute('aria-hidden','true');document.body.append(outlineLayer);
  const startInkLayer=openingLogo?document.createElement('div'):null;
  if(startInkLayer){
    startInkLayer.className='main-logo-start-ink-layer';
    startInkLayer.setAttribute('aria-hidden','true');document.body.append(startInkLayer);
  }
  const bannerOutlineLayer=bannerMask?document.createElement('div'):null;
  if(bannerOutlineLayer){
    bannerOutlineLayer.className='main-logo-outline-layer banner-outline-layer';
    bannerOutlineLayer.setAttribute('aria-hidden','true');bannerMask.append(bannerOutlineLayer);
  }
  let mainOutlineImages=[],bannerOutlineImages=[],outlineReady=false,lastOutlinePaint='';
  let mainPatternImages=[],bannerPatternImages=[],mainFillImages=[],bannerFillImages=[],startInkImages=[];
  const frontVectorPoses=new WeakMap();
  let feedHeight = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const subscribers = [];
  const frameDrivers = new Set();
  const image = new Image();
  const wallpaperImage = new Image();
  const bg = background?.getContext('2d');
  let gpu = window.EightEightGpu?.create(logos, () => { if (gpu) fallbackToCanvas(); });
  if (gpu) logos = gpu.canvas;
  let ink = gpu ? null : logos?.getContext('2d');
  let bannerGpu = gpu && bannerFeed ? window.EightEightGpu.create(bannerFeed,
    () => { if (bannerGpu) fallbackBannerToCanvas(); }) : null;
  if (bannerGpu) bannerFeed = bannerGpu.canvas;
  let feed = bannerGpu ? null : bannerFeed?.getContext('2d');
  if (!gpu && logos) logos.dataset.renderer = 'canvas2d';
  function fallbackToCanvas() {
    const previous = gpu;
    gpu = null;
    const canvas = logos.cloneNode(false);
    logos.replaceWith(canvas); logos = canvas;
    ink = logos.getContext('2d');
    ink.setTransform(inkRatio,0,0,inkRatio,0,0);
    logos.dataset.renderer = 'canvas2d';
    previous?.dispose();
    lastMainPaint = lastFeedPaint = ''; invalidate();
  }
  function fallbackBannerToCanvas() {
    const previous = bannerGpu;
    bannerGpu = null;
    const canvas = bannerFeed.cloneNode(false);
    bannerFeed.replaceWith(canvas); bannerFeed = canvas;
    feed = canvas.getContext('2d');
    feed.setTransform(inkRatio,0,0,inkRatio,0,0);
    previous?.dispose();
    lastFeedPaint = ''; invalidate();
  }
  // iOS clips fixed composited layers above its translucent browser controls.
  // Document-positioned canvases can paint in the same region as page rules.
  const documentSurface = CSS.supports('-webkit-touch-callout', 'none');
  const animationStack=document.createElement('div');
  animationStack.className='logo-animation-stack';
  animationStack.setAttribute('aria-hidden','true');document.body.prepend(animationStack);
  let documentSurfaceLayer;
  if (documentSurface) {
    root.classList.add('ios-document-animation');
    documentSurfaceLayer=animationStack;
    documentSurfaceLayer.classList.add('ios-animation-document-layer');
  }
  for(const canvas of [background,logos,outlineLayer,startInkLayer])if(canvas)animationStack.append(canvas);
  const maskNode=(name,attributes={})=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',name);
    for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));
    return node;
  };
  const timecodeMaskId='eight-eight-timecode-behind-logos';
  const timecodeMaskDefinitions=maskNode('svg',{class:'timecode-depth-definitions',width:0,height:0,'aria-hidden':'true',focusable:'false'});
  const timecodeDefs=maskNode('defs');
  const timecodeBlackFilter=maskNode('filter',{id:timecodeMaskId+'-black',filterUnits:'userSpaceOnUse',x:0,y:0,width:1,height:1,'color-interpolation-filters':'sRGB'});
  timecodeBlackFilter.append(maskNode('feColorMatrix',{type:'matrix',values:'0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'}));
  const timecodeMask=maskNode('mask',{id:timecodeMaskId,maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:0,y:0,width:1,height:1,'mask-type':'luminance'});
  timecodeMask.style.maskType='luminance';
  const timecodeMaskGround=maskNode('rect',{x:0,y:0,width:1,height:1,fill:'#fff'});
  const timecodeMaskInk=maskNode('g',{filter:`url(#${timecodeMaskId}-black)`});
  timecodeMask.append(timecodeMaskGround,timecodeMaskInk);
  timecodeDefs.append(timecodeBlackFilter,timecodeMask);timecodeMaskDefinitions.append(timecodeDefs);
  document.body.append(timecodeMaskDefinitions);
  const timecodeMaskUrl=new URL(document.URL);timecodeMaskUrl.hash=timecodeMaskId;
  root.style.setProperty('--timecode-depth-mask',`url("${timecodeMaskUrl.href}")`);
  let timecodeOcclusionLayers=[],lastTimecodeOcclusionPaint='';
  function resizeTimecodeMask(width,height){
    for(const node of [timecodeMask,timecodeMaskGround,timecodeBlackFilter]){
      node.setAttribute('width',width);node.setAttribute('height',height);
    }
  }
  let surfaceScroll = NaN;
  function syncSurfacePosition(scroll) {
    if (!documentSurface || scroll === surfaceScroll) return;
    surfaceScroll = scroll;
    for (const canvas of [background, logos, outlineLayer, startInkLayer]) {
      if (canvas) canvas.style.transform = `translateY(${scroll}px)`;
    }
  }
  // One canonical eight-layer stack drives both renderers and the separate
  // foreground contour overlay, all from the same frame clock.
  const layers = JSON.parse(main.dataset.mainLogoLayers).map(({scale, opacity, depth}) => ({
    scale, opacity, depth,
    idleAngle: 0, idleVisibility: .7, ringIdleAngle: 0, ringIdleVisibility: .7, ringStrobeSteps: 0,
    settleAngle: 0, handoffAngle: 0, scrollAngle: 0,
    speed: .92 ** depth
  }));
  // One continuous pattern-scale progression, with the original layer bindings.
  const ringRows = [
    {count: 171, radius: 563, dot: 3.35, phase: 0},
    {count: 177, radius: 572, dot: 3.35, phase: .5},
    {count: 182, radius: 581, dot: 3.85, phase: 0},
    {count: 188, radius: 590, dot: 3.15, phase: .5}
  ];
  // Half-pitch cell boundaries keep the inter-band row pitch continuous.
  // Dot-edge bounds plus a fixed extra gap created the visible separator lines.
  const ringRowPitch = ringRows[1].radius - ringRows[0].radius;
  const ringInnerRadius = ringRows[0].radius - ringRowPitch / 2;
  const ringOuterRadius = ringRows[ringRows.length - 1].radius + ringRowPitch / 2;
  const ringEdgeOverlap = .75;
  const innerRingOrder = [...layers].sort((a, b) => a.depth - b.depth);
  for (const layer of layers) layer.ringScale = 1;
  for (let index = Math.min(2, innerRingOrder.length - 2); index >= 0; index--) {
    const layer = innerRingOrder[index], next = innerRingOrder[index + 1];
    const nextScale = next.scale * next.ringScale;
    const ringScale = (nextScale * ringInnerRadius + ringEdgeOverlap) / ringOuterRadius;
    layer.ringScale = Math.max(1, ringScale / layer.scale);
  }
  const frontRingLayer = innerRingOrder[0];
  const innerRings = innerRingOrder.slice(1, 8).map(source => ({source}));
  // Four more four-row bands add exactly sixteen individual point rows.
  // Continue the same scale step and phase towards the centre.
  const additionalInnerRowCount = 16;
  const lastInnerSource = innerRings[innerRings.length - 1].source;
  for (let index = 0; index < additionalInnerRowCount / ringRows.length; index++) {
    innerRings.push({source: lastInnerSource, inwardExtension: true});
  }
  // Keep the eight existing additions and add eight more complete patterns.
  // Include all sixteen before calculating geometry and the opacity gradient.
  const inwardRingExtensionCount = 16;
  for (let index = 0; index < inwardRingExtensionCount; index++) {
    innerRings.push({source: lastInnerSource, inwardExtension: true,
      additionalInwardRing: true, newestInwardRing: index >= 8});
  }
  const outerRings = innerRingOrder.map(source => ({source}));
  const lastOuterSource = innerRingOrder[innerRingOrder.length - 1];
  for (let index = 0; index < 7; index++) {
    outerRings.push({source: lastOuterSource, extra: true});
  }
  const ringBands = [...innerRings].reverse().concat(outerRings);
  const ringGap = 0;
  // Preserve the established outer geometry. Inward copies use the complete
  // pattern's radius ratio so their rows and dots shrink together.
  const ringScaleStep = innerRingOrder[1].scale - frontRingLayer.scale;
  const ringWidthUnit = frontRingLayer.ringScale * (ringOuterRadius - ringInnerRadius) / 1280;
  const frontRingInnerRatio = frontRingLayer.scale * frontRingLayer.ringScale * ringInnerRadius / 1280;
  outerRings.forEach((ring, index) => {
    ring.patternScale = frontRingLayer.scale + index * ringScaleStep;
    ring.widthRatio = ringWidthUnit * ring.patternScale;
  });
  // Anchor the nearest outer band to the existing logo geometry, then place
  // every neighbour edge-to-edge with the same gap. Fixed historical centres
  // would force alternating thick/thin bands and a size reset at the front logo.
  let outwardBoundary = frontRingInnerRatio;
  for (const ring of outerRings) {
    ring.innerRatio = outwardBoundary;
    ring.outerRatio = ring.innerRatio + ring.widthRatio;
    outwardBoundary = ring.outerRatio + ringGap;
  }
  let inwardBoundary = frontRingInnerRatio - ringGap;
  for (const ring of innerRings) {
    ring.outerRatio = inwardBoundary;
    // Uniformly scale the ORIGINAL pattern, including all four point rows.
    // Subtracting logo-scale steps had squeezed the old innermost rows into
    // subpixel widths, while barely moving their large radii inward.
    ring.innerRatio = ring.outerRatio * ringInnerRadius / ringOuterRadius;
    ring.widthRatio = ring.outerRatio - ring.innerRatio;
    ring.patternScale = ring.widthRatio / ringWidthUnit;
    inwardBoundary = ring.innerRatio - ringGap;
  }
  for (const ring of ringBands) {
    ring.centerRatio = (ring.innerRatio + ring.outerRatio) / 2;
    ring.diameterFactor = 2 * ring.outerRatio * 640 / ringOuterRadius;
    ring.sprite = null; ring.size = 0;
  }
  // One complete four-row ring per step: 100%, then 4.8% less than its
  // outer neighbour. No opacity floor or animation multiplier alters it.
  const outermostRingOpacity = 1;
  const inwardRingOpacityFactor = .952;
  function updateRingOpacities() {
    ringBands.forEach((ring, bandIndex) => {
      const inwardIndex = ringBands.length - 1 - bandIndex;
      ring.rowOpacities = ringRows.map(() =>
        outermostRingOpacity * inwardRingOpacityFactor ** inwardIndex);
    });
  }
  updateRingOpacities();
  // Circular bands with the same phase never overlap another band's radius.
  // Bake them together once instead of blending a large transparent square
  // for every individual band on every animation frame.
  function groupRingBands(bands) {
    const groups = new Map();
    for (const ring of bands) {
      let group = groups.get(ring.source);
      if (!group) {
        group = {source: ring.source, bands: [], sprite: null, key: ''};
        groups.set(ring.source, group);
      }
      group.bands.push(ring);
    }
    return [...groups.values()];
  }
  // One background pass for every ring, shared by both renderers and the banner.
  const ringPaintOrder = groupRingBands([...outerRings].reverse().concat(innerRings));
  const ringSpriteGroups = ringPaintOrder;
  const baseInnerRings = innerRings.slice();
  const smallestTimecodeDiameter = .8; // Visible dot edge, in CSS pixels.
  let fittedRingDiameter = 0;
  function fitInnerTimecodeRings(diameter) {
    if (!(diameter > 0) || Math.abs(diameter-fittedRingDiameter)<1e-7) return false;
    fittedRingDiameter=diameter;
    innerRings.splice(0,innerRings.length,...baseInnerRings);
    const boundary=innerRings[innerRings.length-1].innerRatio;
    const cellWidth=ringOuterRadius-ringInnerRadius;
    const visibleOuterEdge=Math.max(...ringRows.map(row=>row.radius+row.dot));
    const edgeInset=ringOuterRadius-visibleOuterEdge;
    const normalRatio=ringInnerRadius/ringOuterRadius;
    const targetCellRadius=smallestTimecodeDiameter/(2*diameter*(visibleOuterEdge/ringOuterRadius));
    if(boundary>targetCellRadius){
      const count=Math.max(2,Math.round(Math.log(targetCellRadius/boundary)/Math.log(normalRatio))+1);
      // Distribute the tiny end-size correction across the new rings, keeping
      // every cell edge touching and every boundary row pitch continuous.
      let low=0,high=1;
      for(let step=0;step<64;step++){
        const ratio=(low+high)/2;
        const finalRadius=boundary*ratio**(count-1);
        const paintedDiameter=2*diameter*finalRadius*(1-edgeInset*(1-ratio)/cellWidth);
        if(paintedDiameter<smallestTimecodeDiameter)low=ratio;else high=ratio;
      }
      const ratio=(low+high)/2;
      let outer=boundary;
      for(let index=0;index<count;index++){
        const inner=outer*ratio;
        const ring={source:lastInnerSource,inwardExtension:true,toCenterExtension:true,
          innerRatio:inner,outerRatio:outer,widthRatio:outer-inner,
          patternScale:(outer-inner)/ringWidthUnit,
          centerRatio:(inner+outer)/2,diameterFactor:2*outer*640/ringOuterRadius,
          sprite:null,size:0};
        innerRings.push(ring);outer=inner;
      }
    }
    ringBands.splice(0,ringBands.length,...[...innerRings].reverse(),...outerRings);
    updateRingOpacities();
    ringPaintOrder.splice(0,ringPaintOrder.length,
      ...groupRingBands([...outerRings].reverse().concat(innerRings)));
    return true;
  }
  const immutableSprite = canvas => typeof createImageBitmap === 'function'
    ? createImageBitmap(canvas, {premultiplyAlpha: 'premultiply'}).catch(() => canvas) : Promise.resolve(canvas);
  function releaseSprites(items) { for (const sprite of items) sprite?.close?.(); }
  function cacheInnerRingPaths() {
    for (const group of ringSpriteGroups) {
      if (group.rowPaths) continue;
      group.rowPaths=[];
      for (const ring of group.bands) {
        const radialScale=(ring.outerRatio-ring.innerRatio)/(ringOuterRadius-ringInnerRadius);
        ringRows.forEach((row,index)=>{
          const radius=ring.innerRatio+(row.radius-ringInnerRadius)*radialScale;
          const dot=row.dot*radialScale;
          const pitch=2*Math.PI/row.count;
          const path=typeof Path2D==='function'?new Path2D():null;
          const points=path?null:[];
          for(let i=0;i<row.count;i++){
            const angle=(i+row.phase)*Math.PI*2/row.count;
            const x=Math.sin(angle)*radius,y=-Math.cos(angle)*radius;
            if(path){path.moveTo(x+dot,y);path.arc(x,y,dot,0,Math.PI*2);}
            else points.push(x,y);
          }
          group.rowPaths.push({path,points,radius,dot,pitch,opacity:ring.rowOpacities[index]});
        });
      }
    }
  }

  let raf = 0;
  let layoutDirty = true;
  let viewportDirty = true;
  let lastWidth = 0;
  let lastHeight = 0;
  let pageHeight = 0;
  let sceneKey = '';
  let sceneViewportHeight = 0;
  let surfaceHeight = 0;
  let rain = [], rainWidth = 0, rainHeight = 0, rainMaxWidth = 0;
  let rainTime = 0, lastRainTime;
  let rainScrollOrigin = null, rainScrollUnit = 1;
  function anchorRainToScroll(scroll) {
    if (rainScrollOrigin !== null) return;
    rainScrollOrigin = scroll;
    rainScrollUnit = Math.max(1, openingViewport?.height || innerHeight);
    rain.forEach(mark => { mark.scrollPhase = mark.progress; });
    lastRainTime = undefined;
    background.dataset.motion = 'scroll';
  }
  function resumeTimedRain() {
    // A new start-animation cycle must release the previous scroll anchor.
    // Keep current positions so resuming never snaps the rain to a new scene.
    rainScrollOrigin = null;
    lastRainTime = undefined;
    background.dataset.motion = 'time';
  }
  let lastMainPaint = '', lastLogoScene;
  let lastFeedPaint = '';
  let sprites = [];
  let mainSprites = [], mainBorderSprites = [], mainSolidSprites = [];
  let mainRingWidth = 0;
  let mainPatternFadeEnd = 1, mainFillStart = Infinity, mainFillEnd = Infinity;
  let wallpaperData = '', mainWallpaperKey = '', mainWallpaperRequest = 0;
  let wallpaperRefreshPending = false;
  let mainBox;
  let openingScaleFactor=1;
  const rainViewport = document.createElement('span');
  rainViewport.className = 'rain-size-reference';
  rainViewport.setAttribute('aria-hidden', 'true');
  document.body.append(rainViewport);
  // Safari's visible height excludes toolbar space even while page content is
  // composited beneath it. Measure the large viewport for drawing only.
  const surfaceViewport = document.createElement('span');
  surfaceViewport.className = 'animation-surface-reference';
  surfaceViewport.setAttribute('aria-hidden', 'true');
  document.body.append(surfaceViewport);
  const touchViewport = matchMedia('(hover: none) and (pointer: coarse)');
  let openingViewport, openingViewportLocked = false;
  const lockOpeningViewport = event => {
    if (event.type !== 'scroll' || scrollPosition() > 0) openingViewportLocked = true;
  };
  for (const type of ['touchstart', 'pointerdown', 'wheel', 'keydown', 'scroll'])
    window.addEventListener(type, lockOpeningViewport, {passive: true});
  let openingCenter;
  let bgRatio = 1;
  let inkRatio = 1;
  let logoProgress;
  let logoAnimating = false;
  const scrollRotationOrder = [...layers].sort((a,b)=>b.depth-a.depth);
  const initialScrollFanTiming = {blend: 0, delay: 80, response: 42, catchUp: 900};
  const scrollRotationMaxDepth = Math.max(0,...layers.map(layer=>layer.depth));
  const scrollRotationMaxDelay = scrollRotationMaxDepth * initialScrollFanTiming.delay * 2;
  const scrollRotationHistory = [];
  let scrollRotationStart = 0, scrollRotationFrameTime;
  let scrollInput = NaN, scrollLastInputTime = -Infinity;
  let scrollFanDirection = 0, scrollFanBlend = 0;
  let scrollStackBlend = 1;
  let scrollRotationPending = false;
  let lastLogoTime;
  let lastBackgroundPaint = '';
  let lastSubscriberState = '';
  // One frame clock for idle rotation, scroll handoff and the precise return.
  const TAU = Math.PI * 2;
  let idleMode = 'waiting', idleSince, spinSince, idleLastTime;
  let startAssetsReady = false;
  let mainIdleAngle = 0, heroIdleAngle = 0, heroSpeed = 0;
  let idlePreviousScroll = 0, settleSince, settleHero = 0, settleMain = 0;
  let handoffSince, handoffMain = 0, handoffActive = false;
  let startScrollReturn = null, startScrollReleased = false;
  let touchScrollY = null, touchScrollConsumed = false;
  const shortestAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
  const smoothEnd = x => x*x*x*(10+x*(-15+6*x));
  const smoothDerivative = x => 30*x*x*(1-x)*(1-x);
  const smoothIntegral = x => x*x*x*x*(2.5+x*(-3+x));
  const spinTransitionDuration = 2.4;
  const spinFinalAccelerationDuration = 5.4;
  const spinStageDuration = 8;
  const startPassStaggers = [.18, 0, .08, .16, .24, .32, .40, .48];
  const lastStartLayer = Math.max(0, ...layers.map(layer => layer.depth + 1));
  let spinCursor = 0, spinTotalTurns = 0;
  const spinSegments=[], spinMotionWindows=[];
  function appendSpin(duration,fromRpm,toRpm=fromRpm,curve='smooth',correction=0) {
    const from=fromRpm/60, to=toRpm/60;
    const segment={start:spinCursor,end:spinCursor+duration,duration,from,to,
      turns:spinTotalTurns,curve,correction};
    spinCursor=segment.end;spinTotalTurns+=duration*(from+to)/2+correction;
    spinSegments.push(segment);
    return segment;
  }
  // Eight continuous eight-second passes alternate the two exact plateaus.
  // The final acceleration appears only at the end of pass eight.
  const slowRpm = 8.8888888, fastRpm = 100 / 3;
  for (let pass = 0; pass < startPassStaggers.length; pass++) {
    const start = spinCursor;
    const rpm = pass % 2 === 0 ? slowRpm : fastRpm;
    const previousRpm = pass === 0 ? 0 : pass % 2 === 0 ? fastRpm : slowRpm;
    appendSpin(spinTransitionDuration, previousRpm, rpm);
    appendSpin(spinStageDuration - spinTransitionDuration - (pass === 7 ? spinFinalAccelerationDuration : 0), rpm);
    if (pass === 7) {
      // Keep exact endpoint speeds and end on a whole turn. The phase
      // correction and its derivative vanish at the acceleration endpoints.
      const finalTurns = spinTotalTurns + spinFinalAccelerationDuration * (rpm + 888) / 120;
      appendSpin(spinFinalAccelerationDuration, rpm, 888, 'linear', Math.round(finalTurns) - finalTurns);
    }
    spinMotionWindows.push({start, end: spinCursor, stagger: startPassStaggers[pass], rpm});
  }
  const spinMotionEnd = spinCursor;
  appendSpin(lastStartLayer * startPassStaggers[7] + 8, 0);
  const spinDuration = spinCursor;
  // Match a continuous virtual strobe to BOTH speed plateaus: 26 Hz at 8 RPM
  // and 105 Hz at 33.333333 RPM. Integrate the same smooth speed ramps rather
  // than switching the correction off during the fast passes.
  const slowRingRpm = 8;
  const ringStrobeRate = Math.floor(slowRingRpm * Math.max(...ringRows.map(row => row.count)) / 60) + 1;
  const strobeRateForRpm = rpm => rpm>0
    ? Math.floor(rpm*Math.max(...ringRows.map(row=>row.count))/60)+1 : 0;
  function buildRingTimeline(depth) {
    const segments=[], strobeSegments=[];
    let cursor=0,turns=0,previousRpm=0,strobeSteps=0;
    function append(duration,fromRpm,toRpm=fromRpm,curve='smooth',correction=0) {
      if (!(duration>0)) return;
      const from=fromRpm/60,to=toRpm/60;
      segments.push({start:cursor,end:cursor+duration,duration,from,to,turns,curve,correction});
      const fromHz=strobeRateForRpm(fromRpm),toHz=strobeRateForRpm(toRpm);
      const finalSteps=strobeSteps+duration*(fromHz+toHz)/2;
      const strobeCorrection=curve==='linear'?Math.round(finalSteps)-finalSteps:0;
      strobeSegments.push({start:cursor,end:cursor+duration,duration,
        from:fromHz,to:toHz,steps:strobeSteps,curve,correction:strobeCorrection});
      strobeSteps=finalSteps+strobeCorrection;
      cursor+=duration;turns+=duration*(from+to)/2+correction;
    }
    for (const [index, pass] of spinMotionWindows.entries()) {
      const start=pass.start+(depth+1)*pass.stagger;
      const rpm=pass.rpm===slowRpm ? slowRingRpm : pass.rpm;
      append(start-cursor,previousRpm);
      append(spinTransitionDuration,previousRpm,rpm);
      previousRpm=rpm;
    }
    const finalStart=spinMotionEnd-spinFinalAccelerationDuration+(depth+1)*startPassStaggers[7];
    append(finalStart-cursor,previousRpm);
    const finalTurns=turns+spinFinalAccelerationDuration*(previousRpm+888)/120;
    append(spinFinalAccelerationDuration,previousRpm,888,'linear',Math.round(finalTurns)-finalTurns);
    return {segments,strobeSegments,strobeSteps,start:(depth+1)*startPassStaggers[0],end:cursor,turns};
  }
  const ringTimelines=new Map(layers.map(layer=>[layer.depth,buildRingTimeline(layer.depth)]));
  function ringPhase(seconds,depth) {
    const timeline=ringTimelines.get(depth);
    if(seconds<=0)return 0;
    if(seconds>=timeline.end)return TAU*timeline.turns;
    for(const segment of timeline.segments){
      if(seconds>=segment.end)continue;
      const x=(seconds-segment.start)/segment.duration;
      return TAU*(segment.turns+segment.duration*(segment.from*x+
        (segment.to-segment.from)*(segment.curve==='linear'?x*x/2:smoothIntegral(x)))+
        segment.correction*smoothEnd(x));
    }
    return TAU*timeline.turns;
  }
  // Evaluate the analytic integral from the animation timestamp in Float64.
  // Whole pitches only relabel identical dots; retain just the small residual.
  function ringStrobePhase(seconds,depth) {
    if(seconds<=0)return 0;
    const timeline=ringTimelines.get(depth);
    if(seconds>=timeline.end)return timeline.strobeSteps-Math.round(timeline.strobeSteps);
    for(const segment of timeline.strobeSegments){
      if(seconds>=segment.end)continue;
      const x=Math.max(0,(seconds-segment.start)/segment.duration);
      const steps=segment.steps+segment.duration*(segment.from*x+
        (segment.to-segment.from)*(segment.curve==='linear'?x*x/2:smoothIntegral(x)))+
        segment.correction*smoothEnd(x);
      return steps-Math.round(steps);
    }
    return 0;
  }
  function timecodeRowAngle(source,pitch) {
    const phase=source.scrollAngle+(source.ringIdleAngle ?? source.idleAngle);
    const residual=(phase%pitch)-(source.ringStrobeSteps ?? 0)*pitch;
    return residual-Math.round(residual/pitch)*pitch;
  }
  function ringVisibility(seconds,depth) {
    const timeline=ringTimelines.get(depth);
    if(seconds<timeline.start || seconds>=timeline.end)return .7;
    return .7+.3*smoothEnd(Math.min(1,(seconds-timeline.start)/1.8))*
      smoothEnd(Math.min(1,(timeline.end-seconds)/1.8));
  }
  function spinTimeForLayer(seconds, depth, forRing = false) {
    let passIndex = 0;
    while (passIndex + 1 < spinMotionWindows.length &&
      seconds >= spinMotionWindows[passIndex + 1].start) passIndex++;
    const pass = spinMotionWindows[passIndex];
    // Only first-pass logos lose their fan; rings retain the old timeline.
    const ownStagger = !forRing && passIndex === 0 ? 0 : pass.stagger;
    const previousStagger = passIndex
      ? (!forRing && passIndex === 1 ? 0 : spinMotionWindows[passIndex - 1].stagger)
      : ownStagger;
    // Ease the delay with zero slope at both ends, keeping angular velocity
    // continuous as each new fan interval begins and ends.
    const blend = smoothEnd(Math.max(0, Math.min(1, (seconds - pass.start) / spinTransitionDuration)));
    const stagger = previousStagger + (ownStagger - previousStagger) * blend;
    return Math.max(0, Math.min(spinMotionEnd, seconds - (depth + 1) * stagger));
  }
  function spinPhase(seconds) {
    if(seconds<=0)return 0;
    if(seconds>=spinDuration)return TAU*spinTotalTurns;
    for(const segment of spinSegments){
      if(seconds>=segment.end)continue;
      const x=(seconds-segment.start)/segment.duration;
      return TAU*(segment.turns+segment.duration*(segment.from*x+
        (segment.to-segment.from)*(segment.curve==='linear'?x*x/2:smoothIntegral(x)))+
        segment.correction*smoothEnd(x));
    }
    return 0;
  }
  function spinSpeed(seconds) {
    if(seconds<=0 || seconds>=spinDuration)return 0;
    for(const segment of spinSegments){
      if(seconds>=segment.end)continue;
      const x=(seconds-segment.start)/segment.duration;
      return TAU*(segment.from+(segment.to-segment.from)*
        (segment.curve==='linear'?x:smoothEnd(x))+
        segment.correction*smoothDerivative(x)/segment.duration);
    }
    return 0;
  }
  function beginStartScrollReturn(nativeScroll = false) {
    if (startScrollReleased || (!nativeScroll && scrollPosition() > .5) || frameDrivers.size ||
        navigation?.classList.contains('open') ||
        (idleMode !== 'running' && idleMode !== 'settling')) return false;
    const hero = shortestAngle(heroIdleAngle);
    const mainAngle = shortestAngle(mainIdleAngle);
    const angles = layers.map(layer => shortestAngle(layer.idleAngle + layer.scrollAngle));
    const ringAngles = layers.map(layer => shortestAngle(
      (layer.ringIdleAngle ?? layer.idleAngle) + layer.scrollAngle));
    const maximum = Math.max(Math.abs(hero), Math.abs(mainAngle),
      ...angles.map(Math.abs), ...ringAngles.map(Math.abs));
    if (maximum < .0001 && !layers.some(layer=>Math.abs(layer.ringStrobeSteps)>.0001)) return false;
    startScrollReturn = {hero, mainAngle, progress: 0, target: 0, distance: 0,
      span: Math.max(48, maximum / Math.PI * 180)};
    layers.forEach((layer, index) => {
      layer.returnAngle = angles[index];
      layer.returnVisibility = layer.idleVisibility;
      layer.ringReturnAngle = ringAngles[index];
      layer.ringReturnStrobeSteps = layer.ringStrobeSteps;
      layer.ringReturnVisibility = layer.ringIdleVisibility ?? layer.idleVisibility;
      layer.ringIdleAngle = ringAngles[index];
      layer.idleAngle = angles[index];
      layer.scrollAngle = layer.scrollTarget = layer.scrollDelayedAngle = 0;
    });
    heroIdleAngle = hero; mainIdleAngle = mainAngle; heroSpeed = 0;
    handoffActive = false; handoffSince = undefined;
    scrollRotationHistory.length = 0;
    scrollRotationPending = false;
    logoProgress = 0; logoAnimating = false;
    idleMode = 'scroll-return'; idleSince = undefined;
    return true;
  }
  function consumeStartScroll(delta, event) {
    if (reduced.matches || navigation?.classList.contains('open') || !event.cancelable ||
        !Number.isFinite(delta) || Math.abs(delta) < .01)
      return false;
    if (!startScrollReturn && !beginStartScrollReturn()) return false;
    event.preventDefault();
    advanceStartScrollReturn(delta);
    return true;
  }
  function advanceStartScrollReturn(delta) {
    startScrollReturn.distance = Math.min(startScrollReturn.span,
      startScrollReturn.distance + Math.abs(delta));
    startScrollReturn.target = startScrollReturn.distance / startScrollReturn.span;
    schedule();
  }
  function stepStartScrollReturn(dt) {
    const state = startScrollReturn;
    if (!state) return;
    const step=(state.target-state.progress)*(1-Math.exp(-dt/.07));
    state.progress += Math.min(step,dt/.45);
    if (state.target === 1 && 1 - state.progress < .0001) state.progress = 1;
  }
  function releaseStartScrollToNavigation() {
    // Keep the currently displayed angles. The ordinary scroll handoff fades
    // these offsets instead of forcing every layer straight to zero.
    startScrollReturn = null; startScrollReleased = true;
    anchorRainToScroll(scrollPosition());
    idleMode = 'scroll-return'; handoffSince = undefined;
  }
  function captureNativeStartScroll() {
    const distance = scrollPosition();
    if (reduced.matches || frameDrivers.size || distance <= .5) return;
    // Scrollbar/accessibility input, or a browser event that was not cancelable,
    // follows the same return phase before the frame can move the page content.
    if (startScrollReturn || (idlePreviousScroll <= .5 && beginStartScrollReturn(true))) {
      advanceStartScrollReturn(distance);
      window.scrollTo({top: 0, left: 0, behavior: 'instant'});
    }
  }
  function finishStartScrollReturn(time) {
    startScrollReturn = null; startScrollReleased = true;
    anchorRainToScroll(scrollPosition());
    heroIdleAngle = mainIdleAngle = heroSpeed = 0;
    layers.forEach(layer => {
      layer.ringStrobeSteps = layer.ringIdleAngle = layer.idleAngle = layer.scrollAngle = layer.scrollTarget = layer.scrollDelayedAngle = 0;
    });
    scrollRotationHistory.length = 0;
    scrollRotationPending = false; scrollRotationFrameTime = undefined;
    scrollInput = NaN; logoProgress = 0; logoAnimating = false;
    handoffActive = false; handoffSince = undefined;
    idleMode = 'waiting'; idleSince = time;
  }
  // At the start, scroll distance first returns every emblem to its home angle.
  // Page navigation resumes only after a complete home-position frame is drawn.
  function updateIdleRotation(time, scroll) {
    const dt = idleLastTime === undefined ? 0 : Math.min(.064, Math.max(0, (time-idleLastTime)/1000));
    idleLastTime = time;
    const moved = Math.abs(scroll-idlePreviousScroll) > .25;
    idlePreviousScroll = scroll;
    const atTop = scroll <= .5;
    if (reduced.matches) {
      if (startScrollReturn) finishStartScrollReturn(time);
      idleMode='waiting';idleSince=time;
      handoffSince=undefined;handoffActive=false;
      mainIdleAngle=heroIdleAngle=heroSpeed=0;
      layers.forEach(layer=>layer.ringStrobeSteps=layer.ringIdleAngle=layer.idleAngle=0);
    } else if (startScrollReturn) {
      stepStartScrollReturn(dt);
      const remaining = 1 - smoothEnd(startScrollReturn.progress);
      heroIdleAngle = startScrollReturn.hero * remaining;
      mainIdleAngle = startScrollReturn.mainAngle * remaining;
      layers.forEach(layer => {
        layer.idleAngle = layer.returnAngle * remaining;
        layer.ringIdleAngle = layer.ringReturnAngle * remaining;
        layer.ringStrobeSteps = layer.ringReturnStrobeSteps * remaining;
      });
    } else if (!atTop || moved) {
      // Remove the idle offsets along each logo's shortest path. The
      // original scroll angle keeps updating underneath this 600ms handoff.
      if(idleMode!=='scrolling' || handoffSince===undefined){
        handoffSince=time;handoffMain=shortestAngle(mainIdleAngle);
        layers.forEach(layer=>{
          layer.handoffAngle=shortestAngle(layer.idleAngle);
          layer.ringHandoffAngle=shortestAngle(layer.ringIdleAngle ?? layer.idleAngle);
          layer.ringHandoffStrobeSteps=layer.ringStrobeSteps;
          layer.handoffVisibility=layer.idleVisibility;
          layer.ringHandoffVisibility=layer.ringIdleVisibility;
        });
      }
      idleMode='scrolling';idleSince=undefined;
      const handoffProgress=Math.min(1,Math.max(0,(time-handoffSince)/600));
      const remaining=1-smoothEnd(handoffProgress);
      mainIdleAngle=handoffMain*remaining;
      layers.forEach(layer=>{
        layer.idleAngle=layer.handoffAngle*remaining;
        layer.ringIdleAngle=layer.ringHandoffAngle*remaining;
        layer.ringStrobeSteps=layer.ringHandoffStrobeSteps*remaining;
      });
      handoffActive=handoffProgress<1 && layers.some(layer=>Math.abs(layer.idleAngle)>.000001 || Math.abs(layer.ringIdleAngle)>.000001 ||
        Math.abs(layer.ringStrobeSteps)>.000001 || Math.abs(layer.handoffVisibility-.7)>.000001 || Math.abs(layer.ringHandoffVisibility-.7)>.000001);
      heroIdleAngle += heroSpeed * .22 * (1-Math.exp(-dt/.22));
      heroSpeed *= Math.exp(-dt/.22);
      if (heroSpeed < .001) heroSpeed=0;
    } else {
      handoffActive=false;handoffSince=undefined;
      if (idleMode==='scrolling') {
        idleMode='settling';settleSince=time;
        settleHero=shortestAngle(heroIdleAngle);
        settleMain=shortestAngle(mainIdleAngle);
        layers.forEach(layer=>{
          layer.settleAngle=shortestAngle(layer.idleAngle);
          layer.ringSettleAngle=shortestAngle(layer.ringIdleAngle ?? layer.idleAngle);
          layer.ringSettleStrobeSteps=layer.ringStrobeSteps;
          layer.settleVisibility=layer.idleVisibility;
          layer.ringSettleVisibility=layer.ringIdleVisibility;
        });
        heroSpeed=0;
      }
      if (idleMode==='settling') {
        const t=Math.min(1,(time-settleSince)/1100);
        const envelope=(1-t)**3;
        // Return monotonically to the exact home angle without added wobble.
        heroIdleAngle=settleHero*envelope;
        mainIdleAngle=settleMain*envelope;
        layers.forEach(layer=>{
          layer.idleAngle=layer.settleAngle*envelope;
          layer.ringIdleAngle=layer.ringSettleAngle*envelope;
          layer.ringStrobeSteps=layer.ringSettleStrobeSteps*envelope;
        });
        if(t===1){heroIdleAngle=mainIdleAngle=0;idleMode='waiting';idleSince=time;}
      }
      if(idleMode==='waiting') {
        // The shared eight-second pause begins after the delayed scroll
        // rotations have also reached their starting orientations.
        const ready=mainSprites.length===layers.length && mainBorderSprites.length===layers.length && sprites.length>0 && outlineReady;
        if(ready!==startAssetsReady){idleSince=time;startAssetsReady=ready;}
        if(scrollRotationPending || !ready)idleSince=time;
        if(idleSince===undefined)idleSince=time;
        if(ready && time-idleSince>=8000){
          idleMode='running';spinSince=idleSince+8000;startScrollReleased=false;
          resumeTimedRain();
        }
      }
      if(idleMode==='running') {
        let elapsed=Math.max(0,(time-spinSince)/1000);
        if(elapsed>=spinDuration){
          const cycles=Math.floor(elapsed/spinDuration);
          spinSince+=cycles*spinDuration*1000;
          elapsed-=cycles*spinDuration;
        }
        heroSpeed=spinSpeed(elapsed);
        mainIdleAngle=heroIdleAngle=spinPhase(elapsed);
        layers.forEach(layer => {
          layer.idleAngle = spinPhase(spinTimeForLayer(elapsed, layer.depth));
          layer.ringIdleAngle = ringPhase(elapsed,layer.depth);
          layer.ringStrobeSteps = ringStrobePhase(elapsed,layer.depth);
        });
      }
    }
    for(const layer of layers){
      const elapsed=idleMode==='running'?spinTimeForLayer((time-spinSince)/1000,layer.depth):-1;
      layer.idleVisibility=startScrollReturn
        ? layer.returnVisibility+(.7-layer.returnVisibility)*smoothEnd(startScrollReturn.progress)
        : transitionVisibility(layer,idleRotationVisibility(elapsed),time);
      layer.ringIdleVisibility = startScrollReturn
        ? layer.ringReturnVisibility + (.7 - layer.ringReturnVisibility) * smoothEnd(startScrollReturn.progress)
        : transitionVisibility(layer,idleMode==='running'
          ? ringVisibility((time-spinSince)/1000,layer.depth) : .7,time,true);
    }
    // Keep the CSS rotation on the nearest continuous turn across ±π.
    const heroAngle = lastHeroAngle === undefined ? heroIdleAngle :
      lastHeroAngle + shortestAngle(heroIdleAngle - lastHeroAngle);
    if (openingLogo && (lastHeroAngle === undefined || Math.abs(heroAngle-lastHeroAngle)>1e-8)) {
      openingLogo.style.setProperty('--hero-idle-angle', `${heroAngle}rad`);
      lastHeroAngle = heroAngle;
    }
  }
  function transitionVisibility(layer, value, time, ring = false) {
    if (idleMode === 'scrolling' && handoffSince !== undefined) {
      const start = layer[ring ? 'ringHandoffVisibility' : 'handoffVisibility'] ?? value;
      return start + (.7-start)*smoothEnd(Math.min(1,Math.max(0,(time-handoffSince)/600)));
    }
    if (idleMode === 'settling' && settleSince !== undefined) {
      const start = layer[ring ? 'ringSettleVisibility' : 'settleVisibility'] ?? value;
      return start + (.7-start)*smoothEnd(Math.min(1,Math.max(0,(time-settleSince)/1100)));
    }
    return value;
  }
  const spriteFor = pixels => sprites.find(sprite => sprite.width >= pixels) || sprites[sprites.length - 1];
  const mainPatternVisibility = scroll => 1-smoothEnd(Math.max(0,Math.min(1,scroll/mainPatternFadeEnd)));
  const mainFillVisibility = scroll => Number.isFinite(mainFillEnd) ? smoothEnd(Math.max(0,Math.min(1,(scroll-mainFillStart)/Math.max(1,mainFillEnd-mainFillStart)))) : 0;
  const idleRotationVisibility = elapsed => {
    if (elapsed < 0 || elapsed >= spinMotionEnd) return .7;
    const fadeIn = smoothEnd(Math.max(0, Math.min(1, elapsed / 1.8)));
    const fadeOut = smoothEnd(Math.max(0, Math.min(1, (spinMotionEnd - elapsed) / 1.8)));
    return .7 + .3 * fadeIn * fadeOut;
  };
  // Depth zero remains the timecode/rotation reference, but its duplicate
  // scrolling logo is never drawn. The original start artwork stays separate.
  const mainLayerOpacity = (layer,patternVisibility,fillVisibility,idleVisibility=layer.idleVisibility) =>
    layer.depth===0?0:layer.opacity*(1-.38*fillVisibility)*(1-(1-idleVisibility)*patternVisibility);
  function openingLogoScale() {
    if (!openingLogo) return 0;
    const style = getComputedStyle(openingLogo);
    return Math.min((parseFloat(style.width) || openingLogo.clientWidth) / 922,
      (parseFloat(style.height) || openingLogo.clientHeight) / 1368);
  }
  function openingMainScaleFactor() {
    if (!openingLogo || !mainBox) return 1;
    const openingScale = openingLogoScale();
    const canvasScale = Math.min(mainBox.width / 922, mainBox.height / 1368);
    const frontScale = layers.find(layer => layer.depth === 0)?.scale || 1;
    // Match the nearest background logo to the foreground artwork itself.
    // The other seven retain their existing size progression and rings.
    return openingScale > 0 && canvasScale > 0 ? openingScale / (canvasScale * frontScale) : 1;
  }
  function inkTransmissionColor(ink, ground) {
    const channels = value => {
      const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
      if(hex)return [0,2,4].map(offset=>parseInt(hex[1].slice(offset,offset+2),16));
      return (value.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
    };
    const color=channels(ink),paper=channels(ground);
    if(color.length!==3||paper.length!==3)return ink;
    // On unprinted cream: paper * (1-a + a*ink/paper) equals the original
    // source-over colour exactly. Only darker underlying artwork adds density.
    return `rgb(${color.map((channel,index)=>`${Math.min(100,100*channel/Math.max(1,paper[index]))}%`).join(',')})`;
  }
  function cacheMainWallpaperSprites() {
    if (!sprites.length || !wallpaperData || !openingLogo || !mainBox) return;
    const openingScale = openingLogoScale();
    const scale = Math.min(mainBox.width / 922, mainBox.height / 1368) * openingScaleFactor;
    if (!(openingScale > 0) || !(scale > 0)) return;
    const pattern = openingLogo.querySelector('#hero-paper-pattern');
    const border = openingLogo.querySelector('.hero-paper-border');
    if (!pattern || !border) return;
    const pixels = parseFloat(getComputedStyle(root).getPropertyValue('--wallpaper-tile-size')) || 220;
    const borderWidth = parseFloat(getComputedStyle(border).strokeWidth) || 1.5;
    const palette=getComputedStyle(root);
    const sourceGold=border.getAttribute('stroke')||'#c2b594';
    const gold=palette.getPropertyValue('--wallpaper-sand-gold').trim()||sourceGold;
    const cream=palette.getPropertyValue('--page-cream').trim()||'#fdfcfa';
    const key = [pixels, scale, inkRatio, borderWidth / openingScale, gold, cream,
      ...layers.map(layer => layer.scale)].join(':');
    if (key === mainWallpaperKey) return;
    // Keep drawing with the existing sprites during menu navigation. Encoding
    // eight wallpaper SVGs at once can block a scroll frame on mobile.
    if (frameDrivers.size && mainSprites.length) {
      wallpaperRefreshPending = true;
      return;
    }
    mainWallpaperKey = key;
    const copy = openingLogo.cloneNode(true);
    copy.querySelector('.hero-strobe-ring')?.remove();
    copy.removeAttribute('class'); copy.removeAttribute('style');
    copy.setAttribute('width', '922'); copy.setAttribute('height', '1368');
    for(const node of copy.querySelectorAll('[fill], [stroke]')){
      for(const attribute of ['fill','stroke'])
        if(node.getAttribute(attribute)?.toLowerCase()===sourceGold.toLowerCase())node.setAttribute(attribute,gold);
    }
    copy.querySelector('#hero-paper-pattern image').setAttribute('href', wallpaperData);
    copy.querySelector('.hero-paper-border').setAttribute('stroke-width', borderWidth / openingScale);
    for (const node of copy.querySelectorAll('[vector-effect]')) node.removeAttribute('vector-effect');
    const borderCopy = copy.cloneNode(true);
    borderCopy.querySelector('g[mask="url(#hero-paper-shape)"]').remove();
    borderCopy.querySelector('defs').remove();
    const solidCopy=borderCopy.cloneNode(true);
    solidCopy.querySelector('.hero-paper-border').setAttribute('fill',gold);
    solidCopy.querySelector('.hero-paper-border').setAttribute('stroke','none');
    copy.querySelector('.hero-paper-border').remove();
    const serialise = svg => 'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(new XMLSerializer().serializeToString(svg));
    const serialiseInk=(svg,ink=gold)=>{
      const calibrated=svg.cloneNode(true);
      const transmission=inkTransmissionColor(ink,cream);
      for(const node of calibrated.querySelectorAll('[fill], [stroke]')){
        for(const attribute of ['fill','stroke'])
          if(node.getAttribute(attribute)?.toLowerCase()===gold.toLowerCase())node.setAttribute(attribute,transmission);
      }
      return serialise(calibrated);
    };
    const wallpaperSvgs = layers.map(layer => {
      const svg = copy.cloneNode(true);
      // Counteract this layer's complete draw scale, so every repeat stays
      // 220 CSS pixels even though the eight silhouettes differ in size.
      const tile = pixels / (scale * layer.scale);
      for (const node of [svg.querySelector('#hero-paper-pattern'), svg.querySelector('#hero-paper-pattern image')]) {
        node.setAttribute('width', tile); node.setAttribute('height', tile);
      }
      svg.querySelector('#hero-paper-pattern').setAttribute('x', (922 - tile) / 2);
      return svg;
    });
    const wallpaperSources=wallpaperSvgs.map(serialise);
    const opticalSources=wallpaperSvgs.map(svg=>serialiseInk(svg));
    const frontIndex=layers.findIndex(layer=>layer.depth===0);
    // The start artwork paints the banner's pigment with normal alpha
    // compositing. Transmission factors belong only to the scroll layers.
    const startSources={pattern:wallpaperSvgs[frontIndex],outline:borderCopy,fill:solidCopy,strokeWidth:borderWidth};
    const request = ++mainWallpaperRequest;
    const wallpapers = wallpaperSources.map(() => new Image());
    const outline = new Image(), solid = new Image();
    const images = [...wallpapers, outline, solid];
    let loaded = 0;
    const rasterise = (image, width, height) => {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, width, height);
      return canvas;
    };
    const ready = () => {
      if (request !== mainWallpaperRequest || ++loaded !== images.length) return;
      // Cache one correctly sized pattern per layer, only on resize/load.
      // Bound raster sizes and reuse them in every scroll/animation frame.
      const patterns = wallpapers.map((image, index) => {
        const width = Math.max(8, Math.min(1536, Math.ceil(922 * scale * layers[index].scale * inkRatio)));
        return rasterise(image, width, Math.round(width * 1368 / 922));
      });
      const borders = patterns.map(source => rasterise(outline, source.width, source.height));
      // All eight solid silhouettes share one cached source at the largest
      // required resolution; native foreground SVG instances share their URL.
      const largest=patterns.reduce((a,b)=>a.width>b.width?a:b);
      const solids=[rasterise(solid,largest.width,largest.height)];
      Promise.all([...patterns, ...borders, ...solids].map(immutableSprite)).then(prepared => {
        if (request !== mainWallpaperRequest) { releaseSprites(prepared); return; }
        const previous = [...mainSprites, ...mainBorderSprites, ...mainSolidSprites];
        mainSprites = prepared.slice(0, layers.length);
        mainBorderSprites = prepared.slice(layers.length, layers.length * 2);
        mainSolidSprites = prepared.slice(layers.length * 2);
        gpu?.retainSprites(prepared);
        bannerGpu?.retainSprites([...prepared, ...sprites]);
        prepareOutlineLayers(serialiseInk(borderCopy),request,opticalSources,serialiseInk(solidCopy),startSources);
        lastMainPaint = lastFeedPaint = ''; cacheSpriteChoices(); schedule();
        releaseSprites(previous);
      });
    };
    for (const image of images) {
      image.addEventListener('load', ready, {once: true});
      image.addEventListener('error', () => {
        if (request === mainWallpaperRequest) mainWallpaperKey = '';
      }, {once: true});
    }
    wallpapers.forEach((image, index) => { image.src = wallpaperSources[index]; });
    outline.src = serialise(borderCopy);solid.src=serialise(solidCopy);
  }
  function prepareOutlineLayers(source,request,patternSources,fillSource,startSources) {
    const make=(asset,className)=>{
      const image=document.createElement('img');
      image.className=className;image.alt='';image.draggable=false;
      image.decoding='async';
      const ready=new Promise((resolve,reject)=>{
        image.addEventListener('load',resolve,{once:true});
        image.addEventListener('error',reject,{once:true});image.src=asset;
        if(image.complete&&image.naturalWidth>0)resolve();
        if(typeof image.decode==='function')image.decode().then(resolve,()=>{
          if(image.complete&&image.naturalWidth>0)resolve();
        });
      });
      return {image,ready};
    };
    let vectorSerial=0;
    const makeFrontVector=(asset,className)=>{
      // The viewport stays untransformed. Animate SVG geometry inside it so
      // Safari paints the original texture and contours at the current zoom.
      const ns='http://www.w3.org/2000/svg';
      const image=document.createElementNS(ns,'svg');
      image.setAttribute('class',`${className} main-logo-inline-vector`);
      image.setAttribute('width','100%');image.setAttribute('height','100%');
      image.setAttribute('aria-hidden','true');image.setAttribute('focusable','false');
      const pose=document.createElementNS(ns,'g'),art=asset.cloneNode(true);
      const ids=new Map(),prefix=`front-${request}-${++vectorSerial}-`;
      for(const node of art.querySelectorAll('[id]')){
        const id=node.id;ids.set(id,prefix+id);node.id=prefix+id;
      }
      for(const node of art.querySelectorAll('*')){
        for(const attribute of [...node.attributes]){
          const value=attribute.value.replace(/url\(#([^)]*)\)/g,(match,id)=>ids.has(id)?`url(#${ids.get(id)})`:match);
          if(value!==attribute.value)node.setAttribute(attribute.name,value);
        }
      }
      for(const texture of art.querySelectorAll('pattern image'))texture.setAttribute('href',wallpaperImage.src);
      const border=art.querySelector('.hero-paper-border');
      if(border){
        border.style.strokeWidth=`${startSources.strokeWidth}px`;
        for(const line of border.querySelectorAll('path,ellipse'))line.setAttribute('vector-effect','non-scaling-stroke');
      }
      pose.append(art);image.append(pose);frontVectorPoses.set(image,pose);
      return {image,ready:Promise.resolve()};
    };
    // Keep array indices aligned with the unchanged animation/ring stack,
    // while creating no contour, ornament or fill for the removed duplicate.
    const makeMain=(layer,asset,className)=>layer.depth===0?
      {image:null,ready:Promise.resolve()}:make(asset,className);
    const mainImages=layers.map(layer=>makeMain(layer,source,'main-logo-outline'));
    const bannerImages=bannerOutlineLayer?layers.map(layer=>makeMain(layer,source,'main-logo-outline')):[];
    const mainPatterns=layers.map((layer,index)=>makeMain(layer,patternSources[index],'main-logo-pattern'));
    const bannerPatterns=bannerOutlineLayer?layers.map((layer,index)=>makeMain(layer,patternSources[index],'main-logo-pattern')):[];
    const mainFills=layers.map(layer=>makeMain(layer,fillSource,'main-logo-fill'));
    const bannerFills=bannerOutlineLayer?layers.map(layer=>makeMain(layer,fillSource,'main-logo-fill')):[];
    const startImages=startInkLayer?[makeFrontVector(startSources.pattern,'main-logo-start-pattern'),makeFrontVector(startSources.outline,'main-logo-start-outline')]:[];
    const plane=(className,images)=>{
      const element=document.createElement('div');element.className=className;
      element.replaceChildren(...images.filter(Boolean));return element;
    };
    Promise.all([...mainImages,...bannerImages,...mainPatterns,...bannerPatterns,...mainFills,...bannerFills,...startImages].map(item=>item.ready)).then(()=>{
      if(request!==mainWallpaperRequest)return;
      mainOutlineImages=mainImages.map(item=>item.image);
      bannerOutlineImages=bannerImages.map(item=>item.image);
      mainPatternImages=mainPatterns.map(item=>item.image);bannerPatternImages=bannerPatterns.map(item=>item.image);
      mainFillImages=mainFills.map(item=>item.image);bannerFillImages=bannerFills.map(item=>item.image);
      startInkImages=startImages.map(item=>item.image);
      outlineLayer.replaceChildren(plane('main-logo-fill-plane',mainFillImages),plane('main-logo-pattern-plane',mainPatternImages),plane('main-logo-contour-plane',mainOutlineImages));
      outlineLayer.style.visibility='visible';
      if(bannerOutlineLayer){
        bannerOutlineLayer.replaceChildren(plane('main-logo-fill-plane',bannerFillImages),plane('main-logo-pattern-plane',bannerPatternImages),plane('main-logo-contour-plane',bannerOutlineImages));
        bannerOutlineLayer.style.visibility='visible';
      }
      if(startInkLayer){
        startInkLayer.replaceChildren(...startInkImages);
        startInkLayer.style.visibility='visible';
      }
      prepareTimecodeOcclusion(source,patternSources,fillSource,request);
      outlineReady=true;lastOutlinePaint=lastMainPaint=lastFeedPaint='';schedule();
    }).catch(()=>{mainWallpaperKey='';invalidate();});
  }
  function prepareTimecodeOcclusion(outlineSource,patternSources,fillSource,request){
    const image=(source,role)=>maskNode('image',{href:source,x:0,y:0,width:1,height:1,preserveAspectRatio:'none',class:`timecode-mask-${role}`});
    timecodeOcclusionLayers=layers.map((layer,index)=>{
      if(layer.depth===0||!(layer.opacity>0))return null;
      const pose=maskNode('g',{class:'timecode-mask-logo','data-depth':layer.depth});
      const pattern=image(patternSources[index],'pattern'),fill=image(fillSource,'fill'),outline=image(outlineSource,'outline');
      pose.append(fill,pattern,outline);
      return {pose,pattern,fill,outline,width:0,height:0};
    });
    const startUses=startInkImages.map((image,index)=>{
      const pose=frontVectorPoses.get(image);
      if(!pose)return null;
      pose.id=`${timecodeMaskId}-start-${request}-${index}`;
      return maskNode('use',{href:`#${pose.id}`,class:'timecode-mask-start'});
    }).filter(Boolean);
    timecodeMaskInk.replaceChildren(...timecodeOcclusionLayers.filter(Boolean).map(item=>item.pose),...startUses);
    lastTimecodeOcclusionPaint='';
  }
  function paintTimecodeOcclusion(scene){
    if(!outlineReady||!scene||lastTimecodeOcclusionPaint===lastMainPaint)return;
    lastTimecodeOcclusionPaint=lastMainPaint;
    layers.forEach((layer,index)=>{
      const mask=timecodeOcclusionLayers[index];if(!mask)return;
      const w=scene.w*layer.scale,h=scene.h*layer.scale;
      const phase=(layer.scrollAngle+layer.idleAngle)%TAU,c=Math.cos(phase),s=Math.sin(phase);
      const x=scene.centerX-c*w/2+s*h/2,y=scene.centerY-s*w/2-c*h/2;
      mask.pose.setAttribute('transform',`matrix(${c} ${s} ${-s} ${c} ${x} ${y})`);
      if(mask.width!==w||mask.height!==h){
        for(const node of [mask.pattern,mask.fill,mask.outline]){
          node.setAttribute('width',w);node.setAttribute('height',h);
        }
        mask.width=w;mask.height=h;
      }
      // Pale logo ink still sits in front of the rings. Use its painted
      // coverage, not its colour opacity, to hide dots beneath each surface.
      mask.pattern.setAttribute('opacity',scene.patternVisibility);
      mask.fill.setAttribute('opacity',scene.fillVisibility);
    });
  }
  function paintOutlineLayers(scene) {
    if(!outlineReady||!scene||lastOutlinePaint===lastMainPaint)return;
    lastOutlinePaint=lastMainPaint;
    const place=(image,w,h,cx,cy,angle,opacity)=>{
      if(!image)return;
      const phase=angle%TAU,c=Math.cos(phase),s=Math.sin(phase);
      const x=cx-c*w/2+s*h/2,y=cy-s*w/2-c*h/2;
      const vectorPose=frontVectorPoses.get(image);
      if(vectorPose){
        vectorPose.setAttribute('transform',`matrix(${c*w/922} ${s*w/922} ${-s*h/1368} ${c*h/1368} ${x} ${y})`);
        image.style.opacity=String(opacity);
        return;
      }
      if(image.style.width!==`${w}px`)image.style.width=`${w}px`;
      if(image.style.height!==`${h}px`)image.style.height=`${h}px`;
      image.style.transform=`matrix(${c},${s},${-s},${c},${x},${y})`;
      image.style.opacity=String(opacity);
    };
    layers.forEach((layer,index)=>{
      const w=scene.w*layer.scale,h=scene.h*layer.scale;
      const angle=layer.scrollAngle+layer.idleAngle;
      const opacity=mainLayerOpacity(layer,scene.patternVisibility,scene.fillVisibility);
      for(const image of [mainOutlineImages[index],bannerOutlineImages[index]]){
        place(image,w,h,scene.centerX,scene.centerY,angle,opacity);
      }
      for(const image of [mainFillImages[index],bannerFillImages[index]]){
        place(image,w,h,scene.centerX,scene.centerY,angle,opacity*scene.fillVisibility);
      }
      for(const image of [mainPatternImages[index],bannerPatternImages[index]]){
        place(image,w,h,scene.centerX,scene.centerY,angle,opacity*scene.patternVisibility);
      }
    });
    if(scene.openingInk&&startInkImages.length===2){
      const opening=scene.openingInk;
      for(const image of startInkImages)place(image,opening.w,opening.h,opening.centerX,opening.centerY,opening.angle,1);
      root.classList.add('start-ink-overlay-ready');
    }
  }
  function cacheSpriteChoices() {
    if (!sprites.length || !mainBox) return;
    const scale = Math.min(mainBox.width / 922, mainBox.height / 1368) * openingScaleFactor;
    const ringGeometry = openingLogo?.querySelector('.hero-strobe-ring');
    const originalRingWidth = Number(ringGeometry?.getAttribute('width')) || 0;
    const logoRadius = Number(ringGeometry?.getAttribute('data-logo-radius')) || 0;
    const logoExtent = Number(ringGeometry?.getAttribute('data-logo-extent')) || 0;
    const largestLogoScale = Math.max(...layers.map(layer => layer.scale));
    const innermostRingScale = Math.min(...layers.map(layer => layer.scale * layer.ringScale));
    // Enlarge the complete ring stack uniformly. Its innermost point edge sits
    // outside the largest logo's rotation envelope, with 1/64 logo-size clearance.
    // Keep the existing local ring fits, shared motion and logo sizes intact.
    const requiredInnerRadius = (logoRadius + logoExtent / 64) * largestLogoScale;
    const ringEnlargement = matchMedia('(orientation: landscape)').matches ? 2 : 1;
    mainRingWidth = Math.max(originalRingWidth,
      requiredInnerRadius * 1280 / (ringInnerRadius * innermostRingScale)) * ringEnlargement;
    if(fitInnerTimecodeRings(mainRingWidth*scale)){
      gpu?.resetRingGeometry();bannerGpu?.resetRingGeometry();
      lastMainPaint=lastFeedPaint='';
    }
    for (const [index, layer] of layers.entries()) {
      layer.sprite=mainSprites[index];layer.borderSprite=mainBorderSprites[index];layer.solidSprite=mainSolidSprites[0];
    }
    // GPU point buffers need no CPU paths. The Canvas fallback reuses exact
    // per-row paths, without compositing enormous transparent ring images.
    if (!gpu || !bannerGpu) cacheInnerRingPaths();
    logos.dataset.innerRingCount=String(innerRings.length);
    logos.dataset.outerRingCount=String(outerRings.length);
    logos.dataset.innerRowCount=String(innerRings.length*ringRows.length);
    logos.dataset.additionalInnerRowCount=String((innerRings.length-7)*ringRows.length);
    logos.dataset.additionalInwardRingCount=String(innerRings.length-11);
    logos.dataset.smallestRingDiameter=String(smallestTimecodeDiameter);
    logos.dataset.totalRingCount=String(ringBands.length);
    for (const mark of rain) mark.sprite = spriteFor(mark.width * bgRatio);
  }
  function easeLogoProgress(target, time, reset) {
    if (reset || logoProgress === undefined || reduced.matches) {
      logoProgress = target;
    } else {
      // Time-based damping fills the gaps between touch-scroll events. Only
      // the eight-logo drawing is eased; document scrolling and masks stay native.
      const dt = lastLogoTime !== undefined ? Math.max(0, Math.min(64, time - lastLogoTime)) : 1000 / 60;
      const previousAngle = (.5-.5*Math.cos(Math.PI*logoProgress))*Math.PI*16;
      logoProgress += (target - logoProgress) * (1 - Math.exp(-dt / 42));
      const nextAngle = (.5-.5*Math.cos(Math.PI*logoProgress))*Math.PI*16;
      // A large wheel/keyboard impulse must not skip multiple turns in one
      // frame. Follow the same eight-turn path, catching up continuously.
      const maxStep = TAU*2*dt/1000;
      if (Math.abs(nextAngle-previousAngle)>maxStep) {
        const angle=previousAngle+Math.sign(nextAngle-previousAngle)*maxStep;
        logoProgress=Math.acos(Math.max(-1,Math.min(1,1-angle/(Math.PI*8))))/Math.PI;
      }
    }
    lastLogoTime = time;
    logoAnimating = Math.abs(target - logoProgress) > .000001;
    if (!logoAnimating) logoProgress = target;
    return logoProgress;
  }
  let visualLogoScroll, visualLogoTime, visualLogoMoving = false;
  function easeLogoScroll(target, time) {
    const dt = visualLogoTime === undefined ? 0 : Math.max(0, Math.min(64,time-visualLogoTime));
    visualLogoTime = time;
    if (visualLogoScroll === undefined || reduced.matches) visualLogoScroll = target;
    else {
      const step=(target-visualLogoScroll)*(1-Math.exp(-dt/42));
      const limit=Math.max(1,openingViewport?.height || innerHeight)*dt/180;
      visualLogoScroll += Math.max(-limit,Math.min(limit,step));
    }
    visualLogoMoving = Math.abs(target-visualLogoScroll) > .01;
    if (!visualLogoMoving) visualLogoScroll = target;
    return visualLogoScroll;
  }
  function scrollFanTiming(upwardBlend) {
    // The descent stays at the wallpaper-fade endpoint timing through the
    // footer. On ascent the same temporal profile takes exactly twice as long.
    const scale=1+upwardBlend;
    return {blend:0,delay:initialScrollFanTiming.delay*scale,
      response:initialScrollFanTiming.response*scale,
      catchUp:initialScrollFanTiming.catchUp*scale};
  }
  const scrollRingAngle = progress => (.5 - .5 * Math.cos(Math.PI * progress)) * Math.PI * 16;
  const scrollRingDistance = () => Math.max(1, pageHeight - (openingViewport?.height || innerHeight));
  const scrollRingProgress = scroll => scroll >= pageHeight - innerHeight - 1
    ? 1 : Math.min(1, scroll / scrollRingDistance());
  function createRingScrollMapping() {
    const distance = scrollRingDistance();
    const bottom = pageHeight - innerHeight - 1;
    return {
      angleAtScroll: scroll => scrollRingAngle(scroll >= bottom ? 1 : Math.min(1, scroll / distance)),
      scrollAtAngle: angle => distance *
        Math.acos(Math.max(-1, Math.min(1, 1 - angle / (8 * Math.PI)))) / Math.PI
    };
  }
  function updateScrollRotations(progress,time,reset,inputScroll) {
    const angle=scrollRingAngle(progress);
    const dt=scrollRotationFrameTime===undefined?0:Math.max(0,Math.min(64,time-scrollRotationFrameTime));
    scrollRotationFrameTime=time;
    if(reset || reduced.matches || !scrollRotationHistory.length){
      scrollRotationHistory.length=0;
      scrollRotationHistory.push({time:time-scrollRotationMaxDelay-64,angle},{time,angle});
      scrollRotationStart=0;scrollLastInputTime=time;scrollInput=inputScroll;
      scrollFanDirection=0;scrollFanBlend=0;
      scrollStackBlend=1;scrollRotationPending=false;
      layers.forEach(layer=>{
        layer.scrollAngle=layer.scrollTarget=layer.scrollDelayedAngle=angle;
        layer.scrollSampleTime=time-layer.depth*initialScrollFanTiming.delay;
      });
      return;
    }
    if(Math.abs(inputScroll-scrollInput)>.01){
      scrollFanDirection=inputScroll<scrollInput?1:0;
      scrollInput=inputScroll;scrollLastInputTime=time;
    }
    const last=scrollRotationHistory[scrollRotationHistory.length-1];
    if(time>last.time)scrollRotationHistory.push({time,angle});
    else last.angle=angle;
    const cutoff=time-scrollRotationMaxDelay-64;
    while(scrollRotationStart+1<scrollRotationHistory.length &&
      scrollRotationHistory[scrollRotationStart+1].time<cutoff)scrollRotationStart++;
    if(scrollRotationStart>512){
      scrollRotationHistory.splice(0,scrollRotationStart);scrollRotationStart=0;
    }
    // Use one continuous delayed follower during movement AND after release.
    // There is no stop detector, new easing phase or extra wait on release.
    let cursor=scrollRotationStart;
    // Change direction over 120 ms without a discontinuous angular jump.
    // This blend has an exact endpoint, unlike exponential damping.
    const fanStep=dt/120;
    const fanTarget=inputScroll>=mainPatternFadeEnd?scrollFanDirection:0;
    scrollFanBlend+=Math.max(-fanStep,Math.min(fanStep,fanTarget-scrollFanBlend));
    const fan=scrollFanTiming(smoothEnd(scrollFanBlend));
    const response=1-Math.exp(-dt/fan.response);
    const catchUp=1-Math.exp(-dt/fan.catchUp);
    const activeMaxDelay=scrollRotationMaxDepth*fan.delay;
    const settleTolerance = .1 / Math.max(1, rainWidth, rainHeight);
    let unsettled=time-scrollLastInputTime<activeMaxDelay || logoAnimating;
    for(const layer of scrollRotationOrder){
      // Expanding the fan may increase its delay. Freeze a sample briefly
      // rather than moving backwards through the history of a forward scroll.
      const delayed=Math.max(layer.scrollSampleTime ?? -Infinity,time-layer.depth*fan.delay);
      layer.scrollSampleTime=delayed;
      while(cursor+1<scrollRotationHistory.length &&
        scrollRotationHistory[cursor+1].time<=delayed)cursor++;
      const from=scrollRotationHistory[cursor];
      const to=scrollRotationHistory[Math.min(cursor+1,scrollRotationHistory.length-1)];
      const blend=to.time===from.time?0:Math.max(0,Math.min(1,(delayed-from.time)/(to.time-from.time)));
      const delayedAngle=from.angle+(to.angle-from.angle)*blend;
      const speed=layer.speed+(1-layer.speed)*fan.blend;
      layer.scrollTarget+=(delayedAngle-layer.scrollDelayedAngle)*speed;
      layer.scrollDelayedAngle=delayedAngle;
      // Keep scroll phases unwrapped. Choosing a shortest-angle branch here
      // reverses a follower abruptly whenever its lag crosses half a turn.
      layer.scrollTarget+=(delayedAngle-layer.scrollTarget)*catchUp;
      layer.scrollAngle=layer.depth===0?angle:
        layer.scrollAngle+(layer.scrollTarget-layer.scrollAngle)*response;
      if(Math.abs(angle-layer.scrollAngle)>settleTolerance ||
        Math.abs(angle-layer.scrollTarget)>settleTolerance)unsettled=true;
    }
    if(!unsettled)layers.forEach(layer=>layer.scrollAngle=layer.scrollTarget=angle);
    scrollRotationPending=unsettled;
  }
  const schedule = () => {
    if (!raf && !document.hidden) raf = requestAnimationFrame(render);
  };
  const invalidate = () => { layoutDirty = true; viewportDirty = true; schedule(); };
  window.EightEightEffects = {
    openingLogoScale,
    createRingScrollMapping,
    subscribe(callbacks) { subscribers.push(callbacks); invalidate(); },
    // Navigation advances first, then all canvases and lights use the same
    // resulting scroll position in this frame (no second animation clock).
    addFrameDriver(callback) {
      frameDrivers.add(callback);schedule();
      return () => {
        frameDrivers.delete(callback);
        if (!frameDrivers.size && wallpaperRefreshPending) {
          wallpaperRefreshPending = false;
          invalidate();
        }
      };
    },
    invalidate,
    schedule,
    requestPaint() { lastSubscriberState = ''; schedule(); },
    scrollPosition
  };
  function resizeSurface(canvas, context, width, height, ratio) {
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      lastBackgroundPaint = '';
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'low';
    }
  }
  function syncOpeningViewport(width, height) {
    const probe = rainViewport.getBoundingClientRect();
    const viewportWidth = probe.width || width;
    const viewportHeight = probe.height || height;
    if (!(width > 0) || !(viewportHeight > 0)) return false;
    const widthChanged = openingViewport && openingViewport.width !== width;
    const landscape = matchMedia('(orientation: landscape)').matches;
    const orientationChanged = openingViewport && openingViewport.landscape !== landscape;
    // Let an embedded browser finish its initial layout before the first
    // gesture. After that, height-only toolbar/zoom resizes keep logo sizes fixed.
    if (widthChanged || orientationChanged) openingViewportLocked = false;
    const canResizeHeight = !touchViewport.matches || !openingViewportLocked;
    if (openingViewport && !widthChanged && !orientationChanged &&
        (!canResizeHeight || openingViewport.height === viewportHeight)) return false;
    const referenceWidth = landscape ? 896 : 393;
    const referenceHeight = landscape ? 414 : 852;
    const layoutScale = Math.min(viewportWidth / referenceWidth, viewportHeight / referenceHeight);
    openingViewport = {width, viewportWidth, height: viewportHeight, landscape, layoutScale};
    root.dataset.layoutMode = landscape ? 'landscape' : 'portrait';
    root.style.setProperty('--layout-scale', layoutScale);
    root.style.setProperty('--layout-unit', `${layoutScale}px`);
    root.style.setProperty('--wallpaper-tile-size', `${220 * layoutScale}px`);
    root.style.setProperty('--opening-viewport-height', `${referenceHeight * layoutScale}px`);
    return true;
  }
  function rainReferenceWidth(width, height) {
    // Always use the existing landscape sizing, even on a portrait viewport.
    // This reference is independent of the foreground/main-logo enlargement.
    const longSide = openingViewport?.landscape ? 896 : 852;
    const shortSide = openingViewport?.landscape ? 414 : 393;
    const header = longSide <= 560 ? 90.44 : longSide <= 900 ? 104 : 120;
    const boxWidth = longSide <= 560 ? Math.min(.72 * longSide, 460) : Math.min(.52 * longSide, 560);
    const inset = Math.max(56, Math.min(96, .08 * shortSide));
    const boxHeight = Math.max(0, Math.min(820, shortSide - header - inset));
    return Math.min(boxWidth, boxHeight * 922 / 1368) * 1.15 * (openingViewport?.layoutScale || 1);
  }
  function measure(width, height) {
    // Pin the CSS and canvas geometry to the same viewport before measuring.
    if (syncOpeningViewport(width, height)) layoutDirty = true;
    const nextBgRatio = Math.min(devicePixelRatio || 1, 1.25);
    const nextInkRatio = Math.min(devicePixelRatio || 1, gpu ? 3 : 1.5);
    if (bgRatio !== nextBgRatio || inkRatio !== nextInkRatio) layoutDirty = true;
    // All layout reads happen before the scroll frame's paints.
    pageHeight = Math.max(scrollHeight(), height);
    if (documentSurfaceLayer) documentSurfaceLayer.style.height = `${pageHeight}px`;
    surfaceHeight = Math.ceil(Math.max(height, root.clientHeight,
      surfaceViewport.getBoundingClientRect().height,
      (window.visualViewport?.height || 0) + (window.visualViewport?.offsetTop || 0)));
    const header = document.querySelector('.topbar');
    const headerBottom = header?.getBoundingClientRect().bottom || 0;
    // Keep logo sizes pinned, but centre their shared axis in the actual
    // visible area below the banner as mobile browser controls expand/retract.
    // Pinch zoom retains the layout centre rather than following zoom panning.
    const visual = window.visualViewport;
    const useVisual = visual && Math.abs((visual.scale || 1)-1)<.01 && visual.height>0;
    const visibleTop = useVisual ? visual.offsetTop : 0;
    const visibleBottom = useVisual ? visibleTop+visual.height : height;
    const contentTop = Math.min(visibleBottom,Math.max(visibleTop,headerBottom));
    if (main) {
      const box = main.getBoundingClientRect();
      mainBox = {width: box.width, height: box.height,
        left: (width - box.width) / 2,
        top: (contentTop + visibleBottom - box.height) / 2};
    }
    const about=document.querySelector('#about');
    if(about && header){
      // Screenshot endpoint: About's top edge just beneath the banner.
      const gap=Math.max(16,Math.min(24,width*40/706));
      mainPatternFadeEnd=Math.max(1,about.getBoundingClientRect().top+
        scrollPosition()-header.getBoundingClientRect().bottom-gap);
    }
    const services=document.querySelector('#services');
    const concept=services?.querySelector('h2.subheading');
    if(services && concept && header){
      const gap=Math.max(16,Math.min(24,width*40/706));
      const offset=scrollPosition()-header.getBoundingClientRect().bottom-gap;
      mainFillStart=Math.max(mainPatternFadeEnd,services.getBoundingClientRect().top+offset);
      // Second screenshot: Concept Architecture begins 70 image pixels
      // beneath the banner, scaled to the current CSS viewport width.
      const conceptGap=Math.max(28,Math.min(48,width*70/706));
      mainFillEnd=Math.max(mainFillStart+1,concept.getBoundingClientRect().top+
        scrollPosition()-header.getBoundingClientRect().bottom-conceptGap);
    }
    if (layoutDirty) subscribers.forEach(item => item.measure?.());
    if (openingLogo) {
      // Measure the unrotated layout container, never a rotating SVG's bounds.
      const box = openingStage.getBoundingClientRect();
      openingScaleFactor = openingMainScaleFactor();
      openingCenter = {x: box.left + box.width / 2,
        y: box.top + scrollPosition() + box.height / 2};
    }
    bgRatio = nextBgRatio;
    inkRatio = nextInkRatio;
    resizeTimecodeMask(width,surfaceHeight);
    // Toolbar/visual-viewport motion only changes the canvas centre and crop.
    // Reuse logo/ring textures and leave hidden SVG geometry untouched.
    if (layoutDirty) {
      cacheMainWallpaperSprites();
      cacheSpriteChoices();
    }
    if ((feed || bannerGpu) && bannerMask) {
      feedHeight = Math.max(0, Math.min(height, bannerMask.getBoundingClientRect().height));
      if (bannerGpu) bannerGpu.resize(width,feedHeight,inkRatio);
      else resizeSurface(bannerFeed, feed, width, feedHeight, inkRatio);
    }
    if (!bg || (!ink && !gpu) || !mainBox) return;
    resizeSurface(background, bg, width, surfaceHeight, bgRatio);
    if (gpu) gpu.resize(width, surfaceHeight, inkRatio);
    else resizeSurface(logos, ink, width, surfaceHeight, inkRatio);
    background.style.width = logos.style.width = outlineLayer.style.width = `${width}px`;
    background.style.height = logos.style.height = outlineLayer.style.height = `${surfaceHeight}px`;
    if(startInkLayer){startInkLayer.style.width=`${width}px`;startInkLayer.style.height=`${surfaceHeight}px`;}
    // Rain uses the same pinned viewport, with the landscape size reference.
    const rainSizeWidth = rainReferenceWidth(openingViewport.viewportWidth, openingViewport.height);
    const portrait = matchMedia('(orientation: portrait)').matches;
    const key = `${width}:${Math.round(pageHeight)}:${portrait}:${rainSizeWidth.toFixed(1)}`;
    if (key === sceneKey) { rainWidth=width;rainHeight=height; return; }
    sceneKey = key;
    // Match the 282 visible marks of the 1600 × 900 reference in every mode.
    // Keep their random phases and relative positions through layout changes.
    const oldWidth = rainWidth, oldMaxWidth = rainMaxWidth;
    rainWidth=width;rainHeight=height;rainMaxWidth=rainSizeWidth;
    const poolSize=282;
    if (rain.length) {
      for (const mark of rain) {
        const factor = oldMaxWidth > 0 ? rainMaxWidth / oldMaxWidth : 1;
        mark.x = (mark.x + mark.width / 2) / Math.max(1, oldWidth) * width - mark.width * factor / 2;
        mark.width *= factor; mark.height *= factor;
      }
    } else {
      rain=Array.from({length:poolSize},()=>spawnRain(true));
    }
    lastRainTime=undefined;
    background.dataset.logoCount = String(poolSize);
    cacheSpriteChoices();
  }
  function spawnRain(initial=false) {
    const width=rainMaxWidth*(.004+.216*Math.random()**2.6);
    // Half the previous speed for every mark: fastest traversal 4 s, slowest 16 s.
    // In scroll mode these durations represent viewport distances, not a clock.
    const duration=4+12*Math.random();
    return {x:Math.random()*rainWidth-width/2,width,height:width*1368/922,
      opacity:(.08+Math.random()*.24)*.2206456,duration,
      progress:initial?Math.random():0,sprite:spriteFor(width*bgRatio)};
  }
  function advanceRain(time,width,height,scroll) {
    if (rainScrollOrigin === null && scroll > .5 && !startScrollReturn)
      anchorRainToScroll(0);
    if(reduced.matches){lastRainTime=undefined;return;}
    if (rainScrollOrigin !== null) {
      const travel=(scroll-rainScrollOrigin)/rainScrollUnit;
      // A pure position function: no respawning, accumulated delta, or elapsed
      // time. Returning to a scroll position restores the exact same scene.
      for (const mark of rain) {
        const phase=(mark.scrollPhase ?? mark.progress)+travel/mark.duration;
        mark.progress=((phase%1)+1)%1;
      }
      rainTime=travel;
      lastRainTime=undefined;
      return;
    }
    const dt=lastRainTime===undefined?0:Math.min(.1,Math.max(0,(time-lastRainTime)/1000));
    lastRainTime=time;
    rainTime+=dt;
    for(let i=0;i<rain.length;i++) {
      const mark=rain[i];mark.progress+=dt/mark.duration;
      if(mark.progress>=1)rain[i]=spawnRain();
    }
  }
  function field(width, height, scroll) {
    // Browser-toolbar height changes must not rotate otherwise stationary logos.
    const progress = scrollRingProgress(scroll);
    const motion = reduced.matches ? 0 : progress;
    const travel = reduced.matches ? 0 : scroll / Math.max(1, height);
    return {width, height, scroll, progress, travel,
      motionScroll: reduced.matches ? 0 : scroll, motionProgress: motion};
  }
  function paintCanvas(state, easedProgress, time, resetMotion) {
    if (!bg || (!ink && !gpu) || !mainBox || !sprites.length || !mainSprites.length ||
        !mainBorderSprites.length) return;
    const {width, height} = state;
    const backgroundKey = `${sceneKey}:${width}:${height}:${surfaceHeight}:${rainTime}`;
    if (backgroundKey !== lastBackgroundPaint) {
      bg.clearRect(0, 0, width, surfaceHeight);
      const count=String(drawRain(bg,width,surfaceHeight));
      if (background.dataset.visibleLogos !== count) background.dataset.visibleLogos = count;
      lastBackgroundPaint = backgroundKey;
    }
    const sceneScroll = easeLogoScroll(state.scroll,time);
    const patternVisibility=mainPatternVisibility(sceneScroll);
    const fillVisibility=mainFillVisibility(sceneScroll);
    const center = commonLogoCenter(patternVisibility);
    const {x:centerX, y:centerY} = center;
    const mainPaintKey=`${sceneKey}:${width}:${height}:${surfaceHeight}:${openingScaleFactor}:${mainRingWidth}:${centerX}:${centerY}:${easedProgress}:${scrollStackBlend}:${patternVisibility}:${fillVisibility}:${heroIdleAngle}:${state.scroll}:${layers.map(layer=>`${layer.scrollAngle}:${layer.idleAngle}:${layer.idleVisibility}:${layer.ringIdleAngle}:${layer.ringIdleVisibility}:${layer.ringStrobeSteps}`).join(',')}`;
    if(mainPaintKey===lastMainPaint)return;
    lastMainPaint=mainPaintKey;
    // Eight unlit logos share one canvas; native document scrolling is untouched.
    const scale = Math.min(mainBox.width / 922, mainBox.height / 1368) * openingScaleFactor;
    const w = 922 * scale;
    const h = 1368 * scale;
    const ringDiameter = mainRingWidth * scale;
    window.EightEightEffects.logoFrame = {
      rotation: (layers[layers.length-1]?.scrollAngle || 0) + (layers[layers.length-1]?.idleAngle || 0),
      x: centerX, y: centerY,
      ringRotations: layers.map(layer => layer.scrollAngle + (layer.ringIdleAngle ?? layer.idleAngle))
    };
    // Start-logo geometry follows its native document position. Its pigment
    // is painted directly, just like the banner's ornament and border.
    const openingInk=openingLogo && openingCenter ? {
      centerX:openingCenter.x,centerY:openingCenter.y-state.scroll,
      w:w*frontRingLayer.scale,h:h*frontRingLayer.scale,angle:heroIdleAngle,
      sprite:frontRingLayer.sprite,borderSprite:frontRingLayer.borderSprite
    } : null;
    lastLogoScene={centerX,centerY,w,h,scale,ringDiameter,patternVisibility,fillVisibility,openingInk,
      patternsInOverlay:true,outlinesInOverlay:true};
    if (gpu) {
      const ringOpacity = 1;
      let painted = false;
      try {
        painted = gpu.draw(lastLogoScene, layers, ringPaintOrder,
          mainLayerOpacity, ringOpacity, {rows: ringRows, inner: ringInnerRadius, outer: ringOuterRadius});
      } catch { /* The prepared 2D renderer remains available on every device. */ }
      if (!painted) fallbackToCanvas();
    }
    if (!gpu) {
      ink.clearRect(0, 0, width, surfaceHeight);
      drawLogoLayers(ink,lastLogoScene,width,surfaceHeight);
    }
    if (!root.classList.contains('canvas-logos-ready')) {
      root.classList.add('logo-rain-ready', 'canvas-logos-ready');
    }
  }
  function drawLogoLayers(context,scene,width,surfaceHeight) {
    const {centerX,centerY,w,h,scale,ringDiameter,patternVisibility,fillVisibility}=scene;
    drawTimecodeRings(context,scene,width,surfaceHeight,ringPaintOrder);
    // Draw only the transparent ornament and its outline above the rings.
    // Every wallpaper gap stays alpha-zero throughout both scroll phases.
    if(scene.patternsInOverlay&&scene.outlinesInOverlay)return;
    const wallpaperVisibility=patternVisibility;
    context.save();context.globalCompositeOperation='multiply';
    for (const layer of layers) {
      context.save();
      context.translate(centerX, centerY);
      context.rotate(layer.scrollAngle + layer.idleAngle);
      context.scale(layer.scale, layer.scale);
      const opacity=mainLayerOpacity(layer,patternVisibility,fillVisibility);
      if(!scene.patternsInOverlay&&wallpaperVisibility>0){
        context.globalAlpha=opacity*wallpaperVisibility;
        context.drawImage(layer.sprite,-w/2,-h/2,w,h);
      }
      if(!scene.patternsInOverlay&&fillVisibility>0&&layer.solidSprite){
        context.globalAlpha=opacity*fillVisibility;
        context.drawImage(layer.solidSprite,-w/2,-h/2,w,h);
      }
      if(!scene.outlinesInOverlay){
        context.globalAlpha=opacity;
        context.drawImage(layer.borderSprite,-w/2,-h/2,w,h);
      }
      context.restore();
    }
    context.restore();
  }
  function drawTimecodeRings(context,scene,width,surfaceHeight,rings) {
    const {centerX,centerY,ringDiameter,patternVisibility,fillVisibility}=scene;
    // Preserve the requested 100% × .952^n opacity exactly. Wallpaper alpha
    // independently controls foreground occlusion during the scroll fade.
    const visibility = 1;
    context.fillStyle='#c2b594';
    for (const group of rings) {
      if (!group.rowPaths || !(ringDiameter>0)) continue;
      context.save();
      context.translate(centerX,centerY);
      context.scale(ringDiameter,ringDiameter);
      const basis=context.getTransform();
      for(const row of group.rowPaths){
        if(!ringIntersectsViewport(centerX,centerY,(row.radius-row.dot)*ringDiameter,
          (row.radius+row.dot)*ringDiameter,width,surfaceHeight))continue;
        const angle=timecodeRowAngle(group.source,row.pitch),c=Math.cos(angle),s=Math.sin(angle);
        // Absolute transforms keep every row on the exact same fixed axis;
        // no row-to-row rotation or translation errors can accumulate.
        context.setTransform(basis.a*c+basis.c*s,basis.b*c+basis.d*s,
          basis.c*c-basis.a*s,basis.d*c-basis.b*s,basis.e,basis.f);
        context.globalAlpha=visibility*row.opacity;
        if(row.path)context.fill(row.path);
        else{
          context.beginPath();
          for(let i=0;i<row.points.length;i+=2){
            context.moveTo(row.points[i]+row.dot,row.points[i+1]);
            context.arc(row.points[i],row.points[i+1],row.dot,0,TAU);
          }
          context.fill();
        }
      }
      context.restore();
    }
  }

  function drawRain(context,width,clipHeight) {
    let visible=0;
    for (const mark of rain) {
      const top=-mark.height+mark.progress*(surfaceHeight+mark.height);
      if(top+mark.height<0 || top>clipHeight || mark.x+mark.width<0 || mark.x>width || !mark.sprite)continue;
      context.globalAlpha=mark.opacity;
      context.drawImage(mark.sprite,mark.x,top,mark.width,mark.height);
      visible++;
    }
    context.globalAlpha=1;
    return visible;
  }
  function commonLogoCenter(patternVisibility) {
    const x = mainBox.left + mainBox.width / 2;
    const y = mainBox.top + mainBox.height / 2;
    // Only the opening wallpaper fade moves the common pivot from the start
    // emblem to the visible content centre. There is no later page-long drift.
    return {x: x+((openingCenter?.x ?? x)-x)*patternVisibility,
      y: y+((openingCenter?.y ?? y)-y)*patternVisibility};
  }
  function ringIntersectsViewport(x,y,innerRadius,outerRadius,width,height) {
    // A large ring may surround the entire viewport without a single visible
    // dot. Avoid compositing its transparent square, while keeping edge AA.
    const nearX=Math.max(0,-x,x-width),nearY=Math.max(0,-y,y-height);
    const farX=Math.max(Math.abs(x),Math.abs(width-x));
    const farY=Math.max(Math.abs(y),Math.abs(height-y));
    return nearX*nearX+nearY*nearY<=(outerRadius+1)**2 &&
      farX*farX+farY*farY>=Math.max(0,innerRadius-1)**2;
  }
  // Render the same scene into the shallow banner crop. Copying a changing
  // full-size canvas into a second canvas forces expensive rendering flushes.
  // Both crops share every position, angle, texture and the same frame clock.
  function paintBannerFeed(width,height) {
    if((!feed && !bannerGpu) || !lastLogoScene || !feedHeight || !width || !height)return;
    const feedKey=`${lastBackgroundPaint}:${lastMainPaint}:${width}:${height}:${feedHeight}`;
    if(feedKey===lastFeedPaint)return;
    lastFeedPaint=feedKey;
    if (bannerGpu) {
      const scene = {...lastLogoScene,patternsInOverlay:true,outlinesInOverlay:true};
      const opacity = 1;
      let painted = false;
      try {
        painted = bannerGpu.draw(scene,layers,ringPaintOrder,
          mainLayerOpacity,opacity,{rows:ringRows,inner:ringInnerRadius,outer:ringOuterRadius},
          {marks:rain,surfaceHeight});
      } catch { /* The same scene remains available through Canvas. */ }
      if (painted) return;
      fallbackBannerToCanvas();
    }
    feed.clearRect(0,0,width,feedHeight);
    drawLogoLayers(feed,{...lastLogoScene,patternsInOverlay:true,outlinesInOverlay:true},width,feedHeight);
    // Add the separate background after ring masking, so the logo rain itself
    // remains visible through the translucent foreground just as before.
    feed.save();
    feed.globalCompositeOperation='destination-over';
    drawRain(feed,width,feedHeight);
    feed.restore();
  }
  let pausedAt = null, pausedDuration = 0;
  function render(time = performance.now()) {
    raf = 0;
    if (document.hidden) return;
    time -= pausedDuration;
    const controlledScroll=frameDrivers.size>0;
    // Explicit menu navigation remains available during a partial return.
    if (controlledScroll && startScrollReturn) releaseStartScrollToNavigation();
    const geometryDirty = layoutDirty || viewportDirty;
    // Do not force layout after the viewport-following canvas transform write.
    const width = geometryDirty || !lastWidth ? root.clientWidth : lastWidth;
    const height = geometryDirty || !lastHeight ? innerHeight : lastHeight;
    const resetMotion = !lastWidth;
    if (geometryDirty) {
      measure(width, height);
      layoutDirty = viewportDirty = false;
      lastWidth = width;
      lastHeight = height;
    }
    for (const driver of [...frameDrivers]) driver(time);
    captureNativeStartScroll();
    syncSurfacePosition(scrollPosition());
    const state = field(width, height, Math.max(0, scrollPosition()));
    const easedProgress = easeLogoProgress(state.motionProgress, time, resetMotion || controlledScroll);
    updateScrollRotations(easedProgress,time,resetMotion,state.scroll);
    updateIdleRotation(time,state.scroll);
    advanceRain(time,width,height,state.scroll);
    paintCanvas(state, easedProgress, time, resetMotion);
    paintOutlineLayers(lastLogoScene);
    paintTimecodeOcclusion(lastLogoScene);
    paintBannerFeed(width, height);
    if (startScrollReturn?.progress === 1) finishStartScrollReturn(time);
    syncScrollInterception();
    const subscriberState = `${width}:${height}:${state.scroll}:${state.progress}:${state.motionProgress}`;
    if (geometryDirty || subscriberState !== lastSubscriberState) {
      subscribers.forEach(item => item.paint?.(state));
      lastSubscriberState = subscriberState;
    }
    if (startScrollReturn || (!reduced.matches && (state.scroll <= .5 || heroSpeed > 0)) || handoffActive || frameDrivers.size || logoAnimating || visualLogoMoving || scrollRotationPending || (!reduced.matches && rainScrollOrigin === null && rain.length && sprites.length)) schedule();
  }
  image.addEventListener('load', () => {
    const prepared = [...new Set([8, 16, 32, 64, 128, 256, 384, 512, 768, Math.min(1536, image.naturalWidth || 922)])].sort((a, b) => a - b).map(width => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round(width * 1368 / 922);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    });
    Promise.all(prepared.map(immutableSprite)).then(items => { sprites = items; invalidate(); });
  }, {once: true});
  wallpaperImage.addEventListener('load',()=>{
    const canvas=document.createElement('canvas');
    canvas.width=wallpaperImage.naturalWidth;canvas.height=wallpaperImage.naturalHeight;
    canvas.getContext('2d').drawImage(wallpaperImage,0,0);
    wallpaperData=canvas.toDataURL('image/png');
    invalidate();
  },{once:true});
  wallpaperImage.src='wallpaper-ornament-mask-v45.png';
  image.src = 'eight-and-eight-logo-dark-v18.png';
  window.addEventListener('scroll', schedule, {passive: true});
  const editingScrollTarget = target => target?.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '');
  function onWheel(event) {
    if (event.ctrlKey || editingScrollTarget(event.target)) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    consumeStartScroll(event.deltaY * unit, event);
  }
  window.addEventListener('touchstart', event => {
    touchScrollY = event.touches.length === 1 ? event.touches[0].clientY : null;
    touchScrollConsumed = false;
  }, {passive: true, capture: true});
  function onTouchMove(event) {
    if (event.touches.length !== 1 || editingScrollTarget(event.target)) {
      touchScrollY = null; return;
    }
    const y = event.touches[0].clientY;
    const delta = touchScrollY === null ? 0 : touchScrollY - y;
    touchScrollY = y;
    if (consumeStartScroll(delta, event)) touchScrollConsumed = true;
    else if (touchScrollConsumed && event.cancelable) {
      // Safari does not restart native scrolling halfway through a prevented
      // touch gesture. Continue that same swipe after all home angles are drawn.
      event.preventDefault();
      window.scrollBy({top: delta, left: 0, behavior: 'instant'});
    }
  }
  let scrollInterceptionEnabled = false;
  function syncScrollInterception() {
    const enabled = !reduced.matches && !document.hidden && !frameDrivers.size &&
      (touchScrollConsumed || startScrollReturn || (scrollPosition() <= .5 &&
        (idleMode === 'running' || idleMode === 'settling')));
    if (!!enabled === scrollInterceptionEnabled) return;
    scrollInterceptionEnabled = !!enabled;
    if (enabled) {
      window.addEventListener('wheel', onWheel, {passive: false, capture: true});
      window.addEventListener('touchmove', onTouchMove, {passive: false, capture: true});
    } else {
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('touchmove', onTouchMove, true);
    }
  }
  for (const type of ['touchend', 'touchcancel']) window.addEventListener(type, () => {
    touchScrollY = null; touchScrollConsumed = false;
    syncScrollInterception();
  }, {passive: true, capture: true});
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || editingScrollTarget(event.target)) return;
    if (event.key === ' ' && event.target?.closest?.('a,button,[role="button"]')) return;
    const distances = {ArrowDown: 40, ArrowUp: -40, PageDown: innerHeight*.85,
      PageUp: -innerHeight*.85, End: innerHeight, Home: -innerHeight,
      ' ': innerHeight*.85*(event.shiftKey ? -1 : 1)};
    if (consumeStartScroll(distances[event.key], event)) event.stopImmediatePropagation();
  }, {capture: true});
  const resize = () => {
    if (root.clientWidth !== lastWidth) layoutDirty = true;
    viewportDirty = true;
    schedule();
  };
  addEventListener('resize', resize, {passive: true});
  window.visualViewport?.addEventListener('resize', resize, {passive: true});
  window.visualViewport?.addEventListener('scroll', resize, {passive: true});
  addEventListener('orientationchange', () => {
    openingViewportLocked=false;invalidate();
  }, {passive: true});
  addEventListener('load', invalidate, {once: true});
  addEventListener('pageshow', invalidate, {passive: true});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pausedAt = performance.now();
    else if (pausedAt !== null) {
      pausedDuration += performance.now()-pausedAt;
      pausedAt = null;
    }
    // Resume the same animation phase; hidden wall-clock time is not motion.
    lastRainTime=lastLogoTime=idleLastTime=visualLogoTime=scrollRotationFrameTime=undefined;
    schedule();
  });
  reduced.addEventListener('change', invalidate);
  document.fonts?.ready.then(invalidate);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => {
      if (scrollHeight() !== pageHeight) invalidate();
    });
    observer.observe(document.querySelector('.site-shell'));
  }
  schedule();
})();
