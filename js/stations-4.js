(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  // Rows for data(): the arrays are kept and refilled from call to call.
  var POOL = {};
  function rowsOf(id, n, w) {
    var pool = POOL[id] || (POOL[id] = []);
    if (pool.length && pool[0].length !== w) pool.length = 0;
    while (pool.length < n) pool.push(new Array(w));
    pool.length = n;
    return pool;
  }
  var C = PW.C;
  var TAU = Math.PI * 2, DEG = Math.PI / 180;
  var FONT = '11px "Inter", system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function cyl(r1, r2, h, material, seg) { return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 16), material); }
  function ball(r, material) { return new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), material); }
  function fmt(x, d) {
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s;
  }
  var css = PW.css;
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  // Small numbers as 1.4×10⁻⁴; ordinary ones with three figures.
  function sci(x) {
    if (!(x > 0)) return '0';
    if (x >= 0.01) return fmt(x, x >= 1 ? 2 : 3);
    var e = Math.floor(Math.log(x) / Math.LN10), m = x / Math.pow(10, e);
    if (m >= 9.95) { m = 1; e++; }
    var es = String(e), out = '';
    for (var i = 0; i < es.length; i++) out += SUP[es.charAt(i)] || '';
    return m.toFixed(1) + '×10' + out;
  }
  function driftText(frac) {
    var pc = Math.abs(frac) * 100;
    return pc < 0.0001 ? 'under 0.0001 %' : fmt(pc, 4) + ' %';
  }
  // A polyline whose points are rewritten in place.
  function dynLine(n, hex, opacity, colored) {
    var geo = new THREE.BufferGeometry();
    var pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    var o = { color: colored ? 0xffffff : hex, transparent: opacity < 1, opacity: opacity };
    if (colored) {
      var col = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
      col.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('color', col);
      o.vertexColors = true;
    }
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial(o));
    line.frustumCulled = false;
    return line;
  }
  // Fixed line segments from a flat [x1,y1,z1, x2,y2,z2, ...] array.
  function segs(flat, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flat), 3));
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: hex, transparent: opacity < 1, opacity: opacity
    }));
  }
  function circleInto(flat, cx, cy, cz, r, plane, n, a0, a1) {
    a0 = a0 || 0; a1 = a1 === undefined ? TAU : a1;
    for (var i = 0; i < n; i++) {
      for (var e = 0; e < 2; e++) {
        var a = a0 + (a1 - a0) * (i + e) / n, c = Math.cos(a) * r, s = Math.sin(a) * r;
        if (plane === 'xy') flat.push(cx + c, cy + s, cz);
        else if (plane === 'zy') flat.push(cx, cy + s, cz + c);
        else flat.push(cx + c, cy, cz + s);
      }
    }
  }
  function dash(ctx, x0, y0, x1, y1, color) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }
  function dot(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  function note(ctx, text, x, y, color, align) {
    ctx.save();
    ctx.font = FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // ───────────────────────── 13. Least action ─────────────────────────
  (function () {
    var TT = 2, M = 1;                 // s, kg
    var XA = -5, XB = 5, YA = 1;       // m: A = (−5, 1), B = (5, 1)
    var VX = (XB - XA) / TT;           // m/s, the same on every path
    var SC = 0.62, Y0 = 0.95;          // drawing scale: 0.62 scene units per metre; height 0 m sits at local y = 0.95
    var NP = 121, NB = 31, NS = 400;   // path points, beads, Simpson steps
    var HOLD = 0.7;                    // s, pause at B before the next run
    var KV = 0.085;                    // scene units of arrow per m/s
    var GX = 4.75, G_Y0 = 0.4, G_H = 3.0;
    var DS_MAX = Math.PI * Math.PI * (4 + 4 * 2.25) / (4 * TT);   // largest extra action the sliders allow, J·s
    var s = { g: NaN, a1: NaN, a2: NaN, T: 0, St: 0, Sx: 0 };
    var trueLine, trialLine, beads, ballT, ballX, arrVT, arrVX, arrG;
    var lblTrue, lblTrial, lblV, lblG, lblClock, bar, lblBar;
    var o = new THREE.Vector3(), v = new THREE.Vector3(), m4 = new THREE.Matrix4();
    var cLo = new THREE.Color(C.violet), cHi = new THREE.Color(C.amber), tint = new THREE.Color();
    var curveX = new Float64Array(41), curveY = new Float64Array(41), curveG = NaN, curveA2 = NaN;
    var oneX = [0], oneY = [0];

    var controls = [
      { key: 'g', label: 'Gravity', lvl: 2, hardMin: 0, hardMax: 25, min: 2, max: 15, step: 0.1, value: 9.8, unit: 'm/s²' },
      { key: 'bend', label: 'Bend of the trial path, a₁', plain: 'Bend the amber path', lvl: 1, min: -2, max: 2, step: 0.05, value: 0.8, unit: 'm' },
      { key: 'wiggle', label: 'Wiggle of the trial path, a₂', plain: 'Wiggle the amber path', lvl: 1, min: -1.5, max: 1.5, step: 0.05, value: 0, unit: 'm' }
    ];

    function wx(x) { return x * SC; }
    function wy(y) { return Y0 + y * SC; }
    function yPath(g, a1, a2, t) {
      return YA + 0.5 * g * t * (TT - t) + a1 * Math.sin(Math.PI * t / TT) + a2 * Math.sin(TAU * t / TT);
    }
    function vyPath(g, a1, a2, t) {
      return 0.5 * g * (TT - 2 * t) + a1 * Math.PI / TT * Math.cos(Math.PI * t / TT) + a2 * TAU / TT * Math.cos(TAU * t / TT);
    }
    function lagr(g, a1, a2, t) {
      var vy = vyPath(g, a1, a2, t);
      return 0.5 * M * (VX * VX + vy * vy) - M * g * yPath(g, a1, a2, t);
    }
    // S = ∫ (T − V) dt by Simpson's rule, 400 steps.
    function action(g, a1, a2) {
      var h = TT / NS, sum = lagr(g, a1, a2, 0) + lagr(g, a1, a2, TT);
      for (var i = 1; i < NS; i++) sum += ((i & 1) ? 4 : 2) * lagr(g, a1, a2, i * h);
      return sum * h / 3;
    }

    function recompute(p) {
      var g = s.g = p.g, a1 = s.a1 = p.bend, a2 = s.a2 = p.wiggle, i, t, L;
      s.St = action(g, 0, 0);
      s.Sx = action(g, a1, a2);
      var lmin = Infinity, lmax = -Infinity;
      for (i = 0; i < NP; i++) {
        L = lagr(g, a1, a2, i / (NP - 1) * TT);
        if (L < lmin) lmin = L;
        if (L > lmax) lmax = L;
      }
      var span = lmax - lmin || 1;
      var pt = trueLine.geometry.attributes.position;
      var px = trialLine.geometry.attributes.position, pc = trialLine.geometry.attributes.color;
      for (i = 0; i < NP; i++) {
        t = i / (NP - 1) * TT;
        var x = wx(XA + VX * t);
        pt.setXYZ(i, x, wy(yPath(g, 0, 0, t)), 0);
        px.setXYZ(i, x, wy(yPath(g, a1, a2, t)), 0.03);
        tint.copy(cLo).lerp(cHi, (lagr(g, a1, a2, t) - lmin) / span);
        pc.setXYZ(i, tint.r, tint.g, tint.b);
      }
      pt.needsUpdate = true; px.needsUpdate = true; pc.needsUpdate = true;
      for (i = 0; i < NB; i++) {
        t = i / (NB - 1) * TT;
        m4.makeTranslation(wx(XA + VX * t), wy(yPath(g, a1, a2, t)), 0.03);
        beads.setMatrixAt(i, m4);
        tint.copy(cLo).lerp(cHi, (lagr(g, a1, a2, t) - lmin) / span);
        beads.setColorAt(i, tint);
      }
      beads.instanceMatrix.needsUpdate = true;
      if (beads.instanceColor) beads.instanceColor.needsUpdate = true;

      var d = Math.max(0, s.Sx - s.St);
      var hgt = clamp(d / DS_MAX, 0.004, 1) * G_H;
      bar.scale.y = hgt;
      bar.position.y = G_Y0 + hgt / 2;
      lblBar.setText(fmt(d) + ' J·s');

      var yt = yPath(g, 0, 0, TT / 2), yx = yPath(g, a1, a2, TT / 2);
      var up = yx >= yt && wy(yx) < 7.2 ? 1 : -1;      // keep the labels under the height limit
      lblTrial.position.set(0, wy(yx) + 0.42 * up, 0.05);
      lblTrue.position.set(0, wy(yt) - 0.42 * up, 0.05);
    }

    function place() {
      var tt = s.T % (TT + HOLD), t = Math.min(tt, TT);
      var x = wx(XA + VX * t);
      ballT.position.set(x, wy(yPath(s.g, 0, 0, t)), 0);
      ballX.position.set(x, wy(yPath(s.g, s.a1, s.a2, t)), 0.03);
      arrVT.setVec(ballT.position, v.set(VX * KV, vyPath(s.g, 0, 0, t) * KV, 0));
      arrVX.setVec(ballX.position, v.set(VX * KV, vyPath(s.g, s.a1, s.a2, t) * KV, 0));
      lblV.position.copy(ballX.position).add(v).add(o.set(0.25, 0.2, 0));
      arrG.setVec(ballX.position, v.set(0, -0.09 * s.g, 0));
      lblG.position.copy(ballX.position).add(v).add(o.set(0.42, 0, 0));
      lblClock.setText('t = ' + fmt(t, 1) + ' s');
    }

    function reset(p) {
      s.T = 0;
      recompute(p);
      place();
    }

    PW.addStation({
      n: 13,
      title: 'Least action',
      hook: 'Can you bend a ball\'s path and beat the one nature picks?',
      tagline: 'Here nature picks the cheapest path',
      level: 'Upper-division',
      law: 'δS = 0,  S = ∫(T − V) dt',
      text: 'Both balls leave A and reach B in exactly 2 seconds. The mint ball takes the real path. The amber ball takes a path you bend. Add up moving energy minus height energy along each path: that is the action. Here the real path has the smallest. In general, small bends barely change its action.',
      controls: controls,
      // Hands on the scene: the middle of the amber path. At t = T/2 the wiggle term is sin π = 0, so that point sits
      // exactly a₁ above the real path's top: the bend is the height of the middle, whatever the wiggle.
      handles: [ { key: 'bend', at: function (a1, p) {
        return [0, wy(yPath(isFinite(p.g) ? p.g : 9.8, a1, isFinite(p.wiggle) ? p.wiggle : 0, TT / 2)), 0.03];
      } } ],
      readoutCore: 3,
      quest: [
        { ask: 'Bend or wiggle the amber path until the amber bar on the right passes 4.',
          done: function () { return s.Sx - s.St > 4; },
          win: 'Every change to the real path adds cost. The bar never drops below zero.' },
        { ask: 'Now get that bar as low as you can.',
          done: function () { return isFinite(s.g) && s.Sx - s.St < 0.005; },
          win: 'Zero is the floor, and you only reach it on the real path. You cannot beat the path nature picks.' }
      ],
      bet: {
        options: ['Yes, with a small bend', 'Yes, with a big wiggle', 'No, nothing beats it'],
        right: 2,
        miss: 'Many expect some clever bend to beat nature. Every bend or wiggle adds cost; only the real path gets the bar to zero.'
      },
      notYet: 'On a spring swinging long enough, the real path stops being the cheapest. So what does nature really pick, and why?',
      tasks: [
        // Anchor and scale on the extra action m·π²·(a₁² + 4a₂²)/(4T), summed here by the island's own action().
        // Anchor: no bend, wiggle 0.5 m, 1.234 J·s. Set-ups: three times the wiggle (nine times, 11.10 J·s), half the
        // gravity (no change, 1.23 J·s), half the wiggle (a quarter, 0.31 J·s).
        // No bend set-up: the graph and its table show the action at every bend. The anchor is a wiggle for that reason.
        { text: 'With no bend and a wiggle of 0.5 m, the trial path costs 1.23 J·s more than the real one. Change one thing, as below: how much more now?',
          hint: 'The extra cost is the wiggle’s own up-and-down speed, squared and added up over the flight. Ask what the change does to that speed.',
          guess: { unit: 'J·s', tol: 0.1,
                   from: { g: 9.8, bend: 0, wiggle: 0.5 },      // the anchor of the text: the set-up line lists only what differs
                   value: function (p) { return action(p.g, p.bend, p.wiggle) - action(p.g, 0, 0); },
                   then: [
                     { g: 9.8, bend: 0, wiggle: 1.5 },
                     { g: 4.9, bend: 0, wiggle: 0.5 },
                     { g: 9.8, bend: 0, wiggle: 0.25 }
                   ],                    // each names all three sliders: the anchor is not the default set-up
                   how: 'The cost goes as the wiggle squared and has no gravity in it. Three times the wiggle: nine times 1.23. Half the gravity: no change. Half the wiggle: a quarter.',
                   wrong: [
                     // The cost in step with the wiggle: a₂/(0.5 m) where the law has its square.
                     { value: function (p) { return p.wiggle === 0.5 ? null : (action(p.g, 0, 0.5) - action(p.g, 0, 0)) * Math.abs(p.wiggle) / 0.5; },
                       say: 'That is the straight-line rule: the cost in step with the wiggle. The cost goes as the wiggle squared.' },
                     // The cost in step with gravity, which the difference does not contain.
                     { value: function (p) { return p.g === 9.8 ? null : (action(9.8, p.bend, p.wiggle) - action(9.8, 0, 0)) * p.g / 9.8; },
                       say: 'That scales the cost with gravity. Gravity shifts both actions by the same amount, so the difference has no gravity in it.' }
                   ] } }
      ],
      // Anchor: the default bend of 0.8 m, 0.790 J·s on the "Difference" rows; a bend of −0.8 m reads the same.
      why: {
        q: 'A bend of 0.8 m adds 0.79 J·s to the action, and a bend of −0.8 m adds the same. Why does a bend either way cost extra?',
        options: [
          'The real path is the shortest way from A to B',
          'A bent path needs extra up-and-down speed, and speed costs action',
          'Height gains and speed costs cancel; only the bend squared is left'
        ],
        answer: 2,
        because: [
          'It is not the shortest: a bend of −0.8 m flattens the path, makes it shorter, and still adds 0.79 J·s. Action adds up energy over time, not length.',
          'Not at −0.8 m: that path is flatter, with less up-and-down speed, and still costs 0.79 J·s more. Height energy counts too; see what is left when both are added.',
          'Yes. On the real path, what the height wins and what the changed speed costs cancel exactly. What is left goes as the bend squared: positive either way.'
        ]
      },
      explore: { title: 'The cheapest path' },
      build: function (g) {
        var steel = PW.mat(C.steel, { rough: 0.5, metal: 0.4 });
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.1 });
        var i, flat = [];

        // Ground ruler in metres from A, and the launch-height line.
        var rule = box(wx(XB) - wx(XA) + 0.3, 0.05, 0.12, dark);
        rule.position.set(0, 0.03, 0.7);
        g.add(rule);
        for (i = XA; i <= XB; i++) flat.push(wx(i), 0.06, 0.7, wx(i), i % 5 === 0 ? 0.34 : 0.2, 0.7);
        flat.push(wx(XA), wy(YA), -0.02, wx(XB), wy(YA), -0.02);
        // Height ruler on the left.
        var RX = wx(XA) - 0.85;
        for (i = 0; i <= 10; i++) flat.push(RX, wy(i), 0, RX + (i % 2 === 0 ? 0.3 : 0.16), wy(i), 0);
        g.add(segs(flat, C.steel, 0.7));
        var post = box(0.07, wy(10.3), 0.07, dark);
        post.position.set(RX - 0.04, wy(10.3) / 2, 0);
        g.add(post);
        for (i = 0; i <= 10; i += 2) {
          var hl = PW.label(i === 10 ? '10 m' : String(i), { h: 0.24, color: css(C.steel) });
          hl.position.set(RX - 0.42, wy(i), 0);
          g.add(hl);
        }
        [['0', XA], ['5 m', 0], ['10 m', XB]].forEach(function (e) {
          var xl = PW.label(e[0], { h: 0.24, color: css(C.steel) });
          xl.position.set(wx(e[1]), 0.36, 1.05);
          g.add(xl);
        });

        // Launch and landing posts.
        var postParts = [];
        [[XA, 'A'], [XB, 'B']].forEach(function (e) {
          var hp = wy(YA) - 0.18;
          var pillar = cyl(0.06, 0.09, hp, steel, 12);
          pillar.position.set(wx(e[0]), hp / 2, 0);
          var cap = cyl(0.24, 0.2, 0.06, PW.mat(C.paper, { rough: 0.7 }), 20);
          cap.position.set(wx(e[0]), hp + 0.03, 0);
          var foot = cyl(0.32, 0.38, 0.08, dark, 20);
          foot.position.set(wx(e[0]), 0.04, 0);
          var lab = PW.label(e[1], { h: 0.42 });
          lab.position.set(wx(e[0]) + (e[0] < 0 ? -0.1 : 0.1), wy(YA) - 0.62, 0.6);
          g.add(pillar, cap, foot, lab);
          postParts.push(pillar, cap, foot);
        });

        trueLine = dynLine(NP, C.mint, 0.6, false);
        trialLine = dynLine(NP, C.amber, 1, true);
        g.add(trueLine, trialLine);
        beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffffff }), NB);
        beads.frustumCulled = false;
        g.add(beads);

        ballT = ball(0.15, PW.mat(C.mint, { emissive: 0.5, rough: 0.4 }));
        ballX = ball(0.17, PW.mat(C.amber, { emissive: 0.5, rough: 0.4 }));
        g.add(ballT, ballX);
        arrVT = PW.arrow(C.mint);
        arrVX = PW.arrow(C.amber);
        arrG = PW.arrow(C.violet);   // gravity is violet on every island
        g.add(arrVT, arrVX, arrG);
        lblV = PW.label('v', { h: 0.3, color: css(C.amber) });
        lblG = PW.label('m g', { h: 0.3, color: css(C.violet) });
        lblTrue = PW.label('real path', { h: 0.28, color: css(C.mint) });
        lblTrial = PW.label('trial path', { h: 0.28, color: css(C.amber) });
        lblClock = PW.label('t = 0.0 s', { h: 0.34 });
        lblClock.position.set(wx(XA) + 0.55, wy(9.8), 0);
        g.add(lblV, lblG, lblTrue, lblTrial, lblClock);

        // Gauge: how much more action the trial path costs than the real one.
        var back = box(0.36, G_H, 0.16, PW.mat(C.ink, { rough: 0.8 }));
        back.position.set(GX, G_Y0 + G_H / 2, 0);
        var base = box(0.9, G_Y0, 0.6, dark);
        base.position.set(GX, G_Y0 / 2, 0);
        bar = box(0.24, 1, 0.24, PW.mat(C.amber, { emissive: 0.8 }));
        bar.position.set(GX, G_Y0 + 0.5, 0);
        g.add(back, base, bar);
        flat = [];
        for (i = 0; i <= 15; i += 5) {
          var gy = G_Y0 + i / DS_MAX * G_H;
          flat.push(GX - 0.3, gy, 0.1, GX + 0.3, gy, 0.1);
          var gl = PW.label(String(i), { h: 0.22, color: css(C.steel) });
          gl.position.set(GX + 0.5, gy, 0.1);
          g.add(gl);
        }
        g.add(segs(flat, C.white, 0.8));
        var gt = PW.label('Extra action', { h: 0.27 });
        gt.position.set(GX - 0.1, G_Y0 + G_H + 0.75, 0);
        lblBar = PW.label('0.00 J·s', { h: 0.3, color: css(C.amber) });
        lblBar.position.set(GX - 0.1, G_Y0 + G_H + 0.35, 0);
        g.add(gt, lblBar);
        this.anchors = { ballReal: ballT, ballTrial: ballX, gauge: back };   // voyage: what travels on
        this.voyageStands = [rule, post, base].concat(postParts);

        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (p.g !== s.g || p.bend !== s.a1 || p.wiggle !== s.a2) recompute(p);
        if (dt > 0) s.T += dt;
        place();
      },
      readout: function () {
        var formula = M * Math.PI * Math.PI * (s.a1 * s.a1 + 4 * s.a2 * s.a2) / (4 * TT);
        return [
          ['Action, real path', fmt(s.St) + ' J·s'],
          ['Action, trial path', fmt(s.Sx) + ' J·s'],
          ['Difference, summed numerically', fmt(s.Sx - s.St, 3) + ' J·s'],
          ['Difference, formula', fmt(formula, 3) + ' J·s']
        ];
      },
      panel: {
        title: 'Action against bend',
        draw: function (ctx, w, h, p) {
          var i;
          if (p.g !== curveG || p.wiggle !== curveA2) {
            curveG = p.g; curveA2 = p.wiggle;
            for (i = 0; i <= 40; i++) {
              curveX[i] = -2 + i * 0.1;
              curveY[i] = action(p.g, curveX[i], p.wiggle);
            }
          }
          var St = action(p.g, 0, 0), top = curveY[0], span = Math.max(top - St, 1e-6);
          var ax = PW.axes(ctx, w, h, {
            xmin: -2, xmax: 2, ymin: St - 0.14 * span, ymax: top + 0.08 * span,
            xLabel: 'bend a₁ (m)', yLabel: 'action S (J·s)', xTicks: 4, yTicks: 4
          });
          dash(ctx, ax.X(-2), ax.Y(St), ax.X(2), ax.Y(St), css(C.mint));
          note(ctx, 'real path', ax.X(-2) + 6, ax.Y(St) - 4, css(C.mint));
          PW.plotLine(ctx, ax, curveX, curveY, css(C.amber), 2);
          oneX[0] = 0; oneY[0] = curveY[20];
          PW.plotDots(ctx, ax, oneX, oneY, css(C.mint), 4);
          note(ctx, 'least', ax.X(0), ax.Y(curveY[20]) - 8, css(C.mint), 'center');
          oneX[0] = p.bend; oneY[0] = action(p.g, p.bend, p.wiggle);
          PW.plotDots(ctx, ax, oneX, oneY, css(C.white), 5);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`S[q] = \int_{t_A}^{t_B} L(q,\dot q,t)\,dt, \qquad L = T - V`,
            note: 'The action of a path is kinetic energy minus potential energy, added up over the whole trip.' },
          { tex: String.raw`\delta S = 0 \;\Longrightarrow\; \frac{d}{dt}\frac{\partial L}{\partial \dot q_i} = \frac{\partial L}{\partial q_i}`,
            note: 'The real path is the one whose action does not change, to first order, when the path is nudged. This gives the Euler–Lagrange equations.' },
          { tex: String.raw`L = \tfrac12 m(\dot x^2+\dot y^2) - m g y \;\Longrightarrow\; m\ddot x = 0, \quad m\ddot y = -m g`,
            note: 'For a thrown ball the Euler–Lagrange equations are exactly Newton\'s second law.' },
          { tex: String.raw`S[y_0+\delta y] - S[y_0] = \int_0^T \tfrac12 m\,\delta\dot y^{\,2}\,dt = \frac{m\pi^2}{4T}\left(a_1^2 + 4a_2^2\right) \;\ge\; 0`,
            note: 'Any change to the real path adds action. The readout checks this formula against a direct sum.' },
          { tex: String.raw`\frac{\partial L}{\partial t} = 0 \;\Longrightarrow\; E = \sum_i \dot q_i\,\frac{\partial L}{\partial \dot q_i} - L = T + V = \text{constant}`,
            note: 'Noether\'s theorem in one line: if the rules do not change with time, energy is conserved.' },
          { tex: String.raw`K(B,A) = \int \mathcal{D}q(t)\; e^{\,iS[q]/\hbar}`,
            note: 'Feynman: a quantum particle takes every path at once, and each path counts with a phase set by its action.' }
        ],
        derive: [
          String.raw`Fix the ends: the ball is at A at \(t=0\) and at B at \(t=T\). Every curve \(y(t)\) that joins them is a candidate. Each candidate gets one number, the action \(S=\int_0^T(\tfrac12 m v^2 - m g y)\,dt\).`,
          String.raw`Write a candidate as \(y = y_0 + \delta y\) with \(\delta y(0)=\delta y(T)=0\). Then \(S[y_0+\delta y] = S[y_0] + \int_0^T (m\dot y_0\,\delta\dot y - m g\,\delta y)\,dt + \int_0^T \tfrac12 m\,\delta\dot y^{\,2}\,dt\). There are no higher terms because \(V = m g y\) is linear in \(y\).`,
          String.raw`Integrate the first-order term by parts: \(\int_0^T m\dot y_0\,\delta\dot y\,dt = \big[m\dot y_0\,\delta y\big]_0^T - \int_0^T m\ddot y_0\,\delta y\,dt\). The bracket is zero because the ends are fixed. The first-order term becomes \(-\int_0^T (m\ddot y_0 + m g)\,\delta y\,dt\).`,
          String.raw`This must vanish for every \(\delta y\). So \(m\ddot y_0 = -m g\): Newton's law, and the path is a parabola. The same steps with a general \(L(q,\dot q,t)\) give the Euler–Lagrange equations.`,
          String.raw`That is why the cross term is gone on the real path. What is left is \(\int \tfrac12 m\,\delta\dot y^{\,2}\,dt\), which is never negative. With \(\delta y = a_1\sin(\pi t/T) + a_2\sin(2\pi t/T)\) the two sines are orthogonal, so \(\int_0^T \delta\dot y^{\,2}\,dt = \frac{\pi^2}{2T}(a_1^2+4a_2^2)\). Here the real path is a true minimum; in general it only has to be stationary.`,
          String.raw`Nothing in the argument needs Cartesian coordinates. Any set of generalised coordinates \(q_i\) that fixes the configuration will do: angles, distances along a wire, anything. Forces of constraint never appear. This is why the next stations start from a Lagrangian.`,
          String.raw`Symmetries give conservation laws (Noether). \(L\) here does not contain \(x\), so \(p_x = \partial L/\partial\dot x = m\dot x\) is constant and \(x(t)\) is a straight line in time. \(L\) does not contain \(t\), so the energy \(T+V\) is constant.`,
          String.raw`In quantum mechanics every path contributes \(e^{iS/\hbar}\). Paths near the stationary one have almost the same phase and add up. All others cancel their neighbours. When \(S \gg \hbar\) only the classical path is left.`
        ],
        tryIt: [
          'Set bend and wiggle to 0. Expected: the two balls move as one and both differences read 0.000 J·s.',
          'Slide the bend from −2 to 2 m. Expected: the difference is 1.234 × a₁² J·s, so 4.93 J·s at either end and never below zero. The white dot rides the parabola on the graph.',
          'Set bend 0 and wiggle 1 m. Expected: 4.93 J·s again. One metre of wiggle costs as much as two metres of bend, because the wiggle is twice as steep and the cost goes with the square of the slope.',
          'Change gravity. Expected: both actions change but the difference does not, because the formula has no g in it.'
        ],
        facts: [
          'Maupertuis stated a principle of least action in 1744. Lagrange published his equations of motion in the Mécanique analytique of 1788. Hamilton gave the principle its modern form in 1834.',
          'Feynman published the sum over paths in 1948. It is now the standard language of quantum field theory.',
          'The scene is drawn at 0.62 scene metres per real metre so that the highest paths fit on the island. The rulers show real metres.'
        ],
        refs: [
          'Feynman Lectures on Physics, Vol. II, ch. 19 (The Principle of Least Action)',
          'Landau and Lifshitz, Mechanics',
          'Goldstein, Poole and Safko, Classical Mechanics'
        ],
        hood: {
          model: String.raw`A point mass \(m = 1\) kg goes from A = (−5, 1) m to B = (5, 1) m in \(T = 2\) s. The horizontal motion is uniform at 5 m/s on every path. The height is \(y(t) = 1 + \tfrac12 g\,t(T-t) + a_1\sin(\pi t/T) + a_2\sin(2\pi t/T)\); with \(a_1 = a_2 = 0\) this is the exact solution of \(\ddot y = -g\). The Lagrangian is \(L = \tfrac12 m(\dot x^2+\dot y^2) - m g y\). Nothing is integrated in time: both paths are closed forms.`,
          method: String.raw`The action \(\int_0^T L\,dt\) is summed by Simpson's rule with 400 intervals, again only when a slider moves. The paths are drawn with 121 points. The 31 beads on the trial path are tinted by the local value of \(L\), from its lowest on that path (violet) to its highest (amber). The balls replay the 2 s flight in real time, wait 0.7 s at B and start again. No random numbers.`,
          observables: String.raw`Action of the real path: the Simpson sum at \(a_1 = a_2 = 0\). Action of the trial path: the Simpson sum at the slider values. "Difference, summed numerically" is one minus the other; "Difference, formula" is \(m\pi^2(a_1^2+4a_2^2)/(4T)\). They agree to the three decimals shown. The graph is the Simpson sum at 41 bends from −2 to 2 m, at the current gravity and wiggle. The gauge bar is the difference divided by 16.04 J·s, the largest value the sliders allow.`,
          units: String.raw`SI throughout, in real time. The scene is drawn at 0.62 scene metres per metre, with height zero 0.95 m above the island; the rulers are marked in real metres. Velocity arrows are 0.085 scene metres per m/s; the weight arrow is 0.09 scene metres per m/s² of \(g\). A typed gravity above 18 m/s² lifts the real path past the top of the 10 m ruler.`,
          limits: String.raw`Only a two-parameter family of trial paths is shown, not every path, and the horizontal motion is never varied. The potential \(m g y\) is linear, so the second variation is \(\int\tfrac12 m\,\delta\dot y^2dt > 0\) whatever the duration: here the real path is always a true minimum. For an oscillator, a flight longer than half a period makes the real path a saddle (Gray and Taylor 2007); this island cannot show that. There is no drag: a force that does not come from a potential has no place in this \(L\).`,
          open: String.raw`A variational principle for systems that lose energy, posed with starting data in place of fixed end points, was written down only in 2013 (Galley) and is still being developed. In quantum theory the sum over paths is well defined for particles and, with care, for fields; for gravity itself there is no agreed definition of a sum over geometries.`,
          primary: [
            'Hamilton, Philosophical Transactions of the Royal Society 124, 247 (1834)',
            'Noether, Nachrichten der Gesellschaft der Wissenschaften zu Göttingen, Math.-phys. Klasse, 235 (1918)',
            'Feynman, Reviews of Modern Physics 20, 367 (1948)',
            'Gray and Taylor, American Journal of Physics 75, 434 (2007)',
            'Galley, Physical Review Letters 110, 174301 (2013)'
          ]
        }
      },
      data: function (p) {
        var g = p.g, St = action(g, 0, 0), R = rowsOf(13, 41, 3);
        for (var i = 0; i <= 40; i++) { R[i][0] = (i - 20) / 10; R[i][1] = action(g, R[i][0], p.wiggle); R[i][2] = St; }
        return { title: 'Action against bend', cols: ['bend a1 (m)', 'action of the trial path (J·s)', 'action of the real path (J·s)'], rows: R };
      }
    });
  })();

  // ───────────────────────── 14. Chaos ─────────────────────────
  (function () {
    var G = 9.81, L = 1.5, M = 1;      // m/s², m, kg: both arms and both bobs alike
    var PIV = 4.6;                     // m, height of the pivot
    var H_MAX = 1 / 1000;              // s, largest RK4 step
    var DT_S = 0.05, NSAMP = 3600;     // one separation sample every 0.05 s, three minutes of them
    var KV = 0.1, ZB = 0.18, ZGH = -0.24;   // ZGH: depth of the old model's ghost, behind both pendulums
    var A = new Float64Array(4), B = new Float64Array(4);   // [θ₁, θ₂, ω₁, ω₂], angles from straight down
    var k1 = new Float64Array(4), k2 = new Float64Array(4), k3 = new Float64Array(4), k4 = new Float64Array(4), tmp = new Float64Array(4);
    var ts = new Float32Array(NSAMP), ls = new Float32Array(NSAMP);
    var s = {
      angle: NaN, k: NaN, T: 0, E0: 0, Eref: 1, drift: 0, sT: 0, n: 0, t1: -1,
      frozen: false, sx: 0, sy: 0, sxx: 0, sxy: 0, cnt: 0, lam: NaN, icpt: 0, tFit: 0,
      sep: 0, d2: 0, trace: true, frame: 0
    };
    var pa, pb, trA, trB, arrA, arrB, lblA, lblB, lblSep;
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var fitX = [0, 0], fitY = [0, 0];

    // The old model's ghost (island 4): the same double pendulum with its lower arm locked straight, a rigid rod carrying
    // bob 1 (m1 = M) at l1 = L and bob 2 (m2 = M) at l1 + l2 = 2L from the pivot. A compound pendulum: torque
    // −g·(m1·l1 + m2·(l1+l2))·sin θ, moment of inertia m1·l1² + m2·(l1+l2)², so
    // θ'' = −g·(m1·l1 + m2·(l1+l2)) / (m1·l1² + m2·(l1+l2)²) · sin θ = −(3g / 5L)·sin θ = −3.924 s⁻²·sin θ here.
    var GH_K = G * (M * L + M * 2 * L) / (M * L * L + M * 4 * L * L);   // s⁻²
    var GQ = new Float64Array(2);      // [θ, ω] of the single pendulum
    var gh, ghArm, lblGh;

    var controls = [
      { key: 'k', label: 'First difference, power of ten', plain: 'Starting gap between the two', lvl: 1, hardMin: -12, hardMax: -1, min: -6, max: -2, step: 1, value: -4, unit: '(10ᵏ rad)' },
      { key: 'angle', label: 'Release angle of both arms', lvl: 1, hardMin: 1, hardMax: 179, min: 20, max: 170, step: 1, value: 120, unit: '°' },
      { key: 'trace', label: 'Trails of the lower bobs', plain: 'Show the trails', lvl: 2, type: 'toggle', value: true },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];

    // One RK4 step of the single pendulum, full sin θ; no allocation.
    function rk4Ghost(h) {
      var t0 = GQ[0], w0 = GQ[1];
      var a1 = -GH_K * Math.sin(t0);
      var t2 = t0 + 0.5 * h * w0, w2 = w0 + 0.5 * h * a1, a2 = -GH_K * Math.sin(t2);
      var t3 = t0 + 0.5 * h * w2, w3 = w0 + 0.5 * h * a2, a3 = -GH_K * Math.sin(t3);
      var t4 = t0 + h * w3, w4 = w0 + h * a3, a4 = -GH_K * Math.sin(t4);
      GQ[0] = t0 + h / 6 * (w0 + 2 * w2 + 2 * w3 + w4);
      GQ[1] = w0 + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
    }
    function poseGhost() {
      var th = GQ[0];
      ghArm.rotation.z = th;
      lblGh.position.set(2 * L * Math.sin(th) + (Math.sin(th) >= 0 ? 0.95 : -0.95), PIV - 2 * L * Math.cos(th) - 0.2, ZGH);
    }

    // The full equations of motion for equal masses and equal arms, solved for the two angular accelerations.
    function deriv(q, out) {
      var d = q[0] - q[1], sd = Math.sin(d), cd = Math.cos(d);
      var den = L * (3 - Math.cos(2 * d));
      out[0] = q[2];
      out[1] = q[3];
      out[2] = (-3 * G * Math.sin(q[0]) - G * Math.sin(q[0] - 2 * q[1]) - 2 * sd * L * (q[3] * q[3] + q[2] * q[2] * cd)) / den;
      out[3] = 2 * sd * (2 * L * q[2] * q[2] + 2 * G * Math.cos(q[0]) + L * q[3] * q[3] * cd) / den;
    }
    function rk4(q, h) {
      var i;
      deriv(q, k1);
      for (i = 0; i < 4; i++) tmp[i] = q[i] + 0.5 * h * k1[i];
      deriv(tmp, k2);
      for (i = 0; i < 4; i++) tmp[i] = q[i] + 0.5 * h * k2[i];
      deriv(tmp, k3);
      for (i = 0; i < 4; i++) tmp[i] = q[i] + h * k3[i];
      deriv(tmp, k4);
      for (i = 0; i < 4; i++) q[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
    function energy(q) {
      return M * L * L * (q[2] * q[2] + 0.5 * q[3] * q[3] + q[2] * q[3] * Math.cos(q[0] - q[1]))
        - M * G * L * (2 * Math.cos(q[0]) + Math.cos(q[1]));
    }
    function wrap(a) {
      a = a % TAU;
      return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;
    }
    function measure() {
      var d1 = wrap(B[0] - A[0]), d2 = wrap(B[1] - A[1]);
      s.sep = Math.sqrt(d1 * d1 + d2 * d2);
      s.d2 = Math.abs(d2);
    }
    function sample() {
      var sep = Math.max(s.sep, 1e-12);
      if (s.n < NSAMP) { ts[s.n] = s.T; ls[s.n] = Math.log(sep) / Math.LN10; s.n++; }
      if (s.frozen) return;
      if (sep >= 0.5) { s.frozen = true; return; }
      var y = Math.log(sep);
      s.sx += s.T; s.sy += y; s.sxx += s.T * s.T; s.sxy += s.T * y; s.cnt++;
      s.tFit = s.T;
      var den = s.cnt * s.sxx - s.sx * s.sx;
      if (s.cnt >= 2 && den > 0) {
        s.lam = (s.cnt * s.sxy - s.sx * s.sy) / den;
        s.icpt = (s.sy - s.lam * s.sx) / s.cnt;
      }
    }

    function pose(pd, q, arr, lbl) {
      var s1 = Math.sin(q[0]), c1 = Math.cos(q[0]), s2 = Math.sin(q[1]), c2 = Math.cos(q[1]);
      var x1 = L * s1, y1 = PIV - L * c1, x2 = x1 + L * s2, y2 = y1 - L * c2;
      pd.arm1.rotation.z = q[0];
      pd.arm2.position.set(x1, y1, pd.z);
      pd.arm2.rotation.z = q[1];
      pd.bob1.position.set(x1, y1, pd.z);
      pd.bob2.position.set(x2, y2, pd.z);
      v.set(L * (q[2] * c1 + q[3] * c2) * KV, L * (q[2] * s1 + q[3] * s2) * KV, 0);
      arr.setVec(pd.bob2.position, v);
      lbl.position.set(x2 + (pd.z > 0 ? 0.36 : -0.36), y2 - 0.3, pd.z);
    }
    function draw() {
      pose(pa, A, arrA, lblA);
      pose(pb, B, arrB, lblB);
      if (s.frame % 6 === 0) lblSep.setText('Lower arms apart: ' + sci(s.d2) + ' rad');
    }

    function reset(p) {
      var a = p.angle * DEG, d0 = Math.pow(10, p.k);
      s.angle = p.angle; s.k = p.k; s.trace = !!p.trace;
      A[0] = a; A[1] = a; A[2] = 0; A[3] = 0;
      B[0] = a + d0; B[1] = a + d0; B[2] = 0; B[3] = 0;
      s.T = 0; s.sT = 0; s.n = 0; s.t1 = -1; s.frame = 0;
      s.frozen = false; s.sx = s.sy = s.sxx = s.sxy = 0; s.cnt = 0; s.lam = NaN; s.icpt = 0; s.tFit = 0;
      s.E0 = energy(A);
      s.Eref = s.E0 + 3 * M * G * L;     // energy above hanging at rest: the natural scale for the drift
      s.drift = 0;
      GQ[0] = a; GQ[1] = 0;              // the ghost: released from the upper arm's angle, at rest
      gh.visible = !!p.ghost;
      poseGhost();
      trA.clear(); trB.clear();
      measure();
      sample();
      draw();
    }

    function makePendulum(hex, z) {
      var mat = PW.mat(hex, { emissive: 0.35, rough: 0.45 });
      var rod = PW.mat(hex, { emissive: 0.15, rough: 0.5, metal: 0.4 });
      var geo = new THREE.CylinderGeometry(0.035, 0.035, L, 8);
      geo.translate(0, -L / 2, 0);
      var pd = { z: z };
      pd.arm1 = new THREE.Mesh(geo, rod);
      pd.arm1.position.set(0, PIV, z);
      pd.arm2 = new THREE.Mesh(geo, rod);
      pd.bob1 = ball(0.15, mat);
      pd.bob2 = ball(0.17, mat);
      return pd;
    }

    PW.addStation({
      n: 14,
      title: 'Chaos',
      hook: 'How alike must two starts be for two pendulums to stay together?',
      tagline: 'Small change, different future',
      level: 'Second-year university',
      law: 'δ(t) ≈ δ₀·e^(λt)',
      text: 'Two double pendulums start almost exactly alike. The difference is far too small to see. They swing together for a while, then go completely different ways. The graph shows the gap growing by the same factor every second.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Make the starting gap as small as it goes. Then wait and watch the two.',
          done: function () { return s.k <= -6 && s.t1 >= 0; },
          win: 'Even a gap far too small to see grows until the two go different ways.' },
        { ask: 'Now lower the release angle below 60° and watch for 15 seconds.',
          done: function () { return s.angle <= 60 && s.T >= 15 && s.t1 < 0; },
          win: 'Gentle swings stay side by side. Only wild swings blow a tiny gap up.' }
      ],
      bet: {
        options: ['Alike to the eye', 'Exactly alike', 'Alike to a hair'],
        right: 1,
        miss: 'Many expect a gap too small to see to stay small. In a wild swing it grows every second until the two part.',
        after: 1
      },
      notYet: 'Can the number of animals in a forest jump about as wildly as these pendulums, never settling into a pattern?',
      notYetAt: 49,
      // No tasks. Prediction: the rule "a start 100 times closer adds the same delay" does not hold in this island's
      // numbers. Time until 1 rad apart at 120°, first gap 10⁻² to 10⁻⁶ rad: 6.9, 9.2, 11.8, 13.1, 13.6 s; from the
      // first and the third the rule gives 16.7 s for the last, 23 % off (150°: 3.4, 5.2, 10.8, 10.9, 12.7 s).
      // Boundary: the ghost is the locked joint, and released like this (both arms at one angle) the real joint bends
      // at once at every angle, so there is no range where the old model is good enough to find the end of.
      // Anchor of the why: the default run, 11.8 s on "Time until 1 rad apart", λ = 0.79 per s once the fit stops,
      // so e^0.79 = 2.2 times a second; energy drift "under 0.0001 %". Question and options are kept to one or two
      // lines each: with no task box the why sits above the controls, and the first slider must stay in view.
      why: {
        q: 'Released at 120°, a gap of 0.0001 rad grows to 1 rad in about 12 s. Why?',
        options: [
          'The second starts higher, with more energy',
          'Each second multiplies the gap again',
          'Rounding errors in the computer pile up'
        ],
        answer: 1,
        because: [
          'True, and with the joint locked that small extra would stay small: see the old model. A little more energy alone cannot make a gap grow ten thousand times.',
          'Yes. The gap is multiplied, not added to: about 2.2 times each second here (λ = 0.79 per s). Twelve seconds of that turn 0.0001 rad into 1 rad.',
          'It is not the arithmetic: both pendulums take identical steps and the energy drift stays under 0.0001 %. The equations themselves stretch the gap.'
        ]
      },
      sweep: false,                    // every row is a moment of a chaotic run, or a fit still being made at 4 s
      ghost: {
        of: 4,
        text: 'The pale pendulum is the same arm with its joint locked. Its energy alone fixes its swing, so it repeats for ever and two copies would stay together. Free the joint and energy is no longer enough.'
      },
      build: function (g) {
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.1 });
        var steel = PW.mat(C.steel, { rough: 0.45, metal: 0.5 });
        var base = box(2.6, 0.2, 1.5, dark);
        base.position.set(0, 0.1, -0.75);
        var post = box(0.24, PIV + 0.45, 0.24, dark);
        post.position.set(0, (PIV + 0.45) / 2, -1.1);
        var brace = box(0.12, 2.0, 0.12, dark);
        brace.position.set(0, 0.85, -0.65);
        brace.rotation.x = -0.5;
        var axleGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.5, 12);
        axleGeo.rotateX(Math.PI / 2);
        var axle = new THREE.Mesh(axleGeo, steel);
        axle.position.set(0, PIV, -0.42);
        var hub = ball(0.1, steel);
        hub.position.set(0, PIV, ZB + 0.06);
        g.add(base, post, brace, axle, hub);

        // Angle dial behind the pendulums: 0° is straight down.
        var flat = [], i;
        circleInto(flat, 0, PIV, -0.5, 2 * L, 'xy', 96);
        circleInto(flat, 0, PIV, -0.5, L, 'xy', 64);
        for (i = 0; i < 12; i++) {
          var a = i * 30 * DEG, r0 = 2 * L - 0.12, r1 = 2 * L + 0.12;
          flat.push(Math.sin(a) * r0, PIV - Math.cos(a) * r0, -0.5, Math.sin(a) * r1, PIV - Math.cos(a) * r1, -0.5);
        }
        g.add(segs(flat, C.steel, 0.35));
        [['0°', 0], ['90°', 90], ['180°', 180], ['−90°', -90]].forEach(function (e) {
          var rr = 2 * L + (e[1] === 180 ? 0.24 : 0.42), aa = e[1] * DEG;
          var dl = PW.label(e[0], { h: 0.24, color: css(C.steel) });
          dl.position.set(Math.sin(aa) * rr, PIV - Math.cos(aa) * rr, -0.5);
          g.add(dl);
        });

        trA = PW.trail(C.amber, 520);
        trB = PW.trail(C.sky, 520);
        g.add(trA.object, trB.object);
        pa = makePendulum(C.amber, 0);
        pb = makePendulum(C.sky, ZB);
        g.add(pa.arm1, pa.arm2, pa.bob1, pa.bob2, pb.arm1, pb.arm2, pb.bob1, pb.bob2);
        arrA = PW.arrow(C.amber);
        arrB = PW.arrow(C.sky);
        g.add(arrA, arrB);
        lblA = PW.label('1', { h: 0.26, color: css(C.amber) });
        lblB = PW.label('2', { h: 0.26, color: css(C.sky) });
        lblSep = PW.label('Lower arms apart', { h: 0.3 });
        lblSep.position.set(0, 0.62, 0.9);
        g.add(lblA, lblB, lblSep);
        this.anchors = { bobA: pa.bob2, bobB: pb.bob2, base: base };   // voyage: what travels on
        // Hands on the scene: the amber lower bob. Both arms start straight at the release angle, so the bob starts
        // 2L out from the pivot; in the hand both pendulums wait there, and letting go is the release.
        this.handles = [
          { key: 'angle', hold: true, ride: pa.bob2,
            at: function (a) { return [2 * L * Math.sin(a * DEG), PIV - 2 * L * Math.cos(a * DEG), 0]; } }
        ];

        // The old model's ghost: pale dashed rod with both bobs on it, locked straight; hidden unless the toggle is on.
        gh = new THREE.Group();
        gh.visible = false;
        ghArm = new THREE.Group();
        ghArm.position.set(0, PIV, ZGH);
        var rodGeo = new THREE.BufferGeometry();
        rodGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, -2 * L, 0]), 3));
        var ghRod = new THREE.Line(rodGeo, new THREE.LineDashedMaterial({
          color: C.paper, dashSize: 0.14, gapSize: 0.1, transparent: true, opacity: 0.9
        }));
        ghRod.computeLineDistances();
        var ghMat = PW.mat(C.paper, { emissive: 0.25, rough: 0.6, opacity: 0.4 });
        ghMat.depthWrite = false;
        var ghBob1 = ball(0.15, ghMat), ghBob2 = ball(0.17, ghMat);
        ghBob1.position.set(0, -L, 0);
        ghBob2.position.set(0, -2 * L, 0);
        ghArm.add(ghRod, ghBob1, ghBob2);
        lblGh = PW.label('single pendulum', { h: 0.22, color: css(C.paper) });
        gh.add(ghArm, lblGh);
        g.add(gh);

        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (p.angle !== s.angle || p.k !== s.k) { reset(p); return; }
        if (!p.trace && s.trace) { trA.clear(); trB.clear(); }
        s.trace = !!p.trace;
        gh.visible = !!p.ghost;
        if (!(dt > 0)) { draw(); return; }
        var n = Math.ceil(dt / H_MAX), h = dt / n;
        for (var i = 0; i < n; i++) { rk4(A, h); rk4(B, h); rk4Ghost(h); }
        poseGhost();
        s.T += dt;
        s.drift = (energy(A) - s.E0) / s.Eref;
        measure();
        if (s.t1 < 0 && s.d2 >= 1) s.t1 = s.T;
        s.sT += dt;
        if (s.sT >= DT_S) { s.sT -= DT_S; sample(); }
        s.frame++;
        draw();
        if (s.trace && (s.frame & 1) === 0) {
          trA.push(pa.bob2.position);
          trB.push(pb.bob2.position);
        }
      },
      readout: function () {
        return [
          ['Lower arms apart now', sci(s.d2) + ' rad'],
          ['Time until 1 rad apart', s.t1 >= 0 ? fmt(s.t1, 1) + ' s' : 'not yet (' + fmt(s.T, 0) + ' s so far)'],
          ['Growth rate λ (fit)', s.cnt >= 20 && isFinite(s.lam) ? fmt(s.lam, 2) + ' per s' : 'measuring…'],
          ['Energy drift', driftText(s.drift)]
        ];
      },
      panel: {
        title: 'Separation, log scale',
        draw: function (ctx, w, h) {
          var xmax = Math.max(20, 10 * Math.ceil(s.T / 10));
          var ymin = s.k - 1, ymax = 1;
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: xmax, ymin: ymin, ymax: ymax,
            xLabel: 'time (s)', yLabel: 'log₁₀ of separation (rad)', xTicks: 4, yTicks: Math.round(ymax - ymin)
          });
          dash(ctx, ax.X(0), ax.Y(Math.log(0.5) / Math.LN10), ax.X(xmax), ax.Y(Math.log(0.5) / Math.LN10), css(C.steel));
          note(ctx, '0.5 rad: fit stops', ax.X(xmax) - 4, ax.Y(Math.log(0.5) / Math.LN10) + 12, css(C.steel), 'right');
          if (s.n > 1) PW.plotLine(ctx, ax, ts.subarray(0, s.n), ls.subarray(0, s.n), css(C.sky), 1.5);
          if (s.cnt >= 20 && isFinite(s.lam)) {
            fitX[0] = 0; fitY[0] = s.icpt / Math.LN10;
            fitX[1] = s.tFit; fitY[1] = (s.icpt + s.lam * s.tFit) / Math.LN10;
            PW.plotLine(ctx, ax, fitX, fitY, css(C.amber), 2);
            note(ctx, 'fit: λ = ' + fmt(s.lam, 2) + ' per s', ax.X(0) + 6, ax.Y(ymax) + 14, css(C.amber));
          }
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`L = m l^2\dot\theta_1^2 + \tfrac12 m l^2\dot\theta_2^2 + m l^2\dot\theta_1\dot\theta_2\cos(\theta_1-\theta_2) + 2 m g l\cos\theta_1 + m g l\cos\theta_2`,
            note: 'The Lagrangian of a double pendulum with equal arms l and equal bobs m. Angles are measured from straight down.' },
          { tex: String.raw`\begin{aligned} 2\ddot\theta_1 + \ddot\theta_2\cos\Delta + \dot\theta_2^2\sin\Delta + \frac{2g}{l}\sin\theta_1 &= 0 \\ \ddot\theta_2 + \ddot\theta_1\cos\Delta - \dot\theta_1^2\sin\Delta + \frac{g}{l}\sin\theta_2 &= 0 \end{aligned} \qquad \Delta = \theta_1-\theta_2`,
            note: 'The two equations of motion. Each arm pulls on the other, and the pull depends on the angle between them.' },
          { tex: String.raw`\omega_\pm^2 = \left(2 \pm \sqrt2\right)\frac{g}{l}, \qquad \frac{\theta_2}{\theta_1} = \mp\sqrt2`,
            note: 'At small angles there are two normal modes: a slow one with the arms swinging together and a fast one with them opposed.' },
          { tex: String.raw`\delta(t) \approx \delta_0\,e^{\lambda t}`,
            note: 'In chaotic motion the gap between two nearby starts grows exponentially. λ is the largest Lyapunov exponent.' },
          { tex: String.raw`t_{\text{horizon}} \approx \frac{1}{\lambda}\,\ln\frac{\Delta}{\delta_0}`,
            note: 'How long a forecast stays within a tolerance Δ when the start is known to within δ₀.' }
        ],
        derive: [
          String.raw`Use the two angles as coordinates. The upper bob is at \(l(\sin\theta_1, -\cos\theta_1)\) and the lower bob is a further \(l(\sin\theta_2, -\cos\theta_2)\) along. Differentiate to get the speeds, then form \(L = T - V\).`,
          String.raw`The Euler–Lagrange equations \(\frac{d}{dt}\frac{\partial L}{\partial\dot\theta_i} = \frac{\partial L}{\partial\theta_i}\) give the two coupled equations above. They are nonlinear: sines of the angles, and products such as \(\dot\theta_2^2\sin\Delta\). The station solves them for \(\ddot\theta_1, \ddot\theta_2\) and steps them with fourth-order Runge–Kutta, 1 ms at a time.`,
          String.raw`For small swings put \(\sin\theta\approx\theta\), \(\cos\Delta\approx 1\) and drop the squared speeds. The equations become linear. Trying \(\theta_i = A_i\cos\omega t\) gives \(\omega^4 - 4\frac{g}{l}\omega^2 + 2\frac{g^2}{l^2} = 0\), so \(\omega^2 = (2\pm\sqrt2)\,g/l\). The motion is a sum of two steady modes. Two nearby starts stay nearby: this is regular motion.`,
          String.raw`For large swings follow the small difference \(\boldsymbol\delta\) between two runs. It obeys a linear equation \(\dot{\boldsymbol\delta} = J(t)\,\boldsymbol\delta\), where \(J\) depends on where the pendulum is. Near the upright positions \(J\) stretches \(\boldsymbol\delta\). Averaged over the motion the stretching wins and \(|\boldsymbol\delta|\) grows like \(e^{\lambda t}\).`,
          String.raw`Energy is conserved the whole time. That only confines the state \((\theta_1,\theta_2,\dot\theta_1,\dot\theta_2)\) to a three-dimensional surface in a four-dimensional space. Regular motion needs as many conserved quantities as coordinates, here two. The double pendulum has only one, so paths are free to stretch and fold on that surface.`,
          String.raw`The station measures \(\delta = \sqrt{\Delta\theta_1^2 + \Delta\theta_2^2}\) twenty times a second and fits a straight line to \(\ln\delta\) while \(\delta < 0.5\) rad. The slope is \(\lambda\). It is a finite-time estimate, so it changes a little with the start. Beyond about 1 rad the gap cannot grow further: the angles only go round.`,
          String.raw`Set \(\delta_0 e^{\lambda t} = \Delta\) to get the forecast horizon \(t \approx \frac{1}{\lambda}\ln(\Delta/\delta_0)\). Measuring the start 100 times better adds only \(\ln(100)/\lambda \approx 4.6/\lambda\) seconds. The rules are exact, yet the far future cannot be computed in practice.`
        ],
        tryIt: [
          'Keep 120° and 10⁻⁴ rad. Expected: the two pendulums look like one for about ten seconds, then split within a swing or two. The graph climbs in a rough straight line: exponential growth.',
          'Set the release angle to 20°. Expected: the pendulums stay together for as long as you watch. The graph stays nearly flat and λ is close to zero. Small swings are regular, not chaotic.',
          'At 120°, step the first difference from 10⁻² to 10⁻⁴ to 10⁻⁶ rad. Expected: each step makes the start 100 times closer but delays the split by only a few seconds.',
          'Set 170° and watch the energy drift. Expected: the split comes within about 6 seconds while the drift stays far below 0.001 %. The chaos is in the physics, not in the arithmetic.'
        ],
        facts: [
          'Edward Lorenz found sensitive dependence in a small weather model and published it in 1963.',
          'Henri Poincaré met the same behaviour in the three-body problem; his prize memoir appeared in 1890.',
          'Jacques Laskar showed in 1989 that the inner Solar System is chaotic, with a Lyapunov time of about 5 million years.'
        ],
        refs: [
          'Strogatz, Nonlinear Dynamics and Chaos',
          'Taylor, Classical Mechanics, ch. 12 (Nonlinear Mechanics and Chaos)',
          'Goldstein, Poole and Safko, Classical Mechanics'
        ],
        hood: {
          model: String.raw`Two identical double pendulums: arms \(l = 1.5\) m, bobs \(m = 1\) kg, \(g = 9.81\ \mathrm{m/s^2}\), rigid massless arms, no friction. State \((\theta_1,\theta_2,\omega_1,\omega_2)\), angles from straight down, \(\Delta = \theta_1-\theta_2\). The code uses the equations solved for the accelerations: \(\dot\omega_1 = [-3g\sin\theta_1 - g\sin(\theta_1-2\theta_2) - 2l\sin\Delta\,(\omega_2^2+\omega_1^2\cos\Delta)]/[l(3-\cos2\Delta)]\) and \(\dot\omega_2 = 2\sin\Delta\,[2l\omega_1^2 + 2g\cos\theta_1 + l\omega_2^2\cos\Delta]/[l(3-\cos2\Delta)]\). Pendulum 1 starts at rest with both arms at the release angle; pendulum 2 has both angles larger by \(\delta_0 = 10^k\) rad.`,
          method: String.raw`Classical fourth-order Runge–Kutta in double precision. Each frame is cut into equal substeps of at most 1 ms, so about 1,000 steps per second, and the motion runs in real time. Both pendulums take identical steps. Nothing is clamped or rescaled and no random numbers are used. Moving either slider restarts both from rest. The pale single pendulum of "Show the old model" is the same arm with its joint locked, 1 kg at 1.5 m and 1 kg at 3 m on one rigid rod, so \(\ddot\theta = -\frac{3g}{5l}\sin\theta = -3.924\ \mathrm{s^{-2}}\sin\theta\); it starts at rest at the release angle, takes the same RK4 substeps of at most 1 ms, and is stepped whether shown or not.`,
          observables: String.raw`Every 0.05 s the code takes \(\delta = \sqrt{\Delta\theta_1^2+\Delta\theta_2^2}\), each difference wrapped into \((-\pi,\pi]\), and stores \(\log_{10}\delta\) with a floor of \(10^{-12}\); the graph is that series, at most 3,600 samples. λ is the slope of a running least-squares line through \(\ln\delta\) against \(t\), over every sample from \(t = 0\) until \(\delta\) first reaches 0.5 rad; then it is frozen. It is shown after 20 samples. "Lower arms apart" is \(|\Delta\theta_2|\), wrapped; the 1 rad time is its first crossing. Energy drift is the change in the energy of pendulum 1 divided by its energy above hanging at rest.`,
          units: String.raw`SI and real time, with no scaling. The velocity arrows on the lower bobs are 0.1 m per m/s. The trails take a point every second frame.`,
          limits: String.raw`λ here is a finite-time slope along one trajectory, start-up included. It is not the Lyapunov exponent proper, which is a long-time average found by rescaling the gap again and again (Benettin and others 1980), and it changes with the release angle. Below about 60° the two runs do not part in minutes of watching, and the fit only averages slow growth that is not exponential. After the runs part, each is still a fair sample of the motion, but neither is the true future of its start: rounding at \(10^{-16}\) is amplified in the same way. No friction, no air, no bending of the arms.`,
          open: String.raw`How far ahead can weather be forecast at best? Lorenz argued in 1969 for a limit of about two weeks however good the starting data; high-resolution experiments put it near that figure (Zhang and others 2019) and the question is still studied. For the Solar System, 1 % of 2,501 simulated futures let Mercury's orbit grow so stretched that collisions become possible within 5 billion years (Laskar and Gastineau 2009): the fate is known only as odds.`,
          primary: [
            'Poincaré, Acta Mathematica 13, 1 (1890)',
            'Lorenz, Journal of the Atmospheric Sciences 20, 130 (1963)',
            'Laskar, Nature 338, 237 (1989)',
            'Laskar and Gastineau, Nature 459, 817 (2009)',
            'Zhang and others, Journal of the Atmospheric Sciences 76, 1077 (2019)'
          ]
        }
      },
      data: function () {
        var stride = Math.max(1, Math.ceil(s.n / 1800)), m = Math.ceil(s.n / stride), R = rowsOf(14, m, 2);
        for (var i = 0, j = 0; j < m; i += stride, j++) { R[j][0] = Math.round(ts[i] * 100) / 100; R[j][1] = Math.round(ls[i] * 1e4) / 1e4; }
        return { title: 'Separation of the two pendulums', cols: ['t (s)', 'log10 of the separation (rad)'], rows: R };
      }
    });
  })();

  // ───────────────────────── 15. Normal modes ─────────────────────────
  (function () {
    var W0 = 3;                        // rad/s, √(κ/M)
    var LEN = 10, X0 = -LEN / 2;       // m, wall to wall
    var NMAX = 20, YC = 3.3;           // most masses (the slider stops at 12; 20 can be typed), height of the chain at rest
    var ZIG = 12, ZAMP = 0.1;          // segments per spring, half width of the zigzag
    var KV = 0.16;                     // scene metres of arrow per m/s
    var A_MODE = 0.9, A_PLUCK = 1.15, V_HIT = 4.5;   // m, m, m/s
    var NE = 81;
    var Am = new Float64Array(NMAX + 1), Bm = new Float64Array(NMAX + 1), Wm = new Float64Array(NMAX + 1);
    var amp = new Float64Array(NMAX + 1);
    var SH = new Float64Array((NMAX + 2) * (NMAX + 1));   // sin(j·m·π/(N+1))
    var y = new Float64Array(NMAX + 2), vel = new Float64Array(NMAX + 2);
    var y0 = new Float64Array(NMAX + 2), v0 = new Float64Array(NMAX + 2);
    var s = { N: 0, start: '', mode: 0, T: 0, dom: 1, a: 1, ampMax: 1 };
    var chain, envA, envB, masses = [], arrows = [], lamBar, lamEnd, lblLam, lblA, lblMode;
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var cx = new Float64Array(61), cy = new Float64Array(61), lineX = [0, 0], lineY = [0, 0];

    var controls = [
      { key: 'N', label: 'Number of masses', plain: 'How many weights', lvl: 1, hardMax: 20, min: 2, max: 12, step: 1, value: 6, unit: '' },
      { key: 'start', label: 'Start', lvl: 1, type: 'select', value: 'mode', options: [
        { value: 'mode', label: 'One mode' },
        { value: 'pluck', label: 'Pluck the middle' },
        { value: 'hit', label: 'Hit one mass' }
      ] },
      { key: 'mode', label: 'Mode number (at most the number of masses)', plain: 'Which pattern', lvl: 1, when: { start: 'mode' }, hardMax: 20, min: 1, max: 12, step: 1, value: 1, unit: '' }
    ];

    function kOf(m) { return m * Math.PI / LEN; }               // (N+1)·a = LEN
    // Mode m's frequency over that of the straight line ω = ω₀·a·k of the graph (a smooth string); 1 for long waves.
    function stringShare(m) { return Wm[m] / (W0 * s.a * kOf(m)); }
    function evaluate(t) {
      var N = s.N, j, m, row;
      for (j = 1; j <= N; j++) { y[j] = 0; vel[j] = 0; }
      for (m = 1; m <= N; m++) {
        if (amp[m] === 0) continue;
        var c = Math.cos(Wm[m] * t), sn = Math.sin(Wm[m] * t);
        var q = Am[m] * c + Bm[m] * sn, qd = (-Am[m] * sn + Bm[m] * c) * Wm[m];
        for (j = 1; j <= N; j++) {
          row = SH[j * (NMAX + 1) + m];
          y[j] += q * row;
          vel[j] += qd * row;
        }
      }
      y[0] = 0; y[N + 1] = 0;
    }

    function draw() {
      var N = s.N, a = s.a, pos = chain.geometry.attributes.position, j, q, idx = 0;
      for (j = 0; j <= N; j++) {
        var xa = X0 + j * a, ya = YC + y[j], xb = xa + a, yb = YC + y[j + 1];
        var dx = xb - xa, dy = yb - ya, len = Math.sqrt(dx * dx + dy * dy) || 1;
        var nx = -dy / len * ZAMP, ny = dx / len * ZAMP;
        for (q = 0; q < ZIG; q++) {
          var f = q / ZIG, side = (q < 2 || q > ZIG - 2) ? 0 : (q & 1) ? 1 : -1;
          pos.setXYZ(idx++, xa + dx * f + nx * side, ya + dy * f + ny * side, 0);
        }
      }
      pos.setXYZ(idx++, X0 + LEN, YC, 0);
      pos.needsUpdate = true;
      for (j = 1; j <= N; j++) {
        masses[j].position.set(X0 + j * a, YC + y[j], 0);
        arrows[j].setVec(masses[j].position, v.set(0, vel[j] * KV, 0));
      }
    }

    function nOf(p) { return clamp(Math.round(p.N) || 2, 2, NMAX); }
    function startOf(p) { return p.start === 'pluck' || p.start === 'hit' ? p.start : 'mode'; }
    function modeOf(p) { return clamp(Math.round(p.mode) || 1, 1, nOf(p)); }

    function configure(p) {
      var N = nOf(p), start = startOf(p), md = modeOf(p), j, m;
      s.N = N; s.start = start; s.mode = md; s.a = LEN / (N + 1); s.T = 0;
      for (m = 1; m <= NMAX; m++) { Am[m] = 0; Bm[m] = 0; amp[m] = 0; Wm[m] = 0; }
      for (m = 1; m <= N; m++) {
        Wm[m] = 2 * W0 * Math.sin(m * Math.PI / (2 * (N + 1)));
        for (j = 1; j <= N; j++) SH[j * (NMAX + 1) + m] = Math.sin(j * m * Math.PI / (N + 1));
      }
      if (start === 'mode') {
        Am[md] = A_MODE;
      } else {
        // Project the starting shape and the starting velocities onto the modes.
        for (j = 1; j <= N; j++) {
          y0[j] = start === 'pluck' ? A_PLUCK * (1 - Math.abs(2 * j / (N + 1) - 1)) : 0;
          v0[j] = start === 'hit' && j === 1 ? V_HIT : 0;
        }
        for (m = 1; m <= N; m++) {
          var sa = 0, sb = 0;
          for (j = 1; j <= N; j++) {
            sa += y0[j] * SH[j * (NMAX + 1) + m];
            sb += v0[j] * SH[j * (NMAX + 1) + m];
          }
          Am[m] = 2 * sa / (N + 1);
          Bm[m] = 2 * sb / ((N + 1) * Wm[m]);
          if (Math.abs(Am[m]) < 1e-12) Am[m] = 0;
        }
      }
      s.dom = 1; s.ampMax = 0;
      for (m = 1; m <= N; m++) {
        amp[m] = Math.sqrt(Am[m] * Am[m] + Bm[m] * Bm[m]);
        if (amp[m] > s.ampMax + 1e-9) { s.ampMax = amp[m]; s.dom = m; }
      }
      if (!(s.ampMax > 0)) s.ampMax = 1;

      // Past twelve masses the balls would touch and hide the springs: they shrink with the spacing.
      var ballK = Math.min(1, s.a / (10 / 13));
      for (j = 1; j <= NMAX; j++) {
        masses[j].visible = j <= N;
        masses[j].scale.setScalar(ballK);
        if (j > N) arrows[j].visible = false;
      }
      chain.geometry.setDrawRange(0, (N + 1) * ZIG + 1);
      var kd = kOf(s.dom), ea = envA.geometry.attributes.position, eb = envB.geometry.attributes.position;
      for (j = 0; j < NE; j++) {
        var x = j / (NE - 1) * LEN, e = amp[s.dom] * Math.sin(kd * x);
        ea.setXYZ(j, X0 + x, YC + e, -0.03);
        eb.setXYZ(j, X0 + x, YC - e, -0.03);
      }
      ea.needsUpdate = true; eb.needsUpdate = true;

      var lam = 2 * LEN / s.dom, shown = Math.min(lam, LEN);
      lamBar.scale.x = shown;
      lamBar.position.x = X0 + shown / 2;
      lamEnd.position.x = X0 + shown;
      lblLam.setText(lam <= LEN ? 'λ = ' + fmt(lam) + ' m' : 'λ = ' + fmt(lam, 1) + ' m: only half of one wave fits');
      lblLam.position.x = X0 + shown / 2;
      lblA.setText('a = ' + fmt(s.a) + ' m');
      lblA.position.x = X0 + s.a * 0.5;
      lblMode.setText((start === 'mode' ? 'Mode ' : 'Strongest mode: ') + s.dom + ' of ' + N +
        ',  ' + fmt(Wm[s.dom] / TAU) + ' Hz');
      evaluate(0);
      draw();
    }

    PW.addStation({
      n: 15,
      title: 'Normal modes',
      hook: 'How many different dances can a row of weights on springs do?',
      tagline: 'Every motion is a sum',
      level: 'Second-year university',
      law: 'ω = 2ω₀·|sin(ka/2)|',
      text: 'Masses joined by springs have a few special patterns in which every mass keeps the same rhythm. These are the normal modes. Any other motion, a pluck or a hit, is several modes added together, each running at its own frequency.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Step "Which pattern" up one at a time. Find the last pattern that is new.',
          done: function () { return s.start === 'mode' && s.mode === s.N && s.T > 1; },
          win: 'There are exactly as many patterns as weights. In the last one, neighbours move opposite ways.' },
        { ask: 'Now choose "Pluck the middle" in Start and watch for a few seconds.',
          done: function () { return s.start === 'pluck' && s.T > 3; },
          win: 'A pluck is not a new dance. It is several of the patterns playing at once.' }
      ],
      bet: {
        options: ['One per weight', 'Just one or two', 'Endless different dances'],
        right: 0,
        miss: 'Many expect endless dances. A row has exactly one special pattern per weight; any other motion is a few of them at once.',
        after: 1
      },
      notYet: 'Atoms in a molecule are held together like weights on springs. Do they shake in a few patterns like these?',
      notYetAt: 32,
      tasks: [
        // No prediction here: ω = 2ω₀·sin(ka/2) is a sine, and where it is nearly straight the answer is only "m
        // times the lowest", which nothing wrong can be told from.
        // Boundary: where the smooth-string rule (the straight line ω = ω₀·a·k on the graph) stops being good enough.
        // stringShare(m) is the mode's frequency over the line's, from the numbers the graph draws. With 12 masses:
        // 0.915 for mode 6 (phase speed 2.11 m/s), 0.885 for mode 7 (2.04 m/s); the line is ω₀·a = 2.31 m/s.
        { text: 'With 12 masses, find the highest mode whose frequency is still within 10 % of the straight line on the graph, the rule for a smooth string.',
          hint: 'On the straight line every wave runs at ω₀·a = 2.31 m/s. Compare "Phase speed" on the readout: within 10 % means above 2.08 m/s.',
          done: function () {
            return s.N === 12 && s.start === 'mode' && s.T > 0.5 && stringShare(s.mode) >= 0.9 && (s.mode === s.N || stringShare(s.mode + 1) < 0.9);
          },
          // What is off, in the page's control names; the mode itself is the search.
          none: function () {
            return s.N !== 12 ? 'Set "Number of masses" to 12.'
              : s.start !== 'mode' ? 'Choose "One mode" in Start: a pluck or a hit is several modes at once.' : '';
          },
          at: { N: 12, start: 'mode', mode: 6 },
          say: 'Up to mode 6 the row of masses acts like a smooth string. Shorter waves feel the gaps between the masses and fall below the line.' }
      ],
      // Anchor: the default six masses. Readout: 0.212 Hz in mode 1, 0.931 Hz in mode 6 (4.4 times); wavelengths 20 m
      // and 3.33 m (6 times). Every mode is started with the amplitude A_MODE = 0.9 m.
      why: {
        q: 'With 6 masses, mode 1 swings at 0.212 Hz and mode 6 at 0.931 Hz. Why is mode 6 so much faster?',
        options: [
          'Neighbours move opposite ways, so each spring is stretched most',
          'Its wave is six times shorter, and short waves swing faster',
          'Its masses have a shorter way to go on each swing'
        ],
        answer: 0,
        because: [
          'Yes. In mode 1 neighbours move almost together and the springs hardly stretch. In mode 6 they move against each other: the hardest pull back, so the quickest swing.',
          'True, but it does not say why, and six times shorter gives only 4.4 times the rhythm. Look at what the springs between neighbours have to do.',
          'No: every mode here starts with the same height, 0.9 m. And for springs like these the rhythm does not depend on how far a mass swings.'
        ]
      },
      sweep: { rows: [1, 2, 3, 4] },   // frequency, wavelength and the two speeds; row 0 ("1 of 12") only echoes the mode slider
      explore: { title: 'Weights on springs' },
      build: function (g) {
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.12 });
        var j, flat = [], walls = [], feet = [];
        [-1, 1].forEach(function (sg) {
          var wall = box(0.3, 5.5, 1.6, dark);
          wall.position.set(sg * (LEN / 2 + 0.15), 2.75, 0);
          var foot = box(0.9, 0.16, 2.0, dark);
          foot.position.set(sg * (LEN / 2 + 0.15), 0.08, 0);
          var eye = ball(0.09, PW.mat(C.steel, { metal: 0.6, rough: 0.4 }));
          eye.position.set(sg * LEN / 2, YC, 0);
          g.add(wall, foot, eye);
          walls.push(wall); feet.push(foot);
        });

        // Rest line, ground ruler in metres.
        flat.push(X0, YC, -0.05, X0 + LEN, YC, -0.05);
        for (j = 0; j <= LEN; j++) flat.push(X0 + j, 0.06, 1.0, X0 + j, j % 5 === 0 ? 0.36 : 0.2, 1.0);
        g.add(segs(flat, C.steel, 0.45));
        var rule = box(LEN, 0.05, 0.12, dark);
        rule.position.set(0, 0.03, 1.0);
        g.add(rule);
        [['0', 0], ['5 m', 5], ['10 m', 10]].forEach(function (e) {
          var rl = PW.label(e[0], { h: 0.24, color: css(C.steel) });
          rl.position.set(X0 + e[1], 0.4, 1.35);
          g.add(rl);
        });

        envA = dynLine(NE, C.violet, 0.45, false);
        envB = dynLine(NE, C.violet, 0.45, false);
        chain = dynLine((NMAX + 1) * ZIG + 1, C.paper, 0.95, false);
        g.add(envA, envB, chain);

        var mGeo = new THREE.SphereGeometry(0.2, 20, 14);
        var mMat = PW.mat(C.amber, { emissive: 0.4, rough: 0.4 });
        for (j = 1; j <= NMAX; j++) {
          masses[j] = new THREE.Mesh(mGeo, mMat);
          arrows[j] = PW.arrow(C.mint);
          g.add(masses[j], arrows[j]);
        }

        // Wavelength marker under the chain.
        var LY = YC - 1.95;
        lamBar = box(1, 0.05, 0.05, PW.mat(C.sky, { emissive: 0.7 }));
        lamBar.position.set(0, LY, 0);
        var lamStart = box(0.05, 0.3, 0.05, PW.mat(C.sky, { emissive: 0.7 }));
        lamStart.position.set(X0, LY, 0);
        lamEnd = box(0.05, 0.3, 0.05, PW.mat(C.sky, { emissive: 0.7 }));
        lamEnd.position.set(X0 + 1, LY, 0);
        lblLam = PW.label('λ', { h: 0.28, color: css(C.sky) });
        lblLam.position.set(0, LY - 0.36, 0);
        lblA = PW.label('a', { h: 0.26, color: css(C.steel) });
        lblA.position.set(X0 + 0.7, YC + 1.75, 0);
        lblMode = PW.label('Mode', { h: 0.34 });
        lblMode.position.set(0, YC + 2.35, 0);
        var lblVel = PW.label('arrows: velocity', { h: 0.22, color: css(C.mint) });
        lblVel.position.set(3.6, YC + 1.75, 0);
        g.add(lamBar, lamStart, lamEnd, lblLam, lblA, lblMode, lblVel);
        // voyage: what travels on. Masses 1 and 2 are shown for every N (N is at least 2).
        this.anchors = { massA: masses[1], massB: masses[2], wallL: walls[0], wallR: walls[1] };
        this.voyageStands = feet.concat([rule]);

        configure(defaults(controls));
      },
      reset: configure,
      update: function (dt, p) {
        var st = startOf(p);
        if (nOf(p) !== s.N || st !== s.start || (st === 'mode' && modeOf(p) !== s.mode)) { configure(p); return; }
        if (dt > 0) s.T += dt;
        evaluate(s.T);
        draw();
      },
      readout: function () {
        var m = s.dom, k = kOf(m), w = Wm[m];
        return [
          [s.start === 'mode' ? 'Mode' : 'Strongest mode', m + ' of ' + s.N],
          ['Frequency', fmt(w / TAU, 3) + ' Hz  (ω = ' + fmt(w) + ' rad/s)'],
          ['Wavelength', fmt(TAU / k) + ' m'],
          ['Phase speed ω/k', fmt(w / k) + ' m/s'],
          ['Group speed dω/dk', fmt(W0 * s.a * Math.cos(k * s.a / 2)) + ' m/s']
        ];
      },
      panel: {
        title: 'Dispersion relation',
        draw: function (ctx, w, h) {
          var a = s.a, kmax = Math.PI / a, i, m;
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: kmax, ymin: 0, ymax: 2 * W0 * 1.18,
            xLabel: 'wavenumber k (rad/m), up to π/a', yLabel: 'ω (rad/s)', xTicks: 4, yTicks: 4
          });
          dash(ctx, ax.X(0), ax.Y(2 * W0), ax.X(kmax), ax.Y(2 * W0), css(C.coral));
          note(ctx, 'cutoff 2ω₀', ax.X(0) + 6, ax.Y(2 * W0) - 4, css(C.coral));
          lineX[0] = 0; lineY[0] = 0; lineX[1] = kmax; lineY[1] = W0 * a * kmax;
          PW.plotLine(ctx, ax, lineX, lineY, css(C.steel), 1);
          note(ctx, 'ω = ω₀·a·k', ax.X(kmax * 0.42), ax.Y(W0 * a * kmax * 0.42) - 8, css(C.steel), 'right');
          for (i = 0; i <= 60; i++) {
            cx[i] = kmax * i / 60;
            cy[i] = 2 * W0 * Math.abs(Math.sin(cx[i] * a / 2));
          }
          PW.plotLine(ctx, ax, cx, cy, css(C.sky), 2);
          for (m = 1; m <= s.N; m++) {
            var X = ax.X(kOf(m)), Y = ax.Y(Wm[m]), rel = amp[m] / s.ampMax;
            if (rel > 0.02) dot(ctx, X, Y, 3 + 6 * rel, css(C.amber));
            dot(ctx, X, Y, 2.2, css(C.white));
          }
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`M\ddot y_j = \kappa\,(y_{j+1} - 2y_j + y_{j-1}), \qquad y_0 = y_{N+1} = 0`,
            note: 'Each mass is pulled toward the average position of its two neighbours. The walls do not move.' },
          { tex: String.raw`y_j^{(m)}(t) = A_m \sin\!\Big(\frac{j\,m\,\pi}{N+1}\Big)\cos(\omega_m t + \varphi_m), \qquad m = 1,\dots,N`,
            note: 'The normal modes: N standing sine shapes, each with one frequency.' },
          { tex: String.raw`\omega(k) = 2\omega_0\left|\sin\frac{ka}{2}\right|, \qquad \omega_0 = \sqrt{\kappa/M}, \qquad k_m = \frac{m\pi}{(N+1)\,a}`,
            note: 'The dispersion relation: the frequency that goes with each allowed wavenumber. a is the spacing of the masses.' },
          { tex: String.raw`v_{\text{ph}} = \frac{\omega}{k}, \qquad v_g = \frac{d\omega}{dk} = \omega_0\,a\cos\frac{ka}{2}`,
            note: 'Crests move at the phase speed. A pulse, and the energy, move at the group speed.' },
          { tex: String.raw`\sum_{j=1}^{N}\sin\frac{j m\pi}{N+1}\,\sin\frac{j n\pi}{N+1} = \frac{N+1}{2}\,\delta_{mn}`,
            note: 'Different modes are orthogonal. This is what lets any start be split into modes in exactly one way.' },
          { tex: String.raw`ka \ll 1: \qquad \frac{\partial^2 y}{\partial t^2} = v^2\,\frac{\partial^2 y}{\partial x^2}, \qquad v = a\sqrt{\kappa/M}`,
            note: 'For waves much longer than the spacing the chain behaves like a continuous string.' }
        ],
        derive: [
          String.raw`Look at mass \(j\). For sideways motion of a chain under tension \(\tau\) the neighbours pull with \(\tau(y_{j+1}-y_j)/a\) and \(\tau(y_{j-1}-y_j)/a\), so \(\kappa = \tau/a\). For motion along the chain \(\kappa\) is the spring constant itself. Either way \(M\ddot y_j = \kappa(y_{j+1}-2y_j+y_{j-1})\).`,
          String.raw`Look for motions in which every mass has the same frequency: \(y_j = u_j\cos\omega t\). Then \(-M\omega^2 u_j = \kappa(u_{j+1} - 2u_j + u_{j-1})\). This is an eigenvalue problem for an \(N\times N\) matrix with \(2\) on the diagonal and \(-1\) beside it.`,
          String.raw`Try \(u_j = \sin(jka)\). Since \(\sin((j+1)ka) + \sin((j-1)ka) = 2\sin(jka)\cos(ka)\), the equation holds if \(M\omega^2 = 2\kappa(1-\cos ka) = 4\kappa\sin^2(ka/2)\). That is the dispersion relation.`,
          String.raw`The walls pick the allowed \(k\). \(u_0 = 0\) holds already. \(u_{N+1} = 0\) needs \((N+1)ka = m\pi\). The values \(m = 1,\dots,N\) give \(N\) different shapes; \(m = N+1\) gives no motion at all and larger \(m\) only repeat the earlier shapes.`,
          String.raw`The shapes are orthogonal, so any start is a unique sum of modes with \(A_m = \frac{2}{N+1}\sum_j y_j(0)\sin\frac{jm\pi}{N+1}\). Each mode then runs on its own and never trades energy with the others. The station uses exactly this sum. There is no time stepping, so there is no numerical drift.`,
          String.raw`The curve \(\omega(k)\) is not a straight line, so short waves travel more slowly than long ones. A pulse is a bundle of many modes. They fall out of step and the pulse spreads: dispersion. Its front moves at the group speed \(d\omega/dk\), which falls to zero at \(ka = \pi\).`,
          String.raw`For \(ka \ll 1\), \(\omega \approx \omega_0 a k\) and \(y_{j+1} - 2y_j + y_{j-1} \approx a^2\,\partial^2 y/\partial x^2\). The chain obeys the wave equation with \(v = a\sqrt{\kappa/M}\). For a string this is \(\sqrt{\tau/\mu}\) with \(\mu = M/a\).`,
          String.raw`Adding \(2\pi/a\) to \(k\) changes nothing at the positions of the masses. So every distinct wave has \(|k| \le \pi/a\), the first Brillouin zone, and no frequency lies above the cutoff \(2\omega_0\). There neighbours move in exactly opposite directions. In a crystal these modes, once quantised, are phonons with energy \(\hbar\omega\).`
        ],
        tryIt: [
          'Six masses, one mode. Set mode 1, then mode 6. Expected: mode 1 is one slow arch at 0.212 Hz. In mode 6 neighbours move in opposite directions at 0.931 Hz, just under the cutoff of 0.955 Hz.',
          'Choose "Pluck the middle". Expected: only odd modes light up on the graph, because the shape is the same on both sides of the centre. The triangle does not come back cleanly, since the mode frequencies are not whole multiples of the lowest one.',
          'Twelve masses, "Hit one mass". Expected: the front of a pulse reaches the far wall in about 4 seconds, close to ω₀·a = 2.3 m/s, and leaves ripples behind it. Short waves are slower.',
          'Twelve masses, one mode, raise the mode number to 12. Expected: the group speed falls from 2.3 m/s to about 0.28 m/s while the phase speed only falls to about 1.6 m/s. At the edge of the zone the wave stands still.'
        ],
        facts: [
          'Sound in a crystal is carried by modes like these, and so is most of the heat in an insulator. Their quanta are called phonons.',
          'Born and von Kármán worked out the vibrations of a lattice of point masses in 1912.',
          'In the same year Debye used a cutoff frequency to explain why the heat capacity of a solid falls as T³ at low temperature.',
          'In the scene ω₀ = 3 rad/s and the chain is 10 m long, so a = 10/(N+1) m. The sideways motion is drawn large; the equations assume it is small.'
        ],
        refs: [
          'Taylor, Classical Mechanics, ch. 11 (Coupled Oscillators and Normal Modes)',
          'Crawford, Waves (Berkeley Physics Course, Vol. 3)',
          'Kittel, Introduction to Solid State Physics (chapters on phonons)'
        ],
        hood: {
          model: String.raw`\(N\) equal masses on a line 10 m long with fixed ends, spacing \(a = 10/(N+1)\) m: \(M\ddot y_j = \kappa(y_{j+1}-2y_j+y_{j-1})\), \(y_0 = y_{N+1} = 0\). Only \(\omega_0 = \sqrt{\kappa/M} = 3\) rad/s is fixed; \(M\) and \(\kappa\) never appear separately. The modes are \(\sin(jm\pi/(N+1))\) with \(\omega_m = 2\omega_0\sin\!\big(m\pi/(2(N+1))\big)\). Starts: one mode with amplitude 0.9 m; a triangle 1.15 m high peaked at the centre, at rest; or mass 1 alone moving at 4.5 m/s.`,
          method: String.raw`There is no time stepping. At the start the shape and the velocities are projected on the modes, \(A_m = \frac{2}{N+1}\sum_j y_j(0)\sin\frac{jm\pi}{N+1}\), and \(B_m\) likewise from the velocities divided by \(\omega_m\); amplitudes below \(10^{-12}\) m are set to zero. Each frame evaluates \(y_j(t) = \sum_m(A_m\cos\omega_mt + B_m\sin\omega_mt)\sin\frac{jm\pi}{N+1}\) at the clock time, which runs in real time. The result is exact for the linear chain at any time, so there is no drift to report. No random numbers. The slider stops at 12 masses; up to 20 can be typed.`,
          observables: String.raw`"Strongest mode" is the mode with the largest \(\sqrt{A_m^2+B_m^2}\). Frequency is \(\omega_m/2\pi\); wavelength \(2\pi/k_m = 20/m\) m; phase speed \(\omega_m/k_m\); group speed \(\omega_0a\cos(k_ma/2)\), the slope of the curve at that mode. The graph draws \(\omega(k)\) from 0 to \(\pi/a\), the straight line \(\omega_0ak\), the cutoff \(2\omega_0\), a white dot for each mode and an amber disc that grows with the mode's share of the amplitude (hidden below 2 %). The violet outline in the scene is the envelope of the strongest mode only.`,
          units: String.raw`SI and real time. Displacements are sideways and drawn at true size. Velocity arrows are 0.16 m per m/s. The zigzag springs are decoration: 12 segments each, 0.1 m half-width, with no physics of their own.`,
          limits: String.raw`The equation is linear. A real chain moved sideways this far would stretch its springs by tens of per cent in the highest modes, and the modes would then trade energy; here they never do. No damping, identical masses, nearest neighbours only: so no decay, no trapping of waves by disorder, and no gap between an acoustic and an optical branch as in a chain with two kinds of mass. "Hit one mass" excites every mode at once, and its front is not sharp because \(\omega(k)\) bends.`,
          open: String.raw`Add a weak nonlinear spring and this chain becomes the Fermi–Pasta–Ulam–Tsingou problem of 1955: energy put into one mode kept coming back in place of spreading. How, and how slowly, such a chain reaches equal sharing is still worked on; resonances among six waves give a time that grows as the inverse eighth power of the nonlinearity (Onorato and others 2015). Heat flow along such chains does not obey Fourier's law: the conductivity grows with length (review: Lepri, Livi and Politi 2003).`,
          primary: [
            'Born and von Kármán, Physikalische Zeitschrift 13, 297 (1912)',
            'Debye, Annalen der Physik 344, 789 (1912)',
            'Fermi, Pasta and Ulam, Los Alamos report LA-1940 (1955)',
            'Lepri, Livi and Politi, Physics Reports 377, 1 (2003)',
            'Onorato, Vozella, Proment and Lvov, Proceedings of the National Academy of Sciences 112, 4208 (2015)'
          ]
        }
      },
      data: function () {
        var R = rowsOf(15, s.N, 4);
        for (var m = 1; m <= s.N; m++) { R[m - 1][0] = m; R[m - 1][1] = kOf(m); R[m - 1][2] = Wm[m]; R[m - 1][3] = amp[m]; }
        return { title: 'Modes on the dispersion curve', cols: ['mode m', 'wavenumber k (rad/m)', 'omega (rad/s)', 'amplitude (m)'], rows: R };
      }
    });
  })();

  // ───────────────────────── 16. Spinning top ─────────────────────────
  (function () {
    var MT = 1, G = 9.81, LC = 1.0;    // kg, m/s², m from the tip to the centre of mass
    var I1 = 1.2, I3 = 0.4;            // kg·m²: about a line through the tip across the axis, and about the axis
    var MGL = MT * G * LC;
    var W_SLEEP = Math.sqrt(4 * MGL * I1 / (I3 * I3));   // rad/s, slowest spin for a stable upright top
    var RD = 0.9, STEM = 2.4, TIP_Y = 1.2;               // m: disc radius, stem length, height of the tip
    var KL = 0.085, KT = 0.16, W_LEN = 0.8;              // arrow scales
    var SPIN_SHOW = 0.2;               // the mark turns at one fifth of the true spin
    var KICK = 1.5, THD_MAX = 4;       // rad/s
    var H_MAX = 1 / 1000;
    var q = new Float64Array(4);       // [θ, θ̇, φ, ψ]
    var k1 = new Float64Array(4), k2 = new Float64Array(4), k3 = new Float64Array(4), k4 = new Float64Array(4), tmp = new Float64Array(4);
    var s = {
      spin: NaN, tilt: NaN, kick: 0, ppsi: 1, pphi: 1, E0: 0, drift: 0, T: 0, lo: 0, hi: 0,
      prec: NaN, minT: -1, minPhi: 0, lastThd: 0, fallen: 0, phid: 0, trace: true, fell: false
    };
    var top, pointer, trail, arrL, arrT, arrW, lblL, lblT, lblW, lblFall;
    var qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
    var AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1);
    var tip = new THREE.Vector3(0, TIP_Y, 0), nv = new THREE.Vector3(), nd = new THREE.Vector3();
    var Lv = new THREE.Vector3(), tv = new THREE.Vector3(), o = new THREE.Vector3(), v = new THREE.Vector3();
    var ux = new Float64Array(81), uy = new Float64Array(81), oneX = [0], oneY = [0];
    var hillPts = [], hillOut = { curve: hillPts, ball: 0, level: 0, range: [-1, 1], note: '' };
    for (var hi0 = 0; hi0 <= 80; hi0++) hillPts.push([0, 0]);

    // Angle at which the rim of the disc reaches the floor.
    var TH_FLOOR = (function () {
      var a = 1.2, b = 3.0;
      for (var i = 0; i < 50; i++) {
        var m = (a + b) / 2;
        if (TIP_Y + LC * Math.cos(m) - RD * Math.sin(m) > 0.04) a = m; else b = m;
      }
      return a;
    })();
    var TH_DEEP = TH_FLOOR - 25 * DEG;     // quest: a nod this deep that still recovers

    var controls = [
      { key: 'spin', label: 'Spin rate', lvl: 1, hardMin: 1, hardMax: 200, min: 8, max: 80, step: 1, value: 40, unit: 'rad/s' },
      { key: 'tilt', label: 'Release angle from upright', plain: 'Starting lean', lvl: 1, hardMin: 1, hardMax: 100, min: 10, max: 70, step: 1, value: 30, unit: '°' },
      { key: 'trace', label: 'Path of the axis tip', plain: 'Show the path of the tip', lvl: 2, type: 'toggle', value: true },
      { key: 'kick', label: 'Kick it', lvl: 1, type: 'button' }
    ];

    function ueff(th) {
      var sn = Math.max(Math.sin(th), 1e-4), a = s.pphi - s.ppsi * Math.cos(th);
      return a * a / (2 * I1 * sn * sn) + MGL * Math.cos(th);
    }
    function phidot(th) {
      var sn = Math.max(Math.sin(th), 1e-4);
      return (s.pphi - s.ppsi * Math.cos(th)) / (I1 * sn * sn);
    }
    function deriv(x, out) {
      var sn = Math.max(Math.sin(x[0]), 1e-4), c = Math.cos(x[0]);
      var a = s.pphi - s.ppsi * c, pd = a / (I1 * sn * sn);
      out[0] = x[1];
      out[1] = -(a * s.ppsi / (I1 * sn) - a * a * c / (I1 * sn * sn * sn) - MGL * sn) / I1;   // −(∂U_eff/∂θ)/I₁
      out[2] = pd;
      out[3] = s.ppsi / I3 - pd * c;
    }
    function rk4(x, h) {
      var i;
      deriv(x, k1);
      for (i = 0; i < 4; i++) tmp[i] = x[i] + 0.5 * h * k1[i];
      deriv(tmp, k2);
      for (i = 0; i < 4; i++) tmp[i] = x[i] + 0.5 * h * k2[i];
      deriv(tmp, k3);
      for (i = 0; i < 4; i++) tmp[i] = x[i] + h * k3[i];
      deriv(tmp, k4);
      for (i = 0; i < 4; i++) x[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
    function energy() { return 0.5 * I1 * q[1] * q[1] + ueff(q[0]); }

    // Turning points of θ: where U_eff meets the energy on either side of the present angle.
    function edge(dir) {
      var tol = 1e-9 * MGL, step = 0.002 * dir, a = q[0], b = a, i;
      for (i = 0; i < 1600; i++) {
        b = a + step;
        if (b <= 1e-3 || b >= Math.PI - 1e-3) return a;
        if (ueff(b) > s.E0 + tol) break;
        a = b;
      }
      for (i = 0; i < 40; i++) {
        var m = (a + b) / 2;
        if (ueff(m) > s.E0 + tol) b = m; else a = m;
      }
      return a;
    }
    function turning() {
      s.E0 = energy();
      s.drift = 0;
      s.lo = edge(-1);
      s.hi = edge(1);
    }

    function draw() {
      var th = q[0], ph = q[2], st = Math.sin(th), ct = Math.cos(th), sp = Math.sin(ph), cp = Math.cos(ph);
      qa.setFromAxisAngle(AX_Y, ph);
      qb.setFromAxisAngle(AX_Z, -th);
      qc.setFromAxisAngle(AX_Y, q[3] * SPIN_SHOW);
      top.quaternion.copy(qa).multiply(qb).multiply(qc);
      pointer.rotation.y = ph;

      // Axis n, its rate of change, then L = I₃ω₃·n + I₁·(n × ṅ) and τ = l·n × (−M g ŷ).
      nv.set(st * cp, ct, -st * sp);
      nd.set(q[1] * ct * cp - s.phid * st * sp, -q[1] * st, -q[1] * ct * sp - s.phid * st * cp);
      Lv.crossVectors(nv, nd).multiplyScalar(I1).addScaledVector(nv, s.ppsi);
      tv.set(nv.z, 0, -nv.x).multiplyScalar(MGL);

      arrL.setVec(tip, v.copy(Lv).multiplyScalar(KL));
      o.copy(tip).add(v);
      lblL.position.copy(o).addScaledVector(nv, 0.3);
      lblL.position.x += 0.3;
      arrT.setVec(o, v.copy(tv).multiplyScalar(KT));
      lblT.position.copy(o).add(v);
      lblT.position.y += 0.3;
      o.copy(tip).addScaledVector(nv, LC);
      arrW.setVec(o, v.set(0, -W_LEN, 0));
      lblW.position.set(o.x + 0.45, o.y - W_LEN + 0.1, o.z);
    }

    function release(p) {
      s.spin = p.spin; s.tilt = p.tilt; s.kick = p.kick || 0; s.trace = !!p.trace;
      q[0] = p.tilt * DEG; q[1] = 0; q[2] = 0; q[3] = 0;
      s.ppsi = I3 * p.spin;
      s.pphi = s.ppsi * Math.cos(q[0]);          // released at rest: φ̇ = 0
      s.T = 0; s.fallen = 0; s.phid = 0;
      s.prec = NaN; s.minT = 0; s.minPhi = 0; s.lastThd = 0;   // the release point is itself the top of a nutation
      turning();
      trail.clear();
      lblFall.visible = false;
      draw();
    }

    PW.addStation({
      n: 16,
      title: 'Spinning top',
      hook: 'Spin a top slower and slower: what happens before it falls?',
      tagline: 'Why a top stays up',
      level: 'Upper-division',
      law: 'Ω ≈ M·g·l / (I₃·ω₃)',
      text: 'Gravity tries to tip the top over. Because the top spins, that twist moves its axis sideways instead of down. So the axis circles slowly (precession) and nods up and down (nutation). Spin it slower and it nods deeper, then falls.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Slow the spin until the top falls over.',
          done: function () { return s.fell; },
          win: 'The slower it spins, the deeper it nods. Too slow, and it hits the floor.' },
        { ask: 'Now find the slowest spin that keeps it off the floor for 8 seconds.',
          done: function () { return s.fallen <= 0 && s.T >= 8 && s.hi < TH_FLOOR && s.hi > TH_DEEP; },
          win: 'Just fast enough, it nods almost to the floor and climbs back. Spin is all that holds it up.' }
      ],
      bet: {
        options: ['It holds steady, then drops', 'It nods deeper and deeper'],
        right: 1,
        miss: 'Many expect a top to hold steady, then suddenly drop. The slower it spins, the deeper it nods, until it hits the floor.',
        after: 1
      },
      notYet: 'Why does a real top on a table straighten up by itself? Here the tip cannot slide, so it never does.',
      // No tasks. Prediction: the one clean rule is Ω = M·g·l/(I₃·ω₃), and the readout row "Fast-top value" prints
      // it for whatever spin is set; against the measured precession it is 4 % low at 40 rad/s and 14 % low at
      // 20 rad/s (0.613 for 0.639, 1.226 for 1.431 rad/s). Boundary: the slowest spin that stays off the floor is
      // the quest's own second step.
      // Anchor of the why: released at 30°. Readout: 30.0° to 33.0° and 0.639 rad/s at 40 rad/s, 30.0° to 48.9° and
      // 1.431 rad/s at 20 rad/s. Kept short for the same reason as on island 14: no task box, so the why sits above
      // the controls.
      why: {
        q: 'From 30°, a top at 40 rad/s nods to 33.0°, at 20 rad/s to 48.9°. Why deeper?',
        options: [
          'Slow spin flings it outward less',
          'Less spin to stand against gravity’s twist',
          'It must fall further to circle fast enough'
        ],
        answer: 2,
        because: [
          'Nothing flings the top up or out. Gravity’s twist turns the axis sideways, round the circle; that circling is what carries the top, not an outward force.',
          'True, but why a deeper nod and not just a steady lean? Released at rest, the top is not circling yet. It has to get that motion from somewhere.',
          'Yes. Released at rest, the top falls until it circles fast enough to be carried. Half the spin needs over twice the circling (0.64, then 1.43 rad/s): a longer fall.'
        ]
      },
      // The two precession rows. Row 0 ("30.0° to …") reads as the release angle, the drift is a moment of the run.
      sweep: { rows: [1, 2] },
      build: function (g) {
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.1 });
        var steel = PW.mat(C.steel, { rough: 0.35, metal: 0.6 });
        var i, flat = [];

        var foot = cyl(0.7, 0.78, 0.08, dark, 28);
        foot.position.set(0, 0.04, 0);
        var stand = cyl(0.07, 0.38, TIP_Y - 0.08, dark, 20);
        stand.position.set(0, 0.04 + (TIP_Y - 0.08) / 2, 0);
        var cup = ball(0.08, steel);
        cup.position.set(0, TIP_Y - 0.06, 0);
        g.add(foot, stand, cup);

        // Floor dial for the precession angle, and a pointer under the axis.
        var RDIAL = 2.9;
        circleInto(flat, 0, 0.04, 0, RDIAL, 'xz', 96);
        for (i = 0; i < 24; i++) {
          var a = i * 15 * DEG, r0 = RDIAL - (i % 2 === 0 ? 0.25 : 0.12);
          flat.push(Math.cos(a) * r0, 0.04, -Math.sin(a) * r0, Math.cos(a) * RDIAL, 0.04, -Math.sin(a) * RDIAL);
        }
        // The sphere the axis tip moves on: circles of equal tilt and two meridians.
        [30, 60, 90].forEach(function (d) {
          circleInto(flat, 0, TIP_Y + STEM * Math.cos(d * DEG), 0, STEM * Math.sin(d * DEG), 'xz', 72);
          var tl = PW.label(d + '°', { h: 0.22, color: css(C.steel) });
          tl.position.set(STEM * Math.sin(d * DEG) + 0.32, TIP_Y + STEM * Math.cos(d * DEG), 0);
          g.add(tl);
        });
        circleInto(flat, 0, TIP_Y, 0, STEM, 'xy', 48, -20 * DEG, 200 * DEG);
        circleInto(flat, 0, TIP_Y, 0, STEM, 'zy', 48, -20 * DEG, 200 * DEG);
        flat.push(0, TIP_Y, 0, 0, TIP_Y + STEM + 0.3, 0);
        g.add(segs(flat, C.steel, 0.3));
        [0, 90, 180, 270].forEach(function (d) {
          var fl = PW.label(d + '°', { h: 0.24, color: css(C.steel) });
          fl.position.set(Math.cos(d * DEG) * (RDIAL + 0.4), 0.2, -Math.sin(d * DEG) * (RDIAL + 0.4));
          g.add(fl);
        });
        pointer = new THREE.Group();
        pointer.position.set(0, 0.06, 0);
        var needle = box(RDIAL, 0.03, 0.07, PW.mat(C.mint, { emissive: 0.7 }));
        needle.position.set(RDIAL / 2, 0, 0);
        pointer.add(needle);
        g.add(pointer);

        // The top: local +Y is its axis, the origin is its tip.
        top = new THREE.Group();
        top.position.copy(tip);
        var stem = cyl(0.045, 0.045, STEM, steel, 12);
        stem.position.set(0, STEM / 2, 0);
        var pointGeo = new THREE.ConeGeometry(0.11, 0.3, 16);
        pointGeo.rotateX(Math.PI);
        var point = new THREE.Mesh(pointGeo, steel);
        point.position.set(0, 0.15, 0);
        var disc = cyl(RD, RD, 0.12, PW.mat(C.sky, { rough: 0.35, metal: 0.5, emissive: 0.18 }), 48);
        disc.position.set(0, LC, 0);
        var rimGeo = new THREE.TorusGeometry(RD, 0.07, 10, 48);
        rimGeo.rotateX(Math.PI / 2);
        var rim = new THREE.Mesh(rimGeo, PW.mat(C.steel, { rough: 0.3, metal: 0.7 }));
        rim.position.set(0, LC, 0);
        var hub = cyl(0.16, 0.2, 0.34, steel, 16);
        hub.position.set(0, LC, 0);
        var markMat = PW.mat(C.amber, { emissive: 0.9 });
        var mark = box(0.62, 0.03, 0.14, markMat);
        mark.position.set(0.52, LC + 0.07, 0);
        var markUnder = box(0.62, 0.03, 0.14, markMat);
        markUnder.position.set(0.52, LC - 0.07, 0);
        var markRim = box(0.1, 0.2, 0.22, markMat);
        markRim.position.set(RD + 0.04, LC, 0);
        var knob = ball(0.09, PW.mat(C.mint, { emissive: 0.8 }));
        knob.position.set(0, STEM, 0);
        top.add(stem, point, disc, rim, hub, mark, markUnder, markRim, knob);
        g.add(top);

        trail = PW.trail(C.mint, 1500);
        g.add(trail.object);
        arrL = PW.arrow(C.violet);
        arrT = PW.arrow(C.coral);
        arrW = PW.arrow(C.amber);
        g.add(arrL, arrT, arrW);
        lblL = PW.label('L', { h: 0.34, color: css(C.violet) });
        lblT = PW.label('τ = dL/dt', { h: 0.28, color: css(C.coral) });
        lblW = PW.label('M g', { h: 0.28, color: css(C.amber) });
        lblFall = PW.label('It fell: the spin is too slow', { h: 0.34, color: css(C.coral) });
        lblFall.position.set(0, TIP_Y + STEM + 0.8, 0);
        lblFall.visible = false;
        g.add(lblL, lblT, lblW, lblFall);
        this.anchors = { top: top, stand: stand, foot: foot };   // voyage: what travels on
        // Hands on the scene: the disc itself, in the top's own frame. A tap is a kick. (No ring on the knob: it
        // goes round by itself, and a ring to drag on a thing that moves is a ring that leaves the hand.)
        this.handles = [
          { key: 'kick', 'in': top, at: function () { return [0, LC, 0]; } }
        ];

        release(defaults(controls));
      },
      reset: function (p) { s.fell = false; release(p); },
      update: function (dt, p) {
        if (p.spin !== s.spin || p.tilt !== s.tilt) { release(p); return; }
        if (!p.trace && s.trace) trail.clear();
        s.trace = !!p.trace;
        if (s.fallen > 0) {
          s.fallen -= dt > 0 ? dt : 0;
          if (s.fallen <= 0) release(p);
          return;
        }
        if ((p.kick || 0) !== s.kick) {
          s.kick = p.kick || 0;
          q[1] = clamp(q[1] + KICK, -THD_MAX, THD_MAX);
          s.lastThd = q[1];
          s.minT = -1; s.prec = NaN;
          turning();
        }
        if (!(dt > 0)) { draw(); return; }

        // RK4 on θ; smaller steps when the axis swings fast near the vertical.
        var n = Math.min(800, Math.ceil(dt * Math.max(1 / H_MAX, 60 * Math.abs(s.phid)))), h = dt / n;
        for (var i = 0; i < n; i++) {
          rk4(q, h);
          s.T += h;
          if (s.lastThd < 0 && q[1] >= 0) {        // θ at its smallest: one nutation finished
            if (s.minT >= 0 && s.T > s.minT) s.prec = (q[2] - s.minPhi) / (s.T - s.minT);
            s.minT = s.T; s.minPhi = q[2];
          }
          s.lastThd = q[1];
          if (q[0] >= TH_FLOOR) { s.fallen = 1.6; s.fell = true; break; }
        }
        s.phid = phidot(q[0]);
        s.drift = (energy() - s.E0) / MGL;
        draw();
        if (s.fallen > 0) { lblFall.visible = true; return; }
        if (s.trace) trail.push(o.copy(tip).addScaledVector(nv, STEM));
      },
      readout: function () {
        var falls = s.hi >= TH_FLOOR;
        return [
          ['Nutation range', fmt(s.lo / DEG, 1) + '° to ' + (falls ? 'the floor' : fmt(s.hi / DEG, 1) + '°')],
          ['Precession, measured', isFinite(s.prec) ? fmt(s.prec, 3) + ' rad/s' : (falls ? 'falls first' : 'measuring…')],
          ['Fast-top value M·g·l/(I₃·ω₃)', fmt(MGL / (I3 * s.spin), 3) + ' rad/s'],
          ['Energy drift', driftText(s.drift)],
          ['Upright top stable?', (s.spin > W_SLEEP ? 'yes' : 'no') + ' (needs ω₃ > ' + fmt(W_SLEEP, 1) + ' rad/s)']
        ];
      },
      // Hill and ball: the panel's curve, U_eff(θ) − E' in joules over the same window, the tilt as the ball,
      // and the energy E' as the level (zero on this scale).
      tools: {
        hill: function () {
          var lo = s.lo, hi = Math.min(s.hi, TH_FLOOR), i, th;
          var pad = Math.max(1.2 * (hi - lo), 0.3 * DEG);
          var x0 = Math.max(0.5 * DEG, lo - pad), x1 = Math.min(179 * DEG, hi + pad);
          var umin = Infinity;
          for (i = 0; i <= 24; i++) umin = Math.min(umin, ueff(lo + (hi - lo) * i / 24));
          for (i = 0; i <= 80; i++) {
            th = x0 + (x1 - x0) * i / 80;
            hillPts[i][0] = th / DEG;
            hillPts[i][1] = ueff(th) - s.E0;
          }
          var span = Math.max(s.E0 - umin, 1e-9);
          hillOut.ball = clamp(q[0], x0, x1) / DEG;
          hillOut.level = 0;
          hillOut.range[0] = -1.4 * span;
          hillOut.range[1] = 0.9 * span;
          hillOut.note = 'Tilt ' + PW.fmt(q[0] / DEG, 1) + '°, nods ' + PW.fmt((hi - lo) / DEG, 1) + '° deep';
          return hillOut;
        }
      },
      panel: {
        title: 'Effective potential',
        draw: function (ctx, w, h) {
          var lo = s.lo, hi = Math.min(s.hi, TH_FLOOR), i;
          var pad = Math.max(1.2 * (hi - lo), 0.3 * DEG);
          var x0 = Math.max(0.5 * DEG, lo - pad), x1 = Math.min(179 * DEG, hi + pad);
          var umin = Infinity, th;
          for (i = 0; i <= 24; i++) umin = Math.min(umin, ueff(lo + (hi - lo) * i / 24));
          for (i = 0; i <= 80; i++) {
            th = x0 + (x1 - x0) * i / 80;
            ux[i] = th / DEG; uy[i] = ueff(th) - s.E0;
          }
          var here = ueff(q[0]) - s.E0;
          var span = Math.max(s.E0 - umin, 1e-6);
          var unit = span < 0.05 ? 1000 : 1;
          if (unit !== 1) for (i = 0; i <= 80; i++) uy[i] *= unit;
          var ax = PW.axes(ctx, w, h, {
            xmin: x0 / DEG, xmax: x1 / DEG, ymin: -1.4 * span * unit, ymax: 0.9 * span * unit,
            xLabel: 'tilt θ (°)', yLabel: unit === 1 ? 'U_eff − E (J)' : 'U_eff − E (mJ)', xTicks: 4, yTicks: 4
          });
          dash(ctx, ax.X(x0 / DEG), ax.Y(0), ax.X(x1 / DEG), ax.Y(0), css(C.amber));
          note(ctx, 'energy', ax.X(x1 / DEG) - 4, ax.Y(0) - 4, css(C.amber), 'right');
          PW.plotLine(ctx, ax, ux, uy, css(C.sky), 2);
          oneX[0] = q[0] / DEG; oneY[0] = here * unit;
          PW.plotDots(ctx, ax, oneX, oneY, css(C.white), 5);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\boldsymbol\tau = \mathbf r \times M\mathbf g = \frac{d\mathbf L}{dt}`,
            note: 'The torque of gravity about the tip is horizontal, so it turns the angular momentum sideways rather than downward.' },
          { tex: String.raw`L = \tfrac12 I_1\big(\dot\theta^2 + \dot\varphi^2\sin^2\theta\big) + \tfrac12 I_3\big(\dot\psi + \dot\varphi\cos\theta\big)^2 - M g l\cos\theta`,
            note: 'The Lagrangian of a heavy symmetric top with a fixed tip, in Euler angles: tilt θ, precession φ and spin ψ.' },
          { tex: String.raw`p_\psi = I_3\big(\dot\psi + \dot\varphi\cos\theta\big) = I_3\omega_3, \qquad p_\varphi = I_1\dot\varphi\sin^2\theta + p_\psi\cos\theta`,
            note: 'Two conserved momenta: the spin about the top\'s own axis and the angular momentum about the vertical.' },
          { tex: String.raw`I_1\ddot\theta = -\frac{\partial U_{\text{eff}}}{\partial\theta}, \qquad U_{\text{eff}}(\theta) = \frac{(p_\varphi - p_\psi\cos\theta)^2}{2 I_1\sin^2\theta} + M g l\cos\theta`,
            note: 'The tilt moves like a particle in one dimension in an effective potential. Its bouncing is the nutation.' },
          { tex: String.raw`I_1\Omega^2\cos\theta - I_3\omega_3\,\Omega + M g l = 0 \quad\xrightarrow{\ \text{fast spin}\ }\quad \Omega \simeq \frac{M g l}{I_3\,\omega_3}`,
            note: 'The condition for steady precession at a fixed tilt, and its slow root for a fast top.' },
          { tex: String.raw`\omega_3^2 > \frac{4\,M g l\,I_1}{I_3^{\,2}}`,
            note: 'A top standing exactly upright (a sleeping top) is stable only above this spin.' }
        ],
        derive: [
          String.raw`The weight acts at the centre of mass, a distance \(l\) up the axis from the tip. Its torque about the tip, \(\boldsymbol\tau = \mathbf r\times M\mathbf g\), is horizontal and at right angles to the axis. Since \(\boldsymbol\tau = d\mathbf L/dt\), the angular momentum changes in that direction, not downward.`,
          String.raw`For a fast top \(\mathbf L \approx I_3\omega_3\,\hat{\mathbf n}\) lies along the axis. If the axis circles the vertical at rate \(\Omega\), then \(|d\mathbf L/dt| = I_3\omega_3\,\Omega\sin\theta\). The torque is \(M g l\sin\theta\). So \(\Omega = M g l/(I_3\omega_3)\), whatever the tilt. Less spin means faster precession.`,
          String.raw`For the exact motion write the Lagrangian in Euler angles. It contains neither \(\varphi\) nor \(\psi\), only their rates. So \(p_\varphi\) and \(p_\psi\) are constant. This is Noether's theorem for turning the whole set-up about the vertical and for turning the top about its own axis.`,
          String.raw`Solve for \(\dot\varphi = (p_\varphi - p_\psi\cos\theta)/(I_1\sin^2\theta)\) and put it back. What is left is one equation for \(\theta\) with the potential \(U_{\text{eff}}\) and the constant \(E' = \tfrac12 I_1\dot\theta^2 + U_{\text{eff}}\). The tilt swings between the two angles where \(U_{\text{eff}} = E'\). The station integrates this equation with fourth-order Runge–Kutta.`,
          String.raw`Released at rest at \(\theta_0\), \(p_\varphi = p_\psi\cos\theta_0\). The top starts to fall, the fall makes it precess, and it climbs back to \(\theta_0\), where \(\dot\varphi = 0\) again. The axis tip draws cusps. A kick changes \(\dot\theta\) and turns the cusps into loops.`,
          String.raw`Steady precession sits at the bottom of \(U_{\text{eff}}\): set \(\ddot\theta = 0\) and \(\dot\varphi = \Omega\) to get \(I_1\Omega^2\cos\theta - I_3\omega_3\Omega + M g l = 0\). For fast spin the slow root is \(M g l/(I_3\omega_3)\). The fast root, about \(I_3\omega_3/(I_1\cos\theta)\), is close to the nutation frequency \(I_3\omega_3/I_1\) when the tilt is small.`,
          String.raw`For an upright top \(p_\varphi = p_\psi\). Expanding for small tilt, \(U_{\text{eff}} \approx M g l + \big(\frac{p_\psi^2}{8 I_1} - \frac{M g l}{2}\big)\theta^2\). The upright position is a minimum only if \(p_\psi^2 > 4 M g l I_1\), which is the sleeping-top condition.`,
          String.raw`Numbers in the scene: \(M = 1\) kg, \(l = 1\) m, \(I_1 = 1.2\) and \(I_3 = 0.4\ \text{kg·m}^2\), \(g = 9.81\ \text{m/s}^2\). The amber mark on the disc turns at one fifth of the true spin so the eye can follow it. If the disc reaches the floor the top is set up and released again.`
        ],
        tryIt: [
          'Keep 40 rad/s and 30°. Expected: the axis tip draws small cusps between 30.0° and 33.0° and goes round in about 10 seconds. Measured precession 0.64 rad/s, fast-top value 0.61 rad/s.',
          'Raise the spin to 80 rad/s. Expected: the precession halves to 0.31 rad/s, the nodding shrinks to under 1°, and measured and fast-top values agree to about 1 %.',
          'Lower the spin to 20 rad/s, then to 8 rad/s. Expected: at 20 the top nods from 30° down to 49° and precesses at 1.43 rad/s, well above the fast-top value of 1.23. At 8 it falls to the floor.',
          'At 40 rad/s press "Kick it". Expected: the cusps turn into loops. Near the top of each bounce the axis moves backward for a moment.'
        ],
        facts: [
          'The Earth is a top too: the pull of the Moon and Sun on its bulge makes its axis precess once in about 26,000 years.',
          'Gyroscopes keep a fixed direction in aircraft and spacecraft. The Hubble Space Telescope uses them to sense how it is turning.',
          'Nuclear spins precess in a magnetic field. In an MRI scanner protons do so at 42.58 MHz for each tesla.'
        ],
        refs: [
          'Goldstein, Poole and Safko, Classical Mechanics, ch. 5 (the heavy symmetrical top)',
          'Landau and Lifshitz, Mechanics, ch. VI (Motion of a Rigid Body)',
          'Taylor, Classical Mechanics, ch. 10 (Rotational Motion of Rigid Bodies)'
        ],
        hood: {
          model: String.raw`A symmetric top on a fixed, frictionless point: \(M = 1\) kg, \(g = 9.81\ \mathrm{m/s^2}\), centre of mass \(l = 1.0\) m up the axis, \(I_1 = 1.2\) and \(I_3 = 0.4\ \mathrm{kg\,m^2}\) about the tip. Two constants: \(p_\psi = I_3\omega_3\) (the Spin rate slider) and \(p_\varphi = p_\psi\cos\theta_0\) (released at rest). The code integrates \(I_1\ddot\theta = -\partial U_\text{eff}/\partial\theta\), \(\dot\varphi = (p_\varphi-p_\psi\cos\theta)/(I_1\sin^2\theta)\) and \(\dot\psi = p_\psi/I_3 - \dot\varphi\cos\theta\), with \(U_\text{eff} = (p_\varphi-p_\psi\cos\theta)^2/(2I_1\sin^2\theta) + Mgl\cos\theta\).`,
          method: String.raw`Fourth-order Runge–Kutta on \((\theta,\dot\theta,\varphi,\psi)\) in real time. Each substep is at most 1 ms, and shorter when the axis swings fast, so that it turns at most 1/60 rad per step; at most 800 substeps per frame. \(\sin\theta\) is floored at \(10^{-4}\) so the pole cannot divide by zero. "Kick it" adds 1.5 rad/s to \(\dot\theta\), limited to ±4 rad/s, and resets the energy reference. When the tilt reaches 107.6°, where the rim of the 0.9 m disc meets the floor, the run stops for 1.6 s and the top is released again. No random numbers.`,
          observables: String.raw`Measured precession: the code notes each moment \(\dot\theta\) turns from negative to positive (the tilt at its smallest) and divides the change in \(\varphi\) since the last one by the time between, so it is an average over one nod. Fast-top value: \(Mgl/(I_3\omega_3)\). Nutation range: the two angles where \(U_\text{eff} = E'\), found by marching 0.002 rad from the present tilt and then 40 bisections. Energy drift: the change of \(E' = \tfrac12I_1\dot\theta^2 + U_\text{eff}\) divided by \(Mgl\). Upright threshold: \(\sqrt{4MglI_1}/I_3 = 17.2\) rad/s. The graph is \(U_\text{eff}-E'\), in mJ when the well is shallower than 0.05 J.`,
          units: String.raw`SI and real time for the tilt and the precession. The amber mark on the disc turns at one fifth of the true spin so that the eye can follow it. Arrows: angular momentum 0.085 m per kg·m²/s, torque 0.16 m per N·m. The weight arrow has a fixed length of 0.8 m and is not to scale. The floor dial reads the precession angle.`,
          limits: String.raw`The tip is a fixed, frictionless point. A real top stands on a rounded tip that slides: that friction is what makes a real top rise toward the vertical, lets a tippe top turn over, and in the end slows the spin. None of it can happen here, and the spin never decays. No air drag. The fall is a geometric stop when the rim reaches the floor, not a collision. The stand does not get in the way, so the axis may dip below level, as far as 107.6°, and come back.`,
          open: String.raw`The equations are classical and closed; the open work is around them. Why a spun hard-boiled egg stands up on its end was explained only in 2002, through a quantity that sliding friction conserves (Moffatt and Shimomura). Gyroscopes are now good enough to test gravity itself: Gravity Probe B measured the slow turning of orbiting gyroscopes in curved spacetime (Everitt and others 2011; see island 22).`,
          primary: [
            'Euler, Theoria motus corporum solidorum seu rigidorum (1765)',
            'Lagrange, Mécanique analytique (1788)',
            'Moffatt and Shimomura, Nature 416, 385 (2002)',
            'Everitt and others, Physical Review Letters 106, 221101 (2011)'
          ]
        }
      },
      data: function () {
        var lo = s.lo, hi = Math.min(s.hi, TH_FLOOR), pad = Math.max(1.2 * (hi - lo), 0.3 * DEG);
        var x0 = Math.max(0.5 * DEG, lo - pad), x1 = Math.min(179 * DEG, hi + pad), R = rowsOf(16, 81, 2);
        for (var i = 0; i <= 80; i++) { var th = x0 + (x1 - x0) * i / 80; R[i][0] = th / DEG; R[i][1] = ueff(th) - s.E0; }
        return { title: 'Effective potential', cols: ['tilt (deg)', 'U_eff minus E (J)'], rows: R };
      }
    });
  })();
})();
