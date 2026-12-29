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
  var TAU = Math.PI * 2;
  var DEG = 180 / Math.PI;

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
  // A thin box used as a thick line in a board's XY plane.
  function bar(material, thick) { return box(1, thick, thick * 0.5, material); }
  function setBar(m, x1, y1, x2, y2, z) {
    var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy);
    m.visible = len > 1e-3;
    if (!m.visible) return;
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, z);
    m.rotation.z = Math.atan2(dy, dx);
    m.scale.x = len;
  }
  function place(obj, x, y, z) { obj.position.set(x, y, z); return obj; }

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
      if (i === 0) ctx.moveTo(ax.X(xs[i]), ax.Y(ys[i])); else ctx.lineTo(ax.X(xs[i]), ax.Y(ys[i]));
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

  // ───────────────────────── 21. Spacetime ─────────────────────────
  (function () {
    // Board units: c = 1 and 1 m on the board = 1 light-second, so light runs at 45°.
    var XM = 5, TM = 6.8;            // half width and height of the board, light-seconds
    var BY = 0.6;                    // m, height of the origin event above the island
    var TRIP = 6.4;                  // s, rest-frame length of the twin trip
    var LOOP = 7.6, RATE = 0.9;      // rest-frame seconds per loop, and per island second
    var KMAX = 27, MAXSEG = 120;
    var EV = [
      { name: 'A', x: 2, t: 2, hex: C.amber },
      { name: 'B', x: -2, t: 2, hex: C.sky },
      { name: 'C', x: 1, t: 3.5, hex: C.coral },
      { name: 'D', x: -0.5, t: 4.5, hex: C.violet }
    ];
    var s = { beta: NaN, g: 1, T: 0 };
    var heard = { home: -1, trav: -1 };   // sound: the last whole second each twin's clock has shown
    var board, grid, sim, axT, axX, labT, labX, ticks, tickLab = [], evMesh = [], evLab = [], caption;
    var twinGroup, legOut, legBack, beadH, beadT, tickT, countH, countT;
    var nowGroup, nowR, nowM, nowRL, nowML;
    var seg = new Float64Array(4), m4 = new THREE.Matrix4();
    var pv = new Float32Array(101), pw = new Float32Array(101), pg = new Float32Array(101);

    var controls = [
      { key: 'beta', label: 'Speed of the moving frame', plain: 'Speed of the traveller', lvl: 1, hardMin: -0.95, hardMax: 0.95, min: -0.9, max: 0.9, step: 0.01, value: 0.6, unit: 'c' },
      { key: 'twin', label: 'Twin trip', lvl: 1, type: 'toggle', value: false },
      { key: 'now', label: 'Sweep the two "now" lines', lvl: 2, type: 'toggle', value: true }
    ];

    function tP(e) { return s.g * (e.t - s.beta * e.x); }   // Lorentz transformation, c = 1
    function xP(e) { return s.g * (e.x - s.beta * e.t); }

    // Liang–Barsky: clip a segment to the board, result in seg[].
    function clip(x1, y1, x2, y2) {
      var t0 = 0, t1 = 1, dx = x2 - x1, dy = y2 - y1, p, q, r;
      for (var i = 0; i < 4; i++) {
        if (i === 0) { p = -dx; q = x1 + XM; }
        else if (i === 1) { p = dx; q = XM - x1; }
        else if (i === 2) { p = -dy; q = y1; }
        else { p = dy; q = TM - y1; }
        if (p === 0) { if (q < 0) return false; }
        else {
          r = q / p;
          if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
          else { if (r < t0) return false; if (r < t1) t1 = r; }
        }
      }
      seg[0] = x1 + t0 * dx; seg[1] = y1 + t0 * dy; seg[2] = x1 + t1 * dx; seg[3] = y1 + t1 * dy;
      return t1 > t0;
    }
    function onBoard(x, t) { return x >= -XM && x <= XM && t >= 0 && t <= TM; }
    function putSeg(a, n, z) {
      var j = n * 6;
      a[j] = seg[0]; a[j + 1] = seg[1]; a[j + 2] = z; a[j + 3] = seg[2]; a[j + 4] = seg[3]; a[j + 5] = z;
    }

    // Everything that depends on β only.
    function layout(beta) {
      var g = 1 / Math.sqrt(1 - beta * beta), sg = beta >= 0 ? 1 : -1, k, n = 0, i, e;
      s.beta = beta; s.g = g;
      // ct′ axis: x = β·ct (slope 1/β on the board). x′ axis: ct = β·x (slope β).
      if (clip(-20 * beta, -20, 20 * beta, 20)) {
        setBar(axT, seg[0], seg[1], seg[2], seg[3], 0.04);
        labT.position.set(seg[2] - 0.35 * sg, seg[3] - 0.3, 0.1);
      }
      if (clip(-20, -20 * beta, 20, 20 * beta)) {
        setBar(axX, seg[0], seg[1], seg[2], seg[3], 0.04);
        if (sg > 0) labX.position.set(seg[2] - (beta === 0 ? 0.9 : 0.3), seg[3] + (beta === 0 ? 0.25 : -0.28), 0.1);
        else labX.position.set(seg[0] + 0.3, seg[1] - 0.28, 0.1);
      }
      // Grid of the moving frame: lines of constant x′ run along (β, 1), lines of constant ct′ along (1, β).
      var a = grid.geometry.attributes.position.array;
      for (k = -KMAX; k <= KMAX; k++) {
        if (k === 0) continue;
        if (n < MAXSEG && clip(g * k - 20 * beta, g * beta * k - 20, g * k + 20 * beta, g * beta * k + 20)) putSeg(a, n++, 0.02);
        if (n < MAXSEG && clip(g * beta * k - 20, g * k - 20 * beta, g * beta * k + 20, g * k + 20 * beta)) putSeg(a, n++, 0.02);
      }
      grid.geometry.setDrawRange(0, n * 2);
      grid.geometry.attributes.position.needsUpdate = true;
      // Unit ticks of the moving frame: where its axes cross the hyperbolas s² = ±k².
      for (k = 1; k <= 6; k++) {
        var tx = g * beta * k, tt = g * k;                 // event (x′ = 0, ct′ = k)
        if (onBoard(tx, tt)) m4.makeTranslation(tx, tt, 0.06); else m4.makeScale(0, 0, 0);
        ticks.setMatrixAt(k - 1, m4);
        if (k <= 2) {
          tickLab[k - 1].visible = onBoard(tx, tt);
          tickLab[k - 1].position.set(tx - 0.55 * sg, tt + 0.12, 0.1);
        }
        var ux = sg * g * k, ut = sg * g * beta * k;       // event (x′ = ±k, ct′ = 0)
        if (onBoard(ux, ut)) m4.makeTranslation(ux, ut, 0.06); else m4.makeScale(0, 0, 0);
        ticks.setMatrixAt(5 + k, m4);
        if (k <= 2) {
          tickLab[1 + k].visible = onBoard(ux, ut);
          tickLab[1 + k].position.set(ux + 0.15 * sg, ut + 0.27, 0.1);
          setText(tickLab[1 + k], 'x′ = ' + (sg > 0 ? '' : '−') + k);
        }
      }
      ticks.instanceMatrix.needsUpdate = true;
      // Events: t′ of each, and its line of simultaneity in the moving frame, drawn to the ct′ axis.
      a = sim.geometry.attributes.position.array;
      for (i = 0; i < EV.length; i++) {
        e = EV[i];
        var tp = tP(e);
        setText(evLab[i], e.name + '   t′ = ' + fmt(tp) + ' s');
        if (clip(e.x, e.t, g * beta * tp, g * tp)) putSeg(a, i, 0.03);
        else { seg[0] = seg[2] = e.x; seg[1] = seg[3] = e.t; putSeg(a, i, 0.03); }
      }
      sim.geometry.attributes.position.needsUpdate = true;
      var d = tP(EV[2]) - tP(EV[1]);
      setText(caption, Math.abs(d) < 0.005 ? 'Moving frame: B and C at the same time'
        : d > 0 ? 'Moving frame: B happens before C' : 'Moving frame: C happens before B');
      // Twin trip: out at +β, back at −β, turning at half time. One tick per second of proper time.
      var half = TRIP / 2;
      setBar(legOut, 0, 0, beta * half, half, 0.055);
      setBar(legBack, beta * half, half, 0, TRIP, 0.055);
      for (k = 1; k <= 7; k++) {
        var t = g * k;                                      // rest-frame time when the traveller's clock reads k
        if (t <= TRIP) m4.makeTranslation(beta * (t < half ? t : TRIP - t), t, 0.07); else m4.makeScale(0, 0, 0);
        tickT.setMatrixAt(k - 1, m4);
      }
      tickT.instanceMatrix.needsUpdate = true;
    }

    // Everything that moves with the sweep clock.
    function animate(p) {
      var beta = s.beta, g = s.g, i;
      var twin = !!p.twin, now = !!p.now;
      twinGroup.visible = twin;
      nowGroup.visible = now;
      var tb = Math.min(s.T, TRIP), half = TRIP / 2;
      if (twin) {
        beadH.position.set(0, tb, 0.09);
        beadT.position.set(beta * (tb < half ? tb : TRIP - tb), tb, 0.09);
        // Proper time τ = ∫√(1 − β²) dt; the speed is the same on both legs.
        setText(countH, 'Home clock ' + fmt(tb, 1) + ' s');
        setText(countT, 'Traveller clock ' + fmt(tb / g, 1) + ' s');
      }
      var sw = Math.min(s.T, TM);
      if (now) {
        setBar(nowR, -XM, sw, XM, sw, 0.07);
        nowRL.position.set(-4.3, sw + 0.2, 0.1);
        setText(nowRL, 't = ' + fmt(sw, 1) + ' s');
        // The moving frame's "now": all events with ct′ = sw, the line ct = sw/γ + β·x.
        if (clip(-20, sw / g - 20 * beta, 20, sw / g + 20 * beta)) {
          setBar(nowM, seg[0], seg[1], seg[2], seg[3], 0.07);
          nowML.visible = true;
          nowML.position.set(seg[2] - 0.75, seg[3] + (seg[3] > TM - 0.3 ? -0.22 : 0.2), 0.1);
          setText(nowML, 't′ = ' + fmt(sw, 1) + ' s');
        } else { nowM.visible = false; nowML.visible = false; }
      }
      for (i = 0; i < EV.length; i++) {
        var hit = now && (Math.abs(EV[i].t - sw) < 0.12 || Math.abs(tP(EV[i]) - sw) < 0.12);
        evMesh[i].scale.setScalar(hit ? 1.8 : 1);
      }
    }

    function reset(p) {
      s.T = 0;
      layout(clamp(p.beta, -0.95, 0.95));
      animate(p);
    }

    PW.addStation({
      n: 21,
      title: 'Spacetime',
      hook: 'If you fly to a star and back, do you come home younger?',
      tagline: 'One spacetime, many clocks',
      level: 'Second-year university',
      law: 's² = (ct)² − x²',
      text: 'The board is a map of spacetime: position across, time up, light at 45°. Steel lines are the rest frame. Mint lines are the grid of a frame moving at speed β. Both are right. They disagree on which events happen at the same time, but never on the interval s².',
      controls: controls,
      readoutCore: 1,
      quest: [
        { ask: 'Switch on Twin trip. Speed the traveller up until their clock ends under 4 seconds.',
          done: function (p) { return !!p && !!p.twin && TRIP / s.g < 4; },
          win: 'The faster the traveller goes, the less time passes for them. At home it was 6.4 seconds.' },
        { ask: 'Now slow the traveller right down. Try to make the two clocks agree.',
          done: function (p) { return !!p && !!p.twin && Math.abs(s.beta) <= 0.1; },
          win: 'Only a traveller who barely moves keeps home time. Any real trip brings you back younger.' }
      ],
      bet: {
        options: ['No, the same age', 'Yes, younger', 'No, older'],
        right: 1,
        miss: 'Many expect both twins to age the same. The traveller\'s clock ticks fewer times, so the traveller comes home younger.',
        after: 1
      },
      notYet: 'Clocks run slow near heavy things too, even standing still. This flat map has no gravity, so it cannot say why.',
      notYetAt: 22,
      // No tasks. No prediction: the traveller's time is 6.4·√(1 − β²), a formula to plug a speed into, not a scaling
      // from one case. No boundary: the one threshold on the board (B and C swap order at β = 0.5) is a Try-it already.
      // The why is anchored at the default speed: the readout's first row reads 6.40 s, 5.12 s.
      why: {
        q: 'At 0.6 c the home clock shows 6.40 s for the round trip and the traveller\'s shows 5.12 s. Why is it the traveller who ends younger?',
        options: [
          'Moving clocks run slow, and the traveller is the one moving',
          'Only the traveller turns round; that bent path holds less time',
          'The jolt of the turn-round slows the traveller\'s clock'
        ],
        answer: 1,
        because: [
          'Only half of it: seen from the ship, home is the one moving, and its clock runs slow too. Speed alone cannot say who ends younger.',
          'Yes. Home keeps one steady motion; the traveller swaps to another at the turn. Between the same two events the straight path through spacetime holds the most time.',
          'It is not the jolt: here the turn takes no time and the clock loses nothing in it. The missing 1.28 s builds up evenly along both legs.'
        ]
      },
      // Sound: one click for each whole second a twin's clock passes, at the moments the beads pass the tick marks
      // on the two worldlines. Home clicks high, the traveller low; the traveller clicks fewer times.
      sound: function (p, snd) {
        if (!p || !p.twin) { heard.home = heard.trav = -1; return; }
        var tb = Math.min(s.T, TRIP), h = Math.floor(tb), tr = Math.floor(tb / s.g);
        if (heard.home >= 0 && h > heard.home) snd.tick(880, 0.6);
        if (heard.trav >= 0 && tr > heard.trav) snd.tick(587, 0.6);
        heard.home = h; heard.trav = tr;
      },
      soundNote: 'With Twin trip on, a high click marks each second of the home clock and a lower click each second of the traveller\'s clock.',
      explore: { title: 'Moving clocks', start: { twin: true },
        text: 'The board is a map: place across, time up. The white line is the twin who stays home; the coral line is the twin who flies out and back. Count the ticks: the traveller\'s clock shows fewer. The faster the trip, the fewer ticks.' },
      // The moving frame's world line (the ct′ axis) leans with β: at ct = 5.5 it is at x = 5.5β.
      handles: [ { key: 'beta', at: function (b) { return [5.5 * b, BY + 5.5, 0.1]; } } ],
      build: function (g) {
        var i, k, j, x, t, a;
        board = new THREE.Group();
        board.position.set(0, BY, 0);
        g.add(board);

        // Backing, frame and stand.
        var back = box(2 * XM + 0.3, TM + 0.3, 0.08, PW.mat(C.ink, { rough: 0.9, opacity: 0.8 }));
        back.position.set(0, TM / 2, -0.06);
        board.add(back);
        var rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * XM + 0.3, TM + 0.3, 0.08)), lineMat(C.steel, 0.8));
        rim.position.copy(back.position);
        board.add(rim);
        var stands = [];
        for (i = -1; i <= 1; i += 2) {
          var leg = box(0.18, BY - 0.15, 0.4, PW.mat(C.slate, { rough: 0.7 }));
          leg.position.set(i * 3.8, -0.15 - (BY - 0.15) / 2, -0.06);
          var foot = box(0.9, 0.08, 1.1, PW.mat(C.slate, { rough: 0.7 }));
          foot.position.set(i * 3.8, -BY + 0.04, -0.06);
          board.add(leg, foot);
          stands.push(leg, foot);
        }
        this.voyageStands = stands;                          // voyage: only these need the ground

        // Rest-frame grid, one line per light-second.
        var arr = [];
        for (k = -XM; k <= XM; k++) arr.push(k, 0, 0.01, k, TM, 0.01);
        for (k = 0; k <= 6; k++) arr.push(-XM, k, 0.01, XM, k, 0.01);
        var rest = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat(C.steel, 0.3));
        rest.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
        board.add(rest);
        var steelBar = PW.mat(C.steel, { emissive: 0.5 });
        var ctAxis = bar(steelBar, 0.035), xAxis = bar(steelBar, 0.035);
        setBar(ctAxis, 0, 0, 0, TM, 0.03);
        setBar(xAxis, -XM, 0, XM, 0, 0.03);
        board.add(ctAxis, xAxis);
        for (k = -4; k <= 4; k += 2) {
          if (k !== 0) board.add(place(PW.label(k < 0 ? '−' + (-k) : '' + k, { h: 0.22, color: css(C.steel) }), k, -0.38, 0.1));
        }
        for (k = 2; k <= 6; k += 2) board.add(place(PW.label('' + k, { h: 0.22, color: css(C.steel) }), -XM - 0.36, k, 0.1));
        board.add(place(PW.label('1 m = 1 light-second', { h: 0.2, color: css(C.steel) }), 0, -0.38, 0.1));
        board.add(place(PW.label('ct', { h: 0.26, color: css(C.steel) }), -0.3, TM - 0.25, 0.1));
        board.add(place(PW.label('x', { h: 0.26, color: css(C.steel) }), XM - 0.25, 0.22, 0.1));

        // Light cone of the origin event.
        var amberBar = PW.mat(C.amber, { emissive: 0.8 });
        for (i = -1; i <= 1; i += 2) {
          var cone = bar(amberBar, 0.04);
          setBar(cone, 0, 0, i * XM, XM, 0.035);
          board.add(cone);
        }
        board.add(place(PW.label('light', { h: 0.22, color: css(C.amber) }), -4.45, 4.75, 0.1));

        // Invariant hyperbolas (ct)² − x² = ±1, ±4: the same curves in every frame.
        arr = [];
        for (k = 1; k <= 2; k++) {
          for (j = 0; j < 80; j++) {
            x = -XM + j * 2 * XM / 80; a = x + 2 * XM / 80;
            arr.push(x, Math.sqrt(x * x + k * k), 0.015, a, Math.sqrt(a * a + k * k), 0.015);
          }
          var top = Math.sqrt(XM * XM - k * k);
          for (j = 0; j < 60; j++) {
            t = j * top / 60; a = t + top / 60;
            for (i = -1; i <= 1; i += 2) arr.push(i * Math.sqrt(t * t + k * k), t, 0.015, i * Math.sqrt(a * a + k * k), a, 0.015);
          }
        }
        var hyp = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat(C.violet, 0.75));
        hyp.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
        board.add(hyp);
        var hv = { h: 0.18, color: css(C.violet) };
        board.add(place(PW.label('s² = 1', hv), -3.35, 3.2, 0.1));
        board.add(place(PW.label('s² = 4', hv), -3.2, 4.0, 0.1));
        board.add(place(PW.label('s² = −1', hv), -1.64, 0.5, 0.1));
        board.add(place(PW.label('s² = −4', hv), -3.07, 1.5, 0.1));

        // Moving frame: axes, grid, unit ticks.
        grid = dynLine(THREE.LineSegments, new Float32Array(MAXSEG * 6), lineMat(C.mint, 0.3));
        board.add(grid);
        var mintBar = PW.mat(C.mint, { emissive: 0.8 });
        axT = bar(mintBar, 0.045);
        axX = bar(mintBar, 0.045);
        board.add(axT, axX);
        labT = PW.label('ct′', { h: 0.26, color: css(C.mint) });
        labX = PW.label('x′', { h: 0.26, color: css(C.mint) });
        board.add(labT, labX);
        ticks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8), basic(C.mint), 12);
        ticks.frustumCulled = false;
        board.add(ticks);
        for (k = 0; k < 4; k++) {
          tickLab[k] = PW.label(k < 2 ? 'ct′ = ' + (k + 1) : 'x′ = ' + (k - 1), { h: 0.18, color: css(C.mint) });
          board.add(tickLab[k]);
        }

        // Four events.
        sim = dynLine(THREE.LineSegments, new Float32Array(EV.length * 6), lineMat(C.white, 0.6));
        board.add(sim);
        for (i = 0; i < EV.length; i++) {
          evMesh[i] = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), PW.mat(EV[i].hex, { emissive: 0.9 }));
          evMesh[i].position.set(EV[i].x, EV[i].t, 0.08);
          evLab[i] = PW.label(EV[i].name, { h: 0.22, color: css(EV[i].hex) });
          evLab[i].position.set(EV[i].x + (i === 1 ? -0.2 : 0.2), EV[i].t + 0.3, 0.1);
          board.add(evMesh[i], evLab[i]);
        }
        caption = PW.label('', { h: 0.26 });
        caption.position.set(-2.55, TM - 0.3, 0.1);
        board.add(caption);

        // Twin trip.
        twinGroup = new THREE.Group();
        board.add(twinGroup);
        var homeLine = bar(PW.mat(C.white, { emissive: 0.8 }), 0.05);
        setBar(homeLine, 0, 0, 0, TRIP, 0.05);
        var coralBar = PW.mat(C.coral, { emissive: 0.8 });
        legOut = bar(coralBar, 0.05);
        legBack = bar(coralBar, 0.05);
        twinGroup.add(homeLine, legOut, legBack);
        var tickGeo = new THREE.BoxGeometry(0.3, 0.05, 0.04);
        var tickH = new THREE.InstancedMesh(tickGeo, basic(C.white), 6);
        for (k = 1; k <= 6; k++) { m4.makeTranslation(0, k, 0.07); tickH.setMatrixAt(k - 1, m4); }
        tickT = new THREE.InstancedMesh(tickGeo, basic(C.coral), 7);
        tickH.frustumCulled = false; tickT.frustumCulled = false;
        twinGroup.add(tickH, tickT);
        beadH = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), PW.mat(C.white, { emissive: 0.9 }));
        beadT = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), PW.mat(C.coral, { emissive: 0.9 }));
        twinGroup.add(beadH, beadT);
        countH = PW.label('', { h: 0.26, color: css(C.white) });
        countT = PW.label('', { h: 0.26, color: css(C.coral) });
        countH.position.set(-2.2, TM + 0.42, 0.1);
        countT.position.set(2.2, TM + 0.42, 0.1);
        twinGroup.add(countH, countT);

        // The two "now" lines.
        nowGroup = new THREE.Group();
        board.add(nowGroup);
        nowR = bar(PW.mat(C.white, { emissive: 0.9, opacity: 0.85 }), 0.04);
        nowM = bar(PW.mat(C.mint, { emissive: 1, opacity: 0.9 }), 0.05);
        nowRL = PW.label('', { h: 0.2, color: css(C.white) });
        nowML = PW.label('', { h: 0.2, color: css(C.mint) });
        nowGroup.add(nowR, nowM, nowRL, nowML);
        // Voyage: what travels on. The board, two events, and the traveller's bead when the twin trip is shown.
        this.anchors = function () {
          var a = { board: back, eventA: evMesh[0], eventC: evMesh[2] };
          if (twinGroup.visible) a.traveller = beadT;
          return a;
        };

        var p0 = defaults(controls);
        reset(p0);
        s.T = 3;
        animate(p0);
      },
      reset: reset,
      update: function (dt, p) {
        var beta = clamp(p.beta, -0.95, 0.95);
        if (beta !== s.beta) layout(beta);
        s.T += RATE * dt;
        if (s.T >= LOOP) s.T -= LOOP;
        animate(p);
      },
      readout: function () {
        var A = EV[0], B = EV[1], Cc = EV[2];
        var dt = Cc.t - A.t, dx = Cc.x - A.x;
        var dtp = tP(Cc) - tP(A), dxp = xP(Cc) - xP(A);
        return [
          ['Round trip: home, traveller', fmt(TRIP) + ' s, ' + fmt(TRIP / s.g) + ' s'],
          ['γ', fmt(s.g, 3)],
          ['Event B in the moving frame', 't′ = ' + fmt(tP(B)) + ' s, x′ = ' + fmt(xP(B)) + ' light-s'],
          ['Interval A→C, rest frame', 's² = ' + fmt(dt * dt - dx * dx, 3) + ' light-s²'],
          ['Interval A→C, moving frame', 's² = ' + fmt(dtp * dtp - dxp * dxp, 3) + ' light-s²']
        ];
      },
      panel: {
        title: 'Adding velocities',
        draw: function (ctx, w, h, p) {
          var beta = clamp(p.beta, -0.95, 0.95);
          for (var i = 0; i <= 100; i++) {
            var v = -1 + i / 50;
            pv[i] = v;
            pw[i] = (beta + v) / (1 + beta * v);   // Einstein
            pg[i] = beta + v;                      // Galileo
          }
          var ax = PW.axes(ctx, w, h, { xmin: -1, xmax: 1, ymin: -2, ymax: 2, xLabel: 'v / c, speed inside the moving frame', yLabel: 'w / c', xTicks: 4, yTicks: 4 });
          seg2(ctx, ax, -1, 1, 1, 1, css(C.amber), 1, [3, 3]);
          seg2(ctx, ax, -1, -1, 1, -1, css(C.amber), 1, [3, 3]);
          dashed(ctx, ax, pv, pg, 101, css(C.steel));
          PW.plotLine(ctx, ax, pv, pw, css(C.sky), 2);
          var phi = 0.5 * Math.log((1 + beta) / (1 - beta));   // rapidity, artanh β
          dot(ctx, ax, beta, Math.tanh(2 * phi), css(C.mint), 4);
          var left = Math.min(ax.x0, ax.x1) + 8, topY = Math.min(ax.y0, ax.y1);
          note(ctx, 'Einstein: w = (β + v)/(1 + βv)', left, topY + 12, css(C.sky));
          note(ctx, 'Galileo: w = β + v', left, topY + 26, css(C.steel));
          note(ctx, 'rapidity φ = artanh β = ' + fmt(phi, 3), left, topY + 40, css(C.mint));
          note(ctx, 'boost twice: tanh 2φ = ' + fmt(Math.tanh(2 * phi), 3), left, topY + 54, css(C.mint));
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`ct' = \gamma\,(ct - \beta x), \qquad x' = \gamma\,(x - \beta\,ct), \qquad \gamma = \frac{1}{\sqrt{1-\beta^2}}`,
            note: 'The Lorentz transformation: how a frame moving at speed βc labels the same event.' },
          { tex: String.raw`s^2 = (c\,\Delta t)^2 - \Delta x^2 = (c\,\Delta t')^2 - \Delta x'^2`,
            note: 'The interval between two events is the same in every frame.' },
          { tex: String.raw`\Delta t' = \gamma\left(\Delta t - \frac{\beta\,\Delta x}{c}\right)`,
            note: 'Two events at the same time but in different places are not at the same time in the moving frame.' },
          { tex: String.raw`\tau = \int \sqrt{1 - \frac{v^2}{c^2}}\;dt`,
            note: 'The time a clock shows is the length of its own worldline.' },
          { tex: String.raw`w = \frac{u+v}{1+uv/c^2}, \qquad \varphi = \operatorname{artanh}\beta, \qquad \varphi_w = \varphi_u + \varphi_v`,
            note: 'Speeds do not simply add, but rapidities do. No sum of boosts reaches c.' },
          { tex: String.raw`E^2 = (pc)^2 + (mc^2)^2, \qquad p^\mu = \left(E/c,\ \mathbf{p}\right) = m\gamma\,(c,\ \mathbf{v})`,
            note: 'Energy and momentum form a four-vector. Its invariant length is the rest mass.' }
        ],
        derive: [
          String.raw`Einstein starts from two postulates. One: the laws of physics are the same in every frame that moves at constant velocity. Two: light moves at \(c\) in every such frame. On the board \(c = 1\) and one metre is one light-second, so light runs at 45°.`,
          String.raw`Free bodies move on straight worldlines in both frames, so the change of frame is linear. The moving origin \(x' = 0\) sits at \(x = \beta ct\), hence \(x' = \gamma\,(x - \beta ct)\) with an unknown factor \(\gamma\). By symmetry the way back is \(x = \gamma\,(x' + \beta ct')\).`,
          String.raw`Now use the second postulate. A flash from the origin obeys \(x = ct\) and also \(x' = ct'\). Put both into the two formulas: \(ct' = \gamma(1-\beta)\,ct\) and \(ct = \gamma(1+\beta)\,ct'\). Multiply them: \(\gamma^2(1-\beta^2) = 1\).`,
          String.raw`Solving for the time gives \(ct' = \gamma\,(ct - \beta x)\). The line \(ct' = 0\) is the \(x'\) axis, \(ct = \beta x\). The line \(x' = 0\) is the \(ct'\) axis, \(x = \beta ct\). Both mint axes fold toward the light line by the same angle.`,
          String.raw`For two events, \(\Delta t' = \gamma(\Delta t - \beta\Delta x/c)\). If \(|\Delta x| > c|\Delta t|\), some \(|\beta| < 1\) makes \(\Delta t'\) change sign: the order flips. If one event lies inside the other's light cone, no allowed \(\beta\) can flip it. Cause stays before effect.`,
          String.raw`Put the transformation into \((ct')^2 - x'^2\) and the cross terms cancel: it equals \((ct)^2 - x^2\). So the curves \(s^2 = \pm 1, \pm 4\) are the same in every frame. Each moving axis meets them at its own unit ticks. The tick \(ct' = 1\) sits at height \(ct = \gamma\): that is time dilation. The worldline \(x' = 1\) meets the \(x\) axis at \(x = 1/\gamma\): that is length contraction.`,
          String.raw`A clock moving at speed \(v\) ticks \(d\tau = \sqrt{1 - v^2/c^2}\,dt\). Proper time is arc length in spacetime, and the straight path between two events is the longest one. The traveller's bent path is shorter by \(1/\gamma\). There is no paradox: only one twin changed frames.`,
          String.raw`Write \(\beta = \tanh\varphi\). Then \(\gamma = \cosh\varphi\), \(\gamma\beta = \sinh\varphi\), and a boost is a hyperbolic rotation by \(\varphi\). Two boosts add their angles, which gives \(w = (u+v)/(1+uv/c^2)\). The same invariance applied to \((E/c, \mathbf{p})\) gives \(E^2 = (pc)^2 + (mc^2)^2\).`
        ],
        tryIt: [
          'Set β to 0, then raise it slowly. Expected: the mint grid starts on top of the steel grid, then both mint axes fold toward the amber light line and never cross it. At β = 0.6 the ct′ axis has slope 1/0.6 and the x′ axis has slope 0.6.',
          'Move β from 0.4 to 0.6 and watch the caption. Expected: below 0.5 the moving frame says B before C, above 0.5 it says C before B. B and C lie outside each other\'s light cones (s² = −6.75), so nothing can link them. A to C never flips: s² = 1.25 in both frames.',
          'Switch on the twin trip at β = 0.6. Expected: the home clock ends at 6.4 s and the traveller at 5.1 s, a ratio 1/γ = 0.8. Count the ticks: six on the straight line, five on the bent one.',
          'At β = 0.6 find the mint tick ct′ = 1. Expected: it sits on the violet curve s² = 1 at height ct = γ = 1.25. The moving clock needs 1.25 s of rest-frame time to show 1 s.'
        ],
        facts: [
          'Cosmic-ray muons live 2.2 μs at rest, enough for about 660 m at light speed. They are made many kilometres up and still reach the ground, because their clocks run slow.',
          'GPS satellite clocks gain about 38 μs per day on ground clocks: −7 μs from their speed and +45 μs from the weaker gravity up there. The system corrects for it.',
          'Protons in the Large Hadron Collider at 6.8 TeV have γ ≈ 7250.'
        ],
        refs: [
          'Taylor and Wheeler, Spacetime Physics',
          'Griffiths, Introduction to Electrodynamics, chapter 12'
        ],
        hood: {
          model: String.raw`Flat spacetime with one dimension of space and \(c = 1\). Everything is the Lorentz transformation \(t' = \gamma(t-\beta x)\), \(x' = \gamma(x-\beta t)\), \(\gamma = 1/\sqrt{1-\beta^2}\), applied to four fixed events, A (2, 2), B (−2, 2), C (1, 3.5) and D (−0.5, 4.5) in \((x, t)\), and to grid lines. The twin leaves the origin at \(+\beta\), turns round at once at \(t = 3.2\) s and is home at \(t = 6.4\) s; the traveller's clock reads \(t/\gamma\). There is no dynamics: nothing is integrated.`,
          method: String.raw`Geometry only, redone when β changes: the moving axes, up to 120 grid segments (lines of whole \(x'\) and \(t'\) out to ±27) clipped to the board, six unit ticks on each axis, and each event's line of simultaneity. A sweep clock runs 0.9 rest-frame seconds per second of screen time and loops every 7.6 s. It drives the two "now" lines, the beads on the twins' worldlines and the pulse of an event when a "now" line passes within 0.12 s of it. β is held within ±0.95. No random numbers.`,
          observables: String.raw`γ from β. Event B in the moving frame: the transformation of (−2, 2). The two interval rows work out \(\Delta t^2-\Delta x^2\) from A to C in each frame separately; that both give 1.25 is a check of the code, not an input. Round trip: 6.40 s at home and \(6.40/\gamma\) for the traveller. The caption compares \(t'\) of B and C and calls them simultaneous within 0.005 s. The graph plots \(w = (\beta+v)/(1+\beta v)\) against the Galilean sum, with the rapidity \(\operatorname{artanh}\beta\) and the speed after two equal boosts.`,
          units: String.raw`One metre on the board is one light-second across and one second up, so light runs at 45° and speeds are fractions of \(c\). The sweep runs at 0.9 of real time. Read in SI, the board is about 3 million kilometres wide.`,
          limits: String.raw`One dimension of space: so no aberration, no Thomas rotation and no picture of how a moving object would look. The turn-round is instant, an infinite acceleration: harmless for the clock reading, which depends only on the path, but nothing a traveller would survive. There is no gravity; the GPS figure in the facts needs island 22 as well. Beyond \(|\beta| = 0.95\) the moving grid would crowd into the light line, so the code stops there.`,
          open: String.raw`Is Lorentz symmetry exact? The tests keep tightening. Two optical clocks showed time dilation at speeds below 10 m/s (Chou and others 2010). Photons from a gamma-ray burst about 7 billion light-years away arrived together at energies up to 31 GeV, which rules out a speed of light that changes in proportion to energy unless the scale is above 1.2 Planck energies (Abdo and others 2009). Hundreds of such limits are tabulated (Kostelecký and Russell 2011).`,
          primary: [
            'Einstein, Annalen der Physik 322, 891 (1905)',
            'Minkowski, Physikalische Zeitschrift 10, 104 (1909)',
            'Hafele and Keating, Science 177, 166 and 168 (1972)',
            'Abdo and others, Nature 462, 331 (2009)',
            'Chou, Hume, Rosenband and Wineland, Science 329, 1630 (2010)',
            'Kostelecký and Russell, Reviews of Modern Physics 83, 11 (2011)'
          ]
        }
      },
      data: function (p) {
        var beta = clamp(p.beta, -0.95, 0.95), R = rowsOf(21, 101, 3);
        for (var i = 0; i <= 100; i++) { var v = (i - 50) / 50; R[i][0] = v; R[i][1] = (beta + v) / (1 + beta * v); R[i][2] = beta + v; }
        return { title: 'Adding velocities', cols: ['v/c inside the moving frame', 'w/c, Einstein', 'w/c, Galileo'], rows: R };
      }
    });
  })();

  // ───────────────────────── 22. Curved spacetime ─────────────────────────
  (function () {
    // Units G = M = c = 1: lengths and times in units of GM/c². Horizon 2, photon sphere 3, ISCO 6.
    var S = 0.27;                              // m of scene per M
    var R_OUT = 21, R_MAX = 22;                // funnel rim and relaunch radius, M
    var Z_OUT = 2 * Math.sqrt(2 * (R_OUT - 2));
    var Y0 = 3.8, TILT = 22 * Math.PI / 180;   // rim height, and tilt toward the camera
    var RATE = 45;                             // M of proper time per island second
    var VC = 2.4;                              // m/s, pace of the light bead along the funnel
    var LIFT = 0.06;
    var H_RAY = 0.004, PHI_MAX = 16, MAXP = 4100;
    var B_CRIT = 3 * Math.sqrt(3);
    var y = new Float64Array(3), yn = new Float64Array(3);   // (r, dr/dτ, φ): planet, Newton ghost
    var k1 = new Float64Array(3), k2 = new Float64Array(3), k3 = new Float64Array(3), k4 = new Float64Array(3);
    var cls = { kind: '', eps: 0, acc: 0, rp: NaN, ra: NaN };
    var s = { kind: '', L: NaN, r0: NaN, b: NaN, hold: 0, frame: 0, adv: NaN, lastPeri: NaN, nPeri: 0, weak: NaN,
      ghostLive: false, tau: 0, rayEnd: '', bend: NaN, nPath: 0, arc: 0, idx: 0, rNow: 14, safe: false, view: R_MAX };
    var fun, planet, ghost, photon, trailP, trailG, trailL, arrV, labV, marks = [], pathLine, refLine, bendLab;
    var funLabs = [];                          // fixed labels on the funnel, kept readable when the funnel shrinks
    function keepLab(lab) { lab.userData.base = lab.scale.clone(); funLabs.push(lab); return lab; }
    var pathR = new Float32Array(MAXP), pathS = new Float32Array(MAXP);
    var v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
    var NC = 160, cr = new Float32Array(NC), cv = new Float32Array(NC), cn = new Float32Array(NC);
    var hc = [];                               // the card's hill-and-ball curve, rewritten in place
    for (var ih = 0; ih < NC; ih++) hc.push([0, 0]);
    // The old model's ghost (island 6): Newton's orbit from the same launch, a pale dashed line with a pale dot.
    var NG = 321, yd = new Float64Array(3), ghLine, ghDot, ghLab;
    var gh = { on: false, L: NaN, r0: NaN, view: NaN, live: false, T: 0 };

    var controls = [
      { key: 'kind', label: 'What moves', lvl: 1, type: 'select', value: 'planet', options: [
        { value: 'planet', label: 'Planet' },
        { value: 'newton', label: 'Planet + Newton ghost' },
        { value: 'light', label: 'Light ray' }] },
      { key: 'L', label: 'Angular momentum L', plain: 'Sideways speed at the start', lvl: 1, when: { kind: ['planet', 'newton'] }, hardMin: 0, hardMax: 8, min: 3, max: 5, step: 0.01, value: 3.9, unit: 'M' },
      { key: 'r0', label: 'Starting radius', lvl: 2, when: { kind: ['planet', 'newton'] }, hardMin: 3, hardMax: 40, min: 7, max: 20, step: 0.1, value: 14, unit: 'M' },
      { key: 'b', label: 'Light: impact parameter b', plain: 'How far off-centre the light aims', lvl: 1, when: { kind: 'light' }, hardMin: 1, hardMax: 20, min: 3, max: 10, step: 0.01, value: 6, unit: 'M' },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1, when: { kind: ['planet', 'newton'] } }
    ];

    // Flamm's paraboloid z(r) = 2√(r_s(r − r_s)), hung below the rim: height in metres at radius r (M).
    function fy(r) { return S * (2 * Math.sqrt(2 * Math.max(r - 2, 0)) - Z_OUT); }
    function put(v, r, phi) {
      return v.set(r * Math.cos(phi) * S, fy(r) + LIFT, r * Math.sin(phi) * S);
    }
    function veff(r, L2, gr) { return -1 / r + L2 / (2 * r * r) - gr * L2 / (r * r * r); }

    // Geodesic in proper time: d²r/dτ² = −M/r² + L²/r³ − 3ML²/r⁴, dφ/dτ = L/r². gr = 0 drops the last term (Newton).
    function deriv(r, pr, L2, gr, out) {
      var r2 = r * r;
      out[0] = pr;
      out[1] = -1 / r2 + L2 / (r2 * r) - gr * 3 * L2 / (r2 * r2);
      out[2] = Math.sqrt(L2) / r2;
    }
    function rk4(q, h, L2, gr) {
      deriv(q[0], q[1], L2, gr, k1);
      deriv(q[0] + 0.5 * h * k1[0], q[1] + 0.5 * h * k1[1], L2, gr, k2);
      deriv(q[0] + 0.5 * h * k2[0], q[1] + 0.5 * h * k2[1], L2, gr, k3);
      deriv(q[0] + h * k3[0], q[1] + h * k3[1], L2, gr, k4);
      for (var i = 0; i < 3; i++) q[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
    function notePeri(phi, r) {
      if (s.nPeri > 0) s.adv = phi - s.lastPeri - TAU;
      s.lastPeri = phi;
      var m = marks[s.nPeri % marks.length];
      put(m.position, r, phi);
      m.visible = true;
      s.nPeri++;
    }
    // RK4 with substeps that shrink near the hole. Returns false once the body reaches the horizon.
    function advance(q, dtau, L2, gr, rec) {
      var left = dtau, n = 0;
      while (left > 1e-9 && n++ < 400) {
        var h = Math.min(left, 0.03 * Math.pow(q[0], 1.5));
        var pr0 = q[1], ph0 = q[2];
        rk4(q, h, L2, gr);
        if (rec && pr0 < 0 && q[1] >= 0) { notePeri(ph0 + (q[2] - ph0) * (-pr0) / (q[1] - pr0), q[0]); s.safe = true; }
        left -= h;
        if (!(q[0] > 2.02)) { q[0] = 2; return false; }
      }
      return true;
    }
    // Turning points from ½ṙ² + V_eff = ε. With r0 one root, the others solve ε r² + (1 + ε r0) r − L²/r0 = 0.
    function classify(L, r0) {
      var L2 = L * L, eps = veff(r0, L2, 1);
      var acc = -1 / (r0 * r0) + L2 / (r0 * r0 * r0) - 3 * L2 / (r0 * r0 * r0 * r0);
      var a = eps, b = 1 + eps * r0, c = -L2 / r0, lo = NaN, hi = NaN;
      if (Math.abs(a) < 1e-12) { lo = hi = -c / b; }
      else {
        var disc = b * b - 4 * a * c;
        if (disc >= 0) {
          var sq = Math.sqrt(disc), q = -0.5 * (b + (b >= 0 ? sq : -sq));
          lo = Math.min(q / a, c / q); hi = Math.max(q / a, c / q);
        }
      }
      cls.eps = eps; cls.acc = acc; cls.rp = NaN; cls.ra = NaN;
      if (Math.abs(acc) < 1e-9) { cls.kind = 'circular'; cls.rp = cls.ra = r0; }
      else if (acc < 0) {      // falls inward first: is there a turning point between the horizon and r0?
        var t = (hi < r0 - 1e-9 && hi > 2) ? hi : (lo < r0 - 1e-9 && lo > 2) ? lo : NaN;
        if (isNaN(t)) cls.kind = 'plunge'; else { cls.kind = 'bound'; cls.rp = t; cls.ra = r0; }
      } else {                 // moves outward first: is there a turning point beyond r0?
        var t2 = lo > r0 + 1e-9 ? lo : hi > r0 + 1e-9 ? hi : NaN;
        if (isNaN(t2)) cls.kind = 'escape'; else { cls.kind = 'bound'; cls.rp = r0; cls.ra = t2; }
      }
    }

    // Light: d²u/dφ² + u = 3Mu², u = 1/r, started at infinity (u = 0, du/dφ = 1/b). The whole ray is traced at once.
    function traceRay(b) {
      var u = 0, up = 1 / b, phi = 0, steps = 0, n = 0, h = H_RAY;
      var a = pathLine.geometry.attributes.position.array, pa = a;
      s.rayEnd = 'orbiting'; s.bend = NaN;
      while (phi < PHI_MAX) {
        var a1 = 3 * u * u - u, u2 = u + 0.5 * h * up, p2 = up + 0.5 * h * a1;
        var a2 = 3 * u2 * u2 - u2, u3 = u + 0.5 * h * p2, p3 = up + 0.5 * h * a2;
        var a3 = 3 * u3 * u3 - u3, u4 = u + h * p3, p4 = up + h * a3;
        var a4 = 3 * u4 * u4 - u4;
        var un = u + h / 6 * (up + 2 * p2 + 2 * p3 + p4), pn = up + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4);
        if (un <= 0 && steps > 0) {
          s.rayEnd = 'escape';
          s.bend = phi + h * u / (u - un) - Math.PI;     // total turning minus the half turn of a straight line
          break;
        }
        u = un; up = pn; phi += h; steps++;
        if (u >= 1 / R_MAX && n < MAXP) {
          var r = Math.max(1 / u, 2);
          put(v1, r, phi);
          a[n * 3] = v1.x; a[n * 3 + 1] = v1.y; a[n * 3 + 2] = v1.z;
          pathR[n] = r;
          pathS[n] = n === 0 ? 0 : pathS[n - 1] + Math.sqrt(
            Math.pow(v1.x - a[n * 3 - 3], 2) + Math.pow(v1.y - a[n * 3 - 2], 2) + Math.pow(v1.z - a[n * 3 - 1], 2));
          n++;
        }
        if (u >= 0.5) { s.rayEnd = 'capture'; break; }
      }
      s.nPath = n;
      pathLine.geometry.setDrawRange(0, n);
      pathLine.geometry.attributes.position.needsUpdate = true;
      // The straight line the ray would follow in flat space, laid on the funnel.
      a = refLine.geometry.attributes.position.array;
      var xe = Math.sqrt(R_MAX * R_MAX - b * b);
      for (var i = 0; i < 64; i++) {
        var x = xe * (1 - 2 * i / 63), rr = Math.sqrt(x * x + b * b);
        a[i * 3] = x * S; a[i * 3 + 1] = fy(rr) + LIFT; a[i * 3 + 2] = b * S;
      }
      refLine.geometry.attributes.position.needsUpdate = true;
      if (n > 0) bendLab.position.set(pa[(n - 1) * 3], pa[(n - 1) * 3 + 1] + 0.45, pa[(n - 1) * 3 + 2]);
      setText(bendLab, s.rayEnd === 'escape' ? 'bent by ' + fmt(s.bend * DEG, 0) + '°'
        : s.rayEnd === 'capture' ? 'captured' : 'circling');
    }

    // ── The old model's ghost ──
    // Matched with the relativistic run: the same mass M = 1, the same starting radius r0, the same radial velocity
    // (zero) and the same angular momentum per unit mass L = r² dφ/dt, so the same sideways velocity L/r0 at launch,
    // in the island's own coordinates (r, φ), with the planet's proper time read as Newton's time.
    // Newton's path from that launch is the conic u(φ) = 1/L² + (1/r0 − 1/L²) cos φ, u = 1/r: exact, no integration.
    // Clipping: only the part with 2 M ≤ r ≤ the edge of the map is drawn (the funnel has no surface inside 2 M).
    // A bound orbit is drawn on both sides of the launch point (the whole ellipse when it fits), an escaping one
    // from the launch point outward only, and L = 0 is the straight fall to the centre.
    function ghostPath(L, r0, view) {
      var pos = ghLine.geometry.attributes.position, a = pos.array, ld = ghLine.geometry.attributes.lineDistance;
      var L2 = L * L, i, r, phi, d = 0, im = NG >> 3;
      var radial = L2 < 1e-6, A = radial ? 0 : 1 / L2, B = 1 / r0 - A;
      var bound = radial || L2 < 2 * r0, end = Math.PI;
      if (!radial && Math.abs(B) > 1e-12) end = Math.acos(clamp(((B > 0 ? 1 / view : 0.5) - A) / B, -1, 1));
      if (!radial && B < 0 && end < Math.PI - 1e-6) im = (NG * 3) >> 3;   // cut by the hole: label out on the open stretch, not at the cut
      for (i = 0; i < NG; i++) {
        if (radial) { r = r0 + (2 - r0) * i / (NG - 1); phi = 0; }
        else {
          phi = bound ? end * (2 * i / (NG - 1) - 1) : end * i / (NG - 1);
          r = clamp(1 / Math.max(A + B * Math.cos(phi), 1e-9), 2, view);
        }
        put(v1, r, phi);
        if (i > 0) d += Math.sqrt(Math.pow(v1.x - a[i * 3 - 3], 2) + Math.pow(v1.y - a[i * 3 - 2], 2) + Math.pow(v1.z - a[i * 3 - 1], 2));
        a[i * 3] = v1.x; a[i * 3 + 1] = v1.y; a[i * 3 + 2] = v1.z;
        ld.array[i] = d;
        if (i === im) ghLab.position.set(v1.x, v1.y + 0.3, v1.z);
      }
      pos.needsUpdate = true; ld.needsUpdate = true;
      gh.L = L; gh.r0 = r0; gh.view = view;
      // Newton's period 2π a^{3/2}, a = −1/(2ε), for a bound orbit: lets a late switch-on catch up cheaply.
      var e = L2 / (2 * r0 * r0) - 1 / r0;
      gh.T = e < -1e-9 ? TAU * Math.pow(-0.5 / e, 1.5) : 0;
    }
    // The pale dot: Newton's equation of motion (the geodesic equation without its last term), same RK4 and substeps.
    // It stops for good on reaching the centre (r < 0.3 M) or 300 M; inside 2 M it runs on unseen.
    function ghostMove(dtau, L2, cap) {
      var left = dtau, n = 0;
      while (gh.live && left > 1e-9) {
        if (n++ >= cap) { if (cap > 400) gh.live = false; break; }
        var h = Math.min(left, 0.03 * Math.pow(yd[0], 1.5));
        rk4(yd, h, L2, 0);
        left -= h;
        if (!(yd[0] > 0.3 && yd[0] < 300)) gh.live = false;
      }
    }
    function ghostStart(tau) {
      var L = clamp(s.L, 0, 8);
      yd[0] = clamp(s.r0, 3, 40); yd[1] = 0; yd[2] = 0;
      gh.live = true;
      if (tau > 0) ghostMove(gh.T > 0 ? tau % gh.T : tau, L * L, 40000);
    }
    // Called every frame; does work only when the toggle or the launch has changed.
    function ghostSync(p) {
      var on = !!p.ghost && s.kind !== 'light';
      if (on && (!gh.on || gh.L !== clamp(s.L, 0, 8) || gh.r0 !== clamp(s.r0, 3, 40) || gh.view !== s.view)) {
        ghostPath(clamp(s.L, 0, 8), clamp(s.r0, 3, 40), s.view);
        if (!gh.on) ghostStart(s.tau);
      }
      if (on !== gh.on) {
        gh.on = on;
        ghLine.visible = on; ghLab.visible = on;
        if (!on) ghDot.visible = false;
      }
    }

    function show(kind) {
      var light = kind === 'light';
      planet.visible = !light; trailP.object.visible = !light; arrV.visible = false; labV.visible = !light;
      ghost.visible = false; trailG.object.visible = kind === 'newton';
      photon.visible = light; trailL.object.visible = light; pathLine.visible = light; refLine.visible = light; bendLab.visible = light;
      if (light) for (var i = 0; i < marks.length; i++) marks[i].visible = false;
    }

    function draw() {
      if (s.kind === 'light') {
        var n = s.nPath, a = pathLine.geometry.attributes.position.array, i = s.idx;
        if (n < 2) return;
        var d = pathS[i + 1] - pathS[i], f = d > 0 ? clamp((s.arc - pathS[i]) / d, 0, 1) : 0;
        photon.position.set(a[i * 3] + f * (a[i * 3 + 3] - a[i * 3]), a[i * 3 + 1] + f * (a[i * 3 + 4] - a[i * 3 + 1]),
          a[i * 3 + 2] + f * (a[i * 3 + 5] - a[i * 3 + 2]));
        s.rNow = pathR[i] + f * (pathR[i + 1] - pathR[i]);
        return;
      }
      var r = y[0], pr = y[1], phi = y[2], co = Math.cos(phi), si = Math.sin(phi);
      put(planet.position, r, phi);
      s.rNow = r;
      // Velocity along the funnel surface, per unit proper time.
      var w = s.L / r, slope = r > 2.001 ? 2 / Math.sqrt(2 * (r - 2)) : 0;
      v2.set((pr * co - w * si) * S, slope * pr * S, (pr * si + w * co) * S).multiplyScalar(9);
      var len = v2.length();
      if (len > 1.5) v2.multiplyScalar(1.5 / len);
      arrV.setVec(planet.position, v2);
      labV.position.copy(planet.position).addScaledVector(v2, 1.15);
      labV.position.y += 0.2;
      var gOn = s.kind === 'newton' && yn[0] <= s.view;
      ghost.visible = gOn;
      if (gOn) put(ghost.position, yn[0], yn[2]);
      if (gh.on) {
        ghDot.visible = gh.live && yd[0] >= 2 && yd[0] <= s.view;
        if (ghDot.visible) put(ghDot.position, yd[0], yd[2]);
      }
    }

    function launch(p) {
      var kind = p.kind === 'light' || p.kind === 'newton' ? p.kind : 'planet';
      s.kind = kind; s.L = p.L; s.r0 = p.r0; s.b = p.b;
      s.hold = 0; s.frame = 0; s.safe = false; s.tau = 0;
      trailP.clear(); trailG.clear(); trailL.clear();
      show(kind);
      var L = clamp(p.L, 0, 8), r0 = clamp(p.r0, 3, 40);
      // The map ends at R_MAX. A typed starting radius beyond it shrinks the whole funnel so the orbit still fits;
      // the planet then rides the continuation of the surface outside the drawn rim.
      s.view = kind === 'light' ? R_MAX : Math.max(R_MAX, r0 + 2);
      fun.scale.setScalar(R_MAX / s.view);
      // The labels shrink less than the funnel they sit on (by the square root), so they stay readable.
      for (var fl = 0; fl < funLabs.length; fl++) funLabs[fl].scale.copy(funLabs[fl].userData.base).multiplyScalar(Math.sqrt(s.view / R_MAX));
      classify(L, r0);
      if (kind === 'light') {
        traceRay(clamp(p.b, 1, 20));
        s.arc = 0; s.idx = 0;
      } else {
        y[0] = r0; y[1] = 0; y[2] = 0;
        yn[0] = r0; yn[1] = 0; yn[2] = 0;
        s.ghostLive = true;
        s.adv = NaN; s.lastPeri = NaN; s.nPeri = 0;
        for (var i = 0; i < marks.length; i++) marks[i].visible = false;
        s.weak = cls.kind === 'bound' ? 6 * Math.PI * (cls.rp + cls.ra) / (2 * cls.rp * cls.ra) : NaN;   // 6πM/(a(1 − e²))
        if (cls.acc > 0) notePeri(0, r0);   // starts at its closest point
      }
      if (gh.on) ghostStart(0);
      ghostSync(p);
      draw();
    }

    function step(dt, p) {
      if (s.hold > 0) {
        s.hold -= dt;
        if (s.hold <= 0) { var keep = s.safe; launch(p); s.safe = keep; }   // the same throw again: it stays proven
        return;
      }
      if (s.kind === 'light') {
        var n = s.nPath;
        if (n < 2) return;
        s.arc += VC * dt;
        while (s.idx < n - 2 && pathS[s.idx + 1] < s.arc) s.idx++;
        if (s.arc >= pathS[n - 1]) { s.arc = pathS[n - 1]; s.hold = 0.9; }
        draw();
        trailL.push(photon.position);
        return;
      }
      var L = clamp(s.L, 0, 8), L2 = L * L;
      s.tau += RATE * dt;
      if (gh.on) ghostMove(RATE * dt, L2, 400);
      if (!advance(y, RATE * dt, L2, 1, true)) s.hold = 1.0;        // crossed the horizon
      else if (y[0] > s.view) { s.hold = 0.5; s.safe = true; }        // left the map without falling in
      if (s.kind === 'newton' && s.ghostLive) {
        advance(yn, RATE * dt, L2, 0, false);
        if (yn[0] > 300) s.ghostLive = false;
      }
      draw();
      if ((s.frame++ & 1) === 0) {
        trailP.push(planet.position);
        if (ghost.visible) trailG.push(ghost.position);
      }
    }

    // Quest latch: with these settings the planet has come through a closest approach, or left the map, without falling in.
    function survived() { return s.kind !== 'light' && s.safe; }

    function status() {
      if (s.kind === 'light') {
        return s.rayEnd === 'capture' ? 'captured light'
          : s.rayEnd === 'escape' ? (s.bend > TAU ? 'loops the hole, then escapes' : 'bent, then escapes')
          : 'circles the photon sphere';
      }
      return cls.kind === 'plunge' ? 'plunges into the hole'
        : cls.kind === 'escape' ? 'escapes'
        : cls.kind === 'circular' ? 'circular orbit'
        : cls.ra > s.view ? 'bound orbit, too wide to show' : 'bound orbit';
    }

    PW.addStation({
      n: 22,
      title: 'Curved spacetime',
      hook: 'How close can a planet circle a black hole before it falls in?',
      tagline: 'Gravity is curved spacetime',
      level: 'Graduate',
      law: 'V = −M/r + L²/2r² − ML²/r³',
      text: 'A planet circles a black hole, shown in the planet\'s own time. The funnel shows how the hole stretches space. Close in, gravity is stronger than Newton says, so the orbit does not close: it turns like a rosette. No circular orbit lasts inside the coral ring. Light bends too, and can be caught.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'The planet keeps falling in. Raise its sideways speed until its closest pass stays above 10.',
          done: function () { return survived() && (cls.kind !== 'bound' || cls.rp > 10 || cls.acc > 0); },
          win: 'With enough sideways speed the planet swings round the hole and back out, again and again.' },
        { ask: 'Now slow it bit by bit until its closest pass is under 8, without falling in.',
          done: function () { return survived() && cls.kind === 'bound' && cls.rp < 8; },
          win: 'It can skim very close and still swing back out. Keep slowing it and, below one speed, it is gone for good.' }
      ],
      bet: {
        options: ['Just above its edge', 'Well outside its edge'],
        right: 1,
        miss: 'Many expect a fast planet can circle just above the edge. No circle lasts inside the coral ring, three times farther out.'
      },
      notYet: 'Here gravity bends space round one black hole. What does it do to the whole universe, full of matter everywhere?',
      notYetAt: 28,
      ghost: {
        of: 6,
        text: 'The pale dashed line is the orbit Newton\'s gravity predicts from the same launch. Far from the hole the two agree. Close in, the real orbit turns and never closes. Newton allows circles at any distance; the real hole does not.'
      },
      tasks: [
        // No prediction here. The advance has a clean rule only far from the hole (6πM/L², the weak-field row); on
        // this map the measured advance is 1.3 times that at the rim and more closer in (1.8 times at the default),
        // so no ratio argument holds within 10 %.
        // Boundary: how near to Newton can an orbit on this map get? Newton's oval closes (advance zero). Swept with
        // this island's own reset and update, L 4.70 to 5.00 in steps of 0.01, starting radius 15 to 20 M in steps of
        // 0.25 (651 set-ups, up to 90 s each): 229 stay on the map, 138 advance by less than 75°, the least is 66.4°
        // (L 4.94 from 20 M). From 14 M no L does it: 91° at L 4.5, and wider orbits leave the map.
        // The advance hangs on L far more than on the starting radius (91° at L 4.5 from 14 M and from 20 M alike);
        // a larger L needs a start farther out to stay on the map. Checker's own integration, whole slider grid
        // (radius in steps of 0.5, L in steps of 0.02): wins from 17 M outward only, least 66.4° (L 4.94 from 20 M);
        // from 14 M the least is 87° (L 4.56).
        // No tick-box condition: at a winning set-up Newton's oval runs off the map, so the box shows nothing to compare.
        { text: 'Find an orbit that stays on the map and whose closest point moves on by less than 75° per orbit. In Newton\'s gravity it would not move at all.',
          hint: 'From 14 M no setting does it. Raise Starting radius towards 20 M, then tune Angular momentum L until the orbit just stays inside the rim.',
          done: function () { return cls.kind === 'bound' && cls.ra <= s.view && s.adv * DEG < 75; },
          none: function () {
            if (s.kind === 'light') return 'A light ray has no orbit to measure. Pick Planet under What moves.';
            if (cls.kind === 'plunge') return 'This planet falls in: no orbit to measure. Raise Angular momentum L.';
            if (cls.kind === 'escape' || (cls.kind === 'bound' && cls.ra > s.view)) return 'This orbit leaves the map. Lower Angular momentum L a little.';
            if (s.adv * DEG >= 75) return 'This orbit turns by more than 75° each lap. Raise Angular momentum L. If it then leaves the map, start farther out.';
            return '';
          },
          at: { kind: 'planet', L: 4.9, r0: 20 },
          say: 'Even by the rim the real orbit turns about a fifth of a turn each lap. Newton\'s would close on itself. They agree only much farther out than this map goes.' }
      ],
      // Sweep: "Clock rate of a static observer" (row 4) is read where the body happens to be 4 s into the run, one
      // moment of a moving thing, not a result. Row 0 is words. For a planet row 2 (the advance, measured) needs two
      // closest passes: at least 223 M of the planet's time anywhere on the sliders, and a sweep run is 4 s = 180 M,
      // so it would give no number at every point. For light row 3 starts with words.
      sweep: { rows: function () { return s.kind === 'light' ? [1, 2] : [1, 3]; } },      // by the state the readout itself goes by
      // Anchor: L = 4 from 20 M. 8.2 M is the readout's closest radius; 13.3 M is where the Newton column of this
      // island's data table comes back to its value at 20 M (13.33).
      why: {
        q: 'Launched from 20 M with angular momentum L = 4 (distance times sideways speed), the planet dips to 8.2 M. Newton\'s orbit from the same launch turns back at 13.3 M. Why does the real planet go deeper?',
        options: [
          'The planet rolls down the slope of the funnel',
          'Gravity gets stronger close in, so close passes go deeper',
          'An extra inward pull grows with sideways speed and wins close in'
        ],
        answer: 2,
        because: [
          'It is not the funnel: that maps stretched space and is no bowl. What steers the planet is the hill on the graph, which drops away close in.',
          'True, but Newton\'s orbit has that pull too, and it turns back at 13.3 M. Something Newton lacks must take the planet on down to 8.2 M.',
          'Yes. Einstein\'s gravity has one more inward pull than Newton\'s. It grows with the sideways speed and rises fastest close in, so the planet turns back later, deeper down.'
        ]
      },
      explore: { title: 'Black hole', start: { kind: 'planet', L: 3.6, r0: 20 } },
      tools: {
        // Hill and ball: the curve of the "Effective potential" graph, the ball at the body's present radius,
        // the dashed level at its conserved energy. Light has its own hill W(r) and the level 1/b².
        hill: function () {
          var i, r, rn;
          if (s.kind === 'light') {
            var b = clamp(s.b, 1, 20), lvl = 1 / (b * b);
            for (i = 0; i < NC; i++) { r = 2 + i * (R_MAX - 2) / (NC - 1); hc[i][0] = r; hc[i][1] = (1 - 2 / r) / (r * r); }
            rn = clamp(s.rNow, 2, R_MAX);
            return { curve: hc, ball: rn, level: lvl, range: [0, Math.max(0.045, lvl * 1.12)],
              note: 'Light ray at ' + PW.fmt(rn, 1) + ' M, level 1/b² ' + PW.fmt(lvl, 3) + ', hill top 0.037' };
          }
          var L = clamp(s.L, 0, 8), L2 = L * L, top = 0.02, rTop = s.view;
          if (L2 > 12) top = Math.max(top, veff((L2 - L * Math.sqrt(L2 - 12)) / 2, L2, 1));
          top = Math.max(top, cls.eps) + 0.02;
          for (i = 0; i < NC; i++) { r = 2 + i * (rTop - 2) / (NC - 1); hc[i][0] = r; hc[i][1] = veff(r, L2, 1); }
          rn = clamp(s.rNow, 2, rTop);
          return { curve: hc, ball: rn, level: cls.eps, range: [Math.min(-0.12, cls.eps - 0.02), top],
            note: 'Planet at ' + PW.fmt(rn, 1) + ' M, energy ' + PW.fmt(cls.eps, 3) };
        }
      },
      build: function (g) {
        var i, j, r, a, arr = [], posts = [];
        fun = new THREE.Group();
        fun.position.set(0, Y0, 0);
        fun.rotation.x = TILT;
        g.add(fun);

        // Stand: a hoop at the rim on two posts, and a plinth under the hole.
        var steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
        for (i = -1; i <= 1; i += 2) {
          var post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, Y0, 10), steel);
          post.position.set(i * (R_OUT * S + 0.06), Y0 / 2, 0);
          g.add(post);
          posts.push(post);
        }
        var hoopGeo = new THREE.TorusGeometry(R_OUT * S, 0.03, 8, 96);
        hoopGeo.rotateX(Math.PI / 2);
        var hoop = new THREE.Mesh(hoopGeo, steel);
        fun.add(hoop);
        var plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.12, 24), PW.mat(C.slate, { rough: 0.7 }));
        plinth.position.set(0, 0.06, fy(2) * Math.sin(TILT));
        g.add(plinth);

        // Flamm's paraboloid: faint fill plus a grid of circles and radial lines.
        var prof = [];
        for (i = 0; i <= 40; i++) { r = 2 + (R_OUT - 2) * (i / 40) * (i / 40); prof.push(new THREE.Vector2(r * S, fy(r))); }
        var fill = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), new THREE.MeshBasicMaterial({
          color: C.violet, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
        fun.add(fill);
        var rings = [2.5, 4, 5, 8, 10, 12, 14, 16, 18, 20];
        for (i = 0; i < rings.length; i++) {
          r = rings[i];
          for (j = 0; j < 72; j++) {
            a = j / 72 * TAU; var a2 = (j + 1) / 72 * TAU;
            arr.push(r * Math.cos(a) * S, fy(r), r * Math.sin(a) * S, r * Math.cos(a2) * S, fy(r), r * Math.sin(a2) * S);
          }
        }
        for (j = 0; j < 24; j++) {
          a = j / 24 * TAU;
          for (i = 0; i < 36; i++) {
            r = 2 + (R_OUT - 2) * (i / 36) * (i / 36); var rb = 2 + (R_OUT - 2) * ((i + 1) / 36) * ((i + 1) / 36);
            arr.push(r * Math.cos(a) * S, fy(r), r * Math.sin(a) * S, rb * Math.cos(a) * S, fy(rb), rb * Math.sin(a) * S);
          }
        }
        var wire = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat(C.steel, 0.32));
        wire.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
        fun.add(wire);

        // Horizon, photon sphere, innermost stable circular orbit.
        var hole = new THREE.Mesh(new THREE.SphereGeometry(2 * S, 32, 20), new THREE.MeshBasicMaterial({ color: 0x000000 }));
        hole.position.set(0, fy(2), 0);
        fun.add(hole);
        function ring(rM, hex, tube) {
          var geo = new THREE.TorusGeometry(rM * S, tube, 8, 96);
          geo.rotateX(Math.PI / 2);
          var m = new THREE.Mesh(geo, basic(hex));
          m.position.set(0, fy(rM) + 0.01, 0);
          fun.add(m);
        }
        ring(2.03, C.white, 0.02);
        ring(3, C.amber, 0.02);
        ring(6, C.coral, 0.02);
        fun.add(place(keepLab(PW.label('horizon  r = 2M', { h: 0.2 })), 0, fy(2) + 0.1, 2 * S + 0.5));
        fun.add(place(keepLab(PW.label('photon sphere  r = 3M', { h: 0.2, color: css(C.amber) })), -3 * S - 0.9, fy(3) + 0.3, 0));
        fun.add(place(keepLab(PW.label('innermost stable circular orbit  r = 6M', { h: 0.2, color: css(C.coral) })), -6 * S - 1.7, fy(6) + 0.32, 0));
        for (i = 10; i <= 20; i += 5) {
          var tk = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), basic(C.steel));
          tk.position.set(0, fy(i) + 0.02, -i * S);
          fun.add(tk);
          fun.add(place(keepLab(PW.label(i + ' M', { h: 0.2, color: css(C.steel) })), 0, fy(i) + 0.26, -i * S));
        }

        // Movers.
        trailP = PW.trail(C.sky, 1400);
        trailG = PW.trail(C.steel, 520);
        trailL = PW.trail(C.amber, 1200);
        fun.add(trailP.object, trailG.object, trailL.object);
        planet = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 12), PW.mat(C.sky, { emissive: 0.6, rough: 0.5 }));
        ghost = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), PW.mat(C.steel, { emissive: 0.4, opacity: 0.7 }));
        photon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), basic(C.amber));
        fun.add(planet, ghost, photon);
        arrV = PW.arrow(C.mint);
        labV = keepLab(PW.label('v', { h: 0.2, color: css(C.mint) }));
        fun.add(arrV, labV);
        for (i = 0; i < 6; i++) {
          marks[i] = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), basic(C.mint));
          marks[i].visible = false;
          fun.add(marks[i]);
        }
        pathLine = dynLine(THREE.Line, new Float32Array(MAXP * 3), lineMat(C.amber, 0.35));
        refLine = dynLine(THREE.Line, new Float32Array(64 * 3), lineMat(C.steel, 0.5));
        bendLab = PW.label('', { h: 0.24, color: css(C.amber) });
        fun.add(pathLine, refLine, bendLab);
        // The old model's ghost: hidden, and so not drawn, until the toggle is on.
        ghLine = dynLine(THREE.Line, new Float32Array(NG * 3), new THREE.LineDashedMaterial({
          color: C.paper, dashSize: 0.13, gapSize: 0.09, transparent: true, opacity: 0.75 }));
        ghLine.computeLineDistances();                       // makes the lineDistance attribute; ghostPath rewrites it in place
        ghLine.geometry.attributes.lineDistance.setUsage(THREE.DynamicDrawUsage);
        ghDot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), basic(C.paper, 0.85));
        ghLab = keepLab(PW.label('Newton\'s orbit', { h: 0.2, color: css(C.paper) }));
        ghLine.visible = ghDot.visible = ghLab.visible = false;
        fun.add(ghLine, ghDot, ghLab);
        // Voyage: what travels on. The hole, the planet (or the light bead in light mode), the rim hoop.
        this.anchors = function () {
          return s.kind === 'light' ? { hole: hole, photon: photon, hoop: hoop } : { hole: hole, planet: planet, hoop: hoop };
        };
        this.voyageStands = posts.concat([plinth]);          // voyage: only these need the ground
        launch(defaults(controls));
      },
      reset: launch,
      update: function (dt, p) {
        var kind = p.kind === 'light' || p.kind === 'newton' ? p.kind : 'planet';
        if (kind !== s.kind || (kind === 'light' ? p.b !== s.b : (p.L !== s.L || p.r0 !== s.r0))) launch(p);
        ghostSync(p);
        step(dt, p);
      },
      readout: function () {
        var clock = fmt(Math.sqrt(Math.max(0, 1 - 2 / s.rNow)), 3) + ' at r = ' + fmt(s.rNow, 1) + ' M';
        if (s.kind === 'light') {
          var b = clamp(s.b, 1, 20);
          return [
            ['Status', status()],
            ['Bending angle, traced', s.rayEnd === 'escape' ? fmt(s.bend * DEG, 1) + '°' : '—'],
            ['Weak-field formula 4M/b', fmt(4 / b * DEG, 1) + '°'],
            ['Impact parameter', 'b = ' + fmt(b) + ' M (critical 3√3 = ' + fmt(B_CRIT, 3) + ' M)'],
            ['Clock rate of a static observer', clock]
          ];
        }
        return [
          ['Status', status()],
          ['Closest and farthest radius', cls.kind === 'bound' ? fmt(cls.rp, 1) + ' M, ' + fmt(cls.ra, 1) + ' M' : '—'],
          ['Periapsis advance per orbit, measured', !isNaN(s.adv) ? fmt(s.adv * DEG, 1) + '°'
            : cls.kind === 'bound' && cls.ra <= s.view ? 'measuring…' : '—'],
          ['Weak-field formula 6πM/(a(1 − e²))', isNaN(s.weak) ? '—' : fmt(s.weak * DEG, 1) + '°'],
          ['Clock rate of a static observer', clock]
        ];
      },
      panel: {
        title: 'Effective potential',
        draw: function (ctx, w, h) {
          var i, r, ax, left;
          if (s.kind === 'light') {
            // Light: (dr/dλ)² = 1/b² − W(r), W = (1 − 2M/r)/r². The top of the hill is the photon sphere.
            var b = clamp(s.b, 1, 20), lvl = 1 / (b * b);
            for (i = 0; i < NC; i++) { r = 2 + i * (R_MAX - 2) / (NC - 1); cr[i] = r; cv[i] = (1 - 2 / r) / (r * r); }
            ax = PW.axes(ctx, w, h, { xmin: 2, xmax: R_MAX, ymin: 0, ymax: Math.max(0.045, lvl * 1.12), xLabel: 'r / M', yLabel: 'W(r) and 1/b²', xTicks: 5, yTicks: 3 });
            PW.plotLine(ctx, ax, cr, cv, css(C.sky), 2);
            seg2(ctx, ax, 2, lvl, R_MAX, lvl, css(C.amber), 1.5);
            seg2(ctx, ax, 3, 0, 3, 1, css(C.amber), 1, [3, 3]);
            dot(ctx, ax, clamp(s.rNow, 2, R_MAX), lvl, css(C.white), 4);
            left = Math.max(ax.x0, ax.x1) - 8;
            note(ctx, 'W = (1 − 2M/r)/r²', left, Math.min(ax.y0, ax.y1) + 12, css(C.sky), 'right');
            note(ctx, 'level 1/b²', left, Math.min(ax.y0, ax.y1) + 26, css(C.amber), 'right');
            return;
          }
          var L = clamp(s.L, 0, 8), L2 = L * L, top = 0.02, rTop = s.view;
          if (L2 > 12) top = Math.max(top, veff((L2 - L * Math.sqrt(L2 - 12)) / 2, L2, 1));
          top = Math.max(top, cls.eps) + 0.02;
          for (i = 0; i < NC; i++) {
            r = 2 + i * (rTop - 2) / (NC - 1);
            cr[i] = r; cv[i] = veff(r, L2, 1); cn[i] = veff(r, L2, 0);
          }
          ax = PW.axes(ctx, w, h, { xmin: 2, xmax: rTop, ymin: -0.12, ymax: top, xLabel: 'r / M', yLabel: 'V_eff', xTicks: 5, yTicks: 4 });
          seg2(ctx, ax, 6, -1, 6, 1, css(C.coral), 1, [3, 3]);
          dashed(ctx, ax, cr, cn, NC, css(C.steel));
          PW.plotLine(ctx, ax, cr, cv, css(C.sky), 2);
          seg2(ctx, ax, 2, cls.eps, rTop, cls.eps, css(C.amber), 1.5);
          var rn = clamp(s.rNow, 2, rTop);
          seg2(ctx, ax, rn, veff(rn, L2, 1), rn, cls.eps, css(C.white), 1);
          dot(ctx, ax, rn, cls.eps, css(C.white), 4);
          left = Math.max(ax.x0, ax.x1) - 8;
          note(ctx, 'Einstein', left, Math.max(ax.y0, ax.y1) - 40, css(C.sky), 'right');
          note(ctx, 'Newton (dashed)', left, Math.max(ax.y0, ax.y1) - 26, css(C.steel), 'right');
          note(ctx, 'energy ½(E² − 1)', left, Math.max(ax.y0, ax.y1) - 12, css(C.amber), 'right');
        }
      },
      deep: {
        ladder: {
          words: [
            'A planet stays up because it moves sideways. Gravity pulls it in, and its sideways motion keeps carrying it past the hole.',
            'Newton\'s gravity leaves it at that: the closer the planet comes, the more its own turning throws it back out. It can never reach the very centre unless it is aimed straight at it.',
            'Einstein\'s gravity adds something Newton\'s lacks. Much farther out than this map it hardly shows, and only turns the orbit a little each lap. Close to the hole it takes over, and nothing brings the planet back.'
          ],
          numbers: function (p) {
            var f = PW.plain;
            if (p.kind === 'light') {
              var b = p.b, bc = 5.196, by = PW.round(Math.abs(b - bc), 3);
              return [
                'The light is aimed ' + f(b) + ' M to the side of the centre. M is half the radius of the hole.',
                'Light aimed closer than ' + f(bc) + ' M is caught. Yours is ' + f(by) + ' M ' + (b < bc ? 'inside that line: it falls in.' : 'outside that line: it gets away.'),
                'Far from the hole the bend is 4 ÷ b = 4 ÷ ' + f(b) + ' = about ' + f(4 / b, 2) + ' radians, or ' + f(4 / b * 180 / Math.PI, 0) + '°.' + (b < bc ? ' This close, that rule no longer holds.' : ' The real bend is larger, because this ray passes close.')
              ];
            }
            var r = p.r0, L2 = PW.round(p.L * p.L), r2 = PW.round(r * r), start = 'At the start, ' + f(r) + ' M out, call Newton\'s pull 100. ';
            if (!(L2 > 0)) return [start + 'With no sideways motion nothing throws the planet outward.', 'There is no extra pull either: it falls straight in.'];
            // Doubled and quadrupled from the figures printed, so the sums can be redone by hand.
            var out1 = PW.round(100 * L2 / r, 1), ex1 = PW.round(300 * L2 / r2, 1), into = PW.round(100 + ex1, 1);
            var lines = [
              'L is the Angular momentum slider: distance times sideways speed. Yours is ' + f(p.L) + ', so L² = ' + f(L2) + '.',
              start + 'The sideways motion throws the planet outward with 100 × L² ÷ r = 100 × ' + f(L2) + ' ÷ ' + f(r) + ' = ' + f(out1) + '.',
              'Einstein\'s formula adds an inward pull of 3 × 100 × L² ÷ r² = 300 × ' + f(L2) + ' ÷ ' + f(r2) + ' = ' + f(ex1) + '.',
              'In: 100 + ' + f(ex1) + ' = ' + f(into) + '. Out: ' + f(out1) + '. ' + (Math.abs(into - out1) < 0.15 ? 'They balance, or very nearly.' : into > out1 ? 'Inward wins, so the planet starts to fall.' : 'Outward wins, so the planet starts to climb.')
            ];
            if (r / 2 > 2) lines.push('At half that distance, call Newton\'s pull there 100 again. The outward throw doubles to ' + f(2 * out1) + ', but the extra pull grows four times, to ' + f(4 * ex1) + '. Close enough to the hole, the extra pull always wins.');
            return lines;
          },
          law: {
            tex: String.raw`\text{outward push} = \frac{L^2}{r^3} - \frac{M}{r^2} - \frac{3\,M L^2}{r^4}`,
            letters: [['r', 'distance from the centre of the hole'], ['L', 'angular momentum: distance times sideways speed'], ['M', 'mass of the hole, written as a length (the hole\'s edge is at 2 M)']],
            use: [
              'The first term is the throw outward from going round. The second is Newton\'s pull. The third is Einstein\'s, and Newton has nothing like it.',
              'Halve the distance and the three terms grow 8, 4 and 16 times. That is why the last one, tiny far out, decides everything close in.',
              'Light has no Newton term: only the first and the third remain.'
            ]
          }
        },
        eqs: [
          { tex: String.raw`ds^2 = -\left(1-\frac{2GM}{c^2 r}\right)c^2dt^2 + \left(1-\frac{2GM}{c^2 r}\right)^{-1}dr^2 + r^2\left(d\theta^2 + \sin^2\theta\,d\varphi^2\right)`,
            note: 'The Schwarzschild metric: the shape of spacetime outside a mass that does not spin.' },
          { tex: String.raw`E = \left(1-\frac{2M}{r}\right)\frac{dt}{d\tau}, \qquad L = r^2\,\frac{d\varphi}{d\tau} \qquad (G = c = 1)`,
            note: 'Energy and angular momentum per unit mass stay constant along a free-fall path.' },
          { tex: String.raw`\frac12\left(\frac{dr}{d\tau}\right)^2 + V_\text{eff}(r) = \frac12\left(E^2-1\right), \qquad V_\text{eff} = -\frac{M}{r} + \frac{L^2}{2r^2} - \frac{ML^2}{r^3}`,
            note: 'The radial motion is a ball rolling in a potential. The last term is new: Newton does not have it.' },
          { tex: String.raw`\Delta\varphi \approx \frac{6\pi GM}{c^2\,a\,(1-e^2)} \quad \text{per orbit}`,
            note: 'A wide orbit with semi-major axis a and eccentricity e turns by this angle each time round.' },
          { tex: String.raw`\delta \approx \frac{4GM}{c^2\,b}, \qquad b_\text{crit} = 3\sqrt{3}\,\frac{GM}{c^2}`,
            note: 'Light passing at distance b is bent by δ. Closer than the critical b, it is captured.' },
          { tex: String.raw`\frac{d\tau}{dt} = \sqrt{1-\frac{2GM}{c^2 r}}, \qquad 1+z = \left(1-\frac{2GM}{c^2 r}\right)^{-1/2}`,
            note: 'A clock held still at radius r runs slow, and light climbing out from it arrives redshifted.' }
        ],
        derive: [
          String.raw`The island uses \(G = M = c = 1\): every length is a multiple of \(GM/c^2\) and every time a multiple of \(GM/c^3\), and 1 M is drawn as 0.27 m. The horizon is at \(r = 2M\). The funnel is Flamm's paraboloid \(z = 2\sqrt{2M(r-2M)}\): distances along it are the true distances in space around the hole. It is a map of space, not a bowl that the planet rolls in.`,
          String.raw`A freely falling body follows a geodesic: a path whose proper time does not change, to first order, when the path is nudged. Among nearby paths between two close events it is the longest. The metric does not depend on \(t\) or on \(\varphi\), and each symmetry gives a conserved quantity: \(E = (1-2M/r)\,dt/d\tau\) and \(L = r^2\,d\varphi/d\tau\).`,
          String.raw`The four-velocity has fixed length, \(g_{\mu\nu}u^\mu u^\nu = -1\). In the plane \(\theta = \pi/2\), with \(E\) and \(L\) put in, this reads \(\dot r^2 = E^2 - \left(1-\frac{2M}{r}\right)\left(1+\frac{L^2}{r^2}\right)\).`,
          String.raw`Multiply out and halve: \(\tfrac12\dot r^2 + V_\text{eff} = \tfrac12(E^2-1)\) with \(V_\text{eff} = -\frac{M}{r} + \frac{L^2}{2r^2} - \frac{ML^2}{r^3}\). The first two terms are Newton's gravity and the centrifugal barrier. The third is general relativity.`,
          String.raw`Differentiate in \(\tau\): \(\ddot r = -\frac{M}{r^2} + \frac{L^2}{r^3} - \frac{3ML^2}{r^4}\). The island integrates this, together with \(\dot\varphi = L/r^2\), by RK4 in proper time, and plays 45 M of the planet's own time per second.`,
          String.raw`Circular orbits sit where \(V_\text{eff}' = 0\): \(r = \frac{L^2 \pm L\sqrt{L^2-12M^2}}{2M}\). The outer one is stable, the inner one is not. They merge at \(L^2 = 12M^2\), \(r = 6M\): the innermost stable circular orbit. A stretched orbit can still dip inside \(6M\) and come back out, but never below \(4M\). With less angular momentum there is no barrier at all and the body plunges.`,
          String.raw`The extra term makes the in-and-out swing slower than the trip round, so the ellipse does not close. For a wide orbit the closest point advances by \(6\pi M/(a(1-e^2))\) each turn. Close to the hole the advance is much larger than this formula.`,
          String.raw`For light, with \(u = 1/r\), the path obeys \(u'' + u = 3Mu^2\). Without the right side the path is a straight line. The right side bends it by \(4M/b\) when \(b\) is large, twice the Newtonian guess. \(u = 1/(3M)\) is a circular light orbit, the photon sphere, and rays with \(b < 3\sqrt3\,M\) spiral in.`
        ],
        tryIt: [
          'Planet, L = 3.9, starting radius 14. Expected: a rosette between 9.1 M and 14 M. The closest point advances about 175° per orbit. The weak-field formula says 98°: this orbit is far too close to the hole for it.',
          'Planet + Newton ghost, L = 4.5, starting radius 20. Expected: the grey ghost retraces one closed, almost round ellipse. The real orbit swings between 14.1 M and 20 M and advances about 91° each turn; the formula says 65°. The wider the orbit, the closer the two numbers.',
          'Lower L below 3.46 (that is √12). Expected: the bump in the potential graph is gone and the planet spirals through the coral ring into the hole, whatever the starting radius.',
          'Light ray: move b from 10 down to 5.2. Expected: the bend grows from 34° to 390°, more than a full loop. At 5.19, just below 3√3 ≈ 5.196, the ray is captured.'
        ],
        facts: [
          'Mercury\'s closest point to the Sun advances 43 arcseconds per century more than Newton\'s gravity can explain. General relativity gives exactly that.',
          'In 1919 Eddington\'s eclipse expeditions measured starlight bent by the Sun. General relativity predicts 1.75 arcseconds at the Sun\'s edge.',
          'A gyroscope in orbit feels no torque, yet its axis slowly turns as it moves through curved spacetime: geodetic precession. Gravity Probe B measured 6,602 ± 18 milliarcseconds per year around the Earth, against the 6,606 that general relativity predicts (results published in 2011).',
          'The star S2 orbits Sgr A*, a black hole of about 4 million solar masses at the centre of our galaxy, once every 16 years. The Event Horizon Telescope published the first picture of a black hole\'s shadow, M87*, in 2019.'
        ],
        refs: [
          'Hartle, Gravity: An Introduction to Einstein\'s General Relativity',
          'Carroll, Spacetime and Geometry, chapter 5',
          'Misner, Thorne and Wheeler, Gravitation'
        ],
        hood: {
          model: String.raw`Schwarzschild spacetime with \(G = M = c = 1\), motion in the equatorial plane. Planet, a timelike geodesic in its own proper time τ: \(\ddot r = -1/r^2 + L^2/r^3 - 3L^2/r^4\), \(\dot\varphi = L/r^2\), started at \(r_0\) with \(\dot r = 0\). The Newton ghost drops the last term. Light: \(u''+u = 3u^2\) for \(u = 1/r\) as a function of φ, started at infinity with \(u = 0\), \(u' = 1/b\). The funnel is Flamm's paraboloid \(z = 2\sqrt{2(r-2)}\): a picture of space at one moment, not a potential well.`,
          method: String.raw`Planet: fourth-order Runge–Kutta in τ, 45 M of proper time per second of screen time, in substeps of at most \(0.03\,r^{3/2}\), up to 400 per frame. A run ends at \(r = 2.02\), shown as reaching the horizon, or on leaving the map, and then repeats. Light: the whole ray is traced at once by Runge–Kutta in φ with step 0.004 rad, for at most 16 rad, until \(u \ge 0.5\) (captured) or \(u \le 0\) (escaped). The amber bead then slides along it at a steady 2.4 scene metres per second, which is no physical clock. No random numbers. A typed starting radius above 20 M shrinks the whole funnel to fit. "Show the old model" draws Newton's path from the same \(r_0\), \(\dot r = 0\) and \(L\) as the exact conic \(1/r = 1/L^2 + (1/r_0 - 1/L^2)\cos\varphi\), clipped to \(2 \le r \le\) the map edge, and moves its dot by the same Runge–Kutta without the \(3L^2/r^4\) term.`,
          observables: String.raw`Status and "closest and farthest radius" are not measured from the run: they are the roots of \(\tfrac12\dot r^2 + V_\text{eff} = \varepsilon\), solved in closed form from \(L\) and \(r_0\). Periapsis advance: the change in φ between successive passes through \(\dot r = 0\) going from inward to outward, interpolated within a step, minus \(2\pi\). Weak-field value: \(6\pi/(a(1-e^2))\) from those roots. Bending angle: the total turning of the traced ray minus π; weak-field value \(4/b\). Clock rate: \(\sqrt{1-2/r}\) for an observer held still at the body's present radius, not the rate of the moving planet's own clock.`,
          units: String.raw`Lengths are in \(GM/c^2\) and times in \(GM/c^3\): 1.48 km and 4.9 μs for the Sun, about 6 million km and 21 s for Sgr A*. One M is drawn as 0.27 m. The planet moves in its own proper time; a distant observer would see it slow down and fade at the horizon, which the island does not show. \(L\) is angular momentum per unit mass, in units of \(GM/c\).`,
          limits: String.raw`A test body: the planet has no mass of its own, so it sends out no gravitational waves and never spirals in; a real compact body would. The hole does not spin: no frame dragging, and the innermost stable circular orbit stays at 6 M (for a spinning hole it lies between 1 M and 9 M). No tides, so nothing is torn apart. Light is a single ray, with no wave effects and no images. The paraboloid shows the stretching of space only; half of the bending of light comes from the warping of time, which no funnel can show.`,
          open: String.raw`Is Kerr's solution the right description of real black holes? The shadow images of M87* (2019) and Sgr A* (2022), the gravitational waves from merging black holes (first: GW150914, 2016) and the precession of the star S2 around Sgr A* (2020) all agree with general relativity within their errors, which are still several per cent or more. Sharper tests in the strong field, and what replaces the singularity inside the horizon, are open.`,
          primary: [
            'Einstein, Sitzungsberichte der Preussischen Akademie der Wissenschaften, 831 (1915)',
            'Schwarzschild, Sitzungsberichte der Preussischen Akademie der Wissenschaften, 189 (1916)',
            'Flamm, Physikalische Zeitschrift 17, 448 (1916)',
            'Dyson, Eddington and Davidson, Philosophical Transactions of the Royal Society A 220, 291 (1920)',
            'Everitt and others, Physical Review Letters 106, 221101 (2011)',
            'Abbott and others, Physical Review Letters 116, 061102 (2016)',
            'Event Horizon Telescope Collaboration, Astrophysical Journal Letters 875, L1 (2019)',
            'GRAVITY Collaboration, Astronomy and Astrophysics 636, L5 (2020)'
          ]
        }
      },
      data: function () {
        var i, r, R;
        if (s.kind === 'light') {
          var b = clamp(s.b, 1, 20);
          R = rowsOf(22, NC, 3);
          for (i = 0; i < NC; i++) { r = 2 + i * (R_MAX - 2) / (NC - 1); R[i][0] = r; R[i][1] = (1 - 2 / r) / (r * r); R[i][2] = 1 / (b * b); }
          return { title: 'Light: the hill W(r) and the level of this ray', cols: ['r (M)', 'W (1/M^2)', '1/b^2 (1/M^2)'], rows: R };
        }
        var L = clamp(s.L, 0, 8), L2 = L * L;
        R = rowsOf(22, NC, 4);
        for (i = 0; i < NC; i++) { r = 2 + i * (s.view - 2) / (NC - 1); R[i][0] = r; R[i][1] = veff(r, L2, 1); R[i][2] = veff(r, L2, 0); R[i][3] = cls.eps; }
        return { title: 'Effective potential', cols: ['r (M)', 'V_eff, Einstein', 'V_eff, Newton', 'energy (E^2 - 1)/2'], rows: R };
      }
    });
  })();

  // ───────────────────────── 23. Schrödinger equation ─────────────────────────
  (function () {
    // Scene units: ħ = m = 1, lengths in metres. Energy is then in units of ħ²/(m·1 m²).
    var N = 512, XL = -6, XR = 6, DX = (XR - XL) / (N - 1);
    var DT = 0.001;                    // time step, scene units
    var RATE = 0.2;                    // scene time units per island second
    var RR = DT / (4 * DX * DX);       // off-diagonal of (1 + i·dt·H/2) is −i·RR
    var SIG = 0.5, X_START = -3.5;     // packet width and launch point, m
    var GAP = 1.0;                     // m, gap of the double barrier
    var YA = 3.3, YB = 1.5;            // heights of the two rails: |ψ|² above, the wave itself below
    var PS = 1.2, AS = 1.0, VS = 0.04; // m of scene per unit of |ψ|², of ψ, of energy
    var E_MAX = 75, NCV = 300, NH = 400;
    var xs = new Float64Array(N), V = new Float64Array(N);
    var re = new Float64Array(N), im = new Float64Array(N);
    var cr = new Float64Array(N), ci = new Float64Array(N), ir = new Float64Array(N), ii = new Float64Array(N);
    var dr = new Float64Array(N), di = new Float64Array(N);
    var edges = new Float64Array(4), vals = new Float64Array(5), M = 0;
    var curveE = new Float32Array(NCV), curveT = new Float32Array(NCV);
    var histT = new Float32Array(NH), histX = new Float32Array(NH), clsT = new Float32Array(NH), clsX = new Float32Array(NH);
    var s = { pot: '', E: NaN, V0: NaN, w: NaN, harm: false, om: 2, x0: X_START, k0: 7, tSim: 0, tRun: 0, acc: 0, tEnd: 0,
      PL: 1, PR: 0, tWall: 1, norm: 1, mean: 0, width: SIG, Tplane: NaN, Tavg: NaN, lastT: NaN, endPL: NaN, endBall: false, hN: 0, eTop: E_MAX };
    var ribbon, edge, helix, outline, blocks = [], eBar, eLab, vLab;
    // The old model's ghost (island 3): a classical ball with the packet's mass, start, speed and energy.
    var gh, ghLab, GR = 0.17, GZ = 0.45, GSTEM = 1.25;
    var hillPool = [], hillCurve = [], hillBall = [0, 0], hillBalls = [hillBall];   // the card's hill-and-ball data, rewritten in place
    var POTS = { barrier: 1, step: 1, well: 1, double: 1, harmonic: 1 };
    for (var i0 = 0; i0 < N; i0++) xs[i0] = XL + i0 * DX;

    var controls = [
      { key: 'pot', label: 'Potential', plain: 'Kind of obstacle', lvl: 1, type: 'select', value: 'barrier', options: [
        { value: 'barrier', label: 'Barrier' },
        { value: 'step', label: 'Potential step' },
        { value: 'well', label: 'Well' },
        { value: 'double', label: 'Double barrier' },
        { value: 'harmonic', label: 'Harmonic well' }] },
      { key: 'E', label: 'Packet energy E', plain: 'Energy of the particle', lvl: 1, hardMin: 4, hardMax: 100, min: 9, max: 60, step: 0.5, value: 24, unit: '' },
      { key: 'V0', label: 'Height V₀ (depth, for a well)', plain: 'Height of the wall', lvl: 2, hardMin: 1, hardMax: 100, min: 10, max: 60, step: 1, value: 30, unit: '' },
      { key: 'w', label: 'Width of the barrier or well', plain: 'Thickness of the wall', lvl: 1, when: { pot: ['barrier', 'well', 'double'] }, hardMin: 0.05, hardMax: 2, min: 0.1, max: 1.5, step: 0.05, value: 0.3, unit: 'm' },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];

    // Crank–Nicolson: (1 + i·dt·H/2) ψ(t+dt) = (1 − i·dt·H/2) ψ(t), H = −½ ∂²/∂x² + V, ψ = 0 at both walls.
    // The matrix is tridiagonal with a = c = −i·RR and b_j = 1 + i(2RR + dt·V_j/2).
    // factor() stores the forward sweep of the Thomas solve; it changes only when V changes.
    function factor() {
      var pr = 0, pi = 0;
      for (var j = 1; j < N - 1; j++) {
        var er = 1 - RR * pi, ei = 2 * RR + 0.5 * DT * V[j] + RR * pr;   // b_j − a·c′_{j−1}
        var m = 1 / (er * er + ei * ei);
        ir[j] = er * m; ii[j] = -ei * m;
        pr = RR * ii[j]; pi = -RR * ir[j];                                // c′_j = a / den
        cr[j] = pr; ci[j] = pi;
      }
    }
    function stepPsi() {
      var j, pr = 0, pi = 0, f = 1 / (2 * DX * DX);
      for (j = 1; j < N - 1; j++) {
        var hr = -(re[j + 1] - 2 * re[j] + re[j - 1]) * f + V[j] * re[j];   // Hψ
        var hi = -(im[j + 1] - 2 * im[j] + im[j - 1]) * f + V[j] * im[j];
        var rr = re[j] + 0.5 * DT * hi - RR * pi, ri = im[j] - 0.5 * DT * hr + RR * pr;
        pr = rr * ir[j] - ri * ii[j]; pi = rr * ii[j] + ri * ir[j];
        dr[j] = pr; di[j] = pi;
      }
      var nr = 0, ni = 0;
      for (j = N - 2; j >= 1; j--) {
        var tr = dr[j] - (cr[j] * nr - ci[j] * ni), ti = di[j] - (cr[j] * ni + ci[j] * nr);
        re[j] = tr; im[j] = ti; nr = tr; ni = ti;
      }
    }
    function initPacket() {
      var sum = 0, j, a;
      for (j = 0; j < N; j++) {
        a = (j === 0 || j === N - 1) ? 0 : Math.exp(-(xs[j] - s.x0) * (xs[j] - s.x0) / (4 * SIG * SIG));
        re[j] = a * Math.cos(s.k0 * xs[j]); im[j] = a * Math.sin(s.k0 * xs[j]);
        sum += a * a;
      }
      sum = 1 / Math.sqrt(sum * DX);
      for (j = 0; j < N; j++) { re[j] *= sum; im[j] *= sum; }
      s.tSim = 0; s.tRun = 0; s.acc = 0; s.hN = 0;
      measure();
    }
    function measure() {
      var xl = M ? edges[0] : 0, xr = M ? edges[M - 1] : 0;
      var n = 0, l = 0, r = 0, m1 = 0, m2 = 0;
      for (var j = 0; j < N; j++) {
        var p = re[j] * re[j] + im[j] * im[j], x = xs[j];
        n += p; m1 += p * x; m2 += p * x * x;
        if (x < xl) l += p; else if (x > xr) r += p;
      }
      s.norm = n * DX; s.PL = l * DX; s.PR = r * DX;
      s.mean = m1 / n;
      s.width = Math.sqrt(Math.max(0, m2 / n - s.mean * s.mean));
    }
    // Plane-wave transmission through a piecewise-constant potential by a transfer-matrix product.
    // (ψ, ψ′) is carried from the far side back to the near side; within a slab the matrix is real.
    function transT(E) {
      var qL = 2 * (E - vals[0]), qR = 2 * (E - vals[M]);
      if (qL <= 0 || qR <= 0) return 0;
      var kR = Math.sqrt(qR), kL = Math.sqrt(qL);
      var ar = 1, ap = 0, br = 0, bp = kR, t;     // ψ = 1, ψ′ = i·kR on the far side
      for (var j = M - 1; j >= 1; j--) {
        var d = edges[j] - edges[j - 1], q = 2 * (E - vals[j]), c, sn;
        if (q > 1e-9) { var k = Math.sqrt(q); c = Math.cos(k * d); sn = Math.sin(k * d) / k; }
        else if (q < -1e-9) {
          var kp = Math.sqrt(-q);
          if (kp * d > 300) return 0;
          var e = Math.exp(-kp * d);
          c = 0.5 * (1 / e + e); sn = 0.5 * (1 / e - e) / kp;
        } else { c = 1; sn = d; }
        t = ar * c - ap * sn; ap = ar * q * sn + ap * c; ar = t;
        t = br * c - bp * sn; bp = br * q * sn + bp * c; br = t;
      }
      var Ar = 0.5 * (ar + bp / kL), Ai = 0.5 * (br - ap / kL);   // incoming amplitude
      var T = (kR / kL) / (Ar * Ar + Ai * Ai);
      return T > 1 ? 1 : T;
    }
    // The packet holds wavenumbers k₀ ± 1/(2σ): average T over that Gaussian spread.
    function avgT(k0) {
      var sk = 1 / (2 * SIG), sum = 0, wsum = 0;
      for (var i = 0; i <= 160; i++) {
        var k = k0 + (i / 80 - 1) * 4 * sk;
        if (k <= 0) continue;
        var g = Math.exp(-(k - k0) * (k - k0) / (2 * sk * sk));
        sum += g * transT(0.5 * k * k); wsum += g;
      }
      return wsum > 0 ? sum / wsum : 0;
    }

    function configure(p) {
      var pot = POTS[p.pot] ? p.pot : 'barrier';
      var E = clamp(p.E, 2, 120), V0 = clamp(p.V0, 1, 120), w = clamp(p.w, 0.05, 2), j, k;
      s.pot = p.pot; s.E = p.E; s.V0 = p.V0; s.w = p.w;
      s.harm = pot === 'harmonic';
      s.lastT = NaN; s.endPL = NaN; s.endBall = false;
      if (s.harm) {
        // V = ½ω²x² with ω² = 2V₀/15: at V₀ = 30, ω = 2 and the packet width matches, σ² = ħ/(2mω).
        s.om = Math.sqrt(2 * V0 / 15);
        M = 0;
        for (j = 0; j < N; j++) V[j] = 0.5 * s.om * s.om * xs[j] * xs[j];
        s.x0 = -clamp(Math.sqrt(2 * E) / s.om, 0.5, 4.5);
        s.k0 = 0;
        var period = TAU / s.om;
        s.tEnd = Math.ceil(14 * RATE / period) * period;      // restart after whole periods: the state has come back
        s.Tplane = NaN; s.Tavg = NaN;
        for (k = 0; k < NH; k++) { clsT[k] = k * s.tEnd / (NH - 1); clsX[k] = s.x0 * Math.cos(s.om * clsT[k]); }
      } else {
        if (pot === 'step') { M = 1; edges[0] = 0; vals[0] = 0; vals[1] = V0; }
        else if (pot === 'double') {
          M = 4; edges[0] = 0; edges[1] = w; edges[2] = w + GAP; edges[3] = 2 * w + GAP;
          vals[0] = 0; vals[1] = V0; vals[2] = 0; vals[3] = V0; vals[4] = 0;
        } else { M = 2; edges[0] = 0; edges[1] = w; vals[0] = 0; vals[1] = pot === 'well' ? -V0 : V0; vals[2] = 0; }
        // Each grid cell takes the average of V over the cell, so a wall between grid points keeps its true width.
        for (j = 0; j < N; j++) {
          var a = xs[j] - 0.5 * DX, b = xs[j] + 0.5 * DX, sum = 0;
          for (k = 0; k <= M; k++) {
            var lo = k === 0 ? -1e9 : edges[k - 1], hi = k === M ? 1e9 : edges[k];
            var ov = Math.min(b, hi) - Math.max(a, lo);
            if (ov > 0) sum += ov * vals[k];
          }
          V[j] = sum / DX;
        }
        s.x0 = X_START;
        s.k0 = Math.sqrt(2 * E);
        s.tEnd = 14 * RATE;
        // The run ends when the middle of the packet reaches a wall: the reflected part on the left,
        // or on a step that lets it through, the slower transmitted part on the right.
        s.tWall = (edges[0] - s.x0 + edges[0] - XL) / s.k0;
        if (pot === 'step' && E > V0 + 1) s.tWall = Math.max(s.tWall, (edges[0] - s.x0) / s.k0 + (XR - edges[0]) / Math.sqrt(2 * (E - V0)));
        s.Tplane = transT(E);
        s.Tavg = avgT(s.k0);
        s.eTop = Math.max(E_MAX, 1.15 * Math.max(E, V0));     // the graph reaches past a typed energy or height
        for (k = 0; k < NCV; k++) { curveE[k] = 0.25 + k * (s.eTop - 0.25) / (NCV - 1); curveT[k] = transT(curveE[k]); }
      }
      factor();
      initPacket();
      // Scene: the potential as blocks and an outline, the energy as a level line.
      var o = outline.geometry.attributes.position.array;
      for (j = 0; j < N; j++) o[j * 3 + 1] = YA + clamp(V[j] * VS, -1.7, 4.3);
      outline.geometry.attributes.position.needsUpdate = true;
      blocks[0].visible = blocks[1].visible = false;
      if (!s.harm) {
        var nb = 0;
        for (k = 1; k <= M; k++) {
          if (vals[k] === 0) continue;
          var x1 = edges[k - 1], x2 = k === M ? XR : edges[k], hgt = clamp(vals[k] * VS, -1.7, 4.3);   // cut where the outline is cut
          blocks[nb].visible = true;
          blocks[nb].scale.set(x2 - x1, Math.abs(hgt), 1);
          blocks[nb].position.set((x1 + x2) / 2, YA + hgt / 2, 0);
          nb++;
        }
        vLab.position.set(pot === 'step' ? 3 : edges[M - 1] / 2, YA + clamp((pot === 'well' ? -V0 : V0) * VS, -1.7, 4.3) + (pot === 'well' ? -0.25 : 0.25), 0.6);
        setText(vLab, pot === 'well' ? '−V₀' : 'V₀');
      } else {
        vLab.position.set(3.4, YA + clamp(V[Math.round((3.4 - XL) / DX)] * VS, 0, 4.3) + 0.3, 0.6);
        setText(vLab, 'V = ½mω²x²');
      }
      var eh = clamp((s.harm ? 0.5 * s.om * s.om * s.x0 * s.x0 : E) * VS, 0, 4.3);
      eBar.position.y = YA + eh;
      eLab.position.set(XR - 0.5, YA + eh + 0.22, 0.6);
      draw();
    }

    function draw() {
      var a = ribbon.geometry.attributes.position.array, e = edge.geometry.attributes.position.array;
      var hx = helix.geometry.attributes.position.array, lim = 1.69 / (AS * AS);
      for (var j = 0; j < N; j++) {
        var p = re[j] * re[j] + im[j] * im[j];
        var top = YA + Math.min(p * PS, 4.4);
        a[j * 6 + 4] = top;
        e[j * 3 + 1] = top;
        var f = p > lim ? AS * Math.sqrt(lim / p) : AS;       // keep the corkscrew inside 1.3 m
        hx[j * 3 + 1] = YB + f * re[j];
        hx[j * 3 + 2] = f * im[j];
      }
      ribbon.geometry.attributes.position.needsUpdate = true;
      edge.geometry.attributes.position.needsUpdate = true;
      helix.geometry.attributes.position.needsUpdate = true;
    }

    // The end of a run, kept for the graph's grey dot and for the tasks: the two shares of the packet, and whether
    // the classical ball of the ghost has ended past the potential.
    function relaunch() {
      if (!s.harm) { s.lastT = s.PR; s.endPL = s.PL; s.endBall = ballPasses() && ghostX(s.tSim) > edges[M - 1]; }
      initPacket();
    }

    // The packet's mean energy ⟨H⟩ on the grid: ½|∂ψ/∂x|² + V|ψ|², summed with the same differences the solver uses.
    function meanEnergy() {
      var sum = 0, n = 0, f = 1 / (2 * DX * DX);
      for (var j = 0; j < N - 1; j++) {
        var a = re[j + 1] - re[j], b = im[j + 1] - im[j], pj = re[j] * re[j] + im[j] * im[j];
        sum += (a * a + b * b) * f + V[j] * pj; n += pj;
      }
      return n > 0 ? sum / n : 0;
    }
    function hillPoint(i, x, v) {
      var q = hillPool[i] || (hillPool[i] = [0, 0]);
      q[0] = x; q[1] = v; hillCurve[i] = q;
    }

    // ── The old model's ghost ──
    // A classical ball of the packet's mass (1), released where the packet starts with the packet's momentum k₀,
    // so with speed k₀ (the group velocity) and energy E = k₀²/2. On each flat stretch of the potential its speed is
    // √(2(E − V)); at an edge whose far side has V ≥ E it turns back, and so it does at the two end walls.
    // In the harmonic well it starts at rest at x₀ and swings as x₀·cos ωt. Its place at time t is exact: no integration.
    // ghostK is the stretch of the potential it is on (0 … M), for the height it is drawn at.
    var ghostK = 0;
    function ghostX(t) {
      if (s.harm) return s.x0 * Math.cos(s.om * t);
      var E = 0.5 * s.k0 * s.k0, x = s.x0, dir = 1, k = 0, n = 0;
      while (n++ < 64) {
        var v = Math.sqrt(2 * (E - vals[k]));
        var end = dir > 0 ? (k === M ? XR : edges[k]) : (k === 0 ? XL : edges[k - 1]);
        var tt = (end - x) * dir / v;
        if (!(tt < t)) { x += dir * v * t; break; }
        t -= tt; x = end;
        var nk = k + dir;
        if (nk < 0 || nk > M || !(E > vals[nk])) dir = -dir; else k = nk;
      }
      ghostK = k;
      return x;
    }
    // The ghost's own rule at an edge: the ball goes on only if its energy k₀²/2 is above every height in its way.
    function ballPasses() {
      if (s.harm) return false;
      for (var k = 1; k <= M; k++) if (!(0.5 * s.k0 * s.k0 > vals[k])) return false;
      return true;
    }
    // The plane-wave T of the "Plane-wave theory T(E)" row for another width of the single barrier, by the same
    // transfer-matrix code: the far edge is moved, read and put back.
    function tAtWidth(w) {
      var keep = edges[1];
      edges[1] = w;
      var t = transT(clamp(s.E, 2, 120));
      edges[1] = keep;
      return t;
    }
    // Called every frame; with the toggle off it only keeps the group hidden.
    function ghostSync(p) {
      var on = !!p.ghost;
      if (gh.visible !== on) gh.visible = on;
      if (!on) return;
      var x = clamp(ghostX(s.tSim), XL, XR);
      var v = s.harm ? 0.5 * s.om * s.om * x * x : vals[ghostK];
      gh.position.set(x, YA + clamp(v * VS, -1.7, 4.3), GZ);          // it rides the potential, as the outline draws it
      ghLab.position.y = Math.min(GR + GSTEM + 0.18, 7.75 - gh.position.y);
    }

    PW.addStation({
      n: 23,
      title: 'Schrödinger equation',
      hook: 'Can a particle get through a wall it lacks the energy to climb?',
      tagline: 'A wave that tunnels',
      level: 'Upper-division',
      law: 'iħ ∂ψ/∂t = −(ħ²/2m) ∂²ψ/∂x² + Vψ',
      text: 'The blue hill shows where the particle may be found. The amber corkscrew is the wave itself: its twist is the phase. The packet hits a wall of energy. Part bounces back and part leaks through, even when its energy is below the wall. That leak is tunnelling.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Make the wall thinner until more than half of the particle gets through.',
          done: function () { return !s.harm && s.pot === 'barrier' && s.E < s.V0 && (s.PR > 0.5 || s.lastT > 0.5); },
          win: 'The particle never had the energy to climb this wall, yet most of it leaked through. Thin walls leak.' },
        { ask: 'Now drop the energy to the bottom and watch one whole run.',
          done: function () { return !s.harm && s.pot === 'barrier' && s.E <= 10 && s.lastT > 0.01; },
          win: 'Even with a third of the energy the wall asks for, a little still gets through. A ball never could.' }
      ],
      bet: {
        options: ['Yes, some leaks through', 'No, it always bounces'],
        right: 0,
        miss: 'Many expect it to bounce back every time, like a ball. Part of its wave leaks through, more for a thin wall.',
        after: 1
      },
      notYet: 'Shut inside an atom, an electron wave cannot run off. What steady shapes does it settle into?',
      notYetAt: 24,
      tasks: [
        // 1. Each further slice multiplies. Two anchors give the rule: at E = 24, V₀ = 30 the "Plane-wave theory T(E)"
        // row reads 0.154 at 0.4 m and 0.079 at 0.5 m, so 0.1 m more halves it. Then 0.6 m (0.040), 0.8 m (0.010),
        // 0.7 m (0.020), all read from that row. The packet itself does not follow (its share levels off near 0.11,
        // its fastest parts being above the wall), so the question is about the plane-wave row and says so.
        { text: 'At E = 24 and V₀ = 30, "Plane-wave theory T(E)" reads 0.154 for a 0.4 m barrier and 0.079 for 0.5 m. Widen it as below: what does it read now?',
          hint: 'Compare the two values given: what did the extra 0.1 m do? Ask whether each further 0.1 m takes off the same amount or the same share.',
          guess: { tol: 0.1,
            value: function () { return s.pot === 'barrier' && isFinite(s.Tplane) ? s.Tplane : null; },
            from: { pot: 'barrier', E: 24, V0: 30, w: 0.5 },
            then: [{ pot: 'barrier', E: 24, V0: 30, w: 0.6 }, { pot: 'barrier', E: 24, V0: 30, w: 0.8 }, { pot: 'barrier', E: 24, V0: 30, w: 0.7 }],
            how: 'Each 0.1 m of wall shrinks a one-energy wave by the same factor, so T about halves: 0.040, 0.020, 0.010. The packet passes more: its fastest parts clear the wall.',
            wrong: [
              // A straight line through the two anchors as the text prints them, to three places: the same amount off
              // for each 0.1 m (0.079 − 0.075 = 0.004 at 0.6 m, below zero after, where it names nothing).
              { value: function () {
                  if (s.pot !== 'barrier') return null;
                  var a = Math.round(1000 * tAtWidth(0.4)) / 1000, b = Math.round(1000 * tAtWidth(0.5)) / 1000;
                  var v = b - (a - b) * (clamp(s.w, 0.05, 2) - 0.5) / 0.1;
                  return v > 1e-9 ? v : null;
                },
                say: 'That takes the same amount off for each 0.1 m. Each 0.1 m takes off the same share: about half of what is left.' }
            ] } },
        // 2. Boundary of the old model, from the other side than the quest: the ghost's ball gets past (its energy is
        // above every height in its way), yet more than half of the packet has turned back when the run ends
        // ("Before …" on the last frame of the run). Runs of this island's own code, each to its end: single barrier
        // 0.3 m, V₀ = 30: 0.552 back at E = 30.5, 0.542 at 31, 0.521 at 32, 0.459 at 35. Step, V₀ = 30: 0.600 at 30.5,
        // 0.578 at 31, 0.563 at 32, 0.284 at 35. A deep thin well does it too (depth 60, 0.1 m, E = 9: 0.564).
        // Far above the top the two models agree (barrier 0.3 m, V₀ = 30, E = 50: 0.199 back).
        { text: 'Tick "Show the old model". Find a set-up where the classical ball gets past, yet more than half of the packet has turned back when the run ends.',
          hint: 'First ask when the ball gets past. Then look for where the packet still mostly turns back, and let one whole run finish.',
          done: function (p) { return !!p && !!p.ghost && !s.harm && s.endBall && s.endPL > 0.5; },
          none: function (p) {
            return s.harm ? 'The harmonic well has no wall to get past. Pick another potential.'
              : !ballPasses() ? 'At these settings the ball bounces back too.'
                : !(p && p.ghost) ? 'Tick "Show the old model" to see the ball.'
                  : s.endPL <= 0.5 ? 'In the last run less than half of the packet turned back.' : '';
          },
          at: { pot: 'step', E: 30.5, V0: 30, ghost: true },
          say: 'A ball with energy to spare always gets past. A wave partly turns back at every sudden change in the potential, most of all where its speed changes by a large factor.' }
      ],
      // Anchored at the default set-up: the run ends with 0.315 past the barrier, and the "Plane-wave theory T(E)"
      // row reads 0.295 (packet average 0.316).
      why: {
        q: 'With E = 24, below the wall\'s 30, about 0.3 of the packet still gets through the 0.3 m wall. How can it, without the energy to climb over?',
        options: [
          'Inside the wall the wave shrinks but does not reach zero',
          'It briefly borrows the missing energy and climbs over',
          'Its fastest parts have more energy than the wall'
        ],
        answer: 0,
        because: [
          'Yes. Inside the wall the wave decays instead of waving. A thin wall ends before it has died away, and what is left travels on.',
          'Nothing is borrowed: the packet\'s mean energy stays the same through the whole run. The wave goes through the wall, not over it.',
          'True of some of it, but not the reason: theory for a wave of exactly E = 24, all of it below the wall, still gives 0.295.'
        ]
      },
      // Sweep: "Past …" and "Before …" (rows 0 and 1) are a packet still in flight 4 s into a run, and in the
      // harmonic well rows 0 to 2 are the swing at one moment. Rows 3 and 4 are results in every mode; row 2 is
      // "E / V₀" except in the harmonic well.
      sweep: { rows: function () { return s.harm ? [3, 4] : [2, 3, 4]; } },      // by the state the readout itself goes by
      ghost: {
        of: 3,
        text: 'The pale dashed ball is a classical ball with the packet\'s speed and energy. Far from the wall, or with energy above it, the two travel together. At a higher wall the ball bounces; part of the wave leaks through.'
      },
      tools: {
        // Hill and ball: the potential V(x) of the present mode, the ball at the packet's mean position and at the
        // height of its mean energy ⟨H⟩ (measured on the grid, so it holds the spread of the packet too), the level at ⟨H⟩.
        hill: function () {
          var n = 0, i, k, Em = meanEnergy(), x = clamp(s.mean, XL, XR);
          hillBall[0] = x; hillBall[1] = Em;
          if (s.harm) {
            for (i = 0; i <= 120; i++) { var xh = XL + i * (XR - XL) / 120; hillPoint(n++, xh, 0.5 * s.om * s.om * xh * xh); }
            hillCurve.length = n;
            return { curve: hillCurve, ball: hillBalls, level: Em, range: [0, Math.max(1.6 * Em, 1)],
              note: 'Packet at ' + PW.fmt(x, 2) + ' m, mean energy ' + PW.fmt(Em, 1) };
          }
          // Flat stretches joined across one grid cell at each edge, as the solver's cell-averaged V has them.
          for (k = 0; k <= M; k++) {
            var a = k === 0 ? XL : edges[k - 1] + 0.5 * DX, b = k === M ? XR : edges[k] - 0.5 * DX;
            for (i = 0; i < 4; i++) hillPoint(n++, a + (b - a) * i / 3, vals[k]);
          }
          hillCurve.length = n;
          return { curve: hillCurve, ball: hillBalls, level: Em,
            note: 'Packet at ' + PW.fmt(x, 2) + ' m, mean energy ' + PW.fmt(Em, 1) +
              (s.pot === 'well' ? ', well depth ' : ', wall ') + PW.fmt(clamp(s.V0, 1, 120), 1) };
        }
      },
      explore: { title: 'Walking through walls' },
      build: function (g) {
        var j, k;
        // Bench, end walls (ψ = 0 there), two rails with a metre scale.
        var bench = box(XR - XL - 0.1, 0.12, 1.2, PW.mat(C.ink, { rough: 0.9 }));
        bench.position.set(0, 0.06, 0);
        g.add(bench);
        var wallMat = PW.mat(C.steel, { opacity: 0.3, rough: 0.3 });
        wallMat.depthWrite = false;
        var ends = [];
        for (k = -1; k <= 1; k += 2) {
          var wall = box(0.06, 5.2, 1.2, wallMat);
          wall.position.set(k * (XR - 0.03), 0.12 + 2.6, 0);
          g.add(wall);
          ends.push(wall);
        }
        var railMat = PW.mat(C.steel, { emissive: 0.4 });
        var railA = box(XR - XL, 0.03, 0.03, railMat), railB = box(XR - XL, 0.03, 0.03, railMat);
        railA.position.set(0, YA, 0);
        railB.position.set(0, YB, 0);
        g.add(railA, railB);
        for (k = -6; k <= 6; k++) {
          var tick = box(0.025, k % 2 === 0 ? 0.18 : 0.1, 0.03, railMat);
          tick.position.set(k, YA - (k % 2 === 0 ? 0.09 : 0.05), 0);
          g.add(tick);
          if (k % 2 === 0 && Math.abs(k) < 6) g.add(place(PW.label((k < 0 ? '−' + (-k) : '' + k), { h: 0.2, color: css(C.steel) }), k, 0.38, 0.7));
        }
        g.add(place(PW.label('x (m)', { h: 0.2, color: css(C.steel) }), 5.2, 0.38, 0.7));
        g.add(place(PW.label('|ψ|²', { h: 0.3, color: css(C.sky) }), -5.4, YA + 0.5, 0));
        g.add(place(PW.label('Re ψ up, Im ψ toward you', { h: 0.2, color: css(C.amber) }), -4.3, YB - 1.0, 0.7));

        // |ψ|² ribbon: a strip from the rail up to the curve, rewritten in place.
        var pos = new Float32Array(N * 6), idx = new Uint16Array((N - 1) * 6);
        for (j = 0; j < N; j++) {
          pos[j * 6] = xs[j]; pos[j * 6 + 1] = YA; pos[j * 6 + 2] = 0;
          pos[j * 6 + 3] = xs[j]; pos[j * 6 + 4] = YA; pos[j * 6 + 5] = 0;
        }
        for (j = 0; j < N - 1; j++) {
          k = j * 6;
          idx[k] = 2 * j; idx[k + 1] = 2 * j + 2; idx[k + 2] = 2 * j + 1;
          idx[k + 3] = 2 * j + 1; idx[k + 4] = 2 * j + 2; idx[k + 5] = 2 * j + 3;
        }
        var rg = new THREE.BufferGeometry();
        var rAttr = new THREE.BufferAttribute(pos, 3);
        rAttr.setUsage(THREE.DynamicDrawUsage);
        rg.setAttribute('position', rAttr);
        rg.setIndex(new THREE.BufferAttribute(idx, 1));
        ribbon = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({
          color: C.sky, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false }));
        ribbon.frustumCulled = false;
        g.add(ribbon);
        var line3 = function (yBase, material) {
          var a = new Float32Array(N * 3);
          for (var q = 0; q < N; q++) { a[q * 3] = xs[q]; a[q * 3 + 1] = yBase; a[q * 3 + 2] = 0; }
          return dynLine(THREE.Line, a, material);
        };
        edge = line3(YA, lineMat(C.sky));
        helix = line3(YB, lineMat(C.amber));
        outline = line3(YA, lineMat(C.coral, 0.9));
        g.add(edge, helix, outline);

        // Potential blocks, energy level.
        var blockMat = PW.mat(C.coral, { opacity: 0.25, rough: 0.4, emissive: 0.3 });
        blockMat.depthWrite = false;
        for (k = 0; k < 2; k++) { blocks[k] = box(1, 1, 1, blockMat); g.add(blocks[k]); }
        eBar = box(XR - XL, 0.02, 0.02, basic(C.mint, 0.8));
        g.add(eBar);
        eLab = PW.label('E', { h: 0.24, color: css(C.mint) });
        vLab = PW.label('V₀', { h: 0.24, color: css(C.coral) });
        g.add(eLab, vLab);
        // The old model's ghost: a pale ball with a dashed rim and a dashed stem up through the |ψ|² hill, in front
        // of the wave; hidden, and so not drawn, until the toggle is on.
        gh = new THREE.Group();
        gh.visible = false;
        var ghMat = PW.mat(C.paper, { emissive: 0.25, rough: 0.6, opacity: 0.4 });
        ghMat.depthWrite = false;
        var ghBall = new THREE.Mesh(new THREE.SphereGeometry(GR, 16, 12), ghMat);
        ghBall.position.y = GR;
        var ga = [], NR = 40;
        for (k = 0; k <= NR; k++) ga.push((GR + 0.03) * Math.cos(k / NR * TAU), GR + (GR + 0.03) * Math.sin(k / NR * TAU), 0);
        var ghDash = new THREE.LineDashedMaterial({ color: C.paper, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.9 });
        var ghRim = new THREE.Line(new THREE.BufferGeometry(), ghDash);
        ghRim.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ga), 3));
        ghRim.computeLineDistances();
        var ghStem = new THREE.Line(new THREE.BufferGeometry(), ghDash);
        ghStem.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 2 * GR + 0.03, 0, 0, GR + GSTEM, 0]), 3));
        ghStem.computeLineDistances();
        ghLab = PW.label('classical ball', { h: 0.2, color: css(C.paper) });
        ghLab.position.set(0, GR + GSTEM + 0.18, 0);
        gh.add(ghBall, ghRim, ghStem, ghLab);
        g.add(gh);
        // Voyage: what travels on. The wave is lines and a rewritten strip, so the solid things stand in:
        // the potential block (none for the harmonic well), the two end walls, the |ψ|² rail.
        this.anchors = function () {
          var a = { wallL: ends[0], wallR: ends[1], rail: railA };
          if (blocks[0].visible) a.barrier = blocks[0];
          return a;
        };
        this.voyageStands = [bench];                          // voyage: only this needs the ground
        configure(defaults(controls));
      },
      reset: configure,
      update: function (dt, p) {
        if (p.pot !== s.pot || p.E !== s.E || p.V0 !== s.V0 || p.w !== s.w) configure(p);
        if (!(dt > 0)) { ghostSync(p); return; }
        s.tRun += dt;
        s.acc += RATE * dt / DT;
        var n = Math.min(12, Math.floor(s.acc));
        s.acc -= n;
        for (var i = 0; i < n; i++) stepPsi();
        s.tSim += n * DT;
        measure();
        if (s.harm) {
          if (s.hN < NH && s.tSim >= clsT[s.hN]) { histT[s.hN] = s.tSim; histX[s.hN] = s.mean; s.hN++; }
          if (s.tSim >= s.tEnd) relaunch();
        } else if (s.tRun > 14 || s.tSim >= s.tWall) relaunch();
        draw();
        ghostSync(p);
      },
      readout: function () {
        if (s.harm) {
          return [
            ['Mean position ⟨x⟩', fmt(s.mean) + ' m'],
            ['Classical swing x₀·cos ωt', fmt(s.x0 * Math.cos(s.om * s.tSim)) + ' m'],
            ['Width σ', fmt(s.width, 3) + ' m (matched width ' + fmt(Math.sqrt(1 / (2 * s.om)), 3) + ' m)'],
            ['Total norm', fmt(s.norm, 3)],
            ['Period 2π/ω', fmt(TAU / s.om) + ' scene time units']
          ];
        }
        var E = clamp(s.E, 2, 120), V0 = clamp(s.V0, 1, 120);
        var NAME = { barrier: 'the barrier', step: 'the step', well: 'the well', double: 'both barriers' };
        return [
          ['Past ' + (NAME[s.pot] || NAME.barrier) + ' (transmitted)', fmt(s.PR, 3)],
          ['Before ' + (NAME[s.pot] || NAME.barrier) + ' (reflected)', fmt(s.PL, 3)],
          ['E / V₀', fmt(E / V0)],
          ['Total norm', fmt(s.norm, 3)],
          ['Plane-wave theory T(E)', fmt(s.Tplane, 3) + ' (packet average ' + fmt(s.Tavg, 3) + ')']
        ];
      },
      panel: {
        title: 'Packet against theory',
        draw: function (ctx, w, h) {
          var ax, left, topY;
          if (s.harm) {
            ax = PW.axes(ctx, w, h, { xmin: 0, xmax: s.tEnd, ymin: -5, ymax: 5, xLabel: 'time (scene units)', yLabel: '⟨x⟩ (m)', xTicks: 4, yTicks: 4 });
            dashed(ctx, ax, clsT, clsX, NH, css(C.steel));
            if (s.hN > 1) PW.plotLine(ctx, ax, histT.subarray(0, s.hN), histX.subarray(0, s.hN), css(C.sky), 2);
            left = Math.min(ax.x0, ax.x1) + 8; topY = Math.min(ax.y0, ax.y1);
            note(ctx, 'packet ⟨x⟩', left, topY + 12, css(C.sky));
            note(ctx, 'classical x₀·cos ωt (dashed)', left, topY + 26, css(C.steel));
            return;
          }
          var E = clamp(s.E, 2, 120), V0 = clamp(s.V0, 1, 120), k0 = s.k0;
          ax = PW.axes(ctx, w, h, { xmin: 0, xmax: s.eTop, ymin: 0, ymax: 1.05, xLabel: 'energy E', yLabel: 'T', xTicks: 5, yTicks: 4 });
          // Shaded band: the packet's own spread in energy, (k₀ ± 1/(2σ))²/2.
          var e1 = 0.5 * Math.pow(Math.max(0, k0 - 1 / (2 * SIG)), 2), e2 = 0.5 * Math.pow(k0 + 1 / (2 * SIG), 2);
          ctx.save();
          clipFrame(ctx, ax);
          ctx.fillStyle = rgba(C.sky, 0.16);
          ctx.fillRect(ax.X(e1), Math.min(ax.y0, ax.y1), ax.X(e2) - ax.X(e1), Math.abs(ax.y1 - ax.y0));
          ctx.restore();
          var well = s.pot === 'well';     // a well has no threshold at E = V₀: no marker there
          if (!well) seg2(ctx, ax, V0, 0, V0, 1.05, css(C.coral), 1, [3, 3]);
          PW.plotLine(ctx, ax, curveE, curveT, css(C.amber), 2);
          seg2(ctx, ax, E, 0, E, 1.05, css(C.sky), 1);
          if (!isNaN(s.lastT)) dot(ctx, ax, E, s.lastT, css(C.steel), 3);
          dot(ctx, ax, E, clamp(s.PR, 0, 1), css(C.white), 4.5);
          left = Math.min(ax.x0, ax.x1) + 8; topY = Math.min(ax.y0, ax.y1);
          note(ctx, 'theory T(E)', left, topY + 12, css(C.amber));
          note(ctx, 'dot: packet now, grey: last run', left, topY + 26, css(C.white));
          if (!well) note(ctx, 'V₀', ax.X(V0) + 4, Math.max(ax.y0, ax.y1) - 10, css(C.coral));
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`i\hbar\,\frac{\partial\psi}{\partial t} = -\frac{\hbar^2}{2m}\,\frac{\partial^2\psi}{\partial x^2} + V(x)\,\psi`,
            note: 'The time-dependent Schrödinger equation: how the wave ψ changes in time.' },
          { tex: String.raw`\frac{\partial|\psi|^2}{\partial t} + \frac{\partial j}{\partial x} = 0, \qquad j = \frac{\hbar}{m}\,\operatorname{Im}\!\left(\psi^*\,\frac{\partial\psi}{\partial x}\right)`,
            note: 'Probability flows like a fluid with current j. None is made or lost.' },
          { tex: String.raw`T = \left[1 + \frac{V_0^2\,\sinh^2(\kappa w)}{4E\,(V_0-E)}\right]^{-1}, \qquad \kappa = \frac{\sqrt{2m(V_0-E)}}{\hbar} \qquad (E < V_0)`,
            note: 'The chance that a wave of energy E crosses a barrier of height V₀ and width w.' },
          { tex: String.raw`T \approx \frac{16\,E\,(V_0-E)}{V_0^2}\;e^{-2\kappa w} \qquad (\kappa w \gg 1)`,
            note: 'For a thick barrier the chance falls off exponentially with the width.' },
          { tex: String.raw`\frac{d\langle x\rangle}{dt} = \frac{\langle p\rangle}{m}, \qquad \frac{d\langle p\rangle}{dt} = -\left\langle\frac{\partial V}{\partial x}\right\rangle`,
            note: 'Ehrenfest: the averages of position and momentum obey Newton\'s laws.' },
          { tex: String.raw`\sigma(t) = \sigma_0\sqrt{1 + \left(\frac{\hbar t}{2m\sigma_0^2}\right)^2}`,
            note: 'A free Gaussian packet spreads. The narrower it starts, the faster it spreads.' }
        ],
        derive: [
          String.raw`A free particle with momentum \(p = \hbar k\) and energy \(E = \hbar\omega\) is the wave \(e^{i(kx-\omega t)}\). On this wave \(i\hbar\,\partial_t\) gives \(E\) and \(-i\hbar\,\partial_x\) gives \(p\). Demand \(E = p^2/2m + V\) for every such wave, and for sums of them: that is the Schrödinger equation.`,
          String.raw`\(|\psi|^2\,dx\) is the chance to find the particle in \(dx\). Multiply the equation by \(\psi^*\) and subtract the complex conjugate: \(\partial_t|\psi|^2 + \partial_x j = 0\). The total chance stays 1. The readout checks it.`,
          String.raw`For a fixed energy, \(\psi = \varphi(x)\,e^{-iEt/\hbar}\) with \(\varphi'' = -\frac{2m(E-V)}{\hbar^2}\,\varphi\). Where \(E > V\) the solutions are waves \(e^{\pm ikx}\). Where \(E < V\) they are \(e^{\pm\kappa x}\): the wave decays but is not zero.`,
          String.raw`At a jump of \(V\) both \(\varphi\) and \(\varphi'\) stay continuous, or the equation would need an infinite \(\varphi''\). At a step this gives \(T = 4k_1k_2/(k_1+k_2)^2\): part of the wave turns back even when \(E > V_0\).`,
          String.raw`A barrier has two faces, so four matching conditions. Solving them gives the formula for \(T\) above. Inside, the amplitude falls by \(e^{-\kappa w}\), so \(T \approx e^{-2\kappa w}\): tunnelling. For \(E > V_0\), \(\sinh\) becomes \(\sin\) and \(T = 1\) whenever a whole number of half waves fits in the barrier.`,
          String.raw`The packet is a sum of plane waves with wavenumbers \(k_0 \pm 1/(2\sigma_0)\). Each crosses with its own \(T(E)\), so the measured fraction is \(T\) averaged over the shaded band in the graph. The parts also travel at different speeds \(\hbar k/m\), so the packet spreads as \(\sigma(t)\).`,
          String.raw`Ehrenfest's theorem follows from the equation by integrating by parts. In the harmonic well the force is linear in \(x\), so \(\langle x\rangle\) follows the classical swing exactly. If also \(\sigma_0^2 = \hbar/(2m\omega)\), the packet keeps its shape for ever: a coherent state.`,
          String.raw`The island uses \(\hbar = m = 1\) with lengths in metres, on 512 grid points, and steps the equation with the Crank–Nicolson rule \(\left(1 + \tfrac{i\,\Delta t}{2\hbar}H\right)\psi_\text{new} = \left(1 - \tfrac{i\,\Delta t}{2\hbar}H\right)\psi_\text{old}\). This rule is unitary, so the norm stays 1.`
        ],
        tryIt: [
          'Barrier, E = 24, V₀ = 30, width 0.3 m. Expected: the packet splits. About 0.31 gets through although E is below V₀. Plane-wave theory at the mean energy says 0.30, the average over the packet says 0.32.',
          'Same energy, now widen the barrier step by step. Expected: the plane-wave T halves for every extra 0.1 m, because e^(−2κ·0.1) ≈ 0.5 with κ = 3.46 per metre. The packet levels off near 0.11 instead: its fastest parts have energy above the barrier.',
          'Potential step, E = 45, V₀ = 30. Expected: about 0.86 goes on and 0.14 turns back, though a classical ball would always go on. On the step the wave moves slower and its corkscrew is stretched.',
          'Harmonic well at V₀ = 30, then at V₀ = 60. Expected: at 30 the packet swings like a pendulum and keeps its width of 0.50 m; ⟨x⟩ follows the dashed classical curve. At 60 the width pulses twice per swing.'
        ],
        facts: [
          'George Gamow explained alpha decay in 1928: the alpha particle tunnels out of the nucleus.',
          'The scanning tunnelling microscope (Binnig and Rohrer, 1981) images single atoms. Its tunnel current drops about tenfold for each extra 0.1 nm of gap.',
          'Fusion in the Sun\'s core relies on tunnelling. At 15 million kelvin the protons are far too slow to climb over their electric repulsion.'
        ],
        refs: [
          'Griffiths, Introduction to Quantum Mechanics, chapters 1 and 2',
          'Shankar, Principles of Quantum Mechanics, chapter 5',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, volume III'
        ],
        hood: {
          model: String.raw`\(i\,\partial_t\psi = -\tfrac12\partial_x^2\psi + V(x)\psi\) with \(\hbar = m = 1\), on \(-6 \le x \le 6\) m with \(\psi = 0\) at both ends. Potentials: a barrier of height \(V_0\) from 0 to \(w\); a step of height \(V_0\) from 0 onward; a well of depth \(V_0\); two barriers of width \(w\) with a 1.0 m gap; a harmonic well \(\tfrac12\omega^2x^2\) with \(\omega^2 = 2V_0/15\). Start: a Gaussian of rms width 0.5 m centred at −3.5 m with wavenumber \(k_0 = \sqrt{2E}\). In the harmonic well it starts at rest at \(x_0 = -\sqrt{2E}/\omega\), kept between 0.5 and 4.5 m.`,
          method: String.raw`Crank–Nicolson on 512 points (\(\Delta x = 0.0235\) m) with \(\Delta t = 0.001\); the tridiagonal system is solved by the Thomas algorithm, factorised once for each potential. It runs 0.2 time units per second of screen time: 200 steps per second, at most 12 per frame. Each cell holds the average of \(V\) over the cell, so an edge between grid points keeps its place. The scheme is unitary, so the norm holds to rounding. A run ends when the classical centre would be back at a wall, or after 14 s, and starts again. No random numbers. "Show the old model" places a classical ball of the same mass, started where the packet starts with speed \(k_0\) and energy \(E = k_0^2/2\), in closed form from the run's time: its speed is \(\sqrt{2(E-V)}\) on each flat stretch, it turns back at any edge with \(V \ge E\) beyond it and at the end walls, and in the harmonic well it is \(x_0\cos\omega t\).`,
          observables: String.raw`"Past" and "Before": \(\int|\psi|^2dx\) to the right of the last edge and to the left of the first, every frame; they are the transmitted and reflected fractions only once the packet has left the potential. Norm: the whole integral. Plane-wave \(T(E)\): a transfer-matrix product for the piecewise-constant potential, at the mean energy. Packet average: \(T\) weighted by a Gaussian in \(k\) of width \(1/(2\sigma) = 1\) rad/m, on 161 points over ±4 widths. Harmonic well: \(\langle x\rangle\) and the rms width from the grid, against \(x_0\cos\omega t\). The grey dot is the last run's final "Past" value.`,
          units: String.raw`Scene units with \(\hbar = m = 1\) and lengths in metres: energy is in \(\hbar^2/(m\cdot1\,\mathrm{m}^2)\) and time in \(m\cdot1\,\mathrm{m}^2/\hbar\). For an electron, with 1 m read as 1 nm, one energy unit is 0.076 eV and one time unit 8.6 fs; the default barrier is then 2.3 eV high and 0.3 nm wide. Heights are drawn at 0.04 m per energy unit, cut off 4.3 m up and 1.7 m down; \(|\psi|^2\) at 1.2 m per unit.`,
          limits: String.raw`The ends at ±6 m reflect. A run stops before the main packet is back, but a slow tail may still be on its way. The grid slows short waves: the group speed is low by \((k\Delta x)^2/6\), which is 0.4 % at \(E = 24\) and 1.8 % at the largest typed energy, 100; in the harmonic well the packet then falls a few per cent behind the classical swing. Below \(E\) of about 6 the 14 s limit cuts the run before the reflected part has returned. One particle in one dimension, with no measurement: the split packet is one state, not two outcomes.`,
          open: String.raw`How long does tunnelling take? Different definitions give different answers. An attoclock experiment on atomic hydrogen found no delay, with an upper limit of 1.8 attoseconds (Sainadh and others 2019). A Larmor-clock experiment with ultracold rubidium measured about 0.6 ms spent inside a 1.3 μm barrier of light (Ramos and others 2020). The two measure different things, and which time, if any, is "the" tunnelling time is not settled.`,
          primary: [
            'Schrödinger, Annalen der Physik 384, 361 (1926)',
            'Schrödinger, Annalen der Physik 386, 109 (1926)',
            'Ehrenfest, Zeitschrift für Physik 45, 455 (1927)',
            'Gamow, Zeitschrift für Physik 51, 204 (1928)',
            'Gurney and Condon, Nature 122, 439 (1928)',
            'Crank and Nicolson, Proceedings of the Cambridge Philosophical Society 43, 50 (1947)',
            'Sainadh and others, Nature 568, 75 (2019)',
            'Ramos, Spierings, Racicot and Steinberg, Nature 583, 529 (2020)'
          ]
        }
      },
      data: function () {
        var i, R;
        if (s.harm) {
          R = rowsOf(23, s.hN, 3);
          for (i = 0; i < s.hN; i++) { R[i][0] = histT[i]; R[i][1] = histX[i]; R[i][2] = s.x0 * Math.cos(s.om * histT[i]); }
          return { title: 'Mean position against time', cols: ['t (scene units)', 'mean x of the packet (m)', 'classical x0 cos(omega t) (m)'], rows: R };
        }
        R = rowsOf(23, NCV, 2);
        for (i = 0; i < NCV; i++) { R[i][0] = curveE[i]; R[i][1] = curveT[i]; }
        return { title: 'Transmission against energy', cols: ['E (scene units)', 'T, plane wave'], rows: R };
      }
    });
  })();

  // ───────────────────────── 24. Hydrogen atom ─────────────────────────
  (function () {
    var NP = 24000, CHUNK = 4000;
    var CY = 3.6, RFIT = 2.6;          // m: height of the nucleus, radius the cloud is scaled to
    var A0_PM = 52.9177;               // Bohr radius, pm
    var RYD = 13.606;                  // eV
    var LYMAN = 91.1763;               // nm, series limit of hydrogen
    var MT = 1024;                     // radial table size
    var RMAX = [0, 12, 28, 48, 72];    // table range for each n, Bohr radii
    var S2 = Math.SQRT2, S3 = Math.sqrt(3), S6 = Math.sqrt(6), S30 = Math.sqrt(30), S35 = Math.sqrt(35);
    var ORB = {
      '1s': { n: 1, l: 0, m: 0, label: '1s' },
      '2s': { n: 2, l: 0, m: 0, label: '2s' },
      '2p0': { n: 2, l: 1, m: 0, label: '2p (m = 0)' },
      '2p1': { n: 2, l: 1, m: 1, label: '2p (m = ±1)' },
      '3s': { n: 3, l: 0, m: 0, label: '3s' },
      '3p0': { n: 3, l: 1, m: 0, label: '3p (m = 0)' },
      '3d0': { n: 3, l: 2, m: 0, label: '3d (m = 0)' },
      '3d1': { n: 3, l: 2, m: 1, label: '3d (m = ±1)' },
      '3d2': { n: 3, l: 2, m: 2, label: '3d (m = ±2)' },
      '4f0': { n: 4, l: 3, m: 0, label: '4f (m = 0)' }
    };
    var KEYS = ['1s', '2s', '2p0', '2p1', '3s', '3p0', '3d0', '3d1', '3d2', '4f0'];
    // Largest value of |Y_lm|², for rejection sampling in cos θ. Key = 10·l + m.
    var THMAX = { 0: 1 / (4 * Math.PI), 10: 3 / (4 * Math.PI), 11: 3 / (8 * Math.PI), 20: 5 / (4 * Math.PI),
      21: 15 / (32 * Math.PI), 22: 15 / (32 * Math.PI), 30: 7 / (4 * Math.PI) };
    var cdfA = new Float64Array(MT + 1), cdfB = new Float64Array(MT + 1);
    var pos = new Float32Array(NP * 3), col = new Float32Array(NP * 3);
    var sgn = new Int8Array(NP), qq = new Float32Array(NP), cm = new Float32Array(NP), sm = new Float32Array(NP);
    var NCV = 240, curveR = new Float32Array(NCV), curveP = new Float32Array(NCV);
    var s = { orb: '', mix: null, o: ORB['2p0'], mixOn: false, count: 0, scale: 1, hA: 1, hB: 1, uMax: 0.995,
      rot: 0, phase: 0, cut: -1, mean: 0, rpeak: 0, rshow: 10, pmax: 1, dirty: true };
    var cloud, bar1, capL, capR, barLab, nameLab, mixLab, cutFrame;
    var cPos = new THREE.Color(C.sky), cNeg = new THREE.Color(C.coral);

    var controls = [
      { key: 'orb', label: 'Orbital', plain: 'Which cloud', lvl: 1, type: 'select', value: '2p0', options: KEYS.map(function (k) { return { value: k, label: ORB[k].label }; }) },
      { key: 'cut', label: 'Cut the cloud open', lvl: 1, min: 0, max: 1, step: 0.01, value: 0, unit: '' },
      { key: 'mix', label: 'Mix with 1s', plain: 'Mix with the smallest cloud', lvl: 1, type: 'toggle', value: false }
    ];

    // Exact radial functions R_nl(r), r in Bohr radii, ∫ r²R² dr = 1.
    function R(n, l, r) {
      switch (n * 10 + l) {
        case 10: return 2 * Math.exp(-r);
        case 20: return (2 - r) * Math.exp(-r / 2) / (2 * S2);
        case 21: return r * Math.exp(-r / 2) / (2 * S6);
        case 30: return 2 * (27 - 18 * r + 2 * r * r) * Math.exp(-r / 3) / (81 * S3);
        case 31: return 4 * (6 - r) * r * Math.exp(-r / 3) / (81 * S6);
        case 32: return 4 * r * r * Math.exp(-r / 3) / (81 * S30);
        case 43: return r * r * r * Math.exp(-r / 4) / (768 * S35);
      }
      return 0;
    }
    // θ part of Y_lm, real, with c = cos θ; |Y_lm|² = TH², normalised over the sphere.
    function TH(l, m, c) {
      var s2 = 1 - c * c;
      switch (l * 10 + m) {
        case 0: return Math.sqrt(1 / (4 * Math.PI));
        case 10: return Math.sqrt(3 / (4 * Math.PI)) * c;
        case 11: return Math.sqrt(3 / (8 * Math.PI)) * Math.sqrt(s2);
        case 20: return Math.sqrt(5 / (16 * Math.PI)) * (3 * c * c - 1);
        case 21: return Math.sqrt(15 / (8 * Math.PI)) * Math.sqrt(s2) * c;
        case 22: return Math.sqrt(15 / (32 * Math.PI)) * s2;
        case 30: return Math.sqrt(7 / (16 * Math.PI)) * (5 * c * c * c - 3 * c);
      }
      return 0;
    }
    // Cumulative radial probability ∫ r²R² dr on a table; returns the table step.
    function table(n, l, cdf) {
      var h = RMAX[n] / MT, prev = 0, i;
      cdf[0] = 0;
      for (i = 1; i <= MT; i++) {
        var r = i * h, f = R(n, l, r), d = r * r * f * f;
        cdf[i] = cdf[i - 1] + 0.5 * (d + prev) * h;
        prev = d;
      }
      var tot = cdf[MT];
      for (i = 0; i <= MT; i++) cdf[i] /= tot;
      return h;
    }
    function invCdf(cdf, u, h) {
      var lo = 0, hi = MT;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (cdf[mid] > u) hi = mid; else lo = mid; }
      var d = cdf[hi] - cdf[lo];
      return (lo + (d > 0 ? (u - cdf[lo]) / d : 0.5)) * h;
    }

    function begin(p) {
      var key = ORB[p.orb] ? p.orb : '2p0', o = ORB[key], i;
      s.orb = p.orb; s.mix = !!p.mix; s.o = o;
      s.mixOn = !!p.mix && key !== '1s';
      s.hA = table(o.n, o.l, cdfA);
      s.hB = table(1, 0, cdfB);
      var rFit = invCdf(cdfA, s.uMax, s.hA);     // 99.5 % of the cloud lies inside; the rest is not drawn
      s.scale = RFIT / rFit;
      s.count = 0; s.phase = 0; s.dirty = true;
      cloud.geometry.setDrawRange(0, 0);
      // Radial probability curve, its mean and its peak.
      s.rshow = Math.min(RMAX[o.n], rFit * 1.25);
      s.pmax = 0; s.rpeak = 0;
      for (i = 0; i < NCV; i++) {
        var r = i * s.rshow / (NCV - 1), f = R(o.n, o.l, r);
        curveR[i] = r; curveP[i] = r * r * f * f;
        if (curveP[i] > s.pmax) { s.pmax = curveP[i]; s.rpeak = r; }
      }
      s.mean = (3 * o.n * o.n - o.l * (o.l + 1)) / 2;
      // Scale bar in Bohr radii.
      var steps = [0.5, 1, 2, 5, 10, 20], k = steps[0];
      for (i = 0; i < steps.length; i++) if (steps[i] * s.scale <= 2.0) k = steps[i];
      var len = k * s.scale;
      bar1.scale.x = len;
      capL.position.x = -len / 2; capR.position.x = len / 2;
      setText(barLab, k + ' a₀ = ' + fmt(k * A0_PM, 0) + ' pm');
      setText(nameLab, s.mixOn ? '1s + ' + o.label : o.label);
      mixLab.visible = !!p.mix;
      setText(mixLab, !p.mix ? '' : key === '1s' ? 'pick another orbital to mix'
        : o.l === 1 ? 'charge swings: an antenna, it radiates' : 'no swinging dipole: no light');
    }

    // Draw the next chunk of points from |ψ|² (or, when mixing, from the average of the two densities).
    function sample(n) {
      var o = s.o, end = Math.min(NP, s.count + n), mx = THMAX[o.l * 10 + o.m];
      var y00 = Math.sqrt(1 / (4 * Math.PI));
      for (var i = s.count; i < end; i++) {
        var r, c, f;
        if (s.mixOn && (i & 1)) {
          r = invCdf(cdfB, Math.random() * 0.9995, s.hB);
          c = 2 * Math.random() - 1;
        } else {
          r = invCdf(cdfA, Math.random() * s.uMax, s.hA);
          do { c = 2 * Math.random() - 1; f = TH(o.l, o.m, c); } while (Math.random() * mx > f * f);
        }
        var phi = TAU * Math.random(), st = Math.sqrt(1 - c * c), rs = r * s.scale;
        // The atom's z axis points along world Y.
        pos[i * 3] = rs * st * Math.cos(phi);
        pos[i * 3 + 1] = rs * c;
        pos[i * 3 + 2] = rs * st * Math.sin(phi);
        var psi2 = R(o.n, o.l, r) * TH(o.l, o.m, c), psi1 = R(1, 0, r) * y00;
        sgn[i] = psi2 >= 0 ? 1 : -1;
        var den = psi1 * psi1 + psi2 * psi2;
        qq[i] = den > 0 ? 2 * psi1 * psi2 / den : 0;      // interference term over the average density
        cm[i] = Math.cos(o.m * phi); sm[i] = Math.sin(o.m * phi);
      }
      s.count = end;
      cloud.geometry.setDrawRange(0, end);
      cloud.geometry.attributes.position.needsUpdate = true;
    }

    // Per-point colour: sign of the wave, brightness of the mixed state, and the cut plane.
    function paint(cut) {
      var cut0 = cut <= 0, zc = RFIT * (1 - cut), ca = Math.cos(s.rot), sa = Math.sin(s.rot);
      var cw = Math.cos(s.phase), sw = Math.sin(s.phase), mix = s.mixOn;
      for (var i = 0, j = 0; i < s.count; i++, j += 3) {
        var b = 0.55;
        // |ψ₁ + ψ₂e^(−iωt)|² / (|ψ₁|² + |ψ₂|²) = 1 + q·cos(mφ − ωt)
        if (mix) b *= 1 + qq[i] * (cm[i] * cw + sm[i] * sw);
        if (!cut0 && -pos[j] * sa + pos[j + 2] * ca > zc) b = 0;      // nearer the camera than the plane
        var k = sgn[i] > 0 ? cPos : cNeg;
        col[j] = k.r * b; col[j + 1] = k.g * b; col[j + 2] = k.b * b;
      }
      cloud.geometry.attributes.color.needsUpdate = true;
    }

    function frame(dt, p) {
      var cut = clamp(p.cut, 0, 1);
      if (s.count < NP) { sample(CHUNK); s.dirty = true; }
      s.rot += 0.15 * dt;
      cloud.rotation.y = s.rot;
      // Shown about 6 × 10¹⁵ times slower than the real beat; faster for higher n, like the real line.
      if (s.mixOn) s.phase = (s.phase + dt * 2.6 * (1 - 1 / (s.o.n * s.o.n)) / 0.75) % TAU;
      if (cut !== s.cut) { s.cut = cut; s.dirty = true; }
      if (s.dirty || s.mixOn || cut > 0) { paint(cut); s.dirty = false; }
      cutFrame.visible = cut > 0;
      cutFrame.position.z = RFIT * (1 - cut);
    }

    function reset(p) {
      begin(p);
      s.cut = -1;
      frame(0, p);
    }

    PW.addStation({
      n: 24,
      title: 'Hydrogen atom',
      hook: 'If you could see the electron in an atom, what shape would it be?',
      tagline: 'The shapes of electron clouds',
      level: 'Upper-division',
      law: 'Eₙ = −13.6 eV / n²',
      text: 'Each dot is one place the electron could be found. Together they draw the cloud for one quantum state. Blue and coral mark where the wave is positive or negative; the dark gaps between are nodes. Mix two states and the charge sloshes: that moving charge sends out light.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Try other clouds until you find one shaped like a ball.',
          done: function () { return s.o.l === 0; },
          win: 'An electron cloud has no single shape. Some are balls, some dumbbells, some rings.' },
        { ask: 'Now pick 2s and slide "Cut the cloud open" all the way across.',
          done: function () { return s.o.n - s.o.l > 1 && s.cut >= 0.9; },
          win: 'Inside the ball sits a smaller ball, with an empty gap between. The electron is almost never found in that gap.' }
      ],
      bet: {
        options: ['A tiny dot circling', 'One cloud, one shape', 'Clouds of many shapes'],
        right: 2,
        miss: 'Many picture a tiny dot circling like a planet. It is a cloud instead, and its shape depends on its state: balls, dumbbells, rings.',
        after: 1
      },
      notYet: 'This atom has one electron. Give it many, and why do they not all crowd into the smallest cloud?',
      notYetAt: 30,
      // No tasks. A prediction of the energy from n was dropped by the checker: the card head prints the law with its
      // number (−13.6 eV / n²), so the first answer was on screen, and Try-it 2 prints the n = 3 value.
      // Anchored at the default cloud, 2p (m = 0): the wave is R·cos θ, positive above the nucleus (drawn blue),
      // negative below (coral), zero on the level plane through it.
      why: {
        q: 'The 2p cloud has a blue lobe above and a coral lobe below, with a dark gap between where the electron is almost never found. Yet it is found in both lobes. How?',
        options: [
          'It hops across the gap too fast to be caught there',
          'It is one standing wave, and the gap is its still point',
          'The dots are chances, and the chance in the gap is zero'
        ],
        answer: 1,
        because: [
          'It is no dot on a path: nothing here moves from lobe to lobe. Each dot is one place the electron could be found, drawn afresh.',
          'Yes. The wave is positive in one lobe and negative in the other, so it passes through zero between them, like the still point of a vibrating string.',
          'True, but it does not say why the chance is zero just there. Something about the wave itself must vanish on that plane.'
        ]
      },
      build: function (g) {
        var i;
        // Plinth, a faint z axis through the nucleus, the nucleus itself.
        var plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.2, 40), PW.mat(C.ink, { rough: 0.9 }));
        plinth.position.set(0, 0.1, 0);
        g.add(plinth);
        var glowGeo = new THREE.TorusGeometry(1.5, 0.025, 8, 64);
        glowGeo.rotateX(Math.PI / 2);
        var glow = new THREE.Mesh(glowGeo, basic(C.violet));
        glow.position.set(0, 0.21, 0);
        g.add(glow);
        var axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
          [new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0, CY + RFIT + 0.3, 0)]), lineMat(C.steel, 0.45));
        g.add(axis);
        g.add(place(PW.label('z', { h: 0.24, color: css(C.steel) }), 0.22, CY + RFIT + 0.25, 0));
        var nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), basic(C.amber));
        nucleus.position.set(0, CY, 0);
        g.add(nucleus);

        // Soft round sprite for the dots.
        var TS = 32, data = new Uint8Array(TS * TS * 4);
        for (i = 0; i < TS * TS; i++) {
          var dx = (i % TS + 0.5) / TS * 2 - 1, dy = (Math.floor(i / TS) + 0.5) / TS * 2 - 1;
          var a = Math.max(0, 1 - dx * dx - dy * dy);
          data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255;
          data[i * 4 + 3] = Math.round(255 * a * a);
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
        geo.setDrawRange(0, 0);
        cloud = new THREE.Points(geo, new THREE.PointsMaterial({
          size: 0.075, map: tex, vertexColors: true, transparent: true, opacity: 0.9,
          blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
        cloud.position.set(0, CY, 0);
        cloud.frustumCulled = false;
        g.add(cloud);

        // The cut plane's outline.
        var hf = RFIT + 0.1;
        cutFrame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-hf, CY - hf, 0), new THREE.Vector3(hf, CY - hf, 0),
          new THREE.Vector3(hf, CY + hf, 0), new THREE.Vector3(-hf, CY + hf, 0)]), lineMat(C.steel, 0.5));
        cutFrame.visible = false;
        g.add(cutFrame);

        // Scale bar in Bohr radii, labels.
        var white = basic(C.white);
        bar1 = box(1, 0.04, 0.04, white);
        capL = box(0.04, 0.2, 0.04, white);
        capR = box(0.04, 0.2, 0.04, white);
        var scaleGroup = new THREE.Group();
        scaleGroup.position.set(0, 0.62, 2.1);
        scaleGroup.add(bar1, capL, capR);
        g.add(scaleGroup);
        barLab = PW.label('', { h: 0.22 });
        barLab.position.set(0, 0.92, 2.1);
        g.add(barLab);
        nameLab = PW.label('', { h: 0.36 });
        nameLab.position.set(0, CY + RFIT + 0.85, 0);
        g.add(nameLab);
        mixLab = PW.label('', { h: 0.22, color: css(C.amber) });
        mixLab.position.set(0, CY + RFIT + 1.3, 0);
        g.add(mixLab);
        // Voyage: what travels on. The cloud is a Points cloud, so the solid things stand in.
        this.anchors = { nucleus: nucleus, ring: glow, scaleBar: scaleGroup };
        this.voyageStands = [plinth];                         // voyage: only this needs the ground
        g.add(place(PW.label('R·Θ > 0', { h: 0.22, color: css(C.sky) }), -3.9, 1.2, 0));
        g.add(place(PW.label('R·Θ < 0', { h: 0.22, color: css(C.coral) }), -3.9, 0.85, 0));

        // Fill the whole cloud once so the still frame is complete.
        var p0 = defaults(controls);
        begin(p0);
        sample(NP);
        s.cut = -1;
        frame(0, p0);
      },
      reset: reset,
      update: function (dt, p) {
        if (p.orb !== s.orb || !!p.mix !== s.mix) begin(p);
        frame(dt, p);
      },
      readout: function () {
        var o = s.o, n = o.n;
        var out = [
          ['Mean radius ⟨r⟩', fmt(s.mean, 1) + ' a₀ = ' + fmt(s.mean * A0_PM, 0) + ' pm'],
          // |ψ|² of a state with definite m shows l − |m| nodal cones (the flat one at the equator is a plane);
          // the other |m| angular nodes sit in the phase e^{imφ}.
          ['Nodes in the cloud: shells, cones or planes', (n - o.l - 1) + ', ' + (o.l - Math.abs(o.m))],
          ['Energy Eₙ', fmt(-RYD / (n * n), 3) + ' eV'],
          ['States with this energy', n * n + ' (' + 2 * n * n + ' with spin)']
        ];
        if (s.mix) {
          out.push(['Light of the n → 1 line', n === 1 ? '—'
            : fmt(LYMAN / (1 - 1 / (n * n)), 1) + ' nm' + (o.l === 1 ? ' (Lyman series)' : ', but forbidden: Δl ≠ ±1')]);
        }
        return out;
      },
      panel: {
        title: 'Where the electron sits in radius',
        draw: function (ctx, w, h) {
          var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: s.rshow, ymin: 0, ymax: s.pmax * 1.15, xLabel: 'r / a₀', yLabel: 'r²R²', xTicks: 5, yTicks: 3 });
          seg2(ctx, ax, s.mean, 0, s.mean, s.pmax * 1.15, css(C.amber), 1, [4, 3]);
          seg2(ctx, ax, s.rpeak, 0, s.rpeak, s.pmax * 1.15, css(C.mint), 1, [4, 3]);
          PW.plotLine(ctx, ax, curveR, curveP, css(C.sky), 2);
          var right = Math.max(ax.x0, ax.x1) - 8, topY = Math.min(ax.y0, ax.y1);
          note(ctx, 'most likely r = ' + fmt(s.rpeak, 1) + ' a₀', right, topY + 12, css(C.mint), 'right');
          note(ctx, 'mean ⟨r⟩ = ' + fmt(s.mean, 1) + ' a₀', right, topY + 26, css(C.amber), 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`-\frac{\hbar^2}{2m}\nabla^2\psi - \frac{e^2}{4\pi\varepsilon_0\,r}\,\psi = E\,\psi`,
            note: 'The Schrödinger equation for one electron in the electric pull of a proton.' },
          { tex: String.raw`\psi_{nlm}(r,\theta,\varphi) = R_{nl}(r)\,Y_{lm}(\theta,\varphi), \qquad n = 1,2,\dots \quad l = 0,\dots,n-1 \quad m = -l,\dots,l`,
            note: 'Each state is a radial part times an angular part, labelled by three whole numbers.' },
          { tex: String.raw`-\frac{\hbar^2}{2m}\frac{d^2u}{dr^2} + \left[-\frac{e^2}{4\pi\varepsilon_0\,r} + \frac{\hbar^2\,l(l+1)}{2mr^2}\right]u = E\,u, \qquad u = rR`,
            note: 'The radial equation: a one-dimensional problem with an extra centrifugal wall for l > 0.' },
          { tex: String.raw`E_n = -\frac{m e^4}{2\,(4\pi\varepsilon_0)^2\hbar^2}\,\frac{1}{n^2} = -\frac{13.606\ \text{eV}}{n^2}`,
            note: 'The allowed energies depend on n only.' },
          { tex: String.raw`a_0 = \frac{4\pi\varepsilon_0\hbar^2}{m e^2} = 52.9\ \text{pm}, \qquad \langle r\rangle = \frac{a_0}{2}\left[3n^2 - l(l+1)\right]`,
            note: 'The Bohr radius sets the size of the atom. The mean radius grows as n².' },
          { tex: String.raw`\hbar\omega = E_{n} - E_{n'}, \qquad \Delta l = \pm 1`,
            note: 'Light is sent out at the beat frequency of two states, and only if l changes by one.' }
        ],
        derive: [
          String.raw`One electron feels the potential \(V = -e^2/(4\pi\varepsilon_0 r)\) of the proton. States of fixed energy solve the time-independent equation above.`,
          String.raw`\(V\) depends on \(r\) only, so angular momentum is conserved and the equation separates: \(\psi = R(r)\,Y_{lm}(\theta,\varphi)\). The angular part is the same for every central force: spherical harmonics, with \(L^2 = \hbar^2 l(l+1)\) and \(L_z = \hbar m\).`,
          String.raw`With \(u = rR\) the radial part becomes a one-dimensional Schrödinger equation. The extra term \(\hbar^2 l(l+1)/(2mr^2)\) is a centrifugal wall. It keeps the electron away from the nucleus when \(l > 0\), so only s states are non-zero at \(r = 0\).`,
          String.raw`Far out, \(u \sim e^{-\kappa r}\). Near the nucleus, \(u \sim r^{l+1}\). In between \(u\) is a polynomial times these. The polynomial ends, and \(\psi\) stays finite, only if \(E = -13.6\ \text{eV}/n^2\) with a whole number \(n \ge l+1\). That is why energy is quantised.`,
          String.raw`The polynomial has \(n-l-1\) zeros: spherical shells where the cloud is empty. The angular part has \(l\) nodal planes or cones. Together there are always \(n-1\) nodes. In a state with \(m \neq 0\) only \(l-|m|\) of the angular ones show in the cloud; the other \(|m|\) sit in the phase \(e^{im\varphi}\), which \(|\psi|^2\) does not show.`,
          String.raw`The energy does not depend on \(l\) or \(m\). For each \(n\) there are \(\sum_{l=0}^{n-1}(2l+1) = n^2\) states, and \(2n^2\) with the two spin directions.`,
          String.raw`In one stationary state \(|\psi|^2\) does not change in time, so the atom does not radiate. In a mix \(\left(\psi_{1s} + \psi_{nlm}e^{-i\omega t}\right)/\sqrt2\) the cross term swings at \(\omega = (E_n - E_1)/\hbar\). For 1s + 2p the centre of charge moves up and down: an antenna that sends out the 121.6 nm line. For 1s + 2s the cloud only breathes, there is no dipole and no light: \(\Delta l = \pm 1\).`,
          String.raw`On the island each dot is one random draw from \(|\psi|^2\), the scale bar changes with \(n\), and the swing is shown about \(6\times10^{15}\) times slower than the real \(2.47\times10^{15}\) Hz of the 1s–2p beat.`
        ],
        tryIt: [
          'Pick 2s and push the cut slider to 1. Expected: a blue core inside a coral shell, with an empty gap between them at r = 2 a₀. That gap is the one radial node, n − l − 1 = 1.',
          'Step through 3s, 3p (m = 0) and 3d (m = 0). Expected: the energy stays −1.512 eV. Radial nodes go 2, 1, 0 while angular nodes go 0, 1, 2: always n − 1 = 2 in total.',
          'Pick 2p (m = 0) and switch on the mix. Expected: the brightness swings between the upper and the lower lobe. The charge moves up and down like an antenna. The readout gives its light: 121.6 nm.',
          'Keep the mix on and pick 2s. Expected: the cloud breathes in and out but its centre never moves. No dipole, so no light: 2s to 1s is a forbidden line.'
        ],
        facts: [
          'The red H-alpha line of the Balmer series, from n = 3 to n = 2, is at 656.3 nm.',
          'The 21 cm line of hydrogen, at 1420.4 MHz, comes from the electron\'s spin flipping against the proton\'s. Radio telescopes use it to map hydrogen across the galaxy.',
          'The fine-structure constant α ≈ 1/137 sets the electron\'s speed in the 1s state: about c/137.',
          'The 2p state lives 1.6 ns before it emits. The 2s state cannot emit one photon and lives about 0.12 s.'
        ],
        refs: [
          'Griffiths, Introduction to Quantum Mechanics, chapter 4',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, volume III, chapter 19',
          'Sakurai and Napolitano, Modern Quantum Mechanics'
        ],
        hood: {
          model: String.raw`The exact bound states of the Coulomb problem without relativity, \(\psi_{nlm} = R_{nl}(r)\,Y_{lm}(\theta,\varphi)\), coded as closed forms for ten states up to 4f. Each dot is one independent draw from \(|\psi|^2\); the cloud is 24,000 dots. Mixing shows \(|\psi_{1s}+\psi_{nlm}e^{-i\omega t}|^2/2\). Nothing is solved numerically and nothing moves by an equation of motion: the dots picture a probability, not a path.`,
          method: String.raw`Radius: the inverse of a cumulative table of \(r^2R^2\) (1,024 trapezoid steps out to 12, 28, 48 or 72 \(a_0\) for \(n\) = 1 to 4), cut at the 99.5th percentile. \(\cos\theta\): rejection sampling against the largest value of \(|Y_{lm}|^2\). φ: uniform. 4,000 dots are added per frame until the cloud is full. With mixing on, every second dot is drawn from the 1s density, so the cloud samples the time average, and each dot's brightness is multiplied by \(1+q\cos(m\varphi-\omega t)\) with \(q = 2\psi_1\psi_2/(\psi_1^2+\psi_2^2)\), the exact ratio of the density now to its average. Randomness: Math.random.`,
          observables: String.raw`Energy: \(-13.606/n^2\) eV. Mean radius: the closed form \([3n^2-l(l+1)]/2\) in \(a_0\), not an average over the dots. Nodes: \(n-l-1\) shells and \(l-|m|\) cones or planes, from the quantum numbers. States with this energy: \(n^2\). Light of the \(n \to 1\) line: \(91.1763/(1-1/n^2)\) nm, marked forbidden unless \(l = 1\). The graph is \(r^2R_{nl}^2\) on 240 points; "most likely r" is its largest grid value, good to one part in 240 of the range shown.`,
          units: String.raw`Lengths are in Bohr radii, \(a_0 = 52.9177\) pm; the cloud is rescaled so that 99.5 % of it lies within 2.6 m, and the scale bar changes with the state. The energy uses the Rydberg for an infinitely heavy proton, 13.606 eV; the wavelengths use hydrogen's measured series limit, 91.1763 nm, which includes the proton's recoil, a difference of 0.05 %. The beat of the mix is slowed about \(6\times10^{15}\) times (2.6 rad/s for 1s + 2p). The slow turning of the cloud, 0.15 rad/s, is only for viewing.`,
          limits: String.raw`No spin, no relativity, no quantum electrodynamics: the fine structure (\(4.5\times10^{-5}\) eV between the two 2p levels), the Lamb shift and the 21 cm splitting are all absent, and states of equal \(n\) are exactly degenerate. The mix swings for ever, while a real 2p state decays in 1.6 ns; the emitted light is not shown. The colours give the sign of \(R\cdot\Theta\) only: for \(m \ne 0\) the phase \(e^{im\varphi}\) is not shown. One electron, so no shielding: these shapes are only a first guide to heavier atoms.`,
          open: String.raw`Hydrogen is still the sharpest test of quantum electrodynamics. The 1S–2S frequency is measured to 4 parts in \(10^{15}\) (Parthey and others 2011). Muonic hydrogen gave a proton radius 4 % smaller than the value accepted at the time (Pohl and others 2010); later measurements with electrons moved toward the smaller value, but not all agree. Antihydrogen now has its 1S–2S line measured to 2 parts in \(10^{12}\) (ALPHA 2018), with no difference from hydrogen so far.`,
          primary: [
            'Bohr, Philosophical Magazine 26, 1 (1913)',
            'Schrödinger, Annalen der Physik 384, 361 (1926)',
            'Pohl and others, Nature 466, 213 (2010)',
            'Parthey and others, Physical Review Letters 107, 203001 (2011)',
            'ALPHA Collaboration (Ahmadi and others), Nature 557, 71 (2018)'
          ]
        }
      },
      data: function () {
        var R = rowsOf(24, NCV, 2);
        for (var i = 0; i < NCV; i++) { R[i][0] = curveR[i]; R[i][1] = curveP[i]; }
        return { title: 'Where the electron sits in radius', cols: ['r (a0)', 'r^2 R^2 (1/a0)'], rows: R };
      }
    });
  })();
})();
