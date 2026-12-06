(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function fmt(x, d) {
    var s = x.toFixed(d === undefined ? 2 : d);
    return (parseFloat(s) === 0 ? s.replace('-', '') : s).replace('-', '−');
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.value; });
    return o;
  }
  var css = PW.css;
  function rgba(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  function basic(hex, opacity) {
    var o = { color: hex };
    if (opacity !== undefined && opacity < 1) { o.transparent = true; o.opacity = opacity; o.depthWrite = false; }
    return new THREE.MeshBasicMaterial(o);
  }
  function lineMat(hex, opacity) {
    var o = { color: hex };
    if (opacity !== undefined && opacity < 1) { o.transparent = true; o.opacity = opacity; }
    return new THREE.LineBasicMaterial(o);
  }
  // A line object over a Float32Array of xyz triples that is rewritten in place.
  function dynLine(Ctor, arr, material) {
    var geo = new THREE.BufferGeometry();
    var attr = new THREE.BufferAttribute(arr, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    var o = new Ctor(geo, material);
    o.frustumCulled = false;
    return o;
  }
  function place(obj, x, y, z) { obj.position.set(x, y, z); return obj; }
  function instanced(geo, material, n) {
    var m = new THREE.InstancedMesh(geo, material, n);
    m.frustumCulled = false;
    return m;
  }
  // A unit box that stands on its base: scale.y is its height.
  function standingBox() {
    var geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    return geo;
  }
  // A flat arrow in the XY plane, pointing up, centred on the origin.
  function flatArrow(hgt) {
    var w = hgt * 0.09, hw = hgt * 0.3, y0 = -hgt / 2, y1 = hgt / 2 - hgt * 0.4, y2 = hgt / 2;
    var v = new Float32Array([-w, y0, 0, w, y0, 0, w, y1, 0, -w, y0, 0, w, y1, 0, -w, y1, 0, -hw, y1, 0, hw, y1, 0, 0, y2, 0]);
    var n = new Float32Array(27);
    for (var i = 0; i < 9; i++) n[i * 3 + 2] = 1;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    return geo;
  }
  // Colour on a ramp of [value, hex] stops, written into a THREE.Color.
  function ramp(stops, v, out) {
    var n = stops.length, i = 1;
    if (v <= stops[0][0]) return out.setHex(stops[0][1]);
    if (v >= stops[n - 1][0]) return out.setHex(stops[n - 1][1]);
    while (i < n - 1 && v > stops[i][0]) i++;
    var a = stops[i - 1], b = stops[i], f = (v - a[0]) / (b[0] - a[0]);
    var r = ((a[1] >> 16) & 255) + (((b[1] >> 16) & 255) - ((a[1] >> 16) & 255)) * f;
    var g = ((a[1] >> 8) & 255) + (((b[1] >> 8) & 255) - ((a[1] >> 8) & 255)) * f;
    var bl = (a[1] & 255) + ((b[1] & 255) - (a[1] & 255)) * f;
    return out.setRGB(r / 255, g / 255, bl / 255);
  }
  var SUPD = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
  function sup(n) {
    var s = String(Math.round(n)), o = '';
    for (var i = 0; i < s.length; i++) o += SUPD[s.charCodeAt(i) - 48] || '';
    return o;
  }

  // Panel helpers: drawing inside the frame returned by PW.axes.
  function clipFrame(ctx, ax) {
    ctx.beginPath();
    ctx.rect(Math.min(ax.x0, ax.x1), Math.min(ax.y0, ax.y1), Math.abs(ax.x1 - ax.x0), Math.abs(ax.y1 - ax.y0));
    ctx.clip();
  }
  function seg2(ctx, ax, xa, ya, xb, yb, color, width, dash) {
    ctx.save();
    clipFrame(ctx, ax);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(ax.X(xa), ax.Y(ya));
    ctx.lineTo(ax.X(xb), ax.Y(yb));
    ctx.stroke();
    ctx.restore();
  }
  function dashed(ctx, ax, xs, ys, n, color) {
    ctx.save();
    clipFrame(ctx, ax);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var py = clamp(ax.Y(ys[i]), -2000, 2000);
      if (i === 0) ctx.moveTo(ax.X(xs[i]), py); else ctx.lineTo(ax.X(xs[i]), py);
    }
    ctx.stroke();
    ctx.restore();
  }
  function note(ctx, str, px, py, color, align) {
    ctx.save();
    ctx.font = '11px "Inter", system-ui, sans-serif';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, px, py);
    ctx.restore();
  }
  var dotX = new Float32Array(1), dotY = new Float32Array(1);
  function dot(ctx, ax, x, y, color, radius) {
    dotX[0] = x; dotY[0] = y;
    PW.plotDots(ctx, ax, dotX, dotY, color, radius);
  }
  function ring(ctx, ax, x, y, color, radius) {
    ctx.save();
    clipFrame(ctx, ax);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ax.X(x), ax.Y(y), radius, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  var SYM = ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr ' +
    'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu ' +
    'Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U').split(' ');
  var ELEMENT = ('hydrogen helium lithium beryllium boron carbon nitrogen oxygen fluorine neon sodium magnesium aluminium silicon ' +
    'phosphorus sulfur chlorine argon potassium calcium scandium titanium vanadium chromium manganese iron cobalt nickel copper zinc ' +
    'gallium germanium arsenic selenium bromine krypton rubidium strontium yttrium zirconium niobium molybdenum technetium ruthenium ' +
    'rhodium palladium silver cadmium indium tin antimony tellurium iodine xenon caesium barium lanthanum cerium praseodymium neodymium ' +
    'promethium samarium europium gadolinium terbium dysprosium holmium erbium thulium ytterbium lutetium hafnium tantalum tungsten ' +
    'rhenium osmium iridium platinum gold mercury thallium lead bismuth polonium astatine radon francium radium actinium thorium ' +
    'protactinium uranium').split(' ');
  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ───────────────────────── 29. Making the elements ─────────────────────────
  (function () {
    // Semi-empirical mass formula. Coefficients in MeV: the set tabulated as "Least-squares fit (1)" in Wikipedia's article
    // "Semi-empirical mass formula" (no primary source is given there); the pairing term is ±12/√A.
    // This is a model: good to about 1 % from A ≈ 20 up, poor for the lightest nuclei.
    var AV = 15.8, AS = 18.3, AC = 0.714, AA = 23.2, AP = 12;
    var DNH = 0.782;                 // MeV: (m_n − m_H)c², a neutron against a hydrogen atom (measured)
    var MH = 938.783, MN = 939.565;  // MeV: rest energy of a hydrogen atom and of a neutron (measured)
    var B_HE4 = 28.296;              // MeV, measured
    var ZMAX = 92, NTOP = 160;
    var CELL = 0.06, TILT = 0.5, PINTOP = 1.45;      // chart: metres per nucleus, tilt of the board, height of the pins
    var FM = 0.14;                   // metres per femtometre in the model nucleus
    var R0 = 1.2 * FM;               // nuclear radius R = r₀·A^(1/3) with r₀ = 1.2 fm
    var RN = 0.8 * R0;               // drawn radius of one nucleon
    var CAP = 256;                   // most nucleons drawn: 92 + 160 = 252
    var NX = -2.7, NY = 5.6, NZ = -2.2;
    var PERIOD = 8;                  // s, one loop of a process
    var G1 = 0.7548776662466927, G2 = 0.5698402909980532;       // a low-discrepancy pair, for even directions
    var TET = [1, 1, 1, 1, -1, -1, -1, 1, -1, -1, -1, 1];

    // Measured total binding energies in MeV, from the AME2020 atomic masses: B = (Z·m_H + N·m_n − M)c², rounded.
    // What each nucleus really does: d: 0 stable, 1 β⁻, 3 α. ¹⁴¹Ba and ⁹²Kr have atomic masses 140.914404 u and 91.926173 u.
    var MEAS = {}, measA = [], measB = [];
    [[1, 0, 0, 0], [1, 1, 2.2246, 0], [1, 2, 8.482, 1], [2, 1, 7.718, 0], [2, 2, 28.296, 0], [3, 4, 39.245, 0], [6, 6, 92.162, 0],
      [8, 8, 127.619, 0], [10, 10, 160.645, 0], [14, 14, 236.537, 0], [20, 20, 342.052, 0], [26, 30, 492.260, 0], [28, 34, 545.262, 0],
      [36, 56, 783.17, 1], [38, 50, 768.47, 0], [50, 70, 1020.54, 0], [56, 85, 1173.98, 1], [79, 118, 1559.38, 0], [82, 126, 1636.43, 0],
      [92, 143, 1783.87, 3], [92, 146, 1801.69, 3]].forEach(function (q) {
      MEAS[q[0] * 1000 + q[1]] = { B: q[2], d: q[3] };
      if (q[0] + q[1] > 1) { measA.push(q[0] + q[1]); measB.push(q[2] / (q[0] + q[1])); }
    });

    // Energies of the three processes, from measured masses only.
    // Fusion counts everything that 4 hydrogen atoms give up on the way to one helium atom: the kinetic energy,
    // the two positrons annihilating with two electrons, and the roughly 2 % that the two neutrinos carry off.
    var PROC = {
      fusion: { Z: 2, N: 2, Q: B_HE4 - 2 * DNH, rest: 4 * MH, eq: '4 ¹H → ⁴He + 2 e⁺ + 2 ν', pins: [[1, 0, -0.32], [2, 2, 0.34]] },
      alpha3: { Z: 6, N: 6, Q: 92.162 - 3 * B_HE4, rest: 3 * 3728.40, eq: '3 ⁴He → ¹²C', pins: [[2, 2, -0.32], [6, 6, 0.36]] },
      fission: { Z: 92, N: 143, Q: 1173.98 + 783.17 - 1783.87, rest: 235.04393 * 931.494 + MN, eq: '²³⁵U + n → ¹⁴¹Ba + ⁹²Kr + 3 n',
        pins: [[92, 143, 0], [56, 85, 0], [36, 56, 0]] }
    };

    var controls = [
      { key: 'Z', label: 'Protons Z', plain: 'Protons', lvl: 1, min: 1, max: ZMAX, step: 1, value: 26, unit: '' },
      { key: 'N', label: 'Neutrons N (kept near the valley)', plain: 'Neutrons', lvl: 1, min: 0, max: NTOP, step: 1, value: 30, unit: '' },
      { key: 'proc', label: 'Process', lvl: 2, type: 'select', value: 'none', options: [
        { value: 'none', label: 'None' },
        { value: 'fusion', label: 'Fusion in the Sun: 4 ¹H → ⁴He' },
        { value: 'alpha3', label: 'Triple alpha: 3 ⁴He → ¹²C' },
        { value: 'fission', label: 'Fission: ²³⁵U + n → ¹⁴¹Ba + ⁹²Kr + 3n' }] }
    ];

    function semf(Z, N) {
      var A = Z + N;
      if (A < 2 || Z < 0 || N < 0) return 0;          // one nucleon has nothing to bind to
      var d = (A % 2) ? 0 : ((Z % 2) ? -AP : AP) / Math.sqrt(A);
      return AV * A - AS * Math.pow(A, 2 / 3) - AC * Z * (Z - 1) / Math.pow(A, 1 / 3) - AA * (A - 2 * Z) * (A - 2 * Z) / A + d;
    }
    function known(Z, N) { return MEAS[Z * 1000 + N]; }
    function bind(Z, N) { var m = known(Z, N); return m ? m.B : semf(Z, N); }       // measured where tabulated
    function perNucleon(Z, N) { return Z + N > 1 ? bind(Z, N) / (Z + N) : 0; }
    function zRule(A) { return A / (2 + 0.015 * Math.pow(A, 2 / 3)); }
    function colH(b) { return 0.03 + 0.26 * Math.max(0, b - 5); }                     // column height, m, for B/A in MeV
    function cx(N) { return (N - NTOP / 2) * CELL; }
    function cz(Z) { return -Z * CELL; }
    function nuclide(Z, N) { return sup(Z + N) + SYM[Z - 1]; }

    // zb[A]: the Z of least atomic mass for each A, from the formula (it counts the neutron–hydrogen mass difference).
    // lo[Z]..hi[Z]: the band of neutron numbers shown and allowed for each Z, around the valley.
    var zb = new Int16Array(260), lo = new Int16Array(ZMAX + 1), hi = new Int16Array(ZMAX + 1);
    var NCV = 249, curveA = new Float32Array(NCV), curveB = new Float32Array(NCV), peakA = 2, peakB = 0;
    (function () {
      var A, Z, N, v, bv;
      for (A = 1; A < 260; A++) {
        bv = -1e9;
        for (Z = 0; Z <= A; Z++) { v = semf(Z, A - Z) + Z * DNH; if (v > bv) { bv = v; zb[A] = Z; } }
      }
      for (Z = 1; Z <= ZMAX; Z++) {
        var nv = 0, d = 1e9, w = Math.round(1.5 + 0.16 * Z);
        for (N = 0; N <= 2 * Z + 20; N++) { v = Math.abs(zRule(Z + N) - Z); if (v < d) { d = v; nv = N; } }
        lo[Z] = Math.max(Z === 1 ? 0 : 1, nv - w);
        hi[Z] = Math.min(NTOP, nv + w);
        while (lo[Z] < hi[Z] && Z + lo[Z] > 1 && !(bind(Z, lo[Z]) > 0)) lo[Z]++;
        while (hi[Z] > lo[Z] && !(bind(Z, hi[Z]) > 0)) hi[Z]--;
      }
      lo[3] = lo[4] = 3;             // ⁵Li and ⁶Be fall apart at once: start lithium and beryllium at ⁶Li and ⁷Be
      for (var i = 0; i < NCV; i++) {
        A = i + 2;
        curveA[i] = A;
        curveB[i] = semf(zb[A], A - zb[A]) / A;
        if (curveB[i] > peakB) { peakB = curveB[i]; peakA = A; }
      }
    })();

    var COLS = [[0, 0x1c2340], [5, 0x3b3a7a], [7, 0x4f8fd6], [8, 0x58d6c0], [8.5, 0xffb547], [8.8, 0xfff2c8]];
    var LEGEND = [5, 6, 7, 8, 8.8];

    var s = { Z: 26, N: 30, A: 56, pZ: NaN, pN: NaN, pProc: '', proc: 'none', pr: null, bf: 0, bm: NaN, zbest: 26,
      dec: 0, decQ: 0, decMeas: true, count: 0, inIdx: -1, late: -1, tp: 0 };
    var chart, pins = [], decArrow, decLab, procArrow = [], balls, extras, exLab = [], flash, nameLab, eLab;
    var pA = new Float32Array(CAP * 3), pB = new Float32Array(CAP * 3), sP = new Float32Array(CAP * 3);
    var tA = new Uint8Array(CAP), tB = new Uint8Array(CAP), sT = new Uint8Array(CAP), ord = new Int16Array(CAP);
    var pIn = [-2.0, 0.05, 0];
    var EXDIR = [0.8, 0.58, 0.2, -0.8, -0.55, 0.25, -0.68, 0.72, -0.1, 0.7, -0.7, 0.1];
    var m4 = new THREE.Matrix4(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), tint = new THREE.Color();
    var cP = new THREE.Color(C.coral), cN = new THREE.Color(0xaab4cc);

    // Which way the nucleus goes. Tabulated nuclei use what is measured. The rest use the formula:
    // β⁻ if the neighbour with one more proton is lighter, β⁺ or electron capture if the one with one fewer is.
    // Among those stable against both, everything from polonium (Z = 84) up decays by α: that cut is the measured one.
    // s.dec: 0 stable, 1 β⁻, 2 β⁺ or capture, 3 α, 4 and 5 double β toward more or fewer protons.
    function decay(Z, N) {
      var m = known(Z, N);
      s.decQ = 0;
      if (m) { s.dec = m.d; s.decMeas = true; return; }
      var b = semf(Z, N);
      var qm = N > 0 ? semf(Z + 1, N - 1) - b + DNH : -1;
      var qp = semf(Z - 1, N + 1) - b - DNH;
      var qa = Z > 2 && N > 2 ? semf(Z - 2, N - 2) + B_HE4 - b : -1;
      s.decMeas = false;
      if (qm > 0 && qm >= qp) { s.dec = 1; s.decQ = qm; }
      else if (qp > 0) { s.dec = 2; s.decQ = qp; }
      else if (Z >= 84 && qa > 0) { s.dec = 3; s.decQ = qa; }
      else {
        // An even–even nucleus can sit in a dip while a lighter one lies two steps away: only double β decay leads there.
        var q2m = N > 1 ? semf(Z + 2, N - 2) - b + 2 * DNH : -1, q2p = Z > 2 ? semf(Z - 2, N + 2) - b - 2 * DNH : -1;
        if (q2m > 0 && q2m >= q2p) { s.dec = 4; s.decQ = q2m; }
        else if (q2p > 0) { s.dec = 5; s.decQ = q2p; }
        else s.dec = 0;
      }
    }

    // Centres of A nucleons packed in a rough ball of radius r₀·A^(1/3). Z of them are protons, spread evenly.
    function ball(A, Z, x0, y0, z0, P, T, off) {
      var rc = Math.max(0, R0 * Math.pow(A, 1 / 3) - 0.55 * RN), k, j, x, y, z;
      for (k = 0; k < A; k++) {
        j = (off + k) * 3;
        if (A === 1) { x = y = z = 0; }
        else if (A === 2) { x = (k ? 0.93 : -0.93) * RN; y = z = 0; }
        else if (A === 3) { x = 1.08 * RN * Math.cos(TAU * (k / 3 + 0.25)); y = 1.08 * RN * Math.sin(TAU * (k / 3 + 0.25)); z = 0; }
        else if (A === 4) { x = TET[k * 3] * 0.66 * RN; y = TET[k * 3 + 1] * 0.66 * RN; z = TET[k * 3 + 2] * 0.66 * RN; }
        else {
          var f = rc * Math.pow((k + 0.5) / A, 1 / 3);
          var c = 1 - 2 * ((0.5 + k * G1) % 1), st = Math.sqrt(Math.max(0, 1 - c * c)), ph = TAU * ((0.5 + k * G2) % 1);
          x = f * st * Math.cos(ph); y = f * c; z = f * st * Math.sin(ph);
        }
        P[j] = x0 + x; P[j + 1] = y0 + y; P[j + 2] = z0 + z;
        T[off + k] = Math.floor((k + 1) * Z / A) > Math.floor(k * Z / A) ? 1 : 0;
      }
    }
    // Send the n start nucleons, taken in the order ord[], to the free slots sP/sT of the same kind, in slot order.
    function assign(n) {
      var next = [0, 0], i, k, t, q;
      for (k = 0; k < n; k++) {
        i = ord[k]; t = tA[i]; q = next[t];
        while (q < n && sT[q] !== t) q++;
        if (q >= n) q = n - 1;
        next[t] = q + 1;
        pB[i * 3] = sP[q * 3]; pB[i * 3 + 1] = sP[q * 3 + 1]; pB[i * 3 + 2] = sP[q * 3 + 2];
        tB[i] = t;
      }
    }

    // The model nucleus, or the reactants and products of a process: start and end place and kind of every nucleon.
    function model(proc) {
      var i, k;
      s.inIdx = -1;
      if (proc === 'fusion') {
        // Four protons in, one helium-4 out: two of the four have turned into neutrons.
        for (k = 0; k < 4; k++) { pA[k * 3] = (k % 2 ? 1 : -1) * 1.3; pA[k * 3 + 1] = (k < 2 ? 1 : -1) * 0.62; pA[k * 3 + 2] = 0; tA[k] = 1; }
        ball(4, 2, 0, 0, 0, pB, tB, 0);
        s.count = 4;
      } else if (proc === 'alpha3') {
        for (k = 0; k < 3; k++) ball(4, 2, 1.2 * Math.cos(TAU * (k / 3 + 0.25)), 1.2 * Math.sin(TAU * (k / 3 + 0.25)), 0, pA, tA, k * 4);
        ball(12, 6, 0, 0, 0, sP, sT, 0);
        for (i = 0; i < 12; i++) ord[i] = i;
        assign(12);
        s.count = 12;
      } else if (proc === 'fission') {
        // 235 nucleons of uranium and the neutron that comes in; barium-141 leaves to the left, krypton-92 to the right, 3 neutrons fly off.
        ball(235, 92, 0, 0, 0, pA, tA, 0);
        pA[235 * 3] = -0.8 * R0 * Math.pow(235, 1 / 3); pA[235 * 3 + 1] = 0.05; pA[235 * 3 + 2] = 0; tA[235] = 0;
        s.inIdx = 235;
        ball(141, 56, -1.0, 0, 0, sP, sT, 0);
        sP[423] = 0.15; sP[424] = 1.2; sP[425] = 0.2; sP[426] = -0.1; sP[427] = -1.15; sP[428] = -0.3; sP[429] = 0.3; sP[430] = 0.25; sP[431] = 1.25;
        sT[141] = sT[142] = sT[143] = 0;
        ball(92, 36, 1.12, 0, 0, sP, sT, 144);
        for (i = 0; i < 236; i++) ord[i] = i;
        ord.subarray(0, 236).sort(function (a, b) { return pA[a * 3] - pA[b * 3]; });
        assign(236);
        s.count = 236;
      } else {
        ball(s.A, s.Z, 0, 0, 0, pA, tA, 0);
        for (i = 0; i < s.A; i++) { pB[i * 3] = pA[i * 3]; pB[i * 3 + 1] = pA[i * 3 + 1]; pB[i * 3 + 2] = pA[i * 3 + 2]; tB[i] = tA[i]; }
        s.count = s.A;
      }
      balls.count = s.count;
    }

    function smooth(u) { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }

    // Place every nucleon for the point tau (0..1) of the loop: wait, come together or split, rest.
    function pose(tau) {
      var n = s.count, u = s.pr ? smooth((tau - 0.32) / 0.2) : 0, late = s.pr && tau >= 0.42 ? 1 : 0, i, j, x, y, z;
      for (i = 0; i < n; i++) {
        j = i * 3;
        x = pA[j] + (pB[j] - pA[j]) * u; y = pA[j + 1] + (pB[j + 1] - pA[j + 1]) * u; z = pA[j + 2] + (pB[j + 2] - pA[j + 2]) * u;
        if (i === s.inIdx && tau < 0.32) {
          var a = smooth((tau - 0.05) / 0.24);
          x = pIn[0] + (pA[j] - pIn[0]) * a; y = pIn[1] + (pA[j + 1] - pIn[1]) * a; z = pIn[2] + (pA[j + 2] - pIn[2]) * a;
        }
        m4.makeTranslation(x, y, z);
        balls.setMatrixAt(i, m4);
      }
      balls.instanceMatrix.needsUpdate = true;
      if (late !== s.late) {
        s.late = late;
        var T = late ? tB : tA;
        for (i = 0; i < n; i++) balls.setColorAt(i, T[i] ? cP : cN);
        balls.instanceColor.needsUpdate = true;
      }
      // The energy let go, as a flash.
      var f = (tau - 0.44) / 0.16;
      flash.visible = !!s.pr && f > 0 && f < 1;
      if (flash.visible) { flash.scale.setScalar(0.3 + 1.5 * f); flash.material.opacity = 0.7 * (1 - f); }
      // Fusion only: two positrons and two neutrinos leave.
      var w = (tau - 0.46) / 0.42, out = s.proc === 'fusion' && w > 0 && w < 1;
      extras.visible = exLab[0].visible = exLab[1].visible = out;
      if (out) {
        var d = 0.25 + 1.5 * w;
        for (i = 0; i < 4; i++) {
          m4.makeTranslation(EXDIR[i * 3] * d, EXDIR[i * 3 + 1] * d, EXDIR[i * 3 + 2] * d);
          extras.setMatrixAt(i, m4);
        }
        extras.instanceMatrix.needsUpdate = true;
        exLab[0].position.set(EXDIR[0] * d + 0.22, EXDIR[1] * d + 0.12, EXDIR[2] * d);
        exLab[1].position.set(EXDIR[6] * d - 0.2, EXDIR[7] * d + 0.12, EXDIR[8] * d);
      }
    }

    function putPin(k, Z, N, dx, text) {
      var pin = pins[k], h = colH(perNucleon(Z, N)), x = cx(N), z = cz(Z);
      pin.mark.visible = pin.stem.visible = pin.lab.visible = true;
      pin.mark.position.set(x, 0, z);
      pin.mark.scale.set(CELL * 1.7, h + 0.03, CELL * 1.7);
      pin.stem.position.set(x, h, z);
      pin.stem.scale.set(0.014, PINTOP - h, 0.014);
      pin.lab.position.set(clamp(x + dx, -4.0, 4.0), PINTOP + 0.2, z);     // the pins lean with the board: keep the names over it
      setText(pin.lab, text);
    }

    // Everything that depends on the chosen nucleus or process.
    function setup(p) {
      var pr = PROC.hasOwnProperty(p.proc) ? PROC[p.proc] : null, k;
      var Z = clamp(Math.round(p.Z) || 1, 1, ZMAX), N = clamp(Math.round(p.N) || 0, lo[Z], hi[Z]);
      if (pr) { Z = pr.Z; N = pr.N; }
      s.pZ = p.Z; s.pN = p.N; s.pProc = p.proc;
      s.pr = pr; s.proc = pr ? p.proc : 'none';
      s.Z = Z; s.N = N; s.A = Z + N;
      s.bf = s.A > 1 ? semf(Z, N) / s.A : 0;
      s.bm = known(Z, N) ? known(Z, N).B / s.A : NaN;
      s.zbest = zb[s.A];
      decay(Z, N);

      // Chart: pins on the nuclei involved, the decay arrow on the chosen one.
      for (k = 0; k < 3; k++) pins[k].mark.visible = pins[k].stem.visible = pins[k].lab.visible = false;
      procArrow[0].visible = procArrow[1].visible = false;
      if (pr) {
        for (k = 0; k < pr.pins.length; k++) putPin(k, pr.pins[k][0], pr.pins[k][1], pr.pins[k][2], nuclide(pr.pins[k][0], pr.pins[k][1]));
        for (k = 1; k < pr.pins.length; k++) {
          v1.set(cx(pr.pins[0][1]), PINTOP, cz(pr.pins[0][0]));
          v2.set(cx(pr.pins[k][1]), PINTOP, cz(pr.pins[k][0])).sub(v1);
          procArrow[k - 1].setVec(v1, v2);
        }
      } else putPin(0, Z, N, 0, nuclide(Z, N) + (s.dec === 0 && s.decMeas ? '  stable' : ''));
      var h = colH(perNucleon(Z, N)) + 0.22, dn = [0, -1, 1, -2, -2, 2][s.dec], dz = [0, 1, -1, -2, 2, -2][s.dec];
      if (s.dec === 0) { decArrow.visible = false; decLab.visible = false; }
      else {
        var len = Math.sqrt(dn * dn + dz * dz);
        v1.set(cx(N), h, cz(Z));
        v2.set(0.9 * dn / len, 0, -0.9 * dz / len);
        decArrow.setVec(v1, v2);
        decLab.visible = true;
        decLab.position.set(v1.x + v2.x * 1.3, h + 0.22, v1.z + v2.z * 1.3);
        setText(decLab, ['', 'β⁻', 'β⁺ or capture', 'α', 'double β, very slow', 'double β, very slow'][s.dec]);
      }

      // Model nucleus and its labels.
      model(s.proc);
      balls.rotation.y = 0;
      s.late = -1;
      s.tp = 0;
      pose(0);
      if (pr) {
        setText(nameLab, pr.eq);
        setText(eLab, 'releases ' + fmt(pr.Q, 2) + ' MeV');
      } else {
        setText(nameLab, nuclide(Z, N) + '  ' + ELEMENT[Z - 1] + '-' + s.A);
        setText(eLab, s.A > 1 ? 'bound by ' + fmt(isNaN(s.bm) ? s.bf : s.bm, 2) + ' MeV per nucleon' : 'a lone proton: nothing to bind');
      }
    }

    var dataRows = null;
    var hillCurve = [[1, 0]], hillBalls = [[0, 0]];
    (function () {
      for (var A = 2; A <= 250; A += A < 40 ? 1 : 2) hillCurve.push([A, -curveB[A - 2]]);
    })();
    var hillOut = { curve: hillCurve, ball: hillBalls, range: [-9, -5.5], note: '' };      // cropped so the dip near iron shows; lighter values pin to the top edge
    PW.addStation({
      n: 29,
      title: 'Making the elements',
      tagline: 'Why iron sits on top',
      hook: "Which atom's core holds each of its pieces the tightest?",
      quest: [
        { ask: 'Slide Protons and Neutrons to find the tallest column on the ridge.',
          done: function () { return !s.pr && s.dec !== 1 && Math.max(s.bf, s.bm === s.bm ? s.bm : 0) >= 8.75; },
          win: 'Nuclei near iron and nickel are bound the tightest. Lighter ones gain energy by joining, heavier ones by splitting.' },
        { ask: 'Now add neutrons until an arrow shows the nucleus breaking down.',
          done: function () { return !s.pr && s.dec === 1; },
          win: 'Too many neutrons, and one turns into a proton. The nucleus slides back toward the ridge.' }
      ],
      bet: {
        options: ['Heaviest, like uranium', 'Middle-sized, like iron', 'Lightest, like helium'],
        right: 1,
        miss: 'Many expect the biggest cores, packed with the most pieces, to hold tightest. The grip per piece peaks near iron, then weakens both ways.',
        after: 1
      },
      notYet: 'A new core is only half an atom; nothing here says how its electrons settle around it.',
      notYetAt: 30,
      tasks: [
        // No prediction: every number here is a table lookup or one evaluation of a five-term formula; nothing scales
        // from one case by a round factor.
        // Boundary: how far up does the line N = Z stay stable? Stepped with this island's own setup() from Z = N = 1
        // to 40: the Decay row reads stable at Z = 1, 2, 3, 4, 6, 8, 10, 12, 14, 16 and 20 (calcium-40, measured),
        // "double β, very slow" at 18, and β⁺ or capture at every odd Z from 5 and at every Z above 20. From Z = 28 the
        // band of allowed neutron numbers no longer reaches N = Z. In nature too, calcium-40 is the heaviest stable
        // nucleus with N = Z.
        // Notes for the ways a nucleus cannot win: N ≠ Z (the default, iron-56), a stable one that is not the last
        // (sulfur-32 sits below the gap at argon-36), one that decays.
        { text: 'Many light stable nuclei have N = Z. Find the heaviest nucleus with N = Z whose Decay row still reads stable.',
          hint: 'Step Protons Z and Neutrons N up together, and read the Decay row each time.',
          done: function () { return !s.pr && s.Z === s.N && s.dec === 0 && s.Z >= 20; },
          none: function () {
            if (s.pr) return 'A process fixes the nucleus. Set Process to None.';
            if (s.Z !== s.N) return lo[s.Z] > s.Z ? 'For this element Neutrons N cannot come down to N = Z. Try fewer protons.' : 'This nucleus has ' + s.Z + ' protons and ' + s.N + ' neutrons. Make the two equal.';
            if (s.dec !== 0) return 'This one is not stable. Try the others with N = Z, lighter and heavier.';
            return s.Z < 20 ? 'Stable, but not the heaviest. Go on up, also past one that is not stable.' : null;
          },
          at: { Z: 20, N: 20, proc: 'none' },
          say: 'Calcium-40 is the last. In bigger nuclei the protons push too hard: stable ones need extra neutrons, so the ridge bends away from N = Z.' }
      ],
      // Anchor: the readout's measured values, 8.790 MeV for iron-56 (the default) and 7.570 MeV for uranium-238.
      why: {
        q: 'Iron-56 is bound by 8.79 MeV per nucleon, uranium-238 by only 7.57. Why does a big nucleus hold each piece less tightly?',
        options: [
          'Its many protons all repel each other, right across the nucleus',
          'The nuclear glue only reaches the nearest neighbours',
          'A big nucleus has more of its pieces loose at the surface'
        ],
        answer: 0,
        because: [
          'Yes. The electric push reaches across the whole nucleus, so it grows about as Z². The glue grows only with the number of pieces. In big nuclei the push gains.',
          'True, and it is why the grip per piece stops rising. But that only levels the curve off. The fall comes from the protons\' push, which has no such limit.',
          'The reverse: a big nucleus has a smaller share of its pieces at the surface. The surface is what makes light nuclei the weakly bound ones.'
        ]
      },
      explore: { start: { Z: 6, N: 6 } },
      level: 'Upper-division',
      law: 'B = [Z·m_H + N·mₙ − M]·c²',
      text: 'Each column is one nucleus. Its height and colour show how tightly its protons and neutrons are bound. The ridge is the valley of stability, with its top near iron. Light nuclei gain energy by fusing, heavy ones by splitting. The arrow shows how an unstable nucleus decays toward the ridge.',
      controls: controls,
      build: function (g) {
        var Z, N, k, i, n = 0;
        // The chart of nuclides on a tilted board: N to the right, Z away from you.
        chart = new THREE.Group();
        chart.position.set(0, 0.5, 2.4);
        chart.rotation.x = TILT;
        g.add(chart);
        var dark = PW.mat(C.ink, { rough: 0.9 });
        var board = place(box(9.9, 0.06, 5.95, dark), 0, -0.035, -2.78);
        chart.add(board);
        var legMat = PW.mat(C.slate, { rough: 0.8 }), stands = [];
        for (k = -1; k <= 1; k += 2) {
          stands.push(place(box(0.12, 3.08, 0.12, legMat), k * 4.5, 1.54, -2.45), place(box(0.12, 0.48, 0.12, legMat), k * 4.5, 0.24, 2.3));
          g.add(stands[stands.length - 2], stands[stands.length - 1]);
        }

        for (Z = 1; Z <= ZMAX; Z++) n += hi[Z] - lo[Z] + 1;
        var cols = instanced(standingBox(), PW.mat(C.white, { rough: 0.7 }), n + LEGEND.length);
        n = 0;
        for (Z = 1; Z <= ZMAX; Z++) {
          for (N = lo[Z]; N <= hi[Z]; N++) {
            var b = perNucleon(Z, N);
            m4.makeScale(CELL * 0.92, colH(b), CELL * 0.92);
            m4.setPosition(cx(N), 0, cz(Z));
            cols.setMatrixAt(n, m4);
            cols.setColorAt(n, ramp(COLS, b, tint));
            n++;
          }
        }
        // A key in the empty corner: five columns with their values.
        for (i = 0; i < LEGEND.length; i++) {
          m4.makeScale(0.24, colH(LEGEND[i]), 0.24);
          m4.setPosition(-4.4 + i * 0.42, 0, -4.5);
          cols.setMatrixAt(n, m4);
          cols.setColorAt(n, ramp(COLS, LEGEND[i], tint));
          n++;
          chart.add(place(PW.label(String(LEGEND[i]), { h: 0.17 }), -4.4 + i * 0.42, colH(LEGEND[i]) + 0.16, -4.5));
        }
        cols.instanceMatrix.needsUpdate = true;
        cols.instanceColor.needsUpdate = true;
        chart.add(cols);
        chart.add(place(PW.label('MeV per nucleon', { h: 0.2, color: css(C.steel) }), -3.55, 0.2, -3.95));

        // Axes: tick marks, numbers, names, and the line N = Z.
        var ticks = instanced(new THREE.BoxGeometry(1, 1, 1), basic(C.steel), 13);
        var steel = css(C.steel);
        n = 0;
        for (k = 0; k <= NTOP; k += 20) {
          m4.makeScale(0.02, 0.02, 0.12); m4.setPosition(cx(k), 0.01, 0.1);
          ticks.setMatrixAt(n++, m4);
          if (k % 40 === 0) chart.add(place(PW.label(String(k), { h: 0.19, color: steel }), cx(k), 0.14, 0.34));
        }
        for (k = 20; k <= 80; k += 20) {
          m4.makeScale(0.12, 0.02, 0.02); m4.setPosition(cx(0) - 0.1, 0.01, cz(k));
          ticks.setMatrixAt(n++, m4);
          chart.add(place(PW.label(String(k), { h: 0.19, color: steel }), cx(0) + 0.2, 0.14, cz(k)));
        }
        ticks.instanceMatrix.needsUpdate = true;
        chart.add(ticks);
        chart.add(place(PW.label('neutrons N →', { h: 0.24, color: steel }), 2.7, 0.16, -0.7));
        chart.add(place(PW.label('protons Z ↑', { h: 0.24, color: steel }), -3.75, 0.16, -3.0));
        chart.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(
          [new THREE.Vector3(cx(0), 0.012, 0), new THREE.Vector3(cx(ZMAX), 0.012, cz(ZMAX))]), lineMat(C.steel, 0.6)));
        chart.add(place(PW.label('N = Z', { h: 0.18, color: steel }), cx(86) - 0.42, 0.14, cz(86)));
        chart.add(place(PW.label('ridge: the valley of stability', { h: 0.2, color: css(C.paper) }), 1.75, 0.3, -1.85));
        [[26, 30], [50, 70], [82, 126], [92, 146]].forEach(function (q) {
          chart.add(place(PW.label(SYM[q[0] - 1], { h: 0.2, color: css(C.paper) }), cx(q[1]), colH(perNucleon(q[0], q[1])) + 0.2, cz(q[0])));
        });

        // Pins for the nuclei in play, the decay arrow, the arrows of a process.
        var unit = standingBox(), markMat = basic(C.amber), stemMat = basic(C.white, 0.8);
        for (k = 0; k < 3; k++) {
          var pin = { mark: new THREE.Mesh(unit, markMat), stem: new THREE.Mesh(unit, stemMat), lab: PW.label('', { h: 0.24, color: css(C.amber) }) };
          chart.add(pin.mark, pin.stem, pin.lab);
          pins.push(pin);
        }
        decArrow = PW.arrow(C.coral);
        decLab = PW.label('', { h: 0.22, color: css(C.coral) });
        chart.add(decArrow, decLab);
        for (k = 0; k < 2; k++) { procArrow[k] = PW.arrow(C.mint); chart.add(procArrow[k]); }

        // The model nucleus on its stand, behind the board.
        var post = place(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.1, 12), legMat), NX, 2.05, NZ);
        var dish = place(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.12, 0.18, 28), dark), NX, 4.19, NZ);
        g.add(post, dish);
        stands.push(post);
        var glowGeo = new THREE.TorusGeometry(0.55, 0.02, 8, 48);
        glowGeo.rotateX(Math.PI / 2);
        g.add(place(new THREE.Mesh(glowGeo, basic(C.violet)), NX, 4.29, NZ));
        var nuc = new THREE.Group();
        nuc.position.set(NX, NY, NZ);
        g.add(nuc);
        balls = instanced(new THREE.SphereGeometry(RN, 14, 10), PW.mat(C.white, { rough: 0.45 }), CAP);
        for (i = 0; i < CAP; i++) { m4.makeTranslation(0, 0, 0); balls.setMatrixAt(i, m4); balls.setColorAt(i, cN); }
        nuc.add(balls);
        extras = instanced(new THREE.SphereGeometry(0.05, 10, 8), basic(C.white), 4);
        for (i = 0; i < 4; i++) { m4.makeTranslation(0, 0, 0); extras.setMatrixAt(i, m4); extras.setColorAt(i, tint.setHex(i < 2 ? C.amber : C.white)); }
        nuc.add(extras);
        exLab[0] = PW.label('e⁺', { h: 0.2, color: css(C.amber) });
        exLab[1] = PW.label('ν', { h: 0.2 });
        nuc.add(exLab[0], exLab[1]);
        flash = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({
          color: C.amber, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        flash.visible = false;
        nuc.add(flash);
        nameLab = PW.label('', { h: 0.3 });
        eLab = PW.label('', { h: 0.24, color: css(C.amber) });
        nuc.add(place(nameLab, 0, 1.62, 0), place(eLab, 0, 2.02, 0));
        nuc.add(place(PW.label('proton', { h: 0.19, color: css(C.coral) }), -1.75, -1.3, 0.6));
        nuc.add(place(PW.label('neutron', { h: 0.19, color: '#aab4cc' }), -1.75, -1.58, 0.6));
        // Scale bar: 5 fm.
        var white = basic(C.white);
        nuc.add(place(box(5 * FM, 0.03, 0.03, white), 1.35, -1.5, 0.6));
        nuc.add(place(box(0.03, 0.14, 0.03, white), 1.35 - 2.5 * FM, -1.5, 0.6), place(box(0.03, 0.14, 0.03, white), 1.35 + 2.5 * FM, -1.5, 0.6));
        nuc.add(place(PW.label('5 fm', { h: 0.19 }), 1.35, -1.27, 0.6));

        setup(defaults(controls));
        // Voyage: the nucleus is instanced, so its dish, the pin on the chart and the chart board travel on.
        this.anchors = { dish: dish, pin: pins[0].mark, board: board };
        this.voyageStands = stands;
      },
      reset: setup,
      update: function (dt, p) {
        if (p.Z !== s.pZ || p.N !== s.pN || p.proc !== s.pProc) setup(p);
        if (!(dt > 0)) return;
        if (s.pr) {
          s.tp += dt;
          pose((s.tp % PERIOD) / PERIOD);
        } else balls.rotation.y += 0.3 * dt;
      },
      // Hill and ball: minus B/A against A, so downhill is tighter binding. The curve is the graph's formula line along the valley
      // (A = 1, every A to 40, then every second A to 250); the ball is the chosen nucleus, or the nuclei of the process, at their own B/A.
      tools: {
        hill: function () {
          var pr = s.pr, k;
          if (pr) {
            hillBalls.length = pr.pins.length;
            for (k = 0; k < pr.pins.length; k++) {
              var q = pr.pins[k];
              if (!hillBalls[k]) hillBalls[k] = [0, 0];
              hillBalls[k][0] = q[0] + q[1]; hillBalls[k][1] = -perNucleon(q[0], q[1]);
            }
          } else {
            hillBalls.length = 1;
            if (!hillBalls[0]) hillBalls[0] = [0, 0];
            hillBalls[0][0] = s.A; hillBalls[0][1] = s.A > 1 ? -(isNaN(s.bm) ? s.bf : s.bm) : 0;
          }
          hillOut.note = pr ? 'Releases ' + PW.fmt(pr.Q, 2) + ' MeV, downhill toward iron'
            : 'Bound by ' + PW.fmt(s.A > 1 ? -hillBalls[0][1] : 0, 2) + ' MeV per nucleon';
          return hillOut;
        }
      },
      readoutCore: 3,
      readout: function () {
        var Z = s.Z, pr = s.pr;
        var be = s.A < 2 ? 'none: a single proton'
          : fmt(s.bf, 2) + ' MeV formula' + (isNaN(s.bm) ? '' : ', ' + fmt(s.bm, 3) + ' MeV measured') + (s.bf < 0 ? ' (the formula fails here)' : '');
        var src = s.decMeas ? ' (measured)' : ', Q ≈ ' + fmt(s.decQ, 1) + ' MeV (formula)';
        var dec = s.dec === 1 ? 'β⁻: a neutron turns into a proton' + src
          : s.dec === 2 ? 'β⁺ or electron capture: a proton turns into a neutron' + src
          : s.dec === 3 ? 'α: it throws out a ⁴He nucleus' + src
          : s.dec >= 4 ? 'no single β step is allowed. Double β decay toward Z = ' + (Z + (s.dec === 4 ? 2 : -2)) + ' is, but it is extremely slow (formula)'
          : s.decMeas ? 'stable (measured)' : 'stable against β decay (formula)';
        return [
          ['Nucleus', nuclide(Z, s.N) + ', ' + ELEMENT[Z - 1] + '-' + s.A + ': ' + Z + (Z === 1 ? ' proton, ' : ' protons, ') + s.N + (s.N === 1 ? ' neutron' : ' neutrons')],
          ['Binding energy per nucleon', be],
          ['Decay', dec],
          ['Most stable Z for A = ' + s.A + ' (formula)', s.zbest + ', ' + (s.zbest >= 1 && s.zbest <= ZMAX ? ELEMENT[s.zbest - 1] : 'beyond uranium')],
          ['Energy released', pr ? fmt(pr.Q, 2) + ' MeV = ' + fmt(100 * pr.Q / pr.rest, 3) + ' % of the rest mass' : 'choose a process']
        ];
      },
      // The graph's numbers: the formula along the valley (A = 2 to 250), then the tabulated nuclei that lie off that line. Built once.
      data: function () {
        if (!dataRows) {
          var seen = {}, A, Z, N, m;
          dataRows = [];
          for (A = 2; A <= 250; A++) {
            Z = zb[A]; N = A - Z; m = known(Z, N); seen[Z * 1000 + N] = 1;
            dataRows.push([A, Z, N, semf(Z, N) / A, m ? 1 : 0, m ? m.B / A : 0]);
          }
          Object.keys(MEAS).forEach(function (key) {
            Z = Math.floor(key / 1000); N = key % 1000; A = Z + N;
            if (seen[key] || A < 2) return;
            dataRows.push([A, Z, N, semf(Z, N) / A, 1, MEAS[key].B / A]);
          });
        }
        return { title: 'Binding energy per nucleon',
          cols: ['A', 'Z', 'N', 'B/A, formula (MeV)', 'measured value tabulated (1 or 0)', 'B/A, measured (MeV; 0 where not tabulated)'], rows: dataRows };
      },
      panel: {
        title: 'Binding energy per nucleon',
        draw: function (ctx, w, h) {
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 250, ymin: 0, ymax: 10, xLabel: 'mass number A', yLabel: 'B/A (MeV)', xTicks: 5, yTicks: 5 });
          var pr = s.pr, k;
          seg2(ctx, ax, peakA, 0, peakA, 10, css(C.amber), 1, [3, 3]);
          PW.plotLine(ctx, ax, curveA, curveB, css(C.sky), 1.8);
          PW.plotDots(ctx, ax, measA, measB, css(C.mint), 2.6);
          ring(ctx, ax, 62, 545.262 / 62, css(C.amber), 5);
          if (pr) {
            // Uphill on this graph is energy set free.
            var a = pr.pins[0];
            for (k = 1; k < pr.pins.length; k++) {
              var q = pr.pins[k];
              seg2(ctx, ax, a[0] + a[1], perNucleon(a[0], a[1]), q[0] + q[1], perNucleon(q[0], q[1]), css(C.white), 1.4);
              ring(ctx, ax, q[0] + q[1], perNucleon(q[0], q[1]), css(C.white), 4.5);
            }
            ring(ctx, ax, a[0] + a[1], perNucleon(a[0], a[1]), css(C.white), 4.5);
          } else {
            seg2(ctx, ax, s.A, 0, s.A, 10, rgba(C.white, 0.5), 1);
            dot(ctx, ax, s.A, clamp(s.bf, 0, 10), css(C.white), 4.5);
          }
          var right = Math.max(ax.x0, ax.x1) - 8, bot = Math.max(ax.y0, ax.y1);
          note(ctx, 'line: formula along the valley', right, bot - 54, css(C.sky), 'right');
          note(ctx, 'dots: measured', right, bot - 40, css(C.mint), 'right');
          note(ctx, 'peak: A = ' + peakA + ' (formula), ⁶²Ni (measured, ringed)', right, bot - 26, css(C.amber), 'right');
          note(ctx, pr ? 'white: ' + pr.eq : 'white: ' + nuclide(s.Z, s.N) + ' (formula)', right, bot - 12, css(C.white), 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`B(A,Z) = \left[\,Z\,m_\mathrm{H} + N\,m_n - M(A,Z)\,\right]c^2`,
            note: 'Binding energy is missing mass: a nucleus weighs less than its protons and neutrons apart.' },
          { tex: String.raw`B = a_v A \;-\; a_s A^{2/3} \;-\; a_c\,\frac{Z(Z-1)}{A^{1/3}} \;-\; a_a\,\frac{(A-2Z)^2}{A} \;+\; \delta`,
            note: 'The semi-empirical mass formula: volume, surface, electric repulsion, neutron–proton balance, pairing.' },
          { tex: String.raw`\delta = \begin{cases} +a_p/\sqrt{A} & Z \text{ and } N \text{ even} \\ 0 & A \text{ odd} \\ -a_p/\sqrt{A} & Z \text{ and } N \text{ odd} \end{cases}`,
            note: 'The pairing term. This island uses a_v = 15.8, a_s = 18.3, a_c = 0.714, a_a = 23.2 and a_p = 12, all in MeV: the set listed as "Least-squares fit (1)" in Wikipedia\'s article on the formula.' },
          { tex: String.raw`Z_\text{stable} \approx \frac{A}{2 + (a_c/2a_a)\,A^{2/3}} = \frac{A}{2 + 0.015\,A^{2/3}}`,
            note: 'The valley of stability: the best number of protons for a given mass number.' },
          { tex: String.raw`Q = \Big(\sum m_\text{before} - \sum m_\text{after}\Big)\,c^2`,
            note: 'The energy a reaction sets free is the mass that disappears.' },
          { tex: String.raw`P \propto \exp\!\left(-\sqrt{E_G/E}\,\right), \qquad E_G = 2\,m_r c^2\,(\pi\alpha Z_1 Z_2)^2`,
            note: 'The chance that two nuclei of energy E tunnel through their electric repulsion. For two protons E_G = 493 keV.' }
        ],
        derive: [
          String.raw`Weigh a helium-4 atom: 4.00260 u. Two hydrogen atoms and two neutrons weigh 4.03298 u. The missing 0.03038 u is the binding energy, \(B = \Delta m\,c^2 = 28.3\ \text{MeV}\), by \(E = mc^2\). Every nucleus is lighter than its parts in this way.`,
          String.raw`The strong force reaches only about 1 to 2 fm, so a nucleon binds to its nearest neighbours only. Nuclei therefore have constant density, radius \(R = r_0 A^{1/3}\) with \(r_0 \approx 1.2\ \text{fm}\), and a binding energy that grows as \(a_v A\). Nucleons at the surface have fewer neighbours: that takes away \(a_s A^{2/3}\).`,
          String.raw`The protons repel. A ball of charge \(Ze\) and radius \(R\) stores \(\tfrac{3}{5}\,Z(Z-1)\,e^2/(4\pi\varepsilon_0 R)\). With \(e^2/4\pi\varepsilon_0 = 1.44\ \text{MeV fm}\) this gives \(a_c \approx 0.72\ \text{MeV}\), close to the fitted 0.714.`,
          String.raw`Protons and neutrons obey the Pauli principle separately: each kind fills its own ladder of levels. With unequal numbers the extra nucleons must sit higher up. The cost is \(a_a (N-Z)^2/A\). Two like nucleons with opposite spins also gain a little by pairing: the term \(\delta\).`,
          String.raw`At fixed \(A\), set \(\partial B/\partial Z = 0\) (with \(Z(Z-1) \approx Z^2\)): \(Z = A/\big(2 + (a_c/2a_a)A^{2/3}\big)\). Light nuclei have \(N = Z\). Heavy ones need extra neutrons to dilute the charge: lead has 82 protons and 126 neutrons. A nucleus off this line turns a neutron into a proton or back by beta decay until it reaches it. The island picks the whole number \(Z\) of least atomic mass, counting the 0.782 MeV between a neutron and a hydrogen atom.`,
          String.raw`Divide by \(A\). The surface term makes small nuclei weakly bound, the electric term weakens big ones, so \(B/A\) has a top: at \(A = 58\) and 8.78 MeV in the formula, at nickel-62 and 8.795 MeV in nature. Below the top, joining nuclei frees energy: fusion. Above it, splitting does: fission. The formula is poor for the lightest nuclei, so the island uses measured values for the nuclei shown as dots on the graph and for the three processes. Everywhere else it trusts the formula, and for light nuclei that can be wrong: it calls carbon-14 stable and makes nitrogen-14 decay, the reverse of nature.`,
          String.raw`In the Sun's core \(kT \approx 1.3\ \text{keV}\), yet two protons must come within about 1 fm, where their repulsion is about 1 MeV. They tunnel through, with a chance of about \(\exp(-\sqrt{E_G/E})\). Most fusion happens near 6 keV, far out in the tail of the thermal spread. The first step also needs the weak force to turn a proton into a neutron. Both make the Sun burn slowly, for about ten billion years.`,
          String.raw`The first minutes after the Big Bang left about 75 % hydrogen and 25 % helium-4 by mass, with traces of deuterium, helium-3 and lithium-7. No stable nucleus has 5 or 8 nucleons, so it stopped there. Stars do the rest: three helium nuclei make carbon, then oxygen, neon, silicon and the iron group. Beyond iron, fusion costs energy. Heavier elements grow by catching neutrons, slowly in giant stars and quickly when neutron stars merge.`
        ],
        tryIt: [
          'Leave Z = 26 and N = 30, iron-56, and read the card. Then raise N to 33, iron-59. Expected: iron-56 has 8.76 MeV per nucleon from the formula against 8.790 measured, most stable Z = 26, stable. Iron-59 has too many neutrons: a β⁻ arrow points toward the ridge with Q ≈ 0.7 MeV, and the most stable Z for A = 59 is 27, cobalt.',
          'Choose "Fusion in the Sun". Expected: 26.73 MeV, 0.712 % of the rest mass. That counts the two positrons annihilating; the two neutrinos take about 2 % of it away. The real Sun does this in steps, two protons at a time.',
          'Choose "Fission". Expected: 173.28 MeV, but only 0.079 % of the rest mass: per kilogram, fusion gives about nine times more. On the graph both processes run uphill, toward the top near iron.',
          'Set Z = 1, N = 1: deuterium. Then try Z = 92, N = 146: uranium-238. Expected: for deuterium the formula gives −2.97 MeV per nucleon, not bound at all, while the measured value is 1.112. A drop of liquid is a poor picture of two nucleons. For uranium-238 the arrow says α.'
        ],
        facts: [
          'Nickel-62 has the highest binding energy per nucleon of any nucleus: 8.795 MeV.',
          'The Sun turns about 4 million tonnes of mass into energy every second.',
          'Burbidge, Burbidge, Fowler and Hoyle worked out in 1957 how stars build the elements.',
          'In 2017 the neutron-star merger GW170817 was seen making heavy elements, in the glow that followed the gravitational waves.'
        ],
        refs: [
          'Krane, Introductory Nuclear Physics',
          'Clayton, Principles of Stellar Evolution and Nucleosynthesis',
          'Burbidge, Burbidge, Fowler and Hoyle, Reviews of Modern Physics 29, 547 (1957)'
        ],
        hood: {
          model: String.raw`Binding energy from the semi-empirical mass formula, \( B = a_vA - a_sA^{2/3} - a_cZ(Z-1)A^{-1/3} - a_a(A-2Z)^2/A + \delta \), with \( a_v = 15.8 \), \( a_s = 18.3 \), \( a_c = 0.714 \), \( a_a = 23.2 \) MeV and \( \delta = \pm12/\sqrt A \) MeV for even–even and odd–odd nuclei, zero for odd \( A \). Twenty-one nuclei carry measured values (AME2020) listed in the code, and the three processes use measured masses only. Decay rule elsewhere: β⁻ if \( B(Z{+}1,N{-}1) - B + 0.782 \) MeV is positive and the larger; capture or β⁺ if \( B(Z{-}1,N{+}1) - B - 0.782 > 0 \); α only from \( Z = 84 \) up; otherwise double β or stable.`,
          method: String.raw`Nothing is integrated: each number is a table lookup or one evaluation of the formula when a slider moves. The most stable \( Z \) for each \( A \) is the whole number of least atomic mass, found by trying every \( Z \). Neutron numbers are held to a band around the valley, \( 1.5 + 0.16\,Z \) wide on each side (rounded), trimmed where the formula gives no binding. The model nucleus is a packing of spheres of radius \( 0.8\,r_0 \) inside \( r_0A^{1/3} \), \( r_0 = 1.2 \) fm, placed by a fixed quasi-random rule. The processes are 8-second loops that interpolate between two packings.`,
          observables: String.raw`Binding energy per nucleon: the formula value, and the measured one where tabulated. Most stable \( Z \): from the formula, counting the 0.782 MeV between a neutron and a hydrogen atom. Decay: the measured mode for tabulated nuclei, otherwise the rule above with its \( Q \) from the formula. Energy released: \( Q \) from measured masses, 26.73 MeV for 4 ¹H → ⁴He (positron annihilation included), 7.27 MeV for 3 ⁴He → ¹²C and 173.28 MeV for the fission shown, each also as a share of the rest mass. The graph's line is the formula along the valley; its dots are the tabulated nuclei.`,
          units: String.raw`Energies in MeV. Masses are atomic, so the electrons are included: \( m_\mathrm{H}c^2 = 938.783 \) MeV, \( m_nc^2 = 939.565 \) MeV. In the model nucleus 0.14 m is one femtometre, a magnification of \( 1.4\times10^{14} \). On the chart one nucleus is a 6 cm cell, and a column stands 0.03 m plus 0.26 m per MeV of \( B/A \) above 5 MeV; colour follows the same number. The loops for fusion and fission last 8 s and are drawings: they carry no real time scale.`,
          limits: String.raw`A liquid drop has no shells: magic numbers, deformation and the extra binding of ⁴He, ¹²C or ¹⁶O are missing, and for the lightest nuclei the formula is off by MeV per nucleon (it leaves deuterium unbound). Decay modes away from the tabulated nuclei are guesses of the formula: it calls carbon-14 stable. No half-lives, no drip lines, no spontaneous fission, no excited states. The fission shown is one split among hundreds, and its 173 MeV leaves out the later β decays of the fragments.`,
          open: String.raw`Where the chart ends: the neutron drip line is established only up to neon, and the predicted island of longer-lived superheavy nuclei near \( N = 184 \) has not been reached. Where the heaviest elements are made: the neutron-star merger GW170817 showed rapid neutron capture at work, but whether mergers account for all of it, or rare kinds of supernova also contribute, is open. Mass models still disagree by MeV for the neutron-rich nuclei that this process runs through.`,
          primary: [
            'Weizsäcker, Zeitschrift für Physik 96, 431 (1935)',
            'Burbidge, Burbidge, Fowler and Hoyle, Reviews of Modern Physics 29, 547 (1957)',
            'Wang, Huang, Kondev, Audi and Naimi (AME2020), Chinese Physics C 45, 030003 (2021)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 30. The periodic table ─────────────────────────
  (function () {
    var NZ = 36;
    var RYD = 13.606;                // eV
    // First ionisation energies, eV (NIST Atomic Spectra Database, rounded to four decimals). Measured.
    var IE = [13.5984, 24.5874, 5.3917, 9.3227, 8.2980, 11.2603, 14.5341, 13.6181, 17.4228, 21.5645, 5.1391, 7.6462, 5.9858, 8.1517,
      10.4867, 10.3600, 12.9676, 15.7596, 4.3407, 6.1132, 6.5615, 6.8281, 6.7462, 6.7665, 7.4340, 7.9025, 7.8810, 7.6399, 7.7264, 9.3942,
      5.9993, 7.8994, 9.7886, 9.7524, 11.8138, 13.9996];
    // Pauling electronegativities. 0 = none: the noble gases are left without a value.
    var EN = [2.20, 0, 0.98, 1.57, 2.04, 2.55, 3.04, 3.44, 3.98, 0, 0.93, 1.31, 1.61, 1.90, 2.19, 2.58, 3.16, 0, 0.82, 1.00, 1.36, 1.54,
      1.63, 1.66, 1.55, 1.83, 1.88, 1.91, 1.90, 1.65, 1.81, 2.01, 2.18, 2.55, 2.96, 0];
    // Atomic radii, pm: the calculated set of Clementi, Raimondi and Reinhardt (1967).
    // These are model values from self-consistent-field wave functions, not measurements; noble gases included.
    // Hydrogen's 53 pm is not from that paper: it is the Bohr radius, the exact peak of the 1s radial density.
    var RAD = [53, 31, 167, 112, 87, 67, 56, 48, 42, 38, 190, 145, 118, 111, 98, 88, 79, 71, 243, 194, 184, 176, 171, 166, 161, 156,
      152, 149, 145, 142, 136, 125, 114, 103, 94, 88];
    var PROP = {
      ie: { data: IE, unit: ' eV', digits: 2, name: 'first ionisation energy (eV)' },
      rad: { data: RAD, unit: ' pm', digits: 0, name: 'atomic radius (pm, calculated)' },
      en: { data: EN, unit: '', digits: 2, name: 'electronegativity (Pauling)' }
    };

    // Subshells in filling order (n + l, then n). ring: radius of the ring in the atom sketch, m. y, x: place on the ladder.
    var SUB = [
      { n: 1, l: 0, name: '1s', ring: 0.45, y: 0.9 }, { n: 2, l: 0, name: '2s', ring: 0.85, y: 2.0 }, { n: 2, l: 1, name: '2p', ring: 1.02, y: 2.5 },
      { n: 3, l: 0, name: '3s', ring: 1.36, y: 3.4 }, { n: 3, l: 1, name: '3p', ring: 1.52, y: 3.9 }, { n: 4, l: 0, name: '4s', ring: 2.0, y: 4.75 },
      { n: 3, l: 2, name: '3d', ring: 1.68, y: 5.2 }, { n: 4, l: 1, name: '4p', ring: 2.18, y: 5.75 }];
    var NS = SUB.length, I4S = 5, I3D = 6;
    var CAPS = SUB.map(function (q) { return 2 * (2 * q.l + 1); });
    var WRITE = [0, 1, 2, 3, 4, 6, 5, 7];                  // the order configurations are written in: 3d before 4s
    var TILT = [[0.3, 0], [0.5, 2.0], [1.0, 4.0], [0.35, 1.0], [0.9, 3.0], [0.45, 2.6], [1.25, 5.2], [1.1, 0.5]];
    var LCOL = [C.sky, C.mint, C.amber];                   // s, p, d
    var SHELL = [0, 0.6, 1.15, 1.78, 2.3];                 // drawn radius of shell n, m. A counting picture, not to scale.
    var AX = -3.2, AY = 3.7, AZ = -0.4;
    var LX_S = 1.55, LX_P = 2.45, LPITCH = 0.46, LZ = -0.7;
    var TP = 0.43;                                         // pitch of the table tiles, m
    // Slater's groups (1s)(2s2p)(3s3p)(3d)(4s4p): group of each subshell, shell number and effective n* of each group.
    var GRP = [0, 1, 1, 2, 2, 4, 3, 4], GN = [1, 2, 3, 3, 4], GSTAR = [1, 2, 3, 3, 3.7];
    var RAMP = [[0, 0x27285c], [0.5, 0xb84a78], [1, 0xffc35a]];
    var ROWMID = [6.5, 14.5, 27.5];

    var controls = [
      { key: 'Z', label: 'Atomic number Z', plain: 'Element number', lvl: 1, min: 1, max: NZ, step: 1, value: 6, unit: '' },
      { key: 'prop', label: 'Colour the table by', lvl: 2, type: 'select', value: 'ie', options: [
        { value: 'ie', label: 'First ionisation energy' }, { value: 'rad', label: 'Atomic radius' }, { value: 'en', label: 'Electronegativity' }] },
      { key: 'ion', label: 'Remove the outermost electron', lvl: 1, type: 'toggle', value: false }
    ];

    // Ground-state configuration of the neutral atom: fill in n + l order; chromium and copper are the two exceptions up to krypton.
    function config(Z, c) {
      var left = Z, i;
      for (i = 0; i < NS; i++) { c[i] = Math.min(CAPS[i], left); left -= c[i]; }
      if (Z === 24 || Z === 29) { c[I4S] = 1; c[I3D] = Z === 24 ? 5 : 10; }
      return c;
    }
    // The outermost occupied subshell: highest n, then highest l. Its electron is the one that leaves first.
    function outer(c) {
      var best = -1;
      for (var i = 0; i < NS; i++) {
        if (c[i] > 0 && (best < 0 || SUB[i].n > SUB[best].n || (SUB[i].n === SUB[best].n && SUB[i].l > SUB[best].l))) best = i;
      }
      return best;
    }
    // Ground state of the singly charged ion. 4s leaves before 3d. In V⁺, Co⁺ and Ni⁺ the last 4s electron
    // also drops into 3d (measured ground states 3d⁴, 3d⁸, 3d⁹).
    function ionConfig(Z, c) {
      config(Z, c);
      if (Z === 23 || Z === 27 || Z === 28) { c[I3D] += c[I4S] - 1; c[I4S] = 0; return c; }
      c[outer(c)]--;
      return c;
    }
    function unpaired(c) {
      var u = 0;
      for (var i = 0; i < NS; i++) u += c[i] <= CAPS[i] / 2 ? c[i] : CAPS[i] - c[i];     // Hund: spread out first, then pair
      return u;
    }
    function fill(c, g) {
      for (var k = 0; k < 5; k++) g[k] = 0;
      for (var i = 0; i < NS; i++) g[GRP[i]] += c[i];
      return g;
    }
    // Slater's screening constant for one electron of group k.
    function screening(g, k) {
      var sum = (g[k] - 1) * (k === 0 ? 0.30 : 0.35), j;
      if (k === 3) return sum + g[0] + g[1] + g[2];                  // a d electron: everything inside screens fully
      for (j = 0; j < 5; j++) {
        if (j === k || GN[j] >= GN[k]) continue;                     // same shell or outside: nothing more
        sum += g[j] * (GN[j] === GN[k] - 1 ? 0.85 : 1);
      }
      return sum;
    }
    // Slater's total energy of a configuration, eV: every electron counts −13.6·(Z_eff/n*)².
    function energy(Z, g) {
      var e = 0;
      for (var k = 0; k < 5; k++) {
        if (g[k] > 0) { var ze = Z - screening(g, k); e -= g[k] * RYD * ze * ze / (GSTAR[k] * GSTAR[k]); }
      }
      return e;
    }
    function configText(c) {
      var ne = 0, i, out = '', skip = 0;
      for (i = 0; i < NS; i++) ne += c[i];
      if (ne === 0) return 'no electrons left: a bare proton';
      if (ne > 18) { out = '[Ar]'; skip = 5; } else if (ne > 10) { out = '[Ne]'; skip = 3; } else if (ne > 2) { out = '[He]'; skip = 1; }
      for (i = 0; i < NS; i++) {
        var k = WRITE[i];
        if (k < skip || c[k] === 0) continue;
        out += (out ? ' ' : '') + SUB[k].name + sup(c[k]);
      }
      return out;
    }

    // Slater numbers for every element, worked out once.
    var zeff = new Float32Array(NZ + 1), scr = new Float32Array(NZ + 1), ieOne = new Float32Array(NZ + 1), ieTwo = new Float32Array(NZ + 1);
    var outSub = new Int8Array(NZ + 1), zAxis = new Float32Array(NZ), ieMeas = new Float32Array(IE);
    var lineOne = new Float32Array(NZ), lineTwo = new Float32Array(NZ);
    (function () {
      var c = [], g = [], gi = [];
      for (var Z = 1; Z <= NZ; Z++) {
        config(Z, c); fill(c, g);
        var o = outer(c), k = GRP[o];
        outSub[Z] = o;
        scr[Z] = screening(g, k);
        zeff[Z] = Z - scr[Z];
        ieOne[Z] = RYD * zeff[Z] * zeff[Z] / (GSTAR[k] * GSTAR[k]);       // the one-electron rule
        c[o]--; fill(c, gi);
        ieTwo[Z] = energy(Z, gi) - energy(Z, g);                          // ion minus atom: same configuration less one electron, screening worked out afresh
        zAxis[Z - 1] = Z; lineOne[Z - 1] = ieOne[Z]; lineTwo[Z - 1] = ieTwo[Z];
      }
    })();

    function period(Z) { return Z <= 2 ? 1 : Z <= 10 ? 2 : Z <= 18 ? 3 : 4; }
    function group(Z) { return Z === 1 ? 1 : Z === 2 ? 18 : Z <= 4 ? Z - 2 : Z <= 10 ? Z + 8 : Z <= 12 ? Z - 10 : Z <= 18 ? Z : Z - 18; }
    function tileX(Z) { return (group(Z) - 9.5) * TP; }
    function tileZ(Z) { return (period(Z) - 2.5) * TP; }

    var s = { Z: 6, pZ: NaN, ion: null, prop: '', c: [0, 0, 0, 0, 0, 0, 0, 0], ne: 0, unp: 0 };
    var cn = [0, 0, 0, 0, 0, 0, 0, 0];
    var phase = [0.3, 1.1, 2.0, 0.7, 2.9, 1.7, 0.2, 2.4];
    var e1 = [], e2 = [], rings = [], shells = [], shellLab = [], electrons, nucLab, nameLab, cfgLab;
    var boxes, arrows, frame, frameLab, tiles, curLab, legLo, legHi, legName;
    var boxX = [], m4 = new THREE.Matrix4(), tint = new THREE.Color(), cUp = new THREE.Color(C.paper), cDown = new THREE.Color(C.coral);
    var cOn = new THREE.Color(0x46558a), cOff = new THREE.Color(0x232a45), cNone = new THREE.Color(0x565f78);
    var eCol = LCOL.map(function (h) { return new THREE.Color(h); });

    function symbolTexture() {
      if (typeof document === 'undefined') return null;
      var U = 96, cv = document.createElement('canvas');
      cv.width = 18 * U; cv.height = 4 * U;
      var ctx = cv.getContext('2d');
      if (!ctx) return null;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(5, 8, 20, 0.9)';
      ctx.shadowBlur = 6;
      for (var Z = 1; Z <= NZ; Z++) {
        var x = (group(Z) - 0.5) * U, y = (period(Z) - 0.5) * U;
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 44px "Space Grotesk", "Inter", system-ui, sans-serif';
        ctx.fillText(SYM[Z - 1], x, y + 10);
        ctx.fillStyle = '#d5dbea';
        ctx.font = '500 21px "Inter", system-ui, sans-serif';
        ctx.fillText(String(Z), x - 24, y - 26);
      }
      var tex = new THREE.CanvasTexture(cv);
      tex.encoding = THREE.sRGBEncoding;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      return tex;
    }

    // Everything that depends on the element, the ion switch and the property.
    function apply(p) {
      var Z = clamp(Math.round(p.Z) || 1, 1, NZ), ion = !!p.ion, key = PROP[p.prop] ? p.prop : 'ie', pr = PROP[key];
      var c = s.c, i, j, k, n = 0, e = 0;
      s.Z = Z; s.pZ = p.Z; s.ion = ion; s.prop = p.prop;
      if (ion) ionConfig(Z, c); else config(Z, c);
      s.ne = Z - (ion ? 1 : 0);
      s.unp = unpaired(c);

      // Atom: which shells and rings show, how many electrons.
      for (i = 0; i < NS; i++) rings[i].visible = c[i] > 0;
      for (k = 1; k <= 4; k++) {
        var on = false;
        for (i = 0; i < NS; i++) if (SUB[i].n === k && c[i] > 0) on = true;
        shells[k].visible = shellLab[k].visible = on;
      }
      electrons.count = s.ne;
      for (i = 0, n = 0; i < NS; i++) for (j = 0; j < c[i]; j++) electrons.setColorAt(n++, eCol[SUB[i].l]);
      electrons.instanceColor.needsUpdate = true;
      electrons.visible = s.ne > 0;
      moveElectrons();
      setText(nucLab, '+' + Z);
      setText(nameLab, capital(ELEMENT[Z - 1]) + (ion ? ' ion  ' + SYM[Z - 1] + '⁺' : '  ' + SYM[Z - 1]));
      setText(cfgLab, configText(c));

      // Ladder: boxes lit where a subshell holds electrons, arrows by Hund's rule (all up first, then down).
      for (i = 0, n = 0, e = 0; i < NS; i++) {
        var m = CAPS[i] / 2;
        for (j = 0; j < m; j++, n++) {
          boxes.setColorAt(n, c[i] > 0 ? cOn : cOff);
          if (j < c[i]) { m4.makeTranslation(boxX[n] - 0.08, SUB[i].y, LZ + 0.05); arrows.setMatrixAt(e, m4); arrows.setColorAt(e++, cUp); }
          if (j + m < c[i]) { m4.makeRotationZ(Math.PI); m4.setPosition(boxX[n] + 0.08, SUB[i].y, LZ + 0.05); arrows.setMatrixAt(e, m4); arrows.setColorAt(e++, cDown); }
        }
      }
      arrows.count = e;
      arrows.visible = e > 0;
      arrows.instanceMatrix.needsUpdate = true;
      arrows.instanceColor.needsUpdate = true;
      boxes.instanceColor.needsUpdate = true;
      // The frame marks the electron that leaves first: the last one put into the outermost subshell of the neutral atom.
      var o = outSub[Z], bi = 0;
      config(Z, cn);
      for (i = 0; i < o; i++) bi += CAPS[i] / 2;
      bi += (cn[o] - 1) % (CAPS[o] / 2);
      frame.position.set(boxX[bi], SUB[o].y, LZ - 0.005);
      frameLab.position.set(boxX[bi], SUB[o].y + 0.36, LZ + 0.1);
      setText(frameLab, ion ? 'this one has left' : 'leaves first');

      // Table: colour by the property, raise the current element.
      var d = pr.data, lo = 1e9, hi = -1e9;
      for (i = 0; i < NZ; i++) if (d[i] > 0) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
      for (i = 1; i <= NZ; i++) {
        m4.makeTranslation(tileX(i), i === Z ? 0.3 : 0, tileZ(i));
        tiles.setMatrixAt(i - 1, m4);
        tiles.setColorAt(i - 1, d[i - 1] > 0 ? ramp(RAMP, (d[i - 1] - lo) / (hi - lo), tint) : cNone);
      }
      tiles.instanceMatrix.needsUpdate = true;
      tiles.instanceColor.needsUpdate = true;
      curLab.position.set(clamp(tileX(Z), -3.0, 3.0), 0.78, tileZ(Z));
      setText(curLab, SYM[Z - 1] + '  ' + (d[Z - 1] > 0 ? fmt(d[Z - 1], pr.digits) + pr.unit : 'no value'));
      setText(legLo, fmt(lo, pr.digits) + pr.unit);
      setText(legHi, fmt(hi, pr.digits) + pr.unit);
      setText(legName, pr.name);
    }

    // Electrons ride their rings; inner rings turn faster.
    function moveElectrons() {
      var c = s.c, n = 0, i, j;
      for (i = 0; i < NS; i++) {
        var r = SUB[i].ring, a = e1[i], b = e2[i];
        for (j = 0; j < c[i]; j++) {
          var ph = phase[i] + TAU * j / c[i], cs = r * Math.cos(ph), sn = r * Math.sin(ph);
          m4.makeTranslation(a.x * cs + b.x * sn, a.y * cs + b.y * sn, a.z * cs + b.z * sn);
          electrons.setMatrixAt(n++, m4);
        }
      }
      electrons.instanceMatrix.needsUpdate = true;
    }

    var dataRows = null;
    PW.addStation({
      n: 30,
      title: 'The periodic table',
      tagline: 'Shells fill, properties repeat',
      hook: 'Add one electron at a time. Why does a new row start?',
      quest: [
        { ask: 'Raise the element number until the second shell is full.',
          done: function () { return s.ne === 10; },
          win: 'Ten electrons: the second shell is full. No room is left, so the row ends here.' },
        { ask: 'Now add just one more.',
          done: function () { return s.ne === 11; },
          win: 'The eleventh electron must start a new shell, far out and loosely held. A new row begins.' }
      ],
      bet: {
        options: ['The outer shell is full', 'The atom grows too big', 'The core pulls too weakly'],
        right: 0,
        miss: 'Many think the atom simply gets too big. A row ends when the shell is full; the next electron must start a new one.'
      },
      notYet: 'Nothing here says why two atoms with room in their shells join up and share electrons.',
      notYetAt: 31,
      // No tasks. Nothing runs here: every number is a table lookup. Slater's rule is a formula to plug in, and it
      // misses the measured ionisation energies by tens of per cent, so no ratio argument holds.
      // Anchor: the measured values on the readout and on the table's label (21.56 eV for neon, 5.14 eV for sodium),
      // and the readout's Slater Z_eff (5.85 in 2p, 2.20 in 3s).
      why: {
        q: 'From neon to sodium the first ionisation energy falls from 21.56 eV to 5.14 eV. Why is sodium\'s outermost electron so much easier to remove?',
        options: [
          'It sits farther out, behind ten electrons that screen the nucleus',
          'Sodium gives it up gladly, to be left with a full shell',
          'It starts a new shell, farther from the nucleus'
        ],
        answer: 0,
        because: [
          'Yes. The third shell lies farther out, and the ten inner electrons hide most of the +11 charge: the pull felt, Z_eff, drops from 5.85 to 2.20.',
          'Atoms want nothing, and taking it still costs 5.14 eV. It is cheap because that electron is far out and feels little of the nucleus.',
          'Only half the reason. Sodium even has one more proton than neon. The ten inner electrons must also hide most of that charge: Z_eff falls from 5.85 to 2.20.'
        ]
      },
      level: 'First-year university',
      law: 'E ≈ −13.6 eV · Z_eff² / n²',
      text: 'Each element has one more proton and one more electron than the last. Electrons fill the lowest free orbital, two per box with opposite spins. When a shell is full, the next electron starts a new one, far from the nucleus and easy to remove. That repeat is the periodic table.',
      controls: controls,
      build: function (g) {
        var i, j, k, n;
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = css(C.steel);

        // (a) The atom: nucleus, nested shells, one ring per subshell, electrons on the rings.
        var plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.2, 36), dark);
        var rod = place(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.15, 10), PW.mat(C.slate, { rough: 0.8 })), AX, 0.775, AZ);
        g.add(place(plinth, AX, 0.1, AZ), rod);
        var glowGeo = new THREE.TorusGeometry(1.2, 0.022, 8, 56);
        glowGeo.rotateX(Math.PI / 2);
        var glow = place(new THREE.Mesh(glowGeo, basic(C.mint)), AX, 0.21, AZ);
        g.add(glow);
        var stands = [plinth, rod, glow];
        var atom = new THREE.Group();
        atom.position.set(AX, AY, AZ);
        g.add(atom);
        var nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 12), PW.mat(C.coral, { emissive: 0.6, rough: 0.4 }));
        atom.add(nucleus);
        nucLab = PW.label('', { h: 0.2, color: css(C.coral) });
        atom.add(place(nucLab, 0, -0.3, 0));
        var shellMat = PW.mat(C.violet, { opacity: 0.07, rough: 0.3 });
        shellMat.depthWrite = false;
        for (k = 1; k <= 4; k++) {
          shells[k] = new THREE.Mesh(new THREE.SphereGeometry(SHELL[k], 36, 22), shellMat);
          shells[k].renderOrder = k;
          shellLab[k] = PW.label('n = ' + k, { h: 0.16, color: steel });
          atom.add(shells[k], place(shellLab[k], 0, SHELL[k] + 0.11, 0));
        }
        var ringMat = LCOL.map(function (h) { return basic(h, 0.55); });
        var zHat = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
        for (i = 0; i < NS; i++) {
          var ta = TILT[i][0], tb = TILT[i][1];
          nrm.set(Math.sin(ta) * Math.cos(tb), Math.cos(ta), Math.sin(ta) * Math.sin(tb));
          rings[i] = new THREE.Mesh(new THREE.TorusGeometry(SUB[i].ring, 0.009, 6, 84), ringMat[SUB[i].l]);
          rings[i].quaternion.setFromUnitVectors(zHat, nrm);
          atom.add(rings[i]);
          e1[i] = new THREE.Vector3().crossVectors(nrm, up).normalize();
          e2[i] = new THREE.Vector3().crossVectors(nrm, e1[i]).normalize();
        }
        electrons = instanced(new THREE.SphereGeometry(0.07, 12, 8), basic(C.white), NZ);
        for (i = 0; i < NZ; i++) { m4.makeTranslation(0, 0, 0); electrons.setMatrixAt(i, m4); electrons.setColorAt(i, eCol[0]); }
        atom.add(electrons);
        nameLab = PW.label('', { h: 0.34 });
        cfgLab = PW.label('', { h: 0.26, color: css(C.amber) });
        atom.add(place(nameLab, 0, 3.4, 0), place(cfgLab, 0, 2.95, 0));
        atom.add(place(PW.label('s', { h: 0.2, color: css(LCOL[0]) }), -2.0, -2.75, 0.4));
        atom.add(place(PW.label('p', { h: 0.2, color: css(LCOL[1]) }), -1.75, -2.75, 0.4));
        atom.add(place(PW.label('d', { h: 0.2, color: css(LCOL[2]) }), -1.5, -2.75, 0.4));
        atom.add(place(PW.label('rings: a way to count, not real paths', { h: 0.17, color: steel }), 0.45, -2.75, 0.4));

        // (b) The orbital ladder: one box per orbital, higher means filled later. Not to scale.
        var back = PW.mat(C.ink, { opacity: 0.6, rough: 0.9 });
        back.depthWrite = false;
        g.add(place(box(4.5, 6.1, 0.06, back), 2.95, 3.3, LZ - 0.06));
        boxes = instanced(new THREE.BoxGeometry(0.4, 0.4, 0.04), PW.mat(C.white, { rough: 0.8 }), 18);
        for (i = 0, n = 0; i < NS; i++) {
          var m = CAPS[i] / 2, x0 = SUB[i].l === 0 ? LX_S : LX_P;
          for (j = 0; j < m; j++, n++) {
            boxX[n] = x0 + j * LPITCH;
            m4.makeTranslation(boxX[n], SUB[i].y, LZ);
            boxes.setMatrixAt(n, m4);
            boxes.setColorAt(n, cOff);
          }
          g.add(place(PW.label(SUB[i].name, { h: 0.21, color: css(LCOL[SUB[i].l]) }), x0 - 0.47, SUB[i].y, LZ + 0.1));
        }
        g.add(boxes);
        arrows = instanced(flatArrow(0.3), new THREE.MeshBasicMaterial({ color: C.white, side: THREE.DoubleSide }), NZ);
        for (i = 0; i < NZ; i++) { m4.makeTranslation(0, 0, 0); arrows.setMatrixAt(i, m4); arrows.setColorAt(i, cUp); }
        g.add(arrows);
        frame = box(0.5, 0.5, 0.02, basic(C.amber));
        frameLab = PW.label('', { h: 0.16, color: css(C.amber) });
        g.add(frame, frameLab);
        var eArrow = PW.arrow(C.steel);
        eArrow.setVec(new THREE.Vector3(0.84, 0.5, LZ), new THREE.Vector3(0, 5.6, 0));
        g.add(eArrow);
        g.add(place(PW.label('energy', { h: 0.19, color: steel }), 1.12, 6.22, LZ + 0.1));
        g.add(place(PW.label('filled in order of n + l', { h: 0.19, color: steel }), 3.45, 0.55, LZ + 0.1));
        g.add(place(PW.label('spin up', { h: 0.17, color: css(C.paper) }), 4.35, 1.25, LZ + 0.1));
        g.add(place(PW.label('spin down', { h: 0.17, color: css(C.coral) }), 4.35, 0.98, LZ + 0.1));

        // (c) The first 36 elements as tiles, in their real rows and groups, on a board that leans toward you.
        var tab = new THREE.Group();
        tab.position.set(0, 0.5, 3.2);
        tab.rotation.x = 0.45;
        g.add(tab);
        tab.add(place(box(18 * TP + 0.3, 0.06, 4 * TP + 0.3, dark), 0, -0.03, 0));
        for (k = -1; k <= 1; k += 2) { stands.push(place(box(0.1, 0.8, 0.1, PW.mat(C.slate, { rough: 0.8 })), k * 3.6, 0.4, 2.42)); g.add(stands[stands.length - 1]); }
        var tileGeo = new THREE.BoxGeometry(0.39, 0.12, 0.39);
        tileGeo.translate(0, 0.06, 0);
        tiles = instanced(tileGeo, PW.mat(C.white, { rough: 0.6 }), NZ + 10);
        for (i = 0; i < NZ + 10; i++) { m4.makeTranslation(0, 0, 0); tiles.setMatrixAt(i, m4); tiles.setColorAt(i, cNone); }
        // The colour key sits in the gap of rows 2 and 3.
        for (i = 0; i < 10; i++) {
          m4.makeScale(0.8, 0.5, 0.6);
          m4.setPosition(-2.3 + i * 0.32, 0, -0.5 * TP);
          tiles.setMatrixAt(NZ + i, m4);
          tiles.setColorAt(NZ + i, ramp(RAMP, i / 9, tint));
        }
        tab.add(tiles);
        var tex = symbolTexture();
        if (tex) {
          var plane = new THREE.PlaneGeometry(18 * TP, 4 * TP);
          plane.rotateX(-Math.PI / 2);
          var over = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
          over.position.set(0, 0.127, 0);
          tab.add(over);
        }
        curLab = PW.label('', { h: 0.26, color: css(C.white) });
        legLo = PW.label('', { h: 0.17, color: steel });
        legHi = PW.label('', { h: 0.17, color: steel });
        legName = PW.label('', { h: 0.2, color: css(C.paper) });
        tab.add(curLab, place(legLo, -2.3, 0.2, 0.5 * TP), place(legHi, 0.58, 0.2, 0.5 * TP), place(legName, -0.86, 0.25, -1.5 * TP));

        apply(defaults(controls));
        // Voyage: the nucleus, the frame on the ladder, and the outermost shell that shows (none for a bare proton).
        this.anchors = function () {
          var a = { nucleus: nucleus, frame: frame };
          for (var q = 4; q >= 1; q--) if (shells[q].visible) { a.shell = shells[q]; break; }
          return a;
        };
        this.voyageStands = stands;
      },
      reset: apply,
      update: function (dt, p) {
        if (p.Z !== s.pZ || !!p.ion !== s.ion || p.prop !== s.prop) apply(p);
        if (!(dt > 0)) return;
        for (var i = 0; i < NS; i++) phase[i] = (phase[i] + dt * 0.9 / Math.pow(SUB[i].ring, 1.5)) % TAU;
        moveElectrons();
      },
      readoutCore: 2,
      readout: function () {
        var Z = s.Z, o = outSub[Z];
        return [
          ['Element', capital(ELEMENT[Z - 1]) + ', ' + SYM[Z - 1] + (s.ion ? '⁺ ion' : '') + ': ' + Z + (Z === 1 ? ' proton, ' : ' protons, ') + s.ne + ' electron' + (s.ne === 1 ? '' : 's')],
          ['Electron configuration', configText(s.c)],
          ['Z_eff for the electron that leaves first (Slater)', fmt(zeff[Z], 2) + ' in ' + SUB[o].name + ', screening ' + fmt(scr[Z], 2)],
          ['First ionisation energy', fmt(IE[Z - 1], 2) + ' eV measured. Slater: ' + fmt(ieOne[Z], 1) + ' eV (one-electron rule), ' + fmt(ieTwo[Z], 1) + ' eV (ion − atom)'],
          ['Unpaired electrons', String(s.unp)]
        ];
      },
      // The graph's numbers and the table's colours, element by element. Built once.
      data: function () {
        if (!dataRows) {
          dataRows = [];
          for (var Z = 1; Z <= NZ; Z++) dataRows.push([Z, IE[Z - 1], ieOne[Z], ieTwo[Z], zeff[Z], RAD[Z - 1], EN[Z - 1]]);
        }
        return { title: 'First ionisation energy and the Slater estimates',
          cols: ['Z', 'first ionisation energy, measured (eV)', 'Slater, one-electron rule (eV)', 'Slater, ion − atom (eV)', 'Z_eff of the outermost electron',
            'atomic radius, calculated (pm)', 'electronegativity, Pauling (0 = none)'], rows: dataRows };
      },
      panel: {
        title: 'First ionisation energy',
        draw: function (ctx, w, h) {
          var Z = s.Z;
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 37, ymin: 0, ymax: 30, xLabel: 'atomic number Z', yLabel: 'energy (eV)', xTicks: 0, yTicks: 3 });
          var bot = Math.max(ax.y0, ax.y1), top = Math.min(ax.y0, ax.y1), k;
          // Where a period ends: after helium, neon and argon.
          [2.5, 10.5, 18.5].forEach(function (x) { seg2(ctx, ax, x, 0, x, 30, rgba(C.steel, 0.7), 1, [3, 3]); });
          [[1, 'H'], [3, 'Li'], [11, 'Na'], [19, 'K'], [36, 'Kr']].forEach(function (q) { note(ctx, q[1], ax.X(q[0]), bot + 9, css(C.steel), 'center'); });
          dashed(ctx, ax, zAxis, lineOne, NZ, css(C.coral));
          PW.plotLine(ctx, ax, zAxis, lineTwo, css(C.amber), 1.4);
          PW.plotLine(ctx, ax, zAxis, ieMeas, css(C.sky), 1.8);
          PW.plotDots(ctx, ax, zAxis, ieMeas, css(C.sky), 2.2);
          seg2(ctx, ax, Z, 0, Z, 30, rgba(C.white, 0.45), 1);
          dot(ctx, ax, Z, IE[Z - 1], css(C.white), 4.5);
          var left = ax.X(15.5);
          note(ctx, 'measured', left, top + 10, css(C.sky));
          note(ctx, 'Slater: ion − atom', left, top + 23, css(C.amber));
          note(ctx, 'Slater: 13.6·Z_eff²/n*²', left, top + 36, css(C.coral));
          for (k = 0; k < 3; k++) note(ctx, 'row ' + (k + 2), ax.X(ROWMID[k]), bot - 8, rgba(C.steel, 0.9), 'center');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`E_n = -13.6\ \text{eV}\;\frac{Z^2}{n^2}`,
            note: 'One electron around a nucleus of charge Z: the energy depends on n alone.' },
          { tex: String.raw`\left[-\frac{\hbar^2}{2m}\nabla^2 - \frac{Ze^2}{4\pi\varepsilon_0 r} + V_\text{ee}(r)\right]\psi = \varepsilon\,\psi`,
            note: 'Many electrons: each one moves in the pull of the nucleus plus the average push of the others.' },
          { tex: String.raw`\psi(\dots,\mathbf{x}_i,\dots,\mathbf{x}_j,\dots) = -\,\psi(\dots,\mathbf{x}_j,\dots,\mathbf{x}_i,\dots)`,
            note: 'The Pauli principle. It allows two electrons per orbital, 2(2l+1) per subshell and 2n² per shell.' },
          { tex: String.raw`Z_\text{eff} = Z - S, \qquad \varepsilon \approx -13.6\ \text{eV}\;\frac{Z_\text{eff}^2}{n^{*2}}, \qquad n^* = 1,\ 2,\ 3,\ 3.7`,
            note: 'Slater: the other electrons screen part of the nuclear charge. S is the screening constant.' },
          { tex: String.raw`I_1 = E(\text{ion}) - E(\text{atom}), \qquad E = -13.6\ \text{eV}\sum_i \left(\frac{Z_{\text{eff},i}}{n^*_i}\right)^{2}`,
            note: 'The first ionisation energy as a difference of two total energies, each with its own screening.' },
          { tex: String.raw`\langle r\rangle \sim \frac{n^{*2}}{Z_\text{eff}}\,a_0`,
            note: 'The size of the outermost orbital: it shrinks along a row and jumps up when a new shell starts.' }
        ],
        derive: [
          String.raw`In hydrogen the energy depends only on \(n\): 2s and 2p are equal. That is special to a pure \(1/r\) pull.`,
          String.raw`With many electrons, each one sees the nucleus through the cloud of the others. Far outside the inner cloud the pull is that of a charge \(Z - (\text{inner electrons})\). Deep inside it is the full \(Z\). An s electron dives close to the nucleus. A p electron is kept out by the centrifugal wall \(\hbar^2 l(l+1)/2mr^2\), a d electron even more. So for the same \(n\): \(\varepsilon_{ns} < \varepsilon_{np} < \varepsilon_{nd}\). This is penetration.`,
          String.raw`Electrons are fermions: the wave function changes sign when two are swapped. So no two electrons can share all four labels \(n, l, m, m_s\). An orbital holds two, with opposite spins. Subshells hold 2, 6, 10. Rows of 2, 8, 8 and 18 elements follow.`,
          String.raw`Fill in order of rising \(n + l\), and of rising \(n\) when two tie: 1s, 2s, 2p, 3s, 3p, 4s, 3d, 4p. This is a rule of thumb. Chromium is \(3d^5 4s^1\) and copper \(3d^{10} 4s^1\): a half-full or full d subshell wins. From scandium on, 3d even lies below 4s. The 4s orbital is still used because electrons crowded into the small 3d orbitals repel each other strongly. That is also why 4s electrons leave first.`,
          String.raw`Hund's rule: in a subshell, electrons first take separate orbitals with parallel spins. The antisymmetric wave function keeps parallel spins apart, so they repel less. This is exchange. Nitrogen has three unpaired 2p electrons. Oxygen must pair one, and its ionisation energy dips.`,
          String.raw`Slater's rules. Group the orbitals as (1s)(2s,2p)(3s,3p)(3d)(4s,4p). Each other electron in the same group screens 0.35 (0.30 in 1s). For an s or p electron, each electron one shell down screens 0.85 and deeper ones 1.00. For a d electron, all inner ones screen 1.00. Carbon 2p: \(S = 3(0.35) + 2(0.85) = 2.75\), so \(Z_\text{eff} = 3.25\). Sodium 3s: \(S = 8(0.85) + 2 = 8.8\), so \(Z_\text{eff} = 2.20\).`,
          String.raw`Along a row each step adds one proton but only 0.35 of screening. \(Z_\text{eff}\) climbs, the atom shrinks, and ionisation energy and electronegativity rise. At a new row the extra electron sits outside a full shell that screens it almost fully: \(Z_\text{eff}\) falls back to 2.2 (1.3 in lithium) and \(n\) is larger. So alkali metals are big and lose an electron easily. Noble gases have the largest \(Z_\text{eff}\) of their row and no low empty orbital: they neither give nor take.`,
          String.raw`What the model gets right and wrong. The one-electron rule \(13.6\,Z_\text{eff}^2/n^{*2}\) is fair for alkali metals (lithium 5.7 against 5.39 eV) but far too high along a row (neon 116 against 21.6 eV). It forgets that the electrons left behind are screened less and sink in energy. Slater's own recipe, ion minus atom, gives neon 16.0 eV. Neither shows the dips at boron and oxygen, and both climb too fast along the d block and in 4p. The rings on the island only count electrons. Real electrons are clouds, as on the hydrogen island.`
        ],
        tryIt: [
          'Step Z from 3 to 10. Expected: Z_eff climbs from 1.30 to 5.85 in steps of 0.65. The measured ionisation energy rises from 5.39 to 21.56 eV, with small dips at boron (8.30) and oxygen (13.62). Colour by radius: it falls from 167 to 38 pm.',
          'Go from Z = 10 to Z = 11. Expected: a new shell starts. Z_eff drops from 5.85 to 2.20, the ionisation energy from 21.56 to 5.14 eV, and the radius jumps from 38 to 190 pm.',
          'Set Z = 24, then Z = 29. Expected: chromium is [Ar] 3d⁵ 4s¹ with 6 unpaired electrons and copper is [Ar] 3d¹⁰ 4s¹ with 1. Both break the n + l rule.',
          'Set Z = 26 and remove the outermost electron. Expected: [Ar] 3d⁶ 4s² becomes [Ar] 3d⁶ 4s¹. The 4s electron leaves, not a 3d one, and the unpaired count goes from 4 to 5.'
        ],
        facts: [
          'Mendeleev\'s table of 1869 left gaps and predicted the elements that fill them: gallium (found 1875), scandium (1879) and germanium (1886).',
          'In 1913 Moseley measured X-ray lines and showed that the order of the table is the nuclear charge Z, not the atomic weight.',
          '118 elements are known. The last four were named in 2016.'
        ],
        refs: [
          'Griffiths, Introduction to Quantum Mechanics, chapter 5',
          'Atkins and de Paula, Physical Chemistry',
          'Slater, Physical Review 36, 57 (1930)'
        ],
        hood: {
          model: String.raw`Configurations up to krypton: subshells fill in order of \( n + l \), then \( n \), with chromium and copper set by hand to \( 3d^5\,4s^1 \) and \( 3d^{10}\,4s^1 \). The ion loses its outermost electron (highest \( n \), then highest \( l \)); V⁺, Co⁺ and Ni⁺ are set to the measured \( 3d^4 \), \( 3d^8 \), \( 3d^9 \). Slater's screening \( S \): 0.35 per electron of the same group (0.30 in 1s); for s and p, 0.85 one shell down and 1.00 deeper; for d, 1.00 for everything inside. Then \( Z_\text{eff} = Z - S \) and each electron counts \( -13.606\ \text{eV}\,(Z_\text{eff}/n^*)^2 \), with \( n^* = 1, 2, 3, 3.7 \).`,
          method: String.raw`Nothing evolves in time. The Slater numbers of all 36 elements are worked out once when the page loads, and a slider step is a table lookup. Two estimates of the ionisation energy are made: the one-electron rule (the energy of the leaving electron alone) and ion minus atom (Slater's total energy of both, with the screening worked out afresh for the ion). The electrons on the rings drift at a rate proportional to the ring radius to the power −1.5; that motion is decoration.`,
          observables: String.raw`Element, configuration and unpaired electrons (Hund's rule: half-fill a subshell before pairing). \( Z_\text{eff} \) and the screening are those of the neutral atom's outermost electron, whether or not the ion switch is on. First ionisation energy: the measured value from a table, beside the two Slater estimates. The table's colour is the chosen property: measured ionisation energy, calculated radius, or Pauling electronegativity (none for the noble gases). The graph shows the measured ionisation energies and both estimates against \( Z \).`,
          units: String.raw`Energies in eV, radii in pm. Ionisation energies are measured (NIST Atomic Spectra Database). Radii are the calculated self-consistent-field set of Clementi, Raimondi and Reinhardt (1967), not measurements; hydrogen's 53 pm is the Bohr radius. Electronegativities are Pauling's scale. The atom is a counting picture: shell \( n \) is drawn at 0.6, 1.15, 1.78 and 2.3 m, the rings inside it are not orbits, and nothing is to scale.`,
          limits: String.raw`Slater's rules are a fit from 1930. The one-electron rule is fair for alkali metals (lithium 5.7 against 5.39 eV) and far too high along a row (neon 116 against 21.6 eV); ion minus atom does better (neon 16.0 eV). Neither gives the dips at boron and oxygen, and both rise too fast in the d block. The filling order is a rule of thumb with two exceptions wired in. No term symbols, no spin–orbit coupling, no relativity. The island stops at krypton, where Slater's grouping with \( n^* = 3.7 \) ends.`,
          open: String.raw`Where the table ends, and whether its pattern holds there. Elements 119 and 120 have been searched for and not found. For oganesson (118), relativistic calculations predict that the electron shells are smeared out, so it may not behave as a noble gas. The \( n + l \) filling order itself still has no derivation from first principles that also accounts for its exceptions, a challenge Löwdin set in 1969.`,
          primary: [
            'Moseley, Philosophical Magazine 26, 1024 (1913)',
            'Slater, Physical Review 36, 57 (1930)',
            'Clementi, Raimondi and Reinhardt, Journal of Chemical Physics 47, 1300 (1967)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 31. The chemical bond ─────────────────────────
  (function () {
    // Atomic units inside: lengths in Bohr radii a₀, energies in hartree, the electron mass is 1.
    var HART = 27.2114, A0 = 52.9177, NN = 82.3872;      // eV per hartree, pm per a₀, nN per hartree/a₀
    var MU = 1836.15267 / 2;                              // reduced mass of two protons, electron masses
    var FS = 0.0241888;                                   // femtoseconds per atomic unit of time
    var SLOW = 6;                                         // femtoseconds shown per island second
    var RATE = SLOW / FS;                                 // atomic time units per island second
    var SC = 0.85, CY = 3.6;                              // metres per a₀, height of the bond axis
    var NP = 16000, CHUNK = 3000, TRIALS = 30000;
    var RLO = 0.6, RHI = 8;
    var EX_R = 2.00, EX_E = -2.79;                        // exact H₂⁺: bond length (a₀) and well depth (eV). Measured and computed, not from this model.
    var PZ = -2.4, PY = 0.5, PSC = 6, PTOP = 3.2, NPF = 241;      // the profile curve: depth, base height, metres per a₀⁻³, cap
    var MOL = {
      h2p: { name: 'H₂⁺', ne: 1 }, h2: { name: 'H₂', ne: 2 }, he2p: { name: 'He₂⁺', ne: 3 }, he2: { name: 'He₂', ne: 4 }
    };

    var controls = [
      { key: 'R', label: 'Distance between the nuclei', plain: 'Distance apart', lvl: 1, min: RLO, max: RHI, step: 0.05, value: 2.5, unit: 'a₀' },
      { key: 'state', label: 'Orbital', plain: 'Kind of electron cloud', lvl: 1, type: 'select', value: 'bond', options: [
        { value: 'bond', label: 'Bonding σ' }, { value: 'anti', label: 'Antibonding σ*' }] },
      { key: 'mol', label: 'Molecule (fills the diagram only)', plain: 'Count the electrons of', lvl: 2, type: 'select', value: 'h2p', options: [
        { value: 'h2p', label: 'H₂⁺ (1 electron)' }, { value: 'h2', label: 'H₂ (2 electrons)' },
        { value: 'he2p', label: 'He₂⁺ (3 electrons)' }, { value: 'he2', label: 'He₂ (4 electrons)' }] },
      { key: 'vibrate', label: 'Let the nuclei move', plain: 'Let go of the protons', lvl: 1, type: 'toggle', value: false }
    ];

    // The three integrals of the 1s + 1s model.
    function ovl(R) { return Math.exp(-R) * (1 + R + R * R / 3); }                  // overlap S
    function cou(R) { return 1 / R - Math.exp(-2 * R) * (1 + 1 / R); }              // Coulomb integral J
    function exc(R) { return Math.exp(-R) * (1 + R); }                              // resonance integral K (some books call it exchange)
    // E±(R) − E(∞) in hartree. sg = +1 bonding, −1 antibonding.
    function energy(R, sg) { return 1 / R - (cou(R) + sg * exc(R)) / (1 + sg * ovl(R)); }
    function slope(R, sg) {                                                         // dE±/dR, exact
      var e1 = Math.exp(-R), e2 = e1 * e1;
      var S = e1 * (1 + R + R * R / 3), J = 1 / R - e2 * (1 + 1 / R), K = e1 * (1 + R);
      var dS = -e1 * R * (1 + R) / 3, dJ = -1 / (R * R) + 2 * e2 * (1 + 1 / R) + e2 / (R * R), dK = -R * e1;
      var den = 1 + sg * S;
      return -1 / (R * R) - (dJ + sg * dK) / den + (J + sg * K) * sg * dS / (den * den);
    }
    // The same trial function with a free exponent ζ: E(ζ, R) = ζ²·T(ζR) + ζ·V(ζR). Returns the lowest E − E(∞), hartree.
    function kinetic(w) { return (0.5 + exc(w) - ovl(w) / 2) / (1 + ovl(w)); }
    function scaled(z, R) { var w = z * R, t = kinetic(w); return z * z * t + z * (energy(w, 1) - 0.5 - t); }
    function best(R) {
      var a = 0.5, b = 2.2, gr = 0.381966, c, d;
      for (var i = 0; i < 50; i++) { c = a + gr * (b - a); d = b - gr * (b - a); if (scaled(c, R) < scaled(d, R)) b = d; else a = c; }
      return scaled((a + b) / 2, R) + 0.5;
    }
    // |ψ±|² at a point on the bond axis, per a₀³.
    function axisDensity(x, R, sg) {
      var f = Math.exp(-Math.abs(x + R / 2)) + sg * Math.exp(-Math.abs(x - R / 2));
      return f * f / (TAU * (1 + sg * ovl(R)));
    }

    // Curves for the graph, the minimum of the bonding curve and its stiffness, all worked out once.
    var NCV = 220, cR = new Float32Array(NCV), cB = new Float32Array(NCV), cA = new Float32Array(NCV), cO = new Float32Array(NCV);
    var RE = 2.5, EMIN = 0, TVIB = 0;
    (function () {
      for (var i = 0; i < NCV; i++) {
        var R = 0.5 + 7.5 * i / (NCV - 1);
        cR[i] = R; cB[i] = energy(R, 1) * HART; cA[i] = energy(R, -1) * HART; cO[i] = best(R) * HART;
      }
      var lo = 1, hi = 5;
      for (i = 0; i < 60; i++) { var m = (lo + hi) / 2; if (slope(m, 1) < 0) lo = m; else hi = m; }
      RE = (lo + hi) / 2;
      EMIN = energy(RE, 1) * HART;
      var kk = (slope(RE + 1e-4, 1) - slope(RE - 1e-4, 1)) / 2e-4;   // curvature E″(Rₑ), hartree per a₀²
      TVIB = TAU * Math.sqrt(MU / kk) * FS;                          // period of small swings, fs
    })();

    var pos = new Float32Array(NP * 3), col = new Float32Array(NP * 3);
    var prof = new Float32Array(NPF * 3), atoms = new Float32Array(NPF * 3), links = new Float32Array(8 * 3);
    var s = { R: 2.5, pR: NaN, sg: 1, vib: false, mol: '', ne: 1, v: 0, etot: 0, hold: 0, away: false, head: 0, todo: 0,
      sampR: NaN, sampSg: 0, drawnR: NaN, drawnSg: 0, F: 0, E: 0, S: 0, own: null,
      turns: 0, rmin: 2.5, rmax: 2.5, swung: false, flew: false, fate: 0 };      // quest: turning points and reach of this run; latches for one full swing and for flying apart
    var cloud, protonA, protonB, arrowA, arrowB, dimBar, dimL, dimR, rLab, stateLab, forceLab, otherLab, negLab, nodeDisc, nodeRing, nodeLab;
    var profLine, atomLine, markA, markB;
    var moB, moA, moGlow, moLink, moArrows, sigLab, sigsLab, moTitle, aoLabL, aoLabR;
    var cPos = new THREE.Color(C.sky), cNeg = new THREE.Color(C.coral), cBright = new THREE.Color(C.paper), cDim = new THREE.Color(0x66708f);
    var v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), m4 = new THREE.Matrix4();

    // Replace up to maxPts points of the cloud, oldest first, with fresh draws from |ψ±|² at the present R.
    // Draw from the two bare atoms, half each, and keep a point with chance (φ_A ± φ_B)² / (2φ_A² + 2φ_B²).
    function refill(maxPts) {
      var R = s.R, sg = s.sg, h = R / 2, n = 0, trials = 0, i = s.head;
      while (n < maxPts && trials < TRIALS) {
        trials++;
        var r = -0.5 * Math.log((1 - Math.random()) * (1 - Math.random()) * (1 - Math.random()));      // 1s radial law r²e^(−2r)
        var c = 2 * Math.random() - 1, ph = TAU * Math.random(), st = Math.sqrt(1 - c * c);
        var x = r * c + (Math.random() < 0.5 ? -h : h), y = r * st * Math.cos(ph), z = r * st * Math.sin(ph);
        var a = Math.exp(-Math.sqrt((x + h) * (x + h) + y * y + z * z)), b = Math.exp(-Math.sqrt((x - h) * (x - h) + y * y + z * z));
        var f = a + sg * b;
        if (Math.random() * 2 * (a * a + b * b) > f * f) continue;
        x *= SC; y *= SC; z *= SC;
        var rho = y * y + z * z;
        if (rho > 10.9 || x * x + rho > 34) continue;       // the faint outer tail would leave the island
        var k = f >= 0 ? cPos : cNeg, j = i * 3;
        pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
        col[j] = k.r * 0.5; col[j + 1] = k.g * 0.5; col[j + 2] = k.b * 0.5;
        i = (i + 1) % NP; n++;
      }
      s.head = i;
      s.todo -= Math.max(n, 1);
      cloud.geometry.attributes.position.needsUpdate = true;
      cloud.geometry.attributes.color.needsUpdate = true;
    }

    function levelY(eV) { return -0.62 + (clamp(eV, -3, 9.5) + 3) * 0.105; }

    // Everything drawn from R and the state: nuclei, force arrows, the profile, the levels of the diagram.
    function layout() {
      var R = s.R, sg = s.sg, h = R / 2 * SC, i;
      s.drawnR = R; s.drawnSg = sg;
      s.S = ovl(R);
      s.E = energy(R, sg) * HART;
      s.F = -slope(R, sg);                         // hartree per a₀; positive pushes the nuclei apart
      protonA.position.x = -h; protonB.position.x = h;
      markA.position.x = -h; markB.position.x = h;
      dimBar.scale.x = Math.max(2 * h, 0.01);
      dimL.position.x = -h; dimR.position.x = h;
      setText(rLab, 'R = ' + fmt(R, 2) + ' a₀ = ' + fmt(R * A0, 0) + ' pm');
      var len = Math.min(1.8, Math.abs(s.F) * 14);
      if (s.F < 0) len = Math.min(len, Math.max(0, h - 0.14));
      var dir = s.F > 0 ? 1 : -1;
      arrowA.setVec(v1.set(-h, CY, 0), v2.set(-dir * len, 0, 0));
      arrowB.setVec(v1.set(h, CY, 0), v2.set(dir * len, 0, 0));
      var fn = Math.abs(s.F) * NN;
      setText(forceLab, s.away ? 'flown apart: no bond' : fn < 0.1 ? 'almost no force: this is the bond length' : s.F > 0 ? 'the nuclei repel' : 'the nuclei attract');
      // The cloud, the force and the energy are those of one electron, H₂⁺. The molecule select only fills the diagram:
      // for any other molecule the force arrows go grey and a grey line says so, in place of the verdict on the bond.
      var own = s.ne === 1;
      if (own !== s.own) {
        s.own = own;
        var hex = own ? C.amber : 0x66708f;
        arrowA.children[0].material.color.setHex(hex); arrowA.children[0].material.emissive.setHex(hex);
        arrowB.children[0].material.color.setHex(hex); arrowB.children[0].material.emissive.setHex(hex);
      }
      forceLab.visible = own;
      otherLab.visible = !own;
      nodeDisc.visible = nodeRing.visible = nodeLab.visible = negLab.visible = sg < 0;
      setText(stateLab, sg > 0 ? 'bonding σ: charge between the nuclei' : 'antibonding σ*: a node between the nuclei');
      // Density along the axis, and what two separate atoms would give.
      for (i = 0; i < NPF; i++) {
        var x = -6 + 12 * i / (NPF - 1);
        prof[i * 3 + 1] = PY + Math.min(PTOP, PSC * axisDensity(x, R, sg));
        atoms[i * 3 + 1] = PY + Math.min(PTOP, PSC * (Math.exp(-2 * Math.abs(x + R / 2)) + Math.exp(-2 * Math.abs(x - R / 2))) / TAU);
      }
      profLine.geometry.attributes.position.needsUpdate = true;
      atomLine.geometry.attributes.position.needsUpdate = true;
      // Molecular-orbital diagram: the two levels follow E±(R) − E(∞).
      var yb = levelY(energy(R, 1) * HART), ya = levelY(energy(R, -1) * HART), y0 = levelY(0);
      moB.position.y = yb; moA.position.y = ya;
      moGlow.position.y = sg > 0 ? yb : ya;
      sigLab.position.y = yb; sigsLab.position.y = ya;
      for (i = 0; i < 4; i++) {
        var left = i < 2 ? -1 : 1, yy = i % 2 ? ya : yb;
        links[i * 6] = left * 0.85; links[i * 6 + 1] = y0; links[i * 6 + 2] = 0.05;
        links[i * 6 + 3] = left * 0.36; links[i * 6 + 4] = yy; links[i * 6 + 5] = 0.05;
      }
      moLink.geometry.attributes.position.needsUpdate = true;
      electrons(yb, ya, y0);
    }

    // Arrows for the electrons: in the two atoms before they meet (dim) and in the molecule (bright).
    function electrons(yb, ya, y0) {
      var ne = s.ne, nb = Math.min(2, ne), na = ne - nb, nl = Math.ceil(ne / 2), nr = ne - nl, n = 0, k;
      function put(x, y, down, c) {
        if (down) { m4.makeRotationZ(Math.PI); m4.setPosition(x, y, 0.07); } else m4.makeTranslation(x, y, 0.07);
        moArrows.setMatrixAt(n, m4);
        moArrows.setColorAt(n++, c);
      }
      for (k = 0; k < nb; k++) put(k ? 0.09 : -0.09, yb + 0.13, k === 1, cBright);
      for (k = 0; k < na; k++) put(k ? 0.09 : -0.09, ya + 0.13, k === 1, cBright);
      for (k = 0; k < nl; k++) put(-1.15 + (k ? 0.09 : -0.09), y0 + 0.13, k === 1, cDim);
      for (k = 0; k < nr; k++) put(1.15 + (k ? 0.09 : -0.09), y0 + 0.13, k === 1, cDim);
      moArrows.count = n;
      moArrows.instanceMatrix.needsUpdate = true;
      moArrows.instanceColor.needsUpdate = true;
    }

    function bondOrder() { var nb = Math.min(2, s.ne), na = s.ne - nb; return (nb - na) / 2; }
    function orderText(b) { return b === 0.5 ? '½' : String(b); }

    function setMolecule(key) {
      var m = MOL[key] || MOL.h2p;
      s.mol = key; s.ne = m.ne;
      setText(moTitle, m.name + ':  bond order ' + orderText(bondOrder()));
      var el = m.ne > 2 ? 'He' : 'H';
      setText(aoLabL, el + ' 1s');
      setText(aoLabR, el + (m.ne % 2 ? '⁺ 1s' : ' 1s'));
    }

    // Put the nuclei back at the slider's distance, at rest.
    function restart(p) {
      s.pR = p.R;
      s.R = clamp(Number(p.R) || 2.5, RLO, RHI);
      s.sg = p.state === 'anti' ? -1 : 1;
      s.vib = !!p.vibrate;
      s.v = 0; s.hold = 0; s.away = false;
      s.turns = 0; s.rmin = s.rmax = s.R;
      s.fate = 0;                                          // task: what this release has shown. 0 not yet, 1 left the map, 2 came back
      s.etot = energy(s.R, s.sg);
    }

    // Classical nuclei on the curve of the chosen state: μ·R̈ = −dE/dR, velocity Verlet.
    function step(dt) {
      var n = 8, h = RATE * dt / n, a = -slope(s.R, s.sg) / MU;
      for (var i = 0; i < n; i++) {
        s.v += 0.5 * a * h;
        s.R += s.v * h;
        if (s.R < 0.35) { s.R = 0.35; s.v = Math.abs(s.v); }
        if (s.R > RHI + 0.05) { s.R = RHI; s.v = 0; s.hold = 1.5; s.away = true; return; }
        a = -slope(s.R, s.sg) / MU;
        s.v += 0.5 * a * h;
      }
    }

    function reset(p) {
      restart(p);
      s.swung = false; s.flew = false;
      setMolecule(p.mol);
      layout();
      s.sampR = s.R; s.sampSg = s.sg;
      s.todo = NP;
    }

    // Task: a release at rest from R stays on the map when its energy lies below the bonding curve's value where a
    // run is called "flown apart" (just past 8 a₀); the nuclei then turn back before that edge.
    var E_EDGE = energy(RHI + 0.05, 1);
    function staysFrom(R) { return energy(R, 1) < E_EDGE; }
    function startR(p) { return clamp(Number(p && p.R) || 2.5, RLO, RHI); }

    var dataRows = null;
    var HILLN = 120, hillCurve = [], hillSg = 0;
    for (var hk = 0; hk < HILLN; hk++) hillCurve.push([0, 0]);
    var hillOut = { curve: hillCurve, ball: 0, level: 0, range: [-2.5, 3], note: '' };
    PW.addStation({
      n: 31,
      title: 'The chemical bond',
      tagline: 'One electron glues two protons',
      hook: 'How can one electron hold two protons together?',
      quest: [
        { ask: 'Pull the protons a little further apart, then let go and watch.',
          done: function () { return s.swung; },
          win: 'The cloud between the protons pulls both of them in. They swing around one distance: the bond length.' },
        { ask: 'Keep them free and switch the cloud to Antibonding.',
          done: function () { return s.flew && s.sg < 0; },
          win: 'Now the cloud leaves a gap in the middle. Nothing holds the protons, and they fly apart.' }
      ],
      bet: {
        options: ['It cannot, they repel', 'By sitting between them', 'By circling just one'],
        right: 1,
        miss: 'Many think the electron must belong to one proton, or cannot beat their push. Its cloud sits between them and pulls both in.',
        after: 1
      },
      notYet: 'Two atoms always sit on a line; nothing here says why bigger molecules come out bent, flat or pyramid-shaped.',
      notYetAt: 32,
      tasks: [
        // No prediction: the curve is a closed formula with no part that scales by a round factor, and the far turning
        // point of a swing can be read off the graph, where the white line meets the curve.
        // Boundary: squeeze the bond and let go. Released at rest on the bonding curve, the nuclei come back only if
        // they start with less energy than the curve has at the edge of the map. Run with this island's own reset and
        // update from every slider step, 0.60 to 2.60 a₀: from 1.50 a₀ and closer they pass 8 a₀ ("flown apart", within
        // 3.9 s); from 1.55 a₀ they turn at 6.78 a₀ and are back after 9.9 s; farther out the swings get smaller.
        // The readout's bond energy is +0.14 eV at 1.50 a₀ and −0.13 eV at 1.55 a₀ (−0.05 eV at 8 a₀): the edge of the
        // map and the true zero of the curve give the same slider step.
        { text: 'Bonding σ, with "Let the nuclei move" ticked: the protons start at rest. Find the closest starting distance from which they still swing back.',
          hint: 'Start near 2 a₀ and step closer. Watch the white line on the graph: the protons turn back where it meets the curve.',
          // The notes speak only of what this release has shown (s.fate): nothing is said while the protons are on their way.
          done: function (p) { var R = startR(p); return s.vib && s.sg > 0 && s.fate === 2 && staysFrom(R) && !staysFrom(R - 0.05); },
          none: function (p) {
            var R = startR(p);
            if (s.sg < 0) return 'On the antibonding curve the protons always fly apart. Set Orbital to Bonding σ.';
            if (!s.vib) return 'Tick "Let the nuclei move" to let go of the protons.';
            if (s.fate === 1) return 'From ' + PW.fmt(R, 2) + ' a₀ the protons left the map. Start a little farther out.';
            return s.fate === 2 && staysFrom(R - 0.05) ? 'From ' + PW.fmt(R, 2) + ' a₀ they swung back. A closer start may still do.' : null;
          },
          at: { R: 1.55, state: 'bond', vibrate: true },
          say: 'One step closer and the curve stands above zero: the squeezed protons then start with more energy than a free atom and a far proton. Nothing calls them back.' }
      ],
      // Anchor: R = 3 a₀, where the readout's force row reads 1.56 nN attracting (bonding) and 9.80 nN repelling
      // (antibonding). Both controls and that row show in Explore.
      why: {
        q: 'At 3 a₀, with the bonding cloud the protons attract with 1.56 nN; with the antibonding cloud they repel with 9.80 nN. Why does one cloud pile up between them and the other leave a gap?',
        options: [
          'The antibonding electron spins the opposite way',
          'The two atoms\' waves add in the middle, or cancel there',
          'A negative cloud between two protons pulls on both'
        ],
        answer: 1,
        because: [
          'Spin plays no part: it is one electron, in either state. The blue and coral halves show the sign of its wave, not its spin.',
          'Yes. Each proton offers the electron the same wave. With equal signs the two add between the protons; with opposite signs they cancel on the middle plane, the node.',
          'True, and that is why the piled-up cloud binds. But it does not say why one state puts charge there and the other has none.'
        ]
      },
      explore: { start: { R: 3.6 } },
      level: 'Upper-division',
      law: 'E± = −½ + 1/R − (J ± K)/(1 ± S)',
      text: 'Two protons share one electron. Each dot is a place where the electron could be found. In the bonding state the cloud piles up between the protons and pulls them together. In the antibonding state a dark gap opens between them and they push apart. Slide the distance to find the bond length.',
      controls: controls,
      build: function (g) {
        var i, k;
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = css(C.steel), slate = PW.mat(C.slate, { rough: 0.8 });

        // Plinth and a short post under the molecule.
        var stands = [place(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.05, 0.16, 36), dark), 0, 0.08, 0),
          place(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.5, 10), slate), 0, 0.91, 0)];
        g.add(stands[0], stands[1]);
        var glowGeo = new THREE.TorusGeometry(0.9, 0.02, 8, 56);
        glowGeo.rotateX(Math.PI / 2);
        stands.push(place(new THREE.Mesh(glowGeo, basic(C.sky)), 0, 0.17, 0));
        g.add(stands[2]);

        // The electron cloud: soft round dots, added up where they overlap.
        var TS = 32, data = new Uint8Array(TS * TS * 4);
        for (i = 0; i < TS * TS; i++) {
          var dx = (i % TS + 0.5) / TS * 2 - 1, dy = (Math.floor(i / TS) + 0.5) / TS * 2 - 1;
          var al = Math.max(0, 1 - dx * dx - dy * dy);
          data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255;
          data[i * 4 + 3] = Math.round(255 * al * al);
        }
        var tex = new THREE.DataTexture(data, TS, TS, THREE.RGBAFormat);
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        var geo = new THREE.BufferGeometry();
        var pa = new THREE.BufferAttribute(pos, 3), ca = new THREE.BufferAttribute(col, 3);
        pa.setUsage(THREE.DynamicDrawUsage);
        ca.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', pa);
        geo.setAttribute('color', ca);
        cloud = new THREE.Points(geo, new THREE.PointsMaterial({
          size: 0.085, map: tex, vertexColors: true, transparent: true, opacity: 0.9,
          blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
        cloud.position.set(0, CY, 0);
        cloud.frustumCulled = false;
        g.add(cloud);

        // The two protons, the force on each, the distance between them.
        var protonMat = PW.mat(C.amber, { emissive: 0.8, rough: 0.4 });
        protonA = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), protonMat);
        protonB = new THREE.Mesh(protonA.geometry, protonMat);
        g.add(place(protonA, 0, CY, 0), place(protonB, 0, CY, 0));
        arrowA = PW.arrow(C.amber);
        arrowB = PW.arrow(C.amber);
        g.add(arrowA, arrowB);
        var white = basic(C.white);
        dimBar = box(1, 0.025, 0.025, white);
        dimL = box(0.025, 0.2, 0.025, white);
        dimR = box(0.025, 0.2, 0.025, white);
        g.add(place(dimBar, 0, CY + 2.45, 0), place(dimL, 0, CY + 2.45, 0), place(dimR, 0, CY + 2.45, 0));
        rLab = PW.label('', { h: 0.26 });
        stateLab = PW.label('', { h: 0.24, color: css(C.paper) });
        forceLab = PW.label('', { h: 0.22, color: css(C.amber) });
        otherLab = PW.label('cloud, force and energy: for H₂⁺ only, one electron', { h: 0.2, color: steel });
        otherLab.visible = false;
        g.add(place(rLab, 0, CY + 2.78, 0), place(stateLab, 0, CY + 3.3, 0), place(forceLab, 0, 1.95, 0.3), place(otherLab, 0, 1.95, 0.3));
        g.add(place(PW.label('ψ > 0', { h: 0.22, color: css(C.sky) }), -4.9, 5.7, 0));
        negLab = PW.label('ψ < 0', { h: 0.22, color: css(C.coral) });
        g.add(place(negLab, -4.9, 5.38, 0));

        // The nodal plane of the antibonding state.
        nodeDisc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.MeshBasicMaterial({
          color: C.coral, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
        nodeDisc.rotation.y = Math.PI / 2;
        nodeDisc.position.set(0, CY, 0);
        var loop = [];
        for (i = 0; i < 64; i++) loop.push(new THREE.Vector3(0, CY + 1.7 * Math.cos(TAU * i / 64), 1.7 * Math.sin(TAU * i / 64)));
        nodeRing = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(loop), lineMat(C.coral, 0.6));
        nodeLab = PW.label('node: ψ = 0', { h: 0.2, color: css(C.coral) });
        g.add(nodeDisc, nodeRing, place(nodeLab, 0, CY + 1.92, 0));

        // Behind: a ruler in Bohr radii, and the density along the bond axis standing on it.
        var rail = PW.mat(C.steel, { emissive: 0.4 });
        g.add(place(box(10.4, 0.03, 0.03, rail), 0, PY, PZ));
        for (k = -1; k <= 1; k += 2) { stands.push(place(box(0.06, PY, 0.06, slate), k * 5.15, PY / 2, PZ)); g.add(stands[stands.length - 1]); }
        var ticks = instanced(new THREE.BoxGeometry(0.025, 0.14, 0.03), rail, 13);
        for (k = -6; k <= 6; k++) {
          m4.makeTranslation(k * SC, PY - 0.07, PZ);
          ticks.setMatrixAt(k + 6, m4);
          if (k % 2 === 0) g.add(place(PW.label(k < 0 ? '−' + (-k) : String(k), { h: 0.19, color: steel }), k * SC, PY - 0.3, PZ + 0.1));
        }
        g.add(ticks);
        g.add(place(PW.label('a₀', { h: 0.19, color: steel }), 5.1, PY + 0.25, PZ + 0.1));
        for (i = 0; i < NPF; i++) {
          prof[i * 3] = atoms[i * 3] = (-6 + 12 * i / (NPF - 1)) * SC;
          prof[i * 3 + 1] = atoms[i * 3 + 1] = PY;
          prof[i * 3 + 2] = PZ; atoms[i * 3 + 2] = PZ - 0.02;
        }
        atomLine = dynLine(THREE.Line, atoms, lineMat(C.steel, 0.7));
        profLine = dynLine(THREE.Line, prof, lineMat(C.paper));
        g.add(atomLine, profLine);
        var markMat = basic(C.amber);
        markA = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), markMat);
        markB = new THREE.Mesh(markA.geometry, markMat);
        g.add(place(markA, 0, PY, PZ), place(markB, 0, PY, PZ));
        // Height scale of the profile: 0.1 and 0.2 electrons per a₀³.
        g.add(place(box(0.03, 2 * PSC * 0.1 + 0.2, 0.03, rail), -5.3, PY + PSC * 0.1 + 0.1, PZ));
        for (k = 1; k <= 2; k++) {
          g.add(place(box(0.14, 0.025, 0.03, rail), -5.3, PY + PSC * 0.1 * k, PZ));
          g.add(place(PW.label(fmt(0.1 * k, 1), { h: 0.17, color: steel }), -5.0, PY + PSC * 0.1 * k + 0.02, PZ + 0.1));
        }
        g.add(place(PW.label('white: |ψ|² along the axis, per a₀³', { h: 0.2, color: css(C.paper) }), -3.2, PY + 2.25, PZ));
        g.add(place(PW.label('grey: two separate atoms', { h: 0.18, color: steel }), 3.5, PY + 1.5, PZ));

        // In front: the molecular-orbital diagram, leaning back toward the viewer.
        var mo = new THREE.Group();
        mo.position.set(3.05, 1.05, 3.3);
        mo.rotation.x = -0.3;
        g.add(mo);
        var back = PW.mat(C.ink, { opacity: 0.72, rough: 0.9 });
        back.depthWrite = false;
        var moPanel = box(3.2, 1.9, 0.05, back);
        mo.add(moPanel);
        var y0 = levelY(0), aoMat = basic(C.steel);
        mo.add(place(box(0.6, 0.03, 0.03, aoMat), -1.15, y0, 0.05), place(box(0.6, 0.03, 0.03, aoMat), 1.15, y0, 0.05));
        moGlow = box(0.86, 0.1, 0.02, basic(C.white, 0.22));
        moB = box(0.7, 0.035, 0.03, basic(C.sky));
        moA = box(0.7, 0.035, 0.03, basic(C.coral));
        mo.add(place(moGlow, 0, y0, 0.04), place(moB, 0, y0, 0.05), place(moA, 0, y0, 0.05));
        moLink = dynLine(THREE.LineSegments, links, lineMat(C.steel, 0.6));
        mo.add(moLink);
        moArrows = instanced(flatArrow(0.2), new THREE.MeshBasicMaterial({ color: C.white, side: THREE.DoubleSide }), 8);
        for (i = 0; i < 8; i++) { m4.makeTranslation(0, 0, 0.07); moArrows.setMatrixAt(i, m4); moArrows.setColorAt(i, cBright); }
        mo.add(moArrows);
        sigLab = PW.label('σ', { h: 0.2, color: css(C.sky) });
        sigsLab = PW.label('σ*', { h: 0.2, color: css(C.coral) });
        aoLabL = PW.label('', { h: 0.17, color: steel });
        aoLabR = PW.label('', { h: 0.17, color: steel });
        moTitle = PW.label('', { h: 0.2, color: css(C.paper) });
        mo.add(place(sigLab, 0.55, y0, 0.08), place(sigsLab, 0.58, y0, 0.08));
        mo.add(place(aoLabL, -1.15, y0 - 0.16, 0.08), place(aoLabR, 1.15, y0 - 0.16, 0.08), place(moTitle, 0, 0.82, 0.08));

        // A complete still frame: fill the whole cloud once.
        reset(defaults(controls));
        while (s.todo > 0) refill(NP);
        // Voyage: the two protons and the panel of the orbital diagram travel on.
        this.anchors = { protonA: protonA, protonB: protonB, moPanel: moPanel };
        this.voyageStands = stands;
      },
      reset: reset,
      update: function (dt, p) {
        var sg = p.state === 'anti' ? -1 : 1;
        if (p.R !== s.pR || sg !== s.sg || !!p.vibrate !== s.vib) restart(p);
        if (p.mol !== s.mol) { setMolecule(p.mol); s.drawnR = NaN; }
        if (s.vib && dt > 0) {
          if (s.hold > 0) { s.hold -= dt; if (s.hold <= 0) { restart(p); s.fate = 1; } }      // the replay of a flight keeps its verdict
          else {
            var v0 = s.v;
            step(dt);
            // Quest latches: one full swing on the bonding curve, or a flight to the edge on the antibonding one.
            if (s.R < s.rmin) s.rmin = s.R;
            if (s.R > s.rmax) s.rmax = s.R;
            if (v0 * s.v < 0) s.turns++;
            if (s.sg > 0 && !s.away && s.turns >= 2 && s.rmax - s.rmin > 0.4) s.swung = true;
            if (s.sg < 0 && s.away) s.flew = true;
            if (s.away) s.fate = 1; else if (s.sg > 0 && s.turns >= 2 && !s.fate) s.fate = 2;
          }
        }
        if (s.R !== s.drawnR || s.sg !== s.drawnSg) layout();
        // The electron follows the nuclei at once (Born–Oppenheimer): refresh the cloud whenever they have moved.
        if (Math.abs(s.R - s.sampR) > 0.01 || s.sg !== s.sampSg) { s.sampR = s.R; s.sampSg = s.sg; s.todo = NP; }
        if (s.todo > 0) refill(CHUNK);
        if (dt > 0) cloud.rotation.x += 0.2 * dt;
      },
      // Hill and ball: E±(R) − E(∞) of the chosen orbital (H₂⁺, one electron), from the nuclei's closest reach 0.35 a₀ out to 8 a₀,
      // cropped to −2.5..3 eV so the 1.76 eV well reads. Ball: the present R. Dashed level: the nuclei's total energy when they move, else E(∞) = 0.
      tools: {
        hill: function () {
          if (hillSg !== s.sg) {
            hillSg = s.sg;
            for (var i = 0; i < HILLN; i++) {
              var R = 0.35 + (RHI - 0.35) * i / (HILLN - 1);
              hillCurve[i][0] = R; hillCurve[i][1] = energy(R, hillSg) * HART;
            }
          }
          hillOut.ball = s.R;
          hillOut.level = s.vib ? s.etot * HART : 0;
          hillOut.note = 'Bond energy ' + PW.fmt(s.E, 2) + ' eV at ' + PW.fmt(s.R, 2) + ' a₀';
          return hillOut;
        }
      },
      readoutCore: 2,
      readout: function () {
        var fn = Math.abs(s.F) * NN, b = bondOrder(), nb = Math.min(2, s.ne);
        var own = s.ne === 1;       // the force and the energy are worked out for one electron; say so when another molecule is chosen
        return [
          [own ? 'Force on each nucleus' : 'H₂⁺ only: force on each nucleus', fn < 0.005 ? 'zero' : fmt(fn, 2) + ' nN, ' + (s.F > 0 ? 'repelling' : 'attracting')],
          ['Distance R', fmt(s.R, 2) + ' a₀ = ' + fmt(s.R * A0, 0) + ' pm'],
          [(own ? 'Bond energy E − E(∞), ' : 'H₂⁺ only: bond energy E − E(∞), ') + (s.sg > 0 ? 'bonding σ' : 'antibonding σ*'), fmt(s.E, 2) + ' eV'],
          ['Bond order of ' + (MOL[s.mol] || MOL.h2p).name + (own ? '' : ' (electron count only)'), orderText(b) + '  = (' + nb + ' bonding − ' + (s.ne - nb) + ' antibonding) / 2'],
          ['Overlap S', fmt(s.S, 3)]
        ];
      },
      // The three curves of the graph, 220 rows. Built once.
      data: function () {
        if (!dataRows) {
          dataRows = [];
          for (var i = 0; i < NCV; i++) dataRows.push([cR[i], cB[i], cA[i], cO[i]]);
        }
        return { title: 'H₂⁺: energy against distance, E − E(∞)',
          cols: ['R (a₀)', 'bonding σ, exponent 1 (eV)', 'antibonding σ*, exponent 1 (eV)', 'bonding σ, best exponent (eV)'], rows: dataRows };
      },
      panel: {
        title: 'Energy against distance',
        draw: function (ctx, w, h) {
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 8, ymin: -4, ymax: 8, xLabel: 'distance R (a₀)', yLabel: 'E − E(∞) (eV)', xTicks: 4, yTicks: 3 });
          seg2(ctx, ax, 0, 0, 8, 0, rgba(C.steel, 0.9), 1, [4, 3]);
          dashed(ctx, ax, cR, cO, NCV, css(C.amber));
          PW.plotLine(ctx, ax, cR, cA, css(C.coral), 1.8);
          PW.plotLine(ctx, ax, cR, cB, css(C.sky), 1.8);
          dot(ctx, ax, RE, EMIN, css(C.sky), 3.5);
          // The exact minimum, as a small cross.
          var px = ax.X(EX_R), py = ax.Y(EX_E);
          ctx.save();
          ctx.strokeStyle = css(C.mint);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(px - 4, py - 4); ctx.lineTo(px + 4, py + 4);
          ctx.moveTo(px - 4, py + 4); ctx.lineTo(px + 4, py - 4);
          ctx.stroke();
          ctx.restore();
          if (s.vib) {
            // The energy the nuclei started with: they turn back where it meets the curve.
            seg2(ctx, ax, 0, s.etot * HART, 8, s.etot * HART, rgba(C.white, 0.5), 1);
            note(ctx, 'small swings take ' + fmt(TVIB, 1) + ' fs; shown at ' + SLOW + ' fs per second', Math.max(ax.x0, ax.x1) - 8, Math.max(ax.y0, ax.y1) - 10, css(C.white), 'right');
          }
          seg2(ctx, ax, s.R, -4, s.R, 8, rgba(C.white, 0.4), 1);
          dot(ctx, ax, s.R, clamp(s.E, -4, 8), css(C.white), 4.5);
          var right = Math.max(ax.x0, ax.x1) - 8, top = Math.min(ax.y0, ax.y1);
          note(ctx, 'antibonding σ*', right, top + 11, css(C.coral), 'right');
          note(ctx, 'σ: lowest at ' + fmt(RE, 2) + ' a₀, ' + fmt(EMIN, 2) + ' eV', right, top + 25, css(C.sky), 'right');
          note(ctx, 'dashed: best exponent ζ', right, top + 39, css(C.amber), 'right');
          note(ctx, '× exact: 2.00 a₀, −2.79 eV', right, top + 53, css(C.mint), 'right');
          if (s.ne !== 1) note(ctx, 'all curves: H₂⁺, one electron', right, top + 67, css(C.steel), 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\left[-\tfrac{1}{2}\nabla^2 - \frac{1}{r_A} - \frac{1}{r_B} + \frac{1}{R}\right]\psi = E(R)\,\psi`,
            note: 'One electron and two fixed protons a distance R apart, in atomic units.' },
          { tex: String.raw`\psi_\pm = \frac{\varphi_A \pm \varphi_B}{\sqrt{2\,(1 \pm S)}}, \qquad \varphi = \frac{e^{-r}}{\sqrt{\pi}}`,
            note: 'The trial wave: the 1s orbitals of the two atoms, added or subtracted.' },
          { tex: String.raw`\begin{aligned} S &= e^{-R}\left(1 + R + \tfrac{R^2}{3}\right), \qquad K = e^{-R}\,(1 + R) \\[4pt] J &= \frac{1}{R} - e^{-2R}\left(1 + \frac{1}{R}\right) \end{aligned}`,
            note: 'Overlap S, Coulomb integral J and resonance integral K (some books call K the exchange integral). All three have closed forms.' },
          { tex: String.raw`E_\pm(R) = -\frac{1}{2} + \frac{1}{R} - \frac{J \pm K}{1 \pm S}`,
            note: 'The two energy curves. The plus sign is the bond.' },
          { tex: String.raw`\text{bond order} = \tfrac{1}{2}\,\big(n_\text{bonding} - n_\text{antibonding}\big)`,
            note: 'Count the electrons in each kind of orbital. Zero means no bond.' },
          { tex: String.raw`\omega = \sqrt{\frac{E''(R_e)}{\mu}}, \qquad \mu = \frac{m_p}{2}`,
            note: 'Near the minimum the bond is a spring. Its stiffness is the curvature of the energy curve.' }
        ],
        derive: [
          String.raw`A proton is 1836 times heavier than an electron, so it moves far more slowly. Hold the protons still at distance \(R\), solve for the electron alone, and call its energy \(E(R)\). The protons then move in \(E(R)\) as their potential. This is the Born–Oppenheimer step.`,
          String.raw`Try \(\psi = c_A\varphi_A + c_B\varphi_B\) and make \(\langle\psi|H|\psi\rangle / \langle\psi|\psi\rangle\) as low as possible. That gives the secular equations \((H_{AA} - E)\,c_A + (H_{AB} - ES)\,c_B = 0\) and the same with \(A\) and \(B\) swapped. The two solutions are \(c_A = \pm c_B\) with \(E_\pm = (H_{AA} \pm H_{AB})/(1 \pm S)\).`,
          String.raw`The integrals. \(S = \langle\varphi_A|\varphi_B\rangle\) says how much the orbitals overlap: 1 at \(R = 0\), 0 far apart. \(J = \langle\varphi_A|1/r_B|\varphi_A\rangle\) is the pull of proton B on the cloud of atom A. At large \(R\) it cancels the repulsion \(1/R\): an atom and a far proton feel almost nothing. \(K = \langle\varphi_A|1/r_A|\varphi_B\rangle\) belongs to the overlap charge \(\varphi_A\varphi_B\). It has no classical meaning and it makes the bond. With \(H_{AA} = -\tfrac12 + 1/R - J\) and \(H_{AB} = (-\tfrac12 + 1/R)\,S - K\) the formula for \(E_\pm\) follows.`,
          String.raw`\(\psi_+^2\) holds the extra term \(+2\varphi_A\varphi_B\): charge moves into the space between the protons. At the midpoint the density is \(2/(1+S)\) times that of two separate atoms, 1.37 times at \(R = 2.5\). \(\psi_-\) has the opposite sign on the two sides, so it is zero on the plane halfway: a node. The charge sits outside and the bare protons repel.`,
          String.raw`Bond order. Each orbital takes two electrons with opposite spins. \(\mathrm{H_2^+}\): one bonding electron, order ½. \(\mathrm{H_2}\): two, order 1. \(\mathrm{He_2^+}\): the third must go antibonding, order ½. \(\mathrm{He_2}\): two and two, order 0. Because of the \(1 \pm S\) below the line, the antibonding level rises more than the bonding level falls, so helium atoms do not bind. They hold together only by a van der Waals pull: a well about \(10^{-3}\) eV deep, whose single bound state lies only about \(10^{-7}\) eV below two free atoms. For more than one electron the diagram is a sketch: it leaves out the push between electrons, and helium needs orbitals for \(Z = 2\).`,
          String.raw`The model gives \(R_e = 2.49\,a_0\) and a well 1.76 eV deep. The exact values are \(2.00\,a_0\) and 2.79 eV. The variational principle says any trial wave gives an energy above the true one, and a freer trial gets closer. Let the orbital shrink, \(\varphi \propto e^{-\zeta r}\): the best choice is \(\zeta = 1.24\) at \(R = 2.00\,a_0\), with 2.35 eV (the dashed curve). Letting the orbital also lean toward the other proton gets close to the exact value. In the simple model the gain looks kinetic: the electron has more room, and its kinetic energy falls from 13.6 to 10.4 eV at \(R = 2.5\,a_0\). That is an artefact of the fixed orbital. Let the orbital shrink and the balance reverses: at \(R = 2.00\,a_0\) the kinetic energy is 16.0 eV, above the atom's 13.6, while the potential energy drops from \(-27.2\) to \(-31.9\) eV. The virial theorem, \(2T + V = 0\) at the minimum, demands it: at equilibrium the bond is paid for by lower potential energy.`,
          String.raw`Near the minimum \(E \approx E_\text{min} + \tfrac12 k\,(R - R_e)^2\) with \(k = E''(R_e)\). Here \(k = 0.063\) hartree per \(a_0^2\), so the two protons swing with a period of 18 fs. The real ion is stiffer: 14.4 fs (2322 cm\(^{-1}\)). Its lowest state already holds \(\tfrac12\hbar\omega = 0.14\) eV of motion, so it takes 2.65 eV to break the bond, not the full 2.79.`,
          String.raw`On the island 1 m is \(1/0.85\) Bohr radii, each dot is one random draw from \(|\psi_\pm|^2\), and the motion of the nuclei is slowed so that one second shows 6 femtoseconds. The nuclei move as classical balls. Real nuclei are quantum too, and their energy comes in steps of \(\hbar\omega\).`
        ],
        tryIt: [
          'Bonding state: drag R from 8 down to 0.6. Expected: the energy falls to −1.76 eV at R = 2.49 a₀ (132 pm), then climbs steeply. The force arrows turn from attracting to repelling at that distance.',
          'Set R = 2.5 and switch to antibonding. Expected: the cloud splits into a blue and a coral half with a dark plane between. The energy is +5.70 eV and the nuclei repel with 16.15 nN.',
          'Set R = 3.2 and let the nuclei move, first bonding, then antibonding. Expected: bonding, they swing between 2.02 and 3.20 a₀ about every 3.3 s, which is 19.8 fs. Antibonding, they fly apart in under two seconds, because that curve slopes down all the way.',
          'Step through the molecules. Expected: bond order ½, 1, ½, 0. In He₂ both levels are full: two electrons bond and two undo it. The levels come from the one-electron curves, 1.76 eV below and 5.70 eV above the separate atoms at R = 2.5 a₀, and each already holds the push between the nuclei. So the diagram gives a count, not an energy for He₂; the force and energy on screen stay those of H₂⁺ and are marked so.'
        ],
        facts: [
          'H₂ has a bond length of 74.1 pm and takes 4.48 eV to break. H₂⁺, with one electron, is longer and weaker: 106 pm and 2.65 eV.',
          'Heitler and London gave the first quantum account of the bond in H₂ in 1927, a year after the Schrödinger equation.',
          'Robert Mulliken received the 1966 Nobel Prize in Chemistry for molecular-orbital theory.'
        ],
        refs: [
          'Atkins and Friedman, Molecular Quantum Mechanics',
          'Levine, Quantum Chemistry',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, volume III, chapter 10'
        ],
        hood: {
          model: String.raw`H₂⁺ in atomic units, the nuclei clamped at distance \( R \), with the trial wave \( \psi_\pm \propto \varphi_A \pm \varphi_B \), \( \varphi = e^{-r}/\sqrt\pi \): the exponent is fixed at 1. Then \( E_\pm - E(\infty) = 1/R - (J \pm K)/(1 \pm S) \) with \( S = e^{-R}(1 + R + R^2/3) \), \( J = 1/R - e^{-2R}(1 + 1/R) \), \( K = e^{-R}(1 + R) \). The force is \( -dE_\pm/dR \), differentiated in closed form. The dashed curve frees the exponent: \( E = \zeta^2\,T(\zeta R) + \zeta\,V(\zeta R) \), minimised over \( \zeta \) between 0.5 and 2.2. The exact minimum (2.00 a₀, −2.79 eV) is typed in, not computed.`,
          method: String.raw`The cloud is 16,000 points drawn from \( |\psi_\pm|^2 \) by rejection: sample one of the two 1s atoms, keep the point with probability \( (\varphi_A \pm \varphi_B)^2/(2\varphi_A^2 + 2\varphi_B^2) \). When \( R \) has moved by more than 0.01 a₀ the cloud is redrawn, 3,000 points per frame. With the nuclei free, \( \mu\ddot R = -dE/dR \) with \( \mu = 918.08 \) electron masses, by velocity Verlet with 8 substeps per frame. The nuclei start at rest at the slider value, bounce at 0.35 a₀, and a run that passes 8.05 a₀ is held 1.5 s and restarted. The best exponent is found by 50 golden-section steps at each of 220 distances, once at load.`,
          observables: String.raw`Energy and force are the closed-form values at the present \( R \) for the chosen state, converted with 1 hartree = 27.2114 eV and 1 hartree/a₀ = 82.3872 nN. The scene's label reads "bond length" below 0.1 nN; the readout says "zero" below 0.005 nN. Bond order is (bonding − antibonding)/2 from filling the two levels with 1 to 4 electrons: a count that enters no energy. For H₂, He₂⁺ and He₂ the force and energy rows are marked as those of H₂⁺. The graph marks the model minimum (2.49 a₀, −1.76 eV) and, with the nuclei free, the period of small swings, about 18 fs.`,
          units: String.raw`Lengths in Bohr radii (52.9177 pm), drawn at 0.85 m per a₀: a magnification of \( 1.6\times10^{10} \). For the nuclei one second of screen time shows 6 fs, a slow-down of \( 1.7\times10^{14} \). The density profile behind stands 6 m per unit of \( |\psi|^2 \) in a₀⁻³ and is capped at 3.2 m. The levels of the diagram move 0.105 m per eV and are clamped between −3 and +9.5 eV. Points further than about 3.9 a₀ from the axis are not drawn.`,
          limits: String.raw`The fixed-exponent wave gives 1.76 eV at 2.49 a₀ against the exact 2.79 eV at 2.00 a₀, and it places the gain in kinetic energy, which the optimised wave reverses. The orbitals cannot polarise. The nuclei are classical points on one Born–Oppenheimer curve: no zero-point energy (0.14 eV in the real ion), no quantised vibration, no rotation, no passage between the two curves. For more than one electron the diagram ignores the repulsion between electrons and uses hydrogen orbitals for helium, so only its count means anything.`,
          open: String.raw`How to divide the bond between kinetic and potential energy is still argued: energy-decomposition studies (for example Levine and Head-Gordon, 2020) find that the kinetic lowering on delocalisation, the classic account of H₂⁺ and H₂, does not hold for every bond. The ion is also a precision tool: rotational and vibrational lines of HD⁺ measured in 2020 agree with theory to parts in \( 10^{11} \) and yield the proton-to-electron mass ratio. Doing the same for H₂⁺ itself is in progress.`,
          primary: [
            'Burrau, Det Kongelige Danske Videnskabernes Selskab, Mathematisk-fysiske Meddelelser 7, no. 14 (1927)',
            'Born and Oppenheimer, Annalen der Physik 389, 457 (1927)',
            'Heitler and London, Zeitschrift für Physik 44, 455 (1927)',
            'Pauling, Chemical Reviews 5, 173 (1928)'
          ]
        }
      }
    });
  })();
})();
