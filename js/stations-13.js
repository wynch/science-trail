(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;
  var TXT = '#e8ecf4', MUTED = '#a3adc9';
  var FONT = '600 11px "Inter", system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function ball(r, material, seg) { return new THREE.Mesh(new THREE.SphereGeometry(r, seg || 18, seg ? Math.max(6, Math.round(seg * 0.7)) : 12), material); }
  function fmt(x, d) {
    var s = Number(x).toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');   // true minus sign, as in the other station files
  }
  function signed(x, d) { var s = fmt(x, d); return x > 0 && parseFloat(s) !== 0 ? '+' + s : s; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(x, d) { x = +x; return x === x ? x : d; }
  function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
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
  // Line segments from a flat [x1,y1,z1, x2,y2,z2, ...] array.
  function segsOf(flat, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flat), 3));
    var o = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: hex, transparent: opacity < 1, opacity: opacity }));
    o.frustumCulled = false;
    return o;
  }
  // A polyline whose points are rewritten in place.
  function dynLine(n, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    var pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex, transparent: opacity < 1, opacity: opacity }));
    line.frustumCulled = false;
    return line;
  }
  function rod(parent, x, y0, y1, z, r, material) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(0.01, y1 - y0), 12), material);
    return at(parent, m, x, (y0 + y1) / 2, z);
  }
  // An instanced crowd whose colour buffer exists from the first frame.
  var tint = new THREE.Color(), m4 = new THREE.Matrix4();
  function crowd(geo, material, n, hex) {
    var o = new THREE.InstancedMesh(geo, material, n);
    m4.identity();
    for (var k = 0; k < n; k++) { o.setMatrixAt(k, m4); o.setColorAt(k, tint.setHex(hex === undefined ? 0xffffff : hex)); }
    o.frustumCulled = false;
    return o;
  }
  // Instance k: a ball of radius s at (x, y, z). s = 0 hides it.
  function putBall(arr, k, x, y, z, s) {
    var j = k * 16;
    arr[j] = s; arr[j + 1] = 0; arr[j + 2] = 0; arr[j + 3] = 0;
    arr[j + 4] = 0; arr[j + 5] = s; arr[j + 6] = 0; arr[j + 7] = 0;
    arr[j + 8] = 0; arr[j + 9] = 0; arr[j + 10] = s; arr[j + 11] = 0;
    arr[j + 12] = x; arr[j + 13] = y; arr[j + 14] = z; arr[j + 15] = 1;
  }
  // Instance k of a unit box: centre (cx, cy, cz), long axis along the unit vector (0, uy, uz) with length len,
  // width wid across it and thickness thick along X.
  function putPlate(arr, k, cx, cy, cz, uy, uz, len, wid, thick) {
    var j = k * 16;
    arr[j] = 0; arr[j + 1] = uz * wid; arr[j + 2] = -uy * wid; arr[j + 3] = 0;
    arr[j + 4] = 0; arr[j + 5] = uy * len; arr[j + 6] = uz * len; arr[j + 7] = 0;
    arr[j + 8] = thick; arr[j + 9] = 0; arr[j + 10] = 0; arr[j + 11] = 0;
    arr[j + 12] = cx; arr[j + 13] = cy; arr[j + 14] = cz; arr[j + 15] = 1;
  }
  function putRGB(arr, k, hex, dim) {
    var f = (dim === undefined ? 1 : dim) / 255;
    arr[k * 3] = ((hex >> 16) & 255) * f; arr[k * 3 + 1] = ((hex >> 8) & 255) * f; arr[k * 3 + 2] = (hex & 255) * f;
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
  // Always as a power of ten, for rates: rate(0.0101) = '1.0×10⁻²'.
  function rate(x) {
    if (!(x > 0) || !isFinite(x)) return '0';
    var parts = x.toExponential(1).split('e'), ex = String(parseInt(parts[1], 10)), sup = '';
    for (var i = 0; i < ex.length; i++) sup += SUPS[ex.charAt(i)] || '';
    return parts[0] + '×10' + sup;
  }
  // A whole number with thin spaces between the thousands: 1 234 567.
  function whole(n) {
    var s = String(Math.round(Math.abs(n))), out = '';
    for (var i = 0; i < s.length; i++) out += ((s.length - i) % 3 === 0 && i > 0 ? ' ' : '') + s.charAt(i);
    return (n < 0 ? '−' : '') + out;
  }

  // Graph helpers. PW.axes returns the frame in CSS px: x0 left, x1 right, y0 top, y1 bottom.
  function note(ctx, str, x, y, color, align, font) {
    ctx.save();
    ctx.font = font || FONT;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || TXT;
    ctx.fillText(str, x, y);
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
    if (ctx.setLineDash) ctx.setLineDash(dash || []);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }
  // A dashed curve through data points, clipped to the frame.
  function dashed(ctx, ax, xs, ys, color, width) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    if (ctx.setLineDash) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (var i = 0; i < xs.length; i++) {
      var px = ax.X(xs[i]), py = clamp(ax.Y(ys[i]), -4000, 4000);
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }
  // The largest of 1, 2, 5 × 10^k steps that keeps `x` inside about four ticks: a round top for an axis.
  function niceTop(x) {
    if (!(x > 0)) return 1;
    var e = Math.pow(10, Math.floor(Math.log(x) / Math.LN10)), m = x / e;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 4 ? 4 : m <= 5 ? 5 : 10) * e;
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

  // A thermometer whose column follows a slider. marks: the temperatures that get a line and a number.
  function thermometer(g, x, z, y0, hgt, tmin, tmax, marks, unit) {
    var bulb = at(g, ball(0.17, PW.mat(C.coral, { emissive: 0.8 }), 14), x, y0 - 0.1, z);
    at(g, box(0.16, hgt + 0.1, 0.1, PW.mat(C.ink, { rough: 0.8 })), x, y0 + (hgt + 0.1) / 2, z - 0.03);
    var stand = at(g, box(0.07, Math.max(0.02, y0 - 0.2), 0.07, PW.mat(C.steel, { metal: 0.5, rough: 0.4 })), x, (y0 - 0.2) / 2, z - 0.03);          // stand
    var fill = at(g, box(0.08, 1, 0.08, PW.mat(C.coral, { emissive: 0.8 })), x, y0 + 0.5, z + 0.03);
    var lines = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.02, 0.12), PW.mat(C.paper, { emissive: 0.7 }), marks.length);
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
      bulb: bulb, fill: fill, stand: stand,          // voyage: anchors and what stands on the ground
      set: function (T) {
        var h = hgt * clamp((T - tmin) / (tmax - tmin), 0.02, 1);
        fill.scale.y = h;
        fill.position.y = y0 + h / 2;
        setText(label, Math.round(T) + ' ' + unit);
      }
    };
  }

  // ───────────────────────── 42. DNA ─────────────────────────
  (function () {
    // >>> core42 (pure numbers, no three.js: the node tests run this block as it stands)
    var R_GAS = 8.314;                   // J/(mol·K)
    // The standard genetic code. Bases in the order T, C, A, G; first base outermost, third base innermost.
    var BASES = 'TCAG';
    var AA_STD = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';
    var CODON = {};
    (function () {
      for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) for (var k = 0; k < 4; k++) {
        CODON[BASES.charAt(i) + BASES.charAt(j) + BASES.charAt(k)] = AA_STD.charAt(16 * i + 4 * j + k);
      }
    })();
    var AA3 = { F: 'Phe', L: 'Leu', S: 'Ser', Y: 'Tyr', C: 'Cys', W: 'Trp', P: 'Pro', H: 'His', Q: 'Gln', R: 'Arg', I: 'Ile',
      M: 'Met', T: 'Thr', N: 'Asn', K: 'Lys', V: 'Val', A: 'Ala', D: 'Asp', E: 'Glu', G: 'Gly', '*': 'stop' };
    function comp(b) { return b === 'A' ? 'T' : b === 'T' ? 'A' : b === 'G' ? 'C' : 'G'; }
    // Read a coding strand three bases at a time from its first base. Stops after a stop codon ('*').
    function translate(seq) {
      var out = '';
      for (var i = 0; i + 3 <= seq.length; i += 3) {
        var a = CODON[seq.substr(i, 3)];
        out += a;
        if (a === '*') break;
      }
      return out;
    }
    // What one changed base does to the protein. before and after differ at base `at`.
    function mutationEffect(before, after, at) {
      var c = Math.floor(at / 3), a0 = CODON[before.substr(3 * c, 3)], a1 = CODON[after.substr(3 * c, 3)];
      return { codon: c, from: a0, to: a1, kind: a1 === a0 ? 'silent' : a1 === '*' ? 'stop' : a0 === '*' ? 'readthrough' : 'missense' };
    }
    function gcShare(seq) {
      var n = 0;
      for (var i = 0; i < seq.length; i++) { var b = seq.charAt(i); if (b === 'G' || b === 'C') n++; }
      return n / seq.length;
    }
    // A small seeded generator (mulberry32): the same seed always gives the same sequence.
    function seeded(seed) {
      var a = seed >>> 0;
      return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        var t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    // A sequence of n bases with round(n·gc) G or C, shuffled by the seeded generator.
    function makeSequence(n, gc, seed) {
      var rnd = seeded(seed), k = Math.round(n * gc), a = [], i, j, t;
      for (i = 0; i < n; i++) a.push(i < k ? (rnd() < 0.5 ? 'G' : 'C') : (rnd() < 0.5 ? 'A' : 'T'));
      for (i = n - 1; i > 0; i--) { j = Math.floor(rnd() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; }
      return a.join('');
    }

    // Melting: a zipper model. Model values, chosen so that a 30-mer with half G·C melts near 75 °C.
    // Closing pair i changes the free energy by ΔG = ΔH − T·ΔS = ΔH·(1 − T/T_pair); its weight is s = e^(−ΔG/RT).
    var DH_AT = -30e3, DH_GC = -40e3;    // J/mol per closed pair, the stack on its neighbour included
    var T_AT = 330, T_GC = 375;          // K: where a pair of each kind has ΔG = 0, so ΔS = ΔH/T_pair
    var SIGMA = 3e-3;                    // nucleation: the weight carried once by every unbroken run of closed pairs
    function pairWeight(isGC, T) {
      var dH = isGC ? DH_GC : DH_AT, Tp = isGC ? T_GC : T_AT;
      return Math.exp(-dH * (1 - T / Tp) / (R_GAS * T));
    }
    // Exact chance that each pair is closed, by a transfer sum over two states per site (open, closed).
    // Every run of closed pairs carries the weight SIGMA once, where it starts. gc[i] is 1 for a G·C pair.
    // prob (optional) receives the chance per site. Returns the mean share closed.
    var fo = new Float64Array(512), fc = new Float64Array(512);
    function closedShare(gc, n, T, prob) {
      var sA = pairWeight(0, T), sG = pairWeight(1, T), i, s, z;
      var o = 1, c = 0;
      for (i = 0; i < n; i++) {
        s = gc[i] ? sG : sA;
        var c1 = s * (SIGMA * o + c), o1 = o + c;
        z = o1 + c1;
        o = o1 / z; c = c1 / z;
        fo[i] = o; fc[i] = c;
      }
      var bo = 1, bc = 1, sum = 0;
      for (i = n - 1; i >= 0; i--) {
        var p = fc[i] * bc / (fo[i] * bo + fc[i] * bc);
        if (prob) prob[i] = p;
        sum += p;
        s = gc[i] ? sG : sA;                     // weight of site i, seen from site i − 1
        var no = bo + SIGMA * s * bc, nc = bo + s * bc;
        z = no + nc;
        bo = no / z; bc = nc / z;
      }
      return sum / n;
    }
    // Temperature (K) at which half the pairs are closed.
    function meltT(gc, n) {
      var lo = 250, hi = 450;
      for (var k = 0; k < 50; k++) {
        var mid = 0.5 * (lo + hi);
        if (closedShare(gc, n, mid) > 0.5) lo = mid; else hi = mid;
      }
      return 0.5 * (lo + hi);
    }
    // One heat-bath move on pair i. open[i] is 1 for an open pair; st.closed counts the closed pairs.
    // Closing i joins two closed runs (one run fewer), extends one (no change) or starts a new run (one more).
    function flipPair(open, gc, n, i, T, st, u) {
      var L = i > 0 && !open[i - 1] ? 1 : 0, Rr = i < n - 1 && !open[i + 1] ? 1 : 0;
      var dr = 1 - L - Rr;
      var w = pairWeight(gc[i], T) * (dr === 0 ? 1 : dr > 0 ? SIGMA : 1 / SIGMA);
      var nowOpen = u < w / (1 + w) ? 0 : 1;
      st.closed += (open[i] ? 0 : -1) + (nowOpen ? 0 : 1);
      open[i] = nowOpen;
    }

    // Copying. The polymerase puts in a wrong base with chance e. Proofreading removes PROOF_Q of the wrong ones,
    // and the polymerase then tries again.
    var PROOF_Q = 0.99;
    function finalErr(e, proof) { var q = proof ? PROOF_Q : 0; return e * (1 - q) / (1 - e * q); }
    // Mean number of bases cut out again per base that stays.
    function excisions(e, proof) { var q = proof ? PROOF_Q : 0; return e * q / (1 - e * q); }
    // One base: returns 2·(number of bases cut out on the way) + (1 if the base that stays is wrong).
    function copyOne(e, proof, rnd) {
      var cut = 0;
      for (;;) {
        if (rnd() >= e) return 2 * cut;
        if (!proof || rnd() >= PROOF_Q) return 2 * cut + 1;
        cut++;
      }
    }
    // Number of errors among n bases copied with error chance p each: jump from one error to the next.
    function bulkErrors(n, p, rnd) {
      if (!(p > 0) || n < 1) return 0;
      var lg = Math.log1p(-p), i = 0, k = 0;
      for (;;) {
        i += Math.floor(Math.log(1 - rnd()) / lg) + 1;
        if (i > n) return k;
        k++;
      }
    }
    // <<< core42

    var NBP = 30;
    var NM = 0.55;                       // metres on the island per nanometre
    var RISE = 0.34 * NM, R_H = 1.0 * NM, TWIST = TAU / 10.5;       // 0.34 nm per pair, 2 nm wide, 10.5 pairs per turn
    var GROOVE = 0.65;                   // rad: the second strand sits at 180° minus this, which makes a wide and a narrow groove
    var X_0 = -(NBP - 1) / 2 * RISE;     // first pair
    var YA = 3.9, DSEP = 1.15;           // m: helix axis in the melting and copying views; how far the two new helices move apart
    var Y_GENE = 5.5, Y_RNA = 3.7, Y_AA = 2.45;
    var R_BEAD = 0.115, R_MID = 0.085, R_DOT = 0.034, SPLAY = 0.3, SEP = 0.95;
    var SEED = 42;
    // The first nine codons of the human β-globin gene, with a stop codon added.
    var GENE = 'ATGGTGCATCTGACTCCTGAGGAGAAGTAA';
    var SWEEPS = 8;                      // Monte Carlo sweeps of the helix per second
    var V_FORK = 5, PROOF_SLOW = 0.9;    // base pairs per second on show; proofreading runs the fork at 90 % of that
    var T_SHOW = 0.3, T_CUT = 0.15, T_HOLD = 1.6;       // s: a wrong base is shown, cut out; pause at the end of a pass
    var N_GHOST = 1000;                  // unseen forks that copy at the same rate and feed the counters
    var V_TX = 7, T_CODON = 0.9, T_DONE = 3.5;          // bases per second transcribed; seconds per codon; pause at the end
    var NCV = 81, NH = 240;
    var BASE_HEX = { A: C.amber, T: C.sky, G: C.mint, C: C.violet, U: C.white };
    var OLD_HEX = C.steel, NEW_HEX = C.paper, RNA_HEX = 0xff9ecb;
    // Amino acids by the kind of side chain.
    var AA_KIND = { A: 0, V: 0, L: 0, I: 0, M: 0, F: 0, W: 0, P: 0, G: 0, S: 1, T: 1, C: 1, Y: 1, N: 1, Q: 1, K: 2, R: 2, H: 2, D: 3, E: 3 };
    var KIND_HEX = [C.amber, C.sky, C.violet, C.coral], KIND_NAME = ['oily', 'polar', 'positive', 'negative'];

    var controls = [
      { key: 'view', label: 'View', lvl: 1, type: 'select', value: 'melt', options: [
        { value: 'melt', label: 'Melting' }, { value: 'copy', label: 'Copying' }, { value: 'read', label: 'Reading the code' }] },
      { key: 'T', label: 'Melting: temperature', plain: 'Heat the DNA', lvl: 1, when: { view: 'melt' }, min: 20, max: 100, step: 1, value: 70, unit: '°C' },
      { key: 'gc', label: 'Melting and copying: G·C content', plain: 'Share of strong pairs', lvl: 2, when: { view: ['melt', 'copy'] }, min: 20, max: 80, step: 5, value: 50, unit: '%' },
      { key: 'err', label: 'Copying: error chance per base, log₁₀', plain: 'How often the copier slips', lvl: 2, when: { view: 'copy' }, min: -6, max: -1, step: 0.5, value: -2, unit: '' },
      { key: 'proof', label: 'Copying: proofreading', plain: 'Check each new letter', lvl: 1, when: { view: 'copy' }, type: 'toggle', value: false },
      { key: 'mutate', label: 'Reading: change one base', plain: 'Change one letter of the gene', lvl: 1, when: { view: 'read' }, type: 'button' }
    ];

    var s = { view: '', seq: '', gcSl: NaN, TSl: NaN, errSl: NaN, proof: null, mutN: 0, t: 0, lab: 0, spin: 0.6, colDirty: true,
      qApart: false,                     // quest: the two strands have let go at least once since the island was reset
      // melting
      T: 343.15, Tm: 350, theta: 1, st: { closed: NBP }, flip: 0, sep: 0, avgSum: 0, avgT: 0,
      // copying
      logErr: -2, pos: 0, strand: 0, wait: 0, pend: false, fx: -2, bases: 0, errors: 0, cut: 0, ghost: 0, hN: 0, hClock: 0,
      // reading
      gene: GENE, prot: '', phase: 0, tph: 0, pol: -2, rib: 0, nAA: 0, ribX: 0, mutAt: -1, mutText: 'none yet: the gene is as it started' };
    var gcA = new Uint8Array(NBP), open = new Uint8Array(NBP), opn = new Float32Array(NBP);
    var newL = [new Array(NBP), new Array(NBP)], wrong = [new Uint8Array(NBP), new Uint8Array(NBP)];
    var cvT = new Float32Array(NCV), cvY = new Float32Array(NCV), cvAT = new Float32Array(NCV), cvGC = new Float32Array(NCV);
    var hX = new Float64Array(NH), hY = new Float64Array(NH), stX = new Float64Array(2 * NH + 2), stY = new Float64Array(2 * NH + 2);
    var l2x = [0, 1], l2y = [0, 1];
    var bpos = new Float32Array(4 * NBP * 4);          // x, y, z and radius of every backbone bead, for the beads in between
    var built = false;
    var gMelt, gCopy, gRead, beads, rungs, dots, tiles, thermo, labTop, labSeq;
    var polBlob, labPol, labErr, rnaPol, labRnaPol, ribo, labRibo, aaBeads, aaLine, aaLab = [], trna, mutMark, labCodon;

    function isGC(b) { return b === 'G' || b === 'C'; }

    // ── sequences and state ──
    function loadSequence(seq) {
      s.seq = seq;
      for (var i = 0; i < NBP; i++) gcA[i] = isGC(seq.charAt(i)) ? 1 : 0;
      s.Tm = meltT(gcA, NBP);
      for (i = 0; i < NCV; i++) cvY[i] = closedShare(gcA, NBP, cvT[i] + 273.15);
      s.colDirty = true;
      setText(labSeq, '5′ ' + seq + ' 3′');
    }
    function meltReset() {
      for (var i = 0; i < NBP; i++) { open[i] = 0; opn[i] = 0; }
      s.st.closed = NBP; s.flip = 0; s.sep = 0; s.avgSum = 0; s.avgT = 0;
      // Start from a fair sample: a few hundred sweeps cost well under a millisecond.
      for (i = 0; i < 300 * NBP; i++) flipPair(open, gcA, NBP, Math.floor(Math.random() * NBP), s.T, s.st, Math.random());
      for (i = 0; i < NBP; i++) opn[i] = open[i];
      s.sep = s.st.closed === 0 ? 1 : 0;
      s.theta = closedShare(gcA, NBP, s.T);
    }
    function clearNew() {
      for (var i = 0; i < NBP; i++) { newL[0][i] = ''; newL[1][i] = ''; wrong[0][i] = 0; wrong[1][i] = 0; }
      s.pos = 0; s.strand = 0; s.pend = false; s.fx = -2;
      s.colDirty = true;
    }
    function copyReset() {
      clearNew();
      s.wait = 0.5; s.bases = 0; s.errors = 0; s.cut = 0; s.ghost = 0; s.hN = 0; s.hClock = 0;
    }
    function readRestart() {
      s.prot = translate(s.gene);
      s.phase = 0; s.tph = 0; s.pol = -2; s.rib = 0; s.nAA = 0;
      s.ribX = X_0 + RISE;
      for (var i = 0; i < NBP; i++) opn[i] = 0;
      for (i = 0; i < aaLab.length; i++) {
        var a = s.prot.charAt(i);
        if (a && a !== '*') setText(aaLab[i], AA3[a]);
      }
      s.colDirty = true;
    }
    function chain(n) {
      var out = '';
      for (var i = 0; i < n; i++) out += (i ? '–' : '') + AA3[s.prot.charAt(i)];
      return out;
    }
    // Change one base between the start codon and the stop codon, and say what it does to the protein.
    function mutate() {
      var at0 = 3 + Math.floor(Math.random() * (NBP - 6)), old = s.gene.charAt(at0), b = old;
      while (b === old) b = 'ACGT'.charAt(Math.floor(Math.random() * 4));
      var next = s.gene.substr(0, at0) + b + s.gene.substr(at0 + 1), e = mutationEffect(s.gene, next, at0);
      var c0 = s.gene.substr(3 * e.codon, 3), c1 = next.substr(3 * e.codon, 3);
      s.mutText = 'base ' + (at0 + 1) + ', ' + old + '→' + b + ': codon ' + (e.codon + 1) + ' ' + c0 + '→' + c1 + ', ' +
        (e.kind === 'silent' ? 'still ' + AA3[e.to] + ': silent'
          : e.kind === 'stop' ? AA3[e.from] + ' becomes a stop: the protein is cut short'
          : e.kind === 'readthrough' ? 'the stop becomes ' + AA3[e.to] + ': the chain reads on'
          : AA3[e.from] + ' becomes ' + AA3[e.to] + ': one amino acid changes');
      s.gene = next;
      s.mutAt = at0;
      loadSequence(next);
      readRestart();
    }
    // Bases per second that one fork lays down, pauses for cutting included.
    function forkRate(e, proof) {
      return 1 / (0.5 / (V_FORK * (proof ? PROOF_SLOW : 1)) + excisions(e, proof) * (T_SHOW + T_CUT));
    }

    // ── one frame of each simulation ──
    function meltStep(dt) {
      s.flip += SWEEPS * NBP * dt;
      while (s.flip >= 1) {
        s.flip -= 1;
        flipPair(open, gcA, NBP, Math.floor(Math.random() * NBP), s.T, s.st, Math.random());
      }
      var k = Math.min(1, 10 * dt);
      for (var i = 0; i < NBP; i++) opn[i] += (open[i] - opn[i]) * k;
      s.sep += ((s.st.closed === 0 ? 1 : 0) - s.sep) * Math.min(1, 1.5 * dt);
      if (s.st.closed === 0) s.qApart = true;
      s.avgT += dt;
      if (s.avgT > 0) s.avgSum += s.st.closed / NBP * dt;
      s.spin += 0.25 * dt;
      if (s.spin > TAU) s.spin -= TAU;
    }
    function copyStep(dt) {
      var e = Math.pow(10, s.logErr), proof = s.proof, guard = 0;
      s.wait -= dt;
      while (s.wait <= 0 && guard++ < 6) {
        if (s.pos >= NBP) { clearNew(); s.wait += 0.4; continue; }                // a fresh pass over the same helix
        var k = s.strand, i = s.pos;
        if (s.pend) {                                                             // proofreading cuts the wrong base out
          newL[k][i] = ''; wrong[k][i] = 0; s.pend = false; s.cut++;
          s.colDirty = true;
          s.wait += T_CUT;
          continue;
        }
        var want = k === 0 ? comp(s.seq.charAt(i)) : s.seq.charAt(i);
        s.colDirty = true;
        if (Math.random() < e) {
          var b = want;
          while (b === want) b = 'ACGT'.charAt(Math.floor(Math.random() * 4));
          newL[k][i] = b; wrong[k][i] = 1;
          if (proof && Math.random() < PROOF_Q) { s.pend = true; s.wait += T_SHOW; continue; }
          s.errors++;
        } else { newL[k][i] = want; wrong[k][i] = 0; }
        s.bases++;
        if (k === 0) s.strand = 1; else { s.strand = 0; s.pos++; }
        s.wait += s.pos >= NBP ? T_HOLD : 0.5 / (V_FORK * (proof ? PROOF_SLOW : 1));
      }
      if (s.wait < -1) s.wait = 0;
      // The unseen forks.
      s.ghost += N_GHOST * forkRate(e, proof) * dt;
      var n = Math.floor(s.ghost);
      if (n > 0) {
        s.ghost -= n;
        s.bases += n;
        s.errors += bulkErrors(n, finalErr(e, proof), Math.random);
        if (proof) s.cut += bulkErrors(n, Math.min(0.5, excisions(e, true)), Math.random);
      }
      s.fx += (s.pos + (s.strand ? 0.5 : 0) - s.fx) * Math.min(1, 8 * dt);
      // History for the graph; when it is full, keep every second point.
      s.hClock -= dt;
      if (s.hClock <= 0) {
        s.hClock = 0.25;
        if (s.hN >= NH) { for (i = 0; i < NH / 2; i++) { hX[i] = hX[2 * i + 1]; hY[i] = hY[2 * i + 1]; } s.hN = NH / 2; }
        hX[s.hN] = s.bases; hY[s.hN] = s.errors; s.hN++;
      }
    }
    function readStep(dt) {
      s.tph += dt;
      if (s.phase === 0) {
        s.pol += V_TX * dt;
        if (s.pol > NBP + 1.5) { s.phase = 1; s.tph = 0; s.rib = 0; s.colDirty = true; }
      } else if (s.phase === 1) {
        if (s.tph > T_CODON) {
          s.tph = 0;
          if (s.prot.charAt(s.rib) === '*' || s.rib >= s.prot.length - 1) s.phase = 2;
          else { s.rib++; s.nAA = s.rib; }
        }
      } else if (s.tph > T_DONE) readRestart();
      var k = Math.min(1, 10 * dt);
      for (var i = 0; i < NBP; i++) opn[i] += ((s.phase === 0 && Math.abs(i - s.pol) < 2.6 ? 1 : 0) - opn[i]) * k;
      s.ribX += (X_0 + (3 * s.rib + 1) * RISE - s.ribX) * Math.min(1, 9 * dt);
    }

    // ── drawing ──
    function recolor() {
      var bc = beads.instanceColor.array, rc = rungs.instanceColor.array, i, read = s.view === 'read';
      for (i = 0; i < NBP; i++) {
        var a = s.seq.charAt(i), b = comp(a);
        putRGB(bc, i, OLD_HEX); putRGB(bc, NBP + i, OLD_HEX);
        putRGB(bc, 2 * NBP + i, read ? RNA_HEX : NEW_HEX); putRGB(bc, 3 * NBP + i, NEW_HEX);
        putRGB(bc, 4 * NBP + i, OLD_HEX, 0.8); putRGB(bc, 5 * NBP + i, OLD_HEX, 0.8);
        putRGB(bc, 6 * NBP + i, read ? RNA_HEX : NEW_HEX, 0.8); putRGB(bc, 7 * NBP + i, NEW_HEX, 0.8);
        putRGB(rc, i, BASE_HEX[a]); putRGB(rc, NBP + i, BASE_HEX[b]);
        if (read) putRGB(rc, 2 * NBP + i, BASE_HEX[a === 'T' ? 'U' : a]);
        else putRGB(rc, 2 * NBP + i, wrong[0][i] ? C.coral : BASE_HEX[newL[0][i] || 'A']);
        putRGB(rc, 3 * NBP + i, wrong[1][i] ? C.coral : BASE_HEX[newL[1][i] || 'A']);
      }
      beads.instanceColor.needsUpdate = true;
      rungs.instanceColor.needsUpdate = true;
      var ac = aaBeads.instanceColor.array;
      for (i = 0; i < 10; i++) {
        var aa = s.prot.charAt(i);
        putRGB(ac, i, aa && aa !== '*' ? KIND_HEX[AA_KIND[aa]] : C.steel);
      }
      aaBeads.instanceColor.needsUpdate = true;
      s.colDirty = false;
    }
    // A backbone bead: drawn, and remembered so that a smaller bead can go between it and the next one.
    function bead(arr, k, x, y, z, r) {
      putBall(arr, k, x, y, z, r);
      bpos[4 * k] = x; bpos[4 * k + 1] = y; bpos[4 * k + 2] = z; bpos[4 * k + 3] = r;
    }
    function drawMolecule() {
      var bm = beads.instanceMatrix.array, rm = rungs.instanceMatrix.array, dm = dots.instanceMatrix.array;
      var copy = s.view === 'copy', read = s.view === 'read', melt = s.view === 'melt';
      var axisY = read ? Y_GENE : YA, i, j;
      for (i = 0; i < NBP; i++) {
        var x = X_0 + i * RISE;
        var aA = i * TWIST + s.spin, aB = aA + Math.PI - GROOVE;
        var ay = R_H * Math.cos(aA), az = R_H * Math.sin(aA), by = R_H * Math.cos(aB), bz = R_H * Math.sin(aB);
        var uy = ay - by, uz = az - bz, ul = Math.sqrt(uy * uy + uz * uz);
        uy /= ul; uz /= ul;                                     // unit vector from strand B to strand A
        var len = 0.5 * ul - 0.05;                              // a base: from its bead almost to the middle of the pair
        var o = opn[i], b = copy ? smooth((s.fx - i + 0.5) / 3) : 0;
        var spl = o * SPLAY * (1 + 0.12 * Math.sin(9 * s.t + 1.7 * i));
        var shift = DSEP * b + (melt ? SEP * s.sep : 0);
        var pAy = axisY + shift + ay + uy * spl, pAz = az + uz * spl;
        var pBy = axisY - shift + by - uy * spl, pBz = bz - uz * spl;
        bead(bm, i, x, pAy, pAz, R_BEAD);
        bead(bm, NBP + i, x, pBy, pBz, R_BEAD);
        putPlate(rm, i, x, pAy - uy * len / 2, pAz - uz * len / 2, uy, uz, len, 0.26, 0.1);
        putPlate(rm, NBP + i, x, pBy + uy * len / 2, pBz + uz * len / 2, uy, uz, len, 0.26, 0.1);
        // Hydrogen bonds of the old pair: two for A·T, three for G·C, side by side across the pair.
        var nb = gcA[i] ? 3 : 2, my = axisY + (ay + by) / 2, mz = (az + bz) / 2;
        var vis = clamp(1 - 3 * o, 0, 1) * (copy ? clamp(1 - 8 * b, 0, 1) : 1);
        for (j = 0; j < 3; j++) {
          var off = (j - (nb - 1) / 2) * 0.085;
          putBall(dm, 3 * i + j, x, my - uz * off, mz + uy * off, j < nb ? R_DOT * vis : 0);
        }
        // The new strands of the copying view; the first of them doubles as the mRNA of the reading view.
        var has0 = copy && newL[0][i] !== '', has1 = copy && newL[1][i] !== '';
        if (read) {
          var age = (s.phase === 0 ? s.pol - i : 99) / V_TX, e = smooth(age / 0.5), ry = Y_GENE + (Y_RNA - Y_GENE) * e;
          var on = age > 0 ? 1 : 0, bl = 0.34;
          bead(bm, 2 * NBP + i, x, ry, 0, on * R_BEAD);
          putPlate(rm, 2 * NBP + i, x, ry - bl / 2, 0, -1, 0, on * bl, on * 0.14, on * 0.1);
        } else {
          var qy = axisY + shift + by, qz = bz;                 // where the partner of the old A strand sits
          bead(bm, 2 * NBP + i, x, qy, qz, has0 ? R_BEAD : 0);
          putPlate(rm, 2 * NBP + i, x, qy + uy * len / 2, qz + uz * len / 2, uy, uz, has0 ? len : 0, has0 ? (wrong[0][i] ? 0.34 : 0.26) : 0, has0 ? 0.1 : 0);
        }
        var wy = axisY - shift + ay, wz = az;                   // where the partner of the old B strand sits
        bead(bm, 3 * NBP + i, x, wy, wz, has1 ? R_BEAD : 0);
        putPlate(rm, 3 * NBP + i, x, wy - uy * len / 2, wz - uz * len / 2, uy, uz, has1 ? len : 0, has1 ? (wrong[1][i] ? 0.34 : 0.26) : 0, has1 ? 0.1 : 0);
        var v0 = has0 && !wrong[0][i] ? R_DOT : 0, v1 = has1 && !wrong[1][i] ? R_DOT : 0;
        for (j = 0; j < 3; j++) {
          off = (j - (nb - 1) / 2) * 0.085;
          putBall(dm, 3 * (NBP + i) + j, x, my + shift - uz * off, mz + uy * off, j < nb ? v0 : 0);
          putBall(dm, 3 * (2 * NBP + i) + j, x, my - shift - uz * off, mz + uy * off, j < nb ? v1 : 0);
        }
      }
      // The smaller beads in between: with them each backbone reads as one string.
      for (i = 0; i < 4 * NBP; i++) {
        var a4 = 4 * i, b4 = a4 + 4, link = (i + 1) % NBP !== 0 && bpos[a4 + 3] > 0 && bpos[b4 + 3] > 0;
        if (link) putBall(bm, 4 * NBP + i, (bpos[a4] + bpos[b4]) / 2, (bpos[a4 + 1] + bpos[b4 + 1]) / 2, (bpos[a4 + 2] + bpos[b4 + 2]) / 2, R_MID);
        else putBall(bm, 4 * NBP + i, 0, 0, 0, 0);
      }
      beads.instanceMatrix.needsUpdate = true;
      rungs.instanceMatrix.needsUpdate = true;
      dots.instanceMatrix.needsUpdate = true;
    }
    // Text labels are rewritten about 8 times a second: each rewrite redraws a small canvas.
    function due(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return false;
      s.lab = 0.12;
      return true;
    }
    function draw(dt) {
      if (s.colDirty) recolor();
      drawMolecule();
      var i;
      if (s.view === 'melt') {
        var tc = tiles.instanceColor.array;
        for (i = 0; i < NBP; i++) putRGB(tc, i, gcA[i] ? C.mint : C.amber, 1 - 0.82 * opn[i]);
        tiles.instanceColor.needsUpdate = true;
        thermo.set(s.T - 273.15);
      } else if (s.view === 'copy') {
        var xf = X_0 + clamp(s.fx, -1.5, NBP + 0.5) * RISE;
        polBlob.position.x = xf;
        labPol.position.x = xf;
      } else {
        var am = aaBeads.instanceMatrix.array, lp = aaLine.geometry.attributes.position;
        var drop = s.phase === 2 ? 0.3 * smooth(s.tph / 0.8) : 0;
        for (i = 0; i < 10; i++) {
          var ax = X_0 + (3 * i + 1) * RISE, on = i < s.nAA;
          putBall(am, i, ax, Y_AA - drop, 0, on ? 0.2 : 0);
          lp.setXYZ(i, ax, Y_AA - drop, 0);
          aaLab[i].visible = on;
          aaLab[i].position.y = Y_AA - 0.42 - drop;
        }
        aaBeads.instanceMatrix.needsUpdate = true;
        lp.needsUpdate = true;
        aaLine.geometry.setDrawRange(0, Math.max(0, s.nAA));
        aaLine.visible = s.nAA > 1;
        rnaPol.visible = s.phase === 0;
        labRnaPol.visible = s.phase === 0;
        rnaPol.position.x = X_0 + clamp(s.pol, -1.5, NBP + 0.5) * RISE;
        labRnaPol.position.x = rnaPol.position.x;
        ribo.visible = s.phase === 1;
        labRibo.visible = s.phase === 1;
        trna.visible = s.phase === 1;
        ribo.position.x = s.ribX;
        labRibo.position.x = s.ribX + 1.35;
        trna.position.x = s.ribX;
        mutMark.visible = s.mutAt >= 0;
        if (s.mutAt >= 0) mutMark.position.x = X_0 + s.mutAt * RISE;
      }
      if (!due(dt)) return;
      if (s.view === 'melt') {
        setText(labTop, fmt(s.T - 273.15, 0) + ' °C: ' + s.st.closed + ' of ' + NBP + ' pairs closed' + (s.st.closed === 0 ? ', the strands part' : ''));
      } else if (s.view === 'copy') {
        setText(labTop, 'copying: each old strand is the pattern for a new one');
        setText(labErr, 'errors left in: ' + whole(s.errors) + (s.proof ? '   cut out again: ' + whole(s.cut) : ''));
      } else {
        var cod = s.gene.substr(3 * s.rib, 3).replace(/T/g, 'U'), aa = s.prot.charAt(s.rib);
        setText(labTop, s.phase === 0 ? 'transcription: DNA → mRNA, with U in place of T'
          : s.phase === 1 ? 'translation: mRNA → protein, three bases at a time' : 'stop codon: the chain is released');
        setText(labCodon, s.phase === 0 ? 'the gene is copied into mRNA'
          : 'codon ' + (s.rib + 1) + ': ' + cod + ' → ' + (aa === '*' ? 'stop' : AA3[aa] + ' (' + KIND_NAME[AA_KIND[aa]] + ')'));
      }
    }

    // Apply the controls.
    function sync(p, force) {
      var view = p.view === 'copy' || p.view === 'read' ? p.view : 'melt';
      var swap = force || view !== s.view, seqNew = false, i;
      var T = clamp(num(p.T, 70), 20, 100) + 273.15;
      if (swap) {
        s.view = view;
        gMelt.visible = view === 'melt'; gCopy.visible = view === 'copy'; gRead.visible = view === 'read';
        s.spin = 0.6;
        for (i = 0; i < NBP; i++) opn[i] = 0;
        s.lab = 0;
      }
      if (force) { s.gene = GENE; s.mutAt = -1; s.mutText = 'none yet: the gene is as it started'; s.mutN = p.mutate || 0; }
      if (view === 'read') {
        if (swap || force) { loadSequence(s.gene); readRestart(); }
        if ((p.mutate || 0) !== s.mutN) { s.mutN = p.mutate || 0; mutate(); }
      } else {
        s.mutN = p.mutate || 0;
        if (swap || p.gc !== s.gcSl) {
          s.gcSl = p.gc;
          loadSequence(makeSequence(NBP, clamp(num(p.gc, 50), 20, 80) / 100, SEED));
          seqNew = true;
        }
      }
      if (view === 'melt') {
        if (seqNew || swap) { s.TSl = p.T; s.T = T; meltReset(); }
        else if (p.T !== s.TSl) {
          // Keep the pairs as they are: they relax to the new temperature within a second or two. Averages start afresh after that.
          s.TSl = p.T; s.T = T;
          s.theta = closedShare(gcA, NBP, T);
          s.avgSum = 0; s.avgT = -1.5;
        }
      }
      if (view === 'copy') {
        var lg = clamp(num(p.err, -2), -6, -1), pr = !!p.proof;
        if (seqNew || swap || lg !== s.logErr || pr !== s.proof) { s.logErr = lg; s.proof = pr; copyReset(); }
      }
    }
    function reset(p) {
      if (!built) return;
      sync(p, true);
      s.t = 0; s.qApart = false;
      draw(0);
    }

    // ── panel drawings ──
    function panelMelt(ctx, w, h) {
      var ax = PW.axes(ctx, w, h, { xmin: 20, xmax: 100, ymin: 0, ymax: 1, xLabel: 'temperature (°C)', yLabel: 'share of pairs closed', xTicks: 4, yTicks: 4 });
      dashed(ctx, ax, cvT, cvAT, css(C.amber), 1);
      dashed(ctx, ax, cvT, cvGC, css(C.mint), 1);
      PW.plotLine(ctx, ax, cvT, cvY, css(C.paper), 2);
      var tm = s.Tm - 273.15;
      seg(ctx, ax.X(tm), ax.y1, ax.X(tm), ax.Y(0.5), MUTED, 1, [3, 3]);
      seg(ctx, ax.x0, ax.Y(0.5), ax.X(tm), ax.Y(0.5), MUTED, 1, [3, 3]);
      dot(ctx, ax.X(tm), ax.Y(0.5), 4, css(C.coral));
      note(ctx, 'T_m = ' + fmt(tm, 1) + ' °C', ax.X(tm) - 7, ax.Y(0.5) + 12, css(C.coral), 'right');
      note(ctx, 'dashed: all A·T', ax.x0 + 6, ax.y1 - 35, css(C.amber));
      note(ctx, 'all G·C', ax.X(87), ax.Y(0.84), css(C.mint), 'right');
      note(ctx, 'line: this sequence', ax.x0 + 6, ax.y1 - 22, css(C.paper));
      var tc = s.T - 273.15;
      if (s.avgT > 0.5) dot(ctx, ax.X(tc), ax.Y(s.avgSum / s.avgT), 5, css(C.sky), true);
      dot(ctx, ax.X(tc), ax.Y(s.st.closed / NBP), 4, css(C.white));
      note(ctx, 'dot: now   ring: time average', ax.x0 + 6, ax.y1 - 9, MUTED);
    }
    function panelCopy(ctx, w, h) {
      var e = Math.pow(10, s.logErr), pf = finalErr(e, s.proof);
      var unit = s.bases < 2e4 ? 1 : s.bases < 2e7 ? 1e3 : 1e6;
      var xmax = niceTop(Math.max(200, s.bases)) / unit, ymax = niceTop(Math.max(4, s.errors * 1.15, pf * s.bases * 1.3));
      var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: xmax, ymin: 0, ymax: ymax,
        xLabel: 'bases copied' + (unit === 1 ? '' : unit === 1e3 ? ' (thousands)' : ' (millions)'), yLabel: 'errors left in', xTicks: 4, yTicks: 4 });
      l2x[0] = 0; l2y[0] = 0; l2x[1] = xmax; l2y[1] = pf * xmax * unit;
      PW.plotLine(ctx, ax, l2x, l2y, css(C.amber), 2);
      if (s.proof) { l2y[1] = e * xmax * unit; dashed(ctx, ax, l2x, l2y, css(C.steel), 1.2); }
      // The count as a staircase.
      var n = 0, i;
      stX[n] = 0; stY[n++] = 0;
      for (i = 0; i < s.hN; i++) {
        stX[n] = hX[i] / unit; stY[n] = n ? stY[n - 1] : 0; n++;
        stX[n] = hX[i] / unit; stY[n++] = hY[i];
      }
      stX[n] = s.bases / unit; stY[n++] = s.errors;
      PW.plotLine(ctx, ax, stX.subarray(0, n), stY.subarray(0, n), css(C.coral), 1.8);
      dot(ctx, ax.X(s.bases / unit), clamp(ax.Y(s.errors), ax.y0, ax.y1), 4, css(C.white));
      note(ctx, 'expected: ' + rate(pf) + ' per base', ax.x0 + 6, ax.y0 + 10, css(C.amber));
      note(ctx, 'counted: ' + (s.errors > 0 ? rate(s.errors / s.bases) + ' per base' : 'no error yet'), ax.x0 + 6, ax.y0 + 24, css(C.coral));
      if (s.proof) note(ctx, 'dashed: without proofreading', ax.x0 + 6, ax.y0 + 38, css(C.steel));
    }
    // The code as a 4 × 4 × 4 grid: rows by first base, blocks by second base, columns inside a block by third base.
    function panelCode(ctx, w, h) {
      var x0 = 24, y0 = 30, cw = (w - x0 - 6) / 16, ch = (h - y0 - 22) / 4, i, j, k;
      var cur = s.phase === 1 ? s.gene.substr(3 * s.rib, 3) : '', curAA = cur ? CODON[cur] : '';
      ctx.save();
      ctx.textBaseline = 'middle';
      for (j = 0; j < 4; j++) {
        note(ctx, BASES.charAt(j).replace('T', 'U'), x0 + (4 * j + 2) * cw, 8, TXT, 'center');
        for (k = 0; k < 4; k++) note(ctx, BASES.charAt(k).replace('T', 'U'), x0 + (4 * j + k + 0.5) * cw, 21, MUTED, 'center', '10px "Inter", system-ui, sans-serif');
      }
      for (i = 0; i < 4; i++) {
        note(ctx, BASES.charAt(i).replace('T', 'U'), 10, y0 + (i + 0.5) * ch, TXT, 'center');
        for (j = 0; j < 4; j++) for (k = 0; k < 4; k++) {
          var cod = BASES.charAt(i) + BASES.charAt(j) + BASES.charAt(k), aa = CODON[cod];
          var px = x0 + (4 * j + k) * cw + (j * 2 - 3), py = y0 + i * ch;
          var hex = aa === '*' ? C.ink : KIND_HEX[AA_KIND[aa]];
          ctx.fillStyle = cod === cur ? css(C.white) : aa === curAA ? rgba(hex, 0.75) : rgba(hex, aa === '*' ? 0.9 : 0.2);
          ctx.fillRect(px + 0.5, py + 0.5, cw - 1.5, ch - 1.5);
          note(ctx, aa === '*' ? '■' : aa, px + cw / 2, py + ch / 2, cod === cur ? css(C.ink) : aa === '*' ? css(C.coral) : TXT, 'center',
            (cod === cur ? '700 13px' : '600 11px') + ' "Inter", system-ui, sans-serif');
        }
      }
      ctx.restore();
      note(ctx, cur ? cur.replace(/T/g, 'U') + ' → ' + (curAA === '*' ? 'stop' : AA3[curAA] + ' (' + curAA + '), one of ' + codonCount(curAA) + ' codons for it')
        : 'rows: first base   blocks: second   columns: third   ■ stop', x0, h - 9, cur ? css(C.amber) : MUTED);
    }
    function codonCount(aa) { var n = 0; for (var i = 0; i < 64; i++) if (AA_STD.charAt(i) === aa) n++; return n; }
    // The codon table as numbers, for "Copy data": bases 0 to 3 in the order U, C, A, G; amino acids 1 to 20 in the
    // order of their one-letter codes, 0 for stop.
    var AA_ORDER = 'ACDEFGHIKLMNPQRSTVWY', cd1 = [], cd2 = [], cd3 = [], cdA = [], dRows = [];
    (function () {
      for (var i = 0; i < 64; i++) { cd1.push(i >> 4); cd2.push((i >> 2) & 3); cd3.push(i & 3); cdA.push(AA_ORDER.indexOf(AA_STD.charAt(i)) + 1); }
    })();
    function tableData() {
      if (s.view === 'copy') return { title: 'Errors left in against bases copied', cols: ['bases copied', 'errors left in'], rows: fillRows(dRows, s.hN, [hX, hY]) };
      if (s.view === 'read') return { title: 'The genetic code',
        cols: ['first base (0 U, 1 C, 2 A, 3 G)', 'second base', 'third base', 'amino acid (0 stop; 1 to 20 for A C D E F G H I K L M N P Q R S T V W Y)'],
        rows: fillRows(dRows, 64, [cd1, cd2, cd3, cdA]) };
      return { title: 'Melting curve', cols: ['temperature (°C)', 'share of pairs closed, this sequence', 'share closed, all A·T', 'share closed, all G·C'],
        rows: fillRows(dRows, NCV, [cvT, cvY, cvAT, cvGC]) };
    }

    PW.addStation({
      n: 42,
      title: 'DNA',
      tagline: 'A molecule that stores information',
      hook: 'Heat DNA and its two strands let go. Which parts open first?',
      readoutCore: 2,
      quest: [
        { ask: 'Heat the DNA slowly until the two strands let go of each other.',
          done: function () { return s.view === 'melt' && s.qApart; },
          win: 'The ends and the weak A–T pairs let go first. The strong G–C pairs hold out longest.' },
        { ask: 'Now cool it until about half the pairs hold again, and wait a moment.',
          done: function () { return s.view === 'melt' && s.qApart && s.theta > 0.3 && s.theta < 0.7 && s.avgT > 2; },
          win: 'It melts over just a few degrees, and cooling zips the strands back up. Nothing is broken.' }
      ],
      bet: {
        options: ['All along, evenly', 'The G–C pairs', 'Ends and A–T stretches'],
        right: 2,
        miss: 'Many expect DNA to open evenly, or at its G–C pairs. Ends and A–T stretches go first: A–T pairs hold more weakly.',
        after: 1
      },
      notYet: 'Every cell in you carries the same DNA. So what decides which genes a cell reads, and when?',
      notYetAt: 45,
      explore: { start: { view: 'melt', T: 50 } },
      // No checked task. No prediction: T_m is not a ratio law (63.6, 75.6 and 90.4 °C at 20, 50 and 80 % G·C) and
      // the readout shows it; the copying view prints its expected error rate. No boundary: every threshold here is
      // one slider moved to a number the readout already gives.
      // Sweep: T_m (row 1) is the result. "Pairs closed" (row 0) starts with the Monte Carlo count of one moment, and
      // rows 3 and 4 start with the fixed 30 pairs and 60 bits. In Copying rows 0 and 1 are counters (bases copied,
      // errors left in); the reading there is row 2, the measured error rate, about 19 000 bases into a run: it has
      // no number while no error has been left in, and it is still settling, which the sweep's own caption says.
      // An empty list is not used for a view: the engine refreshes the Sweep button only on arrival, so a view with
      // no rows would leave a button that vanishes when pressed. Reading has no slider and so no sweep.
      sweep: { rows: function (p) { return p.view === 'copy' ? [2] : [1]; } },
      // Numbers: this island's closedShare for the default sequence (50 % G·C): 88.7 % closed at 65 °C, 16.1 % at
      // 85 °C. With the coupling taken out (σ = 1 in the same code) it is 61.8 % and 47.2 %, and the fall from 90 %
      // to 10 % closed takes 16.5 to 165 °C instead of 64.5 to 88 °C. The uncoupled figures are not on the page: they
      // are this model's own pair weights with every pair independent (15 A·T pairs 43.4 % and 15 G·C pairs 80.2 %
      // closed at 65 °C, 29.7 % and 64.6 % at 85 °C, from the ΔG row's formula), recomputed by the checker.
      why: {
        q: 'With half its pairs G·C, the helix is 89 % closed at 65 °C and 16 % closed at 85 °C. Why does it let go over so few degrees?',
        options: [
          'Every pair breaks at one set temperature, near 76 °C',
          'Neighbours hold each other, so pairs let go in long stretches',
          'Heat favours loose, floppy strands more and more as it rises'
        ],
        answer: 1,
        because: [
          'No pair has a breaking point. With this model\'s pair energies, pairs free to open one by one would only go from 62 % to 47 % closed over these 20 degrees.',
          'Yes. Opening a pair inside a closed stretch costs extra, so a pair rarely opens alone. Stretches hold or let go together, and that makes the change sharp.',
          'True, and that is why it melts at all. But alone this shift is gradual: it would take far more than 20 degrees. Something makes the pairs act together.'
        ]
      },
      level: 'Second-year university',
      law: 'ΔG = ΔH − TΔS;  2 bits per base pair',
      text: 'DNA is two strands held together by base pairs: A with T, G with C. Heat it and the pairs let go, the weak A·T stretches and the ends first. A polymerase copies each strand and checks its work. A ribosome reads the copy three bases at a time and builds a protein.',
      controls: controls,
      build: function (g) {
        var slate = PW.mat(C.slate, { rough: 0.7, emissive: 0.15 }), i;
        for (i = 0; i < NCV; i++) cvT[i] = 20 + 80 * i / (NCV - 1);
        (function () {
          var allAT = new Uint8Array(NBP), allGC = new Uint8Array(NBP);
          for (var k = 0; k < NBP; k++) allGC[k] = 1;
          for (k = 0; k < NCV; k++) { cvAT[k] = closedShare(allAT, NBP, cvT[k] + 273.15); cvGC[k] = closedShare(allGC, NBP, cvT[k] + 273.15); }
        })();

        // A plate with a ruler in nanometres: one mark per nanometre, the helix is 10 nm long.
        var plate = at(g, box(8.6, 0.12, 2.6, slate), 0, 0.06, 0);
        var ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.03, 0.3), PW.mat(C.paper, { emissive: 0.8 }), 11);
        for (i = 0; i <= 10; i++) {
          m4.makeTranslation(X_0 + i * NM, 0.14, 1.12);
          ticks.setMatrixAt(i, m4);
          if (i % 5 === 0) text(g, i + (i === 10 ? ' nm' : ''), X_0 + i * NM + (i === 10 ? 0.18 : 0), 0.36, 1.3, 0.2, css(C.steel));
        }
        ticks.frustumCulled = false;
        g.add(ticks);

        // The molecule: backbone beads, bases as flat plates, hydrogen bonds as dots. Shared by the three views.
        var solid = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05 });
        beads = crowd(new THREE.SphereGeometry(1, 10, 8), solid, 8 * NBP);
        rungs = crowd(new THREE.BoxGeometry(1, 1, 1), solid, 4 * NBP);
        dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), 9 * NBP);
        dots.frustumCulled = false;
        g.add(beads, rungs, dots);

        // Which base has which colour.
        ['A', 'T', 'G', 'C'].forEach(function (b, k) { text(g, b, -4.15 + 0.34 * k, 0.78, 1.5, 0.3, css(BASE_HEX[b])); });
        text(g, 'A pairs with T (2 bonds), G with C (3 bonds)', -0.55, 0.78, 1.5, 0.2, css(C.steel));
        labSeq = text(g, '', 0, 0.98, 0.9, 0.2, css(C.paper));
        labTop = text(g, '', 0, 7.35, 0, 0.28);

        // ── Melting ──
        gMelt = new THREE.Group();
        g.add(gMelt);
        thermo = thermometer(gMelt, 4.4, 0.3, 1.3, 3.0, 20, 100, [20, 60, 100], '°C');
        tiles = crowd(new THREE.BoxGeometry(0.15, 0.24, 0.08), new THREE.MeshBasicMaterial({ color: 0xffffff }), NBP);
        for (i = 0; i < NBP; i++) { m4.makeTranslation(X_0 + i * RISE, 1.72, 0); tiles.setMatrixAt(i, m4); }
        gMelt.add(tiles);
        text(gMelt, 'one tile per pair: bright = closed, dark = open', 0, 1.38, 0, 0.2, css(C.steel));
        gMelt.add(segsOf([
          -3.25, YA - R_H, 0, -3.25, YA + R_H, 0, -3.37, YA - R_H, 0, -3.13, YA - R_H, 0, -3.37, YA + R_H, 0, -3.13, YA + R_H, 0,
          X_0, YA + 2.1, 0, X_0 + 10.5 * RISE, YA + 2.1, 0, X_0, YA + 1.98, 0, X_0, YA + 2.22, 0, X_0 + 10.5 * RISE, YA + 1.98, 0, X_0 + 10.5 * RISE, YA + 2.22, 0
        ], C.paper, 0.8));
        text(gMelt, '2 nm', -3.75, YA, 0, 0.22, css(C.paper));
        text(gMelt, 'one turn: 10.5 pairs, 3.6 nm', X_0 + 5.25 * RISE, YA + 2.4, 0, 0.22, css(C.paper));
        text(gMelt, 'a pair every 0.34 nm', 1.9, YA + 2.1, 0, 0.2, css(C.steel));

        // ── Copying ──
        gCopy = new THREE.Group();
        g.add(gCopy);
        var blobMat = PW.mat(C.violet, { opacity: 0.36, rough: 0.35, emissive: 0.25 });
        blobMat.depthWrite = false;
        polBlob = new THREE.Group();
        polBlob.position.set(0, YA, 0);
        at(polBlob, ball(0.66, blobMat), -0.45, DSEP * 0.86, 0);
        at(polBlob, ball(0.66, blobMat), -0.45, -DSEP * 0.86, 0);
        at(polBlob, ball(0.5, blobMat), -0.1, 0, 0);
        var ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.13, 10, 28).rotateY(Math.PI / 2), PW.mat(C.violet, { emissive: 0.4, rough: 0.4 }));
        at(polBlob, ring, 0.55, 0, 0);                         // the helicase: a ring that opens the old helix
        gCopy.add(polBlob);
        labPol = text(gCopy, 'polymerase', 0, YA + DSEP + 1.15, 0, 0.24, css(C.violet));
        text(gCopy, 'old strands', 3.75, YA + 0.95, 0, 0.22, css(C.steel));
        text(gCopy, 'new strands', -3.85, YA, 0, 0.22, css(C.paper));
        text(gCopy, 'wrong base', -3.85, YA - 0.36, 0, 0.2, css(C.coral));
        labErr = text(gCopy, '', 0, 1.55, 0, 0.26, css(C.coral));

        // ── Reading the code ──
        gRead = new THREE.Group();
        g.add(gRead);
        text(gRead, 'DNA: the gene', -4.05, Y_GENE, 0, 0.24, css(C.steel));
        text(gRead, 'mRNA', -3.5, Y_RNA - 0.1, 0, 0.24, '#ff9ecb');
        text(gRead, 'protein', -3.6, Y_AA, 0, 0.24, css(C.amber));
        var polMat = PW.mat(C.sky, { opacity: 0.34, rough: 0.35, emissive: 0.25 });
        polMat.depthWrite = false;
        rnaPol = new THREE.Group();
        rnaPol.position.set(0, Y_GENE, 0);
        at(rnaPol, ball(0.82, polMat), 0, 0, 0);
        at(rnaPol, ball(0.5, polMat), -0.5, -0.5, 0);
        gRead.add(rnaPol);
        labRnaPol = text(gRead, 'RNA polymerase', 0, Y_GENE + 1.15, 0, 0.22, css(C.sky));
        var riboMat = PW.mat(C.mint, { opacity: 0.3, rough: 0.35, emissive: 0.25 });
        riboMat.depthWrite = false;
        ribo = new THREE.Group();
        ribo.position.set(0, Y_RNA, 0);
        at(ribo, ball(0.66, riboMat), 0, -0.72, 0);
        at(ribo, ball(0.46, riboMat), 0, 0.22, 0);
        gRead.add(ribo);
        labRibo = text(gRead, 'ribosome', 0, Y_RNA + 0.62, 0, 0.22, css(C.mint));
        trna = at(gRead, box(0.06, Y_RNA - 0.42 - (Y_AA + 0.2), 0.06, PW.mat(C.paper, { emissive: 0.6 })), 0, (Y_RNA - 0.42 + Y_AA + 0.2) / 2, 0);
        aaBeads = crowd(new THREE.SphereGeometry(1, 16, 12), solid, 10);
        aaLine = dynLine(10, C.paper, 0.9);
        gRead.add(aaBeads, aaLine);
        for (i = 0; i < 10; i++) aaLab.push(text(gRead, '', X_0 + (3 * i + 1) * RISE, Y_AA - 0.42, 0, 0.2, css(C.paper)));
        mutMark = new THREE.Group();
        mutMark.position.set(0, Y_GENE, 0);
        at(mutMark, new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.26, 12).rotateX(Math.PI), PW.mat(C.coral, { emissive: 0.7 })), 0, 0.92, 0);
        text(mutMark, 'changed', 0, 1.25, 0, 0.2, css(C.coral));
        gRead.add(mutMark);
        // Hands on the scene: a tap on the gene's helix changes one base (shown in the reading view only).
        this.handles = [ { key: 'mutate', at: function () { return [1.4, Y_GENE, 0]; } } ];
        labCodon = text(gRead, '', 0, 1.42, 0, 0.26, css(C.amber));
        KIND_NAME.forEach(function (nm, k) { text(gRead, nm, 3.95, Y_AA + 0.55 - 0.3 * k, 0, 0.2, css(KIND_HEX[k])); });

        // Voyage: the helix is instanced, so what travels on is the machine of the view shown (or the thermometer).
        this.anchors = function () {
          if (gCopy.visible) return { polymerase: polBlob };
          if (gRead.visible) return ribo.visible ? { ribosome: ribo, tRna: trna } : rnaPol.visible ? { rnaPolymerase: rnaPol } : null;
          return { thermoBulb: thermo.bulb, thermoColumn: thermo.fill };
        };
        this.voyageStands = [plate, ticks, thermo.stand];

        built = true;
        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        sync(p, false);
        if (!(dt > 0)) dt = 0;
        s.t += dt;
        if (dt > 0) {
          if (s.view === 'melt') meltStep(dt);
          else if (s.view === 'copy') copyStep(dt);
          else readStep(dt);
        }
        draw(dt);
      },
      readout: function () {
        var seqRow = ['Sequence', NBP + ' base pairs, ' + fmt(100 * gcShare(s.seq), 0) + ' % G·C' + (s.view === 'read' ? ' (the gene)' : '')];
        var info = ['Information held', 2 * NBP + ' bits: 2 bits per base pair, since each can be one of 4'];
        if (s.view === 'copy') {
          var e = Math.pow(10, s.logErr), pf = finalErr(e, s.proof);
          return [
            ['Bases copied', whole(s.bases) + ' (this fork and ' + whole(N_GHOST) + ' unseen ones)'],
            ['Errors left in', whole(s.errors) + (s.proof ? '; ' + whole(s.cut) + ' wrong bases were cut out again' : '')],
            ['Measured error rate', (s.errors > 0 ? rate(s.errors / s.bases) + ' per base' : 'no error yet') + ' (expected ' + rate(pf) + ')'],
            seqRow,
            info
          ];
        }
        if (s.view === 'read') {
          var n = s.prot.length - (s.prot.charAt(s.prot.length - 1) === '*' ? 1 : 0);
          return [
            ['Protein so far', (s.nAA ? chain(s.nAA) : 'not started') + ' (' + s.nAA + ' of ' + n + ')'],
            ['Last change', s.mutText],
            ['mRNA', s.gene.replace(/T/g, 'U')],
            seqRow,
            info
          ];
        }
        return [
          ['Pairs closed', s.st.closed + ' of ' + NBP + ' now; ' + fmt(100 * s.theta, 1) + ' % on average at ' + fmt(s.T - 273.15, 0) + ' °C'],
          ['Model melting temperature T_m', fmt(s.Tm - 273.15, 1) + ' °C (half the pairs closed)'],
          ['ΔG to close one pair here', 'A·T ' + signed(DH_AT * (1 - s.T / T_AT) / 1000, 1) + ', G·C ' + signed(DH_GC * (1 - s.T / T_GC) / 1000, 1) + ' kJ/mol'],
          seqRow,
          info
        ];
      },
      tools: {
        // Thermometer and shares: the temperature slider, and the exact share of pairs open at it for the sequence shown
        // (1 − the zipper model's mean share closed, the number the readout and the melting curve use).
        heat: function (p) {
          var Tc = clamp(num(p.T, 70), 20, 100), share = clamp(1 - closedShare(gcA, NBP, Tc + 273.15), 0, 1);
          return { t: (Tc - 20) / 80, share: share, note: PW.fmt(Tc, 0) + ' °C · ' + PW.fmt(100 * share, 1) + ' % of base pairs open' };
        }
      },
      data: function () { return tableData(); },
      panel: {
        title: 'Melting curve / copy errors / codon table',
        draw: function (ctx, w, h) {
          if (s.view === 'copy') panelCopy(ctx, w, h);
          else if (s.view === 'read') panelCode(ctx, w, h);
          else panelMelt(ctx, w, h);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\Delta G = \Delta H - T\,\Delta S, \qquad K = e^{-\Delta G/RT}, \qquad \theta = \frac{K}{1+K}, \qquad T_m = \frac{\Delta H}{\Delta S}`,
            note: 'Two-state melting: the helix is all closed or all open. θ is the share closed. Half is closed at T_m, where ΔG = 0. This is for one molecule: for two free strands T_m also rises with their concentration, which the island leaves out.' },
          { tex: String.raw`\left.\frac{d\theta}{dT}\right|_{T_m} = \frac{\Delta H}{4RT_m^2}`,
            note: 'How sharp the melting is (van \'t Hoff). ΔH is negative for closing, so θ falls. A longer helix has a larger total ΔH and melts over a narrower range.' },
          { tex: String.raw`Z = \sum_{\text{states}} \sigma^{\,n_{\text{runs}}} \prod_{i\ \text{closed}} s_i, \qquad s_i = e^{-\Delta G_i/RT}`,
            note: 'A zipper model of the Zimm–Bragg kind: the zipper may open in more than one place. Each closed pair has its own weight. Each unbroken run of closed pairs pays the small factor σ once. Fraying an end is free; a bubble in the middle costs σ.' },
          { tex: String.raw`\varepsilon \;\approx\; \underbrace{10^{-4}\ \text{to}\ 10^{-5}}_{\text{pairing}} \times \underbrace{10^{-2}}_{\text{proofreading}} \times \underbrace{10^{-2}\ \text{to}\ 10^{-3}}_{\text{mismatch repair}} \;\approx\; 10^{-8}\ \text{to}\ 10^{-10}`,
            note: 'Copying errors per base. Fidelity is built in stages, and each stage multiplies the one before. The product spans 10⁻⁸ to 10⁻¹⁰; cells are measured near the low end, 10⁻⁹ to 10⁻¹⁰.' },
          { tex: String.raw`\varepsilon_{\text{final}} = \frac{\varepsilon\,(1-q)}{1-\varepsilon\,q}`,
            note: 'The island\'s proofreader: it removes a share q = 0.99 of the wrong bases, and the polymerase then tries again.' },
          { tex: String.raw`I = N\log_2 4 = 2N\ \text{bits}, \qquad 4^3 = 64\ \text{codons} \;\to\; 20\ \text{amino acids} + \text{stop}`,
            note: 'Each base pair is one choice out of four: 2 bits. Three bases make a codon. There are more codons than meanings, so the code is redundant.' }
        ],
        derive: [
          String.raw`DNA is two chains of sugar and phosphate wound round each other, running in opposite directions, with the bases inside. A pairs with T through two hydrogen bonds and G pairs with C through three. In the common B form there is a pair every \(0.34\) nm, the helix turns once in \(10.5\) pairs (\(3.6\) nm) and is \(2\) nm wide. The pairs are flat and lie stacked like coins. This stacking, more than the hydrogen bonds, holds the helix together.`,
          String.raw`Closing a helix releases heat, \( \Delta H < 0 \), but ties two floppy strands into one stiff rod, \( \Delta S < 0 \). So \( \Delta G = \Delta H - T\Delta S \) changes sign at \( T_m = \Delta H/\Delta S \). If the helix were all-or-none, the share closed would be \( \theta = K/(1+K) \) with \( K = e^{-\Delta G/RT} \), and van 't Hoff's relation \( d\ln K/dT = \Delta H/RT^2 \) gives the slope \( \Delta H/4RT_m^2 \) at the midpoint. G·C pairs stack more strongly, so G·C-rich DNA melts hotter.`,
          String.raw`A real helix is not all-or-none. The island uses a zipper model of the Zimm–Bragg kind: pair \(i\) has the weight \( s_i = e^{-\Delta G_i/RT} \) with \( \Delta G_i = \Delta H_i\,(1 - T/T_i) \), and every unbroken run of closed pairs carries a nucleation factor \( \sigma \) once. Model values, of the size measured for real stacks: \( \Delta H = -30 \) kJ/mol and \( T_i = 330 \) K for A·T (so \( \Delta S = -91 \) J/(mol·K)), \( -40 \) kJ/mol and \( 375 \) K for G·C (\( \Delta S = -107 \) J/(mol·K)), \( \sigma = 0.003 \). They are chosen so that the 30-pair helix with half G·C melts at 75.6 °C.`,
          String.raw`The sum over all \(2^{30}\) states is done exactly by passing two numbers along the chain (open, closed). That gives the curve in the graph and \(T_m\), the temperature where half the pairs are closed. The scene samples the same weights by Monte Carlo: pick a pair, close it with chance \( w/(1+w) \), where \(w\) is \(s_i\) times \( \sigma \), 1 or \( 1/\sigma \) according to whether closing it starts a run, extends one or joins two. An end pair has a neighbour on one side only, so ends fray first. A·T-rich stretches open before G·C-rich ones.`,
          String.raw`Length matters because the frayed ends and the one-off factor \( \sigma \) weigh less in a long helix. In this model a chain of alternating A·T and G·C pairs melts at 68 °C with 10 pairs, 78 °C with 30 and 81 °C with 400. The melting also gets sharper, as the slope formula says.`,
          String.raw`Copying is semiconservative: the helix opens and each old strand is the pattern for a new partner. In water a wrong pair costs only a few \(k_BT\) more than a right one, which alone would give an error every hundred bases or so. The polymerase holds the pair in a tight pocket and does better: one error in \(10^4\) to \(10^5\). It then proofreads, cutting out most wrong bases as soon as they are in (about \(\times 10^{-2}\)). Later, mismatch repair finds most of the rest (\(\times 10^{-2}\) to \(10^{-3}\)). The product is about \(10^{-8}\) to \(10^{-10}\) per base; cells are measured near the low end, \(10^{-9}\) to \(10^{-10}\). Each check costs time and energy: fidelity beyond the pairing energy has to be paid for.`,
          String.raw`The central dogma: DNA is transcribed into messenger RNA (the same letters, with U in place of T), and a ribosome translates the RNA into protein. Two bases could name only \(4^2 = 16\) things, too few for 20 amino acids, so the code uses three: \(4^3 = 64\) codons for 20 amino acids and stop. Most of the spare meanings sit in the third base, which is why many single changes are silent. The gene on the island is the first nine codons of the human β-globin gene with a stop codon added. In the real gene, one change in the seventh codon here, GAG to GTG, puts valine in place of glutamate and causes sickle-cell disease.`,
          String.raw`A base pair is one choice out of four, so it holds \( \log_2 4 = 2 \) bits: 60 bits for this helix. A codon holds 6 bits but names one of 21 meanings, \( \log_2 21 = 4.4 \) bits. The copying scene is slowed down and simplified: both new strands are drawn growing with the fork, though in a cell one of them is made backward in short pieces. The counters also take in 1000 unseen forks that copy at the same rate, so that rare errors can be counted.`
        ],
        tryIt: [
          'Melting, G·C content 50 %. Set the temperature to 60, then 76, then 90 °C. Expected: at 60 °C about 94 % of the pairs stay closed and only the ends flicker. At 76 °C about half are closed (the model T_m is 75.6 °C) and the A·T-rich left-centre opens before the G·C-rich right. At 90 °C about 7 % are closed on average, and most of the time the strands have let go and drift apart.',
          'Move G·C content from 20 % to 80 %. Expected: T_m climbs from 63.6 °C to 90.4 °C, and the curve in the graph moves from the dashed all-A·T curve toward the dashed all-G·C curve.',
          'Copying, error chance −2 (one in a hundred), proofreading off. Wait for about 100 000 bases, then switch proofreading on. Expected: without it the measured rate settles near 1.0×10⁻² per base, and coral bases show up in the new strands. With it wrong bases flash and are cut out, and the rate settles near 1.0×10⁻⁴, a hundred times lower.',
          'Choose Reading the code and watch one pass. Then press Restart and "change one base" once, and repeat a few times. Expected: the untouched gene gives Met–Val–His–Leu–Thr–Pro–Glu–Glu–Lys, nine amino acids, then stop. Of the 72 possible single changes between start and stop, 17 are silent, 52 change one amino acid and 3 make a stop, so about one press in four changes nothing.'
        ],
        facts: [
          'Watson and Crick published the double helix in 1953, drawing on Rosalind Franklin\'s X-ray photographs.',
          'Meselson and Stahl showed in 1958 that copying is semiconservative: each new helix keeps one old strand.',
          'The human genome has about 3.1 billion base pairs: about 6 billion bits, less than a gigabyte.',
          'The genetic code was worked out between 1961 and 1966.'
        ],
        refs: [
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell',
          'Alberts et al., Molecular Biology of the Cell',
          'Cantor and Schimmel, Biophysical Chemistry'
        ],
        hood: {
          model: [
            String.raw`Three models share one helix of 30 pairs. Melting is a zipper model of the Zimm–Bragg kind: pair \(i\) has the weight \(s_i = e^{-\Delta H_i (1 - T/T_i)/RT}\), with \(\Delta H = -30\) kJ/mol and \(T_i = 330\) K for A·T, \(-40\) kJ/mol and 375 K for G·C, and every unbroken run of closed pairs carries \(\sigma = 0.003\) once. The ends are free. The sequence has round(30 × G·C share) G or C bases, shuffled by a seeded generator (mulberry32, seed 42), so a given share always gives the same sequence.`,
            String.raw`Copying: each base goes in wrong with chance \(\varepsilon = 10^{\text{slider}}\). Proofreading removes \(q = 0.99\) of the wrong bases and the polymerase tries again, so \(\varepsilon_{\text{final}} = \varepsilon(1-q)/(1-\varepsilon q)\). Reading: the standard genetic code, applied to the first nine codons of human β-globin with a stop codon (TAA) added.`
          ],
          method: 'Melting is sampled by heat-bath Monte Carlo: 8 sweeps of the helix per screen second (240 single-pair moves), each closing its pair with chance w/(1 + w), where w is the pair weight times σ, 1 or 1/σ according to whether closing starts a run, extends one or joins two. A reset starts all closed and runs 300 sweeps before the first frame. The curve and T_m come from an exact sum over two states per pair, on 81 temperatures; T_m by 50 bisections between 250 and 450 K. Copying runs event by event: the drawn fork lays 10 bases per second (9 with proofreading), a wrong base shows for 0.3 s and is cut in 0.15 s. The 1,000 unseen forks run at the same mean rate and their errors are drawn in bulk by geometric jumps. Reading is a timed animation: 7 bases per second, then 0.9 s per codon.',
          observables: 'Pairs closed "now" is the Monte Carlo count; "on average" is the exact share at this temperature, not a time average of the run. The ring on the graph is the time average of the run, started 1.5 s after the last change of temperature. T_m is where the exact share is one half. The ΔG row is ΔH(1 − T/T_i) for each kind of pair. Copying: bases and errors add the drawn fork and the 1,000 unseen ones; the measured rate is errors over bases and the expected rate is ε_final. The graph keeps one sample every 0.25 s and thins by two at 240. Reading: a press changes one of the 24 bases between start and stop into one of the 3 others, and the change is classed as silent, one amino acid changed, a stop or a read-through.',
          units: 'Scene: 0.55 m per nanometre. The helix is drawn with a rise of 0.34 nm per pair, 10.5 pairs per turn, a radius of 1 nm and the second strand 0.65 rad short of opposite, which makes the wide and the narrow groove. Temperatures are real; the energies are model values (see Theory). Copying is slowed about a hundred times: 5 pairs per second on show against several hundred per second at a bacterial fork. The ribosome takes 0.9 s per codon against about 15 codons per second in a bacterium.',
          limits: 'The zipper is one molecule whose strands always find each other again, so T_m does not depend on strand concentration, and salt is left out. Each pair has its own two numbers; real stability depends on the ten kinds of neighbouring stacks (SantaLucia). A bubble costs σ whatever its size. Monte Carlo moves are not real kinetics, so times in the melting view mean nothing. Copying has no lagging strand, no mismatch repair and an error chance that ignores the sequence. Reading has one reading frame, no search for the start codon and no transfer RNA.',
          open: 'Why the genetic code has the assignments it has is still open: a frozen accident (Crick, 1968), chemistry between amino acids and their codons, or selection for a code that limits the harm of errors, which the real code does far better than random codes (Freeland and Hurst, 1998). How polymerases trade speed against accuracy, and what the energy spent on proofreading can buy at best (Hopfield, 1974), is an active part of the physics of systems out of equilibrium.',
          primary: [
            'Watson and Crick, Nature 171, 737 (1953)',
            'Meselson and Stahl, Proc. Natl Acad. Sci. USA 44, 671 (1958)',
            'Zimm and Bragg, J. Chem. Phys. 31, 526 (1959)',
            'SantaLucia, Proc. Natl Acad. Sci. USA 95, 1460 (1998)',
            'Crick, Barnett, Brenner and Watts-Tobin, Nature 192, 1227 (1961)',
            'Nirenberg and Matthaei, Proc. Natl Acad. Sci. USA 47, 1588 (1961)',
            'Crick, J. Mol. Biol. 38, 367 (1968)',
            'Hopfield, Proc. Natl Acad. Sci. USA 71, 4135 (1974)',
            'Freeland and Hurst, J. Mol. Evol. 47, 238 (1998)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 43. Powering a cell ─────────────────────────
  (function () {
    // >>> core43 (pure numbers, no three.js: the node tests run this block as it stands)
    var R_GAS = 8.314, FARADAY = 96485;  // J/(mol·K), C/mol
    var T_CELL = 298;                    // K: the standard values below are quoted at 25 °C
    var RT = R_GAS * T_CELL;             // 2478 J/mol
    // Volts per pH unit at temperature T: 2.303·RT/F.
    function voltsPerPH(T) { return Math.LN10 * R_GAS * T / FARADAY; }
    var Z_PH = voltsPerPH(T_CELL);       // 0.0591 V
    var DG0_ATP = 30500;                 // J/mol: standard cost of ADP + P_i → ATP at pH 7 (hydrolysis gives −30.5 kJ/mol)
    // Proton-motive force in mV. psi = ψ_out − ψ_in in mV, dpH = pH_in − pH_out. Positive: protons are driven inward.
    function pmf(psi, dpH) { return psi + 1000 * Z_PH * dpH; }
    // Cost of making one mole of ATP, J/mol. logQ = log₁₀ of [ATP]/([ADP][P_i]) in 1/M.
    function costATP(logQ) { return DG0_ATP + RT * Math.LN10 * logQ; }
    // The proton-motive force (mV) at which a ring of n subunits stalls: n protons make 3 ATP.
    function stallPmf(n, logQ) { return 1000 * 3 * costATP(logQ) / (n * FARADAY); }
    // Drive per proton in units of RT: (F·Δp − 3·ΔG_ATP/n)/RT. Positive runs the motor forward.
    function drive(dp, n, logQ) { return (FARADAY * dp / 1000 - 3 * costATP(logQ) / n) / RT; }
    // Model rates. A biased stepper: one proton turns the ring by 1/n of a turn.
    // Detailed balance fixes the ratio forward/backward = e^x. LOAD_SHARE splits x between the two rates.
    // A slowest step that does not feel the load (W_CAP turns per second) caps both rates by the same factor,
    // so the ratio and the stall point stay exact.
    var LOAD_SHARE = 0.5;
    var W_0 = 20;                        // turns per second each way at stall, before the cap (model value)
    var W_CAP = 100;                     // turns per second: the speed limit (model value, the size of measured rates)
    function stepRates(dp, n, logQ, out) {
      var x = drive(dp, n, logQ);
      var f = n * W_0 * Math.exp(LOAD_SHARE * x), b = n * W_0 * Math.exp(-(1 - LOAD_SHARE) * x);
      var cap = 1 / (1 + (f + b) / (n * W_CAP));
      out.x = x;
      out.kf = f * cap;                  // protons per second inward (making ATP)
      out.kb = b * cap;                  // protons per second outward (burning ATP)
      return out;
    }
    // Net turns per second; positive makes ATP.
    var tmpRates = { x: 0, kf: 0, kb: 0 };
    function turnRate(dp, n, logQ) { stepRates(dp, n, logQ, tmpRates); return (tmpRates.kf - tmpRates.kb) / n; }
    // Number of events in a time dt at rate k (Poisson), for the small means of one frame.
    function poisson(mean, rnd) {
      if (!(mean > 0)) return 0;
      if (mean > 30) return Math.max(0, Math.round(mean + Math.sqrt(mean) * (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508));
      var L = Math.exp(-mean), k = 0, p = rnd();
      while (p > L) { k++; p *= rnd(); }
      return k;
    }
    // <<< core43

    var YM = 3.0, TH = 0.7;              // m: mid-plane and thickness of the membrane
    var XS = 1.0, XP = -3.2;             // m: axis of the ATP synthase; the pump
    var YH = YM + 2.35;                  // m: centre of the head
    var SLOW = 50;                       // the scene turns 50 times slower than the model's real scale
    var MV_PER_H = 1;                    // mV that one proton takes from the gradient when the pump is off (a small model membrane)
    var NIN = 12, NPR = 140;             // protons drawn inside; room for all of them
    var NTR = 12, NEV = 8;               // protons in transit through the motor; ATP events on show
    var T_TR = 0.45, T_EV = 1.3;         // s
    var G_X = -4.6, G_Z = 1.4, G_Y0 = 4.0, G_H = 2.6, G_MAX = 400;       // the Δp gauge
    var NPL = 96;
    var NEAR = 1.5;                      // turns per second: below this the motor counts as near stall
    var RINGS = [8, 10, 14], RING_HEX = [C.sky, C.amber, C.mint];
    var STATE_HEX = [C.steel, C.sky, C.amber];
    // Where ADP and phosphate come from, the working site on the head, and where ATP goes.
    var PT_R = [XS + 2.6, YH + 0.9, 1.25], PT_S = [XS + 0.8, YH, 1.25], PT_L = [XS - 2.4, YH + 1.1, 1.25];

    var controls = [
      { key: 'psi', label: 'Membrane voltage Δψ (outside positive)', plain: 'Electric push on the protons', lvl: 1, min: 0, max: 250, step: 5, value: 150, unit: 'mV' },
      { key: 'dpH', label: 'ΔpH (inside less acid than outside)', plain: 'How much more acid the outside is', lvl: 2, min: 0, max: 2, step: 0.05, value: 0.75, unit: '' },
      { key: 'atp', label: 'log₁₀ of [ATP]/([ADP][P_i]), in 1/M', plain: 'How much ATP the cell already holds', lvl: 3, min: 1, max: 6, step: 0.1, value: 3.5, unit: '' },
      { key: 'ring', label: 'Subunits in the rotor ring', plain: 'Size of the rotor ring', lvl: 2, type: 'select', value: '10', options: [
        { value: '8', label: '8 (animal mitochondria)' }, { value: '10', label: '10 (yeast, E. coli)' }, { value: '14', label: '14 (spinach chloroplasts)' }] },
      { key: 'pump', label: 'Pump on: the gradient is held', plain: 'Keep pumping protons out', lvl: 1, type: 'toggle', value: true }
    ];

    var s = { n: 0, psiSl: NaN, phSl: NaN, pump: null, dp: 194, dpSet: 194, logQ: 3.5, steps: 0, th: 0, atpPrev: 0, made: 0,
      w: 0, x: 0, t: 0, lab: 0, pumpPh: 0, nOut: 60, psiNow: 150, beta: [-1, -1, -1], R: 0.5 };
    var rates = { x: 0, kf: 0, kb: 0 };
    var px = new Float32Array(NPR), py = new Float32Array(NPR), pz = new Float32Array(NPR);
    var trU = new Float32Array(NTR), trK = new Int8Array(NTR), evT = new Float32Array(NEV), evK = new Int8Array(NEV);
    var plX = new Float32Array(NPL), plY = [new Float32Array(NPL), new Float32Array(NPL), new Float32Array(NPL)], dRows = [];
    var built = false;
    var rotor, ring, riders, foot, aSub, betas = [], protons, transit, pumpBeads, mols, gaugeFill, gaugeStall;
    var labState, labGauge, labStall, labSum, labCount;

    function ringOf(p) { var n = parseInt(p.ring, 10); return n === 8 || n === 14 ? n : 10; }
    function wrap(a) { a = a % TAU; return a < 0 ? a + TAU : a; }

    // Everything that depends on the ring size.
    function layoutRing(n) {
      s.n = n;
      s.R = 0.051 * n;
      var rm = ring.instanceMatrix.array, rc = ring.instanceColor.array, j;
      for (j = 0; j < 14; j++) {
        var a = j * TAU / n, on = j < n ? 1 : 0;
        // A unit cylinder: radius 0.15 across, 0.95 tall.
        var k = j * 16;
        rm[k] = 0.15 * on; rm[k + 1] = 0; rm[k + 2] = 0; rm[k + 3] = 0;
        rm[k + 4] = 0; rm[k + 5] = 0.95 * on; rm[k + 6] = 0; rm[k + 7] = 0;
        rm[k + 8] = 0; rm[k + 9] = 0; rm[k + 10] = 0.15 * on; rm[k + 11] = 0;
        rm[k + 12] = s.R * Math.cos(a); rm[k + 13] = 0; rm[k + 14] = s.R * Math.sin(a); rm[k + 15] = 1;
        putRGB(rc, j, j === 0 ? C.coral : j % 2 ? C.amber : 0xd98f2b);
      }
      ring.instanceMatrix.needsUpdate = true;
      ring.instanceColor.needsUpdate = true;
      foot.scale.set(s.R + 0.1, 1, s.R + 0.1);
      // The stator block reaches from the ring out to the side stalk.
      var right = XS - s.R - 0.17, left = XS - 1.55;
      aSub.scale.x = right - left;
      aSub.position.x = (right + left) / 2;
      s.steps = 0; s.th = 0; s.atpPrev = 0; s.made = 0;
      s.beta[0] = s.beta[1] = s.beta[2] = -1;
      for (j = 0; j < NTR; j++) trU[j] = -1;
      for (j = 0; j < NEV; j++) evT[j] = -1;
    }
    function spawnTransit(kind) {
      for (var j = 0; j < NTR; j++) if (trU[j] < 0) { trU[j] = 0; trK[j] = kind; return; }
    }
    function spawnEvent(kind) {
      for (var j = 0; j < NEV; j++) if (evT[j] < 0) { evT[j] = 0; evK[j] = kind; return; }
    }
    function scatter(j) {
      var inside = j < NIN;
      px[j] = -4.9 + 9.8 * Math.random();
      pz[j] = -1.0 + 2.0 * Math.random();
      py[j] = inside ? YM + 0.55 + 1.35 * Math.random() : 0.3 + (YM - 0.85) * Math.random();
    }

    function step(dt) {
      var n = s.n, j;
      stepRates(s.dp, n, s.logQ, rates);
      var nf = poisson(rates.kf / SLOW * dt, Math.random), nb = poisson(rates.kb / SLOW * dt, Math.random), net = nf - nb;
      s.steps += net;
      if (!s.pump) s.dp = clamp(s.dp - MV_PER_H * net, 0, 600);
      if (nf > 0) { spawnTransit(0); spawnTransit(1); }
      if (nb > 0) { spawnTransit(2); spawnTransit(3); }
      // One ATP for every third of a turn.
      var atp = Math.floor(s.steps * 3 / n + 1e-9);
      if (atp > s.atpPrev) spawnEvent(0); else if (atp < s.atpPrev) spawnEvent(1);
      s.made += atp - s.atpPrev;
      s.atpPrev = atp;
      s.th += (s.steps * TAU / n - s.th) * Math.min(1, 12 * dt);
      for (j = 0; j < NTR; j++) if (trU[j] >= 0) { trU[j] += dt / T_TR; if (trU[j] >= 1) trU[j] = -1; }
      for (j = 0; j < NEV; j++) if (evT[j] >= 0) { evT[j] += dt / T_EV; if (evT[j] >= 1) evT[j] = -1; }
      // The pump works as fast as the motor drains, plus a little for the leaks.
      if (s.pump) s.pumpPh = (s.pumpPh + (0.3 + 0.12 * Math.abs(rates.kf - rates.kb) / SLOW) * dt) % 1;
      // Protons jiggle in their compartments.
      var sd = 1.1 * Math.sqrt(dt), top = YM - 0.55;
      for (j = 0; j < NPR; j++) {
        px[j] += sd * (Math.random() + Math.random() - 1);
        py[j] += sd * (Math.random() + Math.random() - 1);
        pz[j] += sd * (Math.random() + Math.random() - 1);
        if (px[j] < -4.9) px[j] = -9.8 - px[j]; else if (px[j] > 4.9) px[j] = 9.8 - px[j];
        if (pz[j] < -1) pz[j] = -2 - pz[j]; else if (pz[j] > 1) pz[j] = 2 - pz[j];
        if (j < NIN) { if (py[j] < YM + 0.55) py[j] = 2 * (YM + 0.55) - py[j]; else if (py[j] > YM + 1.9) py[j] = 2 * (YM + 1.9) - py[j]; }
        else if (py[j] < 0.3) py[j] = 0.6 - py[j]; else if (py[j] > top) py[j] = 2 * top - py[j];
      }
    }

    function lerp3(arr, k, a, b, u, r) { putBall(arr, k, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + 0.35 * Math.sin(Math.PI * u), a[2] + (b[2] - a[2]) * u, r); }
    function due(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return false;
      s.lab = 0.12;
      return true;
    }
    function draw(dt) {
      var n = s.n, j, u;
      rotor.rotation.y = s.th;
      // Protons riding on the ring. The subunit that faces the stator has just let its proton go.
      var rd = riders.instanceMatrix.array;
      for (j = 0; j < 14; j++) {
        var a = j * TAU / n, gap = Math.abs(wrap(a - s.th) - Math.PI) < Math.PI / n;
        putBall(rd, j, (s.R + 0.17) * Math.cos(a), 0, (s.R + 0.17) * Math.sin(a), j < n && !gap ? 0.07 : 0);
      }
      riders.instanceMatrix.needsUpdate = true;
      // The three working sites of the head: empty, holding ADP and phosphate, holding ATP.
      for (j = 0; j < 3; j++) {
        var st = Math.floor(wrap(s.th - j * TAU / 3) / (TAU / 3)) % 3;
        if (st !== s.beta[j]) {
          s.beta[j] = st;
          betas[j].material.color.setHex(STATE_HEX[st]);
          betas[j].material.emissive.setHex(STATE_HEX[st]);
        }
      }
      // The crowd of protons: more outside when the gradient is steep.
      var want = clamp(Math.round(14 + 0.28 * s.dp), 4, NPR - NIN), pm = protons.instanceMatrix.array;
      s.nOut = want;
      for (j = 0; j < NPR; j++) putBall(pm, j, px[j], py[j], pz[j], j < NIN + want ? 0.055 : 0);
      protons.instanceMatrix.needsUpdate = true;
      // Protons passing through the motor: in by the lower channel of the stator, out by the upper one.
      var tm = transit.instanceMatrix.array, xa = XS - s.R - 0.36;
      for (j = 0; j < NTR; j++) {
        u = trU[j];
        if (u < 0) { putBall(tm, j, 0, 0, 0, 0); continue; }
        var k = trK[j], y = k === 0 ? YM - 1.2 + 1.0 * u : k === 1 ? YM + 0.2 + 1.0 * u : k === 2 ? YM + 1.2 - 1.0 * u : YM - 0.2 - 1.0 * u;
        putBall(tm, j, xa + (k === 1 || k === 2 ? 0.14 : -0.14), y, 0.45, 0.075 * Math.sin(Math.PI * clamp(u, 0.03, 0.97)) + 0.02);
      }
      transit.instanceMatrix.needsUpdate = true;
      var pb = pumpBeads.instanceMatrix.array;
      for (j = 0; j < 4; j++) {
        u = (s.pumpPh + j / 4) % 1;
        putBall(pb, j, XP + 0.15 * Math.sin(TAU * u), YM + 1.25 - 2.5 * u, 0.7, s.pump ? 0.075 : 0);
      }
      pumpBeads.instanceMatrix.needsUpdate = true;
      // ATP being made (ADP and phosphate come in from the right, ATP leaves to the left) or burnt (the reverse).
      var mm = mols.instanceMatrix.array;
      for (j = 0; j < NEV; j++) {
        u = evT[j];
        var inn = u < 0 ? -1 : clamp(u / 0.45, 0, 1), out = u < 0 ? -1 : clamp((u - 0.55) / 0.45, 0, 1), made = evK[j] === 0;
        if (u < 0) { putBall(mm, 3 * j, 0, 0, 0, 0); putBall(mm, 3 * j + 1, 0, 0, 0, 0); putBall(mm, 3 * j + 2, 0, 0, 0, 0); continue; }
        var pair = made ? (u < 0.55 ? 1 : 0) : (u >= 0.5 ? 1 : 0), whole3 = made ? (u >= 0.5 ? 1 : 0) : (u < 0.55 ? 1 : 0);
        var up = made ? inn : 1 - out, ua = made ? out : 1 - inn;      // 0 at the far point, 1 at the site (pair); 0 at the site, 1 far (ATP)
        lerp3(mm, 3 * j, PT_R, PT_S, up, pair * 0.13 * Math.min(1, 4 * (made ? u + 0.05 : 1.05 - u)));
        putBall(mm, 3 * j + 1, PT_R[0] + (PT_S[0] - PT_R[0]) * up + 0.2, PT_R[1] + (PT_S[1] - PT_R[1]) * up + 0.35 * Math.sin(Math.PI * up) + 0.14, PT_R[2], pair * 0.08);
        lerp3(mm, 3 * j + 2, PT_S, PT_L, ua, whole3 * 0.16 * Math.min(1, 4 * (made ? 1.05 - u : u + 0.05)));
      }
      mols.instanceMatrix.needsUpdate = true;
      // The gauge.
      var gh = G_H * clamp(s.dp / G_MAX, 0.004, 1), stall = stallPmf(n, s.logQ);
      gaugeFill.scale.y = gh;
      gaugeFill.position.y = G_Y0 + gh / 2;
      gaugeStall.position.y = G_Y0 + G_H * clamp(stall / G_MAX, 0, 1);
      labStall.position.y = gaugeStall.position.y;
      if (!due(dt)) return;
      var w = s.w;
      setText(labState, Math.abs(w) < NEAR ? 'near stall: steps forward and back almost balance'
        : w > 0 ? 'forward: protons flow in, ATP is made' : 'backward: ATP is burnt, protons are pumped out');
      setText(labGauge, 'Δp ' + fmt(s.dp, 0) + ' mV');
      setText(labStall, 'stall ' + fmt(stall, 0));
      var share = s.dpSet > 0 ? s.psiNow / s.dpSet : 1;
      setText(labSum, 'Δψ ' + fmt(s.dp * share, 0) + ' mV + 59 mV × ΔpH ' + fmt(s.dp * (1 - share) / (1000 * Z_PH), 2) + ' = Δp ' + fmt(s.dp, 0) + ' mV');
      setText(labCount, s.made >= 0 ? 'ATP made here: ' + s.made : 'ATP burnt here: ' + (-s.made));
    }

    // Apply the controls.
    function sync(p, force) {
      var n = ringOf(p), psi = clamp(num(p.psi, 150), 0, 250), ph = clamp(num(p.dpH, 0.75), 0, 2), pump = !!p.pump;
      if (force || n !== s.n) layoutRing(n);
      s.logQ = clamp(num(p.atp, 3.5), 1, 6);
      s.dpSet = pmf(psi, ph);
      s.psiNow = psi;
      // With the pump on the sliders are the gradient. With it off they only set where the gradient starts from.
      if (force || pump || pump !== s.pump || psi !== s.psiSl || ph !== s.phSl) s.dp = s.dpSet;
      s.pump = pump; s.psiSl = psi; s.phSl = ph;
      s.w = turnRate(s.dp, s.n, s.logQ);
      s.x = drive(s.dp, s.n, s.logQ);
    }
    function reset(p) {
      if (!built) return;
      sync(p, true);
      s.t = 0; s.lab = 0;
      for (var j = 0; j < NPR; j++) scatter(j);
      draw(0);
    }

    PW.addStation({
      n: 43,
      title: 'Powering a cell',
      tagline: 'A turbine driven by protons',
      hook: 'A tiny turbine makes the cell\'s fuel. What makes it stop, then spin backward?',
      readoutCore: 2,
      quest: [
        { ask: 'Make the turbine stop: lower the electric push, or switch the pump off and wait.',
          done: function () { return built && Math.abs(s.w) < 4.5; },
          win: 'It stops when the push of the protons only just pays for making the fuel.' },
        { ask: 'Now lower the electric push much further.',
          done: function () { return built && s.w < -15; },
          win: 'It runs in reverse: it burns its own fuel and pumps protons back out. One machine, both ways.' }
      ],
      bet: {
        options: ['A weaker proton push', 'Its parts wearing out', 'Too many protons rushing'],
        right: 0,
        miss: 'Many expect it to wear out or jam. It stops when the proton push just pays for the fuel; weaker still, it runs backward.'
      },
      notYet: 'This turbine never slips. But how can one molecule turn fuel into steady motion while water molecules batter it?',
      notYetAt: 44,
      tasks: [
        // No prediction: the stall value goes as one over the ring size (196, 157 and 112 mV), a clean ratio, but the
        // graph prints all three at every setting and the gauge prints the present one.
        // Boundary: can a weak gradient still make ATP? Judged on the numbers as the readout rounds them. With the
        // ATP level at its default (3.5; the slider is level 3) only the ring of 14 does it: at ΔpH 0.75 it makes
        // 20 ATP per second at 80 mV (Δp 124 mV) and 29 at 85 mV (Δp 129 mV), 37 at 90 mV (134 mV: too high). The
        // ring of 10 stalls at 157 mV and the ring of 8 at 196 mV, so below 130 mV both burn ATP. In Expert a lower
        // ATP level is a second way.
        { text: 'Keep the pump on. Make at least 20 ATP per second from a proton-motive force Δp of 130 mV or less.',
          hint: 'At a low Δp each proton brings less energy. Ask which ring gathers more protons for each ATP.',
          done: function () { return built && s.pump === true && Math.round(s.dp) <= 130 && s.w > 0 && Math.round(3 * s.w) >= 20; },
          none: function () {
            if (!built) return '';
            if (s.pump === false) return 'The pump is off, so the gradient is running down: switch it on.';
            if (Math.round(s.dp) > 130) return 'Δp is ' + fmt(s.dp, 0) + ' mV, above 130: lower Membrane voltage Δψ or ΔpH.';
            if (!(s.w > 0)) return 'At this Δp this ring makes no ATP: Δp is at or below its stall value.';
            if (Math.round(3 * s.w) < 20) return 'Only ' + fmt(3 * s.w, 0) + ' ATP per second here: not yet 20.';
            return '';
          },
          at: { psi: 85, dpH: 0.75, ring: '14', pump: true },
          say: 'A weak gradient still pays for ATP when enough protons share the cost: a ring of 14 spends 4.67 on each ATP, a ring of 10 only 3.33.' }
      ],
      // Numbers from the readout at the defaults: Δp 194 mV = 18.8 kJ/mol per proton, 3.33 protons per ATP, ATP
      // needs 50.5 kJ/mol; the gauge and the graph give the stall at 157 mV for the ring of 10.
      why: {
        q: 'With its ring of 10 the turbine stalls at Δp = 157 mV, though protons still push inward. Why does it stop there?',
        options: [
          'Friction: a push below 157 mV is too weak to turn it',
          'One proton then brings less energy than one ATP costs',
          'The protons spent on one ATP bring exactly its cost'
        ],
        answer: 2,
        because: [
          'It is not friction: below 157 mV the rotor does not stick, it turns the other way. Stall is a balance of energies, not a jam.',
          'True, but true at 194 mV too: one proton brings 18.8 kJ/mol and an ATP costs 50.5, yet the motor runs. Protons pay as a team.',
          'Yes. Each ATP takes 3.33 protons. At 157 mV they bring 50.5 kJ/mol, just what the ATP costs, so steps forward and back are equally likely.'
        ]
      },
      level: 'Upper-division',
      law: 'Δp = Δψ + (2.303RT/F)·ΔpH',
      text: 'Burning food pumps protons across a membrane. They flow back through a turbine, ATP synthase. Each proton turns the ring one notch, and every third of a turn the head makes one ATP. Weaken the gradient and the motor stalls. Weaken it more and it runs backward, burning ATP.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 }), i;

        // The membrane: a see-through slab with a row of lipid heads along each face.
        var slabMat = PW.mat(C.paper, { opacity: 0.22, rough: 0.5 });
        slabMat.depthWrite = false;
        at(g, box(10.2, TH, 2.4, slabMat), 0, YM, 0);
        var heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), PW.mat(0xe7c27a, { emissive: 0.35, rough: 0.5 }), 204);
        for (i = 0; i < 204; i++) {
          var row = i % 4, col = Math.floor(i / 4);
          m4.makeTranslation(-5.0 + 0.2 * col, YM + (row % 2 ? 0.3 : -0.3), row < 2 ? 1.2 : -1.2);
          heads.setMatrixAt(i, m4);
        }
        heads.frustumCulled = false;
        g.add(heads);
        text(g, 'inside (matrix): few H⁺, negative', 3.3, YM + 0.78, 0, 0.22, css(C.steel));
        text(g, 'outside: crowded with H⁺, positive', 1.7, 1.2, 1.3, 0.22, css(C.steel));

        // Protons.
        var bright = new THREE.MeshBasicMaterial({ color: 0xd6f1ff });
        protons = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), bright, NPR);
        transit = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), NTR);
        pumpBeads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), 4);
        [protons, transit, pumpBeads].forEach(function (o) { o.frustumCulled = false; g.add(o); });

        // The pump: the respiratory chain, drawn as one body.
        var pumpMat = PW.mat(C.violet, { emissive: 0.3, rough: 0.5, opacity: 0.88 });
        var pump = at(g, box(1.2, 1.5, 1.3, pumpMat), XP, YM, 0);
        at(g, ball(0.5, pumpMat), XP + 0.35, YM + 0.95, 0);
        at(g, ball(0.42, pumpMat), XP - 0.25, YM - 0.9, 0);
        text(g, 'respiratory chain: the pump', XP + 0.1, 1.5, 1.3, 0.24, css(C.violet));
        text(g, 'driven by electrons from food', XP + 0.1, 1.17, 1.3, 0.2, css(C.steel));

        // ── ATP synthase ──
        // The rotor: the ring in the membrane, the stalk, and a knob that shows it turning.
        rotor = new THREE.Group();
        rotor.position.set(XS, YM, 0);
        g.add(rotor);
        var solid = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05, emissive: 0x2a1c08 });
        ring = crowd(new THREE.CylinderGeometry(1, 1, 1, 14), solid, 14);
        riders = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), 14);
        riders.frustumCulled = false;
        var rotMat = PW.mat(C.coral, { emissive: 0.4, rough: 0.5 });
        foot = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.12, 20), rotMat);
        foot.position.y = 0.53;
        var stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 2.3, 12), rotMat);
        stalk.position.y = 1.65;
        stalk.rotation.z = 0.07;
        var knob = ball(0.2, rotMat, 12);
        knob.position.set(0.3, 1.0, 0);
        rotor.add(ring, riders, foot, stalk, knob);
        // The stator: a block beside the ring with the two half-channels, a side stalk, and an arm that holds the head still.
        var statMat = PW.mat(C.sky, { emissive: 0.3, rough: 0.5 });
        aSub = at(g, box(1, 0.95, 0.8, statMat), XS - 1.1, YM, 0);
        rod(g, XS - 1.42, YM + 0.3, YH + 1.0, 0, 0.09, statMat);
        at(g, box(1.42, 0.14, 0.2, statMat), XS - 0.71, YH + 1.0, 0);
        at(g, ball(0.28, statMat, 12), XS, YH + 0.82, 0);
        // The head: three working lobes, three spacers between them. It does not turn.
        var spacer = PW.mat(C.paper, { emissive: 0.2, rough: 0.6 });
        for (i = 0; i < 6; i++) {
          var ang = i * TAU / 6 + 0.35, lobe = ball(i % 2 ? 0.42 : 0.5, i % 2 ? spacer : PW.mat(C.steel, { emissive: 0.45, rough: 0.5 }));
          lobe.scale.y = 1.3;
          at(g, lobe, XS + 0.62 * Math.cos(ang), YH, 0.62 * Math.sin(ang));
          if (i % 2 === 0) betas.push(lobe);
        }
        text(g, 'ATP synthase', XS, YH + 1.5, 0, 0.26, css(C.amber));
        text(g, 'rotor ring', XS + 1.45, YM - 0.62, 0.9, 0.2, css(C.amber));
        STATE_HEX.forEach(function (hex, k) {
          text(g, ['site empty', 'holds ADP + P_i', 'holds ATP'][k], XS + 2.3, YH - 0.5 - 0.3 * k, 0, 0.2, css(hex));
        });
        labCount = text(g, '', XS + 2.3, YH - 0.12, 0, 0.22, css(C.amber));

        // ADP, phosphate and ATP on their way.
        mols = crowd(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, emissive: 0x1c1c1c }), 3 * NEV);
        for (i = 0; i < NEV; i++) { mols.setColorAt(3 * i, tint.setHex(C.sky)); mols.setColorAt(3 * i + 1, tint.setHex(C.paper)); mols.setColorAt(3 * i + 2, tint.setHex(C.amber)); }
        g.add(mols);
        text(g, 'ADP + P_i', PT_R[0] + 0.2, PT_R[1] + 0.42, PT_R[2], 0.22, css(C.sky));
        text(g, 'ATP', PT_L[0], PT_L[1] + 0.42, PT_L[2], 0.22, css(C.amber));

        // A gauge for the proton-motive force, with the stall point marked.
        at(g, box(0.5, G_H + 0.2, 0.06, dark), G_X, G_Y0 + G_H / 2, G_Z - 0.08);
        var gaugePost = rod(g, G_X, 0, G_Y0 - 0.1, G_Z - 0.08, 0.04, steel);
        gaugeFill = at(g, box(0.26, 1, 0.1, PW.mat(C.sky, { emissive: 0.6 })), G_X, G_Y0 + 0.5, G_Z);
        gaugeStall = at(g, box(0.46, 0.04, 0.14, PW.mat(C.coral, { emissive: 0.8 })), G_X, G_Y0 + 1, G_Z);
        var gt = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.02, 0.05), PW.mat(C.paper, { emissive: 0.8 }), 5);
        for (i = 0; i < 5; i++) {
          m4.makeTranslation(G_X - 0.22, G_Y0 + G_H * i / 4, G_Z);
          gt.setMatrixAt(i, m4);
          if (i % 2 === 0) text(g, String(i * 100), G_X - 0.55, G_Y0 + G_H * i / 4, G_Z, 0.18, css(C.steel));
        }
        gt.frustumCulled = false;
        g.add(gt);
        labGauge = text(g, '', G_X + 0.1, G_Y0 + G_H + 0.4, G_Z, 0.24, css(C.sky));
        labStall = text(g, '', G_X + 0.72, G_Y0 + 1, G_Z, 0.18, css(C.coral));
        labSum = text(g, '', 1.2, 0.42, 1.6, 0.22, css(C.sky));
        labState = text(g, '', 0, 7.5, 0, 0.28);
        this.anchors = { pump: pump, stator: aSub, headLobe: betas[0], rotorFoot: foot };     // voyage: what travels on
        this.voyageStands = [gaugePost];

        built = true;
        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        sync(p, false);
        if (!(dt > 0)) dt = 0;
        s.t += dt;
        if (dt > 0) step(dt);
        s.w = turnRate(s.dp, s.n, s.logQ);
        s.x = drive(s.dp, s.n, s.logQ);
        draw(dt);
      },
      readout: function () {
        var n = s.n, cost = costATP(s.logQ) / 1000, perH = FARADAY * s.dp / 1e6, w = s.w, share = s.dpSet > 0 ? s.psiNow / s.dpSet : 1;
        return [
          ['Rotation', (Math.abs(w) < 0.05 ? 'stalled' : (Math.abs(w) < NEAR ? 'near stall, ' : '') + (w > 0 ? 'forward' : 'backward')) + ': ' +
            fmt(Math.abs(w) / SLOW, 2) + ' turns/s here, ' + fmt(Math.abs(w), 1) + ' turns/s at real scale (model)'],
          ['ATP', (w >= 0 ? 'made: ' : 'burnt: ') + fmt(3 * Math.abs(w), 0) + ' per second at real scale; ' + s.nOut + ' protons drawn outside, ' + NIN + ' inside'],
          ['Proton-motive force Δp', fmt(s.dp, 0) + ' mV = ' + fmt(perH, 1) + ' kJ/mol per proton' +
            (s.pump ? '' : '; pump off, so now Δψ ' + fmt(s.dp * share, 0) + ' mV and ΔpH ' + fmt(s.dp * (1 - share) / (1000 * Z_PH), 2))],
          ['Cost of making ATP, ΔG_ATP', fmt(cost, 1) + ' kJ/mol'],
          ['Protons per ATP, n/3', fmt(n / 3, 2) + ': they offer ' + fmt(perH * n / 3, 1) + ' kJ/mol, ATP needs ' + fmt(cost, 1)]
        ];
      },
      data: function () {
        for (var k = 0; k < 3; k++) for (var i = 0; i < NPL; i++) { plX[i] = 400 * i / (NPL - 1); plY[k][i] = turnRate(plX[i], RINGS[k], s.logQ); }
        return { title: 'Rotation rate against proton-motive force',
          cols: ['proton-motive force (mV)', 'ring of 8 (turns per second)', 'ring of 10 (turns per second)', 'ring of 14 (turns per second)'],
          rows: fillRows(dRows, NPL, [plX, plY[0], plY[1], plY[2]]) };
      },
      panel: {
        title: 'Rotation rate against proton-motive force',
        draw: function (ctx, w, h) {
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 400, ymin: -100, ymax: 100, xLabel: 'proton-motive force Δp (mV)', yLabel: 'turns per second', xTicks: 4, yTicks: 4 });
          var i, k;
          for (k = 0; k < 3; k++) {
            for (i = 0; i < NPL; i++) { plX[i] = 400 * i / (NPL - 1); plY[k][i] = turnRate(plX[i], RINGS[k], s.logQ); }
            PW.plotLine(ctx, ax, plX, plY[k], css(RING_HEX[k]), RINGS[k] === s.n ? 2.6 : 1.2);
          }
          for (k = 0; k < 3; k++) {
            var st = stallPmf(RINGS[k], s.logQ);
            dot(ctx, ax.X(st), ax.Y(0), RINGS[k] === s.n ? 4.5 : 3, css(RING_HEX[k]), RINGS[k] !== s.n);
            // The ring size written at its stall dot: 8 and 14 share a colour under blue-yellow colour blindness.
            note(ctx, String(RINGS[k]), ax.X(st), ax.Y(0) + 11, css(RING_HEX[k]), 'center');
            note(ctx, RINGS[k] + ' subunits: stall ' + fmt(st, 0) + ' mV', ax.x1 - 5, ax.y1 - 36 + 13 * k, css(RING_HEX[k]), 'right');
          }
          note(ctx, 'makes ATP', ax.x0 + 6, ax.y0 + 10, MUTED);
          note(ctx, 'burns ATP', ax.x0 + 6, ax.Y(0) + 12, MUTED);
          dot(ctx, ax.X(clamp(s.dp, 0, 400)), ax.Y(clamp(s.w, -100, 100)), 5, css(C.white));
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\Delta p = \Delta\psi + \frac{2.303\,RT}{F}\,\Delta\mathrm{pH}, \qquad \Delta\psi = \psi_{\text{out}} - \psi_{\text{in}}, \quad \Delta\mathrm{pH} = \mathrm{pH}_{\text{in}} - \mathrm{pH}_{\text{out}}`,
            note: 'The proton-motive force: a voltage part and a concentration part, 59 mV per pH unit at 298 K. With these signs a positive Δp drives protons inward. Many books write Δψ − (2.303RT/F)ΔpH with ΔpH taken as outside minus inside: the same thing.' },
          { tex: String.raw`\Delta G_{\mathrm{H^+}} = -F\,\Delta p, \qquad \Delta G = -nF\,\Delta p \ \ \text{for } n \text{ protons}`,
            note: 'Free energy of protons that flow inward, per mole. F is the charge of a mole of protons.' },
          { tex: String.raw`\Delta G_{\text{ATP}} = \Delta G^{\circ\prime} + RT\ln\frac{[\mathrm{ATP}]}{[\mathrm{ADP}][\mathrm{P_i}]}, \qquad \Delta G^{\circ\prime} = +30.5\ \text{kJ/mol}`,
            note: 'The cost of making ATP from ADP and phosphate. Splitting ATP gives the same amount back: −30.5 kJ/mol at standard concentrations, about −50 kJ/mol in a cell.' },
          { tex: String.raw`\frac{n}{3}\,F\,\Delta p \;\ge\; \Delta G_{\text{ATP}} \qquad\Longrightarrow\qquad \Delta p_{\text{stall}} = \frac{3\,\Delta G_{\text{ATP}}}{nF}`,
            note: 'A ring of n subunits passes n protons per turn and makes 3 ATP per turn. The motor runs forward only above the stall value.' },
          { tex: String.raw`\frac{k_+}{k_-} = e^{x}, \qquad x = \frac{F\,\Delta p - 3\,\Delta G_{\text{ATP}}/n}{RT}`,
            note: 'Detailed balance for one proton step: the ratio of forward to backward steps is fixed by the free energy the step releases.' },
          { tex: String.raw`\omega = \frac{2\,\omega_0\sinh(x/2)}{1 + (2\omega_0/\omega_{\text{cap}})\cosh(x/2)}`,
            note: 'The island\'s rate law, a model: turns per second with ω₀ = 20 and a speed limit ω_cap = 100. It is zero at stall and odd in x.' }
        ],
        derive: [
          String.raw`In 1961 Peter Mitchell proposed that the energy of burnt food is not handed to ATP by a chemical go-between. The respiratory chain uses it to pump protons out across a membrane that protons cannot cross. The gradient stores the energy, and a second machine, ATP synthase, spends it.`,
          String.raw`Moving one mole of protons inward releases two kinds of energy. Electrical: the charge \(F\) falls through the voltage \( \Delta\psi \). Chemical: the protons go from high to low concentration, \( RT\ln([\mathrm{H^+}]_{\text{out}}/[\mathrm{H^+}]_{\text{in}}) = 2.303\,RT\,\Delta\mathrm{pH} \). Divide the sum by \(F\) to get a voltage: \( \Delta p = \Delta\psi + (2.303RT/F)\,\Delta\mathrm{pH} \). At 298 K the factor is 59.1 mV per pH unit. The default, 150 mV and 0.75 pH units, gives \( \Delta p = 194 \) mV, or \( F\Delta p = 18.8 \) kJ/mol per proton.`,
          String.raw`Making ATP costs \( \Delta G_{\text{ATP}} = \Delta G^{\circ\prime} + RT\ln([\mathrm{ATP}]/[\mathrm{ADP}][\mathrm{P_i}]) \). The standard value is 30.5 kJ/mol. A cell keeps ATP high and ADP low, a ratio near \(10^{3.5}\) per mol/L here, which adds \( 5.7 \times 3.5 = 20 \) kJ/mol: about 50 kJ/mol in all. One proton brings 18.8 kJ/mol, so no single proton can pay for an ATP. Three or more must work together.`,
          String.raw`The synthase does this with a gear. In the membrane sits a ring of \(n\) identical subunits. A proton enters a half-channel in the stator, binds one subunit, rides the ring almost all the way round and leaves by a second half-channel on the other side. Each proton turns the ring by \(360^\circ/n\). The ring turns a bent stalk inside the head, which has three working sites. Each third of a turn pushes one site through the cycle empty, loaded, ATP made (Boyer's binding-change mechanism). So one turn costs \(n\) protons and gives 3 ATP: \(n/3 = 2.7\), \(3.3\) or \(4.7\) protons per ATP for rings of 8, 10 or 14.`,
          String.raw`The motor runs forward when the protons offer more than the ATP costs: \( (n/3)F\Delta p > \Delta G_{\text{ATP}} \). At equality it stalls: \( \Delta p_{\text{stall}} = 3\Delta G_{\text{ATP}}/nF \), which is 196, 157 and 112 mV for the three rings at 50.5 kJ/mol. This is a thermodynamic balance, not friction. A big ring makes ATP from a weak gradient but spends more protons on each one.`,
          String.raw`Below stall the same machine runs backward: it splits ATP and pumps protons out. Bacteria use this to keep a gradient when they have ATP but no oxygen. Per proton step, detailed balance fixes the ratio of forward to backward rates at \(e^{x}\) with \( x = (F\Delta p - 3\Delta G_{\text{ATP}}/n)/RT \). Near stall the motor steps both ways almost equally and only drifts.`,
          String.raw`The island's rates are a model. Each rate takes half of the bias, \( k_\pm \propto e^{\pm x/2} \) (a load-sharing factor of one half), and a slowest step that does not feel the load caps both by the same factor, so their ratio stays \(e^x\). The scene draws single proton steps as random events at these rates and turns 50 times slower than the model's real scale. Everything is at 298 K. With the pump off, each proton that crosses changes \( \Delta p \) by 1 mV (a small model membrane), so the gradient runs to the stall value, from above or from below, and then wanders within a few millivolts of it.`
        ],
        tryIt: [
          'Keep the defaults: 150 mV, ΔpH 0.75, ring of 10. Expected: Δp = 194 mV, 18.8 kJ/mol per proton. The 3.33 protons per ATP offer 62.5 kJ/mol against a cost of 50.5, and the rotor runs forward at 21 turns per second at real scale (0.42 here), making 63 ATP per second.',
          'Choose the ring of 8. Then raise the voltage to 160 mV. Then go back to 150 mV and choose the ring of 14. Expected: with 8 subunits, 2.67 protons offer only 50.0 kJ/mol, just short of 50.5. The motor is near stall: it steps both ways and creeps backward at about 1 turn per second. At 160 mV it runs forward again at about 4.6 turns per second. The ring of 14 races at 47 turns per second but spends 4.67 protons on each ATP.',
          'Ring of 10 again. Lower the voltage to 100 mV. Expected: Δp = 144 mV is below the stall value of 157 mV. The rotor turns the other way, about 7 turns per second, ATP beads go in and ADP comes out: the motor now burns ATP to pump protons.',
          'Defaults. Switch the pump off, wait until the motor stops, then choose the ring of 14. Expected: the protons outside thin out and Δp falls from 194 mV to about 157 mV in roughly half a minute. There the motor stalls and only jitters. With the ring of 14 it starts up again and drains the gradient to about 112 mV.'
        ],
        facts: [
          'Peter Mitchell proposed the chemiosmotic idea in 1961 and won the Nobel Prize in Chemistry in 1978.',
          'Paul Boyer and John Walker shared half of the 1997 Nobel Prize in Chemistry for the mechanism and the structure of ATP synthase.',
          'In 1997 Noji, Yasuda, Yoshida and Kinosita filmed the rotation: they fixed the head to glass and watched a fluorescent actin filament on the stalk go round.',
          'Mitochondria hold a proton-motive force of about 180 to 220 mV.'
        ],
        refs: [
          'Nicholls and Ferguson, Bioenergetics',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell',
          'Nelson, Biological Physics'
        ],
        hood: {
          model: String.raw`\(\Delta p = \Delta\psi + 59.1\ \text{mV} \times \Delta\text{pH}\) (298 K). \(\Delta G_{\text{ATP}} = 30.5\ \text{kJ/mol} + RT\ln 10 \times \text{slider}\), with \(RT = 2.478\) kJ/mol. Drive per proton: \(x = (F\Delta p - 3\Delta G_{\text{ATP}}/n)/RT\). Proton steps per second: forward \(k_+ = c\,n\,\omega_0\,e^{x/2}\), backward \(k_- = c\,n\,\omega_0\,e^{-x/2}\), with \(\omega_0 = 20\) turns/s and the common factor \(c = 1/[1 + (e^{x/2} + e^{-x/2})\,\omega_0/\omega_{\text{cap}}]\), \(\omega_{\text{cap}} = 100\) turns/s. Net rotation is \((k_+ - k_-)/n\): one proton turns the ring by \(1/n\) of a turn, and a turn makes 3 ATP. With the pump off each net proton changes \(\Delta p\) by 1 mV.`,
          method: 'There is no differential equation to integrate. Each frame draws two Poisson numbers, the forward and the backward proton steps, with means k₊·dt/50 and k₋·dt/50: the scene runs 50 times slower than the model. Small means use the product method, means above 30 a rounded normal draw. The rates are held fixed during a frame. The rotor angle follows the step count with a lag of 1/12 s, and an ATP event fires whenever the whole number of thirds of a turn changes. With the pump off, Δp is updated after each frame and kept between 0 and 600 mV. Start: Δp from the sliders, step count zero.',
          observables: 'The Rotation and ATP rows come from the rate law, not from the counted steps: ω = (k₊ − k₋)/n turns per second and 3|ω| ATP per second. "Near stall" means |ω| below 1.5 turns per second, "stalled" below 0.05. "ATP made here" in the scene is the count of the random run. The graph draws ω against Δp for rings of 8, 10 and 14 at the current ATP setting, on 96 points from 0 to 400 mV, with a dot at each stall value 3ΔG_ATP/(nF). The number of protons drawn outside is 14 + 0.28·Δp, kept between 4 and 128: a picture, not a concentration.',
          units: 'Voltages in mV, energies in kJ/mol, everything at 298 K. Rotation is quoted twice: "at real scale", meaning the model rates, and "here", 50 times slower. ω₀ and ω_cap are model values of the size of measured rotation rates, not fits to any one experiment. One millivolt per proton with the pump off stands for a membrane patch far smaller than a real one. The bead counts, the pump and the ATP and ADP beads are drawn, not simulated.',
          limits: 'Coupling is perfectly tight: exactly n protons and 3 ATP per turn, no slip and no leak. The two parts of Δp are taken as interchangeable in the rates as well as in the energy. Half of the drive goes to each rate (a load-sharing factor of 0.5) and one cap stands for every step that does not feel the load. The levels of ATP, ADP and phosphate do not change as ATP is made. The respiratory chain is only a switch that holds Δp, and inhibited states of the enzyme are left out.',
          open: 'Why the rotor ring comes in sizes from 8 subunits upward, and what sets the size in a given organism, is not settled; the size fixes how many protons an ATP costs (Watt and others, 2010). How torque passes between a ring with n steps and a head with 3, whose symmetries do not match, and how much springiness in the stalk matters, is studied with single molecules and electron microscopy. Whether the voltage and the pH difference drive the enzyme equally fast, as they do equally hard, has been tested in several enzymes with results that differ.',
          primary: [
            'Mitchell, Nature 191, 144 (1961)',
            'Abrahams, Leslie, Lutter and Walker, Nature 370, 621 (1994)',
            'Noji, Yasuda, Yoshida and Kinosita, Nature 386, 299 (1997)',
            'Stock, Leslie and Walker, Science 286, 1700 (1999)',
            'Seelert, Poetsch, Dencher, Engel, Stahlberg and Müller, Nature 405, 418 (2000)',
            'Watt, Montgomery, Runswick, Leslie and Walker, Proc. Natl Acad. Sci. USA 107, 16823 (2010)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 44. Molecular motors ─────────────────────────
  (function () {
    // >>> core44 (pure numbers, no three.js: the node tests run this block as it stands)
    // Units throughout: nm, pN, ms. Energies in pN·nm.
    var KB = 0.0138065;                  // Boltzmann constant in pN·nm/K
    var D_STEP = 8;                      // nm: one step of the walker, one period of the ratchet
    // The walker: a fit to single-molecule measurements on kinesin, not a derivation.
    // Each step has two stages in series. The load slows only the second one.
    var KT_REF = KB * 298;               // 4.11 pN·nm: k_BT at the temperature the measured fits are taken to hold at
    var K_0 = 160;                       // per second: the chemical stage with plenty of ATP
    var K_M = 80;                        // µM: Michaelis constant of the chemical stage (model value of the measured size)
    var K_MECH = 330;                    // per second: the mechanical stage with no load
    // K_0 and K_MECH are set so that at 1 mM ATP the unloaded speed is near 800 nm/s (a model value) and the waiting
    // time per step follows the fit of Carter and Cross (Nature 2005), 0.0036·e^(0.57·F/pN) s above 3 pN:
    // 23.0 against 19.9 ms at 3 pN, 35.1 against 35.2 at 4 pN, 56.3 against 62.2 at 5 pN, 93.5 against 110.0 at 6 pN.
    var DELTA = 2.3;                     // nm: Carter and Cross (Nature 2005): waiting times grow as e^(0.57·F/pN) above 3 pN; 0.57·k_BT/pN = 2.3 nm
    // Forward steps per backward step, Carter and Cross 2005: 802·e^(−0.95·F/pN), the same at 10 µM and 1 mM ATP.
    // Written as e^((E_R − F·D_R)/k_BT), which is that fit at 298 K.
    var RATIO_0 = 802, RATIO_SLOPE = 0.95;   // the measured fit: ratio at no load; fall per pN
    var E_R = Math.log(RATIO_0) * KT_REF;    // 27.5 pN·nm
    var D_R = RATIO_SLOPE * KT_REF;          // 3.91 nm
    var F_STALL = E_R / D_R;             // 7.04 pN: forward and backward steps are equally likely, at any ATP level and temperature
    var DG_REF = 100;                    // pN·nm: what one ATP is worth at 1 mM ATP (ADP and phosphate held fixed)
    // Temperature. Kawaguchi and Ishiwata (Biochem. Biophys. Res. Commun. 272, 2000) measured single kinesin molecules
    // from 15 to 35 °C: the speed rises with an Arrhenius activation energy of 50 kJ/mol and the stall force does not
    // change. Both stage rates carry the same factor, 1 at 298 K, so the unloaded speed follows that law and the
    // force–speed curve keeps its shape. Outside 15 to 35 °C it is an extrapolation.
    var E_ACT = 50e3, R_GAS = 8.314, T_REF = 298;      // J/mol, J/(mol·K), K
    function arrhenius(T) { return Math.exp(E_ACT / R_GAS * (1 / T_REF - 1 / T)); }
    // The walker at load F (pN), ATP level atp (µM) and temperature T (K). Rates in steps per second.
    //   kc: chemical stage, Michaelis–Menten in ATP; the load does not slow it
    //   km: mechanical stage, slowed by the load over the distance DELTA
    //   both rise with temperature by the Arrhenius factor above
    //   k:  steps per second of either kind, 1/k = 1/kc + 1/km
    //   r:  forward steps per backward step;  kf, kb: forward and backward steps per second, kf + kb = k
    function walkerRates(F, atp, T, out) {
      var kT = KB * T, hot = arrhenius(T);
      out.kc = hot * K_0 * atp / (atp + K_M);
      out.km = hot * K_MECH * Math.exp(-F * DELTA / kT);
      out.k = out.kc * out.km / (out.kc + out.km);
      out.r = Math.exp((E_R - F * D_R) / kT);
      out.kf = out.k * out.r / (1 + out.r);
      out.kb = out.k / (1 + out.r);
      return out;
    }
    var tmpW = { kc: 0, km: 0, k: 0, r: 1, kf: 0, kb: 0 };
    // Mean speed in nm/s: d·k·(r − 1)/(r + 1).
    function walkerSpeed(F, atp, T) { walkerRates(F, atp, T, tmpW); return D_STEP * (tmpW.kf - tmpW.kb); }
    // Time to the next step in seconds: the two stages one after the other, each with an exponential waiting time.
    function walkerWait(w, rnd) { return -Math.log(1 - rnd()) / w.kc - Math.log(1 - rnd()) / w.km; }
    // Free energy of one ATP in pN·nm at this ATP level.
    function fuelATP(atp, T) { return DG_REF + KB * T * Math.log(atp / 1000); }
    // Efficiency: work done against the load per ATP used, over the free energy of one ATP. Every step, forward or
    // backward, uses one ATP, so the mean work per ATP is F·d·(r − 1)/(r + 1). Negative above the stall force.
    function walkerEfficiency(F, atp, T) {
      walkerRates(F, atp, T, tmpW);
      return F * D_STEP * (tmpW.r - 1) / (tmpW.r + 1) / fuelATP(atp, T);
    }

    // The flashing ratchet. A sawtooth of period D_STEP and height U_0: from each valley it climbs steeply
    // over (1 − a)·D_STEP and then falls gently over a·D_STEP to the next valley. a = 0.5 is symmetric.
    var U_0 = 10 * KB * 298;             // 41.1 pN·nm: ten times k_BT at 298 K
    var GAMMA = KB * 298 / 64;           // 0.0643 pN·ms/nm: drag, set so that D = 64 nm²/ms at 298 K
    var T_ON = 0.10, T_OFF = 0.05;       // ms: how long the potential stays on and off in each flash
    var DT_R = 2e-4;                     // ms: time step
    function sawForce(x, a) {
      var u = x - D_STEP * Math.floor(x / D_STEP);
      return u < (1 - a) * D_STEP ? -U_0 / ((1 - a) * D_STEP) : U_0 / (a * D_STEP);
    }
    function sawEnergy(x, a) {
      var u = x - D_STEP * Math.floor(x / D_STEP), w = (1 - a) * D_STEP;
      return u < w ? U_0 * u / w : U_0 * (D_STEP - u) / (D_STEP - w);
    }
    // A standard normal number (Box–Muller, one of the pair).
    function gauss(rnd) { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.283185307179586 * rnd()); }
    // One overdamped Langevin step for n particles: dx = (F/γ)·dt + √(2D·dt)·ξ with D = k_BT/γ.
    // With the potential on, each step is checked by the Metropolis rule (the "Metropolis-adjusted" Langevin
    // step). The sawtooth has kinks, and a plain Euler step would leak a small false current across them;
    // the check restores exact detailed balance, so the potential held on gives no drift at any time step.
    function ratchetStep(xs, n, a, on, T, dt, rnd) {
      var kT = KB * T, m = dt / GAMMA, s2 = 2 * kT * m, s = Math.sqrt(s2);
      for (var i = 0; i < n; i++) {
        var x = xs[i];
        if (!on) { xs[i] = x + s * gauss(rnd); continue; }
        var f = sawForce(x, a), y = x + f * m + s * gauss(rnd), g = sawForce(y, a);
        var back = x - y - g * m, fwd = y - x - f * m;
        var lr = -(sawEnergy(y, a) - sawEnergy(x, a)) / kT - (back * back - fwd * fwd) / (2 * s2);
        if (lr >= 0 || rnd() < Math.exp(lr)) xs[i] = y;
      }
    }
    // A position drawn from the Boltzmann distribution of one valley (offset from the valley floor, nm).
    // Each slope holds a share of the particles equal to its share of the period; along a slope the density falls
    // as e^(−U/k_BT). u1 and u2 are uniform on [0, 1).
    function wellSample(a, T, u1, u2) {
      var b = U_0 / (KB * T), steep = u1 < 1 - a, w = (steep ? 1 - a : a) * D_STEP;
      var d = -w / b * Math.log(1 - u2 * (1 - Math.exp(-b)));
      return steep ? d : -d;
    }
    // Is the potential on at time t (ms) of a flashing run? Each flash starts with the potential on.
    function flashOn(t) { var u = t - (T_ON + T_OFF) * Math.floor(t / (T_ON + T_OFF)); return u < T_ON; }
    // <<< core44

    var ZF = 1.2, ZB = -1.6;             // m: the walker's layer in front, the ratchet's layer behind
    // The walker's layer.
    var M_STEP = 0.25;                   // metres on the island per 8 nm step
    var YT = 1.45, RT = 0.3;             // microtubule: height of its axis, radius
    var X_W0 = -3.25, N_SITES = 27;      // first binding site; sites the walker uses before it starts again at the left
    var Y_HEAD = YT + RT + 0.13, Y_NECK = 2.45, Y_CARGO = 3.45, R_CARGO = 0.5;
    var X_TRAP = -5.2, NSP = 26;
    var MAX_SHOWN = 4;                   // steps per second at most on show: faster walking is played in slow motion
    var NPF = 9, NTB = 69;               // protofilaments drawn, tubulin beads along each
    var NEVW = 64;                       // steps remembered for the staircase
    var NATP = 22;                       // ATP beads that can float round the walker: 2 at 1 µM, 20 at 5 mM
    var WIN = 8;                         // s: width of the staircase window
    // The ratchet's layer.
    var NPART = 150, NPER = 10;          // particles; periods on show (1 m each)
    var YR = 5.2, HR = 1.15;             // m: floor of the sawtooth, its height
    var R_RATE = 0.1;                    // ms of ratchet time played per second
    var NFV = 91;

    var controls = [
      { key: 'load', label: 'Load on the walker', plain: 'Pull back on the walker', lvl: 1, min: 0, max: 9, step: 0.1, value: 0, unit: 'pN' },
      { key: 'atp', label: 'ATP, log₁₀ of µM (0 = 1 µM, 3 = 1 mM, 3.7 = 5 mM)', plain: 'Fuel for the walker', lvl: 2, min: 0, max: 3.7, step: 0.05, value: 3, unit: '' },
      { key: 'T', label: 'Temperature (walker and ratchet)', lvl: 2, min: 280, max: 320, step: 2, value: 298, unit: 'K' },
      { key: 'fuel', label: 'Flashing on (the ratchet gets fuel)', plain: 'Flash the ratchet (its fuel)', lvl: 1, type: 'toggle', value: true },
      { key: 'asym', label: 'Asymmetry of the sawtooth (0.5 = symmetric)', plain: 'How lopsided the teeth are', lvl: 2, min: 0.5, max: 0.9, hardMin: 0.1, step: 0.05, value: 0.8, unit: '' },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];
    // The old model's ghost (island 2): a body with inertia under Newton's law, m·dv/dt = F − γ·v, with no random kicks.
    // It feels the ratchet's own sawtooth force and the ratchet's own drag GAMMA. The mass is that of a 100 kDa protein:
    // 1.66054e-22 kg, and 1 pN·ms²/nm = 1e-9 kg.
    var M_GHOST = 1.66054e-13;           // pN·ms²/nm
    var TAU_GHOST = M_GHOST / GAMMA;     // 2.58e-12 ms: how long the body keeps a speed once the force is gone
    var GI = 5;                          // the ghost starts where this particle started (valley 5, mid-board)
    var hillCurve = [], hillBalls = [];  // the Hill and ball tool: three teeth, twelve particles
    (function () { for (var i = 0; i < 13; i++) hillCurve.push([0, 0]); for (i = 0; i < 12; i++) hillBalls.push(0); })();

    var s = { F: 0, atp: 1000, T: 298, fuel: null, a: 0.8, pF: NaN, pA: NaN, pT: NaN, pAs: NaN,
      t: 0, lab: 0,
      // walker
      kc: 1, km: 1, k: 0, r: 1, kf: 0, kb: 0, n: 0, wait: 1, tm: 0, n0: 0, tm0: 0, shown: 1, h1: 0, h2: 0, t1: 0, t2: 0, tc: 0, lift1: 0, lift2: 0, cx: 0, puff: -1, puffX: 0, evN: 0, evHead: 0, evSince: 0,
      // ratchet
      rt: 0, acc: 0, on: true, onVis: 1, v: 0, se: 0, mean: 0,
      // the old model's ghost
      gOn: false, gx: 0, gv: 0, gPark: false, gCoast: 0 };
    var wr = { kc: 1, km: 1, k: 0, r: 1, kf: 0, kb: 0 };
    var xs = new Float64Array(NPART), x0 = new Float64Array(NPART), zoff = new Float32Array(NPART);
    var evTime = new Float32Array(NEVW), evDir = new Int8Array(NEVW);
    var fvX = new Float32Array(NFV), fvY = new Float32Array(NFV), fvTop = new Float32Array(NFV), dRows = [];
    var built = false;
    var head1, head2, legs, cargo, spring, arrLoad, labLoad, puff, labWalk, labAtp, thermo, fuelBeads;
    var atX = new Float32Array(NATP), atY = new Float32Array(NATP), atZ = new Float32Array(NATP);
    var parts, ridge, arrDrift, labFlash, labDrift, gh, labGhost;
    var v3a = new THREE.Vector3(), v3b = new THREE.Vector3();

    function siteX(k) { return X_W0 + M_STEP * (k - 0.5); }
    function mod(a, m) { a = a % m; return a < 0 ? a + m : a; }

    // ── the walker ──
    function walkerRestart() {
      s.n = 0; s.tm = 0; s.n0 = 0; s.tm0 = 0; s.evN = 0; s.evHead = 0; s.evSince = 0; s.puff = -1;
      s.wait = s.k > 1e-12 ? walkerWait(wr, Math.random) : Infinity;
      placeWalker(true);
    }
    // Where the two heads and the cargo want to be. The heads sit on neighbouring sites and pass each other in turn.
    function placeWalker(snap) {
      var nd = mod(s.n, N_SITES);
      var t1 = siteX(2 * Math.floor((nd + 1) / 2)), t2 = siteX(2 * Math.floor(nd / 2) + 1), tc = X_W0 + M_STEP * nd;
      if (snap || Math.abs(tc - s.cx) > 1.5) { s.h1 = t1; s.h2 = t2; s.cx = tc; s.lift1 = 0; s.lift2 = 0; }
      s.t1 = t1; s.t2 = t2; s.tc = tc;
    }
    // Each step waits for the chemical stage and then for the mechanical stage. Its direction is then drawn:
    // forward with probability r/(1 + r). A step either way uses one ATP (the mint puff).
    function walkerStep(dt) {
      var tot = s.k;
      s.shown = tot > MAX_SHOWN ? MAX_SHOWN / tot : 1;
      var dm = dt * s.shown, guard = 0;
      s.tm += dm;
      if (tot > 1e-12) {
        s.wait -= dm;
        while (s.wait <= 0 && guard++ < 20) {
          var fwd = Math.random() * (1 + s.r) < s.r;
          s.n += fwd ? 1 : -1;
          s.wait += walkerWait(wr, Math.random);
          evTime[s.evHead] = s.t; evDir[s.evHead] = fwd ? 1 : -1;
          s.evHead = (s.evHead + 1) % NEVW;
          if (s.evN < NEVW) s.evN++;
          s.evSince++;
          placeWalker(false);
          s.puff = 0; s.puffX = s.tc;
        }
      }
      // The heads swing to their sites; the cargo follows on its tether.
      var k = Math.min(1, 16 * dt), d1 = s.t1 - s.h1, d2 = s.t2 - s.h2;
      s.h1 += d1 * k; s.h2 += d2 * k;
      s.lift1 = Math.min(0.22, 0.7 * Math.abs(d1)); s.lift2 = Math.min(0.22, 0.7 * Math.abs(d2));
      s.cx += (s.tc - s.cx) * Math.min(1, 9 * dt);
      if (s.puff >= 0) { s.puff += dt / 0.4; if (s.puff >= 1) s.puff = -1; }
      // ATP molecules drift round the walker; the more ATP, the more of them.
      var sd = 0.9 * Math.sqrt(dt);
      for (var i = 0; i < NATP; i++) {
        atX[i] += sd * (Math.random() + Math.random() - 1);
        atY[i] += sd * (Math.random() + Math.random() - 1);
        atZ[i] += sd * (Math.random() + Math.random() - 1);
        if (atX[i] < -4) atX[i] = -8 - atX[i]; else if (atX[i] > 4) atX[i] = 8 - atX[i];
        if (atY[i] < 1.95) atY[i] = 3.9 - atY[i]; else if (atY[i] > 2.85) atY[i] = 5.7 - atY[i];
        if (atZ[i] < -0.5) atZ[i] = -1 - atZ[i]; else if (atZ[i] > 0.5) atZ[i] = 1 - atZ[i];
      }
    }
    // ── the ratchet ──
    function ratchetRestart() {
      for (var i = 0; i < NPART; i++) {
        xs[i] = D_STEP * (i % NPER) + wellSample(s.a, s.T, Math.random(), Math.random());
        x0[i] = xs[i];
      }
      s.rt = 0; s.acc = 0; s.on = true; s.onVis = 1; s.v = 0; s.se = 0; s.mean = 0;
    }
    function ratchetAdvance(dt) {
      s.acc += dt * R_RATE;
      var guard = 0;
      while (s.acc >= DT_R && guard++ < 40) {
        s.acc -= DT_R;
        s.on = s.fuel ? flashOn(s.rt) : true;
        ratchetStep(xs, NPART, s.a, s.on, s.T, DT_R, Math.random);
        if (s.gOn && !s.gPark) ghostStep(s.on, DT_R);
        s.rt += DT_R;
      }
      if (guard >= 40) s.acc = 0;
      s.onVis += ((s.on ? 1 : 0) - s.onVis) * Math.min(1, 25 * dt);
    }
    // ── the old model's ghost ──
    // One step of Newton's law for the ghost, m·dv/dt = F − γ·v, solved exactly while the force is constant:
    // the speed relaxes to F/γ with the time constant m/γ. The sawtooth force points to a valley floor from both
    // sides, so a body that reaches the floor inside a step is parked there (as island 2 parks its block).
    function ghostStep(on, dt) {
      var f = on ? sawForce(s.gx, s.a) : 0, vt = f / GAMMA, e = Math.exp(-dt / TAU_GHOST);
      var x = s.gx + vt * dt + (s.gv - vt) * TAU_GHOST * (1 - e);
      s.gv = vt + (s.gv - vt) * e;
      if (on) {
        var k = Math.floor(s.gx / D_STEP), floorX = f < 0 ? k * D_STEP : (k + 1) * D_STEP;
        if (f < 0 ? x <= floorX : x >= floorX) { x = floorX; s.gv = 0; s.gPark = true; }
      }
      s.gx = x;
    }
    // Start the ghost where particle GI started and bring it to the present ratchet time. It is parked within the
    // first 0.1 ms at every setting, so the loop is short.
    function ghostStart() {
      s.gx = x0[GI]; s.gv = 0; s.gPark = false;
      // How far the body coasts once the push ends: its speed on the slope, F/γ, times m/γ.
      s.gCoast = Math.abs(sawForce(s.gx, s.a)) / GAMMA * TAU_GHOST;
      for (var t = 0, n = 0; t < s.rt && !s.gPark && n < 2000; t += DT_R, n++) ghostStep(s.fuel ? flashOn(t) : true, DT_R);
    }
    // Mean drift of the crowd since the last change, with its standard error.
    function driftStats() {
      var sum = 0, sum2 = 0;
      for (var i = 0; i < NPART; i++) { var d = xs[i] - x0[i]; sum += d; sum2 += d * d; }
      var m = sum / NPART, sd = Math.sqrt(Math.max(0, sum2 / NPART - m * m));
      s.mean = m;
      if (s.rt > 1e-9) { s.v = m / s.rt; s.se = sd / Math.sqrt(NPART) / s.rt; } else { s.v = 0; s.se = 0; }
    }
    function drifting() { return s.rt > 0.02 && Math.abs(s.v) > 3.5 * s.se; }

    // ── drawing ──
    function due(dt) {
      if (dt > 0 && (s.lab -= dt) > 0) return false;
      s.lab = 0.12;
      return true;
    }
    function draw(dt) {
      var i;
      // Walker.
      head1.position.set(s.h1, Y_HEAD + s.lift1, ZF);
      head2.position.set(s.h2, Y_HEAD + s.lift2, ZF);
      var lp = legs.geometry.attributes.position, nx = (s.h1 + s.h2) / 2;
      lp.setXYZ(0, s.h1, Y_HEAD + s.lift1, ZF); lp.setXYZ(1, nx, Y_NECK, ZF);
      lp.setXYZ(2, s.h2, Y_HEAD + s.lift2, ZF); lp.setXYZ(3, nx, Y_NECK, ZF);
      lp.setXYZ(4, nx, Y_NECK, ZF); lp.setXYZ(5, s.cx, Y_CARGO - R_CARGO, ZF);
      lp.needsUpdate = true;
      cargo.position.set(s.cx, Y_CARGO, ZF);
      var sp = spring.geometry.attributes.position, xe = s.cx - R_CARGO;
      for (i = 0; i < NSP; i++) {
        sp.setXYZ(i, X_TRAP + (xe - X_TRAP) * i / (NSP - 1), Y_CARGO + (i < 2 || i > NSP - 3 ? 0 : (i % 2 ? 0.1 : -0.1)), ZF);
      }
      sp.needsUpdate = true;
      arrLoad.setVec(v3a.set(s.cx - 0.3, Y_CARGO + R_CARGO + 0.22, ZF), v3b.set(-0.22 * s.F, 0, 0));
      labLoad.visible = s.F > 0.05;
      labLoad.position.set(s.cx - 0.3 - 0.11 * s.F, Y_CARGO + R_CARGO + 0.56, ZF);
      puff.visible = s.puff >= 0;
      if (s.puff >= 0) {
        puff.position.set(s.puffX, Y_HEAD + 0.25 + 0.5 * s.puff, ZF + 0.25);
        puff.scale.setScalar(0.09 * (1 - s.puff) + 0.01);
      }
      var fm = fuelBeads.instanceMatrix.array, shownAtp = Math.round(2 + 18 * Math.log(s.atp) / Math.log(5000));
      for (i = 0; i < NATP; i++) putBall(fm, i, atX[i], atY[i], ZF + atZ[i], i < shownAtp ? 0.055 : 0);
      fuelBeads.instanceMatrix.needsUpdate = true;
      // Ratchet: the sawtooth as a ridge, and the particles on it.
      var rp = ridge.geometry.attributes.position, h = HR * s.onVis, w = 1 - s.a, q = 0, zf = ZB + 0.28, zb = ZB - 0.28;
      for (i = 0; i < NPER; i++) {
        var xv = -5 + i, xp = xv + w;
        rp.setXYZ(q++, xv, YR, zf); rp.setXYZ(q++, xp, YR + h, zf);
        rp.setXYZ(q++, xp, YR + h, zf); rp.setXYZ(q++, xv + 1, YR, zf);
        rp.setXYZ(q++, xv, YR, zb); rp.setXYZ(q++, xp, YR + h, zb);
        rp.setXYZ(q++, xp, YR + h, zb); rp.setXYZ(q++, xv + 1, YR, zb);
        rp.setXYZ(q++, xp, YR + h, zf); rp.setXYZ(q++, xp, YR + h, zb);
        rp.setXYZ(q++, xv, YR, zf); rp.setXYZ(q++, xv, YR, zb);
      }
      rp.needsUpdate = true;
      var pm = parts.instanceMatrix.array, span = D_STEP * NPER;
      for (i = 0; i < NPART; i++) {
        var u = xs[i] - span * Math.floor(xs[i] / span);
        putBall(pm, i, -5 + u / D_STEP, YR + h * sawEnergy(xs[i], s.a) / U_0 + 0.07, ZB + zoff[i], 0.065);
      }
      parts.instanceMatrix.needsUpdate = true;
      gh.visible = s.gOn;
      if (s.gOn) {
        var gu = s.gx - span * Math.floor(s.gx / span);
        gh.position.set(-5 + gu / D_STEP, YR + h * sawEnergy(s.gx, s.a) / U_0 + 0.07, ZB + 0.32);
      }
      if (!due(dt)) return;
      if (s.gOn) setText(labGhost, s.gCoast < 1e-6 ? 'Newton\'s bead: it would coast less than a millionth of a nanometre' : 'Newton\'s bead: it would coast ' + fmt(s.gCoast, 3) + ' nm');
      driftStats();
      var go = drifting();
      arrDrift.setVec(v3a.set(-0.15 * clamp(s.v, -14, 14) / 2, YR - 0.62, ZB + 0.3), v3b.set(go ? 0.15 * clamp(s.v, -14, 14) : 0, 0, 0));
      setText(labFlash, !s.fuel ? 'no fuel: the sawtooth stays on' : s.on ? 'ON: particles slide into the valleys' : 'OFF: particles spread freely');
      setText(labDrift, go ? 'net drift ' + signed(s.v, 1) + ' nm/ms' : 'no net drift');
      setText(labLoad, 'load ' + fmt(s.F, 1) + ' pN');
      setText(labAtp, 'ATP ' + (s.atp >= 1000 ? fmt(s.atp / 1000, 1) + ' mM' : fmt(s.atp, s.atp < 10 ? 1 : 0) + ' µM'));
      var v = D_STEP * (s.kf - s.kb);
      setText(labWalk, (Math.abs(v) < 0.5 ? 'stalled' : fmt(v, 0) + ' nm/s') + (s.shown < 0.999 ? ', shown ' + fmt(1 / s.shown, s.shown > 0.1 ? 1 : 0) + '× slower' : ', shown in real time'));
      thermo.set(s.T);
    }

    // Apply the controls.
    function sync(p, force) {
      var F = clamp(num(p.load, 0), 0, 9), la = clamp(num(p.atp, 3), 0, 3.7), T = clamp(num(p.T, 298), 280, 320);
      var a = clamp(num(p.asym, 0.8), 0.1, 0.9), fuel = !!p.fuel, i;      // below 0.5 the teeth lean the other way
      var wChanged = force || F !== s.pF || la !== s.pA || T !== s.pT;
      var rChanged = force || a !== s.pAs || T !== s.pT || fuel !== s.fuel;
      s.F = F; s.atp = Math.pow(10, la); s.T = T; s.a = a; s.fuel = fuel;
      s.pF = F; s.pA = la; s.pT = T; s.pAs = a;
      if (wChanged) {
        walkerRates(F, s.atp, T, wr);
        s.kc = wr.kc; s.km = wr.km; s.k = wr.k; s.r = wr.r; s.kf = wr.kf; s.kb = wr.kb;
        // A fresh waiting time and a fresh measurement.
        s.wait = s.k > 1e-12 ? walkerWait(wr, Math.random) : Infinity;
        s.n0 = s.n; s.tm0 = s.tm; s.evSince = 0;
        for (i = 0; i < NFV; i++) { fvX[i] = 9 * i / (NFV - 1); fvY[i] = walkerSpeed(fvX[i], s.atp, T); fvTop[i] = walkerSpeed(fvX[i], 1e9, T); }
      }
      if (force) walkerRestart();
      if (rChanged) ratchetRestart();
      var ghostOn = p.ghost === true;
      if (ghostOn && (!s.gOn || rChanged)) ghostStart();
      s.gOn = ghostOn;
    }
    function reset(p) {
      if (!built) return;
      sync(p, true);
      s.t = 0; s.lab = 0;
      draw(0);
    }

    // For the checked tasks. Forward steps per backward step at load F, with the ATP level and temperature as set.
    function ratioAt(F) { return walkerRates(F, s.atp, s.T, tmpW).r; }
    // The efficiency the readout shows, in % to one decimal; null when the walker does no work (no load, or held or
    // dragged back).
    function efficiencyNow() {
      var dG = fuelATP(s.atp, s.T), work = s.F * D_STEP * (s.r - 1) / (s.r + 1);
      return s.F < 0.05 || work <= 0.005 * dG ? null : Math.round(1000 * work / dG) / 10;
    }

    // Forward steps per backward step, as words: '46 : 1' or '1 : 6.5'.
    function ratioText(r) {
      var q = r >= 1 ? r : 1 / r, t = fmt(q, q < 9.95 ? 1 : 0);
      return r >= 1 ? t + ' : 1' : '1 : ' + t;
    }

    // ── panel ──
    // The last few seconds of walking as a staircase: time runs to the right, each step is 8 nm up or down.
    // Backward steps are drawn again in coral, and the steps each way are counted.
    function staircase(ctx, x, y, w, h) {
      var i, k, t1 = s.t, t0 = t1 - WIN, level = s.n, lo = s.n, hi = s.n, cnt = 0;
      for (i = 0; i < s.evN; i++) {
        k = mod(s.evHead - 1 - i, NEVW);
        if (evTime[k] < t0) break;
        level -= evDir[k];
        if (level < lo) lo = level;
        if (level > hi) hi = level;
        cnt++;
      }
      lo -= 1; hi += 1;
      if (hi - lo < 6) { lo -= 2; hi += 2; }
      ctx.save();
      ctx.fillStyle = 'rgba(11, 16, 38, 0.72)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = MUTED;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      var sx = (w - 6) / WIN, sy = (h - 22) / (hi - lo), yb = y + h - 5;
      ctx.strokeStyle = css(C.amber);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      level = s.n;
      ctx.moveTo(x + 3 + sx * (t1 - t0), yb - sy * (level - lo));
      for (i = 0; i < cnt; i++) {
        k = mod(s.evHead - 1 - i, NEVW);
        var px = x + 3 + sx * (evTime[k] - t0);
        ctx.lineTo(px, yb - sy * (level - lo));
        level -= evDir[k];
        ctx.lineTo(px, yb - sy * (level - lo));
      }
      ctx.lineTo(x + 3, yb - sy * (level - lo));
      ctx.stroke();
      var back = 0;
      ctx.strokeStyle = css(C.coral);
      ctx.lineWidth = 2;
      ctx.beginPath();
      level = s.n;
      for (i = 0; i < cnt; i++) {
        k = mod(s.evHead - 1 - i, NEVW);
        if (evDir[k] < 0) {
          var bx = x + 3 + sx * (evTime[k] - t0);
          ctx.moveTo(bx, yb - sy * (level - lo));
          ctx.lineTo(bx, yb - sy * (level + 1 - lo));
          back++;
        }
        level -= evDir[k];
      }
      ctx.stroke();
      ctx.restore();
      note(ctx, 'position, 8 nm steps', x + 5, y + 8, TXT, 'left', '10px "Inter", system-ui, sans-serif');
      note(ctx, (cnt - back) + ' forward, ' + back + ' back', x + 5, y + h - 7, back ? css(C.coral) : MUTED, 'left', '10px "Inter", system-ui, sans-serif');
      note(ctx, 'last ' + WIN + ' s', x + w - 4, y + h - 7, MUTED, 'right', '10px "Inter", system-ui, sans-serif');
    }

    PW.addStation({
      n: 44,
      title: 'Molecular motors',
      tagline: 'Walking through a thermal storm',
      hook: 'A tiny walker hauls cargo through a storm. How hard a pull stops it?',
      readoutCore: 3,
      quest: [
        { ask: 'Pull back on the walker, harder and harder, until it stops going forward.',
          done: function () { return built && s.F >= 1 && D_STEP * (s.kf - s.kb) < 1; },
          win: 'Near 7 on the dial it stalls: it still burns fuel, but steps back as often as forward.' },
        { ask: 'Now untick Flash the ratchet and watch the grains on the board behind.',
          done: function () { return built && s.fuel === false && s.rt > 0.25; },
          win: 'No flashing, no drift. Shaking alone gets nowhere: a motor needs fuel as well as a lopsided track.' }
      ],
      bet: {
        options: ['The faintest tug', 'A firm, steady pull', 'Nothing: it never stops'],
        right: 1,
        miss: 'Many expect so tiny a motor to quit at a tug, or never. It holds until near 7 on the dial, then stalls.',
        after: 1
      },
      notYet: 'A walker would need about two weeks to cross a metre of nerve. So how do nerves send messages in a blink?',
      notYetAt: 47,
      tasks: [
        // Anchor and scale. The ratio of forward to backward steps falls by the same factor for each equal step of
        // load (Carter and Cross's fit, 802·e^(−0.95·F/pN) at 298 K): 802 with no load, 120 at 2 pN (119.95), so
        // 6.69 per 2 pN; then 17.9 at 4 pN and 2.68 at 6 pN. The ratio does not depend on the ATP level; the
        // temperature is set because it does depend on that. The readout row shows it only for the load that is set.
        { text: 'With no load the walker takes 802 forward steps for each backward one; at 2 pN, 120. Set the load below: how many forward steps per backward one?',
          hint: 'From 0 to 2 pN the ratio was divided by 6.7. Ask what each further 2 pN does: take the same number off, or divide again?',
          guess: { tol: 0.1,
            value: function () { return s.r; },
            from: { load: 2, T: 298 },
            then: [{ load: 4, T: 298 }, { load: 6, T: 298 }],
            how: 'Each 2 pN of load divides the ratio by the same 6.7: 802, 120, 18, then 2.7. Equal steps of load, equal factors.',
            wrong: [
              { value: function () { return s.F > 0 ? ratioAt(2) * 2 / s.F : null; },
                say: 'That takes the ratio as one over the load. It falls faster: each extra 2 pN divides it by 6.7 again.' },
              { value: function () { return ratioAt(2); },
                say: 'That is the ratio at 2 pN again. More load makes backward steps more likely.' }
            ] } },
        // Challenge. Best: every slider step of load (91), ATP (75) and temperature (21), 143 325 set-ups, with this
        // file's own walkerEfficiency: 42.5 % at 4.8 pN, ATP slider 0 (1 µM), 280 K. Load alone gives 30.2 % at most
        // (4.7 pN), load and temperature 31.2 %, load and ATP 42.3 %. So the goal needs the ATP slider as well as
        // the load (38.4 % at 4.8 pN with the ATP slider at 0.75, 37.3 % at 1). The number is the readout's own, shown
        // to one decimal. It needs no run: the engine counts it once it has stood still for half a second.
        // `at` is the best set-up found, for the self-test: at the defaults (no load) there is no number.
        { text: 'Push the walker\'s efficiency (work/fuel) to 38 % or more. Load, ATP and temperature all count.',
          at: { load: 4.8, atp: 0, T: 280 },
          hint: 'One ATP is worth less when ATP is scarce, yet the stall force stays where it is.',
          score: { unit: '%', better: 'high', best: 42.5, goal: 38,
            value: function () { return efficiencyNow(); },
            none: function () {
              return s.F < 0.05 ? 'With no load the walker does no work: that set-up does not count.'
                : efficiencyNow() === null ? 'At this load the walker is held or dragged back and does no work: that set-up does not count.' : null;
            } } }
      ],
      // Numbers: defaults, 30 s of run: drift +7.5 ± 0.4 nm/ms flashing; −0.05 ± 0.06 with the flashing off, and
      // +0.01 ± 0.06 at 320 K. The teeth are 10.0 k_BT high at 298 K (readout). Hops with the teeth held on, counted
      // with this file's ratchetStep on 150 particles over 6 ms (a minute of screen time): 1 valley to the right and
      // 2 to the left at 298 K, 7 and 9 at 320 K.
      why: {
        q: 'Flashing, the lopsided sawtooth carries its particles forward at about 8 nm/ms. Held on, the same teeth give no drift at all. Why can shaking alone not move them along?',
        options: [
          'Both ways out of a valley climb equally high, so hops balance',
          'Kicks come equally from left and right, so they cancel out',
          'The kicks are too weak to lift particles over a tooth'
        ],
        answer: 0,
        because: [
          'Yes. Left or right, the climb is the same 10 k_BT: the steep side is harder but shorter. Hops balance exactly. One-way motion needs energy from outside: the flashing.',
          'True, but not enough: on a lopsided track, equal kicks might still favour the gentle side. They do not, and the reason is in the heights.',
          'A few particles do get over, about as many each way. And warmer does not help: at 320 K, with stronger kicks and more hops, the drift is still zero.'
        ]
      },
      explore: { title: 'A molecule that walks' },
      level: 'Upper-division',
      law: 'dx = (F/γ)·dt + √(2D·dt)·ξ,  D = k_BT/γ',
      text: 'Water molecules shake a motor protein constantly; it cannot coast. Behind, a flashing ratchet shows the simplest way to turn shaking into one-way motion: fuel plus a lopsided track. Kinesin, in front, is a far tighter machine built on the same two ingredients. Pull it back: near 7 pN it stalls, still burning ATP.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
        var slate = PW.mat(C.slate, { rough: 0.7, emissive: 0.15 }), i, j;

        // ── Front: a microtubule, a tube of tubulin beads. Each pair of beads is 8 nm long: one step. ──
        var tub = crowd(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.05, emissive: 0x101624 }), NPF * NTB);
        var tm = tub.instanceMatrix.array, tc = tub.instanceColor.array, q = 0;
        for (j = 0; j < NPF; j++) {
          var ang = Math.PI / 2 + j * TAU / NPF;
          for (i = 0; i < NTB; i++) {
            putBall(tm, q, -4.25 + 0.125 * i + 0.0288 * (j > NPF / 2 ? j - NPF : j), YT + RT * Math.sin(ang), ZF + RT * Math.cos(ang), 1);
            putRGB(tc, q, i % 2 ? 0x8fa0c8 : 0x56648c);
            q++;
          }
        }
        tub.instanceMatrix.needsUpdate = true;
        g.add(tub);
        var posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, YT - RT, 0.1), dark, 3);
        [-4.0, 0, 4.0].forEach(function (x, k) { m4.makeTranslation(x, (YT - RT) / 2, ZF); posts.setMatrixAt(k, m4); });
        posts.frustumCulled = false;
        g.add(posts);
        text(g, 'microtubule', -1.3, YT - 0.6, ZF + 0.4, 0.22, css(C.steel));
        text(g, 'minus end', -4.1, YT + 0.6, ZF, 0.18, css(C.steel));
        text(g, 'plus end', 3.85, YT + 0.6, ZF, 0.18, css(C.steel));
        g.add(segsOf([X_W0, YT - 0.55, ZF + 0.4, X_W0 + M_STEP, YT - 0.55, ZF + 0.4, X_W0, YT - 0.62, ZF + 0.4, X_W0, YT - 0.48, ZF + 0.4,
          X_W0 + M_STEP, YT - 0.62, ZF + 0.4, X_W0 + M_STEP, YT - 0.48, ZF + 0.4], C.paper, 0.9));
        text(g, '8 nm', X_W0 + M_STEP / 2 + 0.55, YT - 0.55, ZF + 0.4, 0.2, css(C.paper));

        // The walker: two heads, a neck, a stalk and its cargo.
        var headMat = PW.mat(C.amber, { emissive: 0.55, rough: 0.4 });
        head1 = at(g, ball(0.15, headMat, 14), 0, Y_HEAD, ZF);
        head2 = at(g, ball(0.15, PW.mat(0xff8f3a, { emissive: 0.55, rough: 0.4 }), 14), 0, Y_HEAD, ZF);
        legs = segsOf(new Array(18).fill(0), C.paper, 0.95);
        legs.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
        cargo = at(g, ball(R_CARGO, PW.mat(C.violet, { emissive: 0.3, rough: 0.5, opacity: 0.9 })), 0, Y_CARGO, ZF);
        puff = at(g, ball(1, new THREE.MeshBasicMaterial({ color: C.mint }), 10), 0, Y_HEAD, ZF);
        puff.visible = false;
        g.add(legs);
        // The load: a trap that pulls the cargo back through a springy tether.
        var trapPost = rod(g, X_TRAP, 0, Y_CARGO + 0.15, ZF, 0.06, steel);
        var trapFoot = at(g, box(0.5, 0.1, 0.5, dark), X_TRAP, 0.05, ZF);
        text(g, 'optical trap', X_TRAP + 0.45, Y_CARGO + 0.45, ZF, 0.2, css(C.steel));
        spring = dynLine(NSP, C.coral, 0.85);
        arrLoad = PW.arrow(C.coral);
        labLoad = text(g, '', 0, Y_CARGO + 1.0, ZF, 0.22, css(C.coral));
        g.add(spring, arrLoad);
        labWalk = text(g, '', 1.4, 0.55, ZF + 0.9, 0.24, css(C.amber));
        text(g, 'each step burns one ATP', 1.4, 0.24, ZF + 0.9, 0.2, css(C.mint));
        fuelBeads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: C.mint }), NATP);
        fuelBeads.frustumCulled = false;
        g.add(fuelBeads);
        for (i = 0; i < NATP; i++) { atX[i] = -4 + 8 * Math.random(); atY[i] = 1.95 + 0.9 * Math.random(); atZ[i] = -0.5 + Math.random(); }
        labAtp = text(g, '', 3.3, 3.2, ZF, 0.22, css(C.mint));
        thermo = thermometer(g, 4.75, 0.2, 2.5, 1.5, 280, 320, [280, 300, 320], 'K');

        // ── Behind: the flashing ratchet. ──
        var board = PW.mat(C.slate, { rough: 0.8, opacity: 0.6 });
        board.depthWrite = false;
        var ratchetBoard = at(g, box(10.3, 2.3, 0.05, board), 0, YR + 0.72, ZB - 0.5);
        at(g, box(10.3, 0.06, 0.7, slate), 0, YR - 0.05, ZB);
        ridge = segsOf(new Array(NPER * 12 * 3).fill(0), C.sky, 0.95);
        ridge.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
        parts = crowd(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), NPART);
        for (i = 0; i < NPART; i++) {
          zoff[i] = -0.22 + 0.44 * Math.random();
          parts.setColorAt(i, tint.setHex(i % 10 === 0 ? C.coral : C.amber));
        }
        arrDrift = PW.arrow(C.mint);
        g.add(ridge, parts, arrDrift);
        text(g, 'toy motor: a flashing ratchet', -3.3, YR + 2.25, ZB, 0.24, css(C.sky));
        labFlash = text(g, '', 1.9, YR + 2.25, ZB, 0.24, css(C.paper));
        labDrift = text(g, '', 0, YR - 0.35, ZB + 0.3, 0.24, css(C.mint));
        g.add(segsOf([-5, YR - 0.25, ZB + 0.3, -4, YR - 0.25, ZB + 0.3, -5, YR - 0.32, ZB + 0.3, -5, YR - 0.18, ZB + 0.3, -4, YR - 0.32, ZB + 0.3, -4, YR - 0.18, ZB + 0.3], C.paper, 0.9));
        text(g, '8 nm', -4.5, YR - 0.5, ZB + 0.3, 0.2, css(C.paper));
        // The old model's ghost: a pale dashed ring for Newton's bead, a dashed leader and its label. Hidden unless the toggle is on.
        var gf = [], gk;
        for (gk = 0; gk < 12; gk++) {
          var ga = gk * TAU / 12, gb = ga + TAU / 24;
          gf.push(0.22 * Math.cos(ga), 0.22 * Math.sin(ga), 0, 0.22 * Math.cos(gb), 0.22 * Math.sin(gb), 0);
        }
        for (gk = 0; gk < 6; gk++) gf.push(0, 0.3 + 0.2 * gk, 0, 0, 0.41 + 0.2 * gk, 0);
        gh = new THREE.Group();
        gh.add(segsOf(gf, C.paper, 0.9));
        labGhost = text(gh, '', 0, 1.62, 0, 0.22, css(C.paper));
        gh.position.set(0, YR + 0.07, ZB + 0.32);
        gh.visible = false;
        g.add(gh);
        this.anchors = { head: head1, cargo: cargo, ratchetBoard: ratchetBoard, thermoColumn: thermo.fill };     // voyage: what travels on
        this.voyageStands = [posts, trapPost, trapFoot, thermo.stand];

        built = true;
        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        sync(p, false);
        if (!(dt > 0)) dt = 0;
        s.t += dt;
        if (dt > 0) { walkerStep(dt); ratchetAdvance(dt); }
        draw(dt);
      },
      readout: function () {
        var kT = KB * s.T, v = D_STEP * (s.kf - s.kb), dG = fuelATP(s.atp, s.T);
        var work = s.F * D_STEP * (s.r - 1) / (s.r + 1);       // mean work per ATP: every step, either way, uses one
        var span = s.tm - s.tm0, meas = span > 1e-6 ? D_STEP * (s.n - s.n0) / span : 0;
        driftStats();
        var per = s.fuel ? s.v * (T_ON + T_OFF) : 0;
        var perATP = D_STEP * (s.r - 1) / (s.r + 1);           // mean advance per ATP, backward steps counted
        return [
          ['Walker speed', fmt(v, Math.abs(v) < 20 ? 1 : 0) + ' nm/s net, ' + fmt(s.k, s.k < 20 ? 2 : 1) + ' steps/s at ' + fmt(s.T, 0) + ' K' +
            (s.evSince >= 20 && span > 0 ? ' (counted: ' + fmt(meas, Math.abs(meas) < 20 ? 1 : 0) + ' nm/s)' : '')],
          ['Ratchet drift', (drifting() ? signed(s.v, 1) + ' ± ' + fmt(s.se, 1) + ' nm/ms, ' + (s.v > 0 ? 'forward' : 'backward')
            : 'none: ' + signed(s.v, 2) + ' ± ' + fmt(s.se, 2) + ' nm/ms is zero within the noise') +
            '; its teeth are ' + fmt(U_0 / kT, 1) + ' k_BT high (k_BT = ' + fmt(kT, 2) + ' pN·nm)'],
          ['Advance per unit of fuel', 'ratchet: ' + (s.fuel ? fmt(per, 2) + ' nm per flash, of an 8 nm tooth' : 'no flashing, so no fuel and no advance') + '. Walker: ' +
            fmt(perATP, 2) + ' nm per ATP, of an 8 nm step'],
          ['Forward : backward steps', ratioText(s.r) + '. Stall (1 : 1) at ' + fmt(F_STALL, 1) + ' pN; the limit ΔG_ATP/8 nm is ' + fmt(dG / D_STEP, 1) + ' pN'],
          ['Efficiency, work/fuel', s.F < 0.05 ? '0 %: no load, so all ' + fmt(dG, 0) + ' pN·nm per ATP ends as heat'
            : work <= 0.005 * dG ? 'no work done: ATP is still used, and the load ' + (v < -0.5 ? 'drags the walker back' : 'holds the walker')
            : fmt(100 * work / dG, 0) + ' % (' + fmt(work, 0) + ' of ' + fmt(dG, 0) + ' pN·nm per ATP)']
        ];
      },
      ghost: {
        of: 2,
        text: 'The pale dashed ring is a bead obeying Newton\'s law alone: force, mass and drag, no random kicks. Both slide into a valley; neither coasts. Then Newton\'s bead sits still, while the real particles jiggle and move on.'
      },
      tools: {
        // Hill and ball: the ratchet's sawtooth as it is now (flat while a flash has it switched off), three teeth wide,
        // in units of k_BT, with the first twelve particles folded into that window. The walker has no energy curve in
        // this model (it is a fit of rates), so the load does not appear here.
        hill: function () {
          var kT = KB * s.T, top = U_0 / kT, y = s.on ? top : 0, w = (1 - s.a) * D_STEP, win = 3 * D_STEP, i;
          // The window starts on a peak, so that the valleys lie inside it: x is measured from that peak.
          for (i = 0; i < 3; i++) {
            var xv = i * D_STEP, q = 4 * i;
            hillCurve[q][0] = xv; hillCurve[q][1] = y;
            hillCurve[q + 1][0] = xv + (D_STEP - w) / 2; hillCurve[q + 1][1] = y / 2;
            hillCurve[q + 2][0] = xv + D_STEP - w; hillCurve[q + 2][1] = 0;
            hillCurve[q + 3][0] = xv + D_STEP - w / 2; hillCurve[q + 3][1] = y / 2;
          }
          hillCurve[12][0] = win; hillCurve[12][1] = y;
          for (i = 0; i < 12; i++) hillBalls[i] = (xs[i] - w) - win * Math.floor((xs[i] - w) / win);
          return { curve: hillCurve, ball: hillBalls, range: [0, 1.1 * top],
            note: s.on ? 'Sawtooth on: teeth ' + PW.fmt(top, 1) + ' k_BT high' : 'Sawtooth off: particles spread freely' };
        },
        // Thermometer and shares: the temperature slider, and the walker's share of steps that go forward, r/(1 + r).
        heat: function () {
          var share = s.r / (1 + s.r);
          if (!(share >= 0 && share <= 1)) share = s.r > 1 ? 1 : 0;
          return { t: clamp((s.T - 280) / 40, 0, 1), share: share, note: PW.fmt(s.T, 0) + ' K · ' + PW.fmt(100 * share, 1) + ' % of steps go forward' };
        }
      },
      data: function () {
        return { title: 'Speed against load', cols: ['load (pN)', 'speed at this ATP level (nm/s)', 'speed with plenty of ATP (nm/s)'],
          rows: fillRows(dRows, NFV, [fvX, fvY, fvTop]) };
      },
      panel: {
        title: 'Force against speed; steps in time',
        draw: function (ctx, w, h) {
          var vTop = Math.max(1000, niceTop(fvTop[0]));       // a warm walker is faster: the axis grows with it
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 9, ymin: -0.2 * vTop, ymax: vTop, xLabel: 'load (pN)', yLabel: 'speed (nm/s)', xTicks: 3, yTicks: 6 });
          dashed(ctx, ax, fvX, fvTop, css(C.steel), 1.2);
          PW.plotLine(ctx, ax, fvX, fvY, css(C.amber), 2.2);
          seg(ctx, ax.X(F_STALL), ax.Y(0) - 16, ax.X(F_STALL), ax.Y(0), MUTED, 1, [3, 3]);
          dot(ctx, ax.X(F_STALL), ax.Y(0), 4, css(C.coral));
          note(ctx, 'stall ' + fmt(F_STALL, 1) + ' pN', ax.X(F_STALL), ax.Y(0) - 23, css(C.coral), 'center');
          note(ctx, 'dashed: plenty of ATP', ax.x0 + 6, ax.y1 - 9, css(C.steel));
          dot(ctx, ax.X(s.F), ax.Y(clamp(D_STEP * (s.kf - s.kb), -0.2 * vTop, vTop)), 5, css(C.white));
          var iw = Math.round((ax.x1 - ax.x0) * 0.56), ih = Math.round((ax.y1 - ax.y0) * 0.5);
          staircase(ctx, ax.x1 - iw - 3, ax.y0 + 3, iw, ih);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`m\,\dot v = -\gamma v + F + \zeta(t) \quad\xrightarrow{\ m/\gamma\,\to\,0\ }\quad dx = \frac{F}{\gamma}\,dt + \sqrt{2D\,dt}\;\xi`,
            note: 'The Langevin equation. For a protein in water, friction wins over inertia within picoseconds, so velocity simply follows force, plus random kicks. ζ(t) is the random force; ξ is a standard normal number.' },
          { tex: String.raw`D = \frac{k_BT}{\gamma}, \qquad \gamma = 6\pi\eta a`,
            note: 'The Einstein relation: the same collisions cause the drag γ and the jiggling D. For a sphere of radius a in a liquid of viscosity η, Stokes gives γ.' },
          { tex: String.raw`P_{\text{eq}}(x) \propto e^{-U(x)/k_BT} \qquad\Longrightarrow\qquad J = 0`,
            note: 'In any fixed potential, however lopsided, the particles settle into the Boltzmann distribution and the net current J is zero. Noise at one temperature cannot be turned into steady motion.' },
          { tex: String.raw`\langle\Delta x\rangle \;\lesssim\; L\left[\,Q\!\left(\frac{(1-a)L}{\sqrt{2Dt_{\text{off}}}}\right) - Q\!\left(\frac{aL}{\sqrt{2Dt_{\text{off}}}}\right)\right], \qquad Q(z) = \int_z^\infty \frac{e^{-u^2/2}}{\sqrt{2\pi}}\,du`,
            note: 'Drift per flash of a ratchet with period L. While the potential is off the particles spread; the near peak, (1 − a)L ahead, is passed more often than the far one, aL behind. It is zero for a = 1/2.' },
          { tex: String.raw`\frac{1}{k} = \frac{1}{k_{\text{chem}}} + \frac{1}{k_{\text{mech}}}, \qquad k_{\text{chem}} = A\,k_0\,\frac{[\mathrm{ATP}]}{[\mathrm{ATP}] + K_M}, \qquad k_{\text{mech}} = A\,k_m\,e^{-F\delta/k_BT}, \qquad A = e^{\frac{E_a}{R}\left(\frac{1}{298\ \text{K}} - \frac{1}{T}\right)}`,
            note: 'The walker: a model fitted to measurements on single kinesin molecules. Each step waits for two stages in turn, a chemical one that needs ATP and a mechanical one that the load F slows. k is the number of steps per second. A is the Arrhenius factor, 1 at 298 K, with the measured activation energy E_a = 50 kJ/mol.' },
          { tex: String.raw`\begin{aligned} r &= \frac{\text{forward steps}}{\text{backward steps}} = e^{(E_r - F\delta_r)/k_BT}, & v &= d\,k\,\frac{r-1}{r+1} \\[4pt] F_{\text{stall}} &= \frac{E_r}{\delta_r} = 7.0\ \text{pN} \;<\; \frac{\Delta G_{\text{ATP}}}{d} \approx 12.5\ \text{pN}, & \eta &= \frac{F\,d}{\Delta G_{\text{ATP}}}\cdot\frac{r-1}{r+1} \end{aligned}`,
            note: 'Carter and Cross (2005) measured the ratio r: 802·e^(−0.95·F/pN). It is 1 at the stall force, where the mean speed v is zero. In the model every step of d = 8 nm, forward or backward, uses one ATP, so the efficiency η also falls to zero at stall. The second law alone would allow a pull of ΔG_ATP/d.' }
        ],
        derive: [
          String.raw`A protein in water lives at very low Reynolds number: for a 10 nm object moving at 1 µm/s it is about \(10^{-8}\). Inertia does not count. Stop pushing and the protein stops within picoseconds (\(m/\gamma \approx 10^{-12}\) s), having coasted far less than the width of an atom. So Newton's law loses its acceleration term and velocity equals force over drag: \( v = F/\gamma \).`,
          String.raw`Water molecules also kick the protein at random. Adding that noise gives the overdamped Langevin equation \( dx = (F/\gamma)\,dt + \sqrt{2D\,dt}\,\xi \). With no force it is pure diffusion, \( \langle x^2\rangle = 2Dt \). With a force, the particles must end in the Boltzmann distribution, and that fixes the strength of the noise: \( D = k_BT/\gamma \), the Einstein relation. At 298 K, \( k_BT = 4.11 \) pN·nm.`,
          String.raw`Can a lopsided track turn these kicks into motion? Feynman's ratchet and pawl says no. With the sawtooth always on, the particles reach equilibrium, \( P \propto e^{-U/k_BT} \). There every hop over a peak is matched, on average, by a hop back: detailed balance. The shape of the sawtooth changes where the particles sit, not which way they go. A steady drift would be work drawn from a single heat bath, which the second law forbids. On the island, untick "Flashing on" and the drift is zero within the noise at every temperature.`,
          String.raw`Now switch the potential off and on. That takes energy from outside, which is the fuel. Off: the particles spread freely, by \( \sqrt{2Dt_{\text{off}}} = 2.5 \) nm in 0.05 ms. On: each slides into the valley it finds itself in. A particle that has passed the near peak, \( (1-a)L \) ahead, lands one valley forward. Far fewer have passed the far peak, \( aL \) behind. The result is a net drift forward. It needs both things: fuel and asymmetry. A symmetric sawtooth (\(a = 0.5\)) gives no drift even while it flashes. The formula above is an upper estimate: it assumes that every particle starts on the valley floor and has time to settle. The island measures 55 to 60 % of it.`,
          String.raw`Kinesin is not a flashing ratchet. The ratchet is the simplest proof that fuel plus asymmetry gives one-way motion out of noise, and it is a loose machine: on the island it gains about 1.2 nm per flash, 15 % of its 8 nm tooth, because most particles end a flash in the valley they started in. Kinesin is built on the same two ingredients, with ATP as the fuel and a track that has a direction as the asymmetry, but it is a far tighter machine. It has two heads that bind a microtubule in turn, hand over hand. Each ATP moves the molecule one tubulin pair along: \( d = 8 \) nm per ATP, and with no load about 800 forward steps for each backward one. The readout row "Advance per unit of fuel" sets the two side by side. Diffusion over 8 nm takes a real protein about a microsecond; the chemical steps take milliseconds. So the model gives each step two stages, one after the other. The chemical stage waits for ATP, at the Michaelis–Menten rate \( k_{\text{chem}} = k_0[\mathrm{ATP}]/([\mathrm{ATP}] + K_M) \) with \( k_0 = 160 \) per second at 298 K and \( K_M = 80 \) µM. The mechanical stage follows at the rate \( k_{\text{mech}} \). The mean waiting times add: \( 1/k = 1/k_{\text{chem}} + 1/k_{\text{mech}} \).`,
          String.raw`A load \(F\) pulling backward does not slow the chemical stage. It slows the mechanical stage, which must cross a barrier against the load: \( k_{\text{mech}} = k_m e^{-F\delta/k_BT} \), with \( k_m = 330 \) per second at 298 K. Carter and Cross (Nature, 2005) found that above 3 pN the waiting time grows as \( e^{0.57F/\text{pN}} \), which gives \( \delta = 0.57\,k_BT/\text{pN} = 2.3 \) nm. They also counted the steps each way: forward steps outnumber backward steps by \( r = 802\,e^{-0.95F/\text{pN}} \), at 10 µM ATP as at 1 mM. The model writes this as \( r = e^{(E_r - F\delta_r)/k_BT} \) with \( E_r = 27.5 \) pN·nm and \( \delta_r = 3.9 \) nm, which is their fit if it is taken to hold at 298 K. The mean speed is \( v = d\,k\,(r-1)/(r+1) \). With no load the mechanical stage takes 3 ms of the 10 ms per step, so even a light load slows the walker: at 3 pN the speed has more than halved. The speed is zero where \( r = 1 \): the stall force \( E_r/\delta_r = 7.0 \) pN, at any ATP level. Above it the walker steps slowly backward, at about 12 nm/s.`,
          String.raw`How good is the engine? One ATP is worth \( \Delta G_{\text{ATP}} \approx 100 \) pN·nm, so the second law allows a pull of up to \( \Delta G_{\text{ATP}}/d = 12.5 \) pN. Kinesin stalls at 7 pN, a little over half of that. The reason is that a backward step is not a forward step run in reverse. Carter and Cross found that a backward step, like a forward one, waits for ATP to bind, so it is unlikely to make ATP. The model takes it that each step either way burns one ATP; for backward steps that is an assumption, not a measurement. The work done per ATP is then \( Fd\,(r-1)/(r+1) \) on average, and the efficiency is \( \eta = Fd\,(r-1)/[(r+1)\,\Delta G_{\text{ATP}}] \). At 1 mM ATP it peaks at 30 % near 4.7 pN and falls to zero at stall, where the motor burns fuel and gets nowhere.`,
          String.raw`Model values. The walker is a fit to single-molecule measurements, not a derivation. \( \delta \), \( E_r \) and \( \delta_r \) come from Carter and Cross. \( k_0 \) and \( k_m \) are set so that at 1 mM ATP the waiting time per step follows their fit, \( 0.0036\,e^{0.57F/\text{pN}} \) s above 3 pN, while the unloaded speed stays near 800 nm/s. The match is within about 15 %: 23 ms against 20 at 3 pN, 35 against 35 at 4 pN, 56 against 62 at 5 pN and 94 against 110 at 6 pN. The unloaded speed and \( K_M = 80 \) µM are model values of the measured size. The model leaves out that load also weakens ATP binding. So at 10 µM ATP it walks too fast under load: nearly twice the speed their waiting times give at 3 pN, and nearly four times at 5 pN. Temperature: Kawaguchi and Ishiwata (2000) found that single kinesin molecules speed up between 15 and 35 °C with an Arrhenius activation energy of 50 kJ/mol, while the stall force does not change. The model gives both stage rates the factor \( A = e^{(E_a/R)(1/298\,\text{K} - 1/T)} \) with that \( E_a \): 223 nm/s at 280 K, 816 at 298 K and 3260 at 320 K with no load and 1 mM ATP. Below 288 K and above 308 K this goes beyond what they measured. The stall force stays at 7.0 pN, as measured. ATP is worth 100 pN·nm at 1 mM, changing by \( k_BT\ln \) of the concentration. For the ratchet the units are nm, pN and ms: period \( L = 8 \) nm, height \( 41 \) pN·nm (\(10\,k_BT\) at 298 K), on for 0.10 ms, off for 0.05 ms, and a drag \( \gamma = 0.064 \) pN·ms/nm, so that \( D = 64 \) nm²/ms and \( L^2/D = 1 \) ms. That drag is about a thousand times that of a free protein in water: it is chosen so that the times come out in milliseconds. The ratchet steps are Metropolis-checked Langevin steps of 0.0002 ms, which keep detailed balance exact when the potential is on. What you see is slowed: the ratchet plays 0.1 ms each second, and the walker is shown in real time when it takes fewer than 4 steps per second and in slow motion when it is faster; the label under it says by how much.`
        ],
        tryIt: [
          'Keep the defaults, watch the ratchet for half a minute, then untick "Flashing on". Expected: with flashing the drift settles near +8 nm/ms forward and the coral tracer particles creep to the right. That is about 1.2 nm per flash, where the walker gains 8 nm per ATP. Without flashing the drift reads zero within the noise, and stays so at 320 K: shaking alone moves nothing.',
          'Flashing on. Set the asymmetry to 0.5, then 0.6, then 0.9, and give each setting half a minute to settle. Expected: no drift at 0.5, although the potential still flashes. Between +2 and +3 nm/ms at 0.6 and about +11 nm/ms at 0.9.',
          'Walker with no load. Set ATP to 3 (1 mM), then 1.75 (56 µM), then 0 (1 µM). Then go back to ATP 3 and set the temperature to 280 K, then 320 K. Expected: 816 nm/s, then 439 nm/s (close to half the top speed of 860: the unloaded walker reaches half speed at 54 µM), then 15.7 nm/s, about 2 steps a second. At 280 K the walker makes 223 nm/s and at 320 K 3260 nm/s: 3.7 times slower in the cold and 4.0 times faster in the heat.',
          'ATP at 3. Raise the load to 3 pN, then 5, 7 and 9 pN. Then go back to 7 pN and set ATP to 1 (10 µM). Expected: 334 nm/s at 3 pN, with 46 forward steps to 1 backward and an efficiency of 23 %. At 5 pN: 106 nm/s, 6.9 to 1, 30 %. At 7 pN the walker is stalled: 1 nm/s, about 3 steps a second each way, and the staircase wanders up and down. At 9 pN it is dragged backward at 12 nm/s. Back at 7 pN with 10 µM ATP it is still stalled: the stall force does not depend on ATP.'
        ],
        facts: [
          'Kinesin takes 8 nm steps: Svoboda, Schmidt, Schnapp and Block measured them with an optical trap in 1993.',
          'With plenty of ATP and no load, kinesin walks at up to about 800 nm/s at room temperature: a hundred steps a second. Reported stall forces run from 5 to 8 pN. Warmth speeds it up, with an activation energy of 50 kJ/mol between 15 and 35 °C, and leaves the stall force unchanged (Kawaguchi and Ishiwata, 2000).',
          'Carter and Cross (Nature, 2005) pulled single kinesin molecules backward with an optical trap. Forward and backward steps were equally likely near 7 pN, at 10 µM ATP as at 1 mM. Above that the motor walked backward in 8 nm steps, at loads up to 15 pN.',
          'Splitting ATP in a cell yields about 20 to 25 k_BT, roughly 100 pN·nm. k_BT is 4.1 pN·nm at room temperature.'
        ],
        refs: [
          'Howard, Mechanics of Motor Proteins and the Cytoskeleton',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, vol. I, ch. 46'
        ],
        hood: {
          model: [
            String.raw`Walker: each step waits for two stages in turn, \(k_{\text{chem}} = A \cdot 160\ \text{s}^{-1}\,[\text{ATP}]/([\text{ATP}] + 80\ \mu\text{M})\) and \(k_{\text{mech}} = A \cdot 330\ \text{s}^{-1}\,e^{-F \cdot 2.3\,\text{nm}/k_BT}\), and then goes forward with chance \(r/(1+r)\), \(r = e^{(27.5\ \text{pN nm} - F \cdot 3.91\ \text{nm})/k_BT}\), otherwise back. \(A = e^{(E_a/R)(1/298\,\text{K} - 1/T)}\) with \(E_a = 50\) kJ/mol. One ATP is worth \(100\ \text{pN nm} + k_BT\ln([\text{ATP}]/1\,\text{mM})\).`,
            String.raw`Ratchet: \(dx = (F/\gamma)\,dt + \sqrt{2D\,dt}\,\xi\) in a sawtooth of period 8 nm and height 41.1 pN·nm (10 \(k_BT\) at 298 K, the same at every temperature), which climbs over \((1-a) \cdot 8\) nm and falls over \(a \cdot 8\) nm. \(\gamma = 0.0643\) pN·ms/nm, so \(D = k_BT/\gamma = 64\) nm²/ms at 298 K. On for 0.10 ms, off for 0.05 ms.`,
            'What is measured and what is chosen: the 2.3 nm and the ratio 802·e^(−0.95·F/pN) are the fits of Carter and Cross, written as energies at 298 K; E_a is from Kawaguchi and Ishiwata. Model values: 160 and 330 per second (set to follow Carter and Cross\'s waiting times with about 800 nm/s unloaded), 80 µM, 100 pN·nm, and everything about the ratchet.'
          ],
          method: 'Walker: event by event. The wait to the next step is the sum of two exponential waiting times; the direction is then drawn. When the walker takes more than 4 steps per second its clock is slowed by 4/k, so the scene never shows more than 4 steps a second, and the label says by how much. A moved slider draws a fresh wait. Ratchet: 150 particles, 15 per valley at the start, placed by an exact Boltzmann draw. While the potential is on, each step of 0.0002 ms is a Langevin step checked by the Metropolis rule, which keeps detailed balance exact across the kinks of the sawtooth; while it is off the step is a plain Gaussian. The scene plays 0.1 ms of ratchet time per second (500 steps), at most 40 steps a frame. A change of asymmetry, temperature or flashing starts the ratchet again. The old model\'s ghost is one body obeying m·dv/dt = F − γ·v with no random force: F is the same sawtooth force (zero while the potential is off), γ the ratchet\'s drag, m the mass of a 100 kDa protein (1.66×10⁻²² kg). It starts at rest where one particle started, each 0.0002 ms step is the exact solution for a constant force, and it is parked when it reaches a valley floor; the coasting distance on its label is (F/γ)·(m/γ), far too small to draw.',
          observables: 'Walker speed is the model value d·(k₊ − k₋); "counted" is 8 nm times the net steps over the walker\'s own clock since the last change, shown after 20 steps. Ratchet drift is the mean displacement of the 150 particles since the restart over the elapsed ratchet time, ± its standard error; it counts as a drift after 0.02 ms and beyond 3.5 standard errors. Per flash is the drift times 0.15 ms. Advance per ATP is d(r − 1)/(r + 1). Efficiency is F·d·(r − 1)/(r + 1) over the worth of one ATP, which assumes one ATP per step either way. The graph samples 91 loads from 0 to 9 pN, at the current ATP level and at an unlimited one. The staircase shows the last 8 s, at most 64 steps.',
          units: 'Nanometres, piconewtons and milliseconds throughout; k_B = 0.0138065 pN·nm/K. Walker layer: 0.25 m per 8 nm step, real time up to 4 steps per second and slow motion above. Ratchet layer: 1 m per 8 nm tooth, 0.1 ms per second. The ratchet\'s drag is about a thousand times that of a free protein in water, chosen so that its times fall in milliseconds; the drag enters the drift per flash only through the ratio of the flash times to L²/D = 1 ms.',
          limits: 'The walker is a fit, not a mechanism: no heads, no sub-steps, and it never lets go, where a real kinesin falls off after about a hundred steps. Load does not weaken ATP binding, so at low ATP under load it walks too fast (Theory gives the size). Backward steps are assumed to burn ATP. The Arrhenius factor is applied to both stages alike and is an extrapolation outside 15 to 35 °C. The ratchet carries no load, so its efficiency against a force is not measured, and its teeth keep their height in pN·nm while k_BT changes. Typed asymmetries below 0.5 turn the teeth round, and the drift reverses.',
          open: 'How kinesin\'s two heads stay out of step is still argued: whether strain passed through the neck linkers holds back ATP binding on the front head, speeds the release of the rear head, or both. Whether a backward step under load burns an ATP, as assumed here, has not been measured directly. For Brownian motors in general, how close a noisy machine can come at a finite speed to the efficiency the second law allows is an active question.',
          primary: [
            'Svoboda, Schmidt, Schnapp and Block, Nature 365, 721 (1993)',
            'Visscher, Schnitzer and Block, Nature 400, 184 (1999)',
            'Yildiz, Tomishige, Vale and Selvin, Science 303, 676 (2004)',
            'Carter and Cross, Nature 435, 308 (2005)',
            'Kawaguchi and Ishiwata, Biochem. Biophys. Res. Commun. 272, 895 (2000)',
            'Magnasco, Phys. Rev. Lett. 71, 1477 (1993)',
            'Astumian and Bier, Phys. Rev. Lett. 72, 1766 (1994)'
          ]
        }
      }
    });
  })();
})();
