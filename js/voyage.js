// Science Trail: the voyage plan.
//
// On a voyage nobody moves: the scene on the stage is taken apart and the next one assembles in its place.
// This file says what is carried over between two islands and how the world round the stage changes.
//
// links:   [from, to, [key at `from`, key at `to`], ...]. The keys name objects the two stations expose as
//          `anchors` (an object, or a function returning one, set in build). The first object turns into the
//          second on the way: shape, size, colour and how see-through it is. A pair whose object is missing or
//          hidden just now is skipped, and at most three are carried, so a link may list spares for other modes
//          of an island. Every link also runs backwards. Two islands without a link still swap, nothing carried.
// moods:   by island number. alt: 0 (air) to 1 (space) sets the sky. ground: 0 folds the stage away, so the scene
//          hangs in space and the station's `voyageStands` (posts, plinths, legs) are hidden.
(function () {
  'use strict';
  var PW = window.PW = window.PW || {};

  var links = [
    // Part 1, Motion and energy
    [1, 2, ['cartSteady', 'block'], ['stop', 'jack']],                       // the steady cart becomes the block on the table
    [2, 3, ['block', 'shot'], ['jack', 'barrel']],                           // the block becomes the shot
    [3, 4, ['shot', 'bob'], ['peak', 'heightBar'], ['barrel', 'beam']],      // the shot becomes the pendulum bob
    [4, 5, ['bob', 'cartA'], ['heightBar', 'cartB']],                        // the bob becomes a cart
    [5, 6, ['cartA', 'star'], ['cartB', 'planet'], ['cm', 'nearest']],       // two carts become star and planet
    // Part 2, Waves, heat and light
    [6, 7, ['star', 'srcA'], ['planet', 'srcB']],                            // star and planet become two wave sources
    [7, 8, ['srcA', 'bulb'], ['srcB', 'gauge'], ['basin', 'chamber'], ['paddle', 'piston']],
    [8, 9, ['bulb', 'chargeL'], ['gauge', 'chargeR']],                       // hot and cold become plus and minus
    [9, 10, ['chargeR', 'glass'], ['chargeL', 'lamp']],
    [10, 11, ['glass', 'clockL'], ['lamp', 'clockR'], ['pulse', 'pulseL']],  // the glass block becomes a light clock
    [11, 12, ['clockL', 'slitWall'], ['clockR', 'source'], ['pulseL', 'screen']],
    // Part 3, Classical machinery
    [12, 13, ['source', 'ballReal'], ['slitWall', 'ballTrial'], ['screen', 'gauge']],
    [13, 14, ['ballTrial', 'bobA'], ['ballReal', 'bobB'], ['gauge', 'base']],
    [14, 15, ['bobA', 'massA'], ['bobB', 'massB'], ['base', 'wallL']],       // two bobs become two masses on the chain
    [15, 16, ['massA', 'top'], ['wallL', 'stand'], ['wallR', 'foot']],
    [16, 17, ['top', 'cylinder'], ['stand', 'motor']],                       // the top becomes the spinning cylinder
    [17, 18, ['cylinder', 'board'], ['stagnation', 'bulb'], ['motor', 'needle']],
    // Part 4, Fields and spacetime
    [18, 19, ['bulb', 'plus'], ['board', 'minus'], ['needle', 'rod']],
    [19, 20, ['plus', 'k0Mark'], ['minus', 'dxBar'], ['rod', 'shelf']],
    [20, 21, ['shelf', 'board'], ['k0Mark', 'eventC'], ['dxBar', 'eventA']],
    [21, 22, ['eventC', 'hole'], ['eventA', 'planet'], ['eventA', 'photon'], ['board', 'hoop']],   // an event becomes the black hole
    // Part 5, Quantum and cosmos
    [22, 23, ['hole', 'barrier'], ['hoop', 'rail'], ['planet', 'wallR'], ['photon', 'wallR']],
    [23, 24, ['barrier', 'nucleus'], ['rail', 'scaleBar'], ['wallL', 'ring']],
    [24, 25, ['nucleus', 'spinTip'], ['scaleBar', 'magnet'], ['ring', 'oven']],
    [25, 26, ['spinTip', 'source'], ['magnet', 'alice'], ['oven', 'bob']],
    [26, 27, ['alice', 'thermometer'], ['bob', 'upright'], ['source', 'muMarker']],
    [27, 28, ['thermometer', 'timeline'], ['muMarker', 'todayTick'], ['fermiLevel', 'playhead'], ['upright', 'playhead']],
    // Part 6, Chemistry
    [28, 29, ['playhead', 'pin'], ['timeline', 'board'], ['todayTick', 'dish']],
    [29, 30, ['pin', 'frame'], ['dish', 'nucleus'], ['board', 'shell']],
    [30, 31, ['nucleus', 'protonA'], ['shell', 'protonB'], ['frame', 'moPanel']],  // one atom becomes two protons
    [31, 32, ['protonA', 'atomL'], ['protonB', 'atomR'], ['moPanel', 'gauge']],
    [32, 33, ['atomL', 'bulb'], ['atomR', 'needle'], ['gauge', 'back']],
    [33, 34, ['bulb', 'bulb'], ['needle', 'platB'], ['back', 'platA']],
    [34, 35, ['bulb', 'bulb'], ['platA', 'ridge'], ['platB', 'catalyst']],
    [35, 36, ['bulb', 'liquid'], ['ridge', 'meter'], ['bulb', 'zinc']],
    [36, 37, ['liquid', 'bead'], ['acidBar', 'needle'], ['meter', 'dial'], ['zinc', 'needle'], ['copper', 'ring']],
    [37, 38, ['bead', 'endBall'], ['dial', 'clamp'], ['needle', 'block'], ['ring', 'coil']],
    // Part 7, Life
    [38, 39, ['endBall', 'headDot'], ['block', 'aggBar'], ['coil', 'water']],
    [39, 40, ['tailDot', 'hDot'], ['headDot', 'pDot'], ['water', 'board']],   // like stays like: the water-avoiding tail becomes the H bead, the head the P bead
    [40, 41, ['hDot', 'enzymeDot'], ['tempBar', 'rateBar'], ['board', 'feedPipe']],
    [41, 42, ['enzymeDot', 'thermoBulb'], ['rateBar', 'thermoColumn'], ['enzymeDot', 'polymerase'], ['enzymeDot', 'rnaPolymerase'], ['enzymeDot', 'ribosome']],
    [42, 43, ['thermoBulb', 'headLobe'], ['thermoColumn', 'pump'], ['polymerase', 'headLobe'], ['rnaPolymerase', 'headLobe'], ['ribosome', 'headLobe'], ['tRna', 'pump']],
    [43, 44, ['headLobe', 'cargo'], ['rotorFoot', 'head'], ['pump', 'ratchetBoard']],
    [44, 45, ['cargo', 'cell'], ['head', 'barU'], ['thermoColumn', 'barV']],       // the cargo bead becomes a whole cell
    [45, 46, ['cell', 'board'], ['barU', 'fastest'], ['barV', 'dial']],
    [46, 47, ['board', 'membrane'], ['dial', 'stimulator'], ['fastest', 'lamp']],
    [47, 48, ['stimulator', 'wall'], ['membrane', 'detLine']],
    [48, 49, ['detLine', 'head'], ['wall', 'balance']],
    [49, 50, ['head', 'water'], ['balance', 'member'], ['head', 'parasite']],
    // The short tour's jumps
    [3, 5, ['shot', 'cartA'], ['peak', 'barA']],                             // the cannonball becomes the amber cart
    [8, 10, ['chamber', 'glass'], ['bulb', 'pulse'], ['piston', 'lamp']],    // the gas box becomes the glass block
    [10, 12, ['lamp', 'source'], ['glass', 'slitWall'], ['pulse', 'screen']],  // the lamp becomes the particle source
    [12, 14, ['source', 'bobA'], ['screen', 'bobB'], ['slitWall', 'base']],
    [14, 22, ['bobB', 'planet'], ['bobA', 'hole'], ['bobA', 'photon'], ['base', 'hoop']],
    [22, 28, ['planet', 'playhead'], ['photon', 'playhead'], ['hole', 'horizon'], ['hoop', 'timeline']],
    [28, 30, ['playhead', 'nucleus'], ['horizon', 'shell'], ['timeline', 'frame']],
    [30, 33, ['nucleus', 'bulb'], ['frame', 'needle'], ['shell', 'back']],
    [33, 42, ['bulb', 'thermoBulb'], ['needle', 'thermoColumn'], ['bulb', 'polymerase']],
    [42, 46, ['thermoBulb', 'dial'], ['thermoColumn', 'fastest'], ['polymerase', 'dial']]
  ];

  var carries = [];
  links.forEach(function (l) {
    var pairs = l.slice(2);
    carries.push({ from: l[0], to: l[1], pairs: pairs });
    carries.push({ from: l[1], to: l[0], pairs: pairs.map(function (p) { return [p[1], p[0]]; }) });
  });

  // The world round the stage. Air and ground for what happens on a bench or under gravity; space, and no
  // ground, where the subject itself floats: orbits, charges, light clocks, black holes, atoms, stars, cells.
  var moods = {
    1: { alt: 0 }, 2: { alt: 0 }, 3: { alt: 0 }, 4: { alt: 0.05 }, 5: { alt: 0.1 }, 6: { alt: 1, ground: 0 },
    7: { alt: 0.2 }, 8: { alt: 0.3 }, 9: { alt: 0.8, ground: 0 }, 10: { alt: 0.5 }, 11: { alt: 1, ground: 0 }, 12: { alt: 0.6 },
    13: { alt: 0.3 }, 14: { alt: 0.25 }, 15: { alt: 0.3 }, 16: { alt: 0.25 }, 17: { alt: 0.15 }, 18: { alt: 0.4 },
    19: { alt: 0.95, ground: 0 }, 20: { alt: 0.55 }, 21: { alt: 0.8 }, 22: { alt: 1, ground: 0 },
    23: { alt: 0.6 }, 24: { alt: 1, ground: 0 }, 25: { alt: 0.6 }, 26: { alt: 0.9, ground: 0 }, 27: { alt: 0.6 }, 28: { alt: 1, ground: 0 },
    29: { alt: 1, ground: 0 }, 30: { alt: 0.5 }, 31: { alt: 0.85, ground: 0 }, 32: { alt: 0.4 }, 33: { alt: 0.35 }, 34: { alt: 0.35 },
    35: { alt: 0.35 }, 36: { alt: 0.3 }, 37: { alt: 0.4 }, 38: { alt: 0.35 },
    39: { alt: 0.25 }, 40: { alt: 0.25 }, 41: { alt: 0.25 }, 42: { alt: 0.65, ground: 0 }, 43: { alt: 0.3 }, 44: { alt: 0.3 },
    45: { alt: 0.5, ground: 0 }, 46: { alt: 0.2 }, 47: { alt: 0.2 }, 48: { alt: 0.05 }, 49: { alt: 0 }, 50: { alt: 0.15 }
  };

  PW.voyagePlan = { carries: carries, moods: moods };
})();
