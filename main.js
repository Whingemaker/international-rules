/* International Rules 3D — app shell: boot, settings, scene lifecycle, frame loop, event routing, instant replay. */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var THREE = root.THREE, doc = root.document;

  function $(id) { return doc.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function warn(where, e) { try { root.console.warn('[IR] ' + where + ':', e && e.message ? e.message : e); } catch (x) {} }

  /* ------------------------------------------------------------ settings */
  var settings = { home: 'AUS', stadium: null, time: 'day', weather: 'clear', qlen: 5, quality: 'auto', leaderTop: true, sound: true, cam: 'broadcast', auto: true };
  var KEYS = Object.keys(settings);
  var params = {};
  try {
    (root.location.search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return; var i = kv.indexOf('='); var k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i)); params[k] = i < 0 ? '1' : decodeURIComponent(kv.slice(i + 1));
    });
  } catch (e) {}
  function has(list, id) { for (var i = 0; i < (list || []).length; i++) if (list[i].id === id) return list[i]; return null; }
  function merge(src) {
    if (!src || typeof src !== 'object') return;
    KEYS.forEach(function (k) { if (src[k] !== undefined && typeof src[k] === typeof settings[k] || (k === 'stadium' && typeof src[k] === 'string')) settings[k] = src[k]; });
  }
  function sanitize() {
    if (settings.home !== 'IRE') settings.home = 'AUS';
    if (!has(IR.TIMES, settings.time)) settings.time = 'day';
    if (!has(IR.WEATHERS, settings.weather)) settings.weather = 'clear';
    if ([2, 5, 10, 18].indexOf(settings.qlen) < 0) settings.qlen = 5;
    if (['auto', 'low', 'medium', 'high'].indexOf(settings.quality) < 0) settings.quality = 'auto';
    if (!has(IR.STADIUMS, settings.stadium)) settings.stadium = IR.Menu.defaultStadium(settings.home);
    if (!has(IR.CameraDirector.MODES, settings.cam)) settings.cam = 'broadcast';
  }
  function save() { try { root.localStorage.setItem('ir3d.settings.v1', JSON.stringify(settings)); } catch (e) {} }
  function load() { try { var s = root.localStorage.getItem('ir3d.settings.v1'); if (s) merge(JSON.parse(s)); } catch (e) {} }

  /* ------------------------------------------------------------- quality */
  function deviceClass() {
    var nav = root.navigator || {}, ua = nav.userAgent || '', touch = (nav.maxTouchPoints || 0) > 1;
    var sm = Math.min((root.screen && root.screen.width) || 9999, (root.screen && root.screen.height) || 9999);
    if (/iPhone|iPod/.test(ua) || /Android.*Mobile/.test(ua) || (touch && sm < 600)) return 'phone';
    if (/iPad|Android/.test(ua) || (touch && /Macintosh/.test(ua))) return 'tablet';
    return 'desktop';
  }
  var DEVICE = deviceClass();
  var TIERS = ['low', 'medium', 'high'], PR_CAP = { low: 1, medium: 1.5, high: 2 };
  var autoDrop = 0, prScale = 1;
  function quality() {
    if (settings.quality !== 'auto') return settings.quality;
    var base = DEVICE === 'phone' ? 0 : DEVICE === 'tablet' ? 1 : 2;
    return TIERS[Math.max(0, base - autoDrop)];
  }
  function applyPixelRatio() {
    if (!renderer) return;
    var pr = Math.min(root.devicePixelRatio || 1, PR_CAP[quality()]) * prScale;
    renderer.setPixelRatio(Math.max(0.6, pr));
  }

  /* ---------------------------------------------------------------- core */
  var canvas, renderer, scene, camera, director, fallbackLights = null;
  var world = null, match = null, mode = 'boot';
  var paused = false, speed = 1, lost = false, hudOff = false;
  var excite = 0.15, elapsed = 0, lastT = 0, rebuildTimer = 0, busy = false;
  var focusV = null;

  function notice(text) { var n = $('notice'); if (!text) { n.hidden = true; return; } n.textContent = text; n.hidden = false; }
  function loading(on, text) { $('loading').hidden = !on; if (text) $('loading-text').textContent = text; }

  function initRenderer() {
    canvas = $('gl');
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: DEVICE === 'desktop', powerPreference: 'high-performance', alpha: false, stencil: false });
    } catch (e) { renderer = null; }
    if (!renderer) { notice('This device or browser could not start 3D graphics (WebGL). Try closing other tabs or apps and reopening the game.'); return false; }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1730);
    camera = new THREE.PerspectiveCamera(30, 16 / 9, 1, 6000);
    director = new IR.CameraDirector(camera, canvas);
    focusV = new THREE.Vector3();
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; notice('Graphics were interrupted. Restoring the picture…'); });
    canvas.addEventListener('webglcontextrestored', function () { lost = false; notice(''); lastT = 0; });
    resize();
    return true;
  }
  function resize() {
    if (!renderer) return;
    var w = Math.max(1, canvas.clientWidth || root.innerWidth), h = Math.max(1, canvas.clientHeight || root.innerHeight);
    applyPixelRatio();
    renderer.setSize(w, h, false);
    director.resize(w / h);
    frameMenuView(w, h);
  }
  /* in the menu, slide the picture so the stadium sits in the part of the screen the panel leaves free */
  function frameMenuView(w, h) {
    if (!camera) return;
    w = w || canvas.clientWidth || 1; h = h || canvas.clientHeight || 1;
    var el = $('menu'), ox = 0, oy = 0;
    if (mode === 'menu' && !hudOff && el && !el.hidden) {
      var r = el.getBoundingClientRect();
      if (r.width > w * 0.9) oy = -(h - r.top) * 0.5; else if (r.right < w * 0.75) ox = r.right * 0.5;
    }
    if (ox || oy) camera.setViewOffset(w, h, -ox, -oy, w, h); else if (camera.view) camera.clearViewOffset();
  }

  /* --------------------------------------------------------------- world */
  function worldKey() { return [settings.stadium, settings.time, settings.weather, quality(), settings.home].join('|'); }
  function disposeWorld() {
    if (!world) return;
    var w = world; world = null;
    try { if (w.env) w.env.dispose(); } catch (e) { warn('env.dispose', e); }
    ['pitch', 'stadium'].forEach(function (k) {
      try { if (w[k]) { if (w[k].object3D) scene.remove(w[k].object3D); w[k].dispose(); } } catch (e) { warn(k + '.dispose', e); }
    });
    if (fallbackLights) { scene.remove(fallbackLights); fallbackLights = null; }
    try { renderer.renderLists.dispose(); } catch (e) {}
  }
  function buildWorld() {
    disposeWorld();
    var def = has(IR.STADIUMS, settings.stadium) || (IR.STADIUMS && IR.STADIUMS[0]) || { id: 'none', boundary: IR.DEFAULT_BOUNDARY };
    var b = def.boundary || IR.DEFAULT_BOUNDARY, q = quality(), weather = has(IR.WEATHERS, settings.weather) || IR.WEATHERS[0];
    var w = { key: worldKey(), def: def, boundary: b, quality: q, weather: weather, time: settings.time, stadium: null, pitch: null, env: null };
    try { w.stadium = IR.Stadium.build(def, { quality: q, homeCode: settings.home, time: settings.time }); if (w.stadium.object3D) scene.add(w.stadium.object3D); }
    catch (e) { root.console.error('[IR] stadium build failed', e); w.stadium = null; }
    try { w.pitch = IR.Pitch.build({ boundary: b, quality: q, wet: weather.wet, time: settings.time }); if (w.pitch.object3D) scene.add(w.pitch.object3D); }
    catch (e) { root.console.error('[IR] pitch build failed', e); w.pitch = null; }
    try {
      w.env = IR.Environment.create({ scene: scene, renderer: renderer, time: settings.time, weather: weather, quality: q,
        lightTowers: (w.stadium && w.stadium.lightTowers) || [], boundary: b });
    } catch (e) { root.console.error('[IR] environment failed', e); w.env = null; }
    if (!w.env) {
      fallbackLights = new THREE.Group();
      fallbackLights.add(new THREE.HemisphereLight(0xffffff, 0x35503a, 2.2));
      var s = new THREE.DirectionalLight(0xffffff, 2.4); s.position.set(50, 90, 40); fallbackLights.add(s);
      scene.add(fallbackLights);
    }
    world = w;
    director.configure({ boundary: b, deck: w.stadium && w.stadium.cameraDeck });
    IR.Audio.setRain(weather.rain || 0);
    applyPixelRatio();
    if (match) { try { IR.Players.setShadowMode((w.env && w.env.shadowMode) || 'blob'); } catch (e) { warn('setShadowMode', e); } }
  }
  function ensureWorld() { if (!world || world.key !== worldKey()) buildWorld(); }
  function scheduleRebuild() {
    root.clearTimeout(rebuildTimer);
    loading(true, 'Preparing the ground');
    rebuildTimer = root.setTimeout(function () { if (mode === 'menu') { try { ensureWorld(); } catch (e) { warn('rebuild', e); } } loading(false); }, 260);
  }

  /* --------------------------------------------------------------- match */
  var playersInitQ = null;
  var REPLAY_HZ = 30, REPLAY_SECS = 9;

  function makeViews(m) {
    var q = quality();
    if (playersInitQ !== q) { try { IR.Players.init({ quality: q }); } catch (e) { warn('Players.init', e); } playersInitQ = q; }
    m.views = []; m.viewById = {};
    var ents = m.sim.state.entities, i;
    for (i = 0; i < ents.length; i++) {
      var v = null;
      try { v = IR.Players.create(ents[i]); if (v && v.object3D) scene.add(v.object3D); } catch (e) { warn('Players.create', e); v = null; }
      m.views.push(v); m.viewById[ents[i].id] = v;
    }
    try { m.ball = IR.Players.createBall(); if (m.ball && m.ball.object3D) scene.add(m.ball.object3D); } catch (e) { warn('createBall', e); m.ball = null; }
    try { IR.Players.setShadowMode((world && world.env && world.env.shadowMode) || 'blob'); } catch (e) { warn('setShadowMode', e); }
  }
  function disposeViews(m) {
    if (!m) return;
    (m.views || []).forEach(function (v) { try { if (v) { if (v.object3D) scene.remove(v.object3D); v.dispose(); } } catch (e) {} });
    try { if (m.ball) { if (m.ball.object3D) scene.remove(m.ball.object3D); if (m.ball.dispose) m.ball.dispose(); } } catch (e) {}
    m.views = []; m.viewById = {}; m.ball = null;
  }

  function startMatch(seed) {
    ensureWorld();
    endMatch();
    var w = world, weather = w.weather;
    if (seed == null) seed = params.seed != null && isFinite(+params.seed) ? +params.seed : ((Math.random() * 2147483646) | 0) + 1;
    var qs = params.q != null && +params.q > 0 ? +params.q : settings.qlen * 60;
    var wind = (w.env && w.env.wind) || { x: 0, z: 0 };
    var sim;
    try {
      sim = new IR.Sim({ home: settings.home, seed: seed, quarterSeconds: qs, boundary: w.boundary,
        conditions: { wind: { x: +wind.x || 0, z: +wind.z || 0 }, wet: weather.wet || 0 } });
    } catch (e) { root.console.error('[IR] sim failed to start', e); notice('The match could not be started.'); return; }
    var m = match = { sim: sim, seed: seed, simTime: 0, phase: sim.state.phase, ctx: { ball: sim.state.ball, time: 0, wet: weather.wet || 0 },
      replayBuf: null, replay: null, pendingReplay: null, lastRec: -1, errors: 0, views: [], viewById: {}, ball: null };
    makeViews(m);
    initReplay(m);
    paused = false; speed = [1, 2, 4, 8].indexOf(+params.speed) >= 0 ? +params.speed : 1; excite = 0.2;
    director.simSpeed = speed;
    director.setAuto(settings.auto);
    director.setMode(params.cam && has(IR.CameraDirector.MODES, params.cam) ? params.cam : settings.cam);
    director.setOverride(null);
    mode = 'match';
    IR.Menu.hide(); frameMenuView();
    IR.HUD.startMatch(sim.state, { leaderTop: settings.leaderTop });
    IR.HUD.setPlaying(true); IR.HUD.setSpeed(speed); IR.HUD.setSound(settings.sound); IR.HUD.setCamera(director.mode, settings.auto);
    IR.Audio.setCrowd(1);
    // optional fast-forward (screenshots / testing)
    var ff = +params.t;
    if (ff > 0 && !m.ffDone) {
      m.ffDone = true;
      var left = Math.min(ff, 4 * qs + 60), guard = 0;
      while (left > 0 && guard++ < 200000) {
        var st = Math.min(0.1, left);
        try { sim.update(st); } catch (e) { warn('sim.update', e); break; }
        left -= st; m.simTime += st;
        var evs = drain(m);
        for (var i = 0; i < evs.length; i++) if (evs[i].type === 'score') excite = 0.5;
        record(m);
        if (sim.state.phase === 'break') sim.nextQuarter();
        if (sim.state.phase === 'full') break;
      }
      m.phase = sim.state.phase === 'break' || sim.state.phase === 'full' ? 'play' : sim.state.phase;
      IR.HUD.update(sim.state);
    }
    director.cut();
    lastT = 0;
  }
  function endMatch() {
    if (!match) return;
    disposeViews(match); match = null;
    director.setOverride(null);
    IR.HUD.endMatch();
  }
  function toMenu() {
    endMatch();
    mode = 'menu'; paused = false;
    director.setMode('menu');
    IR.Audio.setCrowd(0.22); excite = 0.12;
    IR.Menu.show(); frameMenuView();
    ensureWorld();
  }
  function drain(m) {
    try { return m.sim.drainEvents() || []; } catch (e) { warn('drainEvents', e); return []; }
  }

  /* ------------------------------------------------------------- replay */
  function initReplay(m) {
    var n = REPLAY_HZ * REPLAY_SECS, ents = m.sim.state.entities, buf = [], i, j;
    for (i = 0; i < n; i++) {
      var s = { t: -1, ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, holder: -1, mode: 'free', lastTouchTeam: 0 }, e: [] };
      for (j = 0; j < ents.length; j++) s.e.push({ x: 0, y: 0, z: 0, vx: 0, vz: 0, facing: 0, speed: 0, hasBall: false, onGround: false, act: false, an: '', at: 0, ad: 1, as: 1, ap: 0 });
      buf.push(s);
    }
    m.replayBuf = buf; m.replayHead = 0; m.replayCount = 0; m.lastRec = -1;
    // scratch objects handed to the views during playback; static fields (kit, look, …) come through the prototype
    m.rEnts = ents.map(function (e) { var o = Object.create(e); o._act = { name: '', t: 0, dur: 1, side: 1, param: 0 }; o.action = null; return o; });
    m.rBall = Object.create(m.sim.state.ball);
    m.rState = Object.create(m.sim.state); m.rState.ball = m.rBall; m.rState.entities = m.rEnts; m.rState.phase = 'play';
    m.rCtx = { ball: m.rBall, time: 0, wet: m.ctx.wet };
  }
  function record(m) {
    if (m.simTime - m.lastRec < 1 / REPLAY_HZ) return;
    m.lastRec = m.simTime;
    var st = m.sim.state, s = m.replayBuf[m.replayHead], b = st.ball, sb = s.ball, ents = st.entities, i;
    s.t = m.simTime;
    sb.x = b.x; sb.y = b.y; sb.z = b.z; sb.vx = b.vx; sb.vy = b.vy; sb.vz = b.vz; sb.wx = b.wx; sb.wy = b.wy; sb.wz = b.wz; sb.holder = b.holder; sb.mode = b.mode; sb.lastTouchTeam = b.lastTouchTeam;
    for (i = 0; i < ents.length && i < s.e.length; i++) {
      var e = ents[i], r = s.e[i], a = e.action;
      r.x = e.x; r.y = e.y; r.z = e.z; r.vx = e.vx; r.vz = e.vz; r.facing = e.facing; r.speed = e.speed; r.hasBall = e.hasBall; r.onGround = e.onGround;
      if (a) { r.act = true; r.an = a.name; r.at = a.t; r.ad = a.dur; r.as = a.side; r.ap = a.param; } else r.act = false;
    }
    m.replayHead = (m.replayHead + 1) % m.replayBuf.length;
    if (m.replayCount < m.replayBuf.length) m.replayCount++;
  }
  function snapAt(m, k) { var n = m.replayBuf.length; return m.replayBuf[((m.replayHead - m.replayCount + k) % n + n) % n]; }   // k = 0 oldest
  function startReplay(m, p) {
    if (m.replayCount < REPLAY_HZ * 2) return false;
    var oldest = snapAt(m, 0).t, newest = snapAt(m, m.replayCount - 1).t;
    var t0 = Math.max(oldest, p.t - 3.8), t1 = Math.min(newest, p.t + 1.4);
    if (t1 - t0 < 1.5) return false;
    m.replay = { t: t0, t0: t0, t1: t1, k: 0, end: p.end, age: 0 };
    director.setOverride('goal', p.end);
    IR.HUD.setReplay(true);
    return true;
  }
  function stopReplay(m) {
    if (!m.replay) return;
    m.replay = null;
    director.setOverride(null);
    IR.HUD.setReplay(false);
  }
  function lerpAng(a, b, t) { var d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }
  function playReplay(m, dt) {
    var r = m.replay; r.age += dt; r.t += dt * 0.5;
    if (r.t >= r.t1) { stopReplay(m); return false; }
    while (r.k < m.replayCount - 2 && snapAt(m, r.k + 1).t <= r.t) r.k++;
    var A = snapAt(m, r.k), B = snapAt(m, Math.min(m.replayCount - 1, r.k + 1));
    var span = B.t - A.t, f = span > 1e-5 ? clamp((r.t - A.t) / span, 0, 1) : 0, i;
    for (i = 0; i < m.rEnts.length; i++) {
      var a = A.e[i], b = B.e[i], o = m.rEnts[i], tele = Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > 6, g = tele ? 0 : f;
      o.x = a.x + (b.x - a.x) * g; o.y = a.y + (b.y - a.y) * g; o.z = a.z + (b.z - a.z) * g;
      o.vx = a.vx; o.vz = a.vz; o.speed = a.speed + (b.speed - a.speed) * g; o.facing = lerpAng(a.facing, b.facing, g);
      o.hasBall = a.hasBall; o.onGround = a.onGround;
      if (a.act) {
        var act = o._act; act.name = a.an; act.dur = a.ad; act.side = a.as; act.param = a.ap;
        act.t = (b.act && b.an === a.an && b.at >= a.at) ? a.at + (b.at - a.at) * g : a.at + (r.t - A.t);
        o.action = act;
      } else o.action = null;
    }
    var ba = A.ball, bb = B.ball, rb = m.rBall, same = ba.mode === bb.mode && Math.abs(ba.x - bb.x) + Math.abs(ba.z - bb.z) < 8, h = same ? f : 0;
    rb.x = ba.x + (bb.x - ba.x) * h; rb.y = ba.y + (bb.y - ba.y) * h; rb.z = ba.z + (bb.z - ba.z) * h;
    rb.vx = ba.vx; rb.vy = ba.vy; rb.vz = ba.vz; rb.wx = ba.wx; rb.wy = ba.wy; rb.wz = ba.wz; rb.holder = ba.holder; rb.mode = ba.mode; rb.lastTouchTeam = ba.lastTouchTeam;
    return true;
  }

  /* -------------------------------------------------------------- events */
  function bump(x) { if (x > excite) excite = x; }
  function handle(ev, m) {
    if (!ev || !ev.type) return;
    var st = m.sim.state, A = IR.Audio, t;
    try { director.onEvent(ev, st); } catch (e) { warn('camera.onEvent', e); }
    switch (ev.type) {
      case 'whistle': A.whistle(ev.reason === 'start' || ev.reason === 'quarterEnd' || ev.reason === 'fullTime'); break;
      case 'kick': A.kick(ev.power); break;
      case 'handpass': A.bounce(3); break;
      case 'ballBounce': A.bounce(ev.speed); break;
      case 'post': A.post(); A.groan(0.7); bump(0.7); break;
      case 'net': try { if (world && world.pitch) world.pitch.netHit(ev.end, clamp((+ev.speed || 10) / 22, 0.2, 1)); } catch (e) { warn('netHit', e); } A.net(); break;
      case 'hoarding': A.thud(); break;
      case 'crowdBall': bump(0.45); break;
      case 'mark': A.roar(0.22); bump(0.5); break;
      case 'tackle': A.thud(); bump(0.4); break;
      case 'save': A.roar(0.4); A.groan(0.5); bump(0.75); break;
      case 'out': A.groan(0.25); break;
      case 'commentary': IR.HUD.commentary(ev.text); break;
      case 'excite': bump(clamp(+ev.level || 0, 0, 1)); break;
      case 'score':
        t = st.teams[ev.team] || st.teams[0];
        var homeSide = ev.team === 0, kind = ev.kind, pts = ev.points != null ? ev.points : (IR.SCORE[kind] || 0);
        var label = kind === 'goal' ? 'GOAL' : kind === 'over' ? 'OVER' : 'BEHIND';
        IR.HUD.caption(label, pts + (pts === 1 ? ' point' : ' points') + ' — ' + (ev.name ? ev.name + ', ' : '') + (t.name || t.code), t.code, kind === 'goal' ? 5.5 : 4);
        if (kind === 'goal') { A.roar(homeSide ? 1.05 : 0.7); bump(homeSide ? 1 : 0.8); }
        else if (kind === 'over') { A.roar(homeSide ? 0.7 : 0.45); bump(homeSide ? 0.8 : 0.6); }
        else { A.roar(homeSide ? 0.3 : 0.18); A.groan(homeSide ? 0.6 : 0.3); bump(0.45); }
        if (kind === 'goal' && speed <= 2 && !m.replay) m.pendingReplay = { t: m.simTime, end: ev.end === -1 ? -1 : 1 };
        break;
      default: break;
    }
  }
  var BREAK_NAMES = ['', 'Quarter time', 'Half time', 'Three-quarter time'];
  function phaseChanged(m, from, to) {
    var st = m.sim.state;
    if (to === 'break') {
      IR.Audio.siren(); m.pendingReplay = null;
      IR.HUD.showPanel('break', BREAK_NAMES[st.quarter] || 'Break', 'End of quarter ' + st.quarter, st, 8);
    } else if (to === 'full') {
      IR.Audio.siren(); IR.Audio.roar(0.8); m.pendingReplay = null;
      var a = st.teams[0].score.total, b = st.teams[1].score.total;
      var k = a === b ? 'The Test is drawn' : (a > b ? st.teams[0].name : st.teams[1].name) + ' win by ' + Math.abs(a - b) + (Math.abs(a - b) === 1 ? ' point' : ' points');
      IR.HUD.showPanel('full', 'Full time', k, st, 0);
    } else if (from === 'break' || from === 'full') {
      if (IR.HUD.panelMode()) IR.HUD.hidePanel();
    }
  }

  /* ---------------------------------------------------------------- loop */
  var fpsAcc = 0, fpsFrames = 0, slowWindows = 0, grace = 5;
  function perf(dtRaw) {
    if (settings.quality !== 'auto' || (root.navigator && root.navigator.webdriver) || paused || speed > 2 || busy) return;
    if (grace > 0) { grace -= dtRaw; fpsAcc = 0; fpsFrames = 0; return; }
    fpsAcc += dtRaw; fpsFrames++;
    if (fpsAcc < 1) return;
    var fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0;
    slowWindows = fps < 24 ? slowWindows + 1 : Math.max(0, slowWindows - 1);
    if (slowWindows < 4) return;
    slowWindows = 0; grace = 4;
    if (prScale > 0.7) { prScale = prScale > 0.9 ? 0.8 : 0.66; resize(); return; }     // first: fewer pixels
    if (quality() !== 'low') {                                                           // then: a lighter scene
      autoDrop++; prScale = 1; busy = true;
      try {
        if (match) disposeViews(match);
        buildWorld();
        if (match) makeViews(match);
      } catch (e) { warn('quality step-down', e); }
      busy = false; resize(); lastT = 0;
    }
  }

  function frame(now) {
    root.requestAnimationFrame(frame);
    if (!renderer || lost || doc.hidden) { lastT = 0; return; }
    var dtRaw = lastT ? (now - lastT) / 1000 : 0.016; lastT = now;
    if (!(dtRaw > 0)) dtRaw = 0.016;
    var dt = Math.min(dtRaw, 0.1);
    elapsed += dt;
    try { step(dt); } catch (e) { if (match) { match.errors++; } warn('frame', e); }
    try { renderer.render(scene, camera); } catch (e) { warn('render', e); }
    perf(dtRaw);
  }

  function step(dt) {
    var w = world, m = match, i, st = null, simDt = 0;
    if (mode === 'match' && m) {
      st = m.sim.state;
      var hold = paused || IR.HUD.isBusy();
      if (m.replay) {
        if (!hold) {
          if (playReplay(m, dt)) {
            m.rCtx.time = elapsed;
            for (i = 0; i < m.views.length; i++) if (m.views[i]) m.views[i].update(dt * 0.5, m.rEnts[i], m.rCtx);
            if (m.ball) m.ball.update(dt * 0.5, m.rBall, m.rBall.mode === 'held' ? (m.viewById[m.rBall.holder] || null) : null);
          }
        }
        director.update(dt, m.rState);
      } else {
        if (!hold) {
          simDt = dt * (st.phase === 'full' || st.phase === 'break' ? 1 : speed);
          try { m.sim.update(simDt); m.simTime += simDt; }
          catch (e) { m.errors++; if (m.errors < 5) root.console.error('[IR] sim.update failed', e); simDt = 0; }
        }
        var evs = drain(m);
        for (i = 0; i < evs.length; i++) { try { handle(evs[i], m); } catch (e) { warn('event ' + (evs[i] && evs[i].type), e); } }
        if (st.phase !== m.phase) { var from = m.phase; m.phase = st.phase; phaseChanged(m, from, st.phase); }
        if (simDt > 0 && st.phase !== 'full' && st.phase !== 'break') record(m);
        m.ctx.time = elapsed; m.ctx.ball = st.ball;
        var ents = st.entities;
        for (i = 0; i < m.views.length; i++) if (m.views[i]) m.views[i].update(simDt, ents[i], m.ctx);
        if (m.ball) m.ball.update(simDt, st.ball, st.ball.mode === 'held' ? (m.viewById[st.ball.holder] || null) : null);
        if (m.ball && m.ball.object3D) m.ball.object3D.visible = st.ball.visible !== false;
        // instant replay of a goal once the celebration is over and the ball is still dead
        var p = m.pendingReplay;
        if (p && !hold) {
          var since = m.simTime - p.t;
          if (st.phase === 'break' || st.phase === 'full' || speed > 2 || since > 8) m.pendingReplay = null;
          else if ((since >= 4.2 && st.phase === 'dead') || (since >= 1.8 && st.phase !== 'dead')) { m.pendingReplay = null; startReplay(m, p); }
        }
        director.simSpeed = speed;
        director.update(dt, st);
        IR.HUD.update(st);
      }
      IR.HUD.tick(dt, paused);
    } else {
      director.update(dt, null);
    }
    // crowd energy decays back to a murmur
    excite += ((mode === 'match' ? 0.16 : 0.1) - excite) * (1 - Math.exp(-dt / 2.6));
    if (!isFinite(excite)) excite = 0.15;
    if (w) {
      if (w.stadium) { w.stadium.setExcitement(clamp(excite, 0, 1)); w.stadium.update(dt, elapsed); }
      if (w.pitch) w.pitch.update(dt, elapsed);
      if (w.env) { focusV.copy(director.focus); if (st) { var bl = m.replay ? m.rBall : st.ball; if (isFinite(bl.x + bl.z)) focusV.set(bl.x, 0, bl.z); } w.env.update(dt, camera, focusV); }
    }
    IR.Audio.setExcitement(excite);
    IR.Audio.update(dt);
  }

  /* --------------------------------------------------------------- input */
  function setPaused(p) { paused = !!p; IR.HUD.setPlaying(!paused); }
  function cycleSpeed(dir) {
    var L = [1, 2, 4, 8], i = L.indexOf(speed); i = dir < 0 ? Math.max(0, i - 1) : dir > 0 && dir !== 2 ? Math.min(3, i + 1) : (i + 1) % 4;
    speed = L[i]; IR.HUD.setSpeed(speed);
    if (speed > 2 && match) { match.pendingReplay = null; stopReplay(match); }
  }
  function setCam(id) { settings.cam = id; director.setMode(id); IR.HUD.setCamera(id, settings.auto); save(); }
  function toggleSound() { settings.sound = !settings.sound; IR.Audio.setMuted(!settings.sound); IR.HUD.setSound(settings.sound); save(); }

  function bindInput() {
    var unlock = function () { IR.Audio.unlock(); IR.Audio.setMuted(!settings.sound); };
    doc.addEventListener('pointerdown', unlock, true); doc.addEventListener('keydown', unlock, true); doc.addEventListener('touchend', unlock, true);
    var down = null;
    canvas.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY, t: e.timeStamp }; });
    canvas.addEventListener('pointerup', function (e) {
      if (!down || mode !== 'match') { down = null; return; }
      var moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y); down = null;
      if (moved > 12) return;
      if (match && match.replay && match.replay.age > 0.4) { stopReplay(match); return; }
      if (IR.HUD.expanded) IR.HUD.setExpanded(false);
      if (IR.HUD.barVisible() && e.pointerType !== 'mouse') IR.HUD.hideBar(); else IR.HUD.poke();
    });
    canvas.addEventListener('pointermove', function (e) { if (mode === 'match' && e.pointerType === 'mouse') IR.HUD.poke(); });
    doc.addEventListener('keydown', function (e) {
      if (mode !== 'match' || e.metaKey || e.ctrlKey || e.altKey) return;
      var k = e.key, M = IR.CameraDirector.MODES;
      if (k === ' ' || k === 'p' || k === 'P') { e.preventDefault(); setPaused(!paused); IR.HUD.poke(); }
      else if (k >= '1' && k <= '6') { setCam(M[+k - 1].id); IR.HUD.poke(); }
      else if (k === '+' || k === '=' || k === ']') { cycleSpeed(1); IR.HUD.poke(); }
      else if (k === '-' || k === '[') { cycleSpeed(-1); IR.HUD.poke(); }
      else if (k === 'm' || k === 'M') { toggleSound(); IR.HUD.poke(); }
      else if (k === 'f' || k === 'F') { IR.UI.toggleFullscreen(); }
      else if (k === 'Escape') { if (match && match.replay) stopReplay(match); else IR.HUD.confirmLeave(!IR.HUD.isBusy()); }
    });
    root.addEventListener('resize', resize);
    root.addEventListener('orientationchange', function () { root.setTimeout(resize, 250); });
    if (root.visualViewport) root.visualViewport.addEventListener('resize', resize);
    if (root.ResizeObserver) { try { new root.ResizeObserver(resize).observe($('app')); } catch (e) {} }
    doc.addEventListener('visibilitychange', function () { if (doc.hidden) IR.Audio.suspend(); else { IR.Audio.resume(); lastT = 0; } });
    doc.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    doc.addEventListener('fullscreenchange', function () { root.setTimeout(resize, 60); });
  }

  /* ---------------------------------------------------------------- boot */
  function start(hot) {
    if (mode !== 'boot') return;
    load(); merge(hot);
    if (params.home) settings.home = String(params.home).toUpperCase();
    if (params.stadium) settings.stadium = params.stadium; else if (params.home && !has(IR.STADIUMS, settings.stadium)) settings.stadium = null;
    if (params.home && !params.stadium) { var d0 = has(IR.STADIUMS, settings.stadium); if (!d0 || d0.country !== (settings.home === 'IRE' ? 'IRL' : 'AUS')) settings.stadium = IR.Menu.defaultStadium(settings.home); }
    if (params.time) settings.time = params.time;
    if (params.weather) settings.weather = params.weather;
    if (params.quality) settings.quality = params.quality;
    if (params.leader != null) settings.leaderTop = params.leader !== '0';
    sanitize();
    hudOff = params.hud === '0';
    if (hudOff) $('ui').classList.add('nohud');
    if (!initRenderer()) return;

    IR.Menu.init(settings, {
      onChange: function (k) {
        save();
        if (k === 'leaderTop' || k === 'qlen') return;
        if (k === 'quality') { prScale = 1; autoDrop = 0; grace = 5; resize(); }
        scheduleRebuild();
      },
      onStart: function () {
        loading(true, 'Kick-off coming up'); root.clearTimeout(rebuildTimer);
        root.setTimeout(function () { try { startMatch(); } catch (e) { root.console.error('[IR] start failed', e); toMenu(); } loading(false); }, 40);
      }
    });
    IR.HUD.init({
      onPause: function () { setPaused(!paused); },
      onSpeed: function () { cycleSpeed(0); },
      onCamera: setCam,
      onAuto: function () { settings.auto = !settings.auto; director.setAuto(settings.auto); IR.HUD.setCamera(settings.cam, settings.auto); save(); },
      onSound: toggleSound,
      onMenu: function () { toMenu(); },
      onContinue: function () { if (match && match.sim.state.phase === 'break') { try { match.sim.nextQuarter(); } catch (e) { warn('nextQuarter', e); } } IR.HUD.hidePanel(); },
      onRematch: function () { loading(true, 'Kick-off coming up'); root.setTimeout(function () { try { startMatch(((Math.random() * 2147483646) | 0) + 1); } catch (e) { toMenu(); } loading(false); }, 40); }
    });
    bindInput();
    try { if (root.claude && root.claude.hot && root.claude.hot.snapshot) root.claude.hot.snapshot(function () { return JSON.parse(JSON.stringify(settings)); }); } catch (e) {}

    mode = 'menu';
    director.setMode('menu');
    try { buildWorld(); } catch (e) { root.console.error('[IR] world build failed', e); }
    if (params.autostart === '1') { try { startMatch(); } catch (e) { root.console.error('[IR] autostart failed', e); toMenu(); } }
    else toMenu();
    debugShow();
    root.requestAnimationFrame(frame);
  }

  /* test hook: ?show=detail,bar,cams,caption,break,full,confirm,replay,ticker,swap */
  function debugShow() {
    if (!params.show || !match) return;
    var s = params.show.split(','), st = match.sim.state, H = IR.HUD;
    function on(k) { return s.indexOf(k) >= 0; }
    if (on('swap')) { st.teams[1].score.overs += 2; st.teams[1].score.total += 6; }
    if (on('detail')) H.setExpanded(true);
    if (on('bar') || on('cams')) { H.poke(9999); }
    if (on('cams')) H.toggleCamPop(true);
    if (on('caption')) H.caption('GOAL', '6 points — ' + st.entities[23].name + ', ' + st.teams[1].name, st.teams[1].code, 9999);
    if (on('ticker')) H.commentary('A towering kick from the forty-five drops just short of the square.');
    if (on('break')) { paused = true; H.showPanel('break', 'Half time', 'End of quarter 2', st, 8); }
    if (on('full')) { paused = true; H.showPanel('full', 'Full time', st.teams[0].name + ' win by 7 points', st, 0); }
    if (on('confirm')) H.confirmLeave(true);
    if (on('replay')) { startReplay(match, { t: match.simTime - 1.5, end: 1 }); }
  }

  IR.App = { settings: settings, start: start, get match() { return match; }, get world() { return world; }, quality: quality };

  function boot() {
    var hot = root.claude && root.claude.hot;
    if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof window !== 'undefined' ? window : globalThis);

/* When served by the Windows launcher with -lan, show the address other devices on the home network can open. */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.IR_LAN_URL) return;
  var el = document.createElement('div');
  el.textContent = 'On this Wi-Fi, iPhone / iPad: ' + window.IR_LAN_URL;
  el.style.cssText = 'font:600 12px system-ui,sans-serif;color:#cfe0ff;opacity:.85;padding:6px 18px 0;user-select:text;-webkit-user-select:text';
  var host = document.getElementById('m-sub');
  if (host && host.parentNode) host.parentNode.appendChild(el);
})();
