/* International Rules 3D — synthesised match audio (WebAudio, no files).
   Nothing is created until IR.Audio.unlock() is called from inside a user gesture. */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};

  var ctx = null, master = null, comp = null, noiseBuf = null;
  var muted = false, ready = false, failed = false;
  var crowd = null, rain = null;
  var excite = 0.15, roarLevel = 0, rainLevel = 0, tAcc = 0;

  function now() { return ctx.currentTime; }

  function makeNoise() {
    var len = ctx.sampleRate * 3, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c), b0 = 0, b1 = 0, b2 = 0;
      for (var i = 0; i < len; i++) {
        var w = Math.random() * 2 - 1;                 // pink-ish noise (Paul Kellet economy filter)
        b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
      for (i = 0; i < 2000; i++) { var k = i / 2000; d[i] = d[i] * k + d[len - 2000 + i] * (1 - k); }   // soften the loop seam
    }
    return buf;
  }
  function noiseSrc(rate) {
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = rate || 1;
    s.loopStart = 0; s.loopEnd = noiseBuf.duration - 0.05;
    return s;
  }
  function layer(freq, q, rate, type) {
    var s = noiseSrc(rate), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(master); s.start(0, Math.random() * 2);
    return { src: s, filter: f, gain: g };
  }
  function lfo(param, hz, depth) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = hz; g.gain.value = depth; o.connect(g); g.connect(param); o.start();
    return o;
  }

  function build() {
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.25;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8;
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = makeNoise();
    crowd = {
      low: layer(230, 0.6, 0.55),       // distant body of the crowd
      mid: layer(760, 0.8, 0.9),        // chatter band
      high: layer(1900, 0.7, 1.25),     // excitement / roar brightness
      air: layer(5200, 0.4, 1.0, 'highpass')
    };
    lfo(crowd.mid.filter.frequency, 0.07, 90);
    lfo(crowd.high.filter.frequency, 0.13, 220);
    rain = layer(3800, 0.3, 1.4, 'highpass');
    ready = true;
  }

  function env(g, t0, peak, attack, decay) {
    g.gain.cancelScheduledValues(t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }
  function tone(type, f0, f1, peak, attack, decay, dest) {
    var o = ctx.createOscillator(), g = ctx.createGain(), t = now();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + decay);
    env(g, t, peak, attack, decay);
    o.connect(g); g.connect(dest || master); o.start(t); o.stop(t + attack + decay + 0.05);
    return o;
  }
  function burst(freq, q, peak, attack, decay, type, f1) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = now();
    s.buffer = noiseBuf; f.type = type || 'bandpass'; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    env(g, t, peak, attack, decay);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 2); s.stop(t + attack + decay + 0.05);
  }
  function ok() { return ready && ctx && ctx.state === 'running' && !muted; }

  IR.Audio = {
    /* Call from a tap / click / key handler. Safe to call repeatedly. */
    unlock: function () {
      if (failed) return;
      try {
        if (!ctx) {
          var AC = root.AudioContext || root.webkitAudioContext;
          if (!AC) { failed = true; return; }
          ctx = new AC();
          build();
        }
        if (ctx.state !== 'running' && ctx.resume) { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); }
      } catch (e) { failed = true; ready = false; }
    },
    isReady: function () { return ready; },
    setMuted: function (m) {
      muted = !!m;
      if (ready) { try { master.gain.setTargetAtTime(muted ? 0 : 0.8, now(), 0.05); } catch (e) {} }
    },
    isMuted: function () { return muted; },
    suspend: function () { try { if (ctx && ctx.state === 'running') ctx.suspend(); } catch (e) {} },
    resume: function () { try { if (ctx && ctx.state !== 'running') { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } } catch (e) {} },
    setExcitement: function (x) { excite = Math.max(0, Math.min(1, +x || 0)); },
    setRain: function (x) { rainLevel = Math.max(0, Math.min(1, +x || 0)); },
    /* 0 = no crowd (e.g. menu), 1 = full house */
    setCrowd: function (x) { this._crowd = Math.max(0, Math.min(1, +x || 0)); },
    _crowd: 0,

    update: function (dt) {
      if (!ready || !ctx || ctx.state !== 'running') return;
      tAcc += dt; if (tAcc < 0.08) return;
      var step = tAcc; tAcc = 0;
      roarLevel *= Math.exp(-step / 1.9);
      var e = Math.min(1, excite * 0.75 + roarLevel), t = now();
      var c = this._crowd * (1 + 0.14 * Math.sin(t * 0.61) + 0.09 * Math.sin(t * 1.37 + 1) + 0.05 * Math.sin(t * 2.9));
      try {
        crowd.low.gain.gain.setTargetAtTime(c * (0.085 + 0.06 * e), t, 0.25);
        crowd.mid.gain.gain.setTargetAtTime(c * (0.045 + 0.13 * e), t, 0.2);
        crowd.high.gain.gain.setTargetAtTime(c * (0.006 + 0.15 * e * e), t, 0.18);
        crowd.air.gain.gain.setTargetAtTime(c * (0.002 + 0.03 * e * e), t, 0.2);
        crowd.mid.filter.frequency.setTargetAtTime(680 + 520 * e, t, 0.3);
        crowd.high.filter.frequency.setTargetAtTime(1600 + 1400 * e, t, 0.3);
        rain.gain.gain.setTargetAtTime(rainLevel * 0.06, t, 0.5);
      } catch (err) {}
    },

    /* crowd swell: strength 0..1 */
    roar: function (strength) { roarLevel = Math.max(roarLevel, Math.min(1.1, strength)); tAcc = 1; },
    groan: function (strength) {
      if (!ok()) return;
      var s = Math.max(0.2, Math.min(1, strength || 0.6)) * this._crowd;
      burst(620, 1.4, 0.16 * s, 0.18, 1.5, 'bandpass', 210);
      burst(300, 1.0, 0.12 * s, 0.25, 1.7, 'bandpass', 150);
    },
    whistle: function (long) {
      if (!ok()) return;
      var t = now(), dur = long ? 0.95 : 0.42, g = ctx.createGain(), am = ctx.createGain();
      var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), vib = ctx.createOscillator(), vg = ctx.createGain(), trem = ctx.createOscillator(), tg = ctx.createGain();
      o1.type = 'sine'; o2.type = 'sine'; o1.frequency.value = 2380; o2.frequency.value = 2790;
      vib.frequency.value = 38; vg.gain.value = 70; vib.connect(vg); vg.connect(o1.frequency); vg.connect(o2.frequency);
      trem.frequency.value = 38; tg.gain.value = 0.35; am.gain.value = 0.65; trem.connect(tg); tg.connect(am.gain);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.085, t + 0.025);
      g.gain.setValueAtTime(0.085, t + dur - 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o1.connect(am); o2.connect(am); am.connect(g); g.connect(master);
      [o1, o2, vib, trem].forEach(function (o) { o.start(t); o.stop(t + dur + 0.05); });
      burst(3200, 2, 0.02, 0.02, dur, 'bandpass');
    },
    kick: function (power) {
      if (!ok()) return;
      var p = 0.45 + 0.55 * Math.max(0, Math.min(1, power == null ? 0.7 : power));
      tone('sine', 150, 52, 0.32 * p, 0.004, 0.13);
      burst(1100, 0.8, 0.09 * p, 0.002, 0.05, 'bandpass');
    },
    bounce: function (speed) {
      if (!ok()) return;
      var p = Math.max(0.15, Math.min(1, (speed || 4) / 12));
      tone('sine', 120, 60, 0.12 * p, 0.003, 0.08);
    },
    post: function () {
      if (!ok()) return;
      tone('sine', 410, 400, 0.16, 0.002, 0.5); tone('sine', 1130, 1120, 0.07, 0.002, 0.32); tone('triangle', 1790, 1770, 0.035, 0.002, 0.2);
      burst(2400, 1.5, 0.06, 0.001, 0.03, 'bandpass');
    },
    thud: function () { if (ok()) { tone('sine', 95, 50, 0.16, 0.004, 0.12); burst(500, 0.7, 0.06, 0.002, 0.07, 'bandpass'); } },
    net: function () { if (ok()) burst(2600, 0.5, 0.05, 0.01, 0.28, 'highpass'); },
    siren: function () {
      if (!ok()) return;
      var t = now(), dur = 2.6, g = ctx.createGain(), f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.7;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 0.12);
      g.gain.setValueAtTime(0.11, t + dur - 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      [196, 247, 294].forEach(function (hz, i) {
        var o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(hz * 0.8, t); o.frequency.exponentialRampToValueAtTime(hz, t + 0.3);
        o.detune.value = (i - 1) * 7; o.connect(f); o.start(t); o.stop(t + dur + 0.05);
      });
      f.connect(g); g.connect(master);
    },
    click: function () { if (ok()) tone('sine', 880, 660, 0.04, 0.002, 0.05); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
