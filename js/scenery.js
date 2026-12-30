(function () {
  'use strict';

  var PW = window.PW = window.PW || {};
  var TAU = Math.PI * 2;
  var TAG = '[Science Trail scenery] ';

  var reduce = false;         // prefers-reduced-motion
  var clock = 0;              // s, scenery clock; runs slow under reduced motion
  var alt = -1;               // 0 = dusk air .. 1 = space; -1 until the first frame
  var altLo = 22, altHi = 110;   // m, camera heights where the sky starts and finishes turning to space
  var sceneRef = null, canvasEl = null, far = null;
  var tickers = [];           // { name, fn(dt, time, camera, alt), dead }
  var built = false;
  var U = null;               // shared uniform objects, one { value } each
  var fogCol = null, FOG_LO = null, FOG_HI = null;
  var _m, _q, _e, _v, _s, _v2, _v3, _mb;

  /* ------------------------------------------------------------------ utilities */

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(a, r) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = (r() * (i + 1)) | 0, t = a[i];
      a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pal(name, fallback) { return (PW.C && PW.C[name] !== undefined) ? PW.C[name] : fallback; }
  function css(hex) { return '#' + ('000000' + hex.toString(16)).slice(-6); }
  function stdMat(hex, opts) {
    if (typeof PW.mat === 'function') return PW.mat(hex, opts);
    opts = opts || {};
    var m = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: opts.rough === undefined ? 0.6 : opts.rough,
      metalness: opts.metal === undefined ? 0.1 : opts.metal
    });
    if (opts.emissive) { m.emissive.setHex(hex); m.emissiveIntensity = opts.emissive; }
    if (opts.opacity !== undefined && opts.opacity < 1) { m.transparent = true; m.opacity = opts.opacity; }
    return m;
  }
  // Scales a hex colour by k, then moves it towards white by lift (0..1).
  function shade(hex, k, lift) {
    var r = ((hex >> 16) & 255) * k, g = ((hex >> 8) & 255) * k, b = (hex & 255) * k;
    lift = lift || 0;
    r += (255 - r) * lift; g += (255 - g) * lift; b += (255 - b) * lift;
    return (Math.round(clamp(r, 0, 255)) << 16) | (Math.round(clamp(g, 0, 255)) << 8) | Math.round(clamp(b, 0, 255));
  }
  function tone(part, key, fallback) {
    return (part && part.tone && typeof part.tone[key] === 'number') ? part.tone[key] : fallback;
  }
  function guard(name, fn) {
    try { return fn(); } catch (e) { console.error(TAG + name + ' failed', e); return null; }
  }
  function addTicker(name, fn) { tickers.push({ name: name, fn: fn, dead: false }); }

  function applyMotion() {
    if (!U) return;
    U.twinkle.value = reduce ? 0.04 : 0.32;
    U.flick.value = reduce ? 0 : 0.12;
  }

  function init() {
    if (U) return;
    _m = new THREE.Matrix4(); _mb = new THREE.Matrix4();
    _q = new THREE.Quaternion(); _e = new THREE.Euler();
    _v = new THREE.Vector3(); _s = new THREE.Vector3(); _v2 = new THREE.Vector3(); _v3 = new THREE.Vector3();
    // Sky and fog colours are display values: custom shaders and r128 fog both write them unencoded.
    FOG_LO = new THREE.Color(0x252b62);
    FOG_HI = new THREE.Color(0x05060f);
    fogCol = FOG_LO.clone();
    U = {
      time: { value: 0 },          // s
      alt: { value: 0 },           // 0..1
      px: { value: 1 },            // renderer pixel ratio (engine caps it at 1.5)
      halfH: { value: 400 },       // px, half the drawing-buffer height
      twinkle: { value: 0.32 },
      flick: { value: 0.12 },
      fogColor: { value: fogCol },
      fogD: { value: 0.0032 }      // 1/m, FogExp2 density
    };
    try {
      var mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq) {
        reduce = !!mq.matches;
        var onMq = function (ev) { reduce = !!ev.matches; applyMotion(); };
        if (mq.addEventListener) mq.addEventListener('change', onMq);
        else if (mq.addListener) mq.addListener(onMq);
      }
    } catch (e) { /* matchMedia missing: full motion */ }
    applyMotion();
  }

  /* ------------------------------------------------------------------ procedural textures */

  function hash2(ix, iy, s) {
    var h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 362437)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  // Value noise in 0..1. perX > 0 makes it periodic in x with that lattice period (integer).
  function vnoise(x, y, s, perX) {
    var ix = Math.floor(x), iy = Math.floor(y);
    var fx = x - ix, fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    var x0 = ix, x1 = ix + 1;
    if (perX) { x0 = ((x0 % perX) + perX) % perX; x1 = ((x1 % perX) + perX) % perX; }
    var a = hash2(x0, iy, s), b = hash2(x1, iy, s), c = hash2(x0, iy + 1, s), d = hash2(x1, iy + 1, s);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(x, y, s, oct, perX) {
    var v = 0, amp = 0.5, f = 1, norm = 0;
    for (var o = 0; o < oct; o++) {
      v += amp * vnoise(x * f, y * f, s + o * 17, perX ? perX * f : 0);
      norm += amp; amp *= 0.5; f *= 2;
    }
    return v / norm;
  }

  // Power-of-two sizes only, so WebGL1 never has to resize.
  function canvasTex(w, h, paint) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d');
    if (paint) paint(ctx, w, h);
    var tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex._ctx = ctx;
    return tex;
  }

  // Opaque RGB on black, for additive blending. cA, cB: [r, g, b] in 0..255.
  function paintNebula(ctx, w, h, seed, cA, cB) {
    var img = ctx.createImageData(w, h), d = img.data, k = 0;
    for (var j = 0; j < h; j++) {
      var y = j / (h - 1) * 2 - 1;
      for (var i = 0; i < w; i++, k += 4) {
        var x = i / (w - 1) * 2 - 1;
        d[k] = d[k + 1] = d[k + 2] = 0; d[k + 3] = 255;
        var edge = 1 - (x * x + y * y);
        if (edge <= 0) continue;
        var wx = x + (fbm(x * 1.3 + 7, y * 1.3 + 3, seed, 2) - 0.5) * 0.9;
        var wy = y + (fbm(x * 1.3 - 5, y * 1.3 + 11, seed + 50, 2) - 0.5) * 0.9;
        var r2 = wx * wx * 1.2 + wy * wy * 1.7;
        if (r2 >= 1) continue;
        var shape = (1 - r2) * (1 - r2) * (edge < 0.35 ? edge / 0.35 : 1);
        var n = fbm(wx * 3.2 + 20, wy * 3.2 + 20, seed + 100, 4);
        var ridge = 1 - Math.abs(2 * fbm(wx * 2.2 - 9, wy * 2.2 + 4, seed + 200, 3) - 1);
        var I = (Math.pow(n, 2.2) * 2.6 + Math.pow(ridge, 7) * 0.55) * shape;
        var mix = clamp((n - 0.35) * 2.2 + (wx + wy) * 0.25 + 0.5, 0, 1);
        var core = I * I * 150;
        d[k] = (cA[0] + (cB[0] - cA[0]) * mix) * I + core;
        d[k + 1] = (cA[1] + (cB[1] - cA[1]) * mix) * I + core;
        d[k + 2] = (cA[2] + (cB[2] - cA[2]) * mix) * I + core;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // u wraps (period 8 lattice cells); the galactic bulge sits at u = 0.5, away from the seam.
  function paintMilkyWay(ctx, w, h) {
    var img = ctx.createImageData(w, h), d = img.data, k = 0, per = 8;
    for (var j = 0; j < h; j++) {
      var v = (j + 0.5) / h * 2 - 1;
      for (var i = 0; i < w; i++, k += 4) {
        var u = (i + 0.5) / w, du = u - 0.5;
        var bulge = Math.exp(-du * du / 0.012);
        var wd = 0.30 + 0.28 * bulge;
        var win = (1 - v * v) * (1 - v * v);
        var prof = Math.exp(-(v * v) / (wd * wd)) * win;
        var cl = fbm(u * per, v * 1.6 + 3, 11, 4, per);
        var lane = fbm(u * per * 2, v * 3 + 9, 23, 3, per * 2);
        var dark = smooth(0.5, 0.7, lane) * Math.exp(-(v - 0.06) * (v - 0.06) / 0.05);
        var I = prof * (0.22 + 1.9 * cl * cl) * (0.95 + 0.6 * bulge) * (1 - 0.8 * dark);
        var warm = clamp(bulge * prof * 0.9 + (cl - 0.5) * 0.3, 0, 1);
        d[k] = (150 + 105 * warm) * I;
        d[k + 1] = (165 + 50 * warm) * I;
        d[k + 2] = (255 - 75 * warm) * I;
        d[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // White puff, alpha only matters. Every blob stays inside the canvas so the quad edge is clear.
  function paintPuff(ctx, w, h) {
    var r = rng(91);
    for (var i = 0; i < 26; i++) {
      var a = r() * TAU, dist = Math.pow(r(), 0.7) * w * 0.2;
      var x = w / 2 + Math.cos(a) * dist * 1.2, y = h / 2 + Math.sin(a) * dist * 0.85;
      var rad = w * (0.10 + r() * 0.14);
      var g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(255,255,255,0.24)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function paintGlow(ctx, w, h) {
    var g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  /* ------------------------------------------------------------------ sky dome, stars, Milky Way */

  function buildDome() {
    var dome = new THREE.Mesh(
      new THREE.SphereGeometry(2000, 32, 20),      // inside the 2500 m far plane
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false,
        uniforms: { uAlt: U.alt },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: [
          'uniform float uAlt; varying vec3 vDir;',
          'void main(){',
          '  vec3 d = normalize(vDir);',
          '  float h = d.y;',
          '  vec3 top = vec3(0.043, 0.063, 0.149), mid = vec3(0.153, 0.188, 0.416), hor = vec3(0.227, 0.184, 0.420);',
          '  vec3 c = mix(hor, mid, smoothstep(-0.05, 0.22, h));',
          '  c = mix(c, top, smoothstep(0.12, 0.75, h));',
          '  float az = 0.5 + 0.5 * dot(normalize(d.xz + vec2(1e-5)), vec2(-0.97, 0.25));',
          '  vec3 glow = mix(vec3(0.30, 0.16, 0.40), vec3(0.08, 0.36, 0.42), az);',
          '  c += glow * exp(-abs(h + 0.02) * 9.0) * 0.42;',
          '  c = mix(c, top * 0.8, 1.0 - smoothstep(-0.7, -0.10, h));',
          '  vec3 sp = mix(vec3(0.006, 0.008, 0.020), vec3(0.030, 0.034, 0.085), exp(-abs(h) * 5.0));',
          '  sp = mix(sp, vec3(0.035, 0.045, 0.120), (1.0 - smoothstep(-0.9, -0.05, h)) * 0.8);',
          '  c = mix(c, sp, uAlt);',
          '  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;',
          '  gl_FragColor = vec4(c, 1.0);',
          '}'
        ].join('\n')
      })
    );
    dome.renderOrder = -100;
    dome.frustumCulled = false;
    far.add(dome);
  }

  // Band frame shared by the star points and the soft band mesh:
  // direction(phi, beta) = cos(beta) * (cos(phi) * e1 + sin(phi) * e2) + sin(beta) * nrm, bulge at phi = PI.
  function bandFrame() {
    var bulge = new THREE.Vector3(0.35, 0.42, -0.84).normalize();
    var e1 = bulge.clone().negate();
    var nrm = new THREE.Vector3().crossVectors(e1, new THREE.Vector3(0.2, 1, 0.3)).normalize();
    var e2 = new THREE.Vector3().crossVectors(nrm, e1).normalize();
    return { e1: e1, e2: e2, nrm: nrm };
  }

  function buildStars(frame) {
    var r = rng(4242), NS = 3000, NB = 2400, n = NS + NB, R = 1800, i, k;
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3), sp = new Float32Array(n * 2);
    var tints = [[0.72, 0.80, 1.0], [0.86, 0.90, 1.0], [1, 1, 1], [1, 0.95, 0.84], [1, 0.86, 0.68], [1, 0.74, 0.58]];
    for (i = 0; i < NS; i++) {
      var u = r() * 2 - 1, a = r() * TAU, s = Math.sqrt(1 - u * u);
      k = i * 3;
      pos[k] = R * s * Math.cos(a); pos[k + 1] = R * u; pos[k + 2] = R * s * Math.sin(a);
      var mag = Math.pow(r(), 4);                     // few bright stars, many faint ones
      var tint = tints[(r() * tints.length) | 0], b = 0.5 + 0.5 * mag + r() * 0.2;
      col[k] = tint[0] * b; col[k + 1] = tint[1] * b; col[k + 2] = tint[2] * b;
      sp[i * 2] = 1.3 + 3.4 * mag;                    // px diameter before pixel ratio
      sp[i * 2 + 1] = r();
    }
    for (i = NS; i < n; i++) {
      var phi, dphi;
      do {
        phi = r() * TAU;
        dphi = phi - Math.PI;
      } while (r() > 0.4 + 0.6 * Math.exp(-dphi * dphi / 0.6));
      var sig = 0.10 + 0.07 * Math.exp(-dphi * dphi / 0.6);      // rad
      var beta = Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(TAU * r()) * sig;
      var cb = Math.cos(beta), sb = Math.sin(beta), cp = Math.cos(phi) * cb, sph = Math.sin(phi) * cb;
      k = i * 3;
      pos[k] = R * (cp * frame.e1.x + sph * frame.e2.x + sb * frame.nrm.x);
      pos[k + 1] = R * (cp * frame.e1.y + sph * frame.e2.y + sb * frame.nrm.y);
      pos[k + 2] = R * (cp * frame.e1.z + sph * frame.e2.z + sb * frame.nrm.z);
      var f = 0.3 + r() * 0.35, wm = r() * 0.25;
      col[k] = (0.82 + wm) * f; col[k + 1] = 0.86 * f; col[k + 2] = (1.0 - wm) * f;
      sp[i * 2] = 1.0 + r() * 0.6;
      sp[i * 2 + 1] = r();
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSP', new THREE.BufferAttribute(sp, 2));
    var stars = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uAlt: U.alt, uPx: U.px, uTwinkle: U.twinkle },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec3 aCol; attribute vec2 aSP;',
        'uniform float uTime, uAlt, uPx, uTwinkle;',
        'varying vec3 vCol;',
        'void main(){',
        '  vec3 d = normalize(position);',
        '  float tw = 1.0 + uTwinkle * sin(uTime * (0.6 + fract(aSP.y * 7.31) * 1.8) + aSP.y * 6.2832);',
        // Near the ground the air hides stars close to and below the horizon.
        '  float air = mix(smoothstep(-0.02, 0.30, d.y), 1.0, uAlt);',
        '  vCol = aCol * (0.42 + 0.58 * uAlt) * air * tw;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = aSP.x * uPx * (0.85 + 0.3 * uAlt);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vCol;',
        'void main(){',
        '  float r = length(gl_PointCoord - 0.5) * 2.0;',
        '  float a = 1.0 - smoothstep(0.15, 1.0, r);',
        '  gl_FragColor = vec4(vCol * a, 1.0);',
        '}'
      ].join('\n')
    }));
    stars.renderOrder = -56;
    stars.frustumCulled = false;
    far.add(stars);
  }

  // Sky layers that fade in after their texture is painted and brighten with altitude.
  var layers = [];
  function addLayer(mat, base, low) {
    var L = { mat: mat, base: base, low: low, k: 0, ready: false };
    mat.opacity = 0;
    layers.push(L);
    return L;
  }

  function buildMilkyWay(frame) {
    var tex = canvasTex(512, 64, null);
    tex.wrapS = THREE.RepeatWrapping;
    var R = 1700, H = 2 * R * Math.tan(24 * Math.PI / 180);
    var mat = new THREE.MeshBasicMaterial({
      map: tex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
      blending: THREE.AdditiveBlending
    });
    var band = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 64, 1, true), mat);
    // Cylinder angle 0 lies on local +Z and u = angle / TAU, so local (X, Y, Z) = (e2, nrm, e1).
    band.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(frame.e2, frame.nrm, frame.e1));
    band.renderOrder = -57;
    band.frustumCulled = false;
    far.add(band);
    var layer = addLayer(mat, 0.6, 0.3);
    setTimeout(function () {
      guard('Milky Way texture', function () {
        paintMilkyWay(tex._ctx, 512, 64);
        tex.needsUpdate = true;
        layer.ready = true;
      });
    }, 120);
  }

  function buildNebulae() {
    var geo = new THREE.PlaneGeometry(1, 1);
    var violet = [167, 139, 250], coral = [255, 107, 94], amber = [255, 181, 71];
    var defs = [
      { dir: [0.62, 0.30, 0.72], size: 900, a: violet, b: [90, 110, 255], base: 0.85, seed: 3 },
      { dir: [-0.30, 0.45, -0.84], size: 760, a: [45, 212, 191], b: [88, 196, 246], base: 0.8, seed: 8 },
      { dir: [0.86, 0.16, -0.48], size: 700, a: coral, b: amber, base: 0.75, seed: 15 },
      { dir: [-0.45, -0.30, 0.84], size: 1000, a: [120, 100, 255], b: [230, 120, 200], base: 0.7, seed: 21 }
    ];
    defs.forEach(function (d, i) {
      var tex = canvasTex(256, 256, null);
      var mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending
      });
      var m = new THREE.Mesh(geo, mat);
      m.position.set(d.dir[0], d.dir[1], d.dir[2]).normalize().multiplyScalar(1650);
      m.lookAt(0, 0, 0);
      m.rotateZ(i * 1.1 + 0.4);
      m.scale.set(d.size, d.size, 1);
      m.renderOrder = -58;
      far.add(m);
      var layer = addLayer(mat, d.base, 0.22);
      // Painted one per timer so the first frames are not held up.
      setTimeout(function () {
        guard('nebula texture ' + i, function () {
          paintNebula(tex._ctx, 256, 256, d.seed, d.a, d.b);
          tex.needsUpdate = true;
          layer.ready = true;
        });
      }, 250 + i * 160);
    });
  }

  /* ------------------------------------------------------------------ planet, ring, moon */

  var RING_GLSL = [
    // r in planet radii; the ring spans 1.35 .. 2.30.
    'float ringDens(float r){',
    '  float x = (r - 1.35) / 0.95;',
    '  if (x < 0.0 || x > 1.0) return 0.0;',
    '  float d = 0.55 + 0.25 * sin(x * 41.0) + 0.2 * sin(x * 97.0 + 1.3);',
    '  d *= smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.93, 1.0, x));',
    '  d *= 1.0 - 0.9 * smoothstep(0.50, 0.53, x) * (1.0 - smoothstep(0.58, 0.61, x));',
    '  return clamp(d, 0.0, 1.0);',
    '}'
  ].join('\n');

  // Additive on purpose: the night side adds nothing, so it takes the sky colour at dusk and is black in space,
  // while depthWrite still hides the stars behind the disc.
  function bodyMaterial(L, Lo, cA, cB, cC, bands, ring) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uL: { value: L }, uLo: { value: Lo }, uAlt: U.alt,
        uA: { value: new THREE.Vector3(cA[0], cA[1], cA[2]) },
        uB: { value: new THREE.Vector3(cB[0], cB[1], cB[2]) },
        uC: { value: new THREE.Vector3(cC[0], cC[1], cC[2]) },
        uBands: { value: bands }, uRing: { value: ring ? 1 : 0 }
      },
      transparent: true, depthWrite: true, blending: THREE.AdditiveBlending,
      vertexShader: [
        'varying vec3 vN; varying vec3 vP; varying vec3 vW;',
        'void main(){',
        '  vP = position;',
        '  vN = normalize((modelMatrix * vec4(normal, 0.0)).xyz);',
        '  vec4 w = modelMatrix * vec4(position, 1.0);',
        '  vW = w.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * w;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uL, uLo, uA, uB, uC; uniform float uAlt, uBands, uRing;',
        'varying vec3 vN; varying vec3 vP; varying vec3 vW;',
        RING_GLSL,
        'void main(){',
        '  vec3 n = normalize(vN);',
        '  vec3 p = normalize(vP);',
        '  float lon = atan(p.z, p.x);',
        '  float w = sin(p.y * 9.0 + lon * 2.0) * 0.5 + sin(lon * 5.0 - p.y * 4.0) * 0.25;',
        '  float b = sin(p.y * uBands + w * 0.9);',
        '  float b2 = sin(p.y * uBands * 2.7 + 1.3 + w * 1.7);',
        '  vec3 base = mix(uA, uB, 0.5 + 0.5 * b);',
        '  base = mix(base, uC, 0.35 * smoothstep(0.2, 1.0, b2));',
        '  vec3 sd = p - normalize(vec3(0.55, -0.32, 0.77));',
        '  base = mix(base, uC, 0.7 * exp(-dot(sd, sd) * 55.0));',
        '  float lit = smoothstep(-0.06, 0.55, dot(n, uL));',
        '  float sh = 1.0;',
        '  if (uRing > 0.5) {',
        // Unit sphere, ring plane y = 0: follow the light ray from the surface to the ring.
        '    float t = -p.y / uLo.y;',
        '    if (t > 0.0) { vec3 hp = p + uLo * t; sh = 1.0 - 0.75 * ringDens(length(hp.xz)); }',
        '  }',
        '  vec3 v = normalize(cameraPosition - vW);',
        '  float fr = pow(1.0 - max(dot(n, v), 0.0), 2.5);',
        '  vec3 col = base * lit * sh * (0.9 - 0.25 * fr) + uC * fr * lit * 0.35;',
        '  col *= 0.6 + 0.4 * uAlt;',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });
  }

  function buildPlanet(scene) {
    var L = new THREE.Vector3(30, 70, 40);
    scene.traverse(function (o) {
      if (o.isDirectionalLight && !L._found) {
        L.copy(o.position);
        if (o.target) L.sub(o.target.position);
        L._found = true;
      }
    });
    if (L.lengthSq() < 1e-6) L.set(30, 70, 40);
    L.normalize();

    var R = 115;                                            // m at 1200 m: about 11 degrees across
    var grp = new THREE.Group();
    grp.position.set(-0.96, 0.15, 0.24).normalize().multiplyScalar(1200);
    var ringN = new THREE.Vector3(0.45, 0.82, -0.35).normalize();
    grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), ringN);
    var Lo = L.clone().applyQuaternion(grp.quaternion.clone().conjugate());
    if (Math.abs(Lo.y) < 0.05) Lo.y = 0.05;                 // keeps the ring-shadow ray finite

    var planet = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32),
      bodyMaterial(L, Lo, [0.86, 0.60, 0.46], [0.50, 0.38, 0.62], [0.98, 0.84, 0.62], 15, true));
    planet.renderOrder = -60;
    grp.add(planet);

    var rg = new THREE.RingGeometry(R * 1.35, R * 2.30, 128, 1);
    rg.rotateX(-Math.PI / 2);
    var ring = new THREE.Mesh(rg, new THREE.ShaderMaterial({
      uniforms: { uLo: { value: Lo }, uRad: { value: R }, uAlt: U.alt },
      side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform vec3 uLo; uniform float uRad, uAlt; varying vec3 vP;',
        RING_GLSL,
        'void main(){',
        '  vec3 p = vP / uRad;',
        '  float r = length(p.xz);',
        '  float tc = -dot(p, uLo);',
        '  float dm = sqrt(max(dot(p, p) - tc * tc, 0.0));',
        '  float sh = tc > 0.0 ? smoothstep(0.96, 1.05, dm) : 1.0;',
        '  vec3 col = mix(vec3(0.95, 0.80, 0.66), vec3(0.62, 0.52, 0.72), smoothstep(1.35, 2.3, r));',
        '  col *= ringDens(r) * sh * (0.32 + 0.3 * abs(uLo.y)) * (0.6 + 0.4 * uAlt);',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    }));
    ring.renderOrder = -59;
    grp.add(ring);
    far.add(grp);

    var moon = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16),
      bodyMaterial(L, new THREE.Vector3(0, 1, 0), [0.70, 0.72, 0.80], [0.42, 0.44, 0.52], [0.85, 0.88, 1.0], 3, false));
    moon.position.set(-0.80, 0.29, 0.52).normalize().multiplyScalar(1150);
    moon.rotation.set(0.4, 1.1, 0.2);
    moon.renderOrder = -60;
    far.add(moon);
  }

  /* ------------------------------------------------------------------ shooting star */

  function buildShootingStar() {
    var R = 1500, LEN = 250, WID = 5, DUR = 0.8, ARC = 0.36;   // m, m, m, s, rad
    var mat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 } },
      side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform float uA; varying vec2 vUv;',
        'void main(){',
        '  float head = pow(vUv.x, 4.0) * (1.0 - smoothstep(0.96, 1.0, vUv.x));',
        '  float w = 1.0 - abs(vUv.y * 2.0 - 1.0);',
        '  gl_FragColor = vec4(mix(vec3(0.6, 0.75, 1.0), vec3(1.0), head) * head * w * w * uA, 1.0);',
        '}'
      ].join('\n')
    });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.scale.set(LEN, WID, 1);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -55;
    far.add(mesh);

    var A = new THREE.Vector3(), T = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    var basis = new THREE.Matrix4();
    var wait = 6 + Math.random() * 9, life = -1;           // s; life < 0 means idle

    addTicker('shooting star', function (dt, time, camera, altNow) {
      if (reduce) { mesh.visible = false; life = -1; return; }
      if (life < 0) {
        wait -= dt;
        if (wait > 0) return;
        var el = 0.3 + Math.random() * 0.8, az = Math.random() * TAU;
        A.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
        T.set(Math.random() - 0.5, -0.3 - Math.random() * 0.7, Math.random() - 0.5);
        T.addScaledVector(A, -T.dot(A)).normalize();
        life = 0;
        mesh.visible = true;
      }
      life += dt / DUR;
      if (life >= 1) {
        life = -1; mesh.visible = false; wait = 6 + Math.random() * 9;
        return;
      }
      var th = ARC * life, c = Math.cos(th), s = Math.sin(th);
      Z.copy(A).multiplyScalar(c).addScaledVector(T, s);       // unit, centre to head
      X.copy(A).multiplyScalar(-s).addScaledVector(T, c);      // unit, direction of travel
      mesh.position.copy(Z).multiplyScalar(R).addScaledVector(X, -LEN / 2);
      Z.negate();
      Y.crossVectors(Z, X);
      basis.makeBasis(X, Y, Z);
      mesh.quaternion.setFromRotationMatrix(basis);
      mat.uniforms.uA.value = Math.sqrt(Math.sin(Math.PI * life)) * (0.45 + 0.55 * altNow);
    });
  }

  /* ------------------------------------------------------------------ cloud sea */

  function buildClouds(scene) {
    var r = rng(77), N = 280, i;
    var base = new THREE.PlaneGeometry(1, 1);
    var g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    var off = new Float32Array(N * 3), par = new Float32Array(N * 4);
    for (i = 0; i < N; i++) {
      var rad = 25 + Math.sqrt(r()) * 520, a = r() * TAU;
      off[i * 3] = Math.cos(a) * rad;
      off[i * 3 + 1] = -42 + r() * 12;                      // m: puff centres between -42 and -30
      off[i * 3 + 2] = Math.sin(a) * rad;
      par[i * 4] = 40 + r() * 50;                           // m, puff width (flattened in the shader)
      par[i * 4 + 1] = 0.003 + r() * 0.005;                 // rad/s about the helix axis
      par[i * 4 + 2] = r();                                 // tint and bob phase
      par[i * 4 + 3] = 1 - smooth(380, 545, rad);           // the sea thins out at its edge
    }
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
    g.setAttribute('aParam', new THREE.InstancedBufferAttribute(par, 4));
    g.instanceCount = N;
    var tex = canvasTex(128, 128, paintPuff);
    var mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uAlt: U.alt, uMap: { value: tex }, uFog: U.fogColor, uFogD: U.fogD },
      transparent: true, depthWrite: false,
      vertexShader: [
        'attribute vec3 aOffset; attribute vec4 aParam;',
        'uniform float uTime;',
        'varying vec2 vUv; varying vec3 vK;',
        'void main(){',
        '  float ang = uTime * aParam.y;',
        '  float c = cos(ang), s = sin(ang);',
        '  vec3 o = vec3(aOffset.x * c - aOffset.z * s, aOffset.y + sin(uTime * 0.11 + aParam.z * 40.0) * 1.2, aOffset.x * s + aOffset.z * c);',
        // Flat when seen from the side so no puff reaches up to the first islands; round from above.
        '  float k = mix(0.38, 0.9, abs(normalize(o - cameraPosition).y));',
        '  vec4 mv = viewMatrix * vec4(o, 1.0);',
        '  mv.xy += position.xy * aParam.x * vec2(1.0, k);',
        '  vUv = uv;',
        '  vK = vec3(aParam.z, aParam.w, -mv.z);',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap; uniform vec3 uFog; uniform float uFogD, uAlt;',
        'varying vec2 vUv; varying vec3 vK;',
        'void main(){',
        '  float a = texture2D(uMap, vUv).a;',
        '  float d = vK.z;',
        '  float f = 1.0 - exp(-uFogD * uFogD * d * d);',
        '  vec3 lo = mix(vec3(0.16, 0.17, 0.40), vec3(0.24, 0.17, 0.40), vK.x);',
        '  vec3 hi = mix(vec3(0.52, 0.50, 0.82), vec3(0.80, 0.56, 0.70), vK.x);',
        '  vec3 col = mix(lo, hi, smoothstep(0.25, 0.95, vUv.y) * (0.4 + 0.6 * a));',
        '  col *= 1.0 - 0.55 * uAlt;',
        '  col = mix(col, uFog, f);',
        '  gl_FragColor = vec4(col, a * vK.y * smoothstep(8.0, 34.0, d) * 0.9);',
        '}'
      ].join('\n')
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    scene.add(mesh);
  }

  /* ------------------------------------------------------------------ rocks and motes */

  // Offsets depend on position only, so duplicated seam vertices stay welded.
  function jitter(geo, amt, xzOnly) {
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      var k = 1 + Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * amt;
      p.setXYZ(i, x * k, xzOnly ? y : y * k, z * k);
    }
    return geo;
  }

  function buildRocks(scene, top, islands, R) {
    // About three rocks for every 4 m of height on a helix of radius 50 m, more on a wider one: about 250 for
    // 50 islands.
    var r = rng(1337), N = Math.round(clamp((top + 42) * 0.75 * Math.pow(R / 50, 1.5), 150, 320)), inner = Math.round(N * 0.4), i, k, j;
    var geo = jitter(new THREE.DodecahedronGeometry(1, 0), 0.22);
    geo.computeVertexNormals();
    var mat = stdMat(0xffffff, { rough: 1, metal: 0 });     // colour comes per instance
    mat.flatShading = true;
    var mesh = new THREE.InstancedMesh(geo, mat, N);
    var tint = new THREE.Color();
    var pos = new Float32Array(N * 3), scl = new Float32Array(N * 3), axis = new Float32Array(N * 3);
    var ang = new Float32Array(N), spd = new Float32Array(N);
    for (i = 0; i < N; i++) {
      k = i * 3;
      // Two belts: inside the island ring (which has radius R), and beyond the widest station camera orbit (R + 40 m).
      var outer = i >= inner;
      var rad = outer ? R + 43 + r() * 60 : 11 + r() * (R - 25);
      var a = r() * TAU;
      var s = outer ? 0.8 + Math.pow(r(), 2) * 3.6 : 0.45 + Math.pow(r(), 2) * 1.6;
      pos[k] = Math.cos(a) * rad; pos[k + 1] = -18 + r() * (top + 42); pos[k + 2] = Math.sin(a) * rad;
      scl[k] = s * (0.7 + r() * 0.6); scl[k + 1] = s * (0.5 + r() * 0.5); scl[k + 2] = s * (0.7 + r() * 0.6);
      _v.set(r() - 0.5, r() - 0.5, r() - 0.5);
      if (_v.lengthSq() < 1e-4) _v.set(0, 1, 0);
      _v.normalize();
      axis[k] = _v.x; axis[k + 1] = _v.y; axis[k + 2] = _v.z;
      ang[i] = r() * TAU;
      spd[i] = (r() - 0.5) * 0.24 / s;                      // rad/s, big rocks turn slower
      // Each rock takes the rock tone of the part at its height.
      var near = null;
      for (j = 0; j < islands.length; j++) {
        if (!near || Math.abs(islands[j].y - pos[k + 1]) < Math.abs(near.y - pos[k + 1])) near = islands[j];
      }
      tint.setHex(shade(tone(near && near.part, 'rock', 0x1b2138), 1, 0.12 + r() * 0.1));
      mesh.setColorAt(i, tint);
    }
    // While an island is visited, the rocks behind it shrink away: they passed behind the labels and read as data.
    // A rock counts as behind when it lies within CLEAR of the line of sight, at any distance.
    var hide = new Float32Array(N), CLEAR = Math.cos(27 * Math.PI / 180), dir = new THREE.Vector3();
    function place(time, dt, camera, overview) {
      if (camera) camera.getWorldDirection(dir);
      var ease = 1 - Math.exp(-dt * 2.5);
      for (var n = 0; n < N; n++) {
        var q = n * 3;
        if (camera) {
          _v.set(pos[q], pos[q + 1], pos[q + 2]).sub(camera.position);
          var far = _v.length();
          var want = !overview && _v.dot(dir) > CLEAR * far ? 1 : 0;
          hide[n] = reduce ? want : hide[n] + (want - hide[n]) * ease;
        }
        ang[n] += spd[n] * dt;
        _v.set(axis[q], axis[q + 1], axis[q + 2]);
        _q.setFromAxisAngle(_v, ang[n]);
        _v.set(pos[q], pos[q + 1] + Math.sin(time * 0.25 + n) * 0.35, pos[q + 2]);
        _s.set(scl[q], scl[q + 1], scl[q + 2]).multiplyScalar(Math.max(1 - hide[n], 0.0001));
        _m.compose(_v, _q, _s);
        mesh.setMatrixAt(n, _m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    place(0, 0);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;                             // instances span the whole helix
    scene.add(mesh);
    addTicker('rocks', function (dt, time, camera, altNow, overview) { place(reduce ? 0 : time, reduce ? 0 : dt, camera, overview); });
  }

  function buildMotes(scene, islands) {
    if (!islands.length) return;
    var r = rng(2024), N = Math.max(400, Math.min(900, islands.length * 14)), i, k;
    var pos = new Float32Array(N * 3), col = new Float32Array(N * 3), seed = new Float32Array(N * 4);
    var tint = [null, pal('amber', 0xffb547), 0xe8c27a, pal('sky', 0x58c4f6), pal('violet', 0xa78bfa), 0x9be8c0, 0xd4f58a];
    var plain = pal('paper', 0xf2ead8);                     // parts without a tint of their own
    var c = new THREE.Color();
    for (i = 0; i < N; i++) {
      var isl = islands[(r() * islands.length) | 0];
      var a = r() * TAU, hr = 8.5 + r() * 9;                // m from the island centre: outside the demo disc
      k = i * 3;
      pos[k] = isl.x + Math.cos(a) * hr; pos[k + 1] = isl.y - 5 + r() * 15; pos[k + 2] = isl.z + Math.sin(a) * hr;
      c.setHex(tint[partId(isl.n, isl.part)] || plain).lerp(_white, 0.25 + r() * 0.4);
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      seed[i * 4] = r();                                    // phase
      seed[i * 4 + 1] = 0.05 + r() * 0.09;                  // m, diameter
      seed[i * 4 + 2] = 0.12 + r() * 0.25;                  // rad/s
      seed[i * 4 + 3] = 0.6 + r() * 1.2;                    // m, drift amplitude
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    var pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uHalfH: U.halfH, uPx: U.px, uFogD: U.fogD },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec3 aCol; attribute vec4 aSeed;',
        'uniform float uTime, uHalfH, uPx, uFogD;',
        'varying vec3 vCol;',
        'void main(){',
        '  float ph = aSeed.x * 6.2832, w = aSeed.z;',
        '  vec3 p = position + aSeed.w * vec3(sin(uTime * w + ph), 0.6 * sin(uTime * w * 0.7 + ph * 1.7), cos(uTime * w * 0.9 + ph * 2.3));',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  float d = max(-mv.z, 0.5);',
        '  gl_PointSize = clamp(aSeed.y * projectionMatrix[1][1] * uHalfH / d, 1.0, 7.0 * uPx);',
        '  float fade = exp(-uFogD * uFogD * d * d * 4.0) * smoothstep(1.5, 5.0, d);',
        '  vCol = aCol * fade * (0.5 + 0.3 * sin(uTime * 0.8 + ph * 3.0));',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vCol;',
        'void main(){',
        '  float a = max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0);',
        '  gl_FragColor = vec4(vCol * a * a, 1.0);',
        '}'
      ].join('\n')
    }));
    pts.frustumCulled = false;
    pts.renderOrder = 2;
    scene.add(pts);
  }

  /* ------------------------------------------------------------------ aurora */

  function buildAurora(scene, top, ov) {
    // The ribbon stays just inside the overview camera's orbit (ov is that camera's usual distance from the axis),
    // so the overview sees its far side behind the helix and never looks through its near side.
    var grow = Math.max(0, top - 158);
    var mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: U.time, uVis: { value: 0.1 },
        uBase: { value: top * 0.68 }, uHeight: { value: 40 + grow * 0.2 }, uRadius: { value: Math.max(210, ov * 0.8) }   // m
      },
      side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'uniform float uTime, uBase, uHeight, uRadius;',
        'varying vec2 vUv;',
        'void main(){',
        // Whole-number multiples of the angle only, so the ribbon closes on itself.
        '  float a = uv.x * 6.2832;',
        '  float r = uRadius + sin(a * 3.0 + uTime * 0.21) * 14.0 + sin(a * 7.0 - uTime * 0.33) * 6.0 + uv.y * 8.0 * sin(a * 2.0 + uTime * 0.15);',
        '  float y = uBase + uv.y * uHeight + sin(a * 5.0 + uTime * 0.27) * 5.0;',
        '  vUv = uv;',
        '  gl_Position = projectionMatrix * viewMatrix * vec4(cos(a) * r, y, sin(a) * r, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime, uVis;',
        'varying vec2 vUv;',
        'void main(){',
        '  float a = vUv.x * 6.2832;',
        '  float rays = 0.55 + 0.45 * sin(a * 36.0 + sin(a * 5.0 + uTime * 0.4) * 3.0);',
        '  rays *= 0.6 + 0.4 * sin(a * 9.0 - uTime * 0.23);',
        '  float vert = smoothstep(0.0, 0.08, vUv.y) * pow(1.0 - vUv.y, 1.6);',
        '  float gaps = smoothstep(0.25, 0.6, 0.5 + 0.5 * sin(a * 2.0 + 1.0 + uTime * 0.05));',
        '  vec3 col = mix(vec3(0.43, 0.91, 0.72), vec3(0.65, 0.55, 0.98), smoothstep(0.1, 0.9, vUv.y));',
        '  gl_FragColor = vec4(col * rays * vert * gaps * uVis, 1.0);',
        '}'
      ].join('\n')
    });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 160, 6), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -20;
    scene.add(mesh);
    addTicker('aurora', function (dt, time, camera, altNow) { mat.uniforms.uVis.value = 0.08 + 0.5 * altNow; });
  }

  /* ------------------------------------------------------------------ spire and part markers */

  function partColor(p, i) {
    if (typeof PW.levelColor === 'function' && p && p.from) return PW.levelColor(p.from);
    return [pal('amber', 0xffb547), pal('coral', 0xff6b5e), pal('violet', 0xa78bfa), pal('sky', 0x58c4f6), pal('mint', 0x6ee7b7)][i % 5];
  }

  function buildSpire(scene, top) {
    var y0 = -46, y1 = top + 46, H = y1 - y0;                // m
    var cols = [pal('amber', 0xffb547), pal('coral', 0xff6b5e), pal('violet', 0xa78bfa), pal('sky', 0x58c4f6), pal('mint', 0x6ee7b7)]
      .map(function (h) { return new THREE.Color(h); });
    function shell(radius, seg, gain, pw) {
      var mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, H, seg, 1, true),
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: U.time, uY0: { value: y0 }, uY1: { value: y1 }, uGain: { value: gain }, uPow: { value: pw },
            uC0: { value: cols[0] }, uC1: { value: cols[1] }, uC2: { value: cols[2] }, uC3: { value: cols[3] }, uC4: { value: cols[4] }
          },
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
          vertexShader: [
            'varying vec3 vN; varying float vY;',
            'void main(){',
            '  vN = normalMatrix * normal;',
            '  vec4 w = modelMatrix * vec4(position, 1.0);',
            '  vY = w.y;',
            '  gl_Position = projectionMatrix * viewMatrix * w;',
            '}'
          ].join('\n'),
          fragmentShader: [
            'uniform float uTime, uY0, uY1, uGain, uPow; uniform vec3 uC0, uC1, uC2, uC3, uC4;',
            'varying vec3 vN; varying float vY;',
            'void main(){',
            '  float f = clamp((vY - uY0) / (uY1 - uY0), 0.0, 1.0);',
            '  float face = pow(abs(normalize(vN).z), uPow);',
            '  float ends = smoothstep(0.0, 0.10, f) * (1.0 - smoothstep(0.86, 1.0, f));',
            '  float pulse = 0.82 + 0.18 * sin(vY * 0.35 - uTime * 1.6);',
            '  float g = f * 4.0;',
            '  vec3 c = g < 1.0 ? mix(uC0, uC1, g) : (g < 2.0 ? mix(uC1, uC2, g - 1.0) : (g < 3.0 ? mix(uC2, uC3, g - 2.0) : mix(uC3, uC4, g - 3.0)));',
            '  gl_FragColor = vec4(c * face * ends * pulse * uGain, 1.0);',
            '}'
          ].join('\n')
        })
      );
      mesh.position.y = (y0 + y1) / 2;
      mesh.renderOrder = -5;
      scene.add(mesh);
    }
    shell(0.22, 10, 0.85, 0.6);
    shell(1.8, 20, 0.2, 3.0);

    var glowTex = canvasTex(64, 64, paintGlow);
    function glint(y, size, hex, opacity) {
      var s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: hex, transparent: true, opacity: opacity, depthWrite: false, fog: false,
        blending: THREE.AdditiveBlending
      }));
      s.position.set(0, y, 0);
      s.scale.set(size, size, 1);
      s.renderOrder = -5;
      scene.add(s);
    }
    glint(-34, 80, pal('amber', 0xffb547), 0.4);            // where the spire leaves the cloud sea
    glint(top + 30, 26, pal('mint', 0x6ee7b7), 0.55);
  }

  function buildMarkers(scene, info, byN, R) {
    var parts = info.parts || PW.parts || [];
    var inner = new THREE.TorusGeometry(4.6, 0.09, 8, 64);
    var outer = new THREE.TorusGeometry(6.4, 0.035, 6, 72);
    var spin = [];                                          // the page names the parts in the overview
    parts.forEach(function (p, i) {
      guard('part marker ' + (i + 1), function () {
        var isl = byN[p.from];
        if (!isl) return;
        var hex = partColor(p, i);
        var mat = stdMat(hex, { emissive: 0.9, rough: 0.4 });
        var grp = new THREE.Group();
        grp.position.set(0, isl.y, 0);                      // the height where this part starts
        var a = new THREE.Mesh(inner, mat);
        a.rotation.x = Math.PI / 2;
        grp.add(a);
        var holder = new THREE.Group();
        var b = new THREE.Mesh(outer, mat);
        b.rotation.x = Math.PI / 2 + 0.22;
        holder.add(b);
        grp.add(holder);
        spin.push(holder);
        scene.add(grp);
      });
    });
    addTicker('part markers', function (dt, clockT, camera) {
      if (reduce) return;
      for (var i = 0; i < spin.length; i++) spin[i].rotation.y += dt * (i % 2 ? -0.16 : 0.16);
    });
  }

  /* ------------------------------------------------------------------ island props */

  var _white = null;

  function tpl(geo) {
    var pa = geo.attributes.position, pos = new Float32Array(pa.array), idx, i;
    if (geo.index) idx = Array.prototype.slice.call(geo.index.array);
    else { idx = []; for (i = 0; i < pa.count; i++) idx.push(i); }
    var y0 = Infinity, y1 = -Infinity;
    for (i = 1; i < pos.length; i += 3) { if (pos[i] < y0) y0 = pos[i]; if (pos[i] > y1) y1 = pos[i]; }
    geo.dispose();
    return { pos: pos, idx: idx, y0: y0, y1: y1 };
  }

  // Merges transformed templates into one indexed geometry with vertex colours: one draw call per material.
  function Batch() { this.p = []; this.c = []; this.i = []; this.n = 0; }
  Batch.prototype.vert = function (x, y, z, r, g, b) {
    this.p.push(x, y, z); this.c.push(r, g, b);
    return this.n++;
  };
  // c1 at the template's lowest y, c2 at its highest (hex ints).
  Batch.prototype.add = function (t, m, c1, c2) {
    if (c2 === undefined) c2 = c1;
    var e = m.elements, pos = t.pos, base = this.n, k, x, y, z, f;
    var r1 = ((c1 >> 16) & 255) / 255, g1 = ((c1 >> 8) & 255) / 255, b1 = (c1 & 255) / 255;
    var r2 = ((c2 >> 16) & 255) / 255, g2 = ((c2 >> 8) & 255) / 255, b2 = (c2 & 255) / 255;
    var span = (t.y1 - t.y0) || 1;
    for (k = 0; k < pos.length; k += 3) {
      x = pos[k]; y = pos[k + 1]; z = pos[k + 2];
      f = (y - t.y0) / span;
      this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      this.c.push(r1 + (r2 - r1) * f, g1 + (g2 - g1) * f, b1 + (b2 - b1) * f);
    }
    for (k = 0; k < t.idx.length; k++) this.i.push(base + t.idx[k]);
    this.n += pos.length / 3;
  };
  Batch.prototype.template = function () {
    var g = { pos: new Float32Array(this.p), idx: this.i, y0: Infinity, y1: -Infinity };
    for (var i = 1; i < g.pos.length; i += 3) { if (g.pos[i] < g.y0) g.y0 = g.pos[i]; if (g.pos[i] > g.y1) g.y1 = g.pos[i]; }
    return g;
  };
  Batch.prototype.mesh = function (mat) {
    if (!this.n) return null;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  };

  // Shared temp matrix: position, scale, Euler XYZ rotation, optional parent. Valid until the next xf call.
  function xf(px, py, pz, sx, sy, sz, rx, ry, rz, parent) {
    _e.set(rx || 0, ry || 0, rz || 0);
    _q.setFromEuler(_e);
    _v.set(px, py, pz);
    _s.set(sx, sy, sz);
    _m.compose(_v, _q, _s);
    if (parent) _m.premultiply(parent);
    return _m;
  }
  // Fresh parent matrix for a prop standing on the rim at angle a (z = rad * sin a, front is z > 0).
  function at(a, rad, yaw) {
    return new THREE.Matrix4().makeRotationY(yaw || 0).setPosition(Math.cos(a) * rad, 0, Math.sin(a) * rad);
  }

  // Thin three-sided strut from a to b, used for glowing edges.
  function beam(batch, ax, ay, az, bx, by, bz, rad, hex) {
    var dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-5) return;
    dx /= len; dy /= len; dz /= len;
    var ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = -dz; uy = 0; uz = dx; } else { ux = 0; uy = dz; uz = -dy; }
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    ux /= ul; uy /= ul; uz /= ul;
    var vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    var r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
    var base = batch.n, j;
    for (j = 0; j < 3; j++) {
      var c = Math.cos(j * TAU / 3) * rad, s = Math.sin(j * TAU / 3) * rad;
      var ox = ux * c + vx * s, oy = uy * c + vy * s, oz = uz * c + vz * s;
      batch.vert(ax + ox, ay + oy, az + oz, r, g, b);
      batch.vert(bx + ox, by + oy, bz + oz, r, g, b);
    }
    for (j = 0; j < 3; j++) {
      var j0 = base + j * 2, j1 = base + ((j + 1) % 3) * 2;
      batch.i.push(j0, j0 + 1, j1, j0 + 1, j1 + 1, j1);
    }
  }

  function tuftTemplate() {
    var r = rng(5), pos = [], idx = [], i;
    for (i = 0; i < 6; i++) {
      var a = i / 6 * TAU + r() * 0.8, lean = 0.1 + r() * 0.2, h = 0.6 + r() * 0.4, w = 0.045;
      var ca = Math.cos(a), sa = Math.sin(a), bx = ca * 0.1, bz = sa * 0.1, b = pos.length / 3;
      pos.push(bx - sa * w, 0, bz + ca * w, bx + sa * w, 0, bz - ca * w);
      pos.push(bx + ca * lean * 0.45 - sa * w * 0.6, h * 0.55, bz + sa * lean * 0.45 + ca * w * 0.6);
      pos.push(bx + ca * lean * 0.45 + sa * w * 0.6, h * 0.55, bz + sa * lean * 0.45 - ca * w * 0.6);
      pos.push(bx + ca * lean * 1.3, h, bz + sa * lean * 1.3);
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4);
    }
    return { pos: new Float32Array(pos), idx: idx, y0: 0, y1: 1 };   // reach from the centre <= 0.5
  }

  // Unit cog: outer radius 1, thickness 1 along +Y, lying on y = 0.
  function cogTemplate(teeth) {
    var s = new THREE.Shape(), step = TAU / teeth, r0 = 0.8, i, a;
    for (i = 0; i < teeth; i++) {
      a = i * step;
      if (i === 0) s.moveTo(r0 * Math.cos(a), r0 * Math.sin(a)); else s.lineTo(r0 * Math.cos(a), r0 * Math.sin(a));
      s.lineTo(Math.cos(a + step * 0.18), Math.sin(a + step * 0.18));
      s.lineTo(Math.cos(a + step * 0.42), Math.sin(a + step * 0.42));
      s.lineTo(r0 * Math.cos(a + step * 0.6), r0 * Math.sin(a + step * 0.6));
    }
    var hole = new THREE.Path();
    hole.absarc(0, 0, 0.3, 0, TAU, true);
    s.holes.push(hole);
    var g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 8 });
    g.rotateX(-Math.PI / 2);
    return tpl(g);
  }

  // Unit crystal: hexagonal shaft with a point, base radius 1, height 1, open underneath.
  function crystalTemplate() {
    var b = new Batch();
    b.add(tpl(new THREE.CylinderGeometry(0.9, 1, 0.72, 6, 1, true).translate(0, 0.36, 0)), xf(0, 0, 0, 1, 1, 1), 0);
    b.add(tpl(new THREE.ConeGeometry(0.9, 0.28, 6, 1, true).translate(0, 0.86, 0)), xf(0, 0, 0, 1, 1, 1), 0);
    return b.template();
  }

  // Unit shard: irregular bipyramid, foot at the origin, tip at y = 1. edges holds vertex index pairs.
  function shardTemplate(seed) {
    var r = rng(seed * 101), k = 4 + (seed % 2), pos = [], idx = [], edges = [], i;
    for (i = 0; i < k; i++) {
      var a = (i + (r() - 0.5) * 0.5) / k * TAU, rad = 0.65 + r() * 0.35;
      pos.push(Math.cos(a) * rad, 0.22 + r() * 0.2, Math.sin(a) * rad);
    }
    pos.push((r() - 0.5) * 0.5, 1, (r() - 0.5) * 0.5);
    pos.push(0, 0, 0);
    for (i = 0; i < k; i++) {
      var j = (i + 1) % k;
      idx.push(i, k, j, j, k + 1, i);
      edges.push(i, j, i, k, i, k + 1);
    }
    return { pos: new Float32Array(pos), idx: idx, y0: 0, y1: 1, edges: edges };
  }

  var S = null;   // shared templates and materials for every island
  function props() {
    if (S) return S;
    init();
    _white = _white || new THREE.Color(0xffffff);
    var s = {};
    s.box = tpl(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    s.cyl6 = tpl(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0));
    s.cyl10 = tpl(new THREE.CylinderGeometry(0.86, 1, 1, 10).translate(0, 0.5, 0));
    s.cone6 = tpl(new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0));
    s.ico = tpl(new THREE.IcosahedronGeometry(1, 0));
    s.octa = tpl(new THREE.OctahedronGeometry(1, 0));
    s.stone = tpl(jitter(new THREE.IcosahedronGeometry(1, 1), 0.16));
    s.torus = tpl(new THREE.TorusGeometry(1, 0.05, 5, 30));
    // Hanging rock: base at y = 0, tip at y = -1.
    s.stal = tpl(jitter(new THREE.ConeGeometry(1, 1, 6, 2).rotateX(Math.PI).translate(0, -0.5, 0), 0.14, true));
    s.tuft = tuftTemplate();
    s.cogA = cogTemplate(10);
    s.cogB = cogTemplate(14);
    s.crystal = crystalTemplate();
    var pts = [], i;
    for (i = 0; i <= 6; i++) pts.push(new THREE.Vector2(i / 6, 0.4 * (i / 6) * (i / 6)));
    s.dish = tpl(new THREE.LatheGeometry(pts, 14));         // bowl opening towards +Y, rim radius 1
    s.shards = [shardTemplate(1), shardTemplate(2), shardTemplate(3)];
    // Laboratory pieces (part 5). Closed or outward-facing shapes only: the glass is drawn single-sided.
    s.ball = tpl(new THREE.IcosahedronGeometry(1, 1));
    s.can = tpl(new THREE.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0));
    s.tube = tpl(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0));
    s.flask = flaskTemplate();
    s.liq = tpl(new THREE.CylinderGeometry(0.62, 0.95, 1, 10).translate(0, 0.5, 0));     // what fills the foot of a flask
    s.retort = retortTemplate();
    // Living things (part 6).
    s.cap = capTemplate(12);
    s.capLo = capTemplate(7);                               // for the small mushrooms
    s.frond = frondTemplate();
    s.blade = bladeTemplate();

    // Flat shading takes the face normal from screen derivatives, so DoubleSide lights both faces correctly.
    s.mSolid = stdMat(0xffffff, { rough: 0.82, metal: 0.08 });
    s.mGloss = stdMat(0xffffff, { rough: 0.22, metal: 0.35 });
    s.mGlass = stdMat(0xffffff, { rough: 0.12, metal: 0, opacity: 0.74 });
    [s.mSolid, s.mGloss, s.mGlass].forEach(function (m) { m.vertexColors = true; m.flatShading = true; });
    s.mSolid.side = s.mGloss.side = THREE.DoubleSide;
    s.mGlass.emissive = new THREE.Color(0x1b6f8a);
    s.mGlass.emissiveIntensity = 0.55;
    // Laboratory glass: thinner than the crystals of part 3, with a faint bottle-green light of its own.
    s.mLab = stdMat(0xffffff, { rough: 0.1, metal: 0, opacity: 0.5 });
    s.mLab.vertexColors = true; s.mLab.flatShading = true;
    s.mLab.emissive = new THREE.Color(0x2f8f6a);
    s.mLab.emissiveIntensity = 0.3;
    s.mGlow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    s.mHalo = new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uHalfH: U.halfH, uFogD: U.fogD, uFlick: U.flick },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute vec3 aCol; attribute vec2 aSP;',     // aSP = (diameter in m, phase)
        'uniform float uTime, uHalfH, uFogD, uFlick;',
        'varying vec3 vCol;',
        'void main(){',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  float d = max(-mv.z, 0.1);',
        '  float fl = 1.0 + uFlick * sin(uTime * (1.3 + aSP.y * 2.1) + aSP.y * 50.0);',
        '  gl_PointSize = min(aSP.x * fl * projectionMatrix[1][1] * uHalfH / d, 256.0);',
        '  vCol = aCol * exp(-uFogD * uFogD * d * d) * (0.85 + 0.15 * fl);',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vCol;',
        'void main(){',
        '  float a = max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0);',
        '  gl_FragColor = vec4(vCol * (a * a * 0.55 + pow(a, 8.0) * 0.6), 1.0);',
        '}'
      ].join('\n')
    });
    s.ringGeo = new THREE.TorusGeometry(3.4, 0.035, 6, 72);
    s.mRing = new THREE.MeshBasicMaterial({
      color: pal('violet', 0xa78bfa), transparent: true, opacity: 0.9, depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    s.rings = [];
    addTicker('halo rings', function (dt) {
      if (reduce) return;
      for (var k = 0; k < s.rings.length; k++) s.rings[k].rotation.y += dt * (k % 2 ? -0.35 : 0.35);
    });
    S = s;
    return S;
  }

  function partId(n, part) {
    var id = Number((part && typeof part === 'object') ? part.look || part.id : part);       // the part's look, not its number
    if (id >= 1) return id | 0;
    var parts = PW.parts || [];
    for (var i = 0; i < parts.length; i++) {
      if (n >= parts[i].from && n <= parts[i].to) return Number(parts[i].look || parts[i].id) >= 1 ? (parts[i].look || parts[i].id) | 0 : i + 1;
    }
    return n <= 12 ? 1 : (n <= 18 ? 2 : (n <= 22 ? 3 : (n <= 28 ? 4 : (n <= 38 ? 5 : (n <= 50 ? 6 : 0)))));
  }
  // Light at the tips of the hanging rocks, for the parts that have one.
  function accent(pid) {
    if (pid === 6) return 0x7fe6e0;
    return pid === 3 ? pal('sky', 0x58c4f6) : (pid === 4 ? pal('violet', 0xa78bfa) : (pid === 5 ? pal('mint', 0x6ee7b7) : 0));
  }

  // Rim slots: 20 around the ring. Slots 11..18 lie in the far half (z < -2.5 m) and may hold tall props
  // (up to 3 m); every other slot stays under 0.8 m so the camera's view of the demo is clear.
  function slotAngle(k, r) { return (k + 0.5 + (r() - 0.5) * 0.45) * TAU / 20; }

  function halo(c, x, y, z, hex, size, gain) {
    c.hp.push(x, y, z);
    c.hc.push(((hex >> 16) & 255) / 255 * gain, ((hex >> 8) & 255) / 255 * gain, (hex & 255) / 255 * gain);
    c.hs.push(size, c.r());
  }
  function haloAt(c, M, x, y, z, hex, size, gain) {
    _v2.set(x, y, z).applyMatrix4(M);
    halo(c, _v2.x, _v2.y, _v2.z, hex, size, gain);
  }

  function pebbles(c, count) {
    var r = c.r;
    for (var i = 0; i < count; i++) {
      var a = r() * TAU, rad = 6.45 + r() * 0.8, s = 0.05 + r() * 0.07;
      c.solid.add(S.stone, xf(Math.cos(a) * rad, s * 0.3, Math.sin(a) * rad, s, s * 0.6, s * (0.8 + r() * 0.4), 0, r() * TAU, 0), shade(c.top, 0.8), shade(c.top, 1, 0.25));
    }
  }

  // Assumes the engine's underside: an inverted cone, radius 7.3 at y = -0.4, tip at y = -7.4.
  function stalactites(c) {
    var r = c.r, count = 5 + ((r() * 4) | 0);
    for (var i = 0; i < count; i++) {
      var a = r() * TAU, rr = 1.8 + r() * 4.6;
      var surf = -0.4 - 7 * (1 - rr / 7.3);
      var len = Math.max(0.4, Math.min(0.7 + r() * 2.0, 6.9 + surf));
      var br = 0.2 + len * 0.14;
      var x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      c.solid.add(S.stal, xf(x, surf + 0.35, z, br, len + 0.35, br, (r() - 0.5) * 0.16, r() * TAU, (r() - 0.5) * 0.16), shade(c.rock, 0.65), shade(c.rock, 1, 0.05));
      var hex = i < 2 ? accent(c.pid) : 0;
      if (hex) {
        c.glow.add(S.octa, xf(x, surf - len - 0.12, z, 0.05, 0.09, 0.05, 0, r() * TAU, 0), hex);
        halo(c, x, surf - len - 0.12, z, hex, 0.7, 0.45);
      }
    }
  }

  function lantern(c, a) {
    var IRON0 = 0x1c2136, IRON1 = 0x4a5270, amber = pal('amber', 0xffb547);
    var M = at(a, 6.85, c.r() * TAU), i;
    c.solid.add(S.cyl6, xf(0, 0, 0, 0.13, 0.07, 0.13, 0, 0, 0, M), IRON0, IRON1);
    c.solid.add(S.cyl6, xf(0, 0.07, 0, 0.04, 1.38, 0.04, 0, 0, 0, M), IRON0, IRON1);
    c.solid.add(S.cyl6, xf(0, 1.45, 0, 0.15, 0.03, 0.15, 0, 0, 0, M), IRON1);
    for (i = 0; i < 4; i++) {
      c.solid.add(S.box, xf(Math.cos(i * TAU / 4) * 0.12, 1.48, Math.sin(i * TAU / 4) * 0.12, 0.016, 0.3, 0.016, 0, 0, 0, M), IRON1);
    }
    c.glow.add(S.ico, xf(0, 1.63, 0, 0.09, 0.12, 0.09, 0, 0, 0, M), amber, 0xfff0c8);
    c.solid.add(S.cone6, xf(0, 1.78, 0, 0.2, 0.16, 0.2, 0, 0, 0, M), IRON0, IRON1);
    c.solid.add(S.ico, xf(0, 1.96, 0, 0.03, 0.03, 0.03, 0, 0, 0, M), IRON1);
    haloAt(c, M, 0, 1.63, 0, amber, 1.7, 0.6);
  }

  function part1(c) {
    var r = c.r, i, j, a, rad, s;
    var side = [11 + ((r() * 3) | 0), 16 + ((r() * 3) | 0)];   // one post on each side of the far half
    lantern(c, slotAngle(side[0], r));
    lantern(c, slotAngle(side[1], r));
    var spots = c.low.concat(c.back.filter(function (k) { return side.indexOf(k) < 0; }));
    var ns = 5 + ((r() * 3) | 0);
    for (i = 0; i < ns; i++) {
      a = slotAngle(spots[i], r);
      var cnt = 1 + ((r() * 3) | 0);
      for (j = 0; j < cnt; j++) {
        s = 0.14 + r() * 0.2;                                  // m, stone half-width; footprint <= 1.4 s
        rad = 6.3 + 1.4 * s + r() * (1.1 - 2.8 * s);
        var aa = a + (r() - 0.5) * 0.12;
        c.solid.add(S.stone, xf(Math.cos(aa) * rad, s * 0.35, Math.sin(aa) * rad, s, s * (0.55 + r() * 0.25), s * (0.8 + r() * 0.4), 0, r() * TAU, 0), 0x2c3350, 0x6d7899);
      }
    }
    var tips = [0x2f8f6a, 0x3fae80, pal('mint', 0x6ee7b7), 0x58c08a];
    for (i = 0; i < 34; i++) {
      a = r() * TAU; rad = 6.68 + r() * 0.34; s = 0.45 + r() * 0.3;
      c.solid.add(S.tuft, xf(Math.cos(a) * rad, 0, Math.sin(a) * rad, s, 0.26 + r() * 0.24, s, 0, r() * TAU, 0), 0x0f3a30, tips[(r() * 4) | 0]);
    }
    var petals = [pal('amber', 0xffb547), pal('coral', 0xff6b5e), pal('paper', 0xf2ead8), pal('violet', 0xa78bfa)];
    for (i = 0; i < 7; i++) {
      a = r() * TAU; rad = 6.5 + r() * 0.7;
      var h = 0.2 + r() * 0.2, x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      c.solid.add(S.box, xf(x, 0, z, 0.012, h, 0.012, 0, 0, 0), 0x0f3a30, 0x2f8f6a);
      c.glow.add(S.octa, xf(x, h + 0.03, z, 0.045, 0.035, 0.045, 0, r() * TAU, 0), petals[(r() * 4) | 0]);
    }
  }

  function column(c, a, h, whole) {
    var r = c.r, M0 = 0x8e8aa3, M1 = 0xe6dfd0;
    var M = at(a, 6.85, r() * TAU);
    c.solid.add(S.box, xf(0, 0, 0, 0.66, 0.12, 0.66, 0, 0, 0, M), M0, M1);   // half-diagonal 0.47 m
    c.solid.add(S.cyl10, xf(0, 0.12, 0, 0.31, 0.08, 0.31, 0, 0, 0, M), M0, M1);
    c.solid.add(S.cyl10, xf(0, 0.2, 0, 0.25, h, 0.25, 0, 0, 0, M), M0, M1);
    if (whole) {
      c.solid.add(S.cyl10, xf(0, 0.3 + h, 0, 0.33, -0.1, 0.33, 0, 0, 0, M), M1, M0);
      c.solid.add(S.box, xf(0, 0.3 + h, 0, 0.6, 0.07, 0.6, 0, 0, 0, M), M0, M1);
    } else {
      c.solid.add(S.stone, xf(0.03, 0.2 + h, 0, 0.2, 0.09, 0.19, 0.25, r() * TAU, 0.2, M), M0, M1);
    }
  }

  function armillary(c, a) {
    var B0 = 0x7a5520, B1 = 0xd9a441, M0 = 0x8e8aa3, M1 = 0xe6dfd0, amber = pal('amber', 0xffb547);
    var M = at(a, 6.85, c.r() * TAU), cy = 1.22, R = 0.42, th = 0.41, L = 2 * R + 0.16;   // m, m, rad, m
    c.solid.add(S.box, xf(0, 0, 0, 0.5, 0.1, 0.5, 0, 0, 0, M), M0, M1);
    c.solid.add(S.cyl10, xf(0, 0.1, 0, 0.16, 0.6, 0.16, 0, 0, 0, M), M0, M1);
    c.solid.add(S.cyl6, xf(0, 0.7, 0, 0.2, 0.06, 0.2, 0, 0, 0, M), B0, B1);
    c.solid.add(S.torus, xf(0, cy, 0, R, R, R, Math.PI / 2, 0, 0, M), B0, B1);
    c.solid.add(S.torus, xf(0, cy, 0, R, R, R, 0, 0.3, 0, M), B0, B1);
    c.solid.add(S.torus, xf(0, cy, 0, R, R, R, 0, 0.3 + Math.PI / 2, 0, M), B0, B1);
    c.solid.add(S.torus, xf(0, cy, 0, R * 0.86, R * 0.86, R * 0.86, Math.PI / 2 - th, 0.5, 0, M), B0, B1);
    // Axis rod through the centre, tilted by th about X.
    c.solid.add(S.cyl6, xf(0, cy - Math.cos(th) * L / 2, -Math.sin(th) * L / 2, 0.012, L, 0.012, th, 0, 0, M), B0, B1);
    c.glow.add(S.ico, xf(0, cy, 0, 0.07, 0.07, 0.07, 0, 0, 0, M), amber, 0xfff0c8);
    haloAt(c, M, 0, cy, 0, amber, 1.0, 0.5);
  }

  function cog(c, a) {
    var r = c.r, R = 0.28 + r() * 0.22, th = 0.07 + r() * 0.05;      // m; footprint radius R <= 0.5
    var rad = 6.3 + R + r() * (1.1 - 2 * R), x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    var brass = r() < 0.75, c0 = brass ? 0x7a5520 : 0x3a4160, c1 = brass ? 0xd9a441 : 0x9aa6c4;
    c.solid.add(r() < 0.5 ? S.cogA : S.cogB, xf(x, 0, z, R, th, R, (r() - 0.5) * 0.06, r() * TAU, (r() - 0.5) * 0.06), c0, c1);
    if (r() < 0.55) {
      c.solid.add(S.cogA, xf(x, th, z, R * 0.55, th * 0.9, R * 0.55, 0, r() * TAU, 0), 0x6a4a22, 0xc08a3a);
      c.solid.add(S.cyl6, xf(x, 0, z, R * 0.14, th * 1.9 + 0.08, R * 0.14, 0, 0, 0), 0x3a4160, 0x9aa6c4);
    } else {
      c.solid.add(S.cyl6, xf(x, 0, z, R * 0.16, th + 0.05, R * 0.16, 0, 0, 0), 0x3a4160, 0x9aa6c4);
    }
  }

  function part2(c) {
    var r = c.r, i;
    var hs = [2.0 + r() * 0.45, 1.1 + r() * 0.6, 0.45 + r() * 0.4];  // m; tallest column tops out below 2.9 m
    for (i = 0; i < 3; i++) column(c, slotAngle(c.back[i], r), hs[i], i === 0);
    armillary(c, slotAngle(c.back[3], r));
    // A fallen drum, 0.48 m high, lying along the rim tangent.
    var a = slotAngle(c.low[0], r), yaw = -a + Math.PI / 2 + (r() - 0.5) * 0.5;
    var cx = Math.cos(a) * 6.85, cz = Math.sin(a) * 6.85;
    c.solid.add(S.cyl10, xf(cx + Math.cos(yaw) * 0.25, 0.24, cz - Math.sin(yaw) * 0.25, 0.24, 0.5, 0.24, 0, yaw, Math.PI / 2), 0x8e8aa3, 0xe6dfd0);
    var spots = c.low.slice(1, 8).concat(c.back.slice(4, 6));
    for (i = 0; i < spots.length; i++) cog(c, slotAngle(spots[i], r));
    pebbles(c, 6);
  }

  function crystals(c, a, tall) {
    var r = c.r, teal = 0x146a78, tips = [pal('sky', 0x58c4f6), pal('mint', 0x6ee7b7), 0x8fe3ff];
    var M = at(a, 6.85, r() * TAU);
    var h = tall ? 1.2 + r() * 1.1 : 0.4 + r() * 0.22;               // m, main crystal; low clusters stay under 0.7
    var rr = tall ? 0.12 + r() * 0.06 : 0.07 + r() * 0.05;
    c.solid.add(S.stone, xf(0, 0.02, 0, 0.3, 0.1, 0.28, 0, 0, 0, M), shade(c.rock, 1), shade(c.top, 1, 0.2));
    c.glass.add(S.crystal, xf(0, 0.02, 0, rr, h, rr, (r() - 0.5) * 0.16, r() * TAU, (r() - 0.5) * 0.16, M), teal, tips[(r() * 3) | 0]);
    var k = 3 + ((r() * 3) | 0);
    for (var i = 0; i < k; i++) {
      var phi = r() * TAU, off = 0.1 + r() * 0.12, tilt = 0.2 + r() * 0.25, hh = h * (0.3 + r() * 0.35);
      if (hh > 0.7) hh = 0.7;                                        // keeps leaning tips within ~0.5 m of the cluster
      var q = rr * (0.55 + r() * 0.35);
      // Euler XYZ applies Z first: lean by tilt, then turn the lean towards phi.
      c.glass.add(S.crystal, xf(Math.cos(phi) * off, 0.02, Math.sin(phi) * off, q, hh, q, 0, -phi, -tilt, M), teal, tips[(r() * 3) | 0]);
    }
    haloAt(c, M, 0, h + 0.02, 0, tips[0], tall ? 0.9 : 0.45, 0.4);
  }

  function dish(c, a) {
    var r = c.r, D0 = 0x4c556f, D1 = 0xc4cbdd, sky = pal('sky', 0x58c4f6), tilt = 0.9;   // rad from vertical
    var M = at(a, 6.85, r() * TAU);
    c.solid.add(S.box, xf(0, 0, 0, 0.36, 0.14, 0.36, 0, 0, 0, M), 0x262c47, 0x5c6688);
    c.solid.add(S.cyl6, xf(0, 0.14, 0, 0.035, 1.06, 0.035, 0, 0, 0, M), D0, D1);
    c.solid.add(S.ico, xf(0, 1.2, 0, 0.07, 0.07, 0.07, 0, 0, 0, M), D0, D1);
    c.solid.add(S.dish, xf(0, 1.22, 0, 0.46, 0.46, 0.46, tilt, 0, 0, M), D0, D1);
    c.solid.add(S.cyl6, xf(0, 1.22, 0, 0.012, 0.42, 0.012, tilt, 0, 0, M), D0, D1);
    var fy = 1.22 + Math.cos(tilt) * 0.42, fz = Math.sin(tilt) * 0.42;
    c.glow.add(S.ico, xf(0, fy, fz, 0.035, 0.035, 0.035, 0, 0, 0, M), sky, 0xdff4ff);
    haloAt(c, M, 0, fy, fz, sky, 0.7, 0.5);
  }

  function part3(c) {
    var r = c.r, i;
    dish(c, slotAngle(c.back[0], r));
    for (i = 1; i < 5; i++) crystals(c, slotAngle(c.back[i], r), true);
    var nl = 4 + ((r() * 3) | 0);
    for (i = 0; i < nl; i++) crystals(c, slotAngle(c.low[i], r), false);
    pebbles(c, 8);
  }

  var _work = new Float32Array(24);
  function shard(c, x, y, z, w, h, edge) {
    var r = c.r, t = S.shards[(r() * 3) | 0], pos = t.pos, k;
    var m = xf(x, y, z, w, h, w * (0.7 + r() * 0.5), (r() - 0.5) * 0.3, r() * TAU, (r() - 0.5) * 0.3);
    c.gloss.add(t, m, 0x0b0a14, 0x2a2344);
    var e = m.elements;
    for (k = 0; k < pos.length; k += 3) {
      _work[k] = e[0] * pos[k] + e[4] * pos[k + 1] + e[8] * pos[k + 2] + e[12];
      _work[k + 1] = e[1] * pos[k] + e[5] * pos[k + 1] + e[9] * pos[k + 2] + e[13];
      _work[k + 2] = e[2] * pos[k] + e[6] * pos[k + 1] + e[10] * pos[k + 2] + e[14];
    }
    var hex = r() < 0.75 ? pal('violet', 0xa78bfa) : 0xc4b5fd;
    for (k = 0; k < t.edges.length; k += 2) {
      var p = t.edges[k] * 3, q = t.edges[k + 1] * 3;
      beam(c.glow, _work[p], _work[p + 1], _work[p + 2], _work[q], _work[q + 1], _work[q + 2], edge, hex);
    }
    return (pos.length / 3 - 2) * 3;     // offset of the tip in _work
  }

  function part4(c) {
    var r = c.r, i, j, a, x, z, h, w, tip, violet = pal('violet', 0xa78bfa);
    for (i = 0; i < 4; i++) {
      a = slotAngle(c.back[i], r);
      x = Math.cos(a) * 6.85; z = Math.sin(a) * 6.85;
      h = 1.3 + r() * 1.2; w = clamp(h * (0.1 + r() * 0.05), 0.14, 0.36);    // m; tip stays below 2.9 m
      tip = shard(c, x, r() < 0.4 ? 0.12 + r() * 0.2 : 0, z, w, h, 0.016);
      halo(c, _work[tip], _work[tip + 1], _work[tip + 2], violet, 0.9, 0.45);
      for (j = 0; j < 3; j++) {       // splinters hovering beside the tall shard
        var pa = r() * TAU, pd = 0.22 + r() * 0.2;
        shard(c, x + Math.cos(pa) * pd, 0.35 + r() * 1.3, z + Math.sin(pa) * pd, 0.035 + r() * 0.03, 0.14 + r() * 0.14, 0.007);
      }
    }
    var nl = 4 + ((r() * 3) | 0);
    for (i = 0; i < nl; i++) {
      a = slotAngle(c.low[i], r);
      x = Math.cos(a) * 6.85; z = Math.sin(a) * 6.85;
      h = 0.34 + r() * 0.28;                                                  // m; with the 0.1 m hover, under 0.75
      shard(c, x, r() < 0.35 ? 0.1 : 0, z, 0.1 + r() * 0.08, h, 0.012);
    }
    pebbles(c, 6);

    // Thin halo ring under the tip of the island; its tilt precesses.
    var holder = new THREE.Group();
    holder.position.y = -8.8;
    holder.rotation.y = r() * TAU;
    var ring = new THREE.Mesh(S.ringGeo, S.mRing);
    ring.rotation.x = Math.PI / 2 + 0.18 + r() * 0.12;
    holder.add(ring);
    c.group.add(holder);
    S.rings.push(holder);
  }

  /* ---- part 5: a laboratory. Glassware, ball-and-stick models and crystal lattices, copper on dark stone. */

  var COPPER0 = 0x6b3418, COPPER1 = 0xe0935a, GLASS0 = 0x3f8f6c, GLASS1 = 0xd2f7e6, CORK0 = 0x6a4a2a, CORK1 = 0xc9a36b;

  // Unit conical flask: base radius 1 on y = 0, lip at y = 1.
  function flaskTemplate() {
    var b = new Batch(), I = xf(0, 0, 0, 1, 1, 1);
    b.add(tpl(new THREE.CylinderGeometry(0.3, 1, 0.68, 10).translate(0, 0.34, 0)), I, 0);
    b.add(tpl(new THREE.CylinderGeometry(0.3, 0.3, 0.27, 10, 1, true).translate(0, 0.815, 0)), I, 0);
    b.add(tpl(new THREE.CylinderGeometry(0.4, 0.3, 0.05, 10, 1, true).translate(0, 0.975, 0)), I, 0);
    return b.template();
  }

  // Unit retort: bulb of radius 0.5 resting on y = 0, a filling neck on top and a long neck sloping down along +X
  // to (1.3, 0.45).
  function retortTemplate() {
    var b = new Batch(), I = xf(0, 0, 0, 1, 1, 1);
    b.add(tpl(new THREE.IcosahedronGeometry(0.5, 1).translate(0, 0.5, 0)), I, 0);
    b.add(tpl(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 8, 1, true).translate(0, 1.04, 0)), I, 0);
    b.add(tpl(new THREE.CylinderGeometry(0.07, 0.2, 1.124, 8, 1, true).rotateZ(-1.935).translate(0.775, 0.65, 0)), I, 0);
    return b.template();
  }

  // Ball-and-stick models. atoms: [element, x, y, z] in bond lengths, y up, flat molecules in the XY plane.
  // bonds: [i, j, order]. foot: the atom the stand's rod ends in.
  var ATOM = {            // radius in bond lengths, shade at the bottom, shade at the top
    C: [0.36, 0x23283a, 0x7b8499], H: [0.22, 0xa9a394, 0xf2ead8], O: [0.33, 0xa8372e, 0xff6b5e], N: [0.33, 0x2a6a9e, 0x58c4f6]
  };
  var MOLS = null;
  function molecules() {
    if (MOLS) return MOLS;
    var w = 52.25 * Math.PI / 180, q = 0.943, i, a;         // half the 104.5 degree water angle; sin of the 109.5 degree one
    var legs = [];
    for (i = 0; i < 3; i++) legs.push(['H', q * Math.cos(i * TAU / 3), -0.333, q * Math.sin(i * TAU / 3)]);
    var ring = { atoms: [], bonds: [], foot: 10, flat: true };     // benzene; atom 10 is the hydrogen at the bottom
    for (i = 0; i < 6; i++) { a = i * TAU / 6 + TAU / 12; ring.atoms.push(['C', Math.cos(a), Math.sin(a), 0]); }
    for (i = 0; i < 6; i++) {
      a = i * TAU / 6 + TAU / 12;
      ring.atoms.push(['H', 1.8 * Math.cos(a), 1.8 * Math.sin(a), 0]);
      ring.bonds.push([i, (i + 1) % 6, i % 2 ? 2 : 1], [i, i + 6, 1]);
    }
    MOLS = [
      { atoms: [['C', 0, 0, 0], ['H', 0, 1, 0]].concat(legs), bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]], foot: 0 },   // methane
      { atoms: [['O', 0, 0.3, 0], ['H', Math.sin(w), 0.3 - Math.cos(w), 0], ['H', -Math.sin(w), 0.3 - Math.cos(w), 0]],
        bonds: [[0, 1, 1], [0, 2, 1]], foot: 0 },                                                                              // water
      { atoms: [['N', 0, 0.2, 0]].concat(legs), bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]], foot: 0 },                         // ammonia
      { atoms: [['C', 0, 0, 0], ['O', 1.15, 0, 0], ['O', -1.15, 0, 0]], bonds: [[0, 1, 2], [0, 2, 2]], foot: 0 },              // carbon dioxide
      ring
    ];
    return MOLS;
  }

  // Strut between two points given in M's frame.
  function strut(batch, M, ax, ay, az, bx, by, bz, rad, hex) {
    _v2.set(ax, ay, az).applyMatrix4(M);
    _v3.set(bx, by, bz).applyMatrix4(M);
    beam(batch, _v2.x, _v2.y, _v2.z, _v3.x, _v3.y, _v3.z, rad, hex);
  }

  // A model on a copper rod. Tall ones (bond 0.4 m, top under 2.7 m) go in the far half; low ones stay under 0.8 m.
  function moleculeStand(c, a, mol, tall) {
    var r = c.r, bond = tall ? 0.4 : 0.2, i, k;
    var cy = mol.flat ? 1.72 : (tall ? 1.45 + r() * 0.4 : 0.44);
    // Local X runs along the rim, so a flat molecule faces the middle of the island and stays inside the rim ring.
    var M = at(a, 6.85, -a - Math.PI / 2 + (r() - 0.5) * 0.3);
    var foot = mol.atoms[mol.foot], w = tall ? 0.46 : 0.2;
    c.solid.add(S.box, xf(0, 0, 0, w, tall ? 0.1 : 0.05, w, 0, 0, 0, M), shade(c.rock, 0.7), shade(c.top, 1, 0.22));
    c.gloss.add(S.cyl6, xf(0, 0, 0, w * 0.2, tall ? 0.16 : 0.08, w * 0.2, 0, 0, 0, M), COPPER0, COPPER1);
    c.gloss.add(S.cyl6, xf(0, 0, 0, tall ? 0.022 : 0.012, cy + foot[2] * bond, tall ? 0.022 : 0.012, 0, 0, 0, M), COPPER0, COPPER1);
    for (i = 0; i < mol.atoms.length; i++) {
      var at0 = mol.atoms[i], el = ATOM[at0[0]], rad = el[0] * bond;
      c.gloss.add(S.ball, xf(at0[1] * bond, cy + at0[2] * bond, at0[3] * bond, rad, rad, rad, 0, r() * TAU, 0, M), el[1], el[2]);
    }
    for (i = 0; i < mol.bonds.length; i++) {
      var p = mol.atoms[mol.bonds[i][0]], q = mol.atoms[mol.bonds[i][1]], order = mol.bonds[i][2];
      // Double bonds: two struts side by side in the plane of the molecule.
      var dx = q[1] - p[1], dy = q[2] - p[2], len = Math.sqrt(dx * dx + dy * dy) || 1;
      var ox = order > 1 ? -dy / len * 0.09 : 0, oy = order > 1 ? dx / len * 0.09 : 0;
      for (k = 0; k < order; k++) {
        var sg = order > 1 ? (k ? 1 : -1) : 0;
        strut(c.solid, M,
          (p[1] + ox * sg) * bond, cy + (p[2] + oy * sg) * bond, p[3] * bond,
          (q[1] + ox * sg) * bond, cy + (q[2] + oy * sg) * bond, q[3] * bond,
          bond * (order > 1 ? 0.05 : 0.065), 0xaab4cf);
      }
    }
  }

  // Cubic lattice of two kinds of ion, rock-salt fashion. Tall: 27 sites balanced on a corner, on a copper rod.
  // Low: 8 sites sitting flat on a slab, top under 0.5 m.
  function lattice(c, a, tall) {
    var r = c.r, n = tall ? 3 : 2, d = tall ? 0.3 : 0.2, half = (n - 1) * d / 2, i, j, k;
    var mint = pal('mint', 0x6ee7b7), amber = pal('amber', 0xffb547), edge = shade(mint, 0.42);
    var M = at(a, 6.85, r() * TAU), cy = tall ? 1.5 + r() * 0.3 : 0.1 + half + 0.05;
    // Turning by 45 degrees about Z and then by atan(1/sqrt 2) about X stands the cube on a corner.
    var L = new THREE.Matrix4().copy(tall ? xf(0, cy, 0, 1, 1, 1, -0.6155, 0, Math.PI / 4, M) : xf(0, cy, 0, 1, 1, 1, 0, 0, 0, M));
    var w = tall ? 0.46 : 0.34;
    c.solid.add(S.box, xf(0, 0, 0, w, tall ? 0.1 : 0.08, w, 0, 0, 0, M), shade(c.rock, 0.7), shade(c.top, 1, 0.22));
    if (tall) {
      c.gloss.add(S.cyl6, xf(0, 0, 0, 0.09, 0.16, 0.09, 0, 0, 0, M), COPPER0, COPPER1);
      c.gloss.add(S.cyl6, xf(0, 0, 0, 0.022, cy - half * 1.732, 0.022, 0, 0, 0, M), COPPER0, COPPER1);
    }
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) for (k = 0; k < n; k++) {
      var x = i * d - half, y = j * d - half, z = k * d - half, big = (i + j + k) % 2 === 0;
      var s = d * (big ? 0.2 : 0.13);
      c.glow.add(big ? S.ico : S.octa, xf(x, y, z, s, s, s, 0, 0, 0, L), big ? mint : amber, big ? 0xdffff0 : 0xfff0c8);
      if (i < n - 1) strut(c.glow, L, x, y, z, x + d, y, z, 0.007, edge);
      if (j < n - 1) strut(c.glow, L, x, y, z, x, y + d, z, 0.007, edge);
      if (k < n - 1) strut(c.glow, L, x, y, z, x, y, z + d, 0.007, edge);
    }
    haloAt(c, L, 0, 0, 0, mint, tall ? 1.5 : 0.7, 0.35);
  }

  function liquidHex(c) {
    return [pal('mint', 0x6ee7b7), pal('amber', 0xffb547), pal('coral', 0xff6b5e), pal('sky', 0x58c4f6), pal('violet', 0xa78bfa)][(c.r() * 5) | 0];
  }

  // Conical flask with a glowing liquid, standing at (x, y, z) in M's frame. rad: base radius, h: height (m).
  function flask(c, M, x, y, z, rad, h, hex) {
    c.glass.add(S.flask, xf(x, y, z, rad, h, rad, 0, 0, 0, M), GLASS0, GLASS1);
    c.glow.add(S.liq, xf(x, y + h * 0.02, z, rad, h * 0.34, rad, 0, 0, 0, M), shade(hex, 0.5), hex);
    haloAt(c, M, x, y + h * 0.2, z, hex, rad * 3.4, 0.32);
  }

  // Burette clamped to a stand over a flask: 2.35 m tall, far half only.
  function buretteStand(c, a) {
    var r = c.r, hex = liquidHex(c), fill = 0.45 + r() * 0.7;      // m of liquid left in the 1.3 m tube
    var M = at(a, 6.85, -a - Math.PI / 2 + (r() - 0.5) * 0.4);
    c.solid.add(S.box, xf(0, 0, 0, 0.62, 0.05, 0.36, 0, 0, 0, M), shade(c.rock, 0.7), shade(c.top, 1, 0.22));
    c.gloss.add(S.cyl6, xf(-0.2, 0.05, 0, 0.022, 2.3, 0.022, 0, 0, 0, M), COPPER0, COPPER1);
    c.gloss.add(S.box, xf(-0.06, 1.42, 0, 0.32, 0.03, 0.05, 0, 0, 0, M), COPPER0, COPPER1);
    c.gloss.add(S.box, xf(-0.06, 2.02, 0, 0.32, 0.03, 0.05, 0, 0, 0, M), COPPER0, COPPER1);
    c.glass.add(S.tube, xf(0.08, 0.95, 0, 0.034, 1.3, 0.034, 0, 0, 0, M), GLASS0, GLASS1);
    c.glow.add(S.can, xf(0.08, 0.97, 0, 0.021, fill, 0.021, 0, 0, 0, M), shade(hex, 0.5), hex);
    c.gloss.add(S.box, xf(0.08, 0.9, 0, 0.11, 0.04, 0.035, 0, 0, 0, M), COPPER0, COPPER1);          // stopcock
    c.glass.add(S.cone6, xf(0.08, 0.9, 0, 0.022, 0.14, 0.022, Math.PI, 0, 0, M), GLASS0, GLASS1);   // tip, pointing down
    flask(c, M, 0.08, 0.05, 0, 0.16, 0.4, hex);
    haloAt(c, M, 0.08, 0.97 + fill * 0.6, 0, hex, 0.5, 0.3);
  }

  // Retort over a burner on a copper tripod, its neck dripping into a flask: about 1.1 m tall, far half only.
  function retortStand(c, a) {
    var r = c.r, hex = liquidHex(c), amber = pal('amber', 0xffb547), i;
    var M = at(a, 6.85, -a - Math.PI / 2 + (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.3);
    var tx = -0.26, H = 0.62, R = 0.17, S0 = 0.42, by = H - 0.1;       // tripod x, ring height, ring radius, retort scale, bulb foot
    c.gloss.add(S.torus, xf(tx, H, 0, R, R, R, Math.PI / 2, 0, 0, M), COPPER0, COPPER1);
    for (i = 0; i < 3; i++) {
      var la = i * TAU / 3 + 0.5;
      strut(c.gloss, M, tx + Math.cos(la) * R, H, Math.sin(la) * R, tx + Math.cos(la) * (R + 0.1), 0, Math.sin(la) * (R + 0.1), 0.012, COPPER1);
    }
    c.solid.add(S.can, xf(tx, 0, 0, 0.055, 0.2, 0.055, 0, 0, 0, M), 0x1c2136, 0x4a5270);            // burner
    c.glow.add(S.cone6, xf(tx, 0.2, 0, 0.035, 0.17, 0.035, 0, 0, 0, M), pal('sky', 0x58c4f6), amber);
    haloAt(c, M, tx, 0.3, 0, amber, 0.8, 0.45);
    c.glass.add(S.retort, xf(tx, by, 0, S0, S0, S0, 0, 0, 0, M), GLASS0, GLASS1);
    c.glow.add(S.ball, xf(tx, by + S0 * 0.3, 0, S0 * 0.4, S0 * 0.22, S0 * 0.4, 0, 0, 0, M), shade(hex, 0.5), hex);
    c.solid.add(S.can, xf(tx, by + S0 * 1.1, 0, S0 * 0.12, 0.05, S0 * 0.12, 0, 0, 0, M), CORK0, CORK1);
    // The neck ends at x = tx + 1.3 * S0, 0.45 * S0 above the bulb's foot; the receiver stands under it on a block.
    var rx = tx + 1.3 * S0 + 0.02;
    c.solid.add(S.box, xf(rx, 0, 0, 0.3, 0.2, 0.3, 0, r() * 0.6, 0, M), shade(c.rock, 0.7), shade(c.top, 1, 0.22));
    flask(c, M, rx, 0.2, 0, 0.13, 0.34, hex);
  }

  // Low glassware, all under 0.5 m: 0 a flask, 1 a beaker, 2 a rack of test tubes, 3 a round flask on a cork ring.
  function glassware(c, a, kind) {
    var r = c.r, hex = liquidHex(c), i;
    var M = at(a, 6.85, -a - Math.PI / 2 + (r() - 0.5) * 0.5);
    if (kind === 0) {
      flask(c, M, 0, 0, 0, 0.13 + r() * 0.05, 0.3 + r() * 0.12, hex);
      if (r() < 0.6) flask(c, M, 0.34, 0, (r() - 0.5) * 0.2, 0.09, 0.2, liquidHex(c));
    } else if (kind === 1) {
      var br = 0.11 + r() * 0.04, bh = 0.2 + r() * 0.06;
      c.glass.add(S.tube, xf(0, 0, 0, br, bh, br, 0, 0, 0, M), GLASS0, GLASS1);
      c.glow.add(S.can, xf(0, 0.01, 0, br * 0.9, bh * (0.35 + r() * 0.35), br * 0.9, 0, 0, 0, M), shade(hex, 0.5), hex);
      c.solid.add(S.cyl6, xf(br * 0.4, 0.02, 0, 0.008, bh + 0.14, 0.008, 0, 0, 0.3, M), 0x9aa6c4, 0xe6ecf7);   // stirring rod
      haloAt(c, M, 0, bh * 0.4, 0, hex, br * 3.4, 0.32);
    } else if (kind === 2) {
      var W0 = 0x3d2a1a, W1 = 0x8a6a45;
      c.solid.add(S.box, xf(-0.24, 0, 0, 0.03, 0.24, 0.13, 0, 0, 0, M), W0, W1);
      c.solid.add(S.box, xf(0.24, 0, 0, 0.03, 0.24, 0.13, 0, 0, 0, M), W0, W1);
      c.solid.add(S.box, xf(0, 0.03, 0, 0.5, 0.02, 0.13, 0, 0, 0, M), W0, W1);
      c.solid.add(S.box, xf(0, 0.2, 0, 0.5, 0.02, 0.13, 0, 0, 0, M), W1);
      for (i = 0; i < 4; i++) {
        var tx = -0.15 + i * 0.1, th = liquidHex(c), lv = 0.08 + r() * 0.16;
        c.glass.add(S.tube, xf(tx, 0.08, 0, 0.03, 0.3, 0.03, 0, 0, 0, M), GLASS0, GLASS1);
        c.glass.add(S.ico, xf(tx, 0.08, 0, 0.03, 0.03, 0.03, 0, 0, 0, M), GLASS0);
        c.glow.add(S.can, xf(tx, 0.07, 0, 0.019, lv, 0.019, 0, 0, 0, M), shade(th, 0.5), th);
        if (i % 2 === 0) haloAt(c, M, tx, 0.07 + lv * 0.5, 0, th, 0.3, 0.3);
      }
    } else {
      var fr = 0.14 + r() * 0.03;
      c.solid.add(S.can, xf(0, 0, 0, fr * 0.6, 0.04, fr * 0.6, 0, 0, 0, M), CORK0, CORK1);
      c.glass.add(S.ball, xf(0, fr + 0.02, 0, fr, fr, fr, 0, 0, 0, M), GLASS0, GLASS1);
      c.glass.add(S.tube, xf(0, fr * 1.9, 0, fr * 0.3, fr * 1.1, fr * 0.3, 0, 0, 0, M), GLASS0, GLASS1);
      c.glow.add(S.ball, xf(0, fr * 0.72, 0, fr * 0.78, fr * 0.5, fr * 0.78, 0, 0, 0, M), shade(hex, 0.5), hex);
      c.solid.add(S.can, xf(0, fr * 3.0, 0, fr * 0.26, 0.05, fr * 0.26, 0, 0, 0, M), CORK0, CORK1);
      haloAt(c, M, 0, fr * 0.8, 0, hex, fr * 3.2, 0.32);
    }
  }

  function part5(c) {
    var r = c.r, i, mols = molecules();
    c.glassMat = S.mLab;
    // Far half, tall: a burette stand, a retort, two models (the island number picks which) and a lattice.
    buretteStand(c, slotAngle(c.back[0], r));
    retortStand(c, slotAngle(c.back[1], r));
    moleculeStand(c, slotAngle(c.back[2], r), mols[c.n % mols.length], true);
    moleculeStand(c, slotAngle(c.back[3], r), mols[(c.n + 2) % mols.length], true);
    lattice(c, slotAngle(c.back[4], r), true);
    // Near half, low: glassware, a small lattice and a small model (never the benzene ring: it is too wide).
    var kinds = shuffle([0, 1, 2, 3], r);
    for (i = 0; i < 4; i++) glassware(c, slotAngle(c.low[i], r), kinds[i]);
    lattice(c, slotAngle(c.low[4], r), false);
    moleculeStand(c, slotAngle(c.low[5], r), mols[(c.n + 1) % 4], false);
    if (r() < 0.6) glassware(c, slotAngle(c.low[6], r), 0);
    pebbles(c, 6);
  }

  /* ---- part 6: a living place, half reef and half garden. Branching corals, kelp, ferns, mushrooms, shells,
          a small tree and drifting spores, on lagoon-blue ground over coral rock. */

  var BARK0 = 0x33241f, BARK1 = 0x8a6a50, LEAF0 = 0x0f4a34, LEAF1 = 0x6fd08c, LEAF2 = 0xa6e06a;
  var KELP0 = 0x0d3f3a, KELP1 = 0x8fd96a, KELP2 = 0x58c8a0, STEM0 = 0x9a8f80, STEM1 = 0xf2ead8;
  var SPORE = 0xd4f58a, SEA = 0x7fe6e0;
  // Corals: shade at the foot, shade at the tips, light of the polyps.
  var CORALS = [[0x8a2f3a, 0xff8f7a, 0xffc2b0], [0x8a4a1c, 0xffc46b, 0xfff0c8], [0x4f3a8a, 0xc9a8ff, 0xe6dcff], [0x8a2f5e, 0xff9ac4, 0xffd6e8]];
  // Mushrooms: gills, top of the cap, light under the cap.
  var CAPS = [[0xffd9c2, 0xd8453a, 0xffb08a], [0xd9ccff, 0x6a4bc0, 0xb9a2ff], [0xa8fff0, 0x1f7a80, 0x7fe6e0], [0xfff0c8, 0xc77a1e, 0xffc46b]];
  // Shells: the two shades of the stripes.
  var SHELLS = [[0xf2ead8, 0xe8a48c], [0xf6e3c4, 0xc98a5a], [0xe9e4f5, 0xa894d8]];

  function mixHex(a, b, f) {
    f = clamp(f, 0, 1);
    var r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * f;
    var g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * f;
    var bl = (a & 255) + ((b & 255) - (a & 255)) * f;
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
  }

  // Unit mushroom cap: a dome with a lip, rim radius 1, gills at y = 0, top at y = 0.6. seg: sides; few sides, plainer dome.
  function capTemplate(seg) {
    var prof = seg >= 10
      ? [[0.16, 0.05], [0.9, -0.04], [1, 0.04], [0.92, 0.24], [0.7, 0.44], [0.4, 0.56], [0, 0.6]]
      : [[0.16, 0.05], [1, 0], [0.8, 0.36], [0, 0.6]];
    return tpl(new THREE.LatheGeometry(prof.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), seg));
  }

  // Unit fern frond: a stalk arching along +X to x = 1, about 0.33 high, with a pair of leaflets at every joint.
  function frondTemplate() {
    var pos = [], idx = [], K = 7, i;
    function sx(t) { return t * (1 - 0.1 * t); }
    function sy(t) { return 0.5 * (1.9 * t - 1.35 * t * t); }
    for (i = 1; i < K; i++) {
      var t = i / K, w = 0.26 * Math.pow(Math.sin(Math.PI * (0.1 + 0.9 * t)), 0.7), g = 0.42 / K, b = pos.length / 3;
      pos.push(sx(t - g), sy(t - g), 0, sx(t + g), sy(t + g), 0);
      pos.push(sx(t) + 0.05, sy(t) - 0.05 - w * 0.25, w, sx(t) + 0.05, sy(t) - 0.05 - w * 0.25, -w);
      idx.push(b, b + 1, b + 2, b + 1, b, b + 3);
    }
    var e = pos.length / 3;
    pos.push(sx(1 - 1 / K), sy(1 - 1 / K), 0.035, sx(1 - 1 / K), sy(1 - 1 / K), -0.035, 1, sy(1) - 0.04, 0);
    idx.push(e, e + 1, e + 2);
    // A thin stalk under the leaflets, so the frond reads as one piece from the side.
    for (i = 0; i < K - 1; i++) {
      var t0 = i / K, t1 = (i + 1) / K, q = pos.length / 3;
      pos.push(sx(t0), sy(t0) - 0.012, 0.012, sx(t0), sy(t0) - 0.012, -0.012, sx(t1), sy(t1) - 0.012, 0.012, sx(t1), sy(t1) - 0.012, -0.012);
      idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
    var y1 = 0;
    for (i = 1; i < pos.length; i += 3) if (pos[i] > y1) y1 = pos[i];
    return { pos: new Float32Array(pos), idx: idx, y0: 0, y1: y1 };
  }

  // Where the midline of the unit kelp blade runs at height t (0..1): a slow sway in x and z.
  function bladeMid(t, out) {
    out[0] = 0.1 * Math.sin(t * 5.2) * Math.pow(t, 0.7);
    out[1] = 0.06 * Math.sin(t * 3.1 + 1) * t;
    return out;
  }
  // Unit kelp blade: a ribbon 1 high standing on y = 0, widest low down, twisting as it rises.
  function bladeTemplate() {
    var pos = [], idx = [], K = 10, mid = [0, 0], i;
    for (i = 0; i <= K; i++) {
      var t = i / K, w = 0.075 * (1 - t * t * t) * (0.35 + 0.65 * Math.min(1, t * 4)), phi = t * 1.7;
      bladeMid(t, mid);
      pos.push(mid[0] - Math.cos(phi) * w, t, mid[1] - Math.sin(phi) * w, mid[0] + Math.cos(phi) * w, t, mid[1] + Math.sin(phi) * w);
      if (i < K) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    return { pos: new Float32Array(pos), idx: idx, y0: 0, y1: 1 };
  }

  // Tapered five-sided limb from a to b, given in M's frame: radius r0 and shade c0 at a, r1 and c1 at b.
  function limb(batch, M, ax, ay, az, bx, by, bz, r0, r1, c0, c1) {
    _v2.set(ax, ay, az); _v3.set(bx, by, bz);
    if (M) { _v2.applyMatrix4(M); _v3.applyMatrix4(M); }
    ax = _v2.x; ay = _v2.y; az = _v2.z; bx = _v3.x; by = _v3.y; bz = _v3.z;
    var dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 1e-5) return;
    dx /= len; dy /= len; dz /= len;
    var ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = -dz; uy = 0; uz = dx; } else { ux = 0; uy = dz; uz = -dy; }
    var ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    ux /= ul; uy /= ul; uz /= ul;
    var vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    var R0 = ((c0 >> 16) & 255) / 255, G0 = ((c0 >> 8) & 255) / 255, B0 = (c0 & 255) / 255;
    var R1 = ((c1 >> 16) & 255) / 255, G1 = ((c1 >> 8) & 255) / 255, B1 = (c1 & 255) / 255;
    var base = batch.n, K = 5, j;
    for (j = 0; j < K; j++) {
      var cs = Math.cos(j * TAU / K), sn = Math.sin(j * TAU / K);
      var ox = ux * cs + vx * sn, oy = uy * cs + vy * sn, oz = uz * cs + vz * sn;
      batch.vert(ax + ox * r0, ay + oy * r0, az + oz * r0, R0, G0, B0);
      batch.vert(bx + ox * r1, by + oy * r1, bz + oz * r1, R1, G1, B1);
    }
    for (j = 0; j < K; j++) {
      var j0 = base + j * 2, j1 = base + ((j + 1) % K) * 2;
      batch.i.push(j0, j0 + 1, j1, j0 + 1, j1 + 1, j1);
    }
  }

  // Branching coral on a stone. Tall ones (far half) top out under 2.7 m, low ones under 0.7 m; every branch is
  // pulled back inside the footprint, so the coral never leans over the demo.
  function coral(c, a, tall) {
    var r = c.r, M = at(a, 6.85, r() * TAU), pair = CORALS[(r() * CORALS.length) | 0];
    var H = tall ? 1.5 + r() * 1.1 : 0.4 + r() * 0.25, reach = tall ? 0.5 : 0.34, lights = 0;      // m
    c.solid.add(S.stone, xf(0, 0.02, 0, tall ? 0.3 : 0.2, 0.1, tall ? 0.28 : 0.18, 0, r() * TAU, 0, M), shade(c.rock, 0.8), shade(c.rock, 1, 0.25));
    function grow(x, y, z, dx, dy, dz, len, rad, depth) {
      var ex = x + dx * len, ey = Math.min(y + dy * len, H), ez = z + dz * len;
      var h = Math.sqrt(ex * ex + ez * ez);
      if (h > reach) { ex *= reach / h; ez *= reach / h; }
      limb(c.solid, M, x, y, z, ex, ey, ez, rad, rad * 0.7, mixHex(pair[0], pair[1], y / H), mixHex(pair[0], pair[1], ey / H));
      if (depth === 0) {
        c.glow.add(S.octa, xf(ex, ey, ez, rad * 1.5, rad * 1.5, rad * 1.5, 0, r() * TAU, 0, M), pair[2]);
        if (lights++ % (tall ? 4 : 3) === 0) haloAt(c, M, ex, ey, ez, pair[1], tall ? 0.55 : 0.4, 0.35);
        return;
      }
      var kids = 2 + (r() < 0.4 ? 1 : 0), turn = r() * TAU;
      for (var k = 0; k < kids; k++) {
        var phi = turn + k * TAU / kids + (r() - 0.5) * 0.8, spread = 0.45 + r() * 0.4;
        var nx = dx * 0.5 + Math.cos(phi) * spread, ny = dy * 0.5 + 0.75, nz = dz * 0.5 + Math.sin(phi) * spread;
        var nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        grow(ex, ey, ez, nx / nl, ny / nl, nz / nl, len * (0.6 + r() * 0.2), rad * 0.7, depth - 1);
      }
    }
    grow(0, 0.06, 0, (r() - 0.5) * 0.2, 1, (r() - 0.5) * 0.2, H * 0.4, tall ? 0.075 : 0.04, tall ? 3 : 2);
  }

  // A clump of kelp blades, the tallest under 2.9 m, with a lit float on two of them. Far half only.
  function kelp(c, a) {
    var r = c.r, M = at(a, 6.85, r() * TAU), n = 3 + ((r() * 3) | 0), mid = [0, 0], i;
    c.solid.add(S.stone, xf(0, 0.01, 0, 0.24, 0.07, 0.22, 0, r() * TAU, 0, M), shade(c.rock, 0.8), shade(c.rock, 1, 0.25));
    for (i = 0; i < n; i++) {
      var phi = r() * TAU, off = r() * 0.1, h = i === 0 ? 2.1 + r() * 0.7 : 1.0 + r() * 1.4, w = 1.0 + r() * 0.6;    // h in m
      var m = xf(Math.cos(phi) * off, 0.03, Math.sin(phi) * off, w, h, w, (r() - 0.5) * 0.08, r() * TAU, (r() - 0.5) * 0.08, M);
      c.solid.add(S.blade, m, KELP0, r() < 0.5 ? KELP1 : KELP2);
      if (i < 2) {
        var t = 0.45 + r() * 0.35;
        bladeMid(t, mid);
        _v2.set(mid[0], t, mid[1]).applyMatrix4(m);
        var fx = _v2.x, fy = _v2.y, fz = _v2.z;
        c.glow.add(S.ico, xf(fx, fy, fz, 0.035, 0.05, 0.035, 0, 0, 0), SPORE, 0xf6ffd8);
        halo(c, fx, fy, fz, SPORE, 0.5, 0.35);
      }
    }
  }

  // A small tree, under 2.8 m, with lit fruit. Its crown is wide along the rim and narrow across it. Far half only.
  function tree(c, a) {
    var r = c.r, M = at(a, 6.85, -a - Math.PI / 2 + (r() - 0.5) * 0.3), amber = pal('amber', 0xffb547), i;
    var H = 1.75 + r() * 0.4, lx = (r() - 0.5) * 0.2, lz = (r() - 0.5) * 0.1, y1 = H * 0.5;        // m
    for (i = 0; i < 4; i++) {
      var ra = i * TAU / 4 + r() * 0.9;
      limb(c.solid, M, 0, 0.16, 0, Math.cos(ra) * 0.3, 0, Math.sin(ra) * 0.3, 0.05, 0.02, BARK0, BARK0);
    }
    limb(c.solid, M, 0, 0, 0, lx, y1, lz, 0.1, 0.065, BARK0, BARK1);
    limb(c.solid, M, lx, y1, lz, lx * 1.3, H, lz * 1.3, 0.065, 0.03, BARK1, BARK1);
    var st = 0.26 + r() * 0.06;
    c.solid.add(S.ball, xf(lx * 1.3, H + st * 0.3, lz * 1.3, st, st * 0.85, st, 0, r() * TAU, 0, M), LEAF0, LEAF1);
    var nb = 3 + ((r() * 2) | 0), flip = r() < 0.5 ? 1 : -1;
    for (i = 0; i < nb; i++) {
      // Boughs go out to alternate sides along the rim (local X), a little towards or away from the middle.
      var sgn = (i % 2 ? 1 : -1) * flip, out = 0.3 + r() * 0.25, by = H * (0.72 + r() * 0.22), s = 0.2 + r() * 0.07;
      var bx = lx + sgn * out, bz = clamp(lz + (r() - 0.5) * 0.36, -0.26, 0.26), fy = y1 * (0.8 + r() * 0.5);
      limb(c.solid, M, lx * (fy / y1), fy, lz * (fy / y1), bx, by, bz, 0.045, 0.022, BARK1, BARK1);
      c.solid.add(S.ball, xf(bx, by + s * 0.25, bz, s * 1.15, s * 0.8, s, 0, r() * TAU, 0, M), LEAF0, r() < 0.5 ? LEAF1 : LEAF2);
      if (r() < 0.7) {
        var qx = bx + (r() - 0.5) * s, qy = by - s * 0.55, qz = bz + (r() - 0.5) * s * 0.6;
        limb(c.solid, M, qx, qy + 0.14, qz, qx, qy + 0.03, qz, 0.006, 0.006, BARK0, BARK0);
        c.glow.add(S.ico, xf(qx, qy, qz, 0.04, 0.045, 0.04, 0, 0, 0, M), amber, 0xfff0c8);
        haloAt(c, M, qx, qy, qz, amber, 0.6, 0.4);
      }
    }
  }

  // One mushroom standing at (x, z) in M's frame: stem height h, cap radius capR (m). lit: gills that glow.
  function mushroom(c, M, x, z, h, capR, kind, lit) {
    var lean = 0.22 * Math.min(1, 0.5 / h);                 // rad; a tall stem leans less, so its cap stays over the rim ring
    var r = c.r, rx = (r() - 0.5) * lean, rz = (r() - 0.5) * lean, sr = capR * (0.16 + r() * 0.06);
    // Top of the leaning stem (Euler XYZ turns about Z first).
    var tx = x - h * Math.sin(rz), ty = h * Math.cos(rz) * Math.cos(rx), tz = z + h * Math.cos(rz) * Math.sin(rx);
    var big = capR > 0.2;
    c.solid.add(big ? S.cyl10 : S.cyl6, xf(x, 0, z, sr, h, sr, rx, 0, rz, M), STEM0, STEM1);
    c.solid.add(big ? S.cap : S.capLo, xf(tx, ty - capR * 0.06, tz, capR, capR * (0.9 + r() * 0.5), capR, rx, r() * TAU, rz, M), kind[0], kind[1]);
    if (lit) {
      c.glow.add(S.cyl6, xf(tx, ty - capR * 0.12, tz, capR * 0.62, 0.012, capR * 0.62, rx, 0, rz, M), shade(kind[2], 0.7));
      haloAt(c, M, tx, ty - capR * 0.15, tz, kind[2], capR * 3.2, 0.4);
    }
  }

  // Tall: one big mushroom (cap top under 2.8 m) with a small one at its foot. Low: a cluster of three under 0.7 m.
  function mushrooms(c, a, tall) {
    var r = c.r, M = at(a, 6.85, r() * TAU), kind = CAPS[(r() * CAPS.length) | 0], i;
    if (tall) {
      mushroom(c, M, 0, 0, 1.3 + r() * 0.9, 0.36 + r() * 0.12, kind, true);
      mushroom(c, M, 0.26, (r() - 0.5) * 0.3, 0.3 + r() * 0.25, 0.14 + r() * 0.05, kind, true);
      return;
    }
    for (i = 0; i < 3; i++) {
      var phi = i * TAU / 3 + r(), off = 0.1 + r() * 0.14;
      mushroom(c, M, Math.cos(phi) * off, Math.sin(phi) * off, 0.16 + r() * 0.32, 0.08 + r() * 0.07, kind, i === 0);
    }
  }

  // A fern: fronds arching out from one crown, under 0.5 m high and 0.5 m across.
  function fern(c, a) {
    var r = c.r, M = at(a, 6.85, r() * TAU), n = 6 + ((r() * 3) | 0), L = 0.34 + r() * 0.1, i;       // m, frond length
    for (i = 0; i < n; i++) {
      var s = L * (0.75 + r() * 0.35);
      c.solid.add(S.frond, xf(0, 0.015, 0, s, s * (0.9 + r() * 0.8), s, 0, i * TAU / n + (r() - 0.5) * 0.5, 0, M), LEAF0, r() < 0.5 ? LEAF1 : LEAF2);
    }
    c.glow.add(S.octa, xf(0, 0.09, 0, 0.025, 0.05, 0.025, 0, r() * TAU, 0, M), SPORE);
  }

  // A spiral shell: chambers shrinking along a spiral, leaning on its side, under 0.4 m. star: a starfish lies beside it.
  function shell(c, a, star) {
    var r = c.r, M = at(a, 6.85, r() * TAU), R = 0.1 + r() * 0.07, kind = SHELLS[(r() * SHELLS.length) | 0], K = 10, i;   // m
    var L = new THREE.Matrix4().copy(xf(0, 0, 0, 1, 1, 1, 0.35 + r() * 0.3, 0, 0, M));
    var low = 0;
    for (i = 0; i < K; i++) low = Math.min(low, Math.pow(0.8, K - 1 - i) * (Math.sin(i * 0.7) - 0.62));
    for (i = 0; i < K; i++) {
      var q = Math.pow(0.8, K - 1 - i) * R, th = i * 0.7, rad = 0.62 * q;
      c.gloss.add(i >= K - 2 ? S.ball : S.ico, xf(Math.cos(th) * q, Math.sin(th) * q - low * R + 0.01, 0, rad, rad, rad * 0.8, 0, 0, th, L), shade(kind[i % 2], 0.6), kind[i % 2]);
    }
    if (!star) return;
    var hex = CORALS[(r() * CORALS.length) | 0], sx = 0.3, sz = (r() - 0.5) * 0.3, turn = r() * TAU;
    for (i = 0; i < 5; i++) {
      var sa = turn + i * TAU / 5;
      limb(c.solid, M, sx, 0.035, sz, sx + Math.cos(sa) * 0.17, 0.012, sz + Math.sin(sa) * 0.17, 0.045, 0.01, hex[1], hex[0]);
    }
  }

  // Spores rising from a pod: small lights hanging in the air, all under 0.8 m.
  function spores(c, a) {
    var r = c.r, M = at(a, 6.85, 0), n = 5 + ((r() * 4) | 0), hex = r() < 0.5 ? SPORE : SEA, i;
    c.solid.add(S.ico, xf(0, 0.04, 0, 0.09, 0.07, 0.09, 0, r() * TAU, 0, M), LEAF0, shade(hex, 0.75));
    for (i = 0; i < n; i++) {
      var x = (r() - 0.5) * 0.7, y = 0.14 + r() * 0.6, z = (r() - 0.5) * 0.7, s = 0.016 + r() * 0.02;
      c.glow.add(S.octa, xf(x, y, z, s, s * 1.3, s, 0, r() * TAU, 0, M), hex, 0xffffff);
      if (i % 2 === 0) haloAt(c, M, x, y, z, hex, 0.35 + r() * 0.3, 0.4);
    }
  }

  // Vines hanging from under the edge of the island (the flat ring between the rock and the rim), some ending in a lit bud.
  function vines(c) {
    var r = c.r, n = 8 + ((r() * 4) | 0), mid = [0, 0], i;
    for (i = 0; i < n; i++) {
      var a = r() * TAU, len = 0.7 + r() * 1.7, w = 0.9 + r() * 0.6;                                // len in m
      // A negative height turns the blade upside down: its foot is at the island, its tip hangs free.
      var m = xf(Math.cos(a) * 7.38, -0.38, Math.sin(a) * 7.38, w, -len, w, 0, r() * TAU, 0);
      c.solid.add(S.blade, m, KELP0, KELP2);
      if (i % 3 === 0) {
        bladeMid(1, mid);
        _v2.set(mid[0], 1, mid[1]).applyMatrix4(m);
        var x = _v2.x, y = _v2.y - 0.03, z = _v2.z;
        c.glow.add(S.octa, xf(x, y, z, 0.035, 0.05, 0.035, 0, r() * TAU, 0), SEA, 0xe6fffb);
        halo(c, x, y, z, SEA, 0.6, 0.4);
      }
    }
  }

  // Angle of a far-half slot for a tall prop up to 0.5 m across: the two end slots are held back a little, so
  // the whole prop stays behind z = -2.5 m.
  function tallAngle(k, r) { return clamp(slotAngle(k, r), 3.61, 5.815); }

  function part6(c) {
    var r = c.r, i, a, rad, s;
    // The first far slot takes the widest prop: never one of the two end slots.
    for (i = 0; i < c.back.length; i++) {
      if (c.back[i] !== 11 && c.back[i] !== 18) { s = c.back[0]; c.back[0] = c.back[i]; c.back[i] = s; break; }
    }
    // Far half, tall: a tree (on two islands in three, else a pair of big mushrooms), corals, kelp, a big mushroom.
    if (c.n % 3 !== 0) tree(c, tallAngle(c.back[0], r)); else mushrooms(c, tallAngle(c.back[0], r), true);
    coral(c, tallAngle(c.back[1], r), true);
    coral(c, tallAngle(c.back[2], r), true);
    kelp(c, tallAngle(c.back[3], r));
    kelp(c, tallAngle(c.back[4], r));
    mushrooms(c, tallAngle(c.back[5], r), true);
    if (r() < 0.5) coral(c, tallAngle(c.back[6], r), true);
    // Near half, low: ferns, shells, small mushrooms and corals, spores.
    for (i = 0; i < 3; i++) fern(c, slotAngle(c.low[i], r));
    shell(c, slotAngle(c.low[3], r), true);
    shell(c, slotAngle(c.low[4], r), false);
    mushrooms(c, slotAngle(c.low[5], r), false);
    mushrooms(c, slotAngle(c.low[6], r), false);
    coral(c, slotAngle(c.low[7], r), false);
    coral(c, slotAngle(c.low[8], r), false);
    spores(c, slotAngle(c.low[9], r));
    if (r() < 0.6) spores(c, slotAngle(c.low[10], r)); else fern(c, slotAngle(c.low[10], r));
    // Sea grass all round the rim, with a few polyps in it.
    var tips = [0x58c08a, KELP1, SEA, LEAF1];
    for (i = 0; i < 26; i++) {
      a = r() * TAU; rad = 6.68 + r() * 0.34; s = 0.4 + r() * 0.3;
      c.solid.add(S.tuft, xf(Math.cos(a) * rad, 0, Math.sin(a) * rad, s, 0.22 + r() * 0.26, s, 0, r() * TAU, 0), KELP0, tips[(r() * 4) | 0]);
    }
    for (i = 0; i < 6; i++) {
      a = r() * TAU; rad = 6.5 + r() * 0.7;
      var pc = CORALS[(r() * CORALS.length) | 0];
      c.glow.add(S.octa, xf(Math.cos(a) * rad, 0.05, Math.sin(a) * rad, 0.04, 0.05, 0.04, 0, r() * TAU, 0), pc[1]);
    }
    vines(c);
    pebbles(c, 6);
  }

  /* ---- any part without a prop set of its own: standing stones in the part's tones, one carrying a light. */

  function partPlain(c) {
    var r = c.r, i, j, a;
    var hex = (typeof PW.levelColor === 'function') ? PW.levelColor(c.n) : pal('paper', 0xf2ead8);
    for (i = 0; i < 3; i++) {
      var h = i === 0 ? 1.7 + r() * 0.6 : 0.8 + r() * 0.7;             // m; with the stone's jitter, under 2.8
      var M = at(slotAngle(c.back[i], r), 6.85, r() * TAU);
      c.solid.add(S.stone, xf(0, h * 0.46, 0, 0.26, h * 0.54, 0.21, (r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12, M), shade(c.rock, 1.15, 0.06), shade(c.top, 1, 0.3));
      if (i === 0) {
        c.glow.add(S.octa, xf(0, h * 1.08 + 0.2, 0, 0.07, 0.11, 0.07, 0, r() * TAU, 0, M), hex);
        haloAt(c, M, 0, h * 1.08 + 0.2, 0, hex, 1.3, 0.5);
      }
    }
    var ns = 5 + ((r() * 3) | 0);
    for (i = 0; i < ns; i++) {
      a = slotAngle(c.low[i], r);
      var cnt = 1 + ((r() * 3) | 0);
      for (j = 0; j < cnt; j++) {
        var s = 0.14 + r() * 0.2, rad = 6.3 + 1.4 * s + r() * (1.1 - 2.8 * s), aa = a + (r() - 0.5) * 0.12;
        c.solid.add(S.stone, xf(Math.cos(aa) * rad, s * 0.35, Math.sin(aa) * rad, s, s * (0.55 + r() * 0.25), s * (0.8 + r() * 0.4), 0, r() * TAU, 0), shade(c.rock, 1.1, 0.06), shade(c.top, 1, 0.3));
      }
    }
    pebbles(c, 10);
  }

  var PARTS = [null, part1, part2, part3, part4, part5, part6];    // any other part id gets partPlain

  function decorate(n, group, part) {
    if (!group || !window.THREE) return;
    if (group.userData && group.userData.pwScenery) return;
    guard('island ' + n + ' props', function () {
      props();
      if (group.userData) group.userData.pwScenery = true;
      var r = rng(n * 7919 + 13), back = [], low = [], k;
      for (k = 0; k < 20; k++) (k >= 11 && k <= 18 ? back : low).push(k);
      // The props live in a rig whose +Z points away from the helix axis, whatever frame the engine's group uses.
      var rig = new THREE.Group();
      group.updateWorldMatrix(true, false);
      var we = group.matrixWorld.elements;
      if (we[12] * we[12] + we[14] * we[14] > 1) {
        if (typeof _mb.invert === 'function') _mb.copy(group.matrixWorld).invert(); else _mb.getInverse(group.matrixWorld);
        _v3.set(we[12], 0, we[14]).transformDirection(_mb);
        rig.rotation.y = Math.atan2(_v3.x, _v3.z);
      }
      group.add(rig);
      var c = {
        n: n, pid: partId(n, part), r: r, group: rig,
        rock: tone(part, 'rock', 0x1b2138), top: tone(part, 'top', 0x2a3350),
        back: shuffle(back, r), low: shuffle(low, r),
        solid: new Batch(), gloss: new Batch(), glass: new Batch(), glow: new Batch(),
        hp: [], hc: [], hs: [], glassMat: S.mGlass
      };
      guard('island ' + n + ' stalactites', function () { stalactites(c); });
      guard('island ' + n + ' rim', function () { (PARTS[c.pid] || partPlain)(c); });
      // Draw calls per island: solid, glow, halo points, plus glass (part 3), gloss and ring (part 4),
      // gloss and glass (part 5) or gloss (part 6): 3 to 5.
      [[c.solid, S.mSolid], [c.gloss, S.mGloss], [c.glass, c.glassMat], [c.glow, S.mGlow]].forEach(function (pair) {
        var mesh = pair[0].mesh(pair[1]);
        if (mesh) rig.add(mesh);
      });
      if (c.hp.length) {
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(c.hp, 3));
        g.setAttribute('aCol', new THREE.Float32BufferAttribute(c.hc, 3));
        g.setAttribute('aSP', new THREE.Float32BufferAttribute(c.hs, 2));
        var pts = new THREE.Points(g, S.mHalo);
        pts.renderOrder = 3;
        rig.add(pts);
      }
    });
  }

  /* ------------------------------------------------------------------ build and update */

  function build(scene, info) {
    if (built || !scene || !window.THREE) return;
    built = true;
    init();
    _white = _white || new THREE.Color(0xffffff);
    sceneRef = scene;
    info = info || {};
    var islands = (info.islands || []).filter(function (i) { return !!i; });
    var byN = {}, top = Number(info.top);
    islands.forEach(function (i) { byN[i.n] = i; });
    if (!(top > 0)) {
      top = 140;
      if (islands.length) top = Math.max.apply(null, islands.map(function (i) { return i.y; }));
    }
    // Tied to islands, not to metres, so the parts keep their sky however the helix is stretched or grows: dusk
    // at the foot, turning from island 4 up, space from island 19 (Fields and spacetime). Everything above
    // stands under the stars. The camera rides about 8 m above the island it is visiting.
    altLo = byN[4] ? byN[4].y + 8 : Math.min(25, top * 0.16);
    altHi = byN[19] ? byN[19].y + 8 : Math.min(112, top * 0.78);
    var R = Number(info.radius) > 0 ? Number(info.radius) : 50;
    var ov = Number(info.overview) > 0 ? Number(info.overview) : (top + 18) / 0.78 + R;
    try { canvasEl = document.getElementById('scene') || document.querySelector('canvas'); } catch (e) { canvasEl = null; }

    // Everything in `far` is at astronomical distance: the group follows the camera, so there is no parallax.
    far = new THREE.Group();
    scene.add(far);
    addTicker('sky follow', function (dt, time, camera) { far.position.copy(camera.position); });
    addTicker('fog colour', function (dt, time, camera, altNow) {
      fogCol.copy(FOG_LO).lerp(FOG_HI, altNow);
      var fog = sceneRef.fog;
      if (fog && fog.color) {
        fog.color.copy(fogCol);
        if (fog.density > 0) U.fogD.value = fog.density;
      }
    });
    addTicker('sky layers', function (dt, time, camera, altNow) {
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        if (!L.ready) continue;
        if (L.k < 1) L.k = Math.min(1, L.k + dt * 0.5);
        L.mat.opacity = L.base * (L.low + (1 - L.low) * altNow) * L.k;
      }
    });

    var frame = guard('band frame', bandFrame);
    guard('sky dome', buildDome);
    if (frame) {
      guard('stars', function () { buildStars(frame); });
      guard('Milky Way', function () { buildMilkyWay(frame); });
    }
    guard('nebulae', buildNebulae);
    guard('planet and moon', function () { buildPlanet(scene); });
    guard('shooting star', buildShootingStar);
    guard('cloud sea', function () { buildClouds(scene); });
    guard('floating rocks', function () { buildRocks(scene, top, islands, R); });
    guard('dust motes', function () { buildMotes(scene, islands); });
    guard('aurora', function () { buildAurora(scene, top, ov); });
    // The spire and the part markers belong to the helix alone: the engine hides this group on a voyage.
    var trail = new THREE.Group();
    scene.add(trail);
    PW.scenery.trail = trail;
    guard('spire', function () { buildSpire(trail, top); });
    guard('part markers', function () { buildMarkers(trail, info, byN, R); });
  }

  function update(dt, t, camera, overview) {
    if (!U || !camera) return;
    if (!(dt > 0)) dt = 0; else if (dt > 0.1) dt = 0.1;
    clock += dt * (reduce ? 0.12 : 1);
    U.time.value = clock;
    U.px.value = Math.min(window.devicePixelRatio || 1, 1.5);
    U.halfH.value = (canvasEl && canvasEl.height > 0) ? canvasEl.height * 0.5 : (window.innerHeight || 800) * 0.5 * U.px.value;

    // The sky turns to space with the camera's height. On a voyage the camera stays put, so the engine says how
    // high the island on show stands (sky.y), or sets the mix outright (sky.alt, 0 air to 1 space).
    var sky = PW.scenery.sky;
    var target = typeof sky.alt === 'number' ? sky.alt : smooth(altLo, altHi, typeof sky.y === 'number' ? sky.y : camera.position.y);
    alt = alt < 0 ? target : alt + (target - alt) * (1 - Math.exp(-dt * 2.5));
    U.alt.value = alt;

    for (var i = 0; i < tickers.length; i++) {
      var tk = tickers[i];
      if (tk.dead) continue;
      try { tk.fn(dt, clock, camera, alt, !!overview); } catch (e) {
        tk.dead = true;
        console.error(TAG + tk.name + ' update failed', e);
      }
    }
  }

  PW.scenery = { build: build, decorate: decorate, update: update, sky: { y: null, alt: null }, trail: null };
})();
