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
  var MUTED = '#a3adc9', TEXT = '#e8ecf4';
  var FONT = '11px Inter, system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  var fmt = PW.fmt;
  function signed(x, d) { var s = fmt(x, d); return (x > 0 && parseFloat(s) !== 0 ? '+' : '') + s; }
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
  // A square bar between two points.
  var _p = new THREE.Vector3(), _q = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  function strut(x1, y1, z1, x2, y2, z2, thick, material) {
    _p.set(x1, y1, z1); _q.set(x2, y2, z2);
    var m = box(thick, _p.distanceTo(_q), thick, material);
    m.position.copy(_p).add(_q).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_up, _q.sub(_p).normalize());
    return m;
  }
  // Instance matrix written in place: turn about Z by the unit vector (c, s), scale (sx, sy, 1), then move.
  function setInst(arr, i, x, y, z, c, s, sx, sy) {
    var o = i * 16;
    arr[o] = c * sx; arr[o + 1] = s * sx; arr[o + 2] = 0; arr[o + 3] = 0;
    arr[o + 4] = -s * sy; arr[o + 5] = c * sy; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 1; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
  }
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

  // ───────────────────────── 17. Ideal flow and lift ─────────────────────────
  (function () {
    var A = 0.9, CY = 3.4;             // m: cylinder radius, height of its axis
    var RHO = 1.2;                     // kg/m³, air at sea level
    var XL = 5.5, YH = 3.1;            // m: half width and half height of the flow window
    var NROW = 26, NCOL = 18, NEDGE = NROW * NCOL, NRING = 48, NP = NEDGE + NRING;
    var NT = 7;                        // tail points kept per tracer
    var RMIN = A * 1.002;
    var K_LIFT = 0.06;                 // m of arrow per N/m
    var K_CP = 0.3, CP_CAP = 1.5;      // m of arrow per unit of C_p; longest arrow
    var NARR = 36, HEAD_L = 0.16;
    var ZF = 0.03;                     // the flow plane sits just in front of the cylinder's end face

    // Sign convention. θ is measured anticlockwise from the downstream (+X) direction, seen from the camera.
    // Γ is the circulation taken CLOCKWISE (the top of the cylinder moves with the wind), so
    //   v_r = U (1 − a²/r²) cos θ,      v_θ = −U (1 + a²/r²) sin θ − Γ/(2πr).
    // Positive Γ speeds the air over the top, lowers the pressure there and lifts the cylinder:
    //   L′ = +ρ U Γ along +Y,   C_p(θ) = 1 − (2 sin θ + Γ/(2πUa))²,   sin θ_s = −Γ/(4πUa).
    var px = new Float32Array(NP), py = new Float32Array(NP);      // tracer positions about the axis
    var q2 = new Float32Array(NP);                                 // (speed / U)² at each tracer
    var age = new Float32Array(NP), life = new Float32Array(NP);
    var hx = new Float32Array(NP * NT), hy = new Float32Array(NP * NT);
    var headPos, headCol, tailPos, tailCol, heads, tails;
    var rotor, shafts, pheads, stagA, stagB, liftArrow, windArrow, liftLabel, windLabel, spinLabel, stagLabel;
    var s = { closed: false, tick: 0, spin: 0, U: 1.5, G: 6, key: '' };
    var vx = 0, vy = 0;
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var cSlow = new THREE.Color(C.sky), cMid = new THREE.Color(0xdfe6f5), cFast = new THREE.Color(C.coral);
    var cr = 0, cg = 0, cb = 0;

    var controls = [
      { key: 'U', label: 'Wind speed U', plain: 'Wind speed', lvl: 1, min: 0.5, max: 3, step: 0.1, value: 1.5, unit: 'm/s' },
      { key: 'gamma', label: 'Circulation Γ (spin)', plain: 'Spin rate', lvl: 1, min: -12, max: 12, step: 0.5, value: 6, unit: 'm²/s' },
      { key: 'press', label: 'Show surface pressure', lvl: 2, type: 'toggle', value: true }
    ];

    // Velocity of uniform flow + doublet + clockwise vortex, at (x, y) from the axis.
    function vel(x, y, U, G) {
      var r2 = x * x + y * y, d = A * A / (r2 * r2), g = G / (TAU * r2);
      vx = U * (1 - d * (x * x - y * y)) + g * y;
      vy = -2 * U * d * x * y - g * x;
    }
    function rowY(row) { return -YH + 2 * YH * (row + 0.5) / NROW; }
    // Where the flow stops. On the surface while |Γ| <= 4πUa, on the vertical line through the axis beyond.
    function stagR(U, G) {
      var b = Math.abs(G) / (2 * TAU * U);
      return b > A ? b + Math.sqrt(b * b - A * A) : A;
    }
    function settle(i, x, y, U, G) {
      px[i] = x; py[i] = y; age[i] = 0;
      vel(x, y, U, G);
      q2[i] = (vx * vx + vy * vy) / (U * U);
      for (var k = 0, j = i * NT; k < NT; k++) { hx[j + k] = x; hy[j + k] = y; }
    }
    function respawn(i, U, G) {
      if (i < NEDGE) {
        // Back to the left edge at this tracer's own height, so each row keeps drawing one streamline.
        life[i] = 3 * (2 * XL / U) * (1 + 0.3 * Math.random());
        settle(i, -XL, rowY((i / NCOL) | 0), U, G);
      } else {
        // Trapped fluid: seeds sit between the surface and the free stagnation point.
        var rs = Math.min(stagR(U, G), YH - 0.1);
        var r = RMIN + 0.04 + Math.max(0, rs - RMIN - 0.1) * (i - NEDGE + 0.5) / NRING;
        life[i] = 1e9;
        settle(i, 0, G > 0 ? -r : r, U, G);
      }
    }
    // Midpoint rule (RK2), two substeps per frame. Tested in node: the stream function drifts by < 0.3 % of U·a per crossing.
    function advect(dt, U, G) {
      var closed = Math.abs(G) > 2 * TAU * U * A, i, k, j, x, y, r, mx, my;
      if (closed !== s.closed) {
        s.closed = closed;
        if (closed) for (i = NEDGE; i < NP; i++) respawn(i, U, G);
      }
      var n = closed ? NP : NEDGE, h = dt / 2;
      var shift = ((s.tick++) & 1) === 0;
      for (i = 0; i < n; i++) {
        x = px[i]; y = py[i];
        if (shift) {
          j = i * NT;
          for (k = NT - 1; k > 0; k--) { hx[j + k] = hx[j + k - 1]; hy[j + k] = hy[j + k - 1]; }
          hx[j] = x; hy[j] = y;
        }
        for (k = 0; k < 2; k++) {
          vel(x, y, U, G);
          mx = x + 0.5 * h * vx; my = y + 0.5 * h * vy;
          r = mx * mx + my * my;
          if (r < A * A) { r = A / Math.sqrt(r); mx *= r; my *= r; }
          vel(mx, my, U, G);
          x += h * vx; y += h * vy;
          r = x * x + y * y;
          if (r < RMIN * RMIN) { r = RMIN / Math.sqrt(r); x *= r; y *= r; }
        }
        age[i] += dt;
        if (x > XL || x < -XL - 0.01 || y > YH || y < -YH || age[i] > life[i] || x !== x || y !== y) respawn(i, U, G);
        else { px[i] = x; py[i] = y; q2[i] = (vx * vx + vy * vy) / (U * U); }
      }
    }
    // Colour by speed: sky = slow (high pressure), pale = free stream, coral = fast (suction).
    function ramp(qq) {
      var t = qq * 0.25, c0, c1;
      if (t < 0.25) { c0 = cSlow; c1 = cMid; t *= 4; }
      else { c0 = cMid; c1 = cFast; t = t > 1 ? 1 : (t - 0.25) / 0.75; }
      cr = c0.r + (c1.r - c0.r) * t; cg = c0.g + (c1.g - c0.g) * t; cb = c0.b + (c1.b - c0.b) * t;
    }
    function drawTracers() {
      var n = s.closed ? NP : NEDGE, i, k, a = 0, b, j, f0, f1, x0, y0, x1, y1;
      for (i = 0; i < NP; i++) {
        b = i * 3;
        if (i >= n) {
          headCol[b] = headCol[b + 1] = headCol[b + 2] = 0;
          for (k = 0; k < NT * 6; k++) tailCol[a + k] = 0;
          a += NT * 6;
          continue;
        }
        ramp(q2[i]);
        headPos[b] = px[i]; headPos[b + 1] = CY + py[i]; headPos[b + 2] = ZF;
        headCol[b] = cr; headCol[b + 1] = cg; headCol[b + 2] = cb;
        j = i * NT;
        x0 = px[i]; y0 = py[i]; f0 = 0.75;
        for (k = 0; k < NT; k++) {
          x1 = hx[j + k]; y1 = hy[j + k]; f1 = 0.75 * (1 - (k + 1) / NT);
          tailPos[a] = x0; tailPos[a + 1] = CY + y0; tailPos[a + 2] = ZF;
          tailPos[a + 3] = x1; tailPos[a + 4] = CY + y1; tailPos[a + 5] = ZF;
          tailCol[a] = cr * f0; tailCol[a + 1] = cg * f0; tailCol[a + 2] = cb * f0;
          tailCol[a + 3] = cr * f1; tailCol[a + 4] = cg * f1; tailCol[a + 5] = cb * f1;
          a += 6;
          x0 = x1; y0 = y1; f0 = f1;
        }
      }
      heads.geometry.attributes.position.needsUpdate = true;
      heads.geometry.attributes.color.needsUpdate = true;
      tails.geometry.attributes.position.needsUpdate = true;
      tails.geometry.attributes.color.needsUpdate = true;
    }
    // 36 arrows normal to the surface: pushed in where C_p > 0, pulled out where C_p < 0.
    function drawPressure(U, G, show) {
      shafts.visible = pheads.visible = show;
      if (!show) return;
      var g = G / (TAU * U * A), ma = shafts.instanceMatrix.array, ha = pheads.instanceMatrix.array;
      var ca = shafts.instanceColor.array, cb2 = pheads.instanceColor.array;
      for (var i = 0; i < NARR; i++) {
        var th = (i + 0.5) / NARR * TAU, c = Math.cos(th), sn = Math.sin(th);
        var q = 2 * sn + g, cp = 1 - q * q;
        var len = Math.min(CP_CAP, K_CP * Math.abs(cp));
        if (len < 0.03) {
          setInst(ma, i, 0, CY, ZF, 1, 0, 0, 0);
          setInst(ha, i, 0, CY, ZF, 1, 0, 0, 0);
          continue;
        }
        var hl = Math.min(HEAD_L, 0.5 * len), r0, r1, dx, dy, col;
        if (cp < 0) { r0 = A; r1 = A + len - hl; dx = c; dy = sn; col = cFast; }      // suction: points away from the surface
        else { r0 = A + len; r1 = A + hl; dx = -c; dy = -sn; col = cSlow; }            // push: tip rests on the surface
        // The stock shapes point along +Y; (c, s) = (dy, −dx) turns +Y onto (dx, dy).
        setInst(ma, i, c * r0, CY + sn * r0, ZF, dy, -dx, 1, len - hl);
        setInst(ha, i, c * r1, CY + sn * r1, ZF, dy, -dx, hl / HEAD_L, hl / HEAD_L);
        ca[i * 3] = cb2[i * 3] = col.r; ca[i * 3 + 1] = cb2[i * 3 + 1] = col.g; ca[i * 3 + 2] = cb2[i * 3 + 2] = col.b;
      }
      shafts.instanceMatrix.needsUpdate = pheads.instanceMatrix.needsUpdate = true;
      shafts.instanceColor.needsUpdate = pheads.instanceColor.needsUpdate = true;
    }
    function drawStatics(U, G, show) {
      var key = U + '|' + G + '|' + show;
      if (key === s.key) return;
      s.key = key;
      drawPressure(U, G, show);
      var lift = RHO * U * G;
      liftArrow.setVec(o.set(0, CY, 0.16), v.set(0, K_LIFT * lift, 0));
      liftLabel.position.set(1.25, CY + clamp(K_LIFT * lift, -2.7, 2.7) + (lift >= 0 ? 0.2 : -0.2), 0.16);
      setText(liftLabel, 'Lift ' + fmt(lift, 1) + ' N/m');
      windArrow.setVec(o.set(-5.4, 6.95, 0), v.set(0.5 * U, 0, 0));
      windLabel.position.set(-5.4 + 0.5 * U + 1.25, 6.95, 0);
      setText(windLabel, 'Wind ' + fmt(U, 1) + ' m/s');
      setText(spinLabel, G > 0 ? 'Cylinder spins clockwise' : G < 0 ? 'Cylinder spins anticlockwise' : 'Cylinder not spinning');
      var sv = -G / (2 * TAU * U * A);
      if (Math.abs(sv) <= 1) {
        var ts = Math.asin(sv);
        stagA.visible = stagB.visible = true;
        stagA.position.set(A * Math.cos(ts), CY + A * Math.sin(ts), 0.07);
        stagB.position.set(-A * Math.cos(ts), CY + A * Math.sin(ts), 0.07);
        stagLabel.position.set(-A * Math.cos(ts) - 1.15, CY + A * Math.sin(ts) + (sv > 0 ? 0.3 : -0.3), 0.07);
        stagLabel.visible = true;
      } else {
        var rs = stagR(U, G), y = G > 0 ? -rs : rs;
        stagB.visible = false;
        stagA.visible = stagLabel.visible = rs < YH;
        stagA.position.set(0, CY + y, 0.07);
        stagLabel.position.set(-1.25, CY + y, 0.07);
      }
    }
    function seed(p) {
      var U = clamp(num(p.U, 1.5), 0.2, 6), G = clamp(num(p.gamma, 0), -30, 30), i, row, col, x, y, r;
      s.closed = Math.abs(G) > 2 * TAU * U * A;
      s.tick = 0; s.spin = 0; s.key = '';
      for (i = 0; i < NEDGE; i++) {
        row = (i / NCOL) | 0; col = i % NCOL;
        x = -XL + 2 * XL * (col + (row * 0.618) % 1) / NCOL; y = rowY(row);
        r = Math.sqrt(x * x + y * y);
        if (r < A + 0.05) { x *= (A + 0.05) / r; y *= (A + 0.05) / r; }
        life[i] = 3 * (2 * XL / U) * (1 + 0.3 * Math.random());
        settle(i, x, y, U, G);
      }
      for (i = NEDGE; i < NP; i++) respawn(i, U, G);
      // Let the pattern form before the first frame is shown.
      var steps = Math.min(400, Math.ceil(1.3 * 2 * XL / U / 0.033));
      for (i = 0; i < steps; i++) advect(0.033, U, G);
      rotor.rotation.z = 0;
      drawTracers();
      drawStatics(U, G, !!p.press);
    }

    // For the tasks: the lift the readout prints, and whether its "Stagnation points" row reads "off the surface".
    function liftOf(p) { return RHO * clamp(num(p && p.U, s.U), 0.2, 6) * clamp(num(p && p.gamma, s.G), -30, 30); }
    function ringTrapped(p) {
      var U = clamp(num(p && p.U, s.U), 0.2, 6), G = clamp(num(p && p.gamma, s.G), -30, 30);
      return Math.abs(G / (2 * TAU * U * A)) > 1.0005;
    }

    PW.addStation({
      n: 17,
      title: 'Ideal flow and lift',
      hook: 'Which way does the wind push a spinning cylinder?',
      tagline: 'Why spin makes lift',
      level: 'Upper-division',
      law: 'L′ = ρ·U·Γ',
      text: 'Air flows past a spinning cylinder. The spin speeds the air over the top and slows it underneath. Fast air means low pressure, so the cylinder is pushed up. The same rule lifts a wing. In this ideal flow there is no drag at all.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Slide Spin rate through zero to the other side.',
          done: function () { return s.G < 0; },
          win: 'Reverse the spin and the push reverses too: the lift now points down.' },
        { ask: 'Now make the lift point up again and push it above 30.',
          done: function () { return RHO * s.U * s.G > 30; },
          win: 'More spin and more wind both add lift. This is how a spinning ball curves in the air.' }
      ],
      bet: {
        options: ['Across the wind', 'Straight downwind', 'No push at all'],
        right: 0,
        miss: 'Many expect the wind to shove it downwind. Here the push is across the wind: up or down, as the spin decides.',
        after: 1
      },
      notYet: 'Real air also pushes a spinning ball backward and leaves swirls behind it. What is missing from this perfectly smooth air?',
      tasks: [
        // Anchor and scale. The anchor is the default (1.5 m/s, 6 m²/s: 10.8 N/m on the readout). Each set-up changes
        // one factor of L′ = ρUΓ: a third of the wind (3.6), half as much spin again (16.2), twice the wind (21.6).
        // The readout shows the lift of the present set-up only, and the graph is C_p, so no answer is on screen.
        // A third of the wind comes first: "double U" is Try-it 4, and there the speed-squared rule is furthest off (1.2).
        { text: 'At 1.5 m/s and Γ = 6 m²/s the lift is 10.8 N/m. Change one thing, as below: what is the lift now?',
          hint: 'Lift = ρ · U · Γ. Ask what the change does to each part.',
          guess: { unit: 'N/m', tol: 0.1,
                   value: function (p) { return Math.abs(liftOf(p)); },
                   from: { U: 1.5, gamma: 6 },
                   then: [{ U: 0.5, gamma: 6 }, { U: 1.5, gamma: 9 }, { U: 3, gamma: 6 }],
                   how: 'Lift goes as wind speed times circulation, each counted once. A third of the speed: a third of 10.8 N/m. Half as much circulation again: 16.2 N/m. Twice the speed: twice.',
                   wrong: [
                     // The wing rule, speed squared: (U/1.5)² where this island has U/1.5.
                     { value: function (p) { var U = clamp(num(p && p.U, s.U), 0.2, 6); return U === 1.5 ? null : Math.abs(liftOf(p)) * U / 1.5; },
                       say: 'That is the rule for a wing held at a fixed angle: lift as speed squared. Here the circulation is fixed, so the speed counts once.' }
                   ] } },
        // Challenge. More wind adds lift but puts the stagnation point back on the surface (it leaves when
        // |Γ| > 4πUa = 11.31·U). Swept: every slider step, 26 wind speeds × 49 circulations = 1274 set-ups, read from
        // this island's readout; 90 have the point off the surface. Most lift among them: 14.4 N/m at 1.0 m/s and
        // Γ = ±12; then 13.8 (1.0, ±11.5), 13.0 (0.9, ±12), 12.4 (0.9, ±11.5): eight set-ups pass 12, none with one
        // slider moved from the defaults (the best of those is 3.6 N/m at 0.5 m/s).
        // The flow is steady, so the number is there at once: the engine counts it when it has stood still for half a second.
        { text: 'Get more than 12 N/m of lift, up or down, while the "Stagnation points" row reads "off the surface": a ring of air is then trapped round the cylinder.',
          hint: 'More spin frees the white dot from the surface; more wind puts it back. Lift needs both.',
          at: { U: 1, gamma: 12 },
          score: { unit: 'N/m', better: 'high', best: 14.4, goal: 12,
                   value: function (p) { return ringTrapped(p) ? Math.abs(liftOf(p)) : null; },
                   none: function (p) { return ringTrapped(p) ? null : 'The air still stops on the cylinder, so no ring is trapped: this set-up does not count.'; } } }
      ],
      // Anchored at the default set-up. The 1 % is this island's own C_p (pressure counted from the pressure far away,
      // as C_p does), summed over each half with the weight sin θ: the bottom half gives 1.2 % of the lift, the top 98.8 %.
      why: {
        q: 'At a wind of 1.5 m/s and a spin of 6 m²/s, the cylinder is lifted by 10.8 N/m. What lifts it?',
        options: [
          'The wind pushes up on the underside of the cylinder',
          'Fast air over the top has low pressure: it sucks upward',
          'The spinning surface grips the air and climbs on it'
        ],
        answer: 1,
        because: [
          'Barely: counted from the pressure far away, the underside gives about 1 % of the lift. Nearly all of it is suction on the top, where the air is fastest.',
          'Yes. The spin speeds the air over the top, and fast air has low pressure. The long coral arrows on top show that suction: it is the lift.',
          'It is not grip: this ideal air has no friction, so nothing can grip it, and the drag is exactly zero. All the force is pressure on the surface.'
        ]
      },
      explore: { title: 'Spin makes lift' },
      build: function (g) {
        // Stand, motor and axle, all behind the flow plane.
        var dark = PW.mat(C.slate, { rough: 0.7 });
        var foot = box(1.8, 0.12, 1.1, PW.mat(C.ink, { rough: 0.9 }));
        foot.position.set(0, 0.06, -1.5);
        var post = box(0.24, CY, 0.24, dark);
        post.position.set(0, CY / 2, -1.6);
        var motor = box(0.7, 0.7, 0.5, PW.mat(C.slate, { rough: 0.6, emissive: 0.12 }));
        motor.position.set(0, CY, -1.5);
        g.add(foot, post, motor);

        rotor = new THREE.Group();
        rotor.position.set(0, CY, 0);
        var cg0 = new THREE.CylinderGeometry(A, A, 1.2, 48);
        cg0.rotateX(Math.PI / 2);
        var cyl = new THREE.Mesh(cg0, PW.mat(C.paper, { rough: 0.55 }));
        cyl.position.z = -0.6;
        var stripe = box(A * 0.86, 0.1, 0.02, PW.mat(C.coral, { emissive: 0.7 }));
        stripe.position.set(A * 0.5, 0, 0.012);
        var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16), PW.mat(C.slate, { rough: 0.5 }));
        hub.rotation.x = Math.PI / 2;
        hub.position.z = 0.016;
        rotor.add(cyl, stripe, hub);
        g.add(rotor);

        // Window frame and a metre scale along the bottom edge.
        var y0 = CY - YH, y1 = CY + YH, list = [
          -XL, y0, 0, XL, y0, 0, XL, y0, 0, XL, y1, 0, XL, y1, 0, -XL, y1, 0, -XL, y1, 0, -XL, y0, 0
        ];
        for (var m = -5; m <= 5; m++) list.push(m, y0, 0, m, y0 + (m % 2 === 0 ? 0.16 : 0.09), 0);
        g.add(segments(list, C.steel, 0.55));
        for (m = -4; m <= 4; m += 2) tag(g, m === 4 ? '4 m' : String(m), m, y0 - 0.16, 0, 0.2, MUTED);

        // Tracers: bright heads and short fading tails. Additive, so a faded tail simply vanishes.
        headPos = new Float32Array(NP * 3); headCol = new Float32Array(NP * 3);
        tailPos = new Float32Array(NP * NT * 6); tailCol = new Float32Array(NP * NT * 6);
        var hg = new THREE.BufferGeometry();
        hg.setAttribute('position', new THREE.BufferAttribute(headPos, 3).setUsage(THREE.DynamicDrawUsage));
        hg.setAttribute('color', new THREE.BufferAttribute(headCol, 3).setUsage(THREE.DynamicDrawUsage));
        heads = new THREE.Points(hg, new THREE.PointsMaterial({
          size: 0.085, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
        }));
        var tg = new THREE.BufferGeometry();
        tg.setAttribute('position', new THREE.BufferAttribute(tailPos, 3).setUsage(THREE.DynamicDrawUsage));
        tg.setAttribute('color', new THREE.BufferAttribute(tailCol, 3).setUsage(THREE.DynamicDrawUsage));
        tails = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({
          vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
        }));
        heads.frustumCulled = tails.frustumCulled = false;
        g.add(tails, heads);

        // Pressure arrows: one instanced set of shafts, one of heads.
        var sg = new THREE.BoxGeometry(0.04, 1, 0.04);
        sg.translate(0, 0.5, 0);
        var kg = new THREE.ConeGeometry(0.085, HEAD_L, 10);
        kg.translate(0, HEAD_L / 2, 0);
        var am = new THREE.MeshBasicMaterial({ color: 0xffffff });
        shafts = new THREE.InstancedMesh(sg, am, NARR);
        pheads = new THREE.InstancedMesh(kg, am, NARR);
        for (var i = 0; i < NARR; i++) { shafts.setColorAt(i, cSlow); pheads.setColorAt(i, cSlow); }
        shafts.frustumCulled = pheads.frustumCulled = false;
        g.add(shafts, pheads);

        var dot = new THREE.SphereGeometry(0.075, 14, 10), white = PW.mat(C.white, { emissive: 0.9 });
        stagA = new THREE.Mesh(dot, white);
        stagB = new THREE.Mesh(dot, white);
        g.add(stagA, stagB);
        stagLabel = tag(g, 'air stops here', 0, 0, 0, 0.22);

        liftArrow = PW.arrow(C.mint);
        windArrow = PW.arrow(C.sky);
        g.add(liftArrow, windArrow);
        liftLabel = tag(g, 'Lift', 0, 0, 0, 0.3, css(C.mint));
        windLabel = tag(g, 'Wind', 0, 0, 0, 0.26, css(C.sky));
        spinLabel = tag(g, 'Cylinder spins clockwise', 3.4, 6.95, 0, 0.26);
        tag(g, 'Drag = 0', 2.2, CY, 0.16, 0.24, MUTED);
        // voyage: what travels on. The stagnation dot leaves the window at strong spin, so it is listed only when shown.
        this.anchors = function () {
          var a = { cylinder: rotor, motor: motor };
          if (stagA.visible) a.stagnation = stagA;
          return a;
        };
        this.voyageStands = [foot, post];

        seed(defaults(controls));
      },
      reset: seed,
      update: function (dt, p) {
        var U = clamp(num(p.U, 1.5), 0.2, 6), G = clamp(num(p.gamma, 0), -30, 30);
        dt = Math.min(dt, 0.05);
        if (!(dt > 0)) return;
        s.U = U; s.G = G;
        advect(dt, U, G);
        // The mark turns at the rate that gives the surface the same circulation: Γ = 2πa · (ω a).
        s.spin = (s.spin - G / (TAU * A * A) * dt) % TAU;
        rotor.rotation.z = s.spin;
        drawTracers();
        drawStatics(U, G, !!p.press);
      },
      readout: function (p) {
        var U = clamp(num(p && p.U, s.U), 0.2, 6), G = clamp(num(p && p.gamma, s.G), -30, 30);
        var g = G / (TAU * U * A), sv = -g / 2, where;
        if (Math.abs(sv) < 1e-9) where = 'front and back, on the midline';
        else if (Math.abs(sv) < 0.9995) where = fmt(Math.abs(Math.asin(sv)) / DEG, 1) + '° ' + (sv < 0 ? 'below' : 'above') + ' the midline';
        else if (Math.abs(sv) <= 1.0005) where = 'merged at the ' + (sv < 0 ? 'bottom' : 'top');
        else where = 'off the surface, ' + fmt(stagR(U, G), 2) + ' m ' + (sv < 0 ? 'below' : 'above') + ' the axis';
        var lift = RHO * U * G;
        return [
          ['Lift per metre of span', fmt(Math.abs(lift), 1) + ' N/m' + (lift > 0 ? ' up' : lift < 0 ? ' down' : '')],
          ['Drag', '0 N/m, exactly'],
          ['Stagnation points', where],
          ['Fastest surface speed', fmt(2 * U + Math.abs(G) / (TAU * A), 2) + ' m/s'],
          ['Lowest pressure coefficient C_p', fmt(1 - Math.pow(2 + Math.abs(g), 2), 2)]
        ];
      },
      panel: {
        title: 'Pressure around the cylinder',
        draw: function (ctx, w, h, p) {
          var U = clamp(num(p && p.U, s.U), 0.2, 6), G = clamp(num(p && p.gamma, s.G), -30, 30);
          var g = G / (TAU * U * A), n = 91, i;
          var lo = 1 - Math.pow(2 + Math.abs(g), 2);
          var opt = { xmin: 0, xmax: 180, ymin: Math.min(-4, Math.floor(lo - 0.5)), ymax: 2,
            xLabel: 'angle from the rear point (°)', yLabel: 'C_p', xTicks: 4, yTicks: 4 };
          var ax = PW.axes(ctx, w, h, opt), f = frame(ax, opt);
          var xs = new Array(n), top = new Array(n), bot = new Array(n);
          for (i = 0; i < n; i++) {
            var th = i / (n - 1) * Math.PI, q = 2 * Math.sin(th);
            xs[i] = th / DEG; top[i] = 1 - (q + g) * (q + g); bot[i] = 1 - (g - q) * (g - q);
          }
          // The gap between the two curves, weighted by sin θ, adds up to the lift.
          clipTo(ctx, f);
          ctx.beginPath();
          for (i = 0; i < n; i++) ctx[i ? 'lineTo' : 'moveTo'](ax.X(xs[i]), ax.Y(top[i]));
          for (i = n - 1; i >= 0; i--) ctx.lineTo(ax.X(xs[i]), ax.Y(bot[i]));
          ctx.closePath();
          ctx.fillStyle = rgba(g >= 0 ? C.mint : C.coral, 0.28);
          ctx.fill();
          ctx.strokeStyle = 'rgba(232,236,244,0.25)';
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(f.l, ax.Y(0)); ctx.lineTo(f.r, ax.Y(0)); ctx.stroke();
          ctx.restore();
          PW.plotLine(ctx, ax, xs, bot, css(C.sky), 2);
          PW.plotLine(ctx, ax, xs, top, css(C.amber), 2);
          note(ctx, 'top half', f.l + 8, f.b - 34, css(C.amber));
          note(ctx, 'bottom half', f.l + 8, f.b - 21, css(C.sky));
          note(ctx, g === 0 ? 'no gap: no lift' : 'shaded gap: lift ' + (g > 0 ? 'up' : 'down'), f.l + 8, f.b - 8, css(g >= 0 ? C.mint : C.coral));
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\rho\left(\frac{\partial \mathbf v}{\partial t} + (\mathbf v\cdot\nabla)\mathbf v\right) = -\nabla p`,
            note: 'Euler\'s equation: Newton\'s second law for a fluid with no friction.' },
          { tex: String.raw`\nabla\cdot\mathbf v = 0,\quad \nabla\times\mathbf v = 0 \;\Longrightarrow\; \mathbf v = \nabla\phi,\quad \nabla^2\phi = 0`,
            note: 'Flow that keeps its density and has no local spin comes from a potential that obeys Laplace\'s equation.' },
          { tex: String.raw`\phi = U\left(r + \frac{a^2}{r}\right)\cos\theta \;-\; \frac{\Gamma}{2\pi}\,\theta`,
            note: 'Uniform wind, plus a doublet that makes the cylinder, plus a vortex of clockwise circulation Γ.' },
          { tex: String.raw`C_p \equiv \frac{p - p_\infty}{\tfrac12\rho U^2} = 1 - \frac{v^2}{U^2} = 1 - \left(2\sin\theta + \frac{\Gamma}{2\pi U a}\right)^{2}`,
            note: 'Bernoulli turns surface speed into surface pressure: fast air, low pressure.' },
          { tex: String.raw`L' = -\oint p\,\sin\theta\; a\,d\theta = \rho\,U\,\Gamma, \qquad D' = -\oint p\,\cos\theta\; a\,d\theta = 0`,
            note: 'The Kutta–Joukowski theorem: lift per metre of span is density × speed × circulation. The drag is exactly zero.' },
          { tex: String.raw`\sin\theta_s = -\frac{\Gamma}{4\pi U a}`,
            note: 'Where the air stops on the surface. The two points meet when |Γ| = 4πUa and leave the surface beyond.' }
        ],
        derive: [
          String.raw`Start from Newton's law for a small parcel of fluid with no viscosity. That is Euler's equation. Its curl shows that a flow which starts with no vorticity, \( \nabla\times\mathbf v = 0 \), keeps none (Kelvin's theorem).`,
          String.raw`No vorticity means \( \mathbf v = \nabla\phi \). Constant density means \( \nabla\cdot\mathbf v = 0 \). Together they give \( \nabla^2\phi = 0 \). This equation is linear, so solutions can be added.`,
          String.raw`Add three solutions: the wind \( Ur\cos\theta \), a doublet \( Ua^2\cos\theta/r \), and a vortex \( -\Gamma\theta/2\pi \). The doublet strength is fixed by the wall: \( v_r = U(1 - a^2/r^2)\cos\theta \) vanishes at \( r = a \). The vortex has no radial flow, so any \( \Gamma \) is allowed.`,
          String.raw`On the surface the speed is \( v_\theta = -\left(2U\sin\theta + \Gamma/2\pi a\right) \). It is zero where \( \sin\theta_s = -\Gamma/(4\pi U a) \). For \( |\Gamma| > 4\pi U a \) there is no such angle: the stagnation point moves into the fluid and a ring of air stays trapped around the cylinder.`,
          String.raw`For steady flow Euler's equation integrates along a streamline to Bernoulli's law, \( p + \tfrac12\rho v^2 = p_\infty + \tfrac12\rho U^2 \). This gives \( C_p(\theta) \) on the surface.`,
          String.raw`The force is \( -\oint p\,\hat{\mathbf n}\,a\,d\theta \). In the lift integral only the cross term \( 4\sin\theta\cdot\Gamma/(2\pi U a) \) survives, because \( \int_0^{2\pi}\sin^2\theta\,d\theta = \pi \). The result is \( L' = \rho U\Gamma \). In the drag integral every term averages to zero: d'Alembert's paradox.`,
          String.raw`A real fluid sticks to the wall. A thin boundary layer forms, separates at the back and leaves a wake: that is drag. The same friction lets a spinning cylinder drag air around and set \( \Gamma \) (the Magnus effect). On a wing the sharp trailing edge sets \( \Gamma \): the flow must leave the edge smoothly (the Kutta condition). Then \( L' = \rho U\Gamma \) gives the lift.`,
          String.raw`This scene uses real units: metres, m/s and air of density \( 1.2\ \mathrm{kg/m^3} \). Positive \( \Gamma \) means clockwise spin, with the top of the cylinder moving with the wind. The tracers are moved with a midpoint (RK2) step.`
        ],
        tryIt: [
          'Set Γ to 0. Expected: the pattern is the same above and below, and the same in front and behind. Lift is 0, the air stops at the front and rear points, the fastest speed is 2U and the lowest C_p is −3.',
          'Set U = 1.5 m/s and Γ = 6 m²/s. Expected: lift 1.2 × 1.5 × 6 = 10.8 N/m upward, and both stagnation points sit 20.7° below the midline.',
          'Set U = 0.5 m/s and raise Γ past 4πUa ≈ 5.7 m²/s. Expected: the two white dots meet at the bottom, then one dot leaves the surface. A ring of air now circles the cylinder and never escapes.',
          'Keep Γ fixed and double U, then flip the sign of Γ. Expected: doubling U doubles the lift, it does not rise four times. Flipping Γ flips the lift, and the pressure arrows stay mirror-symmetric front to back, so the drag stays zero.'
        ],
        facts: [
          'A spinning ball feels the same sideways force, the Magnus effect. It bends a free kick, a curveball and a sliced golf shot.',
          'Anton Flettner\'s rotor ship, driven by two tall spinning cylinders instead of sails, crossed the Atlantic in 1926.',
          'A real cylinder in a real wind has a drag coefficient of about 1, not 0. The missing drag comes from the wake that viscosity creates.',
          'Air at sea level has a density of about 1.2 kg/m³, the value used here.'
        ],
        refs: [
          'Acheson, Elementary Fluid Dynamics',
          'Batchelor, An Introduction to Fluid Dynamics',
          'Kundu and Cohen, Fluid Mechanics'
        ],
        hood: {
          model: String.raw`Steady, incompressible flow without vorticity, in two dimensions, past a cylinder of radius \(a = 0.9\) m: uniform wind plus a doublet plus a point vortex. The code uses the velocity directly: \(v_x = U[1 - a^2(x^2-y^2)/r^4] + \Gamma y/(2\pi r^2)\), \(v_y = -2Ua^2xy/r^4 - \Gamma x/(2\pi r^2)\), positive \(\Gamma\) clockwise. Air density \(\rho = 1.2\ \mathrm{kg/m^3}\). Lift and pressure are not measured from the tracers: they are the closed forms \(L' = \rho U\Gamma\) and \(C_p = 1 - (2\sin\theta + \Gamma/2\pi Ua)^2\).`,
          method: String.raw`468 tracers on 26 rows, plus 48 for the trapped ring when \(|\Gamma| > 4\pi Ua\), are moved by the midpoint rule with two substeps per frame; the author's node test found the stream function drifting by under 0.3 % of \(Ua\) per crossing. A tracer that would enter the cylinder is put back at \(1.002\,a\). One that leaves the 11 m by 6.2 m window, or is older than three to four crossing times, restarts at the left edge on its own row. On reset the flow is run ahead for up to 400 steps of 33 ms. Random numbers set tracer lifetimes only.`,
          observables: String.raw`Lift per metre: \(\rho U\Gamma\). Drag: the constant zero of the theory, not a measurement. Stagnation points: \(\sin\theta_s = -\Gamma/(4\pi Ua)\); beyond \(|\Gamma| = 4\pi Ua\), one point at distance \(b+\sqrt{b^2-a^2}\) from the axis with \(b = |\Gamma|/(4\pi U)\). Fastest surface speed: \(2U + |\Gamma|/(2\pi a)\). Lowest \(C_p\): \(1-(2+|\Gamma|/2\pi Ua)^2\). The graph is \(C_p\) on the top and bottom halves against the angle from the rear point; the shaded gap, weighted by \(\sin\theta\), adds up to the lift. Tracer colour is \((v/U)^2\): blue slow, pale at wind speed, full coral from \(v = 2U\).`,
          units: String.raw`SI and real time: metres, m/s, newtons per metre of span. The lift arrow is 0.06 m per N/m. Pressure arrows are 0.3 m per unit of \(C_p\), capped at 1.5 m, and left out below 0.03 m. The mark on the cylinder turns at \(\Gamma/(2\pi a^2)\), the rate at which a solid surface would carry the same circulation; the flow itself knows nothing of the wall's motion.`,
          limits: String.raw`No viscosity: so no boundary layer, no separation, no wake and no drag. A real cylinder in this wind has a drag coefficient of order 1 and sheds vortices. \(\Gamma\) is a free number here; in a real fluid viscosity sets it from the spin, and it comes out well below the surface value. On real balls the sideways force can even reverse, when the boundary layer turns turbulent on one side first. Two dimensions only: no ends, no trailing vortices.`,
          open: String.raw`Whether smooth solutions of the Navier–Stokes equations exist for all time in three dimensions is unsolved (a Clay Millennium problem). How ideal flow relates to real flow as viscosity goes to zero is tied to Onsager's 1949 conjecture on energy loss without viscosity, proved in full only in 2018, when Isett completed the half left open since 1994. When and why the Magnus force reverses on a spinning sphere was mapped as late as 2014 (Kim and others).`,
          primary: [
            'Magnus, Annalen der Physik 164, 1 (1853)',
            'Rayleigh, Messenger of Mathematics 7, 14 (1877)',
            'Prandtl, Verhandlungen des III. Internationalen Mathematiker-Kongresses, Heidelberg 1904, 484 (1905)',
            'Kim, Choi, Park and Yoo, Journal of Fluid Mechanics 754, R2 (2014)',
            'Isett, Annals of Mathematics 188, 871 (2018)'
          ]
        }
      },
      data: function (p) {
        var U = clamp(num(p && p.U, s.U), 0.2, 6), G = clamp(num(p && p.gamma, s.G), -30, 30), g = G / (TAU * U * A), R = rowsOf(17, 91, 3);
        for (var i = 0; i < 91; i++) { var q = 2 * Math.sin(i / 90 * Math.PI); R[i][0] = 2 * i; R[i][1] = 1 - (q + g) * (q + g); R[i][2] = 1 - (g - q) * (g - q); }
        return { title: 'Pressure around the cylinder', cols: ['angle from the rear point (deg)', 'C_p top half', 'C_p bottom half'], rows: R };
      }
    });
  })();

  // ───────────────────────── 18. Phase transitions ─────────────────────────
  (function () {
    var L = 48, N = L * L;
    var TC = 2 / Math.log(1 + Math.SQRT2);     // exact critical temperature, in units of J/k_B
    var W = 6.5, PITCH = W / L;                // m: board width, tile spacing
    var TILT = 24 * DEG, BY = 0.75;            // lean of the board, height of its lower edge
    var SWEEP_RATE = 300;                      // single-flip sweeps per second
    var T_MIN = 0.5, T_MAX = 5, NBIN = 91;     // one bin of the trail per slider step of 0.05
    var TX = 4.55, TY0 = 0.9, TK = 0.9;        // thermometer: x, height of T = 0, metres per unit of T
    var MX = -4.55, MY = 3.15, MK = 1.75;      // magnetisation gauge: x, height of m = 0, metres per unit of m

    var spin = new Int8Array(N), shown = new Int8Array(N);
    var up = new Int32Array(N), dn = new Int32Array(N), lf = new Int32Array(N), rt = new Int32Array(N);
    var acc = new Float64Array(10), stack = new Int32Array(N);
    var binM = new Float32Array(NBIN), binOn = new Uint8Array(NBIN);
    var st = { T: -1, h: 0, want: false, wolff: false, clicks: 0, sumAbs: 0, cnt: 0, warm: 0, m: 0, sweepAcc: 0, budget: 0 };
    var tiles, mercury, needle, tLabel, mLabel, hArrow, hLabel;
    var cUp = new THREE.Color(C.amber), cDn = new THREE.Color(0x27407a);
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var curves = null;

    (function () {
      for (var i = 0; i < N; i++) {
        var x = i % L, y = (i / L) | 0;
        rt[i] = y * L + (x + 1) % L; lf[i] = y * L + (x + L - 1) % L;
        up[i] = ((y + 1) % L) * L + x; dn[i] = ((y + L - 1) % L) * L + x;
      }
    })();

    var controls = [
      { key: 'T', label: 'Temperature T', plain: 'Temperature', lvl: 1, hardMin: 0.05, hardMax: 50, min: T_MIN, max: T_MAX, step: 0.01, value: 2.27, unit: 'J/k' },
      { key: 'h', label: 'Outside field h', plain: 'Pull of an outside magnet', lvl: 2, hardMin: -5, hardMax: 5, min: -1, max: 1, step: 0.05, value: 0, unit: 'J' },
      { key: 'algo', label: 'Moves', plain: 'How the tiles flip', lvl: 2, type: 'select', value: 'metro', options: [
        { value: 'metro', label: 'Single flips (Metropolis)' },
        { value: 'wolff', label: 'Clusters (Wolff)' }
      ] },
      { key: 'scramble', label: 'Scramble the spins', plain: 'Scramble the tiles', lvl: 1, type: 'button' }
    ];

    // Acceptance min(1, e^(−ΔE/T)) with ΔE = 2s(J·Σ_nn + h), J = 1, k_B = 1.
    // Index: (s·Σ_nn + 4)/2, plus 5 when s = +1.
    function setTable(T, h) {
      for (var k = 0; k < 5; k++) {
        var sn = 2 * k - 4;
        acc[k] = Math.min(1, Math.exp(-2 * (sn - h) / T));
        acc[k + 5] = Math.min(1, Math.exp(-2 * (sn + h) / T));
      }
    }
    function sweep() {
      for (var n = 0; n < N; n++) {
        var i = (Math.random() * N) | 0, s = spin[i];
        var a = acc[((s * (spin[up[i]] + spin[dn[i]] + spin[lf[i]] + spin[rt[i]]) + 4) >> 1) + (s > 0 ? 5 : 0)];
        if (a >= 1 || Math.random() < a) spin[i] = -s;
      }
    }
    // Wolff: grow a cluster of like spins, joining each like neighbour with probability 1 − e^(−2J/T); flip it whole. Valid at h = 0.
    function wolff(T) {
      var pAdd = 1 - Math.exp(-2 / T), i = (Math.random() * N) | 0, s = spin[i], top = 0, size = 1, j;
      spin[i] = -s; stack[top++] = i;
      while (top > 0) {
        i = stack[--top];
        j = up[i]; if (spin[j] === s && Math.random() < pAdd) { spin[j] = -s; stack[top++] = j; size++; }
        j = dn[i]; if (spin[j] === s && Math.random() < pAdd) { spin[j] = -s; stack[top++] = j; size++; }
        j = lf[i]; if (spin[j] === s && Math.random() < pAdd) { spin[j] = -s; stack[top++] = j; size++; }
        j = rt[i]; if (spin[j] === s && Math.random() < pAdd) { spin[j] = -s; stack[top++] = j; size++; }
      }
      return size;
    }
    function scramble() { for (var i = 0; i < N; i++) spin[i] = Math.random() < 0.5 ? 1 : -1; }
    function magnetisation() { var m = 0; for (var i = 0; i < N; i++) m += spin[i]; return m / N; }
    function energy(h) {
      var e = 0, m = 0;
      for (var i = 0; i < N; i++) { e -= spin[i] * (spin[rt[i]] + spin[up[i]]); m += spin[i]; }
      return (e - h * m) / N;
    }
    function onsager(T) { return T >= TC ? 0 : Math.pow(1 - Math.pow(Math.sinh(2 / T), -4), 0.125); }
    function restartStats() { st.sumAbs = 0; st.cnt = 0; st.warm = 1; }
    // Mean field: m = tanh(4m/T), by bisection.
    function meanField(T) {
      if (T >= 4) return 0;
      var lo = 1e-9, hi = 1, mid;
      for (var k = 0; k < 50; k++) { mid = (lo + hi) / 2; if (mid - Math.tanh(4 * mid / T) < 0) lo = mid; else hi = mid; }
      return hi;
    }

    function draw(T, h) {
      var ca = tiles.instanceColor.array, changed = false, i, s, c;
      for (i = 0; i < N; i++) {
        s = spin[i];
        if (s !== shown[i]) {
          shown[i] = s; c = s > 0 ? cUp : cDn;
          ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b;
          changed = true;
        }
      }
      if (changed) tiles.instanceColor.needsUpdate = true;
      var tt = clamp(T, 0.02, 5.2);
      mercury.scale.y = tt * TK;
      mercury.position.y = TY0 + tt * TK / 2;
      setText(tLabel, 'T = ' + fmt(T, 2));
      needle.position.y = MY + clamp(st.m, -1, 1) * MK;
      setText(mLabel, 'm = ' + signed(st.m, 2));
      hArrow.setVec(o.set(MX - 0.75, MY, 0.4), v.set(0, 1.5 * clamp(h, -1.2, 1.2), 0));
      setText(hLabel, h === 0 ? 'no field' : 'field ' + (h > 0 ? 'up' : 'down'));
    }

    function reset(p) {
      var T = clamp(num(p.T, 2.27), 0.05, 50), h = clamp(num(p.h, 0), -5, 5), i;
      st.T = T; st.h = h;
      st.want = p.algo === 'wolff'; st.wolff = st.want && h === 0;
      st.clicks = p.scramble | 0;
      st.sweepAcc = 0; st.budget = 0;
      setTable(T, h);
      scramble();
      for (i = 0; i < 40; i++) sweep();
      if (h === 0) for (i = 0; i < 20; i++) wolff(T);
      for (i = 0; i < NBIN; i++) binOn[i] = 0;
      restartStats();
      st.m = magnetisation();
      draw(T, h);
    }

    function buildCurves() {
      var xs = [], ys = [], mx = [], my = [], i, T, u;
      for (i = 0; i <= 120; i++) {              // crowd the samples near T_c, where the curve drops like a cliff
        u = 1 - i / 120;
        T = TC - (TC - T_MIN) * u * u * u;
        xs.push(T); ys.push(onsager(T));
      }
      xs.push(T_MAX); ys.push(0);
      for (i = 0; i <= 120; i++) {              // mean field: m = tanh(4m/T), solved by bisection
        u = 1 - i / 120;
        T = 4 - (4 - T_MIN) * u * u;
        var lo = 1e-9, hi = 1, mid;
        if (T >= 4) hi = 0;
        else for (var k = 0; k < 50; k++) { mid = (lo + hi) / 2; if (mid - Math.tanh(4 * mid / T) < 0) lo = mid; else hi = mid; }
        mx.push(T); my.push(hi);
      }
      mx.push(T_MAX); my.push(0);
      curves = { xs: xs, ys: ys, mx: mx, my: my };
    }

    PW.addStation({
      n: 18,
      title: 'Phase transitions',
      hook: 'At what temperature do thousands of tiny magnets start to agree?',
      tagline: 'Order begins at one temperature',
      level: 'Graduate',
      law: 'm ∝ (T_c − T)^(1/8)',
      text: 'Each tile is a tiny magnet, up (amber) or down (blue). Neighbours like to agree; heat shakes them apart. Below T_c ≈ 2.27 one colour starts to win, by more the colder it gets. At T_c there are patches of every size. A scrambled cold board can stay stuck in stripes for a while.',
      controls: controls,
      readoutCore: 2,
      quest: [
        // Judged by the bond energy per tile, −2 when every neighbour agrees: big patches count, whether one colour or stripes.
        { ask: 'Cool the board until the tiles gather into big patches of one colour.',
          done: function () { return st.T > 0 && st.T < TC && energy(0) < -1.7; },
          win: 'Below about 2.3 neighbours start to agree, and the tiles gather into big patches of one colour.' },
        { ask: 'Now warm it up again until the big patches break into speckles.',
          done: function () { return st.T > TC && energy(0) > -1.2; },
          win: 'Above about 2.3 heat shakes neighbours apart and the patches cannot hold. The tipping point is the same both ways.' }
      ],
      bet: {
        options: ['Only when nearly frozen', 'Bit by bit while cooling', 'Suddenly, at one temperature'],
        right: 2,
        miss: 'Many expect order to creep in slowly as it cools. Instead big patches form below one tipping temperature, near 2.3, and break above it.',
        after: 1
      },
      notYet: 'Water freezes and boils just as suddenly. But molecules are not tiles that point up or down, so what makes them agree?',
      notYetAt: 33,
      // No tasks. No prediction: the law here is m ∝ (T_c − T)^(1/8) and Onsager's formula, neither a ratio to work
      // in the head, and the board itself is a noisy sample. No boundary: the one threshold, T_c, is the quest.
      // The why is anchored at T = 2, h = 0: three runs of 10 s gave m = +0.916, +0.925, +0.915 (Onsager 0.911), and
      // the card's thermometer said 4 % of tiles in the minority; one run at T = 1.5 ended at −0.987, the other colour.
      why: {
        q: 'At T = 2 with no outside field, the magnetisation settles near 0.91: about 19 tiles in 20 show one colour. The rules treat both colours alike. Why does one win?',
        options: [
          'Cold tiles stop flipping, so the board freezes',
          'Agreeing neighbours have lower energy than disagreeing ones',
          'A chance lead grows: the majority pulls its neighbours over'
        ],
        answer: 2,
        because: [
          'It is not freezing: at T = 2 tiles still flip all the time, and a frozen scramble would stay half and half. Something makes one colour grow.',
          'True, but that holds at every temperature, also at 3.5 where neither colour wins. And it favours neither colour. What tips the balance?',
          'Yes. Below T_c agreement beats the shaking: a leading patch pulls its neighbours over and grows. Which colour wins is chance: scramble and it may be the other.'
        ]
      },
      // Sweep: "Magnetisation per spin, now" (row 1) and "Energy per spin" (row 3) are one moment of a board that
      // is still moving 4 s into a run, not results.
      sweep: { rows: [0, 2, 4] },
      explore: { title: 'Tiny magnets', start: { T: 3.5 } },
      build: function (g) {
        var cz = -0.2, half = W / 2;
        var by = BY + half * Math.cos(TILT);
        var board = new THREE.Group();
        board.position.set(0, by, cz);
        board.rotation.x = -TILT;
        g.add(board);

        var back = box(W + 0.36, W + 0.36, 0.14, PW.mat(C.ink, { rough: 0.9 }));
        back.position.z = -0.09;
        board.add(back);
        var rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W + 0.36, W + 0.36, 0.14)),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.7 }));
        rim.position.z = -0.09;
        board.add(rim);

        tiles = new THREE.InstancedMesh(new THREE.PlaneGeometry(PITCH * 0.92, PITCH * 0.92),
          new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
        var m4 = new THREE.Matrix4();
        for (var i = 0; i < N; i++) {
          m4.makeTranslation(((i % L) - (L - 1) / 2) * PITCH, (((i / L) | 0) - (L - 1) / 2) * PITCH, 0);
          tiles.setMatrixAt(i, m4);
          tiles.setColorAt(i, cDn);
          shown[i] = -1;
        }
        tiles.instanceMatrix.needsUpdate = true;
        tiles.frustumCulled = false;
        board.add(tiles);

        // Easel: a ledge under the board and two legs behind it.
        var wood = PW.mat(C.slate, { rough: 0.75 });
        var ledge = box(W + 0.8, 0.14, 0.5, wood);
        ledge.position.set(0, BY - 0.2, cz + half * Math.sin(TILT) + 0.05);
        g.add(ledge);
        var ty = by + 0.55 * half * Math.cos(TILT), tz = cz - 0.55 * half * Math.sin(TILT) - 0.18;
        var legs = [strut(-2.4, ty, tz, -2.4, 0, -3.3, 0.14, wood), strut(2.4, ty, tz, 2.4, 0, -3.3, 0.14, wood),
          strut(-2.4, BY - 0.2, cz + 1.2, -2.4, 0, cz + 1.2, 0.14, wood), strut(2.4, BY - 0.2, cz + 1.2, 2.4, 0, cz + 1.2, 0.14, wood)];
        g.add(legs[0], legs[1]);
        g.add(legs[2], legs[3]);

        // Thermometer on the right, with T_c marked.
        var z = 0.4;
        var tube = box(0.3, T_MAX * TK + 0.3, 0.12, PW.mat(C.ink, { rough: 0.8 }));
        tube.position.set(TX, TY0 + T_MAX * TK / 2, z - 0.08);
        var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 12), PW.mat(C.coral, { emissive: 0.8 }));
        bulb.position.set(TX, TY0 - 0.2, z);
        mercury = box(0.14, 1, 0.14, PW.mat(C.coral, { emissive: 0.8 }));
        mercury.position.set(TX, TY0 + 0.5, z);
        var tcMark = box(0.5, 0.035, 0.16, PW.mat(C.white, { emissive: 0.9 }));
        tcMark.position.set(TX, TY0 + TC * TK, z);
        g.add(tube, bulb, mercury, tcMark);
        var ticks = [];
        for (var k = 1; k <= 5; k++) {
          ticks.push(TX + 0.15, TY0 + k * TK, z, TX + 0.3, TY0 + k * TK, z);
          tag(g, String(k), TX + 0.5, TY0 + k * TK, z, 0.2, MUTED);
        }
        g.add(segments(ticks, C.steel, 0.8));
        tag(g, 'T_c', TX - 0.55, TY0 + TC * TK, z, 0.24);
        tLabel = tag(g, 'T = 2.27', TX, TY0 + T_MAX * TK + 0.5, z, 0.3, css(C.coral));

        // Magnetisation gauge on the left, and the outside field beside it.
        var rail = box(0.3, 2 * MK + 0.3, 0.12, PW.mat(C.ink, { rough: 0.8 }));
        rail.position.set(MX, MY, z - 0.08);
        needle = box(0.46, 0.09, 0.16, PW.mat(C.amber, { emissive: 0.8 }));
        needle.position.set(MX, MY, z);
        g.add(rail, needle);
        g.add(segments([
          MX - 0.3, MY + MK, z, MX - 0.15, MY + MK, z,
          MX - 0.3, MY, z, MX - 0.15, MY, z,
          MX - 0.3, MY - MK, z, MX - 0.15, MY - MK, z
        ], C.steel, 0.8));
        tag(g, '+1', MX + 0.5, MY + MK, z, 0.2, MUTED);
        tag(g, '0', MX + 0.5, MY, z, 0.2, MUTED);
        tag(g, '−1', MX + 0.5, MY - MK, z, 0.2, MUTED);
        mLabel = tag(g, 'm = 0.00', MX, MY + MK + 0.5, z, 0.3, css(C.amber));
        hArrow = PW.arrow(C.violet);
        g.add(hArrow);
        hLabel = tag(g, 'no field', MX - 0.4, MY - MK - 0.5, z, 0.24, css(C.violet));
        this.handles = [ { key: 'scramble', 'in': board, at: function () { return [0, 0, 0.1]; } } ];   // tap the board
        this.anchors = { board: board, bulb: bulb, needle: needle };   // voyage: what travels on
        this.voyageStands = [ledge].concat(legs);

        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        var T = clamp(num(p.T, 2.27), 0.05, 50), h = clamp(num(p.h, 0), -5, 5);
        var want = p.algo === 'wolff', useWolff = want && h === 0, i;
        dt = Math.min(dt, 0.05);
        if (!(dt > 0)) return;
        if ((p.scramble | 0) !== st.clicks) { st.clicks = p.scramble | 0; scramble(); restartStats(); }
        if (T !== st.T || h !== st.h || want !== st.want) {
          st.T = T; st.h = h; st.want = want; st.wolff = useWolff;
          setTable(T, h);
          restartStats();
        }
        if (useWolff) {
          // One sweep of single flips keeps the small ripples alive; cluster flips do the big moves.
          sweep();
          // A flip budget keeps large clusters rare enough that the board never flashes:
          // a cluster of size c costs c·(1 + 80 c/N) of a budget that refills at 30 N per second.
          st.budget = Math.min(N, st.budget + 30 * N * dt);
          for (i = 0; i < 600 && st.budget > 0; i++) {
            var c = wolff(T);
            st.budget -= c * (1 + 80 * c / N);
          }
        } else {
          st.sweepAcc = Math.min(10, st.sweepAcc + SWEEP_RATE * dt);
          while (st.sweepAcc >= 1) { sweep(); st.sweepAcc -= 1; }
        }
        st.m = magnetisation();
        if (st.warm > 0) st.warm -= dt;
        else {
          st.sumAbs += Math.abs(st.m); st.cnt++;
          if (h === 0 && st.cnt >= 45 && T >= T_MIN - 0.025 && T <= T_MAX + 0.025) {
            var b = clamp(Math.round((T - T_MIN) / 0.05), 0, NBIN - 1);
            binM[b] = st.sumAbs / st.cnt; binOn[b] = 1;
          }
        }
        draw(T, h);
      },
      readout: function (p) {
        var T = st.T > 0 ? st.T : 2.27, h = st.h;
        var how = st.wolff ? 'clusters' : st.want ? 'single flips: clusters need h = 0' : 'single flips';
        return [
          ['T / T_c', fmt(T / TC, 3)],
          ['Magnetisation per spin, now', signed(st.m, 3)],
          ['Onsager\'s exact |m| at h = 0', fmt(onsager(T), 3)],
          ['Energy per spin', fmt(energy(h), 3) + ' J'],
          ['Average |m| (' + how + ')', st.cnt > 0 ? fmt(st.sumAbs / st.cnt, 3) : 'settling…']
        ];
      },
      // Thermometer and shares: T on the slider's typed range (0.05 to 50 J/k), and the share of tiles pointing the
      // minority way on the live board, (1 − |m|)/2 from the magnetisation counted this frame.
      tools: {
        heat: function (p) {
          var T = clamp(num(p.T, 2.27), 0.05, 50), minor = (1 - Math.min(1, Math.abs(st.m))) / 2;
          return {
            t: clamp((T - T_MIN) / (T_MAX - T_MIN), 0, 1),
            share: minor,
            note: 'T = ' + PW.fmt(T, 2) + ' (' + PW.fmt(T / TC, 2) + ' T_c) · ' + PW.fmt(100 * minor, 0) + ' % of tiles in the minority'
          };
        }
      },
      panel: {
        title: 'Magnetisation against temperature',
        draw: function (ctx, w, h, p) {
          if (!curves) buildCurves();
          var opt = { xmin: T_MIN, xmax: T_MAX, ymin: 0, ymax: 1.05, xLabel: 'temperature T (J/k)', yLabel: '|m|', xTicks: 5, yTicks: 4 };
          var ax = PW.axes(ctx, w, h, opt), f = frame(ax, opt), i;
          clipTo(ctx, f);
          ctx.strokeStyle = 'rgba(232,236,244,0.3)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(ax.X(TC), f.t); ctx.lineTo(ax.X(TC), f.b); ctx.stroke();
          ctx.strokeStyle = rgba(C.steel, 0.9);
          ctx.beginPath();
          for (i = 0; i < curves.mx.length; i++) ctx[i ? 'lineTo' : 'moveTo'](ax.X(curves.mx[i]), ax.Y(curves.my[i]));
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
          PW.plotLine(ctx, ax, curves.xs, curves.ys, css(C.sky), 2);
          var tx = [], ty = [];
          for (i = 0; i < NBIN; i++) if (binOn[i]) { tx.push(T_MIN + i * 0.05); ty.push(binM[i]); }
          if (tx.length) PW.plotDots(ctx, ax, tx, ty, css(C.mint), 2.5);
          PW.plotDots(ctx, ax, [clamp(st.T, T_MIN, T_MAX)], [Math.abs(st.m)], css(C.amber), 4.5);
          note(ctx, 'T_c', ax.X(TC) + 4, f.t + 9, TEXT);
          note(ctx, 'exact (Onsager)', f.r - 6, f.t + 9, css(C.sky), 'right');
          note(ctx, 'mean field, dashed', f.r - 6, f.t + 22, css(C.steel), 'right');
          note(ctx, 'your averages at h = 0', f.r - 6, f.t + 35, css(C.mint), 'right');
          note(ctx, 'now', f.r - 6, f.t + 48, css(C.amber), 'right');
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`H = -J\sum_{\langle i j\rangle} s_i s_j \;-\; h\sum_i s_i, \qquad s_i = \pm 1`,
            note: 'The Ising model: neighbours that agree lower the energy by J per bond, and the field h favours spin up.' },
          { tex: String.raw`P(\{s\}) = \frac{e^{-H/k_B T}}{Z}, \qquad Z = \sum_{\{s\}} e^{-H/k_B T}`,
            note: 'In equilibrium each arrangement of spins has the Boltzmann weight; Z is the sum over all arrangements.' },
          { tex: String.raw`A(s\to s') = \min\!\left(1,\; e^{-\Delta E/k_B T}\right), \qquad \Delta E = 2 s_i\Big(J\sum_{\mathrm{nn}} s_j + h\Big)`,
            note: 'The Metropolis rule: always accept a flip that lowers the energy, sometimes accept one that raises it.' },
          { tex: String.raw`m = \tanh\!\left(\frac{zJm + h}{k_B T}\right) \;\Longrightarrow\; k_B T_c^{\mathrm{MF}} = zJ = 4J`,
            note: 'Mean-field theory: every spin feels the average of its z = 4 neighbours. It puts the transition too high.' },
          { tex: String.raw`\frac{k_B T_c}{J} = \frac{2}{\ln(1+\sqrt2)} \approx 2.269, \qquad m = \left[1 - \sinh^{-4}\!\left(\frac{2J}{k_B T}\right)\right]^{1/8}`,
            note: 'The exact result for the square lattice at h = 0, below T_c. Above T_c the magnetisation is zero.' },
          { tex: String.raw`m \sim (T_c - T)^{\beta},\;\; \beta = \tfrac18; \qquad \xi \sim |T - T_c|^{-\nu},\;\; \nu = 1`,
            note: 'Near T_c the magnetisation and the size ξ of the correlated patches follow power laws.' }
        ],
        derive: [
          String.raw`Each site holds a spin \( s_i = \pm1 \). A pair of neighbours that agree has energy \( -J \); a pair that disagree has \( +J \). Energy alone wants every spin the same.`,
          String.raw`At temperature \( T \) an arrangement appears with probability \( e^{-H/k_BT}/Z \). The 48 × 48 board has \( 2^{2304} \approx 10^{693} \) arrangements, so nobody can add up \( Z \) term by term. We sample instead.`,
          String.raw`Build a random walk through arrangements whose long-run frequencies are the Boltzmann weights. It is enough to satisfy detailed balance, \( P(s)\,W(s\to s') = P(s')\,W(s'\to s) \). Metropolis proposes one flip and accepts it with \( \min(1, e^{-\Delta E/k_BT}) \); the two rates then have the ratio \( e^{-\Delta E/k_BT} \), as required.`,
          String.raw`Mean field: replace the neighbours of a spin by their average \( m \). The spin then sits in a field \( zJm + h \), so \( m = \tanh\big((zJm+h)/k_BT\big) \). At \( h = 0 \) a non-zero solution exists only when \( zJ/k_BT > 1 \). That gives \( T_c^{\mathrm{MF}} = 4J/k_B \) and \( m \propto (T_c - T)^{1/2} \).`,
          String.raw`Mean field overshoots because it ignores fluctuations. Real neighbours are correlated: whole patches flip together, and that destroys order more easily than independent flips. In one dimension fluctuations win at every \( T > 0 \). In two dimensions order survives, but \( T_c \) drops from 4 to 2.269 and \( \beta \) from \( \tfrac12 \) to \( \tfrac18 \).`,
          String.raw`Kramers and Wannier (1941) found a duality that maps high \( T \) onto low \( T \); the fixed point is \( \sinh(2J/k_BT_c) = 1 \). Onsager (1944) then computed \( Z \) exactly at \( h = 0 \) with a transfer matrix. The formula for \( m \) was proved by Yang in 1952.`,
          String.raw`Near \( T_c \) the correlation length \( \xi \) diverges, so there are patches of every size. Single flips need a time \( \tau \sim \xi^{z} \) with \( z \approx 2.2 \) to rearrange them: critical slowing down. The Wolff move grows a cluster by adding like neighbours with probability \( 1 - e^{-2J/k_BT} \) and flips it whole. It also obeys detailed balance, and it barely slows down at \( T_c \).`,
          String.raw`The exponents do not depend on details such as the lattice or the size of \( J \), only on the dimension and the symmetry. This is universality. Units here: \( J = 1 \) and \( k_B = 1 \), so \( T \) is measured in \( J/k_B \). On a finite board the transition is rounded, and big cluster flips are slowed down on purpose so the board does not flash.`
        ],
        tryIt: [
          'Set T = 1.5 and h = 0 and wait a few seconds. Expected: one colour takes almost the whole board, and the average |m| settles at 0.987, Onsager\'s value.',
          'Set T = 4. Expected: salt and pepper. The average |m| is about 0.03, small but not zero, because the board has only 2304 spins.',
          'Set T = 2.27 with single flips, then switch to clusters. Expected: with single flips, patches of every size that drift slowly, and an average |m| that wanders for a minute or more around 0.6 to 0.7. With clusters, whole patches flip in one move. The energy per spin hovers near −1.43 (the exact value at T_c for an endless lattice is −√2 ≈ −1.414).',
          'Set T = 3 and h = +0.5, then h = −0.5. Expected: m follows the field, about +0.77 then −0.77. Above T_c a field is needed to magnetise the board; below T_c it magnetises itself.'
        ],
        facts: [
          'Ernst Ising solved the one-dimensional chain in his thesis, published in 1925. It has no phase transition at any temperature above zero.',
          'Lars Onsager published the exact solution of the two-dimensional model in 1944.',
          'Iron loses its magnetism above its Curie temperature, 1043 K (770 °C).',
          'The three-dimensional model has never been solved exactly. Computers give β ≈ 0.326 there.'
        ],
        refs: [
          'Kardar, Statistical Physics of Fields',
          'Newman and Barkema, Monte Carlo Methods in Statistical Physics',
          'Huang, Statistical Mechanics'
        ],
        hood: {
          model: String.raw`Ising spins \(s_i = \pm1\) on a 48 × 48 square lattice with periodic edges, 2,304 spins: \(H = -J\sum_{\langle ij\rangle}s_is_j - h\sum_is_i\) with \(J = 1\) and \(k_B = 1\). The exact transition of the endless lattice is at \(T_c = 2/\ln(1+\sqrt2) = 2.2692\).`,
          method: String.raw`Single flips: Metropolis at randomly chosen sites, acceptance \(\min(1, e^{-\Delta E/T})\) from a ten-entry table; one sweep is 2,304 tries, 300 sweeps per second of screen time, at most 10 per frame. Clusters (only at \(h = 0\)): each frame does one Metropolis sweep, then Wolff clusters grown with bond probability \(1-e^{-2/T}\) under a budget: a cluster of \(c\) spins costs \(c(1+80c/N)\) of an allowance refilled at \(30N\) per second. The budget only slows big flips so that the board does not flash. Reset: random spins, 40 sweeps, then 20 clusters if \(h = 0\). Randomness: Math.random throughout.`,
          observables: String.raw`Magnetisation now: \(m = \sum s_i/N\), every frame. Average \(|m|\): the mean of \(|m|\) over frames since the last change of a control or a scramble, after a 1 s pause. Mint dots: that average, kept per 0.05 of \(T\) once 45 frames are in, at \(h = 0\) only. Energy per spin: \(-(\sum_\text{bonds}s_is_j + h\sum s_i)/N\), summed afresh for the readout. Onsager's curve is \([1-\sinh^{-4}(2/T)]^{1/8}\); the dashed curve solves \(m = \tanh(4m/T)\) by bisection. With clusters, a frame ends after a number of moves that depends on the state, so those averages are not strictly unbiased.`,
          units: String.raw`Temperature is in units of \(J/k_B\); field and energy in units of \(J\). Time is Monte Carlo sweeps, not seconds of any physical dynamics: the flip rules are built to give the right equilibrium, not the right route to it. For scale only: iron loses its magnetism at 1043 K, so one unit of \(T\) would be about 460 K if iron were this model, which it is not.`,
          limits: String.raw`A 48 × 48 board has no sharp transition: at \(T_c\) the size of \(m\) is about \(48^{-1/8} \approx 0.6\), not zero, and above \(T_c\) it stays near \(N^{-1/2}\). Near \(T_c\) single flips need of order \(L^z\) sweeps, \(z \approx 2.2\), to forget a pattern, so averages there settle slowly. After a sudden cooling the board can lock into stripes that wrap round the periodic edges; at the lowest temperatures they last for minutes. Classical two-state spins with nearest-neighbour coupling only: real magnets have spins that turn, long-range dipole forces and domains.`,
          open: String.raw`The three-dimensional Ising model has never been solved. Its exponents are known only numerically: the conformal bootstrap gives the scaling dimensions \(\Delta_\sigma = 0.5181489(10)\) and \(\Delta_\epsilon = 1.412625(10)\) (Kos and others 2016), hence \(\beta = \Delta_\sigma/(3-\Delta_\epsilon) = 0.32642\). The dynamic exponent \(z\) of single-flip dynamics in two dimensions is likewise known only from simulation. The chance of freezing into stripes after a quench equals a crossing probability of critical percolation (Barros, Krapivsky and Redner 2009).`,
          primary: [
            'Ising, Zeitschrift für Physik 31, 253 (1925)',
            'Kramers and Wannier, Physical Review 60, 252 (1941)',
            'Onsager, Physical Review 65, 117 (1944)',
            'Yang, Physical Review 85, 808 (1952)',
            'Metropolis, Rosenbluth, Rosenbluth, Teller and Teller, Journal of Chemical Physics 21, 1087 (1953)',
            'Wolff, Physical Review Letters 62, 361 (1989)',
            'Barros, Krapivsky and Redner, Physical Review E 80, 040101 (2009)',
            'Kos, Poland, Simmons-Duffin and Vichi, Journal of High Energy Physics 08 (2016) 036'
          ]
        }
      },
      data: function () {
        var R = rowsOf(18, NBIN, 4);
        for (var i = 0; i < NBIN; i++) {
          var T = Math.round((T_MIN + i * 0.05) * 100) / 100;
          R[i][0] = T; R[i][1] = onsager(T); R[i][2] = meanField(T); R[i][3] = binOn[i] ? binM[i] : -1;
        }
        return { title: 'Magnetisation against temperature', cols: ['T (J/k_B)', 'Onsager |m|', 'mean-field |m|', 'your average |m| at h = 0 (-1 = not visited)'], rows: R };
      }
    });
  })();

  // ───────────────────────── 19. Radiation ─────────────────────────
  (function () {
    var C0 = 3;                         // m/s, the speed of light in this scene
    var CY = 3.6;                       // m, height of the dipole
    var R0 = 0.5, R1 = 5.5;             // m, inner and outer ring of arrows
    var DR = 1 / 3, DS = 0.43;          // m, ring spacing and spacing along a ring
    var Y_LO = 0.9, Y_HI = 7.85;        // the rings are cut off at the ground and at 8 m
    var L_MAX = 0.34;                   // m, longest arrow
    var E_REF = 3, EXPO = 0.3;          // arrow length = L_MAX · min(1, (|E|/E_REF)^0.3): a compressed scale
    var F_DEF = 0.6, EDGE = 5.5, R_PROBE = 3;
    var LOBE_R = 2.6;                   // m, size of the sin²θ doughnut
    var gx, gy, gr, gs, gc, NA = 0;     // arrow sites: position, radius, sin α and cos α (α from +Y toward +X)
    var arrows, plus, minus, plusTag, minusTag, pArrow, lobe, lamBar, lamLabel;
    var ph = 0;                         // ω t, kept as a running phase so the frequency slider never jumps the field
    var cPos = new THREE.Color(C.amber), cNeg = new THREE.Color(C.sky);
    var o = new THREE.Vector3(), v = new THREE.Vector3();
    var b0 = 0, b1 = 0;

    var controls = [
      { key: 'f', label: 'Frequency', plain: 'How fast the charges swap', lvl: 1, hardMin: 0.05, hardMax: 2, min: 0.2, max: 1.2, step: 0.05, value: F_DEF, unit: 'Hz' },
      { key: 'p0', label: 'Dipole strength p₀', plain: 'Strength of the charges', lvl: 2, hardMin: 0.1, hardMax: 5, min: 0.3, max: 2, step: 0.1, value: 1, unit: '×' },
      { key: 'far', label: 'Far field only (1/r term)', plain: 'Show only the part that travels away', lvl: 2, type: 'toggle', value: false },
      { key: 'lobe', label: 'Show the power pattern', plain: 'Show where the energy goes', lvl: 1, type: 'toggle', value: false }
    ];

    // Exact fields of an oscillating point dipole p₀cos(ωt) along the axis, constant 1/4πε₀ dropped:
    //   E_r = 2 p₀ cosθ [cos(kr − ωt)/r³ + k sin(kr − ωt)/r²]
    //   E_θ =   p₀ sinθ [cos(kr − ωt)/r³ + k sin(kr − ωt)/r² − k² cos(kr − ωt)/r]
    // This is the real part of e^{i(kr − ωt)}(1/r³ − ik/r² − k²/r), checked in node together with ∇·E = 0.
    // brackets() leaves the two square brackets in b0 (with its factor 2) and b1.
    function brackets(r, k, phase, farOnly) {
      var a = k * r - phase, c = Math.cos(a), s = Math.sin(a);
      if (farOnly) { b0 = 0; b1 = -k * k * c / r; return; }
      var near = c / (r * r * r) + k * s / (r * r);
      b0 = 2 * near; b1 = near - k * k * c / r;
    }

    function draw(p) {
      var f = clamp(num(p.f, F_DEF), 0.02, 5), p0 = clamp(num(p.p0, 1), 0, 10), far = !!p.far;
      var k = TAU * f / C0, ma = arrows.instanceMatrix.array, ca = arrows.instanceColor.array;
      for (var i = 0; i < NA; i++) {
        var r = gr[i], sa = gs[i], cc = gc[i];
        brackets(r, k, ph, far);
        var er = p0 * cc * b0, et = p0 * sa * b1;
        // r̂ = (sin α, cos α), θ̂ = (cos α, −sin α)
        var ex = er * sa + et * cc, ey = er * cc - et * sa;
        var mag = Math.sqrt(ex * ex + ey * ey);
        var frac = Math.min(1, Math.pow(mag / E_REF, EXPO));
        if (!(mag > 1e-9)) { setInst(ma, i, gx[i], gy[i], 0, 1, 0, 0, 0); continue; }
        setInst(ma, i, gx[i], gy[i], 0, ex / mag, ey / mag, L_MAX * frac, L_MAX * (0.35 + 0.65 * frac));
        // Colour by the sign of the E_θ bracket: the same on both sides, so the wavefronts read as rings.
        var t = 0.5 + 0.5 * b1 / (Math.abs(b1) + 0.12 * k * k / r + 1e-9), br = 0.3 + 0.7 * frac;
        ca[i * 3] = (cNeg.r + (cPos.r - cNeg.r) * t) * br;
        ca[i * 3 + 1] = (cNeg.g + (cPos.g - cNeg.g) * t) * br;
        ca[i * 3 + 2] = (cNeg.b + (cPos.b - cNeg.b) * t) * br;
      }
      arrows.instanceMatrix.needsUpdate = true;
      arrows.instanceColor.needsUpdate = true;

      var swing = 0.27 * Math.cos(ph);                    // the charges swap places: p(t) = p₀ cos ωt
      plus.position.y = plusTag.position.y = CY + swing;
      minus.position.y = minusTag.position.y = CY - swing;
      pArrow.setVec(o.set(-0.32, CY, 0.05), v.set(0, (0.2 + 0.11 * p0) * Math.cos(ph), 0));
      lobe.visible = !!p.lobe;
      var lam = C0 / f, len = Math.min(lam, 11);
      lamBar.scale.x = len;
      lamBar.position.x = -5.5 + len / 2;
      lamLabel.position.x = -5.5 + len / 2;
      setText(lamLabel, 'one wavelength: ' + fmt(lam, 2) + ' m' + (lam > 11 ? ' (longer than the bench)' : ''));
    }

    function reset(p) { ph = 0; draw(p); }
    // The number of the "Radiated power" row: p₀²·(f / 0.6 Hz)⁴.
    function powerOf(p) {
      p = p || defaults(controls);
      var f = clamp(num(p.f, F_DEF), 0.02, 5), p0 = clamp(num(p.p0, 1), 0, 10);
      return p0 * p0 * Math.pow(f / F_DEF, 4);
    }

    PW.addStation({
      n: 19,
      title: 'Radiation',
      hook: 'Shake two charges back and forth: which way do the waves go?',
      tagline: 'Shaken charges make light',
      level: 'Upper-division',
      law: 'P = μ₀·p₀²·ω⁴ / (12π·c)',
      text: 'Two charges swap places, again and again. Close by, the field simply follows them. Farther out it cannot keep up, because light here moves at only 3 m/s. The kinks break free and travel outward as waves. Most go sideways; none go along the axis.',
      controls: controls,
      readoutCore: 2,
      quest: [
        { ask: 'Make the charges swap places as fast as they can.',
          done: function (p) { return !!p && p.f >= 1.15; },
          win: 'Waves travel outward from the shaken charges. Shake faster and the waves crowd closer together.' },
        { ask: 'Now switch on "Show where the energy goes".',
          done: function (p) { return !!p && !!p.lobe; },
          win: 'The waves leave sideways, like a doughnut around the charges. None go out along the line they move on.' }
      ],
      bet: {
        options: ['Along the shaking line', 'Evenly in every direction', 'Out to the sides'],
        right: 2,
        miss: 'Many expect waves to spread evenly or along the shaking. Most go out sideways, like a doughnut, and none go along the line.'
      },
      notYet: 'An electron circling in an atom is a shaken charge too. Why does it not shine its energy away and fall in?',
      notYetAt: 24,
      // No tasks. A prediction on the strength (P ∝ p₀²) was dropped by the checker: the strength is a side control
      // here, Try-it 4 does that very change, and the law is in the card head. The frequency law (ω⁴) is on the graph.
      why: {
        q: 'The waves leave sideways, and none go out along the line the charges move on. Why none along that line?',
        options: [
          'A wave\'s field points across its travel; end-on, nothing moves across',
          'Along that line the fields of the two charges cancel',
          'The field along that line fades too fast to travel far'
        ],
        answer: 0,
        because: [
          'Yes. The part of the field that travels points across its travel. Seen from along the line, the charges only come and go: no sideways motion, so no wave.',
          'They do not cancel there: close to the charges the field on that line is the strongest of all, twice the sideways one. It just does not travel.',
          'True, and the arrows show it, but it is not the reason. The part that fades slowly is the part that points across the travel, and end-on there is none.'
        ]
      },
      explore: { title: 'Making light' },
      build: function (g) {
        // Arrow sites on rings around the dipole.
        var X = [], Y = [], R = [], S = [], Cc = [], r, j, m, al, y;
        for (r = R0; r <= R1 + 1e-6; r += DR) {
          m = Math.max(6, Math.round(TAU * r / DS));
          for (j = 0; j < m; j++) {
            al = (j + 0.5) / m * TAU;
            y = CY + r * Math.cos(al);
            if (y < Y_LO || y > Y_HI) continue;
            X.push(r * Math.sin(al)); Y.push(y); R.push(r); S.push(Math.sin(al)); Cc.push(Math.cos(al));
          }
        }
        NA = X.length;
        gx = new Float32Array(X); gy = new Float32Array(Y); gr = new Float32Array(R);
        gs = new Float32Array(S); gc = new Float32Array(Cc);

        // A flat arrow of unit length along +X, drawn in the XY plane.
        var ag = new THREE.BufferGeometry();
        ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
          -0.5, -0.09, 0, 0.12, -0.09, 0, 0.12, 0.09, 0,
          -0.5, -0.09, 0, 0.12, 0.09, 0, -0.5, 0.09, 0,
          0.12, -0.27, 0, 0.5, 0, 0, 0.12, 0.27, 0
        ]), 3));
        arrows = new THREE.InstancedMesh(ag, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), NA);
        for (j = 0; j < NA; j++) arrows.setColorAt(j, cNeg);
        arrows.frustumCulled = false;
        g.add(arrows);

        // The dipole: a short rod and two charges that trade places.
        var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 8), PW.mat(C.steel, { metal: 0.5, rough: 0.4 }));
        rod.position.set(0, CY, -0.02);
        var ball = new THREE.SphereGeometry(0.12, 18, 12);
        plus = new THREE.Mesh(ball, PW.mat(C.coral, { emissive: 0.8 }));
        minus = new THREE.Mesh(ball, PW.mat(C.sky, { emissive: 0.8 }));
        plus.position.set(0, CY + 0.27, 0.05);
        minus.position.set(0, CY - 0.27, 0.05);
        g.add(rod, plus, minus);
        plusTag = tag(g, '+', 0, CY + 0.27, 0.2, 0.24);
        minusTag = tag(g, '−', 0, CY - 0.27, 0.2, 0.24);
        pArrow = PW.arrow(C.mint);
        g.add(pArrow);
        // Mast and feed line behind the field plane.
        var mast = box(0.07, CY, 0.07, PW.mat(C.slate, { rough: 0.7 }));
        mast.position.set(0, CY / 2, -0.35);
        var arm = box(0.05, 0.05, 0.35, PW.mat(C.slate, { rough: 0.7 }));
        arm.position.set(0, CY, -0.2);
        var base = box(1.1, 0.14, 0.8, PW.mat(C.ink, { rough: 0.9 }));
        base.position.set(0, 0.07, -0.35);
        g.add(mast, arm, base);

        // Power pattern: sin²θ turned about the dipole axis.
        lobe = new THREE.Group();
        lobe.position.set(0, CY, 0);
        var prof = [], ring = [], th, rr;
        for (j = 0; j <= 48; j++) {
          th = j / 48 * Math.PI; rr = LOBE_R * Math.sin(th) * Math.sin(th);
          prof.push(new THREE.Vector2(rr * Math.sin(th), rr * Math.cos(th)));
        }
        var lm = new THREE.MeshBasicMaterial({ color: C.violet, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
        lobe.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 40), lm));
        for (j = 0; j < 96; j++) {
          th = j / 96 * TAU; rr = LOBE_R * Math.sin(th) * Math.sin(th);
          ring.push(new THREE.Vector3(rr * Math.sin(th), rr * Math.cos(th), 0));
        }
        lobe.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring),
          new THREE.LineBasicMaterial({ color: C.violet, transparent: true, opacity: 0.9 })));
        var lobeTag = PW.label('power ∝ sin²θ', { h: 0.26, color: css(C.violet) });
        lobeTag.position.set(LOBE_R + 0.2, 0.75, 0.3);
        lobe.add(lobeTag);
        lobe.visible = false;
        g.add(lobe);

        // Metre scale on the ground and a bar one wavelength long.
        var list = [-5.5, 0.3, 0.3, 5.5, 0.3, 0.3];
        for (m = -5; m <= 5; m++) list.push(m, 0.3, 0.3, m, 0.3 + (m % 2 === 0 ? 0.16 : 0.09), 0.3);
        g.add(segments(list, C.steel, 0.6));
        for (m = -4; m <= 4; m += 2) tag(g, m === 4 ? '4 m' : String(m), m, 0.13, 0.3, 0.2, MUTED);
        lamBar = box(1, 0.07, 0.07, PW.mat(C.mint, { emissive: 0.7 }));
        lamBar.position.set(0, 0.56, 0.3);
        g.add(lamBar);
        lamLabel = tag(g, 'one wavelength', 0, 0.76, 0.3, 0.22, css(C.mint));
        tag(g, 'no waves along the axis', 2.15, 7.8, 0, 0.22, MUTED);
        this.anchors = { plus: plus, minus: minus, rod: rod };   // voyage: what travels on
        this.voyageStands = [mast, arm, base];

        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        var f = clamp(num(p.f, F_DEF), 0.02, 5);
        ph = (ph + TAU * f * Math.min(Math.max(dt, 0), 0.05)) % TAU;
        draw(p);
      },
      readout: function (p) {
        p = p || defaults(controls);
        var f = clamp(num(p.f, F_DEF), 0.02, 5), p0 = clamp(num(p.p0, 1), 0, 10), k = TAU * f / C0;
        var kr = k * EDGE;
        return [
          ['Wavelength λ = c/f', fmt(C0 / f, 2) + ' m'],
          ['Radiated power', fmt(powerOf(p), 2) + ' × the default'],
          ['k·r at the outer ring', fmt(kr, 1) + (kr > 6 ? ' (far zone)' : kr > 3 ? ' (nearly far zone)' : ' (still near zone)')],
          ['Far term ÷ near term at 3 m', fmt(Math.pow(k * R_PROBE, 2), 1)],
          ['Speed of light here', '3 m/s']
        ];
      },
      panel: {
        title: 'Where the power goes',
        draw: function (ctx, w, h, p) {
          p = p || defaults(controls);
          var f = clamp(num(p.f, F_DEF), 0.02, 5), p0 = clamp(num(p.p0, 1), 0.01, 10), i, a, rr;
          // Left: polar plot of power per solid angle, sin²θ, with the dipole axis upright.
          var split = w > 300 ? 0.5 : 0.46;
          var cx = w * split * 0.5, cy = h * 0.5 + 4, R = Math.max(10, Math.min(w * split * 0.5 - 12, h * 0.5 - 22));
          ctx.lineWidth = 1;
          ctx.strokeStyle = 'rgba(232,236,244,0.16)';
          ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
          ctx.beginPath(); ctx.arc(cx, cy, R / 2, 0, TAU); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
          ctx.strokeStyle = 'rgba(232,236,244,0.45)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(cx, cy - R - 5); ctx.lineTo(cx, cy + R + 5); ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          for (i = 0; i <= 120; i++) {
            a = i / 120 * TAU; rr = R * Math.sin(a) * Math.sin(a);
            ctx[i ? 'lineTo' : 'moveTo'](cx + rr * Math.sin(a), cy - rr * Math.cos(a));
          }
          ctx.closePath();
          ctx.fillStyle = rgba(C.violet, 0.3);
          ctx.fill();
          ctx.strokeStyle = css(C.violet);
          ctx.lineWidth = 2;
          ctx.stroke();
          note(ctx, 'axis', cx + 5, cy - R - 1, MUTED);
          note(ctx, 'dP/dΩ ∝ sin²θ', cx, h - 8, css(C.violet), 'center');
          // Right: total power against frequency, P ∝ p₀²f⁴, in units of the default setting.
          var x0 = Math.round(w * split), wi = w - x0, top = p0 * p0 * 16;
          var opt = { xmin: 0.2, xmax: 1.2, ymin: 0, ymax: top, xLabel: 'f (Hz)', yLabel: 'P / P default', xTicks: 2, yTicks: 2 };
          ctx.save();
          ctx.translate(x0, 0);
          var ax = PW.axes(ctx, wi, h, opt), fr = frame(ax, opt), xs = [], ys = [];
          for (i = 0; i <= 50; i++) { a = 0.2 + i / 50; xs.push(a); ys.push(p0 * p0 * Math.pow(a / F_DEF, 4)); }
          PW.plotLine(ctx, ax, xs, ys, css(C.amber), 2);
          PW.plotDots(ctx, ax, [clamp(f, 0.2, 1.2)], [Math.min(top, p0 * p0 * Math.pow(f / F_DEF, 4))], css(C.white), 4);
          note(ctx, 'P ∝ p₀²·f⁴', fr.l + 6, fr.t + 10, css(C.amber));
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\nabla\cdot\mathbf E = \frac{\rho}{\varepsilon_0},\quad \nabla\cdot\mathbf B = 0,\quad \nabla\times\mathbf E = -\frac{\partial\mathbf B}{\partial t},\quad \nabla\times\mathbf B = \mu_0\mathbf J + \mu_0\varepsilon_0\frac{\partial\mathbf E}{\partial t}`,
            note: 'Maxwell\'s four equations. Everything on this island follows from them.' },
          { tex: String.raw`\nabla^2\mathbf E = \mu_0\varepsilon_0\,\frac{\partial^2\mathbf E}{\partial t^2}, \qquad c = \frac{1}{\sqrt{\mu_0\varepsilon_0}}`,
            note: 'In empty space the fields obey a wave equation. The wave speed is the speed of light.' },
          { tex: String.raw`\mathbf A(\mathbf r, t) = \frac{\mu_0}{4\pi}\int \frac{\mathbf J\big(\mathbf r',\, t - |\mathbf r - \mathbf r'|/c\big)}{|\mathbf r - \mathbf r'|}\,d^3r' \;\approx\; \frac{\mu_0}{4\pi}\,\frac{\dot{\mathbf p}(t - r/c)}{r}`,
            note: 'The retarded potential: the field here and now depends on what the source did a time r/c ago.' },
          { tex: String.raw`E_r = \frac{2p_0\cos\theta}{4\pi\varepsilon_0}\left[\frac{\cos\psi}{r^3} + \frac{k\sin\psi}{r^2}\right],\quad E_\theta = \frac{p_0\sin\theta}{4\pi\varepsilon_0}\left[\frac{\cos\psi}{r^3} + \frac{k\sin\psi}{r^2} - \frac{k^2\cos\psi}{r}\right],\quad \psi = kr - \omega t`,
            note: 'The exact field of a small dipole p₀ cos ωt: a near part (1/r³), an induction part (1/r²) and a radiation part (1/r).' },
          { tex: String.raw`\langle\mathbf S\rangle = \frac{1}{\mu_0}\langle\mathbf E\times\mathbf B\rangle = \frac{\mu_0\,p_0^2\,\omega^4}{32\pi^2 c}\,\frac{\sin^2\theta}{r^2}\,\hat{\mathbf r}`,
            note: 'The Poynting vector, averaged over a cycle: energy flows outward, mostly sideways, never along the axis.' },
          { tex: String.raw`P = \frac{\mu_0\,p_0^2\,\omega^4}{12\pi c}, \qquad P = \frac{q^2 a^2}{6\pi\varepsilon_0 c^3}`,
            note: 'Total radiated power of the dipole, and Larmor\'s formula for any charge q with acceleration a.' }
        ],
        derive: [
          String.raw`In empty space take the curl of Faraday's law and use the Ampère–Maxwell law. The result is \( \nabla^2\mathbf E = \mu_0\varepsilon_0\,\partial_t^2\mathbf E \): waves that travel at \( c = 1/\sqrt{\mu_0\varepsilon_0} \).`,
          String.raw`With charges and currents present, write the fields with potentials \( V \) and \( \mathbf A \) in the Lorenz gauge. Each potential obeys a wave equation with a source. The solution is the retarded potential: the source is read at the earlier time \( t - r/c \).`,
          String.raw`For a source much smaller than a wavelength, the current integrates to \( \dot{\mathbf p} \). So \( \mathbf A = \mu_0\,\dot{\mathbf p}(t - r/c)/(4\pi r) \), pointing along the dipole.`,
          String.raw`Take \( \mathbf B = \nabla\times\mathbf A \), then get \( \mathbf E \) from the Ampère–Maxwell law. Each derivative either hits \( 1/r \) or the retarded phase. That gives terms in \( 1/r^3 \), \( k/r^2 \) and \( k^2/r \). The radiation term beats the near term by the factor \( (kr)^2 \).`,
          String.raw`Far away, \( kr \gg 1 \), only \( E_\theta = -\dfrac{\mu_0 p_0\omega^2}{4\pi}\,\dfrac{\sin\theta}{r}\cos\!\big[\omega(t - r/c)\big] \) and \( B_\phi = E_\theta/c \) remain. \( \mathbf E \), \( \mathbf B \) and \( \hat{\mathbf r} \) are at right angles to each other.`,
          String.raw`The energy flow is \( \mathbf S = \mathbf E\times\mathbf B/\mu_0 \propto \sin^2\theta/r^2 \). The area of a sphere grows as \( r^2 \), so the same power crosses every sphere: this energy never comes back. The near terms fall off faster and carry no net power away.`,
          String.raw`Integrate over a sphere with \( \int\sin^2\theta\,d\Omega = 8\pi/3 \) to get \( P = \mu_0 p_0^2\omega^4/(12\pi c) \). For one charge with \( p = qd \), the acceleration amplitude is \( a = \omega^2 d \), and averaging over a cycle gives Larmor's formula.`,
          String.raw`Along the axis \( \sin\theta = 0 \): a charge sends nothing along its line of motion. In this scene light is slowed to \( c = 3\ \mathrm{m/s} \) so the waves can be seen. Arrow lengths use a compressed scale, \( \propto |E|^{0.3} \) with a cap, because the true field falls by a factor of hundreds across the picture.`
        ],
        tryIt: [
          'Leave the defaults and follow one amber ring. Expected: it leaves the dipole and, once clear of it, moves outward at 3 m/s. Rings of the same colour are one wavelength apart, 5 m, the length of the mint bar.',
          'Raise the frequency from 0.6 to 1.2 Hz. Expected: the wavelength halves to 2.5 m and the radiated power rises 16 times, because P ∝ ω⁴.',
          'Set 0.2 Hz and switch "Far field only" on and off. Expected: the wavelength is 15 m, so most of the picture is in the near zone. With the full field, the arrows close to the dipole loop from one charge to the other like a static dipole; the 1/r part alone is far weaker there.',
          'Show the power pattern, then double p₀. Expected: far from the dipole the arrows are longest level with it and fade toward the vertical axis. Doubling p₀ makes the power 4 times larger, because P ∝ p₀².'
        ],
        facts: [
          'Heinrich Hertz produced and detected radio waves in 1887, confirming Maxwell\'s prediction.',
          'The ω⁴ law is why the sky is blue: air molecules scatter blue light (450 nm) about 6 times more strongly than red light (700 nm). This is Rayleigh scattering.',
          'By these laws the electron of a classical hydrogen atom would radiate its energy away and fall into the nucleus in about 10⁻¹¹ s. Atoms are stable, which is one reason quantum mechanics was needed.',
          'Real light travels at 299 792 458 m/s. Here it is slowed to 3 m/s.'
        ],
        refs: [
          'Griffiths, Introduction to Electrodynamics, chapter 11',
          'Jackson, Classical Electrodynamics, chapter 9',
          'Zangwill, Modern Electrodynamics'
        ],
        hood: {
          model: String.raw`The exact field of a point dipole \(p_0\cos\omega t\) on the vertical axis, with \(1/4\pi\varepsilon_0\) dropped: \(E_r = 2p_0\cos\theta\,[\cos\psi/r^3 + k\sin\psi/r^2]\), \(E_\theta = p_0\sin\theta\,[\cos\psi/r^3 + k\sin\psi/r^2 - k^2\cos\psi/r]\), with \(\psi = kr-\omega t\), \(k = \omega/c\) and \(c = 3\) m/s. "Far field only" keeps the last term alone. The field is evaluated from this formula, not solved on a grid, so it carries no time-step error.`,
          method: String.raw`Each frame the phase \(\omega t\) grows by \(2\pi f\,dt\) (dt at most 0.05 s) and is kept modulo \(2\pi\), so moving the frequency slider never jumps the picture. The formula is evaluated at arrow sites on 16 rings from 0.5 m to 5.5 m, a third of a metre apart and about 0.43 m apart along each ring, cut off below 0.9 m and above 7.85 m. No random numbers. The two charges are drawn swinging ±0.27 m, but the field is that of an ideal point dipole at the centre.`,
          observables: String.raw`Wavelength: \(c/f\). Radiated power: \(p_0^2(f/0.6)^4\), the Larmor scaling relative to the default; no watts are computed. \(k\,r\) at the outer ring uses \(r = 5.5\) m, and the words change at 3 and 6. "Far term ÷ near term at 3 m" is \((kr)^2\). The left graph is \(\sin^2\theta\); the right graph is the same power law against frequency. Arrow colour is the sign of the \(E_\theta\) bracket, softened near its zeros. Arrow length is \(0.34\,\min(1, (|E|/3)^{0.3})\) m.`,
          units: String.raw`Metres and seconds, but with light slowed from 299,792,458 m/s to 3 m/s, a factor of \(10^8\), so that a 0.6 Hz dipole has a 5 m wavelength. Field strength is in arbitrary units: \(p_0\) is a pure multiplier. Arrow length follows the 0.3 power of the field and is capped, so a field ten times stronger is drawn only twice as long.`,
          limits: String.raw`Only the electric field in one plane through the axis is drawn; the magnetic field, which points out of that plane, is not. The point-dipole formula blows up at the centre, so the inner half metre is left empty and the drawn gap between the charges is cosmetic. Above about 2 Hz there would be fewer than five rings per wavelength and the picture would alias; typed values stop there. Nothing acts back on the source: the charges lose no energy by radiating.`,
          open: String.raw`The force of a charge's own radiation on itself has no fully satisfactory classical equation: the Abraham–Lorentz form has runaway solutions and the Landau–Lifshitz form is an approximation. It became measurable only with electrons of hundreds of MeV to a few GeV meeting intense laser pulses (Cole and others 2018; Poder and others 2018). Those data favour a quantum description but do not yet pin it down.`,
          primary: [
            'Maxwell, Philosophical Transactions of the Royal Society 155, 459 (1865)',
            'Hertz, Annalen der Physik 267, 421 (1887)',
            'Hertz, Annalen der Physik und Chemie 36, 1 (1889)',
            'Larmor, Philosophical Magazine 44, 503 (1897)',
            'Cole and others, Physical Review X 8, 011020 (2018)',
            'Poder and others, Physical Review X 8, 031004 (2018)'
          ]
        }
      },
      data: function (p) {
        p = p || defaults(controls);
        var f = clamp(num(p.f, F_DEF), 0.02, 5), p0 = clamp(num(p.p0, 1), 0, 10), lo = Math.min(0.2, f), hi = Math.max(1.2, f), R = rowsOf(19, 51, 2);
        for (var i = 0; i <= 50; i++) { R[i][0] = lo + (hi - lo) * i / 50; R[i][1] = p0 * p0 * Math.pow(R[i][0] / F_DEF, 4); }
        return { title: 'Radiated power against frequency', cols: ['f (Hz)', 'P / P at 0.6 Hz and unit strength'], rows: R };
      }
    });
  })();

  // ───────────────────────── 20. Fourier and uncertainty ─────────────────────────
  (function () {
    var N = 256;                         // samples in the Fourier sum
    var XH = 5.5, BENCH = 2 * XH;        // m, half length and full length of the bench
    var ZF = 1.0, YF = 1.75, AMP = 0.9;  // front row: depth, height of the axis, metres per unit of ψ
    var ZB = -2.0, YB = 3.9, BAR_H = 2.8;// back row: depth, height of the base line, tallest bar
    var NB = 96, K_LO = -6, K_HI = 18;   // bars and the wavenumber range they cover, rad/m
    var KX = 10.8 / (K_HI - K_LO);       // m of bench per rad/m
    var NC = 900;                        // points on the corkscrew
    var NPAN = 241;                      // points on the panel curve
    var TURN = 1.2;                      // rad/s, how fast the carrier phase runs

    var xs = new Float64Array(N), env = new Float64Array(N), wdx = 0;   // samples of the envelope and their spacing
    var dEnv = new Float32Array(NC);                                    // envelope along the bench, for drawing
    var barV = new Float32Array(NB);
    var panQ = new Float32Array(NPAN), panNum = new Float32Array(NPAN), panAna = new Float32Array(NPAN);
    var st = { key: '', shape: 'gauss', a: 0.6, d: 2, k0: 6, dx: 0.6, dk: 0.83, zero: 0, Q: 4, tau: 0 };
    var linePos, ribPos, envPos, line, ribbon, envLine, bars, dxBar, dkBar, dxLabel, dkLabel, k0Mark, k0Label;
    var cLow = new THREE.Color(C.violet), cHigh = new THREE.Color(C.amber);

    var controls = [
      { key: 'shape', label: 'Shape', lvl: 1, type: 'select', value: 'gauss', options: [
        { value: 'gauss', label: 'Gaussian packet' },
        { value: 'hat', label: 'Top hat (a slit)' },
        { value: 'two', label: 'Two slits' },
        { value: 'pure', label: 'Pure wave' }
      ] },
      { key: 'width', label: 'Width (σ, or slit width)', plain: 'Width of the wave', lvl: 1, hardMin: 0.05, hardMax: 5, min: 0.15, max: 2.5, step: 0.05, value: 0.6, unit: 'm' },
      { key: 'k0', label: 'Carrier wavenumber k₀', plain: 'How tightly the wave winds', lvl: 1, hardMin: -6, hardMax: 18, min: 0, max: 12, step: 0.5, value: 6, unit: 'rad/m' },
      { key: 'sep', label: 'Slit separation (two slits)', plain: 'Gap between the two slits', lvl: 2, when: { shape: 'two' }, hardMin: 0.2, hardMax: 8, min: 0.5, max: 4, step: 0.1, value: 2, unit: 'm' }
    ];

    function kToX(k) { return -5.4 + (k - K_LO) * KX; }
    function sinc(u) { return Math.abs(u) < 1e-8 ? 1 : Math.sin(u) / u; }

    // N samples spread over the support of the envelope (midpoint rule). The carrier e^{ik₀x} only shifts
    // the spectrum, so the sum is taken at q = k − k₀:  φ(k) = (1/√2π) Σ ψ(x_j) e^{−i q x_j} Δx.
    function sample(shape, a, d) {
      var i, X;
      if (shape === 'gauss') {
        X = 8 * a; wdx = 2 * X / N;
        for (i = 0; i < N; i++) { xs[i] = -X + (i + 0.5) * wdx; env[i] = Math.exp(-xs[i] * xs[i] / (4 * a * a)); }
      } else if (shape === 'two') {
        wdx = a / (N / 2);
        for (i = 0; i < N / 2; i++) {
          xs[i] = -d / 2 - a / 2 + (i + 0.5) * wdx; xs[i + N / 2] = d / 2 - a / 2 + (i + 0.5) * wdx;
          env[i] = env[i + N / 2] = 1;
        }
      } else {
        wdx = a / N;
        for (i = 0; i < N; i++) { xs[i] = -a / 2 + (i + 0.5) * wdx; env[i] = 1; }
      }
    }
    function power(q) {
      var re = 0, im = 0, a;
      for (var i = 0; i < N; i++) { a = q * xs[i]; re += env[i] * Math.cos(a); im -= env[i] * Math.sin(a); }
      re *= wdx; im *= wdx;
      return (re * re + im * im) / TAU;
    }
    function rmsX() {
      var s0 = 0, s1 = 0, s2 = 0, w;
      for (var i = 0; i < N; i++) { w = env[i] * env[i]; s0 += w; s1 += w * xs[i]; s2 += w * xs[i] * xs[i]; }
      s1 /= s0;
      return Math.sqrt(Math.max(0, s2 / s0 - s1 * s1));
    }
    function rmsK(Q) {
      var s0 = 0, s1 = 0, s2 = 0, q, w;
      for (var j = 0; j < 256; j++) { q = -Q + (j + 0.5) * Q / 128; w = power(q); s0 += w; s1 += w * q; s2 += w * q * q; }
      s1 /= s0;
      return Math.sqrt(Math.max(0, s2 / s0 - s1 * s1));
    }
    // Closed forms, each scaled to 1 at its peak.
    function analytic(shape, q, a, d) {
      if (shape === 'gauss') return Math.exp(-2 * a * a * q * q);
      var s = sinc(q * a / 2);
      if (shape === 'two') { var c = Math.cos(q * d / 2); return c * c * s * s; }
      return s * s;
    }
    function shapeOf(p) {
      var v = p && p.shape;
      return v === 'hat' || v === 'two' || v === 'pure' ? v : 'gauss';
    }

    // Everything that depends on the controls only: redone when one of them moves.
    function compute(p) {
      var shape = shapeOf(p), width = clamp(num(p.width, 0.6), 0.02, 10);
      var k0 = clamp(num(p.k0, 6), -50, 50), d = clamp(num(p.sep, 2), 0.05, 20);
      var key = shape + '|' + width + '|' + k0 + '|' + d;
      if (key === st.key) return;
      st.key = key; st.shape = shape; st.k0 = k0; st.d = d;
      // Two slits may not overlap: the width is capped at 0.8 of the separation.
      var a = shape === 'two' ? Math.min(width, 0.8 * d) : shape === 'pure' ? BENCH : width;
      st.a = a;
      sample(shape, a, d);
      st.dx = rmsX();
      var peak = power(0), i, j, q, x, e;
      if (shape === 'gauss') { st.dk = rmsK(4 / a); st.zero = 0; st.Q = 2 / a; }
      else {
        st.zero = TAU / a; st.dk = st.zero;                 // the rms width of sinc² diverges; quote the first zero
        st.Q = shape === 'two' ? Math.min(3.3 * TAU / a, 6.5 * TAU / d) : 3.3 * TAU / a;
      }
      for (i = 0; i < NB; i++) {                            // each bar averages three samples across its width
        var kc = K_LO + (i + 0.5) * (K_HI - K_LO) / NB, sum = 0;
        for (j = -1; j <= 1; j++) sum += power(kc + j * (K_HI - K_LO) / NB / 3 - k0);
        barV[i] = clamp(sum / (3 * peak), 0, 1);
      }
      for (i = 0; i < NPAN; i++) {
        q = -st.Q + 2 * st.Q * i / (NPAN - 1);
        panQ[i] = k0 + q; panNum[i] = power(q) / peak; panAna[i] = analytic(shape, q, a, d);
      }
      for (i = 0; i < NC; i++) {
        x = -XH + BENCH * i / (NC - 1);
        if (shape === 'gauss') e = Math.exp(-x * x / (4 * a * a));
        else if (shape === 'two') e = Math.abs(Math.abs(x) - d / 2) <= a / 2 ? 1 : 0;
        else e = Math.abs(x) <= a / 2 ? 1 : 0;
        dEnv[i] = e;
        envPos[i * 3 + 1] = YF + AMP * e;
        envPos[(NC + i) * 3 + 1] = YF - AMP * e;
      }
      envLine.geometry.attributes.position.needsUpdate = true;

      var ma = bars.instanceMatrix.array, ca = bars.instanceColor.array, hgt, t;
      for (i = 0; i < NB; i++) {
        t = barV[i]; hgt = Math.max(0.004, t) * BAR_H;
        setInst(ma, i, kToX(K_LO + (i + 0.5) * (K_HI - K_LO) / NB), YB, ZB, 1, 0, 1, hgt);
        ca[i * 3] = cLow.r + (cHigh.r - cLow.r) * t; ca[i * 3 + 1] = cLow.g + (cHigh.g - cLow.g) * t; ca[i * 3 + 2] = cLow.b + (cHigh.b - cLow.b) * t;
      }
      bars.instanceMatrix.needsUpdate = true;
      bars.instanceColor.needsUpdate = true;

      // Width markers under each row.
      var wx = shape === 'pure' ? BENCH : Math.min(BENCH, 2 * st.dx);
      dxBar.scale.x = Math.max(0.02, wx);
      setText(dxLabel, shape === 'pure' ? 'Δx: endless' : '2Δx = ' + fmt(2 * st.dx, 2) + ' m');
      var kc0 = kToX(k0), half = shape === 'pure' ? 0 : st.dk * KX;
      var l = Math.max(-5.4, kc0 - half), r = Math.min(5.4, kc0 + half);
      dkBar.scale.x = Math.max(0.04, r - l);
      dkBar.position.x = (l + r) / 2;
      // The rail covers K_LO to K_HI only: say so when a zero falls beyond one of its ends.
      var off = shape === 'gauss' || shape === 'pure' ? 0 : (k0 - st.zero < K_LO ? 1 : 0) + (k0 + st.zero > K_HI ? 1 : 0);
      dkLabel.position.x = off ? clamp((l + r) / 2, -1.5, 1.5) : clamp((l + r) / 2, -4, 3);
      setText(dkLabel, shape === 'gauss' ? '2Δk = ' + fmt(2 * st.dk, 2) + ' rad/m'
        : shape === 'pure' ? 'Δk → 0: one sharp line' : (shape === 'two' ? 'envelope zeros at k₀ ± ' : 'first zeros at k₀ ± ') + fmt(st.zero, 2) + ' rad/m'
          + (off === 2 ? ': both off the rail' : off === 1 ? ': one off the rail' : ''));
      k0Mark.position.x = kc0;
      k0Label.position.x = kc0;
    }

    // The corkscrew: Re ψ up, Im ψ toward the camera, turning with the carrier phase.
    function drawWave() {
      var k0 = st.k0, tau = st.tau, a, e, y, z, x;
      for (var i = 0; i < NC; i++) {
        x = -XH + BENCH * i / (NC - 1);
        a = k0 * x - tau; e = AMP * dEnv[i];
        y = YF + e * Math.cos(a); z = ZF + e * Math.sin(a);
        linePos[i * 3 + 1] = y; linePos[i * 3 + 2] = z;
        ribPos[i * 6 + 4] = y; ribPos[i * 6 + 5] = z;
      }
      line.geometry.attributes.position.needsUpdate = true;
      ribbon.geometry.attributes.position.needsUpdate = true;
    }

    function reset(p) { st.tau = 0; st.key = ''; compute(p); drawWave(); }

    PW.addStation({
      n: 20,
      title: 'Fourier and uncertainty',
      hook: 'When you squeeze a wave, what happens to the pure waves that build it?',
      tagline: 'Narrow here, wide there',
      level: 'Second-year university',
      law: 'Δx·Δk ≥ ½',
      text: 'The front curve is a wave. Its height is the real part and its depth is the imaginary part. The bars behind show which pure waves build it. Squeeze the wave and the bars spread out. No shape can be narrow in both at once.',
      controls: controls,
      readoutCore: 3,
      quest: [
        { ask: 'Squeeze the wave: make it as narrow as the slider allows.',
          done: function () { return st.shape !== 'pure' && st.a <= 0.2; },
          win: 'A narrow wave needs many different pure waves to build it: the bars spread wide.' },
        { ask: 'Now stretch the wave as wide as it goes.',
          done: function (p) { return st.shape !== 'pure' && !!p && p.width >= 2.4; },
          win: 'A wide wave needs only a few pure waves. Narrow in one row always means wide in the other.' }
      ],
      bet: {
        options: ['They spread out wide', 'They bunch up too', 'Nothing changes'],
        right: 0,
        miss: 'Many expect the pure waves to bunch up along with the wave. A narrow wave needs a wide spread of pure waves.',
        after: 1
      },
      notYet: 'In quantum physics a particle is a wave like this. Left alone, does it stay narrow or spread as time passes?',
      notYetAt: 23,
      tasks: [
        // Anchor and scale. The anchor is the default Gaussian (0.6 m: Δk = 0.833 rad/m on the readout). Each set-up
        // changes the width alone: twice (0.417), a third (2.500), half (1.667), read from the same row. Half comes
        // last: it is Try-it 1 and the premise of the why.
        { text: 'A Gaussian packet 0.6 m wide has Δk = 0.833 rad/m. Change only its width, as below: what is Δk now?',
          hint: 'For a Gaussian packet, Δx times Δk stays the same. Ask what the change does to Δx.',
          guess: { unit: 'rad/m', tol: 0.1,
                   value: function (p) { if (p && bars) compute(p); return st.shape === 'gauss' ? st.dk : null; },
                   from: { shape: 'gauss', width: 0.6 },
                   then: [{ shape: 'gauss', width: 1.2 }, { shape: 'gauss', width: 0.2 }, { shape: 'gauss', width: 0.3 }],
                   how: 'For a Gaussian packet Δx · Δk = 0.5 at any width. Twice the width: half the Δk, 0.417 rad/m. A third of the width: three times 0.833. Half the width: twice.',
                   wrong: [
                     // Δk in step with the width: (a/0.6) where the law has 0.6/a.
                     { value: function (p) { if (p && bars) compute(p); return st.shape !== 'gauss' || st.a === 0.6 ? null : st.dk * (st.a / 0.6) * (st.a / 0.6); },
                       say: 'That narrows the bars along with the wave. It goes the other way: half the width, twice the spread.' }
                   ] } }
      ],
      why: {
        q: 'Squeeze the Gaussian packet from 0.6 m to 0.3 m and Δk doubles, from 0.833 to 1.667 rad/m. Why does a narrower wave need a wider spread of pure waves?',
        options: [
          'Finding where the wave is disturbs its wavenumber',
          'Squeezing winds the wave tighter, so wavenumbers rise',
          'Pure waves are endless; cancelling them outside takes many'
        ],
        answer: 2,
        because: [
          'Nothing is measured or disturbed here. This is one fixed wave and the list of pure waves that build it. The trade-off is in the wave itself.',
          'The winding did not change: k₀ sets it, and the bars stay centred on k₀. They spread to both sides, to lower wavenumbers as well as higher.',
          'Yes. Each pure wave fills all space. To add up to nothing outside a short stretch they must cancel there, and that takes many different wavenumbers.'
        ]
      },
      explore: { title: 'Squeezing a wave' },
      // The k₀ marker over the spectrum slides along the k axis.
      handles: [ { key: 'k0', at: function (k) { return [kToX(k), YB + BAR_H + 0.3, ZB]; } } ],
      build: function (g) {
        var i, x, dark = PW.mat(C.ink, { rough: 0.9 }), frameMat = PW.mat(C.slate, { rough: 0.7 });
        // Front bench: rail, end posts, the x axis and a metre scale.
        var rail = box(BENCH + 0.3, 0.1, 0.5, dark);
        rail.position.set(0, 0.05, ZF);
        var benchPosts = [strut(-XH, 0.1, ZF, -XH, YF, ZF, 0.07, frameMat), strut(XH, 0.1, ZF, XH, YF, ZF, 0.07, frameMat)];
        g.add(rail, benchPosts[0], benchPosts[1]);
        var list = [-XH, YF, ZF, XH, YF, ZF];
        for (i = -5; i <= 5; i++) list.push(i, 0.1, ZF + 0.25, i, 0.1 + (i % 2 === 0 ? 0.16 : 0.09), ZF + 0.25);
        g.add(segments(list, C.steel, 0.7));
        for (i = -4; i <= 4; i += 2) tag(g, i === 4 ? '4 m' : String(i), i, 0.36, ZF + 0.25, 0.2, MUTED);

        linePos = new Float32Array(NC * 3); ribPos = new Float32Array(NC * 6); envPos = new Float32Array(NC * 6);
        var idx = [];
        for (i = 0; i < NC; i++) {
          x = -XH + BENCH * i / (NC - 1);
          linePos[i * 3] = x; linePos[i * 3 + 1] = YF; linePos[i * 3 + 2] = ZF;
          ribPos[i * 6] = x; ribPos[i * 6 + 1] = YF; ribPos[i * 6 + 2] = ZF;         // on the axis
          ribPos[i * 6 + 3] = x; ribPos[i * 6 + 4] = YF; ribPos[i * 6 + 5] = ZF;     // on the curve
          envPos[i * 3] = x; envPos[i * 3 + 1] = YF; envPos[i * 3 + 2] = ZF;
          envPos[(NC + i) * 3] = x; envPos[(NC + i) * 3 + 1] = YF; envPos[(NC + i) * 3 + 2] = ZF;
          if (i < NC - 1) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
        }
        var rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.BufferAttribute(ribPos, 3).setUsage(THREE.DynamicDrawUsage));
        rg.setIndex(idx);
        ribbon = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({
          color: C.sky, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false
        }));
        var lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.BufferAttribute(linePos, 3).setUsage(THREE.DynamicDrawUsage));
        line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: C.amber }));
        // |ψ| above and below the axis: two faint outlines in one draw call.
        var eg = new THREE.BufferGeometry();
        eg.setAttribute('position', new THREE.BufferAttribute(envPos, 3).setUsage(THREE.DynamicDrawUsage));
        var ei = [];
        for (i = 0; i < NC - 1; i++) ei.push(i, i + 1, NC + i, NC + i + 1);
        eg.setIndex(ei);
        envLine = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: C.paper, transparent: true, opacity: 0.35 }));
        ribbon.frustumCulled = line.frustumCulled = envLine.frustumCulled = false;
        g.add(ribbon, envLine, line);

        var re = PW.arrow(C.amber), im = PW.arrow(C.sky);
        g.add(re, im);
        re.setVec(new THREE.Vector3(-XH - 0.15, YF, ZF), new THREE.Vector3(0, 0.8, 0));
        im.setVec(new THREE.Vector3(-XH - 0.15, YF, ZF), new THREE.Vector3(0, 0, 0.8));
        tag(g, 'Re ψ', -XH - 0.15, YF + 1.05, ZF, 0.24, css(C.amber));
        tag(g, 'Im ψ', -XH - 0.15, YF - 0.3, ZF + 0.9, 0.24, css(C.sky));
        tag(g, 'the wave ψ(x)', 4.5, YF + AMP + 0.3, ZF, 0.26);
        dxBar = box(1, 0.07, 0.07, PW.mat(C.mint, { emissive: 0.7 }));
        dxBar.position.set(0, YF - AMP - 0.22, ZF);
        g.add(dxBar);
        dxLabel = tag(g, '2Δx', 0, YF - AMP - 0.47, ZF, 0.24, css(C.mint));

        // Back bench: the spectrum as standing bars on a raised rail.
        var shelf = box(11.1, 0.08, 0.34, dark);
        shelf.position.set(0, YB - 0.04, ZB);
        var shelfLegs = [strut(-5.2, 0, ZB, -5.2, YB - 0.08, ZB, 0.1, frameMat), strut(5.2, 0, ZB, 5.2, YB - 0.08, ZB, 0.1, frameMat)];
        g.add(shelf, shelfLegs[0], shelfLegs[1]);
        var bg = new THREE.BoxGeometry(0.085, 1, 0.085);
        bg.translate(0, 0.5, 0);
        bars = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ color: 0xffffff }), NB);
        for (i = 0; i < NB; i++) bars.setColorAt(i, cLow);
        bars.frustumCulled = false;
        g.add(bars);
        var kt = [];
        for (i = K_LO; i <= K_HI; i += 2) kt.push(kToX(i), YB - 0.08, ZB + 0.18, kToX(i), YB - (i % 4 === 0 ? 0.26 : 0.18), ZB + 0.18);
        g.add(segments(kt, C.steel, 0.8));
        for (i = -4; i <= 16; i += 4) tag(g, i === 16 ? '16 rad/m' : String(i), kToX(i) + (i === 16 ? 0.35 : 0), YB - 0.42, ZB + 0.18, 0.2, MUTED);
        tag(g, 'its spectrum |φ(k)|²', -3.9, YB + BAR_H + 0.98, ZB, 0.26);
        dkBar = box(1, 0.07, 0.07, PW.mat(C.mint, { emissive: 0.7 }));
        dkBar.position.set(0, YB - 0.7, ZB + 0.18);
        g.add(dkBar);
        dkLabel = tag(g, '2Δk', 0, YB - 0.95, ZB + 0.18, 0.24, css(C.mint));
        k0Mark = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 12), PW.mat(C.coral, { emissive: 0.8 }));
        k0Mark.position.set(0, YB + BAR_H + 0.3, ZB);
        k0Mark.rotation.z = Math.PI;
        g.add(k0Mark);
        k0Label = tag(g, 'k₀', 0, YB + BAR_H + 0.62, ZB, 0.24, css(C.coral));
        this.anchors = { k0Mark: k0Mark, dxBar: dxBar, dkBar: dkBar, shelf: shelf };   // voyage: what travels on
        this.voyageStands = [rail].concat(benchPosts, shelfLegs);

        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        compute(p);
        st.tau = (st.tau + TURN * Math.min(Math.max(dt, 0), 0.05)) % TAU;
        drawWave();
      },
      readout: function (p) {
        if (p && bars) compute(p);
        var s = st.shape;
        if (s === 'gauss') {
          return [
            ['Δx (rms width)', fmt(st.dx, 3) + ' m'],
            ['Δk (rms width)', fmt(st.dk, 3) + ' rad/m'],
            ['Δx·Δk', fmt(st.dx * st.dk, 3) + '  (the bound is 0.500)']
          ];
        }
        if (s === 'pure') {
          return [
            ['Δx', 'endless: the wave fills all space'],
            ['Δk', '0: one sharp line at k₀'],
            ['Δx·Δk', 'the limit of a very wide packet'],
            ['The 11 m piece on show', 'first zeros at k₀ ± ' + fmt(st.zero, 2) + ' rad/m']
          ];
        }
        var out = [
          ['Δx (rms width)', fmt(st.dx, 3) + ' m'],
          ['Δk (rms width)', 'infinite: sharp edges, long tails'],
          [s === 'two' ? 'Δk used instead: envelope zero, 2π/a' : 'Δk used instead: first zero, 2π/a', fmt(st.zero, 2) + ' rad/m'],
          ['Δx·Δk with that width', fmt(st.dx * st.zero, 2) + '  (the bound is 0.50)']
        ];
        if (s === 'two') out.push(['Slit width a; fringe spacing 2π/d', fmt(st.a, 2) + ' m; ' + fmt(TAU / st.d, 2) + ' rad/m']);
        return out;
      },
      panel: {
        title: 'Spectrum |φ(k)|²',
        draw: function (ctx, w, h, p) {
          if (p && bars) compute(p);
          var opt = { xmin: st.k0 - st.Q, xmax: st.k0 + st.Q, ymin: 0, ymax: 1.08, xLabel: 'wavenumber k (rad/m)', yLabel: '|φ|², peak = 1', xTicks: 4, yTicks: 2 };
          var ax = PW.axes(ctx, w, h, opt), f = frame(ax, opt), i;
          clipTo(ctx, f);
          ctx.beginPath();
          ctx.moveTo(ax.X(panQ[0]), ax.Y(0));
          for (i = 0; i < NPAN; i++) ctx.lineTo(ax.X(panQ[i]), ax.Y(panNum[i]));
          ctx.lineTo(ax.X(panQ[NPAN - 1]), ax.Y(0));
          ctx.closePath();
          ctx.fillStyle = rgba(C.violet, 0.35);
          ctx.fill();
          ctx.restore();
          PW.plotLine(ctx, ax, panQ, panAna, css(C.amber), 1.5);
          var name = st.shape === 'gauss' ? 'Gaussian' : st.shape === 'two' ? 'cos² · sinc²' : 'sinc²';
          note(ctx, 'filled: sum of 256 samples', f.l + 6, f.t + 9, css(C.violet));
          note(ctx, 'line: exact ' + name, f.l + 6, f.t + 22, css(C.amber));
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\psi(x) = \frac{1}{\sqrt{2\pi}}\int_{-\infty}^{\infty}\phi(k)\,e^{ikx}\,dk, \qquad \phi(k) = \frac{1}{\sqrt{2\pi}}\int_{-\infty}^{\infty}\psi(x)\,e^{-ikx}\,dx`,
            note: 'The Fourier pair: any wave is a sum of pure waves, and φ(k) says how much of each.' },
          { tex: String.raw`\int_{-\infty}^{\infty}|\psi(x)|^2\,dx = \int_{-\infty}^{\infty}|\phi(k)|^2\,dk`,
            note: 'Parseval\'s theorem: the total is the same whether you add it up in x or in k.' },
          { tex: String.raw`\psi(x) = e^{-x^2/4\sigma^2}\,e^{ik_0x} \;\Longrightarrow\; |\phi(k)|^2 \propto e^{-2\sigma^2(k-k_0)^2}, \qquad \Delta x = \sigma,\;\; \Delta k = \frac{1}{2\sigma}`,
            note: 'A Gaussian transforms into a Gaussian. The carrier k₀ only shifts the spectrum.' },
          { tex: String.raw`\Delta x\,\Delta k \ge \tfrac12, \qquad \Delta t\,\Delta\omega \ge \tfrac12, \qquad \Delta x\,\Delta p \ge \frac{\hbar}{2}\;\;(p = \hbar k)`,
            note: 'The bandwidth theorem. With p = ħk it becomes Heisenberg\'s uncertainty relation.' },
          { tex: String.raw`|\phi(k)|^2 \propto \left[\frac{\sin(ka/2)}{ka/2}\right]^2 \;\;\text{(one slit)}, \qquad |\phi(k)|^2 \propto \cos^2\!\left(\frac{kd}{2}\right)\left[\frac{\sin(ka/2)}{ka/2}\right]^2 \;\;\text{(two slits)}`,
            note: 'A slit of width a gives sinc², with its first zero at k = 2π/a. Two slits a distance d apart add fringes.' },
          { tex: String.raw`\left[\,x,\; -i\frac{d}{dx}\right] = i`,
            note: 'Position and wavenumber do not commute. This one line is the root of the bound.' }
        ],
        derive: [
          String.raw`Any reasonable wave can be built from pure waves \( e^{ikx} \). By Parseval's theorem \( |\psi(x)|^2 \) and \( |\phi(k)|^2 \) have the same total, so both can be read as distributions, with rms widths \( \Delta x \) and \( \Delta k \).`,
          String.raw`Multiplying \( \psi \) by \( e^{ik_0x} \) moves \( \phi \) to \( k_0 \) and changes nothing else. Squeezing \( \psi \) by a factor \( s \) stretches \( \phi \) by the same factor. So the product \( \Delta x\,\Delta k \) depends only on the shape, not on the size or the carrier.`,
          String.raw`Take \( \langle x\rangle = \langle k\rangle = 0 \) and \( \int|\psi|^2dx = 1 \). Then \( \Delta x^2 = \int x^2|\psi|^2dx \), and because \( k \) acts as \( -i\,d/dx \), \( \Delta k^2 = \int|\psi'|^2dx \).`,
          String.raw`The Cauchy–Schwarz inequality gives \( \int|x\psi|^2dx\int|\psi'|^2dx \ge \left|\int x\,\psi^*\psi'\,dx\right|^2 \). The real part of that last integral is \( \tfrac12\int x\,(|\psi|^2)'\,dx = -\tfrac12 \) after integrating by parts. Hence \( \Delta x^2\,\Delta k^2 \ge \tfrac14 \).`,
          String.raw`Equality needs \( \psi' = -c\,x\,\psi \) with \( c > 0 \). The only solution is a Gaussian. Every other shape gives a larger product.`,
          String.raw`A top hat of width \( a \) transforms into \( \sin(ka/2)/(ka/2) \), with zeros at \( k = 2\pi n/a \). Its sharp edges leave tails that fall only as \( 1/k^2 \), so \( \int k^2|\phi|^2dk \) diverges and the rms width is infinite. The first zero, \( 2\pi/a \), is the useful width.`,
          String.raw`Far behind an aperture, the light sent in direction \( \theta \) is the sum of \( e^{-ik_xx} \) over the opening, with \( k_x = (2\pi/\lambda)\sin\theta \). So a Fraunhofer diffraction pattern is the squared Fourier transform of the aperture: \( \mathrm{sinc}^2 \) for one slit, and \( \cos^2(k_xd/2) \) fringes under that envelope for two.`,
          String.raw`The same mathematics links time and frequency: a short pulse needs a wide band, \( \Delta t\,\Delta\omega \ge \tfrac12 \). In quantum mechanics \( p = \hbar k \), so \( \Delta x\,\Delta p \ge \hbar/2 \). In this scene \( \phi(k) \) is a direct sum over 256 samples of \( \psi \), spread over the region where \( \psi \) is not zero.`
        ],
        tryIt: [
          'Choose the Gaussian packet with width 0.6 m, then halve the width to 0.3 m. Expected: at 0.6 m, Δx = 0.600 m, Δk = 0.833 rad/m, product 0.500. At 0.3 m the bars spread to twice the width and the product is still 0.500.',
          'Slide k₀ from 0 to 12. Expected: the corkscrew winds tighter and the whole spectrum slides to the right. Neither width changes.',
          'Choose the top hat with width 1 m, then halve the width. Expected: at 1 m, sinc² bars with first zeros at k₀ ± 6.28 rad/m, and Δx = a/√12 = 0.289 m. At 0.5 m the zeros move out to ± 12.57. With k₀ = 6 that is just past both ends of the bar rail, which runs from −6 to 18 rad/m; the label says so and the graph still shows them.',
          'Choose two slits, width 0.3 m, separation 2 m, then change each in turn. Expected: fringes every 2π/d = 3.14 rad/m. A wider separation makes the fringes finer; narrower slits make the envelope wider.'
        ],
        facts: [
          'The Rayleigh criterion says a round lens of diameter D resolves angles down to about 1.22 λ/D. For a 2.4 m telescope at 550 nm that is about 0.06 arcsecond.',
          'Werner Heisenberg stated the uncertainty relation in 1927. Earle Kennard proved the form Δx·Δp ≥ ħ/2 the same year.',
          'A laser pulse 10 femtoseconds long must span at least about 44 THz of frequency (Gaussian pulse, full widths at half maximum).'
        ],
        refs: [
          'Griffiths, Introduction to Quantum Mechanics',
          'Hecht, Optics',
          'Bracewell, The Fourier Transform and Its Applications'
        ],
        hood: {
          model: String.raw`A static wave \(\psi(x) = A(x)\,e^{ik_0x}\) on an 11 m bench. Envelopes: a Gaussian \(e^{-x^2/4\sigma^2}\); a top hat of width \(a\); two top hats of width \(a\) centred at \(\pm d/2\), with \(a\) capped at \(0.8d\); and the "pure wave", a top hat as long as the bench. The spectrum is \(\phi(k) = \frac{1}{\sqrt{2\pi}}\int\psi\,e^{-ikx}dx\). Nothing evolves: there is no wave equation and no dispersion on this island.`,
          method: String.raw`\(\phi\) is a direct midpoint sum over 256 samples of the envelope, taken at \(q = k-k_0\). The Gaussian is sampled over \(\pm8\sigma\) and each hat over its own width (128 samples per slit for two). It is redone only when a control moves. The 96 bars cover \(k\) from −6 to 18 rad/m; each is the mean of three values of \(|\phi|^2\) across its 0.25 rad/m width, divided by the value at \(q = 0\). The corkscrew turns at 1.2 rad/s: that is one overall phase applied everywhere, an aid to the eye, not a travelling wave. No random numbers.`,
          observables: String.raw`\(\Delta x\): the rms width of \(|\psi|^2\) from the samples. \(\Delta k\) for the Gaussian: the rms width of the numerical \(|\phi|^2\) over \(|q| \le 4/\sigma\) on 256 points. For the hats the rms width is infinite, so the code quotes the first zero \(2\pi/a\) and multiplies that by \(\Delta x\); this product is not the one bounded by ½. The graph shows the numerical \(|\phi|^2\) (filled) against the closed form (line) on 241 points. The mint bars are \(2\Delta x\) and \(2\Delta k\), or the span between first zeros, clipped to the bench and the rail.`,
          units: String.raw`Metres and rad/m. \(\psi\) has no unit, peaks at 1 and is drawn 0.9 m tall. On the bar rail 1 rad/m is 0.45 m and the tallest bar is 2.8 m. To read the result as quantum mechanics multiply \(k\) by \(\hbar\): \(\Delta x\,\Delta p \ge \hbar/2\). The same numbers describe a pulse in time, with \(x \to t\) and \(k \to \omega\).`,
          limits: String.raw`The "pure wave" is an 11 m piece, so its line has first zeros at \(k_0 \pm 0.57\) rad/m and the bars show a line a few bars wide, not a perfectly sharp one. Fringes finer than about 1 rad/m (slits more than 6 m apart) are poorly resolved by the 0.25 rad/m bars; the graph resolves them. First zeros beyond the rail are flagged in the label but not drawn. One dimension and one instant: a free quantum packet would spread in time, and that is on island 23.`,
          open: String.raw`The bound itself is a theorem. What is still argued is what it says about measurement. Ozawa (2003) gave a relation between error and disturbance under which their plain product can fall below \(\hbar/2\), and experiments since 2012 support it; Busch, Lahti and Werner (2013) proved a relation of Heisenberg's form for errors defined differently. Entropic relations (Maassen and Uffink 1988) give bounds that do not depend on the state, the form used in quantum cryptography.`,
          primary: [
            'Fourier, Théorie analytique de la chaleur (1822)',
            'Heisenberg, Zeitschrift für Physik 43, 172 (1927)',
            'Kennard, Zeitschrift für Physik 44, 326 (1927)',
            'Maassen and Uffink, Physical Review Letters 60, 1103 (1988)',
            'Ozawa, Physical Review A 67, 042105 (2003)',
            'Busch, Lahti and Werner, Physical Review Letters 111, 160405 (2013)'
          ]
        }
      },
      data: function (p) {
        if (p && bars) compute(p);
        var R = rowsOf(20, NPAN, 3);
        for (var i = 0; i < NPAN; i++) { R[i][0] = panQ[i]; R[i][1] = panNum[i]; R[i][2] = panAna[i]; }
        return { title: 'Spectrum', cols: ['k (rad/m)', '|phi|^2 from the 256-sample sum (peak = 1)', '|phi|^2 exact (peak = 1)'], rows: R };
      }
    });
  })();
})();
