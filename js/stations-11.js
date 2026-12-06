(function () {
  'use strict';
  var PW = window.PW, THREE = window.THREE;
  if (!PW || !THREE) return;
  var C = PW.C;
  var TAU = Math.PI * 2;
  var FONT = '11px "Inter", system-ui, sans-serif';

  function box(w, h, d, material) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); }
  function cyl(r1, r2, h, material, seg) { return new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 16), material); }
  function ball(r, material) { return new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), material); }
  function fmt(x, d) {
    var s = Number(x).toFixed(d === undefined ? 2 : d);
    return (parseFloat(s) === 0 ? s.replace('-', '') : s).replace('-', '−');
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  var css = PW.css;
  function rgba(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  function setText(label, s) { if (label._txt !== s) { label._txt = s; label.setText(s); } }
  // Rows for data(): n arrays of width w taken from a pool that only grows, so "Copy data" allocates almost nothing.
  function dataRows(pool, n, w) { while (pool.length < n) pool.push(new Array(w)); return pool.slice(0, n); }
  function place(obj, x, y, z) { obj.position.set(x, y, z); return obj; }
  function defaults(controls) {
    var o = {};
    controls.forEach(function (c) { o[c.key] = c.type === 'button' ? 0 : c.value; });
    return o;
  }
  function basic(hex, opacity) {
    var o = { color: hex };
    if (opacity !== undefined && opacity < 1) { o.transparent = true; o.opacity = opacity; o.depthWrite = false; }
    return new THREE.MeshBasicMaterial(o);
  }
  // A polyline whose points are rewritten in place.
  function dynLine(n, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    var pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex, transparent: opacity < 1, opacity: opacity }));
    line.frustumCulled = false;
    return line;
  }
  // Line segments from a flat [x1,y1,z1, x2,y2,z2, ...] array.
  function segs(flat, hex, opacity) {
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(flat), 3));
    var o = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: hex, transparent: opacity < 1, opacity: opacity }));
    o.frustumCulled = false;
    return o;
  }
  var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  // Small numbers as 4.7×10⁻⁴⁸; ordinary ones with two or three figures.
  function sci(x) {
    if (!(x > 0)) return '0';
    if (x >= 0.01) return fmt(x, x >= 1 ? 2 : 3);
    var e = Math.floor(Math.log(x) / Math.LN10), m = x / Math.pow(10, e);
    if (m >= 9.95) { m = 1; e++; }
    var es = String(e), out = '';
    for (var i = 0; i < es.length; i++) out += SUP[es.charAt(i)] || '';
    return m.toFixed(1) + '×10' + out;
  }
  function note(ctx, text, x, y, color, align, font) {
    ctx.save();
    ctx.font = font || FONT;
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.fillText(text, x, y);
    ctx.restore();
  }
  function stroke(ctx, x0, y0, x1, y1, color, width, dashes) {
    ctx.save();
    ctx.setLineDash(dashes || []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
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

  // ───────────────────────── 37. Carbon ─────────────────────────
  (function () {
    // >>> core37 (pure numbers, no three.js: the node tests run this block as it stands)
    var RT = 8.314462618e-3 * 298;            // kJ/mol at 298 K
    var TET = Math.acos(-1 / 3);              // 109.47°, the tetrahedral angle
    var A120 = TAU / 3;
    // Bond lengths in pm. C–F, C–Cl and C–Br are typical textbook values.
    var LEN = { CC: 154, CdC: 134, CtC: 120, CAr: 139, CH: 109, CF: 135, CCl: 177, CBr: 194 };
    var E_ETHANE = 12;                        // kJ/mol, eclipsed above staggered
    var E_BUTANE = [0, 16, 3.8, 19];          // kJ/mol at 0° (anti), 60° (eclipsed H/CH₃), 120° (gauche), 180° (syn)
    var E_PI = 270;                           // kJ/mol, roughly what it costs to turn ethene by 90°

    function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
    function vmul(a, k) { return [a[0] * k, a[1] * k, a[2] * k]; }
    function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    function vcross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    function vlen(a) { return Math.sqrt(vdot(a, a)); }
    function vunit(a) { var l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

    // Place atom D from three placed atoms: |CD| = r, angle B–C–D = th, dihedral A–B–C–D = ph.
    function nerf(A, B, C, r, th, ph) {
      var bc = vunit(vsub(C, B)), n = vunit(vcross(vsub(B, A), bc)), m = vcross(n, bc);
      var d0 = -r * Math.cos(th), d1 = r * Math.sin(th) * Math.cos(ph), d2 = r * Math.sin(th) * Math.sin(ph);
      return [C[0] + d0 * bc[0] + d1 * m[0] + d2 * n[0], C[1] + d0 * bc[1] + d1 * m[1] + d2 * n[1], C[2] + d0 * bc[2] + d1 * m[2] + d2 * n[2]];
    }
    // Unit vector at angle th from the axis sign·X, turned by psi about X (psi = 0 points to +Y).
    function dirX(sign, th, psi) { return [sign * Math.cos(th), Math.sin(th) * Math.cos(psi), Math.sin(th) * Math.sin(psi)]; }
    // Unit vector at angle th from +Y, turned by az about Y (az = 0 points to +Z).
    function dirY(th, az) { return [Math.sin(th) * Math.sin(az), Math.cos(th), Math.sin(th) * Math.cos(az)]; }

    function newMol(key, name, formula, hyb) {
      return { key: key, name: name, formula: formula, hyb: hyb, els: [], xyz: [], bonds: [], rot: [], lobes: [],
        torsion: null, rest: 0, base: 0, ring: false, show: { d: [], a: [] } };
    }
    function atom(m, el, p) { m.els.push(el); m.xyz.push(p); return m.els.length - 1; }
    function bond(m, i, j, order, perp) { m.bonds.push({ i: i, j: j, order: order || 1, perp: perp || [0, 0, 1] }); }
    function hang(m, c, el, dir, r) { var i = atom(m, el, vadd(m.xyz[c], vmul(dir, r))); bond(m, c, i); return i; }
    // Pack the coordinates, centred on the mean position of the carbons.
    function finish(m) {
      var n = m.els.length, c = [0, 0, 0], nc = 0, i;
      for (i = 0; i < n; i++) if (m.els[i] === 'C') { c = vadd(c, m.xyz[i]); nc++; }
      c = vmul(c, 1 / nc);
      m.n = n;
      m.pos = new Float64Array(n * 3);
      m.far = 0;
      for (i = 0; i < n; i++) {
        var q = vsub(m.xyz[i], c);
        m.pos[i * 3] = q[0]; m.pos[i * 3 + 1] = q[1]; m.pos[i * 3 + 2] = q[2];
        m.far = Math.max(m.far, vlen(q));
      }
      m.axisY = -c[1]; m.axisZ = -c[2];        // where the twist axis (the X axis of the build frame) sits after centring
      delete m.xyz;
      return m;
    }

    function buildMethane(handed) {
      var m = handed ? newMol('chfclbr', 'Bromochlorofluoromethane', 'CHFClBr', 'sp³') : newMol('methane', 'Methane', 'CH₄', 'sp³');
      var c = atom(m, 'C', [0, 0, 0]);
      var h = hang(m, c, 'H', [0, 1, 0], LEN.CH);
      var a = hang(m, c, handed ? 'F' : 'H', dirY(TET, 0), handed ? LEN.CF : LEN.CH);
      var b = hang(m, c, handed ? 'Cl' : 'H', dirY(TET, A120), handed ? LEN.CCl : LEN.CH);
      var d = hang(m, c, handed ? 'Br' : 'H', dirY(TET, -A120), handed ? LEN.CBr : LEN.CH);
      m.show.d = handed ? [['C–H', c, h], ['C–F', c, a], ['C–Cl', c, b], ['C–Br', c, d]] : [['C–H', c, h]];
      m.show.a = handed ? [['angles', a, c, b]] : [['H–C–H', h, c, a]];
      return finish(m);
    }

    // Ethane: the C–C bond lies along X. The far CH₃ is built eclipsed (φ = 0) and turns with the slider.
    function buildEthane() {
      var m = newMol('ethane', 'Ethane', 'C₂H₆', 'sp³'), k, h1 = [], h2 = [];
      var c1 = atom(m, 'C', [-LEN.CC / 2, 0, 0]), c2 = atom(m, 'C', [LEN.CC / 2, 0, 0]);
      bond(m, c1, c2);
      for (k = 0; k < 3; k++) h1.push(hang(m, c1, 'H', dirX(-1, Math.PI - TET, k * A120), LEN.CH));
      for (k = 0; k < 3; k++) { h2.push(hang(m, c2, 'H', dirX(1, Math.PI - TET, k * A120), LEN.CH)); m.rot.push(h2[k]); }
      m.torsion = 'ethane'; m.rest = 60;
      m.show.d = [['C–C', c1, c2], ['C–H', c1, h1[0]]];
      m.show.a = [['H–C–H', h1[0], c1, h1[1]], ['H–C–C', h1[0], c1, c2]];
      m.dih = [h1[0], c1, c2, h2[0]];
      return finish(m);
    }

    // Butane: C2–C3 along X, built anti (slider 0). C4, its hydrogens and the hydrogens on C3 turn with the slider.
    function buildButane() {
      var m = newMol('butane', 'Butane', 'C₄H₁₀', 'sp³'), k, bent = Math.PI - TET;
      var c2 = atom(m, 'C', [-LEN.CC / 2, 0, 0]), c3 = atom(m, 'C', [LEN.CC / 2, 0, 0]);
      bond(m, c2, c3);
      var c1 = hang(m, c2, 'C', dirX(-1, bent, 0), LEN.CC);
      var ha = hang(m, c2, 'H', dirX(-1, bent, A120), LEN.CH);
      hang(m, c2, 'H', dirX(-1, bent, -A120), LEN.CH);
      var c4 = hang(m, c3, 'C', dirX(1, bent, Math.PI), LEN.CC);
      m.rot.push(c4);
      m.rot.push(hang(m, c3, 'H', dirX(1, bent, Math.PI + A120), LEN.CH));
      m.rot.push(hang(m, c3, 'H', dirX(1, bent, Math.PI - A120), LEN.CH));
      // The two methyl groups, each staggered against the bonds of its neighbour.
      for (k = 0; k < 3; k++) {
        var i1 = atom(m, 'H', nerf(m.xyz[c3], m.xyz[c2], m.xyz[c1], LEN.CH, TET, Math.PI + k * A120));
        bond(m, c1, i1);
        var i4 = atom(m, 'H', nerf(m.xyz[c2], m.xyz[c3], m.xyz[c4], LEN.CH, TET, Math.PI + k * A120));
        bond(m, c4, i4);
        m.rot.push(i4);
      }
      m.torsion = 'butane'; m.rest = 0;
      m.show.d = [['C–C', c2, c3], ['C–H', c2, ha]];
      m.show.a = [['C–C–C', c1, c2, c3], ['H–C–H', ha, c2, ha + 1]];
      m.dih = [c1, c2, c3, c4];
      return finish(m);
    }

    // Ethene: flat in the XZ plane, so the p orbitals point along Y.
    function buildEthene() {
      var m = newMol('ethene', 'Ethene', 'C₂H₄', 'sp²'), h = [];
      var c1 = atom(m, 'C', [-LEN.CdC / 2, 0, 0]), c2 = atom(m, 'C', [LEN.CdC / 2, 0, 0]);
      bond(m, c1, c2, 2, [0, 0, 1]);
      [1, -1].forEach(function (sg) {
        h.push(hang(m, c1, 'H', [Math.cos(A120), 0, sg * Math.sin(A120)], LEN.CH));
        var j = hang(m, c2, 'H', [-Math.cos(A120), 0, sg * Math.sin(A120)], LEN.CH);
        m.rot.push(j);
      });
      m.lobes = [{ at: c1, ax: [0, 1, 0], turns: false }, { at: c2, ax: [0, 1, 0], turns: true }];
      m.torsion = 'ethene'; m.rest = 0;
      m.show.d = [['C=C', c1, c2], ['C–H', c1, h[0]]];
      m.show.a = [['H–C–H', h[0], c1, h[1]], ['H–C–C', h[0], c1, c2]];
      return finish(m);
    }

    function buildEthyne() {
      var m = newMol('ethyne', 'Ethyne', 'C₂H₂', 'sp');
      var c1 = atom(m, 'C', [-LEN.CtC / 2, 0, 0]), c2 = atom(m, 'C', [LEN.CtC / 2, 0, 0]);
      bond(m, c1, c2, 3, [0, 0, 1]);
      var h1 = hang(m, c1, 'H', [-1, 0, 0], LEN.CH);
      hang(m, c2, 'H', [1, 0, 0], LEN.CH);
      m.lobes = [{ at: c1, ax: [0, 1, 0] }, { at: c2, ax: [0, 1, 0] }, { at: c1, ax: [0, 0, 1], alt: true }, { at: c2, ax: [0, 0, 1], alt: true }];
      m.show.d = [['C≡C', c1, c2], ['C–H', c1, h1]];
      m.show.a = [['H–C–C', h1, c1, c2]];
      return finish(m);
    }

    // Benzene: a regular hexagon in the XZ plane. Its side equals its radius.
    function buildBenzene() {
      var m = newMol('benzene', 'Benzene', 'C₆H₆', 'sp²'), k, c = [], h = [];
      for (k = 0; k < 6; k++) c.push(atom(m, 'C', [LEN.CAr * Math.cos(k * TAU / 6), 0, LEN.CAr * Math.sin(k * TAU / 6)]));
      for (k = 0; k < 6; k++) {
        bond(m, c[k], c[(k + 1) % 6]);
        h.push(hang(m, c[k], 'H', [Math.cos(k * TAU / 6), 0, Math.sin(k * TAU / 6)], LEN.CH));
        m.lobes.push({ at: c[k], ax: [0, 1, 0] });
      }
      m.ring = true;
      m.show.d = [['C–C', c[0], c[1]], ['C–H', c[0], h[0]]];
      m.show.a = [['C–C–C', c[0], c[1], c[2]], ['H–C–C', h[1], c[1], c[2]]];
      return finish(m);
    }

    // Cyclohexane chair: tetrahedral angles and ring dihedrals of +60°, −60°, +60° close the ring exactly.
    function buildChair() {
      var m = newMol('chair', 'Cyclohexane, chair form', 'C₆H₁₂', 'sp³'), k, p = [];
      p[0] = [0, 0, 0];
      p[1] = [LEN.CC, 0, 0];
      p[2] = vadd(p[1], vmul([-Math.cos(TET), Math.sin(TET), 0], LEN.CC));
      for (k = 3; k < 6; k++) p[k] = nerf(p[k - 3], p[k - 2], p[k - 1], LEN.CC, TET, (k % 2 ? 1 : -1) * Math.PI / 3);
      // Turn the ring so that its axis is Y and carbon 1 lies in the YZ plane (a mirror plane of the chair).
      var cen = [0, 0, 0], nrm = [0, 0, 0];
      for (k = 0; k < 6; k++) cen = vadd(cen, vmul(p[k], 1 / 6));
      for (k = 0; k < 6; k++) { p[k] = vsub(p[k], cen); }
      for (k = 0; k < 6; k++) nrm = vadd(nrm, vcross(p[k], p[(k + 1) % 6]));
      var ey = vunit(nrm), ez = vunit(vsub(p[0], vmul(ey, vdot(p[0], ey)))), ex = vcross(ey, ez);
      var c = [];
      for (k = 0; k < 6; k++) c.push(atom(m, 'C', [vdot(p[k], ex), vdot(p[k], ey), vdot(p[k], ez)]));
      m.axial = [];
      for (k = 0; k < 6; k++) {
        bond(m, c[k], c[(k + 1) % 6]);
        // Two hydrogens per carbon: in the plane that bisects the ring angle, 109.47° apart.
        var u = vunit(vsub(m.xyz[c[(k + 5) % 6]], m.xyz[c[k]])), v = vunit(vsub(m.xyz[c[(k + 1) % 6]], m.xyz[c[k]]));
        var w = vunit(vmul(vadd(u, v), -1)), n = vunit(vcross(u, v));
        for (var sg = -1; sg <= 1; sg += 2) {
          var d = vadd(vmul(w, Math.cos(TET / 2)), vmul(n, sg * Math.sin(TET / 2)));
          var hi = hang(m, c[k], 'H', d, LEN.CH);
          if (Math.abs(d[1]) > 0.9) m.axial.push(hi);
        }
      }
      m.show.d = [['C–C', c[0], c[1]], ['C–H', c[0], 6]];
      m.show.a = [['C–C–C', c[0], c[1], c[2]], ['H–C–H', 6, c[0], 7]];
      m.dih = [c[0], c[1], c[2], c[3]];
      return finish(m);
    }

    // Present coordinates: the turning atoms go round the C–C axis by (twist − base) degrees.
    function pose(m, twistDeg, out) {
      var a = (twistDeg - m.base) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), i, j;
      for (i = 0; i < m.n * 3; i++) out[i] = m.pos[i];
      for (i = 0; i < m.rot.length; i++) {
        j = m.rot[i] * 3;
        var y = m.pos[j + 1] - m.axisY, z = m.pos[j + 2] - m.axisZ;
        out[j + 1] = m.axisY + y * ca - z * sa;
        out[j + 2] = m.axisZ + y * sa + z * ca;
      }
    }
    function at(P, i) { return [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; }
    function dist(P, i, j) { return vlen(vsub(at(P, i), at(P, j))); }
    function angle(P, i, j, k) {
      var u = vunit(vsub(at(P, i), at(P, j))), v = vunit(vsub(at(P, k), at(P, j)));
      return Math.acos(Math.max(-1, Math.min(1, vdot(u, v)))) * 180 / Math.PI;
    }
    function dihedral(P, i, j, k, l) {
      var b1 = vsub(at(P, j), at(P, i)), b2 = vunit(vsub(at(P, k), at(P, j))), b3 = vsub(at(P, l), at(P, k));
      var n1 = vcross(b1, b2), n2 = vcross(b2, b3);
      return Math.atan2(vdot(vcross(n1, n2), b2), vdot(n1, n2)) * 180 / Math.PI;
    }

    // Torsion energies in kJ/mol, angle in degrees.
    // Butane: the cosine series a₀ + a₁cos φ + a₂cos 2φ + a₃cos 3φ through the four given values.
    var BUT = (function () {
      var e = E_BUTANE, a2 = (e[0] + e[3] - e[1] - e[2]) / 3, a3 = (e[0] - e[3] - 2 * (e[1] - e[2])) / 6;
      return [(e[0] + e[3]) / 2 - a2, (e[0] - e[3]) / 2 - a3, a2, a3];
    })();
    function torsionE(kind, deg) {
      var x = deg * Math.PI / 180;
      if (kind === 'ethane') return E_ETHANE / 2 * (1 + Math.cos(3 * x));
      if (kind === 'butane') return BUT[0] + BUT[1] * Math.cos(x) + BUT[2] * Math.cos(2 * x) + BUT[3] * Math.cos(3 * x);
      if (kind === 'ethene') return E_PI / 2 * (1 - Math.cos(2 * x));
      return 0;
    }
    // Two-level Boltzmann share of anti against the two gauche forms.
    function antiShare(gap) { return 1 / (1 + 2 * Math.exp(-gap / RT)); }

    // Eigenvalues of a small symmetric matrix by Jacobi rotations (a is n×n, row-major, destroyed).
    function jacobi(a, n) {
      for (var sweep = 0; sweep < 60; sweep++) {
        var off = 0, p, q, k;
        for (p = 0; p < n; p++) for (q = p + 1; q < n; q++) off += a[p * n + q] * a[p * n + q];
        if (off < 1e-22) break;
        for (p = 0; p < n; p++) for (q = p + 1; q < n; q++) {
          var apq = a[p * n + q];
          if (Math.abs(apq) < 1e-300) continue;
          var th = (a[q * n + q] - a[p * n + p]) / (2 * apq);
          var t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
          for (k = 0; k < n; k++) {
            var akp = a[k * n + p], akq = a[k * n + q];
            a[k * n + p] = c * akp - s * akq; a[k * n + q] = s * akp + c * akq;
          }
          for (k = 0; k < n; k++) {
            var apk = a[p * n + k], aqk = a[q * n + k];
            a[p * n + k] = c * apk - s * aqk; a[q * n + k] = s * apk + c * aqk;
          }
        }
      }
      var ev = [];
      for (var i = 0; i < n; i++) ev.push(a[i * n + i]);
      return ev.sort(function (x, y) { return y - x; });
    }
    // Hückel levels of a ring of n p orbitals as x in E = α + xβ, lowest energy (largest x) first.
    function huckelRing(n) {
      var a = new Float64Array(n * n);
      for (var j = 0; j < n; j++) { a[j * n + (j + 1) % n] = 1; a[((j + 1) % n) * n + j] = 1; }
      return jacobi(a, n);
    }
    // Fill ne electrons two per level from the bottom; returns the total as a multiple of β (the α part is ne·α).
    function fillPi(xs, ne) {
      var tot = 0;
      for (var i = 0; i < xs.length && ne > 0; i++) { var k = Math.min(2, ne); tot += k * xs[i]; ne -= k; }
      return tot;
    }

    // How far two sets of atoms are from lying on each other: every atom looks for the nearest atom of its own element.
    function misfit(els, A, B, n) {
      var worst = 0;
      for (var pass = 0; pass < 2; pass++) {
        var P = pass ? B : A, Q = pass ? A : B, sum = 0;
        for (var i = 0; i < n; i++) {
          var best = Infinity;
          for (var j = 0; j < n; j++) {
            if (els[j] !== els[i]) continue;
            var dx = P[i * 3] - Q[j * 3], dy = P[i * 3 + 1] - Q[j * 3 + 1], dz = P[i * 3 + 2] - Q[j * 3 + 2];
            var d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < best) best = d2;
          }
          sum += best;
        }
        worst = Math.max(worst, Math.sqrt(sum / n));
      }
      return worst;
    }
    // The mirror copy (x → −x), then turned by tau degrees about the vertical axis.
    function mirrorPose(P, n, tauDeg, out) {
      var a = tauDeg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
      for (var i = 0; i < n; i++) {
        var x = -P[i * 3], z = P[i * 3 + 2];
        out[i * 3] = x * ca + z * sa; out[i * 3 + 1] = P[i * 3 + 1]; out[i * 3 + 2] = -x * sa + z * ca;
      }
    }
    // Smallest misfit between a shape and its mirror image over every way of turning and shifting it, in pm.
    // With every atom different (CHFClBr) the pairing is forced and Horn's closed form gives the exact minimum.
    // Otherwise it tries every turn that carries two chosen atoms onto atoms of their own kind: exact when the answer is zero.
    function mirrorBest(els, P, n) {
      var A = new Float64Array(n * 3), B = new Float64Array(n * 3), T = new Float64Array(n * 3), c = [0, 0, 0], i, j, k, l;
      for (i = 0; i < n; i++) for (k = 0; k < 3; k++) c[k] += P[i * 3 + k] / n;
      for (i = 0; i < n; i++) for (k = 0; k < 3; k++) { A[i * 3 + k] = P[i * 3 + k] - c[k]; B[i * 3 + k] = (k ? 1 : -1) * A[i * 3 + k]; }
      var unique = true;
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) if (els[i] === els[j]) unique = false;
      if (unique) {
        var S = [0, 0, 0, 0, 0, 0, 0, 0, 0], ga = 0;
        for (i = 0; i < n; i++) for (k = 0; k < 3; k++) {
          ga += A[i * 3 + k] * A[i * 3 + k] + B[i * 3 + k] * B[i * 3 + k];
          for (l = 0; l < 3; l++) S[k * 3 + l] += B[i * 3 + k] * A[i * 3 + l];
        }
        var K = new Float64Array([
          S[0] + S[4] + S[8], S[5] - S[7], S[6] - S[2], S[1] - S[3],
          S[5] - S[7], S[0] - S[4] - S[8], S[1] + S[3], S[2] + S[6],
          S[6] - S[2], S[1] + S[3], -S[0] + S[4] - S[8], S[5] + S[7],
          S[1] - S[3], S[2] + S[6], S[5] + S[7], -S[0] - S[4] + S[8]]);
        return Math.sqrt(Math.max(0, (ga - 2 * jacobi(K, 4)[0]) / n));
      }
      var i0 = 0, j0 = -1, big = 0, far = 0;
      for (i = 0; i < n; i++) { var r = vlen(at(A, i)); if (r > far) { far = r; i0 = i; } }
      for (j = 0; j < n; j++) { var cr = vlen(vcross(at(A, i0), at(A, j))); if (cr > big) { big = cr; j0 = j; } }
      if (far < 1e-6) return 0;
      var a1 = vunit(at(A, i0)), best = Infinity;
      function frame(e1, v) {
        var e2 = vunit(vsub(v, vmul(e1, vdot(v, e1))));
        return [e1, e2, vcross(e1, e2)];
      }
      function tryTurn(FA, FB) {
        for (var q = 0; q < n; q++) {
          var b = at(B, q), x = [vdot(b, FB[0]), vdot(b, FB[1]), vdot(b, FB[2])];
          for (var d = 0; d < 3; d++) T[q * 3 + d] = x[0] * FA[0][d] + x[1] * FA[1][d] + x[2] * FA[2][d];
        }
        best = Math.min(best, misfit(els, A, T, n));
      }
      var linear = big < 1e-3 * far * far;
      var side = linear ? (Math.abs(a1[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]) : at(A, j0);
      var FA = frame(a1, side);
      for (k = 0; k < n; k++) {
        if (els[k] !== els[i0] || Math.abs(vlen(at(B, k)) - far) > 0.5) continue;
        var b1 = vunit(at(B, k));
        if (linear) { tryTurn(FA, frame(b1, Math.abs(b1[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])); continue; }
        for (l = 0; l < n; l++) {
          if (l === k || els[l] !== els[j0]) continue;
          if (Math.abs(vlen(at(B, l)) - vlen(at(A, j0))) > 0.5) continue;
          if (Math.abs(vdot(at(B, k), at(B, l)) - vdot(at(A, i0), at(A, j0))) > far * 1.0) continue;
          if (vlen(vcross(b1, at(B, l))) < 1e-6) continue;
          tryTurn(FA, frame(b1, at(B, l)));
        }
      }
      return best === Infinity ? misfit(els, A, B, n) : best;
    }
    // <<< core37

    var CY = 3.7, TILT = 0.42, SEP = 2.6;        // m: height of the viewer, its lean toward the camera, half the gap in mirror mode
    var MAXA = 18, MAXS = 24, MAXL = 12;        // most atoms, sticks and π lobes in one molecule
    var LOBE_OFF = 54, LOBE_L = 44, LOBE_W = 27; // pm: how a p lobe is drawn
    var G0 = 0.6, GH = 2.8, G_MAX = 20;         // energy gauge: height of zero, length, top of the scale in kJ/mol
    var BOND = 0xaab3cc, AXIAL = 0x9fdcf7;
    // Drawn radius in pm (well under the true size, so the bonds show) and colour.
    var EL = {
      C: { r: 34, col: 0x56607e }, H: { r: 23, col: 0xf2f4f8 }, F: { r: 30, col: 0xb6e86b },
      Cl: { r: 40, col: 0x3fd66b }, Br: { r: 45, col: 0xc0563a }
    };
    var MOLS = {
      methane: buildMethane(false), ethane: buildEthane(), butane: buildButane(), ethene: buildEthene(),
      ethyne: buildEthyne(), benzene: buildBenzene(), chair: buildChair(), chfclbr: buildMethane(true)
    };
    var HINT = {
      methane: 'four equal bonds, 109.5° apart',
      ethyne: 'straight: one σ bond and two π bonds, at right angles to each other',
      benzene: 'six π electrons shared round the ring',
      chair: 'every bond staggered. Pale blue: the six axial hydrogens',
      chfclbr: 'four different groups on one carbon'
    };
    var EACH = { 'sp³': '4 σ bonds each', 'sp²': '3 σ bonds and 1 π bond each', 'sp': '2 σ bonds and 2 π bonds each' };
    Object.keys(MOLS).forEach(function (k) {
      var m = MOLS[k];
      m.S0 = Math.min(0.012, 2.25 / (m.far + 45));         // scene metres per pm, so that every molecule and its copy fit
      m.nC = m.els.filter(function (e) { return e === 'C'; }).length;
    });
    var HUCKEL = huckelRing(6);                 // 2, 1, 1, −1, −1, −2 from the 6×6 matrix

    var controls = [
      { key: 'mol', label: 'Molecule', lvl: 1, type: 'select', value: 'butane', options: [
        { value: 'methane', label: 'Methane CH₄' }, { value: 'ethane', label: 'Ethane C₂H₆' },
        { value: 'butane', label: 'Butane C₄H₁₀' }, { value: 'ethene', label: 'Ethene C₂H₄' },
        { value: 'ethyne', label: 'Ethyne C₂H₂' }, { value: 'benzene', label: 'Benzene C₆H₆' },
        { value: 'chair', label: 'Cyclohexane (chair)' }, { value: 'chfclbr', label: 'A handed molecule: CHFClBr' }] },
      { key: 'twist', label: 'Twist about the C–C bond', plain: 'Twist one end', lvl: 1, min: 0, max: 360, step: 1, value: 0, unit: '°' },
      { key: 'pi', label: 'Show the π orbitals', plain: 'Show the shared electron clouds', lvl: 2, type: 'toggle', value: false },
      { key: 'mirror', label: 'Mirror image beside it', lvl: 1, type: 'toggle', value: false }
    ];

    var s = { mol: null, twist: NaN, pi: null, mirror: null, m: MOLS.butane, phi: 0, tau: 0, E: 0, ov: 1, strain: false,
      showPi: false, best: 0, mis: 0, geo: '', form: '', ang: 0, T: 0, cT: 1, sT: 0 };
    var P = new Float64Array(MAXA * 3), Q = new Float64Array(MAXA * 3);
    var DQ = new Float64Array(MAXA * 3), dpoolH = [], dpoolT = [], dpoolM = [];      // scratch and row pools for data()
    var cvX = new Float64Array(181), cvV = new Float64Array(181), cvP = new Float64Array(181), oneX = [0], oneY = [0];
    var tiltG, spinG, atoms, sticks, ghost, lobes, cloud = [], aro = [], plate, plateFrame, lblOrig, lblCopy;
    var nameLab, stateLab, bar, capL, capR, barLab, legend = {}, needle, dialLab, gauge, bead, gaugeLab;
    var Y_UP = new THREE.Vector3(0, 1, 0), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), sc = new THREE.Vector3();
    var q1 = new THREE.Quaternion(), qI = new THREE.Quaternion(), m4 = new THREE.Matrix4();
    var tint = new THREE.Color(), cCoral = new THREE.Color(C.coral), tv = [0, 0, 0];
    var hillCurve = [], hillKind = null;
    for (var hk = 0; hk < 91; hk++) hillCurve.push([0, 0]);
    var hillOut = { curve: hillCurve, ball: 0, level: undefined, note: '' };

    // Mirror data for a molecule in its resting shape: is it handed, and where does a turn about the vertical fit best?
    function mirrorInfo(m) {
      if (m.mir) return m.mir;
      var n = m.n, A = new Float64Array(n * 3), B = new Float64Array(n * 3), lo = Infinity, at = 0;
      pose(m, m.rest, A);
      for (var t = 0; t < 720; t++) {
        mirrorPose(A, n, t / 2, B);
        var f = misfit(m.els, A, B, n);
        if (f < lo - 1e-6) { lo = f; at = t / 2; }
      }
      var best = mirrorBest(m.els, A, n);
      m.mir = { best: best, handed: best > 1, axisLow: lo, axisAt: at };
      return m.mir;
    }
    // A vector of the mirror copy: x → −x, then the turn about the vertical.
    function mirV(x, y, z) {
      tv[0] = -x * s.cT + z * s.sT; tv[1] = y; tv[2] = x * s.sT + z * s.cT;
    }

    function putBall(mesh, idx, x, y, z, r, hex, dim) {
      m4.compose(v1.set(x, y, z), qI, sc.set(r, r, r));
      mesh.setMatrixAt(idx, m4);
      tint.setHex(hex);
      if (dim !== undefined) tint.multiplyScalar(dim);
      mesh.setColorAt(idx, tint);
    }
    function putRod(mesh, idx, ax, ay, az, bx, by, bz, r) {
      var dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      q1.setFromUnitVectors(Y_UP, v2.set(dx / len, dy / len, dz / len));
      m4.compose(v1.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q1, sc.set(r, len, r));
      mesh.setMatrixAt(idx, m4);
    }
    // One molecule into the instance buffers: atoms from a0, sticks from s0, lobes from l0. Returns [sticks, lobes] used.
    function drawSet(X, ox, a0, s0, l0, copy) {
      var m = s.m, n = m.n, S = m.S, i, k, q, ns = 0, nl = 0;
      for (i = 0; i < n; i++) {
        var e = EL[m.els[i]];
        putBall(atoms, a0 + i, ox + S * X[i * 3], S * X[i * 3 + 1], S * X[i * 3 + 2], S * e.r,
          m.axial && m.axial.indexOf(i) >= 0 ? AXIAL : e.col);
      }
      for (k = 0; k < m.bonds.length; k++) {
        var b = m.bonds[k], o = b.order, step = o === 2 ? 22 : o === 3 ? 15 : 0;
        if (copy) mirV(b.perp[0], b.perp[1], b.perp[2]);
        else { tv[0] = b.perp[0]; tv[1] = b.perp[1]; tv[2] = b.perp[2]; }
        for (q = 0; q < o; q++) {
          var off = (q - (o - 1) / 2) * step * S, hx = tv[0] * off + ox, hy = tv[1] * off, hz = tv[2] * off;
          putRod(sticks, s0 + ns, hx + S * X[b.i * 3], hy + S * X[b.i * 3 + 1], hz + S * X[b.i * 3 + 2],
            hx + S * X[b.j * 3], hy + S * X[b.j * 3 + 1], hz + S * X[b.j * 3 + 2], S * (o === 1 ? 7 : 5.5));
          tint.setHex(BOND);
          if (s.strain && o === 2 && q === 1) tint.lerp(cCoral, 1 - s.ov).multiplyScalar(0.35 + 0.65 * s.ov);   // the π half of the double bond fades
          sticks.setColorAt(s0 + ns, tint);
          ns++;
        }
      }
      if (s.showPi) {
        var a = (s.phi - m.base) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), dim = 0.35 + 0.65 * s.ov;
        for (k = 0; k < m.lobes.length; k++) {
          var L = m.lobes[k], ax = L.ax[0], ay = L.ax[1], az = L.ax[2];
          if (L.turns) { var y0 = ay; ay = y0 * ca - az * sa; az = y0 * sa + az * ca; }
          if (copy) { mirV(ax, ay, az); ax = tv[0]; ay = tv[1]; az = tv[2]; }
          q1.setFromUnitVectors(Y_UP, v2.set(ax, ay, az));
          for (q = -1; q <= 1; q += 2) {
            m4.compose(v1.set(ox + S * (X[L.at * 3] + q * LOBE_OFF * ax), S * (X[L.at * 3 + 1] + q * LOBE_OFF * ay),
              S * (X[L.at * 3 + 2] + q * LOBE_OFF * az)), q1, sc.set(S * LOBE_W, S * LOBE_L, S * LOBE_W));
            lobes.setMatrixAt(l0 + nl, m4);
            // Blue and red mark the two signs of the wave. Ethyne's second π bond gets its own pair of colours.
            lobes.setColorAt(l0 + nl, tint.setHex(L.alt ? (q > 0 ? C.violet : C.amber) : (q > 0 ? C.sky : C.coral)).multiplyScalar(dim));
            nl++;
          }
        }
      }
      return [ns, nl];
    }

    function formText() {
      var m = s.m, f = Math.round(s.phi) % 360;
      if (s.mirror) return 'the slider now turns the mirror copy: ' + fmt(s.tau, 0) + '°';
      if (m.torsion === 'ethane') return f % 120 === 0 ? 'eclipsed: every C–H faces another' : f % 120 === 60 ? 'staggered: the lowest shape' : 'between staggered and eclipsed';
      if (m.torsion === 'butane') {
        return f === 0 ? 'anti: the lowest shape' : f === 120 || f === 240 ? 'gauche' : f === 60 || f === 300 ? 'eclipsed: H against CH₃'
          : f === 180 ? 'syn: CH₃ against CH₃, the highest shape' : 'between two named shapes';
      }
      if (m.torsion === 'ethene') {
        return !s.strain ? 'flat and locked: the π bond holds it' : s.ov < 0.02 ? 'π bond broken: the two p orbitals no longer overlap'
          : s.ov > 0.995 ? 'forced a little: the π bond resists'
          : 'forced: only ' + fmt(100 * s.ov, 0) + ' % of the π overlap is left';
      }
      return HINT[m.key] || '';
    }
    function shortForm() {
      var m = s.m, f = Math.round(s.phi) % 360;
      if (m.torsion === 'ethane') return f % 120 === 0 ? 'eclipsed' : f % 120 === 60 ? 'staggered' : '';
      if (m.torsion === 'butane') return f === 0 ? 'anti' : f === 120 || f === 240 ? 'gauche' : f === 60 || f === 300 ? 'eclipsed' : f === 180 ? 'syn' : '';
      if (m.torsion === 'ethene') return !s.strain ? 'flat' : s.ov < 0.02 ? 'π bond broken' : 'π bond strained';
      return '';
    }
    // Lengths and angles measured on the model as drawn.
    function geoText(m) {
      var d = m.show.d.map(function (e) { return e[0] + ' ' + fmt(dist(P, e[1], e[2]), 0); }).join(', ') + ' pm';
      var a = m.show.a.map(function (e) { return e[0] + ' ' + fmt(angle(P, e[1], e[2], e[3]), 1) + '°'; }).join(', ');
      return d + '; ' + a;
    }

    function configure(p) {
      var m = MOLS[p.mol] || MOLS.butane, mirror = !!p.mirror, tw = clamp(Number(p.twist) || 0, 0, 360);
      var n = m.n, S = m.S = m.S0 * (mirror ? 1 : 1.2), D = mirror ? SEP : 0, i;   // alone, the molecule is drawn a little larger
      s.mol = p.mol; s.twist = p.twist; s.pi = !!p.pi; s.mirror = mirror; s.m = m;
      // With the mirror on, the slider turns the copy and the molecule rests in its lowest shape.
      s.phi = m.torsion ? (mirror ? m.rest : tw) : 0;
      s.tau = mirror ? tw : 0;
      s.cT = Math.cos(s.tau * Math.PI / 180); s.sT = Math.sin(s.tau * Math.PI / 180);
      pose(m, s.phi, P);
      s.E = m.torsion ? torsionE(m.torsion, s.phi) : 0;
      s.ov = m.torsion === 'ethene' ? Math.abs(Math.cos(s.phi * Math.PI / 180)) : 1;
      s.strain = m.torsion === 'ethene' && s.ov < 0.99996;
      s.showPi = (s.pi || s.strain) && m.lobes.length > 0;
      s.best = mirrorBest(m.els, P, n);
      s.geo = geoText(m);
      s.form = shortForm();

      var used = drawSet(P, -D, 0, 0, 0, false), ns = used[0], nl = used[1];
      if (mirror) {
        mirrorPose(P, n, s.tau, Q);
        s.mis = misfit(m.els, P, Q, n);
        drawSet(Q, D, n, ns, nl, true);
        for (i = 0; i < n; i++) {
          var e = EL[m.els[i]];
          putBall(ghost, i, -D + S * Q[i * 3], S * Q[i * 3 + 1], S * Q[i * 3 + 2], S * e.r * 1.18, e.col);
        }
      } else s.mis = 0;
      atoms.count = mirror ? 2 * n : n;
      sticks.count = mirror ? 2 * ns : ns;
      lobes.count = mirror ? 2 * nl : nl;
      lobes.visible = nl > 0;
      ghost.count = mirror ? n : 0;
      ghost.visible = mirror;
      [atoms, sticks, lobes, ghost].forEach(function (o) {
        o.instanceMatrix.needsUpdate = true;
        if (o.instanceColor) o.instanceColor.needsUpdate = true;
      });

      // Benzene: the ring drawn inside the hexagon, and the two rings of shared π charge.
      for (i = 0; i < 2; i++) {
        var on = m.ring && (i === 0 || mirror), x = i === 0 ? -D : D;
        aro[i].visible = on;
        aro[i].position.set(x, 0, 0);
        aro[i].scale.setScalar(S * (LEN.CAr * Math.cos(TAU / 12) - 36));
        for (var k = 0; k < 2; k++) {
          var cl = cloud[i * 2 + k];
          cl.visible = on && s.pi;
          cl.position.set(x, (k ? -1 : 1) * S * LOBE_OFF, 0);
          cl.scale.setScalar(S * LEN.CAr);
        }
      }
      plate.visible = plateFrame.visible = lblOrig.visible = lblCopy.visible = mirror;

      // Labels, scale bar, legend, dial, gauge.
      setText(nameLab, m.name + ' ' + m.formula + ': ' + m.hyb + ' carbon' + (m.nC > 1 ? 's' : ''));
      setText(stateLab, formText());
      var len = 100 * S;
      bar.scale.x = len;
      capL.position.x = -len / 2; capR.position.x = len / 2;
      legend.F.visible = legend.Cl.visible = legend.Br.visible = m.key === 'chfclbr';
      var shown = mirror ? s.tau : s.phi;
      needle.rotation.z = -shown * Math.PI / 180;
      setText(dialLab, mirror ? 'copy turned ' + fmt(s.tau, 0) + '°' : m.torsion ? 'twist ' + fmt(s.phi, 0) + '°' : 'no twist here');
      gauge.visible = !!m.torsion && !mirror;
      bead.position.y = G0 + clamp(s.E, 0, G_MAX) / G_MAX * GH;
      gaugeLab.position.y = bead.position.y;
      setText(gaugeLab, fmt(s.E, 1) + (s.E > G_MAX ? ' ↑' : ''));
    }

    function turn() {
      // Alone, the molecule turns slowly. With its mirror copy the pair rocks, so that both stay in view.
      spinG.rotation.y = s.mirror ? 0.45 * Math.sin(0.35 * s.T) : s.ang;
    }
    function changed(p) { return p.mol !== s.mol || p.twist !== s.twist || !!p.pi !== s.pi || !!p.mirror !== s.mirror; }

    // ── panel drawings ──
    function drawTorsion(ctx, w, h) {
      var kind = s.m.torsion, ymax = kind === 'ethene' ? 300 : kind === 'butane' ? 22 : 14, i, pmax = 0;
      var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 360, ymin: 0, ymax: ymax, xLabel: 'twist angle (°)', yLabel: 'energy (kJ/mol)', xTicks: 6, yTicks: 4 });
      for (i = 0; i <= 180; i++) {
        cvX[i] = 2 * i;
        cvV[i] = torsionE(kind, 2 * i);
        cvP[i] = Math.exp(-cvV[i] / RT);
        if (cvP[i] > pmax) pmax = cvP[i];
      }
      for (i = 0; i <= 180; i++) cvP[i] *= 0.9 * ymax / pmax;
      PW.plotLine(ctx, ax, cvX, cvP, rgba(C.amber, 0.85), 1.4);
      stroke(ctx, ax.x0, ax.Y(RT), ax.x1, ax.Y(RT), css(C.mint), 1, [4, 3]);
      PW.plotLine(ctx, ax, cvX, cvV, css(C.sky), 2);
      oneX[0] = s.phi; oneY[0] = Math.min(s.E, ymax);
      PW.plotDots(ctx, ax, oneX, oneY, css(C.white), 4);
      note(ctx, 'RT = ' + fmt(RT, 2) + ' kJ/mol at 298 K', ax.x1 - 5, ax.Y(RT) - 4, css(C.mint), 'right');
      note(ctx, 'energy', ax.x0 + 5, ax.y0 + 12, css(C.sky));
      note(ctx, 'share of molecules ∝ e^(−V/RT), scaled', ax.x0 + 46, ax.y0 + 12, css(C.amber));
      if (kind === 'butane') {
        var pa = antiShare(E_BUTANE[2]);
        note(ctx, 'anti ' + fmt(100 * pa, 0) + ' %', ax.X(0) + 5, ax.Y(ymax * 0.62), css(C.amber));
        note(ctx, 'gauche ' + fmt(50 * (1 - pa), 0) + ' %', ax.X(120), ax.Y(ymax * 0.36), css(C.amber), 'center');
        note(ctx, 'gauche ' + fmt(50 * (1 - pa), 0) + ' %', ax.X(240), ax.Y(ymax * 0.36), css(C.amber), 'center');
      }
    }
    function levelName(x) {
      var k = Math.round(x);
      return 'α ' + (k > 0 ? '+ ' : '− ') + (Math.abs(k) === 1 ? '' : Math.abs(k)) + 'β';
    }
    // One energy level: a bar, and up to two electrons on it.
    function levelBar(ctx, x, y, ne) {
      stroke(ctx, x - 13, y, x + 13, y, css(C.paper), 2);
      for (var e = 0; e < ne; e++) {
        var ex = x + (e ? 4 : -4), up = e ? 1 : -1;
        stroke(ctx, ex, y - 7, ex, y + 7, css(C.amber), 1.5);
        stroke(ctx, ex, y + 7 * up, ex - 2.5, y + 3 * up, css(C.amber), 1.5);
        stroke(ctx, ex, y + 7 * up, ex + 2.5, y + 3 * up, css(C.amber), 1.5);
      }
    }
    function drawHuckel(ctx, w, h) {
      var mid = h * 0.49, u = (h - 70) / 4, xa = w * 0.43, xb = w * 0.8, i, left = 6, ne = 6;
      function Y(x) { return mid + x * u; }             // β is negative: a larger x lies lower
      stroke(ctx, 58, Y(0), w - 8, Y(0), rgba(C.steel, 0.7), 1, [4, 3]);
      note(ctx, 'α', 50, Y(0) + 4, css(C.steel), 'right');
      note(ctx, 'energy ↑', 6, 14, css(C.steel));
      note(ctx, 'benzene ring', xa, 14, css(C.sky), 'center');
      note(ctx, 'three separate C=C', xb, 14, css(C.steel), 'center');
      // Group equal eigenvalues, lowest energy first, and fill two electrons per level.
      for (i = 0; i < HUCKEL.length;) {
        var j = i;
        while (j < HUCKEL.length && Math.abs(HUCKEL[j] - HUCKEL[i]) < 1e-6) j++;
        var g = j - i, y = Y(HUCKEL[i]);
        for (var q = 0; q < g; q++) {
          var k = Math.min(2, ne);
          levelBar(ctx, xa + (q - (g - 1) / 2) * 36, y, k);
          ne -= k;
        }
        note(ctx, levelName(HUCKEL[i]), 50, y + 4, css(C.paper), 'right');
        i = j;
      }
      for (i = -1; i <= 1; i++) { levelBar(ctx, xb + i * 30, Y(1), 2); levelBar(ctx, xb + i * 30, Y(-1), 0); }
      var tot = fillPi(HUCKEL, 6);
      note(ctx, '6α + ' + fmt(tot, 0) + 'β', xa, h - left - 14, css(C.sky), 'center');
      note(ctx, '6α + 6β', xb, h - left - 14, css(C.steel), 'center');
      note(ctx, 'The ring lies ' + fmt(tot - 6, 0) + 'β lower: the delocalisation energy', w / 2, h - left, css(C.amber), 'center');
    }
    function drawHybrids(ctx, w, h) {
      var cols = [
        { name: 'sp³', n: 3, dirs: [0, 109.47, -109.47], extra: 'short', bonds: '4 σ bonds', eg: 'methane, ethane' },
        { name: 'sp²', n: 2, dirs: [0, 120, -120], extra: 'p', bonds: '3 σ + 1 π', eg: 'ethene, benzene' },
        { name: 'sp', n: 1, dirs: [90, -90], extra: 'pp', bonds: '2 σ + 2 π', eg: 'ethyne' }];
      var cy = h * 0.4, L = Math.min(30, h * 0.17);
      cols.forEach(function (c, i) {
        var cx = w * (i + 0.5) / 3, on = c.name === s.m.hyb, col = on ? css(C.amber) : css(C.steel);
        if (on) {
          ctx.save();
          ctx.strokeStyle = rgba(C.amber, 0.6);
          ctx.lineWidth = 1;
          ctx.strokeRect(cx - w / 6 + 5, 4, w / 3 - 10, h - 8);
          ctx.restore();
        }
        note(ctx, c.name, cx, 18, col, 'center', '600 13px "Inter", system-ui, sans-serif');
        c.dirs.forEach(function (deg) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(deg * Math.PI / 180);
          ctx.fillStyle = rgba(on ? C.sky : C.steel, 0.75);
          ctx.beginPath();
          ctx.ellipse(0, -L * 0.55, L * 0.2, L * 0.5, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        });
        if (c.extra === 'short') {           // the fourth sp³ lobe points at the viewer
          ctx.fillStyle = rgba(on ? C.sky : C.steel, 0.95);
          ctx.beginPath();
          ctx.ellipse(cx, cy + L * 0.16, L * 0.24, L * 0.24, 0, 0, TAU);
          ctx.fill();
        } else {                             // unhybridised p orbitals, left over for π bonds
          ctx.save();
          ctx.strokeStyle = rgba(C.coral, 0.9);
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(cx, cy, L * 0.2, 0, TAU);
          if (c.extra === 'pp') { ctx.moveTo(cx, cy - L * 0.95); ctx.lineTo(cx, cy + L * 0.95); }
          ctx.stroke();
          ctx.restore();
        }
        dot(ctx, cx, cy, 2.5, css(C.paper));
        var th = Math.acos(-1 / c.n) * 180 / Math.PI;
        note(ctx, fmt(th, Math.abs(th - Math.round(th)) < 0.01 ? 0 : 1) + '° apart', cx, cy + L * 1.25 + 12, col, 'center');
        note(ctx, c.bonds, cx, cy + L * 1.25 + 26, col, 'center');
        note(ctx, c.eg, cx, cy + L * 1.25 + 40, css(C.steel), 'center', '10px "Inter", system-ui, sans-serif');
      });
      note(ctx, 'red: p orbitals left for π bonds', w / 2, h - 3, css(C.coral), 'center', '10px "Inter", system-ui, sans-serif');
    }

    PW.addStation({
      n: 37,
      title: 'Carbon',
      tagline: 'Four bonds, endless shapes',
      hook: 'Why does one molecule twist freely while another is locked stiff?',
      quest: [
        { ask: 'Twist one end of the butane until you find its hardest, highest-energy position.',
          done: function () { return s.m.torsion === 'butane' && !s.mirror && s.E > 18; },
          win: 'Even at its worst, twisting butane costs little. Room warmth alone keeps it spinning.' },
        { ask: 'Now pick Ethene and twist it a quarter turn.',
          done: function () { return s.m.torsion === 'ethene' && !s.mirror && s.E > 200; },
          win: 'A double bond is locked: twisting breaks one of its two bonds, at over ten times the cost.' }
      ],
      bet: { options: ['The stiff one is heavier', 'The stiff one is longer', 'It has a double bond'], right: 2,
        miss: 'Many expect size or weight to decide. Small ethene is the stiff one: twisting it means breaking one of its two bonds.' },
      notYet: 'Link thousands of carbons into one long chain and it behaves like a spring. Nothing here says why.',
      notYetAt: 38,
      tasks: [
        // Boundary: how far the energy that takes butane right round (its syn top, 19.0 kJ/mol) can turn ethene.
        // 135·(1 − cos 2φ): 18.1 kJ/mol at 15°, 20.5 at 16° (run output), so 15° on the slider's 1° grid, and by
        // symmetry 165°, 195° and 345° (ethene is flat at 0° and at 180°). No prediction on this island: nothing
        // runs, and the energies are fixed cosine formulas with no round-factor scaling to reason from.
        { text: 'Set Molecule to Ethene. With Twist about the C–C bond, find the largest twist away from flat that costs no more than butane\'s worst, 19.0 kJ/mol.',
          done: function () {
            var top = torsionE('butane', 180);
            return s.m.torsion === 'ethene' && !s.mirror && s.strain && s.E <= top &&
              Math.max(torsionE('ethene', s.phi - 1), torsionE('ethene', s.phi + 1)) > top;
          },
          hint: 'The Torsion energy row gives the cost of the twist on show. Ethene is flat at 0° and again at 180°.',
          // The one way to be stuck without seeing why: with the mirror on, the slider turns the copy.
          none: function () { return s.m.torsion === 'ethene' && s.mirror ? 'With Mirror image beside it on, the slider turns the copy, not the molecule. Switch it off.' : null; },
          at: { mol: 'ethene', twist: 15, mirror: false },
          say: 'About 15°. The energy that swings butane right round only rocks ethene a little either side of flat.' }
      ],
      // Anchors: ethane 12.0 kJ/mol at 0° (its top), ethene 270.0 at 90°, both on the Torsion energy row.
      why: { q: 'Turning ethane costs 12 kJ/mol at most. A quarter turn of ethene costs 270 and breaks one of its two bonds. Why does turning break a bond in ethene only?',
        options: ['Ethane\'s bond is weaker, so it gives way more easily', 'Ethene\'s second bond lies beside the axis, not along it', 'Two bonds grip like two nails; one alone lets things swivel'],
        answer: 1,
        because: [
          'No. Nothing gives way in ethane: its bond lies along the axis and stays whole at every angle. The 12 kJ/mol is C–H bonds passing each other.',
          'Yes. A bond along the axis looks the same from every side. The π bond is two p orbitals side by side: turn one end and they part.',
          'A fair picture, but it hides the reason: the second nail must sit off the axis. That is the π bond, made of p orbitals side by side.'
        ] },
      level: 'Second-year university',
      law: 'spⁿ hybrids: cos θ = −1/n',
      text: 'Carbon makes four bonds. Round a single bond the ends turn freely, and the molecule settles into its lowest shapes. A double bond is locked: turning it would break the π bond. A ring can share its π electrons. Four different groups on one carbon give two mirror-image molecules that never fit over each other.',
      controls: controls,
      build: function (g) {
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.12 }), steel = PW.mat(C.steel, { metal: 0.5, rough: 0.4 });
        var i, flat;

        // Plinth and a short glass post under the floating molecule.
        var plinth = cyl(2.5, 2.7, 0.2, PW.mat(C.ink, { rough: 0.9 }), 40);
        plinth.position.set(0, 0.1, 0);
        var glowGeo = new THREE.TorusGeometry(2.5, 0.025, 8, 64);
        glowGeo.rotateX(Math.PI / 2);
        var glow = new THREE.Mesh(glowGeo, basic(C.mint));
        glow.position.set(0, 0.21, 0);
        var post = cyl(0.035, 0.07, 0.6, PW.mat(C.sky, { opacity: 0.35, rough: 0.2 }), 12);
        post.position.set(0, 0.5, 0);
        g.add(plinth, glow, post);

        // The viewer: leaning toward the camera, turning about its own vertical.
        tiltG = new THREE.Group();
        tiltG.position.set(0, CY, 0);
        tiltG.rotation.x = TILT;
        spinG = new THREE.Group();
        tiltG.add(spinG);
        g.add(tiltG);
        var solid = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.05 });
        atoms = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), solid, MAXA * 2);
        sticks = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), solid, MAXS * 2);
        ghost = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, transparent: true, opacity: 0.3, depthWrite: false }), MAXA);
        lobes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, transparent: true, opacity: 0.45, depthWrite: false }), MAXL * 2);
        [atoms, sticks, ghost, lobes].forEach(function (o) {
          // Give every instance a colour now, so that the colour buffer exists before the first frame.
          for (var k = 0; k < o.instanceMatrix.count; k++) { o.setMatrixAt(k, m4.identity()); o.setColorAt(k, tint.setHex(0xffffff)); }
          o.count = 0;
          o.frustumCulled = false;
          spinG.add(o);
        });
        var cloudGeo = new THREE.TorusGeometry(1, 0.16, 10, 48), aroGeo = new THREE.TorusGeometry(1, 0.05, 8, 48);
        cloudGeo.rotateX(Math.PI / 2);
        aroGeo.rotateX(Math.PI / 2);
        var cloudMat = [PW.mat(C.sky, { opacity: 0.3, emissive: 0.3 }), PW.mat(C.coral, { opacity: 0.3, emissive: 0.3 })];
        cloudMat[0].depthWrite = cloudMat[1].depthWrite = false;
        for (i = 0; i < 4; i++) { cloud[i] = new THREE.Mesh(cloudGeo, cloudMat[i % 2]); cloud[i].visible = false; spinG.add(cloud[i]); }
        for (i = 0; i < 2; i++) { aro[i] = new THREE.Mesh(aroGeo, basic(C.amber)); aro[i].visible = false; spinG.add(aro[i]); }

        // The mirror: a faint sheet between the molecule and its copy.
        var plateGeo = new THREE.PlaneGeometry(4.8, 4.8);
        plateGeo.rotateY(Math.PI / 2);
        plate = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({ color: C.sky, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
        plateFrame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, -2.4, -2.4), new THREE.Vector3(0, 2.4, -2.4), new THREE.Vector3(0, 2.4, 2.4), new THREE.Vector3(0, -2.4, 2.4)]),
          new THREE.LineBasicMaterial({ color: C.sky, transparent: true, opacity: 0.5 }));
        lblOrig = place(PW.label('molecule', { h: 0.24, color: css(C.steel) }), -SEP, -2.65, 0);
        lblCopy = place(PW.label('mirror image', { h: 0.24, color: css(C.steel) }), SEP, -2.65, 0);
        spinG.add(plate, plateFrame, lblOrig, lblCopy);

        nameLab = place(PW.label('', { h: 0.36 }), 0, 7.35, 0);
        stateLab = place(PW.label('', { h: 0.26, color: css(C.amber) }), 0, 6.85, 0);
        g.add(nameLab, stateLab);

        // Scale bar: 100 pm at the scale of the molecule on show. Atom colours beside it.
        var white = basic(C.white);
        bar = box(1, 0.04, 0.04, white);
        capL = box(0.04, 0.2, 0.04, white);
        capR = box(0.04, 0.2, 0.04, white);
        var scaleG = new THREE.Group();
        scaleG.position.set(-1.7, 0.42, 3.3);
        scaleG.add(bar, capL, capR);
        barLab = place(PW.label('100 pm', { h: 0.22 }), -1.7, 0.74, 3.3);
        g.add(scaleG, barLab);
        g.add(place(PW.label('atoms:', { h: 0.22, color: css(C.steel) }), 0.75, 0.45, 3.3));
        ['C', 'H', 'F', 'Cl', 'Br'].forEach(function (el, k) {
          legend[el] = place(PW.label(el, { h: 0.26, color: el === 'C' ? '#97a1c0' : css(EL[el].col) }), 1.55 + 0.52 * k, 0.45, 3.3);
          g.add(legend[el]);
        });

        // Dial: how far the bond (or the mirror copy) is turned.
        var dial = new THREE.Group();
        dial.position.set(-3.9, 1.3, 2.9);
        var face = cyl(0.62, 0.62, 0.06, dark, 40);
        face.rotation.x = Math.PI / 2;
        flat = [];
        for (i = 0; i < 12; i++) {
          var a = i * TAU / 12, r0 = i % 2 ? 0.5 : 0.42;
          flat.push(Math.sin(a) * r0, Math.cos(a) * r0, 0.04, Math.sin(a) * 0.58, Math.cos(a) * 0.58, 0.04);
        }
        var needleGeo = new THREE.BoxGeometry(0.05, 0.5, 0.03);
        needleGeo.translate(0, 0.25, 0);
        needle = new THREE.Mesh(needleGeo, PW.mat(C.amber, { emissive: 0.6 }));
        needle.position.z = 0.06;
        var hub = cyl(0.06, 0.06, 0.1, steel, 12);
        hub.rotation.x = Math.PI / 2;
        hub.position.z = 0.05;
        dial.add(face, segs(flat, C.paper, 0.8), needle, hub);
        dial.add(place(PW.label('0°', { h: 0.2, color: css(C.steel) }), 0, 0.82, 0));
        dial.add(place(PW.label('180°', { h: 0.2, color: css(C.steel) }), 0, -0.82, 0));
        var dialPost = cyl(0.05, 0.07, 0.7, dark, 10);
        dialPost.position.set(-3.9, 0.35, 2.9);
        dialLab = place(PW.label('', { h: 0.22, color: css(C.amber) }), -3.9, 2.42, 2.9);
        g.add(dial, dialPost, dialLab);

        // Energy gauge: what this twist costs, against the thermal energy RT.
        gauge = new THREE.Group();
        gauge.position.set(4.5, 0, 1.4);
        var rail = box(0.08, GH + 0.5, 0.08, dark);
        rail.position.set(0, G0 + GH / 2 - 0.05, 0);
        var foot = box(0.7, 0.14, 0.5, dark);
        foot.position.set(0, 0.07, 0);
        var stem = cyl(0.04, 0.04, G0, dark, 8);
        stem.position.set(0, G0 / 2, 0);
        flat = [];
        for (i = 0; i <= 4; i++) flat.push(0.04, G0 + i * GH / 4, 0.05, i % 2 ? 0.2 : 0.3, G0 + i * GH / 4, 0.05);
        var yRT = G0 + RT / G_MAX * GH;
        flat.push(0.04, yRT, 0.05, 0.3, yRT, 0.05);
        gauge.add(rail, foot, stem, segs(flat, C.paper, 0.85));
        [0, 10, 20].forEach(function (e) {
          gauge.add(place(PW.label(String(e), { h: 0.2, color: css(C.steel) }), 0.48, G0 + e / G_MAX * GH, 0));
        });
        gauge.add(place(PW.label('RT', { h: 0.2, color: css(C.mint) }), 0.48, yRT, 0));
        bead = ball(0.11, PW.mat(C.amber, { emissive: 0.6 }));
        bead.position.set(0, G0, 0.1);
        gaugeLab = place(PW.label('', { h: 0.22, color: css(C.amber) }), -0.62, G0, 0.1);
        gauge.add(bead, gaugeLab);
        gauge.add(place(PW.label('twist energy, kJ/mol', { h: 0.2, color: css(C.steel) }), 0, G0 + GH + 0.45, 0));
        g.add(gauge);

        s.ang = 0.5; s.T = 0;
        configure(defaults(controls));
        turn();
        // Voyage: the atoms are instanced, so the dial, its needle and, when they show, the gauge bead and the benzene ring travel on.
        this.anchors = function () {
          var a = { dial: face, needle: needle };
          if (gauge.visible) a.bead = bead;
          if (aro[0].visible) a.ring = aro[0];
          return a;
        };
        this.voyageStands = [plinth, glow, post, dialPost, foot, stem];
      },
      reset: function (p) {
        s.ang = 0.5; s.T = 0;
        configure(p);
        turn();
      },
      update: function (dt, p) {
        if (changed(p)) configure(p);
        if (dt > 0) { s.T += dt; s.ang = (s.ang + 0.3 * dt) % TAU; }
        turn();
      },
      // Hill and ball: the torsion energy V(φ) of the molecule's turning bond, every 4° from 0 to 360°, the ball at the present twist
      // (the resting shape when the mirror copy is on), the dashed level at RT. Molecules with no turning bond get a flat line.
      tools: {
        hill: function () {
          var kind = s.m.torsion || '';
          if (kind !== hillKind) {
            hillKind = kind;
            for (var i = 0; i < 91; i++) { hillCurve[i][0] = 4 * i; hillCurve[i][1] = kind ? torsionE(kind, 4 * i) : 0; }
          }
          hillOut.ball = kind ? s.phi : 0;
          hillOut.level = kind ? RT : undefined;
          hillOut.note = kind ? 'Twist ' + PW.fmt(s.phi, 0) + '° costs ' + PW.fmt(s.E, 1) + ' kJ/mol' : 'No twist here';
          return hillOut;
        }
      },
      readout: function () {
        // The two rows a beginner reads first lead: what the twist costs (when the molecule has one), then handedness.
        var m = s.m, mi = mirrorInfo(m), out = [], more = [];
        if (m.torsion) {
          out.push(['Torsion energy', fmt(s.E, 1) + ' kJ/mol = ' + fmt(s.E / RT, 1) + ' RT' + (s.form ? ' (' + s.form + ')' : '')]);
          if (m.torsion === 'butane') {
            var pa = antiShare(E_BUTANE[2]);
            more.push(['Shares at 298 K', 'anti ' + fmt(100 * pa, 0) + ' %, gauche ' + fmt(50 * (1 - pa), 0) + ' % + ' + fmt(50 * (1 - pa), 0) + ' %']);
          } else {
            more.push(['Boltzmann weight at 298 K', 'e^(−V/RT) = ' + sci(Math.exp(-s.E / RT))]);
          }
        } else if (m.ring) {
          more.push(['π levels (Hückel)', 'α + 2β and α + β twice, all full']);
          more.push(['π energy', '6α + ' + fmt(fillPi(HUCKEL, 6), 0) + 'β: ' + fmt(fillPi(HUCKEL, 6) - 6, 0) + 'β below three C=C']);
        }
        var hand;
        if (s.mirror) {
          hand = mi.handed ? 'Yes. The copy is ' + fmt(s.mis, 0) + ' pm off at this turn, and at least ' + fmt(mi.best, 0) + ' pm off at any turn'
            : s.mis < 1 ? 'No. The mirror copy fits exactly at this turn'
            : 'No. The copy is ' + fmt(s.mis, 0) + ' pm off here, but it fits at ' + fmt(mi.axisAt, 0) + '°';
        } else {
          hand = mi.handed ? 'Yes: four different groups on one carbon'
            : s.best > 1 ? 'No. This twisted shape has a mirror twin, but turning the bond makes one into the other'
            : 'No. Its mirror image is the same molecule';
        }
        out.push(['Handed (chiral)?', hand]);
        out.push(['Molecule', m.formula + ': ' + m.hyb + ' carbon' + (m.nC > 1 ? 's' : '') + ', ' + EACH[m.hyb]]);
        out.push(['Bonds and angles', s.geo]);
        return out.concat(more);
      },
      readoutCore: 2,
      data: function () {
        var m = s.m, rows, i;
        if (m.ring) {
          var ne = 6;
          rows = dataRows(dpoolH, HUCKEL.length, 3);
          for (i = 0; i < HUCKEL.length; i++) { var k = Math.min(2, ne); ne -= k; rows[i][0] = i + 1; rows[i][1] = HUCKEL[i]; rows[i][2] = k; }
          return { title: 'Hückel π levels of benzene, E = α + xβ (β is negative, so the largest x lies lowest)', cols: ['level', 'x', 'electrons'], rows: rows };
        }
        if (m.torsion && !s.mirror) {
          rows = dataRows(dpoolT, 181, 3);
          for (i = 0; i <= 180; i++) { var v = torsionE(m.torsion, 2 * i); rows[i][0] = 2 * i; rows[i][1] = v; rows[i][2] = Math.exp(-v / RT); }
          return { title: 'Torsion energy of ' + m.name + ' and its Boltzmann weight at 298 K',
            cols: ['twist angle (deg)', 'energy (kJ/mol)', 'Boltzmann weight exp(-V/RT)'], rows: rows };
        }
        rows = dataRows(dpoolM, 360, 2);
        for (i = 0; i < 360; i++) { mirrorPose(P, m.n, i, DQ); rows[i][0] = i; rows[i][1] = misfit(m.els, P, DQ, m.n); }
        return { title: 'Misfit between ' + m.name + ' and its mirror image, against the turn of the copy about the vertical',
          cols: ['turn of the copy (deg)', 'misfit (pm)'], rows: rows };
      },
      panel: {
        title: 'Twist energy, π levels or hybrids',
        draw: function (ctx, w, h) {
          var m = s.m;
          if (m.ring) drawHuckel(ctx, w, h);
          else if (m.torsion && !s.mirror && (m.torsion !== 'ethene' || s.strain)) drawTorsion(ctx, w, h);
          else drawHybrids(ctx, w, h);
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`h_i = \frac{s + \sqrt{n}\,p_i}{\sqrt{1+n}}, \qquad \langle h_i | h_j\rangle = \frac{1 + n\cos\theta_{ij}}{1+n} = 0 \;\;\Rightarrow\;\; \cos\theta = -\frac{1}{n}`,
            note: 'An spⁿ hybrid is one part s and n parts p. Two of them are independent only at one angle: 109.5° for sp³, 120° for sp², 180° for sp.' },
          { tex: String.raw`V_{\text{ethane}}(\varphi) = \frac{V_3}{2}\,(1 + \cos 3\varphi), \qquad V_3 = 12\ \text{kJ/mol}`,
            note: 'Turning one end of ethane costs a little energy three times per turn. φ = 0 is the eclipsed shape.' },
          { tex: String.raw`V_{\text{butane}}(\varphi) = 9.77 - 2.27\cos\varphi - 0.27\cos 2\varphi - 7.23\cos 3\varphi\ \ \text{kJ/mol}`,
            note: 'A cosine series through 0 (anti, φ = 0), 16 (eclipsed, 60°), 3.8 (gauche, 120°) and 19 kJ/mol (syn, 180°).' },
          { tex: String.raw`\frac{p_{\text{gauche}}}{p_{\text{anti}}} = 2\,e^{-\Delta E/RT} = 2\,e^{-3.8/2.48} = 0.43 \quad\Rightarrow\quad p_{\text{anti}} = 70\,\%, \quad p_{\text{gauche}} = 30\,\%`,
            note: 'Boltzmann shares at 298 K. The 2 counts the two gauche shapes, one left-handed and one right-handed.' },
          { tex: String.raw`E_k = \alpha + 2\beta\cos\frac{2\pi k}{6}, \quad k = 0, \pm 1, \pm 2, 3: \qquad \alpha + 2\beta, \quad \alpha + \beta\ (\times 2), \quad \alpha - \beta\ (\times 2), \quad \alpha - 2\beta`,
            note: 'Hückel levels for the six π electrons of benzene. β is negative, so α + 2β is the lowest.' },
          { tex: String.raw`E_\pi(\text{benzene}) = 2(\alpha + 2\beta) + 4(\alpha + \beta) = 6\alpha + 8\beta, \qquad 3 \times 2(\alpha + \beta) = 6\alpha + 6\beta`,
            note: 'The ring lies 2β below three separate double bonds. That gain is the delocalisation energy.' }
        ],
        derive: [
          String.raw`A carbon atom is \(1s^2\,2s^2\,2p^2\). Only the two 2p electrons are unpaired, which suggests two bonds. Lifting one 2s electron into the empty 2p orbital costs about 400 kJ/mol and leaves four unpaired electrons. Two extra C–H bonds give back about 415 kJ/mol each, so four bonds win easily.`,
          String.raw`One s and three p orbitals would give one odd bond and three at right angles. Mix them instead into equal hybrids \(h_i = (s + \sqrt{n}\,p_i)/\sqrt{1+n}\), where \(p_i\) is a p orbital pointing along the bond. Two hybrids must be orthogonal: \(1 + n\cos\theta = 0\). So sp³ hybrids sit \(109.5^\circ\) apart (a tetrahedron), sp² hybrids \(120^\circ\) apart in a plane with one p orbital left over, and sp hybrids \(180^\circ\) apart with two p orbitals left over.`,
          String.raw`Two hybrids that point at each other overlap along the line between the atoms. This \(\sigma\) bond looks the same from every side, so turning one end does not weaken it. Only the neighbours notice: in ethane the C–H bonds pass each other three times per turn, which costs 12 kJ/mol, about \(5\,RT\). The ends spin almost freely.`,
          String.raw`Left-over p orbitals on two neighbours overlap sideways and make a \(\pi\) bond. Its overlap falls as \(\cos\varphi\) when one end is turned by \(\varphi\), and at \(90^\circ\) it is gone. The station uses \(E(\varphi) = \tfrac12 E_\pi(1 - \cos 2\varphi)\) with \(E_\pi \approx 270\) kJ/mol, about \(110\,RT\). So a double bond is locked, and the two ways of arranging groups around it are different substances.`,
          String.raw`Shapes that differ only by turning a single bond are conformers. At temperature \(T\) the share of each is \(p_i \propto g_i\,e^{-E_i/RT}\). Butane has one anti shape and two gauche shapes 3.8 kJ/mol higher, so \(p_{\text{anti}} = 1/(1 + 2e^{-3.8/RT}) = 70\,\%\) at 298 K. Adding up the whole curve instead of the three valley floors gives 69 %. The fitted series puts the gauche valley at \(118.6^\circ\), close to the \(120^\circ\) of the ideal model.`,
          String.raw`In benzene each carbon is sp² and gives one p orbital and one electron. Write a \(\pi\) orbital as \(\psi = \sum_j c_j\,p_j\). Hückel theory keeps two numbers: \(\alpha\), the energy of an electron in one p orbital, and \(\beta < 0\), the coupling between neighbours. Then \(\alpha c_j + \beta(c_{j-1} + c_{j+1}) = E\,c_j\) round the ring. The solutions are waves, \(c_j = e^{2\pi i jk/6}\), with \(E_k = \alpha + 2\beta\cos(2\pi k/6)\). The station gets the same six numbers by diagonalising the \(6\times 6\) matrix.`,
          String.raw`Six electrons fill the lowest three levels: \(6\alpha + 8\beta\), which is \(2\beta\) below three separate double bonds. Every such ring has one lowest level and then pairs of equal levels, so closed shells need \(2, 6, 10, \dots = 4n + 2\) electrons. That is Hückel's rule. A ring with \(4n\) electrons is left with a half-filled pair. Cyclobutadiene, with 4, gains nothing over two separate double bonds.`,
          String.raw`Put four different groups on one sp³ carbon. A rotation of a tetrahedron always moves its corners by an even permutation; a mirror swaps two corners, which is odd. So no rotation can turn the molecule into its mirror image: the two are different molecules. They have the same bond lengths, energy and boiling point, and they differ only when they meet something else that is handed, such as an enzyme, a receptor or polarised light.`
        ],
        tryIt: [
          'Pick butane and move the twist to 0°, 60°, 120° and 180°. Expected: 0.0 (anti), 16.0 (eclipsed), 3.8 (gauche) and 19.0 kJ/mol (syn). The readout gives 70 % anti and 15 % in each gauche shape at 298 K, because 3.8 kJ/mol is only 1.5 RT.',
          'Pick ethane, then ethene, and set the twist to 90° for each. Expected: ethane costs 6.0 kJ/mol, about 2.4 RT, so it turns all the time. Ethene costs 270 kJ/mol, 109 RT: the lobes stand at right angles, the π bond is broken, and the Boltzmann weight is about 5×10⁻⁴⁸.',
          'Pick benzene and switch on the π orbitals. Expected: six pairs of lobes and two rings of shared charge, above and below the plane. The graph shows levels at α + 2β, α + β (twice), α − β (twice) and α − 2β with six electrons in the lowest three: 6α + 8β, which is 2β below three separate double bonds.',
          'Pick CHFClBr, switch on the mirror and turn the copy; then pick methane. Expected: for CHFClBr at 0° carbon, H and F fit but Cl and Br are swapped (192 pm off). At 120° Br fits and F and Cl do not. No turn does better than 124 pm. The copy of methane fits exactly at 0°.'
        ],
        facts: [
          'Living things build proteins from left-handed amino acids and use right-handed sugars.',
          'Kekulé proposed the ring structure of benzene in 1865.',
          'In 1874 van \'t Hoff and Le Bel each explained handed molecules by a carbon with its four bonds pointing to the corners of a tetrahedron.',
          'Diamond and graphite are both pure carbon: sp³ in diamond, sp² in graphite. The model here uses ideal angles and 109 pm for every C–H bond; real molecules differ by a few degrees and a few pm.'
        ],
        refs: [
          'Clayden, Greeves and Warren, Organic Chemistry',
          'Atkins and de Paula, Physical Chemistry (molecular orbitals and the Hückel approximation)',
          'Eliel and Wilen, Stereochemistry of Organic Compounds'
        ],
        hood: {
          model: String.raw`Nothing is integrated here: the island evaluates fixed formulas. Each molecule is built from ideal angles (109.47°, 120°, 180°) and fixed bond lengths in pm: C–C 154, C=C 134, C≡C 120, aromatic 139, C–H 109, C–F 135, C–Cl 177, C–Br 194. Torsion energies in kJ/mol: ethane \( 6\,(1 + \cos 3\varphi) \); butane the cosine series \( 9.77 - 2.27\cos\varphi - 0.27\cos 2\varphi - 7.23\cos 3\varphi \) forced through 0, 16, 3.8 and 19 at 0°, 60°, 120° and 180°; ethene \( 135\,(1 - \cos 2\varphi) \). Benzene's π levels are the eigenvalues of the 6 × 6 ring matrix with 1 between neighbours. All weights use \( RT = 2.478 \) kJ/mol, that is 298 K.`,
          method: String.raw`Atoms are placed from bond length, bond angle and dihedral angle, one after another; a twist turns one end rigidly about the central C–C bond, with no relaxation of the other angles. The Hückel matrix is diagonalised by Jacobi rotations (at most 60 sweeps, stopping when the off-diagonal sum of squares is below \( 10^{-22} \)). The mirror copy is \( x \to -x \) followed by a turn about the vertical. For CHFClBr, where every atom is different, the best possible fit over all turns comes from Horn's closed form (the largest eigenvalue of a 4 × 4 matrix); for the other molecules the code tries every turn that carries two chosen atoms onto atoms of their own element. Everything is recomputed only when a control changes. No random numbers.`,
          observables: String.raw`"Bonds and angles" are measured on the model as drawn, not copied from the input table. "Torsion energy" is the formula at the slider's angle; "Shares at 298 K" is the two-level estimate \( 1/(1 + 2e^{-3.8/RT}) \), which gives 70 % anti (integrating the whole curve gives 69 %). The misfit is the root-mean-square distance from each atom to the nearest atom of the same element, taken both ways round, the worse of the two. A molecule is called handed when its best misfit exceeds 1 pm. The torsion graph samples every 2°; its amber curve is \( e^{-V/RT} \) rescaled to 90 % of the frame height, so only its shape has meaning.`,
          units: String.raw`Lengths in picometres, energies in kJ/mol, angles in degrees; the temperature is fixed at 298 K and there is no clock. The model is drawn at up to 0.012 scene metres per pm, less for the larger molecules, and 1.2 times larger when it stands alone. Atom spheres and lobes are not to scale with electron density. The slow turning of the model (0.3 rad/s) is for viewing only.`,
          limits: String.raw`A rigid twist overstates barriers: in real butane the C–C–C angles open as the methyl groups pass, and quoted syn barriers range from about 19 to 25 kJ/mol depending on the method. The 270 kJ/mol for ethene is a round figure for a state that is really a two-radical, beyond any single cosine. Hückel theory ignores electron repulsion and the σ bonds; one value of β cannot fit both heats of reaction and spectra. Cyclohexane is frozen in one chair with no ring flip, and the handed molecule has ideal angles, a few degrees from the real ones. Molecules in the scene do not vibrate.`,
          open: String.raw`Why life uses one hand only (left-handed amino acids, right-handed sugars) has no agreed answer; candidates run from chance amplified by self-copying chemistry to a small bias from polarised light or from the weak force. Even the 12 kJ/mol barrier of ethane is still debated: Pophristic and Goodman (2001) attributed it to electron delocalisation between the C–H bonds rather than crowding, and later analyses (Bickelhaupt and Baerends, 2003) argued the opposite. Aromaticity itself has no single measurable definition.`,
          primary: [
            'J. H. van \'t Hoff, Arch. Néerl. Sci. Exactes Nat. 9, 445 (1874)',
            'J. A. Le Bel, Bull. Soc. Chim. Fr. 22, 337 (1874)',
            'L. Pauling, J. Am. Chem. Soc. 53, 1367 (1931)',
            'E. Hückel, Z. Phys. 70, 204 (1931)',
            'J. D. Kemp and K. S. Pitzer, J. Chem. Phys. 4, 749 (1936)',
            'V. Pophristic and L. Goodman, Nature 411, 565 (2001)'
          ]
        }
      }
    });
  })();

  // ───────────────────────── 38. Giant molecules ─────────────────────────
  (function () {
    // >>> core38 (pure numbers, no three.js: the node tests run this block as it stands)
    var KB = 0.01380649;                 // Boltzmann constant in pN·nm/K
    var T0 = 300;                        // K: the force slider counts in units of k_B·T0/b
    var B_NM = 1;                        // nm: the length of one segment
    var F_UNIT = KB * T0 / B_NM;         // 4.14 pN
    var NU = 0.588;                      // swelling exponent of a self-avoiding chain in three dimensions
    var D_HARD = 1;                      // bead diameter of the self-avoiding chain, in units of b (beads on neighbours touch)
    // Prefactor of R_rms = SAW_A·N^0.588·b for this bead chain, from our own node run of 400 000 samples per length:
    // R_rms/N^0.588 = 1.26 (N = 50), 1.28 (100), 1.29 (150), 1.29 (200), 1.31 (400), 1.31 (600).
    var SAW_A = 1.29;

    // Langevin function coth a − 1/a: the mean of cos θ for one segment in the field.
    function langevin(a) { return a < 1e-3 ? a / 3 - a * a * a / 45 : 1 / Math.tanh(a) - 1 / a; }
    // Variance of cos θ for one segment: 1 − 2L/a − L².
    function cosVar(a) { var L = langevin(a); return a < 1e-3 ? 1 / 3 - a * a / 15 : 1 - 2 * L / a - L * L; }
    // cos θ drawn from p(c) ∝ e^(a·c) on [−1, 1] by inverting the cumulative distribution; u is uniform on [0, 1).
    function drawCos(a, u) {
      if (a < 1e-6) return 2 * u - 1;
      var c = 1 + Math.log(u + (1 - u) * Math.exp(-2 * a)) / a;
      return c < -1 ? -1 : c > 1 ? 1 : c;
    }
    // A fresh direction for segment i. The force points along +X.
    function drawSeg(u, i, a) {
      var c = drawCos(a, Math.random()), s = Math.sqrt(1 - c * c), ph = TAU * Math.random();
      u[i * 3] = c; u[i * 3 + 1] = s * Math.cos(ph); u[i * 3 + 2] = s * Math.sin(ph);
    }
    // Bead positions from the segment directions, in units of b. Bead 0 sits at the origin.
    function walk(u, n, r) {
      var x = 0, y = 0, z = 0;
      r[0] = 0; r[1] = 0; r[2] = 0;
      for (var i = 0; i < n; i++) {
        x += u[i * 3]; y += u[i * 3 + 1]; z += u[i * 3 + 2];
        r[i * 3 + 3] = x; r[i * 3 + 4] = y; r[i * 3 + 5] = z;
      }
    }
    // End-to-end vector and squared radius of gyration of the n + 1 beads.
    function measure(r, n, out) {
      var sx = 0, sy = 0, sz = 0, s2 = 0, m = n + 1;
      for (var i = 0; i < m; i++) {
        var x = r[i * 3], y = r[i * 3 + 1], z = r[i * 3 + 2];
        sx += x; sy += y; sz += z; s2 += x * x + y * y + z * z;
      }
      out.x = r[n * 3]; out.y = r[n * 3 + 1]; out.z = r[n * 3 + 2];
      out.R2 = out.x * out.x + out.y * out.y + out.z * out.z;
      out.Rg2 = s2 / m - (sx * sx + sy * sy + sz * sz) / (m * m);
    }
    // One more independent chain from the same law, measured without storing it.
    function ghostChain(n, a, out) {
      var x = 0, y = 0, z = 0, sx = 0, sy = 0, sz = 0, s2 = 0, m = n + 1;
      for (var i = 0; i < n; i++) {
        var c = drawCos(a, Math.random()), s = Math.sqrt(1 - c * c), ph = TAU * Math.random();
        x += c; y += s * Math.cos(ph); z += s * Math.sin(ph);
        sx += x; sy += y; sz += z; s2 += x * x + y * y + z * z;
      }
      out.x = x; out.y = y; out.z = z;
      out.R2 = x * x + y * y + z * z;
      out.Rg2 = s2 / m - (sx * sx + sy * sy + sz * sz) / (m * m);
    }

    // Self-avoiding chain: hard beads of diameter D_HARD on the joints. Start from a straight rod.
    function rod(r, n) { for (var i = 0; i <= n; i++) { r[i * 3] = i; r[i * 3 + 1] = 0; r[i * 3 + 2] = 0; } }
    // One pivot move: turn the tail beyond a random bead by a random rotation; keep it only if no two beads overlap.
    // maxAngle limits the turn (π = any turn). t is a scratch array as long as r. Returns true when the move is kept.
    function pivot(r, t, n, maxAngle) {
      var k = 1 + Math.floor(Math.random() * (n - 1));
      var cz = 2 * Math.random() - 1, sz = Math.sqrt(1 - cz * cz), az = TAU * Math.random();
      var kx = sz * Math.cos(az), ky = sz * Math.sin(az), kz = cz;
      var th = (2 * Math.random() - 1) * maxAngle, c = Math.cos(th), s = Math.sin(th), c1 = 1 - c;
      var px = r[k * 3], py = r[k * 3 + 1], pz = r[k * 3 + 2], i, j;
      var lim = D_HARD * D_HARD - 1e-9;
      for (i = k + 1; i <= n; i++) {
        var vx = r[i * 3] - px, vy = r[i * 3 + 1] - py, vz = r[i * 3 + 2] - pz;
        var kv = kx * vx + ky * vy + kz * vz;
        var x = px + vx * c + (ky * vz - kz * vy) * s + kx * kv * c1;
        var y = py + vy * c + (kz * vx - kx * vz) * s + ky * kv * c1;
        var z = pz + vz * c + (kx * vy - ky * vx) * s + kz * kv * c1;
        t[i * 3] = x; t[i * 3 + 1] = y; t[i * 3 + 2] = z;
        // Against the beads that stay, nearest along the chain first. A bead d away cannot be reached by
        // the next (d − D_HARD) beads along the chain, so those are skipped.
        j = k - 1;
        while (j >= 0) {
          var dx = x - r[j * 3], dy = y - r[j * 3 + 1], dz = z - r[j * 3 + 2], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < lim) return false;
          j -= 1 + Math.floor(Math.sqrt(d2) - D_HARD + 1e-9);
        }
      }
      for (i = (k + 1) * 3; i < (n + 1) * 3; i++) r[i] = t[i];
      return true;
    }
    // True if no two beads that are not neighbours overlap (a check for the tests).
    function selfAvoiding(r, n) {
      for (var i = 0; i <= n; i++) for (var j = i + 2; j <= n; j++) {
        var dx = r[i * 3] - r[j * 3], dy = r[i * 3 + 1] - r[j * 3 + 1], dz = r[i * 3 + 2] - r[j * 3 + 2];
        if (dx * dx + dy * dy + dz * dz < D_HARD * D_HARD - 1e-6) return false;
      }
      return true;
    }
    // <<< core38

    var NMAX = 600;
    var X0 = -2.0, Y0 = 3.8;             // m: where the fixed end is held
    var RMS_U = 2.0, SPAN = 6.6;         // m: drawn size of the resting coil, and the room for a stretched chain
    var RY = 0.75, SY = 1.45, XR = 4.9;  // m: height of the ruler, height of the spring, right end of the ruler
    var HB = 40, HMAX = 4;               // histogram of R/(√N·b): bins and range
    var HID = 16, SHARE = 60;            // unseen chains measured per frame; one segment in SHARE is redrawn per frame
    var NSP = 24, NLA = 121;
    var u = new Float64Array(NMAX * 3), r = new Float64Array(NMAX * 3 + 3);
    var rh = new Float64Array(NMAX * 3 + 3), tmp = new Float64Array(NMAX * 3 + 3);
    var hist = new Float64Array(HB), o = { x: 0, y: 0, z: 0, R2: 0, Rg2: 0 };
    var laX = new Float64Array(NLA), laY = new Float64Array(NLA), hkX = [0, 3], hkY = [0, 1], gsX = new Float64Array(81), gsY = new Float64Array(81);
    var oneX = [0], oneY = [0], dpool = [];
    var s = { pN: NaN, pf: NaN, pT: NaN, avoid: null, shake: -1, N: 150, f: 0, T: T0, a: 0, saw: false, sc: 0.1, bead: 0.03,
      cnt: 0, sR2: 0, sRg2: 0, sx: 0, sx2: 0 };
    var chain, beads, endBall, lineR, headR, arrF, lblR, lblF, coil, coilRing, lblCoil, ticks, tickLab = [], markL, lblL, markM;
    var drop, spring, block, lblK, bar, capL, capR, barLab, stateLab, fill, lblT;
    var v = new THREE.Vector3(), Y_UP = new THREE.Vector3(0, 1, 0);
    (function () {
      for (var i = 0; i < NLA; i++) { laX[i] = 12 * i / (NLA - 1); laY[i] = langevin(laX[i]); }
      for (i = 0; i <= 80; i++) {
        gsX[i] = HMAX * i / 80;
        gsY[i] = 4 * Math.PI * gsX[i] * gsX[i] * Math.pow(3 / TAU, 1.5) * Math.exp(-1.5 * gsX[i] * gsX[i]);   // Gaussian chain, R in units of √N·b
      }
    })();

    var controls = [
      { key: 'N', label: 'Segments in the chain, N', plain: 'Length of the chain', lvl: 2, min: 20, max: 600, step: 10, value: 150, unit: '' },
      { key: 'f', label: 'Pull on the free end (1 = k_BT/b at 300 K)', plain: 'Pull', lvl: 1, min: 0, max: 8, step: 0.1, value: 0, unit: '× 4.14 pN' },
      { key: 'T', label: 'Temperature', lvl: 1, min: 200, max: 500, step: 10, value: 300, unit: 'K' },
      { key: 'avoid', label: 'The chain cannot cross itself (zero pull only)', lvl: 2, type: 'toggle', value: false },
      { key: 'shake', label: 'Shake: a fresh chain', lvl: 1, type: 'button' }
    ];

    function tally() {
      s.cnt++; s.sR2 += o.R2; s.sRg2 += o.Rg2; s.sx += o.x; s.sx2 += o.x * o.x;
      var b = Math.floor(Math.sqrt(o.R2 / s.N) / HMAX * HB);
      if (b >= 0 && b < HB) hist[b]++;
    }

    function drawChain() {
      var N = s.N, k = s.sc, rb = s.bead, arr = beads.instanceMatrix.array, pos = chain.geometry.attributes.position, i, j;
      for (i = 0; i <= N; i++) {
        var x = X0 + k * r[i * 3], y = Y0 + k * r[i * 3 + 1], z = k * r[i * 3 + 2];
        pos.setXYZ(i, x, y, z);
        j = i * 16;
        arr[j] = rb; arr[j + 5] = rb; arr[j + 10] = rb; arr[j + 12] = x; arr[j + 13] = y; arr[j + 14] = z; arr[j + 15] = 1;
      }
      pos.needsUpdate = true;
      beads.instanceMatrix.needsUpdate = true;

      var ex = X0 + k * r[N * 3], ey = Y0 + k * r[N * 3 + 1], ez = k * r[N * 3 + 2];
      endBall.position.set(ex, ey, ez);
      // The end-to-end vector R: a thin line with a small head, so that it does not hide a stretched chain.
      var rp = lineR.geometry.attributes.position, rl = Math.sqrt((ex - X0) * (ex - X0) + (ey - Y0) * (ey - Y0) + ez * ez);
      rp.setXYZ(0, X0, Y0, 0);
      rp.setXYZ(1, ex, ey, ez);
      rp.needsUpdate = true;
      headR.visible = rl > 0.3;
      if (headR.visible) {
        v.set((ex - X0) / rl, (ey - Y0) / rl, ez / rl);
        headR.quaternion.setFromUnitVectors(Y_UP, v);
        headR.position.set(ex, ey, ez).addScaledVector(v, -0.13 - endBall.scale.x);
      }
      lblR.position.set((X0 + ex) / 2, Math.min((Y0 + ey) / 2 + 0.32, 7.6), ez / 2);
      var fl = s.f > 0 ? 0.35 + 0.11 * s.f : 0;
      arrF.setVec(endBall.position, v.set(fl, 0, 0));
      lblF.position.set(ex + fl / 2, Math.min(ey + 0.38, 7.6), ez);

      // The end's shadow on the spring below: a plumb line, a block, and the spring from the post to the block.
      var dp = drop.geometry.attributes.position;
      dp.setXYZ(0, ex, ey, ez);
      dp.setXYZ(1, ex, SY, 0);
      dp.needsUpdate = true;
      block.position.x = ex;
      var sp = spring.geometry.attributes.position;
      for (i = 0; i < NSP; i++) {
        sp.setXYZ(i, X0 + (ex - X0) * i / (NSP - 1), SY + (i < 2 || i > NSP - 3 ? 0 : (i % 2 ? 0.11 : -0.11)), 0);
      }
      sp.needsUpdate = true;
      markM.position.x = clamp(X0 + k * s.sx / s.cnt, -5.6, 5.6);
    }

    // Everything that changes only when a control changes.
    function layout() {
      var N = s.N, k = s.sc, i, L = langevin(s.a), full = k * N;
      chain.geometry.setDrawRange(0, N + 1);
      beads.count = N + 1;
      endBall.scale.setScalar(Math.max(0.07, 1.7 * s.bead));
      var rad = k * Math.sqrt(N);
      coil.scale.setScalar(rad);
      coilRing.scale.setScalar(rad);
      lblCoil.position.set(X0, Y0 + rad + 0.24, 0);

      var tp = ticks.geometry.attributes.position;
      for (i = 0; i < 5; i++) {
        var x = X0 + full * i / 4, on = x <= XR + 0.01;
        tp.setXYZ(i * 2, on ? x : XR, RY, 0);
        tp.setXYZ(i * 2 + 1, on ? x : XR, RY + (on ? 0.2 : 0), 0);
        tickLab[i].visible = on;
        tickLab[i].position.x = x;
      }
      tp.needsUpdate = true;
      var xl = X0 + full * L;
      markL.position.x = Math.min(xl, XR);
      lblL.position.x = Math.min(xl, XR);

      var steps = [1, 2, 5, 10, 20, 50, 100], unit = 1;
      for (i = 0; i < steps.length; i++) if (steps[i] * k <= 1.6) unit = steps[i];
      var len = unit * k;
      bar.scale.x = len;
      capL.position.x = -len / 2; capR.position.x = len / 2;
      setText(barLab, unit + ' segment' + (unit > 1 ? 's' : '') + ' = ' + fmt(unit * B_NM, 0) + ' nm');

      setText(stateLab, s.saw ? 'self-avoiding chain: the beads cannot overlap, so the coil swells'
        : s.avoid ? 'the no-crossing rule works only at zero pull: this is the ideal chain'
        : 'ideal chain: the segments do not feel each other');
      lblF.visible = s.f > 0;
      setText(lblF, 'f = ' + fmt(s.f * F_UNIT, 1) + ' pN');
      setText(lblK, 'entropic spring: ' + fmt(3 * KB * s.T / (N * B_NM * B_NM), 4) + ' pN/nm');
      var fh = 0.2 + (s.T - 200) / 300 * 1.8;
      fill.scale.y = fh;
      fill.position.y = 0.45 + fh / 2;
      setText(lblT, 'T = ' + fmt(s.T, 0) + ' K');
    }

    // A fresh chain and empty averages.
    function begin(p) {
      var N = clamp(Math.round(Number(p.N)) || 20, 20, NMAX), i;
      s.pN = p.N; s.pf = p.f; s.pT = p.T; s.avoid = !!p.avoid; s.shake = p.shake || 0;
      s.N = N;
      s.f = clamp(Number(p.f) || 0, 0, 8);
      s.T = clamp(Number(p.T) || T0, 200, 500);
      s.a = s.f * T0 / s.T;                 // f·b/k_BT: the same force bends a hot chain less
      s.saw = s.avoid && s.f < 1e-9;
      if (s.saw) {
        // Crumple a straight rod with pivot moves until it has forgotten its start, then let the unseen twin run on.
        rod(rh, N);
        for (i = 0; i < 8 * N + 200; i++) pivot(rh, tmp, N, Math.PI);
        for (i = 0; i < (N + 1) * 3; i++) r[i] = rh[i];
        for (i = 0; i < 2 * N + 50; i++) pivot(rh, tmp, N, Math.PI);
        s.sc = RMS_U / (SAW_A * Math.pow(N, NU));
        s.bead = 0.5 * D_HARD * s.sc;
      } else {
        for (i = 0; i < N; i++) drawSeg(u, i, s.a);
        walk(u, N, r);
        s.sc = Math.min(RMS_U / Math.sqrt(N), SPAN / (N * langevin(s.a) + 2 * Math.sqrt(N)));
        s.bead = Math.max(0.012, 0.3 * s.sc);
      }
      s.cnt = 0; s.sR2 = 0; s.sRg2 = 0; s.sx = 0; s.sx2 = 0;
      for (i = 0; i < HB; i++) hist[i] = 0;
      measure(r, N, o);
      tally();
      layout();
      drawChain();
    }

    // One frame of Monte Carlo.
    function step() {
      var N = s.N, i, k;
      if (s.saw) {
        // The chain on show wriggles by small pivots. An unseen twin takes big pivots and feeds the averages.
        for (k = 0; k < 3; k++) pivot(r, tmp, N, 0.5);
        measure(r, N, o);
        tally();
        for (i = 0; i < 6; i++) {
          for (k = 0; k < 4; k++) pivot(rh, tmp, N, Math.PI);
          measure(rh, N, o);
          tally();
        }
      } else {
        // Redraw a few segments from the exact one-segment law. The chain stays a fair sample at every frame.
        var K = Math.max(1, Math.round(N / SHARE));
        for (k = 0; k < K; k++) drawSeg(u, Math.floor(Math.random() * N), s.a);
        walk(u, N, r);
        measure(r, N, o);
        tally();
        for (i = 0; i < HID; i++) { ghostChain(N, s.a, o); tally(); }
      }
    }
    function changed(p) {
      return p.N !== s.pN || p.f !== s.pf || p.T !== s.pT || !!p.avoid !== s.avoid || (p.shake || 0) !== s.shake;
    }

    // ── panel drawings ──
    function forceExtension(ctx, w, h, small) {
      var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: 12, ymin: 0, ymax: 1, xLabel: 'f·b / k_BT', yLabel: '⟨x⟩ / (N·b)', xTicks: 4, yTicks: 4 });
      ctx.save();
      ctx.beginPath();
      ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0);
      ctx.clip();
      stroke(ctx, ax.X(hkX[0]), ax.Y(hkY[0]), ax.X(hkX[1]), ax.Y(hkY[1]), css(C.steel), 1.2, [5, 4]);
      ctx.restore();
      PW.plotLine(ctx, ax, laX, laY, css(C.sky), 2);
      var mean = s.sx / s.cnt, sd = Math.sqrt(Math.max(0, s.sx2 / s.cnt - mean * mean));
      var px = ax.X(s.a), py = ax.Y(mean / s.N), e = Math.abs(ax.Y(sd / s.N) - ax.Y(0));
      stroke(ctx, px, py - e, px, py + e, css(C.amber), 1.5);
      stroke(ctx, px - 3, py - e, px + 3, py - e, css(C.amber), 1.5);
      stroke(ctx, px - 3, py + e, px + 3, py + e, css(C.amber), 1.5);
      oneX[0] = s.a; oneY[0] = mean / s.N;
      PW.plotDots(ctx, ax, oneX, oneY, css(C.amber), 3.5);
      note(ctx, 'Langevin: coth a − 1/a', ax.x1 - 5, ax.y1 - 34, css(C.sky), 'right');
      note(ctx, small ? 'dashed: Hooke, a/3' : 'dashed: Hooke\'s law, a/3', ax.x1 - 5, ax.y1 - 20, css(C.steel), 'right');
      note(ctx, small ? 'dot: measured' : 'dot: measured mean, bar: its thermal scatter', ax.x1 - 5, ax.y1 - 6, css(C.amber), 'right');
    }
    function histogram(ctx, w, h) {
      var xmax = s.saw ? 4 : 3, d = HMAX / HB, i;
      var ax = PW.axes(ctx, w, h, { xmin: 0, xmax: xmax, ymin: 0, ymax: 1.2, xLabel: 'R / (√N·b)', xTicks: s.saw ? 4 : 3, yTicks: 3 });
      ctx.save();
      ctx.beginPath();
      ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0);
      ctx.clip();
      ctx.fillStyle = rgba(C.amber, 0.55);
      for (i = 0; i < HB; i++) {
        var dens = hist[i] / (s.cnt * d);
        if (dens > 0) ctx.fillRect(ax.X(i * d) + 0.5, ax.Y(dens), ax.X((i + 1) * d) - ax.X(i * d) - 1, ax.Y(0) - ax.Y(dens));
      }
      ctx.restore();
      PW.plotLine(ctx, ax, gsX, gsY, css(C.paper), 1.6);
      note(ctx, 'line: Gaussian chain', ax.x1 - 4, ax.y0 + 12, css(C.paper), 'right', '10px "Inter", system-ui, sans-serif');
      note(ctx, 'bars: ' + s.cnt + ' chains', ax.x1 - 4, ax.y0 + 25, css(C.amber), 'right', '10px "Inter", system-ui, sans-serif');
    }

    PW.addStation({
      n: 38,
      title: 'Giant molecules',
      tagline: 'A spring made of disorder',
      hook: 'Why does a stretched rubber band pull back?',
      quest: [
        { ask: 'Slide Pull up until the chain is stretched past half its full length.',
          done: function () { return s.cnt > 100 && s.sx / s.cnt > 0.5 * s.N; },
          win: 'Nothing in the chain is stretched. It pulls back because its wriggling keeps tangling it up again.' },
        { ask: 'Keep pulling and raise the Temperature to the top.',
          done: function () { return s.f >= 1 && s.T >= 450 && s.cnt > 100; },
          win: 'A hot chain wriggles harder and pulls back more. A stretched rubber band really does shrink when you warm it.' }
      ],
      bet: { options: ['Wriggling chains tangle up', 'Stretched bonds spring back'], right: 0,
        miss: 'Many think the bonds stretch like tiny springs. They barely change; the chain pulls back because its wriggling keeps tangling it up again.', after: 1 },
      notYet: 'Every bead in this chain is alike, so it stays a loose tangle; a protein chain folds into one tidy shape instead. Why?',
      notYetAt: 40,
      tasks: [
        // 1. Anchor and scale on the random-walk law R = √N·b. The anchor is the default (150 segments, no pull,
        // 300 K: 12.2 nm on the readout, measured 12.2 after 20 s). Four times the segments: 24.5 nm (measured 24.4
        // after 4 s, 24.7 after 20 s). 500 K with no pull: still 12.2 (measured 12.1). The number judged is the
        // readout's own √N·b, since the measured average needs seconds to settle.
        { text: 'With 150 segments, no pull and 300 K, the RMS end-to-end distance settles at 12.2 nm. Change one thing, as below: where does it settle now?',
          hint: 'A chain with no pull is a random walk. Ask how far N random steps get you, and whether temperature has anything to act on.',
          guess: { unit: 'nm', tol: 0.1,
            from: { N: 150, f: 0, T: 300, avoid: false },      // the anchor of the text: the set-up line lists only what differs
            value: function () { return s.saw || s.f > 0 ? null : Math.round(10 * Math.sqrt(s.N) * B_NM) / 10; },      // to 0.1 nm, as the readout prints it
            then: [{ N: 600, f: 0, T: 300, avoid: false }, { N: 150, f: 0, T: 500, avoid: false }],
            how: 'N random steps end √N steps away: four times the segments, twice the distance, 24.5 nm. With no pull, temperature changes nothing: still 12.2 nm.',
            wrong: [
              // The distance in step with N, from the anchor's own √150.
              { value: function () { return s.N !== 150 ? Math.sqrt(150) * B_NM * s.N / 150 : null; },
                say: 'That is four times the segments, four times the distance. A random walk gains only as the square root: twice.' },
              // The coil shrunk by T0/T, as the pulled chain's a = f·b/k_BT is.
              { value: function () { return s.T !== T0 ? Math.sqrt(s.N) * B_NM * T0 / s.T : null; },
                say: 'That shortens the coil as heat shortens a pulled chain. With no pull, heat has nothing to work against: the coil keeps its size.' },
              // The coil swollen as √T.
              { value: function () { return s.T !== T0 ? Math.sqrt(s.N * s.T / T0) * B_NM : null; },
                say: 'That swells the coil with heat. The segments are rigid and every direction stays equally likely: the size does not change.' }
            ] } },
        // 2. Challenge: past half the full length (the Langevin law N·b·(coth a − 1/a) above N·b/2, so a above 1.797)
        // with the least force. a = pull × 300/T, so a cold chain needs less. Swept with the island's own reset and
        // readout over every stop of both sliders (81 pulls × 31 temperatures): the weakest that passes is pull 1.2
        // at 200 K, 4.97 pN (law 75.1 nm of 150); at 300 K it takes 1.8, 7.46 pN; at 500 K, 3.0, 12.43 pN. Under 5 pN: that one set-up.
        // The number comes once 1000 chains are averaged (about a second), so that each run starts with none.
        { text: 'Stretch the chain past half its full length with the weakest Force you can: under 5 pN. The Langevin law in the first row decides.',
          hint: 'Two sliders set how straight the chain is. Ask which way Temperature moves a pulled chain.',
          at: { f: 1.2, T: 200 },
          score: { unit: 'pN', better: 'low', best: 4.97, goal: 5,
            value: function () { return s.cnt > 1000 && langevin(s.a) > 0.5 ? Math.round(100 * s.f * F_UNIT) / 100 : null; },      // to 0.01 pN, as the Force row prints it
            none: function () { return s.cnt > 1000 && !(langevin(s.a) > 0.5) ? 'The Langevin law puts this chain at or under half its full length: it does not count.' : null; } } }
      ],
      // Anchors: pull 2 at 300 K gives 80.6 nm and f·b/k_BT = 2.00; at 500 K, 54.9 nm and 1.20 (readout, Langevin law).
      why: { q: 'At pull 2, heating the chain from 300 K to 500 K shortens it from 80.6 nm to 54.9 nm. Why does heat shorten a pulled chain?',
        options: ['Heat makes each segment of the chain a little shorter', 'Hot segments wriggle faster, so the chain tangles up sooner', 'Stronger thermal shaking: the same pull lines the segments up less'],
        answer: 2,
        because: [
          'No. Every segment stays 1 nm long at any temperature. Only the directions change: hot segments point more randomly.',
          'Speed is not it: this model has no clock at all. What counts is how random the directions are, not how fast they change.',
          'Yes. The pull is weighed against k_BT. At 500 K the same 8.28 pN counts as 1.20 instead of 2.00, so the segments line up less.'
        ] },
      // Sweep: the two coil sizes and the spring constant. "Mean extension" is left out: at zero pull, where the
      // island opens, it is noise about zero (still moving in 7 of 9 runs against N); "Force" is the setting itself.
      sweep: { rows: [2, 3, 4] },
      explore: { title: 'The rubber band chain',
        text: 'A long chain molecule is a random walk. Pull its end and it straightens, but a straighter chain has fewer shapes to choose from, so it pulls back. The tension comes from disorder, not from stretched bonds. Heat the chain and it pulls harder.' },
      level: 'Upper-division',
      law: 'f = 3k_BT·R / (N·b²)',
      text: 'A long chain molecule is a random walk. Pull its end and it straightens, but a straighter chain has fewer shapes to choose from, so it pulls back. The tension comes from entropy, not from stretched bonds. Heat the chain and it pulls harder. Stop it crossing itself and the coil swells.',
      controls: controls,
      // Hands on the scene: a tap on the fixed end shakes out a fresh chain (the pull is a force, so no drag).
      handles: [ { key: 'shake', at: function () { return [X0, Y0, 0]; } } ],
      build: function (g) {
        var dark = PW.mat(C.slate, { rough: 0.8, emissive: 0.12 }), steel = PW.mat(C.steel, { metal: 0.6, rough: 0.4 });
        var i, flat;

        // The post that holds one end of the chain.
        var foot = box(0.9, 0.16, 0.9, dark);
        foot.position.set(X0, 0.08, 0);
        var post = cyl(0.045, 0.07, Y0 - 0.16, dark, 10);
        post.position.set(X0, 0.16 + (Y0 - 0.16) / 2, 0);
        var clampBall = ball(0.1, steel);
        clampBall.position.set(X0, Y0, 0);
        g.add(foot, post, clampBall);
        g.add(place(PW.label('fixed end', { h: 0.2, color: css(C.steel) }), X0 - 0.75, Y0 + 0.05, 0));

        // The chain: one line through all the joints and one small bead on each joint.
        chain = dynLine(NMAX + 1, C.paper, 0.9);
        beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), PW.mat(C.sky, { emissive: 0.45, rough: 0.5 }), NMAX + 1);
        beads.frustumCulled = false;
        endBall = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), PW.mat(C.amber, { emissive: 0.6 }));
        lineR = dynLine(2, C.amber, 0.95);
        headR = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 12), PW.mat(C.amber, { emissive: 0.6 }));
        arrF = PW.arrow(C.coral);
        lblR = PW.label('R', { h: 0.3, color: css(C.amber) });
        lblF = PW.label('f', { h: 0.26, color: css(C.coral) });
        g.add(chain, beads, endBall, lineR, headR, arrF, lblR, lblF);

        // The size of an ideal coil: a faint ball of radius √N·b round the fixed end.
        coil = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), basic(C.sky, 0.07));
        coil.position.set(X0, Y0, 0);
        flat = [];
        for (i = 0; i < 64; i++) flat.push(new THREE.Vector3(Math.cos(i * TAU / 64), Math.sin(i * TAU / 64), 0));
        coilRing = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(flat),
          new THREE.LineBasicMaterial({ color: C.sky, transparent: true, opacity: 0.4 }));
        coilRing.position.set(X0, Y0, 0);
        lblCoil = PW.label('ideal coil: √N·b', { h: 0.2, color: css(C.sky) });
        g.add(coil, coilRing, lblCoil);

        // Ruler along the pull: marks at quarters of the full length N·b.
        var rail = box(XR - X0, 0.05, 0.1, dark);
        rail.position.set((XR + X0) / 2, RY - 0.03, 0);
        ticks = segs(new Array(30).fill(0), C.paper, 0.85);
        ticks.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
        g.add(rail, ticks);
        ['0', '¼', '½', '¾', 'full length'].forEach(function (t, k) {
          tickLab[k] = place(PW.label(t, { h: 0.2, color: css(C.steel) }), X0, RY + 0.38, 0);
          g.add(tickLab[k]);
        });
        g.add(place(PW.label('share of the full length N·b', { h: 0.18, color: css(C.steel) }), X0 - 1.55, RY, 0.9));
        markL = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 10), PW.mat(C.mint, { emissive: 0.6 }));
        markL.position.set(X0, RY - 0.2, 0);
        lblL = place(PW.label('Langevin law', { h: 0.2, color: css(C.mint) }), X0, RY - 0.5, 0);
        markM = ball(0.07, PW.mat(C.amber, { emissive: 0.6 }));
        markM.position.set(X0, RY + 0.03, 0);
        g.add(markL, lblL, markM);

        // The chain as a spring: from the post to a block under the free end.
        drop = dynLine(2, C.steel, 0.45);
        spring = dynLine(NSP, C.amber, 0.9);
        block = box(0.12, 0.3, 0.12, PW.mat(C.amber, { emissive: 0.4 }));
        block.position.set(X0, SY, 0);
        lblK = place(PW.label('', { h: 0.2, color: css(C.amber) }), X0 + 1.9, SY + 0.36, 0);
        g.add(drop, spring, block, lblK);

        // Scale bar in segments.
        var white = basic(C.white);
        bar = box(1, 0.04, 0.04, white);
        capL = box(0.04, 0.2, 0.04, white);
        capR = box(0.04, 0.2, 0.04, white);
        var scaleG = new THREE.Group();
        scaleG.position.set(-3.5, 0.3, 2.7);
        scaleG.add(bar, capL, capR);
        barLab = place(PW.label('', { h: 0.2 }), -3.5, 0.6, 2.7);
        g.add(scaleG, barLab);

        // Thermometer.
        var th = new THREE.Group();
        th.position.set(4.3, 0, 2.6);
        var board = box(0.34, 2.5, 0.05, dark);
        board.position.set(0, 1.4, -0.06);
        var bulb = ball(0.13, PW.mat(C.coral, { emissive: 0.5 }));
        bulb.position.set(0, 0.38, 0);
        fill = box(0.09, 1, 0.09, PW.mat(C.coral, { emissive: 0.5 }));
        fill.position.set(0, 0.95, 0);
        flat = [];
        for (i = 0; i <= 3; i++) flat.push(0.06, 0.65 + i * 0.6, 0, 0.17, 0.65 + i * 0.6, 0);
        th.add(board, bulb, fill, segs(flat, C.paper, 0.8));
        th.add(place(PW.label('200 K', { h: 0.18, color: css(C.steel) }), 0.55, 0.65, 0));
        th.add(place(PW.label('500 K', { h: 0.18, color: css(C.steel) }), 0.55, 2.45, 0));
        lblT = place(PW.label('', { h: 0.22, color: css(C.coral) }), 0, 2.95, 0);
        th.add(lblT);
        g.add(th);

        stateLab = place(PW.label('', { h: 0.26 }), 0.4, 7.5, 0);
        g.add(stateLab);

        begin(defaults(controls));
        // Voyage: the free end, the clamp at the fixed end, the block under the spring and the ideal-coil ball travel on.
        this.anchors = { endBall: endBall, clamp: clampBall, block: block, coil: coil };
        this.voyageStands = [foot, post];
      },
      reset: begin,
      update: function (dt, p) {
        if (changed(p)) {
          // The hard-bead chain does not care about temperature: keep it, and only update the labels.
          var onlyT = s.saw && p.N === s.pN && p.f === s.pf && !!p.avoid === s.avoid && (p.shake || 0) === s.shake;
          if (!onlyT) { begin(p); return; }
          s.pT = p.T;
          s.T = clamp(Number(p.T) || T0, 200, 500);
          layout();
        }
        if (dt > 0) step();
        drawChain();
      },
      readout: function () {
        var N = s.N, n = s.cnt, L = langevin(s.a), rms = Math.sqrt(s.sR2 / n) * B_NM, rg = Math.sqrt(s.sRg2 / n) * B_NM;
        var ideal = Math.sqrt(N) * B_NM, sawR = SAW_A * Math.pow(N, NU) * B_NM;
        return [
          ['Mean extension ⟨x⟩', fmt(s.sx / n * B_NM, 1) + ' nm (Langevin law: ' + fmt(N * L * B_NM, 1) + ' nm)'],
          ['Force', fmt(s.f * F_UNIT, 2) + ' pN (f·b/k_BT = ' + fmt(s.a, 2) + ')'],
          ['RMS end-to-end distance', fmt(rms, 1) + ' nm (' + (s.saw ? fmt(SAW_A, 2) + '·N^0.588·b = ' + fmt(sawR, 1)
            : (s.a > 0 ? 'at zero pull ' : '') + '√N·b = ' + fmt(ideal, 1)) + ' nm)'],
          ['Radius of gyration', fmt(rg, 2) + ' nm (' + (s.saw ? 'ideal chain ' : s.a > 0 ? 'at zero pull ' : '') + '√(N/6)·b = ' + fmt(ideal / Math.sqrt(6), 2) + ' nm)'],
          ['Spring constant 3k_BT/(N·b²)', fmt(3 * KB * s.T / (N * B_NM * B_NM), 4) + ' pN/nm']
        ];
      },
      readoutCore: 2,
      data: function () {
        var rows = dataRows(dpool, NLA, 3), mean = s.cnt ? s.sx / s.cnt / s.N : 0;
        for (var i = 0; i < NLA; i++) { rows[i][0] = laX[i]; rows[i][1] = laY[i]; rows[i][2] = laX[i] / 3; }
        return { title: 'Force against extension. Measured now: f·b/k_BT = ' + fmt(s.a, 2) + ', ⟨x⟩/(N·b) = ' + fmt(mean, 3),
          cols: ['force f*b/(k_B*T)', 'extension x/(N*b), Langevin', 'extension x/(N*b), Hooke a/3'], rows: rows };
      },
      panel: {
        title: 'Force against extension; coil sizes at zero pull',
        draw: function (ctx, w, h) {
          var two = s.f < 1e-9, wl = two ? Math.floor(w * 0.53) : w;
          forceExtension(ctx, wl, h, two);
          if (two) {
            ctx.save();
            ctx.translate(wl, 0);
            histogram(ctx, w - wl, h);
            ctx.restore();
          }
        }
      },
      deep: {
        eqs: [
          { tex: String.raw`\mathbf{R} = \sum_{i=1}^{N}\mathbf{b}_i, \qquad \langle R^2\rangle = \sum_{i,j}\langle\mathbf{b}_i\cdot\mathbf{b}_j\rangle = N b^2`,
            note: 'N steps of length b in independent random directions end a distance √N·b from the start, not N·b.' },
          { tex: String.raw`P(\mathbf{R}) = \left(\frac{3}{2\pi N b^2}\right)^{3/2}\exp\!\left(-\frac{3R^2}{2Nb^2}\right), \qquad S(\mathbf{R}) = k_B\ln P = \text{const} - \frac{3k_B R^2}{2Nb^2}`,
            note: 'For a long chain the end-to-end vector is Gaussian. Its logarithm counts the shapes: the entropy.' },
          { tex: String.raw`f = -T\,\frac{\partial S}{\partial R} = \frac{3k_BT}{N b^2}\,R`,
            note: 'The chain is a spring. Its stiffness is proportional to the temperature.' },
          { tex: String.raw`z_1 = \int e^{\,a\cos\theta}\,d\Omega = \frac{4\pi\sinh a}{a}, \qquad \frac{\langle x\rangle}{N b} = \frac{d\ln z_1}{da} = \coth a - \frac{1}{a}, \qquad a = \frac{f b}{k_BT}`,
            note: 'The exact answer for any force: the Langevin function. It starts as a/3 and levels off at 1.' },
          { tex: String.raw`\frac{F(R)}{k_BT} \simeq \frac{3R^2}{2Nb^2} + \frac{v\,N^2}{2R^3} \quad\Rightarrow\quad R \sim b\,N^{3/5} \qquad (\text{accurate value: } \nu = 0.588)`,
            note: 'Flory: a chain that cannot overlap itself trades stretching against crowding and swells.' },
          { tex: String.raw`G = n\,k_BT, \qquad \langle\mathbf{t}(s)\cdot\mathbf{t}(0)\rangle = e^{-s/\ell_p}, \qquad b = 2\,\ell_p`,
            note: 'Rubber with n strands per volume has shear modulus n·k_BT. A stiff chain forgets its direction over the persistence length.' }
        ],
        derive: [
          String.raw`Model the chain as \(N\) rigid segments of length \(b\), each free to point anywhere. The end-to-end vector is \(\mathbf{R} = \sum\mathbf{b}_i\). Different segments are independent, so \(\langle\mathbf{b}_i\cdot\mathbf{b}_j\rangle = 0\) for \(i \neq j\) and \(\langle R^2\rangle = N b^2\).`,
          String.raw`A sum of many independent steps is Gaussian (the central limit theorem). Each component of \(\mathbf{R}\) has variance \(Nb^2/3\), which gives \(P(\mathbf{R})\) above. The chance of a distance \(R\) is \(4\pi R^2 P \propto R^2 e^{-3R^2/2Nb^2}\), with its peak at \(R = \sqrt{2N/3}\,b\). The radius of gyration follows the same way: \(\langle R_g^2\rangle = Nb^2/6\).`,
          String.raw`All shapes have the same energy, so the free energy is \(F = -TS\) and \(S(\mathbf{R}) = k_B\ln P(\mathbf{R}) + \text{const}\). Holding the ends a distance \(R\) apart takes the force \(f = \partial F/\partial R = 3k_BT\,R/(Nb^2)\). No bond is stretched. The chain pulls back only because a straighter chain has fewer shapes.`,
          String.raw`The exact law comes from one segment in the field. Its energy is \(-f b\cos\theta\), so its partition function is \(z_1 = 4\pi\sinh a/a\) with \(a = fb/k_BT\). Then \(\langle\cos\theta\rangle = d\ln z_1/da = \coth a - 1/a\) and \(\langle x\rangle = Nb\,(\coth a - 1/a)\). For small \(a\) this is \(a/3\), the Gaussian spring again. For large \(a\) it is \(1 - 1/a\): the chain cannot be longer than \(Nb\).`,
          String.raw`The spring constant \(3k_BT/(Nb^2)\) grows with \(T\). At a fixed force a hot chain is shorter, and a rubber band under a fixed load contracts when heated. A metal spring does the opposite, because its force comes from energy and not from entropy.`,
          String.raw`A real chain cannot pass through itself. Flory added the cost of crowding: \(N\) segments, each of volume \(v\), in a coil of volume \(R^3\) repel with energy about \(k_BT\,vN^2/2R^3\). Minimising the sum with the spring term gives \(R \sim N^{3/5}\). Renormalisation-group theory and large simulations give \(\nu = 0.588\). The island's bead chain follows \(R_{\text{rms}} \approx 1.29\,N^{0.588}\,b\) to within 3 % from \(N = 50\) to \(600\).`,
          String.raw`Rubber is a network of such chains tied together at cross-links. Each strand between two links is one entropic spring, so the shear modulus is \(G = n\,k_BT\) with \(n\) strands per unit volume. Real chains are not freely jointed, but any long flexible chain behaves like one with a suitable segment: the Kuhn length \(b = 2\ell_p\), twice the persistence length.`,
          String.raw`On the island \(b = 1\) nm, so the unit of force \(k_BT/b\) is 4.14 pN at 300 K, and the force slider counts in that unit whatever the temperature. Each frame a few segments get new directions from \(p(\cos\theta) \propto e^{a\cos\theta}\) by inverting its cumulative distribution, so the chain on show is always a fair sample. The averages also take in 16 unseen chains per frame from the same law. The self-avoiding chain has hard beads of diameter \(b\) on its joints and moves by pivot turns of its tail.`
        ],
        tryIt: [
          'Leave the pull at zero with N = 150 and wait a few seconds. Expected: the RMS end-to-end distance settles at 12.2 nm, which is √150, although the chain is 150 nm long. The radius of gyration settles at 5.0 nm, and the histogram fills the curve with its peak near 0.82.',
          'Set the pull to 0.5, then 2, then 6. Expected: the mean extension is 16 %, 54 % and 83 % of the full length (24.6, 80.6 and 125.0 nm). The first point lies on the dashed Hooke line; the others bend below it as the chain runs out of slack.',
          'Hold the pull at 2 (8.28 pN) and move the temperature from 200 K to 500 K. Expected: the extension falls from 100.7 nm to 54.9 nm, and the spring constant rises from 0.055 to 0.138 pN/nm. The hot chain pulls back harder.',
          'Set the pull to zero and switch on "cannot cross itself", first with N = 150, then with N = 600. Expected: the coil swells past the faint ball. For N = 150 the RMS distance doubles, from 12.2 nm to about 24.6 nm. At N = 600 the ratio is larger still, about 2.3, because 0.588 beats 0.5.'
        ],
        facts: [
          'A stretched rubber band pulls harder when it is heated. Gough saw this in 1805 and Joule measured it in 1859: the Gough–Joule effect.',
          'The persistence length of double-stranded DNA is about 50 nm. The DNA of one human cell is about 2 m long.',
          'Staudinger showed that polymers are true giant molecules, not loose clumps of small ones, and won the Nobel Prize in Chemistry in 1953. Flory won it in 1974.'
        ],
        refs: [
          'Rubinstein and Colby, Polymer Physics',
          'de Gennes, Scaling Concepts in Polymer Physics',
          'Phillips, Kondev, Theriot and Garcia, Physical Biology of the Cell'
        ],
        hood: {
          model: String.raw`A freely jointed chain: \( N \) rigid segments of length \( b = 1 \) nm, directions independent. A force \( f \) along \( +x \) weights each segment by \( p(\cos\theta) \propto e^{a\cos\theta} \), \( a = fb/k_BT \). The slider counts force in units of \( k_B\times300\ \mathrm{K}/b = 4.14 \) pN, so \( a = (\text{slider})\times 300/T \), with \( k_B = 0.01380649 \) pN·nm/K. With "cannot cross itself" on, and only at zero pull, the chain instead carries hard beads of diameter \( b \) on its joints: any two beads closer than \( b \) are forbidden. Clamps: \( 20 \le N \le 600 \), force 0 to 8, \( 200 \le T \le 500 \) K.`,
          method: String.raw`There is no equation of motion. Segment directions are drawn exactly by inverting the cumulative distribution, \( \cos\theta = 1 + \ln[u + (1-u)e^{-2a}]/a \) for uniform \( u \), with a uniform azimuth. Each frame the chain on show has about \( N/60 \) of its segments redrawn, so it always is a fair sample, and 16 unseen chains are drawn whole to feed the averages. The self-avoiding chain uses pivot moves: the tail beyond a random bead is turned about a random axis and kept only if no beads overlap. It starts as a straight rod crumpled by \( 8N + 200 \) pivots; the chain on show then takes 3 small pivots (up to 0.5 rad) per frame, and an unseen twin takes 24 pivots of any angle and is measured 6 times. Any change of a control starts a fresh chain and empty averages.`,
          observables: String.raw`All rows are averages over every sample since the last change: 17 per frame for the ideal chain (the visible one plus 16), 7 for the self-avoiding one. RMS end-to-end distance is \( \sqrt{\langle R^2\rangle} \); the radius of gyration is over the \( N+1 \) joints; mean extension is the mean \( x \) of the free end, beside the Langevin value \( Nb(\coth a - 1/a) \). The spring constant is the formula \( 3k_BT/Nb^2 \), not a fit. The histogram bins \( R/(\sqrt{N}\,b) \) in 40 bins up to 4 against the Gaussian curve. The self-avoiding reference \( 1.29\,N^{0.588}b \) has a prefactor fitted to this code's own runs (1.26 at \( N = 50 \) to 1.31 at 600).`,
          units: String.raw`Lengths in nm with \( b = 1 \) nm, forces in pN, temperature in kelvin; these are real for a chain whose Kuhn length is 1 nm. The picture rescales with every setting: a segment is drawn \( \min(2/\sqrt{N},\ 6.6/(N L(a) + 2\sqrt{N})) \) metres long, \( L \) being the Langevin function, so a stretched chain still fits and the scale bar changes. There is no time: a frame is a new sample, not a step of motion, and the speed of the wriggling means nothing.`,
          limits: String.raw`No dynamics, so nothing here says how fast a coil relaxes or how a melt flows. No bending stiffness: stiff chains such as DNA follow the worm-like chain, whose force rises as \( 1/(1-x/L)^2 \) near full stretch instead of the \( 1/(1-x/L) \) found here. Segments cannot stretch, so the force diverges at full length where real bonds would give. Self-avoidance is switched off under tension, which removes the intermediate regime where a swollen chain stretches as \( f^{2/3} \) (Pincus). Solvent quality, charge and other chains are absent; in a melt the swelling is screened and chains are ideal again.`,
          open: String.raw`Knots and entanglement. How often a long chain is knotted, how knots move and untie, and how a few proteins manage to fold into knotted shapes are active questions. In melts of long chains the tube picture of de Gennes, Doi and Edwards explains much of the flow but not all of it. The swelling exponent itself has no exact value in three dimensions: the best estimate is numerical, \( \nu = 0.58759700(40) \) (Clisby and Dünweg, 2016), refining \( 0.587597(7) \) (Clisby, 2010).`,
          primary: [
            'W. Kuhn, Kolloid-Z. 68, 2 (1934)',
            'W. Kuhn and F. Grün, Kolloid-Z. 101, 248 (1942)',
            'P. J. Flory, J. Chem. Phys. 17, 303 (1949)',
            'N. Madras and A. D. Sokal, J. Stat. Phys. 50, 109 (1988)',
            'N. Clisby, Phys. Rev. Lett. 104, 055702 (2010)'
          ]
        }
      }
    });
  })();
})();
