/* International Rules 3D — players.js : procedural skinned athletes, officials and the ball.
   Exports IR.Players (see SPEC.md "Players contract"). No external assets. Model space: +Z forward, +X = character's LEFT, Y up,
   built at a reference height of 1.80 m and scaled per character. */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var THREE = root.THREE;
  var PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max,
      atan2 = Math.atan2, pow = Math.pow, exp = Math.exp;
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function sat(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = sat(t); return t * t * (3 - 2 * t); }
  function sstep(a, b, x) { return smooth((x - a) / (b - a)); }
  function frac(x) { return x - Math.floor(x); }
  function wrapPi(a) { a = (a + PI) % (2 * PI); if (a < 0) a += 2 * PI; return a - PI; }
  function smin(a, b, k) { var h = sat(0.5 + 0.5 * (b - a) / k); return lerp(b, a, h) - k * h * (1 - h); }
  function num(x, d) { return (typeof x === 'number' && x === x && x !== Infinity && x !== -Infinity) ? x : d; }
  /* piecewise smooth keyframes: k = [t0,v0,t1,v1,...] */
  function kf(u, k) {
    var n = k.length, i, t;
    if (u <= k[0]) return k[1];
    for (i = 2; i < n; i += 2) {
      if (u <= k[i]) { t = (u - k[i - 2]) / (k[i] - k[i - 2]); t = t * t * (3 - 2 * t); return k[i - 1] + (k[i + 1] - k[i - 1]) * t; }
    }
    return k[n - 1];
  }

  var REF_H = 1.80;
  /* ---- bones ---- */
  var PELVIS = 0, SPINE = 1, CHEST = 2, NECK = 3, HEAD = 4, LCLAV = 5, LUARM = 6, LFARM = 7, LHAND = 8,
      RCLAV = 9, RUARM = 10, RFARM = 11, RHAND = 12, LTHIGH = 13, LSHIN = 14, LFOOT = 15, LTOE = 16,
      RTHIGH = 17, RSHIN = 18, RFOOT = 19, RTOE = 20, HAIR = 21, HAIRB = 22, NB = 23;
  var PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19, 4, 4];
  var MIRROR = [0, 1, 2, 3, 4, 9, 10, 11, 12, 5, 6, 7, 8, 17, 18, 19, 20, 13, 14, 15, 16, 21, 22];
  var HIPX = 0.092, L_THIGH = 0.43, L_SHIN = 0.415, L_UARM = 0.285, L_FARM = 0.255;
  function restPositions(shX) {
    return [
      [0, 0.96, 0], [0, 1.08, 0], [0, 1.24, 0], [0, 1.50, 0.004], [0, 1.585, 0.012],
      [0.03, 1.44, 0], [shX, 1.435, -0.005], [shX, 1.15, -0.005], [shX, 0.895, -0.005],
      [-0.03, 1.44, 0], [-shX, 1.435, -0.005], [-shX, 1.15, -0.005], [-shX, 0.895, -0.005],
      [HIPX, 0.93, 0], [HIPX, 0.50, 0], [HIPX, 0.085, 0], [HIPX, 0.022, 0.125],
      [-HIPX, 0.93, 0], [-HIPX, 0.50, 0], [-HIPX, 0.085, 0], [-HIPX, 0.022, 0.125],
      [0, 1.70, 0.012], [0, 1.70, 0.012]
    ];
  }

  /* ---- atlas layout (px in a 1024 atlas; v runs downward like the canvas) ---- */
  var RECT = {
    torsoF: [2, 2, 384, 510], torsoB: [384, 2, 766, 510], arm: [771, 2, 1021, 510],
    leg: [3, 514, 317, 1022], head: [323, 514, 701, 830], hair: [708, 516, 1020, 668],
    boot: [323, 836, 573, 1020], skin: [736, 716, 784, 784]
  };
  var NUMRECT = [384 + 90, 138, 204, 176];   // x, y, w, h of the back number
  var T_TOP = 1.516, T_BOT = 0.80, A_TOP = 1.492, A_BOT = 0.72, G_TOP = 0.99, G_BOT = 0.06, H_TOP = 1.802, H_BOT = 1.46;
  var SKIN_REF = '#c89070';

  /* ---- geometry builder ---- */
  function Builder() { this.pos = []; this.uv = []; this.si = []; this.sw = []; this.idx = []; }
  Builder.prototype.vert = function (x, y, z, u, v, w) {
    var i = this.pos.length / 3, tot = 0, j;
    this.pos.push(x, y, z); this.uv.push(u, v);
    for (j = 1; j < w.length; j += 2) tot += w[j];
    for (j = 0; j < 4; j++) {
      if (j * 2 < w.length) { this.si.push(w[j * 2]); this.sw.push(w[j * 2 + 1] / tot); } else { this.si.push(0); this.sw.push(0); }
    }
    return i;
  };
  function spow(v, e) { return v < 0 ? -pow(-v, e) : pow(v, e); }
  /* rings: {y|z, cx, cy, cz, rx, rf, rb, e, w, v}. o: {n, rect, rectB, mode:'wrap'|'fb', a0, flip, axis, wfn} */
  function loft(b, rings, o) {
    var n = o.n, fb = o.mode === 'fb', h = n / 2, base = [], j, i, r, a, u, k;
    for (j = 0; j < rings.length; j++) {
      r = rings[j]; base.push(b.pos.length / 3);
      var py = o.rect[1] + sat(r.v) * (o.rect[3] - o.rect[1]);
      var cnt = fb ? n + 2 : n + 1, ex = 2 / (r.e || 2);
      for (i = 0; i < cnt; i++) {
        if (fb) {
          if (i <= h) { a = -PI / 2 + PI * i / h; u = o.rect[0] + (i / h) * (o.rect[2] - o.rect[0]); }
          else { k = i - h - 1; a = PI / 2 + PI * k / h; u = o.rectB[0] + (k / h) * (o.rectB[2] - o.rectB[0]); }
        } else { a = (o.a0 || 0) + 2 * PI * i / n; u = o.rect[0] + (i / n) * (o.rect[2] - o.rect[0]); }
        var s = sin(a), c = cos(a);
        if (abs(s) < 1e-9) s = 0; if (abs(c) < 1e-9) c = 0;
        var X = r.rx * spow(s, ex), Z = (c >= 0 ? r.rf : r.rb) * spow(c, ex), x, y, z;
        if (o.axis === 'z') { x = r.cx + X; y = r.cy + Z; z = r.z; } else { x = (r.cx || 0) + X; y = r.y; z = (r.cz || 0) + Z; }
        var w = (o.wfn && o.wfn(r, x, y, z)) || r.w;
        b.vert(x, y, z, u / 1024, py / 1024, w);
      }
    }
    function strip(A, B, m) {
      for (var q = 0; q < m; q++) {
        var a0 = A + q, a1 = A + q + 1, b0 = B + q, b1 = B + q + 1;
        if (o.flip) b.idx.push(a0, b0, a1, a1, b0, b1); else b.idx.push(a0, a1, b0, a1, b1, b0);
      }
    }
    for (j = 0; j < rings.length - 1; j++) {
      if (fb) { strip(base[j], base[j + 1], h); strip(base[j] + h + 1, base[j + 1] + h + 1, h); }
      else strip(base[j], base[j + 1], n);
    }
  }
  function mirror(b, v0, i0) {
    var v1 = b.pos.length / 3, i1 = b.idx.length, i, j, off = v1 - v0;
    for (i = v0; i < v1; i++) {
      b.pos.push(-b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]); b.uv.push(b.uv[i * 2], b.uv[i * 2 + 1]);
      for (j = 0; j < 4; j++) { b.si.push(MIRROR[b.si[i * 4 + j]]); b.sw.push(b.sw[i * 4 + j]); }
    }
    for (i = i0; i < i1; i += 3) b.idx.push(b.idx[i] + off, b.idx[i + 2] + off, b.idx[i + 1] + off);
  }
  function smoothNormals(pos, idx) {
    var nv = pos.length / 3, nrm = new Float32Array(pos.length), map = {}, rep = new Int32Array(nv), acc = new Float32Array(pos.length), i, k;
    for (i = 0; i < nv; i++) {
      k = Math.round(pos[i * 3] * 5000) + '_' + Math.round(pos[i * 3 + 1] * 5000) + '_' + Math.round(pos[i * 3 + 2] * 5000);
      if (map[k] === undefined) map[k] = i; rep[i] = map[k];
    }
    for (i = 0; i < idx.length; i += 3) {
      var a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      var ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      var vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (k = 0; k < 3; k++) { var r = rep[idx[i + k]] * 3; acc[r] += nx; acc[r + 1] += ny; acc[r + 2] += nz; }
    }
    for (i = 0; i < nv; i++) {
      var q = rep[i] * 3, l = sqrt(acc[q] * acc[q] + acc[q + 1] * acc[q + 1] + acc[q + 2] * acc[q + 2]) || 1;
      nrm[i * 3] = acc[q] / l; nrm[i * 3 + 1] = acc[q + 1] / l; nrm[i * 3 + 2] = acc[q + 2] / l;
    }
    return nrm;
  }

  /* ---- anatomical tables (reference 1.80 m, medium build). d:1 = detail ring dropped at low quality ---- */
  //            y      rx     rf     rb     e
  var TORSO = [[0.800, 0.002, 0.002, 0.002, 2.0],
               [0.814, 0.078, 0.062, 0.072, 2.2],
               [0.850, 0.150, 0.094, 0.100, 2.3],
               [0.900, 0.176, 0.104, 0.120, 2.3],
               [0.955, 0.178, 0.105, 0.126, 2.3, 1],
               [1.010, 0.166, 0.101, 0.102, 2.2],
               [1.070, 0.149, 0.099, 0.089, 2.2],
               [1.140, 0.159, 0.105, 0.092, 2.3, 1],
               [1.210, 0.171, 0.115, 0.100, 2.4],
               [1.290, 0.187, 0.136, 0.110, 2.5],
               [1.360, 0.199, 0.131, 0.120, 2.5],
               [1.415, 0.198, 0.112, 0.116, 2.4, 1],
               [1.450, 0.182, 0.090, 0.104, 2.2],
               [1.478, 0.125, 0.070, 0.086, 2.0],
               [1.500, 0.090, 0.064, 0.076, 2.0, 1],
               [1.516, 0.071, 0.062, 0.071, 2.0]];
  //           y      rx     rf     rb     e    cz
  var HEADR = [[1.460, 0.058, 0.054, 0.062, 2.0, 0.004],
               [1.520, 0.059, 0.055, 0.063, 2.0, 0.004],
               [1.555, 0.059, 0.059, 0.064, 2.0, 0.006],
               [1.575, 0.050, 0.080, 0.064, 1.9, 0.010],
               [1.600, 0.064, 0.091, 0.078, 2.0, 0.012],
               [1.635, 0.072, 0.096, 0.090, 2.1, 0.012],
               [1.675, 0.076, 0.098, 0.098, 2.2, 0.012],
               [1.715, 0.077, 0.096, 0.101, 2.2, 0.012],
               [1.750, 0.073, 0.088, 0.098, 2.1, 0.012],
               [1.778, 0.061, 0.071, 0.083, 2.0, 0.012],
               [1.795, 0.037, 0.043, 0.051, 2.0, 0.012],
               [1.802, 0.002, 0.002, 0.002, 2.0, 0.012]];
  //          y      rx     rz    dx (centre shift inward)  detail
  var ARM = [[1.492, 0.002, 0.002, 0.014],
             [1.485, 0.027, 0.031, 0.011],
             [1.468, 0.045, 0.049, 0.006],
             [1.447, 0.056, 0.059, 0.002, 1],
             [1.428, 0.059, 0.062, 0.0],
             [1.385, 0.055, 0.059, 0.0, 1],
             [1.335, 0.049, 0.054, 0.0],
             [1.285, 0.046, 0.051, 0.0, 1],
             [1.240, 0.042, 0.046, 0.0],
             [1.195, 0.039, 0.041, 0.0],
             [1.150, 0.036, 0.037, 0.0],
             [1.112, 0.038, 0.040, 0.0],
             [1.065, 0.040, 0.042, 0.0],
             [1.005, 0.036, 0.037, 0.0, 1],
             [0.950, 0.029, 0.031, 0.0],
             [0.905, 0.022, 0.027, 0.0],
             [0.878, 0.016, 0.036, 0.0],
             [0.835, 0.017, 0.045, 0.0],
             [0.790, 0.015, 0.042, 0.0, 1],
             [0.748, 0.012, 0.034, 0.0],
             [0.722, 0.003, 0.010, 0.0]];
  //          y      rx     rf     rb    detail
  var LEG = [[1.000, 0.002, 0.002, 0.002],
             [0.985, 0.046, 0.048, 0.050],
             [0.950, 0.084, 0.086, 0.104],
             [0.900, 0.093, 0.095, 0.120],
             [0.850, 0.094, 0.097, 0.114, 1],
             [0.780, 0.088, 0.093, 0.096],
             [0.700, 0.080, 0.087, 0.084],
             [0.620, 0.070, 0.077, 0.072],
             [0.550, 0.060, 0.065, 0.060],
             [0.500, 0.055, 0.061, 0.054],
             [0.455, 0.050, 0.055, 0.052],
             [0.400, 0.050, 0.049, 0.063],
             [0.340, 0.049, 0.046, 0.067, 1],
             [0.270, 0.042, 0.042, 0.054],
             [0.190, 0.034, 0.036, 0.040],
             [0.120, 0.030, 0.033, 0.036, 1],
             [0.070, 0.031, 0.034, 0.038]];
  //           z       rx     cy     top    bot   detail
  var FOOT = [[-0.070, 0.002, 0.040, 0.002, 0.002],
              [-0.062, 0.024, 0.036, 0.048, 0.034],
              [-0.036, 0.035, 0.031, 0.088, 0.031],
              [0.000, 0.041, 0.030, 0.093, 0.030],
              [0.036, 0.044, 0.030, 0.076, 0.030, 1],
              [0.076, 0.047, 0.028, 0.050, 0.028],
              [0.125, 0.049, 0.026, 0.034, 0.026],
              [0.165, 0.045, 0.024, 0.026, 0.024, 1],
              [0.195, 0.031, 0.022, 0.018, 0.020],
              [0.206, 0.002, 0.020, 0.002, 0.002]];

  function headAt(y, a, out) {
    var i = 0, H = HEADR, n = H.length;
    y = clamp(y, H[0][0], H[n - 1][0]);
    while (i < n - 2 && y > H[i + 1][0]) i++;
    var t = (y - H[i][0]) / (H[i + 1][0] - H[i][0]), A = H[i], B = H[i + 1];
    var rx = lerp(A[1], B[1], t), rf = lerp(A[2], B[2], t), rb = lerp(A[3], B[3], t), e = 2 / lerp(A[4], B[4], t), cz = lerp(A[5], B[5], t);
    var s = sin(a), c = cos(a);
    out.x = rx * spow(s, e); out.z = cz + (c >= 0 ? rf : rb) * spow(c, e); out.cz = cz;
  }
  function hairEdge(aa) {   // aa = |angle from front| in radians -> lower edge height of the hair
    var d = aa * 180 / PI, K = [0, 1.752, 40, 1.745, 70, 1.724, 95, 1.700, 120, 1.652, 180, 1.612], i;
    for (i = 2; i < K.length; i += 2) if (d <= K[i]) return lerp(K[i - 1], K[i + 1], (d - K[i - 2]) / (K[i] - K[i - 2]));
    return K[K.length - 1];
  }

  var SEGS = { high: { t: 20, a: 10, l: 12, f: 8, h: 14 }, medium: { t: 16, a: 8, l: 10, f: 8, h: 12 }, low: { t: 12, a: 6, l: 8, f: 6, h: 8 } };
  var BUILDW = [0.945, 1.0, 1.065], BUILDL = [0.94, 1.0, 1.06];

  function buildGeometry(quality, bi, sleeve, trousers) {
    var S = SEGS[quality] || SEGS.medium, low = quality === 'low', b = new Builder(), i, r, rings, t;
    var wb = BUILDW[bi], lb = BUILDL[bi], shX = 0.199 * (0.5 + 0.5 * wb);
    function keep(row, di) { return !(low && row[di]); }
    /* torso */
    rings = [];
    for (i = 0; i < TORSO.length; i++) {
      t = TORSO[i]; if (!keep(t, 5)) continue;
      var y = t[0], waist = (bi === 2 && y > 0.98 && y < 1.25) ? 1.05 : (bi === 0 && y > 0.98 && y < 1.25 ? 0.97 : 1);
      var w;
      if (y < 0.99) w = [PELVIS, 1]; else if (y < 1.04) w = [PELVIS, 0.6, SPINE, 0.4]; else if (y < 1.10) w = [PELVIS, 0.15, SPINE, 0.85];
      else if (y < 1.18) w = [SPINE, 0.7, CHEST, 0.3]; else if (y < 1.25) w = [SPINE, 0.3, CHEST, 0.7];
      else if (y < 1.51) w = [CHEST, 1]; else w = [CHEST, 0.75, NECK, 0.25];
      rings.push({ y: y, rx: t[1] * wb * waist, rf: t[2] * (0.5 + 0.5 * wb) * waist, rb: t[3] * (0.5 + 0.5 * wb), e: t[4], w: w,
                   v: (T_TOP - y) / (T_TOP - T_BOT), sh: y > 1.40 && y < 1.49 });
    }
    loft(b, rings, { n: S.t, mode: 'fb', rect: RECT.torsoF, rectB: RECT.torsoB,
      wfn: function (r, x) { if (!r.sh) return null; var c = 0.5 * sstep(0.07, 0.17, abs(x)); return c > 0.01 ? [CHEST, 1 - c, x > 0 ? LCLAV : RCLAV, c] : null; } });
    /* neck + head */
    rings = [];
    for (i = 0; i < HEADR.length; i++) {
      t = HEADR[i]; if (low && (i === 7 || i === 10)) continue;
      rings.push({ y: t[0], rx: t[1], rf: t[2], rb: t[3], e: t[4], cz: t[5], v: (H_TOP - t[0]) / (H_TOP - H_BOT),
                   w: t[0] < 1.50 ? [CHEST, 0.5, NECK, 0.5] : (t[0] < 1.54 ? [NECK, 1] : (t[0] < 1.57 ? [NECK, 0.5, HEAD, 0.5] : [HEAD, 1])) });
    }
    loft(b, rings, { n: S.h, rect: RECT.head, a0: PI });
    /* nose + ears (skin swatch) */
    var sk = RECT.skin;
    loft(b, [{ y: 1.638, rx: 0.002, rf: 0.004, rb: 0.002, cz: 0.100, w: [HEAD, 1], v: 0 }, { y: 1.648, rx: 0.014, rf: 0.019, rb: 0.01, cz: 0.100, w: [HEAD, 1], v: 0.3 },
                 { y: 1.666, rx: 0.011, rf: 0.021, rb: 0.01, cz: 0.100, w: [HEAD, 1], v: 0.5 }, { y: 1.695, rx: 0.008, rf: 0.011, rb: 0.01, cz: 0.100, w: [HEAD, 1], v: 0.8 },
                 { y: 1.718, rx: 0.003, rf: 0.004, rb: 0.003, cz: 0.100, w: [HEAD, 1], v: 1 }], { n: low ? 4 : 6, rect: sk, a0: PI });
    var v0 = b.pos.length / 3, i0 = b.idx.length;
    loft(b, [{ y: 1.648, rx: 0.002, rf: 0.003, rb: 0.003, cx: 0.077, cz: 0.004, w: [HEAD, 1], v: 0 }, { y: 1.660, rx: 0.009, rf: 0.012, rb: 0.016, cx: 0.078, cz: 0.002, w: [HEAD, 1], v: 0.3 },
                 { y: 1.690, rx: 0.011, rf: 0.013, rb: 0.020, cx: 0.079, cz: 0.000, w: [HEAD, 1], v: 0.7 }, { y: 1.708, rx: 0.002, rf: 0.004, rb: 0.006, cx: 0.078, cz: -0.002, w: [HEAD, 1], v: 1 }],
         { n: low ? 4 : 6, rect: sk, a0: PI });
    mirror(b, v0, i0);
    /* hair cap (HAIR bone scales it per style) */
    var hn = S.h, rows = low ? 3 : 5, hp = {}, base = [], j, a;
    for (j = 0; j <= rows; j++) {
      base.push(b.pos.length / 3);
      var f = j / rows;
      for (i = 0; i <= hn; i++) {
        a = PI + 2 * PI * i / hn;
        var yE = hairEdge(abs(wrapPi(a))), yy = 1.802 - (1.802 - yE) * pow(f, 1.2);
        headAt(yy, a, hp);
        var grow = 1.05 + 0.015 * sin(f * PI);
        b.vert(hp.x * grow, yy + 0.008 * (1 - f) + 0.001, hp.cz + (hp.z - hp.cz) * grow, lerp(RECT.hair[0], RECT.hair[2], i / hn) / 1024, lerp(RECT.hair[1], RECT.hair[3], f) / 1024, [HAIR, 1]);
      }
    }
    for (j = 0; j < rows; j++) for (i = 0; i < hn; i++) {
      var p0 = base[j] + i, p1 = p0 + 1, q0 = base[j + 1] + i, q1 = q0 + 1;
      b.idx.push(p0, q0, p1, p1, q0, q1);
    }
    /* long-hair back piece (HAIRB bone hides it unless hair === 'long') */
    loft(b, [{ y: 1.47, rx: 0.002, rf: 0.002, rb: 0.06, cz: 0.0, w: [HAIRB, 1], v: 1 }, { y: 1.49, rx: 0.072, rf: 0.004, rb: 0.092, cz: 0.0, w: [HAIRB, 1], v: 0.9 },
                 { y: 1.56, rx: 0.084, rf: 0.004, rb: 0.104, cz: 0.004, w: [HAIRB, 1], v: 0.6 }, { y: 1.64, rx: 0.085, rf: 0.004, rb: 0.110, cz: 0.008, w: [HAIRB, 1], v: 0.3 },
                 { y: 1.70, rx: 0.070, rf: 0.004, rb: 0.092, cz: 0.010, w: [HAIRB, 1], v: 0.05 }], { n: low ? 6 : 10, rect: RECT.hair, a0: PI });
    /* left arm */
    v0 = b.pos.length / 3; i0 = b.idx.length; rings = [];
    var hemA = 1.268;
    for (i = 0; i < ARM.length; i++) {
      t = ARM[i]; if (!keep(t, 4)) continue;
      y = t[0];
      if (y > 1.22) w = [LUARM, 1]; else if (y > 1.17) w = [LUARM, 0.78, LFARM, 0.22]; else if (y > 1.13) w = [LUARM, 0.5, LFARM, 0.5];
      else if (y > 1.09) w = [LUARM, 0.2, LFARM, 0.8]; else if (y > 0.93) w = [LFARM, 1]; else if (y > 0.89) w = [LFARM, 0.5, LHAND, 0.5]; else w = [LHAND, 1];
      var hand = y < 0.90, g = hand ? 1.14 : lb * 1.13 * (y > 1.3 ? 1.04 : 1), sl = (sleeve && y > hemA) ? 1.055 : 1;
      if (sleeve && y < hemA && rings.length && rings[rings.length - 1].y > hemA) {   // sleeve hem lip
        var pr = rings[rings.length - 1], tt = (pr.y - hemA) / (pr.y - y), hx = lerp(pr.rx / 1.055, t[1] * g, tt), hz = lerp(pr.rf / 1.055, t[2] * g, tt);
        rings.push({ y: hemA, rx: hx * 1.10, rf: hz * 1.10, rb: hz * 1.10, cx: shX, cz: -0.005, w: [LUARM, 1], v: (A_TOP - hemA) / (A_TOP - A_BOT) - 0.004 });
        rings.push({ y: hemA + 0.004, rx: hx * 0.98, rf: hz * 0.98, rb: hz * 0.98, cx: shX, cz: -0.005, w: [LUARM, 1], v: (A_TOP - hemA) / (A_TOP - A_BOT) + 0.006 });
      }
      rings.push({ y: y, rx: t[1] * g * sl, rf: t[2] * g * sl, rb: t[2] * g * sl, cx: shX - t[3], cz: hand ? 0.002 : -0.005, e: hand ? 2.4 : 2, w: w, v: (A_TOP - y) / (A_TOP - A_BOT) });
    }
    loft(b, rings, { n: S.a, rect: RECT.arm, a0: -PI / 2, flip: true });
    mirror(b, v0, i0);
    /* left leg */
    v0 = b.pos.length / 3; i0 = b.idx.length; rings = [];
    var hemL = 0.70;
    for (i = 0; i < LEG.length; i++) {
      t = LEG[i]; if (!keep(t, 4)) continue;
      y = t[0];
      if (y > 0.60) w = [LTHIGH, 1]; else if (y > 0.53) w = [LTHIGH, 0.8, LSHIN, 0.2]; else if (y > 0.48) w = [LTHIGH, 0.5, LSHIN, 0.5];
      else if (y > 0.43) w = [LTHIGH, 0.2, LSHIN, 0.8]; else if (y > 0.15) w = [LSHIN, 1]; else if (y > 0.1) w = [LSHIN, 0.6, LFOOT, 0.4]; else w = [LSHIN, 0.3, LFOOT, 0.7];
      var fat = trousers ? (y > 0.9 ? 1.08 : 1.16) : (y >= hemL - 0.001 ? 1.09 : 1);
      if (trousers && y < 0.3) fat = 1.35;
      g = y > 0.1 ? lb * (y > 0.53 ? 1.07 : 1.05) : 1;
      rings.push({ y: y, rx: t[1] * g * fat, rf: t[2] * g * fat, rb: t[3] * g * fat, cx: HIPX, cz: 0, e: 2.1, w: w, v: (G_TOP - y) / (G_TOP - G_BOT) });
      if (!trousers && abs(y - hemL) < 0.001) {   // shorts hem lip
        rings.push({ y: y - 0.002, rx: t[1] * g * 1.13, rf: t[2] * g * 1.13, rb: t[3] * g * 1.13, cx: HIPX, cz: 0, e: 2.1, w: w, v: (G_TOP - y) / (G_TOP - G_BOT) + 0.002 });
        rings.push({ y: y + 0.006, rx: t[1] * g * 1.0, rf: t[2] * g * 1.0, rb: t[3] * g * 1.0, cx: HIPX, cz: 0, e: 2.1, w: w, v: (G_TOP - y) / (G_TOP - G_BOT) + 0.008 });
      }
    }
    loft(b, rings, { n: S.l, rect: RECT.leg, a0: PI, flip: true });
    /* left boot */
    rings = [];
    for (i = 0; i < FOOT.length; i++) {
      t = FOOT[i]; if (!keep(t, 5)) continue;
      var z = t[0];
      rings.push({ z: z, cx: HIPX, cy: t[2], rx: t[1], rf: t[3], rb: t[4], e: 2.5, v: (z + 0.07) / 0.276,
                   w: z < 0.1 ? [LFOOT, 1] : (z < 0.14 ? [LFOOT, 0.5, LTOE, 0.5] : [LTOE, 1]) });
    }
    loft(b, rings, { n: S.f, rect: RECT.boot, a0: PI, axis: 'z', flip: true });
    mirror(b, v0, i0);

    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(b.pos);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(smoothNormals(pos, b.idx), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(b.si), 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(b.sw), 4));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(b.idx), 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 2.3);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(-2, -0.6, -2), new THREE.Vector3(2, 2.6, 2));
    var rest = restPositions(shX), inv = [];
    for (i = 0; i < NB; i++) inv.push(new THREE.Matrix4().makeTranslation(-rest[i][0], -rest[i][1], -rest[i][2]));
    geo.userData = { rest: rest, inverses: inv, tris: b.idx.length / 3, shX: shX };
    return geo;
  }

  /* ---- textures ---- */
  function mkCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function paintKit(kitKey, S) {
    var kit = IR.KITS[kitKey] || IR.KITS.AUS, isGK = /_GK$/.test(kitKey);
    var cv = mkCanvas(S, S), g = cv.getContext('2d', { willReadFrequently: true }), mv = mkCanvas(S, S), m = mv.getContext('2d', { willReadFrequently: true });
    var sc = S / 1024; g.setTransform(sc, 0, 0, sc, 0, 0); m.setTransform(sc, 0, 0, sc, 0, 0);
    var MC = ['#000000', '#555555', '#aaaaaa', '#ffffff'];   // hair, skin, cloth, boot
    function R(x, y, w, h, col, z) { g.fillStyle = col; g.fillRect(x, y, w, h); if (z >= 0) { m.fillStyle = MC[z]; m.fillRect(x, y, w, h); } }
    function path(c, p) { c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); }
    function poly(p, col, z) { path(g, p); g.closePath(); g.fillStyle = col; g.fill(); if (z >= 0) { path(m, p); m.closePath(); m.fillStyle = MC[z]; m.fill(); } }
    function line(p, w, col, z) {
      path(g, p); g.lineWidth = w; g.strokeStyle = col; g.lineJoin = 'miter'; g.stroke();
      if (z >= 0) { path(m, p); m.lineWidth = w; m.strokeStyle = MC[z]; m.lineJoin = 'miter'; m.stroke(); }
    }
    function grad(x, y, w, h, horiz, c0, c1) {
      var gr = horiz ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fillRect(x, y, w, h);
    }
    function ell(cx, cy, rx, ry, col) { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 2 * PI); g.fillStyle = col; g.fill(); }
    function clip(x, y, w, h) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); m.save(); m.beginPath(); m.rect(x, y, w, h); m.clip(); }
    function unclip() { g.restore(); m.restore(); }
    var BLK = 'rgba(0,0,0,', WHT = 'rgba(255,255,255,';
    R(0, 0, 1024, 1024, kit.shirt, 2);

    function torso(ox, back) {
      clip(ox, 0, 384, 512);
      var d = kit.design, hem = d === 'vee' ? 352 : 372, cx = ox + 192;
      R(ox, 0, 384, 512, kit.shirt, 2);
      if (d === 'vee') {
        R(ox, 150, 21, hem - 150, kit.shirt2, 2); R(ox + 363, 150, 21, hem - 150, kit.shirt2, 2);
        if (!back) {
          line([ox - 14, 26, cx, 182, ox + 398, 26], 36, kit.shirt2, 2);
          line([ox - 14, -4, cx, 150, ox + 398, -4], 6, kit.shirt3, 2);
        } else {
          line([ox - 14, 30, cx, 106, ox + 398, 30], 26, kit.shirt2, 2);
          line([ox - 14, 8, cx, 82, ox + 398, 8], 5, kit.shirt3, 2);
        }
        if (kit.sleeveless) {   // arm-hole trim only on a sleeveless guernsey
          line([ox - 2, 158, ox + 30, 120, ox + 46, 64, ox + 46, -4], 11, kit.shirt2, 2);
          line([ox + 386, 158, ox + 354, 120, ox + 338, 64, ox + 338, -4], 11, kit.shirt2, 2);
        }
      } else if (d === 'panels') {
        poly([ox, 0, cx - 62, 0, cx - 62, 12, ox + 64, 40, ox, 66], kit.shirt2, 2);
        poly([ox + 384, 0, cx + 62, 0, cx + 62, 12, ox + 320, 40, ox + 384, 66], kit.shirt2, 2);
        line([cx - 62, 14, ox + 64, 42, ox - 4, 70], 4.5, kit.shirt3, 2);
        line([cx + 62, 14, ox + 320, 42, ox + 388, 70], 4.5, kit.shirt3, 2);
        R(ox, 150, 24, hem - 150, kit.shirt2, 2); R(ox + 360, 150, 24, hem - 150, kit.shirt2, 2);
        R(ox + 24, 150, 4, hem - 150, kit.shirt3, 2); R(ox + 356, 150, 4, hem - 150, kit.shirt3, 2);
      } else {
        R(ox + 10, 150, 6, hem - 150, kit.shirt2, 2); R(ox + 368, 150, 6, hem - 150, kit.shirt2, 2);
      }
      /* collar */
      if (back) R(cx - 74, 0, 148, 13, kit.shirt2, 2);
      else {
        R(cx - 74, 0, 148, 11, kit.shirt2, 2);
        var vd = d === 'plain' ? 26 : 40;
        poly([cx - 30, 0, cx + 30, 0, cx, vd], SKIN_REF, 1);
        line([cx - 36, -4, cx, vd + 4, cx + 36, -4], d === 'plain' ? 6 : 9, kit.shirt2, 2);
        if (d === 'panels') line([cx - 44, -4, cx, 55, cx + 44, -4], 3, kit.shirt3, 2);
      }
      if (!back && kit.wordmark) {
        g.font = 'bold 21px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = kit.wordmarkColor || '#fff';
        g.fillText(kit.wordmark, cx, d === 'vee' ? 96 : 112);
      }
      /* cloth shading */
      grad(ox, 0, 70, hem, true, BLK + '0.20)', BLK + '0)'); grad(ox + 314, 0, 70, hem, true, BLK + '0)', BLK + '0.20)');
      if (!back) { grad(ox, 176, 384, 26, false, BLK + '0)', BLK + '0.07)'); grad(ox, 202, 384, 40, false, BLK + '0.07)', BLK + '0)'); }
      else grad(cx - 8, 60, 16, hem - 90, true, BLK + '0.06)', BLK + '0.0)');
      /* shorts */
      R(ox, hem, 384, 512 - hem, kit.shorts, 2);
      R(ox, hem, 15, 512 - hem, kit.shortsTrim, 2); R(ox + 369, hem, 15, 512 - hem, kit.shortsTrim, 2);
      if (d === 'vee') R(ox, hem, 384, 7, kit.shorts, 2);
      grad(ox, hem - 5, 384, 12, false, BLK + '0.0)', BLK + '0.28)');
      grad(ox, hem + 7, 384, 14, false, BLK + '0.16)', BLK + '0)');
      unclip();
    }
    torso(0, false); torso(384, true);

    /* arm */
    clip(768, 0, 256, 512);
    R(768, 0, 256, 512, SKIN_REF, 1);
    grad(768, 0, 60, 512, true, BLK + '0.16)', BLK + '0)'); grad(964, 0, 60, 512, true, BLK + '0)', BLK + '0.16)');
    grad(768, 214, 256, 18, false, BLK + '0)', BLK + '0.10)'); grad(768, 232, 256, 22, false, BLK + '0.10)', BLK + '0)');
    grad(768, 84, 256, 40, false, WHT + '0.05)', WHT + '0)');
    if (!kit.sleeveless) {
      R(768, 0, 256, 146, kit.shirt, 2);
      if (kit.design === 'panels') {
        R(896 - 30, 0, 60, 146, kit.shirt2, 2); R(896 - 35, 0, 4.5, 146, kit.shirt3, 2); R(896 + 30.5, 0, 4.5, 146, kit.shirt3, 2);
        R(768, 130, 256, 16, kit.shirt2, 2); R(768, 125, 256, 4, kit.shirt3, 2);
      } else if (kit.design === 'vee') {
        R(768, 128, 256, 18, kit.shirt2, 2); R(768, 121, 256, 4, kit.shirt3, 2);   // gold cuff, thin green line
      } else R(768, 132, 256, 14, kit.shirt2, 2);
      grad(768, 0, 60, 146, true, BLK + '0.18)', BLK + '0)'); grad(964, 0, 60, 146, true, BLK + '0)', BLK + '0.18)');
      grad(768, 146, 256, 10, false, BLK + '0.25)', BLK + '0)');
    }
    if (isGK) { R(768, 386, 256, 126, '#e9e9e4', 2); R(768, 380, 256, 12, kit.shirt2, 2); grad(768, 392, 256, 120, false, BLK + '0)', BLK + '0.18)'); }
    else grad(768, 440, 256, 72, false, BLK + '0)', BLK + '0.12)');
    unclip();

    /* leg */
    clip(0, 512, 320, 512);
    var lp = function (y) { return 512 + 512 * (G_TOP - y) / (G_TOP - G_BOT); };
    if (kit.longTrousers) {
      R(0, 512, 320, 512, kit.shorts, 2);
      grad(20, 512, 60, 512, true, BLK + '0)', BLK + '0.16)'); grad(80, 512, 60, 512, true, BLK + '0.16)', BLK + '0)');
    } else {
      R(0, 512, 320, 512, SKIN_REF, 1);
      grad(20, 512, 60, 512, true, BLK + '0)', BLK + '0.14)'); grad(80, 512, 60, 512, true, BLK + '0.14)', BLK + '0)');
      grad(0, lp(0.56), 320, 26, false, BLK + '0)', BLK + '0.09)'); grad(0, lp(0.56) + 26, 320, 30, false, BLK + '0.09)', BLK + '0)');
      g.fillStyle = WHT + '0.06)'; g.beginPath(); g.ellipse(160, lp(0.50), 30, 22, 0, 0, 2 * PI); g.fill();
      var hy = lp(0.70);
      R(0, 512, 320, hy - 512, kit.shorts, 2);
      R(240 - 11, 512, 22, hy - 512, kit.shortsTrim, 2);
      grad(20, 512, 60, hy - 512, true, BLK + '0)', BLK + '0.16)'); grad(80, 512, 60, hy - 512, true, BLK + '0.16)', BLK + '0)');
      grad(0, hy, 320, 12, false, BLK + '0.3)', BLK + '0)');
      var sy = lp(0.43);
      R(0, sy, 320, 1024 - sy, kit.socks, 2); R(0, sy, 320, 28, kit.sockTop, 2);
      grad(20, sy, 60, 1024 - sy, true, BLK + '0)', BLK + '0.14)'); grad(80, sy, 60, 1024 - sy, true, BLK + '0.14)', BLK + '0)');
    }
    unclip();

    /* head: u 0.5 = face. y -> py */
    clip(320, 512, 384, 320);
    var hp2 = function (y) { return 512 + 320 * (H_TOP - y) / (H_TOP - H_BOT); }, fx = 512;
    R(320, 512, 384, 320, SKIN_REF, 1);
    grad(320, hp2(1.58), 384, 832 - hp2(1.58), false, BLK + '0.22)', BLK + '0.12)');
    grad(320, 512, 384, 60, false, BLK + '0.12)', BLK + '0)');
    ell(fx - 21, hp2(1.702), 13, 7, 'rgba(60,30,20,0.38)'); ell(fx + 21, hp2(1.702), 13, 7, 'rgba(60,30,20,0.38)');
    ell(fx - 21, hp2(1.701), 6.5, 2.8, 'rgba(240,235,228,0.9)'); ell(fx + 21, hp2(1.701), 6.5, 2.8, 'rgba(240,235,228,0.9)');
    ell(fx - 21, hp2(1.701), 2.8, 2.8, 'rgba(40,28,22,0.95)'); ell(fx + 21, hp2(1.701), 2.8, 2.8, 'rgba(40,28,22,0.95)');
    g.lineCap = 'round';
    path(g, [fx - 33, hp2(1.718), fx - 20, hp2(1.723), fx - 10, hp2(1.719)]); g.lineWidth = 4; g.strokeStyle = 'rgba(48,30,20,0.8)'; g.stroke();
    path(g, [fx + 33, hp2(1.718), fx + 20, hp2(1.723), fx + 10, hp2(1.719)]); g.stroke();
    path(g, [fx - 13, hp2(1.622), fx, hp2(1.619), fx + 13, hp2(1.622)]); g.lineWidth = 3.2; g.strokeStyle = 'rgba(120,52,46,0.75)'; g.stroke();
    ell(fx, hp2(1.606), 12, 3.5, 'rgba(0,0,0,0.10)'); ell(fx, hp2(1.640), 10, 3, 'rgba(0,0,0,0.16)');
    ell(fx - 52, hp2(1.645), 16, 26, 'rgba(0,0,0,0.05)'); ell(fx + 52, hp2(1.645), 16, 26, 'rgba(0,0,0,0.05)');
    g.lineCap = 'butt';
    /* beard zone: mask only (shader scales it by uBeard) */
    m.fillStyle = '#161616';
    path(m, [fx - 84, hp2(1.665), fx - 80, hp2(1.60), fx - 52, hp2(1.565), fx, hp2(1.553), fx + 52, hp2(1.565), fx + 80, hp2(1.60), fx + 84, hp2(1.665),
             fx + 62, hp2(1.655), fx + 40, hp2(1.632), fx + 20, hp2(1.640), fx, hp2(1.643), fx - 20, hp2(1.640), fx - 40, hp2(1.632), fx - 62, hp2(1.655)]);
    m.closePath(); m.fill();
    m.fillStyle = MC[1]; m.beginPath(); m.ellipse(fx, hp2(1.621), 13, 4, 0, 0, 2 * PI); m.fill();
    unclip();

    /* hair swatch with strands */
    clip(704, 512, 320, 160);
    R(704, 512, 320, 160, '#b4b4b4', 0);
    var seed = 12345, rnd = function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, i;
    for (i = 0; i < 260; i++) {
      var hx = 704 + rnd() * 320, hy2 = 512 + rnd() * 150, hl = 14 + rnd() * 30;
      g.strokeStyle = rnd() < 0.5 ? BLK + (0.10 + rnd() * 0.22) + ')' : WHT + (0.08 + rnd() * 0.2) + ')'; g.lineWidth = 1.5 + rnd() * 2;
      g.beginPath(); g.moveTo(hx, hy2); g.lineTo(hx + (rnd() - 0.5) * 8, hy2 + hl); g.stroke();
    }
    grad(704, 632, 320, 40, false, BLK + '0)', BLK + '0.25)');
    unclip();

    /* boot */
    clip(320, 832, 256, 192);
    R(320, 832, 256, 192, '#b8b8b8', 3);
    R(320, 832, 34, 192, '#3c3c3c', 3); R(542, 832, 34, 192, '#3c3c3c', 3);
    var bz = function (z) { return 836 + 184 * (z + 0.07) / 0.276; };
    R(436, bz(0.02), 24, bz(0.115) - bz(0.02), '#eeeeee', 3);
    for (i = 0; i < 5; i++) R(436, bz(0.03 + i * 0.018), 24, 3, '#6a6a6a', 3);
    grad(320, bz(0.15), 256, 1024 - bz(0.15), false, BLK + '0)', BLK + '0.2)');
    R(320, 832, 256, bz(-0.03) - 832, '#9a9a9a', 3);
    unclip();
    R(724, 704, 72, 92, SKIN_REF, 1);

    var gd = g.getImageData(0, 0, S, S).data, md = m.getImageData(0, 0, S, S).data, out = new Uint8Array(S * S * 4), n = S * S * 4;
    for (i = 0; i < n; i += 4) { out[i] = gd[i]; out[i + 1] = gd[i + 1]; out[i + 2] = gd[i + 2]; out[i + 3] = md[i]; }
    var tex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4; tex.needsUpdate = true;
    return tex;
  }
  function paintDigits() {
    var cv = mkCanvas(1024, 128), g = cv.getContext('2d'), d;
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = 'bold 100px Arial, Helvetica, sans-serif';
    for (d = 0; d < 10; d++) {
      var mt = g.measureText(String(d)), asc = mt.actualBoundingBoxAscent || 72, w = mt.width || 56;
      g.save(); g.translate(d * 102.4 + 51.2, 118); g.scale(76 / w, 106 / asc); g.fillText(String(d), 0, 0); g.restore();
    }
    var tex = new THREE.CanvasTexture(cv); tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4;
    return tex;
  }
  function paintBlob() {
    var cv = mkCanvas(64, 64), g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }
  function paintBall() {
    var W = 256, H = 128, cv = mkCanvas(W, H), g = cv.getContext('2d'), i, j;
    g.fillStyle = '#f4f3ee'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#30343c'; g.lineWidth = 2.2;
    for (j = 1; j < 3; j++) { g.beginPath(); g.moveTo(0, H * j / 3); g.lineTo(W, H * j / 3); g.stroke(); }
    for (j = 0; j < 3; j++) for (i = 0; i < 6; i++) {
      var x = (i + (j % 2) * 0.5) * W / 6; g.beginPath(); g.moveTo(x, H * j / 3); g.lineTo(x, H * (j + 1) / 3); g.stroke();
    }
    g.fillStyle = '#3a4a6a';
    for (i = 0; i < 3; i++) { g.fillRect((i * 2 + 0.5) * W / 6 + 12, H / 3 + 10, W / 6 - 24, H / 3 - 20); }
    var tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }

  /* ---- material (one program shared by all characters; per-character uniforms) ---- */
  var FRAG_PARS = 'uniform vec3 uSkinTint; uniform vec3 uHair; uniform vec3 uBoot; uniform float uBeard; uniform vec3 uNumColor; uniform vec3 uNum; uniform vec4 uNumRect; uniform float uWet; uniform sampler2D uDigits;\n';
  var FRAG_MAP = [
    'float irRough = 0.8;',
    '#ifdef USE_MAP',
    '{ vec4 tx = texture2D( map, vMapUv );',
    '  float m = tx.a * 3.0;',
    '  float hairW = clamp(1.0 - m, 0.0, 1.0);',
    '  float inHead = step(0.3125, vMapUv.x) * step(vMapUv.x, 0.6875) * step(0.5, vMapUv.y) * step(vMapUv.y, 0.8125);',
    '  hairW *= mix(1.0, uBeard, inHead);',
    '  float bootW = clamp(m - 2.0, 0.0, 1.0);',
    '  float clothW = clamp(1.0 - abs(m - 2.0), 0.0, 1.0);',
    '  float skinW = max(0.0, 1.0 - hairW - bootW - clothW);',
    '  float lum = tx.g * 2.0;',
    '  vec3 col = tx.rgb * clothW + tx.rgb * uSkinTint * skinW + uHair * lum * hairW + uBoot * lum * bootW;',
    '  vec2 nuv = (vMapUv - uNumRect.xy) / uNumRect.zw;',
    '  float two = step(1.5, uNum.z);',
    '  float xa = mix((nuv.x - 0.25) * 2.0, nuv.x * 2.0, two);',
    '  float xb = nuv.x * 2.0 - 1.0;',
    '  float ny = 1.0 - clamp(nuv.y, 0.0, 1.0);',
    '  float ca = texture2D(uDigits, vec2((uNum.x + clamp(xa, 0.02, 0.98)) * 0.1, ny)).r * step(0.0, xa) * step(xa, 1.0);',
    '  float cb = texture2D(uDigits, vec2((uNum.y + clamp(xb, 0.02, 0.98)) * 0.1, ny)).r * step(0.0, xb) * step(xb, 1.0) * two;',
    '  float ncov = clamp(ca + cb, 0.0, 1.0) * step(0.0, nuv.y) * step(nuv.y, 1.0) * step(0.5, uNum.z);',
    '  col = mix(col, uNumColor, ncov);',
    '  diffuseColor.rgb *= col;',
    '  irRough = (0.86 * clothW + 0.62 * skinW + 0.7 * hairW + 0.45 * bootW) * (1.0 - 0.4 * uWet); }',
    '#endif'
  ].join('\n');
  function onCompile(shader) {
    var u = this.userData.u, k;
    for (k in u) shader.uniforms[k] = u[k];
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = irRough;');
  }
  function progKey() { return 'irplayer1'; }
  var SKIN_STOPS = [[0, '#f3cda9'], [0.35, '#dba67c'], [0.68, '#a87350'], [1, '#573725']];
  function skinTint(v, out) {
    v = sat(num(v, 0.3)); var i = 0;
    while (i < SKIN_STOPS.length - 2 && v > SKIN_STOPS[i + 1][0]) i++;
    var a = new THREE.Color(SKIN_STOPS[i][1]), b = new THREE.Color(SKIN_STOPS[i + 1][1]), r = new THREE.Color(SKIN_REF);
    a.lerp(b, (v - SKIN_STOPS[i][0]) / (SKIN_STOPS[i + 1][0] - SKIN_STOPS[i][0]));
    out.set(a.r / r.r, a.g / r.g, a.b / r.b);
    return out;
  }

  /* ================= pose ================= */
  var PX = 0, PY = 1, PZ = 2, PPITCH = 3, PROLL = 4, PYAW = 5, SPITCH = 6, SROLL = 7, SYAW = 8, HPITCH = 9, HYAW = 10, HROLL = 11;
  var ARM_L = 12, ARM_R = 24, A_FLEX = 0, A_ABD = 1, A_TWIST = 2, A_ELBOW = 3, A_SUP = 4, A_WRIST = 5, A_CLAV = 6, A_IKW = 7, A_TX = 8, A_TY = 9, A_TZ = 10, A_POLE = 11;
  var LEG_L = 36, LEG_R = 48, L_FLEX = 0, L_ABD = 1, L_TWIST = 2, L_KNEE = 3, L_ANKLE = 4, L_TOE = 5, L_IKW = 6, L_TX = 7, L_TY = 8, L_TZ = 9, L_FPITCH = 10, L_FYAW = 11;
  var BX = 60, BY = 61, BZ = 62, BHL = 63, BHR = 64, NP = 66;   // ball anchor (model space) + how firmly each hand grips it
  var LEGMAX = (L_THIGH + L_SHIN) * 0.992;
  var _ay = 0, _az = 0, _sx = 0, _sv = 0;
  function spring(cur, vel, target, om, dt) {   // critically damped, exact step
    var j0 = cur - target, j1 = vel + j0 * om, ey = exp(-om * dt);
    _sx = target + (j0 + j1 * dt) * ey; _sv = (vel - j1 * om * dt) * ey;
  }
  function ankleFromBall(bz, by, th) {   // ball-of-foot contact point + foot pitch (heel-up positive) -> ankle joint
    var c = cos(th), s = sin(th);
    if (th >= 0) { _ay = by + 0.085 * c + 0.125 * s; _az = bz + 0.085 * s - 0.125 * c; }
    else { _ay = by + 0.085 * c - 0.06 * s; _az = bz - 0.185 + 0.085 * s + 0.06 * c; }
  }
  function armIK(P, sg, x, y, z, w, pole) {
    var b = sg > 0 ? ARM_L : ARM_R, w0 = P[b + A_IKW]; pole = pole || 0;
    if (w0 < 0.002) { P[b + A_TX] = x; P[b + A_TY] = y; P[b + A_TZ] = z; P[b + A_POLE] = pole; }
    else { P[b + A_TX] = lerp(P[b + A_TX], x, w); P[b + A_TY] = lerp(P[b + A_TY], y, w); P[b + A_TZ] = lerp(P[b + A_TZ], z, w); P[b + A_POLE] = lerp(P[b + A_POLE], pole, w); }
    P[b + A_IKW] = w0 + (1 - w0) * w;
  }
  function armFK(P, sg, flex, abd, twist, elbow, w) {
    var b = sg > 0 ? ARM_L : ARM_R;
    P[b + A_FLEX] = lerp(P[b + A_FLEX], flex, w); P[b + A_ABD] = lerp(P[b + A_ABD], abd, w);
    P[b + A_TWIST] = lerp(P[b + A_TWIST], twist, w); P[b + A_ELBOW] = lerp(P[b + A_ELBOW], elbow, w);
    P[b + A_SUP] = lerp(P[b + A_SUP], 0, w); P[b + A_IKW] *= (1 - w);
  }
  function legIK(P, sg, x, y, z, pitch, w) {
    var b = sg > 0 ? LEG_L : LEG_R, w0 = P[b + L_IKW];
    if (w0 < 0.002) { P[b + L_TX] = x; P[b + L_TY] = y; P[b + L_TZ] = z; P[b + L_FPITCH] = pitch; }
    else { P[b + L_TX] = lerp(P[b + L_TX], x, w); P[b + L_TY] = lerp(P[b + L_TY], y, w); P[b + L_TZ] = lerp(P[b + L_TZ], z, w); P[b + L_FPITCH] = lerp(P[b + L_FPITCH], pitch, w); }
    P[b + L_TOE] = lerp(P[b + L_TOE], max(0, pitch) * (y < 0.2 ? 1 : 0), w);
    P[b + L_IKW] = w0 + (1 - w0) * w;
  }
  function legFK(P, sg, flex, abd, knee, ankle, w) {
    var b = sg > 0 ? LEG_L : LEG_R;
    P[b + L_FLEX] = lerp(P[b + L_FLEX], flex, w); P[b + L_ABD] = lerp(P[b + L_ABD], abd, w); P[b + L_TWIST] = lerp(P[b + L_TWIST], 0, w);
    P[b + L_KNEE] = lerp(P[b + L_KNEE], knee, w); P[b + L_ANKLE] = lerp(P[b + L_ANKLE], ankle, w); P[b + L_TOE] = lerp(P[b + L_TOE], 0, w);
    P[b + L_IKW] *= (1 - w);
  }
  function hands(P, V, bx, by, bz, w, spread) {
    var off = V.ballR + 0.02 + (spread || 0);
    armIK(P, 1, bx + off, by - 0.02, bz - 0.075, w, 0); armIK(P, -1, bx - off, by - 0.02, bz - 0.075, w, 0);
  }
  function ballAt(P, x, y, z, w) { P[BX] = lerp(P[BX], x, w); P[BY] = lerp(P[BY], y, w); P[BZ] = lerp(P[BZ], z, w); }
  function env(u, a, b) { return sstep(0, a, u) * (1 - sstep(b, 1, u)); }
  function mixRange(P, Q, i0, i1, w) { for (var i = i0; i < i1; i++) P[i] += (Q[i] - P[i]) * w; }

  function strideLen(v) { var r = sstep(1.9, 3.3, v); v = min(v, 10.5); return max(0.9, lerp(0.85 + 0.36 * v, 0.75 + 0.62 * v - 0.024 * v * v, r)); }

  /* ---- locomotion: idle -> walk -> jog -> run -> sprint, feet placed by IK on a ground-fixed stance path ---- */
  function locoPose(P, V, e) {
    var v = V.speedS, ph = V.phase, t = V.time, i, k, sg, b;
    for (i = 0; i < NP; i++) P[i] = 0;
    var mov = sstep(0.12, 0.8, v), run = sstep(1.9, 3.3, v), spr = sat((v - 3.5) / 5.0), idle = 1 - mov;
    var L = strideLen(v);
    var stLen = min(lerp(0.81, lerp(0.74, 0.78, spr), run), 0.62 * L), duty = stLen / L;
    var zf = stLen * lerp(0.48, 0.44, run), zb = zf - stLen;
    var lean = (lerp(0.03, lerp(0.10, 0.20, spr), run) * mov) * (1 - 1.4 * V.back) + V.leanF;
    var breath = sin(t * 1.7 + V.seed * 6.283), sway = sin(t * 0.55 + V.seed * 9.1), c2 = cos(2 * PI * ph), s2 = sin(2 * PI * ph + 0.5);
    var hB = lerp(0.055, lerp(0.14, 0.34, spr), run);
    P[PX] = idle * 0.016 * sway + mov * (1 - run) * 0.016 * sin(2 * PI * ph + 0.7);
    P[PPITCH] = lean * 0.45; P[SPITCH] = lean * 0.75 + idle * 0.012 * breath;
    var gy = -mov * lerp(0.07, 0.13, run) * c2, gr = mov * lerp(0.045, 0.06, run) * s2 + idle * 0.02 * sway;
    P[PYAW] = gy; P[SYAW] = -gy * lerp(1.7, 2.0, run);
    P[PROLL] = gr + V.leanS * 0.55; P[SROLL] = -gr * 0.8 + V.leanS * 0.5;
    var lookW = e.hasBall ? 0.25 : lerp(0.9, 0.45, mov);
    P[HPITCH] = -lean * 0.8 + V.lookP * lookW; P[HYAW] = -(P[PYAW] + P[SYAW]) * 0.8 + V.lookY * lookW; P[HROLL] = -V.leanS * 0.6;
    P[SYAW] += V.lookY * 0.18 * lookW * idle;
    /* legs */
    for (k = 0; k < 2; k++) {
      sg = k ? -1 : 1; b = k ? LEG_R : LEG_L;
      var p = frac(ph + (k ? 0.5 : 0)), bz, by, th, toe = 0;
      if (p < duty) {
        var uu = p / duty; bz = zf - uu * stLen; by = 0;
        th = lerp(-0.24 * (1 - sat(uu / 0.2)) + 0.95 * pow(sat((uu - 0.5) / 0.5), 1.6), -0.05 * (1 - sat(uu / 0.15)) + 1.0 * pow(sat((uu - 0.4) / 0.6), 1.4), run);
        toe = max(0, th);
      } else {
        var w = (p - duty) / (1 - duty), e1 = 1 - pow(1 - w, 1.7);
        bz = zb + stLen * e1; by = hB * sin(PI * pow(w, 0.8));
        var thEnd = lerp(0.95, 1.0, run), pk = lerp(0.55, lerp(1.05, 1.5, spr), run), land = lerp(-0.24, -0.05, run);
        th = w < 0.3 ? lerp(thEnd, pk, smooth(w / 0.3)) : lerp(pk, land, smooth((w - 0.3) / 0.6));
      }
      bz = bz * mov + idle * (0.115 + sg * 0.03 * V.seedSign); by *= mov; th *= mov;
      ankleFromBall(bz, by, th);
      P[b + L_TX] = sg * lerp(0.108, lerp(0.078, 0.048, run), mov); P[b + L_TY] = _ay; P[b + L_TZ] = _az;
      P[b + L_FPITCH] = th; P[b + L_FYAW] = lerp(0.17, 0.05, mov); P[b + L_TOE] = toe * mov; P[b + L_IKW] = 1;
      P[b + L_FLEX] = 0.05; P[b + L_KNEE] = 0.1;
    }
    var pyNom = lerp(0.944 + 0.003 * breath, lerp(0.948, lerp(0.93, 0.925, spr) - lerp(0.028, 0.02, spr) * cos(4 * PI * (ph - duty * 0.5)), run), mov);
    for (k = 0; k < 2; k++) {
      sg = k ? -1 : 1; b = k ? LEG_R : LEG_L;
      var dz = P[b + L_TZ], dx = P[b + L_TX] - sg * HIPX - P[PX]; if (dz < 0) dz *= 0.7;
      pyNom = smin(pyNom, P[b + L_TY] + sqrt(max(0.0004, LEGMAX * LEGMAX - dz * dz - dx * dx)) + 0.03, 0.02);
    }
    P[PY] = pyNom;
    /* arms */
    var c = cos(2 * PI * ph + 0.15);
    for (k = 0; k < 2; k++) {
      sg = k ? -1 : 1; b = k ? ARM_R : ARM_L;
      var s = sg > 0 ? -c : c, fw = max(s, 0);
      var runFlex = lerp(0.6, 1.0, spr) * s * (s > 0 ? 0.85 : 1.1) - 0.1;
      P[b + A_FLEX] = idle * 0.04 + mov * lerp(0.40 * s - 0.03, runFlex, run);
      P[b + A_ELBOW] = idle * (0.22 + 0.03 * sway) + mov * lerp(0.22 + 0.2 * fw, lerp(1.35, 1.5, spr) + 0.32 * s, run);
      P[b + A_ABD] = lerp(0.075, 0.17, run) + idle * 0.01 * breath;
      P[b + A_TWIST] = lerp(0.28, 0.42 + 0.2 * fw, run);
      P[b + A_WRIST] = 0.12;
    }
    /* ball carry position (also the reference point actions start from) */
    var cy = P[PY] + 0.165 - 0.02 * run + 0.012 * run * sin(4 * PI * ph), cz = 0.275 + lean * 0.4, cx = 0.03 * run * c2;
    P[BX] = cx; P[BY] = cy; P[BZ] = cz;
    if (e.hasBall) { hands(P, V, cx, cy, cz, 1, 0); P[SYAW] *= 0.55; P[BHL] = P[BHR] = 1; }
  }

  /* ---- actions: each starts from the locomotion pose in P and overrides what it needs ---- */
  /* piecewise cubic (Hermite, finite-difference tangents) keyframes: unlike kf() the value keeps its velocity through a key,
     which a swinging limb needs. k = [t0,v0,t1,v1,...] */
  function kh(u, k) {
    var n = k.length, i;
    if (u <= k[0]) return k[1];
    for (i = 2; i < n; i += 2) {
      if (u <= k[i]) {
        var t0 = k[i - 2], v0 = k[i - 1], t1 = k[i], v1 = k[i + 1], h = t1 - t0, s = (u - t0) / h;
        var m0 = i > 2 ? (v1 - k[i - 3]) / (t1 - k[i - 4]) : (v1 - v0) / h, m1 = i + 2 < n ? (k[i + 3] - v0) / (k[i + 2] - t0) : (v1 - v0) / h;
        var s2 = s * s, s3 = s2 * s;
        return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * h * m1;
      }
    }
    return k[n - 1];
  }
  /* ---- kick (drop punt / kick from the hand). Key times below assume contact at u = 0.55 (IR.ACTIONS.kick.contact);
     kickU() remaps action time so they follow the configured contact fraction.
     The kicking leg is driven by joint angles (hip flexion, knee flexion) so the knee can only ever hinge backwards and the
     leg keeps its length through the swing; the support leg is planted by IK on a ground-fixed track. ---- */
  var KUC = 0.55;
  var KK_FLEX = [0.12, -0.20, 0.26, -0.27, 0.38, -0.36, 0.46, 0.02, 0.55, 0.90, 0.66, 0.98, 0.78, 0.86, 0.90, 0.52, 1, 0.38];
  var KK_FLEXP = [0.46, 0, 0.55, 0.03, 0.66, 0.58, 0.78, 0.44, 0.90, 0.06, 1, 0];
  var KK_KNEE = [0.12, 0.50, 0.26, 0.95, 0.38, 1.75, 0.45, 1.70, 0.55, 0.42, 0.61, 0.10, 0.78, 0.14, 0.90, 0.62, 1, 0.66];
  var KK_ANK = [0.12, -0.45, 0.38, -0.75, 0.55, -0.62, 0.70, -0.55, 0.90, -0.12, 1, 0];
  var KICK_PY = [0, 0.935, 0.30, 0.925, 0.46, 0.905, 0.55, 0.915, 0.70, 0.955, 0.88, 0.945, 1, 0.94];
  var KICK_PP = [0, 0.04, 0.38, 0.15, 0.55, 0.03, 0.68, -0.08, 0.86, 0.0, 1, 0.03];
  var KICK_SP = [0, 0.1, 0.38, 0.24, 0.55, 0.20, 0.68, 0.14, 0.86, 0.22, 1, 0.1];
  var KICK_YAW = [0, 0, 0.14, 0.10, 0.38, 0.44, 0.55, -0.06, 0.68, -0.40, 0.86, -0.18, 1, 0];
  var _kx = 0, _ky = 0, _kz = 0;
  function kRotX(a) { var c = cos(a), s = sin(a), y = _ky * c - _kz * s; _kz = _ky * s + _kz * c; _ky = y; }
  function kRotY(a) { var c = cos(a), s = sin(a), x = _kx * c + _kz * s; _kz = -_kx * s + _kz * c; _kx = x; }
  function kRotZ(a) { var c = cos(a), s = sin(a), x = _kx * c - _ky * s; _ky = _kx * s + _ky * c; _kx = x; }
  /* model-space centre of a ball resting on the instep of leg sg for an FK leg pose under the given pelvis pose -> _kx,_ky,_kz */
  function kickBoot(sg, r, flex, abd, knee, ankle, px, py, pitch, yaw, roll) {
    _kx = 0; _ky = -0.02 + 0.85 * r; _kz = 0.10 + 0.53 * r;
    kRotX(-ankle); _ky -= L_SHIN; kRotX(knee); _ky -= L_THIGH;
    kRotZ(sg * abd); kRotX(-flex); _kx += sg * HIPX; _ky -= 0.03;
    kRotZ(roll); kRotX(pitch); kRotY(yaw); _kx += px; _ky += py;
  }
  function kickU(u) { var c = IR.ACTIONS.kick.contact; c = c > 0.2 && c < 0.9 ? c : KUC; return u < c ? u * KUC / c : KUC + (u - c) * (1 - KUC) / (1 - c); }
  /* while kicking, the gait phase is slaved to the kick so the run cycle hands over to it (kicking foot in mid-stance at the
     start) and takes over from it (kicking foot touching down as the next stride at the end) without a snap */
  function kickPhase(V, u, dur, side) {
    var v = V.speedS; if (v < 0.3 || V.back > 0.5) return;
    var L = strideLen(v), run = sstep(1.9, 3.3, v), spr = sat((v - 3.5) / 5.0), duty = min(lerp(0.81, lerp(0.74, 0.78, spr), run), 0.62 * L) / L;
    var pk = u < 0.5 ? 0.31 * duty + v * u * dur / L : 1.03 - v * (1 - u) * dur / L;
    V.phase = frac(pk + (side < 0 ? 0 : 0.5));
  }
  var ACT = {};
  ACT.kick = function (P, V, u, a) {
    var k = a.side < 0 ? 1 : -1, p = -k, pw = sat(num(a.param, 0.7)), cy = P[BY], cz = P[BZ];
    u = kickU(u);
    var ev = sstep(0, 0.14, u) * (1 - sstep(0.88, 1, u)), dur = V.actDur, t = u * dur, tc = KUC * dur;
    var vr = V.speedS, mov = sstep(0.12, 0.8, vr), v = min(vr, 5.2) / V.scale, r = V.ballR;
    /* kicking leg: last push-off on the ground, then back-swing -> knee-led drive -> whip to extension -> follow-through */
    var zk = mov * 0.12 - 0.04 * (1 - mov) - v * t, lk = sstep(0.05, 0.2, u);
    ankleFromBall(max(zk, -0.42), 0.02 * lk, 0.95 * lk); legIK(P, k, k * 0.09, _ay, _az, 0.95 * lk, ev);
    var fl = kh(u, KK_FLEX) + pw * kh(u, KK_FLEXP), kn = max(0.05, kh(u, KK_KNEE) - 0.25 * (1 - pw) * sstep(0.26, 0.38, u) * (1 - sstep(0.40, 0.5, u)));
    legFK(P, k, fl, 0.05 + 0.04 * sstep(0.5, 0.7, u), kn, kh(u, KK_ANK), ev * sstep(0.10, 0.25, u));
    /* pelvis + trunk: hips open on the back-swing and rotate through; trunk over the ball, upright at contact, then over again */
    var rise = 0.02 * pw * sstep(0.5, 0.7, u) + 0.03 * mov * sstep(0.6, 0.74, u) * (1 - sstep(0.86, 1, u));
    var py = kf(u, KICK_PY) + rise, pp = kh(u, KICK_PP) - 0.06 * pw * sstep(0.55, 0.68, u) * (1 - sstep(0.74, 0.9, u)), yw = k * kh(u, KICK_YAW);
    var rl = -k * 0.08 * sstep(0.3, 0.6, u), px = p * 0.03;
    /* support leg: final stride, plant beside the ball line, ride the ground back under the body, toe off into the next stride */
    var zc = 0.19, tp = max(0.2 * dur, tc - (0.48 - zc) / max(v, 0.01)), zg = zc - v * (t - tc), sz, sy, sp;
    if (t < tp) {
      var q = t / tp, zs = lerp(zc - 0.13, -0.10, mov);
      sz = lerp(zs, zc + v * (tc - tp), q * q * (3 - 2 * q)); sy = (0.045 + 0.075 * mov) * sin(PI * pow(q, 0.8)) + 0.05 * mov * (1 - q);
      sp = lerp(0.55 * mov, -0.14 - 0.1 * mov, sstep(0.1, 0.9, q));
    } else {
      var off = sat((-0.30 - zg) / 0.55);
      sz = max(zg, -0.30) - 0.12 * off; sy = 0.17 * off * (2 - off);
      sp = lerp(-0.14 - 0.1 * mov, 0, sat((t - tp) / (0.06 * dur))) + 0.85 * sstep(-0.04, -0.30, zg) + 0.3 * pw * sstep(0.53, 0.68, u) * (1 - sstep(0.78, 0.9, u)) + 0.3 * off;
    }
    ankleFromBall(sz + 0.125, sy, sp); legIK(P, p, p * 0.085, _ay, _az, sp, ev);
    var dz = _az < 0 ? _az * 0.7 : _az;
    py = smin(py, _ay + sqrt(max(0.0004, LEGMAX * LEGMAX - dz * dz)) + 0.03 + 0.5 * sy, 0.02);
    P[PY] = lerp(P[PY], py, ev); P[PPITCH] = lerp(P[PPITCH], pp, ev); P[SPITCH] = lerp(P[SPITCH], kh(u, KICK_SP), ev);
    P[PYAW] = lerp(P[PYAW], yw, ev); P[SYAW] = lerp(P[SYAW], -yw * 1.2, ev);
    P[PROLL] = lerp(P[PROLL], rl, ev); P[PX] = lerp(P[PX], px, ev);
    P[HPITCH] = lerp(P[HPITCH], 0.35 * (1 - sstep(0.55, 0.8, u)), ev);
    /* ball: carried down by the guiding (kick-side) hand, released, then falls onto the boot's position at contact */
    kickBoot(k, r, kh(KUC, KK_FLEX) + pw * kh(KUC, KK_FLEXP), 0.05, kh(KUC, KK_KNEE), kh(KUC, KK_ANK), px, kf(KUC, KICK_PY), kh(KUC, KICK_PP), k * kh(KUC, KICK_YAW), -k * 0.08 * sstep(0.3, 0.6, KUC));
    var cx2 = _kx, cy2 = _ky, cz2 = _kz, UR = 0.21, w = sat(u / UR), drop = w * w * (2 - w), fall = sat((u - UR) / (KUC - UR));
    var rx = cx2 + k * 0.01, ry = min(cy2 + 0.50, cy - 0.17), rz = min(cz2 - 0.07, cz + 0.15);
    var bx = lerp(0, rx, drop), by = lerp(cy, ry, drop), bz = lerp(cz, rz, drop);
    bx = lerp(bx, cx2, fall); by = lerp(by, cy2, fall * (0.5 + 0.5 * fall)); bz = lerp(bz, cz2, fall);
    ballAt(P, bx, by, bz, 1);
    var gk = 1 - sstep(UR - 0.03, UR + 0.03, u), gp = 1 - sstep(0.07, 0.14, u), hw = sstep(0, 0.1, u), off2 = r + 0.02;
    var hy = max(by, ry) - 0.02, hz = max(bz, cz) - 0.075;
    armIK(P, k, bx + k * off2, hy, hz, hw * (1 - sstep(UR + 0.02, UR + 0.14, u)), 0); armIK(P, p, bx + p * off2, hy, hz, hw * gp, 0);
    P[k > 0 ? BHL : BHR] *= gk; P[k > 0 ? BHR : BHL] *= gp;
    var sw = sstep(0.3, 0.64, u), back = 1 - sstep(0.7, 0.9, u);
    armFK(P, p, lerp(0.05, 1.15, sw) * back, 0.5, 0.2, lerp(0.5, 0.4, sw), sstep(0.07, 0.2, u) * ev);
    armFK(P, k, lerp(0.15, -0.8, sw) * back, lerp(0.45, 0.8, sw), 0, 0.35, sstep(UR + 0.02, UR + 0.14, u) * ev);
  };
  ACT.handpass = function (P, V, u, a) {
    var h = a.side < 0 ? -1 : 1, q = -h, cy = P[BY], cz = P[BZ], ev = env(u, 0.2, 0.75);
    var bx = h * 0.05, by = cy - 0.06, bz = cz + 0.09;
    ballAt(P, bx, by, bz, sstep(0, 0.25, u));
    armIK(P, h, bx + h * 0.045, by - V.ballR - 0.03, bz - 0.09, ev, 0); P[(h > 0 ? ARM_L : ARM_R) + A_SUP] = 1.45 * ev;
    var pz = kf(u, HP_Z), pr = kf(u, HP_R);
    armIK(P, q, bx + q * lerp(0.03, 0.2, pr), by - 0.02 + 0.12 * sstep(0.5, 0.8, u) - 0.05 * pr, bz - V.ballR - 0.1 + pz, ev, 0.3);
    P[SPITCH] += 0.16 * ev; P[SYAW] += h * (0.25 - 0.55 * sstep(0.25, 0.65, u)) * ev; P[HPITCH] += 0.1 * ev;
    P[h > 0 ? BHR : BHL] *= 1 - sstep(0.02, 0.2, u);
  };
  var HP_Z = [0, -0.1, 0.24, -0.3, 0.5, 0.0, 0.72, 0.26, 1, 0.05], HP_R = [0, 0.6, 0.24, 1, 0.5, 0, 0.72, 0, 1, 0.5];
  ACT.catch = function (P, V, u, a, e) {
    var cy = P[BY], cz = P[BZ], r = sstep(0, 0.36, u), back = sstep(0.42, 1, u);
    var by = lerp(cy + 0.2, cy, back), bz = lerp(cz + 0.22, cz, back);
    ballAt(P, 0, by, bz, 1);
    hands(P, V, 0, by, bz, max(r, e.hasBall ? 1 : 0) * (e.hasBall ? 1 : 1 - sstep(0.8, 1, u)), 0.03 * (1 - sstep(0.3, 0.45, u)));
    P[SPITCH] += 0.08 * r * (1 - back); P[HPITCH] += 0.12 * r * (1 - back);
  };
  function airLegs(P, side, air, drive) {
    var lead = side < 0 ? 1 : -1;
    legFK(P, lead, 1.05 * drive, 0.05, 1.55 * drive, -0.3, air); legFK(P, -lead, -0.22, 0.04, 0.3, -0.75, air);
  }
  ACT.mark = function (P, V, u, a, e) {
    var air = sat(num(e.y, 0) / 0.15), cy = P[BY], cz = P[BZ];
    var up = sstep(0.04, 0.42, u), down = sstep(0.62, 1, u), reach = up * (1 - down);
    var crouch = (1 - air) * (1 - 0.6 * reach);
    P[PY] = lerp(P[PY] - 0.09 * crouch * env(u, 0.1, 0.9), 0.955, air); P[PPITCH] = lerp(P[PPITCH], -0.04, air);
    var by = lerp(cy, 2.10, reach), bz = lerp(cz, 0.16, reach);
    ballAt(P, 0, by, bz, 1);
    var hw = max(sstep(0.0, 0.3, u), e.hasBall ? 1 : 0) * (e.hasBall ? 1 : 1 - sstep(0.85, 1, u));
    armIK(P, 1, 0.105 + 0.03 * reach, by - 0.09 * reach - 0.02, bz - 0.075 * (1 - reach) - 0.03 * reach, hw, 0.7 * reach);
    armIK(P, -1, -0.105 - 0.03 * reach, by - 0.09 * reach - 0.02, bz - 0.075 * (1 - reach) - 0.03 * reach, hw, 0.7 * reach);
    P[SPITCH] = lerp(P[SPITCH], -0.1, reach); P[HPITCH] = lerp(P[HPITCH], -0.45, reach); P[HYAW] *= (1 - reach); P[SYAW] *= (1 - reach);
    airLegs(P, a.side, air, 1);
  };
  ACT.spoil = function (P, V, u, a, e) {
    var air = sat(num(e.y, 0) / 0.15), q = a.side < 0 ? 1 : -1, ev = env(u, 0.3, 0.7), hit = sstep(0.25, 0.5, u) * (1 - sstep(0.6, 0.9, u));
    P[PY] = lerp(P[PY] - 0.08 * (1 - air) * env(u, 0.1, 0.9), 0.955, air);
    armIK(P, q, q * 0.06, lerp(1.45, 2.06, hit), lerp(0.05, 0.34, hit), ev, 0.5);
    armFK(P, -q, -0.45, 0.55, 0, 0.5, ev);
    P[SPITCH] = lerp(P[SPITCH], 0.05, ev); P[SYAW] += -q * 0.35 * hit; P[HPITCH] = lerp(P[HPITCH], -0.35, ev);
    airLegs(P, -a.side, air, 0.6);
  };
  ACT.pickup = function (P, V, u, a, e) {
    var cy = P[BY], cz = P[BZ], d = u < 0.55 ? sstep(0, 0.55, u) : 1 - sstep(0.55, 1, u), up = sstep(0.55, 1, u);
    P[PY] = lerp(P[PY], 0.60, d); P[PPITCH] += 0.5 * d; P[SPITCH] += 0.78 * d; P[HPITCH] -= 0.45 * d; P[PZ] -= 0.08 * d;
    var by = lerp(0.115, cy, up), bz = lerp(0.50, cz, up);
    ballAt(P, 0, by, bz, 1);
    hands(P, V, 0, by, bz, max(sstep(0.05, 0.4, u), e.hasBall ? 1 : 0), 0);
    P[BHL] *= sstep(0.5, 0.62, u); P[BHR] *= sstep(0.5, 0.62, u);
  };
  var SOLO_Y = [0, 0, 0.2, -0.05, 0.5, -1, 0.8, -0.03, 1, 0];
  ACT.solo = function (P, V, u) {
    var k = V.actLeg, cy = P[BY], cz = P[BZ], w = sstep(0.18, 0.44, u) * (1 - sstep(0.58, 0.84, u)), ev = env(u, 0.2, 0.8);
    legIK(P, k, k * 0.095, 0.25, 0.42, -0.3, w);
    var d = kf(u, SOLO_Y), by = d <= -0.05 ? lerp(cy - 0.05, 0.385, (-d - 0.05) / 0.95) : cy + d, bz = cz + 0.24 * sstep(0.15, 0.5, u) * (1 - sstep(0.5, 0.85, u));
    ballAt(P, k * 0.06 * w, by, bz, 1);
    hands(P, V, 0, cy - 0.07 * ev, cz + 0.05 * ev, 1, 0.03 * ev);
    P[SPITCH] += 0.14 * ev; P[HPITCH] += 0.28 * ev; P[PY] -= 0.015 * w;
    var away = sstep(0.14, 0.22, u) * (1 - sstep(0.76, 0.86, u)); P[BHL] *= 1 - away; P[BHR] *= 1 - away;
  };
  var BNC_Y = [0, 0, 0.14, 0.08, 0.45, 1, 0.82, 0.12, 1, 0], BNC_Z = [0, 0, 0.45, 0.30, 0.82, 0.08, 1, 0];
  ACT.bounce = function (P, V, u, a) {
    var q = a.side < 0 ? 1 : -1, cy = P[BY], cz = P[BZ], ev = env(u, 0.15, 0.85), d = kf(u, BNC_Y);
    var by = lerp(cy, V.ballR + 0.005, d), bz = cz + kf(u, BNC_Z), bx = q * 0.13 * ev;
    ballAt(P, bx, by, bz, 1);
    var b = q > 0 ? ARM_L : ARM_R;
    armIK(P, q, bx + q * 0.03, max(by, 0.78) + V.ballR + 0.03, bz - 0.09, 1, 0.2); P[b + A_SUP] = -1.2 * ev;
    P[(q > 0 ? ARM_R : ARM_L) + A_IKW] *= (1 - ev); P[q > 0 ? BHR : BHL] *= 1 - ev;
    P[q > 0 ? BHL : BHR] *= 1 - sstep(0.1, 0.18, u) * (1 - sstep(0.8, 0.9, u));
    P[SPITCH] += 0.2 * ev; P[HPITCH] += 0.2 * ev; P[SYAW] += -q * 0.15 * ev;
  };
  var TK_D = [0, 0, 0.4, 1, 0.8, 0.85, 1, 0];
  ACT.tackle = function (P, V, u, a) {
    var d = kf(u, TK_D), sd = a.side < 0 ? -1 : 1, close = sstep(0.3, 0.6, u);
    P[PY] = lerp(P[PY], 0.86, d); P[PPITCH] += 0.28 * d; P[SPITCH] += 0.42 * d; P[HPITCH] -= 0.25 * d; P[HYAW] = lerp(P[HYAW], sd * 0.5, d);
    armIK(P, 1, lerp(0.34, 0.10, close), 1.10, 0.40 + 0.12 * d, d, 0.8); armIK(P, -1, -lerp(0.34, 0.10, close), 1.04, 0.40 + 0.12 * d, d, 0.8);
  };
  ACT.tackled = function (P, V, u, a, e) {
    var d = env(u, 0.25, 0.8), sd = a.side < 0 ? -1 : 1, wob = sin(u * PI * 3);
    P[SROLL] += sd * (0.22 * d + 0.07 * wob * d); P[SYAW] += sd * 0.45 * d; P[SPITCH] += 0.2 * d; P[PY] -= 0.06 * d; P[PROLL] += sd * 0.1 * d;
    P[HPITCH] += 0.25 * d; P[PX] += sd * 0.05 * wob * d;
    if (!e.hasBall) { armFK(P, 1, 0.35, 0.12, 0.5, 1.7, d); armFK(P, -1, 0.35, 0.12, 0.5, 1.7, d); }
  };
  var _Q = new Float32Array(NP), _M = new Float32Array(NP);
  function pronePose(Q, P, sd, t) {
    var i; for (i = 0; i < NP; i++) Q[i] = P ? P[i] : 0;
    Q[PX] = 0; Q[PY] = 0.128 + 0.003 * sin(t * 2.2); Q[PZ] = 0.50; Q[PPITCH] = 1.50; Q[PROLL] = 0; Q[PYAW] = 0;
    Q[SPITCH] = -0.10; Q[SROLL] = 0; Q[SYAW] = 0; Q[HPITCH] = -0.32; Q[HYAW] = sd * 0.85; Q[HROLL] = 0;
    for (i = 0; i < 2; i++) {
      var b = i ? ARM_R : ARM_L, sg = i ? -1 : 1, near = sg === sd;
      Q[b + A_FLEX] = 0.02; Q[b + A_ABD] = near ? 1.25 : 1.5; Q[b + A_TWIST] = -1.5; Q[b + A_ELBOW] = near ? 1.25 : 1.6; Q[b + A_SUP] = 0; Q[b + A_WRIST] = 0; Q[b + A_CLAV] = 0; Q[b + A_IKW] = 0;
      b = i ? LEG_R : LEG_L;
      Q[b + L_FLEX] = near ? 0.10 : 0.04; Q[b + L_ABD] = near ? 0.26 : 0.1; Q[b + L_TWIST] = 0; Q[b + L_KNEE] = near ? 0.5 : 0.14; Q[b + L_ANKLE] = -0.95; Q[b + L_TOE] = 0; Q[b + L_IKW] = 0;
    }
    Q[BX] = 0; Q[BY] = 0.12; Q[BZ] = 1.25; Q[BHL] = Q[BHR] = 0;
  }
  var FALL_PP = [0, 0, 0.3, 0.5, 0.7, 1.28, 1, 1.5], FALL_PY = [0, 0, 0.3, 0.22, 0.72, 0.8, 1, 1], FALL_PZ = [0, 0, 0.3, 0.2, 0.7, 0.75, 1, 1];
  ACT.fall = function (P, V, u, a) {
    var sd = a.side < 0 ? -1 : 1, Q = _Q, b, i;
    pronePose(Q, P, sd, V.time);
    var kp = kf(u, FALL_PP) / 1.5, ky = kf(u, FALL_PY), kz = kf(u, FALL_PZ), kl = sstep(0.18, 0.85, u), ka = sstep(0.55, 1, u), br = sstep(0.1, 0.5, u) * (1 - ka);
    P[PX] = lerp(P[PX], Q[PX], kz); P[PY] = lerp(P[PY], Q[PY], ky); P[PZ] = lerp(P[PZ], Q[PZ], kz);
    P[PPITCH] = lerp(P[PPITCH], Q[PPITCH], kp); P[PROLL] *= 1 - kp; P[PYAW] *= 1 - kp;
    mixRange(P, Q, SPITCH, ARM_L, kl);
    for (i = 0; i < 2; i++) {
      b = i ? ARM_R : ARM_L;
      armFK(P, i ? -1 : 1, min(2.6, 0.95 + P[PPITCH] + P[SPITCH]), 0.3, 0, 0.45, br);   // brace toward the turf
      mixRange(P, Q, b, b + A_IKW, ka); P[b + A_IKW] *= (1 - sstep(0, 0.3, u));
      b = i ? LEG_R : LEG_L; var w0 = P[b + L_IKW];
      mixRange(P, Q, b, b + L_IKW, kl); P[b + L_IKW] = w0 * (1 - sstep(0.2, 0.55, u));
      P[b + L_KNEE] += 0.7 * sstep(0.1, 0.4, u) * (1 - sstep(0.5, 0.9, u));
    }
    mixRange(P, Q, BX, NP, kl);
  };
  ACT.getup = function (P, V, u, a) {
    var sd = V.actSide, Q = _Q, M = _M, i, b, lead = -sd;
    pronePose(Q, P, sd, V.time);
    for (i = 0; i < NP; i++) M[i] = Q[i];
    M[PY] = 0.50; M[PZ] = 0.24; M[PPITCH] = 0.92; M[SPITCH] = 0.18; M[HPITCH] = -0.5; M[HYAW] = 0;
    for (i = 0; i < 2; i++) {
      b = i ? ARM_R : ARM_L; M[b + A_FLEX] = 1.12; M[b + A_ABD] = 0.16; M[b + A_TWIST] = 0; M[b + A_ELBOW] = 0.18;
      b = i ? LEG_R : LEG_L; M[b + L_FLEX] = 0.5; M[b + L_ABD] = 0.1; M[b + L_KNEE] = 1.32; M[b + L_ANKLE] = -0.6;
    }
    b = lead > 0 ? LEG_L : LEG_R;
    M[b + L_IKW] = 1; M[b + L_TX] = lead * 0.14; M[b + L_TY] = 0.09; M[b + L_TZ] = 0.36; M[b + L_FPITCH] = 0; M[b + L_FYAW] = 0.1;
    var k1 = sstep(0, 0.5, u), k2 = sstep(0.45, 1, u);
    for (i = 0; i < NP; i++) {
      var isT = (i >= LEG_L && ((i - LEG_L) % 12) >= L_TX) || (i >= ARM_L && i < LEG_L && ((i - ARM_L) % 12) >= A_TX);
      if (isT) continue;
      P[i] = lerp(lerp(Q[i], M[i], k1), P[i], k2);
    }
    /* lead foot target: from the kneel spot to the gait target */
    P[b + L_TX] = lerp(M[b + L_TX], P[b + L_TX], k2); P[b + L_TY] = lerp(M[b + L_TY], P[b + L_TY], k2); P[b + L_TZ] = lerp(M[b + L_TZ], P[b + L_TZ], k2);
    P[b + L_FPITCH] *= k2; P[b + L_IKW] = max(k1, k2);
    b = lead > 0 ? LEG_R : LEG_L; P[b + L_IKW] = sstep(0.6, 0.9, u);
    P[ARM_L + A_IKW] *= k2; P[ARM_R + A_IKW] *= k2;
  };
  var DV_K = [0, 0, 0.15, 0.12, 0.45, 0.82, 0.75, 0.98, 1, 1], DV_X = [0, 0, 0.15, 0.12, 0.45, 0.85, 0.75, 1.25, 1, 1.35];
  ACT.dive = function (P, V, u, a, e) {
    var d = a.side < 0 ? 1 : -1, h = sat(num(a.param, 0.4)), k = kf(u, DV_K), fk = sstep(0.1, 0.32, u), land = sstep(0.55, 0.8, u);
    var py = u < 0.15 ? lerp(P[PY], 0.82, u / 0.15) : (u < 0.45 ? lerp(0.82, 0.48 + 0.78 * h, smooth((u - 0.15) / 0.3)) : lerp(0.48 + 0.78 * h, 0.21, pow(land, 1.5)));
    P[PX] = d * kf(u, DV_X); P[PY] = py; P[PROLL] = -d * k * 1.48; P[PPITCH] = lerp(P[PPITCH], 0.05, fk); P[PYAW] *= 1 - fk;
    P[SROLL] = lerp(P[SROLL], -d * 0.22 * (1 - land), fk); P[SYAW] *= 1 - fk; P[SPITCH] = lerp(P[SPITCH], 0.0, fk);
    P[HROLL] = -d * 0.25 * fk; P[HPITCH] = lerp(P[HPITCH], -0.1, fk); P[HYAW] *= 1 - fk;
    var aw = sstep(0.08, 0.42, u);
    armFK(P, d, 2.95, 0.12, 0, 0.1, aw); armFK(P, -d, 2.75, -0.05, 0, 0.35, aw);
    legFK(P, d, -0.08 + 0.1 * land, 0.05, 0.45 * k, -0.7, fk); legFK(P, -d, 0.15 * k, 0.32 * k, 0.28 * k + 0.5 * (1 - k) * fk, -0.7, fk);
    var r = k * 1.48;
    ballAt(P, P[PX] + d * sin(r) * 1.12, py + cos(r) * 1.12, 0.1, fk); P[BHL] *= 1 - fk; P[BHR] *= 1 - fk;
  };
  var BLK_D = [0, 0, 0.5, 1, 0.8, 0.85, 1, 0];
  ACT.block = function (P, V, u) {
    var d = kf(u, BLK_D);
    armFK(P, 1, 2.25, 0.7, 0, 0.25, d); armFK(P, -1, 2.25, 0.7, 0, 0.25, d);
    P[SPITCH] += 0.1 * d; P[PY] -= 0.03 * d; P[HPITCH] -= 0.1 * d;
  };
  ACT.celebrate = function (P, V, u, a) {
    var ev = env(u, 0.12, 0.85), t = V.time, v = (V.id + (a.side < 0 ? 1 : 0)) % 3, s9 = sin(t * 10);
    if (v === 0) {
      armFK(P, -1, 2.35 + 0.3 * s9, 0.3, 0, 1.25 - 0.55 * s9, ev); armFK(P, 1, 0.35, 0.2, 0.3, 1.3, ev * 0.8);
    } else if (v === 1) {
      armFK(P, 1, 2.8, 0.42 + 0.1 * sin(t * 6), 0, 0.2, ev); armFK(P, -1, 2.8, 0.42 - 0.1 * sin(t * 6), 0, 0.2, ev);
    } else {
      armFK(P, 1, 0.1, 1.42, -0.3, 0.1, ev); armFK(P, -1, 0.1, 1.42, -0.3, 0.1, ev); P[SROLL] += 0.16 * sin(t * 3) * ev;
    }
    P[HPITCH] -= 0.18 * ev; P[SPITCH] -= 0.06 * ev;
  };
  ACT.dejected = function (P, V, u) {
    var ev = env(u, 0.18, 0.88);
    if (V.id % 2) { armIK(P, 1, 0.215, 1.03, 0.02, ev, 1); armIK(P, -1, -0.215, 1.03, 0.02, ev, 1); P[HPITCH] += 0.5 * ev; }
    else { armIK(P, 1, 0.10, 1.80, 0.02, ev, 1); armIK(P, -1, -0.10, 1.80, 0.02, ev, 1); P[HPITCH] += 0.3 * ev; }
    P[SPITCH] += 0.12 * ev; P[HYAW] *= 1 - ev;
  };
  ACT.whistle = function (P, V, u) {
    var ev = env(u, 0.2, 0.8);
    armIK(P, -1, -0.045, 1.575, 0.19, ev, 0); armFK(P, 1, 3.0, 0.1, 0, 0.06, ev);
  };
  ACT.pointFree = function (P, V, u, a) {
    var ev = env(u, 0.18, 0.85), dl = wrapPi(num(a.param, V.facingS) - V.facingS), dx = -sin(dl), dz = cos(dl), sg = dx >= 0 ? 1 : -1;
    armIK(P, sg, sg * V.shX + dx * 0.53, 1.46, dz * 0.53, ev, 0.2);
    P[SYAW] += atan2(dx, max(dz, 0.2)) * 0.3 * ev; P[HYAW] = lerp(P[HYAW], clamp(atan2(dx, dz), -1, 1) * 0.7, ev);
  };
  var TU_Y = [0, 0.82, 0.35, 0.72, 0.6, 1.72, 0.8, 1.98, 1, 1.3];
  ACT.throwUp = function (P, V, u, a, e) {
    var by = kf(u, TU_Y), ev = e.hasBall ? 1 : env(u, 0.1, 0.8);
    ballAt(P, 0, by, 0.40, 1); hands(P, V, 0, by, 0.40, ev, 0);
    P[PY] -= 0.06 * env(u, 0.35, 0.5) * (1 - sstep(0.35, 0.6, u)); P[HPITCH] -= 0.3 * sstep(0.4, 0.7, u) * (1 - sstep(0.85, 1, u));
  };
  ACT.flag = function (P, V, u) {
    var ev = env(u, 0.14, 0.9);
    armFK(P, -1, 2.7, 0.25 + 0.42 * sin(V.time * 7.5), 0, 0.1, ev);
  };
  ACT.wide = function (P, V, u) {
    var ev = env(u, 0.15, 0.88);
    armFK(P, 1, 0.12, 1.5, -0.2, 0.05, ev); armFK(P, -1, 0.12, 1.5, -0.2, 0.05, ev);
  };

  /* ================= IK + pose application ================= */
  var V3 = THREE.Vector3, Q4 = THREE.Quaternion;
  var _a = new V3(), _t = new V3(), _d = new V3(), _n = new V3(), _ud = new V3(), _ld = new V3(), _X = new V3(), _Y = new V3(), _Z = new V3(), _pole = new V3(), _v = new V3();
  var _qP = new Q4(), _qU = new Q4(), _qL = new Q4(), _qT = new Q4(), _qS = new Q4(), _qF = new Q4(), _mB = new THREE.Matrix4(), _eu = new THREE.Euler(), _YAX = new V3(0, 1, 0);
  function setE(bone, x, y, z, order) { _eu.set(x, y, z, order); bone.quaternion.setFromEuler(_eu); }
  /* two-bone IK in world space. in: _t target, _pole bend hint. out: bone quaternions; _qL = world rotation of the lower bone */
  function solveLimb(upper, lower, l1, l2, isArm, w, twist) {
    _a.setFromMatrixPosition(upper.matrixWorld);
    _d.subVectors(_t, _a); var len = _d.length(); if (!(len > 1e-5)) return false;
    _d.multiplyScalar(1 / len);
    len = clamp(len, abs(l1 - l2) + 0.05 * l1, (l1 + l2) * 0.9985);
    var cA = clamp((l1 * l1 + len * len - l2 * l2) / (2 * l1 * len), -1, 1), sA = sqrt(1 - cA * cA);
    _n.copy(_pole).addScaledVector(_d, -_pole.dot(_d));
    if (_n.lengthSq() < 1e-6) { _n.set(0, 1, 0).addScaledVector(_d, -_d.y); if (_n.lengthSq() < 1e-6) _n.set(1, 0, 0); }
    _n.normalize();
    _ud.copy(_d).multiplyScalar(cA).addScaledVector(_n, sA);
    _ld.copy(_d).multiplyScalar(len).addScaledVector(_ud, -l1).normalize();
    _Y.copy(_ud).negate(); _Z.copy(_n); if (isArm) _Z.negate();
    _X.crossVectors(_Y, _Z).normalize(); _Z.crossVectors(_X, _Y);
    _mB.makeBasis(_X, _Y, _Z); _qU.setFromRotationMatrix(_mB);
    _Y.copy(_ld).negate(); _Z.crossVectors(_X, _Y).normalize();
    _mB.makeBasis(_X, _Y, _Z); _qL.setFromRotationMatrix(_mB);
    _mB.extractRotation(upper.parent.matrixWorld); _qP.setFromRotationMatrix(_mB);
    _qT.copy(_qP).invert().multiply(_qU);
    if (w >= 0.999) upper.quaternion.copy(_qT); else upper.quaternion.slerp(_qT, w);
    _qT.copy(_qU).invert().multiply(_qL);
    if (twist) { _qS.setFromAxisAngle(_YAX, twist); _qT.multiply(_qS); }
    if (w >= 0.999) lower.quaternion.copy(_qT); else lower.quaternion.slerp(_qT, w);
    return true;
  }
  function applyPose(V, P) {
    var B = V.bones, s = V.scale, i, sg, b, w;
    B[PELVIS].position.set(P[PX], P[PY], P[PZ]);
    setE(B[PELVIS], P[PPITCH], P[PYAW], P[PROLL], 'YXZ');
    setE(B[SPINE], P[SPITCH] * 0.5, P[SYAW] * 0.5, P[SROLL] * 0.5, 'YXZ'); B[CHEST].quaternion.copy(B[SPINE].quaternion);
    setE(B[NECK], P[HPITCH] * 0.4, P[HYAW] * 0.4, P[HROLL] * 0.4, 'YXZ'); setE(B[HEAD], P[HPITCH] * 0.6, P[HYAW] * 0.6, P[HROLL] * 0.6, 'YXZ');
    for (i = 0; i < 2; i++) {
      sg = i ? -1 : 1; b = i ? ARM_R : ARM_L; w = P[b + A_IKW];
      var cl = P[b + A_CLAV] + (1 - w) * (0.35 * sat((P[b + A_FLEX] - 1.2) / 1.4) + 0.3 * sat((P[b + A_ABD] - 0.9) / 0.7)) + w * 0.4 * sat((P[b + A_TY] - 1.5) / 0.5);
      setE(B[i ? RCLAV : LCLAV], 0, 0, sg * cl, 'XYZ');
      setE(B[i ? RUARM : LUARM], -P[b + A_FLEX], -sg * P[b + A_TWIST], sg * P[b + A_ABD], 'XZY');
      setE(B[i ? RFARM : LFARM], -P[b + A_ELBOW], sg * P[b + A_SUP], 0, 'XYZ');
      setE(B[i ? RHAND : LHAND], 0, 0, -sg * P[b + A_WRIST], 'XYZ');
      b = i ? LEG_R : LEG_L;
      setE(B[i ? RTHIGH : LTHIGH], -P[b + L_FLEX], sg * P[b + L_TWIST], sg * P[b + L_ABD], 'XZY');
      setE(B[i ? RSHIN : LSHIN], P[b + L_KNEE], 0, 0, 'XYZ');
      setE(B[i ? RFOOT : LFOOT], -P[b + L_ANKLE], 0, 0, 'XYZ');
      setE(B[i ? RTOE : LTOE], -P[b + L_TOE], 0, 0, 'XYZ');
    }
    V.object3D.updateMatrixWorld(true);
    var rm = V.rig.matrixWorld;
    for (i = 0; i < 2; i++) {
      sg = i ? -1 : 1; b = i ? LEG_R : LEG_L; w = P[b + L_IKW];
      if (w > 0.002) {
        _t.set(P[b + L_TX], P[b + L_TY], P[b + L_TZ]).applyMatrix4(rm);
        _pole.set(sg * (0.06 + P[b + L_FYAW]), 0.18, 1).applyQuaternion(V.qRig);
        if (solveLimb(B[i ? RTHIGH : LTHIGH], B[i ? RSHIN : LSHIN], L_THIGH * s, L_SHIN * s, false, w, 0)) {
          _eu.set(P[b + L_FPITCH], sg * P[b + L_FYAW], 0, 'YXZ'); _qF.setFromEuler(_eu).premultiply(V.qRig);
          _qT.copy(_qL).invert().multiply(_qF);
          var ft = B[i ? RFOOT : LFOOT];
          if (w >= 0.999) ft.quaternion.copy(_qT); else ft.quaternion.slerp(_qT, w);
        }
      }
      b = i ? ARM_R : ARM_L; w = P[b + A_IKW];
      if (w > 0.002) {
        var pl = P[b + A_POLE];
        _t.set(P[b + A_TX], P[b + A_TY], P[b + A_TZ]).applyMatrix4(rm);
        _pole.set(sg * (0.3 + 0.7 * pl), -0.85 + 0.55 * pl, -0.45).applyQuaternion(V.qRig);
        solveLimb(B[i ? RUARM : LUARM], B[i ? RFARM : LFARM], L_UARM * s, L_FARM * s, true, w, sg * P[b + A_SUP]);
      }
    }
    V.object3D.updateMatrixWorld(true);
  }

  /* ================= shared state ================= */
  var S = { quality: 'medium', geo: {}, kitTex: {}, digits: null, blobTex: null, blobGeo: null, blobMat: null, ballTex: null, shadow: 'map', views: [], flagGeo: null, poleGeo: null, poleMat: null };
  function geometryFor(bi, sleeve, trousers) {
    var k = S.quality + bi + (sleeve ? 's' : 'n') + (trousers ? 't' : 'k');
    return S.geo[k] || (S.geo[k] = buildGeometry(S.quality, bi, sleeve, trousers));
  }
  function kitTexture(key) { return S.kitTex[key] || (S.kitTex[key] = paintKit(key, S.quality === 'low' ? 512 : 1024)); }
  function shared() {
    if (!S.digits) S.digits = paintDigits();
    if (!S.blobTex) {
      S.blobTex = paintBlob();
      S.blobGeo = new THREE.PlaneGeometry(1, 1); S.blobGeo.rotateX(-PI / 2);
      S.blobMat = new THREE.MeshBasicMaterial({ map: S.blobTex, transparent: true, depthWrite: false, opacity: 0.55, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
    }
  }
  var HAIRSCALE = { bald: [0.9, 0.9, 0.9], crop: [0.985, 0.99, 0.985], short: [1.02, 1.045, 1.03], medium: [1.06, 1.09, 1.08], long: [1.07, 1.09, 1.09] };

  /* ================= character view ================= */
  function View(e) {
    shared();
    var look = e.look || {}, kitKey = IR.KITS[e.kit] ? e.kit : 'AUS', kit = IR.KITS[kitKey];
    var height = clamp(num(look.height, 1.85), 1.5, 2.15), build = sat(num(look.build, 0.5)), i;
    this.id = e.id | 0; this.kind = e.kind || 'player';
    this.scale = height / REF_H; this.ballR = IR.BALL.radius / this.scale;
    var geo = geometryFor(build < 0.34 ? 0 : (build < 0.67 ? 1 : 2), !kit.sleeveless, !!kit.longTrousers);
    this.shX = geo.userData.shX;
    var n = num(e.num, -1), hasNum = (this.kind === 'player' || this.kind === 'gk') && n >= 0; n = Math.floor(n) % 100;
    var u = {
      uSkinTint: { value: skinTint(look.skin, new V3()) }, uHair: { value: new THREE.Color(look.hairColor || '#3a2a1c') },
      uBoot: { value: new THREE.Color(look.boots || '#18181a') }, uBeard: { value: look.beard ? 1 : 0 },
      uNumColor: { value: new THREE.Color(kit.number || '#ffffff') }, uNum: { value: new V3(n >= 10 ? Math.floor(n / 10) : n, n % 10, hasNum ? (n >= 10 ? 2 : 1) : 0) },
      uNumRect: { value: new THREE.Vector4(NUMRECT[0] / 1024, NUMRECT[1] / 1024, NUMRECT[2] / 1024, NUMRECT[3] / 1024) },
      uWet: { value: 0 }, uDigits: { value: S.digits }
    };
    var mat = new THREE.MeshStandardMaterial({ map: kitTexture(kitKey), roughness: 0.8, metalness: 0 });
    mat.userData.u = u; mat.onBeforeCompile = onCompile; mat.customProgramCacheKey = progKey;
    this.material = mat; this.uniforms = u;
    var rest = geo.userData.rest, bones = [];
    for (i = 0; i < NB; i++) {
      var bn = new THREE.Bone(), p = PARENT[i];
      if (p < 0) bn.position.set(rest[i][0], rest[i][1], rest[i][2]);
      else { bn.position.set(rest[i][0] - rest[p][0], rest[i][1] - rest[p][1], rest[i][2] - rest[p][2]); bones[p].add(bn); }
      bones.push(bn);
    }
    this.bones = bones;
    var hs = HAIRSCALE[look.hair] || HAIRSCALE.short;
    bones[HAIR].scale.set(hs[0], hs[1], hs[2]); bones[HAIRB].scale.setScalar(look.hair === 'long' ? 1 : 0.3);
    bones[HEAD].scale.setScalar(1.06 * pow(this.scale, -0.55));
    this.object3D = new THREE.Group(); this.rig = new THREE.Group(); this.rig.scale.setScalar(this.scale);
    this.object3D.add(this.rig); this.rig.add(bones[0]);
    var mesh = new THREE.SkinnedMesh(geo, mat);
    this.skeleton = new THREE.Skeleton(bones, geo.userData.inverses);
    this.rig.add(mesh); mesh.bind(this.skeleton, new THREE.Matrix4());
    mesh.boundingSphere = geo.boundingSphere; mesh.boundingBox = geo.boundingBox;
    mesh.frustumCulled = true; mesh.castShadow = S.shadow === 'map'; mesh.receiveShadow = false;
    this.mesh = mesh;
    this.blob = new THREE.Mesh(S.blobGeo, S.blobMat); this.blob.renderOrder = 2; this.blob.visible = S.shadow === 'blob';
    this.blob.position.y = 0.03; this.object3D.add(this.blob);
    this.flag = null;
    if (this.kind === 'ump_goal') {
      if (!S.flagGeo) {
        S.flagGeo = new THREE.PlaneGeometry(0.36, 0.27); S.flagGeo.translate(0.18, -0.50, 0);
        S.poleGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.62, 5); S.poleGeo.translate(0, -0.33, 0);
        S.poleMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.6 });
      }
      this.flag = new THREE.Group();
      this.flagMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
      this.flag.add(new THREE.Mesh(S.poleGeo, S.poleMat)); this.flag.add(new THREE.Mesh(S.flagGeo, this.flagMat));
      this.flag.position.set(0, -0.07, 0.01); this.flag.visible = false; bones[RHAND].add(this.flag);
    }
    this.cur = new Float32Array(NP); this.from = new Float32Array(NP); this.tgt = new Float32Array(NP);
    this.qRig = new Q4(); this.anchorW = new V3();
    this.seed = frac(sin((this.id + 1) * 12.9898) * 43758.5453); if (this.seed < 0) this.seed += 1; this.seedSign = this.seed > 0.5 ? 1 : -1;
    this.inited = false; this.time = this.seed * 20; this.phase = this.seed; this.speedS = 0; this.spRaw = 0; this.back = 0;
    this.facingS = 0; this.facingV = 0; this.leanF = 0; this.leanFV = 0; this.leanS = 0; this.leanSV = 0; this.accS = 0;
    this.lookY = 0; this.lookP = 0; this.px = 0; this.pz = 0;
    this.actName = ''; this.actT = 0; this.actDur = 1; this.actLeg = 1; this.actSide = 1; this.blendT = 1; this.blendDur = 0.14;
    S.views.push(this);
  }
  var FLAGCOL = { goal: 0x14a04a, over: 0xd8262c, behind: 0xf4f4f0 };
  View.prototype.update = function (dt, e, ctx) {
    if (!e) return;
    dt = num(dt, 0); dt = dt < 0 ? 0 : (dt > 0.1 ? 0.1 : dt);
    var x = num(e.x, NaN), z = num(e.z, NaN), y = num(e.y, 0), V = this, i;
    if (x !== x || z !== z) return;
    var f = num(e.facing, V.facingS), vx = num(e.vx, 0), vz = num(e.vz, 0), sp = num(e.speed, sqrt(vx * vx + vz * vz));
    if (sp < 0) sp = 0; if (sp > 12) sp = 12;
    var jump = (x - V.px) * (x - V.px) + (z - V.pz) * (z - V.pz) > 9;
    if (!V.inited || jump) { V.facingS = f; V.facingV = 0; V.speedS = sp; V.spRaw = sp; V.leanF = V.leanS = V.leanFV = V.leanSV = V.accS = 0; }
    V.px = x; V.pz = z; V.time += dt;
    /* smoothing of the raw sim inputs */
    spring(0, V.facingV, wrapPi(f - V.facingS), 15, dt); V.facingS = wrapPi(V.facingS + _sx); V.facingV = _sv;
    var ks = 1 - exp(-dt / 0.09);
    if (dt > 0) { var acc = (sp - V.spRaw) / dt; V.accS += (clamp(acc, -12, 12) - V.accS) * (1 - exp(-dt / 0.15)); }
    V.spRaw = sp; V.speedS += (sp - V.speedS) * ks;
    spring(V.leanF, V.leanFV, clamp(V.accS * 0.035, -0.16, 0.22), 7, dt); V.leanF = _sx; V.leanFV = _sv;
    spring(V.leanS, V.leanSV, clamp(V.facingV * V.speedS * 0.014, -0.32, 0.32), 8, dt); V.leanS = _sx; V.leanSV = _sv;
    var vf = vx * cos(f) + vz * sin(f);
    V.back += (((sp > 0.4 && vf < -0.5 * sp) ? 1 : 0) - V.back) * (1 - exp(-dt / 0.12));
    V.phase = frac(V.phase + (1 - 2 * V.back) * V.speedS * dt / strideLen(V.speedS));
    var o = V.object3D;
    o.position.set(x, y, z); o.rotation.y = PI / 2 - V.facingS; V.qRig.setFromAxisAngle(_YAX, o.rotation.y);
    /* look at the ball */
    var ly = 0, lp = 0, ball = ctx && ctx.ball;
    if (ball && !e.hasBall) {
      var bdx = num(ball.x, x) - x, bdz = num(ball.z, z) - z, bd = sqrt(bdx * bdx + bdz * bdz);
      if (bd > 0.5) {
        var dl = wrapPi(atan2(bdz, bdx) - V.facingS);
        if (abs(dl) < 2.3) ly = clamp(-dl, -1.15, 1.15);
        lp = -clamp(atan2(num(ball.y, 1) - 1.6 * V.scale, bd), -0.35, 0.6);
      }
    }
    var kl = 1 - exp(-dt / 0.16); V.lookY += (ly - V.lookY) * kl; V.lookP += (lp - V.lookP) * kl;
    if (ctx && V.uniforms.uWet.value !== ctx.wet) V.uniforms.uWet.value = sat(num(ctx.wet, 0));
    /* target pose */
    var a = e.action, T = V.tgt, name = (a && ACT[a.name]) ? a.name : (e.onGround ? '_lying' : ''), at = a ? num(a.t, 0) : 0;
    if (name !== V.actName || (a && name && at < V.actT - 0.08)) {
      var prev = V.actName;
      V.from.set(V.cur); V.blendT = 0;
      V.blendDur = (name === '' && (prev === 'dive' || prev === 'fall' || prev === '_lying')) ? 0.34 : (name === 'getup' || name === '_lying' ? 0.1 : (name === 'dive' ? 0.08 : 0.14));
      if (prev === 'kick' && name === '') V.blendDur *= sat((1 - V.actT / V.actDur) / 0.12);   // a completed kick has already eased back into the run: no second blend (it would stall the feet)
      V.actName = name;
      if (a && name !== '_lying') {
        if (name !== 'getup') V.actSide = a.side < 0 ? -1 : 1;
        if (name === 'solo') {
          var def = IR.ACTIONS.solo, du = num(a.dur, def.dur), pc = V.phase + max(0, du * def.contact - at) * V.speedS / strideLen(V.speedS);
          V.actLeg = V.speedS > 1 ? (abs(frac(pc) - 0.78) < abs(frac(pc + 0.5) - 0.78) ? 1 : -1) : -V.actSide;
        }
      }
    }
    V.actT = at;
    if (name === 'kick') { var kd = num(a.dur, 0) > 0 ? a.dur : IR.ACTIONS.kick.dur; kickPhase(V, kickU(sat(at / kd)), kd, a.side); }
    locoPose(T, V, e);
    if (name === '_lying') pronePose(T, T, V.actSide, V.time);
    else if (name) {
      var dur = num(a.dur, 0) > 0 ? a.dur : ((IR.ACTIONS[name] && IR.ACTIONS[name].dur) || 1);
      V.actDur = dur;
      ACT[name](T, V, sat(at / dur), a, e);
    }
    /* blend from the pose we had when the action changed */
    var C = V.cur;
    if (!V.inited) { C.set(T); V.blendT = 1; V.inited = true; }
    else if (V.blendT >= V.blendDur) C.set(T);
    else {
      V.blendT += dt; var k = smooth(V.blendT / V.blendDur), F = V.from;
      for (i = 0; i < NP; i++) C[i] = F[i] + (T[i] - F[i]) * k;
      for (i = 0; i < 4; i++) {   // IK targets: weight-aware so an unused target never drags a limb
        var b = i === 0 ? ARM_L + A_TX : (i === 1 ? ARM_R + A_TX : (i === 2 ? LEG_L + L_TX : LEG_R + L_TX)), wi = b - 1;
        var wa = F[wi] * (1 - k), wb = T[wi] * k, ws = wa + wb;
        if (ws > 1e-4) { C[b] = (F[b] * wa + T[b] * wb) / ws; C[b + 1] = (F[b + 1] * wa + T[b + 1] * wb) / ws; C[b + 2] = (F[b + 2] * wa + T[b + 2] * wb) / ws; }
        else { C[b] = T[b]; C[b + 1] = T[b + 1]; C[b + 2] = T[b + 2]; }
      }
    }
    for (i = 0; i < NP; i++) if (C[i] !== C[i]) C[i] = 0;
    applyPose(V, C);
    V.anchorW.set(C[BX], C[BY], C[BZ]).applyMatrix4(V.rig.matrixWorld);
    var gl = sat(C[BHL]), gr2 = sat(C[BHR]);
    if (gl + gr2 > 0.01) {                       // gripped: the ball sits against the real palms
      _v.set(-(V.ballR + 0.018), -0.088, 0.004).applyMatrix4(V.bones[LHAND].matrixWorld).multiplyScalar(gl);
      _t.set(V.ballR + 0.018, -0.088, 0.004).applyMatrix4(V.bones[RHAND].matrixWorld).multiplyScalar(gr2);
      _v.add(_t).multiplyScalar(1 / (gl + gr2));
      V.anchorW.lerp(_v, max(gl, gr2));
    }
    /* blob shadow + flag */
    if (V.blob.visible) {
      var lie = sat(abs(sin(C[PPITCH])) * 1.1), rl = sat(abs(sin(C[PROLL])));
      V.blob.position.set(C[PX] * V.scale * (1 + 0.4 * rl), 0.03 - y, (C[PZ] + 0.25 * lie) * V.scale);
      var hk = 1 / (1 + y * 0.5);
      V.blob.scale.set((0.85 + 1.2 * rl) * V.scale * hk, 1, (0.72 + 1.35 * lie) * V.scale * hk);
    }
    if (V.flag) {
      var on = name === 'flag';
      if (on !== V.flag.visible) { V.flag.visible = on; if (on) V.flagMat.color.setHex(FLAGCOL[a.param] !== undefined ? FLAGCOL[a.param] : FLAGCOL.behind); }
    }
  };
  View.prototype.getBallAnchor = function (out) { return out.copy(this.anchorW); };
  View.prototype.dispose = function () {
    var i = S.views.indexOf(this); if (i >= 0) S.views.splice(i, 1);
    if (this.object3D.parent) this.object3D.parent.remove(this.object3D);
    this.material.dispose(); this.skeleton.dispose(); if (this.flagMat) this.flagMat.dispose();
  };

  /* ================= ball ================= */
  function BallView() {
    shared();
    if (!S.ballTex) S.ballTex = paintBall();
    var low = S.quality === 'low', r = IR.BALL.radius;
    this.object3D = new THREE.Group();
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(r, low ? 12 : 18, low ? 8 : 12), new THREE.MeshStandardMaterial({ map: S.ballTex, roughness: 0.55, metalness: 0 }));
    this.mesh.castShadow = S.shadow === 'map';
    this.blob = new THREE.Mesh(S.blobGeo, S.blobMat.clone()); this.blob.renderOrder = 2;
    this.object3D.add(this.mesh); this.object3D.add(this.blob);
    this.off = new V3(); this.last = new V3(); this.held = null; this.inited = false;
    S.balls.push(this);
  }
  var _bq = new Q4(), _bv = new V3(), _bt = new V3();
  BallView.prototype.update = function (dt, ball, holder) {
    if (!ball) return;
    dt = clamp(num(dt, 0), 0, 0.1);
    var r = IR.BALL.radius, held = (ball.mode === 'held' && holder && holder.getBallAnchor) ? holder : null, m = this.mesh;
    if (held) held.getBallAnchor(_bt); else _bt.set(num(ball.x, 0), num(ball.y, r), num(ball.z, 0));
    if (_bt.x !== _bt.x || _bt.y !== _bt.y || _bt.z !== _bt.z) return;
    if (this.inited && held !== this.held) {       // hide the hand-off pop between anchor and physics
      this.off.copy(this.last).sub(_bt); if (this.off.lengthSq() > 2.25) this.off.set(0, 0, 0);
    }
    this.held = held; this.inited = true;
    this.off.multiplyScalar(exp(-dt / 0.045));
    m.position.copy(_bt).add(this.off);
    if (m.position.y < r * 0.9) m.position.y = r * 0.9;
    this.last.copy(m.position);
    if (!held) {
      var wx = num(ball.wx, 0), wy = num(ball.wy, 0), wz = num(ball.wz, 0), wl = sqrt(wx * wx + wy * wy + wz * wz);
      if (wl > 1e-4) { _bv.set(wx / wl, wy / wl, wz / wl); _bq.setFromAxisAngle(_bv, min(wl, 60) * dt); m.quaternion.premultiply(_bq).normalize(); }
    }
    var h = max(0, m.position.y - r), k = 1 / (1 + h * 0.35);
    this.blob.position.set(m.position.x, 0.025, m.position.z);
    this.blob.scale.set(0.34 * (0.6 + 0.4 * k) + h * 0.02, 1, 0.34 * (0.6 + 0.4 * k) + h * 0.02);
    this.blob.material.opacity = 0.6 * k * k + 0.05;
    this.blob.visible = h < 40;
  };
  BallView.prototype.dispose = function () {
    var i = S.balls.indexOf(this); if (i >= 0) S.balls.splice(i, 1);
    if (this.object3D.parent) this.object3D.parent.remove(this.object3D);
    this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.blob.material.dispose();
  };
  S.balls = [];

  /* ================= public API ================= */
  IR.Players = {
    init: function (opts) {
      var q = (opts && opts.quality) || 'medium', k;
      if (q !== 'low' && q !== 'medium' && q !== 'high') q = 'medium';
      if (q !== S.quality) {
        for (k in S.geo) S.geo[k].dispose(); for (k in S.kitTex) S.kitTex[k].dispose();
        S.geo = {}; S.kitTex = {};
      }
      S.quality = q; shared();
    },
    create: function (entity) { return new View(entity || {}); },
    createBall: function () { return new BallView(); },
    setShadowMode: function (mode) {
      S.shadow = mode === 'blob' ? 'blob' : 'map';
      var i;
      for (i = 0; i < S.views.length; i++) { S.views[i].mesh.castShadow = S.shadow === 'map'; S.views[i].blob.visible = S.shadow === 'blob'; }
      for (i = 0; i < S.balls.length; i++) S.balls[i].mesh.castShadow = S.shadow === 'map';
    },
    /* diagnostics for the test page */
    _stats: function () { var k, o = {}; for (k in S.geo) o[k] = S.geo[k].userData.tris; return o; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
