(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2, DEG = Math.PI / 180;
  var FONT = '600 11px "Inter", system-ui, sans-serif';
  var INK = '#aab3c8';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function fmt(x, d) {
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(x, d) { x = +x; return x === x ? x : d; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  function at(parent, obj, x, y, z) { obj.position.set(x, y, z); parent.add(obj); return obj; }
  function text(parent, str, x, y, z, h, color) {
    return at(parent, PW.label(str, { h: h || 0.3, color: color || '#e8ecf4' }), x, y, z);
  }
  function lineOf(pts, hex, opacity, segments) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    var mat = new THREE.LineBasicMaterial({ color: hex, transparent: opacity < 1, opacity: opacity });
    return segments ? new THREE.LineSegments(geo, mat) : new THREE.Line(geo, mat);
  }
  // Closed circle of radius r in the plane 'xy', 'xz' or 'yz'.
  function ringOf(r, plane, hex, opacity) {
    var pts = [], n = 72;
    for (var i = 0; i <= n; i++) {
      var c = Math.cos(i / n * TAU) * r, s = Math.sin(i / n * TAU) * r;
      if (plane === 'xy') pts.push(c, s, 0); else if (plane === 'xz') pts.push(c, 0, s); else pts.push(0, c, s);
    }
    return lineOf(pts, hex, opacity, false);
  }
  function post(parent, x, y0, y1, z, r, material) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.max(0.01, y1 - y0), 10), material);
    return at(parent, m, x, (y0 + y1) / 2, z);
  }
  function gauss() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random()); }
  // Vertical error bar on a PW.axes frame, clipped to [ylo, yhi].
  function errBar(ctx, ax, x, y, e, ylo, yhi, color) {
    var px = ax.X(x), a = ax.Y(clamp(y - e, ylo, yhi)), b = ax.Y(clamp(y + e, ylo, yhi));
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, a); ctx.lineTo(px, b);
    ctx.moveTo(px - 3, a); ctx.lineTo(px + 3, a);
    ctx.moveTo(px - 3, b); ctx.lineTo(px + 3, b);
    ctx.stroke();
  }
  // items: [color, text, dash]. A dash array (optional) draws the swatch dashed like its curve, so the key does not
  // rest on hue alone.
  function legend(ctx, x, y, items) {
    ctx.save();
    ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    for (var i = 0; i < items.length; i++) {
      ctx.fillStyle = items[i][0];
      if (items[i][2]) {
        ctx.strokeStyle = items[i][0]; ctx.lineWidth = 2;
        ctx.setLineDash(items[i][2]);
        ctx.beginPath(); ctx.moveTo(x, y + i * 14); ctx.lineTo(x + 14, y + i * 14); ctx.stroke();
        ctx.setLineDash([]);
      } else ctx.fillRect(x, y + i * 14 - 1, 12, 3);
      ctx.fillText(items[i][1], x + 17, y + i * 14);
    }
    ctx.restore();
  }
  // A dashed series, clipped to the frame. Drawn here because PW.plotLine clears the dash before it strokes.
  function dashLine(ctx, ax, xs, ys, color, width, dash) {
    var n = Math.min(xs.length, ys.length), pen = false, i, px, py;
    ctx.save();
    ctx.beginPath(); ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0); ctx.clip();
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      px = ax.X(xs[i]); py = ax.Y(ys[i]);
      if (!isFinite(px) || !isFinite(py)) { pen = false; continue; }
      px = Math.max(-20000, Math.min(20000, px)); py = Math.max(-20000, Math.min(20000, py));
      if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      pen = true;
    }
    ctx.setLineDash(dash); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
  function dot(ctx, x, y, r, color, hollow) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (hollow) { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); } else { ctx.fillStyle = color; ctx.fill(); }
  }

  // ───────────────────────── 25. Spin ─────────────────────────
  (function () {
    // The sphere and the bench share one set of axes: z is up, y runs along the beam, x is the other horizontal.
    // Both are turned 35° about the vertical, so the analyser tilt (from z toward x, across the beam as in a real
    // Stern–Gerlach magnet) and the screen face the camera. In group coordinates: X = y, Y = z, Z = x.
    var SKEW = 35 * DEG;
    var RB = 1.8, BLOCH_X = -3.3, BLOCH_Y = 3.4;
    var BENCH_X = 2.5, TABLE_Y = 1.0, YB = 2.9;                   // beam height, m
    var X_OVEN = -2.9, X_SLIT = -2.3, M1A = -1.9, M1B = -0.7, X_BLOCK = -0.05, M2A = 0.5, M2B = 1.7, X_SCR = 2.9;
    var X2C = 0.5 * (M2A + M2B);
    var SPOT = 0.9;                                               // m, spot distance from the screen centre
    var KDEF = SPOT / ((M1B - M1A) * (M1B - M1A) + 2 * (M1B - M1A) * (X_SCR - M1B));
    var V_ATOM = 3.2, RATE = 12, NATOM = 72, NDOT = 360, NBIN = 18;
    var TURNS = 0.25;            // scene turns per second per tesla (a real proton: 42.58 million)
    var MHZ = 42.58;             // proton Larmor frequency, MHz per tesla
    var B_HARD = 10;             // T: the largest field a typed value may take (2.5 scene turns per second)
    var PREP = { zp: [0, 0, 1], xp: [1, 0, 0], yp: [0, 1, 0], zm: [0, 0, -1] };

    // ── core:spin ── pure numbers, no three.js; tested in node
    // Bloch vector n = [x, y, z], field along z. H = −γB·S gives dn/dt = ω (n × ẑ) with ω = γB.
    // The step is an exact rotation about z by −ω·dt, so |n| stays 1.
    function precess(n, w, dt) {
      var c = Math.cos(w * dt), s = Math.sin(w * dt);
      var x = n[0] * c + n[1] * s, y = -n[0] * s + n[1] * c, z = n[2];
      var r = Math.sqrt(x * x + y * y + z * z) || 1;
      n[0] = x / r; n[1] = y / r; n[2] = z / r;
    }
    // Analyser axis a = (sin α, 0, cos α): tilted by α from z toward x.
    function alongAxis(n, alpha) { return n[0] * Math.sin(alpha) + n[2] * Math.cos(alpha); }
    // Born rule: P(up) = cos²(Θ/2) = (1 + n·a)/2.
    function pUp(n, alpha) { return clamp(0.5 * (1 + alongAxis(n, alpha)), 0, 1); }
    // Projective measurement along a: returns ±1 and leaves n = ±a.
    function collapse(n, alpha, rnd) {
      var sg = rnd() < pUp(n, alpha) ? 1 : -1;
      n[0] = sg * Math.sin(alpha); n[1] = 0; n[2] = sg * Math.cos(alpha);
      return sg;
    }
    // ── end core:spin ──

    var n = [0, 0, 1], tmpN = [0, 0, 1];
    var s = { prep: 'zp', clicks: 0, alpha: 60 * DEG, chain: false, B: 1.5, epoch: 0, emit: 0, up: 0, down: 0,
      flash: 0, result: 0, dotAt: 0, frame: 0, shownB: -1 };
    var built = false;
    var ax = new Float32Array(NATOM), aAl = new Float32Array(NATOM), aN = new Float32Array(NATOM * 3);
    var aO1 = new Int8Array(NATOM), aO2 = new Int8Array(NATOM), aLive = new Uint8Array(NATOM), aEp = new Int32Array(NATOM);
    var binN = new Float64Array(NBIN), binUp = new Float64Array(NBIN), binTh = new Float64Array(NBIN);
    var curveX = new Float32Array(91), curveY = new Float32Array(91);
    var bloch, shell, arrS, tip, tipTrail, axisLine, axisLabel, arrB, labB, flashUp, flashDown;
    var magnet1, magnet2, post2, blocker, atoms, dots, ringUp, ringDown, labUp, labDown, cntUp, cntDown;
    var o = new THREE.Vector3(), v = new THREE.Vector3(), m4 = new THREE.Matrix4(), tint = new THREE.Color();
    var colNew = new THREE.Color(C.white), colUp = new THREE.Color(C.mint), colDown = new THREE.Color(C.coral);
    (function () { for (var i = 0; i <= 90; i++) { curveX[i] = 2 * i; curveY[i] = Math.pow(Math.cos(i * DEG), 2); } })();

    var controls = [
      { key: 'prep', label: 'Prepare the spin along', lvl: 2, type: 'select', value: 'zp', options: [
        { value: 'zp', label: '+z (up)' }, { value: 'xp', label: '+x' }, { value: 'yp', label: '+y' }, { value: 'zm', label: '−z (down)' }] },
      { key: 'B', label: 'Magnetic field at the sphere', lvl: 2, min: 0, max: 3, hardMax: B_HARD, step: 0.1, value: 1.5, unit: 'T' },
      { key: 'alpha', label: 'Analyser angle', plain: 'Tilt of the magnet', lvl: 1, min: 0, max: 180, step: 1, value: 60, unit: '°' },
      { key: 'measure', label: 'Measure the spin on the sphere', lvl: 1, type: 'button' },
      { key: 'chain', label: 'Add a second magnet, along z', plain: 'Add a second magnet', lvl: 2, type: 'toggle', value: false }
    ];

    // Sideways shift of an atom at beam position x after a magnet that spans [a0, b0]: constant force inside, straight after.
    function defl(x, a0, b0) {
      if (x <= a0) return 0;
      if (x <= b0) return KDEF * (x - a0) * (x - a0);
      var len = b0 - a0;
      return KDEF * (len * len + 2 * len * (x - b0));
    }
    function record(cosTheta, up) {
      var th = Math.acos(clamp(cosTheta, -1, 1)) / DEG, b = Math.min(NBIN - 1, Math.floor(th / 10));
      binN[b]++; binTh[b] += th;
      if (up) binUp[b]++;
    }
    function clearDots() {
      m4.makeScale(0, 0, 0);
      for (var i = 0; i < NDOT; i++) dots.setMatrixAt(i, m4);
      dots.instanceMatrix.needsUpdate = true;
      s.dotAt = 0;
    }
    function newRun(killAtoms) {
      s.epoch++;
      s.up = 0; s.down = 0;
      clearDots();
      if (killAtoms) for (var i = 0; i < NATOM; i++) aLive[i] = 0;
    }
    function prepare() {
      var src = PREP[s.prep] || PREP.zp;
      n[0] = src[0]; n[1] = src[1]; n[2] = src[2];
      tipTrail.clear();
    }
    // Everything that depends on the analyser angle or on the second magnet.
    function layout() {
      var ca = Math.cos(s.alpha), sa = Math.sin(s.alpha), up2 = defl(X_SCR, M2A, M2B);
      magnet1.rotation.x = s.alpha;
      blocker.rotation.x = s.alpha;
      axisLine.rotation.x = s.alpha;
      axisLabel.position.set(-1.25, ca * (RB + 0.4), sa * (RB + 0.4));
      blocker.visible = magnet2.visible = post2.visible = s.chain;
      var off = defl(X2C, M1A, M1B);
      magnet2.position.set(X2C, YB + off * ca, off * sa);
      var top = Math.max(TABLE_Y + 0.05, YB + off * ca - 0.75);
      post2.scale.y = top - TABLE_Y;
      post2.position.set(X2C, (top + TABLE_Y) / 2, off * sa);
      if (s.chain) {
        ringUp.position.set(X_SCR - 0.03, YB + SPOT * ca + up2, SPOT * sa);
        ringDown.position.set(X_SCR - 0.03, YB + SPOT * ca - up2, SPOT * sa);
      } else {
        ringUp.position.set(X_SCR - 0.03, YB + SPOT * ca, SPOT * sa);
        ringDown.position.set(X_SCR - 0.03, YB - SPOT * ca, -SPOT * sa);
      }
      labUp.position.set(ringUp.position.x, ringUp.position.y + 0.36, ringUp.position.z);
      labDown.position.set(ringDown.position.x, ringDown.position.y - 0.36, ringDown.position.z);
      setText(labUp, s.chain ? 'up along z' : 'up');
      setText(labDown, s.chain ? 'down along z' : 'down');
    }
    function drawBloch() {
      v.set(n[1] * RB, n[2] * RB, n[0] * RB);
      arrS.setVec(o.set(0, 0, 0), v);
      tip.position.copy(v);
      if (s.B !== s.shownB) {
        s.shownB = s.B;
        var bLen = 0.5 + 0.55 * Math.min(s.B, 3);                 // the arrow stops growing at the slider's top, 3 T
        arrB.setVec(o.set(-2.35, -1.3, 0), v.set(0, s.B > 0 ? bLen : 0, 0));
        labB.position.set(-2.35, -1.3 + bLen + 0.3, 0);
        setText(labB, s.B > 0 ? 'field B' : 'field off');
      }
      shell.material.opacity = 0.05 + 0.3 * s.flash;
      flashUp.visible = s.flash > 0 && s.result > 0;
      flashDown.visible = s.flash > 0 && s.result < 0;
    }
    function drawAtoms() {
      for (var i = 0; i < NATOM; i++) {
        if (!aLive[i]) { m4.makeScale(0, 0, 0); atoms.setMatrixAt(i, m4); continue; }
        var u = aO1[i] * defl(ax[i], M1A, M1B), w = aO2[i] * defl(ax[i], M2A, M2B);
        m4.makeTranslation(ax[i], YB + u * Math.cos(aAl[i]) + w, u * Math.sin(aAl[i]));
        atoms.setMatrixAt(i, m4);
        var last = aO2[i] !== 0 ? aO2[i] : aO1[i];
        atoms.setColorAt(i, last > 0 ? colUp : last < 0 ? colDown : colNew);
      }
      atoms.instanceMatrix.needsUpdate = true;
      if (atoms.instanceColor) atoms.instanceColor.needsUpdate = true;
      setText(cntUp, 'up ' + s.up);
      setText(cntDown, 'down ' + s.down);
    }
    function land(i) {
      aLive[i] = 0;
      if (aEp[i] !== s.epoch) return;
      var out = s.chain ? aO2[i] : aO1[i];
      if (out > 0) s.up++; else s.down++;
      var u = aO1[i] * defl(X_SCR, M1A, M1B), w = aO2[i] * defl(X_SCR, M2A, M2B);
      m4.makeTranslation(X_SCR - 0.04, YB + u * Math.cos(aAl[i]) + w + 0.05 * gauss(), u * Math.sin(aAl[i]) + 0.05 * gauss());
      dots.setMatrixAt(s.dotAt, m4);
      dots.setColorAt(s.dotAt, out > 0 ? colUp : colDown);
      s.dotAt = (s.dotAt + 1) % NDOT;
      dots.instanceMatrix.needsUpdate = true;
      if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
    }
    function reset(p) {
      if (!built) return;
      s.prep = PREP[p.prep] ? p.prep : 'zp';
      s.alpha = clamp(num(p.alpha, 60), 0, 180) * DEG;
      s.chain = !!p.chain;
      s.B = clamp(num(p.B, 1.5), 0, B_HARD);
      s.clicks = p.measure | 0;
      s.flash = 0; s.result = 0; s.emit = 0; s.frame = 0;
      for (var b = 0; b < NBIN; b++) { binN[b] = 0; binUp[b] = 0; binTh[b] = 0; }
      prepare();
      layout();
      newRun(true);
      drawBloch();
      drawAtoms();
    }
    function step(dt, p) {
      if (!built) return;
      var alpha = clamp(num(p.alpha, 60), 0, 180) * DEG, chain = !!p.chain, i;
      var prep = PREP[p.prep] ? p.prep : 'zp', clicks = p.measure | 0;
      s.B = clamp(num(p.B, 1.5), 0, B_HARD);
      if (prep !== s.prep) { s.prep = prep; prepare(); newRun(false); }
      if (alpha !== s.alpha || chain !== s.chain) {
        var kill = chain !== s.chain;
        s.alpha = alpha; s.chain = chain;
        layout();
        newRun(kill);
      }
      if (clicks !== s.clicks) {
        s.clicks = clicks;
        record(alongAxis(n, s.alpha), (s.result = collapse(n, s.alpha, Math.random)) > 0);
        s.flash = 1;
        tipTrail.clear();
        newRun(false);
      }
      precess(n, TAU * TURNS * s.B, dt);
      s.flash = Math.max(0, s.flash - dt / 1.6);
      if ((s.frame++ & 1) === 0 && s.B > 0) tipTrail.push(v.set(n[1] * RB, n[2] * RB, n[0] * RB));

      // Oven: one atom at a time, each a copy of the state on the sphere right now.
      s.emit += RATE * dt;
      while (s.emit >= 1) {
        s.emit -= 1;
        for (i = 0; i < NATOM && aLive[i]; i++) { /* find a free slot */ }
        if (i === NATOM) break;
        aLive[i] = 1; ax[i] = X_OVEN + 0.25; aO1[i] = 0; aO2[i] = 0; aAl[i] = s.alpha; aEp[i] = s.epoch;
        aN[3 * i] = n[0]; aN[3 * i + 1] = n[1]; aN[3 * i + 2] = n[2];
      }
      for (i = 0; i < NATOM; i++) {
        if (!aLive[i]) continue;
        var x = ax[i] + V_ATOM * dt;
        if (aO1[i] === 0 && x >= M1A) {                         // first magnet: Born rule along the analyser axis
          aAl[i] = s.alpha;
          tmpN[0] = aN[3 * i]; tmpN[1] = aN[3 * i + 1]; tmpN[2] = aN[3 * i + 2];
          var c1 = alongAxis(tmpN, s.alpha);
          aO1[i] = collapse(tmpN, s.alpha, Math.random);
          record(c1, aO1[i] > 0);
        }
        if (s.chain) {
          if (aO1[i] < 0 && x >= X_BLOCK) { aLive[i] = 0; continue; }
          if (aO1[i] > 0 && aO2[i] === 0 && x >= M2A) {         // second magnet along z: the atom is now in the state +a
            tmpN[0] = Math.sin(aAl[i]); tmpN[1] = 0; tmpN[2] = Math.cos(aAl[i]);
            aO2[i] = collapse(tmpN, 0, Math.random);
            record(Math.cos(aAl[i]), aO2[i] > 0);
          }
        }
        ax[i] = x;
        if (x >= X_SCR) land(i);
      }
      drawBloch();
      drawAtoms();
    }

    // Of the atoms that reach the second magnet (along z), the share that goes up there: each enters it in the
    // state +a, as in step(). The readout's "then … at the second magnet".
    function secondUp() {
      tmpN[0] = Math.sin(s.alpha); tmpN[1] = 0; tmpN[2] = Math.cos(s.alpha);
      return pUp(tmpN, 0);
    }
    var heard = { up: 0, down: 0 };                              // sound: the counts at the last frame that was heard

    function makeMagnet(geoms, name) {
      var grp = new THREE.Group();
      var matN = PW.mat(C.coral, { emissive: 0.25, rough: 0.5 }), matS = PW.mat(C.sky, { emissive: 0.25, rough: 0.5 });
      at(grp, new THREE.Mesh(geoms.block, matN), 0, 0.9, 0);
      at(grp, new THREE.Mesh(geoms.wedge, matN), 0, 0.6, 0);       // knife edge: makes the field non-uniform
      at(grp, new THREE.Mesh(geoms.block, matS), 0, -0.52, 0);
      at(grp, new THREE.Mesh(geoms.yoke, PW.mat(C.steel, { metal: 0.5, rough: 0.4 })), 0, 0.19, 0);
      text(grp, 'N', 0, 0.9, 0.45, 0.24);
      text(grp, 'S', 0, -0.52, 0.45, 0.24);
      if (name) text(grp, name, 0, 1.42, 0, 0.24, PW.css(C.steel));
      return grp;
    }

    PW.addStation({
      n: 25,
      title: 'Spin',
      tagline: 'Two answers, never in between',
      hook: 'Turn the magnet sideways to the spin. Where do the atoms land?',
      quest: [
        { ask: 'Set the tilt to zero, press Measure, and watch where the atoms land.',
          done: function () { var t = s.up + s.down; return (s.alpha < 3 * DEG || s.alpha > 177 * DEG) && t >= 12 && (s.up === 0 || s.down === 0); },
          win: 'With the magnet lined up with the spin, every atom gives the same answer. No surprises.' },
        { ask: 'Now tilt the magnet to 90 and watch the two spots fill.',
          done: function () { var t = s.up + s.down; return Math.abs(s.alpha - 90 * DEG) < 5.5 * DEG && t >= 24 && Math.min(s.up, s.down) >= 0.25 * t; },
          win: 'Sideways, each atom is a coin toss. Yet it still lands up or down, never in between.' }
      ],
      bet: {
        options: ['A smear in between', 'Only two spots', 'All in the middle'],
        right: 1,
        miss: 'Many expect a sideways spin to land somewhere in between. Each atom still lands up or down; the tilt only sets the odds.'
      },
      notYet: 'This island measures one spin at a time; it cannot say what happens when two spins are born linked.',
      notYetAt: 26,
      tasks: [
        // Anchor: the default set-up (+z, analyser at 60°), where the readout shows P(up) = 0.750. The set-ups add the
        // second magnet along z behind the "up" beam. An atom leaves the first magnet along the analyser, so the angle
        // to z is again 60° (0.75), or 120° (0.25: up and down swap). No formula is needed beyond the anchor.
        // The answer is the readout's "then … at the second magnet", which shows only once the set-up is applied.
        // 120° is asked first: at 60° the answer is the number the text prints.
        { text: 'Spin +z, analyser at 60°: P(up) is 0.75. Add the second magnet, along z, as below. Of the atoms that reach it, what share goes up there?',
          hint: 'After the first magnet an atom points along the analyser. Ask what angle the second magnet makes with that.',
          guess: { tol: 0.1,
                   from: { prep: 'zp', alpha: 60, chain: false },
                   value: function () { return s.chain ? secondUp() : null; },
                   then: [{ prep: 'zp', alpha: 120, chain: true }, { prep: 'zp', alpha: 60, chain: true }],
                   how: 'The first magnet leaves each atom pointing along the analyser. At 60° from z the odds are the anchor\'s again: 0.75. At 120°, up and down swap: 0.25.',
                   wrong: [
                     { value: function () { return 1; },
                       say: 'That takes the atoms to remember they began as +z. The first magnet wiped that out: they now point along the analyser.' },
                     // The share of all atoms from the oven that end up in the last "up" spot: first magnet times second.
                     { value: function () { return s.chain ? pUp(PREP.zp, s.alpha) * secondUp() : null; },
                       say: 'That is the share of all the oven\'s atoms that go up twice. The question is about those that reach the second magnet.' },
                     // At 120° only: the anchor's own number, carried over unchanged.
                     { value: function () { return s.chain && Math.abs(s.alpha - 120 * DEG) < 1e-6 ? 0.75 : null; },
                       say: 'That is the share at 60°. At 120° the atom leans past sideways: it is nearer to down along z than to up.' }
                   ] } }
      ],
      why: {
        q: 'Spin along +z, analyser at 60°: three atoms in four land in the up spot, the rest in the down spot. Why does none land in between?',
        options: [
          'The oven sends out two kinds of atom, up and down',
          'The tilt only sets the odds: 0.75 for up here',
          'Spin measured along any axis has only two possible values'
        ],
        answer: 2,
        because: [
          'Every atom leaves the oven in the same state, +z. Set the analyser to 0° and all of them go up: none was a down atom.',
          'True, but that only says how often each spot is hit. It does not say why there are just two spots to hit.',
          'Yes. Measured along any direction, a spin gives +ħ/2 or −ħ/2 and nothing else. The angle between spin and magnet only sets the odds: cos²(30°) = 0.75.'
        ]
      },
      // Row 0 is a counter and row 1 a fraction of it: both are still moving 4 s in (the Sweep view flagged row 1
      // in 5 runs of 9). Rows 2 to 4 are results.
      sweep: { rows: [2, 3, 4] },
      // One click per atom that reaches the screen, high for "up" and low for "down": the odds, heard. At 12 atoms a
      // second this stays under the engine's 20 ticks. A new count (the totals fall back to zero) is not a landing.
      sound: function (p, snd) {
        var du = s.up - heard.up, dd = s.down - heard.down;
        heard.up = s.up; heard.down = s.down;
        if (du < 0 || dd < 0) return;
        if (du > 0) snd.tick(880, 0.6);
        if (dd > 0) snd.tick(440, 0.6);
      },
      soundNote: 'Sound: one click for each atom that reaches the screen, high for up and low for down.',
      explore: { text: 'The arrow on the sphere is a spin. The bench fires atoms in that same state through a tilted magnet: each one goes up or down, never in between. The tilt only sets the odds. Press Measure and the spin itself must choose.' },
      level: 'Upper-division',
      law: 'P(↑) = cos²(Θ/2)',
      text: 'The arrow on the sphere is a spin. A magnetic field makes it circle the field direction. The bench fires atoms in that same state through a tilted magnet: each one goes up or down, never in between. Only the odds are fixed, by the angle between spin and magnet.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), slate = PW.mat(C.slate, { rough: 0.7, emissive: 0.08 });
        var steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });

        // Bloch sphere on its stand.
        var stands = [];
        stands.push(at(g, new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 24), dark), BLOCH_X, 0.06, 0));
        stands.push(post(g, BLOCH_X, 0.12, BLOCH_Y - RB, 0, 0.06, steel));
        bloch = new THREE.Group();
        bloch.position.set(BLOCH_X, BLOCH_Y, 0);
        bloch.rotation.y = SKEW;
        g.add(bloch);
        var shellMat = new THREE.MeshBasicMaterial({ color: C.sky, transparent: true, opacity: 0.05, depthWrite: false });
        shell = new THREE.Mesh(new THREE.SphereGeometry(RB, 32, 20), shellMat);
        bloch.add(shell);
        bloch.add(ringOf(RB, 'xz', C.steel, 0.7), ringOf(RB, 'xy', C.steel, 0.35), ringOf(RB, 'yz', C.steel, 0.35));
        var e = RB + 0.15;
        bloch.add(lineOf([-e, 0, 0, e, 0, 0, 0, -e, 0, 0, e, 0, 0, 0, -e, 0, 0, e], C.steel, 0.6, true));
        text(bloch, '|↑⟩  +z', 0, RB + 0.4, 0, 0.3);
        text(bloch, '|↓⟩  −z', 0, -RB - 0.38, 0, 0.3);
        text(bloch, 'x', 0, 0, RB + 0.35, 0.28, PW.css(C.steel));
        text(bloch, 'y', RB + 0.35, 0, 0, 0.28, PW.css(C.steel));
        axisLine = lineOf([0, -RB, 0, 0, RB, 0], C.violet, 0.95, false);
        at(axisLine, new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), PW.mat(C.violet, { emissive: 0.8 })), 0, RB, 0);
        bloch.add(axisLine);
        axisLabel = text(bloch, 'analyser', -1.25, RB + 0.4, 0, 0.24, PW.css(C.violet));
        arrS = PW.arrow(C.amber);
        tip = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), PW.mat(C.amber, { emissive: 0.9 }));
        tipTrail = PW.trail(C.amber, 260);
        bloch.add(arrS, tip, tipTrail.object);
        arrB = PW.arrow(C.sky);
        bloch.add(arrB);
        labB = text(bloch, 'field B', -2.35, 0.3, 0, 0.26, PW.css(C.sky));
        flashUp = text(bloch, 'measured: up', 0, RB + 0.95, 0, 0.34, PW.css(C.mint));
        flashDown = text(bloch, 'measured: down', 0, RB + 0.95, 0, 0.34, PW.css(C.coral));

        // Stern–Gerlach bench. Local X runs along the beam.
        var bench = new THREE.Group();
        bench.position.set(BENCH_X, 0, 0);
        bench.rotation.y = SKEW;
        g.add(bench);
        at(bench, box(6.9, 0.12, 1.3, dark), -0.2, TABLE_Y - 0.06, 0);
        [-3.4, 3.0].forEach(function (x) {
          [-0.5, 0.5].forEach(function (z) { stands.push(at(bench, box(0.12, TABLE_Y - 0.12, 0.12, slate), x, (TABLE_Y - 0.12) / 2, z)); });
        });
        var oven = at(bench, box(0.7, 0.7, 0.7, slate), X_OVEN - 0.35, YB, 0);
        var nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.3, 12), PW.mat(C.coral, { emissive: 0.9 }));
        nozzle.rotation.z = Math.PI / 2;
        at(bench, nozzle, X_OVEN + 0.1, YB, 0);
        post(bench, X_OVEN - 0.35, TABLE_Y, YB - 0.35, 0, 0.07, steel);
        text(bench, 'Oven', X_OVEN - 0.35, YB + 0.62, 0, 0.28);
        at(bench, box(0.05, 0.5, 0.8, steel), X_SLIT, YB + 0.31, 0);
        at(bench, box(0.05, 0.5, 0.8, steel), X_SLIT, YB - 0.31, 0);
        post(bench, X_SLIT, TABLE_Y, YB - 0.56, 0, 0.04, steel);
        bench.add(lineOf([X_OVEN, YB, 0, M1A, YB, 0], C.white, 0.35, false));

        var wedge = new THREE.CylinderGeometry(0.3, 0.3, M1B - M1A, 3);
        wedge.rotateZ(Math.PI / 2);
        wedge.rotateX(Math.PI / 2);                               // one edge of the prism now points at the beam
        var yoke = new THREE.TorusGeometry(0.76, 0.07, 8, 24, Math.PI);
        yoke.rotateZ(Math.PI / 2);
        yoke.rotateY(-Math.PI / 2);                               // half ring behind the beam, joining the poles
        var geoms = { block: new THREE.BoxGeometry(M1B - M1A, 0.36, 0.6), wedge: wedge, yoke: yoke };
        var xm = 0.5 * (M1A + M1B);
        magnet1 = makeMagnet(geoms, '');
        at(magnet1, new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), PW.mat(C.violet, { emissive: 0.9 })), 0, 1.12, 0);
        at(bench, magnet1, xm, YB, 0);
        var scale = new THREE.TorusGeometry(1.12, 0.03, 6, 48);
        scale.rotateY(Math.PI / 2);
        at(bench, new THREE.Mesh(scale, steel), xm, YB, 0);       // fixed angle scale around the turning magnet
        post(bench, xm, TABLE_Y, YB - 1.12, 0, 0.05, steel);
        text(bench, '0°', xm, YB + 1.36, 0, 0.22, PW.css(C.steel));
        text(bench, '90°', xm, YB, 1.42, 0.22, PW.css(C.steel));
        text(bench, '180°', xm + 0.45, YB - 1.3, 0, 0.22, PW.css(C.steel));
        // Hand: a tap on the Bloch sphere measures the spin drawn there. No grip on the tilt: the camera sees the
        // magnet's turning plane almost edge-on, so even a 1.6 m arc spans 122 px for 180 steps on a phone.
        this.handles = [ { key: 'measure', at: function () { return [BLOCH_X, BLOCH_Y, 0]; } } ];

        blocker = new THREE.Group();
        at(blocker, box(0.06, 0.8, 0.9, slate), 0, -0.47, 0);     // stops the "down" beam, lets the "up" beam pass
        at(bench, blocker, X_BLOCK, YB, 0);
        magnet2 = makeMagnet(geoms, 'second magnet');
        bench.add(magnet2);
        post2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 10), steel);
        bench.add(post2);

        var screenMat = PW.mat(C.slate, { rough: 0.85, emissive: 0.1 });
        screenMat.side = THREE.DoubleSide;
        var screen = new THREE.Mesh(new THREE.CircleGeometry(1.5, 48), screenMat);
        screen.rotation.y = -Math.PI / 2;
        at(bench, screen, X_SCR, YB, 0);
        var rim = new THREE.TorusGeometry(1.5, 0.04, 6, 48);
        rim.rotateY(Math.PI / 2);
        at(bench, new THREE.Mesh(rim, steel), X_SCR, YB, 0);
        post(bench, X_SCR, TABLE_Y, YB - 1.5, 0, 0.06, steel);
        text(bench, 'Screen', X_SCR, YB - 1.72, 0.5, 0.24, PW.css(C.steel));
        ringUp = ringOf(0.2, 'yz', C.mint, 0.8);
        ringDown = ringOf(0.2, 'yz', C.coral, 0.8);
        bench.add(ringUp, ringDown);
        labUp = text(bench, 'up', 0, 0, 0, 0.22, PW.css(C.mint));
        labDown = text(bench, 'down', 0, 0, 0, 0.22, PW.css(C.coral));
        cntUp = text(bench, 'up 0', X_SCR, YB + 2.2, 0, 0.32, PW.css(C.mint));
        cntDown = text(bench, 'down 0', X_SCR, YB + 1.82, 0, 0.32, PW.css(C.coral));

        atoms = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), NATOM);
        dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), NDOT);
        atoms.frustumCulled = false;
        dots.frustumCulled = false;
        var i;
        for (i = 0; i < NATOM; i++) atoms.setColorAt(i, colNew);
        for (i = 0; i < NDOT; i++) dots.setColorAt(i, colNew);
        bench.add(atoms, dots);
        // Voyage: what travels on. The spin's tip, the Bloch sphere (a faint shell), the first magnet, the oven.
        this.anchors = { spinTip: tip, sphere: shell, magnet: magnet1, oven: oven };
        this.voyageStands = stands;                           // voyage: only these need the ground

        built = true;
        var d0 = defaults(controls);
        reset(d0);
        for (i = 0; i < 150; i++) step(1 / 30, d0);               // still frame: beam running, spots on the screen
      },
      reset: reset,
      update: step,
      readoutCore: 2,
      readout: function () {
        var c = alongAxis(n, s.alpha), p1 = pUp(n, s.alpha), th = Math.acos(clamp(c, -1, 1)) / DEG;
        var tot = s.up + s.down, f = tot ? s.up / tot : 0;
        var p2 = 0.5 * (1 + Math.cos(s.alpha));
        return [
          [s.chain ? 'Second magnet: up / down' : 'Counts: up / down', s.up + ' / ' + s.down],
          ['Observed fraction up', tot ? fmt(f, 3) + ' ± ' + fmt(Math.sqrt(f * (1 - f) / tot), 3) : '—'],
          ['P(up) now', fmt(p1, 3) + ' at Θ = ' + fmt(th, 0) + '°' + (s.chain ? ', then ' + fmt(p2, 3) + ' at the second magnet' : '')],
          ['⟨S⟩ along the analyser', (c >= 0 ? '+' : '') + fmt(c, 2) + ' × ħ/2'],
          ['Larmor frequency', fmt(MHZ * s.B, 1) + ' MHz for a proton, shown as ' + fmt(TURNS * s.B, 2) + ' turns/s']
        ];
      },
      // The graph's numbers: every outcome since the last reset, in 10° bins of the angle between spin and analyser.
      data: function () {
        var rows = [], b, th;
        for (b = 0; b < NBIN; b++) {
          th = binN[b] > 0 ? binTh[b] / binN[b] : 10 * b + 5;
          rows.push([th, Math.pow(Math.cos(th * DEG / 2), 2), binN[b], binUp[b]]);
        }
        return { title: 'Born rule: outcomes against the angle between spin and analyser',
          cols: ['mean angle Θ in the bin (°)', 'cos²(Θ/2)', 'outcomes counted', 'outcomes up'], rows: rows };
      },
      panel: {
        title: 'Born rule: P(up) against angle',
        draw: function (ctx, w, h) {
          var axs = PW.axes(ctx, w, h, { xmin: 0, xmax: 180, ymin: 0, ymax: 1,
            xLabel: 'angle Θ between spin and analyser (°)', yLabel: 'P(up)', xTicks: 6, yTicks: 4 });
          PW.plotLine(ctx, axs, curveX, curveY, PW.css(C.sky), 2);
          for (var b = 0; b < NBIN; b++) {
            if (binN[b] < 5) continue;
            var f = binUp[b] / binN[b], x = binTh[b] / binN[b];
            errBar(ctx, axs, x, f, Math.sqrt(f * (1 - f) / binN[b]), 0, 1, PW.css(C.white));
            dot(ctx, axs.X(x), axs.Y(f), 2.6, PW.css(C.white), false);
          }
          var c = alongAxis(n, s.alpha);
          dot(ctx, axs.X(Math.acos(clamp(c, -1, 1)) / DEG), axs.Y(pUp(n, s.alpha)), 5, PW.css(C.amber), true);
          legend(ctx, axs.X(100), axs.Y(0.93), [[PW.css(C.sky), 'cos²(Θ/2)'], [PW.css(C.white), 'counted, ± 1σ'], [PW.css(C.amber), 'now']]);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`|\psi\rangle = \cos\tfrac{\theta}{2}\,|{\uparrow}\rangle + e^{i\varphi}\sin\tfrac{\theta}{2}\,|{\downarrow}\rangle`,
            note: 'Every spin-½ state is a point on a sphere: θ down from the top, φ around the axis.' },
          { tex: String.raw`\hat{\mathbf S} = \tfrac{\hbar}{2}\,\vec\sigma,\qquad \sigma_x = \begin{pmatrix}0&1\\1&0\end{pmatrix},\ \ \sigma_y = \begin{pmatrix}0&-i\\i&0\end{pmatrix},\ \ \sigma_z = \begin{pmatrix}1&0\\0&-1\end{pmatrix}`,
            note: 'The three components of spin are 2 × 2 matrices, the Pauli matrices.' },
          { tex: String.raw`[\hat S_x, \hat S_y] = i\hbar\,\hat S_z \quad\text{(and cyclic)}`,
            note: 'The components do not commute, so no state has sharp values of two of them at once.' },
          { tex: String.raw`P(\pm) = \bigl|\langle \pm\mathbf a\,|\,\psi\rangle\bigr|^2 = \tfrac12\,(1 \pm \mathbf n\cdot\mathbf a),\qquad P(+) = \cos^2\tfrac{\Theta}{2}`,
            note: 'Born rule. Measuring along a gives up or down, with odds set by the angle Θ between the arrow n and a.' },
          { tex: String.raw`\hat H = -\gamma\,\mathbf B\cdot\hat{\mathbf S} \;\Longrightarrow\; \frac{d\langle\mathbf S\rangle}{dt} = \gamma\,\langle\mathbf S\rangle\times\mathbf B,\qquad \omega_L = \gamma B`,
            note: 'In a magnetic field the arrow circles the field at the Larmor frequency.' },
          { tex: String.raw`e^{-i\alpha\,\hat{\mathbf u}\cdot\vec\sigma/2}\Big|_{\alpha = 2\pi} = -1`,
            note: 'One full turn multiplies the state by −1. It takes two turns to come back.' }
        ],
        derive: [
          String.raw`A magnetic moment \( \vec\mu = \gamma\mathbf S \) in a non-uniform field feels a force \( F_z = \mu_z\,\partial B_z/\partial z \). A classical spinning magnet could point anywhere, so the beam should smear out. It splits in two: \( S_z \) is only ever \( +\hbar/2 \) or \( -\hbar/2 \).`,
          String.raw`Two outcomes mean a two-dimensional state space: \( |\psi\rangle = \alpha|{\uparrow}\rangle + \beta|{\downarrow}\rangle \) with \( |\alpha|^2 + |\beta|^2 = 1 \). The overall phase is not observable. Two angles remain, and \( \mathbf n = \langle\psi|\vec\sigma|\psi\rangle = (\sin\theta\cos\varphi,\ \sin\theta\sin\varphi,\ \cos\theta) \) is the arrow on the sphere.`,
          String.raw`Spin along a direction \( \mathbf a \) is the matrix \( \mathbf a\cdot\vec\sigma \), with eigenvalues \( \pm 1 \). The measurement postulate: the result is one eigenvalue, with probability equal to the squared overlap, and afterwards the state is that eigenstate. The projector is \( \tfrac12(1 \pm \mathbf a\cdot\vec\sigma) \), so \( P(\pm) = \tfrac12(1 \pm \mathbf n\cdot\mathbf a) \).`,
          String.raw`Multiply the Pauli matrices: \( \sigma_x\sigma_y = i\sigma_z \), hence \( [\hat S_x, \hat S_y] = i\hbar\hat S_z \). An atom that left the first magnet as "up along x" has \( \mathbf n = \hat{\mathbf x} \), so a z magnet gives 50/50. The x measurement erased the old z answer.`,
          String.raw`Put \( \mathbf B = B\hat{\mathbf z} \) in the Schrödinger equation \( i\hbar\,\partial_t|\psi\rangle = -\gamma B\hat S_z|\psi\rangle \). The two parts only pick up phases, \( e^{+i\gamma Bt/2} \) for up and \( e^{-i\gamma Bt/2} \) for down. So \( \theta \) stays fixed and \( \varphi(t) = \varphi_0 - \gamma Bt \): the arrow circles the field at \( \omega_L = \gamma B \).`,
          String.raw`After one full circle, \( t = 2\pi/\omega_L \), each part has picked up \( e^{\pm i\pi} = -1 \): the state is \( -|\psi\rangle \). The sign shows only against a second path. Neutron interferometers saw it in 1975.`,
          String.raw`In the scene the precession is slowed about 170 million times: 1 T gives a quarter turn per second, where a proton really makes 42.58 million turns. The sphere and the bench share their axes, and both are turned 35° so the tilt of the magnet faces you.`
        ],
        tryIt: [
          'Prepare +z and leave the analyser at 60°. Expected: the arrow stands still, because +z is a state of fixed energy. Three atoms in four go up: cos²(30°) = 0.75.',
          'Prepare +x. Expected: the arrow circles the field, 0.38 turns each second at 1.5 T. P(up) swings between 0.07 and 0.93 in step with it, and the beam swaps spots.',
          'Prepare +z, set the analyser to 90°, then add the second magnet. Expected: the second magnet splits its beam 50/50, though every atom started as +z. Measuring along x wiped out the z answer.',
          'Set the field to 0, prepare +y and press Measure a few times. Expected: the first press sends the arrow to one end of the violet line, at random. Every later press leaves it there: asked twice, a spin gives the same answer.'
        ],
        facts: [
          'Otto Stern and Walther Gerlach did this experiment in Frankfurt in 1922, with a beam of silver atoms.',
          'The electron g-factor is 2.00232. The Dirac equation gives exactly 2; the small extra comes from quantum electrodynamics.',
          'Protons in an MRI scanner precess at 42.58 MHz per tesla.'
        ],
        refs: [
          'Sakurai and Napolitano, Modern Quantum Mechanics, chapter 1',
          'Griffiths, Introduction to Quantum Mechanics, chapter 4',
          'Townsend, A Modern Approach to Quantum Mechanics'
        ],
        hood: {
          model: String.raw`The state is a Bloch vector \( \mathbf n \) of length 1: one pure spin-½ state. With \( H = -\gamma\,\mathbf B\cdot\mathbf S \) and the field along z, \( \dot{\mathbf n} = \omega\,\mathbf n\times\hat{\mathbf z} \) with \( \omega = 2\pi\times0.25 \) rad/s per tesla. The analyser axis is \( \mathbf a = (\sin\alpha,\,0,\,\cos\alpha) \). A measurement gives "up" with probability \( \tfrac12(1 + \mathbf n\cdot\mathbf a) \) and leaves \( \mathbf n = \pm\mathbf a \). With the second magnet, atoms that went down are blocked; the rest enter it in the state \( +\mathbf a \) and go up along z with probability \( \tfrac12(1 + \cos\alpha) \).`,
          method: String.raw`Precession is an exact rotation about z by \( \omega\,dt \) each frame, so \( |\mathbf n| \) cannot drift. The oven emits 12 atoms per second at 3.2 m/s, at most 72 in flight. Each atom copies \( \mathbf n \) as it leaves and is not precessed in flight; its outcome is drawn with Math.random when it reaches the first magnet. The Measure button applies the same projection to the vector on the sphere. A change of angle, preparation or second magnet starts a new count; only a reset clears the graph's bins. The still frame is 150 steps of 1/30 s.`,
          observables: String.raw`Counts are the atoms of the present run that reached the screen. The observed fraction \( f \) carries the binomial error \( \sqrt{f(1-f)/N} \). "P(up) now" is \( \tfrac12(1 + \mathbf n\cdot\mathbf a) \), with \( \Theta = \arccos(\mathbf n\cdot\mathbf a) \). The graph sorts every outcome since the last reset (first magnet, Measure button, and second magnet at \( \Theta = \alpha \)) into 18 bins of 10° in \( \Theta \). A point appears once its bin holds 5 outcomes, at the mean angle of the bin. The Larmor row uses 42.58 MHz per tesla, the proton's value.`,
          units: String.raw`The arrow turns 0.25 times per second per tesla; a proton turns 42.58 million times, so the scene is slowed \( 1.7\times10^{8} \) times. The sense of rotation is that of a positive \( \gamma \), as for a proton. Beam speed, magnet lengths and the 0.9 m from screen centre to spot are drawn, not computed: the deflection is a constant sideways force inside the magnet, scaled so the spots land there. Sphere and bench are both turned 35° about the vertical to face the camera. A typed field may reach 10 T; the field arrow stops growing at 3 T.`,
          limits: String.raw`A pure state only: no relaxation, no dephasing, no thermal mixture. The field acts on the sphere and not on atoms in flight. The magnet is ideal: it sorts perfectly, with no fringe field and no spread of speeds, so the spots are sharp apart from a drawn scatter of 5 cm. The 1922 experiment used silver atoms, which carry an electron spin: its \( \gamma \) is negative and 658 times the proton's, while the readout quotes the proton. Spin ½ only. The beam's two paths are never recombined, so no interference between them can show.`,
          open: String.raw`The electron's g-factor is measured to 1.3 parts in \( 10^{13} \) (Fan and co-workers, 2023); comparing it with quantum electrodynamics is limited by two measurements of the fine-structure constant that disagree. For the muon, whether theory and experiment agree depends on how the hadronic contribution is computed. Recombining the two Stern–Gerlach beams coherently, long thought impractical, was done on an atom chip in 2021 and is proposed as a route to testing whether gravity can entangle two masses.`,
          primary: [
            'Gerlach and Stern, Zeitschrift für Physik 9, 349 (1922)',
            'Rauch, Zeilinger, Badurek, Wilfing, Bauspiess and Bonse, Physics Letters A 54, 425 (1975)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 26. Entanglement ─────────────────────────
  (function () {
    var AX = 4.6, AY = 3, DIAL_R = 0.85, DIAL_Z = 0.3;
    var NPAIR = 96, FLY = 0.42, X_FROM = 0.4, X_TO = AX - 1.0;
    var NTAPE = 24, TILE = 0.23, TAPE_Y = 6.3;
    var NB = 37;                                                  // 5° bins of |a − b|, 0…180°

    // ── core:bell ── pure numbers, no three.js; tested in node
    var CH_A = [0, 90], CH_B = [45, 135];      // CHSH settings, degrees
    var CH_SIGN = [1, -1, 1, 1];               // S = |E(a,b) − E(a,b′) + E(a′,b) + E(a′,b′)|, index 2·ia + ib
    function eQuantum(d) { return -Math.cos(d); }
    function eLocal(d) {
      d = Math.abs(d) % TAU;
      if (d > Math.PI) d = TAU - d;
      return -1 + 2 * d / Math.PI;
    }
    // One pair measured at angles a and b (radians). out[0] = Alice's ±1, out[1] = Bob's ±1.
    function drawPair(local, a, b, rnd, out) {
      if (local) {
        // Hidden instructions: both particles carry the same angle λ and answer from it alone.
        var lam = TAU * rnd();
        out[0] = Math.cos(a - lam) >= 0 ? 1 : -1;
        out[1] = Math.cos(b - lam) >= 0 ? -1 : 1;
      } else {
        // Singlet: each side is a fair coin, and P(same) = sin²((a − b)/2).
        var sh = Math.sin((a - b) / 2);
        out[0] = rnd() < 0.5 ? 1 : -1;
        out[1] = rnd() < sh * sh ? out[0] : -out[0];
      }
    }
    // n[k] pairs and sum[k] of products A·B for the four setting pairs. E_k = sum/n, var(E_k) = (1 − E_k²)/n.
    function chshValue(n, sum, res) {
      var S = 0, v = 0, ok = true;
      for (var k = 0; k < 4; k++) {
        if (n[k] < 2) { ok = false; continue; }
        var E = sum[k] / n[k];
        S += CH_SIGN[k] * E;
        v += (1 - E * E) / n[k];
      }
      res.S = Math.abs(S); res.err = Math.sqrt(v); res.ok = ok;
      return res;
    }
    // ── end core:bell ──

    var s = { rule: 'quantum', chsh: false, a: 0, b: 45, acc: 0, pairs: 0, nCur: 0, sumCur: 0, showA: 0, showB: 45, dirty: true,
      seen: 0, aPlus: 0, bPlus: 0, q45: false, l45: false };     // q45, l45: quest latches, each rule was watched with the dials 45° apart
    var built = false;
    var chN = [0, 0, 0, 0], chSum = [0, 0, 0, 0], res = { S: 0, err: 0, ok: false }, out = [1, -1];
    var binN = new Float64Array(NB), binSum = new Float64Array(NB), binDeg = new Float64Array(NB);   // binDeg: sum of |a − b|, so a point plots at its bin's mean angle
    var pT = new Float32Array(NPAIR), pa = new Float32Array(NPAIR), pb = new Float32Array(NPAIR);
    var pA = new Int8Array(NPAIR), pB = new Int8Array(NPAIR), pK = new Int8Array(NPAIR), pLive = new Uint8Array(NPAIR);
    var tapeA = new Int8Array(NTAPE), tapeB = new Int8Array(NTAPE);
    var flash = [0, 0, 0, 0];                                     // Alice +1, Alice −1, Bob +1, Bob −1
    var lamps = [], pointerA, pointerB, labA, labB, labMid, marks, parts, tape;
    var cases = [], stands = [];                                 // voyage: the analyser boxes, and what needs the ground
    var curveX = new Float32Array(91), curveQ = new Float32Array(91), curveL = new Float32Array(91);
    var m4 = new THREE.Matrix4();
    var colPlus = new THREE.Color(C.amber), colMinus = new THREE.Color(C.sky), colEmpty = new THREE.Color(0x1a2140);
    var colSame = new THREE.Color(C.white), colDiff = new THREE.Color(0x39415e);
    (function () { for (var i = 0; i <= 90; i++) { curveX[i] = 2 * i; curveQ[i] = eQuantum(2 * i * DEG); curveL[i] = eLocal(2 * i * DEG); } })();

    var controls = [
      { key: 'rule', label: 'What decides the results', lvl: 1, type: 'select', value: 'quantum', options: [
        { value: 'quantum', label: 'Quantum (singlet)' }, { value: 'local', label: 'Hidden instructions (local)' }] },
      { key: 'a', label: "Alice's angle a", plain: "Alice's dial", lvl: 1, min: 0, max: 180, step: 1, value: 0, unit: '°' },
      { key: 'b', label: "Bob's angle b", plain: "Bob's dial", lvl: 1, min: 0, max: 180, step: 1, value: 45, unit: '°' },
      { key: 'chsh', label: 'Run the CHSH test', plain: 'Run the full four-angle test', lvl: 2, type: 'toggle', value: false },
      { key: 'rate', label: 'Pairs per second', lvl: 2, min: 2, max: 200, hardMin: 0.5, hardMax: 400, step: 1, value: 12, unit: '' }
    ];

    function theory(d) { return s.rule === 'local' ? eLocal(d) : eQuantum(d); }
    function clearRun(all) {
      var i;
      s.pairs = 0; s.nCur = 0; s.sumCur = 0;
      s.seen = 0; s.aPlus = 0; s.bPlus = 0;
      for (i = 0; i < 4; i++) { chN[i] = 0; chSum[i] = 0; }
      for (i = 0; i < NPAIR; i++) pLive[i] = 0;
      if (all) {
        for (i = 0; i < NB; i++) { binN[i] = 0; binSum[i] = 0; binDeg[i] = 0; }
        for (i = 0; i < NTAPE; i++) { tapeA[i] = 0; tapeB[i] = 0; }
        s.dirty = true;
      }
    }
    function detect(A, B, aDeg, bDeg, k) {
      flash[A > 0 ? 0 : 1] = 1;
      flash[B > 0 ? 2 : 3] = 1;
      tapeA.copyWithin(0, 1); tapeB.copyWithin(0, 1);
      tapeA[NTAPE - 1] = A; tapeB[NTAPE - 1] = B;
      s.dirty = true;
      s.showA = aDeg; s.showB = bDeg;
      s.seen++;
      if (A > 0) s.aPlus++;
      if (B > 0) s.bPlus++;
      var bin = clamp(Math.round(Math.abs(aDeg - bDeg) / 5), 0, NB - 1);
      binN[bin]++; binSum[bin] += A * B; binDeg[bin] += Math.abs(aDeg - bDeg);
      if (k >= 0) {
        if (s.chsh) { chN[k]++; chSum[k] += A * B; s.pairs++; }
      } else if (!s.chsh && aDeg === s.a && bDeg === s.b) { s.nCur++; s.sumCur += A * B; }
    }
    function emit() {
      var aDeg = s.a, bDeg = s.b, k = -1, i;
      if (s.chsh) {
        var ia = Math.random() < 0.5 ? 0 : 1, ib = Math.random() < 0.5 ? 0 : 1;
        aDeg = CH_A[ia]; bDeg = CH_B[ib]; k = 2 * ia + ib;
      }
      drawPair(s.rule === 'local', aDeg * DEG, bDeg * DEG, Math.random, out);
      for (i = 0; i < NPAIR && pLive[i]; i++) { /* find a free slot */ }
      if (i === NPAIR) { detect(out[0], out[1], aDeg, bDeg, k); return; }
      pLive[i] = 1; pT[i] = 0; pA[i] = out[0]; pB[i] = out[1]; pa[i] = aDeg; pb[i] = bDeg; pK[i] = k;
    }
    function draw() {
      var i, x;
      for (i = 0; i < NPAIR; i++) {
        if (pLive[i]) {
          x = X_FROM + (X_TO - X_FROM) * pT[i];
          m4.makeTranslation(-x, AY, 0); parts.setMatrixAt(2 * i, m4);
          m4.makeTranslation(x, AY, 0); parts.setMatrixAt(2 * i + 1, m4);
        } else {
          m4.makeScale(0, 0, 0);
          parts.setMatrixAt(2 * i, m4); parts.setMatrixAt(2 * i + 1, m4);
        }
      }
      parts.instanceMatrix.needsUpdate = true;
      for (i = 0; i < 4; i++) lamps[i].material.emissiveIntensity = 0.12 + 1.6 * flash[i];
      var da = s.chsh ? s.showA : s.a, db = s.chsh ? s.showB : s.b;
      pointerA.rotation.z = -da * DEG;
      pointerB.rotation.z = -db * DEG;
      setText(labA, 'a = ' + fmt(da, 0) + '°');
      setText(labB, 'b = ' + fmt(db, 0) + '°');
      marks.visible = s.chsh;
      if (s.chsh) {
        chshValue(chN, chSum, res);
        setText(labMid, res.ok ? 'S = ' + fmt(res.S, 2) + ' ± ' + fmt(res.err, 2) : 'S = …');
      } else {
        setText(labMid, s.nCur >= 10 ? 'E = ' + fmt(s.sumCur / s.nCur, 2) : 'E = …');
      }
      if (s.dirty) {
        s.dirty = false;
        for (i = 0; i < NTAPE; i++) {
          tape.setColorAt(i, tapeA[i] > 0 ? colPlus : tapeA[i] < 0 ? colMinus : colEmpty);
          tape.setColorAt(NTAPE + i, tapeB[i] > 0 ? colPlus : tapeB[i] < 0 ? colMinus : colEmpty);
          tape.setColorAt(2 * NTAPE + i, tapeA[i] === 0 ? colEmpty : tapeA[i] === tapeB[i] ? colSame : colDiff);
        }
        if (tape.instanceColor) tape.instanceColor.needsUpdate = true;
      }
    }
    function near45() { return !s.chsh && Math.abs(Math.abs(s.a - s.b) - 45) <= 3; }
    function sync(p) {
      s.rule = p.rule === 'local' ? 'local' : 'quantum';
      s.chsh = !!p.chsh;
      s.a = clamp(Math.round(num(p.a, 0)), 0, 180);
      s.b = clamp(Math.round(num(p.b, 45)), 0, 180);
    }
    function reset(p) {
      if (!built) return;
      sync(p);
      s.acc = 0; s.showA = s.a; s.showB = s.b; s.q45 = s.l45 = false;
      flash[0] = flash[1] = flash[2] = flash[3] = 0;
      clearRun(true);
      draw();
    }
    function step(dt, p) {
      if (!built) return;
      var rule = s.rule, chsh = s.chsh, a = s.a, b = s.b, i;
      sync(p);
      if (s.rule !== rule) clearRun(true);
      else if (s.chsh !== chsh) clearRun(false);
      else if (s.a !== a || s.b !== b) { s.nCur = 0; s.sumCur = 0; }
      // Quest latches: 20 pairs counted under each rule while the dials stay 45° apart. Leaving 45° clears both.
      if (!near45()) s.q45 = s.l45 = false;
      else if (s.nCur >= 20) { if (s.rule === 'quantum') s.q45 = true; else s.l45 = true; }
      for (i = 0; i < 4; i++) flash[i] = Math.max(0, flash[i] - dt / 0.25);
      for (i = 0; i < NPAIR; i++) {
        if (!pLive[i]) continue;
        pT[i] += dt / FLY;
        if (pT[i] >= 1) { pLive[i] = 0; detect(pA[i], pB[i], pa[i], pb[i], pK[i]); }
      }
      s.acc += clamp(num(p.rate, 12), 0.5, 400) * dt;
      while (s.acc >= 1) { s.acc -= 1; emit(); }
      draw();
    }
    function analyser(g, x, name, hex) {
      var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
      stands.push(at(g, new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.12, 20), dark), x, 0.06, 0));
      stands.push(post(g, x, 0.12, AY - 1.0, 0, 0.08, steel));
      cases.push(at(g, box(1.9, 2.0, 0.5, PW.mat(C.slate, { rough: 0.7, emissive: 0.08 })), x, AY, 0));
      var port = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 14), steel);
      port.rotation.z = Math.PI / 2;
      at(g, port, x - Math.sign(x) * 1.0, AY, 0);
      at(g, new THREE.Mesh(new THREE.CircleGeometry(DIAL_R, 40), dark), x, AY, DIAL_Z - 0.03);
      at(g, new THREE.Mesh(new THREE.TorusGeometry(DIAL_R, 0.03, 6, 40), steel), x, AY, DIAL_Z - 0.02);
      var ticks = [], i, c, sn;
      for (i = 0; i < 12; i++) {                                  // 0° at the top, angles run clockwise
        c = Math.cos(i * 30 * DEG); sn = Math.sin(i * 30 * DEG);
        ticks.push(x + sn * DIAL_R * 0.84, AY + c * DIAL_R * 0.84, DIAL_Z, x + sn * DIAL_R, AY + c * DIAL_R, DIAL_Z);
      }
      g.add(lineOf(ticks, C.steel, 0.9, true));
      text(g, '0°', x, AY + DIAL_R + 0.2, DIAL_Z, 0.2, PW.css(C.steel));
      text(g, '90°', x + DIAL_R + 0.3, AY, DIAL_Z, 0.2, PW.css(C.steel));
      text(g, '180°', x, AY - DIAL_R - 0.2, DIAL_Z, 0.2, PW.css(C.steel));
      var pg = new THREE.BoxGeometry(0.07, DIAL_R * 0.86, 0.04);
      pg.translate(0, DIAL_R * 0.43, 0);
      var pointer = at(g, new THREE.Mesh(pg, PW.mat(hex, { emissive: 0.8 })), x, AY, DIAL_Z + 0.02);
      at(g, new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), steel), x, AY, DIAL_Z + 0.03);
      [1, -1].forEach(function (sign) {
        var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), PW.mat(sign > 0 ? C.amber : C.sky, { emissive: 0.12, rough: 0.4 }));
        at(g, lamp, x - sign * 0.45, AY + 1.3, 0);
        lamps.push(lamp);
        text(g, sign > 0 ? '+1' : '−1', x - sign * 0.45, AY + 1.68, 0, 0.24, PW.css(sign > 0 ? C.amber : C.sky));
      });
      text(g, name, x, AY + 2.15, 0, 0.36);
      return pointer;
    }

    PW.addStation({
      n: 26,
      title: 'Entanglement',
      tagline: 'Linked beyond any hidden plan',
      hook: 'Two far-apart particles answer as a pair. Did they agree beforehand?',
      quest: [
        { ask: "Turn Bob's dial until it matches Alice's.",
          done: function () { return !s.chsh && Math.abs(s.a - s.b) <= 2 && s.nCur >= 20 && s.sumCur <= -0.9 * s.nCur; },
          win: 'Same angle: the two always give opposite answers, though each one alone is a coin toss.' },
        { ask: 'Set the dials 45 apart, then try both rules for a few seconds each.',
          done: function () { return s.q45 && s.l45; },
          win: 'A plan made beforehand links them less strongly than the real pairs. So no: they did not agree.' }
      ],
      bet: {
        options: ['No plan could do it', 'Yes, they had a plan', 'No way to tell'],
        right: 0,
        miss: 'Many think a plan made at the start explains it. A test settles it: real pairs link more strongly than any plan can.'
      },
      notYet: 'Real experiments lose many particles on the way, which leaves a gap a hidden plan could hide in; here every pair arrives.',
      // No tasks. Every reading here is a count that is still growing, and the two laws (−cos Δ and the straight line)
      // are formulas to plug in, not a scaling from one case.
      // Anchor: the default dials, 0° and 45°. The readout's theory value is −0.707 with the quantum rule and −0.500
      // with hidden instructions. 2 and 2.83 are the CHSH values of the Theory tab and of the four-angle test.
      why: {
        q: 'With the dials 45° apart, real pairs give E = −0.707; the hidden-instruction pairs give only −0.500. Why can no plan made at the source do as well?',
        options: [
          'Real pairs signal each other when measured; plan pairs cannot',
          'A plan must fix every answer before the dials are set',
          'This plan links the answers in a straight line with angle'
        ],
        answer: 1,
        because: [
          'No signal passes: each side stays a fair coin, about 50 % +1, whatever the far dial does. The link shows only when the two lists are compared.',
          'Yes. Each particle carries an answer for every angle, blind to the far dial. In the four-angle CHSH test any such list scores 2 at most; real pairs score 2.83.',
          'True of this plan: its straight line gives −0.500 at 45° where real pairs give −0.707. But the reason must hold for every possible plan.'
        ]
      },
      // Every readout row is a running count or an average over it: none is a result 4 s into a run.
      sweep: false,
      explore: { title: 'Linked particles' },
      level: 'Graduate',
      law: 'E(a, b) = −cos(a − b),  S = 2√2 > 2',
      text: 'A source sends out pairs of particles with linked spins. Alice and Bob each measure one along the angle on their dial and get +1 or −1. Each result alone is a coin toss. Together they agree and disagree in a pattern that no hidden instruction sheet can copy.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
        stands.push(at(g, new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.12, 20), dark), 0, 0.06, 0));
        stands.push(post(g, 0, 0.12, AY - 0.35, 0, 0.07, steel));
        var crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.36), PW.mat(C.violet, { emissive: 0.7, rough: 0.3 }));
        at(g, crystal, 0, AY, 0);
        text(g, 'Source: singlet pairs', 0, AY - 0.7, 0.4, 0.26, PW.css(C.violet));
        g.add(lineOf([-X_TO, AY, 0, -X_FROM, AY, 0, X_FROM, AY, 0, X_TO, AY, 0], C.steel, 0.4, true));
        labMid = text(g, 'E = …', 0, AY + 1.05, 0, 0.42);

        pointerA = analyser(g, -AX, 'Alice', C.white);
        pointerB = analyser(g, AX, 'Bob', C.white);
        labA = text(g, 'a = 0°', -AX, AY - 1.48, 0.3, 0.3);
        labB = text(g, 'b = 45°', AX, AY - 1.48, 0.3, 0.3);

        // CHSH settings marked on the dial rims.
        marks = new THREE.Group();
        var mk = PW.mat(C.mint, { emissive: 0.9 }), mg = new THREE.SphereGeometry(0.07, 10, 8);
        [[-AX, CH_A[0]], [-AX, CH_A[1]], [AX, CH_B[0]], [AX, CH_B[1]]].forEach(function (q) {
          at(marks, new THREE.Mesh(mg, mk), q[0] + Math.sin(q[1] * DEG) * DIAL_R, AY + Math.cos(q[1] * DEG) * DIAL_R, DIAL_Z + 0.02);
        });
        g.add(marks);

        parts = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xd9ccff }), 2 * NPAIR);
        parts.frustumCulled = false;
        g.add(parts);

        // Result tapes: newest pair on the right. Alice's row sits right above Bob's, so matches show at a glance.
        tape = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }), 3 * NTAPE);
        tape.frustumCulled = false;
        for (var i = 0; i < NTAPE; i++) {
          var x = (i - (NTAPE - 1) / 2) * TILE;
          m4.makeScale(TILE * 0.86, 0.28, 1); m4.setPosition(x, TAPE_Y, 0); tape.setMatrixAt(i, m4);
          m4.makeScale(TILE * 0.86, 0.28, 1); m4.setPosition(x, TAPE_Y - 0.34, 0); tape.setMatrixAt(NTAPE + i, m4);
          m4.makeScale(TILE * 0.86, 0.1, 1); m4.setPosition(x, TAPE_Y - 0.62, 0); tape.setMatrixAt(2 * NTAPE + i, m4);
          tape.setColorAt(i, colEmpty); tape.setColorAt(NTAPE + i, colEmpty); tape.setColorAt(2 * NTAPE + i, colEmpty);
        }
        g.add(tape);
        var xl = -(NTAPE / 2) * TILE - 0.55;
        text(g, 'Alice', xl, TAPE_Y, 0, 0.24);
        text(g, 'Bob', xl, TAPE_Y - 0.34, 0, 0.24);
        text(g, 'same?', xl, TAPE_Y - 0.64, 0, 0.18, PW.css(C.steel));
        text(g, 'newest', (NTAPE / 2) * TILE + 0.5, TAPE_Y - 0.17, 0, 0.18, PW.css(C.steel));
        text(g, 'amber = +1, blue = −1', 0, TAPE_Y + 0.42, 0, 0.2, PW.css(C.steel));
        // Voyage: what travels on. The source crystal and the two analyser boxes.
        this.anchors = { source: crystal, alice: cases[0], bob: cases[1] };
        this.voyageStands = stands;                           // voyage: only these need the ground

        built = true;
        var d0 = defaults(controls);
        reset(d0);
        for (i = 0; i < 90; i++) step(1 / 30, d0);                // still frame: pairs in flight, tapes filled
      },
      reset: reset,
      update: step,
      readoutCore: 2,
      readout: function () {
        var E, err, th, rows = [];
        var alone = ['Share of +1, each side alone', s.seen ? 'Alice ' + fmt(100 * s.aPlus / s.seen, 1) + ' %, Bob ' + fmt(100 * s.bPlus / s.seen, 1) + ' %' : '…'];
        var counted = ['Pairs counted', String(s.chsh ? s.pairs : s.nCur)];
        if (s.chsh) {
          th = theory((CH_A[0] - CH_B[0]) * DEG);
          E = chN[0] >= 2 ? chSum[0] / chN[0] : NaN;
          err = chN[0] >= 2 ? Math.sqrt((1 - E * E) / chN[0]) : 0;
          rows.push(['E(0°, 45°): measured / theory', (E === E ? fmt(E, 3) + ' ± ' + fmt(err, 3) : '…') + ' / ' + fmt(th, 3)]);
          rows.push(alone, counted);
          chshValue(chN, chSum, res);
          rows.push(['CHSH value S', res.ok ? fmt(res.S, 2) + ' ± ' + fmt(res.err, 2) : 'collecting…']);
          rows.push(['Verdict', !res.ok ? '…' : res.S - 2 * res.err > 2 ? 'above 2: no local instructions can do this'
            : res.S > 2 ? 'at or below 2, within the error' : 'at or below 2']);
        } else {
          th = theory((s.a - s.b) * DEG);
          E = s.nCur >= 2 ? s.sumCur / s.nCur : NaN;
          err = s.nCur >= 2 ? Math.sqrt((1 - E * E) / s.nCur) : 0;
          rows.push(['E at these angles: measured / theory', (E === E ? fmt(E, 3) + ' ± ' + fmt(err, 3) : '…') + ' / ' + fmt(th, 3)]);
          rows.push(alone, counted);
          rows.push(['CHSH value S', 'switch on the CHSH test']);
        }
        return rows;
      },
      // The graph's numbers. Plain mode: all pairs since the rule last changed, in 5° bins of |a − b|. CHSH mode: the four setting pairs.
      data: function () {
        var rows = [], i, k, d;
        if (s.chsh) {
          for (k = 0; k < 4; k++) {
            d = (CH_A[k >> 1] - CH_B[k & 1]) * DEG;
            rows.push([CH_A[k >> 1], CH_B[k & 1], chN[k], chSum[k], eQuantum(d), eLocal(d)]);
          }
          return { title: 'CHSH test: the four pairs of settings',
            cols: ['a (°)', 'b (°)', 'pairs', 'sum of the products A·B', 'E, quantum', 'E, hidden instructions'], rows: rows };
        }
        for (i = 0; i < NB; i++) {
          d = binN[i] > 0 ? binDeg[i] / binN[i] : 5 * i;
          rows.push([d, binN[i], binSum[i], eQuantum(d * DEG), eLocal(d * DEG)]);
        }
        return { title: 'Correlation against the angle between the dials',
          cols: ['mean |a − b| in the bin (°)', 'pairs', 'sum of the products A·B', 'E, quantum', 'E, hidden instructions'], rows: rows };
      },
      panel: {
        title: 'Correlation against angle',
        draw: function (ctx, w, h) {
          var i, x, y;
          if (!s.chsh) {
            var axs = PW.axes(ctx, w, h, { xmin: 0, xmax: 180, ymin: -1, ymax: 1,
              xLabel: 'angle between the dials |a − b| (°)', yLabel: 'correlation E', xTicks: 6, yTicks: 4 });
            var local = s.rule === 'local';
            PW.plotLine(ctx, axs, curveX, curveQ, PW.css(C.sky), local ? 1.2 : 2.6);
            PW.plotLine(ctx, axs, curveX, curveL, PW.css(C.coral), local ? 2.6 : 1.2);
            x = axs.X(Math.abs(s.a - s.b));
            ctx.strokeStyle = 'rgba(255,181,71,0.6)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x, axs.Y(-1)); ctx.lineTo(x, axs.Y(1)); ctx.stroke();
            for (i = 0; i < NB; i++) {
              if (binN[i] < 30) continue;
              y = binSum[i] / binN[i];
              errBar(ctx, axs, binDeg[i] / binN[i], y, Math.sqrt((1 - y * y) / binN[i]), -1, 1, PW.css(C.white));
              dot(ctx, axs.X(binDeg[i] / binN[i]), axs.Y(y), 2.6, PW.css(C.white), false);
            }
            legend(ctx, axs.X(8), axs.Y(0.86), [[PW.css(C.sky), 'quantum: −cos Δ'], [PW.css(C.coral), 'hidden instructions'], [PW.css(C.white), 'measured, ± 1σ']]);
            return;
          }
          // CHSH mode: a bar for S with the two limits, and the four correlations below it.
          chshValue(chN, chSum, res);
          var x0 = 40, x1 = w - 18, yb = Math.round(h * 0.2), bh = Math.max(12, Math.round(h * 0.13));
          var X = function (v) { return x0 + (x1 - x0) * clamp(v, 0, 3.2) / 3.2; };
          ctx.save();
          ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(139,151,184,0.2)';
          ctx.fillRect(x0, yb, x1 - x0, bh);
          if (res.ok) {
            ctx.fillStyle = PW.css(res.S - 2 * res.err > 2 ? C.mint : C.amber);
            ctx.fillRect(x0, yb, X(res.S) - x0, bh);
            ctx.strokeStyle = PW.css(C.white); ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(X(res.S - res.err), yb + bh / 2); ctx.lineTo(X(res.S + res.err), yb + bh / 2); ctx.stroke();
          }
          [[2, '2: local limit', C.coral], [2 * Math.SQRT2, '2√2: quantum', C.sky]].forEach(function (q, j) {
            ctx.strokeStyle = PW.css(q[2]); ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(X(q[0]), yb - 5); ctx.lineTo(X(q[0]), yb + bh + 5); ctx.stroke();
            ctx.fillStyle = PW.css(q[2]);
            ctx.textAlign = j ? 'left' : 'right';
            ctx.fillText(q[1], X(q[0]) + (j ? -6 : 6), yb - 13);
          });
          ctx.textAlign = 'center'; ctx.fillStyle = INK;
          for (i = 0; i <= 3; i++) ctx.fillText(String(i), X(i), yb + bh + 13);
          ctx.textAlign = 'left';
          ctx.fillText('S', x0 - 22, yb + bh / 2);
          var top = yb + bh + 34, bot = h - 22, mid = (top + bot) / 2, half = (bot - top) / 2, bw = (x1 - x0) / 4;
          ctx.strokeStyle = INK; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x0, mid); ctx.lineTo(x1, mid); ctx.stroke();
          ctx.textAlign = 'right';
          ctx.fillText('+1', x0 - 4, top); ctx.fillText('−1', x0 - 4, bot); ctx.fillText('E', x0 - 4, mid);
          ctx.textAlign = 'center';
          for (i = 0; i < 4; i++) {
            var cx = x0 + bw * (i + 0.5), th = theory((CH_A[i >> 1] - CH_B[i & 1]) * DEG);
            if (chN[i] >= 2) {
              var E = chSum[i] / chN[i];
              ctx.fillStyle = PW.css(E < 0 ? C.sky : C.amber);
              ctx.fillRect(cx - bw * 0.28, Math.min(mid, mid - E * half), bw * 0.56, Math.abs(E * half));
            }
            ctx.strokeStyle = PW.css(C.white); ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(cx - bw * 0.36, mid - th * half); ctx.lineTo(cx + bw * 0.36, mid - th * half); ctx.stroke();
            ctx.fillStyle = INK;
            ctx.fillText(CH_A[i >> 1] + '°, ' + CH_B[i & 1] + '°', cx, bot + 12);
          }
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`|\Psi^-\rangle = \frac{1}{\sqrt2}\Bigl(|{\uparrow\downarrow}\rangle - |{\downarrow\uparrow}\rangle\Bigr)`,
            note: 'The singlet: total spin zero. It has this same form along every axis.' },
          { tex: String.raw`E(\mathbf a, \mathbf b) = \langle\Psi^-|\,(\vec\sigma\cdot\mathbf a)\otimes(\vec\sigma\cdot\mathbf b)\,|\Psi^-\rangle = -\mathbf a\cdot\mathbf b = -\cos(a - b)`,
            note: 'The correlation: the average of the product of the two results.' },
          { tex: String.raw`P(\text{same}) = \sin^2\frac{a-b}{2},\qquad P(A = +1) = P(B = +1) = \tfrac12`,
            note: 'How often the results agree. Each side on its own is a fair coin.' },
          { tex: String.raw`S = E(a,b) - E(a,b') + E(a',b) + E(a',b'),\qquad |S| \le 2`,
            note: 'The CHSH inequality: the limit for any local hidden-variable account.' },
          { tex: String.raw`|S|_{\text{quantum}} \le 2\sqrt2 \approx 2.83`,
            note: "Tsirelson's bound: the most that quantum mechanics allows. The singlet reaches it." },
          { tex: String.raw`E_{\text{local}}(a,b) = -1 + \frac{2\,|a-b|}{\pi}`,
            note: 'The hidden-instruction rule used here: right at 0°, 90° and 180°, too weak in between.' }
        ],
        derive: [
          String.raw`The singlet has total spin zero, so a rotation cannot change it. Along any axis \( \mathbf u \) it reads \( (|{+\mathbf u}, {-\mathbf u}\rangle - |{-\mathbf u}, {+\mathbf u}\rangle)/\sqrt2 \). Equal dial settings therefore always give opposite results.`,
          String.raw`If Alice finds \( +1 \) along \( \mathbf a \), Bob's particle is in the state \( |{-\mathbf a}\rangle \). The Born rule from the Spin island gives Bob \( +1 \) along \( \mathbf b \) with probability \( \sin^2\tfrac{a-b}{2} \). So \( E = P(\text{same}) - P(\text{different}) = -\cos(a-b) \).`,
          String.raw`Now suppose each pair carries instructions \( \lambda \) that fix all four possible answers in advance, \( A, A', B, B' = \pm1 \), and that Alice's answer cannot depend on Bob's dial. Then \( A(B - B') + A'(B + B') = \pm 2 \), because one bracket is zero and the other is \( \pm 2 \).`,
          String.raw`Average over \( \lambda \), with any distribution that does not depend on the dials: \( |\langle AB\rangle - \langle AB'\rangle + \langle A'B\rangle + \langle A'B'\rangle| \le 2 \). This is the CHSH inequality.`,
          String.raw`Quantum mechanics, with \( a = 0^\circ,\ a' = 90^\circ,\ b = 45^\circ,\ b' = 135^\circ \): the four terms of \( S \) are each \( -\tfrac{1}{\sqrt2} \). So \( |S| = 2\sqrt2 > 2 \). No set of local instructions can produce these numbers.`,
          String.raw`Why not more than \( 2\sqrt2 \)? For operators with \( \hat A^2 = \hat A'^2 = \hat B^2 = \hat B'^2 = 1 \), \( \hat S^2 = 4 + [\hat A, \hat A'][\hat B, \hat B'] \). Each commutator has norm at most 2, so \( \hat S^2 \le 8 \).`,
          String.raw`No signalling: Bob's own results are \( \pm1 \) with probability \( \tfrac12 \) each, whatever Alice does. The pattern shows only when the two lists are brought together, at light speed or slower. What is ruled out is local realism. Faster-than-light messages are not allowed either way.`,
          String.raw`The local rule in the demo: each pair shares a hidden angle \( \lambda \), uniform on the circle, with \( A = \operatorname{sign}\cos(a-\lambda) \) and \( B = -\operatorname{sign}\cos(b-\lambda) \). It gives a straight line for \( E \) and exactly \( S = 2 \). Real tests mostly use photon polarisation, where the same pattern appears at half the angles.`
        ],
        tryIt: [
          'Set both dials to the same angle. Expected: the two tapes are exact opposites, tile by tile, and E = −1. Both rules do this.',
          'Set a = 0° and b = 45° with the quantum rule, then switch to hidden instructions. Expected: E settles near −0.71 with the quantum rule and near −0.50 with hidden instructions. The instructions fall short of the quantum link.',
          'Run the CHSH test at 200 pairs per second with the quantum rule, then with hidden instructions. Expected: S settles near 2.83 with the quantum rule, clearly above 2, and near 2.00 with hidden instructions, the local limit.',
          "Watch only Alice's lamps while you turn Bob's dial. Expected: nothing changes for her. Her lamps stay a fair coin, so Bob cannot send her a message this way."
        ],
        facts: [
          'John Bell published his theorem in 1964.',
          "Alain Aspect's experiments in 1982 switched the analyser settings while the photons were in flight.",
          'Tests that closed the main loopholes together followed in 2015, in Delft, Vienna and Boulder.',
          'The 2022 Nobel Prize in Physics went to Alain Aspect, John Clauser and Anton Zeilinger.'
        ],
        refs: [
          'Bell, Speakable and Unspeakable in Quantum Mechanics',
          'Sakurai and Napolitano, Modern Quantum Mechanics',
          'Nielsen and Chuang, Quantum Computation and Quantum Information'
        ],
        hood: {
          model: String.raw`No wave function is evolved: each pair is drawn from the outcome probabilities. Quantum rule (the singlet): Alice's result is a fair coin and Bob's equals it with probability \( \sin^2\!\big(\tfrac{a-b}{2}\big) \), which gives \( E = -\cos(a-b) \). Hidden-instruction rule: each pair carries one angle \( \lambda \), uniform on the circle, with \( A = \operatorname{sign}\cos(a-\lambda) \) and \( B = -\operatorname{sign}\cos(b-\lambda) \), which gives \( E = -1 + 2|a-b|/\pi \). The CHSH test draws \( a \in \{0^\circ, 90^\circ\} \) and \( b \in \{45^\circ, 135^\circ\} \) at random for every pair and forms \( S = |E_{00} - E_{01} + E_{10} + E_{11}| \).`,
          method: String.raw`Pairs leave at the chosen rate (12 per second by default; a typed value may run from 0.5 to 400) and take 0.42 s to reach the analysers. Up to 96 are in flight; beyond that a pair is counted at once. Dial angles are rounded to whole degrees. Both results are fixed when the pair is emitted, from the settings at that moment, and counted on arrival if the dials have not moved since. Moving a dial clears the count for the present angles; changing the rule clears everything. Random numbers come from Math.random. The still frame is 90 steps of 1/30 s.`,
          observables: String.raw`\( E \) is the mean of the products \( A\cdot B \) over the pairs counted at the present angles, with error \( \sqrt{(1-E^2)/n} \); it shows from 2 pairs on. \( S \) uses the four means, errors added in quadrature, and the verdict reads "above 2" only when \( S - 2\sigma > 2 \). The share of +1 on each side counts every pair since the rule or the test switch last changed. The graph bins all pairs by \( |a-b| \) in 5° bins and shows a bin once it holds 30 pairs, at its mean angle. The tapes keep the last 24 results.`,
          units: String.raw`Angles in degrees and results of ±1: nothing else carries a unit. The flight time, the 4.6 m from source to each analyser and the pair rate are drawn. Real tests mostly use photon polarisation, where the same two curves appear at half the angles.`,
          limits: String.raw`A perfect source and perfect detectors: every pair is detected, with no noise, no timing and no real distance. The detection, locality and freedom-of-choice loopholes therefore do not arise and cannot be explored here. Only one local model is offered; Bell's theorem covers all of them, which no simulation can show. The quantum rule is the singlet alone: no partial entanglement, no decoherence. With few pairs, a run under the hidden rule can exceed 2 by chance; the error bar is the guard.`,
          open: String.raw`Violations with the main loopholes closed together were reported in 2015, with electron spins (Hensen and co-workers) and with photons. Bell tests now certify devices: device-independent quantum key distribution was demonstrated in 2022, over short distances and at low rates, and making it practical is open. Whether gravity can entangle two masses, a proposed test of its quantum nature, has not been measured. The freedom-of-choice loophole can be pushed back, with settings taken from distant quasars, but not closed in principle.`,
          primary: [
            'Bell, Physics 1, 195 (1964)',
            'Clauser, Horne, Shimony and Holt, Physical Review Letters 23, 880 (1969)',
            'Aspect, Dalibard and Roger, Physical Review Letters 49, 1804 (1982)',
            'Hensen et al., Nature 526, 682 (2015)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 27. Quantum statistics ─────────────────────────
  (function () {
    var Y0 = 0.9, DY = 0.5;                    // height of level 0 and level spacing, m
    var SHELF_W = 4.6, SLOT_W = 1.15, PITCH = 0.21, RS = 0.095;
    var NMAX = 40, CAP = 40;
    var COLS = [2, 1, 3, 0, 4], ROWS = [1, 2, 0, 3];              // fill each slot from its centre outward
    var T_MAX = 6, TH_X = 5.1, TH_H = 3.5;
    var KIND = {
      fermi: { hex: C.sky, name: 'Fermions: one per slot at most', curve: 'Fermi–Dirac' },
      bose: { hex: C.amber, name: 'Bosons: any number per slot', curve: 'Bose–Einstein' },
      classical: { hex: C.mint, name: 'Classical particles', curve: 'Boltzmann' }
    };
    var KINDS = ['fermi', 'bose', 'classical'];

    // ── core:stats ── pure numbers, no three.js; tested in node
    var NL = 12, GS = 4, NS = NL * GS;         // levels, slots per level, single-particle states. ε_i = i·Δ, k_B = 1.
    // Mean number in one single-particle state, x = (ε − μ)/T.
    function occ(kind, x) {
      if (x > 700) return 0;
      if (kind === 'fermi') return 1 / (Math.exp(x) + 1);
      if (kind === 'bose') return 1 / Math.expm1(x);          // needs μ < ε, so x > 0
      return Math.exp(-x);
    }
    function totalN(kind, mu, T) {
      var s = 0;
      for (var i = 0; i < NL; i++) s += GS * occ(kind, (i - mu) / T);
      return s;
    }
    // Chemical potential that puts N particles on the ladder: Σ g·n(ε_i) = N. Bisection; closed form for Boltzmann.
    function solveMu(kind, N, T) {
      var i, lo, hi, mid;
      if (kind !== 'fermi' && kind !== 'bose') {
        var z1 = 0;
        for (i = 0; i < NL; i++) z1 += Math.exp(-i / T);
        return T * Math.log(N / (GS * z1));
      }
      lo = -(60 * T + 20);
      hi = kind === 'bose' ? 0 : NL + 60 * T + 20;            // bosons: μ stays below the lowest level
      for (i = 0; i < 200; i++) {
        mid = 0.5 * (lo + hi);
        if (mid <= lo || mid >= hi) break;
        if (totalN(kind, mid, T) < N) lo = mid; else hi = mid;
      }
      return lo;
    }
    // Canonical Monte Carlo on the 48 single-particle states (state s sits on level s >> 2); m[s] = occupation.
    // One move: pick a particle at random (so its state α is picked in proportion to m_α), pick a target state β at
    // random, and accept with probability min(1, r):
    //   classical  r = e^(−Δε/T)
    //   fermions   r = e^(−Δε/T) if β is empty, else 0            (Pauli blocking)
    //   bosons     r = e^(−Δε/T)·(m_β + 1)/m_α                    (bosonic enhancement)
    // Each rule obeys detailed balance for its own counting of states, so the chain samples the right ensemble.
    function mcInit(kind, N, m, where) {
      var j;
      for (j = 0; j < NS; j++) m[j] = 0;
      for (j = 0; j < N; j++) {
        var st = kind === 'fermi' ? j % NS : j % GS;         // fermions fill from the bottom, the others start cold
        m[st]++; where[j] = st;
      }
    }
    function mcMoves(kind, N, T, m, where, moves, rnd) {
      var done = 0;
      for (var k = 0; k < moves; k++) {
        var j = (rnd() * N) | 0, a = where[j], b = (rnd() * NS) | 0;
        if (b === a) continue;
        if (kind === 'fermi' && m[b] > 0) continue;
        var r = Math.exp(-((b >> 2) - (a >> 2)) / T);
        if (kind === 'bose') r *= (m[b] + 1) / m[a];
        if (r >= 1 || rnd() < r) { m[a]--; m[b]++; where[j] = b; done++; }
      }
      return done;
    }
    // Exact averages at fixed N (the canonical ensemble the Monte Carlo samples). Each level contributes a polynomial
    // in the particle number, Σ_n w(n)·xⁿ, with w(n) = C(4,n)·e^(−nε/T) for fermions, C(n+3,3)·e^(−nε/T) for bosons and
    // 4ⁿ/n!·e^(−nε/T) for classical particles. Z_N is the coefficient of x^N in the product over the levels, and
    // ⟨N_i⟩ = Σ_n n·w_i(n)·[product of the other levels]_(N−n) / Z_N. The weights are shifted by μ and rescaled level
    // by level to stay inside floating-point range; neither step changes an average. out[i] = mean number on level i.
    var CAN = 41, canW = [], canL = [], canR = [], canQ = new Float64Array(CAN);
    (function () {
      for (var i = 0; i <= NL; i++) { canW.push(new Float64Array(CAN)); canL.push(new Float64Array(CAN)); canR.push(new Float64Array(CAN)); }
    })();
    function polyMul(a, b, out, N) {
      for (var k = 0; k <= N; k++) {
        var sum = 0;
        for (var j = 0; j <= k; j++) sum += a[j] * b[k - j];
        out[k] = sum;
      }
    }
    function canonical(kind, N, T, mu, out) {
      var i, n, w, c, top;
      N = Math.min(N, CAN - 1);
      for (i = 0; i < NL; i++) {
        w = canW[i]; c = 0; top = -Infinity;
        for (n = 0; n <= N; n++) {
          if (kind === 'fermi' && n > GS) { w[n] = -Infinity; continue; }
          if (n > 0) c += Math.log((kind === 'fermi' ? GS - n + 1 : kind === 'bose' ? n + GS - 1 : GS) / n);
          w[n] = c - n * (i - mu) / T;                         // log weight
          if (w[n] > top) top = w[n];
        }
        for (n = 0; n <= N; n++) w[n] = Math.exp(w[n] - top);
      }
      for (n = 0; n <= N; n++) { canL[0][n] = n === 0 ? 1 : 0; canR[NL][n] = n === 0 ? 1 : 0; }
      for (i = 0; i < NL; i++) polyMul(canL[i], canW[i], canL[i + 1], N);
      for (i = NL - 1; i >= 0; i--) polyMul(canR[i + 1], canW[i], canR[i], N);
      var Z = canL[NL][N];
      for (i = 0; i < NL; i++) {
        polyMul(canL[i], canR[i + 1], canQ, N);
        var sum = 0;
        for (n = 1; n <= N; n++) sum += n * canW[i][n] * canQ[N - n];
        out[i] = sum / Z;
      }
      return out;
    }
    // ── end core:stats ──

    // Animation: the Monte Carlo above runs all the time (a fast burst after every change of the controls, then about
    // 30 tries per particle per second). Every 0.4 s the spheres are matched to the current occupation numbers with as
    // little motion as possible and eased to their places. Identical particles carry no name tags, so only the
    // occupation numbers mean anything.
    var m = new Int32Array(NS), where = new Int32Array(NMAX + 8);
    var sSt = new Int16Array(NMAX), sK = new Int16Array(NMAX);
    var px = new Float32Array(NMAX), py = new Float32Array(NMAX), pz = new Float32Array(NMAX);
    var tx = new Float32Array(NMAX), ty = new Float32Array(NMAX), tz = new Float32Array(NMAX);
    var used = new Uint8Array(NS * CAP), vac = new Int32Array(NMAX), freeIdx = new Int32Array(NMAX);
    var lvlSum = new Float64Array(NL), lvlNow = new Float64Array(NL), lvlExact = new Float64Array(NL);
    var s = { kind: '', N: 0, T: 0, mu: 0, muAll: { fermi: 0, bose: 0, classical: 0 }, n0slot: 0, n0th: 0, eth: 0, eF: 0,
      burn: 0, acc: 0, snap: 0, avgT: 0, n0Sum: 0, eSum: 0, n0Now: 0, eNow: 0, ghost: false };
    var built = false;
    var balls, muCone, muLabel, fermiBar, fermiLabel, kindLabel, fill, tLabel;
    var G_DASH = 0.1, G_GAP = 0.06, G_MAX = 48, G_Z = 0.52;   // the old model's ghost: dashed bars under the shelves
    var realBars, ghostBars, ghostLabel, heatOut = { t: 0, share: 0, note: '' };
    var m4 = new THREE.Matrix4();
    var curveX = new Float32Array(111), curveY = new Float32Array(111), lvlX = new Float32Array(NL), lvlY = new Float32Array(NL);
    (function () { var i; for (i = 0; i <= 110; i++) curveX[i] = i / 10; for (i = 0; i < NL; i++) lvlX[i] = i; })();

    var controls = [
      { key: 'kind', label: 'Kind of particle', lvl: 1, type: 'select', value: 'fermi', options: [
        { value: 'fermi', label: 'Fermions' }, { value: 'bose', label: 'Bosons' }, { value: 'classical', label: 'Classical' }] },
      { key: 'T', label: 'Temperature', lvl: 1, min: 0.05, max: 6, hardMin: 0.02, hardMax: 50, step: 0.05, value: 1, unit: 'Δ/k' },
      { key: 'N', label: 'Number of particles', lvl: 2, min: 4, max: 40, hardMin: 1, step: 1, value: 20, unit: '' },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1, when: { kind: ['fermi', 'bose'] } }
    ];

    function slotPos(st, k, j) {
      var layer = Math.floor(k / 20), r = k % 20;
      tx[j] = ((st & 3) - 1.5) * SLOT_W + (COLS[r % 5] - 2) * PITCH;
      ty[j] = Y0 + (st >> 2) * DY + 0.02 + RS + layer * 2 * RS;
      tz[j] = 0.315 - ROWS[Math.floor(r / 5)] * PITCH;
    }
    // Match spheres to the occupation numbers: a sphere keeps its seat if the seat still exists; the rest move to the
    // nearest open seats.
    function retarget() {
      var j, st, k, nf = 0, nv = 0, best, bd, d, q;
      used.fill(0);
      for (j = 0; j < s.N; j++) {
        st = sSt[j]; k = sK[j];
        if (st >= 0 && k < m[st] && k < CAP && !used[st * CAP + k]) used[st * CAP + k] = 1;
        else freeIdx[nf++] = j;
      }
      for (st = 0; st < NS && nv < nf; st++) {
        for (k = 0; k < m[st] && k < CAP && nv < nf; k++) if (!used[st * CAP + k]) vac[nv++] = st * CAP + k;
      }
      for (q = 0; q < nf; q++) {
        j = freeIdx[q]; best = -1; bd = 1e9;
        for (k = 0; k < nv; k++) {
          if (vac[k] < 0) continue;
          d = sSt[j] < 0 ? 0 : Math.abs((Math.floor(vac[k] / CAP) >> 2) - (sSt[j] >> 2));
          if (d < bd) { bd = d; best = k; }
        }
        if (best < 0) continue;
        var fresh = sSt[j] < 0;
        sSt[j] = Math.floor(vac[best] / CAP); sK[j] = vac[best] % CAP;
        vac[best] = -1;
        slotPos(sSt[j], sK[j], j);
        if (fresh) { px[j] = tx[j]; py[j] = ty[j]; pz[j] = tz[j]; }
      }
    }
    function measure() {
      var i, n0 = 0, e = 0;
      for (i = 0; i < NL; i++) lvlNow[i] = 0;
      for (i = 0; i < NS; i++) lvlNow[i >> 2] += m[i];
      for (i = 0; i < NL; i++) e += i * lvlNow[i];
      n0 = lvlNow[0];
      s.n0Now = n0 / s.N; s.eNow = e / s.N;
    }
    function theory() {
      var i, e = 0;
      for (i = 0; i < KINDS.length; i++) s.muAll[KINDS[i]] = solveMu(KINDS[i], s.N, s.T);
      s.mu = s.muAll[s.kind];
      // The readout quotes exact fixed-N averages, the ensemble the spheres sample. The graph shows the textbook
      // (grand-canonical) curves; the two differ by terms of order 1/N.
      canonical(s.kind, s.N, s.T, s.mu, lvlExact);
      for (i = 0; i < NL; i++) e += i * lvlExact[i];
      s.n0slot = lvlExact[0] / GS;
      s.n0th = lvlExact[0] / s.N;
      s.eth = e / s.N;
      s.eF = s.N % GS === 0 ? s.N / GS - 0.5 : Math.ceil(s.N / GS) - 1;   // μ at T = 0 for fermions
    }
    function clearAverages() {
      s.avgT = 0; s.n0Sum = 0; s.eSum = 0;
      for (var i = 0; i < NL; i++) lvlSum[i] = 0;
    }
    function statics() {
      var k = KIND[s.kind], y = Y0 + clamp(s.mu, -1.3, NL - 0.4) * DY;
      balls.material.color.setHex(k.hex);
      balls.material.emissive.setHex(k.hex);
      balls.count = s.N;
      setText(kindLabel, k.name);
      muCone.position.y = y;
      muLabel.position.y = y;
      setText(muLabel, 'μ = ' + fmt(s.mu, 2) + ' Δ' + (s.mu < -1.3 ? ' ↓' : s.mu > NL - 0.4 ? ' ↑' : ''));
      fermiBar.visible = fermiLabel.visible = s.kind === 'fermi';
      fermiBar.position.y = Y0 + s.eF * DY;
      fermiLabel.position.y = Y0 + s.eF * DY + 0.2;
      var hgt = Math.max(0.02, TH_H * clamp(s.T / T_MAX, 0, 1));
      fill.scale.y = hgt;
      fill.position.y = Y0 + hgt / 2;
      setText(tLabel, 'T = ' + fmt(s.T, 2) + ' Δ/k');
      ghostDraw();
    }
    // The old model's ghost (island 8, the classical gas). Under each shelf, from its left end, two bars whose length is
    // the share of the N particles on that level, the whole shelf standing for all of them: solid in the kind's colour
    // for the real particles (the exact fixed-N average), dashed in paper for Boltzmann's e^(−ε/T)/Σe^(−ε/T) at the same
    // T and N. Rewritten only when a setting changes; hidden, and not touched, while the toggle is off.
    function ghostDraw() {
      var on = s.ghost, i, n = 0, len, x, d, y;
      realBars.visible = ghostBars.visible = ghostLabel.visible = on;
      if (!on) return;
      realBars.material.color.setHex(KIND[s.kind].hex);
      for (i = 0; i < NL; i++) {
        y = Y0 + i * DY;
        len = Math.max(1e-4, SHELF_W * clamp(lvlExact[i] / s.N, 0, 1));
        m4.makeScale(len, 1, 1);
        m4.setPosition(-SHELF_W / 2 + len / 2, y - 0.065, G_Z);
        realBars.setMatrixAt(i, m4);
        len = SHELF_W * clamp(GS * occ('classical', (i - s.muAll.classical) / s.T) / s.N, 0, 1);
        for (x = 0; x < len - 0.004 && n < G_MAX; x += G_DASH + G_GAP) {
          d = Math.min(G_DASH, len - x);
          m4.makeScale(d / G_DASH, 1, 1);
          m4.setPosition(-SHELF_W / 2 + x + d / 2, y - 0.125, G_Z);
          ghostBars.setMatrixAt(n++, m4);
        }
      }
      ghostBars.count = n;
      realBars.instanceMatrix.needsUpdate = true;
      ghostBars.instanceMatrix.needsUpdate = true;
    }
    // Lowest level: how much longer the ghost's dashed bar (Boltzmann's share) is than the solid one (the exact
    // fixed-N share), as a fraction. The same two numbers ghostDraw() turns into bar lengths.
    function ghostGap() { return GS * occ('classical', -s.muAll.classical / s.T) / lvlExact[0] - 1; }
    // The same gap for N fermions at temperature T, whatever the controls say (the task asks whether one particle more
    // could still pass). Infinity beyond the island's 40 particles.
    // "Within 10 %" as the task's note prints the gap, to one decimal: 10.0 % passes, 10.1 % does not.
    function ghostNear(g) { return Math.abs(g) < 0.1005; }
    var gapTmp = new Float64Array(NL);
    function ghostGapAt(N, T) {
      if (N > NMAX) return Infinity;
      canonical('fermi', N, T, solveMu('fermi', N, T), gapTmp);
      return GS * occ('classical', -solveMu('classical', N, T) / T) / gapTmp[0] - 1;
    }
    function draw(dt) {
      var f = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;
      for (var j = 0; j < s.N; j++) {
        px[j] += (tx[j] - px[j]) * f; py[j] += (ty[j] - py[j]) * f; pz[j] += (tz[j] - pz[j]) * f;
        m4.makeTranslation(px[j], py[j], pz[j]);
        balls.setMatrixAt(j, m4);
      }
      balls.instanceMatrix.needsUpdate = true;
    }
    // Apply the controls. Returns true if anything changed.
    function sync(p, force) {
      var kind = KIND[p.kind] ? p.kind : 'fermi';
      var N = clamp(Math.round(num(p.N, 20)), 1, NMAX), T = clamp(num(p.T, 1), 0.02, 50), j;
      var gh = !!p.ghost && kind !== 'classical';             // for classical particles the ghost is the model itself
      if (!force && kind === s.kind && N === s.N && T === s.T) {
        if (gh !== s.ghost) { s.ghost = gh; ghostDraw(); }
        return false;
      }
      s.ghost = gh;
      var fresh = force || kind !== s.kind || N !== s.N;
      if (fresh) {
        for (j = force ? 0 : Math.min(s.N, N); j < NMAX; j++) sSt[j] = -1;
        s.kind = kind; s.N = N;
        mcInit(kind, N, m, where);
      }
      s.T = T;
      s.burn = 400; s.snap = 0; s.acc = 0;
      theory();
      clearAverages();
      measure();
      statics();
      return true;
    }
    function reset(p) {
      if (!built) return;
      sync(p, true);
      // Start from equilibrium, so the still frame already shows the right picture.
      mcMoves(s.kind, s.N, s.T, m, where, 400 * s.N, Math.random);
      s.burn = 0;
      measure();
      retarget();
      for (var j = 0; j < s.N; j++) { px[j] = tx[j]; py[j] = ty[j]; pz[j] = tz[j]; }
      draw(0);
    }

    PW.addStation({
      n: 27,
      title: 'Quantum statistics',
      tagline: 'Share a state, or refuse',
      hook: 'Some particles share a seat, others refuse. What happens when it gets cold?',
      quest: [
        { ask: 'Keep Fermions and slide Temperature all the way down.',
          done: function () { return s.kind === 'fermi' && s.T <= 0.2 && s.burn <= 0; },
          win: 'These particles refuse to share. Even ice-cold they stay stacked up, one to a slot.' },
        { ask: 'Stay cold and switch the kind to Bosons.',
          done: function () { return s.kind === 'bose' && s.T <= 0.2 && s.burn <= 0 && s.n0Now >= 0.9; },
          win: 'Bosons like company. Cold, they all pile into the lowest level together.' }
      ],
      bet: {
        options: ['All pile at the bottom', 'All stay spread out', 'Sharers pile, refusers stack up'],
        right: 2,
        miss: 'Many expect cold to settle every particle on the lowest level. Only sharers do that; refusers stack up one per slot, even ice-cold.'
      },
      notYet: 'Nothing here says what refusing to share does inside an atom, where electrons are the refusers.',
      notYetAt: 30,
      tasks: [
        // 1. Anchor and scale. Cold fermions fill the lowest level's 4 slots and no more, so its share is 4/N:
        // 0.20 at N = 20 (the readout's "expected"), then 0.10 at 40, 0.40 at 10, 0.50 at 8 (exact fixed-N values).
        { text: 'Fermions at 0.05 Δ/k: with 20 particles, the share in the lowest level reads 0.20. Change only the number of particles, as below: what share now?',
          hint: 'Count slots. How many fermions can the lowest level hold, whatever the number of particles?',
          guess: { tol: 0.1,
                   from: { kind: 'fermi', T: 0.05, N: 20 },
                   value: function () { return s.kind === 'fermi' ? s.n0th : null; },
                   then: [{ kind: 'fermi', T: 0.05, N: 40 }, { kind: 'fermi', T: 0.05, N: 10 }, { kind: 'fermi', T: 0.05, N: 8 }],
                   how: 'The lowest level has 4 slots, one fermion each: 4 particles at most. The share is 4 over the number: 4/40 = 0.10, 4/10 = 0.40, 4/8 = 0.50.',
                   wrong: [
                     { value: function () { return 4 / 20; },
                       say: 'That keeps the share at 0.20. The lowest level is full with 4 fermions: with another number of particles, 4 is another share.' },
                     { value: function () { return (4 / 20) * s.N / 20; },
                       say: 'That scales the share with the number of particles. The lowest level holds 4 whatever the number: the share goes the other way.' }
                   ] } },
        // 2. Boundary: how crowded can fermions be before the old model (the classical gas of island 8) fails, however
        // hot? Criterion: in the lowest level the dashed bar within 10 % of the solid one. Swept with this island's own
        // solveMu and canonical over every slider step (N 4 to 40, T 0.05 to 6: 4,440 set-ups): 114 pass, all with
        // N ≤ 6: N = 4 from T = 2.95 up, N = 5 from 4.25, N = 6 from 5.55 (5.50 reads 10.0 % and passes too: 11 set-ups). N = 7 is 11.2 % off at T = 6,
        // N = 8 13.1 %; the gap falls steadily with T. So the largest number is 6, and it needs the top of the slider.
        // The task asks for the largest number, not for any set-up that passes: Try-it 3 hands over N = 4, T = 6, and
        // N = 4 also passes at T ≤ 0.30, where both models just fill the 4 slots. The limit of 6 Δ/k is stated because a
        // typed temperature goes to 50, where the short ladder fills evenly and even 20 particles pass (4.5 % at T = 50).
        // At the default (N = 20, T = 1) the dashed bar is 219 % too long.
        { text: 'Fermions, "Show the old model" ticked, 6 Δ/k at most. Find the largest number of particles whose lowest dashed bar comes within 10 % of the solid bar.',
          hint: 'Fewer particles and more heat bring the two bars together. For each number of particles, try the hottest setting first.',
          done: function () { return s.kind === 'fermi' && s.ghost && s.T <= 6 && ghostNear(ghostGap()) && !ghostNear(ghostGapAt(s.N + 1, 6)); },
          none: function () {
            if (s.kind !== 'fermi') return 'This task is about fermions: set Kind of particle to Fermions.';
            if (!s.ghost) return 'Tick "Show the old model" to see the dashed bars.';
            if (s.T > 6) return 'This task stops at 6 Δ/k: bring Temperature back down.';
            var g = ghostGap();
            if (!ghostNear(g)) return 'Lowest level: the dashed bar is ' + PW.fmt(100 * g, g < 0.2 ? 1 : 0) + ' % longer than the solid one.';
            return ghostNear(ghostGapAt(s.N + 1, 6)) ? 'Within 10 % with ' + s.N + ' particles. A larger number can still do it: try one more.' : null;
          },
          at: { kind: 'fermi', N: 6, T: 6, ghost: true },
          say: 'Six fermions in 48 slots, near the top of the slider: with seven the old model stays 11 % off. Even a thin, hot crowd feels the rule.' }
      ],
      // Anchor: T = 0.05 Δ/k and the default 20 particles. Fermions: levels 0 to 4Δ hold 4 each; bosons: share 1.00.
      why: {
        q: 'At 0.05 Δ/k, 20 fermions stay stacked up to the level at 4Δ, while 20 bosons all drop into the lowest level. What stops the fermions from dropping too?',
        options: [
          'Fermions push each other away, like equal charges',
          'A state with two fermions in one slot cancels to zero',
          'The lowest level has only four slots'
        ],
        answer: 1,
        because: [
          'No force acts here: the model has no interactions at all. The rule lies in how states are counted, not in a push.',
          'Yes. Swapping two identical fermions flips the sign of their wave. With both in one slot the swap changes nothing, so the wave equals minus itself: zero.',
          'True, but the same four slots hold all 20 bosons. What counts is the rule that a slot takes one fermion at most.'
        ]
      },
      explore: { title: 'Crowds of particles' },
      level: 'Graduate',
      law: 'n(ε) = 1 / (e^((ε−μ)/kT) ± 1)',
      text: 'Twelve energy levels, four slots on each. Fermions refuse to share a slot, so when cold they fill the ladder from the bottom into a sea with a sharp edge. Bosons like company and pile into the lowest level. Hot and sparse, both behave like ordinary classical particles.',
      controls: controls,
      ghost: {
        of: 8,
        text: 'Pale dashed bars: the share of particles on each level in the classical gas of Heat, with no rule about sharing. Solid bars: the real shares. Hot and sparse they match; cold and crowded they part.'
      },
      tools: {
        // Thermometer and shares: the share of the particles that sit above the lowest level (exact fixed-N average).
        heat: function (p) {
          var T = built && s.N ? s.T : clamp(num(p && p.T, 1), 0.02, 50);
          heatOut.t = clamp((T - 0.05) / 5.95, 0, 1);
          if (built && s.N) {
            heatOut.share = clamp(1 - s.n0th, 0, 1);
            heatOut.note = PW.fmt(T, 2) + ' Δ/k · ' + PW.fmt(100 * heatOut.share, 0) + ' % above the lowest level';
          } else {
            heatOut.share = null;
            heatOut.note = PW.fmt(T, 2) + ' Δ/k';
          }
          return heatOut;
        }
      },
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
        var slate = PW.mat(C.slate, { rough: 0.7, emissive: 0.1 }), i, y;
        var base = at(g, box(SHELF_W + 0.9, 0.3, 1.5, dark), 0, 0.15, 0);
        var top = Y0 + (NL - 1) * DY + 0.45;
        var upright = at(g, box(0.1, top - 0.3, 0.14, steel), -SHELF_W / 2 - 0.08, (top + 0.3) / 2, -0.5);
        at(g, box(0.1, top - 0.3, 0.14, steel), SHELF_W / 2 + 0.08, (top + 0.3) / 2, -0.5);

        var shelves = new THREE.InstancedMesh(new THREE.BoxGeometry(SHELF_W, 0.04, 0.98), slate, NL);
        var ticks = [];
        for (i = 0; i < NL; i++) {
          y = Y0 + i * DY;
          m4.makeTranslation(0, y, 0);
          shelves.setMatrixAt(i, m4);
          for (var d = -2; d <= 2; d++) ticks.push(d * SLOT_W, y + 0.02, 0.49, d * SLOT_W, y + 0.16, 0.49);
          ticks.push(-SHELF_W / 2 - 0.55, y, 0, -SHELF_W / 2 - 0.35, y, 0);
          if (i % 2 === 0) text(g, i === 0 ? '0' : i + 'Δ', -SHELF_W / 2 - 0.9, y, 0, 0.22, PW.css(C.steel));
        }
        shelves.frustumCulled = false;
        g.add(shelves);
        g.add(lineOf(ticks, C.steel, 0.8, true));
        g.add(lineOf([-SHELF_W / 2 - 0.45, Y0 - 0.2, 0, -SHELF_W / 2 - 0.45, top, 0], C.steel, 0.8, false));
        text(g, 'energy ε', -SHELF_W / 2 - 0.75, top + 0.3, 0, 0.26, PW.css(C.steel));
        text(g, '4 slots on each level', 0, Y0 - 0.38, 0.8, 0.22, PW.css(C.steel));

        balls = new THREE.InstancedMesh(new THREE.SphereGeometry(RS, 14, 10), PW.mat(C.sky, { emissive: 0.55, rough: 0.45 }), NMAX);
        balls.frustumCulled = false;
        g.add(balls);

        var cg = new THREE.ConeGeometry(0.12, 0.34, 14);
        cg.rotateZ(Math.PI / 2);                                  // tip points at the ladder (−X)
        muCone = at(g, new THREE.Mesh(cg, PW.mat(C.white, { emissive: 0.9 })), SHELF_W / 2 + 0.42, Y0, 0);
        muLabel = text(g, 'μ', SHELF_W / 2 + 1.55, Y0, 0, 0.26);
        fermiBar = at(g, box(SHELF_W + 0.3, 0.025, 1.06, PW.mat(C.coral, { emissive: 0.9, opacity: 0.75 })), 0, Y0, 0);
        fermiLabel = text(g, 'Fermi level', -SHELF_W / 2 - 2.0, Y0, 0, 0.24, PW.css(C.coral));
        kindLabel = text(g, '', 0, top + 0.75, 0, 0.36);

        // Thermometer.
        var thermo = at(g, box(0.34, TH_H + 0.2, 0.16, dark), TH_X, Y0 + TH_H / 2, 0);
        fill = at(g, box(0.2, 1, 0.22, PW.mat(C.coral, { emissive: 0.8 })), TH_X, Y0 + 0.5, 0);
        [0, 3, 6].forEach(function (v) {
          at(g, box(0.5, 0.025, 0.24, PW.mat(C.white, { emissive: 0.8 })), TH_X, Y0 + TH_H * v / T_MAX, 0);
          text(g, String(v), TH_X + 0.45, Y0 + TH_H * v / T_MAX, 0, 0.22, PW.css(C.steel));
        });
        tLabel = text(g, 'T', TH_X - 0.1, Y0 + TH_H + 0.5, 0, 0.26);
        var thermoPost = post(g, TH_X, 0, Y0 - 0.1, 0, 0.06, steel);
        // The old model's ghost and the real shares it is read against: two draw calls, hidden until asked for.
        realBars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.035, 0.02), new THREE.MeshBasicMaterial({ color: C.sky }), NL);
        ghostBars = new THREE.InstancedMesh(new THREE.BoxGeometry(G_DASH, 0.03, 0.02),
          new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.8 }), G_MAX);
        realBars.frustumCulled = ghostBars.frustumCulled = false;
        realBars.visible = ghostBars.visible = false;
        g.add(realBars); g.add(ghostBars);
        ghostLabel = text(g, 'dashed: classical gas', 0, Y0 - 0.68, 0.8, 0.22, PW.css(C.paper));
        ghostLabel.visible = false;
        // Voyage: what travels on. The particles and shelves are instanced, so the solid things stand in:
        // the thermometer, the μ marker, a ladder upright, and the Fermi level when it is shown.
        this.anchors = function () {
          var a = { thermometer: thermo, muMarker: muCone, upright: upright };
          if (fermiBar.visible) a.fermiLevel = fermiBar;
          return a;
        };
        this.voyageStands = [base, thermoPost];               // voyage: only these need the ground

        built = true;
        reset(defaults(controls));
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        sync(p, false);
        if (s.burn > 0) {
          var sweeps = Math.min(s.burn, 20);
          mcMoves(s.kind, s.N, s.T, m, where, sweeps * s.N, Math.random);
          s.burn -= sweeps;
          if (s.burn <= 0) clearAverages();
        } else {
          s.acc += 30 * s.N * dt;
          var moves = Math.floor(s.acc);
          s.acc -= moves;
          mcMoves(s.kind, s.N, s.T, m, where, moves, Math.random);
        }
        measure();
        if (s.burn <= 0) {
          s.avgT += dt; s.n0Sum += s.n0Now * dt; s.eSum += s.eNow * dt;
          for (var i = 0; i < NL; i++) lvlSum[i] += lvlNow[i] * dt;
        }
        s.snap -= dt;
        if (s.snap <= 0) { s.snap = s.burn > 0 ? 0.1 : 0.4; retarget(); }
        draw(dt);
      },
      readoutCore: 2,
      readout: function () {
        var ok = s.avgT > 1;
        var note = s.n0slot < 0.05 ? ': far below 1, the classical limit' : s.n0slot < 0.3 ? ': well below 1, nearly classical'
          : s.kind === 'classical' ? ': not small, real particles would not be classical here' : ': not small, quantum statistics matter';
        var rows = [
          ['Share in the lowest level N₀/N', 'expected ' + fmt(s.n0th, 2) + ', counted ' + (ok ? fmt(s.n0Sum / s.avgT, 2) : '…')],
          ['Lowest level, particles per slot', fmt(s.n0slot, 2) + note],
          ['Mean energy per particle', 'expected ' + fmt(s.eth, 2) + ' Δ, counted ' + (ok ? fmt(s.eSum / s.avgT, 2) + ' Δ' : '…')],
          ['Chemical potential μ', fmt(s.mu, 2) + ' Δ']
        ];
        if (s.kind === 'fermi') rows.push(['Fermi level (μ at T = 0)', fmt(s.eF, 1) + ' Δ']);
        return rows;
      },
      // The graph's numbers, level by level: the three textbook curves at their own μ, the exact fixed-N value and the count.
      data: function () {
        var rows = [], i;
        for (i = 0; i < NL; i++) {
          rows.push([i,
            Math.min(occ('fermi', (i - s.muAll.fermi) / s.T), 1e6),
            Math.min(occ('bose', (i - s.muAll.bose) / s.T), 1e6),
            Math.min(occ('classical', (i - s.muAll.classical) / s.T), 1e6),
            lvlExact[i] / GS,
            (s.avgT > 0 ? lvlSum[i] / s.avgT : lvlNow[i]) / GS]);
        }
        return { title: 'Mean occupation of one slot, for N = ' + s.N + ' at T = ' + fmt(s.T, 2) + ' Δ/k',
          cols: ['level energy (Δ)', 'Fermi–Dirac', 'Bose–Einstein', 'Boltzmann', 'exact at fixed N, chosen kind', 'counted, chosen kind'], rows: rows };
      },
      panel: {
        title: 'Mean occupation of one slot',
        draw: function (ctx, w, h) {
          var i, k, mu, ymax = 1.2, kd;
          for (k = 0; k < 3; k++) ymax = Math.max(ymax, 1.12 * occ(KINDS[k], -s.muAll[KINDS[k]] / s.T));
          ymax = ymax > 1.2 ? Math.ceil(ymax) : 1.2;
          var axs = PW.axes(ctx, w, h, { xmin: 0, xmax: 11, ymin: 0, ymax: ymax,
            xLabel: 'energy ε (Δ)', yLabel: 'particles per slot', xTicks: 11, yTicks: 4 });
          for (k = 0; k < 3; k++) {
            kd = KINDS[k]; mu = s.muAll[kd];
            for (i = 0; i <= 110; i++) curveY[i] = Math.min(occ(kd, (curveX[i] - mu) / s.T), 1e6);
            if (s.ghost && kd === 'classical') {              // the old model's ghost takes the place of the thin mint curve
              ctx.save();
              ctx.setLineDash([6, 4]); ctx.lineWidth = 1.6; ctx.globalAlpha = 0.85; ctx.strokeStyle = PW.css(C.paper);
              ctx.beginPath();
              for (i = 0; i <= 110; i++) {
                if (i) ctx.lineTo(axs.X(curveX[i]), axs.Y(Math.min(curveY[i], ymax)));
                else ctx.moveTo(axs.X(curveX[i]), axs.Y(Math.min(curveY[i], ymax)));
              }
              ctx.stroke();
              ctx.restore();
            } else if (kd === 'classical') {
              // Boltzmann dotted: under blue-yellow colour blindness its mint merges with the sky of Fermi–Dirac.
              dashLine(ctx, axs, curveX, curveY, PW.css(KIND[kd].hex), kd === s.kind ? 2.8 : 1.4, [2, 3]);
            } else PW.plotLine(ctx, axs, curveX, curveY, PW.css(KIND[kd].hex), kd === s.kind ? 2.8 : 1.1);
          }
          for (i = 0; i < NL; i++) lvlY[i] = occ(s.kind, (i - s.mu) / s.T);
          PW.plotDots(ctx, axs, lvlX, lvlY, PW.css(KIND[s.kind].hex), 3.2);
          if (s.avgT > 1) {
            for (i = 0; i < NL; i++) {
              var v = lvlSum[i] / s.avgT / GS;
              if (v <= ymax) dot(ctx, axs.X(i), axs.Y(v), 4.5, PW.css(C.white), true);
            }
          }
          legend(ctx, axs.X(6.2), axs.Y(ymax * 0.93), [[PW.css(C.sky), 'Fermi–Dirac'], [PW.css(C.amber), 'Bose–Einstein'],
            s.ghost ? [PW.css(C.paper), 'Boltzmann (old model)', [6, 4]] : [PW.css(C.mint), 'Boltzmann', [2, 3]],
            [PW.css(C.white), 'rings: the spheres, averaged']]);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\psi(x_2, x_1) = \pm\,\psi(x_1, x_2)`,
            note: 'Swapping two identical particles leaves the state alone (bosons, +) or flips its sign (fermions, −).' },
          { tex: String.raw`\mathcal Z_\varepsilon = \sum_n e^{-n(\varepsilon-\mu)/kT} = \begin{cases} 1 + e^{-(\varepsilon-\mu)/kT} & \text{fermions, } n = 0, 1\\[4pt] \bigl(1 - e^{-(\varepsilon-\mu)/kT}\bigr)^{-1} & \text{bosons, } n = 0, 1, 2, \dots \end{cases}`,
            note: 'The grand partition function of one single-particle state: a sum over how many particles sit in it.' },
          { tex: String.raw`\langle n\rangle = \frac{1}{e^{(\varepsilon-\mu)/kT} \pm 1}`,
            note: 'Mean occupation: plus for fermions (Fermi–Dirac), minus for bosons (Bose–Einstein).' },
          { tex: String.raw`\langle n\rangle \to e^{-(\varepsilon-\mu)/kT} \quad\text{when}\quad \frac{N}{V}\,\lambda^3 \ll 1,\qquad \lambda = \frac{h}{\sqrt{2\pi m kT}}`,
            note: 'Classical limit: few particles per state. The thermal de Broglie wavelength is then much shorter than the gap between particles.' },
          { tex: String.raw`\varepsilon_F = \frac{\hbar^2}{2m}\left(3\pi^2\,\frac{N}{V}\right)^{2/3}`,
            note: 'Fermi energy of a gas of N spin-½ particles in a volume V: the top of the filled sea at T = 0.' },
          { tex: String.raw`kT_c = \frac{2\pi\hbar^2}{m}\left(\frac{N/V}{\zeta(3/2)}\right)^{2/3},\qquad \zeta(3/2) \approx 2.612`,
            note: 'Below this temperature a gas of bosons in three dimensions starts to pile into its lowest state.' }
        ],
        derive: [
          String.raw`Identical particles cannot be told apart, so a swap must leave every probability unchanged: \( |\psi(x_2,x_1)|^2 = |\psi(x_1,x_2)|^2 \). Swapping twice changes nothing, so the swap multiplies \( \psi \) by \( +1 \) or \( -1 \). Particles with whole-number spin take \( + \) (bosons), those with half-integer spin (1/2, 3/2, …) take \( - \) (fermions).`,
          String.raw`Put two fermions in the same state: \( \psi(x,x) = -\psi(x,x) = 0 \). That is Pauli exclusion: a state holds 0 or 1 fermion. Bosons have no such limit.`,
          String.raw`A state of the whole gas is then just the list of occupation numbers. Treat one single-particle state of energy \( \varepsilon \) as a small system that trades particles and energy with the rest. The chance of finding \( n \) particles in it is proportional to \( e^{-n(\varepsilon-\mu)/kT} \).`,
          String.raw`Sum over the allowed \( n \): two terms for fermions, a geometric series for bosons (it needs \( \mu < \varepsilon \)). Then \( \langle n\rangle = kT\,\partial\ln\mathcal Z_\varepsilon/\partial\mu = 1/\bigl(e^{(\varepsilon-\mu)/kT} \pm 1\bigr) \).`,
          String.raw`The chemical potential is set by the particle count: \( \sum_i g_i\langle n_i\rangle = N \). The demo solves this by bisection for its ladder of 12 levels with 4 slots each. The spheres hop by a Monte Carlo rule at fixed \( N \), with Pauli blocking or the boson factor \( (n+1) \). Their averages match the curves up to corrections of order \( 1/N \); the readout quotes the exact fixed-\( N \) averages.`,
          String.raw`If \( e^{(\varepsilon-\mu)/kT} \gg 1 \) on every level, the \( \pm1 \) no longer matters and both formulas turn into Boltzmann's. Every occupation is then far below 1. For a gas this means \( N\lambda^3/V \ll 1 \).`,
          String.raw`Cold fermions: \( \langle n\rangle \) becomes a step, 1 below \( \mu \) and 0 above, and \( \mu(T{=}0) \) is the Fermi energy. Only particles within about \( kT \) of the edge can move, so the heat capacity is small, \( C \propto T/T_F \).`,
          String.raw`Cold bosons: \( \mu \) climbs toward the lowest level and its occupation grows without limit. In a three-dimensional box the excited states can hold at most \( \zeta(3/2)\,V/\lambda^3 \) particles; below \( T_c \) the rest drop into the ground state. Below \( T_c \) the heat capacity goes as \( T^{3/2} \).`
        ],
        tryIt: [
          'Fermions, N = 20, T = 0.05. Expected: the five lowest levels are full, the rest empty, with a sharp edge. μ sits at 4.5 Δ, midway between the last full level and the first empty one.',
          'Switch to bosons at the same settings, then raise T to 3. Expected: cold, all 20 crowd into the lowest level and μ sits just below zero. Hot, they boil off up the ladder while μ sinks.',
          'Set N = 4 and T = 6. Expected: the three curves in the graph nearly coincide and the lowest level holds only about 0.18 per slot (0.17 for fermions, 0.19 for bosons). Few particles, many states: close to the classical limit.',
          'Fermions, N = 40, T = 6. Expected: even this hot, the lowest slots stay 93 % full. Forty particles in 48 states are too crowded to be classical.'
        ],
        facts: [
          'The first Bose–Einstein condensate in a gas was made in 1995 by Eric Cornell and Carl Wieman: rubidium-87 atoms at about 170 nK.',
          'The Fermi energy of copper is about 7 eV, a Fermi temperature near 80,000 K. Room temperature is cold for its electrons.',
          'Electron degeneracy pressure holds up white dwarf stars, up to about 1.4 solar masses.'
        ],
        refs: [
          'Schroeder, An Introduction to Thermal Physics, chapter 7',
          'Kittel and Kroemer, Thermal Physics',
          'Pathria and Beale, Statistical Mechanics'
        ],
        hood: {
          model: String.raw`Twelve levels \( \varepsilon_i = i\Delta \), \( i = 0 \dots 11 \), each with 4 slots: 48 single-particle states, \( k_B = 1 \), no interactions. \( N \) particles (4 to 40 on the slider, 1 to 40 typed) at temperature \( T \) (0.05 to 6 Δ, typed 0.02 to 50). The spheres sample the fixed-\( N \) ensemble by Metropolis moves: pick a particle, pick one of the 48 states, accept with probability \( \min(1, r) \). Here \( r = e^{-\Delta\varepsilon/T} \) for classical particles; the same, or 0 if the target is occupied, for fermions; and \( e^{-\Delta\varepsilon/T}(m_\beta + 1)/m_\alpha \) for bosons. The curves are \( 1/(e^{(\varepsilon-\mu)/T} \pm 1) \) and \( e^{-(\varepsilon-\mu)/T} \).`,
          method: String.raw`After any change the chain runs 400 sweeps of \( N \) moves, 20 sweeps per frame, then about 30 moves per particle per second. A reset starts fermions filled from the bottom and the others all in the lowest level, and runs 400 sweeps before the first frame. \( \mu \) comes from bisection (up to 200 halvings) on \( \sum g\,n(\varepsilon_i) = N \); for classical particles it is closed form. The "expected" values are exact fixed-\( N \) averages, from a partition function built as a product of one polynomial per level. Every 0.4 s the spheres are matched to the occupation numbers with the least motion; which sphere sits where carries no meaning.`,
          observables: String.raw`Share in the lowest level and mean energy: "expected" is the exact fixed-\( N \) average; "counted" is the time average of the chain since the burst ended, shown after 1 s. Particles per slot in the lowest level is the exact average divided by 4; its comment changes at 0.05 and 0.3. \( \mu \) is the grand-canonical value. The Fermi level reads \( N/4 - \tfrac12 \) when \( N \) is a multiple of 4, otherwise the index of the highest level occupied at \( T = 0 \). In the graph, dots are the chosen curve at the level energies and rings are the counted averages. The old model's ghost is not simulated: under each shelf the dashed bar is Boltzmann's share \( e^{-\varepsilon_i/T}/\sum_j e^{-\varepsilon_j/T} \) of the \( N \) particles on that level and the solid bar is the exact fixed-\( N \) share of the chosen kind, a full shelf width standing for all \( N \); in the graph the Boltzmann curve, at its own \( \mu \), is then drawn dashed in place of the thin mint one.`,
          units: String.raw`Energies in units of the level spacing Δ, temperatures in \( \Delta/k_B \). No real substance is modelled and nothing is slowed down: Monte Carlo moves are not time, so the pace of the hopping on screen means nothing. For scale, a harmonic trap with \( \Delta/h = 100 \) Hz has \( \Delta/k_B = 4.8 \) nK.`,
          limits: String.raw`A ladder of 12 equally spaced levels with 4 states each is not a gas in a box: the number of states does not grow with energy, so there is no true Bose–Einstein transition, only a smooth crowding of the lowest level. The ladder ends at 11 Δ, so at high \( T \) the top levels fill and the energy saturates. No interactions. Curves and spheres differ by terms of order \( 1/N \), because the curves fix \( \mu \) and the spheres fix \( N \); the readout uses fixed \( N \).`,
          open: String.raw`The open questions are in interacting systems. Whether the doped Fermi–Hubbard model, now built with cold atoms in optical lattices, has a d-wave superconducting ground state is unsettled. Monte Carlo sampling of fermions suffers the sign problem, with a cost that grows exponentially in general. In two dimensions statistics between Bose and Fermi exist: the braiding of anyons was observed in the fractional quantum Hall effect in 2020.`,
          primary: [
            'Bose, Zeitschrift für Physik 26, 178 (1924)',
            'Fermi, Zeitschrift für Physik 36, 902 (1926)',
            'Dirac, Proceedings of the Royal Society A 112, 661 (1926)',
            'Metropolis, Rosenbluth, Rosenbluth, Teller and Teller, Journal of Chemical Physics 21, 1087 (1953)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 28. Cosmology ─────────────────────────
  (function () {
    var CEN_Y = 3.6;
    var R_BALL = 2.4;            // comoving radius of the galaxy ball, in Hubble distances c/H₀
    var D_SCALE = 3 / R_BALL;    // scene metres per c/H₀ at a = 1: the ball is 3 m across its radius today
    var NG = 350, NARROW = 6, R_OUT = 5.6;
    var K_V = 0.5;               // metres of arrow per unit of v/c
    var OM_HARD = 5, OL_HARD0 = -1, OL_HARD1 = 3;                 // typed values may go this far: Ω_m up to 5, Ω_Λ from −1 (a negative cosmological constant) to 3
    var CHI_ARROW = [0.8, 1.5, 2.2], ARROW_MAX = 2.2;            // comoving distances of the arrow galaxies, c/H₀; longest arrow, m
    var TL_X = 4.5, TL_Y = 0.3, TL_Z = 3.4;                      // timeline bar on the ground
    var PRESET = {
      ours: { om: 0.31, ol: 0.69, rad: true },
      eds: { om: 1, ol: 0, rad: false },
      milne: { om: 0, ol: 0, rad: false },
      closed: { om: 2, ol: 0, rad: false },
      desitter: { om: 0, ol: 1, rad: false }
    };
    // Redshift colour ramp: [ln(1+z), r, g, b].
    var TINTS = [[1, 1, 1], [1, 0.95, 0.86], [0.9, 0.95, 1]];        // white, warm and cool galaxies
    var RAMP = [[-0.7, 0.45, 0.5, 1], [0, 0.82, 0.9, 1], [0.4, 1, 0.93, 0.7], [0.92, 1, 0.68, 0.3], [1.6, 1, 0.38, 0.28], [2.5, 0.78, 0.16, 0.12]];

    // ── core:cosmo ── pure numbers, no three.js; tested in node
    var OMEGA_R = 9e-5, HUBBLE = 67.7;         // radiation today; H₀ in km/s/Mpc
    var T_H = 977.8 / HUBBLE;                  // 1/H₀ in Gyr (14.44). Time below is in units of 1/H₀, distance in c/H₀.
    var A_MIN = 1e-3, A_VIEW = 3.2, GRID = 1200;

    // gfun(a) = a²·ȧ² = Ω_r + Ω_m·a + Ω_k·a² + Ω_Λ·a⁴: the Friedmann equation times a⁴.
    function gfun(c, a) { return c.or + c.om * a + c.ok * a * a + c.ol * a * a * a * a; }
    // Acceleration equation: ä = −Ω_r/a³ − Ω_m/(2a²) + Ω_Λ·a.
    function accel(c, a) { return -c.or / (a * a * a) - c.om / (2 * a * a) + c.ol * a; }
    function stepSize(c, a, v) {
      var h = 0.01, av = Math.abs(v), aa = Math.abs(accel(c, a));
      if (av > 0) h = Math.min(h, 0.02 * a / av);
      if (aa > 0) h = Math.min(h, 0.05 * Math.sqrt(a / aa));
      return Math.max(h, 1e-10);
    }
    // One RK4 step of da/dt = v, dv/dt = ä(a). The second-order form passes smoothly through a turnaround.
    function rk4(c, st, h) {
      var a = st.a, v = st.v;
      var k1a = v, k1v = accel(c, a);
      var k2a = v + 0.5 * h * k1v, k2v = accel(c, a + 0.5 * h * k1a);
      var k3a = v + 0.5 * h * k2v, k3v = accel(c, a + 0.5 * h * k2a);
      var k4a = v + h * k3v, k4v = accel(c, a + h * k3a);
      st.a = a + h * (k1a + 2 * k2a + 2 * k3a + k4a) / 6;
      st.v = v + h * (k1v + 2 * k2v + 2 * k3v + k4v) / 6;
    }
    // ∫₀ᴬ da·a/√g (time) or ∫₀ᴬ da/√g (comoving distance), with a = A·u² to tame the start. Infinity if it diverges.
    function fromZero(c, A, dist) {
      if (c.or === 0 && c.om === 0 && (dist || c.ok <= 0)) return Infinity;
      var n = 400, s = 0;
      for (var i = 0; i < n; i++) {
        var u = (i + 0.5) / n, a = A * u * u, g = gfun(c, a);
        if (!(g > 0)) return Infinity;
        s += 2 * A * u * (dist ? 1 : a) / Math.sqrt(g);
      }
      return s / n;
    }
    // ∫₁^aT da·a/√g up to a turnaround at aT (g = 0 there), with a = aT − (aT − 1)·s² to tame the end.
    function toTurn(c, aT) {
      var n = 2000, sum = 0;
      for (var i = 0; i < n; i++) {
        var s = (i + 0.5) / n, a = aT - (aT - 1) * s * s, g = gfun(c, a);
        if (!(g > 0)) continue;
        sum += 2 * (aT - 1) * s * a / Math.sqrt(g);
      }
      return sum / n;
    }
    // Whole history of one model, anchored today: a = 1, ȧ = H₀ at t = 0. RK4 back to the Big Bang (or to a bounce)
    // and forward to a = A_VIEW (or to the big crunch), then resampled on a uniform time grid.
    function buildModel(om, ol, orad) {
      var c = { om: om, ol: ol, or: orad, ok: 1 - om - ol - orad };
      var st = { a: 1, v: 1 }, t = 0, n = 0, h, i, j;
      var bt = [], ba = [], ft = [], fa = [];
      var bounced = false, aBounce = 1;
      while (n++ < 30000) {
        h = stepSize(c, st.a, st.v);
        rk4(c, st, -h); t -= h;
        if (st.v <= 0) bounced = true;
        if (!(st.a > 0)) break;
        bt.push(t); ba.push(st.a);
        if (st.a < aBounce) aBounce = st.a;
        if (!bounced && st.a <= A_MIN) break;
        if (bounced && st.a >= A_VIEW) break;
        if (t < -10) break;
      }
      var bang = !bounced && st.a <= A_MIN * 1.001, tBang = NaN, rem;
      if (bang) {
        rem = fromZero(c, st.a, false);
        if (rem === Infinity) bang = false; else tBang = t - rem;
      }
      if (!bang && !bounced) {               // de Sitter: no start. Keep the stretch with a ≥ 0.02.
        while (ba.length > 2 && ba[ba.length - 1] < 0.02) { ba.pop(); bt.pop(); }
      }
      st.a = 1; st.v = 1; t = 0; n = 0;
      var turned = false, tCrunch = NaN;
      while (n++ < 30000) {
        h = stepSize(c, st.a, st.v);
        rk4(c, st, h); t += h;
        if (st.v < 0) turned = true;
        if (!(st.a > 0)) break;
        ft.push(t); fa.push(st.a);
        if (!turned && st.a >= A_VIEW) break;
        if (turned && st.a <= A_MIN) { rem = fromZero(c, st.a, false); tCrunch = t + (rem === Infinity ? 0 : rem); break; }
        if (t > 8) break;
      }
      // Fate: a root of g beyond today is a turnaround. The history is symmetric about it.
      var aTurn = NaN, life = NaN, prev = 1, x;
      // Scan out to a = 10⁹: a nearly flat closed model (for example Ω_m = 1 plus the trace of radiation) turns round only near a ≈ 10⁴.
      for (i = 1; i <= 4500; i++) {
        x = Math.pow(1e9, i / 4500);
        if (!(gfun(c, x) > 0)) {
          var lo = prev, hi = x;
          for (j = 0; j < 60; j++) { var mid = 0.5 * (lo + hi); if (gfun(c, mid) > 0) lo = mid; else hi = mid; }
          aTurn = lo;
          break;
        }
        prev = x;
      }
      if (aTurn === aTurn && bang) life = 2 * (-tBang + toTurn(c, aTurn));
      // Assemble the samples in time order, with the comoving distance light has covered since the first sample.
      var T = [], A = [], X = [];
      var horizonInf = !bang;
      if (bang) { T.push(tBang); A.push(0); X.push(0); }
      for (i = bt.length - 1; i >= 0; i--) { T.push(bt[i]); A.push(ba[i]); }
      T.push(0); A.push(1);
      for (i = 0; i < ft.length; i++) { T.push(ft[i]); A.push(fa[i]); }
      if (tCrunch === tCrunch) { T.push(tCrunch); A.push(0); }
      var first = bang ? 1 : 0, x0 = 0;
      if (bang) {
        x0 = fromZero(c, A[1], true);
        if (x0 === Infinity) { x0 = 0; horizonInf = true; }
      }
      X[first] = x0;
      for (i = first + 1; i < T.length; i++) {
        X[i] = X[i - 1] + (A[i] > 0 ? 0.5 * (T[i] - T[i - 1]) * (1 / A[i - 1] + 1 / A[i]) : 0);
      }
      var m = {
        c: c, bang: bang, bounced: bounced, aBounce: aBounce, tBang: tBang, age: bang ? -tBang : Infinity,
        tCrunch: tCrunch, aTurn: aTurn, life: life, horizonInf: horizonInf,
        t0: T[0], t1: T[T.length - 1], dt: 0, aG: new Float64Array(GRID), xG: new Float64Array(GRID)
      };
      m.dt = (m.t1 - m.t0) / (GRID - 1);
      for (i = 0, j = 0; i < GRID; i++) {
        var tk = i === GRID - 1 ? m.t1 : m.t0 + i * m.dt;
        while (j < T.length - 2 && T[j + 1] < tk) j++;
        var f = clamp((tk - T[j]) / (T[j + 1] - T[j] || 1), 0, 1);
        m.aG[i] = A[j] + (A[j + 1] - A[j]) * f;
        m.xG[i] = X[j] + (X[j + 1] - X[j]) * f;
      }
      return m;
    }
    // Linear lookup on the uniform grid.
    function gridAt(m, arr, t) {
      var u = clamp((t - m.t0) / m.dt, 0, GRID - 1), i = Math.min(GRID - 2, Math.floor(u));
      return arr[i] + (arr[i + 1] - arr[i]) * (u - i);
    }
    // Scale factor when light now arriving from comoving distance chi set out, seen at time t. NaN: beyond the horizon.
    function aEmit(m, t, chi) {
      var target = gridAt(m, m.xG, t) - chi;
      if (target < m.xG[0]) return NaN;
      var lo = 0, hi = GRID - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (m.xG[mid] <= target) lo = mid; else hi = mid; }
      var d = m.xG[hi] - m.xG[lo], f = d > 0 ? (target - m.xG[lo]) / d : 0;
      return m.aG[lo] + (m.aG[hi] - m.aG[lo]) * f;
    }
    // H/H₀ (signed), q and the sign of ä at scale factor a; dir = +1 expanding, −1 contracting.
    function hubbleAt(c, a, dir) { return dir * Math.sqrt(Math.max(0, gfun(c, a))) / (a * a); }
    function decel(c, a) {
      var g = gfun(c, a);
      return g > 1e-12 ? (0.5 * c.om * a + c.or - c.ol * a * a * a * a) / g : NaN;
    }
    // ── end core:cosmo ──

    var s = { om: 0.31, ol: 0.69, preset: 'ours', src: 'preset', m: null, t: 0, a: 1, dir: 1, hold: 0, lastTime: 0, lab: 0 };
    var built = false, refOurs = null, dataRows = [], dataFor = null;
    var gx = new Float32Array(NG), gy = new Float32Array(NG), gz = new Float32Array(NG), gchi = new Float32Array(NG);
    var gsize = new Float32Array(NG), gtint = new Float32Array(NG * 3), gq = [];
    var uni, gal, shell, shellLabel, edge, arrows = [], vLabel, bigLabel, mixLabel, head, headLabel, nowTick, nowLabel, startLabel, endLabel;
    var pos = new THREE.Vector3(), scl = new THREE.Vector3(), o = new THREE.Vector3(), v = new THREE.Vector3();
    var m4 = new THREE.Matrix4(), tint = new THREE.Color(), rgb = [0, 0, 0];
    var selfX = new Float32Array(GRID), selfY = new Float32Array(GRID), oursX = new Float32Array(GRID), oursY = new Float32Array(GRID);
    var edsX = new Float32Array(120), edsY = new Float32Array(120), milX = new Float32Array(2), milY = new Float32Array(2);

    var controls = [
      { key: 'preset', label: 'Universe', lvl: 1, type: 'select', value: 'ours', options: [
        { value: 'ours', label: 'Our universe' },
        { value: 'eds', label: 'Matter only (Einstein–de Sitter)' },
        { value: 'milne', label: 'Empty (Milne)' },
        { value: 'closed', label: 'Closed: big crunch (Ω_m = 2)' },
        { value: 'desitter', label: 'Dark energy only (de Sitter)' }] },
      { key: 'om', label: 'Matter Ω_m', plain: 'Matter', lvl: 1, min: 0, max: 2, hardMax: OM_HARD, step: 0.01, value: 0.31, unit: '' },
      { key: 'ol', label: 'Dark energy Ω_Λ', plain: 'Dark energy', lvl: 1, min: 0, max: 1.5, hardMin: OL_HARD0, hardMax: OL_HARD1, step: 0.01, value: 0.69, unit: '' },
      { key: 'play', label: 'Play cosmic time', lvl: 2, type: 'toggle', value: true },
      { key: 'time', label: 'Scrub time (when paused)', plain: 'Move through time (when paused)', lvl: 2, min: 0, max: 100, step: 0.5, value: 0, unit: '%' },
      { key: 'speed', label: 'Playback speed', lvl: 3, min: 0.5, max: 10, hardMin: 0.1, hardMax: 20, step: 0.5, value: 2, unit: 'Gyr/s' }
    ];

    function zColor(u, out) {
      var i = 1;
      u = clamp(u, RAMP[0][0], RAMP[RAMP.length - 1][0]);
      while (i < RAMP.length - 1 && RAMP[i][0] < u) i++;
      var a = RAMP[i - 1], b = RAMP[i], f = (u - a[0]) / (b[0] - a[0]);
      out[0] = a[1] + (b[1] - a[1]) * f; out[1] = a[2] + (b[2] - a[2]) * f; out[2] = a[3] + (b[3] - a[3]) * f;
    }
    function tlX(t) { var m = s.m; return -TL_X + 2 * TL_X * clamp((t - m.t0) / (m.t1 - m.t0), 0, 1); }
    function gyr(x, d) { return fmt(x * T_H, d === undefined ? 1 : d); }
    // Choose the model: the preset, until a density slider moves; then the sliders, until the preset changes.
    function pick(p, force) {
      var om = clamp(num(p.om, 0.31), 0, OM_HARD), ol = clamp(num(p.ol, 0.69), OL_HARD0, OL_HARD1);
      var preset = PRESET[p.preset] ? p.preset : 'ours', dirty = force;
      if (om !== s.om || ol !== s.ol) { s.om = om; s.ol = ol; s.src = 'sliders'; dirty = true; }
      if (preset !== s.preset) { s.preset = preset; s.src = 'preset'; dirty = true; }
      if (!dirty) return;
      var q = PRESET[s.preset], i;
      var m = s.src === 'preset' ? buildModel(q.om, q.ol, q.rad ? OMEGA_R : 0) : buildModel(s.om, s.ol, OMEGA_R);
      s.m = m;
      s.t = force ? m.t0 : clamp(s.t, m.t0, m.t1);          // a new mix keeps the playhead at the same time from today
      s.hold = 0;
      for (i = 0; i < GRID; i++) { selfX[i] = (m.t0 + i * m.dt) * T_H; selfY[i] = m.aG[i]; }
      // Reference curves, all tangent at today: a = (1 + 3t/2)^(2/3) and a = 1 + t (t in units of 1/H₀).
      var lo = Math.max(m.t0, -2 / 3), hi = Math.max(m.t1, lo + 0.01);
      for (i = 0; i < 120; i++) {
        var tt = lo + (hi - lo) * i / 119;
        edsX[i] = tt * T_H; edsY[i] = Math.pow(Math.max(0, 1 + 1.5 * tt), 2 / 3);
      }
      lo = Math.max(m.t0, -1);
      milX[0] = lo * T_H; milY[0] = 1 + lo; milX[1] = hi * T_H; milY[1] = 1 + hi;
      // Static labels.
      setText(mixLabel, 'Ω_m = ' + fmt(m.c.om, 2) + '   Ω_Λ = ' + fmt(m.c.ol, 2) + '   Ω_k = ' + fmt(m.c.ok, 2));
      setText(startLabel, m.bang ? 'Big Bang' : m.bounced ? 'before the bounce' : 'no beginning');
      setText(endLabel, m.tCrunch === m.tCrunch ? 'big crunch' : 'today + ' + gyr(m.t1, 0) + ' Gyr');
      nowTick.position.x = tlX(0);
      nowLabel.position.x = tlX(0);
    }
    function draw() {
      var m = s.m, c = m.c, i, j;
      var a = Math.max(0, gridAt(m, m.aG, s.t));
      var dir = gridAt(m, m.aG, s.t + 0.5 * m.dt) >= gridAt(m, m.aG, s.t - 0.5 * m.dt) ? 1 : -1;
      var ae = Math.max(a, 1e-4), adot = dir * Math.sqrt(Math.max(0, gfun(c, ae))) / ae;
      var chiNow = gridAt(m, m.xG, s.t), finite = m.bang && !m.horizonInf;
      var k = a * D_SCALE, grow = clamp(a / 0.15, 0.3, 1);         // galaxies start small: they form later, and it keeps the early blob readable
      s.a = a; s.dir = dir;
      for (i = 0; i < NG; i++) {
        var x = gx[i] * k, y = gy[i] * k, z = gz[i] * k, yy = y + CEN_Y;
        var fade = clamp((R_OUT - gchi[i] * k) / 0.6, 0, 1) * clamp((yy - 0.15) / 0.4, 0, 1) * clamp((7.9 - yy) / 0.4, 0, 1);
        var sc = gsize[i] * grow * fade;
        pos.set(x, y, z);
        scl.set(sc, sc * 0.3, sc);
        m4.compose(pos, gq[i], scl);
        gal.setMatrixAt(i, m4);
        if (fade <= 0) continue;
        // Colour: the true redshift of the light arriving at the centre now. Grey: its light has not arrived yet.
        var aem = i === 0 ? a : aEmit(m, s.t, gchi[i]);
        if (aem !== aem && finite) { rgb[0] = 0.2; rgb[1] = 0.22; rgb[2] = 0.3; }
        else zColor(aem > 0 ? Math.log(Math.max(a, 1e-6) / aem) : 9, rgb);
        tint.setRGB(rgb[0] * gtint[3 * i], rgb[1] * gtint[3 * i + 1], rgb[2] * gtint[3 * i + 2]);
        gal.setColorAt(i, tint);
      }
      gal.instanceMatrix.needsUpdate = true;
      if (gal.instanceColor) gal.instanceColor.needsUpdate = true;
      // Hubble flow: recession speed ȧ·χ = H·d, in units of c. Near the start the speeds are huge: all arrows shrink
      // by one common factor, so they stay in proportion to distance.
      var vfit = Math.min(1, ARROW_MAX / (K_V * Math.abs(adot) * CHI_ARROW[2] + 1e-9));
      for (j = 0; j < NARROW; j++) {
        i = j + 1;
        var r = gchi[i] * k, len = K_V * adot * gchi[i] * vfit;
        var yTail = CEN_Y + gy[i] * k, yTip = yTail + gy[i] / gchi[i] * len;
        // No arrow once the galaxy has faded out, or where the arrow would leave the island's box.
        if (r > R_OUT - 0.5 || r < 0.05 || r + len > R_OUT || Math.min(yTail, yTip) < 0.2 || Math.max(yTail, yTip) > 7.8) len = 0;
        o.set(gx[i] * k, gy[i] * k, gz[i] * k);
        v.set(gx[i] / gchi[i] * len, gy[i] / gchi[i] * len, gz[i] / gchi[i] * len);
        arrows[j].setVec(o, v);
        if (j === 1) {
          vLabel.visible = Math.abs(len) > 0.05;
          vLabel.position.set(o.x + v.x * 0.5 - 0.75, o.y + v.y * 0.5 + 0.1, o.z);
        }
      }
      // Particle horizon: how far light has travelled since the start, a·∫c dt/a.
      var rh = k * chiNow;
      shell.visible = finite && rh > 0.03 && rh < R_OUT;
      if (shell.visible) shell.scale.setScalar(rh);
      shellLabel.visible = shell.visible && rh > 0.5;
      shellLabel.position.set(0, Math.min(rh + 0.28, 3.3), 0);
      edge.visible = 3 * a > 0.05 && 3 * a < R_OUT;
      edge.scale.setScalar(Math.max(3 * a, 0.001));
      head.position.x = tlX(s.t);
      headLabel.position.x = tlX(s.t);
    }
    function labels() {
      var m = s.m, a = s.a, z = a > 0 ? 1 / a - 1 : Infinity;
      var when = m.bang ? gyr(s.t - m.tBang) + ' Gyr' : (s.t >= 0 ? 'today + ' : 'today − ') + gyr(Math.abs(s.t)) + ' Gyr';
      setText(bigLabel, 'a = ' + fmt(a, 2) + '    z = ' + (z > 999 ? '> 999' : fmt(z, 2)));
      setText(headLabel, when);
    }
    function reset(p) {
      if (!built) return;
      pick(p, true);
      s.lastTime = num(p.time, 0);
      draw();
      labels();
    }

    PW.addStation({
      n: 28,
      title: 'Cosmology',
      tagline: 'Space itself is stretching',
      hook: 'Will the universe grow for ever, or fall back on itself?',
      quest: [
        { ask: 'Slide Dark energy down to zero and Matter all the way up.',
          done: function () { var m = s.m; return !!m && m.aTurn === m.aTurn && m.aTurn < A_VIEW; },
          win: 'With enough matter, gravity wins: the stretching stops and everything falls back in a big crunch.' },
        { ask: 'Now bring Dark energy back up until this universe escapes.',
          done: function () { var m = s.m; return !!m && s.src === 'sliders' && m.aTurn !== m.aTurn && m.c.om >= 1 && m.c.ol >= 0.05; },
          win: 'Dark energy pushes space apart. With enough of it, even a heavy universe grows for ever.' }
      ],
      bet: {
        options: ['Fall back on itself', 'Stop and stay still', 'Grow for ever'],
        right: 2,
        miss: 'Many expect gravity to stop the stretching. Matter thins out as space grows, dark energy does not, so ours grows for ever.'
      },
      notYet: 'The dots here are plain points; nothing says how the first hydrogen became the carbon and iron we are made of.',
      notYetAt: 29,
      tasks: [
        // No prediction: the Hubble rate today is fixed, so no control changes one part of a simple law by a round
        // factor, and z = 1/a − 1 stands printed beside a.
        // Challenge: the age today, the readout's "Age today t₀". Swept with this island's own buildModel over every
        // step of the two sliders (Ω_m 0 to 2, Ω_Λ 0 to 1.5, steps of 0.01: 30,351 mixes, the trace of radiation in as
        // for every slider mix): 29,979 have a Big Bang. Oldest: 60.94 Gyr at Ω_m = 0.10, Ω_Λ = 1.35 (one step more
        // dark energy and it bounced: no Big Bang). 190 mixes pass 28 Gyr, all with Ω_m ≤ 0.21 and Ω_Λ ≥ 0.93, close to
        // that edge; none lies between 27.95 and 28, where the readout would round to the goal. Ours: 13.8 Gyr.
        // Best with one slider moved from ours: 20.3 Gyr (Ω_m = 0) or 21.3 Gyr (Ω_Λ = 1.5); the presets give 14.4 at most.
        // The age is known the moment a slider moves; the engine counts it once it has stood still for half a second.
        { text: 'Build the oldest universe that still began with a Big Bang: an Age today above 28 Gyr. Ours is 13.8 Gyr old.',
          hint: 'The Hubble rate today is fixed. Ask which mix expanded more slowly in the past, and how far you can push it before the Big Bang is lost.',
          score: { unit: 'Gyr', better: 'high', best: 60.94, goal: 28,
                   value: function () { var m = s.m; return m && m.bang ? m.age * T_H : null; },
                   none: function () { var m = s.m; return m && !m.bang ? 'This universe had no Big Bang, so it has no age: it does not count.' : null; } } }
      ],
      // Anchor: "Our universe" (the default), played from the start. The readout's trend word is "slowing down" up to
      // t = 7.6 Gyr (q = 0 at a = 0.608, z = 0.645), then "speeding up". Matter only: q = 0.50 throughout.
      // Explore shows neither the q row nor the playhead's time.
      why: {
        q: 'Our universe: Deceleration q reads "slowing down" until about t = 7.6 Gyr, then "speeding up". Why does the expansion switch?',
        options: [
          'Dark energy gets denser as the universe ages',
          'Galaxies pull on each other less once they are far apart',
          'Matter thins out as space grows; dark energy does not'
        ],
        answer: 2,
        because: [
          'It does not: in the law Ω_Λ carries no power of a, so each bit of space holds the same dark energy at all times. Matter is what changes.',
          'Only half of it: with matter alone the braking fades but never becomes a push. Choose Matter only: q stays at 0.50 for ever.',
          'Yes. Matter\'s braking fades as 1/a³ while dark energy\'s push per volume stays the same. At a = 0.61 the push overtakes the braking.'
        ],
        explore: false
      },
      // "Age today" is a result. The Hubble rate and q are read at the playhead, which is still moving 4 s in.
      sweep: { rows: [1] },
      level: 'Graduate',
      law: '(ȧ/a)² = H₀²·(Ω_r/a⁴ + Ω_m/a³ + Ω_k/a² + Ω_Λ)',
      text: 'Every dot is a galaxy. Space itself stretches, so each galaxy sees all the others move away, faster with distance. Matter slows the stretching and dark energy speeds it up. Change the mix and watch a universe coast, speed up, or fall back in a big crunch.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.ink, { rough: 0.9 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 }), i, j;
        var ringGeo = new THREE.TorusGeometry(3, 0.03, 6, 72);
        ringGeo.rotateX(Math.PI / 2);
        var footprint = at(g, new THREE.Mesh(ringGeo, steel), 0, 0.05, 0);   // footprint of the galaxy ball today

        uni = new THREE.Group();
        uni.position.set(0, CEN_Y, 0);
        g.add(uni);

        // Galaxies at fixed comoving positions. Index 0 is ours; 1…6 carry the velocity arrows and sit in the plane
        // that faces the camera, at three distances, so v ∝ d shows.
        for (i = 0; i < NG; i++) {
          var x, y, z, r;
          if (i === 0) { x = y = z = 0; }
          else if (i <= NARROW) {
            var ang = (20 + 60 * (i - 1)) * DEG;
            r = CHI_ARROW[(i - 1) % 3];
            x = r * Math.cos(ang); y = r * Math.sin(ang); z = 0;
          } else {
            do {
              x = 2 * Math.random() - 1; y = 2 * Math.random() - 1; z = 2 * Math.random() - 1;
              r = Math.sqrt(x * x + y * y + z * z);
            } while (r > 1 || r < 0.1);
            x *= R_BALL; y *= R_BALL; z *= R_BALL;
          }
          gx[i] = x; gy[i] = y; gz[i] = z;
          gchi[i] = Math.sqrt(x * x + y * y + z * z);
          gsize[i] = i === 0 ? 0.17 : 0.07 + 0.06 * Math.random();
          var tn = TINTS[i === 0 ? 0 : i % 3], bright = i === 0 ? 1 : 0.7 + 0.3 * Math.random();
          gtint[3 * i] = tn[0] * bright; gtint[3 * i + 1] = tn[1] * bright; gtint[3 * i + 2] = tn[2] * bright;
          gq.push(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU)));
        }
        gal = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), NG);
        gal.frustumCulled = false;
        tint.setRGB(1, 1, 1);
        for (i = 0; i < NG; i++) gal.setColorAt(i, tint);
        uni.add(gal);
        uni.add(ringOf(0.3, 'xy', C.white, 0.9));
        text(uni, 'our galaxy', 0, -0.48, 0, 0.22);

        for (j = 0; j < NARROW; j++) { arrows.push(PW.arrow(C.mint)); uni.add(arrows[j]); }
        vLabel = text(uni, 'v = H·d', 0, 0, 0, 0.24, PW.css(C.mint));

        shell = new THREE.Group();
        shell.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20),
          new THREE.MeshBasicMaterial({ color: C.violet, transparent: true, opacity: 0.07, depthWrite: false })));
        shell.add(ringOf(1, 'xy', C.violet, 0.9), ringOf(1, 'xz', C.violet, 0.5));
        uni.add(shell);
        shellLabel = text(uni, 'light has come this far', 0, 1, 0, 0.22, PW.css(C.violet));
        edge = ringOf(1, 'xy', C.steel, 0.6);                     // rim of the galaxy ball, radius 3 m × a
        uni.add(edge);
        uni.add(ringOf(3, 'xy', C.steel, 0.22));
        text(uni, 'size today', 2.55, -2.2, 0, 0.2, PW.css(C.steel));

        bigLabel = text(g, 'a = 1', 0, 7.6, 0, 0.36);

        // Timeline on the ground, with a moving playhead.
        var timeline = at(g, box(2 * TL_X, 0.06, 0.14, dark), 0, TL_Y, TL_Z);
        at(g, box(0.05, 0.3, 0.16, steel), -TL_X, TL_Y + 0.1, TL_Z);
        at(g, box(0.05, 0.3, 0.16, steel), TL_X, TL_Y + 0.1, TL_Z);
        nowTick = at(g, box(0.05, 0.36, 0.16, PW.mat(C.white, { emissive: 0.9 })), 0, TL_Y + 0.13, TL_Z);
        nowLabel = text(g, 'today', 0, TL_Y - 0.25, TL_Z + 0.3, 0.2);
        startLabel = text(g, 'Big Bang', -TL_X + 0.7, TL_Y - 0.25, TL_Z + 0.3, 0.2, PW.css(C.steel));
        endLabel = text(g, '', TL_X - 1.0, TL_Y - 0.25, TL_Z + 0.3, 0.2, PW.css(C.steel));
        head = at(g, new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), PW.mat(C.amber, { emissive: 1 })), 0, TL_Y + 0.12, TL_Z);
        headLabel = text(g, '', 0, TL_Y + 0.5, TL_Z, 0.24, PW.css(C.amber));
        mixLabel = text(g, '', 0, TL_Y + 0.95, TL_Z, 0.22, PW.css(C.steel));
        // Voyage: what travels on. The galaxies are instanced, so the solid things stand in: the playhead,
        // the timeline bar, the today tick, and the light-horizon shell when it is shown.
        this.anchors = function () {
          var a = { playhead: head, timeline: timeline, todayTick: nowTick };
          if (shell.visible) a.horizon = shell;
          return a;
        };
        this.voyageStands = [footprint];                      // voyage: only this needs the ground

        refOurs = buildModel(0.31, 0.69, OMEGA_R);
        for (i = 0; i < GRID; i++) { oursX[i] = (refOurs.t0 + i * refOurs.dt) * T_H; oursY[i] = refOurs.aG[i]; }
        built = true;
        reset(defaults(controls));
        s.t = 0;                                                  // still frame: today
        draw();
        labels();
      },
      reset: reset,
      update: function (dt, p) {
        if (!built) return;
        pick(p, false);
        var m = s.m, tv = num(p.time, 0);
        if (p.play) {
          s.lastTime = tv;
          if (s.hold > 0) {
            s.hold -= dt;
            if (s.hold <= 0) s.t = m.t0;
          } else {
            s.t += clamp(num(p.speed, 2), 0.1, 20) / T_H * dt;
            if (s.t >= m.t1) { s.t = m.t1; s.hold = 1.2; }
          }
        } else if (tv !== s.lastTime) {
          s.lastTime = tv; s.hold = 0;
          s.t = m.t0 + clamp(tv, 0, 100) / 100 * (m.t1 - m.t0);
        }
        draw();
        s.lab -= dt;
        if (s.lab <= 0) { s.lab = 0.12; labels(); }
      },
      readoutCore: 2,
      readout: function () {
        var m = s.m;
        if (!m) return [];
        var a = Math.max(s.a, 1e-4), z = 1 / a - 1, q = decel(m.c, a), H = hubbleAt(m.c, a, s.dir) * HUBBLE;
        var when = m.bang ? 't = ' + gyr(s.t - m.tBang) + ' Gyr' : (s.t >= 0 ? 'today + ' : 'today − ') + gyr(Math.abs(s.t)) + ' Gyr';
        var trend = q !== q ? 'turnaround' : s.dir < 0 ? 'contracting' : Math.abs(q) < 0.005 ? 'coasting' : q > 0 ? 'slowing down' : 'speeding up';
        return [
          ['Fate', m.aTurn === m.aTurn ? 'recollapses' + (m.life === m.life ? ' after ' + (m.life * T_H >= 1e4 ? (m.life * T_H).toExponential(1).replace('e+', '×10^') : gyr(m.life)) + ' Gyr' : '') : 'expands for ever'],
          ['Age today t₀', m.bang ? gyr(m.age) + ' Gyr' : m.bounced ? 'no Big Bang: it bounced at a = ' + fmt(m.aBounce, 2) : 'no Big Bang: no beginning'],
          ['At the playhead', when + ', z = ' + (z > 999 ? '> 999' : fmt(z, 2)) + (z < -0.005 && s.t > 0 ? ' (the future)' : '')],
          ['Hubble rate H', (Math.abs(H) > 99999 ? (H < 0 ? '< −99999' : '> 99999') : fmt(H, 1)) + ' km/s/Mpc'],
          ['Deceleration q', (q === q ? (q > 999 ? '> 999' : fmt(q, 2)) + ', ' : '') + trend]
        ];
      },
      // The amber curve of the graph: the stored history of this universe, 1,200 rows, rebuilt only when the mix changes.
      data: function () {
        var m = s.m, i;
        if (m && dataFor !== m) {
          dataFor = m;
          dataRows.length = 0;
          for (i = 0; i < GRID; i++) dataRows.push([(m.t0 + i * m.dt) * T_H, m.aG[i], m.xG[i]]);
        }
        return { title: 'Scale factor against time, Ω_m = ' + (m ? fmt(m.c.om, 2) : '–') + ', Ω_Λ = ' + (m ? fmt(m.c.ol, 2) : '–'),
          cols: ['time from today (Gyr)', 'scale factor a', 'comoving distance light has covered since the first row (c/H₀)'], rows: m ? dataRows : [] };
      },
      panel: {
        title: 'Scale factor a(t)',
        draw: function (ctx, w, h) {
          var m = s.m;
          if (!m) return;
          var x0 = m.t0 * T_H, x1 = m.t1 * T_H;
          var axs = PW.axes(ctx, w, h, { xmin: x0, xmax: x1, ymin: 0, ymax: A_VIEW,
            xLabel: 'time from today (Gyr)', yLabel: 'scale factor a', xTicks: 5, yTicks: 4 });
          PW.plotLine(ctx, axs, edsX, edsY, 'rgba(255,107,94,0.55)', 1.1);
          // The empty universe dashed: its steel and the sky of "ours" merge under red-green colour blindness.
          dashLine(ctx, axs, milX, milY, 'rgba(139,151,184,0.8)', 1.2, [4, 3]);
          PW.plotLine(ctx, axs, oursX, oursY, 'rgba(88,196,246,0.6)', 1.1);
          PW.plotLine(ctx, axs, selfX, selfY, PW.css(C.amber), 2.6);
          ctx.save();
          ctx.strokeStyle = 'rgba(232,236,244,0.4)'; ctx.lineWidth = 1;
          if (ctx.setLineDash) ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(axs.X(0), axs.Y(0)); ctx.lineTo(axs.X(0), axs.Y(A_VIEW));
          ctx.moveTo(axs.X(x0), axs.Y(1)); ctx.lineTo(axs.X(x1), axs.Y(1));
          ctx.stroke();
          ctx.restore();
          dot(ctx, axs.X(0), axs.Y(1), 3.5, PW.css(C.white), false);
          dot(ctx, axs.X(s.t * T_H), axs.Y(Math.min(s.a, A_VIEW)), 5, PW.css(C.amber), true);
          legend(ctx, axs.X(x0 + 0.05 * (x1 - x0)), axs.Y(A_VIEW * 0.93), [[PW.css(C.amber), 'this universe'], [PW.css(C.sky), 'ours'],
            [PW.css(C.coral), 'matter only'], [PW.css(C.steel), 'empty', [4, 3]], [PW.css(C.white), 'today, a = 1']]);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`ds^2 = -c^2dt^2 + a(t)^2\left[\frac{dr^2}{1 - kr^2} + r^2\,d\Omega^2\right]`,
            note: 'The FLRW metric: a space that is the same everywhere, with one scale factor a(t) and one curvature k.' },
          { tex: String.raw`\left(\frac{\dot a}{a}\right)^2 = \frac{8\pi G}{3}\rho - \frac{kc^2}{a^2} + \frac{\Lambda c^2}{3} = H_0^2\left(\Omega_r a^{-4} + \Omega_m a^{-3} + \Omega_k a^{-2} + \Omega_\Lambda\right)`,
            note: 'First Friedmann equation: the expansion rate is set by what the universe contains.' },
          { tex: String.raw`\frac{\ddot a}{a} = -\frac{4\pi G}{3}\left(\rho + \frac{3p}{c^2}\right) + \frac{\Lambda c^2}{3}`,
            note: 'Second Friedmann equation: matter and pressure brake the expansion, Λ pushes it on.' },
          { tex: String.raw`\rho_c = \frac{3H_0^2}{8\pi G},\qquad \Omega_i = \frac{\rho_i}{\rho_c},\qquad \Omega_k = 1 - \Omega_m - \Omega_\Lambda - \Omega_r`,
            note: 'Densities are counted in units of the critical density. What is missing from 1 is curvature.' },
          { tex: String.raw`1 + z = \frac{1}{a},\qquad v = H_0\,d \quad (d \ll c/H_0)`,
            note: "Light stretches with space. Nearby, that looks like a speed that grows with distance: Hubble's law." },
          { tex: String.raw`t_0 = \int_0^1 \frac{da}{a\,H(a)},\qquad \chi_p(t) = \int_0^t \frac{c\,dt'}{a(t')}`,
            note: 'The age of the universe, and the comoving distance light has covered since the start (the particle horizon).' }
        ],
        derive: [
          String.raw`Cosmological principle: on large scales the universe looks the same from every place and in every direction. The only motion that keeps it so is a uniform stretch: every distance is a fixed comoving distance times \( a(t) \). The metric then has one free function, \( a(t) \), and one number, the curvature \( k \).`,
          String.raw`Put this metric and a uniform fluid into Einstein's equations. Two equations come out, for \( \dot a \) and for \( \ddot a \). A Newtonian picture gives the first: a shell at the edge of a ball of matter has kinetic plus potential energy constant, and \( -k \) plays the part of the total energy.`,
          String.raw`Each ingredient thins out in its own way. Energy conservation, \( d(\rho a^3) = -(p/c^2)\,d(a^3) \), gives \( \rho \propto a^{-3} \) for matter (\( p = 0 \)), \( a^{-4} \) for radiation (\( p = \rho c^2/3 \): each photon also loses energy as it stretches), and a constant for vacuum energy (\( p = -\rho c^2 \)).`,
          String.raw`Divide by \( H_0^2 \) and measure densities against \( \rho_c \): this is the form the demo integrates. One ingredient at a time it gives \( a \propto t^{1/2} \) (radiation), \( t^{2/3} \) (matter), \( t \) (empty) and \( e^{Ht} \) (dark energy). They take turns in that order, because they thin out at different rates.`,
          String.raw`Hubble's law: a galaxy at comoving distance \( \chi \) is at \( d = a\chi \), so \( \dot d = \dot a\chi = H d \). This holds at every distance, and beyond \( c/H \) it exceeds \( c \): space stretches, nothing outruns light locally. Light waves stretch with \( a \), so \( 1 + z = a_{\text{now}}/a_{\text{emitted}} \).`,
          String.raw`Age: \( dt = da/(aH) \), integrated from 0 to 1. Matter only gives \( 2/(3H_0) = 9.6 \) Gyr; our mix gives 13.8 Gyr. Light covers \( d\chi = c\,dt/a \). Summed since the start, this is the particle horizon: about 46 billion light-years today, more than \( c \times \) age because space kept stretching behind the light.`,
          String.raw`The demo steps the acceleration equation with RK4 from today (\( a = 1,\ \dot a = H_0 \)) back to the start and on into the future, with \( H_0 = 67.7 \) km/s/Mpc and \( \Omega_r = 9\times10^{-5} \). Named presets other than ours drop the radiation. A model with no \( a = 0 \) in its past is flagged.`,
          String.raw`Scales in the scene: one metre is about 11.6 billion light-years today, and the galaxies are drawn far too large. Each galaxy has the colour of its true redshift as seen from the centre at that moment. Grey ones lie beyond the violet shell: their light has not reached us yet.`
        ],
        tryIt: [
          'Our universe, played from the start. Expected: the expansion slows at first, then speeds up once dark energy takes over, at redshift 0.64, about 6 billion years ago. The age reads 13.8 Gyr.',
          'Choose Matter only. Expected: the age drops to 9.6 Gyr, two thirds of 1/H₀, and q stays at 0.50: always slowing, never stopping.',
          'Choose Closed: big crunch. Expected: the expansion stops at a = 2 and everything falls back. The whole life lasts 90.7 Gyr. On the way in, the galaxies turn blue, near ones first.',
          'Move the sliders to Ω_m = 0 and Ω_Λ = 1.5. Expected: the readout says no Big Bang. This universe shrank, bounced at a = 0.58 and grows again. It allows no redshift above 0.73, and we see galaxies beyond 10, so it is ruled out.'
        ],
        facts: [
          'Edwin Hubble published the relation between distance and velocity of galaxies in 1929.',
          'The cosmic microwave background has a temperature of 2.725 K. It was released at redshift about 1090.',
          'Two teams found in 1998, from distant supernovae, that the expansion is speeding up.',
          'Planck (2018) gives H₀ ≈ 67.4 km/s/Mpc and Ω_m ≈ 0.315. Local distance-ladder measurements give about 73.'
        ],
        refs: [
          'Ryden, Introduction to Cosmology',
          'Dodelson and Schmidt, Modern Cosmology',
          'Weinberg, Cosmology'
        ],
        hood: {
          model: String.raw`A uniform universe with scale factor \( a(t) \), time in units of \( 1/H_0 \): \( \ddot a = -\Omega_r/a^3 - \Omega_m/(2a^2) + \Omega_\Lambda a \), started today with \( a = 1 \), \( \dot a = 1 \). Curvature takes what is left: \( \Omega_k = 1 - \Omega_m - \Omega_\Lambda - \Omega_r \). Fixed: \( H_0 = 67.7 \) km/s/Mpc, so \( 1/H_0 = 14.44 \) Gyr; \( \Omega_r = 9\times10^{-5} \) for our universe and for every slider mix, zero in the other four presets. Sliders: \( \Omega_m \) from 0 to 2 and \( \Omega_\Lambda \) from 0 to 1.5; typed values may reach 5, and −1 to 3 (a negative cosmological constant always ends in a crunch).`,
          method: String.raw`RK4 on \( (a, \dot a) \) with step \( h = \min\big(0.01,\ 0.02\,a/|\dot a|,\ 0.05\sqrt{a/|\ddot a|}\big) \): backward from today to \( a = 10^{-3} \) (the last stretch to \( a = 0 \) is a 400-point midpoint integral) or through a bounce, and forward to \( a = 3.2 \), to a crunch, or to \( 8/H_0 \); at most 30,000 steps each way. The history is built once per mix, resampled on 1,200 equal time steps, and playback only moves a playhead along it: 2 Gyr per second by default (typed 0.1 to 20), a pause of 1.2 s at the end, then again. A turnaround is the first zero of \( a^2\dot a^2 \) beyond today, searched out to \( a = 10^9 \).`,
          observables: String.raw`Age: the time from \( a = 0 \) to today. Hubble rate: \( \pm H_0\sqrt{g}/a^2 \) with \( g = \Omega_r + \Omega_m a + \Omega_k a^2 + \Omega_\Lambda a^4 \), negative while contracting. Deceleration: \( q = (\tfrac12\Omega_m a + \Omega_r - \Omega_\Lambda a^4)/g \); "coasting" means \( |q| < 0.005 \). Fate: "recollapses" if a turnaround exists, with a lifetime twice the time from start to turnaround. Galaxy colour: the redshift \( a_\text{now}/a_\text{emitted} - 1 \) of light reaching the centre at the playhead, from the comoving distance \( \int dt/a \) by the trapezoid rule; grey means no light has arrived yet. The violet shell is the particle horizon.`,
          units: String.raw`At \( a = 1 \) one metre is \( 0.8\,c/H_0 \), about 11.6 billion light-years; the ball of 350 galaxies has comoving radius \( 2.4\,c/H_0 \). The arrows show the recession speed \( \dot a\chi \) at comoving distances 0.8, 1.5 and 2.2 \( c/H_0 \), at 0.5 m per unit of \( c \), all shortened by one common factor when the longest would pass 2.2 m. Galaxies are drawn far too large, and shrink below \( a = 0.15 \) only to keep the early ball readable. At the default speed one second of screen time is 2 billion years.`,
          limits: String.raw`Perfectly smooth: no structure, no perturbations, no recombination. Matter, radiation and a constant Λ only; neutrino masses and the changing count of relativistic species are ignored, so the first moments are schematic, and the 1,200-step grid is about 30 million years coarse for our universe. Galaxies sit at fixed comoving places from the start, though real ones formed later. A turnaround beyond the view (for example \( \Omega_m = 1 \) with the trace of radiation, at \( a \approx 10^4 \)) is reported in the fate row but never shown.`,
          open: String.raw`The Hubble tension: the microwave background read with this model gives \( H_0 \approx 67.4 \) km/s/Mpc, the local distance ladder about 73, and the gap exceeds the quoted errors. Whether dark energy is a constant: surveys of baryon acoustic oscillations since 2024 hint that it may weaken with time, not yet at the level of a discovery. What dark matter is made of. Whether space is exactly flat.`,
          primary: [
            'Friedmann, Zeitschrift für Physik 10, 377 (1922)',
            'Hubble, Proceedings of the National Academy of Sciences 15, 168 (1929)',
            'Riess et al., Astronomical Journal 116, 1009 (1998)',
            'Perlmutter et al., Astrophysical Journal 517, 565 (1999)',
            'Planck Collaboration, Astronomy and Astrophysics 641, A6 (2020)'
          ]
        }
      }
    });
  })();
})();
