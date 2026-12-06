(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;
  var GOLD = Math.PI * (3 - Math.sqrt(5));     // the golden angle: even scatter over a disc
  var TXT = '#e8ecf4', MUTED = '#a3adc9';
  var FONT = '600 11px "Inter", system-ui, sans-serif';
  var MEADOW = 0x24482f, GRASS = 0x4f9d63, DRY = 0xb9a55c;      // ground, lush grass, grazed grass

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function fmt(x, d) {
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');   // true minus sign, as in the other station files
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(x, d) { x = +x; return x === x ? x : d; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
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
  // A repeatable number in 0..1 for item i, stream k: the scenery looks the same on every visit.
  function rand(i, k) {
    var v = Math.sin(i * 12.9898 + k * 78.233 + 0.5) * 43758.5453;
    return v - Math.floor(v);
  }
  // 1, 2, 4, 10, 20, 40, …: the first of these at or above x.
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
  function niceCeil(x) {
    var p = 1;
    while (true) {
      if (x <= p) return p;
      if (x <= 2 * p) return 2 * p;
      if (x <= 4 * p) return 4 * p;
      p *= 10;
    }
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
      if (items[i][2]) {
        // A dash array as third item: the swatch is dashed like its line, so the key does not rest on hue alone.
        ctx.strokeStyle = items[i][0]; ctx.lineWidth = 2; ctx.setLineDash(items[i][2]);
        ctx.beginPath(); ctx.moveTo(x, y + i * 13); ctx.lineTo(x + 11, y + i * 13); ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = items[i][0];
        ctx.fillRect(x, y + i * 13 - 1, 10, 3);
      }
      ctx.fillStyle = TXT;
      ctx.fillText(items[i][1], x + 14, y + i * 13);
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

  // Several small shapes welded into one geometry, so that a whole creature or strand is one instance.
  // parts: [geometry, x, y, z, sx, sy, sz]. Flat shaded: at this size the facets read as form.
  function weld(parts) {
    var total = 0, list = [], i, j;
    for (i = 0; i < parts.length; i++) {
      var g = parts[i][0], flatG = g.index ? g.toNonIndexed() : g;
      list.push(flatG.attributes.position.array);
      total += flatG.attributes.position.array.length;
    }
    var pos = new Float32Array(total), k = 0;
    for (i = 0; i < parts.length; i++) {
      var a = list[i], p = parts[i];
      var sx = p[4] === undefined ? 1 : p[4], sy = p[5] === undefined ? sx : p[5], sz = p[6] === undefined ? sx : p[6];
      for (j = 0; j < a.length; j += 3) {
        pos[k++] = a[j] * sx + (p[1] || 0);
        pos[k++] = a[j + 1] * sy + (p[2] || 0);
        pos[k++] = a[j + 2] * sz + (p[3] || 0);
      }
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.computeVertexNormals();
    return out;
  }
  // A material whose colour comes from each instance; a little glow keeps the colours readable in shade.
  function tinted(rough) {
    return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough === undefined ? 0.6 : rough, metalness: 0.05, emissive: 0x1e1e1e });
  }
  // Writes "turn about the vertical, scale k, then move to (x, y, z)" into m4. (c, sn) is the unit heading:
  // the shape's own +X ends up pointing along (c, 0, −sn).
  function poseY(m4, x, y, z, c, sn, k) {
    var e = m4.elements;
    e[0] = c * k; e[1] = 0; e[2] = -sn * k; e[3] = 0;
    e[4] = 0; e[5] = k; e[6] = 0; e[7] = 0;
    e[8] = sn * k; e[9] = 0; e[10] = c * k; e[11] = 0;
    e[12] = x; e[13] = y; e[14] = z; e[15] = 1;
    return m4;
  }
  // The meadow floor and its grass: one disc, one instanced crowd of tufts. Returns the grass material.
  function meadow(g, tufts, seed) {
    at(g, new THREE.Mesh(new THREE.CylinderGeometry(5.9, 5.9, 0.12, 48), PW.mat(MEADOW, { rough: 0.95 })), 0, 0.06, 0);
    var mat = PW.mat(GRASS, { rough: 0.9, emissive: 0.12 });
    var mesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.035, 0.26, 4), mat, tufts);
    var m4 = new THREE.Matrix4();
    for (var i = 0; i < tufts; i++) {
      var rr = 5.7 * Math.sqrt((i + 0.5) / tufts), a = i * GOLD + seed, k = 0.6 + 0.9 * rand(i, seed + 3);
      poseY(m4, rr * Math.cos(a) + 0.12 * (rand(i, seed + 1) - 0.5), 0.12 + 0.13 * k, rr * Math.sin(a) + 0.12 * (rand(i, seed + 2) - 0.5), 1, 0, k);
      mesh.setMatrixAt(i, m4);
    }
    mesh.frustumCulled = false;
    g.add(mesh);
    return mat;
  }

  // ── core:binom ── pure numbers, no three.js; tested in node
  var NORMAL_AT = 100;        // n·p·(1 − p) above this: the normal approximation takes over from the exact sampler
  function gauss(rnd) {
    var u = 1 - rnd(), v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  // Number of successes in n tries of chance p. Exact by inversion (a walk up the cumulative sum from zero)
  // while n·p·(1 − p) <= NORMAL_AT; beyond that a rounded normal draw, clamped to 0..n. The walk is over the
  // rarer outcome, so it takes about n·min(p, 1 − p) <= 2·NORMAL_AT steps and (1 − p)^n never underflows.
  function binomial(n, p, rnd) {
    if (!(p > 0)) return 0;
    if (p >= 1) return n;
    var q = 1 - p;
    if (n * p * q > NORMAL_AT) {
      var k = Math.round(n * p + Math.sqrt(n * p * q) * gauss(rnd));
      return k < 0 ? 0 : k > n ? n : k;
    }
    var flip = p > 0.5, pp = flip ? q : p, qq = 1 - pp;
    var ratio = pp / qq, term = Math.pow(qq, n), u = rnd(), x = 0;
    while (u > term && x < n) {
      u -= term;
      x++;
      term *= ratio * (n - x + 1) / x;
    }
    return flip ? n - x : x;
  }
  // ── end core:binom ──

  // ───────────────────────── 48. Evolution ─────────────────────────
  (function () {
    var NREP = 24;              // populations on the wall, all started alike; number 0 is the one in the meadow
    var MSHOW = 400;            // most creatures drawn; a larger population is shown in proportion
    var GEN_RATE = 10;          // generations per second
    var HMAX = 480;             // history samples per population; thinned by two when full
    var PAUSE = 2.5;            // s to look at a settled batch before the next one starts
    var WALL_Z = -3.0, GX0 = -4.37, GDX = 0.38, GY0 = 0.95, GH = 4.0, GW = 0.2;
    var MRX = 4.7, MRZ = 2.25, MZ = 1.2;             // the herd's ellipse: half widths and centre
    var Y_G = 0.12;             // top of the meadow floor

    // ── core:wf ── pure numbers, no three.js; tested in node (uses binomial from core:binom)
    // Selection in a haploid population: A leaves 1 + s offspring for every one that a leaves.
    function selStep(p, s) { return p * (1 + s) / (1 + p * s); }
    // Mutation at rate mu each way, A → a and a → A.
    function mutStep(p, mu) { return p * (1 - mu) + (1 - p) * mu; }
    // The frequency the next generation is drawn from.
    function expectedNext(p, s, mu) { return mutStep(selStep(p, s), mu); }
    // One Wright–Fisher generation: count of A among N after selection, mutation and sampling.
    function wfStep(count, N, s, mu, rnd) { return binomial(N, expectedNext(count / N, s, mu), rnd); }
    // Kimura's fixation probability for this haploid model, from the diffusion approximation with
    // mean change s·p(1 − p) and variance p(1 − p)/N per generation. Tends to p0 as s → 0.
    function kimura(p0, N, s) {
      var S = 2 * N * s;
      if (Math.abs(S) < 1e-9) return p0;
      // for a harmful variant the same ratio, written so that neither part overflows when N·|s| is large
      if (S < 0) return Math.exp(S * (1 - p0)) * Math.expm1(S * p0) / Math.expm1(S);
      return Math.expm1(-S * p0) / Math.expm1(-S);
    }
    // Where selection and mutation balance when chance is left out: the fixed point of expectedNext.
    // With no mutation it is 1 (s > 0), 0 (s < 0) or wherever it started (s = 0).
    function balance(s, mu, p0) {
      if (!(mu > 0)) return s > 0 ? 1 : s < 0 ? 0 : p0;
      var p = 0.5;
      for (var i = 0; i < 200000; i++) {
        var pn = expectedNext(p, s, mu);
        if (Math.abs(pn - p) < 1e-13) return pn;
        p = pn;
      }
      return p;
    }
    // Starting count: the slider's lowest setting means one new mutant; never 0 and never all N.
    function startCount(N, p0, single) {
      if (single) return 1;
      var c = Math.round(p0 * N);
      return c < 1 ? 1 : c > N - 1 ? N - 1 : c;
    }
    // ── end core:wf ──

    var count = new Int32Array(NREP);
    var hist = new Float32Array(NREP * HMAX), histT = new Float32Array(HMAX), histDet = new Float32Array(HMAX), rows = [], dRows = [], dCols = [];
    var px = new Float32Array(MSHOW), pz = new Float32Array(MSHOW), hd = new Float32Array(MSHOW), ph = new Float32Array(MSHOW);
    var cr = new Float32Array(MSHOW), cg = new Float32Array(MSHOW), cb = new Float32Array(MSHOW);
    var isA = new Uint8Array(MSHOW), perm = new Int16Array(MSHOW);
    var s = { N: 0, sel: 0, mu: 0, p0: 0, c0: 1, again: 0, gen: 0, acc: 0, det: 0, hn: 0, stride: 1, mean: 0, het: 0, het0: 0,
      fixed: 0, lost: 0, done: false, pause: 0, tallyFix: 0, tallyRuns: 0, kim: 0, bal: 0, M: 0, size: 1, pulse: 0, t: 0, lab: 0,
      q1: false, q2: false };            // quest: what a settled batch has shown since the island was reset
    var built = false;
    var herd, gaugeA, gaugeB, detBar, lblDet, lblGen, lblShare;
    var m4 = new THREE.Matrix4(), tint = new THREE.Color();
    var colA = new THREE.Color(C.amber), colB = new THREE.Color(C.sky);

    var controls = [
      { key: 'N', label: 'Population size N, as a power of ten', plain: 'Size of the herd', lvl: 1, min: 1, max: 3.7, hardMax: 5, step: 0.05, value: 2.3, unit: '(10ˣ)' },
      { key: 's', label: 'Advantage of A, s', plain: 'Head start of the amber kind', lvl: 1, min: -0.05, max: 0.2, hardMin: -0.5, hardMax: 1, step: 0.005, value: 0.02, unit: '' },
      { key: 'mu', label: 'Mutation rate μ, power of ten (far left: none)', plain: 'How often a kind flips to the other', lvl: 2, min: -5, max: -2, step: 0.25, value: -5, unit: '(10ˣ)' },
      { key: 'p0', label: 'Starting share of A (far left: one new mutant)', plain: 'Amber share at the start', lvl: 2, min: 0.01, max: 0.99, step: 0.01, value: 0.05, unit: '' },
      { key: 'again', label: 'Start all 24 again', plain: 'Start all the herds again', lvl: 1, type: 'button' }
    ];
    // The sliders stop at N = 5,000 and s from −0.05 to 0.2; typed values may go to N = 100,000 and s from −0.5 to 1.
    function readN(p) { return clamp(Math.round(Math.pow(10, clamp(num(p.N, 2.3), 1, 5))), 10, 100000); }
    function readS(p) { return clamp(num(p.s, 0.02), -0.5, 1); }
    function readMu(p) { var v = num(p.mu, -5); return v <= -4.99 ? 0 : Math.min(0.01, Math.pow(10, v)); }
    function readP0(p) { return clamp(num(p.p0, 0.05), 0.01, 0.99); }

    function record() {
      var r, j, n;
      if (s.hn === HMAX) {                 // full: keep every second sample and sample half as often from now on
        n = HMAX / 2;
        for (j = 0; j < n; j++) { histT[j] = histT[2 * j]; histDet[j] = histDet[2 * j]; }
        for (r = 0; r < NREP; r++) for (j = 0; j < n; j++) hist[r * HMAX + j] = hist[r * HMAX + 2 * j];
        s.hn = n; s.stride *= 2;
      }
      n = s.hn;
      histT[n] = s.gen; histDet[n] = s.det;
      for (r = 0; r < NREP; r++) hist[r * HMAX + n] = count[r] / s.N;
      s.hn = n + 1;
    }
    function tallyUp() {
      var N = s.N, sum = 0, het = 0, fx = 0, ls = 0;
      for (var r = 0; r < NREP; r++) {
        var p = count[r] / N;
        sum += p; het += 2 * p * (1 - p);
        if (count[r] === N) fx++; else if (count[r] === 0) ls++;
      }
      s.mean = sum / NREP; s.het = het / NREP; s.fixed = fx; s.lost = ls;
    }
    function generation() {
      for (var r = 0; r < NREP; r++) count[r] = wfStep(count[r], s.N, s.sel, s.mu, Math.random);
      s.det = expectedNext(s.det, s.sel, s.mu);
      s.gen++;
      tallyUp();
      if (s.gen % s.stride === 0) record();
      if (s.mu === 0 && s.fixed + s.lost === NREP) {       // nothing can change any more: count the batch
        s.done = true; s.pause = PAUSE;
        s.tallyFix += s.fixed; s.tallyRuns += NREP;
        if (s.sel >= 0.15 && s.fixed >= 14 && s.lost >= 1) s.q1 = true;       // a big advantage, and still some herds lost A
        if (s.N >= 1000 && s.sel > 0 && s.fixed >= NREP - 1) s.q2 = true;     // a big herd: A wins nearly everywhere
      }
    }
    // The next generation of the meadow's population, drawn in proportion among the creatures on show.
    function recolour() {
      var M = s.M, nA = s.N <= MSHOW ? count[0] : Math.round(M * count[0] / s.N), i, j, t;
      if (count[0] > 0 && nA === 0) nA = 1;                 // a kind that still exists stays on show
      if (count[0] < s.N && nA === M) nA = M - 1;
      for (i = 0; i < M; i++) perm[i] = i;
      for (i = 0; i < M; i++) {
        j = i + Math.floor(Math.random() * (M - i));
        t = perm[i]; perm[i] = perm[j]; perm[j] = t;
        isA[perm[i]] = i < nA ? 1 : 0;
      }
      s.pulse = 1;
    }
    function gauges() {
      for (var r = 0; r < NREP; r++) {
        var p = count[r] / s.N, x = GX0 + r * GDX, ha = Math.max(1e-3, p * GH), hb = Math.max(1e-3, (1 - p) * GH);
        var e = m4.identity().elements;
        e[5] = ha; e[12] = x; e[13] = GY0 + p * GH / 2; e[14] = WALL_Z;
        gaugeA.setMatrixAt(r, m4);
        e[5] = hb; e[13] = GY0 + p * GH + (1 - p) * GH / 2;
        gaugeB.setMatrixAt(r, m4);
      }
      gaugeA.instanceMatrix.needsUpdate = true;
      gaugeB.instanceMatrix.needsUpdate = true;
      var yd = GY0 + clamp(s.det, 0, 1) * GH;
      detBar.position.y = yd;
      lblDet.position.y = yd + (s.det > 0.9 ? -0.22 : 0.22);
    }
    function drawHerd(dt, snap) {
      var M = s.M, k = snap ? 1 : Math.min(1, dt * 14), sz = s.size, i;
      s.pulse = Math.max(0, s.pulse - dt * 9);
      var grow = sz * (1 - 0.16 * s.pulse);
      for (i = 0; i < M; i++) {
        var to = isA[i] ? colA : colB;
        cr[i] += (to.r - cr[i]) * k; cg[i] += (to.g - cg[i]) * k; cb[i] += (to.b - cb[i]) * k;
        var yaw = hd[i] + 0.5 * Math.sin(s.t * 0.7 + ph[i]);
        var hop = Math.abs(Math.sin(s.t * 3.1 + ph[i])) * 0.05 * sz;
        herd.setMatrixAt(i, poseY(m4, px[i], Y_G + hop, pz[i], Math.cos(yaw), Math.sin(yaw), grow));
        herd.setColorAt(i, tint.setRGB(cr[i], cg[i], cb[i]));
      }
      herd.instanceMatrix.needsUpdate = true;
      if (herd.instanceColor) herd.instanceColor.needsUpdate = true;
    }
    function labels(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return;
      s.lab = 0.12;
      setText(lblGen, 'Generation ' + s.gen + ',  N = ' + s.N);
      setText(lblShare, 'A in this meadow: ' + pct(count[0] / s.N));
    }
    // Reads the sliders and lays the herd out again. Called when a setting changes; the tally starts afresh.
    function configure(p) {
      var N = readN(p), i;
      s.N = N; s.sel = readS(p); s.mu = readMu(p); s.p0 = readP0(p);
      s.c0 = startCount(N, s.p0, s.p0 <= 0.0101);
      s.kim = kimura(s.c0 / N, N, s.sel);
      s.bal = balance(s.sel, s.mu, s.c0 / N);
      s.het0 = 2 * (s.c0 / N) * (1 - s.c0 / N);
      s.tallyFix = 0; s.tallyRuns = 0;
      var M = Math.min(N, MSHOW);
      s.M = M;
      s.size = clamp(Math.sqrt(MSHOW / M), 1, 2.6);
      for (i = 0; i < M; i++) {
        var rr = Math.sqrt((i + 0.5) / M), a = i * GOLD;
        px[i] = MRX * rr * Math.cos(a);
        pz[i] = MZ + MRZ * rr * Math.sin(a);
        hd[i] = rand(i, 1) * TAU; ph[i] = rand(i, 2) * TAU;
      }
      herd.count = M;
    }
    function newBatch() {
      for (var r = 0; r < NREP; r++) count[r] = s.c0;
      s.gen = 0; s.acc = 0; s.hn = 0; s.stride = 1; s.det = s.c0 / s.N;
      s.done = false; s.pause = 0;
      tallyUp();
      record();
      recolour();
      gauges();
    }
    function reset(p) {
      if (!built) return;
      configure(p);
      s.again = p.again | 0;
      s.t = 0; s.q1 = false; s.q2 = false;
      newBatch();
      drawHerd(0, true);
      labels(0);
    }
    // The generation at which the "without chance" share first reaches one half: the same two maps the white bar
    // follows, iterated from the starting share. null where it never gets there (a harmful A, or mutation's balance).
    function halfGen(p, sel, mu) {
      for (var t = 0; t < 20000; t++) { if (p >= 0.5) return t; p = expectedNext(p, sel, mu); }
      return null;
    }
    var HALF0 = halfGen(10 / 200, 0.02, 0);      // the anchor: the default set-up, 10 of 200 with s = 0.02

    PW.addStation({
      n: 48,
      title: 'Evolution',
      tagline: 'Selection, chance and mutation',
      hook: 'If amber creatures breed a little better, do they always take over?',
      readoutCore: 2,
      quest: [
        { ask: 'Slide amber\'s head start all the way up and let the 24 herds settle.',
          done: function () { return s.q1; },
          win: 'Even with a big head start amber died out in some herds: while it is rare, bad luck can end it.' },
        { ask: 'Now make the herd as big as it goes and let them settle again.',
          done: function () { return s.q2; },
          win: 'In a big herd luck evens out, and the better kind wins almost every time.' }
      ],
      bet: {
        options: ['Not always: luck counts', 'Yes, every time'],
        right: 0,
        miss: 'Many expect the better kind to win every time. While it is rare, bad luck can wipe it out first.',
        after: 1
      },
      notYet: 'Here mutation only swaps one kind for the other. What if copying were so sloppy that no message could survive?',
      notYetAt: 50,
      // No reading of this island is a result 4 s (40 generations) into a run: the counts, the mean share, the
      // generation and the mixed pairs are all still moving, a small herd's batch has already started again, and
      // N·s is the two sliders multiplied, not a measurement.
      sweep: false,
      tasks: [
        // Anchor and scale. Without chance the odds p/(1 − p) are multiplied by 1 + s each generation, so the number
        // of generations to a given share goes as 1/ln(1 + s) and has no N in it. Anchor: the default set-up, where the
        // "without chance" number on the readout passes 0.5 at generation 149. Set-ups: twice the advantage (76),
        // ten times the herd at the same starting share (149 again), four times the advantage (39).
        { text: 'With s = 0.02, from a starting share of 0.05, the "without chance" share reaches 0.5 at generation 149. Change one thing, as below: at which generation now?',
          hint: 'Without chance, the odds of A against a are multiplied by 1 + s every generation. Ask what the change does to the number of generations needed.',
          guess: { unit: 'generations', tol: 0.1,
            value: function () { return halfGen(s.c0 / s.N, s.sel, s.mu); },
            // Each set-up carries all four sliders, so the lock-in puts mutation and the starting share where the
            // anchor has them; `from` keeps them out of the "Predict for this set-up" line. The herd slider counts
            // powers of ten (3.30 is N = 1,995, with 100 of A at the start), so that set-up is said in words.
            from: { N: 2.3, s: 0.02, mu: -5, p0: 0.05 },
            then: [{ N: 2.3, s: 0.04, mu: -5, p0: 0.05 },
              { N: 3.3, s: 0.02, mu: -5, p0: 0.05, label: 'A herd ten times as big (N about 2,000), same starting share' },
              { N: 2.3, s: 0.08, mu: -5, p0: 0.05 }],
            how: 'The odds must grow 19-fold, by a factor 1 + s each generation. Twice the advantage: about half of 149. Four times: a quarter. Herd size plays no part.',
            wrong: [
              // The time in step with the herd, as the time for chance alone is (N generations).
              { value: function () { return s.N !== 200 ? HALF0 * s.N / 200 : null; },
                say: 'That scales the time with the herd. Chance works on that clock; the rule without chance has no N in it.' },
              { value: function () { return s.sel !== 0.02 ? HALF0 : null; },
                say: 'That is the number at s = 0.02 again. A bigger advantage multiplies the odds by more each generation.' }
            ] } }
      ],
      // Anchored at the default set-up: the readout says 33.0 % (Kimura) for 10 of 200 with s = 0.02. With s = 0 the
      // same formula gives the starting share, 5 %. One generation's draw of 200 at a share of 0.05 has a spread of
      // √(200 × 0.05 × 0.95) = 3.1 animals; selection moves the expected count by 200 × (p′ − p) = 0.19.
      // One new mutant among 5,000 at s = 0.02: 3.9 % (the readout at N = 10³·⁷ with the starting share at the far left).
      why: { q: 'With N = 200 and s = 0.02, amber starts as 10 of 200 and is expected to take over in only 33 % of the herds. Why does the better kind lose so often?',
        options: ['Only 10 carry it: a few unlucky draws can end it', 'A 2 % advantage is too small to shift the odds', 'A herd of 200 is small, and luck rules small herds'],
        answer: 0,
        because: [
          'Yes. With 10 amber, chance moves the count by about 3 each generation and the advantage adds 0.2. Once amber is common, the advantage wins.',
          'It does shift them. With no advantage amber would take over in 5 % of the herds, its starting share. The 2 % lifts that to 33 %.',
          'Only half the reason. In a herd of 5,000 one new amber mutant still dies out 96 times in 100. What counts is how few carry it.'
        ],
        explore: false },
      explore: { start: { N: 2, s: 0.05 },
        text: 'Each creature is amber or sky, and amber breeds a little better. Chance still decides who gets to breed. The wall shows 24 herds that started alike: in some amber takes over, in others it dies out. Then a new batch starts.' },
      level: 'Upper-division',
      law: 'p′ = p(1 + s)/(1 + ps),  then draw N',
      text: 'Each creature carries variant A (amber) or a (sky). Every generation selection tilts the odds, mutation swaps a few, and chance draws the next N. The wall shows 24 populations that started alike: their spread is genetic drift. When all have settled, a new batch starts and the tally grows.',
      controls: controls,
      build: function (g) {
        var i, n0 = g.children.length;
        meadow(g, 240, 48);
        var field = g.children[n0];            // the meadow's floor disc, the first thing meadow() adds
        // A small creature: body, head and two ears, facing +X.
        var ear = new THREE.ConeGeometry(0.02, 0.09, 4);
        var creature = weld([
          [new THREE.SphereGeometry(0.085, 8, 5), 0, 0.085, 0, 1.25, 0.95, 1],
          [new THREE.SphereGeometry(0.055, 7, 5), 0.11, 0.16, 0],
          [ear, 0.1, 0.25, 0.03],
          [ear, 0.1, 0.25, -0.03]
        ]);
        herd = new THREE.InstancedMesh(creature, tinted(0.6), MSHOW);
        herd.frustumCulled = false;
        // Every instance gets a place and a colour now: r128 sizes the colour buffer on the first setColorAt,
        // and the count on show shrinks and grows with N afterwards.
        for (i = 0; i < MSHOW; i++) { herd.setMatrixAt(i, m4.makeTranslation(0, Y_G, MZ)); herd.setColorAt(i, colB); }
        g.add(herd);
        // Flowers, for a meadow that is more than grass.
        var flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 4), tinted(0.5), 46);
        for (i = 0; i < 46; i++) {
          var fr = 5.5 * Math.sqrt(rand(i, 7)), fa = rand(i, 8) * TAU;
          flowers.setMatrixAt(i, m4.makeTranslation(fr * Math.cos(fa), 0.3 + 0.1 * rand(i, 9), fr * Math.sin(fa)));
          flowers.setColorAt(i, tint.setHex(i % 3 === 0 ? C.coral : i % 3 === 1 ? C.paper : C.violet));
        }
        flowers.frustumCulled = false;
        g.add(flowers);

        // The wall: one gauge per population. Amber from the floor up is the share of A; sky is the rest.
        var dark = PW.mat(C.ink, { rough: 0.9 });
        var wall = at(g, box(9.5, GH + 0.5, 0.08, dark), 0, GY0 + GH / 2, WALL_Z - 0.16);
        at(g, box(0.14, GY0 - 0.25, 0.14, dark), -4.5, (GY0 - 0.25) / 2, WALL_Z - 0.16);
        at(g, box(0.14, GY0 - 0.25, 0.14, dark), 4.5, (GY0 - 0.25) / 2, WALL_Z - 0.16);
        var bar = new THREE.BoxGeometry(GW, 1, GW);
        gaugeA = new THREE.InstancedMesh(bar, PW.mat(C.amber, { emissive: 0.5, rough: 0.5 }), NREP);
        gaugeB = new THREE.InstancedMesh(bar, PW.mat(C.sky, { emissive: 0.35, rough: 0.5 }), NREP);
        gaugeA.frustumCulled = gaugeB.frustumCulled = false;
        g.add(gaugeA, gaugeB);
        var lines = new THREE.InstancedMesh(new THREE.BoxGeometry(9.3, 0.02, 0.02), PW.mat(C.steel, { emissive: 0.4 }), 5);
        for (i = 0; i < 5; i++) lines.setMatrixAt(i, m4.makeTranslation(0, GY0 + GH * i / 4, WALL_Z - 0.1));
        lines.frustumCulled = false;
        g.add(lines);
        text(g, '0', -4.62, GY0, WALL_Z, 0.22, css(C.steel));
        text(g, '½', -4.62, GY0 + GH / 2, WALL_Z, 0.22, css(C.steel));
        text(g, '1', -4.62, GY0 + GH, WALL_Z, 0.22, css(C.steel));
        text(g, 'Share of A in 24 populations that started alike', 0, GY0 + GH + 0.55, WALL_Z, 0.3);
        text(g, 'the meadow', GX0 + 0.55, GY0 - 0.42, WALL_Z + 0.1, 0.2, css(C.paper));
        at(g, box(0.07, 0.2, 0.07, PW.mat(C.paper, { emissive: 0.8 })), GX0, GY0 - 0.18, WALL_Z);
        detBar = at(g, box(9.3, 0.035, 0.04, PW.mat(C.white, { emissive: 0.9 })), 0, GY0, WALL_Z + 0.16);
        lblDet = text(g, 'without chance', 3.6, GY0 + 0.22, WALL_Z + 0.2, 0.2, css(C.white));
        // Voyage: the herd and the gauges are instanced, so the meadow floor, the wall behind the gauges and the
        // white no-chance line travel on. The meadow is its own floor, so nothing here needs the island's ground.
        this.anchors = { meadow: field, wall: wall, detLine: detBar };

        lblGen = text(g, 'Generation 0', -2.0, 0.5, 4.3, 0.24);
        lblShare = text(g, 'A in this meadow', 2.0, 0.5, 4.3, 0.24, css(C.amber));

        for (i = 0; i < NREP; i++) rows.push(hist.subarray(i * HMAX, (i + 1) * HMAX));
        built = true;
        reset(defaults(controls));
        // Still frame: sixty generations in, so the wall already shows the spread.
        for (i = 0; i < 60 && !s.done; i++) generation();
        recolour(); gauges(); drawHerd(0, true); labels(0);
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        if (readN(p) !== s.N || readS(p) !== s.sel || readMu(p) !== s.mu || readP0(p) !== s.p0) {
          configure(p);
          s.again = p.again | 0;
          newBatch();
          drawHerd(0, true);
        } else if ((p.again | 0) !== s.again) {
          s.again = p.again | 0;
          newBatch();
        }
        if (!(dt > 0)) { drawHerd(0, false); labels(0); return; }
        s.t += dt;
        if (s.done) {
          s.pause -= dt;
          if (s.pause <= 0) newBatch();
        } else {
          s.acc += dt * GEN_RATE;
          var n = 0;
          while (s.acc >= 1 && n < 3 && !s.done) { s.acc -= 1; n++; generation(); }
          if (s.acc > 3) s.acc = 0;
          if (n) { recolour(); gauges(); }
        }
        drawHerd(dt, false);
        labels(dt);
      },
      readout: function () {
        var N = s.N, Ns = N * s.sel, a = Math.abs(Ns);
        var verdict = a < 0.5 ? 'chance rules' : a <= 5 ? 'chance and selection both count' : Ns > 0 ? 'selection rules, once A is common' : 'selection rules: A is weeded out';
        var fate;
        if (s.mu > 0) {
          fate = 'with mutation nothing stays fixed; balance without chance at ' + sci(s.bal, 2) +
            (s.sel < 0 ? ' (μ/|s| = ' + sci(s.mu / -s.sel, 2) + ')' : '');
        } else {
          fate = 'took over ' + s.fixed + ' herds, died out in ' + s.lost + ', of ' + NREP + '; expected to take over (Kimura): ' + pct(s.kim) +
            (s.tallyRuns ? '; counted over ' + s.tallyRuns + ' finished: ' + fmt(100 * s.tallyFix / s.tallyRuns, 1) + ' %' : '');
        }
        return [
          ['Where A took over, or died out', fate],
          ['Mean share of A, 24 populations', fmt(s.mean, 3) + ' (without chance: ' + fmt(s.det, 3) + ')'],
          ['Generation', s.gen + (s.done ? ' (all settled: a new batch starts)' : '') + ', N = ' + N +
            ', start ' + (s.c0 === 1 ? 'one mutant' : s.c0 + ' of A') + (s.mu > 0 ? ', μ = ' + sci(s.mu, 1) : '')],
          ['N·s', fmt(Ns, 2) + ': ' + verdict],
          ['Mixed pairs 2p(1 − p), mean', fmt(s.het, 3) + '; chance alone, H₀(1 − 1/N)ᵗ: ' + fmt(s.het0 * Math.pow(1 - 1 / N, s.gen), 3)]
        ];
      },
      data: function () {
        if (!dCols.length) { dCols.push('generation', 'share of A without chance', 'share of A in the meadow'); for (var r = 2; r <= NREP; r++) dCols.push('share of A in population ' + r); }
        return { title: 'Share of A against generation', cols: dCols, rows: fillRows(dRows, s.hn, [histT, histDet].concat(rows)) };
      },
      panel: {
        title: 'Share of A against generation',
        draw: function (ctx, w, h) {
          var BAR = 15, n = s.hn, r;
          var xmax = Math.max(40, niceCeil(s.gen));
          var ax = PW.axes(ctx, w - BAR, h, { xmin: 0, xmax: xmax, ymin: 0, ymax: 1,
            xLabel: 'generation', yLabel: 'share of A', xTicks: 4, yTicks: 4 });
          var xs = histT.subarray(0, n);
          for (r = NREP - 1; r >= 1; r--) PW.plotLine(ctx, ax, xs, rows[r], rgba(C.steel, 0.6), 1);
          PW.plotLine(ctx, ax, xs, rows[0], css(C.white), 1.6);
          if (s.mu > 0) {
            seg(ctx, ax.X(0), ax.Y(s.bal), ax.X(xmax), ax.Y(s.bal), css(C.coral), 1, [4, 3]);
          }
          PW.plotLine(ctx, ax, xs, histDet, css(C.amber), 3);
          // The bar at the right: the share Kimura's formula sends to the top (A fixed), the rest to the bottom.
          var bx = ax.x1 + 5, bw = 8, top = ax.y0, bot = ax.y1, hgt = bot - top;
          ctx.save();
          if (s.mu > 0) {
            ctx.fillStyle = rgba(C.steel, 0.35);
            ctx.fillRect(bx, top, bw, hgt);
          } else {
            var u = clamp(s.kim, 0, 1);
            ctx.fillStyle = css(C.sky);
            ctx.fillRect(bx, top, bw, hgt);
            ctx.fillStyle = css(C.amber);
            ctx.fillRect(bx, top, bw, Math.max(u > 0 ? 1 : 0, u * hgt));
            if (s.tallyRuns) {                 // white tick: the share counted so far
              var yc = top + hgt * s.tallyFix / s.tallyRuns;
              ctx.fillStyle = css(C.white);
              ctx.fillRect(bx - 3, yc - 1, bw + 6, 2);
            }
          }
          ctx.restore();
          var low = s.det < 0.55, ly = low ? ax.y0 + 10 : ax.y1 - 46;
          legend(ctx, ax.x0 + 8, ly, [
            [css(C.amber), 'without chance'],
            [css(C.white), 'the meadow'],
            [rgba(C.steel, 0.9), '23 more, started alike']
          ]);
          note(ctx, s.mu > 0 ? 'mutation: no lasting fixation' : 'bar: ' + pct(s.kim) + ' predicted to fix',
            ax.x1 - 5, ly + 39, s.mu > 0 ? css(C.coral) : css(C.amber), 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`p' = \frac{p\,(1+s)}{1+ps} \qquad\Longleftrightarrow\qquad \frac{p'}{1-p'} = (1+s)\,\frac{p}{1-p}`,
            note: 'Selection. A leaves 1 + s offspring for each one that a leaves, so the odds of A grow by the factor 1 + s every generation.' },
          { tex: String.raw`\ln\frac{p_t}{1-p_t} = \ln\frac{p_0}{1-p_0} + t\,\ln(1+s)`,
            note: 'Without chance the log of the odds climbs in a straight line. The share itself follows an S-shaped (logistic) curve: the bold line in the graph.' },
          { tex: String.raw`X_{t+1} \sim \mathrm{Binomial}\!\left(N,\,p'\right), \qquad \operatorname{Var}\!\left(p_{t+1}\right) = \frac{p'\,(1-p')}{N}`,
            note: 'The Wright–Fisher step. Each of the N offspring picks its parent at random, so the share jumps by about √(p(1 − p)/N) per generation.' },
          { tex: String.raw`H_t = \overline{2p(1-p)} = H_0\left(1-\frac1N\right)^{t} \approx H_0\,e^{-t/N}`,
            note: 'Chance alone: the odds that two individuals carry different variants shrink by the factor 1 − 1/N each generation.' },
          { tex: String.raw`u(p_0) = \frac{1-e^{-2Nsp_0}}{1-e^{-2Ns}} \;\longrightarrow\; \begin{cases} 2s, & p_0 = 1/N,\; Ns \gg 1,\; s \ll 1 \\[2pt] 1/N, & p_0 = 1/N,\; s \to 0 \end{cases}`,
            note: 'Kimura\'s fixation probability for this model. A new helpful mutant takes over with chance about 2s; a neutral one with chance 1/N.' },
          { tex: String.raw`\hat p \approx \frac{\mu}{|s|} \quad (s<0), \qquad\qquad k = N\mu\cdot\frac1N = \mu`,
            note: 'Left: a harmful variant is held at a low share where mutation feeds it as fast as selection removes it. Right: neutral changes take over at the mutation rate, whatever the population size.' }
        ],
        derive: [
          String.raw`Evolution needs three things. Heredity: offspring carry their parent's variant. Variation: here two variants, A and a. Differential reproduction: A leaves \( 1+s \) offspring for each one that a leaves. With a share \( p \) of A among the parents, the share among the offspring is \( p' = p(1+s)/[\,p(1+s) + (1-p)\,] \). The population here is haploid: one copy of the gene each.`,
          String.raw`Divide \( p' \) by \( 1-p' \): the odds obey \( p'/(1-p') = (1+s)\,p/(1-p) \). After \( t \) generations the log-odds have risen by \( t\ln(1+s) \). So going from 1 % to 99 % takes \( 2\ln 99/\ln(1+s) \) generations: about 464 for \( s = 0.02 \).`,
          String.raw`A real population is finite. In the Wright–Fisher model each of the \( N \) offspring picks a parent at random with those odds, so the number of A is binomial with mean \( Np' \) and variance \( Np'(1-p') \). The island uses the exact binomial draw, and a normal draw only when \( Np'(1-p') > 100 \).`,
          String.raw`Take \( s = 0 \). Then \( E[p_{t+1}] = p_t \): chance has no preferred direction, so the chance that A ends up fixed is just its starting share \( p_0 \). And \( E[p_{t+1}^2] = p_t^2 + p_t(1-p_t)/N \) gives \( E[\,p_{t+1}(1-p_{t+1})\,] = p_t(1-p_t)(1-1/N) \). Variation leaks away with a half-life of \( N\ln 2 \) generations.`,
          String.raw`Selection moves the share by \( s\,p(1-p) \) per generation; chance jolts it by \( \sqrt{p(1-p)/N} \). Selection needs about \( 1/s \) generations to act, and in that time the jolts add up to about \( \sqrt{1/(Ns)} \). So \( Ns \gg 1 \) means selection rules and \( Ns \ll 1 \) means chance rules.`,
          String.raw`Treat \( p \) as a continuous variable with mean step \( M = s\,p(1-p) \) and variance \( V = p(1-p)/N \). The chance \( u(p) \) of ending at 1 satisfies \( M u' + \tfrac12 V u'' = 0 \), that is \( u'' = -2Ns\,u' \), with \( u(0)=0 \), \( u(1)=1 \). The solution is Kimura's formula (1962). One new mutant, \( p_0 = 1/N \), gives \( u \approx 2s \) when it helps and \( 1/N \) when it is neutral.`,
          String.raw`Now let each variant mutate into the other at rate \( \mu \) per generation. If A is harmful, selection removes it at rate \( |s|\,p \) while mutation makes new copies at rate about \( \mu \). They balance at \( \hat p \approx \mu/|s| \): harmful variants never quite vanish.`,
          String.raw`In a long genome almost every mutation is new. Each generation \( N\mu \) neutral mutants appear and each has chance \( 1/N \) of taking over, so neutral changes pile up at the rate \( k = \mu \). The population size cancels. This is Kimura's neutral theory, and it is why differences between species can serve as a clock.`
        ],
        tryIt: [
          'Leave the defaults (N = 200, s = 0.02, 10 of 200 start as A, so N·s = 4) and watch a few batches. Expected: A is the better variant, yet about one population in three fixes it (Kimura: 33.0 %) and the rest lose it. A batch takes 30 to 50 seconds; the tally nears 33 % as batches add up.',
          'Slide the starting share to the far left (one new mutant), set N to 10³ and s to 0.10. Expected: most populations lose the mutant within ten generations. About 18 % ≈ 2s fix it, and those rise along the S-shaped curve. Being better is not enough: a new variant must first survive chance.',
          'Set s = 0, the starting share to 0.50 and N to 10¹·⁵ ≈ 32. Later set N to 10³·⁵. Expected: at 32 about half the populations fix A and half lose it, most within 100 generations. The mean of 2p(1 − p) follows H₀(1 − 1/N)ᵗ, halving about every 22 generations. At 10³·⁵ nothing fixes in the first minute.',
          'Set s = −0.05, μ to 10⁻³, N to 10³·⁷ = 5,000 and the starting share to 0.50. Expected: A falls along the bold curve, then hovers near 0.02 for good (balance without chance 0.0196, μ/|s| = 0.02). Selection cannot clear a harmful variant that mutation keeps making.'
        ],
        facts: [
          'Charles Darwin published On the Origin of Species in 1859.',
          'Ronald Fisher (1930), Sewall Wright (1931) and J. B. S. Haldane built the mathematics of selection and chance used here.',
          'Motoo Kimura proposed the neutral theory of molecular evolution in 1968.',
          'Richard Lenski\'s experiment with E. coli has run since 1988 and has passed 75,000 generations.'
        ],
        refs: [
          'Gillespie, Population Genetics: A Concise Guide',
          'Crow and Kimura, An Introduction to Population Genetics Theory',
          'Ewens, Mathematical Population Genetics'
        ],
        hood: {
          model: String.raw`24 separate haploid populations of \(N\) (Wright–Fisher). Each generation: selection \(p \to p(1+s)/(1+ps)\); mutation both ways, \(p \to p(1-\mu) + (1-p)\mu\); then the next count of A is drawn as \(\text{Binomial}(N, p')\). \(N = \text{round}(10^{\text{slider}})\), from 10 to 5,000 on the slider and to 100,000 if typed. \(\mu = 0\) at the slider's far left, otherwise \(10^{\text{slider}}\), at most 0.01. The starting count is round(\(p_0 N\)), kept between 1 and \(N-1\); the far left of that slider means one mutant.`,
          method: 'Ten generations per screen second, at most three a frame. The binomial draw is exact (inversion over the rarer outcome) while N·p′(1 − p′) is at most 100; above that it is a rounded normal draw kept within 0 and N. With no mutation a batch ends when each of the 24 populations is all A or all a; after 2.5 s a new batch starts from the same settings and the tally of finished populations grows. Any moved slider starts a new batch and clears the tally. The "without chance" curve iterates the same two maps without the draw.',
          observables: 'Took over means count = N; died out means count = 0. The expected share is Kimura\'s diffusion formula for this model, u = (1 − e^(−2N·s·p₀))/(1 − e^(−2N·s)), which tends to p₀ as s goes to 0. N·s is called "chance rules" below 0.5 in size and "selection rules" above 5. Mixed pairs is the mean of 2p(1 − p) over the 24, set against H₀(1 − 1/N)ᵗ. With mutation, the balance is the fixed point of the two maps, found by iteration to 10⁻¹³. The graph keeps up to 480 samples per population and thins by two when full. The meadow shows the first population, at most 400 creatures, in proportion.',
          units: 'Time is counted in generations, ten per second on screen; nothing is tied to years. Population size is the number of breeding individuals, each with one copy of the gene. The 24 bars on the wall are the 24 populations and the white bar is the share without chance.',
          limits: 'One gene with two variants in a haploid, well-mixed population of constant size and separate generations: no sex, no linkage to other genes, no dominance, no space, and an advantage that never changes. Mutation is equally likely in both directions. Kimura\'s formula is a diffusion approximation: for one new mutant with s = 0.1 it gives 18.1 % where the branching-process equation 1 − π = e^(−(1+s)π) gives 17.6 %, and at typed values of s near 1 it is far off; trust the counted share there.',
          open: 'How much of the difference between genomes comes from neutral drift and how much from selection, including selection on neighbouring sites, is still argued nearly sixty years after Kimura. What share of new mutations is harmful, neutral or helpful is now being measured directly. Long experiments such as Lenski\'s ask how repeatable evolution is when the same start is replayed.',
          primary: [
            'Haldane, Proc. Camb. Phil. Soc. 23, 838 (1927)',
            'Wright, Genetics 16, 97 (1931)',
            'Kimura, Genetics 47, 713 (1962)',
            'Kimura, Nature 217, 624 (1968)',
            'Lenski, Rose, Simpson and Tadler, Am. Nat. 138, 1315 (1991)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 49. Ecosystems ─────────────────────────
  (function () {
    var TIME2 = 2, TIME3 = 20;          // model time units per second: the two-species models, the food chain
    var HSTEP2 = 1 / 120, HSTEP3 = 0.1; // largest RK4 steps, in time units
    var SCOUT = 12, BURN = 600;         // the scout run: time units per frame, and time units dropped after a change
    // The Lyapunov exponent is read off the scout run in blocks. In a periodic window (b₁ = 2.4, 3.2, 4.8) a run can
    // stay chaotic for up to about 40,000 time units before it falls onto the cycle, so a single long average would
    // say "chaos" and then take minutes to come down. Blocks that agree form a streak; a change of verdict starts a
    // new one. Chaos is called only when a streak has lasted LCONF blocks.
    var LBLOCK = 6000, LCONF = 8, LTOL = 0.0015;   // time units per block; blocks before chaos is called; blocks this close agree
    var PREY_MAX = 500, PRED_MAX = 340, TOP_MAX = 40;
    var CAP = 1000;                     // individuals counted, no limit on food: births stop at this many prey
    var TRN = 1500, GN = 3600, ZN = 700, ZSPAN = 600, LM = 240, SM = 600, NC = 61;
    var BX = 2.6, BY0 = 3.75, BY1 = 7.2, BZ = 1.1;     // the floating box that holds the phase portrait
    var Y_G = 0.12;

    // ── core:eco ── pure numbers, no three.js; tested in node
    // Two-species models, in animals and time units. Model values.
    var ATT = 0.02;             // a: prey caught per predator per prey per time unit
    var EFF = 0.5;              // e: predators born per prey eaten
    var MORT = 0.4;             // m: predator death rate
    var HANDLE = 0.5;           // h: handling time per prey (second model only)
    // Hastings and Powell (1991), in their scaled units: prey x up to 1, predator y, top predator z.
    var HP = { a1: 5, a2: 0.1, b2: 2, d1: 0.4, d2: 0.01 };
    var OMEGA = 3000, OMEGA_Z = 30;     // animals per scaled unit when individuals are counted: prey and predators, top predators

    // q = [ln x, ln y]. The equations are written for the logarithms, so the numbers can never go negative.
    // K = Infinity and h = 0 give Lotka–Volterra.
    function d2(q, r, K, h, out) {
      var x = Math.exp(q[0]), y = Math.exp(q[1]), g = ATT / (1 + ATT * h * x);
      out[0] = r * (1 - x / K) - g * y;
      out[1] = EFF * g * x - MORT;
    }
    var k1 = new Float64Array(3), k2 = new Float64Array(3), k3 = new Float64Array(3), k4 = new Float64Array(3), tq = new Float64Array(3);
    function rk2(q, r, K, h, dt) {
      var i;
      d2(q, r, K, h, k1);
      for (i = 0; i < 2; i++) tq[i] = q[i] + 0.5 * dt * k1[i];
      d2(tq, r, K, h, k2);
      for (i = 0; i < 2; i++) tq[i] = q[i] + 0.5 * dt * k2[i];
      d2(tq, r, K, h, k3);
      for (i = 0; i < 2; i++) tq[i] = q[i] + dt * k3[i];
      d2(tq, r, K, h, k4);
      for (i = 0; i < 2; i++) q[i] += dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
    // q = [ln x, ln y, ln z] for the food chain; b1 is the prey's half-saturation constant.
    function d3(q, b1, out) {
      var x = Math.exp(q[0]), y = Math.exp(q[1]), z = Math.exp(q[2]);
      var f1 = HP.a1 / (1 + b1 * x), f2 = HP.a2 / (1 + HP.b2 * y);     // per unit of the species eaten
      out[0] = 1 - x - f1 * y;
      out[1] = f1 * x - f2 * z - HP.d1;
      out[2] = f2 * y - HP.d2;
    }
    function rk3(q, b1, dt) {
      var i;
      d3(q, b1, k1);
      for (i = 0; i < 3; i++) tq[i] = q[i] + 0.5 * dt * k1[i];
      d3(tq, b1, k2);
      for (i = 0; i < 3; i++) tq[i] = q[i] + 0.5 * dt * k2[i];
      d3(tq, b1, k3);
      for (i = 0; i < 3; i++) tq[i] = q[i] + dt * k3[i];
      d3(tq, b1, k4);
      for (i = 0; i < 3; i++) q[i] += dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
    // Lotka–Volterra's conserved quantity.
    function conservedV(x, y, r) { return EFF * ATT * x - MORT * Math.log(x) + ATT * y - r * Math.log(y); }
    // Prey nullcline: the predator number at which the prey neither grow nor shrink.
    function preyNull(x, r, K, h) { return r * (1 - x / K) * (1 + ATT * h * x) / ATT; }
    // Critical carrying capacity of the second model: above it the balance point is unstable (Hopf bifurcation).
    function hopfK(h) { return 1 / (ATT * h) + 2 * MORT / (ATT * (EFF - MORT * h)); }
    // Coexistence point and the eigenvalues of the Jacobian there. out: x, y, re, im, gap, tr, det
    // (im > 0: a pair re ± i·im; im = 0: two real roots re ± gap).
    function fixed2(r, K, h, out) {
      var xs = MORT / (ATT * (EFF - MORT * h)), ys = preyNull(xs, r, K, h), s = 1 + ATT * h * xs;
      var j11 = r * (1 - 2 * xs / K) - ATT * ys / (s * s), j12 = -ATT * xs / s, j21 = EFF * ATT * ys / (s * s);
      var tr = j11, det = -j12 * j21, disc = tr * tr - 4 * det;
      out.x = xs; out.y = ys; out.tr = tr; out.det = det;
      out.re = tr / 2;
      out.im = disc < 0 ? Math.sqrt(-disc) / 2 : 0;
      out.gap = disc < 0 ? 0 : Math.sqrt(disc) / 2;
      return out;
    }
    // Coexistence point of the food chain (it exists for the published parameters across the b1 slider).
    function fixed3(b1, out) {
      var ys = HP.d2 / (HP.a2 - HP.b2 * HP.d2);
      // 1 − x = a1·y/(1 + b1·x): the larger root of b1·x² + (1 − b1)·x + a1·y − 1 = 0
      var B = 1 - b1, Cc = HP.a1 * ys - 1, disc = B * B - 4 * b1 * Cc;
      var xs = disc >= 0 ? (-B + Math.sqrt(disc)) / (2 * b1) : NaN;
      var zs = (HP.a1 * xs / (1 + b1 * xs) - HP.d1) * (1 + HP.b2 * ys) / HP.a2;
      out.x = xs; out.y = ys; out.z = zs;
      return out;
    }
    // Is the food chain's coexistence point stable? Routh–Hurwitz on the Jacobian's characteristic polynomial
    // λ³ + c2·λ² + c1·λ + c0: stable when c2 > 0, c0 > 0 and c2·c1 > c0.
    function stable3(b1) {
      var f = fixed3(b1, {}), x = f.x, y = f.y, z = f.z;
      if (!(x > 0 && y > 0 && z > 0)) return false;
      var s1 = 1 + b1 * x, s2 = 1 + HP.b2 * y;
      var f1 = HP.a1 * x / s1, f1p = HP.a1 / (s1 * s1), f2 = HP.a2 * y / s2, f2p = HP.a2 / (s2 * s2);
      var a = 1 - 2 * x - f1p * y, b = -f1, c = f1p * y, d = f1 - f2p * z - HP.d1, e = -f2, g = f2p * z;   // J = [[a, b, 0], [c, d, e], [0, g, 0]]
      var c2 = -(a + d), c1 = a * d - b * c - e * g, c0 = a * e * g;      // −trace, sum of 2×2 minors, −det (det = −a·e·g)
      return c2 > 0 && c0 > 0 && c2 * c1 > c0;
    }
    // Largest Lyapunov exponent from two nearby runs (Benettin's method). pair = { a, b: Float64Array(3), sum, T, skip }.
    // Advances both by `time`, measuring the gap and resetting it to D0 once every time unit. λ = sum / T.
    var D0 = 1e-8;
    function lyapSeed(pair, q) {
      for (var i = 0; i < 3; i++) { pair.a[i] = q[i]; pair.b[i] = q[i]; }
      pair.b[0] += D0;
      pair.sum = 0; pair.T = 0; pair.skip = 0;
    }
    function lyapAdvance(pair, b1, time, dt, onStep) {
      var n = Math.max(1, Math.round(time / dt)), per = Math.max(1, Math.round(1 / dt));
      for (var k = 0; k < n; k++) {
        rk3(pair.a, b1, dt);
        rk3(pair.b, b1, dt);
        if (onStep) onStep(pair.a, dt);
        if (++pair.skip >= per) {
          pair.skip = 0;
          var e0 = pair.b[0] - pair.a[0], e1 = pair.b[1] - pair.a[1], e2 = pair.b[2] - pair.a[2];
          var d = Math.sqrt(e0 * e0 + e1 * e1 + e2 * e2);
          if (d > 0 && isFinite(d)) {
            pair.sum += Math.log(d / D0);
            pair.T += per * dt;
            var f = D0 / d;
            pair.b[0] = pair.a[0] + e0 * f; pair.b[1] = pair.a[1] + e1 * f; pair.b[2] = pair.a[2] + e2 * f;
          } else {
            pair.b[0] = pair.a[0] + D0; pair.b[1] = pair.a[1]; pair.b[2] = pair.a[2];
          }
        }
      }
    }
    // Individual animals: births and deaths as chance events with the same rates as the smooth equations
    // (Gillespie's exact method). n = [prey, predators, top predators] as whole numbers. Runs for `time`
    // or until maxEvents events; returns the time really covered.
    function events2(n, r, K, h, time, rnd, maxEvents, cap) {
      var t = 0, ev = 0;
      while (ev < maxEvents) {
        var X = n[0], Y = n[1];
        var birth = X < cap ? r * X : 0, crowd = isFinite(K) ? r * X * X / K : 0;
        var eat = ATT * X * Y / (1 + ATT * h * X), die = MORT * Y;
        var tot = birth + crowd + eat + die;
        if (!(tot > 0)) return time;
        t += -Math.log(1 - rnd()) / tot;
        if (t > time) return time;
        var u = rnd() * tot;
        if (u < birth) n[0]++;
        else if (u < birth + crowd) n[0]--;
        else if (u < birth + crowd + eat) { n[0]--; if (rnd() < EFF) n[1]++; }
        else n[1]--;
        ev++;
      }
      return t;
    }
    function events3(n, b1, time, rnd, maxEvents) {
      var t = 0, ev = 0;
      while (ev < maxEvents) {
        var X = n[0], Y = n[1], Z = n[2], x = X / OMEGA, y = Y / OMEGA, z = Z / OMEGA_Z;
        var birth = X, crowd = X * x;
        var eat1 = HP.a1 * x / (1 + b1 * x) * Y;        // a prey is eaten and a predator is born
        var eat2 = HP.a2 * Y / (1 + HP.b2 * y) * z;     // a predator is eaten; a top predator is born now and then
        var die1 = HP.d1 * Y, die2 = HP.d2 * Z;
        var tot = birth + crowd + eat1 + eat2 + die1 + die2;
        if (!(tot > 0)) return time;
        t += -Math.log(1 - rnd()) / tot;
        if (t > time) return time;
        var u = rnd() * tot;
        if ((u -= birth) < 0) n[0]++;
        else if ((u -= crowd) < 0) n[0]--;
        else if ((u -= eat1) < 0) { n[0]--; n[1]++; }
        else if ((u -= eat2) < 0) { n[1]--; if (rnd() < OMEGA_Z / OMEGA) n[2]++; }
        else if ((u -= die1) < 0) n[1]--;
        else n[2]--;
        ev++;
      }
      return t;
    }
    // ── end core:eco ──

    var YSTAR = HP.d2 / (HP.a2 - HP.b2 * HP.d2);      // the predator level at which the top predator neither grows nor shrinks
    var q = new Float64Array(3), cnt = new Int32Array(3), dq = new Float64Array(3);
    var pair = { a: new Float64Array(3), b: new Float64Array(3), sum: 0, T: 0, skip: 0 };
    var trX = new Float32Array(TRN), trY = new Float32Array(TRN), trZ = new Float32Array(TRN);
    var gX = new Float32Array(GN), gY = new Float32Array(GN), gZ = new Float32Array(GN);
    var zT = new Float32Array(ZN), zV = new Float32Array(ZN), zRel = new Float32Array(ZN);
    var liveMax = new Float32Array(LM), scMax = new Float32Array(SM);
    var nx = new Float32Array(NC), ny = new Float32Array(NC), dRows = [];
    var fp2 = { x: 1, y: 1, re: 0, im: 0, gap: 0, tr: 0, det: 0 }, fp3 = { x: 0.8, y: 0.125, z: 10 };
    var s = { model: '', r: 1, K: 150, b1: 3, noise: false, kick: 0, t: 0, T: 0, x: 1, y: 1, z: 1, ext: '', extT: 0,
      V0: 0, dV: 0, period: NaN, lastPeak: -1, prevD: 0, prevY: 0, armed: false, runMin: Infinity, runMax: 0, cycMin: NaN, cycMax: NaN, low: Infinity,
      trN: 0, trSkip: 0, zN: 0, zSkip: 0, lmN: 0, smN: 0, gN: 0, gH: 0, scT: 0, scReady: false, scPrevY: 0, scSkip: 0, zlo: Infinity, zhi: -Infinity,
      zr0: 7, zr1: 11, xr: 100, yr: 100, st3: false, food: 1, lab: 0, kicks: 0,     // kicks: halvings since this run started
      lbSum: 0, lbT: 0, lamLast: 0, runSum: 0, runT: 0, runN: 0,         // Lyapunov blocks: start of the open block, the current streak
      qY0: NaN, qMax: 0, qMin: 0, qFell: false, qBoom: false, q1: false, q2: false };  // quest: the hunters after a halving; what has been seen
    var built = false;
    var prey, pred, top, grassMat, ghost, trail, head, fpDot, lblPop, lblNote, lblBox, lblAx, lblAy, lblAz;
    var herd = [];                                        // per species: home, phases and speeds of each animal
    var m4 = new THREE.Matrix4(), v3 = new THREE.Vector3();
    var lush = new THREE.Color(GRASS), dry = new THREE.Color(DRY);

    var controls = [
      { key: 'model', label: 'Model', lvl: 1, type: 'select', value: 'lv', options: [
        { value: 'lv', label: 'Lotka–Volterra (slider r)' },
        { value: 'rm', label: 'With limits, Rosenzweig–MacArthur (sliders r and K)' },
        { value: 'hp', label: 'Three-level food chain, Hastings–Powell (slider b₁)' }] },
      { key: 'r', label: 'Prey growth rate r', plain: 'How fast the prey breed', lvl: 2, when: { model: ['lv', 'rm'] }, min: 0.3, max: 2, step: 0.05, value: 1, unit: 'per time unit' },
      { key: 'K', label: 'With limits: carrying capacity K', plain: 'How many prey the land can feed', lvl: 1, when: { model: 'rm' }, min: 80, max: 500, hardMax: 1000, step: 10, value: 150, unit: 'prey' },
      { key: 'b1', label: 'Food chain: half-saturation b₁', plain: 'How soon the hunters are full', lvl: 2, when: { model: 'hp' }, min: 2, max: 6.2, step: 0.1, value: 3, unit: '' },
      { key: 'noise', label: 'Count individual animals (adds chance)', lvl: 1, type: 'toggle', value: false },
      { key: 'kick', label: 'Halve the prey', lvl: 1, type: 'button' }
    ];
    function modelOf(p) { return p.model === 'rm' || p.model === 'hp' ? p.model : 'lv'; }
    function isHP() { return s.model === 'hp'; }
    function Kof() { return s.model === 'rm' ? s.K : Infinity; }
    function hOf() { return s.model === 'rm' ? HANDLE : 0; }
    function readPars(p) {
      s.r = clamp(num(p.r, 1), 0.3, 2);
      s.K = clamp(num(p.K, 150), 80, 1000);               // the slider stops at 500; a typed value may go to 1000
      s.b1 = clamp(num(p.b1, 3), 2, 6.2);
    }
    function few(v) { return v >= 100 ? fmt(v, 0) : v >= 10 ? fmt(v, 1) : sci(v, 1); }

    // Reads the current numbers out of the logs or the head counts.
    function measure() {
      if (s.noise) {
        if (isHP()) { s.x = cnt[0] / OMEGA; s.y = cnt[1] / OMEGA; s.z = cnt[2] / OMEGA_Z; }
        else { s.x = cnt[0]; s.y = cnt[1]; s.z = 0; }
      } else {
        s.x = Math.exp(q[0]); s.y = Math.exp(q[1]); s.z = isHP() ? Math.exp(q[2]) : 0;
      }
      if (s.x < s.low) s.low = s.x;
    }
    function rebase() {                   // a kick or a new setting: timing and the conserved quantity start again
      s.lastPeak = -1; s.period = NaN; s.prevD = 0; s.armed = false;
      s.runMin = Infinity; s.runMax = 0; s.cycMin = NaN; s.cycMax = NaN;
      s.prevY = s.y;
      s.V0 = s.x > 0 && s.y > 0 ? conservedV(s.x, s.y, s.r) : NaN;
      s.dV = 0;
    }
    function tune() {                     // the balance point for the current sliders
      if (isHP()) { fixed3(s.b1, fp3); s.st3 = stable3(s.b1); }
      else fixed2(s.r, Kof(), hOf(), fp2);
    }
    function toCounts() {
      if (isHP()) { cnt[0] = Math.round(s.x * OMEGA); cnt[1] = Math.round(s.y * OMEGA); cnt[2] = Math.round(s.z * OMEGA_Z); }
      else { cnt[0] = Math.round(s.x); cnt[1] = Math.round(s.y); cnt[2] = 0; }
    }
    function seedScout() {
      var from = s.x > 0 && s.y > 0 && s.z > 0 ? [Math.log(s.x), Math.log(s.y), Math.log(s.z)] : [Math.log(fp3.x * 0.95), Math.log(fp3.y * 1.3), Math.log(fp3.z)];
      lyapSeed(pair, from);
      s.scT = 0; s.scReady = false; s.scPrevY = Math.exp(from[1]); s.scSkip = 0;
      s.gN = 0; s.gH = 0; s.smN = 0; s.zlo = Infinity; s.zhi = -Infinity;
      s.lbSum = 0; s.lbT = 0; s.lamLast = 0; s.runSum = 0; s.runT = 0; s.runN = 0;
    }
    function lamClass(lam) { return lam > 0.001 ? 2 : lam > -0.001 ? 1 : 0; }     // chaos, a regular cycle, a steady state
    // Closes a block of the scout run when it is full and adds it to the streak, or starts a new streak with it.
    function scoutBlock() {
      if (!s.scReady || pair.T - s.lbT < LBLOCK) return;
      var lam = (pair.sum - s.lbSum) / (pair.T - s.lbT);
      if (!(s.runN > 0 && (lamClass(lam) === lamClass(s.lamLast) || Math.abs(lam - s.lamLast) < LTOL))) {
        // The verdict has changed (a spell of chaos has ended, say): the grey attractor and the grey points of the
        // return map start afresh, so they show where the run goes now and not the transient.
        if (s.runN > 0) { s.gN = 0; s.gH = 0; s.smN = 0; s.zlo = Infinity; s.zhi = -Infinity; }
        s.runSum = 0; s.runT = 0; s.runN = 0;
      }
      s.runSum += pair.sum - s.lbSum; s.runT += pair.T - s.lbT; s.runN++;
      s.lamLast = lam; s.lbSum = pair.sum; s.lbT = pair.T;
    }
    // A fresh start of the chosen model.
    function startModel() {
      var i;
      tune();
      if (isHP()) {
        q[0] = Math.log(0.75); q[1] = Math.log(0.16); q[2] = Math.log(fp3.z);
        for (i = 0; i < 4000; i++) rk3(q, s.b1, HSTEP3);           // 400 time units ahead, so the first swings are not the start's doing
      } else {
        q[0] = Math.log(fp2.x * 1.6); q[1] = Math.log(fp2.y * 0.7); q[2] = 0;
      }
      s.T = 0; s.ext = ''; s.low = Infinity; s.kicks = 0;
      s.trN = 0; s.trSkip = 0; s.zN = 0; s.zSkip = 0; s.lmN = 0;
      var keep = s.noise;
      s.noise = false; measure(); s.noise = keep;
      if (s.noise) { toCounts(); measure(); }
      rebase();
      if (isHP()) {
        seedScout();
        s.zr0 = s.z - 1.5; s.zr1 = s.z + 1.5;
      } else {
        s.xr = fp2.x * 2.2; s.yr = fp2.y * 2.2;
      }
    }
    function kick() {
      if (s.noise) cnt[0] = Math.floor(cnt[0] / 2);
      else if (q[0] > -20) q[0] -= Math.LN2;              // below a billionth of an animal there is nothing left to halve
      measure();
      rebase();
      s.kicks++;
      s.qY0 = s.y; s.qMax = s.y; s.qFell = false; s.qBoom = false;
    }
    // The quest. After a halving: the predators must fall by 15 % from their highest number, then climb 15 % off the bottom.
    // With limits, on a land that feeds 300 or more: the prey must boom to 2.5 times their balance number and then,
    // with no halving in between, crash below 0.3 times it.
    function questWatch() {
      if (s.qY0 === s.qY0 && !s.q1) {
        if (!s.qFell) { if (s.y > s.qMax) s.qMax = s.y; else if (s.y < 0.85 * s.qMax) { s.qFell = true; s.qMin = s.y; } }
        else if (s.y < s.qMin) s.qMin = s.y;
        else if (s.qMin > 0 && s.y > 1.15 * s.qMin) s.q1 = true;
      }
      if (s.model === 'rm' && s.K >= 300) {
        if (s.x > 2.5 * fp2.x) s.qBoom = true;
        else if (s.qBoom && s.x < 0.3 * fp2.x) s.q2 = true;
      } else s.qBoom = false;
    }
    function onPeak2(tPeak) {
      if (s.lastPeak >= 0) { s.period = tPeak - s.lastPeak; s.cycMin = s.runMin; s.cycMax = s.runMax; }
      s.lastPeak = tPeak; s.runMin = Infinity; s.runMax = 0;
    }
    function onPeak3(z) {
      if (s.lastPeak >= 0) s.period = s.T - s.lastPeak;
      s.lastPeak = s.T;
      if (s.lmN === LM) { liveMax.copyWithin(0, 1); s.lmN--; }
      liveMax[s.lmN++] = z;
    }
    function onScout(a, h) {
      s.scT += h;
      var y = Math.exp(a[1]);
      if (s.scT < BURN) { s.scPrevY = y; return; }
      if (!s.scReady) { s.scReady = true; pair.sum = 0; pair.T = 0; }
      var z = Math.exp(a[2]);
      if (z < s.zlo) s.zlo = z;
      if (z > s.zhi) s.zhi = z;
      if (s.scPrevY > YSTAR && y <= YSTAR) {            // a peak of z: keep the newest SM of them
        if (s.smN === SM) { scMax.copyWithin(0, 1); s.smN--; }
        scMax[s.smN++] = z;
      }
      s.scPrevY = y;
      if (++s.scSkip >= 10) {
        s.scSkip = 0;
        // the grey attractor is a ring of the newest GN points: the last 3,600 time units of the scout run
        gX[s.gH] = Math.exp(a[0]); gY[s.gH] = y; gZ[s.gH] = z;
        s.gH = (s.gH + 1) % GN;
        if (s.gN < GN) s.gN++;
      }
    }
    function advance(dt) {
      var hp = isHP(), span = dt * (hp ? TIME3 : TIME2), i, n, h;
      if (s.noise) {
        s.T += hp ? events3(cnt, s.b1, span, Math.random, 8000) : events2(cnt, s.r, Kof(), hOf(), span, Math.random, 8000, CAP);
        measure();
        if (!s.ext) {
          if (cnt[0] === 0) s.ext = 'prey'; else if (cnt[1] === 0) s.ext = 'predators'; else if (hp && cnt[2] === 0) s.ext = 'top predators';
          if (s.ext) s.extT = s.T;
        }
        if (!hp) {
          // timing by upward passes of the prey through their balance number, once they have dipped a tenth below it
          if (s.x < s.runMin) s.runMin = s.x;
          if (s.x > s.runMax) s.runMax = s.x;
          if (s.x < 0.9 * fp2.x) s.armed = true;
          else if (s.armed && s.x >= fp2.x) { s.armed = false; onPeak2(s.T); }
          if (s.x > 0 && s.y > 0) s.dV = conservedV(s.x, s.y, s.r) - s.V0;
        }
      } else {
        n = Math.max(1, Math.ceil(span / (hp ? HSTEP3 : HSTEP2))); h = span / n;
        for (i = 0; i < n; i++) {
          if (hp) {
            rk3(q, s.b1, h);
            s.T += h;
            var yNow = Math.exp(q[1]);
            if (s.prevY > YSTAR && yNow <= YSTAR) onPeak3(Math.exp(q[2]));     // dz/dt changes sign exactly here
            s.prevY = yNow;
          } else {
            rk2(q, s.r, Kof(), hOf(), h);
            s.T += h;
            d2(q, s.r, Kof(), hOf(), dq);
            var xNow = Math.exp(q[0]);
            if (xNow < s.runMin) s.runMin = xNow;
            if (xNow > s.runMax) s.runMax = xNow;
            if (s.prevD > 0 && dq[0] <= 0) onPeak2(s.T - h + h * s.prevD / (s.prevD - dq[0]));
            s.prevD = dq[0];
          }
        }
        measure();
        if (!hp) s.dV = conservedV(s.x, s.y, s.r) - s.V0;
      }
      // histories for the portrait and the graph
      if (++s.trSkip >= (hp ? 1 : 2)) {
        s.trSkip = 0;
        if (s.trN === TRN) { trX.copyWithin(0, 1); trY.copyWithin(0, 1); trZ.copyWithin(0, 1); s.trN--; }
        trX[s.trN] = s.x; trY[s.trN] = s.y; trZ[s.trN] = s.z; s.trN++;
      }
      if (hp && ++s.zSkip >= 3) {
        s.zSkip = 0;
        if (s.zN === ZN) { zT.copyWithin(0, 1); zV.copyWithin(0, 1); s.zN--; }
        zT[s.zN] = s.T; zV[s.zN] = s.z; s.zN++;
      }
    }

    // Where a state sits in the floating box.
    function place(x, y, z, out) {
      if (isHP()) {
        out.x = BX * (2 * clamp(x, 0, 1) - 1);
        out.z = BZ * (1 - 2 * clamp(y / 0.75, 0, 1));
        out.y = BY0 + (BY1 - BY0) * clamp((z - s.zr0) / (s.zr1 - s.zr0), 0, 1);
      } else {
        out.x = BX * (2 * clamp(x / s.xr, 0, 1) - 1);
        out.y = BY0 + (BY1 - BY0) * clamp(y / s.yr, 0, 1);
        out.z = 0;
      }
      return out;
    }
    function drawBox(dt) {
      var hp = isHP(), ease = dt > 0 ? Math.min(1, dt * 3) : 1, i, n = s.trN;
      if (hp) {
        var lo = s.z - 1.5, hi = s.z + 1.5;
        if (s.scReady && s.zhi > s.zlo) { var pad = 0.06 * (s.zhi - s.zlo) + 0.05; lo = Math.min(s.zlo, s.z) - pad; hi = Math.max(s.zhi, s.z) + pad; }
        else { lo = Math.min(lo, s.zr0); hi = Math.max(hi, s.zr1); }
        s.zr0 += (lo - s.zr0) * ease; s.zr1 += (hi - s.zr1) * ease;
        if (!(s.zr1 - s.zr0 > 0.2)) s.zr1 = s.zr0 + 0.2;
      } else {
        var mx = fp2.x * 1.5, my = fp2.y * 1.5;
        for (i = 0; i < n; i++) { if (trX[i] > mx) mx = trX[i]; if (trY[i] > my) my = trY[i]; }
        s.xr += (mx * 1.12 - s.xr) * ease; s.yr += (my * 1.12 - s.yr) * ease;
      }
      var pos = trail.geometry.attributes.position;
      for (i = 0; i < n; i++) { place(trX[i], trY[i], trZ[i], v3); pos.setXYZ(i, v3.x, v3.y, v3.z); }
      pos.needsUpdate = true;
      trail.geometry.setDrawRange(0, n);
      place(s.x, s.y, s.z, head.position);
      if (hp) place(fp3.x, fp3.y, fp3.z, fpDot.position); else place(fp2.x, fp2.y, 0, fpDot.position);
      ghost.visible = hp && s.gN > 0;
      if (ghost.visible) {
        var gp = ghost.geometry.attributes.position;
        for (i = 0; i < s.gN; i++) { place(gX[i], gY[i], gZ[i], v3); gp.setXYZ(i, v3.x, v3.y, v3.z); }
        gp.needsUpdate = true;
        ghost.geometry.setDrawRange(0, s.gN);
      }
    }
    // One species: the first `shown` animals wander about their homes.
    function wander(mesh, h, shown, k, speed) {
      var t = s.t * speed;
      shown = clamp(Math.round(shown), 0, h.n);
      mesh.count = shown;
      mesh.visible = shown > 0;
      for (var i = 0; i < shown; i++) {
        var a1 = h.w1[i] * t + h.p1[i], a2 = h.w2[i] * t + h.p2[i];
        var vx = h.w1[i] * Math.cos(a1), vz = -h.w2[i] * Math.sin(a2), v = Math.sqrt(vx * vx + vz * vz) || 1;
        var hop = Math.abs(Math.sin(3 * a1 + h.p2[i])) * 0.05 * k;
        mesh.setMatrixAt(i, poseY(m4, h.x[i] + h.amp * Math.sin(a1), Y_G + hop, h.z[i] + h.amp * Math.cos(a2), vx / v, -vz / v, k));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    function drawMeadow(dt) {
      var hp = isHP(), np, nq, nt, food;
      if (hp) {
        if (s.noise) { np = cnt[0] / 15; nq = cnt[1] / 15; nt = cnt[2] / 30; } else { np = 200 * s.x; nq = 200 * s.y; nt = s.z; }
        food = 1 - s.x;
      } else {
        np = s.x; nq = s.y; nt = 0;
        food = s.model === 'rm' ? 1 - s.x / s.K : 1;
      }
      wander(prey, herd[0], np, 1, 1);
      wander(pred, herd[1], nq, 1, 1.5);
      wander(top, herd[2], nt, 1, 1.2);
      s.food += (clamp(food, 0, 1) - s.food) * (dt > 0 ? Math.min(1, dt * 4) : 1);
      grassMat.color.copy(dry).lerp(lush, s.food);
    }
    function labels(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return;
      s.lab = 0.12;
      var hp = isHP();
      if (hp && !s.noise) setText(lblPop, 'Prey ' + fmt(s.x, 2) + ' · predators ' + fmt(s.y, 2) + ' · top ' + fmt(s.z, 2));
      else if (hp) setText(lblPop, 'Prey ' + cnt[0] + ' · predators ' + cnt[1] + ' · top ' + cnt[2]);
      else setText(lblPop, 'Prey ' + (s.noise ? cnt[0] : few(s.x)) + ' · predators ' + (s.noise ? cnt[1] : few(s.y)));
      var msg = '';
      if (s.ext) msg = 'The ' + s.ext + ' have died out';
      else if (hp && s.noise) msg = 'One shape = 15 animals (top predator: 30)';
      else if (hp) msg = 'One shape = 1/200 unit (top predator: 1 unit)';
      else if (s.noise) msg = 'Every birth and death is a roll of the dice';
      else if (s.x < 0.5) msg = 'Less than one prey animal left, on paper';
      setText(lblNote, msg);
    }
    // Labels and visibility that depend on the model only.
    function dress() {
      var hp = isHP();
      setText(lblBox, s.model === 'lv' ? 'Lotka–Volterra: one closed loop per start'
        : s.model === 'rm' ? 'With limits: the cycle dies away or grows'
        : 'Three levels: the path need not repeat');
      setText(lblAx, 'prey →');
      setText(lblAy, hp ? 'top predator ↑' : 'predators ↑');
      setText(lblAz, hp ? 'predators: near to far' : '');
      lblAz.visible = hp;
    }
    function reset(p) {
      if (!built) return;
      s.model = modelOf(p);
      readPars(p);
      s.noise = !!p.noise;
      s.kick = p.kick | 0;
      s.t = 0; s.food = 1;
      startModel();
      dress();
      drawBox(0); drawMeadow(0); labels(0);
    }
    function lamText() {
      if (!s.scReady || !(pair.T > 0)) return 'measuring…';
      var lam = s.runN > 0 ? s.runSum / s.runT : pair.sum / pair.T, sgn = (lam > 0 ? '+' : '') + fmt(lam, 4);
      if (s.runN < 1) return 'measuring… (' + sgn + ' per time unit so far)';
      if (s.runN < 2) return 'still settling (' + sgn + ' per time unit over the last stretch)';
      var tail = s.noise ? ' (smooth model)' : '', k = lamClass(lam);
      if (k === 2 && s.runN < LCONF) return sgn + ' per time unit: chaos so far, still settling (a spell of chaos can end in a regular cycle)' + tail;
      if (k === 2) return sgn + ' per time unit: chaos. Nearby runs part e-fold every ' + fmt(1 / lam, 0) + ' time units' + tail;
      if (k === 1) return sgn + ' per time unit: a regular cycle' + tail;
      return sgn + ' per time unit: it settles to a steady state' + tail;
    }
    function extText() {
      if (s.ext) return 'the ' + s.ext + ' died out at t = ' + fmt(s.extT, 0);
      if (s.noise) return 'not yet (t = ' + fmt(s.T, 0) + ')';
      return 'no: the smooth equations never reach zero (lowest prey so far ' + (isHP() ? sci(s.low, 1) : few(s.low)) + ')';
    }

    // The prey's last full swing, peak to trough, once one halving (and only one) has been made in this run of the
    // smooth Lotka–Volterra model; null until two peaks have passed since the halving.
    function halvedSwing() { return s.model === 'lv' && !s.noise && s.kicks === 1 && s.cycMin === s.cycMin ? s.cycMax - s.cycMin : null; }

    PW.addStation({
      n: 49,
      title: 'Ecosystems',
      tagline: 'Why populations cycle',
      hook: 'Hunters eat the hunted. Why do their numbers keep rising and falling?',
      readoutCore: 2,
      quest: [
        { ask: 'Press Halve the prey, then watch what happens to the hunters.',
          done: function () { return s.q1; },
          win: 'Fewer prey, so the hunters starved. Fewer hunters, so the prey came back. That chase is the cycle.' },
        { ask: 'Now choose With limits and let the land feed as many prey as it can.',
          done: function () { return s.q2; },
          win: 'More food made the swings wilder, not safer: the prey boom, get eaten down and nearly vanish.' }
      ],
      bet: {
        options: ['Good and bad weather', 'Hunters chase, then starve', 'Pure luck each year'],
        right: 1,
        miss: 'Many blame weather or luck. Here nothing outside changes: hunters eat the prey down, then starve, and the prey bounce back.',
        after: 1
      },
      notYet: 'Real food webs link thousands of kinds, yet many are steadier than this pair. Why that is still puzzles ecologists.',
      tasks: [
        // A halving moves a Lotka–Volterra run to another loop for good; which loop depends on when it comes. The
        // default run (r = 1) takes the prey from 17.3 to 77.1. Halved at their peak (77 → 38.5, with the predators at
        // their balance number) the run lands beside the balance point of 40 prey; halved in the trough the loop grows
        // to a swing of 102. r moves the peak: near r = 1.2 it is 80, and half of that is the balance.
        // At r = 1 the best press gives 2.9 and the worst 102.
        // A score: the engine counts an attempt started by the button once the number has gone (the halving clears
        // it) and come back, two prey peaks later. One halving per run: with several, a run can be walked to the
        // balance point step by step and the timing no longer matters. Goal 25: at r = 1 the press must fall within
        // about 0.27 s of the prey's peak (frames 17 to 49 of the run, and again each cycle of 5.1 s); a press on the
        // run's first frame gives 46 at r = 1 and never less than 29.1 (r = 0.3). A slow loop (small r) is easier to
        // time but cannot get below 12. Best: every frame over 2.3 periods at each r from 0.3 to 2 in steps of 0.05
        // (about 30,000 runs of the same RK4 steps): 0.04 at r = 1.25, where the peak is 80 prey, twice the balance.
        // No prediction on this island: the period law 2π/√(r·m) is clean (measured 10.25 against 9.93 at r = 1), but r is
        // the only rate on a slider and only one round step fits it (0.5 to 2).
        { text: 'In Lotka–Volterra with r = 1 the prey swing between about 17 and 77. Halve the prey once, at a moment that leaves their next full swing narrower than 25 prey.',
          hint: 'A halving puts the run on another loop for good. Where on the loop does half the prey come closest to the balance number, 40? Prey growth rate r moves the loop too.',
          at: { model: 'lv', r: 1, noise: false },
          say: 'Halved near their peak, the prey land close to their balance number, 40, and the loop shrinks for good. Nothing in this model pulls a run back to its old loop.',
          score: { unit: 'prey', better: 'low', best: 0.04, goal: 25,
            value: halvedSwing,
            none: function () {
              return s.model !== 'lv' ? 'This one is for the Lotka–Volterra model: in the other two the swings change on their own.'
                : s.noise ? 'Chance moves the loop on its own. Switch off Count individual animals for this one.'
                : s.kicks > 1 ? 'Only one halving per run counts. Press Restart, then halve once.' : null;
            } } }
      ],
      // The balance point row reads 66.7 prey and 46.3 predators at K = 150 (eigenvalues −0.111 ± 0.348i: the swings
      // die away) and 66.7 prey and 69.4 predators at K = 400 (unstable: K is above 233). h = 0.5, so a predator eats
      // at most 1/h = 2 prey per time unit (Theory).
      why: { q: 'With limits, the swings die away when the land can feed 150 prey and grow when it can feed 400. Why does richer land make the pair less steady?',
        options: ['More food means more prey, and bigger herds swing more', 'Prey far below their limit boom faster than full hunters can eat', 'Hunters breed late, so they always overshoot the prey'],
        answer: 1,
        because: [
          'It is not more prey: the balance stays at 66.7 prey however rich the land. The extra food ends up as hunters, 69.4 where there were 46.3.',
          'Yes. At 66.7 of a possible 400 the prey hardly feel their limit, and a hunter eats 2 prey per time unit at most. A small boom runs away.',
          'Only half the reason. The hunters lag just as much on the poorer land, and there the swings die away. A lag needs an unchecked boom to feed on.'
        ] },
      level: 'Upper-division',
      law: 'x′ = rx − axy,  y′ = eaxy − my',
      text: 'Predators eat prey, the prey run short, the predators starve, the prey recover. Pick a model and watch the meadow and the floating phase portrait. With limits on food the cycle dies away or grows. With three levels it turns chaotic. Count single animals, and a deep dip can end in extinction.',
      controls: controls,
      build: function (g) {
        var i, k, n0 = g.children.length;
        grassMat = meadow(g, 260, 49);
        var field = g.children[n0];            // the meadow's floor disc, the first thing meadow() adds
        var rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3, 0), PW.mat(C.slate, { rough: 0.9, emissive: 0.1 }), 6);
        for (i = 0; i < 6; i++) {
          var ra = 0.6 + i * 1.05, rk = 0.7 + 0.8 * rand(i, 5);
          rocks.setMatrixAt(i, poseY(m4, 5.35 * Math.cos(ra), 0.12 + 0.18 * rk, -5.35 * Math.abs(Math.sin(ra)) * (i % 2 ? 1 : 0.9), Math.cos(i), Math.sin(i), rk));
        }
        rocks.frustumCulled = false;
        g.add(rocks);

        // Three kinds of animal, each one welded shape facing +X.
        var ear = new THREE.ConeGeometry(0.014, 0.1, 3), tail = new THREE.ConeGeometry(0.04, 0.2, 4);
        var preyGeo = weld([
          [new THREE.SphereGeometry(0.07, 6, 4), 0, 0.07, 0, 1.3, 0.9, 1],
          [new THREE.SphereGeometry(0.042, 5, 4), 0.09, 0.13, 0],
          [ear, 0.085, 0.21, 0.02], [ear, 0.085, 0.21, -0.02]
        ]);
        var predGeo = weld([
          [new THREE.SphereGeometry(0.1, 6, 4), 0, 0.12, 0, 1.6, 0.85, 0.9],
          [new THREE.SphereGeometry(0.065, 5, 4), 0.19, 0.2, 0],
          [ear, 0.19, 0.29, 0.035, 1.6, 0.7, 1.6], [ear, 0.19, 0.29, -0.035, 1.6, 0.7, 1.6],
          [tail, -0.2, 0.2, 0]
        ]);
        var topGeo = weld([
          [new THREE.SphereGeometry(0.16, 7, 5), 0, 0.2, 0, 1.7, 0.9, 0.9],
          [new THREE.SphereGeometry(0.1, 6, 4), 0.31, 0.34, 0],
          [ear, 0.31, 0.47, 0.05, 2.4, 1, 2.4], [ear, 0.31, 0.47, -0.05, 2.4, 1, 2.4],
          [tail, -0.33, 0.3, 0, 1.5, 1.5, 1.5]
        ]);
        prey = new THREE.InstancedMesh(preyGeo, PW.mat(C.paper, { rough: 0.7, emissive: 0.12 }), PREY_MAX);
        pred = new THREE.InstancedMesh(predGeo, PW.mat(C.coral, { rough: 0.6, emissive: 0.2 }), PRED_MAX);
        top = new THREE.InstancedMesh(topGeo, PW.mat(C.violet, { rough: 0.6, emissive: 0.3 }), TOP_MAX);
        [[prey, PREY_MAX, 0.3, 5.2], [pred, PRED_MAX, 0.45, 5.0], [top, TOP_MAX, 0.6, 4.6]].forEach(function (e, sp) {
          var n = e[1], h = { n: n, amp: e[2], x: new Float32Array(n), z: new Float32Array(n), w1: new Float32Array(n), w2: new Float32Array(n), p1: new Float32Array(n), p2: new Float32Array(n) };
          for (k = 0; k < n; k++) {
            var rr = e[3] * Math.sqrt(rand(k, 11 + sp)), a = rand(k, 21 + sp) * TAU;
            h.x[k] = rr * Math.cos(a); h.z[k] = rr * Math.sin(a);
            h.w1[k] = 0.5 + 0.7 * rand(k, 31 + sp); h.w2[k] = 0.5 + 0.7 * rand(k, 41 + sp);
            h.p1[k] = rand(k, 51 + sp) * TAU; h.p2[k] = rand(k, 61 + sp) * TAU;
          }
          herd.push(h);
          e[0].frustumCulled = false;
          g.add(e[0]);
        });

        // The floating box: prey to the right, predators up (or, in the food chain, away) and the top predator up.
        var E = [], xs = [-BX, BX], ys = [BY0, BY1], zs = [-BZ, BZ], a2, b2;
        for (a2 = 0; a2 < 2; a2++) for (b2 = 0; b2 < 2; b2++) {
          E.push(xs[0], ys[a2], zs[b2], xs[1], ys[a2], zs[b2]);
          E.push(xs[a2], ys[0], zs[b2], xs[a2], ys[1], zs[b2]);
          E.push(xs[a2], ys[b2], zs[0], xs[a2], ys[b2], zs[1]);
        }
        var fg = new THREE.BufferGeometry();
        fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(E), 3));
        g.add(new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.4 })));

        var gg = new THREE.BufferGeometry();
        var gAttr = new THREE.BufferAttribute(new Float32Array(GN * 3), 3);
        gAttr.setUsage(THREE.DynamicDrawUsage);
        gg.setAttribute('position', gAttr);
        gg.setDrawRange(0, 0);
        ghost = new THREE.Points(gg, new THREE.PointsMaterial({ color: C.violet, size: 0.06, transparent: true, opacity: 0.6, depthWrite: false }));
        ghost.frustumCulled = false;
        g.add(ghost);

        var tg = new THREE.BufferGeometry();
        var tAttr = new THREE.BufferAttribute(new Float32Array(TRN * 3), 3);
        tAttr.setUsage(THREE.DynamicDrawUsage);
        tg.setAttribute('position', tAttr);
        tg.setDrawRange(0, 0);
        trail = new THREE.Line(tg, new THREE.LineBasicMaterial({ color: C.sky }));
        trail.frustumCulled = false;
        g.add(trail);
        head = at(g, new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), PW.mat(C.white, { emissive: 0.9 })), 0, BY0, 0);
        fpDot = at(g, new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), PW.mat(C.amber, { emissive: 0.8 })), 0, BY0, 0);
        // Voyage: the animals are instanced, so the meadow floor, the head of the trace and the balance point travel on.
        this.anchors = { meadow: field, head: head, balance: fpDot };
        // Hands on the scene: a tap on the prey grazing at the front of the meadow halves them.
        this.handles = [ { key: 'kick', at: function () { return [1.2, 0.15, -1.6]; } } ];

        lblBox = text(g, '', 0, BY1 + 0.42, 0, 0.25);
        lblAx = text(g, 'prey →', BX - 0.5, BY0 - 0.25, BZ, 0.22, css(C.paper));
        lblAy = text(g, 'predators ↑', -BX - 0.1, BY1 - 0.2, BZ, 0.22, css(C.coral));
        lblAz = text(g, '', -BX + 0.4, BY0 - 0.25, BZ, 0.2, css(C.coral));
        lblPop = text(g, '', 0, 0.6, 4.6, 0.24);
        lblNote = text(g, '', 0, 0.98, 4.6, 0.2, css(C.amber));

        built = true;
        var p = defaults(controls);
        reset(p);
        for (i = 0; i < 420; i++) advance(1 / 60);                 // still frame: one loop and a bit already drawn
        s.t = 7;
        drawBox(0); drawMeadow(0); labels(0);
      },
      reset: function (p) {                  // the engine's reset also forgets the quest; a change of model does not
        s.qY0 = NaN; s.q1 = false; s.q2 = false; s.qBoom = false;
        reset(p);
      },
      update: function (dt, p) {
        if (!built) return;
        var model = modelOf(p), noise = !!p.noise, hp;
        if (model !== s.model) {
          var tKeep = s.t;
          reset(p);
          s.t = tKeep;                       // the animals carry on from where they stand
        } else {
          var r0 = s.r, K0 = s.K, b0 = s.b1;
          readPars(p);
          hp = isHP();
          if (!hp && (s.r !== r0 || (s.model === 'rm' && s.K !== K0))) { tune(); rebase(); }
          if (hp && s.b1 !== b0) {
            // The top predator's level shifts with b₁. Carry the run across in proportion to the balance value,
            // or it would spend minutes far from the new attractor.
            var zOld = fp3.z;
            tune();
            if (s.noise) cnt[2] = Math.round(cnt[2] * fp3.z / zOld); else q[2] += Math.log(fp3.z / zOld);
            measure(); rebase();
            s.lmN = 0; s.trN = 0; s.zN = 0;
            seedScout();
          }
          if (noise !== s.noise) {
            if (noise) { s.noise = true; toCounts(); measure(); s.ext = ''; rebase(); }
            else if (cnt[0] > 0 && cnt[1] > 0 && (!hp || cnt[2] > 0)) {
              q[0] = Math.log(s.x); q[1] = Math.log(s.y); q[2] = hp ? Math.log(s.z) : 0;
              s.noise = false; s.ext = ''; s.low = Infinity; measure(); rebase();
            } else { s.noise = false; startModel(); }             // nothing left to carry over: begin again
          }
          if ((p.kick | 0) !== s.kick) { s.kick = p.kick | 0; kick(); }
        }
        if (dt > 0) {
          s.t += dt;
          advance(dt);
          questWatch();
          if (isHP()) { lyapAdvance(pair, s.b1, SCOUT, HSTEP3, onScout); scoutBlock(); }
        }
        drawBox(dt > 0 ? dt : 0);
        drawMeadow(dt > 0 ? dt : 0);
        labels(dt > 0 ? dt : 0);
      },
      readout: function () {
        var rows = [], per, fpt, fourth;
        if (isHP()) {
          rows.push(['Populations, scaled units', 'prey ' + fmt(s.x, 3) + ', predators ' + fmt(s.y, 3) + ', top predators ' + fmt(s.z, 2) +
            (s.noise ? ' (' + cnt[0] + ', ' + cnt[1] + ' and ' + cnt[2] + ' animals)' : '')]);
          per = s.noise ? 'not timed while chance is on' : s.period === s.period ? fmt(s.period, 1) + ' time units' : s.st3 ? 'no peaks: steady' : 'measuring…';
          rows.push(['Time between peaks of the top predator', per]);
          rows.push(['Balance point', '(' + fmt(fp3.x, 3) + ', ' + fmt(fp3.y, 3) + ', ' + fmt(fp3.z, 2) + '): ' +
            (s.st3 ? 'stable, the chain settles there' : 'unstable')]);
          rows.push(['Largest Lyapunov exponent', lamText()]);
        } else {
          var lv = s.model === 'lv', small = lv ? TAU / Math.sqrt(s.r * MORT) : fp2.im > 0 ? TAU / fp2.im : NaN;
          rows.push(['Populations', 'prey ' + (s.noise ? cnt[0] : few(s.x)) + ', predators ' + (s.noise ? cnt[1] : few(s.y)) + ' at t = ' + fmt(s.T, 1)]);
          per = (s.period === s.period ? 'measured ' + fmt(s.period, 2) : 'measuring…') + '; ' +
            (lv ? 'small cycles, 2π/√(r·m): ' + fmt(small, 2) : small === small ? 'small swings, 2π/ω: ' + fmt(small, 2) : 'no swing near the balance point') + ' time units';
          rows.push(['Period', per]);
          fpt = 'prey ' + fmt(fp2.x, 1) + ', predators ' + fmt(fp2.y, 1) + ': ';
          if (lv) fpt += 'neutral (eigenvalues ±' + fmt(fp2.im, 3) + 'i), so each cycle keeps its size';
          else {
            var eig = fp2.im > 0 ? (fp2.re > 0 ? '+' : '') + fmt(fp2.re, 3) + ' ± ' + fmt(fp2.im, 3) + 'i' : fmt(fp2.re + fp2.gap, 3) + ' and ' + fmt(fp2.re - fp2.gap, 3);
            var Kc = hopfK(HANDLE);
            fpt += (fp2.re < 0 ? 'stable' : fp2.re > 0 ? 'unstable' : 'on the edge') + ' (eigenvalues ' + eig + '); cycles ' +
              (s.K > Kc ? 'grow, K is above ' : 'start above K = ') + fmt(Kc, 0);
          }
          rows.push(['Balance point', fpt]);
          if (lv) {
            fourth = ['Conserved quantity V', s.V0 === s.V0 ? fmt(s.V0 + s.dV, 3) + (s.noise ? '; chance has moved it by ' + fmt(s.dV, 3)
              : '; drift ' + sci(Math.abs(s.dV), 1) + ' since the last change') : 'not defined once a species is gone'];
          } else {
            fourth = ['Prey over the last swing', s.cycMin === s.cycMin ? 'from ' + few(s.cycMin) + ' to ' + few(s.cycMax) : 'measuring…'];
          }
          rows.push(fourth);
        }
        rows.splice(1, 0, ['Extinct?', extText()]);
        return rows;
      },
      data: function () {
        if (isHP()) return { title: 'Top predator against time', cols: ['time (time units)', 'top predator z (scaled units)'], rows: fillRows(dRows, s.zN, [zT, zV]) };
        return { title: 'Phase portrait', cols: ['prey (animals)', 'predators (animals)'], rows: fillRows(dRows, s.trN, [trX, trY]) };
      },
      panel: {
        title: 'Phase portrait, or the food chain\'s return map',
        draw: function (ctx, w, h) {
          var i, n, ax;
          if (!isHP()) {
            n = s.trN;
            var mx = fp2.x * 1.6, my = fp2.y * 1.6, hT = hOf(), Kv = Kof();
            for (i = 0; i < n; i++) { if (trX[i] > mx) mx = trX[i]; if (trY[i] > my) my = trY[i]; }
            if (s.model === 'rm') {
              mx = Math.max(mx, s.K);
              my = Math.max(my, preyNull(clamp((s.K - 1 / (ATT * hT)) / 2, 0, s.K), s.r, s.K, hT));
            }
            var xmax = niceCeil(mx * 1.05), ymax = niceCeil(my * 1.05);
            ax = PW.axes(ctx, w, h, { xmin: 0, xmax: xmax, ymin: 0, ymax: ymax, xLabel: 'prey', yLabel: 'predators', xTicks: 4, yTicks: 4 });
            for (i = 0; i < NC; i++) { nx[i] = xmax * i / (NC - 1); ny[i] = preyNull(nx[i], s.r, Kv, hT); }
            // The prey's steady line dashed: its mint merges with the sky of the run under blue-yellow colour blindness.
            // Drawn here because PW.plotLine clears the dash before it strokes.
            ctx.save();
            ctx.beginPath(); ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0); ctx.clip();
            ctx.beginPath();
            var penN = false;
            for (i = 0; i < NC; i++) {
              var qx = ax.X(nx[i]), qy = ax.Y(ny[i]);
              if (!isFinite(qx) || !isFinite(qy)) { penN = false; continue; }
              qy = Math.max(-20000, Math.min(20000, qy));
              if (penN) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy);
              penN = true;
            }
            ctx.setLineDash([5, 3]); ctx.strokeStyle = css(C.mint); ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.restore();
            seg(ctx, ax.X(fp2.x), ax.y0, ax.X(fp2.x), ax.y1, css(C.coral), 1.5);
            if (n > 1) PW.plotLine(ctx, ax, trX.subarray(0, n), trY.subarray(0, n), css(C.sky), 1.4);
            dot(ctx, ax.X(fp2.x), ax.Y(fp2.y), 4, css(C.amber), !(fp2.re < 0));
            dot(ctx, clamp(ax.X(s.x), ax.x0, ax.x1), clamp(ax.Y(s.y), ax.y0, ax.y1), 3.2, css(C.white));
            legend(ctx, ax.x1 - 128, ax.y0 + 10, [
              [css(C.mint), 'prey steady on this line', [5, 3]],
              [css(C.coral), 'predators steady'],
              [css(C.sky), 'the run so far']
            ]);
            return;
          }
          // Food chain. Left: the top predator against time. Right: each peak against the one before.
          var wL = Math.round(w * 0.56), lo = Infinity, hi = -Infinity;
          n = s.zN;
          for (i = 0; i < n; i++) { zRel[i] = zT[i] - s.T; if (zV[i] < lo) lo = zV[i]; if (zV[i] > hi) hi = zV[i]; }
          if (!(hi > lo)) { lo = s.z - 0.5; hi = s.z + 0.5; }
          var pad = 0.08 * (hi - lo) + 0.02;
          ax = PW.axes(ctx, wL, h, { xmin: -ZSPAN, xmax: 0, ymin: lo - pad, ymax: hi + pad, xLabel: 'time before now', yLabel: 'top predator z', xTicks: 2, yTicks: 3 });
          if (n > 1) PW.plotLine(ctx, ax, zRel.subarray(0, n), zV.subarray(0, n), css(C.violet), 1.5);
          var a = Infinity, b = -Infinity, m = s.smN, l = s.lmN;
          for (i = 0; i < m; i++) { if (scMax[i] < a) a = scMax[i]; if (scMax[i] > b) b = scMax[i]; }
          for (i = 0; i < l; i++) { if (liveMax[i] < a) a = liveMax[i]; if (liveMax[i] > b) b = liveMax[i]; }
          if (!(b >= a)) { a = fp3.z; b = fp3.z; }
          var pd = Math.max(0.1, 0.1 * (b - a));
          a -= pd; b += pd;
          ctx.save();
          ctx.translate(wL, 0);
          var ax2 = PW.axes(ctx, w - wL, h, { xmin: a, xmax: b, ymin: a, ymax: b, xLabel: 'one peak of z', yLabel: 'the next peak', xTicks: 2, yTicks: 2 });
          seg(ctx, ax2.X(a), ax2.Y(a), ax2.X(b), ax2.Y(b), rgba(C.steel, 0.7), 1, [3, 3]);
          if (m > 1) PW.plotDots(ctx, ax2, scMax.subarray(0, m - 1), scMax.subarray(1, m), rgba(C.steel, 0.9), 1.3);
          if (l > 1) PW.plotDots(ctx, ax2, liveMax.subarray(0, l - 1), liveMax.subarray(1, l), css(C.amber), 2.2);
          if (m < 2 && l < 2) note(ctx, s.st3 ? 'steady: no peaks' : 'waiting for peaks', (ax2.x0 + ax2.x1) / 2, (ax2.y0 + ax2.y1) / 2, MUTED, 'center');
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\dot x = r\,x\left(1-\frac{x}{K}\right)`,
            note: 'Logistic growth: a population grows at rate r while it is small and levels off at the carrying capacity K.' },
          { tex: String.raw`\dot x = r\,x - a\,x\,y, \qquad \dot y = e\,a\,x\,y - m\,y`,
            note: 'Lotka–Volterra. Prey x multiply and are eaten on meeting a predator. Predators y turn a share e of what they eat into young, and die at rate m.' },
          { tex: String.raw`V = e\,a\,x - m\ln x + a\,y - r\ln y, \qquad \frac{dV}{dt} = 0, \qquad T \to \frac{2\pi}{\sqrt{r\,m}}`,
            note: 'A conserved quantity: each run stays on one closed curve V = constant. Small cycles around the balance point take the time T.' },
          { tex: String.raw`\begin{aligned} \dot x &= r\,x\left(1-\frac{x}{K}\right) - \frac{a\,x\,y}{1+a\,h\,x} \\ \dot y &= \frac{e\,a\,x\,y}{1+a\,h\,x} - m\,y \end{aligned}`,
            note: 'Rosenzweig–MacArthur: the prey have a limit K, and a predator needs a handling time h per prey, so its appetite levels off at 1/h.' },
          { tex: String.raw`x^{*} = \frac{m}{a\,(e - m\,h)}, \qquad K_c = \frac{1}{a\,h} + 2\,x^{*}`,
            note: 'The prey number at balance is set by the predators alone. Above the critical capacity K_c the balance is unstable and a cycle is born: a Hopf bifurcation.' },
          { tex: String.raw`\begin{aligned} \dot x &= x(1-x) - \frac{a_1 x}{1+b_1 x}\,y \\ \dot y &= \frac{a_1 x}{1+b_1 x}\,y - \frac{a_2 y}{1+b_2 y}\,z - d_1 y \\ \dot z &= \frac{a_2 y}{1+b_2 y}\,z - d_2 z \end{aligned}`,
            note: 'The three-level food chain of Hastings and Powell, in scaled units: prey x, predator y, top predator z.' }
        ],
        derive: [
          String.raw`With food to spare each animal breeds on its own, so \( \dot x = r x \) and numbers grow as \( e^{rt} \). Food per head falls as numbers rise. The simplest correction, a growth rate that falls in a straight line to zero at \( x = K \), gives logistic growth.`,
          String.raw`Add predators. If animals meet at random, prey are eaten at the rate \( a\,x\,y \). That gives the Lotka–Volterra pair. Both rates vanish at \( x^{*} = m/(e a) \), \( y^{*} = r/a \). On this island \( a = 0.02 \), \( e = 0.5 \), \( m = 0.4 \), so the balance is 40 prey and \( 50\,r \) predators. These are model values.`,
          String.raw`Divide one equation by the other: \( \dfrac{dy}{dx} = \dfrac{y\,(e a x - m)}{x\,(r - a y)} \). The variables separate, \( (r/y - a)\,dy = (e a - m/x)\,dx \), and integrating gives \( V = e a x - m\ln x + a y - r\ln y = \) constant. The curves of constant \( V \) are closed loops around the balance point: the cycle.`,
          String.raw`Close to the balance point the Jacobian is \( \begin{pmatrix} 0 & -a x^{*} \\ e a y^{*} & 0 \end{pmatrix} \), with eigenvalues \( \pm i\sqrt{r m} \). Small cycles take \( 2\pi/\sqrt{rm} \); larger ones take longer. The real part is exactly zero, so nothing pulls a run back to its loop. A kick, or chance, moves it to another loop for good. Real populations need something more.`,
          String.raw`A predator that needs a time \( h \) to deal with each catch has only \( 1 - h\cdot(\text{catches per unit time}) \) of its time left for searching. Solving gives catches at the rate \( a x/(1 + a h x) \), which levels off at \( 1/h \). With the logistic limit for the prey this is the Rosenzweig–MacArthur model. Here \( h = 0.5 \).`,
          String.raw`Write the prey equation as \( \dot x = g(x)\,[\varphi(x) - y] \) with \( g = a x/(1+a h x) \). The curve \( y = \varphi(x) \), where the prey hold steady, is a hump. Predators hold steady on the upright line \( x = x^{*} \). At the crossing the Jacobian has trace \( g(x^{*})\,\varphi'(x^{*}) \) and positive determinant. So the balance is stable where the hump slopes down and unstable where it slopes up. The peak is at \( (K - 1/ah)/2 \): the change comes at \( K_c = 1/(ah) + 2x^{*} = 233 \) here.`,
          String.raw`This is the paradox of enrichment (Rosenzweig, 1971). More food for the prey does not raise their number at balance: \( x^{*} \) does not contain \( K \). It moves the hump's peak past \( x^{*} \), and the swings grow until the prey almost vanish in each trough. Counted as single animals, births and deaths come by chance and numbers wander by about \( \sqrt{n} \). A trough of a few animals then ends in extinction, which the smooth equations can never show.`,
          String.raw`In a plane, paths cannot cross, so two species can only settle or cycle. A third level lifts that limit. In the Hastings–Powell chain (\( a_1 = 5 \), \( a_2 = 0.1 \), \( b_2 = 2 \), \( d_1 = 0.4 \), \( d_2 = 0.01 \)) fast prey–predator swings ride on a slow top predator. Near \( b_1 = 3 \) the path winds for ever round a teacup shape and never repeats. Two nearby runs part as \( e^{\lambda t} \), the same measure as on the Chaos island. Yet each peak of \( z \) fixes the next one: the return map is a thin curve, not a cloud.`
        ],
        tryIt: [
          'Keep Lotka–Volterra and r = 1, watch a few cycles, then press Halve the prey. Expected: prey and predators chase each other round one closed loop. The measured period is a little above the small-cycle value 2π/√(r·m) = 9.93. After the press the run jumps to a new loop and stays on it. V drifts by less than 10⁻⁸: the cycle neither grows nor dies.',
          'Choose With limits and K = 150. Then raise K past 233, say to 400. Expected: at 150 the run spirals in to 66.7 prey and 46.3 predators (eigenvalues −0.111 ± 0.348i). At 400 the real part of the eigenvalues turns positive and the same run spirals out to a large cycle whose troughs come close to zero. More food made it less safe.',
          'With K = 400, switch on Count individual animals. Then try the same with Lotka–Volterra. Expected: within about half a minute a trough empties: the prey die out and then the predators starve. With Lotka–Volterra the same happens, usually within a minute, as chance walks the run from loop to loop.',
          'Choose the three-level food chain with b₁ = 3 and watch for a minute or two. Then set b₁ = 2.2, then 2.4, then 2.0. Expected: at 3 the path fills a teacup shape and the Lyapunov exponent holds near +0.007 per time unit; its row says "chaos so far" and drops the "so far" after about a minute. The return map draws three thin arcs, not a cloud. At 2.2 the path closes to a single loop, the map shrinks to one point and the exponent goes to 0. At 2.4 the run can stay chaotic for up to a minute before it falls onto a regular cycle, which is why the row waits. At 2.0 everything settles.'
        ],
        facts: [
          'Alfred Lotka (1925) and Vito Volterra (1926) found the equations independently. Volterra was prompted by fish catches in the Adriatic during the First World War.',
          'Fur-trade records of the Hudson\'s Bay Company show lynx and snowshoe hare numbers rising and falling about every ten years.',
          'Alan Hastings and Thomas Powell showed chaos in a three-species food chain in 1991.',
          'The numbers on this island are model values. One time unit lasts half a second for the two-species models and a twentieth of a second for the food chain. When b₁ is moved, the top predator is rescaled with its balance value so the run stays near the new attractor. The Lyapunov exponent comes from a faster background run, read in blocks of 6,000 time units. Chaos is called only after eight blocks in a row agree.'
        ],
        refs: [
          'Murray, Mathematical Biology I',
          'Strogatz, Nonlinear Dynamics and Chaos',
          'May, Stability and Complexity in Model Ecosystems'
        ],
        hood: {
          model: [
            String.raw`Lotka–Volterra: \(\dot x = rx - axy\), \(\dot y = eaxy - my\), with \(a = 0.02\), \(e = 0.5\), \(m = 0.4\). With limits (Rosenzweig–MacArthur): the prey term becomes \(rx(1 - x/K)\) and the catch rate \(ax/(1 + ahx)\), with \(h = 0.5\). Food chain (Hastings and Powell, in their scaled form): \(a_1 = 5\), \(a_2 = 0.1\), \(b_2 = 2\), \(d_1 = 0.4\), \(d_2 = 0.01\), and \(b_1\) on the slider.`,
            'Counting individuals replaces each term by births and deaths of whole animals at the same rates. In the food chain one scaled unit is 3,000 animals for prey and predators and 30 for the top predator. In the two-species models births stop while there are 1,000 prey or more.'
          ],
          method: 'The smooth models are integrated for the logarithms of the numbers, which can never turn negative, by RK4: steps of at most 1/120 time unit for two species (2 time units per screen second) and 0.1 for the food chain (20 per second). Two-species runs start at 1.6 and 0.7 times the balance numbers. The food chain starts at (0.75, 0.16, z*) and runs 400 time units before it is shown. "Halve the prey" subtracts ln 2. When b₁ moves, z is rescaled by the ratio of its balance values. Counted runs use Gillespie\'s method, at most 8,000 events a frame. For the Lyapunov exponent a second, faster pair of runs advances 12 time units per frame; their gap is reset to 10⁻⁸ every time unit (Benettin and others), and the first 600 time units are dropped.',
          observables: 'Period, two species: time between maxima of the prey, from the sign change of their growth rate; when counting, between upward passes through the balance number after a dip of 10 %. Food chain: time between peaks of z, caught where y falls through 0.125, the level at which z stops growing. Eigenvalues come from the Jacobian at the balance point; for the food chain, stability is by the Routh–Hurwitz test. The exponent is read in blocks of 6,000 time units. Blocks that agree (same verdict, or within 0.0015) form a streak whose mean is shown: above +0.001 is chaos, below −0.001 a steady state, and chaos is confirmed after 8 blocks. The grey attractor is the last 3,600 time units of the fast run and the grey map points its last 600 peaks; both start afresh when the verdict changes. Amber points are the last 240 peaks of the run on show.',
          units: 'Animals and model time units: one time unit lasts 0.5 s on screen for two species and 0.05 s for the food chain. Two-species meadow: one shape per animal, up to 500 prey and 340 predators. Food chain: one shape per 1/200 unit (15 animals when counted), and one per unit of the top predator (30 animals). The floating box rescales itself to the run. The colour of the grass follows the unused share of the carrying capacity.',
          limits: 'No space, no ages, no seasons, no other food. Lotka–Volterra cycles are neutral: any small change to the equations destroys them, so it is a teaching model. Smooth numbers cannot die out: at K = 1,000 the prey fall to a few millionths of an animal and still recover. In counted runs the size of chance is set by the 3,000 and 30 animals per unit, which are model choices. A finite run cannot tell long-lived chaos from true chaos: at b₁ = 2.4 chaotic spells of up to 42,000 time units were seen before the run settled on a cycle.',
          open: 'Whether chaos is common in real ecosystems is unsettled; a recent survey of 172 population time series found it in more than 30% of them (Rogers, Johnson and Munch, 2022), more than earlier studies had. Why enrichment so rarely destabilises real communities, as the model says it should, has many proposed answers and no agreed one. What drives the ten-year cycle of hares and lynx, food, predators or both, is still studied in the field.',
          primary: [
            'Volterra, Nature 118, 558 (1926)',
            'Rosenzweig and MacArthur, Am. Nat. 97, 209 (1963)',
            'Rosenzweig, Science 171, 385 (1971)',
            'Hastings and Powell, Ecology 72, 896 (1991)',
            'Benettin, Galgani, Giorgilli and Strelcyn, Meccanica 15, 9 (1980)',
            'Gillespie, J. Phys. Chem. 81, 2340 (1977)',
            'Rogers, Johnson and Munch, Nat. Ecol. Evol. 6, 1105 (2022)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 50. Origin of life ─────────────────────────
  (function () {
    var LMAX = 100;
    var NS = 240;               // strands on show in the open pool: a sample of the molecules
    var SHOWN = 20;             // compartments on show, a sample of all the compartments
    var GEN_RATE = 6;           // quasispecies generations per second; one generation is one copy per molecule
    var POOL_RATE = 10, CELL_RATE = 3;      // hypercycle rounds per second; one round is one try per molecule
    var SETTLE = 25, TAU_AVG = 60;      // generations left out after a change, and the span of the running average
    var R_POOL = 3.7, Y_LO = 0.85, Y_HI = 3.0;      // the water the strands float in
    var ROW_W = 9.0, ROW_Y1 = 6.75, ROW_Y2 = 5.95;  // the two long sequences overhead
    var GHOSTS = 40, HN = 400, NCV = 121;

    // ── core:quasi ── pure numbers, no three.js; tested in node (uses binomial from core:binom)
    var NPOP = 3000;            // molecules in the reactor
    // Share of the master at balance when copies that mutate back are left out: (σ·q^L − 1)/(σ − 1), q = 1 − μ.
    function masterShare(mu, L, sigma) {
      var w = sigma * Math.pow(1 - mu, L);
      return w > 1 ? (w - 1) / (sigma - 1) : 0;
    }
    function thresholdSimple(L, sigma) { return Math.log(sigma) / L; }            // ln σ / L, good for long sequences
    function thresholdExact(L, sigma) { return 1 - Math.pow(sigma, -1 / L); }      // where σ·(1 − μ)^L = 1
    function maxLength(mu, sigma) { return Math.log(sigma) / mu; }                 // ln σ / μ, good for small μ
    function maxLengthExact(mu, sigma) { return Math.log(sigma) / -Math.log(1 - mu); }   // where σ·(1 − μ)^L = 1
    // A copy of a sequence with k errors: each of the k wrong positions is put right with chance μ and each of the
    // L − k right ones goes wrong with chance μ. Exact for binary sequences.
    function copyClass(k, L, mu, rnd) { return k - binomial(k, mu, rnd) + binomial(L - k, mu, rnd); }
    // The same law as a table: Q[k·(L+1) + j] = chance that a copy of class k lands in class j.
    function kernel(L, mu, Q) {
      var W = L + 1, down = new Float64Array(W), up = new Float64Array(W), k, b, c, i;
      for (i = 0; i < W * W; i++) Q[i] = 0;
      function pmf(n, out) {
        if (mu <= 0) { out[0] = 1; for (var a = 1; a <= n; a++) out[a] = 0; return; }
        if (mu >= 1) { for (var a2 = 0; a2 < n; a2++) out[a2] = 0; out[n] = 1; return; }
        out[0] = Math.pow(1 - mu, n);
        for (var j = 1; j <= n; j++) out[j] = out[j - 1] * (n - j + 1) / j * mu / (1 - mu);
      }
      for (k = 0; k <= L; k++) {
        pmf(k, down); pmf(L - k, up);
        for (b = 0; b <= k; b++) for (c = 0; c <= L - k; c++) Q[k * W + k - b + c] += down[b] * up[c];
      }
      return Q;
    }
    // One round of x ← (copy, with the master copied σ times as often), renormalised: the quasispecies equation's
    // balance is what this settles to. Returns the largest change, so the caller can see it has settled.
    function quasiIterate(x, tmp, Q, L, sigma) {
      var W = L + 1, j, k, sum = 0, diff = 0;
      for (j = 0; j < W; j++) tmp[j] = 0;
      for (k = 0; k < W; k++) {
        var w = (k === 0 ? sigma : 1) * x[k];
        if (w === 0) continue;
        for (j = 0; j < W; j++) tmp[j] += w * Q[k * W + j];
      }
      for (j = 0; j < W; j++) sum += tmp[j];
      for (j = 0; j < W; j++) { var v = tmp[j] / sum; diff = Math.max(diff, Math.abs(v - x[j])); x[j] = v; }
      return diff;
    }
    // Pure noise: with no advantage anywhere, the errors of a binary sequence follow binomial(L, ½).
    function noiseCloud(L, out) {
      out[0] = Math.pow(0.5, L);
      for (var j = 1; j <= L; j++) out[j] = out[j - 1] * (L - j + 1) / j;
      return out;
    }
    // Moran steps in a flow reactor of N molecules sorted by error class, n[k] of them with k errors. Each step:
    // one molecule is picked to be copied (the master σ times as likely as any other), the copy picks up
    // errors, and it takes the place of a molecule picked at random.
    function moran(n, L, N, sigma, mu, steps, rnd) {
      for (var e = 0; e < steps; e++) {
        var n0 = n[0], wm = sigma * n0, k = 0, t, acc;
        if (rnd() * (wm + N - n0) >= wm) {
          t = Math.floor(rnd() * (N - n0)); acc = 0;
          for (k = 1; k < L; k++) { acc += n[k]; if (acc > t) break; }
        }
        var child = copyClass(k, L, mu, rnd);
        t = Math.floor(rnd() * N); acc = 0;
        for (var v = 0; v < L; v++) { acc += n[v]; if (acc > t) break; }
        n[v]--; n[child]++;
      }
    }
    // ── end core:quasi ──

    // ── core:hyper ── pure numbers, no three.js; tested in node (uses binomial from core:binom)
    // Types 0, 1, 2: the members of the cycle. Member i is copied only when it meets member i − 1.
    // Type 3: the parasite, a broken copy of member 1. Member 0 copies it PARA times as readily and it helps no one.
    // Model values, chosen so that the open pool fails within a few hundred rounds.
    var PARA = 2;               // the parasite's edge in being copied
    var NU = 0.01;              // chance that a copy of member 1 comes out as a parasite
    var POOL = 240;             // molecules in the open pool
    var CELLS = 60, SPLIT = 24; // compartments, and the size at which one divides
    function helperOf(t) { return t === 3 ? 0 : (t + 2) % 3; }
    // A molecule picked at random among m[o..o+3], which hold `total` molecules between them.
    function pickType(m, o, total, rnd) {
      var t = Math.floor(rnd() * total);
      if ((t -= m[o]) < 0) return 0;
      if ((t -= m[o + 1]) < 0) return 1;
      if ((t -= m[o + 2]) < 0) return 2;
      return 3;
    }
    // One try at copying among the molecules m[o..o+3]: a template and a second molecule meet.
    // Returns the type of the new copy, or −1 if nothing was copied.
    function tryCopy(m, o, total, rnd) {
      if (total < 2) return -1;
      var T = pickType(m, o, total, rnd);
      m[o + T]--;
      var H = pickType(m, o, total - 1, rnd);
      m[o + T]++;
      if (H !== helperOf(T)) return -1;
      if (T !== 3 && rnd() * PARA >= 1) return -1;
      return T === 1 && rnd() < NU ? 3 : T;
    }
    // Open pool (a flow reactor): every copy takes the place of a molecule picked at random.
    // Returns the number of copies made.
    function poolSteps(m, steps, rnd) {
      var made = 0;
      for (var e = 0; e < steps; e++) {
        var child = tryCopy(m, 0, POOL, rnd);
        if (child < 0) continue;
        m[pickType(m, 0, POOL, rnd)]--;
        m[child]++;
        made++;
      }
      return made;
    }
    function cycleWhole(m, o) { o = o || 0; return m[o] > 0 && m[o + 1] > 0 && m[o + 2] > 0; }
    // Compartments: cells[c·4 + t] molecules of type t in cell c. A copy stays in its own cell and the cell grows.
    // At SPLIT molecules the cell divides: each molecule goes to either daughter by a coin toss, and the second
    // daughter takes the place of another cell picked at random. out.made and out.div count copies and divisions;
    // onDivide(mother, replaced) is called for each division.
    function cellSteps(cells, steps, rnd, out, onDivide) {
      var c, t, o = 0, size = 0, total = 0;
      for (c = 0; c < CELLS * 4; c++) total += cells[c];
      for (var e = 0; e < steps && total > 0; e++) {
        // a molecule picked at random names the cell: bigger cells get more tries
        var pick = Math.floor(rnd() * total), acc = 0;
        for (c = 0; c < CELLS; c++) { o = c * 4; size = cells[o] + cells[o + 1] + cells[o + 2] + cells[o + 3]; acc += size; if (acc > pick) break; }
        var child = tryCopy(cells, o, size, rnd);
        if (child < 0) continue;
        cells[o + child]++; total++;
        if (out) out.made++;
        if (size + 1 >= SPLIT) {
          var other = Math.floor(rnd() * (CELLS - 1));
          if (other >= c) other++;
          var p = other * 4;
          total -= cells[p] + cells[p + 1] + cells[p + 2] + cells[p + 3];
          for (t = 0; t < 4; t++) {
            var keep = binomial(cells[o + t], 0.5, rnd);
            cells[p + t] = cells[o + t] - keep;
            cells[o + t] = keep;
          }
          if (out) out.div++;
          if (onDivide) onDivide(c, other);
        }
      }
      return total;
    }
    function healthyCells(cells, upTo) {
      var h = 0;
      for (var c = 0; c < upTo; c++) if (cycleWhole(cells, c * 4)) h++;
      return h;
    }
    // ── end core:hyper ──

    var NSMAX = SHOWN * SPLIT;  // strands allocated: every molecule of the compartments on show
    var W = LMAX + 1;
    var pop = new Int32Array(W), Q = new Float64Array(W * W), cloud = new Float64Array(W), tmpq = new Float64Array(W), noise = new Float64Array(W);
    var kx = new Float32Array(W), cloudF = new Float32Array(W), noiseF = new Float32Array(W);
    var tgt = new Int32Array(W), cur = new Int32Array(W), rem = new Float32Array(W), pal = new Float32Array(W * 3);
    var sClass = new Int16Array(NSMAX), pulse = new Float32Array(NSMAX);
    var hx = new Float32Array(NSMAX), hy = new Float32Array(NSMAX), hz = new Float32Array(NSMAX);
    var ux = new Float32Array(NSMAX), uy = new Float32Array(NSMAX), uz = new Float32Array(NSMAX), ph = new Float32Array(NSMAX);
    var ox = new Float32Array(SPLIT), oy = new Float32Array(SPLIT), oz = new Float32Array(SPLIT);
    var cellX = new Float32Array(SHOWN), cellY = new Float32Array(SHOWN), cellZ = new Float32Array(SHOWN), cellPulse = new Float32Array(SHOWN);
    var pool = new Int32Array(4), cells = new Int32Array(CELLS * 4), tally = { made: 0, div: 0 };
    var ghostX = new Float32Array(GHOSTS), ghostY = new Float32Array(GHOSTS);
    var hT = new Float32Array(HN), hS = [new Float32Array(HN), new Float32Array(HN), new Float32Array(HN), new Float32Array(HN)], hH = new Float32Array(HN);
    var cvx = new Float32Array(NCV), cvy = new Float32Array(NCV), errAt = new Int16Array(LMAX), dRows = [];
    var share = [0, 0, 0, 0];
    var s = { mode: '', mu: 0, L: 0, sigma: 0, acc: 0, gen: 0, x0: 1, errs: 0, avg: 1, vr: 0, dwell: 0, wn: 0, gn: 0, gi: 0,
      thS: 0, thE: 0, theory: 0, copyT: 0, copyK: 0, reb: 0, t: 0, lab: 0,
      round: 0, broken: 0, rate: 0, total: 0, healthy: 0, healthyShown: 0, hn: 0, hstride: 1, hnext: 0,
      ghost: false, gOld: 1 };    // ghost: the old model is on show (quasispecies only); gOld: its master share
    var built = false;
    var strands, cellMesh, rowM, rowC, motes, moteV, gRows, gCyc, balls = [], arrows = [];
    var lblMaster, lblCopy, lblState, lblKey, lblCyc, lblGhost;
    var m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), axis = new THREE.Vector3(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    var o3 = new THREE.Vector3(), v3 = new THREE.Vector3(), tint = new THREE.Color();
    var cMint = new THREE.Color(C.mint), cAmber = new THREE.Color(C.amber), cCoral = new THREE.Color(C.coral);
    var TYPE_HEX = [C.sky, C.amber, C.violet, C.coral];
    var typeCol = TYPE_HEX.map(function (h) { return new THREE.Color(h); });
    var cWhole = new THREE.Color(C.mint), cBroken = new THREE.Color(C.steel);
    var NODE = [[-1.5, 6.95], [1.5, 6.95], [0, 5.55], [3.5, 5.75]];       // where the cycle's members and the parasite sit in the diagram

    var controls = [
      { key: 'mu', label: 'Error rate per position μ, as a power of ten', plain: 'How sloppy the copying is', lvl: 1, min: -3.3, max: -0.7, step: 0.05, value: -2, unit: '(10ˣ)' },
      { key: 'L', label: 'Sequence length L', plain: 'Length of the message', lvl: 1, min: 10, max: 100, step: 1, value: 40, unit: 'positions' },
      { key: 'sigma', label: 'The master is copied σ times as fast', plain: 'Head start of the best strand', lvl: 2, min: 1.5, max: 20, hardMin: 1.05, hardMax: 100, step: 0.5, value: 5, unit: '×' },
      { key: 'hyper', label: 'Hypercycle with a parasite (open pool)', plain: 'Three helpers in a ring, with a cheat', lvl: 2, type: 'toggle', value: false },
      { key: 'cells', label: 'Put the hypercycle in dividing compartments (stochastic corrector)', plain: 'Put the ring inside dividing bubbles', lvl: 2, type: 'toggle', value: false },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1, when: { hyper: false, cells: false } }
    ];
    function modeOf(p) { return p.cells ? 'cells' : p.hyper ? 'pool' : 'quasi'; }
    // The old model's ghost: island 48's selection with perfect copying, p′ = p·σ/(1 + p(σ − 1)), run from this
    // pool's start (pure master) with the same σ and L. It never leaves p = 1 for any σ > 1, which is the
    // balance (σq^L − 1)/(σ − 1) above with μ = 0: the same formula with the errors switched off.
    function selectionOnly(L, sigma) { return masterShare(0, L, sigma); }
    var GDASH = [5, 4];
    function readMu(p) { return clamp(Math.pow(10, clamp(num(p.mu, -2), -3.3, -0.7)), 0.0005, 0.2); }
    function readL(p) { return clamp(Math.round(num(p.L, 40)), 10, LMAX); }
    function readSigma(p) { return clamp(num(p.sigma, 5), 1.05, 100); }     // the slider runs from 1.5 to 20; typed values may go further

    // ---- quasispecies
    function classColour(k, L, out) {
      if (k === 0) return out.copy(cMint);
      var t = 0.22 + 0.78 * Math.sqrt(Math.min(1, k / (L / 2)));
      return t < 0.5 ? out.copy(cMint).lerp(cAmber, t * 2) : out.copy(cAmber).lerp(cCoral, t * 2 - 1);
    }
    // Everything that depends on μ, L and σ. A new length starts the pool again from pure master.
    function tuneQuasi(mu, L, sigma, fresh) {
      var k, newL = L !== s.L;
      if (s.dwell > SETTLE + 30 && !fresh && !newL && sigma === s.sigma && mu !== s.mu) {       // leave a dot where the pool has been
        ghostX[s.gi] = Math.log(s.mu) / Math.LN10; ghostY[s.gi] = s.avg;
        s.gi = (s.gi + 1) % GHOSTS; if (s.gn < GHOSTS) s.gn++;
      } else if (fresh || newL || sigma !== s.sigma) { s.gn = 0; s.gi = 0; }
      s.mu = mu; s.L = L; s.sigma = sigma;
      kernel(L, mu, Q);
      noiseCloud(L, noise);
      s.thS = thresholdSimple(L, sigma); s.thE = thresholdExact(L, sigma);
      s.theory = masterShare(mu, L, sigma);
      s.gOld = selectionOnly(L, sigma);
      if (fresh || newL) {
        for (k = 0; k < W; k++) { pop[k] = 0; cloud[k] = 0; }
        pop[0] = NPOP; cloud[0] = 1;
        for (k = 0; k < NS; k++) sClass[k] = 0;
        for (k = 0; k <= L; k++) { classColour(k, L, tint); pal[k * 3] = tint.r; pal[k * 3 + 1] = tint.g; pal[k * 3 + 2] = tint.b; }
        s.gen = 0; s.acc = 0; s.copyT = 0;
        layRows();
      }
      for (k = 0; k < W; k++) { kx[k] = k; noiseF[k] = k <= L ? noise[k] : 0; }
      statsQuasi();
      s.avg = s.x0; s.vr = 0; s.dwell = 0; s.wn = 0;
    }
    function statsQuasi() {
      var e = 0;
      for (var k = 1; k <= s.L; k++) e += k * pop[k];
      s.x0 = pop[0] / NPOP; s.errs = e / NPOP;
    }
    function stepQuasi(dt) {
      s.acc += dt * GEN_RATE * NPOP;
      var steps = Math.floor(s.acc), i;
      s.acc -= steps;
      moran(pop, s.L, NPOP, s.sigma, s.mu, steps, Math.random);
      var gens = steps / NPOP;
      s.gen += gens; s.dwell += gens;
      statsQuasi();
      if (s.dwell < SETTLE) { s.avg = s.x0; s.vr = 0; s.wn = 0; }      // still on its way to the new balance
      else {
        s.wn += gens;
        var a = Math.min(1, gens / Math.min(s.wn, TAU_AVG)), d = s.x0 - s.avg;
        s.avg += a * d;
        s.vr += a * (d * d - s.vr);
      }
      for (i = 0; i < 6; i++) quasiIterate(cloud, tmpq, Q, s.L, s.sigma);     // the theory's cloud settles a little more each frame
    }
    // Keeps the strands on show in proportion to the classes (or types) w[0..K−1], changing as few as possible.
    function rebalance(K, w, total, n) {
      var k, i, sum = 0, j = 0;
      for (k = 0; k < K; k++) { var f = n * w[k] / total; tgt[k] = Math.floor(f); rem[k] = f - tgt[k]; sum += tgt[k]; cur[k] = 0; }
      while (sum < n) {
        var best = 0;
        for (k = 1; k < K; k++) if (rem[k] > rem[best]) best = k;
        tgt[best]++; rem[best] = -1; sum++;
      }
      for (i = 0; i < n; i++) cur[sClass[i]]++;
      var start = Math.floor(Math.random() * n);
      for (var c = 0; c < n; c++) {
        i = (start + c) % n; k = sClass[i];
        if (cur[k] <= tgt[k]) continue;
        while (j < K && cur[j] >= tgt[j]) j++;
        if (j >= K) break;
        cur[k]--; cur[j]++; sClass[i] = j; pulse[i] = 1;
      }
    }
    // The two long sequences overhead: the master, and a copy picked at random with its errors marked.
    function layRows() {
      var L = s.L, step = Math.min(0.3, ROW_W / L), r = Math.min(0.1, step * 0.42), x0 = -step * (L - 1) / 2, e;
      for (var j = 0; j < L; j++) {
        e = m4.identity().elements;
        e[0] = e[5] = e[10] = r; e[12] = x0 + j * step; e[13] = ROW_Y1; e[14] = 0;
        rowM.setMatrixAt(j, m4);
        e[13] = ROW_Y2;
        rowC.setMatrixAt(j, m4);
        rowM.setColorAt(j, cMint);
        rowC.setColorAt(j, cMint);
      }
      rowM.count = L; rowC.count = L;
      s.copyK = 0;
      rowM.instanceMatrix.needsUpdate = true; rowC.instanceMatrix.needsUpdate = true;
      if (rowM.instanceColor) rowM.instanceColor.needsUpdate = true;
      if (rowC.instanceColor) rowC.instanceColor.needsUpdate = true;
    }
    function pickCopy() {
      var L = s.L, t = Math.floor(Math.random() * NPOP), acc = 0, k, j, i;
      for (k = 0; k < L; k++) { acc += pop[k]; if (acc > t) break; }
      s.copyK = k;
      for (j = 0; j < L; j++) errAt[j] = j;
      for (j = 0; j < L; j++) rowC.setColorAt(j, cMint);
      for (j = 0; j < k; j++) {                    // k positions picked at random carry the errors
        i = j + Math.floor(Math.random() * (L - j));
        var sw = errAt[j]; errAt[j] = errAt[i]; errAt[i] = sw;
        rowC.setColorAt(errAt[j], cCoral);
      }
      if (rowC.instanceColor) rowC.instanceColor.needsUpdate = true;
    }

    // ---- hypercycle
    function startHyper() {
      var c, i;
      pool[0] = pool[1] = pool[2] = POOL / 3; pool[3] = 0;
      for (c = 0; c < CELLS; c++) { cells[c * 4] = cells[c * 4 + 1] = cells[c * 4 + 2] = 4; cells[c * 4 + 3] = 0; }
      s.total = CELLS * 12;
      s.round = 0; s.broken = 0; s.rate = 0; s.acc = 0; s.hn = 0; s.hstride = 1; s.hnext = 0;
      for (i = 0; i < NS; i++) sClass[i] = i % 3;
      for (i = 0; i < SHOWN; i++) cellPulse[i] = 0;
      statsHyper();
      sampleHyper();
    }
    function statsHyper() {
      var t, c, tot = 0;
      if (s.mode === 'pool') {
        for (t = 0; t < 4; t++) share[t] = pool[t] / POOL;
        s.healthy = cycleWhole(pool, 0) ? 1 : 0;
      } else {
        share[0] = share[1] = share[2] = share[3] = 0;
        for (c = 0; c < CELLS; c++) for (t = 0; t < 4; t++) { share[t] += cells[c * 4 + t]; tot += cells[c * 4 + t]; }
        for (t = 0; t < 4; t++) share[t] = tot > 0 ? share[t] / tot : 0;
        s.total = tot;
        s.healthy = healthyCells(cells, CELLS);
        s.healthyShown = healthyCells(cells, SHOWN);
      }
    }
    function sampleHyper() {
      var j, t, n;
      if (s.hn === HN) {
        n = HN / 2;
        for (j = 0; j < n; j++) { hT[j] = hT[2 * j]; hH[j] = hH[2 * j]; for (t = 0; t < 4; t++) hS[t][j] = hS[t][2 * j]; }
        s.hn = n; s.hstride *= 2;
      }
      n = s.hn;
      hT[n] = s.round;
      for (t = 0; t < 4; t++) hS[t][n] = share[t];
      hH[n] = s.mode === 'cells' ? s.healthy / CELLS : s.healthy;
      s.hn = n + 1;
      s.hnext = s.round + s.hstride;
    }
    function onDivide(mother, replaced) {
      if (mother < SHOWN) cellPulse[mother] = 1;
      if (replaced < SHOWN) cellPulse[replaced] = 1;
    }
    function stepHyper(dt) {
      var steps;
      if (s.mode === 'pool') {
        s.acc += dt * POOL_RATE * POOL;
        steps = Math.floor(s.acc); s.acc -= steps;
        if (steps > 0) {
          var made = poolSteps(pool, steps, Math.random);
          s.round += steps / POOL;
          s.rate += (made / steps - s.rate) * Math.min(1, steps / (3 * POOL));
        }
      } else {
        var before = Math.max(1, s.total);
        s.acc += dt * CELL_RATE * before;
        steps = Math.floor(s.acc); s.acc -= steps;
        if (steps > 0) {
          tally.made = 0; tally.div = 0;
          cellSteps(cells, steps, Math.random, tally, onDivide);
          s.round += steps / before;
          s.rate += (tally.made / steps - s.rate) * Math.min(1, steps / (3 * before));
        }
      }
      statsHyper();
      if (!s.broken && s.healthy === 0) s.broken = Math.max(s.round, 1e-9);
      if (s.round >= s.hnext) sampleHyper();
    }

    // ---- drawing
    function drawStrands(dt) {
      var i, n = 0, t = s.t, fade = dt * 3.5, k;
      if (s.mode === 'cells') {
        for (var c = 0; c < SHOWN; c++) {
          var o = c * 4, size = cells[o] + cells[o + 1] + cells[o + 2] + cells[o + 3];
          var R = 0.16 * Math.pow(Math.max(size, 1), 1 / 3) * (1 + 0.25 * cellPulse[c]);
          var cy = cellY[c] + 0.07 * Math.sin(0.8 * t + c);
          cellPulse[c] = Math.max(0, cellPulse[c] - dt * 3);
          pos.set(cellX[c], cy, cellZ[c]);
          cellMesh.setMatrixAt(c, m4.compose(pos, quat.identity(), scl.set(R, R, R)));
          cellMesh.setColorAt(c, cycleWhole(cells, o) ? cWhole : cBroken);
          var type = 0, left = cells[o];
          for (var j = 0; j < size && j < SPLIT; j++) {
            while (left === 0 && type < 3) { type++; left = cells[o + type]; }
            left--;
            i = c * SPLIT + j;
            quat.setFromAxisAngle(axis.set(ux[i], uy[i], uz[i]), ph[i] + 0.5 * t);
            pos.set(cellX[c] + ox[j] * R * 0.66, cy + oy[j] * R * 0.66, cellZ[c] + oz[j] * R * 0.66);
            strands.setMatrixAt(n, m4.compose(pos, quat, scl.set(0.5, 0.5, 0.5)));
            strands.setColorAt(n, typeCol[type]);
            n++;
          }
        }
        cellMesh.instanceMatrix.needsUpdate = true;
        if (cellMesh.instanceColor) cellMesh.instanceColor.needsUpdate = true;
      } else {
        var quasi = s.mode === 'quasi';
        for (i = 0; i < NS; i++) {
          k = sClass[i];
          pulse[i] = Math.max(0, pulse[i] - fade);
          var a = ph[i] + 0.35 * t, g = 1 + 0.6 * pulse[i] + (quasi && k === 0 ? 0.15 : 0);
          quat.setFromAxisAngle(axis.set(ux[i], uy[i], uz[i]), a);
          pos.set(hx[i] + 0.22 * Math.sin(0.31 * t + ph[i]), hy[i] + 0.14 * Math.sin(0.47 * t + 2 * ph[i]), hz[i] + 0.22 * Math.cos(0.29 * t + ph[i]));
          strands.setMatrixAt(i, m4.compose(pos, quat, scl.set(g, g, g)));
          if (quasi) strands.setColorAt(i, tint.setRGB(pal[k * 3], pal[k * 3 + 1], pal[k * 3 + 2]));
          else strands.setColorAt(i, typeCol[k]);
        }
        n = NS;
      }
      strands.count = n;
      strands.visible = n > 0;
      strands.instanceMatrix.needsUpdate = true;
      if (strands.instanceColor) strands.instanceColor.needsUpdate = true;
    }
    function drawMotes(dt) {
      var p = motes.geometry.attributes.position, a = p.array;
      for (var i = 0; i < moteV.length; i++) {
        a[i * 3 + 1] += moteV[i] * dt;
        a[i * 3] += 0.05 * Math.sin(s.t * 1.3 + i) * dt;
        if (a[i * 3 + 1] > 7.6) a[i * 3 + 1] = 3.75;
      }
      p.needsUpdate = true;
    }
    function drawCycle() {
      for (var t = 0; t < 4; t++) {
        var r = 0.16 + 0.5 * Math.sqrt(clamp(share[t], 0, 1));
        balls[t].scale.set(r, r, r);
      }
    }
    function labels(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return;
      s.lab = 0.15;
      if (s.mode === 'quasi') {
        setText(lblMaster, 'Master sequence: ' + s.L + ' positions, copied ' + fmt(s.sigma, 1) + ' × faster');
        setText(lblCopy, 'A molecule picked at random: ' + s.copyK + (s.copyK === 1 ? ' error' : ' errors'));
        setText(lblState, s.mu < s.thE
          ? (pop[0] > 0 ? 'Below the threshold: the master holds ' + pct(s.x0) : 'The master is lost: no copy of it is left')
          : 'Past the threshold: the message is lost');
        setText(lblKey, 'Mint: the master. Towards coral: more errors');
        if (s.ghost) setText(lblGhost, 'Perfect copying (island 48): the master would hold ' + pct(s.gOld));
      } else {
        var cellsOn = s.mode === 'cells';
        if (cellsOn) setText(lblState, 'Round ' + fmt(s.round, 0) + ': cycle whole in ' + s.healthyShown + ' of ' + SHOWN + ' cells');
        else setText(lblState, s.broken ? 'Cycle broken in round ' + fmt(s.broken, 0) + ': copying stops' : 'Round ' + fmt(s.round, 0) + ': the cycle is whole');
        setText(lblKey, 'Blue, amber, violet: members. Coral: parasite');
      }
    }
    function dress() {
      var quasi = s.mode === 'quasi';
      gRows.visible = quasi;
      gCyc.visible = !quasi;
      cellMesh.visible = s.mode === 'cells';
    }
    function reset(p) {
      if (!built) return;
      s.mode = modeOf(p);
      s.t = 0;
      if (s.mode === 'quasi') { tuneQuasi(readMu(p), readL(p), readSigma(p), true); pickCopy(); }
      else { s.mu = readMu(p); s.L = readL(p); s.sigma = readSigma(p); startHyper(); }
      for (var i = 0; i < NSMAX; i++) pulse[i] = 0;
      dress();
      drawStrands(0); drawCycle(); labels(0);
    }

    PW.addStation({
      n: 50,
      title: 'Origin of life',
      tagline: 'The limit copying must beat',
      hook: 'How many copying mistakes can a message take before it turns to noise?',
      readoutCore: 2,
      quest: [
        { ask: 'Make the copying sloppier, step by step, until no mint strand is left.',
          done: function () { return s.mode === 'quasi' && pop[0] === 0 && s.errs > 0.35 * s.L; },
          win: 'There is a sharp limit. Past it mistakes pile up faster than the best strand can outgrow them.' },
        { ask: 'Now make the copying careful again and wait. Does the message come back?',
          done: function () { return s.mode === 'quasi' && pop[0] === 0 && s.mu < 0.6 * s.thE && s.dwell > 25; },
          win: 'Once lost, it stays lost. Careful copying can keep a message, but it cannot rebuild one.' }
      ],
      bet: {
        options: ['As many as you like', 'Not even one', 'One or two per copy'],
        right: 2,
        miss: 'Many expect copying must be perfect, or can be endlessly sloppy. A message survives a mistake or two per copy, no more.',
        after: 1
      },
      notYet: 'A copier must be long to copy well, but must copy well to stay long. How early life escaped that trap is still debated.',
      // Rows that are results in the open pool: the threshold (2) and the information held (4). The mean number of
      // errors (1) is still on its way to balance 24 generations into a run.
      // In the hypercycle modes the three sliders do nothing, so no row is a result against them: no sweep there.
      sweep: { rows: function (p) { return p.hyper || p.cells ? [] : [2, 4]; } },
      tasks: [
        // 1. Anchor and scale: the longest sequence this copying can hold, ln σ / μ, as the readout row gives it
        // (161 at the defaults). Ten times the error rate (16), a tenth of it (1,609), five times it (32).
        { text: 'At μ = 0.01 and σ = 5 the longest sequence this copying can hold is about 161 positions. Change only the error rate, as below: how long now?',
          hint: 'A sequence holds while μ × L stays below ln σ. How many times 0.01 is the new error rate?',
          guess: { unit: 'positions', tol: 0.1,
            value: function () { return s.mode === 'quasi' ? maxLength(s.mu, s.sigma) : null; },
            // The slider counts powers of ten, so each set-up is said with its error rate. The set-ups switch the
            // hypercycle and the compartments off themselves: the number is the open pool's.
            then: [{ mu: -1, sigma: 5, hyper: false, cells: false, label: 'Error rate μ = 0.1' },
              { mu: -3, sigma: 5, hyper: false, cells: false, label: 'Error rate μ = 0.001' },
              { mu: -1.3, sigma: 5, hyper: false, cells: false, label: 'Error rate μ = 0.05' }],
            how: 'The longest length goes as 1 over the error rate: ln σ / μ. Ten times the errors: a tenth of 161, about 16. A tenth of the errors: 1,610. Five times: 32.',
            wrong: [
              // The length in step with the error rate, where the law has one over it: 161 × μ/0.01.
              { value: function () { var a = maxLength(0.01, 5); return s.mode === 'quasi' ? a * a / maxLength(s.mu, s.sigma) : null; },
                say: 'That goes the wrong way round. Sloppier copying holds a shorter message, more careful copying a longer one.' }
            ] } },
        // 2. Boundary, with the old model's own number (s.gOld, a share of 1) and the theory share of the readout row.
        // At L = 40 and σ = 5 on the slider's grid: 10⁻²·⁷ gives 90.4 %, 10⁻²·⁶⁵ gives 89.3 %.
        { text: 'With L = 40 and σ = 5, find the highest error rate that keeps the master\'s theory share within a tenth of perfect copying, the old model.',
          hint: 'With perfect copying the master holds the whole pool. The first row of the readout gives the theory share at your error rate.',
          done: function () {
            return s.mode === 'quasi' && s.L === 40 && s.sigma === 5 && s.theory >= 0.9 * s.gOld &&
              masterShare(Math.min(0.2, s.mu * Math.pow(10, 0.05)), s.L, s.sigma) < 0.9 * s.gOld;
          },
          none: function () {
            return s.mode !== 'quasi' ? 'This is about the open pool of strands: switch the hypercycle and the compartments off.'
              : s.L !== 40 || s.sigma !== 5 ? 'Set Sequence length L to 40 and σ to 5: the task is about that message.' : null;
          },
          at: { mu: -2.7, L: 40, sigma: 5, hyper: false, cells: false },
          say: 'Here a copy has 40 × 0.002 = 0.08 errors on average. Perfect copying is a fair model only while μ × L is far below 1.' }
      ],
      // The threshold row reads 0.0402 (exact 0.0394) at L = 40 and σ = 5. There q^L = 1/σ: one copy in five is exact.
      why: { q: 'At L = 40 and σ = 5 the master is lost once μ passes about 0.04. Why is it lost at that point?',
        options: ['From there on, every copy carries at least one error', 'Errors pile up over the generations until nothing is left', 'Its exact copies, made 5 times as fast, no longer outpace rivals'],
        answer: 2,
        because: [
          'Not so: at μ = 0.04 about one copy in five is still exact. Exact copies are still made; they are just too few.',
          'Only half the reason. Errors pile up below the limit too, and there the master outgrows them for ever. Piling up alone sets no limit.',
          'Yes. One copy in five is exact there, and the master is copied 5 times as fast: 5 × 1/5 = 1. It only just replaces itself, so it cannot stay ahead.'
        ],
        explore: false },
      level: 'Graduate',
      law: 'σ·(1 − μ)^L > 1  ⇒  L < ln σ / μ',
      text: 'Each strand is a molecule that gets copied. Mint strands carry the master sequence, which is copied fastest; every copying error shades a strand towards coral. Raise the error rate and the master share falls. Past a sharp threshold the message melts into noise. In this model, that caps a genome\'s length.',
      controls: controls,
      ghost: { of: 48,
        text: 'The pale dashed line is the master\'s share with perfect copying (island 48): the whole pool. With very careful copying the two nearly agree; as errors grow the real share falls away, and past the threshold it vanishes.' },
      build: function (g) {
        var i, j, e;
        // The basin: a rock plinth, a rim, and a body of water drawn tall so the strands in it can be seen from the side.
        var rock = PW.mat(C.slate, { rough: 0.95, emissive: 0.08 });
        at(g, new THREE.Mesh(new THREE.CylinderGeometry(5.7, 5.9, 0.3, 40), rock), 0, 0.15, 0);
        var rimGeo = new THREE.TorusGeometry(R_POOL + 0.45, 0.3, 8, 40);
        rimGeo.rotateX(Math.PI / 2);
        var rim = at(g, new THREE.Mesh(rimGeo, PW.mat(0x4a4458, { rough: 0.9, emissive: 0.08 })), 0, 0.42, 0);
        at(g, new THREE.Mesh(new THREE.CylinderGeometry(R_POOL + 0.3, R_POOL + 0.3, 0.06, 40), PW.mat(0x14323a, { rough: 0.5, emissive: 0.2 })), 0, 0.34, 0);
        var wallH = Y_HI + 0.35 - 0.37;
        var water = new THREE.Mesh(new THREE.CylinderGeometry(R_POOL + 0.15, R_POOL + 0.15, wallH, 40, 1, true),
          new THREE.MeshStandardMaterial({ color: C.sky, transparent: true, opacity: 0.09, roughness: 0.2, metalness: 0, depthWrite: false, side: THREE.DoubleSide }));
        at(g, water, 0, 0.37 + wallH / 2, 0);
        var topGeo = new THREE.CircleGeometry(R_POOL + 0.15, 40);
        topGeo.rotateX(-Math.PI / 2);
        at(g, new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ color: C.sky, transparent: true, opacity: 0.14, roughness: 0.1, metalness: 0, depthWrite: false, side: THREE.DoubleSide })), 0, Y_HI + 0.35, 0);

        // Vent chimneys behind the pool, with warm motes rising from them.
        var VENTS = [[-2.7, -3.7], [0.4, -4.5], [3.0, -3.5]];
        var chimGeo = weld([[new THREE.CylinderGeometry(0.24, 0.46, 2.2, 8), 0, 1.1, 0], [new THREE.CylinderGeometry(0.15, 0.25, 1.3, 8), 0, 2.85, 0]]);
        var chim = new THREE.InstancedMesh(chimGeo, PW.mat(0x3a3340, { rough: 0.95, emissive: 0.1 }), 3);
        var glow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 8, 6), PW.mat(C.coral, { emissive: 0.9 }), 3);
        for (i = 0; i < 3; i++) {
          chim.setMatrixAt(i, poseY(m4, VENTS[i][0], 0.3, VENTS[i][1], Math.cos(i), Math.sin(i), 1 - 0.08 * i));
          glow.setMatrixAt(i, m4.makeTranslation(VENTS[i][0], 0.3 + 3.5 * (1 - 0.08 * i), VENTS[i][1]));
        }
        chim.frustumCulled = glow.frustumCulled = false;
        g.add(chim, glow);
        var NM = 90, mp = new Float32Array(NM * 3);
        moteV = new Float32Array(NM);
        for (i = 0; i < NM; i++) {
          var vt = VENTS[i % 3];
          mp[i * 3] = vt[0] + 0.4 * (rand(i, 1) - 0.5);
          mp[i * 3 + 1] = 3.75 + 3.85 * rand(i, 2);
          mp[i * 3 + 2] = vt[1] + 0.4 * (rand(i, 3) - 0.5);
          moteV[i] = 0.25 + 0.35 * rand(i, 4);
        }
        var mg = new THREE.BufferGeometry();
        var mAttr = new THREE.BufferAttribute(mp, 3);
        mAttr.setUsage(THREE.DynamicDrawUsage);
        mg.setAttribute('position', mAttr);
        motes = new THREE.Points(mg, new THREE.PointsMaterial({ color: C.paper, size: 0.07, transparent: true, opacity: 0.7, depthWrite: false }));
        motes.frustumCulled = false;
        g.add(motes);

        // One strand: five beads on a gentle arc.
        var bead = new THREE.IcosahedronGeometry(0.05, 0), parts = [];
        for (j = 0; j < 5; j++) parts.push([bead, (j - 2) * 0.085, 0.012 * (4 - (j - 2) * (j - 2)) - 0.03, 0]);
        strands = new THREE.InstancedMesh(weld(parts), tinted(0.45), NSMAX);
        strands.frustumCulled = false;
        for (i = 0; i < NSMAX; i++) {
          var rr = 0.95 * R_POOL * Math.sqrt(rand(i, 5)), a = rand(i, 6) * TAU;
          hx[i] = rr * Math.cos(a); hz[i] = rr * Math.sin(a); hy[i] = Y_LO + (Y_HI - Y_LO) * rand(i, 7);
          var cz = 2 * rand(i, 8) - 1, sa = Math.sqrt(1 - cz * cz), b = rand(i, 9) * TAU;
          ux[i] = sa * Math.cos(b); uy[i] = sa * Math.sin(b); uz[i] = cz;
          ph[i] = rand(i, 10) * TAU;
          strands.setMatrixAt(i, m4.makeTranslation(hx[i], hy[i], hz[i]));
          strands.setColorAt(i, cMint);
        }
        g.add(strands);

        // Compartments: a sample of the cells, each a clear bubble around its molecules.
        cellMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12),
          new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, roughness: 0.3, metalness: 0, depthWrite: false }), SHOWN);
        cellMesh.frustumCulled = false;
        for (i = 0; i < SHOWN; i++) {
          var cr = 3.05 * Math.sqrt((i + 0.5) / SHOWN), ca = i * GOLD;
          cellX[i] = cr * Math.cos(ca); cellZ[i] = cr * Math.sin(ca); cellY[i] = 1.25 + 0.75 * (i % 3);
          cellMesh.setMatrixAt(i, m4.makeTranslation(cellX[i], cellY[i], cellZ[i]));
          cellMesh.setColorAt(i, cWhole);
        }
        g.add(cellMesh);
        for (j = 0; j < SPLIT; j++) {
          oy[j] = 1 - 2 * (j + 0.5) / SPLIT;
          var orr = Math.sqrt(1 - oy[j] * oy[j]);
          ox[j] = orr * Math.cos(j * GOLD); oz[j] = orr * Math.sin(j * GOLD);
        }

        // Overhead: the master sequence and one copy from the pool, position by position.
        gRows = new THREE.Group();
        g.add(gRows);
        var dotGeo = new THREE.SphereGeometry(1, 8, 6);
        rowM = new THREE.InstancedMesh(dotGeo, tinted(0.4), LMAX);
        rowC = new THREE.InstancedMesh(dotGeo, tinted(0.4), LMAX);
        for (j = 0; j < LMAX; j++) {
          e = m4.identity().elements;
          e[0] = e[5] = e[10] = 0.04; e[13] = ROW_Y1;
          rowM.setMatrixAt(j, m4); rowM.setColorAt(j, cMint);
          e[13] = ROW_Y2;
          rowC.setMatrixAt(j, m4); rowC.setColorAt(j, cMint);
        }
        rowM.frustumCulled = rowC.frustumCulled = false;
        gRows.add(rowM, rowC);
        lblMaster = text(gRows, '', 0, ROW_Y1 + 0.42, 0, 0.24, css(C.mint));
        lblCopy = text(gRows, '', 0, ROW_Y2 - 0.42, 0, 0.24);

        // Overhead in the second mode: who helps copy whom.
        gCyc = new THREE.Group();
        g.add(gCyc);
        var ballGeo = new THREE.SphereGeometry(1, 16, 12);
        for (i = 0; i < 4; i++) {
          balls.push(at(gCyc, new THREE.Mesh(ballGeo, PW.mat(TYPE_HEX[i], { emissive: 0.45, rough: 0.5 })), NODE[i][0], NODE[i][1], 0));
          balls[i].scale.set(0.4, 0.4, 0.4);
        }
        [[0, 1], [1, 2], [2, 0], [0, 3]].forEach(function (pr) {
          var A = NODE[pr[0]], B = NODE[pr[1]], dx = B[0] - A[0], dy = B[1] - A[1], len = Math.sqrt(dx * dx + dy * dy);
          var arr = PW.arrow(pr[1] === 3 ? C.coral : C.paper);
          arr.setVec(o3.set(A[0] + dx / len * 0.72, A[1] + dy / len * 0.72, 0), v3.set(dx / len * (len - 1.44), dy / len * (len - 1.44), 0));
          gCyc.add(arr);
          arrows.push(arr);
        });
        lblCyc = text(gCyc, 'Each member helps copy the next', 0, 7.62, 0, 0.24);
        text(gCyc, 'parasite: takes help, gives none', NODE[3][0] + 0.2, NODE[3][1] - 0.75, 0, 0.2, css(C.coral));

        lblKey = text(g, '', 0, 0.98, 4.6, 0.2, css(C.steel));
        lblState = text(g, '', 0, 0.6, 4.6, 0.24);
        // The old model's ghost in the scene: one paper label, hidden unless its toggle is on.
        lblGhost = text(g, '', 0, 1.34, 4.6, 0.2, rgba(C.paper, 0.75));
        lblGhost.visible = false;
        // Voyage: the strands are instanced, so the water and the rim of the pool travel on, and in the hypercycle
        // modes also the first member of the cycle and the parasite.
        this.anchors = function () {
          var a = { water: water, rim: rim };
          if (gCyc.visible) { a.member = balls[0]; a.parasite = balls[3]; }
          return a;
        };

        built = true;
        reset(defaults(controls));
        // Still frame: the pool already at its balance between copying and errors.
        for (i = 0; i < 30; i++) { stepQuasi(1 / 6); rebalance(s.L + 1, pop, NPOP, NS); }
        for (i = 0; i < NS; i++) pulse[i] = 0;
        s.avg = s.x0; s.vr = 0; s.dwell = SETTLE; s.wn = 0;
        pickCopy();
        drawStrands(0); labels(0);
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        var mode = modeOf(p);
        if (mode !== s.mode) { var tKeep = s.t; reset(p); s.t = tKeep; }
        else if (mode === 'quasi') {
          var mu = readMu(p), L = readL(p), sg = readSigma(p);
          if (mu !== s.mu || L !== s.L || sg !== s.sigma) tuneQuasi(mu, L, sg, false);
        }
        var gh = !!p.ghost && s.mode === 'quasi';
        if (gh !== s.ghost) { s.ghost = gh; lblGhost.visible = gh; s.lab = 0; }
        if (!(dt > 0)) { drawStrands(0); labels(0); return; }
        s.t += dt;
        if (s.mode === 'quasi') {
          stepQuasi(dt);
          if ((s.reb -= dt) <= 0) { s.reb = 0.15; rebalance(s.L + 1, pop, NPOP, NS); }
          if ((s.copyT -= dt) <= 0) { s.copyT = 1.6; pickCopy(); }
        } else {
          stepHyper(dt);
          if (s.mode === 'pool' && (s.reb -= dt) <= 0) { s.reb = 0.1; rebalance(4, pool, POOL, NS); }
          drawCycle();
        }
        drawStrands(dt);
        drawMotes(dt);
        labels(dt);
      },
      readout: function () {
        if (s.mode !== 'quasi') {
          var cellsOn = s.mode === 'cells', cyc;
          if (cellsOn) cyc = 'whole in ' + s.healthy + ' of all ' + CELLS + ' cells (' + s.healthyShown + ' of the ' + SHOWN + ' on show)';
          else cyc = s.broken ? 'broken in round ' + fmt(s.broken, 0) + ': a member died out, so copying dies away' : 'whole';
          return [
            ['The cycle', cyc],
            ['Parasite', pct(share[3]) + ' of the molecules'],
            ['Members 1, 2 and 3', pct(share[0]) + ', ' + pct(share[1]) + ', ' + pct(share[2]) + ' of the molecules'],
            ['Round', fmt(s.round, 0) + ' (each round: one copying try per molecule)'],
            ['Copies made per try', fmt(s.rate, 3)]
          ];
        }
        var below = s.mu < s.thE, lmax = maxLength(s.mu, s.sigma), lex = maxLengthExact(s.mu, s.sigma), sd = Math.sqrt(Math.max(0, s.vr));
        var lost = below && pop[0] === 0;
        return [
          ['Share that is the master', 'now ' + pct(s.x0) + ', average ' + pct(s.avg) + ' ± ' + fmt(100 * sd, 1) + '; theory (σqᴸ − 1)/(σ − 1): ' +
            pct(s.theory) + (lost ? '. Lost: only a rare run of back-mutations could rebuild it' : '')],
          ['Mean errors per molecule', fmt(s.errs, 2) + ' of ' + s.L + ' positions (pure noise: ' + fmt(s.L / 2, 1) + ')'],
          ['Error threshold ln σ / L', sci(s.thS, 2) + ' (exact, 1 − σ^(−1/L): ' + sci(s.thE, 2) + '); μ is ' + sci(s.mu, 2) + ': ' + (below ? 'below it' : 'past it')],
          ['Longest sequence this copying can hold', 'about ln σ / μ = ' + fmt(lmax, 0) + ' positions (exact, ln σ / −ln(1 − μ): ' + fmt(lex, 1) + '); this one has ' + s.L],
          ['Information', (below && !lost ? s.L + ' bits held' : 'none held: the message is lost') + '; at most ' + Math.floor(lex) + ' bits at this error rate (1 bit per position)']
        ];
      },
      data: function () {
        if (s.mode !== 'quasi') {
          return { title: 'Shares of the molecules against copying rounds',
            cols: ['copying rounds', 'member 1 (share)', 'member 2 (share)', 'member 3 (share)', 'parasite (share)',
              s.mode === 'cells' ? 'cells with a whole cycle (share)' : 'cycle whole (1) or broken (0)'],
            rows: fillRows(dRows, s.hn, [hT, hS[0], hS[1], hS[2], hS[3], hH]) };
        }
        for (var i = 0; i < NCV; i++) { cvx[i] = -3.5 + 3 * i / (NCV - 1); cvy[i] = masterShare(Math.pow(10, cvx[i]), s.L, s.sigma); }
        return { title: 'Master share against error rate', cols: ['log₁₀ of the error rate μ', 'share that is the master (theory)'],
          rows: fillRows(dRows, NCV, [cvx, cvy]) };
      },
      panel: {
        title: 'Master share against error rate',
        draw: function (ctx, w, h, p) {
          var i, k, t, ax, gh = s.ghost && !!(p && p.ghost);
          if (s.mode !== 'quasi') {
            var cellsOn = s.mode === 'cells', n = s.hn, xs = hT.subarray(0, n), xmax = Math.max(100, niceCeil(s.round));
            ax = PW.axes(ctx, w, h, { xmin: 0, xmax: xmax, ymin: 0, ymax: 1, xLabel: 'copying rounds', yLabel: 'share of the molecules', xTicks: 4, yTicks: 4 });
            if (cellsOn) PW.plotLine(ctx, ax, xs, hH, css(C.white), 1.3);
            for (t = 0; t < 4; t++) PW.plotLine(ctx, ax, xs, hS[t], css(TYPE_HEX[t]), t === 3 ? 2.4 : 1.6);
            // Each member's number at its newest end: members 1 and 3 share a colour under red-green colour blindness.
            if (n > 1) {
              var tagY = [], ty, tk, near;
              for (t = 0; t < 3; t++) {
                ty = ax.Y(hS[t][n - 1]);
                for (tk = 0; tk < 4; tk++) {                // clear the numbers already placed, 10 px at a time
                  near = tagY.some(function (u) { return Math.abs(u - ty) < 10; });
                  if (!near) break;
                  ty -= 10;
                }
                tagY.push(ty);
                note(ctx, String(t + 1), Math.min(ax.X(xs[n - 1]), ax.x1 - 10) + 3, ty, css(TYPE_HEX[t]), 'left');
              }
            }
            if (!cellsOn && s.broken) {
              seg(ctx, ax.X(s.broken), ax.y0, ax.X(s.broken), ax.y1, css(C.coral), 1, [4, 3]);
              note(ctx, 'the cycle breaks', ax.X(s.broken) - 4, ax.y1 - 10, css(C.coral), 'right');
            }
            var items = [[css(TYPE_HEX[0]), 'member 1'], [css(TYPE_HEX[1]), 'member 2'], [css(TYPE_HEX[2]), 'member 3'], [css(TYPE_HEX[3]), 'parasite']];
            if (cellsOn) items.push([css(C.white), 'cells with a whole cycle']);
            legend(ctx, ax.x0 + 8, ax.y0 + 10, items);
            note(ctx, cellsOn ? 'hypercycle in compartments' : 'hypercycle in an open pool', ax.x1 - 6, ax.y0 + 10, MUTED, 'right');
            return;
          }
          var wL = Math.round(w * 0.6), L = s.L;
          // With the ghost on the frame reaches 1.25, so that its line at 1 does not lie on the frame's top edge.
          ax = PW.axes(ctx, wL, h, { xmin: -3.5, xmax: -0.5, ymin: 0, ymax: gh ? 1.25 : 1, xLabel: 'log₁₀ of the error rate μ', yLabel: 'share that is the master', xTicks: 3, yTicks: gh ? 5 : 4 });
          if (gh) {
            // The old model's ghost: island 48's selection with perfect copying, the same at every μ.
            var yg = ax.Y(s.gOld);
            seg(ctx, ax.x0, yg, ax.x1, yg, rgba(C.paper, 0.6), 1.5, GDASH);
            note(ctx, 'perfect copying (island 48)', ax.x0 + 6, yg - 8, rgba(C.paper, 0.75));
          }
          for (i = 0; i < NCV; i++) { cvx[i] = -3.5 + 3 * i / (NCV - 1); cvy[i] = masterShare(Math.pow(10, cvx[i]), L, s.sigma); }
          PW.plotLine(ctx, ax, cvx, cvy, css(C.amber), 2.2);
          var xc = Math.log(s.thE) / Math.LN10;
          if (xc < -0.5) {
            seg(ctx, ax.X(xc), ax.y0, ax.X(xc), ax.y1, css(C.coral), 1, [4, 3]);
            note(ctx, 'threshold', ax.X(xc) + (xc > -1.3 ? -4 : 4), ax.y0 + 9, css(C.coral), xc > -1.3 ? 'right' : 'left');
          }
          if (s.gn > 0) PW.plotDots(ctx, ax, ghostX.subarray(0, s.gn), ghostY.subarray(0, s.gn), rgba(C.steel, 0.95), 2);
          var xm = Math.log(s.mu) / Math.LN10, sd = Math.sqrt(Math.max(0, s.vr));
          seg(ctx, ax.X(xm), ax.Y(clamp(s.avg - sd, 0, 1)), ax.X(xm), ax.Y(clamp(s.avg + sd, 0, 1)), css(C.white), 2);
          dot(ctx, ax.X(xm), ax.Y(s.x0), 2, css(C.mint));
          dot(ctx, ax.X(xm), ax.Y(s.avg), 4.5, css(C.white), true);
          if (gh) {
            // Where the old model puts this μ, joined to the real average by a dashed gap.
            if (ax.Y(s.avg) - ax.Y(s.gOld) > 12) seg(ctx, ax.X(xm), ax.Y(s.gOld) + 4, ax.X(xm), ax.Y(s.avg) - 5, rgba(C.paper, 0.45), 1, GDASH);
            dot(ctx, ax.X(xm), ax.Y(s.gOld), 4, rgba(C.paper, 0.8), true);
          }
          // Inset: how the molecules spread over the number of errors, against pure noise.
          var top = 0.02;
          for (k = 0; k <= L; k++) { cloudF[k] = cloud[k]; top = Math.max(top, pop[k] / NPOP, noise[k], cloud[k]); }
          ctx.save();
          ctx.translate(wL, 0);
          var ax2 = PW.axes(ctx, w - wL, h, { xmin: 0, xmax: L, ymin: 0, ymax: top * 1.12, xLabel: 'errors per molecule', xTicks: 2, yTicks: 2 });
          var bw = Math.max(1, (ax2.X(1) - ax2.X(0)) * 0.8);
          ctx.fillStyle = rgba(C.mint, 0.85);
          for (k = 0; k <= L; k++) {
            if (pop[k] === 0) continue;
            var xa = Math.max(ax2.x0, ax2.X(k) - bw / 2), xb = Math.min(ax2.x1, ax2.X(k) + bw / 2), yb = ax2.Y(pop[k] / NPOP);
            ctx.fillRect(xa, yb, Math.max(0.5, xb - xa), ax2.y1 - yb);
          }
          PW.plotLine(ctx, ax2, kx.subarray(0, L + 1), noiseF.subarray(0, L + 1), css(C.coral), 1.5);
          PW.plotLine(ctx, ax2, kx.subarray(0, L + 1), cloudF.subarray(0, L + 1), css(C.white), 1);
          legend(ctx, ax2.x1 - 70, ax2.y0 + 9, [[css(C.mint), 'the pool'], [css(C.white), 'theory'], [css(C.coral), 'pure noise']]);
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\dot x_i = x_i\,(f_i - \phi), \qquad \phi = \sum_j f_j\,x_j`,
            note: 'The replicator equation. A molecule that is copied faster than the average gains share. The outflow φ keeps the total fixed.' },
          { tex: String.raw`\dot x_i = \sum_j f_j\,Q_{ji}\,x_j - \phi\,x_i`,
            note: 'Eigen\'s quasispecies equation: copying with errors. Q_ji is the chance that a copy of sequence j comes out as sequence i.' },
          { tex: String.raw`Q_{00} = q^{L}, \quad q = 1-\mu, \qquad x_0 = \frac{\sigma\,q^{L} - 1}{\sigma - 1}`,
            note: 'One master sequence copied σ times as fast as all others. An exact copy needs all L positions right. The master then holds this share of the pool.' },
          { tex: String.raw`\begin{aligned} \sigma\,q^{L} > 1 \;&\Longleftrightarrow\; \mu < \mu_c = 1-\sigma^{-1/L} \approx \frac{\ln\sigma}{L} \\ &\Longleftrightarrow\; L < L_{\max} \approx \frac{\ln\sigma}{\mu} \end{aligned}`,
            note: 'The error threshold. The master survives only if it makes more than one exact copy in the time an average rival makes one copy of any kind.' },
          { tex: String.raw`P(k) = \binom{L}{k}\,2^{-L}, \qquad x_0 = 2^{-L}`,
            note: 'Past the threshold a two-letter sequence is pure noise: k errors follow a binomial law around L/2, and the master is one sequence among 2^L.' },
          { tex: String.raw`\dot x_i = x_i\left(k\,x_{i-1} - \phi\right), \qquad \phi = k\sum_j x_j\,x_{j-1}`,
            note: 'A hypercycle: each member is copied only with the help of the one before it, round a closed ring.' }
        ],
        derive: [
          String.raw`A molecule that serves as the template for its own copies multiplies in proportion to its number: \( \dot n_i = f_i\,n_i \). That is the best case, and the island assumes it. Copying without an enzyme tends to grow more slowly, because a new strand stays stuck to its template and the pair must come apart before either is copied again: in the first self-copying molecule made in a laboratory (von Kiedrowski, 1986) the rate rose only as the square root of the amount. Growth of that kind weakens selection, and rivals tend to coexist. In a flow reactor the total is held fixed, here because each new copy takes the place of a molecule picked at random. The shares then obey the replicator equation, and the fastest copier takes over. That is selection, with no cell and no life yet.`,
          String.raw`Copying is not perfect. Let each position be copied right with chance \( q = 1 - \mu \), each on its own. Offspring of sequence \( j \) land on sequence \( i \) with chance \( Q_{ji} \), which gives the quasispecies equation. Its steady state is the leading eigenvector of \( W_{ij} = f_j Q_{ji} \): not one sequence but a master with a cloud of mutants round it.`,
          String.raw`The island uses two-letter sequences and sorts them by their number of errors \( k \). A copy of a strand with \( k \) errors mends \( \mathrm{Binomial}(k,\mu) \) of them and makes \( \mathrm{Binomial}(L-k,\mu) \) new ones. That is exact. The pool holds 3,000 molecules, of which 240 are drawn.`,
          String.raw`Give the master a copying rate \( \sigma \) and every other sequence the rate 1. Copies that mutate back to the master are rare, so leave them out: \( \dot x_0 = x_0\,(\sigma q^{L} - \phi) \) with \( \phi = 1 + (\sigma - 1)\,x_0 \). At balance \( x_0 = (\sigma q^{L} - 1)/(\sigma - 1) \). The live point in the graph should sit on this curve.`,
          String.raw`The share is positive only if \( \sigma q^{L} > 1 \). Since \( q^{L} \approx e^{-\mu L} \), that means \( \mu L < \ln\sigma \): a sequence can be kept only if it is shorter than \( L_{\max} = \ln\sigma/\mu \). With \( \sigma = 5 \) and \( \mu = 0.01 \) that is 161 positions. Past the threshold selection cannot hold the message. Every position drifts to random, the errors follow \( \mathrm{Binomial}(L, \tfrac12) \), and the master is one sequence in \( 2^{L} \).`,
          String.raw`This is Eigen's paradox. Suppose copying without an enzyme gets one position in a hundred wrong, and the best sequence is copied ten times as fast as the rest. Then \( L_{\max} = \ln 10/0.01 \approx 230 \) positions. A copying enzyme that does better needs a gene far longer than that. No long genome without accurate copying, and no accurate copying without a long genome. The sharp limit is a result of this model, in which one master is best and every other sequence is equally poor. Real molecules are more forgiving: many different sequences fold into the same working shape. On such smoother or neutral landscapes the threshold moves out or fades (Wiehe, 1997), and for two real ribozymes Kun, Santos and Szathmáry (2005) estimated a limit about ten times less strict.`,
          String.raw`One way out: several short sequences, each below its own threshold, that help one another round a ring. In a hypercycle member \( i \) is copied at a rate \( k\,x_i\,x_{i-1} \). Three members settle at a third each. But cooperation can be cheated. Here one copy in a hundred of member 2 is a parasite (a model value): member 1 copies it twice as readily, and it helps no one. In an open pool it takes over until a member of the ring dies out, and then all copying stops.`,
          String.raw`Compartments are the other way out. Molecules in one protocell share its fate: a cell with a whole ring makes copies, grows and divides at 24 molecules, each molecule going to either daughter by a coin toss. Daughters differ, so some carry few parasites. Cells that lose a member stop growing and are pushed out. Selection among cells holds the parasites down. This is the stochastic corrector model of Szathmáry and Demeter (1987). They proposed it as an alternative to the hypercycle, not as its rescue: genes that share a dividing cell can be kept together with no ring at all. The island keeps the ring inside the cells so that the two switches can be compared. RNA can be both gene and enzyme, so the first such systems may have been made of RNA alone. The balance \( \mu/|s| \) on the Evolution island is the same tug of war, and the proofreading on the DNA island is what pushes \( \mu \) low enough for genomes of billions of letters.`
        ],
        tryIt: [
          'Leave the defaults (μ = 0.01, L = 40, σ = 5). Expected: the master settles at about 59 % of the pool, as the theory says, with 0.6 errors per molecule on average. The threshold is at μ ≈ 0.040 and the longest sequence this copying could hold is about 160 positions.',
          'Step μ up to 10⁻¹·⁶ (0.025), then to 10⁻¹·³ (0.050), then go back to 10⁻². Expected: at 0.025 the master drops to about 20 % and the white ring follows the curve down. At 0.050, past the threshold, the master is gone within seconds, the mean number of errors climbs to L/2 = 20 and the bars in the right-hand plot move onto the coral noise curve. Back at 10⁻² the master does not return until you press Restart to seed it again.',
          'Set μ to 10⁻¹·⁷ (0.020). Try L = 60, then L = 85. Expected: this copying can hold about ln σ / μ = 81 positions. With L = 60 the master holds about 12 % of the pool. With L = 85 it cannot be held: its share dwindles to nothing within about ten seconds. Long messages need accurate copying.',
          'Switch on Hypercycle and wait until copying stops. Then switch on compartments. Expected: in the open pool the three members share the molecules until a coral parasite appears and takes over. A member dies out and copying stops, most often between round 150 and round 550 (15 to 55 seconds). In compartments about 40 of the 60 cells keep a whole cycle, parasites stay near 7 % of the molecules, and it runs on for as long as you watch.'
        ],
        facts: [
          'Stanley Miller and Harold Urey made amino acids from simple gases and electric sparks in 1953.',
          'From 1965 Sol Spiegelman copied the RNA of the virus Qβ in test tubes with its own enzyme. Selected for speed over 74 transfers (1967), it lost 83 % of its roughly 4,200 bases. The short RNA known as Spiegelman\'s Monster has 218.',
          'Manfred Eigen published the quasispecies theory in 1971. Thomas Cech and Sidney Altman showed that RNA can act as an enzyme (Nobel Prize in Chemistry, 1989).',
          'The Earth is 4.54 billion years old and carries signs of life at least 3.5 billion years old.'
        ],
        refs: [
          'Nowak, Evolutionary Dynamics',
          'Eigen and Schuster, The Hypercycle',
          'Maynard Smith and Szathmáry, The Major Transitions in Evolution'
        ],
        hood: {
          model: [
            String.raw`Quasispecies: two-letter sequences of length \(L\), sorted by the number \(k\) of positions that differ from the master. The master is copied \(\sigma\) times as fast as every other sequence. A copy of a strand with \(k\) errors has \(k - \text{Binomial}(k,\mu) + \text{Binomial}(L-k,\mu)\) errors. \(\mu = 10^{\text{slider}}\), kept between 0.0005 and 0.2. The pool is a Moran reactor of 3,000 molecules: pick a template (the master \(\sigma\) times as likely), copy it, and let the copy replace a molecule picked at random.`,
            'Hypercycle: three members and a parasite. A template and a second molecule meet at random. Member i is copied only if the second is member i − 1, and then half the time; the parasite is copied every time it meets member 1; one copy in a hundred of member 2 comes out as a parasite. Open pool: 240 molecules, each copy replacing a random one. Compartments: 60 cells that start with 4 of each member; a copy stays in its cell; at 24 molecules the cell splits by coin tosses and one daughter overwrites another cell picked at random.'
          ],
          method: 'Quasispecies: 6 generations per screen second, a generation being 3,000 Moran steps. The white theory curve in the inset is the quasispecies map, iterated 6 times a frame until it settles on its leading eigenvector. After a change of μ or σ the pool is left as it is; a change of L starts again from pure master. Hypercycle: 10 rounds per second in the pool (a round is 240 tries) and 3 per second in the compartments (a round is one try per molecule, with the cell chosen in proportion to its size). The pool starts with 80 of each member and no parasite.',
          observables: 'Master share "now" is the count of error-free molecules over 3,000. The average and its ± are a running mean and spread that start 25 generations after a change and settle to a memory of 60 generations. Theory is (σq^L − 1)/(σ − 1), which leaves out copies that mutate back. The threshold is given as ln σ/L and exactly as 1 − σ^(−1/L). "Lost" means μ is below the threshold yet no master is left. The old model\'s ghost (dashed paper line and ring, quasispecies only) is island 48\'s selection with perfect copying, p′ = p·σ/(1 + p(σ − 1)), run with this σ from the pool\'s pure-master start; it stays at a share of 1 at every μ, which is (σq^L − 1)/(σ − 1) with μ = 0. Grey dots on the graph mark where the pool sat before each change of μ, if it had stayed 55 generations. Hypercycle: the shares of the four types; the cycle is whole while all three members exist (pool), or in each cell that holds all three; copies per try is smoothed over about three rounds.',
          units: 'Time is counted in generations (one copy per molecule) or rounds (one try per molecule); no chemical time scale is implied. Of the 3,000 molecules 240 are drawn, in proportion to the error classes; of the 60 compartments 20 are drawn, with their real contents. The two long rows overhead show the master and one molecule picked at random, with its errors marked at random positions: the model tracks how many errors a strand has, not where they are.',
          limits: 'The landscape has one peak: every sequence but the master is equally poor, which is what makes the threshold sharp (see Theory). Two letters, not four. Growth is exponential, with no strands stuck to their templates. The pool is finite, so close to the threshold the master can be lost by chance at a μ a little below the formula\'s. The hypercycle has three members, one kind of parasite and rates chosen so that the open pool fails within a few hundred rounds. The number of compartments is fixed, and a cell dies only by being overwritten.',
          open: 'No RNA enzyme has yet been shown to copy itself in a self-sustaining cycle. Pairs of RNA enzymes that build each other (Lincoln and Joyce, 2009), polymerase ribozymes that copy longer and longer templates (Attwater, Wochner and Holliger, 2013), and a 45-letter ribozyme that made its complementary strand and a copy of itself, in separate reactions and at low yield (Gianni and co-workers, 2026), come closer. How copying without enzymes could have been accurate enough for the first genes, and how the chemistry of the early Earth gathered the building blocks in one place, are both open.',
          primary: [
            'Eigen, Naturwissenschaften 58, 465 (1971)',
            'Eigen and Schuster, Naturwissenschaften 64, 541 (1977)',
            'Maynard Smith, Nature 280, 445 (1979)',
            'von Kiedrowski, Angew. Chem. Int. Ed. Engl. 25, 932 (1986)',
            'Szathmáry and Demeter, J. Theor. Biol. 128, 463 (1987)',
            'Wiehe, Genet. Res. 69, 127 (1997)',
            'Kun, Santos and Szathmáry, Nat. Genet. 37, 1008 (2005)',
            'Lincoln and Joyce, Science 323, 1229 (2009)',
            'Attwater, Wochner and Holliger, Nat. Chem. 5, 1011 (2013)'
          ]
        }
      }
    });
  })();
})();
