(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;
  var TXT = '#e8ecf4', MUTED = '#a3adc9';
  var FONT = '600 11px "Inter", system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function fmt(x, d) {
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');   // true minus sign, as in the other station files
  }
  function signed(x, d) { var s = fmt(x, d); return x > 0 && parseFloat(s) !== 0 ? '+' + s : s; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(x, d) { x = +x; return x === x ? x : d; }
  function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  // Rows for data(): n arrays of width w taken from a pool that only grows, so "Copy data" allocates almost nothing.
  function dataRows(pool, n, w) { while (pool.length < n) pool.push(new Array(w)); return pool.slice(0, n); }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  var css = PW.css;
  function rgba(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  function at(parent, obj, x, y, z) { obj.position.set(x, y, z); parent.add(obj); return obj; }
  function text(parent, str, x, y, z, h, color) {
    return at(parent, PW.label(str, { h: h || 0.3, color: color || TXT }), x, y, z);
  }
  function lineOf(pts, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex, transparent: opacity < 1, opacity: opacity }));
  }
  function rod(parent, x, y0, y1, z, r, material) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(0.01, y1 - y0), 12), material);
    return at(parent, m, x, (y0 + y1) / 2, z);
  }

  var SUPS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  // Scientific notation with real superscripts: sci(8.73e-14, 2) = '8.73×10⁻¹⁴'. Plain digits between 0.01 and 10000.
  function sci(x, d) {
    d = d === undefined ? 2 : d;
    if (!(x === x)) return '–';
    if (x === 0) return '0';
    if (!isFinite(x)) return x > 0 ? '∞' : '−∞';
    var a = Math.abs(x);
    if (a >= 0.01 && a < 1e4) return (x < 0 ? '−' : '') + String(Number(a.toPrecision(d + 1)));
    var parts = a.toExponential(d).split('e'), ex = String(parseInt(parts[1], 10)), sup = '';
    for (var i = 0; i < ex.length; i++) sup += SUPS[ex.charAt(i)] || '';
    return (x < 0 ? '−' : '') + parts[0] + '×10' + sup;
  }
  // A share between 0 and 1 as a percentage that stays readable right up to the ends.
  // For a sentence that is translated: a share too small to print plainly is said in words, never with an exponent.
  function pctPlain(x) {
    if (!(x === x)) return '–';
    if (x < 0.001) return x <= 0 ? '0 %' : 'under 0.1 %';
    if (x > 0.999) return x >= 1 ? '100 %' : 'over 99.9 %';
    return fmt(100 * x, 1) + ' %';
  }
  function pct(x) {
    if (!(x === x)) return '–';
    if (x <= 0) return '0 %';
    if (x >= 1) return '100 %';
    if (x < 0.001) return sci(100 * x, 1) + ' %';
    if (x > 0.999) return 'over 99.9 %';
    return fmt(100 * x, 1) + ' %';
  }

  // Graph helpers. PW.axes returns the frame in CSS px: x0 left, x1 right, y0 top, y1 bottom.
  function note(ctx, str, x, y, color, align) {
    ctx.save();
    ctx.font = FONT;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || TXT;
    ctx.fillText(str, x, y);
    ctx.restore();
  }
  function legend(ctx, x, y, items) {
    ctx.save();
    ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    for (var i = 0; i < items.length; i++) {
      ctx.fillStyle = items[i][0];
      ctx.fillRect(x, y + i * 14 - 1, 12, 3);
      ctx.fillStyle = TXT;
      ctx.fillText(items[i][1], x + 17, y + i * 14);
    }
    ctx.restore();
  }
  function dot(ctx, x, y, r, color, hollow) {
    if (!isFinite(x) || !isFinite(y)) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (hollow) { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); } else { ctx.fillStyle = color; ctx.fill(); }
    ctx.restore();
  }
  function seg(ctx, x0, y0, x1, y1, color, width, dash) {
    if (!isFinite(x0 + y0 + x1 + y1)) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    if (dash && ctx.setLineDash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }
  // Filled rectangle given in data units, clipped to the frame.
  function band(ctx, ax, xa, xb, ya, yb, color) {
    var l = clamp(Math.min(ax.X(xa), ax.X(xb)), ax.x0, ax.x1), r = clamp(Math.max(ax.X(xa), ax.X(xb)), ax.x0, ax.x1);
    var t = clamp(Math.min(ax.Y(ya), ax.Y(yb)), ax.y0, ax.y1), b = clamp(Math.max(ax.Y(ya), ax.Y(yb)), ax.y0, ax.y1);
    if (!(r > l) || !(b > t)) return;
    ctx.save();
    ctx.fillStyle = color;
    ctx.fillRect(l, t, r - l, b - t);
    ctx.restore();
  }

  // ── core:twostate ── pure numbers, no three.js; tested in node
  var R_GAS = 8.314;          // J/(mol·K)
  var FARADAY = 96485;        // C/mol
  // Exact step for molecules that flip A → B at rate kf and B → A at rate kr, each on its own.
  // Over a time dt a two-state chain goes A → B with probability x·(1 − e^(−(kf+kr)·dt)), x = kf/(kf + kr),
  // and B → A with (1 − x)·(1 − e^(−(kf+kr)·dt)). With kr = 0 this is the 1 − e^(−k·dt) of plain decay.
  // Any dt gives the right balance point and the right relaxation rate kf + kr.
  function flipProbs(kf, kr, dt, out) {
    var s = kf + kr, e = s > 0 ? -Math.expm1(-s * dt) : 0;
    out.ab = s > 0 ? kf / s * e : 0;
    out.ba = s > 0 ? kr / s * e : 0;
    return out;
  }
  // state[i] is 0 (A) or 1 (B). Writes the indices that flipped into `flipped` and returns how many.
  function stepTwoState(state, n, pab, pba, rnd, flipped) {
    var m = 0;
    for (var i = 0; i < n; i++) {
      if (rnd() < (state[i] ? pba : pab)) { state[i] ^= 1; flipped[m++] = i; }
    }
    return m;
  }
  // ── end core:twostate ──

  // A scale post: one upright, a tick every `step`, and a number wherever label(v) returns a string.
  function scalePost(g, x, z, yOf, lo, hi, step, label, title) {
    var ya = yOf(lo), yb = yOf(hi);
    var post = at(g, box(0.05, yb + 0.1, 0.05, PW.mat(C.steel, { emissive: 0.5 })), x, (yb + 0.1) / 2, z);      // stands on the ground
    var n = Math.round((hi - lo) / step) + 1;
    var ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.025, 0.05), PW.mat(C.paper, { emissive: 0.7 }), n);
    var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ps = new THREE.Vector3(), sc = new THREE.Vector3();
    for (var i = 0; i < n; i++) {
      var v = lo + i * step, str = label(v);
      m4.compose(ps.set(x + (str ? 0.15 : 0.09), yOf(v), z), q, sc.set(str ? 0.34 : 0.2, 1, 1));
      ticks.setMatrixAt(i, m4);
      if (str) text(g, str, x - 0.42, yOf(v), z, 0.22, css(C.steel));
    }
    ticks.frustumCulled = false;
    g.add(ticks);
    text(g, title, x + 0.45, yb + 0.45, z, 0.24, css(C.steel));
    return post;
  }

  // A thermometer whose column follows the slider. marks: the temperatures that get a line and a number.
  function thermometer(g, x, z, y0, hgt, tmin, tmax, marks) {
    var bulb = at(g, new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), PW.mat(C.coral, { emissive: 0.8 })), x, y0 - 0.1, z);
    at(g, box(0.16, hgt + 0.1, 0.1, PW.mat(C.ink, { rough: 0.8 })), x, y0 + (hgt + 0.1) / 2, z - 0.03);
    var stand = at(g, box(0.07, y0 - 0.2, 0.07, PW.mat(C.steel, { metal: 0.5, rough: 0.4 })), x, (y0 - 0.2) / 2, z - 0.03);          // stand
    var fill = at(g, box(0.08, 1, 0.08, PW.mat(C.coral, { emissive: 0.8 })), x, y0 + 0.5, z + 0.03);
    var lines = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.02, 0.12), PW.mat(C.paper, { emissive: 0.7 }), marks.length);
    var m4 = new THREE.Matrix4();
    marks.forEach(function (T, i) {
      var y = y0 + hgt * (T - tmin) / (tmax - tmin);
      m4.makeTranslation(x, y, z);
      lines.setMatrixAt(i, m4);
      text(g, String(T), x + 0.48, y, z, 0.2, css(C.steel));
    });
    lines.frustumCulled = false;
    g.add(lines);
    var label = text(g, 'T', x, y0 + hgt + 0.45, z, 0.26, css(C.coral));
    return {
      bulb: bulb, stand: stand,             // for the voyage
      set: function (T) {
        var h = hgt * clamp((T - tmin) / (tmax - tmin), 0.02, 1);
        fill.scale.y = h;
        fill.position.y = y0 + h / 2;
        setText(label, Math.round(T) + ' K');
      }
    };
  }

  // ───────────────────────── 34. Energy and equilibrium ─────────────────────────
  (function () {
    var N = 300;                // molecules
    var FAST = 0.5;             // 1/s: the faster of the two hop rates, one hop per molecule per 2 s
    var PUSH = 60;              // molecules moved by one press of a button
    var Y_FLOOR = 0.3, Y_A = 3.0;                    // m: top of the plinth; top of platform A (the zero of the scale)
    var H_SCALE = 0.055;        // m of height per kJ/mol
    var EDGE = 0.55, W0 = 2.0, DEPTH = 2.2, SLAB = 0.16;
    var RM = 0.07, HOP_T = 0.6, ARC = 0.8;
    var FLUX_M = 0.04, FLUX_MAX = 2.6;               // m of arrow per hop/s, and the longest arrow
    var Y_FWD = 7.05, Y_BACK = 6.55;
    var NG = 201;

    // ── core:equil ── pure numbers, no three.js; tested in node
    // dH in kJ/mol, dS in J/(mol·K), T in K. Energies come back in J/mol.
    function dG0(dH, dS, T) { return dH * 1000 - T * dS; }
    function lnK(dH, dS, T) { return -dG0(dH, dS, T) / (R_GAS * T); }
    // Share of B at balance, K/(1 + K), written so that a huge or tiny K cannot overflow.
    function shareB(lnk) { return 1 / (1 + Math.exp(-lnk)); }
    // Detailed balance: kf/kr = K. The faster of the two is `fast`.
    function hopRates(lnk, fast, out) {
      if (lnk >= 0) { out.kf = fast; out.kr = fast * Math.exp(-lnk); }
      else { out.kf = fast * Math.exp(lnk); out.kr = fast; }
      return out;
    }
    function xlnx(x) { return x > 0 ? x * Math.log(x) : 0; }
    // Gibbs energy of one mole of mixture, measured from pure A: x·ΔG° + RT[x ln x + (1 − x) ln(1 − x)].
    function gMix(x, g0, T) { return x * g0 + R_GAS * T * (xlnx(x) + xlnx(1 - x)); }
    // ΔG = ΔG° + RT ln Q with Q = x/(1 − x): the slope of gMix.
    function dGnow(x, g0, T) { return g0 + R_GAS * T * Math.log(x / (1 - x)); }
    // ── end core:equil ──

    var st = new Uint8Array(N), flipped = new Int16Array(N), pool = new Int16Array(N);
    var mu = new Float32Array(N), mv = new Float32Array(N), ph = new Float32Array(N), om = new Float32Array(N);
    var hp = new Float32Array(N), hx = new Float32Array(N), hy = new Float32Array(N), hz = new Float32Array(N);
    var cx = new Float32Array(N), cy = new Float32Array(N), cz = new Float32Array(N);
    var s = { dH: -10, dS: -20, T: 300, g0: 0, lnk: 0, x: 0.5, kf: 0, kr: 0, nB: 0, wA: W0, wB: W0, yB: Y_A, addA: 0, addB: 0, t: 0, lab: 0,
      pushT: -1 };            // quest latch: when a button last moved molecules, on the clock s.t; −1 before any press
    var probs = { ab: 0, ba: 0 }, rates = { kf: 0, kr: 0 };
    var built = false, rx = 0, ry = 0, rz = 0;
    var balls, platA, platB, pilA, pilB, arrH, labH, arrF, arrR, labF, labR, labA, labB, labK, labS, therm;
    var m4 = new THREE.Matrix4(), o = new THREE.Vector3(), v = new THREE.Vector3();
    var colA = new THREE.Color(C.amber), colB = new THREE.Color(C.sky), tint = new THREE.Color();
    var gx = new Float32Array(NG), gy = new Float32Array(NG), gy2 = new Float32Array(NG);
    var dpool = [];

    var controls = [
      { key: 'dH', label: 'Heat of reaction ΔH°', plain: 'Height of platform B', lvl: 1, min: -40, max: 40, step: 1, value: -10, unit: 'kJ/mol' },
      { key: 'dS', label: 'Entropy of reaction ΔS°', plain: 'Room on platform B', lvl: 2, min: -100, max: 100, step: 5, value: -20, unit: 'J/(mol·K)' },
      { key: 'T', label: 'Temperature', lvl: 1, min: 200, max: 1000, hardMin: 100, hardMax: 2000, step: 10, value: 300, unit: 'K' },
      { key: 'addA', label: 'Turn 60 B into A', lvl: 1, type: 'button' },
      { key: 'addB', label: 'Turn 60 A into B', lvl: 2, type: 'button' }
    ];

    function thermoOf(p) {
      s.dH = clamp(num(p.dH, -10), -40, 40);
      s.dS = clamp(num(p.dS, -20), -100, 100);
      s.T = clamp(num(p.T, 300), 100, 2000);
      s.g0 = dG0(s.dH, s.dS, s.T);
      s.lnk = lnK(s.dH, s.dS, s.T);
      s.x = shareB(s.lnk);
      hopRates(s.lnk, FAST, rates);
      s.kf = rates.kf; s.kr = rates.kr;
      // Width ratio drawn as 3^(ΔS°/100): from 1/3 to 3 across the slider. The true ratio e^(ΔS°/R) is printed.
      s.wA = W0 * Math.pow(3, -s.dS / 200);
      s.wB = W0 * Math.pow(3, s.dS / 200);
      s.yB = Y_A + s.dH * H_SCALE;
    }
    // Where molecule i rests at time t: a seat on its platform plus a thermal jiggle that grows as √T.
    function restPos(i, t) {
      var b = st[i], w = b ? s.wB : s.wA, amp = 0.035 * Math.sqrt(s.T / 300);
      rx = (b ? EDGE : -EDGE - w) + (0.05 + 0.9 * mu[i]) * w + amp * Math.sin(0.7 * om[i] * t + 2 * ph[i]);
      ry = (b ? s.yB : Y_A) + RM + 1.6 * amp * Math.abs(Math.sin(om[i] * t + ph[i]));
      rz = (mv[i] - 0.5) * (DEPTH - 0.2);
    }
    function startHop(i) {
      hx[i] = cx[i]; hy[i] = cy[i]; hz[i] = cz[i];
      hp[i] = 0;
      mu[i] = Math.random(); mv[i] = Math.random();
    }
    // Turn up to PUSH molecules of form `from` into the other form, picked at random.
    function push(from) {
      var n = 0, i, j, k;
      for (i = 0; i < N; i++) if (st[i] === from) pool[n++] = i;
      var take = Math.min(PUSH, n);
      for (k = 0; k < take; k++) {
        j = k + Math.floor(Math.random() * (n - k));
        i = pool[j]; pool[j] = pool[k]; pool[k] = i;
        st[i] ^= 1;
        startHop(i);
      }
    }
    function draw(dt) {
      var nB = 0;
      for (var i = 0; i < N; i++) {
        var b = st[i], f = hp[i];
        nB += b;
        restPos(i, s.t);
        if (f < 1) {
          f = Math.min(1, f + dt / HOP_T);
          hp[i] = f;
          var e = smooth(f);
          rx = hx[i] + (rx - hx[i]) * e;
          ry = hy[i] + (ry - hy[i]) * e + ARC * 4 * f * (1 - f);
          rz = hz[i] + (rz - hz[i]) * e;
          tint.copy(b ? colA : colB).lerp(b ? colB : colA, e);
        } else tint.copy(b ? colB : colA);
        cx[i] = rx; cy[i] = ry; cz[i] = rz;
        m4.makeTranslation(rx, ry, rz);
        balls.setMatrixAt(i, m4);
        balls.setColorAt(i, tint);
      }
      s.nB = nB;
      balls.instanceMatrix.needsUpdate = true;
      if (balls.instanceColor) balls.instanceColor.needsUpdate = true;
    }
    // The count of B lies within the thermal scatter of its balance value.
    function balanced() {
      var sd = Math.sqrt(s.x * (1 - s.x) / N);
      return Math.abs(s.nB - N * s.x) <= 2 * sd * N + 0.5;
    }
    function fluxText(f) { return f >= 10 ? fmt(f, 0) : f >= 0.1 ? fmt(f, 1) : sci(f, 1); }
    // Layout every frame; the text labels about 8 times a second (each rewrite redraws a small canvas).
    function statics(dt) {
      var xa = -EDGE - s.wA / 2, xb = EDGE + s.wB / 2, hB = Math.max(0.02, s.yB - SLAB - Y_FLOOR);
      platA.scale.x = s.wA; platA.position.x = xa;
      pilA.position.x = xa;
      platB.scale.x = s.wB; platB.position.set(xb, s.yB - SLAB / 2, 0);
      pilB.scale.y = hB; pilB.position.set(xb, Y_FLOOR + hB / 2, 0);
      arrH.setVec(o.set(0, Y_A, DEPTH / 2 + 0.05), v.set(0, s.yB - Y_A, 0));
      labH.position.set(0, Math.min(Y_A, s.yB) - 0.4, DEPTH / 2 + 0.05);
      labA.position.x = xa;
      labB.position.set(xb, s.yB + 1.0, 0);
      // Flux arrows: hops per second each way, k·(molecules waiting). At balance the two are equal.
      var ff = s.kf * (N - s.nB), fr = s.kr * s.nB;
      var lf = Math.min(FLUX_MAX, ff * FLUX_M), lr = Math.min(FLUX_MAX, fr * FLUX_M);
      arrF.setVec(o.set(-lf / 2, Y_FWD, 0), v.set(lf, 0, 0));
      arrR.setVec(o.set(lr / 2, Y_BACK, 0), v.set(-lr, 0, 0));
      therm.set(s.T);
      if (dt > 0 && (s.lab -= dt) > 0) return;
      s.lab = 0.12;
      setText(labH, 'ΔH° = ' + signed(s.dH, 0) + ' kJ/mol');
      setText(labA, 'A: ' + (N - s.nB));
      setText(labB, 'B: ' + s.nB);
      setText(labF, 'A → B: ' + fluxText(ff) + ' hops/s');
      setText(labR, 'B → A: ' + fluxText(fr) + ' hops/s');
      setText(labK, 'K = ' + sci(Math.exp(s.lnk), 2) + '     ΔG° = ' + fmt(s.g0 / 1000, 1) + ' kJ/mol');
      setText(labS, 'B has ' + sci(Math.exp(s.dS / R_GAS), 1) + ' × as many states as A (width not to scale)');
    }
    function reset(p) {
      if (!built) return;
      thermoOf(p);
      for (var i = 0; i < N; i++) {
        st[i] = 0;                                 // a fresh start: pure A
        mu[i] = Math.random(); mv[i] = Math.random();
        ph[i] = Math.random() * TAU; om[i] = 5 + 5 * Math.random();
        hp[i] = 1;
      }
      s.addA = p.addA | 0; s.addB = p.addB | 0;
      s.t = 0;
      s.pushT = -1;
      draw(0);
      statics(0);
    }

    PW.addStation({
      n: 34,
      title: 'Energy and equilibrium',
      tagline: 'Why reactions stop halfway',
      hook: 'Why don\'t all the balls end up on the lower platform?',
      quest: [
        { ask: 'Heat it up until fewer than half the balls are on the low platform, B.',
          done: function () { return s.dH < 0 && s.x < 0.5 && balanced(); },
          win: 'The balls never stop hopping both ways. Heat throws more of them back up, so the low platform never gets them all.' },
        { ask: 'Now press Turn 60 B into A and wait for the counts to settle.',
          done: function () { return s.pushT >= 0 && s.t - s.pushT > 2 && balanced(); },
          win: 'Knock it off balance and it finds the same mix again, wherever you start from.' }
      ],
      bet: { options: ['They run out of energy', 'Heat kicks some back up', 'Some can never hop'], right: 1,
        miss: 'Many think the balls stop once they land low. They never stop hopping: heat keeps throwing some back up, so both platforms stay filled.', after: 1 },
      notYet: 'This island says where a reaction ends up, but not how long it takes to get there.',
      notYetAt: 35,
      tasks: [
        // Anchor and scale on the temperature where K = 1, T = ΔH°/ΔS° (the last readout row). Anchor: the default
        // −10 kJ/mol and −20 J/(mol·K), 500 K. Set-ups: twice the heat (1000 K), twice the entropy change (250 K),
        // three times the heat with twice the entropy change (750 K; not "both tripled", whose answer is the anchor's
        // own 500 K, so that typing 500 three times won). The answer is on the readout only after the lock-in.
        // No second task: the island's one search over two sliders (B uphill yet in the majority) is its last Try-it.
        { text: 'With ΔH° = −10 kJ/mol and ΔS° = −20 J/(mol·K), K = 1 at 500 K. For the set-up below, at what temperature is K = 1?',
          hint: 'K = 1 when ΔG° = 0: the heat ΔH° and the entropy term TΔS° are then equal. Ask what each change does to that temperature.',
          guess: { unit: 'K', tol: 0.1,
            value: function () { return s.dS !== 0 && s.dH / s.dS > 0 ? 1000 * s.dH / s.dS : null; },
            from: { dH: -10, dS: -20 },
            then: [{ dH: -20, dS: -20 }, { dH: -10, dS: -40 }, { dH: -30, dS: -40 }],
            how: 'K = 1 where ΔH° = TΔS°, so T = ΔH°/ΔS°. Twice the heat: twice the temperature. Twice the entropy change: half. Three times and twice: 1.5 times, 750 K.',
            wrong: [
              // The two changes multiplied where the law divides: 500 K × (ΔH°/−10) × (ΔS°/−20).
              { value: function () { return 500 * (s.dH / -10) * (s.dS / -20); },
                say: 'That raises the temperature with the entropy change. A bigger entropy term catches up with the heat sooner: divide by it.' },
              { value: function () { return 500; },
                say: 'That is the 500 K of the first set-up. The balance between heat and entropy has moved.' }
            ] } }
      ],
      // Anchored on the default reaction heated to 700 K, where the first readout row predicts 33.5 % of B.
      // A has e^(20/8.314) = 11 times as many states as B: the scene prints the inverse, "B has 0.09 × as many states as A".
      // With equal room (ΔS° = 0) the same step at 700 K would leave 84.8 % on B: K/(1 + K) with K = e^(10000/(8.314 × 700)).
      why: { q: 'With B 10 kJ/mol lower, at 700 K only 33.5 % of the balls sit on B. Why fewer than half on the lower platform?',
        options: ['Heat lifts the balls, so the upper platform fills first', 'Platform A has more states, about 11 times as many', 'Heat makes the 10 kJ/mol step matter less'],
        answer: 1,
        because: [
          'Heat lifts nothing: balls hop both ways at every temperature. Height alone could never put more than half of them on the upper platform.',
          'Yes. Heat makes the 10 kJ/mol step count for less, and then the number of states decides. A has 11 times as many, so most balls sit there.',
          'True, but only half the reason. With equal room B would still hold most balls: 85 % at 700 K, never under half. A offers more states.'
        ] },
      explore: { title: 'Reactions that stop halfway' },
      // Heat: the temperature on its typed range, and the share at balance on the higher platform, by the island's own K.
      tools: {
        heat: function (p) {
          var dH = clamp(num(p.dH, -10), -40, 40), dS = clamp(num(p.dS, -20), -100, 100), T = clamp(num(p.T, 300), 100, 2000);
          var x = shareB(lnK(dH, dS, T)), up = dH > 0 ? x : dH < 0 ? 1 - x : x;
          return { t: clamp((T - 200) / 800, 0, 1), share: up,
            note: PW.fmt(T, 0) + ' K · ' + pctPlain(up) + (dH === 0 ? ' on platform B (both level)' : ' on the upper platform') };
        }
      },
      level: 'Second-year university',
      law: 'K = e^(−ΔG°/RT)',
      text: 'Three hundred molecules hop between two forms, A and B. The platform heights differ by the heat of reaction, and the widths show how many states each form has. The hops never stop. Balance comes when as many go one way as the other: the lowest point of the Gibbs energy.',
      controls: controls,
      // Hands on the scene: platform B rides up and down with the heat of reaction (its width follows ΔS°, as in statics).
      handles: [ { key: 'dH', at: function (dH, p) {
        var dS = clamp(num(p.dS, -20), -100, 100);
        return [EDGE + W0 * Math.pow(3, dS / 200) / 2, Y_A + dH * H_SCALE, 0];
      } } ],
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), leg = PW.mat(C.slate, { rough: 0.7, emissive: 0.15 });
        var plinth = at(g, box(10.6, Y_FLOOR, DEPTH + 0.9, dark), 0, Y_FLOOR / 2, 0);

        platA = at(g, box(1, SLAB, DEPTH, PW.mat(C.amber, { emissive: 0.3, rough: 0.5 })), -EDGE - W0 / 2, Y_A - SLAB / 2, 0);
        platB = at(g, box(1, SLAB, DEPTH, PW.mat(C.sky, { emissive: 0.3, rough: 0.5 })), EDGE + W0 / 2, Y_A - SLAB / 2, 0);
        pilA = at(g, box(0.5, Y_A - SLAB - Y_FLOOR, 0.9, leg), -EDGE - W0 / 2, (Y_A - SLAB + Y_FLOOR) / 2, 0);
        pilB = at(g, box(0.5, 1, 0.9, leg), EDGE + W0 / 2, Y_FLOOR + 0.5, 0);

        balls = new THREE.InstancedMesh(new THREE.SphereGeometry(RM, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
        balls.frustumCulled = false;          // the instances spread over both platforms
        g.add(balls);

        // Enthalpy scale, with form A at zero.
        var post = scalePost(g, -5.0, 0, function (h) { return Y_A + h * H_SCALE; }, -40, 40, 10, function (h) {
          return h % 20 ? '' : h > 0 ? '+' + h : h < 0 ? '−' + (-h) : '0';
        }, 'H (kJ/mol)');

        arrH = PW.arrow(C.coral);
        g.add(arrH);
        labH = text(g, 'ΔH°', 0, Y_A - 0.4, DEPTH / 2 + 0.05, 0.26, css(C.coral));
        labA = text(g, 'A', -EDGE - W0 / 2, Y_A + 1.0, 0, 0.36, css(C.amber));
        labB = text(g, 'B', EDGE + W0 / 2, Y_A + 1.0, 0, 0.36, css(C.sky));

        arrF = PW.arrow(C.amber);
        arrR = PW.arrow(C.sky);
        g.add(arrF);
        g.add(arrR);
        labF = text(g, 'A → B', 0, Y_FWD + 0.3, 0, 0.24, css(C.amber));
        labR = text(g, 'B → A', 0, Y_BACK - 0.3, 0, 0.24, css(C.sky));
        labK = text(g, 'K', 0, 7.75, 0, 0.3);
        labS = text(g, '', 0, 0.62, DEPTH / 2 + 0.75, 0.22, css(C.steel));

        therm = thermometer(g, 5.1, 0, 0.9, 3.2, 200, 1000, [200, 600, 1000]);

        built = true;
        var p = defaults(controls);
        reset(p);
        // Still frame: the mixture already at balance.
        var nB = Math.round(N * s.x);
        for (var i = 0; i < N; i++) st[i] = i < nB ? 1 : 0;
        draw(0);
        statics(0);
        // Voyage: the molecules are instanced, so the two platforms and the thermometer bulb travel on.
        this.anchors = { platA: platA, platB: platB, bulb: therm.bulb };
        this.voyageStands = [plinth, pilA, pilB, post, therm.stand];
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        thermoOf(p);
        if ((p.addA | 0) !== s.addA) { s.addA = p.addA | 0; push(1); s.pushT = s.t; }
        if ((p.addB | 0) !== s.addB) { s.addB = p.addB | 0; push(0); s.pushT = s.t; }
        if (dt > 0) {
          s.t += dt;
          flipProbs(s.kf, s.kr, dt, probs);
          var m = stepTwoState(st, N, probs.ab, probs.ba, Math.random, flipped);
          for (var j = 0; j < m; j++) startHop(flipped[j]);
        }
        draw(dt > 0 ? dt : 0);
        statics(dt > 0 ? dt : 0);
      },
      readout: function () {
        var x = s.nB / N, sd = Math.sqrt(s.x * (1 - s.x) / N);
        var even = balanced();
        var now;
        if (s.nB === 0) now = 'Q = 0, no B yet: ' + (even ? 'at balance' : 'drives A → B');
        else if (s.nB === N) now = 'Q → ∞, no A left: ' + (even ? 'at balance' : 'drives B → A');
        else {
          var dg = dGnow(x, s.g0, s.T) / 1000;
          now = 'Q = ' + sci(x / (1 - x), 2) + ', ΔG = ' + fmt(dg, 2) + ' kJ/mol: ' +
            (even ? 'at balance, within the scatter' : dg < 0 ? 'drives A → B' : 'drives B → A');
        }
        var tk;
        if (s.dH === 0 && s.dS === 0) tk = 'every temperature';
        else if (s.dS !== 0 && s.dH / s.dS > 0) {
          tk = fmt(1000 * s.dH / s.dS, 0) + ' K (K > 1 ' + (s.dH < 0 ? 'below' : 'above') + ' it)';
        } else tk = 'no temperature: K ' + (s.g0 < 0 ? '> 1' : '< 1') + ' always';
        return [
          ['Share of B', 'predicted ' + pct(s.x) + ', counted ' + fmt(100 * x, 1) + ' % (scatter ±' + fmt(100 * sd, 1) + ' %)'],
          ['ΔG° = ΔH° − TΔS°', fmt(s.g0 / 1000, 2) + ' kJ/mol'],
          ['Equilibrium constant K', sci(Math.exp(s.lnk), 2)],
          ['Now: Q and ΔG = ΔG° + RT ln Q', now],
          ['K = 1 at', tk]
        ];
      },
      readoutCore: 1,
      data: function () {
        var T2 = s.T <= 800 ? s.T + 200 : s.T - 200, g2 = dG0(s.dH, s.dS, T2), rows = dataRows(dpool, NG, 3);
        for (var i = 0; i < NG; i++) {
          var x = i / (NG - 1);
          rows[i][0] = x; rows[i][1] = gMix(x, s.g0, s.T) / 1000; rows[i][2] = gMix(x, g2, T2) / 1000;
        }
        return { title: 'Gibbs energy of the mixture, measured from pure A',
          cols: ['share of B', 'G at ' + Math.round(s.T) + ' K (kJ/mol)', 'G at ' + Math.round(T2) + ' K (kJ/mol)'], rows: rows };
      },
      panel: {
        title: 'Gibbs energy of the mixture',
        draw: function (ctx, w, h) {
          var T2 = s.T <= 800 ? s.T + 200 : s.T - 200, g2 = dG0(s.dH, s.dS, T2), i;
          var lo = 0, hi = Math.max(0, s.g0, g2) / 1000;
          for (i = 0; i < NG; i++) {
            gx[i] = i / (NG - 1);
            gy[i] = gMix(gx[i], s.g0, s.T) / 1000;
            gy2[i] = gMix(gx[i], g2, T2) / 1000;
            lo = Math.min(lo, gy[i], gy2[i]);
          }
          // The exact minimum, −RT ln(1 + K), may fall between two grid points.
          var xm = s.x, gm = gMix(xm, s.g0, s.T) / 1000, xm2 = shareB(-g2 / (R_GAS * T2)), gm2 = gMix(xm2, g2, T2) / 1000;
          lo = Math.min(lo, gm, gm2);
          var pad = Math.max(0.15, 0.08 * (hi - lo));
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 1, ymin: lo - pad, ymax: hi + pad,
            xLabel: 'share of B, x', yLabel: 'G − G(pure A)  (kJ/mol)', xTicks: 4, yTicks: 4 });
          PW.plotLine(ctx, ax, gx, gy2, rgba(C.steel, 0.75), 1.2);
          dot(ctx, ax.X(xm2), ax.Y(gm2), 2.5, rgba(C.steel, 0.9));
          PW.plotLine(ctx, ax, gx, gy, css(C.amber), 2.2);
          seg(ctx, ax.X(xm), ax.Y(gm), ax.X(xm), ax.y1, css(C.amber), 1, [3, 3]);
          dot(ctx, ax.X(xm), ax.Y(gm), 4, css(C.amber));
          var xc = s.nB / N;
          dot(ctx, ax.X(xc), ax.Y(gMix(xc, s.g0, s.T) / 1000), 5, css(C.white), true);
          note(ctx, 'minimum: x = K/(1 + K)', ax.X(xm) + (xm < 0.5 ? 6 : -6), ax.y1 - 9, css(C.amber), xm < 0.5 ? 'left' : 'right');
          // Both ends of the curve are high and its middle is low, so the top centre is always free.
          legend(ctx, (ax.x0 + ax.x1) / 2 - 62, ax.y0 + 10, [
            [css(C.amber), 'G(x) at ' + Math.round(s.T) + ' K'],
            [rgba(C.steel, 0.9), 'the same at ' + Math.round(T2) + ' K'],
            [css(C.white), 'ring: the molecules now']
          ]);
        }
      },
      deep: {
        ladder: {
          words: [
            'Two things decide where the balls sit. Low places are favoured, because falling gives off heat. Roomy places are favoured too, because there are more ways to be there.',
            'Heat keeps every ball hopping both ways. If it is cold enough, the lower platform wins. The hotter it gets, the less the height matters and the more the room does.',
            'The reaction seems to stop when as many balls hop one way as the other. Nothing has stopped: the two flows are equal.'
          ],
          numbers: function (p) {
            // Each line starts from the figures printed on the line before, so the sums can be redone by hand.
            var f = PW.plain, dH = num(p.dH, -10), dS = num(p.dS, -20), T = num(p.T, 300);
            var ts = PW.round(T * dS / 1000), g = PW.round(dH - ts), rt = PW.round(0.008314 * T), lk = PW.round(-g / rt), k = Math.exp(lk), x = shareB(lk);
            var ks = k >= 1e4 ? 'more than 10000' : k < 0.001 ? 'less than 0.001' : 'about ' + String(Number(k.toPrecision(4)));
            return [
              dH === 0 ? 'Height: the platforms are level, so going from A to B gives off no heat and takes none in: 0.'
                : dH < 0 ? 'Height: going from A to B gives off ' + f(-dH) + ' kJ/mol of heat, written ' + f(dH) + '.'
                : 'Height: going from A to B takes in ' + f(dH) + ' kJ/mol of heat, written +' + f(dH) + '.',
              'Room: temperature × entropy change = ' + f(T) + ' × (' + f(dS) + ') = ' + f(T * dS) + ' J/mol, or ' + f(ts) + ' kJ/mol.',
              'Take the second from the first: ' + f(dH) + ' − (' + f(ts) + ') = ' + f(g) + ' kJ/mol. ' + (g === 0 ? 'Zero: neither side is favoured.' : g < 0 ? 'Below zero favours B.' : 'Above zero favours A.'),
              'Heat jiggles every ball by about R × T = 0.008314 × ' + f(T) + ' = ' + f(rt) + ' kJ/mol. Divide the result above by that, and turn the sign round so that favouring B counts as plus: ' + f(lk) + '.',
              'K is 2.718 raised to that power (the eˣ key on a calculator): ' + ks + ' balls on B for each one on A.',
              x > 0.9995 ? 'So the share on B, K ÷ (1 + K), is more than 99.9 %: nearly all of the 300 balls.'
                : x < 0.0005 ? 'So the share on B, K ÷ (1 + K), is less than 0.1 %: hardly any of the 300 balls.'
                : 'So the share on B is K ÷ (1 + K) = ' + f(100 * x, 1) + ' %, about ' + f(300 * x, 0) + ' of the 300 balls.'
            ];
          },
          law: {
            tex: String.raw`\Delta G^\circ = \Delta H^\circ - T\,\Delta S^\circ \qquad K = \frac{[\mathrm B]}{[\mathrm A]} = e^{-\Delta G^\circ/RT}`,
            letters: [['ΔH°', 'heat taken in going from A to B, in kJ/mol (negative: heat given off)'], ['ΔS°', 'gain in room, called entropy, in J/(mol·K)'], ['T', 'temperature, in kelvin'], ['ΔG°', 'what is left once room is counted, in kJ/mol'], ['K', 'balls on B for each ball on A, at balance'], ['R', 'gas constant, 8.314 J/(mol·K)']],
            use: [
              'ΔG° below zero makes K larger than 1: more B than A. Zero gives an even split. It never gives all or nothing.',
              'Raising T makes the room term count more, so the height matters less. If B is lower but has less room, heating sends balls back to A.'
            ]
          }
        },
        eqs: [
          { tex: String.raw`G = H - TS, \qquad dG \le 0 \quad \text{at fixed } T \text{ and } P`,
            note: 'The second law for a flask at fixed temperature and pressure: the Gibbs energy can only fall. Equilibrium is its lowest point.' },
          { tex: String.raw`\mu_i = \mu_i^\circ + RT\ln a_i`,
            note: 'Chemical potential: the Gibbs energy that one more mole of substance i adds. The activity a is the concentration or pressure divided by its standard value.' },
          { tex: String.raw`\Delta G = \Delta G^\circ + RT\ln Q, \qquad Q = \frac{a_B}{a_A}`,
            note: 'The slope of G along the reaction. Negative: the reaction runs forward. Positive: it runs back. Zero: balance.' },
          { tex: String.raw`K = e^{-\Delta G^\circ/RT}, \qquad \Delta G^\circ = \Delta H^\circ - T\,\Delta S^\circ`,
            note: 'The equilibrium constant is the value of Q at balance. Heat released and entropy gained both push it up.' },
          { tex: String.raw`\frac{d\ln K}{dT} = \frac{\Delta H^\circ}{RT^2}`,
            note: 'Van \'t Hoff: heating lowers K when the reaction gives off heat and raises it when the reaction takes heat in.' },
          { tex: String.raw`K = \frac{q_B}{q_A}\,e^{-\Delta E_0/kT}`,
            note: 'The view from statistics: the number of states within reach on each side, times the Boltzmann factor for the energy gap between them.' }
        ],
        derive: [
          String.raw`The second law says the entropy of the flask plus its surroundings never falls. At fixed \( T \) and \( P \) a reaction that takes in heat \( \Delta H \) removes entropy \( \Delta H/T \) from the surroundings. So \( \Delta S_{\text{total}} = \Delta S - \Delta H/T = -\Delta G/T \ge 0 \), with \( G = H - TS \). The Gibbs energy can only go down.`,
          String.raw`For a mixture, \( G = \sum_i n_i\mu_i \). In an ideal gas or a dilute solution \( \mu_i = \mu_i^\circ + RT\ln a_i \). The logarithm is entropy: the more dilute a substance is, the more places each molecule can be.`,
          String.raw`Let a small amount \( d\xi \) of A turn into B. Then \( dG = (\mu_B - \mu_A)\,d\xi \), so the slope is \( \Delta G = \mu_B^\circ - \mu_A^\circ + RT\ln(a_B/a_A) = \Delta G^\circ + RT\ln Q \).`,
          String.raw`At balance the slope is zero: \( Q = K = e^{-\Delta G^\circ/RT} \). On this island the activities are the shares \( x \) of B and \( 1 - x \) of A, so \( x/(1-x) = K \) and \( x = K/(1+K) \).`,
          String.raw`Integrate the slope from pure A: \( G(x) = x\,\Delta G^\circ + RT\,[\,x\ln x + (1-x)\ln(1-x)\,] \). The bracket comes from the entropy of mixing. Its slope is \( -\infty \) at \( x = 0 \) and \( +\infty \) at \( x = 1 \), so the minimum always lies inside: no reaction in a mixture goes all the way. At the minimum \( G = -RT\ln(1+K) \).`,
          String.raw`Temperature: the Gibbs–Helmholtz relation \( d(\Delta G^\circ/T)/dT = -\Delta H^\circ/T^2 \) gives \( d\ln K/dT = \Delta H^\circ/RT^2 \). If \( \Delta H^\circ \) and \( \Delta S^\circ \) hardly change with \( T \), as assumed here, \( \ln K = -\Delta H^\circ/RT + \Delta S^\circ/R \) and \( K = 1 \) at \( T = \Delta H^\circ/\Delta S^\circ \).`,
          String.raw`Le Chatelier's principle follows. Heat a reaction that gives off heat and \( K \) falls, so it runs back and takes heat in. Add A and \( Q \) drops below \( K \), so \( \Delta G < 0 \) and A is used up. Each time the mixture rolls downhill on the new \( G(x) \).`,
          String.raw`Statistics says the same. A molecule is found in form B rather than A with odds \( (q_B/q_A)\,e^{-\Delta E_0/kT} \): the count of states times the Boltzmann factor. Roughly, the platform heights stand for \( \Delta H^\circ \) and the widths for \( e^{\Delta S^\circ/R} \). The molecules hop at rates with \( k_f/k_r = K \) (detailed balance), so a push away from balance dies out as \( e^{-(k_f + k_r)t} \). In the scene the faster rate is fixed at 0.5 per second and the widths are drawn on a compressed scale.`
        ],
        tryIt: [
          'Leave the default settings (ΔH° = −10 kJ/mol, ΔS° = −20 J/(mol·K), 300 K). Expected: ΔG° = −4.00 kJ/mol, K = 4.97 and 83.3 % of B, about 250 of the 300. The count wanders by about ±2 %. The two flux arrows are equal, about 25 hops per second each way.',
          'Press Turn 60 B into A. Expected: the share of B drops by 20 points, Q falls to about 1.7 and ΔG to about −2.6 kJ/mol, which drives A → B. The push dies out at the rate k_f + k_r = 0.60 per second: back within the scatter after 2 to 3 seconds.',
          'Raise the temperature from 300 K to 500 K, then to 700 K. Expected: K falls from 4.97 to 1.00 to 0.50, and B from 83 % to 50 % to 33 %. This reaction gives off heat, so heating pushes it back: Le Chatelier.',
          'Set ΔH° = +20 kJ/mol and ΔS° = +60 J/(mol·K), then raise the temperature from 300 K to 500 K. Expected: B is uphill, but it has about 1,400 times more states. At 300 K, K = 0.45 and 31 % of B. K passes 1 at 333 K. At 500 K, K = 11 and 92 % of B. Entropy wins when it is hot.'
        ],
        facts: [
          'Making ammonia, N₂ + 3H₂ ⇌ 2NH₃, gives off heat: ΔH° = −92 kJ/mol. Heat lowers the yield, so Haber–Bosch plants run near 450 °C and 200 atm, a compromise between yield and speed.',
          'Splitting ATP into ADP and phosphate has ΔG°′ ≈ −30.5 kJ/mol. Cells keep the mixture far from balance, so each split releases even more.',
          'Josiah Willard Gibbs published the theory in 1876–78, in "On the Equilibrium of Heterogeneous Substances".'
        ],
        refs: [
          'Atkins and de Paula, Physical Chemistry',
          'Dill and Bromberg, Molecular Driving Forces',
          'Schroeder, An Introduction to Thermal Physics, chapter 5'
        ],
        hood: {
          model: String.raw`Three hundred molecules, each in form A or B, flip independently: A → B at rate \( k_f \) and B → A at rate \( k_r \). The code sets \( \ln K = -(\Delta H^\circ - T\Delta S^\circ)/RT \) with \( R = 8.314 \) J/(mol·K) and both \( \Delta H^\circ \) and \( \Delta S^\circ \) independent of \( T \). Detailed balance fixes the ratio, \( k_f/k_r = K \); the faster of the two is pinned at 0.5 per second and the other is \( 0.5\,e^{-|\ln K|} \) per second. The absolute rate is a choice for the eye, not a prediction. Inputs are clamped to \( |\Delta H^\circ| \le 40 \) kJ/mol, \( |\Delta S^\circ| \le 100 \) J/(mol·K) and \( 100 \le T \le 2000 \) K.`,
          method: String.raw`One exact step per frame, for any frame time \( \Delta t \): a molecule in A flips with probability \( x\,(1 - e^{-(k_f+k_r)\Delta t}) \), one in B with \( (1-x)(1 - e^{-(k_f+k_r)\Delta t}) \), where \( x = k_f/(k_f+k_r) \). This is the two-state master equation integrated in closed form, so the balance point and the relaxation rate \( k_f + k_r \) do not depend on the frame rate. One uniform random number per molecule per frame. Restart begins from pure A; the still frame is set at balance. A button flips 60 molecules picked at random (or all there are). Each hop is then drawn as a 0.6 s arc.`,
          observables: String.raw`"Share of B" compares \( K/(1+K) \) with the count \( n_B/300 \). The scatter is the binomial \( \sqrt{x(1-x)/300} \), and "at balance" means the count lies within two of these (plus half a molecule). \( Q \) and \( \Delta G = \Delta G^\circ + RT\ln Q \) use the counted share. "K = 1 at" is \( \Delta H^\circ/\Delta S^\circ \) when the two have the same sign. The flux labels are \( k_f n_A \) and \( k_r n_B \) in hops per second. The graph is \( G(x) = x\,\Delta G^\circ + RT[x\ln x + (1-x)\ln(1-x)] \) on 201 points, again 200 K hotter (colder above 800 K), with the ring at the counted share. Scene labels refresh every 0.12 s.`,
          units: String.raw`Energies are real, in kJ/mol; temperature in kelvin. Time is not: one scene second is whatever makes the faster hop rate 0.5 per second. Platform B stands 0.055 m higher per kJ/mol of \( \Delta H^\circ \). The widths are drawn in the ratio \( 3^{\Delta S^\circ/100} \) (from 1/3 to 3 across the slider), while the true ratio of states \( e^{\Delta S^\circ/R} \) is printed under the platforms; at +60 J/(mol·K) that is about 1,400. The jiggle of the balls grows as \( \sqrt{T} \) and is decoration. Flux arrows are 0.04 m per hop per second, capped at 2.6 m.`,
          limits: String.raw`An ideal mixture: activities are mole fractions, so there is no solvent, no pressure and no non-ideality. \( \Delta H^\circ \) and \( \Delta S^\circ \) do not change with \( T \) (zero heat-capacity change), which fails over the 100 to 2000 K that the typed range allows. Only A ⇌ B: nothing with a change in the number of molecules, where pressure and dilution shift the balance. The kinetics are a placeholder; real rates follow the barrier, as on the next island. With 300 molecules the share wanders by about 2 %; in a flask of \( 10^{20} \) it would not.`,
          open: String.raw`Equilibrium itself is settled; the live questions sit beside it. Far from balance, exact relations tie work to free-energy differences (Jarzynski 1997, Crooks 1999) and are now tested on single molecules and used to measure \( \Delta G \). Computing \( \Delta G^\circ \) of a reaction in solution from first principles to within about 4 kJ/mol, which is a factor of 5 in \( K \) at room temperature, is still hard work and not routine.`,
          primary: [
            'J. W. Gibbs, On the Equilibrium of Heterogeneous Substances, Trans. Connecticut Acad. Arts Sci. 3, 108–248 (1876) and 343–524 (1878)',
            'J. H. van \'t Hoff, Études de dynamique chimique (Frederik Muller, Amsterdam, 1884)',
            'C. Jarzynski, Phys. Rev. Lett. 78, 2690 (1997)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 35. Reaction rates ─────────────────────────
  (function () {
    var N = 200, NSEG = 96, RM = 0.06;
    var X_L = -4.7, X_A = -2.6, X_B = 2.6, X_R = 4.7;      // m: left end, reactant well, product well, right end; the top is at x = 0
    var SLOPE = 2.6;            // m: from a well to the top
    var ZH = 0.8, ZF = ZH + 0.3;                             // half depth of the ridge; z of the arrows in front of it
    var Y_FLOOR = 0.3, Y0 = 1.0, ES = 0.033;                 // plinth top; height of the product well; m per kJ/mol
    var WALL = 45;              // kJ/mol: how far the outer walls rise above their wells
    var HOP_T = 1.1, HMAX = 400, NC = 121;

    // ── core:rates ── pure numbers, no three.js; tested in node
    var A_PRE = 1e13;           // 1/s: pre-exponential factor for A → B, about one vibration
    var A_PRE2 = 1e10;          // L/(mol·s): the same for 2A → B, the rate of meetings. It is also about the diffusion limit
                                // in a liquid (10⁹ to 10¹⁰), and k = A·e^(−Ea/RT) can never pass A.
    var DROP = 20;              // kJ/mol: the products lie this far below the reactants
    var EA_FLOOR = 5;           // kJ/mol: the catalyst never takes the barrier below this
    var T_HALF = 6;             // s: one half-life on the scene clock
    var YEAR = 31557600, AGE = 13.8e9 * YEAR;      // s

    // What the catalyst really takes off the barrier, kJ/mol.
    function lowering(Ea, cat) { return Math.max(0, Math.min(cat, Ea - EA_FLOOR)); }
    function arrhenius(EakJ, T, order) { return (order === 2 ? A_PRE2 : A_PRE) * Math.exp(-EakJ * 1000 / (R_GAS * T)); }
    // First order: ln 2 / k. Second order with [A]₀ = 1 mol/L and −d[A]/dt = k[A]²: 1/(k[A]₀).
    function halfLife(k, order) { return order === 2 ? 1 / k : Math.LN2 / k; }
    // Rates on the scene clock. Time is stretched so that the first half-life lasts T_HALF seconds.
    // The reverse rate uses the same barrier top, so kr/kf = e^(−DROP/RT) whatever the barrier is.
    function sceneRates(order, T, out) {
      out.kf = order === 2 ? 1 / T_HALF : Math.LN2 / T_HALF;
      out.kr = out.kf * Math.exp(-DROP * 1000 / (R_GAS * T));
      return out;
    }
    // Share of A left at balance. First order: kr/(kf + kr). Second order, 2A ⇌ B with a = [A]/[A]₀:
    // da/dt = −kf·a² + kr·(1 − a), so kf·a² + kr·a − kr = 0.
    function aEq(order, kf, kr) {
      if (order !== 2) return kr / (kf + kr);
      return 2 * kr / (kr + Math.sqrt(kr * kr + 4 * kf * kr));
    }
    // Integrated rate laws with the back reaction included, a(0) = 1.
    function lawFirst(t, kf, kr) {
      var ae = kr / (kf + kr);
      return ae + (1 - ae) * Math.exp(-(kf + kr) * t);
    }
    function lawSecond(t, kf, kr) {
      if (!(kr > kf * 1e-14)) return 1 / (1 + kf * t);
      var root = Math.sqrt(kr * kr + 4 * kf * kr);
      var ap = (-kr + root) / (2 * kf), am = (-kr - root) / (2 * kf);        // the two roots; ap is the balance point
      var c = (1 - ap) / (1 - am) * Math.exp(-root * t);
      return (ap - am * c) / (1 - c);
    }
    // The old model's ghost: island 34's rule K = e^(−ΔG°/RT) for these two wells. The wells are alike, so ΔS° = 0 and
    // ΔG° = −DROP at every temperature. No barrier enters. It is the same K as the hops' kf/kr from sceneRates
    // (checked in node for both orders, 150 K to 1500 K in 5 K steps: largest relative gap 2.2e-16, rounding only;
    // aEnd below then equals aEq and the long-time limit of lawFirst and lawSecond to 4.4e-16).
    function kEq(T) { return Math.exp(DROP * 1000 / (R_GAS * T)); }
    // Share of A at the end by that rule. First order, A ⇌ B: K = (1 − a)/a. Second order, in the hops' own terms
    // (da/dt = −kf·a² + kr·(1 − a)): K = (1 − a)/a², so K·a² + a − 1 = 0; the positive root, written to stay exact for large K.
    function aEnd(order, K) { return order === 2 ? 2 / (1 + Math.sqrt(1 + 4 * K)) : 1 / (1 + K); }
    // Exact stochastic steps (Gillespie) for 2A ⇌ B among n0 molecules over a time dt.
    // Pairs form at rate kf/n0·nA(nA − 1)/2, each taking two A; pairs split at rate kr·nB.
    // st = { nA, nB }. Writes +1 (a pair formed) or −1 (a pair split) into ev and returns how many events.
    function stepPairs(st, dt, kf, kr, n0, rnd, ev) {
      var t = 0, m = 0;
      while (m < ev.length) {
        var rf = kf / n0 * st.nA * (st.nA - 1) / 2, rr = kr * st.nB, tot = rf + rr;
        if (!(tot > 0)) break;
        t += -Math.log(1 - rnd()) / tot;
        if (t > dt) break;
        if (rnd() * tot < rf) { st.nA -= 2; st.nB += 1; ev[m++] = 1; }
        else { st.nA += 2; st.nB -= 1; ev[m++] = -1; }
      }
      return m;
    }
    // A time in seconds, in units a person can picture.
    function fmtTime(s) {
      if (!(s === s)) return '–';
      if (!isFinite(s)) return 'forever';
      if (s < 1e-12) return sci(s * 1e15, 1) + ' fs';
      if (s < 1e-9) return sci(s * 1e12, 1) + ' ps';
      if (s < 1e-6) return sci(s * 1e9, 1) + ' ns';
      if (s < 1e-3) return sci(s * 1e6, 1) + ' µs';
      if (s < 0.1) return sci(s * 1e3, 1) + ' ms';
      if (s < 120) return sci(s, 1) + ' s';
      if (s < 7200) return sci(s / 60, 1) + ' minutes';
      if (s < 172800) return sci(s / 3600, 1) + ' hours';
      if (s < YEAR) return sci(s / 86400, 1) + ' days';
      var y = s / YEAR;
      if (y < 1e4) return sci(y, 1) + ' years';
      if (y < 1e6) return sci(y / 1e3, 1) + ' thousand years';
      if (y < 1e9) return sci(y / 1e6, 1) + ' million years';
      if (s < AGE) return sci(y / 1e9, 1) + ' billion years';
      return sci(s / AGE, 1) + ' × the age of the universe';
    }
    // ── end core:rates ──

    // Energy along the reaction path, kJ/mol, for a barrier Ea seen from the reactant well: smooth cosine arcs
    // from well to top to well, and a wall at each end.
    function energy(x, Ea) {
      if (x < X_A) return WALL * 0.5 * (1 - Math.cos(Math.PI * clamp((X_A - x) / (X_A - X_L), 0, 1)));
      if (x < 0) return Ea * 0.5 * (1 - Math.cos(Math.PI * (x - X_A) / SLOPE));
      if (x < X_B) return -DROP + (Ea + DROP) * 0.5 * (1 + Math.cos(Math.PI * x / SLOPE));
      return -DROP + WALL * 0.5 * (1 - Math.cos(Math.PI * clamp((x - X_B) / (X_R - X_B), 0, 1)));
    }
    function yOf(E) { return Y0 + (E + DROP) * ES; }
    // How far a molecule with thermal energy e swings up the inner slope of a well of depth Eb: where the slope reaches e.
    function swing(e, Eb) { return SLOPE / Math.PI * Math.acos(1 - 2 * Math.min(e, 0.5 * Eb) / Eb); }

    var st = new Uint8Array(N), flipped = new Int16Array(N), pr = new Int16Array(N), ev = new Int8Array(48);
    var zc = new Float32Array(N), e1 = new Float32Array(N), ph = new Float32Array(N), om = new Float32Array(N);
    var hp = new Float32Array(N), hx0 = new Float32Array(N), hz0 = new Float32Array(N);
    var cx = new Float32Array(N), cz = new Float32Array(N);
    var ht = new Float32Array(HMAX), ha = new Float32Array(HMAX), hy = new Float32Array(HMAX);
    var lx = new Float32Array(NC), ly = new Float32Array(NC), dx2 = new Float32Array(2), dy2 = new Float32Array(2);
    var s = { order: 1, again: 0, Ea: 75, low: 0, EaCat: 75, T: 300, RT: 2.494, k: 0, half: 0, t: 0, nA: N,
      hn: 0, hstep: 0.25, hnext: 0, drawnEa: NaN, drawnCat: NaN, catOn: null, lab: 0,
      dayEa: -1, dayT: 0, ghost: false, gA: 1 };   // gA: share of A at the end by island 34's rule. Quest latch: the barrier and temperature when the half-life was last longer than a day
    var cnt = { nA: N, nB: 0 }, rates = { kf: 0, kr: 0 }, probs = { ab: 0, ba: 0 };
    var built = false, rx = 0, ry = 0, rz = 0;
    var balls, ridgeBack, ridgeFront, frontMat, arrEa, arrCat, labEa, labCat, labTop, block, labBlock;
    var labA, labB, labHalf, labClock, labOrder, labK, therm;
    var ghostG, labGhost, labGA, labGB;          // the old model's ghost: island 34's end point
    var m4 = new THREE.Matrix4(), o = new THREE.Vector3(), v = new THREE.Vector3();
    var colA = new THREE.Color(C.amber), colB = new THREE.Color(C.sky);
    var dpool = [];
    // Tools on the card: the hill's curve and up to 12 balls, rewritten in place.
    var hillCurve = [], hillBalls = [], BALL_STEP = 17;
    for (var hc = 0; hc < NC; hc++) hillCurve.push([X_L + (X_R - X_L) * hc / (NC - 1), 0]);
    for (hc = 0; hc < 12; hc++) hillBalls.push(0);
    var hillOut = { curve: hillCurve, ball: hillBalls, note: '' };

    var controls = [
      { key: 'Ea', label: 'Barrier height Eₐ', plain: 'Height of the hill', lvl: 1, min: 20, max: 120, step: 1, value: 75, unit: 'kJ/mol' },
      { key: 'T', label: 'Temperature', lvl: 1, min: 250, max: 600, hardMin: 150, hardMax: 1500, step: 5, value: 300, unit: 'K' },
      { key: 'cat', label: 'Catalyst lowers the barrier by', plain: 'Open a lower pass', lvl: 2, min: 0, max: 40, step: 1, value: 0, unit: 'kJ/mol' },
      { key: 'order', label: 'Reaction', lvl: 2, type: 'select', value: 'first', options: [
        { value: 'first', label: 'First order: A → B' }, { value: 'second', label: 'Second order: 2A → B' }] },
      { key: 'again', label: 'Refill the reactant well', plain: 'Start again', lvl: 1, type: 'button' },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];

    // A solid strip under the energy curve between z0 and z1: top, front, back and two end faces in one geometry.
    // reshape(Ea) moves the vertices in place.
    function makeRidge(z0, z1, material) {
      var cols = NSEG + 1, base = cols * 6, pos = new Float32Array((base + 8) * 3), idx = [], c;
      for (c = 0; c < NSEG; c++) {
        var a = c * 6, b = a + 6;
        idx.push(a, a + 1, b + 1, a, b + 1, b);                    // top
        idx.push(a + 3, b + 3, b + 2, a + 3, b + 2, a + 2);        // front
        idx.push(a + 5, b + 4, b + 5, a + 5, a + 4, b + 4);        // back
      }
      idx.push(base + 2, base + 3, base + 1, base + 2, base + 1, base);                   // left end
      idx.push(base + 6, base + 5, base + 7, base + 6, base + 4, base + 5);               // right end
      var geo = new THREE.BufferGeometry();
      var attr = new THREE.BufferAttribute(pos, 3);
      geo.setAttribute('position', attr);
      geo.setIndex(idx);
      var mesh = new THREE.Mesh(geo, material);
      mesh.frustumCulled = false;
      function put(i, x, y, z) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; }
      mesh.reshape = function (Ea) {
        for (var c = 0; c < cols; c++) {
          var x = X_L + (X_R - X_L) * c / NSEG, y = yOf(energy(x, Ea)), i = c * 6;
          put(i, x, y, z0); put(i + 1, x, y, z1);
          put(i + 2, x, y, z1); put(i + 3, x, Y_FLOOR, z1);
          put(i + 4, x, y, z0); put(i + 5, x, Y_FLOOR, z0);
        }
        var yl = yOf(energy(X_L, Ea)), yr = yOf(energy(X_R, Ea));
        put(base, X_L, yl, z0); put(base + 1, X_L, yl, z1); put(base + 2, X_L, Y_FLOOR, z0); put(base + 3, X_L, Y_FLOOR, z1);
        put(base + 4, X_R, yr, z0); put(base + 5, X_R, yr, z1); put(base + 6, X_R, Y_FLOOR, z0); put(base + 7, X_R, Y_FLOOR, z1);
        attr.needsUpdate = true;
        geo.computeVertexNormals();
      };
      return mesh;
    }

    function kinetics(p) {
      s.Ea = clamp(num(p.Ea, 75), 20, 120);
      s.T = clamp(num(p.T, 300), 150, 1500);
      s.low = lowering(s.Ea, clamp(num(p.cat, 0), 0, 40));
      s.EaCat = s.Ea - s.low;
      s.RT = R_GAS * s.T / 1000;                   // kJ/mol
      s.k = arrhenius(s.EaCat, s.T, s.order);
      s.half = halfLife(s.k, s.order);
      if (s.half > 86400) { s.dayEa = s.EaCat; s.dayT = s.T; }
      sceneRates(s.order, s.T, rates);
      s.ghost = !!p.ghost;
      if (s.ghost) s.gA = aEnd(s.order, kEq(s.T));
    }
    // How many times faster the reaction runs 10 K warmer, at the present barrier and temperature (the readout row and task 1).
    function tenK() { return arrhenius(s.EaCat, s.T + 10) / arrhenius(s.EaCat, s.T); }
    // The same factor for another barrier at the present temperature (the anchor of task 1).
    function tenKAt(EakJ) { return arrhenius(EakJ, s.T + 10) / arrhenius(EakJ, s.T); }
    // Share of A left after a real time tReal (s), by the integrated rate law with the way back: the scene clock runs
    // T_HALF scene seconds per real half-life, so this is the panel's amber line read at that real time.
    function leftAfter(tReal) {
      var ts = tReal * T_HALF / s.half;
      return s.order === 2 ? lawSecond(ts, rates.kf, rates.kr) : lawFirst(ts, rates.kf, rates.kr);
    }
    // A count of balls (or pairs) on a ghost mark: two significant digits, one decimal from 10 up.
    function gCount(x) { return x >= 10 ? fmt(x, 1) : sci(x, 1); }
    // Where molecule i rests at time t: it rocks in its well as far as its thermal energy carries it up the slope,
    // drawn on the same energy scale as the ridge. The second molecule of a pair rides beside the first.
    function restPos(i, t) {
      var b = st[i], Ea = zc[i] >= 0 ? s.EaCat : s.Ea;
      var a = swing(e1[i] * s.RT, Ea + (b ? DROP : 0));
      rx = (b ? X_B : X_A) + a * Math.sin(om[i] * t + ph[i]) + (pr[i] >= 0 && pr[i] < i ? 1.8 * RM : 0);
      rz = zc[i];
      ry = yOf(energy(rx, Ea)) + RM;
    }
    function launch(i) { hx0[i] = cx[i]; hz0[i] = cz[i]; hp[i] = 0; }
    function startHop(i) {
      launch(i);
      e1[i] = -Math.log(1 - Math.random());
      if (s.low > 0 && zc[i] < 0.06) zc[i] = 0.08 + 0.62 * Math.random();        // take the catalysed pass at the front
    }
    function pick(b, skip) {
      var i, k;
      for (k = 0; k < 60; k++) { i = Math.floor(Math.random() * N); if (st[i] === b && i !== skip) return i; }
      var start = Math.floor(Math.random() * N);
      for (k = 0; k < N; k++) { i = (start + k) % N; if (st[i] === b && i !== skip) return i; }
      return -1;
    }
    function pairUp() {
      var i = pick(0, -1), j = pick(0, i);
      if (i < 0 || j < 0) return;
      var a = Math.min(i, j), b = Math.max(i, j);
      st[a] = st[b] = 1; pr[a] = b; pr[b] = a;
      startHop(a);
      launch(b);
      zc[b] = zc[a]; e1[b] = e1[a]; ph[b] = ph[a]; om[b] = om[a];
    }
    function splitUp() {
      var i = pick(1, -1);
      if (i < 0) return;
      var j = pr[i];
      st[i] = 0; pr[i] = -1; startHop(i);
      if (j >= 0) { st[j] = 0; pr[j] = -1; ph[j] = Math.random() * TAU; om[j] = 2 + 2 * Math.random(); startHop(j); }
    }
    function sample() {
      if (s.hn === HMAX) {                         // full: keep every second sample and sample half as often
        for (var i = 0; i < HMAX / 2; i++) { ht[i] = ht[2 * i]; ha[i] = ha[2 * i]; }
        s.hn = HMAX / 2;
        s.hstep *= 2;
      }
      ht[s.hn] = s.t; ha[s.hn] = s.nA / N; s.hn++;
      s.hnext = s.t + s.hstep;
    }
    function draw(dt) {
      var nA = 0;
      for (var i = 0; i < N; i++) {
        var f = hp[i], onB = st[i] === 1;
        if (!onB) nA++;
        restPos(i, s.t);
        if (f < 1) {
          f = Math.min(1, f + dt / HOP_T);
          hp[i] = f;
          rx = hx0[i] + (rx - hx0[i]) * smooth(f);
          rz = hz0[i] + (rz - hz0[i]) * smooth(f / 0.3);
          ry = yOf(energy(rx, rz >= 0 ? s.EaCat : s.Ea)) + RM + 0.1 * Math.sin(Math.PI * f);
          onB = rx > 0;                            // the colour turns as it crosses the top
        }
        cx[i] = rx; cz[i] = rz;
        m4.makeTranslation(rx, ry, rz);
        balls.setMatrixAt(i, m4);
        balls.setColorAt(i, onB ? colB : colA);
      }
      s.nA = nA;
      balls.instanceMatrix.needsUpdate = true;
      if (balls.instanceColor) balls.instanceColor.needsUpdate = true;
    }
    // Shapes every frame (the ridges only when they change); the text labels about 8 times a second.
    function statics(dt) {
      if (s.Ea !== s.drawnEa) { ridgeBack.reshape(s.Ea); s.drawnEa = s.Ea; }
      if (s.EaCat !== s.drawnCat) { ridgeFront.reshape(s.EaCat); s.drawnCat = s.EaCat; }
      var cat = s.low > 0;
      if (cat !== s.catOn) {
        s.catOn = cat;
        frontMat.color.setHex(cat ? C.mint : C.steel);
        frontMat.emissive.setHex(cat ? C.mint : C.steel);
        block.visible = labBlock.visible = labCat.visible = cat;
      }
      arrEa.setVec(o.set(-0.55, yOf(0), ZF), v.set(0, s.Ea * ES, 0));
      labEa.position.y = yOf(s.Ea / 2);
      arrCat.setVec(o.set(0.55, yOf(0), ZF), v.set(0, cat ? s.EaCat * ES : 0, 0));
      if (cat) {
        var hb = Math.max(0.05, yOf(s.EaCat) - 0.3 - Y_FLOOR);
        block.scale.y = hb;
        block.position.y = Y_FLOOR + hb / 2;
        labCat.position.y = Math.max(yOf(s.EaCat / 2), yOf(0) + 0.25);
      }
      labTop.position.y = yOf(s.Ea) + 0.4;
      therm.set(s.T);
      if (ghostG.visible !== s.ghost) { ghostG.visible = s.ghost; s.lab = 0; }
      if (dt > 0 && (s.lab -= dt) > 0) return;
      s.lab = 0.12;
      setText(labEa, 'Ea = ' + fmt(s.Ea, 0) + ' kJ/mol');
      if (cat) setText(labCat, 'with catalyst: ' + fmt(s.EaCat, 0));
      var pairs = (N - s.nA) / 2;
      setText(labA, 'A: ' + s.nA);
      setText(labB, s.order === 2 ? 'B (pairs): ' + fmt(pairs, 0) : 'B: ' + (N - s.nA));
      setText(labOrder, s.order === 2 ? 'Second order: 2A → B' : 'First order: A → B');
      setText(labK, 'k = ' + sci(s.k, 2) + (s.order === 2 ? ' L/(mol·s)' : ' per second'));
      setText(labHalf, 'Real half-life: ' + fmtTime(s.half));
      setText(labClock, '1 s here = ' + fmtTime(s.half / T_HALF) + ' of real time');
      if (s.ghost) {
        setText(labGA, 'ends at ' + gCount(N * s.gA));
        setText(labGB, 'ends at ' + gCount(s.order === 2 ? N * (1 - s.gA) / 2 : N * (1 - s.gA)));
      }
    }
    function refill(order) {
      s.order = order;
      for (var i = 0; i < N; i++) {
        st[i] = 0; pr[i] = -1;
        zc[i] = (Math.random() * 2 - 1) * (ZH - 0.08);
        e1[i] = -Math.log(1 - Math.random());
        ph[i] = Math.random() * TAU; om[i] = 2 + 2 * Math.random();
        hp[i] = 1;
      }
      cnt.nA = N; cnt.nB = 0;
      s.t = 0; s.nA = N;
      s.hn = 0; s.hstep = 0.25;
    }
    function reset(p) {
      if (!built) return;
      refill(p.order === 'second' ? 2 : 1);
      s.again = p.again | 0;
      s.dayEa = -1;
      kinetics(p);
      draw(0);
      sample();
      statics(0);
    }

    PW.addStation({
      n: 35,
      title: 'Reaction rates',
      tagline: 'The barrier sets the pace',
      hook: 'A slightly taller hill: how much longer does the reaction take?',
      quest: [
        { ask: 'Raise the hill until the real half-life is longer than a day.',
          done: function () { return s.half > 86400; },
          win: 'A taller hill leaves far fewer balls with enough energy to cross. A little more height, a hugely longer wait.' },
        // Won by heat alone: the hill is at least as high as when the wait was last over a day, and it is warmer.
        { ask: 'Keep the hill high. Now heat it until the half-life drops under a minute.',
          done: function () { return s.dayEa >= 0 && s.EaCat >= s.dayEa && s.T > s.dayT && s.half > 0 && s.half < 60; },
          win: 'Warmth gives more balls the energy to cross. That is why food keeps in the fridge and cooks on the stove.' }
      ],
      bet: { options: ['A little longer', 'A few times longer', 'Vastly longer'], right: 2,
        miss: 'Many expect a small rise to cost a small wait. Each small rise multiplies the wait again, so it soon runs to years.', after: 1 },
      notYet: 'A cell cannot heat itself to speed things up, so how does it speed one reaction and leave the rest alone?',
      notYetAt: 41,
      tasks: [
        // 1. Anchor and scale. The "10 K warmer" factor is e^(Eₐ × c) at a fixed temperature, so whole multiples of the
        // barrier are whole powers of the factor: no logarithm to take. Anchor 30 kJ/mol at 300 K, 1.47 on the readout;
        // then 120 (four times: 4.72), 60 (twice: 2.17), 90 (three times: 3.20), all read from the readout row.
        // The anchor is not the default 75 kJ/mol: from 75 no round multiple fits the slider, and near a factor of 2
        // "twice the factor" and "the factor squared" are too close to tell apart.
        { text: 'At 30 kJ/mol and 300 K, 10 K warmer makes the reaction 1.47 times faster. Raise only the barrier, to the height below: how many times faster now?',
          hint: 'Think of the barrier in slices of 30 kJ/mol. Ask what each further slice does to the factor: add to it, or multiply it?',
          // tol 0.05: at 60 kJ/mol the adding model gives 1.95 against 2.17, 10 % off, and a typed 2.0 passed at 0.1.
          // 1.47 multiplied out by hand (2.16, 3.18, 4.67) stays within 1 %.
          guess: { tol: 0.05,
            value: function () { return tenK(); },
            from: { Ea: 30, T: 300, cat: 0 },
            then: [{ Ea: 120, T: 300, cat: 0 }, { Ea: 60, T: 300, cat: 0 }, { Ea: 90, T: 300, cat: 0 }],
            how: 'Each 30 kJ/mol of barrier multiplies the factor by 1.47. Twice the barrier: 1.47 × 1.47 ≈ 2.2. Three times: ≈ 3.2. Four times: ≈ 4.7.',
            // Wrong models, each from the anchor's own factor at this temperature (tenKAt(30)).
            wrong: [
              { value: function () { return tenKAt(30) * s.EaCat / 30; },
                say: 'That scales the factor in step with the barrier: twice the barrier, twice the factor. Too much here: the factor does not follow the barrier in proportion.' },
              { value: function () { return 1 + (tenKAt(30) - 1) * s.EaCat / 30; },
                say: 'That adds the extra 0.47 once for each 30 kJ/mol. The extras do not add: they compound.' },
              { value: function () { return tenKAt(30); },
                say: 'That is the factor at 30 kJ/mol again. A taller barrier makes the same 10 K count for more.' }
            ] } },
        // 2. Boundary: a temperature that keeps the half-life (the readout row) over a year while 5 K warmer does not.
        // On the slider's 5 K grid that is one setting: at 110 kJ/mol, first order, 275 K (1.7 years; 270 days at
        // 280 K); second order, 325 K (1.5 years; 300 days at 330 K). A typed temperature (Expert) from 274 to 278 K
        // also passes, so the text states the 5 K test and does not say "the warmest".
        { text: 'With a 110 kJ/mol barrier and no catalyst, find a temperature where the real half-life is over a year, but 5 K warmer it is under a year.',
          done: function () { return s.Ea === 110 && s.low === 0 && s.half > YEAR && halfLife(arrhenius(s.EaCat, s.T + 5, s.order), s.order) <= YEAR; },
          none: function () {
            if (s.Ea !== 110) return 'Set Barrier height Eₐ to 110 kJ/mol.';
            if (s.low > 0) return 'Take the catalyst out: set "Catalyst lowers the barrier by" to 0.';
            if (!(s.half > YEAR)) return 'Too warm: the half-life is under a year.';
            return halfLife(arrhenius(s.EaCat, s.T + 5, s.order), s.order) > YEAR ? 'Over a year, and still over a year 5 K warmer. Go warmer.' : '';
          },
          at: { Ea: 110, T: 275, cat: 0 },
          say: 'A few kelvin decide it: 5 K warmer and half of A is gone within the year. Cooling slows a reaction; it never stops it.' }
      ],
      // Anchored at the default set-up, where the readout shows 2.64 and a share of 8.7 × 10⁻¹⁴. In a gas at fixed
      // density the collision rate goes as √T: √(310/300) − 1 = 1.65 %. Heat per molecule goes as T: 3.3 % more.
      why: { q: 'At 75 kJ/mol and 300 K, 10 K warmer makes the reaction 2.64 times faster. Why so much from so small a rise?',
        options: ['Far more molecules have enough energy to cross', 'Each molecule has a little more energy to climb with', 'Molecules move faster and try the hill more often'],
        answer: 0,
        because: [
          'Yes. Only the rare molecules with enough energy cross: about 9 in 10¹⁴ here. 10 K more multiplies that share by 2.64; with a taller hill, by more.',
          'True, but only 3 % more on average, and the average is far below the hill. That alone would hardly change the rate.',
          'In a real gas collisions do get more frequent, but by under 2 % for 10 K: far from 2.64 times. Here the tries are even held fixed.'
        ] },
      explore: { text: 'To react, a ball must climb the hill. Few have enough energy, so a taller hill or a colder flask slows things enormously. The balls show the rate, not real paths. A half-life always lasts six seconds here; the real one is printed.' },
      level: 'Second-year university',
      law: 'k = A·e^(−Eₐ/RT)',
      text: 'To react, a molecule must climb an energy barrier. Few have enough thermal energy, so a higher barrier or a colder flask slows the reaction enormously. A catalyst opens a lower pass. The balls show the rate, not real paths: hops are random draws. A half-life always lasts six seconds; the real one is printed.',
      controls: controls,
      ghost: { of: 34,
        text: 'The pale dashed marks show where the mix ends up, by the rule of island 34. A taller hill does not move them. It only changes how long the wait is, from a second to years.' },
      tools: {
        // Hill: energy(x, Ea) along the path, kJ/mol, with the barrier the reaction now uses (lowered by the catalyst
        // if it is on); products 20 kJ/mol lower. Balls: 12 fixed molecules (every 17th), where the scene draws them now.
        hill: function (p) {
          var Ea = clamp(num(p.Ea, 75), 20, 120), E = Ea - lowering(Ea, clamp(num(p.cat, 0), 0, 40));
          for (var i = 0; i < NC; i++) hillCurve[i][1] = energy(hillCurve[i][0], E);
          for (i = 0; i < 12; i++) hillBalls[i] = clamp(cx[i * BALL_STEP], X_L, X_R);
          hillOut.note = 'Hill ' + PW.fmt(E, 0) + ' kJ/mol high';
          return hillOut;
        },
        // Heat: the temperature on its typed range, and the share with energy above the barrier, e^(−Ea/RT).
        heat: function (p) {
          var Ea = clamp(num(p.Ea, 75), 20, 120), E = Ea - lowering(Ea, clamp(num(p.cat, 0), 0, 40));
          var T = clamp(num(p.T, 300), 150, 1500), f = Math.exp(-E * 1000 / (R_GAS * T));
          return { t: clamp((T - 250) / 350, 0, 1), share: f, note: PW.fmt(T, 0) + ' K · ' + pctPlain(f) + ' can cross the hill' };
        }
      },
      // Hands on the scene: a tap on the reactant well refills it. No drag on the hilltop: 3.3 m for 100 steps of Eₐ
      // is under 1 px a step on a phone.
      handles: [ { key: 'again', at: function () { return [X_A, yOf(0), 0]; } } ],
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), i;
        var plinth = at(g, box(X_R - X_L + 0.5, Y_FLOOR, 2 * ZH + 1.3, dark), 0, Y_FLOOR / 2, 0.15);

        // Two strips side by side: the plain path at the back, the catalysed path at the front.
        ridgeBack = makeRidge(-ZH, 0, PW.mat(C.steel, { rough: 0.8, emissive: 0.12 }));
        frontMat = PW.mat(C.steel, { rough: 0.8, emissive: 0.12 });
        ridgeFront = makeRidge(0, ZH, frontMat);
        g.add(ridgeBack);
        g.add(ridgeFront);

        balls = new THREE.InstancedMesh(new THREE.SphereGeometry(RM, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
        balls.frustumCulled = false;
        g.add(balls);

        var post = scalePost(g, -5.2, 0, yOf, -20, 120, 10, function (E) { return E % 40 ? '' : String(E); }, 'energy (kJ/mol)');

        // Reference level of the reactants, the barrier arrows, and the fixed 20 kJ/mol drop to the products.
        at(g, box(4.4, 0.02, 0.02, PW.mat(C.white, { emissive: 0.8 })), -0.6, yOf(0), ZF);
        arrEa = PW.arrow(C.coral);
        arrCat = PW.arrow(C.mint);
        g.add(arrEa);
        g.add(arrCat);
        labEa = text(g, 'Ea', -1.85, yOf(40), ZF, 0.26, css(C.coral));
        labCat = text(g, 'with catalyst', 2.05, yOf(30), ZF, 0.24, css(C.mint));
        var arrDrop = PW.arrow(C.sky);
        g.add(arrDrop);
        arrDrop.setVec(o.set(1.5, yOf(0), ZF), v.set(0, -DROP * ES, 0));
        text(g, 'products 20 kJ/mol lower', 2.6, Y0 - 0.38, ZF, 0.22, css(C.sky));
        labTop = text(g, 'transition state ‡', 0, yOf(75) + 0.4, 0, 0.24);

        // The catalyst: a block of metal that holds up the lower pass.
        block = at(g, box(1.5, 1, 0.22, PW.mat(0xd9dde6, { metal: 0.9, rough: 0.25, emissive: 0.15 })), 0, 1, ZH + 0.11);
        labBlock = text(g, 'catalyst', 0, Y_FLOOR + 0.3, ZH + 0.3, 0.22, '#d9dde6');

        labA = text(g, 'A', X_A, yOf(WALL) + 0.75, 0, 0.32, css(C.amber));
        labB = text(g, 'B', X_B, yOf(WALL - DROP) + 0.75, 0, 0.32, css(C.sky));
        labOrder = text(g, '', -3.1, 6.95, 0, 0.26);
        labK = text(g, '', -3.1, 6.5, 0, 0.24, css(C.steel));
        labHalf = text(g, '', 3.0, 6.95, 0, 0.28, css(C.amber));
        labClock = text(g, '', 3.0, 6.5, 0, 0.22, css(C.steel));

        therm = thermometer(g, 5.25, 0, 0.9, 3.0, 250, 600, [250, 400, 600]);

        // The old model's ghost, hidden unless its toggle is on: island 34's end counts in dashed paper frames
        // just above each well's own count. It depends on the temperature and the drop, never on the barrier.
        ghostG = new THREE.Group();
        ghostG.visible = false;
        g.add(ghostG);
        var gy = [yOf(WALL) + 1.17, yOf(WALL - DROP) + 1.17], fw = 0.95, fh = 0.2, fp = [];
        for (i = 0; i < 2; i++) {
          var fx = i ? X_B : X_A, fy = gy[i];
          fp.push(fx - fw, fy - fh, 0, fx + fw, fy - fh, 0, fx + fw, fy - fh, 0, fx + fw, fy + fh, 0,
            fx + fw, fy + fh, 0, fx - fw, fy + fh, 0, fx - fw, fy + fh, 0, fx - fw, fy - fh, 0);
        }
        var fgeo = new THREE.BufferGeometry();
        fgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(fp), 3));
        var frames = new THREE.LineSegments(fgeo, new THREE.LineDashedMaterial({ color: C.paper, dashSize: 0.09, gapSize: 0.07, transparent: true, opacity: 0.6 }));
        frames.computeLineDistances();
        ghostG.add(frames);
        labGA = text(ghostG, '', X_A, gy[0], 0, 0.22, rgba(C.paper, 0.75));
        labGB = text(ghostG, '', X_B, gy[1], 0, 0.22, rgba(C.paper, 0.75));
        labGhost = text(ghostG, 'where it ends (island 34)', X_A, gy[0] + 0.42, 0, 0.2, rgba(C.paper, 0.75));

        built = true;
        reset(defaults(controls));
        // Still frame: a run caught after one half-life.
        for (i = 0; i < N; i += 2) st[i] = 1;
        draw(0);
        statics(0);
        // Voyage: the molecules are instanced, so the energy ridge, the thermometer bulb and, when it shows, the catalyst travel on.
        this.anchors = function () {
          var a = { ridge: ridgeBack, bulb: therm.bulb };
          if (block.visible) a.catalyst = block;
          return a;
        };
        this.voyageStands = [plinth, post, therm.stand];
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        var order = p.order === 'second' ? 2 : 1, j, m;
        if (order !== s.order || (p.again | 0) !== s.again) {
          s.again = p.again | 0;
          refill(order);
          kinetics(p);
          draw(0);
          sample();
          s.lab = 0;
        }
        kinetics(p);
        if (dt > 0) {
          s.t += dt;
          if (order === 1) {
            flipProbs(rates.kf, rates.kr, dt, probs);
            m = stepTwoState(st, N, probs.ab, probs.ba, Math.random, flipped);
            for (j = 0; j < m; j++) startHop(flipped[j]);
          } else {
            m = stepPairs(cnt, dt, rates.kf, rates.kr, N, Math.random, ev);
            for (j = 0; j < m; j++) { if (ev[j] > 0) pairUp(); else splitUp(); }
          }
        }
        draw(dt > 0 ? dt : 0);
        if (s.t >= s.hnext) sample();
        statics(dt > 0 ? dt : 0);
      },
      readout: function () {
        var E = s.EaCat;
        return [
          ['Real half-life', fmtTime(s.half) + (s.order === 2 ? ' (the first one)' : '') + '; here it lasts 6 s'],
          ['Share with energy above the barrier', sci(Math.exp(-E / s.RT), 1)],
          ['10 K warmer', fmt(tenK(), 2) + ' times faster'],
          ['Rate constant k', sci(s.k, 2) + (s.order === 2 ? ' L/(mol·s), with [A]₀ = 1 mol/L; diffusion allows at most about 10¹⁰' : ' s⁻¹')],
          ['Speed-up from the catalyst', s.low > 0 ? sci(Math.exp(s.low / s.RT), 1) + ' times (barrier ' + fmt(E, 0) + ' kJ/mol)' : 'none: no catalyst']
        ];
      },
      readoutCore: 3,
      data: function () {
        var second = s.order === 2, rows = dataRows(dpool, s.hn, 3);
        for (var i = 0; i < s.hn; i++) {
          rows[i][0] = ht[i]; rows[i][1] = ha[i];
          rows[i][2] = second ? lawSecond(ht[i], rates.kf, rates.kr) : lawFirst(ht[i], rates.kf, rates.kr);
        }
        return { title: 'Share of A left against scene time, ' + (second ? 'second' : 'first') + ' order (6 s is the first half-life)',
          cols: ['scene time (s)', 'A left, counted (share)', 'A left, rate law with the way back (share)'], rows: rows };
      },
      panel: {
        title: 'Who can cross, and how fast A runs out',
        draw: function (ctx, w, h) {
          var i, split = 0.42, wl = Math.round(w * split), wr = w - wl;
          // Left: the share of molecules per kJ/mol at each energy, f(E) = e^(−E/RT)/RT, on a log scale.
          var EMAX = 130, YLO = -30;
          var axl = PW.axes(ctx, wl, h, { xmin: 0, xmax: EMAX, ymin: YLO, ymax: 0, xLabel: 'energy (kJ/mol)', yLabel: 'log₁₀ share per kJ/mol', xTicks: 2, yTicks: 3 });
          function lf(E) { return -Math.log(s.RT) / Math.LN10 - E / (s.RT * Math.LN10); }
          var ya = Math.max(YLO, lf(s.EaCat)), yb = Math.max(YLO, lf(EMAX));
          var xcut = Math.min(EMAX, -s.RT * Math.LN10 * (YLO + Math.log(s.RT) / Math.LN10));     // where the line leaves the frame
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(axl.X(s.EaCat), axl.Y(YLO));
          ctx.lineTo(axl.X(s.EaCat), axl.Y(ya));
          if (xcut > s.EaCat) ctx.lineTo(axl.X(xcut), axl.Y(Math.max(YLO, lf(xcut))));
          ctx.lineTo(axl.X(EMAX), axl.Y(yb));
          ctx.lineTo(axl.X(EMAX), axl.Y(YLO));
          ctx.closePath();
          ctx.fillStyle = rgba(C.coral, 0.4);
          ctx.fill();
          ctx.restore();
          dx2[0] = 0; dy2[0] = lf(0); dx2[1] = EMAX; dy2[1] = lf(EMAX);
          PW.plotLine(ctx, axl, dx2, dy2, css(C.amber), 2);
          if (s.low > 0) seg(ctx, axl.X(s.Ea), axl.y0, axl.X(s.Ea), axl.y1, MUTED, 1, [3, 3]);
          seg(ctx, axl.X(s.EaCat), axl.y0, axl.X(s.EaCat), axl.y1, css(C.coral), 1.5);
          note(ctx, 'above Ea:', axl.x1 - 5, axl.y0 + 10, css(C.coral), 'right');
          note(ctx, sci(Math.exp(-s.EaCat / s.RT), 1), axl.x1 - 5, axl.y0 + 23, css(C.coral), 'right');

          // Right: A left against scene time. Dots: counted. Line: the integrated rate law, back reaction included.
          var tmax = Math.max(30, 10 * Math.ceil(s.t * 1.05 / 10)), second = s.order === 2;
          var top = second ? 1.1 * (1 + rates.kf * tmax) : 1;
          var opt = { xmin: 0, xmax: tmax, ymin: second ? 1 : 0, ymax: top, xLabel: 'time on the scene clock (s)',
            yLabel: second ? '[A]₀ / [A]' : '[A] / [A]₀', xTicks: 3, yTicks: 4 };
          ctx.save();
          ctx.translate(wl, 0);
          var axr = PW.axes(ctx, wr, h, opt);
          for (i = 0; i < NC; i++) {
            lx[i] = tmax * i / (NC - 1);
            ly[i] = second ? 1 / lawSecond(lx[i], rates.kf, rates.kr) : lawFirst(lx[i], rates.kf, rates.kr);
          }
          PW.plotLine(ctx, axr, lx, ly, css(C.amber), 2);
          // Where the run ends: the balance point, which no barrier and no catalyst can move.
          var ae = aEq(s.order, rates.kf, rates.kr), yEnd = second ? 1 / ae : ae;
          if (yEnd > opt.ymin && yEnd < opt.ymax) {
            seg(ctx, axr.x0, axr.Y(yEnd), axr.x1, axr.Y(yEnd), css(C.mint), 1, [2, 3]);
            note(ctx, 'balance', axr.x1 - 4, axr.Y(yEnd) - 7, css(C.mint), 'right');
          }
          // The old model's ghost: island 34's end point for this temperature, from K alone. It lies on the balance line.
          if (s.ghost) {
            var gEnd = second ? 1 / s.gA : s.gA;
            if (gEnd > opt.ymin && gEnd < opt.ymax) {
              seg(ctx, axr.x0, axr.Y(gEnd), axr.x1, axr.Y(gEnd), rgba(C.paper, 0.75), 1.5, [6, 4]);
              note(ctx, 'where it ends', axr.x0 + 4, axr.Y(gEnd) - 7, rgba(C.paper, 0.85), 'left');
            }
          }
          for (i = 0; i < s.hn; i++) hy[i] = second ? (ha[i] > 0 ? 1 / ha[i] : NaN) : ha[i];
          PW.plotDots(ctx, axr, ht.subarray(0, s.hn), hy.subarray(0, s.hn), css(C.white), 1.8);
          if (!second) {
            seg(ctx, axr.X(T_HALF), axr.Y(0.5), axr.X(T_HALF), axr.y1, MUTED, 1, [3, 3]);
            seg(ctx, axr.x0, axr.Y(0.5), axr.X(T_HALF), axr.Y(0.5), MUTED, 1, [3, 3]);
          }
          // The line always includes the way back. Where that leaves less than 1 % of A at balance the line is the
          // plain law to within the line's width, and is named so; otherwise the legend names what is drawn.
          var plain = !(ae >= 0.01);
          legend(ctx, second ? axr.x0 + 8 : axr.x1 - 118, second ? axr.y0 + 10 : axr.y0 + 10, [
            [css(C.amber), second ? (plain ? '1/[A] = 1/[A]₀ + kt' : 'law with B → 2A') : (plain ? '[A]₀·e^(−kt)' : 'law with B → A')],
            [css(C.white), 'counted']
          ]);
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`k = A\,e^{-E_a/RT}`,
            note: 'The Arrhenius equation. A counts the attempts per second; the exponential is the share of them with enough energy to cross.' },
          { tex: String.raw`\ln k = \ln A - \frac{E_a}{R}\cdot\frac{1}{T}`,
            note: 'Plot ln k against 1/T and you get a straight line whose slope gives the barrier: the Arrhenius plot. It is not drawn here. The panel shows the share of molecules above the barrier, and the readout row "10 K warmer" is one step along that line.' },
          { tex: String.raw`k = \frac{k_B T}{h}\,e^{-\Delta G^\ddagger/RT} = \frac{k_B T}{h}\,e^{\Delta S^\ddagger/R}\,e^{-\Delta H^\ddagger/RT}`,
            note: 'Transition-state theory (Eyring). The factor k_BT/h is 6.2 × 10¹² per second at 298 K.' },
          { tex: String.raw`[A] = [A]_0\,e^{-kt},\quad t_{1/2} = \frac{\ln 2}{k} \qquad\qquad \frac{1}{[A]} = \frac{1}{[A]_0} + kt,\quad t_{1/2} = \frac{1}{k[A]_0}`,
            note: 'Integrated rate laws. Left: first order, A → B. Right: second order, 2A → B, with the rate of loss of A written as k[A]².' },
          { tex: String.raw`K = \frac{k_f}{k_r} = e^{-\Delta G^\circ/RT}`,
            note: 'Detailed balance: at equilibrium the forward and back rates are equal, so the rate constants fix the equilibrium constant. On this island the height axis is the energy along the reaction path. The two wells are alike and no entropy term is added, so for A → B, ΔS° = 0 and ΔG° = ΔH° = −20 kJ/mol at every temperature.' },
          { tex: String.raw`\frac{k_{\text{cat}}}{k} = e^{\Delta E/RT}`,
            note: 'A catalyst that lowers the barrier by ΔE speeds the reaction by this factor, in both directions alike.' }
        ],
        derive: [
          String.raw`Old bonds must stretch before new ones can form, so the energy first rises along the reaction path. The highest point is the transition state. Its height above the reactants is the activation energy \( E_a \).`,
          String.raw`In thermal equilibrium the chance that a molecule has energy \( E \) in the motion along the path is proportional to the Boltzmann factor \( e^{-E/RT} \). The share with more than \( E_a \) is \( \int_{E_a}^{\infty} e^{-E/RT}\,dE/RT = e^{-E_a/RT} \). At 300 K and 75 kJ/mol that is \( 9\times10^{-14} \).`,
          String.raw`Rate constant = attempts per second times the share that succeed: \( k = A\,e^{-E_a/RT} \). For one molecule rearranging, \( A \) is about a vibration frequency, \( 10^{13}\,\mathrm{s^{-1}} \), the value used here. For two molecules that must meet, \( A \) is the rate of meetings, taken here as \( 10^{10} \) L/(mol·s). That is also about as fast as diffusion brings molecules together in a liquid (\( 10^{9} \) to \( 10^{10} \) L/(mol·s)), and \( k \) can never pass \( A \). Taking logs gives the straight Arrhenius line.`,
          String.raw`Transition-state theory makes \( A \) precise. Treat the molecules at the top as if in equilibrium with the reactants, \( [\ddagger]/[A] = e^{-\Delta G^\ddagger/RT} \). Each one falls to the products at the rate \( k_BT/h \). So \( k = (k_BT/h)\,e^{-\Delta G^\ddagger/RT} \).`,
          String.raw`A catalyst offers another path with a lower top. Lowering it by \( \Delta E \) multiplies \( k_f \) by \( e^{\Delta E/RT} \). The way back climbs to the same top, so \( k_r \) grows by the same factor and \( K = k_f/k_r \) does not move. A catalyst changes how fast balance is reached, never where it lies.`,
          String.raw`First order: \( -d[A]/dt = k[A] \) integrates to \( [A] = [A]_0e^{-kt} \). Every half-life is the same, \( \ln 2/k \). Second order: two A must meet, so \( -d[A]/dt = k[A]^2 \), which integrates to \( 1/[A] = 1/[A]_0 + kt \). Each half-life is twice as long as the one before: a long tail.`,
          String.raw`The scene. The clock is stretched or squeezed so that the first half-life lasts 6 s; the true one is printed. Hops are drawn by exact random rules: each molecule decays on its own in first order, and pairs form by Gillespie's algorithm in second order, where \( k \) is in L/(mol·s), with \( A = 10^{10} \) L/(mol·s) and \( [A]_0 = 1 \) mol/L. A ball rocks with a thermal energy drawn afresh after each hop; the rocking is for the eye and does not decide when the ball hops. The height axis is the energy along the reaction path. The products lie 20 kJ/mol lower and the way back is included, \( k_r = k_f\,e^{-20\,\mathrm{kJ/mol}/RT} \), so the curve levels off a little above zero. The catalyst cannot take the barrier below 5 kJ/mol.`
        ],
        tryIt: [
          'Leave the default settings (75 kJ/mol, 300 K, first order). Expected: k = 0.873 s⁻¹ and a real half-life of 0.79 s. Only 8.7 × 10⁻¹⁴ of the molecules have the energy to cross, and 10 K more makes it 2.64 times faster. On screen half of A is left after 6 s and a quarter after 12 s.',
          'Raise the barrier to 120 kJ/mol, then cool to 250 K, then drop the barrier to 20 kJ/mol. Expected: the half-life grows from 0.79 s to 1.7 years, then to 26 thousand years, then falls to about 1 ns. The motion on screen is the same each time; only the clock changes.',
          'Back at 75 kJ/mol and 300 K, let the catalyst lower the barrier by 25 kJ/mol, then press Refill. Expected: a speed-up of 2.3 × 10⁴ and a half-life of 35 µs. The run still ends with almost everything as B, exactly as before: the balance point has not moved.',
          'Choose Second order: 2A → B. Expected: the graph of [A]₀/[A] is a straight line. Half of A is gone after 6 s, but the next half takes 12 s and the next 24 s. After 30 s one sixth of A is still there; in first order only 3 % would be.'
        ],
        facts: [
          'Svante Arrhenius proposed his equation in 1889.',
          'Henry Eyring published transition-state theory in 1935.',
          'The enzyme OMP decarboxylase speeds its reaction by a factor of about 10¹⁷. Without it the reaction would have a half-life of tens of millions of years.',
          'A car\'s catalytic converter uses platinum, palladium and rhodium to clean the exhaust.'
        ],
        refs: [
          'Atkins and de Paula, Physical Chemistry',
          'Houston, Chemical Kinetics and Reaction Dynamics',
          'Steinfeld, Francisco and Hase, Chemical Kinetics and Dynamics'
        ],
        hood: {
          model: String.raw`The printed rate constant is \( k = A\,e^{-E/RT} \) with \( R = 8.314 \) J/(mol·K), \( A = 10^{13}\ \mathrm{s^{-1}} \) for A → B and \( A = 10^{10} \) L/(mol·s) for 2A → B. \( E \) is the barrier minus the catalyst's cut, and the cut is limited so that \( E \ge 5 \) kJ/mol. Half-life: \( \ln 2/k \), or \( 1/(k[A]_0) \) with \( [A]_0 = 1 \) mol/L. The balls do not use \( k \). They hop at scene rates \( k_f = \ln 2/6 \) per second (first order) or \( 1/6 \) per second (second order), and back at \( k_r = k_f\,e^{-20\ \mathrm{kJ/mol}/RT} \). So what is simulated is the rate law on a stretched clock. The rocking of a ball is decoration.`,
          method: String.raw`200 molecules, all in A after Restart or Refill. First order: one exact two-state step per frame; each ball flips with probability \( x(1 - e^{-(k_f+k_r)\Delta t}) \), \( x = k_f/(k_f+k_r) \) for A → B. Second order: Gillespie's direct method on the counts. Pairs form with propensity \( (k_f/200)\,n_A(n_A-1)/2 \), each removing two A, and split with propensity \( k_r n_B \); waiting times are exponential and at most 48 events are taken per frame (the start needs about 0.3). Which balls pair is drawn at random. A ball's rocking energy is drawn from \( e^{-E/RT} \) and redrawn after each hop; its swing reaches where the slope has that energy, capped at half the well depth. It never decides a hop.`,
          observables: String.raw`"Real half-life" and "Rate constant k" come from the Arrhenius formula above. "Share with energy above the barrier" is \( e^{-E/RT} \), "10 K warmer" is \( k(T+10)/k(T) \), and the speed-up is \( e^{\Delta E/RT} \) for the cut \( \Delta E \) actually applied. Left graph: \( \log_{10} \) of the density \( e^{-E/RT}/RT \) per kJ/mol, down to \( 10^{-30} \). Right graph: the counted share of A, sampled every 0.25 s of scene time into 400 slots (when full, every second sample is dropped and the interval doubles), against the integrated rate law with the back reaction included. The legend names the simpler law without it; at 300 K the two differ by \( 3\times10^{-4} \). Second order is plotted as \( [A]_0/[A] \). The dashed line is the balance point. The old model's ghost uses island 34's rule with this island's energies: \( K = e^{-\Delta G^\circ/RT} \) with \( \Delta G^\circ = -20 \) kJ/mol and \( R = 8.314 \) J/(mol·K), so the share of A at the end is \( a = 1/(1+K) \) in first order and \( a = 2/(1+\sqrt{1+4K}) \), the root of \( Ka^2 + a - 1 = 0 \), in second order; the marks show \( 200a \) for A and \( 200(1-a) \) for B (\( 100(1-a) \) pairs in second order), and this \( K \) equals the hops' \( k_f/k_r \), with no barrier in it.`,
          units: String.raw`Energies in kJ/mol, drawn at 0.033 m per kJ/mol; the outer walls rise 45 kJ/mol above their wells and the products lie 20 kJ/mol below the reactants. Temperature in kelvin, clamped to 150 to 1500 K. Time is stretched or squeezed so that the first half-life always lasts 6 scene seconds: one scene second is (real half-life)/6, printed above the ridge. Across the sliders that factor runs from about \( 3\times10^{-14} \) s to far beyond the age of the universe. A hop is drawn over 1.1 s whatever the real crossing time, which is below a picosecond.`,
          limits: String.raw`\( A \) is a constant: no \( k_BT/h \) factor, no entropy of activation, no tunnelling and no recrossing, so the Eyring equation shown in Theory is not what runs. Forward and back share one \( A \), which is why \( \Delta S^\circ = 0 \). At the 5 kJ/mol floor the barrier is only one to two \( RT \) and the idea of rare crossings fails. For 2A → B the \( 10^{10} \) L/(mol·s) stands in for the meeting rate; there is no solvent, so no dependence on viscosity. A real gas-phase A → B also slows at low pressure, where collisions cannot keep the energetic molecules supplied (Lindemann). The catalyst is one number; real ones change the path, the prefactor and often the rate law.`,
          open: String.raw`Rates beyond transition-state theory. Reactions can avoid the saddle point altogether ("roaming", seen in formaldehyde by Townsend and co-workers in 2004). In liquids and proteins the rate depends on friction, as Kramers showed in 1940, and how much an enzyme's own motions add to catalysis is still argued. Predicting a rate constant in solution from first principles to within a factor of ten remains demanding, because an error of 6 kJ/mol in the barrier is already that factor at room temperature.`,
          primary: [
            'S. Arrhenius, Z. Phys. Chem. 4, 226 (1889)',
            'H. Eyring, J. Chem. Phys. 3, 107 (1935)',
            'M. G. Evans and M. Polanyi, Trans. Faraday Soc. 31, 875 (1935)',
            'H. A. Kramers, Physica 7, 284 (1940)',
            'D. T. Gillespie, J. Phys. Chem. 81, 2340 (1977)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 36. Acids, bases and electrons ─────────────────────────
  (function () {
    var Y_T = 1.0;              // m: bench top
    // Titration bench.
    var BX = -1.6, YB = Y_T + 0.28, BR = 0.85, LH0 = 0.5;       // beaker axis, beaker floor, beaker radius, liquid height at 25 mL
    var BUR_Y0 = 4.3, BUR_H = 3.0, TIP_Y = 3.85;                // burette: bottom of the scale, its length (50 mL), the tip
    var POUR = 1.5;             // mL/s with the tap open
    var MX = 1.0;               // pH meter
    var BAR_X = 3.6, BAR_Y = 1.6, BAR_H = 2.4;
    var NCV = 201, NDROP = 3;
    // Battery bench.
    var CX = 1.8, CR = 0.9, EX = 2.15, EL_Y = Y_T + 0.25, EL_H = 2.5;        // beaker axes ±CX, electrodes at ±EX
    var BRX = 1.2, BR_Y0 = 1.5, BR_Y1 = 3.0;                                  // salt bridge legs at ±BRX
    var WIRE_Y = 5.6, NEL = 12, NION = 16;
    var M_ZN = 65.38, M_CU = 63.55;                                           // g/mol

    // ── core:acid ── pure numbers, no three.js; tested in node
    var KW = 1e-14;             // water at 25 °C
    var C_ACID = 0.1, V_ACID = 25, C_BASE = 0.1;       // mol/L, mL, mol/L
    var V_EQ = C_ACID * V_ACID / C_BASE;               // mL of base at the equivalence point
    // Charge balance [H⁺] + [Na⁺] − [OH⁻] − [A⁻], with nothing left out. ca is the total acid, HA plus A⁻.
    // A strong acid is all A⁻. For ammonium chloride, read A⁻ as NH₃: the chloride ions give the same equation.
    function chargeGap(pH, ca, cna, strong, Ka) {
      var h = Math.pow(10, -pH);
      return h + cna - KW / h - (strong ? ca : ca * Ka / (Ka + h));
    }
    // pH after vb mL of base. The gap falls steadily as pH rises, so bisection cannot miss.
    function solvePH(vb, strong, pKa) {
      var V = V_ACID + vb, ca = C_ACID * V_ACID / V, cna = C_BASE * vb / V, Ka = Math.pow(10, -pKa);
      var lo = -2, hi = 16;
      for (var i = 0; i < 60; i++) {
        var mid = 0.5 * (lo + hi);
        if (chargeGap(mid, ca, cna, strong, Ka) > 0) lo = mid; else hi = mid;
      }
      return 0.5 * (lo + hi);
    }
    // Share of the acid that has given up its proton.
    function shareBase(pH, strong, pKa) { return strong ? 1 : 1 / (1 + Math.pow(10, pKa - pH)); }
    // ── end core:acid ──

    // ── core:cell ── pure numbers, no three.js; tested in node
    var T_CELL = 298.15;        // K
    var E_STD = 1.10;           // V: +0.34 V (Cu²⁺/Cu) minus −0.76 V (Zn²⁺/Zn)
    var N_E = 2;                // electrons per zinc atom
    var V_DEC = R_GAS * T_CELL * Math.LN10 / (N_E * FARADAY);     // volts per factor of ten in Q: 0.0296
    var LOG_K = E_STD / V_DEC;                                    // log₁₀ K = 37.2
    var G_CELL = 0.15, C_HALF = 0.005;                            // mol/(L·s·V) and mol/L: how fast the model cell drains
    function nernst(zn, cu) { return E_STD - V_DEC * Math.log(zn / cu) / Math.LN10; }
    // Discharge for a time dt. One Zn²⁺ appears for each Cu²⁺ used up (equal volumes), so zn + cu stays fixed.
    // Current ∝ E, throttled when copper ions run short at the electrode: d[Cu²⁺]/dt = −G·E·c/(c + C_HALF).
    // The update c ← c·exp(−G·E·dt/(c + C_HALF)) keeps c positive. Returns the mol/L moved.
    function discharge(st, dt) {
      var sum = st.zn + st.cu, floor = sum / (1 + Math.pow(10, LOG_K)), moved = 0;
      for (var k = 0; k < 4; k++) {
        var E = nernst(st.zn, st.cu);
        if (!(E > 0) || st.cu <= floor) break;
        var c = Math.max(floor, st.cu * Math.exp(-G_CELL * E * (dt / 4) / (st.cu + C_HALF)));
        moved += st.cu - c;
        st.cu = c;
        st.zn = sum - c;
      }
      return moved;
    }
    // ── end core:cell ──

    var ACIDS = {
      hcl: { strong: true, pKa: 0, ha: 'HCl', a: 'Cl⁻', tag: 'Hydrochloric acid' },
      acetic: { strong: false, pKa: 4.76, ha: 'CH₃COOH', a: 'CH₃COO⁻', tag: 'Acetic acid' },
      weak7: { strong: false, pKa: 7, ha: 'HA', a: 'A⁻', tag: 'Weak acid, pKa 7' },
      nh4: { strong: false, pKa: 9.25, ha: 'NH₄⁺', a: 'NH₃', tag: 'Ammonium chloride' }
    };
    var controls = [
      { key: 'demo', label: 'Demo', lvl: 1, type: 'select', value: 'titration', options: [
        { value: 'titration', label: 'Titration' }, { value: 'battery', label: 'Battery' }] },
      // `when` says which demo a control belongs to; a control without it serves both.
      { key: 'acid', label: 'Titration: acid in the beaker', plain: 'Which acid', lvl: 2, when: { demo: 'titration' }, type: 'select', value: 'acetic', options: [
        { value: 'hcl', label: 'Strong (HCl)' }, { value: 'acetic', label: 'Acetic acid, pKa 4.76' },
        { value: 'weak7', label: 'Weak, pKa 7' }, { value: 'nh4', label: 'Ammonium, pKa 9.25' }] },
      { key: 'vol', label: 'Titration: NaOH added', plain: 'Base added', lvl: 1, when: { demo: 'titration' }, min: 0, max: 50, step: 0.25, value: 0, unit: 'mL' },
      { key: 'zn', label: 'Battery: zinc ions, log₁₀ of mol/L', plain: 'Dissolved zinc', lvl: 2, when: { demo: 'battery' }, min: -4, max: 0.3, hardMin: -6, hardMax: 1, step: 0.05, value: 0, unit: '' },
      { key: 'cu', label: 'Battery: copper ions, log₁₀ of mol/L', plain: 'Dissolved copper', lvl: 2, when: { demo: 'battery' }, min: -4, max: 0.3, hardMin: -6, hardMax: 1, step: 0.05, value: 0, unit: '' },
      // Off by default: while it is off the sliders alone set the state, so slider and scene always agree at first sight.
      { key: 'run', label: 'Run: open the tap / close the circuit', lvl: 1, type: 'toggle', value: false }
    ];

    var s = { demo: '', acid: '', ac: ACIDS.acetic, vol: 0, volSl: NaN, znSl: NaN, cuSl: NaN, pH: 7, alpha: 0, pHeq: 7,
      E: E_STD, moved: 0, flow: 0, t: 0, ePhase: 0, iPhase: 0, adding: false, closed: false, lab: 0 };
    var cell = { zn: 1, cu: 1 };
    var built = false;
    var tg, bg;                 // the two benches
    var liquid, liquidMat, burFill, drops, stir, labPH, labAdded, labAcid, labInd, barHA, barA, labHA, labA2;
    var znBar, cuBar, cuLiquidMat, electrons, ions, labV, labZn, labCu, labZnM, labCuM, labFlow;
    var m4 = new THREE.Matrix4();
    var colWater = new THREE.Color(0xd4ecf7), colPink = new THREE.Color(0xff3d9a);
    var colPale = new THREE.Color(0xcfe3f2), colBlue = new THREE.Color(0x1f6fe0);
    var colPlus = new THREE.Color(C.violet), colMinus = new THREE.Color(C.mint), colZn = new THREE.Color(0xdfe6f0), colCu = new THREE.Color(0x4f9dff);
    var cvV = new Float32Array(NCV), cvP = new Float32Array(NCV), l2x = new Float32Array(2), l2y = new Float32Array(2);
    var dpoolT = [], dpoolB = [];

    function conc(c) { return (c >= 0.01 ? fmt(c, c >= 0.1 ? 2 : 3) : sci(c, 1)) + ' mol/L'; }

    // Phenolphthalein: colourless below about pH 8.2, full pink by about pH 10.
    function pink(pH) { return smooth((pH - 8.2) / 1.8); }

    // Text labels are rewritten about 8 times a second: each rewrite redraws a small canvas.
    function due(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return false;
      s.lab = 0.12;
      return true;
    }
    function drawTitration(dt) {
      var a = s.ac, v = s.vol;
      s.pH = solvePH(v, a.strong, a.pKa);
      s.alpha = shareBase(s.pH, a.strong, a.pKa);
      var lh = LH0 * (V_ACID + v) / V_ACID, k = pink(s.pH);
      liquid.scale.y = lh;
      liquidMat.color.copy(colWater).lerp(colPink, k);
      liquidMat.emissive.copy(liquidMat.color);
      liquidMat.opacity = 0.42 + 0.3 * k;
      burFill.scale.y = Math.max(0.002, BUR_H * (1 - v / 50));
      stir.rotation.y += 9 * dt;
      drops.visible = s.adding;
      if (s.adding) {
        var surf = YB + lh;
        for (var i = 0; i < NDROP; i++) {
          var u = (s.t * 1.7 + i / NDROP) % 1;
          m4.makeTranslation(BX, TIP_Y - (TIP_Y - surf) * u * u, 0);
          drops.setMatrixAt(i, m4);
        }
        drops.instanceMatrix.needsUpdate = true;
      }
      // One bar, split by who holds the proton: the acid form on top, the base form below.
      var hb = Math.max(0.002, BAR_H * s.alpha), ha = Math.max(0.002, BAR_H * (1 - s.alpha));
      barA.scale.y = hb; barA.position.y = BAR_Y + hb / 2;
      barHA.scale.y = ha; barHA.position.y = BAR_Y + BAR_H * s.alpha + ha / 2;
      if (!due(dt)) return;
      setText(labPH, 'pH ' + fmt(s.pH, 2));
      setText(labAdded, 'added ' + fmt(v, 2) + ' mL');
      setText(labInd, 'phenolphthalein: ' + (k < 0.02 ? 'colourless' : k < 0.98 ? 'turning pink' : 'pink'));
      setText(labHA, a.ha + ' ' + fmt(100 * (1 - s.alpha), 1) + ' %');
      setText(labA2, a.a + ' ' + fmt(100 * s.alpha, 1) + ' %');
    }

    // Path of the wire from the zinc bar, over the voltmeter, to the copper bar; d in metres along it.
    var WIRE_UP = WIRE_Y - (EL_Y + EL_H), WIRE_LEN = 2 * WIRE_UP + 2 * EX;
    function wireAt(d, i, mesh) {
      var x, y;
      if (d < WIRE_UP) { x = -EX; y = EL_Y + EL_H + d; }
      else if (d < WIRE_UP + 2 * EX) { x = -EX + (d - WIRE_UP); y = WIRE_Y; }
      else { x = EX; y = WIRE_Y - (d - WIRE_UP - 2 * EX); }
      m4.makeTranslation(x, y, 0.07);
      mesh.setMatrixAt(i, m4);
    }
    // Path through the salt bridge from the zinc beaker to the copper beaker.
    var ARC_LEN = Math.PI * BRX, LEG = BR_Y1 - BR_Y0, BRIDGE_LEN = 2 * LEG + ARC_LEN;
    function bridgeAt(d, i, mesh) {
      var x, y;
      if (d < LEG) { x = -BRX; y = BR_Y0 + d; }
      else if (d < LEG + ARC_LEN) { var a = (d - LEG) / BRX; x = -BRX * Math.cos(a); y = BR_Y1 + BRX * Math.sin(a); }
      else { x = BRX; y = BR_Y1 - (d - LEG - ARC_LEN); }
      m4.makeTranslation(x, y, 0.16);
      mesh.setMatrixAt(i, m4);
    }
    function drawBattery(dt) {
      var E = nernst(cell.zn, cell.cu), i, u;
      s.E = E > 1e-9 ? E : 0;
      // s.flow: the current as a share of the full-strength cell's. It moves the dots.
      s.ePhase = (s.ePhase + 2.2 * s.flow * dt) % WIRE_LEN;
      s.iPhase = (s.iPhase + 0.5 * s.flow * dt) % 1;
      for (i = 0; i < NEL; i++) wireAt((s.ePhase + WIRE_LEN * i / NEL) % WIRE_LEN, i, electrons);
      electrons.instanceMatrix.needsUpdate = true;
      for (i = 0; i < 4; i++) {
        u = (s.iPhase + i / 4) % 1;
        bridgeAt(BRIDGE_LEN * (1 - u), i, ions);                 // negative ions drift toward the zinc beaker
        bridgeAt(BRIDGE_LEN * u, 4 + i, ions);                   // positive ions drift toward the copper beaker
        // Zn²⁺ leaves the zinc bar; Cu²⁺ arrives at the copper bar.
        m4.makeTranslation(-EX + 0.22 + 0.75 * u, EL_Y + 0.3 + 0.28 * i - 0.2 * u, 0.5);
        ions.setMatrixAt(8 + i, m4);
        m4.makeTranslation(EX - 0.22 - 0.75 * (1 - u), EL_Y + 0.3 + 0.28 * i - 0.2 * (1 - u), 0.5);
        ions.setMatrixAt(12 + i, m4);
      }
      ions.instanceMatrix.needsUpdate = true;
      // The zinc bar thins and the copper bar thickens as charge passes.
      var thin = clamp(1 - 0.35 * s.moved, 0.25, 1), thick = clamp(1 + 0.35 * s.moved, 1, 1.8);
      znBar.scale.set(thin, 1, thin);
      cuBar.scale.set(thick, 1, thick);
      var blue = clamp((Math.log(cell.cu) / Math.LN10 + 4) / 4.3, 0, 1);
      cuLiquidMat.color.copy(colPale).lerp(colBlue, blue);
      cuLiquidMat.emissive.copy(cuLiquidMat.color);
      cuLiquidMat.opacity = 0.3 + 0.4 * blue;
      if (!due(dt)) return;
      setText(labV, fmt(s.E, 3) + ' V');
      setText(labZn, '[Zn²⁺] = ' + conc(cell.zn));
      setText(labCu, '[Cu²⁺] = ' + conc(cell.cu));
      setText(labZnM, 'zinc: −' + fmt(M_ZN * s.moved, 1) + ' g');
      setText(labCuM, 'copper: +' + fmt(M_CU * s.moved, 1) + ' g');
      setText(labFlow, s.E < 0.0005 ? 'battery flat' : !s.closed ? 'circuit open' : s.flow > 0.02 ? 'e⁻ →' : 'e⁻ → a trickle');
    }

    function loadAcid(key) {
      s.acid = key;
      s.ac = ACIDS[key];
      for (var i = 0; i < NCV; i++) {
        cvV[i] = 50 * i / (NCV - 1);
        cvP[i] = solvePH(cvV[i], s.ac.strong, s.ac.pKa);
      }
      s.pHeq = solvePH(V_EQ, s.ac.strong, s.ac.pKa);
      setText(labAcid, s.ac.tag + ', 0.100 mol/L, 25.0 mL');
    }
    function freshCell(p) {
      s.znSl = p.zn; s.cuSl = p.cu;
      cell.zn = Math.pow(10, clamp(num(p.zn, 0), -6, 1));
      cell.cu = Math.pow(10, clamp(num(p.cu, 0), -6, 1));
      s.moved = 0;
    }
    // Apply the controls. The sliders set the volume and the concentrations whenever they move.
    function sync(p, force) {
      var demo = p.demo === 'battery' ? 'battery' : 'titration', acid = ACIDS[p.acid] ? p.acid : 'acetic';
      var swap = force || demo !== s.demo;
      if (swap) {
        s.demo = demo;
        tg.visible = demo === 'titration';
        bg.visible = demo === 'battery';
      }
      if (force || acid !== s.acid) loadAcid(acid);
      if (swap || p.vol !== s.volSl) { s.volSl = p.vol; s.vol = clamp(num(p.vol, 0), 0, 50); }
      if (swap || p.zn !== s.znSl || p.cu !== s.cuSl) freshCell(p);
    }
    function reset(p) {
      if (!built) return;
      sync(p, true);
      s.t = 0; s.flow = 0; s.adding = false; s.closed = !!p.run;
      drawTitration(0);
      drawBattery(0);
    }

    PW.addStation({
      n: 36,
      title: 'Acids, bases and electrons',
      tagline: 'Trading protons and electrons',
      hook: 'Drop by drop, does the liquid turn pink slowly or all at once?',
      quest: [
        { ask: 'Tick Run to open the tap and wait for the liquid to turn pink.',
          done: function () { return s.demo === 'titration' && s.pH > 9.1; },
          win: 'Nothing for ages, then one more splash turns it pink: the base has just used up all the acid.' },
        { ask: 'Switch Demo to Battery, make sure Run is ticked, and wait for zero volts.',
          done: function () { return s.demo === 'battery' && s.E < 0.0005; },
          win: 'The battery pushes electrons only while copper is left in the water to take them. Then the push is gone.' }
      ],
      bet: { options: ['All at once, late', 'A bit pinker each drop', 'Pink from the first drop'], right: 0,
        miss: 'Many expect the colour to build drop by drop. The acid swallows the base until it runs out; then one drop turns it pink.', after: 1 },
      notYet: 'Your cells run on a kind of battery too: electrons and protons on the move. How do they keep it charged?',
      notYetAt: 43,
      tasks: [
        // Anchor and scale on the Nernst step: 29.6 mV (V_DEC) for each factor of ten in Q, circuit open. The number
        // asked is the loss below E° = 1.100 V, in mV, because a guess is judged by its relative error: on the voltage
        // itself every answer near 1.1 V would pass. Set-ups: Q = 100 by copper alone (59.2 mV), Q = 100 with both
        // ions weaker (59.2 mV again: only the ratio counts), Q = 10⁴ (118.3 mV).
        // No second task: the titration's one threshold is the quest's own leap, and the discharge rate is a made-up law.
        { text: 'Battery, Run off. With both ions at 1 mol/L the cell reads 1.100 V; copper ten times weaker costs 29.6 mV. How many mV below 1.100 V for the set-up below?',
          hint: 'The sliders are powers of ten. Count the factors of ten in Q = [Zn²⁺]/[Cu²⁺]: each takes the same step off the voltage.',
          guess: { unit: 'mV', tol: 0.1,
            value: function () { return s.demo === 'battery' && !s.closed ? 1000 * (E_STD - nernst(cell.zn, cell.cu)) : null; },
            // The sliders are log₁₀ of mol/L, so each set-up is named by its concentrations: one short line, not four long items.
            from: { demo: 'battery', zn: 0, cu: 0, run: false },
            then: [{ demo: 'battery', zn: 0, cu: -2, run: false, label: 'Zinc ions 1 mol/L, copper ions 0.01 mol/L' },
              { demo: 'battery', zn: -1, cu: -3, run: false, label: 'Zinc ions 0.1 mol/L, copper ions 0.001 mol/L' },
              { demo: 'battery', zn: 0, cu: -4, run: false, label: 'Zinc ions 1 mol/L, copper ions 0.0001 mol/L' }],
            how: 'Each factor of ten in Q = [Zn²⁺]/[Cu²⁺] takes 29.6 mV off. Q = 100 is two factors: 59.2 mV. Q = 10,000 is four: 118.3 mV.',
            wrong: [
              // Ten times the loss for each factor of ten, where the law adds one step: 29.6 mV × Q/10.
              { value: function () { return 100 * V_DEC * cell.zn / cell.cu; },
                say: 'That multiplies the loss by ten for each factor of ten. Each factor of ten only adds another 29.6 mV.' },
              // The copper counted alone, as if zinc were still at 1 mol/L.
              { value: function () { return -1000 * V_DEC * Math.log(cell.cu) / Math.LN10; },
                say: 'That counts the copper alone. Only the ratio of zinc to copper matters.' }
            ] } }
      ],
      // Anchored on the default acid: pH 4.76 at 12.5 mL and 5.13 at 17.5 mL, where 70.0 % has lost its proton
      // (ratio 70/30 = 2.3, log₁₀ = 0.37). Explore opens on acetic acid and has the volume slider.
      why: { q: 'Acetic acid with 12.5 mL of base in reads pH 4.76. Five mL more only lift it to 5.13. Why so little?',
        options: ['A weak acid reacts slowly, so the base acts late', 'The base is used up by acid that is still left', 'pH follows the ratio of the two forms, which hardly more than doubles'],
        answer: 2,
        because: [
          'Nothing is slow here: every drop reacts at once and in full. At 17.5 mL of the 25 needed, 70 % of the acid has lost its proton.',
          'True, but only half the reason: it says where the base goes, not where the pH sits. The pH is set by how much of each form there is.',
          'Yes. pH = pKa + log of the ratio of the two forms. From 12.5 to 17.5 mL the ratio goes from 1 to 2.3, and log 2.3 is only 0.37 of a pH unit.'
        ] },
      // The Explore opening: the titration, tap closed, no base added yet.
      explore: { title: 'Acids and batteries', start: { demo: 'titration', acid: 'acetic', vol: 0, run: false } },
      level: 'First-year university',
      law: 'E = E° − (RT/nF)·ln Q',
      text: 'Two transfers run chemistry. In the titration a base takes protons from an acid, drop by drop, and the pH climbs along an S-shaped curve. In the battery zinc hands electrons to copper ions through a wire, and the voltage follows the Nernst equation as the cell runs down.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
        var slate = PW.mat(C.slate, { rough: 0.7, emissive: 0.15 }), i;
        var glass = PW.mat(C.sky, { opacity: 0.13, rough: 0.15 });
        glass.side = THREE.DoubleSide;
        glass.depthWrite = false;

        // The bench, shared by both demos.
        at(g, box(10, 0.14, 2.4, slate), 0, Y_T - 0.07, 0);
        var legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, Y_T - 0.14, 0.16), dark, 4);
        for (i = 0; i < 4; i++) {
          m4.makeTranslation((i < 2 ? -1 : 1) * 4.7, (Y_T - 0.14) / 2, (i % 2 ? 1 : -1) * 1.0);
          legs.setMatrixAt(i, m4);
        }
        legs.frustumCulled = false;
        g.add(legs);
        this.voyageStands = [legs];

        // ── Titration ──
        tg = new THREE.Group();
        g.add(tg);
        at(tg, box(2.2, 0.28, 2.0, dark), BX, Y_T + 0.14, 0);                          // stirrer plate
        at(tg, new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 16).rotateX(Math.PI / 2), steel), BX + 0.7, Y_T + 0.14, 1.02);
        at(tg, new THREE.Mesh(new THREE.CylinderGeometry(BR, BR, 2.0, 28, 1, true), glass), BX, YB + 1.0, 0);
        liquidMat = PW.mat(0xd4ecf7, { opacity: 0.45, rough: 0.2, emissive: 0.25 });
        liquidMat.depthWrite = false;
        liquid = at(tg, new THREE.Mesh(new THREE.CylinderGeometry(BR - 0.04, BR - 0.04, 1, 28).translate(0, 0.5, 0), liquidMat), BX, YB + 0.01, 0);
        stir = at(tg, box(0.5, 0.08, 0.1, PW.mat(C.white, { emissive: 0.6 })), BX, YB + 0.07, 0);

        // Burette: 50 mL, read from 0 at the top, as on a real one.
        at(tg, new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, BUR_H + 0.2, 14, 1, true), glass), BX, BUR_Y0 + BUR_H / 2 + 0.1, 0);
        burFill = at(tg, new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1, 12).translate(0, 0.5, 0),
          PW.mat(C.sky, { opacity: 0.75, emissive: 0.5 })), BX, BUR_Y0, 0);
        at(tg, new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.03, BUR_Y0 - TIP_Y, 12), PW.mat(C.sky, { opacity: 0.4, rough: 0.2 })), BX, (BUR_Y0 + TIP_Y) / 2, 0);
        at(tg, box(0.4, 0.08, 0.08, PW.mat(C.coral, { emissive: 0.5 })), BX, BUR_Y0 - 0.08, 0.06);     // stopcock
        var ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.014, 0.03), PW.mat(C.paper, { emissive: 0.8 }), 11);
        for (i = 0; i <= 10; i++) {
          m4.makeTranslation(BX - 0.1, BUR_Y0 + BUR_H * (1 - i / 10), 0.1);
          ticks.setMatrixAt(i, m4);
          if (i % 5 === 0) text(tg, String(i * 5), BX - 0.48, BUR_Y0 + BUR_H * (1 - i / 10), 0.1, 0.2, css(C.steel));
        }
        ticks.frustumCulled = false;
        tg.add(ticks);
        at(tg, box(0.8, 0.08, 1.0, dark), BX - 1.6, Y_T + 0.04, 0);                    // stand
        rod(tg, BX - 1.6, Y_T, 7.0, 0, 0.05, steel);
        at(tg, box(1.6, 0.07, 0.07, steel), BX - 0.8, 5.9, 0);
        text(tg, 'NaOH 0.100 mol/L', BX + 1.75, 7.1, 0, 0.24, css(C.sky));
        labAdded = text(tg, 'added 0.00 mL', BX + 1.5, 6.65, 0, 0.26);
        drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), PW.mat(C.sky, { emissive: 0.7 }), NDROP);
        drops.frustumCulled = false;
        tg.add(drops);

        // pH meter with its probe in the beaker.
        rod(tg, BX + 0.45, YB + 0.3, 3.4, 0.3, 0.05, steel);
        tg.add(lineOf([BX + 0.45, 3.4, 0.3, BX + 0.9, 3.9, 0.3, MX - 0.2, 3.3, 0.2, MX, 2.1, 0], C.steel, 0.9));
        var phMeter = at(tg, box(1.7, 1.1, 0.7, dark), MX, Y_T + 0.55, 0);
        at(tg, box(1.45, 0.66, 0.04, PW.mat(C.slate, { emissive: 0.5 })), MX, Y_T + 0.6, 0.36);
        labPH = text(tg, 'pH 7.00', MX, Y_T + 0.6, 0.4, 0.4, css(C.mint));
        text(tg, 'pH meter', MX, Y_T + 1.35, 0, 0.2, css(C.steel));

        // Who holds the proton.
        at(tg, box(1.0, BAR_H + 0.3, 0.08, dark), BAR_X, BAR_Y + BAR_H / 2, -0.15);
        barHA = at(tg, box(0.6, 1, 0.3, PW.mat(C.amber, { emissive: 0.6 })), BAR_X, BAR_Y + 0.5, 0);
        barA = at(tg, box(0.6, 1, 0.3, PW.mat(C.sky, { emissive: 0.6 })), BAR_X, BAR_Y + 0.5, 0);
        rod(tg, BAR_X, Y_T, BAR_Y, -0.15, 0.06, steel);
        var marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.02, 0.05), PW.mat(C.paper, { emissive: 0.8 }), 3);
        [0, 50, 100].forEach(function (q, j) {
          m4.makeTranslation(BAR_X - 0.48, BAR_Y + BAR_H * q / 100, 0);
          marks.setMatrixAt(j, m4);
          text(tg, q + (q === 100 ? ' %' : ''), BAR_X - 0.95, BAR_Y + BAR_H * q / 100, 0, 0.2, css(C.steel));
        });
        marks.frustumCulled = false;
        tg.add(marks);
        labHA = text(tg, 'HA', BAR_X + 0.1, BAR_Y + BAR_H + 0.35, 0, 0.24, css(C.amber));
        labA2 = text(tg, 'A⁻', BAR_X + 0.1, BAR_Y - 0.3, 0.2, 0.24, css(C.sky));
        labAcid = text(tg, '', BX + 0.4, 0.62, 1.35, 0.24, css(C.amber));
        labInd = text(tg, '', BX + 0.4, 0.28, 1.35, 0.22, '#ff8cc6');

        // ── Battery: a Daniell cell ──
        bg = new THREE.Group();
        g.add(bg);
        var beaker = new THREE.CylinderGeometry(CR, CR, 1.9, 28, 1, true);
        var pool = new THREE.CylinderGeometry(CR - 0.04, CR - 0.04, 1.3, 28);
        at(bg, new THREE.Mesh(beaker, glass), -CX, Y_T + 0.95, 0);
        at(bg, new THREE.Mesh(beaker, glass), CX, Y_T + 0.95, 0);
        var znLiquidMat = PW.mat(0xcfe3f2, { opacity: 0.3, rough: 0.2, emissive: 0.2 });
        znLiquidMat.depthWrite = false;
        cuLiquidMat = PW.mat(0x1f6fe0, { opacity: 0.6, rough: 0.2, emissive: 0.25 });
        cuLiquidMat.depthWrite = false;
        at(bg, new THREE.Mesh(pool, znLiquidMat), -CX, Y_T + 0.66, 0);
        at(bg, new THREE.Mesh(pool, cuLiquidMat), CX, Y_T + 0.66, 0);
        znBar = at(bg, box(0.34, EL_H, 0.6, PW.mat(0xaeb6c2, { metal: 0.7, rough: 0.35, emissive: 0.12 })), -EX, EL_Y + EL_H / 2, 0);
        cuBar = at(bg, box(0.34, EL_H, 0.6, PW.mat(0xc8763a, { metal: 0.7, rough: 0.35, emissive: 0.2 })), EX, EL_Y + EL_H / 2, 0);

        var bridgeMat = PW.mat(C.paper, { opacity: 0.5, rough: 0.3, emissive: 0.2 });
        bridgeMat.depthWrite = false;
        rod(bg, -BRX, BR_Y0, BR_Y1, 0, 0.13, bridgeMat);
        rod(bg, BRX, BR_Y0, BR_Y1, 0, 0.13, bridgeMat);
        at(bg, new THREE.Mesh(new THREE.TorusGeometry(BRX, 0.13, 10, 28, Math.PI), bridgeMat), 0, BR_Y1, 0);
        text(bg, 'salt bridge', 0, BR_Y1 + BRX + 0.4, 0, 0.22, css(C.steel));

        var wire = PW.mat(C.amber, { emissive: 0.4, metal: 0.6, rough: 0.4 });
        at(bg, box(0.05, WIRE_UP, 0.05, wire), -EX, EL_Y + EL_H + WIRE_UP / 2, 0);
        at(bg, box(0.05, WIRE_UP, 0.05, wire), EX, EL_Y + EL_H + WIRE_UP / 2, 0);
        at(bg, box(2 * EX, 0.05, 0.05, wire), 0, WIRE_Y, 0);
        var voltmeter = at(bg, box(1.8, 1.0, 0.5, dark), 0, WIRE_Y, 0);                // voltmeter
        at(bg, box(1.5, 0.62, 0.04, PW.mat(C.slate, { emissive: 0.5 })), 0, WIRE_Y, 0.26);
        labV = text(bg, '1.100 V', 0, WIRE_Y, 0.3, 0.4, css(C.mint));
        text(bg, 'voltmeter', 0, WIRE_Y + 0.75, 0, 0.2, css(C.steel));
        labFlow = text(bg, 'e⁻ →', -1.45, WIRE_Y + 0.35, 0, 0.26, css(C.sky));

        electrons = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: C.sky }), NEL);
        electrons.frustumCulled = false;
        bg.add(electrons);
        ions = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), NION);
        for (i = 0; i < NION; i++) {
          m4.makeTranslation(0, BR_Y1, 0);
          ions.setMatrixAt(i, m4);
          ions.setColorAt(i, i < 4 ? colMinus : i < 8 ? colPlus : i < 12 ? colZn : colCu);
        }
        ions.frustumCulled = false;
        bg.add(ions);

        text(bg, 'zinc: anode (−)', -3.75, 3.9, 0, 0.24, '#c9d1dc');
        text(bg, 'copper: cathode (+)', 3.75, 3.9, 0, 0.24, '#e39a62');
        labZnM = text(bg, '', -3.75, 3.5, 0, 0.22, css(C.steel));
        labCuM = text(bg, '', 3.75, 3.5, 0, 0.22, css(C.steel));
        labZn = text(bg, '', -CX - 0.6, 0.62, 1.35, 0.24, '#c9d1dc');
        labCu = text(bg, '', CX + 0.6, 0.62, 1.35, 0.24, css(C.sky));
        text(bg, 'Zn → Zn²⁺ + 2e⁻', -CX - 0.6, 0.28, 1.35, 0.22, css(C.steel));
        text(bg, 'Cu²⁺ + 2e⁻ → Cu', CX + 0.6, 0.28, 1.35, 0.22, css(C.steel));

        built = true;
        reset(defaults(controls));
        // Voyage: what travels on depends on the demo shown.
        this.anchors = function () {
          return s.demo === 'battery' ? { zinc: znBar, copper: cuBar, meter: voltmeter }
            : { liquid: liquid, acidBar: barHA, meter: phMeter };
        };
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        sync(p, false);
        if (!(dt > 0)) dt = 0;
        s.t += dt;
        if (s.demo === 'titration') {
          s.adding = !!p.run && s.vol < 50 && dt > 0;
          if (s.adding) s.vol = Math.min(50, s.vol + POUR * dt);
          drawTitration(dt);
        } else {
          s.closed = !!p.run;
          var moved = s.closed && dt > 0 ? discharge(cell, dt) : 0;
          s.moved += moved;
          s.flow = dt > 0 ? clamp(moved / (dt * G_CELL * E_STD), 0, 1.3) : 0;
          drawBattery(dt);
        }
      },
      readout: function () {
        if (s.demo === 'battery') {
          var Q = cell.zn / cell.cu, E = s.E;
          return [
            ['Cell voltage E', fmt(E, 3) + ' V' + (E < 0.0005 ? ': flat, at equilibrium' : '')],
            ['Electrodes, per litre of solution', 'zinc has lost ' + fmt(M_ZN * s.moved, 1) + ' g, copper has gained ' + fmt(M_CU * s.moved, 1) + ' g'],
            ['Reaction quotient Q = [Zn²⁺]/[Cu²⁺]', sci(Q, 2)],
            ['ΔG = −2FE', fmt(-N_E * FARADAY * E / 1000, 1) + ' kJ/mol'],
            ['E = 0 at', 'Q = K ≈ 1.5×10³⁷, far beyond the sliders']
          ];
        }
        var a = s.ac, v = s.vol, d = v - V_EQ, what;
        if (v < 0.01) what = a.strong ? 'acid: all of it split' : 'acid: ' + a.ha + ' alone, barely split';
        else if (d < -0.05) what = a.strong ? 'acid: what the base has not used up yet' : 'buffer: ' + a.ha + ' and ' + a.a + ' together';
        else if (d <= 0.05) what = a.strong ? 'salt: NaCl in water, neutral' : 'end point: ' + a.a + ' alone, a weak base';
        else what = 'excess base: spare NaOH';
        return [
          ['pH', fmt(s.pH, 2)],
          ['Share that has lost its proton', a.strong ? '100 % (strong acid)' : pct(s.alpha)],
          ['[H⁺]', sci(Math.pow(10, -s.pH), 1) + ' mol/L'],
          ['What sets the pH', what],
          ['Equivalence point', fmt(V_EQ, 1) + ' mL, pH ' + fmt(s.pHeq, 2) + (a.strong ? '' : '; half-way pH = pKa = ' + fmt(a.pKa, 2))]
        ];
      },
      readoutCore: 2,
      data: function () {
        var rows, i;
        if (s.demo === 'battery') {
          var NQ = 177, lq = Math.log(cell.zn / cell.cu) / Math.LN10;        // log₁₀ Q from −7 to 37 in steps of 0.25
          rows = dataRows(dpoolB, NQ, 2);
          for (i = 0; i < NQ; i++) { rows[i][0] = -7 + 0.25 * i; rows[i][1] = E_STD - V_DEC * rows[i][0]; }
          return { title: 'Nernst line of the zinc–copper cell at 25 °C. The cell now: log₁₀ Q = ' + fmt(lq, 2) + ', E = ' + fmt(s.E, 3) + ' V',
            cols: ['log10 of Q = [Zn2+]/[Cu2+]', 'cell voltage E (V)'], rows: rows };
        }
        rows = dataRows(dpoolT, NCV, 2);
        for (i = 0; i < NCV; i++) { rows[i][0] = cvV[i]; rows[i][1] = cvP[i]; }
        return { title: 'Titration curve: ' + s.ac.tag + ', 25.0 mL of 0.100 mol/L, titrated with 0.100 mol/L NaOH',
          cols: ['NaOH added (mL)', 'pH'], rows: rows };
      },
      panel: {
        title: 'Titration curve / Nernst line',
        draw: function (ctx, w, h) {
          var ax;
          if (s.demo === 'battery') {
            var QLO = -6, QHI = 40, lq = Math.log(cell.zn / cell.cu) / Math.LN10;
            ax = PW.axes(ctx, w, h, { xmin: QLO, xmax: QHI, ymin: 0, ymax: 1.4, xLabel: 'log₁₀ Q,  Q = [Zn²⁺]/[Cu²⁺]', yLabel: 'cell voltage E (V)', xTicks: 4, yTicks: 4 });
            band(ctx, ax, -4.3, 4.3, 0, 1.4, rgba(C.sky, 0.14));
            note(ctx, 'the sliders reach', ax.X(4.3) + 6, ax.y0 + 12, css(C.sky));
            note(ctx, 'only this band', ax.X(4.3) + 6, ax.y0 + 25, css(C.sky));
            l2x[0] = QLO; l2y[0] = E_STD - V_DEC * QLO; l2x[1] = LOG_K; l2y[1] = 0;
            PW.plotLine(ctx, ax, l2x, l2y, css(C.amber), 2);
            seg(ctx, ax.X(0), ax.Y(E_STD), ax.x0, ax.Y(E_STD), MUTED, 1, [3, 3]);
            note(ctx, 'E° = 1.10 V at Q = 1', ax.X(0) + 8, ax.Y(E_STD) - 9, TXT);
            dot(ctx, ax.X(LOG_K), ax.Y(0), 4, css(C.coral));
            note(ctx, 'E = 0 at Q = K ≈ 10³⁷', ax.X(LOG_K) - 6, ax.Y(0) - 12, css(C.coral), 'right');
            note(ctx, 'slope −29.6 mV per factor of ten', ax.X(17), ax.Y(E_STD - V_DEC * 17) - 12, css(C.amber));
            dot(ctx, ax.X(clamp(lq, QLO, QHI)), ax.Y(s.E), 5, css(C.white));
            return;
          }
          var a = s.ac;
          ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 50, ymin: 0, ymax: 14, xLabel: 'NaOH added (mL)', yLabel: 'pH', xTicks: 5, yTicks: 7 });
          band(ctx, ax, 0, 50, 8.2, 10, 'rgba(255, 61, 154, 0.16)');
          note(ctx, 'phenolphthalein turns', ax.x0 + 6, ax.Y(9.1), '#ff8cc6');
          if (!a.strong) {
            band(ctx, ax, V_EQ / 11, 10 * V_EQ / 11, a.pKa - 1, a.pKa + 1, rgba(C.mint, 0.16));
            note(ctx, 'buffer', ax.X(V_EQ / 11) + 4, ax.Y(a.pKa + 1) - 7, css(C.mint));
          }
          PW.plotLine(ctx, ax, cvV, cvP, css(C.amber), 2);
          seg(ctx, ax.X(V_EQ), ax.y1, ax.X(V_EQ), ax.Y(s.pHeq), MUTED, 1, [3, 3]);
          dot(ctx, ax.X(V_EQ), ax.Y(s.pHeq), 4, css(C.coral));
          note(ctx, 'equivalence, pH ' + fmt(s.pHeq, 2), ax.X(V_EQ) + 7, ax.Y(s.pHeq) + (s.pHeq > 9.5 ? 12 : 2), css(C.coral));
          if (!a.strong) {
            seg(ctx, ax.x0, ax.Y(a.pKa), ax.X(V_EQ / 2), ax.Y(a.pKa), MUTED, 1, [3, 3]);
            seg(ctx, ax.X(V_EQ / 2), ax.y1, ax.X(V_EQ / 2), ax.Y(a.pKa), MUTED, 1, [3, 3]);
            dot(ctx, ax.X(V_EQ / 2), ax.Y(a.pKa), 4, css(C.mint));
            note(ctx, 'half-way: pH = pKa = ' + fmt(a.pKa, 2), ax.X(V_EQ / 2) + 7, ax.Y(a.pKa) + 11, css(C.mint));
          }
          dot(ctx, ax.X(s.vol), ax.Y(s.pH), 5, css(C.white));
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`K_a = \frac{[\mathrm{H^+}][\mathrm{A^-}]}{[\mathrm{HA}]}, \qquad K_w = [\mathrm{H^+}][\mathrm{OH^-}] = 10^{-14}`,
            note: 'An acid HA gives a proton to water. K_a says how readily; pKa = −log₁₀ K_a. Water splits a little on its own, which fixes neutral at pH 7 at 25 °C.' },
          { tex: String.raw`[\mathrm{H^+}] + [\mathrm{Na^+}] = [\mathrm{OH^-}] + [\mathrm{A^-}], \qquad [\mathrm{A^-}] = \frac{C_A K_a}{K_a + [\mathrm{H^+}]}`,
            note: 'Charge balance: the solution is neutral overall. With K_a and K_w it fixes the pH at every point of a titration, with no approximation.' },
          { tex: String.raw`\mathrm{pH} = \mathrm{p}K_a + \log_{10}\frac{[\mathrm{A^-}]}{[\mathrm{HA}]}`,
            note: 'Henderson–Hasselbalch: the buffer limit. Equal amounts of acid and base form give pH = pKa.' },
          { tex: String.raw`\Delta G^\circ = -nFE^\circ`,
            note: 'A cell voltage is a Gibbs energy per unit of charge moved. n electrons pass per reaction; F is the charge of a mole of electrons.' },
          { tex: String.raw`E = E^\circ - \frac{RT}{nF}\ln Q`,
            note: 'The Nernst equation. At 25 °C the voltage drops by 59.2 mV/n for every factor of ten in Q.' },
          { tex: String.raw`K = e^{\,nFE^\circ/RT}`,
            note: 'The cell is flat (E = 0) when Q has reached the equilibrium constant.' }
        ],
        derive: [
          String.raw`A Brønsted acid gives away a proton: \( \mathrm{HA} \rightleftharpoons \mathrm{H^+} + \mathrm{A^-} \), with \( K_a = [\mathrm{H^+}][\mathrm{A^-}]/[\mathrm{HA}] \). A strong acid such as HCl has \( K_a \gg 1 \) and splits completely. Water does the same to itself, \( [\mathrm{H^+}][\mathrm{OH^-}] = K_w = 10^{-14} \), so neutral water has pH 7.`,
          String.raw`During a titration three facts fix everything. Mass: \( C_A = [\mathrm{HA}] + [\mathrm{A^-}] \). Equilibrium: \( [\mathrm{A^-}] = C_A K_a/(K_a + [\mathrm{H^+}]) \). Charge: \( [\mathrm{H^+}] + [\mathrm{Na^+}] = [\mathrm{OH^-}] + [\mathrm{A^-}] \). That is one equation for \( [\mathrm{H^+}] \). Its left side minus its right side falls steadily as the pH rises, so the demo finds the root by bisection. For ammonium chloride the acid is \( \mathrm{NH_4^+} \) and the chloride ions balance it; the equation comes out the same with \( \mathrm{A^-} \) read as \( \mathrm{NH_3} \).`,
          String.raw`Between the start and the end point, \( [\mathrm{H^+}] \) and \( [\mathrm{OH^-}] \) are tiny beside the rest, so \( [\mathrm{A^-}] \approx [\mathrm{Na^+}] \): each OH⁻ added has turned one HA into A⁻. Then \( \mathrm{pH} = \mathrm{p}K_a + \log([\mathrm{A^-}]/[\mathrm{HA}]) \). Half-way, the two are equal and pH = pKa. Near there the ratio changes slowly, so the pH hardly moves: a buffer. It works within about one unit of pKa.`,
          String.raw`At the equivalence point all HA has become A⁻, and A⁻ is a weak base: \( \mathrm{A^-} + \mathrm{H_2O} \rightleftharpoons \mathrm{HA} + \mathrm{OH^-} \) with \( K_b = K_w/K_a \). So \( [\mathrm{OH^-}] \approx \sqrt{K_b C} \) and \( \mathrm{pH} \approx 7 + \tfrac12(\mathrm{p}K_a + \log C) \): 8.73 for acetic acid here, where \( C = 0.050 \) mol/L. For a strong acid the salt does nothing and the pH is 7.`,
          String.raw`Oxidation is loss of electrons, reduction is gain. Zinc gives them up more readily than copper: \( \mathrm{Zn} \to \mathrm{Zn^{2+}} + 2e^- \) and \( \mathrm{Cu^{2+}} + 2e^- \to \mathrm{Cu} \). Put the two halves in separate beakers and the electrons must go round through the wire. Ions drift through the salt bridge to keep each beaker neutral.`,
          String.raw`Each half-cell has a standard potential, measured against the hydrogen electrode: \( -0.76 \) V for \( \mathrm{Zn^{2+}/Zn} \) and \( +0.34 \) V for \( \mathrm{Cu^{2+}/Cu} \). The cell gives the difference, \( E^\circ = 1.10 \) V. Work is charge times voltage, so \( \Delta G^\circ = -nFE^\circ = -212 \) kJ/mol.`,
          String.raw`The same law as on the equilibrium island, \( \Delta G = \Delta G^\circ + RT\ln Q \), with \( Q = [\mathrm{Zn^{2+}}]/[\mathrm{Cu^{2+}}] \) (the solid metals do not appear). Divide by \( -nF \): \( E = E^\circ - (RT/nF)\ln Q \). With \( n = 2 \) at 25 °C that is 29.6 mV per factor of ten.`,
          String.raw`The cell is flat when \( E = 0 \): \( Q = K = e^{2FE^\circ/RT} \approx 1.5\times10^{37} \). That is less than one copper ion left in the beaker, far beyond the sliders. The discharge shown is a simple model: the current is proportional to \( E \) and is throttled when copper ions run short, \( I \propto E\,c/(c + 0.005\ \mathrm{mol/L}) \). Concentrations stand in for activities, both beakers hold the same volume, and the meter shows the voltage with no loss inside the cell.`
        ],
        tryIt: [
          'Titration, acetic acid. Untick Run and press Restart, so that no NaOH has been added. Then set NaOH added to 12.5 and to 25 mL. Expected: pH 2.88 at the start, then 4.76 (equal to pKa, with the bar split half and half), then 8.73 at the equivalence point. The liquid starts to turn pink right there and is full pink by 25.25 mL.',
          'Choose Strong (HCl) and step through the same volumes. Expected: pH 1.00 at the start and only 1.48 at 12.5 mL. Then it leaps from 3.30 at 24.75 mL to 10.70 at 25.25 mL, passing 7.00 at 25 mL exactly.',
          'Choose Ammonium, pKa 9.25. Expected: pH 5.12 at the start and 9.25 half-way, but no leap at the end: 10.85, 10.97 and 11.08 at 24.75, 25 and 25.25 mL. The liquid starts to turn pink after only 3 mL, far from the end point. This acid is too weak to titrate this way.',
          'Battery, Run unticked, both sliders at 0.00 (1 mol/L); press Restart for a fresh cell. Set copper to −1.00 (0.1 mol/L), put it back to 0.00, then tick Run. Expected: 1.100 V and ΔG = −212.3 kJ/mol at the start. With copper at −1.00 the voltage drops by 29.6 mV to 1.070 V. With Run ticked the voltage stays above 1 V for about six seconds while the copper ions last and the blue fades. Then it slides down the Nernst line and reaches zero after about 25 seconds.'
        ],
        facts: [
          'Blood is held near pH 7.40 by the carbonic acid–bicarbonate buffer.',
          'Alessandro Volta built the first battery in 1800.',
          'A lithium-ion cell gives about 3.7 V, more than three times the voltage of this zinc–copper cell.',
          'The standard hydrogen electrode is 0 V by definition. Every other half-cell potential is measured against it.'
        ],
        refs: [
          'Harris, Quantitative Chemical Analysis',
          'Atkins and de Paula, Physical Chemistry',
          'Bard and Faulkner, Electrochemical Methods'
        ],
        hood: {
          model: String.raw`Titration: 25 mL of 0.100 mol/L acid with 0.100 mol/L NaOH. The pH is the root of the full charge balance \( [\mathrm{H^+}] + [\mathrm{Na^+}] - K_w/[\mathrm{H^+}] - C_A K_a/(K_a + [\mathrm{H^+}]) = 0 \), with \( K_w = 10^{-14} \), dilution included and pKa 4.76, 7 or 9.25; HCl is taken as fully split. Battery: \( E = 1.10\ \mathrm{V} - 0.02958\ \mathrm{V}\times\log_{10}([\mathrm{Zn^{2+}}]/[\mathrm{Cu^{2+}}]) \), from \( R = 8.314 \), \( F = 96485 \) C/mol, \( n = 2 \), 298.15 K. Running it down uses a made-up law, \( d[\mathrm{Cu^{2+}}]/dt = -G\,E\,c/(c + 0.005) \) with \( G = 0.15 \) mol/(L·s·V), and \( [\mathrm{Zn^{2+}}] + [\mathrm{Cu^{2+}}] \) held fixed.`,
          method: String.raw`No time stepping is needed for the pH: each frame the root is found by 60 bisections between pH −2 and 16, which is exact to rounding because the charge gap falls steadily with pH. The whole curve (201 points) is recomputed when the acid changes. With Run ticked the burette adds 1.5 mL per second up to 50 mL. The cell drains in four sub-steps per frame, each \( c \leftarrow c\,\exp(-G E\,\Delta t/(c + 0.005)) \), which keeps \( c \) positive and stops at the equilibrium value \( ([\mathrm{Zn}]+[\mathrm{Cu}])/(1 + 10^{37.2}) \). Moving a slider resets the volume or the cell to the slider's value. No random numbers.`,
          observables: String.raw`"Share that has lost its proton" is \( 1/(1 + 10^{\mathrm{p}K_a - \mathrm{pH}}) \). The equivalence pH is the same solver at 25 mL. "What sets the pH" switches on the volume: start below 0.01 mL, end point within 0.05 mL of 25 mL. The colour is drawn, not computed from the dye's own equilibrium: a smooth step from pH 8.2 to 10. Battery: \( Q \) and \( \Delta G = -2FE \) from the live concentrations; the masses are the mol/L moved times 65.38 and 63.55 g/mol, per litre of solution. The moving dots follow the current as a share of a fresh cell's; "battery flat" means \( E < 0.5 \) mV. The graph marks the live point on the precomputed curve or line.`,
          units: String.raw`Concentrations in mol/L, volumes in mL, voltages in volts, all at 25 °C; these are real numbers. The battery sliders are \( \log_{10} \) of mol/L, clamped to −6 to 1 for typed values. Two rates are for the eye only: the tap at 1.5 mL/s, and \( G \), chosen so that a 1 mol/L cell stays above 1 V for about six seconds and is flat after about 25. A real Daniell cell of this size would run for hours through any ordinary load.`,
          limits: String.raw`Concentrations stand in for activities. At 0.1 to 1 mol/L that is rough: for the doubly charged sulfates the mean activity coefficients are far below 1, and only their near-cancellation in the ratio keeps the cell voltage close. Left out: the liquid-junction potential, the cell's internal resistance and electrode overpotentials, so the meter shows the open-circuit value even while current is drawn. The titration ignores dissolved CO₂, the change of \( K_w \) with temperature and ionic strength, and the loss of ammonia as gas. The equilibrium point of the cell, with \( 10^{-37} \) mol/L of copper ions, is less than one ion in the beaker.`,
          open: String.raw`The activity of a single kind of ion cannot be measured, so pH rests on a convention (the IUPAC recommendation of 2002, Buck and co-workers), and pH in concentrated or non-aqueous solutions remains awkward. How the extra proton moves through water, hopping along hydrogen bonds, was only pinned down by simulation in the 1990s (Marx, Tuckerman, Hutter and Parrinello, 1999) and is still studied. In batteries the open work is at interfaces: the thin layer that forms between electrode and electrolyte in lithium cells controls their life and is hard to observe while it works.`,
          primary: [
            'W. Nernst, Z. Phys. Chem. 4, 129 (1889)',
            'S. P. L. Sørensen, Biochem. Z. 21, 131 (1909)',
            'R. P. Buck et al., Pure Appl. Chem. 74, 2169 (2002)'
          ]
        }
      }
    });
  })();
})();
