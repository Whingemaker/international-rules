/* International Rules 3D — shared constants. Loaded first, by browser and by Node (headless sim tests).
   Units: metres, seconds, radians. Axes: x = along the pitch (goal to goal), z = across, y = up.
   Pitch centre is the origin. facing angle f => direction (cos f, 0, sin f). */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};

  IR.PITCH = {
    length: 145, width: 90,            // playing rectangle: x in [-72.5,72.5], z in [-45,45]
    hx: 72.5, hz: 45,
    lines: [13, 20, 45],               // lines across the pitch, distance from each end line
    smallRect: { w: 14, d: 4.5 },      // centred on goal, d = depth into the pitch
    largeRect: { w: 19, d: 13 },
    arcR: 13,                          // semicircle outside the 20 m line, centred on it
    penaltySpot: 11,
    centreMark: 5                      // short centre line mark half-length (throw-up spot)
  };

  IR.GOAL = {
    width: 6.5,            // between the two main posts (z in [-3.25, 3.25])
    crossbar: 2.5,         // height of crossbar
    mainPostH: 11,         // main (goal) posts
    behindPostH: 6.5,      // outer (behind) posts
    behindOffset: 6.5,     // behind posts are this far outside each main post (z = +-9.75)
    postR: 0.07,
    netDepth: 2.2,         // net extends this far behind the goal line at ground level
    netTopDepth: 0.9       // and this far at crossbar height
  };

  IR.HOARDING = { height: 0.95, thickness: 0.18 };
  IR.BALL = { radius: 0.11, mass: 0.45 };

  IR.SCORE = { goal: 6, over: 3, behind: 1 };

  /* Kits. No crests, sponsor marks or maker logos anywhere. Plain colour blocking only. */
  IR.KITS = {
    AUS: {
      name: 'Australia', abbr: 'AUS', sleeveless: false,
      shirt: '#0c2148', shirt2: '#f4b81a', shirt3: '#0d7a45',   // navy body, gold trim, green pinstripe accent
      design: 'vee',           // gold V chevron across the chest/yoke with a thin green inner line, gold collar + sleeve cuffs, gold side panels
      number: '#f4b81a', shorts: '#0c2148', shortsTrim: '#f4b81a', socks: '#0c2148', sockTop: '#f4b81a',
      wordmark: 'AUSTRALIA', wordmarkColor: '#ffffff'
    },
    IRE: {
      name: 'Ireland', abbr: 'IRE', sleeveless: false,
      shirt: '#0a8a45', shirt2: '#ffffff', shirt3: '#f58220',   // emerald body, white trim, orange accent
      design: 'panels',        // white shoulder/sleeve stripes + white side panels, thin orange piping, white collar
      number: '#ffffff', shorts: '#ffffff', shortsTrim: '#0a8a45', socks: '#0a8a45', sockTop: '#ffffff',
      wordmark: 'IRELAND', wordmarkColor: '#ffffff'
    },
    AUS_GK: { name: 'Australia GK', sleeveless: false, shirt: '#f4b81a', shirt2: '#0c2148', shirt3: '#0d7a45', design: 'plain',
      number: '#0c2148', shorts: '#0c2148', shortsTrim: '#f4b81a', socks: '#f4b81a', sockTop: '#0c2148', wordmark: '', wordmarkColor: '#0c2148' },
    IRE_GK: { name: 'Ireland GK', sleeveless: false, shirt: '#f3f3ee', shirt2: '#0a8a45', shirt3: '#f58220', design: 'plain',
      number: '#0a8a45', shorts: '#0a8a45', shortsTrim: '#ffffff', socks: '#f3f3ee', sockTop: '#0a8a45', wordmark: '', wordmarkColor: '#0a8a45' },
    UMP_FIELD: { name: 'Field umpire', sleeveless: false, shirt: '#c8e03a', shirt2: '#1c1c1c', shirt3: '#1c1c1c', design: 'plain',
      number: '#1c1c1c', shorts: '#1c1c1c', shortsTrim: '#1c1c1c', socks: '#1c1c1c', sockTop: '#c8e03a', wordmark: '', wordmarkColor: '#000' },
    UMP_GOAL: { name: 'Goal umpire', sleeveless: false, shirt: '#e9eef2', shirt2: '#1c1c1c', shirt3: '#1c1c1c', design: 'plain',
      number: '#1c1c1c', shorts: '#1c1c1c', shortsTrim: '#1c1c1c', socks: '#1c1c1c', sockTop: '#e9eef2', wordmark: '', wordmarkColor: '#000', longTrousers: true },
    UMP_LINE: { name: 'Linesman', sleeveless: false, shirt: '#ff7a3c', shirt2: '#1c1c1c', shirt3: '#1c1c1c', design: 'plain',
      number: '#1c1c1c', shorts: '#1c1c1c', shortsTrim: '#1c1c1c', socks: '#1c1c1c', sockTop: '#ff7a3c', wordmark: '', wordmarkColor: '#000' }
  };

  IR.TIMES = [
    { id: 'day', name: 'Afternoon' }, { id: 'dusk', name: 'Twilight' }, { id: 'night', name: 'Night (floodlit)' }
  ];
  IR.WEATHERS = [
    { id: 'clear',    name: 'Clear',      wet: 0.0, wind: 2,  rain: 0.0, fog: 0.0, cloud: 0.15 },
    { id: 'overcast', name: 'Overcast',   wet: 0.1, wind: 4,  rain: 0.0, fog: 0.1, cloud: 0.95 },
    { id: 'windy',    name: 'Windy',      wet: 0.0, wind: 11, rain: 0.0, fog: 0.0, cloud: 0.5 },
    { id: 'drizzle',  name: 'Light rain', wet: 0.6, wind: 4,  rain: 0.35, fog: 0.2, cloud: 1.0 },
    { id: 'rain',     name: 'Heavy rain', wet: 1.0, wind: 7,  rain: 1.0, fog: 0.35, cloud: 1.0 },
    { id: 'fog',      name: 'Mist',       wet: 0.3, wind: 1,  rain: 0.0, fog: 1.0, cloud: 1.0 }
  ];

  /* One-shot actions an entity can be performing. dur = default seconds, contact = fraction of dur at which
     the ball leaves / the key moment happens. Locomotion (stand/walk/jog/run/sprint) is NOT an action:
     the renderer derives it from speed. */
  IR.ACTIONS = {
    kick:      { dur: 0.70, contact: 0.55 },   // side: +1 right foot, -1 left foot; param: power 0..1
    handpass:  { dur: 0.40, contact: 0.50 },   // fisted pass
    catch:     { dur: 0.35, contact: 0.40 },   // chest / low take
    mark:      { dur: 0.95, contact: 0.50 },   // overhead, jumping; sim supplies y (feet height)
    spoil:     { dur: 0.80, contact: 0.50 },   // jump and punch ball away; sim supplies y
    pickup:    { dur: 0.50, contact: 0.55 },   // bend to gather a ground ball
    solo:      { dur: 0.50, contact: 0.50 },   // toe-tap: drop ball to foot, back to hands, while running
    bounce:    { dur: 0.50, contact: 0.45 },   // bounce ball on ground while running
    tackle:    { dur: 0.60, contact: 0.40 },   // wrap tackle
    tackled:   { dur: 0.90, contact: 0.50 },   // held / dragged, stays on feet
    fall:      { dur: 0.80, contact: 1.00 },   // goes to ground
    getup:     { dur: 0.90, contact: 1.00 },
    dive:      { dur: 0.90, contact: 0.45 },   // goalkeeper; side: -1/+1 (to his left / right); param: height 0..1
    block:     { dur: 0.50, contact: 0.50 },   // arms out smother
    celebrate: { dur: 2.60, contact: 0.50 },
    dejected:  { dur: 2.00, contact: 0.50 },
    // officials
    whistle:   { dur: 0.70, contact: 0.30 },
    pointFree: { dur: 1.40, contact: 0.30 },   // param: world angle to point
    throwUp:   { dur: 1.00, contact: 0.60 },   // field umpire throws ball up
    flag:      { dur: 2.20, contact: 0.30 },   // goal umpire waves flag; param: 'goal' (green) | 'over' (red) | 'behind' (white)
    wide:      { dur: 1.60, contact: 0.30 }    // goal umpire arms spread: no score
  };

  /* Boundary = rounded rectangle {hx, hz, r} centred on the origin (hoarding line). r large => oval ground.
     Returns signed distance (negative inside) and fills out.nx, out.nz with the outward normal. */
  IR.boundaryDist = function (b, x, z, out) {
    var ax = Math.abs(x), az = Math.abs(z);
    var qx = ax - (b.hx - b.r), qz = az - (b.hz - b.r);
    var d, nx, nz;
    if (qx > 0 && qz > 0) {
      var l = Math.sqrt(qx * qx + qz * qz) || 1e-9;
      d = l - b.r; nx = qx / l; nz = qz / l;
    } else if (qx > qz) { d = qx - b.r; nx = 1; nz = 0; }
    else { d = qz - b.r; nx = 0; nz = 1; }
    if (out) { out.nx = x < 0 ? -nx : nx; out.nz = z < 0 ? -nz : nz; }
    return d;
  };
  /* Point on the boundary at parameter t in [0,1) (walks the perimeter), offset outward by 'off' metres. */
  IR.boundaryPoint = function (b, t, off, out) {
    off = off || 0;
    var r = b.r, sx = 2 * (b.hx - r), sz = 2 * (b.hz - r), arc = Math.PI * r / 2;
    var per = 2 * sx + 2 * sz + 4 * arc, s = ((t % 1) + 1) % 1 * per;
    var x, z, nx, nz, a;
    function corner(cx, cz, a0) { a = a0 + (s / r); nx = Math.cos(a); nz = Math.sin(a); x = cx + r * nx; z = cz + r * nz; }
    if (s < sz) { x = b.hx; z = -sz / 2 + s; nx = 1; nz = 0; }
    else if ((s -= sz) < arc) corner(b.hx - r, b.hz - r, 0);
    else if ((s -= arc) < sx) { x = sx / 2 - s; z = b.hz; nx = 0; nz = 1; }
    else if ((s -= sx) < arc) corner(-(b.hx - r), b.hz - r, Math.PI / 2);
    else if ((s -= arc) < sz) { x = -b.hx; z = sz / 2 - s; nx = -1; nz = 0; }
    else if ((s -= sz) < arc) corner(-(b.hx - r), -(b.hz - r), Math.PI);
    else if ((s -= arc) < sx) { x = -sx / 2 + s; z = -b.hz; nx = 0; nz = -1; }
    else { s -= sx; corner(b.hx - r, -(b.hz - r), 1.5 * Math.PI); }
    out = out || {};
    out.x = x + nx * off; out.z = z + nz * off; out.nx = nx; out.nz = nz; out.perimeter = per;
    return out;
  };
  IR.DEFAULT_BOUNDARY = { hx: 79, hz: 51, r: 8 };

  if (typeof module !== 'undefined' && module.exports) module.exports = IR;
})(typeof window !== 'undefined' ? window : globalThis);
