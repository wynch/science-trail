(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;
  var MUTED = '#a3adc9', TEXT = '#e8ecf4';
  var FONT = '11px Inter, system-ui, sans-serif';
  var KT300 = 2.4943;                              // kJ/mol: R × 300 K

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function cyl(r, h, material, sides) { return new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, sides || 16), material); }
  function fmt(x, d) {
    if (x !== x) return '?';
    var s = x.toFixed(d === undefined ? 2 : d);
    return parseFloat(s) === 0 ? s.replace('-', '') : s.replace('-', '−');   // true minus sign, as in the other station files
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function num(v, fallback) { v = Number(v); return isFinite(v) ? v : fallback; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  // Rows for data(): n arrays of width w taken from a pool that only grows, so "Copy data" allocates almost nothing.
  function dataRows(pool, n, w) { while (pool.length < n) pool.push(new Array(w)); return pool.slice(0, n); }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  var css = PW.css;
  function rgba(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  function gauss() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(TAU * Math.random()); }
  var SUPS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  // Scientific notation with real superscripts: sci(8.73e-14, 2) = '8.73×10⁻¹⁴'.
  function sci(x, d) {
    if (!isFinite(x)) return '?';
    if (x === 0) return '0';
    var parts = Math.abs(x).toExponential(d === undefined ? 1 : d).split('e'), ex = String(parseInt(parts[1], 10)), sup = '';
    for (var i = 0; i < ex.length; i++) sup += SUPS[ex.charAt(i)] || '';
    return (x < 0 ? '−' : '') + parts[0] + '×10' + sup;
  }

  // A label placed in one call.
  function tag(g, text, x, y, z, h, color) {
    var l = PW.label(text, { h: h || 0.26, color: color || TEXT });
    l.position.set(x, y, z);
    g.add(l);
    return l;
  }
  function at(g, obj, x, y, z) { obj.position.set(x, y, z); g.add(obj); return obj; }
  // One draw call of straight line pieces from a flat [x,y,z, x,y,z, …] list.
  function segments(list, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3));
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: hex, transparent: true, opacity: opacity === undefined ? 0.6 : opacity
    }));
  }
  // Line pieces whose ends are rewritten while the station runs; the buffer is made once, for `count` pieces.
  function liveSegments(count, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    var attr = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    geo.setDrawRange(0, 0);
    var line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: opacity }));
    line.frustumCulled = false;
    return line;
  }
  // A crowd of spheres in one draw call. Colours are set per bead; the matrices are written by the station.
  function crowd(count, radius, sides) {
    var mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(radius, sides || 12, Math.max(6, ((sides || 12) * 2 / 3) | 0)),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
    var m4 = new THREE.Matrix4(), white = new THREE.Color(0xffffff);
    m4.makeScale(0, 0, 0);
    for (var i = 0; i < count; i++) { mesh.setMatrixAt(i, m4); mesh.setColorAt(i, white); }
    mesh.frustumCulled = false;                    // the instances roam; the geometry's own bounds would cull them
    return mesh;
  }
  // Write position and uniform scale of instance i straight into the matrix buffer.
  function put(arr, i, x, y, z, s) {
    var o = i * 16;
    arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
  }
  function tint(mesh, i, col) {
    var a = mesh.instanceColor.array;
    a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b;
  }
  // A vertical gauge: dark rail from y0 up by h, ticks with labels on its right, a title on top.
  // Returns { fill, mark }: a coloured column to scale and a white mark to move.
  function gauge(g, x, y0, h, z, hex, ticks, title, labelDx) {
    var dark = PW.mat(C.ink, { rough: 0.9 });
    at(g, box(0.24, h + 0.16, 0.1, dark), x, y0 + h / 2, z - 0.08);
    var fill = at(g, box(0.12, 1, 0.1, PW.mat(hex, { emissive: 0.8 })), x, y0 + 0.5, z);
    var mark = at(g, box(0.36, 0.04, 0.14, PW.mat(C.white, { emissive: 0.9 })), x, y0, z + 0.02);
    var list = [];
    ticks.forEach(function (t) {
      list.push(x + 0.12, y0 + t[0] * h, z, x + 0.24, y0 + t[0] * h, z);
      if (t[1]) tag(g, t[1], x + (labelDx || 0.46), y0 + t[0] * h, z, 0.16, MUTED);
    });
    g.add(segments(list, C.steel, 0.8));
    if (title) tag(g, title, x, y0 + h + 0.34, z, 0.17, css(hex));
    return {
      fill: fill, mark: mark,
      set: function (f, m) {
        var hh = Math.max(0.004, clamp(f, 0, 1.04) * h);
        fill.scale.y = hh; fill.position.y = y0 + hh / 2;
        mark.position.y = y0 + clamp(m, 0, 1.04) * h;
      }
    };
  }
  // Panel helpers. The frame comes from PW.axes: x0 left, x1 right, y0 top, y1 bottom, all in CSS px.
  function clipTo(ctx, ax) { ctx.save(); ctx.beginPath(); ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0); ctx.clip(); }
  function note(ctx, text, x, y, color, align) {
    ctx.save();
    ctx.font = FONT;
    ctx.fillStyle = color || MUTED;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }
  function stroke(ctx, x0, y0, x1, y1, color, width, dash) {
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
  function ring(ctx, x, y, r, color, filled) {
    if (!isFinite(x + y)) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    if (filled) { ctx.fillStyle = color; ctx.fill(); } else { ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke(); }
    ctx.restore();
  }

  // ───────────────────────── 39. Self-assembly ─────────────────────────
  (function () {
    // ── core:assembly ── pure numbers, no three.js; tested in node
    // A flat coarse-grained amphiphile fluid in reduced units: tail bead diameter σ = 1, energies in k_BT.
    // Each molecule is a rigid rod: one head bead and two tail beads in a line. Water is not drawn; its effect is
    // folded into the tail–tail attraction (an effective free energy, as in Cooke and Deserno's membrane model).
    var NMAX = 200, NBEAD = 3 * NMAX;
    var BOXX = 60, BOXY = 38.75;                     // σ: the periodic box
    var NCX = 24, NCY = 15, NCELL = NCX * NCY;       // cells at least 2.5σ wide: every pair inside the cut-off is in the 3 × 3 block
    var RCUT = 2.5, RCUT2 = RCUT * RCUT;             // cut-off of the tail attraction
    var RMIN2 = Math.pow(2, 1 / 3);                  // r_min² for σ = 1: the bottom of the Lennard-Jones well
    var UCUT = 4 * (Math.pow(RCUT, -12) - Math.pow(RCUT, -6));
    var RLINK = 1.5, RLINK2 = RLINK * RLINK;         // two molecules are linked when two of their tail beads are this close
    var NAGG = 4;                                    // an aggregate has at least this many molecules
    var HEADS = { cone: 1.5, cyl: 1.0 };             // head bead diameter, σ (model values)
    var STEP_T = 0.35, STEP_R = 0.5;                 // largest trial shift (σ) and turn (rad) of one molecule
    var STEP_CT = 1.0, STEP_CR = 0.6;                // the same for a whole cluster, divided by √size and by size
    var TURN_MAX = 12;                               // σ: clusters reaching further than this from their centre only shift
    var A = {
      n: 0, eps: 0, hd: 1.5, dh: 1.25, hh2: 0, ht2: 0, sh2: 0, st2: 0,
      x: new Float64Array(NMAX), y: new Float64Array(NMAX), th: new Float64Array(NMAX),
      bx: new Float64Array(NBEAD), by: new Float64Array(NBEAD),
      head: new Int16Array(NCELL), nxt: new Int16Array(NBEAD), prv: new Int16Array(NBEAD), cell: new Int16Array(NBEAD),
      cid: new Int16Array(NMAX), csize: new Int16Array(NMAX), casp: new Float32Array(NMAX), ncl: 0,
      ccx: new Float64Array(NMAX), ccy: new Float64Array(NMAX), cturn: new Uint8Array(NMAX),
      nx: new Float64Array(NMAX), ny: new Float64Array(NMAX),
      ux: new Float64Array(NMAX), uy: new Float64Array(NMAX), queue: new Int16Array(NMAX),
      hist: new Float32Array(NMAX + 1),
      inAgg: 0, nAgg: 0, meanSize: 0, maxSize: 0, free: 0, aspect: 1, ubind: 0, link: false,
      tried: 0, taken: 0
    };
    var tx = new Float64Array(3), ty = new Float64Array(3);
    function rnd() { return Math.random(); }
    function wrapX(v) { return v - BOXX * Math.floor(v / BOXX); }
    function wrapY(v) { return v - BOXY * Math.floor(v / BOXY); }
    function cellAt(x, y) {
      var cx = (x * NCX / BOXX) | 0, cy = (y * NCY / BOXY) | 0;
      if (cx >= NCX) cx = NCX - 1;
      if (cy >= NCY) cy = NCY - 1;
      return cy * NCX + cx;
    }
    function unlink(b) {
      var p = A.prv[b], n = A.nxt[b];
      if (p >= 0) A.nxt[p] = n; else A.head[A.cell[b]] = n;
      if (n >= 0) A.prv[n] = p;
    }
    function link(b) {
      var c = cellAt(A.bx[b], A.by[b]), h = A.head[c];
      A.cell[b] = c; A.prv[b] = -1; A.nxt[b] = h;
      if (h >= 0) A.prv[h] = b;
      A.head[c] = b;
    }
    // Head diameter and the squared sizes that go with it.
    function setHead(hd) {
      A.hd = hd;
      A.dh = 0.5 * (hd + 1);                         // head centre to first tail centre: the beads touch
      A.sh2 = hd * hd; A.st2 = A.dh * A.dh;          // σ² for head–head and head–tail
      A.hh2 = RMIN2 * A.sh2; A.ht2 = RMIN2 * A.st2;  // their cut-offs: repulsion only
    }
    // The three bead centres of a rod at (x, y) pointing along th: head, tail, tail. Results in tx, ty, wrapped.
    function beads(x, y, th) {
      var c = Math.cos(th), s = Math.sin(th);
      tx[0] = wrapX(x + A.dh * c); ty[0] = wrapY(y + A.dh * s);
      tx[1] = wrapX(x); ty[1] = wrapY(y);
      tx[2] = wrapX(x - c); ty[2] = wrapY(y - s);
    }
    // Energy of one bead (kind 0 head, 1 or 2 tail) at (x, y) with every bead outside the group `skip`.
    // With byCluster the group is the bead's cluster and A.link is set when a tail comes within RLINK of an outside tail.
    function beadEnergy(x, y, kind, skip, byCluster) {
      var cx = (x * NCX / BOXX) | 0, cy = (y * NCY / BOXY) | 0, e = 0, eps = A.eps, hx = 0.5 * BOXX, hy = 0.5 * BOXY;
      if (cx >= NCX) cx = NCX - 1;
      if (cy >= NCY) cy = NCY - 1;
      for (var iy = -1; iy <= 1; iy++) {
        var yy = cy + iy;
        if (yy < 0) yy += NCY; else if (yy >= NCY) yy -= NCY;
        for (var ix = -1; ix <= 1; ix++) {
          var xx = cx + ix;
          if (xx < 0) xx += NCX; else if (xx >= NCX) xx -= NCX;
          for (var j = A.head[yy * NCX + xx]; j >= 0; j = A.nxt[j]) {
            var mj = (j / 3) | 0;
            if ((byCluster ? A.cid[mj] : mj) === skip) continue;
            var dx = x - A.bx[j], dy = y - A.by[j];
            if (dx > hx) dx -= BOXX; else if (dx < -hx) dx += BOXX;
            if (dy > hy) dy -= BOXY; else if (dy < -hy) dy += BOXY;
            var r2 = dx * dx + dy * dy, i2, i6;
            if (kind > 0 && j % 3 > 0) {             // tail and tail: repulsive core plus a well of depth eps
              if (r2 >= RCUT2) continue;
              if (r2 < 0.36) r2 = 0.36;              // guard for fresh overlaps: the wall is finite
              i2 = 1 / r2; i6 = i2 * i2 * i2;
              if (r2 < RMIN2) e += 4 * i6 * (i6 - 1) + 1 - eps;
              else e += eps * (4 * i6 * (i6 - 1) - UCUT) / (1 + UCUT);
              if (r2 < RLINK2) A.link = true;
            } else {                                 // a head is involved: repulsion only (cut and shifted)
              var s2 = kind === 0 && j % 3 === 0 ? A.sh2 : A.st2;
              if (r2 >= RMIN2 * s2) continue;
              if (r2 < 0.36 * s2) r2 = 0.36 * s2;
              i2 = s2 / r2; i6 = i2 * i2 * i2;
              e += 4 * i6 * (i6 - 1) + 1;
            }
          }
        }
      }
      return e;
    }
    function molEnergy(i) {
      var b = 3 * i;
      return beadEnergy(A.bx[b], A.by[b], 0, i, false) + beadEnergy(A.bx[b + 1], A.by[b + 1], 1, i, false) +
        beadEnergy(A.bx[b + 2], A.by[b + 2], 2, i, false);
    }
    function place(i, x, y, th) {
      A.x[i] = wrapX(x); A.y[i] = wrapY(y); A.th[i] = th;
      beads(A.x[i], A.y[i], th);
      for (var k = 0; k < 3; k++) { A.bx[3 * i + k] = tx[k]; A.by[3 * i + k] = ty[k]; }
    }
    // One Metropolis trial for molecule i: a small shift and a small turn about its middle bead.
    function trial(i) {
      var b = 3 * i, k;
      var e0 = molEnergy(i);
      var x = A.x[i] + STEP_T * (2 * rnd() - 1), y = A.y[i] + STEP_T * (2 * rnd() - 1), th = A.th[i] + STEP_R * (2 * rnd() - 1);
      beads(x, y, th);
      var e1 = beadEnergy(tx[0], ty[0], 0, i, false) + beadEnergy(tx[1], ty[1], 1, i, false) + beadEnergy(tx[2], ty[2], 2, i, false);
      var dE = e1 - e0;
      A.tried++;
      if (dE > 0 && rnd() >= Math.exp(-dE)) return false;
      A.taken++;
      for (k = 0; k < 3; k++) unlink(b + k);
      A.x[i] = wrapX(x); A.y[i] = wrapY(y); A.th[i] = th;
      for (k = 0; k < 3; k++) { A.bx[b + k] = tx[k]; A.by[b + k] = ty[k]; link(b + k); }
      return true;
    }
    function sweep() { for (var k = 0, n = A.n; k < n; k++) trial((rnd() * n) | 0); }
    // Put molecule i somewhere free: up to 60 random tries, keeping the first with almost no overlap.
    function drop(i) {
      for (var t = 0; t < 60; t++) {
        place(i, rnd() * BOXX, rnd() * BOXY, rnd() * 2 * Math.PI);
        var save = A.eps;
        A.eps = 0;
        var e = molEnergy(i);
        A.eps = save;
        if (e < 0.5) break;
      }
      for (var k = 0; k < 3; k++) link(3 * i + k);
    }
    function clearCells() { for (var c = 0; c < NCELL; c++) A.head[c] = -1; }
    function scatter(n) {
      clearCells();
      A.n = 0;
      for (var i = 0; i < n; i++) { A.n = i; drop(i); }
      A.n = n;
    }
    // Change the number of molecules. New ones are dropped at random free places; removed ones leave from the end.
    function setCount(n) {
      var i, k;
      n = Math.max(1, Math.min(NMAX, n | 0));
      for (i = A.n; i < n; i++) drop(i);
      for (i = n; i < A.n; i++) for (k = 0; k < 3; k++) unlink(3 * i + k);
      A.n = n;
    }
    // Aggregates: molecules joined by tail contacts, found by a breadth-first walk that also unwraps the periodic
    // box, so each cluster's shape can be measured. Fills cid, csize, casp and the summary numbers.
    function cluster() {
      var n = A.n, i, j, k, c = 0, hx = 0.5 * BOXX, hy = 0.5 * BOXY, q = A.queue;
      for (i = 0; i < n; i++) A.cid[i] = -1;
      for (i = 0; i <= NMAX; i++) A.hist[i] = 0;
      var inAgg = 0, nAgg = 0, maxSize = 0, free = 0, aspSum = 0;
      for (var s = 0; s < n; s++) {
        if (A.cid[s] >= 0) continue;
        var qh = 0, qt = 0;
        q[qt++] = s; A.cid[s] = c; A.ux[s] = A.x[s]; A.uy[s] = A.y[s];
        while (qh < qt) {
          i = q[qh++];
          for (k = 1; k <= 2; k++) {
            var b = 3 * i + k, x = A.bx[b], y = A.by[b];
            var cx = (x * NCX / BOXX) | 0, cy = (y * NCY / BOXY) | 0;
            if (cx >= NCX) cx = NCX - 1;
            if (cy >= NCY) cy = NCY - 1;
            for (var iy = -1; iy <= 1; iy++) {
              var yy = cy + iy;
              if (yy < 0) yy += NCY; else if (yy >= NCY) yy -= NCY;
              for (var ix = -1; ix <= 1; ix++) {
                var xx = cx + ix;
                if (xx < 0) xx += NCX; else if (xx >= NCX) xx -= NCX;
                for (j = A.head[yy * NCX + xx]; j >= 0; j = A.nxt[j]) {
                  if (j % 3 === 0) continue;
                  var mj = (j / 3) | 0;
                  if (A.cid[mj] >= 0) continue;
                  var dx = A.bx[j] - x, dy = A.by[j] - y;
                  if (dx > hx) dx -= BOXX; else if (dx < -hx) dx += BOXX;
                  if (dy > hy) dy -= BOXY; else if (dy < -hy) dy += BOXY;
                  if (dx * dx + dy * dy >= RLINK2) continue;
                  A.cid[mj] = c;
                  dx = A.x[mj] - A.x[i]; dy = A.y[mj] - A.y[i];
                  if (dx > hx) dx -= BOXX; else if (dx < -hx) dx += BOXX;
                  if (dy > hy) dy -= BOXY; else if (dy < -hy) dy += BOXY;
                  A.ux[mj] = A.ux[i] + dx; A.uy[mj] = A.uy[i] + dy;
                  q[qt++] = mj;
                }
              }
            }
          }
        }
        // Shape of this cluster from the gyration tensor of all its beads: aspect = √(λ₁/λ₂).
        var sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, ext = 0;
        for (k = 0; k < qt; k++) {
          i = q[k];
          var co = Math.cos(A.th[i]), si = Math.sin(A.th[i]), px = A.ux[i], py = A.uy[i];
          sx += 3 * px + (A.dh - 1) * co; sy += 3 * py + (A.dh - 1) * si;
          sxx += px * px + (px + A.dh * co) * (px + A.dh * co) + (px - co) * (px - co);
          syy += py * py + (py + A.dh * si) * (py + A.dh * si) + (py - si) * (py - si);
          sxy += px * py + (px + A.dh * co) * (py + A.dh * si) + (px - co) * (py - si);
        }
        sx /= 3; sy /= 3; sxx /= 3; syy /= 3; sxy /= 3;
        sx /= qt; sy /= qt;
        sxx = sxx / qt - sx * sx; syy = syy / qt - sy * sy; sxy = sxy / qt - sx * sy;
        var tr = sxx + syy, df = Math.sqrt(Math.max(0, 0.25 * (sxx - syy) * (sxx - syy) + sxy * sxy));
        var l1 = 0.5 * tr + df, l2 = Math.max(0.5 * tr - df, 0.05);
        for (k = 0; k < qt; k++) {
          i = q[k];
          ext = Math.max(ext, (A.ux[i] - sx) * (A.ux[i] - sx) + (A.uy[i] - sy) * (A.uy[i] - sy));
        }
        A.csize[c] = qt;
        A.casp[c] = qt >= 2 ? Math.sqrt(Math.max(l1, 0.05) / l2) : 1;
        A.ccx[c] = sx; A.ccy[c] = sy;
        A.cturn[c] = Math.sqrt(ext) < TURN_MAX ? 1 : 0;      // small enough to turn as a rigid body inside the periodic box
        A.hist[qt] += qt;
        if (qt >= NAGG) { inAgg += qt; nAgg++; aspSum += qt * A.casp[c]; if (qt > maxSize) maxSize = qt; }
        else free += qt;
        c++;
      }
      A.ncl = c;
      A.inAgg = inAgg; A.nAgg = nAgg; A.maxSize = maxSize; A.free = free;
      A.meanSize = nAgg ? inAgg / nAgg : 0;
      A.aspect = inAgg ? aspSum / inAgg : 1;
    }
    // Mean energy of a molecule inside an aggregate with everything around it, k_BT. Call after cluster().
    function bindEnergy() {
      var s = 0, m = 0;
      for (var i = 0; i < A.n; i++) if (A.csize[A.cid[i]] >= NAGG) { s += molEnergy(i); m++; }
      A.ubind = m ? s / m : 0;
      return A.ubind;
    }
    // Whole clusters drift and turn too: one rigid trial move for each cluster of two or more. Call right after
    // cluster(). A move that would touch another cluster is refused, so the list of clusters stays valid and the
    // reverse move is always on offer (detailed balance).
    function clusterMoves() {
      var n = A.n, i, k, b, moved = 0;
      for (var c = 0; c < A.ncl; c++) {
        var size = A.csize[c];
        if (size < 2) continue;
        var step = STEP_CT / Math.sqrt(size);
        var dx = step * (2 * rnd() - 1), dy = step * (2 * rnd() - 1), e0 = 0, e1 = 0;
        var phi = A.cturn[c] ? STEP_CR / size * (2 * rnd() - 1) : 0, cp = Math.cos(phi), sp = Math.sin(phi);
        var cx = A.ccx[c], cy = A.ccy[c];
        for (i = 0; i < n; i++) {
          if (A.cid[i] !== c) continue;
          for (k = 0; k < 3; k++) { b = 3 * i + k; e0 += beadEnergy(A.bx[b], A.by[b], k, c, true); }
        }
        A.link = false;
        for (i = 0; i < n && !A.link; i++) {
          if (A.cid[i] !== c) continue;
          var rx = A.ux[i] - cx, ry = A.uy[i] - cy;
          A.nx[i] = cx + dx + cp * rx - sp * ry; A.ny[i] = cy + dy + sp * rx + cp * ry;
          beads(A.nx[i], A.ny[i], A.th[i] + phi);
          e1 += beadEnergy(tx[0], ty[0], 0, c, true) + beadEnergy(tx[1], ty[1], 1, c, true) + beadEnergy(tx[2], ty[2], 2, c, true);
        }
        if (A.link) continue;
        var dE = e1 - e0;
        if (dE > 0 && rnd() >= Math.exp(-dE)) continue;
        for (i = 0; i < n; i++) {
          if (A.cid[i] !== c) continue;
          for (k = 0; k < 3; k++) unlink(3 * i + k);
          A.ux[i] = A.nx[i]; A.uy[i] = A.ny[i];
          place(i, A.nx[i], A.ny[i], A.th[i] + phi);
          for (k = 0; k < 3; k++) link(3 * i + k);
        }
        A.ccx[c] = cx + dx; A.ccy[c] = cy + dy;
        moved++;
      }
      return moved;
    }
    // Closed-association model. With aggregates of n molecules, c_total = c₁ + n·c*·(c₁/c*)ⁿ, where c* is the
    // critical micelle concentration. cmcFit finds c* from one measured point; monomersAt solves for c₁.
    function cmcFit(total, free, n) {
      if (!(n > 1.5) || !(free > 0) || !(total - free > 0)) return free;
      return free * Math.pow(n * free / (total - free), 1 / (n - 1));
    }
    function monomersAt(total, cmc, n) {
      if (!(n > 1.5) || !(cmc > 0)) return total;
      var lo = 0, hi = total;
      for (var i = 0; i < 50; i++) {
        var mid = 0.5 * (lo + hi);
        if (mid + n * cmc * Math.pow(mid / cmc, n) > total) hi = mid; else lo = mid;
      }
      return 0.5 * (lo + hi);
    }
    // ── end core:assembly ──

    var W = 9.6, H = W * BOXY / BOXX, BX0 = -5.7, BY0 = 1.0, SC = W / BOXX;     // the box on screen, m, and metres per σ
    var AREA = BOXX * BOXY;
    var SWEEP_RATE = 600, SWEEP_MAX = 11;             // sweeps per second of screen time; most in one frame
    var SETTLE = 4;                                  // s: after a change, wait this long before a point is recorded
    var N_LO = 40, N_STEP = 5, NPT = 33;             // the slider's stops: 40, 45, … 200 molecules
    var NHIST = 30;                                  // histogram bins: sizes 1 … 29, then 30 and more
    var NM_PER_SIGMA = 0.75;                         // model reading: a bilayer six beads thick is 4.5 nm
    var ICX = 4.95, ICY = 6.2, ICS = 0.105, NICON = 30;      // the small picture of the predicted shape
    var controls = [
      { key: 'eps', label: 'Tail stickiness ε', plain: 'Tail stickiness', lvl: 1, min: 0, max: 4, step: 0.1, value: 3, unit: 'k_BT' },
      { key: 'conc', label: 'Molecules in the box', lvl: 1, min: N_LO, max: NMAX, step: N_STEP, value: 140, unit: '' },
      { key: 'shape', label: 'Molecule shape', lvl: 2, type: 'select', value: 'cone', options: [
        { value: 'cone', label: 'Cone (big head): micelles' }, { value: 'cyl', label: 'Cylinder: sheets' }] },
      { key: 'scatter', label: 'Scatter the molecules', lvl: 1, type: 'button' }
    ];
    var st = { eps: 3, shape: '', n: 0, clicks: 0, acc: 0, since: 0, agg: 0, free: 0, nagg: 0, size: 0, asp: 1,
      hdShow: 1.5, lab: 0, ymax: 60, bx: 0, by: 0, bn: 0, bshow: false,
      formed: false, melted: false };                // quest latches: micelles have formed; then they have melted at zero stickiness
    var shown = new Float32Array(NMAX);              // drawn size of each molecule, 0 to 1: new ones grow in, removed ones shrink
    var ptSum = new Float64Array(NPT), ptT = new Float64Array(NPT);          // free molecules × time, and time, at each stop
    var ptX = new Float32Array(NPT), ptY = new Float32Array(NPT);
    var histS = new Float32Array(NHIST + 1);
    var cvX = new Float32Array(81), cvY = new Float32Array(81), dpool = [];
    var mesh, icon, topLabel, iconLabel, gAgg, gSize, bigArrow, bigLabel, built = false;
    var o3 = new THREE.Vector3(), v3 = new THREE.Vector3();
    var colHead = new THREE.Color(C.sky), colTail = new THREE.Color(C.amber);

    function shapeOf(p) { return p.shape === 'cyl' ? 'cyl' : 'cone'; }
    function countOf(p) { return clamp(Math.round(num(p.conc, 140)), 1, NMAX); }
    function clearPoints() { ptSum.fill(0); ptT.fill(0); }
    function stop(n) { return clamp(Math.round((n - N_LO) / N_STEP), 0, NPT - 1); }
    // Area of one molecule over the area of the box: the model's stand-in for a mole fraction.
    function moleFraction(count) { return count * (Math.PI / 4) * (A.hd * A.hd + 2) / AREA; }

    // The picture the packing rule predicts: a ring with tails inside for a big head, two flat rows for a slim one.
    function drawIcon(shape) {
      var arr = icon.instanceMatrix.array, k = 0, j, a, hd = HEADS[shape];
      function bead(x, y, head) {
        put(arr, k, ICX + x * ICS, ICY + y * ICS, 0.3, ICS * (head ? hd : 1));
        tint(icon, k, head ? colHead : colTail);
        k++;
      }
      if (shape === 'cone') {
        for (j = 0; j < 9; j++) {
          a = j * TAU / 9;
          bead(3.7 * Math.cos(a), 3.7 * Math.sin(a), true);
          bead(2.45 * Math.cos(a), 2.45 * Math.sin(a), false);
          bead(1.45 * Math.cos(a), 1.45 * Math.sin(a), false);
        }
      } else {
        for (j = 0; j < 5; j++) for (a = -1; a <= 1; a += 2) {
          bead((j - 2) * 1.12, a * 2.5, true);
          bead((j - 2) * 1.12, a * 1.5, false);
          bead((j - 2) * 1.12, a * 0.5, false);
        }
      }
      for (; k < NICON; k++) put(arr, k, ICX, ICY, 0.3, 0);
      icon.instanceMatrix.needsUpdate = true;
      icon.instanceColor.needsUpdate = true;
      setText(iconLabel, shape === 'cone' ? 'big head: micelle' : 'slim head: sheet');
    }
    function draw(dt) {
      var arr = mesh.instanceMatrix.array, n = A.n, k = dt > 0 ? Math.min(1, dt * 5) : 1, i, b;
      st.hdShow += (A.hd - st.hdShow) * (dt > 0 ? Math.min(1, dt * 6) : 1);
      for (i = 0; i < NMAX; i++) {
        var s = shown[i] + ((i < n ? 1 : 0) - shown[i]) * k;
        shown[i] = s;
        b = 3 * i;
        put(arr, b, BX0 + A.bx[b] * SC, BY0 + A.by[b] * SC, 0.03, s * SC * st.hdShow);
        put(arr, b + 1, BX0 + A.bx[b + 1] * SC, BY0 + A.by[b + 1] * SC, 0, s * SC);
        put(arr, b + 2, BX0 + A.bx[b + 2] * SC, BY0 + A.by[b + 2] * SC, 0, s * SC);
      }
      mesh.instanceMatrix.needsUpdate = true;
      gAgg.set(st.agg, st.agg);
      gSize.set(st.size / 30, st.size / 30);
      // A pointer follows the largest aggregate.
      var big = -1, c;
      for (c = 0; c < A.ncl; c++) if (A.csize[c] >= NAGG && (big < 0 || A.csize[c] > A.csize[big])) big = c;
      if (big < 0) { st.bshow = false; bigArrow.visible = bigLabel.visible = false; }
      else {
        var tx2 = BX0 + wrapX(A.ccx[big]) * SC, ty2 = BY0 + wrapY(A.ccy[big]) * SC, kb = st.bshow && dt > 0 ? Math.min(1, dt * 4) : 1;
        st.bx += (tx2 - st.bx) * kb; st.by += (ty2 - st.by) * kb; st.bn = A.csize[big]; st.bshow = true;
        var up = st.by < BY0 + H - 1.5 ? 1 : -1, ax2 = clamp(st.bx - 0.45, BX0 + 0.9, BX0 + W - 0.9);
        bigArrow.setVec(o3.set(ax2, st.by + up * 1.05, 0.35), v3.set(st.bx - ax2, -up * 0.7, 0));
        bigLabel.position.set(ax2, st.by + up * 1.25, 0.35);
        bigLabel.visible = true;
      }
      if (dt > 0 && (st.lab -= dt) > 0) return;
      st.lab = 0.15;
      if (st.bshow) setText(bigLabel, 'largest: ' + st.bn);
      setText(topLabel, 'ε = ' + fmt(st.eps, 1) + ' k_BT · ' + n + ' molecules · ' + fmt(st.nagg, 0) + (Math.round(st.nagg) === 1 ? ' aggregate' : ' aggregates'));
    }
    // Take the smoothed numbers straight from the last clustering (used after a reset).
    function snap() {
      st.agg = A.inAgg / A.n; st.free = A.free; st.nagg = A.nAgg; st.size = A.meanSize; st.asp = A.aspect;
      for (var k = 0; k <= NHIST; k++) histS[k] = 0;
      for (k = 1; k <= NMAX; k++) histS[Math.min(k, NHIST)] += A.hist[k];
    }
    function applyShape(shape) {
      st.shape = shape;
      setHead(HEADS[shape]);
      clearCells();
      for (var i = 0; i < A.n; i++) { place(i, A.x[i], A.y[i], A.th[i]); for (var k = 0; k < 3; k++) link(3 * i + k); }
      for (i = A.n; i < NMAX; i++) place(i, A.x[i], A.y[i], A.th[i]);       // the ones fading out keep their look
      drawIcon(shape);
    }
    function reset(p) {
      if (!built) return;
      st.eps = A.eps = clamp(num(p.eps, 3), 0, 4);
      st.shape = shapeOf(p);
      setHead(HEADS[st.shape]);
      drawIcon(st.shape);
      st.n = countOf(p);
      scatter(st.n);
      st.clicks = p.scatter | 0;
      st.acc = 0; st.since = 0; st.lab = 0; st.hdShow = A.hd;
      st.formed = false; st.melted = false;
      for (var i = 0; i < NMAX; i++) shown[i] = i < st.n ? 1 : 0;
      clearPoints();
      cluster();
      snap();
      draw(0);
    }

    PW.addStation({
      n: 39,
      title: 'Self-assembly',
      tagline: 'Membranes build themselves',
      hook: 'How do soap molecules build a tiny ball with nobody in charge?',
      quest: [
        { ask: 'Wait for the balls to form, then slide Tail stickiness down to zero.',
          done: function () { return st.melted; },
          win: 'With no stickiness the tails stop holding on to each other, and every ball melts away.' },
        { ask: 'Now slide Tail stickiness back up to 3 or more.',
          done: function () { return st.melted && st.eps >= 2.8 && st.agg > 0.7; },
          win: 'Nobody placed them. Sticky tails hide from the water together, and round balls are what you get.' }
      ],
      bet: { options: ['Heads grab each other', 'Oily tails huddle together', 'Pure luck'], right: 1,
        miss: 'Many think the heads hold the ball, or that it is luck. Heads just face the water; sticky tails, huddling together, build it.' },
      notYet: 'Slimmer molecules like these make sheets: the skin round every cell. How do cells store energy across that skin?',
      notYetAt: 43,
      // No tasks: every number here is a slow, noisy Monte Carlo average (the free count wanders between 8 and 25 of
      // 140 in four 40 s runs at the defaults), so no prediction holds to a tenth and no threshold can be checked on the spot.
      // The why is anchored on those runs: 82 to 94 % in aggregates at 10, 20, 30 and 40 s, mean size 6.0 to 7.9.
      why: { q: 'At Tail stickiness 3, about 85 to 90 % of the 140 molecules sit in balls. The rest stay free, however long you wait. Why do some always stay free?',
        options: ['They have not found a ball yet; in time all join', 'Every ball is full, with no room for one more', 'Freedom to roam the box balances the gain from sticking'],
        answer: 2,
        because: [
          'No. Wait as long as you like: molecules keep leaving the balls as fast as others join, and the free share holds.',
          'Big heads do limit a ball to about 7. But free molecules could always start a new ball, so room is not what keeps them out.',
          'Yes. In a ball a molecule gains stickiness but gives up the whole box. With this few left free the two balance: as many leave as join.'
        ] },
      // No sweep: after 4 s the mixture is still gathering, and every row is a one-second average of a count that keeps wandering.
      sweep: false,
      explore: { title: 'Soap that builds itself',
        text: 'Each molecule has a blue head that likes water and two amber tail beads that avoid it. Water is not drawn. Tails that touch stick, so the molecules gather with tails inside and heads outside: a tiny ball. Nobody gives instructions.' },
      level: 'Upper-division',
      law: 'CMC ≈ e^(Δμ°/k_BT)',
      text: 'Each molecule has a blue head that likes water and two amber tail beads that avoid it. Water is not drawn. Tails that touch stick, so the molecules gather with tails inside and heads outside: a micelle or, with slimmer heads, a sheet like a cell membrane. Nobody gives instructions.',
      controls: controls,
      // Hands on the scene: a tap on the box of molecules scatters them.
      build: function (g) {
        var i, z = 0.3;
        var dark = PW.mat(C.ink, { rough: 0.9 }), wood = PW.mat(C.slate, { rough: 0.75, emissive: 0.1 });
        var cx = BX0 + W / 2, cy = BY0 + H / 2;
        var water = at(g, box(W + 0.3, H + 0.3, 0.1, PW.mat(0x0d1a3a, { rough: 0.9, emissive: 0.25 })), cx, cy, -0.3);       // the water, as a backdrop
        var edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, 0.4)),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.8 }));
        at(g, edge, cx, cy, 0);
        var plinth = at(g, box(W + 0.1, 0.12, 0.9, dark), cx, 0.06, -0.1);
        var postL = at(g, box(0.2, BY0 - 0.27, 0.2, wood), BX0 + 0.9, 0.12 + (BY0 - 0.27) / 2, -0.3);
        var postR = at(g, box(0.2, BY0 - 0.27, 0.2, wood), BX0 + W - 0.9, 0.12 + (BY0 - 0.27) / 2, -0.3);

        mesh = crowd(NBEAD, 0.5, 12);
        for (i = 0; i < NBEAD; i++) tint(mesh, i, i % 3 === 0 ? colHead : colTail);
        g.add(mesh);

        // Legend under the box.
        var dot = new THREE.SphereGeometry(0.13, 14, 10);
        var headDot = at(g, new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color: C.sky })), -5.3, 0.52, z);
        tag(g, 'head: likes water', -4.2, 0.52, z, 0.2, css(C.sky));
        var tailDot = at(g, new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color: C.amber })), -2.6, 0.52, z);
        tag(g, 'tail: avoids water', -1.45, 0.52, z, 0.2, css(C.amber));
        tag(g, 'water fills the box and is not drawn', 1.9, 0.52, z, 0.18, MUTED);

        // Status line and a 10σ scale bar above the box.
        topLabel = tag(g, '', BX0 + 3.4, BY0 + H + 0.42, 0, 0.24);
        var bar = 10 * SC, white = PW.mat(C.paper, { emissive: 0.8 });
        at(g, box(bar, 0.05, 0.05, white), BX0 + W - bar / 2, BY0 + H + 0.3, 0);
        at(g, box(0.04, 0.2, 0.05, white), BX0 + W - bar, BY0 + H + 0.3, 0);
        at(g, box(0.04, 0.2, 0.05, white), BX0 + W, BY0 + H + 0.3, 0);
        tag(g, '10 beads: about ' + fmt(10 * NM_PER_SIGMA, 1) + ' nm', BX0 + W - bar / 2 - 0.2, BY0 + H + 0.62, 0, 0.18, MUTED);

        // Side column: what the packing rule predicts for this shape, then two gauges.
        tag(g, 'packing rule says', ICX, ICY + 0.82, z, 0.17, MUTED);
        icon = crowd(NICON, 0.5, 12);
        g.add(icon);
        iconLabel = tag(g, '', ICX, ICY - 0.72, z, 0.18);
        gAgg = gauge(g, 4.4, 1.35, 2.9, z, C.amber, [[0, '0'], [0.5, '50 %'], [1, '100 %']], 'aggregated', 0.5);
        gSize = gauge(g, 5.4, 1.35, 2.9, z, C.mint, [[0, '0'], [1 / 3, '10'], [2 / 3, '20'], [1, '30']], 'mean size', 0.36);
        bigArrow = PW.arrow(C.paper);
        g.add(bigArrow);
        bigLabel = tag(g, '', 0, 3, 0.35, 0.18, css(C.paper));
        gAgg.mark.visible = false;
        gSize.mark.visible = false;
        // Voyage: the molecules are instanced, so the water box, a legend bead and a gauge column travel on.
        this.anchors = { water: water, headDot: headDot, tailDot: tailDot, aggBar: gAgg.fill };
        this.voyageStands = [plinth, postL, postR];

        built = true;
        var p0 = defaults(controls), k;
        reset(p0);
        // Still frame: let the default mixture find its aggregates. 2000 sweeps (about 0.2 s, once) bring 70 to 90 %
        // of the molecules into micelles; 400 left only about half.
        for (i = 0; i < 200; i++) {
          for (k = 0; k < 10; k++) sweep();
          cluster();
          clusterMoves();
        }
        snap();
        draw(0);
      },
      reset: reset,
      update: function (dt, p) {
        if (!built || !(dt > 0)) return;
        var eps = clamp(num(p.eps, 3), 0, 4), shape = shapeOf(p), n = countOf(p), i, changed = false;
        if (eps !== st.eps) { st.eps = A.eps = eps; clearPoints(); changed = true; }
        if (shape !== st.shape) { applyShape(shape); clearPoints(); changed = true; }
        if (n !== st.n) { st.n = n; setCount(n); changed = true; }
        if ((p.scatter | 0) !== st.clicks) { st.clicks = p.scatter | 0; scatter(n); changed = true; }
        if (changed) st.since = 0;
        st.acc += dt * SWEEP_RATE;
        for (i = 0; i < SWEEP_MAX && st.acc >= 1; i++) { st.acc -= 1; sweep(); }
        if (st.acc > 2) st.acc = 2;
        cluster();
        clusterMoves();
        var w = 1 - Math.exp(-dt / 1.0), k;
        st.agg += (A.inAgg / A.n - st.agg) * w;
        st.free += (A.free - st.free) * w;
        st.nagg += (A.nAgg - st.nagg) * w;
        st.size += (A.meanSize - st.size) * w;
        st.asp += (A.aspect - st.asp) * w;
        if (st.eps >= 2 && st.agg > 0.5) st.formed = true;
        if (st.formed && st.eps < 0.5 && st.agg < 0.1) st.melted = true;
        for (k = 1; k <= NHIST; k++) histS[k] *= 1 - w;
        for (k = 1; k <= NMAX; k++) if (A.hist[k] > 0) histS[Math.min(k, NHIST)] += A.hist[k] * w;
        st.since += dt;
        // A point is recorded only at a stop of the slider: a typed count in between has no slot of its own.
        if (st.since > SETTLE && n >= N_LO && (n - N_LO) % N_STEP === 0) { k = stop(n); ptSum[k] += A.free * dt; ptT[k] += dt; }
        draw(dt);
      },
      readout: function () {
        var n = A.n, total = n / AREA, free = Math.max(st.free, 0);
        var some = st.agg > 0.08 && st.size >= NAGG;
        var ub = some ? bindEnergy() : 0, x1 = moleFraction(Math.max(free, 0.5)), dmu = Math.log(x1);
        return [
          ['Molecules in aggregates', fmt(100 * st.agg, 0) + ' % of ' + n],
          ['Aggregates', some ? fmt(st.nagg, 0) + ', mean size ' + fmt(st.size, 1) + ' molecules, ' + fmt(st.asp, 1) + ' times as long as wide'
            : 'none that last (4 or more molecules count)'],
          ['Free molecules against all', fmt(free, 0) + ' of ' + n + ': ' + fmt(free / AREA, 3) + ' against ' + fmt(total, 3) + ' per σ²'],
          ['Energy of a molecule inside an aggregate', some ? fmt(ub, 1) + ' k_BT = ' + fmt(ub * KT300, 0) + ' kJ/mol at 300 K' : 'no aggregate to measure'],
          ['Transfer free energy, k_BT·ln X₁', some ? fmt(dmu, 1) + ' k_BT = ' + fmt(dmu * KT300, 1) + ' kJ/mol at 300 K (X₁ = ' + fmt(x1, 3) + ')'
            : 'below the CMC: nothing to read yet']
        ];
      },
      readoutCore: 2,
      data: function () {
        var m = 0, k, rows;
        for (k = 0; k < NPT; k++) if (ptT[k] > 0.5) m++;
        rows = dataRows(dpool, Math.max(m, 1), 3);
        if (!m) { rows[0][0] = A.n; rows[0][1] = Math.max(st.free, 0); rows[0][2] = 0; }       // nothing averaged yet: the live count
        for (k = 0, m = 0; k < NPT; k++) if (ptT[k] > 0.5) { rows[m][0] = N_LO + k * N_STEP; rows[m][1] = ptSum[k] / ptT[k]; rows[m][2] = ptT[k]; m++; }
        return { title: 'Free molecules against molecules in the box at ε = ' + fmt(st.eps, 1) + ' k_BT (a row averaged over 0 s is the live count)',
          cols: ['molecules in the box', 'free molecules (time average)', 'averaged over (s)'], rows: rows };
      },
      panel: {
        title: 'Free molecules level off at the CMC',
        draw: function (ctx, w, h) {
          var i, k, m = 0, top = 0, n = A.n, wl = Math.round(w * 0.6), wr = w - wl;
          for (k = 0; k < NPT; k++) if (ptT[k] > 0.5) { ptX[m] = N_LO + k * N_STEP; ptY[m] = ptSum[k] / ptT[k]; if (ptY[m] > top) top = ptY[m]; m++; }
          top = Math.max(top, st.free);
          if (top > 0.9 * st.ymax && st.ymax < 200) st.ymax += 20;
          else if (top < 0.55 * (st.ymax - 20) && st.ymax > 60) st.ymax -= 20;
          var opt = { xmin: 0, xmax: 200, ymin: 0, ymax: st.ymax, xLabel: 'molecules in the box', yLabel: 'free molecules', xTicks: 4, yTicks: 4 };
          var ax = PW.axes(ctx, wl, h, opt);
          // Below the CMC every molecule is free: the diagonal.
          clipTo(ctx, ax);
          stroke(ctx, ax.X(0), ax.Y(0), ax.X(st.ymax), ax.Y(st.ymax), 'rgba(232,236,244,0.4)', 1, [3, 3]);
          ctx.restore();
          // The closed-association curve through the live point.
          var some = st.agg > 0.08 && st.size >= NAGG && st.free > 0.5;
          if (some) {
            var cmc = cmcFit(n, st.free, st.size);
            for (i = 0; i <= 80; i++) { cvX[i] = 2.5 * i; cvY[i] = monomersAt(cvX[i], cmc, st.size); }
            PW.plotLine(ctx, ax, cvX, cvY, css(C.amber), 2);
            if (cmc < st.ymax) {
              stroke(ctx, ax.x0, ax.Y(cmc), ax.x1, ax.Y(cmc), rgba(C.amber, 0.55), 1, [2, 3]);
              note(ctx, 'CMC ≈ ' + fmt(cmc, 0), ax.x1 - 4, ax.Y(cmc) - 7, css(C.amber), 'right');
            }
          }
          PW.plotDots(ctx, ax, ptX.subarray(0, m), ptY.subarray(0, m), css(C.white), 2.4);
          ring(ctx, ax.X(n), ax.Y(Math.min(st.free, st.ymax)), 4.5, css(C.sky), false);
          note(ctx, 'all free', ax.x0 + 5, ax.y0 + 9, 'rgba(232,236,244,0.7)');
          note(ctx, some ? 'ideal: aggregates of ' + fmt(st.size, 0) : 'no aggregates yet', ax.x0 + 5, ax.y0 + 22, css(C.amber));
          // The convention of this fit: c* is the free count at which aggregates are as many as free molecules.
          if (some) note(ctx, 'CMC: as many as free ones', ax.x0 + 5, ax.y0 + 35, css(C.amber));
          note(ctx, 'counted (move the slider)', ax.x0 + 5, ax.y0 + (some ? 48 : 35), css(C.white));

          // Right: how the molecules are shared among aggregate sizes.
          var hmax = 10;
          for (k = 1; k <= NHIST; k++) if (histS[k] > hmax) hmax = histS[k];
          hmax = 10 * Math.ceil(hmax / 10);
          ctx.save();
          ctx.translate(wl, 0);
          var ah = PW.axes(ctx, wr, h, { xmin: 0, xmax: NHIST + 1, ymin: 0, ymax: hmax, xLabel: 'aggregate size', yLabel: 'molecules', xTicks: 1, yTicks: 2 });
          clipTo(ctx, ah);
          var bw = Math.max(1, (ah.x1 - ah.x0) / (NHIST + 1) - 1);
          for (k = 1; k <= NHIST; k++) {
            if (!(histS[k] > 0.05)) continue;
            ctx.fillStyle = k < NAGG ? rgba(C.sky, 0.85) : rgba(C.amber, 0.9);
            var yb = ah.Y(histS[k]);
            ctx.fillRect(ah.X(k) - bw / 2, yb, bw, ah.y1 - yb);
          }
          ctx.restore();
          note(ctx, 'free', ah.x1 - 4, ah.y0 + 9, css(C.sky), 'right');
          note(ctx, 'aggregates', ah.x1 - 4, ah.y0 + 22, css(C.amber), 'right');
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\Delta G_{\text{oil}\to\text{water}} = \Delta H - T\Delta S \approx +3.5\ \mathrm{kJ/mol}\ \text{per}\ \mathrm{CH_2}, \qquad \Delta H \approx 0,\ \ \Delta S < 0 \ \text{ at } 25\,^\circ\mathrm{C}`,
            note: 'The hydrophobic effect. Putting a tail in water costs free energy because the water loses entropy, not because bonds break.' },
          { tex: String.raw`\mu = \mu_1^\circ + k_BT\ln X_1 = \mu_N^\circ + \frac{k_BT}{N}\ln\frac{X_N}{N} \quad\Longrightarrow\quad X_N = N\left[X_1\,e^{(\mu_1^\circ-\mu_N^\circ)/k_BT}\right]^{N}`,
            note: 'One chemical potential for a molecule, free or in an aggregate of N. X₁ and X_N are the mole fractions of molecules found free and in aggregates of N.' },
          { tex: String.raw`X_{\mathrm{CMC}} \approx e^{\Delta\mu^\circ/k_BT}, \qquad \Delta\mu^\circ = \mu_N^\circ - \mu_1^\circ < 0`,
            note: 'The critical micelle concentration. Above it, free molecules stay near this level and everything added goes into aggregates.' },
          { tex: String.raw`p = \frac{v}{a_0\,l_c}: \qquad p < \tfrac13\ \text{spheres}, \quad \tfrac13 < p < \tfrac12\ \text{cylinders}, \quad \tfrac12 < p < 1\ \text{bilayers}`,
            note: 'The packing parameter: tail volume v over head area a₀ times tail length l_c. The shape of the molecule picks the shape of the aggregate.' },
          { tex: String.raw`E_{\text{bend}} = \frac{\kappa}{2}\int \left(c_1 + c_2 - c_0\right)^2 dA, \qquad \kappa \approx 10\text{–}25\ k_BT`,
            note: 'Helfrich\'s bending energy of a membrane with curvatures c₁ and c₂. The stiffness κ is a few tens of k_BT: firm against heat, soft enough for a cell to bend.' },
          { tex: String.raw`U_{\text{tail-tail}}(r) = U_{\text{rep}}(r) + \varepsilon\,w(r), \qquad w(r) = \begin{cases} -1 & r < 2^{1/6}\sigma \\ 4\left[(\sigma/r)^{12} - (\sigma/r)^{6}\right] & r \ge 2^{1/6}\sigma \end{cases}`,
            note: 'The model run here. Every pair of beads has the same repulsive core; only tail beads also attract, with a Lennard-Jones well of depth ε, cut at 2.5σ, shifted to zero there and rescaled so that the depth stays ε.' }
        ],
        derive: [
          String.raw`Water molecules hold each other by hydrogen bonds. A hydrocarbon tail cannot join in. The water next to it keeps its bonds, but only by lining up around the tail, so it has fewer ways to arrange itself: its entropy drops. At room temperature \( \Delta H \approx 0 \) and \( -T\Delta S > 0 \). Measured transfer free energies are about 3.5 kJ/mol for each \( \mathrm{CH_2} \) group, so a 12-carbon tail costs roughly \( 42\ \mathrm{kJ/mol} \approx 17\,k_BT \) to keep in water.`,
          String.raw`The head group is charged or polar and is happy in water. A molecule with both parts can please both only in company: tails together, heads outside. No covalent bond forms. The molecules are held by weak forces of a few \( k_BT \) each and trade places all the time. That is self-assembly: the structure is the free-energy minimum of many loose parts.`,
          String.raw`Let a molecule in an aggregate of \( N \) have the standard chemical potential \( \mu_N^\circ \). In equilibrium \( \mu \) is the same everywhere: \( \mu_1^\circ + k_BT\ln X_1 = \mu_N^\circ + (k_BT/N)\ln(X_N/N) \). The last term is the mixing entropy of the aggregate, shared among its \( N \) members. Solving gives \( X_N = N\,[X_1 e^{(\mu_1^\circ-\mu_N^\circ)/k_BT}]^N \).`,
          String.raw`The bracket is raised to the power \( N \). While \( X_1 e^{-\Delta\mu^\circ/k_BT} \) is well below 1, \( X_N \) is tiny. As the bracket nears 1, \( X_N \) shoots up, and the bracket can never pass 1 because \( X_N \) cannot. So free molecules stop rising near \( X_{\mathrm{CMC}} \approx e^{\Delta\mu^\circ/k_BT} \). For the detergent SDS the CMC is 8 mM, a mole fraction of \( 1.4\times10^{-4} \) in 55.5 M water: \( \Delta\mu^\circ = k_BT\ln X = -8.8\,k_BT = -22\ \mathrm{kJ/mol} \).`,
          String.raw`Which shape? Let each molecule have tail volume \( v \), head area \( a_0 \) and tail length \( l_c \). A sphere of radius \( R \) holds \( N = 4\pi R^3/3v \) tails under \( N = 4\pi R^2/a_0 \) heads, so \( R = 3v/a_0 \). No tail can reach further than \( l_c \), so spheres need \( p = v/a_0 l_c \le 1/3 \). A cylinder has \( R = 2v/a_0 \): \( p \le 1/2 \). A flat bilayer has half-thickness \( v/a_0 \): \( p \le 1 \). One-tailed detergents with big heads are cones and make micelles. Two-tailed lipids are cylinders and make bilayers.`,
          String.raw`A bilayer is two layers of lipid, tails to tails: about 3 nm of oil between two layers of heads, 4 to 5 nm in all. Its edge would expose tails to water, so a sheet closes into a bag: a vesicle, the start of a cell. Bending costs \( \tfrac{\kappa}{2}(c_1+c_2)^2 \) per area. For a sphere this adds up to \( 8\pi\kappa \approx 500\,k_BT \) (with \( \kappa = 20\,k_BT \)), whatever its size.`,
          String.raw`The model. Each molecule is a rigid rod of three beads in a flat periodic box, moved by Metropolis Monte Carlo: a small random shift and turn is accepted with probability \( \min(1, e^{-\Delta E/k_BT}) \). Whole clusters also shift and turn. Water is left out; its entropy is folded into \( \varepsilon \), which is an effective free energy per pair of touching tail beads. In this flat world a micelle is a disc (the cut through a cylinder, so its limit is \( p = 1/2 \)) and a bilayer is a stripe.`,
          String.raw`Reading the numbers. Molecules joined by tail contacts within \( 1.5\sigma \) form a cluster; four or more count as an aggregate. \( X_1 \) is the area of the free molecules over the area of the box. The CMC on the graph follows another convention. It is a fit of the simplest model, aggregates of one size \( n \), counted in molecules per box: the number of free molecules at which there are as many aggregates as free molecules. As a share of the area that is \( e^{\,n\Delta\mu^\circ/((n-1)k_BT)} \): below \( e^{\Delta\mu^\circ/k_BT} \) for small aggregates, and equal to it when \( n \) is large. With only 200 molecules the CMC must be high to be seen at all, so \( \varepsilon \) is small and \( \Delta\mu^\circ \) is a few \( k_BT \). Real lipids have \( \Delta\mu^\circ \) of \( -20\,k_BT \) or lower and a CMC far below a micromolar: membranes do not dissolve.`
        ],
        tryIt: [
          'Leave the defaults and watch for 20 seconds. Expected: 85 to 90 % of the 140 molecules gather into 16 to 20 round micelles of about 7 each, heads out and tails in, while 12 to 23 stay free. The histogram shows a hump around 7 or 8. Molecules join and leave all the time.',
          'Set ε to 0, then to 2.2, then back to 3. Expected: at 0, within about 6 seconds every aggregate is gone (at most 1 % left by chance contacts). At 2.2 only about half of the molecules aggregate, in a dozen loose groups of about 5 that keep breaking up; 65 to 80 stay free and the histogram has no hump: it runs flat, then falls. Micelles of one preferred size need stickier tails: back at ε = 3 the hump returns.',
          'At ε = 3 move the number of molecules from 40 to 200 in steps of 20, waiting about 15 seconds at each stop; then repeat at ε = 2.2. Expected: at ε = 3 the white points stay level, scattered around 18 (between about 10 and 27), well below the dashed line: what you add goes into micelles. That level is the CMC. At ε = 2.2 the points first climb close to the dashed line (about 36 of 40 free, 50 of 60), then level off near 70 from about 120 molecules on.',
          'At ε = 3 wait for micelles, then choose Cylinder. Expected: over a minute the round micelles merge into fewer, larger, flatter patches with heads on both faces: mean size 11 to 15 instead of about 7, and a more stretched shape (1.7 to 2.1 times as long as wide, against about 1.5).'
        ],
        facts: [
          'A lipid bilayer is about 4 to 5 nm thick. Its bending stiffness is roughly 10 to 25 k_BT.',
          'The detergent SDS forms micelles above about 8 mM in water at 25 °C. Each holds about 60 molecules.',
          'Singer and Nicolson proposed the fluid mosaic model of the cell membrane in 1972: proteins afloat in a two-dimensional liquid of lipids.',
          'Model values here: head diameters 1.5σ (cone) and 1.0σ (cylinder), the cut-offs, the rule of four for an aggregate, and the reading of one bead as about 0.75 nm (a bilayer six beads thick is then 4.5 nm). One second on screen is 600 Monte Carlo sweeps; it is not a physical time.'
        ],
        refs: [
          'Israelachvili, Intermolecular and Surface Forces',
          'Tanford, The Hydrophobic Effect',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell'
        ],
        hood: {
          model: String.raw`A flat fluid of up to 200 rigid rods in a periodic box of 60 × 38.75σ. Each rod is three beads in a line: a head of diameter 1.5σ (cone) or 1.0σ (cylinder), then two tail beads of diameter σ, all touching. Any pair with a head repels through \( 4[(s/r)^{12} - (s/r)^6] + 1 \) for \( r < 2^{1/6}s \), with \( s \) the mean of the two diameters. Two tails feel the same core minus ε inside \( 2^{1/6}\sigma \), and outside it \( \varepsilon\,[u(r) - u(2.5)]/[1 + u(2.5)] \) with \( u = 4(r^{-12} - r^{-6}) \), ending at 2.5σ. Energies are in \( k_BT \). Distances below 0.6 of the contact distance are treated as 0.6, a guard for fresh overlaps. Water is not there: ε stands for its effect.`,
          method: String.raw`Metropolis Monte Carlo. One sweep is one trial per molecule on average: a shift of up to 0.35σ along each axis and a turn of up to 0.5 rad about the middle bead, accepted with probability \( \min(1, e^{-\Delta E}) \). Neighbours are found through a 24 × 15 cell list. The screen runs 600 sweeps per second, at most 11 per frame. Once per frame the clusters are found, and each cluster of two or more gets one rigid trial move (shift up to \( 1/\sqrt{\text{size}} \) σ, turn up to 0.6/size rad if it reaches less than 12σ from its centre), refused if it would touch another cluster, which keeps detailed balance. Start: random places, re-drawn up to 60 times to avoid overlap. The still frame has run 2,000 sweeps.`,
          observables: String.raw`Two molecules are linked when two of their tail beads are within 1.5σ; a linked group of four or more is an aggregate, anything smaller counts as free. Shares, counts, mean size and shape are smoothed with a one-second memory. Shape is \( \sqrt{\lambda_1/\lambda_2} \) of the gyration tensor of a cluster's beads, averaged by size. White points are time averages of the free count at each slider stop, started 4 s after any change. The amber curve is the closed-association model \( N = c_1 + n\,c^*(c_1/c^*)^n \), with \( n \) the live mean size and \( c^* \) fixed by the live point. The energy row averages each aggregated molecule's energy with everything around it; \( X_1 \) is the area of the free molecules over the area of the box.`,
          units: String.raw`Lengths in σ, read as about 0.75 nm so that a bilayer six beads thick is 4.5 nm; this reading is a choice. Energies in \( k_BT \), quoted in kJ/mol at 300 K (\( k_BT = 2.494 \) kJ/mol). Concentration is a count in the box or an area fraction, not mol/L. A sweep is not a time step: Monte Carlo moves give the right balance but not the right dynamics, so "600 sweeps per second" sets only how fast the picture changes. Beads are drawn at 0.16 m per σ.`,
          limits: String.raw`Two dimensions: a micelle is a disc and a bilayer a stripe, so vesicles, pores and the bending energy quoted in Theory cannot appear. No solvent and no hydrodynamics. The rods are rigid, so tails have no chain entropy and there is no gel or fluid phase of the tails. With at most 200 molecules the CMC must be reachable, which forces ε near 3 \( k_BT \) and micelles of about 7; a real detergent such as SDS gains about 9 \( k_BT \) per molecule and forms micelles of about 60, and lipids gain 20 or more. The rule of four, the 1.5σ link distance and the one-size fit all shift the numbers. The fitted CMC follows the convention stated in the legend, not \( e^{\Delta\mu^\circ/k_BT} \).`,
          open: String.raw`The hydrophobic effect depends on size in a way still being mapped: around a small solute water keeps its hydrogen bonds and the cost is entropy and grows with volume, while a surface wider than about 1 nm breaks bonds and the cost grows with area (Lum, Chandler and Weeks, 1999; Chandler, 2005). Whether living membranes hold small, short-lived lipid "rafts" (Simons and Ikonen, 1997), and how large and long-lived they are, remains disputed. How the first cell-like bags formed from simple fatty acids is studied in origin-of-life chemistry.`,
          primary: [
            'J. N. Israelachvili, D. J. Mitchell and B. W. Ninham, J. Chem. Soc., Faraday Trans. 2 72, 1525 (1976)',
            'W. Helfrich, Z. Naturforsch. C 28, 693 (1973)',
            'I. R. Cooke, K. Kremer and M. Deserno, Phys. Rev. E 72, 011506 (2005)',
            'D. Chandler, Nature 437, 640 (2005)',
            'S. J. Singer and G. L. Nicolson, Science 175, 720 (1972)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 40. Proteins ─────────────────────────
  (function () {
    // ── core:fold ── pure numbers, no three.js; tested in node
    // The HP model on a square lattice. Each bead is H (water-fearing) or P (water-loving). The energy is −ε for
    // every pair of H beads on neighbouring sites that are not neighbours along the chain. ε = 1, k_B = 1.
    var NCH = 36;                                    // longest chain
    var GRID = 256, GMID = GRID >> 1;                // the chain lives on a GRID × GRID board and is re-centred when it wanders
    var EDGE_LO = 48, EDGE_HI = GRID - 48;
    var P_END = 0.1, P_CORNER = 0.5, P_CRANK = 0.75; // cumulative odds of the move kinds; the rest are pivots
    var F = {
      n: 0, E: 0, T: 0,                              // T is set, with its table of Boltzmann factors, by setT
      hp: new Uint8Array(NCH), x: new Int16Array(NCH), y: new Int16Array(NCH),
      occ: new Int8Array(GRID * GRID),               // bead index + 1 on each site, 0 if empty
      sx: new Int16Array(NCH), sy: new Int16Array(NCH),
      boltz: new Float64Array(NCH + 2),
      best: 0, bx: new Int16Array(NCH), by: new Int16Array(NCH), bestAt: 0,       // lowest energy seen, its fold, and a change counter
      shx: 0, shy: 0,                                // how far the board has been shifted since the scene last looked
      hist: new Float64Array(NCH + 1), sumE: 0, cnt: 0,
      tried: 0, taken: 0, stray: false
    };
    function frand() { return Math.random(); }
    function setSeq(str) {
      var n = Math.min(NCH, str.length);
      F.n = n;
      for (var i = 0; i < n; i++) F.hp[i] = str.charAt(i) === 'H' ? 1 : 0;
    }
    function setT(T) {
      F.T = T;
      for (var k = 0; k < F.boltz.length; k++) F.boltz[k] = Math.exp(-k / T);
    }
    function fillBoard() {
      F.occ.fill(0);
      for (var i = 0; i < F.n; i++) F.occ[F.y[i] * GRID + F.x[i]] = i + 1;
    }
    // Number of H–H contacts, counted from scratch: each H bead looks right and up.
    function contacts() {
      var c = 0, occ = F.occ;
      for (var i = 0; i < F.n; i++) {
        if (!F.hp[i]) continue;
        var s = F.y[i] * GRID + F.x[i], j = occ[s + 1] - 1;
        if (j >= 0 && F.hp[j] && j !== i - 1 && j !== i + 1) c++;
        j = occ[s + GRID] - 1;
        if (j >= 0 && F.hp[j] && j !== i - 1 && j !== i + 1) c++;
      }
      return c;
    }
    // H neighbours bead i would have at (x, y), leaving out itself and its two chain neighbours.
    function near(i, x, y) {
      var occ = F.occ, s = y * GRID + x, c = 0, j;
      j = occ[s + 1] - 1; if (j >= 0 && F.hp[j] && j !== i && j !== i - 1 && j !== i + 1) c++;
      j = occ[s - 1] - 1; if (j >= 0 && F.hp[j] && j !== i && j !== i - 1 && j !== i + 1) c++;
      j = occ[s + GRID] - 1; if (j >= 0 && F.hp[j] && j !== i && j !== i - 1 && j !== i + 1) c++;
      j = occ[s - GRID] - 1; if (j >= 0 && F.hp[j] && j !== i && j !== i - 1 && j !== i + 1) c++;
      return c;
    }
    // Lay the chain out straight along x, centred on (cx, cy); the middle of the board if no place is given.
    function stretch(cx, cy) {
      var n = F.n, x0 = (cx === undefined ? GMID : Math.round(cx)) - (n >> 1), y0 = cy === undefined ? GMID : Math.round(cy);
      for (var i = 0; i < n; i++) { F.x[i] = x0 + i; F.y[i] = y0; }
      fillBoard();
      F.E = 0;
    }
    function recentre() {
      var n = F.n, i, x0 = GRID, x1 = 0, y0 = GRID, y1 = 0;
      for (i = 0; i < n; i++) {
        if (F.x[i] < x0) x0 = F.x[i]; if (F.x[i] > x1) x1 = F.x[i];
        if (F.y[i] < y0) y0 = F.y[i]; if (F.y[i] > y1) y1 = F.y[i];
      }
      var dx = GMID - ((x0 + x1) >> 1), dy = GMID - ((y0 + y1) >> 1);
      for (i = 0; i < n; i++) { F.x[i] += dx; F.y[i] += dy; }
      fillBoard();
      F.shx += dx; F.shy += dy;
      F.stray = false;
    }
    function accept(dE) { return dE <= 0 || frand() < F.boltz[dE]; }
    // Move one bead to (x, y) if the site is free and Metropolis agrees.
    function moveOne(i, x, y) {
      if (F.occ[y * GRID + x]) return false;
      var dE = F.hp[i] ? near(i, F.x[i], F.y[i]) - near(i, x, y) : 0;
      if (!accept(dE)) return false;
      F.occ[F.y[i] * GRID + F.x[i]] = 0;
      F.occ[y * GRID + x] = i + 1;
      F.x[i] = x; F.y[i] = y; F.E += dE;
      if (x < EDGE_LO || x >= EDGE_HI || y < EDGE_LO || y >= EDGE_HI) F.stray = true;
      return true;
    }
    var DIRX = [1, 0, -1, 0], DIRY = [0, 1, 0, -1];
    // End move: an end bead hops to one of the four sites around its neighbour (its own site counts as taken).
    function tryEnd() {
      var i = frand() < 0.5 ? 0 : F.n - 1, nb = i === 0 ? 1 : F.n - 2, d = (frand() * 4) | 0;
      return moveOne(i, F.x[nb] + DIRX[d], F.y[nb] + DIRY[d]);
    }
    // Corner flip: a bead at a corner hops across the diagonal.
    function tryCorner() {
      var i = 1 + ((frand() * (F.n - 2)) | 0), a = i - 1, b = i + 1;
      if (F.x[a] === F.x[b] || F.y[a] === F.y[b]) return false;
      return moveOne(i, F.x[a] + F.x[b] - F.x[i], F.y[a] + F.y[b] - F.y[i]);
    }
    // Crankshaft: two beads at the bottom of a U flip to the other side.
    function tryCrank() {
      var n = F.n, i = (frand() * (n - 3)) | 0, a = i + 1, b = i + 2, c = i + 3, occ = F.occ;
      var dx = F.x[c] - F.x[i], dy = F.y[c] - F.y[i];
      if (dx * dx + dy * dy !== 1) return false;
      var ax = 2 * F.x[i] - F.x[a], ay = 2 * F.y[i] - F.y[a], bx = 2 * F.x[c] - F.x[b], by = 2 * F.y[c] - F.y[b];
      if (occ[ay * GRID + ax] || occ[by * GRID + bx]) return false;
      var ox = F.x[a], oy = F.y[a], px = F.x[b], py = F.y[b];
      var before = (F.hp[a] ? near(a, ox, oy) : 0) + (F.hp[b] ? near(b, px, py) : 0);
      occ[oy * GRID + ox] = 0; occ[py * GRID + px] = 0;
      occ[ay * GRID + ax] = a + 1; occ[by * GRID + bx] = b + 1;
      F.x[a] = ax; F.y[a] = ay; F.x[b] = bx; F.y[b] = by;
      var dE = before - ((F.hp[a] ? near(a, ax, ay) : 0) + (F.hp[b] ? near(b, bx, by) : 0));
      if (accept(dE)) {
        F.E += dE;
        if (ax < EDGE_LO || ax >= EDGE_HI || ay < EDGE_LO || ay >= EDGE_HI) F.stray = true;
        return true;
      }
      occ[ay * GRID + ax] = 0; occ[by * GRID + bx] = 0;
      occ[oy * GRID + ox] = a + 1; occ[py * GRID + px] = b + 1;
      F.x[a] = ox; F.y[a] = oy; F.x[b] = px; F.y[b] = py;
      return false;
    }
    // Pivot: one side of the chain turns or mirrors as a rigid body about a bead. The seven operations are the
    // symmetries of the square without the identity; each has its inverse in the set. Which side moves depends
    // only on the bead chosen, so the reverse move is offered with the same chance.
    function tryPivot() {
      var n = F.n, k = 1 + ((frand() * (n - 2)) | 0), op = (frand() * 7) | 0, occ = F.occ;
      var lo, hi, i, dx, dy, nx, ny, px = F.x[k], py = F.y[k];
      if (2 * k >= n - 1) { lo = k + 1; hi = n - 1; } else { lo = 0; hi = k - 1; }       // the shorter side moves: the same change of shape, less travel
      for (i = lo; i <= hi; i++) occ[F.y[i] * GRID + F.x[i]] = 0;
      var free = true;
      for (i = lo; i <= hi; i++) {
        dx = F.x[i] - px; dy = F.y[i] - py;
        if (op === 0) { nx = -dy; ny = dx; } else if (op === 1) { nx = -dx; ny = -dy; } else if (op === 2) { nx = dy; ny = -dx; }
        else if (op === 3) { nx = -dx; ny = dy; } else if (op === 4) { nx = dx; ny = -dy; } else if (op === 5) { nx = dy; ny = dx; }
        else { nx = -dy; ny = -dx; }
        nx += px; ny += py;
        F.sx[i] = nx; F.sy[i] = ny;
        if (occ[ny * GRID + nx]) { free = false; break; }
      }
      if (free) {
        // Swap in the new places, count, and swap back if Metropolis refuses.
        for (i = lo; i <= hi; i++) {
          nx = F.sx[i]; ny = F.sy[i]; F.sx[i] = F.x[i]; F.sy[i] = F.y[i]; F.x[i] = nx; F.y[i] = ny;
          occ[ny * GRID + nx] = i + 1;
        }
        var E1 = -contacts();
        if (accept(E1 - F.E)) {
          F.E = E1;
          for (i = lo; i <= hi; i++) if (F.x[i] < EDGE_LO || F.x[i] >= EDGE_HI || F.y[i] < EDGE_LO || F.y[i] >= EDGE_HI) F.stray = true;
          return true;
        }
        for (i = lo; i <= hi; i++) { occ[F.y[i] * GRID + F.x[i]] = 0; F.x[i] = F.sx[i]; F.y[i] = F.sy[i]; }
      }
      for (i = lo; i <= hi; i++) occ[F.y[i] * GRID + F.x[i]] = i + 1;
      return false;
    }
    function keepBest() {
      F.best = F.E; F.bestAt++;
      for (var i = 0; i < F.n; i++) { F.bx[i] = F.x[i]; F.by[i] = F.y[i]; }
    }
    // Run `count` Monte Carlo moves at the temperature set by setT. Each move, taken or not, is one sample.
    function mcRun(count) {
      var took = 0;
      for (var m = 0; m < count; m++) {
        var r = frand(), ok = r < P_END ? tryEnd() : r < P_CORNER ? tryCorner() : r < P_CRANK ? tryCrank() : tryPivot();
        if (ok) {
          took++;
          if (F.stray) recentre();
          if (F.E < F.best) keepBest();
        }
        F.hist[-F.E]++;
        F.sumE += F.E;
      }
      F.cnt += count; F.tried += count; F.taken += took;
      return took;
    }
    // Squared radius of gyration in lattice units.
    function rg2(xs, ys, n) {
      var sx = 0, sy = 0, s2 = 0, i;
      for (i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; s2 += xs[i] * xs[i] + ys[i] * ys[i]; }
      sx /= n; sy /= n;
      return Math.max(0, s2 / n - sx * sx - sy * sy);
    }
    // Share of the best fold's H–H contacts that the live chain has now. Returns −1 if the best fold has none.
    function nativeShare() {
      var n = F.n, tot = 0, have = 0;
      for (var i = 0; i < n - 3; i++) {
        if (!F.hp[i]) continue;
        for (var j = i + 3; j < n; j += 2) {
          if (!F.hp[j]) continue;
          if (Math.abs(F.bx[i] - F.bx[j]) + Math.abs(F.by[i] - F.by[j]) !== 1) continue;
          tot++;
          if (Math.abs(F.x[i] - F.x[j]) + Math.abs(F.y[i] - F.y[j]) === 1) have++;
        }
      }
      return tot ? have / tot : -1;
    }
    // ── end core:fold ──

    // Test chains from the folding literature (Unger and Moult, 1993). Each best energy was found again here by
    // long cooling runs of this same Monte Carlo (see the Theory tab); only those values are quoted.
    var SEQS = {
      s20: { seq: 'HPHPPHHPHPPHPHHPPHPH', best: -9 },
      s24: { seq: 'HHPPHPPHPPHPPHPPHPPHPPHH', best: -9 },
      s25: { seq: 'PPHPPHHPPPPHHPPPPHHPPPPHH', best: -8 },
      s36: { seq: 'PPPHHPPHHPPPPPHHHHHHHPPHHPPPPHHPPHPP', best: -14 }
    };
    var MOVE_RATE = 18000, MOVE_MAX = 600;           // moves per second of screen time; most in one frame
    var T_HOT = 1.5, T_COLD = 0.2, T_ANNEAL = 20;    // the cooling run: from, to (ε/k_B), and how long (s)
    var LX0 = -5.75, LX1 = 1.85, LY0 = 0.95, LY1 = 6.75;      // the board the live chain is drawn on
    var LCX = 0.5 * (LX0 + LX1), LCY = 0.5 * (LY0 + LY1);
    var S_MIN = 0.16, S_MAX = 0.5;                   // metres per lattice step: the view zooms as the chain folds
    var GX0 = 2.4, GX1 = 5.7, GY0 = 4.3, GY1 = 6.75;          // the window for the best fold seen
    var GCX = 0.5 * (GX0 + GX1), GCY = 0.5 * (GY0 + GY1);
    var NGRID = 100, NCON = 48;
    var HN = 600, HDT = 1 / 30;                      // energy history: 600 samples, 20 s
    var SNAP = 0.1;                                  // s: the drawn chain is a true fold, caught this often; the beads glide between catches
    var TG_X = 2.8, EG_X = 4.5, GA_Y = 1.25, GA_H = 2.1;      // thermometer and energy gauge

    var controls = [
      { key: 'seq', label: 'Chain', lvl: 2, type: 'select', value: 's20', options: [
        { value: 's20', label: '20 beads (best −9)' }, { value: 's24', label: '24 beads (best −9)' },
        { value: 's25', label: '25 beads (best −8)' }, { value: 's36', label: '36 beads (best −14)' }] },
      { key: 'T', label: 'Temperature', lvl: 1, min: 0.1, max: 2, hardMin: 0.05, hardMax: 3, step: 0.05, value: 0.5, unit: 'ε/k_B' },
      { key: 'unfold', label: 'Unfold: stretch the chain out', lvl: 1, type: 'button' },
      { key: 'anneal', label: 'Cool slowly from 1.5 to 0.2', lvl: 2, type: 'toggle', value: false },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];
    var st = { seq: '', known: -9, clicks: 0, anneal: false, annT: 0, Teff: 0.5, Tslide: 0.5, acc: 0, s: 0.3, cx: GMID, cy: GMID,
      rg: 0, eShow: 0, eMean: 0, snapE: 0, snapT: 0, bestAt: -1, lab: 0, mps: MOVE_RATE, tps: 0, clock: 0, hnext: 0, hn: 0, hhead: 0, compact: false, ymax: 0.5,
      balled: false, opened: false,                  // quest latches: the chain has folded into a ball; then heat has opened it
      ghost: false };                                // the old model's ghost is shown
    var px = new Float32Array(NCH), py = new Float32Array(NCH);
    var snx = new Int16Array(NCH), sny = new Int16Array(NCH);
    var hT = new Float32Array(HN), hE = new Float32Array(HN), hB = new Float32Array(HN);
    var plT = new Float32Array(HN), plE = new Float32Array(HN), plB = new Float32Array(HN);
    var visits = new Float64Array(NCH + 1), dpool = [];
    var built = false, beads, bonds, conLine, gridLine, gBeads, gBonds, gCon, therm, egauge;
    var labSeq, labState, labT, labE, labGhost, labKnown, coreArrow, coreLabel;
    var oldG;                                        // the old model's ghost: a dashed mark on the energy gauge, with its label
    var hillPts = [], hillOut = { curve: [], ball: 0, note: '' }, heatOut = { t: 0, share: 0, note: '' };
    var colH = new THREE.Color(C.amber), colP = new THREE.Color(C.sky);
    var o3 = new THREE.Vector3(), v3 = new THREE.Vector3();

    function seqOf(p) { return SEQS[p.seq] ? p.seq : 's20'; }
    // The old model's ghost: island 18's flip rule on units that are not tied into a chain. Each contact is then a
    // free two-state unit, formed (−ε) or broken (0), flipped with min(1, e^(−ΔE/T)); in the long run the share
    // formed is the two-state Boltzmann share. ε = 1, k_B = 1 as everywhere on this island.
    function freeShare(T) { return 1 / (1 + Math.exp(-1 / T)); }
    // Weight of the recent moves spent at k contacts: the right-hand graph's six-second tally, plus one move for
    // the fold the chain is in now, so the tally is never empty.
    function weightAt(k) { return visits[k] + (k === -F.E ? 1 : 0); }
    function topContacts() { return Math.max(1, -st.known, -F.best); }
    function squareRg(n) { return Math.sqrt((n - 1) / 6); }      // a filled square of n beads
    // Write one stick from (x0, y0) to (x1, y1), thickness t, into an instanced box mesh.
    function stick(arr, i, x0, y0, x1, y1, z, t) {
      var dx = x1 - x0, dy = y1 - y0, len = Math.sqrt(dx * dx + dy * dy), c = 1, s = 0, o = i * 16;
      if (len > 1e-6) { c = dx / len; s = dy / len; }
      arr[o] = c * len; arr[o + 1] = s * len; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = -s * t; arr[o + 5] = c * t; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = t; arr[o + 11] = 0;
      arr[o + 12] = 0.5 * (x0 + x1); arr[o + 13] = 0.5 * (y0 + y1); arr[o + 14] = z; arr[o + 15] = 1;
    }
    // Draw a fold: beads, bonds and the H–H contacts. xs, ys are lattice places (for the contacts) and dx, dy the
    // places to draw (they lag a little behind for the live chain).
    function drawFold(xs, ys, dxs, dys, cx, cy, ox, oy, s, mBeads, mBonds, mCon) {
      var n = F.n, i, j, m = 0, a = mBeads.instanceMatrix.array, b = mBonds.instanceMatrix.array;
      var pos = mCon.geometry.attributes.position.array;
      for (i = 0; i < NCH; i++) {
        if (i < n) put(a, i, ox + (dxs[i] - cx) * s, oy + (dys[i] - cy) * s, 0, s * 0.62);
        else put(a, i, ox, oy, 0, 0);
        if (i < NCH - 1) {
          if (i < n - 1) stick(b, i, ox + (dxs[i] - cx) * s, oy + (dys[i] - cy) * s, ox + (dxs[i + 1] - cx) * s, oy + (dys[i + 1] - cy) * s, -0.03, s * 0.16);
          else put(b, i, ox, oy, 0, 0);
        }
      }
      for (i = 0; i < n - 3 && m < NCON; i++) {
        if (!F.hp[i]) continue;
        for (j = i + 3; j < n && m < NCON; j += 2) {
          if (!F.hp[j] || Math.abs(xs[i] - xs[j]) + Math.abs(ys[i] - ys[j]) !== 1) continue;
          pos[6 * m] = ox + (dxs[i] - cx) * s; pos[6 * m + 1] = oy + (dys[i] - cy) * s; pos[6 * m + 2] = 0.06;
          pos[6 * m + 3] = ox + (dxs[j] - cx) * s; pos[6 * m + 4] = oy + (dys[j] - cy) * s; pos[6 * m + 5] = 0.06;
          m++;
        }
      }
      mBeads.instanceMatrix.needsUpdate = true;
      mBonds.instanceMatrix.needsUpdate = true;
      mCon.geometry.attributes.position.needsUpdate = true;
      mCon.geometry.setDrawRange(0, 2 * m);
    }
    function drawGhost() {
      var n = F.n, i, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, some = F.best < 0;
      st.bestAt = F.bestAt;
      gBeads.visible = gBonds.visible = gCon.visible = some;
      setText(labGhost, some ? 'lowest energy seen: ' + fmt(F.best, 0) + ' ε' : 'no H–H contact seen yet');
      if (!some) return;
      for (i = 0; i < n; i++) {
        if (F.bx[i] < x0) x0 = F.bx[i]; if (F.bx[i] > x1) x1 = F.bx[i];
        if (F.by[i] < y0) y0 = F.by[i]; if (F.by[i] > y1) y1 = F.by[i];
      }
      var s = Math.min(0.36, (GX1 - GX0 - 0.3) / (x1 - x0 + 1), (GY1 - GY0 - 0.3) / (y1 - y0 + 1));
      drawFold(F.bx, F.by, F.bx, F.by, 0.5 * (x0 + x1), 0.5 * (y0 + y1), GCX, GCY, s, gBeads, gBonds, gCon);
    }
    function snapshot() {
      for (var i = 0; i < F.n; i++) { snx[i] = F.x[i]; sny[i] = F.y[i]; }
      st.snapE = F.E;
      st.snapT = SNAP;
    }
    function paint(mesh) {
      for (var i = 0; i < NCH; i++) tint(mesh, i, i < F.n && F.hp[i] ? colH : colP);
      mesh.instanceColor.needsUpdate = true;
    }
    function draw(dt) {
      var n = F.n, i, k = dt > 0 ? 1 - Math.exp(-dt * 28) : 1, k2 = dt > 0 ? 1 - Math.exp(-dt * 3) : 1;
      if (F.shx || F.shy) {                          // the core re-centred its board: follow without a jump
        for (i = 0; i < n; i++) { px[i] += F.shx; py[i] += F.shy; snx[i] += F.shx; sny[i] += F.shy; }
        F.shx = 0; F.shy = 0;
      }
      if (!(dt > 0) || (st.snapT -= dt) <= 0) snapshot();
      // The drawn beads glide toward the places of the last catch. The view is centred on the drawn chain and zooms to fit it.
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (i = 0; i < n; i++) {
        px[i] += (snx[i] - px[i]) * k; py[i] += (sny[i] - py[i]) * k;
        if (px[i] < x0) x0 = px[i]; if (px[i] > x1) x1 = px[i];
        if (py[i] < y0) y0 = py[i]; if (py[i] > y1) y1 = py[i];
      }
      var sT = clamp(Math.min((LX1 - LX0 - 0.5) / (x1 - x0 + 2), (LY1 - LY0 - 0.5) / (y1 - y0 + 2)), S_MIN, S_MAX);
      st.s += (sT - st.s) * k2;
      st.cx = 0.5 * (x0 + x1); st.cy = 0.5 * (y0 + y1);
      var s = st.s, cx = st.cx, cy = st.cy;
      drawFold(snx, sny, px, py, cx, cy, LCX, LCY, s, beads, bonds, conLine);
      // The lattice: lines through every site that falls on the board.
      var pos = gridLine.geometry.attributes.position.array, m = 0, q;
      var gx0 = Math.ceil(cx - (LCX - LX0) / s), gx1 = Math.floor(cx + (LX1 - LCX) / s);
      var gy0 = Math.ceil(cy - (LCY - LY0) / s), gy1 = Math.floor(cy + (LY1 - LCY) / s);
      for (q = gx0; q <= gx1 && m < NGRID; q++, m++) {
        pos[6 * m] = pos[6 * m + 3] = LCX + (q - cx) * s; pos[6 * m + 1] = LY0; pos[6 * m + 4] = LY1; pos[6 * m + 2] = pos[6 * m + 5] = -0.12;
      }
      for (q = gy0; q <= gy1 && m < NGRID; q++, m++) {
        pos[6 * m + 1] = pos[6 * m + 4] = LCY + (q - cy) * s; pos[6 * m] = LX0; pos[6 * m + 3] = LX1; pos[6 * m + 2] = pos[6 * m + 5] = -0.12;
      }
      gridLine.geometry.attributes.position.needsUpdate = true;
      gridLine.geometry.setDrawRange(0, 2 * m);
      if (F.bestAt !== st.bestAt) drawGhost();
      // Gauges.
      var rg = Math.sqrt(rg2(F.x, F.y, n));
      st.rg += (rg - st.rg) * (dt > 0 ? 1 - Math.exp(-dt * 2.5) : 1);
      st.eShow += (st.eMean - st.eShow) * (dt > 0 ? 1 - Math.exp(-dt * 6) : 1);
      st.compact = st.rg < 1.35 * squareRg(n);
      therm.set(st.Teff / 2, st.Tslide / 2);
      therm.mark.visible = st.anneal;
      egauge.set(1 - st.eShow / st.known, 1 - F.best / st.known);
      if (oldG.visible !== st.ghost) oldG.visible = st.ghost;
      if (st.ghost) oldG.position.y = GA_Y + (1 - freeShare(st.Teff)) * GA_H;
      coreArrow.visible = coreLabel.visible = st.compact;
      if (dt > 0 && (st.lab -= dt) > 0) return;
      st.lab = 0.15;
      setText(labT, 'T = ' + fmt(st.Teff, 2));
      setText(labE, 'E = ' + fmt(st.snapE, 0) + ' ε');
      setText(labState, n + ' beads · ' + (st.compact ? 'compact' : 'open') +
        (st.anneal ? (st.annT < T_ANNEAL ? ' · cooling, ' + fmt(T_ANNEAL - st.annT, 0) + ' s left' : ' · cold') : ''));
    }
    function clearHistory() {
      st.hn = 0; st.hhead = 0; st.hnext = 0; st.clock = 0;
      visits.fill(0);
      F.hist.fill(0);
    }
    function record() {
      hT[st.hhead] = st.clock; hE[st.hhead] = st.eMean; hB[st.hhead] = F.best;
      st.hhead = (st.hhead + 1) % HN;
      if (st.hn < HN) st.hn++;
      st.hnext = st.clock + HDT;
    }
    function load(key) {
      st.seq = key;
      st.known = SEQS[key].best;
      setSeq(SEQS[key].seq);
      stretch();
      F.best = 0; keepBest();
      F.shx = 0; F.shy = 0; F.tried = 0; F.taken = 0;
      // Nothing may carry over from the run before, or the same seed would not replay the same run.
      F.sumE = 0; F.cnt = 0; F.stray = false;
      if (F.hist) for (var hk = 0; hk < F.hist.length; hk++) F.hist[hk] = 0;
      snapshot();
      for (var i = 0; i < F.n; i++) { px[i] = F.x[i]; py[i] = F.y[i]; }
      st.s = S_MIN;
      st.eMean = 0; st.eShow = 0; st.rg = Math.sqrt(rg2(F.x, F.y, F.n));
      st.annT = 0;
      clearHistory();
      paint(beads);
      paint(gBeads);
      setText(labSeq, SEQS[key].seq);
      setText(labKnown, 'best ' + fmt(st.known, 0));
    }
    function temperature(p, force) {
      st.Tslide = clamp(num(p.T, 0.5), 0.05, 3);
      st.Teff = st.anneal ? T_HOT * Math.pow(T_COLD / T_HOT, Math.min(1, st.annT / T_ANNEAL)) : st.Tslide;
      if (force || st.Teff !== F.T) setT(st.Teff);
    }
    function reset(p) {
      if (!built) return;
      st.anneal = !!p.anneal;
      st.clicks = p.unfold | 0;
      st.acc = 0; st.lab = 0;
      st.ghost = !!p.ghost;
      st.balled = false; st.opened = false;
      st.mps = MOVE_RATE; st.tps = 0;                // the smoothed "moves per second" start afresh, so a seeded run replays exactly
      st.ymax = 0.5;
      load(seqOf(p));
      temperature(p, true);
      record();
      draw(0);
    }

    PW.addStation({
      n: 40,
      title: 'Proteins',
      tagline: 'A chain finds its shape',
      hook: 'How does a floppy chain of beads fold itself into a tidy ball?',
      quest: [
        { ask: 'Slide Temperature all the way up and watch the ball come apart.',
          done: function () { return st.opened; },
          win: 'Too hot, and the wriggling shakes every contact loose. Cooking an egg undoes its protein chains like this.' },
        { ask: 'Now cool it to about 0.3 and wait for a tidy ball.',
          done: function () { return st.opened && st.Teff <= 0.6 && st.compact && st.eShow <= -6; },
          win: 'Nobody folds it. Random wriggles that stick whenever amber beads touch are enough to find the ball.' }
      ],
      bet: { options: ['Folded step by step', 'Heat squeezes it tight', 'Random wriggles that stick'], right: 2,
        miss: 'Many think something folds it, or that heat packs it. Heat shakes it open; once cooler, random wriggles stick, amber to amber.' },
      notYet: 'A folded protein can grip one kind of molecule and change it fast. How does its shape do that?',
      notYetAt: 41,
      // No tasks. No prediction: the model has no scaling law. No challenge: the natural one ("36 beads, lowest energy
      // seen −13 or lower within 10 s") was swept with the island's own reset and update, 20 runs at each of the 39
      // temperature stops and 40 cooling runs: it is passed in 5 runs of 20 at the default 0.5 and in 6 to 11 of 20
      // between 0.30 and 0.45, so one run is mostly luck. No boundary: every reading is one moment of a random run.
      // The why is anchored on the 20-bead chain at temperature 2: mean energy −1.28 ε over 30 s, 14 % of the best
      // contacts made (the Thermometer note). The ghost's free two-state share there is 1/(1 + e^(−1/2)) = 62 %.
      why: { q: 'At temperature 2 the 20-bead chain keeps only about 1 of its 9 best contacts. Why does heat open the ball?',
        options: ['Open shapes far outnumber folded ones, and heat lets the chain roam', 'Heat weakens the stickiness between two amber beads', 'Stronger kicks knock each contact loose more often'],
        answer: 0,
        because: [
          'Yes. A contact is worth ε at any temperature, but there are vastly more open shapes. Hot, the energy counts for little and the numbers win.',
          'No. On this island two amber beads that touch lower the energy by the same ε at every temperature. What changes is how much that ε counts.',
          'True, but only part of it. Contacts free to flip alone would still hold 62 % of the time at temperature 2. Tied into a chain they hold far less.'
        ] },
      // No sweep: the rows are moments of a random run (energy now, size now, Q now), the temperature set, and a move counter.
      sweep: false,
      explore: { text: 'A protein is a chain of beads. Amber beads avoid water; blue beads like it. Amber beads that touch lower the energy. Random moves, kept more readily when they lower it, fold the chain around an amber core. Heat opens it again.' },
      level: 'Upper-division',
      law: 'E = −ε × (H–H contacts)',
      text: 'A protein is a chain of beads. Amber beads (H) avoid water; blue beads (P) like it. Each pair of amber beads that touch lowers the energy by ε. Random moves, taken more readily when they lower the energy, fold the chain around an amber core. Cool it slowly to find the best fold.',
      controls: controls,
      ghost: { of: 18,
        text: 'The pale dashed mark shows the energy if each contact were a free two-state unit flipped by the same rule. Cold, the two agree. Warmer, the chain loses its contacts far sooner: open shapes vastly outnumber folded ones.' },
      tools: {
        // Hill and ball: the free energy against the number of H–H contacts, −T·ln(share of the recent moves spent
        // at that count), measured from the lowest; counts visited less than once in 10,000 moves sit on the ceiling.
        hill: function () {
          var n = topContacts(), T = st.Teff, k, top = 0, w, here = clamp(-st.snapE, 0, n), fHere = 0;
          for (k = 0; k <= n; k++) { w = weightAt(k); if (w > top) top = w; }
          while (hillPts.length <= n) hillPts.push([hillPts.length, 0]);
          hillOut.curve.length = n + 1;
          for (k = 0; k <= n; k++) {
            hillPts[k][1] = -T * Math.log(Math.max(weightAt(k) / top, 1e-4));
            hillOut.curve[k] = hillPts[k];
          }
          fHere = hillPts[here][1] + 0;              // + 0: never a minus zero in the note
          hillOut.ball = here;
          hillOut.note = PW.fmt(here, 0) + ' contacts · free energy ' + PW.fmt(fHere, 2) + ' ε above the lowest';
          return hillOut;
        },
        // Thermometer and shares: the mean number of contacts over the recent moves, as a share of the best known.
        heat: function () {
          var n = topContacts(), k, tot = 0, sum = 0, w;
          for (k = 0; k <= n; k++) { w = weightAt(k); tot += w; sum += k * w; }
          heatOut.t = clamp((st.Teff - 0.1) / 1.9, 0, 1);
          heatOut.share = clamp(sum / (tot * n), 0, 1);
          heatOut.note = PW.fmt(st.Teff, 2) + ' ε/k_B · ' + PW.fmt(100 * heatOut.share, 0) + ' % of the best contacts made';
          return heatOut;
        }
      },
      // Hands on the scene: a tap on the board of the live chain stretches it out.
      handles: [ { key: 'unfold', at: function () { return [LCX, LCY, 0]; } } ],
      build: function (g) {
        var z = 0.3, i;
        var dark = PW.mat(C.ink, { rough: 0.9 }), wood = PW.mat(C.slate, { rough: 0.75, emissive: 0.1 });
        // The board for the live chain, on a stand.
        var board = at(g, box(LX1 - LX0 + 0.2, LY1 - LY0 + 0.2, 0.1, dark), LCX, LCY, -0.25);
        at(g, new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(LX1 - LX0, LY1 - LY0, 0.3)),
          new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.8 })), LCX, LCY, -0.05);
        var plinth = at(g, box(LX1 - LX0 + 0.1, 0.12, 0.9, dark), LCX, 0.06, -0.1);
        var postL = at(g, box(0.2, LY0 - 0.22, 0.2, wood), LX0 + 0.8, 0.12 + (LY0 - 0.22) / 2, -0.25);
        var postR = at(g, box(0.2, LY0 - 0.22, 0.2, wood), LX1 - 0.8, 0.12 + (LY0 - 0.22) / 2, -0.25);
        gridLine = liveSegments(NGRID, C.steel, 0.22);
        g.add(gridLine);
        var stickGeo = new THREE.BoxGeometry(1, 1, 1), stickMat = new THREE.MeshBasicMaterial({ color: C.paper });
        bonds = new THREE.InstancedMesh(stickGeo, stickMat, NCH - 1);
        bonds.frustumCulled = false;
        beads = crowd(NCH, 0.5, 16);
        conLine = liveSegments(NCON, C.coral, 0.95);
        g.add(bonds, beads, conLine);

        // The window for the best fold seen so far.
        at(g, box(GX1 - GX0 + 0.15, GY1 - GY0 + 0.15, 0.1, dark), GCX, GCY, -0.25);
        at(g, new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(GX1 - GX0, GY1 - GY0, 0.3)),
          new THREE.LineBasicMaterial({ color: C.mint, transparent: true, opacity: 0.7 })), GCX, GCY, -0.05);
        gBonds = new THREE.InstancedMesh(stickGeo, stickMat, NCH - 1);
        gBonds.frustumCulled = false;
        gBeads = crowd(NCH, 0.5, 14);
        gCon = liveSegments(NCON, C.coral, 0.95);
        g.add(gBonds, gBeads, gCon);
        var m4 = new THREE.Matrix4();
        m4.makeScale(0, 0, 0);
        for (i = 0; i < NCH - 1; i++) { bonds.setMatrixAt(i, m4); gBonds.setMatrixAt(i, m4); }
        labGhost = tag(g, '', GCX, GY1 + 0.3, 0, 0.19, css(C.mint));

        // Thermometer and energy gauge under the window.
        therm = gauge(g, TG_X, GA_Y, GA_H, z, C.coral, [[0, '0'], [0.25, ''], [0.5, '1'], [0.75, ''], [1, '2']], 'temperature', 0.36);
        labT = tag(g, '', TG_X + 0.15, GA_Y - 0.4, z, 0.2, css(C.coral));
        egauge = gauge(g, EG_X, GA_Y, GA_H, z, C.sky, [[0, ''], [0.25, ''], [0.5, ''], [0.75, ''], [1, '']], 'energy', 0.36);
        egauge.mark.material.color.setHex(C.mint);
        if (egauge.mark.material.emissive) egauge.mark.material.emissive.setHex(C.mint);
        tag(g, '0', EG_X + 0.36, GA_Y + GA_H, z, 0.16, MUTED);             // the column stands at 0 for an open chain and sinks as it folds
        labKnown = tag(g, '', EG_X + 0.66, GA_Y, z, 0.15, css(C.amber));
        labE = tag(g, '', EG_X + 0.15, GA_Y - 0.4, z, 0.2, css(C.sky));
        // The old model's ghost, hidden unless its toggle is on: a dashed paper mark across the energy gauge.
        oldG = new THREE.Group();
        oldG.visible = false;
        g.add(oldG);
        var dash = [];
        for (i = 0; i < 5; i++) dash.push(EG_X - 0.3 + 0.13 * i, 0, z + 0.06, EG_X - 0.3 + 0.13 * i + 0.08, 0, z + 0.06);
        oldG.add(segments(dash, C.paper, 0.75));
        tag(oldG, 'free beads', EG_X - 0.82, 0, z, 0.15, rgba(C.paper, 0.75));

        // Legend under the board, sequence and state above it.
        var dot = new THREE.SphereGeometry(0.13, 14, 10);
        var hDot = at(g, new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color: C.amber })), -5.35, 0.5, z);
        tag(g, 'H: avoids water', -4.35, 0.5, z, 0.19, css(C.amber));
        var pDot = at(g, new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color: C.sky })), -3.0, 0.5, z);
        tag(g, 'P: likes water', -2.1, 0.5, z, 0.19, css(C.sky));
        g.add(segments([-0.95, 0.5, z, -0.55, 0.5, z], C.coral, 0.95));
        tag(g, 'touching H pair: −ε', 0.65, 0.5, z, 0.19, css(C.coral));
        labSeq = tag(g, '', LCX, LY1 + 0.28, 0, 0.17, MUTED);
        labState = tag(g, '', LCX, LY1 + 0.62, 0, 0.24);
        coreArrow = PW.arrow(C.amber);
        g.add(coreArrow);
        coreArrow.setVec(o3.set(LX0 + 1.5, LY1 - 0.75, z), v3.set(1.5, -1.0, 0));
        coreLabel = tag(g, 'H beads hide inside', LX0 + 1.5, LY1 - 0.45, z, 0.18, css(C.amber));
        // Voyage: the chain is instanced, so its board, a legend bead and the thermometer column travel on.
        this.anchors = { board: board, hDot: hDot, pDot: pDot, tempBar: therm.fill };
        this.voyageStands = [plinth, postL, postR];

        built = true;
        var p0 = defaults(controls);
        reset(p0);
        // Still frame: a chain that has been folding for a few seconds.
        mcRun(60000);
        st.eMean = st.eShow = F.E;
        draw(0);
        draw(0);                                       // twice: the zoom follows the drawn chain
      },
      reset: reset,
      update: function (dt, p) {
        if (!built || !(dt > 0)) return;
        var key = seqOf(p), anneal = !!p.anneal, k;
        if (key !== st.seq) load(key);
        if (anneal !== st.anneal) { st.anneal = anneal; st.annT = 0; }
        st.ghost = !!p.ghost;
        if ((p.unfold | 0) !== st.clicks) { st.clicks = p.unfold | 0; stretch(st.cx, st.cy); snapshot(); st.annT = 0; }
        if (st.anneal) st.annT += dt;
        var Tbefore = st.Tslide;
        temperature(p, false);
        if (!st.anneal && st.Tslide !== Tbefore) visits.fill(0);       // a new temperature: start the histogram again
        st.acc += dt * MOVE_RATE;
        var m = Math.min(MOVE_MAX, Math.floor(st.acc));
        st.acc = Math.min(st.acc - m, MOVE_MAX);
        F.sumE = 0; F.cnt = 0;
        var took = m > 0 ? mcRun(m) : 0;
        st.eMean = F.cnt ? F.sumE / F.cnt : F.E;
        var w = Math.exp(-dt / 6);
        for (k = 0; k <= NCH; k++) { visits[k] = visits[k] * w + F.hist[k]; F.hist[k] = 0; }
        st.mps += (m / dt - st.mps) * 0.05;
        st.tps += (took / dt - st.tps) * 0.05;
        st.clock += dt;
        if (st.clock >= st.hnext) record();
        draw(dt);
        if (st.compact && st.eShow <= -4) st.balled = true;
        if (st.balled && st.Teff >= 1.2 && !st.compact && st.eShow > -3) st.opened = true;
      },
      readout: function () {
        var n = F.n, q = nativeShare();
        var Tline = fmt(st.Teff, 2) + ' ε/k_B' + (st.anneal ? (st.annT < T_ANNEAL ? ' (cooling: ' + fmt(T_ANNEAL - st.annT, 0) + ' s left)' : ' (cold: switch off to use the slider)') : '');
        return [
          ['Energy (H–H contacts)', fmt(st.snapE, 0) + ' ε now, lowest seen ' + fmt(F.best, 0) + ', best known ' + fmt(st.known, 0)],
          ['Radius of gyration', fmt(st.rg, 2) + ' steps: ' + (st.compact ? 'compact' : 'open') + ' (a full square has ' + fmt(squareRg(n), 2) + ')'],
          ['Contacts of the best fold present, Q', q < 0 ? 'no best fold yet' : fmt(100 * q, 0) + ' %'],
          ['Temperature', Tline],
          ['Moves per second', fmt(st.mps, 0) + ' tried, ' + fmt(st.tps, 0) + ' taken']
        ];
      },
      readoutCore: 2,
      data: function () {
        var m = st.hn, rows = dataRows(dpool, m, 3);
        for (var i = 0; i < m; i++) {
          var k = (st.hhead - m + i + HN) % HN;
          rows[i][0] = hT[k] - st.clock; rows[i][1] = hE[k]; rows[i][2] = hB[k];
        }
        return { title: 'Energy of the ' + F.n + '-bead chain over the last 20 s at T = ' + fmt(st.Teff, 2) + ' ε/k_B',
          cols: ['time before now (s)', 'mean energy over one frame (ε)', 'lowest energy seen (ε)'], rows: rows };
      },
      panel: {
        title: 'Energy: the search, and where it spends its time',
        draw: function (ctx, w, h) {
          var i, k, n = st.hn, wl = Math.round(w * 0.6), wr = w - wl, known = st.known;
          var opt = { xmin: -20, xmax: 0, ymin: known - 1, ymax: 1, xLabel: 'time (s)', yLabel: 'energy (ε)', xTicks: 4, yTicks: 2 };
          var ax = PW.axes(ctx, wl, h, opt);
          for (i = 0; i < n; i++) {
            k = (st.hhead - n + i + HN) % HN;
            plT[i] = hT[k] - st.clock; plE[i] = hE[k]; plB[i] = hB[k];
          }
          stroke(ctx, ax.x0, ax.Y(known), ax.x1, ax.Y(known), css(C.amber), 1.2, [4, 3]);
          PW.plotLine(ctx, ax, plT.subarray(0, n), plE.subarray(0, n), css(C.sky), 1.5);
          PW.plotLine(ctx, ax, plT.subarray(0, n), plB.subarray(0, n), css(C.mint), 1.5);
          note(ctx, 'now', ax.x0 + 5, ax.y0 + 9, css(C.sky));
          note(ctx, 'lowest seen ' + fmt(F.best, 0), ax.x0 + 5, ax.y0 + 22, css(C.mint));
          note(ctx, 'best known ' + fmt(known, 0), ax.x1 - 4, ax.Y(known) + 9, css(C.amber), 'right');
          // The old model's ghost: the energy free two-state contacts would hold at this temperature.
          if (st.ghost) {
            var eFree = known * freeShare(st.Teff);
            stroke(ctx, ax.x0, ax.Y(eFree), ax.x1, ax.Y(eFree), rgba(C.paper, 0.7), 1.2, [6, 4]);
            note(ctx, 'free beads', ax.x1 - 4, ax.Y(eFree) - 8, rgba(C.paper, 0.85), 'right');
          }

          // Right: share of the recent moves spent at each energy.
          var tot = 0, top = 0;
          for (k = 0; k <= -known; k++) tot += visits[k];
          for (k = 0; k <= -known; k++) if (tot > 0 && visits[k] / tot > top) top = visits[k] / tot;
          if (top > 0.92 * st.ymax && st.ymax < 1) st.ymax = Math.min(1, st.ymax + 0.25);
          else if (top < 0.5 * (st.ymax - 0.25) && st.ymax > 0.5) st.ymax -= 0.25;
          ctx.save();
          ctx.translate(wl, 0);
          var ah = PW.axes(ctx, wr, h, { xmin: known - 0.5, xmax: 0.5, ymin: 0, ymax: st.ymax, xLabel: 'energy visited (ε)', yLabel: 'share of moves', xTicks: 1, yTicks: 2 });
          clipTo(ctx, ah);
          var bw = Math.max(2, (ah.x1 - ah.x0) / (1 - known) - 2);
          for (k = 0; k <= -known && tot > 0; k++) {
            var f = visits[k] / tot;
            if (!(f > 0.002)) continue;
            ctx.fillStyle = k === -known ? css(C.amber) : rgba(C.sky, 0.85);
            ctx.fillRect(ah.X(-k) - bw / 2, ah.Y(f), bw, ah.y1 - ah.Y(f));
          }
          ctx.restore();
          note(ctx, 'T = ' + fmt(st.Teff, 2), ah.x1 - 4, ah.y0 + 9, css(C.coral), 'right');
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`E = -\varepsilon \sum_{i + 1 < j} h_i\,h_j\;\delta\!\left(|\mathbf r_i - \mathbf r_j|,\,a\right), \qquad h_i = 1\ (\mathrm H)\ \text{or}\ 0\ (\mathrm P)`,
            note: 'The HP model: the energy counts pairs of H beads on neighbouring lattice sites (spacing a) that are not neighbours along the chain.' },
          { tex: String.raw`P_{\text{accept}} = \min\!\left(1,\; e^{-\Delta E/k_BT}\right) \quad\Longrightarrow\quad p(\text{fold}) \propto e^{-E(\text{fold})/k_BT}`,
            note: 'The Metropolis rule. Downhill moves are always taken, uphill moves sometimes. In the long run each fold is visited with its Boltzmann weight.' },
          { tex: String.raw`3^{100} \approx 5\times10^{47}\ \text{shapes}, \qquad 5\times10^{47} \times 10^{-13}\ \mathrm{s} \approx 5\times10^{34}\ \mathrm{s} \approx 10^{17}\ \text{ages of the universe}`,
            note: 'Levinthal\'s count for 100 residues with 3 states each, tried one every 0.1 ps. A blind search could never finish.' },
          { tex: String.raw`\Delta G_{\text{unfold}} = \Delta H - T\Delta S, \qquad T_m = \frac{\Delta H}{\Delta S}, \qquad f_{\text{folded}} = \frac{1}{1 + e^{-\Delta G_{\text{unfold}}/RT}}`,
            note: 'Two-state folding. The folded state has low energy and low entropy. At the melting temperature T_m the two balance and half the chains are folded.' },
          { tex: String.raw`R_g^2 = \frac1N\sum_{i=1}^{N}\left|\mathbf r_i - \mathbf r_{\text{cm}}\right|^2, \qquad C = \frac{\langle E^2\rangle - \langle E\rangle^2}{k_BT^2}`,
            note: 'Radius of gyration: how spread out the chain is. Heat capacity: how widely the energy fluctuates. It peaks where the chain folds.' }
        ],
        derive: [
          String.raw`A protein is a chain of amino acids, a few hundred long, and most proteins work only when folded into one shape. Anfinsen unfolded the enzyme ribonuclease with urea and a thiol that cuts its four S–S bridges, removed both, and the chain folded again and worked again. So for this protein, and for many others, the sequence is enough to fix the shape. Not for all: some need helper proteins (chaperones) to fold, some stay loose, and a prion chain can settle into two different stable shapes. His thermodynamic hypothesis: the native fold is the state of lowest free energy.`,
          String.raw`Levinthal's paradox. Give each of 100 residues just 3 shapes. That is \( 3^{100} = e^{100\ln 3} \approx 5\times10^{47} \) chain shapes. At one try every \( 10^{-13} \) s, a blind search takes \( 5\times10^{34} \) s. The universe is \( 4\times10^{17} \) s old. Yet real proteins fold in milliseconds to seconds.`,
          String.raw`The way out: the search is not blind. Many of the amino acids are oily. As on the island before, oil and water part, so the chain first collapses around its oily residues. That alone removes most shapes. Then each right contact lowers the energy a little more, and the next one becomes easier to find. The energy landscape is a funnel with many ways down, not a flat plain with one hidden hole.`,
          String.raw`The HP model keeps only this. Twenty amino acids become two kinds, H and P. The chain lives on a square lattice and cannot cross itself. The energy is \( -\varepsilon \) per H–H contact. Low energy then means a compact core of H with P outside, as in real proteins.`,
          String.raw`The chain moves by four kinds of random step: an end bead hops, a corner flips, a two-bead crank flips, or one whole side pivots about a bead. Each step is accepted by the Metropolis rule. Every step can be undone with the same chance, so detailed balance holds: \( p(A)\,W(A\to B) = p(B)\,W(B\to A) \) with \( p \propto e^{-E/k_BT} \). As a check, for a 6-bead chain all 284 shapes were listed, and the share of moves spent at each energy agrees with Boltzmann to three decimal places.`,
          String.raw`Hot chains are open: entropy wins, there are far more open shapes. Cold chains are compact: energy wins. In between, near \( k_BT \approx 0.5\,\varepsilon \), the chain folds and unfolds, and the energy fluctuates most. For a real protein \( \Delta G = \Delta H - T\Delta S \) is a small difference of two large terms, typically 20 to 60 kJ/mol in favour of the fold. That is only a few hydrogen bonds' worth.`,
          String.raw`Cooled too fast, the chain is trapped in a wrong compact fold: it would have to break good contacts to mend it. Slow cooling lets it escape. Even so, finding the best HP fold is NP-hard in general, and the 36-bead chain here often ends one or two contacts short. Real sequences were selected by evolution to have a smooth funnel.`,
          String.raw`Left out: hydrogen bonds along the backbone (they make helices and sheets), side chains that must pack like a jigsaw, the third dimension, and the water itself. Here temperature is in units of \( \varepsilon/k_B \), the screen runs 18 000 moves a second, and the best energies quoted (−9, −9, −8, −14) were each found again by long cooling runs of this same code.`
        ],
        tryIt: [
          'Keep the 20-bead chain at T = 0.50 and press Unfold. Expected: within a second or two the chain crumples, then keeps folding and unfolding around −5 ε. Within about ten seconds the lowest energy seen reaches −9, the best known, and the fold in the small window has its amber beads inside.',
          'Slide T to 2.0, then down to 0.30. Expected: at 2.0 the chain opens up: radius of gyration about 2.9 steps, energy about −1 ε, state "open". At 0.30 it packs to about 2 steps and settles between −7 and −9 ε.',
          'Choose 36 beads and switch on the slow cooling; press Unfold to cool again. Expected: after 20 seconds the lowest energy seen is −12 or −13 in most runs and −14, the best known, in about one run in fifteen. Each run ends in a different fold.',
          'Switch the cooling off, set T to 0.10 and press Unfold; afterwards raise T to 0.5. Expected: a quench. The 20-bead chain collapses at once and freezes in the first compact fold it finds, usually at −6 to −8 ε: a misfold it cannot escape. At 0.5 it is free again.'
        ],
        facts: [
          'Christian Anfinsen shared the 1972 Nobel Prize in Chemistry for his work on ribonuclease, which showed that this protein\'s sequence is enough to fix its fold.',
          'Cyrus Levinthal set out his paradox in 1969.',
          'Small proteins fold in milliseconds to seconds; the fastest take microseconds.',
          'In 2020, in the CASP14 blind test, AlphaFold 2 predicted most of the test structures to near-experimental accuracy. The 2024 Nobel Prize in Chemistry went to Baker, Hassabis and Jumper for protein design and structure prediction.'
        ],
        refs: [
          'Dill and Bromberg, Molecular Driving Forces',
          'Finkelstein and Ptitsyn, Protein Physics',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell'
        ],
        hood: {
          model: String.raw`The HP model of Lau and Dill on a square lattice. A chain of 20, 24, 25 or 36 beads, each H or P, sits on lattice sites with one bead per site and chain neighbours one step apart. The energy is \( E = -\varepsilon \) times the number of pairs of H beads on neighbouring sites that are not neighbours along the chain; \( \varepsilon = 1 \) and \( k_B = 1 \), so temperature is in \( \varepsilon/k_B \). Nothing else: no angles, no P interactions, no water. The four sequences are standard test chains (Unger and Moult, 1993) with best known energies −9, −9, −8 and −14. Temperature is clamped to 0.05 to 3.`,
          method: String.raw`Metropolis Monte Carlo with four kinds of move, chosen with odds 10 % end hop, 40 % corner flip, 25 % two-bead crankshaft and 25 % pivot. A pivot turns or mirrors the shorter side of the chain about a random bead by one of the seven symmetries of the square. Moves onto an occupied site are refused; the rest are accepted with \( \min(1, e^{-\Delta E/T}) \) from a table. Every move has its reverse on offer with the same chance. The screen runs 18,000 moves per second, at most 600 per frame, and every move, taken or not, is one sample. Start: a straight chain. Slow cooling follows \( T(t) = 1.5\,(0.2/1.5)^{t/20\,\mathrm{s}} \), then stays at 0.2. The board is 256 × 256 and the chain is re-centred when it nears an edge.`,
          observables: String.raw`"Energy now" is the fold caught every 0.1 s, which is also the fold drawn; the beads glide between catches. "Lowest seen" is kept with its fold since the last Restart or change of chain. The radius of gyration is smoothed over about 0.4 s, and "compact" means below 1.35 times that of a filled square, \( \sqrt{(n-1)/6} \). \( Q \) is the share of the best fold's H–H contacts present now. The left graph is the mean energy over each frame's moves, sampled 30 times a second for 20 s. The right graph is the share of moves spent at each energy, with a six-second memory, cleared when the temperature slider moves. The old model's ghost applies island 18's flip rule to contacts that are not tied into a chain: each of the best known fold's contacts is a free two-state unit, formed at \( -\varepsilon \) or broken at 0 and accepted with \( \min(1, e^{-\Delta E/T}) \), so the share formed is \( 1/(1 + e^{-\varepsilon/k_BT}) \) at the present temperature, and the dashed mark and line sit at that share of the best known energy.`,
          units: String.raw`Lengths in lattice steps, energy in ε, temperature in \( \varepsilon/k_B \). For scale only: if one contact were worth about 4 kJ/mol, \( T = 0.5 \) would be near 240 K, but the model is not meant to be read that way. Moves are not time. The pivot is a non-local jump that no real chain makes, so the seconds it takes to fold here say nothing about real folding times. The drawing zooms between 0.16 and 0.5 m per lattice step as the chain folds.`,
          limits: String.raw`Two dimensions and a square lattice: two beads can touch only if an odd number of bonds separates them, and there are no helices, sheets or side chains to pack. Two kinds of residue instead of twenty. The lowest energy is usually shared by many different folds, whereas a real protein has one native shape; this is why the chain keeps changing shape at fixed energy. Finding the lowest HP energy is NP-hard in general (Berger and Leighton, and Crescenzi and co-workers, 1998), and the best energies quoted come from the literature and from this code's own long runs, not from a proof. Kinetics depend on the move set.`,
          open: String.raw`Predicting a folded structure from a sequence is now mostly possible (AlphaFold 2: Jumper and co-workers, 2021), but that answers a different question from this island's. Still open: the route and speed of folding, and why some chains misfold and clump in disease; proteins that work without any fixed shape; how one sequence can hold several shapes; and reliable design of new proteins that do chemistry. Whether real energy landscapes are as smoothly funnelled as theory proposes is tested protein by protein.`,
          primary: [
            'K. F. Lau and K. A. Dill, Macromolecules 22, 3986 (1989)',
            'C. B. Anfinsen, Science 181, 223 (1973)',
            'C. Levinthal, How to fold graciously, in Mössbauer Spectroscopy in Biological Systems (University of Illinois Press, 1969), p. 22',
            'N. Metropolis et al., J. Chem. Phys. 21, 1087 (1953)',
            'R. Unger and J. Moult, J. Mol. Biol. 231, 75 (1993)',
            'J. Jumper et al., Nature 596, 583 (2021)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 41. Enzymes ─────────────────────────
  (function () {
    // ── core:enzyme ── pure numbers, no three.js; tested in node
    // Twelve enzymes, each a small Markov chain. Time is in scene seconds; [S] is in units of the K_M of the default
    // enzyme (k_cat = 5 per second) and [I] in units of K_I. Substrate and inhibitor are held at fixed levels, so
    // every rate below is a constant between two events and Gillespie's algorithm is exact.
    var NE = 12;
    var K_OFF = 5;              // per second: ES → E + S
    var K_ON = 10;              // per second per unit of [S]: E + S → ES. With k_cat = 5 this makes K_M = 1.
    var KI_OFF = 2, KI_ON = 2;  // per second, and per second per unit of [I]: K_I = KI_OFF / KI_ON = 1
    var E_FREE = 0, E_S = 1, E_I = 2, E_SI = 3;                 // empty, with substrate, with inhibitor, with both
    var EV_BIND = 1, EV_RELEASE = 2, EV_PRODUCT = 3, EV_IBIND = 4, EV_IFREE = 5;
    var MODES = { none: 0, comp: 1, non: 2 };
    var Z = { st: new Uint8Array(NE), products: 0, events: 0 };
    function zrand() { return Math.random(); }
    function exitRate(state, aS, aI, kcat, mode) {
      if (state === E_FREE) return aS + (mode ? aI : 0);
      if (state === E_S) return K_OFF + kcat + (mode === 2 ? aI : 0);
      return KI_OFF;
    }
    // Advance all enzymes by dt. s and inh are the held concentrations, mode 0 none, 1 competitive (the inhibitor
    // takes the empty pocket), 2 pure noncompetitive (the inhibitor locks the enzyme as it is, empty or loaded).
    // Writes pairs (enzyme, event kind) into ev and returns how many events happened.
    function advance(dt, s, kcat, inh, mode, ev) {
      var aS = K_ON * s, aI = KI_ON * inh, t = 0, m = 0, j, st = Z.st;
      for (;;) {
        var R = 0;
        for (j = 0; j < NE; j++) R += exitRate(st[j], aS, aI, kcat, mode);
        if (!(R > 0)) break;
        t -= Math.log(1 - zrand()) / R;
        if (t > dt) break;          // the wait is memoryless, so cutting it at the end of the frame changes nothing
        var u = zrand() * R, r = 0;
        for (j = 0; j < NE - 1; j++) { r = exitRate(st[j], aS, aI, kcat, mode); if (u < r) break; u -= r; }
        if (j === NE - 1) { r = exitRate(st[j], aS, aI, kcat, mode); if (u > r) u = r; }
        var kind;
        if (st[j] === E_FREE) {
          if (u < aS) { st[j] = E_S; kind = EV_BIND; } else { st[j] = E_I; kind = EV_IBIND; }
        } else if (st[j] === E_S) {
          if (u < kcat) { st[j] = E_FREE; kind = EV_PRODUCT; Z.products++; }
          else if (u < kcat + K_OFF) { st[j] = E_FREE; kind = EV_RELEASE; }
          else { st[j] = E_SI; kind = EV_IBIND; }
        } else if (st[j] === E_I) { st[j] = E_FREE; kind = EV_IFREE; }
        else { st[j] = E_S; kind = EV_IFREE; }
        Z.events++;
        if (ev && 2 * m + 1 < ev.length) { ev[2 * m] = j; ev[2 * m + 1] = kind; }
        m++;
      }
      return m;
    }
    // The steady-state law for these rates. Fills out with K_M, V_max (per enzyme), their apparent values with the
    // inhibitor, the rate v per enzyme and the share of enzymes holding a substrate.
    function michaelis(s, kcat, inh, mode, out) {
      var KM = (K_OFF + kcat) / K_ON, f = 1 + inh;
      out.KM = KM; out.Vmax = kcat;
      out.KMapp = mode === 1 ? KM * f : KM;
      out.Vapp = mode === 2 ? kcat / f : kcat;
      out.v = out.Vapp * s / (out.KMapp + s);
      out.busy = mode === 2 ? s / (KM + s) : s / (out.KMapp + s);       // a locked, loaded enzyme still holds its substrate
      out.v0 = kcat * s / (KM + s);                                     // the same enzyme with no inhibitor
      return out;
    }
    // Hold n enzymes' worth of state at its steady-state mix, so a run starts near balance.
    function seedStates(s, kcat, inh, mode) {
      var KM = (K_OFF + kcat) / K_ON;
      for (var j = 0; j < NE; j++) {
        var u = zrand(), st = E_FREE;
        if (mode === 1) { var d = 1 + s / KM + inh; st = u < (s / KM) / d ? E_S : u < (s / KM + inh) / d ? E_I : E_FREE; }
        else {
          var loaded = zrand() < s / (KM + s), locked = mode === 2 && u < inh / (1 + inh);
          st = loaded ? (locked ? E_SI : E_S) : (locked ? E_I : E_FREE);
        }
        Z.st[j] = st;
      }
    }
    // Real-unit reading of the scene (model values): one unit of [S] is 100 µM and one scene second is one
    // millisecond. Then k_on = 10⁸ per M per s, and k_cat/K_M in per M per s is:
    var UNIT_M = 1e-4, UNIT_S = 1e-3;
    function efficiency(kcat) { return kcat / ((K_OFF + kcat) / K_ON) / (UNIT_M * UNIT_S); }
    // The bare hill of island 35, for the same reaction with no enzyme: its Arrhenius rule k = A·e^(−Ea/RT) with its
    // pre-factor, its default barrier and its 20 kJ/mol drop to the products, at 300 K.
    var A_BARE = 1e13;          // 1/s
    var EA_BARE = 75;           // kJ/mol
    var DROP_BARE = 20;         // kJ/mol
    var K_BARE = A_BARE * UNIT_S * Math.exp(-EA_BARE / KT300);     // per scene second, for one substrate molecule: 8.7×10⁻⁴
    // The same rule read backwards: the barrier that gives k_cat, with one scene second read as one millisecond.
    function hillWith(kcat) { return KT300 * Math.log(A_BARE * UNIT_S / kcat); }
    // ── end core:enzyme ──

    var CX0 = -4.9, CX1 = 2.1, CY0 = 1.6, CY1 = 5.6, CZ = 1.25;      // the glass chamber: 7 × 4 × 2.5 m
    var R_ENZ = 0.36;                                // m: drawn radius of an enzyme
    var NS_PER = 30, NS_CAP = 640;                   // substrate beads per unit of [S]; room for beads on their way in or out
    var NI_PER = 6, NI_CAP = 80, NPROD = 256;
    var T_FLY = 0.18, LIFE = 1.3;                    // s: a bead's last hop into a pocket; how long a product bead is shown
    var TAU_V = 0.3, V_RMS = 0.9;                    // s, m/s: the beads wander with a velocity that forgets itself
    var SETTLE = 2;                                  // s: after a change, wait this long before counting
    var S_LO = -1, S_STEP = 0.05, NSTOP = 47;        // the stops of the [S] slider
    var OUT_Y = CY0 + 0.55;                          // height of the product outlet on the right wall
    var RG_X = 3.55, BG_X = 5.0, GA_Y = 1.9, GA_H = 2.8;
    var NCV = 101;
    // The rate with the enzymes taken out, per enzyme place and per scene second: every substrate bead in the
    // chamber (NS_PER per unit of [S], among NE enzymes) crosses the bare hill on its own.
    function bareRate(s) { return K_BARE * NS_PER * s / NE; }

    var controls = [
      { key: 'S', label: 'Substrate: log₁₀ of [S] (0 is the default K_M)', plain: 'Amount of blue beads', lvl: 1, min: S_LO, max: 1.3, step: S_STEP, value: 0, unit: '' },
      { key: 'kcat', label: 'Turnover k_cat', plain: 'Working speed of a pocket', lvl: 1, min: 1, max: 20, hardMin: 0.5, hardMax: 40, step: 0.5, value: 5, unit: 'per s' },
      { key: 'I', label: 'Inhibitor [I]', plain: 'Amount of blocker', lvl: 2, min: 0, max: 10, hardMax: 20, step: 0.1, value: 2, unit: 'K_I' },
      { key: 'inh', label: 'Inhibitor', plain: 'Kind of blocker', lvl: 2, type: 'select', value: 'none', options: [
        { value: 'none', label: 'None' }, { value: 'comp', label: 'Competitive' }, { value: 'non', label: 'Pure noncompetitive' }] },
      { key: 'clear', label: 'Clear the tally', lvl: 3, type: 'button' },
      { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
    ];
    var st = { S: 1, x: 0, kcat: 5, I: 2, mode: 0, clicks: 0, tP: 0, tT: 0, tB: 0, tN: 0, tQ: 0, bc: 0, bt: 0, settle: 0, rate: 0, busy: 0.5, busyNow: 0, locked: 0, t: 0, lab: 0, ghost: false };
    // Counts at each stop of the [S] slider: products, seconds, and one-second batches (their number, sum and sum of
    // squares) for the error bar. Locked enzymes work in bursts, so √N alone would be too small.
    var bP = new Float64Array(NSTOP), bT = new Float64Array(NSTOP);
    var bN = new Float64Array(NSTOP), bS = new Float64Array(NSTOP), bQ = new Float64Array(NSTOP);
    var mm = {}, mmD = {}, mmT = {}, dpool = [];
    var ev = new Int16Array(512);
    var built = false, bodies, heldS, heldI, sub, inh, prodMesh, rateGauge, busyGauge;
    var labTop, labInh, labCount, labRate, labBusy;
    var oldG, oldMark, labOld, cvG = new Float32Array(NCV);      // the old model's ghost: the rate with no enzyme
    var NHILL = 61, hillPts = [], hillBalls = [0, 1], hillOut = { curve: hillPts, ball: hillBalls, level: EA_BARE, note: '' };
    // Enzymes: home place, then (each frame) centre, pocket site and side site.
    var hx = new Float32Array(NE), hy = new Float32Array(NE), hz = new Float32Array(NE);
    var ecx = new Float32Array(NE), ecy = new Float32Array(NE), ecz = new Float32Array(NE);
    var pkx = new Float32Array(NE), pky = new Float32Array(NE), pkz = new Float32Array(NE);
    var sdx = new Float32Array(NE), sdy = new Float32Array(NE), sdz = new Float32Array(NE);
    var zx = new Float32Array(NE), zy = new Float32Array(NE), zz = new Float32Array(NE);
    var showS = new Float32Array(NE), showI = new Float32Array(NE);
    var prx = new Float32Array(NPROD), pry = new Float32Array(NPROD), prz = new Float32Array(NPROD);
    var pvx = new Float32Array(NPROD), pvy = new Float32Array(NPROD), pvz = new Float32Array(NPROD), page = new Float32Array(NPROD);
    var pnext = 0;
    var cvS = new Float32Array(NCV), cvV = new Float32Array(NCV), cv0 = new Float32Array(NCV), l2x = new Float32Array(2), l2y = new Float32Array(2);
    var colFree = new THREE.Color(C.coral), colLocked = new THREE.Color(0x8d7bb8);
    var colS = new THREE.Color(C.sky), colI = new THREE.Color(C.violet), colP = new THREE.Color(C.mint);

    // The slider is a logarithm. [S] is rounded to two figures, so the stops read 0.10, 0.20 … 1.0 … 10 … 20.
    function sOf(p) { return Number(Math.pow(10, clamp(num(p.S, 0), S_LO, 1.3)).toPrecision(2)); }
    function stopOf(x) { return clamp(Math.round((x - S_LO) / S_STEP), 0, NSTOP - 1); }
    function modeOf(p) { return MODES[p.inh] || 0; }
    function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

    // A pool of wandering beads. state: 0 unused, 1 free, 2 on its last hop to an enzyme, 3 fading out.
    function makePool(cap, mesh) {
      return { cap: cap, mesh: mesh, free: 0, next: 0, st: new Uint8Array(cap), tg: new Uint8Array(cap),
        x: new Float32Array(cap), y: new Float32Array(cap), z: new Float32Array(cap),
        vx: new Float32Array(cap), vy: new Float32Array(cap), vz: new Float32Array(cap),
        fx: new Float32Array(cap), fy: new Float32Array(cap), fz: new Float32Array(cap),
        sc: new Float32Array(cap), pr: new Float32Array(cap) };
    }
    function poolAdd(P, x, y, z, scale) {
      for (var k = 0; k < P.cap; k++) {
        var i = (P.next + k) % P.cap;
        if (P.st[i] !== 0) continue;
        P.next = i + 1;
        P.st[i] = 1; P.x[i] = x; P.y[i] = y; P.z[i] = z; P.sc[i] = scale;
        P.vx[i] = V_RMS * gauss(); P.vy[i] = V_RMS * gauss(); P.vz[i] = V_RMS * gauss();
        P.free++;
        return i;
      }
      return -1;
    }
    function poolAddAnywhere(P, scale) {
      return poolAdd(P, CX0 + 0.15 + Math.random() * (CX1 - CX0 - 0.3), CY0 + 0.15 + Math.random() * (CY1 - CY0 - 0.3), (2 * Math.random() - 1) * (CZ - 0.15), scale);
    }
    function poolAnyFree(P, skip) {
      var start = (Math.random() * P.cap) | 0;
      for (var k = 0; k < P.cap; k++) { var i = (start + k) % P.cap; if (P.st[i] === 1 && i !== skip) return i; }
      return -1;
    }
    // Move the number of free beads toward n, at most `most` beads in one call.
    function poolTarget(P, n, most) {
      var guard = 0, i;
      while (P.free < n && guard++ < most) if (poolAddAnywhere(P, most > 100 ? 1 : 0) < 0) break;
      guard = 0;
      while (P.free > n && guard++ < most) { i = poolAnyFree(P, -1); if (i < 0) break; P.st[i] = 3; P.free--; }
    }
    // An enzyme takes the nearest free bead; a fresh bead comes in elsewhere, so the level in solution holds.
    function poolTake(P, j, x, y, z) {
      var best = -1, bd = 1e9;
      for (var i = 0; i < P.cap; i++) {
        if (P.st[i] !== 1) continue;
        var dx = P.x[i] - x, dy = P.y[i] - y, dz = P.z[i] - z, d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = i; }
      }
      if (best < 0) return;
      P.st[best] = 2; P.tg[best] = j; P.pr[best] = 0;
      P.fx[best] = P.x[best]; P.fy[best] = P.y[best]; P.fz[best] = P.z[best];
      P.free--;
      poolAddAnywhere(P, 0);
    }
    // An enzyme lets a bead go; another free bead leaves, so the level in solution holds.
    function poolGive(P, x, y, z) {
      var i = poolAdd(P, x, y, z, 1), k = poolAnyFree(P, i);
      if (i >= 0 && k >= 0) { P.st[k] = 3; P.free--; }
    }
    function poolClear(P) {
      var arr = P.mesh.instanceMatrix.array;
      for (var i = 0; i < P.cap; i++) { P.st[i] = 0; P.sc[i] = 0; put(arr, i, 0, CY0, 0, 0); }
      P.free = 0; P.next = 0;
    }
    // Wander, bounce off the walls, keep out of the enzymes, finish hops and fades, and write the matrices.
    // tx, ty, tz: where a hopping bead is heading, for each enzyme.
    function poolStep(P, dt, tx, ty, tz) {
      var arr = P.mesh.instanceMatrix.array, a = Math.exp(-dt / TAU_V), b = V_RMS * Math.sqrt(1 - a * a);
      var xl = CX0 + 0.1, xr = CX1 - 0.1, yl = CY0 + 0.1, yr = CY1 - 0.1, zl = -CZ + 0.1, zr = CZ - 0.1, R2 = (R_ENZ + 0.08) * (R_ENZ + 0.08);
      for (var i = 0; i < P.cap; i++) {
        var s = P.st[i];
        if (s === 0) continue;
        var x, y, z, j;
        if (s === 2) {
          P.pr[i] += dt / T_FLY;
          if (P.pr[i] >= 1) { P.st[i] = 0; P.sc[i] = 0; put(arr, i, 0, CY0, 0, 0); continue; }
          var f = smooth(P.pr[i]);
          j = P.tg[i];
          x = P.fx[i] + (tx[j] - P.fx[i]) * f; y = P.fy[i] + (ty[j] - P.fy[i]) * f; z = P.fz[i] + (tz[j] - P.fz[i]) * f;
          if (P.sc[i] < 1) P.sc[i] = Math.min(1, P.sc[i] + dt * 8);
        } else {
          P.vx[i] = P.vx[i] * a + b * gauss(); P.vy[i] = P.vy[i] * a + b * gauss(); P.vz[i] = P.vz[i] * a + b * gauss();
          x = P.x[i] + P.vx[i] * dt; y = P.y[i] + P.vy[i] * dt; z = P.z[i] + P.vz[i] * dt;
          if (x < xl) { x = xl; P.vx[i] = Math.abs(P.vx[i]); } else if (x > xr) { x = xr; P.vx[i] = -Math.abs(P.vx[i]); }
          if (y < yl) { y = yl; P.vy[i] = Math.abs(P.vy[i]); } else if (y > yr) { y = yr; P.vy[i] = -Math.abs(P.vy[i]); }
          if (z < zl) { z = zl; P.vz[i] = Math.abs(P.vz[i]); } else if (z > zr) { z = zr; P.vz[i] = -Math.abs(P.vz[i]); }
          for (j = 0; j < NE; j++) {
            var dx = x - ecx[j], dy = y - ecy[j], dz = z - ecz[j], d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < R2 && d2 > 1e-6) { var k = Math.sqrt(R2 / d2); x = ecx[j] + dx * k; y = ecy[j] + dy * k; z = ecz[j] + dz * k; }
          }
          if (s === 1) { if (P.sc[i] < 1) P.sc[i] = Math.min(1, P.sc[i] + dt * 4); }
          else {
            P.sc[i] -= dt * 4;
            if (P.sc[i] <= 0) { P.st[i] = 0; P.sc[i] = 0; put(arr, i, 0, CY0, 0, 0); continue; }
          }
        }
        P.x[i] = x; P.y[i] = y; P.z[i] = z;
        put(arr, i, x, y, z, P.sc[i]);
      }
      P.mesh.instanceMatrix.needsUpdate = true;
    }
    function spawnProduct(j) {
      var i = pnext;
      pnext = (pnext + 1) % NPROD;
      prx[i] = pkx[j]; pry[i] = pky[j]; prz[i] = pkz[j];
      pvx[i] = 1.6 * zx[j]; pvy[i] = 1.6 * zy[j]; pvz[i] = 1.6 * zz[j];
      page[i] = 0;
    }
    // Product beads leave the pocket, then head for the outlet and fade.
    function stepProducts(dt) {
      var arr = prodMesh.instanceMatrix.array, k = Math.min(1, dt * 2.5);
      for (var i = 0; i < NPROD; i++) {
        if (page[i] >= LIFE) continue;
        page[i] += dt;
        var dx = CX1 - prx[i], dy = OUT_Y - pry[i], dz = -prz[i], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (page[i] >= LIFE || d < 0.15) { page[i] = LIFE; put(arr, i, 0, CY0, 0, 0); continue; }
        var sp = 3.0 / d;
        pvx[i] += (dx * sp - pvx[i]) * k; pvy[i] += (dy * sp - pvy[i]) * k; pvz[i] += (dz * sp - pvz[i]) * k;
        prx[i] += pvx[i] * dt; pry[i] += pvy[i] * dt; prz[i] += pvz[i] * dt;
        prx[i] = clamp(prx[i], CX0 + 0.08, CX1 - 0.08); pry[i] = clamp(pry[i], CY0 + 0.08, CY1 - 0.08); prz[i] = clamp(prz[i], -CZ + 0.08, CZ - 0.08);
        put(arr, i, prx[i], pry[i], prz[i], Math.min(1, page[i] / 0.1, (LIFE - page[i]) / 0.35));
      }
      prodMesh.instanceMatrix.needsUpdate = true;
    }
    // A lumpy ball with a dimple on its +z side: the pocket. Vertex colours darken the inside of the pocket.
    function enzymeGeometry() {
      var geo = new THREE.SphereGeometry(R_ENZ, 28, 20), pos = geo.attributes.position.array, n = pos.length / 3;
      var col = new Float32Array(n * 3);
      for (var i = 0; i < n; i++) {
        var x = pos[3 * i], y = pos[3 * i + 1], z = pos[3 * i + 2], r = Math.sqrt(x * x + y * y + z * z) || 1;
        var ang = Math.acos(clamp(z / r, -1, 1)), f = smooth(1 - ang / 0.8);
        var k = (1 + 0.07 * Math.sin(5 * x / r + 1) * Math.cos(4 * y / r)) * (1 - 0.55 * f);
        pos[3 * i] = x * k; pos[3 * i + 1] = y * k; pos[3 * i + 2] = z * k;
        col[3 * i] = col[3 * i + 1] = col[3 * i + 2] = 1 - 0.6 * f;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      return geo;
    }
    // Where the enzymes are now. Each tumbles a little about its home place; the pocket axis is its local +z.
    function poseEnzymes(t) {
      var arr = bodies.instanceMatrix.array;
      for (var j = 0; j < NE; j++) {
        var ax = 0.4 * Math.sin(0.5 * t + 1.7 * j), ay = 0.5 * Math.sin(0.37 * t + 2.3 * j + 1);
        var ca = Math.cos(ax), sa = Math.sin(ax), cb = Math.cos(ay), sb = Math.sin(ay), o = 16 * j;
        var x = hx[j] + 0.07 * Math.sin(0.6 * t + j), y = hy[j] + 0.07 * Math.sin(0.8 * t + 2 * j), z = hz[j];
        // columns: the rotated x, y and z axes (turn about x by ax, then about y by ay)
        arr[o] = cb; arr[o + 1] = 0; arr[o + 2] = -sb; arr[o + 3] = 0;
        arr[o + 4] = sb * sa; arr[o + 5] = ca; arr[o + 6] = cb * sa; arr[o + 7] = 0;
        arr[o + 8] = sb * ca; arr[o + 9] = -sa; arr[o + 10] = cb * ca; arr[o + 11] = 0;
        arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
        ecx[j] = x; ecy[j] = y; ecz[j] = z;
        zx[j] = sb * ca; zy[j] = -sa; zz[j] = cb * ca;
        pkx[j] = x + 0.5 * R_ENZ * zx[j]; pky[j] = y + 0.5 * R_ENZ * zy[j]; pkz[j] = z + 0.5 * R_ENZ * zz[j];
        sdx[j] = x - 1.02 * R_ENZ * cb; sdy[j] = y; sdz[j] = z + 1.02 * R_ENZ * sb;
      }
      bodies.instanceMatrix.needsUpdate = true;
    }
    function draw(dt) {
      var j, k = dt > 0 ? Math.min(1, dt * 9) : 1, busy = 0, locked = 0;
      var aS = heldS.instanceMatrix.array, aI = heldI.instanceMatrix.array, side = st.mode === 2;
      poseEnzymes(st.t);
      for (j = 0; j < NE; j++) {
        var s = Z.st[j], hasS = s === E_S || s === E_SI, hasI = s === E_I || s === E_SI;
        if (hasS) busy++;
        if (hasI) locked++;
        showS[j] += ((hasS ? 1 : 0) - showS[j]) * k;
        showI[j] += ((hasI ? 1 : 0) - showI[j]) * k;
        put(aS, j, pkx[j], pky[j], pkz[j], showS[j]);
        if (side || s === E_SI) put(aI, j, sdx[j], sdy[j], sdz[j], showI[j]); else put(aI, j, pkx[j], pky[j], pkz[j], showI[j]);
        tint(bodies, j, hasI ? colLocked : colFree);
      }
      st.busyNow = busy; st.locked = locked;
      heldS.instanceMatrix.needsUpdate = true;
      heldI.instanceMatrix.needsUpdate = true;
      bodies.instanceColor.needsUpdate = true;
      poolStep(sub, dt > 0 ? dt : 0, pkx, pky, pkz);
      if (side) poolStep(inh, dt > 0 ? dt : 0, sdx, sdy, sdz); else poolStep(inh, dt > 0 ? dt : 0, pkx, pky, pkz);
      stepProducts(dt > 0 ? dt : 0);
      michaelis(st.S, st.kcat, st.I, st.mode, mm);
      rateGauge.set(st.rate / st.kcat, mm.v / st.kcat);
      busyGauge.set(st.busy, mm.busy);
      if (oldG.visible !== st.ghost) { oldG.visible = st.ghost; st.lab = 0; }
      if (st.ghost) oldMark.position.y = GA_Y + clamp(bareRate(st.S) / st.kcat, 0, 1.04) * GA_H;
      if (dt > 0 && (st.lab -= dt) > 0) return;
      st.lab = 0.15;
      if (st.ghost) setText(labOld, 'no enzyme: ' + fmt(bareRate(st.S), 4) + ' per s');
      setText(labTop, '[S] = ' + fmt(st.S, st.S < 10 ? (st.S < 1 ? 2 : 1) : 0) + ' · k_cat = ' + fmt(st.kcat, 1) + ' per s · K_M = ' + fmt(mm.KM, 2));
      setText(labInh, st.mode === 0 ? 'no inhibitor' : st.mode === 1
        ? 'competitive inhibitor, [I] = ' + fmt(st.I, 1) + ' K_I: K_M × ' + fmt(1 + st.I, 1)
        : 'pure noncompetitive inhibitor, [I] = ' + fmt(st.I, 1) + ' K_I: V_max ÷ ' + fmt(1 + st.I, 1));
      setText(labCount, 'products: ' + Math.round(st.tP) + ' in ' + fmt(st.tT, 0) + ' s');
      setText(labRate, fmt(st.rate, 2) + ' per s');
      setText(labBusy, busy + ' of ' + NE);
    }
    // Standard error of a rate per enzyme per second from n one-second batches with sum s and sum of squares q;
    // with fewer than five batches, the plain counting error √N.
    function rateError(n, s, q, products, seconds) {
      if (n >= 5) { var mean = s / n, v = Math.max(q / n - mean * mean, mean / 4) * n / (n - 1); return Math.sqrt(v / n) / NE; }
      return Math.sqrt(Math.max(products, 1)) / (NE * Math.max(seconds, 0.1));
    }
    function clearTally(points) {
      st.tP = 0; st.tT = 0; st.tB = 0; st.tN = 0; st.tQ = 0; st.bc = 0; st.bt = 0; st.settle = SETTLE;
      if (points) { bP.fill(0); bT.fill(0); bN.fill(0); bS.fill(0); bQ.fill(0); }
    }
    function readControls(p) {
      st.x = clamp(num(p.S, 0), S_LO, 1.3);
      st.S = sOf(p);
      st.kcat = clamp(num(p.kcat, 5), 0.5, 40);
      st.I = clamp(num(p.I, 2), 0, 20);
      st.mode = modeOf(p);
      st.ghost = !!p.ghost;
    }
    // How many free beads stand for the held levels of substrate and inhibitor.
    function subLevel() { return clamp(Math.round(NS_PER * st.S), 3, 600); }
    function inhLevel() { return st.mode && st.I > 0 ? Math.max(1, Math.round(NI_PER * st.I)) : 0; }
    function reset(p) {
      if (!built) return;
      readControls(p);
      st.clicks = p.clear | 0;
      st.t = 0; st.lab = 0;
      seedStates(st.S, st.kcat, st.I, st.mode);
      Z.products = 0;
      clearTally(true);
      michaelis(st.S, st.kcat, st.I, st.mode, mm);
      st.rate = mm.v; st.busy = mm.busy;
      poolClear(sub);
      poolClear(inh);
      var j;
      poolTarget(sub, subLevel(), 1000);
      poolTarget(inh, inhLevel(), 1000);
      for (j = 0; j < NPROD; j++) { page[j] = LIFE; put(prodMesh.instanceMatrix.array, j, 0, CY0, 0, 0); }
      for (j = 0; j < NE; j++) { showS[j] = Z.st[j] === E_S || Z.st[j] === E_SI ? 1 : 0; showI[j] = Z.st[j] === E_I || Z.st[j] === E_SI ? 1 : 0; }
      draw(0);
    }

    function update(dt, p) {
      if (!built || !(dt > 0)) return;
      var S0 = st.S, k0 = st.kcat, I0 = st.I, m0 = st.mode, j, m;
      readControls(p);
      var curve = st.kcat !== k0 || st.mode !== m0 || (st.I !== I0 && (st.mode || m0));
      if ((p.clear | 0) !== st.clicks) { st.clicks = p.clear | 0; clearTally(true); }
      else if (curve) clearTally(true);
      else if (st.S !== S0) clearTally(false);
      poolTarget(sub, subLevel(), 40);
      poolTarget(inh, inhLevel(), 8);
      st.t += dt;
      var before = Z.products;
      m = Math.min(advance(dt, st.S, st.kcat, st.I, st.mode, ev), ev.length >> 1);
      for (j = 0; j < m; j++) {
        var e = ev[2 * j], kind = ev[2 * j + 1], side = st.mode === 2;
        if (kind === EV_BIND) poolTake(sub, e, pkx[e], pky[e], pkz[e]);
        else if (kind === EV_RELEASE) poolGive(sub, pkx[e], pky[e], pkz[e]);
        else if (kind === EV_PRODUCT) spawnProduct(e);
        else if (kind === EV_IBIND) { if (side) poolTake(inh, e, sdx[e], sdy[e], sdz[e]); else poolTake(inh, e, pkx[e], pky[e], pkz[e]); }
        else if (side) poolGive(inh, sdx[e], sdy[e], sdz[e]); else poolGive(inh, pkx[e], pky[e], pkz[e]);
      }
      var made = Z.products - before;
      if (st.settle > 0) st.settle -= dt;
      else {
        st.tP += made; st.tT += dt; st.tB += st.busyNow * dt / NE;
        j = stopOf(st.x);
        var onStop = Math.abs(st.x - (S_LO + j * S_STEP)) < 1e-6;      // a typed [S] between two stops leaves no point on the graph
        if (onStop) { bP[j] += made; bT[j] += dt; }
        st.bc += made; st.bt += dt;
        if (st.bt >= 1) {                              // one more one-second batch
          st.tN++; st.tQ += st.bc * st.bc;
          if (onStop) { bN[j]++; bS[j] += st.bc; bQ[j] += st.bc * st.bc; }
          st.bc = 0; st.bt = 0;
        }
      }
      st.rate += (made / (NE * dt) - st.rate) * (1 - Math.exp(-dt / 2));
      draw(dt);
      st.busy += (st.busyNow / NE - st.busy) * (1 - Math.exp(-dt / 2));
    }

    PW.addStation({
      n: 41,
      title: 'Enzymes',
      tagline: 'A pocket that speeds reactions',
      hook: 'Does an enzyme get used up as it changes molecule after molecule?',
      quest: [
        { ask: 'Slide Amount of blue beads up until nearly every pocket is busy.',
          done: function () { return st.S >= 5 && st.busy > 0.8; },
          win: 'A pocket handles one bead at a time. Once every pocket is busy, extra beads just have to wait.' },
        { ask: 'Turn Working speed of a pocket past 10 and collect 500 green beads.',
          done: function () { return st.kcat >= 10 && st.tP >= 500; },
          win: 'Twelve enzymes, hundreds of beads changed, and every enzyme comes out unchanged, ready for the next one.' }
      ],
      bet: { options: ['No, it comes out unchanged', 'Yes, it wears down', 'Yes, after one use'], right: 0,
        miss: 'Many expect an enzyme to wear out like fuel. It holds each molecule a moment, then lets go unchanged, ready for the next.' },
      notYet: 'Here the twelve enzymes never change in number; a real cell makes more when it needs them. Who decides?',
      notYetAt: 45,
      tasks: [
        // Boundary: how much substrate wins the pocket back from a competitive inhibitor. The criterion is the amber
        // curve over the steel "no inhibitor" curve of the graph (mm.v over mm.v0), at this stop and at the stop below.
        // With k_cat 5 and [I] = 2: [S] = 16 (slider 1.20) gives 4.21 against 4.71 per s (0.894); [S] = 18 (slider 1.25)
        // gives 4.29 against 4.74 (0.905). No prediction here: the rate law is a formula to plug, with no round-factor scaling.
        { text: 'Choose the Competitive inhibitor at [I] = 2, with k_cat 5. Find the lowest substrate stop where the formula rate is within a tenth of the rate with no inhibitor.',
          hint: 'The graph draws both curves. For numbers, read the formula rate with the inhibitor, then with Inhibitor set to None.',
          done: function () {
            if (st.mode !== 1 || st.I !== 2 || st.kcat !== 5 || !(st.x > S_LO)) return false;
            michaelis(st.S, st.kcat, st.I, st.mode, mmT);
            var here = mmT.v / mmT.v0;
            michaelis(Number(Math.pow(10, st.x - S_STEP).toPrecision(2)), st.kcat, st.I, st.mode, mmT);
            return here >= 0.9 && mmT.v / mmT.v0 < 0.9;
          },
          // What is off in the set-up, never where the stop is: 1/(1 + [I]) of the rate is left at every [S] when noncompetitive.
          none: function () {
            return st.mode === 2 ? 'A pure noncompetitive inhibitor leaves the same share of the rate at every substrate level. Choose Competitive.'
              : st.mode !== 1 ? null : st.I !== 2 ? 'Inhibitor [I] is not at 2.' : st.kcat !== 5 ? 'Turnover k_cat is not at 5.' : null;
          },
          at: { S: 1.25, kcat: 5, I: 2, inh: 'comp' },
          say: 'At [S] = 18 substrate wins nearly every race for an empty pocket. A noncompetitive inhibitor would not give way at any level.' }
      ],
      // Anchors: 2.50 per s is the formula rate at the defaults (counted 2.49 ± 0.09 in 30 s); 0.0022 per s is the scene's
      // own "no enzyme" label there (bareRate(1)); 53 and 75 kJ/mol are the Hill and ball note at k_cat 5.
      why: { q: 'At the defaults each enzyme makes 2.5 products a second. Take the enzymes out and the same beads manage 0.0022: over a thousand times fewer. Why is the pocket so much faster?',
        options: ['The enzyme feeds some of its own energy into each bead', 'In the pocket the hill a bead must cross is lower', 'The pocket catches beads and holds them ready to react'],
        answer: 1,
        because: [
          'No. The enzyme comes out unchanged and gives up nothing. No bead gets extra energy; each has a lower hill to cross.',
          'Yes. In the pocket the hill is 53 kJ/mol instead of 75. As on island 35, a lower hill lets vastly more beads cross.',
          'Catching is needed, but holding a bead does not make it react: on the bare hill it would still face 75 kJ/mol. The gain is the lower hill.'
        ] },
      // No sweep: no row starts with a settled number. The counted rate has 2 s of counting behind it after 4 s (still
      // moving in 9 of 9 runs of a trial sweep) and shows no number at all for the first 3 s; "Holding a substrate"
      // starts with the count at this instant, the k_cat/K_M row with the mantissa of a power of ten.
      sweep: false,
      explore: { text: 'Each coral blob is an enzyme with a pocket. A blue bead that lands in a free pocket is either let go or turned into a green product. More blue beads mean more product, until every pocket is busy: the rate levels off.' },
      level: 'Second-year university',
      law: 'v = V_max·[S] / (K_M + [S])',
      text: 'Each coral blob is an enzyme with a pocket. A blue substrate bead that lands in a free pocket is either let go or turned into a green product. More substrate means more product, until every pocket is busy: the rate levels off. Violet inhibitors block the pocket or lock the enzyme.',
      controls: controls,
      ghost: { of: 35,
        text: 'The pale dashed line is the rate with the enzymes taken out: island 35\'s bare hill, 75 kJ/mol at 300 K. It hugs the floor. The pocket lowers the hill, so the rate runs tens to thousands of times higher.' },
      tools: {
        // Hill and ball: the energy along the reaction path with the enzyme, in island 35's cosine arcs; the dashed
        // level is the top of the bare hill. The balls mark the substrate and product wells.
        hill: function () {
          var Ea = hillWith(st.kcat), i, x;
          for (i = 0; i < NHILL; i++) {
            if (!hillPts[i]) hillPts[i] = [i / (NHILL - 1), 0];
            x = hillPts[i][0];
            hillPts[i][1] = x < 0.5 ? Ea * 0.5 * (1 - Math.cos(TAU * x)) : -DROP_BARE + (Ea + DROP_BARE) * 0.5 * (1 - Math.cos(TAU * x));
          }
          hillOut.note = 'Hill ' + PW.fmt(Ea, 0) + ' kJ/mol with the enzyme, ' + PW.fmt(EA_BARE, 0) + ' without';
          return hillOut;
        }
      },
      build: function (g) {
        var z = 0.3, j, cx = 0.5 * (CX0 + CX1), cy = 0.5 * (CY0 + CY1);
        var dark = PW.mat(C.ink, { rough: 0.9 }), wood = PW.mat(C.slate, { rough: 0.75, emissive: 0.1 });
        var steel = PW.mat(C.steel, { rough: 0.4, metal: 0.6, emissive: 0.15 });
        // Stand, floor plate and glass.
        var stands = [at(g, box(CX1 - CX0 + 0.3, 0.14, 2 * CZ + 0.4, dark), cx, 0.07, 0)];
        [[CX0 + 0.3, CZ - 0.2], [CX1 - 0.3, CZ - 0.2], [CX0 + 0.3, -CZ + 0.2], [CX1 - 0.3, -CZ + 0.2]].forEach(function (c) {
          stands.push(at(g, box(0.16, CY0 - 0.2, 0.16, wood), c[0], 0.14 + (CY0 - 0.2) / 2, c[1]));
        });
        at(g, box(CX1 - CX0 + 0.1, 0.08, 2 * CZ + 0.1, dark), cx, CY0 - 0.04, 0);
        var glassMat = PW.mat(C.sky, { opacity: 0.07, rough: 0.2 });
        glassMat.depthWrite = false;
        var chamber = at(g, box(CX1 - CX0, CY1 - CY0, 2 * CZ, glassMat), cx, cy, 0);
        at(g, new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(CX1 - CX0, CY1 - CY0, 2 * CZ)),
          new THREE.LineBasicMaterial({ color: C.paper, transparent: true, opacity: 0.55 })), cx, cy, 0);
        // Feed pipe on the left, outlet on the right, each with an arrow.
        var pipeIn = cyl(0.11, 0.7, steel, 14), pipeOut = cyl(0.11, 0.6, steel, 14);
        pipeIn.rotation.z = Math.PI / 2; pipeOut.rotation.z = Math.PI / 2;
        at(g, pipeIn, CX0 - 0.35, CY1 - 0.55, 0);
        at(g, pipeOut, CX1 + 0.3, OUT_Y, 0);
        var o3 = new THREE.Vector3(), v3 = new THREE.Vector3();
        var arrIn = PW.arrow(C.sky), arrOut = PW.arrow(C.mint), arrPocket = PW.arrow(C.paper);
        g.add(arrIn, arrOut, arrPocket);
        arrIn.setVec(o3.set(CX0 - 0.75, CY1 - 0.25, 0), v3.set(0.7, 0, 0));
        arrOut.setVec(o3.set(CX1 + 0.1, OUT_Y + 0.3, 0), v3.set(0.7, 0, 0));
        tag(g, 'substrate in', CX0 + 0.25, CY1 + 0.22, CZ, 0.17, css(C.sky));
        tag(g, 'products out', CX1 + 0.7, OUT_Y - 0.35, z, 0.17, css(C.mint));

        // Twelve enzymes on a loose 4 × 3 grid.
        for (j = 0; j < NE; j++) {
          var c = j % 4, r = (j / 4) | 0;
          hx[j] = CX0 + 0.95 + 1.7 * c + (r === 1 ? 0.35 : 0);
          hy[j] = CY0 + 0.75 + 1.25 * r;
          hz[j] = ((c + r) % 2 ? 0.45 : -0.45);
        }
        var bodyMat = PW.mat(C.white, { rough: 0.55 });
        bodyMat.vertexColors = true;
        bodies = new THREE.InstancedMesh(enzymeGeometry(), bodyMat, NE);
        bodies.frustumCulled = false;
        var m4 = new THREE.Matrix4();
        for (j = 0; j < NE; j++) { bodies.setMatrixAt(j, m4); bodies.setColorAt(j, colFree); }
        g.add(bodies);
        heldS = crowd(NE, 0.13, 12);
        heldI = crowd(NE, 0.13, 12);
        for (j = 0; j < NE; j++) { tint(heldS, j, colS); tint(heldI, j, colI); }
        sub = makePool(NS_CAP, crowd(NS_CAP, 0.07, 8));
        inh = makePool(NI_CAP, crowd(NI_CAP, 0.085, 10));
        prodMesh = crowd(NPROD, 0.07, 8);
        for (j = 0; j < NS_CAP; j++) tint(sub.mesh, j, colS);
        for (j = 0; j < NI_CAP; j++) tint(inh.mesh, j, colI);
        for (j = 0; j < NPROD; j++) tint(prodMesh, j, colP);
        g.add(heldS, heldI, sub.mesh, inh.mesh, prodMesh);
        // One enzyme gets a pointer to its pocket.
        arrPocket.setVec(o3.set(hx[9] - 0.72, hy[9] + 0.6, CZ), v3.set(0.5, -0.38, -0.3));
        tag(g, 'pocket', hx[9] - 0.95, hy[9] + 0.76, CZ, 0.17, css(C.paper));

        // Gauges: the rate against V_max, and the share of enzymes holding a substrate.
        rateGauge = gauge(g, RG_X, GA_Y, GA_H, z, C.mint, [[0, '0'], [0.5, '½ V_max'], [1, 'V_max']], 'rate per enzyme', 0.62);
        busyGauge = gauge(g, BG_X, GA_Y, GA_H, z, C.sky, [[0, '0'], [0.5, '50 %'], [1, '100 %']], 'enzymes busy', 0.52);
        labRate = tag(g, '', RG_X + 0.1, GA_Y - 0.38, z, 0.19, css(C.mint));
        labBusy = tag(g, '', BG_X + 0.1, GA_Y - 0.38, z, 0.19, css(C.sky));
        tag(g, 'white mark: the formula', 0.5 * (RG_X + BG_X) + 0.1, GA_Y - 0.75, z, 0.15, MUTED);
        labCount = tag(g, '', 0.5 * (RG_X + BG_X) + 0.1, CY1 + 0.45, z, 0.2, css(C.mint));
        // The old model's ghost, hidden unless its toggle is on: a dashed paper mark on the rate gauge and its label.
        oldG = new THREE.Group();
        oldG.visible = false;
        g.add(oldG);
        var dash = [];
        for (j = 0; j < 6; j++) dash.push(RG_X - 0.42 + 0.13 * j, 0, z + 0.06, RG_X - 0.42 + 0.13 * j + 0.08, 0, z + 0.06);
        oldMark = segments(dash, C.paper, 0.75);
        oldG.add(oldMark);
        labOld = tag(oldG, '', 0.5 * (RG_X + BG_X) + 0.1, GA_Y - 1.08, z, 0.16, rgba(C.paper, 0.75));

        // Status lines above the chamber, legend and clock below.
        labTop = tag(g, '', cx, CY1 + 0.85, 0, 0.24);
        labInh = tag(g, '', cx, CY1 + 0.45, 0, 0.19, css(C.violet));
        var dot = new THREE.SphereGeometry(0.1, 12, 8), legendDots = [];
        [[-4.7, C.coral, 'enzyme', 0.5], [-3.2, C.sky, 'substrate', 0.6], [-1.5, C.mint, 'product', 0.52], [0.1, C.violet, 'inhibitor', 0.58]].forEach(function (it) {
          legendDots.push(at(g, new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color: it[1] })), it[0], 0.72, CZ + 0.25));
          tag(g, it[2], it[0] + 0.2 + it[3], 0.72, CZ + 0.25, 0.18, css(it[1]));
        });
        tag(g, 'clock: 1 s here stands for 1 ms', -2.6, 0.38, CZ + 0.25, 0.15, MUTED);
        // Voyage: the enzymes are instanced, so the chamber, the feed pipe, a legend bead and the rate column travel on.
        this.anchors = { chamber: chamber, feedPipe: pipeIn, enzymeDot: legendDots[0], rateBar: rateGauge.fill };
        this.voyageStands = stands;

        for (j = 0; j < NCV; j++) cvS[j] = 20 * (j / (NCV - 1)) * (j / (NCV - 1));
        built = true;
        reset(defaults(controls));
        // Still frame: a moment of the running chamber.
        var k, t = 0, p0 = defaults(controls);
        for (k = 0; k < 40; k++) { t += 1 / 60; update(1 / 60, p0, t); }
        clearTally(true);
        Z.products = 0;
        draw(0);
        // A shape for each kind, so they part without their colours (blue and green merge under blue-yellow colour
        // blindness, blue and violet under red-green): substrate a ball, product a diamond, inhibitor a cube.
        // Made last: a new geometry draws a random id, and earlier the seeded draws must stay as they were.
        prodMesh.geometry.dispose(); prodMesh.geometry = new THREE.OctahedronGeometry(0.095);
        inh.mesh.geometry.dispose(); inh.mesh.geometry = new THREE.BoxGeometry(0.15, 0.15, 0.15);
        heldI.geometry.dispose(); heldI.geometry = new THREE.BoxGeometry(0.22, 0.22, 0.22);
        legendDots[2].geometry = new THREE.OctahedronGeometry(0.13);
        legendDots[3].geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
      },
      reset: reset,
      update: update,
      readout: function () {
        michaelis(st.S, st.kcat, st.I, st.mode, mm);
        var counted = st.tT > 1 && st.tP > 0
          ? fmt(st.tP / (NE * st.tT), 2) + ' ± ' + fmt(rateError(st.tN, st.tP - st.bc, st.tQ, st.tP, st.tT), 2) + ' against ' + fmt(mm.v, 2) + ' per s (' + Math.round(st.tP) + ' products in ' + fmt(st.tT, 0) + ' s)'
          : 'counting… the formula gives ' + fmt(mm.v, 2) + ' per s';
        var inhLine = st.mode === 0 ? 'none'
          : st.mode === 1 ? 'competitive, [I] = ' + fmt(st.I, 1) + ' K_I: in ' + st.locked + ' of ' + NE + ' pockets now'
          : 'pure noncompetitive, [I] = ' + fmt(st.I, 1) + ' K_I: ' + st.locked + ' of ' + NE + ' enzymes locked now';
        return [
          ['Rate per enzyme: counted against formula', counted],
          ['Enzymes holding a substrate', st.busyNow + ' of ' + NE + ' now, ' + fmt(100 * (st.tT > 1 ? st.tB / st.tT : st.busy), 0) + ' % on average, formula ' + fmt(100 * mm.busy, 0) + ' %'],
          ['Apparent K_M and V_max', 'K_M ' + fmt(mm.KMapp, 2) + (st.mode === 1 ? ' (' + fmt(1 + st.I, 1) + ' × ' + fmt(mm.KM, 2) + ')' : '') +
            ', V_max ' + fmt(mm.Vapp, 2) + ' per s' + (st.mode === 2 ? ' (' + fmt(mm.Vmax, 1) + ' ÷ ' + fmt(1 + st.I, 1) + ')' : '')],
          ['k_cat/K_M, if 1 s here is 1 ms and [S] = 1 is 100 µM', sci(efficiency(st.kcat), 1) + ' per M per s; diffusion allows 10⁸ to 10⁹'],
          ['Inhibitor', inhLine]
        ];
      },
      readoutCore: 2,
      data: function () {
        var rows = dataRows(dpool, NSTOP, 5);
        for (var k = 0; k < NSTOP; k++) {
          var sv = Number(Math.pow(10, S_LO + k * S_STEP).toPrecision(2)), has = bT[k] > 0;
          michaelis(sv, st.kcat, st.I, st.mode, mmD);
          rows[k][0] = sv; rows[k][1] = mmD.v; rows[k][2] = bT[k];
          rows[k][3] = has ? bP[k] / (NE * bT[k]) : 0;
          rows[k][4] = has ? rateError(bN[k], bS[k], bQ[k], bP[k], bT[k]) : 0;
        }
        return { title: 'Rate per enzyme against substrate at k_cat = ' + fmt(st.kcat, 1) + ' per s' +
            (st.mode ? ', ' + (st.mode === 1 ? 'competitive' : 'pure noncompetitive') + ' inhibitor at ' + fmt(st.I, 1) + ' K_I' : ', no inhibitor') +
            ' (a row counted for 0 s has no measurement yet)',
          cols: ['[S] (units of the default K_M)', 'rate, Michaelis-Menten (per s)', 'counted for (s)', 'rate, counted (per s)', 'error of the count (per s)'], rows: rows };
      },
      panel: {
        title: 'Rate against substrate, and the double-reciprocal plot',
        draw: function (ctx, w, h) {
          var i, k, wl = Math.round(w * 0.62), wr = w - wl, kcat = st.kcat;
          michaelis(st.S, kcat, st.I, st.mode, mm);
          var opt = { xmin: 0, xmax: 20, ymin: 0, ymax: 1.1 * kcat, xLabel: '[S] (default K_M = 1)', yLabel: 'rate per enzyme (per s)', xTicks: 4, yTicks: 2 };
          var ax = PW.axes(ctx, wl, h, opt);
          for (i = 0; i < NCV; i++) {
            cv0[i] = kcat * cvS[i] / (mm.KM + cvS[i]);
            cvV[i] = mm.Vapp * cvS[i] / (mm.KMapp + cvS[i]);
          }
          if (st.mode) PW.plotLine(ctx, ax, cvS, cv0, rgba(C.steel, 0.7), 1.2);
          PW.plotLine(ctx, ax, cvS, cvV, css(C.amber), 2);
          // The old model's ghost: the rate with no enzyme, island 35's bare hill.
          if (st.ghost) {
            for (i = 0; i < NCV; i++) cvG[i] = bareRate(cvS[i]);
            // Drawn here, not with PW.plotLine, which clears the dash before it strokes.
            ctx.save();
            ctx.beginPath(); ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0); ctx.clip();
            ctx.beginPath();
            for (i = 0; i < NCV; i++) { if (i) ctx.lineTo(ax.X(cvS[i]), ax.Y(cvG[i])); else ctx.moveTo(ax.X(cvS[i]), ax.Y(cvG[i])); }
            if (ctx.setLineDash) ctx.setLineDash([6, 4]);
            ctx.strokeStyle = rgba(C.paper, 0.75); ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.restore();
            note(ctx, 'no enzyme', ax.x1 - 4, ax.Y(bareRate(20)) - 9, rgba(C.paper, 0.85), 'right');
          }
          // V_max and K_M of the curve shown.
          stroke(ctx, ax.x0, ax.Y(mm.Vapp), ax.x1, ax.Y(mm.Vapp), rgba(C.amber, 0.6), 1, [4, 3]);
          note(ctx, 'V_max', ax.x1 - 4, ax.Y(mm.Vapp) + (mm.Vapp > 0.8 * kcat ? 9 : -8), css(C.amber), 'right');
          if (mm.KMapp < 20) {
            stroke(ctx, ax.X(mm.KMapp), ax.Y(mm.Vapp / 2), ax.X(mm.KMapp), ax.y1, rgba(C.amber, 0.6), 1, [2, 3]);
            stroke(ctx, ax.x0, ax.Y(mm.Vapp / 2), ax.X(mm.KMapp), ax.Y(mm.Vapp / 2), rgba(C.amber, 0.6), 1, [2, 3]);
            note(ctx, 'K_M', ax.X(mm.KMapp) + 4, ax.y1 - 8, css(C.amber));
          }
          stroke(ctx, ax.X(st.S), ax.y0, ax.X(st.S), ax.y1, rgba(C.sky, 0.45), 1);
          // Counted points with error bars from the second-by-second counts.
          var now = stopOf(st.x);
          for (k = 0; k < NSTOP; k++) {
            if (!(bT[k] > 2)) continue;
            var s = Number(Math.pow(10, S_LO + k * S_STEP).toPrecision(2)), v = bP[k] / (NE * bT[k]), er = rateError(bN[k], bS[k], bQ[k], bP[k], bT[k]);
            var X = ax.X(s), Yv = clamp(ax.Y(v), ax.y0, ax.y1);
            stroke(ctx, X, clamp(ax.Y(v + er), ax.y0, ax.y1), X, clamp(ax.Y(v - er), ax.y0, ax.y1), css(C.white), 1);
            ring(ctx, X, Yv, k === now ? 3.4 : 2.2, css(C.white), true);
          }
          if (st.mode) note(ctx, 'no inhibitor', ax.x0 + 6, ax.y0 + 9, rgba(C.steel, 0.95));
          note(ctx, st.mode === 1 ? 'competitive' : st.mode === 2 ? 'pure noncompetitive' : 'Michaelis–Menten', ax.x0 + 6, ax.y0 + (st.mode ? 22 : 9), css(C.amber));
          note(ctx, 'counted', ax.x0 + 6, ax.y0 + (st.mode ? 35 : 22), css(C.white));

          // Right: 1/v against 1/[S]. A hyperbola becomes a straight line; its intercepts are 1/V_max and −1/K_M.
          var umin = -1.3 / mm.KM, umax = 2.4 / mm.KM;
          var top = 1.08 * (mm.KMapp / mm.Vapp * umax + 1 / mm.Vapp);
          ctx.save();
          ctx.translate(wl, 0);
          var ar = PW.axes(ctx, wr, h, { xmin: umin, xmax: umax, ymin: 0, ymax: top, xLabel: '1/[S]', yLabel: '1/v', xTicks: 0, yTicks: 0 });
          clipTo(ctx, ar);
          if (st.mode) {
            l2x[0] = -1 / mm.KM; l2y[0] = 0; l2x[1] = umax; l2y[1] = mm.KM / kcat * umax + 1 / kcat;
            stroke(ctx, ar.X(l2x[0]), ar.Y(l2y[0]), ar.X(l2x[1]), ar.Y(l2y[1]), rgba(C.steel, 0.8), 1.2);
          }
          stroke(ctx, ar.X(-1 / mm.KMapp), ar.Y(0), ar.X(umax), ar.Y(mm.KMapp / mm.Vapp * umax + 1 / mm.Vapp), css(C.amber), 2);
          for (k = 0; k < NSTOP; k++) {
            if (!(bT[k] > 2) || !(bP[k] > 0)) continue;
            var u = 1 / Number(Math.pow(10, S_LO + k * S_STEP).toPrecision(2));
            if (u < umax) ring(ctx, ar.X(u), ar.Y(NE * bT[k] / bP[k]), 2, css(C.white), true);
          }
          ring(ctx, ar.X(0), ar.Y(1 / mm.Vapp), 3, css(C.amber), false);
          ring(ctx, ar.X(-1 / mm.KMapp), ar.Y(0) - 1, 3, css(C.amber), false);
          ctx.restore();
          note(ctx, '1/V_max', ar.X(0) + 6, clamp(ar.Y(1 / mm.Vapp) - 9, ar.y0 + 20, ar.y1 - 8), css(C.amber));
          note(ctx, '−1/K_M', ar.X(-1 / mm.KMapp), ar.y1 - 9, css(C.amber), 'center');
          note(ctx, st.mode === 1 ? 'meet on the 1/v axis' : st.mode === 2 ? 'meet on the 1/[S] axis' : 'a straight line', ar.x1 - 4, ar.y0 + 9, MUTED, 'right');
          ctx.restore();
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\mathrm{E + S} \;\underset{k_{\text{off}}}{\overset{k_{\text{on}}}{\rightleftharpoons}}\; \mathrm{ES} \;\xrightarrow{\;k_{\text{cat}}\;}\; \mathrm{E + P}`,
            note: 'The scheme. Substrate S binds in the pocket of enzyme E. The complex ES either falls apart again or turns S into product P.' },
          { tex: String.raw`v = \frac{V_{\max}\,[\mathrm S]}{K_M + [\mathrm S]}, \qquad V_{\max} = k_{\text{cat}}\,[\mathrm E]_{\text{tot}}, \qquad K_M = \frac{k_{\text{off}} + k_{\text{cat}}}{k_{\text{on}}}`,
            note: 'The Michaelis–Menten law. V_max is the rate with every pocket full. K_M is the substrate level that gives half of it.' },
          { tex: String.raw`\frac{k_{\text{cat}}}{K_M} = k_{\text{on}}\,\frac{k_{\text{cat}}}{k_{\text{off}} + k_{\text{cat}}} \;\le\; k_{\text{on}} \;\lesssim\; 4\pi D a\,N_A \sim 10^{8}\text{–}10^{9}\ \mathrm{M^{-1}s^{-1}}`,
            note: 'Catalytic efficiency: the rate constant at low substrate. It cannot beat the rate at which diffusion brings substrate to the pocket.' },
          { tex: String.raw`v_{\text{comp}} = \frac{V_{\max}[\mathrm S]}{K_M\left(1 + [\mathrm I]/K_I\right) + [\mathrm S]}, \qquad v_{\text{non}} = \frac{V_{\max}}{1 + [\mathrm I]/K_I}\cdot\frac{[\mathrm S]}{K_M + [\mathrm S]}`,
            note: 'A competitive inhibitor raises the apparent K_M and leaves V_max. A pure noncompetitive one lowers V_max and leaves K_M.' },
          { tex: String.raw`\frac1v = \frac{K_M}{V_{\max}}\cdot\frac{1}{[\mathrm S]} + \frac{1}{V_{\max}}`,
            note: 'The double-reciprocal (Lineweaver–Burk) plot: a straight line that crosses the axes at 1/V_max and −1/K_M.' },
          { tex: String.raw`\frac{k_{\text{cat}}}{k_{\text{uncat}}} = e^{\Delta\Delta G^\ddagger/RT}, \qquad \theta = \frac{[\mathrm S]^n}{K^n + [\mathrm S]^n}`,
            note: 'Left: lowering the barrier by ΔΔG‡ multiplies the rate. Right: the Hill equation for an enzyme whose n sites help each other.' }
        ],
        derive: [
          String.raw`An enzyme is a protein with a pocket, the active site, shaped for one substrate. The substrate binds with rate constant \( k_{\text{on}} \). The complex ES then has two ways out: the substrate leaves unchanged (\( k_{\text{off}} \)) or it is converted and the product leaves (\( k_{\text{cat}} \)).`,
          String.raw`Soon after mixing, the amount of complex stops changing (Briggs and Haldane): \( k_{\text{on}}[\mathrm E][\mathrm S] = (k_{\text{off}} + k_{\text{cat}})[\mathrm{ES}] \). With \( [\mathrm E] = [\mathrm E]_{\text{tot}} - [\mathrm{ES}] \) this gives \( [\mathrm{ES}] = [\mathrm E]_{\text{tot}}[\mathrm S]/(K_M + [\mathrm S]) \). The rate is \( v = k_{\text{cat}}[\mathrm{ES}] \), which is the Michaelis–Menten law.`,
          String.raw`Two limits. With little substrate, \( v \approx (k_{\text{cat}}/K_M)[\mathrm E][\mathrm S] \): the enzyme waits for substrate and the rate grows in step with it. With much substrate, \( v \to V_{\max} \): every pocket is busy and more substrate cannot help. \( K_M \) is where half the pockets are full. It equals the dissociation constant \( k_{\text{off}}/k_{\text{on}} \) only when \( k_{\text{cat}} \ll k_{\text{off}} \).`,
          String.raw`The speed limit. \( k_{\text{cat}}/K_M = k_{\text{on}}\,k_{\text{cat}}/(k_{\text{off}} + k_{\text{cat}}) \) is at most \( k_{\text{on}} \), and \( k_{\text{on}} \) is at most the rate of meeting by diffusion. Smoluchowski: \( k = 4\pi D a N_A \), about \( 10^{9}\text{–}10^{10}\ \mathrm{M^{-1}s^{-1}} \) for small molecules, and \( 10^{8}\text{–}10^{9} \) when the target is a small pocket on a big protein. Enzymes such as triose phosphate isomerase and acetylcholinesterase reach about \( 10^{8} \): they convert nearly every substrate that arrives.`,
          String.raw`Inhibitors. A competitive inhibitor fits the pocket: \( \mathrm{E + I} \rightleftharpoons \mathrm{EI} \), with \( K_I = [\mathrm E][\mathrm I]/[\mathrm{EI}] \). It removes free enzyme, so \( K_M \) becomes \( K_M(1 + [\mathrm I]/K_I) \), but enough substrate wins the pocket back and \( V_{\max} \) is unchanged. A pure noncompetitive inhibitor binds elsewhere, to E and ES equally well, and stops the chemistry (with two different constants the inhibition is called mixed). A share \( 1/(1 + [\mathrm I]/K_I) \) of the enzymes still works: \( V_{\max} \) falls and \( K_M \) stays. On the double-reciprocal plot the lines meet on the vertical axis in the first case and on the horizontal axis in the second.`,
          String.raw`Where the speed comes from. As on the reaction-rates island, a reaction must cross a barrier \( \Delta G^\ddagger \). The pocket fits the transition state better than it fits the substrate (Pauling's idea), so the barrier is lower by \( \Delta\Delta G^\ddagger \) and the rate grows by \( e^{\Delta\Delta G^\ddagger/RT} \). A speed-up of \( 10^{17} \) needs \( RT\ln 10^{17} \approx 98\ \mathrm{kJ/mol} \) at 300 K. The enzyme speeds both directions alike and does not move the equilibrium.`,
          String.raw`Some enzymes have several sites that help each other: binding at one makes the next easier. The curve is then S-shaped, \( \theta = [\mathrm S]^n/(K^n + [\mathrm S]^n) \) with a Hill coefficient \( n > 1 \) (about 2.8 for oxygen on haemoglobin). Such enzymes work as switches. The single-site enzyme here has \( n = 1 \).`,
          String.raw`The scene. Each of the 12 enzymes is a chain of random events with exponential waiting times (Gillespie's algorithm), exact for these rates: \( k_{\text{on}} = 10 \) per second per unit of [S], \( k_{\text{off}} = 5 \) per second, and inhibitor release at 2 per second. Substrate and inhibitor are held at fixed levels: each bead taken is replaced. The pure noncompetitive inhibitor locks an enzyme as it is, empty or loaded: a locked enzyme neither takes nor lets go of substrate, and then the law above holds exactly. The beads show the counts (30 per unit of [S]); their paths are for the eye. Error bars come from second-by-second counts. Reading 1 s as 1 ms and one unit of [S] as 100 µM gives \( k_{\text{on}} = 10^{8}\ \mathrm{M^{-1}s^{-1}} \); these are model values.`
        ],
        tryIt: [
          'Leave the defaults ([S] = 1, k_cat = 5 per second, no inhibitor) for 30 seconds. Expected: the counted rate settles at 2.5 per second per enzyme, half of V_max, within about 0.1, and on average half of the 12 enzymes hold a substrate. Here [S] equals K_M.',
          'Slide the substrate to its top stop ([S] = 20), then to −0.7 ([S] = 0.20). Expected: at 20 the rate is 4.76 per second, 95 % of V_max, and nearly every pocket is full; at 0.20 it is 0.83 per second and most enzymes sit idle. Each stop leaves a white point on the amber curve, within its error bar.',
          'Choose Competitive with [I] = 2 and read the rate at [S] = 1 and at [S] = 20; then choose Pure noncompetitive. Expected: competitive: K_M triples to 3.00 and V_max stays 5. At [S] = 1 the rate drops to 1.25; at [S] = 20 it recovers to 4.35. Pure noncompetitive: V_max falls to 1.67 and K_M stays 1.00; at [S] = 20 the rate is only 1.59, and no amount of substrate brings it back.',
          'With no inhibitor, raise k_cat to 20. Expected: V_max is 20 but K_M rises to 2.50, because a faster exit empties the pocket sooner. At [S] = 1 the rate is 5.71 per second with only 29 % of the enzymes busy, and k_cat/K_M reads 8.0×10⁷ per M per s, close to the limit of 10⁸ set by k_on.'
        ],
        facts: [
          'Leonor Michaelis and Maud Menten published their rate law in 1913. Briggs and Haldane gave the steady-state derivation in 1925.',
          'One molecule of carbonic anhydrase turns over about 10⁶ molecules of CO₂ per second. Catalase, which breaks down hydrogen peroxide, is among the fastest enzymes known.',
          'Many drugs are enzyme inhibitors. Statins block HMG-CoA reductase and lower cholesterol; aspirin blocks cyclooxygenase.',
          'The enzyme OMP decarboxylase speeds its reaction by a factor of about 10¹⁷.'
        ],
        refs: [
          'Cornish-Bowden, Fundamentals of Enzyme Kinetics',
          'Fersht, Structure and Mechanism in Protein Science',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell'
        ],
        hood: {
          model: String.raw`Twelve enzymes, each a four-state Markov chain: empty, holding substrate (ES), holding inhibitor (EI), or both (ESI). Rates per scene second: binding \( 10\,[\mathrm S] \), release 5, catalysis \( k_{\text{cat}} \) (the slider, clamped to 0.5 to 40), inhibitor on \( 2\,[\mathrm I] \) and off 2, so \( K_I = 1 \) and \( K_M = (5 + k_{\text{cat}})/10 \). Competitive: the inhibitor binds only the empty enzyme. Pure noncompetitive: it binds empty and loaded enzymes at the same rate, and a locked enzyme neither converts nor releases its substrate. \( [\mathrm S] \) and \( [\mathrm I] \) are held constant, so nothing is used up and no product builds up. The beads in the chamber are a display of these levels.`,
          method: String.raw`Gillespie's direct method over the twelve enzymes: the waiting time to the next event is exponential with the sum of all exit rates, and the event is picked in proportion to its rate. Because the levels are held, the rates are constant between events and the method is exact; a wait cut off by the end of a frame is simply drawn again, which changes nothing for a memoryless process. Start: each enzyme is seeded from the steady-state mix, so a run begins near balance. The substrate slider is \( \log_{10}[\mathrm S] \) in 47 stops from −1 to 1.3, and \( [\mathrm S] \) is rounded to two significant figures (0.10 to 20). Up to 256 events per frame are drawn; all are counted.`,
          observables: String.raw`The counted rate is products divided by 12 enzymes and by the seconds counted, starting 2 s after any change. Its error comes from one-second batches: with five or more, the standard error of the batch mean (variance floored at a quarter of the mean); with fewer, \( \sqrt{\text{products}} \). "Holding a substrate" counts ES and ESI. The formula values are \( v = V_{\text{app}}[\mathrm S]/(K_{\text{app}} + [\mathrm S]) \) with \( K_{\text{app}} = K_M(1 + [\mathrm I]) \) or \( V_{\text{app}} = k_{\text{cat}}/(1 + [\mathrm I]) \). Each slider stop keeps its own tally and becomes a white point; a typed value between stops is counted in the readout only. Gauges and the scene's rate label are smoothed over 2 s. The old model's ghost is island 35's Arrhenius rule on its bare hill: \( k = 10^{13}\ \mathrm{s^{-1}}\, e^{-E_a/RT} \) with \( E_a = 75 \) kJ/mol and \( RT = 2.494 \) kJ/mol (300 K) gives 0.87 per second for one substrate molecule, \( 8.7\times10^{-4} \) per scene second; with the scene's 30 beads per unit of \( [\mathrm S] \) among 12 enzymes the dashed line is \( 2.2\times10^{-3}\,[\mathrm S] \) per enzyme per second. The Hill and ball drawing reads the same rule backwards: the hill with the enzyme is \( RT\ln(10^{13}\ \mathrm{s^{-1}}/k_{\text{cat}}) \) with \( k_{\text{cat}} \) in real seconds, 53 kJ/mol at default.`,
          units: String.raw`\( [\mathrm S] \) is in units of the default \( K_M \), \( [\mathrm I] \) in units of \( K_I \), time in scene seconds. The comparison with the diffusion limit rests on one stated reading: a unit of \( [\mathrm S] \) is 100 µM and a scene second is 1 ms. Then \( k_{\text{on}} = 10/(10^{-4}\ \mathrm{M}\times10^{-3}\ \mathrm{s}) = 10^{8}\ \mathrm{M^{-1}s^{-1}} \), the default \( k_{\text{cat}} \) is 5,000 per second, and \( k_{\text{cat}}/K_M \) is the scene value times \( 10^{7} \): \( 5\times10^{7} \) by default and never above \( 10^{8} \). Beads: 30 per unit of \( [\mathrm S] \), 6 per unit of \( [\mathrm I] \); they drift at about 0.9 m/s with a 0.3 s memory, for the eye.`,
          limits: String.raw`Binding is not the result of beads meeting enzymes: it is drawn at a fixed rate, so crowding and geometry play no part and the diffusion limit is a number put in, not found. One substrate, one irreversible step, no separate product release and no back reaction, so the Haldane relation and product inhibition are absent. Holding \( [\mathrm S] \) fixed removes the progress curve a real assay records. The pure noncompetitive case, with equal binding to E and ES, is rare in practice; most real cases are mixed. Twelve enzymes give large shot noise: about 3 % on a rate counted for 30 s at default.`,
          open: String.raw`Designing enzymes from scratch still falls well short of natural ones. Computed designs (Röthlisberger and co-workers, 2008) started many orders of magnitude slower than natural enzymes; rounds of laboratory evolution made them a few hundred times faster without closing the gap, and why designs fall short is not fully understood. How much a protein's own motions contribute to catalysis remains disputed. Single-molecule experiments (English and co-workers, 2006) found that one enzyme's turnover rate wanders over time, yet the Michaelis–Menten form survives on average.`,
          primary: [
            'L. Michaelis and M. L. Menten, Biochem. Z. 49, 333 (1913)',
            'G. E. Briggs and J. B. S. Haldane, Biochem. J. 19, 338 (1925)',
            'H. Lineweaver and D. Burk, J. Am. Chem. Soc. 56, 658 (1934)',
            'D. T. Gillespie, J. Phys. Chem. 81, 2340 (1977)',
            'A. Radzicka and R. Wolfenden, Science 267, 90 (1995)',
            'B. P. English et al., Nat. Chem. Biol. 2, 87 (2006)'
          ]
        }
      }
    });
  })();
})();
