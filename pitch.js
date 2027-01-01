/* International Rules 3D — pitch: turf, line markings, goals + nets, advertising hoardings, dugouts, flags.
   Exports IR.Pitch.build({boundary, quality, wet, time}) -> { object3D, update(dt,t), netHit(end,strength), dispose() }.
   Everything is procedural. Draw calls: turf 1, props 1, hoarding adverts 1, nets 2. */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var THREE = root.THREE;

  /* ---------- small deterministic RNG ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lin(hex) { var c = new THREE.Color(hex); return [c.r, c.g, c.b]; }

  /* ---------- merged vertex-coloured geometry builder ---------- */
  function Builder() { this.p = []; this.n = []; this.c = []; this.i = []; this.count = 0; }
  Builder.prototype.v = function (x, y, z, nx, ny, nz, col) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]);
    return this.count++;
  };
  Builder.prototype.quad = function (a, b, c, d, col) {   // a,b,c,d = [x,y,z] counter-clockwise seen from the front
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
    var i0 = this.v(a[0], a[1], a[2], nx, ny, nz, col), i1 = this.v(b[0], b[1], b[2], nx, ny, nz, col);
    var i2 = this.v(c[0], c[1], c[2], nx, ny, nz, col), i3 = this.v(d[0], d[1], d[2], nx, ny, nz, col);
    this.i.push(i0, i1, i2, i0, i2, i3);
  };
  Builder.prototype.quad2 = function (a, b, c, d, col) { this.quad(a, b, c, d, col); this.quad(d, c, b, a, col); };
  Builder.prototype.box = function (cx, cy, cz, sx, sy, sz, col, rotY) {   // centre + full sizes, optional yaw
    var hx = sx / 2, hy = sy / 2, hz = sz / 2, co = Math.cos(rotY || 0), si = Math.sin(rotY || 0);
    function P(x, y, z) { return [cx + x * co + z * si, cy + y, cz - x * si + z * co]; }
    var a = P(-hx, -hy, -hz), b = P(hx, -hy, -hz), c = P(hx, hy, -hz), d = P(-hx, hy, -hz);
    var e = P(-hx, -hy, hz), f = P(hx, -hy, hz), g = P(hx, hy, hz), h = P(-hx, hy, hz);
    this.quad(e, f, g, h, col); this.quad(b, a, d, c, col);
    this.quad(f, b, c, g, col); this.quad(a, e, h, d, col);
    this.quad(h, g, c, d, col); this.quad(a, b, f, e, col);
  };
  Builder.prototype.cyl = function (ax, ay, az, bx, by, bz, r, col, seg, cap) {
    seg = seg || 8;
    var dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= l; dy /= l; dz /= l;
    var ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = -dz; uy = 0; uz = dx; } else { ux = 1; uy = 0; uz = 0; }
    var d = ux * dx + uy * dy + uz * dz; ux -= d * dx; uy -= d * dy; uz -= d * dz;
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    var wx = dy * uz - dz * uy, wy = dz * ux - dx * uz, wz = dx * uy - dy * ux;
    var base = this.count, k, a, cs, sn, nx, ny, nz;
    for (k = 0; k <= seg; k++) {
      a = k / seg * Math.PI * 2; cs = Math.cos(a); sn = Math.sin(a);
      nx = ux * cs + wx * sn; ny = uy * cs + wy * sn; nz = uz * cs + wz * sn;
      this.v(ax + nx * r, ay + ny * r, az + nz * r, nx, ny, nz, col);
      this.v(bx + nx * r, by + ny * r, bz + nz * r, nx, ny, nz, col);
    }
    for (k = 0; k < seg; k++) {
      var i0 = base + k * 2, i1 = i0 + 1, i2 = i0 + 2, i3 = i0 + 3;
      this.i.push(i0, i2, i1, i1, i2, i3);
    }
    if (cap) {
      var c0 = this.v(bx, by, bz, dx, dy, dz, col), first = this.count;
      for (k = 0; k <= seg; k++) {
        a = k / seg * Math.PI * 2; cs = Math.cos(a); sn = Math.sin(a);
        this.v(bx + (ux * cs + wx * sn) * r, by + (uy * cs + wy * sn) * r, bz + (uz * cs + wz * sn) * r, dx, dy, dz, col);
      }
      for (k = 0; k < seg; k++) this.i.push(c0, first + k, first + k + 1);
    }
  };
  Builder.prototype.sphere = function (cx, cy, cz, r, col, seg) {
    seg = seg || 8;
    var rings = Math.max(4, seg >> 1), base = this.count, i, j;
    for (j = 0; j <= rings; j++) {
      var ph = j / rings * Math.PI, sy = Math.cos(ph), sr = Math.sin(ph);
      for (i = 0; i <= seg; i++) {
        var th = i / seg * Math.PI * 2, nx = sr * Math.cos(th), nz = sr * Math.sin(th);
        this.v(cx + nx * r, cy + sy * r, cz + nz * r, nx, sy, nz, col);
      }
    }
    for (j = 0; j < rings; j++) for (i = 0; i < seg; i++) {
      var a = base + j * (seg + 1) + i, b = a + seg + 1;
      this.i.push(a, a + 1, b, a + 1, b + 1, b);
    }
  };
  Builder.prototype.cone = function (cx, cy, cz, r, h, col, seg) {
    seg = seg || 8;
    var base = this.count, k, sl = r / h, nl = Math.sqrt(1 + sl * sl);
    for (k = 0; k <= seg; k++) {
      var a = k / seg * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a);
      this.v(cx + cs * r, cy, cz + sn * r, cs / nl, sl / nl, sn / nl, col);
      this.v(cx + cs * r * 0.18, cy + h, cz + sn * r * 0.18, cs / nl, sl / nl, sn / nl, col);
    }
    for (k = 0; k < seg; k++) { var i0 = base + k * 2; this.i.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2); }
  };
  Builder.prototype.toGeometry = function () {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  };

  /* ---------- procedural textures ---------- */
  function makeCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  /* tileable value noise, period = cells */
  function periodicNoise(size, cells, r) {
    var lat = new Float32Array(cells * cells), i, x, y;
    for (i = 0; i < lat.length; i++) lat[i] = r();
    var out = new Float32Array(size * size);
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
      var fx = x / size * cells, fy = y / size * cells;
      var x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      var x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
      var a = lat[y0 * cells + x0], b = lat[y0 * cells + x1], c = lat[y1 * cells + x0], d = lat[y1 * cells + x1];
      out[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    }
    return out;
  }

  /* R = fine grass blades, G = soft clumpy noise, B = mottled noise (different octaves). Data texture, not colour. */
  function makeGrassDetail(size) {
    var r = rng(9173), cv = makeCanvas(size, size), ctx = cv.getContext('2d');
    ctx.fillStyle = '#4a4a4a'; ctx.fillRect(0, 0, size, size);
    var n = Math.round(size * size / 9), i, ox, oy;
    ctx.lineCap = 'round';
    for (i = 0; i < n; i++) {
      var x = r() * size, y = r() * size, len = 3 + r() * 7 * (size / 512), ang = -Math.PI / 2 + (r() - 0.5) * 1.5;
      var v = Math.round(95 + r() * 160);
      ctx.strokeStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      ctx.lineWidth = 0.8 + r() * 1.1;
      for (ox = -1; ox <= 1; ox++) for (oy = -1; oy <= 1; oy++) {
        var px = x + ox * size, py = y + oy * size;
        if (px < -12 || px > size + 12 || py < -12 || py > size + 12) continue;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); ctx.stroke();
      }
    }
    var img = ctx.getImageData(0, 0, size, size), d = img.data;
    var n1 = periodicNoise(size, 6, r), n2 = periodicNoise(size, 13, r), n3 = periodicNoise(size, 29, r), n4 = periodicNoise(size, 64, r);
    for (i = 0; i < size * size; i++) {
      var g = n1[i] * 0.45 + n2[i] * 0.30 + n3[i] * 0.17 + n4[i] * 0.08;
      var b = n2[i] * 0.3 + n3[i] * 0.4 + n4[i] * 0.3;
      d[i * 4 + 1] = Math.max(0, Math.min(255, Math.round((g - 0.5) * 1.7 * 255 + 127.5)));
      d[i * 4 + 2] = Math.max(0, Math.min(255, Math.round((b - 0.5) * 1.8 * 255 + 127.5)));
      d[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true; tex.anisotropy = 8;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  function makeNetTexture() {
    var s = 64, cv = makeCanvas(s, s), ctx = cv.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, s, 3); ctx.fillRect(0, 0, 3, s);          // one cord each way per cell
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(0, 3, s, 1); ctx.fillRect(3, 0, 1, s);
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true; tex.anisotropy = 8;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  /* Invented, generic advert boards. Names are made-up words; marks are plain geometric shapes. */
  var ADS = [
    { n: 'VELLORA', t: 'home insurance', bg: '#14306b', fg: '#ffffff', ac: '#ffcf33', m: 'ring' },
    { n: 'OAKMERE', t: 'fresh dairy', bg: '#f4f1e6', fg: '#1d5b34', ac: '#d8452e', m: 'dots' },
    { n: 'ZENTRIX', t: 'mobile + broadband', bg: '#c4122f', fg: '#ffffff', ac: '#1a1a1a', m: 'chev' },
    { n: 'GLENCARRA', t: 'spring water', bg: '#0e7fa8', fg: '#ffffff', ac: '#bfe9f5', m: 'wave' },
    { n: 'KORVA', t: 'tyres & auto', bg: '#171717', fg: '#f5d21a', ac: '#f5d21a', m: 'bars' },
    { n: 'TAMBERLY', t: 'building supplies', bg: '#f08a1c', fg: '#1b1b1b', ac: '#ffffff', m: 'tri' },
    { n: 'QUILLON', t: 'business banking', bg: '#0b5d4b', fg: '#ffffff', ac: '#9be0b4', m: 'square' },
    { n: 'BRISKA', t: 'sports drink', bg: '#ffffff', fg: '#0d49c2', ac: '#ff5a1f', m: 'slash' },
    { n: 'NUVANTO', t: 'electric cars', bg: '#5a2a86', fg: '#ffffff', ac: '#ffb000', m: 'ring' },
    { n: 'DUNMARROW', t: 'farm machinery', bg: '#2c7a1f', fg: '#fff36b', ac: '#fff36b', m: 'bars' },
    { n: 'YARRAWIN', t: 'regional airline', bg: '#e9eef4', fg: '#b3132b', ac: '#14306b', m: 'chev' },
    { n: 'ELKSTONE', t: 'outdoor clothing', bg: '#3a3f47', fg: '#ffffff', ac: '#ff7a3c', m: 'tri' },
    { n: 'FERNALLY', t: 'garden centres', bg: '#d8ead0', fg: '#14532d', ac: '#14532d', m: 'dots' },
    { n: 'MOXBURY', t: 'supermarkets', bg: '#ffd21f', fg: '#14306b', ac: '#d8232a', m: 'square' },
    { n: 'SOLVANE', t: 'solar + energy', bg: '#0f1c3f', fg: '#ffd84d', ac: '#3ec1ff', m: 'wave' },
    { n: 'HALCOTE', t: 'hotels & resorts', bg: '#7a1733', fg: '#f6e7c8', ac: '#f6e7c8', m: 'slash' }
  ];
  var AD_COLS = 2, AD_ROWS = 8;

  function drawMark(ctx, kind, x, y, s, col, bg) {
    var i;
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = s * 0.16; ctx.lineJoin = 'miter';
    if (kind === 'ring') { ctx.beginPath(); ctx.arc(x, y, s * 0.40, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, s * 0.13, 0, Math.PI * 2); ctx.fill(); }
    else if (kind === 'dots') { for (i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x - s * 0.32 + i * s * 0.32, y + (i === 1 ? -s * 0.16 : s * 0.12), s * 0.15, 0, Math.PI * 2); ctx.fill(); } }
    else if (kind === 'chev') { for (i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(x - s * 0.38 + i * s * 0.34, y - s * 0.36); ctx.lineTo(x - s * 0.02 + i * s * 0.34, y); ctx.lineTo(x - s * 0.38 + i * s * 0.34, y + s * 0.36); ctx.stroke(); } }
    else if (kind === 'wave') { for (i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(x - s * 0.45, y - s * 0.12 + i * s * 0.3); ctx.bezierCurveTo(x - s * 0.2, y - s * 0.45 + i * s * 0.3, x + s * 0.1, y + s * 0.2 + i * s * 0.3, x + s * 0.45, y - s * 0.14 + i * s * 0.3); ctx.stroke(); } }
    else if (kind === 'bars') { for (i = 0; i < 3; i++) ctx.fillRect(x - s * 0.4 + i * s * 0.3, y - s * 0.38 + i * s * 0.1, s * 0.18, s * 0.76 - i * s * 0.1); }
    else if (kind === 'tri') { ctx.beginPath(); ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x + s * 0.44, y + s * 0.36); ctx.lineTo(x - s * 0.44, y + s * 0.36); ctx.closePath(); ctx.fill(); }
    else if (kind === 'square') { ctx.fillRect(x - s * 0.36, y - s * 0.36, s * 0.72, s * 0.72); ctx.fillStyle = bg; ctx.fillRect(x - s * 0.13, y - s * 0.13, s * 0.49, s * 0.49); }
    else { for (i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(x - s * 0.5 + i * s * 0.3, y + s * 0.38); ctx.lineTo(x - s * 0.22 + i * s * 0.3, y - s * 0.38); ctx.stroke(); } }
  }

  function makeAdAtlas(quality) {
    var W = quality === 'low' ? 1024 : 2048, H = W / 2, cw = W / AD_COLS, ch = H / AD_ROWS;
    var cv = makeCanvas(W, H), ctx = cv.getContext('2d'), i;
    for (i = 0; i < ADS.length; i++) {
      var a = ADS[i], x0 = (i % AD_COLS) * cw, y0 = Math.floor(i / AD_COLS) * ch;
      ctx.fillStyle = a.bg; ctx.fillRect(x0, y0, cw, ch);
      // accent strip along the bottom
      ctx.fillStyle = a.ac; ctx.globalAlpha = 0.9; ctx.fillRect(x0, y0 + ch * 0.9, cw, ch * 0.1); ctx.globalAlpha = 1;
      drawMark(ctx, a.m, x0 + ch * 0.62, y0 + ch * 0.45, ch * 0.78, a.ac, a.bg);
      ctx.fillStyle = a.fg; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      var fs = ch * 0.60;
      ctx.font = '900 ' + fs + 'px "Arial Black", "Helvetica Neue", Arial, Helvetica, sans-serif';
      var nameW = ctx.measureText(a.n).width, maxW = cw * 0.50;
      var sc = nameW > maxW ? maxW / nameW : 1;
      ctx.save(); ctx.translate(x0 + ch * 1.22, y0 + ch * 0.46); ctx.scale(sc, 1); ctx.fillText(a.n, 0, 0); ctx.restore();
      var tx = x0 + ch * 1.22 + nameW * sc + ch * 0.22;
      ctx.font = '600 ' + (ch * 0.27) + 'px Arial, Helvetica, sans-serif';
      ctx.globalAlpha = 0.92;
      var tw = ctx.measureText(a.t).width, room = x0 + cw - ch * 0.15 - tx;
      ctx.save(); ctx.translate(tx, y0 + ch * 0.50); ctx.scale(tw > room ? room / tw : 1, 1); ctx.fillText(a.t, 0, 0); ctx.restore();
      ctx.globalAlpha = 1;
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true; tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /* ---------- turf ---------- */
  var TURF_VERT_PARS = 'varying vec3 irWPos;\n';
  var TURF_VERT = 'irWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n';
  function turfFragPars() {
    var P = IR.PITCH;
    function f(v) { var s = String(v); return s.indexOf('.') < 0 ? s + '.0' : s; }
    return [
      'varying vec3 irWPos;',
      'uniform sampler2D irDetail;',
      'uniform float irWet;',
      'uniform vec3 irGrass; uniform vec3 irWear; uniform vec3 irLineCol;',
      'float irLineAmt = 0.0; float irFine = 0.5;',
      'const float IR_HX = ' + f(P.hx) + '; const float IR_HZ = ' + f(P.hz) + ';',
      'const float IR_HW = 0.065;',
      // box-filtered coverage of a line of half width IR_HW at distance d with pixel footprint fw
      'float irCov(float d, float fw) {',
      '  fw = max(fw, 1e-4);',
      '  float a = min(d + 0.5 * fw, IR_HW) - max(d - 0.5 * fw, -IR_HW);',
      '  return clamp(a / fw, 0.0, 1.0);',
      '}',
      'float irLines(vec2 p) {',
      '  float ax = abs(p.x), az = abs(p.y);',
      '  float BIG = 1000.0;',
      // group A: lines of constant x
      '  float inZ = step(az, IR_HZ + IR_HW);',
      '  float dA = min(ax, abs(ax - IR_HX));',
      '  dA = min(dA, abs(ax - ' + f(P.hx - P.lines[0]) + '));',
      '  dA = min(dA, abs(ax - ' + f(P.hx - P.lines[1]) + '));',
      '  dA = min(dA, abs(ax - ' + f(P.hx - P.lines[2]) + '));',
      '  dA = mix(BIG, dA, inZ);',
      '  dA = min(dA, mix(BIG, abs(ax - ' + f(P.hx - P.smallRect.d) + '), step(az, ' + f(P.smallRect.w / 2) + ' + IR_HW)));',
      '  float cA = irCov(dA, fwidth(p.x));',
      // group B: lines of constant z
      '  float dB = mix(BIG, abs(az - IR_HZ), step(ax, IR_HX + IR_HW));',
      '  dB = min(dB, mix(BIG, abs(az - ' + f(P.smallRect.w / 2) + '), step(' + f(P.hx - P.smallRect.d) + ' - IR_HW, ax) * step(ax, IR_HX)));',
      '  dB = min(dB, mix(BIG, abs(az - ' + f(P.largeRect.w / 2) + '), step(' + f(P.hx - P.largeRect.d) + ' - IR_HW, ax) * step(ax, IR_HX)));',
      '  dB = min(dB, mix(BIG, az, step(ax, 0.9)));',
      '  float cB = irCov(dB, fwidth(p.y));',
      // group C: curves
      '  vec2 q = vec2(ax - ' + f(P.hx - P.lines[1]) + ', az);',
      '  float dC = mix(BIG, abs(length(q) - ' + f(P.arcR) + '), step(q.x, 0.0));',
      '  dC = min(dC, abs(length(p) - ' + f(P.centreMark) + '));',
      '  dC = min(dC, max(length(vec2(ax - ' + f(P.hx - P.penaltySpot) + ', az)) - 0.11, 0.0));',
      '  float cC = irCov(dC, min(fwidth(dC), 4.0));',
      '  return max(cA, max(cB, cC));',
      '}'
    ].join('\n') + '\n';
  }
  var TURF_FRAG_MAP = [
    '{',
    '  vec2 gp = irWPos.xz;',
    '  vec4 t1 = texture2D(irDetail, gp * 0.113);',
    '  vec4 t2 = texture2D(irDetail, gp.yx * 0.037 + vec2(0.37, 0.11));',
    '  vec4 t3 = texture2D(irDetail, vec2(gp.x * 0.93 + gp.y * 0.37, gp.y * 0.93 - gp.x * 0.37) * 0.47, -1.0);',
    '  float fine = t3.r; irFine = fine;',
    '  float clump = t1.g; float macro = t2.g; float mott = t1.b;',
    '  float ax = abs(gp.x), az = abs(gp.y);',
    '  float fwx = fwidth(gp.x), fwz = fwidth(gp.y);',
    '  float inField = clamp((IR_HX - ax) / max(fwx, 1e-4) + 0.5, 0.0, 1.0) * clamp((IR_HZ - az) / max(fwz, 1e-4) + 0.5, 0.0, 1.0);',
    // mowing stripes across the pitch (20 bands) and a fainter lengthwise cross cut
    '  float sx = (gp.x + IR_HX) / 7.25;',
    '  float tri = abs(fract(sx * 0.5) * 2.0 - 1.0);',
    '  float fs = fwidth(sx) + 0.012;',
    '  float stripe = smoothstep(0.5 - fs, 0.5 + fs, tri);',
    '  float sz = (gp.y + IR_HZ) / 7.5;',
    '  float tri2 = abs(fract(sz * 0.5) * 2.0 - 1.0);',
    '  float fs2 = fwidth(sz) + 0.012;',
    '  float cross = smoothstep(0.5 - fs2, 0.5 + fs2, tri2);',
    '  vec3 g = irGrass;',
    '  float mow = (stripe - 0.5) * 0.20 + (cross - 0.5) * 0.06;',
    '  g *= 1.0 + mow * inField;',
    '  g = mix(g * vec3(0.90, 0.93, 0.84), g, inField);',      // run-off: unstriped, slightly duller
    '  g *= 0.86 + 0.28 * macro;',
    '  g *= 0.90 + 0.20 * clump;',
    '  g *= 0.66 + 0.62 * fine;',
    '  g.r *= 0.92 + 0.22 * mott;',                            // slight yellow/green hue drift
    // wear: goal mouths and centre
    '  float w = exp(-((ax - (IR_HX - 3.2)) * (ax - (IR_HX - 3.2)) / 14.0 + az * az / 26.0)) * 0.55;',
    '  w += exp(-dot(gp, gp) / 34.0) * 0.26;',
    '  w *= 0.35 + 1.3 * clump;',
    '  g = mix(g, irWear * (0.8 + 0.4 * fine), clamp(w, 0.0, 0.6));',
    '  g *= mix(1.0, 0.74, irWet);',
    '  irLineAmt = irLines(gp);',
    '  vec3 paint = irLineCol * (0.86 + 0.22 * fine) * mix(1.0, 0.9, irWet);',
    '  g = mix(g, paint, irLineAmt * 0.93);',
    '  diffuseColor.rgb = g;',
    '}'
  ].join('\n') + '\n';
  var TURF_FRAG_ROUGH = [
    'float roughnessFactor = roughness;',
    'roughnessFactor = clamp(mix(0.96, 0.56, irWet) + (irFine - 0.5) * mix(0.1, 0.5, irWet) + irLineAmt * 0.1, 0.25, 1.0);'
  ].join('\n') + '\n';

  function buildTurf(boundary, wet, tex) {
    var N = 224, pos = new Float32Array((N + 1) * 3), nor = new Float32Array((N + 1) * 3), idx = [], o = {}, i;
    pos[0] = 0; pos[1] = 0; pos[2] = 0; nor[1] = 1;
    for (i = 0; i < N; i++) {
      IR.boundaryPoint(boundary, i / N, 2.2, o);
      pos[(i + 1) * 3] = o.x; pos[(i + 1) * 3 + 1] = 0; pos[(i + 1) * 3 + 2] = o.z; nor[(i + 1) * 3 + 1] = 1;
      idx.push(0, 1 + ((i + 1) % N), 1 + i);       // perimeter walks +z then -x at the +x end: reversed for +y facing
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    var uniforms = {
      irDetail: { value: tex }, irWet: { value: wet },
      irGrass: { value: new THREE.Color(0.105, 0.235, 0.048) },
      irWear: { value: new THREE.Color(0.135, 0.165, 0.060) },
      irLineCol: { value: new THREE.Color(0.86, 0.87, 0.84) }
    };
    var mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
    mat.extensions = { derivatives: true };
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.irDetail = uniforms.irDetail; sh.uniforms.irWet = uniforms.irWet;
      sh.uniforms.irGrass = uniforms.irGrass; sh.uniforms.irWear = uniforms.irWear; sh.uniforms.irLineCol = uniforms.irLineCol;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + TURF_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + TURF_VERT);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + turfFragPars())
        .replace('#include <map_fragment>', TURF_FRAG_MAP)
        .replace('#include <roughnessmap_fragment>', TURF_FRAG_ROUGH);
    };
    mat.customProgramCacheKey = function () { return 'ir-turf-1'; };
    var mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true; mesh.name = 'turf';
    mesh.userData.uniforms = uniforms;
    return mesh;
  }

  /* ---------- nets ---------- */
  var NET_CELL = 0.13;
  function buildNetGeometry(s, quality) {           // s = +1 | -1 (end)
    var G = IR.GOAL, P = IR.PITCH, hw = G.width / 2, H = G.crossbar, D0 = G.netDepth, D1 = G.netTopDepth;
    var step = quality === 'low' ? 0.5 : (quality === 'medium' ? 0.36 : 0.26);
    var pos = [], uv = [], out = [], slack = [], idx = [], count = 0;
    var r = G.postR * 0.5;                            // hang the net just behind the post / bar centre-line
    function panel(nu, nv, fn, ox, oy, oz, wgt, lu, lv) {
      var base = count, i, j, p = [0, 0, 0];
      for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
        var u = i / nu, v = j / nv;
        fn(u, v, p);
        pos.push(s * (P.hx + p[0]), p[1], p[2]);
        uv.push(u * lu / NET_CELL, v * lv / NET_CELL);
        out.push(s * ox, oy, oz);
        slack.push(Math.pow(Math.sin(Math.PI * u) * Math.sin(Math.PI * v), 0.6) * wgt);
        count++;
      }
      for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
        var a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    var nz = Math.max(4, Math.round(G.width / step));
    var backLen = Math.sqrt((D0 - D1) * (D0 - D1) + H * H);
    // roof
    panel(Math.max(2, Math.round(D1 / step)), nz, function (u, v, p) { p[0] = r + u * (D1 - r); p[1] = H; p[2] = -hw + v * G.width; }, 0.35, 0.9, 0, 0.45, D1, G.width);
    // sloped back
    panel(Math.max(3, Math.round(backLen / step)), nz, function (u, v, p) { p[0] = D1 + u * (D0 - D1); p[1] = H * (1 - u); p[2] = -hw + v * G.width; }, 0.95, 0.3, 0, 1.0, backLen, G.width);
    // two sides (trapezoids)
    var sd = [-1, 1], k;
    for (k = 0; k < 2; k++) (function (zs) {
      panel(Math.max(3, Math.round(D0 / step)), Math.max(3, Math.round(H / step)), function (u, v, p) {
        var y = v * H, d = D0 - (D0 - D1) * (y / H);
        p[0] = r + u * (d - r); p[1] = y; p[2] = zs * hw;
      }, 0.15, 0, zs, 0.4, (D0 + D1) / 2, H);
    })(sd[k]);
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aOut', new THREE.Float32BufferAttribute(out, 3));
    g.setAttribute('aSlack', new THREE.Float32BufferAttribute(slack, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    g.boundingSphere.radius += 1.0;
    return g;
  }
  var NET_VERT_PARS = 'attribute vec3 aOut; attribute float aSlack; uniform vec3 irHit; uniform float irTime;\n';
  var NET_VERT = [
    '{',
    '  float ht = irHit.x;',
    '  float amp = irHit.y * exp(-2.3 * ht) * (0.55 + 0.45 * cos(10.0 * ht));',
    '  float rip = irHit.y * exp(-1.5 * ht) * sin(6.5 * (position.y + position.z) - 15.0 * ht) * 0.07;',
    '  float idle = 0.014 * sin(irTime * 1.7 + position.z * 1.3 + position.y * 2.1) * irHit.z;',
    '  transformed += aOut * aSlack * (amp * 0.62 + rip + idle);',
    '}'
  ].join('\n') + '\n';

  function buildNet(s, quality, tex, tint) {
    var hit = { value: new THREE.Vector3(100, 0, 1) }, time = { value: 0 };
    var mat = new THREE.MeshBasicMaterial({ color: tint, alphaMap: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.irHit = hit; sh.uniforms.irTime = time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + NET_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + NET_VERT);
    };
    mat.customProgramCacheKey = function () { return 'ir-net-1'; };
    var mesh = new THREE.Mesh(buildNetGeometry(s, quality), mat);
    mesh.name = 'net' + (s > 0 ? '+' : '-'); mesh.renderOrder = 5;
    mesh.userData.hit = hit; mesh.userData.time = time;
    return mesh;
  }

  /* ---------- props: posts, pads, net frame, hoarding body, dugouts, flags, cones ---------- */
  function addGoal(B, s, quality) {
    var G = IR.GOAL, X = s * IR.PITCH.hx, hw = G.width / 2, seg = quality === 'low' ? 6 : 10;
    var white = lin('#f2f2ee'), pad = lin('#4d5866'), padBand = lin('#d9dde2'), frame = lin('#b9bdc2');
    var zs = [-1, 1], k;
    for (k = 0; k < 2; k++) {
      var z = zs[k] * hw, zb = zs[k] * (hw + G.behindOffset);
      B.cyl(X, 0, z, X, G.mainPostH, z, G.postR, white, seg, true);
      B.cyl(X, 0, zb, X, G.behindPostH, zb, G.postR, white, seg, true);
      // padding on the lower 2 m of the main posts (neutral slate with a pale band)
      B.cyl(X, 0, z, X, 0.85, z, 0.17, pad, seg, false);
      B.cyl(X, 0.85, z, X, 1.15, z, 0.172, padBand, seg, false);
      B.cyl(X, 1.15, z, X, 2.0, z, 0.17, pad, seg, true);
      // net support frame: top bar back from the post, sloped rear stanchion to the ground
      var xt = X + s * G.netTopDepth, xg = X + s * G.netDepth;
      B.cyl(X, G.crossbar, z, xt, G.crossbar, z, 0.028, frame, 6, false);
      B.cyl(xt, G.crossbar, z, xg, 0.03, z, 0.028, frame, 6, false);
      B.cyl(X + s * 0.1, 0.03, z, xg, 0.03, z, 0.022, frame, 5, false);
    }
    B.cyl(X, G.crossbar, -hw, X, G.crossbar, hw, G.postR * 0.95, white, seg, false);
    B.cyl(X + s * G.netTopDepth, G.crossbar, -hw, X + s * G.netTopDepth, G.crossbar, hw, 0.028, frame, 6, false);
    B.cyl(X + s * G.netDepth, 0.03, -hw, X + s * G.netDepth, 0.03, hw, 0.028, frame, 6, false);
  }

  function addDugout(B, cx, zFront, depth, len) {       // opens towards +z (the pitch); zFront = pitch-side edge
    var wall = lin('#3b4550'), roof = lin('#aebccb'), seat = lin('#7d8791'), seatB = lin('#5e6872'), floor = lin('#6f7378');
    var zb = zFront - depth, h = 2.15, t = 0.06, i;
    B.box(cx, 0.02, zFront - depth / 2, len, 0.04, depth, floor);
    B.box(cx, h / 2, zb + t / 2, len, h, t, wall);                               // back
    B.box(cx - len / 2 + t / 2, h / 2, zFront - depth / 2, t, h, depth, roof);  // ends (tinted panels)
    B.box(cx + len / 2 - t / 2, h / 2, zFront - depth / 2, t, h, depth, roof);
    B.box(cx, h + 0.03, zFront - depth / 2 + 0.12, len + 0.2, 0.06, depth + 0.3, roof);   // roof with a small overhang
    B.box(cx, 0.42, zb + 0.42, len - 0.3, 0.06, 0.42, seatB);                   // bench
    var n = Math.floor((len - 0.4) / 0.6);
    for (i = 0; i < n; i++) B.box(cx - (n - 1) * 0.3 + i * 0.6, 0.72, zb + 0.24, 0.46, 0.5, 0.07, i % 2 ? seat : seatB);
  }

  function addFlag(B, x, z, col, h) {
    var pole = lin('#e8e8e8');
    B.cyl(x, 0, z, x, h, z, 0.018, pole, 5, true);
    B.quad2([x, h - 0.38, z], [x + 0.42, h - 0.24, z + 0.06], [x + 0.42, h - 0.02, z + 0.06], [x, h, z], col);
  }

  function buildHoarding(boundary, quality, B) {
    var Hh = IR.HOARDING.height, T = IR.HOARDING.thickness, o = {};
    IR.boundaryPoint(boundary, 0, 0, o);
    var per = o.perimeter, nPanels = Math.max(8, Math.round(per / 6.0)), sub = quality === 'low' ? 3 : 4;
    var pos = [], nor = [], uv = [], idx = [], count = 0;
    var body = lin('#2b3038'), cap = lin('#454b54');
    var inset = 0.004, i, j;
    for (i = 0; i < nPanels; i++) {
      var ad = (Math.floor(i / 2) * 5 + 3) % ADS.length;             // runs of two identical boards
      var col = ad % AD_COLS, row = Math.floor(ad / AD_COLS);
      var u0 = col / AD_COLS + inset, u1 = (col + 1) / AD_COLS - inset;
      var v0 = 1 - (row + 1) / AD_ROWS + 0.006, v1 = 1 - row / AD_ROWS - 0.006;
      var prev = null;
      for (j = 0; j <= sub; j++) {
        var t = (i + j / sub) / nPanels;
        IR.boundaryPoint(boundary, t, 0, o);
        var ix = o.x - o.nx * T / 2, iz = o.z - o.nz * T / 2, ox = o.x + o.nx * T / 2, oz = o.z + o.nz * T / 2;
        var u = u0 + (u1 - u0) * (j / sub);
        pos.push(ix, 0.02, iz, ix, Hh, iz); nor.push(-o.nx, 0, -o.nz, -o.nx, 0, -o.nz); uv.push(u, v0, u, v1);
        if (j > 0) { var a = count - 2, b = count; idx.push(a, b, b + 1, a, b + 1, a + 1); }
        count += 2;
        var cur = [ix, iz, ox, oz];
        if (prev) {
          B.quad([prev[0], Hh, prev[1]], [cur[0], Hh, cur[1]], [cur[2], Hh, cur[3]], [prev[2], Hh, prev[3]], cap);   // top
          B.quad([cur[2], 0, cur[3]], [prev[2], 0, prev[3]], [prev[2], Hh, prev[3]], [cur[2], Hh, cur[3]], body);   // outer face
        }
        prev = cur;
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  /* ---------- public ---------- */
  IR.Pitch = {
    build: function (opts) {
      opts = opts || {};
      var boundary = opts.boundary || IR.DEFAULT_BOUNDARY;
      var quality = opts.quality || 'high';
      var wet = Math.max(0, Math.min(1, +opts.wet || 0));
      var time = opts.time || 'day';
      var P = IR.PITCH, group = new THREE.Group();
      group.name = 'pitch';
      var disposables = [];

      // turf
      var detail = makeGrassDetail(quality === 'low' ? 256 : 512);
      var turf = buildTurf(boundary, wet, detail);
      group.add(turf);
      disposables.push(detail, turf.geometry, turf.material);

      // props
      var B = new Builder();
      addGoal(B, 1, quality); addGoal(B, -1, quality);

      // hoarding (adverts mesh + body into props)
      var adTex = makeAdAtlas(quality);
      var adGeo = buildHoarding(boundary, quality, B);
      var glow = time === 'night' ? 0.62 : (time === 'dusk' ? 0.55 : 0.30);
      var adMat = new THREE.MeshStandardMaterial({ map: adTex, emissiveMap: adTex, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.55, metalness: 0 });
      var ads = new THREE.Mesh(adGeo, adMat);
      ads.name = 'hoardingAds'; ads.receiveShadow = true;
      group.add(ads);
      disposables.push(adTex, adGeo, adMat);

      // dugouts on the -z side, >= 3 m off the sideline and inside the boundary
      var dugouts = [];
      var room = boundary.hz - (P.hz + 3.0) - IR.HOARDING.thickness / 2 - 0.15;
      if (room >= 1.3) {
        var depth = Math.min(1.9, room), gap = Math.min(2.0, Math.max(0, room - depth));
        var zFront = -(P.hz + 3.0 + gap), len = 7.5, dxs = [-13, 13], di;
        for (di = 0; di < 2; di++) {
          var ok = IR.boundaryDist(boundary, dxs[di] - len / 2, zFront - depth) < -0.2 && IR.boundaryDist(boundary, dxs[di] + len / 2, zFront - depth) < -0.2;
          if (ok) { addDugout(B, dxs[di], zFront, depth, len); dugouts.push({ x: dxs[di], z: zFront - depth / 2, hx: len / 2, hz: depth / 2 }); }
        }
        if (quality !== 'low' && dugouts.length) {
          // a few cones and spare balls beside the benches
          var cone = lin('#ff6a1a'), ballC = lin('#f3f3ef'), ci;
          for (ci = 0; ci < 4; ci++) B.cone(-4.6 + ci * 0.55, 0, zFront - 0.35, 0.12, 0.3, cone, 7);
          B.sphere(3.4, IR.BALL.radius, zFront - 0.5, IR.BALL.radius, ballC, 8);
          B.sphere(3.75, IR.BALL.radius, zFront - 0.62, IR.BALL.radius, ballC, 8);
          B.sphere(3.55, IR.BALL.radius, zFront - 0.85, IR.BALL.radius, ballC, 8);
        }
      }

      // flags: corners, plus line flags set back on the dugout (-z) side only
      var fRed = lin('#d6322c'), fYel = lin('#f0c419'), fWhite = lin('#f4f4f4'), sx, sz;
      for (sx = -1; sx <= 1; sx += 2) {
        for (sz = -1; sz <= 1; sz += 2) addFlag(B, sx * (P.hx + 0.25), sz * (P.hz + 0.25), fYel, 1.5);
        if (quality !== 'low') {
          addFlag(B, sx * (P.hx - P.lines[0]), -(P.hz + 1.2), fWhite, 1.3);
          addFlag(B, sx * (P.hx - P.lines[1]), -(P.hz + 1.2), fRed, 1.3);
          addFlag(B, sx * (P.hx - P.lines[2]), -(P.hz + 1.2), fWhite, 1.3);
        }
      }
      if (quality !== 'low') addFlag(B, 0, -(P.hz + 1.2), fRed, 1.3);

      var propGeo = B.toGeometry();
      var propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: mix(0.62, 0.4, wet), metalness: 0.0 });
      var props = new THREE.Mesh(propGeo, propMat);
      props.name = 'pitchProps'; props.castShadow = true; props.receiveShadow = true;
      group.add(props);
      disposables.push(propGeo, propMat);

      // nets
      var netTex = makeNetTexture();
      var tint = new THREE.Color(time === 'night' ? 0xc9ced4 : (time === 'dusk' ? 0xc4c6cc : 0xeeeeea));
      var nets = [buildNet(-1, quality, netTex, tint), buildNet(1, quality, netTex, tint)];   // index 0 => end -1, 1 => end +1
      group.add(nets[0]); group.add(nets[1]);
      disposables.push(netTex, nets[0].geometry, nets[0].material, nets[1].geometry, nets[1].material);

      var adClock = 0, adIndex = 0, disposed = false, tris = 0;
      group.traverse(function (o) { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });

      function mix(a, b, t) { return a + (b - a) * t; }

      return {
        object3D: group,
        boundary: boundary,
        dugouts: dugouts,                       // [{x,z,hx,hz}] footprints, in case the sim/camera wants them
        info: { meshes: group.children.length, triangles: Math.round(tris) },
        update: function (dt, t) {
          if (disposed) return;
          dt = (dt > 0 && dt < 1) ? dt : 0;
          if (!(t === t)) t = 0;
          var i, h;
          for (i = 0; i < 2; i++) {
            h = nets[i].userData.hit.value;
            if (h.x < 50) h.x += dt;
            nets[i].userData.time.value = (t || 0) % 1000;
          }
          // LED boards: roll to the next advert every so often
          adClock += dt;
          var period = 16, roll = 0.8, ph = adClock % period;
          adIndex = Math.floor(adClock / period) % AD_ROWS;
          var f = ph > period - roll ? (ph - (period - roll)) / roll : 0;
          f = f * f * (3 - 2 * f);
          adTex.offset.y = (adIndex + f) / AD_ROWS;
          if (time !== 'day') adMat.emissiveIntensity = glow * (1 - 0.35 * Math.sin(f * Math.PI));
        },
        netHit: function (end, strength) {
          if (disposed) return;
          var s = +strength;
          if (!(s === s)) s = 0.6;
          if (s > 1.5) s = s / 24;                   // accept a ball speed in m/s as well as 0..1
          s = Math.max(0.2, Math.min(1.25, s));
          var h = nets[end > 0 ? 1 : 0].userData.hit.value;
          h.x = 0; h.y = s;
        },
        dispose: function () {
          if (disposed) return;
          disposed = true;
          if (group.parent) group.parent.remove(group);
          for (var i = 0; i < disposables.length; i++) if (disposables[i] && disposables[i].dispose) disposables[i].dispose();
          disposables.length = 0;
          while (group.children.length) group.remove(group.children[0]);
        }
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
