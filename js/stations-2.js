(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;
  var TXT = '#e8ecf4', DIM = 'rgba(232, 236, 244, 0.4)';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function fmt(x, d) {
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');   // true minus sign, as in the other station files
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.value; });
    return o;
  }

  // A flat ruler along X: one strip, one instanced set of ticks every `step` metres, and a label
  // wherever text(x) returns a string. Labelled ticks are longer.
  function ruler(parent, xa, xb, y, z, step, text) {
    var strip = box(xb - xa + 0.12, 0.03, 0.18, PW.mat(C.slate, { rough: 0.8, emissive: 0.2 }));
    strip.position.set((xa + xb) / 2, y, z);
    parent.add(strip);
    var count = Math.round((xb - xa) / step) + 1;
    var ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.02, 1), PW.mat(C.paper, { emissive: 0.7 }), count);
    var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ps = new THREE.Vector3(), sc = new THREE.Vector3();
    for (var i = 0; i < count; i++) {
      var x = xa + i * step, str = text(Math.round(x * 100) / 100);
      m4.compose(ps.set(x, y + 0.02, z), q, sc.set(1, 1, str ? 0.18 : 0.09));
      ticks.setMatrixAt(i, m4);
      if (str) {
        var lab = PW.label(str, { h: 0.2 });
        lab.position.set(x, y + 0.1, z + 0.3);
        parent.add(lab);
      }
    }
    ticks.frustumCulled = false;
    parent.add(ticks);
  }

  // Graph helpers. `ax` comes from PW.axes; its corner order is not assumed.
  function legend(ctx, ax, items, right) {
    var left = Math.min(ax.x0, ax.x1), rgt = Math.max(ax.x0, ax.x1), top = Math.min(ax.y0, ax.y1);
    ctx.save();
    ctx.font = '10.5px "Inter", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (var i = 0; i < items.length; i++) {
      var y = top + 11 + i * 14;
      var x = right ? rgt - 26 - ctx.measureText(items[i][1]).width : left + 8;
      ctx.fillStyle = items[i][0];
      ctx.fillRect(x, y - 1.5, 12, 3);
      ctx.fillStyle = TXT;
      ctx.fillText(items[i][1], x + 17, y);
    }
    ctx.restore();
  }
  function seg(ctx, x0, y0, x1, y1, color, width, dash) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  // Rows for data(): the same row arrays are refilled on every call, one store per island.
  var tables = {};
  function table(key, n, each) {
    var store = tables[key] || (tables[key] = []);
    for (var i = 0; i < n; i++) each(i, store[i] || (store[i] = []));
    store.length = n;
    return store;
  }
  function rd(x) { return Math.round(x * 1e5) / 1e5; }

  // ───────────────────────── 5. Momentum ─────────────────────────
  (function () {
    var M1 = 1;                 // kg, amber cart
    var TRACK = 5.5;            // m, half length of the track
    var RAIL_Y = 0.2;           // m, top of the rails
    var WHEEL_R = 0.13, AXLE_Y = WHEEL_R * 1.2;
    var BASE_LEN = 0.9, BASE_H = 0.42;
    var K_ARROW = 0.45;         // m of arrow per kg·m/s
    var K_BAR = 0.8;            // m of bar per kg·m/s
    var BAR_X0 = -0.6, BAR_Y = 3.2;
    var TIE_N = 12, TIE_SP = (TRACK * 2 - 0.9) / (TIE_N - 1);
    var T_MAX = 6;              // s, longest run before the carts start again
    // Positions and velocities are always kept in the lab frame; the centre-of-mass view only shifts the drawing.
    var s = { x1: 0, v1: 0, x2: 0, v2: 0, m2: 1, e: 0, speed: 0, T: 0, endT: -1, ke0: 0, tHit: -1 };
    // For the quest: the amber cart's speed after the last crash, as a share of its speed before (negative = it
    // bounced back). It outlives the automatic re-runs and is cleared only when the island is reset.
    var latch = { r: 0 };
    var cartA, cartB, arrA, arrB, barA, barB, tick, totalLabel, massA, massB, momA, momB, ties, cmMark, frameLabel;
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var gx = new Float32Array(4), gy = new Float32Array(4);

    // For the Sweep view. A sweep reads each row 4 s into a run. The rows that change in the crash (amber, blue,
    // energy lost) are results only if that moment falls after the crash and before the carts start again:
    // true when it does so, with 0.1 s to spare, for the set-up given.
    function after4(m2, e, v1, cm) {
      var tc = (4.6 - 0.45 - 0.45 * Math.sqrt(m2)) / v1;                 // s, the crash: gap between the carts' faces / closing speed
      var x1 = -3.4 + v1 * tc, x2 = 1.2, sum = M1 + m2;
      var u1 = (M1 - m2 * e) * v1 / sum, u2 = M1 * (1 + e) * v1 / sum;   // speeds after the crash, as update() sets them
      if (cm) { var xc = (M1 * x1 + m2 * x2) / sum, V = M1 * v1 / sum; x1 -= xc; x2 -= xc; u1 -= V; u2 -= V; }
      function out(x, u) { return u > 1e-9 ? (TRACK - x) / u : u < -1e-9 ? (TRACK + x) / -u : Infinity; }
      var again = Math.min(T_MAX, tc + Math.min(out(x1, u1), out(x2, u2)) + 1.5);   // s, when the carts start again
      return tc < 3.9 && again > 4.1;
    }
    // Total momentum (row 2) and the centre of mass (row 4) hold through a run. The other three are offered only
    // where every one of the nine runs of a sweep, along any of the three sliders, is read after its crash.
    function sweepRows(p) {
      var all = true, cm = !!p.cm, i, f;
      for (i = 0; i < 9 && all; i++) {
        f = i / 8;
        all = after4(0.5 + 4.5 * f, p.e, p.v1, cm) && after4(p.m2, f, p.v1, cm) && after4(p.m2, p.e, 1 + 3 * f, cm);
      }
      return all ? [0, 1, 2, 3, 4] : [2, 4];
    }

    var controls = [
      { key: 'm2', label: 'Mass of the blue cart', plain: 'How heavy the blue cart is', lvl: 1, min: 0.5, max: 5, hardMin: 0.1, hardMax: 20, step: 0.5, value: 2, unit: 'kg' },
      { key: 'e', label: 'Bounce (0 sticks, 1 springs)', plain: 'Bounciness', lvl: 1, min: 0, max: 1, step: 0.05, value: 0.8, unit: '' },
      { key: 'v1', label: 'Speed of the amber cart', lvl: 2, min: 1, max: 4, hardMax: 10, step: 0.5, value: 2.5, unit: 'm/s' },
      { key: 'cm', label: 'Ride with the centre of mass', plain: 'Ride along with the white marker', lvl: 2, type: 'toggle', value: false }
    ];

    function makeCart(hex) {
      var grp = new THREE.Group();
      var body = box(BASE_LEN, BASE_H, 0.62, PW.mat(hex, { emissive: 0.25, rough: 0.5 }));
      grp.add(body);
      var wg = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.08, 14);
      wg.rotateX(Math.PI / 2);
      var wm = PW.mat(C.ink, { rough: 0.8 });
      var wheels = [];
      for (var i = 0; i < 4; i++) { var w = new THREE.Mesh(wg, wm); grp.add(w); wheels.push(w); }
      grp.userData = { body: body, wheels: wheels, half: BASE_LEN / 2, top: AXLE_Y + BASE_H };
      sizeCart(grp, 1);
      grp.position.y = RAIL_Y;
      return grp;
    }

    // Side area of the body is proportional to mass: length and height scale with k = sqrt(m).
    function sizeCart(grp, k) {
      var u = grp.userData, len = BASE_LEN * k, h = BASE_H * k;
      u.body.scale.set(k, k, 1);
      u.body.position.y = AXLE_Y + h / 2;
      for (var i = 0; i < 4; i++) {
        u.wheels[i].position.set((i < 2 ? -1 : 1) * len * 0.32, WHEEL_R, (i % 2 ? 1 : -1) * 0.36);
      }
      u.half = len / 2;
      u.top = AXLE_Y + h;
    }

    function setBar(bar, from, len) {
      var a = Math.abs(len);
      bar.visible = a > 0.004;
      if (!bar.visible) return;
      bar.scale.x = a;
      bar.position.x = from + len / 2;
    }

    function xcm() { return (M1 * s.x1 + s.m2 * s.x2) / (M1 + s.m2); }
    function vcm() { return (M1 * s.v1 + s.m2 * s.v2) / (M1 + s.m2); }
    function kin(a, b) { return 0.5 * M1 * a * a + 0.5 * s.m2 * b * b; }

    function draw(cm) {
      var xc = xcm(), off = cm ? xc : 0, dv = cm ? vcm() : 0;
      var p1 = M1 * (s.v1 - dv), p2 = s.m2 * (s.v2 - dv);
      var xa = s.x1 - off, xb = s.x2 - off;
      var ua = cartA.userData, ub = cartB.userData;
      cartA.position.x = xa;
      cartB.position.x = xb;
      cartA.visible = Math.abs(xa) < TRACK + 0.2;
      cartB.visible = Math.abs(xb) < TRACK + 0.2;
      arrA.setVec(o.set(xa, RAIL_Y + ua.top + 0.3, 0), v.set(cartA.visible ? p1 * K_ARROW : 0, 0, 0));
      arrB.setVec(o.set(xb, RAIL_Y + ub.top + 0.3, 0), v.set(cartB.visible ? p2 * K_ARROW : 0, 0, 0));
      massA.visible = momA.visible = cartA.visible;
      massB.visible = momB.visible = cartB.visible;
      massA.position.set(xa, RAIL_Y + ua.top + 0.7, 0);
      massB.position.set(xb, RAIL_Y + ub.top + 0.7, 0);
      momA.position.set(xa, RAIL_Y + ua.top + 1.02, 0);
      momB.position.set(xb, RAIL_Y + ub.top + 1.02, 0);
      setText(momA, 'p₁ ' + fmt(p1));
      setText(momB, 'p₂ ' + fmt(p2));
      // The centre of mass glides at one speed in the lab and stands still in its own frame.
      cmMark.position.x = xc - off;
      cmMark.visible = Math.abs(xc - off) < TRACK;
      // In the centre-of-mass frame the ground runs backward: slide the ties, wrapped by one spacing.
      ties.position.x = cm ? -(xc - TIE_SP * Math.round(xc / TIE_SP)) : 0;
      // Stacked bars: amber starts at BAR_X0, blue starts where amber ends; the blue end marks the total.
      setBar(barA, BAR_X0, p1 * K_BAR);
      setBar(barB, BAR_X0 + p1 * K_BAR, p2 * K_BAR);
      tick.position.x = BAR_X0 + (cm ? 0 : M1 * s.speed * K_BAR);
      setText(totalLabel, 'Total momentum ' + fmt(p1 + p2) + ' kg·m/s');
      setText(frameLabel, cm ? 'Centre-of-mass frame' : 'Lab frame');
    }

    function reset(p) {
      s.m2 = p.m2; s.e = p.e; s.speed = p.v1;
      sizeCart(cartB, Math.sqrt(p.m2));
      s.x1 = -3.4; s.v1 = p.v1;
      s.x2 = 1.2; s.v2 = 0;
      s.T = 0; s.endT = -1; s.tHit = -1;
      s.ke0 = 0.5 * M1 * p.v1 * p.v1;
      setText(massB, fmt(p.m2, 1) + ' kg');
      draw(!!p.cm);
    }

    PW.addStation({
      n: 5,
      title: 'Momentum',
      tagline: 'What a crash keeps',
      hook: 'A small cart hits a big, springy one. Does it bounce back?',
      quest: [
        { ask: 'Make the amber cart keep rolling forward after the crash.',
          done: function () { return latch.r > 0.05; },
          win: 'Against a light cart, or with a dull bounce, the amber cart keeps going forward.' },
        { ask: 'Now make it bounce back at more than half its speed.',
          done: function () { return latch.r < -0.5; },
          win: 'A heavy, springy cart throws the small one back. Yet the two bars together always reach the same white mark.' }
      ],
      bet: {
        options: ['Yes, it bounces back', 'No, it pushes through', 'Both carts stop dead'],
        right: 0,
        miss: 'Many expect the moving cart to shove the big one along and keep going. A heavy, springy cart throws it back instead.'
      },
      notYet: 'Real balls bounce less the harder they hit. Here a cart keeps the same bounciness at every speed.',
      sweep: { rows: sweepRows },
      tasks: [
        // Conservation, anchor and scale. Carts that stick share the amber cart's momentum: v = m₁·v₁ / (m₁ + m₂).
        // Anchor: Bounce 0, 3 m/s into the 2 kg cart, 3 kg·m/s over 3 kg = 1 m/s. Then only the blue cart's mass
        // changes: 5 kg (0.5 m/s), 0.5 kg (2 m/s), 4 kg (0.6 m/s); at each the two wrong models below and the right
        // answer lie more than 10 % apart (at 1 kg they would not: 2 and 2.12 m/s). Judged by the run: the value is the blue
        // cart's speed after this run's crash (null until the carts have met), 0.5, 2 and 0.6 m/s.
        { text: 'Bounce 0: the 1 kg amber cart, at 3 m/s, sticks to the 2 kg blue cart. They roll on at 1 m/s. Change one thing, as below: how fast?',
          hint: 'Nothing outside pushes on the pair, so the total momentum is the same before and after. Ask what mass now shares it.',
          guess: { unit: 'm/s', tol: 0.1,
                   from: { m2: 2, e: 0, v1: 3, cm: false },
                   value: function (p) { return p.e === 0 && s.e === 0 && s.m2 === p.m2 && s.speed === p.v1 && s.tHit >= 0 ? s.v2 : null; },
                   then: [
                     { m2: 5, e: 0, v1: 3, cm: false },
                     { m2: 0.5, e: 0, v1: 3, cm: false },
                     { m2: 4, e: 0, v1: 3, cm: false }
                   ],
                   how: 'Total momentum stays 3 kg·m/s. After sticking, both carts share it: 3 divided by their total mass. With the 5 kg cart: 3 / 6 = 0.5 m/s.',
                   wrong: [
                     // The speed as one over the blue cart's mass alone: from 1 m/s at 2 kg, (2 kg)/m₂.
                     { value: function (p) { return p.e === 0 && p.m2 !== 2 ? M1 * p.v1 / (M1 + 2) * 2 / p.m2 : null; },
                       say: 'That scales the speed with one over the blue cart’s mass alone. The amber cart rides along too: both masses share the momentum.' },
                     // All the momentum given to the blue cart alone: 3 kg·m/s over m₂.
                     { value: function (p) { return p.e === 0 ? M1 * p.v1 / p.m2 : null; },
                       say: 'That gives all the momentum to the blue cart alone. The amber cart rides along too: divide by the mass of both.' },
                     // Moving energy kept instead of momentum: ½·m₁·v₁² = ½·(m₁ + m₂)·v².
                     { value: function (p) { return p.e === 0 ? p.v1 * Math.sqrt(M1 / (M1 + p.m2)) : null; },
                       say: 'That keeps the moving energy the same. A sticking crash turns part of it into heat; only the momentum is kept.' }
                   ] } },
        // Boundary between the two quest steps (rolls on, bounces back): the amber cart stops dead when
        // v₁' = (m₁ − m₂·e)·v₁ / (m₁ + m₂) = 0, that is m₂·e = 1 kg. On the sliders' grid above 1 kg: 2 kg with 0.5,
        // 2.5 kg with 0.4, 4 kg with 0.25, 5 kg with 0.2. Judged on the crash itself: latch.r is the amber cart's speed
        // after it as a share of its speed before.
        { text: 'Set Mass of the blue cart above 1 kg. Find a setting of Bounce (0 sticks, 1 springs) at which the amber cart stops dead after the crash.',
          hint: 'With a 1 kg blue cart and Bounce 1 the amber cart stops. A heavier blue cart throws it back: what must then give?',
          done: function () { return s.m2 > 1 && s.tHit >= 0 && Math.abs(latch.r) < 0.01; },
          // The answer is Bounce = 1 kg / mass. The Bounce slider moves in steps of 0.05, so some masses have no step
          // that does it (3 kg would need 0.333).
          none: function (p) {
            var k = 1 / p.m2 / 0.05;
            return !(p.m2 > 1) ? 'Mass of the blue cart is not above 1 kg: this crash does not count.'
              : Math.abs(k - Math.round(k)) > 1e-6 ? 'With this mass, no step of the Bounce slider stops the amber cart exactly. Try another mass.' : null;
          },
          at: { m2: 2, e: 0.5 },
          say: 'The amber cart stops when the blue cart’s mass in kilograms times the bounce is 1. A duller bounce and it rolls on; a springier one throws it back.' }
      ],
      why: {
        q: 'The 1 kg amber cart brings 2.50 kg·m/s to the 2 kg blue cart (Bounce 0.8). Afterwards the blue cart alone carries 3.00 kg·m/s. How can it carry more than there was?',
        options: [
          'The springy bounce adds momentum to the pair',
          'The amber cart handed over all it had, and more',
          'The amber cart now has −0.50: backward counts as minus'
        ],
        answer: 2,
        because: [
          'A bounce adds none: the carts push each other equally hard, in opposite directions. The total reads 2.50 before and after.',
          'True, but how can it give more than it had? Because momentum has a direction: rolling backward, the amber cart now holds −0.50.',
          'Yes. Momentum has a direction. 3.00 forward and 0.50 backward make 2.50, the same total as before the crash.'
        ]
      },
      explore: {
        title: 'Crashes',
        text: 'Watch the two arrows. In the crash the amber cart hands some of its motion to the blue cart, yet the two bars together always reach the same mark. A heavy, bouncy blue cart throws the amber one back. A light one lets it through.'
      },
      level: 'First-year university',
      law: 'm₁·v₁ + m₂·v₂ stays the same',
      text: 'Watch the two arrows. In the crash the amber cart hands momentum to the blue cart, yet the two bars always reach the same mark. The white marker is the centre of mass: it glides on at one steady speed. Ride with it and the crash looks symmetric.',
      controls: controls,
      build: function (g) {
        var railMat = PW.mat(C.steel, { metal: 0.6, rough: 0.35 });
        var tieMat = PW.mat(C.ink, { rough: 0.9 });
        for (var z = -1; z <= 1; z += 2) {
          var rail = box(TRACK * 2, 0.08, 0.07, railMat);
          rail.position.set(0, RAIL_Y - 0.04, z * 0.36);
          g.add(rail);
        }
        ties = new THREE.Group();
        for (var i = 0; i < TIE_N; i++) {
          var tie = box(0.14, 0.06, 1.05, tieMat);
          tie.position.set(-TRACK + 0.45 + i * TIE_SP, 0.09, 0);
          ties.add(tie);
        }
        g.add(ties);
        // The observer's ruler: zero is the middle of the track in the lab, the centre of mass when you ride with it.
        var nKids = g.children.length;
        ruler(g, -5, 5, 0.03, 1.1, 1, function (x) { return x % 2 ? '' : x === 4 ? '4 m' : String(x); });
        this.voyageStands = g.children.slice(nKids);         // voyage: the floor ruler needs the ground

        cartA = makeCart(C.amber);
        cartB = makeCart(C.sky);
        g.add(cartA, cartB);
        this.anchors = { cartA: cartA, cartB: cartB };       // voyage: what travels on
        arrA = PW.arrow(C.amber);
        arrB = PW.arrow(C.sky);
        g.add(arrA, arrB);
        massA = PW.label('1.0 kg', { h: 0.28 });
        massB = PW.label('2.0 kg', { h: 0.28 });
        momA = PW.label('p₁', { h: 0.26, color: PW.css(C.amber) });
        momB = PW.label('p₂', { h: 0.26, color: PW.css(C.sky) });
        g.add(massA, massB, momA, momB);

        cmMark = new THREE.Group();
        var gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13), PW.mat(C.white, { emissive: 0.9 }));
        gem.position.set(0, 0.44, 0.74);
        var stem = box(0.025, 0.32, 0.025, PW.mat(C.white, { emissive: 0.6 }));
        stem.position.set(0, 0.16, 0.74);
        var cmLabel = PW.label('centre of mass', { h: 0.2 });
        cmLabel.position.set(0, 0.74, 0.74);
        cmMark.add(gem, stem, cmLabel);
        g.add(cmMark);
        this.anchors.cm = gem;

        barA = box(1, 0.16, 0.16, PW.mat(C.amber, { emissive: 0.6 }));
        barB = box(1, 0.16, 0.16, PW.mat(C.sky, { emissive: 0.6 }));
        barA.position.set(0, BAR_Y, 0);
        barB.position.set(0, BAR_Y - 0.22, 0);
        g.add(barA, barB);
        this.anchors.barA = barA;
        var zero = box(0.04, 0.62, 0.05, PW.mat(C.steel, { emissive: 0.4 }));
        zero.position.set(BAR_X0, BAR_Y - 0.11, 0);
        g.add(zero);
        var zeroLabel = PW.label('0', { h: 0.2 });
        zeroLabel.position.set(BAR_X0, BAR_Y - 0.58, 0);
        g.add(zeroLabel);
        tick = box(0.05, 0.74, 0.06, PW.mat(C.white, { emissive: 0.9 }));
        tick.position.set(BAR_X0, BAR_Y - 0.11, 0);
        g.add(tick);
        totalLabel = PW.label('Total momentum', { h: 0.34 });
        totalLabel.position.set(0.4, BAR_Y + 0.62, 0);
        g.add(totalLabel);
        frameLabel = PW.label('Lab frame', { h: 0.3, color: PW.css(C.mint) });
        frameLabel.position.set(0.4, BAR_Y + 1.15, 0);
        g.add(frameLabel);

        reset(defaults(controls));
      },
      reset: function (p) { latch.r = 0; reset(p); },
      update: function (dt, p) {
        if (p.m2 !== s.m2 || p.e !== s.e || p.v1 !== s.speed) { reset(p); return; }
        var cm = !!p.cm;
        var hA = cartA.userData.half, hB = cartB.userData.half;
        var gap = (s.x2 - hB) - (s.x1 + hA), closing = s.v1 - s.v2, rest = dt;
        if (s.tHit < 0 && closing > 0 && gap <= closing * dt) {
          // Move exactly to the moment of contact, swap momentum, then finish the frame.
          var tc = Math.max(0, gap / closing);
          s.x1 += s.v1 * tc;
          s.x2 += s.v2 * tc;
          var u1 = s.v1, u2 = s.v2, tot = M1 * u1 + s.m2 * u2, sum = M1 + s.m2;
          s.v1 = (tot - s.m2 * s.e * (u1 - u2)) / sum;
          s.v2 = (tot + M1 * s.e * (u1 - u2)) / sum;
          s.tHit = s.T + tc;
          latch.r = u1 > 0 ? s.v1 / u1 : 0;
          rest = dt - tc;
        }
        s.x1 += s.v1 * rest;
        s.x2 += s.v2 * rest;
        s.T += dt;
        var off = cm ? xcm() : 0;
        if (s.endT < 0 && (Math.abs(s.x1 - off) > TRACK || Math.abs(s.x2 - off) > TRACK)) s.endT = s.T + 1.5;
        if (s.T > T_MAX || (s.endT >= 0 && s.T > s.endT)) { reset(p); return; }
        draw(cm);
      },
      readoutCore: 3,
      readout: function (p) {
        var cm = !!(p && p.cm), V = vcm(), dv = cm ? V : 0;
        var p1 = M1 * (s.v1 - dv), p2 = s.m2 * (s.v2 - dv);
        return [
          ['Amber cart', fmt(p1) + ' kg·m/s'],
          ['Blue cart', fmt(p2) + ' kg·m/s'],
          ['Total momentum', fmt(p1 + p2) + ' kg·m/s'],
          ['Moving energy lost', fmt(Math.max(0, s.ke0 - kin(s.v1, s.v2))) + ' J'],
          ['Centre of mass', cm ? 'at rest here, ' + fmt(V) + ' m/s in the lab' : fmt(V) + ' m/s']
        ];
      },
      data: function (p) {
        // The four corners of the step lines the graph draws: start, just before the crash, just after, now.
        var cm = !!(p && p.cm), dv = cm ? M1 * s.speed / (M1 + s.m2) : 0;
        var hit = s.tHit >= 0, th = hit ? s.tHit : s.T;
        var b1 = s.speed - dv, b2 = -dv, a1 = hit ? s.v1 - dv : b1, a2 = hit ? s.v2 - dv : b2;
        return {
          title: 'Momentum and energy through the crash, ' + (cm ? 'centre-of-mass frame' : 'lab frame'),
          cols: ['t (s)', 'p amber (kg·m/s)', 'p blue (kg·m/s)', 'total p (kg·m/s)', 'moving energy K (J)'],
          rows: table(5, 4, function (i, r) {
            var u1 = i < 2 ? b1 : a1, u2 = i < 2 ? b2 : a2;
            r[0] = rd(i === 0 ? 0 : i === 3 ? s.T : th);
            r[1] = rd(M1 * u1); r[2] = rd(s.m2 * u2); r[3] = rd(M1 * u1 + s.m2 * u2); r[4] = rd(kin(u1, u2));
          })
        };
      },
      panel: {
        title: 'Momentum and energy through the crash',
        draw: function (ctx, w, h, p) {
          var cm = !!p.cm, M = M1 + s.m2, dv = cm ? M1 * s.speed / M : 0;
          // Before and after, from the sliders: used for the axis range, so the frame holds still.
          var b1 = s.speed - dv, b2 = -dv;
          var f1 = (M1 - s.m2 * s.e) * s.speed / M - dv, f2 = M1 * (1 + s.e) * s.speed / M - dv;
          var hi = Math.max(1, M1 * b1, s.m2 * f2, M1 * b1 + s.m2 * b2, kin(b1, b2));
          var lo = Math.min(0, s.m2 * b2, M1 * f1, s.m2 * f2);
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: T_MAX, ymin: Math.floor(lo * 1.1), ymax: Math.ceil(hi * 1.1),
            xLabel: 'time (s)', yLabel: 'p (kg·m/s), K (J)'
          });
          var hit = s.tHit >= 0, th = hit ? s.tHit : s.T;
          var top = Math.min(ax.y0, ax.y1), bot = Math.max(ax.y0, ax.y1);
          seg(ctx, ax.X(0), ax.Y(0), ax.X(T_MAX), ax.Y(0), DIM, 1);
          if (hit) {
            seg(ctx, ax.X(th), top, ax.X(th), bot, DIM, 1, [3, 3]);
            ctx.save();
            ctx.font = '10.5px "Inter", system-ui, sans-serif';
            ctx.fillStyle = TXT;
            ctx.textAlign = 'left';
            ctx.fillText('crash', ax.X(th) + 4, bot - 6);
            ctx.restore();
          }
          // Velocities are constant apart from the one jump, so each curve is a step drawn from the live state.
          // The energy line is dashed and drawn by hand, because PW.plotLine always draws solid.
          function step(before, after, color, width, dashed) {
            gx[0] = 0; gx[1] = th; gx[2] = th; gx[3] = s.T;
            gy[0] = before; gy[1] = before; gy[2] = hit ? after : before; gy[3] = gy[2];
            if (!dashed) { PW.plotLine(ctx, ax, gx, gy, color, width); return; }
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.setLineDash([5, 3]);
            ctx.beginPath();
            ctx.moveTo(ax.X(gx[0]), ax.Y(gy[0]));
            for (var i = 1; i < 4; i++) ctx.lineTo(ax.X(gx[i]), ax.Y(gy[i]));
            ctx.stroke();
            ctx.restore();
          }
          var a1 = s.v1 - dv, a2 = s.v2 - dv;
          step(kin(b1, b2), kin(a1, a2), PW.css(C.mint), 1.5, true);
          step(M1 * b1, M1 * a1, PW.css(C.amber), 2);
          step(s.m2 * b2, s.m2 * a2, PW.css(C.sky), 2);
          step(M1 * b1 + s.m2 * b2, M1 * a1 + s.m2 * a2, PW.css(C.white), 1.5);
          legend(ctx, ax, [
            [PW.css(C.amber), 'p₁ amber'], [PW.css(C.sky), 'p₂ blue'],
            [PW.css(C.white), 'total p'], [PW.css(C.mint), 'K, moving energy (dashed)']
          ], true);
        }
      },
      deep: {
        hood: {
          model: String.raw`Two carts on one line, no friction. Amber: \(m_1 = 1\) kg, starts at \(x = -3.4\) m with the slider speed. Blue: \(m_2\) from the slider, at rest at \(x = 1.2\) m. They move freely until their faces touch. Then, in one instant, \(v_1' = [P - m_2 e\,(v_1 - v_2)]/M\) and \(v_2' = [P + m_1 e\,(v_1 - v_2)]/M\), with \(P = m_1 v_1 + m_2 v_2\) and \(M = m_1 + m_2\).`,
          method: String.raw`Event-driven, not a force integration. Each frame the carts move at constant velocity, and the frame in which the gap closes is split at the exact contact time. There is at most one crash per run. A run ends 1.5 s after a cart passes ±5.5 m, or after 6 s, and starts again; changing a slider restarts it at once. No random numbers.`,
          observables: String.raw`Momenta are \(m v\) of the live state in the chosen frame: the centre-of-mass view subtracts \(V = P/M\) from both velocities and shifts the drawing, nothing else. "Moving energy lost" is the lab-frame kinetic energy before the crash minus now. The graph is drawn from the live velocities as steps at the crash time.`,
          units: String.raw`SI and real time. Arrows are 0.45 m and bars 0.8 m per kg·m/s. Cart length and height scale with the square root of the mass (0.9 m long at 1 kg), so the side area shows the mass. That is a drawing rule.`,
          limits: String.raw`A real crash lasts milliseconds and its force has a shape; here only the total, the impulse, exists. The bounce number \(e\) is treated as a constant of the pair, but for real bodies it falls as the impact speed rises. No rolling resistance, no rotation, one dimension only.`,
          open: String.raw`Settled. Momentum conservation follows from the laws being the same everywhere in space, and it survives in relativity and in quantum mechanics with a changed formula for momentum. Every collision at a particle collider is checked against it: a visible imbalance is how unseen particles such as neutrinos are inferred.`,
          primary: [
            String.raw`René Descartes, Principia Philosophiae (Amsterdam, 1644): the "quantity of motion" is conserved`,
            String.raw`Christiaan Huygens, De motu corporum ex percussione (written c. 1656; printed in Opuscula Posthuma, Leiden, 1703)`,
            String.raw`Isaac Newton, Philosophiæ Naturalis Principia Mathematica (London, 1687): the third law and the pendulum collision experiments of its Scholium`
          ]
        },
        eqs: [
          { tex: String.raw`\frac{dP}{dt} = F_{12} + F_{21} = 0, \qquad P = m_1 v_1 + m_2 v_2`,
            note: 'The two crash forces are equal and opposite, so the total momentum P never changes.' },
          { tex: String.raw`J = \int_{t_1}^{t_2} F\,dt = \Delta p`,
            note: 'The impulse J is the area under the force–time curve, and it equals the change in momentum.' },
          { tex: String.raw`e = \frac{v_2' - v_1'}{v_1 - v_2}`,
            note: 'The coefficient of restitution e compares the speed of separation with the speed of approach.' },
          { tex: String.raw`v_1' = \frac{P - m_2\,e\,(v_1 - v_2)}{m_1 + m_2}, \qquad v_2' = \frac{P + m_1\,e\,(v_1 - v_2)}{m_1 + m_2}`,
            note: 'Momentum conservation and e together fix both final velocities.' },
          { tex: String.raw`K = \tfrac12 M V_{\mathrm{cm}}^2 + \tfrac12\,\mu\,v_{\mathrm{rel}}^2, \qquad \mu = \frac{m_1 m_2}{m_1 + m_2}`,
            note: 'Kinetic energy splits into motion of the centre of mass plus relative motion with the reduced mass μ.' },
          { tex: String.raw`\Delta K = -\tfrac12\,\mu\,(1 - e^2)\,v_{\mathrm{rel}}^2`,
            note: 'Only the relative part can be lost, and the loss is the same in every frame.' }
        ],
        derive: [
          String.raw`Newton's second law for each cart reads \( dp_1/dt = F_{12} \) and \( dp_2/dt = F_{21} \). Here \( F_{12} \) is the force on cart 1 from cart 2.`,
          String.raw`Newton's third law says \( F_{12} = -F_{21} \) at every instant. Add the two equations: \( d(p_1 + p_2)/dt = 0 \). The total momentum is constant, whatever the crash force looks like.`,
          String.raw`Integrate over the crash, from \( t_1 \) to \( t_2 \): \( \Delta p_1 = \int F_{12}\,dt = J \) and \( \Delta p_2 = -J \). A real crash lasts milliseconds, so the force is huge, but only its time integral matters. This demo makes the crash instant.`,
          String.raw`One equation cannot fix two unknown final velocities. The second comes from the material: \( v_2' - v_1' = e\,(v_1 - v_2) \), with \( e = 1 \) for a perfect spring and \( e = 0 \) when the carts stick.`,
          String.raw`Solve the two linear equations. With \( P = m_1 v_1 + m_2 v_2 \) and \( M = m_1 + m_2 \): \( v_1' = [P - m_2 e (v_1 - v_2)]/M \) and \( v_2' = [P + m_1 e (v_1 - v_2)]/M \).`,
          String.raw`The centre of mass sits at \( X = (m_1 x_1 + m_2 x_2)/M \). Its velocity \( V_{\mathrm{cm}} = P/M \) is constant because \( P \) is. In the frame that moves with it the carts carry momenta \( \pm\mu v_{\mathrm{rel}} \), with \( v_{\mathrm{rel}} = v_1 - v_2 \). The crash multiplies both by \( -e \).`,
          String.raw`Write each velocity as \( V_{\mathrm{cm}} \) plus a part relative to the centre of mass. The kinetic energy becomes \( \tfrac12 M V_{\mathrm{cm}}^2 + \tfrac12 \mu v_{\mathrm{rel}}^2 \). The first term cannot change. The second is multiplied by \( e^2 \), so the loss is \( \tfrac12 \mu (1 - e^2) v_{\mathrm{rel}}^2 \).`
        ],
        tryIt: [
          'Set Bounce to 0. Expected: the carts stick and roll on together at m₁v₁/(m₁ + m₂). With the 2 kg blue cart and 2.5 m/s that is 0.83 m/s, and 2.08 J of moving energy turns to heat.',
          'Set Bounce to 1 and the blue cart to 1 kg. Expected: the amber cart stops dead and the blue cart leaves at the amber cart\'s old speed. No energy is lost.',
          'Set the blue cart to 5 kg and Bounce to 1. Expected: the amber cart bounces back with negative momentum, so the blue cart carries more than the total. The two bars still end on the white mark.',
          'Switch on Ride with the centre of mass. Expected: the carts come in with equal and opposite momentum and leave the same way, so the total stays at zero. The energy lost reads the same as in the lab frame.'
        ],
        facts: [
          'A rocket has nothing to push against in space. It throws exhaust backward and gains the same momentum forward.',
          'Crumple zones and airbags stretch the crash time. The impulse is the same, so the peak force drops.',
          'In 1932 James Chadwick worked out the mass of the neutron from the recoil of hydrogen and nitrogen nuclei, using only momentum and energy conservation.',
          'In this demo the amber cart has mass 1 kg and the crash is instant. The arrows show momentum, not speed.'
        ],
        refs: [
          'Kleppner & Kolenkow, An Introduction to Mechanics',
          'Halliday, Resnick & Walker, Fundamentals of Physics',
          'Taylor, Classical Mechanics'
        ]
      }
    });
  })();

  // ───────────────────────── 6. Orbits ─────────────────────────
  (function () {
    var R0 = 3;                       // m, launch distance
    var GM1 = 18;                     // m³/s², G·M for star mass 1
    var TILT = 20 * Math.PI / 180;    // orbit plane tips toward the camera
    var R_MAX = 8, STAR_R = 0.42;
    var H = 1 / 240;                  // s, fixed integrator step
    var SLOTS = 4, TRI = 12;          // shaded wedges kept on show, triangles per wedge
    var NCONIC = 241, NU = 160;
    // The planet has mass 1 kg, so energy per kg reads as joules and r × v as kg·m²/s.
    var s = {
      x: R0, z: 0, vx: 0, vz: 0, GM: GM1, speed: 1, mass: 1, starR: STAR_R, frame: 0,
      acc: 0, t: 0, ang: 0, lap0: 0, Tm: 0, vFar: 0,
      triSteps: 13, stepIn: 0, on: true, slot: 0, tri: 0, fx: R0, fz: 0, wA: 0, rate: 0
    };
    var el = { r: R0, sp: 0, E: 0, h: 0, ecc: 0, a: R0 };
    // For the quest: the closest the planet has come to the star, and whether it has left on an open path
    // (energy >= 0). Both outlive the automatic relaunches and are cleared only when the island is reset.
    var latch = { minR: Infinity, esc: false };
    // For the tasks. s.vFar is the speed at the step where the swept angle first passes half a turn: the planet is
    // then straight across the star from its launch point (0 until this launch has got there). s.Tm is the timed lap.
    var plane, star, halo, planet, arrG, arrV, lblG, lblV, trail, fan, fanPos, conic, conicPos;
    var nearMark, farMark, nearLabel, farLabel, wedgeLabel;
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var ur = new Float32Array(NU), uu = new Float32Array(NU);
    var hillPts = [], hillOut = { curve: hillPts, ball: R0, level: 0, range: [-1, 1], note: '' };
    for (var hi0 = 0; hi0 < NU; hi0++) hillPts.push([0, 0]);

    var controls = [
      { key: 'speed', label: 'Launch speed', lvl: 1, min: 0.6, max: 1.5, hardMin: 0.2, hardMax: 2, step: 0.01, value: 1.0, unit: '× circle speed' },
      { key: 'mass', label: 'Mass of the star', plain: 'How heavy the star is', lvl: 2, min: 0.5, max: 2, hardMin: 0.1, hardMax: 10, step: 0.1, value: 1, unit: '×' }
    ];

    // Orbital elements from the live state, so every readout follows the integrator.
    function elements() {
      var r = Math.sqrt(s.x * s.x + s.z * s.z), v2 = s.vx * s.vx + s.vz * s.vz;
      el.r = r;
      el.sp = Math.sqrt(v2);
      el.E = 0.5 * v2 - s.GM / r;
      el.h = Math.abs(s.x * s.vz - s.z * s.vx);
      el.ecc = Math.sqrt(Math.max(0, 1 + 2 * el.E * el.h * el.h / (s.GM * s.GM)));
      el.a = el.E < 0 ? -s.GM / (2 * el.E) : Infinity;
      return el;
    }

    function draw() {
      var r = Math.sqrt(s.x * s.x + s.z * s.z);
      planet.position.set(s.x, 0, s.z);
      o.set(s.x, 0, s.z);
      var len = Math.min(2.4, 0.5 * s.GM / (r * r));
      var gx = -s.x / r * len, gz = -s.z / r * len;
      arrG.setVec(o, v.set(gx, 0, gz));
      lblG.position.set(s.x + gx, 0.3, s.z + gz);
      arrV.setVec(o, v.set(s.vx * 0.45, 0, s.vz * 0.45));
      lblV.position.set(s.x + s.vx * 0.45, 0.3, s.z + s.vz * 0.45);
    }

    function clearSlot(slot) {
      var a = fanPos.array, from = slot * TRI * 9, to = from + TRI * 9;
      for (var i = from; i < to; i++) a[i] = 0;
      fanPos.needsUpdate = true;
    }

    // One thin triangle: star, last fan point, planet now.
    function addTri() {
      if (s.tri >= TRI) return;
      var a = fanPos.array, i = (s.slot * TRI + s.tri) * 9;
      a[i] = 0; a[i + 1] = 0; a[i + 2] = 0;
      a[i + 3] = s.fx; a[i + 4] = 0; a[i + 5] = s.fz;
      a[i + 6] = s.x; a[i + 7] = 0; a[i + 8] = s.z;
      s.fx = s.x; s.fz = s.z;
      s.tri++;
      fanPos.needsUpdate = true;
    }

    // The conic Newton predicts for a sideways launch at k × circle speed: r(θ) = k²·R0 / (1 + (k² − 1)·cos θ).
    function setConic(k) {
      var es = k * k - 1, pp = k * k * R0, lim = Math.PI, a = conicPos.array;
      if (es > 0) {
        var c = (pp / R_MAX - 1) / es;
        if (c > -1) lim = Math.acos(Math.min(1, c));
      }
      for (var i = 0; i < NCONIC; i++) {
        var th = -lim + 2 * lim * i / (NCONIC - 1);
        var r = pp / (1 + es * Math.cos(th));
        a[i * 3] = r * Math.cos(th);
        a[i * 3 + 1] = 0;
        a[i * 3 + 2] = -r * Math.sin(th);
      }
      conicPos.needsUpdate = true;
      // Nearest and farthest points lie on the launch axis.
      var q = elements(), rp = pp / (1 + q.ecc), ra = q.ecc < 1 ? pp / (1 - q.ecc) : Infinity;
      var show = q.ecc >= 0.03;
      nearMark.visible = nearLabel.visible = show;
      farMark.visible = farLabel.visible = show && ra <= R_MAX;
      nearMark.position.set(es >= 0 ? R0 : -rp, 0, 0);
      nearLabel.position.set(nearMark.position.x, 0.42, 0);
      setText(nearLabel, 'nearest ' + fmt(rp) + ' m');
      if (farMark.visible) {
        farMark.position.set(es >= 0 ? -ra : R0, 0, 0);
        farLabel.position.set(farMark.position.x, 0.42, 0);
        setText(farLabel, 'farthest ' + fmt(ra) + ' m');
      }
    }

    function launch(p) {
      s.speed = p.speed; s.mass = p.mass;
      s.GM = GM1 * p.mass;
      s.x = R0; s.z = 0;
      s.vx = 0;
      s.vz = -p.speed * Math.sqrt(s.GM / R0);
      s.starR = STAR_R * Math.cbrt(p.mass);
      star.scale.setScalar(s.starR);
      halo.scale.setScalar(s.starR * 1.8);
      s.frame = 0;
      s.acc = 0; s.t = 0; s.ang = 0; s.lap0 = 0; s.Tm = 0; s.vFar = 0;
      // Wedge time: a twelfth of the Kepler period, kept between 0.25 s and 0.8 s; 0.5 s for an open path.
      var q = elements();
      var tau = q.E < 0 ? clamp(TAU * Math.sqrt(q.a * q.a * q.a / s.GM) / 12, 0.25, 0.8) : 0.5;
      s.triSteps = Math.max(1, Math.round(tau / (H * TRI)));
      s.stepIn = 0; s.on = true; s.slot = 0; s.tri = 0; s.fx = s.x; s.fz = s.z; s.wA = 0; s.rate = 0;
      for (var i = 0; i < SLOTS; i++) clearSlot(i);
      setText(wedgeLabel, 'Equal times, equal areas');
      setConic(p.speed);
      trail.clear();
      draw();
    }

    // For the task. The speed the planet is launched with, m/s (as launch() sets it).
    function launchSpeed() { return s.speed * Math.sqrt(s.GM / R0); }
    // The distance of the path straight across the star from the launch point, m: the nearest point for a launch
    // below circle speed, the farthest above it. From the live state, like every readout.
    function across() {
      var q = elements(), pp = q.h * q.h / s.GM;
      return s.speed < 1 ? pp / (1 + q.ecc) : (q.ecc < 1 ? pp / (1 - q.ecc) : Infinity);
    }
    // Why this launch never gets straight across the star, or '' when it does. The limits are those of update().
    function blocked() {
      var q = elements(), d = across();
      if (q.E >= 0) return 'This path is open: the planet leaves and never gets across the star. Launch slower.';
      if (s.speed >= 1 && d > R_MAX) return 'This oval reaches past 8 m, where the island ends: the planet is sent back to its start before it gets across. Launch slower.';
      if (s.speed < 1 && d < s.starR + 0.12) return 'The planet hits the star before it gets across. Launch faster.';
      return '';
    }

    PW.addStation({
      n: 6,
      title: 'Orbits',
      tagline: 'Why planets keep circling',
      hook: 'How fast must a planet go to break free of its star?',
      quest: [
        { ask: 'Launch slower. Make the planet dip closer than 2 m to the star.',
          done: function () { return latch.minR < 2; },
          win: 'Too slow to hold its circle, the planet falls closer, speeds up, whips round and climbs back out.' },
        { ask: 'Now launch it so fast that it leaves and never comes back.',
          done: function () { return latch.esc; },
          win: 'Above about 1.4 times the circle speed, the star can never pull it back. It is free.' }
      ],
      bet: {
        options: ['Just over circle speed', '1.4 times circle speed', 'Twice circle speed'],
        right: 1,
        miss: 'Many guess it needs double the speed. Already at about 1.4 times the circle speed, the star can never pull it back.'
      },
      notYet: 'Here every oval closes on itself. Mercury’s real orbit slowly turns, and a sliver of that turning defies Newton’s gravity.',
      notYetAt: 22,
      // Rows that are results: the energy and angular momentum of the launch (row 3) and the area swept per second
      // (row 4) hold through a run. "Distance, speed" (row 1) is one moment of the orbit.
      sweep: { rows: [3, 4] },
      tasks: [
        // Equal areas at the two ends of the oval: distance × speed is the same at launch and straight across the star.
        // Run form: the learner picks the oval. At lock-in the run waits at launch, so the screen shows the launch
        // distance and speed and the white dot's distance, never the speed across. `at`: 0.82 puts the dot half as far
        // (nearest 1.52 m, launch 2.01 m/s, across 3.97 m/s).
        { text: 'The planet starts 3 m from the star, at the speed on the readout. Straight across the star, a white dot gives its distance there. Predict its speed there.',
          hint: 'At the nearest and the farthest point, distance times speed is the same. Compare the two distances.',
          at: { speed: 0.82 },
          guess: { unit: 'm/s', tol: 0.1,
            value: function () { return s.vFar > 0 ? s.vFar : null; },
            how: 'Equal areas: distance times speed is the same at both ends of the oval. A dot half as far means twice the speed; twice as far, half the speed.',
            wrong: [
              { value: function () { return launchSpeed(); },
                say: 'That is the launch speed again. The planet does not keep its speed all the way round: distance times speed is what stays the same.' },
              { value: function () { var d = R0 / across(); return launchSpeed() * d * d; },
                say: 'That scales the speed with the distance squared. The pull goes as the square; between these two points the speed goes as one over the distance.' }
            ],
            ready: function () {
              return blocked() || (elements().ecc < 0.15
                ? 'That is a circle, or close to one: the speed hardly changes. Set Launch speed to 0.92 or less, or to 1.08 or more.' : null);
            },
            none: function () { return s.vFar > 0 ? null : (blocked() || null); } } }
      ],
      why: {
        q: 'Launched at 0.80 × circle speed, the planet moves at 1.96 m/s out at 3 m and at 4.16 m/s at its nearest, 1.41 m. Why is it fastest nearest the star?',
        options: [
          'It fell inward, and falling trades height for speed',
          'The pull is strongest there, and a strong pull means speed',
          'The star gives it extra energy as it swings round'
        ],
        answer: 0,
        because: [
          'Yes. On the way in the pull points partly along the motion and speeds the planet up. On the way out it points against the motion and slows it.',
          'Strongest, yes, but a pull changes speed; it does not set it. Just past the nearest point the pull is still near its strongest, and the planet is already slowing.',
          'The star adds no energy: the planet comes back to 3 m at the very speed it left with. It trades height for speed, like a ball in a dip.'
        ]
      },
      level: 'First-year university',
      law: 'F = G·M·m / r²',
      text: 'The star pulls the planet inward (violet arrow) while the planet keeps moving sideways (mint arrow). The shaded wedges each take the same time, and each has the same area. Launch slower and the planet dips close; launch faster and it swings wide or leaves for good.',
      controls: controls,
      build: function (g) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8), PW.mat(C.steel, { opacity: 0.5 }));
        post.position.set(0, 1.3, 0);
        g.add(post);

        plane = new THREE.Group();
        plane.position.set(0, 2.6, 0);
        plane.rotation.x = TILT;
        g.add(plane);

        star = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), PW.mat(C.amber, { emissive: 1, rough: 0.4 }));
        halo = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), new THREE.MeshBasicMaterial({
          color: C.amber, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending
        }));
        plane.add(star, halo);

        var pts = [], i;
        for (i = 0; i < 72; i++) {
          var a = i / 72 * TAU;
          pts.push(new THREE.Vector3(Math.cos(a) * R0, 0, Math.sin(a) * R0));
        }
        var ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.45 }));
        plane.add(ring);

        // Distance ruler through the star, along the launch axis: a tick every metre out to 6 m.
        var rp = [new THREE.Vector3(-6, 0, 0), new THREE.Vector3(6, 0, 0)];
        for (i = -6; i <= 6; i++) {
          if (i === 0) continue;
          var tl = i % 2 ? 0.07 : 0.14;
          rp.push(new THREE.Vector3(i, 0, -tl), new THREE.Vector3(i, 0, tl));
          if (i % 2 === 0) {
            var rl = PW.label(Math.abs(i) + ' m', { h: 0.2, color: PW.css(C.steel) });
            rl.position.set(i, 0, 0.42);
            plane.add(rl);
          }
        }
        plane.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rp),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.6 })));

        // Equal-time wedges: a ring buffer of thin triangles, tinted by slot.
        var fg = new THREE.BufferGeometry();
        fanPos = new THREE.BufferAttribute(new Float32Array(SLOTS * TRI * 9), 3);
        fanPos.setUsage(THREE.DynamicDrawUsage);
        fg.setAttribute('position', fanPos);
        var fc = new Float32Array(SLOTS * TRI * 9), ca = new THREE.Color(C.violet), cb = new THREE.Color(C.paper);
        for (i = 0; i < SLOTS * TRI * 3; i++) {
          var cc = Math.floor(i / (TRI * 3)) % 2 ? cb : ca;
          fc[i * 3] = cc.r; fc[i * 3 + 1] = cc.g; fc[i * 3 + 2] = cc.b;
        }
        fg.setAttribute('color', new THREE.BufferAttribute(fc, 3));
        fan = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({
          vertexColors: true, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false
        }));
        fan.frustumCulled = false;
        plane.add(fan);

        var cg = new THREE.BufferGeometry();
        conicPos = new THREE.BufferAttribute(new Float32Array(NCONIC * 3), 3);
        conicPos.setUsage(THREE.DynamicDrawUsage);
        cg.setAttribute('position', conicPos);
        conic = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: C.amber, transparent: true, opacity: 0.4 }));
        conic.frustumCulled = false;
        plane.add(conic);

        var dotGeo = new THREE.SphereGeometry(0.07, 10, 8), dotMat = PW.mat(C.white, { emissive: 0.9 });
        nearMark = new THREE.Mesh(dotGeo, dotMat);
        farMark = new THREE.Mesh(dotGeo, dotMat);
        nearLabel = PW.label('nearest', { h: 0.22 });
        farLabel = PW.label('farthest', { h: 0.22 });
        plane.add(nearMark, farMark, nearLabel, farLabel);

        trail = PW.trail(C.sky, 600);
        plane.add(trail.object);
        planet = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), PW.mat(C.sky, { emissive: 0.45, rough: 0.5 }));
        plane.add(planet);
        this.anchors = { star: star, planet: planet, nearest: nearMark };   // voyage: what travels on
        this.voyageStands = [post];                          // in space the star needs no post
        arrG = PW.arrow(C.violet);   // gravity is violet on every island
        arrV = PW.arrow(C.mint);
        lblG = PW.label('gravity', { h: 0.22, color: PW.css(C.violet) });
        lblV = PW.label('velocity', { h: 0.22, color: PW.css(C.mint) });
        plane.add(arrG, arrV, lblG, lblV);

        wedgeLabel = PW.label('Equal times, equal areas', { h: 0.3, color: PW.css(C.violet) });
        wedgeLabel.position.set(0, 6.6, -2);
        g.add(wedgeLabel);

        launch(defaults(controls));
      },
      reset: function (p) { latch.minR = Infinity; latch.esc = false; launch(p); },
      update: function (dt, p) {
        if (p.speed !== s.speed || p.mass !== s.mass) launch(p);
        // Kick-drift-kick (symplectic) at a fixed step of 1/240 s, so wedges and laps are timed exactly.
        s.acc += dt;
        var guard = 0, r2, a, ox, oz, cr, dth, prev, r;
        while (s.acc >= H && guard++ < 12) {
          s.acc -= H;
          ox = s.x; oz = s.z;
          r2 = ox * ox + oz * oz;
          a = -s.GM / (r2 * Math.sqrt(r2)) * H * 0.5;
          s.vx += a * s.x; s.vz += a * s.z;
          s.x += s.vx * H; s.z += s.vz * H;
          r2 = s.x * s.x + s.z * s.z;
          a = -s.GM / (r2 * Math.sqrt(r2)) * H * 0.5;
          s.vx += a * s.x; s.vz += a * s.z;
          r = Math.sqrt(r2);
          if (r < latch.minR) latch.minR = r;
          if (r > R_MAX && 0.5 * (s.vx * s.vx + s.vz * s.vz) - s.GM / r >= 0) latch.esc = true;
          if (r > R_MAX || r < s.starR + 0.12) { launch(p); return; }
          // Area swept this step: the triangle between the old and the new radius.
          cr = ox * s.z - oz * s.x;
          s.wA += 0.5 * Math.abs(cr);
          // Angle swept, for timing a full lap.
          dth = Math.atan2(cr, ox * s.x + oz * s.z);
          prev = s.ang;
          s.ang += dth;
          if (s.vFar === 0 && Math.abs(s.ang) >= Math.PI) s.vFar = Math.sqrt(s.vx * s.vx + s.vz * s.vz);
          if (Math.abs(s.ang) >= TAU && dth !== 0) {
            var tc = s.t + (TAU - Math.abs(prev)) / Math.abs(dth) * H;
            s.Tm = tc - s.lap0;
            s.lap0 = tc;
            s.ang -= s.ang > 0 ? TAU : -TAU;
          }
          s.t += H;
          s.stepIn++;
          if (s.on && s.stepIn % s.triSteps === 0) addTri();
          if (s.stepIn >= s.triSteps * TRI) {
            var tau = s.stepIn * H;
            s.rate = s.wA / tau;
            setText(wedgeLabel, 'Each wedge: ' + fmt(tau) + ' s, ' + fmt(s.wA) + ' m²');
            s.wA = 0; s.stepIn = 0;
            s.on = !s.on;
            if (s.on) {
              s.slot = (s.slot + 1) % SLOTS;
              s.tri = 0; s.fx = s.x; s.fz = s.z;
              clearSlot(s.slot);
            }
          }
        }
        if (s.acc >= H) s.acc = 0;
        if ((s.frame++ & 1) === 0) trail.push(o.set(s.x, 0, s.z));
        draw();
      },
      readoutCore: 2,
      readout: function () {
        var q = elements();
        var apo = q.ecc < 1 ? q.h * q.h / s.GM / (1 - q.ecc) : Infinity;
        var es = ' (e = ' + fmt(q.ecc) + ')';
        // Bound or free is decided by the sign of the energy, nothing else.
        var shape = q.E >= 0 ? 'open path, it escapes' + es
          : q.ecc < 0.03 ? 'circle' + es
            : apo > R_MAX ? 'ellipse, too wide to show' + es : 'ellipse' + es;
        var rate = s.rate > 0 ? s.rate : (s.stepIn > 0 ? s.wA / (s.stepIn * H) : q.h / 2);
        var tk = q.E < 0 ? TAU * Math.sqrt(q.a * q.a * q.a / s.GM) : 0;
        var period = q.E < 0
          ? 'Kepler ' + fmt(tk, tk < 100 ? 2 : 0) + ' s, measured ' + (s.Tm > 0 ? fmt(s.Tm) + ' s' : '…')
          : 'none, the path is open';
        return [
          ['Shape of the path', shape],
          ['Distance, speed', fmt(q.r) + ' m, ' + fmt(q.sp) + ' m/s'],
          ['Period', period],
          ['Energy, angular momentum', fmt(q.E) + ' J, ' + fmt(q.h) + ' kg·m²/s'],
          ['Area swept per second', fmt(rate) + ' m²/s (L/2m = ' + fmt(q.h / 2) + ')']
        ];
      },
      // Hill and ball: the effective potential of the panel, U_eff(r) = L²/2r² − GM/r, at the live L; the planet at its live r.
      tools: {
        hill: function () {
          var q = elements(), GM = s.GM, L2 = q.h * q.h, umin = -GM * GM / (2 * L2);
          for (var i = 0; i < NU; i++) {
            var r = 0.15 + i * (R_MAX - 0.15) / (NU - 1);
            hillPts[i][0] = r;
            hillPts[i][1] = L2 / (2 * r * r) - GM / r;
          }
          hillOut.ball = clamp(q.r, 0.15, R_MAX);
          hillOut.level = q.E;
          hillOut.range[0] = 1.25 * umin;
          hillOut.range[1] = Math.max(-0.4 * umin, q.E - 0.25 * umin);
          hillOut.note = 'Planet at ' + PW.fmt(q.r) + ' m, energy ' + PW.fmt(q.E) + ' J';
          return hillOut;
        }
      },
      data: function () {
        var q = elements(), GM = s.GM, L2 = q.h * q.h, E = q.E;
        return {
          title: 'Effective potential and the energy of this orbit',
          cols: ['r (m)', 'U_eff (J)', 'E (J)'],
          rows: table(6, NU, function (i, r) {
            var x = 0.15 + i * (R_MAX - 0.15) / (NU - 1);
            r[0] = rd(x); r[1] = rd(L2 / (2 * x * x) - GM / x); r[2] = rd(E);
          })
        };
      },
      panel: {
        title: 'Effective potential',
        draw: function (ctx, w, h) {
          var q = elements(), GM = s.GM, L2 = q.h * q.h;
          var umin = -GM * GM / (2 * L2);
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: R_MAX, ymin: 1.25 * umin, ymax: Math.max(-0.4 * umin, q.E - 0.25 * umin),
            xLabel: 'distance r (m)', yLabel: 'energy (J)'
          });
          for (var i = 0; i < NU; i++) {
            var r = 0.15 + i * (R_MAX - 0.15) / (NU - 1);
            ur[i] = r;
            uu[i] = L2 / (2 * r * r) - GM / r;
          }
          seg(ctx, ax.X(0), ax.Y(0), ax.X(R_MAX), ax.Y(0), DIM, 1, [3, 3]);
          PW.plotLine(ctx, ax, ur, uu, PW.css(C.sky), 2);
          // The energy level spans the allowed distances, between the turning points where E = U_eff.
          var pp = L2 / GM, rmin = pp / (1 + q.ecc);
          var rmax = q.ecc < 1 ? Math.min(R_MAX, pp / (1 - q.ecc)) : R_MAX;
          var yE = ax.Y(q.E), rr = clamp(q.r, 0, R_MAX);
          seg(ctx, ax.X(rmin), yE, ax.X(rmax), yE, PW.css(C.mint), 2);
          // The gap between the level and the curve is the kinetic energy of the in-and-out motion.
          seg(ctx, ax.X(rr), ax.Y(L2 / (2 * q.r * q.r) - GM / q.r), ax.X(rr), yE, PW.css(C.amber), 1.5);
          ctx.save();
          ctx.fillStyle = PW.css(C.white);
          ctx.beginPath();
          ctx.arc(ax.X(rr), yE, 4, 0, TAU);
          ctx.fill();
          ctx.restore();
          legend(ctx, ax, [
            [PW.css(C.sky), 'U_eff(r)'], [PW.css(C.mint), 'energy E'], [PW.css(C.amber), 'radial kinetic energy']
          ], true);
        }
      },
      deep: {
        hood: {
          model: String.raw`A planet of mass 1 kg around a star fixed at the origin: \(\ddot{\mathbf r} = -GM\,\mathbf r/r^3\) in a plane, with \(GM = 18\ \mathrm{m^3/s^2}\) times the star-mass slider. It is launched sideways from \(r_0 = 3\) m at \(k\sqrt{GM/r_0}\), where \(k\) is the launch slider. The planet starts again when \(r > 8\) m, or when it comes within 0.12 m of the star's drawn surface (radius 0.42 m times the cube root of the mass).`,
          method: String.raw`Kick–drift–kick leapfrog (velocity Verlet), which is symplectic and time-reversible, at a fixed step of 1/240 s and at most 12 steps per frame. The energy error stays bounded instead of growing. The fixed step is what lets wedges and laps be timed exactly. No softening and no random numbers.`,
          observables: String.raw`Distance, speed, energy \(E = \tfrac12 v^2 - GM/r\), angular momentum \(|\mathbf r \times \mathbf v|\) and eccentricity \(\sqrt{1 + 2EL^2/(GM)^2}\) are computed from the live state each time. The area rate is the sum of the step triangles \(\tfrac12|\mathbf r_i \times \mathbf r_{i+1}|\) over one wedge, which lasts a twelfth of the Kepler period, kept between 0.25 s and 0.8 s. The measured period is the time for the swept angle to grow by \(2\pi\), interpolated inside a step. The amber conic is the formula, not the integrator.`,
          units: String.raw`Scaled. Lengths are metres of island and times are real seconds, but \(GM = 18\ \mathrm{m^3/s^2}\) is chosen to give a 7.7 s year at 3 m. For the Sun \(GM = 1.33\times10^{20}\ \mathrm{m^3/s^2}\). The velocity arrow is 0.45 m per m/s; the pull arrow is \(0.5\,GM/r^2\) metres, capped at 2.4 m.`,
          limits: String.raw`The star is nailed down, so it does not wobble about a common centre of mass. Two bodies only, both points: no tides, no other planets, no precession. Gravity is Newton's: Mercury's extra 43 arcseconds a century is not here. A planet that passes 8 m is relaunched even when its ellipse would bring it back.`,
          open: String.raw`Is gravity exactly inverse-square? In the laboratory it holds down to 52 micrometres (Lee et al., 2020). On the scale of galaxies, stars orbit faster than the visible mass allows: either unseen dark matter, or a changed law at very small accelerations (Milgrom, 1983). Neither has been confirmed directly.`,
          primary: [
            String.raw`Johannes Kepler, Astronomia Nova (1609): ellipses and equal areas`,
            String.raw`Johannes Kepler, Harmonices Mundi (Linz, 1619): the third law`,
            String.raw`Isaac Newton, Philosophiæ Naturalis Principia Mathematica (London, 1687)`,
            String.raw`J. G. Lee et al., New test of the gravitational 1/r² law at separations down to 52 μm, Physical Review Letters 124, 101101 (2020)`
          ]
        },
        eqs: [
          { tex: String.raw`m\,\ddot{\mathbf r} = -\frac{G M m}{r^2}\,\hat{\mathbf r}`,
            note: 'Gravity pulls the planet straight toward the star and weakens with the square of the distance.' },
          { tex: String.raw`\mathbf L = m\,\mathbf r \times \mathbf v = \text{const}, \qquad \frac{dA}{dt} = \frac{L}{2m}`,
            note: 'A pull toward the centre cannot twist the orbit, so the angular momentum and the rate of swept area stay fixed.' },
          { tex: String.raw`E = \tfrac12 m \dot r^2 + U_{\mathrm{eff}}(r), \qquad U_{\mathrm{eff}}(r) = \frac{L^2}{2 m r^2} - \frac{G M m}{r}`,
            note: 'The distance r moves like a ball rolling in a one-dimensional well.' },
          { tex: String.raw`r(\varphi) = \frac{p}{1 + e\cos\varphi}, \qquad p = \frac{L^2}{G M m^2}, \qquad e = \sqrt{1 + \frac{2 E L^2}{G^2 M^2 m^3}}`,
            note: 'Every orbit is a conic with the star at one focus: an ellipse if e < 1, a parabola if e = 1, a hyperbola if e > 1.' },
          { tex: String.raw`v^2 = G M \left( \frac{2}{r} - \frac{1}{a} \right)`,
            note: 'The vis-viva relation gives the speed at any distance on an orbit with semi-major axis a.' },
          { tex: String.raw`T^2 = \frac{4\pi^2}{G M}\,a^3`,
            note: 'Kepler\'s third law: the period depends only on the semi-major axis and the mass of the star.' }
        ],
        derive: [
          String.raw`The force points along \( \mathbf r \), so the torque \( \mathbf r \times \mathbf F \) is zero and \( d\mathbf L/dt = 0 \). A fixed direction of \( \mathbf L \) keeps the motion in one plane.`,
          String.raw`In a short time \( dt \) the line from star to planet sweeps a thin triangle of area \( dA = \tfrac12 |\mathbf r \times \mathbf v|\,dt \). So \( dA/dt = L/2m \), a constant. This is Kepler's second law, and it holds for any central force.`,
          String.raw`In polar coordinates \( L = m r^2 \dot\varphi \). Put \( \dot\varphi = L/(m r^2) \) into \( E = \tfrac12 m(\dot r^2 + r^2\dot\varphi^2) - GMm/r \) to get \( E = \tfrac12 m \dot r^2 + U_{\mathrm{eff}}(r) \).`,
          String.raw`The planet can only be where \( E \ge U_{\mathrm{eff}}(r) \). If \( E < 0 \) it is trapped between two turning points. If \( E \ge 0 \) there is one turning point and it escapes. The bottom of the well is the circular orbit.`,
          String.raw`For the shape, set \( u = 1/r \) and use \( d/dt = (L u^2/m)\,d/d\varphi \). Newton's law becomes \( u'' + u = G M m^2/L^2 \), a shifted harmonic oscillator. Its solution is \( u = (1 + e\cos\varphi)/p \): a conic. This is Kepler's first law.`,
          String.raw`For an ellipse the turning points are the two roots of \( E = U_{\mathrm{eff}}(r) \), and they add to \( 2a \). That gives \( E = -GMm/2a \). Put it into \( E = \tfrac12 m v^2 - GMm/r \) to get the vis-viva relation.`,
          String.raw`The ellipse has area \( \pi a b \) with \( b = a\sqrt{1-e^2} \), and \( p = a(1-e^2) \). Sweeping it at the rate \( L/2m \) takes \( T = 2\pi a b\,m/L \). Square this and use \( L^2 = G M m^2 p \): \( T^2 = 4\pi^2 a^3/GM \), Kepler's third law.`,
          String.raw`This demo launches sideways from \( r_0 = 3 \) m at \( k \) times the circle speed \( \sqrt{GM/r_0} \). Then \( E = (GMm/r_0)(k^2/2 - 1) \) and \( e = |k^2 - 1| \). The planet escapes when \( E \ge 0 \), that is \( k \ge \sqrt2 \).`
        ],
        tryIt: [
          'Set Launch speed to 1.00. Expected: a circle. The distance stays at 3.00 m, the white dot in the graph sits at the bottom of the well, and the measured period matches Kepler\'s 7.70 s.',
          'Set Launch speed to 0.80. Expected: an ellipse with e = 0.36 that dips to 1.41 m. Wedges near the star are short and fat, far ones are long and thin, yet each has the same area.',
          'Step Launch speed from 1.41 to 1.42. Expected: at 1.41 the energy is just below zero and the path is a very long ellipse. At 1.42 the energy turns positive and the readout says the planet escapes. The exact threshold is √2.',
          'Keep Launch speed at 1.00 and set Mass of the star to 2. Expected: the same circle, but the period drops from 7.70 s to 5.44 s, a factor √2, as Kepler\'s third law says.'
        ],
        facts: [
          'Kepler published his first two laws in 1609 and the third in 1619. Newton derived all three from one force law in the Principia, 1687.',
          'Earth\'s orbit is nearly a circle, with e ≈ 0.017. Halley\'s comet has e ≈ 0.967 and returns about every 76 years.',
          'Escape speed from Earth\'s surface is about 11.2 km/s. That is √2 times the speed of a low circular orbit, about 7.9 km/s.',
          'Scaled units: here G·M = 18 m³/s² for star mass 1 and the planet has mass 1 kg, so an orbit fits on the island and takes seconds. The faint amber curve is the conic the theory predicts.'
        ],
        refs: [
          'Kleppner & Kolenkow, An Introduction to Mechanics',
          'Taylor, Classical Mechanics',
          'Goldstein, Poole & Safko, Classical Mechanics'
        ]
      }
    });
  })();

  // ───────────────────────── 7. Waves ─────────────────────────
  (function () {
    var W = 11, D = 6.5, NX = 90, NZ = 54, COLS = NX + 1;
    var Y0 = 0.7;        // m, still water level
    var A = 0.15;        // m, height of one source's wave at the source
    var SRC_Z = -2;      // sources sit toward the back so the bands fan out toward the camera
    var EDGE_Z = D / 2;  // the front edge, farthest from the sources: the graph measures the water here
    var WALL_X = W / 2;  // the reflecting wall of the standing-wave view
    var PEGS = 64, NTH = 221, MID = NX / 2;
    var geo, pos, col, xs, zs, n, srcA, srcB, lblA, lblB, pegs, lamBar, lamLabel, wall, paddle, wallLabel;
    var phase = 0;
    var lo = new THREE.Color(0x101a36), hi = new THREE.Color(C.sky);
    var colAmp = new Float32Array(COLS);
    var edgeIdx = new Int32Array(COLS), edgeX = new Float32Array(COLS);
    var acc = new Float32Array(COLS), amp = new Float32Array(COLS);   // amp: measured amplitude, cm
    var thX = new Float32Array(NTH), thY = new Float32Array(NTH);
    var m4 = new THREE.Matrix4();
    // Running time average along the front edge, and the settings it belongs to.
    var m = { accT: 0, accPh: 0, target: Math.PI, have: false, nPegs: 0, f: -1, gap: -1, v: -1, phase: -1, view: '' };

    var controls = [
      { key: 'f', label: 'Frequency', plain: 'How fast the balls bob', lvl: 1, min: 0.4, max: 2, step: 0.05, value: 1, unit: 'Hz' },
      { key: 'gap', label: 'Gap between the sources', plain: 'Gap between the balls', lvl: 1, when: { view: 'two' }, min: 0, max: 5, step: 0.1, value: 2.5, unit: 'm' },
      { key: 'v', label: 'Wave speed', lvl: 2, min: 1, max: 4, step: 0.1, value: 2, unit: 'm/s' },
      { key: 'phase', label: 'Phase lag of the second wave', plain: 'Delay of the second ball', lvl: 2, min: 0, max: 360, step: 5, value: 0, unit: '°' },
      // Level 2, not 1: the hook and the quest are about two sources, and "standing wave" is a term of art.
      { key: 'view', label: 'What to show', lvl: 2, type: 'select', value: 'two',
        options: [{ value: 'two', label: 'Two sources' }, { value: 'standing', label: 'Standing wave' }] }
    ];

    function isStanding(p) { return p.view === 'standing'; }
    function lag(p) { return (p.phase || 0) * Math.PI / 180; }

    // Predicted amplitude (m) at x on the front edge.
    // Two sources: A₁² + A₂² + 2·A₁·A₂·cos(k·(r₁ − r₂) − φ), with the exact distances r₁, r₂.
    // Standing wave: |2A·cos(k·(x − wall) − φ/2)|.
    function theory(x, k, half, phi, standing) {
      if (standing) return Math.abs(2 * A * Math.cos(k * (x - WALL_X) - phi / 2));
      var z = EDGE_Z - SRC_Z, z2 = z * z;
      var r1 = Math.sqrt((x - half) * (x - half) + z2), r2 = Math.sqrt((x + half) * (x + half) + z2);
      var a1 = A / Math.sqrt(1 + r1), a2 = A / Math.sqrt(1 + r2);
      return Math.sqrt(Math.max(0, a1 * a1 + a2 * a2 + 2 * a1 * a2 * Math.cos(k * (r1 - r2) - phi)));
    }

    function compute(p) {
      var k = TAU * p.f / p.v, half = p.gap / 2, phi = lag(p), standing = isStanding(p);
      var arr = pos.array, dr = hi.r - lo.r, dg = hi.g - lo.g, db = hi.b - lo.b;
      var inv = 1 / (1.6 * A), i, j, h, t;
      if (standing) {
        // A·sin(kξ − ωt) + A·sin(−kξ − ωt + φ) = 2A·cos(kξ − φ/2)·sin(φ/2 − ωt), ξ measured from the wall.
        var st = Math.sin(phi / 2 - phase);
        for (i = 0; i < COLS; i++) colAmp[i] = 2 * A * Math.cos(k * (xs[i] - WALL_X) - phi / 2);
        for (i = 0, j = 0; i < n; i++, j += 3) {
          h = colAmp[i % COLS] * st;
          arr[j + 1] = h;
          t = 0.5 + 0.5 * h * inv;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          col[j] = lo.r + dr * t; col[j + 1] = lo.g + dg * t; col[j + 2] = lo.b + db * t;
        }
        paddle.position.y = Y0 + 0.12 + 0.5 * A * Math.sin(k * (-W / 2 - WALL_X) - phase);
      } else {
        // Source 1 sits at +gap/2. Source 2, at −gap/2, lags by φ: its wave is sin(k·r₂ − ωt + φ).
        var ph2 = phase - phi;
        for (i = 0, j = 0; i < n; i++, j += 3) {
          var x = xs[i], z = zs[i] - SRC_Z, z2 = z * z;
          var dx = x - half, r1 = Math.sqrt(dx * dx + z2);
          dx = x + half;
          var r2 = Math.sqrt(dx * dx + z2);
          h = A * (Math.sin(k * r1 - phase) / Math.sqrt(1 + r1) + Math.sin(k * r2 - ph2) / Math.sqrt(1 + r2));
          arr[j + 1] = h;
          t = 0.5 + 0.5 * h * inv;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          col[j] = lo.r + dr * t; col[j + 1] = lo.g + dg * t; col[j + 2] = lo.b + db * t;
        }
        srcA.position.set(half, Y0 + 0.34 - 0.16 * Math.sin(phase), SRC_Z);
        srcB.position.set(-half, Y0 + 0.34 - 0.16 * Math.sin(ph2), SRC_Z);
        lblA.position.set(half + 0.3, Y0 + 0.95, SRC_Z);
        lblB.position.set(-half - 0.3, Y0 + 0.95, SRC_Z);
      }
      pos.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }

    function setPeg(i, x) {
      m4.makeTranslation(x, 0.49, EDGE_Z + 0.08);
      pegs.setMatrixAt(i, m4);
    }

    // Called when a setting changes: move the pegs to where theory puts calm water, resize the wavelength bar,
    // swap the props for the view, and start a fresh time average.
    function retune(p) {
      m.f = p.f; m.gap = p.gap; m.v = p.v; m.phase = p.phase; m.view = p.view;
      var standing = isStanding(p), lam = p.v / p.f, k = TAU / lam, phi = lag(p), count = 0, x, j;
      if (standing) {
        // Nodes: k·(x − wall) − φ/2 = π/2 − j·π.
        for (j = 1; count < PEGS; j++) {
          x = WALL_X + (phi / 2 + Math.PI / 2 - j * Math.PI) / k;
          if (x > WALL_X + 1e-6) continue;
          if (x < -W / 2) break;
          setPeg(count++, x);
        }
      } else {
        // Calm where the path difference r₁ − r₂ is (j + ½ + φ/2π) wavelengths: a hyperbola with the sources as foci.
        var half = p.gap / 2, z0 = EDGE_Z - SRC_Z, off = 0.5 + phi / TAU;
        for (j = Math.ceil(-p.gap / lam - off); j <= Math.floor(p.gap / lam - off) && count < PEGS; j++) {
          var dl = (j + off) * lam, a = Math.abs(dl) / 2, b2 = half * half - a * a;
          if (!(b2 > 1e-9)) continue;
          x = (dl > 0 ? -1 : 1) * a * Math.sqrt(1 + z0 * z0 / b2);
          if (Math.abs(x) <= W / 2) setPeg(count++, x);
        }
      }
      pegs.count = count;
      pegs.instanceMatrix.needsUpdate = true;
      m.nPegs = count;
      lamBar.scale.x = lam;
      setText(lamLabel, 'λ = ' + fmt(lam) + ' m');
      srcA.visible = srcB.visible = lblA.visible = lblB.visible = !standing;
      wall.visible = paddle.visible = wallLabel.visible = standing;
      // Average over a whole number of half periods, at least 0.6 s long.
      m.accT = 0; m.accPh = 0;
      m.target = Math.PI * Math.max(1, Math.ceil(1.2 * p.f));
      for (j = 0; j < COLS; j++) acc[j] = 0;
    }

    // Time-average the squared height of the mesh along the front edge; amplitude = √(2·⟨h²⟩).
    function measure(p, dt) {
      var dph = TAU * p.f * dt, before = m.accPh, arr = pos.array, wgt = dt, rest = 0, j, e;
      m.accPh += dph;
      var done = m.accPh >= m.target && dph > 0;
      if (done) { wgt = dt * (m.target - before) / dph; rest = dt - wgt; }
      m.accT += wgt;
      if (done && !(m.accT > 0)) done = false;
      for (j = 0; j < COLS; j++) {
        e = arr[edgeIdx[j] * 3 + 1];
        acc[j] += e * e * wgt;
        if (done) {
          amp[j] = 100 * Math.sqrt(2 * acc[j] / m.accT);
          acc[j] = e * e * rest;
        }
      }
      if (done) { m.accT = rest; m.accPh -= m.target; m.have = true; }
    }

    PW.addStation({
      n: 7,
      title: 'Waves',
      tagline: 'When ripples meet',
      hook: 'Two sets of ripples cross. Why do some spots stay perfectly calm?',
      quest: [
        { ask: 'Count the mint pegs at the front edge. Make four or more.',
          done: function () { return m.view === 'two' && m.nPegs >= 4; },
          win: 'Each peg marks a spot where one ripple’s crest always meets the other’s dip. They cancel there.' },
        { ask: 'Now bring the two balls together until every peg is gone.',
          done: function () { return m.view === 'two' && m.nPegs === 0; },
          win: 'With the balls almost together, both ripples arrive nearly in step everywhere. Crest never meets dip, so nothing cancels.' }
      ],
      bet: {
        options: ['The ripples die out there', 'Nothing reaches those spots', 'A crest meets a dip'],
        right: 2,
        miss: 'Many think the ripples fade or never reach those spots. Both arrive there, but one’s crest meets the other’s dip, and they cancel.',
        after: 1
      },
      notYet: 'Real ripples are choosy: tiny ones and long ones travel at different speeds. Here every ripple keeps the same pace.',
      // No tasks. The only scaling law here, λ = v/f, is printed on the Wavelength row, and nothing on the island is
      // measured by a run that a ratio argument predicts; the peg positions follow hyperbolas, not a round rule.
      // The why: at the default set-up (1 Hz, 2 m/s, gap 2.5 m) the pegs stand 2.35 m either side of the centre of the
      // front edge, 5.36 m from the nearer ball and 6.36 m from the farther one: 1.00 m apart, half of λ = 2.00 m.
      why: {
        q: 'With the balls 2.5 m apart and λ = 2.00 m, each of the two mint pegs is 1.00 m farther from one ball than from the other. Why does crest always meet dip there?',
        options: [
          'One wave’s path is longer by half a wavelength',
          'One wave travels farther, so it arrives later and weaker',
          'The pegs stand where the rings of the two balls cross'
        ],
        answer: 0,
        because: [
          'Yes. 1.00 m is half of λ, so the farther ball’s wave arrives half a period late: its crests come in with the other’s dips, every time.',
          'True, but how late is what counts. A whole wavelength late, crest meets crest and the water heaves. Half a wavelength late, crest meets dip.',
          'The rings cross everywhere, also where the water heaves. What sets the pegs apart is the 1.00 m of extra path: half a wavelength.'
        ]
      },
      level: 'First-year university',
      law: 'v = f·λ',
      text: 'Two bobbing balls send out rings. Where crest meets crest the water heaves; where crest meets trough it stays calm. The mint pegs mark where theory puts the calm water. Shift the phase to slide them, or switch to a wave meeting its own reflection.',
      explore: { text: 'Two bobbing balls send out rings. Where crest meets crest the water heaves; where crest meets dip it stays calm. The mint pegs mark the calm water. Move the balls apart or make them bob faster and more calm bands appear.' },
      controls: controls,
      build: function (g) {
        var basin = box(W + 0.3, 0.38, D + 0.3, PW.mat(C.ink, { rough: 0.9 }));
        basin.position.set(0, 0.19, 0);
        g.add(basin);

        geo = new THREE.PlaneGeometry(W, D, NX, NZ);
        geo.rotateX(-Math.PI / 2);
        pos = geo.attributes.position;
        n = pos.count;
        xs = new Float32Array(n);
        zs = new Float32Array(n);
        var i, e = 0;
        for (i = 0; i < n; i++) {
          xs[i] = pos.getX(i); zs[i] = pos.getZ(i);
          if (zs[i] > EDGE_Z - 1e-3 && e < COLS) { edgeIdx[e] = i; edgeX[e] = xs[i]; e++; }
        }
        col = new Float32Array(n * 3);
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        // Unlit and coloured by height, so it needs no normals.
        var water = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        water.position.y = Y0;
        g.add(water);

        var sg = new THREE.SphereGeometry(0.17, 16, 12);
        var sm = PW.mat(C.coral, { emissive: 0.7 });
        srcA = new THREE.Mesh(sg, sm);
        srcB = new THREE.Mesh(sg, sm);
        lblA = PW.label('S₁', { h: 0.28, color: PW.css(C.coral) });
        lblB = PW.label('S₂', { h: 0.28, color: PW.css(C.coral) });
        g.add(srcA, srcB, lblA, lblB);

        // Standing-wave props: a paddle that sends the wave from the left, a wall that sends it back.
        paddle = box(0.1, 0.5, D - 0.2, PW.mat(C.coral, { emissive: 0.6 }));
        paddle.position.set(-W / 2 + 0.05, Y0 + 0.12, 0);
        wall = box(0.14, 0.9, D + 0.1, PW.mat(C.steel, { emissive: 0.3, metal: 0.5, rough: 0.4 }));
        wall.position.set(WALL_X + 0.07, Y0, 0);
        wallLabel = PW.label('wall', { h: 0.26 });
        wallLabel.position.set(WALL_X - 0.3, Y0 + 0.85, 0);
        g.add(paddle, wall, wallLabel);

        // Ruler along the front edge, with pegs on the rim where theory says the water stays calm.
        ruler(g, -4, 4, 0.03, EDGE_Z + 0.5, 1, function (x) { return x % 2 ? '' : x === 4 ? '4 m' : String(x); });
        var pg = new THREE.ConeGeometry(0.07, 0.24, 10);
        pg.rotateX(Math.PI);
        pegs = new THREE.InstancedMesh(pg, PW.mat(C.mint, { emissive: 0.8 }), PEGS);
        pegs.frustumCulled = false;
        g.add(pegs);

        // One wavelength, to scale, floating over the back edge.
        lamBar = box(1, 0.05, 0.05, PW.mat(C.amber, { emissive: 0.8 }));
        lamBar.position.set(0, Y0 + 1.25, -D / 2);
        lamLabel = PW.label('λ', { h: 0.28, color: PW.css(C.amber) });
        lamLabel.position.set(0, Y0 + 1.6, -D / 2);
        g.add(lamBar, lamLabel);
        // Voyage: what travels on. The two sources show in the two-source view, the paddle and wall in the standing wave.
        this.anchors = function () {
          if (srcA.visible) return { srcA: srcA, srcB: srcB, basin: basin, wavelength: lamBar };
          return { paddle: paddle, wall: wall, basin: basin, wavelength: lamBar };
        };

        var p0 = defaults(controls);
        phase = 0;
        m.have = false;
        retune(p0);
        compute(p0);
      },
      reset: function (p) { phase = 0; m.have = false; retune(p); compute(p); },
      update: function (dt, p) {
        if (p.f !== m.f || p.gap !== m.gap || p.v !== m.v || p.phase !== m.phase || p.view !== m.view) retune(p);
        // Accumulated phase keeps the motion smooth while the frequency slider moves.
        phase = (phase + TAU * p.f * dt) % TAU;
        compute(p);
        if (dt > 0) measure(p, dt);
      },
      readoutCore: 2,
      readout: function (p) {
        var lam = p.v / p.f, k = TAU / lam, phi = lag(p), standing = isStanding(p);
        // The first two rows are the ones the Explore lens shows: what the calm water does, then the wavelength.
        var rows = [];
        if (standing) {
          var u = (Math.PI / 2 + phi / 2) % Math.PI;
          rows.push(['Node spacing', fmt(lam / 2) + ' m']);
          rows.push(['Wavelength', fmt(lam) + ' m']);
          rows.push(['First node from the wall', fmt(((Math.PI - u) % Math.PI) / k) + ' m']);
        } else {
          rows.push(['Calm bands at the front edge', String(m.nPegs)]);
          rows.push(['Wavelength', fmt(lam) + ' m']);
          rows.push(['Gap in wavelengths', fmt(p.gap / lam)]);
        }
        rows.push(['Period', fmt(1 / p.f) + ' s']);
        rows.push(['Amplitude, edge centre',
          (m.have ? 'measured ' + fmt(amp[MID], 1) : 'measuring') + ', theory ' +
          fmt(100 * theory(0, k, p.gap / 2, phi, standing), 1) + ' cm']);
        return rows;
      },
      data: function (p) {
        var k = TAU * p.f / p.v, half = p.gap / 2, phi = lag(p), standing = isStanding(p), have = m.have;
        return {
          title: 'Amplitude along the front edge, ' + (standing ? 'standing wave' : 'two sources'),
          cols: have ? ['x along the front edge (m)', 'theory (cm)', 'measured on the mesh (cm)']
            : ['x along the front edge (m)', 'theory (cm)'],
          rows: table(7, COLS, function (i, r) {
            r.length = have ? 3 : 2;
            r[0] = rd(edgeX[i]); r[1] = rd(100 * theory(edgeX[i], k, half, phi, standing));
            if (have) r[2] = rd(amp[i]);
          })
        };
      },
      panel: {
        title: 'Amplitude along the front edge',
        draw: function (ctx, w, h, p) {
          var k = TAU * p.f / p.v, half = p.gap / 2, phi = lag(p), standing = isStanding(p);
          var ax = PW.axes(ctx, w, h, {
            xmin: -W / 2, xmax: W / 2, ymin: 0, ymax: standing ? 35 : 14,
            xLabel: 'position along the front edge (m)', yLabel: 'amplitude (cm)'
          });
          for (var i = 0; i < NTH; i++) {
            var x = -W / 2 + i * W / (NTH - 1);
            thX[i] = x;
            thY[i] = 100 * theory(x, k, half, phi, standing);
          }
          PW.plotLine(ctx, ax, thX, thY, PW.css(C.amber), 2);
          if (m.have) PW.plotDots(ctx, ax, edgeX, amp, PW.css(C.sky), 2);
          legend(ctx, ax, [[PW.css(C.amber), 'theory'], [PW.css(C.sky), 'measured on the water']], true);
        }
      },
      deep: {
        ladder: {
          words: [
            'Each ball sends out rings: crest, dip, crest, dip. Where two sets of rings cross, their heights simply add.',
            'If a crest always arrives together with a crest, the water heaves up to twice as much. If a crest always arrives with a dip, they cancel and the water stays calm.',
            'When the balls bob in step, which one happens at a spot depends only on how much farther it is from one ball than from the other. That is why the calm spots stay in place while the rings run through them.'
          ],
          numbers: function (p) {
            var f = PW.plain, lam = PW.round(p.v / p.f, 3), standing = isStanding(p);
            var out = [(standing ? 'A crest moves at ' : 'A ring moves at ') + f(p.v) + ' m/s, and new ones leave at a rate of ' + f(p.f) + ' per second. So crests are ' + f(p.v) + ' ÷ ' + f(p.f) + ' = ' + f(lam) + ' m apart: that is the wavelength.'];
            if (standing) {
              out.push('Here the second wave is the first one coming back from the wall. Calm lines stand half a wavelength apart: ' + f(lam) + ' ÷ 2 = ' + f(lam / 2) + ' m.');
              return out;
            }
            var deg = p.phase || 0, late = (deg % 360) / 360;
            if (!(p.gap > 0)) {
              out.push('The balls are in the same place, so every spot is equally far from both.');
              out.push(late === 0 ? 'Crest meets crest everywhere: the two make one wave of double height.'
                : deg === 180 ? 'The second ball lags by half a wavelength, so crest meets dip at every spot: the whole tank is calm.'
                : 'The second ball lags by ' + f(deg) + '°, the same at every spot: the whole tank heaves alike, less than double.');
              return out;
            }
            // Calm where the extra path, in wavelengths, is j + 1/2 + lag; it can never be longer than the gap.
            var g = p.gap * p.f / p.v, n = 0;
            for (var j = Math.floor(-g - 2); j <= g + 2; j++) if (Math.abs(j + 0.5 + late) < g - 1e-9) n++;
            out.push('The balls are ' + f(p.gap) + ' m apart, which is ' + f(p.gap) + ' ÷ ' + f(lam) + ' = about ' + f(g, 2) + ' times the wavelength. No spot can be farther from one ball than from the other by more than that.');
            if (late > 0) out.push('The second ball lags by ' + f(deg) + '°, which is about ' + f(late, 2) + ' of a wavelength. That moves every calm band sideways.');
            else out.push('The water is calm where the extra distance is a half, one and a half, two and a half wavelengths, and so on, on either side.');
            out.push('Calm bands that fit: ' + n + '. A band that leaves by the side of the tank gets no peg on the front edge.');
            return out;
          },
          law: {
            tex: String.raw`\lambda = \frac{v}{f} \qquad r_1 - r_2 = \left(m + \tfrac12\right)\lambda \;\text{(calm)}`,
            letters: [['λ', 'wavelength, from crest to crest, in metres'], ['v', 'speed of the wave, in m/s'], ['f', 'rings sent out per second, in Hz'], ['r₁, r₂', 'distances from the spot to each ball, in metres'], ['m', 'any whole number: 0, 1, 2, −1, −2 …']],
            use: [
              'This is for two balls that bob in step. Where the distances differ by a whole number of wavelengths, crest meets crest and the water heaves.',
              'Bob twice as fast at the same wave speed and the wavelength halves, so about twice as many calm bands fit between the same two balls.',
              'For a wave meeting its own reflection, calm lines stand half a wavelength apart.'
            ]
          }
        },
        hood: {
          model: String.raw`No wave equation is solved on a grid. The surface is the closed-form sum of two circular waves, \(h = A\,[\sin(kr_1 - \omega t)/\sqrt{1 + r_1} + \sin(kr_2 - \omega t + \varphi)/\sqrt{1 + r_2}]\), with \(A = 0.15\) m, \(k = 2\pi f/v\), and \(r_{1,2}\) the distances to sources at \(x = \pm\,\)gap/2, set 2 m behind the centre of an 11 m by 6.5 m tank. Standing view: \(h = 2A\cos(k(x - x_w) - \varphi/2)\,\sin(\varphi/2 - \omega t)\), one wave plus its mirror image in the wall at \(x_w = 5.5\) m.`,
          method: String.raw`The formula is evaluated every frame on a mesh of 91 by 55 points, 0.12 m apart. Time enters only through the phase, which grows by \(2\pi f\,\Delta t\) per frame, so changing the frequency does not make the surface jump. Nothing is integrated, so nothing can go unstable. No random numbers.`,
          observables: String.raw`The mint pegs stand where the two path lengths differ by \((j + \tfrac12 + \varphi/2\pi)\lambda\): the points where those hyperbolas cross the front edge, kept if inside the tank. The readout counts them. The "measured" amplitude is \(\sqrt{2\langle h^2\rangle}\) of the drawn mesh at 91 points of the front edge, averaged over a whole number of half periods lasting at least 0.6 s. Theory is the same formula in closed form, so the two agree to the accuracy of the mesh.`,
          units: String.raw`SI and real time; heights are drawn at true size. The speed slider is independent of the frequency slider: this water has no dispersion.`,
          limits: String.raw`Real ripples differ in three ways. Their speed depends on wavelength: surface tension rules below about 1.7 cm, gravity above. Their height falls as \(1/\sqrt r\), which the \(1/\sqrt{1 + r}\) used here only imitates away from the source. And a real tank reflects from every wall; here only the standing view has a reflection, and only one. The shortest wavelength the sliders allow, 0.5 m, spans just four mesh cells.`,
          open: String.raw`Linear superposition is settled for small waves. Open work starts where it fails: steep sea waves interact, and whether rare giant "rogue" waves come from chance superposition or from nonlinear focusing is still argued (Dysthe, Krogstad and Müller, 2008).`,
          primary: [
            String.raw`Christiaan Huygens, Traité de la lumière (Leiden, 1690): wavelets and wavefronts`,
            String.raw`Thomas Young, The Bakerian Lecture: Experiments and calculations relative to physical optics, Philosophical Transactions of the Royal Society 94, 1–16 (1804)`,
            String.raw`K. Dysthe, H. E. Krogstad and P. Müller, Oceanic rogue waves, Annual Review of Fluid Mechanics 40, 287–310 (2008)`
          ]
        },
        eqs: [
          { tex: String.raw`\frac{\partial^2 y}{\partial t^2} = v^2\,\nabla^2 y`,
            note: 'The wave equation: each bit of the surface accelerates in proportion to how sharply the surface is curved there.' },
          { tex: String.raw`y = A\sin(kx - \omega t), \qquad k = \frac{2\pi}{\lambda}, \quad \omega = 2\pi f, \quad v = \frac{\omega}{k} = f\lambda`,
            note: 'A harmonic wave repeats every wavelength λ in space and every period 1/f in time.' },
          { tex: String.raw`A_{\mathrm{tot}}^2 = A_1^2 + A_2^2 + 2 A_1 A_2 \cos\delta, \qquad \delta = k\,(r_1 - r_2) - \varphi`,
            note: 'Two waves add like arrows; δ is their phase difference, set by the path difference and the lag φ of the second source.' },
          { tex: String.raw`d\sin\theta = m\lambda \;\;\text{(crests add)}, \qquad d\sin\theta = \left(m + \tfrac12\right)\lambda \;\;\text{(calm)}`,
            note: 'Far from two in-step sources a distance d apart, the bands lie along fixed angles θ.' },
          { tex: String.raw`A\sin(kx - \omega t) + A\sin(-kx - \omega t) = -2A\cos(kx)\,\sin(\omega t)`,
            note: 'A wave plus its reflection stands still: the nodes never move and sit half a wavelength apart.' },
          { tex: String.raw`\sin\omega_1 t + \sin\omega_2 t = 2\cos\!\left(\frac{\omega_1 - \omega_2}{2}\,t\right)\sin\!\left(\frac{\omega_1 + \omega_2}{2}\,t\right)`,
            note: 'Two close frequencies give beats: the sound swells and fades |f₁ − f₂| times a second.' }
        ],
        derive: [
          String.raw`Take a string with tension \( \tau \) and mass per length \( \mu \). A short piece feels the difference between the pulls at its two ends, which is \( \tau\,\partial^2 y/\partial x^2 \) per unit length. Newton's law gives \( \mu\,\partial^2 y/\partial t^2 = \tau\,\partial^2 y/\partial x^2 \): the wave equation with \( v = \sqrt{\tau/\mu} \). Ripples on shallow water obey the same equation in two dimensions.`,
          String.raw`Any shape \( f(x - vt) \) solves it. Try \( y = A\sin(kx - \omega t) \): the equation holds if \( \omega = vk \), which is \( v = f\lambda \).`,
          String.raw`The equation is linear, so the sum of two solutions is again a solution. Waves pass through each other and their heights simply add. This is superposition.`,
          String.raw`At a point \( r_1 \) from the first source and \( r_2 \) from the second, the two waves are \( A_1\sin(kr_1 - \omega t) \) and \( A_2\sin(kr_2 - \omega t + \varphi) \). Two sines of the same frequency add to one sine with \( A_{\mathrm{tot}}^2 = A_1^2 + A_2^2 + 2A_1A_2\cos\delta \), where \( \delta = k(r_1 - r_2) - \varphi \).`,
          String.raw`Crests add where \( \delta = 2\pi m \) and cancel where \( \delta = (2m+1)\pi \). Each condition fixes \( r_1 - r_2 \), so the bands are hyperbolas with the sources at the foci. Far away \( |r_1 - r_2| \to d\sin\theta \), which gives \( d\sin\theta = m\lambda \). The graph uses the exact \( r_1 - r_2 \).`,
          String.raw`Energy goes as amplitude squared. Averaged over the pattern the \( \cos\delta \) term is zero, so interference moves energy from the calm bands to the loud ones. It does not destroy any.`,
          String.raw`Send a wave at a wall and add the reflection, shifted by \( \varphi \), with \( x \) measured from the wall: \( A\sin(kx - \omega t) + A\sin(-kx - \omega t + \varphi) = 2A\cos(kx - \varphi/2)\,\sin(\varphi/2 - \omega t) \). The pattern stands still. A free end reflects with \( \varphi = 0 \) and has an antinode at the wall. A fixed end reflects with \( \varphi = 180^\circ \) and has a node there.`,
          String.raw`Between two fixed ends a distance \( L \) apart only \( \lambda_n = 2L/n \) fits, so \( f_n = n v/2L \). Add two waves of nearby frequencies instead and the sum swells and fades \( |f_1 - f_2| \) times a second: beats.`
        ],
        tryIt: [
          'Keep 1 Hz, gap 2.5 m, speed 2 m/s and no lag. Expected: λ = 2 m and two calm bands, where one path is half a wavelength longer than the other. They cross the front edge about 2.3 m either side of the centre.',
          'Slide Phase lag up to 180°. Expected: the whole fan swings toward the lagging source S₂. At 180° calm and loud have swapped, and the centre line, once the loudest, is flat.',
          'Set Gap to 0 and Phase lag to 180°, then bring the lag back to 0°. Expected: at 180° the water is flat everywhere, because the two waves cancel at every point. At 0° they add to one wave of double height.',
          'Switch to Standing wave with Phase lag 0, then set the lag to 180°. Expected: at 0° an antinode sits at the right wall, with nodes every λ/2 = 1 m, the first one λ/4 = 0.5 m from the wall. At 180° a node moves onto the wall.'
        ],
        facts: [
          'Thomas Young showed the same pattern with light in the first years of the 1800s. It was key evidence that light is a wave.',
          'Noise-cancelling headphones play a copy of the outside noise shifted by half a cycle, so the two cancel at your ear.',
          'A guitar string is fixed at both ends, so its lowest note has λ = 2L. Two strings at 440 Hz and 442 Hz beat twice a second.',
          'In this tank each ring fades as 1/√(1 + r), close to the 1/√r of a real ripple. The standing-wave view keeps one reflection only.'
        ],
        refs: [
          'French, Vibrations and Waves',
          'Crawford, Waves (Berkeley Physics Course, vol. 3)',
          'Halliday, Resnick & Walker, Fundamentals of Physics'
        ]
      }
    });
  })();

  // ───────────────────────── 8. Heat ─────────────────────────
  (function () {
    var N = 140;
    var X0 = -3.4, L = 6;            // left wall and full length along X, m
    var Y0 = 0.4, H = 3.5, DZ = 3;   // floor height, box height, box depth, m
    var VREF = 2.2;                  // m/s, rms particle speed at 300 K
    var DIAM = 0.2;                  // m, particle diameter: what you see is what collides
    var P0 = N * VREF * VREF / (3 * L * H * DZ);   // pressure at 300 K and 100 %, particle mass 1
    var P_MAX = 10;                  // top of the gauge, relative units
    var G_X = 4.3, G_H = 3.4;
    var TH_X = X0 - 0.6, TH_H = 2.6; // thermometer
    var NB = 30, V_TOP = 9, BW = V_TOP / NB;   // histogram: 30 bins of 0.3 m/s
    var NC = 121;
    var px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);
    var vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
    var cnt = new Float32Array(NB), hist = new Float32Array(NB);   // hist: share of particles per m/s
    var cvX = new Float32Array(NC), cvY = new Float32Array(NC);
    var mesh, piston, rod, fill, gaugeLabel, thermFill, thermLabel;
    var psm = P0, avg = VREF, rms = VREF;
    var path = 0, hits = 0, spikes = 0;   // decayed path length and pair collisions; last seen click count
    var m4 = new THREE.Matrix4(), tint = new THREE.Color();
    var slow = new THREE.Color(C.sky), fast = new THREE.Color(C.coral);

    var controls = [
      { key: 'T', label: 'Temperature', plain: 'Heat', lvl: 1, min: 100, max: 900, hardMin: 20, hardMax: 2000, step: 10, value: 300, unit: 'K' },
      { key: 'vol', label: 'Volume', plain: 'Space for the gas', lvl: 1, min: 30, max: 100, hardMin: 10, step: 1, value: 100, unit: '%' },
      { key: 'collide', label: 'Particles collide with each other', lvl: 2, type: 'toggle', value: true },
      // Level 2: this button serves the speed-histogram experiment, not the pressure question of the hook.
      { key: 'spike', label: 'Give every particle the same speed', lvl: 2, type: 'button' }
    ];

    function gauss() {
      return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random());
    }

    // Sort the particles into speed bins; w = 1 replaces the histogram, smaller w eases toward it.
    function bins(w) {
      var i, b;
      for (b = 0; b < NB; b++) cnt[b] = 0;
      for (i = 0; i < N; i++) {
        b = Math.floor(Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]) / BW);
        if (b >= 0 && b < NB) cnt[b]++;
      }
      for (b = 0; b < NB; b++) hist[b] += (cnt[b] / (N * BW) - hist[b]) * w;
    }

    // Keep every direction, set every speed to the same value.
    function equalise(target) {
      for (var i = 0; i < N; i++) {
        var sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
        if (!(sp > 1e-9)) { vx[i] = 1; vy[i] = 0; vz[i] = 0; sp = 1; }
        var k = target / sp;
        vx[i] *= k; vy[i] *= k; vz[i] *= k;
      }
      avg = rms = target;
      bins(1);
    }

    function draw(p) {
      var wall = X0 + L * p.vol / 100;
      for (var i = 0; i < N; i++) {
        m4.makeTranslation(px[i], py[i], pz[i]);
        mesh.setMatrixAt(i, m4);
        var sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
        tint.copy(slow).lerp(fast, clamp((sp - 0.6) / 4, 0, 1));
        mesh.setColorAt(i, tint);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      piston.position.x = wall + 0.07;
      var end = X0 + L + 0.5;
      rod.scale.x = Math.max(0.01, end - (wall + 0.14));
      rod.position.x = (end + wall + 0.14) / 2;
      var rel = psm / P0;
      var hgt = clamp(rel / P_MAX, 0.003, 1) * G_H;
      fill.scale.y = hgt;
      fill.position.y = Y0 + hgt / 2;
      setText(gaugeLabel, 'Pressure ' + fmt(rel, 1));
      var th = TH_H * clamp(p.T / 900, 0.02, 1);
      thermFill.scale.y = th;
      thermFill.position.y = 0.3 + th / 2;
      setText(thermLabel, p.T + ' K');
    }

    function reset(p) {
      var vol = p.vol / 100, lx = L * vol;
      var target = VREF * Math.sqrt(p.T / 300), sum = 0, i;
      for (i = 0; i < N; i++) {
        px[i] = X0 + Math.random() * lx;
        py[i] = Y0 + Math.random() * H;
        pz[i] = (Math.random() - 0.5) * DZ;
        vx[i] = gauss(); vy[i] = gauss(); vz[i] = gauss();
        sum += vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
      }
      var k = target / Math.sqrt(sum / N), a = 0;
      for (i = 0; i < N; i++) {
        vx[i] *= k; vy[i] *= k; vz[i] *= k;
        a += Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
      }
      avg = a / N;
      rms = target;
      psm = P0 * (p.T / 300) / vol;
      path = 0; hits = 0;
      spikes = p.spike | 0;
      bins(1);
      draw(p);
    }

    PW.addStation({
      n: 8,
      title: 'Heat',
      tagline: 'Heat is hidden motion',
      hook: 'Heat a gas or squeeze it. Why does it push back harder?',
      // A step is won when the sliders ask for that pressure and the gauge has caught up with them.
      quest: [
        { ask: 'Double the pressure on the gauge, any way you like.',
          done: function (p) { return !!p && (p.T / 300) / (p.vol / 100) >= 2 && psm / P0 >= 1.9; },
          win: 'Hot particles fly faster and hit harder. Squeezed ones hit the walls more often. Both push more.' },
        { ask: 'Now push the pressure past 6. One slider alone cannot do it.',
          done: function (p) { return !!p && (p.T / 300) / (p.vol / 100) >= 6 && psm / P0 >= 5.7; },
          win: 'Harder hits and more hits multiply. Heating and squeezing together push far more than either alone.' }
      ],
      bet: {
        options: ['The particles swell up', 'More and harder hits', 'The gas gets heavier'],
        right: 1,
        miss: 'Many picture the particles swelling or the gas gaining weight. Nothing grows: the particles hit the walls harder, or more often.',
        after: 1
      },
      notYet: 'These particles never stick to each other, so this gas could never turn into a liquid, however cold it gets.',
      notYetAt: 33,
      tasks: [
        // Anchor and scale. The thermostat ties the rms speed to 2.2·√(T/300) m/s: temperature is the energy of
        // motion, so the speed goes as its square root. Anchor 100 K, 1.27 m/s; then four times the temperature
        // (twice: 2.54 m/s) and nine times (three times: 3.81 m/s). The value is the live rms speed of the 140
        // particles, read once the thermostat has brought it to the new setting.
        { text: 'At 100 K the particles’ rms speed, the second number of “Mean, rms speed”, is 1.27 m/s. Change the Temperature as below: what rms speed now?',
          hint: 'Temperature measures the energy of motion, and that energy goes as the speed squared. Ask what the change does to the energy first.',
          guess: { unit: 'm/s', tol: 0.1,
                   value: function (p) { return Math.abs(rms / (VREF * Math.sqrt(p.T / 300)) - 1) < 0.005 ? rms : null; },
                   then: [{ T: 400 }, { T: 900 }],
                   how: 'Temperature goes as the mean moving energy, ½·m·v². Four times the temperature: four times v², twice the speed. Nine times: three times the speed.',
                   wrong: [
                     // Speed in step with the temperature: T/(100 K) where the law has its square root.
                     { value: function (p) { return p.T === 100 ? null : rms * Math.sqrt(p.T / 100); },
                       say: 'That scales the speed with the temperature. Temperature follows the energy of motion, which goes as the speed squared.' },
                     // The anchor's speed again.
                     { value: function (p) { return p.T === 100 ? null : rms / Math.sqrt(p.T / 100); },
                       say: 'That is the speed at 100 K again. Hotter means faster: “Temperature from motion” is worked out from this very speed.' }
                   ] } }
      ],
      why: {
        q: 'At 300 K, squeeze the gas to half its volume: the pressure about doubles, yet “Temperature from motion” still reads 300 K. Where does the extra push come from?',
        options: [
          'Squeezing makes the particles fly faster',
          'Each patch of wall is hit twice as often',
          'Crowded particles bump into each other more often'
        ],
        answer: 1,
        because: [
          'No: the temperature from motion is unchanged, so each hit is as hard as before. Here the walls hold the gas at 300 K while you squeeze.',
          'Yes. The same particles at the same speeds in half the room: each square metre of wall takes about twice as many hits, each as hard as before.',
          'They do, but a hit between two particles pushes on no wall. Pressure counts only the hits on the walls, and those come twice as often.'
        ]
      },
      level: 'First-year university',
      law: 'P·V = N·k·T',
      text: 'Each dot is a gas particle. Heat the gas and the particles fly faster and hit the walls harder. Push the piston in and they hit more often. Both raise the pressure. The graph sorts the particles by speed and compares them with the Maxwell–Boltzmann curve.',
      controls: controls,
      build: function (g) {
        var cx = X0 + L / 2, cy = Y0 + H / 2, i;
        var plinth = box(L + 0.4, Y0, DZ + 0.4, PW.mat(C.ink, { rough: 0.9 }));
        plinth.position.set(cx, Y0 / 2, 0);
        g.add(plinth);

        var glassMat = PW.mat(C.sky, { opacity: 0.07, rough: 0.2 });
        glassMat.depthWrite = false;
        var glass = box(L, H, DZ, glassMat);
        glass.position.set(cx, cy, 0);
        g.add(glass);
        var edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L, H, DZ)),
          new THREE.LineBasicMaterial({ color: C.steel }));
        edges.position.copy(glass.position);
        g.add(edges);

        piston = box(0.14, H - 0.04, DZ - 0.04, PW.mat(C.steel, { metal: 0.5, rough: 0.4, emissive: 0.15 }));
        piston.position.set(X0 + L, cy, 0);
        g.add(piston);
        var rg = new THREE.CylinderGeometry(0.07, 0.07, 1, 10);
        rg.rotateZ(Math.PI / 2);
        rod = new THREE.Mesh(rg, PW.mat(C.steel, { metal: 0.6, rough: 0.35 }));
        rod.position.set(X0 + L, cy, 0);
        g.add(rod);
        var housing = box(0.4, 0.8, 0.8, PW.mat(C.slate, { rough: 0.7, emissive: 0.1 }));
        housing.position.set(X0 + L + 0.7, cy, 0);
        g.add(housing);
        var stand = box(0.2, cy - 0.4, 0.2, PW.mat(C.slate, { rough: 0.7 }));
        stand.position.set(X0 + L + 0.7, (cy - 0.4) / 2, 0);
        g.add(stand);

        mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(DIAM / 2, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
        // Instances spread over the whole box; the geometry's own bounds would cull them wrongly.
        mesh.frustumCulled = false;
        g.add(mesh);

        // Length scale along the front of the plinth: metres from the fixed left wall.
        var nKids = g.children.length;
        ruler(g, X0, X0 + L, Y0 + 0.015, DZ / 2 + 0.1, 1, function (x) {
          var d = Math.round(x - X0);
          return d % 2 ? '' : d === 6 ? '6 m' : String(d);
        });
        this.voyageStands = [plinth, stand].concat(g.children.slice(nKids));   // voyage: plinth, piston stand, ruler

        // Pressure gauge with a mark at every unit and numbers at 1, 5 and 10.
        var back = box(0.36, G_H, 0.2, PW.mat(C.ink, { rough: 0.8 }));
        back.position.set(G_X, Y0 + G_H / 2, 0);
        g.add(back);
        fill = box(0.26, 1, 0.26, PW.mat(C.coral, { emissive: 0.8 }));
        fill.position.set(G_X, Y0 + 0.5, 0);
        g.add(fill);
        var mark = box(0.52, 0.03, 0.3, PW.mat(C.white, { emissive: 0.9 }));
        mark.position.set(G_X, Y0 + G_H / P_MAX, 0);
        g.add(mark);
        var marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 0.015, 0.28), PW.mat(C.steel, { emissive: 0.5 }), P_MAX - 1);
        for (i = 2; i <= P_MAX; i++) {
          m4.makeTranslation(G_X, Y0 + G_H * i / P_MAX, 0);
          marks.setMatrixAt(i - 2, m4);
        }
        marks.frustumCulled = false;
        g.add(marks);
        [1, 5, 10].forEach(function (k) {
          var num = PW.label(String(k), { h: 0.24 });
          num.position.set(G_X + 0.5, Y0 + G_H * k / P_MAX, 0);
          g.add(num);
        });
        gaugeLabel = PW.label('Pressure 1.0', { h: 0.32 });
        gaugeLabel.position.set(G_X, Y0 + G_H + 0.4, 0);
        g.add(gaugeLabel);

        // Thermometer: the column follows the temperature the thermostat aims for.
        var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), PW.mat(C.amber, { emissive: 0.8 }));
        bulb.position.set(TH_X, 0.2, 0);
        g.add(bulb);
        var tube = box(0.16, TH_H + 0.1, 0.1, PW.mat(C.ink, { rough: 0.8 }));
        tube.position.set(TH_X, 0.3 + (TH_H + 0.1) / 2, -0.03);
        g.add(tube);
        thermFill = box(0.08, 1, 0.08, PW.mat(C.amber, { emissive: 0.8 }));
        thermFill.position.set(TH_X, 0.8, 0.03);
        g.add(thermFill);
        thermLabel = PW.label('300 K', { h: 0.3, color: PW.css(C.amber) });
        thermLabel.position.set(TH_X, 0.3 + TH_H + 0.5, 0);
        g.add(thermLabel);
        // Voyage: the particles are one instanced mesh, so the solid parts round them travel on.
        this.anchors = { piston: piston, chamber: glass, gauge: fill, bulb: bulb };
        // Hands on the scene: the piston slides with Volume (low on its face).
        this.handles = [ { key: 'vol', at: function (v) { return [X0 + L * v / 100 + 0.07, Y0 + 0.8, 0]; } } ];

        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (!(dt > 0)) return;
        var vol = p.vol / 100, lx = L * vol, wall = X0 + lx;
        var top = Y0 + H, zh = DZ / 2;
        var target = VREF * Math.sqrt(p.T / 300), collide = !!p.collide;
        var i, j, sum = 0;
        if ((p.spike | 0) !== spikes) { spikes = p.spike | 0; equalise(target); }
        for (i = 0; i < N; i++) sum += vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
        // Thermostat: ease every speed toward the rms speed the slider asks for. It rescales all speeds
        // by one factor, so it never changes the shape of the distribution. Only collisions do that.
        var f = 1 + (target / (Math.sqrt(sum / N) || 1e-6) - 1) * Math.min(1, dt * 4);
        for (i = 0; i < N; i++) { vx[i] *= f; vy[i] *= f; vz[i] *= f; }
        // Substeps keep a particle from jumping more than a quarter diameter between collision checks.
        var nsub = collide ? clamp(Math.ceil(target * dt / (0.25 * DIAM)), 1, 4) : 1, h = dt / nsub;
        var J = 0, pairs = 0, a = 0, D2 = DIAM * DIAM;   // J: summed wall impulse this frame (particle mass 1)
        for (var sub = 0; sub < nsub; sub++) {
          for (i = 0; i < N; i++) {
            var ux = vx[i], uy = vy[i], uz = vz[i];
            var x = px[i] + ux * h, y = py[i] + uy * h, z = pz[i] + uz * h;
            if (x < X0) { x = 2 * X0 - x; ux = -ux; J += 2 * Math.abs(ux); }
            else if (x > wall) {
              x = 2 * wall - x;
              if (x < X0) x = X0;
              ux = -Math.abs(ux); J += 2 * Math.abs(ux);
            }
            if (y < Y0) { y = 2 * Y0 - y; uy = -uy; J += 2 * Math.abs(uy); }
            else if (y > top) { y = 2 * top - y; uy = -uy; J += 2 * Math.abs(uy); }
            if (z < -zh) { z = -2 * zh - z; uz = -uz; J += 2 * Math.abs(uz); }
            else if (z > zh) { z = 2 * zh - z; uz = -uz; J += 2 * Math.abs(uz); }
            px[i] = x; py[i] = y; pz[i] = z;
            vx[i] = ux; vy[i] = uy; vz[i] = uz;
          }
          if (!collide) continue;
          // Elastic hard spheres of equal mass: two that overlap and approach swap their velocity
          // components along the line of centres. Momentum and energy are both kept.
          for (i = 0; i < N - 1; i++) {
            for (j = i + 1; j < N; j++) {
              var dx = px[j] - px[i];
              if (dx > DIAM || dx < -DIAM) continue;
              var dy = py[j] - py[i];
              if (dy > DIAM || dy < -DIAM) continue;
              var dz = pz[j] - pz[i], d2 = dx * dx + dy * dy + dz * dz;
              if (d2 >= D2 || d2 < 1e-12) continue;
              var dot = (vx[j] - vx[i]) * dx + (vy[j] - vy[i]) * dy + (vz[j] - vz[i]) * dz;
              if (dot >= 0) continue;
              var q = dot / d2;
              vx[i] += q * dx; vy[i] += q * dy; vz[i] += q * dz;
              vx[j] -= q * dx; vy[j] -= q * dy; vz[j] -= q * dz;
              pairs++;
            }
          }
        }
        sum = 0;
        for (i = 0; i < N; i++) {
          var s2 = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
          sum += s2;
          a += Math.sqrt(s2);
        }
        avg = a / N;
        rms = Math.sqrt(sum / N);
        // Mean free path = distance flown / collisions per particle, over roughly the last 8 s.
        if (collide) {
          var keep = Math.exp(-dt / 8);
          path = path * keep + a * dt;
          hits = hits * keep + pairs;
        } else { path = 0; hits = 0; }
        var area = 2 * (lx * H + lx * DZ + H * DZ);
        var pNow = J / (dt * area);
        psm += (pNow - psm) * (1 - Math.exp(-dt / 1.0));
        bins(1 - Math.exp(-dt / 0.35));
        draw(p);
      },
      readoutCore: 2,
      readout: function (p) {
        var vol = p.vol / 100, target = VREF * Math.sqrt(p.T / 300);
        var nd = N / (L * vol * H * DZ);
        var free = 'collisions are off';
        if (p.collide) {
          free = 'theory ' + fmt(1 / (Math.SQRT2 * Math.PI * DIAM * DIAM * nd)) + ' m, measured ' +
            (hits >= 10 ? fmt(path / (2 * hits)) + ' m' : '…');
        }
        return [
          ['Pressure', fmt(psm / P0) + ' (ideal gas law ' + fmt((p.T / 300) / vol) + ')'],
          ['Temperature from motion', fmt(300 * rms * rms / (VREF * VREF), 0) + ' K'],
          ['Mean, rms speed', fmt(avg) + ', ' + fmt(rms) + ' m/s'],
          ['Maxwell–Boltzmann says', fmt(target * Math.sqrt(8 / (3 * Math.PI))) + ', ' + fmt(target) + ' m/s'],
          ['Mean free path', free]
        ];
      },
      // Thermometer and shares: the thermostat setting on the slider's typed range, and the share of the live
      // particles faster than 2.2 m/s, the rms speed of this gas at 300 K.
      tools: {
        heat: function (p) {
          var T = clamp(p.T, 20, 2000), fastN = 0, v2 = VREF * VREF;
          for (var i = 0; i < N; i++) if (vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i] > v2) fastN++;
          return {
            t: clamp((T - 100) / 800, 0, 1),
            share: fastN / N,
            note: PW.fmt(p.T, 0) + ' K · ' + PW.fmt(100 * fastN / N, 0) + ' % faster than ' + PW.fmt(VREF, 1) + ' m/s'
          };
        }
      },
      data: function (p) {
        var target = VREF * Math.sqrt(p.T / 300), sig2 = target * target / 3;
        var norm = Math.sqrt(2 / Math.PI) / (sig2 * Math.sqrt(sig2));
        return {
          title: 'Particle speeds: ' + N + ' particles, thermostat at ' + p.T + ' K',
          cols: ['speed, bin centre (m/s)', 'share of particles (per m/s)', 'Maxwell–Boltzmann (per m/s)'],
          rows: table(8, NB, function (i, r) {
            var v = (i + 0.5) * BW;
            r[0] = rd(v); r[1] = rd(hist[i]); r[2] = rd(norm * v * v * Math.exp(-v * v / (2 * sig2)));
          })
        };
      },
      panel: {
        title: 'Particle speeds',
        draw: function (ctx, w, h, p) {
          // Three-dimensional Maxwell–Boltzmann curve at the thermostat's target: kT/m = v_rms²/3.
          var target = VREF * Math.sqrt(p.T / 300), sig2 = target * target / 3;
          var norm = Math.sqrt(2 / Math.PI) / (sig2 * Math.sqrt(sig2));
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: V_TOP, ymin: 0, ymax: 1, xLabel: 'speed (m/s)', yLabel: 'share per m/s'
          });
          var y0 = ax.Y(0), i;
          ctx.save();
          ctx.fillStyle = PW.css(C.sky);
          ctx.globalAlpha = 0.75;
          for (i = 0; i < NB; i++) {
            if (!(hist[i] > 0)) continue;
            var xa = ax.X(i * BW), xb = ax.X((i + 1) * BW), yb = ax.Y(Math.min(1, hist[i]));
            ctx.fillRect(Math.min(xa, xb) + 0.5, Math.min(y0, yb), Math.abs(xb - xa) - 1, Math.abs(y0 - yb));
          }
          ctx.restore();
          for (i = 0; i < NC; i++) {
            var v = V_TOP * i / (NC - 1);
            cvX[i] = v;
            cvY[i] = norm * v * v * Math.exp(-v * v / (2 * sig2));
          }
          // Most likely, mean and rms speed of the curve.
          var marksAt = [Math.sqrt(2 * sig2), Math.sqrt(8 * sig2 / Math.PI), target];
          for (i = 0; i < 3; i++) {
            var vm = marksAt[i];
            seg(ctx, ax.X(vm), y0, ax.X(vm), ax.Y(norm * vm * vm * Math.exp(-vm * vm / (2 * sig2))), TXT, 1, [2, 2]);
          }
          PW.plotLine(ctx, ax, cvX, cvY, PW.css(C.amber), 2);
          legend(ctx, ax, [
            [PW.css(C.sky), 'the ' + N + ' particles now'],
            [PW.css(C.amber), 'Maxwell–Boltzmann, 3D, at ' + p.T + ' K'],
            [TXT, 'most likely, mean, rms']
          ], true);
        }
      },
      deep: {
        hood: {
          model: String.raw`140 hard spheres of diameter 0.2 m and mass 1 in a box 6 m by 3.5 m by 3 m; the piston sets the length to 6 m times the volume slider. Between events a particle flies straight. A wall reflects the centre of a particle like a mirror. Two overlapping, approaching spheres swap their velocity components along the line of centres (elastic, equal masses). No gravity and no attraction. The rms speed is tied to the slider by \(v_{\mathrm{rms}} = 2.2\sqrt{T/300}\) m/s.`,
          method: String.raw`Fixed time steps, not event-driven: 1 to 4 substeps per frame, so that a particle at the rms speed moves about a quarter diameter between overlap tests, and all 9,730 pairs are tested each substep. Thermostat: every frame all velocities are multiplied by \(1 + (v_{\mathrm{target}}/v_{\mathrm{rms}} - 1)\min(1, 4\Delta t)\), a relaxation of about 0.25 s that never changes the shape of the distribution. Start: uniform random positions (overlaps allowed), Gaussian velocities rescaled to the exact rms. Uses Math.random, so the Expert seed makes a run repeatable.`,
          observables: String.raw`Pressure: the wall impulse \(2|v_\perp|\) summed over the frame, divided by the frame time and the total area of the six walls, smoothed with a 1 s time constant and shown as a multiple of \(P_0 = N v_{\mathrm{ref}}^2/3V_0\). Temperature from motion: \(300\,(v_{\mathrm{rms}}/2.2)^2\) K. Histogram: 30 bins of 0.3 m/s, eased over 0.35 s. Free path: distance flown over collisions per particle, both faded over 8 s. In test runs of two minutes or more the pressure read 3 %, 5 % and 9 % above the ideal law at 100 %, 50 % and 30 % volume, and the free path about 10 % above \(1/(\sqrt2\,\pi d^2 n)\).`,
          units: String.raw`Scaled, in real time. A nitrogen molecule is about 0.37 nm across and moves at 517 m/s at 300 K: the spheres here are \(5\times10^8\) times wider and 235 times slower. Pressure has no pascal value, and kelvin is only a label for \(v_{\mathrm{rms}}^2\). The Boltzmann constant never appears.`,
          limits: String.raw`The thermostat stands in for walls held at one temperature, so squeezing never heats the gas and there is no work or heat flow to read. With 140 particles the pressure flickers by a few percent. Hard spheres without attraction cannot condense. At high temperature fast particles can pass through each other between tests, so some collisions are missed.`,
          open: String.raw`The kinetic theory of dilute gases is settled. Two things about this very model are not closed. Hard spheres alone freeze into a crystal when packed (Alder and Wainwright, 1957), and their glassy state is still debated. And deriving Boltzmann's equation, with its arrow of time, rigorously from reversible sphere collisions was done only for short times (Lanford, 1975); extending that is current mathematics.`,
          primary: [
            String.raw`Daniel Bernoulli, Hydrodynamica (Strasbourg, 1738), section 10: pressure from impacts`,
            String.raw`Rudolf Clausius, Ueber die Art der Bewegung, welche wir Wärme nennen, Annalen der Physik 100, 353–380 (1857)`,
            String.raw`James Clerk Maxwell, Illustrations of the dynamical theory of gases, Philosophical Magazine 19 and 20 (1860)`,
            String.raw`B. J. Alder and T. E. Wainwright, Phase transition for a hard sphere system, Journal of Chemical Physics 27, 1208 (1957)`
          ]
        },
        eqs: [
          { tex: String.raw`P = \tfrac13\,n\,m\,\langle v^2\rangle, \qquad n = \frac{N}{V}`,
            note: 'Pressure is the steady rain of particle impacts on the walls.' },
          { tex: String.raw`\tfrac12\,m\,\langle v^2\rangle = \tfrac32\,kT \quad\Longrightarrow\quad PV = NkT`,
            note: 'Temperature measures the mean kinetic energy, ½kT for each direction of motion; that turns the first line into the ideal gas law.' },
          { tex: String.raw`f(v) = 4\pi\left(\frac{m}{2\pi kT}\right)^{3/2} v^2\,e^{-m v^2/2kT}`,
            note: 'The Maxwell–Boltzmann distribution: the share of particles per unit of speed, for motion in three dimensions.' },
          { tex: String.raw`v_p = \sqrt{\frac{2kT}{m}}, \qquad \langle v\rangle = \sqrt{\frac{8kT}{\pi m}}, \qquad v_{\mathrm{rms}} = \sqrt{\frac{3kT}{m}}`,
            note: 'The most likely, mean and root-mean-square speeds stand in the ratio 1 : 1.13 : 1.22.' },
          { tex: String.raw`\lambda = \frac{1}{\sqrt2\,\pi d^2 n}`,
            note: 'The mean free path: how far a particle of diameter d flies between collisions.' },
          { tex: String.raw`\left(P + \frac{aN^2}{V^2}\right)(V - Nb) = NkT`,
            note: 'Van der Waals: real particles take up room (b) and attract each other (a).' }
        ],
        derive: [
          String.raw`Follow one particle of mass \( m \) in a box of length \( L_x \). It hits the right wall with velocity \( v_x \) and bounces back, so it gives the wall momentum \( 2mv_x \). It returns after a time \( 2L_x/v_x \). The average force is \( m v_x^2/L_x \).`,
          String.raw`Add up \( N \) particles and divide by the wall area: \( P = N m \langle v_x^2\rangle / V \). No direction is special, so \( \langle v_x^2\rangle = \tfrac13\langle v^2\rangle \) and \( P = \tfrac13 n m \langle v^2\rangle \).`,
          String.raw`Compare with the measured gas law \( PV = NkT \): the mean kinetic energy is \( \tfrac12 m\langle v^2\rangle = \tfrac32 kT \). Each of the three directions holds \( \tfrac12 kT \). This is equipartition.`,
          String.raw`In equilibrium a state of energy \( E \) has probability proportional to the Boltzmann factor \( e^{-E/kT} \). For a free particle \( E = \tfrac12 m(v_x^2 + v_y^2 + v_z^2) \), so each velocity component is Gaussian with variance \( kT/m \).`,
          String.raw`Many velocities share one speed: they fill a shell of area \( 4\pi v^2 \). So \( f(v) \propto v^2 e^{-mv^2/2kT} \). The constant in front follows from \( \int_0^\infty f\,dv = 1 \).`,
          String.raw`Set \( df/dv = 0 \) for the most likely speed. Integrate \( v f \) for the mean and \( v^2 f \) for the mean square. The three speeds differ because the curve has a long fast tail.`,
          String.raw`A particle of diameter \( d \) hits any other whose centre comes within \( d \). In a time \( t \) it sweeps a tube of volume \( \pi d^2 \langle v_{\mathrm{rel}}\rangle t \), and \( \langle v_{\mathrm{rel}}\rangle = \sqrt2\,\langle v\rangle \). So \( \lambda = 1/(\sqrt2\,\pi d^2 n) \). Collisions trade energy at random and drive any start toward the Maxwell–Boltzmann curve.`,
          String.raw`Real gases depart when the particles are crowded or cold. They take up room, which shrinks the free volume to \( V - Nb \). They attract, which lowers the pressure by \( aN^2/V^2 \). The particles here have size but no attraction, so with collisions on the pressure reads a little above the ideal law when you squeeze.`
        ],
        tryIt: [
          'Raise Temperature from 300 K to 600 K at 100 % volume. Expected: the pressure doubles, from about 1.0 to about 2.0, and the rms speed grows by √2, from 2.20 to 3.11 m/s. The curve gets wider and lower.',
          'Halve the Volume to 50 % at 300 K. Expected: the pressure doubles. The speeds and the curve do not change, because the temperature has not.',
          'Turn collisions off and press Give every particle the same speed. Wait a few seconds, then turn collisions back on. Expected: with collisions off the histogram is one spike and stays one, since wall bounces keep each speed. With collisions on it spreads into the curve within about ten seconds, and the mean speed drops from 2.20 to about 2.03 m/s while the rms stays at 2.20.',
          'With collisions on, squeeze to 30 %. Expected: the mean free path falls to about a third, and the pressure reads several percent above the ideal gas law. The particles have size: that is the b of van der Waals.'
        ],
        facts: [
          'Nitrogen molecules in room air have an rms speed of about 517 m/s at 300 K, and fly only about 70 nm between collisions.',
          'Maxwell derived the speed distribution in 1860. Otto Stern first measured molecular speeds directly in 1920.',
          'The Boltzmann constant is fixed at exactly 1.380649 × 10⁻²³ J/K since the 2019 redefinition of the SI.',
          'Scaled units: particles here have mass 1, diameter 0.2 m and an rms speed of 2.2 m/s at 300 K. Pressure is shown as a multiple of the ideal-gas value at 300 K and full volume. The measured free path runs about 10 % longer than the formula: a particle near a wall has fewer neighbours, and collisions are tested only once per time step, so a few are missed.'
        ],
        refs: [
          'Reif, Fundamentals of Statistical and Thermal Physics',
          'Schroeder, An Introduction to Thermal Physics',
          'Blundell & Blundell, Concepts in Thermal Physics'
        ]
      }
    });
  })();
})();
