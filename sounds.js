/* Pixel Fighter - procedural chiptune SFX & music (WebAudio, no external files).
 * Plain script: sets window.SFX = { unlock, play, music, setMuted, isMuted, setVolume,
 *   setMusicVolume, setSfxVolume, getMusicVolume, getSfxVolume }. Stores nothing itself.
 * Without AudioContext every function is a no-op. Nothing here throws.
 */
(function () {
  'use strict';

  var AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);

  var ctx = null, master = null, comp = null, sfxBus = null, musicBus = null;
  var noiseBuf = null, pulse25 = null, pulse12 = null;
  var muted = false, volume = 0.8;
  var lastPlayed = {};
  var activeVoices = 0;
  var MAX_VOICES = 28;
  var MIN_GAP = 0.03; // seconds per effect name

  // No localStorage: the game stores settings itself (only with consent). Default: not muted.
  var SFX_BASE = 0.7, MUSIC_BASE = 0.32;   // bus level at factor 1
  var sfxVol = 0.8, musicVol = 0.8;        // factors 0..1

  // ---------- Setup ----------
  function makePulse(duty) {
    var n = 32, re = new Float32Array(n), im = new Float32Array(n);
    for (var k = 1; k < n; k++) {
      re[k] = Math.sin(2 * Math.PI * k * duty) / (k * Math.PI);
      im[k] = (1 - Math.cos(2 * Math.PI * k * duty)) / (k * Math.PI);
    }
    return ctx.createPeriodicWave(re, im);
  }

  function init() {
    if (ctx || !AC) return !!ctx;
    try {
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
      comp.attack.value = 0.003; comp.release.value = 0.2;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      sfxBus = ctx.createGain(); sfxBus.gain.value = SFX_BASE * sfxVol;
      musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_BASE * musicVol;
      sfxBus.connect(master); musicBus.connect(master);
      master.connect(comp); comp.connect(ctx.destination);

      var len = Math.floor(ctx.sampleRate * 1.0);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      pulse25 = makePulse(0.25);
      pulse12 = makePulse(0.125);
      return true;
    } catch (e) {
      ctx = null;
      return false;
    }
  }

  // ---------- Building blocks ----------
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  // Envelope: 0 -> peak (attack) -> ~0 (exponential until t+dur)
  function env(param, t, attack, peak, dur) {
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.01));
  }

  function setWave(osc, wave) {
    if (wave === 'pulse25') osc.setPeriodicWave(pulse25);
    else if (wave === 'pulse12') osc.setPeriodicWave(pulse12);
    else osc.type = wave || 'square';
  }

  // o: {wave, f, f2, slide, t, dur, vol, attack, dest, vib, vibDepth}
  function tone(o) {
    var t = o.t != null ? o.t : ctx.currentTime;
    var osc = ctx.createOscillator();
    setWave(osc, o.wave);
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(o.f2, 1), t + (o.slide || o.dur));
    var g = ctx.createGain();
    env(g.gain, t, o.attack || 0.004, o.vol || 0.3, o.dur);
    osc.connect(g); g.connect(o.dest || sfxBus);
    var lfo = null;
    if (o.vib) {
      lfo = ctx.createOscillator(); lfo.frequency.value = o.vib;
      var lg = ctx.createGain(); lg.gain.value = o.vibDepth || 10;
      lfo.connect(lg); lg.connect(osc.detune);
      lfo.start(t); lfo.stop(t + o.dur + 0.05);
    }
    osc.start(t); osc.stop(t + o.dur + 0.05);
    return osc;
  }

  // o: {t, dur, vol, ftype, f, f2, q, attack, dest}
  function noise(o) {
    var t = o.t != null ? o.t : ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    var flt = ctx.createBiquadFilter();
    flt.type = o.ftype || 'lowpass';
    flt.frequency.setValueAtTime(o.f || 2000, t);
    if (o.f2) flt.frequency.exponentialRampToValueAtTime(Math.max(o.f2, 20), t + o.dur);
    flt.Q.value = o.q || 1;
    var g = ctx.createGain();
    env(g.gain, t, o.attack || 0.002, o.vol || 0.3, o.dur);
    src.connect(flt); flt.connect(g); g.connect(o.dest || sfxBus);
    src.start(t, Math.random() * 0.9); src.stop(t + o.dur + 0.05);
    return src;
  }

  function notes(list, opts) { // list: [[midi, startOffset, dur], ...]
    var t0 = ctx.currentTime;
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      tone({ wave: opts.wave, f: mtof(n[0]), t: t0 + n[1], dur: n[2], vol: opts.vol, attack: opts.attack, vib: opts.vib, vibDepth: opts.vibDepth });
    }
  }

  // ---------- Effects (return approximate duration in s) ----------
  var FX = {
    swing: function () {
      var p = rnd(0.88, 1.14), t = ctx.currentTime;
      noise({ t: t, dur: 0.16, vol: 0.35, ftype: 'bandpass', f: 700 * p, f2: 3200 * p, q: 2.5, attack: 0.03 });
      tone({ wave: 'triangle', f: 500 * p, f2: 1100 * p, t: t, dur: 0.09, vol: 0.06 });
      return 0.2;
    },
    hit: function () {
      var p = rnd(0.85, 1.18), t = ctx.currentTime;
      tone({ wave: 'square', f: 260 * p, f2: 70 * p, t: t, dur: 0.09, vol: 0.28 });
      noise({ t: t, dur: 0.06, vol: 0.4, ftype: 'lowpass', f: 4000 * p, f2: 600, q: 0.8 });
      return 0.12;
    },
    hurt: function () {
      var t = ctx.currentTime;
      tone({ wave: 'sawtooth', f: 420, f2: 110, t: t, dur: 0.28, vol: 0.3, vib: 30, vibDepth: 80 });
      tone({ wave: 'square', f: 300, f2: 90, t: t + 0.02, dur: 0.22, vol: 0.12 });
      noise({ t: t, dur: 0.1, vol: 0.3, ftype: 'lowpass', f: 2500, f2: 300 });
      return 0.32;
    },
    block: function () {
      var t = ctx.currentTime, p = rnd(0.96, 1.04);
      [1250, 1870, 2690, 3510].forEach(function (f, i) {
        tone({ wave: i % 2 ? 'triangle' : 'square', f: f * p, t: t, dur: 0.35 - i * 0.06, vol: 0.1 - i * 0.015, attack: 0.001 });
      });
      noise({ t: t, dur: 0.05, vol: 0.35, ftype: 'highpass', f: 3000 });
      return 0.38;
    },
    jump: function () {
      tone({ wave: 'pulse25', f: 190 * rnd(0.97, 1.03), f2: 620, t: ctx.currentTime, dur: 0.14, vol: 0.22, slide: 0.12 });
      return 0.16;
    },
    land: function () {
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.09, vol: 0.35, ftype: 'lowpass', f: 600, f2: 120 });
      tone({ wave: 'triangle', f: 130, f2: 45, t: t, dur: 0.09, vol: 0.3 });
      return 0.12;
    },
    dash: function () {
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.22, vol: 0.38, ftype: 'bandpass', f: 2600, f2: 400, q: 1.5, attack: 0.01 });
      tone({ wave: 'pulse12', f: 900, f2: 300, t: t, dur: 0.12, vol: 0.07 });
      return 0.25;
    },
    enemyDie: function () {
      var t = ctx.currentTime, p = rnd(0.92, 1.08);
      tone({ wave: 'square', f: 700 * p, f2: 60, t: t, dur: 0.32, vol: 0.2 });
      tone({ wave: 'pulse25', f: 1050 * p, f2: 90, t: t + 0.04, dur: 0.26, vol: 0.1 });
      noise({ t: t, dur: 0.25, vol: 0.25, ftype: 'lowpass', f: 3000, f2: 200 });
      return 0.36;
    },
    bossDie: function () {
      var t = ctx.currentTime;
      // chain of explosions
      for (var i = 0; i < 9; i++) {
        var ti = t + i * 0.22 + rnd(0, 0.06);
        noise({ t: ti, dur: 0.35, vol: 0.32, ftype: 'lowpass', f: rnd(2000, 4000), f2: 150 });
        tone({ wave: 'square', f: rnd(120, 220), f2: 40, t: ti, dur: 0.2, vol: 0.12 });
      }
      // long falling scream
      tone({ wave: 'sawtooth', f: 520, f2: 35, t: t, dur: 2.4, slide: 2.4, vol: 0.2, vib: 9, vibDepth: 60 });
      tone({ wave: 'square', f: 260, f2: 25, t: t + 0.1, dur: 2.3, slide: 2.3, vol: 0.1 });
      // final big detonation
      var tf = t + 2.1;
      noise({ t: tf, dur: 1.6, vol: 0.55, ftype: 'lowpass', f: 5000, f2: 60, attack: 0.005 });
      tone({ wave: 'sine', f: 110, f2: 25, t: tf, dur: 1.4, vol: 0.5 });
      tone({ wave: 'triangle', f: 70, f2: 20, t: tf, dur: 1.6, vol: 0.4 });
      return 3.8;
    },
    playerDie: function () {
      // falling minor phrase, then a low tone
      notes([[67, 0, 0.2], [66, 0.2, 0.2], [65, 0.4, 0.2], [64, 0.6, 0.45], [55, 1.05, 0.25], [52, 1.3, 0.25], [48, 1.55, 0.9]],
        { wave: 'pulse25', vol: 0.2, vib: 6, vibDepth: 15 });
      notes([[43, 1.05, 0.25], [40, 1.3, 0.25], [36, 1.55, 0.9]], { wave: 'triangle', vol: 0.3 });
      return 2.5;
    },
    coin: function () {
      var t = ctx.currentTime;
      tone({ wave: 'square', f: mtof(83), t: t, dur: 0.07, vol: 0.16 });
      tone({ wave: 'square', f: mtof(88), t: t + 0.07, dur: 0.28, vol: 0.16 });
      return 0.36;
    },
    heal: function () {
      notes([[72, 0, 0.12], [76, 0.07, 0.12], [79, 0.14, 0.12], [84, 0.21, 0.35], [88, 0.3, 0.3]], { wave: 'triangle', vol: 0.28 });
      notes([[84, 0.21, 0.1], [91, 0.33, 0.1], [96, 0.42, 0.15]], { wave: 'pulse12', vol: 0.06 });
      return 0.65;
    },
    potion: function () {
      var t = ctx.currentTime;
      for (var i = 0; i < 6; i++) {
        var f = rnd(300, 700) + i * 60;
        tone({ wave: 'sine', f: f, f2: f * 1.8, t: t + i * 0.055, dur: 0.06, vol: 0.22 });
      }
      tone({ wave: 'triangle', f: 400, f2: 1200, t: t + 0.33, dur: 0.22, vol: 0.2 });
      return 0.6;
    },
    special: function () {
      var t = ctx.currentTime;
      // charge up
      tone({ wave: 'sawtooth', f: 90, f2: 1400, t: t, dur: 0.6, slide: 0.6, vol: 0.16, vib: 18, vibDepth: 120 });
      tone({ wave: 'pulse25', f: 180, f2: 2800, t: t, dur: 0.6, slide: 0.6, vol: 0.07 });
      noise({ t: t, dur: 0.6, vol: 0.12, ftype: 'bandpass', f: 400, f2: 6000, q: 4, attack: 0.5 });
      // discharge
      var tb = t + 0.6;
      noise({ t: tb, dur: 0.7, vol: 0.5, ftype: 'lowpass', f: 7000, f2: 120 });
      tone({ wave: 'sine', f: 160, f2: 30, t: tb, dur: 0.6, vol: 0.5 });
      tone({ wave: 'square', f: 880, f2: 110, t: tb, dur: 0.35, vol: 0.14 });
      return 1.35;
    },
    fireball: function () {
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.45, vol: 0.35, ftype: 'lowpass', f: 1800, f2: 300, q: 3, attack: 0.04 });
      tone({ wave: 'sawtooth', f: 320, f2: 90, t: t, dur: 0.4, vol: 0.14, vib: 25, vibDepth: 50 });
      return 0.5;
    },
    explode: function () {
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.7, vol: 0.5, ftype: 'lowpass', f: 3500 * rnd(0.9, 1.1), f2: 90 });
      tone({ wave: 'sine', f: 95, f2: 28, t: t, dur: 0.55, vol: 0.45 });
      return 0.75;
    },
    waveStart: function () {
      notes([[60, 0, 0.09], [64, 0.09, 0.09], [67, 0.18, 0.09], [72, 0.3, 0.12], [67, 0.42, 0.1], [72, 0.54, 0.5]],
        { wave: 'pulse25', vol: 0.2, vib: 6, vibDepth: 12 });
      notes([[48, 0, 0.27], [55, 0.3, 0.22], [48, 0.54, 0.5]], { wave: 'triangle', vol: 0.3 });
      var t = ctx.currentTime;
      noise({ t: t + 0.54, dur: 0.3, vol: 0.18, ftype: 'highpass', f: 5000 });
      return 1.1;
    },
    waveClear: function () {
      notes([[67, 0, 0.1], [71, 0.1, 0.1], [74, 0.2, 0.1], [79, 0.3, 0.1], [78, 0.42, 0.1], [79, 0.52, 0.6]],
        { wave: 'square', vol: 0.15 });
      notes([[74, 0.52, 0.6], [71, 0.52, 0.6]], { wave: 'pulse25', vol: 0.08 });
      notes([[43, 0, 0.3], [50, 0.3, 0.2], [43, 0.52, 0.6]], { wave: 'triangle', vol: 0.3 });
      return 1.2;
    },
    select: function () {
      var t = ctx.currentTime;
      tone({ wave: 'pulse25', f: 880, t: t, dur: 0.045, vol: 0.16 });
      tone({ wave: 'pulse25', f: 1320, t: t + 0.045, dur: 0.07, vol: 0.16 });
      return 0.13;
    },
    pause: function () {
      notes([[81, 0, 0.06], [76, 0.07, 0.06], [81, 0.14, 0.06], [76, 0.21, 0.12]], { wave: 'pulse25', vol: 0.15 });
      return 0.35;
    },
    arrow: function () {
      var t = ctx.currentTime, p = rnd(0.92, 1.08);
      tone({ wave: 'triangle', f: 320 * p, f2: 200 * p, t: t, dur: 0.05, vol: 0.25 }); // bowstring
      tone({ wave: 'pulse12', f: 1900 * p, f2: 900 * p, t: t + 0.01, dur: 0.26, vol: 0.07, vib: 40, vibDepth: 45 });
      noise({ t: t, dur: 0.2, vol: 0.2, ftype: 'bandpass', f: 4500 * p, f2: 1500, q: 4, attack: 0.01 });
      return 0.3;
    },
    orb: function () {
      var t = ctx.currentTime, p = rnd(0.9, 1.1);
      tone({ wave: 'sine', f: 620 * p, f2: 760 * p, t: t, dur: 0.42, vol: 0.18, attack: 0.03, vib: 13, vibDepth: 300 });
      tone({ wave: 'pulse12', f: 1240 * p, f2: 1500 * p, t: t, dur: 0.35, vol: 0.045, attack: 0.03, vib: 22, vibDepth: 200 });
      return 0.45;
    },
    teleport: function () {
      var t = ctx.currentTime;
      for (var i = 0; i < 8; i++) {
        tone({ wave: i % 2 ? 'sine' : 'pulse12', f: 500 * Math.pow(2, i / 3), t: t + i * 0.035, dur: 0.08, vol: i % 2 ? 0.13 : 0.06 });
      }
      tone({ wave: 'triangle', f: 300, f2: 1800, t: t, dur: 0.38, vol: 0.12, vib: 30, vibDepth: 120 });
      noise({ t: t, dur: 0.35, vol: 0.1, ftype: 'highpass', f: 5000, attack: 0.1 });
      return 0.42;
    },
    quake: function () {
      var t = ctx.currentTime;
      tone({ wave: 'sine', f: 70, f2: 25, t: t, dur: 0.9, vol: 0.6 });
      tone({ wave: 'triangle', f: 48, f2: 30, t: t, dur: 1.0, vol: 0.35, vib: 9, vibDepth: 250 });
      noise({ t: t, dur: 1.0, vol: 0.5, ftype: 'lowpass', f: 600, f2: 60, q: 1.5 });
      noise({ t: t, dur: 0.12, vol: 0.3, ftype: 'lowpass', f: 2500, f2: 400 }); // impact
      return 1.05;
    },
    summon: function () {
      var t = ctx.currentTime;
      tone({ wave: 'sawtooth', f: 80, f2: 330, t: t, dur: 0.95, vol: 0.13, attack: 0.2, vib: 6, vibDepth: 40 });
      tone({ wave: 'square', f: 119, f2: 470, t: t, dur: 0.95, vol: 0.05, attack: 0.25 });
      noise({ t: t, dur: 0.95, vol: 0.15, ftype: 'bandpass', f: 200, f2: 1600, q: 6, attack: 0.6 });
      tone({ wave: 'triangle', f: 110, f2: 55, t: t + 0.85, dur: 0.4, vol: 0.3 });
      return 1.3;
    },
    breath: function () {
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.8, vol: 0.32, ftype: 'bandpass', f: 3200, f2: 1400, q: 0.7, attack: 0.1 });
      noise({ t: t, dur: 0.8, vol: 0.1, ftype: 'highpass', f: 6500, attack: 0.2 });
      for (var i = 0; i < 7; i++) {
        tone({ wave: 'sine', f: rnd(2000, 4500), t: t + 0.05 + i * 0.1, dur: 0.16, vol: 0.06, attack: 0.002 });
      }
      return 0.85;
    },
    shieldHit: function () {
      var t = ctx.currentTime, p = rnd(0.9, 1.1);
      tone({ wave: 'triangle', f: 190 * p, f2: 90 * p, t: t, dur: 0.12, vol: 0.38, attack: 0.001 });
      tone({ wave: 'square', f: 330 * p, f2: 210 * p, t: t, dur: 0.05, vol: 0.08, attack: 0.001 });
      noise({ t: t, dur: 0.08, vol: 0.35, ftype: 'lowpass', f: 1000 * p, f2: 200 });
      return 0.15;
    },
    bossIntro: function () {
      var t = ctx.currentTime;
      tone({ wave: 'sawtooth', f: 150, f2: 65, slide: 1.2, t: t, dur: 1.3, vol: 0.24, attack: 0.08, vib: 9, vibDepth: 90 });
      noise({ t: t, dur: 1.2, vol: 0.3, ftype: 'lowpass', f: 1000, f2: 250, q: 2, attack: 0.15 });
      [50, 53, 56, 62].forEach(function (m) { // diminished chord
        tone({ wave: 'pulse25', f: mtof(m), t: t + 0.3, dur: 1.2, vol: 0.06, attack: 0.05, vib: 5, vibDepth: 15 });
      });
      tone({ wave: 'sine', f: 55, t: t + 0.3, dur: 1.2, vol: 0.32, attack: 0.05 });
      return 1.55;
    },
    ultiReady: function () {
      notes([[84, 0, 0.06], [88, 0.04, 0.06], [91, 0.08, 0.06], [96, 0.12, 0.3]], { wave: 'pulse12', vol: 0.1 });
      tone({ wave: 'triangle', f: mtof(96), t: ctx.currentTime + 0.12, dur: 0.35, vol: 0.12, vib: 14, vibDepth: 25 });
      return 0.5;
    },
    step: function () {
      var t = ctx.currentTime;
      [[76, 0], [79, 0.08], [84, 0.16]].forEach(function (n) { // glockenspiel: root + inharmonic overtone
        var f = mtof(n[0]);
        tone({ wave: 'sine', f: f, t: t + n[1], dur: 0.45, vol: 0.18, attack: 0.002 });
        tone({ wave: 'sine', f: f * 2.76, t: t + n[1], dur: 0.15, vol: 0.04, attack: 0.002 });
      });
      return 0.65;
    },
    split: function () {
      var t = ctx.currentTime, p = rnd(0.92, 1.08);
      tone({ wave: 'triangle', f: 320 * p, f2: 90, t: t, dur: 0.28, vol: 0.3, vib: 26, vibDepth: 350 });
      tone({ wave: 'triangle', f: 240 * p, f2: 60, t: t + 0.09, dur: 0.25, vol: 0.25, vib: 22, vibDepth: 300 });
      noise({ t: t, dur: 0.16, vol: 0.3, ftype: 'lowpass', f: 1300, f2: 200, q: 3 });
      return 0.36;
    },
    menu: function () {
      tone({ wave: 'pulse25', f: 1500, t: ctx.currentTime, dur: 0.025, vol: 0.07, attack: 0.001 });
      return 0.04;
    },
    save: function () { // little "saved" bell
      var t = ctx.currentTime;
      [[84, 0], [91, 0.09]].forEach(function (n) {
        var f = mtof(n[0]);
        tone({ wave: 'sine', f: f, t: t + n[1], dur: 0.5, vol: 0.17, attack: 0.002 });
        tone({ wave: 'sine', f: f * 2.76, t: t + n[1], dur: 0.18, vol: 0.035, attack: 0.002 });
        tone({ wave: 'triangle', f: f / 2, t: t + n[1], dur: 0.25, vol: 0.05, attack: 0.002 });
      });
      return 0.6;
    },
    back: function () { // lower than select, descending
      var t = ctx.currentTime;
      tone({ wave: 'pulse25', f: 660, t: t, dur: 0.045, vol: 0.15 });
      tone({ wave: 'pulse25', f: 440, t: t + 0.045, dur: 0.07, vol: 0.15 });
      return 0.12;
    },
    tick: function () { // slider click
      tone({ wave: 'square', f: 2200, t: ctx.currentTime, dur: 0.012, vol: 0.05, attack: 0.0005 });
      return 0.02;
    },
    buy: function () { // coin clink + mini jingle
      var t = ctx.currentTime;
      for (var i = 0; i < 3; i++) tone({ wave: 'square', f: rnd(2400, 3400), t: t + i * 0.05, dur: 0.07, vol: 0.07, attack: 0.001 });
      notes([[72, 0.15, 0.07], [76, 0.22, 0.07], [79, 0.29, 0.25]], { wave: 'pulse25', vol: 0.14 });
      return 0.55;
    },
    buyBig: function () { // bigger jingle for packs
      var t = ctx.currentTime;
      for (var i = 0; i < 6; i++) tone({ wave: 'square', f: rnd(2200, 3600), t: t + i * 0.04, dur: 0.07, vol: 0.06, attack: 0.001 });
      notes([[72, 0.25, 0.07], [76, 0.32, 0.07], [79, 0.39, 0.07], [84, 0.46, 0.07], [88, 0.53, 0.07]], { wave: 'pulse25', vol: 0.14 });
      notes([[84, 0.62, 0.6], [88, 0.62, 0.6], [91, 0.62, 0.6]], { wave: 'pulse12', vol: 0.07, vib: 6, vibDepth: 12 });
      notes([[48, 0.25, 0.2], [55, 0.46, 0.15], [60, 0.62, 0.6]], { wave: 'triangle', vol: 0.28 });
      noise({ t: t + 0.62, dur: 0.5, vol: 0.06, ftype: 'highpass', f: 7000, attack: 0.05 });
      return 1.3;
    },
    denied: function () { // dull double buzz
      var t = ctx.currentTime;
      [0, 0.14].forEach(function (d) {
        tone({ wave: 'square', f: 125, f2: 105, t: t + d, dur: 0.1, vol: 0.15 });
        tone({ wave: 'sawtooth', f: 92, t: t + d, dur: 0.1, vol: 0.08 });
      });
      return 0.28;
    },
    equip: function () { // metallic clack + shine
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.04, vol: 0.3, ftype: 'highpass', f: 2500 });
      tone({ wave: 'triangle', f: 950, f2: 700, t: t, dur: 0.07, vol: 0.2, attack: 0.001 });
      tone({ wave: 'square', f: 1450, t: t, dur: 0.04, vol: 0.06, attack: 0.001 });
      tone({ wave: 'sine', f: 2637, t: t + 0.07, dur: 0.25, vol: 0.06, vib: 12, vibDepth: 20 });
      tone({ wave: 'sine', f: 3520, t: t + 0.11, dur: 0.22, vol: 0.05 });
      return 0.38;
    },
    reroll: function () { // rustle + rising tone
      var t = ctx.currentTime;
      for (var i = 0; i < 10; i++) noise({ t: t + i * 0.03, dur: 0.025, vol: 0.15, ftype: 'bandpass', f: rnd(2000, 5000), q: 2 });
      tone({ wave: 'pulse12', f: 300, f2: 1200, t: t, dur: 0.34, slide: 0.32, vol: 0.06 });
      tone({ wave: 'pulse25', f: 1320, t: t + 0.34, dur: 0.12, vol: 0.12 });
      return 0.48;
    },
    crit: function () { // sharper/brighter than hit
      var p = rnd(0.9, 1.12), t = ctx.currentTime;
      tone({ wave: 'square', f: 520 * p, f2: 110 * p, t: t, dur: 0.1, vol: 0.24 });
      noise({ t: t, dur: 0.07, vol: 0.35, ftype: 'highpass', f: 3000 * p });
      tone({ wave: 'triangle', f: 1900 * p, f2: 950 * p, t: t, dur: 0.13, vol: 0.12 });
      tone({ wave: 'pulse12', f: 2500 * p, t: t + 0.02, dur: 0.06, vol: 0.06 });
      return 0.16;
    },
    zap: function () { // electric crackle
      var t = ctx.currentTime, p = rnd(0.9, 1.1);
      tone({ wave: 'sawtooth', f: 1200 * p, f2: 300, t: t, dur: 0.26, vol: 0.09, vib: 60, vibDepth: 1200 });
      tone({ wave: 'square', f: 80, t: t, dur: 0.22, vol: 0.06, vib: 45, vibDepth: 400 });
      for (var i = 0; i < 6; i++) noise({ t: t + rnd(0, 0.22), dur: 0.02, vol: 0.2, ftype: 'highpass', f: 4000 });
      return 0.3;
    },
    burn: function () { // short, quiet hiss (played often)
      var p = rnd(0.85, 1.15);
      noise({ t: ctx.currentTime, dur: 0.22, vol: 0.1, ftype: 'bandpass', f: 1300 * p, f2: 500 * p, q: 0.8, attack: 0.03 });
      return 0.24;
    },
    secondWind: function () { // rising bright choir chord
      var t = ctx.currentTime;
      [60, 64, 67, 72, 76, 79].forEach(function (m, i) {
        var f = mtof(m);
        tone({ wave: 'triangle', f: f, t: t + i * 0.08, dur: 1.0, vol: 0.07, attack: 0.15, vib: 5, vibDepth: 12 });
        tone({ wave: 'triangle', f: f * 1.006, t: t + i * 0.08, dur: 1.0, vol: 0.04, attack: 0.15 });
      });
      tone({ wave: 'sine', f: 400, f2: 1600, t: t, dur: 0.6, vol: 0.06 });
      noise({ t: t + 0.2, dur: 0.9, vol: 0.06, ftype: 'highpass', f: 6000, attack: 0.3 });
      return 1.4;
    },
    burrow: function () { // digging, trickling sand
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.6, vol: 0.25, ftype: 'lowpass', f: 900 * rnd(0.9, 1.1), f2: 300, attack: 0.1 });
      for (var i = 0; i < 14; i++) noise({ t: t + rnd(0, 0.6), dur: 0.015, vol: 0.08, ftype: 'bandpass', f: rnd(3000, 6000), q: 3 });
      return 0.65;
    },
    emerge: function () { // breaking out of the ground, heavy
      var t = ctx.currentTime;
      tone({ wave: 'sine', f: 40, f2: 95, t: t, dur: 0.35, slide: 0.3, vol: 0.5, attack: 0.05 });
      noise({ t: t + 0.25, dur: 0.8, vol: 0.5, ftype: 'lowpass', f: 3200, f2: 150 });
      tone({ wave: 'triangle', f: 130, f2: 40, t: t + 0.3, dur: 0.5, vol: 0.4 });
      for (var i = 0; i < 10; i++) noise({ t: t + 0.3 + rnd(0, 0.5), dur: 0.02, vol: 0.1, ftype: 'bandpass', f: rnd(2000, 5000), q: 2 });
      return 1.1;
    },
    croak: function () { // ribbit
      var t = ctx.currentTime, p = rnd(0.88, 1.12);
      tone({ wave: 'pulse12', f: 190 * p, f2: 125 * p, t: t, dur: 0.22, vol: 0.18, vib: 32, vibDepth: 350 });
      tone({ wave: 'pulse12', f: 230 * p, f2: 150 * p, t: t + 0.27, dur: 0.14, vol: 0.15, vib: 38, vibDepth: 350 });
      return 0.45;
    },
    tongue: function () { // fast snap and retract
      var t = ctx.currentTime;
      tone({ wave: 'sine', f: 2100, f2: 300, t: t, dur: 0.06, vol: 0.25, attack: 0.001 });
      noise({ t: t, dur: 0.03, vol: 0.2, ftype: 'highpass', f: 3000 });
      tone({ wave: 'triangle', f: 300, f2: 950, t: t + 0.08, dur: 0.05, vol: 0.18, attack: 0.001 });
      return 0.15;
    },
    spore: function () { // dull puff
      var t = ctx.currentTime, p = rnd(0.85, 1.15);
      noise({ t: t, dur: 0.3, vol: 0.35, ftype: 'lowpass', f: 550 * p, f2: 150, attack: 0.02 });
      tone({ wave: 'sine', f: 120 * p, f2: 60, t: t, dur: 0.15, vol: 0.2 });
      return 0.32;
    },
    thunder: function () { // lightning strike: crack, then short rumble
      var t = ctx.currentTime;
      noise({ t: t, dur: 0.09, vol: 0.5, ftype: 'lowpass', f: 9000, attack: 0.001 });
      noise({ t: t + 0.03, dur: 0.12, vol: 0.3, ftype: 'highpass', f: 2500 });
      noise({ t: t + 0.05, dur: 0.7, vol: 0.45, ftype: 'lowpass', f: 1500, f2: 90 });
      tone({ wave: 'sine', f: 75, f2: 30, t: t + 0.03, dur: 0.55, vol: 0.35 });
      return 0.78;
    },
    feather: function () { // flapping / hiss
      var t = ctx.currentTime;
      for (var i = 0; i < 7; i++) noise({ t: t + i * 0.045, dur: 0.03, vol: 0.15, ftype: 'bandpass', f: rnd(1400, 2600), q: 1.5 });
      noise({ t: t, dur: 0.35, vol: 0.08, ftype: 'highpass', f: 4500, attack: 0.05 });
      return 0.38;
    },
    clang: function () { // sword glancing off a shield: lower, longer, beating ring (unlike block)
      var t = ctx.currentTime, p = rnd(0.95, 1.05);
      noise({ t: t, dur: 0.03, vol: 0.3, ftype: 'bandpass', f: 2000 * p, q: 2 });
      [[523, 0.12, 0.7], [528, 0.08, 0.7], [1093, 0.06, 0.5], [1580, 0.05, 0.4], [2460, 0.03, 0.25]].forEach(function (h) {
        tone({ wave: 'triangle', f: h[0] * p, t: t, dur: h[2], vol: h[1], attack: 0.001 });
      });
      tone({ wave: 'sawtooth', f: 3000 * p, f2: 1500 * p, t: t, dur: 0.08, vol: 0.04 }); // scrape
      return 0.72;
    },
    poise: function () { // enemy gains armor: deep metallic ping with a menacing glint
      var t = ctx.currentTime;
      tone({ wave: 'triangle', f: 220, t: t, dur: 0.6, vol: 0.25, attack: 0.002 });
      tone({ wave: 'sine', f: 528, t: t, dur: 0.4, vol: 0.08, attack: 0.002 });
      tone({ wave: 'square', f: 110, t: t, dur: 0.3, vol: 0.05, vib: 7, vibDepth: 30 });
      tone({ wave: 'pulse12', f: 440, f2: 880, t: t + 0.05, dur: 0.2, vol: 0.04 });
      return 0.62;
    }
  };
  var GAPS = { burn: 0.12, zap: 0.06, crit: 0.05 }; // larger minimum gaps for rapid-fire effects

  // ---------- Music ----------
  var NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function noteToMidi(s) {
    var m = /^([A-G])(#|b)?(-?\d)$/.exec(s);
    if (!m) return null;
    return 12 * (parseInt(m[3], 10) + 1) + NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  // "E5:2 . G5" -> {ev: [step] = {m, len}, len: steps}
  function parse(str) {
    var ev = [], step = 0;
    str.trim().split(/\s+/).forEach(function (tok) {
      if (tok === '.') { step++; return; }
      // chords: "C4+E4+G4:16"
      var parts = tok.split(':'), len = parseInt(parts[1], 10) || 1;
      var ms = parts[0].split('+').map(noteToMidi).filter(function (m) { return m != null; });
      if (ms.length) ev[step] = { ms: ms, len: len };
      step += len;
    });
    return { ev: ev, len: step };
  }
  function rep(s, n) { var a = []; for (var i = 0; i < n; i++) a.push(s); return a.join(' '); }
  function pump(roots) { // eighth-note octave bass
    return roots.map(function (r) { var o = r.replace(/\d$/, function (d) { return +d + 1; }); return rep(r + ':2 ' + o + ':2', 4); }).join(' ');
  }
  function gallop(roots) { // sixteenth-note gallop bass
    return roots.map(function (r) { var o = r.replace(/\d$/, function (d) { return +d + 1; }); return rep(r + ' ' + r + ' ' + o + ' ' + r, 4); }).join(' ');
  }

  function bounce(roots) { // bouncy bass
    return roots.map(function (r) { var o = r.replace(/\d$/, function (d) { return +d + 1; });
      return r + ':3 ' + o + ':1 . ' + r + ':2 ' + o + ':2 . ' + r + ':3 ' + o + ':1 ' + r + ':2'; }).join(' ');
  }

  function oct(r) { return r.replace(/\d$/, function (d) { return +d + 1; }); }
  function darbuka(roots) { // dusty desert groove bass
    return roots.map(function (r) { return r + ':3 ' + r + ':1 . ' + oct(r) + ':2 ' + r + ':2 ' + r + ':3 ' + oct(r) + ':2 ' + r + ':2'; }).join(' ');
  }
  function frog(roots) { // lazy swampy bass
    return roots.map(function (r) { return r + ':3 . ' + oct(r) + ':2 . ' + r + ':2 ' + r + ':2 . ' + oct(r) + ':2 ' + r + ':2'; }).join(' ');
  }
  function heavy(roots) { // slow crushing bass
    return roots.map(function (r) { return r + ':4 . . . . ' + r + ':2 ' + r + ':2 ' + r + ':4'; }).join(' ');
  }
  function drive(roots) { // fast pushing 16th bass
    return roots.map(function (r) { return rep(r + ':1 ' + r + ':1 ' + oct(r) + ':2', 4); }).join(' ');
  }
  function arp4(chords) { // 16th arpeggio over triads, one bar each
    return chords.map(function (a) { return rep(a[0] + ' ' + a[1] + ' ' + a[2] + ' ' + a[1], 4); }).join(' ');
  }

  function creep(roots) { // creeping half-time bass
    return roots.map(function (r) { var o = r.replace(/\d$/, function (d) { return +d + 1; });
      return r + ':3 . ' + r + ':3 . ' + r + ':2 ' + r + ':2 ' + o + ':4'; }).join(' ');
  }

  var TRACKS = {
    title: { // calm/epic, D minor
      bpm: 84,
      ch: [
        { wave: 'pulse25', vol: 0.16, vib: 5, pat:
          'D5:4 A4:4 F5:6 E5:2  D5:4 C5:4 A4:8  A#4:4 C5:4 D5:4 F5:4  E5:6 C#5:2 A4:8 ' +
          'F5:4 G5:4 A5:6 G5:2  F5:4 E5:4 D5:8  A#4:4 A4:4 G4:4 A4:4  D5:12 . . . .' },
        { wave: 'pulse12', vol: 0.05, pat: // quiet echo/counter melody
          rep('.', 8) + ' A4:8 F4:8 E4:8 F4:8 A#4:8 A4:8 E4:8 ' +
          'C5:8 E5:8 A4:8 G4:8 D4:8 E4:8 F4:16' },
        { wave: 'triangle', vol: 0.3, pat:
          'D3:8 A2:8 F2:8 C3:8 A#2:8 F2:8 A2:8 E2:8 F2:8 C3:8 C3:8 G2:8 A#2:8 G2:8 D3:8 A2:8' },
        { drums: 'k.......h.......k.......h...h.h.', vol: 0.6 }
      ]
    },
    battle: { // driving, E minor, 140 BPM
      bpm: 140,
      ch: [
        { wave: 'pulse25', vol: 0.17, pat:
          'E5:3 B4:1 E5:2 G5:2 F#5:2 E5:2 D5:2 E5:2  B5:4 A5:2 G5:2 F#5:4 D5:4 ' +
          'C5:3 E5:1 G5:2 C6:2 B5:2 G5:2 E5:2 G5:2  F#5:4 A5:4 D6:4 C6:2 A5:2 ' +
          'E5:3 B4:1 E5:2 G5:2 B5:2 G5:2 B5:2 E6:2  D6:4 B5:2 G5:2 A5:4 F#5:4 ' +
          'G5:2 E5:2 C5:2 E5:2 G5:4 A5:4  F#5:4 D#5:4 B4:4 . . . .' },
        { wave: 'pulse12', vol: 0.05, pat: // arpeggio accompaniment
          rep('E4 G4 B4 G4', 8) + ' ' + rep('C4 E4 G4 E4', 4) + ' ' + rep('D4 F#4 A4 F#4', 4) + ' ' +
          rep('E4 G4 B4 G4', 8) + ' ' + rep('C4 E4 G4 E4', 4) + ' ' + rep('B3 D#4 F#4 D#4', 4) },
        { wave: 'triangle', vol: 0.34, pat: pump(['E2', 'E2', 'C2', 'D2', 'E2', 'E2', 'C2', 'B1']) },
        { drums: 'k.h.s.h.k.k.s.hh', vol: 0.75 }
      ]
    },
    boss: { // menacing, A minor/phrygian, faster
      bpm: 168,
      ch: [
        { wave: 'square', vol: 0.13, pat:
          'A5:2 . A5:1 C6:2 B5:2 A5:2 G#5:2 A5:4  E5:4 F5:2 E5:2 D5:2 C5:2 B4:4 ' +
          'A#5:2 . A#5:1 D6:2 C6:2 A#5:2 A5:2 A#5:4  F5:4 G5:2 F5:2 E5:2 D5:2 F5:4 ' +
          'A5:1 C6:1 E6:2 D6:2 C6:2 B5:2 C6:2 A5:4  E6:4 D#6:2 E6:2 C6:4 A5:4 ' +
          'F5:2 A5:2 C6:2 F6:2 E6:2 C6:2 A5:2 F5:2  G#5:4 B5:4 E6:4 D6:2 B5:2' },
        { wave: 'pulse12', vol: 0.05, pat: // dissonant held voice
          'E4:16 E4:16 F4:16 F4:16 E4:16 D#4:16 C4:16 D4:8 G#4:8' },
        { wave: 'triangle', vol: 0.34, pat: gallop(['A2', 'A2', 'A#2', 'A#2', 'A2', 'A2', 'F2', 'E2']) },
        { drums: 'k.h.s.hkk.h.s.ss', vol: 0.8 }
      ]
    },
    crypt: { // gloomy, C minor, organ pads
      bpm: 130,
      ch: [
        { wave: 'pulse25', vol: 0.14, vib: 5, pat:
          'G5:6 D#5:2 C5:4 D5:4  D#5:6 C5:2 G#4:8  F5:4 G#5:4 G5:4 F5:4  D5:8 G4:4 B4:4 ' +
          'C6:6 G5:2 D#5:4 F5:4  G5:4 G#5:2 G5:2 D#5:8  F5:4 D5:4 A#4:4 D5:4  B4:12 . . . .' },
        { wave: 'square', vol: 0.035, attack: 0.04, detune: 6, pat: // organ
          'C4+D#4+G4:16 C4+D#4+G#4:16 C4+F4+G#4:16 B3+D4+G4:16 ' +
          'C4+D#4+G4:16 C4+D#4+G#4:16 A#3+D4+F4:16 B3+D4+G4:16' },
        { wave: 'triangle', vol: 0.34, pat: pump(['C2', 'G#1', 'F2', 'G1', 'C2', 'G#1', 'A#1', 'G1']) },
        { drums: 'k...s...k.k.s..h', vol: 0.75 }
      ]
    },
    inferno: { // aggressive, E phrygian, distorted bass
      bpm: 150,
      ch: [
        { wave: 'pulse25', vol: 0.15, pat:
          'E5:2 E5:2 F5:2 E5:2 G5:4 F5:2 E5:2  B4:4 C5:4 B4:2 A4:2 B4:4 ' +
          'F5:2 F5:2 G5:2 F5:2 A5:4 G5:2 F5:2  E5:8 . . . . B4:2 C5:2 ' +
          'E6:2 D6:2 C6:2 B5:2 C6:4 B5:2 A5:2  B5:4 G5:4 E5:8 ' +
          'G5:2 A5:2 B5:2 C6:2 D6:4 C6:2 B5:2  A#5:4 A5:4 F5:4 E5:4' },
        { wave: 'sawtooth', vol: 0.09, dist: true, pat: gallop(['E2', 'E2', 'F2', 'E2', 'E2', 'E2', 'G2', 'F2']) },
        { wave: 'triangle', vol: 0.25, pat: pump(['E1', 'E1', 'F1', 'E1', 'E1', 'E1', 'G1', 'F1']) },
        { drums: 'k.hks.hkk.hks.ss', vol: 0.85 }
      ]
    },
    frost: { // cool, D lydian, glittering arpeggios
      bpm: 135,
      ch: [
        { wave: 'pulse25', vol: 0.13, vib: 5, pat:
          'F#5:6 E5:2 A5:8  F#5:4 D5:4 B4:8  D5:6 E5:2 F#5:4 A5:4  G#5:4 A5:4 E5:8 ' +
          'A5:4 C#6:4 D6:6 C#6:2  A5:4 F#5:4 C#5:8  B5:4 A5:4 F#5:4 D5:4  E5:12 . . . .' },
        { wave: 'pulse12', vol: 0.055, pat:
          [['D5', 'F#5', 'A5', 'C#6'], ['B4', 'D5', 'F#5', 'A5'], ['G4', 'B4', 'D5', 'F#5'], ['A4', 'C#5', 'E5', 'A5'],
           ['D5', 'F#5', 'A5', 'C#6'], ['F#4', 'A4', 'C#5', 'F#5'], ['G4', 'B4', 'D5', 'F#5'], ['A4', 'D5', 'E5', 'A5']]
            .map(function (a) { return rep([a[0], a[1], a[2], a[3], a[2], a[1], a[3], a[2]].join(' '), 2); }).join(' ') },
        { wave: 'triangle', vol: 0.32, pat: pump(['D2', 'B1', 'G1', 'A1', 'D2', 'F#1', 'G1', 'A1']) },
        { drums: 'k...h.h.s...h.hh', vol: 0.6 }
      ]
    },
    bossSlime: { // playful but menacing, G minor
      bpm: 150,
      ch: [
        { wave: 'square', vol: 0.13, pat:
          'G4:1 . G4:1 . A#4:2 D5:2 C5:1 . A#4:1 . A4:2 G4:2  F#4:2 G4:2 A4:2 F#4:2 D4:8 ' +
          'G4:1 . G4:1 . A#4:2 D5:2 D#5:2 D5:2 C5:2 A#4:2  A4:2 C5:2 A4:2 F#4:2 G4:4 . . . . ' +
          'D5:1 . D5:1 . D#5:2 D5:2 C5:1 . C5:1 . D5:2 A#4:2  C5:2 A#4:2 A4:2 G4:2 F#4:8 ' +
          'G5:2 F5:2 D#5:2 D5:2 C5:2 A#4:2 A4:2 F#4:2  G4:4 D4:4 G3:4 . . . .' },
        { wave: 'pulse12', vol: 0.05, pat: rep('. . G5:1 . . . D5:1 . . . G5:1 . . F#5:1 . .', 8) },
        { wave: 'triangle', vol: 0.34, pat: bounce(['G2', 'G2', 'D#2', 'D2', 'G2', 'G2', 'C2', 'D2']) },
        { drums: 'k..ks..k..k.s.h.', vol: 0.75 }
      ]
    },
    bossLich: { // eerie, B minor, choir pads, creeping half-time instead of gallop
      bpm: 160,
      ch: [
        { wave: 'pulse25', vol: 0.12, vib: 6, attack: 0.03, pat: // long, mournful notes
          'B5:8 A#5:4 F#5:4  G5:6 F#5:2 D5:8  E5:4 G5:4 B5:4 C6:4  A#5:12 F#5:4 ' +
          'D6:8 C#6:4 B5:4  G5:6 A5:2 B5:8  C6:4 B5:4 G5:4 E5:4  F#5:16' },
        { wave: 'pulse12', vol: 0.05, pat: // bell ostinato with tritone
          rep('B4:2 . . F5:2 . . B4:2 . . F5:1 . E5:1 .', 8) },
        { wave: 'triangle', vol: 0.09, attack: 0.15, detune: 14, vib: 4, pat: // choir
          'B3+D4+F#4:16 B3+D4+G4:16 B3+E4+G4:16 A#3+C#4+F#4:16 ' +
          'B3+D4+F#4:16 B3+D4+G4:16 C4+E4+G4:16 A#3+C#4+F#4:16' },
        { wave: 'triangle', vol: 0.34, pat: creep(['B1', 'G1', 'E2', 'F#1', 'B1', 'G1', 'C2', 'F#1']) },
        { drums: 'k..h..k.s..h..h.', vol: 0.7 }
      ]
    },
    bossDragon: { // final boss, epic, D minor
      bpm: 172,
      ch: [
        { wave: 'square', vol: 0.12, vib: 6, pat:
          'D5:4 A5:4 F5:2 E5:2 D5:2 E5:2  F5:4 D5:2 F5:2 A#5:8 ' +
          'A5:2 G5:2 E5:2 C5:2 G5:4 E5:4  C#5:4 E5:4 A5:8 ' +
          'D6:4 A5:4 F5:2 G5:2 A5:2 C6:2  A#5:4 A5:2 G5:2 F5:4 D5:4 ' +
          'G5:2 A#5:2 D6:2 A#5:2 G5:4 A#5:4  A5:4 C#6:4 E6:4 A5:4' },
        { wave: 'pulse25', vol: 0.035, pat: // brass stabs
          ['D4+F4+A4', 'D4+F4+A#4', 'C4+E4+G4', 'C#4+E4+A4', 'D4+F4+A4', 'D4+F4+A#4', 'D4+G4+A#4', 'C#4+E4+A4']
            .map(function (ch) { return rep(ch + ':3 .', 4); }).join(' ') },
        { wave: 'triangle', vol: 0.34, pat: pump(['D2', 'A#1', 'C2', 'A1', 'D2', 'A#1', 'G1', 'A1']) },
        { drums: 'k.k.s..kk.k.s.ss', vol: 0.85 } // march rhythm instead of gallop
      ]
    },
    tutorial: { // calm, friendly, C major
      bpm: 100,
      ch: [
        { wave: 'pulse25', vol: 0.12, vib: 5, pat:
          'E5:4 G5:4 C6:4 G5:4  A5:4 E5:4 C5:8  F5:4 A5:4 C6:4 A5:2 F5:2  G5:8 D5:4 B4:4 ' +
          'C6:4 B5:2 A5:2 G5:4 E5:4  G5:4 E5:4 B4:8  A5:4 G5:4 F5:4 A5:4  G5:12 . . . .' },
        { wave: 'triangle', vol: 0.1, pat:
          [['C4', 'E4', 'G4'], ['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4'],
           ['C4', 'E4', 'G4'], ['E3', 'G3', 'B3'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4']]
            .map(function (a) { return rep(a[0] + ':2 ' + a[1] + ':2 ' + a[2] + ':2 ' + a[1] + ':2', 2); }).join(' ') },
        { wave: 'triangle', vol: 0.28, pat:
          ['C3', 'A2', 'F2', 'G2', 'C3', 'E2', 'F2', 'G2'].map(function (r) { return r + ':6 ' + r + ':2 ' + r + ':8'; }).join(' ') },
        { drums: 'k.......s.......k...h...s...h.h.', vol: 0.45 }
      ]
    },
    lobby: { // campfire/tavern, G major with mixolydian F, 6/8 (12 steps/bar), 16 bars
      bpm: 92,
      ch: [
        { wave: 'pulse25', vol: 0.15, pluck: 0.45, pat: // lute
          'D5:4 B4:2 G4:4 B4:2  C5:2 B4:2 A4:2 B4:4 G4:2  E5:4 D5:2 C5:4 E5:2  D5:6 A4:6 ' +
          'B4:2 D5:2 G5:2 F#5:4 D5:2  E5:4 G5:2 B4:4 D5:2  C5:2 E5:2 G5:2 E5:4 C5:2  A4:6 D5:4 . . ' +
          'G5:4 F#5:2 E5:4 B4:2  D5:2 E5:2 G5:2 B5:6  A5:4 G5:2 E5:4 C5:2  D5:6 B4:6 ' +
          'C5:4 A4:2 F5:4 C5:2  E5:2 G5:2 E5:2 C5:6  D5:2 F#5:2 A5:2 G5:2 F#5:2 E5:2  D5:4 C5:2 B4:2 A4:4' },
        { wave: 'pulse12', vol: 0.05, pluck: 0.3, pat: // plucked accompaniment
          [['G3', 'B3', 'D4'], ['G3', 'B3', 'D4'], ['C4', 'E4', 'G4'], ['D4', 'F#4', 'A4'],
           ['G3', 'B3', 'D4'], ['E3', 'G3', 'B3'], ['C4', 'E4', 'G4'], ['D4', 'F#4', 'A4'],
           ['E3', 'G3', 'B3'], ['E3', 'G3', 'B3'], ['C4', 'E4', 'G4'], ['G3', 'B3', 'D4'],
           ['F3', 'A3', 'C4'], ['C4', 'E4', 'G4'], ['D4', 'F#4', 'A4'], ['D4', 'F#4', 'A4']]
            .map(function (a) { return [a[0], a[1], a[2], a[1], a[2], a[1]].map(function (n) { return n + ':2'; }).join(' '); }).join(' ') },
        { wave: 'triangle', vol: 0.24, attack: 0.03, pat:
          'G2:6 D2:6 G2:6 B2:6 C2:6 G2:6 D2:6 A2:6 G2:6 D2:6 E2:6 B2:6 C2:6 G2:6 D2:6 F#2:6 ' +
          'E2:6 B2:6 E2:6 G2:6 C2:6 E2:6 G2:6 D2:6 F2:6 C2:6 C2:6 G2:6 D2:6 A2:6 D2:6 F#2:6' },
        { drums: 'k.x.x.x.xxx.', vol: 0.5 }
      ]
    },
    shop: { // merchant/bazaar, F major, playful, pizzicato
      bpm: 110,
      ch: [
        { wave: 'pulse25', vol: 0.15, pluck: 0.18, pat:
          'C5:2 F5:2 A5:2 F5:2 C6:2 A5:2 F5:2 . .  D5:2 F5:2 A#5:2 D6:2 C6:2 A#5:2 A5:2 G5:2 ' +
          'E5:1 F5:1 G5:2 C6:2 G5:2 E5:2 G5:2 C5:4  A5:2 G5:2 F5:2 C5:2 F5:4 . . . . ' +
          'D5:2 . D5:1 F5:2 A5:2 D6:4 C6:2 A5:2  A#5:2 A5:2 G5:2 F5:2 G5:2 A5:2 A#5:4 ' +
          'C6:2 . C6:1 A#5:2 A5:2 G5:2 E5:2 G5:4  F5:2 C5:2 A4:2 C5:2 F5:4 . . . .' },
        { wave: 'pulse12', vol: 0.045, pluck: 0.12, pat: // off-beat chords
          ['F4+A4+C5', 'F4+A#4+D5', 'E4+G4+C5', 'F4+A4+C5', 'F4+A4+D5', 'F4+A#4+D5', 'E4+G4+C5', 'F4+A4+C5']
            .map(function (ch) { return rep('. . ' + ch + ':2', 4); }).join(' ') },
        { wave: 'sine', vol: 0.06, pluck: 0.35, pat: rep('. . . . . . A6:2 . . . . . . C7:2', 8) }, // little bells
        { wave: 'triangle', vol: 0.3, pluck: 0.22, pat: bounce(['F2', 'A#1', 'C2', 'F2', 'D2', 'A#1', 'C2', 'F2']) },
        { drums: 'k.x.s.x.k.kxs.x.', vol: 0.5 }
      ]
    },
    desert: { // E phrygian dominant, driving but dusty
      bpm: 126,
      ch: [
        { wave: 'pulse25', vol: 0.14, vib: 6, pat:
          'E5:2 F5:1 G#5:1 A5:2 G#5:2 F5:2 E5:2 . F5:1 E5:2  B5:4 A5:2 G#5:2 F5:2 G#5:2 E5:4 ' +
          'F5:2 G#5:2 A5:2 C6:2 B5:2 A5:2 G#5:4  A5:1 G#5:1 F5:2 E5:4 . . . . D5:2 F5:2 ' +
          'C6:4 B5:2 A5:2 B5:2 C6:2 E6:4  D6:2 C6:2 B5:2 A5:2 B5:4 G5:4 ' +
          'A5:2 G#5:2 F5:2 E5:2 F5:2 A5:2 C6:4  B5:2 A5:2 G#5:2 F5:2 E5:8' },
        { wave: 'pulse12', vol: 0.03, attack: 0.1, detune: 10, pat: rep('E4+B4:16', 8) }, // drone
        { wave: 'triangle', vol: 0.32, pat: darbuka(['E2', 'E2', 'F2', 'E2', 'A1', 'G1', 'F1', 'E2']) },
        { drums: 'k..t..k.s..t.t.x', vol: 0.65 }
      ]
    },
    swamp: { // D minor blues, muggy, dragging groove, frog bass
      bpm: 96,
      ch: [
        { wave: 'pulse25', vol: 0.12, vib: 4, pat:
          'A4:3 C5:1 D5:4 . . F5:2 D5:4  C5:2 A4:2 G4:2 G#4:2 A4:8 ' +
          'G4:3 A#4:1 D5:4 . . F5:2 G5:4  F5:2 D5:2 C5:2 A4:2 D5:8 ' +
          'E5:3 C#5:1 A4:4 . . G4:2 A4:4  A#4:2 A4:2 G4:2 F4:2 G4:8 ' +
          'D5:3 F5:1 G#5:4 A5:4 F5:4  E5:4 C#5:4 A4:8' },
        { wave: 'triangle', vol: 0.045, attack: 0.2, detune: 18, vib: 3, pat: // humid pad
          'D4+F4+A4:16 D4+F4+A4:16 G3+A#3+D4:16 D4+F4+A4:16 C#4+E4+A4:16 B3+D4+G4:16 D4+F4+A4:16 C#4+E4+A4:16' },
        { wave: 'triangle', vol: 0.34, pluck: 0.3, bend: 1.5, pat: frog(['D2', 'D2', 'G2', 'D2', 'A1', 'G1', 'D2', 'A1']) },
        { drums: 'k..h..s.k.kh..s.', vol: 0.6 }
      ]
    },
    storm: { // storm fortress, F# minor, heroic-dark, fast, thunder
      bpm: 158,
      ch: [
        { wave: 'square', vol: 0.12, pat:
          'F#5:2 C#6:2 A5:2 F#5:2 G#5:2 A5:2 B5:2 C#6:2  D6:4 C#6:2 B5:2 A5:4 F#5:4 ' +
          'E5:2 B5:2 G#5:2 E5:2 F#5:2 G#5:2 A5:2 B5:2  C#6:6 B5:2 G#5:8 ' +
          'F#6:4 E6:2 C#6:2 A5:4 C#6:4  D6:2 E6:2 F#6:2 E6:2 D6:4 A5:4 ' +
          'B5:2 D6:2 F#6:2 D6:2 C#6:4 B5:4  G#5:4 C#6:4 F6:4 G#6:4' },
        { wave: 'pulse12', vol: 0.045, pat: arp4([['F#4', 'A4', 'C#5'], ['D4', 'F#4', 'A4'], ['E4', 'G#4', 'B4'], ['C#4', 'F4', 'G#4'],
          ['F#4', 'A4', 'C#5'], ['D4', 'F#4', 'A4'], ['B3', 'D4', 'F#4'], ['C#4', 'F4', 'G#4']]) },
        { wave: 'triangle', vol: 0.34, pat: pump(['F#2', 'D2', 'E2', 'C#2', 'F#2', 'D2', 'B1', 'C#2']) },
        { drums: 'c.h.s.hkk.hks.hk' + rep('k.h.s.hkk.hks.hk', 3).replace(/ /g, '') + 'r.h.s.hkk.hks.hk' + rep('k.h.s.hkk.hks.hk', 3).replace(/ /g, ''), vol: 0.75 }
      ]
    },
    bossWorm: { // sand worm: crushing, deep war drums, E phrygian dominant
      bpm: 110,
      ch: [
        { wave: 'pulse25', vol: 0.12, attack: 0.03, vib: 5, pat: // horn
          'E4:8 F4:4 E4:4  G#4:8 A4:4 G#4:4  A4:8 G#4:4 F4:4  E4:16 ' +
          'B4:8 C5:4 B4:4  A4:8 G#4:4 F4:4  G#4:4 A4:4 B4:4 D5:4  C5:4 B4:4 G#4:4 F4:4' },
        { wave: 'sawtooth', vol: 0.08, dist: true, pat: heavy(['E2', 'E2', 'F2', 'E2', 'E2', 'F2', 'G2', 'F2']) },
        { wave: 'triangle', vol: 0.3, pat: heavy(['E1', 'E1', 'F1', 'E1', 'E1', 'F1', 'G1', 'F1']) },
        { drums: 'K..tK...K.tKs.tt', vol: 0.9 }
      ]
    },
    bossToad: { // toad king: grotesque waltz (3/4, 12 steps per bar), A minor, menacing
      bpm: 138,
      ch: [
        { wave: 'square', vol: 0.12, pat:
          'E5:2 D#5:1 E5:1 C5:2 A4:2 B4:2 C5:2  D#5:4 E5:2 A4:6  F5:2 E5:1 F5:1 D5:2 A4:2 G#4:2 A4:2  B4:4 G#4:2 E4:6 ' +
          'A5:2 G#5:1 A5:1 E5:2 C5:2 D#5:2 E5:2  F5:2 A5:2 C6:2 B5:2 A5:2 F5:2  G#5:2 F5:2 E5:2 D5:2 C5:2 B4:2  G#4:4 B4:4 E5:4' },
        { wave: 'pulse12', vol: 0.05, pluck: 0.15, pat: // "pah pah"
          ['A3+C4+E4', 'A3+C4+E4', 'A3+D4+F4', 'G#3+B3+E4', 'A3+C4+E4', 'A3+C4+F4', 'G#3+B3+E4', 'G#3+B3+E4']
            .map(function (ch) { return '. . . . ' + ch + ':2 . . ' + ch + ':2 . .'; }).join(' ') },
        { wave: 'triangle', vol: 0.36, pluck: 0.35, bend: 1.6, pat: // "oom" with a croak
          ['A2', 'A2', 'D2', 'E2', 'A2', 'F2', 'E2', 'E2'].map(function (r) { return r + ':4 ' + rep('.', 8); }).join(' ') },
        { drums: 'k..hs..hs.hh', vol: 0.7 }
      ]
    },
    bossStorm: { // storm knight: epic finale, G minor, double-kick drive
      bpm: 184,
      ch: [
        { wave: 'pulse25', vol: 0.14, vib: 6, pat:
          'G5:2 A#5:2 D6:4 C6:2 A#5:2 A5:2 A#5:2  G5:4 D#5:4 A#4:4 D#5:4 ' +
          'F5:2 A5:2 C6:4 A#5:2 A5:2 G5:2 A5:2  F#5:8 A5:4 D6:4 ' +
          'G6:4 F6:2 D#6:2 D6:4 A#5:4  D#6:2 D6:2 C6:2 A#5:2 C6:4 G5:4 ' +
          'C6:2 D#6:2 G6:4 F6:2 D#6:2 D6:2 C6:2  D6:4 C6:2 A5:2 F#5:4 D5:4' },
        { wave: 'pulse12', vol: 0.03, attack: 0.05, detune: 8, pat:
          'G4+A#4+D5:16 G4+A#4+D#5:16 F4+A4+C5:16 F#4+A4+D5:16 G4+A#4+D5:16 G4+A#4+D#5:16 G4+C5+D#5:16 F#4+A4+D5:16' },
        { wave: 'triangle', vol: 0.34, pat: drive(['G1', 'D#2', 'F2', 'D2', 'G1', 'D#2', 'C2', 'D2']) },
        { drums: 'ckhkskhkkkhksksk' + rep('kkhkskhkkkhksksk', 3).replace(/ /g, '') + 'rkhkskhkkkhksksk' + rep('kkhkskhkkkhksksk', 3).replace(/ /g, ''), vol: 0.8 }
      ]
    }
  };

  var compiled = {};
  function compile(name) {
    if (compiled[name]) return compiled[name];
    var d = TRACKS[name];
    var chs = d.ch.map(function (c) {
      if (c.drums) return { drums: c.drums, vol: c.vol, len: c.drums.length };
      var p = parse(c.pat);
      return { wave: c.wave, vol: c.vol, vib: c.vib, pluck: c.pluck || 0, bend: c.bend || 0, attack: c.attack || 0.005, detune: c.detune || 0, dist: !!c.dist, ev: p.ev, len: p.len };
    });
    compiled[name] = { bpm: d.bpm, stepDur: 60 / d.bpm / 4, ch: chs };
    return compiled[name];
  }

  function drumHit(ch, t, vol, out) {
    if (ch === 'k') {
      tone({ wave: 'sine', f: 150, f2: 40, slide: 0.1, t: t, dur: 0.14, vol: 0.9 * vol, dest: out });
    } else if (ch === 's') {
      noise({ t: t, dur: 0.12, vol: 0.45 * vol, ftype: 'highpass', f: 1200, dest: out });
      tone({ wave: 'triangle', f: 200, f2: 120, t: t, dur: 0.07, vol: 0.3 * vol, dest: out });
    } else if (ch === 'h') {
      noise({ t: t, dur: 0.035, vol: 0.18 * vol, ftype: 'highpass', f: 7000, dest: out });
    } else if (ch === 'x') { // Shaker
      noise({ t: t, dur: 0.06, vol: 0.12 * vol, ftype: 'bandpass', f: 6500, q: 1.2, attack: 0.015, dest: out });
    } else if (ch === 't') { // tom
      tone({ wave: 'sine', f: 160, f2: 90, slide: 0.12, t: t, dur: 0.16, vol: 0.6 * vol, dest: out });
    } else if (ch === 'K') { // big low war drum
      tone({ wave: 'sine', f: 95, f2: 38, slide: 0.25, t: t, dur: 0.35, vol: 1.0 * vol, dest: out });
      noise({ t: t, dur: 0.12, vol: 0.25 * vol, ftype: 'lowpass', f: 700, f2: 150, dest: out });
    } else if (ch === 'c') { // crash
      noise({ t: t, dur: 0.6, vol: 0.22 * vol, ftype: 'highpass', f: 4000, dest: out });
    } else if (ch === 'r') { // thunder rumble
      noise({ t: t, dur: 1.4, vol: 0.35 * vol, ftype: 'lowpass', f: 400, f2: 60, attack: 0.08, dest: out });
    }
  }

  var distCurve = null;
  function getDistCurve() {
    if (distCurve) return distCurve;
    var n = 1024, k = 18;
    distCurve = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = i * 2 / (n - 1) - 1; distCurve[i] = (1 + k) * x / (1 + k * Math.abs(x)); }
    return distCurve;
  }

  function voice(c, m, t, dur, out) {
    var a = Math.min(c.attack, dur * 0.4);
    var sus = c.attack > 0.02 ? c.vol : c.vol * 0.65; // pads sustain, leads decay
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    if (c.pluck) { // plucked: fast attack, exponential decay
      g.gain.linearRampToValueAtTime(c.vol, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.01, Math.min(dur * 0.98, c.pluck)));
    } else {
      g.gain.linearRampToValueAtTime(c.vol, t + a);
      g.gain.linearRampToValueAtTime(sus, t + Math.max(a + 0.002, Math.min(0.1, dur * 0.5)));
      g.gain.setValueAtTime(sus, t + dur * 0.88);
      g.gain.linearRampToValueAtTime(0.0001, t + dur * 0.98);
    }
    g.connect(out);
    var oscs = [ctx.createOscillator()];
    if (c.detune) { var o2 = ctx.createOscillator(); o2.detune.value = c.detune; oscs.push(o2); }
    for (var j = 0; j < oscs.length; j++) {
      var osc = oscs[j];
      setWave(osc, c.wave);
      if (c.bend) { // "boing": start sharp, drop to pitch (frog bass)
        osc.frequency.setValueAtTime(mtof(m) * c.bend, t);
        osc.frequency.exponentialRampToValueAtTime(mtof(m), t + Math.min(0.07, dur * 0.5));
      } else {
        osc.frequency.setValueAtTime(mtof(m), t);
      }
      osc.connect(g);
      if (c.vib && dur > 0.4) {
        var lfo = ctx.createOscillator(), lg = ctx.createGain();
        lfo.frequency.value = c.vib; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(12, t + dur * 0.6);
        lfo.connect(lg); lg.connect(osc.detune); lfo.start(t); lfo.stop(t + dur);
      }
      osc.start(t); osc.stop(t + dur);
    }
  }

  function scheduleStep(inst, step, t) {
    var tr = inst.tr;
    for (var i = 0; i < tr.ch.length; i++) {
      var c = tr.ch[i], s = step % c.len;
      if (c.drums) { drumHit(c.drums.charAt(s), t, c.vol, inst.out); continue; }
      var e = c.ev[s];
      if (!e) continue;
      var dur = e.len * tr.stepDur;
      for (var k = 0; k < e.ms.length; k++) voice(c, e.ms[k], t, dur, inst.chOut[i]);
    }
  }

  var LOOKAHEAD = 0.15, TICK_MS = 25, FADE = 0.4;
  var current = null;      // running instance
  var wantedTrack = null;  // requested track (also before unlock)

  function tick(inst) {
    if (inst.stopped) return;
    try {
      var now = ctx.currentTime;
      if (inst.next < now - 0.1) inst.next = now + 0.05; // do not catch up after a tab pause
      while (inst.next < now + LOOKAHEAD) {
        scheduleStep(inst, inst.step, inst.next);
        inst.next += inst.tr.stepDur;
        inst.step++;
      }
    } catch (e) { /* ignore */ }
    inst.timer = setTimeout(function () { tick(inst); }, TICK_MS);
  }

  function stopInst(inst) {
    if (!inst || inst.stopped) return;
    inst.stopped = true;
    clearTimeout(inst.timer);
    try {
      var t = ctx.currentTime, g = inst.out.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0.0001, t + FADE);
      setTimeout(function () { try { inst.out.disconnect(); } catch (e) { } }, (FADE + LOOKAHEAD + 0.2) * 1000);
    } catch (e) { }
  }

  function startTrack(name) {
    stopInst(current);
    current = null;
    if (!name || !TRACKS[name]) return;
    var out = ctx.createGain();
    var t = ctx.currentTime;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(1, t + FADE);
    out.connect(musicBus);
    var tr = compile(name);
    var chOut = tr.ch.map(function (c) {
      if (!c.dist) return out;
      var sh = ctx.createWaveShaper(); sh.curve = getDistCurve(); sh.oversample = '2x';
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
      sh.connect(lp); lp.connect(out);
      return sh;
    });
    current = { name: name, tr: tr, out: out, chOut: chOut, step: 0, next: t + 0.08, stopped: false, timer: null };
    tick(current);
  }

  // ---------- Public API ----------
  function applyMaster() {
    if (!ctx) return;
    try {
      var t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(muted ? 0 : volume, t + 0.05);
    } catch (e) { }
  }

  function clamp01(v) { v = Number(v); return isFinite(v) ? Math.max(0, Math.min(1, v)) : null; }
  function rampBus(bus, val) {
    if (!ctx || !bus) return;
    try {
      var t = ctx.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(bus.gain.value, t);
      bus.gain.linearRampToValueAtTime(val, t + 0.05);
    } catch (e) { }
  }

  var SFX = {
    running: function () { return !!ctx && ctx.state === 'running'; },
    // Audio output as a MediaStream (e.g. to record a trailer); null without Web Audio
    tap: function () { try { if (!init()) return null; var d = ctx.createMediaStreamDestination(); comp.connect(d); return d.stream; } catch (e) { return null; } },
    unlock: function () {
      try {
        if (!AC) return;
        var fresh = !ctx;
        if (!init()) return;
        if (ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume) {
          var p = ctx.resume();
          if (p && p.catch) p.catch(function () { });
        }
        if (fresh && wantedTrack && !current) startTrack(wantedTrack);
      } catch (e) { }
    },
    setHidden: function (h) { // tab in background: silence everything
      try {
        if (!ctx) return;
        var p = h ? ctx.suspend() : ctx.resume();
        if (p && p.catch) p.catch(function () { });
      } catch (e) { }
    },
    play: function (name) {
      try {
        if (!ctx || muted || !FX.hasOwnProperty(name)) return;
        if (ctx.state === 'closed') return;
        var now = ctx.currentTime;
        if (lastPlayed[name] != null && now - lastPlayed[name] < (GAPS[name] || MIN_GAP)) return;
        if (activeVoices >= MAX_VOICES) return;
        lastPlayed[name] = now;
        var dur = FX[name]() || 0.3;
        activeVoices++;
        setTimeout(function () { activeVoices = Math.max(0, activeVoices - 1); }, dur * 1000);
      } catch (e) { }
    },
    music: function (name) {
      try {
        if (name !== null && name !== undefined && !TRACKS.hasOwnProperty(name)) return;
        name = name || null;
        if (name === wantedTrack && (current ? current.name === name : !ctx || !name)) return;
        wantedTrack = name;
        if (!ctx) return; // starts on unlock()
        startTrack(name);
      } catch (e) { }
    },
    setMuted: function (b) {
      muted = !!b;
      applyMaster();
    },
    isMuted: function () { return muted; },
    setVolume: function (v) {
      v = clamp01(v);
      if (v === null) return;
      volume = v;
      applyMaster();
    },
    setMusicVolume: function (v) {
      v = clamp01(v);
      if (v === null) return;
      musicVol = v;
      rampBus(musicBus, MUSIC_BASE * v);
    },
    setSfxVolume: function (v) {
      v = clamp01(v);
      if (v === null) return;
      sfxVol = v;
      rampBus(sfxBus, SFX_BASE * v);
    },
    getMusicVolume: function () { return musicVol; },
    getSfxVolume: function () { return sfxVol; }
  };

  // for tests (check bar lengths)
  SFX._debug = { tracks: function () { var r = {}; for (var k in TRACKS) r[k] = compile(k).ch.map(function (c) { return c.len; }); return r; } };

  if (typeof window !== 'undefined') window.SFX = SFX;
})();
