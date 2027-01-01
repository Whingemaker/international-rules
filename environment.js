/* International Rules 3D — environment: sky dome, sun / flood lighting, shadow frustum, clouds, rain, fog.
   Exports IR.Environment.create({scene, renderer, time, weather, quality, lightTowers, boundary, seed})
   -> { update(dt, camera, focus), wind:{x,z}, shadowMode:'map'|'blob', dispose() }.
   Draw calls: sky 1, flood glows 1, rain 1. Shading lights: <= 4 (key with shadow map, up to 2 fills, hemisphere). */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var THREE = root.THREE;

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sstep(a, b, x) { var t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
  function col(r, g, b) { return new THREE.Color(r, g, b); }           // linear values
  function mixCol(a, b, t) { return new THREE.Color(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t)); }

  /* tileable soft noise for the clouds (R = low octaves, G = higher octaves) */
  function makeNoiseTexture(size) {
    var r = rng(4241), cv = document.createElement('canvas');
    cv.width = cv.height = size;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(size, size), d = img.data;
    function layer(cells) {
      var lat = new Float32Array(cells * cells), i, x, y, out = new Float32Array(size * size);
      for (i = 0; i < lat.length; i++) lat[i] = r();
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
        var fx = x / size * cells, fy = y / size * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        var x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
        var a = lat[y0 * cells + x0], b = lat[y0 * cells + x1], c = lat[y1 * cells + x0], e = lat[y1 * cells + x1];
        out[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + e) * tx * ty;
      }
      return out;
    }
    var a = layer(4), b = layer(8), c = layer(16), e = layer(32), f = layer(64), i;
    for (i = 0; i < size * size; i++) {
      var lo = a[i] * 0.5 + b[i] * 0.3 + c[i] * 0.2, hi = c[i] * 0.4 + e[i] * 0.35 + f[i] * 0.25;
      d[i * 4] = Math.round(clamp01(lo) * 255); d[i * 4 + 1] = Math.round(clamp01(hi) * 255); d[i * 4 + 2] = 0; d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  var SKY_VERT = [
    'varying vec3 vDir;',
    'void main() {',
    '  vDir = position;',
    '  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);',
    '  gl_Position = p.xyww;',
    '}'
  ].join('\n');
  var SKY_FRAG = [
    'uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uFogCol; uniform vec3 uSunDir; uniform vec3 uSunCol;',
    'uniform vec3 uCloudLit; uniform vec3 uCloudDark;',
    'uniform float uSunDisc; uniform float uGlow; uniform float uCloud; uniform float uStars; uniform float uHaze; uniform float uTime;',
    'uniform vec2 uWind; uniform sampler2D uNoise;',
    'varying vec3 vDir;',
    'float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
    'void main() {',
    '  vec3 d = normalize(vDir);',
    '  float h = max(d.y, 0.0);',
    '  vec3 c = mix(uHorizon, uZenith, 1.0 - pow(1.0 - h, 3.2));',
    '  float sd = max(dot(d, uSunDir), 0.0);',
    '  float glow = pow(sd, 6.0) * 0.22 + pow(sd, 40.0) * 0.5 + pow(sd, 400.0) * 1.2;',
    '  c += uSunCol * glow * uGlow;',
    '  float disc = smoothstep(0.99975, 0.99990, sd);',
    '  vec3 sunPart = uSunCol * disc * uSunDisc;',
    '#ifdef IR_STARS',
    '  vec3 sp = d * 210.0; vec3 cell = floor(sp); vec3 fp = fract(sp) - 0.5;',
    '  float sh = hash3(cell);',
    '  float star = step(0.9962, sh) * smoothstep(0.38, 0.0, length(fp)) * (0.4 + 0.6 * fract(sh * 91.7));',
    '  c += vec3(0.85, 0.9, 1.0) * star * uStars * smoothstep(0.03, 0.3, d.y);',
    '#endif',
    '  vec2 uv = d.xz / (d.y + 0.16);',
    '  vec2 w = uWind * uTime;',
    '  float n = texture2D(uNoise, uv * 0.055 + w * 0.6).r * 0.62 + texture2D(uNoise, uv * 0.16 + w).g * 0.38;',
    '#ifdef IR_CLOUD_HI',
    '  n = n * 0.82 + texture2D(uNoise, uv * 0.43 + w * 1.6 + 0.31).g * 0.18;',
    '#endif',
    '  float thr = mix(0.70, 0.14, uCloud);',
    '  float cl = smoothstep(thr, thr + 0.24, n);',
    '  float dens = clamp((n - thr) * 3.0, 0.0, 1.0);',
    '  vec3 cc = mix(uCloudLit, uCloudDark, dens * 0.85);',
    '  cc += uSunCol * pow(sd, 10.0) * 0.18 * uGlow * (1.0 - dens);',
    '  cl *= smoothstep(-0.02, 0.10, d.y);',
    '  c = mix(c + sunPart, cc, cl * 0.96);',
    '  float hz = pow(1.0 - h, 9.0);',
    '  c = mix(c, uFogCol, clamp(hz * (0.55 + uHaze) + uHaze * 0.75 * (1.0 - smoothstep(0.0, 0.5, d.y)), 0.0, 1.0));',
    '  if (d.y < 0.0) c = mix(c, uFogCol * 0.8, smoothstep(0.0, -0.12, d.y));',
    '  gl_FragColor = vec4(c, 1.0);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  var GLOW_VERT = [
    'attribute vec3 aCenter; attribute vec2 aCorner;',
    'uniform float uSize;',
    'varying vec2 vUv; varying float vFace;',
    'void main() {',
    '  vUv = aCorner;',
    '  vec3 toCam = normalize(cameraPosition - aCenter);',
    '  vec3 toPitch = normalize(vec3(-aCenter.x, -aCenter.y * 1.2, -aCenter.z));',
    '  vFace = 0.12 + 0.88 * pow(max(dot(toCam, toPitch), 0.0), 0.7);',
    '  vec4 mv = viewMatrix * vec4(aCenter, 1.0);',
    '  mv.xy += aCorner * uSize * (0.55 + 0.45 * vFace);',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  var GLOW_FRAG = [
    'uniform vec3 uColor; uniform float uPower;',
    'varying vec2 vUv; varying float vFace;',
    'void main() {',
    '  float r = length(vUv);',
    '  float core = exp(-r * r * 38.0) * 2.6;',
    '  float halo = exp(-r * 4.2) * 0.55 * (1.0 - smoothstep(0.7, 1.0, r));',
    '  float streak = exp(-abs(vUv.y) * 34.0) * exp(-abs(vUv.x) * 3.2) * 0.6 * (1.0 - smoothstep(0.7, 1.0, abs(vUv.x)));',
    '  vec3 c = uColor * (core + halo + streak) * uPower * vFace;',
    '  gl_FragColor = vec4(c, 1.0);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  var RAIN_VERT = [
    'attribute float aEnd;',
    'uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uOff; uniform vec3 uStreak;',
    'varying float vA;',
    'void main() {',
    '  vec3 p = position * uBox + uOff;',
    '  p = uCam + mod(p - uCam + 0.5 * uBox, uBox) - 0.5 * uBox;',
    '  float lenK = 0.6 + 0.8 * fract(position.x * 37.0 + position.z * 11.0);',
    '  p -= uStreak * aEnd * lenK;',
    '  vec4 mv = viewMatrix * vec4(p, 1.0);',
    '  float dist = -mv.z;',
    '  vA = (1.0 - aEnd * 0.85) * smoothstep(0.6, 3.0, dist) * (1.0 - smoothstep(uBox.x * 0.32, uBox.x * 0.5, dist));',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  var RAIN_FRAG = [
    'uniform vec3 uColor; uniform float uAlpha;',
    'varying float vA;',
    'void main() {',
    '  gl_FragColor = vec4(uColor, vA * uAlpha);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  /* Look-up of sky / light parameters for a time of day and weather entry. All colours linear. */
  function computeLook(time, W) {
    var cloud = clamp01(W.cloud || 0), rain = clamp01(W.rain || 0), fog = clamp01(W.fog || 0);
    var over = sstep(0.45, 1.0, cloud);                 // how overcast the light is
    var gloom = clamp01(Math.max(rain * 0.9, fog * 0.6)); // extra darkening from rain / mist
    var L = { over: over };
    if (time === 'night') {
      L.zenith = mixCol(col(0.004, 0.006, 0.016), col(0.018, 0.020, 0.028), over);
      L.horizon = mixCol(col(0.016, 0.022, 0.045), col(0.040, 0.043, 0.055), over);
      L.fogCol = mixCol(col(0.020, 0.026, 0.045), col(0.075, 0.082, 0.098), clamp01(over * 0.5 + fog * 0.6 + rain * 0.3));
      L.sunDir = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();      // moon
      L.sunCol = col(0.55, 0.62, 0.8); L.sunDisc = 1.6 * (1 - over); L.glow = 0.10 * (1 - over);
      L.cloudLit = col(0.050, 0.055, 0.075); L.cloudDark = col(0.014, 0.016, 0.024);
      L.stars = 1 - over;
      L.key = { color: col(1.0, 0.985, 0.95), intensity: 2.5 };          // flood key
      L.fill1 = { color: col(0.93, 0.96, 1.0), intensity: 1.75 };
      L.fill2 = { color: col(0.93, 0.96, 1.0), intensity: 1.55 };
      L.hemi = { sky: col(0.32, 0.40, 0.55), ground: col(0.10, 0.20, 0.08), intensity: 0.45 };
      L.exposure = 0.98;
      L.flood = 1.0; L.keyIsSun = false;
    } else if (time === 'dusk') {
      L.zenith = mixCol(col(0.050, 0.095, 0.26), col(0.090, 0.098, 0.125), over);
      L.horizon = mixCol(col(0.95, 0.42, 0.17), col(0.21, 0.19, 0.20), over);
      L.fogCol = mixCol(col(0.50, 0.33, 0.27), col(0.20, 0.20, 0.23), clamp01(over * 0.8 + fog * 0.4));
      L.sunDir = new THREE.Vector3(-0.80, 0.075, -0.59).normalize();
      L.sunCol = col(1.0, 0.42, 0.13); L.sunDisc = 7.0 * (1 - over); L.glow = 1.5 * (1 - over * 0.9);
      L.cloudLit = mixCol(col(0.95, 0.47, 0.30), col(0.20, 0.19, 0.21), over);
      L.cloudDark = mixCol(col(0.13, 0.11, 0.19), col(0.075, 0.075, 0.09), over);
      L.stars = 0.25 * (1 - over);
      L.key = { color: col(1.0, 0.985, 0.95), intensity: 1.75 };         // floods are on at twilight
      L.fill1 = { color: col(0.93, 0.96, 1.0), intensity: 1.15 };
      L.fill2 = { color: mixCol(col(1.0, 0.55, 0.28), col(0.75, 0.78, 0.9), over), intensity: lerp(1.0, 0.75, over) };   // low warm sun / sky rim
      L.hemi = { sky: mixCol(col(0.50, 0.50, 0.85), col(0.55, 0.57, 0.68), over), ground: col(0.16, 0.20, 0.10), intensity: lerp(1.0, 0.95, over) };
      L.exposure = 0.98;
      L.flood = 0.8; L.keyIsSun = false; L.fill2IsSun = true;
    } else {
      L.zenith = mixCol(col(0.075, 0.24, 0.72), col(0.36, 0.39, 0.44), over);
      L.horizon = mixCol(col(0.50, 0.68, 0.93), col(0.58, 0.61, 0.65), over);
      L.fogCol = mixCol(col(0.56, 0.70, 0.90), col(0.56, 0.59, 0.63), clamp01(over + fog * 0.5));
      L.sunDir = new THREE.Vector3(0.36, 0.74, 0.57).normalize();        // afternoon sun, behind the main camera
      L.sunCol = col(1.0, 0.93, 0.80); L.sunDisc = 22.0 * (1 - over); L.glow = 1.2 * (1 - over * 0.8);
      L.cloudLit = mixCol(col(1.0, 1.0, 1.0), col(0.62, 0.64, 0.67), over);
      L.cloudDark = mixCol(col(0.50, 0.55, 0.66), col(0.30, 0.32, 0.36), over);
      L.stars = 0;
      L.key = { color: mixCol(col(1.0, 0.95, 0.86), col(0.93, 0.95, 1.0), over), intensity: lerp(3.5, 0.75, over) };
      L.fill1 = null; L.fill2 = null;
      L.hemi = { sky: mixCol(col(0.62, 0.78, 1.0), col(0.90, 0.93, 1.0), over), ground: col(0.30, 0.38, 0.20), intensity: lerp(1.35, 2.45, over) };
      L.exposure = lerp(0.86, 0.92, over);
      L.flood = over > 0.7 ? 0.35 : 0; L.keyIsSun = true;
    }
    // rain / mist: dimmer, flatter
    var dim = 1 - gloom * (time === 'day' ? 0.30 : 0.12);
    L.key.intensity *= dim * (time === 'day' ? 1 - gloom * 0.3 : 1);
    L.hemi.intensity *= dim;
    if (L.fill1) L.fill1.intensity *= dim;
    if (L.fill2) L.fill2.intensity *= dim;
    if (time !== 'day' && fog > 0.5) L.hemi.intensity += 0.25 * fog;    // floods scatter in the mist
    L.cloud = cloud;
    L.haze = clamp01(fog * 0.85 + rain * 0.45 + over * 0.12);
    // fog density: light aerial haze -> thick mist
    L.fogDensity = 0.00055 + fog * fog * 0.0062 + fog * 0.0016 + rain * 0.0009;
    return L;
  }

  IR.Environment = {
    create: function (opts) {
      opts = opts || {};
      var scene = opts.scene, renderer = opts.renderer;
      var time = opts.time || 'day';
      var W = opts.weather || (IR.WEATHERS && IR.WEATHERS[0]) || { wet: 0, wind: 2, rain: 0, fog: 0, cloud: 0.15 };
      if (typeof W === 'string' && IR.WEATHERS) { for (var wi = 0; wi < IR.WEATHERS.length; wi++) if (IR.WEATHERS[wi].id === W) { W = IR.WEATHERS[wi]; break; } }
      var quality = opts.quality || 'high';
      var boundary = opts.boundary || IR.DEFAULT_BOUNDARY;
      var seed = (opts.seed === undefined || opts.seed === null) ? Math.floor(Math.random() * 1e9) : (opts.seed | 0);
      var rnd = rng(seed ^ 0x51ed27);
      var L = computeLook(time, W);
      var added = [], disposables = [];

      // wind (m/s): random direction per create, magnitude from the weather
      var wa = rnd() * Math.PI * 2, wm = (W.wind || 0) * (0.85 + 0.3 * rnd());
      var wind = { x: Math.cos(wa) * wm, z: Math.sin(wa) * wm };

      // remember renderer / scene state so dispose can put it back
      var saved = {
        fog: scene.fog, toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure,
        colorSpace: renderer.outputColorSpace, shadowEnabled: renderer.shadowMap.enabled, shadowType: renderer.shadowMap.type,
        shadowAuto: renderer.shadowMap.autoUpdate
      };
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = L.exposure;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      var useMap = quality !== 'low';
      renderer.shadowMap.enabled = useMap;
      if (useMap) { renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = true; }

      scene.fog = new THREE.FogExp2(L.fogCol.getHex(THREE.LinearSRGBColorSpace), L.fogDensity);
      scene.fog.color.copy(L.fogCol);

      /* ----- light directions ----- */
      var towers = [], i;
      if (opts.lightTowers && opts.lightTowers.length) {
        for (i = 0; i < opts.lightTowers.length; i++) {
          var tw = opts.lightTowers[i];
          if (tw && tw.x === tw.x && tw.y === tw.y && tw.z === tw.z) towers.push({ x: +tw.x, y: +tw.y, z: +tw.z });
        }
      }
      var glowTowers = towers;
      var dirTowers = towers.length ? towers : [
        { x: boundary.hx + 8, y: 45, z: boundary.hz + 10 }, { x: -boundary.hx - 8, y: 45, z: boundary.hz + 10 },
        { x: boundary.hx + 8, y: 45, z: -boundary.hz - 10 }, { x: -boundary.hx - 8, y: 45, z: -boundary.hz - 10 }];
      function towerDir(test, fx, fz) {                 // average direction towards the matching towers, lifted to a sane elevation
        var v = new THREE.Vector3(), n = 0, k;
        for (k = 0; k < dirTowers.length; k++) if (test(dirTowers[k])) { v.x += dirTowers[k].x; v.y += dirTowers[k].y; v.z += dirTowers[k].z; n++; }
        if (!n) v.set(fx * 85, 45, fz * 60); else v.multiplyScalar(1 / n);
        var hl = Math.sqrt(v.x * v.x + v.z * v.z);
        if (hl < 20) { v.x = fx * 60; v.z = fz * 45; hl = 75; }
        v.y = Math.max(v.y, hl * 0.62);                 // floods are aimed steeply; keeps shadows short
        v.y = Math.min(v.y, hl * 1.6);
        return v.normalize();
      }
      var dirA = towerDir(function (t) { return t.z > 0 && t.x >= 0; }, 1, 1);
      var dirB = towerDir(function (t) { return t.z > 0 && t.x < 0; }, -1, 1);
      var dirC = towerDir(function (t) { return t.z <= 0; }, 0.25, -1);

      /* ----- lights ----- */
      var keyDir = L.keyIsSun ? L.sunDir.clone() : dirA;
      var key = new THREE.DirectionalLight(0xffffff, L.key.intensity);
      key.color.copy(L.key.color);
      key.position.copy(keyDir).multiplyScalar(150);
      scene.add(key); scene.add(key.target); added.push(key, key.target);
      var SH_SIZE = quality === 'high' ? 2048 : 1024, SH_HALF = quality === 'high' ? 36 : 32, SH_DIST = 150;
      if (useMap) {
        key.castShadow = true;
        key.shadow.mapSize.set(SH_SIZE, SH_SIZE);
        var sc = key.shadow.camera;
        sc.left = -SH_HALF; sc.right = SH_HALF; sc.top = SH_HALF; sc.bottom = -SH_HALF; sc.near = 20; sc.far = SH_DIST + 110;
        sc.updateProjectionMatrix();
        key.shadow.bias = -0.0006; key.shadow.normalBias = 0.035;
        key.shadow.radius = time === 'day' ? lerp(1.5, 4.0, L.over) : 3.0;
      }
      var fills = [];
      function addFill(def, dir) {
        if (!def || def.intensity <= 0.01) return;
        var f = new THREE.DirectionalLight(0xffffff, def.intensity);
        f.color.copy(def.color); f.position.copy(dir).multiplyScalar(150);
        scene.add(f); added.push(f); fills.push(f);
      }
      addFill(L.fill1, dirB);
      if (L.fill2) {
        var d2 = dirC;
        if (L.fill2IsSun) { d2 = L.sunDir.clone(); d2.y = Math.max(d2.y, 0.22); d2.normalize(); }
        addFill(L.fill2, d2);
      }
      var hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, L.hemi.intensity);
      hemi.color.copy(L.hemi.sky); hemi.groundColor.copy(L.hemi.ground);
      scene.add(hemi); added.push(hemi);

      // basis of the shadow camera (matches Object3D.lookAt with up = +y) for texel snapping
      var bz = keyDir.clone().normalize();
      var bx = new THREE.Vector3(0, 1, 0).cross(bz).normalize();
      var by = new THREE.Vector3().crossVectors(bz, bx).normalize();
      var texel = (2 * SH_HALF) / SH_SIZE;
      var snapped = new THREE.Vector3(), lastFocus = new THREE.Vector3(1e9, 0, 0);
      function placeShadow(fx, fy, fz) {
        var px = fx * bx.x + fy * bx.y + fz * bx.z, py = fx * by.x + fy * by.y + fz * by.z, pz = fx * bz.x + fy * bz.y + fz * bz.z;
        px = Math.round(px / texel) * texel; py = Math.round(py / texel) * texel;
        snapped.set(bx.x * px + by.x * py + bz.x * pz, bx.y * px + by.y * py + bz.y * pz, bx.z * px + by.z * py + bz.z * pz);
        key.target.position.copy(snapped);
        key.position.set(snapped.x + bz.x * SH_DIST, snapped.y + bz.y * SH_DIST, snapped.z + bz.z * SH_DIST);
        key.target.updateMatrixWorld(); key.updateMatrixWorld();
      }
      placeShadow(0, 0, 0);

      /* ----- sky ----- */
      var noiseTex = makeNoiseTexture(quality === 'low' ? 128 : 256);
      disposables.push(noiseTex);
      var cloudSpeed = 0.0016 + wm * 0.00075;
      var wl = Math.sqrt(wind.x * wind.x + wind.z * wind.z) || 1;
      var skyU = {
        uZenith: { value: L.zenith }, uHorizon: { value: L.horizon }, uFogCol: { value: L.fogCol },
        uSunDir: { value: L.sunDir }, uSunCol: { value: L.sunCol }, uCloudLit: { value: L.cloudLit }, uCloudDark: { value: L.cloudDark },
        uSunDisc: { value: L.sunDisc }, uGlow: { value: L.glow }, uCloud: { value: L.cloud }, uStars: { value: L.stars },
        uHaze: { value: L.haze }, uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(-wind.x / wl * cloudSpeed, -wind.z / wl * cloudSpeed) }, uNoise: { value: noiseTex }
      };
      var skyDefs = {};
      if (L.stars > 0.01) skyDefs.IR_STARS = 1;
      if (quality !== 'low') skyDefs.IR_CLOUD_HI = 1;
      var skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, defines: skyDefs, side: THREE.BackSide, depthWrite: false, fog: false });
      var skyGeo = new THREE.SphereGeometry(1, 24, 14);
      var sky = new THREE.Mesh(skyGeo, skyMat);
      sky.name = 'sky'; sky.frustumCulled = false; sky.renderOrder = -1000; sky.matrixAutoUpdate = false;
      scene.add(sky); added.push(sky); disposables.push(skyGeo, skyMat);

      /* ----- flood glows ----- */
      var glowMat = null;
      if (L.flood > 0 && glowTowers.length) {
        var n = Math.min(glowTowers.length, 96), gc = new Float32Array(n * 12), gq = new Float32Array(n * 8), gi = [];
        var corners = [-1, -1, 1, -1, 1, 1, -1, 1];
        for (i = 0; i < n; i++) {
          for (var k = 0; k < 4; k++) {
            gc[i * 12 + k * 3] = glowTowers[i].x; gc[i * 12 + k * 3 + 1] = glowTowers[i].y; gc[i * 12 + k * 3 + 2] = glowTowers[i].z;
            gq[i * 8 + k * 2] = corners[k * 2]; gq[i * 8 + k * 2 + 1] = corners[k * 2 + 1];
          }
          gi.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
        }
        var glowGeo = new THREE.BufferGeometry();
        glowGeo.setAttribute('position', new THREE.BufferAttribute(gc.slice(), 3));
        glowGeo.setAttribute('aCenter', new THREE.BufferAttribute(gc, 3));
        glowGeo.setAttribute('aCorner', new THREE.BufferAttribute(gq, 2));
        glowGeo.setIndex(gi);
        var per = n > 12 ? 0.55 : 1;                    // many small roof lights -> smaller individual glows
        glowMat = new THREE.ShaderMaterial({
          uniforms: { uSize: { value: (11 + 16 * L.haze) * per }, uColor: { value: col(0.95, 0.97, 1.0) }, uPower: { value: L.flood * (1.25 - 0.45 * L.haze) * (n > 12 ? 0.7 : 1) } },
          vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
        });
        var glowMesh = new THREE.Mesh(glowGeo, glowMat);
        glowMesh.name = 'floodGlow'; glowMesh.frustumCulled = false; glowMesh.renderOrder = 900;
        scene.add(glowMesh); added.push(glowMesh); disposables.push(glowGeo, glowMat);
      }

      /* ----- rain ----- */
      var rainU = null, rainVel = null, rainOff = null, rainBox = null;
      if (W.rain > 0.01) {
        var maxN = quality === 'high' ? 9000 : (quality === 'medium' ? 6000 : 3000);
        var nR = Math.max(300, Math.round(maxN * Math.pow(W.rain, 0.75)));
        var rp = new Float32Array(nR * 6), re = new Float32Array(nR * 2);
        for (i = 0; i < nR; i++) {
          var x = rnd(), y = rnd(), z = rnd();
          rp[i * 6] = x; rp[i * 6 + 1] = y; rp[i * 6 + 2] = z; rp[i * 6 + 3] = x; rp[i * 6 + 4] = y; rp[i * 6 + 5] = z;
          re[i * 2] = 0; re[i * 2 + 1] = 1;
        }
        var rainGeo = new THREE.BufferGeometry();
        rainGeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
        rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(re, 1));
        rainBox = new THREE.Vector3(56, 34, 56);
        var fall = lerp(6.5, 10.5, W.rain);
        rainVel = new THREE.Vector3(wind.x * 0.75, -fall, wind.z * 0.75);
        rainOff = new THREE.Vector3();
        var sl = lerp(0.035, 0.06, W.rain);           // streak = velocity * shutter time
        var bright = time === 'day' ? 0.80 : (time === 'dusk' ? 0.75 : 0.85);
        rainU = {
          uCam: { value: new THREE.Vector3() }, uBox: { value: rainBox }, uOff: { value: rainOff },
          uStreak: { value: new THREE.Vector3(rainVel.x * sl, rainVel.y * sl, rainVel.z * sl) },
          uColor: { value: col(0.80 * bright, 0.85 * bright, 0.93 * bright) }, uAlpha: { value: lerp(0.20, 0.34, W.rain) }
        };
        var rainMat = new THREE.ShaderMaterial({ uniforms: rainU, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, fog: false });
        var rainObj = new THREE.LineSegments(rainGeo, rainMat);
        rainObj.name = 'rain'; rainObj.frustumCulled = false; rainObj.renderOrder = 950;
        scene.add(rainObj); added.push(rainObj); disposables.push(rainGeo, rainMat);
      }

      var tAcc = 0, disposed = false;

      var env = {
        wind: wind,
        shadowMode: useMap ? 'map' : 'blob',
        time: time, weather: W,
        wet: clamp01(W.wet || 0),
        exposure: L.exposure,
        fogColor: L.fogCol, sunDir: L.sunDir.clone(), keyDir: keyDir.clone(),
        floodsOn: L.flood > 0.5,
        lights: { key: key, fills: fills, hemi: hemi },
        update: function (dt, camera, focus) {
          if (disposed) return;
          dt = (dt > 0 && dt < 1) ? dt : 0;
          tAcc += dt;
          skyU.uTime.value = tAcc;
          if (useMap) {
            var fx = 0, fy = 0, fz = 0;
            if (focus && focus.x === focus.x && focus.z === focus.z) { fx = focus.x; fz = focus.z; }
            // keep the frustum over the ground around the ball; only move it when the focus has drifted
            if (Math.abs(fx - lastFocus.x) > 1.5 || Math.abs(fz - lastFocus.z) > 1.5) {
              lastFocus.set(fx, 0, fz);
              placeShadow(fx, fy, fz);
            }
          }
          if (rainU && camera) {
            rainOff.x = (rainOff.x + rainVel.x * dt) % rainBox.x;
            rainOff.y = (rainOff.y + rainVel.y * dt) % rainBox.y;
            rainOff.z = (rainOff.z + rainVel.z * dt) % rainBox.z;
            var cp = camera.position;
            if (cp.x === cp.x && cp.y === cp.y && cp.z === cp.z) rainU.uCam.value.copy(cp);
          }
        },
        dispose: function () {
          if (disposed) return;
          disposed = true;
          var k;
          for (k = 0; k < added.length; k++) {
            var o = added[k];
            if (o.parent) o.parent.remove(o);
            if (o.isLight && o.shadow && o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; }
            if (o.isLight && o.dispose) o.dispose();
          }
          for (k = 0; k < disposables.length; k++) if (disposables[k] && disposables[k].dispose) disposables[k].dispose();
          added.length = 0; disposables.length = 0;
          scene.fog = saved.fog;
          renderer.toneMapping = saved.toneMapping; renderer.toneMappingExposure = saved.exposure;
          renderer.outputColorSpace = saved.colorSpace;
          renderer.shadowMap.enabled = saved.shadowEnabled; renderer.shadowMap.type = saved.shadowType;
          renderer.shadowMap.autoUpdate = saved.shadowAuto;
        }
      };
      return env;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
