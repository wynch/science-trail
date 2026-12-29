(function () {
  'use strict';

  var PW = window.PW;
  if (!PW) return;
  var C = PW.C;
  var G = 9.81;               // m/s²
  var DEG = Math.PI / 180;
  var TEXT = '#a3adc9';       // quiet label colour, scene and graphs

  function V(x, y, z) { return new THREE.Vector3(x || 0, y || 0, z || 0); }
  function box(w, h, d, mat) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); }
  function cyl(r, h, mat, seg) { return new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 16), mat); }
  function fx(v, d) { return Number(v).toFixed(d === undefined ? 1 : d); }

  // Signed number with a real minus sign and no "-0.0".
  function sg(v, d) {
    var t = fx(Math.abs(v), d);
    if (parseFloat(t) === 0) return t;
    return (v < 0 ? '−' : '+') + t;
  }

  function rgba(hex, a) {
    return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')';
  }

  // Smallest of 1, 2, 5 × 10ⁿ that is >= x.
  function nice(x) {
    if (!(x > 0)) return 1;
    var e = Math.pow(10, Math.floor(Math.log(x) / Math.LN10));
    var m = x / e;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e;
  }

  // n tick marks in one draw call. each(i, dummy) sets the dummy's position, rotation and scale (a unit box).
  var unitBox = null;
  function ticks(n, mat, each) {
    if (!unitBox) unitBox = new THREE.BoxGeometry(1, 1, 1);
    var mesh = new THREE.InstancedMesh(unitBox, mat, n);
    var d = new THREE.Object3D();
    for (var i = 0; i < n; i++) {
      d.position.set(0, 0, 0);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      each(i, d);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  // Graph helpers on top of PW.axes / PW.plotLine.
  // A dashed series. PW.plotLine clears the dash before it strokes, so the path is drawn here, the same way:
  // clipped to the frame, broken at non-finite points.
  function dashed(ctx, ax, xs, ys, color, width, dash) {
    var n = Math.min(xs.length, ys.length), pen = false, i, px, py;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0);
    ctx.clip();
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      px = ax.X(xs[i]); py = ax.Y(ys[i]);
      if (!isFinite(px) || !isFinite(py)) { pen = false; continue; }
      px = Math.max(-20000, Math.min(20000, px)); py = Math.max(-20000, Math.min(20000, py));
      if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      pen = true;
    }
    if (ctx.setLineDash) ctx.setLineDash(dash || [5, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = width > 0 ? width : 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // rows: [color, text, mark]. mark (optional) shows the series' own shape, so the key does not rest on hue alone:
  // 'dot' for a marker, or a dash array for a dashed line; without it a short solid bar.
  function legend(ctx, ax, rows) {
    var left = Math.min(ax.x0, ax.x1) + 8, top = Math.min(ax.y0, ax.y1) + 11;
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (var i = 0; i < rows.length; i++) {
      var y = top + 14 * i, mark = rows[i][2];
      if (mark === 'dot') {
        ctx.fillStyle = rows[i][0];
        ctx.beginPath(); ctx.arc(left + 6, y, 4, 0, Math.PI * 2); ctx.fill();
      } else if (mark) {
        ctx.strokeStyle = rows[i][0]; ctx.lineWidth = 2;
        if (ctx.setLineDash) ctx.setLineDash(mark);
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + 14, y); ctx.stroke();
        if (ctx.setLineDash) ctx.setLineDash([]);
      } else {
        ctx.fillStyle = rows[i][0];
        ctx.fillRect(left, top + 14 * i - 1, 12, 3);
      }
      ctx.fillStyle = TEXT;
      ctx.fillText(rows[i][1], left + 17, top + 14 * i);
    }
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

  // ------------------------------------------------------------ 1. Motion
  (function () {
    var LEN = 11;             // track length, m
    var X0 = -5.5;
    var ZF = -1.6, ZN = 1.6;
    var POSTS = 26;           // >= longest run (6.7 s) / 0.5 s + 1
    var KA = 0.3;             // arrow length per m/s
    var HN = 220, HDT = 0.04; // graph history: one sample per 0.04 s
    var TN = 36;              // points on the predicted curves
    var far, near, farArrow, nearArrow, farTag, nearTag, clock, farPosts = [], nearPosts = [];
    var o, v;
    var ht = new Float32Array(HN), hxf = new Float32Array(HN), hxn = new Float32Array(HN);
    var hvf = new Float32Array(HN), hvn = new Float32Array(HN), hn = 0;
    var tht = new Float32Array(TN), thf = new Float32Array(TN), thn = new Float32Array(TN);
    var dotX = new Float32Array(1), dotY = new Float32Array(1);
    var s = { t: 0, xf: 0, xn: 0, vf: 0, vn: 0, v0: 0, next: 0, hnext: 0, nf: 0, nn: 0, done: false, hold: 0, tag: 1 };
    // For the quest: who won the last finished race, and the steady speed it was run at.
    // It outlives the automatic re-runs and is cleared only when the island is reset.
    // For the challenge: `gap` is how far the losing cart was from the end when the winner got there, m (null until
    // a run has ended since the last reset of the island).
    var latch = { win: '', vs: 0, gap: null };

    // For the prediction: how far along the track the speeding cart draws level with the steady one, m, from the
    // closed forms the carts are moved by (x = v·t and x = v₀·t + ½·a·t², equal at t = 2·(v − v₀)/a). Null when it
    // never trails, or when a cart reaches the end first. A run of the island gives the same place: 8.000 m at
    // 2 m/s against 1.0 m/s² from rest.
    function level(p) {
      if (!(p.speed > p.v0)) return null;
      var x = p.speed * 2 * (p.speed - p.v0) / p.accel;
      return x <= LEN ? x : null;
    }

    function sample() {
      if (hn >= HN) return;
      ht[hn] = s.t; hxf[hn] = s.xf; hxn[hn] = s.xn; hvf[hn] = s.vf; hvn[hn] = s.vn;
      hn++;
    }

    function place() {
      var xf = X0 + s.xf, xn = X0 + s.xn;
      far.position.x = xf;
      near.position.x = xn;
      // Arrow length shows the speed; it is cut short at the island edge.
      farArrow.setVec(o.set(xf, 0.98, ZF), v.set(s.xf < LEN ? Math.min(s.vf * KA, 6.0 - xf) : 0, 0, 0));
      nearArrow.setVec(o.set(xn, 0.98, ZN), v.set(s.xn < LEN ? Math.min(s.vn * KA, 6.0 - xn) : 0, 0, 0));
      farTag.position.set(xf, 1.42, ZF);
      nearTag.position.set(xn, 1.42, ZN);
    }

    function tags() {
      farTag.setText(fx(s.vf) + ' m/s');
      nearTag.setText(fx(s.vn) + ' m/s');
      clock.setText('t = ' + fx(s.t) + ' s');
    }

    function reset(p) {
      s.v0 = p ? p.v0 : 0;
      s.t = 0; s.xf = 0; s.xn = 0; s.vn = s.v0; s.vf = p ? p.speed : 2;
      s.next = 0; s.nf = 0; s.nn = 0; s.done = false; s.hold = 0; s.tag = 1;
      hn = 0;
      sample();
      s.hnext = HDT;
      for (var i = 0; i < POSTS; i++) { farPosts[i].visible = false; nearPosts[i].visible = false; }
      place();
      tags();
    }

    // Area under the plotted v–t line of the speeding cart (trapezoids), up to now.
    function area() {
      var a = 0, i;
      for (i = 1; i < hn; i++) a += 0.5 * (hvn[i] + hvn[i - 1]) * (ht[i] - ht[i - 1]);
      if (hn > 0) a += 0.5 * (s.vn + hvn[hn - 1]) * (s.t - ht[hn - 1]);
      return a;
    }

    PW.addStation({
      n: 1,
      title: 'Motion',
      tagline: 'Steady speed versus speeding up',
      hook: 'Which cart wins: the steady one or the one that keeps speeding up?',
      quest: [
        { ask: 'Make the steady cart reach the end first.',
          done: function () { return latch.win === 'steady'; },
          win: 'A steady cart can win a short race, if it is fast enough from the start.' },
        { ask: 'Now keep Steady speed at 3 or more and make the speeding cart win.',
          done: function () { return latch.win === 'speeding' && latch.vs >= 2.95; },
          win: 'However fast the steady cart is, a cart that keeps gaining speed overtakes it, given enough track.' }
      ],
      bet: {
        options: ['The speeding one, eventually', 'The steady one, always'],
        right: 0,
        miss: 'Many think a fast steady start keeps the lead. A cart that keeps gaining speed catches up and passes, given enough track.'
      },
      notYet: 'The near cart just speeds up by itself here. What actually makes something gain speed?',
      notYetAt: 2,
      // Every readout row is a moment of a race still being run (a clock, a place, a speed, a growing area): none is a result.
      sweep: false,
      tasks: [
        // Anchor and scale. The carts are level when v·t = ½·a·t²: after t = 2v/a, at x = 2v²/a. The anchor (2 m/s,
        // 1.0 m/s², from rest) gives 8 m. Each set-up changes one part by a round factor: half the steady speed (a
        // quarter, 2 m), twice the speeding-up (a half, 4 m), three quarters of the steady speed (nine sixteenths, 4.5 m).
        // The meeting place is on no readout row; the graph shows it only once the set-up is applied, after lock-in.
        { text: 'At Steady speed 2 m/s, Speeding up 1.0 m/s² and Start speed 0, the speeding cart draws level 8 m along. Change one thing, as below: how far along now?',
          hint: 'They are level when both have covered the same distance in the same time. Ask what the change does to that time, then to the distance.',
          guess: { unit: 'm', tol: 0.1,
                   from: { speed: 2, accel: 1, v0: 0 },
                   value: function (p) { return level(p); },
                   then: [
                     { speed: 1, accel: 1, v0: 0 },
                     { speed: 2, accel: 2, v0: 0 },
                     { speed: 1.5, accel: 1, v0: 0 }
                   ],
                   how: 'They draw level after 2v/a seconds, at x = 2v²/a. Half the steady speed: half the time at half the pace, a quarter of 8 m. Twice the speeding-up: half.',
                   wrong: [
                     // The distance in step with the steady speed: v/(2 m/s) where the law has its square.
                     { value: function (p) { var x = level(p); return p.speed === 2 || x === null ? null : x * 2 / p.speed; },
                       say: 'That is the straight-line rule: the distance in step with the speed. The time to draw level shrinks with the speed too, so the distance goes as the speed squared.' },
                     // The speeding-up counted twice: (1/a)² where the law has 1/a.
                     { value: function (p) { var x = level(p); return p.accel === 1 || x === null ? null : x / p.accel; },
                       say: 'That counts the speeding-up twice. It counts once: twice the speeding-up, half the time to draw level, half the distance.' }
                   ] } },
        // Challenge. Swept with this island's own update: every level-2 slider step (31 steady speeds × 26
        // speeding-ups × 21 start speeds = 16 926 races). The losing cart is within 10 cm in 171 of them, within 5 cm in
        // 79, and six are dead heats (0 cm: 2.5 m/s against 1.0 m/s² from 0.3 m/s is one). The defaults give 244 cm; the
        // best with one slider moved is 26 cm (Steady speed 2.6), so the goal needs two.
        { text: 'Photo finish: when the first cart reaches the end, the other must be within 10 cm of it.',
          score: { unit: 'cm', better: 'low', best: 0, goal: 10,
                   value: function () { return latch.gap === null ? null : latch.gap * 100; } } }
      ],
      why: {
        q: 'At 2 m/s against 1.2 m/s² from rest, the carts move equally fast at 1.67 s. Yet the speeding cart only draws level at 3.33 s. Why so late?',
        options: [
          'It speeds up weakly at first and strongly later',
          'It was the slower cart at first, so it fell behind',
          'The gap grew for 1.67 s and takes as long to close'
        ],
        answer: 2,
        because: [
          'Not so: it gains 1.2 m/s every second, from the first second to the last. It is late because it first fell behind.',
          'Only half the reason: that says why it trails at 1.67 s. Closing the gap then takes as long as opening it did.',
          'Yes. Until 1.67 s it is the slower cart and the gap grows, to 1.67 m. After that it is the faster one by just as much, second for second.'
        ]
      },
      level: 'School',
      law: 'x = v₀·t + ½·a·t²',
      text: 'The far cart keeps one speed, so its posts land the same distance apart. The near cart gains speed each second, so its gaps grow. Both drop a post every half second. Give the near cart a start speed and watch the graph: a straight line against a parabola.',
      explore: { text: 'The far cart keeps one speed, so its posts land the same distance apart. The near cart gains speed each second, so its gaps grow. Both drop a post every half second. Over a long enough track the cart that keeps speeding up always wins.' },
      controls: [
        { key: 'speed', label: 'Steady speed', lvl: 1, min: 1, max: 4, hardMax: 8, step: 0.1, value: 2, unit: 'm/s' },
        { key: 'accel', label: 'Speeding up', lvl: 1, min: 0.5, max: 3, hardMax: 10, step: 0.1, value: 1.2, unit: 'm/s²' },
        { key: 'v0', label: 'Start speed', lvl: 2, min: 0, max: 2, hardMax: 6, step: 0.1, value: 0, unit: 'm/s' }
      ],
      build: function (g) {
        o = V(); v = V();
        var trackMat = PW.mat(C.steel, { rough: 0.8 });
        var stopMat = PW.mat(C.coral, { emissive: 0.3 }), stops = [];
        [ZF, ZN].forEach(function (z) {
          var tr = box(LEN + 1, 0.12, 0.5, trackMat);
          tr.position.set(0, 0.06, z);
          g.add(tr);
          var stop = box(0.12, 0.6, 0.6, stopMat);
          stop.position.set(X0 + LEN + 0.5, 0.3, z);
          g.add(stop);
          stops.push(stop);
        });

        // Carts: a body on two axles.
        var wheelGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.72, 14);
        wheelGeo.rotateX(Math.PI / 2);
        var wheelMat = PW.mat(C.slate, { rough: 0.5, metal: 0.3 });
        function cart(hex, z) {
          var body = box(0.9, 0.36, 0.6, PW.mat(hex, { emissive: 0.15 }));
          body.position.set(X0, 0.43, z);
          [-0.27, 0.27].forEach(function (dx) {
            var wh = new THREE.Mesh(wheelGeo, wheelMat);
            wh.position.set(dx, -0.18, 0);
            body.add(wh);
          });
          g.add(body);
          return body;
        }
        far = cart(C.sky, ZF);
        near = cart(C.amber, ZN);

        var postGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8);
        var fm = PW.mat(C.sky, { emissive: 0.5 }), nm = PW.mat(C.amber, { emissive: 0.5 });
        for (var i = 0; i < POSTS; i++) {
          var a = new THREE.Mesh(postGeo, fm), b = new THREE.Mesh(postGeo, nm);
          a.position.set(0, 0.4, ZF - 0.5);
          b.position.set(0, 0.4, ZN - 0.5);
          a.visible = false; b.visible = false;
          g.add(a); g.add(b);
          farPosts.push(a); nearPosts.push(b);
        }

        // Two floor rulers, a tick every half metre: one in front, one between the tracks.
        var rulers = ticks(46, PW.mat(C.paper, { opacity: 0.6 }), function (i, d) {
          var k = i % 23;
          d.position.set(X0 + k * 0.5, 0.012, i < 23 ? 2.5 : 0);
          d.scale.set(0.04, 0.02, k % 10 === 0 ? 0.9 : k % 2 === 0 ? 0.6 : 0.3);
        });
        g.add(rulers);
        var stands = [rulers];
        [0, 2, 4, 6, 8, 10].forEach(function (d) {
          var tl = PW.label(d === 10 ? '10 m' : String(d), { h: 0.26, color: TEXT });
          tl.position.set(X0 + d, 0.26, 3.0);
          g.add(tl);
          stands.push(tl);
        });
        var start = box(0.05, 0.02, 4.9, PW.mat(C.mint, { emissive: 0.4, opacity: 0.7 }));
        start.position.set(X0, 0.012, 0.3);
        g.add(start);
        stands.push(start);

        farArrow = PW.arrow(C.mint);
        nearArrow = PW.arrow(C.mint);
        g.add(farArrow);
        g.add(nearArrow);
        farTag = PW.label('2.0 m/s', { h: 0.26, color: '#6ee7b7' });
        nearTag = PW.label('3.0 m/s', { h: 0.26, color: '#6ee7b7' });
        g.add(farTag);
        g.add(nearTag);

        var l1 = PW.label('steady speed', { h: 0.34, color: '#58c4f6' });
        l1.position.set(-3.6, 2.4, ZF);
        var l2 = PW.label('speeding up', { h: 0.34, color: '#ffb547' });
        l2.position.set(-3.6, 2.0, ZN);
        g.add(l1);
        g.add(l2);
        clock = PW.label('t = 2.5 s', { h: 0.4 });
        clock.position.set(0.6, 3.1, ZF);
        g.add(clock);
        var note = PW.label('one post every 0.5 s', { h: 0.24, color: TEXT });
        note.position.set(3.9, 2.3, ZF);
        g.add(note);

        // Still frame: t = 2.5 s at the default settings, with the posts dropped so far.
        s.t = 2.5; s.xf = 5; s.xn = 3.75; s.vf = 2; s.vn = 3;
        [0, 1, 2, 3, 4, 5].forEach(function (k) {
          farPosts[k].position.x = X0 + k; farPosts[k].visible = true;
          nearPosts[k].position.x = X0 + 0.15 * k * k; nearPosts[k].visible = true;
        });
        place();
        tags();
        this.anchors = { cartSteady: far, cartSpeeding: near, stop: stops[1] };   // voyage: what travels on
        this.voyageStands = stands;                                              // floor rulers and start line
      },
      reset: function (p) { latch.win = ''; latch.vs = 0; latch.gap = null; reset(p); },
      update: function (dt, p) {
        if (p.v0 !== s.v0) reset(p);
        if (s.done) {
          s.hold += dt;
          if (s.hold >= 1) reset(p);
          return;
        }
        var a = p.accel, h = dt, tau;
        s.vf = p.speed;
        // Stop the step exactly where the first cart reaches the end of its track.
        if (s.xf + p.speed * h >= LEN) h = Math.max(0, (LEN - s.xf) / p.speed);
        if (s.xn + (s.vn + 0.5 * a * h) * h >= LEN) {
          tau = (-s.vn + Math.sqrt(s.vn * s.vn + 2 * a * (LEN - s.xn))) / a;
          if (tau < h) h = Math.max(0, tau);
        }
        // Constant acceleration: this step is exact, not an approximation.
        s.xf += p.speed * h;
        s.xn += (s.vn + 0.5 * a * h) * h;
        s.vn += a * h;
        s.t += h;
        if (h < dt) {
          if (s.xf > LEN - 1e-6) s.xf = LEN;
          if (s.xn > LEN - 1e-6) s.xn = LEN;
        }
        while (s.t >= s.next) {
          var back = s.t - s.next;      // the post belongs to this earlier instant
          if (s.xf < LEN && s.nf < POSTS) {
            farPosts[s.nf].position.x = X0 + s.xf - p.speed * back;
            farPosts[s.nf].visible = true;
            s.nf++;
          }
          if (s.xn < LEN && s.nn < POSTS) {
            nearPosts[s.nn].position.x = X0 + s.xn - s.vn * back + 0.5 * a * back * back;
            nearPosts[s.nn].visible = true;
            s.nn++;
          }
          s.next += 0.5;
        }
        if (s.t >= s.hnext) { sample(); s.hnext += HDT; }
        if (s.xf >= LEN || s.xn >= LEN) {
          s.done = true; s.hold = 0;
          latch.win = s.xn < LEN ? 'steady' : s.xf < LEN ? 'speeding' : 'tie';
          latch.vs = p.speed;
          latch.gap = LEN - Math.min(s.xf, s.xn);
          if (hn > 0 && ht[hn - 1] < s.t) sample();
          s.tag = 1;
        }
        s.tag += dt;
        if (s.tag >= 0.1) { s.tag = 0; tags(); }
        place();
      },
      readoutCore: 3,
      readout: function () {
        return [
          ['Time', fx(s.t) + ' s'],
          ['Steady cart', fx(s.vf) + ' m/s · ' + fx(s.xf, 2) + ' m'],
          ['Speeding cart', fx(s.vn, 2) + ' m/s · ' + fx(s.xn, 2) + ' m'],
          ['Area under v–t', fx(area(), 2) + ' m']
        ];
      },
      data: function () {
        return {
          title: 'Position and speed against time, this run',
          cols: ['t (s)', 'x steady (m)', 'x speeding (m)', 'v steady (m/s)', 'v speeding (m/s)'],
          rows: table(1, hn, function (i, r) {
            r[0] = rd(ht[i]); r[1] = rd(hxf[i]); r[2] = rd(hxn[i]); r[3] = rd(hvf[i]); r[4] = rd(hvn[i]);
          })
        };
      },
      panel: {
        title: 'Position and speed against time',
        draw: function (ctx, w, h, p) {
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: 7, ymin: 0, ymax: 12,
            xLabel: 't (s)', yLabel: 'x (m)   ·   dashed: v (m/s)', xTicks: 7, yTicks: 4
          });
          var sky = PW.css(C.sky), amber = PW.css(C.amber), i, tt;
          // Predicted curves for the current sliders, faint.
          for (i = 0; i < TN; i++) {
            tt = 7 * i / (TN - 1);
            tht[i] = tt;
            thf[i] = Math.min(LEN, p.speed * tt);
            thn[i] = Math.min(LEN, p.v0 * tt + 0.5 * p.accel * tt * tt);
          }
          PW.plotLine(ctx, ax, tht, thf, rgba(C.sky, 0.28), 1);
          PW.plotLine(ctx, ax, tht, thn, rgba(C.amber, 0.28), 1);
          if (hn > 1) {
            var T = ht.subarray(0, hn);
            // The area under the speeding cart's v–t line is its distance.
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(ax.X(ht[0]), ax.Y(0));
            for (i = 0; i < hn; i++) ctx.lineTo(ax.X(ht[i]), ax.Y(Math.min(12, hvn[i])));
            ctx.lineTo(ax.X(ht[hn - 1]), ax.Y(0));
            ctx.closePath();
            ctx.fillStyle = rgba(C.amber, 0.13);
            ctx.fill();
            ctx.restore();
            dashed(ctx, ax, T, hvf.subarray(0, hn), rgba(C.sky, 0.7), 1.25);
            dashed(ctx, ax, T, hvn.subarray(0, hn), rgba(C.amber, 0.7), 1.25);
            PW.plotLine(ctx, ax, T, hxf.subarray(0, hn), sky, 2);
            PW.plotLine(ctx, ax, T, hxn.subarray(0, hn), amber, 2);
          }
          dotX[0] = s.t; dotY[0] = s.xf;
          PW.plotDots(ctx, ax, dotX, dotY, sky, 3.5);
          dotY[0] = s.xn;
          PW.plotDots(ctx, ax, dotX, dotY, amber, 3.5);
          legend(ctx, ax, [
            [sky, 'steady: x = v·t'],
            [amber, 'speeding: x = v₀·t + ½·a·t²'],
            [rgba(C.amber, 0.4), 'shaded: area under v–t']
          ]);
        }
      },
      deep: {
        ladder: {
          words: [
            'A steady cart covers the same distance every second. A cart that speeds up covers more in each second than in the one before.',
            'So its lead or lag does not change evenly: from a standing start it falls behind at first, then closes in faster and faster. With enough track it always passes.',
            'Speeding up at a constant rate means gaining the same extra speed every second. It is the speed that grows evenly; the distance grows by more each second.'
          ],
          numbers: function (p) {
            var f = PW.plain, t = 3, u = PW.round(p.v0 + p.accel * t), avg = PW.round((p.v0 + u) / 2);
            return [
              'Take the first ' + t + ' s, on a track as long as you like. The steady cart does ' + f(p.speed) + ' m/s × ' + t + ' s = ' + f(p.speed * t) + ' m.',
              'The other cart starts at ' + f(p.v0) + ' m/s and gains ' + f(p.accel) + ' m/s every second. After ' + t + ' s it does ' + f(p.v0) + ' + ' + f(p.accel) + ' × ' + t + ' = ' + f(u) + ' m/s.',
              'Its speed grew evenly, so its average is halfway: (' + f(p.v0) + ' + ' + f(u) + ') ÷ 2 = ' + f(avg) + ' m/s.',
              'So it has covered ' + f(avg) + ' m/s × ' + t + ' s = ' + f(avg * t) + ' m.'
            ];
          },
          law: {
            tex: String.raw`x = v_0\,t + \tfrac12\,a\,t^2`,
            letters: [['x', 'distance covered, in metres'], ['v₀', 'speed at the start, in m/s'], ['a', 'speed gained each second, in m/s²'], ['t', 'time since the start, in seconds']],
            use: [
              'The first part is what the starting speed alone would cover. The second is the extra from speeding up; the ½ is there because the average gain is half the final gain.',
              'From a standing start, twice the time gives four times the distance. For the steady cart a = 0, and only x = v₀·t is left.'
            ]
          }
        },
        hood: {
          model: String.raw`Two carts on straight 11 m tracks. Far cart: \(\dot x = v\), with \(v\) read from the slider every frame. Near cart: \(\ddot x = a\), starting at \(x = 0\) with speed \(v_0\). No mass, no friction and no force appear: this island is kinematics only. A run ends when either cart reaches 11 m; the scene holds for 1 s and starts again.`,
          method: String.raw`Each frame applies the closed forms \(x \leftarrow x + (v + \tfrac12 a h)\,h\) and \(v \leftarrow v + a h\) with \(h\) the frame time. They are exact while the sliders hold still. The last step is cut to the moment the first cart reaches the end; for the near cart that is \(h = (-v + \sqrt{v^2 + 2a(11 - x)})/a\). Each post is dated back to its exact half second inside the frame. Changing the start speed restarts the run; the other two sliders act mid-run. No random numbers.`,
          observables: String.raw`Time, speeds and positions are the live state. "Area under v–t" is a trapezoid sum over the near cart's recorded speed, sampled every 0.04 s (220 samples, 8.8 s), plus the piece up to now. A trapezoid is exact for a straight v–t line; moving the acceleration slider mid-run bends the line and costs at most one sample of error. The graph shows the recorded \(x(t)\) solid and \(v(t)\) dashed, with faint predicted curves that assume the present slider values held from \(t = 0\).`,
          units: String.raw`SI throughout and real time: one metre in the scene is one metre and one second is one second. Speed arrows are 0.3 m long per m/s and are cut short at the island edge.`,
          limits: String.raw`Nothing here says why a cart speeds up; that is the next island. The carts are points on a line: no wheels, no drag, no top speed. The slider ranges keep every run under 6.7 s, inside the 7 s graph and the 8.8 s of recorded history. Velocities add this simply only far below light speed (island 11).`,
          open: String.raw`Settled within its range. Constant-acceleration kinematics is calculus applied to definitions. It stops being the whole story near light speed, where a constant push no longer gives a constant acceleration, and at atomic scales, where a particle has no sharp path to follow.`,
          primary: [
            String.raw`Nicole Oresme, Tractatus de configurationibus qualitatum et motuum (c. 1350): the area under a speed–time figure gives the distance`,
            String.raw`Galileo Galilei, Discorsi e dimostrazioni matematiche intorno a due nuove scienze (Leiden, 1638), Third Day: uniformly accelerated motion`
          ]
        },
        eqs: [
          { tex: String.raw`v = \frac{dx}{dt}, \qquad a = \frac{dv}{dt} = \frac{d^2x}{dt^2}`,
            note: 'Velocity is how fast position changes. Acceleration is how fast velocity changes.' },
          { tex: String.raw`v(t) = v_0 + a\,t`,
            note: 'With a constant acceleration the velocity grows along a straight line.' },
          { tex: String.raw`x(t) = x_0 + v_0\,t + \tfrac{1}{2}\,a\,t^2`,
            note: 'Position is a parabola in time. Set a = 0 and it becomes the straight line of the steady cart.' },
          { tex: String.raw`v^2 = v_0^2 + 2\,a\,\Delta x`,
            note: 'This links speed to distance covered, with no clock needed.' },
          { tex: String.raw`\Delta x = \int_{t_1}^{t_2} v(t)\,dt`,
            note: 'The distance covered is the area under the v–t graph.' }
        ],
        derive: [
          String.raw`Describe a cart by its position \(x(t)\) along the track. Over a short time its average velocity is \(\Delta x/\Delta t\). Let the time shrink to zero: \(v = dx/dt\), the slope of the x–t graph.`,
          String.raw`Acceleration is the same idea one level up: \(a = dv/dt\), the slope of the v–t graph.`,
          String.raw`Take \(a\) constant and integrate once: \(v(t) = v_0 + \int_0^t a\,dt' = v_0 + a t\).`,
          String.raw`Integrate again: \(x(t) = x_0 + \int_0^t (v_0 + a t')\,dt' = x_0 + v_0 t + \tfrac12 a t^2\). The steady cart is the case \(a = 0\), so \(x = v t\).`,
          String.raw`The same result as a picture: under the v–t line sit a rectangle of area \(v_0 t\) and a triangle of area \(\tfrac12 (a t)\,t\). Their sum is the distance.`,
          String.raw`Remove the time. From \(v = v_0 + a t\), \(t = (v - v_0)/a\). Put that into the position formula: \(\Delta x = (v^2 - v_0^2)/(2a)\), so \(v^2 = v_0^2 + 2a\,\Delta x\). The chain rule gives it in one line: \(a = v\,dv/dx\), so \(a\,dx = v\,dv\).`,
          String.raw`The posts fall at times \(t_n = n\tau\) with \(\tau = 0.5\ \text{s}\). The gap between post \(n\) and post \(n+1\) is \(v_0\tau + \tfrac12 a\tau^2(2n+1)\). Each gap is longer than the last by the same amount, \(a\tau^2\). From rest the gaps go as 1 : 3 : 5 : 7.`
        ],
        tryIt: [
          'Set Start speed to 0 and Speeding up to 1.0 m/s². Read the gaps between the amber posts on the ruler. Expected: 0.125 m, 0.375 m, 0.625 m, in the ratio 1 : 3 : 5, because each gap grows by a·τ² = 0.25 m.',
          'Set Steady speed to 2 m/s, Start speed to 0 and Speeding up to 1.0 m/s². Expected: the speeding cart draws level at t = 2v/a = 4 s and x = 8 m, where the parabola crosses the straight line on the graph. At that moment it moves at 4 m/s, twice the steady speed.',
          'Set Start speed to 2 m/s and Speeding up to 2.0 m/s². Read the speeding cart’s speed as it passes the 8 m mark. Expected: 6 m/s, because v² = 2² + 2·2·8 = 36.',
          'Watch the shaded area under the dashed amber line, then change Speeding up in mid-run. Expected: the readout “Area under v–t” matches the speeding cart’s distance at every moment. When the slider moves, the dashed line bends and the area rule still holds, because distance is the area under the v–t line.'
        ],
        facts: [
          'Galileo published the rule that distance from rest grows as the square of the time in Two New Sciences, 1638. He slowed the fall down with a sloping ramp so he could time it.',
          'Free fall near the ground has a = 9.8 m/s². From rest that is 4.9 m in the first second and 19.6 m in the first two.',
          'A car that reaches 100 km/h in 10 s averages 2.8 m/s² and needs about 139 m to do it.'
        ],
        refs: [
          'Halliday, Resnick and Walker, Fundamentals of Physics',
          'Kleppner and Kolenkow, An Introduction to Mechanics',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, Volume 1'
        ]
      }
    });
  })();

  // ------------------------------------------------------------ 2. Forces
  (function () {
    var TOP = 1.3;            // hinge height = board top at tilt 0, m
    var PX = -4.6;            // hinge x, m
    var BL = 9.2;             // board length, m
    var SB = 0.3, XE = 9.0;   // faces of the bottom and top stops, m along the board from the hinge
    var XS = 2.4;             // block start (centre), m along the board
    var JS = BL - 0.5;        // where the jack meets the board, m along the board
    var K = 0.02;             // arrow length per newton: 1 m of arrow = 50 N
    var HN = 400, HDT = 0.05; // graph history: 20 s
    var ramp, block, jack, ref, angLabel, holdLabel;
    var pushArrow, fricArrow, weightArrow, normArrow, netArrow;
    var pushLabel, fricLabel, weightLabel, normLabel, netLabel;
    var o, v;
    var ht = new Float32Array(HN), hv = new Float32Array(HN), hf = new Float32Array(HN), hs = new Float32Array(HN), hn = 0;
    var s = { x: XS, v: 0, a: 0, net: 0, fr: 0, N: 0, held: true, done: false, hold: 0, t: 0, hnext: 0 };
    // For the quest: the push has set the block sliding; and it has done so with the heaviest block.
    // Both outlive the automatic re-runs and are cleared only when the island is reset.
    var latch = { moved: false, heavy: false };

    function size(m) { return 0.5 + 0.09 * m; }

    // For the prediction: the acceleration a block at rest starts with, m/s² up the slope, by the rule update()
    // applies (0 while friction holds it). A run gives the same number: −2.4334 m/s² at 20°, μ 0.10, no push.
    function fromRest(p) {
      var th = p.tilt * DEG, N = p.mass * G * Math.cos(th), D = p.push - p.mass * G * Math.sin(th), fmax = p.mu * N;
      return Math.abs(D) <= fmax ? 0 : (D - (D > 0 ? 1 : -1) * fmax) / p.mass;
    }

    function sample() {
      if (hn === HN) {
        ht.copyWithin(0, 1); hv.copyWithin(0, 1); hf.copyWithin(0, 1);
        hn--;
      }
      ht[hn] = s.t; hv[hn] = s.v; hf[hn] = s.net;
      hn++;
    }

    // Everything on the board lives in the ramp group: local x runs up the slope, local y is at right angles to it.
    function place(p) {
      var th = p.tilt * DEG, c = Math.cos(th), sn = Math.sin(th);
      var sz = size(p.mass), yc = sz / 2, zf = sz / 2 + 0.14;
      ramp.rotation.z = th;
      jack.position.x = PX + JS * c + 0.16 * sn;
      jack.scale.y = Math.max(0.05, TOP + JS * sn - 0.16 * c);
      ref.visible = p.tilt > 0.25;
      angLabel.setText('θ = ' + fx(p.tilt, 1) + '°');
      holdLabel.setText('no push: holds up to ' + fx(Math.atan(p.mu) / DEG, 1) + '°');

      block.scale.set(sz, sz, sz);
      block.position.set(s.x, yc, 0);
      var W = p.mass * G;
      var lp = p.push * K, lf = s.fr * K, lw = W * K, ln = W * c * K, lnet = s.net * K;
      pushArrow.setVec(o.set(s.x - sz / 2 - lp, yc, 0), v.set(lp, 0, 0));
      fricArrow.setVec(o.set(s.x, 0.12, zf), v.set(lf, 0, 0));
      weightArrow.setVec(o.set(s.x, yc, zf), v.set(-lw * sn, -lw * c, 0));
      normArrow.setVec(o.set(s.x, yc, zf), v.set(0, ln, 0));
      netArrow.setVec(o.set(s.x, sz + 0.3, 0), v.set(lnet, 0, 0));

      pushLabel.visible = pushArrow.visible;
      pushLabel.position.set(s.x - sz / 2 - lp / 2 - 0.3, yc + 0.45, 0);
      pushLabel.setText('push ' + fx(p.push, 0) + ' N');
      fricLabel.visible = fricArrow.visible;
      fricLabel.position.set(s.x + lf + (lf < 0 ? -1.05 : 1.05), 0.32, zf);
      fricLabel.setText('friction ' + fx(Math.abs(s.fr)) + ' N');
      // Beside the arrow tip, but never under the ground.
      var wx = s.x - lw * sn, wy = Math.min(yc - lw * c - 0.25, -0.5);
      weightLabel.position.set(wx + 0.9, Math.max(wy, (0.2 - TOP - wx * sn) / c), zf);
      weightLabel.setText('weight ' + fx(W, 0) + ' N');
      normLabel.position.set(s.x + 0.95, yc + 0.6 * ln, zf);
      normLabel.setText('normal ' + fx(W * c, 0) + ' N');
      netLabel.visible = netArrow.visible;
      netLabel.position.set(s.x + lnet / 2, sz + 0.62, 0);
      netLabel.setText('net ' + fx(Math.abs(s.net)) + ' N');
    }

    function reset(p) {
      s.x = XS; s.v = 0; s.a = 0; s.net = 0; s.fr = 0; s.held = true; s.done = false; s.hold = 0;
      s.t = 0; s.hnext = 0;
      hn = 0;
      if (p) { s.N = p.mass * G * Math.cos(p.tilt * DEG); place(p); }
    }

    PW.addStation({
      n: 2,
      title: 'Forces',
      tagline: 'A push changes the speed',
      hook: 'How hard must you push to get a heavy block moving?',
      quest: [
        { ask: 'Push harder, bit by bit, until the block starts to slide.',
          done: function () { return latch.moved; },
          win: 'Friction held the block until your push beat it. After that, the extra push speeds it up.' },
        { ask: 'Now make the block as heavy as it goes and get it sliding again.',
          done: function () { return latch.heavy; },
          win: 'A heavier block presses harder on the table, so friction grips it harder. It takes a bigger push to start.' }
      ],
      bet: {
        options: ['Any push at all', 'As hard as its weight', 'More than friction’s grip'],
        right: 2,
        miss: 'Many expect any push to work, or one as big as its weight. It moves once the push beats friction, far below its weight.'
      },
      notYet: 'Real things are harder to start than to keep sliding. This table grips a moving block just as hard as a still one.',
      // Rows that are results: friction, net force, acceleration and normal force hold one value all through a run.
      // "Velocity up the slope" (row 3) is one moment of a run.
      sweep: { rows: [0, 1, 2, 4] },
      tasks: [
        // What stays the same. On a slope with no push the block slides back at g·(sin θ − μ·cos θ): the mass cancels.
        // Anchor: push 0, tilt 20°, μ 0.10, 4 kg, where the Acceleration row reads −2.43 m/s². One set-up only, twice
        // the mass: a second mass would be told by the result of the first. No other one-factor change of this island
        // is a ratio argument (friction is subtracted, not multiplied).
        { text: 'With Push 0, Tilt 20° and Friction μ 0.10, a 4 kg block slides back, gaining 2.43 m/s every second. Change one thing, as below: how much every second now?',
          hint: 'Write down the net force along the slope. Ask what the change does to each part of it, then to the acceleration.',
          guess: { unit: 'm/s²', tol: 0.1,
                   from: { push: 0, mass: 4, mu: 0.1, tilt: 20 },
                   // How fast the block gains speed down the slope; null when it holds or goes up.
                   value: function (p) { var a = fromRest(p); return a < 0 ? -a : null; },
                   then: [{ push: 0, mass: 8, mu: 0.1, tilt: 20 }],
                   how: 'Weight along the slope and friction both double with the mass, so the net force doubles. Twice the force on twice the mass: the same 2.43 m/s².',
                   wrong: [
                     // Acceleration in step with the mass.
                     { value: function (p) { var a = fromRest(p); return p.mass === 4 || !(a < 0) ? null : -a * p.mass / 4; },
                       say: 'That lets the heavier block slide faster. Its net force has doubled, but so has the mass to be moved: the two cancel.' },
                     // Acceleration as one over the mass, as if the net force stayed what it was.
                     { value: function (p) { var a = fromRest(p); return p.mass === 4 || !(a < 0) ? null : -a * 4 / p.mass; },
                       say: 'That would hold if the net force stayed the same. Here it doubles: weight along the slope and friction both grow with the mass.' }
                   ] } }
      ],
      why: {
        q: 'An 18 N push on the 4 kg block meets 7.8 N of friction, and the block gains speed all the way along the table. Why does it keep gaining speed?',
        options: [
          'A leftover force of 10.2 N keeps adding speed',
          'The push is bigger than friction, so the block moves',
          'It has not yet reached the speed an 18 N push gives'
        ],
        answer: 0,
        because: [
          'Yes. Push minus friction leaves 10.2 N, the same at every speed here. A net force does not set a speed: it adds about 2.5 m/s every second.',
          'True, but that only says why it starts. It keeps gaining speed because the 10.2 N left over goes on adding speed, second after second.',
          'No push has a speed of its own. While any net force is left the speed keeps growing; a steady speed needs a net force of zero.'
        ]
      },
      explore: {
        start: { push: 0 },   // open with the block at rest: the hook asks what it takes to start it
        text: 'Push the block and friction pushes back. Until your push beats friction, nothing moves. After that the block speeds up, and a heavy block gains speed more slowly. The arrows show every force to one scale.'
      },
      level: 'School',
      law: 'a = (F − μ·N − m·g·sin θ) / m',
      text: 'Push the block. Friction pushes back. If your push wins, the block speeds up, and a heavy block gains speed more slowly. Tilt the table and gravity joins in: the block may hold, climb or slide back. The arrows show every force to one scale.',
      controls: [
        { key: 'push', label: 'Push', lvl: 1, min: 0, max: 40, hardMax: 100, step: 1, value: 18, unit: 'N' },
        { key: 'mass', label: 'Mass', plain: 'How heavy the block is', lvl: 1, min: 1, max: 10, hardMin: 0.2, hardMax: 20, step: 0.5, value: 4, unit: 'kg' },
        { key: 'mu', label: 'Friction μ', plain: 'Roughness of the table', lvl: 2, min: 0, max: 0.6, hardMax: 1.5, step: 0.02, value: 0.2, unit: '' },
        { key: 'tilt', label: 'Tilt', lvl: 2, min: 0, max: 35, hardMax: 40, step: 0.5, value: 0, unit: '°' }
      ],
      // The phone is the board: its own slope sets Tilt while "Tilt the phone" is on. No hold: the block must be
      // free to slip while the board is being tilted.
      tilt: { key: 'tilt', from: 'flat', hint: 'The phone is the board: start with it lying flat, then lift one side.' },
      build: function (g) {
        o = V(); v = V();
        var wood = PW.mat(C.steel, { rough: 0.85 });
        var dark = PW.mat(C.slate, { rough: 0.7 });

        // Fixed parts: hinge stand, jack under the far end, level line for reading the angle.
        var stand = box(0.6, TOP - 0.16, 1.8, dark);
        stand.position.set(PX + 0.1, (TOP - 0.16) / 2, 0);
        g.add(stand);
        var jg = new THREE.BoxGeometry(0.16, 1, 1.6);
        jg.translate(0, 0.5, 0);
        jack = new THREE.Mesh(jg, dark);
        g.add(jack);
        ref = box(2.6, 0.03, 0.03, PW.mat(C.paper, { emissive: 0.5 }));
        ref.position.set(PX + 1.3, TOP, 1.14);
        g.add(ref);
        angLabel = PW.label('θ = 0.0°', { h: 0.3 });
        angLabel.position.set(PX + 1.2, 0.62, 1.9);
        g.add(angLabel);
        holdLabel = PW.label('no push: holds up to 11.3°', { h: 0.22, color: TEXT });
        holdLabel.position.set(PX + 2.0, 0.24, 1.9);
        g.add(holdLabel);
        var scale = PW.label('arrows: 1 m = 50 N', { h: 0.22, color: TEXT });
        scale.position.set(3.4, 0.24, 1.9);
        g.add(scale);

        // Tilting parts.
        ramp = new THREE.Group();
        ramp.position.set(PX, TOP, 0);
        g.add(ramp);
        var board = box(BL, 0.16, 2.2, wood);
        board.position.set(BL / 2, -0.08, 0);
        ramp.add(board);
        var stopMat = PW.mat(C.coral, { emissive: 0.3 });
        [SB - 0.06, XE + 0.06].forEach(function (x) {
          var stop = box(0.12, 0.5, 2.2, stopMat);
          stop.position.set(x, 0.25, 0);
          ramp.add(stop);
        });
        // Ruler along the front edge: zero at the bottom stop, a tick every half metre.
        ramp.add(ticks(18, PW.mat(C.paper, { opacity: 0.7 }), function (i, d) {
          d.position.set(SB + i * 0.5, 0.008, 1.1 - (i % 2 === 0 ? 0.2 : 0.11));
          d.scale.set(0.035, 0.016, i % 2 === 0 ? 0.4 : 0.22);
        }));
        [0, 2, 4, 6, 8].forEach(function (d) {
          var tl = PW.label(d === 8 ? '8 m' : String(d), { h: 0.2, color: TEXT });
          tl.position.set(SB + d, -0.09, 1.13);
          ramp.add(tl);
        });

        block = box(1, 1, 1, PW.mat(C.sky, { emissive: 0.12 }));
        ramp.add(block);
        pushArrow = PW.arrow(C.amber);
        fricArrow = PW.arrow(C.coral);
        weightArrow = PW.arrow(C.violet);
        normArrow = PW.arrow(C.mint);
        netArrow = PW.arrow(C.white);
        pushLabel = PW.label('push', { h: 0.26, color: '#ffb547' });
        fricLabel = PW.label('friction', { h: 0.26, color: '#ff6b5e' });
        weightLabel = PW.label('weight', { h: 0.26, color: '#a78bfa' });
        normLabel = PW.label('normal', { h: 0.26, color: '#6ee7b7' });
        netLabel = PW.label('net', { h: 0.26, color: '#ffffff' });
        [pushArrow, fricArrow, weightArrow, normArrow, netArrow,
          pushLabel, fricLabel, weightLabel, normLabel, netLabel].forEach(function (x) { ramp.add(x); });

        // Still frame: sliding along the level table at the default settings.
        s.x = 4.6; s.v = 3.3; s.fr = -0.2 * 4 * G; s.net = 18 + s.fr; s.a = s.net / 4; s.N = 4 * G; s.held = false;
        place({ push: 18, mass: 4, mu: 0.2, tilt: 0 });
        this.anchors = { block: block, board: board, jack: jack };   // voyage: what travels on
      },
      reset: function (p) { latch.moved = false; latch.heavy = false; reset(p); },
      update: function (dt, p) {
        if (s.done) {
          s.hold += dt;
          if (s.hold >= 0.8) reset(p);
          place(p);
          return;
        }
        var th = p.tilt * DEG, m = p.mass;
        var N = m * G * Math.cos(th);         // normal force, N
        var D = p.push - m * G * Math.sin(th);  // push minus the pull of gravity down the slope, N
        var fmax = p.mu * N;                  // one μ for holding and for sliding
        var moving = Math.abs(s.v) >= 1e-4;
        s.N = N;
        if (!moving && Math.abs(D) <= fmax) {
          // Static friction cancels the driving force exactly; the block stays put.
          s.v = 0; s.a = 0; s.fr = -D; s.held = true;
        } else {
          var dir = moving ? (s.v > 0 ? 1 : -1) : (D > 0 ? 1 : -1);
          s.held = false;
          s.fr = -dir * fmax;                 // sliding friction opposes the motion
          s.a = (D + s.fr) / m;
          var vn = s.v + s.a * dt;
          if (moving && vn * s.v < 0) {
            // The block stops inside this step. Park it; the next step decides whether friction holds it.
            s.x += 0.5 * s.v * (-s.v / s.a);
            s.v = 0;
          } else {
            s.x += (s.v + 0.5 * s.a * dt) * dt;
            s.v = vn;
          }
        }
        s.net = D + s.fr;
        if (s.v > 0.05 && s.net > 0) {
          // Sliding forward and still gaining speed: the push has beaten friction.
          latch.moved = true;
          if (p.mass >= 9.99) latch.heavy = true;
        }
        s.t += dt;
        var sz = size(m);
        if (s.x + sz / 2 >= XE) { s.x = XE - sz / 2; s.done = true; }
        else if (s.x - sz / 2 <= SB) { s.x = SB + sz / 2; s.done = true; }
        if (s.done || s.t >= s.hnext) { sample(); s.hnext = s.t + HDT; }
        if (s.done) s.hold = 0;
        place(p);
      },
      readoutCore: 2,
      readout: function () {
        return [
          ['Friction', fx(Math.abs(s.fr)) + ' N · ' + (s.held ? 'holding' : 'sliding')],
          ['Net force', sg(s.net) + ' N'],
          ['Acceleration', sg(s.a, 2) + ' m/s²'],
          ['Velocity up the slope', sg(s.v, 2) + ' m/s'],
          ['Normal force', fx(s.N) + ' N']
        ];
      },
      data: function () {
        return {
          title: 'Velocity and net force, last 20 s',
          cols: ['t (s)', 'velocity up the slope (m/s)', 'net force (N)'],
          rows: table(2, hn, function (i, r) { r[0] = rd(ht[i]); r[1] = rd(hv[i]); r[2] = rd(hf[i]); })
        };
      },
      panel: {
        title: 'Velocity and net force',
        draw: function (ctx, w, h) {
          var i, vm = 0, fm = 0, neg = false;
          for (i = 0; i < hn; i++) {
            if (Math.abs(hv[i]) > vm) vm = Math.abs(hv[i]);
            if (Math.abs(hf[i]) > fm) fm = Math.abs(hf[i]);
            if (hv[i] < -1e-3 || hf[i] < -1e-3) neg = true;
          }
          var ym = nice(Math.max(1, vm)), fs = nice(Math.max(5, fm));
          var t0 = hn ? Math.floor(ht[0]) : 0;
          var t1 = Math.max(t0 + 4, hn ? Math.ceil(ht[hn - 1]) : 0);
          var ax = PW.axes(ctx, w, h, {
            xmin: t0, xmax: t1, ymin: neg ? -ym : 0, ymax: ym,
            xLabel: 't (s)', yLabel: 'v (m/s)', xTicks: 4, yTicks: 4
          });
          var sky = PW.css(C.sky), violet = PW.css(C.violet);
          if (hn > 1) {
            // Net force on its own scale: the top of the frame is fs newtons, zero sits on the v = 0 line.
            for (i = 0; i < hn; i++) hs[i] = hf[i] * ym / fs;
            var T = ht.subarray(0, hn);
            dashed(ctx, ax, T, hs.subarray(0, hn), violet, 1.5);
            PW.plotLine(ctx, ax, T, hv.subarray(0, hn), sky, 2);
            ctx.save();
            ctx.font = '11px system-ui, sans-serif';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = violet;
            ctx.fillText(sg(hf[hn - 1]) + ' N', Math.max(ax.x0, ax.x1) - 6, ax.Y(Math.max(neg ? -ym : 0, Math.min(ym, hs[hn - 1]))) - 3);
            ctx.restore();
          }
          legend(ctx, ax, [
            [sky, 'velocity (slope = net force / mass)'],
            [violet, 'net force, dashed (frame top = ' + fs + ' N)', [5, 4]]
          ]);
        }
      },
      deep: {
        hood: {
          model: String.raw`A block of mass \(m\) on a board tilted by \(\theta\), with \(g = 9.81\ \mathrm{m/s^2}\). Normal force \(N = mg\cos\theta\); drive \(D = F - mg\sin\theta\). At rest (\(|v| < 10^{-4}\) m/s) with \(|D| \le \mu N\) the block holds, and friction equals \(-D\). Otherwise \(m\dot v = D - \mu N\,\mathrm{sgn}(v)\); a block starting from rest takes the sign of \(D\). One \(\mu\) serves for holding and for sliding.`,
          method: String.raw`One step per frame. The acceleration is constant inside a step, so \(x \leftarrow x + (v + \tfrac12 a h)h\) and \(v \leftarrow v + ah\) are exact while the sliders hold still. If the velocity would change sign inside a step, the block is parked at its exact stopping point and the next step decides whether friction holds it. The block starts at rest with its centre 2.4 m up the 9.2 m board. When a face meets a stop (0.3 m or 9.0 m) the run restarts after 0.8 s. No random numbers.`,
          observables: String.raw`Friction, net force, acceleration, velocity and normal force are the values used in the last step; "holding" means the static branch was taken. The graph samples velocity and net force every 0.05 s and keeps 400 samples (20 s). The dashed force line has its own scale, printed in the legend. The label "holds up to" is \(\arctan\mu\).`,
          units: String.raw`SI and real time. Force arrows are drawn at 1 m per 50 N. The block is a cube of side 0.5 m plus 0.09 m per kilogram: that size is a drawing choice, not a density.`,
          limits: String.raw`Real surfaces have a static coefficient a little above the sliding one, and sliding friction depends weakly on speed, on how long the surfaces have touched and on temperature. None of that is here. The block cannot tip over, there is no air drag, and a stop ends the run instead of bouncing the block.`,
          open: String.raw`Newton's laws are settled in their range. Friction is not derived from them in any simple way. Why the force is so nearly proportional to load (Bowden and Tabor's real area of contact), how it depends on sliding speed and contact age (the rate-and-state laws of Dieterich, 1979, and Ruina, 1983, used for earthquake faults), and when two clean crystal faces slide almost without friction are all active research.`,
          primary: [
            String.raw`Isaac Newton, Philosophiæ Naturalis Principia Mathematica (London, 1687): the three laws of motion`,
            String.raw`Guillaume Amontons, De la résistance causée dans les machines, Mémoires de l'Académie Royale des Sciences (1699)`,
            String.raw`Charles-Augustin Coulomb, Théorie des machines simples, Mémoires de mathématique et de physique présentés à l'Académie Royale des Sciences 10 (1785)`
          ]
        },
        eqs: [
          { tex: String.raw`\sum \vec F = m\,\vec a`,
            note: 'Newton’s second law: the net force on a body sets its acceleration.' },
          { tex: String.raw`\vec F_{A \to B} = -\,\vec F_{B \to A}`,
            note: 'Newton’s third law: the block presses on the table exactly as hard as the table presses on the block.' },
          { tex: String.raw`N = m g \cos\theta`,
            note: 'Nothing accelerates across the slope, so the normal force balances that part of the weight.' },
          { tex: String.raw`|f_s| \le \mu N, \qquad f_k = \mu N`,
            note: 'Static friction takes whatever value keeps the block still, up to a limit. Sliding friction sits at the limit and points against the motion.' },
          { tex: String.raw`a = \frac{F - \mu N - m g \sin\theta}{m}`,
            note: 'Acceleration of a block that slides up the slope under a push F along the slope.' },
          { tex: String.raw`\tan\theta_r = \mu`,
            note: 'The angle of repose: the steepest slope on which an unpushed block stays put.' }
        ],
        derive: [
          String.raw`First law: with zero net force a body keeps its velocity. Rest is only the case \(v = 0\). A force is needed to change motion, not to keep it going.`,
          String.raw`Second law: \(\sum \vec F = d\vec p/dt = m\vec a\) when the mass is constant. It is a vector equation, so we may split it along any two axes we like.`,
          String.raw`Draw the free-body diagram. Four forces act on the block: weight \(mg\) straight down, the normal force \(N\) at right angles to the board, the push \(F\) along the board, and friction \(f\) along the board. Choose axes along and across the board, tilted by \(\theta\).`,
          String.raw`Across the board the block neither lifts off nor sinks in, so \(a_\perp = 0\): \(N - mg\cos\theta = 0\).`,
          String.raw`Along the board: \(m a = F - mg\sin\theta + f\). Call \(D = F - mg\sin\theta\) the driving force.`,
          String.raw`Friction model (Amontons and Coulomb). At rest with \(|D| \le \mu N\), static friction cancels the drive: \(f = -D\) and \(a = 0\). Otherwise the block slides and \(|f| = \mu N\), pointing against the velocity. This station uses one \(\mu\) for both cases. On real surfaces the static value is a little larger.`,
          String.raw`Sliding up the slope: \(a = (F - \mu m g\cos\theta - m g\sin\theta)/m\). On the level table, \(\theta = 0\), this is the simple \(a = (F - \mu m g)/m\).`,
          String.raw`No push, block at rest: it holds while \(mg\sin\theta \le \mu\, mg\cos\theta\), that is \(\tan\theta \le \mu\). The mass cancels. Past that angle it slides down with \(a = g(\sin\theta - \mu\cos\theta)\).`
        ],
        tryIt: [
          'Tilt 0°, mass 4 kg, μ = 0.20. Raise Push from 0. Expected: the block holds until the push passes μ·m·g = 7.8 N. At 18 N it speeds up at (18 − 7.8)/4 ≈ 2.5 m/s², and the v–t line climbs with that slope.',
          'Push 0, μ = 0.30. Raise Tilt half a degree at a time. Then change the mass and try again. Expected: the block holds at 16.5° and starts to creep down at 17°, because tan 16.7° = 0.30. By 20° it slides freely. With another mass the angle is the same.',
          'Tilt 0°, μ = 0. Push for a moment, then set Push to 0. Expected: the block keeps its speed. The v–t line goes flat and the net force reads 0. That is Newton’s first law.',
          'Tilt 20°, mass 4 kg, μ = 0.10, push 0. Then set the push anywhere from 10 N to 17 N. Expected: with no push the block slides back at g·(sin 20° − 0.10·cos 20°) ≈ 2.4 m/s². With a push from 10 N to 17 N a block at rest stays at rest, and the friction arrow flips direction near 13.4 N.',
          'On a phone: Friction μ 0.60 first, Push 0, Tilt 0°. Lay a coin (not rubber) on the screen, rest one phone edge on a table, switch on Tilt the phone and lift the other edge slowly. When the coin slips, tap Pause: Tilt the phone switches off, Tilt keeps the angle. If nothing slips by 30°, try something smoother. Resume, then lower Friction μ until the block lets go. Expected: the last μ that held is your coin’s μ, within about 0.03: both hold while tan θ ≤ μ.'
        ],
        facts: [
          'Newton set out the three laws of motion in the Principia, published in 1687.',
          'One newton gives one kilogram an acceleration of 1 m/s². An apple of 100 g weighs about 1 N.',
          'Guillaume Amontons reported in 1699 that friction grows in proportion to the load and does not depend on the area of contact.',
          'Textbook tables give μ ≈ 1.0 for rubber on dry concrete and about 0.04 for Teflon on steel. A pile of dry sand settles at roughly 30° to 35°: that is its angle of repose.'
        ],
        refs: [
          'Kleppner and Kolenkow, An Introduction to Mechanics',
          'Halliday, Resnick and Walker, Fundamentals of Physics',
          'Young and Freedman, University Physics'
        ]
      }
    });
  })();

  // ----------------------------------------------------------- 3. Gravity
  (function () {
    var SLOTS = 4;
    var AIM = 4;              // where the grip sits on the line of aim, m from the pivot
    var PX = -5.5, PY = 0.14; // barrel pivot = launch point, m. PY equals the landing height (RB) so the level-ground formulas hold.
    var RB = 0.14;            // ball radius, m
    var KV = 0.15;            // arrow length per m/s
    var KG = 0.085;           // arrow length per m/s² for the gravity arrow
    var EX = 6.0, EY = 7.6;   // a ball past these leaves the island
    var SA = 91;              // range-against-angle samples: 0°, 1°, … 90°
    var barrel, gLabel, gArrow, angLabel, ghost, hit, hitLabel, vacHit, peakMark;
    var vxArrow, vyArrow, vxLabel, vyLabel;
    var balls = [], trails = [], arrows = [], st = [];
    var o, v, shot = 0, next = 0, cur = -1;
    var q = { x: 0, y: 0, vx: 0, vy: 0 };
    var out = { range: 0, time: 0, peak: 0 };
    var cache = { a: NaN, v: NaN, g: NaN, k: NaN, range: 0, time: 0, peak: 0, vr: 0, vt: 0, shown: false };
    var sw = { v: NaN, g: NaN, k: NaN, best: 45 };
    // For the quest: range of the last finished shot, m. A ball that left the island counts with its predicted range.
    // For the challenge: time in the air of the last ball that landed on the island, s. Null when the last ball
    // left the island, or when gravity or drag changed while it flew; `out` then says which: 'high' (above y = EY),
    // 'far' (past x = EX) or 'changed'.
    var latch = { last: 0, air: null, out: '' };
    var swA = new Float32Array(SA), swV = new Float32Array(SA), swD = new Float32Array(SA);
    var dotX = new Float32Array(1), dotY = new Float32Array(1);

    // One fourth-order Runge–Kutta step of dv/dt = −g·ŷ − k·|v|·v, dr/dt = v.
    function rk4(b, h, g, k) {
      var vx = b.vx, vy = b.vy, sp;
      sp = Math.sqrt(vx * vx + vy * vy);
      var ax1 = -k * sp * vx, ay1 = -g - k * sp * vy;
      var vx2 = vx + 0.5 * h * ax1, vy2 = vy + 0.5 * h * ay1;
      sp = Math.sqrt(vx2 * vx2 + vy2 * vy2);
      var ax2 = -k * sp * vx2, ay2 = -g - k * sp * vy2;
      var vx3 = vx + 0.5 * h * ax2, vy3 = vy + 0.5 * h * ay2;
      sp = Math.sqrt(vx3 * vx3 + vy3 * vy3);
      var ax3 = -k * sp * vx3, ay3 = -g - k * sp * vy3;
      var vx4 = vx + h * ax3, vy4 = vy + h * ay3;
      sp = Math.sqrt(vx4 * vx4 + vy4 * vy4);
      var ax4 = -k * sp * vx4, ay4 = -g - k * sp * vy4;
      b.x += h * (vx + 2 * vx2 + 2 * vx3 + vx4) / 6;
      b.y += h * (vy + 2 * vy2 + 2 * vy3 + vy4) / 6;
      b.vx = vx + h * (ax1 + 2 * ax2 + 2 * ax3 + ax4) / 6;
      b.vy = vy + h * (ay1 + 2 * ay2 + 2 * ay3 + ay4) / 6;
    }

    // Advance by h. If the ball comes down through y0 inside the step, stop it there.
    // Returns the time used when it landed, or −1 when it is still flying.
    function advance(b, h, g, k, y0) {
      var px = b.x, py = b.y, pvx = b.vx, pvy = b.vy;
      rk4(b, h, g, k);
      if (!(b.y <= y0 && b.vy < 0)) return -1;
      var f = (py - y0) / (py - b.y);
      if (!(f >= 0 && f <= 1)) f = 1;
      b.x = px; b.y = py; b.vx = pvx; b.vy = pvy;
      var used = h * f;
      rk4(b, used, g, k);
      var d = (y0 - b.y) / b.vy;          // last small straight-line correction
      b.x += b.vx * d;
      b.y = y0;
      return used + d;
    }

    // A whole flight over level ground with n fixed steps per vacuum flight time. Fills and returns `out`.
    function flight(deg, v0, g, k, n) {
      var a = deg * DEG, h = 2 * v0 * Math.sin(a) / g / n, t = 0, peak = 0, u, i;
      q.x = 0; q.y = 0; q.vx = v0 * Math.cos(a); q.vy = v0 * Math.sin(a);
      out.range = 0; out.time = 0; out.peak = 0;
      if (!(h > 0)) return out;
      for (i = 0; i < 2 * n; i++) {
        u = advance(q, h, g, k, 0);
        if (q.y > peak) peak = q.y;
        if (u >= 0) { t += u; break; }
        t += h;
      }
      out.range = q.x; out.time = t; out.peak = peak;
      return out;
    }

    // Recompute everything that depends on the sliders, only when one of them moved.
    function refresh(p) {
      var same = p.angle === cache.a && p.speed === cache.v && p.g === cache.g && p.drag === cache.k;
      if (same && (cache.shown || !barrel)) return;
      var a = p.angle * DEG, vx = p.speed * Math.cos(a), vy = p.speed * Math.sin(a);
      if (!same) {
        cache.a = p.angle; cache.v = p.speed; cache.g = p.g; cache.k = p.drag;
        var f = flight(p.angle, p.speed, p.g, p.drag, 400);
        cache.range = f.range; cache.time = f.time; cache.peak = f.peak;
        cache.vr = p.speed * p.speed * Math.sin(2 * a) / p.g;
        cache.vt = 2 * vy / p.g;
        cache.shown = false;
      }
      if (!barrel) return;
      cache.shown = true;

      barrel.rotation.z = a - Math.PI / 2;
      angLabel.setText('θ = ' + fx(p.angle, 0) + '°');
      gLabel.setText('g = ' + fx(p.g) + ' m/s²');
      gArrow.setVec(o.set(2.0, 2.5, 2.6), v.set(0, -p.g * KG, 0));

      // Landing rings: amber where the ball will land, pale where it would land with no air.
      hit.position.x = PX + cache.range;
      hit.visible = hit.position.x <= 6.0;
      hitLabel.visible = hit.visible;
      hitLabel.position.x = hit.position.x;
      hitLabel.setText(fx(cache.range, 2) + ' m');
      vacHit.position.x = PX + cache.vr;
      vacHit.visible = p.drag > 0 && vacHit.position.x <= 6.0;
      peakMark.position.y = RB + cache.peak;
      peakMark.visible = peakMark.position.y <= 7.4;

      // Ghost: the no-air parabola, drawn while it stays over the island.
      ghost.clear();
      ghost.object.visible = p.drag > 0;
      if (p.drag > 0) {
        var te = Math.min(cache.vt, (EX - PX) / vx);
        var disc = vy * vy - 2 * p.g * (EY - PY);
        if (disc >= 0) te = Math.min(te, (vy - Math.sqrt(disc)) / p.g);
        for (var j = 0; j <= 60; j++) {
          var t = te * j / 60;
          ghost.push(o.set(PX + vx * t, PY + vy * t - 0.5 * p.g * t * t, -0.03));
        }
      }
    }

    function sweep(p) {
      if (p.speed === sw.v && p.g === sw.g && p.drag === sw.k) return;
      sw.v = p.speed; sw.g = p.g; sw.k = p.drag;
      var best = 45, max = 0, d, r;
      for (d = 0; d < SA; d++) {
        swA[d] = d;
        swV[d] = p.speed * p.speed * Math.sin(2 * d * DEG) / p.g;
        r = p.drag > 0 ? flight(d, p.speed, p.g, p.drag, 200).range : swV[d];
        swD[d] = r;
        if (r > max) { max = r; best = d; }
      }
      sw.best = best;
    }

    function hideParts() {
      vxArrow.visible = false; vyArrow.visible = false;
      vxLabel.visible = false; vyLabel.visible = false;
    }

    function reset() {
      shot = 0; next = 0; cur = -1;
      latch.last = 0;
      latch.air = null;
      latch.out = '';
      for (var i = 0; i < SLOTS; i++) {
        st[i].on = false;
        balls[i].visible = false;
        arrows[i].visible = false;
        trails[i].clear();
      }
      hideParts();
    }

    function fire(p) {
      var i = shot % SLOTS, a = p.angle * DEG, b = st[i];
      shot++;
      cur = i;
      b.on = true;
      b.x = PX; b.y = PY;
      b.vx = p.speed * Math.cos(a); b.vy = p.speed * Math.sin(a);
      b.t = 0; b.g0 = p.g; b.k0 = p.drag; b.same = true;
      trails[i].clear();
      trails[i].push(o.set(b.x, b.y, 0));
      balls[i].visible = true;
    }

    PW.addStation({
      n: 3,
      title: 'Gravity',
      tagline: 'Why things fall in curves',
      hook: 'Aim high or aim low: which shot lands farthest?',
      quest: [
        { ask: 'Land a shot past the 6 m mark.',
          done: function () { return latch.last > 6; },
          win: 'Too flat and it lands early. Too steep and it goes mostly up. Halfway between wins.' },
        { ask: 'Now slide Gravity all the way down, to the Moon’s. Watch the next shot.',
          done: function (p) { return !!p && p.g < 2 && latch.last > 12; },
          win: 'On the Moon the same throw goes six times as far. An astronaut hit golf balls there in 1971.' }
      ],
      bet: {
        options: ['Aim low and flat', 'Halfway up', 'Aim high and steep'],
        right: 1,
        miss: 'Many expect a steep or a flat shot to win. Steep goes mostly up, flat lands early; halfway between goes farthest.',
        after: 1
      },
      notYet: 'Throw fast enough and a ball would fall around the whole Earth and never land. This flat ground cannot show that.',
      notYetAt: 6,
      tasks: [
        // Anchor and scale. The anchor is the default shot (45°, 8 m/s, 9.8 m/s², no air: 6.53 m on the readout and on
        // the landing ring). Each set-up changes one part of R = v²·sin 2θ / g by a round factor: half the speed
        // (a quarter, 1.63 m), twice the gravity (a half, 3.27 m), three quarters of the speed (nine sixteenths, 3.67 m).
        // No angle set-up: the graph and its table show the range at every angle.
        { text: 'At 45° and 8 m/s, with gravity 9.8 m/s² and no air, a shot lands 6.53 m away. Change one thing, as below: how far now?',
          hint: 'With no air, range = v² · sin 2θ / g. Ask what the change does to each part.',
          guess: { unit: 'm', tol: 0.1,
                   from: { angle: 45, speed: 8, g: 9.8, drag: 0 },
                   value: function (p) { refresh(p); return cache.range; },
                   then: [
                     { angle: 45, speed: 4, g: 9.8, drag: 0 },
                     { angle: 45, speed: 8, g: 19.6, drag: 0 },
                     { angle: 45, speed: 6, g: 9.8, drag: 0 }
                   ],
                   how: 'Range goes as speed squared over gravity. Half the speed: a quarter of 6.53 m. Twice the gravity: half of it. Three quarters of the speed: nine sixteenths.',
                   wrong: [
                     // The range in step with the speed: v·(8 m/s) where the law has v².
                     { value: function (p) { if (p.speed === 8) return null; refresh(p); return cache.range * 8 / p.speed; },
                       say: 'That is the straight-line rule: the range in step with the speed. The range goes as the speed squared.' },
                     // Gravity counted twice, as the speed is: (9.8/g)² where the law has 9.8/g.
                     { value: function (p) { if (p.g === 9.8) return null; refresh(p); return cache.range * 9.8 / p.g; },
                       say: 'That squares gravity as it squares the speed. Gravity counts once: twice the gravity, half the range.' }
                   ] } },
        // Challenge. Best: every level-2 slider step at gravity 1.6 (66 angles × 61 speeds × 51 drags = 205 326 set-ups),
        // each flown as the on-screen ball is (60 frames a second, two advance() substeps, dropped past x = 6 m or
        // y = 7.6 m). Longest: 6.158 s at 78°, 9.9 m/s, drag 0.15. Higher gravity gives less (1.7 m/s²: 5.96 s).
        // Goal: the defaults give 1.15 s, the best with one slider moved is 2.02 s, with two 4.58 s.
        { text: 'Keep one ball in the air for more than 5 s. Its Peak height must stay under 7.46 m and its Range under 11.5 m, or it leaves the island.',
          score: { unit: 's', better: 'high', best: 6.16, goal: 5,
                   value: function () { return latch.air; },
                   none: function () {
                     // (A ball whose gravity or drag changed in flight never gets here: moving a slider starts the run again.)
                     return latch.out === 'high' ? 'That ball rose above 7.46 m and left the island: it does not count.'
                       : latch.out === 'far' ? 'That ball came down more than 11.5 m away, off the island: it does not count.' : null;
                   } } }
      ],
      // Explore has no Launch speed slider, so it cannot show the premise.
      why: {
        q: 'At 45° with no air and gravity 9.8 m/s², 8 m/s lands 6.53 m away and 4 m/s lands 1.63 m away: half the speed, a quarter of the range. Why a quarter?',
        options: [
          'The ball is in the air for half as long',
          'Half the air time, at half the sideways speed',
          'The cannon’s push runs out sooner in a slow ball'
        ],
        answer: 1,
        because: [
          'Only half the reason: half the time alone would give half the range. The ball also moves sideways at half the speed, and half of a half is a quarter.',
          'Yes. Gravity cancels half the upward speed in half the time, so the flight is half as long. The sideways speed is halved too: half of a half.',
          'It is not a push running out: nothing pushes the ball in flight, and its blue sideways arrow never shrinks. It is half the time at half the sideways speed.'
        ],
        explore: false
      },
      explore: {
        start: { angle: 20 },  // 45° is the answer to the hook: open with a flat shot instead
        text: 'The ball keeps its sideways speed. Gravity only pulls it down, a bit faster each moment. Together they draw a curve. A shot aimed halfway between flat and steep lands farthest. With weaker gravity the same throw flies much farther.'
      },
      level: 'First-year university',
      law: 'y = v·t·sin θ − ½·g·t²',
      text: 'The ball keeps its sideways speed. Gravity only pulls it down, a bit faster each moment. Together they draw a parabola. Try 45° for the longest shot. Then add air drag: the ball falls short of the faint no-air path, and the best angle drops.',
      controls: [
        { key: 'angle', label: 'Launch angle', lvl: 1, min: 15, max: 80, step: 1, value: 45, unit: '°' },
        { key: 'speed', label: 'Launch speed', lvl: 2, min: 4, max: 10, step: 0.1, value: 8, unit: 'm/s' },
        { key: 'g', label: 'Gravity', lvl: 1, min: 1.6, max: 25, hardMin: 0.3, step: 0.1, value: 9.8, unit: 'm/s²' },
        { key: 'drag', label: 'Air drag k', plain: 'Air resistance', lvl: 2, min: 0, max: 0.5, step: 0.01, value: 0, unit: '1/m' }
      ],
      // Hands on the scene. The grip sits out on the line of aim, AIM m from the pivot (at the muzzle, 1.1 m out,
      // its arc is a third of a ring wide on a phone), with a thin line back to the pivot; each shot reads the
      // angle as it leaves.
      handles: [
        { key: 'angle', stem: [PX, PY, 0], at: function (a) { return [PX + AIM * Math.cos(a * DEG), PY + AIM * Math.sin(a * DEG), 0]; } }
      ],
      tilt: { key: 'angle', from: 'edge', hint: 'The long edge of the phone is the barrel: raise one end to aim.' },
      build: function (g) {
        o = V(); v = V();
        var metal = PW.mat(C.steel, { rough: 0.45, metal: 0.5 });
        var dark = PW.mat(C.slate, { rough: 0.7 });
        var base = box(0.9, 0.3, 0.8, dark);
        base.position.set(PX, 0.15, 0);
        g.add(base);
        // Voyage: the shot in the air is what travels on, or the gun carriage when no shot is out.
        this.anchors = function () {
          for (var k = 0; k < balls.length; k++) if (balls[k] && balls[k].visible) return { shot: balls[k], barrel: barrel, peak: peakMark };
          return { shot: base, barrel: barrel, peak: peakMark };
        };
        var wheels = cyl(0.3, 1.0, dark, 18);
        wheels.rotation.x = Math.PI / 2;
        wheels.position.set(PX - 0.1, 0.3, 0);
        g.add(wheels);
        var bg = new THREE.CylinderGeometry(0.17, 0.21, 1.1, 18);
        bg.translate(0, 0.55, 0);
        barrel = new THREE.Mesh(bg, metal);
        barrel.position.set(PX, PY, 0);
        g.add(barrel);
        angLabel = PW.label('θ = 45°', { h: 0.3 });
        angLabel.position.set(PX + 0.3, 0.5, 1.3);
        g.add(angLabel);

        // Ground ruler: a tick every half metre from the cannon, labels every 2 m.
        var tickMat = PW.mat(C.paper, { opacity: 0.55 });
        g.add(ticks(23, tickMat, function (i, d) {
          d.position.set(PX + i * 0.5, 0.011, 0);
          d.scale.set(0.04, 0.02, i % 10 === 0 ? 1.1 : i % 2 === 0 ? 0.6 : 0.3);
        }));
        [2, 4, 6, 8, 10].forEach(function (d) {
          var tl = PW.label(d + ' m', { h: 0.26, color: TEXT });
          tl.position.set(PX + d, 0.3, 0.95);
          g.add(tl);
        });
        // Height pole at the far end: a tick every half metre, labels every 2 m.
        var pole = cyl(0.035, 7.4, PW.mat(C.steel, { rough: 0.7 }), 8);
        pole.position.set(5.75, 3.7, -0.6);
        g.add(pole);
        g.add(ticks(14, tickMat, function (i, d) {
          d.position.set(5.75, RB + (i + 1) * 0.5, -0.6);
          d.scale.set(i % 2 === 1 ? 0.5 : 0.28, 0.03, 0.03);
        }));
        [2, 4, 6].forEach(function (d) {
          var tl = PW.label(d + ' m', { h: 0.24, color: TEXT });
          tl.position.set(5.15, RB + d, -0.6);
          g.add(tl);
        });
        peakMark = box(0.7, 0.05, 0.08, PW.mat(C.coral, { emissive: 0.5 }));
        peakMark.position.set(5.75, 1, -0.6);
        g.add(peakMark);

        var ringGeo = new THREE.RingGeometry(0.2, 0.3, 28);
        ringGeo.rotateX(-Math.PI / 2);
        hit = new THREE.Mesh(ringGeo, PW.mat(C.amber, { emissive: 0.6 }));
        hit.position.set(0, 0.02, 0);
        vacHit = new THREE.Mesh(ringGeo, PW.mat(C.paper, { emissive: 0.3, opacity: 0.5 }));
        vacHit.position.set(0, 0.018, 0);
        g.add(hit);
        g.add(vacHit);
        hitLabel = PW.label('6.53 m', { h: 0.26, color: '#ffb547' });
        hitLabel.position.set(0, 0.3, -0.9);
        g.add(hitLabel);

        ghost = PW.trail(C.paper, 64);
        ghost.object.material.opacity = 0.35;
        g.add(ghost.object);

        var ballGeo = new THREE.SphereGeometry(RB, 20, 14);
        var ballMat = PW.mat(C.amber, { emissive: 0.35 });
        for (var i = 0; i < SLOTS; i++) {
          var tr = PW.trail(C.amber, 900);   // one point per frame: covers a 7 s flight at 120 Hz
          g.add(tr.object);
          trails.push(tr);
          var b = new THREE.Mesh(ballGeo, ballMat);
          b.visible = false;
          g.add(b);
          balls.push(b);
          var ar = PW.arrow(C.mint);
          g.add(ar);
          arrows.push(ar);
          st.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, g0: 0, k0: 0, same: true });
        }
        // Velocity components of the newest ball.
        vxArrow = PW.arrow(C.sky);
        vyArrow = PW.arrow(C.coral);
        vxLabel = PW.label('vx', { h: 0.24, color: '#58c4f6' });
        vyLabel = PW.label('vy', { h: 0.24, color: '#ff6b5e' });
        [vxArrow, vyArrow, vxLabel, vyLabel].forEach(function (x) { x.visible = false; g.add(x); });

        gLabel = PW.label('g = 9.8 m/s²', { h: 0.32, color: PW.css(C.violet) });
        gLabel.position.set(0, 0.45, 2.6);
        g.add(gLabel);
        gArrow = PW.arrow(C.violet);   // gravity is violet on every island
        g.add(gArrow);

        // Still frame: the ideal 45° arc at 8 m/s.
        refresh({ angle: 45, speed: 8, g: 9.8, drag: 0 });
        for (var j = 0; j <= 40; j++) {
          var t = j / 40 * 1.1545;
          trails[0].push(o.set(PX + 5.657 * t, PY + 5.657 * t - 0.5 * 9.8 * t * t, 0));
        }
      },
      reset: reset,
      update: function (dt, p, t) {
        refresh(p);
        if (t >= next) {
          fire(p);
          next = Math.max(next + 2.5, t);
        }
        var h = dt / 2, i, j, b, landed, u;
        for (i = 0; i < SLOTS; i++) {
          b = st[i];
          if (!b.on) continue;
          landed = false;
          if (p.g !== b.g0 || p.drag !== b.k0) b.same = false;
          for (j = 0; j < 2 && !landed; j++) {
            u = advance(b, h, p.g, p.drag, RB);
            landed = u >= 0;
            b.t += landed ? u : h;
          }
          trails[i].push(o.set(b.x, b.y, 0));
          balls[i].position.set(b.x, b.y, 0);
          if (landed || b.x > EX || b.y > EY) {
            // A landed ball rests where it fell until its slot fires again.
            b.on = false;
            latch.last = landed ? b.x - PX : cache.range;
            latch.air = landed && b.same && b.x <= EX ? b.t : null;
            latch.out = latch.air !== null ? '' : !b.same ? 'changed' : !landed && b.y > EY ? 'high' : 'far';
            balls[i].visible = landed;
            arrows[i].visible = false;
            if (i === cur) hideParts();
            continue;
          }
          arrows[i].setVec(o, v.set(b.vx * KV, b.vy * KV, 0));
          if (i === cur) {
            vxArrow.setVec(o, v.set(b.vx * KV, 0, 0));
            vxLabel.visible = vxArrow.visible;
            vxLabel.position.set(b.x + b.vx * KV * 0.5, b.y - 0.28, 0);
            vyArrow.setVec(o, v.set(0, b.vy * KV, 0));
            vyLabel.visible = vyArrow.visible;
            vyLabel.position.set(b.x - 0.38, b.y + b.vy * KV * 0.5, 0);
          }
        }
      },
      readoutCore: 2,
      readout: function (p) {
        refresh(p);
        return [
          ['Range', fx(cache.range, 2) + ' m'],
          ['Peak height', fx(cache.peak, 2) + ' m'],
          ['Flight time', fx(cache.time, 2) + ' s'],
          ['No-air range v²·sin 2θ / g', fx(cache.vr, 2) + ' m'],
          ['No-air time 2·v·sin θ / g', fx(cache.vt, 2) + ' s']
        ];
      },
      data: function (p) {
        sweep(p);
        return {
          title: 'Range against launch angle at ' + fx(p.speed) + ' m/s, g = ' + fx(p.g) + ' m/s², k = ' + fx(p.drag, 2) + ' /m',
          cols: ['launch angle (°)', 'range with no air (m)', 'range with this drag (m)'],
          rows: table(3, SA, function (i, r) { r[0] = swA[i]; r[1] = rd(swV[i]); r[2] = rd(swD[i]); })
        };
      },
      panel: {
        title: 'Range against launch angle',
        draw: function (ctx, w, h, p) {
          refresh(p);
          sweep(p);
          var air = p.drag > 0;
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: 90, ymin: 0, ymax: nice(p.speed * p.speed / p.g),
            xLabel: 'launch angle (°)', yLabel: 'range (m)', xTicks: 6, yTicks: 4
          });
          var amber = PW.css(C.amber), pale = rgba(C.paper, 0.55);
          if (air) {
            dashed(ctx, ax, swA, swV, pale, 1.25);
            PW.plotLine(ctx, ax, swA, swD, amber, 2);
          } else {
            PW.plotLine(ctx, ax, swA, swV, amber, 2);
          }
          // Guide at the best angle, marker at the angle in use.
          ctx.save();
          ctx.strokeStyle = rgba(C.mint, 0.6);
          ctx.lineWidth = 1;
          if (ctx.setLineDash) ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(ax.X(sw.best), ax.Y(0));
          ctx.lineTo(ax.X(sw.best), ax.Y(swD[sw.best]));
          ctx.stroke();
          ctx.restore();
          dotX[0] = p.angle; dotY[0] = cache.range;
          PW.plotDots(ctx, ax, dotX, dotY, PW.css(C.coral), 4);
          legend(ctx, ax, air ? [
            [amber, 'with drag: best near ' + sw.best + '°'],
            [pale, 'no air: v²·sin 2θ / g, best at 45°', [5, 4]],
            [PW.css(C.coral), 'this shot: ' + fx(cache.range, 2) + ' m', 'dot']
          ] : [
            [amber, 'no air: v²·sin 2θ / g, best at 45°'],
            [PW.css(C.coral), 'this shot: ' + fx(cache.range, 2) + ' m', 'dot']
          ]);
        }
      },
      deep: {
        hood: {
          model: String.raw`A point ball with \(\dot{\mathbf v} = -g\,\hat{\mathbf y} - k\,|\mathbf v|\,\mathbf v\): uniform gravity plus drag that grows with the square of the speed. \(k\) is in 1/m and stands for \(\rho C_d A/2m\). The ball leaves the muzzle 0.14 m above the ground (its own radius) and lands at the same height, so the level-ground formulas apply. A new ball is fired every 2.5 s; four can be in flight.`,
          method: String.raw`Classical fourth-order Runge–Kutta, two substeps per frame. In the step that crosses the ground the ball is put back, advanced by the fraction of the step that linear interpolation in height gives, and moved the last millimetres along a straight line. A ball is dropped from the simulation once it passes \(x = 6\) m or \(y = 7.6\) m. No random numbers.`,
          observables: String.raw`Range, flight time and peak height do not come from the balls on screen. They come from a separate flight over level ground with the present sliders: 400 fixed RK4 steps per no-air flight time \(2v\sin\theta/g\). The graph repeats that flight for 91 angles, 0° to 90°, with 200 steps each; the "best" angle is the best whole degree. The no-air rows and the faint ghost path are the closed formulas.`,
          units: String.raw`SI and real time. Velocity arrows are 0.15 m per m/s. For scale, \(\rho C_d A/2m\) with \(C_d \approx 0.5\) gives \(k \approx 0.02\) /m for a tennis ball and about 0.14 /m for a table-tennis ball, so the top of the slider, 0.5 /m, is a very light ball.`,
          limits: String.raw`No spin, so no curve balls. No wind. The drag coefficient and the air density are constant, gravity is uniform and the ground is flat. Shots that leave the island are not followed, although the readout still gives their full range. At 1.6 m/s² the 40 m range is true Moon physics only with the drag left at zero: the Moon has no air.`,
          open: String.raw`Free fall is where gravity is tested hardest. Do all materials fall alike? The MICROSCOPE satellite found titanium and platinum to agree to about one part in \(10^{15}\) (2022). Does antimatter fall down? ALPHA-g saw antihydrogen fall downward in 2023, with the rate still only roughly measured. A failure of either would break general relativity.`,
          primary: [
            String.raw`Galileo Galilei, Discorsi e dimostrazioni matematiche intorno a due nuove scienze (Leiden, 1638), Fourth Day: the parabola of a projectile`,
            String.raw`Isaac Newton, Philosophiæ Naturalis Principia Mathematica (London, 1687), Book II: motion in a resisting medium`,
            String.raw`P. Touboul et al., MICROSCOPE mission: final results of the test of the equivalence principle, Physical Review Letters 129, 121102 (2022)`,
            String.raw`E. K. Anderson et al. (ALPHA collaboration), Observation of the effect of gravity on the motion of antimatter, Nature 621, 716–722 (2023)`
          ]
        },
        eqs: [
          { tex: String.raw`x(t) = v_0\cos\theta\; t, \qquad y(t) = v_0\sin\theta\; t - \tfrac{1}{2}\,g\,t^2`,
            note: 'Sideways the ball moves steadily and vertically it is in free fall. The two motions do not disturb each other.' },
          { tex: String.raw`T = \frac{2 v_0 \sin\theta}{g}, \qquad H = \frac{v_0^2 \sin^2\theta}{2g}`,
            note: 'Flight time and peak height over level ground with no air.' },
          { tex: String.raw`R = \frac{v_0^2 \sin 2\theta}{g}`,
            note: 'Range over level ground with no air. It is longest at 45°.' },
          { tex: String.raw`\frac{d\vec v}{dt} = -\,g\,\hat{y} \;-\; k\,|\vec v|\,\vec v`,
            note: 'With air, a drag force that grows as the speed squared points against the velocity; k is the drag slider, in 1/m.' },
          { tex: String.raw`v_t = \sqrt{g / k}`,
            note: 'Terminal speed: the falling speed at which drag balances weight.' },
          { tex: String.raw`v_{\text{esc}} = \sqrt{\frac{2GM}{r}}`,
            note: 'Escape speed: throw harder than this and the ball never comes back.' }
        ],
        derive: [
          String.raw`The only force is gravity, straight down. So \(\ddot x = 0\) and \(\ddot y = -g\): two separate one-dimensional problems.`,
          String.raw`Integrate each twice, starting at speed \(v_0\) and angle \(\theta\): \(x = v_0\cos\theta\,t\) and \(y = v_0\sin\theta\,t - \tfrac12 g t^2\). Remove \(t\) to get the path \(y = x\tan\theta - \dfrac{g\,x^2}{2 v_0^2\cos^2\theta}\), a parabola.`,
          String.raw`The ball lands when \(y = 0\) again: \(T = 2 v_0 \sin\theta / g\). It peaks at half that time, at \(H = v_0^2\sin^2\theta / 2g\).`,
          String.raw`Range: \(R = v_0\cos\theta \cdot T = 2 v_0^2 \sin\theta\cos\theta / g = v_0^2 \sin 2\theta / g\). Then \(dR/d\theta \propto \cos 2\theta = 0\) at \(\theta = 45^\circ\). Angles \(\theta\) and \(90^\circ - \theta\) give the same range.`,
          String.raw`Add air: \(\dot{\vec v} = -g\hat y - k|\vec v|\vec v\) with \(k = \rho\, C_d A / 2m\), roughly \(0.006\ \text{m}^{-1}\) for a baseball and \(0.1\ \text{m}^{-1}\) for a table-tennis ball. The factor \(|\vec v|\) ties \(x\) and \(y\) together and there is no closed formula. The station steps the equations with fourth-order Runge–Kutta, and the readout uses the same stepper.`,
          String.raw`Drag removes speed all through the flight. A high lob stays up longer and loses more. A flatter shot covers its ground while it is still fast. So the best angle drops below 45°, and the ball comes down more steeply than it went up.`,
          String.raw`The parabola assumes \(g\) is the same everywhere, which is fine for a short throw. Far from the ground \(g = GM/r^2\) fades, and energy \(\tfrac12 v^2 - GM/r\) is what stays constant. Throw harder and the parabola opens into an ellipse around the planet. The ball escapes when it can reach \(r \to \infty\) with speed to spare: \(\tfrac12 v^2 \ge GM/r\), so \(v_{\text{esc}} = \sqrt{2GM/r}\).`
        ],
        tryIt: [
          'Drag 0, speed 8 m/s, gravity 9.8. Compare 30° with 60°. Expected: both land at the same ring, 5.66 m out, because sin 60° = sin 120°. At 45° the range is the longest, 6.53 m.',
          'Speed 8 m/s, gravity 9.8, drag 0.30. Sweep the angle and watch the graph. Expected: the peak of the amber curve sits near 39°, not 45°, and the best range falls from 6.5 m to about 2.9 m.',
          'Drag 0, 45°, speed 8 m/s. Turn Gravity down to 1.6 m/s², the Moon’s value. Expected: the range grows by 9.8/1.6 ≈ 6 times, to 40 m, and the ball leaves the island.',
          'Turn the drag up and compare the amber path with the faint ghost parabola. Expected: the real path falls short, its highest point sits past the halfway mark of its range, and it comes down more steeply than it went up.'
        ],
        facts: [
          'Surface gravity is 9.81 m/s² on Earth, 1.62 m/s² on the Moon and 24.8 m/s² at the cloud tops of Jupiter. The gravity slider spans that range.',
          'Escape speed is 11.2 km/s from the surface of the Earth and 2.4 km/s from the surface of the Moon.',
          'Galileo showed in Two New Sciences, 1638, that a projectile follows a parabola.',
          'In February 1971 Alan Shepard hit golf balls on the Moon during Apollo 14: one sixth of Earth’s gravity and no air drag at all.'
        ],
        refs: [
          'Taylor, Classical Mechanics',
          'Kleppner and Kolenkow, An Introduction to Mechanics',
          'Halliday, Resnick and Walker, Fundamentals of Physics'
        ]
      }
    });
  })();

  // ------------------------------------------------------------ 4. Energy
  (function () {
    var PIVX = -1, PIVY = 6.3;
    var BAR = 4;              // bar height for the starting total energy, m
    var BZ = -1.8;            // the energy bars stand behind the swing plane
    var M = 1;                // bob mass, kg
    var PN = 720;             // phase-portrait trace length, frames
    var SN = 61, CN = 82;     // points on the separatrix and on the starting-energy loop
    var arm, rod, bob, velArrow, barK, barP, barH, totalLine, relLine, relLabel, angLabel, perLabel;
    var o, v;
    var px = new Float32Array(PN), py = new Float32Array(PN), pn = 0;
    var sepX = new Float32Array(SN), sepU = new Float32Array(SN), sepD = new Float32Array(SN);
    var conX = new Float32Array(CN), conY = new Float32Array(CN);
    var dotX = new Float32Array(1), dotY = new Float32Array(1);
    // vbot: speed at the latest pass through the bottom, m/s (0 until the first pass). The quest reads it.
    var s = { th: 0, w: 0, L: 3.5, a0: 45, e0: 1, ke: 0, pe: 0, clock: 0, cross: -1, T: 0, tag: 1, vbot: 0 };
    var side = -1;            // the side the bob is let go from: left, unless a hand has taken it to the right
    var heard = -1;           // for the sound: the pass through the bottom that has already ticked (a value of s.cross)

    // For the prediction's wrong models: the speed at the bottom with no drag, m/s, from the energy the bars are
    // scaled by (the height energy at release, all of it moving energy at the bottom). The prediction itself is judged
    // by the run, s.vbot at the first pass: 3.3900 m/s against 3.3902 here for 45° on the 2 m rod.
    function bottomSpeed(p) {
      return p.drag === 0 ? Math.sqrt(2 * G * p.length * (1 - Math.cos(p.angle * DEG))) : null;
    }

    // Arithmetic–geometric mean: the exact period is 2π√(L/g) / agm(1, cos(θ₀/2)).
    function agm(a, b) {
      for (var i = 0; i < 12; i++) { var t = 0.5 * (a + b); b = Math.sqrt(a * b); a = t; }
      return a;
    }

    function place() {
      arm.rotation.z = s.th;
      rod.scale.y = s.L;
      rod.position.y = -s.L / 2;
      bob.position.y = -s.L;
      var sp = s.L * s.w;       // signed tangential speed, m/s
      var h = s.L * (1 - Math.cos(s.th));
      s.ke = 0.5 * M * sp * sp;
      s.pe = M * G * h;
      barK.scale.y = Math.max(0.001, s.ke / s.e0 * BAR);
      barP.scale.y = Math.max(0.001, s.pe / s.e0 * BAR);
      barH.scale.y = Math.max(0.001, Math.min(1, (s.e0 - s.ke - s.pe) / s.e0) * BAR);
      totalLine.position.y = Math.min(BAR * 1.05, (s.ke + s.pe) / s.e0 * BAR);
      o.set(PIVX + s.L * Math.sin(s.th), PIVY - s.L * Math.cos(s.th), 0);
      velArrow.setVec(o, v.set(Math.cos(s.th) * sp * 0.2, Math.sin(s.th) * sp * 0.2, 0));
    }

    function tags() {
      angLabel.setText('θ = ' + sg(s.th / DEG, 0) + '°');
      perLabel.setText(s.T > 0 ? 'T = ' + fx(s.T, 2) + ' s' : 'T = …');
    }

    function reset(p) {
      if (p) { s.L = p.length; s.a0 = p.angle; }
      s.th = side * s.a0 * DEG;
      s.w = 0;
      s.e0 = Math.max(1e-6, M * G * s.L * (1 - Math.cos(s.th)));
      s.clock = 0; s.cross = -1; s.T = 0; s.tag = 1; s.vbot = 0;
      pn = 0;
      // Dashed-line stand-in: the height the bob starts from, and comes back to when nothing is lost.
      var half = Math.min(s.L * Math.sin(s.a0 * DEG) + 0.3, 5);
      relLine.scale.x = 2 * half;
      relLine.position.y = PIVY - s.L * Math.cos(s.a0 * DEG);
      relLabel.position.set(PIVX + half - 0.9, relLine.position.y + 0.22, 0.3);
      place();
      tags();
    }

    // One RK4 step of θ'' = −(g/L)·sin θ − c·θ'.
    function swing(h, c) {
      var w2 = G / s.L, th = s.th, w = s.w;
      var k1w = -w2 * Math.sin(th) - c * w;
      var w2a = w + 0.5 * h * k1w, k2w = -w2 * Math.sin(th + 0.5 * h * w) - c * w2a;
      var w3a = w + 0.5 * h * k2w, k3w = -w2 * Math.sin(th + 0.5 * h * w2a) - c * w3a;
      var w4a = w + h * k3w, k4w = -w2 * Math.sin(th + h * w3a) - c * w4a;
      s.th = th + h * (w + 2 * w2a + 2 * w3a + w4a) / 6;
      s.w = w + h * (k1w + 2 * k2w + 2 * k3w + k4w) / 6;
    }

    PW.addStation({
      n: 4,
      title: 'Energy',
      tagline: 'Height turns into speed',
      hook: 'Where does a swing’s speed come from, and where does it go?',
      quest: [
        { ask: 'Make the swing pass the bottom faster than 6 m/s.',
          done: function () { return s.vbot > 6; },
          win: 'The higher the start, the faster the swing at the bottom. Height turns into speed.' },
        { ask: 'Now go the other way: pass the bottom slower than 3 m/s.',
          done: function () { return s.vbot > 0 && s.vbot < 3; },
          win: 'A low start has little height to spend, so little speed. Going up, the speed turns back into height.' }
      ],
      bet: {
        options: ['From height, back to height', 'From a push; it fades'],
        right: 0,
        miss: 'Many think a swing runs on a push that wears off. Here nobody pushes: falling gives speed, climbing turns it back into height.'
      },
      notYet: 'A swing never climbs higher than where it started. A tiny particle can sometimes slip through a hill it cannot climb.',
      notYetAt: 23,
      // Rows that are results: the measured period (once two passes through the bottom have timed it) and the two
      // formula rows. Rows 0 and 1 are the height, speed and energies of one moment of the swing.
      sweep: { rows: [2, 3, 4] },
      // Sound: one tick each time the bob passes the bottom, louder for a faster pass. Successive ticks are half a
      // period apart; with drag they grow quieter.
      sound: function (p, out) {
        if (s.cross === heard) return;
        heard = s.cross;
        if (s.cross >= 0) out.tick(660, Math.min(1, 0.2 + s.vbot / 12));
      },
      soundNote: 'A tick sounds each time the bob passes the bottom, two to a full swing. A quieter tick is a slower pass.',
      tasks: [
        // Anchor and scale. ½·v² = g·L·(1 − cos θ): at one angle the drop goes as the rod, the speed as its square
        // root. Anchor: 45° on the 2 m rod, 3.39 m/s. Then twice the rod (√2: 4.79 m/s) and 2.25 times the rod
        // (1.5 times: 5.09 m/s). The new speed is on no row at lock-in; the run gives it a quarter swing later.
        { text: 'Released from 45° on a 2 m rod with no air drag, the bob passes the bottom at 3.39 m/s. Change one thing, as below: how fast now?',
          hint: 'The drop in height pays for the speed. Ask what the change does to the drop, then how moving energy depends on speed.',
          guess: { unit: 'm/s', tol: 0.1,
                   from: { length: 2, angle: 45, drag: 0 },
                   // Judged by the run: the speed of this swing at its first pass through the bottom (null until then).
                   value: function (p) { return p.drag === 0 && s.L === p.length && s.a0 === p.angle && s.vbot > 0 ? s.vbot : null; },
                   then: [{ length: 4, angle: 45, drag: 0 }, { length: 4.5, angle: 45, drag: 0 }],
                   how: 'Height energy m·g·h turns into moving energy ½·m·v². Twice the rod at the same angle is twice the drop, twice the energy, and √2 ≈ 1.41 times the speed.',
                   wrong: [
                     // Speed in step with the rod: L/(2 m) where the law has its square root.
                     { value: function (p) { var u = bottomSpeed(p); return p.length === 2 || u === null ? null : u * Math.sqrt(p.length / 2); },
                       say: 'That scales the speed with the drop. The energy is in step with the drop, but moving energy goes as the speed squared.' },
                     // The anchor's speed again.
                     { value: function (p) { var u = bottomSpeed(p); return p.length === 2 || u === null ? null : u / Math.sqrt(p.length / 2); },
                       say: 'That is the speed on the 2 m rod again. The same angle on a longer rod is a bigger drop, so there is more height to spend.' }
                   ] } },
        // Boundary: where the small-angle formula stops being good to 5 %. The exact ratio T/T₀ = 1/agm(1, cos(θ₀/2))
        // is 1.04978 at 50° and 1.05189 at 51°, whatever the length. Judged on the measured period of this swing;
        // "smallest" means one degree less would not do.
        { text: 'Keep Air drag at 0. Find the smallest Release angle at which the Measured period is at least 5 % longer than the Small-angle row says.',
          hint: 'Compare the Measured period row with the Small-angle row at two angles. Then try another Length: does the gap move?',
          done: function (p) {
            if (p.drag !== 0 || !(s.T > 0)) return false;
            return s.T >= 1.05 * 2 * Math.PI * Math.sqrt(s.L / G) && 1 / agm(1, Math.cos((s.a0 - 1) * DEG / 2)) < 1.05;
          },
          // A swing that drag has already shortened is no longer the swing the Release angle names. Two more runs
          // that cannot win say so: one just short of 5 % (at 50° on the 2.2 m rod the rows, rounded to a millisecond,
          // give 3.124 / 2.975 = 1.0501 where the swing is 4.98 % longer), and one past 5 % that is not the smallest.
          none: function (p) {
            if (p.drag !== 0) return 'Air drag is on: this swing does not count. Set Air drag to 0.';
            if (s.ke + s.pe < 0.999 * s.e0) return 'Air drag has already shortened this swing. Move Release angle to start a fresh one.';
            if (!(s.T > 0)) return null;
            var r = s.T / (2 * Math.PI * Math.sqrt(s.L / G));
            return r >= 1.045 && r < 1.05 ? 'Just short: this swing’s period is ' + fx(100 * (r - 1), 2) + ' % longer than the small-angle value.'
              : r >= 1.05 && 1 / agm(1, Math.cos((s.a0 - 1) * DEG / 2)) >= 1.05 ? 'Past 5 % here, but a smaller Release angle is past it too.' : null;
          },
          at: { angle: 51, drag: 0 },
          say: 'Up to here the small-angle formula is within 5 %, on a rod of any length. Wider swings take longer still: 13.7 % longer at 80°.' }
      ],
      why: {
        q: 'From 45° with no drag, a 2 m rod gives 3.39 m/s at the bottom and a 4 m rod 4.79 m/s. Twice the drop, but only 1.41 times the speed. Why not twice?',
        options: [
          'Twice the drop stores twice the energy, no more',
          'Moving energy goes as the speed squared',
          'A longer rod swings more slowly, which holds the bob back'
        ],
        answer: 1,
        because: [
          'True, and only half the reason: why is twice the energy not twice the speed? Because moving energy goes as the speed squared.',
          'Yes. Twice the height energy becomes twice the moving energy, ½·m·v². Doubling v² multiplies v by √2 ≈ 1.41.',
          'A longer rod does take longer per swing, but that is no brake: with no drag all the height energy still turns into motion.'
        ]
      },
      level: 'First-year university',
      law: '½·m·v² + m·g·h = constant',
      text: 'At the top of the swing the bob is high and slow. At the bottom it is low and fast. Height energy and moving energy trade places, and the total stays the same until air drag turns some into heat. Big swings take a little longer than small ones.',
      explore: { text: 'At the top of the swing the bob is high and slow. At the bottom it is low and fast. Height energy and moving energy trade places, and the total stays the same. A higher start gives a faster pass through the bottom.' },
      controls: [
        { key: 'length', label: 'Length', lvl: 1, min: 2, max: 5, hardMin: 0.5, step: 0.1, value: 3.5, unit: 'm' },
        { key: 'angle', label: 'Release angle', lvl: 1, min: 10, max: 80, hardMin: 1, hardMax: 179, step: 1, value: 45, unit: '°' },
        { key: 'drag', label: 'Air drag', plain: 'Air resistance', lvl: 2, min: 0, max: 0.3, hardMax: 5, step: 0.01, value: 0, unit: '1/s' }
      ],
      build: function (g) {
        o = V(); v = V();
        var frameMat = PW.mat(C.steel, { rough: 0.7 });
        [-1.3, 1.3].forEach(function (z) {
          var post = cyl(0.09, PIVY, frameMat, 10);
          post.position.set(PIVX, PIVY / 2, z);
          g.add(post);
        });
        var beam = cyl(0.08, 2.8, frameMat, 10);
        beam.rotation.x = Math.PI / 2;
        beam.position.set(PIVX, PIVY, 0);
        g.add(beam);

        var tickMat = PW.mat(C.paper, { opacity: 0.7 });
        // Protractor under the pivot: a tick every 10°, longer every 30°.
        g.add(ticks(19, tickMat, function (i, d) {
          var a = (i - 9) * 10 * DEG, len = (i - 9) % 3 === 0 ? 0.3 : 0.16, r = 1.2 + len / 2;
          d.position.set(PIVX + r * Math.sin(a), PIVY - r * Math.cos(a), -0.12);
          d.rotation.z = a;
          d.scale.set(0.03, len, 0.03);
        }));
        [0, 30, 60, 90].forEach(function (deg) {
          var tl = PW.label(deg + '°', { h: 0.22, color: TEXT });
          tl.position.set(PIVX - 1.75 * Math.sin(deg * DEG), PIVY - 1.75 * Math.cos(deg * DEG), -0.12);
          g.add(tl);
        });
        // Height scale on the back post: a tick every half metre.
        g.add(ticks(12, tickMat, function (i, d) {
          d.position.set(PIVX, (i + 1) * 0.5, -1.3);
          d.scale.set(i % 2 === 1 ? 0.6 : 0.36, 0.03, 0.06);
        }));
        [2, 4, 6].forEach(function (d) {
          var tl = PW.label(d + ' m', { h: 0.22, color: TEXT });
          tl.position.set(PIVX + 0.75, d, -1.3);
          g.add(tl);
        });
        relLine = box(1, 0.025, 0.025, PW.mat(C.paper, { emissive: 0.5, opacity: 0.6 }));
        relLine.position.set(PIVX, 5, -0.3);
        g.add(relLine);
        relLabel = PW.label('release height', { h: 0.2, color: TEXT });
        g.add(relLabel);

        arm = new THREE.Group();
        arm.position.set(PIVX, PIVY, 0);
        rod = cyl(0.03, 1, PW.mat(C.paper, { rough: 0.5 }), 8);
        bob = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), PW.mat(C.coral, { emissive: 0.2, rough: 0.4 }));
        arm.add(rod);
        arm.add(bob);
        g.add(arm);

        velArrow = PW.arrow(C.mint);
        g.add(velArrow);
        angLabel = PW.label('θ = 0°', { h: 0.3 });
        angLabel.position.set(PIVX, PIVY + 0.5, 0);
        g.add(angLabel);
        perLabel = PW.label('T = …', { h: 0.3, color: '#6ee7b7' });
        perLabel.position.set(PIVX, PIVY + 0.95, 0);
        g.add(perLabel);

        // Energy bars: moving, height, and the heat that drag has taken.
        var bg = new THREE.BoxGeometry(0.55, 1, 0.55);
        bg.translate(0, 0.5, 0);
        barK = new THREE.Mesh(bg, PW.mat(C.amber, { emissive: 0.35 }));
        barK.position.set(3.9, 0, BZ);
        barP = new THREE.Mesh(bg, PW.mat(C.sky, { emissive: 0.35 }));
        barP.position.set(4.6, 0, BZ);
        barH = new THREE.Mesh(bg, PW.mat(C.coral, { emissive: 0.35 }));
        barH.position.set(5.3, 0, BZ);
        g.add(barK);
        g.add(barP);
        g.add(barH);
        totalLine = box(2.1, 0.04, 0.65, PW.mat(C.paper, { emissive: 0.6 }));
        totalLine.position.set(4.6, BAR, BZ);
        g.add(totalLine);

        var lk = PW.label('moving', { h: 0.26, color: '#ffb547' });
        lk.position.set(3.7, BAR + 0.8, BZ);
        var lp = PW.label('height', { h: 0.26, color: '#58c4f6' });
        lp.position.set(4.6, BAR + 0.45, BZ);
        var lh = PW.label('heat', { h: 0.26, color: '#ff6b5e' });
        lh.position.set(5.4, BAR + 0.8, BZ);
        var lt = PW.label('moving + height', { h: 0.2, color: TEXT });
        lt.position.set(4.6, BAR + 1.2, BZ);
        [lk, lp, lh, lt].forEach(function (x) { g.add(x); });

        // Still frame: part-way down the first swing.
        reset(null);
        s.th = -0.45;
        s.w = Math.sqrt(2 * (s.e0 - M * G * s.L * (1 - Math.cos(s.th))) / M) / s.L;
        place();
        tags();
        this.anchors = { bob: bob, heightBar: barP, beam: beam };   // voyage: what travels on
        // Hands on the scene: the bob. The ring rides it as it swings; in the hand the bob waits under the finger,
        // on either side of the pivot, and letting go is the release.
        this.handles = [
          { key: 'angle', hold: true, ride: bob,
            at: function (a, p) { return [PIVX - p.length * Math.sin(a * DEG), PIVY - p.length * Math.cos(a * DEG), 0]; },
            twin: function (a, p) { return [PIVX + p.length * Math.sin(a * DEG), PIVY - p.length * Math.cos(a * DEG), 0]; },
            pick: function (k) { side = k ? 1 : -1; } }
        ];
      },
      reset: reset,
      update: function (dt, p) {
        if (p.length !== s.L || p.angle !== s.a0) reset(p);
        // RK4 in 4 substeps: with drag 0 the total energy drifts by less than one part in 10⁸ over an hour at 60 frames
        // a second (at 30 frames a second, up to 1.4 parts in 10⁷ for the shortest rod at 80°).
        var h = dt / 4, i, pth, tc;
        for (i = 0; i < 4; i++) {
          pth = s.th;
          swing(h, p.drag);
          s.clock += h;
          if (s.th !== pth && (pth < 0) !== (s.th < 0)) {
            // Passing the bottom: two passes are half a period apart.
            tc = s.clock - h * s.th / (s.th - pth);
            if (s.cross >= 0) s.T = 2 * (tc - s.cross);
            s.cross = tc;
            s.vbot = Math.abs(s.L * s.w);
          }
        }
        if (pn === PN) { px.copyWithin(0, 1); py.copyWithin(0, 1); pn--; }
        px[pn] = s.th / DEG; py[pn] = s.w;
        pn++;
        s.tag += dt;
        if (s.tag >= 0.1) { s.tag = 0; tags(); }
        place();
      },
      readoutCore: 2,
      readout: function () {
        var T0 = 2 * Math.PI * Math.sqrt(s.L / G);
        return [
          ['Height · speed', fx(s.L * (1 - Math.cos(s.th)), 2) + ' m · ' + fx(Math.abs(s.L * s.w), 2) + ' m/s'],
          ['Moving + height energy', fx(s.ke) + ' + ' + fx(s.pe) + ' = ' + fx(s.ke + s.pe) + ' J'],
          ['Measured period', s.T > 0 ? fx(s.T, 3) + ' s' : 'wait half a swing'],
          ['Small-angle 2π√(L/g)', fx(T0, 3) + ' s'],
          ['Exact at ' + fx(s.a0, 0) + '°, no drag', fx(T0 / agm(1, Math.cos(s.a0 * DEG / 2)), 3) + ' s']
        ];
      },
      data: function () {
        var L = s.L;
        return {
          title: 'Phase portrait: the swing so far, one row per frame',
          cols: ['θ (°)', 'dθ/dt (rad/s)', 'moving energy (J)', 'height energy (J)'],
          rows: table(4, pn, function (i, r) {
            var w = py[i];
            r[0] = rd(px[i]); r[1] = rd(w);
            r[2] = rd(0.5 * M * L * L * w * w); r[3] = rd(M * G * L * (1 - Math.cos(px[i] * DEG)));
          })
        };
      },
      panel: {
        title: 'Phase portrait',
        draw: function (ctx, w, h) {
          var ax = PW.axes(ctx, w, h, {
            xmin: -180, xmax: 180, ymin: -5, ymax: 5,
            xLabel: 'θ (°)', yLabel: 'dθ/dt (rad/s)', xTicks: 4, yTicks: 4
          });
          var w0 = Math.sqrt(G / s.L), a0 = s.a0 * DEG, i, a, y;
          // Separatrix: the energy that just reaches the top, dθ/dt = ±2·ω₀·cos(θ/2).
          for (i = 0; i < SN; i++) {
            a = -Math.PI + 2 * Math.PI * i / (SN - 1);
            sepX[i] = a / DEG;
            sepU[i] = 2 * w0 * Math.cos(a / 2);
            sepD[i] = -sepU[i];
          }
          var pale = rgba(C.paper, 0.5);
          dashed(ctx, ax, sepX, sepU, pale, 1.25);
          dashed(ctx, ax, sepX, sepD, pale, 1.25);
          // Loop of constant energy for the release angle: where the bob stays when nothing is lost.
          var half = CN / 2;
          for (i = 0; i < half; i++) {
            a = -a0 + 2 * a0 * i / (half - 1);
            y = w0 * Math.sqrt(Math.max(0, 2 * (Math.cos(a) - Math.cos(a0))));
            conX[i] = a / DEG; conY[i] = y;
            conX[CN - 1 - i] = a / DEG; conY[CN - 1 - i] = -y;
          }
          PW.plotLine(ctx, ax, conX, conY, rgba(C.sky, 0.45), 1);
          if (pn > 1) PW.plotLine(ctx, ax, px.subarray(0, pn), py.subarray(0, pn), PW.css(C.amber), 1.75);
          dotX[0] = s.th / DEG; dotY[0] = s.w;
          PW.plotDots(ctx, ax, dotX, dotY, PW.css(C.coral), 4);
          legend(ctx, ax, [
            [PW.css(C.amber), 'the swing so far'],
            [rgba(C.sky, 0.7), 'constant energy from release'],
            [pale, 'separatrix: just reaches the top', [5, 4]]
          ]);
        }
      },
      deep: {
        ladder: {
          words: [
            'Lifting the bob stores energy in its height. Let go, and height turns into speed; on the way up, speed turns back into height.',
            'Nothing is lost on the way as long as no air drags on it. So the bob comes back exactly as high as it started, and never higher.',
            'With no air drag it is fastest at the bottom, where it has spent all the height it had.'
          ],
          numbers: function (p) {
            // Each line starts from the figures printed on the line before, so the sums can be redone by hand.
            var f = PW.plain, h0 = p.length * (1 - Math.cos(p.angle * DEG)), small = h0 < 0.1 ? 2 : 0;
            var h = PW.round(h0, 4 + small), e = PW.round(G * h, 3 + small), v2 = PW.round(2 * e);
            var out = [
              'Pulled out to ' + f(p.angle) + '°, a ' + f(p.length) + ' m rod holds the bob ' + f(h, 6) + ' m above its lowest point.',
              'The bob has a mass of 1 kg, so its height energy is mass × gravity × height = 1 × 9.81 × ' + f(h, 6) + ' = ' + f(e, 5) + ' J.',
              'With no air drag, all of it is moving energy at the bottom: ½ × 1 × speed² = ' + f(e, 5) + ' J.',
              'So speed² = ' + f(v2, 5) + ', and the speed is ' + fx(Math.sqrt(v2), 2) + ' m/s.'
            ];
            if (p.drag > 0) out.push('Air drag is on, so the real bob is slower than this: some of the energy has warmed the air.');
            return out;
          },
          law: {
            tex: String.raw`\tfrac12\,m\,v^2 = m\,g\,h \qquad v = \sqrt{2\,g\,h}`,
            letters: [['m', 'mass of the bob, in kg'], ['v', 'speed at the bottom, in m/s'], ['g', 'strength of gravity, 9.81 m/s²'], ['h', 'height dropped, in metres']],
            use: [
              'The mass stands on both sides, so it cancels: with no air drag, a heavy bob and a light one pass the bottom at the same speed.',
              'Speed goes as the square root of the height. Four times the drop gives only twice the speed.'
            ]
          }
        },
        hood: {
          model: String.raw`A point bob of mass 1 kg on a rigid rod without mass: \(\ddot\theta = -(g/L)\sin\theta - c\,\dot\theta\), with \(g = 9.81\ \mathrm{m/s^2}\) and \(c\) in 1/s. It is released from rest at \(-\theta_0\). Moving energy \(K = \tfrac12 L^2\dot\theta^2\) and height energy \(U = gL(1 - \cos\theta)\), both in joules because the mass is 1 kg.`,
          method: String.raw`Classical fourth-order Runge–Kutta on \((\theta, \dot\theta)\), four substeps per frame, about 4 ms each at 60 frames a second. With no drag, the energy error after an hour is about one part in \(10^9\) at the opening values and under one part in \(10^8\) anywhere on the sliders (measured at 60 frames a second; about thirty times larger at 30). Changing the length or the release angle restarts the swing; the drag acts at once. No random numbers.`,
          observables: String.raw`The measured period is twice the time between two successive passes through \(\theta = 0\), each located by linear interpolation inside a substep; it needs half a swing before it shows. The "exact" row is \(2\pi\sqrt{L/g}\,/\,\mathrm{agm}(1, \cos(\theta_0/2))\), the elliptic-integral result for no drag. The heat bar is the starting energy minus \(K + U\). The phase portrait keeps the last 720 frames.`,
          units: String.raw`SI and real time. The three bars are scaled so that the starting energy stands 4 m tall. The velocity arrow is 0.2 m per m/s.`,
          limits: String.raw`The drag is proportional to speed. Air drag on a real bob is closer to speed squared, and a real pivot adds dry friction, so a real swing does not die away along the same curve. The rod has no mass and does not stretch, and the bob has no size. Typed release angles above 90° work because this is a rod, not a string.`,
          open: String.raw`Settled. Energy conservation follows from the laws not changing with time (Noether, 1918), and no experiment has found a violation. It needs care only in cosmology: an expanding universe has no single total energy to conserve, only a local law.`,
          primary: [
            String.raw`Christiaan Huygens, Horologium Oscillatorium (Paris, 1673): the pendulum`,
            String.raw`Gottfried Wilhelm Leibniz, Brevis demonstratio erroris memorabilis Cartesii, Acta Eruditorum (1686): "living force", mass times speed squared`,
            String.raw`James Prescott Joule, On the mechanical equivalent of heat, Philosophical Transactions of the Royal Society 140, 61–82 (1850)`,
            String.raw`Emmy Noether, Invariante Variationsprobleme, Nachrichten der Gesellschaft der Wissenschaften zu Göttingen, 235–257 (1918)`
          ]
        },
        eqs: [
          { tex: String.raw`W = \int \vec F \cdot d\vec r = \Delta\!\left(\tfrac{1}{2}\,m v^2\right)`,
            note: 'Work–energy theorem: the total work done on a body equals its gain in moving (kinetic) energy.' },
          { tex: String.raw`E = \tfrac{1}{2}\,m L^2 \dot\theta^2 + m g L\,(1 - \cos\theta)`,
            note: 'Total energy of the pendulum: moving energy plus height energy.' },
          { tex: String.raw`\frac{dE}{dt} = -\,c\,m L^2 \dot\theta^2 \;\le\; 0`,
            note: 'Drag drains energy fastest where the bob moves fastest. With c = 0 the total never changes.' },
          { tex: String.raw`\ddot\theta = -\frac{g}{L}\sin\theta \;\approx\; -\frac{g}{L}\,\theta \quad\Longrightarrow\quad T_0 = 2\pi\sqrt{\frac{L}{g}}`,
            note: 'For small swings the pendulum is a harmonic oscillator. Its period depends on neither the mass nor the size of the swing.' },
          { tex: String.raw`T = 4\sqrt{\frac{L}{g}}\int_0^{\pi/2} \frac{d\phi}{\sqrt{1 - \sin^2(\theta_0/2)\,\sin^2\phi}}`,
            note: 'The exact period for any release angle θ₀ is a complete elliptic integral of the first kind.' },
          { tex: String.raw`T \approx 2\pi\sqrt{\frac{L}{g}}\left(1 + \frac{\theta_0^2}{16} + \frac{11\,\theta_0^4}{3072}\right)`,
            note: 'The first terms of that integral as a series, with θ₀ in radians: big swings take longer.' }
        ],
        derive: [
          String.raw`Start from Newton along the path: \(m\,dv/dt = F\). Multiply by \(v = ds/dt\) and integrate: \(\int F\,ds = \tfrac12 m v^2 \big|_1^2\). That is the work–energy theorem.`,
          String.raw`Gravity is a conservative force: its work depends only on the change of height, \(W = -mg\,\Delta h\). So define \(U = mgh\), and \(\tfrac12 m v^2 + U\) stays constant. The rod pulls at right angles to the motion and does no work.`,
          String.raw`For the pendulum \(v = L\dot\theta\) and \(h = L(1 - \cos\theta)\), so \(E = \tfrac12 m L^2\dot\theta^2 + m g L (1 - \cos\theta)\). The bob here has a mass of 1 kg, which puts the energy readout in joules.`,
          String.raw`Differentiate: \(dE/dt = m L^2 \dot\theta\,\big(\ddot\theta + (g/L)\sin\theta\big)\). With no drag \(E\) is constant, which gives \(\ddot\theta = -(g/L)\sin\theta\). The station adds a drag term, \(\ddot\theta = -(g/L)\sin\theta - c\,\dot\theta\) with \(c\) in 1/s, so \(dE/dt = -c\,m L^2\dot\theta^2\). The lost energy warms the air: the red bar.`,
          String.raw`Small angles: \(\sin\theta \approx \theta\) gives \(\ddot\theta = -\omega_0^2\theta\) with \(\omega_0 = \sqrt{g/L}\). The solution is \(\theta = \theta_0\cos\omega_0 t\), with period \(T_0 = 2\pi\sqrt{L/g}\).`,
          String.raw`Any angle: energy conservation gives \(\dot\theta^2 = 2\omega_0^2(\cos\theta - \cos\theta_0)\). A quarter swing takes \(T/4 = \int_0^{\theta_0} d\theta/\dot\theta\). The substitution \(\sin(\theta/2) = \sin(\theta_0/2)\sin\phi\) turns this into \(T = 4\sqrt{L/g}\;K\!\big(\sin(\theta_0/2)\big)\).`,
          String.raw`Expand \(K(k) = \tfrac{\pi}{2}\big(1 + \tfrac14 k^2 + \tfrac{9}{64}k^4 + \dots\big)\) with \(k = \sin(\theta_0/2)\): \(T = T_0\big(1 + \theta_0^2/16 + 11\theta_0^4/3072 + \dots\big)\). At 80° the true period is 13.7 % longer than \(T_0\).`,
          String.raw`Phase portrait: each energy is one curve in the \((\theta, \dot\theta)\) plane. Closed loops are swings. The separatrix \(\dot\theta = \pm 2\omega_0\cos(\theta/2)\) has \(E = 2mgL\), just enough to reach the top; outside it the pendulum would whirl round. Drag makes the path spiral in to the centre.`
        ],
        tryIt: [
          'Drag 0. Watch the bars. Expected: the amber and blue bars trade places and always add up to the pale line. The bob comes back to the release-height line on every swing.',
          'Length 3.5 m, drag 0. Release at 10°, then at 80°, and read the measured period. Expected: 3.76 s at 10°, next to a small-angle value of 3.75 s, and 4.27 s at 80°, which is 13.7 % longer.',
          'Release at 10° with drag 0. Set Length to 2.0 m, then 4.0 m. Expected: periods of 2.84 s and 4.02 s. Twice the length gives √2 times the period, and the mass is not in the formula at all.',
          'Set Air drag to 0.10. Expected: the trace on the phase portrait spirals inward, the red heat bar grows as the other two shrink, and each swing reaches a little lower. The period hardly changes.'
        ],
        facts: [
          'A pendulum 0.994 m long takes 2.00 s for a full swing where g = 9.81 m/s². It is called a seconds pendulum: each half swing lasts one second.',
          'Foucault’s pendulum of 1851 in the Panthéon in Paris hung on a 67 m wire. Its period was about 16.4 s.',
          'Christiaan Huygens built the first pendulum clock in 1656.',
          'James Joule’s paddle-wheel experiments in the 1840s showed that lost mechanical energy turns up as heat: about 4.19 J warms one gram of water by 1 °C.'
        ],
        refs: [
          'Taylor, Classical Mechanics',
          'Kleppner and Kolenkow, An Introduction to Mechanics',
          'Marion and Thornton, Classical Dynamics of Particles and Systems'
        ]
      }
    });
  })();
})();
