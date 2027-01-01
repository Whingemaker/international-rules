/* International Rules 3D — stadium module. Exports IR.STADIUMS and IR.Stadium.
   Everything outside the boundary line: apron, stands, roofs, crowd, light towers, screens, surroundings.
   All geometry and textures are procedural and generic (no logos, no real signage). */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var THREE = root.THREE;
  var D2R = Math.PI / 180;

  function rgb(hex) { var c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
  function sh(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

  /* ---------- geometry accumulator (our own merge: everything of one material goes in one buffer) ---------- */
  function Geo(kind) { this.kind = kind; this.p = []; this.n = []; this.c = []; this.uv = []; this.a1 = []; this.a2 = []; this.i = []; this.nv = 0; }
  Geo.prototype.vert = function (v, nx, ny, nz, col) {
    this.p.push(v[0], v[1], v[2]); this.n.push(nx, ny, nz);
    if (this.kind === 'col') this.c.push(col[0], col[1], col[2]);
    return this.nv++;
  };
  Geo.prototype.quad = function (a, b, c, d, ca, cb, cc, cd) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    var i0 = this.vert(a, nx, ny, nz, ca); this.vert(b, nx, ny, nz, cb || ca); this.vert(c, nx, ny, nz, cc || cb || ca); this.vert(d, nx, ny, nz, cd || ca);
    this.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    return i0;
  };
  Geo.prototype.tri = function (a, b, c, col) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    var i0 = this.vert(a, nx / l, ny / l, nz / l, col); this.vert(b, nx / l, ny / l, nz / l, col); this.vert(c, nx / l, ny / l, nz / l, col);
    this.i.push(i0, i0 + 1, i0 + 2);
  };
  /* crowd quad: uv in seat units, seat colour, crowd params (fill, mode, mix) */
  Geo.prototype.cquad = function (a, b, c, d, uvs, seat, cr) {
    this.quad(a, b, c, d);
    for (var k = 0; k < 4; k++) { this.uv.push(uvs[k * 2], uvs[k * 2 + 1]); this.a1.push(seat[0], seat[1], seat[2]); this.a2.push(cr[0], cr[1], cr[2]); }
  };
  Geo.prototype.uquad = function (a, b, c, d) { this.quad(a, b, c, d); this.uv.push(0, 0, 1, 0, 1, 1, 0, 1); };
  /* axis box rotated about y. col top, darker at the bottom (cheap AO) */
  Geo.prototype.box = function (cx, cy, cz, sx, sy, sz, rot, col, ao) {
    var c = Math.cos(rot || 0), s = Math.sin(rot || 0), hx = sx / 2, hz = sz / 2, y0 = cy - sy / 2, y1 = cy + sy / 2;
    var cb = sh(col, ao == null ? 0.7 : ao), q = [];
    var xs = [-hx, hx, hx, -hx], zs = [-hz, -hz, hz, hz];
    for (var k = 0; k < 4; k++) q.push([cx + xs[k] * c - zs[k] * s, 0, cz + xs[k] * s + zs[k] * c]);
    function P(k, y) { return [q[k][0], y, q[k][2]]; }
    for (k = 0; k < 4; k++) { var k2 = (k + 1) % 4; this.quad(P(k, y0), P(k2, y0), P(k2, y1), P(k, y1), cb, cb, col, col); }
    this.quad(P(0, y1), P(1, y1), P(2, y1), P(3, y1), col);
  };
  /* oriented beam from a to b with cross-section w x h */
  Geo.prototype.beam = function (a, b, w, h, col, colb) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(l > 1e-4)) return;
    dx /= l; dy /= l; dz /= l;
    var sx, sy, sz;
    if (Math.abs(dy) > 0.98) { sx = 1; sy = 0; sz = 0; } else { sx = -dz; sy = 0; sz = dx; var sl = Math.sqrt(sx * sx + sz * sz); sx /= sl; sz /= sl; }
    var ux = sy * dz - sz * dy, uy = sz * dx - sx * dz, uz = sx * dy - sy * dx;
    var o = [[-1, -1], [1, -1], [1, 1], [-1, 1]], A = [], B = [];
    for (var k = 0; k < 4; k++) {
      var ox = (sx * o[k][0] * w + ux * o[k][1] * h) / 2, oy = (sy * o[k][0] * w + uy * o[k][1] * h) / 2, oz = (sz * o[k][0] * w + uz * o[k][1] * h) / 2;
      A.push([a[0] + ox, a[1] + oy, a[2] + oz]); B.push([b[0] + ox, b[1] + oy, b[2] + oz]);
    }
    colb = colb || col;
    for (k = 0; k < 4; k++) { var k2 = (k + 1) % 4; this.quad(A[k], A[k2], B[k2], B[k], col, col, colb, colb); }
  };
  Geo.prototype.tris = function () { return this.i.length / 3; };
  Geo.prototype.build = function () {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    if (this.kind === 'col') g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3));
    if (this.uv.length) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    if (this.a1.length) g.setAttribute('aSeat', new THREE.BufferAttribute(new Float32Array(this.a1), 3));
    if (this.a2.length) g.setAttribute('aCrowd', new THREE.BufferAttribute(new Float32Array(this.a2), 3));
    g.setIndex(new THREE.BufferAttribute(this.nv > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingSphere();
    return g;
  };

  /* ---------- procedural textures ---------- */
  /* Crowd tile: two 64px frames (seated, arms-up). R = shading, G = clothing mask, B = skin mask. */
  function makeCrowdTexture() {
    var cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
    var g = cv.getContext('2d');
    for (var f = 0; f < 2; f++) {
      var ox = f * 64, up = f ? 7 : 0;
      g.fillStyle = 'rgb(70,0,0)'; g.fillRect(ox, 0, 64, 64);               // step / leg room
      g.fillStyle = 'rgb(205,0,0)'; g.fillRect(ox + 7, 8, 50, 34);           // seat back
      g.fillStyle = 'rgb(150,0,0)'; g.fillRect(ox + 7, 42, 50, 12);          // seat pan
      // torso
      var gr = g.createLinearGradient(0, 28 - up, 0, 64);
      gr.addColorStop(0, 'rgb(255,255,0)'); gr.addColorStop(1, 'rgb(120,255,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(ox + 32, 54 - up, 28, 28, 0, 0, 6.3); g.fill();
      if (f) {                                                               // raised arms
        g.strokeStyle = 'rgb(225,255,0)'; g.lineWidth = 8; g.lineCap = 'round';
        g.beginPath(); g.moveTo(ox + 15, 38); g.lineTo(ox + 8, 12); g.moveTo(ox + 49, 38); g.lineTo(ox + 56, 12); g.stroke();
        g.fillStyle = 'rgb(235,0,255)'; g.beginPath(); g.arc(ox + 8, 8, 5, 0, 6.3); g.arc(ox + 56, 8, 5, 0, 6.3); g.fill();
      }
      g.fillStyle = 'rgb(235,0,255)'; g.beginPath(); g.arc(ox + 32, 20 - up, 13, 0, 6.3); g.fill();   // head
      g.fillStyle = 'rgb(60,0,210)'; g.beginPath(); g.arc(ox + 32, 17 - up, 13, Math.PI, 0); g.fill();  // hair
    }
    var t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    return t;
  }
  /* neutral generic video-board image */
  function makeScreenTexture() {
    var cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    var g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 256, 128);
    gr.addColorStop(0, '#0d2a4a'); gr.addColorStop(1, '#123f3a'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 18, 256, 26);
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(24, 26, 70, 9); g.fillRect(162, 26, 70, 9);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (var r = 0; r < 4; r++) { g.fillRect(24, 58 + r * 14, 90 - r * 9, 6); g.fillRect(142, 58 + r * 14, 90 - r * 12, 6); }
    g.fillStyle = 'rgba(255,200,60,0.8)'; g.fillRect(118, 22, 20, 18);
    var t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  /* ---------- boundary sampling and sectors ---------- */
  function sampleBoundary(b, step) {
    var r = b.r, sx = 2 * (b.hx - r), sz = 2 * (b.hz - r), arc = Math.PI * r / 2, per = 2 * sx + 2 * sz + 4 * arc;
    var pieces = [sz, arc, sx, arc, sz, arc, sx, arc], P = [], acc = 0, tmp = {};
    for (var i = 0; i < 8; i++) {
      var L = pieces[i]; if (L < 0.01) continue;
      var k = Math.max(1, Math.ceil(L / step));
      for (var j = 0; j < k; j++) {
        IR.boundaryPoint(b, (acc + L * j / k) / per, 0, tmp);
        P.push({ x: tmp.x, z: tmp.z, nx: tmp.nx, nz: tmp.nz });
      }
      acc += L;
    }
    return P;
  }
  function sideRanges(b) {
    var aA = Math.atan2(b.hz - b.r, b.hx) / D2R, aB = Math.atan2(b.hz, b.hx - b.r) / D2R;
    return { R: [-aA, aA], NR: [aA, aB], N: [aB, 180 - aB], NL: [180 - aB, 180 - aA], L: [180 - aA, 180 + aA],
      FL: [180 + aA, 180 + aB], F: [180 + aB, 360 - aB], FR: [360 - aB, 360 - aA], ALL: [0, 360] };
  }
  function secRange(sec, SR) {
    if (typeof sec.at !== 'string') return sec.at;
    var p = sec.at.split('+'); return [SR[p[0]][0], SR[p[p.length - 1]][1]];
  }
  function inRange(a, rg) {
    var span = rg[1] - rg[0]; if (span >= 359.99) return true;
    span = ((span % 360) + 360) % 360;
    return (((a - rg[0]) % 360) + 360) % 360 <= span;
  }
  function pt(s, d, y) { return [s.x + s.nx * d, y, s.z + s.nz * d]; }

  /* cross-section of a stand */
  function profile(sec) {
    var d = sec.front != null ? sec.front : 4, y = sec.base != null ? sec.base : 1.2, out = [], T = sec.tiers || [];
    for (var k = 0; k < T.length; k++) {
      var t = T[k];
      if (k > 0) { d -= (t.over != null ? t.over : t.d * 0.3); y += (t.gap != null ? t.gap : 3.4); }
      var o = { d0: d, y0: y, d1: d + t.d, y1: y + t.d * t.rake, rake: t.rake, t: t };
      out.push(o); d = o.d1; y = o.y1;
    }
    var back = d, top = y;
    for (k = 0; k < out.length; k++) back = Math.max(back, out[k].d1);
    return { tiers: out, front: sec.front != null ? sec.front : 4, back: back + (T.length ? 1.6 : 0), top: top + 1.1 };
  }
  function surfY(prof, d) {
    for (var k = prof.tiers.length - 1; k >= 0; k--) { var t = prof.tiers[k]; if (d >= t.d0 && d <= t.d1) return t.y0 + (d - t.d0) * t.rake; }
    return 0;
  }

  function buildRun(C, sec, S, closed, runIdx) {
    var m = S.length - 1, G = C.g.s, prof = profile(sec), T = prof.tiers, k, j;
    var wallC = rgb(sec.wall || 0xd4d7d2), fascC = rgb(sec.fasc || 0xe4e4de), facC = rgb(sec.facade || 0x8a8e94);
    var underC = rgb(0x6a6e74), conc = rgb(0x8f918f), accent = rgb(sec.accent || sec.seat || 0x30507a);
    function cum(d) { var u = [0]; for (var q = 0; q < m; q++) { var a = pt(S[q], d, 0), b = pt(S[q + 1], d, 0); u.push(u[q] + Math.hypot(b[0] - a[0], b[2] - a[2])); } var mid = u[m >> 1]; for (q = 0; q <= m; q++) u[q] -= mid; return u; }
    if (!T.length) {
      if (sec.fence !== false) for (k = 0; k < m; k++)
        G.quad(pt(S[k], prof.front, 0), pt(S[k + 1], prof.front, 0), pt(S[k + 1], prof.front, 1.15), pt(S[k], prof.front, 1.15), sh(wallC, 0.7), sh(wallC, 0.7), wallC, wallC);
      C.gaps.push({ S: S, sec: sec });
      return prof;
    }
    for (j = 0; j < T.length; j++) {
      var t = T[j], td = t.t, last = j === T.length - 1, mode = td.grass ? 2 : td.stand ? 1 : 0;
      var seat = rgb(td.seat || sec.seat || (mode === 2 ? 0x4f8a3a : mode === 1 ? 0x8d8f8c : 0x3a5f8a));
      var sw = mode === 2 ? 1.0 : 0.5, rows = Math.max(1, Math.round((t.d1 - t.d0) / (mode === 2 ? 1.1 : mode === 1 ? 0.5 : 0.8)));
      var fill = td.fill != null ? td.fill : sec.fill != null ? sec.fill : C.fill;
      var mix = td.mix != null ? td.mix : sec.mix || 0, v0 = (runIdx * 8 + j) * 128;
      var crF = [fill, mode, mix], crB = [fill * (last && j > 0 ? 0.8 : 1), mode, mix];
      var U0 = cum((t.d0 + t.d1) / 2), U1 = U0, prev = j > 0 ? T[j - 1] : null;
      for (k = 0; k < m; k++) {
        var A = S[k], B = S[k + 1];
        C.g.c.cquad(pt(A, t.d0, t.y0), pt(B, t.d0, t.y0), pt(B, t.d1, t.y1), pt(A, t.d1, t.y1),
          [U0[k] / sw, v0, U0[k + 1] / sw, v0, U1[k + 1] / sw, v0 + rows, U1[k] / sw, v0 + rows], seat, crF, crB);
        if (j === 0) {
          G.quad(pt(A, t.d0, 0), pt(B, t.d0, 0), pt(B, t.d0, t.y0 + 0.05), pt(A, t.d0, t.y0 + 0.05), sh(wallC, 0.7), sh(wallC, 0.7), wallC, wallC);
        } else {
          var f1 = t.y0 + 0.4, f0 = t.y0 - 1.2, f2 = f0 - 0.5, df = t.d0 - 0.06;
          G.quad(pt(A, df, f0), pt(B, df, f0), pt(B, df, f1), pt(A, df, f1), fascC);
          G.quad(pt(A, df, f2), pt(B, df, f2), pt(B, df, f0), pt(A, df, f0), accent);
          C.g.e.quad(pt(A, df, f2), pt(B, df, f2), pt(B, t.d1, t.y1 - 1.7), pt(A, t.d1, t.y1 - 1.7), sh(underC, C.bake * 1.6), sh(underC, C.bake * 1.6), sh(underC, C.bake * 0.5), sh(underC, C.bake * 0.5));
          var gy0 = prev.y1 + 1.0, gy1 = f2 + (prev.d1 - t.d0) * t.rake - 0.1;
          G.quad(pt(A, prev.d1, prev.y1), pt(B, prev.d1, prev.y1), pt(B, prev.d1, gy0), pt(A, prev.d1, gy0), conc);
          if (gy1 - gy0 > 0.5 && prev.d1 < t.d1) C.g.e.quad(pt(A, prev.d1, gy0), pt(B, prev.d1, gy0), pt(B, prev.d1, gy1), pt(A, prev.d1, gy1), C.glow, C.glow, sh(C.glow, 0.6), sh(C.glow, 0.6));
        }
        if (last) {
          G.quad(pt(A, t.d1, t.y1), pt(B, t.d1, t.y1), pt(B, prof.back, t.y1), pt(A, prof.back, t.y1), conc);
          G.quad(pt(A, prof.back, 0), pt(B, prof.back, 0), pt(B, prof.back, prof.top), pt(A, prof.back, prof.top), sh(facC, 0.6), sh(facC, 0.6), facC, facC);
          if (prof.top > 15 && sec.windows !== false) {
            var wy = prof.top * 0.42;
            C.g.e.quad(pt(A, prof.back + 0.08, wy), pt(B, prof.back + 0.08, wy), pt(B, prof.back + 0.08, wy + 2.4), pt(A, prof.back + 0.08, wy + 2.4), C.glass);
          }
        }
      }
    }
    if (!closed) for (k = 0; k <= m; k += m) {
      var s = S[k];
      for (j = 0; j < T.length; j++) { t = T[j]; G.quad(pt(s, t.d0, t.y0), pt(s, t.d1, t.y1), pt(s, t.d1, 0), pt(s, t.d0, 0), facC, facC, sh(facC, 0.6), sh(facC, 0.6)); }
      t = T[T.length - 1];
      G.quad(pt(s, t.d1, prof.top), pt(s, prof.back, prof.top), pt(s, prof.back, 0), pt(s, t.d1, 0), facC, facC, sh(facC, 0.6), sh(facC, 0.6));
    }
    buildRoof(C, sec, S, closed, prof);
    return prof;
  }

  function buildRoof(C, sec, S, closed, prof) {
    var r = sec.roof; if (!r) return;
    var G = C.g.s, m = S.length - 1, k;
    var back = prof.back + (r.out != null ? r.out : 1.5), dF = Math.max(r.minD != null ? r.minD : 0.8, back - (r.cover || prof.back * 0.7));
    var rise = r.rise || 5, tilt = r.tilt || 0, th = r.thick || 1.0, gable = r.type === 'gable', dM = (dF + back) / 2;
    var col = rgb(r.col || 0xe6e8ea), under = rgb(r.under || 0x9a9ea6), edge = rgb(r.edge || r.col || 0xf2f2f2), facC = rgb(sec.facade || 0x8a8e94);
    var colF = r.clear ? mixc(col, rgb(0xbfd6e2), 0.75) : col, underF = r.clear ? mixc(under, rgb(0x9fb4c0), 0.7) : under, steel = rgb(r.steel || 0xdfe2e6);
    function yb(q) { return prof.top - 1.1 + rise + (r.archB || 0) * Math.sin(Math.PI * q / m); }
    function yf(q) { return yb(q) + tilt + (r.arch || 0) * Math.sin(Math.PI * q / m) + (r.wave ? r.wave * ((q & 1) ? 1 : -1) * 0.5 : 0); }
    function yr(q) { return Math.max(yb(q), yf(q)) + (r.ridge || 3.2); }
    var ks = Math.max(1, Math.round((r.truss || 10) / C.step)), ls = Math.max(1, Math.round(24 / C.step));
    for (k = 0; k < m; k++) {
      var A = S[k], B = S[k + 1], fa = yf(k), fb = yf(k + 1), ba = yb(k), bb = yb(k + 1);
      if (gable) {
        var ra = yr(k), rb = yr(k + 1);
        G.quad(pt(A, dF, fa), pt(B, dF, fb), pt(B, dM, rb), pt(A, dM, ra), sh(col, 0.92), sh(col, 0.92), col, col);
        G.quad(pt(A, dM, ra), pt(B, dM, rb), pt(B, back, bb), pt(A, back, ba), col, col, sh(col, 0.8), sh(col, 0.8));
        C.g.e.quad(pt(A, dF, fa - 0.05), pt(B, dF, fb - 0.05), pt(B, back, bb - 0.05), pt(A, back, ba - 0.05), sh(under, C.bake * 1.3), sh(under, C.bake * 1.3), sh(under, C.bake * 0.5), sh(under, C.bake * 0.5));
        G.quad(pt(A, dF, fa - 0.7), pt(B, dF, fb - 0.7), pt(B, dF, fb), pt(A, dF, fa), edge);
      } else {
        G.quad(pt(A, dF, fa + th), pt(B, dF, fb + th), pt(B, back, bb + th), pt(A, back, ba + th), colF, colF, col, col);
        C.g.e.quad(pt(A, dF, fa), pt(B, dF, fb), pt(B, back, bb), pt(A, back, ba), sh(underF, C.bake * 1.5), sh(underF, C.bake * 1.5), sh(under, C.bake * 0.55), sh(under, C.bake * 0.55));
        G.quad(pt(A, dF, fa), pt(B, dF, fb), pt(B, dF, fb + th), pt(A, dF, fa + th), edge);
        G.quad(pt(A, back, ba), pt(B, back, bb), pt(B, back, bb + th), pt(A, back, ba + th), sh(col, 0.75));
      }
      if (r.openBack !== true) G.quad(pt(A, prof.back, prof.top), pt(B, prof.back, prof.top), pt(B, prof.back, bb), pt(A, prof.back, ba), sh(facC, 0.8), sh(facC, 0.8), sh(facC, 0.55), sh(facC, 0.55));
      if (k % ks === (ks >> 1) || (k === 0 && !closed)) {
        if (gable || r.posts) { var pd = dF + 0.6; G.beam(pt(A, pd, surfY(prof, pd)), pt(A, pd, fa), 0.35, 0.35, steel); }
        if (!gable && r.truss !== 0) {
          var mh = r.mast != null ? r.mast : 3.5;
          G.beam(pt(A, back - 0.5, ba + th + mh), pt(A, dF + 0.8, fa + th + 0.25), 0.45, 0.6, steel);
          G.beam(pt(A, back - 0.5, ba + th), pt(A, back - 0.5, ba + th + mh), 0.5, 0.5, steel);
        }
        G.beam(pt(A, back - 0.4, 0), pt(A, back - 0.4, ba), 0.7, 0.7, sh(facC, 0.9), sh(facC, 0.9));
      }
      if ((sec.roofLights || C.def.roofLights) && k % ls === (ls >> 1)) {
        var ly = fa - 0.45, a0 = pt(A, dF + 0.15, ly), hs = Math.min(2.2, C.step * 0.45);
        var tx = (B.x - A.x), tz = (B.z - A.z), tl = Math.hypot(tx, tz) || 1; tx = tx / tl * hs; tz = tz / tl * hs;
        C.g.e.quad([a0[0] - tx, ly - 0.35, a0[2] - tz], [a0[0] + tx, ly - 0.35, a0[2] + tz], [a0[0] + tx, ly + 0.35, a0[2] + tz], [a0[0] - tx, ly + 0.35, a0[2] - tz], C.lamp);
        C.lights.push({ x: a0[0], y: ly, z: a0[2] });
      }
    }
    if (!closed) for (k = 0; k <= m; k += m) {
      var s = S[k];
      if (gable) { G.tri(pt(s, dF, yf(k)), pt(s, back, yb(k)), pt(s, dM, yr(k)), edge); }
      else G.quad(pt(s, dF, yf(k)), pt(s, back, yb(k)), pt(s, back, yb(k) + th), pt(s, dF, yf(k) + th), edge);
    }
    prof.roof = { dF: dF, th: gable ? 0.3 : th, yf: yf(m >> 1), yTop: yb(m >> 1) + (gable ? 0 : th) };
  }
  Geo.prototype.cquad = function (a, b, c, d, uvs, seat, crF, crB) {
    this.quad(a, b, c, d);
    for (var k = 0; k < 4; k++) { var cr = k < 2 ? crF : crB; this.uv.push(uvs[k * 2], uvs[k * 2 + 1]); this.a1.push(seat[0], seat[1], seat[2]); this.a2.push(cr[0], cr[1], cr[2]); }
  };

  /* ---------- towers, screens, flags, features ---------- */
  function nearest(C, ang) {
    var best = 0, bd = 1e9;
    for (var i = 0; i < C.P.length; i++) { var d = Math.abs((((C.P[i].ang - ang) % 360) + 540) % 360 - 180); if (d < bd) { bd = d; best = i; } }
    return C.P[best];
  }
  function tower(C, o) {
    var S = nearest(C, o.a), G = C.g.s, h = o.h || 50, base = pt(S, o.d || 40, 0), lean = o.lean || 0;
    var fl = Math.hypot(base[0], base[2]) || 1, fx = -base[0] / fl, fz = -base[2] / fl;
    var top = [base[0] + fx * lean, h, base[2] + fz * lean], steel = rgb(o.col || 0xb9bec4), w = o.w || 9, hh = o.hh || 6, pw = o.pw || 1.5;
    if (o.lattice) {
      var rx = -fz, rz = fx, sp = pw * 1.6;
      for (var q = 0; q < 4; q++) { var ax = (q & 1 ? 1 : -1) * sp, az = (q & 2 ? 1 : -1) * sp; G.beam([base[0] + rx * ax + fx * az, 0, base[2] + rz * ax + fz * az], [top[0] + rx * ax * 0.25 + fx * az * 0.25, h - hh * 0.5, top[2] + rz * ax * 0.25 + fz * az * 0.25], 0.4, 0.4, steel); }
      for (q = 1; q < 6; q++) { var ty = (h - hh * 0.5) * q / 6, kk = 1 - 0.75 * q / 6, cx = base[0] + (top[0] - base[0]) * q / 6, cz = base[2] + (top[2] - base[2]) * q / 6; G.box(cx, ty, cz, sp * 2 * kk, 0.3, sp * 2 * kk, Math.atan2(rz, rx), steel, 1); }
    } else G.beam(base, [top[0], h - hh * 0.4, top[2]], pw, pw, sh(steel, 0.8), steel);
    var t = 0.3, ct = Math.cos(t), st = Math.sin(t), r = [-fz, 0, fx], u = [fx * st, ct, fz * st];
    function hp(a, b, f) { return [top[0] + fx * f + r[0] * a * w / 2 + u[0] * b * hh / 2, top[1] + u[1] * b * hh / 2, top[2] + fz * f + r[2] * a * w / 2 + u[2] * b * hh / 2]; }
    G.quad(hp(-1, -1, 0), hp(1, -1, 0), hp(1, 1, 0), hp(-1, 1, 0), sh(steel, 0.5));
    var nx = Math.max(2, Math.round(w / 2.2)), ny = Math.max(2, Math.round(hh / 1.6));
    for (var i = 0; i < nx; i++) for (var j = 0; j < ny; j++) {
      var a0 = -1 + 2 * (i + 0.12) / nx, a1 = -1 + 2 * (i + 0.88) / nx, b0 = -1 + 2 * (j + 0.15) / ny, b1 = -1 + 2 * (j + 0.85) / ny;
      C.g.e.quad(hp(a0, b0, 0.25), hp(a1, b0, 0.25), hp(a1, b1, 0.25), hp(a0, b1, 0.25), C.lamp);
    }
    C.lights.push({ x: top[0] + fx * 0.5, y: top[1], z: top[2] + fz * 0.5 });
  }
  function screen(C, o) {
    var S = nearest(C, o.a), c = pt(S, o.d, o.y), w = o.w || 16, h = o.h || 8, tx = -S.nz, tz = S.nx, G = C.g.s;
    G.box(c[0], c[1], c[2], w + 1.2, h + 1.2, 1.2, Math.atan2(tz, tx), rgb(0x1b1d21), 1);
    var fx = c[0] - S.nx * 0.66, fz = c[2] - S.nz * 0.66;
    C.g.scr.uquad([fx - tx * w / 2, c[1] - h / 2, fz - tz * w / 2], [fx + tx * w / 2, c[1] - h / 2, fz + tz * w / 2], [fx + tx * w / 2, c[1] + h / 2, fz + tz * w / 2], [fx - tx * w / 2, c[1] + h / 2, fz - tz * w / 2]);
    if (o.legs !== false) for (var k = -1; k <= 1; k += 2) G.beam([c[0] + tx * w * 0.35 * k + S.nx * 0.5, 0, c[2] + tz * w * 0.35 * k + S.nz * 0.5], [c[0] + tx * w * 0.35 * k + S.nx * 0.5, c[1] - h / 2, c[2] + tz * w * 0.35 * k + S.nz * 0.5], 0.7, 0.7, rgb(0x6d7278));
  }
  function flag(C, p, hgt, col) {
    var G = C.g.s, F = C.g.f, top = p[1] + hgt;
    G.beam(p, [p[0], top, p[2]], 0.14, 0.14, rgb(0xeeeeee));
    var fw = 3.0, fh = 1.8, n = 4;
    for (var k = 0; k < n; k++) {
      var x0 = p[0] + fw * k / n, x1 = p[0] + fw * (k + 1) / n;
      F.quad([x0, top - fh, p[2]], [x1, top - fh, p[2]], [x1, top, p[2]], [x0, top, p[2]], col);
      F.uv.push(k / n, 0, (k + 1) / n, 0, (k + 1) / n, 1, k / n, 1);
    }
  }
  function tree(G, x, z, h, r, col, rnd) {
    var n = 6, ph = rnd() * 6.3, cd = sh(col, 0.5), r1 = [], r2 = [], k;
    for (k = 0; k < n; k++) {
      var a = ph + k / n * 6.283, rr = r * (0.85 + rnd() * 0.3);
      r1.push([x + Math.cos(a) * rr, h * (0.42 + rnd() * 0.08), z + Math.sin(a) * rr]);
      r2.push([x + Math.cos(a + 0.5) * rr * 0.62, h * (0.8 + rnd() * 0.06), z + Math.sin(a + 0.5) * rr * 0.62]);
    }
    for (k = 0; k < n; k++) {
      var k2 = (k + 1) % n, c1 = sh(col, 0.72 + 0.3 * ((k % 3) / 3)), c2 = sh(col, 1.0 + 0.3 * ((k % 3) / 3));
      G.tri(r1[k2], r1[k], [x, h * 0.2, z], cd);
      G.quad(r1[k], r1[k2], r2[k2], r2[k], c1);
      G.tri(r2[k], r2[k2], [x, h, z], c2);
    }
    G.beam([x, 0, z], [x, h * 0.3, z], h * 0.05, h * 0.05, rgb(0x4a3a2a));
  }
  var FEATURES = {
    /* heritage-style manual scoreboard building */
    board: function (C, o) {
      var S = nearest(C, o.a), c = pt(S, o.d, 0), w = o.w || 26, h = o.h || 12, y0 = o.y || 0, tx = -S.nz, tz = S.nx, G = C.g.s;
      var rot = Math.atan2(tz, tx), wallc = rgb(o.col || 0xe8e0c8), face = rgb(0x16261c);
      G.box(c[0], y0 / 2, c[2], w * 0.9, y0 + 0.1, 5, rot, sh(wallc, 0.8));
      G.box(c[0], y0 + h / 2, c[2], w, h, 6, rot, wallc, 0.85);
      function fp(a, b) { return [c[0] - S.nx * 3.06 + tx * a * w / 2, y0 + h * b, c[2] - S.nz * 3.06 + tz * a * w / 2]; }
      G.quad(fp(-0.94, 0.1), fp(0.94, 0.1), fp(0.94, 0.9), fp(-0.94, 0.9), face);
      var rnd = rng(77), white = rgb(0xe9e9e2);
      for (var r = 0; r < 6; r++) for (var q = 0; q < 2; q++) {
        var x0 = q ? 0.08 : -0.88, len = 0.25 + rnd() * 0.5, yy = 0.18 + r * 0.115;
        var a = [c[0] - S.nx * 3.1, 0, c[2] - S.nz * 3.1];
        G.quad([a[0] + tx * x0 * w / 2, y0 + h * yy, a[2] + tz * x0 * w / 2], [a[0] + tx * (x0 + len * 0.8) * w / 2, y0 + h * yy, a[2] + tz * (x0 + len * 0.8) * w / 2],
          [a[0] + tx * (x0 + len * 0.8) * w / 2, y0 + h * (yy + 0.06), a[2] + tz * (x0 + len * 0.8) * w / 2], [a[0] + tx * x0 * w / 2, y0 + h * (yy + 0.06), a[2] + tz * x0 * w / 2], white);
      }
      var rc = rgb(o.roof || 0x8a3b2e), e0 = fp(-1.04, 1), e1 = fp(1.04, 1), bk = 6.4;
      var b0 = [e0[0] + S.nx * bk, e0[1], e0[2] + S.nz * bk], b1 = [e1[0] + S.nx * bk, e1[1], e1[2] + S.nz * bk];
      var r0 = [(e0[0] + b0[0]) / 2, e0[1] + 3, (e0[2] + b0[2]) / 2], r1 = [(e1[0] + b1[0]) / 2, e1[1] + 3, (e1[2] + b1[2]) / 2];
      G.quad(e0, e1, r1, r0, rc); G.quad(r0, r1, b1, b0, sh(rc, 0.8)); G.tri(e0, b0, r0, wallc); G.tri(e1, b1, r1, wallc);
      G.box(c[0], y0 + h + 4.5, c[2], 1.6, 3.4, 1.6, rot, wallc); flag(C, [c[0], y0 + h + 6, c[2]], 5, rgb(0xd8b020));
    },
    /* small clock turret / cupola on a pavilion roof */
    cupola: function (C, o) {
      var S = nearest(C, o.a), c = pt(S, o.d, o.y), G = C.g.s, rc = rgb(o.roof || 0x2f6b4a), s = o.s || 3;
      G.box(c[0], c[1] + s * 0.6, c[2], s, s * 1.2, s, Math.atan2(S.nx, -S.nz), rgb(0xe9e4d4));
      var y = c[1] + s * 1.2, a = [c[0] - s * 0.7, y, c[2] - s * 0.7], b = [c[0] + s * 0.7, y, c[2] - s * 0.7], d = [c[0] - s * 0.7, y, c[2] + s * 0.7], e = [c[0] + s * 0.7, y, c[2] + s * 0.7], t = [c[0], y + s * 1.1, c[2]];
      G.tri(a, b, t, rc); G.tri(b, e, t, sh(rc, 0.85)); G.tri(e, d, t, rc); G.tri(d, a, t, sh(rc, 0.85));
      flag(C, t, 4, rgb(0xf0f0f0));
    },
    /* row of big trees just behind a stand or bank */
    trees: function (C, o) {
      var rnd = rng(o.seed || 5), n = o.n || 8;
      for (var k = 0; k < n; k++) {
        var S = nearest(C, o.a0 + (o.a1 - o.a0) * (k + rnd() * 0.6) / n), p = pt(S, o.d + rnd() * (o.spread || 6), 0), h = (o.h || 16) * (0.8 + rnd() * 0.4);
        tree(C.g.s, p[0], p[2], h + (o.y || 0), h * 0.5, mixc(rgb(0x2f5a2a), rgb(0x4d7a33), rnd()), rnd);
      }
    },
    /* plain long building (train shed, indoor centre, old wall) */
    block: function (C, o) {
      var S = nearest(C, o.a), c = pt(S, o.d, 0);
      C.g.s.box(c[0], (o.h || 10) / 2, c[2], o.w || 60, o.h || 10, o.dp || 14, Math.atan2(S.nx, -S.nz), rgb(o.col || 0x8c8478), 0.7);
    }
  };

  function cameraDeck(C) {
    var best = null, bx = 1e9, i, k;
    for (i = 0; i < C.runs.length; i++) for (k = 0; k < C.runs[i].S.length; k++) { var s = C.runs[i].S[k]; if (s.z > 0 && Math.abs(s.x) < bx) { bx = Math.abs(s.x); best = { run: C.runs[i], s: s }; } }
    var prof = best.run.prof, sec = best.run.sec, S = best.s, T = prof.tiers, d, y, pick = null;
    for (k = 1; k < T.length; k++) if (T[k].y0 >= 12 && T[k].y0 <= 34) pick = T[k];
    if (pick) { d = pick.d0 + 0.6; y = pick.y0 + 2.4; }
    else if (prof.roof) {                       // TV gantry on the front edge of the roof
      d = prof.roof.dF + 0.9; y = Math.max(prof.roof.yf + prof.roof.th + 2.1, 15);
      var gp = pt(S, d + 1.2, 0), gs = rgb(0x7d8288), gy = prof.roof.yf + prof.roof.th;
      for (k = -1; k <= 1; k += 2) C.g.s.beam([gp[0] + k * 2.2, gy, gp[2]], [gp[0] + k * 2.2, y - 1.6, gp[2]], 0.2, 0.2, gs);
    }
    else {
      d = T.length ? prof.back + 1.5 : prof.front + 7; y = Math.max(prof.top + 3, 16);
      var G = C.g.s, c = pt(S, d, 0), st = rgb(0x7d8288);
      for (k = 0; k < 4; k++) G.beam([c[0] + (k & 1 ? 2 : -2), 0, c[2] + (k & 2 ? 1.5 : -1.5)], [c[0] + (k & 1 ? 2 : -2), y - 1.6, c[2] + (k & 2 ? 1.5 : -1.5)], 0.25, 0.25, st);
    }
    var p = pt(S, d, y);
    C.g.s.box(p[0], y - 1.75, p[2] + 1, 5, 0.3, 3.4, 0, rgb(0x30343a), 1);
    return { x: p[0], y: y, z: p[2] };
  }

  /* ---------- surroundings: apron, plaza, ground to the horizon, buildings, trees, hills, water ---------- */
  function surroundings(C) {
    var def = C.def, env = def.env || {}, G = C.g.s, P = C.P, n = P.length, rnd = rng(hashStr(def.id) + 9), i, k;
    var apron = rgb(def.apron === 'grass' ? 0x3f7d35 : (def.apronCol || 0x66706a)), plaza = rgb(env.plaza || 0x68696b);
    var ground = rgb(env.ground || 0x3f5434), far = rgb(env.far || 0x55664f), water = rgb(0x2f5f7c), waterF = rgb(0x6d93a8), R3 = 0, RF = 1800, PO = 30;
    for (i = 0; i < C.runs.length; i++) PO = Math.max(PO, C.runs[i].prof.back + 13);
    for (i = 0; i < n; i++) R3 = Math.max(R3, Math.hypot(P[i].x + P[i].nx * PO, P[i].z + P[i].nz * PO) + 30);
    function rad(s, R) { var p = pt(s, PO, 0), l = Math.hypot(p[0], p[2]); return [p[0] / l * R, -0.03, p[2] / l * R]; }
    function inW(a) { return env.water && inRange(a, env.water); }
    for (i = 0; i < n; i++) {
      var A = P[i], B = P[(i + 1) % n], fr = C.segFront[i], w = inW(A.ang) && inW(B.ang);
      G.quad(pt(A, 0.25, -0.03), pt(B, 0.25, -0.03), pt(B, fr, -0.03), pt(A, fr, -0.03), apron);
      G.quad(pt(A, fr, -0.03), pt(B, fr, -0.03), pt(B, PO, -0.03), pt(A, PO, -0.03), plaza);
      G.quad(pt(A, PO, -0.03), pt(B, PO, -0.03), rad(B, R3), rad(A, R3), plaza, plaza, ground, ground);
      G.quad(rad(A, R3), rad(B, R3), rad(B, RF), rad(A, RF), w ? water : ground, w ? water : ground, w ? waterF : far, w ? waterF : far);
    }
    var type = env.type || 'suburb', qk = C.q === 'low' ? 0.45 : C.q === 'medium' ? 0.7 : 1;
    var nb = Math.round((type === 'city' ? 120 : type === 'suburb' ? 80 : 16) * qk);
    var gridRot = rnd() * 1.5; var pal = [0x8d8a84, 0x9a9690, 0x77797d, 0xa39a8a, 0x6e7378, 0xb0a99c, 0x8a7466];
    for (k = 0; k < nb; k++) {
      var a = rnd() * 360, R = R3 + 12 + Math.pow(rnd(), 1.4) * 620, sky = env.skyline && inRange(a, env.skyline) && R > 330;
      if (inW(a)) continue;
      var h = sky ? 45 + rnd() * rnd() * 150 : type === 'city' ? 8 + rnd() * 24 : 4 + rnd() * 6, bw = sky ? 22 + rnd() * 18 : 12 + rnd() * 22;
      var col = rgb(pal[(rnd() * pal.length) | 0]); if (sky) col = mixc(col, rgb(0x8fa3b5), 0.5);
      G.box(Math.cos(a * D2R) * R, h / 2, Math.sin(a * D2R) * R, bw, h, bw * (0.6 + rnd() * 0.8), gridRot + (rnd() < 0.8 ? 0 : rnd() * 3), col, 0.6);
    }
    var nt = Math.round(170 * (env.trees != null ? env.trees : 0.5) * qk);
    for (k = 0; k < nt; k++) {
      a = rnd() * 360; R = R3 - 20 + Math.pow(rnd(), 1.3) * 560; if (inW(a)) continue;
      h = 8 + rnd() * 9; tree(G, Math.cos(a * D2R) * R, Math.sin(a * D2R) * R, h, h * 0.45, mixc(rgb(0x2c5428), rgb(0x55803a), rnd()), rnd);
    }
    function ridge(a0, a1, hgt, R, c0, c1, seed, win) {
      var r2 = rng(seed), ph = [r2() * 6.3, r2() * 6.3, r2() * 6.3], st = C.q === 'low' ? 5 : 2.5, prev = null;
      for (var a = a0; a <= a1 + 0.01; a += st) {
        var f = (a - a0) / (a1 - a0), wv = win ? Math.pow(Math.sin(Math.PI * f), 0.6) : 1;
        var hh = hgt * wv * (0.55 + 0.25 * Math.sin(a * 0.05 + ph[0]) + 0.14 * Math.sin(a * 0.13 + ph[1]) + 0.06 * Math.sin(a * 0.31 + ph[2]));
        var ca = Math.cos(a * D2R), sa = Math.sin(a * D2R), cur = { b: [ca * R, -1, sa * R], t: [ca * (R + 220), Math.max(1, hh), sa * (R + 220)], k: [ca * (R + 500), -1, sa * (R + 500)] };
        if (prev) { G.quad(prev.b, cur.b, cur.t, prev.t, c0, c0, c1, c1); G.quad(prev.t, cur.t, cur.k, prev.k, c1, c1, c0, c0); }
        prev = cur;
      }
    }
    if (env.mountains) {
      var mo = env.mountains;
      ridge(mo[0], mo[1], mo[2], 820, rgb(0x4a5f46), rgb(0x6b7770), 31, true);
      ridge(mo[0] - 12, mo[1] + 12, mo[2] * 1.5, 1150, rgb(0x66777a), rgb(0x8c9aa3), 57, true);
    }
    if (env.hills) ridge(0, 360, env.hills, 900, mixc(ground, far, 0.6), rgb(env.hillCol || 0x6f8068), 91, false);
    // trees behind open fences / banks that asked for them
    for (i = 0; i < C.gaps.length; i++) {
      var gp = C.gaps[i]; if (!gp.sec.trees) continue;
      for (k = 0; k < gp.S.length; k += Math.max(1, Math.round(7 / C.step))) {
        var p = pt(gp.S[k], 12 + rnd() * 10, 0); h = 11 + rnd() * 8;
        tree(G, p[0], p[2], h, h * 0.5, mixc(rgb(0x2c5428), rgb(0x55803a), rnd()), rnd);
      }
    }
  }

  /* ---------- materials ---------- */
  var CROWD_FRAG = [
    'vec2 cuv = vMapUv; vec2 cell = floor(cuv); vec2 cf = fract(cuv);',
    'float h1 = irHash(cell), h2 = irHash(cell + 17.31), h3 = irHash(cell + 43.77);',
    'float cmode = vCrowd.y, crow = mod(cell.y, 128.0), seatM = step(cmode, 0.5);',
    'float aisle = seatM * step(mod(cell.x + 2800.0, 28.0), 0.99);',
    'float vom = seatM * step(abs(mod(cell.x + 2800.0, 56.0) - 14.0), 2.6) * step(abs(crow - 8.0), 1.6);',
    'float occ = step(h1, vCrowd.x) * (1.0 - aisle) * (1.0 - vom);',
    'float cheer = step(h2, uExcite * (0.25 + 0.75 * max(0.0, sin(uTime * 2.3 + h3 * 6.283 + cell.x * 0.21))));',
    'float bob = (0.025 + 0.09 * uExcite) * sin(uTime * (1.5 + 3.5 * h3) * (0.5 + uExcite) + h2 * 40.0);',
    'vec2 tuv = vec2((clamp(cf.x, 0.03, 0.97) + cheer) * 0.5, clamp(cf.y + bob, 0.03, 0.97));',
    'vec4 ct = textureGrad(map, tuv, dFdx(cuv) * vec2(0.5, 1.0), dFdy(cuv) * vec2(0.5, 1.0));',
    'float zone = irHash(floor(cell / vec2(11.0, 6.0)) + 7.7);',
    'float pHome = uBias.x + 0.5 * step(zone, uBias.z), pAway = uBias.y + 0.45 * step(1.0 - uBias.w, zone);',
    'vec3 cloth; float gsel = fract(h3 * 7.13);',
    'if (h2 < pHome) cloth = h3 < 0.62 ? uHomeA : uHomeB;',
    'else if (h2 < pHome + pAway) cloth = h3 < 0.62 ? uAwayA : uAwayB;',
    'else cloth = gsel < 0.26 ? vec3(0.025, 0.03, 0.04) : gsel < 0.46 ? vec3(0.07, 0.09, 0.14) : gsel < 0.62 ? vec3(0.22, 0.23, 0.25) : gsel < 0.72 ? vec3(0.55, 0.55, 0.52) : gsel < 0.80 ? vec3(0.32, 0.06, 0.05) : gsel < 0.89 ? vec3(0.08, 0.17, 0.36) : gsel < 0.95 ? vec3(0.36, 0.30, 0.21) : vec3(0.14, 0.21, 0.10);',
    'cloth *= 0.65 + 0.45 * h1;',
    'vec3 skin = mix(vec3(0.80, 0.58, 0.46), vec3(0.36, 0.22, 0.15), step(0.8, fract(h3 * 3.7)));',
    'vec3 seat = vSeat; float sv = irHash(cell + 3.3);',
    'if (vCrowd.z > 0.5) seat = sv < 0.34 ? seat : sv < 0.67 ? seat.brg * 0.9 + 0.05 : vec3(0.50, 0.40, 0.12);',
    'vec3 base = cmode < 0.5 ? seat * (0.30 + 0.70 * ct.r) : cmode < 1.5 ? seat * (0.78 + 0.22 * step(0.45, cf.y)) : seat * (0.82 + 0.36 * irHash(floor(cuv * 2.0)));',
    'base = mix(base, vec3(0.17, 0.175, 0.18) * (0.75 + 0.25 * step(0.5, cf.y)), aisle); base = mix(base, vec3(0.02), vom);',
    'vec3 person = (cloth * ct.g + skin * ct.b) * (0.45 + 0.55 * ct.r) * (0.55 + 0.45 * smoothstep(0.0, 0.45, cf.y));',
    'diffuseColor.rgb = mix(base, person, clamp(ct.g + ct.b, 0.0, 1.0) * occ);',
    'float flash = uNight * occ * step(0.9994 - 0.0012 * uExcite, irHash(cell + floor(uTime * 9.0)));',
    'totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.10 + vec3(flash * 4.0);'
  ].join('\n');
  function makeCrowdMaterial(tex, U) {
    var m = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    m.onBeforeCompile = function (s) {
      for (var k in U) s.uniforms[k] = U[k];
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSeat; attribute vec3 aCrowd; varying vec3 vSeat; varying vec3 vCrowd;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeat = aSeat; vCrowd = aCrowd;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSeat; varying vec3 vCrowd; uniform float uTime, uExcite, uNight; uniform vec3 uHomeA, uHomeB, uAwayA, uAwayB; uniform vec4 uBias;\n' +
        'float irHash(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }')
        .replace('#include <map_fragment>', CROWD_FRAG);
    };
    m.customProgramCacheKey = function () { return 'ir-crowd'; };
    return m;
  }
  function makeFlagMaterial(U) {
    var m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.onBeforeCompile = function (s) {
      s.uniforms.uTime = U.uTime; s.uniforms.uExcite = U.uExcite;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uExcite;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat fw = uv.x * (0.35 + 0.25 * uExcite); float fp = position.x * 0.7 + position.z * 0.3;\ntransformed.z += sin(uv.x * 5.0 - uTime * 5.0 + fp) * fw; transformed.y += cos(uv.x * 4.0 - uTime * 4.0 + fp) * fw * 0.3 - uv.x * 0.25;');
    };
    m.customProgramCacheKey = function () { return 'ir-flag'; };
    return m;
  }

  /* ---------- build ---------- */
  var GAP = { tiers: [] };
  function build(def, opt) {
    opt = opt || {};
    var quality = opt.quality || 'high', time = opt.time || 'day', night = time === 'night', dusk = time === 'dusk';
    var step = quality === 'low' ? 6 : quality === 'medium' ? 4 : 2.5, b = def.boundary;
    var P = sampleBoundary(b, step), n = P.length, i, k;
    for (i = 0; i < n; i++) P[i].ang = (Math.atan2(P[i].z, P[i].x) / D2R + 360) % 360;
    var lit = night ? 1 : dusk ? 0.6 : 0;
    var C = { def: def, P: P, step: step, q: quality, lights: [], gaps: [], runs: [], segFront: [], fill: def.fill != null ? def.fill : 0.93,
      g: { s: new Geo('col'), c: new Geo('crowd'), e: new Geo('col'), f: new Geo('col'), scr: new Geo('uv') },
      bake: night ? 0.16 : dusk ? 0.3 : 0.5,
      glow: mixc([0.05, 0.065, 0.08], [1.7, 1.35, 0.85], lit), glass: mixc([0.10, 0.14, 0.18], [0.95, 0.82, 0.55], lit), lamp: mixc([0.72, 0.74, 0.78], [7, 7, 6.4], lit) };
    var SR = sideRanges(b), secs = def.sectors || [], rg = [], segSec = [];
    for (k = 0; k < secs.length; k++) rg.push(secRange(secs[k], SR));
    for (i = 0; i < n; i++) {
      var A = P[i], B = P[(i + 1) % n], a = (Math.atan2(A.z + B.z, A.x + B.x) / D2R + 360) % 360, s = -1;
      for (k = 0; k < secs.length; k++) if (inRange(a, rg[k])) s = k;
      segSec.push(s); C.segFront.push(s >= 0 && secs[s].front != null ? secs[s].front : 4);
    }
    var start = -1;
    for (i = 0; i < n; i++) if (segSec[i] !== segSec[(i + n - 1) % n]) { start = i; break; }
    var closed = start < 0; if (closed) start = 0;
    var runIdx = 0;
    for (i = 0; i < n;) {
      var s0 = segSec[(start + i) % n], m = 1;
      while (i + m < n && segSec[(start + i + m) % n] === s0) m++;
      var S = []; for (k = 0; k <= m; k++) S.push(P[(start + i + k) % n]);
      var sec = s0 >= 0 ? secs[s0] : GAP, prof = buildRun(C, sec, S, closed, runIdx++);
      C.runs.push({ S: S, sec: sec, prof: prof, closed: closed });
      i += m;
    }
    // flags along the top of stands
    var fcols = [rgb(0x0a8a45), rgb(0xf4b81a), rgb(0xf2f2f2), rgb(0x0c2148), rgb(0xf58220)], fc = 0, fs = Math.max(1, Math.round((quality === 'low' ? 60 : 34) / step));
    for (i = 0; i < C.runs.length; i++) {
      var run = C.runs[i]; if (!run.prof.tiers.length || run.sec.flags === false) continue;
      var fy = run.prof.roof ? run.prof.roof.yTop : run.prof.top;
      for (k = fs >> 1; k < run.S.length; k += fs) flag(C, pt(run.S[k], run.prof.back - 0.4, fy), 6, fcols[fc++ % 5]);
    }
    (def.towers || []).forEach(function (o) { tower(C, o); });
    (def.screens || []).forEach(function (o) { screen(C, o); });
    (def.features || []).forEach(function (o) { if (FEATURES[o.f]) FEATURES[o.f](C, o); });
    var deck = cameraDeck(C);
    surroundings(C);

    var U = { uTime: { value: 0 }, uExcite: { value: 0.15 }, uNight: { value: night ? 1 : 0 }, uBias: { value: new THREE.Vector4(0.09, 0.04, 0.2, 0.07) },
      uHomeA: { value: new THREE.Color() }, uHomeB: { value: new THREE.Color() }, uAwayA: { value: new THREE.Color() }, uAwayB: { value: new THREE.Color() } };
    var aus = [0xf4b81a, 0x17603a], ire = [0x0a8a45, 0xe8e8e2], hc = opt.homeCode === 'IRE' ? ire : aus, ac = opt.homeCode === 'IRE' ? aus : ire;
    U.uHomeA.value.set(hc[0]); U.uHomeB.value.set(hc[1]); U.uAwayA.value.set(ac[0]); U.uAwayB.value.set(ac[1]);

    var group = new THREE.Group(); group.name = 'stadium:' + def.id;
    var texCrowd = makeCrowdTexture(), texScreen = makeScreenTexture(), mats = [], geos = [], tris = 0;
    function add(geo, mat, name) {
      mats.push(mat); if (!geo.nv) return null;
      var g = geo.build(), me = new THREE.Mesh(g, mat); me.name = name; me.frustumCulled = false; me.matrixAutoUpdate = false;
      geos.push(g); tris += geo.tris(); group.add(me); return me;
    }
    add(C.g.s, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'structure');
    add(C.g.c, makeCrowdMaterial(texCrowd, U), 'crowd');
    add(C.g.e, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'emissive');
    add(C.g.f, makeFlagMaterial(U), 'flags');
    var screenMat = new THREE.MeshBasicMaterial({ map: texScreen, color: new THREE.Color(night ? 1.5 : dusk ? 1.2 : 0.85, night ? 1.5 : dusk ? 1.2 : 0.85, night ? 1.5 : dusk ? 1.2 : 0.85) });
    var scr = add(C.g.scr, screenMat, 'screens');
    var target = 0.15, clock = 0;
    return {
      object3D: group, lightTowers: C.lights, cameraDeck: deck,
      screens: scr ? [scr] : [], screenMaterial: screenMat,
      stats: { meshes: group.children.length, triangles: tris },
      update: function (dt, t) {
        dt = (dt > 0 && dt < 1) ? dt : 0.016; clock = (typeof t === 'number' && isFinite(t)) ? t : clock + dt;
        U.uTime.value = clock % 3600; U.uExcite.value += (target - U.uExcite.value) * Math.min(1, dt * 2.5);
      },
      setExcitement: function (v) { v = +v; target = isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.15; },
      dispose: function () {
        for (var q = 0; q < geos.length; q++) geos[q].dispose();
        for (q = 0; q < mats.length; q++) { mats[q].dispose(); }
        texCrowd.dispose(); texScreen.dispose();
        if (group.parent) group.parent.remove(group);
      }
    };
  }
  IR.Stadium = { build: build };

  /* ---------- stadium definitions ----------
     Angles (degrees): 0 = right-hand end (+x), 90 = near/camera side (+z), 180 = left end, 270 = far side.
     Rectangular grounds may use side names instead: R, NR, N, NL, L, FL, F, FR (joined with '+', in increasing angle order). */
  function T(d, rake, o) { o = o || {}; o.d = d; o.rake = rake; return o; }
  function roof(cover, o) { o = o || {}; o.type = o.type || 'flat'; o.cover = cover; return o; }
  function tw4(d, h, o) { return [33, 147, 213, 327].map(function (a) { var t = { a: a, d: d, h: h }; for (var k in (o || {})) t[k] = o[k]; return t; }); }
  function twN(as, d, h, o) { return as.map(function (a) { var t = { a: a, d: d, h: h }; for (var k in (o || {})) t[k] = o[k]; return t; }); }
  var TER = { stand: true }, BANK = { grass: true, fill: 0.5 };
  function ter(d, rake, o) { o = o || {}; o.stand = true; return T(d, rake || 0.28, o); }
  function bank(d, rake, fill) { return T(d, rake || 0.2, { grass: true, fill: fill == null ? 0.5 : fill }); }
  var IRB = { hx: 79, hz: 51, r: 8 };

  IR.STADIUMS = [
    /* ================= AUSTRALIA ================= */
    { id: 'mcg', name: 'Melbourne Cricket Ground', city: 'Melbourne', country: 'AUS', capacity: 100024, boundary: { hx: 92, hz: 71, r: 65 }, apron: 'grass',
      sectors: [
        { at: [0, 360], seat: 0x4f6b74, facade: 0x8d8a86, tiers: [T(26, 0.3), T(10, 0.45), T(8, 0.5, { seat: 0x6a3a3a }), T(26, 0.62)], roof: roof(34, { rise: 6, tilt: 3, clear: true, mast: 6 }) },
        { at: [18, 162], seat: 0x56707c, facade: 0x9a968e, tiers: [T(27, 0.3), T(11, 0.46), T(30, 0.6, { gap: 5 })], roof: roof(30, { rise: 5.5, tilt: 2, mast: 4, col: 0xdfe3e6 }) } ],
      towers: twN([30, 90, 150, 210, 270, 330], 68, 80, { lean: 14, w: 14, hh: 9, pw: 2.4 }),
      screens: [{ a: 0, d: 52, y: 40, w: 26, h: 10 }, { a: 180, d: 52, y: 40, w: 26, h: 10 }],
      env: { type: 'city', skyline: [170, 260], trees: 0.9 } },
    { id: 'docklands', name: 'Docklands Stadium', city: 'Melbourne', country: 'AUS', capacity: 53359, boundary: { hx: 92, hz: 66, r: 57 }, apron: 'grass', roofLights: true,
      sectors: [ { at: [0, 360], seat: 0x34507a, facade: 0x9aa0a6, tiers: [T(24, 0.32), T(8, 0.45), T(22, 0.62, { gap: 5.5 })],
        roof: roof(99, { rise: 7, tilt: 7, clear: true, mast: 5, thick: 1.4, col: 0xd9dde0, truss: 14 }) } ],
      screens: [{ a: 0, d: 46, y: 34, w: 24, h: 9 }, { a: 180, d: 46, y: 34, w: 24, h: 9 }],
      env: { type: 'city', skyline: [230, 330], water: [60, 130], trees: 0.2 } },
    { id: 'adelaide', name: 'Adelaide Oval', city: 'Adelaide', country: 'AUS', capacity: 53583, boundary: { hx: 89, hz: 65, r: 50 }, apron: 'grass',
      sectors: [
        { at: [48, 90], seat: 0x2f5d8a, facade: 0xb9a98c, tiers: [T(22, 0.32), T(9, 0.45), T(20, 0.62, { gap: 5 })], roof: roof(28, { rise: 5, tilt: 1, arch: 7, archB: 5, col: 0xf1f1ee, mast: 2 }) },
        { at: [90, 132], seat: 0x2f5d8a, facade: 0xb9a98c, tiers: [T(22, 0.32), T(9, 0.45), T(20, 0.62, { gap: 5 })], roof: roof(28, { rise: 5, tilt: 1, arch: 7, archB: 5, col: 0xf1f1ee, mast: 2 }) },
        { at: [228, 312], seat: 0x2f5d8a, facade: 0xb9a98c, tiers: [T(22, 0.32), T(9, 0.45), T(22, 0.62, { gap: 5 })], roof: roof(30, { rise: 5, tilt: 1, arch: 9, archB: 6, col: 0xf1f1ee, mast: 2 }) },
        { at: [-44, 44], seat: 0x2f5d8a, facade: 0xb9a98c, tiers: [T(22, 0.32), T(9, 0.45), T(18, 0.6, { gap: 5 })], roof: roof(26, { rise: 5, tilt: 3, wave: 2.4, col: 0xf4f4f0, truss: 0 }) },
        { at: [140, 220], front: 5, tiers: [bank(20, 0.17, 0.75)], flags: false } ],
      towers: twN([46, 134, 226, 314], 54, 58, { w: 10, hh: 6, pw: 1.2 }),
      screens: [{ a: 152, d: 27, y: 12, w: 18, h: 8 }],
      features: [{ f: 'board', a: 186, d: 29, y: 4.5, w: 28, h: 12 }, { f: 'trees', a0: 146, a1: 216, d: 40, n: 9, h: 24, spread: 10 }],
      env: { type: 'city', skyline: [300, 60], trees: 1.2 } },
    { id: 'perth', name: 'Perth Stadium', city: 'Perth', country: 'AUS', capacity: 61266, boundary: { hx: 92, hz: 66, r: 57 }, apron: 'grass', roofLights: true,
      sectors: [ { at: [0, 360], seat: 0x4a4d52, facade: 0x8a6a48, tiers: [T(20, 0.3), T(9, 0.42), T(7, 0.45, { seat: 0x6b5a3a }), T(13, 0.55), T(17, 0.68)],
        roof: roof(36, { rise: 7, tilt: 4, clear: true, col: 0xf4f4f2, thick: 1.6, mast: 0, truss: 8, wave: 0.8 }) } ],
      screens: [{ a: 0, d: 40, y: 41, w: 30, h: 9 }, { a: 180, d: 40, y: 41, w: 30, h: 9 }],
      env: { type: 'city', skyline: [150, 215], water: [95, 250], trees: 0.5 } },
    { id: 'subiaco', name: 'Subiaco Oval', city: 'Perth', country: 'AUS', capacity: 43500, boundary: { hx: 89, hz: 65, r: 50 }, apron: 'grass',
      sectors: [
        { at: [0, 360], seat: 0x2a5aa0, mix: 1, facade: 0xa89880, tiers: [T(20, 0.3), T(16, 0.52, { over: 7 })], roof: roof(17, { rise: 4.5, tilt: 1.5, col: 0xcfd2d0, posts: true }) },
        { at: [232, 308], seat: 0x2a5aa0, mix: 1, facade: 0xa89880, tiers: [T(20, 0.3), T(9, 0.45), T(18, 0.62, { gap: 5 })], roof: roof(22, { rise: 5, tilt: 2, col: 0xdcdedc }) },
        { at: [160, 200], seat: 0x2a5aa0, mix: 1, facade: 0xa89880, tiers: [T(18, 0.3)] } ],
      towers: twN([40, 140, 220, 320], 50, 62, { lattice: true, w: 12, hh: 8 }),
      screens: [{ a: 180, d: 26, y: 13, w: 16, h: 8 }],
      env: { type: 'suburb', skyline: [330, 30], trees: 1.0 } },
    { id: 'gabba', name: 'The Gabba', city: 'Brisbane', country: 'AUS', capacity: 37478, boundary: { hx: 90, hz: 69, r: 58 }, apron: 'grass', roofLights: true,
      sectors: [ { at: [0, 360], seat: 0x8c2a3c, mix: 1, facade: 0x9a9da0, tiers: [T(20, 0.32), T(8, 0.45), T(19, 0.64, { gap: 5 })],
        roof: roof(24, { rise: 5.5, tilt: 3.5, col: 0xe9ebec, mast: 4, truss: 9 }) } ],
      towers: twN([45, 135, 225, 315], 46, 50, { w: 8, hh: 5, pw: 1.2 }),
      screens: [{ a: 0, d: 38, y: 33, w: 22, h: 8 }, { a: 180, d: 38, y: 33, w: 22, h: 8 }],
      env: { type: 'city', skyline: [200, 280], trees: 0.6 } },
    { id: 'scg', name: 'Sydney Cricket Ground', city: 'Sydney', country: 'AUS', capacity: 48000, boundary: { hx: 90, hz: 69, r: 58 }, apron: 'grass',
      sectors: [
        { at: [0, 360], seat: 0x2d6b4c, facade: 0x9c9a94, tiers: [T(20, 0.32), T(8, 0.45), T(18, 0.62, { gap: 5 })], roof: roof(24, { rise: 5.5, tilt: 2.5, col: 0xe6e8e8, mast: 5 }) },
        { at: [186, 188], tiers: [], fence: true },
        { at: [188, 220], seat: 0x2d6b4c, facade: 0xe6dcc0, fasc: 0xf0ead8, accent: 0x2f6b4a, tiers: [T(10, 0.3), T(8, 0.45, { gap: 3, over: 3 })], roof: roof(99, { type: 'gable', rise: 4.2, ridge: 4.5, col: 0x2f6b4a, edge: 0xf0ead8, minD: 2.5 }), windows: false, flags: false },
        { at: [220, 223], tiers: [], fence: true },
        { at: [223, 262], seat: 0x2d6b4c, facade: 0xe6dcc0, fasc: 0xf0ead8, accent: 0x2f6b4a, tiers: [T(11, 0.3), T(9, 0.45, { gap: 3, over: 3 }), T(6, 0.5, { gap: 3, over: 1 })], roof: roof(99, { type: 'gable', rise: 4.2, ridge: 5, col: 0x2f6b4a, edge: 0xf0ead8, minD: 2.5 }), windows: false, flags: false },
        { at: [262, 264], tiers: [], fence: true } ],
      towers: twN([20, 75, 130, 170, 290, 340], 50, 62, { w: 10, hh: 7, pw: 1.4 }),
      screens: [{ a: 0, d: 40, y: 32, w: 24, h: 9 }],
      features: [{ f: 'cupola', a: 204, d: 14, y: 19.5, s: 3 }, { f: 'cupola', a: 242, d: 14, y: 24.5, s: 3.6 }],
      env: { type: 'city', skyline: [120, 200], trees: 1.0 } },
    { id: 'showground', name: 'Sydney Showground Stadium', city: 'Sydney', country: 'AUS', capacity: 23500, boundary: { hx: 91, hz: 69, r: 60 }, apron: 'grass',
      sectors: [
        { at: [140, 400], seat: 0xd06a1c, facade: 0xa5a29c, tiers: [T(20, 0.34)], roof: roof(16, { rise: 5, tilt: 2, col: 0xe2e4e4 }) },
        { at: [40, 140], seat: 0xd06a1c, facade: 0xa5a29c, tiers: [T(18, 0.32), T(8, 0.45), T(18, 0.62, { gap: 5 })], roof: roof(28, { rise: 5, tilt: 1, arch: 6, archB: 3, col: 0xeceeee, mast: 3 }) },
        { at: [-12, 12], seat: 0xd06a1c, tiers: [T(12, 0.3)], flags: false } ],
      towers: twN([30, 150, 215, 325], 42, 52, { w: 9, hh: 6 }),
      screens: [{ a: 0, d: 22, y: 16, w: 30, h: 13 }],
      env: { type: 'suburb', trees: 0.8 } },
    { id: 'carrara', name: 'Carrara Stadium', city: 'Gold Coast', country: 'AUS', capacity: 22500, boundary: { hx: 91, hz: 69, r: 60 }, apron: 'grass', roofLights: true,
      sectors: [
        { at: [0, 360], seat: 0xb32a2a, mix: 1, facade: 0xb5b8ba, tiers: [T(22, 0.34)], roof: roof(20, { rise: 9, tilt: 2, wave: 1.6, col: 0xf3f3f0, truss: 0, openBack: true, posts: true }) },
        { at: [52, 128], seat: 0xb32a2a, mix: 1, facade: 0xb5b8ba, tiers: [T(20, 0.33), T(14, 0.58, { gap: 4 })], roof: roof(26, { rise: 5, tilt: 2, wave: 1.6, col: 0xf3f3f0, truss: 0 }) },
        { at: [232, 308], seat: 0xb32a2a, mix: 1, facade: 0xb5b8ba, tiers: [T(20, 0.33), T(14, 0.58, { gap: 4 })], roof: roof(26, { rise: 5, tilt: 2, wave: 1.6, col: 0xf3f3f0, truss: 0 }) } ],
      screens: [{ a: 0, d: 30, y: 16, w: 20, h: 8 }, { a: 180, d: 30, y: 16, w: 20, h: 8 }],
      env: { type: 'suburb', water: [150, 210], trees: 1.1 } },
    { id: 'kardinia', name: 'Kardinia Park', city: 'Geelong', country: 'AUS', capacity: 40000, boundary: { hx: 88, hz: 63, r: 45 }, apron: 'grass',
      sectors: [
        { at: [46, 134], seat: 0x1d3260, facade: 0xa0a4a8, tiers: [T(18, 0.32), T(8, 0.45), T(18, 0.62, { gap: 5 })], roof: roof(26, { rise: 5, tilt: 2.5, col: 0xe9ebec, mast: 4 }) },
        { at: [226, 314], seat: 0x1d3260, facade: 0xa0a4a8, tiers: [T(18, 0.32), T(8, 0.45), T(20, 0.62, { gap: 5 })], roof: roof(28, { rise: 5, tilt: 2.5, arch: 3, col: 0xe9ebec, mast: 4 }) },
        { at: [318, 402], seat: 0x1d3260, facade: 0xa0a4a8, tiers: [T(18, 0.32), T(14, 0.58, { gap: 4.5 })], roof: roof(22, { rise: 5, tilt: 2, col: 0xe9ebec }) },
        { at: [138, 222], seat: 0x1d3260, facade: 0xa0a4a8, tiers: [T(18, 0.32), T(14, 0.58, { gap: 4.5 })], roof: roof(22, { rise: 5, tilt: 2, col: 0xe9ebec }) } ],
      towers: twN([44, 136, 224, 316], 50, 74, { w: 9, hh: 12, pw: 1.8 }),
      screens: [{ a: 0, d: 34, y: 24, w: 20, h: 8 }],
      env: { type: 'suburb', trees: 0.9 } },
    { id: 'yorkpark', name: 'York Park', city: 'Launceston', country: 'AUS', capacity: 19500, boundary: { hx: 91, hz: 69, r: 60 }, apron: 'grass',
      sectors: [
        { at: [54, 126], seat: 0x8a2a2a, facade: 0xa8a49c, tiers: [T(16, 0.32), T(12, 0.56, { gap: 4 })], roof: roof(22, { rise: 5, tilt: 2, col: 0xe4e6e6 }) },
        { at: [236, 304], seat: 0x8a2a2a, facade: 0xa8a49c, tiers: [T(15, 0.32)], roof: roof(15, { rise: 4.5, tilt: 1.5, col: 0xd8dada, posts: true }) },
        { at: [140, 222], tiers: [bank(13, 0.2, 0.6)], flags: false },
        { at: [320, 400], seat: 0x8a2a2a, tiers: [T(10, 0.28)], flags: false },
        { at: [126, 140], tiers: [], trees: true }, { at: [304, 320], tiers: [], trees: true } ],
      towers: twN([45, 135, 225, 315], 40, 50, { w: 8, hh: 6 }),
      screens: [{ a: 180, d: 22, y: 9, w: 14, h: 7 }],
      env: { type: 'suburb', hills: 55, trees: 1.3 } },
    { id: 'bellerive', name: 'Bellerive Oval', city: 'Hobart', country: 'AUS', capacity: 19500, boundary: { hx: 89, hz: 65, r: 50 }, apron: 'grass',
      sectors: [
        { at: [40, 150], seat: 0x2a4f8a, facade: 0xa8a49c, tiers: [T(16, 0.32), T(12, 0.56, { gap: 4 })], roof: roof(22, { rise: 5, tilt: 2, col: 0xe8eaea }) },
        { at: [150, 214], seat: 0x2a4f8a, facade: 0xa8a49c, tiers: [T(16, 0.32)], roof: roof(15, { rise: 4.5, tilt: 1.5, col: 0xdcdede }) },
        { at: [228, 322], tiers: [bank(15, 0.2, 0.6)], flags: false },
        { at: [330, 392], seat: 0x2a4f8a, tiers: [T(10, 0.28)], flags: false } ],
      towers: twN([44, 136, 224, 316], 40, 50, { w: 8, hh: 6 }),
      screens: [{ a: 275, d: 24, y: 9, w: 14, h: 7 }],
      env: { type: 'suburb', water: [205, 345], hills: 45, trees: 0.8 } },
    { id: 'manuka', name: 'Manuka Oval', city: 'Canberra', country: 'AUS', capacity: 16000, boundary: { hx: 91, hz: 69, r: 60 }, apron: 'grass',
      sectors: [
        { at: [58, 122], seat: 0x2f6a4a, facade: 0xd8d2c0, tiers: [T(12, 0.3), T(8, 0.5, { gap: 3.2 })], roof: roof(16, { rise: 4.5, tilt: 1.5, col: 0xdfe1df }) },
        { at: [238, 302], seat: 0x2f6a4a, facade: 0xd8d2c0, tiers: [T(12, 0.32)], roof: roof(99, { type: 'gable', rise: 4, ridge: 3, col: 0x3d6b4f, minD: 4.5 }) },
        { at: [-50, 50], seat: 0x2f6a4a, tiers: [T(8, 0.24)], flags: false },
        { at: [130, 175], tiers: [bank(8, 0.2, 0.6)], flags: false },
        { at: [205, 230], tiers: [bank(8, 0.2, 0.6)], flags: false },
        { at: [50, 58], tiers: [], trees: true }, { at: [122, 130], tiers: [], trees: true }, { at: [175, 205], tiers: [], trees: true }, { at: [302, 310], tiers: [], trees: true } ],
      towers: twN([25, 90, 155, 205, 270, 335], 34, 46, { w: 7, hh: 5, pw: 1.0 }),
      features: [{ f: 'board', a: 190, d: 12, y: 0, w: 20, h: 10, col: 0xe9e4d2, roof: 0x3d6b4f }, { f: 'trees', a0: 0, a1: 360, d: 36, n: 40, h: 17, spread: 14 }],
      env: { type: 'suburb', trees: 1.6, hills: 30 } },
    { id: 'marrara', name: 'Marrara Oval', city: 'Darwin', country: 'AUS', capacity: 12500, boundary: { hx: 91, hz: 69, r: 60 }, apron: 'grass',
      sectors: [
        { at: [125, 415], tiers: [bank(10, 0.2, 0.55)], flags: false },
        { at: [55, 125], seat: 0x2a6a8a, facade: 0xc8c4b8, tiers: [T(15, 0.32), T(8, 0.5, { gap: 3.4 })], roof: roof(20, { rise: 5, tilt: 2, col: 0xe8e8e4 }) } ],
      towers: twN([40, 140, 220, 320], 30, 46, { w: 8, hh: 5 }),
      screens: [{ a: 180, d: 20, y: 8, w: 12, h: 6 }],
      features: [{ f: 'trees', a0: 130, a1: 410, d: 24, n: 30, h: 13, spread: 10 }],
      env: { type: 'rural', ground: 0x5d6b38, far: 0x77805a, trees: 1.4 } },
    { id: 'traeger', name: 'Traeger Park', city: 'Alice Springs', country: 'AUS', capacity: 7200, boundary: { hx: 90, hz: 67, r: 55 }, apron: 'grass',
      sectors: [
        { at: [118, 422], tiers: [bank(7, 0.18, 0.5)], flags: false },
        { at: [62, 118], seat: 0x8a3a2a, facade: 0xcbbfa8, tiers: [T(11, 0.32)], roof: roof(13, { rise: 4.5, tilt: 1.5, col: 0xe4e0d6, posts: true }) } ],
      towers: twN([40, 140, 220, 320], 24, 36, { w: 6, hh: 4, pw: 1.0 }),
      screens: [{ a: 180, d: 16, y: 7, w: 10, h: 5 }],
      env: { type: 'rural', ground: 0x9a6038, far: 0xb07a50, plaza: 0x8a7464, hills: 75, hillCol: 0x9c6a4c, trees: 0.5 } },
    /* ================= IRELAND ================= */
    { id: 'croke', name: 'Croke Park', city: 'Dublin', country: 'IRL', capacity: 82300, boundary: { hx: 81, hz: 54, r: 20 }, roofLights: true,
      sectors: [
        { at: 'F+FR+R+NR+N', seat: 0x54748c, facade: 0x9a9c9e, accent: 0x2d4a66, tiers: [T(20, 0.3), T(10, 0.42, { gap: 3, seat: 0x7a3440 }), T(22, 0.64, { gap: 5.5 })],
          roof: roof(31, { rise: 6, tilt: 4.5, clear: true, col: 0xd5d9dc, mast: 7, truss: 9, thick: 1.2 }) },
        { at: 'NL+L+FL', facade: 0x7d7468, tiers: [ter(17, 0.3, { fill: 0.98 })], flags: false } ],
      screens: [{ a: 158, d: 25, y: 13, w: 15, h: 8 }, { a: 202, d: 25, y: 13, w: 15, h: 8 }],
      features: [{ f: 'block', a: 180, d: 38, w: 120, h: 7, dp: 8, col: 0x6d665e }],
      env: { type: 'city', trees: 0.3, mountains: [20, 95, 130] } },
    { id: 'semple', name: 'Semple Stadium', city: 'Thurles', country: 'IRL', capacity: 45690, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x24509a, facade: 0xa8a8a2, tiers: [T(21, 0.36)], roof: roof(22, { rise: 5, tilt: 2.5, col: 0xd9dcdc, mast: 3 }) },
        { at: 'F', seat: 0x24509a, accent: 0xd9a520, facade: 0xa8a8a2, tiers: [T(14, 0.32), T(14, 0.56, { gap: 4 })], roof: roof(22, { rise: 5, tilt: 2.5, col: 0xe2e4e4, mast: 3 }) },
        { at: 'NL+L+FL', tiers: [ter(19, 0.3)], flags: false }, { at: 'FR+R+NR', tiers: [ter(19, 0.3)], flags: false } ],
      towers: tw4(36, 44), screens: [{ a: 168, d: 26, y: 12, w: 12, h: 6 }],
      env: { type: 'suburb', trees: 0.9, hills: 25 } },
    { id: 'pairc_ui_chaoimh', name: 'Páirc Uí Chaoimh', city: 'Cork', country: 'IRL', capacity: 45000, boundary: { hx: 79, hz: 52, r: 13 },
      sectors: [
        { at: 'N', seat: 0xb22a2a, facade: 0xb0b2b4, tiers: [T(14, 0.32), T(8, 0.45), T(16, 0.62, { gap: 5 })], roof: roof(28, { rise: 5.5, tilt: 2, arch: 4, archB: 3, col: 0xf0f0ee, mast: 2, truss: 8 }), roofLights: true },
        { at: 'F', seat: 0xb22a2a, facade: 0xb0b2b4, tiers: [T(21, 0.36)], roof: roof(22, { rise: 5, tilt: 2, arch: 3, archB: 2, col: 0xf0f0ee, mast: 2 }), roofLights: true },
        { at: 'NL+L+FL', tiers: [ter(20, 0.3)], flags: false }, { at: 'FR+R+NR', tiers: [ter(20, 0.3)], flags: false } ],
      towers: twN([0, 180], 34, 42), screens: [{ a: 12, d: 27, y: 12, w: 12, h: 6 }],
      env: { type: 'suburb', water: [235, 305], trees: 1.0 } },
    { id: 'gaelic_grounds', name: 'Gaelic Grounds', city: 'Limerick', country: 'IRL', capacity: 44023, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x1f7a45, facade: 0xa8a8a2, tiers: [T(14, 0.32), T(13, 0.54, { gap: 4 })], roof: roof(22, { rise: 5, tilt: 2.5, col: 0xdcdedc, mast: 3 }) },
        { at: 'F', seat: 0x1f7a45, facade: 0xa8a8a2, tiers: [T(22, 0.36)] },
        { at: 'NL+L+FL', tiers: [ter(18, 0.3)], flags: false }, { at: 'FR+R+NR', tiers: [ter(18, 0.3)], flags: false } ],
      towers: tw4(36, 44), screens: [{ a: 192, d: 25, y: 12, w: 12, h: 6 }],
      env: { type: 'suburb', trees: 0.8 } },
    { id: 'fitzgerald', name: 'Fitzgerald Stadium', city: 'Killarney', country: 'IRL', capacity: 38000, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x1f7a45, accent: 0xd9a520, facade: 0xb4b0a4, tiers: [T(17, 0.36)], roof: roof(18, { rise: 4.5, tilt: 2, col: 0xd4d6d2, posts: true }) },
        { at: 'FL+F+FR', tiers: [ter(22, 0.3)], flags: false },
        { at: 'L', tiers: [ter(14, 0.28)], flags: false }, { at: 'R', tiers: [ter(12, 0.28)], flags: false },
        { at: 'NR', tiers: [], trees: true }, { at: 'NL', tiers: [], trees: true } ],
      towers: tw4(32, 38), screens: [{ a: 0, d: 20, y: 9, w: 10, h: 5 }],
      features: [{ f: 'trees', a0: 200, a1: 340, d: 34, n: 18, h: 16, spread: 12 }],
      env: { type: 'rural', trees: 1.5, mountains: [195, 345, 270], hills: 40 } },
    { id: 'machale', name: 'MacHale Park', city: 'Castlebar', country: 'IRL', capacity: 28000, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x2a7a45, accent: 0xb22a2a, facade: 0xa8aaa8, tiers: [T(26, 0.38)], roof: roof(27, { rise: 5.5, tilt: 3, col: 0xe2e4e4, mast: 4 }) },
        { at: 'F', seat: 0x2a7a45, tiers: [T(13, 0.32)], flags: false },
        { at: 'L', tiers: [ter(11, 0.28)], flags: false }, { at: 'R', tiers: [ter(6, 0.25)], flags: false } ],
      towers: tw4(30, 38), screens: [{ a: 0, d: 16, y: 8, w: 10, h: 5 }],
      env: { type: 'suburb', trees: 0.8, hills: 35 } },
    { id: 'pearse', name: 'Pearse Stadium', city: 'Galway', country: 'IRL', capacity: 26197, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x7a1f35, facade: 0xb0aca4, tiers: [T(19, 0.36)], roof: roof(20, { rise: 5, tilt: 2.5, col: 0xdcdedc, mast: 3 }) },
        { at: 'F', tiers: [ter(14, 0.28)], flags: false }, { at: 'L', tiers: [ter(12, 0.28)], flags: false }, { at: 'R', tiers: [ter(12, 0.28)], flags: false } ],
      towers: tw4(30, 38), screens: [{ a: 180, d: 20, y: 9, w: 10, h: 5 }],
      env: { type: 'suburb', water: [215, 335], trees: 0.5 } },
    { id: 'clones', name: "St Tiernach's Park", city: 'Clones', country: 'IRL', capacity: 29000, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x2b5fa8, facade: 0xb0aca4, tiers: [T(16, 0.36)], roof: roof(99, { type: 'gable', rise: 4.2, ridge: 3, col: 0x8f9694, minD: 5 }) },
        { at: 'FL+F+FR', seat: 0x6f8f5a, tiers: [ter(30, 0.3, { seat: 0x868a7e })], flags: false },
        { at: 'R', seat: 0x2b5fa8, tiers: [T(14, 0.34)], flags: false }, { at: 'L', tiers: [ter(12, 0.28)], flags: false } ],
      towers: tw4(30, 32, { w: 6, hh: 4, pw: 1.0 }), screens: [{ a: 180, d: 20, y: 9, w: 10, h: 5 }],
      features: [{ f: 'trees', a0: 215, a1: 325, d: 40, n: 14, h: 15, y: 8, spread: 10 }],
      env: { type: 'rural', trees: 1.4, hills: 45 } },
    { id: 'breffni', name: 'Breffni Park', city: 'Cavan', country: 'IRL', capacity: 25030, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x27509c, facade: 0xa8aaa8, tiers: [T(17, 0.36)], roof: roof(18, { rise: 5, tilt: 2.5, col: 0xdcdedc, mast: 3 }) },
        { at: 'F', seat: 0x27509c, tiers: [T(13, 0.32)], flags: false },
        { at: 'NL+L+FL', tiers: [ter(12, 0.28)], flags: false }, { at: 'R', tiers: [ter(11, 0.28)], flags: false } ],
      towers: tw4(30, 38), screens: [{ a: 0, d: 19, y: 9, w: 10, h: 5 }],
      env: { type: 'rural', trees: 1.3, hills: 40 } },
    { id: 'athletic_grounds', name: 'Athletic Grounds', city: 'Armagh', country: 'IRL', capacity: 18500, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0xe07820, facade: 0xa8aaa8, tiers: [T(15, 0.36)], roof: roof(16, { rise: 5, tilt: 2.5, col: 0xe0e2e2, mast: 3 }) },
        { at: 'F', tiers: [ter(9, 0.3)], roof: roof(10, { rise: 4, tilt: 1, col: 0xcfd2d0, posts: true, truss: 0 }), flags: false },
        { at: 'L', tiers: [ter(9, 0.28)], flags: false }, { at: 'R', tiers: [ter(8, 0.28)], flags: false } ],
      towers: tw4(26, 34), screens: [{ a: 180, d: 17, y: 8, w: 9, h: 5 }],
      env: { type: 'suburb', trees: 0.9, hills: 30 } },
    { id: 'omoore', name: "O'Moore Park", city: 'Portlaoise', country: 'IRL', capacity: 22000, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x2a5aa8, facade: 0xa8aaa8, tiers: [T(17, 0.36)], roof: roof(18, { rise: 5, tilt: 2.5, col: 0xdcdedc, mast: 3 }) },
        { at: 'FL+F+FR', tiers: [ter(13, 0.28)], flags: false }, { at: 'L', tiers: [ter(10, 0.28)], flags: false }, { at: 'R', tiers: [ter(10, 0.28)], flags: false } ],
      towers: tw4(28, 36), screens: [{ a: 0, d: 18, y: 8, w: 9, h: 5 }],
      env: { type: 'suburb', trees: 0.9 } },
    { id: 'nowlan', name: 'Nowlan Park', city: 'Kilkenny', country: 'IRL', capacity: 27000, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0xd9a520, accent: 0x1a1a1a, facade: 0xa8a8a2, tiers: [T(15, 0.36)], roof: roof(99, { type: 'gable', rise: 4.2, ridge: 3, col: 0x7d8583, minD: 5 }) },
        { at: 'F', seat: 0xd9a520, accent: 0x1a1a1a, facade: 0xa8a8a2, tiers: [T(15, 0.36)], roof: roof(16, { rise: 5, tilt: 2.5, col: 0xdcdedc, mast: 3 }) },
        { at: 'R', seat: 0xd9a520, accent: 0x1a1a1a, facade: 0xa8a8a2, tiers: [T(13, 0.34)], roof: roof(14, { rise: 4.5, tilt: 2, col: 0xdcdedc }) },
        { at: 'L', tiers: [ter(13, 0.28)], flags: false } ],
      towers: tw4(28, 36), screens: [{ a: 180, d: 21, y: 9, w: 9, h: 5 }],
      env: { type: 'suburb', trees: 1.0 } },
    { id: 'hyde', name: 'Dr Hyde Park', city: 'Roscommon', country: 'IRL', capacity: 18500, boundary: IRB,
      sectors: [
        { at: 'NL+L+FL+F+FR+R+NR', tiers: [ter(11, 0.28)], flags: false },
        { at: 'N', seat: 0x2a4fa0, accent: 0xe8d24a, facade: 0xa8aaa8, tiers: [T(15, 0.36)], roof: roof(16, { rise: 5, tilt: 2.5, col: 0xdcdedc, mast: 3 }) } ],
      towers: tw4(26, 34), screens: [{ a: 180, d: 19, y: 8, w: 9, h: 5 }],
      env: { type: 'rural', trees: 1.1 } },
    { id: 'tailteann', name: 'Páirc Tailteann', city: 'Navan', country: 'IRL', capacity: 11000, boundary: IRB,
      sectors: [
        { at: 'N', seat: 0x1f7a45, accent: 0xd9a520, facade: 0xb4b0a4, tiers: [T(12, 0.34)], roof: roof(99, { type: 'gable', rise: 4, ridge: 2.8, col: 0x7f8785, minD: 5 }) },
        { at: 'F', tiers: [bank(12, 0.22, 0.6)], flags: false }, { at: 'L', tiers: [ter(8, 0.26)], flags: false }, { at: 'R', tiers: [ter(8, 0.26)], flags: false } ],
      towers: tw4(24, 30, { w: 6, hh: 4, pw: 1.0 }), screens: [{ a: 0, d: 15, y: 7, w: 8, h: 4.5 }],
      env: { type: 'suburb', trees: 1.2 } }
  ];
})(typeof window !== 'undefined' ? window : globalThis);
