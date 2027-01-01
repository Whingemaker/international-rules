/* International Rules 3D — camera director: broadcast camera operator, alternative cameras, auto cuts, free orbit. */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var THREE = root.THREE;

  var DEG = Math.PI / 180;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  /* critically damped spring (Game Programming Gems 4); s = {v: velocity} */
  function damp(cur, target, s, smoothTime, dt) {
    smoothTime = Math.max(0.0001, smoothTime);
    var om = 2 / smoothTime, x = om * dt, ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    var ch = cur - target, tmp = (s.v + om * ch) * dt;
    s.v = (s.v - om * tmp) * ex;
    var out = target + (ch + tmp) * ex;
    if (!isFinite(out) || !isFinite(s.v)) { s.v = 0; return target; }
    return out;
  }

  var MODES = [
    { id: 'broadcast', name: 'Broadcast' },
    { id: 'wide', name: 'Wide tactical' },
    { id: 'goal', name: 'Behind goal' },
    { id: 'side', name: 'Sideline' },
    { id: 'follow', name: 'Ball follow' },
    { id: 'orbit', name: 'Free orbit' }
  ];

  function Director(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.mode = 'broadcast';
    this.auto = true;
    this.simSpeed = 1;
    this.boundary = IR.DEFAULT_BOUNDARY;
    this.deck = { x: 0, y: 30, z: 90 };
    this.aspect = 16 / 9;
    this.focus = new THREE.Vector3(0, 1, 0);           // what the camera is looking at (for shadows etc.)
    this.pos = new THREE.Vector3(0, 30, 90);
    this.look = new THREE.Vector3(0, 1, 0);
    this.fov = 28;
    this._sv = { px: { v: 0 }, py: { v: 0 }, pz: { v: 0 }, lx: { v: 0 }, ly: { v: 0 }, lz: { v: 0 }, f: { v: 0 } };
    this._snap = true;
    this._tp = new THREE.Vector3(); this._tl = new THREE.Vector3(); this._v = new THREE.Vector3();
    this._lastBall = { x: 0, z: 0 };
    this._goalEnd = 1; this._goalEndAge = 99;
    this._followDir = 0;
    this._menuA = 0.6;
    this._spread = 12;
    this.shot = { type: 'main', age: 99, end: 1, id: -1 };
    this._pendClose = null; this._pendGoal = null; this._sinceGoalCam = 99;
    this.override = null;
    this.orbit = { theta: 0.9, phi: 1.05, radius: 120, tx: 0, ty: 2, tz: 0 };
    this._pointers = {}; this._pinch = null;
    this._bind();
  }
  Director.MODES = MODES;
  var P = Director.prototype;

  P.configure = function (o) {
    if (o.boundary) this.boundary = o.boundary;
    if (o.deck && isFinite(o.deck.x) && isFinite(o.deck.y) && isFinite(o.deck.z)) this.deck = { x: o.deck.x, y: Math.max(6, o.deck.y), z: o.deck.z };
    else this.deck = { x: 0, y: 30, z: this.boundary.hz + 42 };
    this.orbit.radius = Math.max(this.boundary.hx, this.boundary.hz) * 1.35;
    this.cut();
  };
  P.resize = function (aspect) { this.aspect = aspect > 0 ? aspect : 1; this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix(); };
  P.setMode = function (id) {
    var ok = false; for (var i = 0; i < MODES.length; i++) if (MODES[i].id === id) ok = true;
    if (!ok && id !== 'menu') id = 'broadcast';
    if (id === this.mode) return;
    this.mode = id; this.shot = { type: 'main', age: 99, end: 1, id: -1 }; this._pendClose = this._pendGoal = null;
    this.cut();
  };
  P.setAuto = function (a) { this.auto = !!a; if (!a && this.shot.type !== 'main') { this.shot = { type: 'main', age: 0, end: 1, id: -1 }; this.cut(); } };
  P.setOverride = function (mode, end) { this.override = mode ? { mode: mode, end: end || 1 } : null; this.cut(); };
  P.cut = function () { this._snap = true; };

  /* keep a candidate position above the turf and above the seating bowl outside the hoarding */
  P._clampPos = function (p, minY) {
    var d = IR.boundaryDist(this.boundary, p.x, p.z);
    var floor = minY || 1.2;
    if (d > -1) floor = Math.max(floor, 3 + 0.6 * (d + 1));
    if (!(p.y >= floor)) p.y = floor;
    return p;
  };
  P._fovFor = function (width, dist, lo, hi) {
    var a = this.aspect, w = width * clamp(a / 1.6, 0.5, 1);
    var f = 2 * Math.atan(w / a / (2 * Math.max(1, dist))) / DEG;
    var wide = a < 1 ? clamp(1.25 / a, 1, 2.1) : 1;
    return clamp(f, lo, hi * wide);
  };

  P.onEvent = function (ev, state) {
    if (!ev || !state) return;
    if (this.mode !== 'broadcast' || !this.auto || this.override || this.simSpeed > 2) return;
    if (ev.type === 'score') {
      this._pendGoal = null;
      this._pendClose = { id: ev.entityId, delay: this.shot.type === 'goal' ? 1.5 : 0.9, dur: ev.kind === 'goal' ? 3.6 : 2.8 };
    } else if (ev.type === 'kick') {
      var e = state.entities[ev.entityId];
      if (!e || e.team < 0 || !state.teams[e.team]) return;
      var dir = state.teams[e.team].attackDir, toGoal = 72.5 - e.x * dir;
      if (toGoal < 42 && toGoal > 4 && (ev.power == null || ev.power > 0.45)) {
        var c = Math.cos(e.facing) * dir, s = Math.sin(e.facing);
        if (c > 0.3) { var zAt = e.z + s / c * toGoal; if (Math.abs(zAt) < 13) this._pendGoal = { end: dir, why: 'shot' }; }
      }
    }
  };

  P._director = function (dt, state) {
    var sh = this.shot; sh.age += dt; this._sinceGoalCam += dt;
    if (this.mode !== 'broadcast' || !this.auto || this.simSpeed > 2) { if (sh.type !== 'main') { this.shot = { type: 'main', age: 0, end: 1, id: -1 }; this.cut(); } this._pendClose = this._pendGoal = null; return; }
    var b = state.ball, i;
    // kick-outs: keeper in possession near his own goal
    if (sh.type === 'main' && !this._pendGoal && b.mode === 'held' && Math.abs(b.x) > 52) {
      var h = state.entities[b.holder];
      if (h && h.kind === 'gk' && this._sinceGoalCam > 9) this._pendGoal = { end: b.x > 0 ? 1 : -1, why: 'kickout' };
    }
    if (this._pendClose) {
      this._pendClose.delay -= dt;
      if (this._pendClose.delay <= 0) {
        this.shot = { type: 'close', age: 0, end: 1, id: this._pendClose.id, dur: this._pendClose.dur }; this._pendClose = null; this.cut(); return;
      }
    }
    if (sh.type === 'main') {
      if (this._pendGoal && sh.age >= 2.5 && this._sinceGoalCam > 5 && !this._pendClose) {
        this.shot = { type: 'goal', age: 0, end: this._pendGoal.end, id: -1, why: this._pendGoal.why }; this._pendGoal = null; this._sinceGoalCam = 0; this.cut();
      } else if (this._pendGoal && sh.age >= 2.5) this._pendGoal = null;
    } else if (sh.type === 'goal') {
      this._sinceGoalCam = 0;
      var away = b.x * sh.end < 30 && b.mode !== 'dead';
      if (!this._pendClose && sh.age > 2.6 && (away || sh.age > 8 || (state.phase === 'dead' && sh.age > 4))) { this.shot = { type: 'main', age: 0, end: 1, id: -1 }; this.cut(); }
    } else if (sh.type === 'close') {
      if (sh.age > (sh.dur || 3.2)) { this.shot = { type: 'main', age: 0, end: 1, id: -1 }; this.cut(); }
    }
  };

  P.update = function (dt, state) {
    if (!(dt >= 0)) dt = 0;
    dt = Math.min(dt, 0.1);
    var cam = this.camera, tp = this._tp, tl = this._tl, fov = 30, stP = 0.5, stL = 0.5, stF = 0.9, near = 1;
    var mode = this.mode, bd = this.boundary, end;
    if (this.override) mode = this.override.mode;

    if (mode === 'menu' || !state) {
      this._menuA += dt * 0.045;
      var a = this._menuA, rx = Math.min(bd.hx * 0.62, 56), rz = Math.min(bd.hz * 0.62, 34);
      tp.set(Math.cos(a) * rx, 19 + 5 * Math.sin(a * 0.7), Math.sin(a) * rz);
      tl.set(-Math.cos(a + 0.5) * rx * 0.9, 9, -Math.sin(a + 0.5) * rz * 0.9);
      fov = this.aspect < 1 ? 64 : 50; stP = stL = 0.01;
    } else {
      var b = state.ball, bx = b.x, by = b.y, bz = b.z, vx = b.vx, vz = b.vz, holder = null;
      if (b.mode === 'held' && state.entities[b.holder]) { holder = state.entities[b.holder]; bx = holder.x; bz = holder.z; by = 1.1 + (holder.y || 0); vx = holder.vx || 0; vz = holder.vz || 0; }
      if (!isFinite(bx) || !isFinite(by) || !isFinite(bz)) { bx = 0; by = 1; bz = 0; }
      if (!isFinite(vx) || !isFinite(vz)) { vx = 0; vz = 0; }
      by = clamp(by, 0, 40);
      var jump = Math.abs(bx - this._lastBall.x) + Math.abs(bz - this._lastBall.z);
      if (jump > 30 && !this.override) this._snap = true;       // restart somewhere else: cut rather than whip-pan
      this._lastBall.x = bx; this._lastBall.z = bz;
      var spd = Math.sqrt(vx * vx + vz * vz);
      if (!this.override) this._director(dt, state);
      if (mode === 'broadcast' && !this.override) {
        if (this.shot.type === 'goal') { mode = 'goal'; end = this.shot.end; }
        else if (this.shot.type === 'close') mode = 'close';
      }
      if (this.override) end = this.override.end;

      if (mode === 'broadcast' || mode === 'close') {
        tp.set(this.deck.x, this.deck.y, this.deck.z);
        stP = 0.01;
        if (mode === 'close') {
          var se = state.entities[this.shot.id] || holder;
          if (se) tl.set(se.x, 1.25, se.z); else tl.set(bx, 1.2, bz);
          fov = this._fovFor(11, tp.distanceTo(tl), 4.5, 12); stL = 0.35; stF = 0.5;
        } else {
          // look-ahead in the direction of travel + a little room in the attacking direction
          var lead = Math.min(9, spd * 0.65), lx = spd > 0.01 ? vx / spd * lead : 0, lz = spd > 0.01 ? vz / spd * lead : 0;
          var bias = holder && holder.team >= 0 && state.teams[holder.team] ? state.teams[holder.team].attackDir * 4.5 : 0;
          tl.set(clamp(bx + lx + bias, -bd.hx, bd.hx), 0.9 + Math.min(by, 14) * 0.42, clamp(bz + lz * 0.55, -bd.hz, bd.hz));
          // spread of the nearest players sets the framing width, like a TV operator easing out when play opens up
          var ds = this._ds || (this._ds = new Float32Array(64)), i, e, nd = 0;
          for (i = 0; i < state.entities.length && nd < 64; i++) { e = state.entities[i]; if (e.team < 0) continue; ds[nd++] = Math.abs(e.x - bx) + Math.abs(e.z - bz); }
          for (i = nd; i < 64; i++) ds[i] = 1e9;
          ds.sort();
          var sp5 = nd >= 6 ? (ds[1] + ds[2] + ds[3] + ds[4] + ds[5]) / 5 : 12;
          if (!isFinite(sp5)) sp5 = 12;
          this._spread += (clamp(sp5, 4, 40) - this._spread) * Math.min(1, dt * 1.2);
          var W = 26 + spd * 0.9 + by * 2.1 + this._spread * 0.75;
          if (state.phase === 'dead' || state.phase === 'pre' || state.phase === 'break' || state.phase === 'full') W = Math.max(W, 44);
          W = clamp(W, 27, 84);
          fov = this._fovFor(W, tp.distanceTo(tl), 12, 32);
          // keep the ball inside the central safe area: tighten the follow when it drifts toward a frame edge
          this._v.set(bx, by, bz).project(cam);
          var edge = Math.max(Math.abs(this._v.x) / 0.62, Math.abs(this._v.y) / 0.68);
          if (!isFinite(edge)) edge = 0;
          stL = lerp(0.62, 0.16, clamp((edge - 0.55) / 0.45, 0, 1)); stF = edge > 1 ? 0.45 : 1.1;
        }
      } else if (mode === 'wide') {
        tp.set(clamp(bx * 0.12, -10, 10), 70, bd.hz + 12);
        tl.set(bx * 0.4, 0, bz * 0.2 - 6);
        fov = this._fovFor(124, tp.distanceTo(tl), 30, 62); stP = 1.2; stL = 1.0; near = 2;
      } else if (mode === 'goal') {
        if (end == null) {
          this._goalEndAge += dt;
          var want = bx > 12 ? 1 : bx < -12 ? -1 : this._goalEnd;
          if (want !== this._goalEnd && this._goalEndAge > 4) { this._goalEnd = want; this._goalEndAge = 0; this._snap = true; }
          end = this._goalEnd;
        }
        tp.set(end * (IR.PITCH.hx + 22), 16, 0);
        this._clampPos(tp, 16);
        tl.set(clamp(bx, -bd.hx, bd.hx), 0.8 + Math.min(by, 10) * 0.45, bz * 0.85);
        var dg = tp.distanceTo(tl);
        fov = this._fovFor(dg < 45 ? 30 : 40, dg, 17, 40); stP = 0.01; stL = 0.4; stF = 0.8;
      } else if (mode === 'side') {
        var sx = clamp(bx, -(bd.hx - bd.r) - bd.r * 0.3, (bd.hx - bd.r) + bd.r * 0.3), sz = bd.hz - 1.6, n = 0;
        while (IR.boundaryDist(bd, sx, sz) > -1.4 && n++ < 40) sz -= 1;
        tp.set(sx, 1.7, sz);
        tl.set(bx, 1.0 + Math.min(by, 8) * 0.5, bz);
        fov = this._fovFor(16, tp.distanceTo(tl), 16, 44); stP = 0.9; stL = 0.28; stF = 0.7; near = 0.5;
      } else if (mode === 'follow') {
        var want2 = this._followDir;
        if (holder && holder.team >= 0) want2 = holder.speed > 1 ? holder.facing : (state.teams[holder.team].attackDir > 0 ? 0 : Math.PI);
        else if (spd > 3) want2 = Math.atan2(vz, vx);
        var df = want2 - this._followDir; while (df > Math.PI) df -= 2 * Math.PI; while (df < -Math.PI) df += 2 * Math.PI;
        this._followDir += df * Math.min(1, dt * (this._snap ? 100 : 1.6));
        var cx = Math.cos(this._followDir), cz = Math.sin(this._followDir);
        tp.set(bx - cx * 10, 4.6 + Math.min(by, 12) * 0.35, bz - cz * 10);
        this._clampPos(tp, 2.2);
        tl.set(bx + cx * 7, 1.1 + Math.min(by, 12) * 0.5, bz + cz * 7);
        fov = this.aspect < 1 ? 62 : 46; stP = 0.45; stL = 0.3; near = 0.5;
      } else { // orbit
        var o = this.orbit;
        o.phi = clamp(o.phi, 0.06, 1.5); o.radius = clamp(o.radius, 12, 320);
        o.tx = clamp(o.tx, -bd.hx, bd.hx); o.tz = clamp(o.tz, -bd.hz, bd.hz);
        var sp = Math.sin(o.phi), cp = Math.cos(o.phi);
        tp.set(o.tx + o.radius * sp * Math.cos(o.theta), o.ty + o.radius * cp, o.tz + o.radius * sp * Math.sin(o.theta));
        this._clampPos(tp, 1.5);
        tl.set(o.tx, o.ty, o.tz);
        fov = this.aspect < 1 ? 58 : 42; stP = 0.08; stL = 0.08; near = o.radius < 40 ? 0.5 : 1;
      }
    }

    if (this._snap) {
      this.pos.copy(tp); this.look.copy(tl); this.fov = fov;
      for (var k in this._sv) this._sv[k].v = 0;
      this._snap = false;
    } else {
      var s = this._sv;
      this.pos.x = damp(this.pos.x, tp.x, s.px, stP, dt); this.pos.y = damp(this.pos.y, tp.y, s.py, stP, dt); this.pos.z = damp(this.pos.z, tp.z, s.pz, stP, dt);
      this.look.x = damp(this.look.x, tl.x, s.lx, stL, dt); this.look.y = damp(this.look.y, tl.y, s.ly, stL, dt); this.look.z = damp(this.look.z, tl.z, s.lz, stL, dt);
      this.fov = damp(this.fov, fov, s.f, stF, dt);
    }
    if (!isFinite(this.pos.x + this.pos.y + this.pos.z + this.look.x + this.look.y + this.look.z + this.fov)) {
      this.pos.set(this.deck.x, this.deck.y, this.deck.z); this.look.set(0, 1, 0); this.fov = 30;
    }
    if (this.pos.y < 1.0) this.pos.y = 1.0;
    cam.position.copy(this.pos);
    cam.lookAt(this.look);
    var nf = clamp(this.fov, 3, 80);
    if (Math.abs(cam.fov - nf) > 0.001 || cam.near !== near) { cam.fov = nf; cam.near = near; cam.updateProjectionMatrix(); }
    this.focus.copy(this.look);
  };

  /* ---- free-orbit input (active only while the orbit camera is selected) ---- */
  P._bind = function () {
    var self = this, dom = this.dom;
    if (!dom || !dom.addEventListener) return;
    function active() { return self.mode === 'orbit' && !self.override; }
    function two() { var ids = Object.keys(self._pointers); return ids.length >= 2 ? [self._pointers[ids[0]], self._pointers[ids[1]]] : null; }
    function pan(dx, dy) {
      var o = self.orbit, k = o.radius * 0.0016;
      var fx = -Math.cos(o.theta), fz = -Math.sin(o.theta), rx = -fz, rz = fx;
      o.tx += (-dx * rx + dy * fx) * k; o.tz += (-dx * rz + dy * fz) * k;
    }
    dom.addEventListener('pointerdown', function (e) {
      if (!active()) return;
      self._pointers[e.pointerId] = { x: e.clientX, y: e.clientY, btn: e.button };
      try { dom.setPointerCapture(e.pointerId); } catch (err) {}
      var t = two(); self._pinch = t ? { d: Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y), mx: (t[0].x + t[1].x) / 2, my: (t[0].y + t[1].y) / 2 } : null;
    });
    dom.addEventListener('pointermove', function (e) {
      var p = self._pointers[e.pointerId];
      if (!p || !active()) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      var t = two(), o = self.orbit;
      if (t && self._pinch) {
        var d = Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y), mx = (t[0].x + t[1].x) / 2, my = (t[0].y + t[1].y) / 2;
        if (d > 1 && self._pinch.d > 1) o.radius *= self._pinch.d / d;
        pan(mx - self._pinch.mx, my - self._pinch.my);
        self._pinch.d = d; self._pinch.mx = mx; self._pinch.my = my;
      } else if (p.btn === 2 || e.shiftKey) pan(dx, dy);
      else { o.theta += dx * 0.006; o.phi -= dy * 0.005; }
    });
    function up(e) { delete self._pointers[e.pointerId]; self._pinch = null; }
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up); dom.addEventListener('pointerleave', up);
    dom.addEventListener('wheel', function (e) {
      if (!active()) return;
      e.preventDefault();
      self.orbit.radius *= Math.exp(clamp(e.deltaY, -200, 200) * 0.0015);
    }, { passive: false });
    dom.addEventListener('contextmenu', function (e) { if (active()) e.preventDefault(); });
  };

  IR.CameraDirector = Director;
})(typeof window !== 'undefined' ? window : globalThis);
