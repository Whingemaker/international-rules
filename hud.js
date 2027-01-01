/* International Rules 3D — DOM overlays: main menu (IR.Menu) and match HUD (IR.HUD). */
(function (root) {
  'use strict';
  var IR = root.IR = root.IR || {};
  var doc = root.document;

  function $(id) { return doc.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmtInt(n) { try { return Number(n).toLocaleString('en-GB'); } catch (e) { return String(n); } }

  var ICON = {
    play: '<path class="f" d="M7 4.5v15l13-7.5z"/>',
    pause: '<path class="f" d="M6 4.5h4.2v15H6zM13.8 4.5H18v15h-4.2z"/>',
    camera: '<path d="M3 8.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M15 10.5l6-3v9l-6-3"/>',
    sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    fullscreen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    exit: '<path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10"/><path d="M15 8l4 4-4 4M19 12H9"/>',
    clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
    overcast: '<path d="M7 18.5a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 9.6a4.5 4.5 0 0 1 .5 8.9z"/>',
    windy: '<path d="M3 8.5h10.5a2.5 2.5 0 1 0-2.4-3.2M3 12.5h15a2.5 2.5 0 1 1-2.4 3.2M3 16.5h7.5"/>',
    drizzle: '<path d="M7 14.5a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 5.6a4.5 4.5 0 0 1 .5 8.9z"/><path d="M9 18v2M14 18v2"/>',
    rain: '<path d="M7 13.5a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 4.6a4.5 4.5 0 0 1 .5 8.9z"/><path d="M8 16.5l-1.2 4M12.4 16.5l-1.2 4M16.8 16.5l-1.2 4"/>',
    fog: '<path d="M7 12.5a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 3.6a4.5 4.5 0 0 1 .5 8.9z"/><path d="M4 16h16M6 19.5h12"/>',
    day: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
    dusk: '<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 6v3M4.8 10.8l2 2M19.2 10.8l-2 2"/>',
    night: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'
  };
  function icon(name) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + (ICON[name] || '') + '</svg>'; }
  function fillIcons(scope) {
    var list = (scope || doc).querySelectorAll('[data-icon]');
    for (var i = 0; i < list.length; i++) list[i].innerHTML = icon(list[i].getAttribute('data-icon'));
  }
  function setIcon(btn, name) { var s = btn.querySelector('[data-icon]'); if (s) { s.setAttribute('data-icon', name); s.innerHTML = icon(name); } }

  var fsGone = false;
  function fsSupported() {
    var d = doc.documentElement;
    return !fsGone && !!(d.requestFullscreen || d.webkitRequestFullscreen) && (doc.fullscreenEnabled !== false) && (doc.webkitFullscreenEnabled !== false);
  }
  function hideFs() { fsGone = true; var a = $('b-fs'), b = $('m-fs'); if (a) a.hidden = true; if (b) b.hidden = true; }
  /* must be called from inside a click handler */
  function toggleFullscreen() {
    try {
      var d = doc.documentElement, cur = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (cur) { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); return; }
      var fn = d.requestFullscreen || d.webkitRequestFullscreen;
      if (!fn) { hideFs(); return; }
      var p = fn.call(d);
      if (p && p.catch) p.catch(hideFs);
    } catch (e) { hideFs(); }
  }

  /* ====================================================================== menu */
  var Menu = {
    s: null, cb: null, country: 'AUS',
    init: function (settings, cb) {
      this.s = settings; this.cb = cb || {};
      var self = this;
      fillIcons();
      this._seg($('m-home'), [{ id: 'AUS', label: 'Australia', sw: ['#0c2148', '#f4b81a'] }, { id: 'IRE', label: 'Ireland', sw: ['#0a8a45', '#ffffff'] }], 'home');
      this._seg($('m-time'), (IR.TIMES || []).map(function (t) { return { id: t.id, label: t.name.replace(' (floodlit)', ''), icon: t.id }; }), 'time');
      this._seg($('m-weather'), (IR.WEATHERS || []).map(function (w) { return { id: w.id, label: w.name, icon: w.id }; }), 'weather');
      this._seg($('m-qlen'), [{ id: 2, label: '2 min' }, { id: 5, label: '5 min' }, { id: 10, label: '10 min' }, { id: 18, label: '18 min' }], 'qlen');
      this._seg($('m-quality'), [{ id: 'auto', label: 'Auto' }, { id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }], 'quality');
      var tabs = $('m-country');
      tabs.innerHTML = '<button role="tab" data-c="AUS">Australia</button><button role="tab" data-c="IRL">Ireland</button>';
      tabs.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; self.country = b.getAttribute('data-c'); self._stadia(); });
      $('m-stadia').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        self.s.stadium = b.getAttribute('data-id'); self.refresh(); self._changed('stadium');
      });
      $('m-leader').addEventListener('click', function () { self.s.leaderTop = !self.s.leaderTop; self.refresh(); self._changed('leaderTop'); });
      $('m-start').addEventListener('click', function () { if (self.cb.onStart) self.cb.onStart(); });
      var fs = $('m-fs'); fs.addEventListener('click', toggleFullscreen);
      this.country = this._countryOf(this.s.stadium) || (this.s.home === 'IRE' ? 'IRL' : 'AUS');
      this.refresh(); this._stadia(true);
    },
    _changed: function (k) { if (this.cb.onChange) this.cb.onChange(k); },
    _countryOf: function (id) { var L = IR.STADIUMS || []; for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i].country; return null; },
    defaultStadium: function (home) {
      var L = IR.STADIUMS || [], c = home === 'IRE' ? 'IRL' : 'AUS', best = null;
      for (var i = 0; i < L.length; i++) if (L[i].country === c && (!best || (L[i].capacity || 0) > (best.capacity || 0))) best = L[i];
      return best ? best.id : (L[0] ? L[0].id : null);
    },
    _seg: function (box, opts, key) {
      var self = this, h = '';
      opts.forEach(function (o) {
        h += '<button role="radio" data-v="' + esc(o.id) + '">' +
          (o.sw ? '<span class="swatch" style="background:linear-gradient(135deg,' + o.sw[0] + ' 0 62%,' + o.sw[1] + ' 62%)"></span>' : '') +
          (o.icon ? icon(o.icon) : '') + '<span>' + esc(o.label) + '</span></button>';
      });
      box.innerHTML = h; box._key = key;
      box.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        var v = b.getAttribute('data-v'); if (key === 'qlen') v = +v;
        if (self.s[key] === v) return;
        self.s[key] = v;
        if (key === 'home') {
          var want = v === 'IRE' ? 'IRL' : 'AUS';
          if (self._countryOf(self.s.stadium) !== want) { self.s.stadium = self.defaultStadium(v); }
          self.country = want; self._stadia(true);
        }
        self.refresh(); self._changed(key);
      });
    },
    _stadia: function (scroll) {
      var L = IR.STADIUMS || [], h = '', c = this.country, s = this.s;
      for (var i = 0; i < L.length; i++) {
        if (L[i].country !== c) continue;
        h += '<button role="radio" data-id="' + esc(L[i].id) + '" aria-checked="' + (L[i].id === s.stadium) + '"><b>' + esc(L[i].name) + '</b><small>' +
          esc(L[i].city || '') + (L[i].capacity ? ' &middot; ' + fmtInt(L[i].capacity) : '') + '</small></button>';
      }
      var box = $('m-stadia'); box.innerHTML = h || '<small>No stadiums available</small>';
      var tabs = $('m-country').children;
      for (i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].getAttribute('data-c') === c));
      if (scroll) {
        var sel = box.querySelector('[aria-checked="true"]');
        if (sel) { box.scrollTop = Math.max(0, sel.offsetTop - box.offsetTop - 50); box.scrollLeft = Math.max(0, sel.offsetLeft - box.offsetLeft - 20); }
      }
    },
    refresh: function () {
      var s = this.s, i, j;
      ['m-home', 'm-time', 'm-weather', 'm-qlen', 'm-quality'].forEach(function (id) {
        var box = $(id), k = box._key, kids = box.children;
        for (j = 0; j < kids.length; j++) kids[j].setAttribute('aria-checked', String(String(s[k]) === kids[j].getAttribute('data-v')));
      });
      var st = $('m-stadia').children;
      for (i = 0; i < st.length; i++) if (st[i].getAttribute) st[i].setAttribute('aria-checked', String(st[i].getAttribute('data-id') === s.stadium));
      $('m-leader').setAttribute('aria-checked', String(!!s.leaderTop));
      var home = s.home === 'IRE' ? 'Ireland' : 'Australia', away = s.home === 'IRE' ? 'Australia' : 'Ireland';
      $('m-t0').textContent = home; $('m-t1').textContent = away;
      var def = null, L = IR.STADIUMS || [];
      for (i = 0; i < L.length; i++) if (L[i].id === s.stadium) def = L[i];
      var tn = '', wn = '';
      (IR.TIMES || []).forEach(function (t) { if (t.id === s.time) tn = t.name.replace(' (floodlit)', ''); });
      (IR.WEATHERS || []).forEach(function (w) { if (w.id === s.weather) wn = w.name; });
      $('m-sub').textContent = (def ? def.name + ', ' + (def.city || '') + '  ·  ' : '') + tn + '  ·  ' + wn;
    },
    show: function () { $('menu').hidden = false; $('m-fs').hidden = !fsSupported(); this.refresh(); this._stadia(true); },
    hide: function () { $('menu').hidden = true; $('m-fs').hidden = true; }
  };

  /* ======================================================================= HUD */
  var QN = ['', 'Q1', 'Q2', 'Q3', 'Q4'];
  var HUD = {
    cb: null, order: [0, 1], leaderTop: true, expanded: false,
    _last: { clock: -1, q: -1, t0: -1, t1: -1 }, _bk: null, _bkT: 0, _bkW: 0, _bkHot: -1, _bkOn: false, _bkN: 60,
    _barT: 0, _barHold: false, _capT: 0, _tickT: 0, _count: 0, _countOn: false, _panelMode: null,
    init: function (cb) {
      this.cb = cb || {};
      var self = this, c = this.cb;
      fillIcons();
      $('bug').addEventListener('click', function () { self.setExpanded(!self.expanded); });
      $('bug').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); self.setExpanded(!self.expanded); } });
      $('b-play').addEventListener('click', function () { if (c.onPause) c.onPause(); self.poke(); });
      $('b-speed').addEventListener('click', function () { if (c.onSpeed) c.onSpeed(); self.poke(); });
      $('b-cam').addEventListener('click', function () { self.toggleCamPop(); self.poke(); });
      $('b-sound').addEventListener('click', function () { if (c.onSound) c.onSound(); self.poke(); });
      $('b-fs').addEventListener('click', function () { toggleFullscreen(); self.poke(); });
      $('b-menu').addEventListener('click', function () { self.confirmLeave(true); });
      $('confirm-no').addEventListener('click', function () { self.confirmLeave(false); });
      $('confirm-yes').addEventListener('click', function () { self.confirmLeave(false); if (c.onMenu) c.onMenu(); });
      $('panel-continue').addEventListener('click', function () { if (self._panelMode === 'break' && c.onContinue) c.onContinue(); });
      $('panel-rematch').addEventListener('click', function () { if (c.onRematch) c.onRematch(); });
      $('panel-menu').addEventListener('click', function () { if (self._panelMode === 'full') { if (c.onMenu) c.onMenu(); } else self.confirmLeave(true); });
      var bar = $('bar');
      bar.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') self._barHold = true; });
      bar.addEventListener('pointerleave', function () { self._barHold = false; });
      var pop = $('cam-pop'), h = '', M = (IR.CameraDirector && IR.CameraDirector.MODES) || [];
      for (var i = 0; i < M.length; i++) h += '<button role="menuitemradio" data-cam="' + M[i].id + '"><span>' + esc(M[i].name) + '</span><span class="key">' + (i + 1) + '</span></button>';
      h += '<div class="sep"></div><button role="menuitemcheckbox" data-auto="1"><span>Auto director</span><span class="switch-track"><span class="switch-knob"></span></span></button>';
      pop.innerHTML = h;
      pop.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.getAttribute('data-auto')) { if (c.onAuto) c.onAuto(); }
        else { if (c.onCamera) c.onCamera(b.getAttribute('data-cam')); self.toggleCamPop(false); }
        self.poke();
      });
    },
    fsButton: function () { $('b-fs').hidden = !fsSupported(); },
    startMatch: function (state, opts) {
      this.leaderTop = !!(opts && opts.leaderTop);
      this.order = [0, 1];
      this._last = { clock: -1, q: -1, t0: -1, t1: -1 };
      this._bk = null; this._bkT = 0; this._bkOn = false; this._bkHot = -1; this._bkN = 60;
      for (var t = 0; t < 2; t++) {
        $('bug-r' + t).querySelector('.ab').textContent = (state.teams[t].abbr || state.teams[t].code || '').toUpperCase();
      }
      this._applyOrder(false);
      this.setExpanded(false); this.hidePanel(); this.setReplay(false); this.confirmLeave(false); this.toggleCamPop(false);
      $('caption').classList.remove('on'); $('ticker').classList.remove('on'); this._capT = this._tickT = 0;
      this.fsButton();
      $('hud').hidden = false;
      this.update(state);
      this.poke();
    },
    endMatch: function () { $('hud').hidden = true; this.hidePanel(); this.confirmLeave(false); },
    setLeaderTop: function (b) { this.leaderTop = !!b; },
    /* rows slide between the two slots (CSS transition on top), exactly as the reference graphic does */
    _applyOrder: function () {
      for (var p = 0; p < 2; p++) {
        var t = this.order[p], cls = p === 0 ? 'row t0' : 'row t1';
        $('bug-r' + t).className = cls; $('bd-r' + t).className = cls;
      }
    },
    update: function (state) {
      if (!state) return;
      var L = this._last, c = Math.max(0, Math.floor(state.clock || 0));
      if (c !== L.clock) {
        L.clock = c; var m = Math.floor(c / 60), s = c % 60;
        $('bug-time').textContent = (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
      }
      if (state.quarter !== L.q) { L.q = state.quarter; $('bug-q').textContent = 'Q' + state.quarter; }
      var flat = [];
      for (var t = 0; t < 2; t++) {
        var sc = state.teams[t].score, tot = sc.total | 0;
        if (tot !== L['t' + t]) { $('bug-r' + t).querySelector('.pt').textContent = tot; L['t' + t] = tot; }
        flat.push(sc.goals | 0, sc.overs | 0, sc.behinds | 0);
      }
      var prev = this._bk, i, changed = !prev;
      if (prev) for (i = 0; i < 6; i++) if (flat[i] !== prev[i]) changed = true;
      if (changed) {
        for (i = 0; i < 6; i++) $('bd-r' + (i / 3 | 0)).children[i % 3].textContent = flat[i];
        this._bk = flat;
        if (prev) {
          /* a score: slide the goals/overs/behinds breakout out, lighting the cell that went up by one */
          var sum = 0, up = true, any = false, hot = -1;
          for (i = 0; i < 6; i++) { var d = flat[i] - prev[i]; sum += Math.abs(d); if (d < 0) up = false; if (d) any = true; if (d === 1) hot = i; }
          if (up && any) this._showBrk(8.5, sum === 1 ? hot : -1, 0.7);
        }
      }
      if (this.leaderTop) {
        var a = state.teams[0].score.total, b = state.teams[1].score.total, lead = a > b ? 0 : b > a ? 1 : -1;
        if (lead >= 0 && this.order[0] !== lead) { this.order = [lead, 1 - lead]; this._applyOrder(); }
      } else if (this.order[0] !== 0) { this.order = [0, 1]; this._applyOrder(); }
    },
    _showBrk: function (secs, hot, delay) { this._bkT = secs + (delay || 0); this._bkW = secs; this._bkHot = hot == null ? -1 : hot; this._bkN = 70 + 35 * Math.random(); },
    _brkSync: function () {
      var on = this.expanded || this._bkOn, i;
      for (i = 0; i < 6; i++) $('bd-r' + (i / 3 | 0)).children[i % 3].classList.toggle('hot', this._bkOn && i === this._bkHot);
      $('bug-brk').classList.toggle('on', on);
    },
    _brkTick: function (dt, paused) {
      if (this._bkT > 0) {
        if (!paused) this._bkT -= dt;
        if (this._bkT > 0 && this._bkT <= this._bkW && !this._bkOn) { this._bkOn = true; this._brkSync(); }
        if (this._bkT <= 0) { this._bkOn = false; this._brkSync(); }
      } else if (!paused && this._bk && (this._bk[0] || this._bk[1] || this._bk[2] || this._bk[3] || this._bk[4] || this._bk[5]) && $('replay-tag').hidden && !this._panelMode) {
        this._bkN -= dt; if (this._bkN <= 0) this._showBrk(7);
      }
    },
    /* tapping the graphic pins the goals/overs/behinds breakout open (it also slides out by itself after each score) */
    setExpanded: function (on) { this.expanded = !!on; this._brkSync(); $('bug').setAttribute('aria-expanded', String(!!on)); },
    caption: function (kind, text, teamCode, secs) {
      var el = $('caption');
      $('cap-kind').textContent = kind; $('cap-text').textContent = text;
      el.setAttribute('data-team', teamCode || '');
      el.classList.add('on'); this._capT = secs || 4.5;
    },
    commentary: function (text) {
      if (!text) return;
      $('ticker-text').textContent = text; $('ticker').classList.add('on'); this._tickT = Math.max(3.5, Math.min(7, String(text).length * 0.075));
    },
    setReplay: function (on) { $('replay-tag').hidden = !on; },
    setPlaying: function (playing) { var b = $('b-play'); setIcon(b, playing ? 'pause' : 'play'); b.setAttribute('aria-label', playing ? 'Pause' : 'Play'); if (!playing) this.poke(); },
    setSpeed: function (n) { $('b-speed').innerHTML = n + '&times;'; },
    setSound: function (on) { var b = $('b-sound'); setIcon(b, on ? 'sound' : 'mute'); b.classList.toggle('off', !on); b.setAttribute('aria-label', on ? 'Mute sound' : 'Turn sound on'); },
    setCamera: function (id, auto) {
      var kids = $('cam-pop').querySelectorAll('button');
      for (var i = 0; i < kids.length; i++) {
        if (kids[i].getAttribute('data-auto')) kids[i].setAttribute('aria-checked', String(!!auto));
        else kids[i].setAttribute('aria-checked', String(kids[i].getAttribute('data-cam') === id));
      }
    },
    toggleCamPop: function (on) { var p = $('cam-pop'); if (on == null) on = p.hidden; p.hidden = !on; },
    isBusy: function () { return !$('confirm').hidden; },
    poke: function (secs) { this._barT = secs || 4; $('hud').classList.add('bar-on'); },
    hideBar: function () { this._barT = 0; this.toggleCamPop(false); $('hud').classList.remove('bar-on'); },
    barVisible: function () { return $('hud').classList.contains('bar-on'); },
    confirmLeave: function (on) { $('confirm').hidden = !on; if (this.cb.onConfirmOpen) this.cb.onConfirmOpen(!!on); },
    /* mode 'break' (auto-continue countdown) or 'full' */
    showPanel: function (mode, title, kicker, state, seconds) {
      this._panelMode = mode;
      this.toggleCamPop(false);
      $('panel-title').textContent = title; $('panel-kicker').textContent = kicker;
      var h = '', a = state.teams[0].score.total, b = state.teams[1].score.total, ord = this.order;
      for (var p = 0; p < 2; p++) {
        var t = ord[p], tm = state.teams[t], sc = tm.score, win = mode === 'full' && ((t === 0 && a > b) || (t === 1 && b > a));
        h += '<span class="tn' + (win ? ' win' : '') + '">' + esc(tm.name || tm.code) + '</span><span class="tg">' + (sc.goals | 0) + '.' + (sc.overs | 0) + '.' + (sc.behinds | 0) +
          '</span><span class="tt">' + (sc.total | 0) + '</span>';
      }
      $('panel-tally').innerHTML = h;
      $('panel-continue').hidden = mode !== 'break'; $('panel-rematch').hidden = mode !== 'full';
      this._count = seconds || 0; this._countOn = mode === 'break' && seconds > 0; this._countShown = -1;
      if (mode === 'break') $('panel-continue').textContent = 'Continue';
      $('panel').hidden = false;
    },
    hidePanel: function () { $('panel').hidden = true; this._panelMode = null; this._countOn = false; },
    panelMode: function () { return this._panelMode; },
    /* real-time tick (seconds) */
    tick: function (dt, hold) {
      if (this._capT > 0) { this._capT -= dt; if (this._capT <= 0) $('caption').classList.remove('on'); }
      if (this._tickT > 0) { this._tickT -= dt; if (this._tickT <= 0) $('ticker').classList.remove('on'); }
      this._brkTick(dt, hold);
      if (this._barT > 0 && !hold && !this._barHold && $('cam-pop').hidden) { this._barT -= dt; if (this._barT <= 0) this.hideBar(); }
      if (this._countOn && $('confirm').hidden) {
        this._count -= dt;
        var n = Math.max(0, Math.ceil(this._count));
        if (n !== this._countShown) { this._countShown = n; $('panel-continue').textContent = 'Continue (' + n + ')'; }
        if (this._count <= 0) { this._countOn = false; if (this.cb.onContinue) this.cb.onContinue(); }
      }
    }
  };

  IR.Menu = Menu; IR.HUD = HUD;
  IR.UI = { toggleFullscreen: toggleFullscreen, fsSupported: fsSupported, $: $ };
})(typeof window !== 'undefined' ? window : globalThis);
