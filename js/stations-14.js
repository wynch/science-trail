(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2, DEG = Math.PI / 180;
  var MUTED = '#a3adc9', TEXT = '#e8ecf4';
  var FONT = '11px "Inter", system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function cyl(r1, r2, h, material, seg) { return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 16), material); }
  function ball(r, material) { return new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), material); }
  function fmt(x, d) {
    x = Number(x);
    if (x !== x) return 'none';
    if (!isFinite(x)) return x > 0 ? 'very large' : 'very small';
    var s = x.toFixed(d === undefined ? 2 : d);
    return (parseFloat(s) === 0 ? s.replace('-', '') : s).replace('-', '−');
  }
  // Three figures or so for a level that can be 0.03 or 200.
  function lvl(x) { return fmt(x, x >= 100 ? 0 : x >= 10 ? 1 : 2); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(v, fallback) { v = Number(v); return isFinite(v) ? v : fallback; }
  var css = PW.css;
  function rgba(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  // Rows for "Copy data" from n entries of each column. The rows are kept in `store` and written over on the next call.
  function fillRows(store, n, cols) {
    store.length = n;
    for (var i = 0; i < n; i++) {
      var r = store[i] || (store[i] = []);
      r.length = cols.length;
      for (var j = 0; j < cols.length; j++) r[j] = cols[j][i];
    }
    return store;
  }
  // A label placed in one call.
  function tag(g, text, x, y, z, h, color) {
    var l = PW.label(text, { h: h || 0.26, color: color || TEXT });
    l.position.set(x, y, z);
    g.add(l);
    return l;
  }
  // One draw call of straight line pieces from a flat [x,y,z, x,y,z, …] list.
  function segments(list, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3));
    var o = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: hex, transparent: true, opacity: opacity === undefined ? 0.6 : opacity
    }));
    o.frustumCulled = false;
    return o;
  }
  // A square bar between two points.
  var _p = new THREE.Vector3(), _q = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  function strut(x1, y1, z1, x2, y2, z2, thick, material) {
    _p.set(x1, y1, z1); _q.set(x2, y2, z2);
    var m = box(thick, _p.distanceTo(_q), thick, material);
    m.position.copy(_p).add(_q).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_up, _q.sub(_p).normalize());
    return m;
  }
  // Panel helpers.
  // The height for a curve's end tag: moved up in 10 px steps until it clears the tags already placed (kept in used).
  function endTagY(used, y) {
    for (var tries = 0; tries < 4; tries++) {
      var clash = false;
      for (var i = 0; i < used.length; i++) if (Math.abs(used[i] - y) < 10) clash = true;
      if (!clash) break;
      y -= 10;
    }
    used.push(y);
    return y;
  }
  function note(ctx, text, x, y, color, align) {
    ctx.save();
    ctx.font = FONT;
    ctx.fillStyle = color || MUTED;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }
  function stroke(ctx, x0, y0, x1, y1, color, width, dashes) {
    ctx.save();
    ctx.setLineDash(dashes || []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }
  function clipFrame(ctx, ax) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0);
    ctx.clip();
  }
  function ring(ctx, x, y, r, color, filled) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (filled) { ctx.fillStyle = color; ctx.fill(); }
    else { ctx.fillStyle = '#0b1026'; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke(); }
    ctx.restore();
  }

  // ───────────────────────── 45. Gene circuits ─────────────────────────
  (function () {
    // Model units: levels in units of the repressor level that half-shuts a promoter; time in protein lifetimes
    // (in mRNA lifetimes for the clock, where the protein lives 1/BETA times as long).
    var BETA = 0.2;                    // clock: protein decay rate over mRNA decay rate (model value)
    var LEAK = 0.001;                  // clock: a fully repressed promoter still makes α/1000 (model value)
    var KNOCK = 1000, T_PULSE = 3;     // a pulse removes one protein 1000 times faster, for 3 time units (model)
    var SPEED = { sw: 1.2, clock: 5, thermo: 1 };          // time units per second of screen time
    var HDT = { sw: 0.05, clock: 0.3, thermo: 0.04 };       // spacing of the graph samples
    var MAX_EV = 40000;                // most reactions in one frame; beyond it the cell runs in slow motion
    var NH = 500;                      // samples kept for the graph
    var CAP = 110, NB = 3 * CAP, DOCK = 3, NIND = 30;
    var CX = -0.8, CY = 3.3, AX = 4.3, AY = 2.55, AZ = 1.9;      // the cell: centre and half-axes, m
    var LR = 1.5, LTILT = 38 * DEG;    // the DNA loop: radius and lean
    var P_ANG = -0.36;                 // promoter, radians before the middle of its gene
    var BAR_X = [4.3, 4.85, 5.4], BAR_Y0 = 0.6, BAR_H = 3.5, BAR_Z = 0.9;
    var SPC = [C.amber, C.sky, C.mint];
    var NAMES = { sw: ['U', 'V', ''], clock: ['A', 'B', 'C'], thermo: ['self', 'twin', ''] };
    var ANG = { sw: [180 * DEG, 0, 90 * DEG], clock: [90 * DEG, 210 * DEG, 330 * DEG], thermo: [180 * DEG, 0, 90 * DEG] };

    var controls = [
      { key: 'circuit', label: 'Circuit', lvl: 1, type: 'select', value: 'sw', options: [
        { value: 'sw', label: 'Switch (two genes repress each other)' },
        { value: 'clock', label: 'Clock (three genes in a ring)' },
        { value: 'thermo', label: 'Thermostat (a gene represses itself)' }
      ] },
      { key: 'alpha', label: 'Promoter strength, log₁₀ α', plain: 'How hard each gene works', lvl: 2, min: 0, max: 2.3, step: 0.05, value: 1.5, unit: '' },
      { key: 'n', label: 'Cooperativity n', plain: 'How sharply a gene shuts off', lvl: 2, min: 1, max: 4, step: 0.1, value: 2, unit: '' },
      { key: 'size', label: 'Molecules per unit level, log₁₀', plain: 'Number of molecules (few is noisy)', lvl: 2, min: 0.7, max: 2.7, hardMin: 0.3, hardMax: 3, step: 0.05, value: 1.7, unit: '' },
      { key: 'pulseU', label: 'Inducer pulse on the amber protein', plain: 'Zap away the amber protein', lvl: 1, type: 'button' },
      { key: 'pulseV', label: 'Inducer pulse on the blue protein', plain: 'Zap away the blue protein', lvl: 1, type: 'button' }
    ];

    var st = {
      circuit: '', alpha: 0, n: 0, om: 0, a0: 0, T: 0, nsp: 2,
      clicksU: 0, clicksV: 0, slow: false,
      // analysis
      nFP: 0, nStable: 0, uHi: 0, uLo: 0, alphaC: Infinity,
      ps: 0, X: 0, Xc: 0, unstable: false, lamRe: 0, lamIm: 0, detPer: NaN, perDirty: false, perWait: 0,
      xs: 0, fp: 0, tHalf: 0,
      // measurements
      warm: 0, sN: 0, side: 1, flips: 0,
      armed: false, lastCross: -1, perN: 0, perSum: 0, perSq: 0,
      hN: 0, hHead: 0, hNext: 0, labelClock: 0
    };
    var cnt = new Float64Array(6), det = new Float64Array(6);      // proteins in 0..2, clock mRNA in 3..5
    var kap = new Float64Array(3), pEnd = new Float64Array(3);
    var prop = new Float64Array(12);
    var k1 = new Float64Array(6), k2 = new Float64Array(6), k3 = new Float64Array(6), k4 = new Float64Array(6), tmp = new Float64Array(6);
    var fpU = new Float64Array(8), fpV = new Float64Array(8), fpS = new Uint8Array(8);
    var s1 = new Float64Array(3), s2 = new Float64Array(3);
    var hT = new Float32Array(NH), hS = [new Float32Array(NH), new Float32Array(NH), new Float32Array(NH)];
    var hD = [new Float32Array(NH), new Float32Array(NH), new Float32Array(NH)];
    var px = new Float32Array(NH), py = new Float32Array(NH);
    var ncA = new Float32Array(81), ncB = new Float32Array(81);
    var one = [0], two = [0], dRows = [];

    // scene handles
    var loop, genes = [], masts = [], geneMats = [], geneLabels = [], beads, inducers, links = {};
    var bars = [], ghosts = [], barNames = [], barCounts = [], titleLabel, paramLabel, pulseLabel;
    var bx = new Float32Array(NB), by = new Float32Array(NB), bz = new Float32Array(NB);
    var bvx = new Float32Array(NB), bvy = new Float32Array(NB), bvz = new Float32Array(NB), bs = new Float32Array(NB);
    var shown = [0, 0, 0], docked = [0, 0, 0];
    var ix = new Float32Array(NIND), iy = new Float32Array(NIND), iz = new Float32Array(NIND);
    var pt = [0, 0, 0];

    function hill(a, x, n) { return a / (1 + Math.pow(x > 0 ? x : 0, n)); }
    // Which protein shuts gene j, and which gene protein s shuts; −1 for none.
    function repressorOf(j) {
      if (st.circuit === 'sw') return j === 0 ? 1 : j === 1 ? 0 : -1;
      if (st.circuit === 'clock') return (j + 2) % 3;
      return j === 0 ? 0 : -1;
    }
    function targetOf(s) {
      if (st.circuit === 'sw') return s === 0 ? 1 : s === 1 ? 0 : -1;
      if (st.circuit === 'clock') return (s + 1) % 3;
      return s === 0 ? 0 : -1;
    }

    // ── fixed points ──
    // Switch: roots of g(u) = u − f(f(u)), f(x) = α/(1 + xⁿ), found on a log grid and polished by bisection.
    // A fixed point is stable when f′(u)·f′(v) < 1 (eigenvalues −1 ± √(f′(u) f′(v))).
    function analyseSwitch() {
      var a = st.alpha, n = st.n, NG = 600, lo = Math.log(1e-12), hi = Math.log(a * 1.0001), i, k;
      function g(u) { return u - hill(a, hill(a, u, n), n); }
      var prevU = Math.exp(lo), prevG = g(prevU);
      st.nFP = 0; st.nStable = 0;
      for (i = 1; i <= NG && st.nFP < 8; i++) {
        var u = Math.exp(lo + (hi - lo) * i / NG), gu = g(u);
        if (prevG === 0 || prevG * gu < 0) {
          var x0 = prevU, x1 = u, g0 = prevG;
          for (k = 0; k < 70; k++) { var xm = 0.5 * (x0 + x1), gm = g(xm); if (g0 * gm <= 0) x1 = xm; else { x0 = xm; g0 = gm; } }
          var ur = 0.5 * (x0 + x1), vr = hill(a, ur, n);
          var fu = -a * n * Math.pow(ur, n - 1) / Math.pow(1 + Math.pow(ur, n), 2);
          var fv = -a * n * Math.pow(vr, n - 1) / Math.pow(1 + Math.pow(vr, n), 2);
          fpU[st.nFP] = ur; fpV[st.nFP] = vr; fpS[st.nFP] = fu * fv < 1 ? 1 : 0;
          if (fpS[st.nFP]) st.nStable++;
          st.nFP++;
        }
        prevU = u; prevG = gu;
      }
      if (st.nFP === 0) { fpU[0] = fpV[0] = solveSelf(a, n); fpS[0] = 1; st.nFP = 1; st.nStable = 1; }
      st.uLo = fpU[0]; st.uHi = fpU[st.nFP - 1];
      st.alphaC = n > 1 ? n / Math.pow(n - 1, 1 + 1 / n) : Infinity;
      // nullclines for the graph, crowded toward the origin
      var top = a * 1.15;
      for (i = 0; i <= 80; i++) { var w = top * Math.pow(i / 80, 2); ncA[i] = w; ncB[i] = hill(a, w, n); }
    }
    // The level x where x = α/(1 + xⁿ) + a0.
    function solveSelf(a, n, a0) {
      var lo = 0, hi = a + (a0 || 0) + 1, m;
      for (var k = 0; k < 80; k++) { m = 0.5 * (lo + hi); if (m - hill(a, m, n) - (a0 || 0) > 0) hi = m; else lo = m; }
      return 0.5 * (lo + hi);
    }
    // Ring of three: one fixed point p*; small ripples go as e^(λt) with (λ + 1)(λ + β) = β·X·e^(±2πi/3).
    function analyseRing() {
      var a = st.alpha, n = st.n, p = solveSelf(a, n, st.a0);
      st.ps = p;
      st.X = -a * n * Math.pow(p, n - 1) / Math.pow(1 + Math.pow(p, n), 2);
      var c = (1 + BETA) * (1 + BETA) / BETA;
      st.Xc = (-c + Math.sqrt(c * c + 12 * c)) / 3;
      // λ = [−(1+β) + √((1+β)² − 4β(1 − |X|·e^(−iπ/3)))]/2, the root with the larger real part
      var ax = Math.abs(st.X);
      var re = (1 + BETA) * (1 + BETA) - 4 * BETA * (1 - ax * 0.5), im = 4 * BETA * ax * Math.sqrt(3) / 2;
      var mod = Math.sqrt(re * re + im * im), sr = Math.sqrt(Math.max(0, (mod + re) / 2)), si = Math.sqrt(Math.max(0, (mod - re) / 2));
      st.lamRe = (-(1 + BETA) + sr) / 2; st.lamIm = si / 2;
      st.unstable = st.lamRe > 1e-9;
      st.detPer = NaN; st.perDirty = true; st.perWait = 0.3;
    }
    // Period of the noise-free clock, measured on a run of the rate equations (done once the sliders rest).
    function measureDetPeriod() {
      var p = st.ps, i, s, h = 0.1, prev, last = -1, n = 0, sum = 0;
      st.perDirty = false; st.detPer = NaN;
      if (!st.unstable || st.circuit !== 'clock') return;
      var keep = [0, 0, 0], y = new Float64Array(6);
      for (i = 0; i < 3; i++) { keep[i] = kap[i]; kap[i] = 0; }
      y[0] = y[3] = 1.6 * p; y[1] = y[4] = 0.6 * p; y[2] = y[5] = p;
      prev = y[0];
      for (s = 1; s <= 9000; s++) {
        rk4(y, h, 6);
        if (s > 3500 && prev < p && y[0] >= p) {
          var tc = (s - 1 + (p - prev) / (y[0] - prev)) * h;
          if (last >= 0) { sum += tc - last; n++; }
          last = tc;
        }
        prev = y[0];
      }
      for (i = 0; i < 3; i++) kap[i] = keep[i];
      if (n >= 1) st.detPer = sum / n;
    }
    function analyseThermo() {
      var a = st.alpha, n = st.n, xs = solveSelf(a, n);
      st.xs = xs;
      st.fp = n * Math.pow(xs, n) / (1 + Math.pow(xs, n));      // |f′(x*)|
      // time for the noise-free gene to climb from zero to half its level (midpoint rule)
      var x = 0, t = 0, h = xs / (a * 100), k;
      for (k = 0; k < 20000 && x < xs / 2; k++) {
        var xm = x + 0.5 * h * (hill(a, x, n) - x);
        x += h * (hill(a, xm, n) - xm); t += h;
      }
      st.tHalf = t;
    }
    function analyse() {
      st.a0 = st.circuit === 'clock' ? LEAK * st.alpha : 0;
      st.perDirty = false;
      if (st.circuit === 'sw') analyseSwitch();
      else if (st.circuit === 'clock') analyseRing();
      else analyseThermo();
    }

    // ── the noise-free rate equations (the ghost) ──
    function deriv(y, o) {
      var a = st.alpha, n = st.n, i;
      if (st.circuit === 'sw') {
        o[0] = hill(a, y[1], n) - (1 + kap[0]) * y[0];
        o[1] = hill(a, y[0], n) - (1 + kap[1]) * y[1];
      } else if (st.circuit === 'thermo') {
        o[0] = hill(a, y[0], n) - (1 + kap[0]) * y[0];
        o[1] = st.xs - (1 + kap[1]) * y[1];
      } else {
        for (i = 0; i < 3; i++) {
          o[3 + i] = -y[3 + i] + hill(a, y[(i + 2) % 3], n) + st.a0;
          o[i] = BETA * (y[3 + i] - (1 + kap[i]) * y[i]);
        }
      }
    }
    function rk4(y, h, dim) {
      var i;
      deriv(y, k1);
      for (i = 0; i < dim; i++) tmp[i] = y[i] + 0.5 * h * k1[i];
      deriv(tmp, k2);
      for (i = 0; i < dim; i++) tmp[i] = y[i] + 0.5 * h * k2[i];
      deriv(tmp, k3);
      for (i = 0; i < dim; i++) tmp[i] = y[i] + h * k3[i];
      deriv(tmp, k4);
      for (i = 0; i < dim; i++) { y[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]); if (y[i] < 0) y[i] = 0; }
    }
    function advanceGhost(dts) {
      var clock = st.circuit === 'clock', dim = clock ? 6 : 2;
      var hmax = clock ? 0.02 : Math.min(0.02, 0.5 / (1 + st.alpha * st.n / 4));
      if (kap[0] > 0 || kap[1] > 0 || kap[2] > 0) hmax = Math.min(hmax, 0.5 / ((clock ? BETA : 1) * (1 + KNOCK)));
      var nsub = clamp(Math.ceil(dts / hmax), 1, 800), h = dts / nsub;
      for (var i = 0; i < nsub; i++) rk4(det, h, dim);
    }

    // ── the same reactions one molecule at a time (Gillespie's direct method) ──
    // Two genes. mode 0: each is shut by the other's protein. mode 1: gene 0 shuts itself, gene 1 runs at a fixed rate.
    function ssaTwo(mode, span) {
      var a = st.alpha, n = st.n, om = st.om, U = cnt[0], V = cnt[1], t = 0, ev = 0;
      var d0 = 1 + kap[0], d1 = 1 + kap[1];
      var a0 = om * a / (1 + Math.pow((mode ? U : V) / om, n));
      var a2 = mode ? om * st.xs : om * a / (1 + Math.pow(U / om, n));
      while (ev < MAX_EV) {
        var a1 = U * d0, a3 = V * d1, tot = a0 + a1 + a2 + a3;
        if (!(tot > 0)) { t = span; break; }
        var tau = -Math.log(1 - Math.random()) / tot;
        if (t + tau > span) { t = span; break; }
        t += tau; ev++;
        var r = Math.random() * tot;
        if (r < a0) U++;
        else if (r < a0 + a1) { if (U > 0) U--; }
        else if (r < a0 + a1 + a2) { V++; if (!mode) a0 = om * a / (1 + Math.pow(V / om, n)); continue; }
        else { if (V > 0) V--; if (!mode) a0 = om * a / (1 + Math.pow(V / om, n)); continue; }
        if (mode) a0 = om * a / (1 + Math.pow(U / om, n)); else a2 = om * a / (1 + Math.pow(U / om, n));
      }
      cnt[0] = U; cnt[1] = V;
      return t;
    }
    // Three genes in a ring, each with an mRNA stage: twelve reactions.
    function ssaRing(span) {
      var a = st.alpha, n = st.n, om = st.om, a0c = st.a0, c = cnt, pr = prop, t = 0, ev = 0, i, j;
      for (i = 0; i < 3; i++) {
        pr[i] = om * (a / (1 + Math.pow(c[(i + 2) % 3] / om, n)) + a0c);     // make mRNA i
        pr[3 + i] = c[3 + i];                                                 // lose mRNA i
        pr[6 + i] = BETA * c[3 + i];                                          // make protein i
        pr[9 + i] = BETA * c[i] * (1 + kap[i]);                               // lose protein i
      }
      while (ev < MAX_EV) {
        var tot = 0;
        for (i = 0; i < 12; i++) tot += pr[i];
        if (!(tot > 0)) { t = span; break; }
        var tau = -Math.log(1 - Math.random()) / tot;
        if (t + tau > span) { t = span; break; }
        t += tau; ev++;
        var r = Math.random() * tot;
        j = 0;
        while (j < 11 && r >= pr[j]) { r -= pr[j]; j++; }
        if (j < 6) {
          i = j < 3 ? j : j - 3;
          if (j < 3) c[3 + i]++; else if (c[3 + i] > 0) c[3 + i]--;
          pr[3 + i] = c[3 + i]; pr[6 + i] = BETA * c[3 + i];
        } else {
          i = j < 9 ? j - 6 : j - 9;
          if (j < 9) c[i]++; else if (c[i] > 0) c[i]--;
          pr[9 + i] = BETA * c[i] * (1 + kap[i]);
          pr[(i + 1) % 3] = om * (a / (1 + Math.pow(c[i] / om, n)) + a0c);
        }
      }
      return t;
    }

    // ── bookkeeping ──
    function restartStats() {
      st.sN = 0; s1[0] = s1[1] = s1[2] = 0; s2[0] = s2[1] = s2[2] = 0;
      st.warm = st.T + (st.circuit === 'clock' ? 0 : 6);
      st.armed = false; st.lastCross = -1; st.perN = 0; st.perSum = 0; st.perSq = 0;
    }
    function pushHistory() {
      var i = st.hHead, om = st.om, s;
      hT[i] = st.T;
      for (s = 0; s < 3; s++) { hS[s][i] = cnt[s] / om; hD[s][i] = det[s]; }
      st.hHead = (i + 1) % NH;
      if (st.hN < NH) st.hN++;
    }
    // Copies the newest `count` samples of a ring buffer into px, py, oldest first; returns how many.
    function unroll(src, xs, count) {
      var n = Math.min(st.hN, count), start = (st.hHead - n + NH) % NH;
      for (var k = 0; k < n; k++) { var i = (start + k) % NH; px[k] = xs ? xs[i] : hT[i]; py[k] = src[i]; }
      return n;
    }
    function sample() {
      var s, c;
      pushHistory();
      if (st.T < st.warm) return;
      for (s = 0; s < st.nsp; s++) { c = cnt[s]; s1[s] += c; s2[s] += c * c; }
      st.sN++;
    }
    function cv(s) {
      if (st.sN < 20) return NaN;
      var m = s1[s] / st.sN, v = s2[s] / st.sN - m * m;
      return m > 0 ? Math.sqrt(Math.max(0, v)) / m : NaN;
    }
    function meanCount(s) { return st.sN > 0 ? s1[s] / st.sN : NaN; }

    function startState() {
      var om = st.om, i, p;
      for (i = 0; i < 6; i++) { det[i] = 0; cnt[i] = 0; }
      if (st.circuit === 'sw') {
        if (st.nStable >= 2) { det[0] = st.uHi; det[1] = hill(st.alpha, st.uHi, st.n); }
        else { det[0] = st.alpha; det[1] = 0; }
      } else if (st.circuit === 'clock') {
        p = st.ps;
        det[0] = det[3] = 1.6 * p; det[1] = det[4] = 0.6 * p; det[2] = det[5] = p;
      }
      for (i = 0; i < 6; i++) cnt[i] = Math.round(det[i] * om);
      st.side = 1; st.flips = 0;
    }

    // ── drawing the cell ──
    // A point on the leaning DNA loop: angle th, radius r, height zl above the plane of the loop.
    function loopPoint(th, r, zl) {
      var x = r * Math.cos(th), y = r * Math.sin(th), cT = Math.cos(LTILT), sT = Math.sin(LTILT);
      pt[0] = CX + x; pt[1] = CY + y * cT + zl * sT; pt[2] = -y * sT + zl * cT;
    }
    function spawn(i, s) {
      loopPoint(ANG[st.circuit][s] + 0.08, LR, 0.12);
      bx[i] = pt[0]; by[i] = pt[1]; bz[i] = pt[2];
      bvx[i] = (Math.random() - 0.5) * 1.6; bvy[i] = (Math.random() - 0.5) * 1.6; bvz[i] = (Math.random() - 0.5) * 1.2;
      bs[i] = 0.05;
    }
    function scatter(i) {
      var u = Math.random() * 2 - 1, ph = Math.random() * TAU, r = 0.85 * Math.pow(Math.random(), 1 / 3), q = Math.sqrt(1 - u * u);
      bx[i] = CX + AX * r * q * Math.cos(ph); by[i] = CY + AY * r * u; bz[i] = AZ * r * q * Math.sin(ph);
      bvx[i] = bvy[i] = bvz[i] = 0; bs[i] = 1;
    }
    function layout() {
      var c = st.circuit, i;
      for (i = 0; i < 3; i++) {
        var on = i < st.nsp;
        genes[i].visible = on;
        genes[i].rotation.z = ANG[c][i];
        geneLabels[i].visible = on;
        bars[i].visible = ghosts[i].visible = barNames[i].visible = barCounts[i].visible = on;
        if (on) {
          loopPoint(ANG[c][i] + 0.08, LR + 0.62, 0.1);
          geneLabels[i].position.set(pt[0], pt[1], pt[2]);
          setText(geneLabels[i], c === 'thermo' ? (i === 0 ? 'gene: shuts itself' : 'twin: no control') : 'gene ' + NAMES[c][i]);
          setText(barNames[i], NAMES[c][i]);
        }
      }
      links.sw.visible = c === 'sw'; links.clock.visible = c === 'clock'; links.thermo.visible = c === 'thermo';
      setText(titleLabel, c === 'sw' ? 'Switch: U shuts V, V shuts U' : c === 'clock' ? 'Clock: A shuts B, B shuts C, C shuts A' : 'Thermostat: the amber gene shuts itself');
      // beads: fill the cell to the present counts at once
      for (var s = 0; s < 3; s++) {
        shown[s] = s < st.nsp ? Math.min(CAP, Math.round(cnt[s])) : 0;
        docked[s] = 0;
        for (i = 0; i < CAP; i++) { if (i < shown[s]) scatter(s * CAP + i); else bs[s * CAP + i] = 0; }
      }
    }
    function levelScale() {
      return st.circuit === 'thermo' ? 2 * st.xs : st.alpha * 1.05;
    }
    function draw(dt) {
      var c = st.circuit, om = st.om, n = st.n, s, i, j, k, m = beads.instanceMatrix.array;
      var ease = Math.min(1, 8 * dt), kick = Math.sqrt(Math.max(dt, 0)) * 1.3, drag = Math.max(0, 1 - 2 * dt);
      // promoters and genes
      for (j = 0; j < st.nsp; j++) {
        var rp = repressorOf(j), occ = 0;
        if (rp >= 0) { var q = Math.pow(cnt[rp] / om, n); occ = q / (1 + q); }
        masts[j].rotation.y = 1.35 * occ;
        geneMats[j].emissiveIntensity = 0.12 + 0.75 * (1 - occ);
        // repressor beads parked on this promoter
        if (rp >= 0) docked[rp] = Math.min(shown[rp], Math.round(occ * DOCK));
      }
      for (s = 0; s < st.nsp; s++) if (targetOf(s) < 0) docked[s] = 0;
      // beads follow the simulated counts, a few per frame so that bursts can be seen
      for (s = 0; s < 3; s++) {
        var want = s < st.nsp ? Math.min(CAP, Math.round(cnt[s])) : 0, base = s * CAP;
        for (k = 0; k < 4 && shown[s] < want; k++) { spawn(base + shown[s], s); shown[s]++; }
        for (k = 0; k < 8 && shown[s] > want; k++) {
          var last = base + shown[s] - 1, pick = base + docked[s] + Math.floor(Math.random() * Math.max(1, shown[s] - docked[s]));
          if (pick > last) pick = last;
          bx[pick] = bx[last]; by[pick] = by[last]; bz[pick] = bz[last];
          bvx[pick] = bvx[last]; bvy[pick] = bvy[last]; bvz[pick] = bvz[last]; bs[pick] = bs[last];
          bs[last] = 0; shown[s]--;
        }
        if (docked[s] > shown[s]) docked[s] = shown[s];
        var tg = targetOf(s);
        for (k = 0; k < CAP; k++) {
          i = base + k;
          var o = i * 16;
          if (k >= shown[s]) { m[o] = m[o + 5] = m[o + 10] = 0; continue; }
          if (k < docked[s] && tg >= 0) {
            loopPoint(ANG[c][tg] + P_ANG, LR - 0.17 + 0.17 * k, 0.16);
            bx[i] += (pt[0] - bx[i]) * ease; by[i] += (pt[1] - by[i]) * ease; bz[i] += (pt[2] - bz[i]) * ease;
            bvx[i] = bvy[i] = bvz[i] = 0;
          } else if (dt > 0) {
            bvx[i] = bvx[i] * drag + (Math.random() - 0.5) * kick * 2;
            bvy[i] = bvy[i] * drag + (Math.random() - 0.5) * kick * 2;
            bvz[i] = bvz[i] * drag + (Math.random() - 0.5) * kick * 2;
            bx[i] += bvx[i] * dt; by[i] += bvy[i] * dt; bz[i] += bvz[i] * dt;
            var ex = (bx[i] - CX) / (AX * 0.9), ey = (by[i] - CY) / (AY * 0.88), ez = bz[i] / (AZ * 0.88), e = ex * ex + ey * ey + ez * ez;
            if (e > 1) {
              var f = 1 / Math.sqrt(e);
              bx[i] = CX + (bx[i] - CX) * f; by[i] = CY + (by[i] - CY) * f; bz[i] = bz[i] * f;
              bvx[i] *= -0.5; bvy[i] *= -0.5; bvz[i] *= -0.5;
            }
          }
          bs[i] += (1 - bs[i]) * ease;
          m[o] = m[o + 5] = m[o + 10] = bs[i];
          m[o + 12] = bx[i]; m[o + 13] = by[i]; m[o + 14] = bz[i];
        }
      }
      beads.instanceMatrix.needsUpdate = true;
      // the inducer cloud
      var pulsing = kap[0] > 0 || kap[1] > 0 || kap[2] > 0;
      inducers.visible = pulsing;
      pulseLabel.visible = pulsing;
      if (pulsing) {
        var im = inducers.instanceMatrix.array, wob = st.T * 2;
        for (i = 0; i < NIND; i++) {
          im[i * 16 + 12] = ix[i] + 0.12 * Math.sin(wob + i);
          im[i * 16 + 13] = iy[i] + 0.12 * Math.cos(1.3 * wob + 2 * i);
          im[i * 16 + 14] = iz[i];
        }
        inducers.instanceMatrix.needsUpdate = true;
        var who = [];
        for (s = 0; s < st.nsp; s++) if (kap[s] > 0) who.push(c === 'thermo' ? (s === 0 ? 'amber' : 'blue') : NAMES[c][s]);
        setText(pulseLabel, 'inducer pulse: ' + who.join(' and ') + ' knocked out');
      }
      // bars
      var sc = levelScale();
      for (s = 0; s < st.nsp; s++) {
        var hgt = BAR_H * clamp(cnt[s] / om / sc, 0.003, 1.12);
        bars[s].scale.y = hgt;
        bars[s].position.y = BAR_Y0 + hgt / 2;
        ghosts[s].position.y = BAR_Y0 + BAR_H * clamp(det[s] / sc, 0, 1.12);
        barCounts[s].position.y = BAR_Y0 + hgt + 0.22;
      }
      st.labelClock -= dt;
      if (st.labelClock <= 0) {
        st.labelClock = 0.15;
        for (s = 0; s < st.nsp; s++) setText(barCounts[s], String(Math.round(cnt[s])));
        setText(paramLabel, 'α = ' + lvl(st.alpha) + '    n = ' + fmt(st.n, 1) + '    ' + st.om + ' molecules per unit level');
      }
    }

    function readParams(p) {
      var c = p.circuit === 'clock' || p.circuit === 'thermo' ? p.circuit : 'sw';
      var a = Number(Math.pow(10, clamp(num(p.alpha, 1.5), 0, 2.31)).toPrecision(3));
      var n = clamp(num(p.n, 2), 1, 4);
      var om = Math.max(2, Math.round(Math.pow(10, clamp(num(p.size, 1.7), 0.3, 3))));
      var changed = c !== st.circuit ? 2 : (a !== st.alpha || n !== st.n || om !== st.om) ? 1 : 0;
      if (changed === 1 && om !== st.om && st.om > 0) for (var i = 0; i < 6; i++) cnt[i] = Math.round(cnt[i] * om / st.om);
      st.circuit = c; st.alpha = a; st.n = n; st.om = om; st.nsp = c === 'clock' ? 3 : 2;
      return changed;
    }
    function reset(p) {
      st.circuit = '';
      readParams(p);
      analyse();
      st.T = 0; st.hN = 0; st.hHead = 0; st.hNext = 0; st.slow = false; st.labelClock = 0;
      kap[0] = kap[1] = kap[2] = 0; pEnd[0] = pEnd[1] = pEnd[2] = -1;
      st.clicksU = p.pulseU | 0; st.clicksV = p.pulseV | 0;
      startState();
      restartStats();
      pushHistory();
      st.hNext = HDT[st.circuit];
      layout();
      draw(0);
    }

    function update(dt, p) {
      var ch = readParams(p), s;
      if (ch === 2) { reset(p); return; }
      if (ch === 1) { analyse(); restartStats(); st.side = cnt[0] >= cnt[1] ? 1 : -1; }
      if ((p.pulseU | 0) !== st.clicksU) { st.clicksU = p.pulseU | 0; pEnd[0] = st.T + T_PULSE; restartStats(); st.warm = st.T + T_PULSE + 6; }
      if ((p.pulseV | 0) !== st.clicksV) { st.clicksV = p.pulseV | 0; pEnd[1] = st.T + T_PULSE; restartStats(); st.warm = st.T + T_PULSE + 6; }
      if (!(dt > 0)) { draw(0); return; }
      if (st.perDirty) { st.perWait -= dt; if (st.perWait <= 0) measureDetPeriod(); }
      for (s = 0; s < 3; s++) kap[s] = st.T < pEnd[s] ? KNOCK : 0;

      var span = dt * SPEED[st.circuit];
      var done = st.circuit === 'clock' ? ssaRing(span) : ssaTwo(st.circuit === 'thermo' ? 1 : 0, span);
      st.slow = done < span * 0.999;
      if (done > 0) advanceGhost(done);
      st.T += done;

      // the switch: which side is up, and how often it has changed
      if (st.circuit === 'sw' && st.nStable >= 2) {
        var gap = (cnt[0] - cnt[1]) / st.om, need = 0.3 * (st.uHi - st.uLo);
        if (st.side > 0 && gap < -need) { st.side = -1; st.flips++; restartStats(); }
        else if (st.side < 0 && gap > need) { st.side = 1; st.flips++; restartStats(); }
      }
      // the clock: time between upward passes of protein A, with a dead band so that jitter is not counted
      if (st.circuit === 'clock') {
        var pa = cnt[0] / st.om;
        if (pa < 0.7 * st.ps) st.armed = true;
        else if (st.armed && pa > 1.3 * st.ps) {
          st.armed = false;
          if (st.lastCross >= 0) { var per = st.T - st.lastCross; st.perN++; st.perSum += per; st.perSq += per * per; }
          st.lastCross = st.T;
        }
      }
      var guard = 0;
      while (st.T >= st.hNext && guard++ < 8) { sample(); st.hNext += HDT[st.circuit]; }
      if (st.T >= st.hNext) st.hNext = st.T + HDT[st.circuit];
      draw(dt);
    }

    function readout() {
      var c = st.circuit, om = st.om, u = cnt[0] / om, v = cnt[1] / om, w = cnt[2] / om, rows = [];
      var pulsing = kap[0] > 0 || kap[1] > 0 || kap[2] > 0;
      function pc(x) { return x === x ? fmt(100 * x, 1) + ' %' : 'measuring…'; }
      if (c === 'sw') {
        var hi = st.nStable >= 2 ? (st.side > 0 ? 0 : 1) : 0;
        var state = pulsing ? 'inducer pulse under way' : st.nStable < 2 ? 'no memory: both settle at one level' :
          'switch holds ' + (st.side > 0 ? 'U' : 'V') + ' high';
        rows.push(['State', state]);
        rows.push(['Protein levels U, V', lvl(u) + ', ' + lvl(v)]);
        rows.push(['Stable states (fixed-point analysis)', st.nStable + ' of ' + st.nFP + ' fixed point' + (st.nFP > 1 ? 's' : '')]);
        rows.push(['Noise (CV) of ' + (hi ? 'V' : 'U') + '; 1/√N', pc(cv(hi)) + '; ' + pc(1 / Math.sqrt(meanCount(hi)))]);
        rows.push(['Flips so far', String(st.flips)]);
      } else if (c === 'clock') {
        var mp = st.perN >= (st.unstable ? 1 : 3) ? st.perSum / st.perN : NaN;
        var sp = st.perN > 2 ? Math.sqrt(Math.max(0, st.perSq / st.perN - mp * mp)) / mp : NaN;
        rows.push(['State', st.unstable ? 'oscillates, period ' + (mp === mp ? fmt(mp, 1) : st.detPer === st.detPer ? fmt(st.detPer, 1) : '…') + ' mRNA lifetimes' :
          'steady: ripples ' + (st.lamRe < -1e-4 ? 'fade in ' + fmt(-1 / st.lamRe, 0) + ' lifetimes' : 'barely fade')]);
        rows.push(['Protein levels A, B, C', lvl(u) + ', ' + lvl(v) + ', ' + lvl(w)]);
        rows.push(['Stable states (fixed-point analysis)', st.unstable ? '0 of 1: feedback ' + fmt(-st.X, 2) + ' is above ' + fmt(st.Xc, 2) :
          '1 of 1: feedback ' + fmt(-st.X, 2) + ' is below ' + fmt(st.Xc, 2)]);
        rows.push(['Period: measured, noise-free', (mp === mp ? fmt(mp, 1) : st.unstable ? 'measuring…' : 'no steady rhythm') + ', ' +
          (st.unstable ? (st.detPer === st.detPer ? fmt(st.detPer, 1) : 'working…') : 'none (ripples every ' + fmt(TAU / st.lamIm, 1) + ')')]);
        rows.push(['Noise: spread of the period; 1/√N', pc(sp) + '; ' + pc(1 / Math.sqrt(meanCount(0)))]);
      } else {
        rows.push(['State', pulsing ? 'inducer pulse under way' : st.T < 6 ? 'filling up' : 'steady']);
        rows.push(['Levels: self-shutting gene, twin', lvl(u) + ', ' + lvl(v)]);
        rows.push(['Stable states (fixed-point analysis)', '1 of 1 fixed point, at ' + lvl(st.xs)]);
        rows.push(['Noise (CV): gene, twin; 1/√N', pc(cv(0)) + ', ' + pc(cv(1)) + '; ' + pc(1 / Math.sqrt(st.xs * om))]);
        rows.push(['Time to half level: gene, twin', fmt(st.tHalf, st.tHalf < 0.1 ? 3 : 2) + ', 0.69 lifetimes']);
      }
      return rows;
    }

    // ── graphs ──
    function drawSwitch(ctx, w, h) {
      var top = st.alpha * 1.15, i, n;
      var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: top, ymin: 0, ymax: top, xLabel: 'level of U', yLabel: 'level of V', xTicks: 4, yTicks: 4 });
      PW.plotLine(ctx, ax, ncB, ncA, rgba(C.amber, 0.9), 1.5);      // dU/dt = 0: u = f(v)
      PW.plotLine(ctx, ax, ncA, ncB, rgba(C.sky, 0.9), 1.5);        // dV/dt = 0: v = f(u)
      stroke(ctx, ax.X(0), ax.Y(0), ax.X(top), ax.Y(top), 'rgba(163,173,201,0.25)', 1, [3, 3]);
      n = unroll(hD[1], hD[0], 300);
      if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), 'rgba(232,236,244,0.35)', 1);
      n = unroll(hS[1], hS[0], 300);
      if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), css(C.mint), 1.2);
      for (i = 0; i < st.nFP; i++) ring(ctx, ax.X(fpU[i]), ax.Y(fpV[i]), 4, TEXT, !!fpS[i]);
      one[0] = cnt[0] / st.om; two[0] = cnt[1] / st.om;
      PW.plotDots(ctx, ax, one, two, css(C.mint), 3.5);
      note(ctx, 'dU/dt = 0', ax.x1 - 6, ax.y0 + 9, css(C.amber), 'right');
      note(ctx, 'dV/dt = 0', ax.x1 - 6, ax.y0 + 22, css(C.sky), 'right');
      note(ctx, '● stable  ○ unstable', ax.x1 - 6, ax.y0 + 35, TEXT, 'right');
      note(ctx, 'the cell', ax.x1 - 6, ax.y0 + 48, css(C.mint), 'right');
      note(ctx, 'no noise', ax.x1 - 6, ax.y0 + 61, MUTED, 'right');
    }
    function drawSeries(ctx, w, h, span, ymax, yLabel) {
      var t1 = Math.max(st.T, span), t0 = t1 - span;
      return PW.axes(ctx, w, h, { xmin: t0, xmax: t1, ymin: 0, ymax: ymax, xLabel: 'time (' + (st.circuit === 'clock' ? 'mRNA' : 'protein') + ' lifetimes)', yLabel: yLabel, xTicks: 4, yTicks: 4 });
    }
    function drawClock(ctx, w, h) {
      var s, n, i, top = st.ps * 2;
      for (s = 0; s < 3; s++) for (i = 0; i < st.hN; i++) { if (hS[s][i] > top) top = hS[s][i]; if (hD[s][i] > top) top = hD[s][i]; }
      var ax = drawSeries(ctx, w, h, 150, top * 1.12, 'protein level');
      stroke(ctx, ax.x0, ax.Y(st.ps), ax.x1, ax.Y(st.ps), 'rgba(163,173,201,0.45)', 1, [3, 3]);
      for (s = 0; s < 3; s++) {
        n = unroll(hD[s], null, NH);
        if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), rgba(SPC[s], 0.32), 1);
      }
      var tagY = [];
      for (s = 0; s < 3; s++) {
        n = unroll(hS[s], null, NH);
        if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), css(SPC[s]), 1.5);
        // Each curve's letter at its newest end: B and C share a colour under blue-yellow colour blindness.
        if (n > 1) note(ctx, 'ABC'.charAt(s), Math.min(ax.X(px[n - 1]), ax.x1) - 3, endTagY(tagY, ax.Y(py[n - 1]) - 7), css(SPC[s]), 'right');
      }
      note(ctx, 'A', ax.x0 + 8, ax.y0 + 9, css(SPC[0]));
      note(ctx, 'B', ax.x0 + 22, ax.y0 + 9, css(SPC[1]));
      note(ctx, 'C', ax.x0 + 36, ax.y0 + 9, css(SPC[2]));
      note(ctx, 'faint: no noise', ax.x0 + 52, ax.y0 + 9, MUTED);
      note(ctx, 'fixed point', ax.x1 - 6, ax.Y(st.ps) - 7, MUTED, 'right');
    }
    function band(ctx, ax, mean, sd, hex) {
      if (!(mean === mean) || !(sd === sd)) return;
      clipFrame(ctx, ax);
      ctx.fillStyle = rgba(hex, 0.16);
      ctx.fillRect(ax.x0, ax.Y(mean + sd), ax.x1 - ax.x0, ax.Y(mean - sd) - ax.Y(mean + sd));
      ctx.restore();
    }
    function drawThermo(ctx, w, h) {
      var s, n, om = st.om;
      var ax = drawSeries(ctx, w, h, 20, 2 * st.xs, 'protein level');
      for (s = 0; s < 2; s++) band(ctx, ax, meanCount(s) / om, cv(s) * meanCount(s) / om, SPC[s]);
      for (s = 1; s >= 0; s--) {
        n = unroll(hD[s], null, NH);
        if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), 'rgba(232,236,244,0.4)', 1);
        n = unroll(hS[s], null, NH);
        if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), s ? rgba(C.sky, 0.6) : css(C.amber), s ? 1 : 1.6);
      }
      note(ctx, 'shuts itself', ax.x1 - 6, ax.y1 - 36, css(C.amber), 'right');
      note(ctx, 'twin, no control', ax.x1 - 6, ax.y1 - 23, css(C.sky), 'right');
      note(ctx, 'bands: mean ± spread; thin: no noise', ax.x1 - 6, ax.y1 - 10, MUTED, 'right');
    }

    // A curved line in the plane of the loop from one point to another, bowed toward the centre, ending in a
    // short cross bar: the sign for "shuts off".
    function blunt(list, a0, r0, a1, r1, bow) {
      var x0 = r0 * Math.cos(a0), y0 = r0 * Math.sin(a0), x1 = r1 * Math.cos(a1), y1 = r1 * Math.sin(a1);
      var mx = (x0 + x1) / 2 * bow, my = (y0 + y1) / 2 * bow, lx = x0, ly = y0, x, y, k, f;
      for (k = 1; k <= 14; k++) {
        f = k / 14;
        x = (1 - f) * (1 - f) * x0 + 2 * f * (1 - f) * mx + f * f * x1;
        y = (1 - f) * (1 - f) * y0 + 2 * f * (1 - f) * my + f * f * y1;
        list.push(lx, ly, 0.03, x, y, 0.03);
        if (k < 14) { lx = x; ly = y; }
      }
      var dx = x1 - lx, dy = y1 - ly, len = Math.sqrt(dx * dx + dy * dy) || 1;
      list.push(x1 - dy / len * 0.13, y1 + dx / len * 0.13, 0.03, x1 + dy / len * 0.13, y1 - dx / len * 0.13, 0.03);
    }

    PW.addStation({
      n: 45,
      title: 'Gene circuits',
      tagline: 'Genes that switch each other',
      hook: 'Zap one protein away. Will the cell remember it afterwards?',
      readoutCore: 2,
      quest: [
        { ask: 'Zap away the amber protein, then wait until the zap is over.',
          done: function () { return st.circuit === 'sw' && st.nStable >= 2 && st.side < 0 && !(kap[0] > 0 || kap[1] > 0); },
          win: 'The zap is over, yet blue stays on top. Two genes that shut each other off make a memory.' },
        { ask: 'Now choose the Clock circuit and watch the three colours take turns.',
          done: function () { return st.circuit === 'clock' && st.perN >= 1; },
          win: 'Three genes in a ring never settle. Each shuts off the next, so they tick like a clock.' }
      ],
      bet: {
        options: ['Yes, it stays switched', 'No, it springs back', 'It keeps flipping'],
        right: 0,
        miss: 'Many expect the cell to bounce back once the zap ends. Two genes that shut each other off hold the new state instead.',
        after: 1
      },
      notYet: 'Here one cell runs its circuit alone. How do cells side by side end up different, making spots and stripes?',
      notYetAt: 46,
      // No checked task. The one clean law is the 1/√N rule for the noise, but the size slider is a power of ten:
      // "four times the molecules" is 0.6 on it, and saying so takes more words than a task text has. No boundary:
      // where the memory ends (α_c = 2 at n = 2) is one slider moved until the "Stable states" row changes.
      // Sweep: in the switch and the clock only "Stable states" (row 2) is a result 4 s into a run. Row 1 is the
      // noisy levels of one moment, row 3 is still "measuring…", row 4 is the count of flips so far (switch) or still
      // "measuring…" (clock). In the thermostat row 2 always starts with "1 of 1", and the result is row 4, "Time to
      // half level", which comes from the rate equation and is there at once.
      sweep: { rows: function (p) { return p.circuit === 'thermo' ? [4] : [2]; } },
      // Numbers: Switch at the defaults, amber pulse: "switch holds V high", levels U, V 0.02, 31.3 after 10 s of run
      // and 0.02, 32.3 after 20 s: V wanders by about 2.5 % round the fixed point α/(1 + u²) = 31.6.
      // The pulse lasts T_PULSE = 3 protein lifetimes.
      why: {
        q: 'A zap removes the amber protein (U) for 3 lifetimes. Long after it ends, blue (V) stays high, near 32, and amber near zero. Why does amber not come back?',
        options: [
          'The zap damaged the amber gene, so it cannot restart',
          'Blue protein is long-lived and has simply not decayed yet',
          'High blue keeps the amber gene shut, which keeps blue high'
        ],
        answer: 2,
        because: [
          'The gene is unharmed: zap the blue protein and amber comes straight back. The zap only removed protein, and only for 3 lifetimes.',
          'Each protein lasts about one lifetime, and the state holds far longer than that. The blue you see is made afresh all the time.',
          'Yes. Each protein shuts the other\'s gene. With blue high the amber gene stays shut, so nothing holds blue down. The loop keeps itself going.'
        ]
      },
      explore: { title: 'Switches made of genes' },
      level: 'Upper-division',
      law: 'du/dt = α/(1 + vⁿ) − u',
      text: 'A cell holds a loop of DNA. Each gene makes protein beads, and a protein can sit on another gene\'s promoter and shut it off: the flag drops. Two genes that shut each other make a memory. Three in a ring make a clock. One that shuts itself holds its level steady.',
      controls: controls,
      build: function (g) {
        var i, s, k;
        // the cell: a see-through body, a rim that catches the light, a stand
        var bodyMat = PW.mat(C.sky, { rough: 0.35, opacity: 0.1 });
        bodyMat.depthWrite = false;
        var body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), bodyMat);
        body.scale.set(AX, AY, AZ);
        body.position.set(CX, CY, 0);
        body.renderOrder = 3;
        var wallMat = PW.mat(C.mint, { rough: 0.5, opacity: 0.13 });
        wallMat.depthWrite = false; wallMat.side = THREE.BackSide;
        var wall = new THREE.Mesh(body.geometry, wallMat);
        wall.scale.set(AX * 1.03, AY * 1.04, AZ * 1.04);
        wall.position.copy(body.position);
        wall.renderOrder = 2;
        g.add(wall, body);
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.1 });
        var plinth = cyl(1.9, 2.1, 0.14, dark, 32);
        plinth.position.set(CX, 0.07, 0);
        var stem = cyl(0.1, 0.16, CY - AY - 0.1, dark, 12);
        stem.position.set(CX, (CY - AY + 0.1) / 2, 0);
        var cup = cyl(0.5, 0.12, 0.16, dark, 20);
        cup.position.set(CX, CY - AY - 0.02, 0);
        g.add(plinth, stem, cup);
        // small grains inside (ribosomes), one draw call
        var grains = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 4), new THREE.MeshBasicMaterial({ color: C.steel, transparent: true, opacity: 0.45 }), 70);
        var m4 = new THREE.Matrix4();
        for (i = 0; i < 70; i++) {
          var u = Math.random() * 2 - 1, ph = Math.random() * TAU, r = 0.9 * Math.pow(Math.random(), 1 / 3), q = Math.sqrt(1 - u * u);
          m4.makeTranslation(CX + AX * r * q * Math.cos(ph), CY + AY * r * u, AZ * r * q * Math.sin(ph));
          grains.setMatrixAt(i, m4);
        }
        grains.instanceMatrix.needsUpdate = true;
        g.add(grains);
        // a whip at the left end
        var whip = [];
        for (i = 0; i < 22; i++) {
          var xa = CX - AX - i * 0.035, xb = CX - AX - (i + 1) * 0.035;
          whip.push(xa, CY - 0.3 + 0.16 * Math.sin(i * 0.7) - i * 0.02, 0, xb, CY - 0.3 + 0.16 * Math.sin((i + 1) * 0.7) - (i + 1) * 0.02, 0);
        }
        g.add(segments(whip, C.mint, 0.5));

        // the DNA loop with its genes
        loop = new THREE.Group();
        loop.position.set(CX, CY, 0);
        loop.rotation.x = -LTILT;
        g.add(loop);
        loop.add(new THREE.Mesh(new THREE.TorusGeometry(LR, 0.045, 8, 96), PW.mat(C.paper, { rough: 0.5, emissive: 0.25 })));
        loop.add(new THREE.Mesh(new THREE.TorusGeometry(LR, 0.07, 6, 48), new THREE.MeshBasicMaterial({ color: C.steel, wireframe: true, transparent: true, opacity: 0.25 })));
        var blockGeo = new THREE.TorusGeometry(LR, 0.125, 10, 20, 0.6);
        blockGeo.rotateZ(-0.22);
        var promGeo = new THREE.TorusGeometry(LR, 0.09, 8, 8, 0.2);
        promGeo.rotateZ(P_ANG - 0.1);
        var poleGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.6, 6);
        poleGeo.rotateX(Math.PI / 2);
        poleGeo.translate(0, 0, 0.3);
        var flagGeo = new THREE.BoxGeometry(0.02, 0.34, 0.2);
        flagGeo.translate(0, 0.18, 0.49);
        var promMat = PW.mat(C.steel, { rough: 0.5, emissive: 0.3 });
        for (s = 0; s < 3; s++) {
          var gene = new THREE.Group();
          geneMats[s] = PW.mat(SPC[s], { rough: 0.4, emissive: 0.8 });
          gene.add(new THREE.Mesh(blockGeo, geneMats[s]));
          gene.add(new THREE.Mesh(promGeo, promMat));
          var pivot = new THREE.Group();
          pivot.position.set(LR * Math.cos(P_ANG), LR * Math.sin(P_ANG), 0);
          pivot.rotation.z = P_ANG;
          var mast = new THREE.Group();
          mast.add(new THREE.Mesh(poleGeo, promMat));
          mast.add(new THREE.Mesh(flagGeo, PW.mat(SPC[s], { rough: 0.5, emissive: 0.7 })));
          pivot.add(mast);
          gene.add(pivot);
          loop.add(gene);
          genes[s] = gene; masts[s] = mast;
          geneLabels[s] = tag(g, 'gene', 0, 0, 0, 0.22, css(SPC[s]));
        }
        // who shuts whom
        var lk = [];
        blunt(lk, ANG.sw[0] + 0.08, LR - 0.2, ANG.sw[1] + P_ANG, LR - 0.22, 0.25);
        blunt(lk, ANG.sw[1] + 0.08, LR - 0.2, ANG.sw[0] + P_ANG, LR - 0.22, 0.25);
        links.sw = segments(lk, C.paper, 0.55);
        lk = [];
        for (k = 0; k < 3; k++) blunt(lk, ANG.clock[k] + 0.08, LR - 0.2, ANG.clock[(k + 1) % 3] + P_ANG, LR - 0.22, 0.55);
        links.clock = segments(lk, C.paper, 0.55);
        lk = [];
        blunt(lk, ANG.thermo[0] + 0.3, LR - 0.2, ANG.thermo[0] + P_ANG, LR - 0.22, 0.72);
        links.thermo = segments(lk, C.paper, 0.55);
        loop.add(links.sw, links.clock, links.thermo);

        // protein beads: one block of instances per colour
        beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), NB);
        var col = new THREE.Color();
        for (i = 0; i < NB; i++) {
          m4.makeTranslation(CX, CY, 0);
          beads.setMatrixAt(i, m4);
          beads.setColorAt(i, col.setHex(SPC[(i / CAP) | 0]));
        }
        beads.frustumCulled = false;
        g.add(beads);
        inducers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.07), PW.mat(C.violet, { emissive: 0.9 }), NIND);
        for (i = 0; i < NIND; i++) {
          var u2 = Math.random() * 2 - 1, ph2 = Math.random() * TAU, r2 = 0.85 * Math.pow(Math.random(), 1 / 3), q2 = Math.sqrt(1 - u2 * u2);
          ix[i] = CX + AX * r2 * q2 * Math.cos(ph2); iy[i] = CY + AY * r2 * u2; iz[i] = AZ * r2 * q2 * Math.sin(ph2);
          m4.makeTranslation(ix[i], iy[i], iz[i]);
          inducers.setMatrixAt(i, m4);
        }
        inducers.frustumCulled = false;
        inducers.visible = false;
        g.add(inducers);

        // standing bars: how much of each protein, with a white mark for the noise-free level
        var rack = box(1.75, 0.12, 0.5, dark);
        rack.position.set(BAR_X[1], BAR_Y0 - 0.06, BAR_Z);
        var post = box(1.75, BAR_H * 1.12, 0.05, PW.mat(C.ink, { rough: 0.9 }));
        post.position.set(BAR_X[1], BAR_Y0 + BAR_H * 0.56, BAR_Z - 0.2);
        g.add(rack, post);
        var ticks = [];
        for (k = 0; k <= 4; k++) ticks.push(BAR_X[0] - 0.3, BAR_Y0 + BAR_H * k / 4, BAR_Z - 0.17, BAR_X[2] + 0.3, BAR_Y0 + BAR_H * k / 4, BAR_Z - 0.17);
        g.add(segments(ticks, C.steel, 0.4));
        for (s = 0; s < 3; s++) {
          bars[s] = box(0.34, 1, 0.3, PW.mat(SPC[s], { rough: 0.45, emissive: 0.55 }));
          bars[s].position.set(BAR_X[s], BAR_Y0 + 0.5, BAR_Z);
          ghosts[s] = box(0.5, 0.035, 0.36, PW.mat(C.white, { emissive: 0.9 }));
          ghosts[s].position.set(BAR_X[s], BAR_Y0, BAR_Z);
          g.add(bars[s], ghosts[s]);
          barNames[s] = tag(g, 'U', BAR_X[s], BAR_Y0 - 0.32, BAR_Z + 0.3, 0.2, css(SPC[s]));
          barCounts[s] = tag(g, '0', BAR_X[s], BAR_Y0 + 1.3, BAR_Z, 0.19, css(SPC[s]));
        }
        // Voyage: the cell and the two bars every circuit shows are what travel on; the stand and the rack need ground.
        this.anchors = { cell: body, barU: bars[0], barV: bars[1] };
        // Hands on the scene: a tap on the foot of the amber bar (the amber protein) is an inducer pulse on it.
        this.voyageStands = [plinth, stem, cup, rack];
        tag(g, 'molecules', BAR_X[1], BAR_Y0 + BAR_H * 1.12 + 0.55, BAR_Z, 0.22, MUTED);
        tag(g, 'white mark: no noise', BAR_X[1] - 0.15, BAR_Y0 + BAR_H * 1.12 + 0.24, BAR_Z, 0.17, MUTED);

        titleLabel = tag(g, 'Switch', CX, CY + AY + 0.42, 0, 0.3);
        paramLabel = tag(g, 'α', CX, 0.45, 2.3, 0.22, MUTED);
        pulseLabel = tag(g, 'inducer pulse', CX, CY + AY + 0.02, 0.4, 0.22, css(C.violet));
        pulseLabel.visible = false;

        reset(defaults(controls));
      },
      reset: reset,
      update: update,
      readout: readout,
      data: function () {
        // the history as the graphs hold it, oldest first: the cell's levels, then the noise-free ones
        var c = st.circuit, ns = c === 'clock' ? 3 : 2, n = st.hN, start = (st.hHead - n + NH) % NH, k, i, s, r;
        dRows.length = n;
        for (k = 0; k < n; k++) {
          i = (start + k) % NH; r = dRows[k] || (dRows[k] = []); r.length = 1 + 2 * ns; r[0] = hT[i];
          for (s = 0; s < ns; s++) { r[1 + s] = hS[s][i]; r[1 + ns + s] = hD[s][i]; }
        }
        var nm = c === 'clock' ? ['A', 'B', 'C'] : c === 'thermo' ? ['self-shutting gene', 'twin'] : ['U', 'V'];
        var cols = ['time (' + (c === 'clock' ? 'mRNA' : 'protein') + ' lifetimes)'];
        for (s = 0; s < ns; s++) cols.push(nm[s] + ' (level, units of K)');
        for (s = 0; s < ns; s++) cols.push(nm[s] + ' without noise (level, units of K)');
        return { title: 'Protein levels against time', cols: cols, rows: dRows };
      },
      panel: {
        title: 'Phase plane, or levels against time',
        draw: function (ctx, w, h) {
          if (st.circuit === 'sw') drawSwitch(ctx, w, h);
          else if (st.circuit === 'clock') drawClock(ctx, w, h);
          else drawThermo(ctx, w, h);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`P_{\text{free}} = \frac{1}{1 + (R/K)^n} \quad\Longrightarrow\quad \text{making rate} = \frac{\alpha}{1 + r^n}, \qquad r = \frac{R}{K}`,
            note: 'The Hill function. A promoter that needs n repressor molecules at once is free this share of the time. Levels are counted in units of K and time in protein lifetimes.' },
          { tex: String.raw`\frac{du}{dt} = \frac{\alpha}{1+v^n} - u, \qquad \frac{dv}{dt} = \frac{\alpha}{1+u^n} - v`,
            note: 'The switch. Each protein is made at a rate set by the other one and is lost in proportion to its own level.' },
          { tex: String.raw`J = \begin{pmatrix} -1 & f'(v^*) \\ f'(u^*) & -1 \end{pmatrix}, \quad \lambda_\pm = -1 \pm \sqrt{f'(u^*)\,f'(v^*)}, \qquad \text{two stable states} \iff \alpha > \alpha_c = \frac{n}{(n-1)^{1+1/n}}`,
            note: 'Linear stability of a fixed point of the switch, with f(x) = α/(1 + xⁿ). The middle point turns unstable above α_c; that never happens for n = 1.' },
          { tex: String.raw`\frac{dm_i}{dt} = -m_i + \frac{\alpha}{1+p_{i-1}^{\,n}} + \alpha_0, \qquad \frac{dp_i}{dt} = -\beta\,(p_i - m_i), \qquad i = 1,2,3 \ (\text{in a ring})`,
            note: 'The clock (Elowitz and Leibler). Each gene has a messenger stage m and a protein stage p; time is in messenger lifetimes.' },
          { tex: String.raw`\text{oscillates} \iff \frac{(1+\beta)^2}{\beta}\,(4+2X) < 3X^2, \qquad X = -\frac{\alpha\,n\,p^{\,n-1}}{(1+p^n)^2}, \quad p = \frac{\alpha}{1+p^n} + \alpha_0`,
            note: 'The ring has one fixed point p. It loses stability when the feedback slope X is steep enough. Here β = 0.2, so the ring needs |X| > 1.52.' },
          { tex: String.raw`\frac{\sigma_N}{\langle N\rangle} = \frac{1}{\sqrt{\langle N\rangle}} \ \ (\text{no control}), \qquad \frac{\sigma_N^2}{\langle N\rangle} = \frac{1}{1+|f'(x^*)|} \ \ (\text{gene that shuts itself})`,
            note: 'Noise from making and losing molecules one at a time. Negative feedback narrows the spread below the 1/√N rule.' }
        ],
        derive: [
          String.raw`A gene is copied into messenger RNA, and the messenger is read into protein. A repressor protein that sits on the gene's promoter blocks the copying. So the protein level \(x\) obeys "made minus lost": \(\dot x = (\text{making rate}) - x\), with time in units of the protein's lifetime (decay plus dilution as the cell grows).`,
          String.raw`If \(n\) repressors must bind together, \(P + nR \rightleftharpoons PR_n\), equilibrium gives \([PR_n]/[P] = (R/K)^n\). The promoter is free a share \(1/(1+(R/K)^n)\) of the time. This is the Hill function. A larger \(n\) (more cooperation) makes it a sharper on–off step.`,
          String.raw`Switch. The curves \(\dot u = 0\) and \(\dot v = 0\) are the nullclines \(u = f(v)\), \(v = f(u)\); they cross at the fixed points. One is always on the diagonal, \(u = v = s\) with \(s(1+s^n) = \alpha\). The graph draws both curves and marks every crossing.`,
          String.raw`Near a fixed point a small deviation obeys \(\dot{\boldsymbol\delta} = J\boldsymbol\delta\), with eigenvalues \(-1 \pm \sqrt{f'(u^*)f'(v^*)}\). On the diagonal \(|f'(s)| = n s^n/(1+s^n)\). It exceeds 1 when \(s^n > 1/(n-1)\), which is \(\alpha > \alpha_c = n/(n-1)^{1+1/n}\): 2 for \(n = 2\), never for \(n = 1\). Then the middle point is a saddle and the two outer points are stable. The cell remembers which side it was pushed to.`,
          String.raw`One gene that shuts itself: \(\dot x = f(x) - x\). A deviation from the steady level \(x^*\) decays at the rate \(1 + |f'(x^*)|\), faster than the rate 1 of a gene with no control. From empty it starts at the full rate \(\alpha\), far above the steady rate \(x^*\), and reaches half level in a small part of a lifetime (the readout gives the number). The twin needs \(\ln 2 = 0.69\) lifetimes.`,
          String.raw`Clock. In the ring each gene shuts itself only after its signal has gone round three genes and six stages. Delayed negative feedback overshoots. A ripple \(\propto e^{\lambda t}\) obeys \((\lambda+1)(\lambda+\beta) = \beta X e^{\pm 2\pi i/3}\). Putting \(\lambda = i\omega\) gives the threshold above. Because \(|X| = n p^n/(1+p^n) < n\) when the leak is small, \(n = 1\) can never tick. With \(\beta = 0.2\) and leak \(\alpha_0 = \alpha/1000\) (model values), \(n = 2\) needs \(\alpha > 7.5\) and \(n = 3\) needs \(\alpha > 2.05\).`,
          String.raw`Noise. Molecules are made and lost one at a time, at random moments. For a constant making rate the count is Poisson: variance = mean, so the spread over the mean is \(1/\sqrt N\). Negative feedback pulls back fluctuations and divides the variance by \(1 + |f'(x^*)|\). In the switch, noise can carry a small cell over the saddle: it flips by itself.`,
          String.raw`Gillespie's algorithm draws that randomness exactly. With reaction rates \(a_j\) and \(a_0 = \sum a_j\), the wait to the next reaction is \(\tau = \ln(1/r_1)/a_0\) and reaction \(j\) is chosen with probability \(a_j/a_0\). A level \(x\) means \(N = \Omega x\) molecules, where \(\Omega\) is the size slider. The faint curves are the rate equations, the limit \(\Omega \to \infty\). A pulse removes one protein 1000 times faster for 3 time units (model). The cell shows at most 110 beads of each colour.`
        ],
        tryIt: [
          'Switch, defaults (α = 31.6, n = 2). Press the amber pulse, then the blue pulse. Then set n = 1 and pulse again. Expected: amber beads vanish, the flag on the blue gene rises, blue fills the cell, and the state stays "holds V high" after the pulse ends. The blue pulse flips it back. With n = 1 there is 1 of 1 fixed point, both levels wander around 5.1, and a pulse leaves no memory.',
          'Switch with few molecules: α slider 0.50 (α = 3.16), n = 2, size slider 0.70 (5 per unit). Then set size 2.70 (501 per unit). Expected: at the small size the cell flips by itself every 20 lifetimes or so and "Flips so far" climbs, while the faint noise-free track never leaves its corner. At the large size it stays put.',
          'Clock, defaults. Then set size 2.70. Then set α slider 0.30 (α = 2) and n = 3, and bring the size back down. Expected: at first three levels rise and fall in turn, period about 35 mRNA lifetimes against 34.8 noise-free. At size 2.70 the traces lie on the faint curves. With α = 2 and n = 3 the readout says steady, yet at small size the cell keeps wobbling: noise keeps kicking a slowly fading ripple.',
          'Thermostat, defaults. Wait a minute or so, then press both pulse buttons. Expected: before the pulses the amber band is narrower: noise about 5 % for the gene against about 8 % for the twin, which sits on 1/√N = 8.1 %. After them amber is back at half level in about 0.09 lifetimes; the twin takes 0.69.'
        ],
        facts: [
          'François Jacob and Jacques Monod described the lac operon, the first worked-out gene switch, in 1961.',
          'The synthetic toggle switch (Gardner, Cantor and Collins) and the repressilator (Elowitz and Leibler) were both built in E. coli and published in the same issue of Nature in 2000.',
          'Daily body clocks run on feedback loops of this kind: a protein that shuts off its own gene after a delay. The work on the fruit-fly clock won the 2017 Nobel Prize in Physiology or Medicine.',
          'Units here are model units. The clock uses β = 0.2 (the protein lives five times as long as its messenger) and a leak of α/1000. Screen speed: 1.2, 5 and 1 time units per second for the three circuits.'
        ],
        refs: [
          'Alon, An Introduction to Systems Biology',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell',
          'Strogatz, Nonlinear Dynamics and Chaos'
        ],
        hood: {
          model: String.raw`Levels are in units of \(K\), the repressor level that half-shuts a promoter. Switch: \(\dot u = \alpha/(1+v^n) - (1+\kappa_u)\,u\), \(\dot v = \alpha/(1+u^n) - (1+\kappa_v)\,v\). Thermostat: \(\dot x = \alpha/(1+x^n) - (1+\kappa)\,x\), beside a twin made at the constant rate \(x^*\). Clock: \(\dot m_i = -m_i + \alpha/(1+p_{i-1}^{\,n}) + \alpha_0\), \(\dot p_i = \beta\,[m_i - (1+\kappa_i)\,p_i]\), with \(\beta = 0.2\) and \(\alpha_0 = \alpha/1000\). A pulse sets \(\kappa = 1000\) for 3 time units. \(\alpha = 10^{\text{slider}}\), rounded to three figures. One unit of level is \(\Omega = \text{round}(10^{\text{slider}})\) molecules, at least 2.`,
          method: 'The cell is simulated one reaction at a time by Gillespie\'s direct method: four reactions for the switch and the thermostat (make and lose each protein), twelve for the clock (make and lose each mRNA and each protein). A frame advances 1.2, 5 or 1 time units per screen second (switch, clock, thermostat), up to 40,000 reactions; beyond that the cell runs in slow motion. The faint noise-free curves are the rate equations by RK4, in substeps of at most 0.02 time units, shorter when α·n is large or a pulse is on, with levels clipped at zero. Start: the switch on its high-U fixed point, the clock at 1.6, 0.6 and 1 times its fixed point, the thermostat empty. A change of size rescales the counts.',
          observables: 'Fixed points of the switch are the roots of u − f(f(u)) on a 600-point logarithmic grid, polished by 70 bisections; one is stable when f′(u)·f′(v) < 1. The switch has flipped when (U − V)/Ω passes ±0.3 times the gap between the outer fixed points. Noise (CV) comes from samples taken every 0.05 time units (switch) or 0.04 (thermostat), after a warm-up of 6 units, and needs 20 samples. The clock period is the time between upward passes of A through 1.3 times its fixed point after a dip below 0.7 times; its spread is the standard deviation over the mean. The noise-free period is measured on 900 time units of RK4 (step 0.1), skipping the first 350. Time to half level is integrated by the midpoint rule.',
          units: 'Everything is in model units: levels in K, time in protein lifetimes, or mRNA lifetimes for the clock, whose proteins live five times as long. Nothing is tied to minutes or to a real promoter. The scene draws at most 110 beads of each colour. The flags, the DNA loop and the beads sitting on promoters follow the levels; binding to DNA is not simulated as an event.',
          limits: 'A promoter is assumed to follow its repressor at once (the Hill function), so promoter switching adds no noise. The switch and the thermostat have no mRNA stage: proteins are not made in bursts, and the noise comes out near the 1/√N floor, where real cells are noisier. Cell division, growth and differences between cells are left out. The three clock genes are identical. Close to α_c the count of fixed points is exact, but a small cell may hover between states for a long time.',
          open: 'How much of the noise in a real gene comes from the gene itself and how much from the rest of the cell, and what bursts of transcription add, has to be measured gene by gene (Elowitz and others, 2002, opened this). The first repressilator kept poor time; a later version ticks in step for many generations (Potvin-Trottier and others, 2016), and what makes one design so much more regular than another is still being worked out. Building circuits that behave the same in different cells and conditions remains hard.',
          primary: [
            'Gardner, Cantor and Collins, Nature 403, 339 (2000)',
            'Elowitz and Leibler, Nature 403, 335 (2000)',
            'Becskei and Serrano, Nature 405, 590 (2000)',
            'Rosenfeld, Elowitz and Alon, J. Mol. Biol. 323, 785 (2002)',
            'Gillespie, J. Phys. Chem. 81, 2340 (1977)',
            'Elowitz, Levine, Siggia and Swain, Science 297, 1183 (2002)',
            'Potvin-Trottier, Lord, Vinnicombe and Paulsson, Nature 538, 514 (2016)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 46. Patterns ─────────────────────────
  (function () {
    var N = 96, NN = N * N;            // grid points along a side, and in all
    var LD = 4, HX = LD / N;           // side of the wrap-around box in model units, grid spacing
    var A = 0.1;                       // feed of the activator
    var DELTA = 0.02;                  // time step in units of 1/γ
    var RATE = 6;                      // γ·t advanced per second of screen time
    var W = 6.5, K_M = W / LD;         // board width, m; metres per model unit
    var TILT = 26 * DEG, BY = 0.85, CZ = -0.3;
    var HGT = 0.16;                    // metres of rise per unit of u above the even mix
    var M = 48, QMAX = 20, QW = QMAX + 1;   // coarse copy and largest wave count for the spectrum
    var NCV = 121;
    var LX = -4.3, RX = 4.45;          // colour bar and reach dial

    var controls = [
      { key: 'd', label: 'Ratio of the spreading rates d', plain: 'How much faster the fuel spreads', lvl: 1, min: 1, max: 60, hardMax: 100, step: 0.5, value: 30, unit: '' },
      { key: 'gamma', label: 'Domain scale γ', plain: 'Size of the sheet', lvl: 1, min: 50, max: 600, hardMin: 20, hardMax: 2000, step: 10, value: 200, unit: '' },
      { key: 'b', label: 'Feed of the fuel, b', plain: 'Feed of fuel', lvl: 2, min: 0.5, max: 1.6, hardMin: 0.3, hardMax: 2, step: 0.02, value: 0.9, unit: '' },
      { key: 'again', label: 'Start again', lvl: 1, type: 'button' },
      { key: 'start', label: 'Start from', lvl: 2, type: 'select', value: 'noise', options: [
        { value: 'noise', label: 'Random noise' },
        { value: 'poke', label: 'One poke in the middle' },
        { value: 'stripe', label: 'A stripe' }
      ] },
      { key: 'showV', label: 'Show the fuel v instead of the activator u', plain: 'Show the fuel instead', lvl: 2, type: 'toggle', value: false }
    ];

    var u = new Float32Array(NN), v = new Float32Array(NN);
    // cyclic tridiagonal solves (−r, 1 + 2r, −r), factored once per value of r (Sherman–Morrison)
    function Factor() { return { r: -1, a: 0, q: 0, fact: 0, cp: new Float64Array(N), iden: new Float64Array(N), z: new Float64Array(N) }; }
    var FU = Factor(), FV = Factor(), work = new Float64Array(N), rowS = new Float64Array(N);
    var st = {
      b: -1, d: -1, gamma: -1, start: '', clicks: 0, t: 0, tau: 0, acc: 0,
      min: 0, max: 0, mean: 0, uHi: 2, measClock: 0, turn: false, qMeas: NaN, shape: 'flat', labelClock: 0,
      showV: false, snap: true           // the sheet shows v instead of u; the colour scale jumps to its new range
    };
    var th = {
      fu: 0, fv: 0, gu: 0, gv: 0, det: 0, tr: 0, dc: Infinity, hopf: false, band: false, turing: false,
      k2lo: NaN, k2hi: NaN, k2m: NaN, lmax: NaN, boxMax: -Infinity, u0: 1, v0: 1
    };
    var curveK = new Float32Array(NCV), curveL = new Float32Array(NCV), dRows = [];
    var modes = [];                    // wave counts √(m² + n²) that fit the box
    var lut = new Float32Array(256 * 3);
    // spectrum and shape scratch
    var cs = new Float64Array(M * QW), sn = new Float64Array(M * QW);
    var co = new Float64Array(M * M), rre = new Float64Array(M * QW), rim = new Float64Array(M * QW);
    var pw = new Float64Array(64), pk = new Float64Array(64);
    var lab = new Int32Array(NN), stack = new Int32Array(NN);
    var one = [0], two = [0];
    var surf, posAttr, colAttr, statusLabel, barName, barTop, barMark, ringA, ringB, reachLabel, predBar, measBar, predLabel, measLabel;

    (function () {
      var q, i, m, n, seen = {};
      for (q = 0; q <= QMAX; q++) for (i = 0; i < M; i++) { cs[q * M + i] = Math.cos(TAU * q * i / M); sn[q * M + i] = Math.sin(TAU * q * i / M); }
      for (m = 1; m <= QMAX; m++) for (n = 0; n <= m; n++) { var k = m * m + n * n; if (!seen[k]) { seen[k] = 1; modes.push(Math.sqrt(k)); } }
      // colour ramp: deep blue, blue, sea green, amber, cream
      var stops = [[0, 0x0a1238], [0.3, 0x1d4e9e], [0.55, 0x4fc3d9], [0.8, 0xffb547], [1, 0xfff3d6]];
      var ca = new THREE.Color(), cb = new THREE.Color();
      for (i = 0; i < 256; i++) {
        var f = i / 255, k2 = 0;
        while (k2 < stops.length - 2 && f > stops[k2 + 1][0]) k2++;
        var g = (f - stops[k2][0]) / (stops[k2 + 1][0] - stops[k2][0]);
        ca.setHex(stops[k2][1]); cb.setHex(stops[k2 + 1][1]);
        lut[i * 3] = ca.r + (cb.r - ca.r) * g; lut[i * 3 + 1] = ca.g + (cb.g - ca.g) * g; lut[i * 3 + 2] = ca.b + (cb.b - ca.b) * g;
      }
    })();

    // ── the equations ──
    function factor(F, r) {
      var b = 1 + 2 * r, a = -r, gam = -b, i, cp = F.cp, iden = F.iden, z = F.z, den;
      // B = A with its two corner entries moved into a rank-one term; first and last diagonal entries change
      den = b - gam; iden[0] = 1 / den; cp[0] = a / den;
      for (i = 1; i < N; i++) { den = (i === N - 1 ? b - a * a / gam : b) - a * cp[i - 1]; iden[i] = 1 / den; cp[i] = a / den; }
      work[0] = gam * iden[0];
      for (i = 1; i < N; i++) work[i] = ((i === N - 1 ? a : 0) - a * work[i - 1]) * iden[i];
      z[N - 1] = work[N - 1];
      for (i = N - 2; i >= 0; i--) z[i] = work[i] - cp[i] * z[i + 1];
      F.r = r; F.a = a; F.q = a / gam; F.fact = 1 / (1 + z[0] + F.q * z[N - 1]);
    }
    function solveX(f, F) {
      var a = F.a, cp = F.cp, iden = F.iden, z = F.z, q = F.q, fact = F.fact, row, i, o;
      for (row = 0; row < N; row++) {
        o = row * N;
        f[o] = f[o] * iden[0];
        for (i = 1; i < N; i++) f[o + i] = (f[o + i] - a * f[o + i - 1]) * iden[i];
        for (i = N - 2; i >= 0; i--) f[o + i] -= cp[i] * f[o + i + 1];
        var s = (f[o] + q * f[o + N - 1]) * fact;
        for (i = 0; i < N; i++) f[o + i] -= s * z[i];
      }
    }
    function solveY(f, F) {
      var a = F.a, cp = F.cp, iden = F.iden, z = F.z, q = F.q, fact = F.fact, j, i, o, o1, c;
      for (i = 0; i < N; i++) f[i] = f[i] * iden[0];
      for (j = 1; j < N; j++) { o = j * N; o1 = o - N; c = iden[j]; for (i = 0; i < N; i++) f[o + i] = (f[o + i] - a * f[o1 + i]) * c; }
      for (j = N - 2; j >= 0; j--) { o = j * N; o1 = o + N; c = cp[j]; for (i = 0; i < N; i++) f[o + i] -= c * f[o1 + i]; }
      o1 = (N - 1) * N;
      for (i = 0; i < N; i++) rowS[i] = (f[i] + q * f[o1 + i]) * fact;
      for (j = 0; j < N; j++) { o = j * N; c = z[j]; for (i = 0; i < N; i++) f[o + i] -= rowS[i] * c; }
    }
    // One step of u_t = ∇²u + γ(a − u + u²v), v_t = d∇²v + γ(b − u²v).
    // Reaction: the loss terms are taken at the new time, and u gains exactly what v gives up, so nothing can run away.
    // Diffusion: fully implicit, one direction after the other. Stable for any d; the explicit limit would be dt ≤ h²/4d.
    function step() {
      var gamma = st.gamma, dt = DELTA / gamma, rU = dt / (HX * HX), rV = st.d * rU, i;
      if (rU !== FU.r) factor(FU, rU);
      if (rV !== FV.r) factor(FV, rV);
      var da = DELTA * A, db = DELTA * st.b, inv = 1 / (1 + DELTA);
      for (i = 0; i < NN; i++) {
        var ui = u[i], uu = ui * ui, vn = (v[i] + db) / (1 + DELTA * uu);
        v[i] = vn;
        u[i] = (ui + da + DELTA * uu * vn) * inv;
      }
      solveX(u, FU); solveY(u, FU); solveX(v, FV); solveY(v, FV);
      st.t += dt; st.tau += DELTA;
    }
    function seed() {
      var b = st.b, u0 = A + b, v0 = b / (u0 * u0), kind = st.start, i, x, y, e;
      for (i = 0; i < NN; i++) {
        x = (i % N) - N / 2 + 0.5; y = ((i / N) | 0) - N / 2 + 0.5;
        if (kind === 'poke') e = 0.5 * Math.exp(-(x * x + y * y) / 18) + 0.001 * (2 * Math.random() - 1);
        else if (kind === 'stripe') e = 0.5 * Math.exp(-x * x / 18) + 0.001 * (2 * Math.random() - 1);
        else e = 0.01 * (2 * Math.random() - 1);
        u[i] = u0 * (1 + e);
        v[i] = v0 * (kind === 'noise' ? 1 + 0.01 * (2 * Math.random() - 1) : 1);
      }
      st.t = 0; st.tau = 0; st.acc = 0; st.qMeas = NaN; st.shape = 'flat'; st.measClock = 0.4; st.turn = false;
      st.uHi = 2 * u0; st.snap = true;
    }

    // ── linear theory about the even mix ──
    function lam(k2) {
      var g = th.gamma, d = th.d;
      var T = g * th.tr - (1 + d) * k2, D = d * k2 * k2 - g * (d * th.fu + th.gv) * k2 + g * g * th.det, disc = T * T - 4 * D;
      return disc >= 0 ? 0.5 * (T + Math.sqrt(disc)) : 0.5 * T;
    }
    function theory() {
      var b = st.b, d = st.d, g = st.gamma, s = A + b, i, m, n;
      th.gamma = g; th.d = d;
      th.u0 = s; th.v0 = b / (s * s);
      th.fu = (b - A) / s; th.fv = s * s; th.gu = -2 * b / s; th.gv = -s * s;
      th.det = th.fu * th.gv - th.fv * th.gu; th.tr = th.fu + th.gv;
      // d_c: the larger root of (d f_u + g_v)² = 4 d det
      var qa = th.fu * th.fu, qb = 2 * th.fu * th.gv - 4 * th.det, qc = th.gv * th.gv;
      th.dc = th.fu > 0 ? (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa) : Infinity;
      var e = d * th.fu + th.gv;
      th.hopf = th.tr >= 0;
      th.band = th.det > 0 && e > 0 && e * e > 4 * d * th.det;
      th.turing = th.band && !th.hopf;
      th.k2lo = th.k2hi = th.k2m = th.lmax = NaN;
      if (th.band) {
        var root = Math.sqrt(e * e - 4 * d * th.det);
        th.k2lo = g * (e - root) / (2 * d); th.k2hi = g * (e + root) / (2 * d);
        th.k2m = d > 1 ? g / (d - 1) * ((d + 1) * Math.sqrt(-th.fv * th.gu / d) - th.fu + th.gv) : NaN;
        if (!(th.k2m > th.k2lo && th.k2m < th.k2hi)) th.k2m = 0.5 * (th.k2lo + th.k2hi);
        th.lmax = lam(th.k2m);
      }
      // the fastest ripple that fits the box, on the grid the simulation uses
      th.boxMax = -Infinity;
      for (m = 1; m <= 24; m++) for (n = 0; n <= m; n++) {
        var sx = Math.sin(Math.PI * m / N), sy = Math.sin(Math.PI * n / N), l = lam(4 / (HX * HX) * (sx * sx + sy * sy));
        if (l > th.boxMax) th.boxMax = l;
      }
      var kmax = 1.1 * Math.sqrt(g);
      for (i = 0; i < NCV; i++) { curveK[i] = kmax * i / (NCV - 1); curveL[i] = lam(curveK[i] * curveK[i]); }
    }
    function predicted() { return th.band && th.lmax > 0 ? TAU / Math.sqrt(th.k2m) : NaN; }
    function measured() { return st.qMeas === st.qMeas && st.max - st.min > 0.05 ? LD / st.qMeas : NaN; }

    // ── measuring the pattern ──
    // Power spectrum of a 48 × 48 copy by direct sums; the wave count is the power-weighted mean around the peak ring.
    function spectrum() {
      var i, j, q, p, mean = 0, a;
      for (j = 0; j < M; j++) for (i = 0; i < M; i++) {
        a = 0.25 * (u[2 * j * N + 2 * i] + u[2 * j * N + 2 * i + 1] + u[(2 * j + 1) * N + 2 * i] + u[(2 * j + 1) * N + 2 * i + 1]);
        co[j * M + i] = a; mean += a;
      }
      mean /= M * M;
      for (i = 0; i < M * M; i++) co[i] -= mean;
      for (i = 0; i < 64; i++) { pw[i] = 0; pk[i] = 0; }
      for (j = 0; j < M; j++) for (q = 0; q <= QMAX; q++) {
        var re = 0, im = 0;
        for (i = 0; i < M; i++) { a = co[j * M + i]; re += a * cs[q * M + i]; im -= a * sn[q * M + i]; }
        rre[j * QW + q] = re; rim[j * QW + q] = im;
      }
      for (q = 0; q <= QMAX; q++) for (p = -QMAX; p <= QMAX; p++) {
        if (q === 0 && p <= 0) continue;
        var pa = p < 0 ? -p : p, sg = p < 0 ? -1 : 1, re2 = 0, im2 = 0;
        for (j = 0; j < M; j++) {
          var c = cs[pa * M + j], s = -sg * sn[pa * M + j], ar = rre[j * QW + q], ai = rim[j * QW + q];
          re2 += ar * c - ai * s; im2 += ar * s + ai * c;
        }
        var P = re2 * re2 + im2 * im2, kk = Math.sqrt(q * q + p * p), bin = Math.round(kk);
        if (bin < 64) { pw[bin] += P; pk[bin] += P * kk; }
      }
      var best = 1, bv = -1, sP = 0, sK = 0;
      for (i = 1; i <= QMAX; i++) if (pw[i] > bv) { bv = pw[i]; best = i; }
      for (i = Math.max(1, best - 1); i <= Math.min(QMAX, best + 1); i++) { sP += pw[i]; sK += pk[i]; }
      return sP > 0 ? sK / sP : NaN;
    }
    // Roundness of the patches on one side of the mid level: 4π·area/edge², weighted by area. About 0.6 for dots, near 0 for bands.
    function roundness(high) {
      var mid = 0.5 * (st.min + st.max), i, s0, ncomp = 0, sumC = 0, sumA = 0;
      for (i = 0; i < NN; i++) lab[i] = ((u[i] > mid) === high) ? 0 : -1;
      for (s0 = 0; s0 < NN; s0++) {
        if (lab[s0] !== 0) continue;
        ncomp++;
        var top = 0, area = 0, edge = 0;
        stack[top++] = s0; lab[s0] = ncomp;
        while (top > 0) {
          var c = stack[--top], x = c % N, y = (c / N) | 0, k, nb;
          area++;
          for (k = 0; k < 4; k++) {
            nb = k === 0 ? y * N + (x + 1) % N : k === 1 ? y * N + (x + N - 1) % N : k === 2 ? ((y + 1) % N) * N + x : ((y + N - 1) % N) * N + x;
            if (lab[nb] === -1) edge++;
            else if (lab[nb] === 0) { lab[nb] = ncomp; stack[top++] = nb; }
          }
        }
        sumC += (edge > 0 ? Math.min(1, 4 * Math.PI * area / (edge * edge)) : 1) * area; sumA += area;
      }
      return sumA > 0 ? sumC / sumA : 0;
    }
    // Wavelength and shape are measured on alternate turns, so that neither frame is long.
    function measure() {
      if (!(st.max - st.min > 0.05)) { st.qMeas = NaN; st.shape = 'flat'; return; }
      st.turn = !st.turn;
      if (st.turn) { st.qMeas = spectrum(); return; }
      var hi = roundness(true);
      if (hi > 0.45) st.shape = 'spots';
      else if (roundness(false) > 0.45) st.shape = 'holes';
      else st.shape = hi < 0.2 ? 'stripes' : 'spots and stripes';
    }

    // ── drawing ──
    function render(dt) {
      var pos = posAttr.array, col = colAttr.array, u0 = th.u0, i, j, idx, x, mn = Infinity, mx = -Infinity, sum = 0;
      for (idx = 0; idx < NN; idx++) { x = u[idx]; if (x < mn) mn = x; if (x > mx) mx = x; sum += x; }
      st.min = mn; st.max = mx; st.mean = sum / NN;
      // What the sheet shows: the activator u, or the fuel v on request. Everything measured stays on u.
      var f = st.showV ? v : u, f0 = st.showV ? th.v0 : u0, hg = st.showV ? 3 * HGT : HGT, fmx = mx;
      if (st.showV) { fmx = -Infinity; for (idx = 0; idx < NN; idx++) if (v[idx] > fmx) fmx = v[idx]; }
      var want = st.showV ? Math.max(1.2 * f0, fmx) : Math.max(2 * u0, mx);
      st.uHi += (want - st.uHi) * (dt > 0 && !st.snap ? Math.min(1, 3 * dt) : 1);
      st.snap = false;
      var sc = 255 / st.uHi;
      for (j = 0; j < N; j++) {
        var up = j > 0 ? -N : NN - N, dn = j < N - 1 ? N : N - NN;
        for (i = 0; i < N; i++) {
          idx = j * N + i; x = f[idx];
          var li = (x * sc) | 0;
          li = (li < 0 ? 0 : li > 255 ? 255 : li) * 3;
          var sh = 1 + 0.12 * ((f[i < N - 1 ? idx + 1 : idx + 1 - N] - f[i > 0 ? idx - 1 : idx - 1 + N]) + (f[idx + dn] - f[idx + up]));
          sh = sh < 0.75 ? 0.75 : sh > 1.3 ? 1.3 : sh;
          col[idx * 3] = lut[li] * sh; col[idx * 3 + 1] = lut[li + 1] * sh; col[idx * 3 + 2] = lut[li + 2] * sh;
          var z = hg * (x - f0);
          pos[idx * 3 + 2] = z < -0.25 ? -0.25 : z > 1 ? 1 : z;
        }
      }
      posAttr.needsUpdate = true; colAttr.needsUpdate = true;

      st.labelClock -= dt;
      if (st.labelClock > 0 && dt > 0) return;
      st.labelClock = 0.25;
      var d = st.d, txt;
      if (th.hopf) txt = 'b = ' + fmt(st.b, 2) + ': the even mix swings as a whole' + (th.boxMax > 0 && th.band ? ', and ripples grow' : '');
      else if (th.turing) txt = 'd = ' + fmt(d, 1) + ' > d_c = ' + fmt(th.dc, 1) + (th.boxMax > 0 ? ': ripples grow' : ': no ripple fits the box');
      else txt = 'd = ' + fmt(d, 1) + ' < d_c = ' + fmt(th.dc, 1) + ': the even mix is stable';
      setText(statusLabel, txt);
      setText(barName, st.showV ? 'fuel v' : 'activator u');
      setText(barTop, (st.showV ? 'v = ' : 'u = ') + fmt(st.uHi, st.showV ? 2 : 1));
      barMark.position.y = 1.7 + 3 * clamp(f0 / st.uHi, 0, 1);
      var rb = 0.13 * Math.sqrt(d);
      ringB.scale.set(rb, rb, 1);
      setText(reachLabel, '√d = ' + fmt(Math.sqrt(d), 1) + ' : 1');
      var lp = predicted(), lm = measured();
      predBar.visible = lp === lp;
      if (lp === lp) { predBar.scale.x = Math.min(W, lp * K_M); }
      setText(predLabel, lp === lp ? 'fastest ripple: wavelength ' + fmt(lp, 2) : 'no ripple can grow');
      measBar.visible = lm === lm;
      if (lm === lm) { measBar.scale.x = Math.min(W, lm * K_M); }
      setText(measLabel, lm === lm ? 'pattern: wavelength ' + fmt(lm, 2) : 'no pattern yet');
    }

    function readParams(p) {
      var b = clamp(num(p.b, 0.9), 0.3, 2), d = clamp(num(p.d, 30), 1, 100), g = clamp(num(p.gamma, 200), 20, 2000);
      var changed = b !== st.b || d !== st.d || g !== st.gamma;
      st.b = b; st.d = d; st.gamma = g;
      return changed;
    }
    function reset(p) {
      readParams(p);
      st.start = p.start === 'poke' || p.start === 'stripe' ? p.start : 'noise';
      st.clicks = p.again | 0;
      st.showV = !!p.showV;
      theory();
      seed();
      st.labelClock = 0;
      render(0);
    }
    function update(dt, p) {
      var changed = readParams(p), i;
      var start = p.start === 'poke' || p.start === 'stripe' ? p.start : 'noise';
      if (changed) {
        theory();
        // A sheet that has gone perfectly even holds nothing for a ripple to grow from: single precision has rounded
        // the last of the noise away. A real mix is never that even, so a change of setting stirs 1 % of noise back in.
        if (st.max - st.min < 1e-3) for (i = 0; i < NN; i++) { u[i] *= 1 + 0.01 * (2 * Math.random() - 1); v[i] *= 1 + 0.01 * (2 * Math.random() - 1); }
      }
      if (start !== st.start || (p.again | 0) !== st.clicks) { st.start = start; st.clicks = p.again | 0; seed(); }
      if (!!p.showV !== st.showV) { st.showV = !!p.showV; st.snap = true; st.labelClock = 0; }
      if (!(dt > 0)) { render(0); return; }
      st.acc += dt * RATE / DELTA;
      var n = Math.min(12, Math.floor(st.acc));
      st.acc = st.acc - n > 2 ? 0 : st.acc - n;
      for (i = 0; i < n; i++) step();
      if (!(u[0] === u[0]) || !(u[NN >> 1] === u[NN >> 1])) seed();
      st.measClock -= dt;
      if (st.measClock <= 0) { st.measClock = 0.4; measure(); }
      render(dt);
    }

    PW.addStation({
      n: 46,
      title: 'Patterns',
      tagline: 'Spots and stripes from nothing',
      hook: 'Can spots and stripes grow out of a perfectly even mix?',
      readoutCore: 2,
      quest: [
        { ask: 'Make the fuel spread faster, bit by bit, until a pattern grows.',
          done: function () { return th.turing && th.boxMax > 0 && st.shape !== 'flat' && st.max - st.min > 0.5; },
          win: 'Spots from an even mix! Each spot eats the fuel around it, so the next must grow further off.' },
        { ask: 'Now make the sheet much bigger and press Start again.',
          done: function () { var lm = measured(); return st.gamma >= 400 && st.max - st.min > 0.5 && lm === lm && lm < 0.72; },
          win: 'A bigger sheet grows more spots, not bigger ones. The chemistry sets how far apart they sit.' }
      ],
      bet: {
        options: ['Only in living things', 'No, they need a plan', 'Yes, from tiny jiggles'],
        right: 2,
        miss: 'Many think a pattern needs a plan, a mould or life itself. Here two chemicals grow ripples alone once the fuel spreads fast enough.',
        after: 1
      },
      notYet: 'This chemistry shows how stripes can form. It cannot say why a zebra ended up with them at all.',
      notYetAt: 48,
      tasks: [
        // Anchor and scale. The fastest ripple's wavelength is 2π/k_m with k_m² ∝ γ, so it goes as 1/√γ exactly:
        // 0.99 at γ = 200 (readout, d = 30, b = 0.9), 1.99 at γ = 50 (a quarter: twice), 0.66 at γ = 450 (nine
        // quarters: two thirds). The number asked is the linear-theory one, not the measured pattern, which is 10 to
        // 15 % shorter and still forming. The screen shows it only for the γ that is set.
        // No boundary task: the natural one, a pattern at the lowest d, does not play. Close to d_c nothing grows in
        // 150 s (d = 7.5 at b = 0.78 or 0.80, d = 8 at b = 0.84: contrast still 0.00), and further above d_c it is
        // the quest's own step.
        { text: 'At d = 30, b = 0.9 and γ = 200 the fastest ripple has wavelength 0.99. Change only the domain scale γ, as below: what wavelength now?',
          hint: 'γ grows as the side of the sheet squared, and the sheet is always 4 units wide here. Ask what that does to a spacing the chemistry fixes.',
          guess: { tol: 0.1,
            value: function () { var l = predicted(); return l === l ? l : null; },
            from: { d: 30, gamma: 200, b: 0.9 },
            then: [{ d: 30, gamma: 50, b: 0.9 }, { d: 30, gamma: 450, b: 0.9 }],
            how: 'The real spacing is fixed and γ goes as the sheet\'s side squared. In sheet units wavelength goes as 1/√γ: a quarter of γ, twice 0.99; nine quarters, two thirds.',
            wrong: [
              // In step with 1/γ where the law has 1/√γ: λ·√(200/γ) is 0.99 × 200/γ.
              { value: function () { var l = predicted(); return l === l && st.gamma !== 200 ? l * Math.sqrt(200 / st.gamma) : null; },
                say: 'That takes the wavelength as one over γ. γ counts area, not length: the sheet\'s side goes as √γ, and so does the number of ripples across it.' },
              // The wavelength at γ = 200 again: λ·√(γ/200).
              { value: function () { var l = predicted(); return l === l && st.gamma !== 200 ? l * Math.sqrt(st.gamma / 200) : null; },
                say: 'In real units the spacing does stay the same. But lengths here are in sheet units, and γ has changed the size of the sheet.' }
            ] } }
      ],
      // Sweep: the fastest ripple (row 2) is a result. Contrast (row 3) is still growing 4 s into a run.
      sweep: { rows: [2] },
      // Numbers: readout at the defaults, "unstable: d = 30.0 > d_c = 8.57"; at d = 5, "stable: d = 5.0 < d_c = 8.57".
      why: {
        q: 'With the fuel spreading 30 times faster than the activator (d = 30), the even mix breaks into spots. At d = 5 it stays even. Why does fast fuel make spots?',
        options: [
          'The two chemicals repel and separate, like oil and water',
          'Each spot drains fuel from a wide ring, starving new spots nearby',
          'The starting noise already holds the spots; they simply grow'
        ],
        answer: 1,
        because: [
          'They do not repel: the activator feeds on the fuel. Where a spot stands, the fuel has been eaten low, not pushed away.',
          'Yes. A bump of u feeds itself, and fast fuel flows in from far around. That ring is left too poor for another spot, which sets the spacing.',
          'The noise only starts it. Press Start again: the spots land elsewhere, at the same spacing. And at d = 5 the same noise fades away.'
        ]
      },
      explore: { start: { d: 4 } },
      level: 'Upper-division',
      law: 'u_t = ∇²u + γ(a − u + u²v)',
      text: 'Two chemicals react and spread across a sheet. One makes more of itself by using up the other, a fuel that spreads much faster. Start from an even mix with a little noise. If the spreading rates differ enough, spots or stripes grow by themselves, and the chemistry sets their spacing.',
      controls: controls,
      build: function (g) {
        var half = W / 2, by = BY + half * Math.cos(TILT), i, k;
        var board = new THREE.Group();
        board.position.set(0, by, CZ);
        board.rotation.x = -TILT;
        g.add(board);
        var back = box(W + 0.36, W + 0.36, 0.14, PW.mat(C.ink, { rough: 0.9 }));
        back.position.z = -0.34;
        board.add(back);
        var rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W + 0.36, W + 0.36, 0.14)),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.7 }));
        rim.position.z = -0.34;
        board.add(rim);

        var geo = new THREE.PlaneGeometry(W, W, N - 1, N - 1);
        posAttr = geo.attributes.position;
        posAttr.setUsage(THREE.DynamicDrawUsage);
        colAttr = new THREE.BufferAttribute(new Float32Array(NN * 3), 3);
        colAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('color', colAttr);
        surf = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }));
        surf.frustumCulled = false;
        board.add(surf);

        // easel: a ledge under the board and legs behind it
        var wood = PW.mat(C.slate, { rough: 0.75 });
        var ledgeZ = CZ + half * Math.sin(TILT) + 0.05;
        var ledge = box(W + 0.8, 0.14, 0.5, wood);
        ledge.position.set(0, BY - 0.2, ledgeZ);
        g.add(ledge);
        var ty = by + 0.55 * half * Math.cos(TILT), tz = CZ - 0.55 * half * Math.sin(TILT) - 0.4;
        var struts = [strut(-2.4, ty, tz, -2.4, 0, -3.4, 0.14, wood), strut(2.4, ty, tz, 2.4, 0, -3.4, 0.14, wood),
          strut(-2.4, BY - 0.2, ledgeZ, -2.4, 0, ledgeZ, 0.14, wood), strut(2.4, BY - 0.2, ledgeZ, 2.4, 0, ledgeZ, 0.14, wood)];
        g.add(struts[0], struts[1]);
        g.add(struts[2], struts[3]);
        // a ruler along the ledge: the box is 4 units wide
        var ticks = [], fz = ledgeZ + 0.26;
        for (k = 0; k <= 4; k++) {
          ticks.push(-half + k * K_M, BY - 0.13, fz, -half + k * K_M, BY - 0.33, fz);
          tag(g, String(k), -half + k * K_M, BY - 0.48, fz, 0.17, MUTED);
        }
        ticks.push(-half, BY - 0.23, fz, half, BY - 0.23, fz);
        g.add(segments(ticks, C.steel, 0.8));

        // wavelength bars in front: what linear theory picks, and what the pattern has
        predBar = box(1, 0.07, 0.07, PW.mat(C.amber, { emissive: 0.8 }));
        predBar.position.set(0, 0.2, 2.05);
        measBar = box(1, 0.07, 0.07, PW.mat(C.mint, { emissive: 0.8 }));
        measBar.position.set(0, 0.2, 2.75);
        g.add(predBar, measBar);
        predLabel = tag(g, 'fastest ripple', 0, 0.42, 2.05, 0.19, css(C.amber));
        measLabel = tag(g, 'pattern', 0, 0.42, 2.75, 0.19, css(C.mint));

        // colour bar on the left
        var z = 0.5;
        var cgeo = new THREE.PlaneGeometry(0.3, 3, 1, 32), cc = new Float32Array(33 * 2 * 3);
        for (i = 0; i <= 32; i++) for (k = 0; k < 2; k++) {
          var li = Math.round(255 * (1 - i / 32)) * 3, o = (i * 2 + k) * 3;
          cc[o] = lut[li]; cc[o + 1] = lut[li + 1]; cc[o + 2] = lut[li + 2];
        }
        cgeo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
        var cbar = new THREE.Mesh(cgeo, new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }));
        cbar.position.set(LX, 3.2, z);
        var cback = box(0.44, 3.14, 0.08, PW.mat(C.ink, { rough: 0.9 }));
        cback.position.set(LX, 3.2, z - 0.06);
        var cpost = box(0.1, 1.7, 0.1, wood);
        cpost.position.set(LX, 0.85, z - 0.08);
        barMark = box(0.56, 0.035, 0.1, PW.mat(C.white, { emissive: 0.9 }));
        barMark.position.set(LX, 3.2, z + 0.02);
        g.add(cbar, cback, cpost, barMark);
        barName = tag(g, 'activator u', LX, 5.42, z, 0.2);
        barTop = tag(g, 'u = 2.0', LX, 5.02, z, 0.2, MUTED);
        tag(g, '0', LX, 1.5, z, 0.2, MUTED);
        tag(g, 'even mix', LX + 0.1, 2.9, z + 0.3, 0.15, MUTED);

        // reach dial on the right: how far each chemical spreads in the same time
        var dial = cyl(1.12, 1.12, 0.06, PW.mat(C.ink, { rough: 0.9 }), 40);
        dial.rotation.x = Math.PI / 2;
        dial.position.set(RX, 3.3, z - 0.05);
        var dpost = box(0.1, 2.2, 0.1, wood);
        dpost.position.set(RX, 1.1, z - 0.1);
        g.add(dial, dpost);
        var circle = [];
        for (i = 0; i < 64; i++) circle.push(Math.cos(TAU * i / 64), Math.sin(TAU * i / 64), 0, Math.cos(TAU * (i + 1) / 64), Math.sin(TAU * (i + 1) / 64), 0);
        ringA = segments(circle, C.amber, 1);
        ringA.position.set(RX, 3.3, z);
        ringA.scale.set(0.13, 0.13, 1);
        ringB = segments(circle, C.sky, 1);
        ringB.position.set(RX, 3.3, z);
        g.add(ringA, ringB);
        tag(g, 'reach in the same time', RX - 0.1, 4.92, z, 0.17);
        tag(g, 'fuel v', RX - 0.45, 4.62, z, 0.17, css(C.sky));
        tag(g, 'activator u', RX + 0.5, 4.62, z, 0.17, css(C.amber));
        reachLabel = tag(g, '√d = 5.5 : 1', RX, 1.92, z, 0.2, MUTED);
        // Voyage: the pattern is a vertex-coloured sheet, so its dark backing travels on, with the dial and the
        // amber bar of the fastest ripple when theory predicts one. The easel legs and posts need ground.
        this.anchors = function () {
          var a = { board: back, dial: dial };
          if (predBar.visible) a.fastest = predBar;
          return a;
        };
        this.voyageStands = struts.concat([cpost, dpost]);

        statusLabel = tag(g, 'd', 0, BY + W * Math.cos(TILT) + 0.42, CZ - half * Math.sin(TILT), 0.26);

        // The still frame shows a pattern: three ripples at 120° that fit the box, grown for a moment.
        // Stepping onto the island starts again from noise.
        reset(defaults(controls));
        for (i = 0; i < NN; i++) {
          var px = TAU * (i % N) / N, py = TAU * ((i / N) | 0) / N;
          u[i] = th.u0 * (1 + 0.25 * (Math.cos(4 * px) + Math.cos(2 * px + 4 * py) + Math.cos(-2 * px + 4 * py)));
          v[i] = th.v0;
        }
        for (i = 0; i < 150; i++) step();
        render(0);
        measure(); measure();
        st.labelClock = 0;
        render(0);
      },
      reset: reset,
      update: update,
      readout: function () {
        var lp = predicted(), lm = measured(), flat;
        if (th.hopf) flat = 'swings as a whole: f_u + g_v > 0' + (th.band && th.boxMax > 0 ? '; ripples grow too' : '');
        else if (th.turing) flat = th.boxMax > 0 ? 'unstable: d = ' + fmt(st.d, 1) + ' > d_c = ' + fmt(th.dc, 2) : 'd > d_c = ' + fmt(th.dc, 2) + ', but no ripple fits the box';
        else flat = 'stable: d = ' + fmt(st.d, 1) + ' < d_c = ' + fmt(th.dc, 2);
        return [
          ['Shape', st.shape === 'flat' ? 'uniform' : st.shape],
          ['Even mix', flat],
          ['Wavelength: fastest ripple, pattern', (lp === lp ? fmt(lp, 2) : 'none') + ', ' + (lm === lm ? fmt(lm, 2) : 'none yet')],
          ['Contrast (max − min of u)', fmt(st.max - st.min, 2)],
          ['Time', 't = ' + fmt(st.t, st.t < 10 ? 3 : 1) + '  (γt = ' + fmt(st.tau, 0) + ')']
        ];
      },
      data: function () {
        return { title: 'Growth rate of each ripple', cols: ['wavenumber k (1 / model length)', 'growth rate λ (1 / model time)'],
          rows: fillRows(dRows, NCV, [curveK, curveL]) };
      },
      panel: {
        title: 'Growth rate of each ripple',
        draw: function (ctx, w, h) {
          var g = th.gamma || 200, kmax = 1.1 * Math.sqrt(g), ytop = 0.6 * g, i;
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: kmax, ymin: -ytop, ymax: ytop, xLabel: 'wavenumber k = 2π / wavelength', yLabel: 'growth rate λ', xTicks: 4, yTicks: 4 });
          clipFrame(ctx, ax);
          ctx.fillStyle = rgba(C.amber, 0.25);
          ctx.beginPath();
          for (i = 0; i < NCV - 1; i++) {
            var l0 = curveL[i] > 0 ? curveL[i] : 0, l1 = curveL[i + 1] > 0 ? curveL[i + 1] : 0;
            if (l0 <= 0 && l1 <= 0) continue;
            ctx.moveTo(ax.X(curveK[i]), ax.Y(0)); ctx.lineTo(ax.X(curveK[i]), ax.Y(l0));
            ctx.lineTo(ax.X(curveK[i + 1]), ax.Y(l1)); ctx.lineTo(ax.X(curveK[i + 1]), ax.Y(0));
            ctx.closePath();
          }
          ctx.fill();
          ctx.strokeStyle = 'rgba(163,173,201,0.7)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (i = 0; i < modes.length; i++) {
            var kq = TAU * modes[i] / LD;
            if (kq > kmax) continue;
            ctx.moveTo(ax.X(kq), ax.Y(0) - 3); ctx.lineTo(ax.X(kq), ax.Y(0) + 3);
          }
          ctx.stroke();
          ctx.restore();
          PW.plotLine(ctx, ax, curveK, curveL, css(C.amber), 2);
          var lm = measured();
          if (lm === lm) {
            stroke(ctx, ax.X(TAU / lm), ax.y0, ax.X(TAU / lm), ax.y1, css(C.mint), 1.5);
            note(ctx, 'pattern', ax.X(TAU / lm) + 4, ax.y1 - 9, css(C.mint));
          }
          if (th.band && th.lmax > 0) {
            one[0] = Math.sqrt(th.k2m); two[0] = th.lmax;
            PW.plotDots(ctx, ax, one, two, TEXT, 3.5);
            note(ctx, 'fastest', clamp(ax.X(one[0]), ax.x0 + 24, ax.x1 - 24), Math.max(ax.y0 + 9, ax.Y(two[0]) - 10), TEXT, 'center');
          }
          note(ctx, th.hopf ? 'k = 0 grows: swings as a whole' : th.turing ? 'shaded: ripples that grow' : 'nothing grows', ax.x1 - 6, ax.y0 + 9, css(C.amber), 'right');
          note(ctx, 'ticks: ripples that fit the box', ax.x1 - 6, ax.y1 - 9, MUTED, 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\frac{\partial u}{\partial t} = \nabla^2 u + \gamma\,(a - u + u^2 v), \qquad \frac{\partial v}{\partial t} = d\,\nabla^2 v + \gamma\,(b - u^2 v)`,
            note: 'The Schnakenberg model. The activator u makes more of itself by using up its fuel v; v spreads d times faster. γ sets how fast the chemistry runs compared with diffusion across the box.' },
          { tex: String.raw`u_0 = a + b, \quad v_0 = \frac{b}{(a+b)^2}; \qquad f_u = \frac{b-a}{a+b}, \quad f_v = (a+b)^2, \quad g_u = -\frac{2b}{a+b}, \quad g_v = -(a+b)^2`,
            note: 'The even mix, and how each reaction rate changes with u and v near it. Here a = 0.1.' },
          { tex: String.raw`\lambda^2 - \big[\gamma\,(f_u + g_v) - (1+d)\,k^2\big]\lambda + h(k^2) = 0, \qquad h(k^2) = d\,k^4 - \gamma\,(d f_u + g_v)\,k^2 + \gamma^2\,(f_u g_v - f_v g_u)`,
            note: 'The dispersion relation: a ripple of wavenumber k grows as e^(λt). The graph shows the larger root.' },
          { tex: String.raw`f_u + g_v < 0, \qquad f_u g_v - f_v g_u > 0, \qquad d f_u + g_v > 0, \qquad (d f_u + g_v)^2 > 4d\,(f_u g_v - f_v g_u)`,
            note: 'Turing\'s four conditions: stable without diffusion, unstable with it.' },
          { tex: String.raw`(d_c f_u + g_v)^2 = 4 d_c\,(f_u g_v - f_v g_u), \qquad k_\pm^2 = \gamma\,\frac{(d f_u + g_v) \pm \sqrt{(d f_u + g_v)^2 - 4d\,(f_u g_v - f_v g_u)}}{2d}`,
            note: 'The critical ratio of spreading rates, and above it the band of ripples that grow. For a = 0.1, b = 0.9 the critical ratio is 8.57.' },
          { tex: String.raw`k_m^2 = \frac{\gamma}{d-1}\left[(d+1)\sqrt{\frac{-f_v\,g_u}{d}} - f_u + g_v\right], \qquad \ell = \frac{2\pi}{k_m} \propto \frac{1}{\sqrt{\gamma}}`,
            note: 'The fastest-growing ripple and its wavelength. In real units the wavelength is set by reaction time and diffusion, not by the size of the sheet.' }
        ],
        derive: [
          String.raw`Two chemicals. The activator \(u\) makes more of itself through the \(u^2 v\) step, and that step uses up \(v\), its fuel. This model has no separate inhibitor. Where \(u\) is high, \(v\) runs low, and the shortage of fuel is what holds \(u\) back. So the two peak in opposite places: a spot of \(u\) is a hole in \(v\), which "Show the fuel v" lets you see. Both are fed (\(a\), \(b\)) and \(u\) decays.`,
          String.raw`The even mix: set both rates to zero. Adding them gives \(u_0 = a + b\); then \(v_0 = b/u_0^2\). Without diffusion it must be stable: \(f_u + g_v < 0\) and \(f_u g_v - f_v g_u > 0\). With \(a = 0.1\) the first fails below \(b = 0.78\); there the whole sheet swings up and down instead.`,
          String.raw`Add a small ripple \(\propto e^{\lambda t}\cos(kx)\). Diffusion subtracts \(k^2\) and \(d k^2\) on the diagonal of the Jacobian, which gives the quadratic for \(\lambda\) above. The sum of the roots, \(\gamma(f_u+g_v) - (1+d)k^2\), is negative. So a ripple can grow only if the product \(h(k^2)\) is negative.`,
          String.raw`\(h\) is a parabola in \(k^2\) with \(h(0) > 0\). It dips below zero only if its slope at zero is negative, \(d f_u + g_v > 0\), and its minimum is negative: the fourth condition. Since \(f_u + g_v < 0\) and \(f_u > 0\), this needs \(d > 1\): the fuel must spread faster than the activator. That rule holds for two chemicals. With a third one that does not move, patterns can form even when the two that move spread equally fast (Marcon and others, 2016). Equality in the fourth condition gives \(d_c\).`,
          String.raw`Why it works: a small bump of \(u\) grows by self-activation. It drains \(v\) from a wide ring around it, because \(v\) moves fast, and that stops other bumps nearby. Short-range growth plus long-range braking gives a spacing. The spacing \(2\pi/k_m\) scales as \(1/\sqrt\gamma\): a bigger sheet gets more spots, not bigger ones.`,
          String.raw`The box is 4 units wide with wrap-around edges, so only ripples with \(k = \tfrac{2\pi}{4}\sqrt{m^2+n^2}\) fit (the ticks on the graph). Linear theory says which ripple starts. It does not say where growth stops or what shape wins: that is nonlinear. Here \(u\) stops when it has eaten the local \(v\). In this box the pattern is stripes just above \(d_c\) and spots further above, with a wavelength 10 to 15 % shorter than the fastest ripple. That order is what this box and this model give, not a general rule: when the kinetics has a quadratic term, general theory expects spots in a honeycomb array first.`,
          String.raw`The station steps a 96 × 96 grid, 300 steps per second, with \(\gamma\,\Delta t = 0.02\). Diffusion is solved implicitly (one direction, then the other), because the explicit limit \(\Delta t \le h^2/4d\) would be up to 55 times shorter (\(d = 60\), \(\gamma = 50\)). The pattern's wavelength comes from the peak ring of its power spectrum. For spots that is the distance between rows of spots; neighbouring spots sit about 15 % further apart. The model leaves out growth of the tissue, noise, cell movement and the real gene networks behind \(u\) and \(v\).`
        ],
        tryIt: [
          'Defaults (d = 30, γ = 200, b = 0.9). Once the spots have formed, tick "Show the fuel v". Expected: spots appear within about 5 s and fill the sheet. The readout says unstable, d = 30 > d_c = 8.57; fastest ripple 0.99, pattern 0.95 at first, settling near 0.87 as more spots squeeze in. With the fuel shown, every spot of u is a hole in v: the activator has eaten the fuel there.',
          'Slide d down to 5. Then set d = 11 and press Start again. Expected: at d = 5 the spots fade within about 4 s and the contrast falls to 0.00: below d_c the even mix is stable. At d = 11 growth is slow this close to d_c. Spots and stripes mix at first; after a minute or two the sheet shows stripes, contrast about 0.9.',
          'At d = 30 set γ = 100, then 600, pressing Start again each time. Expected: about 3 wavelengths across the sheet at 100 and about 8 at 600. A larger γ is a bigger sheet, and it grows more spots, not bigger ones.',
          'At d = 30 and γ = 200 set b = 1.6 and press Start again. Afterwards set b = 0.6, d = 1, γ = 50. Expected: with b = 1.6, d_c rises to 20.9 and within 15 s the sheet makes stripes, wavelength 0.80 against 0.78 for the fastest ripple. With the second setting the whole sheet rises and falls together within a few seconds, u between 0.3 and 2.5, contrast 0.00.'
        ],
        facts: [
          'Alan Turing proposed this mechanism in "The Chemical Basis of Morphogenesis", published in 1952.',
          'The first Turing pattern in a laboratory was made in 1990 by Castets, Dulos, Boissonade and De Kepper, in the CIMA reaction (chlorite, iodide, malonic acid) in a gel.',
          'The spacing of fingers and toes and of hair follicles has been modelled this way. Zebrafish stripes follow the same mathematics, but there the parts that act on each other are pigment cells of two kinds, not two spreading chemicals (Nakamasu and others, 2009).',
          'Lengths and times here are model units: the box is 4 units wide, and one second of screen time is γt = 6.'
        ],
        refs: [
          'Murray, Mathematical Biology II: Spatial Models and Biomedical Applications',
          'Cross and Greenside, Pattern Formation and Dynamics in Nonequilibrium Systems',
          'Turing, The Chemical Basis of Morphogenesis, Phil. Trans. R. Soc. B 237 (1952)'
        ],
        hood: {
          model: String.raw`\(u_t = \nabla^2 u + \gamma\,(a - u + u^2 v)\), \(v_t = d\,\nabla^2 v + \gamma\,(b - u^2 v)\), with \(a = 0.1\) fixed. A 96 × 96 grid on a periodic square of side 4, so \(h = 1/24\). \(u\) is the activator and \(v\) the fuel it uses up (substrate depletion). The sheet shows \(u\), or \(v\) when "Show the fuel v" is ticked; nothing else changes with that tick.`,
          method: String.raw`Each step has \(\gamma\,\Delta t = 0.02\); 300 steps per screen second, at most 12 a frame. Reaction first, semi-implicit: \(v \leftarrow (v + 0.02\,b)/(1 + 0.02\,u^2)\), then \(u \leftarrow (u + 0.02\,a + 0.02\,u^2 v)/1.02\), so \(u\) gains exactly what \(v\) gives up. Then backward-Euler diffusion, x then y, by cyclic tridiagonal solves. First order in time, stable at any \(d\). At \(d = 60\), \(\gamma = 50\) the diffusion number of \(v\) is 13.8 (57.6 at the typed extremes \(d = 100\), \(\gamma = 20\)), so fast short ripples are damped: compare growth with \(\lambda(k)\) only near the peak. Start: the even mix times \(1 \pm 1\,\%\) noise, or a poke or a stripe half as high again as the mix. When a setting changes while the sheet is flat (contrast below \(10^{-3}\)), 1 % of noise is stirred back in, because single precision has by then rounded the old noise away.`,
          observables: 'Contrast is max − min of u. The pattern\'s wavelength is 4 over the power-weighted mean wave count in the peak ring (the peak bin and its two neighbours) of the power spectrum of a 48 × 48 copy of u. Shape comes from the patches above the mid level: roundness 4π·area/edge², weighted by area, above 0.45 reads as spots (as holes if the patches below the mid level are the round ones) and under 0.2 as stripes. Wavelength and shape are measured in turn every 0.4 s, and only when the contrast exceeds 0.05. "No ripple fits the box" tests the box\'s modes with the discrete Laplacian of the grid. d_c and the fastest ripple are the linear formulas in Theory. Everything is measured on u, also while v is shown.',
          units: String.raw`Length \(\ell\) = box side/4, time \(\ell^2/D_u\), and \(\gamma = k\ell^2/D_u\) for a reaction rate \(k\). The real wavelength is \(\lambda = (2\pi/\kappa)\sqrt{D_u/k}\) with \(\kappa^2 = k_m^2/\gamma\). At the defaults \(\kappa^2 = 0.200\), which gives 141 µm for \(D_u = 1\) µm²/s and \(k = 0.01\) s⁻¹. One screen second is \(\gamma t = 6\). The board is 6.5 m wide for 4 units. Colour and height show \(u\) up to twice the even mix or its maximum; for \(v\), up to 1.2 times the even mix, with heights drawn three times too large.`,
          limits: 'Two species, no noise term after the start (apart from the stir described under Method), a fixed periodic box and no growth. u and v peak in antiphase: this is substrate depletion, not an activator with a separate inhibitor. The first-order splitting damps fast ripples at large d. The box lets only certain ripples fit: when γ is small few do, and the wavelength and even the shape depend on the box. For spots the measured wavelength is the spacing of rows, about 15 % less than the distance between neighbours.',
          open: 'Which molecules play u and v in a given tissue is known in only a few cases, and sometimes the parts turn out to be cells, or more than two signals. How patterns keep their proportions while the tissue grows is open. Why this box shows stripes rather than hexagons just above d_c is not explained here: weakly nonlinear theory expects hexagons first when the kinetics has a quadratic term, and the box size, the periodic edges and the first-order scheme may each play a part.',
          primary: [
            'Turing, Phil. Trans. R. Soc. Lond. B 237, 37 (1952)',
            'Gierer and Meinhardt, Kybernetik 12, 30 (1972)',
            'Schnakenberg, J. Theor. Biol. 81, 389 (1979)',
            'Castets, Dulos, Boissonade and De Kepper, Phys. Rev. Lett. 64, 2953 (1990)',
            'Ouyang and Swinney, Nature 352, 610 (1991)',
            'Kondo and Asai, Nature 376, 765 (1995)',
            'Nakamasu, Takahashi, Kanbe and Kondo, Proc. Natl Acad. Sci. USA 106, 8429 (2009)',
            'Marcon, Diego, Sharpe and Müller, eLife 5, e14022 (2016)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 47. Nerve signals ─────────────────────────
  (function () {
    // Hodgkin and Huxley's squid axon at 6.3 °C, modern sign convention (rest near −65 mV).
    var CM = 1;                                    // µF/cm²
    var GNA = 120, GK = 36, GL = 0.3;              // mS/cm²
    var ENA = 50, EK = -77, EL = -54.4;            // mV
    var RI = 35.4;                                 // Ω·cm, resistivity of the axon's core
    var NC = 80, DX_MM = 1;                        // 80 compartments, each 1 mm long
    var NINJ = 10;                                 // the stimulating sleeve covers the first 10 mm
    var DT = 0.005;                                // ms
    var MS_PER_S = 1;                              // simulated ms per second of screen time: slowed 1000 times
    var MARK = 50, GA = 25, GB = 65;               // recording spot; the two timing gates A and B
    var NHIST = 600, HEVERY = 10;                  // one sample every 0.05 ms: 30 ms of trace
    var X0 = -5, SEG = 10 / NC, AY = 2.3;          // the axon runs from x = −5 to 5 m at this height
    var IX = X0 + (MARK + 0.5) * SEG, IY = 5.3;    // centre of the membrane close-up
    var CHX = [-1.25, -0.45, 0.45, 1.25];          // channels in the close-up: two sodium, two potassium
    var NBI = 24;                                  // beads per kind of ion

    var controls = [
      { key: 'I', label: 'Steady injected current', plain: 'Steady push of current', lvl: 2, min: 0, max: 20, hardMax: 100, step: 0.5, value: 0, unit: 'µA/cm²' },
      { key: 'zap', label: 'Zap: a 1 ms pulse', plain: 'Zap', lvl: 1, type: 'button' },
      { key: 'pulse', label: 'Strength of the pulse', plain: 'Zap strength', lvl: 1, min: 1, max: 30, hardMin: 0, hardMax: 100, step: 1, value: 15, unit: 'µA/cm²' },
      { key: 'ttx', label: 'TTX: block the sodium channels', plain: 'Block the sodium gates', lvl: 2, type: 'toggle', value: false },
      { key: 'tea', label: 'TEA: block the potassium channels', plain: 'Block the potassium gates', lvl: 2, type: 'toggle', value: false },
      { key: 'diam', label: 'Axon diameter', plain: 'Thickness of the nerve fibre', lvl: 1, min: 0.1, max: 1, hardMin: 0.05, hardMax: 2, step: 0.05, value: 0.5, unit: 'mm' }
    ];

    var V = new Float64Array(NC), gm = new Float64Array(NC), gh = new Float64Array(NC), gn = new Float64Array(NC);
    var tb = new Float64Array(NC), td = new Float64Array(NC);
    var hT = new Float32Array(NHIST), hV = new Float32Array(NHIST), hM = new Float32Array(NHIST), hH = new Float32Array(NHIST), hN = new Float32Array(NHIST);
    var px = new Float32Array(NHIST), py = new Float32Array(NHIST), dRows = [];
    var st = {
      T: 0, acc: 0, nstep: 0, clicks: 0, zapEnd: -1, gna: GNA, gk: GK, gax: 0, I: 0, diam: 0.5, ttx: false, tea: false,
      upA: false, upB: false, upM: false, tA: -1, tB: -1, tGate: NaN, speed: NaN, allAtOnce: false,
      tM0: -1, tM1: -1, tM2: -1, startArm: true, naPk: 0, kPk: 0, iNa: 0, iK: 0, highFor: 0, vmax: -65,
      hCount: 0, hHead: 0, labelClock: 0, flux: [0, 0], next: [0, 0], lamp: 0,
      // The visitor's own zaps. qOK: the weakest that sent a signal. qFail: the strongest too-weak one that sent none.
      qPend: false, qWeak: false, qT0: -1, qAmp: 0, qOK: Infinity, qFail: 0, qDiam: -1, qFast: false, qThickT: -1, qUp: false,
      msg: '', msgT: 0,                     // why a zap sent nothing: shown in the scene for four seconds
      sndA: false, sndB: false              // sound: the spike now at gate A, at gate B, has had its click
    };
    // scene handles
    var axon, colArr, pillars = [], plugs = [], balls = [], naBeads, kBeads, gateBars = [], lampMat;
    var vLabel, speedLabel, stimLabel, zapLabel, toxLabel, naLabel, kLabel;
    var bHome = [new Float32Array(NBI * 3), new Float32Array(NBI * 3)], bProg = [new Float32Array(NBI), new Float32Array(NBI)];
    var bSide = [new Float32Array(NBI), new Float32Array(NBI)];
    var cRest = new THREE.Color(0x16389e), cLow = new THREE.Color(0x0a1c5c), cHot = new THREE.Color(C.coral);

    // Rate functions, V in mV, per ms. x/(1 − e^(−x/10)) → 10 as x → 0.
    function lin(x) { return Math.abs(x) < 1e-6 ? 10 * (1 + x / 20) : x / (1 - Math.exp(-x / 10)); }
    function settle(Vr) {
      var am = 0.1 * lin(Vr + 40), bm = 4 * Math.exp(-(Vr + 65) / 18);
      var ah = 0.07 * Math.exp(-(Vr + 65) / 20), bh = 1 / (1 + Math.exp(-(Vr + 35) / 10));
      var an = 0.01 * lin(Vr + 55), bn = 0.125 * Math.exp(-(Vr + 65) / 80);
      for (var i = 0; i < NC; i++) { V[i] = Vr; gm[i] = am / (am + bm); gh[i] = ah / (ah + bh); gn[i] = an / (an + bn); }
    }
    // One 5 µs step of the cable. Gates: exact for the voltage held over the step (exponential Euler).
    // Voltage: backward Euler on C dV/dt = g_ax (V[i−1] − 2V[i] + V[i+1]) − I_ion + I, a tridiagonal solve; ends sealed.
    function stepCable(Iinj) {
      var gna = st.gna, gk = st.gk, g = st.gax, cdt = CM / DT, i, v, a, b, inf, w;
      for (i = 0; i < NC; i++) {
        v = V[i];
        a = 0.1 * lin(v + 40); b = 4 * Math.exp(-(v + 65) / 18); inf = a / (a + b);
        gm[i] = inf + (gm[i] - inf) * Math.exp(-DT * (a + b));
        a = 0.07 * Math.exp(-(v + 65) / 20); b = 1 / (1 + Math.exp(-(v + 35) / 10)); inf = a / (a + b);
        gh[i] = inf + (gh[i] - inf) * Math.exp(-DT * (a + b));
        a = 0.01 * lin(v + 55); b = 0.125 * Math.exp(-(v + 65) / 80); inf = a / (a + b);
        gn[i] = inf + (gn[i] - inf) * Math.exp(-DT * (a + b));
        var gNa = gna * gm[i] * gm[i] * gm[i] * gh[i], n2 = gn[i] * gn[i], gK = gk * n2 * n2;
        tb[i] = cdt + gNa + gK + GL + (i > 0 ? g : 0) + (i < NC - 1 ? g : 0);
        td[i] = cdt * v + gNa * ENA + gK * EK + GL * EL + (i < NINJ ? Iinj : 0);
      }
      for (i = 1; i < NC; i++) { w = -g / tb[i - 1]; tb[i] += w * g; td[i] -= w * td[i - 1]; }
      V[NC - 1] = td[NC - 1] / tb[NC - 1];
      for (i = NC - 2; i >= 0; i--) V[i] = (td[i] + g * V[i + 1]) / tb[i];
    }
    function track() {
      var T = st.T, va = V[GA], vb = V[GB], vm = V[MARK], i;
      if (!st.upA && va > -20) { st.upA = true; st.tA = T; } else if (st.upA && va < -40) st.upA = false;
      if (!st.upB && vb > -20) {
        st.upB = true; st.tB = T;
        // mm per ms = m/s. Under 1 ms for the 40 mm means the two gates fired together, not one after the other.
        st.allAtOnce = !(st.tA >= 0 && T - st.tA >= 1);
        if (st.allAtOnce) { st.speed = NaN; st.tGate = NaN; } else { st.tGate = T - st.tA; st.speed = (GB - GA) * DX_MM / st.tGate; }
        st.tA = -1;
      } else if (st.upB && vb < -40) st.upB = false;
      if (!st.upM && vm > -20) { st.upM = true; st.tM0 = st.tM1; st.tM1 = st.tM2; st.tM2 = T; } else if (st.upM && vm < -40) st.upM = false;
      // currents through the membrane at the recording spot, µA/cm²
      var n2 = gn[MARK] * gn[MARK];
      st.iNa = st.gna * gm[MARK] * gm[MARK] * gm[MARK] * gh[MARK] * (vm - ENA);
      st.iK = st.gk * n2 * n2 * (vm - EK);
      if (st.startArm && vm > -55) { st.startArm = false; st.naPk = 0; st.kPk = 0; } else if (!st.startArm && vm < -60) st.startArm = true;
      if (-st.iNa > st.naPk) st.naPk = -st.iNa;
      if (st.iK > st.kPk) st.kPk = st.iK;
      st.highFor = vm > -40 ? st.highFor + DT : 0;
      if (st.nstep % HEVERY === 0) {
        i = st.hHead;
        hT[i] = T; hV[i] = vm; hM[i] = gm[MARK]; hH[i] = gh[MARK]; hN[i] = gn[MARK];
        st.hHead = (i + 1) % NHIST;
        if (st.hCount < NHIST) st.hCount++;
      }
    }
    function advance(steps, I0, amp) {
      for (var k = 0; k < steps; k++) {
        stepCable(I0 + (st.T < st.zapEnd ? amp : 0));
        st.T += DT; st.nstep++;
        track();
      }
    }
    function unroll(src) {
      var n = st.hCount, start = (st.hHead - n + NHIST) % NHIST;
      for (var k = 0; k < n; k++) { var i = (start + k) % NHIST; px[k] = hT[i]; py[k] = src[i]; }
      return n;
    }
    function firingRate() {
      // three spikes in a row at a steady pace, the last one recent
      if (st.tM0 < 0 || st.tM2 <= st.tM1) return 0;
      var gap = st.tM2 - st.tM1, before = st.tM1 - st.tM0;
      return Math.abs(gap - before) < 0.3 * gap && st.T - st.tM2 < 1.5 * gap ? 1000 / gap : 0;
    }
    function stateText() {
      if (st.ttx) return 'blocked: no sodium current, no spike';
      if (st.highFor > 6) return 'stuck switched on: nothing resets it';
      if (firingRate() > 0) return 'fires repeatedly';
      if (st.vmax > -20 || (st.tM2 >= 0 && st.T - st.tM2 < 6)) return 'single spike';
      return 'at rest';
    }

    // ── the visitor's zaps: which sent a signal, and why the others did not ──
    // The stretch from the sleeve to gate A holds no spike: every voltage there is near rest or below it.
    function stretchClear() {
      for (var i = 0; i <= GA; i++) if (V[i] > -50) return false;
      return true;
    }
    // The weakest 1 ms zap, in whole µA/cm², that sends a signal down a rested axon: measured on this model for the
    // diameters 0.10, 0.15, … 1.00 mm. A zap below it is too weak. A zap at or above it that still sends nothing met
    // a fibre that had not recovered: from a spike (a zap of 15 gets through again after 15 ms, a zap of 30 after
    // 11 ms) or from failed zaps in quick succession, which raise the threshold for about 10 ms.
    var REST_THR = [8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 13, 13, 13];
    function restThreshold(diam) {
      var k = Math.round((diam - 0.1) / 0.05);
      // off the slider (typed values from 0.05 to 2 mm) a fit, right to within 1: 8 at 0.05 mm, 15 at 1.5 mm, 17 at 2 mm
      return k >= 0 && k < REST_THR.length && Math.abs(diam - 0.1 - 0.05 * k) < 1e-6 ? REST_THR[k] : Math.round(6 + 7.6 * Math.sqrt(diam));
    }
    // A zap sent nothing: tell the visitor why, for four seconds.
    function say(recovering) {
      st.msg = recovering ? 'still recovering: wait a few seconds' : 'too weak: nothing travels';
      st.msgT = 4;
    }
    function questClose() {                      // the pending zap sent nothing
      if (st.qPend) {
        if (st.qWeak && st.qAmp > st.qFail) st.qFail = st.qAmp;
        say(!st.qWeak);
      }
      st.qPend = false;
    }
    function questZap() {
      if (st.diam !== st.qDiam) { st.qDiam = st.diam; st.qOK = Infinity; st.qFail = 0; st.qPend = false; }
      var clear = stretchClear();
      // While an earlier zap is still being judged and something is stirring, that one stays in the book:
      // zapping again must not wipe out a signal about to leave.
      if (st.qPend && !clear) return;
      if (st.qPend && (st.T - st.qT0 > 1.5 || st.qWeak)) questClose();
      st.msgT = 0;
      var plain = !st.ttx && !st.tea && st.I === 0;
      st.qPend = clear && plain;                                 // judged only if nothing is on its way already
      st.qT0 = st.T; st.qAmp = st.amp; st.qWeak = st.amp < restThreshold(st.diam);
      if (!clear && plain) say(!st.qWeak);                       // the last spike has not even left the first stretch
    }
    function questWatch() {
      var up = V[NINJ + 4] > -20;
      if (up && !st.qUp) {                               // a spike is leaving the sleeve
        st.msgT = 0;
        if (st.qPend || (st.qT0 >= 0 && st.T - st.qT0 < 6)) { if (st.qAmp < st.qOK) st.qOK = st.qAmp; st.qPend = false; }
        if (st.qT0 >= 0 && st.diam >= 0.9) st.qThickT = st.T;
      }
      st.qUp = up;
      if (!up && st.qPend && st.T - st.qT0 > 2 && stretchClear()) questClose();
      // the thick fibre: a spike that left the sleeve at full thickness has been timed from A to B
      if (st.qThickT >= 0 && st.diam >= 0.9 && st.speed > 15 && st.tB - st.tGate >= st.qThickT) st.qFast = true;
    }

    // The checked task times one spike on the plain, rested fibre: why a set-up cannot be used for it, or null.
    function taskBlocked(p) {
      return p.ttx || p.tea ? 'Untick TTX and TEA: this task is about the plain fibre.'
        : num(p.I, 0) > 0 ? 'Set Steady injected current to 0, so that only your zap fires the fibre.'
          : num(p.pulse, 15) < restThreshold(clamp(num(p.diam, 0.5), 0.05, 2)) + 2 ? 'Raise Strength of the pulse: this zap may be too weak to send a spike.' : null;
    }

    function readParams(p) {
      st.I = clamp(num(p.I, 0), 0, 100);
      st.diam = clamp(num(p.diam, 0.5), 0.05, 2);
      st.ttx = !!p.ttx; st.tea = !!p.tea;
      st.gna = st.ttx ? 0 : GNA; st.gk = st.tea ? 0 : GK;
      // axial coupling per unit of membrane area: a/(2 R_i Δx²), in mS/cm² (a and Δx in cm)
      var a = st.diam / 20, dx = DX_MM / 10;
      st.gax = 1000 * a / (2 * RI * dx * dx);
    }

    // ── drawing ──
    function paint(dt) {
      var m = axon.instanceMatrix.array, i, o, s, r, R0 = 0.17 + 0.2 * st.diam, vmax = -1e9;
      for (i = 0; i < NC; i++) {
        s = (V[i] + 65) / 105;
        if (V[i] > vmax) vmax = V[i];
        s = s < -0.2 ? -0.2 : s > 1.1 ? 1.1 : s;
        r = R0 * (1 + 0.3 * s);
        o = i * 16;
        m[o + 5] = r; m[o + 10] = r;
        var c0, c1, f;
        if (s < 0) { c0 = cRest; c1 = cLow; f = -s * 5; }
        else if (s < 0.5) { c0 = cRest; c1 = null; f = s * 2; }
        else { c0 = null; c1 = cHot; f = Math.min(1, s * 2 - 1); }
        var r0 = c0 ? c0.r : 1, g0 = c0 ? c0.g : 1, b0 = c0 ? c0.b : 1, r1 = c1 ? c1.r : 1, g1 = c1 ? c1.g : 1, b1 = c1 ? c1.b : 1;
        colArr[i * 3] = r0 + (r1 - r0) * f; colArr[i * 3 + 1] = g0 + (g1 - g0) * f; colArr[i * 3 + 2] = b0 + (b1 - b0) * f;
      }
      st.vmax = vmax;
      axon.instanceMatrix.needsUpdate = true;
      axon.instanceColor.needsUpdate = true;

      // the close-up: gaps follow the gates at the recording spot
      var mm = gm[MARK], hh = gh[MARK], nn = gn[MARK], m3 = mm * mm * mm, n4 = nn * nn * nn * nn, k, gap;
      for (k = 0; k < 4; k++) {
        gap = 0.03 + 0.22 * (k < 2 ? m3 : n4);
        pillars[2 * k].position.x = IX + CHX[k] - 0.1 - gap / 2;
        pillars[2 * k + 1].position.x = IX + CHX[k] + 0.1 + gap / 2;
        plugs[k].visible = k < 2 ? st.ttx : st.tea;
      }
      for (k = 0; k < 2; k++) balls[k].position.set(IX + CHX[k] + 0.34 * hh, IY - 0.36 - 0.28 * hh, 0.25);
      gateBars[0].scale.y = Math.max(0.01, mm); gateBars[0].position.y = IY - 0.5 + mm / 2;
      gateBars[1].scale.y = Math.max(0.01, hh); gateBars[1].position.y = IY - 0.5 + hh / 2;
      gateBars[2].scale.y = Math.max(0.01, nn); gateBars[2].position.y = IY - 0.5 + nn / 2;

      // ions: sodium falls in through its channels, potassium climbs out through its own
      moveIons(naBeads, 0, Math.min(1.2, -st.iNa / 500), dt, -1);
      moveIons(kBeads, 1, Math.min(1.2, st.iK / 500), dt, 1);

      var amp = st.I + (st.T < st.zapEnd ? st.amp : 0);
      st.lamp += ((amp > 0 ? 0.25 + Math.min(1, amp / 20) : 0.05) - st.lamp) * (dt > 0 ? Math.min(1, 10 * dt) : 1);
      lampMat.emissiveIntensity = st.lamp;

      if (st.msgT > 0) st.msgT -= dt;
      zapLabel.visible = st.msgT > 0;
      if (zapLabel.visible) setText(zapLabel, st.msg);

      st.labelClock -= dt;
      if (st.labelClock > 0 && dt > 0) return;
      st.labelClock = 0.1;
      setText(vLabel, 'V = ' + fmt(V[MARK], 0) + ' mV');
      setText(stimLabel, amp > 0 ? 'current ' + fmt(amp, 1) + ' µA/cm²' : 'no current');
      setText(speedLabel, st.speed === st.speed ? 'A to B: ' + (GB - GA) * DX_MM + ' mm in ' + fmt(st.tGate, 2) + ' ms = ' + fmt(st.speed, 1) + ' m/s' :
        st.allAtOnce ? 'A and B fired together: nothing travelled' : 'A to B: no spike has passed yet');
      setText(naLabel, 'm³h = ' + fmt(m3 * hh, 2));
      setText(kLabel, 'n⁴ = ' + fmt(n4, 2));
      toxLabel.visible = st.ttx || st.tea;
      if (toxLabel.visible) setText(toxLabel, st.ttx && st.tea ? 'TTX and TEA: both kinds of channel plugged' : st.ttx ? 'TTX: sodium channels plugged' : 'TEA: potassium channels plugged');
    }
    // dir −1: from above the membrane to below; +1: from below to above.
    function moveIons(mesh, kind, strength, dt, dir) {
      var m = mesh.instanceMatrix.array, home = bHome[kind], prog = bProg[kind], side = bSide[kind], i, o, x, y, sc, wob = st.T * 6;
      if (dt > 0 && strength > 0.004) {
        st.flux[kind] += strength * 40 * dt;
        var tries = 0;
        while (st.flux[kind] >= 1 && tries++ < NBI) {
          var j = st.next[kind]; st.next[kind] = (j + 1) % NBI;
          if (prog[j] < 0) { prog[j] = 0; st.flux[kind] -= 1; }
        }
        if (st.flux[kind] > 3) st.flux[kind] = 3;
      }
      for (i = 0; i < NBI; i++) {
        o = i * 16;
        var hx = home[i * 3], hy = home[i * 3 + 1], cx = IX + CHX[(kind ? 2 : 0) + (i & 1)], f = prog[i];
        if (f < 0) {
          x = hx + 0.035 * Math.sin(wob + i * 1.7); y = hy + 0.035 * Math.cos(1.3 * wob + i * 2.3); sc = 1;
        } else {
          if (dt > 0) f += dt / 0.5;
          if (f < 0.35) { var q = f / 0.35; x = hx + (cx - hx) * q; y = hy + (IY - dir * 0.3 - hy) * q; sc = 1; }
          else if (f < 0.65) { x = cx; y = IY - dir * 0.3 + dir * 0.6 * (f - 0.35) / 0.3; sc = 1; }
          else { var q2 = (f - 0.65) / 0.35; x = cx + side[i] * q2; y = IY + dir * (0.3 + 0.6 * q2); sc = 1 - q2; }
          prog[i] = f >= 1 ? -1 : f;
        }
        m[o] = m[o + 5] = m[o + 10] = sc;
        m[o + 12] = x; m[o + 13] = y; m[o + 14] = home[i * 3 + 2];
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    function reset(p) {
      var i, k;
      readParams(p);
      st.amp = clamp(num(p.pulse, 15), 0, 100);
      settle(-65);
      st.T = 0; st.acc = 0; st.nstep = 0; st.clicks = p.zap | 0;
      st.upA = st.upB = st.upM = false; st.tA = st.tB = -1; st.tGate = NaN; st.speed = NaN; st.allAtOnce = false;
      st.tM0 = st.tM1 = st.tM2 = -1; st.startArm = true; st.naPk = 0; st.kPk = 0; st.highFor = 0;
      st.hCount = 0; st.hHead = 0; st.labelClock = 0; st.lamp = 0.05;
      st.qPend = false; st.qWeak = false; st.qT0 = -1; st.qOK = Infinity; st.qFail = 0; st.qDiam = st.diam; st.qFast = false; st.qThickT = -1; st.qUp = false;
      st.msgT = 0;
      for (k = 0; k < 2; k++) { st.flux[k] = 0; st.next[k] = 0; for (i = 0; i < NBI; i++) bProg[k][i] = -1; }
      // The nerve opens at rest, so the visitor's first zap at the default strength sends a signal. (A spike already
      // on its way would leave the fibre recovering, and a first zap in the next 15 s would do nothing.)
      st.zapEnd = -1;
      paint(0);
    }
    function update(dt, p) {
      readParams(p);
      st.amp = clamp(num(p.pulse, 15), 0, 100);
      if ((p.zap | 0) !== st.clicks) { st.clicks = p.zap | 0; st.zapEnd = st.T + 1; questZap(); }
      if (!(dt > 0)) { paint(0); return; }
      st.acc += dt * MS_PER_S / DT;
      var n = Math.min(40, Math.floor(st.acc));
      st.acc -= n;
      if (st.acc > 2) st.acc = 0;
      advance(n, st.I, st.amp);
      if (!(V[MARK] === V[MARK])) settle(-65);
      questWatch();
      paint(dt);
    }

    PW.addStation({
      n: 47,
      title: 'Nerve signals',
      tagline: 'A spike that carries itself',
      hook: 'How strong a zap sends a signal racing down the nerve?',
      readoutCore: 2,
      quest: [
        { ask: 'Press Zap. Nothing runs? Push the zap strength to the top and zap again.',
          done: function () { return st.qFail > 0 && st.qOK < Infinity; },
          win: 'It is all or nothing: a weak zap fades out on the spot, a strong one sends the full signal, never half.' },
        { ask: 'Now make the fibre as thick as it goes and keep zapping until a signal runs.',
          done: function () { return st.qFast; },
          win: 'A thicker fibre carries the signal faster. That is why a squid\'s escape nerve is a giant.' }
      ],
      bet: {
        options: ['Bigger zap, bigger signal', 'Only past a threshold', 'Any zap sends some'],
        right: 1,
        miss: 'Many expect a bigger zap to send a bigger signal. Below a threshold nothing runs; above it the signal is always full size.',
        after: 1
      },
      notYet: 'Our fibre is bare. Real nerves wrapped in a fatty coat send signals many times faster, by a trick this model leaves out.',
      tasks: [
        // Run form: the learner picks the diameter, locks in, then zaps; the speed is timed from A to B by that run.
        // Measured on this island with a zap of 15: 5.6 m/s at 0.1 mm, 7.9 at 0.2, 8.9 at 0.25, 12.6 at 0.5, 17.8 at
        // 1 mm: the square-root law holds to 1 %. A diameter within a factor 1.4 of 0.5 mm is refused: there the
        // anchor's own 12.6 m/s would pass (10.5 m/s at 0.35 mm, 14.9 at 0.7 mm are the nearest allowed).
        // No boundary task: the thresholds here (weakest zap, weakest steady current) are what the quest and the
        // Try-it lines already ask for, one slider each.
        { text: 'At 0.5 mm a spike runs from A to B at 12.6 m/s. Choose a much thicker or thinner Axon diameter, predict the speed, lock in, then press Zap.',
          hint: 'The core that carries current ahead grows as the diameter squared, the membrane to charge only as the diameter. Speed squared follows their ratio.',
          at: { diam: 1, pulse: 15, I: 0, ttx: false, tea: false },
          guess: { unit: 'm/s', tol: 0.1,
            value: function () { return st.speed === st.speed ? st.speed : null; },
            how: 'Speed goes as the square root of the diameter: twice as thick, 1.41 times as fast. From 12.6 m/s: 17.8 m/s at 1 mm, 8.9 m/s at 0.25 mm.',
            wrong: [
              // In step with the diameter: v·(d/0.5) where the law has √(d/0.5), from the speed this run measured.
              { value: function () { return st.speed === st.speed ? st.speed * Math.sqrt(st.diam / 0.5) : null; },
                say: 'That is speed in step with diameter. On a bare fibre it grows more slowly: four times the diameter gives twice the speed.' },
              // The anchor's speed again.
              { value: function () { return st.speed === st.speed ? st.speed / Math.sqrt(st.diam / 0.5) : null; },
                say: 'That is the speed at 0.5 mm again. A wider core passes current ahead more easily: a thicker fibre is faster, a thinner one slower.' }
            ],
            ready: function (p) { return taskBlocked(p) || (p.diam > 0.355 && p.diam < 0.695 ? 'That is too close to 0.5 mm to tell. Set Axon diameter to 0.35 mm or less, or to 0.7 mm or more.' : null); },
            none: function (p) { return taskBlocked(p); } } }
      ],
      // Numbers: zaps of 12, 15 and 30 at 0.5 mm each give a peak of +37.9 mV at the white ring (rest −65 mV, so
      // 103 mV tall) and 12.6 m/s; a zap of 8 leaves the ring at −65 mV.
      why: {
        q: 'A zap of 15 sends a spike that peaks at +38 mV, about 100 mV above rest. A zap of 30 sends one exactly as tall. Why not a bigger spike?',
        options: [
          'The zap only triggers it; each patch of membrane redraws the spike',
          'The voltage can never rise past the sodium battery, +50 mV',
          'The zap\'s own charge runs along, and the fibre caps it'
        ],
        answer: 0,
        because: [
          'Yes. Past threshold, sodium flowing in opens more sodium gates, until they shut. Every patch does this from its own batteries, so the height is the membrane\'s.',
          'True, +50 mV is a ceiling. But a ceiling alone would not make every spike rise that far: the self-feeding sodium entry does.',
          'The zap\'s own charge fades close to the sleeve: a zap of 8 sends nothing at all. What runs along is made afresh at each patch.'
        ]
      },
      // A click as a spike passes ring A and a higher one as it passes ring B (the voltage there rises through −20 mV:
      // st.upA, st.upB, the flags the speed is timed with). The gap between the two is the travel time over the 40 mm,
      // slowed 1000 times like the scene: 3.2 s at 0.5 mm, 2.2 s at 1 mm. Repeated firing gives the pair again and again.
      sound: function (p, s) {
        if (st.upA !== st.sndA) { st.sndA = st.upA; if (st.upA) s.tick(880, 0.6); }
        if (st.upB !== st.sndB) { st.sndB = st.upB; if (st.upB) s.tick(1320, 0.6); }
      },
      soundNote: 'A click as a spike passes ring A, a higher click at ring B. The gap between them is the travel time.',
      explore: { title: 'How a nerve fires', start: { pulse: 5 } },
      level: 'Upper-division',
      law: 'I_Na = g_Na·m³h·(V − E_Na),  I_K = g_K·n⁴·(V − E_K)',
      text: 'A nerve fibre carries a voltage spike from end to end. Sodium channels open and the inside jumps positive. Potassium channels open and bring it back. Each patch of membrane sets off the next, so the spike travels. Press Zap and watch it run, slowed 1000 times. Then the fibre must rest before firing again.',
      controls: controls,
      build: function (g) {
        var i, k, dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.1 }), steel = PW.mat(C.steel, { rough: 0.45, metal: 0.5 });
        var m4 = new THREE.Matrix4(), col = new THREE.Color();

        // bench with a ruler along its front edge
        var bench = box(10.6, 0.14, 1.6, dark);
        bench.position.set(0, 1.45, 0);
        g.add(bench);
        var legs = [];
        [[-4.9, -0.6], [-4.9, 0.6], [4.9, -0.6], [4.9, 0.6]].forEach(function (e) {
          var leg = box(0.14, 1.38, 0.14, dark);
          leg.position.set(e[0], 0.69, e[1]);
          g.add(leg);
          legs.push(leg);
        });
        var ticks = [];
        for (k = 0; k <= 80; k += 5) {
          var tx = X0 + k * SEG, tl = k % 10 === 0 ? 0.16 : 0.08;
          ticks.push(tx, 1.53, 0.8, tx, 1.53 - tl, 0.81);
          if (k % 20 === 0) tag(g, k === 80 ? '8 cm' : String(k / 10), tx, 1.2, 0.86, 0.17, MUTED);
        }
        g.add(segments(ticks, C.paper, 0.8));
        // forks that hold the two ends
        for (k = -1; k <= 1; k += 2) {
          var post = box(0.1, AY - 1.5 - 0.42, 0.1, steel);
          post.position.set(k * 5.06, 1.52 + (AY - 1.5 - 0.42) / 2, 0);
          var fork = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 24), steel);
          fork.rotation.y = Math.PI / 2;
          fork.position.set(k * 5.02, AY, 0);
          g.add(post, fork);
        }

        // the axon: 80 short rings that change colour and swell with the voltage
        var ringGeo = new THREE.CylinderGeometry(1, 1, SEG * 1.02, 18, 1);
        ringGeo.rotateZ(Math.PI / 2);
        axon = new THREE.InstancedMesh(ringGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05, emissive: 0x1a2a55, emissiveIntensity: 0.55 }), NC);
        for (i = 0; i < NC; i++) {
          m4.makeTranslation(X0 + (i + 0.5) * SEG, AY, 0);
          axon.setMatrixAt(i, m4);
          axon.setColorAt(i, cRest);
        }
        axon.frustumCulled = false;
        colArr = axon.instanceColor.array;
        g.add(axon);

        // stimulator: a box with a lamp, wires, and a sleeve round the first 10 mm
        var stim = box(1.3, 0.8, 0.5, dark);
        stim.position.set(-4.3, 4.3, -0.5);
        lampMat = PW.mat(C.amber, { emissive: 0.05, rough: 0.4 });
        var lamp = ball(0.11, lampMat);
        lamp.position.set(-4.65, 4.45, -0.2);
        var knob = cyl(0.12, 0.12, 0.08, steel, 16);
        knob.rotation.x = Math.PI / 2;
        knob.position.set(-4.0, 4.3, -0.22);
        g.add(stim, lamp, knob);
        var sleeveMat = PW.mat(C.amber, { opacity: 0.16, emissive: 0.4 });
        sleeveMat.depthWrite = false;
        var sleeveGeo = new THREE.CylinderGeometry(0.56, 0.56, NINJ * SEG, 24, 1, true);
        sleeveGeo.rotateZ(Math.PI / 2);
        var sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
        sleeve.position.set(X0 + NINJ * SEG / 2, AY, 0);
        g.add(sleeve);
        var wires = [];
        for (k = 0; k < 3; k++) {
          var cuffX = X0 + (0.5 + 4.5 * k) * SEG;
          var cuff = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.028, 8, 28), PW.mat(C.amber, { emissive: 0.6, metal: 0.4 }));
          cuff.rotation.y = Math.PI / 2;
          cuff.position.set(cuffX, AY, 0);
          g.add(cuff);
          wires.push(cuffX, AY + 0.56, 0, cuffX, 3.5, -0.25, cuffX, 3.5, -0.25, -4.3, 3.9, -0.5);
        }
        g.add(segments(wires, C.amber, 0.8));
        tag(g, 'stimulator', -4.3, 4.95, -0.5, 0.2);
        stimLabel = tag(g, 'no current', -4.2, 3.72, 0.3, 0.18, css(C.amber));
        zapLabel = tag(g, 'too weak: nothing travels', -3.4, 3.36, 0.6, 0.2, css(C.coral));
        zapLabel.visible = false;
        tag(g, 'shown 1000 times slower: 1 s is 1 ms', -2.3, 6.55, 0, 0.2, MUTED);

        // timing gates and the recording spot
        var gateMat = PW.mat(C.mint, { emissive: 0.7 });
        [GA, GB].forEach(function (c, j) {
          var gate = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.02, 6, 28), gateMat);
          gate.rotation.y = Math.PI / 2;
          gate.position.set(X0 + (c + 0.5) * SEG, AY, 0);
          g.add(gate);
          tag(g, j ? 'B' : 'A', X0 + (c + 0.5) * SEG, AY - 0.82, 0.3, 0.2, css(C.mint));
        });
        speedLabel = tag(g, 'A to B', 0, 0.95, 1.15, 0.2, css(C.mint));
        var spot = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.035, 8, 28), PW.mat(C.white, { emissive: 0.8 }));
        spot.rotation.y = Math.PI / 2;
        spot.position.set(IX, AY, 0);
        g.add(spot);
        vLabel = tag(g, 'V = −65 mV', IX + 1.25, AY + 0.86, 0.3, 0.24);

        // close-up of the membrane at the recording spot
        var frame = [], fx0 = IX - 1.95, fx1 = IX + 1.95, fy0 = IY - 1.3, fy1 = IY + 1.05;
        frame.push(fx0, fy0, 0, fx1, fy0, 0, fx1, fy0, 0, fx1, fy1, 0, fx1, fy1, 0, fx0, fy1, 0, fx0, fy1, 0, fx0, fy0, 0);
        frame.push(IX - 0.2, AY + 0.6, 0, fx0, fy0, 0, IX + 0.2, AY + 0.6, 0, fx1, fy0, 0);
        g.add(segments(frame, C.steel, 0.5));
        var lipid = PW.mat(C.paper, { rough: 0.7, opacity: 0.85 });
        var leafA = box(3.7, 0.13, 0.7, lipid), leafB = box(3.7, 0.13, 0.7, lipid);
        leafA.position.set(IX, IY + 0.085, 0); leafB.position.set(IX, IY - 0.085, 0);
        g.add(leafA, leafB);
        var naMat = PW.mat(C.amber, { rough: 0.5, emissive: 0.35 }), kMat = PW.mat(C.violet, { rough: 0.5, emissive: 0.35 });
        var plugMat = PW.mat(C.coral, { emissive: 0.8 });
        for (k = 0; k < 4; k++) {
          for (i = 0; i < 2; i++) {
            var pil = box(0.2, 0.62, 0.86, k < 2 ? naMat : kMat);
            pil.position.set(IX + CHX[k] + (i ? 0.12 : -0.12), IY, 0);
            g.add(pil);
            pillars.push(pil);
          }
          plugs[k] = box(0.3, 0.1, 0.5, plugMat);
          plugs[k].position.set(IX + CHX[k], IY + (k < 2 ? 0.37 : -0.37), 0.1);
          plugs[k].visible = false;
          g.add(plugs[k]);
        }
        for (k = 0; k < 2; k++) { balls[k] = ball(0.085, PW.mat(C.coral, { emissive: 0.6 })); g.add(balls[k]); }
        var ionGeo = new THREE.SphereGeometry(0.055, 8, 6);
        naBeads = new THREE.InstancedMesh(ionGeo, PW.mat(C.amber, { emissive: 0.9 }), NBI);
        kBeads = new THREE.InstancedMesh(ionGeo, PW.mat(C.violet, { emissive: 0.9 }), NBI);
        for (k = 0; k < 2; k++) for (i = 0; i < NBI; i++) {
          var cx = IX + CHX[(k ? 2 : 0) + (i & 1)];
          bHome[k][i * 3] = cx + (Math.random() - 0.5) * 0.7;
          bHome[k][i * 3 + 1] = IY + (k ? -1 : 1) * (0.42 + Math.random() * 0.5);
          bHome[k][i * 3 + 2] = 0.2 + Math.random() * 0.3;
          bSide[k][i] = (Math.random() - 0.5) * 0.7;
          m4.makeTranslation(bHome[k][i * 3], bHome[k][i * 3 + 1], bHome[k][i * 3 + 2]);
          (k ? kBeads : naBeads).setMatrixAt(i, m4);
        }
        naBeads.frustumCulled = kBeads.frustumCulled = false;
        g.add(naBeads, kBeads);
        tag(g, 'outside', IX - 2.45, IY + 0.6, 0, 0.18, MUTED);
        tag(g, 'inside', IX - 2.4, IY - 0.6, 0, 0.18, MUTED);
        tag(g, 'sodium channels', IX - 0.85, IY + 1.27, 0, 0.19, css(C.amber));
        tag(g, 'potassium channels', IX + 0.95, IY + 1.27, 0, 0.19, css(C.violet));
        naLabel = tag(g, 'm³h = 0.00', IX - 0.85, IY - 1.12, 0, 0.18, css(C.amber));
        kLabel = tag(g, 'n⁴ = 0.00', IX + 0.85, IY - 1.12, 0, 0.18, css(C.violet));
        toxLabel = tag(g, 'TTX', IX, IY + 1.62, 0, 0.19, css(C.coral));
        toxLabel.visible = false;
        // the three gates as bars, 0 to 1
        var gback = box(1.05, 1.16, 0.06, PW.mat(C.ink, { rough: 0.9 }));
        gback.position.set(IX + 2.75, IY, -0.06);
        g.add(gback);
        [[C.amber, 'm'], [C.coral, 'h'], [C.violet, 'n']].forEach(function (e, j) {
          gateBars[j] = box(0.2, 1, 0.1, PW.mat(e[0], { emissive: 0.7 }));
          gateBars[j].position.set(IX + 2.45 + 0.3 * j, IY, 0);
          g.add(gateBars[j]);
          tag(g, e[1], IX + 2.45 + 0.3 * j, IY - 0.78, 0, 0.19, css(e[0]));
        });
        tag(g, 'gates', IX + 2.75, IY + 0.8, 0, 0.18, MUTED);
        // Voyage: the axon itself is instanced, so its stimulating sleeve stands in for it, with the stimulator,
        // its lamp and the membrane of the close-up. The bench legs need ground.
        this.anchors = { stimulator: stim, lamp: lamp, sleeve: sleeve, membrane: leafA };
        // Hands on the scene: a tap on the front of the stimulator box is a zap.
        this.handles = [ { key: 'zap', at: function () { return [-4.3, 4.3, -0.25]; } } ];
        this.voyageStands = legs;

        reset(defaults(controls));
      },
      reset: reset,
      update: update,
      readout: function () {
        var rate = firingRate();
        return [
          ['State', stateText()],
          ['Conduction speed, A to B', st.speed === st.speed ? fmt(st.speed, 1) + ' m/s' : st.allAtOnce ? 'none: the whole axon fired at once' : 'no spike has passed yet'],
          ['Voltage at the white ring', fmt(V[MARK], 1) + ' mV'],
          ['Firing rate', rate > 0 ? fmt(rate, 0) + ' spikes per second' : 'no repeat'],
          ['Peak currents: Na⁺ in, K⁺ out', fmt(st.naPk, 0) + ', ' + fmt(st.kPk, 0) + ' µA/cm²']
        ];
      },
      data: function () {
        var n = st.hCount, start = (st.hHead - n + NHIST) % NHIST, k, i, r;
        dRows.length = n;
        for (k = 0; k < n; k++) {
          i = (start + k) % NHIST; r = dRows[k] || (dRows[k] = []); r.length = 5;
          r[0] = hT[i]; r[1] = hV[i]; r[2] = hM[i]; r[3] = hH[i]; r[4] = hN[i];
        }
        return { title: 'Voltage and gates at the white ring', cols: ['time (ms)', 'voltage (mV)', 'gate m', 'gate h', 'gate n'], rows: dRows };
      },
      panel: {
        title: 'Voltage and gates at the white ring',
        draw: function (ctx, w, h) {
          var t1 = Math.max(st.T, 30), t0 = t1 - 30, n, i;
          var ax = PW.axes(ctx, w, h, { xmin: t0, xmax: t1, ymin: -90, ymax: 60, xLabel: 'time (ms)', yLabel: 'voltage (mV)', xTicks: 3, yTicks: 5 });
          stroke(ctx, ax.x0, ax.Y(ENA), ax.x1, ax.Y(ENA), rgba(C.amber, 0.45), 1, [3, 3]);
          stroke(ctx, ax.x0, ax.Y(EK), ax.x1, ax.Y(EK), rgba(C.violet, 0.5), 1, [3, 3]);
          note(ctx, 'E_Na', ax.x0 + 5, ax.Y(ENA) + 8, css(C.amber));
          note(ctx, 'E_K', ax.x0 + 5, ax.Y(EK) - 7, css(C.violet));
          var gates = [[hM, C.amber], [hH, C.coral], [hN, C.violet]], tagY = [];
          for (i = 0; i < 3; i++) {
            n = unroll(gates[i][0]);
            for (var k = 0; k < n; k++) py[k] = -90 + 150 * py[k];
            if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), rgba(gates[i][1], 0.85), 1);
            // Each gate's letter at its newest end: m and h share a colour under red-green colour blindness.
            if (n > 1) note(ctx, 'mhn'.charAt(i), Math.min(ax.X(px[n - 1]), ax.x1) - 3, endTagY(tagY, ax.Y(py[n - 1]) - 6), css(gates[i][1]), 'right');
          }
          n = unroll(hV);
          if (n > 1) PW.plotLine(ctx, ax, px.subarray(0, n), py.subarray(0, n), TEXT, 2);
          note(ctx, '1', ax.x1 - 4, ax.y0 + 8, MUTED, 'right');
          note(ctx, '0', ax.x1 - 4, ax.y1 - 7, MUTED, 'right');
          note(ctx, 'gates, right scale:', ax.x1 - 58, ax.y0 + 8, MUTED, 'right');
          note(ctx, 'm', ax.x1 - 46, ax.y0 + 8, css(C.amber), 'right');
          note(ctx, 'h', ax.x1 - 34, ax.y0 + 8, css(C.coral), 'right');
          note(ctx, 'n', ax.x1 - 22, ax.y0 + 8, css(C.violet), 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`C_m \frac{dV}{dt} = I - \bar g_{\mathrm{Na}}\, m^3 h\,(V - E_{\mathrm{Na}}) - \bar g_{\mathrm{K}}\, n^4\,(V - E_{\mathrm{K}}) - g_L\,(V - E_L)`,
            note: 'The membrane is a capacitor charged by the injected current and by three ionic currents. Each ionic current is a conductance times the distance of V from that ion\'s battery voltage.' },
          { tex: String.raw`\frac{dx}{dt} = \alpha_x(V)\,(1 - x) - \beta_x(V)\,x = \frac{x_\infty(V) - x}{\tau_x(V)}, \qquad x = m,\ h,\ n`,
            note: 'Each gate is open a fraction x of the time. It opens at the rate α and shuts at the rate β; both depend on the voltage.' },
          { tex: String.raw`\begin{aligned} \alpha_m &= \frac{0.1\,(V+40)}{1 - e^{-(V+40)/10}}, & \beta_m &= 4\,e^{-(V+65)/18}, \\ \alpha_h &= 0.07\,e^{-(V+65)/20}, & \beta_h &= \frac{1}{1 + e^{-(V+35)/10}}, \\ \alpha_n &= \frac{0.01\,(V+55)}{1 - e^{-(V+55)/10}}, & \beta_n &= 0.125\,e^{-(V+65)/80} \end{aligned}`,
            note: 'Hodgkin and Huxley\'s fitted rates for the squid axon at 6.3 °C, with V in millivolts and rates per millisecond.' },
          { tex: String.raw`E_X = \frac{RT}{zF}\,\ln\frac{[X]_{\text{out}}}{[X]_{\text{in}}}: \qquad E_{\mathrm{Na}} = +50\ \text{mV}, \quad E_{\mathrm{K}} = -77\ \text{mV}`,
            note: 'The Nernst potential: the voltage at which an ion\'s push down its concentration slope is just balanced. Sodium is crowded outside, potassium inside.' },
          { tex: String.raw`C_m \frac{\partial V}{\partial t} = \frac{a}{2R_i}\,\frac{\partial^2 V}{\partial x^2} - I_{\text{ion}}(V, m, h, n) + I`,
            note: 'The cable equation for an axon of radius a whose core has resistivity R_i. Current that flows along the core charges the membrane ahead.' },
          { tex: String.raw`V = V(x - \theta t) \;\Longrightarrow\; \frac{a}{2R_i\,\theta^2}\,\frac{d^2V}{dt^2} = C_m\frac{dV}{dt} + I_{\text{ion}} \;\Longrightarrow\; \theta = \sqrt{\frac{K a}{2R_i}} \propto \sqrt{a}`,
            note: 'A spike that keeps its shape while moving at speed θ. Only one value K of the combination 2R_iθ²/a gives a wave that returns to rest, so the speed goes as the square root of the radius.' }
        ],
        derive: [
          String.raw`The membrane is a thin layer of fat: an insulator between two salt solutions, so a capacitor, about \(1\ \mu\mathrm{F/cm^2}\). Pumps keep potassium high inside and sodium high outside. Each ion that can cross acts like a battery with its Nernst voltage (see the battery island): \(E_K = -77\) mV, \(E_{Na} = +50\) mV.`,
          String.raw`An open channel is a conductance in series with its battery, so its current is \(g\,(V - E)\). Adding the currents onto the capacitor gives the first equation. At rest mostly potassium channels are open, and \(V\) sits near \(E_K\), at \(-65\) mV.`,
          String.raw`Hodgkin and Huxley found that the conductances depend on voltage and time. Their fit: a potassium channel conducts when four like gates are all open, chance \(n^4\). A sodium channel needs three fast gates open and one slow gate not yet shut, chance \(m^3h\). Each gate flips between two states with the rates \(\alpha(V)\), \(\beta(V)\).`,
          String.raw`Threshold. Push \(V\) up a little: \(m\) rises within a fraction of a millisecond, sodium flows in, and \(V\) rises more. Below threshold the outward potassium and leak currents win and \(V\) falls back. Above it sodium entry feeds itself and \(V\) runs up toward \(E_{Na}\). That is why a spike is all or nothing.`,
          String.raw`The fall. After about 1 ms the slow gate \(h\) shuts the sodium channels and \(n\) opens the potassium channels: \(V\) drops, even below rest. Until \(h\) recovers and \(n\) closes again, a few milliseconds, a second spike is impossible or hard. This refractory time sets the top firing rate and stops the spike from turning back.`,
          String.raw`Along the axon. A slice of length \(\Delta x\) receives current from its neighbours through the core: \(\frac{a}{2R_i}\,\partial^2V/\partial x^2\) per unit of membrane area. The station uses 80 slices of 1 mm with \(R_i = 35.4\ \Omega\,\mathrm{cm}\), steps of 5 µs, an implicit solve for \(V\) and exponential Euler for the gates. Current enters over the first 10 mm. Speed is the 40 mm from A to B divided by the time taken.`,
          String.raw`Speed. Put \(V(x - \theta t)\) into the cable equation. The radius and the speed appear only in \(a/(2R_i\theta^2)\), so \(\theta \propto \sqrt{a}\): four times the diameter, twice the speed. For a 0.5 mm axon the model gives 12.6 m/s at 6.3 °C; warm axons are faster. Because part of the injected current leaks away along the core, the thresholds here are higher than for an isolated patch (2.3 and 6.3 µA/cm²).`,
          String.raw`Myelin gets round the square root. Many wraps of membrane cut the capacitance and the leak of the wrapped stretches, so the signal crosses them almost at once and is renewed only at the gaps (nodes). Speed then grows in proportion to diameter, and a fibre 0.02 mm across can beat the squid's 0.5 mm giant.`
        ],
        tryIt: [
          'Press Zap with strength 15. Then set strength 8 and zap again. Expected: at 15 a spike about 100 mV tall runs down the axon and passes from A to B at 12.6 m/s. Peak currents are about 810 µA/cm² of sodium in and 840 of potassium out. At 8 the sleeve flickers pale and nothing travels.',
          'Raise the steady current step by step, with the diameter at 0.5 mm. Expected: nothing below 4 µA/cm², one spike and then silence from 4 to 9.5, and repeated firing from 10: about 51 spikes per second at 10 and 76 at 20.',
          'Tick TTX and zap at 30. Then untick it and tick TEA. Expected: with TTX there is no spike, state "blocked". With TEA, in this model, the whole axon fires at once after about 3 s and then stays near 0 mV, because nothing is left to pull the voltage back down.',
          'Diameter 0.25 mm, zap. Press Restart, set 1 mm and zap again. Expected: the thick fibre is the faster one, but nowhere near four times faster. A wide core passes current ahead more easily, and it also has more membrane to charge.'
        ],
        facts: [
          'Alan Hodgkin and Andrew Huxley published the model in 1952 and shared the 1963 Nobel Prize in Physiology or Medicine with John Eccles.',
          'The squid giant axon is typically about 0.5 mm across, up to 1 mm or more in large squid, and conducts at about 20 m/s. Myelinated fibres in mammals, a thirtieth as thick, reach about 100 m/s.',
          'Tetrodotoxin (TTX), the poison of the pufferfish, blocks sodium channels and so stops nerves from firing.',
          'After a signal the fibre must recover before it can carry another. On this island a zap of 15 gets through again after 15 ms (15 s on screen) and a zap of 30 after 11 ms. Failed zaps in quick succession also make it harder to fire for about 10 ms.',
          'Scales here: time runs 1000 times slower than real, each ring of the axon is 1 mm, and the membrane close-up is a cartoon of channels that are really a few nanometres wide.'
        ],
        refs: [
          'Hodgkin and Huxley, J. Physiol. 117 (1952) 500–544',
          'Dayan and Abbott, Theoretical Neuroscience',
          'Koch, Biophysics of Computation'
        ],
        hood: {
          model: String.raw`Hodgkin and Huxley's squid axon at 6.3 °C, at rest at \(-65\) mV: \(C_m = 1\ \mu\text{F/cm}^2\); \(\bar g_{Na} = 120\), \(\bar g_K = 36\), \(g_L = 0.3\) mS/cm²; \(E_{Na} = +50\), \(E_K = -77\), \(E_L = -54.4\) mV; the six rate functions are in Theory. The axon is 80 compartments of 1 mm with sealed ends, joined through the core by \(g_{ax} = a/(2R_i\,\Delta x^2)\) per unit of membrane area, with \(R_i = 35.4\ \Omega\,\text{cm}\): 35.3 mS/cm² at a diameter of 0.5 mm. Current enters the first 10 mm: the steady current plus, for 1 ms after a zap, the zap strength. TTX sets \(\bar g_{Na} = 0\); TEA sets \(\bar g_K = 0\).`,
          method: 'The time step is 5 µs. Each step first moves the three gates of every compartment, exactly for the voltage held fixed over the step (exponential Euler), then solves all the voltages by backward Euler: one tridiagonal solve along the axon. First order in time, stable for any diameter. The scene plays 1 ms per second, 200 steps, at most 40 a frame. Start and Restart: every compartment at −65 mV with its gates at their steady values there; nothing fires until a zap or a steady current arrives. If a voltage ever stops being a number, the axon is put back to rest.',
          observables: 'Speed is 40 mm over the time between upward passes through −20 mV at ring A (25 mm) and ring B (65 mm), re-armed below −40 mV; under 1 ms apart counts as "fired at once". Firing rate needs three spikes at the white ring (50 mm) whose last two gaps agree within 30 %. Peak currents are the largest Na⁺ and K⁺ currents at the ring since the voltage last rose past −55 mV. A zap is judged when a spike passes 14 mm (above −20 mV), or after 2 ms when nothing in the first 25 mm is above −50 mV. A failed zap is called too weak if it is below the resting threshold, measured on this model for each slider diameter (8 µA/cm² at 0.1 mm, 11 at 0.5 mm, 13 at 1 mm; a fit off the slider), and "still recovering" otherwise. The graph keeps 30 ms, one sample every 0.05 ms.',
          units: 'Real units: ms, mV, µA/cm², mS/cm², mm. Time is slowed 1000 times. The 80 mm of axon are drawn 10 m long; the drawn thickness grows with the diameter but is not to scale. The close-up of the membrane is a cartoon: its gaps follow m³ and n⁴ at the white ring, the ball follows h, and the streams of beads follow the two currents. Stimulus strengths are current per area of membrane under the sleeve, not the current of an electrode.',
          limits: 'One temperature: the rates are those for 6.3 °C, with no factor for warmer axons, so recovery is slow (15 ms before a zap of 15 gets through again, 11 ms for 30) and failed zaps raise the threshold for about 10 ms. The 1 mm compartments are coarse: a spike spans about a dozen of them. The axon is uniform and bare; myelin is described, not simulated. The gates are smooth averages over many channels, so there is no channel noise, and ion concentrations never change. With TEA this model has no other way to bring the voltage down, and stays switched on.',
          open: 'How the voltage sensors of a channel pull its pore open, atom by atom, is the subject of current structural work. The squid spike is wasteful: its sodium and potassium currents overlap, and some mammalian axons send a spike for far less charge (Alle, Roth and Geiger, 2009). How far evolution has tuned channels for energy rather than for speed is open. So is the reliability of spike timing in thin fibres, where the channels are few.',
          primary: [
            'Hodgkin and Huxley, J. Physiol. 117, 500 (1952)',
            'Huxley and Stämpfli, J. Physiol. 108, 315 (1949)',
            'Narahashi, Moore and Scott, J. Gen. Physiol. 47, 965 (1964)',
            'Alle, Roth and Geiger, Science 325, 1405 (2009)'
          ]
        }
      }
    });
  })();

})();
