(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2, DEG = Math.PI / 180;
  var MUTED = '#a3adc9', TEXT = '#e8ecf4';
  var FONT = '11px Inter, system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function fmt(x, d) {
    if (x !== x) return '–';
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');   // true minus sign
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(v, fallback) { v = Number(v); return isFinite(v) ? v : fallback; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  var css = PW.css;
  function rgba(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  function gauss() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random()); }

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
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: hex, transparent: true, opacity: opacity === undefined ? 0.6 : opacity
    }));
  }
  // A line whose points are rewritten every frame; the buffer is made once.
  function liveLine(count, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    var attr = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: opacity }));
    line.frustumCulled = false;
    return line;
  }
  function cyl(r, h, material, sides) { return new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, sides || 16), material); }
  // Panel helpers. The frame is found from the axis maps alone.
  function frame(ax, o) {
    var a = ax.X(o.xmin), b = ax.X(o.xmax), c = ax.Y(o.ymin), d = ax.Y(o.ymax);
    return { l: Math.min(a, b), r: Math.max(a, b), t: Math.min(c, d), b: Math.max(c, d) };
  }
  function clipTo(ctx, f) { ctx.save(); ctx.beginPath(); ctx.rect(f.l, f.t, f.r - f.l, f.b - f.t); ctx.clip(); }
  function note(ctx, text, x, y, color, align) {
    ctx.font = FONT;
    ctx.fillStyle = color || MUTED;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }
  function stroke(ctx, x0, y0, x1, y1, color, width, dash) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.setLineDash(dash || []);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  // ───────────────────────── 32. Molecular shapes ─────────────────────────
  (function () {
    // The electron-pair model run here. Every electron domain around the central atom (a bond of any order, or a
    // lone pair) is a point on a unit sphere. The points repel with E = Σ w_i w_j / r_ij^POW. A bond has weight 1,
    // a lone pair has the weight of the slider. POW and the weight are model choices, not measured numbers.
    var POW = 6;
    var LONE_FIT = 1.45;      // fitted model weight: with POW = 6 it gives H–N–H = 106.83° and H–O–H = 104.54° (measured 106.7°, 104.5°)
    var ALPHA = 0.15, BETA = 0.9;            // step size and momentum of the relaxation
    var NOISE0 = 0.05, NOISE_TAU = 40;       // start noise (rad per iteration) and its e-folding (iterations)
    var ITER_RATE = 100;                     // iterations per second on screen
    var LX = -2.7, LY = 3.3, BOND = 1.25;    // left molecule: centre and drawn bond length (m, not to scale)
    var RX = 2.5, RY = 3.2;                  // right molecule: centre
    var SC = 1.3;                            // m per ångström for CO₂ and H₂O on the right
    var AMP = 0.3;                           // m, drawn swing of the atom that moves most (real swings are about 0.05–0.1 Å)
    var BOND_R = 1.1, BREATH = 0.2;          // m, bond length and swing of the breathing sketch
    var WN_HZ = 1500;                        // on-screen frequency in Hz = wavenumber in cm⁻¹ ÷ 1500
    var K_DIP = 1.1, DIP_MAX = 2.2;          // m of arrow per unit of bond polarity; longest arrow
    var KW = 130.2794;                       // cm⁻¹: √(1 N/m ÷ 1 u) / (2πc)
    var HCK = 1.438777;                      // cm·K: h·c / k_B, the second radiation constant
    var EV_PER_WN = 1.239842e-4;             // eV per cm⁻¹: h·c
    var T_EARTH = 288;                       // K, mean surface temperature of the Earth
    var WN_PEAK = 2.821439 * T_EARTH / HCK;  // cm⁻¹: peak of the Planck curve per unit wavenumber, 565 at 288 K
    var GX = -5.25, GY0 = 1.3, GH = 2.4;     // energy gauge: x, foot, height
    var BEAM_Y = 2.1, BEAM_X0 = -2.1, BEAM_X1 = 3.1, NBEAM = 120;   // infrared beam, in the right group's own frame
    var DIPX = 2.65;                         // where the dipole arrow of the vibrating molecule is drawn (right group frame)
    var NARC = 25;

    // Pauling electronegativity χ, standard atomic weight (u), drawn radius (m) and colour.
    var EL = {
      H:  { en: 2.20, m: 1.008,  r: 0.21, col: 0xf2ead8 },
      B:  { en: 2.04, m: 10.81,  r: 0.31, col: 0xf2a6a0 },
      C:  { en: 2.55, m: 12.011, r: 0.33, col: 0x5d6884 },
      N:  { en: 3.04, m: 14.007, r: 0.33, col: 0x58c4f6 },
      O:  { en: 3.44, m: 15.999, r: 0.31, col: 0xff6b5e },
      F:  { en: 3.98, m: 18.998, r: 0.27, col: 0x6ee7b7 },
      P:  { en: 2.19, m: 30.974, r: 0.38, col: 0xff9a3c },
      S:  { en: 2.58, m: 32.06,  r: 0.38, col: 0xffd84a },
      Cl: { en: 3.16, m: 35.45,  r: 0.34, col: 0x58d36a }
    };

    // Measured data. ang: bond angles in degrees. dip: dipole moment in debye. lines: infrared-active fundamentals
    // in cm⁻¹ (gas phase, rounded to 1 cm⁻¹). breath: the all-in-phase stretch; it is infrared-silent except in NH₃.
    // grp: how many bond pairs share each angle, smallest angle first (used to average the simulated angles).
    // tri: geometry (bond length in Å, angle) and the three fundamentals of a triatomic, in the order bend,
    //   symmetric stretch, asymmetric stretch. tri.k = [k_r, k_rr, k_bend] in N/m is a MODEL: a valence force field
    //   V = ½k_r(Δr₁² + Δr₂²) + k_rr·Δr₁Δr₂ + ½k_bend·(r·Δφ)², fitted so that its harmonic frequencies equal the
    //   three measured fundamentals. It fixes how the two A₁ motions of water mix; it is not a measured force field.
    var MOLS = {
      CO2: { f: 'CO₂', centre: 'C', outer: 'O', nb: 2, nl: 0, dbl: true, shape: 'linear', align: 'axis',
        ang: [180], grp: [1], dip: 0, count: '3N − 5 = 4 modes (the bend counts twice)',
        tri: { r: 1.160, phi: 180, wn: [667, 1388, 2349], k: [1618, 198.2, 57.23], kd: 0.85 } },
      BF3: { f: 'BF₃', centre: 'B', outer: 'F', nb: 3, nl: 0, shape: 'trigonal planar', align: 'first',
        ang: [120], grp: [3], dip: 0, count: '3N − 6 = 6 modes', breath: 888,
        lines: [480, 691, 1450] },            // ¹¹BF₃; the stretch near 1450 is rounded to 10 (¹⁰BF₃ sits about 50 higher)
      CH4: { f: 'CH₄', centre: 'C', outer: 'H', nb: 4, nl: 0, shape: 'tetrahedral', align: 'first',
        ang: [109.47], grp: [6], dip: 0, count: '3N − 6 = 9 modes', breath: 2917, lines: [1306, 3019] },
      NH3: { f: 'NH₃', centre: 'N', outer: 'H', nb: 3, nl: 1, shape: 'trigonal pyramid', align: 'lone',
        ang: [106.7], grp: [3], dip: 1.47, count: '3N − 6 = 6 modes', breath: 3337, breathActive: true,
        lines: [950, 1627, 3337, 3444] },
      H2O: { f: 'H₂O', centre: 'O', outer: 'H', nb: 2, nl: 2, shape: 'bent', align: 'lone',
        ang: [104.5], grp: [1], dip: 1.85, count: '3N − 6 = 3 modes',
        tri: { r: 0.958, phi: 104.5, wn: [1595, 3657, 3756], k: [767.2, -9.405, 70.31], kd: 0.55 } },
      PCl5: { f: 'PCl₅', centre: 'P', outer: 'Cl', nb: 5, nl: 0, shape: 'trigonal bipyramid', align: 'axial',
        ang: [90, 120], grp: [6, 3], dip: 0, count: '3N − 6 = 12 modes', breath: 0, lines: [] },   // line positions not typed here
      SF6: { f: 'SF₆', centre: 'S', outer: 'F', nb: 6, nl: 0, shape: 'octahedral', align: 'first',
        ang: [90], grp: [12], dip: 0, count: '3N − 6 = 15 modes', breath: 774, lines: [615, 948] }
    };
    var MODE_IDX = { bend: 0, sym: 1, asym: 2 };
    var MODE_NAME = ['bend', 'symmetric stretch', 'asymmetric stretch'];

    var controls = [
      { key: 'mol', label: 'Molecule', lvl: 1, type: 'select', value: 'H2O', options: [
        { value: 'CO2', label: 'CO₂ carbon dioxide' }, { value: 'BF3', label: 'BF₃ boron trifluoride' },
        { value: 'CH4', label: 'CH₄ methane' }, { value: 'NH3', label: 'NH₃ ammonia' },
        { value: 'H2O', label: 'H₂O water' }, { value: 'PCl5', label: 'PCl₅ phosphorus pentachloride' },
        { value: 'SF6', label: 'SF₆ sulfur hexafluoride' }
      ] },
      { key: 'lone', label: 'Push of a lone pair (a bond is 1)', plain: 'Push of a spare electron pair', lvl: 2, min: 1, max: 1.5, hardMin: 0.2, hardMax: 4, step: 0.01, value: LONE_FIT, unit: '' },
      { key: 'mode', label: 'Vibration (CO₂ and H₂O)', plain: 'How it shakes', lvl: 1, when: { mol: ['CO2', 'H2O'] }, type: 'select', value: 'bend', options: [
        { value: 'sym', label: 'Symmetric stretch' }, { value: 'bend', label: 'Bend' }, { value: 'asym', label: 'Asymmetric stretch' }
      ] },
      { key: 'scramble', label: 'Scramble the shape', lvl: 1, type: 'button' }
    ];

    // ---- numerical core: the shape ----
    var d = new Float64Array(18), mv = new Float64Array(18);          // live domain directions and their momentum
    var dRef = new Float64Array(18), mvRef = new Float64Array(18);    // a quiet copy that starts from the ideal figure: the gauge's zero
    var wt = new Float64Array(6), fr = new Float64Array(18), cv = new Float64Array(6);
    var angs = new Float64Array(15);
    var st = {
      key: '', m: null, n: 0, iter: 0, acc: 0, clicks: 0, E: 1, Eref: 1, res: 1, lone: LONE_FIT,
      phase: 0, a0: 0, a1: 0, pi: 0, pj: 1, pang: 0, sum: 0, mode: '',
      scrambled: false          // quest latch: Scramble was pressed since the last reset
    };

    // One step of projected gradient descent with momentum, on the unit sphere. The step of each point is its
    // tangential force divided by the summed curvature of its pair terms, so the same ALPHA suits 2 to 6 points.
    // Returns the energy before the step; relax.res is the largest scaled force (0 at a stationary shape).
    function relax(dd, mm, n, noise) {
      var i, j, E = 0;
      for (i = 0; i < 3 * n; i++) fr[i] = 0;
      for (i = 0; i < n; i++) cv[i] = 0;
      for (i = 0; i < n - 1; i++) {
        for (j = i + 1; j < n; j++) {
          var dx = dd[3 * i] - dd[3 * j], dy = dd[3 * i + 1] - dd[3 * j + 1], dz = dd[3 * i + 2] - dd[3 * j + 2];
          var r2 = dx * dx + dy * dy + dz * dz;
          if (r2 < 1e-4) r2 = 1e-4;
          var e = wt[i] * wt[j] * Math.pow(r2, -POW / 2);
          E += e;
          var f = POW * e / r2;
          fr[3 * i] += f * dx; fr[3 * i + 1] += f * dy; fr[3 * i + 2] += f * dz;
          fr[3 * j] -= f * dx; fr[3 * j + 1] -= f * dy; fr[3 * j + 2] -= f * dz;
          var c = (POW + 1) * f;
          cv[i] += c; cv[j] += c;
        }
      }
      var res = 0;
      for (i = 0; i < n; i++) {
        var x = dd[3 * i], y = dd[3 * i + 1], z = dd[3 * i + 2];
        var dot = fr[3 * i] * x + fr[3 * i + 1] * y + fr[3 * i + 2] * z;
        var k = ALPHA / (cv[i] || 1);
        var gx = (fr[3 * i] - dot * x) * k, gy = (fr[3 * i + 1] - dot * y) * k, gz = (fr[3 * i + 2] - dot * z) * k;
        var gl = Math.sqrt(gx * gx + gy * gy + gz * gz) / ALPHA;
        if (gl > res) res = gl;
        var sx = BETA * mm[3 * i] + gx, sy = BETA * mm[3 * i + 1] + gy, sz = BETA * mm[3 * i + 2] + gz;
        var md = sx * x + sy * y + sz * z;
        sx -= md * x; sy -= md * y; sz -= md * z;                     // the momentum stays tangent to the sphere
        var sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (sl > 0.15) { sx *= 0.15 / sl; sy *= 0.15 / sl; sz *= 0.15 / sl; }
        mm[3 * i] = sx; mm[3 * i + 1] = sy; mm[3 * i + 2] = sz;
        if (noise > 0) { sx += noise * gauss(); sy += noise * gauss(); sz += noise * gauss(); }
        x += sx; y += sy; z += sz;
        var r = Math.sqrt(x * x + y * y + z * z) || 1;
        dd[3 * i] = x / r; dd[3 * i + 1] = y / r; dd[3 * i + 2] = z / r;
      }
      relax.res = res;
      return E;
    }
    function energy(dd, n) {
      var E = 0;
      for (var i = 0; i < n - 1; i++) {
        for (var j = i + 1; j < n; j++) {
          var dx = dd[3 * i] - dd[3 * j], dy = dd[3 * i + 1] - dd[3 * j + 1], dz = dd[3 * i + 2] - dd[3 * j + 2];
          E += wt[i] * wt[j] * Math.pow(Math.max(1e-4, dx * dx + dy * dy + dz * dz), -POW / 2);
        }
      }
      return E;
    }
    // The textbook figure for n points, used only to start the quiet reference copy.
    function ideal(n, out) {
      var i, t = 1 / Math.sqrt(3), list;
      if (n === 2) list = [0, 1, 0, 0, -1, 0];
      else if (n === 3) { list = []; for (i = 0; i < 3; i++) list.push(Math.sin(i * TAU / 3), Math.cos(i * TAU / 3), 0); }
      else if (n === 4) list = [t, t, t, t, -t, -t, -t, t, -t, -t, -t, t];
      else if (n === 5) { list = [0, 1, 0, 0, -1, 0]; for (i = 0; i < 3; i++) list.push(Math.cos(i * TAU / 3), 0, Math.sin(i * TAU / 3)); }
      else list = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
      for (i = 0; i < 3 * n; i++) out[i] = list[i];
    }
    function scramble() {
      for (var i = 0; i < st.n; i++) {
        var x = gauss(), y = gauss(), z = gauss(), r = Math.sqrt(x * x + y * y + z * z) || 1;
        d[3 * i] = x / r; d[3 * i + 1] = y / r; d[3 * i + 2] = z / r;
        mv[3 * i] = mv[3 * i + 1] = mv[3 * i + 2] = 0;
      }
      st.iter = 0; st.acc = 0; st.res = 1;
    }
    function setWeights(lone) {
      st.lone = lone;
      for (var i = 0; i < 6; i++) wt[i] = i < st.m.nl ? lone : 1;
    }
    function iterate() {
      var s = NOISE0 * Math.exp(-st.iter / NOISE_TAU);
      st.E = relax(d, mv, st.n, s < 1e-6 ? 0 : s);
      st.res = relax.res;
      st.iter++;
    }
    // Bond angles from the live shape: the mean of each group (see grp), the closest pair, and |Σ bond directions|.
    function measure() {
      var m = st.m, b0 = m.nl, n = st.n, k = 0, i, j, best = 999, sx = 0, sy = 0, sz = 0;
      for (i = b0; i < n; i++) {
        sx += d[3 * i]; sy += d[3 * i + 1]; sz += d[3 * i + 2];
        for (j = i + 1; j < n; j++) {
          var c = clamp(d[3 * i] * d[3 * j] + d[3 * i + 1] * d[3 * j + 1] + d[3 * i + 2] * d[3 * j + 2], -1, 1);
          var a = Math.acos(c) / DEG, q = k++;
          while (q > 0 && angs[q - 1] > a) { angs[q] = angs[q - 1]; q--; }      // insertion sort, smallest first
          angs[q] = a;
          if (a < best) { best = a; st.pi = i; st.pj = j; }
        }
      }
      st.pang = best === 999 ? 0 : best;
      var g0 = m.grp[0], g1 = m.grp[1] || 0, s0 = 0, s1 = 0;
      for (i = 0; i < g0; i++) s0 += angs[i];
      for (i = g0; i < g0 + g1; i++) s1 += angs[i];
      st.a0 = s0 / g0;
      st.a1 = g1 ? s1 / g1 : 0;
      st.sum = Math.sqrt(sx * sx + sy * sy + sz * sz);
    }
    // |Σ bond directions| at the measured geometry: 2cos(θ/2) for two bonds, 3√(1 − (4/3)sin²(θ/2)) for three.
    function sumAt(m) {
      var h = m.ang[0] * DEG / 2;
      return m.nb === 2 ? 2 * Math.cos(h) : 3 * Math.sqrt(Math.max(0, 1 - 4 / 3 * Math.sin(h) * Math.sin(h)));
    }

    // ---- numerical core: the vibrations of a triatomic ----
    function jacobi(A, n) {       // symmetric eigenproblem by Jacobi rotations; A is n×n row-major and is destroyed
      var V = new Float64Array(n * n), i, k, p, q;
      for (i = 0; i < n; i++) V[i * n + i] = 1;
      for (var sweep = 0; sweep < 60; sweep++) {
        var off = 0;
        for (p = 0; p < n - 1; p++) for (q = p + 1; q < n; q++) off += A[p * n + q] * A[p * n + q];
        if (off < 1e-26) break;
        for (p = 0; p < n - 1; p++) {
          for (q = p + 1; q < n; q++) {
            var apq = A[p * n + q];
            if (Math.abs(apq) < 1e-300) continue;
            var th = (A[q * n + q] - A[p * n + p]) / (2 * apq);
            var t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
            var c = 1 / Math.sqrt(t * t + 1), s = t * c;
            for (k = 0; k < n; k++) { var akp = A[k * n + p], akq = A[k * n + q]; A[k * n + p] = c * akp - s * akq; A[k * n + q] = s * akp + c * akq; }
            for (k = 0; k < n; k++) { var apk = A[p * n + k], aqk = A[q * n + k]; A[p * n + k] = c * apk - s * aqk; A[q * n + k] = s * apk + c * aqk; }
            for (k = 0; k < n; k++) { var vkp = V[k * n + p], vkq = V[k * n + q]; V[k * n + p] = c * vkp - s * vkq; V[k * n + q] = s * vkp + c * vkq; }
          }
        }
      }
      var val = [];
      for (i = 0; i < n; i++) val.push(A[i * n + i]);
      return { val: val, vec: V };
    }
    // In-plane normal modes of a triatomic. Atoms 0 and 2 are the outer atoms, atom 1 is the centre.
    // Internal coordinates s = B·x (two stretches and the bend r·Δφ), Hessian H = Bᵀ F B, then the eigenvectors of
    // M^(−½) H M^(−½). The three zero eigenvalues are the two shifts and the turn of the whole molecule; the other
    // three are the vibrations, and being orthogonal to the zero modes they keep the centre of mass fixed and carry
    // no angular momentum. Sets tri.pos (Å, from the centre of mass) and tri.modes, lowest wavenumber first.
    function solveTri(m) {
      var tri = m.tri, mo = EL[m.outer].m, mc = EL[m.centre].m, mass = [mo, mc, mo];
      var h = tri.phi * DEG / 2, r = tri.r;
      var xy = [-r * Math.sin(h), -r * Math.cos(h), 0, 0, r * Math.sin(h), -r * Math.cos(h)];
      var B = [new Float64Array(6), new Float64Array(6), new Float64Array(6)];
      var e1x = xy[0] / r, e1y = xy[1] / r, e3x = xy[4] / r, e3y = xy[5] / r;
      B[0][0] = e1x; B[0][1] = e1y; B[0][2] = -e1x; B[0][3] = -e1y;
      B[1][4] = e3x; B[1][5] = e3y; B[1][2] = -e3x; B[1][3] = -e3y;
      // The bend: the signed angle between the bonds changes by (p₁·δ₁ − p₃·δ₃)/r, with p the bond direction turned
      // by 90°. This form stays valid for a straight molecule.
      B[2][0] = -e1y; B[2][1] = e1x; B[2][4] = e3y; B[2][5] = -e3x;
      B[2][2] = e1y - e3y; B[2][3] = -e1x + e3x;
      var F = [[tri.k[0], tri.k[1], 0], [tri.k[1], tri.k[0], 0], [0, 0, tri.k[2]]];
      var H = new Float64Array(36), i, j, a, b, s;
      for (i = 0; i < 6; i++) {
        for (j = 0; j < 6; j++) {
          s = 0;
          for (a = 0; a < 3; a++) for (b = 0; b < 3; b++) s += B[a][i] * F[a][b] * B[b][j];
          H[i * 6 + j] = s / Math.sqrt(mass[i >> 1] * mass[j >> 1]);
        }
      }
      var eg = jacobi(H, 6);
      var order = [0, 1, 2, 3, 4, 5].sort(function (p, q) { return eg.val[p] - eg.val[q]; });
      var M = 2 * mo + mc, cx = 0, cy = 0;
      for (i = 0; i < 3; i++) { cx += mass[i] * xy[2 * i] / M; cy += mass[i] * xy[2 * i + 1] / M; }
      tri.pos = [];
      for (i = 0; i < 3; i++) tri.pos.push(xy[2 * i] - cx, xy[2 * i + 1] - cy);
      // Partial charges, in units of the charge on one outer atom: the less electronegative end is positive.
      var qo = EL[m.outer].en < EL[m.centre].en ? 1 : -1;
      tri.q = [qo, -2 * qo, qo];
      tri.modes = [];
      for (var kk = 3; kk < 6; kk++) {
        var col = order[kk], dsp = [], big = 0, dmx = 0, dmy = 0;
        for (i = 0; i < 6; i++) dsp.push(eg.vec[i * 6 + col] / Math.sqrt(mass[i >> 1]));
        for (i = 0; i < 3; i++) big = Math.max(big, Math.sqrt(dsp[2 * i] * dsp[2 * i] + dsp[2 * i + 1] * dsp[2 * i + 1]));
        for (i = 0; i < 6; i++) dsp[i] /= big || 1;
        for (i = 0; i < 3; i++) { dmx += tri.q[i] * dsp[2 * i]; dmy += tri.q[i] * dsp[2 * i + 1]; }
        tri.modes.push({
          d: dsp, model: KW * Math.sqrt(Math.max(0, eg.val[col])),
          active: Math.sqrt(dmx * dmx + dmy * dmy) > 1e-6       // does the dipole change? (fixed partial charges on the atoms)
        });
      }
    }
    Object.keys(MOLS).forEach(function (key) {
      var m = MOLS[key];
      m.sgn = EL[m.outer].en < EL[m.centre].en ? 1 : -1;       // +1: the outer atom is the positive end
      m.pol = Math.abs(EL[m.outer].en - EL[m.centre].en);      // relative bond polarity: the gap in electronegativity
      m.bondD = m.dip ? m.dip / sumAt(m) : 0;                  // D per bond, fitted: the measured angle then gives the measured dipole
      if (m.tri) {
        solveTri(m);
        m.lines = [];
        for (var i = 0; i < 3; i++) if (m.tri.modes[i].active) m.lines.push(m.tri.wn[i]);
      }
    });
    function modeInfo(m, mode) {
      if (m.tri) {
        var idx = MODE_IDX[mode] === undefined ? 0 : MODE_IDX[mode];
        return { idx: idx, name: MODE_NAME[idx], wn: m.tri.wn[idx], active: m.tri.modes[idx].active };
      }
      return { idx: -1, name: 'breathing mode', wn: m.breath, active: !!m.breathActive };
    }
    // Planck curve per unit wavenumber at 288 K, peak = 1.
    var PL_N = 161, plX = new Float32Array(PL_N), plY = new Float32Array(PL_N);
    (function () {
      var xp = HCK * WN_PEAK / T_EARTH, top = xp * xp * xp / (Math.exp(xp) - 1);
      for (var i = 0; i < PL_N; i++) {
        var wn = 4000 * i / (PL_N - 1), x = HCK * wn / T_EARTH;
        plX[i] = wn;
        plY[i] = x > 0 ? x * x * x / (Math.exp(x) - 1) / top : 0;
      }
    })();

    // ---- scene ----
    var YAX = new THREE.Vector3(0, 1, 0), XAX = new THREE.Vector3(1, 0, 0);
    var NEGZ = new THREE.Vector3(0, 0, -1), POSZ = new THREE.Vector3(0, 0, 1);
    var vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3(), vO = new THREE.Vector3();
    var e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), e3 = new THREE.Vector3();
    var mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), mR = new THREE.Matrix4();
    var qT = new THREE.Quaternion(), qD = new THREE.Quaternion();
    var mats = {};
    var rockL, molL, centreL, atomL = [], bondL = [], dblL = [], lobeL = [], arc, angLabel, dipL, dipLabL;
    var titleL, domL, gaugeFill;
    var rootR, rockR, molR, centreR, atomR = [], bondR = [], dblR = [], arrR = [], dipR, dipR3, dipLabR;
    var beam, beamIn, beamOut, titleR, subR, countR, rulerG;
    var tx = [0, 0, 0], ty = [0, 0, 0];

    function bondMesh(radius, offset, material) {
      var geo = new THREE.CylinderGeometry(radius, radius, 1, 12);
      geo.translate(offset, 0.5, 0);            // runs from the origin along +Y: scale.y is its length
      return new THREE.Mesh(geo, material);
    }
    function pair(material) {                   // the two rods of a double bond
      var g = new THREE.Group();
      g.add(bondMesh(0.05, 0.1, material), bondMesh(0.05, -0.1, material));
      return g;
    }
    function placeBond(mesh, ax, ay, az, bx, by, bz) {
      vB.set(bx - ax, by - ay, bz - az);
      var len = vB.length();
      mesh.position.set(ax, ay, az);
      mesh.scale.y = Math.max(0.01, len);
      if (len > 1e-6) mesh.quaternion.setFromUnitVectors(YAX, vB.divideScalar(len));
    }

    // The turn that shows the live shape in a standard pose: lone pairs up, a bond in the plane of the screen.
    function dir(v, i) { return v.set(d[3 * i], d[3 * i + 1], d[3 * i + 2]); }
    function pose() {
      var m = st.m, n = st.n, b0 = m.nl, i, j, toX = false;
      if (m.align === 'axis') {
        dir(e1, b0).sub(dir(vA, b0 + 1));
        dir(e2, b0).add(vA);
        toX = true;
      } else if (m.align === 'lone') {
        e1.set(0, 0, 0);
        for (i = 0; i < b0; i++) e1.add(dir(vA, i));
        if (e1.lengthSq() < 1e-6) { for (i = b0; i < n; i++) e1.sub(dir(vA, i)); }
        dir(e2, b0);
      } else if (m.align === 'axial') {
        var lo = 2, pi = b0, pj = b0 + 1;
        for (i = b0; i < n - 1; i++) {
          for (j = i + 1; j < n; j++) {
            var c = d[3 * i] * d[3 * j] + d[3 * i + 1] * d[3 * j + 1] + d[3 * i + 2] * d[3 * j + 2];
            if (c < lo) { lo = c; pi = i; pj = j; }
          }
        }
        dir(e1, pi).sub(dir(vA, pj));
        for (i = b0; i < n; i++) if (i !== pi && i !== pj) { dir(e2, i); break; }
      } else {
        dir(e1, b0);
        dir(e2, b0 + 1);
        if (Math.abs(e1.dot(e2)) > 0.92 && n > b0 + 2) dir(e2, b0 + 2);
      }
      if (e1.lengthSq() < 1e-8) e1.set(0, 1, 0);
      e1.normalize();
      e2.addScaledVector(e1, -e2.dot(e1));
      if (e2.lengthSq() < 1e-6) {
        e2.crossVectors(e1, Math.abs(e1.x) < 0.9 ? XAX : YAX);
      }
      e2.normalize();
      e3.crossVectors(e1, e2);
      mA.makeBasis(e1, e2, e3).transpose();
      if (toX) mB.makeBasis(XAX, YAX, POSZ); else mB.makeBasis(YAX, XAX, NEGZ);
      mR.multiplyMatrices(mB, mA);
      qT.setFromRotationMatrix(mR);
    }

    // Show the right meshes for a molecule and start it from a scrambled shape.
    function setMol(key, lone) {
      var m = MOLS[key] || MOLS.H2O, n = m.nl + m.nb, i;
      st.key = key; st.m = m; st.n = n;
      setWeights(lone);
      var mc = mats[m.centre], mo = mats[m.outer], ro = EL[m.outer].r;
      centreL.material = mc; centreL.scale.setScalar(EL[m.centre].r);
      centreR.material = mc; centreR.scale.setScalar(EL[m.centre].r * 0.92);
      for (i = 0; i < 6; i++) {
        var isLone = i < m.nl, isBond = i >= m.nl && i < n;
        lobeL[i].visible = isLone;
        atomL[i].visible = isBond;
        bondL[i].visible = isBond && !m.dbl;
        atomL[i].material = mo; atomL[i].scale.setScalar(ro);
        if (i < 2) { dblL[i].visible = isBond && !!m.dbl; dblR[i].visible = !!m.dbl; }
        // On the right the bonds are numbered from 0, with no slots for lone pairs.
        var on = i < m.nb;
        atomR[i].visible = on;
        bondR[i].visible = on && !m.dbl;
        atomR[i].material = mo; atomR[i].scale.setScalar(ro * 0.92);
      }
      for (i = 0; i < 7; i++) arrR[i].visible = false;
      rulerG.visible = !!m.tri;
      dipLabR.visible = !!m.tri;
      dipR.visible = false; dipR3.visible = false;
      setText(titleL, m.f + ' · ' + m.shape);
      setText(domL, (m.dbl ? m.nb + ' double bonds' : m.nb + ' bonds') + ' + ' +
        (m.nl === 0 ? 'no lone pair' : m.nl === 1 ? '1 lone pair' : m.nl + ' lone pairs') + ' = ' + n + ' domains');
      setText(countR, m.tri && m.tri.phi === 180 ? 'linear: 3N − 5 = 4 modes' : m.count);
      ideal(n, dRef);
      for (i = 0; i < 18; i++) mvRef[i] = 0;
      for (i = 0; i < 300; i++) relax(dRef, mvRef, n, 0);
      st.Eref = energy(dRef, n);
      scramble();
      st.mode = '';
    }

    function drawLeft(dt, t) {
      var m = st.m, n = st.n, i;
      measure();
      pose();
      if (dt < 0) qD.copy(qT); else qD.slerp(qT, 1 - Math.exp(-dt * 4));
      molL.quaternion.copy(qD);
      // A slow rock shows the depth. Shapes with four or more domains are also turned a little, so that no bond
      // or lone pair hides straight behind the central atom.
      rockL.rotation.y = (n >= 4 ? 0.5 : 0) + 0.45 * Math.sin(0.5 * t);
      var fat = 0.7 + 0.6 * clamp(st.lone - 1, 0, 0.6);
      var sx = 0, sy = 0, sz = 0;
      for (i = 0; i < n; i++) {
        vA.set(d[3 * i], d[3 * i + 1], d[3 * i + 2]);
        if (i < m.nl) {
          lobeL[i].quaternion.setFromUnitVectors(YAX, vA);
          lobeL[i].scale.set(fat, 1, fat);
        } else {
          (m.dbl && i < 2 ? dblL[i] : bondL[i]).quaternion.setFromUnitVectors(YAX, vA);
          atomL[i].position.copy(vA).multiplyScalar(BOND);
          sx += vA.x; sy += vA.y; sz += vA.z;
        }
      }
      // Dipole, physics convention: from the negative end to the positive end. Each bond adds its polarity along
      // the bond (sgn = +1 when the outer atom is the positive end).
      var k = m.sgn * m.pol * K_DIP;
      vB.set(sx * k, sy * k, sz * k);
      var len = vB.length();
      if (len > DIP_MAX) vB.multiplyScalar(DIP_MAX / len);
      dipL.setVec(vO.set(0, 0, 0), vB);
      dipLabL.visible = len >= 0.3;
      if (dipLabL.visible) dipLabL.position.copy(vB).multiplyScalar(1 + 0.3 / Math.min(len, DIP_MAX));
      // The arc between the two closest bonds.
      var pa = arc.geometry.attributes.position, arr = pa.array;
      vA.set(d[3 * st.pi], d[3 * st.pi + 1], d[3 * st.pi + 2]);
      vB.set(d[3 * st.pj], d[3 * st.pj + 1], d[3 * st.pj + 2]);
      var om = st.pang * DEG, so = Math.sin(om);
      if (so < 1e-3) {                           // straight or folded: any perpendicular will do for the arc
        vC.crossVectors(vA, Math.abs(vA.x) < 0.9 ? XAX : YAX).normalize();
        vB.copy(vC); om = Math.PI / 2 * (st.pang > 90 ? 2 : 0); so = 0;
      }
      for (i = 0; i < NARC; i++) {
        var u = i / (NARC - 1), ca, cb;
        if (so === 0) { ca = Math.cos(u * om); cb = Math.sin(u * om); }
        else { ca = Math.sin((1 - u) * om) / so; cb = Math.sin(u * om) / so; }
        arr[3 * i] = 0.62 * (ca * vA.x + cb * vB.x);
        arr[3 * i + 1] = 0.62 * (ca * vA.y + cb * vB.y);
        arr[3 * i + 2] = 0.62 * (ca * vA.z + cb * vB.z);
      }
      pa.needsUpdate = true;
      var mid = (NARC - 1) >> 1;
      angLabel.position.set(arr[3 * mid] * 1.55, arr[3 * mid + 1] * 1.55, arr[3 * mid + 2] * 1.55);
      setText(angLabel, fmt(st.pang, 1) + '°');
      // Repulsion energy above the lowest value, on a log scale: full height is 100 times the minimum.
      var ratio = clamp(st.E / (st.Eref || 1), 1, 100);
      var hgt = Math.max(0.02, GH * Math.log(ratio) / Math.log(100));
      gaugeFill.scale.y = hgt;
      gaugeFill.position.y = GY0 + hgt / 2;
    }

    function drawRight(p, dt) {
      var m = st.m, info = modeInfo(m, p.mode), i;
      st.phase += TAU * (info.wn > 0 ? info.wn / WN_HZ : 1) * Math.max(0, dt);
      if (st.phase > TAU) st.phase -= TAU * Math.floor(st.phase / TAU);
      var s = Math.sin(st.phase), c = Math.cos(st.phase);
      var sig = m.f + '|' + info.name;
      if (sig !== st.mode) {
        st.mode = sig;
        setText(titleR, info.name + (info.wn > 0 ? ' · ' + info.wn + ' cm⁻¹' : ''));
        setText(subR, info.active ? 'the dipole changes: it absorbs infrared' : 'the dipole does not change: silent in infrared');
        setText(beamOut, info.active ? 'absorbed' : 'passes through');
        beam.visible = beamIn.visible = beamOut.visible = info.wn > 0;
      }
      if (m.tri) {
        var tri = m.tri, md = tri.modes[info.idx].d, mux = 0, muy = 0;
        rockR.rotation.y = 0;
        molR.quaternion.set(0, 0, 0, 1);
        for (i = 0; i < 3; i++) {
          tx[i] = tri.pos[2 * i] * SC + md[2 * i] * AMP * s;
          ty[i] = tri.pos[2 * i + 1] * SC + md[2 * i + 1] * AMP * s;
          mux += tri.q[i] * tx[i]; muy += tri.q[i] * ty[i];
          // Velocity arrows: the pattern itself, a quarter period ahead of the displacement.
          arrR[i].setVec(vO.set(tx[i], ty[i], 0), vB.set(md[2 * i], md[2 * i + 1], 0).multiplyScalar(0.95 * c));
        }
        centreR.position.set(tx[1], ty[1], 0);
        atomR[0].position.set(tx[0], ty[0], 0);
        atomR[1].position.set(tx[2], ty[2], 0);
        placeBond(m.dbl ? dblR[0] : bondR[0], tx[1], ty[1], 0, tx[0], ty[0], 0);
        placeBond(m.dbl ? dblR[1] : bondR[1], tx[1], ty[1], 0, tx[2], ty[2], 0);
        // Dipole of fixed partial charges, Σ qᵢ rᵢ, drawn beside the molecule.
        dipR.setVec(vO.set(DIPX, 0, 0), vB.set(mux * tri.kd, muy * tri.kd, 0));
        dipR3.visible = false;
      } else {
        // A copy of the shape found on the left. Every bond stretches in phase; the centre moves just enough to
        // hold the centre of mass still (it does not move at all in the symmetric molecules).
        var b0 = m.nl, ratio = EL[m.outer].m / EL[m.centre].m, cx = 0, cy = 0, cz = 0;
        rockR.rotation.y = rockL.rotation.y;
        molR.quaternion.copy(qD);
        for (i = 0; i < m.nb; i++) { cx += d[3 * (b0 + i)]; cy += d[3 * (b0 + i) + 1]; cz += d[3 * (b0 + i) + 2]; }
        var k = -ratio * BREATH * s / (1 + ratio * m.nb);       // centre shift per unit of Σ bond directions
        cx *= k; cy *= k; cz *= k;
        centreR.position.set(cx, cy, cz);
        var len = BOND_R + BREATH * s, mx = 0, my = 0, mz = 0;
        for (i = 0; i < m.nb; i++) {
          var ux = d[3 * (b0 + i)], uy = d[3 * (b0 + i) + 1], uz = d[3 * (b0 + i) + 2];
          var ax = cx + ux * len, ay = cy + uy * len, az = cz + uz * len;
          atomR[i].position.set(ax, ay, az);
          placeBond(bondR[i], cx, cy, cz, ax, ay, az);
          arrR[i].setVec(vO.set(ax, ay, az), vB.set(ux, uy, uz).multiplyScalar(0.7 * c));
          mx += ux * len; my += uy * len; mz += uz * len;
        }
        var kd = m.sgn * m.pol * K_DIP / BOND_R;
        vB.set(mx * kd, my * kd, mz * kd);
        var dl = vB.length();
        if (dl > DIP_MAX) vB.multiplyScalar(DIP_MAX / dl);
        dipR3.setVec(vO.set(cx, cy, cz), vB);
        dipR.visible = false;
      }
      // The infrared beam: a wave that runs at 1 m/s with wavelength 1500/ν̃ metres, so it keeps time with the
      // molecule. Past the molecule it is weak if the mode absorbs it.
      if (beam.visible) {
        var pa = beam.geometry.attributes.position, arr = pa.array, kw = TAU * info.wn / WN_HZ;
        for (i = 0; i < NBEAM; i++) {
          var x = BEAM_X0 + (BEAM_X1 - BEAM_X0) * i / (NBEAM - 1);
          var amp = 0.17;
          if (info.active && x > -0.4) { var q = (x + 0.4) / 0.45; amp *= 0.12 + 0.88 * Math.exp(-q * q); }
          arr[3 * i] = x;
          arr[3 * i + 1] = BEAM_Y + amp * Math.sin(kw * x - st.phase);
          arr[3 * i + 2] = -0.25;
        }
        pa.needsUpdate = true;
      }
    }

    function reset(p) {
      if (!molL) return;
      var lone = clamp(num(p.lone, LONE_FIT), 0.2, 4);
      setMol(MOLS[p.mol] ? p.mol : 'H2O', lone);
      st.clicks = p.scramble | 0;
      st.scrambled = false;
      st.phase = 0;
      iterate();
      drawLeft(-1, 0);
      drawRight(p, 0);
    }

    PW.addStation({
      n: 32,
      title: 'Molecular shapes',
      tagline: 'Electron pairs set the shape',
      hook: 'Why is a water molecule bent, when carbon dioxide is straight?',
      quest: [
        { ask: 'Press Scramble and watch the water molecule find its shape again.',
          done: function () { return st.scrambled && st.key === 'H2O' && st.res < 3e-3 && st.iter > 30; },
          win: "Water's oxygen carries two spare pairs of electrons. They push the two bonds aside, into a bend." },
        { ask: 'Now choose carbon dioxide from the list.',
          done: function () { return st.key === 'CO2' && st.res < 3e-3 && st.iter > 30; },
          win: "Carbon dioxide's middle atom has no spare pairs, so its two bonds sit opposite: a straight line." }
      ],
      bet: {
        options: ['Its two hydrogens pull together', 'Oxygen is heavier than carbon', 'Spare electron pairs push'],
        right: 2,
        miss: "Many think the atoms themselves, by weight or pull, set the bend. Oxygen's two spare electron pairs push its bonds aside; carbon has none."
      },
      notYet: 'Nothing here says why separate molecules stick to each other at all, so that a gas can turn to liquid.',
      notYetAt: 33,
      // No tasks: the island has no slider that scales a law (the wavenumbers are measured data), and the one search
      // it offers, the lone-pair push that fits water's angle, is already a Try-it.
      // The why names CO₂ in full, so it is true whatever molecule is on show; 667, 1388 and 2349 cm⁻¹ are MOLS.CO2.tri.wn,
      // as the readout prints them. Explore has both selects.
      why: { q: 'In CO₂ the bend (667 cm⁻¹) absorbs infrared, but the symmetric stretch (1388 cm⁻¹) does not. Why?',
        options: ['CO₂ has no dipole at rest, so light cannot grip it', 'The stretch is too fast for infrared light to follow', 'In the stretch the two bond dipoles stay equal and cancel'],
        answer: 2,
        because: [
          'True at rest, but not the reason: the bend starts from the same zero dipole and absorbs. What counts is whether the motion changes the dipole.',
          'It is not speed: the asymmetric stretch is faster still, 2349 cm⁻¹, and it absorbs. All three lie in the infrared.',
          'Yes. Both bonds lengthen together, so their dipoles grow equally and still cancel: the dipole stays zero. Bending tips them to one side, and a dipole appears.'
        ] },
      // Sweep: the one slider is the lone-pair push, and the bond angle is the one row it moves. The wavenumber and
      // the count of lone pairs are constants of the molecule: flat lines.
      sweep: { rows: [1] },
      explore: { title: 'Shapes of molecules' },
      level: 'Second-year university',
      law: 'ν̃ = (1/2πc)·√(k/μ)',
      text: 'Left: the electron pairs around the central atom push each other apart, and the molecule finds its shape. Lone pairs (violet) push harder. Right: the same molecule vibrates. A vibration absorbs infrared light only if it makes the dipole arrow change. That is how CO₂ traps heat.',
      controls: controls,
      // Hands on the scene: a tap on the left molecule's central atom scrambles its shape.
      handles: [ { key: 'scramble', at: function () { return [LX, LY, 0]; } } ],
      build: function (g) {
        var i, key;
        for (key in EL) mats[key] = PW.mat(EL[key].col, { emissive: 0.3, rough: 0.4 });
        var stick = PW.mat(C.steel, { emissive: 0.25, rough: 0.5 });
        var lobeMat = PW.mat(C.violet, { emissive: 0.5, opacity: 0.42, rough: 0.3 });
        lobeMat.depthWrite = false;
        var ball = new THREE.SphereGeometry(1, 20, 14);
        var lobeGeo = new THREE.SphereGeometry(1, 18, 12);
        lobeGeo.scale(0.36, 0.6, 0.36);
        lobeGeo.translate(0, 0.74, 0);           // a fat drop that starts inside the central atom
        var dark = PW.mat(C.ink, { rough: 0.9 }), wood = PW.mat(C.slate, { rough: 0.75, emissive: 0.1 });

        // Left: the shape. A pedestal, then a rocking frame, then the molecule in its standard pose.
        var base = cyl(1.15, 0.2, dark, 32), column = cyl(0.16, 1.0, wood, 14), dish = cyl(0.75, 0.08, wood, 28);
        base.position.set(LX, 0.1, 0);
        column.position.set(LX, 0.7, 0);
        dish.position.set(LX, 1.24, 0);
        g.add(base, column, dish);
        var ring = [];
        for (i = 0; i < 48; i++) {
          ring.push(LX + Math.cos(i * TAU / 48), 1.3, Math.sin(i * TAU / 48), LX + Math.cos((i + 1) * TAU / 48), 1.3, Math.sin((i + 1) * TAU / 48));
        }
        var ringLine = segments(ring, C.violet, 0.5);
        g.add(ringLine);
        var rootL = new THREE.Group();
        rootL.position.set(LX, LY, 0);
        rootL.rotation.x = 0.2;
        rockL = new THREE.Group();
        molL = new THREE.Group();
        rootL.add(rockL);
        rockL.add(molL);
        g.add(rootL);
        centreL = new THREE.Mesh(ball, mats.O);
        molL.add(centreL);
        for (i = 0; i < 6; i++) {
          atomL.push(new THREE.Mesh(ball, mats.H));
          bondL.push(bondMesh(0.075, 0, stick));
          bondL[i].scale.y = BOND;
          lobeL.push(new THREE.Mesh(lobeGeo, lobeMat));
          molL.add(atomL[i], bondL[i], lobeL[i]);
          if (i < 2) { dblL.push(pair(stick)); dblL[i].scale.y = BOND; molL.add(dblL[i]); }
        }
        arc = liveLine(NARC, C.white, 0.85);
        molL.add(arc);
        angLabel = PW.label('104.5°', { h: 0.26 });
        molL.add(angLabel);
        dipL = PW.arrow(C.amber);
        molL.add(dipL);
        dipLabL = PW.label('dipole', { h: 0.22, color: css(C.amber) });
        molL.add(dipLabL);
        titleL = tag(g, 'H₂O · bent', LX, 6.0, 0, 0.34);
        domL = tag(g, '2 bonds + 2 lone pairs = 4 domains', LX, 5.55, 0, 0.2, MUTED);
        tag(g, 'lone pairs are violet', LX, 0.55, 1.25, 0.18, css(C.violet));

        // Repulsion gauge: energy of the live shape over the lowest energy, log scale.
        var rail = box(0.3, GH + 0.2, 0.12, dark);
        rail.position.set(GX, GY0 + GH / 2, -0.08);
        gaugeFill = box(0.18, 1, 0.14, PW.mat(C.coral, { emissive: 0.8 }));
        gaugeFill.position.set(GX, GY0 + 0.5, 0);
        g.add(rail, gaugeFill);
        var gt = [];
        for (i = 0; i <= 2; i++) {
          gt.push(GX + 0.15, GY0 + GH * i / 2, 0, GX + 0.3, GY0 + GH * i / 2, 0);
          tag(g, '×' + Math.pow(10, i), GX + 0.62, GY0 + GH * i / 2, 0, 0.18, MUTED);
        }
        g.add(segments(gt, C.steel, 0.8));
        tag(g, 'repulsion', GX + 0.1, GY0 + GH + 0.62, 0, 0.2, css(C.coral));
        tag(g, 'over lowest', GX + 0.1, GY0 + GH + 0.36, 0, 0.17, MUTED);

        // Right: the vibration. A bench with an ångström ruler, the molecule, its dipole and an infrared beam.
        var bench = box(4.6, 0.24, 1.3, dark);
        bench.position.set(RX, 0.12, 0);
        var postA = cyl(0.07, 1.1, wood, 10), postB = cyl(0.07, 1.1, wood, 10);
        postA.position.set(RX - 2.05, 0.79, 0.3);
        postB.position.set(RX + 2.05, 0.79, 0.3);
        g.add(bench, postA, postB);
        rulerG = new THREE.Group();
        var strip = box(4.2, 0.05, 0.2, PW.mat(C.slate, { rough: 0.8, emissive: 0.2 }));
        strip.position.set(RX, 1.36, 0.3);
        rulerG.add(strip);
        var rt = [];
        for (i = -3; i <= 3; i++) {             // a tick every 0.5 Å, a longer one at each whole ångström
          var xr = RX + i * 0.5 * SC, tall = i % 2 === 0 ? 0.2 : 0.11;
          rt.push(xr, 1.39, 0.41, xr, 1.39 + tall, 0.41);
          if (i % 2 === 0) tag(rulerG, i === 2 ? '1 Å' : i === -2 ? '−1 Å' : '0', xr, 1.78, 0.41, 0.19, MUTED);
        }
        rulerG.add(segments(rt, C.paper, 0.9));
        g.add(rulerG);
        rootR = new THREE.Group();
        rootR.position.set(RX, RY, 0);
        rockR = new THREE.Group();
        molR = new THREE.Group();
        rootR.add(rockR);
        rockR.add(molR);
        g.add(rootR);
        centreR = new THREE.Mesh(ball, mats.O);
        molR.add(centreR);
        for (i = 0; i < 6; i++) {
          atomR.push(new THREE.Mesh(ball, mats.H));
          bondR.push(bondMesh(0.07, 0, stick));
          molR.add(atomR[i], bondR[i]);
          if (i < 2) { dblR.push(pair(stick)); molR.add(dblR[i]); }
        }
        for (i = 0; i < 7; i++) { arrR.push(PW.arrow(C.mint)); molR.add(arrR[i]); }
        dipR3 = PW.arrow(C.amber);
        molR.add(dipR3);
        dipR = PW.arrow(C.amber);
        rootR.add(dipR);
        dipLabR = PW.label('dipole', { h: 0.22, color: css(C.amber) });
        dipLabR.position.set(DIPX, 1.15, 0);
        rootR.add(dipLabR);
        beam = liveLine(NBEAM, C.coral, 0.95);
        rootR.add(beam);
        beamIn = PW.label('infrared light in', { h: 0.19, color: css(C.coral) });
        beamIn.position.set(BEAM_X0 + 0.75, BEAM_Y - 0.42, -0.25);
        beamOut = PW.label('absorbed', { h: 0.19, color: css(C.coral) });
        beamOut.position.set(BEAM_X1 - 0.6, BEAM_Y - 0.42, -0.25);
        rootR.add(beamIn, beamOut);
        titleR = tag(g, 'bend · 1595 cm⁻¹', RX + 0.2, 6.55, 0, 0.28);
        subR = tag(g, 'the dipole changes: it absorbs infrared', RX + 0.2, 6.13, 0, 0.19, css(C.amber));
        countR = tag(g, '3N − 6 = 3 modes', RX, 0.6, 0.7, 0.2, MUTED);
        tag(g, 'green arrows: where each atom is heading', RX, 0.3, 0.7, 0.16, css(C.mint));

        // A settled shape for the still frame; a visit or Restart starts from a scrambled one.
        var p0 = defaults(controls);
        reset(p0);
        for (i = 0; i < 500; i++) iterate();
        drawLeft(-1, 0);
        drawRight(p0, 0);
        // Voyage: the two central atoms and the fill of the repulsion gauge travel on.
        this.anchors = { atomL: centreL, atomR: centreR, gauge: gaugeFill };
        this.voyageStands = [base, column, dish, ringLine, bench, postA, postB];
      },
      reset: reset,
      update: function (dt, p, t) {
        if (!(dt > 0) || !molL) return;
        var key = MOLS[p.mol] ? p.mol : 'H2O', lone = clamp(num(p.lone, LONE_FIT), 0.2, 4), i;
        if (key !== st.key) setMol(key, lone);
        if ((p.scramble | 0) !== st.clicks) { st.clicks = p.scramble | 0; st.scrambled = true; scramble(); }
        if (lone !== st.lone) setWeights(lone);
        st.acc += dt * ITER_RATE;
        for (i = 0; i < 6 && st.acc >= 1; i++) { st.acc -= 1; iterate(); }
        // The reference copy follows the slider without noise, so the gauge always has the right zero.
        for (i = 0; i < 4; i++) relax(dRef, mvRef, st.n, 0);
        st.Eref = energy(dRef, st.n);
        drawLeft(dt, num(t, 0));
        drawRight(p, dt);
      },
      readoutCore: 3,
      readout: function (p) {
        var m = st.m || MOLS.H2O, info = modeInfo(m, p.mode);
        var settled = st.res < 3e-3 && st.iter > 30;
        var model = fmt(st.a0, 1) + '°' + (m.grp.length > 1 ? ' and ' + fmt(st.a1, 1) + '°' : '');
        var meas = m.ang[0] + '°' + (m.ang.length > 1 ? ' and ' + m.ang[1] + '°' : '');
        var dip;
        if (m.dip) dip = 'model ' + fmt(m.bondD * st.sum, 2) + ' D, measured ' + fmt(m.dip, 2) + ' D';
        else dip = st.sum < 0.02 ? 'zero: the bond dipoles cancel (measured 0 D)' : 'not zero yet: the shape is still settling';
        var light = info.wn > 0
          ? info.wn + ' cm⁻¹ = ' + fmt(1e4 / info.wn, info.wn > 1000 ? 2 : 1) + ' µm = ' + fmt(info.wn * EV_PER_WN, 3) + ' eV'
          : 'not listed here';
        return [
          ['Shape', m.shape + (settled ? '' : ' (still settling)')],
          ['Bond angle, model against measured', model + ' against ' + meas],
          [info.name.charAt(0).toUpperCase() + info.name.slice(1) + (info.active ? ': absorbs infrared' : ': silent in infrared'), light],
          ['Lone pairs on the central atom', m.nl + (m.nl ? ', each pushing ' + fmt(st.lone, 2) + ' times a bond' : '')],
          ['Dipole moment', dip]
        ];
      },
      // The graph's numbers: the 288 K Planck curve on its grid, with a row added (or flagged) at each infrared-active fundamental.
      data: function () {
        var m = st.m || MOLS.H2O, lines = m.lines || [], rows = [], i, j, x;
        var xp = HCK * WN_PEAK / T_EARTH, top = xp * xp * xp / (Math.exp(xp) - 1);
        for (i = 0; i < PL_N; i++) rows.push([plX[i], plY[i], 0]);
        for (j = 0; j < lines.length; j++) {
          i = Math.round(lines[j] * (PL_N - 1) / 4000);
          if (i >= 0 && i < PL_N && plX[i] === lines[j]) { rows[i][2] = 1; continue; }
          x = HCK * lines[j] / T_EARTH;
          rows.push([lines[j], x * x * x / (Math.exp(x) - 1) / top, 1]);
        }
        rows.sort(function (a, b) { return a[0] - b[0]; });
        return { title: 'Thermal emission at 288 K and the infrared lines of ' + m.f,
          cols: ['wavenumber (cm⁻¹)', 'Planck curve per unit wavenumber (peak = 1)', 'infrared-active fundamental here (1 or 0)'], rows: rows };
      },
      panel: {
        title: 'Infrared absorption lines',
        draw: function (ctx, w, h, p) {
          var m = MOLS[p.mol] || MOLS.H2O, info = modeInfo(m, p.mode), i;
          var opt = { xmin: 0, xmax: 4000, ymin: 0, ymax: 1.25, xLabel: 'wavenumber (cm⁻¹)', yLabel: 'relative', xTicks: 4, yTicks: 5 };
          var ax = PW.axes(ctx, w, h, opt), f = frame(ax, opt), y0 = ax.Y(0);
          // Faint behind: what a 288 K body radiates, per unit wavenumber.
          clipTo(ctx, f);
          ctx.fillStyle = rgba(C.steel, 0.2);
          ctx.beginPath();
          ctx.moveTo(ax.X(0), y0);
          for (i = 0; i < PL_N; i++) ctx.lineTo(ax.X(plX[i]), ax.Y(plY[i]));
          ctx.lineTo(ax.X(4000), y0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          PW.plotLine(ctx, ax, plX, plY, rgba(C.steel, 0.7), 1);
          note(ctx, 'peak ' + Math.round(WN_PEAK), ax.X(WN_PEAK) - 4, ax.Y(1.1), MUTED, 'center');
          // Sticks: the infrared-active fundamentals. Heights are not to scale.
          var lines = m.lines, lastX = -100, level = 0, hit = false;
          for (i = 0; i < lines.length; i++) {
            var x = ax.X(lines[i]), cur = lines[i] === info.wn && info.active;
            if (cur) hit = true;
            level = x - lastX < 30 ? (level + 1) % 3 : 0;
            lastX = x;
            stroke(ctx, x, y0, x, ax.Y(cur ? 0.62 : 0.5), css(cur ? C.amber : C.sky), cur ? 3.5 : 2);
            note(ctx, String(lines[i]), x, ax.Y(cur ? 0.62 : 0.5) - 8 - level * 11, css(cur ? C.amber : C.sky), 'center');
          }
          if (!hit && info.wn > 0) {            // the chosen mode is silent: mark where it would be
            var xs = ax.X(info.wn);
            stroke(ctx, xs, y0, xs, ax.Y(0.62), MUTED, 1.5, [3, 3]);
            note(ctx, info.wn + ', silent', xs, ax.Y(0.62) - 8, MUTED, 'center');
          }
          note(ctx, 'Earth at 288 K radiates', f.r - 6, f.t + 9, css(C.steel), 'right');
          note(ctx, lines.length ? m.f + ' absorbs (heights not to scale)' : m.f + ': lines not listed here', f.r - 6, f.t + 22, css(C.sky), 'right');
          note(ctx, hit ? 'the mode shown now' : 'the mode shown now is silent', f.r - 6, f.t + 35, hit ? css(C.amber) : MUTED, 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`E = \sum_{i<j} \frac{w_i\,w_j}{|\mathbf r_i - \mathbf r_j|^{6}}, \qquad |\mathbf r_i| = 1`,
            note: 'The model run here: each electron domain is a point on a sphere and repels the others. Bonds have weight 1, lone pairs a larger weight.' },
          { tex: String.raw`1 + \lambda\cos\theta = 0 \quad\Longrightarrow\quad \cos\theta_{sp^3} = -\tfrac13,\;\; \theta = 109.47^\circ`,
            note: 'Two equivalent hybrids with λ parts p to one part s must be orthogonal. That fixes the angle between them.' },
          { tex: String.raw`N_{\mathrm{vib}} = 3N - 6 \quad (3N - 5 \text{ if linear})`,
            note: 'N atoms have 3N ways to move. Three shift the whole molecule and three turn it (two for a straight one). The rest are vibrations.' },
          { tex: String.raw`\tilde\nu = \frac{1}{2\pi c}\sqrt{\frac{k}{\mu}}, \qquad E_v = hc\,\tilde\nu\left(v + \tfrac12\right)`,
            note: 'Each vibration is a harmonic oscillator: a stiff bond and light atoms give a high wavenumber.' },
          { tex: String.raw`\langle v{+}1|\,\hat{\boldsymbol\mu}\,|v\rangle \approx \left(\frac{\partial \boldsymbol\mu}{\partial Q}\right)_{\!0}\langle v{+}1|\,Q\,|v\rangle \neq 0 \;\Longleftrightarrow\; \left(\frac{\partial \boldsymbol\mu}{\partial Q}\right)_{\!0} \neq 0`,
            note: 'The infrared selection rule: light is absorbed only if the motion Q changes the dipole moment μ.' },
          { tex: String.raw`B_{\tilde\nu}(T) = \frac{2hc^2\,\tilde\nu^{3}}{e^{hc\tilde\nu/k_BT} - 1}, \qquad \tilde\nu_{\max} = 2.821\,\frac{k_BT}{hc} = 565\ \mathrm{cm^{-1}} \text{ at } 288\ \mathrm{K}`,
            note: 'The Planck curve per unit wavenumber, and where it peaks for the Earth\'s surface.' }
        ],
        derive: [
          String.raw`Electrons in a molecule come in pairs: bonding pairs between two nuclei and lone pairs on one atom. Two pairs cannot sit in the same place (the Pauli principle), and they repel by Coulomb's law. So the pairs around an atom keep as far apart as they can. This is the electron-pair repulsion model (VSEPR).`,
          String.raw`Put \( n \) points on a sphere and lower \( E = \sum w_i w_j / r_{ij}^{6} \) step by step. The result is a line for \( n = 2 \), a triangle (120°) for 3, a tetrahedron (109.47°) for 4, a trigonal bipyramid (90° and 120°) for 5 and an octahedron (90°) for 6. A double bond counts as one domain, so \( \mathrm{CO_2} \) has two.`,
          String.raw`A lone pair is held by one nucleus only. It is fatter and sits closer to the atom, so it pushes harder: give it a weight \( w > 1 \). The bonds then close up. With \( w = 1.45 \) the model gives 106.8° for \( \mathrm{NH_3} \) and 104.5° for \( \mathrm{H_2O} \); the measured angles are 106.7° and 104.5°. The weight is fitted, not derived.`,
          String.raw`Quantum mechanics gives the same tetrahedron. Mix one \( s \) and three \( p \) orbitals into four equal hybrids \( h_i = \tfrac12\left(s + \sqrt3\,p_i\right) \), with \( p_i \) pointing along the unit vector \( \mathbf u_i \). Then \( \langle h_i | h_j\rangle = \tfrac14\left(1 + 3\,\mathbf u_i\!\cdot\!\mathbf u_j\right) \). Orthogonal hybrids need \( \cos\theta = -\tfrac13 \).`,
          String.raw`The model has limits. It gives 104° to 107° for every hydride with lone pairs, yet \( \mathrm{H_2S} \) is 92°: heavier atoms use almost pure \( p \) orbitals. It also says nothing about bond lengths or about transition metals.`,
          String.raw`Now let the atoms move. Near equilibrium the energy is quadratic in the displacements, so the motion splits into independent normal modes. For a bond between masses \( m_1, m_2 \) with stiffness \( k \), \( \omega = \sqrt{k/\mu} \) with \( \mu = m_1 m_2/(m_1 + m_2) \). In the symmetric stretch of \( \mathrm{CO_2} \) the carbon stands still, so \( \omega = \sqrt{(k + k')/m_O} \), where \( k' \) couples the two bonds.`,
          String.raw`Light drives a vibration through the oscillating dipole \( \boldsymbol\mu(Q) \approx \boldsymbol\mu_0 + (\partial\boldsymbol\mu/\partial Q)\,Q \). If the derivative is zero the light has nothing to grip. In the symmetric stretch of \( \mathrm{CO_2} \) the two bond dipoles grow together and still cancel: no absorption. The stretch does change how easily the molecule is polarised, so it shows up in Raman scattering, at 1388 cm⁻¹. In a molecule with a centre of symmetry no mode is seen in both.`,
          String.raw`The Earth's surface at 288 K radiates mostly between 200 and 1200 cm⁻¹. \( \mathrm{N_2} \) and \( \mathrm{O_2} \) have one stretch each, and it leaves their dipole at zero, so most of the air is transparent. The bend of \( \mathrm{CO_2} \) at 667 cm⁻¹ sits beside the peak and takes its share. That is the greenhouse effect. On the right the patterns come from a force field fitted to the measured wavenumbers; the swing is drawn several times too large and the motion is slowed about \( 4.5\times10^{13} \) times.`
        ],
        tryIt: [
          'Choose CH₄ and press Scramble the shape. Expected: within about two seconds the four bonds settle at 109.5° from each other, the repulsion gauge drops to ×1 and the dipole arrow shrinks to nothing.',
          'Choose H₂O and slide the lone-pair push from 1.00 to 1.50. Expected: the H–O–H angle closes from 109.5° to 104.1°. At 1.45 it reads 104.5°, the measured angle, and the model dipole reads 1.85 D.',
          'Choose CO₂ and the symmetric stretch, then switch to the bend. Expected: in the stretch both oxygens move, the carbon stands still, no dipole arrow appears and the beam passes through. In the bend the arrow swings up and down, the beam is absorbed, and the graph marks 667 cm⁻¹ next to the peak of the 288 K curve at 565 cm⁻¹.',
          'Choose H₂O and try all three vibrations, then choose SF₆. Expected: in water all three absorb. In the bend and the symmetric stretch the dipole arrow grows and shrinks; in the asymmetric stretch it rocks from side to side. In SF₆ six domains settle at 90°, an octahedron.'
        ],
        facts: [
          'The tetrahedral angle is arccos(−1/3) = 109.47°. Methane, diamond and silicon are all built on it.',
          'The bond angle of water is 104.5°. Its dipole moment is 1.85 D; ammonia has 1.47 D and CO₂ has none.',
          'The bending band of CO₂ at 667 cm⁻¹ (15 µm) sits near the peak of the Earth\'s thermal emission. A real CO₂ molecule vibrates there 2 × 10¹³ times a second.',
          'Model values here: the repulsion power 6, the lone-pair weight 1.45 and the force constants of the vibrating molecules are fitted. Each bond dipole is weighted by the gap in Pauling electronegativity, and the arrow points from the negative end to the positive end. Bond lengths on the left and the wavelength of the beam are not to scale.'
        ],
        refs: [
          'Atkins and de Paula, Physical Chemistry',
          'Gillespie and Hargittai, The VSEPR Model of Molecular Geometry',
          'Wilson, Decius and Cross, Molecular Vibrations'
        ],
        hood: {
          model: String.raw`Left: 2 to 6 electron domains are points on a unit sphere with energy \( E = \sum_{i<j} w_iw_j/r_{ij}^{6} \). A bond has \( w = 1 \); a lone pair has the slider's weight, 1.45 by default, fitted to NH₃ and H₂O for this power. Right, for CO₂ and H₂O: a harmonic valence force field \( V = \tfrac12k_r(\Delta r_1^2 + \Delta r_2^2) + k_{rr}\,\Delta r_1\Delta r_2 + \tfrac12k_\varphi(r\,\Delta\varphi)^2 \), with \( (k_r, k_{rr}, k_\varphi) = (1618,\ 198.2,\ 57.23) \) N/m for CO₂ and \( (767.2,\ -9.405,\ 70.31) \) for H₂O, fitted so that the three harmonic frequencies equal the measured fundamentals. The other molecules show one drawn breathing motion.`,
          method: String.raw`Shape: projected gradient descent with momentum (step 0.15, momentum 0.9, each move capped at 0.15 rad), with each point's step divided by the summed curvature of its pair terms; 100 iterations per second of screen time, at most 6 per frame. Scramble places the points at random; noise of 0.05 rad per iteration, decaying with an e-folding of 40 iterations, shakes the shape off saddle points. "Settled" means the largest scaled force is under 0.003 after at least 30 iterations. Vibrations: the 6 × 6 mass-weighted Hessian is diagonalised by Jacobi rotations once at load, and the three non-zero modes are replayed as sines.`,
          observables: String.raw`Bond angle: the mean of the model's angles over each group of equivalent pairs, beside measured values from a table. Dipole: \( |\sum \) bond directions\( | \) times a bond dipole fitted so that the measured angle returns the measured moment; "zero" means the sum is under 0.02. The repulsion gauge is \( E \) over the energy of a noiseless copy relaxed alongside. A mode "absorbs" if fixed charges on the atoms give a dipole change along its pattern; the breathing mode of NH₃ is flagged by hand. Wavenumbers shown are measured fundamentals. The graph is the Planck curve per unit wavenumber at 288 K, peak at 565 cm⁻¹, with sticks of arbitrary height.`,
          units: String.raw`Left: every bond is drawn 1.25 m long. Right: 1.3 m per ångström for CO₂ and H₂O, and the atom that moves most swings 0.3 m, several times too far (real swings are 0.05 to 0.1 Å). A mode of wavenumber \( \tilde\nu \) is played at \( \tilde\nu/1500 \) Hz, so every vibration is slowed \( 4.5\times10^{13} \) times: the bend of CO₂ runs at 0.44 Hz against \( 2.0\times10^{13} \) Hz. The beam is a sine moving at 1 m/s with a wavelength of \( 1500/\tilde\nu \) m, not to scale with the molecule. A typed lone-pair weight may run from 0.2 to 4.`,
          limits: String.raw`Points on a sphere are a fit, not quantum mechanics: the power 6 and the weight 1.45 are chosen, bond lengths and the size of multiple bonds are ignored, and the picture fails for H₂S (92°), for the bent dihalides of the heavy alkaline earths and for transition metals. The vibrations are harmonic: no overtones, no Fermi resonance, no rotation, hence no band shapes and no line strengths. Dipoles come from fixed point charges. The greenhouse statement is qualitative: no pressure broadening and no atmosphere.`,
          open: String.raw`The spectrum of CO₂ is settled; what doubling it does to the climate is less so: the likely range of equilibrium warming is 2.5 to 4 °C (IPCC, 2021), and most of the spread comes from clouds. In water vapour, the weak continuum absorption between the bands is measured, but whether it comes from the far wings of lines or from pairs of molecules is still debated. Where the pair model fails, shapes are now predicted by electronic-structure calculation, not by better rules.`,
          primary: [
            'Sidgwick and Powell, Proceedings of the Royal Society A 176, 153 (1940)',
            'Gillespie and Nyholm, Quarterly Reviews of the Chemical Society 11, 339 (1957)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 33. Forces between molecules ─────────────────────────
  (function () {
    // A Lennard-Jones fluid in two dimensions, in reduced units: σ = ε = m = k_B = 1, time in τ = σ√(m/ε).
    var N = 196, NXL = 14;
    var W = 9.2, H = 5.8, BX0 = -5.75, BY0 = 0.9;    // the box on screen, m; it stays this size and the atoms change size
    var ASPECT = W / H;
    var RC = 2.5, RC2 = RC * RC;                     // cut-off
    var UC = 4 * (Math.pow(RC, -12) - Math.pow(RC, -6));   // shift: U(r) − U(r_c), so the energy is continuous at the cut-off
    var DT = 0.005;                                  // time step, τ
    var STEP_RATE = 1200, STEP_MAX = 40;             // steps per second of screen time (6 τ per second); most per frame
    var TAU_T = 0.2;                                 // τ: time constant of the thermostat (Berendsen weak coupling: all velocities rescaled)
    var T_QUENCH = 0.15;
    var SQUEEZE = 2e-4;                              // largest fractional change of the box side per step
    var RN = 1.5, RN2 = RN * RN;                     // neighbours are counted within 1.5σ
    var PSI_CUT = 0.7;                               // a crystal atom has 6 neighbours and |ψ₆| above this
    var RMIN = Math.pow(2, 1 / 6);
    var GR_MAX = 5, GR_N = 100, GR_DR = GR_MAX / GR_N;
    // Model thresholds for the phase word. They follow the literature on this two-dimensional fluid (Smit and Frenkel,
    // J. Chem. Phys. 94, 5663 (1991): critical point near T* = 0.46 with this cut-off and near 0.52 without; the
    // triple point lies near T* = 0.4). They are not measured here, and with 196 atoms they are only a guide.
    var T_CRIT = 0.5, T_TRIPLE = 0.4;
    var THX = 4.3, THY0 = 1.0, THK = 1.15;           // thermometer: x, height of T = 0, metres per unit of T*
    var NGX = 5.4, NGK = 0.38;                       // neighbour gauge: x, metres per neighbour
    var IDEAL_NB = (N - 1) * Math.PI * RN2;          // ÷ area: mean neighbours within 1.5σ of points dropped at random (the ideal gas of island 8)
    var DX0 = 3.95, DX1 = 5.85, DY0 = 4.2, DY1 = 6.45;   // the pair-potential diagram
    var DR0 = 0.85, DR1 = 2.7, DU0 = -1.3, DU1 = 1.6;

    // Lennard-Jones parameters: ε/k_B in kelvin and σ in ångström. These are fitted model parameters, and tables
    // differ by a few percent. Noble gases as in Kittel, Introduction to Solid State Physics (table of inert-gas
    // crystals); methane as one site, as in the TraPPE united-atom force field.
    var GASES = {
      Ar:  { name: 'argon',   eps: 120, sig: 3.40 },
      Ne:  { name: 'neon',    eps: 36,  sig: 2.74 },
      Kr:  { name: 'krypton', eps: 163, sig: 3.65 },
      Xe:  { name: 'xenon',   eps: 232, sig: 3.98 },
      CH4: { name: 'methane', eps: 148, sig: 3.73 }
    };
    var R_GAS = 8.314462e-3;                         // kJ/(mol·K)

    var x = new Float64Array(N), y = new Float64Array(N), vx = new Float64Array(N), vy = new Float64Array(N);
    var fx = new Float64Array(N), fy = new Float64Array(N);
    var nb = new Int32Array(N), p6r = new Float64Array(N), p6i = new Float64Array(N);
    var cnt = new Float64Array(GR_N), gS = new Float32Array(GR_N), gX = new Float32Array(GR_N);
    var S = { Lx: 1, Ly: 1, pe: 0, vir: 0, ke: 0 };
    var st = {
      Tslide: 0.7, quench: false, clicks: 0, Tk: 0.7, P: 0, pe: 0, nbar: 0, xtal: 0, E0: 0, hasRef: false, drift: 0,
      moving: false, ymax: 4, b2T: -1, b2: 0, gas: '', phase: '', tick: 0,
      age: 0, solidT: 0         // seconds of run since the last reset, and how many of its seconds 5 to 15 read "solid" (the challenge)
    };
    var mesh, tFill, tMark, tLabel, nNeedle, topLabel, barMesh, barL, barR, barLabel, gMark, gLabel;
    var cols = [];
    var uX = new Float32Array(120), uY = new Float32Array(120);
    // Tools on the card: the same cut and shifted pair energy as the scene, built once (it depends on no control).
    var hillCurve = [], hillOut = { curve: hillCurve, ball: RMIN, level: 0, range: [-1.25, 1.5], note: '' }, heatOut = { t: 0, share: 0, note: '' };
    (function () {
      for (var i = 0; i < 100; i++) {
        var r = 0.9 + (RC - 0.9) * i / 99, i6 = Math.pow(r, -6);
        hillCurve.push([r, 4 * i6 * (i6 - 1) - UC]);
      }
      hillCurve.push([3.0, 0]);                      // zero beyond the cut-off
    })();

    var controls = [
      { key: 'T', label: 'Temperature T*', plain: 'Heat', lvl: 1, min: 0.1, max: 2, hardMin: 0.02, hardMax: 5, step: 0.01, value: 0.7, unit: 'ε/k' },
      { key: 'rho', label: 'Density ρ*', plain: 'Squeeze', lvl: 1, min: 0.05, max: 0.85, hardMin: 0.02, hardMax: 0.9, step: 0.01, value: 0.4, unit: '1/σ²' },
      { key: 'thermo', label: 'Thermostat on', lvl: 2, type: 'toggle', value: true },
      { key: 'quench', label: 'Quench to T* = 0.15', plain: 'Flash-freeze', lvl: 1, type: 'button' },
      { key: 'gas', label: 'Read the units as', plain: 'Show the numbers for', lvl: 3, type: 'select', value: 'Ar', options: [
        { value: 'Ar', label: 'Argon' }, { value: 'Ne', label: 'Neon' }, { value: 'Kr', label: 'Krypton' },
        { value: 'Xe', label: 'Xenon' }, { value: 'CH4', label: 'Methane' }
      ] },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];

    // Forces, potential energy and virial Σ r·f from all pairs inside the cut-off, with periodic images.
    // A plain loop over the 19 110 pairs takes about 26 µs, so 20 steps a frame cost about half a millisecond.
    // With order = true it also counts neighbours within 1.5σ and sums e^(6iθ) over them for each atom.
    function forces(order) {
      var Lx = S.Lx, Ly = S.Ly, hx = Lx / 2, hy = Ly / 2, pe = 0, vir = 0, i, j;
      for (i = 0; i < N; i++) { fx[i] = 0; fy[i] = 0; }
      if (order) for (i = 0; i < N; i++) { nb[i] = 0; p6r[i] = 0; p6i[i] = 0; }
      for (i = 0; i < N - 1; i++) {
        var xi = x[i], yi = y[i], fxi = 0, fyi = 0;
        for (j = i + 1; j < N; j++) {
          var dx = xi - x[j];
          if (dx > hx) dx -= Lx; else if (dx < -hx) dx += Lx;
          if (dx > RC || dx < -RC) continue;
          var dy = yi - y[j];
          if (dy > hy) dy -= Ly; else if (dy < -hy) dy += Ly;
          var r2 = dx * dx + dy * dy;
          if (r2 >= RC2) continue;
          if (r2 < 0.49) r2 = 0.49;               // guard: the wall at 0.7σ is 255ε high and is never reached in normal use
          var i2 = 1 / r2, i6 = i2 * i2 * i2;
          var ff = 24 * i6 * (2 * i6 - 1) * i2;   // force ÷ distance
          pe += 4 * i6 * (i6 - 1) - UC;
          vir += ff * r2;
          fxi += ff * dx; fyi += ff * dy;
          fx[j] -= ff * dx; fy[j] -= ff * dy;
          if (order && r2 < RN2) {
            nb[i]++; nb[j]++;
            var c2 = (dx * dx - dy * dy) * i2, s2 = 2 * dx * dy * i2;                    // cos 2θ, sin 2θ of the bond
            var c6 = c2 * (c2 * c2 - 3 * s2 * s2), s6 = s2 * (3 * c2 * c2 - s2 * s2);     // cos 6θ, sin 6θ
            p6r[i] += c6; p6i[i] += s6; p6r[j] += c6; p6i[j] += s6;
          }
        }
        fx[i] += fxi; fy[i] += fyi;
      }
      S.pe = pe; S.vir = vir;
    }
    function kinetic() {
      var k = 0;
      for (var i = 0; i < N; i++) k += vx[i] * vx[i] + vy[i] * vy[i];
      S.ke = 0.5 * k;
      return S.ke;
    }
    // Kinetic temperature: 2N − 2 degrees of freedom, because the centre of mass is at rest.
    function temperature() { return 2 * kinetic() / (2 * N - 2); }
    // Velocity Verlet: half kick, drift, new forces, half kick. Time-reversible and symplectic.
    function step(order) {
      var i, h = 0.5 * DT, Lx = S.Lx, Ly = S.Ly;
      for (i = 0; i < N; i++) {
        vx[i] += h * fx[i]; vy[i] += h * fy[i];
        var xn = x[i] + DT * vx[i], yn = y[i] + DT * vy[i];
        if (xn >= Lx) xn -= Lx; else if (xn < 0) xn += Lx;
        if (yn >= Ly) yn -= Ly; else if (yn < 0) yn += Ly;
        x[i] = xn; y[i] = yn;
      }
      forces(order);
      for (i = 0; i < N; i++) { vx[i] += h * fx[i]; vy[i] += h * fy[i]; }
    }
    function rescale(k) { for (var i = 0; i < N; i++) { vx[i] *= k; vy[i] *= k; } }
    function thermostat(T0) {
      var T = temperature();
      if (!(T > 1e-9)) return;
      rescale(Math.sqrt(clamp(1 + (DT / TAU_T) * (T0 / T - 1), 0.5, 2)));
    }
    function boxFor(rho) { return Math.sqrt(N / rho * ASPECT); }
    function init(T, rho) {
      S.Lx = boxFor(rho); S.Ly = S.Lx / ASPECT;
      var ax = S.Lx / NXL, ay = S.Ly / NXL, i, sx = 0, sy = 0;
      for (i = 0; i < N; i++) {
        var c = i % NXL, r = (i / NXL) | 0;
        x[i] = (c + 0.25 + (r % 2) * 0.5 + 0.1 * (Math.random() - 0.5)) * ax;     // rows shifted by half a step
        y[i] = (r + 0.5 + 0.1 * (Math.random() - 0.5)) * ay;
        vx[i] = gauss(); vy[i] = gauss();
        sx += vx[i]; sy += vy[i];
      }
      for (i = 0; i < N; i++) { vx[i] -= sx / N; vy[i] -= sy / N; }
      rescale(Math.sqrt(T / (temperature() || 1)));
      forces(true);
    }
    function orderStats() {
      var s = 0, c = 0;
      for (var i = 0; i < N; i++) {
        s += nb[i];
        if (nb[i] === 6 && p6r[i] * p6r[i] + p6i[i] * p6i[i] > 36 * PSI_CUT * PSI_CUT) c++;
      }
      orderStats.nbar = s / N; orderStats.xtal = c / N;
    }
    // g(r): share of pairs at distance r over the share expected with no structure, ρ·2πr·dr per atom.
    function sampleG(w) {
      var Lx = S.Lx, Ly = S.Ly, hx = Lx / 2, hy = Ly / 2, i, j, b, top = GR_MAX * GR_MAX;
      for (b = 0; b < GR_N; b++) cnt[b] = 0;
      for (i = 0; i < N - 1; i++) {
        var xi = x[i], yi = y[i];
        for (j = i + 1; j < N; j++) {
          var dx = xi - x[j];
          if (dx > hx) dx -= Lx; else if (dx < -hx) dx += Lx;
          if (dx > GR_MAX || dx < -GR_MAX) continue;
          var dy = yi - y[j];
          if (dy > hy) dy -= Ly; else if (dy < -hy) dy += Ly;
          var r2 = dx * dx + dy * dy;
          if (r2 < top) cnt[(Math.sqrt(r2) / GR_DR) | 0]++;
        }
      }
      var k = 2 / (N * (N / (Lx * Ly)) * TAU * GR_DR);
      for (b = 0; b < GR_N; b++) gS[b] += (cnt[b] * k / ((b + 0.5) * GR_DR) - gS[b]) * w;
    }
    // Second virial coefficient in two dimensions for this cut and shifted potential: B₂ = −π ∫ (e^(−U/T) − 1) r dr.
    function B2(T) {
      if (T === st.b2T) return st.b2;
      var s = 0, n = 1500, dr = RC / n;
      for (var i = 0; i < n; i++) {
        var r = (i + 0.5) * dr, i6 = Math.pow(r, -6);
        s += (Math.exp(-(4 * i6 * (i6 - 1) - UC) / T) - 1) * r * dr;
      }
      st.b2T = T; st.b2 = -Math.PI * s;
      return st.b2;
    }
    function phaseWord() {
      if (st.xtal > 0.45) return 'solid';
      if (st.nbar < 1.5) return 'gas';
      if (st.Tk > T_CRIT) return 'dense fluid';
      return st.Tk > T_TRIPLE ? 'liquid and vapour' : 'crystals and vapour';
    }
    function gasOf(p) { return GASES[p.gas] || GASES.Ar; }

    function draw(p) {
      var s = W / S.Lx, arr = mesh.instanceMatrix.array, ca = mesh.instanceColor.array, i, o, c;
      for (i = 0; i < N; i++) {
        o = i * 16;
        arr[o] = s; arr[o + 5] = s; arr[o + 10] = s;
        arr[o + 12] = BX0 + x[i] * s; arr[o + 13] = BY0 + y[i] * s;
        var k = nb[i];
        if (k >= 6) k = (k === 6 && p6r[i] * p6r[i] + p6i[i] * p6i[i] > 36 * PSI_CUT * PSI_CUT) ? 6 : 5;
        c = cols[k];
        ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b;
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      var T0 = st.quench ? T_QUENCH : st.Tslide;
      var th = clamp(st.Tk, 0.02, 2.2) * THK;
      tFill.scale.y = th;
      tFill.position.y = THY0 + th / 2;
      tMark.position.y = THY0 + clamp(T0, 0, 2.2) * THK;
      tMark.visible = !!p.thermo;
      if ((st.tick++ & 7) === 0) setText(tLabel, 'T* = ' + fmt(st.Tk, 2));       // the number is redrawn a few times a second, not every frame
      nNeedle.position.y = THY0 + clamp(st.nbar, 0, 6.3) * NGK;
      // The old model's ghost: what atoms that never attract (and have no size) would read on this gauge at the present density.
      var gOn = !!p.ghost;
      gMark.visible = gOn; gLabel.visible = gOn;
      if (gOn) {
        var nId = IDEAL_NB / (S.Lx * S.Ly);
        gMark.position.y = THY0 + clamp(nId, 0, 6.3) * NGK;
        setText(gLabel, 'ideal gas ' + fmt(nId, 1));
      }
      var len = 5 * s;
      barMesh.scale.x = len;
      barMesh.position.x = BX0 + W - len / 2;
      barL.position.x = BX0 + W - len;
      var gas = gasOf(p);
      if (gas.name !== st.gas) { st.gas = gas.name; setText(barLabel, '5σ = ' + fmt(0.5 * gas.sig, 2) + ' nm for ' + gas.name); }
      barLabel.position.x = BX0 + W - Math.max(len / 2, 1.2);
      var word = 'ρ* = ' + fmt(N / (S.Lx * S.Ly), 2) + ' · ' + phaseWord();
      if (word !== st.phase) { st.phase = word; setText(topLabel, word); }
    }

    function reset(p) {
      if (!mesh) return;
      var T = clamp(num(p.T, 0.7), 0.02, 5), rho = clamp(num(p.rho, 0.4), 0.02, 0.9), i;
      st.Tslide = T; st.quench = false; st.clicks = p.quench | 0;
      init(T, rho);
      for (i = 0; i < 400; i++) { step(i === 399); thermostat(T); }      // lose the starting lattice
      orderStats();
      st.Tk = temperature(); st.pe = S.pe / N; st.nbar = orderStats.nbar; st.xtal = orderStats.xtal;
      st.P = (S.ke + 0.5 * S.vir) / (S.Lx * S.Ly);
      st.hasRef = false; st.drift = 0; st.moving = false; st.phase = ''; st.gas = ''; st.tick = 0; st.age = 0; st.solidT = 0;
      for (i = 0; i < GR_N; i++) gS[i] = 0;
      sampleG(1);
      draw(p);
    }

    var dataRows = [];
    PW.addStation({
      n: 33,
      title: 'Forces between molecules',
      tagline: 'Why matter sticks together',
      hook: 'Why do atoms stick together when it gets cold?',
      quest: [
        { ask: 'Freeze and squeeze the box until most atoms are amber.',
          done: function () { return st.xtal > 0.5; },
          win: 'Slow atoms cannot escape the pull of their neighbours. They pack six around each one: a solid.' },
        { ask: 'Now turn the heat up, and ease the squeeze, until no amber is left.',
          done: function () { return st.xtal < 0.03 && st.Tk > 0.45; },
          win: 'Hot atoms move too fast to stay stuck. The solid melts, and then the drops boil away.' }
      ],
      bet: {
        options: ['Pull wins once they slow', 'Cold makes them sticky', 'The cold squeezes them'],
        right: 0,
        miss: 'Many think cold adds stickiness or squeezes atoms. The weak pull is there at every heat; slow atoms just cannot break free of it.',
        after: 1
      },
      notYet: 'These atoms all pull alike; nothing here says why oily things avoid water and gather together.',
      notYetAt: 39,
      // No prediction: nothing here scales cleanly. At the default set-up the pressure reads 0.172 against 0.281 for
      // the ideal gas, and every reading of 196 atoms wanders from run to run.
      tasks: [
        // Challenge: the hottest box the island's own phase word calls solid (more than 45 % crystal atoms), at the
        // thermostat's target. Near the edge the word flickers between "solid" and "dense fluid" within one run, so one
        // reading at a fixed moment is a draw (at ρ* 0.85 and T* 0.85: 5 of 5, then 3 of 6, then 8 of 8 runs at 10 s).
        // A run is therefore judged on its seconds 5 to 15: it counts if the word was "solid" for 7 s or more of them.
        // Squeezing raises the melting temperature steeply, so both sliders are needed; the default box (0.70, 0.40)
        // is not solid at all. Sweep (the island's reset and update in steps of 1/60 s, this task's own value read at
        // 15.1 s; 8 runs a set-up at ρ* 0.85 for T* 0.76 to 0.98 every 0.02, 5 runs at 0.78, 0.80, 0.82, 0.84 for
        // T* 0.4 to 0.85): at 0.85 a run counted in 7, 8, 7, 5, 4, 3 of 8 at 0.76, 0.78, 0.80, 0.82, 0.84, 0.86 and
        // never from 0.88 up. Best: 0.86. At 0.84: 5 of 5 up to 0.70, 3 of 5 at 0.75, none at 0.80. At 0.82: up to
        // 0.50 (2 of 5 at 0.60). At 0.80: 0.40 only. Goal 0.75: above the 0.70 that Density alone gives from the
        // default box, and within reach at 0.84 as well as 0.85. One run in eight fails even well inside (0.76).
        { text: 'Hottest solid: Thermostat on, Density ρ* at most 0.85. A run counts if the box reads solid for 7 s or more between 5 s and 15 s. Reach T* = 0.75.',
          hint: 'Try one temperature at two densities. Which box keeps its crystal? Runs differ a little: near the edge a set-up may count one time and not the next.',
          at: { T: 0.7, rho: 0.85 },
          score: { unit: 'ε/k', better: 'high', best: 0.86, goal: 0.75,
            value: function (p) {
              if (st.age < 15 || !p.thermo || p.rho > 0.85 || st.solidT < 7) return null;
              return st.quench ? T_QUENCH : st.Tslide;
            },
            none: function (p) {
              if (!p.thermo) return 'The thermostat is off, so the temperature is not held: this run does not count.';
              if (p.rho > 0.85) return 'Density ρ* is above 0.85: this run does not count.';
              return st.age >= 15 && st.solidT < 7 ? 'Between 5 s and 15 s the box read solid for less than 7 s: this run does not count.' : null;
            } } }
      ],
      // Anchored at the default set-up, where the card's hill reads "Neighbours near 1.13σ" once the run has settled
      // (the first peak of g(r), bins of 0.05σ; 1.18σ in the first seconds) and r_min = 2^(1/6)σ = 1.12σ is marked on
      // the curve in the scene.
      why: { q: 'At T* = 0.70 and ρ* = 0.40 neighbours sit about 1.1σ apart, a little more than one atom size σ. Why that distance?',
        options: ['Energy is lowest there: push and pull just cancel', 'The atoms are hard balls that touch at that distance', 'The pull between two atoms is strongest at that distance'],
        answer: 0,
        because: [
          'Yes. Closer in the atoms repel, further out they attract. At 1.12σ the force is zero and the energy is at its lowest, −ε.',
          'There is no hard surface: the curve U(r) rises steeply but smoothly. σ is only where it crosses zero, and atoms can be pressed closer.',
          'Not quite: at the bottom of the well the force is zero. The pull is strongest a little further out, where the curve is steepest.'
        ] },
      // No Sweep: after 4 s mean neighbours, pressure and potential energy were still moving in 4 to 8 runs of 9, and
      // the temperature, the one row that had settled, is with the thermostat on only the slider's target read back.
      sweep: false,
      explore: { title: 'Gas, liquid, solid' },
      level: 'Upper-division',
      law: 'U = 4ε[(σ/r)¹² − (σ/r)⁶]',
      text: 'Each ball is an atom. Close up two atoms repel; a little further apart they attract. Cool the box and the atoms gather into drops, then lock into a crystal. Colour counts neighbours: blue is gas, green is liquid, amber is crystal. The graph shows how far apart neighbours sit.',
      controls: controls,
      ghost: {
        of: 8,
        text: 'The pale dashed mark counts the neighbours of atoms that never pull, as in Heat. Hot and thin, the mint needle sits near it. Cooled, real atoms gather into drops and crystals, and the needle climbs far above.'
      },
      tools: {
        // Hill: U(r) as the code runs it (cut at 2.5σ, shifted). Ball: the first peak of g(r), by the same rule as the
        // graph's crystal ticks (else r_min). Level: the well floor plus the mean kinetic energy per atom, k·T* in two dimensions.
        hill: function () {
          var i, peak = 0, ip = 0;
          for (i = 0; i < GR_N; i++) if (gS[i] > peak) { peak = gS[i]; ip = i; }
          var found = peak > 1.2 && ip * GR_DR > 0.9 && ip * GR_DR < 1.4;
          var floor = -1 - UC, T = Math.max(st.Tk, 0);
          hillOut.ball = found ? (ip + 0.5) * GR_DR : RMIN;
          hillOut.level = Math.min(floor + T, 1.5);
          hillOut.note = (found ? 'Neighbours near ' : 'No clear neighbours; well floor at ') + PW.fmt(hillOut.ball, 2) +
            'σ · motion ' + PW.fmt(T, 2) + ' ε';
          return hillOut;
        },
        // Heat: the Heat slider on its typed range, and the share of atoms with 0 or 1 neighbours within 1.5σ (blue, "gas").
        heat: function (p) {
          var T = clamp(num(p.T, 0.7), 0.02, 5), free = 0;
          for (var i = 0; i < N; i++) if (nb[i] <= 1) free++;
          heatOut.t = clamp((T - 0.1) / 1.9, 0, 1);
          heatOut.share = free / N;
          heatOut.note = 'T* = ' + PW.fmt(T, 2) + ' · ' + PW.fmt(100 * free / N, 0) + ' % of atoms are free';
          return heatOut;
        }
      },
      // Hands on the scene: a tap on the box of atoms flash-freezes them.
      handles: [ { key: 'quench', at: function () { return [BX0 + W / 2, BY0 + H / 2, 0]; } } ],
      build: function (g) {
        var i, z = 0.3;
        var dark = PW.mat(C.ink, { rough: 0.9 }), wood = PW.mat(C.slate, { rough: 0.75, emissive: 0.1 });
        var cx = BX0 + W / 2, cy = BY0 + H / 2;
        var back = box(W + 0.3, H + 0.3, 0.1, dark);
        back.position.set(cx, cy, -0.36);
        g.add(back);
        var edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, 0.5)),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.8 }));
        edge.position.set(cx, cy, 0);
        g.add(edge);
        var plinth = box(W + 0.1, 0.12, 0.9, dark);
        plinth.position.set(cx, 0.06, -0.1);
        var legA = box(0.2, BY0 - 0.27, 0.2, wood), legB = box(0.2, BY0 - 0.27, 0.2, wood);
        legA.position.set(BX0 + 0.9, 0.12 + (BY0 - 0.27) / 2, -0.36);
        legB.position.set(BX0 + W - 0.9, 0.12 + (BY0 - 0.27) / 2, -0.36);
        g.add(plinth, legA, legB);

        mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
        var m4 = new THREE.Matrix4(), white = new THREE.Color(0xffffff);
        for (i = 0; i < N; i++) { mesh.setMatrixAt(i, m4); mesh.setColorAt(i, white); }
        mesh.frustumCulled = false;                 // the instances fill the whole box; the geometry's own bounds would cull them
        g.add(mesh);
        // Colours by neighbour count: 0–1 gas, 2–5 liquid or surface, 6 in a hexagon crystal.
        [0x4f7fd6, 0x58c4f6, 0x4fd6c4, 0x6ee7b7, 0x96e89a, 0xbfe67c, 0xffb547].forEach(function (hex) { cols.push(new THREE.Color(hex)); });
        // Gas atoms (0–1 neighbours) are also darker: under blue-yellow colour blindness the gas blue and the liquid
        // green look the same, and lightness still tells them apart.
        cols[0].multiplyScalar(0.55); cols[1].multiplyScalar(0.55);

        // Legend under the box.
        var ball = new THREE.SphereGeometry(0.13, 14, 10);
        [[-4.75, 1, 'gas 0–1', 0.5], [-3.2, 3, 'liquid, surface 2–5', 1.1], [-0.45, 6, 'crystal 6', 0.6]].forEach(function (it) {
          var dot = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: cols[it[1]].getHex() }));
          dot.position.set(it[0], 0.5, z);
          g.add(dot);
          tag(g, it[2], it[0] + 0.25 + it[3], 0.5, z, 0.2, MUTED);
        });
        tag(g, 'neighbours within 1.5σ', 2.1, 0.5, z, 0.18, MUTED);

        // Status line and a 5σ scale bar above the box. The bar grows when the box is squeezed.
        topLabel = tag(g, 'ρ* = 0.40 · dense fluid', BX0 + 3.0, BY0 + H + 0.45, 0, 0.28);
        var white2 = PW.mat(C.paper, { emissive: 0.8 });
        barMesh = box(1, 0.05, 0.05, white2);
        barMesh.position.set(BX0 + W - 0.5, BY0 + H + 0.32, 0);
        barL = box(0.04, 0.2, 0.05, white2);
        barL.position.set(BX0 + W - 1, BY0 + H + 0.32, 0);
        barR = box(0.04, 0.2, 0.05, white2);
        barR.position.set(BX0 + W, BY0 + H + 0.32, 0);
        g.add(barMesh, barL, barR);
        barLabel = tag(g, '5σ = 1.70 nm for argon', BX0 + W - 1.2, BY0 + H + 0.68, 0, 0.2, MUTED);

        // The pair potential, drawn beside the box: U in units of ε against r in units of σ.
        function DX(r) { return DX0 + (r - DR0) / (DR1 - DR0) * (DX1 - DX0); }
        function DY(u) { return DY0 + (u - DU0) / (DU1 - DU0) * (DY1 - DY0); }
        var pts = [], r;
        for (i = 0; i <= 80; i++) {
          r = 0.957 + (RC - 0.957) * Math.pow(i / 80, 1.6);       // more points on the steep wall
          var i6 = Math.pow(r, -6);
          pts.push(DX(r), DY(4 * i6 * (i6 - 1) - UC), z);
        }
        var cgeo = new THREE.BufferGeometry();
        cgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
        g.add(new THREE.Line(cgeo, new THREE.LineBasicMaterial({ color: C.coral })));
        var axl = [DX0, DY(0), z, DX1, DY(0), z, DX0, DY0, z, DX0, DY1, z];
        [1, 1.5, 2, 2.5].forEach(function (rr) { axl.push(DX(rr), DY(0) - 0.05, z, DX(rr), DY(0) + 0.05, z); });
        g.add(segments(axl, C.steel, 0.9));
        g.add(segments([
          DX(RMIN), DY(0), z, DX(RMIN), DY(-1), z,                // the depth ε
          DX(RMIN) - 0.08, DY(-1), z, DX(RMIN) + 0.08, DY(-1), z,
          DX(1), DY(-0.14), z, DX(1), DY(0.14), z,                // the size σ: where U crosses zero
          DX(RC), DY(-0.14), z, DX(RC), DY(0.14), z               // the cut-off
        ], C.amber, 0.95));
        tag(g, 'U(r)', DX0 + 0.35, DY1 + 0.15, z, 0.22, css(C.coral));
        tag(g, 'σ', DX(0.93), DY(-0.34), z, 0.22, css(C.amber));
        tag(g, 'ε', DX(1.4), DY(-0.24), z, 0.2, css(C.amber));
        tag(g, 'cut 2.5σ', DX(2.36), DY(0.42), z, 0.15, MUTED);
        tag(g, 'r_min = 2^(1/6) σ', DX0 + 0.6, DY0 - 0.02, z, 0.17, css(C.amber));
        tag(g, '0', DX0 - 0.13, DY(0), z, 0.16, MUTED);

        // Thermometer: the column is the kinetic temperature, the white mark is what the thermostat aims for.
        var tube = box(0.26, 2.2 * THK + 0.2, 0.1, dark);
        tube.position.set(THX, THY0 + 1.1 * THK, z - 0.08);
        var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10), PW.mat(C.coral, { emissive: 0.8 }));
        bulb.position.set(THX, THY0 - 0.12, z);
        tFill = box(0.1, 1, 0.1, PW.mat(C.coral, { emissive: 0.8 }));
        tFill.position.set(THX, THY0 + 0.5, z);
        tMark = box(0.4, 0.035, 0.14, PW.mat(C.white, { emissive: 0.9 }));
        tMark.position.set(THX, THY0 + 0.7 * THK, z);
        g.add(tube, bulb, tFill, tMark);
        var ticks = [];
        for (i = 0; i <= 4; i++) {
          ticks.push(THX + 0.13, THY0 + i * 0.5 * THK, z, THX + 0.26, THY0 + i * 0.5 * THK, z);
          tag(g, i === 0 ? '0' : fmt(i * 0.5, 1), THX + 0.46, THY0 + i * 0.5 * THK, z, 0.17, MUTED);
        }
        tLabel = tag(g, 'T* = 0.70', THX, THY0 + 2.2 * THK + 0.36, z, 0.22, css(C.coral));

        // Neighbour gauge: mean number of neighbours, 0 to 6.
        var rail = box(0.22, 6 * NGK + 0.2, 0.1, dark);
        rail.position.set(NGX, THY0 + 3 * NGK, z - 0.08);
        nNeedle = box(0.36, 0.07, 0.14, PW.mat(C.mint, { emissive: 0.8 }));
        nNeedle.position.set(NGX, THY0 + 3 * NGK, z);
        g.add(rail, nNeedle);
        for (i = 0; i <= 6; i += 2) {
          ticks.push(NGX + 0.11, THY0 + i * NGK, z, NGX + 0.22, THY0 + i * NGK, z);
          tag(g, String(i), NGX + 0.36, THY0 + i * NGK, z, 0.17, MUTED);
        }
        g.add(segments(ticks, C.steel, 0.8));
        tag(g, 'neighbours', NGX, THY0 + 6 * NGK + 0.36, z, 0.17, css(C.mint));
        // The ghost of island 8 on the same gauge: a pale dashed mark, four dashes in one draw call, hidden until asked for.
        var gq = [], gw = 0.11, gs = 0.07, gh = 0.02, gx;
        for (i = 0; i < 4; i++) {
          gx = -0.325 + i * (gw + gs);
          gq.push(gx, -gh, 0, gx + gw, -gh, 0, gx + gw, gh, 0, gx, -gh, 0, gx + gw, gh, 0, gx, gh, 0);
        }
        var ggeo = new THREE.BufferGeometry();
        ggeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(gq), 3));
        gMark = new THREE.Mesh(ggeo, new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.8 }));
        gMark.position.set(NGX, THY0, z + 0.09);
        gMark.visible = false;
        g.add(gMark);
        gLabel = tag(g, 'ideal gas', NGX, THY0 - 0.3, z, 0.16, css(C.paper));
        gLabel.material.opacity = 0.8;
        gLabel.visible = false;

        // The same potential for the graph, on its own scale.
        for (i = 0; i < 120; i++) {
          r = 0.9 + (RC - 0.9) * i / 119;
          var j6 = Math.pow(r, -6);
          uX[i] = r; uY[i] = 4 * j6 * (j6 - 1) - UC;
        }
        for (i = 0; i < GR_N; i++) gX[i] = (i + 0.5) * GR_DR;

        reset(defaults(controls));
        // Voyage: the atoms are instanced, so the back of the box, the thermometer bulb and the neighbour needle travel on.
        this.anchors = { back: back, bulb: bulb, needle: nNeedle };
        this.voyageStands = [plinth, legA, legB];
      },
      reset: reset,
      update: function (dt, p) {
        if (!(dt > 0) || !mesh) return;
        var Ts = clamp(num(p.T, 0.7), 0.02, 5), thermo = !!p.thermo, i;
        st.age += dt;
        if (Ts !== st.Tslide) { st.Tslide = Ts; st.quench = false; }       // moving the slider ends a quench
        if ((p.quench | 0) !== st.clicks) {
          st.clicks = p.quench | 0;
          st.quench = true;
          rescale(Math.sqrt(T_QUENCH / (temperature() || 1)));              // at once
          st.hasRef = false;
        }
        var T0 = st.quench ? T_QUENCH : Ts;
        var LxT = boxFor(clamp(num(p.rho, 0.4), 0.02, 0.9));
        var steps = clamp(Math.round(dt * STEP_RATE), 1, STEP_MAX), moved = false;
        var accP = 0, accT = 0;
        for (i = 0; i < steps; i++) {
          if (Math.abs(LxT / S.Lx - 1) > 1e-9) {
            // Squeeze or stretch gently: scale the box and every position by the same small factor.
            var f = clamp(LxT / S.Lx, 1 - SQUEEZE, 1 + SQUEEZE);
            for (var j = 0; j < N; j++) { x[j] *= f; y[j] *= f; }
            S.Lx *= f; S.Ly = S.Lx / ASPECT;
            forces(false);
            moved = true;
          }
          step(i === steps - 1);
          if (thermo) thermostat(T0);
          var T = temperature();
          accT += T;
          accP += (S.ke + 0.5 * S.vir) / (S.Lx * S.Ly);        // virial pressure in two dimensions: (N k T + ½ Σ r·f) / area
        }
        var E = S.pe + S.ke;
        if (!isFinite(E) || accT / steps > 60) { reset(p); return; }       // safety net; not reached in normal use
        var w1 = 1 - Math.exp(-dt / 1.0), w2 = 1 - Math.exp(-dt / 0.4);
        orderStats();
        st.Tk += (accT / steps - st.Tk) * w2;
        st.P += (accP / steps - st.P) * w1;
        st.pe += (S.pe / N - st.pe) * w2;
        st.nbar += (orderStats.nbar - st.nbar) * w2;
        st.xtal += (orderStats.xtal - st.xtal) * w2;
        if (st.age >= 5 && st.age < 15 && phaseWord() === 'solid') st.solidT += dt;
        // Energy bookkeeping for the thermostat-off test. Squeezing the box does work, so the reference waits for it.
        st.moving = moved;
        if (thermo || moved) st.hasRef = false;
        else if (!st.hasRef) { st.hasRef = true; st.E0 = E; st.drift = 0; }
        else st.drift = E - st.E0;
        sampleG(1 - Math.exp(-dt / 1.5));
        draw(p);
      },
      readoutCore: 2,
      readout: function (p) {
        var gas = gasOf(p), rho = N / (S.Lx * S.Ly), T = Math.max(st.Tk, 1e-3);
        var b2 = B2(Math.max(0.05, Math.round(T * 100) / 100)) * rho;      // the low-density correction, shown while it is small
        var last;
        if (p.thermo) last = ['Thermostat', 'on, aiming for T* = ' + fmt(st.quench ? T_QUENCH : st.Tslide, 2) + (st.quench ? ' (quench: move T to release)' : '')];
        else if (!st.hasRef) last = ['Energy drift, thermostat off', st.moving ? 'the box is still changing…' : 'starting…'];
        else {
          var scale = Math.max(Math.abs(st.E0), 0.05 * N);
          last = ['Energy drift, thermostat off', fmt(100 * st.drift / scale, 3) + ' % (' + fmt(st.drift / N, 4) + ' ε per atom)'];
        }
        return [
          // The phase word compares this run's numbers with fixed thresholds (see phaseWord): it is a guide, and the card says so.
          ['Mean neighbours, phase', fmt(st.nbar, 1) + ', ' + phaseWord() + ' (a guide, from fixed thresholds)'],
          ['Temperature', fmt(st.Tk, 2) + ' ε/k = ' + fmt(st.Tk * gas.eps, 0) + ' K for ' + gas.name],
          ['Pressure from the virial', fmt(st.P, 3) + ' ε/σ² (ideal gas ' + fmt(rho * T, 3) + (Math.abs(b2) < 0.3 ? ', with B₂ ' + fmt(rho * T * (1 + b2), 3) : '') + ')'],
          ['Potential energy per atom', fmt(st.pe, 2) + ' ε = ' + fmt(st.pe * gas.eps * R_GAS, 2) + ' kJ/mol'],
          last
        ];
      },
      // The blue curve of the graph: g(r) as a 1.5 s running mean, 100 rows that are reused from call to call.
      data: function () {
        for (var i = 0; i < GR_N; i++) {
          if (!dataRows[i]) dataRows[i] = [0, 0];
          dataRows[i][0] = (i + 0.5) * GR_DR;
          dataRows[i][1] = gS[i];
        }
        return { title: 'Pair distribution g(r) at T* = ' + fmt(st.Tk, 2) + ', ρ* = ' + fmt(N / (S.Lx * S.Ly), 2), cols: ['r (σ)', 'g(r)'], rows: dataRows };
      },
      panel: {
        title: 'How far apart the atoms sit: g(r)',
        draw: function (ctx, w, h, p) {
          var i, peak = 0, ip = 0;
          for (i = 0; i < GR_N; i++) if (gS[i] > peak) { peak = gS[i]; ip = i; }
          // The top of the scale grows when a peak nears it and comes back when the peaks are low.
          if (peak > 0.92 * st.ymax && st.ymax < 12) st.ymax += 2;
          else if (peak < 0.55 * (st.ymax - 2) && st.ymax > 4) st.ymax -= 2;
          var ymax = st.ymax;
          var opt = { xmin: 0, xmax: GR_MAX, ymin: 0, ymax: ymax, xLabel: 'distance r (σ)', yLabel: 'g(r)', xTicks: 5, yTicks: 4 };
          var ax = PW.axes(ctx, w, h, opt), f = frame(ax, opt);
          function YU(u) { return f.b - (u + 1.5) / 3 * (f.b - f.t); }     // second scale: U from −1.5ε to +1.5ε
          clipTo(ctx, f);
          stroke(ctx, f.l, ax.Y(1), f.r, ax.Y(1), 'rgba(232,236,244,0.35)', 1, [3, 3]);
          stroke(ctx, f.l, YU(0), f.r, YU(0), rgba(C.coral, 0.25), 1, [2, 4]);
          ctx.strokeStyle = rgba(C.coral, 0.45);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (i = 0; i < uX.length; i++) ctx[i ? 'lineTo' : 'moveTo'](ax.X(uX[i]), YU(Math.min(uY[i], 3)));
          ctx.stroke();
          // Where a perfect hexagon crystal with spacing a puts its neighbours: a × 1, √3, 2, √7, 3.
          var a = peak > 1.2 && ip * GR_DR > 0.9 && ip * GR_DR < 1.4 ? (ip + 0.5) * GR_DR : RMIN;
          var shells = [1, Math.sqrt(3), 2, Math.sqrt(7), 3];
          for (i = 0; i < shells.length; i++) stroke(ctx, ax.X(a * shells[i]), f.t, ax.X(a * shells[i]), f.t + 7, css(C.amber), 1.5);
          ctx.restore();
          PW.plotLine(ctx, ax, gX, gS, css(C.sky), 2);
          note(ctx, 'g(r) now', f.r - 6, f.t + 16, css(C.sky), 'right');
          note(ctx, 'pair potential U(r), −ε at its lowest', f.r - 6, f.t + 29, rgba(C.coral, 0.85), 'right');
          note(ctx, 'ticks on top: hexagon crystal shells', f.r - 6, f.t + 42, css(C.amber), 'right');
          note(ctx, 'no structure', f.r - 6, ax.Y(1) - 7, MUTED, 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`U(r) = 4\varepsilon\left[\left(\frac{\sigma}{r}\right)^{12} - \left(\frac{\sigma}{r}\right)^{6}\right], \qquad r_{\min} = 2^{1/6}\sigma,\quad U(r_{\min}) = -\varepsilon`,
            note: 'The Lennard-Jones potential: a steep wall at the size σ and a well of depth ε just outside it.' },
          { tex: String.raw`U_{\mathrm{disp}}(r) \approx -\frac32\,\frac{I_1 I_2}{I_1 + I_2}\,\frac{\alpha_1'\,\alpha_2'}{r^{6}}`,
            note: 'London\'s formula for the attraction between two neutral atoms: I is the ionisation energy and α′ the polarisability volume.' },
          { tex: String.raw`P = \rho k_BT + \frac{1}{d\,V}\Big\langle \sum_{i<j} \mathbf r_{ij}\cdot\mathbf f_{ij} \Big\rangle = \rho k_BT\left(1 + B_2(T)\,\rho + \dots\right)`,
            note: 'The virial route to pressure, in d dimensions. Attraction lowers the pressure below the ideal gas value, repulsion raises it.' },
          { tex: String.raw`B_2(T) = -\frac12\int \left(e^{-U(r)/k_BT} - 1\right) d^{d}r`,
            note: 'The second virial coefficient: the first correction to the ideal gas, from pairs of atoms alone.' },
          { tex: String.raw`\left(P + \frac{a}{v^2}\right)(v - b) = k_BT, \qquad v_c = 3b,\quad k_BT_c = \frac{8a}{27b},\quad P_c = \frac{a}{27b^2}`,
            note: 'Van der Waals: atoms take up room b and attract with strength a. Below T_c the gas splits into liquid and vapour.' },
          { tex: String.raw`g(r) = \frac{\langle n(r)\rangle}{\rho\,2\pi r\,dr}\ \ (d = 2), \qquad S(k) = 1 + \rho\int \left(g(r) - 1\right)e^{-i\mathbf k\cdot\mathbf r}\,d^{d}r`,
            note: 'g(r) counts neighbours at distance r against a structureless gas. Its Fourier transform S(k) is what X-ray and neutron scattering measure.' }
        ],
        derive: [
          String.raw`Two argon atoms have no charge and no permanent dipole, yet they attract. The electron cloud of one atom fluctuates and makes a brief dipole \( p_1 \). Its field at the other atom falls as \( E \propto p_1/r^3 \) and induces a dipole \( p_2 = \alpha E \). The energy of the pair is \( -\tfrac12\alpha E^2 \propto -1/r^6 \). This is the London dispersion force, and every pair of atoms has it.`,
          String.raw`Push the atoms together and the filled electron shells overlap. The Pauli principle forbids two electrons in the same state, so some must rise to higher levels. The energy climbs very steeply. The form \( r^{-12} \) is a convenience (it is the square of \( r^{-6} \)); the true wall is closer to an exponential.`,
          String.raw`Add the two: \( U = 4\varepsilon[(\sigma/r)^{12} - (\sigma/r)^{6}] \). Setting \( dU/dr = 0 \) gives \( r_{\min} = 2^{1/6}\sigma \) and \( U = -\varepsilon \). Measure lengths in \( \sigma \), energies in \( \varepsilon \) and times in \( \tau = \sigma\sqrt{m/\varepsilon} \), and one simulation serves every such substance. For argon \( \varepsilon/k_B \approx 120 \) K, \( \sigma \approx 3.4 \) Å and \( \tau \approx 2.2 \) ps.`,
          String.raw`Molecules can add stronger forces. Two permanent dipoles, averaged over thermal tumbling, have the mean energy \( -2\mu_1^2\mu_2^2/\big(3(4\pi\epsilon_0)^2 k_BT\,r^6\big) \). A hydrogen bond, O–H···O, is directional and worth about 20 kJ/mol. Compare: argon's well is 1 kJ/mol deep and a covalent bond is about 400 kJ/mol.`,
          String.raw`The atoms obey Newton's law, \( m\ddot{\mathbf r}_i = -\nabla_i \sum U \). The velocity-Verlet rule advances them with a step of \( 0.005\,\tau \). It is time-reversible, so with the thermostat off the total energy wanders by less than 0.1 % and does not creep away.`,
          String.raw`Pressure follows from the virial theorem. Average \( \tfrac{d}{dt}\sum \mathbf r_i\cdot\mathbf p_i = 0 \) over time: the walls give \( -dPV \), the motion gives \( dNk_BT \), and the pair forces give \( \sum \mathbf r_{ij}\cdot\mathbf f_{ij} \). At low density only single pairs matter and the sum becomes \( B_2(T) \). Here \( d = 2 \).`,
          String.raw`Van der Waals kept two ideas: each atom excludes a volume \( b \), and the attraction lowers the pressure by \( a/v^2 \). The isotherm then has a flat inflection, \( \partial P/\partial v = \partial^2 P/\partial v^2 = 0 \), at \( v_c = 3b \) and \( k_BT_c = 8a/27b \). Below \( T_c \) a band of densities is unstable and the fluid splits in two.`,
          String.raw`To leave a liquid, an atom must climb out of the wells of its neighbours: that is the latent heat. With 12 neighbours and each bond shared by two atoms, the cost is about \( 6\varepsilon \), or 6 kJ/mol for argon. The measured heat of vaporisation is 6.4 kJ/mol. In this flat world a crystal atom has 6 neighbours, so the potential energy per atom tends to about \( -3\varepsilon \). "Crystal" here means bond-orientational order: an atom is amber when it has six neighbours within \( 1.5\sigma \) and \( |\psi_6| = \tfrac16\big|\sum_j e^{6i\theta_j}\big| > 0.7 \), where \( \theta_j \) is the direction to neighbour \( j \). In two dimensions thermal motion rules out true long-range positional order (Mermin, 1968), and 196 atoms could show only this local order in any case.`
        ],
        tryIt: [
          'Keep T* = 0.70 and ρ* = 0.40 and turn the thermostat off. Expected: the atoms move as before, the temperature wanders by a few hundredths, and the energy drift stays below 0.1 %.',
          'Set T* = 1.50 and ρ* = 0.10. Expected: a gas with about 0.6 neighbours per atom. The pressure reads about 0.153, a little above the ideal gas value 0.150 and close to the value with B₂. g(r) has one low bump near 1.1σ and is flat beyond.',
          'Go back to T* = 0.70, ρ* = 0.40 with the thermostat on and press Quench. Expected: within a second the atoms gather into clumps. Over the next ten seconds the clumps turn amber, the mean neighbour count climbs to about 5, the potential energy falls to about −2.5 ε, and the second peak of g(r) splits into the √3 and 2 shells of a hexagon crystal. The pressure drops to about zero.',
          'Set T* = 0.20 and ρ* = 0.80, wait for the box to settle, then raise T* to 1.00. Expected: cold, one crystal with about 5.8 neighbours per atom and a peak under every amber tick, the last one low. Hot, the crystal melts, the split peak merges into one broad bump, and the phase word changes to dense fluid.'
        ],
        facts: [
          'Argon melts at 83.8 K and boils at 87.3 K at one atmosphere: it is liquid over only 3.5 K. Its well depth, 120 K, sets that scale.',
          'A hydrogen bond is worth about 20 kJ/mol, against roughly 400 kJ/mol for a covalent bond. Hydrogen bonds are why ice floats and why water boils 160 K above hydrogen sulfide.',
          'Johannes van der Waals won the 1910 Nobel Prize in Physics for his equation of state of gases and liquids.',
          'Units and limits: this fluid is flat, so its critical point (near T* = 0.5) and triple point (near 0.4) lie lower than for the full potential in three dimensions (about 1.3 and 0.69). The kelvin reading only rescales T* by ε/k. For argon one time step is 11 fs, and one second on screen is 13 ps. The thermostat is Berendsen weak coupling: it rescales all velocities toward the target with a time constant of 0.2 τ. It holds the mean temperature but does not sample the canonical ensemble exactly: it damps the natural swings of the kinetic energy. The phase word is a guide: it compares the neighbour count, the share of crystal atoms and the temperature with fixed thresholds (0.5 and 0.4 from the literature), and the run does not measure the phase boundaries.'
        ],
        refs: [
          'Frenkel and Smit, Understanding Molecular Simulation',
          'Israelachvili, Intermolecular and Surface Forces',
          'Hansen and McDonald, Theory of Simple Liquids'
        ],
        hood: {
          model: String.raw`196 atoms in two dimensions, in a periodic box of aspect 9.2 : 5.8 and area \( N/\rho^* \). Pair energy \( U(r) = 4(r^{-12} - r^{-6}) - U(2.5) \) for \( r < 2.5\sigma \) and zero beyond: the energy is continuous at the cut and the force jumps there by \( 0.039\,\varepsilon/\sigma \). Below \( 0.7\sigma \) the distance is clamped as a guard; the wall there is 255 ε high and is not reached in normal use. Units: \( \sigma = \varepsilon = m = k_B = 1 \), time in \( \tau = \sigma\sqrt{m/\varepsilon} \).`,
          method: String.raw`Velocity Verlet with \( \Delta t = 0.005\,\tau \): 1,200 steps per second of screen time (6 τ), at most 40 per frame, over all 19,110 pairs with the minimum image. With the thermostat on, Berendsen weak coupling after every step: speeds are scaled by \( \sqrt{1 + (\Delta t/0.2\tau)(T_0/T - 1)} \), the factor under the root held between 0.5 and 2. This does not sample the canonical ensemble. Quench is one instant rescale to \( T^* = 0.15 \), which stays the target. A change of density rescales box and positions by at most \( 2\times10^{-4} \) per step. Start: a 14 × 14 staggered lattice with 10 % jitter, Gaussian velocities with zero total momentum, then 400 thermostatted steps.`,
          observables: String.raw`\( T^* = 2K/(2N-2) \), the centre of mass being at rest. \( P^* = (K + \tfrac12\sum\mathbf r\cdot\mathbf f)/A \), no tail correction, as a 1 s running mean; the ideal-gas and \( B_2 \) values beside it use \( \rho T \) and a 1,500-point integral over the same cut potential. \( g(r) \): bins of \( 0.05\sigma \) out to \( 5\sigma \), a 1.5 s running mean. Temperature, energy per atom, neighbour count and crystal share are 0.4 s running means. A neighbour lies within \( 1.5\sigma \); a crystal atom has exactly 6 and \( |\psi_6| > 0.7 \). The phase word: solid above 45 % crystal atoms, gas below 1.5 neighbours, otherwise set by \( T^* \) against 0.5 and 0.4, fixed numbers from the literature. The old model's ghost is not simulated: the dashed mark stands at \( (N-1)\,\pi\,(1.5\sigma)^2/A = 1378.4/A \), about \( 7.03\,\rho^* \), the exact mean number of neighbours within \( 1.5\sigma \) for 196 points dropped at random in the present periodic box, whatever the temperature; it is drawn at 6.3 at most, like the needle, and has no smoothing.`,
          units: String.raw`For argon \( \sigma = 3.40 \) Å, \( \varepsilon/k_B = 120 \) K and \( \tau = 2.15 \) ps: one time step is 10.8 fs and one second of screen time 12.9 ps, a slow-down of \( 7.7\times10^{10} \). The box keeps its size on screen (9.2 m wide) and the atoms change size, so the magnification depends on density; the 5σ bar shows it. \( P^* \) is a surface pressure, in \( \varepsilon/\sigma^2 \). The gas menu only rescales the kelvin, nanometre and kJ/mol readings, with table values of ε and σ (neon 36 K, krypton 163 K, xenon 232 K, methane as one site 148 K). Typed values: \( T^* \) 0.02 to 5, \( \rho^* \) 0.02 to 0.9.`,
          limits: String.raw`Two dimensions have no true long-range positional order, and 196 atoms round every transition: "crystal" here is local six-fold order. The cut at \( 2.5\sigma \) shifts the critical temperature (near 0.46 with it, 0.52 without). Pair forces only: no three-body terms, which matter in real argon. Classical nuclei: wrong for neon and for anything light and cold. The thermostat damps the swings of the kinetic energy, so quantities read from fluctuations, such as a heat capacity, would come out wrong. With two phases in a small periodic box, the pressure includes the interface.`,
          open: String.raw`How two-dimensional solids melt. The theory of Kosterlitz, Thouless, Halperin, Nelson and Young predicts two continuous steps through a hexatic phase. For hard disks the liquid–hexatic step was found to be first order (Bernard and Krauth, 2011), and for softer repulsions it turns continuous (Kapfer and Krauth, 2015). Which path a given potential takes, and how attraction changes it, is still being mapped by simulation and by experiments on colloids.`,
          primary: [
            'Jones, Proceedings of the Royal Society A 106, 463 (1924)',
            'Rahman, Physical Review 136, A405 (1964)',
            'Verlet, Physical Review 159, 98 (1967)',
            'Mermin, Physical Review 176, 250 (1968)',
            'Nelson and Halperin, Physical Review B 19, 2457 (1979)',
            'Berendsen, Postma, van Gunsteren, DiNola and Haak, Journal of Chemical Physics 81, 3684 (1984)',
            'Smit and Frenkel, Journal of Chemical Physics 94, 5663 (1991)',
            'Bernard and Krauth, Physical Review Letters 107, 155704 (2011)'
          ]
        }
      }
    });
  })();
})();
