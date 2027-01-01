/* International Rules 3D — match simulation (pure logic: no THREE, no DOM; runs in the browser and in Node).
   Exports IR.Sim and IR.ROSTERS.  See SPEC.md for the state / event contract.

   Layout of this file
     1. helpers + PRNG            5. entity motion + constraints     9. tackles / contests / keeper
     2. rosters                   6. actions                        10. rules: scores, out of play, frees
     3. ball physics              7. possession, kicks, handpasses  11. restarts, quarters, officials
     4. Sim construction          8. AI (team + player + carrier)   12. main step / public API            */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var G = IR.GOAL, ACT = IR.ACTIONS, SCORE = IR.SCORE;

  /* ------------------------------------------------------------------ 1. helpers */
  var HX = IR.PITCH.hx, HZ = IR.PITCH.hz;       // 72.5, 45
  var BR = IR.BALL.radius;                      // ball radius
  var STEP = 1 / 60;                            // fixed simulation step
  var GRAV = 9.81;
  var KD = 0.0125;                              // quadratic drag coefficient (per metre)
  var KM = 0.0032;                              // Magnus coefficient
  var GW = G.width / 2;                         // 3.25  main-post |z|
  var BW = GW + G.behindOffset;                 // 9.75  behind-post |z|
  var CB = G.crossbar;                          // 2.5
  var PR = G.postR;
  var NET_D0 = G.netDepth, NET_D1 = G.netTopDepth;
  var NET_SLOPE = (NET_D0 - NET_D1) / CB;       // back of net: depth(y) = NET_D0 - NET_SLOPE*y
  var NET_NL = Math.sqrt(1 + NET_SLOPE * NET_SLOPE);
  var HOARD_H = IR.HOARDING.height;
  var BODY_MARGIN = 0.8;                        // entities stay this far inside the hoarding line
  var PI = Math.PI, TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function hyp(x, z) { return Math.sqrt(x * x + z * z); }
  function angDiff(a, b) { var d = (a - b) % TAU; if (d > PI) d -= TAU; else if (d < -PI) d += TAU; return d; }
  function sgn(v) { return v < 0 ? -1 : 1; }

  function makeRng(seed) {                      // mulberry32
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------ 2. rosters
     All names are invented. Attributes are 0..1:
       pace, kick (accuracy), pow (kick length), hands (marking), tackle, str, solo (ball skills), stam.
     Irish players: better kicking accuracy + soloing. Australians: better overhead marking, tackling, strength. */
  function pl(num, name, pos, foot, height, build, skin, hair, hairColor, boots, beard, at) {
    return { num: num, name: name, pos: pos, foot: foot,
      look: { height: height, build: build, skin: skin, hair: hair, hairColor: hairColor, boots: boots, beard: !!beard },
      attr: { pace: at[0], kick: at[1], pow: at[2], hands: at[3], tackle: at[4], str: at[5], solo: at[6], stam: at[7] } };
  }
  IR.ROSTERS = {
    AUS: [
      pl(1,  'Brodie Hallworth', 'GK', 1, 1.93, 0.55, 0.20, 'short',  '#3b2a1c', '#111111', 0, [0.45, 0.62, 0.92, 0.84, 0.50, 0.70, 0.40, 0.60]),
      pl(2,  'Jed Marlowe',      'FB', 1, 1.91, 0.70, 0.15, 'crop',   '#c9a35a', '#f2f2f2', 0, [0.55, 0.52, 0.60, 0.80, 0.84, 0.86, 0.38, 0.66]),
      pl(3,  'Callum Ashby',     'FB', 1, 1.97, 0.78, 0.30, 'short',  '#2a1d12', '#111111', 1, [0.48, 0.50, 0.66, 0.86, 0.80, 0.92, 0.34, 0.62]),
      pl(4,  'Riley Dunmore',    'FB',-1, 1.88, 0.55, 0.12, 'medium', '#8a5a2b', '#1e90ff', 0, [0.66, 0.56, 0.58, 0.74, 0.82, 0.74, 0.44, 0.72]),
      pl(5,  'Zane Whitlock',    'HB', 1, 1.86, 0.50, 0.55, 'crop',   '#141414', '#f2f2f2', 0, [0.78, 0.62, 0.64, 0.72, 0.78, 0.70, 0.50, 0.80]),
      pl(6,  'Harley Tennant',   'HB', 1, 1.92, 0.66, 0.18, 'short',  '#5a3b1e', '#111111', 1, [0.58, 0.58, 0.70, 0.82, 0.80, 0.84, 0.40, 0.70]),
      pl(7,  'Mitch Corbel',     'HB',-1, 1.84, 0.45, 0.10, 'long',   '#d8b46a', '#ff4d2e', 0, [0.80, 0.64, 0.60, 0.68, 0.74, 0.62, 0.52, 0.84]),
      pl(8,  'Darcy Vanstone',   'MF', 1, 1.89, 0.58, 0.16, 'short',  '#3a2817', '#111111', 0, [0.74, 0.66, 0.70, 0.76, 0.84, 0.78, 0.54, 0.92]),
      pl(9,  'Kobe Attwell',     'MF', 1, 1.99, 0.72, 0.62, 'crop',   '#101010', '#f2f2f2', 0, [0.62, 0.56, 0.68, 0.90, 0.76, 0.88, 0.42, 0.82]),
      pl(10, 'Nate Farraday',    'HF', 1, 1.85, 0.48, 0.14, 'medium', '#b8894a', '#ffd21e', 0, [0.84, 0.68, 0.64, 0.70, 0.72, 0.60, 0.58, 0.82]),
      pl(11, 'Lewis Okoro',      'HF', 1, 1.94, 0.64, 0.85, 'crop',   '#0c0c0c', '#111111', 0, [0.72, 0.62, 0.72, 0.86, 0.74, 0.82, 0.46, 0.76]),
      pl(12, 'Jarrah Collard',   'HF',-1, 1.80, 0.40, 0.70, 'short',  '#0e0e0e', '#f2f2f2', 0, [0.92, 0.66, 0.58, 0.66, 0.78, 0.56, 0.62, 0.80]),
      pl(13, 'Bailey Ruxton',    'FF', 1, 1.83, 0.46, 0.12, 'bald',   '#6b4a2a', '#111111', 1, [0.82, 0.70, 0.62, 0.72, 0.70, 0.62, 0.56, 0.72]),
      pl(14, 'Toby Greaves',     'FF', 1, 2.01, 0.82, 0.18, 'short',  '#7a4a22', '#f2f2f2', 0, [0.50, 0.64, 0.76, 0.94, 0.66, 0.94, 0.36, 0.64]),
      pl(15, 'Angus Pellow',     'FF',-1, 1.87, 0.52, 0.22, 'medium', '#2c1e12', '#1e90ff', 0, [0.76, 0.70, 0.66, 0.78, 0.70, 0.68, 0.52, 0.74])
    ],
    IRE: [
      pl(1,  'Cathal Brannock',  'GK', 1, 1.90, 0.50, 0.08, 'short',  '#4a3018', '#111111', 0, [0.48, 0.80, 0.94, 0.74, 0.40, 0.58, 0.60, 0.60]),
      pl(2,  'Eoin Dunleavy',    'FB', 1, 1.86, 0.58, 0.06, 'crop',   '#1c1c1c', '#111111', 0, [0.62, 0.68, 0.62, 0.66, 0.66, 0.70, 0.66, 0.70]),
      pl(3,  'Padraig Mulhern',  'FB', 1, 1.93, 0.70, 0.10, 'short',  '#a0522d', '#f2f2f2', 1, [0.52, 0.66, 0.70, 0.74, 0.68, 0.80, 0.60, 0.66]),
      pl(4,  'Ciaran Tully',     'FB',-1, 1.84, 0.48, 0.05, 'short',  '#3a2412', '#111111', 0, [0.72, 0.72, 0.60, 0.62, 0.64, 0.60, 0.72, 0.76]),
      pl(5,  'Darragh Fennelly', 'HB', 1, 1.85, 0.46, 0.08, 'medium', '#5e3a1a', '#f2f2f2', 0, [0.80, 0.76, 0.66, 0.60, 0.60, 0.56, 0.80, 0.84]),
      pl(6,  'Oisin Kilbane',    'HB', 1, 1.90, 0.60, 0.12, 'crop',   '#161616', '#111111', 1, [0.64, 0.74, 0.72, 0.70, 0.66, 0.72, 0.70, 0.76]),
      pl(7,  'Tadhg Rafferty',   'HB',-1, 1.81, 0.42, 0.07, 'short',  '#b5651d', '#ff4d2e', 0, [0.84, 0.78, 0.62, 0.58, 0.58, 0.50, 0.84, 0.86]),
      pl(8,  'Conall Devaney',   'MF', 1, 1.92, 0.62, 0.09, 'short',  '#2b1b0e', '#111111', 0, [0.72, 0.78, 0.76, 0.76, 0.66, 0.72, 0.74, 0.94]),
      pl(9,  'Niall Gormley',    'MF', 1, 1.95, 0.66, 0.11, 'bald',   '#4a3018', '#f2f2f2', 1, [0.66, 0.74, 0.74, 0.80, 0.64, 0.78, 0.68, 0.88]),
      pl(10, 'Fionn Lavelle',    'HF', 1, 1.83, 0.44, 0.06, 'medium', '#c98a3c', '#ffd21e', 0, [0.86, 0.84, 0.66, 0.60, 0.54, 0.48, 0.90, 0.84]),
      pl(11, 'Ronan Hartigan',   'HF', 1, 1.89, 0.56, 0.10, 'short',  '#20140a', '#111111', 0, [0.74, 0.82, 0.74, 0.70, 0.60, 0.66, 0.78, 0.78]),
      pl(12, 'Shane Mulqueen',   'HF',-1, 1.78, 0.40, 0.08, 'crop',   '#3d2a18', '#f2f2f2', 0, [0.90, 0.86, 0.60, 0.56, 0.56, 0.46, 0.92, 0.82]),
      pl(13, 'Cormac Brehony',   'FF', 1, 1.82, 0.44, 0.05, 'short',  '#8b4513', '#111111', 0, [0.84, 0.90, 0.64, 0.62, 0.52, 0.52, 0.88, 0.74]),
      pl(14, 'Donal Scully',     'FF', 1, 1.96, 0.74, 0.12, 'short',  '#1a1a1a', '#1e90ff', 1, [0.54, 0.80, 0.78, 0.82, 0.58, 0.84, 0.62, 0.66]),
      pl(15, 'Killian Geraghty', 'FF',-1, 1.85, 0.50, 0.09, 'long',   '#6e4b2a', '#f2f2f2', 0, [0.78, 0.88, 0.68, 0.66, 0.54, 0.58, 0.84, 0.76])
    ]
  };
  /* formation: base u (metres toward the attacked goal, own goal at -72.5) and z, by roster order */
  var FORM = [
    [-70.5, 0], [-55, -17], [-57, 0], [-55, 17], [-31, -25], [-33, 0], [-31, 25], [-5, -9], [-5, 9],
    [27, -25], [29, 0], [27, 25], [53, -17], [55, 0], [53, 17]
  ];
  var LINE_SHIFT = { GK: 0, FB: 0.28, HB: 0.44, MF: 0.62, HF: 0.44, FF: 0.28 };
  /* who marks whom (index within the 15): FB<->FF, HB<->HF, MF<->MF */
  var MATCHUP = [-1, 12, 13, 14, 9, 10, 11, 7, 8, 4, 5, 6, 1, 2, 3];

  /* ------------------------------------------------------------------ 3. ball physics
     integrateBall() is used for the real ball, the flight predictor and the kick solver. */
  function integrateBall(b, dt, env) {
    var wf = clamp(0.35 + b.y * 0.08, 0.35, 1);
    var rx = b.vx - env.wx * wf, ry = b.vy, rz = b.vz - env.wz * wf;
    var sp = Math.sqrt(rx * rx + ry * ry + rz * rz);
    var ax = -KD * sp * rx + KM * (b.wy * b.vz - b.wz * b.vy);
    var ay = -GRAV - KD * sp * ry + KM * (b.wz * b.vx - b.wx * b.vz);
    var az = -KD * sp * rz + KM * (b.wx * b.vy - b.wy * b.vx);
    b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    var dec = 1 - 0.3 * dt; b.wx *= dec; b.wy *= dec; b.wz *= dec;
    var hit = 0;
    if (b.y < BR) {
      b.y = BR;
      if (b.vy < 0) {
        var vin = -b.vy;
        if (vin > 0.9) {
          b.vy = vin * env.rest;
          var f = 1 - env.fric * Math.min(1, vin / 4);
          b.vx *= f; b.vz *= f; b.wx *= 0.5; b.wy *= 0.5; b.wz *= 0.5;
          hit = vin;
        } else b.vy = 0;
      }
    }
    if (b.y <= BR + 0.001 && b.vy === 0) {            // rolling resistance
      var hs = Math.sqrt(b.vx * b.vx + b.vz * b.vz), d = env.roll * dt;
      if (hs <= d) { b.vx = 0; b.vz = 0; } else { var k = (hs - d) / hs; b.vx *= k; b.vz *= k; }
    }
    return hit;
  }

  /* Launch speed so that a ball kicked at elevation th passes height hT at horizontal distance D (still air, no spin). */
  var _sb = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
  var _still = { wx: 0, wz: 0, rest: 0.6, fric: 0.25, roll: 1.5 };
  function heightAt(V, th, D, h0) {
    var b = _sb; b.x = 0; b.y = h0; b.z = 0; b.vx = V * Math.cos(th); b.vy = V * Math.sin(th); b.vz = 0; b.wx = b.wy = b.wz = 0;
    var dt = 1 / 40, px = 0, py = h0;
    for (var i = 0; i < 280; i++) {
      px = b.x; py = b.y;
      integrateBall(b, dt, _still);
      if (b.x >= D) { var f = (D - px) / (b.x - px || 1e-9); return py + (b.y - py) * f; }
      if (b.y <= BR && i > 2) return -1 - (D - b.x);  // landed short: more negative the shorter
    }
    return -1 - (D - b.x);
  }
  function solveSpeed(D, h0, hT, th, vmax) {
    var lo = 4, hi = vmax;
    if (heightAt(hi, th, D, h0) < hT) return hi;
    for (var i = 0; i < 13; i++) { var m = (lo + hi) / 2; if (heightAt(m, th, D, h0) < hT) lo = m; else hi = m; }
    return hi;
  }

  /* ------------------------------------------------------------------ 4. construction */
  function Sim(opts) {
    opts = opts || {};
    var self = this;
    this.rng = makeRng((opts.seed === undefined ? 12345 : opts.seed) * 2654435761 + 1013904223);
    this.home = opts.home === 'IRE' ? 'IRE' : 'AUS';
    var bd = opts.boundary || IR.DEFAULT_BOUNDARY;
    this.bd = { hx: bd.hx, hz: bd.hz, r: Math.min(bd.r, bd.hx, bd.hz) };
    var c = opts.conditions || {};
    var wet = clamp(+c.wet || 0, 0, 1);
    this.wet = wet;
    this.env = { wx: (c.wind && +c.wind.x) || 0, wz: (c.wind && +c.wind.z) || 0,
      rest: 0.62 - 0.2 * wet, fric: 0.30 - 0.17 * wet, roll: 1.7 - 0.3 * wet };
    this.time = 0; this.acc = 0; this.events = []; this._n = { nx: 0, nz: 0 }; this.tick = 0;
    this.tune = { };

    var codes = this.home === 'AUS' ? ['AUS', 'IRE'] : ['IRE', 'AUS'];
    var qs = +opts.quarterSeconds > 0 ? +opts.quarterSeconds : 1080;
    var st = this.state = {
      phase: 'pre', quarter: 1, clock: 0, quarterSeconds: qs,
      teams: [], ball: null, entities: []
    };
    for (var t = 0; t < 2; t++) {
      var kit = IR.KITS[codes[t]];
      st.teams.push({ code: codes[t], name: kit.name, abbr: kit.abbr, attackDir: t === 0 ? 1 : -1,
        score: { goals: 0, overs: 0, behinds: 0, total: 0 } });
    }
    this.stats = { teams: [this._newStats(), this._newStats()], playTime: 0, deadTime: 0, ballUps: 0 };
    this.hp = [0, 0];                           // consecutive team handpasses

    var id = 0;
    for (t = 0; t < 2; t++) {
      var ros = IR.ROSTERS[codes[t]];
      for (var i = 0; i < 15; i++) {
        var r = ros[i], e = this._newEntity(id++, t, r.pos === 'GK' ? 'gk' : 'player', r.num, r.name,
          r.pos === 'GK' ? codes[t] + '_GK' : codes[t], r.look);
        e.pos = r.pos; e.slot = i; e.a = r.attr; e.foot = r.foot;
        e.bu = FORM[i][0]; e.bz = FORM[i][1];
        e.vtop = 7.4 + 2.2 * r.attr.pace; e.accel = 5.2 + 1.8 * r.attr.pace;
        e.markId = MATCHUP[i] < 0 ? -1 : (t === 0 ? 15 : 0) + MATCHUP[i];
        e.jumpH = 0.38 + 0.4 * r.attr.hands;
        st.entities.push(e);
      }
    }
    var lrng = makeRng(977);                    // officials' looks do not depend on the match seed
    function offLook() {
      var hairs = ['short', 'crop', 'bald', 'short', 'medium'];
      return { height: 1.76 + lrng() * 0.12, build: 0.35 + lrng() * 0.4, skin: lrng() * 0.5, hair: hairs[(lrng() * 5) | 0],
        hairColor: ['#2a1d12', '#555555', '#111111', '#7a5a3a'][(lrng() * 4) | 0], boots: '#111111', beard: lrng() < 0.2 };
    }
    var offs = [['ump_field', 'UMP_FIELD', 'Field umpire'], ['ump_field', 'UMP_FIELD', 'Field umpire'],
      ['ump_goal', 'UMP_GOAL', 'Goal umpire'], ['ump_goal', 'UMP_GOAL', 'Goal umpire'],
      ['ump_goal', 'UMP_GOAL', 'Goal umpire'], ['ump_goal', 'UMP_GOAL', 'Goal umpire'],
      ['ump_line', 'UMP_LINE', 'Linesman'], ['ump_line', 'UMP_LINE', 'Linesman']];
    for (i = 0; i < 8; i++) {
      e = this._newEntity(id++, -1, offs[i][0], 0, offs[i][2], offs[i][1], offLook());
      e.vtop = 6.4; e.accel = 4.5; e.a = null; e.pos = 'OFF';
      st.entities.push(e);
    }
    this.P = st.entities.slice(0, 30);          // players
    this.U = st.entities.slice(30);             // officials: 0,1 field; 2..5 goal (end -1: z-, z+; end +1: z-, z+); 6,7 line (z-, z+)

    st.ball = { x: 0, y: 1.2, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, holder: -1, mode: 'dead', lastTouchTeam: -1,
      // extra (internal, but safe to read): visible=false while the ball is in the crowd; fresh++ whenever a new ball is introduced
      visible: true, fresh: 0, kind: 'loose', kicker: -1, target: -1, fromX: 0, fromZ: 0, touched: true, inNet: 0,
      gone: false, toss: null, shot: false, relT: -9, noTakeUntil: 0 };
    this.pred = { t0: -99, n: 0, x: new Float32Array(64), y: new Float32Array(64), z: new Float32Array(64) };

    this.R = null;                              // current restart
    this.ctrl = 0;                              // team considered "in possession" for positioning
    this.prot = -1;                             // id of a protected holder (mark / free kick) or -1
    this.refX = 0; this.refZ = 0;               // reference ball position for team shape
    this.lastProgress = 0; this.teamT = 0; this.pend = [];   // pending delayed calls
    this.preT = 0; this.endPending = 0; this.exciteT = 0; this.ruck = [];
    this._placeInitial();
    this._beginPre(true);
  }
  Sim.prototype._newStats = function () {
    return { kicks: 0, handpasses: 0, marks: 0, tackles: 0, frees: 0, shots: 0, goalShots: 0, saves: 0, possT: 0,
      turnovers: 0, solos: 0, bounces: 0 };
  };
  Sim.prototype._newEntity = function (id, team, kind, num, name, kit, look) {
    return { id: id, team: team, kind: kind, num: num, name: name, kit: kit,
      look: { height: look.height, build: look.build, skin: look.skin, hair: look.hair, hairColor: look.hairColor,
        boots: look.boots, beard: look.beard },
      x: 0, z: 0, y: 0, vx: 0, vz: 0, speed: 0, facing: 0, action: null, hasBall: false, onGround: false,
      // internal
      tx: 0, tz: 0, spd: 0.5, faceX: 0, faceZ: 0, faceOn: false, moving: false, intent: 'home', aiT: 0, stam: 1, vnow: 7,
      act: null, downT: 0, cool: 0, chase: false, ix: 0, iz: 0, eta: 1e9, role: '', lead: null, leadRest: 0,
      prot: false, setKick: false, setUntil: 0, gotT: 0, maxCarry: 4, distSince: 0, nextSolo: 7, bounces: 0,
      plan: null, slowT: 0, capV: 99, hold: 0.9, want: 0, goalDec: 0, iy: 0, pos: '', slot: 0, a: null, foot: 1, bu: 0, bz: 0, vtop: 7, accel: 5, markId: -1, celebT: -1, celebTo: -1, idleX: 0, idleZ: 0, jumpH: 0.5, dvx: 0, dvz: 0, hx: 0, hz: 0, reactT: 0 };
  };
  Sim.prototype.emit = function (type, o) { o = o || {}; o.type = type; this.events.push(o); };
  Sim.prototype.say = function (text) { this.events.push({ type: 'commentary', text: text }); };
  Sim.prototype.excite = function (level) { this.events.push({ type: 'excite', level: clamp(level, 0, 1) }); };
  Sim.prototype.later = function (delay, fn) { this.pend.push({ t: this.time + delay, fn: fn }); };

  Sim.prototype._placeInitial = function () {
    var P = this.P, st = this.state, i;
    for (i = 0; i < 30; i++) {
      var p = P[i], dir = st.teams[p.team].attackDir;
      p.x = (p.bu - (p.pos === 'GK' ? 0 : 7)) * dir; p.z = p.bz * 0.9 + (this.rng() - 0.5) * 3;
      p.facing = dir > 0 ? 0 : PI; p.tx = p.x; p.tz = p.z;
    }
    var U = this.U;
    U[0].x = 0; U[0].z = -1.2; U[0].facing = PI / 2;
    U[1].x = -24; U[1].z = 14;
    for (i = 0; i < 4; i++) { U[2 + i].x = (i < 2 ? -1 : 1) * (HX + 0.15); U[2 + i].z = (i % 2 ? 1 : -1) * (GW + 1.0); U[2 + i].facing = i < 2 ? 0 : PI; }
    U[6].x = -10; U[6].z = -(HZ + 1.3); U[6].facing = PI / 2;
    U[7].x = 10; U[7].z = HZ + 1.3; U[7].facing = -PI / 2;
    for (i = 0; i < 8; i++) { U[i].tx = U[i].x; U[i].tz = U[i].z; this._constrain(U[i]); }
    for (i = 0; i < 38; i++) this.state.entities[i].want = this.state.entities[i].facing;
  };

  /* ------------------------------------------------------------------ 5. entity motion + constraints */
  /* Keep an entity out of the posts, out of the goal-net volume and inside the hoarding. */
  Sim.prototype._constrain = function (e) {
    var ax = Math.abs(e.x);
    if (ax > HX - 1.5 && ax < HX + NET_D0 + 1.5 && Math.abs(e.z) < BW + 1) {
      var s = e.x > 0 ? 1 : -1, d = ax - HX, az = Math.abs(e.z), zs = e.z < 0 ? -1 : 1;
      var SIDE = GW + 0.6, BACK = NET_D0 + 0.65, FRONT = -0.2;
      if (d > FRONT && d < BACK && az < SIDE) {
        var pf = d - FRONT, pb = BACK - d, ps = SIDE - az;
        if (pf <= pb && pf <= ps) { e.x = s * (HX + FRONT); if (e.vx * s > 0) e.vx = 0; }
        else if (ps <= pb) { e.z = zs * SIDE; if (e.vz * zs < 0) e.vz = 0; }
        else { e.x = s * (HX + BACK); if (e.vx * s < 0) e.vx = 0; }
      }
      var gx = s * HX;
      for (var k = 0; k < 4; k++) {
        var zp = k === 0 ? -BW : k === 1 ? -GW : k === 2 ? GW : BW;
        var dx = e.x - gx, dz = e.z - zp, dd = dx * dx + dz * dz;
        if (dd < 0.2025) {
          var l = Math.sqrt(dd);
          if (l < 1e-4) { dx = -s; dz = 0; l = 1; }
          e.x = gx + dx / l * 0.45; e.z = zp + dz / l * 0.45;
        }
      }
    }
    var n = this._n, bdist = IR.boundaryDist(this.bd, e.x, e.z, n);
    if (bdist > -BODY_MARGIN) {
      var m = bdist + BODY_MARGIN;
      e.x -= n.nx * m; e.z -= n.nz * m;
      var vn = e.vx * n.nx + e.vz * n.nz;
      if (vn > 0) { e.vx -= vn * n.nx; e.vz -= vn * n.nz; }
    }
  };
  /* Clamp a target point to somewhere an entity may stand. */
  Sim.prototype._legalTarget = function (e, inField) {
    if (inField) { e.tx = clamp(e.tx, -HX + 0.8, HX - 0.8); e.tz = clamp(e.tz, -HZ + 0.8, HZ - 0.8); }
    var n = this._n, d = IR.boundaryDist(this.bd, e.tx, e.tz, n);
    if (d > -BODY_MARGIN - 0.3) { var m = d + BODY_MARGIN + 0.3; e.tx -= n.nx * m; e.tz -= n.nz * m; }
  };
  var CAPS = { kick: 3.6, handpass: 8.5, catch: 6.5, mark: 3.2, spoil: 3.2, pickup: 4.8, solo: 99, bounce: 99, tackle: 5.5,
    tackled: 1.0, block: 3.0, celebrate: 2.4, dejected: 0.8, whistle: 2.5, pointFree: 0.6, throwUp: 0.3, flag: 0.2, wide: 0.2 };
  Sim.prototype._move = function (e, dt) {
    var a = e.action, an = a ? a.name : '';
    var blocked = e.onGround || an === 'fall' || an === 'getup' || an === 'dive';
    var dx = e.tx - e.x, dz = e.tz - e.z, d = Math.sqrt(dx * dx + dz * dz);
    var des = 0;
    if (!blocked) {
      if (e.moving) { if (d < 0.22) e.moving = false; } else if (d > e.hold) e.moving = true;
      if (e.moving) {
        var cap = e.vnow * e.spd;
        if (a && CAPS[an] !== undefined && CAPS[an] < cap) cap = CAPS[an];
        if (e.capV < cap) cap = e.capV;
        des = Math.min(cap, Math.sqrt(9 * d));
      }
    }
    var wvx = e.dvx, wvz = e.dvz;
    if (d > 1e-6) { wvx += dx / d * des; wvz += dz / d * des; }
    var wl = wvx * wvx + wvz * wvz, wm = Math.max(des, 1.6);
    if (wl > wm * wm) { wl = wm / Math.sqrt(wl); wvx *= wl; wvz *= wl; }
    if (an === 'dive' && a.t < a.dur * 0.5 && e.act && e.act.data) { wvx = e.act.data.vx; wvz = e.act.data.vz; }
    else if (blocked) { wvx = 0; wvz = 0; }
    var ax = wvx - e.vx, az = wvz - e.vz, al = Math.sqrt(ax * ax + az * az);
    var amax = (blocked ? (an === 'dive' && a.t < a.dur * 0.5 ? 55 : 9) : (des < e.speed - 0.2 ? 8.5 : e.accel)) * dt;
    if (al > amax) { ax *= amax / al; az *= amax / al; }
    e.vx += ax; e.vz += az;
    e.x += e.vx * dt; e.z += e.vz * dt;
    e.speed = Math.sqrt(e.vx * e.vx + e.vz * e.vz);
    // stamina
    if (e.a) {
      var ratio = e.speed / e.vtop;
      e.stam = clamp(e.stam + (ratio > 0.72 ? -0.022 * ratio * (1.25 - 0.5 * e.a.stam) : 0.016 * (1 - ratio)) * dt, 0.2, 1);
    }
    // facing
    if (!blocked) {
      // the wanted heading is refreshed every third step (staggered by id); the turn itself is rate-limited every step
      if (((this.tick + e.id) % 3) === 0) {
        var b = this.state.ball;
        if (e.faceOn) { if (Math.abs(e.faceX - e.x) + Math.abs(e.faceZ - e.z) > 0.3) e.want = Math.atan2(e.faceZ - e.z, e.faceX - e.x); }
        else if (e.speed > 1.3) e.want = Math.atan2(e.vz, e.vx);
        else if (Math.abs(b.x - e.x) + Math.abs(b.z - e.z) > 0.8 && !e.hasBall) e.want = Math.atan2(b.z - e.z, b.x - e.x);
      }
      var df = e.want - e.facing, mr = (e.speed > 5.5 ? 4.5 : 7.5) * dt;
      if (df > PI) df -= TAU; else if (df < -PI) df += TAU;
      e.facing += df > mr ? mr : (df < -mr ? -mr : df);
      if (e.facing > PI) e.facing -= TAU; else if (e.facing < -PI) e.facing += TAU;
    } else e.want = e.facing;
  };
  /* Soft steering separation + hard minimum distance between bodies. */
  Sim.prototype._separate = function () {
    var E = this.state.entities, n = E.length, i, j;
    var xs = this._sx || (this._sx = new Float64Array(64)), zs = this._sz || (this._sz = new Float64Array(64));
    for (i = 0; i < n; i++) { var e = E[i]; e.dvx = 0; e.dvz = 0; xs[i] = e.x; zs[i] = e.z; }
    for (i = 0; i < n - 1; i++) {
      var xi = xs[i], zi = zs[i];
      for (j = i + 1; j < n; j++) {
        var dx = xs[j] - xi;
        if (dx > 0.95 || dx < -0.95) continue;
        var dz = zs[j] - zi;
        if (dz > 0.95 || dz < -0.95) continue;
        var d2 = dx * dx + dz * dz;
        if (d2 >= 0.9025) continue;
        var a = E[i], b = E[j];
        var d = Math.sqrt(d2);
        if (d < 1e-3) { dx = ((i * 7 + j) % 2 ? 1 : -1) * 0.01; dz = 0.01; d = 0.0141; }
        var nx = dx / d, nz = dz / d, w = (0.95 - d) / 0.95 * 2.6;
        var af = a.onGround ? 0 : 1, bf = b.onGround ? 0 : 1;
        a.dvx -= nx * w * af; a.dvz -= nz * w * af; b.dvx += nx * w * bf; b.dvz += nz * w * bf;
        if (d < 0.56) {                                               // bodies touch: push apart and cancel the closing speed
          var c = Math.min((0.56 - d) * 0.5, 0.07);
          if (af + bf === 0) continue;
          var sa = af / (af + bf) * 2, sb = bf / (af + bf) * 2;
          a.x -= nx * c * sa; a.z -= nz * c * sa; b.x += nx * c * sb; b.z += nz * c * sb;
          var rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
          if (rv < 0) { rv *= 0.18; a.vx += nx * rv * sa; a.vz += nz * rv * sa; b.vx -= nx * rv * sb; b.vz -= nz * rv * sb; }
          xs[i] = a.x; zs[i] = a.z; xs[j] = b.x; zs[j] = b.z; xi = xs[i]; zi = zs[i];
        }
      }
    }
  };

  /* ------------------------------------------------------------------ 6. actions */
  Sim.prototype.startAction = function (e, name, side, param, dur) {
    var def = ACT[name];
    e.action = { name: name, t: 0, dur: dur || def.dur, side: side < 0 ? -1 : 1, param: param === undefined ? 0 : param };
    e.act = { done: false, c: def.contact, data: null, jump: 0 };
    return e.act;
  };
  Sim.prototype._stepAction = function (e, dt) {
    var a = e.action;
    if (!a) {
      if (e.onGround) { e.downT -= dt; if (e.downT <= 0) this.startAction(e, 'getup'); }
      return;
    }
    a.t += dt;
    var s = a.t / a.dur, m = e.act;
    if (!m.done && s >= m.c) {
      m.done = true;
      this._onContact(e, a.name, m);
      if (e.action !== a) return;
    }
    if (m.jump > 0) {
      var u = clamp((s - 0.12) / 0.72, 0, 1);
      e.y = m.jump * Math.sin(PI * u);
    }
    if (a.t >= a.dur) {
      e.action = null; e.act = null; e.y = 0;
      if (a.name === 'fall') { e.onGround = true; e.downT = 0.5 + this.rng() * 0.9; }
      else if (a.name === 'dive') { e.onGround = true; e.downT = 0.35 + this.rng() * 0.3; }
      else if (a.name === 'getup') e.onGround = false;
    }
  };
  Sim.prototype._canAct = function (e) { return !e.action && !e.onGround; };
  Sim.prototype._knockDown = function (e) {
    if (e.onGround) return;
    if (e.hasBall) return;
    this.startAction(e, 'fall', this.rng() < 0.5 ? -1 : 1);
    e.y = 0;
  };

  /* ------------------------------------------------------------------ 3b. real ball: frame, net, hoarding */
  Sim.prototype._ballFrame = function (b) {
    var ax = Math.abs(b.x);
    if (ax < HX - 0.25 || ax > HX + 0.25) return;
    var gx = b.x > 0 ? HX : -HX, R = PR + BR, k, dx, d, vn, l;
    for (k = 0; k < 4; k++) {
      var zp = k === 0 ? -BW : k === 1 ? -GW : k === 2 ? GW : BW, h = (k === 1 || k === 2) ? G.mainPostH : G.behindPostH;
      if (b.y > h + BR) continue;
      dx = b.x - gx; var dz = b.z - zp; d = dx * dx + dz * dz;
      if (d < R * R) {
        l = Math.sqrt(d); if (l < 1e-5) { dx = -sgn(gx); dz = 0; l = 1; }
        dx /= l; dz /= l;
        b.x = gx + dx * R; b.z = zp + dz * R;
        vn = b.vx * dx + b.vz * dz;
        if (vn < 0) { b.vx -= 1.55 * vn * dx; b.vz -= 1.55 * vn * dz; this._ballTouched(-1); if (vn < -1) this.emit('post', {}); }
      }
    }
    if (Math.abs(b.z) < GW) {
      dx = b.x - gx; var dy = b.y - CB; d = dx * dx + dy * dy;
      if (d < R * R) {
        l = Math.sqrt(d); if (l < 1e-5) { dx = -sgn(gx); dy = 0; l = 1; }
        dx /= l; dy /= l;
        b.x = gx + dx * R; b.y = CB + dy * R;
        vn = b.vx * dx + b.vy * dy;
        if (vn < 0) { b.vx -= 1.55 * vn * dx; b.vy -= 1.55 * vn * dy; this._ballTouched(-1); if (vn < -1) this.emit('post', {}); }
      }
    }
  };
  /* The ball was deflected by something (post, body, ground): flight prediction is stale and no mark can be paid. */
  Sim.prototype._ballTouched = function (team) {
    var b = this.state.ball;
    b.touched = true; this.predDirty = true;
    if (team >= 0) b.lastTouchTeam = team;
  };
  Sim.prototype._ballNet = function (b, px, py, pz) {
    var s, d, vn, m;
    if (b.inNet) {
      s = b.inNet; d = b.x * s - HX;
      if (d < 0) { if (d < -BR) b.inNet = 0; return; }            // rolled back out through the mouth
      var hit = false, lim = GW - BR;
      if (b.z > lim) { b.z = lim; if (b.vz > 0) b.vz *= -0.2; hit = true; }
      else if (b.z < -lim) { b.z = -lim; if (b.vz < 0) b.vz *= -0.2; hit = true; }
      if (b.y > CB - BR) { b.y = CB - BR; if (b.vy > 0) b.vy *= -0.2; hit = true; }
      var ov = d + NET_SLOPE * b.y - (NET_D0 - BR * NET_NL);
      if (ov > 0) {
        m = ov / (NET_NL * NET_NL);
        d -= m; b.y -= m * NET_SLOPE;
        if (b.y < BR) { b.y = BR; d = Math.min(d, NET_D0 - BR * NET_NL - NET_SLOPE * BR); }
        b.x = s * (HX + d);
        vn = (b.vx * s + b.vy * NET_SLOPE) / NET_NL;
        if (vn > 0) { b.vx -= 1.1 * vn * s / NET_NL; b.vy -= 1.1 * vn * NET_SLOPE / NET_NL; }
        hit = true;
      }
      if (hit) {
        if (!b.netHit) { b.netHit = true; this.emit('net', { end: s, speed: Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz) }); }
        b.vx *= 0.7; b.vy *= 0.85; b.vz *= 0.7; b.wx = b.wy = b.wz = 0;
      }
      return;
    }
    var ax = Math.abs(b.x);
    if (ax < HX - 0.4 || ax > HX + NET_D0 + 0.6) return;
    s = b.x > 0 ? 1 : -1; d = ax - HX;
    var pd = px * s - HX;
    if (pd <= 0 && d > 0) {                                        // crossed the goal-line plane this sub-step
      var f = pd / (pd - d), zc = pz + (b.z - pz) * f, yc = py + (b.y - py) * f;
      if (Math.abs(zc) < GW && yc < CB) { b.inNet = s; b.netHit = false; return; }
    }
    if (d > 0 && Math.abs(b.z) < GW + BR && b.y < CB + BR) {       // outside the fabric, touching it
      var backOv = (NET_D0 + BR * NET_NL) - (d + NET_SLOPE * b.y);
      if (backOv > 0) {
        var zs = b.z < 0 ? -1 : 1;
        var pSide = GW + BR - Math.abs(b.z), pRoof = CB + BR - b.y, pBack = backOv / NET_NL;
        if (pSide <= pRoof && pSide <= pBack) { b.z = zs * (GW + BR); if (b.vz * zs < 0) b.vz *= -0.3; }
        else if (pRoof <= pBack) { b.y = CB + BR; if (b.vy < 0) b.vy *= -0.3; }
        else {
          m = pBack / NET_NL; b.x = s * (HX + d + m); b.y += m * NET_SLOPE;
          vn = (b.vx * s + b.vy * NET_SLOPE) / NET_NL;
          if (vn < 0) { b.vx -= 1.3 * vn * s / NET_NL; b.vy -= 1.3 * vn * NET_SLOPE / NET_NL; }
        }
        b.vx *= 0.85; b.vz *= 0.85;
        this._ballTouched(-1);
      }
    }
  };
  /* returns true when the ball has gone into the crowd */
  Sim.prototype._ballHoarding = function (b) {
    var n = this._n, d = IR.boundaryDist(this.bd, b.x, b.z, n);
    if (d < -BR - 0.02) return false;
    if (b.y < HOARD_H + 0.05 && d < 0.55) {
      var m = d + BR;
      b.x -= n.nx * m; b.z -= n.nz * m;
      var vn = b.vx * n.nx + b.vz * n.nz;
      if (vn > 0) {
        b.vx -= 1.45 * vn * n.nx; b.vz -= 1.45 * vn * n.nz; b.vx *= 0.9; b.vz *= 0.9;
        if (vn > 1) this.emit('hoarding', {});
        this._ballTouched(-1);
      }
      return false;
    }
    if (d > 0.5) {
      this.emit('crowdBall', {});
      b.gone = true; b.visible = false; b.vx = b.vy = b.vz = 0; b.wx = b.wy = b.wz = 0;
      return true;
    }
    return false;
  };
  Sim.prototype._predict = function () {
    var b = this.state.ball, q = this._pb || (this._pb = {}), pr = this.pred, n = 0;
    q.x = b.x; q.y = b.y; q.z = b.z; q.vx = b.vx; q.vy = b.vy; q.vz = b.vz; q.wx = b.wx; q.wy = b.wy; q.wz = b.wz;
    pr.t0 = this.time;
    for (var i = 0; i <= 300; i++) {
      if (i % 6 === 0) { pr.x[n] = q.x; pr.y[n] = q.y; pr.z[n] = q.z; n++; if (n >= 51) break; }
      integrateBall(q, STEP, this.env);
      if (q.x > HX + 1.5 || q.x < -HX - 1.5 || q.z > HZ + 2.5 || q.z < -HZ - 2.5) { q.vx = 0; q.vz = 0; }
    }
    pr.n = n; this.predDirty = false;
    this._scanShot();
  };
  var _pa = { x: 0, y: 0, z: 0 };
  Sim.prototype._predAt = function (t) {
    var pr = this.pred, f = (t - pr.t0) * 10, o = _pa;
    if (f < 0) f = 0;
    var i = f | 0;
    if (i >= pr.n - 1) { i = pr.n - 1; o.x = pr.x[i]; o.y = pr.y[i]; o.z = pr.z[i]; return o; }
    f -= i;
    o.x = pr.x[i] + (pr.x[i + 1] - pr.x[i]) * f; o.y = pr.y[i] + (pr.y[i + 1] - pr.y[i]) * f; o.z = pr.z[i] + (pr.z[i + 1] - pr.z[i]) * f;
    return o;
  };

  /* ------------------------------------------------------------------ 7. possession, kicks, handpasses */
  Sim.prototype._gauss = function () { var r = this.rng; return (r() + r() + r() + r() - 2) * 1.732; };
  Sim.prototype._progress = function () { this.lastProgress = this.time; };
  Sim.prototype._clearProt = function (p) { p.prot = false; p.setKick = false; if (this.prot === p.id) this.prot = -1; };
  /* Nearest opponent to p (or to a point). Result entity in this._no, returns distance. */
  Sim.prototype._nearOpp = function (team, x, z) {
    var P = this.P, o = team === 0 ? 15 : 0, best = 1e9, be = null;
    for (var i = o; i < o + 15; i++) {
      var q = P[i], dx = q.x - x, dz = q.z - z, d = dx * dx + dz * dz;
      if (d < best && !q.onGround) { best = d; be = q; }
    }
    this._no = be; return Math.sqrt(best);
  };
  /* Hand the ball to an entity. how: 'mark' | 'catch' | 'pickup' | 'dead' (restart hand-over). */
  Sim.prototype._give = function (p, how) {
    var b = this.state.ball, E = this.state.entities, P = this.P, i;
    var kind = b.kind, kicker = b.kicker;
    if (b.holder >= 0 && b.holder !== p.id) E[b.holder].hasBall = false;
    b.mode = 'held'; b.holder = p.id; b.toss = null; b.inNet = 0; b.gone = false; b.visible = true;
    b.wx = b.wy = b.wz = 0;
    p.hasBall = true; p.distSince = 0; p.bounces = 0; p.gotT = this.time; p.maxCarry = 2.5 + this.rng() * 3.5;
    p.nextSolo = 5.5 + this.rng() * 3; p.plan = null; p.setKick = false; p.prot = false; p.lead = null; p.goalDec = 0;
    for (i = 0; i < 30; i++) P[i].chase = false;
    if (p.team >= 0) {
      if (how !== 'dead') {
        var same = kicker >= 0 && E[kicker].team === p.team;
        if (kind === 'handpass' && same) this.hp[p.team]++; else this.hp[p.team] = 0;
        this.hp[1 - p.team] = 0;
        if (this.ctrl !== p.team) this.stats.teams[p.team].turnovers++;
        var dist = hyp(p.x - b.fromX, p.z - b.fromZ);
        if (kind === 'kick' && !b.touched && dist >= 15 && how !== 'pickup') this._awardMark(p, same);
      }
      this.ctrl = p.team; b.lastTouchTeam = p.team;
    }
    b.kind = 'loose'; b.target = -1; b.shot = false; b.kicker = -1;
    this._progress(); this.teamT = 0; p.aiT = Math.min(p.aiT, 0.12);
  };
  Sim.prototype._awardMark = function (p, same) {
    var st = this.state, dir = st.teams[p.team].attackDir;
    this.stats.teams[p.team].marks++;
    this.emit('mark', { entityId: p.id });
    var dGoal = hyp(dir * HX - p.x, p.z);
    var open = this._nearOpp(p.team, p.x + dir * 3, p.z);
    if (this.rng() < 0.22 && open > 5 && dGoal > 45) { return; }            // plays on at once
    p.prot = true; p.setKick = true; this.prot = p.id;
    p.setUntil = this.time + 2.4 + this.rng() * 2.6 + (dGoal < 42 ? 2.5 : 0);   // takes his time over a set shot
    if (dGoal < 50) { this.excite(0.5); if (this.rng() < 0.6) this.say((same ? 'Mark taken by ' : 'Intercept mark by ') + p.name + ', ' + Math.round(dGoal) + ' metres out.'); }
    else if (!same && this.rng() < 0.3) this.say('Intercepted! ' + p.name + ' reads it and marks.');
  };
  /* Ball comes loose from its holder. */
  Sim.prototype._spill = function (p, sp, ang) {
    var b = this.state.ball, r = this.rng;
    if (!p.hasBall) return;
    if (ang === undefined) ang = r() * TAU;
    p.hasBall = false; this._clearProt(p);
    b.mode = 'free'; b.holder = -1;
    b.x = p.x + Math.cos(p.facing) * 0.4; b.z = p.z + Math.sin(p.facing) * 0.4; b.y = 0.7;
    b.vx = p.vx * 0.6 + Math.cos(ang) * sp; b.vz = p.vz * 0.6 + Math.sin(ang) * sp; b.vy = 1 + r() * 2;
    b.wx = b.wy = b.wz = 0;
    b.kind = 'loose'; b.kicker = p.id; b.target = -1; b.touched = true; b.shot = false; b.lastTouchTeam = p.team; b.relT = this.time;
    b.noTakeUntil = this.time + 0.2;
    this.hp[0] = this.hp[1] = 0;
    this._predict(); this.teamT = 0;
  };
  /* plan = {tx, tz, ty, th, type, target, err} */
  Sim.prototype._startKick = function (p, plan) {
    if (!this._canAct(p) || !p.hasBall) return false;
    p.plan = plan;
    var side = this.rng() < 0.88 ? p.foot : -p.foot;
    var D = hyp(plan.tx - p.x, plan.tz - p.z);
    this.startAction(p, 'kick', side, clamp(D / 55, 0.2, 1));
    p.faceOn = true; p.faceX = plan.tx; p.faceZ = plan.tz;
    return true;
  };
  Sim.prototype._releaseKick = function (p) {
    var b = this.state.ball, plan = p.plan, r = this.rng, st = this.state;
    if (!p.hasBall || !plan) return;
    var fx = Math.cos(p.facing), fz = Math.sin(p.facing);
    var ox = p.x + fx * 0.5, oz = p.z + fz * 0.5, oy = 0.3;
    var dx = plan.tx - ox, dz = plan.tz - oz, D = Math.max(3, hyp(dx, dz));
    var vmaxK = 22.5 + 7.5 * p.a.pow, th = plan.th;
    var V = solveSpeed(D, oy, plan.ty, th, vmaxK);
    var ang = Math.atan2(dz, dx);
    var back = plan.type === 'goal' ? 3 : 7 + r() * 9, side = (r() - 0.5) * 12 + p.action.side * 2.5;
    // one correction pass for wind + spin (better kickers compensate more)
    var q = this._kb || (this._kb = {}), comp = 0.5 + 0.45 * p.a.kick, ca = Math.cos(ang), sa = Math.sin(ang);
    q.x = 0; q.y = oy; q.z = 0; q.vx = V * Math.cos(th) * ca; q.vy = V * Math.sin(th); q.vz = V * Math.cos(th) * sa;
    q.wx = -sa * back; q.wy = side; q.wz = ca * back;
    var along = 0, lat = 0, i;
    for (i = 0; i < 300; i++) {
      integrateBall(q, 1 / 40, this.env);
      along = q.x * ca + q.z * sa; lat = -q.x * sa + q.z * ca;
      if (along >= D || (q.y <= BR && i > 2)) break;
    }
    ang -= Math.atan2(lat, Math.max(along, 5)) * comp;
    if (along >= D) V = solveSpeed(D, oy, Math.max(0.3, plan.ty - (q.y - plan.ty) * comp), th, vmaxK);
    else V = Math.min(vmaxK, V * (1 + 0.5 * comp * (D - along) / D));
    // execution error
    var press = clamp((2.6 - this._nearOpp(p.team, p.x, p.z)) / 2.0, 0, 1);
    var T = this.tune;
    var sig = (0.027 + 0.074 * (1 - p.a.kick)) * (1 + 0.9 * press) * (1 + 0.45 * this.wet) * (1 + 0.35 * (1 - p.stam)) *
      (1 + p.speed * 0.035) * (plan.err || 1) * (T.kickErr || 1);
    ang += this._gauss() * sig;
    V *= 1 + this._gauss() * 0.035 * (plan.err || 1);
    th += this._gauss() * 0.022;
    V = Math.min(V, vmaxK * 1.03);
    ca = Math.cos(ang); sa = Math.sin(ang);
    b.mode = 'free'; b.holder = -1; b.x = ox; b.y = oy; b.z = oz;
    b.vx = V * Math.cos(th) * ca; b.vy = V * Math.sin(th); b.vz = V * Math.cos(th) * sa;
    b.wx = -sa * back; b.wy = side; b.wz = ca * back;
    b.kind = 'kick'; b.kicker = p.id; b.target = plan.target === undefined ? -1 : plan.target; b.fromX = ox; b.fromZ = oz;
    b.touched = false; b.shot = plan.type === 'shot' || plan.type === 'goal'; b.lastTouchTeam = p.team; b.relT = this.time;
    b.noTakeUntil = this.time + 0.05; b.shotKind = plan.type;
    p.hasBall = false; this._clearProt(p); p.plan = null;
    this.hp[p.team] = 0;
    var ts = this.stats.teams[p.team];
    ts.kicks++; if (b.shot) { ts.shots++; if (plan.type === 'goal') ts.goalShots++; }
    this.emit('kick', { entityId: p.id, power: clamp(V / 30, 0, 1) });
    if (b.shot) this.excite(plan.type === 'goal' ? 0.75 : 0.55);
    // smother: an opponent right in front with his arms out
    var P = this.P, o = p.team === 0 ? 15 : 0;
    for (i = o; i < o + 15; i++) {
      var e = P[i], ex = e.x - ox, ez = e.z - oz, ed = hyp(ex, ez);
      if (ed < 1.9 && ed > 0.05 && (ex * ca + ez * sa) / ed > 0.55 && !e.onGround) {
        var pb = (e.action && e.action.name === 'block') ? 0.5 : 0.08;
        if (r() < pb * (plan.type === 'goal' ? 0.6 : 1)) {
          var da = ang + PI + (r() - 0.5) * 2.6, sp = V * (0.2 + r() * 0.2);
          b.x = e.x - ca * 0.35; b.z = e.z - sa * 0.35; b.y = 0.6 + r() * 0.7;
          b.vx = Math.cos(da) * sp; b.vz = Math.sin(da) * sp; b.vy = 1 + r() * 3.5;
          b.kind = 'loose'; b.touched = true; b.shot = false; b.target = -1; b.lastTouchTeam = e.team;
          b.noTakeUntil = this.time + 0.2;
          if (r() < 0.5) this.say('Smothered by ' + e.name + '!');
          this.excite(0.5);
          break;
        }
      }
    }
    this._predict(); this.teamT = 0; this._progress();
    var R = this.R;
    if (R && R.taker === p.id) { this.R = null; st.phase = 'play'; }
  };
  Sim.prototype._startHandpass = function (p, targetId, err) {
    if (!this._canAct(p) || !p.hasBall) return false;
    var m = this.P[targetId];
    p.plan = { target: targetId, err: err || 1, type: 'hand' };
    this.startAction(p, 'handpass', p.foot);
    p.faceOn = true; p.faceX = m.x; p.faceZ = m.z;
    return true;
  };
  Sim.prototype._releaseHand = function (p) {
    var b = this.state.ball, plan = p.plan, st = this.state;
    if (!p.hasBall || !plan) return;
    var m = this.P[plan.target];
    var ox = p.x + Math.cos(p.facing) * 0.45, oz = p.z + Math.sin(p.facing) * 0.45, oy = 1.1;
    var D0 = hyp(m.x - ox, m.z - oz), T = clamp(D0 / 11.5, 0.28, 1.15);
    var ax = m.x + m.vx * T * 0.85, az = m.z + m.vz * T * 0.85;
    var dx = ax - ox, dz = az - oz, D = Math.max(1.5, hyp(dx, dz));
    T = clamp(D / 11.5, 0.28, 1.2);
    var ang = Math.atan2(dz, dx) + this._gauss() * 0.045 * plan.err * (1 + 0.4 * this.wet);
    var hs = D / T * (1 + this._gauss() * 0.04 * plan.err) * 1.03, vy = (1.3 - oy + 0.5 * GRAV * T * T) / T;
    b.mode = 'free'; b.holder = -1; b.x = ox; b.y = oy; b.z = oz;
    b.vx = Math.cos(ang) * hs; b.vz = Math.sin(ang) * hs; b.vy = vy;
    b.wx = 0; b.wy = (this.rng() - 0.5) * 6; b.wz = 0;
    b.kind = 'handpass'; b.kicker = p.id; b.target = plan.target; b.fromX = ox; b.fromZ = oz; b.touched = false; b.shot = false;
    b.lastTouchTeam = p.team; b.relT = this.time; b.noTakeUntil = this.time + 0.05;
    p.hasBall = false; this._clearProt(p); p.plan = null;
    this.stats.teams[p.team].handpasses++;
    this.emit('handpass', { entityId: p.id });
    this._predict(); this.teamT = 0; this._progress();
    var R = this.R;
    if (R && R.taker === p.id) { this.R = null; st.phase = 'play'; }
  };

  /* Contact moment of any action. */
  Sim.prototype._onContact = function (e, name, m) {
    switch (name) {
      case 'kick': this._releaseKick(e); break;
      case 'handpass': this._releaseHand(e); break;
      case 'solo': case 'bounce':
        if (e.hasBall) {
          e.distSince = 0; e.nextSolo = 5.5 + this.rng() * 3;
          var ts = this.stats.teams[e.team];
          if (name === 'bounce') { e.bounces++; ts.bounces++; } else ts.solos++;
          var pf = (1 - e.a.solo) * 0.022 * (1 + 1.2 * this.wet) + (name === 'bounce' ? 0.02 * this.wet : 0);
          if (this.rng() < pf) this._spill(e, 1.5 + this.rng() * 2, e.facing + (this.rng() - 0.5));
        }
        break;
      case 'pickup': case 'catch': this._takeLow(e, name); break;
      case 'mark': case 'spoil': this._aerial(e); break;
      case 'tackle': this._tackleContact(e, m); break;
      case 'dive': this._diveContact(e, m); break;
      case 'throwUp': this._throwRelease(e); break;
      default: break;
    }
  };

  /* ------------------------------------------------------------------ 9a. taking the ball */
  /* Called every step for chasers: start the right take action so that its contact moment meets the ball. */
  Sim.prototype._tryTake = function (p) {
    var b = this.state.ball, now = this.time;
    if (p.action || p.onGround || b.mode !== 'free' || b.toss || b.inNet || b.gone || now < b.noTakeUntil - 0.1) return;
    if (b.kicker === p.id && now - b.relT < 0.6) return;
    var H = p.look.height, o, dx, dz;
    o = this._predAt(now + 0.275);
    if (o.y < 0.5) {
      dx = o.x - (p.x + p.vx * 0.275); dz = o.z - (p.z + p.vz * 0.275);
      if (dx * dx + dz * dz < 0.64) { this.startAction(p, 'pickup', dx * Math.sin(p.facing) - dz * Math.cos(p.facing) > 0 ? -1 : 1); return; }
    }
    o = this._predAt(now + 0.14);
    if (o.y >= 0.4 && o.y < H + 0.2) {
      dx = o.x - (p.x + p.vx * 0.14); dz = o.z - (p.z + p.vz * 0.14);
      if (dx * dx + dz * dz < 0.72) { this.startAction(p, 'catch', 1); p.faceOn = true; p.faceX = b.x; p.faceZ = b.z; return; }
    }
    o = this._predAt(now + 0.475);
    if (o.y >= H - 0.1 && o.y <= H + 0.5 + p.jumpH) {
      dx = o.x - (p.x + p.vx * 0.4); dz = o.z - (p.z + p.vz * 0.4);
      if (dx * dx + dz * dz < 1.1) {
        var nm = 'mark';
        var kt = b.kicker >= 0 ? this.state.entities[b.kicker].team : -1;
        if (b.kind === 'throw') nm = this.rng() < 0.55 ? 'spoil' : 'mark';
        else if (kt >= 0 && kt !== p.team) {
          nm = 'spoil';
          if (b.target >= 0) {
            var rc = this.P[b.target];
            if (hyp(rc.x - o.x, rc.z - o.z) > hyp(p.x - o.x, p.z - o.z) + 0.5 || this.rng() < 0.12) nm = 'mark';
          } else if (this.rng() < 0.5) nm = 'mark';
        }
        var m = this.startAction(p, nm, 1);
        m.jump = clamp(o.y - (H + 0.3), 0.06, p.jumpH);
        p.faceOn = true; p.faceX = b.x; p.faceZ = b.z;
      }
    }
  };
  Sim.prototype._fumble = function (p, keep, kick) {
    var b = this.state.ball, r = this.rng, a = r() * TAU;
    b.vx = b.vx * keep + Math.cos(a) * kick + p.vx * 0.3; b.vz = b.vz * keep + Math.sin(a) * kick + p.vz * 0.3;
    b.vy = Math.abs(b.vy) * 0.2 + r() * 1.5;
    b.wx = b.wy = b.wz = 0;
    b.kind = 'loose'; b.touched = true; b.shot = false; b.target = -1; b.lastTouchTeam = p.team; b.kicker = -1;
    b.noTakeUntil = this.time + 0.25;
    this._predict(); this.teamT = 0;
  };
  Sim.prototype._takeLow = function (p, name) {
    var b = this.state.ball, r = this.rng;
    if (b.mode !== 'free' || b.toss || b.inNet || b.gone || this.time < b.noTakeUntil || this.state.phase !== 'play') return;
    var d = hyp(b.x - p.x, b.z - p.z), H = p.look.height;
    if (name === 'pickup') { if (d > 1.05 || b.y > 0.9) return; }
    else if (d > 1.15 || b.y > H + 0.55) return;
    var od = this._nearOpp(p.team, p.x, p.z);
    var pr;
    if (name === 'pickup') pr = 0.9 - 0.14 * this.wet - (od < 1.3 ? 0.2 : 0) + 0.08 * p.a.solo;
    else pr = 0.93 - 0.12 * this.wet - (od < 1.1 ? 0.12 : 0) + 0.06 * p.a.hands - (b.kind === 'kick' && !b.touched ? 0.05 : 0);
    if (r() < pr) this._give(p, name);
    else this._fumble(p, 0.25, 1 + r() * 2.5);
  };
  /* Joint resolution of an aerial contest at the first contestant's contact moment. */
  Sim.prototype._aerial = function (p) {
    var b = this.state.ball, r = this.rng, P = this.P, now = this.time;
    if (b.mode !== 'free' || b.toss || b.inNet || b.gone || now < b.noTakeUntil || this.state.phase !== 'play') return;
    var H = p.look.height;
    if (hyp(b.x - p.x, b.z - p.z) > 1.3 || b.y > H + 0.65 + p.jumpH) return;
    var cons = [], w = [], tot = 0, i;
    for (i = 0; i < 30; i++) {
      var c = P[i], a = c.action;
      if (!a || (a.name !== 'mark' && a.name !== 'spoil')) continue;
      if (Math.abs(a.t - a.dur * 0.5) > 0.3) continue;
      if (hyp(b.x - c.x, b.z - c.z) > 1.7) continue;
      cons.push(c);
    }
    var contested = false;
    for (i = 0; i < cons.length; i++) if (cons[i].team !== p.team) contested = true;
    if (!contested) {
      var pm = 0.86 + 0.1 * p.a.hands - 0.2 * this.wet;
      if (p.action.name === 'spoil') { this._punch(p); return; }
      if (r() < pm) this._give(p, 'mark'); else this._fumble(p, 0.3, 1 + r() * 2);
      return;
    }
    if (r() < 0.012 * (this.tune.frees || 1) && b.kind !== 'throw') {                       // free for a push in the contest
      var off = cons[(r() * cons.length) | 0], vic = null;
      for (i = 0; i < cons.length; i++) if (cons[i].team !== off.team) vic = cons[i];
      if (vic) { this._fumble(p, 0.2, 1); this._awardFree(vic.team, 'push in the back', vic.id, vic.x, vic.z); return; }
    }
    for (i = 0; i < cons.length; i++) {
      c = cons[i];
      var base = (0.55 + 0.85 * c.a.hands) * (0.8 + 1.8 * (c.look.height - 1.78)) * (0.86 + 0.28 * c.a.str);
      var wi = c.action.name === 'spoil' ? base * 1.5 : base * (0.62 - 0.2 * this.wet);
      w.push(wi); tot += wi;
    }
    var drop = 0.35 * cons.length; tot += drop;
    var x = r() * tot;
    for (i = 0; i < cons.length; i++) {
      x -= w[i];
      if (x <= 0) {
        if (cons[i].action.name === 'spoil') this._punch(cons[i]);
        else { this._give(cons[i], 'mark'); if (b.mode === 'held' && cons[i].prot) this.excite(0.6); }
        return;
      }
    }
    this._fumble(p, 0.3, 1.5 + r() * 2);
  };
  Sim.prototype._punch = function (p) {
    var b = this.state.ball, r = this.rng, dir = this.state.teams[p.team].attackDir;
    var a = (dir > 0 ? 0 : PI) + (r() - 0.5) * 2.4, sp = 5 + r() * 6;
    if (b.kind === 'throw') {                                       // ruck tap toward a team-mate
      var best = null, bd = 1e9, o = p.team * 15;
      for (var i = o; i < o + 15; i++) { var m = this.P[i], d = hyp(m.x - p.x, m.z - p.z); if (m !== p && d > 3 && d < bd && this.ruck.indexOf(m.id) < 0) { bd = d; best = m; } }
      if (best) { a = Math.atan2(best.z - p.z, best.x - p.x) + (r() - 0.5) * 0.7; sp = clamp(bd * 0.9, 4, 9); }
    }
    b.vx = Math.cos(a) * sp; b.vz = Math.sin(a) * sp; b.vy = 1.5 + r() * 3;
    b.wx = b.wy = b.wz = 0;
    b.kind = 'loose'; b.touched = true; b.shot = false; b.target = -1; b.lastTouchTeam = p.team; b.kicker = -1;
    b.noTakeUntil = this.time + 0.25;
    this._predict(); this.teamT = 0;
  };

  /* ------------------------------------------------------------------ 8. AI */
  /* Earliest point on the predicted flight that p can reach. Fills p.ix, p.iz, p.eta. */
  Sim.prototype._eta = function (p) {
    var pr = this.pred, now = this.time, reach = p.look.height + 0.45 + p.jumpH, v = p.vnow, i, d, ta;
    var i0 = Math.max(0, Math.ceil((now - pr.t0) * 10));
    for (i = i0; i < pr.n; i++) {
      if (pr.y[i] > reach) continue;
      ta = pr.t0 + i * 0.1 - now;
      d = hyp(pr.x[i] - p.x, pr.z[i] - p.z);
      if (d <= 0.5 + v * Math.max(0, ta - 0.25) * 0.9) { p.ix = pr.x[i]; p.iz = pr.z[i]; p.eta = ta; return ta; }
    }
    i = pr.n - 1;
    d = hyp(pr.x[i] - p.x, pr.z[i] - p.z);
    p.ix = pr.x[i]; p.iz = pr.z[i]; p.eta = Math.max(0, pr.t0 + i * 0.1 - now) + d / v;
    return p.eta;
  };
  /* If the current flight will reach a goal mouth, remember where and when (for the keeper). */
  Sim.prototype._scanShot = function () {
    var pr = this.pred, i; this.shot = null;
    for (i = 1; i < pr.n; i++) {
      var ax = Math.abs(pr.x[i]);
      if (ax >= HX - 0.9) {
        var a0 = Math.abs(pr.x[i - 1]);
        if (a0 >= HX - 0.9) return;
        var f = (HX - 0.9 - a0) / (ax - a0 || 1e-9);
        var zc = pr.z[i - 1] + (pr.z[i] - pr.z[i - 1]) * f, yc = pr.y[i - 1] + (pr.y[i] - pr.y[i - 1]) * f;
        if (Math.abs(zc) < GW + 1.3 && yc < CB + 0.7) {
          this.shot = { end: sgn(pr.x[i]), tc: pr.t0 + (i - 1 + f) * 0.1, zc: zc, yc: yc };
          var gk = this.P[this.state.teams[0].attackDir === this.shot.end ? 15 : 0]; gk.aiT = Math.min(gk.aiT, 0.12);
        }
        return;
      }
    }
  };
  Sim.prototype._home = function (p) {
    var dir = this.state.teams[p.team].attackDir, bu = this.refX * dir, att = this.ctrl === p.team;
    var u = p.bu + bu * LINE_SHIFT[p.pos] + (att ? 5 : -5);
    u = clamp(u, -59, 59);
    p.hx = u * dir; p.hz = clamp(p.bz * 0.82 + this.refZ * 0.32, -41, 41);
  };
  Sim.prototype._teamThink = function () {
    var st = this.state, b = st.ball, P = this.P, i, p, R = this.R;
    var play = st.phase === 'play';
    if (!play && R) { this.refX = R.fx; this.refZ = R.fz; }
    else { this.refX = clamp(b.x, -HX, HX); this.refZ = clamp(b.z, -HZ, HZ); }
    this.fatigue = ((st.quarter - 1) + st.clock / st.quarterSeconds) / 4;
    for (i = 0; i < 30; i++) { P[i].role = ''; P[i].chase = false; }
    if (!play) return;
    var holder = (b.mode === 'held' && b.holder >= 0 && b.holder < 30) ? P[b.holder] : null;
    var d, j;
    if (holder) {
      this.ctrl = holder.team;
      this.stats.teams[holder.team].possT += 0.2;
      var o = holder.team === 0 ? 15 : 0, fx = holder.x + holder.vx * 0.3, fz = holder.z + holder.vz * 0.3;
      var b1 = null, b2 = null, d1 = 1e9, d2 = 1e9;
      for (i = o; i < o + 15; i++) {
        p = P[i];
        if (p.onGround || (p.action && (p.action.name === 'fall' || p.action.name === 'getup'))) continue;
        d = hyp(p.x - fx, p.z - fz);
        if (p.pos === 'GK' && !(d < 7 && Math.abs(holder.x) > HX - 16)) continue;
        if (d < d1) { b2 = b1; d2 = d1; b1 = p; d1 = d; } else if (d < d2) { b2 = p; d2 = d; }
      }
      if (holder.prot) { if (b1) b1.role = 'onMark'; }
      else { if (b1) b1.role = 'press'; if (b2 && d2 < 12) b2.role = 'cover'; }
      o = holder.team * 15; b1 = b2 = null; d1 = d2 = 1e9;
      for (i = o; i < o + 15; i++) {
        p = P[i];
        if (p === holder || p.pos === 'GK' || p.onGround || p.lead) continue;
        d = hyp(p.x - holder.x, p.z - holder.z);
        if (d < d1) { b2 = b1; d2 = d1; b1 = p; d1 = d; } else if (d < d2) { b2 = p; d2 = d; }
      }
      if (b1 && d1 < 22) b1.role = 'supA';
      if (b2 && d2 < 22) b2.role = 'supB';
    } else if (b.mode === 'free' && !b.toss && !b.gone) {
      if (this.predDirty || this.time - this.pred.t0 > 1.0) { this._predict(); this._scanShot(); }
      if (b.kind === 'throw' && this.time - b.relT < 2.6) {
        for (i = 0; i < this.ruck.length; i++) { p = P[this.ruck[i]]; this._eta(p); p.chase = true; }
        return;
      }
      for (var t = 0; t < 2; t++) {
        var c1 = null, c2 = null, e1 = 1e9, e2 = 1e9;
        for (i = t * 15; i < t * 15 + 15; i++) {
          p = P[i];
          if (p.onGround || (p.action && (p.action.name === 'fall' || p.action.name === 'getup'))) { p.eta = 1e9; continue; }
          d = this._eta(p);
          if (p.pos === 'GK') {
            var own = -st.teams[t].attackDir * HX;
            if (hyp(p.ix - own, p.iz) > 13 || b.shot) continue;
          }
          if (b.kicker === p.id && this.time - b.relT < 0.8) continue;
          if (d < e1) { c2 = c1; e2 = e1; c1 = p; e1 = d; } else if (d < e2) { c2 = p; e2 = d; }
        }
        var kt = b.kicker >= 0 ? st.entities[b.kicker].team : -1;
        if (c1) c1.chase = true;
        if (c2 && !(b.kind === 'handpass' && !b.touched) && (e2 < e1 + 2.5)) c2.chase = true;
        if (b.target >= 0 && kt === t && !b.touched) { var tg = P[b.target]; if (!tg.onGround) tg.chase = true; }
      }
    }
  };

  Sim.prototype._think = function (p) {
    var st = this.state, ph = st.phase;
    p.vnow = p.vtop * (0.8 + 0.2 * p.stam) * (1 - 0.07 * this.wet) * (1 - 0.07 * (this.fatigue || 0) * (1.3 - p.a.stam));
    p.faceOn = !!(p.action && (p.action.name === 'kick' || p.action.name === 'handpass' || p.action.name === 'mark' || p.action.name === 'spoil' || p.action.name === 'catch'));
    p.capV = 99; p.hold = 0.9;
    if (ph === 'break' || ph === 'full') { this._thinkIdle(p); return; }
    if (p.hasBall) { this._thinkCarrier(p); this._legalTarget(p, true); return; }
    if (p.celebT > this.time) { this._thinkCeleb(p); return; }
    if (p.pos === 'GK' && !p.chase && !(this.R && this.R.taker === p.id && ph !== 'play')) { this._thinkKeeper(p); this._legalTarget(p, true); return; }
    if (ph !== 'play') this._thinkSet(p); else this._thinkField(p);
    this._standoff(p);
    this._legalTarget(p, true);
  };
  function pickSpd(d) { return d > 14 ? 0.78 : d > 5 ? 0.6 : 0.42; }
  Sim.prototype._thinkIdle = function (p) {
    p.tx = p.idleX; p.tz = p.idleZ; p.hold = 1.2;
    var d = hyp(p.tx - p.x, p.tz - p.z);
    p.spd = d > 30 ? 0.4 : 0.26;
    this._legalTarget(p, false);
  };
  Sim.prototype._thinkCeleb = function (p) {
    var c = this.state.entities[p.celebTo];
    if (c && c !== p) { var d = hyp(c.x - p.x, c.z - p.z); p.tx = c.x + (p.x - c.x) / (d || 1) * 1.1; p.tz = c.z + (p.z - c.z) / (d || 1) * 1.1; p.spd = 0.7; p.hold = 0.5; }
    else { p.tx = p.x; p.tz = p.z; }
    this._legalTarget(p, true);
  };
  /* dead ball / pre: take up positions for the restart */
  Sim.prototype._thinkSet = function (p) {
    var R = this.R, d;
    if (R) {
      if (R.taker === p.id) {
        p.tx = R.x; p.tz = R.z; p.hold = 0.3; d = hyp(p.tx - p.x, p.tz - p.z); p.spd = d > 6 ? 0.85 : 0.55;
        return;
      }
      var k = this.ruck.indexOf(p.id);
      if (R.type === 'throwUp' && k >= 0) {
        var dir = this.state.teams[p.team].attackDir;
        p.tx = R.x - dir * 2.3; p.tz = R.z + (k % 2 ? 1.3 : -1.3); p.hold = 0.3;
        d = hyp(p.tx - p.x, p.tz - p.z); p.spd = d > 8 ? 0.8 : 0.5;
        p.faceOn = d < 1; p.faceX = R.x; p.faceZ = R.z;
        return;
      }
    }
    if (this.ctrl !== p.team && p.markId >= 0 && (p.pos === 'FB' || p.pos === 'HB' || p.pos === 'MF')) {
      this._manMark(p, 0.75);
      // do not chase a marker's man across the whole field while play is stopped
      this._home(p);
      if (hyp(p.tx - p.hx, p.tz - p.hz) > 16) { p.tx = p.hx; p.tz = p.hz; }
      d = hyp(p.tx - p.x, p.tz - p.z); p.spd = Math.min(p.spd, pickSpd(d)); p.hold = 1.2;
      return;
    }
    this._home(p);
    p.tx = p.hx; p.tz = p.hz; p.hold = 1.6;
    d = hyp(p.tx - p.x, p.tz - p.z); p.spd = pickSpd(d);
  };
  Sim.prototype._manMark = function (p, spd) {
    var o = this.P[p.markId], dir = this.state.teams[p.team].attackDir;
    var gx = -dir * HX - o.x, gz = -o.z, l = hyp(gx, gz) || 1;
    var gap = p.pos === 'FB' ? 0.9 : p.pos === 'HB' ? 1.2 : 1.9;
    var b = this.state.ball;
    var bx = b.x - o.x, bz = b.z - o.z, bl = hyp(bx, bz) || 1;
    p.tx = o.x + gx / l * gap + bx / bl * 0.5; p.tz = o.z + gz / l * gap + bz / bl * 0.5;
    var d = hyp(p.tx - p.x, p.tz - p.z);
    p.spd = d > 3 ? spd : 0.6; p.hold = 0.6;
  };
  Sim.prototype._thinkField = function (p) {
    var st = this.state, b = st.ball, r = this.rng, now = this.time, dir = st.teams[p.team].attackDir, d;
    var holder = (b.mode === 'held' && b.holder >= 0 && b.holder < 30) ? this.P[b.holder] : null;
    if (p.chase) {
      p.tx = p.ix; p.tz = p.iz; p.spd = 1; p.hold = 0.15;
      return;
    }
    var att = this.ctrl === p.team;
    if (holder && p.role) {
      var gx = -dir * HX - holder.x, gz = -holder.z, gl = hyp(gx, gz) || 1;
      d = hyp(holder.x - p.x, holder.z - p.z);
      switch (p.role) {
        case 'press':
          p.tx = holder.x + holder.vx * 0.25; p.tz = holder.z + holder.vz * 0.25; p.spd = 1; p.hold = 0.1;
          if (p.cool <= 0 && !p.action && !p.onGround && !holder.prot && holder.pos !== undefined) {
            var ha = holder.action ? holder.action.name : '';
            if (ha === 'kick' && d < 2.4 && !holder.act.done) { this.startAction(p, 'block', 1); p.cool = 1.0; }
            else if (d < 1.3 && ha !== 'fall' && ha !== 'tackled' && now - holder.gotT > 0.25) {
              var cr = Math.cos(p.facing) * (holder.z - p.z) - Math.sin(p.facing) * (holder.x - p.x);
              this.startAction(p, 'tackle', cr > 0 ? 1 : -1); p.cool = 1.7;
            }
          }
          return;
        case 'cover':
          p.tx = holder.x + gx / gl * 4 + holder.vx * 0.4; p.tz = holder.z + gz / gl * 4 + holder.vz * 0.4; p.spd = 0.92; p.hold = 0.4;
          return;
        case 'onMark':
          p.tx = holder.x + gx / gl * 5.8; p.tz = holder.z + gz / gl * 5.8; p.spd = 0.6; p.hold = 0.4;
          p.faceOn = d < 8; p.faceX = holder.x; p.faceZ = holder.z;
          return;
        case 'supA': case 'supB':
          var sdz = p.role === 'supA' ? 1 : -1;
          if (Math.abs(holder.z + sdz * 7) > HZ - 3) sdz = -sdz;
          p.tx = holder.x + dir * 3.5 + holder.vx * 0.5; p.tz = holder.z + sdz * 7 + holder.vz * 0.5; p.spd = 0.96; p.hold = 0.5;
          return;
      }
    }
    if (att) {
      if (p.pos === 'HF' || p.pos === 'FF') {
        if (p.lead && now < p.lead.until) { p.tx = p.lead.x; p.tz = p.lead.z; p.spd = 1; p.hold = 0.4; return; }
        if (p.lead) { p.lead = null; p.leadRest = now + 0.8 + r() * 2.4; }
        if (holder && now > p.leadRest) {
          d = hyp(holder.x - p.x, holder.z - p.z);
          if (d > 14 && d < 60 && r() < 0.3) {
            var ang = Math.atan2(holder.z - p.z, holder.x - p.x) + (r() - 0.5) * 1.8;
            if (p.pos === 'FF' && r() < 0.4) ang = Math.atan2(-p.z * 0.6 + (r() - 0.5) * 8, dir * 6);
            var L = 8 + r() * 9, lx = p.x + Math.cos(ang) * L, lz = p.z + Math.sin(ang) * L;
            lx = clamp(lx, -HX + 12, HX - 12); lz = clamp(lz, -HZ + 5, HZ - 5);
            p.lead = { x: lx, z: lz, until: now + L / (p.vnow * 0.85) + 0.35 };
            p.tx = lx; p.tz = lz; p.spd = 1; p.hold = 0.4;
            return;
          }
        }
      }
      this._home(p);
      if (p.pos === 'MF') { p.hx = clamp(b.x - dir * (3 + p.slot % 2 * 7), -HX + 8, HX - 8); p.hz = clamp(b.z * 0.6 + p.bz * 1.2, -40, 40); }
      p.tx = p.hx; p.tz = p.hz; p.hold = 1.8;
      d = hyp(p.tx - p.x, p.tz - p.z); p.spd = d > 12 ? 0.9 : d > 4 ? 0.65 : 0.45;
      return;
    }
    // defending
    if (p.markId >= 0 && (p.pos === 'FB' || p.pos === 'HB' || p.pos === 'MF')) { this._manMark(p, 0.97); return; }
    this._home(p);
    p.tx = p.hx; p.tz = p.hz; p.hold = 1.8;
    d = hyp(p.tx - p.x, p.tz - p.z); p.spd = d > 12 ? 0.9 : d > 4 ? 0.65 : 0.45;
  };
  /* Opponents keep clear of a protected kicker / a restart spot; everyone but the ruck keeps clear of a throw-up. */
  Sim.prototype._standoff = function (p) {
    var R = this.R, cx, cz, rad = 0, E = this.state.entities;
    if (this.prot >= 0 && E[this.prot].team !== p.team) { cx = E[this.prot].x; cz = E[this.prot].z; rad = 5.6; }
    else if (R && this.state.phase !== 'play') {
      if (R.type === 'throwUp') { if (this.ruck.indexOf(p.id) < 0) { cx = R.x; cz = R.z; rad = 9; } }
      else if (R.team !== p.team) { cx = R.x; cz = R.z; rad = R.type === 'kickOut' ? 14 : 6; }
      else if (R.taker !== p.id) { cx = R.x; cz = R.z; rad = 3.5; }
    }
    if (rad <= 0) return;
    var dx = p.tx - cx, dz = p.tz - cz, d = hyp(dx, dz);
    if (d < rad) {
      if (d < 0.1) { dx = p.x - cx; dz = p.z - cz; d = hyp(dx, dz); if (d < 0.1) { dx = -this.state.teams[p.team].attackDir; dz = 0; d = 1; } }
      p.tx = cx + dx / d * rad; p.tz = cz + dz / d * rad;
    }
  };

  /* ---- carrier ---- */
  Sim.prototype._bestKick = function (p, loose) {
    var P = this.P, o = p.team * 15, dir = this.state.teams[p.team].attackDir, r = this.rng, best = null, bv = -1e9;
    var maxR = 27 + 15 * p.a.pow, gx = dir * HX;
    for (var i = o; i < o + 15; i++) {
      var m = P[i];
      if (m === p || m.pos === 'GK' || m.onGround) continue;
      var D0 = hyp(m.x - p.x, m.z - p.z);
      if (D0 < 14 || D0 > maxR) continue;
      var tf = D0 / 19 + 0.35;
      var lx = clamp(m.x + m.vx * tf * 0.8, -HX + 10, HX - 10), lz = clamp(m.z + m.vz * tf * 0.8, -HZ + 3, HZ - 3);
      var prog = (lx - p.x) * dir;
      if (prog < (loose ? -6 : 4)) continue;
      var open = this._nearOpp(p.team, lx, lz), dG = hyp(gx - lx, lz);
      var val = Math.min(prog, 30) * 0.45 + Math.min(open, 7) * 2.0 + (dG < 42 ? 4 : 0) + (m.lead ? 4 : 0) - (open < 1.5 ? 7 : 0) + r() * 5 - Math.abs(lz) * 0.04;
      if (val > bv) { bv = val; best = { id: m.id, x: lx, z: lz, val: val, D: hyp(lx - p.x, lz - p.z) }; }
    }
    return best;
  };
  Sim.prototype._bestHand = function (p, loose) {
    var P = this.P, o = p.team * 15, dir = this.state.teams[p.team].attackDir, r = this.rng, best = null, bv = -1e9;
    for (var i = o; i < o + 15; i++) {
      var m = P[i];
      if (m === p || m.pos === 'GK' || m.onGround || m.action) continue;
      var D0 = hyp(m.x - p.x, m.z - p.z);
      if (D0 < 2.5 || D0 > 13) continue;
      var prog = (m.x - p.x) * dir;
      if (!loose && prog < -3) continue;
      var open = this._nearOpp(p.team, m.x, m.z);
      if (open < 1.6) continue;
      if (this._nearOpp(p.team, (m.x + p.x) / 2, (m.z + p.z) / 2) < 1.0 && D0 > 4) continue;
      var val = prog * 0.7 + Math.min(open, 6) * 1.4 + r() * 3 + (loose ? 3 : 0);
      if (val > bv) { bv = val; best = { id: m.id, val: val }; }
    }
    return best;
  };
  Sim.prototype._passPlan = function (k, err) {
    return { tx: k.x, tz: k.z, ty: 1.4, th: clamp(0.3 + k.D * 0.0075, 0.32, 0.7), type: 'pass', target: k.id, err: err || 1 };
  };
  Sim.prototype._bombPlan = function (p, err) {
    var dir = this.state.teams[p.team].attackDir, r = this.rng, P = this.P, o = p.team * 15;
    var L = 32 + 12 * p.a.pow;
    var tx = p.x + dir * L, tz = p.z * 0.55 + (r() - 0.5) * 12;
    if (tx * dir > HX - 11) tx = dir * (HX - 11);
    if ((tx - p.x) * dir < 12) { tx = p.x + dir * 12; tz = p.z * 0.3; }
    tx = clamp(tx, -HX + 4, HX - 4); tz = clamp(tz, -HZ + 6, HZ - 6);
    var best = -1, bd = 1e9;
    for (var i = o; i < o + 15; i++) { var m = P[i]; if (m === p || m.pos === 'GK') continue; var d = hyp(m.x - tx, m.z - tz); if (d < bd) { bd = d; best = i; } }
    if (best >= 0 && bd < 14) { tx = (tx + P[best].x) / 2; tz = (tz + P[best].z) / 2; }
    return { tx: tx, tz: tz, ty: 1.4, th: 0.74, type: 'bomb', target: best, err: err || 1.2 };
  };
  Sim.prototype._shotPlan = function (p, set) {
    var dir = this.state.teams[p.team].attackDir, gx = dir * HX, dGoal = hyp(gx - p.x, p.z), r = this.rng;
    var phi = Math.atan2(Math.abs(p.z), Math.max(0.5, HX - p.x * dir));
    return { tx: gx, tz: (r() - 0.5) * 1.2, ty: 5.2 + dGoal * 0.07, th: clamp(0.5 + dGoal * 0.0045, 0.5, 0.72), type: 'shot', target: -1,
      err: (set ? 0.8 : 1.0) * (1 + phi * 0.7) * (this.tune.shotErr || 2.75) };
  };
  Sim.prototype._maybeShoot = function (p, dGoal, od, carryT, set) {
    var dir = this.state.teams[p.team].attackDir, gx = dir * HX, r = this.rng, T = this.tune;
    var range = 27 + 12 * p.a.pow, ux = HX - p.x * dir;
    if (ux < 1.5 || dGoal > range) return false;
    var phi = Math.atan2(Math.abs(p.z), ux);
    if (phi > 1.08) return false;
    if (dGoal < 22 && phi < 0.95) {
      var P = this.P, o = p.team === 0 ? 15 : 0, nB = 0, lx = (gx - p.x) / dGoal, lz = -p.z / dGoal, gk = P[o];
      for (var i = o + 1; i < o + 15; i++) {
        var q = P[i], along = (q.x - p.x) * lx + (q.z - p.z) * lz;
        if (along > 0.5 && along < dGoal && Math.abs(-(q.x - p.x) * lz + (q.z - p.z) * lx) < 2.5) nB++;
      }
      if (p.goalDec === 0) {                                     // one decision per possession: go for goal or take the points
        var pg = (dGoal < 9 ? 0.7 : nB === 0 ? 0.45 : nB === 1 ? 0.16 : 0.03) * (T.goalTry === undefined ? 0.58 : T.goalTry);
        if (set) pg *= 0.5;
        p.goalDec = r() < pg ? 1 : -1;
      }
      if (p.goalDec === 1) {
        var zt = (gk.z > 0 ? -1 : 1) * (1.2 + r() * 1.4);
        if (r() < 0.25) zt = -zt;
        return this._startKick(p, { tx: gx + dir * 0.6, tz: zt, ty: 0.5 + r() * 1.1, th: 0.1 + r() * 0.08, type: 'goal', target: -1, err: 1.5 });
      }
    }
    var ps = od > 3 ? 0.16 : 0.09;                                 // per think (0.1 s) while running
    if (dGoal < 30) ps *= 2;
    if (dGoal < 22) ps *= 2;
    if (carryT < 0.8) ps *= 0.3;
    if (dGoal > range - 7) ps *= 0.35;
    if (phi > 0.85) ps *= 0.4;
    if (set) ps = phi > 0.85 ? 0.6 : 1;
    if (r() < ps * (T.shoot || 1)) return this._startKick(p, this._shotPlan(p, set));
    return false;
  };
  Sim.prototype._gkKick = function (p) {
    var P = this.P, o = p.team * 15, dir = this.state.teams[p.team].attackDir, r = this.rng, best = null, bv = -1e9;
    var maxR = 31 + 25 * p.a.pow;
    for (var i = o + 1; i < o + 15; i++) {
      var m = P[i], D0 = hyp(m.x - p.x, m.z - p.z);
      if (m.onGround || D0 < 34 || D0 > maxR || (m.x - p.x) * dir < 28) continue;
      var open = this._nearOpp(p.team, m.x, m.z);
      var val = Math.min(open, 6) * 2 + (m.x - p.x) * dir * 0.3 + r() * 6 + (m.pos === 'MF' ? 2 : 0);
      if (val > bv) { bv = val; best = { id: m.id, x: m.x, z: m.z, val: val, D: D0 }; }
    }
    if (best) return this._startKick(p, this._passPlan(best, 1));
    var bp = this._bombPlan(p, 1);
    bp.tx = clamp(p.x + dir * (40 + 12 * p.a.pow), -HX + 4, HX - 4); bp.tz = (r() < 0.5 ? -1 : 1) * (6 + r() * 14); bp.th = 0.68;
    return this._startKick(p, bp);
  };
  /* Disposal from a set position (mark, free kick, kick-out). */
  Sim.prototype._setDisposal = function (p) {
    if (p.action) return;
    var dir = this.state.teams[p.team].attackDir, dGoal = hyp(dir * HX - p.x, p.z);
    if (p.pos === 'GK') { this._gkKick(p); return; }
    if (this._maybeShoot(p, dGoal, 9, 9, true)) return;
    var k = this._bestKick(p, false);
    if (k) { this._startKick(p, this._passPlan(k, 0.85)); return; }
    var h = this.hp[p.team] < 6 ? this._bestHand(p, false) : null;
    if (h) { this._startHandpass(p, h.id, 1); return; }
    k = this._bestKick(p, true);
    if (k) { this._startKick(p, this._passPlan(k, 0.9)); return; }
    this._startKick(p, this._bombPlan(p, 1));
  };
  Sim.prototype._thinkCarrier = function (p) {
    var st = this.state, ph = st.phase, r = this.rng, now = this.time, dir = st.teams[p.team].attackDir;
    var gx = dir * HX, dGoal = hyp(gx - p.x, p.z), R = this.R, k, h;
    p.hold = 0.2; p.spd = 1;
    if (p.action) return;
    if (ph !== 'play') {
      p.tx = p.x; p.tz = p.z; p.spd = 0.4;
      if (R && R.taker === p.id && R.stage === 2) {
        p.tx = R.x; p.tz = R.z; p.hold = 0.8;
        p.faceOn = true; p.faceX = p.pos === 'GK' ? p.x + dir * 30 : gx; p.faceZ = p.pos === 'GK' ? 0 : 0;
        if (now >= p.setUntil) this._setDisposal(p);
      }
      return;
    }
    if (p.pos === 'GK') {
      p.tx = p.x + dir * 4; p.tz = p.z; p.spd = 0.5;
      if (now - p.gotT > 0.9 && !p.onGround) this._gkKick(p);
      return;
    }
    if (p.prot) {
      p.tx = p.x; p.tz = p.z; p.spd = 0.3; p.hold = 1.5;
      p.faceOn = true; p.faceX = gx; p.faceZ = 0;
      if (now >= p.setUntil) this._setDisposal(p);
      if (now - p.gotT > 7) this._clearProt(p);
      return;
    }
    var od = this._nearOpp(p.team, p.x + p.vx * 0.2, p.z + p.vz * 0.2), opp = this._no;
    var carryT = now - p.gotT, mustKick = this.hp[p.team] >= 6, T = this.tune;
    if (carryT > 0.3 && this._maybeShoot(p, dGoal, od, carryT, false)) return;
    if (od < 2.4 && carryT > 0.35 && r() < (T.react || 0.3)) {
      if (!mustKick && r() < 0.85) { h = this._bestHand(p, true); if (h) { this._startHandpass(p, h.id, 1.2); return; } }
      k = this._bestKick(p, true);
      if (k && r() < 0.7) { this._startKick(p, this._passPlan(k, 1.35)); return; }
      if (r() < 0.35) { this._startKick(p, this._bombPlan(p, 1.5)); return; }
    }
    if (p.distSince >= p.nextSolo && (od > 1.7 || p.distSince > 8.8)) {
      var bn = p.bounces < 2 && r() < (0.85 - 0.8 * p.a.solo) * (1 - 0.6 * this.wet);
      this.startAction(p, bn ? 'bounce' : 'solo', p.foot);
      return;
    }
    if (carryT > 0.8 && r() < (T.passRate || 0.08)) {
      k = this._bestKick(p, false);
      if (k && k.val > (T.passThr || 19) - carryT * 2.5) { this._startKick(p, this._passPlan(k, 1)); return; }
      if (!mustKick && r() < 0.75) { h = this._bestHand(p, false); if (h && h.val > 6.5) { this._startHandpass(p, h.id, 1); return; } }
    }
    if (carryT > p.maxCarry) {
      k = this._bestKick(p, true);
      if (k) this._startKick(p, this._passPlan(k, 1.1)); else this._startKick(p, this._bombPlan(p, 1.2));
      return;
    }
    // run with it: toward goal, bending away from the nearest opponent and the boundary lines
    var ax = gx - p.x, az = p.z * 0.45 - p.z, al = hyp(ax, az) || 1;
    ax /= al; az /= al;
    if (opp && od < 7) { var w = (7 - od) / 7 * 1.3, ox = p.x - opp.x, oz = p.z - opp.z, ol = hyp(ox, oz) || 1; ax += ox / ol * w; az += oz / ol * w; al = hyp(ax, az) || 1; ax /= al; az /= al; }
    p.tx = clamp(p.x + ax * 10, -HX + 2.5, HX - 2.5); p.tz = clamp(p.z + az * 10, -HZ + 2.5, HZ - 2.5);
  };

  /* ---- goalkeeper ---- */
  Sim.prototype._thinkKeeper = function (p) {
    var st = this.state, b = st.ball, now = this.time, dir = st.teams[p.team].attackDir, s = -dir, gx = s * HX;
    var sh = this.shot;
    p.hold = 0.35;
    if (st.phase === 'play' && sh && sh.end === s && b.mode === 'free' && !b.touched && !p.action && !p.onGround && sh.tc > now) {
      var ta = sh.tc - now, dz = sh.zc - p.z, adz = Math.abs(dz);
      if (now - b.relT > 0.12) {
        if (ta <= 0.42 || (adz > 2.0 && ta < 0.62)) {
          if (adz < 0.75 && sh.yc < 2.2) { p.chase = true; this._eta(p); p.tx = p.ix; p.tz = p.iz; p.spd = 1; p.hold = 0.1; return; }
          if (ta > 0.06) {
            var hgt = clamp(sh.yc / 2.3, 0, 1), f = p.facing;
            var m = this.startAction(p, 'dive', Math.cos(f) * dz > 0 ? 1 : -1, hgt);
            m.c = clamp(ta / 0.9, 0.12, 0.6);
            m.data = { vx: 0, vz: sgn(dz) * clamp(adz / Math.max(ta, 0.22), 0, 7.5), dz0: adz, ta: ta };
            m.jump = 0.3 * hgt;
            return;
          }
        }
        p.tx = gx - s * 1.1; p.tz = clamp(sh.zc, -2.8, 2.8); p.spd = 1; p.hold = 0.08;
        return;
      }
    }
    var bx = this.refX, bz = this.refZ;
    if (st.phase === 'play') { bx = b.x; bz = b.z; }
    var dB = hyp(bx - gx, bz) || 1, out = clamp(dB * 0.08, 1.3, 6);
    p.tx = gx + (bx - gx) / dB * out; p.tz = clamp(bz / dB * out * 1.6, -2.9, 2.9);
    if (p.tx * s > HX - 0.9) p.tx = s * (HX - 0.9);
    p.spd = 0.6;
    p.faceOn = true; p.faceX = bx; p.faceZ = bz;
  };
  Sim.prototype._diveContact = function (p, m) {
    var b = this.state.ball, r = this.rng, s = -this.state.teams[p.team].attackDir;
    if (b.mode !== 'free' || b.inNet || b.gone || this.state.phase !== 'play') return;
    var d = hyp(b.x - p.x, b.z - p.z);
    if (d > 1.3 || b.y > 2.8) return;
    var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    var ps = (0.58 + 0.42 * p.a.hands) * clamp(1.3 - m.data.dz0 / 3.8, 0.15, 1) * (sp > 24 ? 0.85 : 1) * (this.tune.save || 1);
    if (r() >= ps) return;
    this.stats.teams[p.team].saves++;
    this.emit('save', { entityId: p.id });
    this.excite(0.85);
    this.say(r() < 0.5 ? 'What a save by ' + p.name + '!' : p.name + ' gets down and keeps it out!');
    var o = r();
    if (o < 0.3) { this._give(p, 'catch'); return; }
    var zs = b.z >= p.z ? 1 : -1;
    if (o < 0.75) { b.vx = -s * (0.5 + r() * 2.5); b.vz = zs * (5 + r() * 4); b.vy = 2 + r() * 2.5; }
    else { b.vx = -s * (3 + r() * 4); b.vz = (r() - 0.5) * 8; b.vy = 2 + r() * 2; }
    b.wx = b.wy = b.wz = 0;
    b.kind = 'loose'; b.touched = true; b.shot = false; b.target = -1; b.lastTouchTeam = p.team; b.kicker = -1;
    b.noTakeUntil = this.time + 0.25;
    this._predict(); this.shot = null; this.teamT = 0;
  };

  /* ------------------------------------------------------------------ 9b. tackles */
  Sim.prototype._tackleContact = function (p) {
    var st = this.state, b = st.ball, r = this.rng, T = this.tune, self = this;
    if (st.phase !== 'play' || b.mode !== 'held' || b.holder < 0 || b.holder >= 30) return;
    var c = this.P[b.holder];
    if (c.team === p.team || c.prot) return;
    var d = hyp(c.x - p.x, c.z - p.z);
    if (d > 1.75) { if (r() < 0.2) this._knockDown(p); return; }
    var ca = c.action ? c.action.name : '';
    if (ca === 'kick' || ca === 'handpass') {
      if (!c.act.done && c.plan && r() < 0.35) c.plan.err = (c.plan.err || 1) * 2.0;
      return;
    }
    if (r() < 0.025 * (T.frees || 1)) { this._awardFree(c.team, 'high tackle', c.id, c.x, c.z); return; }
    var stick = clamp(0.5 + 0.45 * (p.a.tackle - 0.6) - 0.3 * (c.a.str - 0.6) - 0.25 * (c.a.solo - 0.6), 0.2, 0.85) * (T.tackle || 1);
    if (r() >= stick) { if (r() < 0.4) this._knockDown(p); return; }
    this.stats.teams[p.team].tackles++;
    this.emit('tackle', { entityId: c.id, by: p.id });
    var busy = !!c.action, o = r(), dir = st.teams[c.team].attackDir;
    if (!busy && o < 0.40) {
      var h = this.hp[c.team] < 6 ? this._bestHand(c, true) : null;
      if (h) { this._startHandpass(c, h.id, 1.8); return; }
      o = 0.5;
    }
    if (!busy && o < 0.58) {
      this._startKick(c, { tx: clamp(c.x + dir * 24, -HX + 4, HX - 4), tz: clamp(c.z + (r() - 0.5) * 16, -HZ + 4, HZ - 4), ty: 1.2, th: 0.6, type: 'clear', target: -1, err: 2.3 });
      return;
    }
    this.startAction(c, 'tackled', p.action ? p.action.side : 1);
    c.y = 0;
    if (o < 0.8) { this._spill(c, 1 + r() * 2); return; }
    this.later(0.45, function () {
      if (st.phase === 'play' && c.hasBall) {
        self._awardFree(p.team, 'holding the ball', p.id, c.x, c.z);
        if (r() < 0.25) self.say('Caught holding the ball by ' + p.name + '.');
      }
    });
  };

  /* ------------------------------------------------------------------ 10. rules: scores, out of play, frees */
  var ORD = ['first', 'second', 'third', 'fourth'];
  Sim.prototype._scoreLine = function () {
    var t = this.state.teams;
    return t[0].name + ' ' + t[0].score.total + ', ' + t[1].name + ' ' + t[1].score.total;
  };
  Sim.prototype._stopPlay = function () {
    var P = this.P, i;
    this.prot = -1;
    for (i = 0; i < 30; i++) { var p = P[i]; p.chase = false; p.role = ''; p.prot = false; p.setKick = false; p.lead = null; p.aiT = Math.min(p.aiT, 0.1 + (i % 6) * 0.03); }
    this.hp[0] = this.hp[1] = 0; this.shot = null;
    this._progress(); this.teamT = 0;
  };
  Sim.prototype._goalUmps = function (end, which, name, param) {
    var U = this.U, a = end < 0 ? 2 : 4;
    for (var k = 0; k < 2; k++) {
      if (which !== 2 && which !== k) continue;
      var u = U[a + k];
      this.startAction(u, name, 1, param);
    }
  };
  Sim.prototype._onScore = function (end, kind, zc) {
    var st = this.state, b = st.ball, r = this.rng, P = this.P, i;
    var team = st.teams[0].attackDir === end ? 0 : 1, def = 1 - team, tm = st.teams[team];
    var sc = tm.score;
    sc[kind + 's']++; sc.total += SCORE[kind];
    var scorer = (b.kicker >= 0 && st.entities[b.kicker].team === team) ? st.entities[b.kicker] : null;
    var name = scorer ? scorer.name : 'Rushed';
    this.emit('score', { team: team, kind: kind, points: SCORE[kind], entityId: scorer ? scorer.id : -1, name: name, end: end });
    if (kind === 'goal') {
      this.excite(1);
      this.say(scorer ? 'GOAL! ' + name + ' finds the net for ' + tm.name + '! Six points.' : 'GOAL for ' + tm.name + '! It ends up in the net.');
    } else if (kind === 'over') {
      this.excite(0.7);
      var d = scorer ? Math.round(hyp(b.fromX - end * HX, b.fromZ)) : 0;
      this.say(scorer ? (r() < 0.5 ? name + ' splits the posts from ' + d + ' metres. Over, three points.' : 'Over! ' + name + ' adds three for ' + tm.name + '.') : 'It carries over the bar. Three points to ' + tm.name + '.');
    } else {
      this.excite(0.35);
      if (r() < 0.6) this.say(scorer ? 'Behind. ' + name + ' drags it wide of the main post, one point.' : 'Rushed through for a behind.');
    }
    this._goalUmps(end, kind === 'behind' ? (zc < 0 ? 0 : 1) : 2, 'flag', kind);
    this._stopPlay();
    if (scorer && kind !== 'behind' && this._canAct(scorer) && (kind === 'goal' || r() < 0.45)) {
      this.startAction(scorer, 'celebrate', 1, 0, kind === 'goal' ? 2.6 : 1.5);
      var n = 0;
      for (i = team * 15 + 1; i < team * 15 + 15 && n < (kind === 'goal' ? 3 : 1); i++) {
        var m = P[i];
        if (m !== scorer && hyp(m.x - scorer.x, m.z - scorer.z) < 22 && !m.onGround) { m.celebT = this.time + (kind === 'goal' ? 3.2 : 1.6); m.celebTo = scorer.id; n++; }
      }
    } else if (scorer && kind === 'behind' && this._canAct(scorer) && r() < 0.3) this.startAction(scorer, 'dejected', 1, 0, 1.3);
    if (kind === 'goal') { var gk = P[def * 15]; if (this._canAct(gk)) this.startAction(gk, 'dejected', 1, 0, 2.0); }
    this._startKickOut(def, kind === 'goal' ? 14 : kind === 'over' ? 10 : 8, 'score');
  };
  Sim.prototype._startKickOut = function (def, delay, reason) {
    var st = this.state, r = this.rng, dir = st.teams[def].attackDir, gk = this.P[def * 15];
    var x = -dir * HX + dir * (8 + r() * 3), z = (r() - 0.5) * 7;
    st.phase = 'dead'; this.ctrl = def;
    this.R = { type: 'kickOut', team: def, taker: gk.id, x: x, z: z, fx: x + dir * 34, fz: 0, delay: delay, pause: 2.2 + r() * 2.2, stage: 0, t: 0, hold: 0, reason: reason, ump: -1 };
  };
  Sim.prototype._umpSignal = function (team) {
    var U = this.U, b = this.state.ball, self = this, st = this.state;
    var u = hyp(U[0].x - b.x, U[0].z - b.z) < hyp(U[1].x - b.x, U[1].z - b.z) ? U[0] : U[1];
    if (u.action || u.hasBall) u = u === U[0] ? U[1] : U[0];
    if (u.action || u.hasBall) return;
    this.startAction(u, 'whistle', 1);
    if (team >= 0) this.later(0.75, function () { if (!u.action && !u.hasBall) self.startAction(u, 'pointFree', 1, st.teams[team].attackDir > 0 ? 0 : PI); });
  };
  Sim.prototype._nearestPlayer = function (team, x, z, allowGK) {
    var P = this.P, best = null, bd = 1e9;
    for (var i = team * 15; i < team * 15 + 15; i++) {
      var p = P[i];
      if (p.onGround || (p.action && (p.action.name === 'fall' || p.action.name === 'getup'))) continue;
      if (p.pos === 'GK' && !allowGK) continue;
      var d = hyp(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best || P[team * 15 + 7];
  };
  Sim.prototype._awardFree = function (team, reason, takerId, x, z) {
    var st = this.state, r = this.rng;
    if (st.phase !== 'play') return;
    this.stats.teams[team].frees++;
    this.emit('whistle', { reason: reason });
    this.emit('free', { team: team, reason: reason });
    this._umpSignal(team);
    x = clamp(x, -HX + 1.5, HX - 1.5); z = clamp(z, -HZ + 1.3, HZ - 1.3);
    var n = this._n, bd = IR.boundaryDist(this.bd, x, z, n);
    if (bd > -2) { x -= n.nx * (bd + 2); z -= n.nz * (bd + 2); }
    var own = -st.teams[team].attackDir * HX;
    var tk = takerId >= 0 ? this.P[takerId] : null;
    if (!tk || tk.onGround || (tk.action && tk.action.name === 'fall')) tk = this._nearestPlayer(team, x, z, Math.abs(x - own) < 20);
    this._stopPlay();
    st.phase = 'dead'; this.ctrl = team;
    this.R = { type: 'free', team: team, taker: tk.id, x: x, z: z, fx: x, fz: z, delay: 1.0, pause: 2.2 + r() * 2.2, stage: 0, t: 0, hold: 0, reason: reason, ump: -1 };
  };
  /* Ball out of play. Returns true (play has stopped). */
  Sim.prototype._sideOut = function (x, z) {
    var st = this.state, b = st.ball;
    var team = b.lastTouchTeam >= 0 ? 1 - b.lastTouchTeam : 1 - this.ctrl;
    this.emit('out', { team: team });
    var side = z < 0 ? 0 : 1, lu = this.U[6 + side];
    if (!lu.action) this.startAction(lu, 'pointFree', 1, st.teams[team].attackDir > 0 ? 0 : PI);
    this._awardFree(team, 'sideline', -1, clamp(x, -HX + 3, HX - 3), (z < 0 ? -1 : 1) * (HZ - 1.3));
    return true;
  };
  Sim.prototype._endOut = function (end, z) {
    var st = this.state, b = st.ball, r = this.rng;
    var att = st.teams[0].attackDir === end ? 0 : 1, def = 1 - att;
    if (b.lastTouchTeam === def) {
      this.emit('out', { team: att });
      this._awardFree(att, 'forty-five', -1, end * (HX - 45), clamp(z, -30, 30));
      return true;
    }
    this.emit('out', { team: def });
    this._goalUmps(end, z < 0 ? 0 : 1, 'wide', 0);
    if (b.shot && r() < 0.6) this.say('Wide. No score.');
    this._stopPlay();
    this._startKickOut(def, 7, 'wide');
    return true;
  };
  Sim.prototype._ballLines = function (b, px, py, pz) {
    var ax = Math.abs(b.x);
    if (ax > HX) {
      var end = b.x > 0 ? 1 : -1, apx = Math.abs(px), f = apx <= HX ? (HX - apx) / (ax - apx || 1e-9) : 1;
      var zc = pz + (b.z - pz) * f, yc = py + (b.y - py) * f, azc = Math.abs(zc);
      if (b.inNet === end) this._onScore(end, 'goal', zc);
      else if (azc < GW) this._onScore(end, yc < CB ? 'goal' : 'over', zc);
      else if (azc < BW) this._onScore(end, 'behind', zc);
      else this._endOut(end, zc);
      return true;
    }
    if (b.z > HZ || b.z < -HZ) return this._sideOut(b.x, b.z);
    if (ax > HX - 12 || Math.abs(b.z) > HZ - 6) {
      if (IR.boundaryDist(this.bd, b.x, b.z, null) > -0.45) return this._sideOut(b.x, b.z);   // oval grounds: hoarding cuts the corner
    }
    return false;
  };

  /* ------------------------------------------------------------------ 11. restarts, quarters, officials */
  Sim.prototype._segNet = function (x0, z0, x1, z1) {
    for (var i = 0; i <= 16; i++) {
      var f = i / 16, x = Math.abs(x0 + (x1 - x0) * f), z = Math.abs(z0 + (z1 - z0) * f);
      if (x > HX - 0.4 && x < HX + NET_D0 + 0.5 && z < GW + 0.9) return true;
      if (x > HX - 0.5 && x < HX + 0.5 && z > BW - 0.6 && z < BW + 0.6) return true;
    }
    return false;
  };
  Sim.prototype._inside = function (x, z, m) {
    var n = this._n;
    for (var k = 0; k < 3; k++) { var d = IR.boundaryDist(this.bd, x, z, n); if (d > -m) { x -= n.nx * (d + m); z -= n.nz * (d + m); } }
    n.x = x; n.z = z; return n;
  };
  /* Throw the (possibly fresh) ball to an entity along a simple arc; it is caught without fail. */
  Sim.prototype._beginToss = function (e) {
    var b = this.state.ball, E = this.state.entities, R = this.R, q;
    if (b.holder >= 0) { E[b.holder].hasBall = false; b.holder = -1; }
    var dist = hyp(b.x - e.x, b.z - e.z);
    var fresh = b.gone || b.inNet !== 0 || dist > 26 || this._segNet(b.x, b.z, e.x, e.z) || IR.boundaryDist(this.bd, b.x, b.z, null) > -0.1;
    if (fresh) {
      var zs = e.z >= 0 ? 1 : -1;
      if (R && R.type === 'kickOut') q = this._inside(sgn(e.x) * this.bd.hx, zs * 19, 0.45);
      else q = this._inside(e.x, zs * this.bd.hz, 0.45);
      if (this._segNet(q.x, q.z, e.x, e.z)) q = this._inside(e.x, zs * this.bd.hz, 0.45);
      b.x = q.x; b.z = q.z; b.y = 1.1; b.fresh++; b.gone = false; b.inNet = 0; b.visible = true;
      dist = hyp(b.x - e.x, b.z - e.z);
    }
    b.mode = 'free'; b.kind = 'toss'; b.kicker = -1; b.target = -1; b.shot = false; b.touched = true;
    b.wx = b.wy = b.wz = 0; b.vx = b.vy = b.vz = 0;
    b.toss = { x0: b.x, y0: b.y, z0: b.z, to: e.id, t: 0, T: clamp(dist / 11, 0.45, 1.9), h: 0.4 + dist * 0.09 };
  };
  Sim.prototype._stepToss = function (dt) {
    var b = this.state.ball, t = b.toss, e = this.state.entities[t.to];
    t.t += dt;
    var s = t.t / t.T;
    if (s >= 1) {
      b.toss = null;
      this._give(e, 'dead');
      if (this.R && this.R.stage === 1) this._restartHeld(e);
      return;
    }
    var ex = e.x + Math.cos(e.facing) * 0.28, ez = e.z + Math.sin(e.facing) * 0.28, ey = e.y + e.look.height * 0.62;
    var nx = t.x0 + (ex - t.x0) * s, nz = t.z0 + (ez - t.z0) * s, ny = Math.max(BR, t.y0 + (ey - t.y0) * s + 4 * t.h * s * (1 - s));
    b.vx = (nx - b.x) / dt; b.vy = (ny - b.y) / dt; b.vz = (nz - b.z) / dt;
    b.x = nx; b.y = ny; b.z = nz;
  };
  Sim.prototype._restartHeld = function (e) {
    var R = this.R;
    R.stage = 2; R.hold = 0;
    if (e.team >= 0) { e.prot = true; e.setKick = true; this.prot = e.id; e.setUntil = this.time + R.pause; e.aiT = 0; }
  };
  Sim.prototype._startThrowUp = function (x, z, reason) {
    var st = this.state, U = this.U;
    x = clamp(x, -HX + 15, HX - 15); z = clamp(z, -HZ + 12, HZ - 12);
    this._stopPlay();
    this.emit('whistle', { reason: reason });
    var u = hyp(U[0].x - x, U[0].z - z) <= hyp(U[1].x - x, U[1].z - z) ? U[0] : U[1];
    this.ruck = [];
    for (var t = 0; t < 2; t++) {
      var a = null, b2 = null, da = 1e9, db = 1e9;
      for (var i = t * 15 + 1; i < t * 15 + 15; i++) {
        var p = this.P[i];
        if (p.onGround) continue;
        var d = hyp(p.x - x, p.z - z);
        if (d < da) { b2 = a; db = da; a = p; da = d; } else if (d < db) { b2 = p; db = d; }
      }
      if (a) this.ruck.push(a.id); if (b2) this.ruck.push(b2.id);
    }
    st.phase = 'dead';
    this.stats.ballUps++;
    this.R = { type: 'throwUp', team: -1, taker: -1, ump: u.id, x: x, z: z, fx: x, fz: z, delay: 1.0, pause: 0, stage: 0, t: 0, hold: 0, reason: reason };
  };
  Sim.prototype._throwRelease = function (u) {
    var st = this.state, b = st.ball, r = this.rng, R = this.R;
    if (!u.hasBall) return;
    u.hasBall = false;
    b.mode = 'free'; b.holder = -1;
    var cx = R ? R.x : u.x, cz = R ? R.z : u.z;
    b.x = u.x + Math.cos(u.facing) * 0.45; b.z = u.z + Math.sin(u.facing) * 0.45; b.y = 2.0;
    b.vx = (cx - b.x) * 0.5 + (r() - 0.5) * 0.6; b.vz = (cz - b.z) * 0.5 + (r() - 0.5) * 0.6; b.vy = 9.2 + r() * 0.8;
    b.wx = b.wy = b.wz = 0;
    b.kind = 'throw'; b.kicker = -1; b.target = -1; b.touched = true; b.shot = false; b.relT = this.time; b.noTakeUntil = this.time + 0.6;
    b.fromX = b.x; b.fromZ = b.z;
    if (st.phase === 'pre') { this.emit('whistle', { reason: 'start' }); this.excite(0.6); }
    st.phase = 'play'; this.R = null;
    this._predict(); this.teamT = 0; this._progress();
  };
  Sim.prototype._beginPre = function (first) {
    var st = this.state, U = this.U, b = st.ball, E = st.entities;
    this._stopPlay();
    st.phase = 'pre';
    if (b.holder >= 0) E[b.holder].hasBall = false;
    b.toss = null; b.x = U[0].x; b.z = U[0].z; b.y = 1.1; b.vx = b.vy = b.vz = 0; b.inNet = 0; b.gone = false; b.visible = true;
    if (!first) b.fresh++;
    this._give(U[0], 'dead');
    this.ruck = [7, 8, 22, 23];
    this.ctrl = 0;
    this.R = { type: 'throwUp', team: -1, taker: -1, ump: U[0].id, x: 0, z: 0, fx: 0, fz: 0, delay: 4.0, pause: 0, stage: 0, t: 0, hold: 0, reason: 'start' };
    this.emit('quarterStart', { q: st.quarter });
    if (first) this.say(st.teams[0].name + ' host ' + st.teams[1].name + '. We are ready for the throw-up.');
  };
  Sim.prototype._updateRestart = function (dt) {
    var R = this.R, st = this.state, b = st.ball, E = st.entities, P = this.P, i;
    R.t += dt;
    if (R.type === 'throwUp') {
      var u = E[R.ump];
      if (R.stage === 0) {
        if (R.t >= R.delay && hyp(u.x - R.x, u.z - R.z) < 1.6) {
          if (b.holder === u.id) { R.stage = 2; R.hold = 0; }
          else if (!b.toss) { this._beginToss(u); R.stage = 1; }
        } else if (R.t > 16 && b.holder !== u.id && !b.toss) { this._beginToss(u); R.stage = 1; }
      } else if (R.stage === 2) {
        R.hold += dt;
        var ready = R.hold > 0.9 && hyp(u.x - R.x, u.z - R.z) < 1.6;
        if (ready) {
          for (i = 0; i < this.ruck.length; i++) { var p = P[this.ruck[i]]; if (hyp(p.x - p.tx, p.z - p.tz) > 1.5) ready = false; }
          if (st.phase === 'pre' && ready && R.t < 15) {
            for (i = 0; i < 30; i++) if (hyp(P[i].x - P[i].tx, P[i].z - P[i].tz) > 7) { ready = false; break; }
          }
        }
        if ((ready || R.hold > (st.phase === 'pre' ? 22 : 5)) && !u.action) { this.startAction(u, 'throwUp', 1); R.stage = 3; }
      } else if (R.stage === 3) {
        if (!u.action && b.holder === u.id) R.stage = 2;           // action got lost: try again
      }
      if (R.t > 40 && b.holder === u.id && !u.action) { this.startAction(u, 'throwUp', 1); R.stage = 3; }
      return;
    }
    var tk = E[R.taker];
    if (R.stage === 0) {
      var usable = !tk.onGround && !(tk.action && (tk.action.name === 'fall' || tk.action.name === 'getup' || tk.action.name === 'dive' || tk.action.name === 'dejected'));
      if (R.t >= R.delay && usable && (hyp(tk.x - R.x, tk.z - R.z) < 2.2 || R.t > 11)) {
        if (R.t > 11) { R.x = tk.x; R.z = tk.z; }
        if (b.holder === tk.id) this._restartHeld(tk);
        else if (!b.toss) { this._beginToss(tk); R.stage = 1; }
      } else if (R.t > 15 && !b.toss) {                             // watchdog: someone else takes it where he stands
        tk = this._nearestPlayer(R.team, R.x, R.z, true);
        R.taker = tk.id; R.x = tk.x; R.z = tk.z;
        if (b.holder === tk.id) this._restartHeld(tk); else { this._beginToss(tk); R.stage = 1; }
      }
    } else if (R.stage === 2) {
      R.hold += dt;
      if (!tk.hasBall) { this.R = null; st.phase = 'play'; return; }
      if (R.hold > 9 && !tk.action) { tk.action = null; tk.onGround = false; this._startKick(tk, this._bombPlan(tk, 1)); }
    }
    if (R.t > 30) { this.R = null; st.phase = 'play'; this._startThrowUp(R.x, R.z, 'ballUp'); }
  };
  Sim.prototype._endQuarter = function () {
    var st = this.state, b = st.ball, P = this.P, U = this.U, r = this.rng, i, q = st.quarter;
    st.clock = st.quarterSeconds;
    this.emit('whistle', { reason: q < 4 ? 'quarterEnd' : 'fullTime' });
    this.emit('quarterEnd', { q: q });
    this._stopPlay();
    this.R = null; this.pend.length = 0;
    if (b.toss) { b.toss = null; }
    var s0 = st.teams[0].score.total, s1 = st.teams[1].score.total;
    if (q < 4) {
      st.phase = 'break';
      this.say((q === 2 ? 'Half time. ' : 'End of the ' + ORD[q - 1] + ' quarter. ') + this._scoreLine() + '.');
      for (i = 0; i < 30; i++) {
        var p = P[i], k = i % 15, a = k / 15 * TAU, rad = 1.6 + (k % 3) * 1.3;
        var q2 = this._inside((p.team === 0 ? -14 : 14) + Math.cos(a) * rad, -33 + Math.sin(a) * rad, 1.5);
        p.idleX = q2.x; p.idleZ = q2.z; p.celebT = -1; p.aiT = r() * 0.5;
      }
    } else {
      st.phase = 'full';
      this.emit('fullTime', {});
      var w = s0 === s1 ? -1 : (s0 > s1 ? 0 : 1);
      this.say('Full time! ' + (w < 0 ? 'It finishes level: ' + this._scoreLine() + '.' : st.teams[w].name + ' win it. ' + this._scoreLine() + '.'));
      this.excite(1);
      for (i = 0; i < 30; i++) {
        p = P[i]; p.idleX = (r() - 0.5) * 34; p.idleZ = (r() - 0.5) * 24; p.celebT = -1; p.aiT = r() * 0.5;
        if (w >= 0 && this._canAct(p) && !p.hasBall) this.startAction(p, p.team === w ? 'celebrate' : 'dejected', 1, 0, p.team === w ? 2.6 : 2.0);
      }
    }
  };
  Sim.prototype.nextQuarter = function () {
    var st = this.state;
    if (st.phase !== 'break') return false;
    st.quarter++; st.clock = 0;
    st.teams[0].attackDir = -st.teams[0].attackDir; st.teams[1].attackDir = -st.teams[1].attackDir;
    this._beginPre(false);
    return true;
  };
  Sim.prototype._thinkOfficials = function () {
    var st = this.state, b = st.ball, U = this.U, R = this.R, ph = st.phase, k, u, d;
    var idle = ph === 'break' || ph === 'full';
    var bx = clamp(b.x, -HX, HX), bz = clamp(b.z, -HZ, HZ);
    if (R && ph !== 'play') { bx = R.x; bz = R.z; }
    var dirc = st.teams[this.ctrl].attackDir;
    for (k = 0; k < 2; k++) {
      u = U[k]; u.faceOn = false; u.vnow = u.vtop * (1 - 0.05 * this.wet);
      if (idle) { u.tx = k ? 3 : -3; u.tz = k ? 2 : -2; u.spd = 0.3; u.hold = 1.5; this._legalTarget(u, true); continue; }
      if (R && R.type === 'throwUp' && R.ump === u.id && ph !== 'play') {
        u.tx = R.x; u.tz = R.z; u.hold = 0.3;
        d = hyp(u.tx - u.x, u.tz - u.z); u.spd = d > 8 ? 1 : 0.6;
        u.faceOn = d < 2; u.faceX = R.x; u.faceZ = R.z + 6;
        continue;
      }
      var zs = bz > 0 ? -1 : 1;
      if (k === 0) { u.tx = bx - dirc * 9; u.tz = bz + zs * 11; }
      else { u.tx = bx + dirc * 24; u.tz = bz + zs * 17; }
      u.tx = clamp(u.tx, -HX + 6, HX - 6); u.tz = clamp(u.tz, -HZ + 6, HZ - 6);
      // never stand on the play: if the spot is too close to the ball, back off square to it
      d = hyp(u.tx - b.x, u.tz - b.z);
      if (d < 9) { u.tz = clamp(b.z + zs * 12, -HZ + 4, HZ - 4); }
      d = hyp(u.x - b.x, u.z - b.z);
      if (d < 8 && d > 0.01 && ph === 'play') {                      // play has come to him: get out of the way
        u.tx = clamp(u.x + (u.x - b.x) / d * 9, -HX + 3, HX - 3); u.tz = clamp(u.z + (u.z - b.z) / d * 9, -HZ + 3, HZ - 3);
        u.spd = 1; u.hold = 0.5; this._legalTarget(u, true); continue;
      }
      d = hyp(u.tx - u.x, u.tz - u.z);
      u.spd = d > 16 ? 1 : d > 6 ? 0.72 : 0.42; u.hold = 3.2;
      this._legalTarget(u, true);
    }
    for (k = 2; k < 6; k++) { u = U[k]; u.tx = (k < 4 ? -1 : 1) * (HX + 0.15); u.tz = (k % 2 ? 1 : -1) * (GW + 1.0); u.hold = 0.3; u.spd = 0.3; u.faceOn = true; u.faceX = b.x; u.faceZ = b.z; if (Math.abs(b.x - u.x) + Math.abs(b.z - u.z) < 1) u.faceOn = false; }
    for (k = 6; k < 8; k++) {
      u = U[k]; u.tx = clamp(bx, -HX + 1, HX - 1); u.tz = (k === 6 ? -1 : 1) * (HZ + 1.3); u.hold = 2.5;
      d = Math.abs(u.tx - u.x); u.spd = d > 12 ? 0.95 : 0.6; u.vnow = u.vtop;
      this._legalTarget(u, false);
    }
  };

  /* ------------------------------------------------------------------ 12. main step / public API */
  Sim.prototype._ballHeld = function (dt) {
    var st = this.state, b = st.ball, h = st.entities[b.holder], f = h.facing;
    b.x = h.x + Math.cos(f) * 0.28; b.z = h.z + Math.sin(f) * 0.28;
    b.y = h.onGround ? 0.35 : h.y + h.look.height * 0.62;
    b.vx = h.vx; b.vz = h.vz; b.vy = 0;
    if (st.phase === 'play' && h.team >= 0) {
      if (!h.prot) h.distSince += h.speed * dt;
      if (h.distSince > 12.5 && !h.action) {
        this._awardFree(1 - h.team, 'overcarrying', -1, h.x, h.z);
      } else if (h.z > HZ + 0.3 || h.z < -HZ - 0.3) { b.lastTouchTeam = h.team; this._sideOut(h.x, h.z); }
      else if (h.x > HX + 0.3 || h.x < -HX - 0.3) { b.lastTouchTeam = h.team; this._endOut(sgn(h.x), Math.abs(h.z) < BW ? sgn(h.z) * (BW + 1) : h.z); }
    }
  };
  Sim.prototype._ballFree = function () {
    var st = this.state, b = st.ball, live = st.phase === 'play', P = this.P, i;
    var sp2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
    var n = (Math.abs(b.x) > 66 && sp2 > 64) ? 4 : 2, h = STEP / n;
    for (var k = 0; k < n; k++) {
      var px = b.x, py = b.y, pz = b.z;
      var hit = integrateBall(b, h, this.env);
      if (hit) { if (hit > 1.5) this.emit('ballBounce', { speed: hit }); b.touched = true; this.predDirty = true; }
      this._ballFrame(b);
      this._ballNet(b, px, py, pz);
      if (this._ballHoarding(b)) { if (live) this._sideOut(b.x, b.z); break; }
      if (live && this._ballLines(b, px, py, pz)) live = false;
    }
    // a low, hard ball cannons off a body that is not trying to take it
    if (live && b.y < 1.85 && sp2 > 49 && this.time - b.relT > 0.25 && this.time >= b.noTakeUntil) {
      for (i = 0; i < 30; i++) {
        var p = P[i], dx = b.x - p.x;
        if (dx > 0.4 || dx < -0.4) continue;
        var dz = b.z - p.z;
        if (dz > 0.4 || dz < -0.4) continue;
        var d = Math.sqrt(dx * dx + dz * dz);
        if (d > 0.36 || d < 1e-4 || p.chase || p.onGround || b.y > p.look.height) continue;
        var an = p.action ? p.action.name : '';
        if (an === 'catch' || an === 'mark' || an === 'pickup' || an === 'dive' || an === 'spoil') continue;
        var nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          b.vx -= 1.35 * vn * nx; b.vz -= 1.35 * vn * nz; b.vx *= 0.6; b.vz *= 0.6; b.vy *= 0.6;
          b.x = p.x + nx * 0.37; b.z = p.z + nz * 0.37;
          b.kind = 'loose'; b.shot = false; b.target = -1;
          this._ballTouched(p.team); b.noTakeUntil = this.time + 0.15;
        }
        break;
      }
    }
    if (this.predDirty && live) { this._predict(); this._scanShot(); }
  };
  Sim.prototype._step = function () {
    var dt = STEP, st = this.state, b = st.ball, E = st.entities, P = this.P, i, e, p;
    this.time += dt;
    if (this.pend.length) {
      for (i = this.pend.length - 1; i >= 0; i--) if (this.pend[i].t <= this.time) { var f = this.pend[i].fn; this.pend.splice(i, 1); f(); }
    }
    var ph = st.phase;
    if (ph === 'play' || ph === 'dead') {
      st.clock += dt;
      if (ph === 'play') this.stats.playTime += dt; else this.stats.deadTime += dt;
      if (st.clock >= st.quarterSeconds) {
        var flying = ph === 'play' && b.mode === 'free' && b.shot && !b.touched && this.time - b.relT < 6;
        if (!flying) this._endQuarter();
      }
    }
    if (this.R) this._updateRestart(dt);
    ph = st.phase;
    if (ph === 'play' && this.time - this.lastProgress > 12) this._startThrowUp(b.x, b.z, 'ballUp');
    else if (ph === 'dead' && !this.R) this._startThrowUp(b.x, b.z, 'ballUp');

    this.teamT -= dt;
    if (this.teamT <= 0) {
      this._teamThink(); this.teamT = 0.2;
      for (i = 0; i < 30; i++) if (P[i].chase || P[i].role) P[i].aiT = Math.min(P[i].aiT, 0.04);
    }
    var flip = (++this.tick) & 1, ii;
    for (ii = 0; ii < 30; ii++) {
      i = flip ? 29 - ii : ii;
      p = P[i]; p.aiT -= dt; p.cool -= dt;
      if (p.aiT <= 0) {
        this._think(p);
        p.aiT = (p.hasBall || p.chase || p.role === 'press') ? 0.1 : (p.pos === 'GK' && this.shot) ? 0.034 : 0.2 + (i % 5) * 0.025;
      }
      if (p.chase) this._tryTake(p);
    }
    this.offT = (this.offT || 0) - dt;
    if (this.offT <= 0) { this._thinkOfficials(); this.offT = 0.2; }

    var n = E.length;
    for (ii = 0; ii < n; ii++) this._stepAction(E[flip ? n - 1 - ii : ii], dt);
    this._separate();
    for (i = 0; i < n; i++) { e = E[i]; this._move(e, dt); this._constrain(e); }

    if (b.holder >= 0) { b.mode = 'held'; this._ballHeld(dt); }
    else if (b.toss) { this._stepToss(dt); if (b.holder < 0) b.mode = 'free'; }
    else {
      if (!b.gone) this._ballFree();
      b.mode = st.phase === 'play' ? 'free' : 'dead';
    }
    if (st.phase === 'play') {
      this.exciteT -= dt;
      if (this.exciteT <= 0) { this.exciteT = 3; var c = Math.abs(b.x) / HX; this.excite(0.18 + 0.4 * c * c); }
    }
  };
  Sim.prototype.update = function (dt) {
    dt = +dt;
    if (!(dt > 0)) return;
    if (dt > 4) dt = 4;
    this.acc += dt;
    var n = 0;
    while (this.acc >= STEP && n < 480) { this._step(); this.acc -= STEP; n++; }
    if (this.acc > STEP) this.acc = 0;
  };
  Sim.prototype.drainEvents = function () { var ev = this.events; this.events = []; return ev; };

  IR.Sim = Sim;
  IR.Sim.STEP = STEP;
  if (typeof module !== 'undefined' && module.exports) module.exports = IR;
})(typeof window !== 'undefined' ? window : globalThis);
