(function () {
  'use strict';
  var PW = window.PW, C = PW.C;
  var V3 = THREE.Vector3;
  var UP = new V3(0, 1, 0);

  var _glow = null;
  function glowTex() {
    if (_glow) return _glow;
    var cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    var ctx = cv.getContext('2d');
    var gr = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.4, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 32, 32);
    _glow = new THREE.CanvasTexture(cv);
    return _glow;
  }

  // Thin cylinder stretched between two points (parent-local space).
  function beam(hex, r) {
    var m = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 1, 6),
      new THREE.MeshBasicMaterial({ color: hex, transparent: true })
    );
    var d = new V3();
    m.setSeg = function (a, b) {
      d.subVectors(b, a);
      var len = d.length();
      if (len < 1e-4) { m.visible = false; return; }
      m.visible = true;
      m.position.copy(a).addScaledVector(d, 0.5);
      m.scale.set(1, len, 1);
      m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
    };
    return m;
  }

  function post(g, x, top, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(0.14, top, 0.14), PW.mat(C.slate, { rough: 0.8 }));
    m.position.set(x, top / 2, z || 0);
    g.add(m);
    return m;
  }

  // Control values with a safe fallback (reset is also called with the station's own defaults).
  function flag(v, d) { return v === undefined || v === null ? d : !!v; }
  function numOr(v, d) { v = Number(v); return isFinite(v) ? v : d; }

  // One draw call for any number of straight segments. arr = [x,y,z, x,y,z, ...], two points per segment.
  function segs(arr, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
    var m = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: hex, transparent: true, opacity: opacity === undefined ? 0.8 : opacity
    }));
    m.frustumCulled = false;
    return m;
  }

  // Ruler along X: base line plus a tick every `step` metres; every `major`-th tick is longer.
  // tick > 0 points up, tick < 0 points down.
  function rulerX(x0, x1, y, z, step, major, tick, hex) {
    var a = [x0, y, z, x1, y, z];
    var n = Math.round((x1 - x0) / step);
    for (var i = 0; i <= n; i++) {
      var x = x0 + i * step;
      a.push(x, y, z, x, y + (i % major === 0 ? tick : tick * 0.55), z);
    }
    return segs(a, hex, 0.8);
  }

  // ── 2D panel helpers ──
  var INK = '#e8ecf4', DIM = '#8b97b8';
  var css = PW.css;
  function ptext(ctx, str, x, y, color, align) {
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
  // Vertical marker at data x, between data ya and yb.
  function vmark(ctx, ax, x, ya, yb, color, dashed) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    if (dashed && ctx.setLineDash) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(ax.X(x), ax.Y(ya));
    ctx.lineTo(ax.X(x), ax.Y(yb));
    ctx.stroke();
    ctx.restore();
  }
  var ONE_X = new Float32Array(1), ONE_Y = new Float32Array(1);
  function pdot(ctx, ax, x, y, color, r) {
    ONE_X[0] = x; ONE_Y[0] = y;
    PW.plotDots(ctx, ax, ONE_X, ONE_Y, color, r);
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

  // ───────────────────────── 9. Electricity ─────────────────────────
  (function () {
    var DEF = { q2: -1, gap: 4, lines: true, equi: false };
    var NX = 17, NY = 9, X0 = -5.6, DX = 0.7, Y0 = 0.6, DY = 0.6, CY = 3;
    var NS = 60, R1 = 0.55;
    var K = 100;            // display constant: force readout = K·q1·q2 / r² (relative units)
    var left, right, rightMat, field, specks, sPos, sLife, fa1, fa2, qLabel, lLabel;
    var lastQ = null, lastGap = null;
    var dummy = new THREE.Object3D(), col = new THREE.Color(), dir = new V3();
    var cLow = new THREE.Color(C.steel).multiplyScalar(0.4), cHigh = new THREE.Color(C.amber);
    var E = { x: 0, y: 0 };
    var va = new V3(), vb = new V3();

    // Field lines: RK2 steps along E, inside the box |x| <= XBD, YLO <= y <= YHI.
    var XBD = 5.9, YLO = 0.3, YHI = 5.7;
    var LPC = 16;                     // lines per unit of charge
    var HS = 0.07, MAXSTEP = 240, MAXLINES = 48;
    var lineObj, lPos, lv = 0, heads, nLines = 0, lineQ = null, lineGap = null;

    // Equipotentials: marching squares on a 0.1 m grid. Levels are V in units of k·q/m.
    var GXS = 0.1, NXG = Math.round(2 * XBD / GXS) + 1, NYG = Math.round((YHI - YLO) / GXS) + 1;
    var LEVELS = [-1.6, -0.9, -0.55, -0.35, -0.2, 0, 0.2, 0.35, 0.55, 0.9, 1.6];
    var MAXEV = 9000;
    var vg = new Float32Array(NXG * NYG), mqx = new Float32Array(4), mqy = new Float32Array(4);
    var equiObj, ePos, eCol, ev = 0, equiQ = null, equiGap = null;
    var cPosV = new THREE.Color(C.coral), cNegV = new THREE.Color(C.sky), cZeroV = new THREE.Color(C.paper);

    var standL, standR, dimLine, dimPos, dimLabel, nullRing, nullLabel;

    // Panel buffers: three stretches of the axis, clipped near the charges.
    var NPT = 48, PXS = new Float32Array(NPT), PV = new Float32Array(NPT), PE = new Float32Array(NPT);

    function rad(q) { return 0.35 + 0.2 * Math.abs(q); }

    // Field of q1 = +1 at (-gap/2, CY) and q2 at (+gap/2, CY), k = 1.
    function fieldAt(x, y, q2, gap) {
      var ay = y - CY;
      var ax = x + gap / 2, r2 = ax * ax + ay * ay + 1e-4, r3 = r2 * Math.sqrt(r2);
      var ex = ax / r3, ey = ay / r3;
      var bx = x - gap / 2;
      r2 = bx * bx + ay * ay + 1e-4; r3 = r2 * Math.sqrt(r2);
      E.x = ex + q2 * bx / r3;
      E.y = ey + q2 * ay / r3;
    }

    // Potential of the same pair, k = 1, with the same softening as fieldAt.
    function potAt(x, y, q2, gap) {
      var ay = y - CY, ax = x + gap / 2, bx = x - gap / 2;
      return 1 / Math.sqrt(ax * ax + ay * ay + 1e-4) + q2 / Math.sqrt(bx * bx + ay * ay + 1e-4);
    }

    // Force between the pair in scene units: above zero pushes apart, below zero pulls together.
    function forceOf(q2, gap) { return K * q2 / (gap * gap); }

    // Point on the axis where the two fields cancel, or null when there is none.
    function nullX(q2, gap) {
      if (q2 === 0 || q2 === -1) return null;
      var s = Math.sqrt(Math.abs(q2));
      if (q2 > 0) return -gap / 2 + gap / (1 + s);          // between like charges
      if (s < 1) return gap / 2 + gap * s / (1 - s);        // beyond the weaker (right) charge
      return -gap / 2 - gap / (s - 1);                      // beyond the weaker (left) charge
    }

    // Trace n lines from the charge at x = cx. sgn = +1 follows E (from a positive charge),
    // sgn = −1 runs against E (back from a negative charge). Midpoint (RK2) steps of fixed length HS.
    function traceFrom(cx, r0, n, sgn, q2, gap) {
      var rr = rad(q2);
      for (var i = 0; i < n && nLines < MAXLINES; i++) {
        var a = (i + 0.5) / n * 2 * Math.PI;
        var x = cx + Math.cos(a) * (r0 + 0.03), y = CY + Math.sin(a) * (r0 + 0.03);
        var first = lv;
        for (var s = 0; s < MAXSTEP; s++) {
          fieldAt(x, y, q2, gap);
          var m = Math.sqrt(E.x * E.x + E.y * E.y);
          if (m < 1e-6) break;
          var mx = x + sgn * 0.5 * HS * E.x / m, my = y + sgn * 0.5 * HS * E.y / m;
          fieldAt(mx, my, q2, gap);
          m = Math.sqrt(E.x * E.x + E.y * E.y);
          if (m < 1e-6) break;
          var nx = x + sgn * HS * E.x / m, ny = y + sgn * HS * E.y / m;
          if (Math.abs(nx) > XBD || ny < YLO || ny > YHI) break;
          lPos[lv * 3] = x; lPos[lv * 3 + 1] = y; lPos[lv * 3 + 2] = 0; lv++;
          lPos[lv * 3] = nx; lPos[lv * 3 + 1] = ny; lPos[lv * 3 + 2] = 0; lv++;
          x = nx; y = ny;
          var dl = Math.sqrt((x + gap / 2) * (x + gap / 2) + (y - CY) * (y - CY));
          var dr = Math.sqrt((x - gap / 2) * (x - gap / 2) + (y - CY) * (y - CY));
          if (dl < R1 || (q2 !== 0 && dr < rr)) break;
        }
        // One arrowhead per line, at its middle, pointing along E.
        var nseg = (lv - first) / 2;
        if (nseg >= 4) {
          var k = first + 2 * Math.floor(nseg * 0.5);
          dir.set((lPos[k * 3 + 3] - lPos[k * 3]) * sgn, (lPos[k * 3 + 4] - lPos[k * 3 + 1]) * sgn, 0).normalize();
          dummy.position.set(lPos[k * 3], lPos[k * 3 + 1], 0);
          dummy.quaternion.setFromUnitVectors(UP, dir);
          dummy.scale.setScalar(1);
        } else {
          dummy.position.set(x, y, 0);
          dummy.scale.setScalar(0.0001);
        }
        dummy.updateMatrix();
        heads.setMatrixAt(nLines, dummy.matrix);
        nLines++;
      }
    }

    function traceAll(q2, gap) {
      lineQ = q2; lineGap = gap;
      lv = 0; nLines = 0;
      if (q2 < -1) {
        // The negative charge is the stronger one: every line ends on it, so start there and run backwards.
        traceFrom(gap / 2, rad(q2), Math.round(LPC * -q2), -1, q2, gap);
      } else {
        traceFrom(-gap / 2, R1, LPC, 1, q2, gap);
        if (q2 > 0) traceFrom(gap / 2, rad(q2), Math.round(LPC * q2), 1, q2, gap);
      }
      lineObj.geometry.setDrawRange(0, lv);
      lineObj.geometry.attributes.position.needsUpdate = true;
      heads.count = nLines;
      heads.instanceMatrix.needsUpdate = true;
    }

    function emitSeg(x0, y0, x1, y1, c) {
      if (ev + 2 > MAXEV) return;
      ePos[ev * 3] = x0; ePos[ev * 3 + 1] = y0; ePos[ev * 3 + 2] = 0;
      eCol[ev * 3] = c.r; eCol[ev * 3 + 1] = c.g; eCol[ev * 3 + 2] = c.b; ev++;
      ePos[ev * 3] = x1; ePos[ev * 3 + 1] = y1; ePos[ev * 3 + 2] = 0;
      eCol[ev * 3] = c.r; eCol[ev * 3 + 1] = c.g; eCol[ev * 3 + 2] = c.b; ev++;
    }

    function buildEqui(q2, gap) {
      equiQ = q2; equiGap = gap;
      var i, j;
      for (j = 0; j < NYG; j++) {
        for (i = 0; i < NXG; i++) vg[j * NXG + i] = potAt(-XBD + i * GXS, YLO + j * GXS, q2, gap);
      }
      ev = 0;
      for (var l = 0; l < LEVELS.length; l++) {
        var L = LEVELS[l];
        if (L === 0 && q2 >= 0) continue;         // V = 0 exists only between unlike charges
        var c = L > 0 ? cPosV : L < 0 ? cNegV : cZeroV;
        for (j = 0; j < NYG - 1; j++) {
          for (i = 0; i < NXG - 1; i++) {
            var a = vg[j * NXG + i] - L, b = vg[j * NXG + i + 1] - L;
            var cc = vg[(j + 1) * NXG + i + 1] - L, d = vg[(j + 1) * NXG + i] - L;
            var pa = a > 0, pb = b > 0, pc = cc > 0, pd = d > 0;
            if (pa === pb && pb === pc && pc === pd) continue;
            var x0 = -XBD + i * GXS, y0 = YLO + j * GXS, n = 0;
            if (pa !== pb) { mqx[n] = x0 + GXS * a / (a - b); mqy[n] = y0; n++; }
            if (pb !== pc) { mqx[n] = x0 + GXS; mqy[n] = y0 + GXS * b / (b - cc); n++; }
            if (pd !== pc) { mqx[n] = x0 + GXS * d / (d - cc); mqy[n] = y0 + GXS; n++; }
            if (pa !== pd) { mqx[n] = x0; mqy[n] = y0 + GXS * a / (a - d); n++; }
            for (var s = 0; s + 1 < n; s += 2) emitSeg(mqx[s], mqy[s], mqx[s + 1], mqy[s + 1], c);
          }
        }
      }
      equiObj.geometry.setDrawRange(0, ev);
      equiObj.geometry.attributes.position.needsUpdate = true;
      equiObj.geometry.attributes.color.needsUpdate = true;
    }

    // Field lines and equipotentials are rebuilt only when shown and out of date.
    function overlays(p) {
      var q2 = p.q2, gap = p.gap;
      var showL = flag(p.lines, DEF.lines), showE = flag(p.equi, DEF.equi);
      lineObj.visible = showL;
      heads.visible = showL;
      if (showL && (lineQ !== q2 || lineGap !== gap)) traceAll(q2, gap);
      equiObj.visible = showE;
      if (showE && (equiQ !== q2 || equiGap !== gap)) buildEqui(q2, gap);
    }

    function layout(q2, gap) {
      lastQ = q2; lastGap = gap;
      var rr = rad(q2);
      left.position.set(-gap / 2, CY, 0);
      right.position.set(gap / 2, CY, 0);
      right.scale.setScalar(rr);
      var hex = q2 > 0 ? C.coral : q2 < 0 ? C.sky : C.steel;
      rightMat.color.setHex(hex);
      rightMat.emissive.setHex(hex);
      lLabel.position.set(-gap / 2, CY - R1 - 0.4, 0);
      qLabel.position.set(gap / 2, CY - rr - 0.4, 0);
      qLabel.setText((q2 > 0 ? '+' : q2 < 0 ? '−' : '') + Math.abs(q2));

      var i = 0;
      for (var iy = 0; iy < NY; iy++) {
        for (var ix = 0; ix < NX; ix++, i++) {
          var x = X0 + ix * DX, y = Y0 + iy * DY;
          fieldAt(x, y, q2, gap);
          var mag = Math.sqrt(E.x * E.x + E.y * E.y);
          var dl = Math.sqrt((x + gap / 2) * (x + gap / 2) + (y - CY) * (y - CY));
          var dr = Math.sqrt((x - gap / 2) * (x - gap / 2) + (y - CY) * (y - CY));
          var s = Math.min(1, Math.max(0.1, Math.pow(mag, 0.4) * 0.8));
          dummy.position.set(x, y, 0);
          if (mag < 1e-5 || dl < R1 + 0.15 || dr < rr + 0.15) {
            dummy.scale.setScalar(0.0001);
          } else {
            dir.set(E.x / mag, E.y / mag, 0);
            dummy.quaternion.setFromUnitVectors(UP, dir);
            dummy.scale.setScalar(0.6 + 0.8 * s);
          }
          dummy.updateMatrix();
          field.setMatrixAt(i, dummy.matrix);
          col.copy(cLow).lerp(cHigh, s);
          field.setColorAt(i, col);
        }
      }
      field.instanceMatrix.needsUpdate = true;
      field.instanceColor.needsUpdate = true;

      var F = q2 / (gap * gap);          // > 0 pushes apart
      var pull = F < 0;
      // Length is linear in F and hits 2.2 m only at the strongest setting (|q2| = 2, gap 2),
      // so the arrows always grow as the charges close in. One sits above, one below, so they never cross.
      var len = Math.min(Math.abs(F) * 4.4, 2.2);
      fa1.setVec(va.set(-gap / 2, CY + R1 + 0.25, 0), vb.set(pull ? len : -len, 0, 0));
      fa2.setVec(va.set(gap / 2, CY - rr - 0.25, 0), vb.set(pull ? -len : len, 0, 0));

      // Stands, the "r" dimension line and the marker where the field cancels.
      standL.position.x = -gap / 2;
      standR.position.x = gap / 2;
      var yd = 1.2, h = gap / 2;
      dimPos[0] = -h; dimPos[1] = yd; dimPos[3] = h; dimPos[4] = yd;
      dimPos[6] = -h; dimPos[7] = yd - 0.12; dimPos[9] = -h; dimPos[10] = yd + 0.12;
      dimPos[12] = h; dimPos[13] = yd - 0.12; dimPos[15] = h; dimPos[16] = yd + 0.12;
      dimLine.geometry.attributes.position.needsUpdate = true;
      dimLabel.setText('r = ' + gap.toFixed(1) + ' m');
      var xn = nullX(q2, gap);
      var showN = xn !== null && Math.abs(xn) < 5.6;
      nullRing.visible = showN;
      nullLabel.visible = showN;
      if (showN) {
        nullRing.position.set(xn, CY, 0);
        nullLabel.position.set(xn, CY + 0.42, 0);
      }
    }

    function spawn(i, q2, gap) {
      var onRight = q2 > 0 && Math.random() < q2 / (1 + q2);
      var a = Math.random() * Math.PI * 2;
      var r = (onRight ? rad(q2) : R1) + 0.12;
      sPos[i * 3] = (onRight ? gap / 2 : -gap / 2) + Math.cos(a) * r;
      sPos[i * 3 + 1] = CY + Math.sin(a) * r;
      sPos[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
      sLife[i] = 3 + Math.random() * 5;
    }

    function stepSpecks(dt, q2, gap) {
      var rr = rad(q2);
      for (var i = 0; i < NS; i++) {
        var x = sPos[i * 3], y = sPos[i * 3 + 1];
        fieldAt(x, y, q2, gap);
        var mag = Math.sqrt(E.x * E.x + E.y * E.y) + 1e-6;
        var sp = Math.min(3, Math.max(0.5, mag * 4));   // m/s, capped
        x += E.x / mag * sp * dt;
        y += E.y / mag * sp * dt;
        sLife[i] -= dt;
        var dl = Math.sqrt((x + gap / 2) * (x + gap / 2) + (y - CY) * (y - CY));
        var dr = Math.sqrt((x - gap / 2) * (x - gap / 2) + (y - CY) * (y - CY));
        if (sLife[i] < 0 || dl < R1 + 0.03 || dr < rr + 0.03 || Math.abs(x) > 6 || y < 0.3 || y > 6.5) {
          spawn(i, q2, gap);
        } else {
          sPos[i * 3] = x; sPos[i * 3 + 1] = y;
        }
      }
      specks.geometry.attributes.position.needsUpdate = true;
    }

    function reset(p) {
      layout(p.q2, p.gap);
      overlays(p);
      for (var i = 0; i < NS; i++) spawn(i, p.q2, p.gap);
      for (var k = 0; k < 60; k++) stepSpecks(0.05, p.q2, p.gap);
    }

    // Fill the panel buffers for one stretch of the axis, x from a to b.
    function stretch(a, b, q2, gap) {
      for (var i = 0; i < NPT; i++) {
        var x = a + (b - a) * i / (NPT - 1);
        PXS[i] = x;
        PV[i] = K * potAt(x, CY, q2, gap);
        fieldAt(x, CY, q2, gap);
        PE[i] = K * E.x;
      }
    }

    PW.addStation({
      n: 9,
      title: 'Electricity',
      tagline: 'Charges push and pull',
      hook: 'When do two electric charges pull together, and when do they push apart?',
      // The quest reads the charge and the gap the scene was last laid out with.
      quest: [
        { ask: 'Make the two charges push each other apart.',
          done: function () { return lastQ > 0; },
          win: 'Two charges of the same kind push apart. A plus and a minus pull together.' },
        { ask: 'Now push the force above 20. Moving them closer helps most.',
          done: function () { return lastQ !== null && lastGap > 0 && Math.abs(K * lastQ / (lastGap * lastGap)) >= 20; },
          win: 'Halve the gap and the force grows four times. Close charges push and pull far harder.' }
      ],
      bet: {
        options: ['Same kind push apart', 'Same kind pull together', 'Close ones always pull'],
        right: 0,
        miss: 'Many guess that alike things attract. Two charges of the same kind push apart; a plus and a minus pull together.',
        after: 1
      },
      notYet: 'Here the charges feel each other at once. Shake one, and how long before the other notices?',
      notYetAt: 19,
      tasks: [
        // Anchor and scale on F = K·q₁·q₂ / r² (the "Force" readout row, forceOf). Anchor: the default pair, +1 and −1
        // at 4 m, 6.25 shown as 6.3 units. Each set-up changes one part by a factor of two: half the gap (four times,
        // 25.0), twice the second charge (twice, 12.5), half the second charge (half, 3.1). No gap of 8 m: Try-it 2
        // prints that force.
        { text: 'Charges +1 and −1 held 4 m apart pull with a force of 6.3 units. Change one thing, as below: how strong is the force now?',
          hint: 'The force is k·q₁·q₂ / r². Ask what the change does to the top, and what it does to the bottom.',
          guess: { unit: 'units', tol: 0.1,
                   from: { q2: -1, gap: 4 },      // the anchor of the text: the set-up line lists only what differs
                   value: function (p) { return Math.abs(forceOf(p.q2, p.gap)); },
                   then: [
                     { q2: -1, gap: 2 },
                     { q2: -2, gap: 4 },
                     { q2: -0.5, gap: 4 }
                   ],
                   how: 'Force goes as the charges multiplied, over the gap squared. Half the gap: four times 6.3. Twice the second charge: twice 6.3. Half the charge: half of it.',
                   wrong: [
                     // The force in step with one over the gap: (4 m)/r where the law has (4 m)²/r².
                     { value: function (p) { return p.gap === 4 ? null : Math.abs(forceOf(p.q2, 4)) * 4 / p.gap; },
                       say: 'That is the straight-line rule: half the gap, twice the force. The force goes as one over the gap squared.' },
                     // The charge counted twice, as the gap is: q₂² where the law has q₂.
                     { value: function (p) { return Math.abs(p.q2) === 1 ? null : Math.abs(forceOf(-1, p.gap)) * p.q2 * p.q2; },
                       say: 'That squares the charge as it squares the gap. A charge counts once: the force changes in step with it.' }
                   ] } }
      ],
      // No boundary or challenge here: the scene is a static map with one closed formula, so every threshold is a
      // single slider nudge. Anchor of the why: the default pair (6.3 units) and half its gap (25.0 units).
      why: {
        q: 'With charges +1 and −1, the pull is 6.3 units at a gap of 4 m and 25.0 units at 2 m. Why four times as strong, not twice?',
        options: [
          'Distance uses the push up: less is lost over a short gap',
          'Closer to a charge, its field lines are packed tighter',
          'The push spreads over a sphere, whose area goes as r²'
        ],
        answer: 2,
        because: [
          'Nothing is used up on the way: no field line stops in empty space. The lines only spread apart, so fewer cross each patch.',
          'True, but why four? On this flat picture, lines at half the distance are only twice as dense. In space they spread over a sphere.',
          'Yes. The same push crosses every sphere round the charge. At half the distance the sphere has a quarter of the area: the push is four times as strong.'
        ]
      },
      level: 'First-year university',
      law: 'F = k·q₁·q₂ / r²',
      text: 'Like charges push apart; unlike charges pull together. The small arrows show which way a positive speck gets pushed, and the glowing specks follow them. Field lines trace the same push from plus to minus. Bring the charges closer: the force grows fast.',
      controls: [
        { key: 'q2', label: 'Second charge', lvl: 1, min: -2, max: 2, step: 0.5, value: DEF.q2, unit: '' },
        { key: 'gap', label: 'Gap', lvl: 1, min: 2, max: 8, step: 0.5, value: DEF.gap, unit: 'm' },
        { key: 'lines', label: 'Show field lines', plain: 'Show the lines of push', lvl: 2, type: 'toggle', value: DEF.lines },
        { key: 'equi', label: 'Show equipotentials', plain: 'Show level lines, as on a hill map', lvl: 2, type: 'toggle', value: DEF.equi }
      ],
      // Hands on the scene: the right charge slides along the line through both; the left one mirrors it.
      handles: [ { key: 'gap', at: function (gap) { return [gap / 2, CY, 0]; } } ],
      build: function (g) {
        var sg = new THREE.SphereGeometry(1, 24, 16);
        left = new THREE.Mesh(sg, PW.mat(C.coral, { emissive: 0.5, rough: 0.4 }));
        left.scale.setScalar(R1);
        rightMat = PW.mat(C.sky, { emissive: 0.5, rough: 0.4 });
        right = new THREE.Mesh(sg, rightMat);
        g.add(left); g.add(right);
        lLabel = PW.label('+1', { h: 0.4 });
        qLabel = PW.label('−1', { h: 0.4 });
        g.add(lLabel); g.add(qLabel);

        field = new THREE.InstancedMesh(
          new THREE.ConeGeometry(0.06, 0.32, 5),
          new THREE.MeshBasicMaterial({ color: 0xffffff }),
          NX * NY
        );
        field.frustumCulled = false;
        g.add(field);

        sPos = new Float32Array(NS * 3);
        sLife = new Float32Array(NS);
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
        specks = new THREE.Points(geo, new THREE.PointsMaterial({
          color: C.paper, size: 0.3, map: glowTex(), transparent: true,
          blending: THREE.AdditiveBlending, depthWrite: false
        }));
        specks.frustumCulled = false;
        g.add(specks);

        fa1 = PW.arrow(C.amber); fa2 = PW.arrow(C.amber);
        g.add(fa1); g.add(fa2);

        // Field lines: all of them in one LineSegments, plus one instanced arrowhead per line.
        lPos = new Float32Array(MAXLINES * MAXSTEP * 2 * 3);
        var lgeo = new THREE.BufferGeometry();
        lgeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
        lgeo.setDrawRange(0, 0);
        lineObj = new THREE.LineSegments(lgeo, new THREE.LineBasicMaterial({ color: C.paper, transparent: true, opacity: 0.6 }));
        lineObj.frustumCulled = false;
        g.add(lineObj);
        heads = new THREE.InstancedMesh(
          new THREE.ConeGeometry(0.07, 0.24, 6),
          new THREE.MeshBasicMaterial({ color: C.paper }),
          MAXLINES
        );
        heads.frustumCulled = false;
        heads.count = 0;
        g.add(heads);

        // Equipotential contours, coloured by the sign of V.
        ePos = new Float32Array(MAXEV * 3);
        eCol = new Float32Array(MAXEV * 3);
        var egeo = new THREE.BufferGeometry();
        egeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
        egeo.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
        egeo.setDrawRange(0, 0);
        equiObj = new THREE.LineSegments(egeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75 }));
        equiObj.frustumCulled = false;
        g.add(equiObj);

        // Insulating stands under the charges.
        var stg = new THREE.CylinderGeometry(0.05, 0.08, CY, 8);
        var stm = PW.mat(C.slate, { rough: 0.85 });
        standL = new THREE.Mesh(stg, stm);
        standR = new THREE.Mesh(stg, stm);
        standL.position.set(-2, CY / 2, -0.2);
        standR.position.set(2, CY / 2, -0.2);
        g.add(standL); g.add(standR);

        // Floor ruler in front of the field plane: a tick every 0.5 m, a longer one every metre, numbers every 2 m.
        var floorRuler = rulerX(-5, 5, 0.03, 1.2, 0.5, 2, 0.16, C.steel), stands = [standL, standR, floorRuler];
        g.add(floorRuler);
        [-4, -2, 0, 2, 4].forEach(function (x) {
          var t = PW.label((x < 0 ? '−' + (-x) : String(x)) + (x === 4 ? ' m' : ''), { h: 0.24, color: DIM });
          t.position.set(x, 0.42, 1.2);
          g.add(t);
          stands.push(t);
        });
        this.voyageStands = stands;                          // voyage: stands and floor ruler need the ground

        // "r" dimension line between the charge centres.
        dimPos = new Float32Array(18);
        var dgeo = new THREE.BufferGeometry();
        dgeo.setAttribute('position', new THREE.BufferAttribute(dimPos, 3));
        dimLine = new THREE.LineSegments(dgeo, new THREE.LineBasicMaterial({ color: C.steel, transparent: true, opacity: 0.9 }));
        dimLine.frustumCulled = false;
        g.add(dimLine);
        dimLabel = PW.label('r = 4.0 m', { h: 0.28, color: DIM });
        dimLabel.position.set(0, 0.92, 0);
        g.add(dimLabel);

        // Marker where the two fields cancel.
        nullRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 24), new THREE.MeshBasicMaterial({ color: C.mint }));
        nullLabel = PW.label('E = 0', { h: 0.26, color: css(C.mint) });
        g.add(nullRing); g.add(nullLabel);
        this.anchors = { chargeL: left, chargeR: right, nullRing: nullRing };   // voyage: what travels on

        reset(DEF);
      },
      reset: reset,
      update: function (dt, p) {
        if (p.q2 !== lastQ || p.gap !== lastGap) layout(p.q2, p.gap);
        overlays(p);
        stepSpecks(dt, p.q2, p.gap);
      },
      readoutCore: 2,
      readout: function (p) {
        var F = forceOf(p.q2, p.gap);
        var U = p.q2 === 0 ? 0 : K * p.q2 / p.gap;
        fieldAt(0, CY, p.q2, p.gap);
        var Em = K * E.x, Vm = K * potAt(0, CY, p.q2, p.gap);
        return [
          ['Force', Math.abs(F).toFixed(1) + ' units'],
          ['Direction', F > 0 ? 'push apart' : F < 0 ? 'pull together' : 'none'],
          ['Pair energy U', U.toFixed(1) + ' unit·m'],
          ['Field at midpoint, force per unit charge', Math.abs(Em) < 0.05 ? 'zero' : Math.abs(Em).toFixed(1) + ' units, points ' + (Em > 0 ? 'right' : 'left')],
          ['Potential at midpoint, energy per unit charge', (Math.abs(Vm) < 0.05 ? 0 : Vm).toFixed(1) + ' unit·m']
        ];
      },
      data: function (p) {
        var q2 = numOr(p && p.q2, DEF.q2), gap = numOr(p && p.gap, DEF.gap), CL = 0.3;
        // The same stretches of the axis as the graph, cut 0.3 m either side of each charge.
        var cuts = q2 !== 0 ?
          [-6, -gap / 2 - CL, -gap / 2 + CL, gap / 2 - CL, gap / 2 + CL, 6] :
          [-6, -gap / 2 - CL, -gap / 2 + CL, 6];
        return {
          title: 'Potential and field along the axis, per unit charge',
          cols: ['x along the axis (m)', 'V (unit·m)', 'E_x (units)'],
          rows: table(9, NPT * cuts.length / 2, function (i, r) {
            var j = i % NPT, part = (i - j) / NPT;
            if (j === 0) stretch(cuts[2 * part], cuts[2 * part + 1], q2, gap);
            r[0] = rd(PXS[j]); r[1] = rd(PV[j]); r[2] = rd(PE[j]);
          })
        };
      },
      panel: {
        title: 'Potential and field along the axis',
        draw: function (ctx, w, h, p) {
          var q2 = numOr(p.q2, DEF.q2), gap = numOr(p.gap, DEF.gap);
          var YM = 200, CL = 0.3;       // vertical range (scene units), clip distance from a charge (m)
          var ax = PW.axes(ctx, w, h, {
            xmin: -6, xmax: 6, ymin: -YM, ymax: YM,
            xLabel: 'x along the axis (m)', yLabel: 'V and Eₓ (scene units)', xTicks: 4, yTicks: 4
          });
          var cV = css(C.mint), cE = css(C.amber);
          vmark(ctx, ax, -gap / 2, -YM, YM, css(C.coral), true);
          if (q2 !== 0) vmark(ctx, ax, gap / 2, -YM, YM, css(q2 > 0 ? C.coral : C.sky), true);
          // Left of charge 1, between the charges, right of charge 2. A zero charge leaves no gap.
          var cuts = q2 !== 0 ?
            [-6, -gap / 2 - CL, -gap / 2 + CL, gap / 2 - CL, gap / 2 + CL, 6] :
            [-6, -gap / 2 - CL, -gap / 2 + CL, 6];
          for (var s = 0; s + 1 < cuts.length; s += 2) {
            stretch(cuts[s], cuts[s + 1], q2, gap);
            PW.plotLine(ctx, ax, PXS, PV, cV, 2);
            PW.plotLine(ctx, ax, PXS, PE, cE, 1.5);
          }
          pdot(ctx, ax, -gap / 2, 0, css(C.coral), 4);
          pdot(ctx, ax, gap / 2, 0, css(q2 > 0 ? C.coral : q2 < 0 ? C.sky : C.steel), 4);
          var lx = ax.X(-6) + 8, ly = ax.Y(YM) + 10;
          ptext(ctx, 'V', lx, ly, cV);
          ptext(ctx, 'Eₓ', lx + 16, ly, cE);
        }
      },
      deep: {
        hood: {
          model: String.raw`Two point charges held still in a plane: \(q_1 = +1\) at \(x = -\)gap/2 and \(q_2\), the slider, at \(+\)gap/2. Field \(\mathbf E = \sum_i q_i\,\mathbf r_i/(r_i^2 + \epsilon^2)^{3/2}\) and potential \(V = \sum_i q_i/\sqrt{r_i^2 + \epsilon^2}\), with \(k = 1\) and a softening \(\epsilon = 0.01\) m that matters only inside the drawn spheres. Readouts multiply by 100: \(F = 100\,q_2/r^2\) and \(U = 100\,q_2/r\).`,
          method: String.raw`Nothing here moves by Newton's law; the scene is a static field map. Field lines: midpoint (second-order) steps of fixed length 0.07 m along \(\pm\mathbf E\), at most 240 steps, 16 lines per unit of charge and 48 in all, started evenly around a sphere. Equipotentials: marching squares on a 0.1 m grid at \(V = 0, \pm0.2, \pm0.35, \pm0.55, \pm0.9, \pm1.6\). The 60 specks are carried along \(\mathbf E\) at a speed \(4|\mathbf E|\) clamped to 0.5–3 m/s and reborn after 3 to 8 s; they use Math.random.`,
          observables: String.raw`Force and pair energy are the closed forms above. Field and potential "at midpoint" are evaluated halfway between the charges and are per unit of test charge. The graph plots \(100\,V\) and \(100\,E_x\) along the line through the charges, 48 points per stretch, cut 0.3 m either side of each charge. The "E = 0" ring is placed by the closed formula for the null point, not searched for.`,
          units: String.raw`Relative units: charges are multiples of one unit, lengths are metres, and two unit charges 1 m apart feel 100 force units. If the unit charge is 1 µC, one force unit is 89.9 µN and one unit·m of energy is 89.9 µJ.`,
          limits: String.raw`The arrows on the grid show direction faithfully, but their length and colour follow \(|\mathbf E|^{0.4}\), squeezed into a narrow range. The specks have no inertia: a real charged speck would overshoot a curved line. The picture is a flat cut through a three-dimensional field, so the spacing of the drawn lines is not an exact measure of field strength. The charges cannot move, polarise or leak.`,
          open: String.raw`Coulomb's inverse-square law is among the best tested in physics: a 1971 experiment bounds any departure of the exponent from 2 at a few parts in \(10^{16}\), which also limits the mass of the photon (Williams, Faller and Hill). Below about \(4\times10^{-13}\) m, the Compton scale of the electron, the vacuum screens a charge less and the force rises slightly faster than \(1/r^2\). Why charge comes only in whole units is not explained.`,
          primary: [
            String.raw`Charles-Augustin Coulomb, Premier mémoire sur l'électricité et le magnétisme, Histoire de l'Académie Royale des Sciences 1785, 569–577 (printed 1788)`,
            String.raw`Michael Faraday, Experimental Researches in Electricity (London, 1839–1855): lines of force`,
            String.raw`E. R. Williams, J. E. Faller and H. A. Hill, New experimental test of Coulomb's law: a laboratory upper limit on the photon rest mass, Physical Review Letters 26, 721 (1971)`
          ]
        },
        eqs: [
          { tex: String.raw`\mathbf{F}_{12} = \frac{1}{4\pi\varepsilon_0}\,\frac{q_1 q_2}{r^2}\,\hat{\mathbf r}`,
            note: 'Coulomb\'s law: the force between two point charges acts along the line joining them and falls as the square of the distance.' },
          { tex: String.raw`\mathbf{E}(\mathbf r) = \frac{1}{4\pi\varepsilon_0}\sum_i q_i\,\frac{\mathbf r-\mathbf r_i}{|\mathbf r-\mathbf r_i|^{3}}`,
            note: 'Superposition: the field of many charges is the vector sum of the fields of each one.' },
          { tex: String.raw`\mathbf E = -\nabla V,\qquad V(\mathbf r)=\frac{1}{4\pi\varepsilon_0}\sum_i\frac{q_i}{|\mathbf r-\mathbf r_i|}`,
            note: 'The field points downhill in potential, so field lines cross equipotentials at right angles.' },
          { tex: String.raw`\oint_S \mathbf E\cdot d\mathbf A = \frac{Q_{\text{enc}}}{\varepsilon_0}`,
            note: 'Gauss\'s law: the total flux of E out of any closed surface counts the charge inside it.' },
          { tex: String.raw`\mathbf E_{\text{dip}}(\mathbf r) = \frac{1}{4\pi\varepsilon_0}\,\frac{3(\mathbf p\cdot\hat{\mathbf r})\,\hat{\mathbf r}-\mathbf p}{r^{3}},\qquad \mathbf p = q\,\mathbf d`,
            note: 'Far from a +q, −q pair the two fields nearly cancel, and what is left falls as 1/r³.' },
          { tex: String.raw`U = \frac{1}{4\pi\varepsilon_0}\,\frac{q_1 q_2}{r}`,
            note: 'The energy of the pair is the work needed to bring the charges together from far away.' }
        ],
        derive: [
          String.raw`Define the field as force per unit charge on a small test charge: \( \mathbf E = \mathbf F/q \). Experiment shows that fields from separate charges simply add.`,
          String.raw`Start from Gauss's law: the flux of \( \mathbf E \) through any closed surface equals the enclosed charge over \( \varepsilon_0 \).`,
          String.raw`Put one point charge \( q \) at the centre of a sphere of radius \( r \). By symmetry \( \mathbf E \) is radial and has the same size all over the sphere, so the flux is \( E\cdot 4\pi r^2 = q/\varepsilon_0 \).`,
          String.raw`Solve for the field: \( E = \dfrac{q}{4\pi\varepsilon_0 r^2} \). The \( 1/r^2 \) is just the area of the sphere: the same flux spreads over a surface that grows as \( r^2 \).`,
          String.raw`A second charge feels \( F = q_2 E \), which is Coulomb's law \( F = k\,q_1 q_2/r^2 \) with \( k = 1/4\pi\varepsilon_0 \).`,
          String.raw`The potential is the work per unit charge to come in from infinity: \( V(r) = -\int_\infty^r E\,dr' = \dfrac{q}{4\pi\varepsilon_0 r} \). Differentiating gives back \( \mathbf E = -\nabla V \). Moving along an equipotential costs no work, so \( \mathbf E \) has no component along it.`,
          String.raw`Bringing \( q_2 \) into the potential of \( q_1 \) stores \( U = q_2 V_1(r) = k\,q_1 q_2/r \). Check: \( F = -dU/dr = k\,q_1 q_2/r^2 \).`,
          String.raw`For a dipole, expand \( V = kq\left(1/r_+ - 1/r_-\right) \) for \( r \gg d \): \( V \approx k\,p\cos\theta/r^2 \), so the field falls as \( 1/r^3 \). Scene units: unit charges 1 m apart feel 100 force units.`
        ],
        tryIt: [
          'Set the second charge to +1. Expected: no field line joins the two charges, and the "E = 0" ring sits exactly midway. In the graph Eₓ crosses zero there while V stays positive.',
          'With the second charge at −1, move the gap from 8 m to 4 m. Expected: the force grows four times (1.6 to 6.3 units) but the pair energy only doubles (−12.5 to −25.0 unit·m), because F goes as 1/r² and U as 1/r.',
          'Switch on both field lines and equipotentials. Expected: the two families of curves cross at right angles everywhere, because E = −∇V.',
          'Set the charge to −2, the gap to 2 m and show equipotentials. Expected: the pale V = 0 contour is a circle around the weaker +1 charge, and every line that leaves +1 ends on −2.'
        ],
        facts: [
          'Coulomb\'s constant is k = 1/(4πε₀) ≈ 8.99 × 10⁹ N·m²/C².',
          'The elementary charge is e = 1.602 176 634 × 10⁻¹⁹ C, exact since the 2019 redefinition of the SI.',
          'In a hydrogen atom the electric pull between proton and electron is about 10³⁹ times stronger than their gravitational pull.',
          'This scene uses relative units: two unit charges 1 m apart feel a force of 100 units.'
        ],
        refs: [
          'Griffiths, Introduction to Electrodynamics',
          'Purcell and Morin, Electricity and Magnetism',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, Volume II'
        ]
      }
    });
  })();

  // ───────────────────────── 10. Light ─────────────────────────
  (function () {
    var DEF = { angle: 45, n: 1.5, inside: false, pol: 'unpolarised', colors: false };
    var CL = 3;             // scene speed of light in air, m/s
    var LAIR = 4;           // drawn ray length in air, m
    var TOP = 3.5, GH = 3, GHW = 4;   // glass top y, glass height, glass half width
    var NP = 10, GAP_T = 0.8;         // pulses, seconds between pulses; NP·GAP_T >= longest trip
    var O = new V3(0, TOP, 0);
    var bIn, bR, bT, pulsesA = [], pulsesB = [];
    var clock = 0;
    var S = new V3(), ER = new V3(), ET = new V3(), tmp = new V3();
    var G = {};
    var DEG = 180 / Math.PI;

    // Colours: wavelength in µm and a display colour. Cauchy dispersion around the sodium D line:
    // n(λ) = n + B·(1/λ² − 1/λ_D²), so the slider value is the index for yellow light.
    // B = BDISP·(n − 1) µm²; for n = 1.5 that is 0.04 µm², about ten times crown glass, so the fan shows.
    var LAMS = [0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70];
    var HUES = [0x9b6bff, 0x5b7cff, 0x38d6e8, 0x5fe07a, 0xffe14a, 0xff9a3c, 0xff4d4d];
    var NC = LAMS.length, LAMD = 0.589, BDISP = 0.08;
    var F0 = {}, FK = [], F2 = {}, cBeams = [];
    for (var kc = 0; kc < NC; kc++) FK.push({});

    var laser, guideB, guideC, labB, labC, labAir, labGlass, lastN = null, lastIn = null;
    var protLabs = [];
    var NPL = 181, PA = new Float32Array(NPL), PRS = new Float32Array(NPL), PRP = new Float32Array(NPL), PRM = new Float32Array(NPL);

    function nOf(n, lam) { return n + BDISP * (n - 1) * (1 / (lam * lam) - 1 / (LAMD * LAMD)); }

    // Exact Fresnel reflectances for light going from index n1 to n2 at angle th (rad) from the normal.
    // Writes { tir, th2, Rs, Rp } into out. Rs: E across the plane of incidence. Rp: E in that plane.
    function fres(n1, n2, th, out) {
      if (n1 === n2) { out.tir = false; out.th2 = th; out.Rs = 0; out.Rp = 0; return out; }
      var s2 = n1 * Math.sin(th) / n2;
      if (s2 >= 1) { out.tir = true; out.th2 = Math.PI / 2; out.Rs = 1; out.Rp = 1; return out; }
      var th2 = Math.asin(s2), ci = Math.cos(th), ct = Math.cos(th2);
      var rs = (n1 * ci - n2 * ct) / (n1 * ci + n2 * ct);
      var rp = (n2 * ci - n1 * ct) / (n2 * ci + n1 * ct);
      out.tir = false; out.th2 = th2; out.Rs = rs * rs; out.Rp = rp * rp;
      return out;
    }

    function polOf(p) { return p.pol === 's' || p.pol === 'p' ? p.pol : 'unpolarised'; }
    function pick(F, pol) { return pol === 's' ? F.Rs : pol === 'p' ? F.Rp : 0.5 * (F.Rs + F.Rp); }

    function glassLen(a) {
      return Math.min(GH / Math.max(Math.cos(a), 1e-3), GHW / Math.max(Math.sin(a), 1e-3));
    }

    function solve(p) {
      var th = numOr(p.angle, DEF.angle) * Math.PI / 180, n = numOr(p.n, DEF.n), inside = flag(p.inside, DEF.inside);
      var pol = polOf(p);
      var n1 = inside ? n : 1, n2 = inside ? 1 : n;
      fres(n1, n2, th, F0);
      var tir = F0.tir, th2 = F0.th2;
      var ci = Math.cos(th), ct = Math.cos(th2);
      var R = pick(F0, pol);
      G.colors = flag(p.colors, DEF.colors);
      if (G.colors) {
        // The white reflected ray carries the mean over the seven colours.
        var sum = 0;
        for (var k = 0; k < NC; k++) {
          var nk = nOf(n, LAMS[k]);
          fres(inside ? nk : 1, inside ? 1 : nk, th, FK[k]);
          sum += pick(FK[k], pol);
        }
        R = sum / NC;
      }
      var sy = inside ? 1 : -1;       // y direction of travel of the incoming ray
      G.tir = tir; G.th2 = th2; G.R = R; G.pol = pol; G.inside = inside; G.sy = sy; G.n = n;
      G.thB = Math.atan(n2 / n1);                       // Brewster: tan θ_B = n2/n1
      G.thC = n1 > n2 ? Math.asin(n2 / n1) : -1;        // critical angle, only from the dense side
      G.inX = Math.sin(th); G.inY = sy * ci;
      G.rX = Math.sin(th); G.rY = -sy * ci;
      G.tX = Math.sin(th2); G.tY = sy * ct;
      G.lenIn = inside ? glassLen(th) : LAIR;
      G.lenR = G.lenIn;
      G.lenT = inside ? LAIR : glassLen(th2);
      G.vIn = inside ? CL / n : CL;
      G.vR = G.vIn;
      G.vT = inside ? CL : CL / n;
      // Reflected ray: brightness follows R and fades out smoothly as R → 0 (Brewster's angle, or n = 1).
      G.opR = Math.min(1, (0.12 + 0.88 * R) * Math.min(1, R / 0.004));
      G.showR = G.opR > 0.004;
      return G;
    }

    // Guides and labels that depend only on n and the side the light starts from.
    function markers() {
      if (G.n === lastN && G.inside === lastIn) return;
      lastN = G.n; lastIn = G.inside;
      var has = G.n > 1.0001;
      // Rotation about z by φ turns +Y into (−sin φ, cos φ): the side the ray comes from.
      var phiB = G.inside ? Math.PI - G.thB : G.thB;
      guideB.visible = labB.visible = has;
      guideB.rotation.z = phiB;
      labB.position.set(-Math.sin(phiB) * 2.5, TOP + Math.cos(phiB) * 2.5, 0);
      labB.setText('θB ' + (G.thB * DEG).toFixed(1) + '°');
      var showC = has && G.inside;
      guideC.visible = labC.visible = showC;
      if (showC) {
        var phiC = Math.PI - G.thC;
        guideC.rotation.z = phiC;
        labC.position.set(-Math.sin(phiC) * 2.95, TOP + Math.cos(phiC) * 2.95, 0);
        labC.setText('θc ' + (G.thC * DEG).toFixed(1) + '°');
      }
      labGlass.setText('glass, n = ' + G.n.toFixed(2));
    }

    function apply(p) {
      solve(p);
      S.set(-G.inX * G.lenIn, TOP - G.inY * G.lenIn, 0);
      ER.set(G.rX * G.lenR, TOP + G.rY * G.lenR, 0);
      ET.set(G.tX * G.lenT, TOP + G.tY * G.lenT, 0);
      bIn.setSeg(S, O);
      bR.setSeg(O, ER);
      bR.material.opacity = G.opR;
      bR.visible = G.showR;
      var k;
      if (G.colors) {
        bT.visible = false;
        for (k = 0; k < NC; k++) {
          var F = FK[k], cb = cBeams[k];
          if (F.tir) { cb.visible = false; continue; }
          var len = G.inside ? LAIR : glassLen(F.th2);
          tmp.set(Math.sin(F.th2) * len, TOP + G.sy * Math.cos(F.th2) * len, 0);
          cb.setSeg(O, tmp);
          cb.material.opacity = 0.25 + 0.75 * (1 - pick(F, G.pol));
        }
      } else {
        bT.setSeg(O, ET);
        bT.material.opacity = 0.15 + 0.85 * (1 - G.R);
        bT.visible = !G.tir;
        for (k = 0; k < NC; k++) cBeams[k].visible = false;
      }

      // Lamp at the start of the incoming ray, aimed along it.
      tmp.set(G.inX, G.inY, 0);
      laser.quaternion.setFromUnitVectors(UP, tmp);
      laser.position.set(S.x - G.inX * 0.2, S.y - G.inY * 0.2, 0);
      markers();

      var cycle = NP * GAP_T, tIn = G.lenIn / G.vIn;
      for (k = 0; k < NP; k++) {
        var age = ((clock - k * GAP_T) % cycle + cycle) % cycle;
        var a = pulsesA[k], b = pulsesB[k];
        if (age < tIn) {
          var d = age * G.vIn;
          a.visible = true; b.visible = false;
          a.position.set(S.x + G.inX * d, S.y + G.inY * d, 0);
          a.scale.setScalar(1);
        } else {
          var tau = age - tIn, dr = tau * G.vR, dt2 = tau * G.vT;
          a.visible = dr < G.lenR && G.showR;
          a.position.set(G.rX * dr, TOP + G.rY * dr, 0);
          a.scale.setScalar(Math.max(0.35, Math.sqrt(G.R)));
          b.visible = !G.tir && dt2 < G.lenT;
          b.position.set(G.tX * dt2, TOP + G.tY * dt2, 0);
          b.scale.setScalar(Math.max(0.35, Math.sqrt(1 - G.R)));
        }
      }
    }

    function pct(R) { return (R < 0.0995 ? (R * 100).toFixed(1) : String(Math.round(R * 100))) + '%'; }

    // The challenge: why the ray last solved does not count, or '' when it does.
    function scoreOut() {
      return !G.inside ? 'The light must start inside the glass: this run does not count.'
        : G.colors ? 'Switch off "Split into colours": this run does not count.'
          : G.n < 1.4999 ? 'The index is below 1.5: this run does not count.'
            : G.tir ? 'All of the light is reflected here: none gets out.'
              : G.th2 * DEG <= 65 ? 'The Bent angle is 65° or less: this run does not count.' : '';
    }

    PW.addStation({
      n: 10,
      title: 'Light',
      tagline: 'Light bends in glass',
      hook: 'Can a beam of light get trapped inside a block of glass?',
      // G holds the last solved ray: inside the glass or not, all reflected or not, and the critical angle (rad).
      quest: [
        { ask: 'Start inside the glass and trap the beam: let no light out.',
          done: function () { return !!(G.inside && G.tir); },
          win: 'Hitting the surface at a slant from inside, the light cannot get out. All of it bounces back.' },
        { ask: 'Now find the smallest angle that still traps the light.',
          done: function (p) {
            return !!(G.inside && G.tir) && numOr(p && p.angle, 90) - G.thC * DEG < 1.6;
          },
          win: 'Window glass traps light beyond about 42 degrees. Fibre-optic cables keep light inside the same way.' }
      ],
      bet: {
        options: ['No, glass is see-through', 'Only in dark glass', 'Yes, hitting at a slant'],
        right: 2,
        miss: 'Many think clear glass always lets light out. From inside, light hitting the surface at a slant cannot escape; all of it bounces back.',
        after: 1
      },
      notYet: 'The ray bends because light is slower in glass. But what is light, that it can slow down at all?',
      notYetAt: 19,
      tasks: [
        // No prediction here: Snell's law ties sines together, so no change by a round factor gives a number to work
        // out in the head, and the readout prints the critical and Brewster angles for whatever index is set.
        // Challenge: least reflection for a ray that leaves the glass steeply bent. G is the ray last solved; the
        // number is G.R in per cent, to four decimals. No delay of the island's own: the engine counts a score once
        // it has stood still for half a second, and only after the learner's own change of a control.
        // Swept with this island's own solve(): index 1.50 to 2.40 in steps of 0.05, angle 0° to 85° in steps of 1°,
        // the three polarisations, light starting inside, colours off (19 × 86 × 3 = 4,902 set-ups, 186 of them with a
        // Bent angle above 65°), each read through score.value. Best: 0.0013 % (0.001306) at n = 2.25,
        // 24°, p (bent 66.2°). Unpolarised never gets under 13.4 %, s never under 25.5 %; p gets under 0.5 % at nine
        // set-ups, all from n = 1.95 up, one angle for each index (none at n = 2.05).
        // The value is rounded to 0.0001 % so that the best run ties `best` on every machine (a last-bit difference
        // in sin or asin would otherwise read "You beat our best").
        { text: 'Start inside the glass, index 1.5 or more, colours not split. Get the Bent angle above 65° with under 0.5 % reflected.',
          hint: 'One polarisation has an angle at which nothing is reflected: the Brewster angle on the readout. Then choose a glass that bends the ray enough there.',
          at: { inside: true, pol: 'p', n: 2.25, angle: 24, colors: false },
          score: { unit: '%', better: 'low', best: 0.0013, goal: 0.5,
                   value: function () { return scoreOut() ? null : Math.round(G.R * 1e6) / 1e4; },
                   none: function () { return scoreOut(); } } }
      ],
      // Anchor: light starting inside, n = 1.50. Readout: 79.8° bent at 41°, "all reflected" at 42°; 5.5 % reflected
      // at 30° (unpolarised); critical angle 41.8°.
      why: {
        q: 'From inside glass of index 1.50, a ray at 41° leaves bent to 79.8°. At 42° none of it gets out. Why not?',
        options: [
          'The ray leaving already lies almost flat; it cannot bend further',
          'A glass surface always sends some of the light back inside',
          'Slanted light travels further in the glass and is soaked up'
        ],
        answer: 0,
        because: [
          'Yes. Leaving glass, the ray bends away from the dashed line: 79.8° at 41°. At 41.8° it would lie flat along the surface. Beyond that no exit angle is left.',
          'Only part of it: at 30° just 5.5% comes back and the rest leaves. Something else must shut the way out completely.',
          'Nothing is soaked up: "Reflected" reads 100%, so all the light is still there. It has turned back, not faded.'
        ]
      },
      level: 'First-year university',
      law: 'n₁·sin θ₁ = n₂·sin θ₂',
      text: 'A ray of light hits glass. Light moves slower in glass, so the ray bends toward the dashed line. Start inside the glass and raise the angle: past the critical angle all of it bounces back. Pick p polarisation and find the angle where the reflection vanishes.',
      explore: { text: 'A ray of light hits glass. Light moves slower in glass, so the ray bends toward the dashed line. Start inside the glass and raise the angle: past a certain slant none of it gets out, and all of it bounces back.' },
      controls: [
        { key: 'angle', label: 'Angle from the dashed line', lvl: 1, min: 0, max: 85, hardMax: 89, step: 1, value: DEF.angle, unit: '°' },
        { key: 'n', label: 'Glass index n', plain: 'How much the glass slows light', lvl: 2, min: 1, max: 2.4, hardMax: 4, step: 0.05, value: DEF.n, unit: '' },
        { key: 'inside', label: 'Start inside the glass', lvl: 1, type: 'toggle', value: DEF.inside },
        { key: 'pol', label: 'Polarisation', plain: 'Which way the light wave shakes', lvl: 2, type: 'select', value: DEF.pol, options: [
          { value: 'unpolarised', label: 'Unpolarised' },
          { value: 's', label: 's: field across the plane' },
          { value: 'p', label: 'p: field in the plane' }
        ] },
        { key: 'colors', label: 'Split into colours', lvl: 2, type: 'toggle', value: DEF.colors }
      ],
      // Hands on the scene: the lamp, carried round the point where the ray meets the surface. Same place as apply() puts it.
      handles: [
        { key: 'angle', at: function (deg, p) {
          var th = deg * Math.PI / 180, inside = flag(p.inside, DEF.inside), len = (inside ? glassLen(th) : LAIR) + 0.2;
          return [-Math.sin(th) * len, TOP - (inside ? 1 : -1) * Math.cos(th) * len, 0];
        } }
      ],
      build: function (g) {
        var gm = PW.mat(C.sky, { opacity: 0.22, rough: 0.2 });
        gm.depthWrite = false;
        var glass = new THREE.Mesh(new THREE.BoxGeometry(GHW * 2, GH, 2), gm);
        glass.position.set(0, TOP - GH / 2, 0);
        glass.renderOrder = 1;
        g.add(glass);

        var ng = new THREE.BufferGeometry().setFromPoints([new V3(0, TOP - GH, 0), new V3(0, 7.3, 0)]);
        var normal = new THREE.Line(ng, new THREE.LineDashedMaterial({ color: C.steel, dashSize: 0.18, gapSize: 0.14 }));
        normal.computeLineDistances();
        normal.renderOrder = 2;
        g.add(normal);

        bIn = beam(C.paper, 0.045);
        bR = beam(C.paper, 0.04);
        bT = beam(C.mint, 0.045);
        bIn.renderOrder = bR.renderOrder = bT.renderOrder = 2;
        g.add(bIn); g.add(bR); g.add(bT);
        for (var c = 0; c < NC; c++) {
          var cb = beam(HUES[c], 0.024);
          cb.renderOrder = 2;
          cb.visible = false;
          cBeams.push(cb);
          g.add(cb);
        }

        var pg = new THREE.SphereGeometry(0.11, 12, 8);
        var ma = new THREE.MeshBasicMaterial({ color: C.white });
        var mb = new THREE.MeshBasicMaterial({ color: C.mint });
        for (var k = 0; k < NP; k++) {
          var a = new THREE.Mesh(pg, ma), b = new THREE.Mesh(pg, mb);
          pulsesA.push(a); pulsesB.push(b);
          g.add(a); g.add(b);
        }

        labAir = PW.label('air, n = 1.00', { h: 0.28 });
        labAir.position.set(4.7, TOP + 0.6, 0);
        labGlass = PW.label('glass, n = 1.50', { h: 0.28 });
        labGlass.position.set(4.7, TOP - 2.6, 0);
        g.add(labAir); g.add(labGlass);
        var ln = PW.label('normal', { h: 0.24, color: DIM });
        ln.position.set(0.62, 7.1, 0);
        g.add(ln);

        // Lamp that fires the ray.
        laser = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.4, 12), PW.mat(C.slate, { rough: 0.5, metal: 0.4 }));
        laser.renderOrder = 2;
        g.add(laser);

        // Protractor round the point where the ray lands: a tick every 10°, longer every 30°,
        // plus a line marking the glass surface.
        var pa = [-GHW, TOP, 0, GHW, TOP, 0];
        for (var d = 0; d < 360; d += 10) {
          var ar = d * Math.PI / 180, r1 = d % 30 === 0 ? 1.74 : 1.63;
          pa.push(Math.sin(ar) * 1.5, TOP + Math.cos(ar) * 1.5, 0, Math.sin(ar) * r1, TOP + Math.cos(ar) * r1, 0);
        }
        var prot = segs(pa, C.steel, 0.7);
        prot.renderOrder = 2;
        g.add(prot);
        [30, 60].forEach(function (deg) {
          var ar2 = deg * Math.PI / 180;
          [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(function (q) {
            var t = PW.label(deg + '°', { h: 0.2, color: DIM });
            t.position.set(q[0] * Math.sin(ar2) * 2.0, TOP + q[1] * Math.cos(ar2) * 2.0, 0);
            protLabs.push(t);
            g.add(t);
          });
        });

        // Dashed guides at Brewster's angle and at the critical angle, on the side the ray comes from.
        function guide(hex, len) {
          var gg = new THREE.BufferGeometry().setFromPoints([new V3(0, 0, 0), new V3(0, len, 0)]);
          var ln2 = new THREE.Line(gg, new THREE.LineDashedMaterial({ color: hex, dashSize: 0.12, gapSize: 0.1 }));
          ln2.computeLineDistances();
          ln2.position.copy(O);
          ln2.renderOrder = 2;
          g.add(ln2);
          return ln2;
        }
        guideB = guide(C.amber, 2.2);
        guideC = guide(C.coral, 2.7);
        labB = PW.label('θB', { h: 0.24, color: css(C.amber) });
        labC = PW.label('θc', { h: 0.24, color: css(C.coral) });
        g.add(labB); g.add(labC);

        // Voyage: what travels on. A light pulse joins in when one is on its way in.
        this.anchors = function () {
          var a = { glass: glass, lamp: laser };
          for (var k = 0; k < NP; k++) if (pulsesA[k].visible) { a.pulse = pulsesA[k]; break; }
          return a;
        };

        clock = 0;
        lastN = null;
        apply(DEF);
      },
      reset: function (p) { clock = 0; apply(p); },
      update: function (dt, p) { clock += dt; apply(p); },
      readoutCore: 2,
      readout: function (p) {
        solve(p);
        var bent;
        if (G.colors) {
          var red = FK[NC - 1], vio = FK[0];
          bent = (red.tir ? 'red reflected' : 'red ' + (red.th2 * DEG).toFixed(1) + '°') + ', ' +
                 (vio.tir ? 'violet reflected' : 'violet ' + (vio.th2 * DEG).toFixed(1) + '°');
        } else {
          bent = G.tir ? 'all reflected' : (G.th2 * DEG).toFixed(1) + '°';
        }
        var polName = G.pol === 's' ? 's' : G.pol === 'p' ? 'p' : 'unpolarised';
        return [
          ['Bent angle', bent],
          ['Reflected', pct(G.R) + ' (' + polName + ')'],
          ['Light speed in glass', Math.round(100 / G.n) + '% of c'],
          ['Critical angle', G.n > 1.0001 ? (Math.asin(1 / G.n) * DEG).toFixed(1) + '° (from inside)' : 'none'],
          ['Brewster angle', G.n > 1.0001 ? (G.thB * DEG).toFixed(1) + '°' : 'none']
        ];
      },
      data: function (p) {
        solve(p || DEF);
        var n1 = G.inside ? G.n : 1, n2 = G.inside ? 1 : G.n;
        return {
          title: 'Reflectance against angle, n = ' + G.n.toFixed(2) + ', light starting ' + (G.inside ? 'in the glass' : 'in air'),
          cols: ['angle of incidence (°)', 'R_s', 'R_p', 'unpolarised mean'],
          rows: table(10, NPL, function (i, r) {
            fres(n1, n2, i * 0.5 * Math.PI / 180, F2);
            r[0] = i * 0.5; r[1] = rd(F2.Rs); r[2] = rd(F2.Rp); r[3] = rd(0.5 * (F2.Rs + F2.Rp));
          })
        };
      },
      panel: {
        title: 'Reflectance against angle',
        draw: function (ctx, w, h, p) {
          solve(p);
          var n1 = G.inside ? G.n : 1, n2 = G.inside ? 1 : G.n;
          for (var i = 0; i < NPL; i++) {
            var a = i * 0.5;
            fres(n1, n2, a * Math.PI / 180, F2);
            PA[i] = a; PRS[i] = F2.Rs; PRP[i] = F2.Rp; PRM[i] = 0.5 * (F2.Rs + F2.Rp);
          }
          var ax = PW.axes(ctx, w, h, {
            xmin: 0, xmax: 90, ymin: 0, ymax: 1,
            xLabel: 'angle of incidence (°)', yLabel: 'fraction reflected', xTicks: 3, yTicks: 4
          });
          var cS = css(C.sky), cP = css(C.amber), cM = css(C.paper);
          var has = G.n > 1.0001;
          if (has) {
            vmark(ctx, ax, G.thB * DEG, 0, 1, cP, true);
            ptext(ctx, 'θB', ax.X(G.thB * DEG) + 3, ax.Y(1) + 20, cP);
            if (G.thC > 0) {
              vmark(ctx, ax, G.thC * DEG, 0, 1, css(C.coral), true);
              ptext(ctx, 'θc', ax.X(G.thC * DEG) + 3, ax.Y(1) + 32, css(C.coral));
            }
          }
          PW.plotLine(ctx, ax, PA, PRM, cM, G.pol === 'unpolarised' ? 2.5 : 1);
          PW.plotLine(ctx, ax, PA, PRS, cS, G.pol === 's' ? 2.5 : 1.2);
          PW.plotLine(ctx, ax, PA, PRP, cP, G.pol === 'p' ? 2.5 : 1.2);
          var ang = numOr(p.angle, DEF.angle);
          vmark(ctx, ax, ang, 0, 1, INK, false);
          pdot(ctx, ax, ang, G.R, INK, 4);
          var lx = ax.X(0) + 8, ly = ax.Y(1) + 9;
          ptext(ctx, 'Rs', lx, ly, cS);
          ptext(ctx, 'Rp', lx + 20, ly, cP);
          ptext(ctx, 'mean', lx + 40, ly, cM);
        }
      },
      deep: {
        hood: {
          model: String.raw`One flat boundary between air (\(n = 1\)) and clear glass (\(n\) from the slider). Direction from Snell's law, \(n_1\sin\theta_1 = n_2\sin\theta_2\). Reflected power from the exact Fresnel formulas \(R_s\) and \(R_p\); unpolarised light is their mean; \(R = 1\) when \(n_1\sin\theta_1/n_2 \ge 1\). Colours: \(n(\lambda) = n + 0.08\,(n - 1)\,(1/\lambda^2 - 1/0.589^2)\) with \(\lambda\) in micrometres, for seven wavelengths from 0.40 to 0.70.`,
          method: String.raw`No time stepping in the physics: every frame the formulas are solved again for the present sliders. Only the light pulses move, one every 0.8 s, at 3 m/s in air and \(3/n\) m/s in glass, along the rays already found. No random numbers.`,
          observables: String.raw`"Bent angle" is \(\theta_2\); with colours on it is given for red (0.70 µm) and violet (0.40 µm). "Reflected" is \(R\) for the chosen polarisation, or its mean over the seven colours. The critical angle is \(\arcsin(1/n)\) and Brewster's angle is \(\arctan(n_2/n_1)\) for the side the light starts on. The graph evaluates \(R_s\), \(R_p\) and their mean every 0.5°.`,
          units: String.raw`Angles and indices are real. Light is slowed to 3 m/s, \(10^8\) times below the true 299,792,458 m/s, so the pulses can be followed. The colour spread is about ten times that of crown glass. The glass block is 8 m wide and 3 m deep.`,
          limits: String.raw`The transmitted ray stops at the edge of the block: no second surface, no multiple reflections, no absorption. A ray has no width, so the evanescent wave and the small sideways shift on total reflection are not drawn. Brightness is a display curve, opacity \(0.15 + 0.85\,(1 - R)\) for the transmitted ray, not a measured intensity. Indices below 1 and absorbing media such as metals are outside the model.`,
          open: String.raw`For ordinary clear materials this is settled. The frontier is engineered materials and surfaces. Structures with a negative index bend light to the "wrong" side of the normal (Shelby, Smith and Schultz, 2001). Patterned surfaces thinner than a wavelength add a designed phase step, which calls for a generalised Snell's law (Yu et al., 2011).`,
          primary: [
            String.raw`René Descartes, La Dioptrique (Leiden, 1637): the sine law of refraction in print`,
            String.raw`David Brewster, On the laws which regulate the polarisation of light by reflexion from transparent bodies, Philosophical Transactions of the Royal Society 105, 125–159 (1815)`,
            String.raw`Augustin Fresnel, Mémoire sur la loi des modifications que la réflexion imprime à la lumière polarisée (read to the Académie des Sciences, 1823)`,
            String.raw`N. Yu et al., Light propagation with phase discontinuities: generalized laws of reflection and refraction, Science 334, 333–337 (2011)`
          ]
        },
        eqs: [
          { tex: String.raw`n_1\sin\theta_1 = n_2\sin\theta_2,\qquad v = \frac{c}{n}`,
            note: 'Snell\'s law: the ray bends toward the normal when it enters the medium where light is slower.' },
          { tex: String.raw`\begin{aligned} r_s &= \frac{n_1\cos\theta_1 - n_2\cos\theta_2}{n_1\cos\theta_1 + n_2\cos\theta_2} \\[4pt] r_p &= \frac{n_2\cos\theta_1 - n_1\cos\theta_2}{n_2\cos\theta_1 + n_1\cos\theta_2} \end{aligned}`,
            note: 'The Fresnel coefficients give the reflected field amplitude for the electric field across (s) or in (p) the plane of incidence.' },
          { tex: String.raw`R_{s,p} = |r_{s,p}|^2,\qquad T = 1 - R`,
            note: 'The reflected fraction of the power is the amplitude squared, and what is not reflected goes through.' },
          { tex: String.raw`\tan\theta_B = \frac{n_2}{n_1}`,
            note: 'At Brewster\'s angle p-polarised light is not reflected at all.' },
          { tex: String.raw`\sin\theta_c = \frac{n_2}{n_1}\qquad (n_1 > n_2)`,
            note: 'Past the critical angle no ray can leave the denser medium, and all the light is reflected.' },
          { tex: String.raw`n(\lambda) \approx A + \frac{B}{\lambda^{2}}`,
            note: 'Cauchy\'s formula: glass slows blue light more than red, so colours bend by different amounts.' }
        ],
        derive: [
          String.raw`Fermat's principle: between two points light takes a path whose travel time is stationary. In a medium of index \( n \) it moves at \( v = c/n \).`,
          String.raw`Let the ray start at height \( a \) above the surface, end at depth \( b \) below it a horizontal distance \( \ell \) away, and cross the surface at \( x \). The travel time is \( t(x) = \dfrac{n_1\sqrt{a^2+x^2}}{c} + \dfrac{n_2\sqrt{b^2+(\ell-x)^2}}{c} \).`,
          String.raw`Set the derivative to zero: \( \dfrac{dt}{dx} = \dfrac{n_1}{c}\,\dfrac{x}{\sqrt{a^2+x^2}} - \dfrac{n_2}{c}\,\dfrac{\ell-x}{\sqrt{b^2+(\ell-x)^2}} = 0 \). The two fractions are \( \sin\theta_1 \) and \( \sin\theta_2 \), so \( n_1\sin\theta_1 = n_2\sin\theta_2 \). The second derivative is positive: this is the least time.`,
          String.raw`The wave picture agrees. The frequency is the same on both sides, so the wavelength in the medium is \( \lambda_0/n \). Crests must line up along the surface: \( \lambda_1/\sin\theta_1 = \lambda_2/\sin\theta_2 \), which is Snell's law again.`,
          String.raw`How much reflects comes from Maxwell's boundary conditions: the parts of \( \mathbf E \) and \( \mathbf H \) along the surface are continuous. For s polarisation these read \( 1 + r = t \) and \( n_1\cos\theta_1\,(1 - r) = n_2\cos\theta_2\,t \). Solving gives \( r_s \); the p case gives \( r_p \) the same way.`,
          String.raw`\( r_p = 0 \) when \( n_2\cos\theta_1 = n_1\cos\theta_2 \). With Snell's law this means \( \theta_1 + \theta_2 = 90^\circ \), so \( \tan\theta_B = n_2/n_1 \). The charges in the glass then swing along the direction the reflected ray would take, and a swinging charge sends no light along its own line of motion.`,
          String.raw`Going from dense to thin, \( \sin\theta_2 = (n_1/n_2)\sin\theta_1 \) would exceed 1 past \( \theta_c \). Then \( \cos\theta_2 \) is imaginary, \( |r| = 1 \), and the field beyond the surface is an evanescent wave that dies off as \( e^{-\kappa z} \) with \( \kappa = \tfrac{2\pi}{\lambda_0}\sqrt{n_1^2\sin^2\theta_1 - n_2^2} \) and carries no energy away.`,
          String.raw`Scene scale: light here crawls at 3 m/s in air so you can follow the pulses. The slider sets the index for yellow light, and the colour spread is drawn about ten times stronger than in crown glass.`
        ],
        tryIt: [
          'From the air side with n = 1.50, choose p polarisation and raise the angle to 56°. Then switch to s polarisation. Expected: with p the reflected ray fades out and "Reflected" reads 0.0%, because Brewster\'s angle is 56.3°. With s it stays bright (about 15%).',
          'Start inside the glass with n = 1.50 and raise the angle past 42°. Expected: the bent ray flattens along the surface and vanishes at the critical angle 41.8°; "Reflected" jumps to 100%.',
          'Set the angle to 0° with n = 1.50. Expected: 4.0% is reflected for every polarisation, since at normal incidence s and p cannot differ: R = ((n − 1)/(n + 1))².',
          'Start inside the glass, n = 1.50, split into colours, angle 40°. Expected: violet and blue are already totally reflected while the other colours still escape, because the index and so the critical angle depend on colour.'
        ],
        facts: [
          'The speed of light in vacuum is exactly 299 792 458 m/s.',
          'Typical indices for visible light: water 1.33, crown glass about 1.5, diamond 2.42.',
          'Glare off water or a road is mostly horizontally polarised, which is why polarising sunglasses cut it.',
          'Optical fibres guide light over many kilometres by total internal reflection.'
        ],
        refs: [
          'Hecht, Optics',
          'Born and Wolf, Principles of Optics',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, Volume I'
        ]
      }
    });
  })();

  // ───────────────────────── 11. Relativity ─────────────────────────
  (function () {
    var DEF = { v: 0.6, trip: 'shuttle' };
    var CS = 4;                       // scene speed of light, m/s
    var YB = 1.2, YT = 4.2;           // mirror heights; gap = 3 m
    var HGAP = YT - YB;
    var W0 = 1.4;                     // rest width of a clock, m
    var XL = -4.2, XA = -1.6, XB = 4.9;
    var clockR, pulseL, pulseR, trail, labL, labR, tagL, tagR, wLab;
    var xr, dirX, yL, dL, yR, dR, ticksL, ticksR, shownL, shownR;
    var tHome = 0, tauR = 0, done = false, lastOnce = null, lastBeta = null, tagState = -1, wBeta = null;
    var heardL = 0, heardR = 0;       // sound: ticks already clicked
    var v = new V3();

    // History for the panel: island time and the (fractional) tick counts of both clocks.
    var SMAX = 512, ST = new Float32Array(SMAX), SL = new Float32Array(SMAX), SR = new Float32Array(SMAX);
    var sn = 0, sAcc = 0, sDt = 0.1;
    var NG = 97, GB = new Float32Array(NG), GG = new Float32Array(NG);
    for (var ig = 0; ig < NG; ig++) { GB[ig] = ig * 0.01; GG[ig] = 1 / Math.sqrt(1 - GB[ig] * GB[ig]); }

    function betaOf(p) { return Math.min(0.95, Math.max(0, numOr(p.v, DEF.v))); }
    function isOnce(p) { return p.trip === 'once'; }

    // ── The old model's ghost (island 1) ──
    // Everyday motion: speeds simply add and every clock agrees. The pulse in the moving clock then keeps its full
    // speed c up and down and gains the clock's speed sideways, velocity (±βc, ±c), so the moving clock ticks in
    // step with the still one: the ghost pulse is at (xr, yL) and its count is ticksL. Its path has a corner at
    // each mirror hit of the still clock, at each turn of the track and at each change of speed; the corners are
    // kept with their times (a few numbers per event, toggle on or off) and the dashed line joins those of the
    // last GSPAN seconds, the span of the amber trail (400 points at 60 a second).
    var GNV = 32, GSPAN = 400 / 60;
    var GX = new Float32Array(GNV), GY = new Float32Array(GNV), GT = new Float32Array(GNV), gn = 0;
    var ghLine = null, ghDot, ghLab, ghPos, ghDist, ghOn = false, ghShown = -1, ghK = 0, ghD = 0;

    function gPush(x, y, t) {
      if (gn === GNV) { GX.copyWithin(0, 1); GY.copyWithin(0, 1); GT.copyWithin(0, 1); gn--; }
      GX[gn] = x; GY[gn] = y; GT[gn] = t; gn++;
    }
    // Called at the end of a step in which the still clock's pulse hit a mirror (hy) or the moving clock turned (hx).
    function ghostEvents(beta, hy, hx) {
      var sy = -1, sx = -1, ym = 0, xw = 0, x, y;
      if (hy) { ym = dL < 0 ? YT : YB; sy = Math.abs(yL - ym) / CS; }               // seconds since the mirror hit
      if (hx) { xw = dirX < 0 ? XB : XA; sx = Math.abs(xr - xw) / (beta * CS); }    // seconds since the turn
      if (hx && sx >= sy) {
        y = yL - dL * CS * sx;
        if (hy) y = 2 * ym - y;                                                      // the turn came before the mirror hit
        gPush(xw, y, tHome - sx);
      }
      if (hy) {
        x = xr - dirX * beta * CS * sy;
        if (hx && sy > sx) x = 2 * xw - x;                                           // the mirror hit came before the turn
        gPush(x, ym, tHome - sy);
      }
      if (hx && sx < sy) gPush(xw, yL - dL * CS * sx, tHome - sx);
    }
    function gPut(x, y) {
      var k = ghK * 3;
      if (ghK > 0) ghD += Math.sqrt((x - ghPos[k - 3]) * (x - ghPos[k - 3]) + (y - ghPos[k - 2]) * (y - ghPos[k - 2]));
      ghPos[k] = x; ghPos[k + 1] = y; ghPos[k + 2] = 0.03;
      ghDist[ghK] = ghD;
      ghK++;
    }
    function ghostDraw() {
      var t0 = tHome - GSPAN, i = 0, f, nx, ny, nt, geo = ghLine.geometry;
      ghK = 0; ghD = 0;
      while (i < gn && GT[i] <= t0) i++;
      if (i > 0) {                                  // the oldest piece is cut at exactly GSPAN seconds ago
        nx = i < gn ? GX[i] : xr; ny = i < gn ? GY[i] : yL; nt = i < gn ? GT[i] : tHome;
        f = (t0 - GT[i - 1]) / (nt - GT[i - 1]);
        gPut(GX[i - 1] + f * (nx - GX[i - 1]), GY[i - 1] + f * (ny - GY[i - 1]));
      }
      for (; i < gn; i++) gPut(GX[i], GY[i]);
      gPut(xr, yL);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.lineDistance.needsUpdate = true;
      geo.setDrawRange(0, ghK);
      ghDot.position.set(xr, yL, 0.03);
      ghLab.position.x = xr;
      if (ghShown !== ticksL) { ghShown = ticksL; ghLab.setText('everyday rule: ' + ticksL + ' ticks'); }
    }

    function gamma(p) {
      var b = betaOf(p);
      return 1 / Math.sqrt(1 - b * b);
    }

    function makeClock(hex) {
      var grp = new THREE.Group();
      var mg = new THREE.BoxGeometry(W0, 0.08, 0.8);
      var mm = PW.mat(hex, { emissive: 0.25, rough: 0.2, metal: 0.6 });
      var a = new THREE.Mesh(mg, mm), b = new THREE.Mesh(mg, mm);
      a.position.y = YB - 0.04; b.position.y = YT + 0.04;
      grp.add(a); grp.add(b);
      var pm = PW.mat(C.steel, { rough: 0.7 });
      var pgeo = new THREE.BoxGeometry(0.06, YT - YB, 0.06);
      [-0.65, 0.65].forEach(function (x) {
        var s = new THREE.Mesh(pgeo, pm);
        s.position.set(x, (YB + YT) / 2, -0.35);
        grp.add(s);
      });
      return grp;
    }

    function pushSample() {
      if (sn === SMAX) {
        // Full: keep every other sample and record half as often from now on.
        for (var i = 0; i < SMAX / 2; i++) { ST[i] = ST[2 * i]; SL[i] = SL[2 * i]; SR[i] = SR[2 * i]; }
        sn = SMAX / 2;
        sDt *= 2;
      }
      ST[sn] = tHome;
      SL[sn] = CS * tHome / HGAP;
      SR[sn] = CS * tauR / HGAP;
      sn++;
    }

    function setTags(once, beta) {
      var st = !once ? 0 : done ? 3 : beta === 0 ? 4 : dirX > 0 ? 1 : 2;
      if (st === tagState) return;
      tagState = st;
      if (st === 3) {
        tagL.setText('waited ' + tHome.toFixed(2) + ' s');
        tagR.setText('back, aged ' + tauR.toFixed(2) + ' s');
      } else {
        tagL.setText('stands still');
        tagR.setText(st === 1 ? 'outbound' : st === 2 ? 'inbound' : st === 4 ? 'at rest' : 'moving');
      }
    }

    function place(gam, beta) {
      clockR.position.x = xr;
      clockR.scale.x = 1 / gam;       // length contraction along the motion
      pulseL.position.set(XL, yL, 0);
      pulseR.position.set(xr, yR, 0);
      labR.position.x = xr;
      tagR.position.x = xr;
      wLab.position.x = xr;
      if (wBeta !== beta) { wBeta = beta; wLab.setText('width ' + (W0 / gam).toFixed(2) + ' m'); }
      if (shownL !== ticksL) { shownL = ticksL; labL.setText(ticksL + ' ticks'); }
      if (shownR !== ticksR) { shownR = ticksR; labR.setText(ticksR + ' ticks'); }
    }

    function reset(p) {
      xr = XA; dirX = 1;
      yL = YB; dL = 1; yR = YB; dR = 1;
      ticksL = 0; ticksR = 0; shownL = -1; shownR = -1;
      tHome = 0; tauR = 0; done = false;
      sn = 0; sAcc = 0; sDt = 0.1;
      pushSample();
      gn = 0; gPush(XA, YB, 0); ghShown = -1;
      lastOnce = isOnce(p); lastBeta = betaOf(p);
      tagState = -1;
      trail.clear();
      trail.push(v.set(xr, yR, 0));
      setTags(lastOnce, lastBeta);
      place(gamma(p), lastBeta);
    }

    // Move both clocks forward by `step` seconds of island time.
    function advance(step, beta, gam) {
      var tk0 = ticksL, dx0 = dirX;
      yL += dL * CS * step;
      if (yL >= YT) { yL = 2 * YT - yL; dL = -1; ticksL++; }
      else if (yL <= YB) { yL = 2 * YB - yL; dL = 1; ticksL++; }

      xr += dirX * beta * CS * step;
      if (xr > XB) { xr = 2 * XB - xr; dirX = -1; }
      else if (xr < XA) { xr = 2 * XA - xr; dirX = 1; }

      // Pulse speed stays c: vx = v, so vy = √(c² − v²) = c/γ.
      yR += dR * (CS / gam) * step;
      if (yR >= YT) { trail.push(v.set(xr, YT, 0)); yR = 2 * YT - yR; dR = -1; ticksR++; }
      else if (yR <= YB) { trail.push(v.set(xr, YB, 0)); yR = 2 * YB - yR; dR = 1; ticksR++; }
      trail.push(v.set(xr, yR, 0));

      // Island time and the moving clock's own (proper) time: dτ = dt/γ.
      tHome += step;
      tauR += step / gam;
      if (ticksL !== tk0 || dirX !== dx0) ghostEvents(beta, ticksL !== tk0, dirX !== dx0);
      sAcc += step;
      if (sAcc >= sDt) { sAcc = 0; pushSample(); }
    }

    PW.addStation({
      n: 11,
      title: 'Relativity',
      tagline: 'Moving clocks tick slower',
      hook: 'Send a clock on a fast trip. Does it come back running late?',
      // In these two functions `done` is the station's own flag: the single round trip is over.
      quest: [
        { ask: 'Pick "One round trip, then compare" and wait for the clock to come home.',
          done: function () { return lastOnce === true && done && tauR > 0; },
          win: 'The clock that travelled shows less time. Moving fast made it tick slower.' },
        { ask: 'Now send it faster. Bring it home with less than half the time.',
          done: function () { return lastOnce === true && done && tauR > 0 && tauR < 0.5 * tHome; },
          win: 'Near light speed the traveller ages less than half as much. Fast particles really do live longer this way.' }
      ],
      bet: {
        options: ['No, both clocks agree', 'Yes, it is behind', 'No, it runs ahead'],
        right: 1,
        miss: 'Many think a good clock keeps the same time anywhere. The clock that travelled fast comes home showing less time.',
        after: 1
      },
      notYet: 'From the traveller’s seat, the home clock is the one moving. So why is the traveller the one who ages less?',
      notYetAt: 21,
      tasks: [
        // No prediction here: γ = 1/√(1 − v²/c²) is no scaling law, so a change of speed by a round factor gives
        // nothing to work out by ratio; it could only be plugged into the formula.
        // Boundary: where the everyday rule (the ghost, which ticks in step with the still clock) is still within a
        // tenth. The moving clock makes 1/γ ticks for each tick of the ghost: 0.917 at 0.40 c (γ = 1.09), 0.893 at
        // 0.45 c (γ = 1.12), from this island's own gamma(). The slider moves in steps of 0.05 c.
        { text: 'Tick "Show the old model": it keeps the clocks in step. Find the highest speed where the moving clock still makes 9 ticks or more for the still clock’s 10.',
          hint: 'γ on the readout is the still clock’s ticks for one tick of the moving clock. 10 ticks for 9 is γ = 1.11.',
          done: function (p) {
            return ghOn && tHome > 2 && betaOf(p) > 0 && 1 / gamma(p) >= 0.9 && 1 / gamma({ v: betaOf(p) + 0.05 }) < 0.9;
          },
          // What is off, while it is: the tick box, or a clock that stands still. The speed itself is the search.
          none: function (p) {
            return !p.ghost ? 'Tick "Show the old model" first.'
              : betaOf(p) === 0 ? 'At 0 c the right clock stands still: give it a speed.' : '';
          },
          at: { v: 0.4, trip: 'shuttle', ghost: true },
          say: 'Up to 0.40 c the everyday rule is off by less than a tenth. Nothing people ride comes near that speed, so the old rule served for centuries.' }
      ],
      // Anchor: the default 0.6 c, γ = 1.25 on the readout: 5 ticks of the still clock for 4 of the moving one, and a
      // light path 1.25 times the 3 m gap per tick. The scene's light moves at 4 m/s (CS).
      why: {
        q: 'At 0.6 c the moving clock makes 4 ticks while the still clock makes 5. Why does it tick slower?',
        options: [
          'Its light has a longer, slanted way between the mirrors',
          'Its light keeps the same speed on a longer, slanted path',
          'Moving fast strains the clock, so its parts run slow'
        ],
        answer: 1,
        because: [
          'True, but not enough. If the light also gained the clock’s speed, as a thrown ball would, it would cross the longer path in the same time: the old model.',
          'Yes. Light moves at 4 m/s here for everyone. The slanted path is 1.25 times longer, so each tick takes 1.25 times as long.',
          'Nothing is strained: the mirrors stay 3 m apart and the light keeps its speed. Fast muons, which have no parts at all, live longer in the same way.'
        ]
      },
      // Sound: one click per tick, low for the still clock, higher for the moving one. heardL and heardR are the
      // counts already clicked; a count that went down is a restart and makes no click.
      sound: function (p, s) {
        if (ticksL > heardL) s.tick(330, 0.5);
        if (ticksR > heardR) s.tick(660, 0.5);
        heardL = ticksL; heardR = ticksR;
      },
      soundNote: 'Sound: a low click at each tick of the still clock, a higher click at each tick of the moving clock.',
      sweep: { rows: [3, 4] },      // γ and the width; the tick counts and the clock time are still running at 4 s
      explore: { title: 'Fast clocks' },
      level: 'First-year university',
      law: 'γ = 1 / √(1 − v²/c²)',
      text: 'Both clocks tick each time light hits a mirror. Light always moves at the same speed. In the moving clock it must cross a longer, slanted path, so that clock ticks slower. Raise the speed and compare the counts. Send it on one round trip: it comes home behind.',
      controls: [
        { key: 'v', label: 'Speed of the right clock', lvl: 1, min: 0, max: 0.95, step: 0.05, value: DEF.v, unit: 'c' },
        { key: 'trip', label: 'Journey', lvl: 1, type: 'select', value: DEF.trip, options: [
          { value: 'shuttle', label: 'Keep going back and forth' },
          { value: 'once', label: 'One round trip, then compare' }
        ] },
        { key: 'ghost', label: 'Show the old model', type: 'toggle', value: false, lvl: 1 }
      ],
      ghost: {
        of: 1,
        text: 'The pale dashed zigzag is the light\'s path if speeds simply added, as in Motion: the moving clock would then tick in step with the still one. At low speed the two paths agree; near light speed they part.'
      },
      build: function (g) {
        var clockL = makeClock(C.steel);
        clockL.position.x = XL;
        g.add(clockL);
        clockR = makeClock(PW.levelColor(11));
        g.add(clockR);

        var rail = new THREE.Mesh(new THREE.BoxGeometry(XB - XA + 1.6, 0.06, 0.3), PW.mat(C.slate, { rough: 0.9 }));
        rail.position.set((XA + XB) / 2, YB - 0.14, 0);
        g.add(rail);
        var stands = [rail];
        stands.push(post(g, XL, YB - 0.08));
        stands.push(post(g, XA - 0.7, YB - 0.17));
        stands.push(post(g, XB + 0.7, YB - 0.17));

        // Ruler on the front of the rail: a tick every 0.5 m, longer every 2 m, measured from home.
        var railRuler = rulerX(XA, XB, YB - 0.2, 0.16, 0.5, 4, -0.2, C.paper);
        g.add(railRuler);
        stands.push(railRuler);
        [['home', XA], ['2 m', XA + 2], ['4 m', XA + 4], ['turn, 6.5 m', XB]].forEach(function (m) {
          var t = PW.label(m[0], { h: 0.22, color: DIM });
          t.position.set(m[1], YB - 0.58, 0.16);
          g.add(t);
          stands.push(t);
        });
        this.voyageStands = stands;                          // voyage: rail, posts and rail ruler need the ground

        var pg = new THREE.SphereGeometry(0.13, 14, 10);
        pulseL = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: C.paper }));
        pulseR = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: C.amber }));
        g.add(pulseL); g.add(pulseR);
        this.anchors = { clockL: clockL, clockR: clockR, pulseL: pulseL, pulseR: pulseR };   // voyage: what travels on

        trail = PW.trail(C.amber, 400);
        g.add(trail.object);

        labL = PW.label('0 ticks', { h: 0.4 });
        labL.position.set(XL, YT + 0.8, 0);
        labR = PW.label('0 ticks', { h: 0.4 });
        labR.position.set(XA, YT + 0.8, 0);
        tagL = PW.label('stands still', { h: 0.28, color: DIM });
        tagL.position.set(XL, YT + 1.35, 0);
        tagR = PW.label('moving', { h: 0.28, color: DIM });
        tagR.position.set(XA, YT + 1.35, 0);
        g.add(labL); g.add(labR); g.add(tagL); g.add(tagR);

        // Widths along the motion, and the mirror gap.
        var wl = PW.label('width ' + W0.toFixed(2) + ' m', { h: 0.22, color: DIM });
        wl.position.set(XL, YB - 0.95, 0);
        g.add(wl);
        wLab = PW.label('width', { h: 0.22, color: css(C.amber) });
        wLab.position.set(XA, YB - 0.95, 0.16);
        g.add(wLab);
        g.add(segs([XL - 0.95, YB, 0, XL - 0.95, YT, 0, XL - 1.05, YB, 0, XL - 0.85, YB, 0, XL - 1.05, YT, 0, XL - 0.85, YT, 0], C.steel, 0.8));
        var hl = PW.label('3 m', { h: 0.22, color: DIM });
        hl.position.set(XL - 1.3, (YB + YT) / 2, 0);
        g.add(hl);

        // The old model's ghost: hidden, and so not drawn, until the toggle is on.
        ghPos = new Float32Array((GNV + 2) * 3); ghDist = new Float32Array(GNV + 2);
        var gg = new THREE.BufferGeometry();
        gg.setAttribute('position', new THREE.BufferAttribute(ghPos, 3).setUsage(THREE.DynamicDrawUsage));
        gg.setAttribute('lineDistance', new THREE.BufferAttribute(ghDist, 1).setUsage(THREE.DynamicDrawUsage));
        gg.setDrawRange(0, 0);
        ghLine = new THREE.Line(gg, new THREE.LineDashedMaterial({
          color: C.paper, dashSize: 0.13, gapSize: 0.09, transparent: true, opacity: 0.75 }));
        ghLine.frustumCulled = false;
        ghDot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8),
          new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.85 }));
        ghLab = PW.label('everyday rule', { h: 0.26, color: css(C.paper) });
        ghLab.position.set(XA, YT + 1.85, 0);
        ghLine.visible = ghDot.visible = ghLab.visible = false;
        ghOn = false;
        g.add(ghLine); g.add(ghDot); g.add(ghLab);

        reset(DEF);
      },
      reset: reset,
      update: function (dt, p) {
        var beta = betaOf(p);
        var gam = 1 / Math.sqrt(1 - beta * beta);
        var once = isOnce(p);
        // A new journey type, or a new speed during a single trip, starts the comparison afresh.
        if (once !== lastOnce || (once && beta !== lastBeta)) reset(p);
        else if (beta !== lastBeta) gPush(xr, yL, tHome);     // ghost: a change of speed puts a corner in the old model's path
        lastOnce = once; lastBeta = beta;

        if (!done) {
          var step = dt, fin = false;
          if (once && dirX < 0 && beta > 0) {
            var rem = (xr - XA) / (beta * CS);      // island time left until the clock is home
            if (rem <= step) { step = Math.max(0, rem); fin = true; }
          }
          advance(step, beta, gam);
          if (fin) { xr = XA; done = true; pushSample(); }
        }
        setTags(once, beta);
        place(gam, beta);
        var gOn = !!p.ghost;
        if (gOn !== ghOn) { ghOn = gOn; ghLine.visible = ghDot.visible = ghLab.visible = gOn; }
        if (gOn) ghostDraw();
      },
      readoutCore: 3,
      readout: function (p) {
        var gam = gamma(p);
        return [
          ['Ticks, still clock', String(ticksL)],
          ['Ticks, moving clock', String(ticksR)],
          [done ? 'Round trip done' : 'Clock time', 'here ' + tHome.toFixed(2) + ' s, there ' + tauR.toFixed(2) + ' s'],
          ['Stretch γ', gam.toFixed(2)],
          ['Moving clock width', (W0 / gam).toFixed(2) + ' m (' + W0.toFixed(2) + ' m at rest)']
        ];
      },
      data: function () {
        return {
          title: 'Ticks against island time',
          cols: ['island time (s)', 'ticks, still clock', 'ticks, moving clock'],
          rows: table(11, sn, function (i, r) { r[0] = rd(ST[i]); r[1] = rd(SL[i]); r[2] = rd(SR[i]); })
        };
      },
      panel: {
        title: 'γ, and ticks against island time',
        draw: function (ctx, w, h, p) {
          var beta = betaOf(p), gam = 1 / Math.sqrt(1 - beta * beta);
          var side = w >= 1.5 * h;                 // two graphs side by side, or stacked when the panel is narrow
          var w1 = side ? Math.floor(w * 0.42) : w, h1 = side ? h : Math.floor(h * 0.46);
          var cA = css(C.amber), cP = css(C.paper);

          var ax = PW.axes(ctx, w1, h1, {
            xmin: 0, xmax: 1, ymin: 1, ymax: 3.5, xLabel: 'v/c', yLabel: 'γ', xTicks: 2, yTicks: 5
          });
          PW.plotLine(ctx, ax, GB, GG, cP, 1.5);
          vmark(ctx, ax, beta, 1, gam, cA, true);
          pdot(ctx, ax, beta, gam, cA, 4);
          ptext(ctx, 'γ = ' + gam.toFixed(2), ax.X(0) + 8, ax.Y(3.5) + 9, cA);

          ctx.save();
          ctx.translate(side ? w1 : 0, side ? 0 : h1);
          var tmax = Math.max(6, tHome), ymax = Math.max(8, CS * tHome / HGAP * 1.08);
          var ax2 = PW.axes(ctx, side ? w - w1 : w, side ? h : h - h1, {
            xmin: 0, xmax: tmax, ymin: 0, ymax: ymax, xLabel: 'island time (s)', yLabel: 'ticks', xTicks: 3, yTicks: 4
          });
          if (sn > 1) {
            PW.plotLine(ctx, ax2, ST.subarray(0, sn), SL.subarray(0, sn), cP, 2);
            PW.plotLine(ctx, ax2, ST.subarray(0, sn), SR.subarray(0, sn), cA, 2);
          }
          pdot(ctx, ax2, tHome, CS * tHome / HGAP, cP, 3);
          pdot(ctx, ax2, tHome, CS * tauR / HGAP, cA, 3);
          var lx = ax2.X(0) + 8, ly = ax2.Y(ymax) + 9;
          ptext(ctx, 'still', lx, ly, cP);
          ptext(ctx, 'moving', lx + 30, ly, cA);
          ctx.restore();
        }
      },
      deep: {
        hood: {
          model: String.raw`Two light clocks with mirrors 3 m apart and light at \(c = 4\) m/s. Everything is computed in the island's rest frame. Moving clock: \(\dot x = \pm\beta c\); light pulse \(\dot y = \pm c/\gamma\), so that its total speed stays \(c\); own time \(\dot\tau = 1/\gamma\); drawn width 1.4 m divided by \(\gamma = 1/\sqrt{1 - \beta^2}\). The clock turns round instantly at \(x = -1.6\) m and \(x = 4.9\) m, so a round trip is 13 m.`,
          method: String.raw`Straight-line motion advanced by the frame time, with exact reflection at the mirrors and at the ends of the track, so there is no integration error. In the single-trip mode the last step is cut to end exactly at home, and a change of speed restarts the trip. The speed is clamped to 0–0.95 c. Tick histories are sampled every 0.1 s and thinned to half each time 512 samples are reached. No random numbers. The old model's ghost is not a second simulation: in everyday (Galilean) motion the pulse of the moving clock has velocity \((\pm\beta c, \pm c)\), speed \(c\sqrt{1+\beta^2}\), and ticks every 0.75 s like the still clock, so its dot is drawn at the moving clock's \(x\) with the still pulse's height, its count is the still clock's, and the dashed line joins the exact corners of that path (mirror hits, turns, changes of speed) over the last 6.67 s, the span of the amber trail.`,
          observables: String.raw`A tick is one mirror hit, so the clock at rest ticks every 0.75 s. "Clock time" shows island time \(t\) and the traveller's \(\tau = \int dt/\gamma\). The graph plots the fractional tick counts \(ct/3\) and \(c\tau/3\) against island time, beside the curve \(\gamma(\beta)\).`,
          units: String.raw`Light is slowed to 4 m/s, a factor \(7.5\times10^7\) below 299,792,458 m/s. Lengths and times are otherwise real, so 0.6 c is 2.4 m/s. Nothing else is rescaled: \(\gamma\) is the true value for the chosen \(v/c\).`,
          limits: String.raw`You see the island's bookkeeping, not what a camera would record: light-travel delays, Doppler shifts and the apparent rotation of fast objects are left out. The turn-around is instant, with no acceleration phase. The traveller's own account, in which the home clock jumps ahead at the turn, is not shown. Gravity's effect on clocks is absent.`,
          open: String.raw`Time dilation has been confirmed from speeds below 10 m/s, with optical clocks (Chou et al., 2010), up to ions in storage rings at a third of light speed and particles far beyond. What stays open is whether Lorentz symmetry is exact. Some approaches to quantum gravity allow tiny violations; clock comparisons, cosmic rays and gamma-ray timing keep tightening the limits and have found none.`,
          primary: [
            String.raw`Albert Einstein, Zur Elektrodynamik bewegter Körper, Annalen der Physik 17, 891–921 (1905)`,
            String.raw`H. E. Ives and G. R. Stilwell, An experimental study of the rate of a moving atomic clock, Journal of the Optical Society of America 28, 215 (1938)`,
            String.raw`B. Rossi and D. B. Hall, Variation of the rate of decay of mesotrons with momentum, Physical Review 59, 223 (1941)`,
            String.raw`J. C. Hafele and R. E. Keating, Around-the-world atomic clocks, Science 177, 166 and 168 (1972)`,
            String.raw`C. W. Chou, D. B. Hume, T. Rosenband and D. J. Wineland, Optical clocks and relativity, Science 329, 1630–1633 (2010)`
          ]
        },
        eqs: [
          { tex: String.raw`\gamma = \frac{1}{\sqrt{1 - v^2/c^2}}`,
            note: 'The stretch factor: 1 at rest, and growing without limit as the speed nears c.' },
          { tex: String.raw`\Delta t = \gamma\,\Delta\tau,\qquad L = \frac{L_0}{\gamma}`,
            note: 'A moving clock runs slow by γ, and a moving rod is shorter by γ along its motion.' },
          { tex: String.raw`x' = \gamma\,(x - vt),\qquad t' = \gamma\left(t - \frac{v\,x}{c^2}\right)`,
            note: 'The Lorentz transformation turns one observer\'s place and time of an event into another\'s.' },
          { tex: String.raw`c^2\Delta\tau^2 = c^2\Delta t^2 - \Delta x^2`,
            note: 'The interval between two events is the same for every observer, and it gives the time a clock carried between them would show.' },
          { tex: String.raw`\tau = \int \sqrt{1 - \frac{v(t)^2}{c^2}}\;dt`,
            note: 'A clock\'s own elapsed time adds up along its path, so two clocks that part and meet again can disagree.' },
          { tex: String.raw`E = \gamma m c^2,\quad \mathbf p = \gamma m \mathbf v,\quad E^2 = (pc)^2 + (mc^2)^2`,
            note: 'Energy and momentum of a mass m moving at v; at rest the energy is mc².' }
        ],
        derive: [
          String.raw`Two postulates: the laws of physics are the same for every observer moving at constant velocity, and all of them measure the same speed of light \( c \).`,
          String.raw`A light clock at rest has mirrors a distance \( h \) apart. One tick takes \( \Delta\tau = h/c \).`,
          String.raw`Now the clock moves sideways at speed \( v \). During one tick \( \Delta t \) the mirror moves \( v\,\Delta t \) and the light, still at speed \( c \), covers the slanted path \( c\,\Delta t \). Pythagoras: \( (c\,\Delta t)^2 = h^2 + (v\,\Delta t)^2 \).`,
          String.raw`Solve for the tick: \( \Delta t = \dfrac{h/c}{\sqrt{1 - v^2/c^2}} = \gamma\,\Delta\tau \). That is time dilation.`,
          String.raw`Turn the clock so its length \( L \) lies along the motion. Light chases the far mirror and then meets the near one: \( \Delta t = \dfrac{L}{c - v} + \dfrac{L}{c + v} = \dfrac{2L}{c}\,\gamma^2 \). This must equal \( \gamma \cdot 2L_0/c \), so \( L = L_0/\gamma \).`,
          String.raw`The linear change of coordinates that keeps \( c \) fixed and gives both results is the Lorentz transformation. Its term \( v x/c^2 \) says that clocks set to agree in one frame do not agree in another. It leaves \( c^2 t^2 - x^2 \) unchanged.`,
          String.raw`Round trip: the traveller goes out a distance \( D \) and back at speed \( v \). Home time is \( 2D/v \); the traveller's clock shows \( 2D/(\gamma v) \), because \( d\tau = dt/\gamma \) on each leg. For the traveller the track itself is only \( D/\gamma \) long. The two are not alike: only the traveller changes frame at the turn.`,
          String.raw`Energy is \( E = \gamma m c^2 \approx mc^2 + \tfrac12 m v^2 \) for small \( v \). As \( v \to c \), \( \gamma \to \infty \): reaching \( c \) would take unlimited energy, so nothing with mass gets there. Scene scale: light here moves at 4 m/s.`
        ],
        tryIt: [
          'Set the speed to 0.60 c. Expected: γ = 1.25, so the still clock makes 5 ticks for every 4 of the moving one, and the moving clock is 1.12 m wide instead of 1.40 m.',
          'Choose "One round trip, then compare" at 0.60 c. Expected: when the clock is home again, the island clock shows 5.42 s and the traveller 4.33 s. The ratio is γ = 1.25.',
          'Set the speed to 0.95 c. Expected: γ = 3.20; the light path is a long shallow zigzag and the clock is squeezed to 0.44 m.',
          'Set the speed to 0.10 c and watch the graph. Expected: γ reads 1.01 and the two tick lines almost overlap. At everyday speeds the effect is far too small to notice.'
        ],
        facts: [
          'Muons made high in the atmosphere live about 2.2 µs at rest, yet many reach the ground: their clocks run slow.',
          'GPS satellite clocks run slow by about 7 µs a day from their speed and fast by about 45 µs a day from weaker gravity; the system corrects the net 38 µs.',
          'In 1971 Hafele and Keating flew atomic clocks around the world on airliners and measured the predicted shifts.',
          'This scene slows light to 4 m/s. The real value is 299 792 458 m/s.'
        ],
        refs: [
          'Taylor and Wheeler, Spacetime Physics',
          'French, Special Relativity',
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, Volume I'
        ]
      }
    });
  })();

  // ───────────────────────── 12. Quantum ─────────────────────────
  (function () {
    var DEF = { gap: 0.5, rate: 60, watch: false, lambda: 0.05, single: false };
    var SLIT = 0.1;                   // slit width a, m (sets the envelope)
    var W = 5, HH = 3, YC = 2.6;      // screen width, height, centre height
    var XS = -5, XW = -1, XSC = 4.2;
    var L = XSC - XW;                 // wall to screen, m
    var TURN = 0.65;                  // rad: wall and screen turned toward the camera
    var ROT = -Math.PI / 2 + TURN;
    var AX = new V3(Math.cos(ROT), 0, -Math.sin(ROT));    // panel width axis in island space
    var NRM = new V3(Math.sin(ROT), 0, Math.cos(ROT));    // panel normal, faces source and camera
    var MAXD = 5000, NB = 160, NF = 28, FSPEED = 9;
    var TWO = 0, WATCHED = 1, SINGLE = 2;                 // modes

    var wallParts = [], detectors = [], shutter, dots, dPos, histLine, hPos, hist = new Float32Array(NB);
    var fliers = [];
    var fmFull = null, fmHalf = null;                     // flier materials: one path, or one of two
    var landed = 0, acc = 0, sinceLaunch = 1, histDirty = true;
    var lastGap = null, lastMode = null, lastLam = null;

    // Wave crests between source and wall, one wavelength apart.
    var NCR = 120, CR0 = XS + 0.55, CSPAN = XW - 0.2 - CR0;
    var CFREQ = 5;                    // crests passing a point per second (kept low so the motion reads cleanly)
    var crests, cdummy = new THREE.Object3D(), wclock = 0;
    var brk, brkPos, brkLabel, gapLabel, lamLabel;

    // Theory curve for the panel, as a probability density over the screen (per metre).
    var NT = 480, TXS = new Float32Array(NT), TYS = new Float32Array(NT), thMax = 1, thMode = -1, thD = 0, thLam = 0;

    function sinc(x) { return Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x; }
    function lamOf(p) { return Math.min(0.1, Math.max(0.03, numOr(p.lambda, DEF.lambda))); }
    // Fringe spacing Δy = λL/d, metres on the screen: the readout row, the bracket under the screen and the task.
    function fringeOf(lam, d) { return lam * L / d; }
    var heard = 0, lastU = 0;          // sound: landings already clicked, and where the last one landed
    function modeOf(p) { return flag(p.single, DEF.single) ? SINGLE : flag(p.watch, DEF.watch) ? WATCHED : TWO; }

    // Relative chance (0..1) of landing at u, metres along the screen, 0 = centre.
    // Each slit alone sends the amplitude A = sinc(π·a·(u − u_slit)/(λL)), a bump centred behind that slit.
    //   two slits, unwatched: |A₁ + A₂·e^{iφ}|² / 4 with φ = 2π·d·u/(λL)
    //   watched:              (A₁² + A₂²) / 2     — the same sum without the interference term
    //   one slit closed:      A₁²
    function intensity(u, mode, d, lam) {
      var kk = Math.PI / (lam * L);
      var a1 = sinc(kk * SLIT * (u + d / 2));
      if (mode === SINGLE) return a1 * a1;
      var a2 = sinc(kk * SLIT * (u - d / 2));
      if (mode === WATCHED) return 0.5 * (a1 * a1 + a2 * a2);
      return 0.25 * (a1 * a1 + a2 * a2 + 2 * a1 * a2 * Math.cos(2 * kk * d * u));
    }

    // Rejection sampling of the landing spot.
    function sample(mode, d, lam) {
      var u = 0;
      for (var i = 0; i < 300; i++) {
        u = (Math.random() - 0.5) * W;
        if (Math.random() < intensity(u, mode, d, lam)) return u;
      }
      return u;
    }

    function theory(mode, d, lam) {
      if (mode === thMode && d === thD && lam === thLam) return;
      thMode = mode; thD = d; thLam = lam;
      var sum = 0, i;
      for (i = 0; i < NT; i++) {
        TXS[i] = -W / 2 + (i + 0.5) * W / NT;
        TYS[i] = intensity(TXS[i], mode, d, lam);
        sum += TYS[i];
      }
      var norm = 1 / (sum * W / NT);            // so that the curve integrates to 1 over the screen
      thMax = 0;
      for (i = 0; i < NT; i++) { TYS[i] *= norm; if (TYS[i] > thMax) thMax = TYS[i]; }
    }

    function addDot(u, y) {
      var i = landed % MAXD;
      dPos[i * 3] = u; dPos[i * 3 + 1] = y; dPos[i * 3 + 2] = 0.03;
      landed++;
      lastU = u;
      dots.geometry.setDrawRange(0, Math.min(landed, MAXD));
      dots.geometry.attributes.position.needsUpdate = true;
      var b = Math.floor((u + W / 2) / W * NB);
      if (b < 0) b = 0; else if (b >= NB) b = NB - 1;
      hist[b]++;
      histDirty = true;
    }

    function rebuildHist() {
      var max = 1, i;
      for (i = 0; i < NB; i++) if (hist[i] > max) max = hist[i];
      for (i = 0; i < NB; i++) hPos[i * 3 + 1] = HH / 2 + 0.06 + hist[i] / max * 1.3;
      histLine.geometry.attributes.position.needsUpdate = true;
      histDirty = false;
    }

    function clearScreen() {
      landed = 0; acc = 0;
      for (var i = 0; i < NB; i++) hist[i] = 0;
      dots.geometry.setDrawRange(0, 0);
      for (var k = 0; k < NF; k++) { fliers[k].active = false; fliers[k].mesh.visible = false; fliers[k].twin.visible = false; }
      rebuildHist();
    }

    function layoutWall(d, mode, lam) {
      lastGap = d; lastMode = mode; lastLam = lam;
      // The slits are drawn with the model's own width a = SLIT, so the wall and the pattern agree.
      // (The flying dots are 0.14 m markers, a little wider than a slit: they show where a particle is, not its size.)
      var sw = SLIT, hw = 1.5;        // drawn slit width, wall half width (m)
      var a = d / 2 - sw / 2, b = d / 2 + sw / 2;
      var spans = [[-hw, -b], [-a, a], [b, hw]];
      for (var i = 0; i < 3; i++) {
        var w = Math.max(0.02, spans[i][1] - spans[i][0]);
        wallParts[i].scale.x = w;
        wallParts[i].position.x = (spans[i][0] + spans[i][1]) / 2;
      }
      detectors[0].position.x = -d / 2;
      detectors[1].position.x = d / 2;
      detectors[0].visible = mode === WATCHED;
      detectors[1].visible = mode === WATCHED;
      shutter.visible = mode === SINGLE;
      shutter.position.x = d / 2;

      // Bracket under the screen: one fringe spacing Δy = λL/d, from dark band to dark band.
      var dy = fringeOf(lam, d), yb = -HH / 2 - 0.62;
      var show = mode === TWO;
      brk.visible = show;
      brkLabel.visible = show;
      if (show) {
        brkPos[0] = -dy / 2; brkPos[1] = yb; brkPos[3] = dy / 2; brkPos[4] = yb;
        brkPos[6] = -dy / 2; brkPos[7] = yb - 0.09; brkPos[9] = -dy / 2; brkPos[10] = yb + 0.09;
        brkPos[12] = dy / 2; brkPos[13] = yb - 0.09; brkPos[15] = dy / 2; brkPos[16] = yb + 0.09;
        brk.geometry.attributes.position.needsUpdate = true;
        brkLabel.setText('Δy = ' + dy.toFixed(2) + ' m');
      }
      gapLabel.setText(mode === SINGLE ? 'one slit open' : 'd = ' + d.toFixed(1) + ' m');
      lamLabel.setText('λ = ' + lam.toFixed(2) + ' m');
    }

    function placeCrests(lam) {
      var n = Math.min(NCR, Math.floor(CSPAN / lam));
      var phase = lam * ((wclock * CFREQ) % 1);
      for (var k = 0; k < n; k++) {
        cdummy.position.set(CR0 + phase + k * lam, YC, 0);
        cdummy.updateMatrix();
        crests.setMatrixAt(k, cdummy.matrix);
      }
      crests.count = n;
      crests.instanceMatrix.needsUpdate = true;
    }

    function emit(d, mode, lam, direct) {
      // With one slit closed every particle uses the open one (s = −1). Watched: the detector says which slit,
      // and the particle lands in that slit's own bump. intensity(SINGLE) is centred at −d/2, so passing −s·d
      // as the gap centres it at s·d/2.
      var s = mode === SINGLE ? -1 : Math.random() < 0.5 ? -1 : 1;
      var u = mode === WATCHED ? sample(SINGLE, -s * d, lam) : sample(mode, d, lam);
      var y = (Math.random() - 0.5) * (HH - 0.3);
      if (!direct && sinceLaunch > 0.05) {
        for (var k = 0; k < NF; k++) {
          var f = fliers[k];
          if (f.active) continue;
          f.active = true; f.phase = 0; f.t = 0; f.u = u; f.y = y;
          f.a.set(XS + 0.5, YC, 0);
          f.b.set(XW, YC, 0).addScaledVector(AX, s * d / 2);
          // Both slits open and nobody watching: no fact says which slit, so the flier is drawn as two
          // faint halves, one through each slit, that meet again where the particle lands.
          f.two = mode === TWO;
          f.b2.set(XW, YC, 0).addScaledVector(AX, -s * d / 2);
          f.mesh.material = f.two ? fmHalf : fmFull;
          f.twin.visible = f.two;
          f.twin.position.copy(f.a);
          f.c.set(XSC, YC + y, 0).addScaledVector(AX, u).addScaledVector(NRM, 0.03);
          f.d1 = f.a.distanceTo(f.b) / FSPEED;
          f.d2 = f.b.distanceTo(f.c) / FSPEED;
          f.mesh.visible = true;
          f.mesh.position.copy(f.a);
          sinceLaunch = 0;
          return;
        }
      }
      addDot(u, y);
    }

    function reset(p) {
      layoutWall(p.gap, modeOf(p), lamOf(p));
      clearScreen();
      placeCrests(lamOf(p));
      sinceLaunch = 1;
    }

    PW.addStation({
      n: 12,
      title: 'Quantum',
      tagline: 'One particle, two paths',
      hook: 'The dots make stripes. What happens if you watch which slit each one takes?',
      // The count of landed dots starts again whenever the wall changes, so 200 dots means 200 in the present set-up.
      quest: [
        { ask: 'Switch on "Watch which slit" and let 200 dots land.',
          done: function () { return lastMode === WATCHED && landed >= 200; },
          win: 'The stripes are gone. Just finding out which slit each one took wipes them out.' },
        { ask: 'Now stop watching and move the slits closer together.',
          done: function () { return lastMode === TWO && lastGap !== null && lastGap < 0.35 && landed >= 200; },
          win: 'The stripes come back, wider apart. Unwatched, each particle spreads through both slits like a wave.' }
      ],
      bet: {
        options: ['Nothing changes', 'The stripes get sharper', 'The stripes disappear'],
        right: 2,
        miss: 'Many expect that just looking changes nothing. Finding out which slit each dot took wipes the stripes out.',
        after: 1
      },
      notYet: 'Each dot lands at one spot, yet its wave passed both slits. What rule tells that wave how to move?',
      notYetAt: 23,
      tasks: [
        // Anchor and scale on Δy = λL/d (the "Fringe spacing" readout row, fringeOf). Anchor: slits 0.4 m apart,
        // wavelength 0.05 m, 0.65 m. Each set-up changes one part by a factor of two: twice the gap (half, 0.33 m),
        // twice the wavelength (twice, 1.30 m), half the gap (twice, 1.30 m). The anchor is not the default gap of
        // 0.5 m: from there the two doublings are the numbers Try-it 1 and 2 print, and half the gap is off the slider.
        { text: 'With slits 0.4 m apart and a wavelength of 0.05 m, the stripes are 0.65 m apart. Change one thing, as below: how far apart now?',
          hint: 'The spacing is λ·L/d, as the readout row says. Ask what the change does to the top, and what it does to the bottom.',
          guess: { unit: 'm', tol: 0.1,
                   from: { gap: 0.4, lambda: 0.05 },      // the anchor of the text: the set-up line lists only what differs
                   value: function (p) { return modeOf(p) === TWO ? fringeOf(lamOf(p), p.gap) : null; },
                   then: [
                     { gap: 0.8, lambda: 0.05 },
                     { gap: 0.4, lambda: 0.1 },
                     { gap: 0.2, lambda: 0.05 }
                   ],
                   // The set-ups leave the two tick boxes alone: stripes exist only with both off.
                   ready: function (p) { return modeOf(p) === TWO ? null : 'Switch off "Watch which slit" and "Close one slit" first: only then are there stripes.'; },
                   how: 'Spacing goes as wavelength over slit gap. Twice the gap: half of 0.65 m. Twice the wavelength: twice 0.65 m. Half the gap: twice 0.65 m.',
                   wrong: [
                     // The rule upside down: d/λ where the law has λ/d, from the anchor's own spacing.
                     { value: function (p) { return fringeOf(0.05, 0.4) * (p.gap / 0.4) * (0.05 / lamOf(p)); },
                       say: 'That turns the rule upside down. A longer wave spreads the stripes; slits further apart close them up.' }
                   ],
                   none: function (p) { return modeOf(p) === TWO ? null : 'With a watcher or a closed slit there are no stripes to measure.'; } } }
      ],
      // Anchor: the default set-up, 0.52 m on the bracket under the screen and on the readout.
      why: {
        q: 'Unwatched, with slits 0.5 m apart, the dots pile up in stripes 0.52 m apart. Watched, they make one smooth bump. Why does watching wipe out the stripes?',
        options: [
          'A record of the slit exists, so the two paths cannot combine',
          'Watched particles stop being waves and fly straight like bullets',
          'The watcher knocks each particle off its straight course'
        ],
        answer: 0,
        because: [
          'Yes. Stripes come from the two paths adding up at the screen. Once anything records which slit, the paths no longer add: only the two one-slit bumps are left.',
          'Bullets would pile up in two narrow bands. Each watched particle still spreads as a wave from its slit, into a wide bump. Only the adding is lost.',
          'It need not touch the particle. The watched pattern is exactly the two one-slit bumps added, not a blurred set of stripes: a record of the slit is enough.'
        ]
      },
      // Sound: a click when a particle lands, pitched by where: 300 Hz at the left edge of the screen, 1,300 Hz at
      // the right. One click a frame at most, and the engine drops clicks beyond twenty a second.
      sound: function (p, s) {
        if (landed > heard) s.tick(800 + 200 * lastU, 0.5);
        heard = landed;
      },
      soundNote: 'Sound: a click as a particle lands, higher in pitch the further right on the screen. Beyond twenty landings a second some clicks are dropped.',
      sweep: { rows: [2, 4] },      // spacing and half width; "Particles landed" is a counter, the wavelength row echoes its slider
      explore: {
        title: 'Particles or waves?',
        text: 'The particles land one by one, yet the dots build stripes: each particle goes through both slits as a wave and overlaps itself. Switch on the watcher to see which slit it takes, and the stripes fade. Closer slits spread the stripes.'
      },
      level: 'First-year university',
      law: 'P(x) = |ψ₁ + ψ₂|²',
      text: 'The particles land one by one, yet the dots build stripes: each particle goes through both slits as a wave and overlaps itself, drawn here as two faint halves. Switch on the watcher to see which slit it takes, and the stripes fade. A longer wavelength spreads the stripes.',
      controls: [
        { key: 'gap', label: 'Slit gap', plain: 'Distance between the slits', lvl: 1, min: 0.2, max: 1, hardMax: 2, step: 0.1, value: DEF.gap, unit: 'm' },
        // Level 3: the rate changes how fast the dots pile up, not the pattern they build.
        { key: 'rate', label: 'Particles per second', lvl: 3, min: 5, max: 400, hardMin: 1, hardMax: 2000, step: 5, value: DEF.rate, unit: '/s' },
        { key: 'watch', label: 'Watch which slit', lvl: 1, type: 'toggle', value: DEF.watch },
        { key: 'lambda', label: 'Wavelength λ = h/p', plain: 'Length of each wave', lvl: 2, min: 0.03, max: 0.1, step: 0.01, value: DEF.lambda, unit: 'm' },
        { key: 'single', label: 'Close one slit', lvl: 2, type: 'toggle', value: DEF.single }
      ],
      build: function (g) {
        var src = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.28, 0.9, 16),
          PW.mat(PW.levelColor(12), { emissive: 0.35, rough: 0.4 })
        );
        src.rotation.z = Math.PI / 2;
        src.position.set(XS, YC, 0);
        g.add(src);
        var stands = [post(g, XS, YC - 0.28)];
        var sl = PW.label('source', { h: 0.26, color: DIM });
        sl.position.set(XS, YC + 0.65, 0);
        g.add(sl);

        var wall = new THREE.Group();
        wall.position.set(XW, YC, 0);
        wall.rotation.y = ROT;
        var wm = PW.mat(C.steel, { rough: 0.8 });
        var wg = new THREE.BoxGeometry(1, HH, 0.1);
        for (var i = 0; i < 3; i++) {
          var part = new THREE.Mesh(wg, wm);
          wallParts.push(part);
          wall.add(part);
        }
        var bg = new THREE.BoxGeometry(3, 0.5, 0.13);
        var top = new THREE.Mesh(bg, wm), bot = new THREE.Mesh(bg, wm);
        top.position.y = HH / 2 - 0.25; bot.position.y = -HH / 2 + 0.25;
        wall.add(top); wall.add(bot);
        var dg = new THREE.SphereGeometry(0.1, 12, 8);
        var dm = PW.mat(C.violet, { emissive: 1 });
        for (var j = 0; j < 2; j++) {
          var det = new THREE.Mesh(dg, dm);
          det.position.set(0, 0.55, 0.16);
          detectors.push(det);
          wall.add(det);
        }
        // Shutter that closes the right-hand slit.
        shutter = new THREE.Mesh(new THREE.BoxGeometry(0.24, HH - 1, 0.14), PW.mat(C.coral, { emissive: 0.3, rough: 0.6 }));
        shutter.visible = false;
        wall.add(shutter);
        gapLabel = PW.label('d = 0.5 m', { h: 0.26, color: DIM });
        gapLabel.position.set(0, HH / 2 + 0.3, 0);
        wall.add(gapLabel);
        g.add(wall);
        stands.push(post(g, XW, YC - HH / 2));

        var screen = new THREE.Group();
        screen.position.set(XSC, YC, 0);
        screen.rotation.y = ROT;
        var sm = PW.mat(C.ink, { rough: 0.95 });
        sm.side = THREE.DoubleSide;
        var screenFace = new THREE.Mesh(new THREE.PlaneGeometry(W, HH), sm);
        screen.add(screenFace);
        stands.push(post(g, XSC, YC - HH / 2));

        dPos = new Float32Array(MAXD * 3);
        var dgeo = new THREE.BufferGeometry();
        dgeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
        dgeo.setDrawRange(0, 0);
        dots = new THREE.Points(dgeo, new THREE.PointsMaterial({
          color: C.mint, size: 0.11, map: glowTex(), transparent: true, opacity: 0.85,
          blending: THREE.AdditiveBlending, depthWrite: false
        }));
        dots.frustumCulled = false;
        screen.add(dots);

        hPos = new Float32Array(NB * 3);
        for (var b = 0; b < NB; b++) {
          hPos[b * 3] = -W / 2 + (b + 0.5) * W / NB;
          hPos[b * 3 + 1] = HH / 2 + 0.06;
          hPos[b * 3 + 2] = 0.03;
        }
        var hgeo = new THREE.BufferGeometry();
        hgeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
        histLine = new THREE.Line(hgeo, new THREE.LineBasicMaterial({ color: C.amber }));
        histLine.frustumCulled = false;
        screen.add(histLine);

        // Ruler along the bottom edge of the screen: a tick every 0.5 m, numbers every metre.
        screen.add(rulerX(-2, 2, -HH / 2, 0.03, 0.5, 2, -0.14, C.paper));
        [-2, -1, 0, 1, 2].forEach(function (x) {
          var t = PW.label((x < 0 ? '−' + (-x) : String(x)) + (x === 2 ? ' m' : ''), { h: 0.2, color: DIM });
          t.position.set(x, -HH / 2 - 0.32, 0.03);
          screen.add(t);
        });
        // Fringe-spacing bracket and its label.
        brkPos = new Float32Array(18);
        for (var z = 2; z < 18; z += 3) brkPos[z] = 0.03;
        var bgeo = new THREE.BufferGeometry();
        bgeo.setAttribute('position', new THREE.BufferAttribute(brkPos, 3));
        brk = new THREE.LineSegments(bgeo, new THREE.LineBasicMaterial({ color: C.amber }));
        brk.frustumCulled = false;
        screen.add(brk);
        brkLabel = PW.label('Δy', { h: 0.22, color: css(C.amber) });
        brkLabel.position.set(0, -HH / 2 - 0.88, 0.03);
        screen.add(brkLabel);
        g.add(screen);

        // Distance from wall to screen, marked on the floor.
        var floorMark = segs([XW, 0.04, 1.5, XSC, 0.04, 1.5, XW, 0.04, 1.35, XW, 0.04, 1.65, XSC, 0.04, 1.35, XSC, 0.04, 1.65], C.steel, 0.8);
        g.add(floorMark);
        var ll = PW.label('L = ' + L.toFixed(1) + ' m', { h: 0.24, color: DIM });
        ll.position.set((XW + XSC) / 2, 0.3, 1.5);
        g.add(ll);
        stands.push(floorMark, ll);
        this.voyageStands = stands;                          // voyage: posts and the floor mark need the ground

        // Wave crests leaving the source: their spacing is the de Broglie wavelength.
        var cm = new THREE.MeshBasicMaterial({ color: C.violet, transparent: true, opacity: 0.35, depthWrite: false });
        crests = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 0.4, 0.4), cm, NCR);
        crests.frustumCulled = false;
        g.add(crests);
        lamLabel = PW.label('λ = 0.05 m', { h: 0.24, color: css(C.violet) });
        lamLabel.position.set((CR0 + XW) / 2, YC - 0.5, 0);
        g.add(lamLabel);

        var fg = new THREE.SphereGeometry(0.07, 10, 8);
        fmFull = new THREE.MeshBasicMaterial({ color: C.paper });
        fmHalf = new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.5 });
        for (var k = 0; k < NF; k++) {
          var mesh = new THREE.Mesh(fg, fmFull);
          mesh.visible = false;
          g.add(mesh);
          var twin = new THREE.Mesh(fg, fmHalf);
          twin.visible = false;
          g.add(twin);
          fliers.push({ mesh: mesh, twin: twin, two: false, active: false, phase: 0, t: 0, d1: 1, d2: 1, u: 0, y: 0, a: new V3(), b: new V3(), b2: new V3(), c: new V3() });
        }

        // Voyage: what travels on. The particles are dots on the screen, so the source, the slit wall and the
        // screen travel, and a particle in flight when there is one.
        this.anchors = function () {
          var a = { source: src, slitWall: wall, screen: screenFace };
          for (var q = 0; q < fliers.length; q++) if (fliers[q].mesh.visible) { a.particle = fliers[q].mesh; break; }
          return a;
        };

        wclock = 0;
        reset(DEF);
        // Still frame: show a pattern before the station first runs.
        for (var n = 0; n < 600; n++) emit(DEF.gap, TWO, DEF.lambda, true);
        rebuildHist();
      },
      reset: reset,
      update: function (dt, p) {
        var d = p.gap, mode = modeOf(p), lam = lamOf(p);
        if (d !== lastGap || mode !== lastMode || lam !== lastLam) { layoutWall(d, mode, lam); clearScreen(); }

        wclock += dt;
        placeCrests(lam);

        sinceLaunch += dt;
        acc += p.rate * dt;
        while (acc >= 1) { acc -= 1; emit(d, mode, lam, false); }

        for (var k = 0; k < NF; k++) {
          var f = fliers[k];
          if (!f.active) continue;
          f.t += dt;
          if (f.phase === 0) {
            if (f.t >= f.d1) { f.phase = 1; f.t -= f.d1; }
            else {
              f.mesh.position.lerpVectors(f.a, f.b, f.t / f.d1);
              if (f.two) f.twin.position.lerpVectors(f.a, f.b2, f.t / f.d1);
            }
          }
          if (f.phase === 1) {
            if (f.t >= f.d2) {
              f.active = false; f.mesh.visible = false; f.twin.visible = false;
              addDot(f.u, f.y);
            } else {
              f.mesh.position.lerpVectors(f.b, f.c, f.t / f.d2);
              if (f.two) f.twin.position.lerpVectors(f.b2, f.c, f.t / f.d2);
            }
          }
        }
        if (histDirty) rebuildHist();
      },
      readoutCore: 2,
      readout: function (p) {
        var mode = modeOf(p), lam = lamOf(p);
        return [
          ['State', mode === SINGLE ? 'one slit open: one wide bump' :
            mode === WATCHED ? 'no stripes: watching picks one path' : 'stripes: nothing records which slit'],
          ['Particles landed', String(landed)],
          ['Fringe spacing λL/d', mode === TWO ? fringeOf(lam, p.gap).toFixed(2) + ' m' : 'none'],
          ['Wavelength λ = h/p', lam.toFixed(2) + ' m'],
          ['One-slit half width λL/a', (lam * L / SLIT).toFixed(2) + ' m']
        ];
      },
      data: function (p) {
        p = p || DEF;
        var d = numOr(p.gap, DEF.gap), lam = lamOf(p), mode = modeOf(p);
        theory(mode, d, lam);
        // One row per histogram bin; the theory curve has three points per bin, averaged here.
        var bw = W / NB, k = landed > 0 ? 1 / (landed * bw) : 0, per = NT / NB;
        return {
          title: 'Where the particles land, ' + landed + ' so far',
          cols: ['position on the screen (m)', 'landed (share per m)', 'theory (chance per m)'],
          rows: table(12, NB, function (b, r) {
            var sum = 0;
            for (var j = 0; j < per; j++) sum += TYS[b * per + j];
            r[0] = rd(-W / 2 + (b + 0.5) * bw); r[1] = rd(hist[b] * k); r[2] = rd(sum / per);
          })
        };
      },
      panel: {
        title: 'Where the particles land',
        draw: function (ctx, w, h, p) {
          var d = numOr(p.gap, DEF.gap), lam = lamOf(p), mode = modeOf(p);
          theory(mode, d, lam);
          var ymax = thMax * 1.35;
          var ax = PW.axes(ctx, w, h, {
            xmin: -W / 2, xmax: W / 2, ymin: 0, ymax: ymax,
            xLabel: 'position on the screen (m)', yLabel: 'chance per metre', xTicks: 4, yTicks: 3
          });
          // Histogram of the landed dots, scaled to unit area like the theory curve.
          if (landed > 0) {
            var bw = W / NB, k = 1 / (landed * bw), y0 = ax.Y(0);
            ctx.fillStyle = css(C.mint);
            ctx.globalAlpha = 0.55;
            for (var b = 0; b < NB; b++) {
              if (!hist[b]) continue;
              var xa = ax.X(-W / 2 + b * bw), xb = ax.X(-W / 2 + (b + 1) * bw);
              var yt = ax.Y(Math.min(ymax, hist[b] * k));
              ctx.fillRect(xa, yt, Math.max(1, xb - xa - 0.5), y0 - yt);
            }
            ctx.globalAlpha = 1;
          }
          PW.plotLine(ctx, ax, TXS, TYS, css(C.amber), 1.8);
          var lx = ax.X(-W / 2) + 8, ly = ax.Y(ymax) + 9;
          ptext(ctx, 'landed', lx, ly, css(C.mint));
          ptext(ctx, mode === TWO ? 'theory: two slits' : mode === WATCHED ? 'theory: watched' : 'theory: one slit', lx + 44, ly, css(C.amber));
        }
      },
      deep: {
        hood: {
          model: String.raw`No wave equation is solved. Landing positions \(u\) on a screen 5 m wide, \(L = 5.2\) m behind the wall, are drawn from the far-field formula. Each slit of width \(a = 0.1\) m gives the amplitude \(A_j = \mathrm{sinc}[\pi a\,(u - u_j)/\lambda L]\), centred behind it. Two slits: \(P \propto \tfrac14(A_1^2 + A_2^2 + 2A_1A_2\cos[2\pi d\,u/\lambda L])\). Watched: \(\tfrac12(A_1^2 + A_2^2)\). One slit: \(A_1^2\).`,
          method: String.raw`Rejection sampling with Math.random: a point is proposed uniformly on the screen and accepted with probability \(P(u) \le 1\), with up to 300 tries. Heights are uniform. The landing point is fixed when the particle leaves the source. The flying dots travel at 9 m/s on two straight legs and are decoration: at most one starts every 0.05 s, and the other particles land at once. The screen keeps the last 5,000 dots; the counts keep all of them.`,
          observables: String.raw`"Particles landed" counts every sample since the set-up last changed. Fringe spacing is \(\lambda L/d\) and the one-slit half width is \(\lambda L/a\); both are formulas, not fits. The graph compares the counts in 160 bins, scaled to unit area, with \(P(u)\) normalised over the 5 m screen at 480 points.`,
          units: String.raw`Scene scale, not real: wavelengths of 3 to 10 cm and slits 0.1 m wide, where 50 keV electrons have 5 pm. Planck's constant and the mass of the particle never appear; only \(\lambda\) does. The crests in front of the wall are \(\lambda\) apart and drift at five crests a second, which is not the speed of the particles.`,
          limits: String.raw`The far-field formula needs \(d^2/\lambda L \ll 1\) and small angles. Here \(d^2/\lambda L\) is about 1 at the opening values and the screen reaches 26° off axis, so a true wave calculation at this size would differ in detail. Particles that would miss the screen are redrawn onto it. The watcher is perfect or absent: partial knowledge of the slit, which gives faded stripes, is not modelled.`,
          open: String.raw`How large can an interfering object be? The record is molecules of about 2,000 atoms and more than 25,000 atomic mass units (Fein et al., 2019). Whether quantum mechanics holds unchanged for ever larger masses, or the wave collapses by itself as some models propose, is being tested this way. How much stripe contrast survives partial which-slit knowledge has an exact bound (Englert, 1996).`,
          primary: [
            String.raw`Louis de Broglie, Recherches sur la théorie des quanta, Annales de Physique 3, 22–128 (1925)`,
            String.raw`Max Born, Zur Quantenmechanik der Stoßvorgänge, Zeitschrift für Physik 37, 863 (1926)`,
            String.raw`C. Davisson and L. H. Germer, Diffraction of electrons by a crystal of nickel, Physical Review 30, 705 (1927)`,
            String.raw`C. Jönsson, Elektroneninterferenzen an mehreren künstlich hergestellten Feinspalten, Zeitschrift für Physik 161, 454–474 (1961)`,
            String.raw`A. Tonomura et al., Demonstration of single-electron buildup of an interference pattern, American Journal of Physics 57, 117 (1989)`,
            String.raw`Y. Y. Fein et al., Quantum superposition of molecules beyond 25 kDa, Nature Physics 15, 1242–1245 (2019)`
          ]
        },
        eqs: [
          { tex: String.raw`\lambda = \frac{h}{p}`,
            note: 'De Broglie: a particle with momentum p travels as a wave of this wavelength.' },
          { tex: String.raw`\psi = \psi_1 + \psi_2,\qquad P = |\psi|^2`,
            note: 'Amplitudes for the two paths add, and the chance of landing somewhere is the squared size of the sum (the Born rule).' },
          { tex: String.raw`|\psi_1+\psi_2|^2 = |\psi_1|^2 + |\psi_2|^2 + 2\,\mathrm{Re}\left(\psi_1^{*}\psi_2\right)`,
            note: 'The last term is the interference: it makes the stripes, and it is all that watching removes.' },
          { tex: String.raw`\Delta y = \frac{\lambda L}{d}`,
            note: 'Stripes are spaced by the wavelength times the screen distance over the slit gap.' },
          { tex: String.raw`\begin{aligned} P(y) &\propto A_1^2 + A_2^2 + 2A_1A_2\cos\frac{2\pi d\,y}{\lambda L} \\[4pt] A_j &= \frac{\sin\beta_j}{\beta_j},\qquad \beta_j = \frac{\pi a\,(y - y_j)}{\lambda L} \end{aligned}`,
            note: 'Each slit of width a alone gives a broad sinc² bump centred behind it; the cosine term draws the stripes inside it.' },
          { tex: String.raw`P = \tfrac12\left(|\psi_1|^2+|\psi_2|^2\right) + \mathrm{Re}\left(\psi_1^{*}\psi_2\,\langle M_1|M_2\rangle\right)`,
            note: 'A detector that records the slit in states M₁ or M₂ multiplies the interference term by the overlap of those two states.' }
        ],
        derive: [
          String.raw`De Broglie's relation gives every particle of momentum \( p \) a wavelength \( \lambda = h/p \). Slower particles have longer waves.`,
          String.raw`The Schrödinger equation is linear, so with two open slits the amplitude at a point \( y \) on the screen is the sum of the amplitude through each: \( \psi = \psi_1 + \psi_2 \).`,
          String.raw`The slits are \( d \) apart and the screen is \( L \) away. For small angles the two paths differ in length by \( r_2 - r_1 \approx d\,y/L \), so the amplitudes differ in phase by \( \phi = 2\pi d\,y/(\lambda L) \).`,
          String.raw`Born rule: \( P = |\psi_1 + \psi_2|^2 = A_1^2 + A_2^2 + 2A_1A_2\cos\phi \). It peaks where \( \phi = 2\pi m \), that is at \( y_m = m\,\lambda L/d \). Neighbouring stripes are \( \Delta y = \lambda L/d \) apart.`,
          String.raw`A slit has a width \( a \). Add the amplitudes from every point \( s \) across it: \( A(y) \propto \int_{-a/2}^{a/2} e^{-2\pi i\,s\,y/(\lambda L)}\,ds = a\,\dfrac{\sin\beta}{\beta} \) with \( \beta = \pi a y/(\lambda L) \). One slit alone gives the bump \( \mathrm{sinc}^2\beta \), with its first zero at \( y = \lambda L/a \).`,
          String.raw`Now let a detector record the slit. Particle and detector end up in the joint state \( \tfrac{1}{\sqrt2}(\psi_1 M_1 + \psi_2 M_2) \). The cross term picks up the factor \( \langle M_1|M_2\rangle \). A perfect record means the two detector states are orthogonal, the factor is zero, and \( P = \tfrac12(|\psi_1|^2 + |\psi_2|^2) \): no stripes.`,
          String.raw`The detector need not kick the particle. It is enough that the which-path record exists. Each particle still lands at one random spot; \( P(y) \) shows only in the pile of many dots.`,
          String.raw`Scene scale: the wavelength here is a few centimetres and the pattern is worked out for slits \( a = 0.1 \) m wide, so the stripes are about half a metre apart. Real 50 keV electrons have \( \lambda \approx 5 \) pm.`
        ],
        tryIt: [
          'With the slit gap at 0.5 m, raise the wavelength from 0.05 m to 0.10 m. Expected: the fringe spacing doubles, from 0.52 m to 1.04 m, because Δy = λL/d.',
          'Keep λ = 0.05 m and widen the slit gap from 0.5 m to 1.0 m. Expected: the stripes move closer, from 0.52 m to 0.26 m apart.',
          'Switch on "Watch which slit". Expected: the stripes vanish and the graph turns into one smooth bump, the sum of two one-slit bumps. The number of dots per second does not change.',
          'Close one slit and set λ = 0.03 m. Expected: one bump centred behind the open slit, with dark gaps 1.56 m either side of its centre, where sinc² is zero.'
        ],
        facts: [
          'Planck\'s constant is h = 6.626 070 15 × 10⁻³⁴ J·s, exact since the 2019 redefinition of the SI.',
          'Davisson and Germer confirmed electron waves in 1927 by scattering electrons off a nickel crystal.',
          'In 1989 Tonomura\'s group at Hitachi filmed the stripes building up one electron at a time.',
          'In 1999 Arndt, Zeilinger and colleagues in Vienna saw the same interference with C₆₀ molecules.'
        ],
        refs: [
          'Feynman, Leighton and Sands, The Feynman Lectures on Physics, Volume III',
          'Griffiths, Introduction to Quantum Mechanics',
          'Townsend, A Modern Approach to Quantum Mechanics'
        ]
      }
    });
  })();
})();
