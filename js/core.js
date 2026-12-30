(function () {
  'use strict';

  var PW = window.PW = window.PW || {};
  var TRAIL = 50;             // stations planned for the trail
  var N = TRAIL;              // island count: the highest of TRAIL and the largest n registered; the colour ramp spans 1..N
  var DEG = Math.PI / 180;
  var TAU = Math.PI * 2;
  var STEP = 36 * DEG;        // helix angle between neighbours
  var RADIUS = 62;            // helix radius, m
  var RISE = 3.4;             // climb per island, m: one turn of ten islands climbs 34 m
  var GAP = 6;                // extra climb at each part boundary, m
  var EDGE = 7.5 / (RADIUS * STEP);   // share of the arc between two centres that lies on each island's own disc
  var FOG = 0.0021;           // fog density while visiting a station

  PW.C = {
    paper: 0xf2ead8, amber: 0xffb547, coral: 0xff6b5e, mint: 0x6ee7b7, sky: 0x58c4f6,
    violet: 0xa78bfa, steel: 0x8b97b8, slate: 0x2a3350, ink: 0x0b1026, white: 0xffffff
  };

  // tone: the colour of the flat top and of the rock under it, so each part reads as its own place.
  // look: which set of props and tints js/scenery.js gives the part's islands; the first two parts share one.
  PW.parts = [
    { id: 1, look: 1, name: 'Motion and energy', from: 1, to: 6, tone: { top: 0x2a3350, rock: 0x1b2138 } },
    { id: 2, look: 1, name: 'Waves, heat and light', from: 7, to: 12, tone: { top: 0x24405a, rock: 0x172a3f } },
    { id: 3, look: 2, name: 'Classical machinery', from: 13, to: 18, tone: { top: 0x4b4038, rock: 0x2c221c } },
    { id: 4, look: 3, name: 'Fields and spacetime', from: 19, to: 22, tone: { top: 0x1a4a52, rock: 0x0f2b33 } },
    { id: 5, look: 4, name: 'Quantum and cosmos', from: 23, to: 28, tone: { top: 0x241a44, rock: 0x130d2a } },
    { id: 6, look: 5, name: 'Chemistry', from: 29, to: 38, tone: { top: 0x163e22, rock: 0x582612 } },    // bottle-glass green on copper
    { id: 7, look: 6, name: 'Life', from: 39, to: 50, tone: { top: 0x07304e, rock: 0x86382f } }          // lagoon blue on coral rock
  ];

  // The short tour: the islands a newcomer in Explore is led along. A later file may set its own list.
  // Which file holds which islands: [file, first island, last island]. The page loads the file of the island the
  // visit starts on, starts, and fetches the others afterwards (see "stations on demand"). One line per file, in
  // this exact form: tools/bundle.py reads the file names from here. The self-test checks it against what each
  // file registers.
  PW.files = [
    ['js/stations-1.js', 1, 4],
    ['js/stations-2.js', 5, 8],
    ['js/stations-3.js', 9, 12],
    ['js/stations-4.js', 13, 16],
    ['js/stations-5.js', 17, 20],
    ['js/stations-6.js', 21, 24],
    ['js/stations-7.js', 25, 28],
    ['js/stations-8.js', 29, 31],
    ['js/stations-9.js', 32, 33],
    ['js/stations-10.js', 34, 36],
    ['js/stations-11.js', 37, 38],
    ['js/stations-12.js', 39, 41],
    ['js/stations-13.js', 42, 44],
    ['js/stations-14.js', 45, 47],
    ['js/stations-15.js', 48, 50]
  ];
  PW.tour = [3, 4, 5, 6, 7, 8, 10, 12, 14, 22, 28, 30, 33, 42, 46, 47, 48, 49];

  var RAMP = [PW.C.amber, PW.C.coral, PW.C.violet, PW.C.sky, PW.C.mint];

  function rgb(hex) { return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]; }
  function css(hex) {
    if (typeof hex === 'string') return hex;
    return '#' + ('000000' + ((Number(hex) || 0) & 0xffffff).toString(16)).slice(-6);
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function list(v) { return Array.isArray(v) ? v : []; }

  PW.css = css;
  PW.clamp = clamp;
  // A draw from the standard normal law. It reads Math.random when called, so Expert's seed applies.
  PW.gauss = function (rnd) { rnd = rnd || Math.random; var u = 1 - rnd(), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

  PW.levelColor = function (n) {
    var t = clamp((n - 1) / Math.max(N - 1, 1), 0, 1) * (RAMP.length - 1);
    var i = Math.min(RAMP.length - 2, Math.floor(t));
    var f = t - i;
    var a = rgb(RAMP[i]), b = rgb(RAMP[i + 1]);
    var r = Math.round(a[0] + (b[0] - a[0]) * f);
    var g = Math.round(a[1] + (b[1] - a[1]) * f);
    var bl = Math.round(a[2] + (b[2] - a[2]) * f);
    return (r << 16) | (g << 8) | bl;
  };

  var SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  var fmtBad = 0;             // how many times PW.fmt was handed a NaN; the self-test watches this

  // Fixed decimals for everyday sizes, m×10ⁿ from ten million up, a dash for NaN.
  PW.fmt = function (x, digits) {
    x = Number(x);
    var d = digits === undefined ? 2 : clamp(Math.round(digits) || 0, 0, 12);
    if (x !== x) { fmtBad++; return '–'; }
    if (x === Infinity) return '∞';
    if (x === -Infinity) return '-∞';
    if (Math.abs(x) >= 1e7) {
      var parts = x.toExponential(Math.min(d, 3)).split('e');
      var ex = String(parseInt(parts[1], 10)), sup = '';
      for (var i = 0; i < ex.length; i++) sup += SUP[ex.charAt(i)] || '';
      return parts[0] + '×10' + sup;
    }
    var s = x.toFixed(d);
    return Number(s) === 0 ? (0).toFixed(d) : s;
  };

  // A number for worked arithmetic: rounded to at most d decimals, no trailing zeros, a real minus sign. The next line
  // of the sum must start from the number printed, so take PW.round first and print that.
  PW.round = function (x, d) { return Number(Number(x).toFixed(d === undefined ? 4 : d)); };
  PW.plain = function (x, d) { return String(PW.round(x, d)).replace('-', '−'); };

  // ------------------------------------------------------------------ languages
  //
  // The page is written in English. Another language is a dictionary, English string to translation, registered
  // by js/i18n-<lang>.js with PW.i18n.add. Nothing in a station changes: text is translated where it reaches the
  // screen. tr() looks a string up whole; failing that with its numbers replaced by #, so that
  // "Mode 3 of 12, 0.07 Hz" finds "Mode # of #, # Hz" and gets its own numbers back (in order, or by #1, #2 ...
  // where the translation moves them). A string with no entry stays in English.
  var LANGS = { en: 'English', fr: 'Français', es: 'Español', pt: 'Português' };
  var LANG_TAGS = { en: 'en-US', fr: 'fr-FR', es: 'es-ES', pt: 'pt-BR' };      // for speech, and the page's lang where a region matters
  var i18n = PW.i18n = { lang: 'en', names: LANGS, dicts: {}, dict: null, harvest: null, where: 0 };
  var trSeen = {}, trCount = 0;
  var NUM_RE = /[+\-−]?\d+(?:[.,]\d+)*(?:[eE][+\-−]?\d+)?/g;

  function trLookup(s, d) {
    if (!/[A-Za-zÀ-ɏ]{2}/.test(s)) return s;       // no word in it: a number, a unit sign, a formula
    if (/^\s*\\[\[(]/.test(s) && /\\[\])]\s*$/.test(s) && s.indexOf('\\(', 3) < 0) return s;      // one piece of raw maths
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), body = m[2], v;
    if (d && (v = d[body]) !== undefined) return m[1] + v + m[3];
    var nums = [], key = body.replace(NUM_RE, function (x) { nums.push(x); return '#'; });
    if (nums.length && d && (v = d[key]) !== undefined) {
      var i = 0;
      return m[1] + v.replace(/#(\d)?/g, function (all, k) { var n = k ? nums[k - 1] : nums[i++]; return n === undefined ? all : n; }) + m[3];
    }
    var h = i18n.harvest;
    // A sentence the engine built round other text (see trf): its frame is translated, then each part.
    var rc = recipes[body];
    if (rc) {
      if (h && h[rc[0]] === undefined) h[rc[0]] = i18n.where;
      v = d && d[rc[0]] !== undefined ? d[rc[0]] : rc[0];
      return m[1] + v.replace(/\{(\d)\}/g, function (all, k) { var a = rc[1][k]; return a === undefined ? '' : typeof a === 'string' ? tr(a) : String(a); }) + m[3];
    }
    // Collecting strings for the translators: a string not known whole is kept as its template.
    if (h && h[body] === undefined && h[key] === undefined) h[nums.length ? key : body] = i18n.where;
    return s;
  }

  // Builds an English sentence from a frame and its parts, 'Next: {0}' and a title, and remembers how: tr() then
  // translates the frame and each part on its own, so the dictionary needs no entry per island.
  var recipes = {}, recipeCount = 0;
  function trf(tpl) {
    var args = Array.prototype.slice.call(arguments, 1);
    var out = tpl.replace(/\{(\d)\}/g, function (all, k) { return args[k] === undefined ? '' : String(args[k]); });
    if (recipes[out.trim()] === undefined) {
      if (recipeCount++ > 8000) { recipes = {}; recipeCount = 0; }
      recipes[out.trim()] = [tpl, args];
    }
    return out;
  }
  PW.trf = trf;

  function tr(s) {
    if (typeof s !== 'string' || (!i18n.dict && !i18n.harvest)) return s;
    var hit = trSeen[s];
    if (hit !== undefined) return hit;
    if (trCount++ > 8000) { trSeen = {}; trCount = 0; }       // strings with running numbers would fill it for ever
    return (trSeen[s] = trLookup(s, i18n.dict));
  }

  PW.tr = tr;
  i18n.add = function (lang, dict) { if (LANGS[lang] && dict) i18n.dicts[lang] = dict; };

  PW.mat = function (hex, opts) {
    opts = opts || {};
    var o = {
      color: hex,
      roughness: opts.rough === undefined ? 0.6 : opts.rough,
      metalness: opts.metal === undefined ? 0.1 : opts.metal
    };
    if (opts.emissive) { o.emissive = hex; o.emissiveIntensity = opts.emissive; }
    if (opts.opacity !== undefined && opts.opacity < 1) { o.transparent = true; o.opacity = opts.opacity; }
    return new THREE.MeshStandardMaterial(o);
  };

  // Blending for text and pictures: colour as usual, but the alpha left in the frame goes to 0 under them. The glow
  // pass reads that alpha as a mask, so labels, signs and postcards never glow. The screen itself has no alpha.
  function maskBlend(m, premult) {
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.AddEquation;
    m.blendSrc = premult ? THREE.OneFactor : THREE.SrcAlphaFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
    m.blendSrcAlpha = THREE.ZeroFactor;
    m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    m._pwMask = true;
    return m;
  }

  var labels = [];
  var LABEL_PX = 64;          // canvas pixels per text line
  var LABEL_BOX = 1.5;        // canvas height / text line height
  var LABEL_PHONE = 1.4;      // how much taller a label is drawn in the phone layout (narrow()): from that far a 0.3 m label is 8 px high
  // How much wider: as much as taller, so the letters keep their shape, where there is room. Stations set labels
  // side by side with a few pixels between them (island 47's top row): there fitLabels() narrows the ones that
  // would run together, down to the width they have on a wide screen.
  var LABEL_WIDTHS = [1.4, 1.2, 1];

  PW.label = function (text, opts) {
    opts = opts || {};
    var h = opts.h || 0.45;
    var color = opts.color || '#e8ecf4';
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    var tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    var sprite = new THREE.Sprite(maskBlend(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false
    }), false));
    sprite.renderOrder = 10;
    sprite._wide = LABEL_WIDTHS[0];
    var font = '600 ' + LABEL_PX + 'px "Space Grotesk", "Inter", system-ui, sans-serif';
    var current = null;
    function draw(str) {
      ctx.font = font;
      var w = Math.ceil(ctx.measureText(str).width) + 28;
      var hh = Math.ceil(LABEL_PX * LABEL_BOX);
      canvas.width = w;
      canvas.height = hh;
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(5, 8, 20, 0.9)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = color;
      ctx.fillText(str, w / 2, hh / 2 + 2);
      tex.needsUpdate = true;
      var k = h * LABEL_BOX, phone = narrow();
      sprite.scale.set(k * w / hh * (phone ? sprite._wide : 1), k * (phone ? LABEL_PHONE : 1), 1);
    }
    sprite.setText = function (str) {
      str = String(str);
      if (str === current) return;
      current = str;
      draw(tr(str));
    };
    sprite._redraw = function () { if (current !== null) draw(tr(current)); };
    sprite.setText(text === undefined ? '' : text);
    labels.push(sprite);
    return sprite;
  };

  // Phone layout, a few times a second: gives each label of the visited island the widest of LABEL_WIDTHS that runs
  // into no neighbour and stays on the screen. The largest text chooses first. A label widens only with room to
  // spare, so it does not flicker between two widths while the scene moves.
  var fitV = null;
  function fitLabels(root) {
    if (!fitV) fitV = { p: new THREE.Vector3(), s: new THREE.Vector3() };
    var vw = window.innerWidth || 1, vh = window.innerHeight || 1, list = [], i, j, k;
    var f = vh / 2 / Math.tan(camera.fov * Math.PI / 360);
    for (i = 0; i < labels.length; i++) {
      var s = labels[i], o = s, seen = true;
      while (o && o !== root) { if (!o.visible) { seen = false; break; } o = o.parent; }
      if (!seen || !o || !s.material.map || s.material.opacity < 0.05) continue;
      fitV.p.setFromMatrixPosition(s.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      var z = -fitV.p.z;
      if (z < 0.5) continue;
      fitV.s.setFromMatrixScale(s.matrixWorld);
      var im = s.material.map.image, h = fitV.s.y * f / z, one = fitV.s.x * f / z / s._wide;
      if (!im || !im.width || h < 1) continue;
      one *= Math.max(0.2, 1 - 24 / im.width);           // the text, without the margin of its canvas
      fitV.p.applyMatrix4(camera.projectionMatrix);
      list.push({ s: s, x: (fitV.p.x + 1) / 2 * vw, y: (1 - fitV.p.y) / 2 * vh, h: h / LABEL_BOX, one: one, c: s.center.x, w: 1 });
    }
    list.sort(function (a, b) { return b.h - a.h; });
    for (i = 0; i < list.length; i++) {
      var a = list[i];
      for (j = 0; j < LABEL_WIDTHS.length; j++) {
        var w = LABEL_WIDTHS[j], gap = w > a.s._wide ? 8 : 3, ok = true;
        var x0 = a.x - a.one * w * a.c, x1 = x0 + a.one * w;
        if (w > 1 && (x0 < 2 || x1 > vw - 2)) ok = false;
        for (k = 0; ok && w > 1 && k < list.length; k++) {
          var b = list[k];
          if (b === a || Math.abs(a.y - b.y) > (a.h + b.h) / 2) continue;
          var bx = b.x - b.one * b.w * b.c;
          if (x0 < bx + b.one * b.w + gap && x1 > bx - gap) ok = false;
        }
        if (ok) break;
      }
      a.w = LABEL_WIDTHS[Math.min(j, LABEL_WIDTHS.length - 1)];
      if (a.w !== a.s._wide) { a.s.scale.x *= a.w / a.s._wide; a.s._wide = a.w; }
    }
  }

  var arrowGeo = null;
  var HEAD = 0.32;            // cone head length, metres

  PW.arrow = function (hex) {
    if (!arrowGeo) {
      var sg = new THREE.CylinderGeometry(0.05, 0.05, 1, 10);
      sg.translate(0, 0.5, 0);
      var hg = new THREE.ConeGeometry(0.14, HEAD, 14);
      hg.translate(0, HEAD / 2, 0);
      sg.userData.shared = hg.userData.shared = true;     // every arrow on the trail uses these two: unloading skips them
      arrowGeo = { shaft: sg, head: hg, up: new THREE.Vector3(0, 1, 0) };
    }
    var o = new THREE.Object3D();
    var m = PW.mat(hex, { emissive: 0.45, rough: 0.5 });
    var shaft = new THREE.Mesh(arrowGeo.shaft, m);
    var head = new THREE.Mesh(arrowGeo.head, m);
    shaft._pwNoShadow = head._pwNoShadow = true;      // a vector is a drawing, not a thing: it casts no shadow
    o.add(shaft);
    o.add(head);
    var d = new THREE.Vector3();
    o.setVec = function (origin, vec) {
      var len = vec.length();
      if (!(len >= 0.02) || !isFinite(len)) { o.visible = false; return; }
      o.visible = true;
      o.position.copy(origin);
      d.copy(vec).divideScalar(len);
      o.quaternion.setFromUnitVectors(arrowGeo.up, d);
      var hl = Math.min(HEAD, len * 0.5);
      shaft.scale.y = len - hl;
      head.position.y = len - hl;
      head.scale.y = hl / HEAD;
    };
    o.visible = false;
    return o;
  };

  // Set by the frame loop around each station update: the station's clock, and a counter of update calls.
  // trailClock < 0 means no update is running (build, reset, self-test): every push is kept.
  var trailClock = -1, trailStamp = 0;

  PW.trail = function (hex, maxPoints) {
    var max = Math.max(2, (maxPoints | 0) || 200);
    var arr = new Float32Array(max * 3);
    var n = 0;
    var geo = new THREE.BufferGeometry();
    var attr = new THREE.BufferAttribute(arr, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    geo.setDrawRange(0, 0);
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: 0.85 }));
    line.frustumCulled = false;
    var lastT = -1e9, lastStamp = -1;
    return {
      object: line,
      push: function (v) {
        // A trail gains at most 60 points per second of simulated time, so it spans the same time on a 60 Hz and a
        // 120 Hz screen. A push that comes sooner, from a later update call, moves the head instead of adding a point.
        // Several pushes inside one update call (a station drawing a whole curve) are all kept.
        var move = false;
        if (trailClock >= 0) {
          if (trailStamp !== lastStamp && trailClock >= lastT && trailClock - lastT < 1 / 61 && n > 0) move = true;
          else { lastT = trailClock; lastStamp = trailStamp; }
        }
        if (move) n--;
        else if (n === max) { arr.copyWithin(0, 3); n--; }
        arr[n * 3] = v.x; arr[n * 3 + 1] = v.y; arr[n * 3 + 2] = v.z;
        n++;
        attr.needsUpdate = true;
        geo.setDrawRange(0, n);
      },
      clear: function () { n = 0; lastT = -1e9; lastStamp = -1; geo.setDrawRange(0, 0); }
    };
  };

  // ---------------------------------------------------------------- 2D plots

  var FONT_NUM = '9.5px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
  var FONT_AXIS = '"Inter", system-ui, sans-serif';
  var AXIS_PX = 10.5;
  var PX_LIMIT = 20000;       // canvas paths misbehave far outside the bitmap
  var hud = null;

  // The HUD text colours, read from the page's CSS variables the first time a graph needs them.
  function hudColors() {
    if (hud) return hud;
    hud = { text: '#e8ecf4', muted: '#a3adc9' };
    try {
      var cs = window.getComputedStyle(document.documentElement);
      var t = cs.getPropertyValue('--text'), m = cs.getPropertyValue('--muted');
      if (t && t.trim()) hud.text = t.trim();
      if (m && m.trim()) hud.muted = m.trim();
    } catch (e) { /* keep the defaults */ }
    return hud;
  }

  function tickCount(v) { return v === undefined ? 4 : clamp(Math.round(Number(v)) || 0, 0, 12); }

  function expoText(v, span) {
    if (Math.abs(v) < Math.abs(span) * 1e-9) return '0';
    return v.toExponential(1).replace('e+', 'e').replace('.0e', 'e');
  }

  // n + 1 evenly spaced tick numbers from min to max, with the fewest decimals that still tell them apart.
  function tickTexts(min, max, n) {
    var span = max - min, vals = [], i, d, ok;
    for (i = 0; i <= n; i++) vals.push(min + span * i / n);
    var big = Math.max(Math.abs(min), Math.abs(max));
    if (big >= 1e4 || big < 1e-2) return vals.map(function (v) { return expoText(v, span); });
    var step = Math.abs(span) / n;
    for (d = 0; d < 3; d++) {
      ok = true;
      for (i = 0; i <= n; i++) if (Math.abs(vals[i] - Number(vals[i].toFixed(d))) > step * 0.02) ok = false;
      if (ok) break;
    }
    return vals.map(function (v) { return String(Number(v.toFixed(d)) || 0); });
  }

  // An axis name in the HUD text colour, shrunk if it is longer than the side it runs along.
  function axisName(ctx, str, room, x, y, turn) {
    var size = AXIS_PX;
    ctx.font = '500 ' + size + 'px ' + FONT_AXIS;
    var tw = ctx.measureText(str).width;
    if (tw > room && tw > 0) {
      size = Math.max(8, AXIS_PX * room / tw);
      ctx.font = '500 ' + size.toFixed(1) + 'px ' + FONT_AXIS;
    }
    ctx.save();
    ctx.translate(x, y);
    if (turn) ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = turn ? 'middle' : 'alphabetic';
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }

  // Frame, grid, tick numbers and axis names. Returns the data-to-pixel maps X and Y and the frame in CSS px:
  // x0 left, x1 right, y0 top, y1 bottom. The inside of the frame is left clear for the station's own legend.
  // Margins: top 6, right 8, bottom 26, left 38 (44 when a y name has to fit beside the numbers).
  PW.axes = function (ctx, w, h, opts) {
    opts = opts || {};
    var col = hudColors();
    var x0 = opts.yLabel ? 44 : 38, y0 = 6;
    var x1 = Math.max(x0 + 20, Math.round(w - 8)), y1 = Math.max(y0 + 20, Math.round(h - 26));
    var xmin = fin(opts.xmin) ? opts.xmin : 0, xmax = fin(opts.xmax) ? opts.xmax : xmin + 1;
    var ymin = fin(opts.ymin) ? opts.ymin : 0, ymax = fin(opts.ymax) ? opts.ymax : ymin + 1;
    if (xmax === xmin) xmax = xmin + 1;
    if (ymax === ymin) ymax = ymin + 1;
    var sx = (x1 - x0) / (xmax - xmin), sy = (y1 - y0) / (ymax - ymin);
    function X(x) { return x0 + (x - xmin) * sx; }
    function Y(y) { return y1 - (y - ymin) * sy; }
    var nx = tickCount(opts.xTicks), ny = tickCount(opts.yTicks);
    var i, px, py, txt;

    ctx.save();
    if (ctx.setLineDash) ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = col.muted;

    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    for (i = 1; i < nx; i++) { px = Math.round(x0 + (x1 - x0) * i / nx) + 0.5; ctx.moveTo(px, y0); ctx.lineTo(px, y1); }
    for (i = 1; i < ny; i++) { py = Math.round(y1 - (y1 - y0) * i / ny) + 0.5; ctx.moveTo(x0, py); ctx.lineTo(x1, py); }
    ctx.stroke();

    ctx.globalAlpha = 0.38;
    ctx.beginPath();
    if (ymin < 0 && ymax > 0) { py = Math.round(Y(0)) + 0.5; ctx.moveTo(x0, py); ctx.lineTo(x1, py); }
    if (xmin < 0 && xmax > 0) { px = Math.round(X(0)) + 0.5; ctx.moveTo(px, y0); ctx.lineTo(px, y1); }
    ctx.stroke();

    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.rect(x0 - 0.5, y0 - 0.5, x1 - x0 + 1, y1 - y0 + 1);
    for (i = 0; i <= nx && nx > 0; i++) { px = Math.round(x0 + (x1 - x0) * i / nx) + 0.5; ctx.moveTo(px, y1); ctx.lineTo(px, y1 + 3.5); }
    for (i = 0; i <= ny && ny > 0; i++) { py = Math.round(y1 - (y1 - y0) * i / ny) + 0.5; ctx.moveTo(x0 - 3.5, py); ctx.lineTo(x0, py); }
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = col.muted;
    ctx.font = FONT_NUM;
    if (nx > 0) {
      txt = tickTexts(xmin, xmax, nx);
      ctx.textBaseline = 'alphabetic';
      for (i = 0; i <= nx; i++) {
        ctx.textAlign = i === nx ? 'right' : 'center';
        ctx.fillText(txt[i], x0 + (x1 - x0) * i / nx + (i === nx ? 3 : 0), y1 + 13);
      }
    }
    if (ny > 0) {
      txt = tickTexts(ymin, ymax, ny);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (i = 0; i <= ny; i++) ctx.fillText(txt[i], x0 - 5, clamp(y1 - (y1 - y0) * i / ny, y0 + 4, y1));
    }

    ctx.fillStyle = col.text;
    if (opts.xLabel) axisName(ctx, String(opts.xLabel), x1 - x0, (x0 + x1) / 2, y1 + 24, false);
    if (opts.yLabel) axisName(ctx, String(opts.yLabel), y1 - y0, 6.5, (y0 + y1) / 2, true);
    ctx.restore();

    return { X: X, Y: Y, x0: x0, y0: y0, x1: x1, y1: y1, xmin: xmin, xmax: xmax, ymin: ymin, ymax: ymax };
  };

  function clipToFrame(ctx, ax) {
    ctx.beginPath();
    ctx.rect(ax.x0, ax.y0, ax.x1 - ax.x0, ax.y1 - ax.y0);
    ctx.clip();
  }

  PW.plotLine = function (ctx, ax, xs, ys, cssColor, width, dash) {
    if (!ctx || !ax || !xs || !ys) return;
    var n = Math.min(xs.length, ys.length), pen = false, i, px, py;
    ctx.save();
    clipToFrame(ctx, ax);
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      if (!fin(xs[i]) || !fin(ys[i])) { pen = false; continue; }
      px = ax.X(xs[i]); py = ax.Y(ys[i]);
      if (!isFinite(px) || !isFinite(py)) { pen = false; continue; }
      px = clamp(px, -PX_LIMIT, PX_LIMIT); py = clamp(py, -PX_LIMIT, PX_LIMIT);
      if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      pen = true;
    }
    if (ctx.setLineDash) ctx.setLineDash(Array.isArray(dash) ? dash : []);
    ctx.strokeStyle = cssColor || hudColors().text;
    ctx.lineWidth = width > 0 ? width : 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  };

  PW.plotDots = function (ctx, ax, xs, ys, cssColor, radius) {
    if (!ctx || !ax || !xs || !ys) return;
    var n = Math.min(xs.length, ys.length), r = radius > 0 ? radius : 2, i, px, py;
    ctx.save();
    clipToFrame(ctx, ax);
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      if (!fin(xs[i]) || !fin(ys[i])) continue;
      px = ax.X(xs[i]); py = ax.Y(ys[i]);
      if (!(px > ax.x0 - r && px < ax.x1 + r && py > ax.y0 - r && py < ax.y1 + r)) continue;
      if (r < 1.2) { ctx.rect(px - r, py - r, r * 2, r * 2); }
      else { ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, TAU); }
    }
    ctx.fillStyle = cssColor || hudColors().text;
    ctx.fill();
    ctx.restore();
  };

  // ---------------------------------------------------------------- stations

  var defs = {};
  var params = {};
  var built = {};             // n -> true once build() has run without throwing
  var tried = {};             // n -> true once build() has been attempted
  var buildErr = {};          // n -> message of the error build() threw

  function optionList(c) {
    return list(c.options).map(function (o) {
      if (o !== null && typeof o === 'object') return { value: o.value, label: String(o.label === undefined ? o.value : o.label) };
      return { value: o, label: String(o) };
    });
  }

  // The value a control starts with: slider number, toggle boolean, select option value, button click count 0.
  function initial(c) {
    if (c.type === 'toggle') return !!c.value;
    if (c.type === 'button') return 0;
    if (c.type === 'select') {
      var os = optionList(c), i;
      for (i = 0; i < os.length; i++) if (os[i].value === c.value) return os[i].value;
      for (i = 0; i < os.length; i++) if (String(os[i].value) === String(c.value)) return os[i].value;
      return os.length ? os[0].value : c.value;
    }
    var v = Number(c.value);
    if (!isFinite(v) || c.value === undefined || c.value === null) v = isFinite(Number(c.min)) ? Number(c.min) : 0;
    return v;
  }

  function defaults(def) {
    var p = {};
    list(def.controls).forEach(function (c) { if (c && c.key !== undefined) p[c.key] = initial(c); });
    return p;
  }

  PW.addStation = function (def) {
    if (!def) return;
    var n = Math.round(Number(def.n));
    if (!(n >= 1)) return;
    if (started && n > N) return;      // the islands are already laid out
    def.n = n;
    defs[n] = def;
    params[n] = defaults(def);
    if (!started && n > N) N = n;
    var tag = document.currentScript;
    regBy[n] = tag && tag.getAttribute ? (tag.getAttribute('src') || '') : '';
  };

  // ---- sound that is the physics
  //
  // Off until the visitor switches it on (map drawer, "Sound"); the audio context is made on that click, or on the
  // first click or key of a later visit that finds the switch on. PW.sound is all a station gets: named sine voices
  // and short ticks. A station's `sound(p, s)` is called once a frame for the island being visited, while sound is
  // on and the run is not paused. Every voice stops on leaving the island, on pause, on mute and when the tab hides.
  var SOUND_STORE = 'science-trail-sound';
  var snd = { on: false, ctx: null, out: null, voices: {}, count: 0, ticks: [], err: {}, live: false };
  var SOUND_VOICES = 4, SOUND_TICKS = 20, SOUND_GAIN = 0.125;      // master about -18 dB, then a limiter
  function soundOpen() {
    if (snd.ctx) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      snd.ctx = new AC();
      var lim = snd.ctx.createDynamicsCompressor();
      lim.threshold.value = -6; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
      snd.out = snd.ctx.createGain();
      snd.out.gain.value = SOUND_GAIN;
      snd.out.connect(lim);
      lim.connect(snd.ctx.destination);
    } catch (e) { snd.ctx = null; return false; }
    return true;
  }
  function soundQuiet() {
    Object.keys(snd.voices).forEach(function (id) { PW.sound.tone(id, 0, 0); });
    snd.live = false;
  }
  function soundNum(v, lo, hi) { return typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : null; }
  PW.sound = {
    // A named sine voice: made on first use, updated after, stopped by gain 0. At most four at once.
    tone: function (id, freq, gain) {
      id = String(id);
      var c = snd.ctx, v = snd.voices[id], f = soundNum(freq, 20, 12000), g = soundNum(gain, 0, 1);
      if (!c || !snd.on) return;
      if (snd.mute && g) return;
      if (g === null || f === null || g === 0) {
        if (!v) return;
        delete snd.voices[id];
        snd.count--;
        try { v.gain.gain.setTargetAtTime(0, c.currentTime, 0.01); v.osc.stop(c.currentTime + 0.08); } catch (e) { /* already stopped */ }
        return;
      }
      try {
        if (!v) {
          if (snd.count >= SOUND_VOICES) return;
          v = snd.voices[id] = { osc: c.createOscillator(), gain: c.createGain() };
          snd.count++;
          v.osc.type = 'sine';
          v.osc.frequency.value = f;
          v.gain.gain.value = 0;
          v.osc.connect(v.gain);
          v.gain.connect(snd.out);
          v.osc.start();
        }
        v.osc.frequency.setTargetAtTime(f, c.currentTime, 0.008);
        v.gain.gain.setTargetAtTime(g, c.currentTime, 0.008);
      } catch (e) { /* the context has gone: stay silent */ }
    },
    // One short click. At most twenty a second: the rest are dropped.
    tick: function (freq, gain) {
      var c = snd.ctx, f = soundNum(freq, 20, 12000), g = soundNum(gain, 0, 1);
      if (!c || !snd.on || snd.mute || f === null || !g) return;
      var t = c.currentTime, k = snd.ticks;
      while (k.length && k[0] < t - 1) k.shift();
      if (k.length >= SOUND_TICKS) return;
      k.push(t);
      try {
        var o = c.createOscillator(), e = c.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        e.gain.setValueAtTime(0, t);
        e.gain.linearRampToValueAtTime(g, t + 0.002);
        e.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);
        o.connect(e);
        e.connect(snd.out);
        o.start(t);
        o.stop(t + 0.06);
      } catch (err) { /* stay silent */ }
    }
  };
  // The island's own sound, once a frame. A throw is logged once per island and never stops the frame.
  function soundFrame(def) {
    if (!snd.on || !snd.ctx || !def || typeof def.sound !== 'function') return;
    // The first frame after silence makes no sound: the island catches up with what happened meanwhile, so the
    // events of that time do not burst out at once.
    snd.mute = !snd.live;
    snd.live = true;
    try { def.sound(params[active], PW.sound); }
    catch (e) {
      if (!snd.err[active]) { snd.err[active] = true; console.error('[Science Trail] station ' + active + ' failed in sound', e); }
    }
    snd.mute = false;
  }
  function setSound(on, byHand) {
    on = !!on;
    if (on && byHand && !soundOpen()) { on = false; say('This browser cannot play sound.'); }
    if (!on) soundQuiet();
    snd.on = on;
    if (byHand) storeSet(SOUND_STORE, on ? '1' : '0');
    if (on && snd.ctx && snd.ctx.state === 'suspended' && snd.ctx.resume) { try { snd.ctx.resume(); } catch (e) { /* stays suspended */ } }
    list(ui.soundSw).forEach(function (b) { b.setAttribute('aria-pressed', (b.getAttribute('data-sound') === 'on') === on ? 'true' : 'false'); });
    if (started) { syncDesc(); syncHands(); }
  }

  // ---- stations on demand
  //
  // PW.files says which file holds which islands. The page writes one script tag before PW.start: the file of the
  // island the visit starts on (PW.firstFile). After the start the other files come in one at a time, each at an
  // idle moment, nearest to the visitor first; a file needed by a jump is fetched at once. Until its file is in,
  // an island is a number with a quiet placeholder for a name; fileArrived fills in what the page shows of it.
  var regBy = {};             // n -> the src of the script tag that registered it ('' for inline code)
  var fileList = [], fileOf = {};
  var loads = { waiters: [], rush: false, stale: false, link: null, signs: 0, cost: [] };     // cost: ms each arrival took, for tests
  list(PW.files).forEach(function (row) {
    var f = { src: String(row[0]), from: Math.round(Number(row[1])), to: Math.round(Number(row[2])), state: '' };   // '', loading, ok, failed
    fileList.push(f);
    for (var n = f.from; n <= f.to; n++) fileOf[n] = f;
  });
  // An island that is here, or that a file will bring.
  function exists(n) { return !!defs[n] || !!fileOf[n]; }
  function fileHas(f) { for (var n = f.from; n <= f.to; n++) if (!defs[n]) return false; return true; }
  function fileSettled(f) { if (f.state !== 'ok' && fileHas(f)) f.state = 'ok'; return f.state === 'ok' || f.state === 'failed'; }
  function allSettled() { return fileList.every(fileSettled); }
  function flushWaiters() {
    if (!allSettled()) return;
    var w = loads.waiters.splice(0);
    w.forEach(function (fn) { try { fn(); } catch (e) { console.error('[Science Trail] a PW.whenAll callback failed', e); } });
  }
  // Not before 150 ms have passed, and then at an idle moment: the frames in between stay whole.
  function idle(fn) {
    if (loads.rush) { setTimeout(fn, 0); return; }
    setTimeout(function () {
      if (window.requestIdleCallback) window.requestIdleCallback(function () { fn(); }, { timeout: 1500 });
      else fn();
    }, 150);
  }
  function loadFile(f) {
    if (f.state === 'loading' || fileSettled(f) && f.state === 'ok') return;
    f.state = 'loading';
    var tag = document.createElement('script');
    tag.src = f.src;
    tag.async = true;
    tag.onload = function () { f.state = fileHas(f) ? 'ok' : 'failed'; fileDone(f); };
    tag.onerror = function () { f.state = 'failed'; if (tag.parentNode) tag.parentNode.removeChild(tag); fileDone(f); };
    (document.body || document.documentElement).appendChild(tag);
  }
  function fileDone(f) {
    var t0 = clockNow();
    if (f.state === 'ok') fileArrived(f);
    loads.cost.push(Math.round((clockNow() - t0) * 10) / 10);
    if (f.state !== 'ok' && started && active >= f.from && active <= f.to) renderCard();     // the card offers to try again
    flushWaiters();
    idle(pumpFiles);
  }
  // The next file in the background: one at a time, the nearest to the island being visited first.
  function pumpFiles() {
    if (!started) return;
    var best = null, bd = Infinity;
    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (f.state === 'loading') return;
      if (fileSettled(f)) continue;
      var d = active < f.from ? f.from - active : (active > f.to ? active - f.to : 0);
      if (d < bd) { bd = d; best = f; }
    }
    if (best) loadFile(best);
  }
  // Island n is wanted now: its file does not wait its turn. A file that failed is tried again.
  function wantIsland(n) {
    var f = fileOf[n];
    if (!f || defs[n]) return;
    if (f.state === 'failed') f.state = '';
    loadFile(f);
  }
  // Calls fn once every file of PW.files is in (or has failed: the self-test then names what is missing), and
  // hurries the files still to come. Also returns a promise where the browser has them.
  PW.whenAll = function (fn) {
    var p = typeof Promise === 'function' ? new Promise(function (res) { loads.waiters.push(res); }) : null;
    if (typeof fn === 'function') loads.waiters.push(fn);
    loads.rush = true;
    fileList.forEach(function (f) { if (f.state === 'failed') f.state = ''; });
    pumpFiles();
    flushWaiters();
    return p;
  };
  PW.loaded = function () { var k = 0; for (var n = 1; n <= N; n++) if (defs[n]) k++; return k; };

  // ---- Expert: a seeded Math.random, so a run can be replayed
  //
  // While Expert is the lens, every call the engine makes into a station runs with Math.random replaced by a
  // seeded generator (mulberry32), and gets the real one back afterwards: a station needs no change. Only the
  // visited station's own run (reset, update) draws from the run's stream and moves it on. Everything else, a
  // another island, a readout, a drawing, a data export, gets a stream of its own, so it cannot disturb the run
  // however often the screen asks for it.
  //
  // A build is seeded in every lens, from the island's number alone: islands are built once and never again, so
  // the scene must not depend on the lens or the seed that happened to be on show when it was built.
  //
  // "Fixed step" starts on: without it the step follows the frame clock and a seed alone does not fix the run.
  var rng = { seed: 1, state: 1, fixed: true };

  function seededRandom() {
    var t = (rng.state = (rng.state + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function seededCall(def, name, fn, self, args) {
    var isBuild = name === 'build';
    if (!isBuild && (lens !== 'expert' || Math.random === seededRandom)) return fn.apply(self, args);
    var real = Math.random, keep = rng.state;
    var run = !isBuild && def.n === active && !testing && (name === 'reset' || name === 'update');
    if (isBuild) rng.state = (0x51ED270B + def.n * 0x27D4EB2F) | 0;
    else if (!run) rng.state = (Math.imul(rng.seed ^ 0x9E3779B9, 0x85EBCA6B) + def.n * 0x27D4EB2F) ^ keep;
    Math.random = seededRandom;
    try { return fn.apply(self, args); }
    finally { Math.random = real; if (!run) rng.state = keep; }
  }

  PW.rng = function () { return { seed: rng.seed, state: rng.state >>> 0, on: lens === 'expert', fixed: rng.fixed }; };

  function guard(def, name, fn, self, args) {
    try {
      return seededCall(def, name, fn, self, args);
    } catch (e) {
      def._pwErr = def._pwErr || {};
      if (!def._pwErr[name]) {
        def._pwErr[name] = true;
        console.error('[Science Trail] station ' + def.n + ' failed in ' + name, e);
      }
    }
    return undefined;
  }

  function safe(def, name, args) {
    if (!def || typeof def[name] !== 'function') return undefined;
    return guard(def, name, def[name], def, args);
  }

  function partOf(n) {
    var ps = PW.parts;
    for (var i = 0; i < ps.length; i++) if (n >= ps[i].from && n <= ps[i].to) return ps[i];
    return n < ps[0].from ? ps[0] : ps[ps.length - 1];
  }
  function partEnd(i) { return i === PW.parts.length - 1 ? Math.max(PW.parts[i].to, N) : PW.parts[i].to; }
  function isBoundary(n) { return n < N && partOf(n) !== partOf(n + 1); }

  // ------------------------------------------------------------------- world

  var renderer, scene, camera, canvas;
  var islands = {};           // n -> { n, x, y, z, theta, part, isl, group, props, loaded, card, seen, near }
  var pickables = [];         // the instanced island tops and rocks; a hit's instanceId + 1 is the island number
  var MAX_LOADED = 8;         // stations allowed to hold GPU memory at once
  var NEAR = 2;               // station groups are drawn this many steps either side of the active island
  var PROP_STEPS = 3;         // scenery props are drawn this many steps either side
  var PROP_FAR = 6;           // in the overview, props only on this many islands nearest the camera
  var FULL_MAX = 2;           // in the overview, at most this many stations are drawn in full: the nearest ones,
  var FULL_DIST = 80;         //   only when the camera has come within this many metres of them,
  var FULL_CALLS = 110;       //   and only while their draw calls together stay under this
  var stat = { calls: 0, triangles: 0, cpuMs: 0 };
  var pixelRatio = 1;
  var titles = null, cards = null;    // billboard sets: island name signs and postcards
  var stampMarks = null;              // billboard set: the stars over stamped islands, in the overview
  var fader = null;                   // postcards in the middle of a cross-fade
  var fades = {};                     // n -> { a: postcard opacity now, want: station drawn in full when the fade ends, item }
  var FADE = 0.4, FADE_MAX = 6;       // s; cross-fades at once
  var looping = false;                // the frame loop is running
  var visitClock = 0;         // counts visits, to tell which station was seen last
  var active = 1;
  var overview = false;
  var tActive = 0;
  var tWorld = 0;
  var started = false;
  var reduce = false;
  var testing = false;        // the self-test is driving the stations: the frame loop leaves them alone
  var topY = 0;               // height of the last island
  var OV_MIN = RADIUS + 40, OV_MAX = 460;     // overview camera distance, m; OV_MAX grows with the helix (see buildIslands)
  var ovNominal = 340;        // overview distance that fits the helix on a wide screen, m
  var OV_PITCH = 0.3;         // overview camera pitch, rad
  var scenery = null;
  var sceneryErr = {};
  var skyRig = null;          // built-in sky; follows the camera
  var keepN = 0, keepUntil = 0;   // the station just left stays visible while the camera flies away
  var buildTimer = 0;

  // Orbit rig: yaw is the world angle of the camera around the target, from +X toward +Z.
  var cam = { tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0.35, dist: 15 };
  var goal = { tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0.35, dist: 15 };
  var shift = 0;              // fraction of dist the rig drops so the island clears the phone sheet

  function islandPos(n) {
    var theta = (n - 1) * STEP;
    var y = (n - 1) * RISE;
    for (var i = 0; i < PW.parts.length - 1; i++) if (n > PW.parts[i].to) y += GAP;
    return { theta: theta, R: RADIUS, x: RADIUS * Math.cos(theta), y: y, z: RADIUS * Math.sin(theta) };
  }

  function lcg(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // Returns true when the hook exists and ran without throwing.
  function sceneryCall(name, args) {
    if (!scenery || typeof scenery[name] !== 'function') return false;
    try {
      scenery[name].apply(scenery, args);
      return true;
    } catch (e) {
      if (!sceneryErr[name]) {
        sceneryErr[name] = true;
        console.error('[Science Trail] scenery failed in ' + name, e);
      }
    }
    return false;
  }

  function buildSky() {
    skyRig = new THREE.Group();
    var sky = new THREE.Mesh(
      new THREE.SphereGeometry(1800, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: {
          top: { value: new THREE.Color(0x0b1026) },
          mid: { value: new THREE.Color(0x27306a) },
          hor: { value: new THREE.Color(0x3a2f6b) }
        },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: [
          'varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 hor;',
          'void main(){',
          '  float h = normalize(vP).y;',
          '  vec3 c = mix(hor, mid, smoothstep(-0.05, 0.22, h));',
          '  c = mix(c, top, smoothstep(0.12, 0.75, h));',
          '  c = mix(c, top, 1.0 - smoothstep(-0.7, -0.08, h));',
          '  gl_FragColor = vec4(c, 1.0);',
          '}'
        ].join('\n')
      })
    );
    sky.renderOrder = -2;
    sky.frustumCulled = false;
    skyRig.add(sky);

    var rnd = lcg(7);
    var count = 1800;
    var pos = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      var u = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - u * u), r = 1600;
      pos[i * 3] = r * s * Math.cos(a);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(a);
    }
    var sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var stars = new THREE.Points(sg, new THREE.PointsMaterial({
      color: 0xdfe6ff, size: 1.6, sizeAttenuation: false, fog: false,
      transparent: true, opacity: 0.8, depthWrite: false
    }));
    stars.renderOrder = -1;
    stars.frustumCulled = false;
    skyRig.add(stars);
    scene.add(skyRig);
  }

  // A point on the walkway from island a to the next island b: u = 0 at a's rim, 1 at b's rim.
  // off moves it away from the helix axis. Returns the helix angle there.
  function pathAt(a, b, u, off, out) {
    var ang = a.theta + (EDGE + (1 - 2 * EDGE) * u) * STEP;
    var R = RADIUS + off;
    out.set(R * Math.cos(ang), a.y + (b.y - a.y) * u, R * Math.sin(ang));
    return ang;
  }

  // Many transformed copies of small geometries with one colour each, drawn unlit in a single call.
  function Merge() { this.pos = []; this.col = []; this.idx = []; this.n = 0; }
  Merge.prototype.add = function (geo, matrix, color) {
    var p = geo.attributes.position, ix = geo.index, v = new THREE.Vector3(), i;
    for (i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (matrix) v.applyMatrix4(matrix);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(color.r, color.g, color.b);
    }
    if (ix) for (i = 0; i < ix.count; i++) this.idx.push(this.n + ix.getX(i));
    else for (i = 0; i < p.count; i++) this.idx.push(this.n + i);
    this.n += p.count;
    geo.dispose();
  };
  Merge.prototype.mesh = function () {
    if (!this.n) return null;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }));
  };

  var GLOW = 1.2;             // unlit rims and gates: level colour times this, so they read as light sources

  // Where one part ends: handrails, a ring to walk through and, without a scenery file, the name of the part ahead.
  function buildGate(a, b, merge) {
    var col = PW.levelColor(b.n);
    var glow = new THREE.Color(col).multiplyScalar(GLOW);
    [-1.5, 1.5].forEach(function (off) {
      var pts = [];
      for (var i = 0; i <= 12; i++) {
        var v = new THREE.Vector3();
        pathAt(a, b, i / 12, off, v);
        v.y += 0.8;
        pts.push(v);
      }
      merge.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.06, 6, false), null, glow);
    });
    var mid = new THREE.Vector3();
    var ang = pathAt(a, b, 0.5, 0, mid);
    var m = new THREE.Matrix4().compose(
      new THREE.Vector3(mid.x, mid.y + 1.5, mid.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -ang, 0)),   // ring axis along the walkway
      new THREE.Vector3(1, 1, 1)
    );
    merge.add(new THREE.TorusGeometry(3.2, 0.13, 8, 56), m, glow);
    if (scenery) return;            // the scenery file puts up its own part markers
    var sign = PW.label(trf('Part {0} · {1}', b.part.id, b.part.name), { h: 0.95, color: css(col) });
    sign.material.depthTest = true;
    sign.position.set(mid.x, mid.y + 6.4, mid.z);
    scene.add(sign);
  }

  // Stepping slabs from rim to rim, all in one instanced mesh; a part boundary gets a wider, denser stair.
  // Every gate (rails and ring) goes into one merged mesh.
  function buildPaths() {
    // One slab about every 2 m of the walk from rim to rim.
    var plain = Math.max(3, Math.round(RADIUS * STEP * (1 - 2 * EDGE) / 2.05) - 1);
    var count = 0, n;
    for (n = 1; n < N; n++) count += isBoundary(n) ? plain * 2 : plain;
    if (!count) return;
    var slabs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.9, 0.22, 1.1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }),
      count
    );
    slabs.frustumCulled = false;    // the instances are spread over the whole helix
    var gates = new Merge();
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    var pos = new THREE.Vector3(), scl = new THREE.Vector3();
    var ca = new THREE.Color(), cb = new THREE.Color(), cc = new THREE.Color(), white = new THREE.Color(0xffffff);
    var k = 0;
    for (n = 1; n < N; n++) {
      var a = islands[n], b = islands[n + 1];
      var gate = isBoundary(n);
      var steps = gate ? plain * 2 : plain;
      ca.setHex(a.part.tone.top).lerp(white, 0.16);
      cb.setHex(b.part.tone.top).lerp(white, 0.16);
      for (var s = 0; s < steps; s++) {
        var u = (s + 1) / (steps + 1);
        var ang = pathAt(a, b, u, 0, pos);
        pos.y -= 0.2;
        e.set(0, -ang, 0);
        q.setFromEuler(e);
        scl.set(gate ? 1.45 : 1, 1, gate ? 0.95 : 1);
        m.compose(pos, q, scl);
        slabs.setMatrixAt(k, m);
        slabs.setColorAt(k, cc.copy(ca).lerp(cb, u));
        k++;
      }
      if (gate) buildGate(a, b, gates);
    }
    slabs.instanceMatrix.needsUpdate = true;
    if (slabs.instanceColor) slabs.instanceColor.needsUpdate = true;
    scene.add(slabs);
    helixBits.push(slabs);
    var gm = gates.mesh();
    if (gm) { gm.frustumCulled = false; scene.add(gm); helixBits.push(gm); }
  }

  // Island tops, rims and rocks: three instanced meshes for the whole helix. Each island keeps one small group
  // that holds its station group and whatever the scenery file adds.
  function buildIslands() {
    var topGeo = new THREE.CylinderGeometry(7.5, 7.5, 0.4, 48);
    var rimGeo = new THREE.TorusGeometry(7.5, 0.09, 6, 48);
    var rockGeo = new THREE.ConeGeometry(7.3, 7, 10, 3);
    var rp = rockGeo.attributes.position;
    for (var i = 0; i < rp.count; i++) {
      var x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
      // Offset depends on position only, so duplicated seam vertices stay welded.
      var k = Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 0.45;
      if (y > -3.4 && y < 3.4) rp.setXYZ(i, x * (1 + k * 0.18), y + k, z * (1 + k * 0.18));
    }
    rockGeo.computeVertexNormals();

    var tops = new THREE.InstancedMesh(topGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 }), N);
    var rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: true }), N);
    var rims = new THREE.InstancedMesh(rimGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
    var m = new THREE.Matrix4(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    var flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    var flip = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0));

    for (var n = 1; n <= N; n++) {
      var p = islandPos(n);
      var part = partOf(n);
      var isl = new THREE.Group();
      isl.position.set(p.x, p.y, p.z);
      isl.userData.island = n;

      tops.setMatrixAt(n - 1, m.makeTranslation(p.x, p.y - 0.2, p.z));
      tops.setColorAt(n - 1, c.setHex(part.tone.top));
      rims.setMatrixAt(n - 1, m.compose(pos.set(p.x, p.y - 0.03, p.z), flat, one));
      rims.setColorAt(n - 1, c.setHex(PW.levelColor(n)).multiplyScalar(GLOW));
      rocks.setMatrixAt(n - 1, m.compose(pos.set(p.x, p.y - 3.9, p.z), flip, one));
      rocks.setColorAt(n - 1, c.setHex(part.tone.rock));

      // Local +Z of the station group points away from the helix axis.
      var g = new THREE.Group();
      g.rotation.y = Math.PI / 2 - p.theta;
      g.visible = false;
      isl.add(g);

      scene.add(isl);
      islands[n] = {
        n: n, x: p.x, y: p.y, z: p.z, theta: p.theta, part: part, isl: isl, group: g,
        props: [], propsOn: null,   // what the scenery file added to isl, and whether it is drawn
        near: false,                // overview: one of the islands nearest the camera
        full: false,                // overview: close enough to be drawn in full instead of as a postcard
        calls: 0,                   // draw calls the station took when its postcard was made
        loaded: false,              // the station may hold GPU memory
        card: false,                // its postcard has been taken
        seen: 0,                    // visit counter value when it was last the active island
        sign: null, post: null      // its entries in the two billboard sets
      };
    }
    [tops, rims, rocks].forEach(function (mesh) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;     // the instances are spread over the whole helix
      scene.add(mesh);
    });
    pickables = [tops, rocks];
    helixBits.push(tops, rims, rocks);      // in this order: the stage borrows their shapes
    islandTops = tops; islandRims = rims;
    topY = islands[N].y;
    ovNominal = (topY + 18) / 0.78 + RADIUS;
    OV_MAX = Math.max(460, Math.round(ovNominal * 2));       // room to pull back to about twice the fitting distance
    buildPaths();
  }

  // ---------------------------------------------------------------- graphics

  // Look and cost knobs. window.PW_GFX, set before PW.start(), overrides any of them: a hook for tuning, the page
  // itself never sets it.
  var GFX = {
    tone: 'neutral',          // 'neutral', 'aces' or 'none'
    exposure: 1.0,
    env: 1,                   // strength of the environment light; 0 leaves it out
    hemi: 0.62,               // sky light; the environment supplies the rest of what used to be 0.95
    sun: 0.95,
    shadowK: 1,               // share of the sunlight that a shadow blocks
    shadowMap: 2048,          // px
    shadowSoft: true,         // PCF soft; false: plain PCF
    glowAt: 0.85,             // linear brightness (largest of r, g, b) where glow starts; full from 1
    glowGain: 0.2,
    glowTight: 0.5,           // weight of the narrowest blur level
    samples: 4
  };
  // Sunlight comes over the visitor's left shoulder on every island: its direction is fixed in the frame of the
  // island being visited (x to the right, y up, z toward the default camera) and turns with the helix angle.
  var SUN_LOCAL = [-0.60, 0.72, 0.35];
  var sunAz = 0;                      // helix angle the sunlight is set for now
  var SH_BOX = 10.5;                  // half-width of the shadow box: an island's disc, its props and 10 m of demo
  var SH_DIST = 45;                   // sun to island centre, m
  var gfx = { mode: 'auto', level: 3, glow: false, shadows: false, phone: false };
  var GFX_STORE = 'physics-trail-gfx';
  var PLAIN_STORE = 'science-trail-plain';
  var plain = false;                  // true: the scenery file is left out for this page load
  var rig = null;                     // { hemi, sun, fill }: the world's lights
  var shadow = { at: 0, k: 0, clock: 0, casters: 0 };    // island the shadow box sits on, strength 0..1
  var fx = null;                      // glow: render targets and passes, built when first needed
  var fxBroken = false;
  var islandTops = null, islandRims = null;

  // Tone mapping belongs to lit surfaces. Unlit materials (labels, lines, point clouds, plain-colour markers) are
  // overlays that must keep their exact colour, so their shaders lose the tone-mapping step altogether; this also
  // covers materials a station makes later.
  function setupTone() {
    ['basic', 'points', 'dashed', 'sprite'].forEach(function (k) {
      var s = THREE.ShaderLib[k];
      if (s && s.fragmentShader) s.fragmentShader = s.fragmentShader.replace('#include <tonemapping_fragment>', '');
    });
    if (GFX.tone === 'neutral') {
      // Colours below 0.76 pass unchanged; brighter ones are compressed toward white instead of clipping.
      THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
        'vec3 CustomToneMapping( vec3 color ) { return color; }', [
          'vec3 CustomToneMapping( vec3 color ) {',
          '  color *= toneMappingExposure;',
          '  float x = min( color.r, min( color.g, color.b ) );',
          '  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;',
          '  color -= offset;',
          '  float peak = max( color.r, max( color.g, color.b ) );',
          '  if ( peak < 0.76 ) return color;',
          '  float newPeak = 1.0 - 0.0576 / ( peak + 0.24 - 0.76 );',
          '  color *= newPeak / peak;',
          '  float g = 1.0 - 1.0 / ( 0.15 * ( peak - newPeak ) + 1.0 );',
          '  return mix( color, vec3( newPeak ), g );',
          '}'
        ].join('\n'));
      renderer.toneMapping = THREE.CustomToneMapping;
    } else if (GFX.tone === 'aces') {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
    renderer.toneMappingExposure = GFX.exposure;
  }

  // Hemisphere light, and the sun as two lights: one that shadows block and one that they do not. Sliding the
  // sunlight between the two fades the shadows without touching a shader. The postcard scene gets the same set,
  // so a station's materials keep one program whichever scene draws them.
  function lightRig(sc, mapSize) {
    var hemi = new THREE.HemisphereLight(0xc4ccff, 0x2c2348, GFX.env > 0 ? GFX.hemi : 0.95);
    var sun = new THREE.DirectionalLight(0xffe3bd, 0);
    var fill = new THREE.DirectionalLight(0xffe3bd, GFX.sun);
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    var c = sun.shadow.camera;
    c.left = c.bottom = -SH_BOX; c.right = c.top = SH_BOX;
    c.near = SH_DIST - SH_BOX - 3; c.far = SH_DIST + SH_BOX + 3;
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    sc.add(hemi); sc.add(sun); sc.add(sun.target); sc.add(fill);
    var r = { hemi: hemi, sun: sun, fill: fill };
    aimSun(r, 0, 0, 0, 0);
    return r;
  }

  // Sets the sunlight for helix angle theta and centres the shadow box on the island whose flat top has its
  // centre at (x, y, z).
  function aimSun(r, x, y, z, theta) {
    var c = Math.cos(theta), s = Math.sin(theta);
    var k = SH_DIST / Math.hypot(SUN_LOCAL[0], SUN_LOCAL[1], SUN_LOCAL[2]);
    var dx = (SUN_LOCAL[0] * s + SUN_LOCAL[2] * c) * k, dy = SUN_LOCAL[1] * k, dz = (-SUN_LOCAL[0] * c + SUN_LOCAL[2] * s) * k;
    r.sun.target.position.set(x, y + 4, z);
    r.sun.position.set(x + dx, y + 4 + dy, z + dz);
    r.fill.position.set(dx, dy, dz);
  }

  function sunShare(r, k) {
    r.sun.intensity = GFX.sun * GFX.shadowK * k;
    r.fill.intensity = GFX.sun - r.sun.intensity;
  }

  // A small sky for standard materials to reflect and to be filled by: the dusk gradient, a warm patch where the
  // sun is and a cool one opposite. Rendered once into a prefiltered map. Values are linear light, same scale as
  // the hemisphere light it partly replaces.
  function buildEnvironment() {
    if (!(GFX.env > 0) || !THREE.PMREMGenerator) return null;
    var geo = new THREE.SphereGeometry(20, 48, 24);
    var p = geo.attributes.position, col = new Float32Array(p.count * 3);
    var d = new THREE.Vector3(), c = new THREE.Color(), a = new THREE.Color();
    var key = new THREE.Vector3(SUN_LOCAL[2], SUN_LOCAL[1], -SUN_LOCAL[0]).normalize();     // the sun as island 1 has it
    var back = new THREE.Vector3(-key.x, 0.3, -key.z).normalize();
    // Sized so that sky light plus this map give a flat top the light it had from the sky light alone at 0.95.
    var zenith = new THREE.Color(0.17, 0.19, 0.27), horizon = new THREE.Color(0.26, 0.23, 0.36), nadir = new THREE.Color(0.045, 0.035, 0.085);
    for (var i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      var up = clamp(d.y / 0.75, 0, 1), down = clamp(-d.y / 0.5, 0, 1);
      c.copy(horizon).lerp(zenith, up * up * (3 - 2 * up));
      if (d.y < 0) c.copy(horizon).lerp(nadir, down * (2 - down));
      c.add(a.setRGB(1.0, 0.86, 0.66).multiplyScalar(2.2 * Math.pow(Math.max(d.dot(key), 0), 48)));
      c.add(a.setRGB(0.45, 0.62, 1.0).multiplyScalar(0.8 * Math.pow(Math.max(d.dot(back), 0), 9)));
      col[i * 3] = c.r * GFX.env; col[i * 3 + 1] = c.g * GFX.env; col[i * 3 + 2] = c.b * GFX.env;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false });
    var es = new THREE.Scene();
    es.add(new THREE.Mesh(geo, mat));
    var tex = null, pm = null;
    try {
      pm = new THREE.PMREMGenerator(renderer);
      tex = pm.fromScene(es, 0.02, 0.1, 100).texture;
      tex._pwShared = true;
    } catch (e) {
      tex = null;
      console.error('[Science Trail] the environment light could not be made', e);
    }
    if (pm) pm.dispose();
    geo.dispose();
    mat.dispose();
    return tex;
  }

  // The rim of the island being visited, or pointed at in the overview, burns brighter than the rest.
  var rimK = null, rimBase = null;
  function tickRims(real) {
    if (!islandRims || !islandRims.instanceColor) return;
    var n, changed = false, c;
    if (!rimK) {
      rimK = new Float32Array(N + 1);
      rimBase = [];
      for (n = 1; n <= N; n++) rimBase[n] = new THREE.Color(PW.levelColor(n)).multiplyScalar(GLOW);
      rimK[0] = -1;
    }
    var lit = overview ? hoverN : active, step = reduce ? 1 : real / 0.35, arr = islandRims.instanceColor.array;
    // A quest win: the island's rim flares once, up and back down in about a second.
    var burst = 0, burstN = 0;
    if (flare) {
      flare.t += real / 1.1;
      burstN = flare.n;
      if (flare.t >= 1) flare = null; else burst = Math.sin(Math.PI * flare.t);
    }
    for (n = 1; n <= N; n++) {
      var to = n === lit ? 1 : 0, k = rimK[n];
      if (k === to && n !== burstN) continue;
      k = to > k ? Math.min(to, k + step) : Math.max(to, k - step);
      rimK[n] = k;
      c = rimBase[n];
      // Part of the way to white: a paler, brighter rim, and more of it passes the glow threshold.
      var w = 0.22 * k + (n === burstN ? 0.75 * burst : 0), top = n === burstN ? 1.2 + 1.3 * burst : 1.2;
      arr[(n - 1) * 3] = c.r + (top - c.r) * w;
      arr[(n - 1) * 3 + 1] = c.g + (top - c.g) * w;
      arr[(n - 1) * 3 + 2] = c.b + (top - c.b) * w;
      changed = true;
    }
    if (changed) islandRims.instanceColor.needsUpdate = true;
  }

  // ---- shadows for the island being visited

  var shadowRoles = (typeof WeakMap === 'function') ? new WeakMap() : null;

  // 0: takes no part. 1: receives. 3: casts and receives. Only opaque lit meshes take part. A large flat sheet
  // (a floor, a screen, a backdrop) receives but does not cast: its shadow would be a dark slab across the island.
  function shadowRole(o) {
    if (!o.isMesh || o._pwNoShadow) return 0;
    var m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!m || m.transparent || m.opacity < 1 || m.depthWrite === false || m.wireframe || m.blending !== THREE.NormalBlending) return 0;
    if (!(m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshToonMaterial)) return 0;
    var g = o.geometry, pos = g && g.attributes && g.attributes.position;
    if (!pos || !pos.count) return 0;
    if (!g.boundingBox) {
      var arr = pos.array || (pos.data && pos.data.array);
      if (arr) for (var i = 0, lim = Math.min(arr.length, 3000); i < lim; i++) if (!isFinite(arr[i])) return 1;
      g.computeBoundingBox();
    }
    var b = g.boundingBox, s = o.scale;
    var dims = [(b.max.x - b.min.x) * Math.abs(s.x), (b.max.y - b.min.y) * Math.abs(s.y), (b.max.z - b.min.z) * Math.abs(s.z)];
    dims.sort(function (p, q) { return p - q; });
    if (dims[2] >= 3.5 && dims[1] >= 1.8 && dims[0] <= 0.035 * dims[2] + 0.03) return 1;
    return 3;
  }

  // Sets or clears the shadow flags on every mesh under root. Returns how many cast.
  function flagTree(root, on) {
    var casters = 0;
    root.traverse(function (o) {
      if (!o.isMesh) return;
      var role = 0;
      if (on) {
        role = shadowRoles ? shadowRoles.get(o) : undefined;
        if (role === undefined) { role = shadowRole(o); if (shadowRoles) shadowRoles.set(o, role); }
      }
      o.castShadow = role === 3;
      o.receiveShadow = role >= 1;
      if (role === 3) casters++;
    });
    return casters;
  }

  // Everything standing on island n: the station and the props.
  function flagShadows(n, on) {
    var s = islands[n];
    if (!s) return;
    var casters = flagTree(s.isl, on);
    if (on && n === shadow.at) shadow.casters = casters;
  }

  function moveShadow(n) {
    if (shadow.at) flagShadows(shadow.at, false);
    shadow.at = n;
    shadow.clock = 0;
    shadow.casters = 0;
    if (islandTops) islandTops.receiveShadow = !!n;
    if (n) flagShadows(n, true);
  }

  // Fades the shadows out, moves the box to the island now being visited, fades them in. In the overview and
  // with shadows switched off the shadow map is not drawn at all.
  function tickShadows(real) {
    var want = (gfx.shadows && !overview) ? active : 0;
    if (shadow.at !== want) {
      shadow.k = reduce ? 0 : shadow.k - real / 0.16;
      if (shadow.k <= 0) { shadow.k = 0; moveShadow(want); }
    } else if (want) {
      if (shadow.k < 1) shadow.k = reduce ? 1 : Math.min(1, shadow.k + real / 0.4);
      // A station may add meshes as it runs: look again twice a second.
      shadow.clock += real;
      if (shadow.clock >= 0.5) { shadow.clock = 0; flagShadows(want, true); }
    }
    // The sun turns to stand over the left shoulder of whoever looks at the island being visited; in the overview
    // it follows the camera round the helix.
    var az = nearestAngle(overview ? cam.yaw : spot(active).theta, sunAz);
    sunAz = reduce ? az : sunAz + (az - sunAz) * (1 - Math.exp(-2.5 * real));
    var s = shadow.at ? spot(shadow.at) : null;
    if (s) aimSun(rig, s.x, s.y, s.z, sunAz); else aimSun(rig, 0, 0, 0, sunAz);
    sunShare(rig, shadow.k);
    renderer.shadowMap.autoUpdate = shadow.at > 0 && shadow.k > 0;
  }

  // ---- glow

  var FX_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

  function fxMat(frag, uniforms) {
    return new THREE.ShaderMaterial({
      uniforms: uniforms, vertexShader: FX_VERT, fragmentShader: frag,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending
    });
  }

  function fxTarget(type) {
    var t = new THREE.WebGLRenderTarget(4, 4, {
      format: THREE.RGBAFormat, type: type, depthBuffer: false, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
    });
    t.texture.generateMipmaps = false;
    return t;
  }

  // The scene is drawn antialiased into a target of its own; the bright parts are cut out at half size, blurred
  // down a chain of ever smaller targets and added back on the way to the screen. The target's alpha channel is
  // a mask: labels, signs and postcards write 0 there, so text never gets a halo.
  function buildFx() {
    if (fx || fxBroken) return !!fx;
    try {
      if (!renderer.capabilities.isWebGL2 || !THREE.WebGLMultisampleRenderTarget) throw new Error('needs WebGL 2');
      var half = renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float');
      var type = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
      var rt = new THREE.WebGLMultisampleRenderTarget(4, 4, {
        format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: true,     // with stencil the depth buffer is 24 bit
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
      });
      rt.samples = GFX.samples;
      rt.texture.encoding = THREE.sRGBEncoding;     // the same output encoding as the screen: no second set of programs
      rt.texture.generateMipmaps = false;
      var f = { rt: rt, down: [], up: [], w: 0, h: 0 };
      for (var i = 0; i < 5; i++) f.down.push(fxTarget(type));      // 1/2, 1/4, 1/8, 1/16, 1/32
      for (i = 0; i < 3; i++) f.up.push(fxTarget(type));            // 1/4, 1/8, 1/16
      // The scene target holds display values. Squaring is a cheap stand-in for decoding them to linear light.
      f.bright = fxMat([
        'uniform sampler2D map; uniform vec2 texel; uniform float lo; varying vec2 vUv;',
        'vec3 pick(vec2 o){',
        '  vec4 t = texture2D(map, vUv + o * texel);',
        '  vec3 c = t.rgb * t.rgb;',
        '  return c * smoothstep(lo, 1.0, max(c.r, max(c.g, c.b))) * t.a;',
        '}',
        'void main(){',
        '  gl_FragColor = vec4((pick(vec2(-1.0, -1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, 1.0))) * 0.25, 1.0);',
        '}'
      ].join('\n'), { map: { value: rt.texture }, texel: { value: new THREE.Vector2() }, lo: { value: GFX.glowAt } });
      f.shrink = fxMat([
        'uniform sampler2D map; uniform vec2 texel; varying vec2 vUv;',
        'void main(){',
        '  vec3 c = texture2D(map, vUv).rgb * 4.0;',
        '  c += texture2D(map, vUv + texel).rgb + texture2D(map, vUv - texel).rgb;',
        '  c += texture2D(map, vUv + vec2(texel.x, -texel.y)).rgb + texture2D(map, vUv - vec2(texel.x, -texel.y)).rgb;',
        '  gl_FragColor = vec4(c * 0.125, 1.0);',
        '}'
      ].join('\n'), { map: { value: null }, texel: { value: new THREE.Vector2() } });
      f.grow = fxMat([
        'uniform sampler2D map; uniform sampler2D base; uniform vec2 texel; uniform float wMap; uniform float wBase; varying vec2 vUv;',
        'void main(){',
        '  vec3 c = texture2D(map, vUv + vec2(-2.0 * texel.x, 0.0)).rgb + texture2D(map, vUv + vec2(2.0 * texel.x, 0.0)).rgb;',
        '  c += texture2D(map, vUv + vec2(0.0, -2.0 * texel.y)).rgb + texture2D(map, vUv + vec2(0.0, 2.0 * texel.y)).rgb;',
        '  c += 2.0 * (texture2D(map, vUv + texel).rgb + texture2D(map, vUv - texel).rgb);',
        '  c += 2.0 * (texture2D(map, vUv + vec2(texel.x, -texel.y)).rgb + texture2D(map, vUv - vec2(texel.x, -texel.y)).rgb);',
        '  gl_FragColor = vec4(c * (wMap / 12.0) + texture2D(base, vUv).rgb * wBase, 1.0);',
        '}'
      ].join('\n'), { map: { value: null }, base: { value: null }, texel: { value: new THREE.Vector2() }, wMap: { value: 1 }, wBase: { value: 1 } });
      // Screen blend in linear light, so glow never clips harder than what it lies over; a little noise hides banding.
      f.join = fxMat([
        'uniform sampler2D map; uniform sampler2D tight; uniform sampler2D wide; uniform float gain; uniform float wTight; varying vec2 vUv;',
        'void main(){',
        '  vec3 b = texture2D(map, vUv).rgb;',
        '  vec3 g = texture2D(tight, vUv).rgb * wTight + texture2D(wide, vUv).rgb;',
        '  g = 1.0 - exp(-g * gain);',
        '  vec3 c = sqrt(1.0 - (1.0 - b * b) * (1.0 - g));',
        '  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;',
        '  gl_FragColor = vec4(c, 1.0);',
        '}'
      ].join('\n'), { map: { value: rt.texture }, tight: { value: f.down[0].texture }, wide: { value: f.up[0].texture }, gain: { value: GFX.glowGain }, wTight: { value: GFX.glowTight } });
      f.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), f.join);
      f.quad.frustumCulled = false;
      f.scene = new THREE.Scene();
      f.scene.add(f.quad);
      f.cam = new THREE.Camera();
      fx = f;
      sizeFx();
    } catch (e) {
      fxBroken = true;
      fx = null;
      console.warn('[Science Trail] glow is off: ' + errText(e));
    }
    return !!fx;
  }

  function sizeFx() {
    if (!fx) return;
    var size = renderer.getDrawingBufferSize(new THREE.Vector2());
    var w = Math.max(2, Math.round(size.x)), h = Math.max(2, Math.round(size.y));
    if (w === fx.w && h === fx.h) return;
    fx.w = w; fx.h = h;
    // three.js resolves depth and stencil along with colour at the end of every frame, and only colour is ever
    // read. So the buffers are made with depth and stencil, and then the flags are cleared: the multisampled
    // buffers keep both, the resolve copies colour alone.
    fx.rt.depthBuffer = fx.rt.stencilBuffer = true;
    fx.rt.setSize(w, h);
    renderer.setRenderTarget(fx.rt);        // makes the buffers
    renderer.setRenderTarget(null);
    fx.rt.depthBuffer = fx.rt.stencilBuffer = false;
    for (var i = 0; i < fx.down.length; i++) {
      w = Math.max(2, Math.round(w / 2)); h = Math.max(2, Math.round(h / 2));
      fx.down[i].setSize(w, h);
      if (i >= 1 && i <= 3) fx.up[i - 1].setSize(w, h);
    }
  }

  function freeFx() {
    if (!fx) return;
    fx.rt.dispose();
    fx.down.concat(fx.up).forEach(function (t) { t.dispose(); });
    [fx.bright, fx.shrink, fx.grow, fx.join].forEach(function (m) { m.dispose(); });
    fx.quad.geometry.dispose();
    fx = null;
  }

  function fxPass(mat, target) {
    fx.quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(fx.scene, fx.cam);
  }

  // One whole frame: the world, then the glow passes when glow is on.
  function renderFrame() {
    var glow = gfx.glow && fx;
    renderer.setRenderTarget(glow ? fx.rt : null);
    renderer.render(scene, camera);
    stat.calls = renderer.info.render.calls;
    stat.triangles = renderer.info.render.triangles;
    if (!glow) return;
    var d = fx.down, u = fx.up, i;
    fx.bright.uniforms.texel.value.set(1 / fx.w, 1 / fx.h);
    fxPass(fx.bright, d[0]);
    for (i = 1; i < d.length; i++) {
      fx.shrink.uniforms.map.value = d[i - 1].texture;
      fx.shrink.uniforms.texel.value.set(1 / d[i - 1].width, 1 / d[i - 1].height);
      fxPass(fx.shrink, d[i]);
    }
    // Wider levels weigh a little less: a tight glow around the source, a faint wide one.
    var wts = [1, 0.85, 0.7, 0.55];       // 1/4, 1/8, 1/16, 1/32
    for (i = 2; i >= 0; i--) {
      var src = i === 2 ? d[4] : u[i + 1];
      fx.grow.uniforms.map.value = src.texture;
      fx.grow.uniforms.base.value = d[i + 1].texture;
      fx.grow.uniforms.texel.value.set(0.5 / src.width, 0.5 / src.height);
      fx.grow.uniforms.wMap.value = i === 2 ? wts[3] : 1;
      fx.grow.uniforms.wBase.value = wts[i];
      fxPass(fx.grow, u[i]);
    }
    fxPass(fx.join, null);
  }

  // ---- quality: Auto, High or Low

  function phoneLike() {
    var coarse = false;
    try { coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) { coarse = false; }
    return window.innerWidth <= 640 || coarse;
  }

  // Level 3: glow and shadows. 2: shadows. 1: neither.
  function setLevel(level) {
    gfx.level = clamp(level, 1, 3);
    gfx.shadows = gfx.level >= 2;
    var glow = gfx.level >= 3 && buildFx();
    if (!glow && fx) freeFx();
    gfx.glow = !!glow;
    if (adapt) adapt.slow = adapt.fast = 0;
    syncGfxUi();
  }

  function setQuality(mode, keep) {
    mode = (mode === 'high' || mode === 'low') ? mode : 'auto';
    gfx.mode = mode;
    gfx.phone = phoneLike();
    setLevel(mode === 'low' ? 1 : (mode === 'high' ? 3 : (gfx.phone ? 2 : 3)));
    if (keep) { try { window.localStorage.setItem(GFX_STORE, mode); } catch (e) { /* storage is off: the choice lasts until reload */ } }
  }

  function syncGfxUi() {
    if (!ui.gfx) return;
    ui.gfx.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-gfx') === gfx.mode ? 'true' : 'false'); });
    if (ui.gfxNote) {
      ui.gfxNote.textContent = gfx.mode !== 'auto' ? '' :
        (gfx.glow ? 'glow and shadows on' : (gfx.shadows ? 'shadows on, glow off' : 'glow and shadows off'));
    }
  }

  PW.setQuality = function (mode) { if (renderer) setQuality(mode, true); };

  // ------------------------------------------------- billboards and postcards

  // Many camera-facing pictures cut from one texture, drawn in a single call. Items are sorted far to near each
  // frame, so pictures that overlap blend in the right order.
  // uGrow = (distance where growth starts, largest scale, metres to rise per unit of extra scale): from far away a
  // picture is drawn larger, up to the largest scale, and lifted so that its foot stays on its island.
  var BB_VERT = [
    'attribute vec4 aCentre; attribute vec4 aRect;',
    'uniform vec2 uSize; uniform vec3 uGrow;',
    'varying vec2 vUv; varying float vDepth; varying float vAlpha;',
    'void main(){',
    '  vec4 mv = viewMatrix * vec4(aCentre.xyz, 1.0);',
    '  float s = clamp(-mv.z / uGrow.x, 1.0, uGrow.y);',
    '  mv = viewMatrix * vec4(aCentre.xyz + vec3(0.0, (s - 1.0) * uGrow.z, 0.0), 1.0);',
    '  mv.xy += position.xy * uSize * s;',
    '  vUv = aRect.xy + uv * aRect.zw;',
    '  vDepth = -mv.z;',
    '  vAlpha = aCentre.w;',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');
  var BB_FRAG = [
    'uniform sampler2D map; uniform vec3 uFogColor; uniform float uFogDensity; uniform float uPremult;',
    'varying vec2 vUv; varying float vDepth; varying float vAlpha;',
    'void main(){',
    '  vec4 t = texture2D(map, vUv);',
    '  if (t.a < 0.004) discard;',
    '  float f = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);',
    '  gl_FragColor = vec4(mix(t.rgb, uFogColor * mix(1.0, t.a, uPremult), f), t.a) * vec4(mix(vec3(1.0), vec3(vAlpha), uPremult), vAlpha);',
    '}'
  ].join('\n');
  var GROW_AT = 110, GROW_MAX = 2.3;      // postcards and signs: full size up to 110 m away, 2.3 times that from 253 m

  function growAt(dist) { return clamp(dist / GROW_AT, 1, GROW_MAX); }

  // w, h: size of every picture in metres. opts: { premult: texture holds premultiplied alpha, fog, order,
  // lift: metres to rise per unit of extra scale (see BB_VERT), depthTest }.
  function Billboards(texture, max, w, h, opts) {
    opts = opts || {};
    var geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.centre = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.rect = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.centre.setUsage(THREE.DynamicDrawUsage);
    this.rect.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCentre', this.centre);
    geo.setAttribute('aRect', this.rect);
    geo.instanceCount = 0;
    this.fog = !!opts.fog;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: texture },
        uSize: { value: new THREE.Vector2(w, h) },
        uGrow: { value: new THREE.Vector3(GROW_AT, GROW_MAX, opts.lift || 0) },
        uFogColor: { value: new THREE.Color(0x000000) },
        uFogDensity: { value: 0 },
        uPremult: { value: opts.premult ? 1 : 0 }
      },
      vertexShader: BB_VERT, fragmentShader: BB_FRAG,
      transparent: true, depthWrite: false, depthTest: opts.depthTest !== false, premultipliedAlpha: !!opts.premult
    });
    maskBlend(this.mat, !!opts.premult);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = opts.order || 0;
    this.items = [];
    this.order = [];
  }
  // One picture centred at (x, y, z), showing the texture rectangle (u, v, du, dv). Switch it with item.on.
  Billboards.prototype.add = function (x, y, z, u, v, du, dv) {
    var it = { x: x, y: y, z: z, u: u, v: v, du: du, dv: dv, on: false, d: 0, a: 1 };
    this.items.push(it);
    return it;
  };
  Billboards.prototype.update = function (cam) {
    var o = this.order, its = this.items, i, it, dx, dy, dz;
    o.length = 0;
    for (i = 0; i < its.length; i++) {
      it = its[i];
      if (!it.on) continue;
      dx = it.x - cam.position.x; dy = it.y - cam.position.y; dz = it.z - cam.position.z;
      it.d = dx * dx + dy * dy + dz * dz;
      o.push(it);
    }
    this.mesh.visible = o.length > 0;
    this.mesh.geometry.instanceCount = o.length;
    if (!o.length) return;
    o.sort(function (a, b) { return b.d - a.d; });
    var c = this.centre.array, r = this.rect.array;
    for (i = 0; i < o.length; i++) {
      it = o[i];
      c[i * 4] = it.x; c[i * 4 + 1] = it.y; c[i * 4 + 2] = it.z; c[i * 4 + 3] = it.a;
      r[i * 4] = it.u; r[i * 4 + 1] = it.v; r[i * 4 + 2] = it.du; r[i * 4 + 3] = it.dv;
    }
    this.centre.needsUpdate = true;
    this.rect.needsUpdate = true;
    if (this.fog && scene.fog) {
      this.mat.uniforms.uFogColor.value.copy(scene.fog.color);
      this.mat.uniforms.uFogDensity.value = scene.fog.density || 0;
    }
  };

  // Island name signs: every title drawn into one canvas, shown by one billboard set.
  var TITLE_PX = 48;
  var TITLE_WIDEST = 705;     // px at TITLE_PX: the widest English name with its number, when not every name is in yet

  function buildTitles() {
    var font = '600 ' + TITLE_PX + 'px "Space Grotesk", "Inter", system-ui, sans-serif';
    var cv = document.createElement('canvas');
    var ctx = cv.getContext('2d');
    var names = [], n, widest = 0;
    ctx.font = font;
    for (n = 1; n <= N; n++) {
      names[n] = n + '  ' + (defs[n] ? defs[n].title : '···');
      widest = Math.max(widest, ctx.measureText(names[n]).width);
    }
    var namesEn = names.slice();
    var ch = Math.ceil(TITLE_PX * LABEL_BOX);
    var TICK = TITLE_PX * 1.5;          // room for the visited tick or the stamp, left of the name
    // Names still on their way (stations on demand): the sign keeps the width the full trail needs; a longer name shrinks.
    if (PW.loaded() < N) widest = Math.max(widest, TITLE_WIDEST);
    var cw = clamp(Math.ceil((widest * 1.1 + 28 + TICK) / 64) * 64, 256, 1024);   // 10% spare: the web font may load later
    var cols = Math.max(1, Math.ceil(N * ch / 4096)), rows = Math.ceil(N / cols);
    cv.width = cols * cw;
    cv.height = rows * ch;
    var tex = new THREE.CanvasTexture(cv);
    if (renderer.capabilities.isWebGL2) tex.minFilter = THREE.LinearMipmapLinearFilter;
    else { tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; }
    var h = 1.0 * LABEL_BOX;            // text 1 m tall, like PW.label with h = 1
    titles = new Billboards(tex, N, h * cw / ch, h, { order: 10, lift: 2 * CARD_M.h / 2 + h / 2 });   // stays above its postcard
    for (n = 1; n <= N; n++) {
      var s = islands[n], col = (n - 1) % cols, row = Math.floor((n - 1) / cols);
      s.sign = titles.add(s.x, s.y + 9.5, s.z, col / cols, 1 - (row + 1) / rows, 1 / cols, 1 / rows);
    }
    titles.draw = function () {
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(5, 8, 20, 0.9)';
      ctx.shadowBlur = 6;
      for (var k = 1; k <= N; k++) {
        names[k] = defs[k] ? k + '  ' + tr(defs[k].title) : namesEn[k];      // in the language on show; too long a name shrinks
        var cx = ((k - 1) % cols + 0.5) * cw, cy = (Math.floor((k - 1) / cols) + 0.5) * ch + 2;
        ctx.font = font;
        var tw = ctx.measureText(names[k]).width, room = cw - 24 - TICK, shrink = 1;
        if (tw > room) {
          shrink = room / tw;
          ctx.font = '600 ' + (TITLE_PX * shrink).toFixed(1) + 'px "Space Grotesk", "Inter", system-ui, sans-serif';
          tw = room;
        }
        ctx.fillStyle = css(PW.levelColor(k));
        // A visited island carries a tick before its name; the name moves right by half the tick's room.
        var mark = !!seen[k] || !!stamps[k], tx = cx + (mark ? TICK / 2 : 0);
        ctx.fillText(names[k], tx, cy);
        var u = TITLE_PX * 0.3 * Math.max(shrink, 0.7), mx = tx - tw / 2 - TICK * 0.55, my = cy - 2;
        if (stamps[k]) {
          // A stamped island: a five-pointed star.
          ctx.fillStyle = STAMP_CSS;
          ctx.beginPath();
          for (var sp = 0; sp < 10; sp++) {
            var sr = (sp % 2 ? 0.95 : 2.3) * u, sa = -Math.PI / 2 + sp * Math.PI / 5;      // as tall as the line allows
            if (sp) ctx.lineTo(mx + sr * Math.cos(sa), my + sr * Math.sin(sa)); else ctx.moveTo(mx + sr * Math.cos(sa), my + sr * Math.sin(sa));
          }
          ctx.closePath();
          ctx.fill();
        } else if (mark) {
          ctx.strokeStyle = css(PW.C.mint);
          ctx.lineWidth = TITLE_PX * 0.17;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          var ut = u * 1.6;
          ctx.moveTo(mx - ut, my);
          ctx.lineTo(mx - ut * 0.3, my + ut * 0.7);
          ctx.lineTo(mx + ut, my - ut * 0.8);
          ctx.stroke();
        }
      }
      tex.needsUpdate = true;
    };
    titles.draw();
    scene.add(titles.mesh);

    // Overview: a stamped island also carries a star over its sign, large enough to count from far away (the star
    // on the sign itself is only as tall as the name).
    var sc = document.createElement('canvas');
    sc.width = sc.height = 64;
    var sx = sc.getContext('2d');
    sx.fillStyle = STAMP_CSS;
    sx.shadowColor = 'rgba(5, 8, 20, 0.9)';
    sx.shadowBlur = 4;
    sx.beginPath();
    for (var sq = 0; sq < 10; sq++) {
      var qr = sq % 2 ? 11 : 27, qa = -Math.PI / 2 + sq * Math.PI / 5;
      if (sq) sx.lineTo(32 + qr * Math.cos(qa), 33 + qr * Math.sin(qa)); else sx.moveTo(32 + qr * Math.cos(qa), 33 + qr * Math.sin(qa));
    }
    sx.closePath();
    sx.fill();
    var STAR_M = 3.6, starUp = h / 2 + STAR_M / 2 - 0.5;
    stampMarks = new Billboards(new THREE.CanvasTexture(sc), N, STAR_M, STAR_M, { order: 11, lift: 2 * CARD_M.h / 2 + h / 2 + starUp });
    for (n = 1; n <= N; n++) islands[n].star = stampMarks.add(islands[n].x, islands[n].y + 9.5 + starUp, islands[n].z, 0, 0, 1, 1);
    scene.add(stampMarks.mesh);
  }

  // Postcards. A station that is not drawn is stood in for by a picture of it, taken once from the default
  // viewpoint. Every postcard lives in one atlas texture and one billboard set draws them all.
  var CARD_W = 384, CARD_H = 240;     // picture size, px
  var CARD_PAD = 8;                   // clear margin around each picture in the atlas, so mip levels do not bleed
  var CARD_M = { w: 12, h: 7.5, y: 3.7, eye: [0, 5, 14] };   // the slice of the station a postcard shows, in metres
  var captureErr = false;

  function buildCards() {
    var cols = Math.min(8, N), rows = Math.ceil(N / cols);
    var pw = CARD_W + 2 * CARD_PAD, ph = CARD_H + 2 * CARD_PAD;
    var gl2 = renderer.capabilities.isWebGL2;
    var atlas = new THREE.WebGLRenderTarget(cols * pw, rows * ph, {
      format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      magFilter: THREE.LinearFilter,
      minFilter: gl2 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      generateMipmaps: gl2
    });
    // The picture is taken antialiased into a small target, then copied into its place in the atlas.
    var shot = gl2 && THREE.WebGLMultisampleRenderTarget
      ? new THREE.WebGLMultisampleRenderTarget(CARD_W, CARD_H, { format: THREE.RGBAFormat })
      : new THREE.WebGLRenderTarget(CARD_W, CARD_H, { format: THREE.RGBAFormat });
    shot.texture.encoding = THREE.sRGBEncoding;     // same output encoding as the screen: no second set of shaders

    // Same light set-up and fog type as the world, so station materials keep the programs they already have.
    var sc = new THREE.Scene();
    sc.fog = new THREE.FogExp2(0x000000, 0);
    sc.environment = scene.environment;
    var lights = lightRig(sc, 1024);
    var dist = Math.hypot(CARD_M.eye[2], CARD_M.eye[1] - CARD_M.y);
    var fov = 2 * Math.atan(CARD_M.h / 2 / dist) / DEG;
    var cam = new THREE.PerspectiveCamera(fov, CARD_W / CARD_H, 0.5, 80);

    var quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { map: { value: shot.texture } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv); }',
      depthTest: false, depthWrite: false, blending: THREE.NoBlending
    }));
    quad.frustumCulled = false;
    var qs = new THREE.Scene();
    qs.add(quad);

    cards = new Billboards(atlas.texture, N, CARD_M.w, CARD_M.h, { premult: true, fog: true, order: 4, lift: CARD_M.h / 2 });
    // A few more of the same pictures, drawn over everything: the cross-fade between a postcard and its station.
    fader = new Billboards(atlas.texture, FADE_MAX, CARD_M.w, CARD_M.h, { premult: true, fog: true, order: 5, lift: CARD_M.h / 2, depthTest: false });
    for (var k = 0; k < FADE_MAX; k++) fader.add(0, 0, 0, 0, 0, 0, 0).n = 0;
    scene.add(fader.mesh);
    cards.atlas = atlas; cards.shot = shot; cards.scene = sc; cards.cam = cam; cards.rig = lights;
    cards.quadScene = qs; cards.quadCam = new THREE.Camera();
    cards.cols = cols; cards.pw = pw; cards.ph = ph; cards.dist = dist; cards.fov = fov;
    cards.clear = new THREE.Color();
    var W = cols * pw, H = rows * ph;
    for (var n = 1; n <= N; n++) {
      var s = islands[n], col = (n - 1) % cols, row = Math.floor((n - 1) / cols);
      s.post = cards.add(s.x, s.y + CARD_M.y, s.z,
        (col * pw + CARD_PAD) / W, (row * ph + CARD_PAD) / H, CARD_W / W, CARD_H / H);
    }
    scene.add(cards.mesh);
  }

  // Takes station n's postcard: moves its group into the capture scene, renders it alone, moves it back.
  // Returns the draw calls the station took, or -1 if the picture could not be taken.
  function capture(n) {
    var s = islands[n];
    if (!cards || !s || !built[n]) return -1;
    var g = s.group, home = g.parent, vis = g.visible;
    var oldTarget = renderer.getRenderTarget(), oldAuto = renderer.autoClear, oldAlpha = renderer.getClearAlpha();
    renderer.getClearColor(cards.clear);
    var calls = -1, pts = [], sizes = [], masks = [], i;
    var oldShadows = renderer.shadowMap.autoUpdate, lit = gfx.shadows, flagged = n === shadow.at;
    try {
      cards.scene.add(g);
      g.visible = true;
      // The postcard shows the station's own shadows, at full strength, when shadows are on.
      aimSun(cards.rig, 0, 0, 0, s.theta);
      sunShare(cards.rig, lit ? 1 : 0);
      renderer.shadowMap.autoUpdate = lit;
      if (lit !== flagged) flagTree(g, lit);
      var ry = g.rotation.y, e = CARD_M.eye;
      cards.cam.position.set(e[2] * Math.sin(ry) + e[0] * Math.cos(ry), e[1], e[2] * Math.cos(ry) - e[0] * Math.sin(ry));
      cards.cam.lookAt(0, CARD_M.y, 0);

      // three.js sizes points for the canvas, not for the target: shrink them for this small picture.
      var size = renderer.getSize(new THREE.Vector2());
      var screenTan = Math.tan((camera ? camera.fov : 50) * DEG / 2), cardTan = Math.tan(cards.fov * DEG / 2);
      var kAtt = CARD_H * screenTan / (Math.max(size.y, 1) * pixelRatio * cardTan);
      var kFlat = (CARD_H / CARD_M.h) * (2 * 15 * screenTan) / (Math.max(size.y, 1) * pixelRatio);
      g.traverse(function (o) {
        var m = o.isPoints ? o.material : null;
        if (m && m.isPointsMaterial && pts.indexOf(m) < 0) {
          pts.push(m); sizes.push(m.size);
          m.size *= m.sizeAttenuation ? kAtt : kFlat;
        }
        // The postcard keeps a true alpha channel: labels blend the plain way here.
        if (o.material && o.material._pwMask && masks.indexOf(o.material) < 0) { masks.push(o.material); o.material.blending = THREE.NormalBlending; }
      });

      renderer.setRenderTarget(cards.shot);
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;
      renderer.render(cards.scene, cards.cam);
      calls = renderer.info.render.calls;

      var col = (n - 1) % cards.cols, row = Math.floor((n - 1) / cards.cols);
      cards.atlas.viewport.set(col * cards.pw + CARD_PAD, row * cards.ph + CARD_PAD, CARD_W, CARD_H);
      cards.atlas.scissor.copy(cards.atlas.viewport);
      cards.atlas.scissorTest = true;
      renderer.setRenderTarget(cards.atlas);
      renderer.autoClear = false;
      renderer.render(cards.quadScene, cards.quadCam);
      s.card = true;
      s.loaded = true;
      s.calls = calls;
    } catch (err) {
      calls = -1;
      if (!captureErr) { captureErr = true; console.error('[Science Trail] postcard of station ' + n + ' failed', err); }
    }
    for (i = 0; i < pts.length; i++) pts[i].size = sizes[i];
    for (i = 0; i < masks.length; i++) masks[i].blending = THREE.CustomBlending;
    if (lit !== flagged) flagTree(g, flagged);
    renderer.shadowMap.autoUpdate = oldShadows;
    if (home) home.add(g);
    g.visible = vis;
    renderer.setRenderTarget(oldTarget);
    renderer.setClearColor(cards.clear, oldAlpha);
    renderer.autoClear = oldAuto;
    return calls;
  }

  function freeTexture(t) {
    if (t && t.isTexture && !t._pwShared && !(t.userData && t.userData.shared)) t.dispose();
  }

  function freeMaterial(m) {
    if (!m || typeof m.dispose !== 'function' || (m.userData && m.userData.shared)) return;
    var k, v, u;
    for (k in m) {
      v = m[k];
      if (v && v.isTexture) freeTexture(v);
    }
    if (m.uniforms) {
      for (k in m.uniforms) {
        u = m.uniforms[k] && m.uniforms[k].value;
        if (Array.isArray(u)) u.forEach(freeTexture); else freeTexture(u);
      }
    }
    m.dispose();
  }

  // Frees the GPU side of station n: buffers, textures and programs. The objects stay as they are, and three.js
  // uploads everything again the next time the group is drawn. Resources marked userData.shared are left alone.
  function unload(n) {
    var s = islands[n];
    if (!s || !renderer) return;
    s.group.traverse(function (o) {
      var g = o.geometry, m = o.material;
      if (g && typeof g.dispose === 'function' && !(g.userData && g.userData.shared)) g.dispose();
      if (Array.isArray(m)) m.forEach(freeMaterial); else freeMaterial(m);
      if (o.isInstancedMesh && typeof o.dispose === 'function') o.dispose();    // frees the instance buffers
    });
    s.loaded = false;
  }

  // Keeps at most MAX_LOADED stations on the GPU: the ones being drawn, then the nearest to the active island,
  // then the most recently visited.
  function trimLoaded() {
    var ls = [], n, i;
    for (n = 1; n <= N; n++) if (islands[n] && islands[n].loaded) ls.push(islands[n]);
    if (ls.length <= MAX_LOADED) return;
    ls.sort(function (a, b) {
      if (a.group.visible !== b.group.visible) return a.group.visible ? -1 : 1;
      var da = Math.abs(a.n - active), db = Math.abs(b.n - active);
      return da !== db ? da - db : b.seen - a.seen;
    });
    for (i = MAX_LOADED; i < ls.length; i++) {
      var s = ls[i];
      if (s.group.visible) continue;
      if (!s.card) capture(s.n);        // never unload a station that has no postcard to stand in for it
      if (s.card) unload(s.n);
    }
  }

  // Runs a station's build() once. The station group stays empty if it throws.
  function buildStation(n) {
    var def = defs[n], isl = islands[n];
    if (!def || !isl) return false;
    if (tried[n]) return !!built[n];
    tried[n] = true;
    try {
      if (typeof def.build === 'function') seededCall(def, 'build', def.build, def, [isl.group]);
      built[n] = true;
    } catch (e) {
      built[n] = false;
      buildErr[n] = String(e && e.message ? e.message : e);
      console.error('[Science Trail] station ' + n + ' failed in build', e);
    }
    return !!built[n];
  }

  // Background builds: one station every 120 ms, nearest to the active one first.
  // Each goes build -> reset -> postcard; applyVisibility then shows it if it is near, or unloads and hides it.
  function buildNext() {
    buildTimer = 0;
    var best = 0, bd = Infinity;
    Object.keys(defs).forEach(function (key) {
      var n = Number(key);
      if (tried[n] || !islands[n]) return;
      var d = Math.abs(n - active);
      if (d < bd) { bd = d; best = n; }
    });
    if (!best) return;
    if (buildStation(best)) {
      if (best !== active && !testing) safe(defs[best], 'reset', [params[best]]);
      capture(best);
    }
    applyVisibility();
    buildTimer = setTimeout(buildNext, 120);
  }

  function clockNow() { return (window.performance && performance.now) ? performance.now() : 0; }

  function showProps(s, on) {
    on = !!on;
    if (s.propsOn === on) return;
    s.propsOn = on;
    for (var i = 0; i < s.props.length; i++) s.props[i].visible = on;
  }

  // Levels of detail. Visiting: the active station and NEAR neighbours each side are drawn in full, every other
  // built station shows its postcard. Overview: postcards, except for a station or two the camera has come close
  // to. Props are drawn near the active island, or in the overview on the few islands nearest the camera.
  function applyVisibility() {
    var now = clockNow();
    if (voyage.on && !overview) {
      // Voyage: the stage shows the island being visited and, while it dissolves, the one just left. Nothing else.
      var leaving = voyage.tr ? voyage.tr.from : 0;
      for (var v = 1; v <= N; v++) {
        var sv = islands[v];
        if (!sv) continue;
        var fv = fades[v];
        if (fv) { fv.item.on = false; fv.item.n = 0; delete fades[v]; }
        sv.group.visible = !!built[v] && (v === active || v === leaving);
        if (sv.group.visible) sv.loaded = true;
        if (sv.post) sv.post.on = false;
        if (sv.sign) sv.sign.on = false;
        if (sv.star) sv.star.on = false;
        // The island's own props (lamps, plants, stones) stand on the stage with it, unless its ground is folded away.
        showProps(sv, (v === active || v === leaving) && moodOf(v).ground !== 0);
      }
      trimLoaded();
      threadsDirty = true;
      return;
    }
    for (var n = 1; n <= N; n++) {
      var s = islands[n];
      if (!s) continue;
      var d = Math.abs(n - active);
      var show = !!built[n] && ((n === keepN && now < keepUntil) || (overview ? s.full : d <= NEAR));
      var f = fades[n];
      if (!f && show !== s.group.visible) f = startFade(s, show);
      if (f) {
        // Mid-fade the station is drawn and its postcard lies over it, on its way in or out.
        f.want = show;
        s.group.visible = true;
        s.loaded = true;
        if (s.post) s.post.on = false;
      } else {
        s.group.visible = show;
        if (show) s.loaded = true;
        if (s.post) s.post.on = s.card && !show;
      }
      if (s.post) s.post.a = postDim();
      // Title signs of the islands within two steps sit large behind the demo and the top bar: show them only from
      // afar. The island just left keeps its sign off until the camera has moved away.
      // On a phone the view is too small for any of them: no signs at all while visiting.
      if (s.sign) s.sign.on = !overview && (!narrow() && d >= 3 && !(n === keepN && now < keepUntil));
      if (s.star) s.star.on = overview && !!stamps[n];
      showProps(s, overview ? s.near : d <= PROP_STEPS);
    }
    trimLoaded();
    threadsDirty = true;
  }

  // A station and its postcard swap by a short cross-fade, not a cut. Returns the fade, or null when there is
  // nothing to fade (no postcard yet, reduced motion, the self-test, or too many fades at once).
  function startFade(s, show) {
    if (reduce || testing || !looping || !fader || !s.card || !s.post || !built[s.n]) return null;
    var item = null;
    for (var i = 0; i < fader.items.length; i++) if (!fader.items[i].n) { item = fader.items[i]; break; }
    if (!item) return null;
    var p = s.post;
    item.n = s.n;
    item.x = p.x; item.y = p.y; item.z = p.z; item.u = p.u; item.v = p.v; item.du = p.du; item.dv = p.dv;
    item.a = show ? 1 : 0;
    item.on = true;
    return (fades[s.n] = { a: item.a, want: show, item: item });
  }

  // A phone's scene band is small: while visiting, the postcards of other islands stand back.
  function postDim() { return narrow() && !overview ? 0.38 : 1; }

  function tickFades(real) {
    var done = false;
    for (var key in fades) {
      var f = fades[key], s = islands[key];
      var to = f.want ? 0 : 1, step = real / FADE;
      f.a = to > f.a ? Math.min(to, f.a + step) : Math.max(to, f.a - step);
      f.item.a = f.a * f.a * (3 - 2 * f.a) * postDim();
      if (f.a !== to && !reduce && !testing) continue;
      f.item.on = false;
      f.item.n = 0;
      delete fades[key];
      s.group.visible = f.want;
      if (s.post) s.post.on = s.card && !f.want;
      done = true;
    }
    if (done) trimLoaded();
  }

  // Overview: marks the PROP_FAR islands nearest the camera, so only they draw their props, and the one or two
  // the camera is close to, which are drawn in full. Returns true if the set drawn in full changed.
  function markNear() {
    var ls = [], n, s, dx, dy, dz, budget = FULL_CALLS, changed = false;
    for (n = 1; n <= N; n++) {
      s = islands[n];
      if (!s) continue;
      dx = s.x - camera.position.x; dy = s.y - camera.position.y; dz = s.z - camera.position.z;
      s._d = dx * dx + dy * dy + dz * dz;
      ls.push(s);
    }
    ls.sort(function (a, b) { return a._d - b._d; });
    for (n = 0; n < ls.length; n++) {
      s = ls[n];
      s.near = n < PROP_FAR;
      if (overview) showProps(s, s.near);
      var reach = s.full ? FULL_DIST + 10 : FULL_DIST;      // a margin, so a station at the edge does not flicker
      var full = n < FULL_MAX && !!built[s.n] && s.card && s.calls <= budget && s._d < reach * reach;
      if (full) budget -= s.calls;
      if (full !== s.full) { s.full = full; changed = true; }
    }
    return changed;
  }

  function nearestAngle(a, ref) { return a + TAU * Math.round((ref - a) / TAU); }

  var side = 0;
  // Phone layout: a narrow screen, or a phone on its side (short and wide: the card is then a column down the
  // right edge). The same two questions as the media queries of index.html.
  var MQ_SIDE = '(orientation: landscape) and (max-height: 500px) and (min-width: 480px) and (max-width: 960px)';
  var mqSide = null;
  function sideways() {
    if (mqSide === null) { try { mqSide = window.matchMedia ? window.matchMedia(MQ_SIDE) : false; } catch (e) { mqSide = false; } }
    return !!(mqSide && mqSide.matches);
  }
  function narrow() { return window.innerWidth <= 640 || sideways(); }

  // Overview: the distance and the aim from which the whole helix fits at the starting pitch, from the postcard
  // on the top island to the rock under the first one. The camera looks down from above the middle, and the
  // islands on its side of the helix are RADIUS nearer than the axis, so the fit is worked out for those.
  // up and down are the shares of the half-height of the view left for the helix: the bar and the hint cover
  // the top, and on a phone the legend lies across the bottom. Sets ovLift: how far above ovMid() the camera aims.
  // From that far the postcards and signs are drawn at their largest (see GROW_MAX), so the top island's reach
  // about 24 m above it; the rock under the first island hangs 9 m below. ovMid() is the middle of that span.
  var ovLift = 0;
  var OV_UP = 24, OV_DOWN = 9;
  function ovMid() { return topY / 2 + (OV_UP - OV_DOWN) / 2; }
  function overviewFit(th, aspect) {
    var sp = Math.sin(OV_PITCH), cp = Math.cos(OV_PITCH);
    var half = (topY + OV_UP + OV_DOWN) / 2, near = RADIUS + 8;
    var up = narrow() ? 0.7 : 0.78, down = 0.9, vh = window.innerHeight || 0;
    // The bar's height changes with the lens and the width: keep the top island clear of it and of the prompt.
    if (ui.bar && ui.bar.offsetHeight && vh > 0) up = clamp(1 - (ui.bar.offsetHeight + 28) / (vh / 2), 0.45, 0.8);
    if ((narrow() || window.innerWidth <= 900) && ui.legend && !ui.legend.hidden && ui.legend.getBoundingClientRect) {
      var lr = ui.legend.getBoundingClientRect();
      var ot = lr.top;
      if (ui.dailyO && ui.dailyO.offsetHeight && !sideways()) ot = Math.min(ot, ui.dailyO.getBoundingClientRect().top);
      if (lr.height > 0 && vh > 0) down = clamp(ot / (vh / 2) - 1, 0.3, 0.9);
    }
    var tu = Math.tan(Math.atan(up * th) - OV_PITCH);      // slope of the highest ray that must stay clear
    var td = Math.tan(Math.atan(down * th) + OV_PITCH);    // slope of the lowest, downward
    var a = sp + tu * cp, b = td * cp - sp;
    var dTall = (2 * half + (tu + td) * near) / (a + b);   // top and bottom both at their limits
    var dWide = (RADIUS + 17) / (th * aspect) * 1.05 + 22;
    var d = clamp(Math.max(dTall, dWide), OV_MIN, OV_MAX);
    // Halfway between the lowest aim that clears the top and the highest that clears the bottom.
    ovLift = ((half + tu * near - d * a) + (d * b - half - td * near)) / 2;
    return d;
  }

  function fitDist() {
    var aspect = (camera && camera.aspect) || 1;
    if (overview) return overviewFit(Math.tan((camera ? camera.fov : 50) * DEG / 2), aspect);
    // A phone on its side: the card column covers the right of the view, so the island must fit in what is left.
    // The bar takes a larger share of so short a view than of a wide screen's (about 8 % there): step back by the
    // difference, so the top of the demo clears the bar and the near rim stays in view.
    var back = 1;
    if (sideways() && !full && ui.card && ui.card.offsetWidth) {
      var vw = window.innerWidth || 1, vh = window.innerHeight || 1;
      aspect = Math.max(0.3, (vw - ui.card.offsetWidth) / vh);
      if (ui.bar && ui.bar.offsetHeight) back = clamp(0.92 / (1 - ui.bar.offsetHeight / vh), 1, 1.3);
    }
    if (graphOver()) back = GRAPH_BACK;
    return clamp(15 * back * Math.max(1, 1.05 / aspect), 6, 40);
  }

  // Wide screen, graph open: the panel lies over the lower right of the scene. The camera stands a little farther
  // back and the picture moves up and to the left, so the demo runs in the clear part.
  var GRAPH_BACK = 1.15, GRAPH_UP = 0.07, GRAPH_LEFT = 0.35;     // times the distance; share of the height; share of the panel's width
  function graphOver() {
    return !overview && !narrow() && window.innerWidth > 900 && hasPanel(defs[active]) && graphOpen();
  }

  // "Reset view" shows once the visitor has turned or zoomed the camera, and puts it back where the island set it.
  var viewMoved = false;
  function markView(on) {
    if (viewMoved === on) return;
    viewMoved = on;
    if (ui.btnView) ui.btnView.hidden = !on || overview;
  }

  function setGoal() {
    if (!camera) return;
    markView(false);
    goal.dist = fitDist();
    if (overview) {
      goal.tx = 0; goal.ty = ovMid() + ovLift; goal.tz = 0;
      goal.pitch = OV_PITCH;
    } else {
      var isl = spot(active);
      goal.tx = isl.x; goal.ty = isl.y + 2.2; goal.tz = isl.z;
      goal.yaw = nearestAngle(isl.theta, cam.yaw);
      goal.pitch = 20 * DEG;
    }
  }

  function clampDist(d) { return overview ? clamp(d, OV_MIN, OV_MAX) : clamp(d, 6, 40); }

  // The camera without a pointer: the buttons beside "Reset view" and the keys of the focused scene move the
  // same goal a drag, a pinch or the wheel moves. turn and lift in steps (left or up is +1), zoom as a factor.
  function nudgeView(turn, lift, zoom) {
    if (!camera) return;
    goal.yaw -= turn * 0.2;
    goal.pitch = clamp(goal.pitch + lift * 0.1, 0.03, 1.45);
    if (zoom) goal.dist = clampDist(goal.dist * zoom);
    endHint();
    markView(true);
  }
  var CAM_MOVES = { left: [1, 0, 0], right: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], 'in': [0, 0, 1 / 1.15], out: [0, 0, 1.15] };
  var CAM_KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', '+': 'in', '=': 'in', '-': 'out', '−': 'out' };

  // ---- camera travel
  //
  // A move is timed and follows a path in the rig's own terms: where the target stands round the helix (angle phi,
  // distance rho from the axis, height y) and where the camera stands round the target (yaw, pitch, dist).
  // Up to three islands: the target follows the helix arc and the camera hangs back along it, so the view looks
  // ahead down the path. A longer jump: the target swings in toward the axis while the camera pulls back, so the
  // helix turns past at a distance. Into and out of the overview everything moves in step. In every case the
  // camera stays outside the ring of islands, so it never passes through one.
  var fly = null;

  function rigPose(c, phiIfCentre) {
    var rho = Math.hypot(c.tx, c.tz);
    return { phi: rho > 1 ? Math.atan2(c.tz, c.tx) : phiIfCentre, rho: rho, y: c.ty, yaw: c.yaw, pitch: c.pitch, dist: c.dist };
  }

  // steps: islands moved along the trail, signed; 0 for a move into or out of the overview. Call after setGoal().
  function startFlight(steps) {
    var busy = !!fly;
    fly = null;
    if (reduce || !camera || !looping) return;        // reduced motion: the frame loop cuts straight to the goal
    var B = rigPose(goal, 0), A = rigPose(cam, B.phi);
    if (B.rho <= 1) B.phi = A.phi;
    B.phi = nearestAngle(B.phi, A.phi);
    var f = { t: 0, a: A, b: B, out: busy, lag: 0, pull: 0, far: 0, tilt: 0,
              g: { yaw: goal.yaw, pitch: goal.pitch, dist: goal.dist } };
    var n = Math.abs(steps);
    if (!n) {
      f.dur = 1.7;
    } else if (n <= 3) {
      f.dur = 0.95 + 0.25 * n;
      f.lag = (B.phi >= A.phi ? 1 : -1) * (0.3 + 0.08 * n);
      f.far = Math.max(A.dist, B.dist) * 1.2;
      f.tilt = 0.04;
    } else {
      f.dur = 1.5 + 0.7 * clamp((n - 4) / 20, 0, 1);
      f.pull = 0.6;
      f.far = (RADIUS * 0.6 + 26) / Math.cos(B.pitch + 0.12);     // keeps the camera 26 m outside the helix radius
      f.tilt = 0.12;
    }
    fly = f;
  }

  // Sets the rig for the move's progress. What the visitor has dragged or zoomed since the move began is laid on top.
  function flightPose(real) {
    var f = fly, A = f.a, B = f.b;
    f.t = Math.min(1, f.t + real / f.dur);
    var t = f.t;
    // Ease in and out; a move that interrupts another starts at speed.
    var u = f.out ? 1 - (1 - t) * (1 - t) * (1 - t) : t * t * t * (t * (6 * t - 15) + 10);
    var bump = Math.sin(Math.PI * u); bump *= bump;
    var phi = A.phi + (B.phi - A.phi) * u;
    var rho = (A.rho + (B.rho - A.rho) * u) * (1 - f.pull * bump);
    cam.tx = rho * Math.cos(phi);
    cam.tz = rho * Math.sin(phi);
    cam.ty = A.y + (B.y - A.y) * u;
    cam.yaw = A.yaw + (B.yaw - A.yaw) * u - f.lag * bump + (goal.yaw - f.g.yaw);
    cam.pitch = clamp(A.pitch + (B.pitch - A.pitch) * u + f.tilt * bump + (goal.pitch - f.g.pitch), 0.03, 1.45);
    var d = A.dist + (B.dist - A.dist) * u;
    if (f.far > d) d += (f.far - d) * bump;
    cam.dist = d * (goal.dist / f.g.dist);
    if (t >= 1) fly = null;
  }

  function applyCam() {
    var cp = Math.cos(cam.pitch);
    var drop = shift * cam.dist;
    camera.position.set(
      cam.tx + cam.dist * cp * Math.cos(cam.yaw),
      cam.ty - drop + cam.dist * Math.sin(cam.pitch),
      cam.tz + cam.dist * cp * Math.sin(cam.yaw)
    );
    camera.lookAt(cam.tx, cam.ty - drop, cam.tz);
  }


  // ------------------------------------------------------------------ voyage
  //
  // A second way to travel (a prototype). The visitor does not move: one stage stands where the island they were
  // on stood, the helix is put away, and going to another island takes the scene on the stage apart and assembles
  // the next one in its place. Where the plan in PW.voyagePlan pairs an object of one island with an object of
  // the next, that object is carried over: a blob takes its place, changes shape, size and colour on the way,
  // and the next island's object grows out of it.
  //
  // Nothing in a station changes. Its children are scaled through a hook on updateMatrix, taken off again when
  // the transition ends, so the station may keep moving, hiding or resizing them meanwhile.
  var voyage = { on: false, want: false, stage: null, disc: null, frame: null, blobs: [], tr: null, ground: 1, groundTo: 1, tone: null, stands: [] };
  var helixBits = [];         // what belongs to the helix alone: island bodies, paths, gates
  var VOY_OUT = 0.6, VOY_IN0 = 0.42, VOY_IN = 0.62, VOY_LAND = 1.2, VOY_END = 1.75;
  var vM1 = null, vM2 = null, vM3 = null, vB1 = null, vV1 = null, vV2 = null;

  // Where island n stands for the camera, the sun and the shadows: its own place, or the stage.
  function spot(n) { return voyage.on && voyage.stage ? voyage.stage : islands[n]; }

  function placeAt(n) {
    var s = islands[n], st = voyage.stage;
    if (!s || !st) return;
    s.isl.position.set(st.x, st.y, st.z);
    s.isl.rotation.y = s.theta - st.theta;
  }

  function placeHome(n) {
    var s = islands[n];
    if (!s) return;
    s.isl.position.set(s.x, s.y, s.z);
    s.isl.rotation.y = 0;
  }

  function vHook(o, st) {
    o.updateMatrix = function () {
      THREE.Object3D.prototype.updateMatrix.call(this);
      var e = this.matrix.elements, k = st.s;
      e[0] *= k; e[1] *= k; e[2] *= k; e[4] *= k; e[5] *= k; e[6] *= k; e[8] *= k; e[9] *= k; e[10] *= k;
      e[13] += st.dy;
    };
    return o;
  }

  function vUnhook(o) { if (o && Object.prototype.hasOwnProperty.call(o, 'updateMatrix')) delete o.updateMatrix; }

  // The box round the drawn meshes of root, in the frame of the station group g. False when there is nothing.
  function localBox(root, g, box) {
    box.makeEmpty();
    root.updateWorldMatrix(true, true);
    vM1.copy(g.matrixWorld).invert();
    root.traverse(function (o) {
      if (!o.geometry || !o.isMesh || !o.visible) return;
      o.geometry.computeBoundingBox();      // every time: a station may rewrite a shape in place
      vB1.copy(o.geometry.boundingBox).applyMatrix4(vM2.multiplyMatrices(vM1, o.matrixWorld));
      box.union(vB1);
    });
    return !box.isEmpty();
  }

  // Where obj's own origin is in the frame of g, from its position, turn and scale alone: the hooks do not count.
  function localOrigin(obj, g, out) {
    vM2.identity();
    for (var a = obj; a && a !== g; a = a.parent) vM2.premultiply(vM3.compose(a.position, a.quaternion, a.scale));
    return out.setFromMatrixPosition(vM2);
  }

  function shownInTree(o, g) {
    for (var a = o; a && a !== g; a = a.parent) if (!a.visible) return false;
    return true;
  }

  function firstMesh(o) {
    var hit = null;
    o.traverse(function (c) { if (!hit && c.isMesh && c.material && c.material.color) hit = c; });
    return hit;
  }

  function anchorsOf(n) {
    var def = defs[n], a = def ? def.anchors : null;
    try { return typeof a === 'function' ? a.call(def) : a; } catch (e) { return null; }
  }

  // A cube that can round itself into a ball: r = 0 the cube, 1 the ball.
  function makeBlob() {
    var geo = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
    var pos = geo.attributes.position, nor = geo.attributes.normal;
    var mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 0.3, transparent: true }));
    mesh.castShadow = true;
    mesh.visible = false;
    mesh.frustumCulled = false;
    var blob = { mesh: mesh, p0: new Float32Array(pos.array), n0: new Float32Array(nor.array), r: -1 };
    blob.round = function (r) {
      r = clamp(r, 0, 1);
      if (Math.abs(r - blob.r) < 0.004) return;
      blob.r = r;
      var P = pos.array, Nn = nor.array, p0 = blob.p0, n0 = blob.n0;
      for (var i = 0; i < P.length; i += 3) {
        var x = p0[i], y = p0[i + 1], z = p0[i + 2], l = Math.sqrt(x * x + y * y + z * z) || 1;
        var sx = x / l, sy = y / l, sz = z / l;
        P[i] = x + (sx * 0.5 - x) * r; P[i + 1] = y + (sy * 0.5 - y) * r; P[i + 2] = z + (sz * 0.5 - z) * r;
        var nx = n0[i] + (sx - n0[i]) * r, ny = n0[i + 1] + (sy - n0[i + 1]) * r, nz = n0[i + 2] + (sz - n0[i + 2]) * r;
        var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        Nn[i] = nx / nl; Nn[i + 1] = ny / nl; Nn[i + 2] = nz / nl;
      }
      pos.needsUpdate = true;
      nor.needsUpdate = true;
    };
    return blob;
  }

  function buildStage() {
    if (voyage.disc) return;
    vM1 = new THREE.Matrix4(); vM2 = new THREE.Matrix4(); vM3 = new THREE.Matrix4();
    vB1 = new THREE.Box3(); vV1 = new THREE.Vector3(); vV2 = new THREE.Vector3();
    var disc = new THREE.Group();
    var top = new THREE.Mesh(islandTops.geometry, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 }));
    top.position.y = -0.2;
    top.receiveShadow = true;
    var rim = new THREE.Mesh(islandRims.geometry, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    rim.position.y = -0.03;
    rim.rotation.x = Math.PI / 2;
    var rock = new THREE.Mesh(helixBits[2].geometry, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: true }));
    rock.position.y = -3.9;
    rock.rotation.x = Math.PI;
    disc.add(top, rim, rock);
    disc.visible = false;
    scene.add(disc);
    voyage.disc = disc;
    voyage.parts = { top: top, rim: rim, rock: rock };
    voyage.tone = { top: new THREE.Color(), rim: new THREE.Color(), rock: new THREE.Color(), c: new THREE.Color() };
    var frame = new THREE.Group();
    scene.add(frame);
    voyage.frame = frame;
    for (var i = 0; i < 3; i++) { var b = makeBlob(); voyage.blobs.push(b); frame.add(b.mesh); }
  }

  function moodOf(n) {
    var plan = PW.voyagePlan, m = plan && plan.moods ? plan.moods[n] : null;
    return m || {};
  }

  // The stage takes the colours of the island on show, and the sky the height that island has on the helix.
  function tickStage(real, now) {
    var d = voyage.disc, s = islands[active], t = voyage.tone, k = reduce || now ? 1 : 1 - Math.exp(-3.5 * real);
    if (!d || !s) return;
    var mood = moodOf(active);
    voyage.groundTo = mood.ground === 0 ? 0 : 1;
    voyage.ground += (voyage.groundTo - voyage.ground) * k;
    var gk = voyage.ground < 0.002 ? 0 : voyage.ground;
    d.visible = voyage.on && gk > 0;
    d.scale.setScalar(Math.max(gk, 0.001));
    d.position.set(voyage.stage.x, voyage.stage.y - (1 - gk) * 2.5, voyage.stage.z);
    t.top.lerp(t.c.setHex(s.part.tone.top), k);
    t.rock.lerp(t.c.setHex(s.part.tone.rock), k);
    t.rim.lerp(t.c.setHex(PW.levelColor(active)).multiplyScalar(GLOW * 1.25), k);
    voyage.parts.top.material.color.copy(t.top);
    voyage.parts.rock.material.color.copy(t.rock);
    voyage.parts.rim.material.color.copy(t.rim);
    var sky = scenery && scenery.sky;
    if (sky) {
      sky.alt = typeof mood.alt === 'number' ? mood.alt : null;
      sky.y = s.y + (camera.position.y - voyage.stage.y);
    }
  }

  // Where the ground is folded away, what stood on it goes too: the station lists those objects in voyageStands.
  // They stay shrunk to nothing for as long as the island is on the stage.
  function showStands() {
    for (var i = 0; i < voyage.stands.length; i++) vUnhook(voyage.stands[i]);
    voyage.stands.length = 0;
  }

  function hideStands(n) {
    showStands();
    if (!voyage.on || moodOf(n).ground !== 0 || !built[n]) return;
    list(defs[n] && defs[n].voyageStands).forEach(function (o) {
      if (o && o.isObject3D && voyage.stands.indexOf(o) < 0) { vHook(o, { s: 0.001, dy: 0 }); voyage.stands.push(o); }
    });
  }

  function endTransition() {
    var tr = voyage.tr, i;
    if (!tr) return;
    voyage.tr = null;
    for (i = 0; i < tr.hooked.length; i++) vUnhook(tr.hooked[i]);
    for (i = 0; i < voyage.blobs.length; i++) voyage.blobs[i].mesh.visible = false;
    applyVisibility();
  }

  // Call after the new island has been placed on the stage and reset. `from` dissolves, `to` assembles.
  function beginTransition(from, to) {
    endTransition();
    if (!voyage.on || reduce || testing || !looping || !built[to] || !islands[from] || from === to) { hideStands(to); applyVisibility(); return; }
    var gA = islands[from].group, gB = islands[to].group;
    var tr = { from: built[from] ? from : 0, to: to, t: 0, out: [], inn: [], carry: [], hooked: [], outDone: false };
    var taken = [], i, plan = PW.voyagePlan, pairs = null;
    list(plan && plan.carries).forEach(function (c) { if (c && c.from === from && c.to === to) pairs = c.pairs; });
    var aA = tr.from ? anchorsOf(from) : null, aB = anchorsOf(to);
    list(pairs).forEach(function (pair) {
      var oa = aA && aA[pair[0]], ob = aB && aB[pair[1]], blob = voyage.blobs[tr.carry.length];
      if (!oa || !ob || !blob || !oa.isObject3D || !ob.isObject3D || !shownInTree(oa, gA) || taken.indexOf(oa) >= 0 || taken.indexOf(ob) >= 0) return;
      if (voyage.stands.indexOf(oa) >= 0 || voyage.stands.indexOf(ob) >= 0) return;
      var boxA = new THREE.Box3(), boxB = new THREE.Box3();
      if (!localBox(oa, gA, boxA) || !localBox(ob, gB, boxB)) return;
      var ma = firstMesh(oa), mb = firstMesh(ob);
      var c = {
        blob: blob, ob: ob,
        c0: boxA.getCenter(new THREE.Vector3()), s0: boxA.getSize(new THREE.Vector3()),
        s1: boxB.getSize(new THREE.Vector3()), c1: new THREE.Vector3(),
        off: boxB.getCenter(new THREE.Vector3()).sub(localOrigin(ob, gB, vV1)),
        r0: ma && /Sphere|Icosa|Octa/.test(ma.geometry.type) ? 1 : 0, r1: mb && /Sphere|Icosa|Octa/.test(mb.geometry.type) ? 1 : 0,
        col0: ma ? ma.material.color.clone() : new THREE.Color(0xffffff), col1: mb ? mb.material.color.clone() : new THREE.Color(0xffffff),
        op0: ma && ma.material.transparent ? ma.material.opacity : 1, op1: mb && mb.material.transparent ? mb.material.opacity : 1,
        st: { s: 0.001, dy: 0 }
      };
      taken.push(oa, ob);
      vHook(oa, { s: 0.001, dy: 0 });          // the blob stands in for it from the first frame
      vHook(ob, c.st);                         // held back until the blob lands
      tr.hooked.push(oa, ob);
      tr.carry.push(c);
    });
    function gather(n, into, back) {
      var kids = islands[n].group.children.concat(moodOf(n).ground !== 0 ? islands[n].props : []);
      kids = kids.filter(function (o) { return o.matrixAutoUpdate && taken.indexOf(o) < 0 && voyage.stands.indexOf(o) < 0 && gone.indexOf(o) < 0; });
      kids.forEach(function (o, k) {
        var u = kids.length > 1 ? k / (kids.length - 1) : 0;
        var it = { st: { s: back ? 1 : 0.001, dy: 0 }, delay: (back ? 1 - u : u) * (back ? 0.22 : 0.4) };
        vHook(o, it.st);
        tr.hooked.push(o);
        into.push(it);
      });
    }
    voyage.last = { from: from, to: to, planned: list(pairs).length, carried: tr.carry.length };     // for tests
    hideStands(to);
    // The island leaving had its supports hidden too (they came back for its postcard): they stay hidden while it dissolves.
    var gone = [];
    if (tr.from && moodOf(from).ground === 0) {
      list(defs[from] && defs[from].voyageStands).forEach(function (o) {
        if (o && o.isObject3D && taken.indexOf(o) < 0 && gone.indexOf(o) < 0) { vHook(o, { s: 0.001, dy: 0 }); tr.hooked.push(o); gone.push(o); }
      });
    }
    if (tr.from) gather(from, tr.out, true);
    gather(to, tr.inn, false);
    voyage.tr = tr;
    applyVisibility();
    tickVoyage(0);
  }

  function backOut(u) { var c = 1.4; u -= 1; return 1 + (c + 1) * u * u * u + c * u * u; }

  function tickVoyage(real) {
    if (!voyage.on) return;
    tickStage(real, false);
    var tr = voyage.tr, i, u, e, it;
    if (!tr) return;
    tr.t += real;
    var t = tr.t;
    if (!tr.outDone) {
      for (i = 0; i < tr.out.length; i++) {
        it = tr.out[i];
        u = clamp((t - it.delay) / (VOY_OUT - 0.22), 0, 1); e = u * u * u;
        it.st.s = Math.max(0.001, 1 - e); it.st.dy = 1.1 * e;
      }
      if (t >= VOY_OUT) { tr.outDone = true; tr.from = 0; applyVisibility(); }
    }
    for (i = 0; i < tr.inn.length; i++) {
      it = tr.inn[i];
      u = clamp((t - VOY_IN0 - it.delay) / VOY_IN, 0, 1);
      it.st.s = Math.max(0.001, backOut(u)); it.st.dy = -0.8 * (1 - u) * (1 - u) * (1 - u);
    }
    var gB = islands[tr.to].group;
    for (i = 0; i < tr.carry.length; i++) {
      var c = tr.carry[i], m = c.blob.mesh;
      u = clamp((t - 0.1) / (VOY_LAND - 0.1), 0, 1);
      e = u * u * (3 - 2 * u);
      c.c1.copy(localOrigin(c.ob, gB, vV1)).add(c.off);
      m.position.lerpVectors(c.c0, c.c1, e);
      m.position.y += Math.sin(Math.PI * e) * 1.3;
      var swell = 1 + 0.3 * Math.sin(Math.PI * e);
      m.scale.set(Math.max(0.12, c.s0.x + (c.s1.x - c.s0.x) * e) * swell, Math.max(0.12, c.s0.y + (c.s1.y - c.s0.y) * e) * swell, Math.max(0.12, c.s0.z + (c.s1.z - c.s0.z) * e) * swell);
      m.rotation.y = (1 - e) * e * 4;
      c.blob.round(c.r0 === c.r1 ? c.r0 : c.r0 + (c.r1 - c.r0) * e);
      m.material.color.copy(c.col0).lerp(c.col1, e);
      m.material.emissive.copy(m.material.color);
      m.material.emissiveIntensity = 0.3 + 0.5 * Math.sin(Math.PI * e);
      // As see-through as the object at each end, a little more solid on the way so that it can be followed.
      var op = clamp(c.op0 + (c.op1 - c.op0) * e + 0.3 * Math.sin(Math.PI * e), 0.06, 1);
      m.material.opacity = op;
      m.material.depthWrite = op > 0.9;
      var land = clamp((t - VOY_LAND) / 0.2, 0, 1);
      m.visible = land < 0.5;
      c.st.s = land <= 0 ? 0.001 : Math.max(0.001, backOut(land));
    }
    if (t >= VOY_END) endTransition();
  }

  // `passing`: the engine steps off the voyage for a while (the overview, the self-test) or back onto it. The
  // visitor's own choice, voyage.want, is what the button sets and what is remembered.
  function setVoyage(on, passing) {
    on = !!on;
    if (!passing) { voyage.want = on; storeSet(VOYAGE_STORE, on ? '1' : '0'); }
    if (!renderer || !islandTops || on === voyage.on) return voyage.on;
    if (on && overview) setOverview(false);
    endTransition();
    var n, was = voyage.stage;
    if (on) {
      var h = islands[active];
      buildStage();
      voyage.stage = { x: h.x, y: h.y, z: h.z, theta: h.theta, n: active };
      voyage.frame.position.set(h.x, h.y, h.z);
      voyage.frame.rotation.y = Math.PI / 2 - h.theta;
      voyage.on = true;
      voyage.ground = moodOf(active).ground === 0 ? 0 : 1;
      placeAt(active);
      hideStands(active);
      tickStage(0, true);
    } else {
      voyage.on = false;
      showStands();
      for (n = 1; n <= N; n++) placeHome(n);
      voyage.disc.visible = false;
      if (scenery && scenery.sky) { scenery.sky.alt = null; scenery.sky.y = null; }
    }
    helixBits.forEach(function (o) { o.visible = !on; });
    if (scenery && scenery.trail) scenery.trail.visible = !on;
    document.body.classList.toggle('is-voyage', on);
    if (ui.voyage) ui.voyage.setAttribute('aria-pressed', on ? 'true' : 'false');
    showVoyageLine(0);
    setGoal();
    if (!on && was) startFlight(active - was.n);
    applyVisibility();
    if (!passing) say(on ? 'Voyage on. You stay where you are and the islands come to you.' : 'Voyage off. Back on the trail.');
    return voyage.on;
  }

  PW.voyage = function (on) { return on === undefined ? voyage.on : setVoyage(on); };

  // Where the visitor is in the journey, since there is no helix to show it: a thin line along the top of the
  // screen, one stretch per part, filled as far as the island on show. Crossing into another part says its name.
  var VOYAGE_STORE = 'science-trail-voyage';
  var voyageFills = [];
  function showVoyageLine(from) {
    var box = ui.voyageLine;
    if (!box) return;
    if (!voyageFills.length) {
      PW.parts.forEach(function (q, i) {
        var seg = el('span', 'vl-seg'), fill = el('span', 'vl-fill');
        seg.style.flexGrow = String(partEnd(i) - q.from + 1);
        fill.style.background = css(PW.levelColor(q.from));
        seg.appendChild(fill);
        box.appendChild(seg);
        voyageFills.push(fill);
      });
    }
    PW.parts.forEach(function (q, i) {
      var m = partEnd(i) - q.from + 1;
      voyageFills[i].style.width = (100 * clamp((active - q.from + 1) / m, 0, 1)).toFixed(1) + '%';
    });
    var part = partOf(active);
    if (ui.voyagePart && voyage.on && from && partOf(from) !== part) {
      ui.voyagePart.textContent = trf('Part {0} · {1}', part.id, part.name);
      ui.voyagePart.style.color = css(PW.levelColor(part.from));
      restartAnim(ui.voyagePart, 'show');
    }
  }

  // --------------------------------------------------------------------- HUD

  var ui = { tab: {}, pane: {} };
  var dots = [];
  var partBoxes = {};
  var mapRows = [];
  var readoutNodes = [];
  var readoutClock = 0;
  var pointersDown = 0;
  var TABS = ['play', 'theory', 'try', 'hood'];
  var HOOD = [['model', 'The model as it runs'], ['method', 'How it is computed'], ['observables', 'What the numbers are'],
    ['units', 'Units and scale'], ['limits', 'Where it breaks'], ['open', 'Open questions'], ['primary', 'Primary sources']];
  var hoodFor = '';
  var fixAcc = 0;             // Expert, fixed step: time owed to the station, s
  var savedSteps = {};        // n -> quest steps won on an earlier visit (the island is not stamped yet)
  var tab = 'play';
  var theoryFor = '', tryFor = '';    // station and lens whose Theory / Try-it markup is in the page
  var mapOpen = false;
  var graph = { user: null, clock: 0, ctx: null, home: null };   // user: the visitor's own open or closed; null, the lens decides
  var STORE = 'physics-trail-try';
  var ticks = {};             // 'try-n-i' -> 1: experiments whose result the visitor has seen

  // Lenses: one world, three ways to read it. The lens changes the card and the overlays, never the demo.
  var LENSES = ['explore', 'study', 'expert'];
  var LENS_STORE = 'science-trail-lens';
  var PROGRESS_STORE = 'science-trail-progress';

  // ---- languages: the page
  //
  // Every text node and every spoken attribute that enters the page goes through tr(), by a MutationObserver:
  // the code that writes the page keeps writing English. The English is remembered per node, so a change of
  // language starts again from it. Text inside rendered maths, scripts, styles, text areas and anything marked
  // translate="no" is left alone.
  var LANG_STORE = 'science-trail-lang';
  var I18N_ATTRS = ['aria-label', 'title', 'placeholder', 'aria-valuetext', 'alt'];
  var domEn = new WeakMap(), domObs = null, attrEls = [];

  function domSkip(e) { return !!(e && e.closest && e.closest('mjx-container, script, style, textarea, [translate="no"], [data-math]')); }

  // A box about to be typeset: its fresh English text is translated now, then the box is closed to the observer,
  // because MathJax cuts each paragraph into pieces round the maths and those pieces match nothing.
  function langMath(node) {
    if (!domObs || !node.setAttribute) return;
    node.removeAttribute('data-math');
    trTree(node, true);
    node.setAttribute('data-math', '');
    domApply(domObs.takeRecords());
  }

  function trTextNode(node, checked) {
    var cur = node.nodeValue, rec = domEn.get(node);
    if (rec && rec.out === cur) return;                // what we wrote ourselves
    var par = node.parentNode;
    if (!par || (!checked && domSkip(par))) return;
    if (par.getElementsByTagName && par.getElementsByTagName('mjx-container').length) return;     // a piece left beside rendered maths
    var out = tr(cur);
    domEn.set(node, { en: cur, out: out });
    if (out !== cur) node.nodeValue = out;
  }

  function trAttrs(e, only) {
    for (var i = 0; i < I18N_ATTRS.length; i++) {
      var a = I18N_ATTRS[i];
      if (only && only !== a) continue;
      var cur = e.getAttribute(a);
      if (cur === null) continue;
      var st = e._pwLang, rec = st && st[a];
      if (rec && rec.out === cur) continue;
      var out = tr(cur);
      if (!st) { st = e._pwLang = {}; attrEls.push(e); }
      st[a] = { en: cur, out: out };
      if (out !== cur) e.setAttribute(a, out);
    }
  }

  function trTree(root, force) {
    if (!root) return;
    if (root.nodeType === 3) { trTextNode(root, false); return; }
    if (root.nodeType !== 1 || (!force && domSkip(root))) return;
    trAttrs(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
        return /^(SCRIPT|STYLE|TEXTAREA|MJX-CONTAINER)$/.test(n.nodeName) || n.getAttribute('translate') === 'no' || n.hasAttribute('data-math') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    for (var n = walker.nextNode(); n; n = walker.nextNode()) { if (n.nodeType === 3) trTextNode(n, true); else trAttrs(n); }
  }

  function domApply(records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'childList') { for (var k = 0; k < r.addedNodes.length; k++) trTree(r.addedNodes[k]); }
      else if (r.type === 'characterData') trTextNode(r.target, false);
      else if (r.type === 'attributes' && !domSkip(r.target)) trAttrs(r.target, r.attributeName);
    }
  }

  function domFlush() { if (domObs) domApply(domObs.takeRecords()); }

  function domWatch(on) {
    if (on && !domObs && typeof MutationObserver === 'function') {
      domObs = new MutationObserver(domApply);
      domObs.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: I18N_ATTRS });
    } else if (!on && domObs) { domObs.disconnect(); domObs = null; }
  }

  // Puts back the English wherever the page still shows what we wrote, and forgets it.
  function domRestore() {
    var walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT, null), n, rec;
    for (n = walker.nextNode(); n; n = walker.nextNode()) {
      rec = domEn.get(n);
      if (rec && rec.out === n.nodeValue && rec.en !== rec.out) n.nodeValue = rec.en;
    }
    domEn = new WeakMap();
    attrEls.forEach(function (e) {
      var st = e._pwLang;
      for (var a in st) if (e.getAttribute(a) === st[a].out && st[a].en !== st[a].out) e.setAttribute(a, st[a].en);
      e._pwLang = null;
    });
    attrEls = [];
  }

  // A graph panel draws its own words: while it draws, the canvas translates what it is asked to write.
  function trCanvas(ctx, on) {
    if (!on) { delete ctx.fillText; delete ctx.strokeText; delete ctx.measureText; return; }
    var proto = Object.getPrototypeOf(ctx);
    ctx.fillText = function (t, x, y, w) { return w === undefined ? proto.fillText.call(this, tr(String(t)), x, y) : proto.fillText.call(this, tr(String(t)), x, y, w); };
    ctx.strokeText = function (t, x, y, w) { return w === undefined ? proto.strokeText.call(this, tr(String(t)), x, y) : proto.strokeText.call(this, tr(String(t)), x, y, w); };
    ctx.measureText = function (t) { return proto.measureText.call(this, tr(String(t))); };
  }

  // The language a visitor gets: the one they chose, else the browser's if it is one of ours, else English.
  i18n.pick = function () {
    var saved = storeGet(LANG_STORE), i;
    if (LANGS[saved]) return saved;
    var prefs = [];
    try { prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']); } catch (e) { prefs = ['en']; }
    for (i = 0; i < prefs.length; i++) { var two = String(prefs[i]).slice(0, 2).toLowerCase(); if (LANGS[two]) return two; }
    return 'en';
  };

  // Fetches a dictionary that is not in the page yet (the one-file build carries them all), then calls back.
  function loadLang(lang, then) {
    if (lang === 'en' || i18n.dicts[lang]) { then(true); return; }
    var sc = document.createElement('script');
    sc.src = 'js/i18n-' + lang + '.js';
    sc.onload = function () { then(!!i18n.dicts[lang]); };
    sc.onerror = function () { then(false); };
    document.head.appendChild(sc);
  }

  function showLang() {
    if (ui.lang) ui.lang.value = i18n.lang;
    list(ui.langBtns).forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-lang') === i18n.lang ? 'true' : 'false'); });
  }

  function setLang(lang, keep) {
    if (!LANGS[lang]) lang = 'en';
    if (lang !== 'en' && !i18n.dicts[lang]) {
      loadLang(lang, function (ok) { if (ok) setLang(lang, keep); else { showLang(); say('That language could not be loaded.'); } });
      return;
    }
    if (!keep) storeSet(LANG_STORE, lang);
    stopReading();
    domWatch(false);
    domRestore();
    i18n.lang = lang;
    i18n.dict = lang === 'en' ? null : i18n.dicts[lang];
    trSeen = {}; trCount = 0;
    document.documentElement.lang = lang === 'pt' ? LANG_TAGS.pt : lang;
    showLang();
    var on = !!(i18n.dict || i18n.harvest);
    domWatch(on);
    if (started && renderer) {
      // What is built from the code is built again, so that text MathJax had cut up is whole; then the rest of the page.
      renderCard();
      renderStrip();
      showHint();
      for (var i = 0; i < labels.length; i++) labels[i]._redraw();
      if (titles) titles.draw();
      renderReadout();
      drawGraph();
    }
    if (on) trTree(document.documentElement);
    try { if (on) document.title = tr('Science Trail'); else document.title = 'Science Trail'; } catch (e) { /* the title stays */ }
  }

  PW.lang = function (lang) { if (lang !== undefined) setLang(String(lang)); return i18n.lang; };
  // For the harvest: the page as it stands, and every label already drawn in the scene (a label that never
  // changes was drawn when its island was built, long before anyone was listening).
  i18n.watch = function () {
    domWatch(true);
    trTree(document.documentElement);
    labels.forEach(function (sp) {
      var n = 0;
      for (var o = sp; o; o = o.parent) if (o.userData && o.userData.island) { n = o.userData.island; break; }
      i18n.where = n;
      sp._redraw();
    });
    i18n.where = 0;
    if (titles) titles.draw();
  };

  var HINT_STORE = 'science-trail-hint';
  var lens = 'explore';
  var lensStored = false;     // a lens was found in storage, or has been chosen: not a first visit any more
  var deeper = 0;             // island that "Go deeper" shows in Study while the lens is Explore
  var seen = {};              // n -> true: islands the visitor has been to
  var lastSeen = 0;           // island the last visit ended on, 0 on a first visit
  var hadProgress = false;
  var touched = {};           // n -> true: the visitor has used a control on this island, this session
  var paused = false;
  var pin = null;             // { n, i, shown }: the Try-it experiment pinned above the controls
  var hintDone = false;       // the first-visit prompt has gone for good
  var coarse = false;         // a finger, not a mouse
  var TOUR_STORE = 'science-trail-tour';
  var STAMP_CSS = '#ffd166';
  var tour = [];              // PW.tour, cleaned: island numbers in climbing order
  var tourOn = false;         // the visitor follows the short tour; it applies in Explore only
  var bareStart = false;      // a newcomer's bare visit opened on the tour's first island
  var stamps = {};            // n -> true: islands whose quest has been won
  var questState = {};        // n -> { won: [bool per step], show: step on show, phase: 'ask' or 'win' }
  var questClock = 0;
  var bets = {};              // n -> index of the answer the visitor bet on, before playing
  var BET_STORE = 'science-trail-bets';
  var whys = {};              // n -> the first answer picked to the island's `why`
  var TASKS_STORE = 'science-trail-tasks';     // '0': checked tasks off, Study as it was before them
  var taskState = {};         // n -> { won: [], tries: [], miss: [], best: [] }, one entry per task; kept in the progress store
  var taskNow = {};           // n -> this visit's side of it: the task on show, the locked guess, the last result
  var questErr = {};          // n -> true once a done() that threw has been logged
  var opened = {};            // n -> true: explore.start has been applied this session
  var flare = null;           // { n, t }: the rim of island n is flaring, t from 0 to 1
  var stripKey = '';          // what the strip shows now (see renderStrip)
  var chips = {};             // part id -> the part's chip in the Explore strip
  var mapCounts = {};         // part id -> the count in the part's map heading
  var said = [];              // the last things sent to the live region, for tests
  var sayTimer = 0, saidAt = 0;
  var titlesDirty = false;    // the name signs need a redraw (a new visited tick)
  var welcome = { open: false, back: null };

  function storeGet(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function wantPlain() { return storeGet(PLAIN_STORE) === '1' || /[?&]plain=1\b/.test(String(window.location && window.location.search || '')); }
  function storeSet(key, v) { try { window.localStorage.setItem(key, v); } catch (e) { /* no storage: lasts until reload */ } }

  // The lens the card is drawn in: "Go deeper" raises Explore to Study for one island.
  function effLens() { return lens === 'explore' && deeper === active ? 'study' : lens; }

  // A control with `when: { key: value or [values] }` belongs to one mode of the island: it shows only while the
  // control named by key holds one of those values. p is the island's live values.
  function whenOk(c, p) {
    var w = c && c.when;
    if (!w || typeof w !== 'object') return true;
    for (var k in w) {
      if (!Object.prototype.hasOwnProperty.call(w, k)) continue;
      var want = Array.isArray(w[k]) ? w[k] : [w[k]], hit = false;
      for (var i = 0; i < want.length; i++) if (want[i] === p[k] || String(want[i]) === String(p[k])) hit = true;
      if (!hit) return false;
    }
    return true;
  }

  // True if some control's `when` names this key: changing it changes which controls show.
  function steersOthers(def, key) {
    return list(def.controls).some(function (c) {
      return c && c.when && typeof c.when === 'object' && Object.prototype.hasOwnProperty.call(c.when, key);
    });
  }

  // The controls of the current mode, each with its level: 1 Explore, 2 Study, 3 Expert. On an island that marks
  // no level, the first two controls of the mode are level 1.
  function modeControls(def, p) {
    var cs = list(def && def.controls).filter(function (c) { return c && c.key !== undefined; });
    var any = cs.some(function (c) { return c.lvl !== undefined; });
    return cs.filter(function (c) { return whenOk(c, p); }).map(function (c, i) {
      var l = Math.round(Number(c.lvl));
      return { c: c, lvl: any ? (l >= 1 && l <= 3 ? l : 2) : (i < 2 ? 1 : 2) };
    });
  }

  function hookOf(def) { return def ? String(def.hook || def.tagline || '') : ''; }

  function loadProgress() {
    try {
      var v = JSON.parse(storeGet(PROGRESS_STORE) || 'null');
      if (v && typeof v === 'object') {
        loadStamps(v);
        if (v.tasks && typeof v.tasks === 'object') Object.keys(v.tasks).forEach(function (k) {
          var tn = Math.round(Number(k)), t = v.tasks[k];
          if (!(tn >= 1 && tn <= N) || !t || typeof t !== 'object') return;
          var nums = function (a) { return list(a).slice(0, 8).map(function (x) { return typeof x === 'number' && isFinite(x) ? x : (x === true ? true : null); }); };
          taskState[tn] = { won: nums(t.won).map(Boolean), seen: nums(t.seen).map(Boolean), tries: nums(t.tries).map(Number), miss: nums(t.miss).map(Number), best: nums(t.best) };
        });
        if (v.daily && v.daily.date === dateKey() && Number(v.daily.tries) >= 0) {
          daily.date = v.daily.date;
          daily.tries = Math.round(Number(v.daily.tries)) || 0;
          daily.best = typeof v.daily.best === 'number' && isFinite(v.daily.best) ? v.daily.best : null;
        }
        list(v.seen).forEach(function (n) { n = Math.round(Number(n)); if (n >= 1 && n <= N) seen[n] = true; });
        var l = Math.round(Number(v.last));
        if (l >= 1 && l <= N) lastSeen = l;
      }
    } catch (e) { /* unreadable: start afresh */ }
    try {
      var bv = JSON.parse(storeGet(BET_STORE) || 'null');
      if (bv && typeof bv === 'object') Object.keys(bv).forEach(function (k) {
        var bw = /^w(\d+)$/.exec(k), bn = Math.round(Number(bw ? bw[1] : k)), bi = Math.round(Number(bv[k]));
        if (bn >= 1 && bn <= N && bi >= 0 && bi < 4) (bw ? whys : bets)[bn] = bi;
      });
    } catch (e2) { /* unreadable: no bets */ }
    for (var sn in stamps) enterRecall(Number(sn), true);      // islands stamped before questions came back
    hadProgress = lastSeen > 0;
    hintDone = storeGet(HINT_STORE) === '1';
    var saved = storeGet(LENS_STORE);
    if (LENSES.indexOf(saved) >= 0) { lens = saved; lensStored = true; }
    // The short tour: on for a newcomer, and from then on whatever the visitor last chose.
    var t = {};
    tour = [];
    list(PW.tour).forEach(function (n) { n = Math.round(Number(n)); if (n >= 1 && n <= N && exists(n) && !t[n]) { t[n] = true; tour.push(n); } });
    tour.sort(function (a, b) { return a - b; });
    var ts = storeGet(TOUR_STORE);
    tourOn = ts === '1' || (ts !== '0' && !hadProgress && !lensStored);
    if (ts === null && tourOn) storeSet(TOUR_STORE, '1');
  }

  function loadStamps(v) {
    list(v && v.stamps).forEach(function (n) { n = Math.round(Number(n)); if (n >= 1 && n <= N) stamps[n] = true; });
    var st = v && v.steps && typeof v.steps === 'object' ? v.steps : {};
    Object.keys(st).forEach(function (key) {
      var n = Math.round(Number(key)), k = Math.round(Number(st[key]));
      if (n >= 1 && n <= N && k >= 1 && !stamps[n]) savedSteps[n] = k;
    });
  }

  // Quest steps won on islands that are not stamped yet: this visit's, and those of earlier visits.
  function stepsWon() {
    var out = {}, n;
    for (n in savedSteps) if (!stamps[n]) out[n] = savedSteps[n];
    for (n in questState) {
      var k = questState[n].won.filter(Boolean).length;
      if (k > 0 && !stamps[n]) out[n] = k;
    }
    return out;
  }

  function saveProgress() {
    storeSet(PROGRESS_STORE, JSON.stringify({ last: active, seen: Object.keys(seen).map(Number), stamps: Object.keys(stamps).map(Number), steps: stepsWon(), tasks: taskState,
      daily: { date: daily.date, n: daily.n, tries: daily.tries, best: daily.best } }));
  }

  // Sends one sentence to the polite live region: island changes, lens changes, quest wins, revealed results.
  // text may be a list of sentences: each goes in as its own piece, so each is translated on its own.
  function say(text) {
    var parts = Array.isArray(text) ? text : [text];
    text = parts.join(' ');
    if (i18n.harvest) parts.forEach(tr);
    said.push(text);
    if (said.length > 30) said.shift();
    saidAt = clockNow();
    if (!ui.live) return;
    ui.live.textContent = '';
    clearTimeout(sayTimer);
    // emptied first, so a repeat is read again
    sayTimer = setTimeout(function () {
      if (parts.length === 1) ui.live.textContent = text;
      else parts.forEach(function (s) { ui.live.appendChild(el('span', '', s + ' ')); });
    }, 80);
  }

  // The name an island goes by in lens L: Explore may have a plainer one.
  function titleFor(n, L) {
    var def = defs[n];
    if (!def) return 'Island ' + n;
    return L === 'explore' && def.explore && def.explore.title ? String(def.explore.title) : String(def.title);
  }

  function onTour() { return lens === 'explore' && tourOn && tour.length > 1; }

  // The island that Next (dir 1) or Back (dir -1) leads to from n, or 0 at an end. On the tour, its next stop.
  function stepFrom(n, dir) {
    if (onTour()) {
      var i, hit = 0;
      if (dir > 0) { for (i = 0; i < tour.length; i++) if (tour[i] > n) { hit = tour[i]; break; } }
      else for (i = tour.length - 1; i >= 0; i--) if (tour[i] < n) { hit = tour[i]; break; }
      return hit;
    }
    var m = n + dir;
    return m >= 1 && m <= N ? m : 0;
  }

  function countIn(set, part, i) {
    var k = 0;
    for (var n = part.from; n <= partEnd(i); n++) if (set[n]) k++;
    return k;
  }

  function stampText(k) { return k + (k === 1 ? ' stamp' : ' stamps'); }

  // Visited marks and stamps, and the names the lens gives: on the dots, the part chips, the map and its counts.
  function syncSeen() {
    var total = 0, n;
    for (n = 1; n <= N; n++) {
      var on = !!seen[n], st = !!stamps[n];
      if (st) total++;
      if (dots[n]) {
        dots[n].classList.toggle('seen', on);
        dots[n].classList.toggle('stamped', st);
        dots[n].title = stationName(n);
        dots[n].setAttribute('aria-label', st ? trf('{0}, stamped', stationName(n)) : on ? trf('{0}, visited', stationName(n)) : stationName(n));
      }
      var row = mapRows[n];
      if (row && row._seen) {
        row._seen.hidden = !on && !st;
        row._seen.textContent = st ? '★ Stamped' : '✓ Visited';
        row._seen.classList.toggle('stamp', st);
        if (row._title) row._title.textContent = titleFor(n, lens);
      }
    }
    PW.parts.forEach(function (part, i) {
      var k = countIn(seen, part, i), q = countIn(stamps, part, i), m = partEnd(i) - part.from + 1;
      if (mapCounts[part.id]) mapCounts[part.id].textContent = trf(q ? '{0} of {1} visited · {2}' : '{0} of {1} visited', k, m, q ? stampText(q) : '');
      var chip = chips[part.id];
      if (chip) {
        var to = chipTarget(part, i);
        chip.title = trf(q ? 'Part {0}: {1} · {2} of {3} visited · {4}' : 'Part {0}: {1} · {2} of {3} visited', part.id, part.name, k, m, q ? stampText(q) : '');
        chip._words.textContent = trf(q ? 'Part {0}, {1}: {2} of {3} visited, {4}. Go to island {5}' : 'Part {0}, {1}: {2} of {3} visited. Go to island {5}',
          part.id, part.name, k, m, q ? stampText(q) : '', to);
        chip.classList.toggle('seen', k > 0);
        chip.classList.toggle('full', k === m);
      }
    });
    if (ui.mapStamps) { ui.mapStamps.textContent = stampText(total); ui.mapStamps.hidden = !total; }
    if (ui.welcomeStamps) {
      ui.welcomeStamps.textContent = 'You have ' + stampText(total) + '. Win an island\'s quest in Explore to stamp it.';
      ui.welcomeStamps.hidden = !total;
    }
  }

  function markSeen(n) {
    var fresh = !seen[n];
    seen[n] = true;
    saveProgress();
    if (fresh) { syncSeen(); titlesDirty = true; }
  }

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // A button that shows a number and a name and says a sentence: the sentence is its content, hidden from the
  // eye, and what the eye sees is hidden from the screen reader. (An aria-label that leaves out the visible
  // text fails WCAG 2.5.3.)
  function spoken(btn, text) {
    for (var i = 0; i < btn.children.length; i++) btn.children[i].setAttribute('aria-hidden', 'true');
    btn.appendChild(el('span', 'sr-only', text));
  }

  function decimals(step) {
    var s = String(step === undefined ? 1 : step);
    var i = s.indexOf('.');
    return i < 0 ? 0 : s.length - i - 1;
  }

  // The line under the bar. Overview: how to visit an island. First visit: how to look around, worded for the
  // device, until the first drag or control touch; after that it never shows again.
  function hintText() {
    if (overview) return coarse ? 'Tap an island to visit it' : 'Click an island to visit it';
    return coarse ? 'Drag to look around · Pinch to zoom' : 'Drag to look around · Scroll to zoom · ← → to move';
  }

  function showHint() {
    if (!ui.hint || !renderer) return;      // without a 3D view the line carries the error
    var ring = !overview && grips.hint ? grips.hint : '';       // a grip has just shown for the first time
    var on = overview || !hintDone || !!ring;
    if (on) ui.hint.textContent = ring || hintText();
    // Phone, a tab open for reading: only a strip of the scene is left, too thin for a prompt.
    ui.hint.classList.toggle('gone', !on || (!overview && narrow() && tab !== 'play' && !!ui.card && !ui.card.classList.contains('collapsed')));
    // Under the bar; on a phone while visiting, just above the card, clear of the demo in the middle of the view.
    // A phone on its side has the card beside the scene: the line then rests on the bottom edge.
    var low = narrow() && !overview && ui.card && ui.card.offsetHeight;
    var bottom = low ? (sideways() && !document.body.classList.contains('is-full') ? 0 : ui.card.offsetHeight) + 10 : 0;
    // Wide screen: on the bottom edge, between the card and the graph, away from the titles at the top of a scene.
    ui.hint.style.left = '';
    if (!overview && !narrow() && window.innerWidth > 900 && ui.card) {
      var x0 = ui.card.offsetLeft + ui.card.offsetWidth, x1 = ui.graph && !ui.graph.hidden ? ui.graph.offsetLeft : window.innerWidth;
      if (x1 - x0 > ui.hint.offsetWidth + 24) { bottom = 16; ui.hint.style.left = (x0 + x1) / 2 + 'px'; }
      else ui.hint.style.left = (x0 + window.innerWidth) / 2 + 'px';       // no room there: under the bar, clear of the card
    }
    ui.hint.style.top = bottom ? 'auto' : ((ui.bar && ui.bar.offsetHeight ? ui.bar.offsetHeight : 74) + 2) + 'px';
    ui.hint.style.bottom = bottom ? bottom + 'px' : 'auto';
  }

  function endHint() {
    if (hintDone) return;
    hintDone = true;
    storeSet(HINT_STORE, '1');
    showHint();
  }

  function stationName(n) {
    var def = defs[n];
    return def ? trf('Island {0}: {1}', n, titleFor(n, lens)) : 'Island ' + n;
  }

  // Trail strip. The numbered dots, the part chips and the tour switch are made once; renderStrip lays them out.
  function buildTrail() {
    if (!ui.dots) return;
    for (var n = 1; n <= N; n++) makeDot(n);
    PW.parts.forEach(function (part, i) {
      // A part chip carries its island numbers, so the row reads as one number line: 1 2 … 12 [13–18] [19–22] …
      // What a screen reader hears starts with what the eye sees: the numbers, then the part and its counts.
      var b = el('button', 'pchip', part.from + '–' + partEnd(i));
      b._words = el('span', 'sr-only');
      b.appendChild(b._words);
      b.type = 'button';
      b.addEventListener('click', function () { goTo(chipTarget(part, i)); });
      chips[part.id] = b;
    });
    ui.tourBtn = el('button', 'trail-switch');
    ui.tourBtn.type = 'button';
    ui.tourBtn.addEventListener('click', function () { setTour(!tourOn); });
    stripKey = '';
  }

  // Where a part's chip leads: the first island of the part not yet visited, or its first island.
  function chipTarget(part, i) {
    for (var n = part.from; n <= partEnd(i); n++) if (exists(n) && !seen[n]) return n;
    return part.from;
  }

  // Lays out the strip. Study and Expert: every dot, grouped by part under its name. Explore on the short tour:
  // the tour's stops (and the island being visited, if it is not one). Explore over all the islands: the current
  // part's name and dots, and the other parts as numbered chips, so the strip fits a laptop without scrolling.
  function renderStrip() {
    var box0 = ui.dots;
    if (!box0) return;
    var mode = lens !== 'explore' ? 'full' : (onTour() ? 'tour' : 'part');
    var part = partOf(active), n, slim = narrow();
    // Study and Expert show every dot only where they all fit; else the same compact row as Explore.
    if (mode === 'full') {
      // A dot's width follows the text size (rem), and is 44 px at least under a finger.
      var rem = (parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      var dotW = (coarse ? Math.max(44, 28 * rem) : (slim ? 30 : 26) * rem) + 4;
      if (box0.clientWidth < N * dotW + PW.parts.length * 21 + 8) mode = 'part';
    }
    var off = mode === 'tour' && tour.indexOf(active) < 0;
    var hasSwitch = lens === 'explore' && tour.length > 1;
    if (ui.tourMenu) {
      ui.tourMenu.hidden = !hasSwitch;
      ui.tourMenu.textContent = mode === 'tour' ? 'See all ' + N : 'Short tour';
    }
    var key = mode + lens + (slim ? 's' : 'w') + (mode === 'part' ? ':' + part.id : (off ? ':' + active : ''));
    if (key !== stripKey) {
      stripKey = key;
      var focused = document.activeElement, had = !!focused && box0.contains(focused);
      box0.textContent = '';
      box0.setAttribute('data-mode', mode);
      partBoxes = {};
      if (mode === 'full') {
        PW.parts.forEach(function (q, i) {
          var box = el('div', 'trail-part');
          box.setAttribute('role', 'group');
          box.setAttribute('aria-label', trf('Part {0}: {1}', q.id, q.name));
          var name = el('span', 'trail-name', q.name);
          name.setAttribute('aria-hidden', 'true');
          box.appendChild(name);
          var row = el('div', 'trail-dots');
          for (var m = q.from; m <= partEnd(i); m++) if (dots[m]) row.appendChild(dots[m]);
          box.appendChild(row);
          box0.appendChild(box);
          partBoxes[q.id] = box;
        });
      } else {
        var one = el('div', 'trail-part one');
        one.setAttribute('role', 'group');
        one.setAttribute('aria-label', mode === 'tour' ? 'Short tour: ' + tour.length + ' islands' : trf('Part {0}: {1}', part.id, part.name));
        var head = el('div', 'trail-head');
        var label = el('span', 'trail-name', mode === 'tour' ? 'Short tour' : lens === 'explore' ? trf('All {0} · {1}', N, part.name) : part.name);
        label.setAttribute('aria-hidden', 'true');
        head.appendChild(label);
        // A phone has no head line: the bar stays low. The tour switch is in the Menu, and the card's first line
        // names the part.
        if (slim) head.hidden = true;
        if (hasSwitch && !slim) {
          ui.tourBtn.textContent = mode === 'tour' ? 'See all ' + N : 'Short tour';
          ui.tourBtn.setAttribute('aria-label', mode === 'tour'
            ? 'You are on the short tour. See all ' + N + ' islands'
            : 'You see all ' + N + ' islands. Follow the short tour of ' + tour.length);
          head.appendChild(ui.tourBtn);
        }
        one.appendChild(head);
        var line = el('div', 'trail-dots');
        if (mode === 'tour') {
          var stops = tour.slice();
          if (off) { stops.push(active); stops.sort(function (a, b) { return a - b; }); }
          stops.forEach(function (m) { if (dots[m]) line.appendChild(dots[m]); });
        } else {
          PW.parts.forEach(function (q, i) {
            if (q !== part) { line.appendChild(chips[q.id]); return; }
            for (var m = q.from; m <= partEnd(i); m++) if (dots[m]) line.appendChild(dots[m]);
          });
        }
        one.appendChild(line);
        box0.appendChild(one);
        partBoxes[mode === 'tour' ? 'tour' : part.id] = one;
      }
      // Moving a button in the page drops its focus: give it back, or pass it to the island now current.
      if (had) {
        var to = box0.contains(focused) ? focused : dots[active];
        if (to && to.focus) { try { to.focus({ preventScroll: true }); } catch (e) { to.focus(); } }
      }
    }
    for (n = 1; n <= N; n++) if (dots[n]) dots[n].classList.toggle('guest', off && n === active);
    Object.keys(partBoxes).forEach(function (id) {
      partBoxes[id].classList.toggle('here', !overview && (mode !== 'full' || String(part.id) === id));
    });
    trailEdges();
  }

  function setTour(on) {
    tourOn = !!on;
    storeSet(TOUR_STORE, tourOn ? '1' : '0');
    renderCard();
    say(onTour() ? 'Short tour: ' + tour.length + ' islands.' : 'All ' + N + ' islands.');
  }

  function makeDot(n) {
    var b = el('button', 'dot' + (exists(n) ? '' : ' coming'), String(n));
    b.type = 'button';
    b.title = stationName(n);
    b.setAttribute('aria-label', stationName(n));
    b.addEventListener('click', function () { goTo(n); });
    // Pointing at a dot, or tabbing to it, lights up that island's threads.
    b.addEventListener('mouseenter', function () { setHover(n); });
    b.addEventListener('mouseleave', function () { setHover(0); });
    b.addEventListener('focus', function () { setHover(n); });
    b.addEventListener('blur', function () { setHover(0); });
    dots[n] = b;
    return b;
  }

  // Fades the ends of the strip where more steps lie beyond its box.
  function trailEdges() {
    var s = ui.dots;
    if (!s || !s.classList) return;
    var max = s.scrollWidth - s.clientWidth;
    s.classList.toggle('more-left', s.scrollLeft > 2);
    s.classList.toggle('more-right', s.scrollLeft < max - 2);
  }

  // Scrolls only the strip itself, never the page.
  function showActiveDot() {
    var s = ui.dots, d = dots[active];
    if (!s || !d || !d.getBoundingClientRect) return;
    var sr = s.getBoundingClientRect(), dr = d.getBoundingClientRect();
    if (!dr.width) return;                  // the island's dot is not in the strip now
    var left = s.scrollLeft + (dr.left + dr.width / 2) - (sr.left + sr.width / 2);
    // A long way (the page opening on a late step, a jump across parts): go there at once, do not roll past 30 dots.
    var far = Math.abs(left - s.scrollLeft) > 2 * sr.width;
    try { s.scrollTo({ left: left, behavior: reduce || far ? 'auto' : 'smooth' }); } catch (e) { s.scrollLeft = left; }
    trailEdges();
  }

  function buildMap() {
    var box = ui.mapList;
    if (!box) return;
    box.textContent = '';
    PW.parts.forEach(function (part, i) {
      var sec = el('section', 'map-part');
      var h = el('h3', 'map-part-name');
      h.appendChild(el('span', 'map-part-id', 'Part ' + part.id));
      h.appendChild(el('span', 'map-part-title', part.name));
      mapCounts[part.id] = el('span', 'map-part-range');
      h.appendChild(mapCounts[part.id]);
      sec.appendChild(h);
      for (var n = part.from; n <= partEnd(i); n++) sec.appendChild(mapRow(n));
      box.appendChild(sec);
    });
    syncSeen();
  }

  function mapRow(n) {
    var def = defs[n];
    var b = el('button', 'map-row' + (exists(n) ? '' : ' coming'));
    b.type = 'button';
    b.style.setProperty('--row', css(PW.levelColor(n)));
    b.appendChild(el('span', 'map-n', String(n)));
    var main = el('span', 'map-main');
    var head = el('span', 'map-line');
    b._title = el('span', 'map-title', titleFor(n, lens));
    head.appendChild(b._title);
    if (!exists(n)) head.appendChild(el('span', 'chip map-chip', 'coming'));
    b._seen = el('span', 'map-seen', '✓ Visited');
    b._seen.hidden = true;
    head.appendChild(b._seen);
    main.appendChild(head);
    if (def && def.tagline) main.appendChild(el('span', 'map-tag', def.tagline));
    b.appendChild(main);
    b.addEventListener('click', function () { setMap(false); goTo(n); });
    mapRows[n] = b;
    return b;
  }

  var mapView = 'map';        // what the drawer shows: the trail map or the visitor's log
  function setMapView(view, part) {
    mapView = view === 'log' ? 'log' : 'map';
    if (ui.mapList) ui.mapList.hidden = mapView !== 'map';
    if (ui.logList) ui.logList.hidden = mapView !== 'log';
    if (ui.map) ui.map.classList.toggle('log-view', mapView === 'log');
    if (ui.mapTitle) ui.mapTitle.textContent = mapView === 'log' ? 'Your log' : 'Trail map';
    list(ui.mapViews).forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mapview') === mapView ? 'true' : 'false'); });
    if (mapView === 'log') buildLog(part || 0);
  }

  function setMap(on, view, part) {
    mapOpen = !!on;
    if (!ui.map) return;
    if (mapOpen) setMapView(view || 'map', part);
    if (ui.btnLog) ui.btnLog.setAttribute('aria-expanded', mapOpen && mapView === 'log' ? 'true' : 'false');
    ui.map.classList.toggle('open', mapOpen);
    try { ui.map.inert = !mapOpen; } catch (e) { /* older browsers: visibility:hidden already blocks focus */ }
    if (ui.scrim) ui.scrim.hidden = !mapOpen;
    if (ui.btnMap) ui.btnMap.setAttribute('aria-expanded', mapOpen && mapView === 'map' ? 'true' : 'false');
    if (mapOpen && mapView === 'log') {
      if (ui.mapClose) { try { ui.mapClose.focus({ preventScroll: true }); } catch (e0) { ui.mapClose.focus(); } }
    } else if (mapOpen) {
      var row = mapRows[active], box = ui.mapList;
      if (row && box && row.getBoundingClientRect) {
        var rr = row.getBoundingClientRect(), br = box.getBoundingClientRect();
        box.scrollTop += (rr.top + rr.height / 2) - (br.top + br.height / 2);
      }
      var to = row || ui.mapClose;
      if (to && to.focus) { try { to.focus({ preventScroll: true }); } catch (e) { to.focus(); } }
    } else if (ui.btnMap && ui.map.contains(document.activeElement)) {
      ui.btnMap.focus();
    }
  }

  // The first use of any control: ends the first-visit prompt, and in Explore brings in "What you saw".
  function touchControl() {
    endHint();
    controlMoved();
    syncSweep();
    if (touched[active]) return;
    touched[active] = true;
    var first = ui.controls && ui.controls.querySelector('.pulse');
    if (first) first.classList.remove('pulse');
    syncSaw();
    renderQuest();
  }

  // Explore: the island's text appears once the visitor has played, under "What you saw".
  function syncSaw() {
    var def = defs[active];
    var text = def ? String((def.explore && def.explore.text) || def.text || '') : '';
    var on = effLens() === 'explore' && !!touched[active] && !!text;
    if (ui.saw) ui.saw.hidden = !on;
    if (ui.sawText && on && ui.sawText.textContent !== text) ui.sawText.textContent = text;
    syncMet();
    syncOpen();
    syncTools();
  }

  // Explore: once the visitor has played, one line back to an island already visited that this one builds on.
  // The closest kinds of link come first: the same mathematics, then a limit, an analogy, a contrast.
  var MET_ORDER = ['same mathematics', 'limit', 'analogy', 'contrast', 'builds on', ''];
  var metFor = '';
  function syncMet() {
    var box = ui.met;
    if (!box) return;
    var Lk = linksOf[active], best = null, rank = 99;
    if (effLens() === 'explore' && touched[active] && Lk) {
      Lk.back.forEach(function (t) {
        if (!seen[t.from] || !t.why) return;
        var r = MET_ORDER.indexOf(t.kind);
        if (r < 0) r = MET_ORDER.length;
        if (r < rank || (r === rank && best && t.from > best.from)) { rank = r; best = t; }
      });
    }
    var key = best ? active + ':' + best.from : '';
    box.hidden = !best;
    if (key === metFor) return;
    metFor = key;
    if (ui.metBody) {
      ui.metBody.textContent = '';
      if (best) {
        ui.metBody.appendChild(linkChip(best, best.from, false));
        ui.metBody.appendChild(el('span', 'met-why', best.why));
      }
    }
  }

  // "Still open": what this island's model cannot explain yet, and the island that takes it up. Study and Expert
  // show it from the start; Explore once the quest is won (or, without a quest, once the visitor has played).
  var openFor = '';
  function syncOpen() {
    var box = ui.open;
    if (!box) return;
    var def = defs[active], text = def && def.notYet ? String(def.notYet) : '';
    var on = !!text;
    if (on && effLens() === 'explore') {
      var q = questOf(active);
      on = q ? q.st.won.indexOf(false) < 0 : !!touched[active];
    }
    box.hidden = !on;
    var at = on ? Math.round(Number(def.notYetAt)) : 0;
    if (!(at > active && at <= N && exists(at))) at = 0;
    var key = on ? active + ':' + at : '';
    if (key === openFor) return;
    openFor = key;
    if (ui.openText) ui.openText.textContent = on ? text : '';
    if (ui.openGo) {
      ui.openGo.hidden = !at;
      ui.openGo.textContent = '';
      if (at) {
        ui.openGo.appendChild(el('span', 'open-go-n', String(at)));
        ui.openGo.appendChild(el('span', '', titleFor(at, effLens())));
        spoken(ui.openGo, trf('Go to {0}', stationName(at)));
        ui.openGo.onclick = function () { goTo(at); };
      }
    }
  }

  // Expert: the range a typed value may take. hardMin and hardMax widen the slider's own range, never narrow it.
  function hardRange(c) {
    var lo = Number(c.min), hi = Number(c.max), a = Number(c.hardMin), b = Number(c.hardMax);
    if (c.hardMin !== undefined && isFinite(a)) lo = Math.min(lo, a);
    if (c.hardMax !== undefined && isFinite(b)) hi = Math.max(hi, b);
    return [lo, hi];
  }

  function numText(v) { return String(Number(Number(v).toPrecision(12))); }

  // The value control c takes from a typed or pasted v, or undefined if it cannot take it.
  function typedValue(c, v) {
    if (c.type === 'button') return undefined;
    if (c.type === 'toggle') return typeof v === 'boolean' ? v : undefined;
    if (c.type === 'select') return startValue(c, v);
    if (typeof v === 'string') v = parseFloat(v.replace(',', '.'));
    if (typeof v !== 'number' || !isFinite(v)) return undefined;
    var r = hardRange(c);
    return isFinite(r[0]) && isFinite(r[1]) ? clamp(v, r[0], r[1]) : v;
  }

  // The controls the lens shows: those of the current mode (see whenOk), up to the lens's level. A hidden control
  // keeps its value: params hold every key.
  function buildControls(def, L) {
    var box = ui.controls;
    if (!box) return;
    box.textContent = '';
    if (!def) return;
    var p = params[def.n];
    var top = L === 'explore' ? 1 : (L === 'study' ? 2 : 3), pulsed = false;
    // A control that others wait on (a mode select) redraws the set when it changes, and keeps the focus.
    function changed(c, id) {
      touchControl();
      taskControlMoved(c);
      if (!steersOthers(def, c.key)) return;
      buildControls(def, effLens());
      var again = document.getElementById(id);
      if (again && again.focus) { try { again.focus({ preventScroll: true }); } catch (e) { again.focus(); } }
    }
    modeControls(def, p).forEach(function (mc) {
      var c = mc.c;
      if (mc.lvl > top) return;
      var id = 'ctl-' + def.n + '-' + c.key;
      var name = L === 'explore' && c.plain ? String(c.plain) : c.label;
      var row = el('div', 'ctl');
      row.setAttribute('data-lvl', mc.lvl);     // the phone's hidden card keeps the level-1 rows (index.html)
      // Before the first touch, Explore draws the eye to the first thing to move or press: a slider or a button.
      if (L === 'explore' && !pulsed && !touched[def.n] && !reduce && c.type !== 'select' && c.type !== 'toggle') {
        row.classList.add('pulse');
        pulsed = true;
      }
      if (c.type === 'toggle') {
        var lab = el('label', 'ctl-toggle');
        var box2 = document.createElement('input');
        box2.id = id;
        box2.type = 'checkbox';
        box2.checked = !!p[c.key];
        box2.addEventListener('change', function () { p[c.key] = box2.checked; changed(c, id); });
        lab.appendChild(box2);
        lab.appendChild(el('span', '', name));
        row.appendChild(lab);
      } else if (c.type === 'select') {
        row.className += ' ctl-select';
        var sl = el('label', '', name);
        sl.htmlFor = id;
        var sel = document.createElement('select');
        sel.id = id;
        var opts = optionList(c);
        opts.forEach(function (o, i) {
          var op = document.createElement('option');
          op.value = String(o.value);
          op.textContent = o.label;
          sel.appendChild(op);
          if (o.value === p[c.key]) sel.selectedIndex = i;
        });
        // The option objects keep the value's type: a number stays a number.
        sel.addEventListener('change', function () {
          var o = opts[sel.selectedIndex];
          if (o) p[c.key] = o.value;
          changed(c, id);
        });
        row.appendChild(sl);
        row.appendChild(sel);
      } else if (c.type === 'button') {
        var btn = el('button', 'btn ctl-btn', name);
        btn.type = 'button';
        btn.id = id;
        // The task hears of the press first: a score reads the number on show before the press changes anything.
        btn.addEventListener('click', function () { taskControlMoved(c); p[c.key] = (Number(p[c.key]) || 0) + 1; touchControl(); });
        row.appendChild(btn);
      } else {
        var d = decimals(c.step);
        var unit = c.unit ? (c.unit === '°' ? '°' : ' ' + c.unit) : '';
        var head = el('div', 'ctl-head');
        var label = el('label', '', name);
        label.htmlFor = id;
        var out = el('output', '', '');
        out.htmlFor = id;
        out.setAttribute('aria-hidden', 'true');      // the slider itself carries the value, as aria-valuetext
        head.appendChild(label);
        var input = document.createElement('input');
        input.id = id;
        input.type = 'range';
        input.min = c.min; input.max = c.max; input.step = c.step === undefined ? 1 : c.step;
        // Expert: a number field beside the slider takes any value in the control's hard range, with no rounding
        // to the slider's step. A value beyond the slider parks the thumb at the nearer end and says so.
        var num = null, note = null;
        if (L === 'expert') {
          var typed = el('span', 'ctl-typed');
          num = document.createElement('input');
          num.type = 'text';
          num.id = id + '-num';
          num.className = 'num';
          num.inputMode = 'decimal';
          num.autocomplete = 'off';
          num.spellcheck = false;
          num.setAttribute('aria-label', c.unit ? trf('{0}, typed value in {1}', name, c.unit) : trf('{0}, typed value', name));
          typed.appendChild(num);
          if (c.unit) typed.appendChild(el('span', '', c.unit));
          head.appendChild(typed);
          note = el('p', 'ctl-note', 'outside the tuned range');
          note.id = id + '-note';
          num.setAttribute('aria-describedby', note.id);
        } else head.appendChild(out);
        // Shows the station's value everywhere it is shown: thumb, text, number field, the note.
        var show = function () {
          var v = Number(p[c.key]), off = v < Number(c.min) || v > Number(c.max);
          input.value = v;
          var same = Math.abs(v - Number(v.toFixed(d))) < 1e-9;
          out.textContent = (same ? v.toFixed(d) : numText(v)) + unit;
          input.setAttribute('aria-valuetext', off ? trf('{0}, outside the tuned range', out.textContent) : out.textContent);
          row.classList.toggle('outside', off);
          if (num) num.value = numText(v);
          if (note) note.hidden = !off;
          less.disabled = v <= Number(c.min);
          more.disabled = v >= Number(c.max);
        };
        // One step down and one step up, beside the slider: a way to set a value without dragging (and finer than
        // a thumb). A press moves the slider itself and tells it so, exactly as a hand on it would. The keyboard
        // has the arrow keys on the slider, so the two buttons are not Tab stops.
        var stepper = function (dir, sign) {
          var b = el('button', 'step-btn', sign);
          b.type = 'button';
          b.tabIndex = -1;
          b.setAttribute('aria-label', dir < 0 ? trf('{0}: one step down', name) : trf('{0}: one step up', name));
          b.addEventListener('click', function () {
            var before = input.value;
            try { if (dir < 0) input.stepDown(); else input.stepUp(); } catch (e) { return; }
            if (input.value !== before) input.dispatchEvent(new Event('input', { bubbles: true }));
          });
          return b;
        };
        var less = stepper(-1, '−'), more = stepper(1, '+');
        var range = el('div', 'ctl-range');
        range.appendChild(less);
        range.appendChild(input);
        range.appendChild(more);
        input.addEventListener('input', function () {
          var v = parseFloat(input.value);
          if (!isFinite(v)) return;
          p[c.key] = v;
          show();
          touchControl();
          taskControlMoved();
        });
        if (num) {
          var take = function () {
            var v = typedValue(c, num.value);
            if (v !== undefined && Math.abs(v - p[c.key]) > 1e-12 * Math.max(1, Math.abs(v))) { p[c.key] = v; touchControl(); taskControlMoved(); }
            show();
          };
          num.addEventListener('blur', take);
          num.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { take(); e.preventDefault(); }
            else if (e.key === 'Escape') num.value = numText(p[c.key]);     // the page's Escape then leaves the field
          });
        }
        row.appendChild(head);
        row.appendChild(range);
        if (note) row.appendChild(note);
        show();
      }
      box.appendChild(row);
    });
    syncHands();      // the Tilt and Sound rows live among the controls
  }

  // ---- maths

  var mjChain = null, mjQueue = [], mjTimer = 0;

  function mjReady() { return !!(window.MathJax && typeof window.MathJax.typesetPromise === 'function'); }

  // MathJax is asked for the first time something needs typesetting: a visit that shows no equation never loads it.
  var mjAsked = false;
  var MATHJAX = 'vendor/mathjax/tex-svg.js';
  function loadMath() {
    if (mjAsked || mjReady()) return;
    mjAsked = true;
    if (document.querySelector('script[src*="tex-svg"]')) return;     // the page brought its own
    var sc = document.createElement('script');
    sc.src = MATHJAX;
    sc.async = true;
    document.head.appendChild(sc);
  }

  // Typesets the TeX inside node. If MathJax has not loaded yet, asks for it and waits; if it never loads, the raw TeX stays.
  function typeset(node) {
    if (!node) return;
    langMath(node);      // the text goes into the language on show before MathJax cuts it up round the maths
    if (!mjReady()) {
      loadMath();
      if (mjQueue.indexOf(node) < 0) mjQueue.push(node);
      if (!mjTimer) {
        var tries = 0;
        mjTimer = setInterval(function () {
          tries++;
          if (mjReady()) {
            clearInterval(mjTimer); mjTimer = 0;
            var q = mjQueue; mjQueue = [];
            q.forEach(typeset);
          } else if (tries >= 150) {
            clearInterval(mjTimer); mjTimer = 0; mjQueue = [];
          }
        }, 200);
      }
      return;
    }
    var MJ = window.MathJax;
    var before = mjChain || (MJ.startup && MJ.startup.promise) || Promise.resolve();
    mjChain = before.then(function () { return MJ.typesetPromise([node]); })
      .then(function () {
        return fitEqs(node);
      })
      ['catch'](function (e) { console.warn('[Science Trail] the maths did not render', e); });
  }

  // ---- display equations that fit their box
  //
  // An equation is written as one line of TeX, often several statements with \qquad between them. Each statement is
  // its own piece and the pieces wrap in the box like words (CSS). A piece still too wide is broken over lines:
  // first between its clauses, then before its = and ≈ signs, then before its + and − signs. What remains too wide
  // is drawn smaller, down to EQ_MIN; only past that does it scroll sideways, with a faded edge that says so.
  var EQ_MIN = 0.72;
  var TEX_TOKEN = /\\[a-zA-Z]+|\\.|[\s\S]/g;
  var EQ_ARROWS = /^\\(Rightarrow|Longrightarrow|Longleftrightarrow|iff|quad)$/;
  var EQ_RELS = /^(=|<|>|\\(approx|simeq|sim|le|ge|lesssim|gtrsim|propto|equiv|to|longrightarrow|rightarrow|xrightarrow|ll|gg|in))$/;
  var EQ_SUMS = /^(\+|-|\\pm)$/;

  // Calls at(token, index in tex) for every token that stands outside braces, brackets, \left…\right and environments.
  function texTop(tex, at) {
    var m, d = 0, prev = '';
    TEX_TOKEN.lastIndex = 0;
    while ((m = TEX_TOKEN.exec(tex))) {
      var t = m[0], sized = /^\\(left|right)$/.test(prev);
      if (t === '}' || t === '\\right' || t === '\\end' || (!sized && (t === ')' || t === ']'))) d--;
      else if (d === 0) at(t, m.index, prev);
      if (t === '{' || t === '\\left' || t === '\\begin' || (!sized && (t === '(' || t === '['))) d++;
      if (/\S/.test(t)) prev = t;
    }
    return d === 0;
  }
  // The tex cut before every token that test accepts; null if there is nothing to cut or the brackets do not pair.
  function texCut(tex, test, first) {
    var cuts = [0], seenOne = !first;
    var ok = texTop(tex, function (t, i, before) {
      if (!test.test(t) || (test === EQ_SUMS && (EQ_RELS.test(before) || EQ_SUMS.test(before))) || !tex.slice(cuts[cuts.length - 1], i).trim()) return;
      if (seenOne) cuts.push(i); else seenOne = true;
    });
    if (!ok || cuts.length < 2) return null;
    return cuts.map(function (c, i) { return tex.slice(c, cuts[i + 1]).trim(); }).filter(Boolean);
  }
  // The statements of an equation, one per piece. An arrow between two of them goes with the second.
  function eqPieces(tex) {
    var parts = texCut(tex, /^\\qquad$/) || [tex], out = [], lead = '';
    parts.forEach(function (p) {
      p = p.replace(/^(\\qquad\s*)+/, '').replace(/^(\\quad\s*)+/, '').trim();
      if (!p) return;
      if (/^(\\[;,: ]|\s)*\\(Longrightarrow|Rightarrow|iff|to)(\\[;,: ]|\s)*$/.test(p)) { lead = p + '\\; '; return; }
      out.push(lead + p);
      lead = '';
    });
    return out.length ? out : [tex];
  }
  function eqBox(cls, tex) {
    var box = el('div', cls);
    // Display maths as plain text nodes: readable as raw TeX until MathJax replaces it.
    eqPieces(String(tex).trim()).forEach(function (p) {
      var e = el('div', 'eq-piece', '\\[ ' + p + ' \\]');
      e._tex = p;
      box.appendChild(e);
    });
    return box;
  }
  // Ways to break one statement over lines, mildest first.
  function eqBreaks(tex) {
    var out = [], pad = '\\\\[5pt] ';
    function lines(list, lead) { return '\\begin{aligned} & ' + list.join(pad + '& ' + lead) + ' \\end{aligned}'; }
    var env = /^\\begin\{aligned\}([\s\S]*)\\end\{aligned\}$/.exec(tex);
    if (env) {
      // Two equations side by side in each row of the author's own table: one below the other instead.
      var rows = [];
      env[1].split(/\\\\(?:\[[^\]]*\])?/).forEach(function (row) {
        var cells = row.split('&');
        for (var i = 0; i < cells.length; i += 2) {
          var l = cells[i].trim(), rr = (cells[i + 1] || '').trim();
          if (l || rr) rows.push(l + ' & ' + rr.replace(/,$/, ''));
        }
      });
      if (env[1].indexOf('\\begin') < 0) out.push('\\begin{aligned} ' + rows.join(' ' + pad) + ' \\end{aligned}');
      return out;
    }
    var clauses = texCut(tex, EQ_ARROWS);
    if (clauses) {
      clauses = clauses.map(function (c) { return c.replace(/^(\\quad\s*)+/, '').trim(); }).filter(Boolean);
      // An arrow that ends one clause starts the next one.
      for (var i = clauses.length - 2; i >= 0; i--) {
        if (/^\\(Longrightarrow|Rightarrow|Longleftrightarrow|iff|xrightarrow\{[^{}]*\})(\\[;,: ]|\s)*$/.test(clauses[i])) clauses.splice(i, 2, clauses[i] + '\\; ' + clauses[i + 1]);
      }
      if (clauses.length > 1) out.push(lines(clauses, ''));
    }
    var both = (clauses && clauses.length > 1 ? clauses : [tex]);
    function deeper(test, first, lead) {
      var all = [], hit = false;
      both.forEach(function (c) {
        var p = texCut(c, test, first);
        if (p) { hit = true; p.forEach(function (x, k) { all.push((k ? lead : '') + x); }); } else all.push(c);
      });
      if (hit) { both = all; out.push(lines(all, '')); }
    }
    // The first relation stays on the first line with what it defines.
    deeper(EQ_RELS, true, '\\quad ');
    deeper(EQ_SUMS, false, '\\qquad {} ');
    return out;
  }
  function eqWidth(tex) {
    var svg = window.MathJax.tex2svg(tex, { display: true }).querySelector('svg');
    if (!svg || svg.querySelector('[data-mml-node="merror"]')) return Infinity;
    return parseFloat(svg.getAttribute('width')) || Infinity;          // ex
  }
  function fitEqs(node) {
    var pieces = node.querySelectorAll ? node.querySelectorAll('.eq-piece') : [], again = [], i;
    function settle(e) {
      var m = e.querySelector('mjx-container'), room = e.parentNode.clientWidth - 24;
      if (!m || room <= 0) return;
      m.style.fontSize = '';
      var svg = m.querySelector('svg'), w = svg ? svg.getBoundingClientRect().width : 0;
      if (w > room) m.style.fontSize = Math.max(EQ_MIN, Math.floor(room / w * 100) / 100) * 100 + '%';
      // Still wider: it scrolls sideways, and the keyboard must be able to reach it (the MathJax menu, which used to
      // make every formula a tab stop, is off).
      var cut = !!svg && svg.getBoundingClientRect().width > room + 1;
      e.classList.toggle('cut', cut);
      if (cut) e.tabIndex = 0; else e.removeAttribute('tabindex');
    }
    for (i = 0; i < pieces.length; i++) {
      var e = pieces[i], room = e.parentNode.clientWidth - 24, svg = e.querySelector('mjx-container svg');
      if (!svg || room <= 0 || !e._tex) continue;
      e._room = room;
      var ex = parseFloat(svg.getAttribute('width')), px = svg.getBoundingClientRect().width;
      var m0 = svg.parentNode, scale = m0.style.fontSize ? parseFloat(m0.style.fontSize) / 100 : 1;
      if (!(ex > 0) || !(px > 0)) continue;
      var perEx = px / ex / scale, best = null, bestW = ex;
      if (ex * perEx * 0.9 > room) {                 // a tenth too wide is only drawn smaller
        var ways = eqBreaks(e._tex);
        for (var k = 0; k < ways.length; k++) {
          var w = eqWidth(ways[k]);
          if (w < bestW - 0.5) { best = ways[k]; bestW = w; }
          if (w * perEx * 0.9 <= room) break;
        }
      }
      if (best) {
        window.MathJax.typesetClear([e]);
        e.textContent = '\\[ ' + best + ' \\]';
        again.push(e);
      } else settle(e);
    }
    if (!again.length) return;
    return window.MathJax.typesetPromise(again).then(function () { again.forEach(settle); });
  }
  // The box has another width (a turned phone, a resized window) or shows for the first time: fit the equations again.
  function refitEqs(node) {
    if (!node || !mjReady()) return;
    var stale = [].filter.call(node.querySelectorAll('.eq-piece'), function (e) {
      var room = e.parentNode.clientWidth - 24;
      return e._tex && room > 0 && Math.abs((e._room || 0) - room) > 2 && e.querySelector('mjx-container');
    });
    if (!stale.length) return;
    mjChain = (mjChain || Promise.resolve()).then(function () {
      window.MathJax.typesetClear(stale);
      stale.forEach(function (e) { e.textContent = '\\[ ' + e._tex + ' \\]'; });
      return window.MathJax.typesetPromise(stale);
    }).then(function () { return fitEqs(node); })
      ['catch'](function (e) { console.warn('[Science Trail] the maths did not fit', e); });
  }

  function clearMath(node) {
    if (node && node.removeAttribute) node.removeAttribute('data-math');
    try { if (window.MathJax && typeof window.MathJax.typesetClear === 'function') window.MathJax.typesetClear([node]); }
    catch (e) { /* nothing to clear */ }
  }

  // ---- tabs

  function tabAvailable(name) {
    if (name === 'play') return true;
    if (effLens() === 'explore') return false;      // Explore has no tabs
    var def = defs[active], d = def && def.deep;
    if (!d || typeof d !== 'object') return false;
    if (name === 'hood') return effLens() === 'expert' && hoodParts(d.hood).length > 0;     // Expert only
    if (name === 'try') return list(d.tryIt).length > 0;
    return list(d.eqs).length + list(d.derive).length + list(d.facts).length + list(d.refs).length > 0;
  }

  // The parts of an island's `deep.hood` that have something in them: [[heading, [strings], key]].
  function hoodParts(h) {
    if (!h || typeof h !== 'object') return [];
    var out = [];
    HOOD.forEach(function (k) {
      var v = h[k[0]];
      var items = (Array.isArray(v) ? v : [v]).filter(function (x) { return typeof x === 'string' && x.trim(); });
      if (items.length) out.push([k[1], items, k[0]]);
    });
    return out;
  }

  // Expert's fourth tab: what the code does, as the island's author wrote it down.
  function renderHood() {
    var box = ui.pane.hood, key = String(active);
    if (!box || hoodFor === key) return;
    hoodFor = key;
    clearMath(box);
    box.textContent = '';
    var def = defs[active];
    hoodParts(def && def.deep && def.deep.hood).forEach(function (part) {
      var sec = deepSection(box, part[0]);
      if (part[2] === 'primary') textList(sec, 'ul', 'refs', part[1]);
      else part[1].forEach(function (t) { sec.appendChild(el('p', 'hood-p', t)); });
    });
    typeset(box);
  }

  function deepSection(parent, title) {
    var s = el('section', 'deep-sec');
    s.appendChild(el('h2', '', title));
    parent.appendChild(s);
    return s;
  }

  // ---- Theory in four steps (def.deep.ladder): in words, with the visitor's numbers, the working law, the full theory
  // Study opens the first step and each step ends on a button to the next; Expert has them all open.
  var rungs = { n: 0, open: {}, numbers: null, text: '' };

  function ladderOf(def) {
    var l = def && def.deep && def.deep.ladder;
    return l && typeof l === 'object' && list(l.words).length && typeof l.numbers === 'function' && l.law && l.law.tex ? l : null;
  }

  function rung(box, k, title, L, next) {
    var d = el('details', 'rung'), s = el('summary');
    s.appendChild(el('span', 'rung-n', String(k)));
    s.appendChild(el('span', '', title));
    d.appendChild(s);
    var body = el('div', 'rung-body');
    d.appendChild(body);
    d.open = L === 'expert' || (rungs.open[k] === undefined ? k === 1 : rungs.open[k]);
    d.addEventListener('toggle', function () {
      if (L !== 'expert') rungs.open[k] = d.open;
      if (d.open) refitEqs(d);          // a closed step has no width to fit its equations to
    });
    if (next && L !== 'expert') {
      var b = el('button', 'btn rung-next', trf('Next: {0}', next));
      b.type = 'button';
      b.addEventListener('click', function () {
        var to = d.nextElementSibling;
        if (!to) return;
        to.open = true;
        var head = to.querySelector('summary');
        head.focus({ preventScroll: true });
        if (ui.scroll) ui.scroll.scrollTop += head.getBoundingClientRect().top - ui.scroll.getBoundingClientRect().top - (ui.tabs ? ui.tabs.offsetHeight : 0) - 8;
      });
      d._next = b;
    }
    box.appendChild(d);
    return d;
  }

  function endRung(d) { if (d._next) d.lastChild.appendChild(d._next); }

  function renderLadder(box, l, L) {
    if (rungs.n !== active) { rungs.n = active; rungs.open = {}; }
    var a = rung(box, 1, 'In words', L, 'With your numbers');
    list(l.words).forEach(function (t) { a.lastChild.appendChild(el('p', '', String(t))); });
    endRung(a);
    var b = rung(box, 2, 'With your numbers', L, 'The working law');
    b.lastChild.appendChild(el('p', 'rung-tip', 'These follow the sliders on the Play tab.'));
    rungs.numbers = b.lastChild.appendChild(el('ol', 'steps'));
    rungs.text = '';
    drawNumbers();
    endRung(b);
    var c = rung(box, 3, 'The working law', L, 'The full theory');
    c.lastChild.appendChild(eqBox('eq-tex', l.law.tex));
    var ul = c.lastChild.appendChild(el('ul', 'letters'));
    list(l.law.letters).forEach(function (x) {
      var li = ul.appendChild(el('li')), t = el('b', '', String(x[0]));
      t.setAttribute('translate', 'no');
      li.appendChild(t);
      li.appendChild(el('span', '', String(x[1])));
    });
    list(l.law.use).forEach(function (t) { c.lastChild.appendChild(el('p', '', String(t))); });
    endRung(c);
    return rung(box, 4, 'The full theory', L).lastChild;
  }

  // Step 2 is worked with the values now on the controls; it is written again only when a line changes.
  function drawNumbers() {
    var def = defs[active], l = ladderOf(def), ol = rungs.numbers;
    if (!l || !ol || rungs.n !== active) return;
    var lines = list(safe(l, 'numbers', [params[active]])).map(String), key = lines.join('\n');
    if (key === rungs.text) return;
    rungs.text = key;
    while (ol.children.length > lines.length) ol.removeChild(ol.lastChild);
    lines.forEach(function (t, i) {
      if (!ol.children[i]) ol.appendChild(el('li', '', t));
      else ol.children[i].textContent = t;
    });
  }

  function textList(parent, tag, cls, items) {
    var ul = el(tag, cls);
    if (cls === 'refs') ul.setAttribute('translate', 'no');     // books and papers keep their own titles and language
    items.forEach(function (t) { ul.appendChild(el('li', '', String(t))); });
    parent.appendChild(ul);
  }

  function renderTheory() {
    var box = ui.pane.theory, L = effLens(), key = active + ':' + L;
    if (!box || theoryFor === key) return;
    theoryFor = key;
    clearMath(box);
    box.textContent = '';
    var def = defs[active], d = def && def.deep;
    if (!d) return;
    // The only place the island's level shows: it is the level of this tab, not of the island.
    var ladder = ladderOf(def), whole = box;
    if (ladder) box = renderLadder(whole, ladder, L);       // step 4 holds the equations and the derivation
    if (def.level) box.appendChild(el('p', 'theory-level', trf('Theory level: {0}', def.level)));
    var sec;
    if (list(d.eqs).length) {
      sec = deepSection(box, 'Key equations');
      list(d.eqs).forEach(function (e) {
        var tex = (e !== null && typeof e === 'object') ? e.tex : e;
        if (tex === undefined || tex === null) return;
        var w = el('div', 'eq');
        w.appendChild(eqBox('eq-tex', tex));
        if (e && e.note) w.appendChild(el('p', 'eq-note', String(e.note)));
        sec.appendChild(w);
      });
    }
    if (list(d.derive).length) textList(deepSection(box, 'How to get there'), 'ol', 'steps', list(d.derive));
    box = whole;
    if (list(d.facts).length) textList(deepSection(box, 'Out in the world'), 'ul', 'facts', list(d.facts));
    if (L !== 'expert') connectSection(box);        // Expert lists the reasons on the Play tab already
    if (list(d.refs).length) textList(deepSection(box, 'Read more'), 'ul', 'refs', list(d.refs));
    typeset(box);
  }

  function loadTicks() {
    try {
      var v = JSON.parse(window.localStorage.getItem(STORE) || '{}');
      if (v && typeof v === 'object') ticks = v;
    } catch (e) { ticks = {}; }
  }

  function saveTicks() {
    try { window.localStorage.setItem(STORE, JSON.stringify(ticks)); } catch (e) { /* no storage: ticks last until reload */ }
  }

  // A Try-it item reads "what to do. Expected: what happens and why."
  function splitTry(text) {
    var str = String(text), i = str.search(/\bExpected\s*:/);
    if (i < 0) return { todo: str.trim(), result: '' };
    return { todo: str.slice(0, i).trim(), result: str.slice(i).replace(/^Expected\s*:\s*/, '').trim() };
  }

  function tryId(n, i) { return 'try-' + n + '-' + i; }

  function expectedLine(cls, result) {
    var e = el('p', cls);
    e.appendChild(el('b', '', 'Expected: '));
    e.appendChild(document.createTextNode(result));
    return e;
  }

  // Study: what to do, with the result held back until the visitor has tried it. Expert: the result beside it.
  function renderTry() {
    var box = ui.pane['try'], L = effLens();
    if (L === 'study' && tasksOf(active)) L = 'expert';       // an island with checked tasks: the experiments are reading, results shown
    var key = active + ':' + L;
    if (!box || tryFor === key) return;
    tryFor = key;
    clearMath(box);
    box.textContent = '';
    var def = defs[active], items = def && def.deep ? list(def.deep.tryIt) : [];
    if (!items.length) return;
    box.appendChild(el('p', 'try-intro', L === 'expert'
      ? 'Small experiments, each with its expected result. Pick one to keep it in view while you play.'
      : 'Small experiments. Pick one, write down what you expect, try it on the island, then compare with the result.'));
    var ul = el('ul', 'try-list');
    items.forEach(function (text, i) {
      var part = splitTry(text);
      var li = el('li', 'try-item');
      li.appendChild(el('p', 'try-do', part.todo));
      if (L === 'expert' && part.result) li.appendChild(expectedLine('try-exp', part.result));
      var foot = el('div', 'try-foot');
      var b = el('button', 'btn small', 'Try this one');
      b.type = 'button';
      b.addEventListener('click', function () { pinTry(i); });
      foot.appendChild(b);
      if (ticks[tryId(def.n, i)]) foot.appendChild(el('span', 'try-done', '✓ Done'));
      li.appendChild(foot);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    typeset(box);
  }

  function tryDone(n, i) {
    if (ticks[tryId(n, i)]) return;
    ticks[tryId(n, i)] = 1;
    saveTicks();
    tryFor = '';
  }

  // Pins experiment i of the active island above the controls and shows the Play tab. One pin at a time.
  function pinTry(i) {
    pin = { n: active, i: i, shown: false, guess: '', judged: 0 };
    showTab('play');
    renderPin();
    if (!ui.pin || ui.pin.hidden) return;
    if (ui.scroll && ui.pin.getBoundingClientRect) {
      // Bring the box into view: from the top if it fits there, else right under the tab strip.
      ui.scroll.scrollTop = 0;
      var pr = ui.pin.getBoundingClientRect(), sr = ui.scroll.getBoundingClientRect();
      var tabsH = ui.tabs && !ui.tabs.hidden ? ui.tabs.offsetHeight : 0;
      if (pr.bottom > sr.bottom) ui.scroll.scrollTop = pr.top - sr.top - tabsH - 8;
    }
    try { ui.pin.focus({ preventScroll: true }); } catch (e) { ui.pin.focus(); }
  }

  function renderPin() {
    var box = ui.pin;
    if (!box) return;
    var L = effLens(), def = defs[active];
    var items = def && def.deep ? list(def.deep.tryIt) : [];
    var on = !!pin && pin.n === active && L !== 'explore' && pin.i < items.length;
    if (on && L === 'study' && tasksOf(active)) L = 'expert';   // the tasks do the checking: no written prediction, no self-judged tick
    box.hidden = !on;
    clearMath(box);
    box.textContent = '';
    if (!on) return;
    var part = splitTry(items[pin.i]);
    box.setAttribute('aria-label', 'Experiment to try');
    box.appendChild(el('span', 'pin-label', 'Try this'));
    box.appendChild(el('p', 'pin-do', part.todo));
    var open = pin.shown || L === 'expert' || !part.result;
    if (open) {
      // Expert reads the result beside the experiment. Study earns the tick by predicting and then judging the
      // prediction: looking at the result alone does not count.
      if (L === 'expert' || !part.result) tryDone(pin.n, pin.i);
      if (part.result) {
        if (pin.guess && L !== 'expert') {
          var mine = el('p', 'pin-mine');
          mine.appendChild(el('b', '', 'You predicted: '));
          var gs = el('span', '', pin.guess);
          gs.setAttribute('translate', 'no');
          mine.appendChild(gs);
          box.appendChild(mine);
        }
        box.appendChild(expectedLine('pin-result', part.result));
        if (pin.guess && L !== 'expert' && !pin.judged) {
          var jr = el('div', 'pin-judge');
          jr.appendChild(el('span', 'pin-judge-q', 'Was your prediction right?'));
          [['Yes', 1], ['Not quite', 2]].forEach(function (o) {
            var jb = el('button', 'btn small', o[0]);
            jb.type = 'button';
            jb.addEventListener('click', function () {
              pin.judged = o[1];
              tryDone(pin.n, pin.i);
              renderPin();
              try { box.focus({ preventScroll: true }); } catch (e) { box.focus(); }
            });
            jr.appendChild(jb);
          });
          box.appendChild(jr);
        } else if (pin.judged === 2) {
          box.appendChild(el('p', 'pin-note', 'Run it again and watch for the reason given above.'));
        }
      }
    } else {
      // Predict first: the visitor writes what they expect, then compares it with the result.
      var lab = el('label', 'pin-guess-label', 'What do you expect? Write it down first.');
      var guess = el('input', 'pin-guess');
      guess.type = 'text';
      guess.id = 'pin-guess';
      guess.autocomplete = 'off';
      guess.maxLength = 140;
      guess.value = pin.guess || '';
      guess.setAttribute('placeholder', 'Your prediction');
      lab.setAttribute('for', 'pin-guess');
      guess.addEventListener('input', function () { pin.guess = guess.value; });
      box.appendChild(lab);
      box.appendChild(guess);
      var rv = el('button', 'btn small', 'Reveal the result');
      rv.type = 'button';
      rv.addEventListener('click', function () {
        pin.guess = guess.value.trim();
        pin.shown = true;
        renderPin();
        // The button is gone: the box takes the focus, and the result is read out through the live region.
        try { box.focus({ preventScroll: true }); } catch (e) { box.focus(); }
        say(trf('Expected: {0}', part.result));
      });
      box.appendChild(rv);
    }
    var x = el('button', 'x-btn', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Unpin this experiment');
    x.addEventListener('click', function () {
      pin = null;
      renderPin();
      if (ui.tab['try'] && !ui.tab['try'].hidden) ui.tab['try'].focus();
    });
    box.appendChild(x);
    if (String(items[pin.i]).indexOf('\\(') >= 0) typeset(box);
  }

  function showTab(name, focus) {
    if (!tabAvailable(name)) name = 'play';
    var changed = name !== tab;
    if (changed) stopReading();
    tab = name;
    TABS.forEach(function (k) {
      var on = k === name;
      if (ui.tab[k]) {
        ui.tab[k].setAttribute('aria-selected', on ? 'true' : 'false');
        ui.tab[k].tabIndex = on ? 0 : -1;
      }
      if (ui.pane[k]) ui.pane[k].hidden = !on;
    });
    if (ui.card) {
      ui.card.classList.toggle('wide', name === 'theory' || name === 'hood');
      // Phone layout: a tab for reading gets most of the screen and a one-line head (index.html, .card.reading).
      ui.card.classList.toggle('reading', name !== 'play');
    }
    if (name === 'theory') renderTheory();
    else if (name === 'try') renderTry();
    else if (name === 'hood') renderHood();
    // If the tab strip is stuck to the top of the card, start the new tab at its beginning.
    if (changed && ui.scroll && ui.tabsMark) {
      var stuckAt = ui.tabsMark.offsetTop + ui.tabsMark.offsetHeight;
      if (narrow()) ui.scroll.scrollTop = 0;
      else if (ui.scroll.scrollTop > stuckAt) ui.scroll.scrollTop = stuckAt;
    }
    refitEqs(ui.pane[name]);
    if (changed) { showHint(); setTimeout(showHint, 300); }       // the card's width eases to its new value
    if (focus && ui.tab[name]) ui.tab[name].focus();
    graph.clock = 1;
  }

  function syncTabs() {
    var any = tabAvailable('theory') || tabAvailable('try');
    if (ui.tabs) ui.tabs.hidden = !any;
    TABS.forEach(function (k) { if (ui.tab[k]) ui.tab[k].hidden = !tabAvailable(k); });
    showTab(tab);
  }

  function setCollapsed(c) {
    if (!ui.card) return;
    ui.card.classList.toggle('collapsed', !!c);
    if (ui.hide) {
      ui.hide.textContent = c ? 'Show' : 'Hide';
      ui.hide.setAttribute('aria-label', c ? 'Show the card' : 'Hide the card');
      ui.hide.setAttribute('aria-expanded', c ? 'false' : 'true');
    }
    // Phone layout: the hidden card keeps the level-1 controls and the first readout row (the rules are in
    // index.html, on .card.collapsed), so they must start in view; the prompt line rests on the card's new top.
    if (narrow()) {
      if (ui.scroll) ui.scroll.scrollTop = 0;
      showHint();
    }
  }

  // ---- phone: the scene in full screen. The card folds to its first control; the bar goes (index.html, body.is-full).
  var full = false, fullWas = false, fullReal = false;
  function setFull(on) {
    on = !!on && narrow() && !overview;
    if (on === full) return;
    full = on;
    document.body.classList.toggle('is-full', full);
    var b = $('btn-full');
    if (b) {
      b.setAttribute('aria-pressed', full ? 'true' : 'false');
      b.setAttribute('aria-label', tr(full ? 'Leave full screen' : 'Scene in full screen'));
    }
    if (full) { fullWas = !!(ui.card && ui.card.classList.contains('collapsed')); setCollapsed(true); }
    else setCollapsed(fullWas);
    // Where the browser can also hide its own bars (not on an iPhone), ask for that too; a refusal changes nothing.
    try {
      var d = document, r = d.documentElement;
      if (full && r.requestFullscreen && !d.fullscreenElement) {
        var p = r.requestFullscreen({ navigationUI: 'hide' });
        fullReal = true;
        if (p && p.catch) p.catch(function () { fullReal = false; });
      }
      else if (!full && fullReal && d.fullscreenElement && d.exitFullscreen) { fullReal = false; d.exitFullscreen(); }
    } catch (e) { fullReal = false; }
    showHint();
  }

  // ---- graph panel

  function hasPanel(def) { return !!(def && def.panel && typeof def.panel.draw === 'function'); }

  // Desktop: floating panel, bottom right. Phone: the same element moves into the Play tab.
  function placeGraph() {
    if (!ui.graph || !ui.graphSlot || !graph.home) return;
    var inl = narrow();
    if (inl && ui.graph.parentNode !== ui.graphSlot) {
      ui.graphSlot.appendChild(ui.graph);
      ui.graph.classList.add('inline');
    } else if (!inl && ui.graph.parentNode === ui.graphSlot) {
      graph.home.parent.insertBefore(ui.graph, graph.home.next);
      ui.graph.classList.remove('inline');
    }
  }

  // Open in Study and Expert, closed to one small button in Explore, until the visitor says otherwise.
  function graphOpen() { return graph.user !== null ? graph.user : effLens() !== 'explore'; }

  function setGraphOpen(on) {
    graph.user = !!on;
    if (!on && tableOpen) { tableOpen = false; renderTable(); }
    syncGraphOpen();
  }

  function syncGraphOpen() {
    if (!ui.graph) return;
    var open = graphOpen();
    ui.graph.classList.toggle('min', !open);
    if (ui.btnGraph) {
      ui.btnGraph.textContent = open ? 'Hide' : 'Show the graph';
      ui.btnGraph.setAttribute('aria-label', open ? 'Hide the graph' : 'Show the graph');
      ui.btnGraph.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    if (camera && !overview && !viewMoved) goal.dist = fitDist();      // room beside the graph, or the full view again
    showHint();
    graph.clock = 1;
  }

  function syncGraph() {
    if (!ui.graph) return;
    var def = defs[active], has = hasPanel(def);
    ui.graph.hidden = !has;
    if (ui.graphTitle) ui.graphTitle.textContent = has && def.panel.title ? String(def.panel.title) : 'Graph';
    if (ui.btnGraph) ui.btnGraph.title = has && def.panel.title ? String(def.panel.title) : '';
    if (ui.graphCanvas) ui.graphCanvas.setAttribute('aria-label', has && def.panel.title ? trf('Live graph: {0}', String(def.panel.title)) : 'Live graph');
    var cv = ui.graphCanvas;
    if (cv && cv.width) cv.width = cv.width;      // wipe the last station's picture
    syncGraphOpen();
    if (ui.graphNote) ui.graphNote.textContent = '';
    if (sweep.n !== active || !has) { sweep.open = false; sweep.show = false; sweep.pts = null; }
    if (sweep.show && ui.graphTitle) ui.graphTitle.textContent = 'Sweep';
    renderSweep();
    renderTable();
  }

  function drawGraph() {
    var def = defs[active], cv = ui.graphCanvas;
    if (!cv || !hasPanel(def) || !built[active] || !graphOpen() || overview) return;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (!(w >= 40 && h >= 40)) return;            // hidden tab or collapsed card
    var dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    var W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var ctx = graph.ctx || (graph.ctx = cv.getContext('2d'));
    if (!ctx) return;
    var col = hudColors();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = col.text;
    ctx.fillStyle = col.text;
    ctx.font = '500 ' + AXIS_PX + 'px ' + FONT_AXIS;
    var words = !!(i18n.dict || i18n.harvest);
    if (words) trCanvas(ctx, true);
    if (sweep.show && sweep.n === active) drawSweep(ctx, w, h);
    else guard(def, 'panel.draw', def.panel.draw, def.panel, [ctx, w, h, params[active]]);
    if (words) trCanvas(ctx, false);
    ctx.restore();
  }

  // ---- threads: which island builds on which

  var themes = [];            // [{ id, name, color }] that at least one thread uses
  var threads = [];           // [{ from, to, theme (object or null), why }], from < to
  var linksOf = {};           // n -> { back: [thread], fwd: [thread] }
  var threadLines = null;     // { obj, col }: every arc in one LineSegments
  var threadFilter = 'here';  // picked in the legend: 'here' the threads of the island you came from, '' all, or a theme id
  var threadsDirty = false;   // the arc colours need rewriting
  var hoverN = 0;             // island whose threads are lit up
  var legendChips = [];
  var ARC_SEG = 24;           // straight pieces per arc

  // Reads PW.themes and PW.threads. Entries that are malformed or point at an island without a station are dropped.
  function loadThreads() {
    var byId = {}, used = {};
    themes = []; threads = []; linksOf = {};
    list(PW.themes).forEach(function (t) {
      if (!t || t.id === undefined || t.id === null || byId[String(t.id)]) return;
      var c = Number(t.color);
      byId[String(t.id)] = { id: String(t.id), name: String(t.name || t.id), color: fin(c) ? c : PW.C.steel };
    });
    list(PW.threads).forEach(function (t) {
      if (!t) return;
      var a = Math.round(Number(t.from)), b = Math.round(Number(t.to)), swap;
      if (!(a >= 1 && a <= N && b >= 1 && b <= N) || a === b || !exists(a) || !exists(b)) return;
      if (a > b) { swap = a; a = b; b = swap; }
      var th = { from: a, to: b, theme: byId[String(t.theme)] || null, why: t.why ? String(t.why) : '',
        kind: t.kind ? String(t.kind) : '', eq: t.eq ? String(t.eq) : '' };
      threads.push(th);
      if (th.theme) used[th.theme.id] = true;
      (linksOf[a] = linksOf[a] || { back: [], fwd: [] }).fwd.push(th);
      (linksOf[b] = linksOf[b] || { back: [], fwd: [] }).back.push(th);
    });
    Object.keys(linksOf).forEach(function (k) {
      linksOf[k].back.sort(function (p, q) { return p.from - q.from; });
      linksOf[k].fwd.sort(function (p, q) { return p.to - q.to; });
    });
    list(PW.themes).forEach(function (t) {
      var th = t && byId[String(t.id)];
      if (th && used[th.id] && themes.indexOf(th) < 0) themes.push(th);
    });
    if (threadFilter && threadFilter !== 'here' && !used[threadFilter]) threadFilter = 'here';
  }

  function linkCount(n) { return linksOf[n] ? linksOf[n].back.length + linksOf[n].fwd.length : 0; }

  // Every thread as an arc from the inner edge of one island to the inner edge of the other, bowed toward the
  // helix axis: a quadratic Bezier whose control point sits most of the way to the axis at mid height.
  function buildThreadLines() {
    if (threadLines) {
      scene.remove(threadLines.obj);
      threadLines.obj.geometry.dispose();
      threadLines.obj.material.dispose();
      threadLines = null;
    }
    if (!scene || !threads.length) return;
    var pos = new Float32Array(threads.length * ARC_SEG * 6);
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    var inner = (RADIUS - 7.5) / RADIUS, k = 0;
    function put(u) {
      var v = 1 - u;
      pos[k++] = v * v * a.x + 2 * v * u * c.x + u * u * b.x;
      pos[k++] = v * v * a.y + 2 * v * u * c.y + u * u * b.y;
      pos[k++] = v * v * a.z + 2 * v * u * c.z + u * u * b.z;
    }
    threads.forEach(function (t) {
      var A = islands[t.from], B = islands[t.to];
      a.set(A.x * inner, A.y + 0.4, A.z * inner);
      b.set(B.x * inner, B.y + 0.4, B.z * inner);
      var across = clamp(Math.hypot(a.x - b.x, a.z - b.z) / (2 * RADIUS), 0, 1);    // 0 one above the other, 1 opposite
      var pull = 0.6 + 0.3 * across;
      c.set((a.x + b.x) / 2 * (1 - pull), (a.y + b.y) / 2, (a.z + b.z) / 2 * (1 - pull));
      for (var s = 0; s < ARC_SEG; s++) { put(s / ARC_SEG); put((s + 1) / ARC_SEG); }
    });
    var geo = new THREE.BufferGeometry();
    var col = new THREE.BufferAttribute(new Float32Array(pos.length), 3);
    col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', col);
    var obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      toneMapped: false
    }));
    obj.frustumCulled = false;
    obj.renderOrder = 2;
    scene.add(obj);
    threadLines = { obj: obj, col: col, tint: new THREE.Color() };
    threadsDirty = true;
  }

  // How bright a thread is drawn. Explore draws none. Overview: the threads of the island you came from, or all
  // of them, or one theme; pointing at an island lights its threads and dims the rest. Visiting: only the active
  // island's threads, faint.
  function threadWeight(t) {
    var lit = hoverN && (t.from === hoverN || t.to === hoverN);
    var mine = t.from === active || t.to === active;
    if (overview) {
      if (lens === 'explore') return 0;
      if (threadFilter === 'here') {
        if (!hoverN || hoverN === active) return mine ? 0.9 : 0;
        return lit ? 1.6 : (mine ? 0.22 : 0);
      }
      if (threadFilter && !(t.theme && t.theme.id === threadFilter)) return 0;
      if (!hoverN) return 0.7;
      return lit ? 1.6 : 0.1;
    }
    if (!mine || effLens() === 'explore') return 0;
    if (hoverN && hoverN !== active) return lit ? 0.9 : 0.12;
    return 0.28;
  }

  // Rewrites the colour attribute: theme colour times the weight, a little dimmer at the earlier island.
  function paintThreads() {
    threadsDirty = false;
    if (!threadLines) return;
    var arr = threadLines.col.array, k = 0, any = false, c = threadLines.tint;
    for (var i = 0; i < threads.length; i++) {
      var t = threads[i], w = threadWeight(t);
      // The renderer encodes its output as sRGB: start from the linear value, so the arc shows the theme's own colour.
      c.setHex(t.theme ? t.theme.color : PW.C.steel).convertSRGBToLinear();
      if (w > 0) any = true;
      for (var s = 0; s < ARC_SEG * 2; s++) {
        var u = ((s >> 1) + (s & 1)) / ARC_SEG;
        var g = w * (0.45 + 0.55 * u);
        arr[k++] = c.r * g; arr[k++] = c.g * g; arr[k++] = c.b * g;
      }
    }
    threadLines.col.needsUpdate = true;
    threadLines.obj.visible = any && !voyage.on;
  }

  // Overview: fifty names at that distance run into each other. The page names the parts beside the helix, and
  // one island: the one under the pointer, or else the one being visited.
  var ovNames = null;
  function drawOvNames() {
    if (!ui.ovNames) return;
    if (!ovNames) {
      ovNames = { parts: [], one: el('span', 'ov-one'), n: -1, v: new THREE.Vector3(), r: new THREE.Vector3() };
      PW.parts.forEach(function (p) {
        var e = el('span', 'ov-part');
        e.style.color = css(PW.levelColor(p.from));
        e.appendChild(el('b', '', String(p.id)));
        e.appendChild(el('span', '', p.name));
        ui.ovNames.appendChild(e);
        ovNames.parts.push({ e: e, y: (spot(p.from).y + spot(p.to).y) / 2 + 3 });
      });
      ui.ovNames.appendChild(ovNames.one);
    }
    var vw = window.innerWidth, vh = window.innerHeight, v = ovNames.v, phone = narrow();
    camera.updateMatrixWorld();
    ovNames.r.setFromMatrixColumn(camera.matrixWorld, 0);
    ovNames.parts.forEach(function (p) {
      v.copy(ovNames.r).multiplyScalar(RADIUS + 16); v.y += p.y;
      v.project(camera);
      var w = p.e.offsetWidth, x = Math.min((v.x + 1) / 2 * vw, vw - w - 12), y = (1 - v.y) / 2 * vh;
      if (phone) x = 8;                                   // no room beside the helix: along the left edge
      p.e.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px) translateY(-50%)';
      p.e.style.visibility = v.z < 1 && y > 90 && y < vh - 10 ? '' : 'hidden';
    });
    var n = hoverN || active, s = spot(n), k = growAt(Math.hypot(s.x - camera.position.x, s.y - camera.position.y, s.z - camera.position.z));
    if (n !== ovNames.n) {
      ovNames.n = n;
      ovNames.one.textContent = trf('{0}  {1}', n, defs[n] ? defs[n].title : 'Island ' + n);
      ovNames.one.style.borderColor = css(PW.levelColor(n));
    }
    v.set(s.x, s.y + 7 * k, s.z).project(camera);
    var half = ovNames.one.offsetWidth / 2 + 8;
    ovNames.one.style.transform = 'translate(' + Math.round(clamp((v.x + 1) / 2 * vw, half, vw - half)) + 'px,' + Math.round((1 - v.y) / 2 * vh) + 'px) translate(-50%,-50%)';
  }

  function setHover(n) {
    n = n >= 1 && n <= N ? n : 0;
    if (n === hoverN) return;
    hoverN = n;
    threadsDirty = true;
    if (overview && ui.hint && renderer) {
      var k = lens === 'explore' ? 0 : linkCount(n);
      ui.hint.textContent = n
        ? trf(k ? '{0}  {1} · {2}' : '{0}  {1}', n, defs[n] ? defs[n].title : 'Island ' + n, k === 1 ? '1 link' : k + ' links')
        : hintText();
    }
  }

  function setThreadFilter(id) {
    threadFilter = id;
    legendChips.forEach(function (ch) { ch.btn.setAttribute('aria-pressed', ch.id === id ? 'true' : 'false'); });
    threadsDirty = true;
  }

  // Overview legend: "This island" (the default), "All" and one chip per theme. One is pressed at a time; pressing
  // a pressed chip returns to "This island". Explore shows no legend (CSS) and no arcs.
  function buildLegend() {
    var box = ui.legend;
    if (!box) return;
    box.textContent = '';
    legendChips = [];
    box.hidden = !threads.length;
    if (!threads.length) return;
    box.appendChild(el('span', 'legend-name', 'Threads'));
    function chip(id, name, color) {
      var b = el('button', 'tchip');
      b.type = 'button';
      if (color !== null) {
        b.style.setProperty('--c', css(color));
        b.appendChild(el('span', 'chip-dot'));
      }
      b.appendChild(el('span', '', name));
      b.setAttribute('aria-pressed', id === threadFilter ? 'true' : 'false');
      b.addEventListener('click', function () { setThreadFilter(threadFilter === id ? 'here' : id); });
      box.appendChild(b);
      legendChips.push({ id: id, btn: b });
    }
    chip('here', 'This island', null);
    chip('', 'All', null);
    themes.forEach(function (th) { chip(th.id, th.name, th.color); });
  }

  // A button that goes to the island at the other end of thread t. The why sentence is its tooltip, unless the
  // sentence stands beside it (tip false).
  function linkChip(t, other, tip) {
    var def = defs[other];
    var b = el('button', 'lchip');
    b.type = 'button';
    b.style.setProperty('--c', css(t.theme ? t.theme.color : PW.C.steel));
    b.appendChild(el('span', 'chip-dot'));
    b.appendChild(el('span', 'lchip-n', String(other)));
    b.appendChild(el('span', 'lchip-t', def ? def.title : 'Island ' + other));
    if (t.kind) b.appendChild(el('span', 'lchip-k', t.kind));       // what sort of link: same mathematics, analogy, …
    if (t.why && tip !== false) b.title = t.why;
    var whyOn = !!(t.why && tip !== false);
    b.setAttribute('aria-label', trf(t.kind ? (whyOn ? 'Go to {0} ({1}). {2}' : 'Go to {0} ({1})') : (whyOn ? 'Go to {0}. {2}' : 'Go to {0}'), stationName(other), t.kind || '', t.why || ''));
    b.addEventListener('click', function () { setHover(0); goTo(other); });
    b.addEventListener('mouseenter', function () { setHover(other); });
    b.addEventListener('mouseleave', function () { setHover(0); });
    b.addEventListener('focus', function () { setHover(other); });
    b.addEventListener('blur', function () { setHover(0); });
    return b;
  }

  // Play tab, below the readout. Study: a "Builds on" row and a "Leads to" row of chips. Expert: the same chips
  // as a list, each followed by its reason. Explore: nothing, "Next" is the only thread. Hidden without threads.
  function renderLinks(L) {
    var box = ui.links;
    if (!box) return;
    clearMath(box);
    box.textContent = '';
    var Lk = linksOf[active], maths = false;
    box.hidden = !Lk || L === 'explore';
    if (box.hidden) return;
    [['Builds on', Lk.back, 'from'], ['Leads to', Lk.fwd, 'to']].forEach(function (row) {
      if (!row[1].length) return;
      if (L === 'expert') {
        var sec = el('div', 'links-sec');
        sec.appendChild(el('span', 'links-label wide', row[0]));
        var ul = el('ul', 'connect');
        row[1].forEach(function (t) {
          var li = el('li');
          var head = el('span', 'connect-head');
          head.appendChild(linkChip(t, t[row[2]], false));
          if (t.theme) head.appendChild(el('span', 'connect-theme', t.theme.name));
          li.appendChild(head);
          if (t.why) li.appendChild(el('span', 'connect-why', t.why));
          // The mapping itself, where the thread states one: display maths under the sentence.
          if (t.eq) { li.appendChild(eqBox('eq-tex connect-eq', t.eq)); maths = true; }
          ul.appendChild(li);
        });
        sec.appendChild(ul);
        box.appendChild(sec);
        return;
      }
      var r = el('div', 'links-row');
      r.appendChild(el('span', 'links-label', row[0]));
      var chips = el('span', 'links-chips');
      row[1].forEach(function (t) { chips.appendChild(linkChip(t, t[row[2]])); });
      r.appendChild(chips);
      box.appendChild(r);
    });
    if (maths) typeset(box);
  }

  // Theory tab: every link of the active island with its why sentence.
  function connectSection(box) {
    var L = linksOf[active];
    if (!L) return;
    var ul = el('ul', 'connect');
    [['Builds on', L.back, 'from'], ['Leads to', L.fwd, 'to']].forEach(function (row) {
      row[1].forEach(function (t) {
        var li = el('li');
        var head = el('span', 'connect-head');
        head.appendChild(el('span', 'connect-dir', row[0]));
        head.appendChild(linkChip(t, t[row[2]]));
        if (t.theme) head.appendChild(el('span', 'connect-theme', t.theme.name));
        li.appendChild(head);
        if (t.why) li.appendChild(el('span', 'connect-why', t.why));
        ul.appendChild(li);
      });
    });
    deepSection(box, 'How this connects').appendChild(ul);
  }

  // Re-reads the thread data and rebuilds everything made from it.
  function refreshThreads() {
    loadThreads();
    loadTools();
    buildMap();
    if (mapRows[active]) mapRows[active].setAttribute('aria-current', 'step');
    buildLegend();
    if (scene) buildThreadLines();
    theoryFor = '';
    renderLinks(effLens());
    if (tab === 'theory') renderTheory();
  }

  // ---- card

  // ---- Explore: the opening values and the quest

  // The value an island's `explore.start` gives control c, or undefined if it cannot take it.
  function startValue(c, v) {
    if (c.type === 'button') return undefined;
    if (c.type === 'toggle') return !!v;
    if (c.type === 'select') {
      var os = optionList(c), i;
      for (i = 0; i < os.length; i++) if (os[i].value === v) return os[i].value;
      for (i = 0; i < os.length; i++) if (String(os[i].value) === String(v)) return os[i].value;
      return undefined;
    }
    v = Number(v);
    if (!isFinite(v)) return undefined;
    if (isFinite(Number(c.min))) v = Math.max(Number(c.min), v);
    if (isFinite(Number(c.max))) v = Math.min(Number(c.max), v);
    return v;
  }

  // Writes the island's Explore opening values into p. Keys that are not controls are left alone.
  function writeStart(def, p) {
    var st = def && def.explore && def.explore.start;
    if (!st || typeof st !== 'object') return false;
    list(def.controls).forEach(function (c) {
      if (!c || c.key === undefined || !Object.prototype.hasOwnProperty.call(st, c.key)) return;
      var v = startValue(c, st[c.key]);
      if (v !== undefined) p[c.key] = v;
    });
    return true;
  }

  // Called whenever island n is shown in Explore: on arrival there, and when the lens drops to Explore.
  // - The controls Explore does not show go back to their opening values (`explore.start` if it names the key,
  //   else the control's default): a quest counts on them, and the visitor could not put them right.
  // - The controls it does show keep what the visitor set; on an island whose controls are still untouched they
  //   take the island's `explore.start`, once.
  // Buttons are click counts and are left alone. Returns true if any value changed: the demo then needs a restart.
  function enterExplore(n) {
    var def = defs[n];
    if (!def) return false;
    var p = params[n], changed = false;
    var st = def.explore && def.explore.start && typeof def.explore.start === 'object' ? def.explore.start : null;
    var fresh = !touched[n] && !opened[n];
    if (fresh && st) opened[n] = true;
    var cs = list(def.controls).filter(function (c) { return c && c.key !== undefined; });
    var marked = cs.some(function (c) { return c.lvl !== undefined; });
    var shown = modeControls(def, p).filter(function (m) { return m.lvl <= 1; }).map(function (m) { return m.c; });
    cs.forEach(function (c) {
      if (c.type === 'button') return;
      // Hidden: above level 1. A level-1 control of another mode is one Explore shows, in that mode.
      var hidden = marked ? (Math.round(Number(c.lvl)) || 2) > 1 : (whenOk(c, p) && shown.indexOf(c) < 0);
      if (!hidden && !fresh) return;
      var named = st && Object.prototype.hasOwnProperty.call(st, c.key);
      var v = named ? startValue(c, st[c.key]) : undefined;
      if (v === undefined) { if (!hidden) return; v = initial(c); }
      if (p[c.key] !== v) { p[c.key] = v; changed = true; }
    });
    return changed;
  }

  function questSteps(def) {
    return list(def && def.quest).filter(function (q) { return q && typeof q.done === 'function' && q.ask; }).slice(0, 3);
  }

  // The quest of island n and where the visitor stands in it, or null. A stamped island comes back as won.
  function questOf(n) {
    var steps = questSteps(defs[n]);
    if (!steps.length) return null;
    var st = questState[n];
    if (!st || st.won.length !== steps.length) {
      // Stamped: all won. Else the steps won on an earlier visit stay won, and the next one waits.
      var done = !!stamps[n], had = done ? steps.length : Math.min(savedSteps[n] || 0, steps.length - 1);
      st = questState[n] = { won: steps.map(function (q, i) { return i < had; }), show: done ? steps.length - 1 : had, phase: done ? 'win' : 'ask' };
    }
    return { steps: steps, st: st };
  }

  PW.quest = function () {
    var q = questOf(active);
    if (!q) return { island: active, step: 0, won: [] };
    var i = q.st.won.indexOf(false);
    return { island: active, step: i < 0 ? q.steps.length : i, won: q.st.won.slice() };
  };

  // The quest box under the hook: the step to do, or the line it was won with.
  function renderQuest() {
    if (!ui.quest) return;
    var q = effLens() === 'explore' ? questOf(active) : null;
    renderRecall();
    renderPartNote();
    syncGhost();
    renderBet();
    renderTasks();
    renderWhy();
    syncHands();        // Tilt waits for the bet, as the grips do
    // The bet comes first: the quest waits for it, unless the visitor has already started to play.
    ui.quest.hidden = !q || betWaiting(q);
    if (!q) return;
    var i = q.st.show, step = q.steps[i], won = q.st.phase === 'win', all = q.st.won.indexOf(false) < 0;
    ui.quest.classList.toggle('won', won);
    if (ui.questLabel) {
      ui.questLabel.textContent = won
        ? (all ? '★ Quest done' : '✓ Step ' + (i + 1) + ' done')
        : 'Quest' + (q.steps.length > 1 ? ' · step ' + (i + 1) + ' of ' + q.steps.length : '');
    }
    if (ui.questText) ui.questText.textContent = String(won ? (step.win || 'Done.') : step.ask);
  }

  // ---- the bet: an answer to the island's question, given before playing
  // def.bet = { options: ['…', '…'], right: index, miss: 'one sentence for a wrong bet', after: 1 or 2 (quest steps) }
  function betOf(def) {
    var b = def && def.bet;
    if (!b || !Array.isArray(b.options) || b.options.length < 2 || b.options.length > 3) return null;
    var r = Math.round(Number(b.right));
    return r >= 0 && r < b.options.length ? b : null;
  }

  // True once enough quest steps are won for the bet to be answered.
  function betSettled(b, q) {
    var need = Math.round(Number(b.after));
    if (!(need >= 1 && need <= q.steps.length)) need = q.steps.length;
    return q.st.won.filter(Boolean).length >= need;
  }

  function betWaiting(q) {
    var b = betOf(defs[active]);
    return !!ask || (!!b && bets[active] === undefined && !touched[active] && !q.st.won[0]);
  }

  // One store for both kinds of pick: island number -> bet, 'w' + number -> first answer to its `why`.
  function saveBets() {
    var o = {}, k;
    for (k in bets) o[k] = bets[k];
    for (k in whys) o['w' + k] = whys[k];
    storeSet(BET_STORE, JSON.stringify(o));
  }

  function placeBet(n, i) {
    if (bets[n] !== undefined) return;
    bets[n] = i;
    saveBets();
    var b = betOf(defs[n]);
    if (n !== active) return;
    renderQuest();
    if (b) say(trf('You bet: {0}. Now play to find out.', String(b.options[i])));
    // The buttons are gone: the quest takes the focus, so a keyboard visitor lands on what to do next.
    var first = ui.controls && ui.controls.querySelector('input, select, button');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } }
    // Phone: the controls lie below the bet. With the bet placed, the card scrolls just far enough to show the
    // first of them (and the "Tilt the phone" row under it); the Hide state is the visitor's own.
    var sc = ui.scroll;
    if (first && sc && narrow() && !ui.card.classList.contains('collapsed')) {
      var row = first.closest ? first.closest('.ctl') : null, last = row;
      var tr = $('tilt-row');
      if (row && tr && (row.compareDocumentPosition(tr) & 4)) last = tr;
      if (row) {
        var box = sc.getBoundingClientRect(), r0 = row.getBoundingClientRect(), r1 = last.getBoundingClientRect();
        if (r1.bottom > box.bottom - 8) sc.scrollTop += Math.min(r1.bottom - box.bottom + 8, r0.top - box.top - 8);
      }
    }
  }

  // The bet box under the question. Before the bet: the answers as buttons. After: the answer chosen, and once
  // the quest has shown the result, whether it was right.
  function renderBet() {
    var box = ui.bet;
    if (!box) return;
    var def = defs[active], b = effLens() === 'explore' ? betOf(def) : null, q = b ? questOf(active) : null;
    var has = bets[active] !== undefined && b && bets[active] < b.options.length;
    var settled = !!q && betSettled(b, q);
    var on = !!q && (has || !settled) && !ask;      // a question from earlier comes first
    var key = on ? [active, has ? bets[active] : 'x', settled ? 1 : 0].join(':') : '';
    box.hidden = !on;
    if (box.getAttribute('data-key') === key) return;
    box.setAttribute('data-key', key);
    box.textContent = '';
    box.classList.remove('right', 'wrong');
    if (!on) return;
    if (!has) {
      box.appendChild(el('span', 'bet-label', 'Place your bet'));
      var row = el('div', 'bet-row');
      b.options.forEach(function (text, i) {
        var bt = el('button', 'btn bet-btn', String(text));
        bt.type = 'button';
        bt.addEventListener('click', function () { placeBet(active, i); });
        row.appendChild(bt);
      });
      box.appendChild(row);
      return;
    }
    var mine = String(b.options[bets[active]]), ok = bets[active] === Math.round(Number(b.right));
    if (!settled) {
      box.appendChild(el('span', 'bet-label', 'Your bet'));
      box.appendChild(el('p', 'bet-mine', mine));
      return;
    }
    box.classList.add(ok ? 'right' : 'wrong');
    box.appendChild(el('span', 'bet-label', ok ? '✓ Your bet was right' : '✗ Your bet was off'));
    box.appendChild(el('p', 'bet-mine', mine));
    if (!ok) {
      box.appendChild(el('p', 'bet-miss', trf('The island says: {0}.', String(b.options[Math.round(Number(b.right))]))));
      if (b.miss) box.appendChild(el('p', 'bet-miss', String(b.miss)));
    }
  }

  // ---- recall: the question of an island visited earlier, asked again after a while
  // An island's question (its hook and its bet) comes back once the visitor has seen its answer: first a few
  // minutes later, then after a day, four days, two weeks, six weeks, as long as it is answered right. A miss
  // starts it again. One question at most on arriving at an island, taken first from the islands this one builds on.
  var RECALL_STORE = 'science-trail-recall';
  var RECALL_GAPS = [10 * 60e3, 864e5, 4 * 864e5, 14 * 864e5, 45 * 864e5];
  var RECALL_MISS = 5 * 60e3;
  var recall = {};            // n -> { lv: right answers in a row, due: ms since 1970, ok and no: answers right and wrong so far }
  var recallShift = 0;        // tests move the clock forward
  var ask = null;             // the question on the card: { n, order, picked }
  var askFor = 0;             // the island on arriving at which a question was last looked for
  var partNote = null;        // { part, at }: the part just finished, noted on the first island after it
  var PARTS_STORE = 'science-trail-parts';
  var partsNoted = {};        // first island of a part -> 1 (never the part's number: parts may be split)

  function recallNow() { return Date.now() + recallShift; }
  function saveRecall() { storeSet(RECALL_STORE, JSON.stringify(recall)); }
  function loadRecall() {
    try {
      var v = JSON.parse(storeGet(RECALL_STORE) || 'null');
      if (v && typeof v === 'object') Object.keys(v).forEach(function (k) {
        var m = /^(w?)(\d+)$/.exec(k), n = m ? Number(m[2]) : 0, r = v[k];
        if (n >= 1 && n <= N && r && isFinite(r.due)) recall[m[1] + n] = { lv: clamp(Math.round(Number(r.lv)) || 0, 0, RECALL_GAPS.length - 1), due: Number(r.due), ok: Math.max(0, Math.round(Number(r.ok)) || 0), no: Math.max(0, Math.round(Number(r.no)) || 0) };
      });
      var pv = JSON.parse(storeGet(PARTS_STORE) || 'null');
      if (pv && typeof pv === 'object') partsNoted = pv;
    } catch (e) { /* unreadable: start afresh */ }
    // Islands stamped before questions came back join in now.
    for (var n in stamps) enterRecall(Number(n), true);
  }

  // A question that comes back, by its key: an island's number for its bet (the hook is the question), 'w' and the
  // number for its `why`. Returns { n, q, options, right, miss(i): the line for wrong answer i } or null.
  function recallItem(k) {
    k = String(k);
    var w = k.charAt(0) === 'w', n = Number(w ? k.slice(1) : k), def = defs[n];
    if (w) {
      var y = whyOf(def);
      return y ? { n: n, q: String(y.q), options: y.options, right: y.answer, miss: function (i) { return String(y.because[i] || ''); } } : null;
    }
    var b = betOf(def);
    return b ? { n: n, q: hookOf(def), options: b.options, right: Math.round(Number(b.right)), miss: function () { return String(b.miss || ''); } } : null;
  }

  // Island n's answer has been seen: its question joins the ones that come back. n may be a 'w' key (see recallItem).
  function enterRecall(n, quiet) {
    if (recall[n] || !recallItem(n)) return;
    recall[n] = { lv: 0, due: recallNow() + RECALL_GAPS[0] };
    if (!quiet) saveRecall();
  }

  // The question to ask on arriving at island n, or 0: one that is due, from an island n builds on if there is one.
  function pickRecall(n) {
    var t = recallNow(), best = 0, bestKey = Infinity, back = {};
    var Lk = linksOf[n];
    if (Lk) Lk.back.forEach(function (th) { back[th.from] = true; });
    for (var k in recall) {
      var it = recallItem(k);
      if (!it || it.n === n || recall[k].due > t) continue;
      var key = recall[k].due - (back[it.n] ? 1e13 : 0);
      if (key < bestKey) { bestKey = key; best = k.charAt(0) === 'w' ? k : it.n; }
    }
    return best;
  }

  function shuffled(k) {
    var a = [], i, j, x;
    for (i = 0; i < k; i++) a.push(i);
    for (i = k - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }

  function answerRecall(n, right) {
    var r = recall[n] || (recall[n] = { lv: 0, due: 0 });
    if (right) { r.lv = Math.min(r.lv + 1, RECALL_GAPS.length - 1); r.due = recallNow() + RECALL_GAPS[r.lv]; r.ok = (r.ok || 0) + 1; }
    else { r.lv = 0; r.due = recallNow() + RECALL_MISS; r.no = (r.no || 0) + 1; }
    saveRecall();
  }

  // One question as a block: where it is from, the question, the answers in a fresh order, then the verdict.
  // q = { n, order, picked }; after() runs when the visitor moves on (Continue or Skip).
  function quizEl(q, after, skippable) {
    var it = recallItem(q.n), box = el('div', 'quiz');      // q.n is the question's key
    if (!it) return box;
    var b = it, isl = it.n, L = effLens(), rightI = it.right;
    box.appendChild(el('span', 'quiz-from', trf('From island {0} · {1}', isl, titleFor(isl, L))));
    box.appendChild(el('p', 'quiz-q', it.q));
    function redraw() { var fresh = quizEl(q, after, skippable); if (box.parentNode) box.parentNode.replaceChild(fresh, box); var f = fresh.querySelector('button'); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } } }
    if (q.picked < 0) {
      var row = el('div', 'bet-row');
      q.order.forEach(function (i) {
        var bt = el('button', 'btn bet-btn', String(b.options[i]));
        bt.type = 'button';
        bt.addEventListener('click', function () {
          q.picked = i;
          answerRecall(q.n, i === rightI);
          say(i === rightI ? 'Right.' : trf('Not this time. The answer: {0}.', String(b.options[rightI])));
          redraw();
        });
        row.appendChild(bt);
      });
      box.appendChild(row);
      if (skippable) {
        var sk = el('button', 'quiz-skip', 'Skip');
        sk.type = 'button';
        sk.addEventListener('click', function () { if (recall[q.n]) { recall[q.n].due = recallNow() + RECALL_GAPS[0]; saveRecall(); } after(); });
        box.appendChild(sk);
      }
      return box;
    }
    var ok = q.picked === rightI;
    box.classList.add(ok ? 'right' : 'wrong');
    box.appendChild(el('p', 'quiz-verdict', ok ? '✓ Right' : '✗ Not this time'));
    box.appendChild(el('p', 'quiz-ans', trf('The answer: {0}.', String(b.options[rightI]))));
    if (!ok && it.miss(q.picked)) box.appendChild(el('p', 'bet-miss', it.miss(q.picked)));
    var foot = el('div', 'quiz-foot');
    var go = el('button', 'lchip', '');
    go.type = 'button';
    go.appendChild(el('span', 'lchip-n', String(isl)));
    go.appendChild(el('span', 'lchip-t', titleFor(isl, L)));
    spoken(go, trf('Go to {0}', stationName(isl)));
    go.addEventListener('click', function () { setMap(false); goTo(isl); });
    if (!ok) foot.appendChild(go);
    if (after) {
      var c = el('button', 'btn small', 'Continue');
      c.type = 'button';
      c.addEventListener('click', after);
      foot.appendChild(c);
    }
    box.appendChild(foot);
    return box;
  }

  // The card's recall box: looked for once on arriving at an island, in Explore and Study.
  function renderRecall() {
    var box = ui.recall;
    if (!box) return;
    if (askFor !== active && !overview && !testing) {
      askFor = active;
      var k = effLens() === 'expert' ? 0 : pickRecall(active);
      ask = k ? { n: k, order: shuffled(recallItem(k).options.length), picked: -1 } : null;
      box.setAttribute('data-key', '');
    }
    var on = !!ask && effLens() !== 'expert';
    box.hidden = !on;
    var key = on ? ask.n + ':' + ask.picked : '';
    if (box.getAttribute('data-key') === key) return;
    box.setAttribute('data-key', key);
    box.textContent = '';
    if (!on) return;
    box.appendChild(el('span', 'bet-label', 'Before you start: do you remember?'));
    box.appendChild(quizEl(ask, function () { ask = null; renderQuest(); }, true));
  }

  // ---- the part just finished: one line on the first island after it, leading to the log
  function notePart(from, to) {
    var a = partOf(from), b = partOf(to);
    if (a === b || to < from || partsNoted[a.from] || testing) return;
    var found = 0;
    for (var n = a.from; n <= partEnd(PW.parts.indexOf(a)); n++) found += foundOn(n);
    if (!found) return;
    partNote = { part: a, at: to, found: found };
    partsNoted[a.from] = 1;
    storeSet(PARTS_STORE, JSON.stringify(partsNoted));
  }

  function renderPartNote() {
    var box = ui.partNote;
    if (!box) return;
    var on = !!partNote && partNote.at === active && effLens() !== 'expert';
    box.hidden = !on;
    if (!on || box.getAttribute('data-key') === String(partNote.part.id)) return;
    box.setAttribute('data-key', String(partNote.part.id));
    box.textContent = '';
    box.appendChild(el('span', 'bet-label', trf('Part {0} · {1}', partNote.part.id, partNote.part.name)));
    box.appendChild(el('p', '', trf('You have crossed this part. Things found there: {0}.', partNote.found)));
    var b = el('button', 'btn small', 'See your log');
    b.type = 'button';
    b.addEventListener('click', function () { setMap(true, 'log', partNote ? partNote.part.id : 0); });
    box.appendChild(b);
    var x = el('button', 'x-btn', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', function () { partNote = null; renderPartNote(); });
    box.appendChild(x);
  }

  // ---- the log: what the visitor has found, island by island, and what is still open
  function foundOn(n) {
    var q = questOf(n);
    return q ? q.st.won.filter(Boolean).length : 0;
  }

  var logQuiz = [];
  function buildLog(focusPart) {
    var box = ui.logList;
    if (!box) return;
    box.textContent = '';
    var L = effLens(), found = 0, visited = 0, open = 0, n, target = null;
    for (n = 1; n <= N; n++) {
      if (!defs[n]) continue;
      found += foundOn(n);
      if (seen[n]) visited++;
      if (seen[n] && defs[n].notYet && !(defs[n].notYetAt && seen[Math.round(Number(defs[n].notYetAt))])) open++;
    }
    box.appendChild(el('p', 'log-sum', trf('Found: {0} · Islands visited: {1} · Questions open: {2}', found, visited, open)));
    // "Copy my log": the counts as plain text, to hand to a teacher. Nothing the visitor typed is in it.
    var cp = el('button', 'btn small', 'Copy my log'), cpNote = el('p', 'xnote');
    cp.type = 'button';
    cp.id = 'btn-log-copy';
    cpNote.id = 'log-note';
    cpNote.setAttribute('role', 'status');
    cp.addEventListener('click', function () { copyText(logText(), 'Log copied. It holds numbers only: nothing you typed.', cpNote); });
    var cpRow = el('div', 'log-copy');
    cpRow.appendChild(cp);
    cpRow.appendChild(cpNote);
    box.appendChild(cpRow);
    if (!visited) box.appendChild(el('p', 'log-empty', 'Your log is empty. It fills as you win quests: each one adds what you found, and each island leaves a question open.'));
    // Your tools: one row a tool, one cell an island where it is used; a cell fills when the island is visited.
    if (list(PW.tools).length) {
      var secT = el('section', 'log-tools');
      secT.appendChild(el('h3', 'map-part-name', 'Your tools'));
      list(PW.tools).forEach(function (t) {
        if (!t || !t.id) return;
        var row = el('div', 'tool-row'), cells = el('span', 'tool-cells'), got = 0, isl = list(t.islands).filter(exists);
        row.style.setProperty('--c', css(t.color));
        isl.forEach(function (m) {
          var c = el('button', 'tool-cell' + (seen[m] ? ' on' : ''), String(m));
          c.type = 'button';
          c.setAttribute('aria-label', trf('Go to {0}', stationName(m)));
          c.addEventListener('click', function () { setMap(false); goTo(m); });
          if (seen[m]) got++;
          cells.appendChild(c);
        });
        var head = el('span', 'tool-head');
        head.appendChild(toolIcon(t.id));
        head.appendChild(el('span', 'tool-name', String(t.name)));
        head.appendChild(el('span', 'tool-k', got + ' / ' + isl.length));
        row.appendChild(head);
        row.appendChild(cells);
        secT.appendChild(row);
      });
      box.appendChild(secT);
    }
    // Check yourself: up to three questions, the ones that are due first.
    var pool = Object.keys(recall).filter(recallItem);
    pool.sort(function (a, b) { return recall[a].due - recall[b].due; });
    if (pool.length) {
      var sec0 = el('section', 'log-check');
      sec0.appendChild(el('h3', 'map-part-name', 'Check yourself'));
      var keep = pool.slice(0, 3).join(',');
      if (logQuiz.key !== keep || logQuiz.every(function (q) { return q.picked >= 0; })) {
        logQuiz = pool.slice(0, 3).map(function (k) { return { n: k, order: shuffled(recallItem(k).options.length), picked: -1 }; });
        logQuiz.key = keep;
      }
      logQuiz.forEach(function (q) { sec0.appendChild(quizEl(q, null, false)); });
      box.appendChild(sec0);
    }
    PW.parts.forEach(function (part, i) {
      var sec = el('section', 'map-part');
      var h = el('h3', 'map-part-name');
      h.appendChild(el('span', 'map-part-id', 'Part ' + part.id));
      h.appendChild(el('span', 'map-part-title', part.name));
      sec.appendChild(h);
      if (focusPart && part.id === focusPart) target = sec;
      for (var m = part.from; m <= partEnd(i); m++) if (defs[m]) sec.appendChild(logRow(m, L));
      box.appendChild(sec);
    });
    box.scrollTop = 0;
    if (target && target.getBoundingClientRect) box.scrollTop = target.getBoundingClientRect().top - box.getBoundingClientRect().top - 6;
  }

  // The log as plain text, in English like the data export: counts and island numbers, no name, nothing typed.
  function logText() {
    var n, vis = [], won = [], lines = 0, right = [], wrong = [], rec = [], tl = [], tk = [], gs = [], sc = [], yr = [], yw = [];
    for (n = 1; n <= N; n++) {
      if (!defs[n]) continue;
      if (seen[n]) vis.push(n);
      if (stamps[n]) won.push(n);
      lines += foundOn(n);
      var b = betOf(defs[n]);
      if (b && bets[n] !== undefined) (bets[n] === Math.round(Number(b.right)) ? right : wrong).push(n);
      ['', 'w'].forEach(function (w) {
        var r = recall[w + n];
        if (r && (r.ok || r.no)) rec.push(n + (w ? ' why' : '') + ': ' + (r.ok || 0) + ' right, ' + (r.no || 0) + ' wrong');
      });
      var T = tasksOf(n, true), y = whyOf(defs[n]);
      if (T && T.st.tries.concat(T.st.won, T.st.seen).some(Boolean)) {
        var seenOnly = T.st.seen.filter(function (x, i) { return x && !T.st.won[i]; }).length;
        tk.push(n + ': ' + T.st.won.filter(Boolean).length + ' of ' + T.list.length + (seenOnly ? ' (' + seenOnly + ' seen, not won)' : ''));
        T.list.forEach(function (t, i) {
          var kind = taskKind(t);
          if (kind === 'guess' && T.st.tries[i]) gs.push(n + ' task ' + (i + 1) + ': ' + T.st.tries[i] + ' tries, ' + T.st.miss[i] + ' misses');
          if (kind === 'score' && T.st.best[i] !== null) sc.push(n + ' task ' + (i + 1) + ': ' + taskNum(T.st.best[i], t.score.unit) + ' in ' + T.st.tries[i] + ' attempts');
        });
      }
      if (y && whys[n] !== undefined) (whys[n] === y.answer ? yr : yw).push(n);
    }
    list(PW.tools).forEach(function (t) {
      if (!t || !t.id) return;
      var isl = list(t.islands).filter(exists);
      tl.push(String(t.name) + ' ' + isl.filter(function (m) { return seen[m]; }).length + '/' + isl.length);
    });
    function nums(a) { return a.length + (a.length ? ' (' + a.join(', ') + ')' : ''); }
    return ['Science Trail log',
      'Date: ' + dateKey(),
      'Language: ' + i18n.lang,
      'Lens: ' + lens,
      'Checked tasks: ' + (tasksOn() ? 'On' : 'Off'),
      'Islands visited: ' + nums(vis),
      'Quests won: ' + nums(won),
      'Lines found: ' + lines,
      'Bets right: ' + nums(right),
      'Bets wrong: ' + nums(wrong),
      'Recall answers by island: ' + (rec.length ? rec.join('; ') : 'none'),
      'Tasks won by island: ' + (tk.length ? tk.join('; ') : 'none'),
      'Number predictions: ' + (gs.length ? gs.join('; ') : 'none'),
      'Best scores: ' + (sc.length ? sc.join('; ') : 'none'),
      'Why right on the first pick: ' + nums(yr),
      'Why wrong on the first pick: ' + nums(yw),
      'Tools met: ' + (tl.length ? tl.join('; ') : 'none')].join('\n');
  }

  function logRow(n, L) {
    var def = defs[n], row = el('div', 'log-row' + (seen[n] ? '' : ' unseen'));
    var head = el('button', 'log-head');
    head.type = 'button';
    head.appendChild(el('span', 'map-n', seen[n] ? String(n) : '?'));
    head.appendChild(el('span', 'log-title', seen[n] ? titleFor(n, L) : hookOf(def)));
    head.setAttribute('aria-label', trf('Go to {0}', stationName(n)));
    head.addEventListener('click', function () { setMap(false); goTo(n); });
    row.appendChild(head);
    if (!seen[n]) return row;
    var q = questOf(n), any = false, ul = el('ul', 'log-found');
    if (q) q.steps.forEach(function (step, i) {
      if (!q.st.won[i] || !step.win) return;
      any = true;
      ul.appendChild(el('li', '', String(step.win)));
    });
    // Checked tasks won here, each with its best number where it has one.
    var T = tasksOf(n, true);
    if (T) T.list.forEach(function (t, i) {
      if (!T.st.won[i]) return;
      any = true;
      var li = el('li', '', String(t.text));
      if (taskKind(t) === 'score' && T.st.best[i] !== null) li.appendChild(el('span', 'log-best', trf('Your best: {0}', taskNum(T.st.best[i], t.score.unit))));
      ul.appendChild(li);
    });
    if (any) row.appendChild(ul);
    else row.appendChild(el('p', 'log-none', hookOf(def)));
    if (def.notYet) {
      var at = Math.round(Number(def.notYetAt)), met = at > n && at <= N && seen[at];
      var o = el('p', 'log-open' + (met ? ' met' : ''));
      o.appendChild(el('span', 'log-open-mark', met ? '✓' : '?'));
      o.appendChild(el('span', '', String(def.notYet)));
      if (met) o.appendChild(el('span', 'log-open-at', trf('Taken up on island {0}.', at)));
      row.appendChild(o);
    }
    return row;
  }

  // ---- tools: the recurring ideas of PW.tools, named on the card with a count of the meetings so far; the 'hill'
  // and 'heat' tools are drawn the same way on every island from def.tools. Running objects add one sentence.
  var toolsOf = {}, toolsFor = '', toolNodes = [];
  var TOOL_ICON = {
    ledger: '<rect x="4" y="2" width="8" height="12" rx="1"/><path d="M4 7h8M4 11h8"/>',
    hill: '<path d="M1 13c3 0 3-9 6-9s3 6 8 6"/><circle cx="12.5" cy="7" r="1.6" fill="currentColor" stroke="none"/>',
    heat: '<path d="M8 2v7"/><circle cx="8" cy="11.5" r="2.5"/><path d="M11 3h3M11 6h2"/>',
    jiggle: '<path d="M2 12l3-6 2 5 3-8 2 6 2-3"/>',
    arrow: '<circle cx="8" cy="8" r="6"/><path d="M8 8l4-4M12 4h-3M12 4v3"/>',
    'switch': '<rect x="3" y="2" width="10" height="5" rx="1"/><rect x="3" y="9" width="10" height="5" rx="1"/>',
    clock: '<path d="M2 14c6 0 9-2 12-12"/><path d="M2 2v12h12"/>'
  };
  function toolIcon(id) {
    var sp = el('span', 'tool-ico');
    sp.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (TOOL_ICON[id] || '') + '</svg>';
    return sp;
  }
  function loadTools() {
    toolsOf = {};
    list(PW.tools).forEach(function (t) {
      if (!t || !t.id) return;
      list(t.islands).forEach(function (n) { n = Math.round(Number(n)); if (exists(n)) (toolsOf[n] = toolsOf[n] || []).push(t); });
    });
  }
  // How many islands of this tool the visitor has been to, up to and including island n.
  function toolMeetings(t, n) {
    var k = 0;
    list(t.islands).forEach(function (m) { if (m <= n && (seen[m] || m === n)) k++; });
    return k;
  }
  function runningOn(n) {
    var out = [];
    list(PW.running).forEach(function (r) { if (r && r.lines && r.lines[n]) out.push({ name: String(r.name || ''), text: String(r.lines[n]) }); });
    return out;
  }
  function syncTools() {
    var box = ui.tools;
    if (!box) return;
    var def = defs[active], T = toolsOf[active] || [], R = runningOn(active), L = effLens();
    var on = !!def && !overview && (T.length > 0 || R.length > 0) && (L !== 'explore' || !!touched[active]);
    var key = on ? active + ':' + L : '';
    box.hidden = !on;
    if (key === toolsFor) return;
    toolsFor = key;
    box.textContent = '';
    toolNodes = [];
    if (!on) return;
    if (T.length) box.appendChild(el('h2', '', 'Tools at work here'));
    T.forEach(function (t) {
      var row = el('div', 'tool'), head = el('div', 'tool-head'), k = toolMeetings(t, active);
      row.style.setProperty('--c', css(t.color));
      head.appendChild(toolIcon(t.id));
      head.appendChild(el('span', 'tool-name', String(t.name)));
      head.appendChild(el('span', 'tool-k', k <= 1 ? 'new tool' : trf('meeting {0}', k)));
      row.appendChild(head);
      var fn = def.tools && def.tools[t.id];
      if (typeof fn === 'function' && (t.id === 'hill' || t.id === 'heat')) {
        var cv = document.createElement('canvas'), note = el('p', 'tool-note');
        cv.className = 'tool-cv';
        cv.setAttribute('role', 'img');
        cv.setAttribute('aria-label', String(t.name));
        row.appendChild(cv);
        row.appendChild(note);
        toolNodes.push({ id: t.id, fn: fn, cv: cv, note: note });
      }
      box.appendChild(row);
    });
    R.forEach(function (r) {
      var p = el('p', 'run-line');
      p.appendChild(el('span', 'run-name', r.name));
      p.appendChild(el('span', '', r.text));
      box.appendChild(p);
    });
    drawTools();
  }
  function toolCtx(cv) {
    var w = cv.clientWidth, h = cv.clientHeight, r = Math.min(window.devicePixelRatio || 1, 2);
    if (!(w > 20 && h > 20)) return null;
    if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
    var ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }
  function rgbaOf(hex, a) { return 'rgba(' + ((hex >> 16) & 255) + ',' + ((hex >> 8) & 255) + ',' + (hex & 255) + ',' + a + ')'; }
  // Hill and ball: an energy curve seen from the side, the thing that moves as a ball on it, its energy as a dashed line.
  function drawHill(cv, d) {
    var g = toolCtx(cv);
    if (!g || !d || !Array.isArray(d.curve)) return;
    var pts = d.curve.filter(function (q) { return Array.isArray(q) && isFinite(q[0]) && isFinite(q[1]); });
    if (pts.length < 2) return;
    var ctx = g.ctx, w = g.w, h = g.h, i;
    var x0 = pts[0][0], x1 = pts[pts.length - 1][0], y0 = Infinity, y1 = -Infinity;
    if (Array.isArray(d.range) && isFinite(d.range[0]) && isFinite(d.range[1]) && d.range[1] > d.range[0]) { y0 = d.range[0]; y1 = d.range[1]; }
    else { for (i = 0; i < pts.length; i++) { y0 = Math.min(y0, pts[i][1]); y1 = Math.max(y1, pts[i][1]); } if (isFinite(d.level)) { y0 = Math.min(y0, d.level); y1 = Math.max(y1, d.level); } }
    if (!(x1 > x0)) return;
    if (!(y1 > y0)) { y1 = y0 + 1; }
    var X = function (x) { return 8 + (x - x0) / (x1 - x0) * (w - 16); };
    var Y = function (y) { return h - 8 - (clamp(y, y0, y1) - y0) / (y1 - y0) * (h - 20); };
    var at = function (x) {
      for (var j = 1; j < pts.length; j++) if (x <= pts[j][0]) { var a = pts[j - 1], b = pts[j], f = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0; return a[1] + (b[1] - a[1]) * clamp(f, 0, 1); }
      return pts[pts.length - 1][1];
    };
    ctx.beginPath();
    ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
    for (i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i][0]), Y(pts[i][1]));
    ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.strokeStyle = rgbaOf(PW.C.paper, 0.9);
    ctx.stroke();
    ctx.lineTo(X(x1), h); ctx.lineTo(X(x0), h); ctx.closePath();
    ctx.fillStyle = rgbaOf(PW.C.paper, 0.08);
    ctx.fill();
    if (isFinite(d.level)) {
      ctx.beginPath(); ctx.setLineDash([5, 4]); ctx.moveTo(8, Y(d.level)); ctx.lineTo(w - 8, Y(d.level));
      ctx.lineWidth = 1; ctx.strokeStyle = rgbaOf(PW.C.paper, 0.6); ctx.stroke(); ctx.setLineDash([]);
    }
    var balls = d.ball === undefined || d.ball === null ? [] : (Array.isArray(d.ball) ? d.ball : [d.ball]);
    for (i = 0; i < balls.length && i < 12; i++) {
      var b = balls[i], bx, by, lift = 5;
      if (Array.isArray(b)) { bx = b[0]; by = b[1]; lift = 0; } else { bx = b; by = at(clamp(b, x0, x1)); }
      if (!isFinite(bx) || !isFinite(by)) continue;
      ctx.beginPath(); ctx.arc(X(clamp(bx, x0, x1)), Y(by) - lift, 4.5, 0, 6.2832);
      ctx.fillStyle = css(PW.C.amber); ctx.fill();
    }
  }
  // Thermometer and shares: how hot (a bar that fills, coral) and what share of the particles has enough energy (amber).
  function drawHeat(cv, d) {
    var g = toolCtx(cv);
    if (!g || !d) return;
    var ctx = g.ctx, w = g.w, h = g.h, t = clamp(Number(d.t) || 0, 0, 1), has = isFinite(d.share) && d.share !== null;
    var tw = has ? w * 0.42 : w - 16, y = h / 2, r = 7;
    ctx.lineWidth = 1.5; ctx.strokeStyle = rgbaOf(PW.C.paper, 0.7);
    ctx.beginPath(); ctx.arc(8 + r, y, r, 0, 6.2832); ctx.fillStyle = css(PW.C.coral); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.rect(8 + 2 * r - 1, y - 4, tw - 2 * r, 8); ctx.fillStyle = rgbaOf(PW.C.paper, 0.08); ctx.fill(); ctx.stroke();
    ctx.fillStyle = css(PW.C.coral); ctx.fillRect(8 + 2 * r - 1, y - 3, (tw - 2 * r) * t, 6);
    if (has) {
      var sx = w * 0.54, sw = w - 8 - sx, sh = clamp(Number(d.share), 0, 1);
      ctx.beginPath(); ctx.rect(sx, y - 8, sw, 16); ctx.fillStyle = rgbaOf(PW.C.paper, 0.08); ctx.fill(); ctx.stroke();
      ctx.fillStyle = css(PW.C.amber); ctx.fillRect(sx + 1, y - 7, Math.max(sh > 0 ? 1.5 : 0, (sw - 2) * sh), 14);
    }
  }
  function drawTools() {
    if (!toolNodes.length || !built[active]) return;
    for (var i = 0; i < toolNodes.length; i++) {
      var nd = toolNodes[i], d = null;
      try { d = nd.fn.call(defs[active].tools, params[active]); } catch (e) { d = null; }
      if (!d) continue;
      if (nd.id === 'hill') drawHill(nd.cv, d); else drawHeat(nd.cv, d);
      var note = d.note ? String(d.note) : '';
      if (nd.note.textContent !== note) nd.note.textContent = note;
    }
  }

  // "The old model": the ghost's caption, while the island's ghost toggle is on.
  var ghostFor = '';
  function syncGhost() {
    var box = ui.ghost;
    if (!box) return;
    var def = defs[active], g = def && def.ghost, p = params[active];
    var on = !!(g && g.text && p && p.ghost === true && !overview);
    if (on) list(def.controls).forEach(function (c) { if (c && c.key === 'ghost' && !whenOk(c, p)) on = false; });
    var key = on ? String(active) : '';
    box.hidden = !on;
    if (key === ghostFor) return;
    ghostFor = key;
    if (ui.ghostText) ui.ghostText.textContent = on ? String(g.text) : '';
    if (ui.ghostGo) {
      var of = on ? Math.round(Number(g.of)) : 0;
      if (!(of >= 1 && of < active && exists(of))) of = 0;
      ui.ghostGo.hidden = !of;
      ui.ghostGo.textContent = '';
      if (of) {
        ui.ghostGo.appendChild(el('span', 'open-go-n', String(of)));
        ui.ghostGo.appendChild(el('span', '', titleFor(of, effLens())));
        spoken(ui.ghostGo, trf('Go to {0}', stationName(of)));
        ui.ghostGo.onclick = function () { goTo(of); };
      }
    }
  }

  // ---- the text layer: the island as it is now, in words
  //
  // Built from what the island already says (name, question, text, control labels, readout, tool notes, ghost
  // caption): a list of English sentences, each translated on its own like any other text of the page.
  function describeParts(n) {
    var def = defs[n], out = [];
    if (!def) return out;
    var p = params[n], L = n === active ? effLens() : lens, xp = L === 'explore';
    var top = xp ? 1 : (L === 'study' ? 2 : 3);
    out.push(trf('Island {0} of {1}: {2}.', n, N, titleFor(n, L)));
    var lead = xp ? hookOf(def) : String(def.tagline || '');
    if (lead) out.push(lead);
    var text = String((xp && def.explore && def.explore.text) || def.text || '');
    if (text) out.push(text);
    var rows = [];
    modeControls(def, p).forEach(function (mc) {
      var c = mc.c, v = p[c.key], t;
      if (mc.lvl > top || c.type === 'button') return;
      t = valueText(c, v);
      rows.push(trf('{0}: {1}.', xp && c.plain ? String(c.plain) : String(c.label), t));
    });
    if (rows.length) { out.push('Settings now:'); out = out.concat(rows); }
    if (built[n] && !testing) {
      rows = readoutRows(n).map(function (r) { return trf('{0}: {1}.', r[0], r[1]); });
      if (rows.length) { out.push('Readings now:'); out = out.concat(rows); }
      if (snd.on && def.soundNote && typeof def.sound === 'function') out.push(String(def.soundNote));     // what the sound means, in words
      if (def.tools && typeof def.tools === 'object') Object.keys(def.tools).forEach(function (id) {
        var d = null;
        try { d = typeof def.tools[id] === 'function' ? def.tools[id].call(def.tools, p) : null; } catch (e) { d = null; }
        if (d && d.note) out.push(String(d.note));
      });
    }
    var g = def.ghost;
    if (g && g.text && p.ghost === true && list(def.controls).every(function (c) { return !c || c.key !== 'ghost' || whenOk(c, p); })) out.push(String(g.text));
    return out;
  }

  // A control's value in words: On or Off, the option's label, or the number with its unit.
  function valueText(c, v) {
    if (c.type === 'toggle') return v ? 'On' : 'Off';
    if (c.type === 'select') {
      var t = String(v);
      optionList(c).forEach(function (o) { if (o.value === v) t = o.label; });
      return t;
    }
    var d = decimals(c.step), same = Math.abs(v - Number(Number(v).toFixed(d))) < 1e-9;
    return (same ? Number(v).toFixed(d) : numText(v)) + (c.unit ? (c.unit === '°' ? '°' : ' ' + c.unit) : '');
  }

  PW.describe = function (n) {
    n = n === undefined ? active : Math.round(Number(n));
    return describeParts(n).map(function (s) { return tr(s) + gapAfter(s); }).join('').trim();
  };
  // A tagline or a note may end without a full stop: one goes in between it and the next sentence.
  function gapAfter(s) { return /[.!?:…]\s*$/.test(s) ? ' ' : '. '; }

  // The readout rows the lens shows for island n, as [label, value] strings.
  function readoutRows(n) {
    var def = defs[n], rows = def && built[n] ? safe(def, 'readout', [params[n]]) : null;
    var keep = (n === active ? effLens() : lens) === 'explore' ? clamp(Math.round(Number(def && def.readoutCore)) || 2, 1, 5) : 5;
    return list(rows).filter(function (r) { return Array.isArray(r); }).slice(0, keep).map(function (r) { return [String(r[0]), String(r[1])]; });
  }

  // #scene-desc: what the 3D view's description points to. Rewritten when the island, the lens or the language
  // changes and when a control settles, never every frame.
  function syncDesc() {
    if (!ui.desc) return;
    ui.desc.textContent = '';
    if (overview) return;
    describeParts(active).forEach(function (s) {
      ui.desc.appendChild(el('span', '', s));
      ui.desc.appendChild(document.createTextNode(gapAfter(s)));
    });
  }

  // After a control settles, the live region reads out the readout rows that changed: one second after the last
  // move, never during a drag, at most one message every two seconds, nothing in a hidden tab.
  var settle = { timer: 0, base: null, n: 0, held: false, shown: null, shownFor: 0 };
  function controlMoved() {
    if (!ui.live || testing) return;
    if (!settle.base || settle.n !== active) { settle.base = settle.shownFor === active && settle.shown ? settle.shown : readoutRows(active); settle.n = active; }
    clearTimeout(settle.timer);
    settle.timer = setTimeout(controlSettled, 1000);
  }
  function controlSettled() {
    if (!settle.base) return;
    if (settle.n !== active || overview || document.hidden) { settle.base = null; return; }
    var wait = settle.held ? 300 : 2000 - (clockNow() - saidAt);
    if (wait > 0) { clearTimeout(settle.timer); settle.timer = setTimeout(controlSettled, Math.min(wait, 2000)); return; }
    var was = {}, out = [];
    settle.base.forEach(function (r) { was[r[0]] = r[1]; });
    settle.base = null;
    readoutRows(active).forEach(function (r) { if (was[r[0]] !== r[1]) out.push(trf('{0}: {1}.', r[0], r[1])); });
    syncDesc();
    if (tableOpen) renderTable();
    if (out.length) say(out);
  }

  function restartAnim(node, cls) {
    if (!node || !node.classList || reduce) return;
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }

  // About four times a second while an island is visited in Explore and not paused: has the step on show been
  // done? Only the first step not yet won is asked, and not while the win line of the step before is still on
  // show. Once done() has returned true the step is won for good and its done() is never called again, so a
  // station is free to clear its own record afterwards.
  function checkQuest() {
    if (effLens() !== 'explore') return;
    // A quest is won by doing: nothing counts until the visitor has touched a control on this island.
    if (!touched[active]) return;
    var q = questOf(active);
    if (!q || q.st.phase === 'win') return;
    var i = q.st.won.indexOf(false), ok = false;
    if (i < 0) return;
    try { ok = q.steps[i].done(params[active]) === true; }
    catch (e) {
      if (!questErr[active]) { questErr[active] = true; console.error('[Science Trail] station ' + active + ' failed in quest step ' + (i + 1), e); }
    }
    if (ok) winStep(active, i);
  }

  function winStep(n, i) {
    var q = questOf(n);
    if (!q || q.st.won[i]) return;
    var st = q.st, step = q.steps[i];
    st.won[i] = true;
    st.show = i;
    st.phase = 'win';
    var all = st.won.indexOf(false) < 0;
    if (!all) saveProgress();       // the step is remembered: after a reload the next one is waiting
    if (all) {
      // The island is stamped: on its dot, in the map, on its sign, and for good.
      stamps[n] = true;
      saveProgress();
      syncSeen();
      titlesDirty = true;
      restartAnim(dots[n], 'stamp-in');
    }
    if (!reduce) flare = { n: n, t: 0 };
    if (n === active) {
      renderQuest(); restartAnim(ui.quest, 'pop'); syncOpen();
      var wb = betOf(defs[n]);
      if (wb && bets[n] !== undefined && betSettled(wb, q)) restartAnim(ui.bet, 'pop');
    }
    var eb = betOf(defs[n]);
    if (eb && betSettled(eb, q)) enterRecall(n);
    say(all ? trf('Quest done. {0} Island stamped.', String(step.win || '')) : trf('Step {0} done. {1}', i + 1, String(step.win || '')));
    if (all) return;
    // The win line stays long enough to read 22 words (about six seconds), then the next step takes its place.
    setTimeout(function () {
      if (questState[n] !== st || st.show !== i) return;
      st.show = i + 1;
      st.phase = 'ask';
      if (n === active) { renderQuest(); say(trf('Quest, step {0}: {1}', i + 2, q.steps[i + 1].ask)); }
    }, 6000);
  }

  // ---- tasks: checked steps for Study and Expert, and the island's "why"
  //
  // def.tasks = [{ text, guess | done | score, at, hint }]: a number to predict before the run, a thing to do, or a
  // number to push as far as it goes. def.why = { q, options, answer, because }: a second question, asked once the
  // island's first check is won. All optional; "Checked tasks: Off" in the map drawer puts Study back as it was.
  function tasksOn() { return storeGet(TASKS_STORE) !== '0'; }

  function taskKind(t) {
    if (!t || !t.text) return '';
    if (t.guess && typeof t.guess.value === 'function') return 'guess';
    if (t.score && typeof t.score.value === 'function') return 'score';
    return typeof t.done === 'function' ? 'done' : '';
  }

  // The tasks of island n with the visitor's record, or null. off: read them even when the switch is off (the log).
  function tasksOf(n, off) {
    var ts = (off || tasksOn()) ? list(defs[n] && defs[n].tasks).filter(taskKind).slice(0, 8) : [];
    if (!ts.length) return null;
    var st = taskState[n] || (taskState[n] = { won: [], seen: [], tries: [], miss: [], best: [] });
    st.seen = st.seen || [];
    ts.forEach(function (t, i) {
      st.won[i] = !!st.won[i]; st.seen[i] = !!st.seen[i]; st.tries[i] = st.tries[i] || 0; st.miss[i] = st.miss[i] || 0;
      if (typeof st.best[i] !== 'number') st.best[i] = null;
    });
    var now = taskNow[n];
    if (!now) {
      var first = -1;
      ts.forEach(function (t, i) { if (first < 0 && !taskPassed(st, i)) first = i; });
      // guess: the number locked in. last: what the card shows of the last attempt. seen: set-ups whose result has
      // been on screen (run form). used: `then` set-ups locked in. m: misses since the task was (re)started.
      // fresh: a control moved or the run restarted since the task came on show. own, sawNull, v0: a score attempt
      // in the making (see checkTasks).
      now = taskNow[n] = { show: first < 0 ? ts.length - 1 : first, guess: null, last: null, seen: [], used: [], m: 0, armed: false, note: '',
        fresh: true, own: false, sawNull: false, v0: null, retry: false };
    }
    return { list: ts, st: st, now: now };
  }

  // A task is passed when it is won, or when its worked line has been shown after the set-ups ran out ("seen").
  function taskPassed(st, i) { return !!(st.won[i] || (st.seen && st.seen[i])); }
  // Another task comes on show: nothing of the one before carries over, and a run already going does not count.
  function showTask(now, i) {
    now.show = i; now.guess = null; now.last = null; now.note = ''; now.m = 0; now.used = []; now.retry = false;
    now.fresh = false; now.own = false; now.sawNull = false; now.v0 = null; now.hintOn = false; now.let = ''; now.holdT = 0; now.cand = null;
  }

  function whyOf(def) {
    var y = def && def.why;
    if (!y || !y.q || !Array.isArray(y.options) || y.options.length < 3 || y.options.length > 4 || !Array.isArray(y.because)) return null;
    var a = Math.round(Number(y.answer));
    return a >= 0 && a < y.options.length ? { q: y.q, options: y.options, answer: a, because: y.because, explore: y.explore !== false } : null;
  }

  // The settings as one string: a prediction counts only for settings whose result has not been on screen.
  function setupKey(n, p) {
    p = p || params[n];
    return list(defs[n].controls).filter(function (c) { return c && c.key !== undefined && c.type !== 'button'; })
      .map(function (c) { return String(p[c.key]); }).join('|');
  }

  function taskNum(v, unit) { return tableNum(v) + (unit ? (unit === '°' || unit === '%' ? unit : ' ' + unit) : ''); }

  // "Set it up": the task's own settings, taken like a link's (clamped, selects checked), on a fresh run that waits.
  function applyAt(n, at) {
    var q = atValues(n, at);
    for (var k in q) params[n][k] = q[k];
    touched[n] = true;
  }
  // The island's values with a set-up laid over them, as a new object: nothing on the island changes.
  function atValues(n, at) {
    var p = {}, k;
    for (k in params[n]) p[k] = params[n][k];
    list(defs[n].controls).forEach(function (c) {
      if (!c || c.key === undefined || c.type === 'button' || !at || !Object.prototype.hasOwnProperty.call(at, c.key)) return;
      var v = c.type === 'toggle' ? !!at[c.key] : (c.type === 'select' || lens !== 'expert' ? startValue(c, at[c.key]) : typedValue(c, Number(at[c.key])));
      if (v !== undefined) p[c.key] = v;
    });
    return p;
  }

  // guess.then: the prediction is about a set-up the visitor is not at. The set-ups of the list, and the one to ask
  // now: the first not yet locked in, or -1 when all are spent. Only a lock-in uses a set-up up.
  function thenList(t) { return list(t && t.guess && t.guess.then).filter(function (o) { return o && typeof o === 'object'; }); }
  function thenPick(n, t, now) {
    var th = thenList(t), from = now.thenI || 0;
    for (var j = 0; j < th.length; j++) {
      var i = (from + j) % th.length;
      if (now.used.indexOf(i) < 0) return i;
    }
    return -1;
  }
  // A set-up in words, from the labels and units of the controls it names: "Length: 2 m".
  // With `from` (the anchor set-up of the task text) only what differs from it is listed. A minus is a true minus sign.
  function thenWords(n, at, from) {
    var q = atValues(n, at), f = from && typeof from === 'object' ? atValues(n, from) : null, out = [];
    list(defs[n].controls).forEach(function (c) {
      if (!c || c.key === undefined || c.type === 'button' || !Object.prototype.hasOwnProperty.call(at, c.key)) return;
      if (f && Object.prototype.hasOwnProperty.call(from, c.key) && f[c.key] === q[c.key]) return;
      out.push(trf('{0}: {1}', String(c.label), valueText(c, q[c.key]).replace(/-(?=[\d.])/g, '\u2212')));
    });
    return out;
  }
  // Keeps a box of the card in sight after it has grown: its foot is brought into the card's window, never at the
  // cost of its head.
  function keepInView(box) {
    var sc = $('card-scroll');
    if (!sc || !box || box.hidden) return;
    var a = sc.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (b.top < a.top) sc.scrollTop -= a.top - b.top;
    else if (b.bottom > a.bottom) sc.scrollTop += Math.min(b.bottom - a.bottom, b.top - a.top);
  }

  // The run starts again and waits: nothing of the result shows before the prediction is locked in.
  function holdRun() {
    restart();
    setPaused(true);
    renderReadout(); drawTools(); drawGraph();
  }

  // A control moved while a prediction is being made: the run waits for the lock-in.
  function taskControlMoved(c) {
    var T = effLens() === 'explore' ? null : tasksOf(active);
    var w = whyNow[active];
    if (w && w.done && w.open) { w.open = false; renderWhy(); }      // an answered "why" makes room for the controls
    if (!T) return;
    var now = T.now, t = T.list[now.show], kind = taskKind(t);
    now.fresh = true;
    now.holdT = 0;
    if (kind === 'score') {
      // The visitor's own change starts an attempt. A slider, select or toggle starts a new run; a button is its own
      // start, and the number of the run before may still be on show: it must go, or change, before one counts.
      // So nothing already in flight, and nothing the engine started, is ever counted.
      var isBtn = !!c && c.type === 'button';
      if (!isBtn) restart();
      var v = taskCall(active, t.score.value, t.score);
      now.own = true; now.btn = isBtn; now.sawNull = false; now.v0 = typeof v === 'number' && isFinite(v) ? v : null;
      now.cand = null; now.candT = 0;
      if (now.note) { now.note = ''; renderTasks(true); }
      return;
    }
    if (kind !== 'guess' || T.st.won[now.show]) return;
    var runForm = !thenList(t).length;
    if (now.guess) {
      // The set-up changed after the lock-in: the number that comes would not be the one predicted. The lock-in is
      // taken back, with no miss; a `then` set-up is free again. A button is not a setting and changes nothing here.
      if (c && c.type === 'button') return;
      if (now.guess.then !== undefined) {
        var u = now.used.indexOf(now.guess.then);
        if (u >= 0) now.used.splice(u, 1);
        now.thenI = now.guess.then;
      }
      now.guess = null; now.last = null;
      now.note = SETUP_CHANGED;
      if (runForm) holdRun();
      renderTasks(true);
      say(SETUP_CHANGED);
      return;
    }
    if (!now.armed) return;
    if (!runForm) return;      // the prediction is about another set-up: this one may run
    now.note = ''; now.let = '';
    holdRun();
    renderTasks();
  }
  var DONE_HOLD = 1500, SCORE_STILL = 450;       // ms: a done state must last this long; a score must stand still this long
  var SETUP_CHANGED = 'You changed the set-up. Predict again.';
  var LET_RUN = 'You let this one run. Change a setting, then predict.';

  function taskCall(n, fn, self) {
    try { return fn.call(self, params[n]); }
    catch (e) {
      if (!questErr['t' + n]) { questErr['t' + n] = true; console.error('[Science Trail] station ' + n + ' failed in a task', e); }
    }
    return null;
  }

  // Like taskCall, with the values to judge given: a `then` set-up is judged before it is applied.
  function taskCallWith(n, fn, self, p) {
    try { return fn.call(self, p); }
    catch (e) {
      if (!questErr['t' + n]) { questErr['t' + n] = true; console.error('[Science Trail] station ' + n + ' failed in a task', e); }
    }
    return null;
  }
  var taskFold = false;       // the task box folded to its first line, for this session

  function winTask(n, i, line) {
    var T = tasksOf(n);
    if (!T) return;
    var first = !T.st.won[i];
    T.st.won[i] = true;
    if (T.st.seen) T.st.seen[i] = false;      // won now: no longer only "seen"
    saveProgress();
    if (n === active) { renderQuest(); restartAnim(ui.tasks, 'pop'); }
    say(first ? ['Task done.'].concat(line || []) : [].concat(line || []));
  }

  // Four times a second, with the quest: has the task on show been done, or its number been measured?
  function checkTasks() {
    if (effLens() === 'explore') return;
    var T = tasksOf(active);
    if (!T) return;
    var i = T.now.show, t = T.list[i], kind = taskKind(t), now = T.now, v, r;
    renderTasks();      // "Set it up" goes once the controls sit on the set-up
    if (kind === 'done') {
      // Won by doing: a state that was already true when the step came on show does not count until a control moves or the run restarts.
      if (T.st.won[i]) return;
      // It must stay true for a moment with the controls at rest: a slider dragged through the answer does not win.
      if (touched[active] && now.fresh && taskCall(active, t.done, t) === true) {
        if (!now.holdT) now.holdT = clockNow();
        if (clockNow() - now.holdT >= DONE_HOLD) { now.note = ''; now.holdT = 0; winTask(active, i, t.say ? String(t.say) : ''); return; }
      } else now.holdT = 0;
      // A run that cannot do it says so at once, for as long as that holds.
      r = typeof t.none === 'function' ? taskCall(active, t.none, t) : '';
      r = typeof r === 'string' ? r : '';
      if (r !== now.note) { now.note = r; renderTasks(true); if (r) say(r); }
      return;
    }
    var o = kind === 'guess' ? t.guess : t.score;
    v = taskCall(active, o.value, o);
    var have = typeof v === 'number' && isFinite(v);
    if (kind === 'score') {
      // An attempt is the first number of the run that the visitor's own change of a control started, while this
      // task was on show. A run left over, or one from a link, a restart or the arrival, is not one.
      if (!now.own) return;
      if (!have) {
        now.sawNull = true; now.cand = null;
        r = typeof o.none === 'function' ? taskCall(active, o.none, o) : null;
        if (typeof r === 'string' && r) { now.own = false; now.note = r; now.last = null; renderTasks(true); say(r); }      // this run does not count, and why
        return;
      }
      if (!touched[active] || (now.btn && !now.sawNull && v === now.v0)) return;
      // The number counts once it has stood still for half a second: at once on an island that needs no run, at the
      // end of the run where the island holds its number back until then.
      if (v !== now.cand) { now.cand = v; now.candT = clockNow(); return; }
      if (clockNow() - now.candT < SCORE_STILL) return;
      now.own = false;
      now.note = '';
      var low = o.better === 'low', b = T.st.best[i], goal = Number(o.goal);
      if (b === null || (low ? v < b : v > b)) T.st.best[i] = v;
      T.st.tries[i]++;
      var hit = !isFinite(goal) || (low ? v <= goal : v >= goal);
      now.last = { v: v, hit: hit };
      if (active === dailyToday()) { daily.tries++; if (daily.best === null || (low ? v < daily.best : v > daily.best)) daily.best = v; }
      if (hit && !T.st.won[i]) winTask(active, i, [trf('This run: {0}.', taskNum(v, o.unit))].concat(t.say ? [String(t.say)] : []));
      else { saveProgress(); renderTasks(true); say(trf('This run: {0}.', taskNum(v, o.unit))); }
      return;
    }
    var then = thenList(t);
    if (!have) {
      // A run that can no longer give the number frees the card at once: guess.none says so (with its reason, if
      // it gives one); without it, 30 s with nothing.
      if (now.guess && !T.st.won[i]) {
        r = typeof o.none === 'function' ? taskCall(active, o.none, o) : (tActive > 30 ? true : null);
        if (r === true || (typeof r === 'string' && r)) {
          if (then.length && now.guess.then !== undefined) now.used.splice(now.used.indexOf(now.guess.then), 1);      // not a try: the set-up is not used up
          now.guess = null;
          now.last = { none: typeof r === 'string' ? r : NO_NUMBER };
          renderTasks(true);
          say(now.last.none);
        }
      }
      return;
    }
    // Run form: the number is on screen now, so these settings are spent, whether or not a prediction was locked in.
    if (!then.length) {
      var key = setupKey(active);
      if (now.seen.indexOf(key) < 0) {
        now.seen.push(key); if (now.seen.length > 40) now.seen.shift();
        // The visitor was making a prediction and let the run go on without locking in: say so at once.
        if (now.armed && !now.guess && !now.last && !T.st.won[i]) { now.let = key; now.note = LET_RUN; renderTasks(true); say(LET_RUN); }
      }
    }
    if (!now.guess || T.st.won[i]) return;
    var said = now.guess.v, tol = Number(o.tol), tolAbs = Number(o.tolAbs) > 0 ? Number(o.tolAbs) : -1;
    var off = Math.abs(said - v) / Math.max(Math.abs(v), 1e-12), ok = off <= tol || Math.abs(said - v) <= tolAbs, wrong = '', wrongBy = Infinity;
    T.st.tries[i]++;
    if (!ok) {
      T.st.miss[i]++;
      now.m++;
      // A known wrong model that gives the number the visitor typed: its line says what went wrong.
      list(o.wrong).forEach(function (wm) {
        if (!wm || typeof wm.value !== 'function' || !wm.say) return;
        var wv = taskCall(active, wm.value, wm);
        if (typeof wv !== 'number' || !isFinite(wv)) return;
        var wd = Math.abs(said - wv);
        // Of the models that give the number typed, the nearest one speaks.
        if ((wd / Math.max(Math.abs(wv), 1e-12) <= tol || wd <= tolAbs) && wd < wrongBy) { wrongBy = wd; wrong = String(wm.say); }
      });
    }
    // No dead end: when the set-ups are spent (run form: after three misses) the worked line is shown and the task is "seen".
    var spent = !ok && (then.length ? thenPick(active, t, now) < 0 : now.m >= 3);
    if (spent) T.st.seen[i] = true;
    now.last = { said: said, was: v, off: off, hit: ok, wrong: wrong, spent: spent };
    now.guess = null;
    var line = trf('You said {0}. It was {1}. You were {2} % off.', taskNum(said, o.unit), taskNum(v, o.unit), Math.round(off * 100));
    if (ok) winTask(active, i, line);
    else { saveProgress(); renderQuest(); say(['Not close enough.', line].concat(wrong ? [wrong] : [])); }
  }

  var NO_NUMBER = 'This run gives no number. Change a setting, then predict again.';


  // The task box at the top of the Play tab, in Study and Expert: one task at a time.
  function renderTasks(force) {
    var box = ui.tasks, chip = ui.taskChip;
    if (!box) return;
    var T = effLens() === 'explore' || overview ? null : tasksOf(active);
    box.hidden = !T;
    if (!T) {
      box.setAttribute('data-key', '');
      if (chip) chip.hidden = true;
      // No tasks: in Study and Expert the "why" still sits below the readout, clear of the controls; in Explore it
      // keeps its place above them.
      var low = effLens() !== 'explore' && !overview && ui.readout && ui.why && ui.readout.parentNode === ui.why.parentNode;
      if (low) { if (ui.readout.nextElementSibling !== ui.why) ui.readout.parentNode.insertBefore(ui.why, ui.readout.nextSibling); }
      else if (ui.why && ui.why.parentNode === box.parentNode && box.nextElementSibling !== ui.why) box.parentNode.insertBefore(ui.why, box.nextSibling);
      return;
    }
    var now = T.now, i = now.show, t = T.list[i], kind = taskKind(t), won = T.st.won[i], seenOnly = !won && T.st.seen[i];
    var o = kind === 'guess' ? t.guess : (kind === 'score' ? t.score : null);
    var then = kind === 'guess' ? thenList(t) : [], ask = then.length && !won ? thenPick(active, t, now) : -1;
    // Phone: one line in the card's first screen says a task is waiting; a tap brings it into view.
    if (chip) {
      chip.hidden = !(narrow() && !taskPassed(T.st, i));
      if (!chip.hidden && chip._for !== active + ':' + i) { chip._for = active + ':' + i; chip.textContent = ''; chip.appendChild(el('span', 'task-chip-label', 'Task')); chip.appendChild(el('span', 'task-chip-text', 'Open the task')); }
    }
    // The task box sits right above the controls. The island's "why" goes below the readout, so that it never pushes
    // the sliders out of the card; the task box has a button that leads to it.
    var par = box.parentNode;
    if (par && ui.why && ui.why.parentNode === par && ui.readout && ui.readout.parentNode === par && ui.readout.nextElementSibling !== ui.why) par.insertBefore(ui.why, ui.readout.nextSibling);
    var atOn = kind === 'guess' && !then.length && t.at && typeof t.at === 'object' && setupKey(active, atValues(active, t.at)) === setupKey(active);
    var key = [active, i, won, seenOnly, T.st.tries[i], now.guess ? 'g' : '', now.last ? 'l' : '', now.note, effLens(), ask, now.m, now.retry, taskFold, atOn, !!now.hintOn].join(':');
    if (!force && box.getAttribute('data-key') === key) return;
    var hadFocus = box.contains(document.activeElement), wasTall = box.hidden ? 0 : box.offsetHeight;
    // A number being typed survives a redraw of the same task (the lock-in clears it itself).
    var oldField = $('task-guess'), typed = oldField && box._for === active + ':' + i ? oldField.value : '';
    box._for = active + ':' + i;
    box.setAttribute('data-key', key);
    box.textContent = '';
    box.classList.toggle('won', won);
    box.classList.toggle('folded', taskFold || (kind === 'guess' && (won || seenOnly) && !now.retry));      // a passed prediction keeps one line of its text
    function btn(text, fn, cls) {
      var b = el('button', cls || 'btn small', text);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    }
    function line(cls, text) { var e = el('p', cls, text); box.appendChild(e); return e; }
    function again() { renderQuest(); var f = box.querySelector('input, .quiz-foot button, button'); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } } }
    var L = now.last, unit = o && o.unit ? String(o.unit) : '', many = T.list.length > 1;
    var state = won ? '✓ Task done' : seenOnly ? 'Task seen' : (kind === 'score' && T.st.tries[i] ? 'Best so far' : 'Task');
    var head = el('div', 'task-head');
    head.appendChild(el('span', 'quest-label', many ? trf('{0} · {1} of {2}', state, i + 1, T.list.length) : state));
    var fold = btn(taskFold ? 'Open' : 'Fold', function () { taskFold = !taskFold; again(); }, 'btn small task-fold');
    fold.setAttribute('aria-expanded', taskFold ? 'false' : 'true');
    fold.setAttribute('aria-label', taskFold ? 'Open the task' : 'Fold the task');
    head.appendChild(fold);
    box.appendChild(head);
    line('task-text', String(t.text));
    if (taskFold) { if (String(t.text).indexOf('\\(') >= 0) typeset(box); return; }
    var foot = el('div', 'quiz-foot');
    var hasWhy = !!whyOf(defs[active]);
    // "Next": on to the next task, or to the island's "why" after the last one.
    function nextBtn() {
      if (i < T.list.length - 1) return btn('Next', function () { showTask(now, i + 1); again(); });
      return hasWhy ? btn('Next', function () { renderQuest(); if (ui.why && !ui.why.hidden) { try { ui.why.scrollIntoView({ block: 'nearest' }); } catch (e) { /* older browsers */ } var f = ui.why.querySelector('button'); if (f) f.focus(); } }) : null;
    }
    function restartTask() { now.last = null; now.guess = null; now.used = []; now.m = 0; now.retry = true; now.armed = true; again(); }
    if (kind === 'guess') {
      var how = o.how ? String(o.how) : '';
      if (L && L.none) {
        line('task-note', L.none);
        foot.appendChild(btn('Try again', function () { now.last = null; now.armed = true; again(); }));
      } else if (L) {
        line('task-result', trf('You said {0}. It was {1}. You were {2} % off.', taskNum(L.said, unit), taskNum(L.was, unit), Math.round(L.off * 100)));
        if (!L.hit) {
          line('task-note', L.spent || !then.length ? 'Not close enough.' : 'Not close enough. The next prediction is for another set-up.');
          if (L.wrong) line('task-note', L.wrong);
          if (now.m >= 1 && t.hint && !(L.spent || now.m >= 2)) line('task-note', trf('Hint: {0}', String(t.hint)));
        }
        if (how && (L.hit || L.spent || now.m >= 2)) line('task-how', how);
        if (!L.hit && L.spent) { var nb = nextBtn(); if (nb) foot.appendChild(nb); foot.appendChild(btn('Try again', restartTask)); }
        else if (!L.hit) foot.appendChild(btn('Try again', function () { now.last = null; now.armed = true; again(); }));
      } else if (!won && now.guess) {
        line('task-result', trf('Locked in: {0}. The run decides.', taskNum(now.guess.v, unit)));
      } else if (won || (seenOnly && !now.retry)) {
        if (how) line('task-how', how);
        if (!won) { var nb2 = nextBtn(); if (nb2 && i === T.list.length - 1) foot.appendChild(nb2); foot.appendChild(btn('Try again', restartTask)); }
      } else {
        if (then.length && ask >= 0) {
          // The set-up to predict for, in words. Each part is its own element: a translation takes them one by one.
          var su = el('p', 'task-setup');
          su.appendChild(el('span', 'task-setup-label', 'Predict for this set-up:'));
          // A set-up may carry its own words ("twice the herd size"), printed in place of the values.
          var words = typeof then[ask].label === 'string' && then[ask].label ? [then[ask].label] : thenWords(active, then[ask], o.from);
          if (!words.length) words = thenWords(active, then[ask]);
          words.forEach(function (w, wi) { su.appendChild(document.createTextNode(wi ? ' · ' : ' ')); su.appendChild(el('span', 'task-setup-item', w)); });
          box.appendChild(su);
        }
        var row = el('div', 'task-field'), lab = el('label', 'pin-guess-label', unit ? trf('Your prediction, in {0}', unit) : 'Your prediction'), inp = el('input', 'pin-guess');
        inp.type = 'text';
        inp.id = 'task-guess';
        inp.inputMode = 'decimal';
        inp.autocomplete = 'off';
        inp.maxLength = 24;
        lab.setAttribute('for', 'task-guess');
        // Run form: typing starts the prediction; from here the run waits each time a control moves, until the lock-in.
        inp.addEventListener('input', function () { if (!now.armed && !then.length) { now.armed = true; if (now.seen.indexOf(setupKey(active)) < 0) holdRun(); } });
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { lock(); e.preventDefault(); } });
        var lock = function () {
          var v = parseFloat(String(inp.value).replace(',', '.'));
          var at = then.length ? atValues(active, then[ask]) : params[active];
          var no = isFinite(v) && typeof o.ready === 'function' ? taskCallWith(active, o.ready, o, at) : '';
          if (!isFinite(v)) now.note = 'Type a number first.';
          else if (typeof no === 'string' && no) now.note = no;      // this set-up must not be predicted, and why
          else if (then.length) {
            // The set-up asked about is applied, clamped as a link's values are, and its first number decides.
            now.note = '';
            now.guess = { v: v, then: ask };
            tiltOff();      // a locked-in prediction is not for a moving hand to take back
            now.used.push(ask);
            now.thenI = (ask + 1) % then.length;
            applyAt(active, then[ask]);
            buildControls(defs[active], effLens());
            restart();
            setPaused(false);
            checkTasks();
            if (now.guess) say(trf('Locked in: {0}. The run decides.', taskNum(v, unit)));
          }
          else if (now.seen.indexOf(setupKey(active)) >= 0) now.note = now.let === setupKey(active) ? LET_RUN : 'You have seen the result for these settings. Change one, then predict.';
          else {
            now.note = '';
            now.guess = { v: v };
            tiltOff();
            now.armed = true;
            touched[active] = true;
            restart();
            setPaused(false);
            say(trf('Locked in: {0}. The run decides.', taskNum(v, unit)));
          }
          var keep = now.note ? inp.value : '';
          again();
          var f = $('task-guess');
          if (f && keep) { f.value = keep; }
        };
        if (typed) inp.value = typed;
        row.appendChild(lab);
        row.appendChild(inp);
        row.appendChild(btn('Lock in', lock));
        box.appendChild(row);
        if (!then.length && t.at && typeof t.at === 'object' && !T.st.tries[i] && !atOn) foot.appendChild(btn('Set it up', function () {
          applyAt(active, t.at);
          now.armed = true;
          now.note = '';
          buildControls(defs[active], effLens());
          holdRun();
          again();
        }));
      }
    } else if (kind === 'done') {
      if (won && t.say) line('task-result', String(t.say));
    } else {
      if (L) line('task-result', trf('This run: {0}.', taskNum(L.v, unit)));
      if (won && t.say) line('task-result', String(t.say));
      var mine = T.st.best[i], ours = Number(o.best), low = o.better === 'low';
      if (mine !== null) {
        var both = el('p', 'task-note');
        both.appendChild(el('span', '', trf('Your best: {0}.', taskNum(mine, unit))));
        if (isFinite(ours)) { both.appendChild(document.createTextNode(' ')); both.appendChild(el('span', '', trf('Best we found: {0}.', taskNum(ours, unit)))); }
        box.appendChild(both);
        if (isFinite(ours) && (low ? mine < ours : mine > ours)) line('task-note', 'You beat our best.');
        else if (isFinite(ours) && Math.abs(mine - ours) <= 0.02 * Math.abs(ours)) line('task-note', 'That is about as far as we got.');
      }
      if (active === dailyToday() && daily.tries > 0) {
        var dn = el('span', 'xnote');
        dn.setAttribute('role', 'status');
        foot.appendChild(btn('Copy result', function () { copyText(dailyText(), 'Result copied. It does not give your settings away.', dn); }));
        foot.appendChild(dn);
      }
    }
    if (now.note) { var nt = line('task-note bad', now.note); nt.setAttribute('role', 'status'); }
    // A task to do or a number to push: the hint is there on demand.
    if ((kind === 'done' || kind === 'score') && t.hint && !won) {
      if (now.hintOn) line('task-note', trf('Hint: {0}', String(t.hint)));
      var hb = btn('Hint', function () { now.hintOn = !now.hintOn; renderQuest(); var f = box.querySelector('.task-hint'); if (f) f.focus(); }, 'btn small task-hint');
      hb.setAttribute('aria-expanded', now.hintOn ? 'true' : 'false');
      foot.appendChild(hb);
    }
    // The island's "why" waits below the readout: one button leads to it.
    if (hasWhy && whys[active] === undefined && taskPassed(T.st, 0) && !(L && L.spent && i === T.list.length - 1)) foot.appendChild(btn('Why?', function () {
      if (!ui.why || ui.why.hidden) return;
      try { ui.why.scrollIntoView({ block: 'nearest' }); } catch (e) { /* older browsers */ }
      var f = ui.why.querySelector('button'); if (f) f.focus();
    }));
    if (many) {
      if (i > 0) foot.appendChild(btn('Earlier task', function () { showTask(now, i - 1); again(); }));
      if (i < T.list.length - 1 && taskPassed(T.st, i) && !(L && L.spent)) foot.appendChild(btn('Next task', function () { showTask(now, i + 1); again(); }));
    }
    if (foot.firstChild) box.appendChild(foot);
    if (String(t.text).indexOf('\\(') >= 0) typeset(box);
    if (hadFocus && !box.contains(document.activeElement)) { var f2 = box.querySelector('button, input'); if (f2) { try { f2.focus({ preventScroll: true }); } catch (e) { f2.focus(); } } }
    if (wasTall && box.offsetHeight > wasTall + 2) keepInView(box);
  }

  // The island's "why": asked once its first check is won (Explore: the quest; Study and Expert: the first task,
  // or the quest where there are no tasks). The first pick is the one kept; a wrong pick shows why it fails and
  // the others stay open. Never beside a bet still to place or a question from earlier.
  var whyNow = {};            // n -> { picked: [indices tried this visit], done }
  var whyUnfold = {};         // n -> true: the folded "why" of an island with no tasks has been opened
  function renderWhy() {
    var box = ui.why;
    if (!box) return;
    var y = overview ? null : whyOf(defs[active]), n = active, xp = effLens() === 'explore';
    if (y && xp && !y.explore) y = null;         // an island may keep its "why" out of Explore
    var T = y && !xp ? tasksOf(n) : null;
    // Study and Expert on an island with no tasks: the "why" is on offer from arrival, folded to its question.
    var free = !!y && !xp && !T;
    var earned = !!y && (T ? taskPassed(T.st, 0) : (free || !!stamps[n]));
    var betOpen = ui.bet && !ui.bet.hidden && bets[n] === undefined;
    var w = whyNow[n];
    var on = earned && !ask && !betOpen && (whys[n] === undefined || !!w);
    box.hidden = !on;
    var folded = free && !w && !whyUnfold[n];
    var key = on ? n + ':' + (w ? w.picked.join(',') + (w.open ? 'o' : 'c') : '') + (free ? (folded ? 'F' : 'U') : '') : '';
    if (box.getAttribute('data-key') === key) return;
    box.setAttribute('data-key', key);
    box.textContent = '';
    box.classList.remove('right', 'wrong', 'shut');
    if (!on) return;
    w = w || { picked: [], done: false, open: true };
    box.classList.toggle('right', w.done);
    if (w.done) {
      // Answered: one line, the question with its tick. A press opens the answer again.
      box.classList.toggle('shut', !w.open);
      var top = el('button', 'why-line');
      top.type = 'button';
      top.setAttribute('aria-expanded', w.open ? 'true' : 'false');
      top.appendChild(el('span', 'bet-label', '✓ Right'));
      top.appendChild(el('span', 'why-q', String(y.q)));
      top.addEventListener('click', function () { w.open = !w.open; renderWhy(); var f = box.querySelector('button'); if (f) f.focus(); });
      box.appendChild(top);
      if (w.open) {
        box.appendChild(el('p', 'bet-mine', String(y.options[y.answer])));
        if (y.because[y.answer]) box.appendChild(el('p', 'bet-miss', String(y.because[y.answer])));
      }
      return;
    }
    if (free && !w.picked.length) {
      // One line, the question: a press opens the options, another folds them away again.
      box.classList.toggle('shut', folded);
      var ask1 = el('button', 'why-line');
      ask1.type = 'button';
      ask1.setAttribute('aria-expanded', folded ? 'false' : 'true');
      ask1.appendChild(el('span', 'bet-label', 'Why?'));
      ask1.appendChild(el('span', 'why-q', String(y.q)));
      ask1.addEventListener('click', function () { whyUnfold[n] = folded; renderWhy(); var f = box.querySelector('button'); if (f) f.focus(); if (folded) keepInView(box); });
      box.appendChild(ask1);
      if (folded) return;
    } else {
      box.appendChild(el('span', 'bet-label', 'Why?'));
      box.appendChild(el('p', 'quiz-q', String(y.q)));
    }
    var last = w.picked.length ? w.picked[w.picked.length - 1] : -1;
    if (last >= 0) {
      box.appendChild(el('p', 'bet-miss', trf('Not "{0}". {1}', String(y.options[last]), String(y.because[last] || ''))));
    }
    var row = el('div', 'bet-row');
    y.options.forEach(function (text, i) {
      if (w.picked.indexOf(i) >= 0) return;
      var bt = el('button', 'btn bet-btn', String(text));
      bt.type = 'button';
      bt.addEventListener('click', function () {
        whyNow[n] = w;
        if (whys[n] === undefined) { whys[n] = i; saveBets(); enterRecall('w' + n); }
        w.picked.push(i);
        w.done = i === y.answer;
        w.open = true;
        say(w.done ? ['Right.', String(y.because[i] || '')] : [trf('Not "{0}". {1}', String(text), String(y.because[i] || ''))]);
        renderWhy();
        var f = box.querySelector('button');
        if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
        keepInView(box);
        restartAnim(box, 'pop');
      });
      row.appendChild(bt);
    });
    box.appendChild(row);
  }

  function setText(node, text) {
    if (!node) return;
    clearMath(node);
    node.textContent = text;
    if (text.indexOf('\\(') >= 0) typeset(node);
  }

  // Draws the card for the active island in the lens in force. It reads the demo, it never resets it.
  function renderCard() {
    var def = defs[active];
    var part = partOf(active);
    var L = effLens();
    var col = PW.levelColor(active);
    var c = rgb(col);
    var root = document.documentElement;
    root.style.setProperty('--level', css(col));
    root.style.setProperty('--level-tint', 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.13)');
    if (document.body) document.body.setAttribute('data-lens', lens);
    if (ui.card) ui.card.setAttribute('data-lens', L);
    var stop = onTour() ? tour.indexOf(active) : -1;
    if (ui.step) {
      ui.step.textContent = stop >= 0
        ? 'Short tour · stop ' + (stop + 1) + ' of ' + tour.length + ' · island ' + active
        : L === 'explore' ? trf('Island {0} of {1} · {2}', active, N, part.name) : trf('Island {0} of {1} · Part {2} · {3}', active, N, part.id, part.name);
    }
    if (ui.title) ui.title.textContent = titleFor(active, L);
    if (canvas) {
      canvas.setAttribute('aria-label', overview
        ? '3D view of the whole trail: ' + N + ' islands on a rising spiral'
        : def && def.tagline ? trf('3D view of island {0}, {1}: {2}', active, titleFor(active, L), def.tagline) : trf('3D view of island {0}, {1}', active, titleFor(active, L)));
    }
    // Explore opens with the question (the tagline stands in for an island without one); Study has it under the title.
    var hook = L === 'explore' ? hookOf(def) : (L === 'study' && def && def.hook ? String(def.hook) : '');
    if (ui.hook) { ui.hook.textContent = hook; ui.hook.hidden = !hook; }
    var deepLens = L !== 'explore';
    if (ui.tagline) { ui.tagline.textContent = def && def.tagline ? def.tagline : ''; ui.tagline.hidden = !(deepLens && def && def.tagline); }
    if (ui.law) { ui.law.textContent = def && def.law ? def.law : ''; ui.law.hidden = !(deepLens && def && def.law); }
    if (ui.text) {
      var fl = def ? null : fileOf[active];
      ui.text.textContent = def ? (def.text || '') : !fl ? 'This island is still being built.'
        : fl.state === 'failed' ? 'This island did not load. Check your connection, then try again.' : 'Loading…';
      ui.text.hidden = !deepLens && !!def;
      if (!ui.retry && ui.text.parentNode) {
        ui.retry = el('button', 'btn small', 'Try again');
        ui.retry.type = 'button';
        ui.retry.id = 'card-retry';
        ui.retry.addEventListener('click', function () { wantIsland(active); renderCard(); });
        ui.text.parentNode.insertBefore(ui.retry, ui.text.nextSibling);
      }
      if (ui.retry) ui.retry.hidden = !(fl && fl.state === 'failed');
    }
    syncSaw();
    renderQuest();
    var facts = !deepLens && def && def.deep ? list(def.deep.facts) : [];
    if (ui.fact) ui.fact.hidden = !facts.length;
    setText(ui.factText, facts.length ? String(facts[0]) : '');
    if (ui.deeper) {
      ui.deeper.hidden = !(lens === 'explore' && def);
      ui.deeper.textContent = deepLens ? 'Back to Explore' : 'Go deeper';
    }
    renderLinks(L);
    renderPin();
    buildControls(def, L);
    if (ui.readout) ui.readout.textContent = '';
    readoutNodes = [];
    readoutClock = 1;
    // Back and Next follow the short tour while the visitor is on it. At its last stop Next opens all the islands.
    var toNext = stepFrom(active, 1), tourEnd = onTour() && !toNext && active < N;
    if (ui.back) ui.back.disabled = !stepFrom(active, -1);
    if (ui.next) {
      ui.next.disabled = !toNext && !tourEnd;
      // Explore: the way on is the next island's question.
      var tease = L === 'explore' && (toNext || tourEnd);
      ui.next.textContent = tease ? '' : (tourEnd ? 'See all ' + N : 'Next');
      ui.next.classList.toggle('teaser', !!tease);
      if (tease && tourEnd) {
        ui.next.appendChild(el('span', 'next-main', 'The short tour ends here'));
        ui.next.appendChild(el('span', 'next-hook', 'See all ' + N + ' islands'));
      } else if (tease) {
        ui.next.appendChild(el('span', 'next-main', trf('Next: {0}', titleFor(toNext, 'explore'))));
        if (hookOf(defs[toNext])) ui.next.appendChild(el('span', 'next-hook', hookOf(defs[toNext])));
      }
    }
    if (ui.restart) ui.restart.disabled = !def;
    if (ui.pause) ui.pause.disabled = !def;
    // Expert only: the seed row, and Step while paused. "Copy link" is there in every lens.
    var xp = L === 'expert' && !!def;
    if (ui.seedRow) ui.seedRow.hidden = !xp;
    if (ui.copyRow) ui.copyRow.hidden = !def;
    if (ui.copyNote) ui.copyNote.textContent = '';
    if (ui.seed) ui.seed.value = String(rng.seed);
    if (ui.fixed) ui.fixed.checked = rng.fixed;
    if (ui.stepBtn) ui.stepBtn.hidden = !(xp && paused);
    for (var n = 1; n <= N; n++) {
      var here = n === active && !overview;
      if (dots[n]) { if (here) dots[n].setAttribute('aria-current', 'step'); else dots[n].removeAttribute('aria-current'); }
      if (mapRows[n]) { if (n === active) mapRows[n].setAttribute('aria-current', 'step'); else mapRows[n].removeAttribute('aria-current'); }
    }
    renderStrip();
    syncTabs();
    syncGraph();
    showActiveDot();
    showHint();
    syncDesc();
    syncRead();
  }

  // ---- lenses

  function syncLensUi() {
    if (document.body) document.body.setAttribute('data-lens', lens);
    list(ui.lensBtns).forEach(function (b) {
      var on = b.getAttribute('data-lens') === lens;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    list(ui.choices).forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-choice') === lens ? 'true' : 'false');
    });
  }

  // Redraws the card and the overlays for a new lens. The demo runs on untouched.
  function renderLens() {
    syncLensUi();
    theoryFor = tryFor = hoodFor = '';
    graph.user = null;
    fixAcc = 0;
    syncSeen();         // Explore has plainer names for some islands
    renderCard();
    if (ui.scroll) ui.scroll.scrollTop = 0;
    threadsDirty = true;
    if (overview && camera) { goal.dist = fitDist(); goal.ty = ovMid() + ovLift; }
  }

  function setLens(name) {
    if (LENSES.indexOf(name) < 0) return;
    var changed = name !== lens || deeper !== 0;
    lens = name;
    lensStored = true;
    storeSet(LENS_STORE, lens);
    if (!changed) { syncLensUi(); return; }
    stopReading();
    if (sweep.busy || sweep.open || sweep.show) { endSweep(false); sweep.open = false; }
    deeper = 0;
    if (lens === 'explore' && enterExplore(active)) restart();
    renderLens();
    say(lens.charAt(0).toUpperCase() + lens.slice(1) + ' lens.');
  }

  PW.lens = function () { return lens; };
  PW.setLens = function (name) {
    setLens(String(name));
    if (welcome.open) closeWelcome();       // a script that sets the lens has made the choice
    return lens;
  };

  // "Go deeper": this island in Study, until the visitor leaves it. The stored lens stays Explore.
  function setDeeper(on) {
    deeper = on ? active : 0;
    if (!on && enterExplore(active)) restart();
    renderLens();
    say(on ? 'This island in the Study lens.' : 'Back to the Explore lens.');
    if (on && ui.tab.play && ui.tabs && !ui.tabs.hidden) ui.tab.play.focus();
  }

  var menuOpen = false;
  function setMenu(on) {
    menuOpen = !!on;
    if (ui.bar) ui.bar.classList.toggle('menu-open', menuOpen);
    if (ui.menu) ui.menu.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
  }

  function setPaused(on) {
    paused = !!on;
    if (paused && snd.live) soundQuiet();
    if (!ui.pause) return;
    ui.pause.textContent = paused ? 'Resume' : 'Pause';
    ui.pause.classList.toggle('on', paused);
    if (ui.stepBtn) ui.stepBtn.hidden = !(paused && lens === 'expert' && !!defs[active]);
  }

  // ---- welcome and About

  // While the panel is open the page behind it is out of reach of the keyboard and of assistive technology.
  function setBackdropInert(on) {
    var kids = document.body ? document.body.children : [];
    for (var i = 0; i < kids.length; i++) {
      var e = kids[i];
      if (e === ui.welcome || e.tagName === 'SCRIPT' || e.tagName === 'STYLE') continue;
      try { e.inert = on ? true : (e === ui.map ? !mapOpen : false); } catch (err) { /* older browsers: the Tab trap still holds */ }
    }
  }

  function openWelcome(keys) {
    if (!ui.welcome) return;
    if (ui.welcomeKeys) ui.welcomeKeys.open = !!keys;
    if (!welcome.open) {
      if (mapOpen) setMap(false);
      welcome.open = true;
      welcome.back = document.activeElement;
      var def = defs[active];
      if (ui.welcomeGo) {
        ui.welcomeGo.textContent = (hadProgress || lensStored)
          ? (def ? trf('Continue at island {0}: {1}', active, titleFor(active, lens)) : 'Continue at island ' + active)
          : (onTour() && tour.indexOf(active) >= 0 ? 'Start the short tour' : 'Start at island ' + active);
      }
      syncLensUi();
      syncDaily();
      ui.welcome.hidden = false;
      setBackdropInert(true);
    }
    var to = null;
    if (keys && ui.welcomeKeys) to = ui.welcomeKeys.querySelector('summary');
    if (!to) list(ui.choices).forEach(function (b) { if (b.getAttribute('data-choice') === lens) to = b; });
    if (to && to.focus) to.focus();
  }

  // Closing without choosing keeps the lens in force: Explore on a first visit.
  // moving: the panel closes because a link or a script is already on its way to an island.
  function closeWelcome(moving) {
    if (!welcome.open) return;
    welcome.open = false;
    if (ui.welcome) ui.welcome.hidden = true;
    setBackdropInert(false);
    if (!lensStored) { lensStored = true; storeSet(LENS_STORE, lens); }
    var b = welcome.back;
    welcome.back = null;
    if (b && b !== document.body && b.focus && document.contains(b)) b.focus();
    // A newcomer was put on the tour's first island. One who picks Study or Expert starts at island 1 instead.
    if (bareStart && moving !== true && lens !== 'explore' && active !== 1 && !touched[active]) goTo(1);
    bareStart = false;
  }

  // Tab stays inside the open panel.
  function trapTab(e) {
    var stops = Array.prototype.slice.call(ui.welcome.querySelectorAll('button, summary, a[href]')).filter(function (x) {
      return !x.disabled && x.offsetParent !== null;
    });
    if (!stops.length) return;
    var i = stops.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { stops[stops.length - 1].focus(); e.preventDefault(); }
    else if (!e.shiftKey && (i < 0 || i === stops.length - 1)) { stops[0].focus(); e.preventDefault(); }
  }

  function renderReadout() {
    var def = defs[active];
    if (!ui.readout || !def || !built[active] || typeof def.readout !== 'function') return;
    var rows = safe(def, 'readout', [params[active]]);
    if (!Array.isArray(rows) || !rows.length) return;
    // Explore keeps to the island's most telling rows.
    var keep = effLens() === 'explore' ? clamp(Math.round(Number(def.readoutCore)) || 2, 1, 5) : 5;
    rows = rows.filter(function (r) { return Array.isArray(r); }).slice(0, keep);
    if (readoutNodes.length !== rows.length) {
      ui.readout.textContent = '';
      readoutNodes = rows.map(function () {
        var dt = el('dt'), dd = el('dd');
        ui.readout.appendChild(dt);
        ui.readout.appendChild(dd);
        return [dt, dd];
      });
    }
    settle.shown = []; settle.shownFor = active;      // what the visitor last saw, for the live region to compare with
    for (var i = 0; i < rows.length; i++) {
      var a = String(rows[i][0]), b = String(rows[i][1]);
      settle.shown.push([a, b]);
      if (readoutNodes[i][0].textContent !== a) readoutNodes[i][0].textContent = a;
      if (readoutNodes[i][1].textContent !== b) readoutNodes[i][1].textContent = b;
    }
  }

  // The card and the graph ease in when they show a new station (the animation is CSS; reduced motion skips it).
  function arrive() {
    [ui.card, ui.graph].forEach(function (e) {
      if (!e || !e.classList) return;
      e.classList.remove('arrive');
      void e.offsetWidth;             // restarts the animation
      e.classList.add('arrive');
    });
  }

  function restart() {
    var def = defs[active];
    if (taskNow[active]) taskNow[active].fresh = true;
    tActive = 0;
    fixAcc = 0;
    // Expert: the run starts again from the seed on show, and a paused demo stays paused, ready to be stepped.
    rng.state = rng.seed | 0;
    if (lens !== 'expert') setPaused(false);
    if (def && built[active] && !testing) safe(def, 'reset', [params[active]]);
    readoutClock = 1;
    graph.clock = 1;
    if (paused) { renderReadout(); drawTools(); drawGraph(); }
  }

  // Advances the visited station by k steps of 1/60 s, whatever the frame loop is doing. The Step button, and tests.
  function stepStation(k) {
    var def = defs[active];
    if (!def || !built[active] || testing || overview) return tActive;
    for (var i = 0; i < k; i++) {
      tActive += 1 / 60;
      trailStamp++; trailClock = tActive;
      safe(def, 'update', [1 / 60, params[active], tActive]);
    }
    trailClock = -1;
    renderReadout();
    drawGraph();
    return tActive;
  }

  PW.step = function (k) { return stepStation(clamp(Math.round(Number(k)) || 1, 1, 100000)); };

  function setSeed(v, again) {
    v = Math.round(Number(v));
    if (!isFinite(v)) v = rng.seed;
    rng.seed = ((v % 4294967296) + 4294967296) % 4294967296;
    if (ui.seed) ui.seed.value = String(rng.seed);
    if (again) restart();
  }

  // ---- copying: the link, the data, the log

  function settingsOf(n) {
    var vals = {};
    list(defs[n] && defs[n].controls).forEach(function (c) { if (c && c.key !== undefined) vals[c.key] = params[n][c.key]; });
    return { island: n, seed: rng.seed, values: vals };
  }

  // The line beside the button just pressed (the card's, the graph's or the log's) says what happened.
  var copyAt = null;
  function copyNote(text, bad) {
    var at = copyAt || ui.copyNote;
    if (!at) return;
    at.textContent = text;
    at.classList.toggle('bad', !!bad);
  }

  // The clipboard, from inside the click. Where the page may not write to it, the text goes into a box to select.
  // at: the note beside the button pressed; the box moves under it.
  function copyText(text, done, at) {
    copyAt = at || ui.copyNote;
    var ok = function () { if (ui.copyBox) ui.copyBox.hidden = true; copyNote(done); };
    var fail = function () {
      if (!ui.copyBox) return;
      if (copyAt && copyAt.parentNode) copyAt.parentNode.insertBefore(ui.copyBox, copyAt.nextSibling);
      ui.copyBox.value = text;
      ui.copyBox.hidden = false;
      try { ui.copyBox.focus(); ui.copyBox.select(); } catch (e) { /* the box is still there to select by hand */ }
      copyNote('Copying is blocked here. The text is in the box: select it and copy.', true);
    };
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') navigator.clipboard.writeText(text).then(ok, fail);
      else fail();
    } catch (e) { fail(); }
  }

  // A number as the export writes it. A value that came out of a Float32Array carries about seven good digits
  // and then noise (0.1 reads back as 0.10000000149011612), so it is written with seven; any other with twelve.
  function cellText(v) {
    if (typeof v !== 'number' || !isFinite(v) || Math.round(v) === v) return String(v);
    return String(Number(v.toPrecision(Math.fround(v) === v ? 7 : 12)));
  }

  // What the island's data(p) returns now, or null if it has none or it is not { cols, rows }.
  function dataOf(n) {
    var def = defs[n];
    if (sweep.show && sweep.n === n && n === active) return sweepData();
    var d = def && built[n] && typeof def.data === 'function' ? guard(def, 'data', def.data, def, [params[n]]) : null;
    return d && Array.isArray(d.cols) && Array.isArray(d.rows) ? d : null;
  }

  // The graph as a table: the same data, at most TABLE_ROWS rows evenly spaced, under one line per column
  // giving its smallest and largest value and which way it goes from the first row to the last.
  // It is a picture of the moment it was opened; it is drawn again when a control settles.
  var TABLE_ROWS = 200, tableOpen = false;
  function tableNum(v) { return typeof v === 'number' && isFinite(v) ? String(Number(v.toPrecision(4))) : String(v); }
  function renderTable() {
    var box = ui.tableBox, d = tableOpen && !overview ? dataOf(active) : null;
    if (ui.btnData) {
      ui.btnData.hidden = !(defs[active] && (typeof defs[active].data === 'function' || (sweep.show && sweep.n === active)));
      ui.btnData.setAttribute('aria-expanded', tableOpen ? 'true' : 'false');
    }
    if (!box) return;
    box.hidden = !d;
    box.textContent = '';
    if (!d) return;
    var all = d.rows.length, step = all > TABLE_ROWS ? (all - 1) / (TABLE_ROWS - 1) : 1, shown = Math.min(all, TABLE_ROWS);
    var sum = el('ul', 'graph-sum');
    d.cols.forEach(function (name, j) {
      var lo = Infinity, hi = -Infinity, first, last;
      d.rows.forEach(function (r) { var v = Number(list(r)[j]); if (!isFinite(v)) return; if (first === undefined) first = v; last = v; if (v < lo) lo = v; if (v > hi) hi = v; });
      if (first === undefined) return;
      // From the first value to the last. A curve that comes back to where it began is not called flat.
      var trend = hi === lo ? 'flat' : (Math.abs(last - first) <= 0.01 * (hi - lo) ? 'ends where it starts' : (last > first ? 'rising' : 'falling'));
      sum.appendChild(el('li', '', trf('{0}: minimum {1}, maximum {2}, {3}.', String(name), tableNum(lo), tableNum(hi), trend)));
    });
    box.appendChild(sum);
    var table = el('table'), cap = el('caption'), tr0 = el('tr'), body = el('tbody');
    table.id = 'graph-table';
    cap.appendChild(el('span', '', String(d.title || (ui.graphTitle && ui.graphTitle.textContent) || 'Data')));
    if (all > shown) cap.appendChild(el('span', 'graph-cap-note', trf('Showing {0} of {1} rows, evenly spaced.', shown, all)));
    table.appendChild(cap);
    d.cols.forEach(function (name) { var th = el('th', '', String(name)); th.scope = 'col'; tr0.appendChild(th); });
    var head = el('thead');
    head.appendChild(tr0);
    table.appendChild(head);
    for (var i = 0; i < shown; i++) {
      var r = list(d.rows[Math.round(i * step)]), row = el('tr');
      for (var j = 0; j < d.cols.length; j++) row.appendChild(el('td', '', tableNum(r[j])));
      body.appendChild(row);
    }
    table.appendChild(body);
    box.appendChild(table);
  }
  // For the harvest: the title and column names of island n's data, sent through tr() so they are collected.
  function tableStrings(n) {
    buildStation(n);
    var d = dataOf(n), out = d ? [String(d.title || '')].concat(d.cols.map(String)).filter(Boolean) : [];
    var was = i18n.where;
    i18n.where = n;
    out.forEach(tr);
    i18n.where = was;
    return out;
  }
  function setTable(on) {
    tableOpen = !!on;
    if (tableOpen && !graphOpen()) setGraphOpen(true);
    renderTable();
  }

  // Tab-separated: one header line (island, seed, every control), then the island's data, or its readout.
  function dataText() {
    var def = defs[active], p = params[active], set = settingsOf(active);
    var head = ['Science Trail island ' + active + ': ' + def.title, 'seed=' + set.seed, 'fixed step=' + (rng.fixed ? 'on' : 'off')];
    Object.keys(set.values).forEach(function (k) { head.push(k + '=' + cellText(set.values[k])); });
    var lines = [head.join('\t')], count = 0, what = 'the readout';
    var d = dataOf(active);
    if (d) {
      if (d.title) lines.push(String(d.title));
      lines.push(d.cols.join('\t'));
      d.rows.forEach(function (r) { lines.push(list(r).map(cellText).join('\t')); });
      count = d.rows.length;
      what = 'data';
    } else {
      list(safe(def, 'readout', [p])).forEach(function (r) { if (Array.isArray(r)) { lines.push(String(r[0]) + '\t' + String(r[1])); count++; } });
    }
    return { text: lines.join('\n'), note: 'Copied ' + (what === 'data' ? count + ' rows of data' : 'the readout, ' + count + ' rows') + '.' };
  }

  // Applies a settings line ({ island, seed, values }, as JSON) to the island on show: for tests and the console.
  // Returns an error sentence, or '' when it went in.
  function applySettings(text) {
    var o = null;
    try { o = JSON.parse(String(text).trim()); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || !o.values || typeof o.values !== 'object') return 'That is not a settings line.';
    var n = Math.round(Number(o.island));
    if (n !== active) return 'These settings are for island ' + String(o.island) + '.';
    var def = defs[active], p = params[active], took = 0;
    list(def.controls).forEach(function (c) {
      if (!c || c.key === undefined || !Object.prototype.hasOwnProperty.call(o.values, c.key)) return;
      var v = typedValue(c, o.values[c.key]);
      if (v !== undefined) { p[c.key] = v; took++; }
    });
    if (o.seed !== undefined && isFinite(Number(o.seed))) setSeed(o.seed, false);
    touched[active] = true;
    renderCard();
    restart();
    return '';
  }

  function setOverview(on) {
    if (!renderer) return;          // no 3D view, nothing to look over
    on = !!on;
    if (on) { soundQuiet(); stopReading(); syncDaily(); tiltOff(); gripEnd(false); }
    if (on && voyage.on) setVoyage(false, true);  // the overview shows the helix: the voyage waits until it closes
    var turned = on !== overview;
    if (on && !overview && built[active]) {
      // The demo stops here. Take its postcard now, and keep the real thing on show while the camera pulls away.
      capture(active);
      keepN = active;
      keepUntil = clockNow() + (reduce ? 0 : 900);
    }
    overview = on;
    hoverN = 0;
    if (canvas) canvas.style.cursor = '';
    document.body.classList.toggle('is-overview', overview);
    if (overview) setFull(false);
    if (ui.overview) ui.overview.setAttribute('aria-pressed', overview ? 'true' : 'false');
    if (overview && titlesDirty && titles) { titlesDirty = false; titles.draw(); }
    showHint();
    setGoal();
    if (turned) startFlight(0);
    if (overview && camera) markNear();
    applyVisibility();
    renderCard();
  }

  // ---- the set-up link: #step-6&lens=study&lang=fr&seed=12&g=1.6&mode=moon
  //
  // After the island come, in any order, the lens, the language, the seed and control values of that island.
  // Every part is untrusted: an unknown key is dropped, a number is clamped, a select value must be one of its options.
  var LINK_KEYS = ['step', 'lens', 'lang', 'seed'];     // no control may use one of these as its key

  function parseHash(hash) {
    var parts = String(hash || '').replace(/^#/, '').split('&');
    var m = /^step-(\d+)$/.exec(parts[0]);
    var n = m ? parseInt(m[1], 10) : 0;
    if (!(n >= 1 && n <= N)) return null;
    var o = { n: n, setup: parts.length > 1, values: {} };
    for (var i = 1; i < parts.length && i <= 40; i++) {
      var at = parts[i].indexOf('='), k, v;
      if (at < 1) continue;
      try { k = decodeURIComponent(parts[i].slice(0, at)); v = decodeURIComponent(parts[i].slice(at + 1)); } catch (e) { continue; }
      if (k === 'lens') { if (LENSES.indexOf(v) >= 0) o.lens = v; }
      else if (k === 'lang') { if (LANGS[v]) o.lang = v; }
      else if (k === 'seed') { if (/^\d{1,10}$/.test(v)) o.seed = Number(v); }
      else if (k !== 'step') o.values[k] = v;
    }
    return o;
  }

  // The values island n takes from a link: every control at its default, then the keys the link names.
  // hard: Expert, where a number may use the control's whole typed range.
  function linkValues(n, raw, hard) {
    var p = defaults(defs[n]);
    list(defs[n].controls).forEach(function (c) {
      if (!c || c.key === undefined || c.type === 'button' || !Object.prototype.hasOwnProperty.call(raw, c.key)) return;
      var t = raw[c.key], v;
      if (c.type === 'toggle') v = t === '1' ? true : (t === '0' ? false : undefined);
      else if (c.type === 'select') v = startValue(c, t);
      else v = isFinite(parseFloat(t)) ? (hard ? typedValue(c, parseFloat(t)) : startValue(c, parseFloat(t))) : undefined;
      if (v !== undefined) p[c.key] = v;
    });
    return p;
  }

  // The link to island n as it stands: lens, language, the seed where it counts (Expert), and each control
  // value that is not the default. Buttons are click counts and stay out.
  function linkHash(n, p, L) {
    var h = '#step-' + n + '&lens=' + L + '&lang=' + i18n.lang;
    if (L === 'expert') h += '&seed=' + rng.seed;
    var def = defs[n], d = def ? defaults(def) : {};
    list(def && def.controls).forEach(function (c) {
      if (!c || c.key === undefined || c.type === 'button' || p[c.key] === d[c.key]) return;
      var v = p[c.key];
      h += '&' + encodeURIComponent(c.key) + '=' + encodeURIComponent(c.type === 'toggle' ? (v ? '1' : '0') : (typeof v === 'number' ? numText(v) : String(v)));
    });
    return h;
  }

  function linkText() {
    var here = String(window.location.href || '').split('#')[0];
    return here + linkHash(active, params[active], lens);
  }

  // Lands on what a link describes. A bare #step-N only travels, as it always has.
  function applyLink(o) {
    if (!o) return;
    if (o.lang && o.lang !== i18n.lang) setLang(o.lang, true);
    if (o.lens) setLens(o.lens);
    if (o.n !== active || overview) goTo(o.n);
    if (o.setup && !defs[active] && fileOf[active]) loads.link = o;      // taken up when the island's file is in
    if (o.setup && defs[active]) {
      if (o.seed !== undefined) setSeed(o.seed, false);
      var p = params[active], v = linkValues(active, o.values, lens === 'expert');
      list(defs[active].controls).forEach(function (c) { if (c && c.key !== undefined && c.type !== 'button') p[c.key] = v[c.key]; });
      if (Object.keys(o.values).length) touched[active] = true;
      if (lens === 'explore') enterExplore(active);
      renderCard();
      restart();
    }
    writeHash();      // the address goes back to the bare island: it is not rewritten while the visitor plays
  }

  function readHash() {
    var o = parseHash(window.location.hash);
    return o ? o.n : 0;
  }

  function writeHash() {
    try {
      var h = '#step-' + active;
      if (window.location.hash !== h) window.history.replaceState(null, '', h);
    } catch (e) { /* sandboxed frame: the link just does not update */ }
  }

  function goTo(n) {
    n = clamp(Math.round(Number(n)) || 1, 1, N);
    var changed = n !== active;
    var from = active, wasOverview = overview;
    if (welcome.open) closeWelcome(true);             // a link or a script has moved on
    if (changed) {
      if (voyage.on) { endTransition(); showStands(); }   // a scene still assembling is finished first, so its postcard is whole
      if (!overview && !testing) capture(active);     // the postcard shows the demo as the visitor left it
      keepN = active;
      // What belongs to one island ends with it: "Go deeper", the pinned experiment, an opened graph in Explore.
      deeper = 0;
      pin = null;
      if (lens === 'explore') graph.user = null;
      setPaused(false);
    }
    if (changed) endSweep(false);
    if (changed) { tiltOff(); tilt.state = ''; gripEnd(false); gripHintEnd(); }
    if (changed && snd.live) soundQuiet();
    if (changed) stopReading();
    active = n;
    loads.link = null;
    wantIsland(n);                  // its file, if it is not in yet, comes now: the card says "Loading…" meanwhile
    markSeen(n);
    var reset = lens === 'explore' && enterExplore(n);
    buildStation(n);
    if (islands[n]) islands[n].seen = ++visitClock;
    if (overview) {
      keepN = 0;
      setOverview(false);
    } else {
      var sail = voyage.on && changed;
      if (voyage.on) { endTransition(); placeAt(n); }
      setGoal();
      if (sail) {
        // Voyage: nobody moves. The island just left stays on the stage until beginTransition has taken it apart.
        fly = null;
        voyage.tr = { from: from, to: n, t: 0, out: [], inn: [], carry: [], hooked: [], outDone: false };
      } else if (changed) {
        startFlight(n - from);
        // The station just left stays on show for the first part of the move, then gives way to its postcard.
        keepUntil = clockNow() + (fly ? Math.min(1300, fly.dur * 600) : 0);
      }
      applyVisibility();
      if (changed) renderCard();
    }
    if (changed) {
      notePart(from, n);
      renderPartNote();
      if (ui.scroll) ui.scroll.scrollTop = 0;
      restart();
      if (voyage.on && !overview) { voyage.tr = null; beginTransition(from, n); showVoyageLine(from); }
      var dn = defs[n], line = lens === 'explore' ? hookOf(dn) : (dn && dn.tagline ? dn.tagline : '');
      // An island whose file is still on its way is announced when it comes in (enterLoaded).
      if (dn || !fileOf[n]) say(line ? trf('Island {0} of {1}: {2}. {3}', n, N, titleFor(n, lens), line) : trf('Island {0} of {1}: {2}.', n, N, titleFor(n, lens)));
    } else if (reset) {
      renderCard();
      restart();
    }
    if (changed || wasOverview) arrive();
    writeHash();
  }

  PW.goTo = goTo;

  // ---- a daily island
  //
  // Among the islands that carry a score task, one is today's: picked by a hash of the local date, so it is the
  // same for everyone that day. The welcome panel and the overview name it in one line. Tries and the best share
  // of the day are kept under the date and start afresh the next day. Nothing counts days, nothing is lost by
  // missing one. "Checked tasks: Off" hides it.
  var daily = { date: '', n: 0, tries: 0, best: null };
  function dateKey(d) {
    d = d instanceof Date ? d : new Date();
    function two(v) { return (v < 10 ? '0' : '') + v; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }
  function scoreTask(n) {
    var ts = list(defs[n] && defs[n].tasks).filter(taskKind).slice(0, 8);
    for (var i = 0; i < ts.length; i++) if (taskKind(ts[i]) === 'score') return i;
    return -1;
  }
  // The day's island for a date (a Date or 'YYYY-MM-DD'; today if none), or 0. It is known once every station file
  // is in: before that the answer could differ from one visitor to the next.
  PW.daily = function (date) {
    var key = typeof date === 'string' ? date : dateKey(date), pool = [], h = 2166136261, i;
    if (!allSettled()) return 0;
    for (var n = 1; n <= N; n++) if (scoreTask(n) >= 0) pool.push(n);
    if (!pool.length) return 0;
    for (i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return pool[(h >>> 0) % pool.length];
  };
  function dailyToday() {
    var key = dateKey();
    if (daily.date !== key) { daily.date = key; daily.n = 0; daily.tries = 0; daily.best = null; }
    if (!daily.n) daily.n = PW.daily(key);
    return tasksOn() && daily.n ? daily.n : 0;
  }
  function goDaily() {
    var n = dailyToday();
    if (!n) return;
    if (lens === 'explore') setLens('study');
    goTo(n);
    var T = tasksOf(n);
    if (T) { if (T.now.show !== scoreTask(n)) T.now.fresh = false; T.now.show = scoreTask(n); T.now.last = null; T.now.guess = null; T.now.note = ''; T.now.scored = null; renderQuest(); }
  }
  function syncDaily() {
    var n = dailyToday(), t = n ? defs[n].tasks.filter(taskKind)[scoreTask(n)] : null;
    [ui.dailyW, ui.dailyO].forEach(function (box) {
      if (!box) return;
      box.hidden = !n;
      box.textContent = '';
      if (!n) return;
      box.appendChild(el('span', 'daily-text', trf('Today\'s island: {0}, {1}.', n, titleFor(n, 'study'))));
      box.appendChild(document.createTextNode(' '));
      box.appendChild(el('span', 'daily-task', String(t.text)));
      box.appendChild(document.createTextNode(' '));
      var b = el('button', 'btn small', 'Go there');
      b.type = 'button';
      b.addEventListener('click', goDaily);
      box.appendChild(b);
      if (String(t.text).indexOf('\\(') >= 0) typeset(box);
    });
  }
  // The day's result as a short text with no spoiler: the date, the island, the tries and the share, then the bare link.
  function dailyText() {
    var here = String(window.location.href).split('#')[0];
    var T = tasksOf(daily.n, true), sc = T ? T.list[scoreTask(daily.n)].score : {};
    return trf(isFinite(Number(sc.best)) ? 'Science Trail · {0} · Island {1} · {2} · best {3} · best we found {4}' : 'Science Trail · {0} · Island {1} · {2} · best {3}',
      daily.date, daily.n, daily.tries === 1 ? '1 try' : trf('{0} tries', daily.tries), daily.best === null ? '' : taskNum(daily.best, sc.unit),
      isFinite(Number(sc.best)) ? taskNum(Number(sc.best), sc.unit) : '') + '\n' + here + '#step-' + daily.n;
  }

  // ---- sweep: one reading against one slider
  //
  // Study and Expert, beside "Data". The engine takes nine evenly spaced values of one slider, every other control
  // as it stands, and for each resets the island, runs it for the same simulated time in steps of 1/60 s, and reads
  // the number at the start of one readout row. The runs are made in slices so the page stays alive; the visitor's
  // own run is put back at the end. An island that cannot be reset and run like this says `sweep: false`.
  var SWEEP_N = 9, SWEEP_T = 4;
  var sweep = { n: 0, open: false, show: false, busy: false, run: 0, pts: null, secs: SWEEP_T, xl: '', yl: '', done: 0 };
  function leadNum(text) {
    // "4.05", "−3.2", "4.05e-3", "4.05×10⁻³", "4.05 × 10^-3".
    var m = /^\s*([-+\u2212]?\d+(?:\.\d+)?)(?:e([-+\u2212]?\d+)|\s*[×x·]\s*10(?:\^([-+\u2212]?\d+)|([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)))?/i.exec(String(text));
    if (!m) return null;
    var ex = m[2] || m[3] || '';
    if (m[4]) ex = m[4].replace(/[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/g, function (ch) { return '+-0123456789'.charAt('⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(ch)); });
    var v = Number((m[1] + (ex ? 'e' + ex : '')).replace(/\u2212/g, '-'));
    return isFinite(v) ? v : null;
  }
  function sweepSliders(def, p, top) {
    return modeControls(def, p).filter(function (mc) {
      var c = mc.c;
      return mc.lvl <= top && c.type !== 'toggle' && c.type !== 'select' && c.type !== 'button' && isFinite(Number(c.min)) && Number(c.max) > Number(c.min);
    }).map(function (mc) { return mc.c; });
  }
  // The rows an island allows: a list, a function of the values giving one (the readout differs by mode), or null for all.
  function sweepOnly(def, p) {
    var sw = def && def.sweep, r = sw && typeof sw === 'object' ? sw.rows : null;
    if (typeof r === 'function') { try { r = r.call(sw, p); } catch (e) { r = null; } }
    return Array.isArray(r) ? r : null;
  }
  function sweepRows(n) {
    var out = [];
    // `sweep: { rows: [0, 2] }` names the readout rows that are results (0 is the first); without it every row with a number is offered.
    var only = sweepOnly(defs[n], params[n]);
    list(safe(defs[n], 'readout', [params[n]])).slice(0, 5).forEach(function (r, i) { if (Array.isArray(r) && leadNum(r[1]) !== null && (!only || only.indexOf(i) >= 0)) out.push({ i: i, label: String(r[0]) }); });
    return out;
  }
  function sweepCan(n) {
    var def = defs[n], L = effLens();
    return !!def && built[n] && def.sweep !== false && L !== 'explore' && hasPanel(def) && typeof def.readout === 'function' &&
      sweepSliders(def, params[n], L === 'study' ? 2 : 3).length > 0 && sweepRows(n).length > 0;
  }
  function sweepValue(c, i) { var lo = Number(c.min), hi = Number(c.max); return Number((lo + (hi - lo) * i / (SWEEP_N - 1)).toPrecision(6)); }
  function sweepCopy(p) { var q = {}; for (var k in p) q[k] = p[k]; return q; }
  function drawSweep(ctx, w, h) {
    var xs = [], ys = [], lo = Infinity, hi = -Infinity, col = hudColors();
    list(sweep.pts).forEach(function (pt) { xs.push(pt[0]); ys.push(pt[1] === null ? NaN : pt[1]); if (pt[1] !== null) { lo = Math.min(lo, pt[1]); hi = Math.max(hi, pt[1]); } });
    if (!xs.length) return;
    if (!(hi >= lo)) { lo = 0; hi = 1; }
    var pad = hi > lo ? (hi - lo) * 0.08 : Math.max(Math.abs(hi) * 0.1, 0.5);
    var ax = PW.axes(ctx, w, h, { xmin: xs[0], xmax: xs[xs.length - 1], ymin: lo - pad, ymax: hi + pad, xLabel: sweep.xl, yLabel: sweep.yl });
    PW.plotLine(ctx, ax, xs, ys, col.text, 1.5);
    PW.plotDots(ctx, ax, xs, ys, css(PW.levelColor(active)), 3.5);
  }
  function sweepData() {
    return { title: trf('Sweep: {0} against {1}', sweep.yl, sweep.xl), cols: [sweep.xl, sweep.yl],
      rows: list(sweep.pts).map(function (pt) { return [pt[0], pt[1] === null ? 'no number' : pt[1]]; }) };
  }
  function endSweep(keep) {
    var was = sweep.busy;
    sweep.run++;
    sweep.busy = false;
    if (!keep) { sweep.show = false; sweep.pts = null; }
    if (was && defs[active]) restart();
  }
  function closeSweep() {
    if (!sweep.open && !sweep.show && !sweep.busy) return;
    endSweep(false);
    sweep.open = false;
    syncGraph();
    drawGraph();
  }
  function runSweep(c, row) {
    var n = active, def = defs[n], base = sweepCopy(params[n]), run = ++sweep.run;
    var pts = [], i = 0, k = 0, q = null, steps = Math.round(SWEEP_T * 60), spent = 0, timed = 0, early = [];
    function readNow() { var rows = list(safe(def, 'readout', [q])); return Array.isArray(rows[row.i]) ? leadNum(rows[row.i][1]) : null; }
    function moved(a, b) { return a !== b && (a === null || b === null || Math.abs(a - b) > 0.01 * Math.max(Math.abs(a), Math.abs(b))); }
    sweep.drift = 0;
    tiltOff(); gripEnd(false);
    sweep.busy = true; sweep.show = false; sweep.pts = null; sweep.done = 0; sweep.n = n;
    sweep.xl = String(c.label) + (c.unit ? ' (' + c.unit + ')' : '');
    sweep.yl = String(row.label);
    soundQuiet();
    renderSweep();
    function slice() {
      if (sweep.run !== run) return;
      var t0 = clockNow();
      while (clockNow() - t0 < 12) {
        if (!q) { q = sweepCopy(base); q[c.key] = sweepValue(c, i); rng.state = rng.seed | 0; safe(def, 'reset', [q]); k = 0; early = []; }
        var u0 = clockNow();
        k++;
        safe(def, 'update', [1 / 60, q, k / 60]);
        // A slow island gets fewer steps, so that the nine runs stay near two seconds of work.
        if (timed < 10) { spent += clockNow() - u0; if (++timed === 10) steps = clamp(Math.floor(2000 / SWEEP_N / Math.max(spent / 10, 0.001)), 30, steps); }
        // The reading is a result only if it has stopped changing: it is also read a quarter and an eighth of the run
        // before the end, and a run where it still moved by more than 1 % is counted and said in the caption.
        if (timed >= 10 && (k === steps - Math.round(steps / 4) || k === steps - Math.round(steps / 8))) early.push(readNow());
        if (k >= steps) {
          var y = readNow();
          if (early.some(function (e) { return moved(e, y); })) sweep.drift++;
          pts.push([q[c.key], y]);
          q = null;
          sweep.done = ++i;
          if (i >= SWEEP_N) {
            sweep.pts = pts; sweep.secs = steps / 60; sweep.show = true;
            endSweep(true);
            if (ui.graphTitle) ui.graphTitle.textContent = 'Sweep';
            renderSweep(); renderTable(); drawGraph();
            say(trf('Sweep done: {0} runs.', SWEEP_N));
            return;
          }
          renderSweep();
          break;
        }
      }
      setTimeout(slice, 0);
    }
    setTimeout(slice, 0);
  }
  // The rows on offer can change with the controls (`sweep.rows` as a function, a readout that differs by mode):
  // the button and the open box follow, without redrawing a box that is still right.
  function syncSweep() {
    if (!ui.btnSweep || sweep.busy || !defs[active]) return;
    var can = !overview && sweepCan(active);
    var key = can ? active + ':' + sweepRows(active).map(function (r) { return r.i + r.label; }).join('|') + ':' + sweepSliders(defs[active], params[active], effLens() === 'study' ? 2 : 3).map(function (c) { return c.key; }).join('|') : '';
    if (ui.btnSweep.hidden === !can && (!sweep.open || key === sweep.key)) return;
    renderSweep();
  }
  function renderSweep() {
    var box = ui.sweepBox, n = active, def = defs[n], can = !overview && sweepCan(n);
    sweep.key = can ? n + ':' + sweepRows(n).map(function (r) { return r.i + r.label; }).join('|') + ':' + sweepSliders(def, params[n], effLens() === 'study' ? 2 : 3).map(function (c) { return c.key; }).join('|') : '';
    if (ui.btnSweep) { ui.btnSweep.hidden = !can; ui.btnSweep.setAttribute('aria-expanded', sweep.open && can ? 'true' : 'false'); }
    if (!box) return;
    box.hidden = !(can && sweep.open);
    box.textContent = '';
    if (box.hidden) return;
    function btn(text, fn) { var b = el('button', 'btn small', text); b.type = 'button'; b.addEventListener('click', fn); return b; }
    if (sweep.busy) {
      var st = el('p', 'xnote', trf('Run {0} of {1}…', Math.min(sweep.done + 1, SWEEP_N), SWEEP_N));
      st.setAttribute('role', 'status');
      box.appendChild(st);
      box.appendChild(btn('Cancel', function () { endSweep(false); renderSweep(); drawGraph(); }));
      return;
    }
    var cs = sweepSliders(def, params[n], effLens() === 'study' ? 2 : 3), rows = sweepRows(n);
    function pick(id, label, items) {
      var lab = el('label', 'sweep-label', label), sel = el('select', 'sweep-select');
      sel.id = id;
      lab.setAttribute('for', id);
      items.forEach(function (t, i) { var o = el('option', '', t); o.value = String(i); sel.appendChild(o); });
      box.appendChild(lab);
      box.appendChild(sel);
      return sel;
    }
    var sc = pick('sweep-slider', 'Slider', cs.map(function (c) { return String(c.label); }));
    var sr = pick('sweep-row', 'Reading', rows.map(function (r) { return r.label; }));
    var foot = el('div', 'graph-btns');
    foot.appendChild(btn('Run the sweep', function () { runSweep(cs[Number(sc.value) || 0], rows[Number(sr.value) || 0]); }));
    foot.appendChild(btn('Close', function () { closeSweep(); if (ui.btnSweep) ui.btnSweep.focus(); }));
    box.appendChild(foot);
    if (sweep.show && sweep.n === n) {
      box.appendChild(el('p', 'xnote', trf('Each dot is one run of {0} s at that setting.', Number(sweep.secs.toFixed(1)))));
      if (sweep.drift) box.appendChild(el('p', 'xnote bad', trf('In {0} of {1} runs this reading was still changing at the end: those dots show one moment of the run, not a result.', sweep.drift, SWEEP_N)));
    }
  }

  // ---- read this card aloud
  //
  // "Read aloud" on the card speaks what the open tab says, in the page's language, with the browser's own speech
  // synthesis. The button shows only where the browser has a voice for that language. Nothing is stored.
  var reading = { on: false, run: 0 };
  function speechVoice() {
    var sy = window.speechSynthesis, tag = LANG_TAGS[i18n.lang] || 'en-US', best = null;
    if (!sy || !window.SpeechSynthesisUtterance || !sy.getVoices) return null;
    list(Array.prototype.slice.call(sy.getVoices() || [])).forEach(function (v) {
      var l = String(v.lang || '').replace('_', '-').toLowerCase();
      if (l === tag.toLowerCase()) best = best && String(best.lang).replace('_', '-').toLowerCase() === l ? best : v;
      else if (!best && l.slice(0, 2) === tag.slice(0, 2)) best = v;
    });
    return best;
  }
  function syncRead() {
    if (!ui.read) return;
    ui.read.hidden = !defs[active] || overview || !speechVoice();
    ui.read.setAttribute('aria-pressed', reading.on ? 'true' : 'false');
  }
  // The text of an element as it would be read: equations are not spelled out, a display equation is "equation".
  function spokenLines(node) {
    if (!node || node.hidden || !node.cloneNode) return [];
    var c = node.cloneNode(true), i, e;
    var gone = c.querySelectorAll('details:not([open]) > :not(summary), [hidden], button, input, select, .sr-only');
    for (i = 0; i < gone.length; i++) if (gone[i].parentNode) gone[i].parentNode.removeChild(gone[i]);
    var shown = c.querySelectorAll('.eq-tex');            // one equation, however many pieces it is drawn in
    for (i = 0; i < shown.length; i++) shown[i].textContent = ' ' + tr('equation') + '. ';
    var maths = c.querySelectorAll('mjx-container');
    for (i = 0; i < maths.length; i++) {
      e = maths[i];
      // A short symbol in a sentence is read from MathJax's own MathML text ("m", "L"); anything longer is left out.
      var mml = e.querySelector('mjx-assistive-mml'), sym = mml ? String(mml.textContent || '').trim() : '';
      if (e.parentNode) e.parentNode.replaceChild(document.createTextNode(e.getAttribute('display') === 'true' ? ' ' + tr('equation') + '. ' : (sym.length <= 3 ? ' ' + sym + ' ' : ' ')), e);
    }
    var blocks = c.querySelectorAll('p, li, h2, h3, h4, div, dt, dd, summary, tr, figcaption');
    for (i = 0; i < blocks.length; i++) blocks[i].appendChild(document.createTextNode('\n'));
    return String(c.textContent || '').replace(/\\\[[\s\S]*?\\\]/g, ' ' + tr('equation') + '. ').replace(/\\\([\s\S]*?\\\)/g, ' ')
      .split('\n').map(function (t) { return t.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }
  function readingText() {
    var out = spokenLines(ui.title);
    if (tab === 'theory' && ui.pane.theory && !ui.pane.theory.hidden) return out.concat(spokenLines(ui.pane.theory));
    [ui.hook, ui.tagline, ui.text, ui.quest, ui.tasks].forEach(function (e) { out = out.concat(spokenLines(e)); });
    if (ui.open && !ui.open.hidden) out = out.concat(spokenLines(ui.openText));
    readoutRows(active).forEach(function (r) { out.push(r[0] + ': ' + r[1] + '.'); });
    return out;
  }
  // Pieces of about 180 characters at most, cut at sentence ends: some browsers stop in the middle of a long one.
  function speechPieces(lines) {
    var out = [], cur = '';
    lines.forEach(function (line) {
      if (!/[.!?…:]$/.test(line)) line += '.';
      // A sentence ends at a full stop followed by a space: the point inside "1.25" is not an end.
      var parts = line.split(/([.!?…]+\s+)/), sens = [];
      for (var k = 0; k < parts.length; k += 2) sens.push(parts[k] + (parts[k + 1] || ''));
      sens.forEach(function (sen) {
        sen = sen.trim();
        if (!sen) return;
        while (sen.length > 180) {
          var cut = sen.lastIndexOf(' ', 180);
          if (cut < 60) cut = 180;
          if (cur) { out.push(cur); cur = ''; }
          out.push(sen.slice(0, cut));
          sen = sen.slice(cut).trim();
        }
        if (cur && cur.length + sen.length + 1 > 180) { out.push(cur); cur = ''; }
        cur = cur ? cur + ' ' + sen : sen;
      });
    });
    if (cur) out.push(cur);
    return out;
  }
  function stopReading() {
    if (!reading.on) return;
    reading.on = false;
    reading.run++;
    try { window.speechSynthesis.cancel(); } catch (e) { /* nothing to stop */ }
    syncRead();
  }
  function readAloud() {
    if (reading.on) { stopReading(); return; }
    var voice = speechVoice(), sy = window.speechSynthesis, pieces = speechPieces(readingText()), run = ++reading.run;
    if (!voice || !pieces.length) return;
    try { sy.cancel(); } catch (e) { /* nothing queued */ }
    reading.on = true;
    pieces.forEach(function (text, i) {
      var u = new window.SpeechSynthesisUtterance(text);
      u.lang = LANG_TAGS[i18n.lang] || 'en-US';
      u.voice = voice;
      if (i === pieces.length - 1) u.onend = u.onerror = function () { if (reading.run === run) { reading.on = false; syncRead(); } };
      sy.speak(u);
    });
    reading.pieces = pieces;        // for tests
    syncRead();
  }

  // ---- use without internet
  //
  // The service worker (sw.js, registered by index.html) is sent the list of everything the course needs and
  // answers as it keeps each file. The list is read from the page itself: its script tags, PW.files, the three
  // languages, MathJax with the one extension the trail uses, the fonts' style sheet (the worker reads the font
  // files' names from it).
  var offBusy = false;
  function offlineFiles() {
    var out = ['index.html'];
    list(Array.prototype.slice.call(document.querySelectorAll('script[src], link[rel="stylesheet"][href]'))).forEach(function (e) {
      out.push(e.getAttribute('src') || e.getAttribute('href'));
    });
    fileList.forEach(function (f) { out.push(f.src); });
    Object.keys(LANGS).forEach(function (l) { if (l !== 'en') out.push('js/i18n-' + l + '.js'); });
    out.push(MATHJAX, MATHJAX.replace('tex-svg.js', 'input/tex/extensions/boldsymbol.js'));
    return out;
  }
  function saveOffline() {
    var note = ui.offNote, sw = navigator.serviceWorker;
    function tell(text) { if (note) note.textContent = text; }
    if (offBusy) return;
    if (!sw || !sw.ready || !sw.addEventListener) { tell('This browser cannot keep the course for use without internet.'); return; }
    offBusy = true;
    tell('Saving the course…');
    var timer = setTimeout(function () { end('The course could not be saved. Check your connection, then try again.'); }, 120000);
    function end(text) { clearTimeout(timer); sw.removeEventListener('message', hear); offBusy = false; tell(text); }
    function hear(e) {
      var m = e.data || {};
      if (m.type === 'offline-progress') tell(trf('Saving the course: {0} of {1} files.', m.done, m.total));
      else if (m.type === 'offline-done') {
        end(m.failed && m.failed.length
          ? trf('Not saved: {0} of {1} files did not load. Check your connection, then try again.', m.failed.length, m.total)
          : 'Ready: this browser can now open the course with no connection.');
      }
    }
    sw.addEventListener('message', hear);
    sw.ready.then(function (reg) {
      if (!reg.active) throw new Error('no active worker');
      // A dictionary not in use may be missing (a language still on its way): the course is whole without it.
      var spare = Object.keys(LANGS).filter(function (l) { return l !== 'en' && l !== i18n.lang; }).map(function (l) { return 'js/i18n-' + l + '.js'; });
      reg.active.postMessage({ type: 'offline', urls: offlineFiles(), optional: spare });
    }).catch(function () { end('This browser cannot keep the course for use without internet.'); });
  }

  // A station file has come in after the start: the page fills in what it shows of those islands.
  function fileArrived(f) {
    if (!started) return;
    var n, here = false, near = false, Lk = linksOf[active];
    var refs = [stepFrom(active, 1), stepFrom(active, -1)];
    if (Lk) Lk.back.concat(Lk.fwd).forEach(function (t) { refs.push(t.from, t.to); });
    if (defs[active]) refs.push(Math.round(Number(defs[active].notYetAt)), Math.round(Number(defs[active].ghost && defs[active].ghost.of)));
    for (n = f.from; n <= f.to; n++) {
      if (!defs[n]) continue;
      if (n === active) here = true;
      if (refs.indexOf(n) >= 0) near = true;
      var old = mapRows[n];
      if (old && old.parentNode) {
        var had = document.activeElement === old, row = mapRow(n);
        old.parentNode.replaceChild(row, old);
        if (n === active) row.setAttribute('aria-current', 'step');
        if (had) { try { row.focus({ preventScroll: true }); } catch (e) { row.focus(); } }
      }
      if (stamps[n]) enterRecall(n, true);
    }
    syncSeen();
    if (allSettled()) syncDaily();
    // The name signs are one large picture: drawn again once, when the files stop coming for a moment.
    clearTimeout(loads.signs);
    loads.signs = setTimeout(function () { if (titles) titles.draw(); }, loads.rush ? 0 : 400);
    if (mapOpen && mapView === 'log') buildLog(0);
    if (here) enterLoaded();
    else if (near) { loads.stale = true; freshenCard(); }
    if (renderer && !buildTimer) buildTimer = setTimeout(buildNext, 120);
  }

  // The island being visited has just come in: it is entered as goTo would have entered it.
  function enterLoaded() {
    var n = active, o = loads.link;
    loads.link = null;
    loads.stale = false;
    openFor = ghostFor = '';
    if (lens === 'explore') enterExplore(n);
    if (renderer) {
      buildStation(n);
      if (islands[n]) islands[n].seen = ++visitClock;
      if (voyage.on && !overview) hideStands(n);
      applyVisibility();
    }
    renderCard();
    restart();
    arrive();
    if (o && o.n === n) applyLink(o);
    var dn = defs[n], line = lens === 'explore' ? hookOf(dn) : (dn && dn.tagline ? dn.tagline : '');
    say(line ? trf('Island {0} of {1}: {2}. {3}', n, N, titleFor(n, lens), line) : trf('Island {0} of {1}: {2}.', n, N, titleFor(n, lens)));
  }

  // A name the card shows (the next island, a thread, "still open") has come in. The card is drawn again, but not
  // under the visitor's hands: it waits while the focus is inside it.
  function freshenCard() {
    if (!loads.stale || (ui.card && ui.card.contains(document.activeElement))) return;
    loads.stale = false;
    openFor = ghostFor = '';
    renderCard();
  }

  // First station of the previous (dir < 0) or next part; PageUp first returns to the start of the current part.
  // Back or Next: along the short tour while the visitor is on it. Past its last stop, Next opens all the islands.
  function step(dir) {
    var to = stepFrom(active, dir);
    if (to) goTo(to);
    else if (dir > 0 && onTour() && active < N) setTour(false);
  }

  function partStart(dir) {
    var part = partOf(active), i = PW.parts.indexOf(part);
    if (dir > 0) return i < PW.parts.length - 1 ? PW.parts[i + 1].from : N;
    if (active > part.from) return part.from;
    return i > 0 ? PW.parts[i - 1].from : 1;
  }

  function wireHud() {
    ui.bar = $('bar');
    ui.dots = $('dots');
    ui.btnMap = $('btn-map');
    ui.overview = $('btn-overview');
    ui.voyage = $('btn-voyage');
    ui.lang = $('lang-pick');
    ui.langBtns = Array.prototype.slice.call(document.querySelectorAll('.lang-btn'));
    ui.voyageLine = $('voyage-line');
    ui.voyagePart = $('voyage-part');
    ui.hint = $('hint');
    ui.card = $('card');
    ui.scroll = $('card-scroll');
    ui.step = $('card-step');
    ui.title = $('card-title');
    ui.hook = $('card-hook');
    ui.tagline = $('card-tagline');
    ui.law = $('card-law');
    ui.tabsMark = $('tabs-mark');
    ui.tabs = $('card-tabs');
    TABS.forEach(function (k) { ui.tab[k] = $('tab-' + k); ui.pane[k] = $('panel-' + k); });
    ui.text = $('card-text');
    ui.links = $('card-links');
    ui.legend = $('legend');
    ui.graphSlot = $('graph-slot');
    ui.controls = $('card-controls');
    ui.readout = $('card-readout');
    ui.saw = $('card-saw');
    ui.sawText = $('card-saw-text');
    ui.fact = $('card-fact');
    ui.factText = $('card-fact-text');
    ui.pin = $('card-pin');
    ui.deeper = $('btn-deeper');
    ui.back = $('btn-back');
    ui.restart = $('btn-restart');
    ui.pause = $('btn-pause');
    ui.next = $('btn-next');
    ui.skip = $('skip');
    ui.live = $('live');
    ui.tasks = $('card-tasks');
    ui.why = $('card-why');
    ui.desc = $('scene-desc');
    if (ui.controls) ui.controls.addEventListener('pointerdown', function () { settle.held = true; });
    ['pointerup', 'pointercancel'].forEach(function (ev) { window.addEventListener(ev, function () { settle.held = false; }); });
    ui.quest = $('card-quest');
    ui.questLabel = $('quest-label');
    ui.questText = $('quest-text');
    ui.bet = $('card-bet');
    ui.recall = $('card-recall');
    ui.partNote = $('card-part');
    ui.ghost = $('card-ghost');
    ui.ghostText = $('card-ghost-text');
    ui.ghostGo = $('card-ghost-go');
    ui.tools = $('card-tools');
    ui.btnView = $('btn-view');
    if (ui.btnView) ui.btnView.addEventListener('click', function () {
      var back = document.activeElement === ui.btnView;
      setGoal();
      if (back && $('cam-left')) $('cam-left').focus();     // the button hides itself: the focus stays in the cluster
    });
    Object.keys(CAM_MOVES).forEach(function (k) {
      var b = $('cam-' + k), m = CAM_MOVES[k];
      if (b) b.addEventListener('click', function () { nudgeView(m[0], m[1], m[2]); });
    });
    // Phone layout: the six buttons are folded behind one, so they do not lie over the demo (index.html shows
    // #cam-fold only there). Opening it puts the focus on the first of them.
    var fold = $('cam-fold'), camBox = $('cam');
    if (fold && camBox) fold.addEventListener('click', function () {
      var on = !camBox.classList.contains('open');
      camBox.classList.toggle('open', on);
      fold.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    ui.met = $('card-met');
    ui.metBody = $('card-met-body');
    ui.open = $('card-open');
    ui.openText = $('card-open-text');
    ui.openGo = $('card-open-go');
    ui.mapStamps = $('map-stamps');
    ui.welcomeStamps = $('welcome-stamps');
    ui.menu = $('btn-menu');
    ui.tourMenu = $('btn-tour');
    ui.seedRow = $('card-seed');
    ui.seed = $('seed-field');
    ui.seedBtn = $('btn-seed');
    ui.fixed = $('fixed-step');
    ui.copyRow = $('card-copy');
    ui.copyNote = $('copy-note');
    ui.copyBox = $('copy-box');
    ui.stepBtn = $('btn-step');
    ui.barBtns = $('bar-btns');
    ui.lens = $('lens');
    ui.lensBtns = Array.prototype.slice.call(document.querySelectorAll('#lens [data-lens]'));
    ui.about = $('btn-about');
    ui.welcome = $('welcome');
    ui.welcomeGo = $('welcome-go');
    ui.welcomeClose = $('welcome-close');
    ui.welcomeKeys = $('welcome-keys');
    ui.choices = Array.prototype.slice.call(document.querySelectorAll('[data-choice]'));
    ui.hide = $('btn-hide');
    ui.graph = $('graph');
    ui.graphTitle = $('graph-title');
    ui.graphCanvas = $('graph-canvas');
    ui.btnGraph = $('btn-graph');
    ui.map = $('map');
    ui.mapList = $('map-list');
    ui.mapClose = $('btn-map-close');
    ui.scrim = $('map-scrim');
    ui.gfxNote = $('gfx-note');
    ui.gfx = Array.prototype.slice.call(document.querySelectorAll('[data-gfx]'));
    ui.gfx.forEach(function (b) {
      b.addEventListener('click', function () { PW.setQuality(b.getAttribute('data-gfx')); });
    });
    // Scenery on or off. The world is built once, so the choice takes a reload.
    ui.plain = Array.prototype.slice.call(document.querySelectorAll('[data-scenery]'));
    plain = wantPlain();
    ui.plain.forEach(function (b) {
      b.setAttribute('aria-pressed', (b.getAttribute('data-scenery') === 'off') === plain ? 'true' : 'false');
      b.addEventListener('click', function () {
        var off = b.getAttribute('data-scenery') === 'off';
        if (off === plain) return;
        storeSet(PLAIN_STORE, off ? '1' : '0');
        window.location.reload();
      });
    });

    // Checked tasks on or off: off gives Study back its written predictions. No reload: the card is drawn again.
    ui.tasksSw = Array.prototype.slice.call(document.querySelectorAll('[data-tasks]'));
    var showTasksSw = function () {
      ui.tasksSw.forEach(function (b) { b.setAttribute('aria-pressed', (b.getAttribute('data-tasks') === 'on') === tasksOn() ? 'true' : 'false'); });
    };
    ui.tasksSw.forEach(function (b) {
      b.addEventListener('click', function () {
        storeSet(TASKS_STORE, b.getAttribute('data-tasks') === 'on' ? '1' : '0');
        showTasksSw();
        syncDaily();
        tryFor = '';
        renderCard();
      });
    });
    showTasksSw();
    ui.taskChip = $('task-chip');
    if (ui.taskChip) ui.taskChip.addEventListener('click', function () {
      if (taskFold) { taskFold = false; renderTasks(true); }
      if (ui.tasks && !ui.tasks.hidden) { try { ui.tasks.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' }); } catch (e) { ui.tasks.scrollIntoView(); } }
      var f = $('task-guess') || (ui.tasks && ui.tasks.querySelector('button'));
      if (f) { try { f.focus({ preventScroll: true }); } catch (e2) { f.focus(); } }
    });
    ui.dailyW = $('welcome-daily');
    ui.dailyO = $('ov-daily');
    ui.ovNames = $('ov-names');
    ui.read = $('btn-read');
    if (ui.read) ui.read.addEventListener('click', readAloud);
    try { if (window.speechSynthesis && window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', syncRead); } catch (e) { /* no speech */ }
    // Sound: off unless the visitor switched it on. A later visit makes the audio context on its first click or key.
    ui.soundSw = Array.prototype.slice.call(document.querySelectorAll('[data-sound]'));
    ui.soundSw.forEach(function (b) { b.addEventListener('click', function () { setSound(b.getAttribute('data-sound') === 'on', true); }); });
    if (storeGet(SOUND_STORE) === '1') {
      setSound(true, false);
      var wake = function () {
        window.removeEventListener('pointerdown', wake, true);
        window.removeEventListener('keydown', wake, true);
        if (snd.on && !soundOpen()) setSound(false, false);
        else if (snd.ctx && snd.ctx.state === 'suspended' && snd.ctx.resume) { try { snd.ctx.resume(); } catch (e) { /* stays suspended */ } }
      };
      window.addEventListener('pointerdown', wake, true);
      window.addEventListener('keydown', wake, true);
    }

    loadTicks();
    loadRecall();
    buildTrail();
    buildMap();
    buildLegend();
    setMap(false);
    syncLensUi();

    ui.lensBtns.forEach(function (b) {
      b.addEventListener('click', function () { setLens(b.getAttribute('data-lens')); });
    });
    if (ui.lens) {
      // A radio group: the arrow keys move the choice, and must not reach the island keys.
      ui.lens.addEventListener('keydown', function (e) {
        var k = e.key, i = LENSES.indexOf(lens);
        if (k === 'ArrowLeft' || k === 'ArrowUp') i = (i + LENSES.length - 1) % LENSES.length;
        else if (k === 'ArrowRight' || k === 'ArrowDown') i = (i + 1) % LENSES.length;
        else if (k === 'Home') i = 0;
        else if (k === 'End') i = LENSES.length - 1;
        else return;
        setLens(LENSES[i]);
        ui.lensBtns.forEach(function (b) { if (b.getAttribute('data-lens') === lens) b.focus(); });
        e.preventDefault();
        e.stopPropagation();
      });
    }
    ui.choices.forEach(function (b) {
      b.addEventListener('click', function () { setLens(b.getAttribute('data-choice')); closeWelcome(); });
    });
    if (ui.welcomeGo) ui.welcomeGo.addEventListener('click', function () { closeWelcome(); });
    // "Use without internet": only where the site's files sit beside the page on a web address. The one-file page
    // has no such files, and a copy opened from a disk needs no connection anyway.
    var offRow = $('welcome-offline'), offBtn = $('btn-offline');
    ui.offNote = $('offline-note');
    if (offRow) offRow.hidden = !(/^https?:$/.test(window.location.protocol) && document.querySelector('script[src="js/core.js"]'));
    if (offBtn) offBtn.addEventListener('click', saveOffline);
    if (ui.welcomeClose) ui.welcomeClose.addEventListener('click', function () { closeWelcome(); });
    if (ui.welcome) ui.welcome.addEventListener('click', function (e) { if (e.target === ui.welcome) closeWelcome(); });
    if (ui.about) ui.about.addEventListener('click', function () { openWelcome(false); });
    if (ui.skip) {
      // Focus goes to the card; the address keeps its #step link.
      ui.skip.addEventListener('click', function (e) {
        e.preventDefault();
        if (overview) setOverview(false);
        setCollapsed(false);
        if (ui.card) ui.card.focus();
      });
    }
    if (ui.deeper) ui.deeper.addEventListener('click', function () { setDeeper(deeper !== active); });
    // Phone: About, Map and Overview sit behind one Menu button.
    if (ui.menu) ui.menu.addEventListener('click', function () { setMenu(!menuOpen); });
    // The language list closes the menu once a language is picked, not on the click that opens the list.
    if (ui.barBtns) {
      ui.barBtns.addEventListener('click', function (e) { if (!e.target.closest('select')) setMenu(false); });
      ui.barBtns.addEventListener('change', function () { setMenu(false); });
    }
    document.addEventListener('pointerdown', function (e) {
      if (menuOpen && ui.barBtns && !ui.barBtns.contains(e.target) && e.target !== ui.menu) setMenu(false);
    });
    if (ui.pause) ui.pause.addEventListener('click', function () { setPaused(!paused); if (paused) tiltOff(); });
    if (ui.stepBtn) ui.stepBtn.addEventListener('click', function () { stepStation(1); });
    if (ui.tourMenu) ui.tourMenu.addEventListener('click', function () { setTour(!tourOn); });

    // Expert: seed, fixed step, copy and paste.
    rng.seed = 1 + Math.floor(Math.random() * 999999);
    rng.state = rng.seed;
    if (ui.seed) {
      ui.seed.value = String(rng.seed);
      var takeSeed = function () {
        var v = parseInt(ui.seed.value, 10);
        if (isFinite(v) && v >= 0 && v !== rng.seed) setSeed(v, true); else ui.seed.value = String(rng.seed);
      };
      ui.seed.addEventListener('blur', takeSeed);
      ui.seed.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { takeSeed(); e.preventDefault(); }
        else if (e.key === 'Escape') ui.seed.value = String(rng.seed);
      });
    }
    if (ui.seedBtn) ui.seedBtn.addEventListener('click', function () { setSeed(1 + Math.floor(Math.random() * 999999), true); });
    if (ui.fixed) ui.fixed.addEventListener('change', function () { rng.fixed = ui.fixed.checked; fixAcc = 0; });
    var copyData = $('btn-copy-data'), copyLink = $('btn-link');
    ui.graphNote = $('graph-note');
    ui.tableBox = $('graph-table-box');
    ui.btnData = $('btn-data');
    ui.btnSweep = $('btn-sweep');
    ui.sweepBox = $('sweep-box');
    if (ui.btnSweep) ui.btnSweep.addEventListener('click', function () {
      if (sweep.open) { closeSweep(); return; }
      sweep.open = true; sweep.n = active;
      if (!graphOpen()) setGraphOpen(true);
      renderSweep();
    });
    if (ui.btnData) ui.btnData.addEventListener('click', function () { setTable(!tableOpen); });
    if (copyData) copyData.addEventListener('click', function () { if (defs[active]) { var d = dataText(); copyText(d.text, d.note, ui.graphNote); } });
    // The link to this set-up: a phone hands it to its share sheet, any other device copies it.
    if (copyLink) copyLink.addEventListener('click', function () {
      if (!defs[active]) return;
      var url = linkText(), done = 'Link copied. It opens this island with these settings.';
      if (coarse && typeof navigator.share === 'function') {
        try {
          navigator.share({ title: document.title, url: url })['catch'](function (e) { if (!e || e.name !== 'AbortError') copyText(url, done); });
          return;
        } catch (e) { /* no share sheet after all: copy */ }
      }
      copyText(url, done);
    });
    if (ui.graph) graph.home = { parent: ui.graph.parentNode, next: ui.graph.nextSibling };
    placeGraph();

    if (ui.dots) {
      // The strip is wider than its box and shows no scrollbar: an up-down mouse wheel moves it sideways.
      ui.dots.addEventListener('wheel', function (e) {
        var s = ui.dots, max = s.scrollWidth - s.clientWidth;
        if (max <= 0 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
        s.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
        e.preventDefault();
      }, { passive: false });
      ui.dots.addEventListener('scroll', trailEdges, { passive: true });
    }
    if (ui.overview) ui.overview.addEventListener('click', function () { setOverview(!overview); });
    if (ui.voyage) ui.voyage.addEventListener('click', function () { setVoyage(!voyage.on); });
    if (ui.lang) ui.lang.addEventListener('change', function () { setLang(ui.lang.value); });
    list(ui.langBtns).forEach(function (b) { b.addEventListener('click', function () { setLang(b.getAttribute('data-lang')); }); });
    if (ui.btnMap) ui.btnMap.addEventListener('click', function () { setMap(!(mapOpen && mapView === 'map'), 'map'); });
    ui.btnLog = $('btn-log');
    ui.logList = $('log-list');
    ui.mapTitle = $('map-title');
    ui.mapViews = Array.prototype.slice.call(document.querySelectorAll('[data-mapview]'));
    if (ui.btnLog) ui.btnLog.addEventListener('click', function () { setMap(!(mapOpen && mapView === 'log'), 'log'); });
    ui.mapViews.forEach(function (b) { b.addEventListener('click', function () { setMapView(b.getAttribute('data-mapview')); }); });
    if (ui.mapClose) ui.mapClose.addEventListener('click', function () { setMap(false); });
    if (ui.scrim) ui.scrim.addEventListener('click', function () { setMap(false); });
    if (ui.back) ui.back.addEventListener('click', function () { step(-1); });
    if (ui.next) ui.next.addEventListener('click', function () { step(1); });
    if (ui.restart) ui.restart.addEventListener('click', restart);
    if (ui.hide) ui.hide.addEventListener('click', function () { setCollapsed(!ui.card.classList.contains('collapsed')); });
    var fb = $('btn-full');
    if (fb) fb.addEventListener('click', function () { setFull(!full); });
    document.addEventListener('fullscreenchange', function () { if (full && fullReal && !document.fullscreenElement) { fullReal = false; setFull(false); } });
    document.addEventListener('keydown', function (e) { if (full && e.key === 'Escape') setFull(false); });
    window.addEventListener('resize', function () { if (full && !narrow()) setFull(false); });
    if (ui.btnGraph) ui.btnGraph.addEventListener('click', function () { setGraphOpen(!graphOpen()); });

    TABS.forEach(function (k) {
      if (ui.tab[k]) ui.tab[k].addEventListener('click', function () { showTab(k); });
    });
    if (ui.tabs) {
      ui.tabs.addEventListener('keydown', function (e) {
        var k = e.key;
        if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
        var avail = TABS.filter(tabAvailable), i = Math.max(0, avail.indexOf(tab));
        if (k === 'ArrowLeft') i = (i + avail.length - 1) % avail.length;
        else if (k === 'ArrowRight') i = (i + 1) % avail.length;
        else if (k === 'Home') i = 0;
        else i = avail.length - 1;
        showTab(avail[i], true);
        e.preventDefault();
        e.stopPropagation();
      });
    }
    if (ui.mapList) {
      ui.mapList.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        var rows = Array.prototype.slice.call(ui.mapList.querySelectorAll('.map-row'));
        var i = rows.indexOf(document.activeElement);
        if (i < 0) return;
        var to = rows[clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, rows.length - 1)];
        if (to) to.focus();
        e.preventDefault();
      });
    }

    window.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var k = e.key;
      if (welcome.open) {
        // The panel holds the keyboard: Tab stays inside it, Escape closes it, nothing else gets through.
        if (k === 'Escape') { closeWelcome(); e.preventDefault(); }
        else if (k === 'Tab') trapTab(e);
        return;
      }
      var t = e.target, tag = t && t.tagName;
      var inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable);
      if (k === 'Escape') {
        if (menuOpen) { setMenu(false); if (ui.menu) ui.menu.focus(); e.preventDefault(); }
        else if (mapOpen) { setMap(false); e.preventDefault(); }
        else if (inField && t.blur) t.blur();
        return;
      }
      if (inField) return;
      // The 3D view in focus: the arrows turn the camera, + and - zoom, 0 or Home puts it back.
      if (t === canvas && (CAM_KEYS[k] || k === '0' || k === 'Home')) {
        var mv = CAM_MOVES[CAM_KEYS[k]];
        if (mv) nudgeView(mv[0], mv[1], mv[2]); else setGoal();
        e.preventDefault();
        return;
      }
      if (k === 'ArrowLeft') { step(-1); e.preventDefault(); }
      else if (k === 'ArrowRight') { step(1); e.preventDefault(); }
      else if (k === 'Home') { goTo(onTour() ? tour[0] : 1); e.preventDefault(); }
      else if (k === 'End') { goTo(onTour() ? tour[tour.length - 1] : N); e.preventDefault(); }
      else if (k === 'PageUp') { goTo(partStart(-1)); e.preventDefault(); }
      else if (k === 'PageDown') { goTo(partStart(1)); e.preventDefault(); }
      else if (k === 'r' || k === 'R') restart();
      else if (k === 'p' || k === 'P') { if (defs[active] && !overview) { setPaused(!paused); if (paused) tiltOff(); } }
      else if (k === 'o' || k === 'O') setOverview(!overview);
      else if (k === 'm' || k === 'M') setMap(!mapOpen);
      else if (k === 'g' || k === 'G') setGraphOpen(!graphOpen());
      else if (k === '?') openWelcome(true);
      else if (k === '1' || k === '2' || k === '3' || k === '4') {
        var name = TABS[Number(k) - 1];
        if (!overview && tabAvailable(name)) { setCollapsed(false); showTab(name); }
      }
      else if (k === '.') { if (paused && lens === 'expert' && !overview) stepStation(1); }
    });

    window.addEventListener('hashchange', function () { applyLink(parseHash(window.location.hash)); });
  }

  // ------------------------------------------------------------------- input

  function wirePointer() {
    var ptrs = {};
    var moved = 0;
    var pinch0 = 0, dist0 = 0;
    var ray = new THREE.Raycaster();
    var ndc = new THREE.Vector2();

    var centre = new THREE.Vector3();
    var hoverAt = 0;

    // The island under a screen point, or 0. In the overview the space just above an island counts too,
    // so its postcard can be clicked.
    function pick(e) {
      var r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      var hit = ray.intersectObjects(pickables, false)[0];
      if (hit && hit.instanceId !== undefined) return hit.instanceId + 1;
      if (!overview) return 0;
      var best = 0, bd = Infinity;
      for (var n = 1; n <= N; n++) {
        var s = islands[n];
        // From far away a postcard is drawn larger (see growAt): its target grows with it.
        var k = growAt(Math.hypot(s.x - ray.ray.origin.x, s.y - ray.ray.origin.y, s.z - ray.ray.origin.z));
        centre.set(s.x, s.y + 3 * k, s.z);
        if (ray.ray.distanceSqToPoint(centre) > 49 * k * k) continue;
        var d = centre.distanceToSquared(ray.ray.origin);
        if (d < bd) { bd = d; best = n; }
      }
      return best;
    }

    function ids() { return Object.keys(ptrs); }
    function spread() {
      var k = ids();
      var a = ptrs[k[0]], b = ptrs[k[1]];
      return Math.hypot(a.x - b.x, a.y - b.y) || 1;
    }

    // A click or a tap does not put the keyboard on the scene (its arrow keys would then turn the camera instead
    // of changing island): only Tab does. A field being typed in still loses the focus, as before.
    canvas.addEventListener('mousedown', function (e) {
      e.preventDefault();
      var f = document.activeElement;
      if (f && f !== canvas && f !== document.body && f.blur) f.blur();
    });
    canvas.addEventListener('pointerdown', function (e) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      pointersDown = ids().length;
      if (pointersDown === 1) moved = 0;
      if (pointersDown === 2) { pinch0 = spread(); dist0 = goal.dist; moved = 99; endHint(); }
    });

    canvas.addEventListener('pointermove', function (e) {
      var q = ptrs[e.pointerId];
      if (!q) {
        // Nothing pressed: in the overview, pointing at an island lights up its threads.
        if (overview && e.pointerType !== 'touch' && e.timeStamp - hoverAt > 60) {
          hoverAt = e.timeStamp;
          var over = pick(e);
          setHover(over);
          canvas.style.cursor = over ? 'pointer' : '';
        }
        return;
      }
      var dx = e.clientX - q.x, dy = e.clientY - q.y;
      q.x = e.clientX; q.y = e.clientY;
      if (pointersDown === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        if (moved >= 6) { endHint(); markView(true); }          // the first real drag: the prompt has done its job
        goal.yaw += dx * 0.006;
        goal.pitch = clamp(goal.pitch + dy * 0.005, 0.03, 1.45);
      } else if (pointersDown === 2) {
        goal.dist = clampDist(dist0 * pinch0 / spread());
        markView(true);
      }
    });

    function up(e) {
      if (!ptrs[e.pointerId]) return;
      delete ptrs[e.pointerId];
      var wasSingle = pointersDown === 1;
      pointersDown = ids().length;
      if (e.type === 'pointerup' && wasSingle && moved < 6) {
        var n = pick(e);
        if (n && (overview || n !== active)) goTo(n);
      }
    }
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', function () { if (overview) { setHover(0); canvas.style.cursor = ''; } });

    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      goal.dist = clampDist(goal.dist * Math.exp(e.deltaY * 0.0012));
      markView(true);
    }, { passive: false });
  }

  // ---------------------------------------------------- hands on the scene
  //
  // A control stays the one source of truth. Three more ways to move it, all through the card's own input, so the
  // thumb, the text, the tasks, the quest and the link follow as they do for a hand on the slider:
  //   PW.drive(key, value)   sets a control of the visited island;
  //   def.handles            a grip: a white ring over the thing itself in the scene, dragged or tapped;
  //   def.tilt               on a phone, the slope of the device sets one slider while "Tilt the phone" is on.
  // A control whose input is not in the card (lens level, mode) cannot be driven: no input, no hand.

  var TILT = true;            // false: no "Tilt the phone" button anywhere
  var TILT_TAU = 0.2;         // s: time constant of the low-pass on the accelerometer
  var TILT_BAND = 0.75;       // the control moves only when the reading is more than this many steps from it
  var TILT_TAKE = 3;          // control units: the phone takes hold of the slider from this near its value
  var TILT_G = 1;             // m/s²: a sample whose size is farther than this from 9.81 is a moving hand, not a slope
  var GRIP_PX = 44;           // ring size, px
  var GRIP_MIN = 80;          // a drag whose path is shorter than this on screen gets no ring
  var GRIP_STEP = 1.5;        // nor one whose path gives a step of the slider fewer px than this
  var GRIP_OFF = 60;          // a finger farther than this from the path leaves the value where it is
  var GRIP_APART = 56;        // two rings nearer than this: only the tap ring shows (or the first)

  function ctlOf(def, key) {
    var cs = def ? list(def.controls) : [];
    for (var i = 0; i < cs.length; i++) if (cs[i] && cs[i].key === key) return cs[i];
    return null;
  }
  function ctlIsSlider(c) { return !!c && c.type !== 'toggle' && c.type !== 'select' && c.type !== 'button'; }
  function ctlInput(key) { return document.getElementById('ctl-' + active + '-' + key); }
  function ctlName(c) { return effLens() === 'explore' && c.plain ? String(c.plain) : String(c.label); }

  // No hand may move a control while the engine itself is at them: a sweep, the self-test, the overview, a voyage
  // transition.
  function driveOk() { return started && !testing && !overview && !sweep.busy && !voyage.tr && !!defs[active] && !!built[active]; }

  // In Explore the bet (or the question that came back) is answered before anything in the scene can be moved.
  function handsOpen() {
    if (effLens() !== 'explore') return true;
    if (ask) return false;
    var q = questOf(active);
    return !(q && betWaiting(q));
  }

  // Sets a control of the visited island as a hand on the card does: the input is found again on every call (a
  // mode select rebuilds the controls), takes the value (stepped and clamped by the input itself) and fires its
  // own event; a button is clicked. False when nothing was done.
  function drive(key, value) {
    if (!driveOk()) return false;
    var c = ctlOf(defs[active], String(key)), inp = c ? ctlInput(c.key) : null;
    if (!inp || inp.disabled) return false;
    if (c.type === 'button') { inp.click(); return true; }
    if (c.type === 'toggle') {
      if (inp.checked !== !!value) { inp.checked = !!value; inp.dispatchEvent(new Event('change', { bubbles: true })); }
      return true;
    }
    if (c.type === 'select') {
      var was = inp.selectedIndex;
      inp.value = String(value);
      if (inp.selectedIndex < 0) { inp.selectedIndex = was; return false; }
      if (inp.selectedIndex !== was) inp.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    var v = Number(value);
    if (!isFinite(v)) return false;
    var old = inp.value;
    inp.value = v;
    // A value that lands on the step the control already holds changes nothing, as a finger that has not moved.
    if (inp.value !== old || Number(inp.value) !== params[active][c.key]) inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  PW.drive = function (key, value) { return drive(key, value); };

  // ---- tilt: the phone's own slope sets one slider
  // def.tilt = { key, from: 'flat' | 'edge', hint }. 'flat': the angle of the screen to the horizontal (the phone is
  // the board). 'edge': how far the long edge points above the horizontal (the phone is the barrel). Both are read
  // from gravity alone (devicemotion.accelerationIncludingGravity, low-passed), absolute and unsigned: no
  // calibration, no gyroscope, no sign that differs between phones. The axes of that reading belong to the device,
  // not to the page, so a page that turns to landscape changes nothing.
  // state: '' off, 'asking' waiting for leave or for the first reading, 'on', 'refused', 'silent'.
  var tilt = { on: false, state: '', n: 0, run: 0, timer: 0, f: null, at: 0, armed: false, side: 0, lock: null, deg: NaN, shown: NaN, raw: null };

  function tiltDef(def) {
    var t = def && def.tilt;
    return TILT && t && ctlIsSlider(ctlOf(def, t.key)) && (t.from === 'flat' || t.from === 'edge') ? t : null;
  }
  function tiltCan() {
    var t = tiltDef(defs[active]);
    return !!t && coarse && !!window.DeviceMotionEvent && !overview && !testing && !!ctlInput(t.key) && handsOpen();
  }
  // The device axis along the long edge: y on a phone (upright is its natural way), x on a device made to lie wide.
  function tiltLong() {
    try {
      var so = window.screen && window.screen.orientation;
      if (so && typeof so.type === 'string' && typeof so.angle === 'number') {
        var wide = so.type.indexOf('landscape') === 0, turned = Math.round(so.angle / 90) % 2 !== 0;
        return wide !== turned ? 0 : 1;
      }
    } catch (e) { /* no orientation to read: a phone */ }
    return 1;
  }
  function tiltBack() { if (tilt.on || tilt.state === 'asking') tiltOff(); }
  function tiltOff() {
    var was = tilt.on || tilt.state === 'asking';
    tilt.run++;
    clearTimeout(tilt.timer);
    window.removeEventListener('devicemotion', tiltMotion);
    tilt.on = false; tilt.f = null; tilt.armed = false; tilt.side = 0; tilt.deg = NaN; tilt.shown = NaN; tilt.raw = null;
    if (tilt.state === 'asking' || tilt.state === 'on') tilt.state = '';
    if (tilt.lock) { try { tilt.lock.release(); } catch (e) { /* already released */ } tilt.lock = null; }
    if (was) syncHands();
  }
  // The tap on the button. On iPhone the leave must be asked for inside this very call; a refusal lasts until the
  // browser is restarted. Then one second for a reading with numbers in it: a frame that blocks the sensor, or a
  // device without one, sends none.
  function tiltTap() {
    if (tilt.on || tilt.state === 'asking') { tiltOff(); return; }
    if (!tiltCan()) return;
    var DM = window.DeviceMotionEvent, run = ++tilt.run, asked = null;
    tilt.state = 'asking'; tilt.n = active;
    function no() { if (run !== tilt.run) return; tiltOff(); tilt.state = 'refused'; syncHands(); }
    function go() {
      if (run !== tilt.run) return;
      tilt.f = null; tilt.armed = false; tilt.side = 0;
      window.addEventListener('devicemotion', tiltMotion);
      tilt.timer = setTimeout(function () {
        if (run !== tilt.run || tilt.on) return;
        tiltOff(); tilt.state = 'silent'; syncHands();
      }, 1000);
    }
    if (typeof DM.requestPermission === 'function') {
      try { asked = DM.requestPermission(); } catch (e) { no(); return; }
    }
    // The screen stays awake while the phone is the control: nobody touches it then.
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').then(function (s) {
          if (run === tilt.run) tilt.lock = s; else { try { s.release(); } catch (e) { /* gone */ } }
        }, function () { /* no lock: the screen may dim */ });
      }
    } catch (e) { /* no lock */ }
    if (asked && typeof asked.then === 'function') asked.then(function (r) { if (r === 'granted') go(); else no(); }, no);
    else go();
    syncHands();
  }
  function tiltMotion(e) {
    var a = e && e.accelerationIncludingGravity;
    if (!a || !fin(a.x) || !fin(a.y) || !fin(a.z)) return;
    // A hand that moves the phone adds its own acceleration to gravity: such a sample says nothing of the slope,
    // and the control keeps its last value. (Free fall and a dead sensor fall under the same rule.)
    var still = Math.abs(Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - 9.81) <= TILT_G;
    // Where the phone also reports its own acceleration without gravity, that says it outright.
    var own = e.acceleration;
    if (still && own && fin(own.x) && fin(own.y) && fin(own.z) && Math.sqrt(own.x * own.x + own.y * own.y + own.z * own.z) > TILT_G) still = false;
    tilt.raw = still ? [a.x, a.y, a.z] : null;
    var now = clockNow(), f = tilt.f;
    if (!still) { /* keep the last reading */ }
    else if (!f) tilt.f = [a.x, a.y, a.z];
    else {
      var k = 1 - Math.exp(-clamp((now - tilt.at) / 1000, 0.001, 0.25) / TILT_TAU);
      f[0] += (a.x - f[0]) * k; f[1] += (a.y - f[1]) * k; f[2] += (a.z - f[2]) * k;
    }
    tilt.at = now;
    if (!tilt.on) {
      if (tilt.state !== 'asking') return;
      clearTimeout(tilt.timer);
      tilt.on = true; tilt.state = 'on';
      syncHands();
    }
    tiltFollow();
  }
  function tiltDeg(t, f) {
    var m = Math.sqrt(f[0] * f[0] + f[1] * f[1] + f[2] * f[2]) || 1;
    return (t.from === 'flat' ? Math.acos(clamp(Math.abs(f[2]) / m, 0, 1)) : Math.asin(clamp(Math.abs(f[tiltLong()]) / m, 0, 1))) / DEG;
  }
  // Soft take-over: the control starts to follow only once the reading has come within TILT_TAKE of the value it
  // holds (or passed through it), so switching Tilt on changes nothing by itself; until then the row says where
  // the phone is. Then a dead band: a hand at rest must leave the control at rest.
  function tiltFollow() {
    var def = defs[active], t = tiltDef(def), f = tilt.f;
    if (!tilt.on || !f) return;
    var c = t ? ctlOf(def, t.key) : null;
    if (!c || tilt.n !== active || !ctlInput(c.key)) { tiltOff(); return; }
    var deg = tiltDeg(t, f);
    tilt.deg = deg;
    if (!tilt.armed && Math.round(deg) !== tilt.shown) syncHands();
    var step = Number(c.step === undefined ? 1 : c.step) || 1, lo = Number(c.min), hi = Number(c.max);
    var v = Number(params[active][c.key]), d = clamp(deg, lo, hi) - v, band = TILT_BAND * step;
    if (!tilt.armed) {
      // The hold is taken on the smoothed reading or on the sample itself: a hand that only touches the value
      // and turns back has still shown it.
      var side = d > 0 ? 1 : -1, take = Math.max(band, TILT_TAKE);
      var near = Math.abs(d) <= take || (!!tilt.raw && Math.abs(clamp(tiltDeg(t, tilt.raw), lo, hi) - v) <= take);
      if (near || (tilt.side && side !== tilt.side)) { tilt.armed = true; syncHands(); }
      else { tilt.side = side; return; }
    }
    if (Math.abs(d) > band) drive(c.key, v + d);
  }

  // ---- the rows the card gets for the hands: "Tilt the phone" under the slider it drives, "Sound" under the controls
  var TILT_ASK = 'Tilt the phone to set this. The slider does the same.';
  function framed() { try { return window.self !== window.top; } catch (e) { return true; } }
  function handRow(id, btnId, text, tap) {
    var row = el('div', 'ctl ctl-hand');
    row.setAttribute('data-lvl', '1');   // stays in the hidden card on a phone, with the level-1 controls
    row.id = id;
    var b = el('button', 'btn small', text);
    b.type = 'button';
    b.id = btnId;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', tap);
    var note = el('p', 'xnote');
    note.id = id + '-note';
    note.setAttribute('role', 'status');
    b.setAttribute('aria-describedby', note.id);
    row.appendChild(b);
    row.appendChild(note);
    return row;
  }
  function handNote(row, key, parts) {
    var note = row.lastChild;
    if (note.getAttribute('data-key') === key) return;
    note.setAttribute('data-key', key);
    note.textContent = '';
    parts.forEach(function (s, i) {
      if (i) note.appendChild(document.createTextNode(' '));
      note.appendChild(typeof s === 'string' ? el('span', '', s) : s);
    });
  }
  function syncHands() {
    var box = ui.controls, def = defs[active];
    if (!box || !started) return;
    var t = tiltCan() ? tiltDef(def) : null;
    if (!t && (tilt.on || tilt.state === 'asking')) { tiltOff(); return; }       // tiltOff comes back here
    var row = $('tilt-row'), inp = t ? ctlInput(t.key) : null, home = inp && inp.closest ? inp.closest('.ctl') : null;
    if (row && (!home || row.previousSibling !== home)) { row.parentNode.removeChild(row); row = null; }
    if (home && !row) {
      row = handRow('tilt-row', 'btn-tilt', 'Tilt the phone', tiltTap);
      home.parentNode.insertBefore(row, home.nextSibling);
    }
    // A hand on the slider itself, or on its steppers, takes the control back from the phone.
    if (home && !home._tiltBack) {
      home._tiltBack = true;
      home.addEventListener('pointerdown', tiltBack, true);
      home.addEventListener('click', tiltBack, true);
      home.addEventListener('keydown', function (e) { if (e.key && e.key !== 'Tab' && e.key !== 'Shift') tiltBack(); }, true);
    }
    if (row) {
      row.firstChild.setAttribute('aria-pressed', tilt.on || tilt.state === 'asking' ? 'true' : 'false');
      var st = tilt.n === active ? tilt.state : '';
      // While the phone has not taken hold the line follows its angle; a screen reader is told the state once, by
      // the button's description, not at every degree.
      var wait = st === 'on' && !tilt.armed && fin(tilt.deg);
      if (wait) row.lastChild.setAttribute('aria-live', 'off'); else row.lastChild.removeAttribute('aria-live');
      if (wait) {
        tilt.shown = Math.round(tilt.deg);
        handNote(row, 'wait' + tilt.shown, [String(t.hint || ''), trf('Phone at {0}°. Bring it to the slider’s value to take hold.', tilt.shown)]);
      }
      else if (st === 'on') handNote(row, 'on', [String(t.hint || '')]);
      else if (st === 'refused') handNote(row, st, ['Tilt is blocked for this page. Close and reopen the browser to be asked again. The slider does the same.']);
      else if (st === 'silent') {
        var parts = ['No motion sensor reaches this page.'];
        if (framed() && /^https?:/.test(String(window.location.href))) {
          var own = el('a', '', 'Open this page in its own tab');
          own.href = window.location.href;
          own.target = '_blank';
          own.rel = 'noopener';
          parts.push(own);
        }
        handNote(row, st, parts);
      }
      else handNote(row, 'ask', [TILT_ASK]);
    }
    // Sound: the same switch as the map drawer's, on the card of an island that has something to hear.
    var has = !!def && typeof def.sound === 'function', srow = $('sound-row');
    if (srow && (!has || !box.contains(srow) || srow !== box.lastChild)) { srow.parentNode.removeChild(srow); srow = null; }
    if (has && !srow && box.firstChild) {
      srow = handRow('sound-row', 'btn-card-sound', 'Sound', function () { setSound(!snd.on, true); });
      box.appendChild(srow);
    }
    if (srow) {
      srow.firstChild.setAttribute('aria-pressed', snd.on ? 'true' : 'false');
      handNote(srow, snd.on && def.soundNote ? 'on' : 'off', snd.on && def.soundNote ? [String(def.soundNote)] : []);
    }
  }

  // ---- grips: a ring over the thing itself
  // def.handles = [{ key, at: function (v, p) { return [x, y, z]; }, in: Object3D, hold: true, ride: Object3D,
  //                  twin: function (v, p) { ... }, pick: function (k) { ... }, stem: [x, y, z] }], two at most.
  // The ring is a DOM element over the canvas, placed each frame where at(the control's value) projects (or on the
  // object named by `ride`, until it is dragged). A drag drives the control to the value whose point is nearest
  // the finger: the engine walks the control's range, no plane and no inverse function. A handle on a button key
  // is pressed by a tap. The ring holds the pointer capture, so the canvas never sees the gesture and the camera
  // stays put.
  //   hold   the run waits at its start while the ring is dragged, and letting go is the release;
  //   ride   the thing the idle ring follows (it moves by the physics); the drag then brings it to the finger;
  //   twin   a second place for the same value (the bob on the other side of its swing); pick(0 | 1) tells the
  //          station which of the two the hand has chosen, before the reset;
  //   stem   a fixed point (the pivot) a thin line is drawn from, for a ring that sits out on an aim line.
  var grips = { box: null, els: [], drag: null, hold: false, hinted: {}, hints: [], hint: '', hintT: 0, clock: 0, err: {}, vals: {} };
  var gripV = null, gripPt = { x: 0, y: 0 };

  function handlesOf(def) {
    return list(def && def.handles).filter(function (h) { return h && typeof h.at === 'function' && !!ctlOf(def, h.key); }).slice(0, 2);
  }
  function gripsOn() { return driveOk() && !fly && !welcome.open && !mapOpen && handsOpen() && !!islands[active]; }

  // A point of the handle's own frame, as a place on screen in gripPt (CSS px). False when it has none.
  function gripProject(h, a) {
    if (!a || !fin(a[0]) || !fin(a[1]) || !fin(a[2])) return false;
    var frame = h['in'] && h['in'].isObject3D ? h['in'] : islands[active].group;
    if (!gripV) gripV = new THREE.Vector3();
    gripV.set(a[0], a[1], a[2]);
    frame.localToWorld(gripV);
    return gripScreen();
  }
  // Where the handle sits on screen if its control had value v (its twin place when k is 1).
  function gripPoint(h, v, k) {
    var a = null;
    try { a = (k && typeof h.twin === 'function' ? h.twin : h.at)(v, params[active]); }
    catch (e) {
      if (!grips.err[active]) { grips.err[active] = true; console.error('[Science Trail] station ' + active + ' failed in a handle', e); }
    }
    return gripProject(h, a);
  }
  // The world point in gripV, as a place on screen in gripPt.
  function gripScreen() {
    gripV.project(camera);
    if (!(gripV.z > -1 && gripV.z < 1) || !fin(gripV.x) || !fin(gripV.y)) return false;
    gripPt.x = (gripV.x + 1) / 2 * (canvas.clientWidth || window.innerWidth);
    gripPt.y = (1 - gripV.y) / 2 * (canvas.clientHeight || window.innerHeight);
    return true;
  }
  // Where the ring sits now. A handle may name the object it rides while nobody drags it (the swinging bob): the
  // ring then follows the thing itself.
  function gripNow(h, v, d) {
    if ((d && d.went) || !(h.ride && h.ride.isObject3D)) return gripPoint(h, v, d ? d.k : 0);
    if (!gripV) gripV = new THREE.Vector3();
    h.ride.getWorldPosition(gripV);
    return gripScreen();
  }
  // The values a drag chooses among: every step of the slider, or 200 across its range.
  function gripValues(c) {
    var key = active + ':' + c.key, got = grips.vals[key];
    if (got) return got;
    var lo = Number(c.min), hi = Number(c.max), step = Number(c.step === undefined ? 1 : c.step) || 1;
    var n = Math.round((hi - lo) / step), i;
    got = [];
    if (n >= 1 && n <= 200) for (i = 0; i <= n; i++) got.push(i === n ? hi : lo + i * step);
    else for (i = 0; i <= 200; i++) got.push(lo + (hi - lo) * i / 200);
    grips.vals[key] = got;
    return got;
  }
  function gripSteps(c) {
    var step = Number(c.step === undefined ? 1 : c.step) || 1;
    return Math.max(1, Math.round((Number(c.max) - Number(c.min)) / step));
  }
  // How far the handle travels on screen over the control's range: the length of its path, px.
  function gripSpan(h, c) {
    var vs = gripValues(c), k = Math.max(1, Math.floor(vs.length / 40)), len = 0, px = 0, py = 0, has = false;
    for (var i = 0; i < vs.length; i = (i < vs.length - 1 && i + k > vs.length - 1) ? vs.length - 1 : i + k) {
      if (!gripPoint(h, vs[i], 0)) { has = false; continue; }
      if (has) len += Math.hypot(gripPt.x - px, gripPt.y - py);
      px = gripPt.x; py = gripPt.y; has = true;
    }
    return len;
  }
  // Nothing of the page lies over this point of the canvas (the card, the bar, the graph, a camera button).
  function gripFree(x, y, me) {
    var top = document.elementFromPoint(x, y);
    return !top || top === canvas || top === me || top === grips.box || (top.parentNode === grips.box);
  }
  function gripHintNext() {
    clearTimeout(grips.hintT);
    grips.hint = grips.hints.shift() || '';
    if (grips.hint) grips.hintT = setTimeout(gripHintNext, 5000);
    showHint();
  }
  function gripHintEnd() {
    if (!grips.hint && !grips.hints.length) return;
    grips.hints = [];
    gripHintNext();
  }
  // While a handle with `hold` is dragged the run waits at its start: the station is reset for the value under
  // the finger and does not step.
  function gripHoldReset() {
    var def = defs[active];
    tActive = 0; fixAcc = 0;
    rng.state = rng.seed | 0;
    if (def && built[active]) safe(def, 'reset', [params[active]]);
    readoutClock = 1; graph.clock = 1;
  }
  function gripEnd(tap) {
    var d = grips.drag;
    if (!d) return;
    grips.drag = null;
    grips.hold = false;
    settle.held = false;
    var g = grips.els[d.i];
    try { g.el.releasePointerCapture(d.id); } catch (e) { /* the pointer has gone */ }
    g.el.classList.remove('held');
    grips.box.classList.remove('dragging');
    if (d.n !== active) return;
    if (d.btn) { if (tap && d.moved <= d.slip) drive(d.c.key); return; }
    if (d.hold && d.went) {
      // Letting go is the release: one fresh run from the value the hand left. A run that was waiting (paused by
      // hand, or held for a prediction) goes on waiting. A press that never moved has changed nothing.
      var was = paused;
      restart();
      if (was && !paused) { setPaused(true); renderReadout(); drawTools(); drawGraph(); }
    }
  }
  function gripMove(e) {
    var d = grips.drag;
    if (!d || e.pointerId !== d.id) return;
    e.preventDefault();
    d.moved = Math.max(d.moved, Math.hypot(e.clientX - d.x0, e.clientY - d.y0));
    if (d.btn || d.moved < 4 || d.n !== active || !gripsOn()) return;
    var two = typeof d.h.twin === 'function';
    var vs = gripValues(d.c), x = e.clientX + d.dx, y = e.clientY + d.dy, best = NaN, bk = 0, bd = Infinity;
    for (var k = 0; k < (two ? 2 : 1); k++) {
      for (var i = 0; i < vs.length; i++) {
        if (!gripPoint(d.h, vs[i], k)) continue;
        var dd = (gripPt.x - x) * (gripPt.x - x) + (gripPt.y - y) * (gripPt.y - y);
        if (dd < bd) { bd = dd; best = vs[i]; bk = k; }
      }
    }
    // A finger that has strayed far from the path chooses nothing: on a curved path its nearest point may lie at
    // the other end.
    if (!isFinite(best) || bd > GRIP_OFF * GRIP_OFF) return;
    var first = !d.went, before = params[active][d.c.key], side = bk !== d.k;
    d.went = true;
    d.k = bk;
    if ((first || side) && typeof d.h.pick === 'function') { try { d.h.pick(bk); } catch (err) { /* the station's own affair */ } }
    if (first && d.hold) grips.hold = true;       // the hold starts with the drag, not with the press
    drive(d.c.key, best);
    if (d.hold && (first || side || params[active][d.c.key] !== before)) gripHoldReset();
  }
  function gripMake(i) {
    var g = { el: el('div', 'grip'), stem: el('div', 'grip-stem'), h: null, key: '', x: 0, y: 0, span: 0, per: 0, free: true, shown: false, tap: false, stemOn: false };
    g.el.hidden = true;
    g.stem.hidden = true;
    g.el.addEventListener('pointerdown', function (e) {
      if (grips.drag || !g.h || !g.shown || (e.pointerType === 'mouse' && e.button !== 0)) return;
      var c = ctlOf(defs[active], g.h.key);
      if (!c || !gripsOn()) return;
      e.preventDefault();
      try { g.el.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
      // A ring that rides its object is under the finger already: the drag takes the value nearest the finger
      // itself, so the object comes to the hand. A ring at rest keeps the few px between its centre and the finger.
      var ride = !!(g.h.ride && g.h.ride.isObject3D);
      grips.drag = { i: i, id: e.pointerId, h: g.h, c: c, n: active, x0: e.clientX, y0: e.clientY,
        dx: ride ? 0 : g.x - e.clientX, dy: ride ? 0 : g.y - e.clientY, k: g.k || 0, went: false,
        moved: 0, slip: e.pointerType === 'mouse' ? 10 : 16, btn: c.type === 'button', hold: !!g.h.hold && ctlIsSlider(c) };
      settle.held = true;
      g.el.classList.add('held');
      grips.box.classList.add('dragging');      // the layer now swallows any other finger: one hand on one thing
      if (grips.hint) gripHintNext();           // this ring is understood; another ring's line may follow
      endHint();
    });
    g.el.addEventListener('pointermove', gripMove);
    g.el.addEventListener('pointerup', function (e) { if (grips.drag && e.pointerId === grips.drag.id) gripEnd(true); });
    g.el.addEventListener('pointercancel', function (e) { if (grips.drag && e.pointerId === grips.drag.id) gripEnd(false); });
    g.el.addEventListener('lostpointercapture', function (e) { if (grips.drag && e.pointerId === grips.drag.id) gripEnd(false); });
    g.el.addEventListener('mousedown', function (e) { e.preventDefault(); });      // no focus change, no text selection
    g.el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    grips.box.appendChild(g.stem);
    grips.box.appendChild(g.el);
    return g;
  }
  // Once a frame, after the picture is drawn (the matrices are then the ones on screen): which rings show, and where.
  function tickGrips(real) {
    if (!grips.box || !camera) return;
    var def = defs[active], on = gripsOn(), hs = on ? handlesOf(def) : [], d = grips.drag;
    if (d && (!on || d.n !== active)) { gripEnd(false); d = null; }
    if (d) settle.held = true;
    grips.clock += real;
    var slow = grips.clock >= 0.2, i, g;
    if (slow) grips.clock = 0;
    var want = [false, false];
    for (i = 0; i < 2; i++) {
      var h = hs[i], show = false;
      g = grips.els[i];
      if (!h && !g) continue;
      if (!g) g = grips.els[i] = gripMake(i);
      var c = h ? ctlOf(def, h.key) : null, inp = c ? ctlInput(c.key) : null, key = h ? active + ':' + h.key : '';
      var held = !!d && d.i === i;
      if (g.key !== key) { g.key = key; g.k = 0; g.ok = false; g.tap = !!c && c.type === 'button'; g.el.classList.toggle('tap', g.tap); }
      if (held) g.k = d.k;
      if (h && inp && !inp.disabled && (ctlIsSlider(c) || g.tap) && gripNow(h, Number(params[active][c.key]) || 0, held ? d : null)) {
        var x = gripPt.x, y = gripPt.y;
        if (slow || g.fresh !== key) {
          g.fresh = key;
          g.span = g.tap ? 0 : gripSpan(h, c);
          g.per = g.tap ? 0 : g.span / gripSteps(c);
          g.free = held || gripFree(x, y, g.el);
          // A ring that shows stays until the path is clearly too short or too fine: it must not blink as the camera turns.
          var lax = g.ok ? 0.72 : 1;
          g.ok = g.tap || (g.span >= GRIP_MIN * lax && g.per >= GRIP_STEP * lax);
        }
        show = held || (g.ok && g.free && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight);
        g.x = x; g.y = y;
      }
      g.h = h || null;
      want[i] = show;
    }
    // Two rings that would touch: the tap ring alone (a drag started stays in the hand).
    var g0 = grips.els[0], g1 = grips.els[1];
    if (want[0] && want[1] && Math.hypot(g0.x - g1.x, g0.y - g1.y) < GRIP_APART) {
      var lose = (d && d.i === 0) ? 1 : (d && d.i === 1) ? 0 : (g0.tap && !g1.tap) ? 1 : (g1.tap && !g0.tap) ? 0 : 1;
      want[lose] = false;
    }
    for (i = 0; i < 2; i++) {
      g = grips.els[i];
      if (!g) continue;
      var sh = want[i], stemOn = false;
      if (sh) {
        g.el.style.transform = 'translate(' + (g.x - GRIP_PX / 2).toFixed(1) + 'px,' + (g.y - GRIP_PX / 2).toFixed(1) + 'px)';
        // The thin line from the pivot to a ring out on the aim line.
        if (g.h && g.h.stem && gripProject(g.h, g.h.stem)) {
          var sx = gripPt.x, sy = gripPt.y, far = Math.hypot(g.x - sx, g.y - sy) - GRIP_PX / 2;
          if (far > 4) {
            stemOn = true;
            g.stem.style.width = far.toFixed(1) + 'px';
            g.stem.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) rotate(' + Math.atan2(g.y - sy, g.x - sx).toFixed(4) + 'rad)';
          }
        }
      }
      if (stemOn !== g.stemOn) { g.stemOn = stemOn; g.stem.hidden = !stemOn; }
      if (sh !== g.shown) {
        g.shown = sh;
        g.el.hidden = !sh;
        // The first time a ring shows on an island, the prompt line says what it is, with the control's own name.
        if (sh && !grips.hinted[g.key]) {
          var cc = ctlOf(def, g.h.key);
          grips.hinted[g.key] = true;
          grips.hints.push(g.tap ? trf('Tap the ring: {0}', ctlName(cc)) : trf('Drag the ring: {0}', ctlName(cc)));
          if (!grips.hint) gripHintNext();
        }
      }
    }
  }

  // -------------------------------------------------------------------- loop

  var last = 0;
  var lodClock = 0;

  // Adaptive resolution. ms is the wall-clock frame time, smoothed over the frames that count.
  var adapt = { ms: 16, cpu: 4, slow: 0, fast: 0, wait: 5, raisedAt: -1e9 };
  var RES_STEP = 0.15, RES_MIN = 0.75, RES_MAX = 1.5;

  function ratioCap() { return Math.min(window.devicePixelRatio || 1, RES_MAX); }

  function setRatio(r) {
    pixelRatio = Math.round(r * 100) / 100;
    renderer.setPixelRatio(pixelRatio);     // resizes the drawing buffer
    sizeFx();
    adapt.slow = adapt.fast = 0;
  }

  // Slow for 2 s: one step down. Fast for 5 s: one step up. Frames of 100 ms or more (a throttled or returning
  // tab) are ignored. A screen that refreshes every 16.7 ms never shows a frame under 12 ms, so "fast" also covers
  // holding that rate with script time to spare; if a step up is followed by a step down, the next try waits longer.
  function adaptRes(wallMs, cpuMs) {
    if (!(wallMs > 0) || wallMs >= 100) return;
    adapt.ms += (wallMs - adapt.ms) * 0.08;
    adapt.cpu += (cpuMs - adapt.cpu) * 0.08;
    var cap = ratioCap(), floor = Math.min(RES_MIN, cap), s = wallMs / 1000;
    if (adapt.ms > 22) { adapt.slow += s; adapt.fast = 0; }
    else if (adapt.ms < 12 || (adapt.ms < 18 && adapt.cpu < 8)) { adapt.fast += s; adapt.slow = 0; }
    else { adapt.slow = 0; adapt.fast = 0; }
    // Auto sheds load in this order: glow, shadows, then resolution; and gives it back in reverse.
    var auto = gfx.mode === 'auto';
    if (adapt.slow >= 2 && ((auto && gfx.level > 1) || pixelRatio > floor + 0.001)) {
      if (tWorld - adapt.raisedAt < 15) adapt.wait = Math.min(adapt.wait * 2, 80);
      if (auto && gfx.level > 1) setLevel(gfx.level - 1);
      else setRatio(Math.max(floor, pixelRatio - RES_STEP));
    } else if (adapt.fast >= adapt.wait && (pixelRatio < cap - 0.001 || (auto && gfx.level < 3))) {
      adapt.raisedAt = tWorld;
      if (pixelRatio < cap - 0.001) setRatio(Math.min(cap, pixelRatio + RES_STEP));
      else setLevel(gfx.level + 1);
    }
  }

  // The last rendered frame: draw calls, triangles, script time of the frame function; plus the render pixel
  // ratio and how many stations are built and hold GPU memory.
  PW.stats = function () {
    var nb = 0, nl = 0;
    for (var n = 1; n <= N; n++) {
      if (built[n]) nb++;
      if (islands[n] && islands[n].loaded) nl++;
    }
    return {
      calls: stat.calls, triangles: stat.triangles, cpuMs: Math.round(stat.cpuMs * 100) / 100,
      pixelRatio: pixelRatio, built: nb, loaded: nl, islands: N, overview: overview,
      frameMs: Math.round(adapt.ms * 10) / 10,
      quality: gfx.mode, level: gfx.level, glow: gfx.glow, shadows: gfx.shadows,
      shadowCasters: shadow.at && shadow.k > 0 ? shadow.casters : 0     // meshes drawn once more into the shadow map
    };
  };

  function resize() {
    var w = window.innerWidth || 1, h = window.innerHeight || 1;
    if (pixelRatio > ratioCap()) setRatio(ratioCap());      // the window moved to a screen with coarser pixels
    renderer.setSize(w, h, false);
    sizeFx();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    goal.dist = fitDist();
    if (overview) goal.ty = ovMid() + ovLift;
    placeGraph();
    graph.clock = 1;
    stripKey = '';     // the strip's layout depends on its width
    renderStrip();
    showActiveDot();   // the strip's width changed, so the active step may have left its view
    showHint();        // the bar may have changed height
    refitEqs(ui.pane[tab]);
    if (narrow() !== wasNarrow) {
      wasNarrow = narrow();
      applyVisibility();                                  // a phone hides the neighbours' signs
      labels.forEach(function (s) { s._redraw(); });      // and draws the scene labels larger
    }
  }

  var wasNarrow = false, labelClock = 0;
  var stepCost = 0, stepCostFor = 0;   // ms per station step, and the station it was measured on
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    var t0 = performance.now();
    adaptRes(now - last, stat.cpuMs);
    var real = clamp((now - last) / 1000, 0, 0.5);   // wall-clock gap, for the camera only
    var dt = Math.min(real, 0.033);                  // engine contract: dt <= 0.033 s
    // A slow frame gets several station steps of at most 20 ms each, so a demo keeps real-time speed down to
    // 15 frames per second instead of running in slow motion. If the station's own update is what is slow,
    // more steps would only dig deeper: then it gets one step, as before.
    var simGap = Math.min(real, 4 / 60);
    var simSteps = stepCost > 5 ? 1 : Math.max(1, Math.ceil(simGap / 0.02 - 1e-9));
    var simDt = simSteps === 1 ? dt : simGap / simSteps;
    last = now;
    tWorld += real;

    // The demo runs only while it is being visited: in the overview its postcard stands in for it.
    var def = defs[active];
    if (def && built[active] && !testing && !overview) {
      if (paused || sweep.busy || grips.hold) {
        // Paused, or a grip holds the run at its start: no update, so the demo keeps its state. The readout and
        // the graph still follow the controls.
        readoutClock += real;
      } else {
        if (rng.fixed && lens === 'expert') {
          // Fixed step: exactly 1/60 s per step, as many steps as the clock owes, four at most. The run then
          // depends on the number of steps alone, not on the frame rate.
          fixAcc = Math.min(fixAcc + real, 4 / 60);
          simSteps = Math.floor(fixAcc * 60 + 1e-6);
          fixAcc -= simSteps / 60;
          simDt = 1 / 60;
        }
        var stepT0 = (window.performance && performance.now) ? performance.now() : 0;
        for (var si = 0; si < simSteps; si++) {
          tActive += simDt;
          trailStamp++; trailClock = tActive;
          safe(def, 'update', [simDt, params[active], tActive]);
        }
        trailClock = -1;
        if (snd.on) soundFrame(def);
        // Cost of one step in ms, smoothed; a change of station starts the estimate afresh through stepCostFor.
        var oneStep = ((window.performance && performance.now ? performance.now() : 0) - stepT0) / Math.max(1, simSteps);
        if (stepCostFor !== active) { stepCostFor = active; stepCost = oneStep; } else if (simSteps) stepCost += (oneStep - stepCost) * 0.1;
        readoutClock += simDt * simSteps;
        questClock += real;
        if (questClock >= 0.25) { questClock = 0; checkQuest(); checkTasks(); syncGhost(); syncSweep(); if (loads.stale) freshenCard(); }
      }
      if (readoutClock >= 0.125) { readoutClock = 0; renderReadout(); drawTools(); if (tab === 'theory') drawNumbers(); }
      graph.clock += real;
      if (graph.clock >= 0.083) { graph.clock = 0; drawGraph(); }
    }

    if (keepN && now >= keepUntil) { keepN = 0; applyVisibility(); }
    if (overview && !reduce && pointersDown === 0) goal.yaw += dt * 0.04;

    var a = reduce ? 1 : 1 - Math.exp(-3.2 * real);
    if (fly) {
      flightPose(real);
    } else {
      // No move under way: the rig eases to wherever dragging, zooming or a resize has put the goal.
      var ar = reduce ? 1 : 1 - Math.exp(-9 * real);
      cam.tx += (goal.tx - cam.tx) * a;
      cam.ty += (goal.ty - cam.ty) * a;
      cam.tz += (goal.tz - cam.tz) * a;
      cam.yaw += (goal.yaw - cam.yaw) * ar;
      cam.pitch += (goal.pitch - cam.pitch) * ar;
      cam.dist += (goal.dist - cam.dist) * ar;
    }
    var collapsed = ui.card && ui.card.classList.contains('collapsed');
    var vw = canvas.clientWidth || window.innerWidth, vh = canvas.clientHeight || window.innerHeight;
    // Phone: the sheet covers the bottom of the view, so drop the rig until the island sits in the clear band above it.
    // Hidden, the phone's card still holds the level-1 controls, so its height counts either way. A phone on its
    // side has the card beside the scene, not under it: only the bar covers anything, at the top.
    var shiftGoal = 0, phone = narrow(), wide = phone && sideways();
    if (phone && !overview && ui.card) {
      var barH = ui.bar ? ui.bar.offsetHeight - 14 : 70;
      shiftGoal = clamp(((wide && !full ? 0 : ui.card.offsetHeight) - barH) / (vh || 1), -0.3, 0.55) * Math.tan(camera.fov * DEG / 2);
    }
    var beside = graphOver();
    if (beside) shiftGoal = 2 * GRAPH_UP * Math.tan(camera.fov * DEG / 2);
    shift += (shiftGoal - shift) * a;
    // On wide screens the card hides the left of the view: slide the picture right by half the card width (CSS px).
    // A phone on its side has the card column on the right: slide the picture left by half of it.
    var sideGoal = (!phone && !overview && !collapsed && ui.card) ? (ui.card.offsetWidth + 24) / 2 : 0;
    if (beside && ui.graph) sideGoal -= ui.graph.offsetWidth * GRAPH_LEFT / 2 * clamp((vw - ui.card.offsetWidth - 600) / 300, 0, 1);      // no room to the left on a small window
    if (wide && !full && !overview && ui.card) sideGoal = -ui.card.offsetWidth / 2;
    side += (sideGoal - side) * a;
    if (Math.abs(side) > 0.5) camera.setViewOffset(vw, vh, -side, 0, vw, vh);
    else if (camera.view) camera.clearViewOffset();
    applyCam();

    // Thinner fog from far away, so the top of the helix still shows in the overview.
    if (scene.fog && scene.fog.isFogExp2) {
      var fg = overview ? clamp(0.4 / Math.max(cam.dist, 1), 0.0005, FOG) : FOG;    // floor: the density for 800 m, beyond the farthest pull-back
      scene.fog.density += (fg - scene.fog.density) * a;
    }

    if (skyRig) skyRig.position.copy(camera.position);
    if (overview) drawOvNames();
    else if (phone && built[active]) {
      labelClock += real;
      if (labelClock >= 0.3) { labelClock = 0; fitLabels(islands[active].group); }
    }
    if (scenery) sceneryCall('update', [real, tWorld, camera, overview]);

    if (overview) {
      lodClock += real;
      if (lodClock >= 0.3) { lodClock = 0; if (markNear()) applyVisibility(); }
    }
    if (titlesDirty && titles && !fly) { titlesDirty = false; titles.draw(); }    // a new visited tick, once the camera rests
    if (titles) titles.update(camera);
    if (stampMarks) stampMarks.update(camera);
    if (cards) cards.update(camera);
    if (threadsDirty) paintThreads();
    tickFades(real);
    // Back from the overview or a test, once the camera has landed: the voyage takes up again where the visitor stands.
    if (voyage.want && !voyage.on && !overview && !fly && !testing) setVoyage(true, true);
    tickVoyage(real);
    if (fader) fader.update(camera);
    tickRims(real);
    tickShadows(real);

    renderFrame();
    tickGrips(real);
    stat.cpuMs = performance.now() - t0;
  }

  // What the start needs to know before the first frame: the visitor's progress, and the island the visit opens on.
  // A link to a step wins; a returning visitor resumes at the last island; a first visit starts at island 1,
  // or in Explore at the first stop of the short tour.
  var prepared = false, startLink = null;
  function prepare() {
    if (prepared) return;
    prepared = true;
    loadProgress();
    loadThreads();
    loadTools();
    var first = onTour() ? tour[0] : 1;
    startLink = parseHash(window.location.hash);
    active = (startLink && startLink.n) || lastSeen || first;
    bareStart = !startLink && !lastSeen && first !== 1;
  }
  // The station file to load before PW.start: the one holding the island the visit opens on. '' if it is in already.
  PW.firstFile = function () {
    prepare();
    var f = fileOf[active];
    return f && !defs[active] ? f.src : '';
  };

  PW.start = function () {
    if (started) return;
    started = true;
    reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    prepare();
    fileList.forEach(fileSettled);
    wireHud();
    canvas = $('scene');
    var link = startLink;
    window.addEventListener('online', function () { fileList.forEach(function (f) { if (f.state === 'failed') f.state = ''; }); if (!defs[active]) wantIsland(active); pumpFiles(); });

    try {
      if (!window.THREE) throw new Error('three.js did not load');
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    } catch (e) {
      console.error('[Science Trail] cannot start the 3D view', e);
      renderCard();
      // No 3D view: the same island exists as a plain page, in the visitor's language.
      if (ui.hint) {
        var page = el('a', '', 'Read this island as a page');
        var pageLang = (link && link.lang) || i18n.pick();
        page.href = pageLang + '/' + active + '.html';
        ui.hint.textContent = '';
        ui.hint.appendChild(el('span', '', 'The 3D view could not start: this browser or device has no WebGL. '));
        ui.hint.appendChild(page);
        ui.hint.classList.remove('gone');
        ui.hint.classList.add('fail');
      }
      setLang((link && link.lang) || i18n.pick(), true);
      return;
    }

    var over = window.PW_GFX;
    if (over && typeof over === 'object') Object.keys(over).forEach(function (k) { if (GFX.hasOwnProperty(k)) GFX[k] = over[k]; });

    pixelRatio = ratioCap();
    renderer.setPixelRatio(pixelRatio);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setClearColor(PW.C.ink, 1);
    setupTone();
    // The shadow map stays switched on, so the programs never change; tickShadows decides whether it is drawn.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = GFX.shadowSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1d2152, FOG);
    camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2500);

    rig = lightRig(scene, GFX.shadowMap);
    scene.environment = buildEnvironment();

    new THREE.Sprite().geometry.userData.shared = true;     // one quad behind every sprite: unloading skips it

    // Plain scene: the visitor's choice (map drawer), or ?plain=1 for a test. The scenery file is then left out:
    // no clouds, far objects or island props, only the sky the engine draws itself.
    plain = wantPlain();
    scenery = (!plain && PW.scenery && typeof PW.scenery === 'object') ? PW.scenery : null;
    if (!scenery) buildSky();
    buildIslands();
    buildTitles();
    buildCards();
    buildThreadLines();
    if (scenery) {
      var info = { islands: [], parts: PW.parts, top: topY, radius: RADIUS, overview: ovNominal };
      for (var n = 1; n <= N; n++) {
        var s = islands[n];
        info.islands.push({ n: n, x: s.x, y: s.y, z: s.z, theta: s.theta, part: s.part });
      }
      if (!sceneryCall('build', [scene, info])) buildSky();    // a broken scenery file still leaves a sky
      for (n = 1; n <= N; n++) {
        // decorate throws are logged once per island batch, and never stop the next island
        var isle = islands[n], before = isle.isl.children.slice();
        try {
          if (typeof scenery.decorate === 'function') scenery.decorate(n, isle.isl, isle.part);
        } catch (e) {
          if (!sceneryErr.decorate) { sceneryErr.decorate = true; console.error('[Science Trail] scenery failed in decorate (island ' + n + ')', e); }
        }
        // Whatever the call added is this island's props: shown only near the visitor.
        for (var c = 0; c < isle.isl.children.length; c++) {
          if (before.indexOf(isle.isl.children[c]) < 0) isle.props.push(isle.isl.children[c]);
        }
      }
    }
    var saved = '';
    try { saved = window.localStorage.getItem(GFX_STORE) || ''; } catch (e) { saved = ''; }
    setQuality(saved, false);
    resize();

    buildStation(active);
    islands[active].seen = ++visitClock;
    sunAz = islands[active].theta;
    applyVisibility();
    setGoal();
    goal.yaw = islands[active].theta;
    cam.tx = goal.tx; cam.ty = goal.ty; cam.tz = goal.tz;
    cam.yaw = goal.yaw; cam.pitch = goal.pitch; cam.dist = goal.dist;
    applyCam();

    wirePointer();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', function () { last = performance.now(); if (document.hidden) { soundQuiet(); stopReading(); if (tilt.on) tiltOff(); gripEnd(false); } });
    // Tilt never outlives the visitor's attention: another window or app in front switches it off. (Not while the
    // leave is being asked: the system's own question takes the focus.)
    window.addEventListener('blur', function () { if (tilt.on) tiltOff(); });
    grips.box = $('grips');
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(function () {
        labels.forEach(function (s) { s._redraw(); });
        if (titles) titles.draw();
      });
    }

    PW._dbg = { bets: bets, placeBet: placeBet, whys: whys, tasks: taskState, taskNow: taskNow, checkTasks: checkTasks, recall: recall, recallShift: function (ms) { recallShift += ms; askFor = 0; }, setMap: setMap, winStep: winStep, touch: touchControl,
      renderer: renderer, scene: scene, camera: camera, islands: islands, renderFrame: renderFrame, gfx: gfx, GFX: GFX, setLevel: setLevel,
      shadow: shadow, rig: rig,
      capture: capture, unload: unload, titles: titles, cards: cards, adapt: adapt, adaptRes: adaptRes,
      reloadThreads: refreshThreads,      // after changing PW.themes or PW.threads by hand
      openWelcome: openWelcome, daily: daily, dailyText: dailyText, syncDaily: syncDaily, sweep: sweep, snd: snd, reading: reading, readingText: readingText, speechPieces: speechPieces, loads: loads, files: fileList, params: params, said: said, goal: goal, cam: cam, applySettings: applySettings, dataText: dataText, logText: logText, tableStrings: tableStrings, offlineFiles: offlineFiles, parseHash: parseHash, linkText: linkText, applyLink: applyLink, voyage: voyage, defs: defs,
      tilt: tilt, tiltCan: tiltCan, grips: grips, settle: settle, handsOpen: handsOpen,
      gripAt: function (i, v, k) { var h = handlesOf(defs[active])[i]; return h && gripPoint(h, v, k) ? [gripPt.x, gripPt.y] : null; }     // where handle i would sit on screen at value v
    };

    wasNarrow = narrow();
    if (lens === 'explore') enterExplore(active);
    renderCard();
    restart();
    markSeen(active);
    // The language: the link's, else the visitor's choice, else the browser's. Its dictionary is in the page already, or on its way.
    setLang((link && link.lang) || i18n.pick(), true);
    if (link && link.setup) applyLink(link);    // a set-up link brings its lens and values
    if (!lensStored) openWelcome(false);    // a first visit: say what this is and offer the three lenses
    // The voyage is how one travels, unless the visitor has switched it off.
    voyage.want = storeGet(VOYAGE_STORE) !== '0';
    if (voyage.want) setVoyage(true, true);
    buildTimer = setTimeout(buildNext, 120);
    last = performance.now();
    looping = true;
    requestAnimationFrame(frame);
    // The other station files: the visited island's own, if the page did not bring it, then the rest in the background.
    wantIsland(active);
    setTimeout(function () { idle(pumpFiles); }, 400);
  };

  // --------------------------------------------------------------- self-test

  function errText(e) { return String(e && e.message ? (e.name ? e.name + ': ' : '') + e.message : e); }

  function describe(p) {
    var out = [];
    Object.keys(p).forEach(function (k) {
      var v = p[k];
      out.push(k + '=' + (typeof v === 'number' ? Number(v.toPrecision(6)) : String(v)));
    });
    return out.join(', ');
  }

  // The parameter sets one station is run with.
  function paramSets(def) {
    var cs = list(def.controls).filter(function (c) { return c && c.key !== undefined; });
    function isSlider(c) { return c.type !== 'toggle' && c.type !== 'select' && c.type !== 'button'; }
    var sliders = cs.filter(isSlider);
    var toggles = cs.filter(function (c) { return c.type === 'toggle'; });
    var buttons = cs.filter(function (c) { return c.type === 'button'; });
    var sets = [{ name: 'defaults', p: defaults(def) }];
    var p;
    if (sliders.length) {
      p = defaults(def);
      sliders.forEach(function (c) { if (isFinite(Number(c.min))) p[c.key] = Number(c.min); });
      sets.push({ name: 'sliders at min', p: p });
      p = defaults(def);
      sliders.forEach(function (c) { if (isFinite(Number(c.max))) p[c.key] = Number(c.max); });
      sets.push({ name: 'sliders at max', p: p });
    }
    cs.forEach(function (c) {
      if (c.type !== 'select') return;
      optionList(c).forEach(function (o) {
        var q = defaults(def);
        q[c.key] = o.value;
        sets.push({ name: 'select ' + c.key + ' = ' + String(o.value), p: q });
      });
    });
    if (toggles.length) {
      p = defaults(def);
      toggles.forEach(function (c) { p[c.key] = !p[c.key]; });
      sets.push({ name: 'toggles flipped', p: p });
    }
    if (buttons.length) {
      sets.push({ name: 'buttons pressed once', p: defaults(def), press: buttons.map(function (c) { return c.key; }) });
    }
    if (def.explore && def.explore.start) {
      p = defaults(def);
      writeStart(def, p);
      sets.push({ name: 'Explore opening', p: p });
    }
    // Expert can type a value out to hardMin or hardMax: each such end is run, in the mode the control belongs to.
    sliders.forEach(function (c) {
      ['hardMin', 'hardMax'].forEach(function (hk) {
        if (c[hk] === undefined || !isFinite(Number(c[hk]))) return;
        var q = defaults(def);
        if (c.when && typeof c.when === 'object') {
          cs.forEach(function (m) {
            if (!Object.prototype.hasOwnProperty.call(c.when, m.key)) return;
            var v = startValue(m, [].concat(c.when[m.key])[0]);
            if (v !== undefined) q[m.key] = v;
          });
        }
        q[c.key] = Number(c[hk]);
        sets.push({ name: 'typed ' + c.key + ' at ' + hk, p: q });
      });
    });
    return sets;
  }

  // Non-finite numbers in the transforms, vertex positions and instance matrices under a station group.
  function scanGroup(g) {
    var bad = [], idx = 0;
    function who(o) { return (o.name ? '"' + o.name + '"' : o.type || 'object') + ' #' + idx; }
    function firstBad(a, limit) {
      var m = Math.min(a.length, limit);
      for (var i = 0; i < m; i++) if (!isFinite(a[i])) return i;
      return -1;
    }
    g.traverse(function (o) {
      idx++;
      if (bad.length >= 5) return;
      var p = o.position, q = o.quaternion, s = o.scale;
      if (!(isFinite(p.x) && isFinite(p.y) && isFinite(p.z))) bad.push('position of ' + who(o));
      if (!(isFinite(q.x) && isFinite(q.y) && isFinite(q.z) && isFinite(q.w))) bad.push('quaternion of ' + who(o));
      if (!(isFinite(s.x) && isFinite(s.y) && isFinite(s.z))) bad.push('scale of ' + who(o));
      var attr = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
      var arr = attr && (attr.array || (attr.data && attr.data.array));
      var i;
      if (arr && (i = firstBad(arr, 600)) >= 0) bad.push('vertex positions of ' + who(o) + ' (value ' + i + ')');
      if (o.isInstancedMesh && o.instanceMatrix && o.instanceMatrix.array) {
        i = firstBad(o.instanceMatrix.array, Math.min(600, (o.count || 0) * 16));
        if (i >= 0) bad.push('instance matrices of ' + who(o) + ' (value ' + i + ')');
      }
    });
    return bad;
  }

  function testStation(n, steps, ctx, cw, ch) {
    var def = defs[n];
    var errors = [];
    function note(msg) { if (errors.indexOf(msg) < 0 && errors.length < 40) errors.push(msg); }
    var res = { n: n, title: String(def.title || ''), ok: false, errors: errors, sets: 0 };

    if (!islands[n]) { note('the 3D world is not running, so the station could not be built'); return res; }
    if (!buildStation(n)) { note('build threw: ' + (buildErr[n] || 'unknown error')); return res; }
    var g = islands[n].group;
    var quest = list(def.quest);

    function drawPanel(tag, p, when) {
      if (!hasPanel(def) || !ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.save();
      try { def.panel.draw(ctx, cw, ch, p); }
      catch (e) { note(tag + 'panel.draw threw ' + when + ': ' + errText(e)); }
      ctx.restore();
    }

    paramSets(def).forEach(function (set) {
      var p = set.p, k, t = 0, dt = 1 / 60;
      var tag = '[' + set.name + (Object.keys(p).length ? ' | ' + describe(p) : '') + '] ';
      res.sets++;

      if (typeof def.reset === 'function') {
        try { def.reset(p); } catch (e) { note(tag + 'reset threw: ' + errText(e)); }
      }
      drawPanel(tag, p, 'right after reset');

      if (typeof def.update === 'function') {
        for (k = 0; k < steps; k++) {
          if (set.press && k === Math.min(30, steps - 1)) set.press.forEach(function (key) { p[key] = 1; });
          t += dt;
          try { def.update(dt, p, t); }
          catch (e) { note(tag + 'update threw at frame ' + (k + 1) + ': ' + errText(e)); break; }
        }
      }

      // The island's sound: called with a recorder in place of PW.sound. It must not throw, and every number it
      // passes must be finite.
      if (def.sound !== undefined) {
        if (typeof def.sound !== 'function') note('sound must be a function');
        else {
          var heard = { tone: function (id, f, g2) { if (!fin(f) || !fin(g2)) note(tag + 'sound passed tone("' + id + '", ' + f + ', ' + g2 + ')'); },
            tick: function (f, g2) { if (!fin(f) || !fin(g2)) note(tag + 'sound passed tick(' + f + ', ' + g2 + ')'); } };
          try { def.sound(p, heard); } catch (e) { note(tag + 'sound threw: ' + errText(e)); }
        }
        if (def.soundNote !== undefined && (typeof def.soundNote !== 'string' || !def.soundNote)) note('soundNote must be a sentence');
      }

      if (def.tools && typeof def.tools === 'object') Object.keys(def.tools).forEach(function (id) {
        if (typeof def.tools[id] !== 'function') return;
        var d;
        try { d = def.tools[id](p); } catch (e) { note(tag + 'tools.' + id + ' threw: ' + errText(e)); return; }
        if (!d || typeof d !== 'object') { note(tag + 'tools.' + id + ' returned nothing'); return; }
        if (typeof d.note !== 'string' || !d.note || /NaN|undefined|Infinity|\[object/.test(d.note)) note(tag + 'tools.' + id + ' note is "' + d.note + '"');
        if (id === 'hill') {
          if (!Array.isArray(d.curve) || d.curve.length < 8 || d.curve.length > 200) note(tag + 'tools.hill curve needs 8 to 200 points');
          else if (d.curve.some(function (q) { return !Array.isArray(q) || !isFinite(q[0]) || !isFinite(q[1]); })) note(tag + 'tools.hill curve holds a point that is not a pair of numbers');
          else if (d.curve.some(function (q, i) { return i > 0 && !(q[0] > d.curve[i - 1][0]); })) note(tag + 'tools.hill curve must run left to right');
          if (d.ball === undefined || d.ball === null) note(tag + 'tools.hill has no ball');
        } else {
          if (!(d.t >= 0 && d.t <= 1)) note(tag + 'tools.heat t must be between 0 and 1');
          if (d.share !== undefined && d.share !== null && !(d.share >= 0 && d.share <= 1)) note(tag + 'tools.heat share must be between 0 and 1');
        }
      });
      if (typeof def.readout === 'function') {
        var rows, nan0 = fmtBad, threw = false;
        try { rows = def.readout(p); } catch (e) { threw = true; note(tag + 'readout threw: ' + errText(e)); }
        if (!threw) {
          if (fmtBad > nan0) note(tag + 'readout formatted a NaN with PW.fmt');
          if (!Array.isArray(rows)) note(tag + 'readout did not return an array');
          else {
            if (rows.length > 5) note(tag + 'readout returned ' + rows.length + ' rows (5 at most)');
            rows.forEach(function (r, i) {
              if (!Array.isArray(r) || r.length !== 2 || typeof r[0] !== 'string' || typeof r[1] !== 'string') {
                note(tag + 'readout row ' + (i + 1) + ' is not a pair of strings');
              } else if (/NaN|undefined|Infinity|\[object/.test(r[1])) {
                note(tag + 'readout row "' + r[0] + '" shows "' + r[1] + '"');
              }
            });
          }
        }
      }
      drawPanel(tag, p, 'after ' + steps + ' frames');

      scanGroup(g).forEach(function (b) { note(tag + 'non-finite ' + b); });

      // What "Copy data" would put on the clipboard: named columns, rows of finite numbers, not too many.
      if (typeof def.data === 'function') {
        var d, dOk = true;
        try { d = def.data(p); } catch (e) { dOk = false; note(tag + 'data threw: ' + errText(e)); }
        if (dOk) {
          if (!d || !Array.isArray(d.cols) || !Array.isArray(d.rows)) note(tag + 'data did not return { cols, rows }');
          else {
            if (!d.cols.length || d.cols.some(function (x) { return typeof x !== 'string' || !x; })) note(tag + 'data cols must be non-empty strings');
            if (d.rows.length > 3000) note(tag + 'data returned ' + d.rows.length + ' rows (3,000 at most)');
            var badRow = -1;
            for (var ri = 0; ri < d.rows.length && badRow < 0; ri++) {
              var row = d.rows[ri];
              if (!Array.isArray(row) || row.length !== d.cols.length || row.some(function (x) { return typeof x !== 'number' || !isFinite(x); })) badRow = ri;
            }
            if (badRow >= 0) note(tag + 'data row ' + (badRow + 1) + ' is not ' + d.cols.length + ' finite numbers');
          }
        }
      }

      // Every quest step must answer at every setting: no throw, and a plain true or false.
      quest.forEach(function (q, qi) {
        if (!q || typeof q.done !== 'function') return;
        var r;
        try { r = q.done(p); } catch (e) { note(tag + 'quest step ' + (qi + 1) + ' done() threw: ' + errText(e)); return; }
        if (typeof r !== 'boolean') note(tag + 'quest step ' + (qi + 1) + ' done() returned ' + String(r) + ', not true or false');
      });
    });

    // The quest: well formed, and not won on arrival. From reset at the Explore opening values the first step
    // must stay unwon for two seconds of simulated time, checked four times a second as the engine does.
    // Checked tasks and the "why": well formed, and each task can be done. From reset at the task's own settings
    // (every button pressed once) the island runs up to 20 s of simulated time: a number to predict or to score must
    // turn up, and must not be there before the run; a doing-step that names a winning set-up must be won.
    if (def.tasks !== undefined && !Array.isArray(def.tasks)) note('tasks must be a list');
    if (list(def.tasks).length > 2) note('an island has two tasks at most (this one has ' + def.tasks.length + ')');
    function warn(msg) { (res.warnings = res.warnings || []).push(msg); }
    list(def.tasks).forEach(function (t, ti) {
      var tag = '[task ' + (ti + 1) + '] ', kind = taskKind(t);
      if (!kind) { note(tag + 'needs text and one of guess.value, done, score.value'); return; }
      if (t.hint !== undefined && typeof t.hint !== 'string') note(tag + 'hint must be a string');
      if (kind === 'guess') {
        if (typeof t.guess.how !== 'string' || !t.guess.how) note(tag + 'guess.how is missing: one worked line, shown after a win and when the set-ups run out');
        if (t.guess.ready !== undefined && typeof t.guess.ready !== 'function') note(tag + 'guess.ready must be a function');
        if (t.guess.wrong !== undefined && (!Array.isArray(t.guess.wrong) || t.guess.wrong.some(function (wm) { return !wm || typeof wm.value !== 'function' || typeof wm.say !== 'string' || !wm.say; }))) {
          note(tag + 'guess.wrong must be a list of { value: function, say: sentence }');
        }
        if (t.guess.tolAbs !== undefined && !(typeof t.guess.tolAbs === 'number' && t.guess.tolAbs > 0)) note(tag + 'guess.tolAbs must be a number above 0');
        if (t.guess.from !== undefined) {
          if (!t.guess.from || typeof t.guess.from !== 'object') note(tag + 'guess.from must be an object of control values');
          else Object.keys(t.guess.from).forEach(function (k) {
            var fc = list(def.controls).filter(function (x) { return x && x.key === k && x.type !== 'button'; })[0];
            if (!fc || (fc.type !== 'toggle' && (fc.type === 'select' ? startValue(fc, t.guess.from[k]) : typedValue(fc, Number(t.guess.from[k]))) === undefined)) note(tag + 'guess.from.' + k + ' is not a control of this island, or not a value it takes');
          });
        }
      }
      // A doing-step that says nothing on a near miss leaves the learner guessing: a warning.
      if (kind === 'done' && typeof t.none !== 'function' && !t.hint) warn(tag + 'a done task with neither none nor hint says nothing on a near miss');
      if (kind === 'done' && (typeof t.say !== 'string' || !t.say)) note(tag + 'say is missing: one sentence of what was just shown');
      if (kind === 'done' && t.none !== undefined && typeof t.none !== 'function') note(tag + 'none must be a function');
      if (t.hint !== undefined && typeof t.hint !== 'string') note(tag + 'hint must be a sentence');
      var tp = defaults(def), at = t.at;
      if (at !== undefined && (!at || typeof at !== 'object')) note(tag + 'at must be an object of control values');
      else if (at) Object.keys(at).forEach(function (k) {
        var c = list(def.controls).filter(function (x) { return x && x.key === k && x.type !== 'button'; })[0];
        var v = c ? (c.type === 'toggle' ? !!at[k] : (c.type === 'select' ? startValue(c, at[k]) : typedValue(c, Number(at[k])))) : undefined;
        if (v === undefined) note(tag + 'at.' + k + ' is not a control of this island, or not a value it takes');
        else tp[k] = v;
      });
      if (kind === 'guess' && !(Number(t.guess.tol) > 0 && Number(t.guess.tol) <= 0.5)) note(tag + 'guess.tol must be above 0 and at most 0.5');
      var none = kind === 'guess' ? t.guess.none : undefined, noneSaid = false;
      if (none !== undefined && typeof none !== 'function') { note(tag + 'guess.none must be a function'); none = undefined; }
      if (kind === 'score') {
        var sb = t.score.best, sg = t.score.goal;
        if (t.score.better !== 'low' && t.score.better !== 'high') note(tag + 'score.better must be "low" or "high"');
        if (typeof sb !== 'number' || !isFinite(sb)) note(tag + 'score.best is missing: the best number the author found');
        if (typeof sg !== 'number' || !isFinite(sg)) note(tag + 'score.goal is missing: the number to pass, as the text states it');
        else if (typeof sb === 'number' && isFinite(sb) && (t.score.better === 'low' ? sg < sb : sg > sb)) note(tag + 'score.goal (' + sg + ') lies beyond score.best (' + sb + '): nobody could pass it');
        if (t.score.sample !== undefined) note(tag + 'score.sample is no longer used: give best and goal');
        if (t.score.none !== undefined && typeof t.score.none !== 'function') note(tag + 'score.none must be a function');
        if (t.say !== undefined && (typeof t.say !== 'string' || !t.say)) note(tag + 'say must be a sentence');
      }
      if (kind === 'done' && !at) return;       // no winning set-up named: nothing to run
      if (kind === 'guess' && t.guess.then !== undefined) {
        // Each set-up of the list must be one the island takes and give a finite number: at once (a formula), or
        // from the run that follows the lock-in.
        var th = t.guess.then;
        if (!Array.isArray(th) || !th.length) { note(tag + 'guess.then must be a list of set-ups'); return; }
        th.forEach(function (o, oi) {
          var tg = tag + 'guess.then[' + oi + '] ', q = defaults(def), bad = false;
          if (!o || typeof o !== 'object' || !Object.keys(o).filter(function (k) { return k !== 'label'; }).length) { note(tg + 'must be an object of control values'); return; }
          if (o.label !== undefined && (typeof o.label !== 'string' || !o.label)) note(tg + 'label must be a few words');
          Object.keys(o).forEach(function (k) {
            if (k === 'label') return;
            var c = list(def.controls).filter(function (x) { return x && x.key === k && x.type !== 'button'; })[0];
            var v = c ? (c.type === 'toggle' ? !!o[k] : (c.type === 'select' ? startValue(c, o[k]) : typedValue(c, Number(o[k])))) : undefined;
            if (v === undefined) { bad = true; note(tg + k + ' is not a control of this island, or not a value it takes'); }
            else q[k] = v;
          });
          if (bad) return;
          try {
            if (typeof def.reset === 'function') def.reset(q);
            var rd = typeof t.guess.ready === 'function' ? t.guess.ready(q) : '';
            if (typeof rd === 'string' && rd) note(tg + 'guess.ready refuses this set-up ("' + rd + '")');
            var r = t.guess.value(q), rt = 0, gaveUp = false;
            // No number yet: the run measures it. It must turn up within 20 s, before guess.none gives up.
            for (var rk = 0; rk < 1200 && (r === null || r === undefined); rk++) {
              rt += 1 / 60;
              if (typeof def.update === 'function') def.update(1 / 60, q, rt);
              if (rk % 15 === 14) {
                r = t.guess.value(q);
                if ((r === null || r === undefined) && !gaveUp && typeof t.guess.none === 'function' && t.guess.none(q)) { gaveUp = true; note(tg + 'guess.none gives up after ' + rt.toFixed(1) + ' s: this set-up must be able to give the number'); }
              }
            }
            if (typeof r !== 'number' || !isFinite(r)) note(tg + 'guess.value gave ' + String(r) + (rt ? ' within 20 s of the run' : '') + ', not a finite number');
          } catch (e) { note(tg + 'threw: ' + errText(e)); }
        });
        return;
      }
      var read = kind === 'done' ? function () { return t.done(tp) === true ? 1 : null; }
        : function () { var o = kind === 'guess' ? t.guess : t.score, v = o.value(tp); return v === null || v === undefined ? null : v; };
      try {
        if (typeof def.reset === 'function') def.reset(tp);
        var v0 = read();
        if (kind === 'guess' && v0 !== null) note(tag + 'guess.value is already ' + String(v0) + ' right after reset: it must be null until the run has measured it');
        // First the run as the settings start it; if nothing turns up, once more with every button pressed once.
        var got = null, tt = 0, noneMsg = '', hasBtn = list(def.controls).some(function (c) { return c && c.type === 'button'; });
        for (var pass = 0; pass < (hasBtn ? 2 : 1) && got === null; pass++) {
          if (pass) {
            if (typeof def.reset === 'function') def.reset(tp);
            list(def.controls).forEach(function (c) { if (c && c.type === 'button') tp[c.key] = (Number(tp[c.key]) || 0) + 1; });
          }
          tt = 0; noneSaid = false; noneMsg = '';
          for (var k = 0; k < 1200 && got === null; k++) {
            tt += 1 / 60;
            if (typeof def.update === 'function') def.update(1 / 60, tp, tt);
            if (k % 15 === 14) got = read();
            if (none && !noneSaid && k % 15 === 14 && got === null && none.call(t.guess, tp)) { noneSaid = true; noneMsg = tag + 'guess.none gives up after ' + tt.toFixed(1) + ' s at the task\'s own settings: that run must be able to give the number'; }
          }
        }
        if (noneMsg) note(noneMsg);
        // The engine asks a doing-step to stay done for 1.5 s with the controls at rest.
        if (kind === 'done' && got !== null) {
          var held = true;
          for (var hk = 0; hk < 90 && held; hk++) {
            tt += 1 / 60;
            if (typeof def.update === 'function') def.update(1 / 60, tp, tt);
            if (hk % 15 === 14 && read() === null) held = false;
          }
          if (!held) warn(tag + 'done() does not stay true for 1.5 s at its own settings: the engine wins a task only after that long');
        }
        if (got === null) note(tag + (kind === 'done' ? 'done() is not true' : kind + '.value gave no number') + ' within 20 s of the run' + (at ? ' at its own settings' : ' at the default settings'));
        else if (typeof got !== 'number' || !isFinite(got)) note(tag + kind + '.value returned ' + String(got) + ', not a finite number or null');
      } catch (e) { note(tag + 'threw: ' + errText(e)); }
    });
    if (def.why !== undefined) {
      var wy = def.why || {};
      if (typeof wy.q !== 'string' || !wy.q) note('why needs a question q');
      if (!Array.isArray(wy.options) || wy.options.length < 3 || wy.options.length > 4) note('why needs three or four options');
      else {
        if (!(Math.round(Number(wy.answer)) >= 0 && Math.round(Number(wy.answer)) < wy.options.length)) note('why.answer is not one of the options');
        if (!Array.isArray(wy.because) || wy.because.length !== wy.options.length || wy.because.some(function (x) { return typeof x !== 'string' || !x; })) note('why.because needs one line per option');
        // A right answer much longer than the others can be picked by its length alone: a warning, not a failure.
        var wa = Math.round(Number(wy.answer)), wl = wy.options.map(function (x) { return String(x).length; });
        var others = wl.filter(function (x, i) { return i !== wa; }), mean = others.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, others.length);
        if (wl[wa] > 1.6 * mean) (res.warnings = res.warnings || []).push('why: the right option is ' + wl[wa] + ' characters, the others ' + Math.round(mean) + ' on average');
        if (wy.explore !== undefined && typeof wy.explore !== 'boolean') note('why.explore must be true or false');
      }
    }
    // The set-up link: no control may take a key the link keeps for itself, and a link made from any set-up
    // must read back as that set-up.
    list(def.controls).forEach(function (c) {
      if (c && LINK_KEYS.indexOf(String(c.key)) >= 0) note('control key "' + c.key + '" is reserved for the link');
    });
    paramSets(def).forEach(function (set) {
      var o = parseHash(linkHash(n, set.p, 'expert'));
      var back = o && o.n === n && o.lens === 'expert' ? linkValues(n, o.values, true) : null;
      list(def.controls).forEach(function (c) {
        if (!c || c.key === undefined || c.type === 'button') return;
        var a = set.p[c.key], b = back ? back[c.key] : undefined;
        var same = typeof a === 'number' ? typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)) : a === b;
        if (!same) note('[' + set.name + '] the link does not bring back ' + c.key + ' = ' + String(a) + ' (got ' + String(b) + ')');
      });
    });
    if (def.bet !== undefined) {
      var bt = def.bet || {};
      if (!Array.isArray(bt.options) || bt.options.length < 2 || bt.options.length > 3) note('bet needs two or three options');
      else if (!(Math.round(Number(bt.right)) >= 0 && Math.round(Number(bt.right)) < bt.options.length)) note('bet.right is not one of the options');
      if (typeof bt.miss !== 'string' || !bt.miss) note('bet has no miss line');
      if (bt.after !== undefined && !(bt.after >= 1 && bt.after <= quest.length)) note('bet.after is not a quest step');
      if (!quest.length) note('a bet needs a quest to settle it');
    }
    if (def.tools !== undefined) {
      if (!def.tools || typeof def.tools !== 'object') note('tools must be an object');
      else Object.keys(def.tools).forEach(function (id) {
        if (id !== 'hill' && id !== 'heat') note('tools.' + id + ': only hill and heat are drawn');
        else if (typeof def.tools[id] !== 'function') note('tools.' + id + ' must be a function of p');
        else if (!list(PW.tools).some(function (t) { return t && t.id === id && list(t.islands).indexOf(n) >= 0; })) note('tools.' + id + ': island ' + n + ' is not on that tool\'s list in PW.tools');
      });
    }
    if (def.notYet !== undefined && (typeof def.notYet !== 'string' || !def.notYet)) note('notYet must be a sentence');
    if (def.notYetAt !== undefined && !(def.notYetAt > n && def.notYetAt <= N)) note('notYetAt must be a later island');
    if (def.quest !== undefined) {
      if (!Array.isArray(def.quest) || quest.length < 1 || quest.length > 2) note('quest must be a list of one or two steps');
      quest.forEach(function (q, qi) {
        if (!q || typeof q.done !== 'function') note('quest step ' + (qi + 1) + ' has no done(p)');
        if (!q || typeof q.ask !== 'string' || !q.ask) note('quest step ' + (qi + 1) + ' has no ask');
        if (!q || typeof q.win !== 'string' || !q.win) note('quest step ' + (qi + 1) + ' has no win line');
      });
    }
    if (def.explore && def.explore.start && typeof def.explore.start === 'object') {
      var known = {};
      list(def.controls).forEach(function (c) { if (c && c.key !== undefined) known[c.key] = c; });
      Object.keys(def.explore.start).forEach(function (key) {
        if (!known[key]) note('explore.start sets "' + key + '", which is not a control');
        else if (startValue(known[key], def.explore.start[key]) === undefined) note('explore.start gives "' + key + '" a value it cannot take');
      });
    }
    // Expert fields: the typed range contains the slider's, and "Under the hood" has all its seven parts.
    list(def.controls).forEach(function (c) {
      if (!c || c.key === undefined) return;
      if (c.hardMin !== undefined && !(Number(c.hardMin) <= Number(c.min))) note('control "' + c.key + '": hardMin ' + c.hardMin + ' is not at or below min ' + c.min);
      if (c.hardMax !== undefined && !(Number(c.hardMax) >= Number(c.max))) note('control "' + c.key + '": hardMax ' + c.hardMax + ' is not at or above max ' + c.max);
    });
    if (def.deep && def.deep.ladder !== undefined) {
      var lad = ladderOf(def);
      if (!lad) note('deep.ladder needs words, numbers(p) and law.tex');
      else {
        if (!list(lad.law.letters).length || !list(lad.law.use).length) note('deep.ladder.law needs letters and use');
        [null, 'min', 'max', 'hardMin', 'hardMax'].forEach(function (end) {
          var q = defaults(def);
          if (end) list(def.controls).forEach(function (c) { if (c && typeof c[end] === 'number') q[c.key] = c[end]; });
          var ls;
          try { ls = lad.numbers(q); } catch (e) { ls = [errText(e) + ' NaN']; }
          if (!list(ls).length || list(ls).some(function (t) { return typeof t !== 'string' || !t || /NaN|undefined|Infinity/.test(t); })) note('deep.ladder.numbers fails at ' + (end || 'the defaults') + ': ' + JSON.stringify(ls).slice(0, 200));
        });
      }
    }
    if (def.deep && def.deep.hood !== undefined) {
      var hood = def.deep.hood;
      HOOD.forEach(function (hk) {
        var v = hood && hood[hk[0]];
        var items = Array.isArray(v) ? v : [v];
        if (!items.length || items.some(function (x) { return typeof x !== 'string' || !x.trim(); })) {
          note('deep.hood.' + hk[0] + ' must be a non-empty string or a list of them');
        }
      });
    }

    // Replay: with a fixed seed and a fixed step of 1/60 s, two runs from reset must end on the same readout.
    // If they do not, further runs narrow down why: state that reset leaves behind, the wall clock, or a random
    // source the engine cannot seed.
    var replay = function (frozen) {
      var realRandom = Math.random, keepState = rng.state, out;
      var pn = window.performance && performance.now, dn = Date.now, tick = 0;
      rng.state = 20261;
      Math.random = seededRandom;
      if (frozen) {
        try { performance.now = function () { return (tick += 1000 / 60); }; } catch (e) { /* read-only clock */ }
        Date.now = function () { return 1.7e12 + (tick += 1000 / 60); };
      }
      try {
        var q = defaults(def), tt = 0;
        if (typeof def.reset === 'function') def.reset(q);
        if (typeof def.update === 'function') {
          for (var kk = 0; kk < 180; kk++) {
            if (kk === 30) list(def.controls).forEach(function (c) { if (c && c.type === 'button') q[c.key] = 1; });
            tt += 1 / 60;
            def.update(1 / 60, q, tt);
          }
        }
        out = JSON.stringify(typeof def.readout === 'function' ? def.readout(q) : null);
      } catch (e) { out = 'threw: ' + errText(e); }
      finally {
        Math.random = realRandom;
        rng.state = keepState;
        if (frozen) { try { performance.now = pn; } catch (e) { /* nothing was replaced */ } Date.now = dn; }
      }
      return out;
    };
    var runA = replay(false), runB = replay(false);
    res.replay = { same: runA === runB, cause: '' };
    if (runA !== runB) {
      var runC = replay(false);
      if (runB === runC) res.replay.cause = 'the first run differs from the next two, which agree: reset leaves state behind from the run before';
      else if (replay(true) === replay(true)) res.replay.cause = 'the runs agree once Date.now and performance.now are frozen: the run reads the wall clock';
      else res.replay.cause = 'every run differs: a random source the engine cannot seed (a reference to Math.random kept from load time, or crypto), or state that reset does not restore';
      note('[replay | seed 20261, fixed step] two runs from reset end on different readouts; ' + res.replay.cause);
    }

    if (quest.length && quest[0] && typeof quest[0].done === 'function') {
      var op = defaults(def), wonAt = -1, k2, t2 = 0;
      writeStart(def, op);
      try {
        if (typeof def.reset === 'function') def.reset(op);
        for (k2 = 0; k2 <= 120 && wonAt < 0; k2++) {
          if (k2 % 15 === 0 && quest[0].done(op) === true) wonAt = t2;
          if (k2 < 120 && typeof def.update === 'function') { t2 += 1 / 60; def.update(1 / 60, op, t2); }
        }
      } catch (e) { note('[Explore opening | ' + describe(op) + '] the quest check threw: ' + errText(e)); }
      if (wonAt >= 0) {
        note('[Explore opening | ' + describe(op) + '] quest step 1 is already won ' + wonAt.toFixed(2) +
          ' s after reset, before the visitor has done anything');
      }
    }

    // Hands on the scene: every handle names a slider or a button and has a place inside the island at the ends
    // and the default of its control; tilt names a slider, a way to read the phone and a sentence on how to hold it.
    if (def.handles !== undefined) {
      var hl = def.handles, hp = defaults(def);
      if (!Array.isArray(hl) || hl.length < 1 || hl.length > 2) note('handles must be a list of one or two handles');
      if (list(hl).filter(function (h) { var k = h ? ctlOf(def, h.key) : null; return k && ctlIsSlider(k); }).length > 1) note('handles: one drag ring to an island (a second handle may be a tap on a button)');
      list(hl).forEach(function (h, hi) {
        var hc = h ? ctlOf(def, h.key) : null, htag = 'handle ' + (hi + 1) + ': ';
        if (!h || typeof h.at !== 'function') { note(htag + 'needs at(v, p)'); return; }
        if (!hc || !(ctlIsSlider(hc) || hc.type === 'button')) { note(htag + 'key "' + h.key + '" is not a slider or a button of this island'); return; }
        if (h.hold !== undefined && typeof h.hold !== 'boolean') note(htag + 'hold must be true or false');
        if (h.hold && hc.type === 'button') note(htag + 'hold is for a slider, not a button');
        if (h['in'] !== undefined && !(h['in'] && h['in'].isObject3D)) note(htag + '`in` must be an Object3D');
        if (h.ride !== undefined && !(h.ride && h.ride.isObject3D)) note(htag + '`ride` must be an Object3D');
        if (h.twin !== undefined && (typeof h.twin !== 'function' || hc.type === 'button')) note(htag + '`twin` must be a function like at, on a slider');
        if (h.pick !== undefined && (typeof h.pick !== 'function' || typeof h.twin !== 'function')) note(htag + '`pick` must be a function, beside a twin');
        if (h.stem !== undefined && !(Array.isArray(h.stem) && h.stem.length === 3 && fin(h.stem[0]) && fin(h.stem[1]) && fin(h.stem[2]))) note(htag + '`stem` must be a point [x, y, z]');
        if (h.stem !== undefined && hc.type === 'button') note(htag + '`stem` is for a slider, not a button');
        (hc.type === 'button' ? [0] : [Number(hc.min), Number(hp[hc.key]), Number(hc.max)]).forEach(function (hv) {
          var a = null;
          try { a = h.at(hv, hp); } catch (e) { note(htag + 'at(' + hv + ') threw: ' + errText(e)); return; }
          if (typeof h.twin === 'function') {
            var a2 = null;
            try { a2 = h.twin(hv, hp); } catch (e) { note(htag + 'twin(' + hv + ') threw: ' + errText(e)); }
            if (a2 && !(Array.isArray(a2) && a2.length === 3 && fin(a2[0]) && fin(a2[1]) && fin(a2[2]))) note(htag + 'twin(' + hv + ') must return three finite numbers');
          }
          if (!Array.isArray(a) || a.length !== 3 || !fin(a[0]) || !fin(a[1]) || !fin(a[2])) { note(htag + 'at(' + hv + ') must return three finite numbers'); return; }
          if (!h['in'] && (Math.hypot(a[0], a[2]) > 6.001 || a[1] < -0.001 || a[1] > 8.001)) note(htag + 'at(' + hv + ') is outside the island (radius 6, height 8)');
        });
      });
    }
    if (def.tilt !== undefined) {
      var tl = def.tilt;
      if (!tl || !ctlIsSlider(ctlOf(def, tl.key))) note('tilt.key must be a slider of this island');
      else if (tl.from !== 'flat' && tl.from !== 'edge') note('tilt.from must be "flat" or "edge"');
      else if (typeof tl.hint !== 'string' || !/\S+\s+\S+.*[.!?]$/.test(tl.hint)) note('tilt.hint must be a sentence on how to hold the phone');
    }

    // The sweep: the first slider against the first readout row that starts with a number, nine short runs.
    // Nothing may throw, and the island must draw as many objects after it as before.
    var swRows = def.sweep && typeof def.sweep === 'object' ? def.sweep.rows : null;
    if (typeof swRows === 'function') { try { swRows = swRows.call(def.sweep, defaults(def)); } catch (e) { note('sweep.rows threw: ' + errText(e)); swRows = null; } }
    // A list must name a row; a function may return none for a mode with nothing to sweep (the button then hides).
    if (def.sweep !== undefined && def.sweep !== false && !(Array.isArray(swRows) && (swRows.length || typeof def.sweep.rows === 'function') &&
        swRows.every(function (x) { return x === Math.round(x) && x >= 0 && x <= 4; }))) note('sweep can only be false (no sweep on this island) or { rows: [row numbers from 0], or a function of the values that returns them } (the readout rows that are results)');
    if (def.sweep !== false && hasPanel(def) && typeof def.readout === 'function' && typeof def.reset === 'function') {
      var sp = defaults(def), sc = sweepSliders(def, sp, 3)[0], srow = -1, got = [], st0 = clockNow();
      if (sc) {
        // The two counts are taken after the same reset with the same random draws: an island that scatters its
        // objects by chance then shows the same scene both times.
        var realRandom = Math.random, keepState = rng.state;
        var sameReset = function () { rng.state = 20261206; Math.random = seededRandom; try { def.reset(sp); } finally { Math.random = realRandom; rng.state = keepState; } };
        try {
          sameReset();
          var before = capture(n);
          for (var si = 0; si < SWEEP_N; si++) {
            var sq = defaults(def);
            sq[sc.key] = sweepValue(sc, si);
            def.reset(sq);
            if (typeof def.update === 'function') for (var sk = 1; sk <= 60; sk++) def.update(1 / 60, sq, sk / 60);
            var srows = list(def.readout(sq));
            var sonly = sweepOnly(def, sq);
            if (srow < 0) srows.forEach(function (r, ri) { if (srow < 0 && Array.isArray(r) && leadNum(r[1]) !== null && (!sonly || sonly.indexOf(ri) >= 0)) srow = ri; });
            got.push(srow >= 0 && Array.isArray(srows[srow]) ? leadNum(srows[srow][1]) : null);
          }
          sameReset();
          var after = capture(n);
          if (before !== after) note('[sweep of ' + sc.key + '] the island drew ' + before + ' objects before the sweep and ' + after + ' after it');
          res.sweep = { key: sc.key, row: srow, values: got, ms: Math.round(clockNow() - st0) };
        } catch (e) { note('[sweep of ' + sc.key + '] threw: ' + errText(e)); }
      }
    }
    // Leave the station as the visitor had it.
    if (typeof def.reset === 'function') {
      try { def.reset(params[n]); } catch (e) { note('[live settings | ' + describe(params[n]) + '] reset threw: ' + errText(e)); }
    }
    if (cards && capture(n) < 0) note('the postcard could not be taken');
    trimLoaded();
    res.ok = errors.length === 0;
    return res;
  }

  // Unload check for one station: draw it alone, free its GPU side, draw it again, twice over. The draw calls
  // must come back the same, WebGL must report no error, and the geometry and texture counts must not creep up.
  function testUnload(n) {
    var errors = [];
    var out = { calls: 0, freed: null, errors: errors };
    function note(msg) { if (errors.length < 10) errors.push('[unload] ' + msg); }
    var s = islands[n];
    if (!s || !built[n] || !cards) { note('the station is not built, so it could not be unloaded'); return out; }
    var gl = renderer.getContext(), mem = renderer.info.memory, guard = 0;
    while (gl.getError() !== gl.NO_ERROR && guard++ < 20) { /* drain errors left by anything earlier */ }
    try {
      renderFrame();
      var calls = capture(n);
      if (calls < 0) { note('the first draw failed'); return out; }
      out.calls = calls;
      var geos = mem.geometries, texs = mem.textures;
      for (var cycle = 1; cycle <= 2; cycle++) {
        unload(n);
        out.freed = { geometries: geos - mem.geometries, textures: texs - mem.textures };
        renderFrame();
        var again = capture(n);
        if (again < 0) note('cycle ' + cycle + ': the draw after unloading failed');
        else if (again !== calls) note('cycle ' + cycle + ': ' + again + ' draw calls after unloading, ' + calls + ' before');
        if (mem.geometries > geos) note('cycle ' + cycle + ': geometries on the GPU grew from ' + geos + ' to ' + mem.geometries);
        if (mem.textures > texs) note('cycle ' + cycle + ': textures on the GPU grew from ' + texs + ' to ' + mem.textures);
        geos = mem.geometries; texs = mem.textures;
      }
      var err = gl.getError();
      if (err !== gl.NO_ERROR) note('WebGL error 0x' + err.toString(16));
    } catch (e) {
      note('threw: ' + errText(e));
    }
    return out;
  }

  // Console check: PW.selfTest().then(r => console.table(r)).
  // opts: { only: 14 or [13, 14], steps: 240, quiet: false, unload: false }.
  // Resolves to [{ n, title, ok, errors: [string], sets }], one entry per registered station.
  // With unload: true each station is also unloaded and drawn again (see testUnload); its entry gains
  // unload: { calls, freed: { geometries, textures } } and any failure is added to errors.
  PW.selfTest = function (opts) {
    opts = opts || {};
    tiltOff(); gripEnd(false);
    if (voyage.on) setVoyage(false, true);          // the test walks the helix; the voyage resumes after it
    var steps = opts.steps > 0 ? Math.round(opts.steps) : 240;
    var todo = Object.keys(defs).map(Number).sort(function (a, b) { return a - b; });
    if (opts.only !== undefined) {
      var only = [].concat(opts.only).map(Number);
      todo = todo.filter(function (n) { return only.indexOf(n) >= 0; });
    }
    var cw = 360, ch = 200, ctx = null;
    try {
      var cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      ctx = cv.getContext('2d');
    } catch (e) { ctx = null; }
    var results = [];

    function finish() {
      // PW.files against what each file registered: an island in the wrong file, or one its file did not bring.
      if (opts.only === undefined) for (var fn = 1; fn <= N; fn++) {
        var ff = fileOf[fn], why = '';
        if (defs[fn] && regBy[fn] && (!ff || ff.src !== regBy[fn])) why = 'registered by ' + regBy[fn] + ', but PW.files ' + (ff ? 'names ' + ff.src : 'does not list this island');
        else if (!defs[fn] && ff) why = 'PW.files names ' + ff.src + ' for this island, but ' + (ff.state === 'failed' && !regBy[ff.from] && !regBy[ff.to] ? 'the file did not load' : 'the file did not register it');
        if (!why) continue;
        var fr = results.filter(function (r) { return r.n === fn; })[0];
        if (!fr) { fr = { n: fn, title: defs[fn] ? String(defs[fn].title || '') : '', ok: true, errors: [], sets: 0 }; results.push(fr); }
        fr.ok = false;
        fr.errors.push(why);
      }
      testing = false;
      tActive = 0;
      readoutClock = 1;
      graph.clock = 1;
      applyVisibility();
      if (!opts.quiet) {
        var failed = results.filter(function (r) { return !r.ok; });
        var missing = [];
        for (var n = 1; n <= N; n++) if (!defs[n]) missing.push(n);
        console.log('[Science Trail] self-test' + (opts.unload ? ' with unloading' : '') + ': ' +
          (results.length - failed.length) + ' of ' + results.length + ' stations clean' +
          (missing.length ? '; not registered: ' + missing.join(', ') : ''));
        failed.forEach(function (r) {
          console.warn('[Science Trail] station ' + r.n + ' ' + r.title + ':\n  ' + r.errors.join('\n  '));
        });
        results.forEach(function (r) { if (r.warnings) console.warn('[Science Trail] station ' + r.n + ' ' + r.title + ', to look at:\n  ' + r.warnings.join('\n  ')); });
      }
      return results;
    }

    testing = true;
    return new Promise(function (resolve) {
      var i = 0;
      var j = 0;
      // Second pass, only with opts.unload: runs after every station has been through the normal test.
      function nextUnload() {
        if (!opts.unload || !renderer || j >= results.length) { resolve(finish()); return; }
        var r = results[j++];
        var u = testUnload(r.n);
        r.unload = { calls: u.calls, freed: u.freed };
        if (u.errors.length) { r.errors = r.errors.concat(u.errors); r.ok = false; }
        trimLoaded();
        setTimeout(nextUnload, 0);
      }
      function next() {
        if (i >= todo.length) { nextUnload(); return; }
        var n = todo[i++];
        try { results.push(testStation(n, steps, ctx, cw, ch)); }
        catch (e) { results.push({ n: n, title: String(defs[n].title || ''), ok: false, errors: ['self-test broke: ' + errText(e)], sets: 0 }); }
        setTimeout(next, 0);
      }
      next();
    });
  };
  // The self-test sees every island: it waits for the station files still on their way.
  var runSelfTest = PW.selfTest;
  PW.selfTest = function (opts) {
    return new Promise(function (resolve) { PW.whenAll(function () { resolve(runSelfTest(opts)); }); });
  };
})();
