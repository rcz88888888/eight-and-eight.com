(() => {
  'use strict';

  // One transparent drawing surface, using the existing canvas and scene order.
  // Ring geometry lives in small vertex buffers rather than large image quads.
  const vertex = `
    precision highp float;
    attribute vec2 a_position;
    uniform vec2 u_resolution;
    uniform vec2 u_center;
    uniform vec2 u_size;
    uniform vec2 u_rotation;
    varying highp vec2 v_uv;
    void main() {
      vec2 p = (a_position - .5) * u_size;
      float c = u_rotation.x, s = u_rotation.y;
      p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + u_center;
      gl_Position = vec4(p.x / u_resolution.x * 2. - 1., 1. - p.y / u_resolution.y * 2., 0., 1.);
      v_uv = a_position;
    }`;
  const fragment = `
    precision highp float;
    uniform sampler2D u_image;
    uniform float u_opacity;
    varying highp vec2 v_uv;
    void main() { gl_FragColor = texture2D(u_image, v_uv) * u_opacity; }`;
  const pointVertex = `
    precision highp float;
    attribute vec4 a_point;
    attribute float a_row;
    uniform vec2 u_resolution;
    uniform vec2 u_center;
    uniform float u_diameter;
    uniform vec2 u_pixel_scale;
    uniform vec2 u_rotation0;
    uniform vec2 u_rotation1;
    uniform vec2 u_rotation2;
    uniform vec2 u_rotation3;
    varying highp vec2 v_center;
    varying highp float v_radius;
    varying highp float v_size;
    varying highp float v_opacity;
    void main() {
      vec2 rotation = a_row < .5 ? u_rotation0 :
        (a_row < 1.5 ? u_rotation1 : (a_row < 2.5 ? u_rotation2 : u_rotation3));
      float c = rotation.x, s = rotation.y;
      vec2 p = vec2(c * a_point.x - s * a_point.y, s * a_point.x + c * a_point.y);
      p = p * u_diameter + u_center;
      gl_Position = vec4(p.x / u_resolution.x * 2. - 1., 1. - p.y / u_resolution.y * 2., 0., 1.);
      v_center = vec2(p.x, u_resolution.y-p.y) * u_pixel_scale;
      v_radius = a_point.z * u_diameter;
      v_size = ceil(v_radius * max(u_pixel_scale.x,u_pixel_scale.y) * 2. + 2.);
      gl_PointSize = v_size;
      v_opacity = a_point.w;
    }`;
  const pointFragment = `
    precision highp float;
    uniform float u_opacity;
    uniform vec2 u_pixel_scale;
    varying highp vec2 v_center;
    varying highp float v_radius;
    varying highp float v_size;
    varying highp float v_opacity;
    void main() {
      vec2 delta = gl_FragCoord.xy-v_center;
      float pixelScale = min(u_pixel_scale.x,u_pixel_scale.y);
      float edge = clamp(.5+(v_radius-length(delta/u_pixel_scale))*pixelScale,0.,1.);
      // Subpixel dots carry their true area, rather than a half-opaque pixel
      // independent of radius. The tent filter keeps their total energy steady.
      vec2 tent = max(vec2(0.),vec2(1.)-abs(delta));
      float area = 3.14159265358979323846*v_radius*v_radius*u_pixel_scale.x*u_pixel_scale.y;
      float small = min(1.,area*tent.x*tent.y);
      float blend = smoothstep(.35,.75,v_radius*max(u_pixel_scale.x,u_pixel_scale.y));
      edge = mix(small,edge,blend);
      float alpha = edge * v_opacity * u_opacity;
      gl_FragColor = vec4(vec3(194.,181.,148.) / 255. * alpha, alpha);
    }`;

  function shaderLanguage(code,isVertex,webgl2) {
    if(!webgl2){
      // WebGL 1 only guarantees mediump window coordinates. Keep the
      // fallback distance local to its tiny point sprite instead.
      return isVertex?code:code.replace('gl_FragCoord.xy-v_center','(gl_PointCoord-.5)*v_size');
    }
    let result=code.replace(/\battribute\b/g,'in')
      .replace(/\bvarying\b/g,isVertex?'out':'in').replace(/\btexture2D\b/g,'texture');
    if(!isVertex)result=result.replace('precision highp float;',
      'precision highp float;\n    out vec4 fragmentColor;').replace(/\bgl_FragColor\b/g,'fragmentColor');
    return '#version 300 es\n'+result;
  }
  function create(original, onLost) {
    if (!original) return null;
    const canvas = original.cloneNode(false);
    let gl,webgl2=false;
    try {
      const options={
        alpha: true, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false, preserveDrawingBuffer: false,
        powerPreference: 'high-performance'
      };
      gl=canvas.getContext('webgl2',options);webgl2=Boolean(gl);
      if(!gl)gl=canvas.getContext('webgl',options);
    } catch { return null; }
    if (!gl) return null;
    const programs = [], buffers = [], textures = new Map();
    let pointBuffers = new WeakMap();
    const ringBufferHandles = new Set();
    let width = 1, height = 1, ratio = 1, checkDraw = true;
    let disposed = false, lostFrame = 0;
    const maxSide = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096;
    const maxPixels = 8 * 1024 * 1024;
    function checkAllocation() {
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
        throw new Error('Graphics allocation unavailable');
    }
    function compile(type, code) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, shaderLanguage(code,type===gl.VERTEX_SHADER,webgl2)); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const error = gl.getShaderInfoLog(shader); gl.deleteShader(shader); throw new Error(error);
      }
      return shader;
    }
    function program(vs, fs, attributes, uniforms) {
      const v = compile(gl.VERTEX_SHADER, vs), f = compile(gl.FRAGMENT_SHADER, fs);
      const handle = gl.createProgram();
      gl.attachShader(handle, v); gl.attachShader(handle, f); gl.linkProgram(handle);
      gl.deleteShader(v); gl.deleteShader(f);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
        const error = gl.getProgramInfoLog(handle); gl.deleteProgram(handle); throw new Error(error);
      }
      programs.push(handle);
      const result = {handle};
      for (const name of attributes) result[name] = gl.getAttribLocation(handle, name);
      for (const name of uniforms) result[name] = gl.getUniformLocation(handle, name);
      return result;
    }
    function buffer(data) {
      const handle = gl.createBuffer(); buffers.push(handle);
      if (!handle) throw new Error('Graphics buffer unavailable');
      gl.bindBuffer(gl.ARRAY_BUFFER, handle);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      checkAllocation();
      return handle;
    }
    let images, points, quad;
    try {
      images = program(vertex, fragment, ['a_position'],
        ['u_resolution','u_center','u_size','u_rotation','u_image','u_opacity']);
      points = program(pointVertex, pointFragment, ['a_point','a_row'],
        ['u_resolution','u_center','u_diameter','u_pixel_scale','u_rotation0','u_rotation1','u_rotation2','u_rotation3','u_opacity']);
      quad = buffer(new Float32Array([0,0,1,0,0,1,0,1,1,0,1,1]));
    } catch {
      for (const handle of programs) gl.deleteProgram(handle);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.clearColor(0,0,0,0);
    function texture(image) {
      let handle = textures.get(image);
      if (handle) return handle;
      handle = gl.createTexture(); textures.set(image, handle);
      if (!handle) throw new Error('Graphics texture unavailable');
      gl.bindTexture(gl.TEXTURE_2D, handle);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      checkAllocation();
      return handle;
    }
    function ringBuffer(group, rows, innerRadius, outerRadius) {
      let cached = pointBuffers.get(group);
      if (cached) return cached;
      const values = [];
      for (const band of group.bands) {
        const radialScale = (band.outerRatio - band.innerRatio) / (outerRadius - innerRadius);
        rows.forEach((row, index) => {
          const radius = band.innerRatio + (row.radius - innerRadius) * radialScale;
          const dot = row.dot * radialScale;
          for (let point = 0; point < row.count; point++) {
            const angle = (point + row.phase) * Math.PI * 2 / row.count;
            values.push(Math.sin(angle) * radius, -Math.cos(angle) * radius, dot, band.rowOpacities[index], index);
          }
        });
      }
      cached = {handle: buffer(new Float32Array(values)), count: values.length / 5,
        inner: Math.min(...group.bands.map(band=>band.innerRatio)),
        outer: Math.max(...group.bands.map(band=>band.outerRatio))};
      ringBufferHandles.add(cached.handle);
      pointBuffers.set(group, cached);
      return cached;
    }
    function drawRings(groups, scene, opacity, geometry) {
      gl.useProgram(points.handle);
      gl.uniform2f(points.u_resolution, width, height);
      gl.uniform2f(points.u_center, scene.centerX, scene.centerY);
      gl.uniform1f(points.u_diameter, scene.ringDiameter);
      gl.uniform2f(points.u_pixel_scale,canvas.width/width,canvas.height/height);
      gl.uniform1f(points.u_opacity, opacity);
      for (const group of groups) {
        const cached = ringBuffer(group, geometry.rows, geometry.inner, geometry.outer);
        const x=scene.centerX,y=scene.centerY;
        const nearX=Math.max(0,-x,x-width),nearY=Math.max(0,-y,y-height);
        const farX=Math.max(Math.abs(x),Math.abs(width-x));
        const farY=Math.max(Math.abs(y),Math.abs(height-y));
        const inner=cached.inner*scene.ringDiameter,outer=cached.outer*scene.ringDiameter;
        if(nearX*nearX+nearY*nearY>(outer+1)**2 ||
          farX*farX+farY*farY<Math.max(0,inner-1)**2)continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, cached.handle);
        gl.enableVertexAttribArray(points.a_point);
        gl.enableVertexAttribArray(points.a_row);
        gl.vertexAttribPointer(points.a_point, 4, gl.FLOAT, false, 20, 0);
        gl.vertexAttribPointer(points.a_row, 1, gl.FLOAT, false, 20, 16);
        for(let index=0;index<geometry.rows.length;index++){
          const pitch=Math.PI*2/geometry.rows[index].count;
          const phase=group.source.scrollAngle+(group.source.ringIdleAngle ?? group.source.idleAngle);
          const residual=(phase%pitch)-(group.source.ringStrobeSteps ?? 0)*pitch;
          const angle=residual-Math.round(residual/pitch)*pitch;
          gl.uniform2f(points['u_rotation'+index],Math.cos(angle),Math.sin(angle));
        }
        gl.drawArrays(gl.POINTS, 0, cached.count);
      }
      gl.disableVertexAttribArray(points.a_point);
      gl.disableVertexAttribArray(points.a_row);
    }
    function setImageRotation(angle) {
      const reduced=angle%(Math.PI*2);
      gl.uniform2f(images.u_rotation,Math.cos(reduced),Math.sin(reduced));
    }
    function drawImage(image, sizeX, sizeY, opacity) {
      if (!image || opacity <= 0) return;
      gl.bindTexture(gl.TEXTURE_2D, texture(image));
      gl.uniform2f(images.u_size, sizeX, sizeY);
      gl.uniform1f(images.u_opacity, opacity);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    const lost = event => {
      event.preventDefault();
      if (!disposed && !lostFrame) lostFrame = requestAnimationFrame(() => {
        lostFrame = 0;
        if (!disposed) onLost();
      });
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.dataset.renderer = 'webgl';
    canvas.dataset.webglVersion = webgl2?'2':'1';
    original.replaceWith(canvas);
    return {
      canvas,
      resize(nextWidth, nextHeight, nextRatio) {
        width = Math.max(1, nextWidth); height = Math.max(1, nextHeight);
        ratio = Math.min(nextRatio, maxSide / width, maxSide / height,
          Math.sqrt(maxPixels / (width * height)));
        const round = ratio < nextRatio ? Math.floor : Math.round;
        const w = Math.max(1, round(width * ratio)), h = Math.max(1, round(height * ratio));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w; canvas.height = h;
          gl.viewport(0,0,w,h); checkDraw = true;
        }
      },
      retainSprites(items) {
        const retained = new Set(items);
        for (const [image, handle] of textures) if (!retained.has(image)) {
          gl.deleteTexture(handle); textures.delete(image);
        }
      },
      resetRingGeometry() {
        for(const handle of ringBufferHandles){
          gl.deleteBuffer(handle);
          const index=buffers.indexOf(handle);
          if(index>=0)buffers.splice(index,1);
        }
        ringBufferHandles.clear();pointBuffers=new WeakMap();
        checkDraw = true;
      },
      draw(scene, layers, rings, opacityFor, ringOpacity, geometry, rain) {
        if (disposed || gl.isContextLost()) return false;
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        drawRings(rings, scene, ringOpacity, geometry);
        gl.useProgram(images.handle);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.enableVertexAttribArray(images.a_position);
        gl.vertexAttribPointer(images.a_position, 2, gl.FLOAT, false, 8, 0);
        gl.uniform2f(images.u_resolution, width, height);
        gl.uniform2f(images.u_center, scene.centerX, scene.centerY);
        gl.uniform1i(images.u_image, 0);
        // Wallpaper gaps stay transparent. The separate solid silhouette
        // returns only during the lower-page fill stage.
        const wallpaperVisibility=scene.patternVisibility;
        for (const layer of layers) {
          const opacity = opacityFor(layer, scene.patternVisibility, scene.fillVisibility);
          const w = scene.w * layer.scale, h = scene.h * layer.scale;
          setImageRotation(layer.scrollAngle + layer.idleAngle);
          if(!scene.patternsInOverlay)drawImage(layer.sprite, w, h, opacity * wallpaperVisibility);
          if(!scene.patternsInOverlay&&scene.fillVisibility>0)drawImage(layer.solidSprite,w,h,opacity*scene.fillVisibility);
          if(!scene.outlinesInOverlay)drawImage(layer.borderSprite, w, h, opacity);
        }
        if (rain) {
          // Paint the rain behind the completed transparent foreground scene.
          gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
          setImageRotation(0);
          for (const mark of rain.marks) {
            const top=-mark.height+mark.progress*(rain.surfaceHeight+mark.height);
            if(top+mark.height<0 || top>height || mark.x+mark.width<0 || mark.x>width || !mark.sprite)continue;
            gl.uniform2f(images.u_center,mark.x+mark.width/2,top+mark.height/2);
            drawImage(mark.sprite,mark.width,mark.height,mark.opacity);
          }
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
        gl.disableVertexAttribArray(images.a_position);
        if (checkDraw) { checkDraw = false; return gl.getError() === gl.NO_ERROR; }
        return true;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        if (lostFrame) cancelAnimationFrame(lostFrame);
        lostFrame = 0;
        canvas.removeEventListener('webglcontextlost', lost);
        for (const handle of textures.values()) gl.deleteTexture(handle);
        for (const handle of buffers) gl.deleteBuffer(handle);
        for (const handle of programs) gl.deleteProgram(handle);
        textures.clear();
        ringBufferHandles.clear(); buffers.length = programs.length = 0;
        if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.width = canvas.height = 1;
      }
    };
  }
  window.EightEightGpu = {create};
})();
