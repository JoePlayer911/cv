/*!
 * fighters.js: characters, animation and stage for Vocab Duel Arena.
 *
 * Plain script (no modules, no libraries, no external images). Defines window.DuelFighters:
 *   ROSTER, TIMING, createArena(canvas, opts), drawPortrait(canvas, id, opts)
 * plus a few additive helpers (timingFor, get, version).
 *
 * How it works
 * ─────────────
 * Every fighter is a small 2D skeleton drawn procedurally on a <canvas>. A pose is a flat
 * Float32Array of channels (hip height, torso lean, foot targets, fist targets, ...). Arms and
 * legs are solved with two-bone IK, so feet stay planted and punches land where they are aimed.
 * Animations ("clips") are lists of keyframed poses with per-segment easing, compiled once per
 * fighter from that fighter's own stance, so the same "jab" looks different on each body.
 * Clips cross-fade into each other, procedural layers add breathing, trembling and walking, and
 * verlet chains give hair, sashes, scarves and coat tails their follow-through.
 *
 * The arena owns a director: intro(), resolve() and ko() schedule timed events (impact, hit-stop,
 * sparks, damage numbers) and return Promises that always settle, even if a newer call cancels
 * them or destroy() is called. resolve() calls onImpact exactly once.
 *
 * Side convention: side 0 stands on the left facing right, side 1 on the right facing left.
 */
(function (root) {
  'use strict';

  // ─────────────────────────────────────────────────────────────────────────────
  // Math, easing and colour helpers
  // ─────────────────────────────────────────────────────────────────────────────
  const TAU = Math.PI * 2;
  const PI = Math.PI;
  const HALF_PI = Math.PI / 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  const EASE = {
    lin: (t) => t,
    in: (t) => t * t * t,
    out: (t) => 1 - (1 - t) * (1 - t) * (1 - t),
    io: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    sine: (t) => 0.5 - Math.cos(Math.PI * t) / 2,
    snap: (t) => 1 - Math.pow(1 - t, 5), // fast whip, used for strikes
    back: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  };

  function mulberry(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexRgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbHex(r, g, b) {
    const c = (v) => clamp(Math.round(v), 0, 255);
    return '#' + ((1 << 24) | (c(r) << 16) | (c(g) << 8) | c(b)).toString(16).slice(1);
  }
  function mix(a, b, t) {
    const A = hexRgb(a), B = hexRgb(b);
    return rgbHex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
  }
  // Shade toward a warm violet dark / warm cream light instead of grey, which keeps colours rich.
  function shade(c, amt) { return amt < 0 ? mix(c, '#1a0c22', -amt) : mix(c, '#fff3df', amt); }
  function rgba(c, a) { const A = hexRgb(c); return 'rgba(' + A[0] + ',' + A[1] + ',' + A[2] + ',' + a + ')'; }

  const FONT_UI = "'Outfit', 'Segoe UI', system-ui, sans-serif";
  const FONT_CJK = "'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', 'Microsoft YaHei', serif";

  // ─────────────────────────────────────────────────────────────────────────────
  // Public roster (the engine reads this) and timing
  // ─────────────────────────────────────────────────────────────────────────────
  const ROSTER = [
    {
      id: 'lian', name: 'Lian Heyu', title: 'The Ink Crane', style: 'Crane Brush style',
      blurb: "A calligrapher's daughter who fights the way she writes: light, fast, and never the same stroke twice.",
      passive: { key: 'parry', label: 'Feather Guard', text: 'Parry window widened: 45% of the clock instead of 35%.' },
      special: { name: 'Hundred-Stroke Gale' },
      colors: { primary: '#d6404e', secondary: '#f3e9d8', accent: '#f2b84b', skin: '#f1c9a8', hair: '#1a1622' },
    },
    {
      id: 'bao', name: 'Bao Tiezhu', title: 'The Night-Market Ox', style: 'Iron Wok brawling',
      blurb: 'Runs the busiest noodle stall on the river walk and settles every argument with one honest punch.',
      passive: { key: 'heavy', label: 'Iron Wok', text: 'Heavy and Special attacks deal 20% more damage.' },
      special: { name: 'Lantern Breaker' },
      colors: { primary: '#2f8a6c', secondary: '#252b3f', accent: '#ee6a3a', skin: '#c98c63', hair: '#2a1c16' },
    },
    {
      id: 'mira', name: 'Mira Quill', title: 'The Wandering Scholar', style: 'Margin Palm',
      blurb: 'A travelling translator who reads opponents like open books, then corrects them in the margins.',
      passive: { key: 'focus', label: 'Deep Study', text: 'Focus meter fills 30% faster.' },
      special: { name: 'Final Draft' },
      colors: { primary: '#3c4fb4', secondary: '#eef0f7', accent: '#39cfc6', skin: '#f4d4ba', hair: '#27223a' },
    },
  ];

  // Clip-level timings (ms of animation time). Hit-stop freezes animation time after an impact,
  // so real durations = clip time + hit-stop. TIMING below is the real (wall-clock) value.
  const CLIP_T = {
    jab: { impact: 140, dur: 620 },
    hook: { impact: 210, dur: 760 },
    heavy: { impact: 330, dur: 980 },
    special: { impact: 820, dur: 1600 },
  };
  const REACT = { jab: 480, hook: 560, heavy: 760, special: 900 }; // hit reaction lengths
  const HITSTOP = { jab: 55, hook: 80, heavy: 115, special: 160, block: 50, deflect: 110, counter: 90, clash: 150 };
  const BLOCK_DUR = 480, RECOIL_DUR = 520, WHIFF_DUR = 650, EVADE_LEAD = 90;
  const PARRY = { deflect: 240, clipDeflect: 120, counter: 450, dur: 1020 };
  const STAGGER_DUR = 520;
  const CLASH = { impact: 260, dur: 560 };
  const KO_DUR = 2200, VICTORY_DUR = 1100, INTRO_DUR = 1900;
  const TIERS = ['jab', 'hook', 'heavy', 'special'];

  /** Exact {impact, total} (ms, wall clock) of resolve() for a tier and outcome. */
  function timingFor(tier, outcome) {
    const c = CLIP_T[tier] || CLIP_T.jab;
    const tr = CLIP_T[tier] ? tier : 'jab';
    switch (outcome) {
      case 'block': return { impact: c.impact, total: c.impact + Math.max(BLOCK_DUR, RECOIL_DUR) + HITSTOP.block };
      case 'whiff': return { impact: c.impact, total: c.impact + WHIFF_DUR };
      case 'parry': return { impact: PARRY.counter + HITSTOP.deflect, total: PARRY.dur + HITSTOP.deflect + HITSTOP.counter };
      default: return { impact: c.impact, total: Math.max(c.dur, c.impact + REACT[tr]) + HITSTOP[tr] };
    }
  }

  const TIMING = {
    jab: timingFor('jab', 'hit'),
    hook: timingFor('hook', 'hit'),
    heavy: timingFor('heavy', 'hit'),
    special: timingFor('special', 'hit'),
    block: { total: Math.max(BLOCK_DUR, RECOIL_DUR) + HITSTOP.block }, // after the attack's impact
    parry: timingFor('jab', 'parry'), // fixed timeline for every tier
    whiff: { total: WHIFF_DUR }, // after the attack's would-be impact
    stagger: { total: STAGGER_DUR },
    clash: { impact: CLASH.impact, total: CLASH.dur + HITSTOP.clash },
    ko: { total: KO_DUR },
    victory: { total: VICTORY_DUR },
    intro: { total: INTRO_DUR },
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Pose channels
  // ─────────────────────────────────────────────────────────────────────────────
  // Units: a fighter is ~100 units tall. x is forward (toward the opponent), y is down,
  // the ground is y = 0 and local x = 0 is the fighter's root.
  const X = 0, L = 1, HOME = 2, HY = 3, HX = 4, LEAN = 5, HEAD = 6,
    FLX = 7, FLY = 8, FRX = 9, FRY = 10, FLA = 11, FRA = 12,
    HLX = 13, HLY = 14, HRX = 15, HRY = 16, GLOW = 17, ROT = 18, EX = 19, HAND = 20, NCH = 21;
  // x: offset from where the clip started, l: lunge toward the aimed target (0..1), h: 0 = stay, 1 = go home
  // hy/hx: hip height / shift, lean: torso lean (rad), head: head tilt, fl*/fr*: lead/rear foot (x, height, angle)
  // hl*/hr*: lead/rear fist relative to its shoulder, glow: charge glow, rot: whole-body rotation, ex: expression, hand: 0 fist / 1 open
  const KEYMAP = {
    x: X, l: L, h: HOME, hy: HY, hx: HX, lean: LEAN, head: HEAD, flx: FLX, fly: FLY, frx: FRX, fry: FRY,
    fla: FLA, fra: FRA, hlx: HLX, hly: HLY, hrx: HRX, hry: HRY, glow: GLOW, rot: ROT, ex: EX, hand: HAND,
  };
  // Expressions
  const EXN = 0, EXFIERCE = 1, EXPAIN = 2, EXDIZZY = 3, EXKO = 4, EXHAPPY = 5, EXFOCUS = 6, EXSHOCK = 7;

  // Joint indices into a fighter's J array (x at i, y at i+1), local units.
  const J_HIP = 0, J_NECK = 2, J_HEAD = 4, J_SHL = 6, J_ELL = 8, J_FIL = 10, J_SHR = 12, J_ELR = 14, J_FIR = 16,
    J_HPL = 18, J_KNL = 20, J_ANL = 22, J_HPR = 24, J_KNR = 26, J_ANR = 28, J_WF = 30, J_WB = 32,
    J_TANG = 40, J_HANG = 41, J_FAL = 42, J_FAR = 43, JN = 44;

  // ─────────────────────────────────────────────────────────────────────────────
  // Looks: rig proportions, stance, palette and drawing hooks for each fighter
  // ─────────────────────────────────────────────────────────────────────────────
  const OUTLINE = 0.85; // outline width in fighter units

  const LOOKS = {
    // Lian: slim, long-legged, light on her toes, open "beak" hands, crimson and ivory.
    lian: {
      scale: 0.99, breath: 1.2, bob: 0.8, hop: 1.5, phase: 0,
      rig: {
        torso: 26.5, neck: 4.8, headR: 8.2, ua: 15.2, fa: 14.4, fist: 3.5, th: 24.6, sh: 24.4, foot: 10.4, ankle: 3,
        chestW: 13.6, waistW: 9.6, hipW: 12, so: [5.2, -4.4], ho: [2.4, -2.4], drop: 2.6,
        uaR: [3.0, 2.45], faR: [2.55, 2.0], thR: [5.6, 4.4], shR: [4.3, 2.8], neckR: 2.3,
      },
      stance: (r) => ({ hy: (r.th + r.sh) * 0.9 + r.ankle - 1, hx: -0.5, lean: 0.07, head: 0.02, flx: 11, fly: 0, frx: -13, fry: 1.6, fla: 0, fra: 0.32, hlx: 15, hly: -17, hrx: 13, hry: 1, hand: 1, ex: EXN }),
      guard: { hlx: 11, hly: -18, hrx: 15, hry: -4, lean: 0.14, head: 0.14 },
      mat: { ua: 'skin', fa: 'skin', hand: 'skin', th: 'pants', sh: 'pants', foot: 'shoe', top: 'top' },
      colors: { skin: '#f1c9a8', top: '#f3e9d8', pants: '#2b2735', shoe: '#17131c', hair: '#1a1622', trim: '#d6404e', gold: '#f2b84b', wrap: '#d6404e' },
      fx: { glow: '#ff5d6c', trail: '#e2404f', ink: '#24101a', spark: '#ffd27a', aura: '#ff4d6a', ghost: '#e2404f' },
      reach: { jab: 47, hook: 44, heavy: 56, special: 52, clash: 40 },
      chains: [
        { id: 'pony', at: 'head', ax: -0.55, ay: -0.85, n: 8, seg: 3.3, w0: 4.6, w1: 1.2, col: 'hair', grav: 1, back: 0.55, damp: 0.9, layer: 'back' },
        { id: 'rib1', at: 'head', ax: -0.6, ay: -0.8, n: 5, seg: 2.8, w0: 0.9, w1: 0.8, col: 'trim', grav: 0.8, back: 0.7, damp: 0.88, layer: 'back', flat: true },
        { id: 'sash1', at: 'torso', ax: -0.55, ay: -0.27, n: 7, seg: 3.6, w0: 2.0, w1: 1.7, col: 'trim', grav: 1, back: 0.6, damp: 0.9, layer: 'back', flat: true, notch: true },
        { id: 'sash2', at: 'torso', ax: -0.5, ay: -0.24, n: 6, seg: 3.4, w0: 1.8, w1: 1.5, col: 'trim', grav: 1.1, back: 0.45, damp: 0.9, layer: 'back', flat: true, notch: true },
      ],
    },
    // Bao: wide and heavy, hunched forward, bare arms, wrapped fists, an iron wok on his back.
    bao: {
      scale: 1.1, breath: 0.85, bob: 1.2, hop: 0, phase: 1.9,
      rig: {
        torso: 30, neck: 3.2, headR: 8.7, ua: 16, fa: 15, fist: 4.6, th: 21.5, sh: 21, foot: 11.5, ankle: 3,
        chestW: 23, waistW: 20, hipW: 18.5, so: [8.5, -7.5], ho: [4, -4], drop: 3.5,
        uaR: [6.4, 5.0], faR: [5.4, 4.5], thR: [7.6, 6.0], shR: [5.8, 4.6], neckR: 4.6,
      },
      stance: (r) => ({ hy: (r.th + r.sh) * 0.85 + r.ankle - 1, hx: 1, lean: 0.2, head: 0.12, flx: 16, fly: 0, frx: -17, fry: 0, fla: 0, fra: 0, hlx: 17, hly: -7, hrx: 17, hry: 5, hand: 0, ex: EXN }),
      guard: { hlx: 13, hly: -17, hrx: 17, hry: -2, lean: 0.26, head: 0.2 },
      mat: { ua: 'skin', fa: 'skin', hand: 'wrap', th: 'pants', sh: 'pants', foot: 'shoe', top: 'top' },
      colors: { skin: '#c98c63', top: '#2f8a6c', pants: '#252b3f', shoe: '#16141c', hair: '#2a1c16', trim: '#e0b04a', gold: '#e0b04a', wrap: '#ee6a3a', band: '#d8402f', belt: '#5a3424', iron: '#2b2c33', cloth: '#e6ddcb' },
      fx: { glow: '#ff7a2e', trail: '#ff8a3d', ink: '#2a1208', spark: '#ffc46b', aura: '#ff6a2a', ghost: '#ff7a2e' },
      reach: { jab: 49, hook: 47, heavy: 49, special: 40, clash: 42 },
      chains: [
        { id: 'band1', at: 'head', ax: -0.95, ay: -0.32, n: 6, seg: 3.0, w0: 1.5, w1: 1.1, col: 'band', grav: 0.9, back: 0.7, damp: 0.88, layer: 'back', flat: true, notch: true },
        { id: 'band2', at: 'head', ax: -0.95, ay: -0.28, n: 5, seg: 2.9, w0: 1.4, w1: 1.0, col: 'band', grav: 1, back: 0.5, damp: 0.88, layer: 'back', flat: true, notch: true },
      ],
    },
    // Mira: balanced and upright, indigo scholar's coat with flaring tails, scarf, round glasses.
    mira: {
      scale: 0.97, breath: 1.0, bob: 0.9, hop: 0, phase: 0.8,
      rig: {
        torso: 27.5, neck: 4.6, headR: 8.3, ua: 15.4, fa: 14.6, fist: 3.6, th: 24, sh: 24, foot: 10.6, ankle: 3,
        chestW: 14.5, waistW: 10.8, hipW: 12.8, so: [5.6, -4.6], ho: [2.6, -2.6], drop: 2.6,
        uaR: [3.4, 2.8], faR: [3.0, 2.4], thR: [5.0, 4.0], shR: [4.1, 3.2], neckR: 2.4,
      },
      stance: (r) => ({ hy: (r.th + r.sh) * 0.9 + r.ankle - 1, hx: 0, lean: 0.04, head: 0, flx: 12, fly: 0, frx: -12, fry: 0, fla: 0, fra: 0, hlx: 17, hly: -10, hrx: 13, hry: 7, hand: 1, ex: EXN }),
      guard: { hlx: 12, hly: -18, hrx: 15, hry: -3, lean: 0.12, head: 0.12 },
      mat: { ua: 'top', fa: 'top', hand: 'skin', th: 'pants', sh: 'pants', foot: 'boot', top: 'top' },
      colors: { skin: '#f4d4ba', top: '#3c4fb4', pants: '#2a2c44', boot: '#5b3a2c', shoe: '#5b3a2c', hair: '#27223a', trim: '#e7c35a', gold: '#e7c35a', shirt: '#eef0f7', scarf: '#39cfc6', lining: '#39cfc6', leather: '#7a4a32' },
      fx: { glow: '#5ff2e6', trail: '#46e0d6', ink: '#101a3a', spark: '#bff9f3', aura: '#39cfc6', ghost: '#46e0d6' },
      reach: { jab: 47, hook: 44, heavy: 45, special: 120, clash: 40 },
      chains: [
        { id: 'coat', at: 'torso', ax: -0.48, ay: 0.02, n: 6, seg: 4.1, w0: 4.2, w1: 5.6, col: 'top', grav: 1.4, back: 0.35, damp: 0.9, layer: 'back', flat: true, lining: 'lining' },
        { id: 'scarf', at: 'torso', ax: -0.25, ay: -0.97, n: 8, seg: 3.5, w0: 2.4, w1: 1.9, col: 'scarf', grav: 0.9, back: 0.7, damp: 0.9, layer: 'back', flat: true, notch: true },
      ],
    },
  };

  // Build a palette of {f: fill, s: shade, h: highlight} per material, plus darker "B" (far side) variants.
  function buildPalette(look) {
    const P = { ink: '#1b1024' };
    const cols = look.colors;
    for (const k in cols) {
      const c = cols[k];
      P[k] = { f: c, s: shade(c, -0.24), h: shade(c, 0.24) };
      P[k + 'B'] = { f: shade(c, -0.22), s: shade(c, -0.4), h: null };
    }
    return P;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Clip compiler and sampler
  // ─────────────────────────────────────────────────────────────────────────────
  function compileClip(name, def, st) {
    const keys = def.keys, n = keys.length;
    const times = new Float32Array(n), vals = new Float32Array(n * NCH), eases = new Array(n);
    const prev = new Float32Array(NCH);
    for (const k in KEYMAP) prev[KEYMAP[k]] = st[k] || 0;
    prev[X] = 0; prev[L] = 0; prev[HOME] = 0; prev[GLOW] = 0; prev[ROT] = 0;
    for (let i = 0; i < n; i++) {
      const k = keys[i];
      times[i] = k.t;
      eases[i] = EASE[k.e || 'io'];
      for (const f in k) { const ci = KEYMAP[f]; if (ci !== undefined) prev[ci] = k[f]; }
      vals.set(prev, i * NCH);
    }
    return {
      name, times, vals, eases, n,
      dur: def.dur != null ? def.dur : times[n - 1],
      loop: def.loop || false, // false | 'hold' | 'cycle'
      impact: def.impact, reach: def.reach || 0, strike: def.strike || null,
      glowLimb: def.glowLimb || null, trails: def.trails || null, ghost: def.ghost || null,
      events: (def.events || []).slice().sort((a, b) => a.t - b.t),
      proc: def.proc || null, blend: def.blend != null ? def.blend : 90,
      kind: def.kind || null, tier: def.tier || null,
    };
  }

  function sampleClip(c, t, out) {
    const n = c.n, T = c.times, V = c.vals;
    if (c.loop === 'cycle' && c.dur > 0) t = t % c.dur;
    if (n === 1 || t <= T[0]) { for (let k = 0; k < NCH; k++) out[k] = V[k]; return; }
    if (t >= T[n - 1]) { const o = (n - 1) * NCH; for (let k = 0; k < NCH; k++) out[k] = V[o + k]; return; }
    let i = 1;
    while (T[i] < t) i++;
    const a = (i - 1) * NCH, b = i * NCH;
    const u = (t - T[i - 1]) / (T[i] - T[i - 1] || 1);
    const e = c.eases[i](u);
    for (let k = 0; k < NCH; k++) out[k] = V[a + k] + (V[b + k] - V[a + k]) * e;
    out[EX] = V[a + EX]; out[HAND] = V[a + HAND]; // discrete channels switch on the key
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Procedural layers (applied on top of sampled clips)
  // ─────────────────────────────────────────────────────────────────────────────
  function procIdle(p, t, f) {
    const lk = f.look, ph = f.phase, w = 0.0034 * lk.breath;
    const b = Math.sin(t * w + ph);
    p[HY] += b * 0.75 * lk.bob;
    p[LEAN] += b * 0.012;
    p[HLY] += Math.sin(t * w + ph - 0.7) * 1.0;
    p[HRY] += Math.sin(t * w + ph - 1.1) * 0.9;
    p[HLX] += Math.sin(t * w * 0.5 + ph) * 0.7;
    if (lk.hop) { const hop = Math.abs(Math.sin(t * 0.0056 + ph)); p[HY] += hop * lk.hop; p[FRY] += hop * lk.hop * 0.4; }
  }
  function procGuard(p, t, f) {
    const b = Math.sin(t * 0.005 + f.phase);
    p[HY] += b * 0.5; p[HLY] += Math.sin(t * 0.005 + f.phase - 0.6) * 0.6; p[HRY] += Math.sin(t * 0.005 + f.phase - 1) * 0.5;
  }
  function procCharge(p, t, f) {
    // breathing + a tremble that grows with the tier, plus a pulsing glow
    const tierAmp = f.tier === 'special' ? 1.3 : f.tier === 'heavy' ? 1 : f.tier === 'hook' ? 0.6 : 0.35;
    const b = Math.sin(t * 0.0045 + f.phase);
    p[HY] += b * 0.6;
    p[HRX] += Math.sin(t * 0.083) * 0.35 * tierAmp;
    p[HRY] += Math.sin(t * 0.071 + 1) * 0.35 * tierAmp;
    p[HLX] += Math.sin(t * 0.067 + 2) * 0.3 * tierAmp;
    p[HY] += Math.sin(t * 0.091) * 0.25 * tierAmp;
    p[GLOW] *= 0.82 + 0.18 * Math.sin(t * 0.011);
  }
  function procStagger(p, t) {
    const k = clamp(1 - t / STAGGER_DUR, 0, 1);
    p[LEAN] += Math.sin(t * 0.022) * 0.09 * k;
    p[HEAD] += Math.sin(t * 0.03 + 1) * 0.18 * k;
    p[X] += Math.sin(t * 0.017) * 1.2 * k;
  }
  function procLock(p, t, f) {
    p[HRX] += Math.sin(t * 0.09 + f.phase) * 0.6;
    p[HRY] += Math.sin(t * 0.077) * 0.4;
    p[HY] += Math.sin(t * 0.05) * 0.4;
    p[LEAN] += Math.sin(t * 0.06 + f.phase) * 0.015;
  }
  function procVictory(p, t, f) {
    const b = Math.sin(t * 0.004 + f.phase);
    p[HY] += b * 0.6;
    if (f.look === LOOKS.bao) { const k = Math.abs(Math.sin(t * 0.017)); p[HY] += k * 1.1; p[HEAD] -= k * 0.05; }
    if (f.look === LOOKS.lian) { p[HLX] += Math.sin(t * 0.0025) * 1.2; p[HRY] += Math.sin(t * 0.0025 + 1) * 1.4; p[LEAN] += Math.sin(t * 0.002) * 0.02; }
  }
  function procIntro(p, t, f) {
    // walk cycle while travelling, fading out on arrival
    const walkEnd = 1000;
    if (t > walkEnd + 120) return;
    const amp = clamp((walkEnd + 120 - t) / 240, 0, 1);
    const ph = t * 0.0125;
    const s = Math.sin(ph), c = Math.cos(ph);
    p[FLX] += s * 9 * amp; p[FRX] -= s * 9 * amp;
    p[FLY] += Math.max(0, c) * 4.5 * amp; p[FRY] += Math.max(0, -c) * 4.5 * amp;
    p[HY] += Math.abs(c) * 1.4 * amp - 0.7 * amp;
    p[HLX] -= s * 5 * amp; p[HRX] += s * 5 * amp;
    p[LEAN] += 0.03 * amp;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Clip library. Each builder gets the fighter's stance (s), guard (g) and look.
  // ─────────────────────────────────────────────────────────────────────────────
  function guardKey(s, g, extra) {
    const k = { hlx: g.hlx, hly: g.hly, hrx: g.hrx, hry: g.hry, lean: g.lean, head: g.head, hy: s.hy - 2, hand: 0 };
    return Object.assign(k, extra || {});
  }
  function stanceKey(s, extra) {
    const k = {};
    for (const f in s) k[f] = s[f];
    return Object.assign(k, extra || {});
  }

  function buildClipDefs(lk, s, g) {
    const R = lk.reach;
    const D = {};
    const isL = lk === LOOKS.lian, isB = lk === LOOKS.bao, isM = lk === LOOKS.mira;

    // ── neutral loops
    D.idle = { loop: 'hold', proc: procIdle, keys: [{ t: 0 }, stanceKey(s, { t: 300, h: 1 })] };
    D.guard = { loop: 'hold', proc: procGuard, keys: [{ t: 0 }, guardKey(s, g, { t: 170, h: 1, ex: EXFOCUS })] };

    // ── wind-ups (enter, then hold with a charge tremble)
    D.windup_jab = { loop: 'hold', proc: procCharge, glowLimb: 'L', tier: 'jab', kind: 'windup', keys: [{ t: 0 }, {
      t: 180, h: 1, hlx: s.hlx - 7, hly: s.hly + 1, hrx: g.hrx, hry: g.hry, hx: s.hx - 2, lean: s.lean - 0.03, hy: s.hy - 1.5, glow: 0.5, ex: EXFOCUS, hand: 0,
    }] };
    D.windup_hook = { loop: 'hold', proc: procCharge, glowLimb: 'R', tier: 'hook', kind: 'windup', keys: [{ t: 0 }, {
      t: 220, h: 1, hrx: -6, hry: -3, hlx: g.hlx + 2, hly: g.hly, lean: s.lean - 0.06, head: 0.12, hx: s.hx - 3, hy: s.hy - 2.5, glow: 0.75, ex: EXFIERCE, hand: 0,
    }] };
    if (isL) {
      D.windup_heavy = { loop: 'hold', proc: procCharge, glowLimb: 'FR', tier: 'heavy', kind: 'windup', keys: [{ t: 0 }, {
        t: 300, h: 1, hy: s.hy - 4, lean: -0.08, hx: -2, hrx: -13, hry: 1, hlx: 16, hly: -19, flx: s.flx + 2, frx: s.frx - 3, fra: 0.4, fry: 2, glow: 1, ex: EXFIERCE, hand: 1,
      }] };
    } else if (isM) {
      D.windup_heavy = { loop: 'hold', proc: procCharge, glowLimb: 'both', tier: 'heavy', kind: 'windup', keys: [{ t: 0 }, {
        t: 300, h: 1, hy: s.hy - 5, lean: -0.06, hx: -3, hlx: -5, hly: 5, hrx: -9, hry: 7, flx: s.flx + 2, frx: s.frx - 2, glow: 1, ex: EXFOCUS, hand: 1,
      }] };
    } else {
      D.windup_heavy = { loop: 'hold', proc: procCharge, glowLimb: 'R', tier: 'heavy', kind: 'windup', keys: [{ t: 0 }, {
        t: 300, h: 1, hy: s.hy - 6, lean: s.lean - 0.16, hx: s.hx - 5, hrx: -15, hry: -1, hlx: 14, hly: -12, flx: s.flx + 2, frx: s.frx - 3, glow: 1, ex: EXFIERCE, hand: 0,
      }] };
    }
    if (isL) {
      D.windup_special = { loop: 'hold', proc: procCharge, glowLimb: 'body', tier: 'special', kind: 'windup', keys: [{ t: 0 }, {
        t: 380, h: 1, hy: s.hy + 3, lean: -0.02, head: -0.06, flx: 3, fly: 0, fla: 0, frx: -3, fry: 19, fra: 0.75, hlx: 19, hly: -27, hrx: -21, hry: -16, hand: 1, glow: 1, ex: EXFOCUS, e: 'back',
      }] };
    } else if (isB) {
      D.windup_special = { loop: 'hold', proc: procCharge, glowLimb: 'body', tier: 'special', kind: 'windup', keys: [{ t: 0 }, {
        t: 380, h: 1, hy: s.hy - 9, lean: 0.06, head: -0.28, flx: s.flx + 5, frx: s.frx - 5, hlx: -2, hly: 9, hrx: -2, hry: 9, glow: 1, ex: EXFIERCE, hand: 0,
      }] };
    } else {
      D.windup_special = { loop: 'hold', proc: procCharge, glowLimb: 'body', tier: 'special', kind: 'windup', keys: [{ t: 0 }, {
        t: 380, h: 1, hy: s.hy - 1, lean: -0.02, head: -0.1, hrx: 12, hry: -29, hlx: 18, hly: -4, hand: 1, glow: 1, ex: EXFOCUS,
      }] };
    }

    // ── jab: quick lead-hand straight with a dashing step
    D.jab = {
      impact: CLIP_T.jab.impact, dur: CLIP_T.jab.dur, reach: R.jab, strike: 'L', glowLimb: 'L', tier: 'jab', kind: 'attack',
      trails: [['L', 55, 230]], blend: 70,
      events: [{ t: 10, fx: 'stepDust' }],
      keys: [
        { t: 0, hlx: s.hlx - 7, hly: s.hly + 1, hrx: g.hrx, hry: g.hry, hx: s.hx - 2, lean: s.lean - 0.03, hy: s.hy - 1.5, glow: 0.5, ex: EXFOCUS, hand: 0 },
        { t: 75, l: 0.55, h: 1, flx: s.flx + 4, hx: s.hx + 2, lean: s.lean + 0.1, glow: 0.7, ex: EXFIERCE, e: 'in' },
        { t: 140, l: 1, hlx: 33, hly: -9, lean: s.lean + 0.22, head: 0.08, flx: s.flx + 9, frx: s.frx + 3, hx: s.hx + 5, glow: 0.25, e: 'snap' },
        { t: 230, hlx: 30, hly: -8, glow: 0, e: 'out' },
        { t: 380, l: 0.5, hlx: g.hlx, hly: g.hly, lean: s.lean + 0.05, flx: s.flx + 4, frx: s.frx + 1, hx: s.hx, head: s.head, ex: EXFOCUS, e: 'io' },
        stanceKey(s, { t: 620, l: 0, h: 1, e: 'io' }),
      ],
    };

    // ── hook: rear-hand arc
    D.hook = {
      impact: CLIP_T.hook.impact, dur: CLIP_T.hook.dur, reach: R.hook, strike: 'R', glowLimb: 'R', tier: 'hook', kind: 'attack',
      trails: [['R', 90, 290]], blend: 80,
      events: [{ t: 20, fx: 'stepDust' }],
      keys: [
        { t: 0, hrx: -6, hry: -3, hlx: g.hlx + 2, hly: g.hly, lean: s.lean - 0.06, head: 0.12, hx: s.hx - 3, hy: s.hy - 2.5, glow: 0.75, ex: EXFIERCE, hand: 0 },
        { t: 100, l: 0.6, h: 1, hrx: 2, hry: -24, lean: s.lean + 0.14, hx: s.hx + 2, flx: s.flx + 5, head: 0.05, e: 'in' },
        { t: 165, l: 0.92, hrx: 22, hry: -22, lean: s.lean + 0.27, e: 'lin' },
        { t: 210, l: 1, hrx: 32, hry: -12, lean: s.lean + 0.33, hx: s.hx + 6, flx: s.flx + 9, frx: s.frx + 4, fra: 0.45, fry: 1.5, head: 0.12, hlx: 6, hly: -13, glow: 0.2, e: 'out' },
        { t: 300, hrx: 28, hry: -6, lean: s.lean + 0.37, glow: 0, e: 'out' },
        { t: 470, l: 0.5, hrx: g.hrx, hry: g.hry, hlx: g.hlx, hly: g.hly, lean: s.lean + 0.1, hx: s.hx, flx: s.flx + 3, frx: s.frx, fra: s.fra, fry: s.fry, head: s.head, ex: EXFOCUS, e: 'io' },
        stanceKey(s, { t: 760, l: 0, h: 1, e: 'io' }),
      ],
    };

    // ── heavy: haymaker (Bao), roundhouse kick (Lian), double palm (Mira)
    if (isL) {
      D.heavy = {
        impact: CLIP_T.heavy.impact, dur: CLIP_T.heavy.dur, reach: R.heavy, strike: 'FR', glowLimb: 'FR', tier: 'heavy', kind: 'attack',
        trails: [['FR', 140, 420]], blend: 90,
        events: [{ t: 20, fx: 'stepDust' }, { t: 820, fx: 'landDust' }],
        keys: [
          { t: 0, hy: s.hy - 4, lean: -0.08, hx: -2, hrx: -13, hry: 1, hlx: 16, hly: -19, flx: s.flx + 2, frx: s.frx - 3, fra: 0.4, fry: 2, glow: 1, ex: EXFIERCE, hand: 1 },
          { t: 150, l: 0.6, h: 1, frx: 6, fry: 24, fra: 0.7, lean: -0.15, hx: 1, flx: s.flx + 3, hy: s.hy + 1, hlx: 10, hly: -21, hrx: -14, hry: -8, e: 'in' },
          { t: 250, l: 0.92, frx: 30, fry: 58, fra: 0.4, lean: -0.36, e: 'lin' },
          { t: 330, l: 1, frx: 52, fry: 78, fra: 0.2, lean: -0.55, hx: -3, head: -0.12, hlx: 0, hly: 2, hrx: -19, hry: -3, flx: s.flx + 2, fla: 0.1, glow: 0.3, e: 'snap' },
          { t: 450, frx: 48, fry: 74, lean: -0.52, glow: 0, e: 'out' },
          { t: 620, l: 0.6, frx: 8, fry: 24, fra: 0.7, lean: -0.12, hx: 0, hlx: 12, hly: -18, hrx: -6, hry: -6, e: 'io' },
          { t: 820, l: 0.25, frx: s.frx, fry: s.fry, fra: s.fra, lean: s.lean, hy: s.hy, hlx: s.hlx, hly: s.hly, hrx: s.hrx, hry: s.hry, fla: 0, head: s.head, hand: 1, ex: EXN, e: 'io' },
          stanceKey(s, { t: 980, l: 0, h: 1, e: 'io' }),
        ],
      };
    } else if (isM) {
      D.heavy = {
        impact: CLIP_T.heavy.impact, dur: CLIP_T.heavy.dur, reach: R.heavy, strike: 'both', glowLimb: 'both', tier: 'heavy', kind: 'attack',
        trails: [['L', 170, 400], ['R', 170, 400]], blend: 90,
        events: [{ t: 30, fx: 'stepDust' }, { t: 330, fx: 'palmWave' }],
        keys: [
          { t: 0, hy: s.hy - 5, lean: -0.06, hx: -3, hlx: -5, hly: 5, hrx: -9, hry: 7, flx: s.flx + 2, frx: s.frx - 2, glow: 1, ex: EXFOCUS, hand: 1 },
          { t: 170, l: 0.62, h: 1, flx: s.flx + 10, hx: 2, hy: s.hy - 6, lean: s.lean + 0.06, e: 'in' },
          { t: 330, l: 1, hlx: 31, hly: -7, hrx: 33, hry: -3, lean: s.lean + 0.33, hy: s.hy - 8, flx: s.flx + 15, frx: s.frx + 3, fra: 0.4, fry: 1.5, hx: s.hx + 5, ex: EXFIERCE, glow: 0.4, e: 'snap' },
          { t: 460, hlx: 29, hrx: 31, glow: 0, e: 'out' },
          { t: 720, l: 0.4, hlx: s.hlx, hly: s.hly, hrx: s.hrx, hry: s.hry, lean: s.lean + 0.05, hy: s.hy - 1, flx: s.flx + 3, frx: s.frx, fra: 0, fry: 0, hx: s.hx, ex: EXN, e: 'io' },
          stanceKey(s, { t: 980, l: 0, h: 1, e: 'io' }),
        ],
      };
    } else {
      D.heavy = {
        impact: CLIP_T.heavy.impact, dur: CLIP_T.heavy.dur, reach: R.heavy, strike: 'R', glowLimb: 'R', tier: 'heavy', kind: 'attack',
        trails: [['R', 150, 430]], blend: 90,
        events: [{ t: 30, fx: 'stepDust' }, { t: 330, fx: 'groundCrack' }],
        keys: [
          { t: 0, hy: s.hy - 6, lean: s.lean - 0.16, hx: s.hx - 5, hrx: -15, hry: -1, hlx: 14, hly: -12, flx: s.flx + 2, frx: s.frx - 3, glow: 1, ex: EXFIERCE, hand: 0 },
          { t: 180, l: 0.65, h: 1, hy: s.hy - 2, lean: s.lean - 0.06, hrx: -6, hry: -31, hlx: 16, hly: -14, flx: s.flx + 12, frx: s.frx + 4, hx: s.hx + 2, e: 'in' },
          { t: 330, l: 1, hy: s.hy - 8, lean: s.lean + 0.5, hrx: 32, hry: 3, hlx: 3, hly: -5, head: 0.26, flx: s.flx + 14, frx: s.frx + 8, fra: 0.5, fry: 2, hx: s.hx + 6, glow: 0.3, e: 'snap' },
          { t: 440, lean: s.lean + 0.55, hrx: 28, hry: 7, glow: 0, e: 'out' },
          { t: 700, l: 0.4, hy: s.hy, lean: s.lean, hrx: s.hrx, hry: s.hry, hlx: s.hlx, hly: s.hly, flx: s.flx + 4, frx: s.frx, fra: 0, fry: 0, hx: s.hx, head: s.head, ex: EXN, e: 'io' },
          stanceKey(s, { t: 980, l: 0, h: 1, e: 'io' }),
        ],
      };
    }

    // ── specials (impact at CLIP_T.special.impact for everyone)
    if (isL) {
      // Hundred-Stroke Gale: leaping kick flurry with ink-brush trails and afterimages, ending in an axe kick.
      D.special = {
        impact: 820, dur: 1500, reach: R.special, strike: 'FR', glowLimb: 'FR', tier: 'special', kind: 'attack',
        trails: [['FR', 150, 880], ['FL', 400, 570]], ghost: [130, 900], blend: 90,
        events: [{ t: 20, fx: 'stepDust' }, { t: 300, fx: 'mini', limb: 'FR' }, { t: 470, fx: 'mini', limb: 'FL' }, { t: 640, fx: 'mini', limb: 'FR' }, { t: 960, fx: 'landDust' }],
        keys: [
          { t: 0, hy: s.hy + 3, lean: -0.02, head: -0.06, flx: 3, fly: 0, fla: 0, frx: -3, fry: 19, fra: 0.75, hlx: 19, hly: -27, hrx: -21, hry: -16, hand: 1, glow: 1, ex: EXFOCUS },
          { t: 140, l: 0.7, h: 1, hy: s.hy + 16, frx: 4, fry: 30, fra: 0.5, flx: -2, fly: 14, lean: -0.1, hlx: 12, hly: -21, hrx: -16, hry: -6, ex: EXFIERCE, hand: 0, e: 'out' },
          { t: 220, l: 0.95, frx: 10, fry: 36, e: 'io' },
          { t: 300, l: 1, frx: 48, fry: 48, fra: 0.2, lean: -0.36, e: 'snap' },
          { t: 380, frx: 6, fry: 32, flx: 2, fly: 12, lean: -0.1, e: 'io' },
          { t: 470, flx: 50, fly: 62, fla: 0.2, frx: -6, fry: 20, lean: -0.42, e: 'snap' },
          { t: 550, flx: 0, fly: 14, fla: 0, frx: 8, fry: 32, lean: -0.1, e: 'io' },
          { t: 640, frx: 50, fry: 70, lean: -0.46, e: 'snap' },
          { t: 730, frx: 22, fry: 92, fra: -0.3, lean: -0.32, hy: s.hy + 22, e: 'out' },
          { t: 820, frx: 48, fry: 48, fra: 0.4, lean: 0.16, hy: s.hy + 12, e: 'snap' },
          { t: 960, l: 0.85, hy: s.hy - 6, frx: s.frx + 8, fry: 0, flx: s.flx + 2, fly: 0, lean: s.lean + 0.25, fra: 0, fla: 0, e: 'in' },
          { t: 1200, l: 0.4, hy: s.hy, lean: s.lean, frx: s.frx, fry: s.fry, fra: s.fra, flx: s.flx, hlx: s.hlx, hly: s.hly, hrx: s.hrx, hry: s.hry, hand: s.hand, ex: EXN, e: 'io' },
          stanceKey(s, { t: 1500, l: 0, h: 1, e: 'io' }),
        ],
      };
    } else if (isB) {
      // Lantern Breaker: rising uppercut, leap, both fists slammed down in a burst of fire.
      D.special = {
        impact: 820, dur: 1600, reach: R.special, strike: 'R', glowLimb: 'both', tier: 'special', kind: 'attack',
        trails: [['R', 380, 860], ['L', 640, 860]], ghost: [400, 850], blend: 90,
        events: [{ t: 20, fx: 'stepDust' }, { t: 560, fx: 'mini', limb: 'R' }, { t: 820, fx: 'groundCrack' }],
        keys: [
          { t: 0, hy: s.hy - 9, lean: 0.06, head: -0.28, flx: s.flx + 5, frx: s.frx - 5, hlx: -2, hly: 9, hrx: -2, hry: 9, glow: 1, ex: EXFIERCE, hand: 0 },
          { t: 200, l: 0.6, h: 1, hy: s.hy - 6, lean: 0.25, head: 0.1, hrx: 6, hry: 10, hlx: 9, hly: -9, flx: s.flx + 10, e: 'in' },
          { t: 420, l: 1, hy: s.hy - 10, lean: 0.36, hrx: 16, hry: 9, flx: s.flx + 14, frx: s.frx + 4, e: 'io' },
          { t: 560, hy: s.hy + 4, lean: -0.1, head: -0.2, hrx: 22, hry: -36, hlx: 6, hly: -10, fra: 0.6, fry: 3, e: 'snap' },
          { t: 690, hy: s.hy + 18, hrx: 8, hry: -42, hlx: 10, hly: -42, lean: -0.16, fly: 8, fry: 10, e: 'out' },
          { t: 820, hy: s.hy - 12, lean: 0.62, head: 0.3, hrx: 30, hry: 16, hlx: 28, hly: 14, fly: 0, fry: 0, fra: 0.3, flx: s.flx + 16, frx: s.frx + 6, e: 'in' },
          { t: 1000, hy: s.hy - 12, lean: 0.56, e: 'out' },
          { t: 1300, l: 0.4, hy: s.hy, lean: s.lean, head: s.head, hrx: s.hrx, hry: s.hry, hlx: s.hlx, hly: s.hly, flx: s.flx + 3, frx: s.frx, fra: 0, ex: EXN, e: 'io' },
          stanceKey(s, { t: 1600, l: 0, h: 1, e: 'io' }),
        ],
      };
    } else {
      // Final Draft: brushes a glowing character in the air and palms it into the opponent.
      const cx = 15, cy = -18, rr = 10;
      D.special = {
        impact: 820, dur: 1450, reach: R.special, strike: 'proj', glowLimb: 'R', tier: 'special', kind: 'attack',
        trails: [['R', 40, 520]], blend: 90,
        events: [{ t: 470, fx: 'glyphForm' }, { t: 640, fx: 'glyphLaunch' }],
        keys: [
          { t: 0, hy: s.hy - 1, lean: -0.02, head: -0.1, hrx: 12, hry: -29, hlx: 18, hly: -4, hand: 1, glow: 1, ex: EXFOCUS },
          { t: 90, h: 1, hrx: cx + rr, hry: cy - 4, e: 'sine' },
          { t: 190, hrx: cx + 4, hry: cy + rr, e: 'sine' },
          { t: 290, hrx: cx - rr, hry: cy + 2, e: 'sine' },
          { t: 380, hrx: cx - 2, hry: cy - rr, e: 'sine' },
          { t: 470, hrx: cx + 12, hry: cy + 6, lean: 0.04, e: 'snap' },
          { t: 570, hrx: -2, hry: -6, hlx: 2, hly: -6, lean: -0.06, hy: s.hy - 4, glow: 1, e: 'io' },
          { t: 640, l: 0.25, hrx: 31, hry: -10, hlx: 29, hly: -8, lean: s.lean + 0.26, hy: s.hy - 6, flx: s.flx + 9, frx: s.frx + 2, fra: 0.35, ex: EXFIERCE, e: 'snap' },
          { t: 820, hrx: 30, hry: -9, hlx: 28, hly: -7, glow: 0.3, e: 'out' },
          { t: 1100, l: 0.1, hrx: s.hrx, hry: s.hry, hlx: s.hlx, hly: s.hly, lean: s.lean, hy: s.hy, flx: s.flx, frx: s.frx, fra: 0, glow: 0, ex: EXN, e: 'io' },
          stanceKey(s, { t: 1450, l: 0, h: 1, e: 'io' }),
        ],
      };
    }

    // ── reactions
    D.hitL = { blend: 0, kind: 'react', keys: [
      { t: 0, x: -5, lean: s.lean - 0.32, head: -0.3, hy: s.hy - 2, hlx: 4, hly: -5, hrx: 2, hry: -3, ex: EXPAIN, hand: 0 },
      { t: 70, x: -8, lean: s.lean - 0.38, head: -0.34, e: 'out' },
      { t: 220, x: -10, lean: s.lean - 0.06, head: -0.05, hlx: g.hlx, hly: g.hly, hrx: g.hrx, hry: g.hry, e: 'io' },
      stanceKey(s, { t: REACT.jab, x: 0, h: 1, e: 'io' }),
    ] };
    D.hitL2 = { blend: 0, kind: 'react', keys: [
      { t: 0, x: -8, lean: s.lean - 0.42, head: -0.38, hy: s.hy - 3, hlx: 2, hly: -3, hrx: -3, hry: -5, ex: EXPAIN, hand: 0 },
      { t: 80, x: -13, lean: s.lean - 0.46, head: -0.4, e: 'out' },
      { t: 260, x: -15, lean: s.lean - 0.05, head: 0, hlx: g.hlx, hly: g.hly, hrx: g.hrx, hry: g.hry, e: 'io' },
      stanceKey(s, { t: REACT.hook, x: 0, h: 1, e: 'io' }),
    ] };
    D.hitH = { blend: 0, kind: 'react', events: [{ t: 120, fx: 'slideDust' }], keys: [
      { t: 0, x: -10, lean: -0.55, head: -0.42, hy: s.hy - 5, hlx: -6, hly: -16, hrx: -10, hry: -12, frx: s.frx - 4, fry: 6, ex: EXPAIN, hand: 1 },
      { t: 90, x: -20, lean: -0.6, e: 'out' },
      { t: 300, x: -30, lean: -0.18, hy: s.hy - 7, frx: s.frx - 2, fry: 0, hlx: g.hlx, hly: g.hly + 4, hrx: g.hrx, hry: g.hry + 4, e: 'out' },
      { t: 480, x: -30, lean: s.lean + 0.1, head: 0.1, hy: s.hy - 3, e: 'io' },
      stanceKey(s, { t: REACT.heavy, x: 0, h: 1, e: 'io' }),
    ] };
    D.hitS = { blend: 0, kind: 'react', events: [{ t: 330, fx: 'landDust' }], keys: [
      { t: 0, x: -10, hy: s.hy + 6, rot: -0.25, lean: -0.5, head: -0.6, hlx: -8, hly: -18, hrx: -12, hry: -12, frx: s.frx - 4, fry: 8, fly: 4, ex: EXPAIN, hand: 1 },
      { t: 120, x: -24, hy: s.hy + 16, rot: -0.45, e: 'out' },
      { t: 330, x: -38, hy: s.hy - 4, rot: -0.05, fly: 0, fry: 0, lean: -0.1, e: 'in' },
      { t: 520, x: -40, hy: s.hy - 9, lean: 0.25, head: 0.2, hlx: g.hlx, hly: g.hly + 6, hrx: g.hrx, hry: g.hry + 6, e: 'out' },
      stanceKey(s, { t: REACT.special, x: 0, h: 1, e: 'io' }),
    ] };
    D.flinch = { blend: 0, kind: 'react', keys: [
      { t: 0, x: -3, lean: s.lean - 0.2, head: -0.28, hlx: g.hlx - 2, hly: g.hly + 4, hrx: g.hrx, hry: g.hry + 3, ex: EXPAIN, hand: 0 },
      guardKey(s, g, { t: 200, x: -4, ex: EXFOCUS }),
    ] };
    D.block = { blend: 0, kind: 'react', keys: [
      { t: 0, x: -4, lean: s.lean + 0.22, head: 0.22, hy: s.hy - 3, hlx: 9, hly: -19, hrx: 12, hry: -16, ex: EXFOCUS, hand: 0 },
      { t: 90, x: -9, e: 'out' },
      { t: 260, x: -10, e: 'io' },
      stanceKey(s, { t: BLOCK_DUR, x: 0, h: 1, e: 'io' }),
    ] };
    D.recoil = { blend: 70, kind: 'react', keys: [
      { t: 0, x: 0 },
      { t: 80, x: -7, lean: s.lean - 0.14, head: -0.12, hlx: g.hlx, hly: g.hly, hrx: g.hrx, hry: g.hry, hy: s.hy - 2, ex: EXSHOCK, hand: 0, fly: 0, fry: 0, fla: 0, fra: 0, flx: s.flx + 2, frx: s.frx, e: 'out' },
      { t: 200, x: -8, lean: s.lean - 0.05, e: 'io' },
      stanceKey(s, { t: RECOIL_DUR, x: 0, h: 1, e: 'io' }),
    ] };
    D.whiffTail = { blend: 70, kind: 'react', keys: [
      { t: 0, x: 2, lean: s.lean + 0.42, head: 0.25, hy: s.hy - 5, hlx: 26, hly: -3, hrx: 18, hry: 2, ex: EXSHOCK, fly: 0, fry: 0, fla: 0, fra: 0, hand: 0 },
      { t: 130, x: 7, lean: s.lean + 0.55, flx: s.flx + 9, frx: s.frx + 3, e: 'out' },
      { t: 320, x: 8, lean: s.lean + 0.16, frx: s.frx + 8, hy: s.hy - 3, hlx: g.hlx, hly: g.hly, hrx: g.hrx, hry: g.hry, e: 'io' },
      stanceKey(s, { t: WHIFF_DUR, x: 0, h: 1, e: 'io' }),
    ] };
    D.evade = { blend: 60, kind: 'react', keys: [
      { t: 0 },
      { t: 110, x: -13, lean: s.lean - 0.42, head: -0.3, hy: s.hy - 3, hlx: g.hlx, hly: g.hly, hrx: g.hrx, hry: g.hry, frx: s.frx - 3, ex: EXFOCUS, hand: 0, e: 'out' },
      { t: 330, x: -14, lean: s.lean - 0.3, e: 'io' },
      stanceKey(s, { t: 600, x: 0, h: 1, e: 'io' }),
    ] };
    D.parry = {
      blend: 50, kind: 'attack', strike: 'R', reach: 47, trails: [['R', 210, 380], ['L', 40, 150]],
      keys: [
        guardKey(s, g, { t: 0, ex: EXFOCUS }),
        { t: 80, lean: s.lean + 0.04, hlx: 17, hly: -22, hand: 1, e: 'out' },
        { t: 120, hlx: 12, hly: -28, lean: s.lean - 0.03, e: 'out' },
        { t: 210, hrx: -2, hry: -8, lean: s.lean + 0.02, hy: s.hy - 3, ex: EXFIERCE, e: 'io' },
        { t: 330, l: 1, h: 1, hrx: 33, hry: -10, lean: s.lean + 0.3, hx: s.hx + 5, flx: s.flx + 8, hlx: 6, hly: -13, e: 'snap' },
        { t: 430, hrx: 30, e: 'out' },
        stanceKey(s, { t: 900, l: 0, h: 1, e: 'io' }),
      ],
    };
    D.parried = { blend: 40, loop: 'hold', kind: 'react', keys: [
      { t: 0, x: -2 },
      { t: 90, x: -9, lean: s.lean - 0.36, head: -0.35, hlx: 6, hly: -31, hrx: -4, hry: -20, hy: s.hy - 2, ex: EXSHOCK, fly: 0, fry: 0, fla: 0, fra: 0, flx: s.flx, frx: s.frx, e: 'out' },
      { t: 400, x: -10, lean: s.lean - 0.3 },
    ] };
    D.stagger = { blend: 60, proc: procStagger, kind: 'react', keys: [
      { t: 0 },
      { t: 90, x: -3, lean: s.lean - 0.16, head: 0.3, hy: s.hy - 4, hlx: 6, hly: 0, hrx: 4, hry: 3, ex: EXDIZZY, hand: 1, fly: 0, fry: 0, e: 'out' },
      { t: 400, x: -2, lean: s.lean - 0.08, e: 'io' },
      { t: STAGGER_DUR, x: -1, e: 'io' },
    ] };

    // ── clash: both throw a rear straight and the fists meet in the middle, then lock
    D.clash = {
      blend: 80, loop: 'hold', proc: null, strike: 'R', reach: R.clash, glowLimb: 'R', kind: 'clash',
      trails: [['R', 120, 300]],
      keys: [
        { t: 0 },
        { t: 120, l: 0.45, h: 1, hrx: -7, hry: -8, lean: s.lean - 0.05, glow: 0.8, ex: EXFIERCE, hand: 0, e: 'in' },
        { t: 260, l: 1, hrx: 33, hry: -12, hlx: g.hlx, hly: g.hly, lean: s.lean + 0.24, hx: s.hx + 4, flx: s.flx + 8, e: 'snap' },
        { t: 400, l: 0.86, hrx: 24, hry: -12, lean: s.lean + 0.1, e: 'out' },
        { t: 560, l: 0.9, hrx: 23, hry: -12, hlx: 14, hly: -15, lean: s.lean + 0.22, hy: s.hy - 4, flx: s.flx + 6, frx: s.frx - 4, glow: 0.6, e: 'io' },
      ],
    };
    D.lock = { blend: 0, loop: 'hold', proc: procLock, glowLimb: 'R', kind: 'clash', keys: [
      { t: 0, l: 0, h: 0, hrx: 23, hry: -12, hlx: 14, hly: -15, lean: s.lean + 0.22, hy: s.hy - 4, flx: s.flx + 6, frx: s.frx - 4, glow: 0.6, ex: EXFIERCE, hand: 0, hx: s.hx + 4 },
    ] };

    // ── victory flourishes
    if (isL) {
      D.victory = { loop: 'hold', proc: procVictory, keys: [{ t: 0 }, {
        t: 420, h: 1, hy: s.hy + 3, lean: 0, head: -0.05, ex: EXHAPPY, hand: 1, hlx: 7, hly: -33, hrx: -23, hry: -13, flx: 2, fly: 0, fla: 0, frx: 3, fry: 24, fra: 0.95, e: 'back',
      }] };
    } else if (isB) {
      D.victory = { loop: 'hold', proc: procVictory, keys: [{ t: 0 }, {
        t: 420, h: 1, hy: s.hy + 1, lean: -0.04, head: -0.28, hlx: 9, hly: -23, hrx: 12, hry: -25, ex: EXHAPPY, hand: 0, flx: 14, frx: -14, e: 'back',
      }] };
    } else {
      D.victory = { loop: 'hold', proc: procVictory, keys: [{ t: 0 }, {
        t: 420, h: 1, lean: -0.03, head: -0.06, hrx: 15, hry: -22, hlx: -2, hly: 11, hand: 1, ex: EXHAPPY, flx: 7, frx: -8, e: 'back',
      }] };
    }
    return D;
  }

  // Clips built at play time (they depend on where the fighter stands).
  function buildIntroDef(f, startX) {
    const s = f.stance, lk = f.look;
    const flourish = lk === LOOKS.lian
      ? { hlx: 18, hly: -30, hrx: -18, hry: -12, hand: 1, fry: 14, fra: 0.7, frx: -2, ex: EXFOCUS }
      : lk === LOOKS.bao
        ? { hlx: 15, hly: -12, hrx: 15, hry: -11, lean: 0.12, hand: 0, ex: EXFIERCE, head: 0.05 }
        : { hlx: 12, hly: -6, hrx: 12, hry: -7, lean: 0.32, head: 0.35, hand: 1, ex: EXN };
    return {
      blend: 0, proc: procIntro, kind: 'intro',
      events: [{ t: 1000, fx: 'landDust' }],
      keys: [
        { t: 0, x: startX, h: 0, hy: s.hy + 2, hx: 0, lean: 0.03, head: 0, flx: 4, frx: -4, fly: 0, fry: 0, fla: 0, fra: 0, hlx: 2, hly: 7, hrx: 2, hry: 7, ex: EXN, hand: 0 },
        { t: 1000, x: 0, e: 'out' },
        Object.assign({ t: 1350, x: 0, hy: s.hy - 1, e: 'back' }, flourish),
        { t: 1600, x: 0 },
        stanceKey(s, { t: INTRO_DUR, x: 0, h: 1, e: 'io' }),
      ],
    };
  }
  function buildKODef(f, dist, reduced) {
    const s = f.stance;
    const lying = { hy: 7.5, rot: -1.5, lean: -0.05, head: -0.2, hlx: -3, hly: -15, hrx: -5, hry: 12, flx: 12, fly: -36, frx: 3, fry: -32, fla: -1.2, fra: -1.0, ex: EXKO, hand: 1 };
    // Slow-motion fall baked into the keyframes (normal-speed variant for reduced motion).
    const t1 = reduced ? 140 : 500, t2 = reduced ? 420 : 1100, t3 = reduced ? 520 : 1260, t4 = reduced ? 640 : 1460;
    return {
      blend: 0, loop: 'hold', kind: 'ko',
      events: [{ t: t2, fx: 'koLand' }, { t: t4, fx: 'koBounce' }],
      keys: [
        { t: 0, x: -10, lean: -0.62, head: -0.6, rot: -0.2, hy: s.hy + 4, hlx: -6, hly: -18, hrx: -10, hry: -14, fry: 6, ex: EXKO, hand: 1 },
        { t: t1, x: -dist * 0.55, hy: s.hy + 20, rot: -0.85, lean: -0.4, hlx: -14, hly: -12, hrx: -16, hry: -8, frx: s.frx + 6, fry: 12, fly: 6, e: 'out' },
        Object.assign({ t: t2, x: -dist * 0.9, e: 'in' }, lying),
        { t: t3, x: -dist * 0.97, hy: 13, rot: -1.36, e: 'out' },
        Object.assign({ t: t4, x: -dist, e: 'in' }, lying),
        { t: KO_DUR, x: -dist },
      ],
    };
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Two-bone IK. sign +1 bends like an elbow (down/back), -1 like a knee (forward).
  // ─────────────────────────────────────────────────────────────────────────────
  function ik(J, ia, tx, ty, l1, l2, sign, ib, ic) {
    const ax = J[ia], ay = J[ia + 1];
    const dx = tx - ax, dy = ty - ay;
    const d = Math.sqrt(dx * dx + dy * dy) || 0.0001;
    const maxd = l1 + l2 - 0.02, mind = Math.abs(l1 - l2) + 0.02;
    const dc = d > maxd ? maxd : d < mind ? mind : d;
    const nx = dx / d, ny = dy / d;
    const ca = clamp((l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc), -1, 1);
    const a = Math.acos(ca) * sign;
    const cs = Math.cos(a), sn = Math.sin(a);
    J[ib] = ax + (nx * cs - ny * sn) * l1;
    J[ib + 1] = ay + (nx * sn + ny * cs) * l1;
    J[ic] = ax + nx * dc;
    J[ic + 1] = ay + ny * dc;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Verlet chain for hair, sashes, scarves and coat tails (simulated in world px)
  // ─────────────────────────────────────────────────────────────────────────────
  function Chain(def) {
    this.def = def;
    const n = def.n;
    this.px = new Float32Array(n); this.py = new Float32Array(n);
    this.ox = new Float32Array(n); this.oy = new Float32Array(n);
    this.lx = new Float32Array(n); this.ly = new Float32Array(n);
    this.init = false;
  }
  Chain.prototype.step = function (ax, ay, dt, U, dir, time) {
    const d = this.def, n = d.n, px = this.px, py = this.py, ox = this.ox, oy = this.oy;
    const seg = d.seg * U;
    if (!this.init) {
      for (let i = 0; i < n; i++) {
        px[i] = ox[i] = ax - dir * seg * i * 0.75;
        py[i] = oy[i] = ay + seg * i * 0.65;
      }
      this.init = true;
    }
    const k = clamp(dt / 16.67, 0, 3);
    const k2 = k * k;
    const g = d.grav * U * 0.09 * k2;
    const wind = Math.sin(time * 0.0013 + d.seg) * 0.5 + Math.sin(time * 0.0031) * 0.25;
    const bx = (-dir * d.back * 0.07 + wind * 0.03) * U * k2;
    const damp = Math.pow(d.damp, k);
    px[0] = ax; py[0] = ay; ox[0] = ax; oy[0] = ay;
    for (let i = 1; i < n; i++) {
      const vx = (px[i] - ox[i]) * damp, vy = (py[i] - oy[i]) * damp;
      ox[i] = px[i]; oy[i] = py[i];
      px[i] += vx + bx * (0.5 + i / n);
      py[i] += vy + g;
    }
    // follow-the-leader constraint (stable and cheap)
    for (let i = 1; i < n; i++) {
      const dx = px[i] - px[i - 1], dy = py[i] - py[i - 1];
      const dd = Math.sqrt(dx * dx + dy * dy) || 0.0001;
      const s = seg / dd;
      px[i] = px[i - 1] + dx * s;
      py[i] = py[i - 1] + dy * s;
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Fighter: pose state, clip playback, joints, chains, trails, ghosts
  // ─────────────────────────────────────────────────────────────────────────────
  const TRAIL_N = 9;
  const LIMB_IDX = { L: J_FIL, R: J_FIR, FL: J_ANL, FR: J_ANR };
  const TRAIL_LIMBS = ['L', 'R', 'FL', 'FR'];

  function Fighter(side) {
    this.side = side;
    this.dir = side === 0 ? 1 : -1;
    this.pose = new Float32Array(NCH);
    this.tmp = new Float32Array(NCH);
    this.from = new Float32Array(NCH);
    this.J = new Float32Array(JN);
    this.W = new Float32Array(JN); // world px copy of J
    this.U = 2; this.base = 0; this.ground = 0;
    this.offset = 0; this.rootX = 0; this.prevRoot = 0; this.vel = 0;
    this.clip = null; this.ct = 0; this.speed = 1;
    this.blendT = 0; this.blendDur = 0;
    this.S = 0; this.T = 0; this.aimed = false; this.fixedTarget = null;
    this.next = null; this.onEnd = null; this.evIdx = 0; this.dirty = false;
    this.loopName = 'idle'; this.tier = null;
    this.flash = 0; this.jitter = 0; this.shield = 0; this.parryFx = 0;
    this.aura = { secondWind: false, focusFull: false };
    this.trails = {};
    for (const k of TRAIL_LIMBS) this.trails[k] = { xs: new Float32Array(TRAIL_N), ys: new Float32Array(TRAIL_N), n: 0, head: 0, on: 0 };
    this.ghosts = [];
    for (let i = 0; i < 7; i++) this.ghosts.push({ on: false, life: 0, rootX: 0, U: 1, dir: 1, J: new Float32Array(JN) });
    this.ghostAcc = 0;
    this.spawnAcc = 0; this.auraAcc = 0;
    this.blinkT = 2000 + Math.random() * 2000; this.blink = 0;
    this.chains = [];
    this.ko = false;
    this.opp = null;
  }

  Fighter.prototype.setLook = function (id) {
    const lk = LOOKS[id] || LOOKS.lian;
    this.id = LOOKS[id] ? id : 'lian';
    this.look = lk;
    this.rig = lk.rig;
    this.stance = lk.stance(lk.rig);
    this.guardPose = lk.guard;
    this.pal = buildPalette(lk);
    this.phase = lk.phase + (this.side ? PI : 0);
    const defs = buildClipDefs(lk, this.stance, lk.guard);
    this.clips = {};
    for (const k in defs) this.clips[k] = compileClip(k, defs[k], this.stance);
    this.chains = lk.chains.map((d) => new Chain(d));
    this.ghosts.forEach((g) => { g.on = false; });
    for (const k of TRAIL_LIMBS) { this.trails[k].n = 0; this.trails[k].on = 0; }
    // start in stance at home
    sampleClip(this.clips.idle, 1000, this.pose);
    this.pose[HOME] = 1;
    this.offset = 0; this.S = 0;
    this.clip = this.clips.idle; this.ct = 1000; this.blendT = this.blendDur = 0;
    this.loopName = 'idle';
  };

  Fighter.prototype.play = function (name, o) {
    const clip = typeof name === 'string' ? this.clips[name] : name;
    if (!clip) return;
    o = o || null;
    const cb = this.onEnd; this.onEnd = null;
    // fold the current position into S so channels can restart from zero without a jump
    this.S = o && o.resetS ? 0 : this.offset;
    this.from.set(this.pose);
    this.from[X] = 0; this.from[L] = 0; this.from[HOME] = 0;
    this.clip = clip;
    this.ct = (o && o.t0) || 0;
    this.speed = (o && o.speed) || 1;
    this.blendDur = o && o.blend != null ? o.blend : clip.blend;
    this.blendT = 0;
    this.T = this.S; this.aimed = false;
    this.fixedTarget = o && o.target != null ? o.target : null;
    this.next = (o && o.next) || null;
    this.onEnd = (o && o.onEnd) || null;
    this.evIdx = 0;
    while (this.evIdx < clip.events.length && clip.events[this.evIdx].t < this.ct) this.evIdx++;
    this.dirty = true;
    if (cb) cb();
  };

  Fighter.prototype.update = function (gdt, dt, A) {
    const p = this.pose, c = this.clip;
    if (c) {
      this.ct += gdt * this.speed;
      const evs = c.events;
      while (this.evIdx < evs.length && evs[this.evIdx].t <= this.ct) { A.clipEvent(this, evs[this.evIdx]); this.evIdx++; }
      if (!c.loop && this.ct >= c.dur) {
        const cb = this.onEnd; this.onEnd = null;
        const nx = this.next || this.loopName;
        if (cb) cb();
        if (this.clip === c) this.play(nx || 'idle');
      }
    }
    const cc = this.clip;
    if (cc) {
      sampleClip(cc, this.ct, this.tmp);
      if (cc.proc) cc.proc(this.tmp, this.ct, this);
      if (this.blendT < this.blendDur) {
        const w = EASE.io(clamp(this.blendT / this.blendDur, 0, 1));
        for (let k = 0; k < NCH; k++) p[k] = this.from[k] + (this.tmp[k] - this.from[k]) * w;
        p[EX] = this.tmp[EX]; p[HAND] = this.tmp[HAND];
        this.blendT += gdt;
      } else {
        p.set(this.tmp);
      }
    }
    // aim the lunge the first time it is needed
    if (!this.aimed && p[L] > 0.001) {
      this.aimed = true;
      if (this.fixedTarget != null) this.T = this.fixedTarget;
      else if (this.opp && cc) {
        // reach is measured to a standard body; wider opponents are met a little earlier
        const extra = (this.opp.rig.chestW - 14) * 0.5 * this.opp.U;
        this.T = ((this.opp.rootX - this.dir * (cc.reach * this.U + extra)) - this.base) / (this.dir * this.U);
      }
    }
    const sh = this.S * (1 - p[HOME]);
    this.offset = sh + (this.T - sh) * p[L] + p[X];
    this.prevRoot = this.rootX;
    this.rootX = this.base + this.dir * this.offset * this.U;
    if (A.hitstop > 0 && this.jitter > 0) this.rootX += (Math.random() - 0.5) * this.jitter * this.U;
    this.vel = dt > 0 ? (this.rootX - this.prevRoot) / dt : 0;

    this.computeJoints();

    // chains (cloth) in world px; a zero-dt refresh only re-anchors them
    const sdt = dt * A.slowmo;
    for (let i = 0; i < this.chains.length; i++) {
      const ch = this.chains[i], d = ch.def;
      const a = this.anchor(d);
      const wx = this.rootX + this.dir * a[0] * this.U, wy = this.ground + a[1] * this.U;
      if (sdt > 0 || !ch.init) ch.step(wx, wy, sdt, this.U, this.dir, A.time);
      for (let j = 0; j < d.n; j++) { ch.lx[j] = (ch.px[j] - this.rootX) / (this.dir * this.U); ch.ly[j] = (ch.py[j] - this.ground) / this.U; }
    }
    if (dt <= 0) return;

    // trails
    const tr = cc && cc.trails;
    for (let i = 0; i < 4; i++) {
      const key = TRAIL_LIMBS[i], T = this.trails[key], ji = LIMB_IDX[key];
      let want = 0;
      if (tr) for (let k = 0; k < tr.length; k++) if (tr[k][0] === key && this.ct >= tr[k][1] && this.ct <= tr[k][2]) want = 1;
      T.on = want ? Math.min(1, T.on + dt * 0.02) : Math.max(0, T.on - dt * 0.006);
      if (T.on > 0) {
        T.head = (T.head + 1) % TRAIL_N;
        T.xs[T.head] = this.W[ji]; T.ys[T.head] = this.W[ji + 1];
        if (T.n < TRAIL_N) T.n++;
      } else T.n = 0;
    }

    // afterimages
    for (let i = 0; i < this.ghosts.length; i++) { const g = this.ghosts[i]; if (g.on) { g.life -= dt / 300; if (g.life <= 0) g.on = false; } }
    if (cc && cc.ghost && this.ct >= cc.ghost[0] && this.ct <= cc.ghost[1]) {
      this.ghostAcc += gdt;
      if (this.ghostAcc >= 42) {
        this.ghostAcc = 0;
        let g = null;
        for (let i = 0; i < this.ghosts.length; i++) if (!this.ghosts[i].on) { g = this.ghosts[i]; break; }
        if (!g) { g = this.ghosts[0]; for (let i = 1; i < this.ghosts.length; i++) if (this.ghosts[i].life < g.life) g = this.ghosts[i]; }
        g.on = true; g.life = 1; g.rootX = this.rootX; g.U = this.U; g.dir = this.dir; g.J.set(this.J);
      }
    }

    // timers
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt / 120);
    if (this.shield > 0) this.shield = Math.max(0, this.shield - dt / 420);
    if (this.parryFx > 0) this.parryFx = Math.max(0, this.parryFx - dt / 380);
    if (A.hitstop <= 0) this.jitter = 0;
    this.blinkT -= dt;
    if (this.blinkT < 0) { this.blink = 130; this.blinkT = 2500 + Math.random() * 3000; }
    if (this.blink > 0) this.blink -= dt;
  };

  // Anchor of a chain in local units
  const _anc = [0, 0];
  Fighter.prototype.anchor = function (d) {
    const J = this.J;
    if (d.at === 'head') {
      const R = this.rig.headR, a = J[J_HANG], c = Math.cos(a), s = Math.sin(a);
      const x = d.ax * R, y = d.ay * R;
      _anc[0] = J[J_HEAD] + x * c - y * s; _anc[1] = J[J_HEAD + 1] + x * s + y * c;
    } else {
      const r = this.rig, a = J[J_TANG], c = Math.cos(a), s = Math.sin(a);
      const x = d.ax * r.chestW, y = d.ay * r.torso;
      _anc[0] = J[J_HIP] + x * c - y * s; _anc[1] = J[J_HIP + 1] + x * s + y * c;
    }
    return _anc;
  };

  Fighter.prototype.computeJoints = function () {
    const p = this.pose, r = this.rig, J = this.J;
    const lean = p[LEAN];
    const sx = Math.sin(lean), cy = Math.cos(lean);
    const ux = sx, uy = -cy; // torso up
    const fx = cy, fy = sx; // torso forward
    const hx = p[HX], hy = -p[HY];
    J[J_HIP] = hx; J[J_HIP + 1] = hy;
    J[J_NECK] = hx + ux * r.torso; J[J_NECK + 1] = hy + uy * r.torso;
    const ha = lean + p[HEAD] * 0.5;
    const hd = r.neck + r.headR * 0.8;
    J[J_HEAD] = J[J_NECK] + Math.sin(ha) * hd; J[J_HEAD + 1] = J[J_NECK + 1] - Math.cos(ha) * hd;
    J[J_SHL] = J[J_NECK] + fx * r.so[0] - ux * r.drop; J[J_SHL + 1] = J[J_NECK + 1] + fy * r.so[0] - uy * r.drop;
    J[J_SHR] = J[J_NECK] + fx * r.so[1] - ux * r.drop; J[J_SHR + 1] = J[J_NECK + 1] + fy * r.so[1] - uy * r.drop;
    J[J_HPL] = hx + fx * r.ho[0]; J[J_HPL + 1] = hy + fy * r.ho[0];
    J[J_HPR] = hx + fx * r.ho[1]; J[J_HPR + 1] = hy + fy * r.ho[1];
    // waist front/back (for hems)
    J[J_WF] = hx + fx * r.waistW * 0.52 + ux * r.torso * 0.26; J[J_WF + 1] = hy + fy * r.waistW * 0.52 + uy * r.torso * 0.26;
    J[J_WB] = hx - fx * r.waistW * 0.58 + ux * r.torso * 0.26; J[J_WB + 1] = hy - fy * r.waistW * 0.58 + uy * r.torso * 0.26;
    ik(J, J_SHL, J[J_SHL] + p[HLX], J[J_SHL + 1] + p[HLY], r.ua, r.fa, 1, J_ELL, J_FIL);
    ik(J, J_SHR, J[J_SHR] + p[HRX], J[J_SHR + 1] + p[HRY], r.ua, r.fa, 1, J_ELR, J_FIR);
    ik(J, J_HPL, p[FLX], -(p[FLY] + r.ankle), r.th, r.sh, -1, J_KNL, J_ANL);
    ik(J, J_HPR, p[FRX], -(p[FRY] + r.ankle), r.th, r.sh, -1, J_KNR, J_ANR);
    J[J_TANG] = lean; J[J_HANG] = lean + p[HEAD]; J[J_FAL] = p[FLA]; J[J_FAR] = p[FRA];
    const rot = p[ROT];
    if (rot !== 0) {
      const c = Math.cos(rot), s = Math.sin(rot);
      for (let i = 2; i < 34; i += 2) {
        const dx = J[i] - hx, dy = J[i + 1] - hy;
        J[i] = hx + dx * c - dy * s; J[i + 1] = hy + dx * s + dy * c;
      }
      J[J_TANG] += rot; J[J_HANG] += rot; J[J_FAL] += rot; J[J_FAR] += rot;
    }
    const W = this.W, U = this.U, d = this.dir;
    for (let i = 0; i < 34; i += 2) { W[i] = this.rootX + d * J[i] * U; W[i + 1] = this.ground + J[i + 1] * U; }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Fighter drawing (local units; the caller sets the transform)
  // ─────────────────────────────────────────────────────────────────────────────
  function capsule(ctx, ax, ay, ra, bx, by, rb) {
    const a = Math.atan2(by - ay, bx - ax);
    ctx.beginPath();
    ctx.arc(ax, ay, ra, a + HALF_PI, a + HALF_PI + PI);
    ctx.arc(bx, by, rb, a - HALF_PI, a + HALF_PI);
    ctx.closePath();
  }

  // Filled limb with a soft shade band and a highlight, then an ink outline.
  function limb(ctx, ax, ay, bx, by, ra, rb, m, det) {
    capsule(ctx, ax, ay, ra, bx, by, rb);
    ctx.fillStyle = m.f; ctx.fill();
    if (det) {
      const dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy) || 1;
      let nx = -dy / d, ny = dx / d;
      if (ny * 0.8 - nx * 0.6 < 0) { nx = -nx; ny = -ny; }
      capsule(ctx, ax + nx * ra * 0.42, ay + ny * ra * 0.42, ra * 0.58, bx + nx * rb * 0.42, by + ny * rb * 0.42, rb * 0.58);
      ctx.fillStyle = m.s; ctx.fill();
      if (m.h) {
        capsule(ctx, ax - nx * ra * 0.45, ay - ny * ra * 0.45, ra * 0.26, bx - nx * rb * 0.45, by - ny * rb * 0.45, rb * 0.22);
        ctx.fillStyle = m.h; ctx.fill();
      }
      capsule(ctx, ax, ay, ra, bx, by, rb);
    }
    ctx.stroke();
  }

  function mat(f, key, far) { const P = f.pal; return far ? (P[key + 'B'] || P[key]) : P[key]; }

  function drawArm(ctx, f, which, det) {
    const J = f.J, r = f.rig, lk = f.look, far = which === 0;
    const s = far ? J_SHL : J_SHR, e = s + 2, h = s + 4;
    const sx = J[s], sy = J[s + 1], ex = J[e], ey = J[e + 1], hx = J[h], hy = J[h + 1];
    const m = lk.mat;
    limb(ctx, sx, sy, ex, ey, r.uaR[0], r.uaR[1], mat(f, m.ua, far), det);
    limb(ctx, ex, ey, hx, hy, r.faR[0], r.faR[1], mat(f, m.fa, far), det);
    if (lk.armDetail) lk.armDetail(ctx, f, ex, ey, hx, hy, far, det);
    drawHand(ctx, f, ex, ey, hx, hy, far);
  }

  function drawHand(ctx, f, ex, ey, hx, hy, far) {
    const r = f.rig, m = mat(f, f.look.mat.hand, far);
    const a = Math.atan2(hy - ey, hx - ex);
    const ca = Math.cos(a), sa = Math.sin(a);
    const R = r.fist;
    if (f.pose[HAND] < 0.5) {
      const cx = hx + ca * R * 0.45, cy = hy + sa * R * 0.45;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 1.05, R * 0.92, a, 0, TAU);
      ctx.fillStyle = m.f; ctx.fill(); ctx.stroke();
      // knuckle line
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.62, a - 0.9, a + 0.9);
      ctx.strokeStyle = m.s; ctx.stroke(); ctx.strokeStyle = f.pal.ink;
    } else {
      // open blade hand, fingers tilted up
      const b = a - 0.35;
      const cb = Math.cos(b), sb = Math.sin(b);
      const cx = hx + cb * R * 0.9, cy = hy + sb * R * 0.9;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 1.25, R * 0.62, b, 0, TAU);
      ctx.fillStyle = m.f; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(hx + Math.cos(b - 1.2) * R * 0.6, hy + Math.sin(b - 1.2) * R * 0.6, R * 0.55, R * 0.32, b - 0.9, 0, TAU);
      ctx.fill(); ctx.stroke();
    }
  }

  function drawFoot(ctx, f, ax, ay, ang, far) {
    const r = f.rig, m = mat(f, f.look.mat.foot, far);
    const L = r.foot * (far ? 0.9 : 1);
    ctx.save();
    ctx.translate(ax, ay); ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(-2.6, 3.1);
    ctx.lineTo(-2.9, -0.8);
    ctx.quadraticCurveTo(-1.5, -2.6, 1.6, -2.2);
    ctx.quadraticCurveTo(L * 0.55, 0.2, L - 1.4, 1.2);
    ctx.quadraticCurveTo(L + 0.6, 1.8, L, 2.9);
    ctx.lineTo(-2.6, 3.1);
    ctx.closePath();
    ctx.fillStyle = m.f; ctx.fill(); ctx.stroke();
    if (f.look.soleColor) {
      ctx.beginPath(); ctx.moveTo(-2.5, 2.6); ctx.lineTo(L - 0.2, 2.5);
      ctx.strokeStyle = f.look.soleColor; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.strokeStyle = f.pal.ink; ctx.lineWidth = OUTLINE;
    }
    ctx.restore();
  }

  function drawLeg(ctx, f, which, det) {
    const J = f.J, r = f.rig, lk = f.look, far = which === 0;
    const hp = far ? J_HPL : J_HPR, kn = hp + 2, an = hp + 4;
    const m = lk.mat;
    drawFoot(ctx, f, J[an], J[an + 1], far ? J[J_FAL] : J[J_FAR], far);
    limb(ctx, J[kn], J[kn + 1], J[an], J[an + 1], r.shR[0], r.shR[1], mat(f, m.sh, far), det);
    limb(ctx, J[hp], J[hp + 1], J[kn], J[kn + 1], r.thR[0], r.thR[1], mat(f, m.th, far), det);
    if (lk.legDetail) lk.legDetail(ctx, f, J[kn], J[kn + 1], J[an], J[an + 1], far, det);
  }

  function torsoPath(ctx, r) {
    const T = r.torso, cw = r.chestW, ww = r.waistW, hw = r.hipW;
    ctx.beginPath();
    ctx.moveTo(-hw * 0.52, 2);
    ctx.quadraticCurveTo(-ww * 0.62, -T * 0.38, -cw * 0.47, -T * 0.78);
    ctx.quadraticCurveTo(-cw * 0.44, -T * 1.03, -cw * 0.05, -T * 1.03);
    ctx.lineTo(cw * 0.33, -T * 0.99);
    ctx.quadraticCurveTo(cw * 0.66, -T * 0.94, cw * 0.62, -T * 0.68);
    ctx.quadraticCurveTo(cw * 0.56, -T * 0.46, ww * 0.52, -T * 0.32);
    ctx.quadraticCurveTo(hw * 0.5, -T * 0.1, hw * 0.54, 2);
    ctx.quadraticCurveTo(0, 4, -hw * 0.52, 2);
    ctx.closePath();
  }

  function drawTorso(ctx, f, det) {
    const J = f.J, r = f.rig, P = f.pal, lk = f.look;
    ctx.save();
    ctx.translate(J[J_HIP], J[J_HIP + 1]);
    ctx.rotate(J[J_TANG]);
    const m = P[lk.mat.top];
    torsoPath(ctx, r);
    ctx.fillStyle = m.f; ctx.fill();
    if (det) {
      // back-side shade and chest light
      const T = r.torso, cw = r.chestW, ww = r.waistW, hw = r.hipW;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.5, 1.5);
      ctx.quadraticCurveTo(-ww * 0.58, -T * 0.38, -cw * 0.44, -T * 0.78);
      ctx.quadraticCurveTo(-cw * 0.4, -T * 1.0, -cw * 0.08, -T * 1.0);
      ctx.quadraticCurveTo(-cw * 0.2, -T * 0.6, -hw * 0.12, 1.5);
      ctx.closePath();
      ctx.fillStyle = m.s; ctx.fill();
      ctx.beginPath(); ctx.ellipse(cw * 0.28, -T * 0.74, cw * 0.16, T * 0.12, -0.3, 0, TAU);
      ctx.fillStyle = rgba(m.h, 0.55); ctx.fill();
    }
    torsoPath(ctx, r); ctx.stroke();
    if (lk.torsoDetail) lk.torsoDetail(ctx, f, det);
    ctx.restore();
  }

  function drawChain(ctx, f, ch, det) {
    const d = ch.def, n = d.n, lx = ch.lx, ly = ch.ly;
    const m = f.pal[d.col] || f.pal.hair;
    // ribbon: left edge forward, right edge back
    ctx.beginPath();
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < n; k++) {
        const i = pass === 0 ? k : n - 1 - k;
        const i0 = i > 0 ? i - 1 : i, i1 = i < n - 1 ? i + 1 : i;
        let tx = lx[i1] - lx[i0], ty = ly[i1] - ly[i0];
        const tl = Math.sqrt(tx * tx + ty * ty) || 1; tx /= tl; ty /= tl;
        const w = lerp(d.w0, d.w1, i / (n - 1)) * 0.5 * (pass === 0 ? 1 : -1);
        const x = lx[i] - ty * w, y = ly[i] + tx * w;
        if (k === 0 && pass === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        if (pass === 0 && k === n - 1 && d.notch) ctx.lineTo(lx[i] + tx * 1.2 * d.w1, ly[i] + ty * 1.2 * d.w1);
        if (pass === 0 && k === n - 1 && !d.flat) ctx.lineTo(lx[i] + tx * 1.5, ly[i] + ty * 1.5);
      }
    }
    ctx.closePath();
    ctx.fillStyle = m.f; ctx.fill();
    if (det && d.lining) {
      // coat tail lining shows on the inside edge
      ctx.save(); ctx.clip();
      ctx.beginPath();
      for (let i = 0; i < n; i++) { if (i === 0) ctx.moveTo(lx[i], ly[i]); else ctx.lineTo(lx[i], ly[i]); }
      ctx.lineWidth = lerp(d.w0, d.w1, 0.5) * 0.55; ctx.strokeStyle = f.pal[d.lining].f; ctx.stroke();
      ctx.restore();
      ctx.lineWidth = OUTLINE; ctx.strokeStyle = f.pal.ink;
    } else if (det) {
      ctx.save(); ctx.clip();
      ctx.beginPath();
      for (let i = 0; i < n; i++) { if (i === 0) ctx.moveTo(lx[i], ly[i] + d.w0 * 0.25); else ctx.lineTo(lx[i], ly[i] + d.w0 * 0.25); }
      ctx.lineWidth = d.w0 * 0.45; ctx.strokeStyle = m.s; ctx.stroke();
      ctx.restore();
      ctx.lineWidth = OUTLINE; ctx.strokeStyle = f.pal.ink;
    }
    ctx.stroke();
  }

  // ── head helpers (head-local: origin at head centre, +x = facing, R = head radius)
  function faceFill(ctx, R, jaw) {
    ctx.beginPath();
    ctx.moveTo(0.4 * R, -0.82 * R);
    ctx.quadraticCurveTo(0.86 * R, -0.68 * R, 0.93 * R, -0.24 * R);
    ctx.quadraticCurveTo(0.97 * R, -0.06 * R, 1.0 * R, 0.08 * R);
    ctx.lineTo(1.1 * R, 0.27 * R);
    ctx.quadraticCurveTo(1.05 * R, 0.37 * R, 0.96 * R, 0.37 * R);
    ctx.quadraticCurveTo(0.99 * R, 0.5 * R, 0.93 * R, 0.6 * R);
    ctx.quadraticCurveTo(0.9 * R * jaw, 0.86 * R * jaw, 0.6 * R, 0.95 * R * jaw);
    ctx.quadraticCurveTo(0.1 * R, 0.93 * R * jaw, -0.34 * R * jaw, 0.5 * R);
    ctx.lineTo(-0.38 * R, -0.2 * R);
    ctx.quadraticCurveTo(-0.1 * R, -0.72 * R, 0.4 * R, -0.82 * R);
    ctx.closePath();
  }
  function faceContour(ctx, R, jaw) {
    ctx.beginPath();
    ctx.moveTo(0.86 * R, -0.62 * R);
    ctx.quadraticCurveTo(0.92 * R, -0.45 * R, 0.93 * R, -0.24 * R);
    ctx.quadraticCurveTo(0.97 * R, -0.06 * R, 1.0 * R, 0.08 * R);
    ctx.lineTo(1.1 * R, 0.27 * R);
    ctx.quadraticCurveTo(1.05 * R, 0.37 * R, 0.96 * R, 0.37 * R);
    ctx.quadraticCurveTo(0.99 * R, 0.5 * R, 0.93 * R, 0.6 * R);
    ctx.quadraticCurveTo(0.9 * R * jaw, 0.86 * R * jaw, 0.6 * R, 0.95 * R * jaw);
    ctx.quadraticCurveTo(0.1 * R, 0.93 * R * jaw, -0.34 * R * jaw, 0.5 * R);
  }
  function drawEar(ctx, R, P) {
    ctx.beginPath(); ctx.ellipse(-0.16 * R, 0.12 * R, 0.15 * R, 0.21 * R, 0.15, 0, TAU);
    ctx.fillStyle = P.skin.f; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(-0.15 * R, 0.13 * R, 0.08 * R, -1.2, 1.6);
    ctx.strokeStyle = P.skin.s; ctx.stroke(); ctx.strokeStyle = P.ink;
  }

  // Eyes, brows and mouth for every expression.
  function drawFace(ctx, f, R, o) {
    const P = f.pal, ex = f.pose[EX] | 0, ink = P.ink;
    const nx = 0.34 * R, ny = 0.04 * R, fx = 0.8 * R, fy = 0.02 * R;
    const lw = ctx.lineWidth;
    ctx.fillStyle = ink; ctx.strokeStyle = ink;
    const eyeW = (o && o.eyeW) || 1, browW = (o && o.brow) || 0.6;
    const blink = f.blink > 0 && (ex === EXN || ex === EXFOCUS || ex === EXFIERCE);
    ctx.lineWidth = 0.55;
    if (ex === EXPAIN) {
      ctx.beginPath();
      ctx.moveTo(nx - 0.13 * R, ny - 0.13 * R); ctx.lineTo(nx + 0.06 * R, ny); ctx.lineTo(nx - 0.13 * R, ny + 0.1 * R);
      ctx.moveTo(fx + 0.08 * R, fy - 0.12 * R); ctx.lineTo(fx - 0.04 * R, fy); ctx.lineTo(fx + 0.08 * R, fy + 0.1 * R);
      ctx.stroke();
    } else if (ex === EXDIZZY) {
      const t = performance.now() * 0.012;
      for (let e = 0; e < 2; e++) {
        const cx = e ? fx : nx, cy = e ? fy : ny, s = e ? 0.7 : 1;
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) { const a = t + i * 0.7, rr = 0.015 * R + i * 0.009 * R * s; const px = cx + Math.cos(a) * rr * (e ? 0.6 : 1), py = cy + Math.sin(a) * rr; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
        ctx.stroke();
      }
    } else if (ex === EXKO) {
      ctx.beginPath();
      const k = 0.1 * R;
      ctx.moveTo(nx - k, ny - k); ctx.lineTo(nx + k, ny + k); ctx.moveTo(nx + k, ny - k); ctx.lineTo(nx - k, ny + k);
      ctx.moveTo(fx - k * 0.6, fy - k); ctx.lineTo(fx + k * 0.6, fy + k); ctx.moveTo(fx + k * 0.6, fy - k); ctx.lineTo(fx - k * 0.6, fy + k);
      ctx.stroke();
    } else if (ex === EXHAPPY) {
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(nx, ny + 0.06 * R, 0.11 * R, PI * 1.12, PI * 1.88); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(fx, fy + 0.06 * R, 0.07 * R, 0.1 * R, 0, PI * 1.15, PI * 1.85); ctx.stroke();
    } else if (ex === EXSHOCK) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(nx, ny, 0.13 * R * eyeW, 0.17 * R, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(fx, fy, 0.08 * R * eyeW, 0.15 * R, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.arc(nx + 0.03 * R, ny, 0.045 * R, 0, TAU); ctx.arc(fx + 0.02 * R, fy, 0.035 * R, 0, TAU); ctx.fill();
    } else if (blink) {
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(nx - 0.11 * R, ny + 0.03 * R); ctx.lineTo(nx + 0.11 * R, ny + 0.03 * R);
      ctx.moveTo(fx - 0.07 * R, fy + 0.03 * R); ctx.lineTo(fx + 0.07 * R, fy + 0.03 * R); ctx.stroke();
    } else {
      const narrow = ex === EXFIERCE || ex === EXFOCUS ? 0.72 : 1;
      ctx.beginPath(); ctx.ellipse(nx, ny + (1 - narrow) * 0.05 * R, 0.115 * R * eyeW, 0.185 * R * narrow, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(fx, fy + (1 - narrow) * 0.05 * R, 0.078 * R * eyeW, 0.165 * R * narrow, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(nx + 0.035 * R, ny - 0.06 * R * narrow, 0.042 * R, 0, TAU); ctx.arc(fx + 0.02 * R, fy - 0.055 * R * narrow, 0.03 * R, 0, TAU); ctx.fill();
      ctx.fillStyle = ink;
    }
    // brows
    ctx.lineWidth = browW * (R / 8);
    ctx.lineCap = 'round';
    let bi = 0, bo = 0; // inner/outer brow offsets (positive = lower)
    if (ex === EXFIERCE) { bi = 0.13; bo = -0.04; } else if (ex === EXFOCUS) { bi = 0.08; bo = 0; } else if (ex === EXPAIN || ex === EXDIZZY) { bi = -0.08; bo = 0.06; } else if (ex === EXSHOCK) { bi = -0.1; bo = -0.1; } else if (ex === EXHAPPY) { bi = -0.04; bo = -0.02; }
    const by = -0.27 * R;
    ctx.beginPath();
    ctx.moveTo(nx - 0.18 * R, by + bo * R); ctx.quadraticCurveTo(nx, by - 0.06 * R + (bo + bi) * 0.5 * R, nx + 0.17 * R, by + bi * R);
    ctx.moveTo(fx - 0.09 * R, by + bi * R); ctx.quadraticCurveTo(fx + 0.02 * R, by - 0.05 * R + (bo + bi) * 0.5 * R, fx + 0.13 * R, by + bo * R + 0.02 * R);
    ctx.stroke();
    // mouth
    const mx = 0.76 * R, my = 0.6 * R;
    ctx.lineWidth = 0.55;
    if (!(o && o.noMouth)) {
      if (ex === EXFIERCE || ex === EXPAIN) {
        ctx.beginPath();
        ctx.moveTo(mx - 0.14 * R, my - 0.05 * R); ctx.lineTo(mx + 0.16 * R, my - 0.07 * R);
        ctx.lineTo(mx + 0.13 * R, my + 0.12 * R); ctx.quadraticCurveTo(mx, my + 0.16 * R, mx - 0.12 * R, my + 0.08 * R);
        ctx.closePath(); ctx.fillStyle = '#4a1420'; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(mx - 0.11 * R, my - 0.03 * R); ctx.lineTo(mx + 0.14 * R, my - 0.05 * R);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.5; ctx.stroke(); ctx.strokeStyle = ink;
      } else if (ex === EXKO || ex === EXSHOCK) {
        ctx.beginPath(); ctx.ellipse(mx, my + 0.02 * R, 0.07 * R, 0.09 * R, 0, 0, TAU); ctx.fillStyle = '#4a1420'; ctx.fill(); ctx.stroke();
      } else if (ex === EXDIZZY) {
        ctx.beginPath(); ctx.moveTo(mx - 0.14 * R, my); ctx.quadraticCurveTo(mx - 0.07 * R, my - 0.06 * R, mx, my); ctx.quadraticCurveTo(mx + 0.07 * R, my + 0.06 * R, mx + 0.14 * R, my); ctx.stroke();
      } else if (ex === EXHAPPY) {
        ctx.beginPath(); ctx.moveTo(mx - 0.15 * R, my - 0.04 * R); ctx.quadraticCurveTo(mx, my + 0.16 * R, mx + 0.16 * R, my - 0.06 * R);
        if (o && o.laugh) { ctx.closePath(); ctx.fillStyle = '#4a1420'; ctx.fill(); }
        ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(mx - 0.1 * R, my + 0.01 * R); ctx.quadraticCurveTo(mx, my + 0.03 * R, mx + 0.12 * R, my - 0.01 * R); ctx.stroke();
      }
    }
    ctx.lineWidth = lw; ctx.fillStyle = ink; ctx.strokeStyle = ink;
  }

  function drawStars(ctx, R, t) {
    // dizzy stars orbiting the head
    for (let i = 0; i < 3; i++) {
      const a = t * 0.006 + i * TAU / 3;
      const x = Math.cos(a) * R * 1.2, y = -R * 1.25 + Math.sin(a) * R * 0.3;
      const s = R * (0.22 + 0.06 * Math.sin(a));
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? s * 0.45 : s, aa = -HALF_PI + k * PI / 5;
        if (k) ctx.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr); else ctx.moveTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr);
      }
      ctx.closePath(); ctx.fillStyle = '#ffd54a'; ctx.fill(); ctx.stroke();
    }
  }

  // ── Lian: long high ponytail with a crimson ribbon, swept bangs, ivory wrap top, crimson sash
  LOOKS.lian.drawHead = function (ctx, f, R, det) {
    const P = f.pal;
    // skull / hair mass
    ctx.beginPath(); ctx.ellipse(-0.08 * R, -0.12 * R, 1.0 * R, 0.98 * R, 0, 0, TAU);
    ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    if (det) { ctx.beginPath(); ctx.ellipse(-0.25 * R, -0.55 * R, 0.5 * R, 0.18 * R, -0.35, 0, TAU); ctx.fillStyle = rgba('#7d7398', 0.45); ctx.fill(); }
    faceFill(ctx, R, 1); ctx.fillStyle = P.skin.f; ctx.fill(); faceContour(ctx, R, 1); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.ellipse(0.6 * R, 0.36 * R, 0.16 * R, 0.09 * R, 0, 0, TAU); ctx.fillStyle = rgba('#ff7a85', 0.28); ctx.fill();
      drawEar(ctx, R, P);
      drawFace(ctx, f, R, { brow: 0.55 });
    }
    // bangs
    ctx.beginPath();
    ctx.moveTo(-0.3 * R, -0.7 * R);
    ctx.quadraticCurveTo(0.35 * R, -1.12 * R, 0.98 * R, -0.5 * R);
    ctx.lineTo(0.9 * R, -0.16 * R);
    ctx.lineTo(0.74 * R, -0.42 * R);
    ctx.lineTo(0.58 * R, -0.2 * R);
    ctx.lineTo(0.46 * R, -0.5 * R);
    ctx.lineTo(0.24 * R, -0.3 * R);
    ctx.quadraticCurveTo(0.05 * R, -0.62 * R, -0.3 * R, -0.45 * R);
    ctx.closePath();
    ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    // side lock
    ctx.beginPath();
    ctx.moveTo(-0.32 * R, -0.42 * R);
    ctx.quadraticCurveTo(0.02 * R, 0.1 * R, 0.0 * R, 0.82 * R);
    ctx.quadraticCurveTo(-0.14 * R, 0.25 * R, -0.42 * R, -0.2 * R);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // ribbon knot at the ponytail root
    ctx.beginPath(); ctx.ellipse(-0.62 * R, -0.82 * R, 0.2 * R, 0.13 * R, 0.6, 0, TAU);
    ctx.fillStyle = P.trim.f; ctx.fill(); ctx.stroke();
  };
  LOOKS.lian.torsoDetail = function (ctx, f, det) {
    const r = f.rig, P = f.pal, T = r.torso, cw = r.chestW, ww = r.waistW;
    // crossed collar (wrap) with crimson trim
    ctx.beginPath();
    ctx.moveTo(-cw * 0.06, -T * 1.02);
    ctx.quadraticCurveTo(cw * 0.25, -T * 0.7, ww * 0.5, -T * 0.36);
    ctx.lineWidth = 2.1; ctx.strokeStyle = P.trim.f; ctx.stroke();
    ctx.lineWidth = 0.5; ctx.strokeStyle = P.gold.f; ctx.stroke();
    ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    // sash band
    ctx.beginPath();
    ctx.moveTo(-ww * 0.66, -T * 0.37); ctx.lineTo(ww * 0.56, -T * 0.4);
    ctx.lineTo(r.hipW * 0.54, -T * 0.17); ctx.lineTo(-r.hipW * 0.56, -T * 0.15);
    ctx.closePath(); ctx.fillStyle = P.trim.f; ctx.fill(); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.moveTo(-ww * 0.6, -T * 0.27); ctx.lineTo(ww * 0.55, -T * 0.29);
      ctx.strokeStyle = P.trim.s; ctx.stroke(); ctx.strokeStyle = P.ink;
    }
    // knot
    ctx.beginPath(); ctx.ellipse(ww * 0.42, -T * 0.28, 1.6, 2.1, 0.3, 0, TAU); ctx.fillStyle = P.trim.h; ctx.fill(); ctx.stroke();
  };
  LOOKS.lian.drawWaist = function (ctx, f, det) {
    // tunic skirt panels that follow the thighs
    const J = f.J, P = f.pal;
    const fxk = lerp(J[J_HPL], J[J_KNL], 0.5) + 2.2, fyk = lerp(J[J_HPL + 1], J[J_KNL + 1], 0.5);
    const bxk = lerp(J[J_HPR], J[J_KNR], 0.45) - 2.6, byk = lerp(J[J_HPR + 1], J[J_KNR + 1], 0.45);
    ctx.beginPath();
    ctx.moveTo(J[J_WB], J[J_WB + 1]);
    ctx.lineTo(J[J_WF], J[J_WF + 1]);
    ctx.quadraticCurveTo(fxk + 1, (J[J_WF + 1] + fyk) * 0.5, fxk, fyk);
    ctx.quadraticCurveTo((fxk + bxk) * 0.5, Math.max(fyk, byk) + 2.5, bxk, byk);
    ctx.quadraticCurveTo(bxk - 1, (J[J_WB + 1] + byk) * 0.5, J[J_WB], J[J_WB + 1]);
    ctx.closePath();
    ctx.fillStyle = P.top.f; ctx.fill();
    if (det) {
      ctx.save(); ctx.clip();
      ctx.beginPath(); ctx.moveTo(fxk, fyk); ctx.quadraticCurveTo((fxk + bxk) * 0.5, Math.max(fyk, byk) + 2.5, bxk, byk);
      ctx.lineWidth = 2.4; ctx.strokeStyle = P.trim.f; ctx.stroke();
      ctx.restore(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    }
    ctx.stroke();
  };
  LOOKS.lian.armDetail = function (ctx, f, ex, ey, hx, hy, far) {
    // crimson forearm wrap
    const P = f.pal, r = f.rig;
    const ax = lerp(ex, hx, 0.45), ay = lerp(ey, hy, 0.45);
    limb(ctx, ax, ay, hx, hy, r.faR[1] * 1.12, r.faR[1] * 1.05, far ? P.trimB : P.trim, false);
  };
  LOOKS.lian.legDetail = function (ctx, f, kx, ky, ax, ay, far) {
    // shin wraps
    const P = f.pal;
    ctx.save();
    const r = f.rig;
    const bx = lerp(kx, ax, 0.62), by = lerp(ky, ay, 0.62);
    limb(ctx, bx, by, ax, ay, r.shR[1] * 1.12, r.shR[1] * 1.05, far ? P.topB : P.top, false);
    ctx.strokeStyle = far ? P.trimB.f : P.trim.f; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(lerp(bx, ax, 0.35) - 2.4, lerp(by, ay, 0.35) + 0.6); ctx.lineTo(lerp(bx, ax, 0.35) + 2.4, lerp(by, ay, 0.35) - 0.6); ctx.stroke();
    ctx.restore();
  };
  LOOKS.lian.soleColor = '#efe3cf';

  // ── Bao: bald with a topknot, red headband, boxed beard, jade vest, iron wok on his back
  LOOKS.bao.drawHead = function (ctx, f, R, det) {
    const P = f.pal;
    // topknot
    ctx.beginPath(); ctx.arc(-0.42 * R, -0.98 * R, 0.3 * R, 0, TAU); ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-0.36 * R, -0.75 * R, 0.2 * R, 0.08 * R, -0.5, 0, TAU); ctx.fillStyle = P.band.f; ctx.fill(); ctx.stroke();
    // scalp
    ctx.beginPath(); ctx.ellipse(-0.06 * R, -0.1 * R, 1.0 * R, 0.97 * R, 0, 0, TAU);
    ctx.fillStyle = P.skin.f; ctx.fill(); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.ellipse(-0.35 * R, -0.35 * R, 0.62 * R, 0.55 * R, 0, 0, TAU); ctx.fillStyle = rgba(P.skin.s, 0.6); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0.2 * R, -0.62 * R, 0.32 * R, 0.14 * R, 0.2, 0, TAU); ctx.fillStyle = rgba(P.skin.h, 0.7); ctx.fill();
    }
    faceFill(ctx, R, 1.12); ctx.fillStyle = P.skin.f; ctx.fill(); faceContour(ctx, R, 1.12); ctx.stroke();
    if (det) drawEar(ctx, R, P);
    // beard
    ctx.beginPath();
    ctx.moveTo(-0.36 * R, -0.12 * R);
    ctx.lineTo(-0.38 * R, 0.52 * R);
    ctx.quadraticCurveTo(0.1 * R, 1.12 * R, 0.68 * R, 1.08 * R);
    ctx.quadraticCurveTo(1.0 * R, 0.95 * R, 0.98 * R, 0.62 * R);
    ctx.lineTo(0.82 * R, 0.72 * R);
    ctx.quadraticCurveTo(0.6 * R, 0.82 * R, 0.4 * R, 0.62 * R);
    ctx.quadraticCurveTo(0.05 * R, 0.42 * R, -0.18 * R, -0.1 * R);
    ctx.closePath();
    ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    if (det) drawFace(ctx, f, R, { brow: 1.25, eyeW: 0.9, laugh: true, noMouth: false });
    // mustache
    ctx.beginPath();
    ctx.moveTo(1.02 * R, 0.4 * R);
    ctx.quadraticCurveTo(0.7 * R, 0.34 * R, 0.46 * R, 0.58 * R);
    ctx.quadraticCurveTo(0.44 * R, 0.76 * R, 0.5 * R, 0.82 * R);
    ctx.quadraticCurveTo(0.62 * R, 0.52 * R, 1.0 * R, 0.5 * R);
    ctx.closePath(); ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    // headband
    ctx.beginPath();
    ctx.moveTo(-1.04 * R, -0.5 * R);
    ctx.quadraticCurveTo(-0.1 * R, -0.86 * R, 0.86 * R, -0.62 * R);
    ctx.lineTo(0.92 * R, -0.36 * R);
    ctx.quadraticCurveTo(-0.1 * R, -0.6 * R, -1.04 * R, -0.24 * R);
    ctx.closePath(); ctx.fillStyle = P.band.f; ctx.fill(); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.moveTo(-0.9 * R, -0.42 * R); ctx.quadraticCurveTo(-0.1 * R, -0.74 * R, 0.82 * R, -0.52 * R);
      ctx.strokeStyle = P.band.h; ctx.lineWidth = 0.5; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
      // small scar over the near brow
      ctx.beginPath(); ctx.moveTo(0.22 * R, -0.2 * R); ctx.lineTo(0.4 * R, 0.0); ctx.strokeStyle = P.skin.h; ctx.lineWidth = 0.6; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    }
    ctx.beginPath(); ctx.ellipse(-1.0 * R, -0.36 * R, 0.17 * R, 0.22 * R, 0, 0, TAU); ctx.fillStyle = P.band.f; ctx.fill(); ctx.stroke();
  };
  LOOKS.bao.drawBack = function (ctx, f, det) {
    // iron wok strapped to his back, seen almost edge-on
    const J = f.J, r = f.rig, P = f.pal;
    ctx.save();
    ctx.translate(J[J_HIP], J[J_HIP + 1]); ctx.rotate(J[J_TANG]);
    const cx = -r.chestW * 0.56, cy = -r.torso * 0.62;
    ctx.beginPath(); ctx.moveTo(cx - 2, cy - 12); ctx.lineTo(cx - 9, cy - 21); ctx.lineWidth = 2.2; ctx.strokeStyle = P.belt.f; ctx.stroke();
    ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy, 5.5, 14.5, 0.12, 0, TAU);
    ctx.fillStyle = P.iron.f; ctx.fill(); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.ellipse(cx - 1.2, cy, 3.2, 12.5, 0.12, 0, TAU); ctx.fillStyle = P.iron.s; ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + 2.6, cy - 2, 1, 9, 0.12, 0, TAU); ctx.fillStyle = rgba('#9aa0b5', 0.55); ctx.fill();
    }
    ctx.restore();
  };
  LOOKS.bao.torsoDetail = function (ctx, f, det) {
    const r = f.rig, P = f.pal, T = r.torso, cw = r.chestW, ww = r.waistW, hw = r.hipW;
    // vest opening and gold frog buttons
    ctx.beginPath(); ctx.moveTo(cw * 0.28, -T * 0.98); ctx.quadraticCurveTo(cw * 0.46, -T * 0.6, ww * 0.42, -T * 0.2);
    ctx.lineWidth = 1.1; ctx.strokeStyle = P.gold.f; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    if (det) {
      for (let i = 0; i < 3; i++) {
        const t = 0.3 + i * 0.2, x = lerp(cw * 0.32, ww * 0.42, t) - 0.5, y = lerp(-T * 0.92, -T * 0.22, t);
        ctx.beginPath(); ctx.ellipse(x, y, 2.4, 0.8, 0, 0, TAU); ctx.fillStyle = P.gold.f; ctx.fill(); ctx.stroke();
      }
    }
    // leather strap for the wok
    ctx.beginPath(); ctx.moveTo(-cw * 0.42, -T * 0.92); ctx.lineTo(cw * 0.5, -T * 0.42); ctx.lineTo(cw * 0.48, -T * 0.32); ctx.lineTo(-cw * 0.46, -T * 0.82); ctx.closePath();
    ctx.fillStyle = P.belt.f; ctx.fill(); ctx.stroke();
    // belt and buckle
    ctx.beginPath(); ctx.moveTo(-hw * 0.58, -T * 0.2); ctx.lineTo(hw * 0.56, -T * 0.22); ctx.lineTo(hw * 0.58, -T * 0.02); ctx.lineTo(-hw * 0.6, 0); ctx.closePath();
    ctx.fillStyle = P.belt.f; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.rect(hw * 0.2, -T * 0.2, 4, T * 0.17); ctx.fillStyle = P.gold.f; ctx.fill(); ctx.stroke();
  };
  LOOKS.bao.armDetail = function (ctx, f, ex, ey, hx, hy, far) {
    // cloth wraps from mid-forearm to the knuckles
    const P = f.pal, r = f.rig;
    const ax = lerp(ex, hx, 0.62), ay = lerp(ey, hy, 0.62);
    limb(ctx, ax, ay, hx, hy, r.faR[1] * 1.1, r.faR[1] * 1.08, far ? P.wrapB : P.wrap, false);
  };
  LOOKS.bao.legDetail = function (ctx, f, kx, ky, ax, ay, far) {
    const P = f.pal, r = f.rig;
    const bx = lerp(kx, ax, 0.78), by = lerp(ky, ay, 0.78);
    limb(ctx, bx, by, ax, ay, r.shR[1] * 0.98, r.shR[1] * 0.92, far ? P.clothB : P.cloth, false);
  };
  // ── Mira: bob with a blunt fringe, bun with a brush hairpin, round glasses, indigo coat
  LOOKS.mira.drawHead = function (ctx, f, R, det) {
    const P = f.pal;
    // brush hairpin and bun
    ctx.beginPath(); ctx.moveTo(-1.32 * R, -1.18 * R); ctx.lineTo(-0.3 * R, -0.42 * R);
    ctx.lineWidth = 0.9; ctx.strokeStyle = '#8a5a3a'; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    ctx.beginPath(); ctx.ellipse(-1.36 * R, -1.21 * R, 0.16 * R, 0.08 * R, 0.62, 0, TAU); ctx.fillStyle = P.ink; ctx.fill();
    ctx.beginPath(); ctx.arc(-0.74 * R, -0.74 * R, 0.33 * R, 0, TAU); ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    // bob mass
    ctx.beginPath();
    ctx.moveTo(0.5 * R, -0.98 * R);
    ctx.bezierCurveTo(-0.6 * R, -1.25 * R, -1.25 * R, -0.4 * R, -1.02 * R, 0.82 * R);
    ctx.lineTo(-0.18 * R, 0.86 * R);
    ctx.lineTo(-0.2 * R, 0.1 * R);
    ctx.quadraticCurveTo(0.2 * R, -0.5 * R, 0.5 * R, -0.98 * R);
    ctx.closePath();
    ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    faceFill(ctx, R, 0.98); ctx.fillStyle = P.skin.f; ctx.fill(); faceContour(ctx, R, 0.98); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.ellipse(0.6 * R, 0.38 * R, 0.15 * R, 0.08 * R, 0, 0, TAU); ctx.fillStyle = rgba('#ff8a8a', 0.25); ctx.fill();
      drawFace(ctx, f, R, { brow: 0.5 });
    }
    // side lock in front of the ear, blunt cut
    ctx.beginPath();
    ctx.moveTo(-0.42 * R, -0.5 * R);
    ctx.quadraticCurveTo(0.12 * R, -0.2 * R, 0.14 * R, 0.86 * R);
    ctx.lineTo(-0.2 * R, 0.86 * R);
    ctx.quadraticCurveTo(-0.26 * R, 0.0, -0.5 * R, -0.3 * R);
    ctx.closePath(); ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    // blunt fringe
    ctx.beginPath();
    ctx.moveTo(-0.3 * R, -0.62 * R);
    ctx.bezierCurveTo(0.0 * R, -1.18 * R, 0.85 * R, -1.0 * R, 1.0 * R, -0.32 * R);
    ctx.lineTo(0.08 * R, -0.3 * R);
    ctx.quadraticCurveTo(-0.15 * R, -0.36 * R, -0.3 * R, -0.62 * R);
    ctx.closePath(); ctx.fillStyle = P.hair.f; ctx.fill(); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.moveTo(-0.05 * R, -0.82 * R); ctx.quadraticCurveTo(0.4 * R, -0.98 * R, 0.7 * R, -0.74 * R);
      ctx.strokeStyle = rgba('#8fa2ff', 0.55); ctx.lineWidth = 0.9; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
      // glasses
      const gx = 0.34 * R, gy = 0.04 * R, fx = 0.8 * R;
      ctx.lineWidth = 0.55; ctx.strokeStyle = P.gold.s;
      ctx.beginPath(); ctx.arc(gx, gy, 0.25 * R, 0, TAU); ctx.fillStyle = 'rgba(210,235,255,0.16)'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(fx, gy, 0.13 * R, 0.23 * R, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gx + 0.25 * R, gy - 0.02 * R); ctx.lineTo(fx - 0.13 * R, gy - 0.02 * R); ctx.moveTo(gx - 0.25 * R, gy - 0.02 * R); ctx.lineTo(-0.2 * R, 0.0); ctx.stroke();
      // a glint sweeps across the lens now and then
      const gt = (performance.now() + f.side * 1700) % 3600;
      if (gt < 420) {
        const u = gt / 420;
        ctx.save(); ctx.beginPath(); ctx.arc(gx, gy, 0.24 * R, 0, TAU); ctx.clip();
        ctx.beginPath(); ctx.moveTo(gx - 0.4 * R + u * 0.8 * R, gy - 0.3 * R); ctx.lineTo(gx - 0.6 * R + u * 0.8 * R, gy + 0.3 * R);
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 0.9; ctx.stroke(); ctx.restore();
      }
      ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    }
  };
  LOOKS.mira.torsoDetail = function (ctx, f, det) {
    const r = f.rig, P = f.pal, T = r.torso, cw = r.chestW, ww = r.waistW, hw = r.hipW;
    // shirt visible at the front opening
    ctx.beginPath();
    ctx.moveTo(cw * 0.18, -T * 1.0); ctx.lineTo(cw * 0.42, -T * 0.98);
    ctx.quadraticCurveTo(cw * 0.6, -T * 0.7, ww * 0.5, -T * 0.32);
    ctx.lineTo(ww * 0.3, -T * 0.32);
    ctx.quadraticCurveTo(cw * 0.32, -T * 0.7, cw * 0.18, -T * 1.0);
    ctx.closePath(); ctx.fillStyle = P.shirt.f; ctx.fill(); ctx.stroke();
    // gold trim along the coat edge
    ctx.beginPath(); ctx.moveTo(cw * 0.18, -T * 1.0); ctx.quadraticCurveTo(cw * 0.32, -T * 0.7, ww * 0.3, -T * 0.32); ctx.lineTo(ww * 0.36, 1.5);
    ctx.lineWidth = 0.9; ctx.strokeStyle = P.gold.f; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    // satchel strap
    ctx.beginPath(); ctx.moveTo(-cw * 0.3, -T * 1.0); ctx.lineTo(hw * 0.1, -T * 0.16); ctx.lineWidth = 1.6; ctx.strokeStyle = P.leather.f; ctx.stroke();
    ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    // belt
    ctx.beginPath(); ctx.moveTo(-ww * 0.62, -T * 0.3); ctx.lineTo(ww * 0.56, -T * 0.33); ctx.lineTo(ww * 0.6, -T * 0.24); ctx.lineTo(-ww * 0.64, -T * 0.21); ctx.closePath();
    ctx.fillStyle = P.leather.s; ctx.fill(); ctx.stroke();
  };
  LOOKS.mira.drawCollar = function (ctx, f) {
    // high standing collar
    const J = f.J, P = f.pal, a = J[J_TANG];
    ctx.save(); ctx.translate(J[J_NECK], J[J_NECK + 1]); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(-3.6, 1.6); ctx.lineTo(-3.0, -2.6); ctx.lineTo(3.4, -2.2); ctx.lineTo(4.0, 1.4); ctx.closePath();
    ctx.fillStyle = P.top.f; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3.0, -2.6); ctx.lineTo(3.4, -2.2); ctx.strokeStyle = P.gold.f; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.restore(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
  };
  LOOKS.mira.drawWaist = function (ctx, f, det) {
    // front coat panel plus the satchel on the rear hip
    const J = f.J, P = f.pal;
    const kx = lerp(J[J_HPL], J[J_KNL], 0.72) + 2.5, ky = lerp(J[J_HPL + 1], J[J_KNL + 1], 0.72);
    ctx.beginPath();
    ctx.moveTo(J[J_WF] - 1, J[J_WF + 1]);
    ctx.quadraticCurveTo(kx + 2, (J[J_WF + 1] + ky) * 0.5, kx, ky);
    ctx.lineTo(kx - 6.5, ky + 1);
    ctx.quadraticCurveTo(J[J_HIP] - 1, J[J_HIP + 1] + 2, J[J_WF] - 7, J[J_WF + 1] + 0.5);
    ctx.closePath();
    ctx.fillStyle = P.top.f; ctx.fill(); ctx.stroke();
    if (det) {
      ctx.beginPath(); ctx.moveTo(J[J_WF] - 1, J[J_WF + 1]); ctx.quadraticCurveTo(kx + 2, (J[J_WF + 1] + ky) * 0.5, kx, ky);
      ctx.strokeStyle = P.gold.f; ctx.lineWidth = 0.9; ctx.stroke(); ctx.lineWidth = OUTLINE; ctx.strokeStyle = P.ink;
    }
    // satchel
    const sx = J[J_HPR] - 2, sy = J[J_HPR + 1] - 1;
    ctx.beginPath(); ctx.moveTo(sx - 4.5, sy - 3.5); ctx.lineTo(sx + 3.5, sy - 3.5); ctx.lineTo(sx + 3.2, sy + 4.5); ctx.quadraticCurveTo(sx - 0.5, sy + 5.5, sx - 4.2, sy + 4.5); ctx.closePath();
    ctx.fillStyle = P.leather.f; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx - 4.5, sy - 3.5); ctx.lineTo(sx + 3.5, sy - 3.5); ctx.lineTo(sx + 3.3, sy + 0.5); ctx.lineTo(sx - 4.4, sy + 0.5); ctx.closePath();
    ctx.fillStyle = P.leather.s; ctx.fill(); ctx.stroke();
  };
  LOOKS.mira.armDetail = function (ctx, f, ex, ey, hx, hy, far) {
    // gold cuff
    const P = f.pal, r = f.rig;
    const ax = lerp(ex, hx, 0.86), ay = lerp(ey, hy, 0.86);
    limb(ctx, ax, ay, hx, hy, r.faR[1] * 1.18, r.faR[1] * 1.12, far ? P.goldB : P.gold, false);
  };
  LOOKS.mira.legDetail = function (ctx, f, kx, ky, ax, ay, far) {
    // tall boot from just below the knee, with a folded cuff
    const P = f.pal, r = f.rig;
    const bx = lerp(kx, ax, 0.24), by = lerp(ky, ay, 0.24), cx = lerp(kx, ax, 0.34), cy = lerp(ky, ay, 0.34);
    limb(ctx, bx, by, ax, ay, r.shR[0] * 0.98, r.shR[1] * 1.02, far ? P.bootB : P.boot, !far);
    limb(ctx, bx, by, cx, cy, r.shR[0] * 1.06, r.shR[0] * 1.0, far ? P.leatherB : P.leather, false);
  };

  // Torso + head + neck order for a full fighter.
  function drawHeadAndNeck(ctx, f, det) {
    const J = f.J, r = f.rig, P = f.pal, lk = f.look;
    const a = J[J_HANG];
    const hx = J[J_HEAD] - Math.sin(a) * r.headR * 0.55, hy = J[J_HEAD + 1] + Math.cos(a) * r.headR * 0.55;
    limb(ctx, J[J_NECK], J[J_NECK + 1] + 1, hx, hy, r.neckR * 1.05, r.neckR, P.skin, det);
    if (lk.drawCollar) lk.drawCollar(ctx, f);
    ctx.save();
    ctx.translate(J[J_HEAD], J[J_HEAD + 1]);
    ctx.rotate(a);
    lk.drawHead(ctx, f, r.headR, det);
    if (det && (f.pose[EX] | 0) === EXDIZZY) drawStars(ctx, r.headR, performance.now());
    ctx.restore();
  }

  function drawFighterBody(ctx, f, det) {
    const lk = f.look;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.lineWidth = OUTLINE; ctx.strokeStyle = f.pal.ink;
    for (let i = 0; i < f.chains.length; i++) if (f.chains[i].def.layer === 'back') drawChain(ctx, f, f.chains[i], det);
    if (lk.drawBack) lk.drawBack(ctx, f, det);
    drawArm(ctx, f, 0, det);
    drawLeg(ctx, f, 0, det);
    drawTorso(ctx, f, det);
    drawLeg(ctx, f, 1, det);
    if (lk.drawWaist) lk.drawWaist(ctx, f, det);
    drawHeadAndNeck(ctx, f, det);
    drawArm(ctx, f, 1, det);
  }

  // Single-colour silhouette (afterimages, hit flash).
  function drawSilhouette(ctx, J, r) {
    ctx.beginPath();
    const cap = (a, b, ra, rb) => {
      const ax = J[a], ay = J[a + 1], bx = J[b], by = J[b + 1];
      const ang = Math.atan2(by - ay, bx - ax);
      ctx.moveTo(ax + Math.cos(ang + HALF_PI) * ra, ay + Math.sin(ang + HALF_PI) * ra);
      ctx.arc(ax, ay, ra, ang + HALF_PI, ang + HALF_PI + PI);
      ctx.arc(bx, by, rb, ang - HALF_PI, ang + HALF_PI);
      ctx.closePath();
    };
    cap(J_SHL, J_ELL, r.uaR[0], r.uaR[1]); cap(J_ELL, J_FIL, r.faR[0], r.fist);
    cap(J_SHR, J_ELR, r.uaR[0], r.uaR[1]); cap(J_ELR, J_FIR, r.faR[0], r.fist);
    cap(J_HPL, J_KNL, r.thR[0], r.thR[1]); cap(J_KNL, J_ANL, r.shR[0], r.shR[1] + 0.5);
    cap(J_HPR, J_KNR, r.thR[0], r.thR[1]); cap(J_KNR, J_ANR, r.shR[0], r.shR[1] + 0.5);
    cap(J_HIP, J_NECK, r.waistW * 0.55, r.chestW * 0.5);
    ctx.moveTo(J[J_HEAD] + r.headR, J[J_HEAD + 1]);
    ctx.arc(J[J_HEAD], J[J_HEAD + 1], r.headR, 0, TAU);
    ctx.fill('nonzero');
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Sprites (cached glow and dust textures)
  // ─────────────────────────────────────────────────────────────────────────────
  const spriteCache = {};
  function glowSprite(color) {
    let c = spriteCache[color];
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(mix(color, '#ffffff', 0.55), 1));
    gr.addColorStop(0.22, rgba(color, 0.85));
    gr.addColorStop(0.55, rgba(color, 0.25));
    gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    spriteCache[color] = c;
    return c;
  }
  function softSprite(color, key) {
    const k = 'soft' + color + (key || '');
    let c = spriteCache[k];
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(color, 0.9)); gr.addColorStop(0.5, rgba(color, 0.45)); gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    spriteCache[k] = c;
    return c;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Particles (pooled; no per-frame allocation)
  // ─────────────────────────────────────────────────────────────────────────────
  const PK_SPARK = 1, PK_EMBER = 2, PK_DUST = 3, PK_RING = 4, PK_INK = 5, PK_FEATHER = 6, PK_STAR = 7, PK_FIRE = 8, PK_GLYPH = 9;
  function Particles(n) {
    this.a = [];
    for (let i = 0; i < n; i++) this.a.push({ on: false, k: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, grow: 0, c: '#fff', rot: 0, vr: 0, g: 0, drag: 0, w: 1 });
    this.i = 0;
  }
  Particles.prototype.spawn = function (k, x, y, vx, vy, life, size, c, g, drag) {
    const a = this.a, n = a.length;
    let p = null;
    for (let j = 0; j < n; j++) { const q = a[(this.i + j) % n]; if (!q.on) { p = q; this.i = (this.i + j + 1) % n; break; } }
    if (!p) { p = a[this.i]; this.i = (this.i + 1) % n; }
    p.on = true; p.k = k; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.c = c;
    p.g = g || 0; p.drag = drag || 0; p.grow = 0; p.rot = Math.random() * TAU; p.vr = 0; p.w = 1;
    return p;
  };
  Particles.prototype.update = function (dt) {
    const a = this.a;
    for (let i = 0; i < a.length; i++) {
      const p = a[i];
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      const dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vy = p.vy * dr + p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt; p.size += p.grow * dt;
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Stage (pre-rendered layers + animated lanterns)
  // ─────────────────────────────────────────────────────────────────────────────
  function makeLayer(w, h, dpr) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, g, w, h };
  }

  function roofSilhouette(g, x, base, w, h, tiers, col) {
    // stacked curved eaves, like a small pagoda or a market rooftop
    g.fillStyle = col;
    let y = base, ww = w;
    for (let i = 0; i < tiers; i++) {
      const th = h / tiers;
      g.fillRect(x + (w - ww * 0.7) / 2, y - th * 0.75, ww * 0.7, th * 0.75);
      g.beginPath();
      const ex = x + (w - ww) / 2, ey = y - th * 0.7;
      g.moveTo(ex - ww * 0.08, ey - th * 0.12);
      g.quadraticCurveTo(ex + ww * 0.12, ey, ex + ww * 0.2, ey - th * 0.25);
      g.lineTo(ex + ww * 0.5, ey - th * 0.55);
      g.lineTo(ex + ww * 0.8, ey - th * 0.25);
      g.quadraticCurveTo(ex + ww * 0.88, ey, ex + ww * 1.08, ey - th * 0.12);
      g.lineTo(ex + ww * 0.8, ey - th * 0.12);
      g.lineTo(ex + ww * 0.2, ey - th * 0.12);
      g.closePath(); g.fill();
      y -= th * 0.7; ww *= 0.72;
    }
    g.fillRect(x + w / 2 - 0.6, y - h * 0.12, 1.2, h * 0.12);
  }

  function buildStage(A) {
    const w = A.w, h = A.h, dpr = A.dpr, gy = A.groundY;
    const yb = gy - h * 0.15; // back edge of the rooftop deck
    A.deckY = yb;
    const pad = Math.ceil(w * 0.04) + 10;
    A.bgPad = pad;
    const rnd = mulberry(7);

    // back: sky, moon, clouds, far skyline
    const back = makeLayer(w + pad * 2, h, dpr), g = back.g;
    const sky = g.createLinearGradient(0, 0, 0, yb);
    sky.addColorStop(0, '#0d0a22'); sky.addColorStop(0.36, '#2a1747'); sky.addColorStop(0.64, '#6a2c5c');
    sky.addColorStop(0.84, '#c0585a'); sky.addColorStop(1, '#f39a5a');
    g.fillStyle = sky; g.fillRect(0, 0, w + pad * 2, yb + 2);
    g.fillStyle = '#f39a5a'; g.fillRect(0, yb, w + pad * 2, h - yb);
    for (let i = 0; i < 60; i++) {
      const x = rnd() * (w + pad * 2), y = rnd() * yb * 0.5, s = rnd() * 1.1 + 0.3;
      g.fillStyle = 'rgba(255,240,220,' + (0.25 + rnd() * 0.5) * (1 - y / (yb * 0.5)) + ')';
      g.fillRect(x, y, s, s);
    }
    const mx = pad + w * 0.74, my = h * 0.25, mr = Math.max(14, h * 0.075);
    let gr = g.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 4.5);
    gr.addColorStop(0, 'rgba(255,214,170,0.42)'); gr.addColorStop(1, 'rgba(255,214,170,0)');
    g.fillStyle = gr; g.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    gr = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr);
    gr.addColorStop(0, '#fff6e2'); gr.addColorStop(1, '#ffd9a6');
    g.fillStyle = gr; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
    g.fillStyle = 'rgba(214,160,120,0.35)';
    [[0.3, -0.2, 0.18], [-0.35, 0.25, 0.12], [0.1, 0.4, 0.09]].forEach((c) => { g.beginPath(); g.arc(mx + c[0] * mr, my + c[1] * mr, c[2] * mr, 0, TAU); g.fill(); });
    g.fillStyle = 'rgba(58,26,70,0.55)';
    for (let i = 0; i < 5; i++) {
      const cx = pad + rnd() * w, cy = h * (0.12 + rnd() * 0.25), cw = w * (0.12 + rnd() * 0.18);
      g.beginPath(); g.ellipse(cx, cy, cw, h * 0.012 + rnd() * h * 0.01, 0, 0, TAU); g.fill();
    }
    // distant mountains
    g.fillStyle = '#4a2350';
    g.beginPath(); g.moveTo(0, yb);
    for (let x = 0; x <= w + pad * 2; x += 12) g.lineTo(x, yb - h * 0.05 - Math.sin(x * 0.006 + 1) * h * 0.025 - Math.sin(x * 0.017) * h * 0.01);
    g.lineTo(w + pad * 2, yb); g.closePath(); g.fill();
    // far skyline
    const farCol = '#3a1d48';
    let x = -10;
    while (x < w + pad * 2) {
      const bw = w * (0.025 + rnd() * 0.045), bh = h * (0.05 + rnd() * 0.13);
      if (rnd() < 0.3) roofSilhouette(g, x, yb, bw * 1.3, bh * 1.2, 2 + ((rnd() * 2) | 0), farCol);
      else {
        g.fillStyle = farCol; g.fillRect(x, yb - bh, bw, bh);
        g.fillStyle = 'rgba(255,200,120,0.55)';
        for (let wy = yb - bh + 4; wy < yb - 3; wy += 5) for (let wx = x + 2; wx < x + bw - 2; wx += 4) if (rnd() < 0.18) g.fillRect(wx, wy, 1.4, 1.8);
      }
      x += bw * (0.8 + rnd() * 0.6);
    }
    // a tall tower with a spire
    const tx = pad + w * 0.18, tw = Math.max(8, w * 0.018), th = h * 0.3;
    g.fillStyle = '#33183f'; g.fillRect(tx, yb - th, tw, th);
    g.beginPath(); g.moveTo(tx - tw * 0.4, yb - th); g.lineTo(tx + tw / 2, yb - th - h * 0.06); g.lineTo(tx + tw * 1.4, yb - th); g.fill();
    g.fillRect(tx + tw / 2 - 0.6, yb - th - h * 0.12, 1.2, h * 0.07);
    g.fillStyle = '#ff6b6b'; g.beginPath(); g.arc(tx + tw / 2, yb - th - h * 0.12, 1.6, 0, TAU); g.fill();
    // haze over the horizon
    gr = g.createLinearGradient(0, yb - h * 0.2, 0, yb);
    gr.addColorStop(0, 'rgba(243,154,90,0)'); gr.addColorStop(1, 'rgba(243,154,90,0.35)');
    g.fillStyle = gr; g.fillRect(0, yb - h * 0.2, w + pad * 2, h * 0.2);
    A.layerBack = back;

    // mid: nearer market rooftops just beyond the parapet
    const mid = makeLayer(w + pad * 2, h, dpr), m = mid.g;
    const midCol = '#1f1030';
    x = -20;
    while (x < w + pad * 2) {
      const bw = w * (0.06 + rnd() * 0.08), bh = h * (0.04 + rnd() * 0.08);
      roofSilhouette(m, x, yb + 2, bw, bh, 1 + ((rnd() * 1.6) | 0), midCol);
      if (rnd() < 0.5) {
        const lx = x + bw * (0.2 + rnd() * 0.6), ly = yb - bh * 0.45;
        const sp = glowSprite('#ff9a4a');
        m.globalAlpha = 0.7; m.drawImage(sp, lx - 7, ly - 7, 14, 14); m.globalAlpha = 1;
        m.fillStyle = '#ffb35c'; m.beginPath(); m.arc(lx, ly, 1.4, 0, TAU); m.fill();
      }
      x += bw * (0.75 + rnd() * 0.5);
    }
    A.layerMid = mid;

    // floor: parapet, deck planks, sheen
    const fl = makeLayer(w + pad * 2, h, dpr), f = fl.g;
    const W2 = w + pad * 2;
    const ph = Math.max(6, h * 0.045);
    f.fillStyle = '#2a1426'; f.fillRect(0, yb - ph, W2, ph + 2);
    f.fillStyle = '#3c1f33'; f.fillRect(0, yb - ph, W2, ph * 0.25);
    f.fillStyle = '#160a18'; f.fillRect(0, yb - ph - ph * 0.35, W2, ph * 0.38);
    const tile = Math.max(6, ph * 0.7);
    for (let tx2 = 0; tx2 < W2; tx2 += tile) {
      f.fillStyle = '#4a2a3e'; f.beginPath(); f.arc(tx2 + tile / 2, yb - ph - ph * 0.1, tile * 0.38, PI, TAU); f.fill();
    }
    // posts with small lamps along the parapet
    for (let i = 0; i < 6; i++) {
      const px = pad + w * (0.08 + i * 0.168);
      f.fillStyle = '#1c0d1c'; f.fillRect(px - 2, yb - ph * 1.9, 4, ph * 1.9);
      const sp = glowSprite('#ffb066');
      f.globalAlpha = 0.85; f.drawImage(sp, px - ph, yb - ph * 2.6, ph * 2, ph * 2); f.globalAlpha = 1;
      f.fillStyle = '#ffd08a'; f.beginPath(); f.arc(px, yb - ph * 1.6, Math.max(1.5, ph * 0.18), 0, TAU); f.fill();
    }
    const deck = f.createLinearGradient(0, yb, 0, h);
    deck.addColorStop(0, '#5a3240'); deck.addColorStop(0.35, '#3b1f2e'); deck.addColorStop(1, '#1e0f1a');
    f.fillStyle = deck; f.fillRect(0, yb, W2, h - yb);
    // planks with perspective
    f.strokeStyle = 'rgba(10,4,12,0.35)'; f.lineWidth = 1;
    for (let k = 1; k < 9; k++) { const y = yb + (h - yb) * Math.pow(k / 9, 1.5); f.beginPath(); f.moveTo(0, y); f.lineTo(W2, y); f.stroke(); }
    const vx = pad + w / 2;
    for (let k = -14; k <= 14; k++) {
      const xb = vx + k * w * 0.085, xt = vx + (xb - vx) * 0.5;
      f.beginPath(); f.moveTo(xt, yb); f.lineTo(xb, h); f.stroke();
    }
    // sky sheen and moon streak on the glossy deck
    gr = f.createLinearGradient(0, yb, 0, yb + (h - yb) * 0.5);
    gr.addColorStop(0, 'rgba(243,154,90,0.22)'); gr.addColorStop(1, 'rgba(243,154,90,0)');
    f.fillStyle = gr; f.fillRect(0, yb, W2, (h - yb) * 0.5);
    gr = f.createLinearGradient(mx - mr, 0, mx + mr, 0);
    gr.addColorStop(0, 'rgba(255,220,170,0)'); gr.addColorStop(0.5, 'rgba(255,220,170,0.16)'); gr.addColorStop(1, 'rgba(255,220,170,0)');
    f.fillStyle = gr; f.fillRect(mx - mr, yb, mr * 2, h - yb);
    A.layerFloor = fl;

    // vignette
    const vg = makeLayer(w, h, dpr), v = vg.g;
    gr = v.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.35, w / 2, h * 0.55, Math.max(w, h) * 0.75);
    gr.addColorStop(0, 'rgba(8,4,16,0)'); gr.addColorStop(1, 'rgba(8,4,16,0.55)');
    v.fillStyle = gr; v.fillRect(0, 0, w, h);
    A.layerVig = vg;

    // lanterns overhead (two strings)
    const ls = clamp(h * 0.042, 8, 20);
    A.lanternSize = ls;
    A.lanternStrings = [
      { x0: -w * 0.05, y0: h * 0.03, x1: w * 0.52, y1: h * 0.09, sag: h * 0.09, n: 5 },
      { x0: w * 0.48, y0: h * 0.08, x1: w * 1.05, y1: h * 0.02, sag: h * 0.08, n: 5 },
    ];
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Arena
  // ─────────────────────────────────────────────────────────────────────────────
  function createArena(canvas, opts) {
    opts = opts || {};
    const ctx = canvas.getContext('2d');
    const A = {
      canvas, ctx, w: 0, h: 0, dpr: 1, groundY: 0, U: 2, gap: 300,
      time: 0, hitstop: 0, slowmo: 1, slowmoT: 0,
      trauma: 0, shx: 0, shy: 0, zoom: 1, zoomT: 1, camX: 0, camY: 0, focusX: 0, focusTX: 0,
      flashA: 0, flashC: '#ffffff',
      reduced: !!opts.reducedMotion,
      parts: new Particles(520),
      nums: [],
      director: null, dirSeq: 0,
      clashing: false, clashX: 0, clashY: 0, clashAcc: 0,
      top: 0, proj: { on: false, t: 0, dur: 180, x0: 0, y0: 0, x1: 0, y1: 0, side: 0 },
      glyphForm: null, destroyed: false, raf: 0, lastT: 0, lastStep: 0,
      ambient: [],
    };
    for (let i = 0; i < 12; i++) A.nums.push({ on: false, x: 0, y: 0, vy: 0, life: 0, max: 1, text: '', sub: '', color: '#fff', size: 1, crit: false, subColor: '#fff' });
    const F = [new Fighter(0), new Fighter(1)];
    F[0].opp = F[1]; F[1].opp = F[0];
    A.F = F;

    function validId(id, side) { return LOOKS[id] ? id : ROSTER[side === 0 ? 0 : 1].id; }
    const ids = Array.isArray(opts.fighters) ? opts.fighters : [];
    F[0].setLook(validId(ids[0], 0));
    F[1].setLook(validId(ids[1], 1));

    // ── layout
    function layout() {
      const w = A.w, h = A.h;
      A.groundY = Math.round(h * 0.86);
      const H = Math.min(h * 0.6, w * 0.4);
      A.U = H / 100;
      A.gap = Math.min(w * 0.46, H * 1.35);
      for (let i = 0; i < 2; i++) {
        const f = F[i];
        f.U = A.U * f.look.scale;
        f.base = w / 2 + (i === 0 ? -1 : 1) * A.gap / 2;
        f.ground = A.groundY;
        f.rootX = f.base + f.dir * f.offset * f.U;
        f.chains.forEach((c) => { c.init = false; });
      }
      A.camX = w / 2; A.camY = h / 2; A.focusX = A.focusTX = w / 2;
      for (let i = 0; i < A.ambient.length; i++) resetAmbient(A.ambient[i], true);
    }

    function resize() {
      if (A.destroyed) return;
      const w = canvas.clientWidth || canvas.width || 0, h = canvas.clientHeight || canvas.height || 0;
      const dpr = Math.min(2, root.devicePixelRatio || 1);
      if (!w || !h) return;
      if (w === A.w && h === A.h && dpr === A.dpr && A.layerBack) return;
      A.w = w; A.h = h; A.dpr = dpr;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      layout();
      buildStage(A);
      for (let i = 0; i < 2; i++) { F[i].update(0, 0, A); }
    }

    // ── ambient embers drifting across the scene
    function resetAmbient(a, anywhere) {
      a.x = Math.random() * A.w; a.y = anywhere ? Math.random() * A.h : A.h + 10;
      a.vx = (Math.random() - 0.3) * 0.012; a.vy = -(0.008 + Math.random() * 0.018);
      a.s = 1 + Math.random() * 2.2; a.ph = Math.random() * TAU; a.a = 0.25 + Math.random() * 0.5;
    }
    for (let i = 0; i < 22; i++) { const a = {}; A.ambient.push(a); }

    // ── camera helpers
    function camT(refl) {
      const z = A.zoom, d = A.dpr;
      const e = d * (A.w / 2 + A.shx - A.camX * z), f = d * (A.h / 2 + A.shy - A.camY * z);
      if (!refl) ctx.setTransform(d * z, 0, 0, d * z, e, f);
      else ctx.setTransform(d * z, 0, 0, -d * z, e, d * ((2 * A.groundY - A.camY) * z + A.h / 2 + A.shy));
    }
    function fighterT(f, refl, rootX, U, dir) {
      const z = A.zoom, d = A.dpr;
      const sx = (rootX - A.camX) * z + A.w / 2 + A.shx;
      const sy = (A.groundY - A.camY) * z + A.h / 2 + A.shy;
      ctx.setTransform(d * z * dir * U, 0, 0, d * z * U * (refl ? -1 : 1), d * sx, d * sy);
    }

    // ── effects API (internal)
    const P = A.parts;
    function sparks(x, y, n, color, speed, ang, spread, size) {
      for (let i = 0; i < n; i++) {
        const a = ang + (Math.random() - 0.5) * spread, v = speed * (0.35 + Math.random() * 0.9);
        const p = P.spawn(PK_SPARK, x, y, Math.cos(a) * v, Math.sin(a) * v, 180 + Math.random() * 260, (size || 2) * (0.6 + Math.random() * 0.8), color, 0.0006, 0.004);
        p.w = 0.6 + Math.random() * 0.6;
      }
    }
    function embers(x, y, n, color, speed, life) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, v = speed * Math.random();
        P.spawn(PK_EMBER, x, y, Math.cos(a) * v, Math.sin(a) * v - speed * 0.3, (life || 500) * (0.5 + Math.random()), 3 + Math.random() * 5 * A.U * 0.4, color, -0.00005, 0.002);
      }
    }
    function dust(x, y, n, dirx, big) {
      for (let i = 0; i < n; i++) {
        const p = P.spawn(PK_DUST, x + (Math.random() - 0.5) * 10 * A.U * 0.3, y - Math.random() * 3, (dirx * (0.03 + Math.random() * 0.1) + (Math.random() - 0.5) * 0.06) * (big ? 1.8 : 1), -Math.random() * 0.03, 420 + Math.random() * 380, (5 + Math.random() * 7) * A.U * 0.45 * (big ? 1.5 : 1), '#cdb7a6', -0.00002, 0.003);
        p.grow = 0.012 * A.U;
      }
    }
    function ring(x, y, r0, grow, color, width, life) {
      const p = P.spawn(PK_RING, x, y, 0, 0, life, r0, color, 0, 0);
      p.grow = grow; p.w = width;
      return p;
    }
    function star(x, y, size, color, life) {
      const p = P.spawn(PK_STAR, x, y, 0, 0, life || 140, size, color, 0, 0);
      p.rot = Math.random() * PI;
      return p;
    }
    function shake(t) { if (!A.reduced) A.trauma = Math.min(1, A.trauma + t); }
    function flash(color, a) { A.flashC = color; A.flashA = Math.max(A.flashA, a); }
    function number(x, y, text, o) {
      let n = null;
      for (let i = 0; i < A.nums.length; i++) if (!A.nums[i].on) { n = A.nums[i]; break; }
      if (!n) n = A.nums[0];
      n.on = true; n.x = x; n.y = y; n.vy = -0.05; n.life = n.max = o.life || 1100;
      n.text = text; n.sub = o.sub || ''; n.color = o.color || '#fff4dc'; n.size = o.size || 1; n.crit = !!o.crit; n.subColor = o.subColor || '#ffd27a';
    }
    function headPoint(f) { return { x: f.W[J_HEAD], y: f.W[J_HEAD + 1] - f.rig.headR * f.U * 1.4 }; }
    function strikePoint(f, clip) {
      const s = clip && clip.strike;
      const W = f.W;
      if (s === 'L') return { x: W[J_FIL], y: W[J_FIL + 1] };
      if (s === 'FR') return { x: W[J_ANR] + f.dir * 6 * f.U, y: W[J_ANR + 1] };
      if (s === 'FL') return { x: W[J_ANL] + f.dir * 6 * f.U, y: W[J_ANL + 1] };
      if (s === 'both') return { x: (W[J_FIL] + W[J_FIR]) / 2 + f.dir * 3 * f.U, y: (W[J_FIL + 1] + W[J_FIR + 1]) / 2 };
      if (s === 'proj') { const o = f.opp; return { x: o.W[J_NECK] - o.dir * 4 * o.U, y: lerp(o.W[J_NECK + 1], o.W[J_HIP + 1], 0.35) }; }
      return { x: W[J_FIR], y: W[J_FIR + 1] };
    }
    // keep the impact point between the strike and the defender's body
    function contactPoint(att, def, clip) {
      const p = strikePoint(att, clip);
      const bx = def.W[J_NECK] - def.dir * 6 * def.U;
      if ((bx - p.x) * att.dir < 0) p.x = lerp(p.x, bx, 0.6);
      return p;
    }
    const TIER_GLOW = { jab: '#ffe2a8', hook: '#ffb35c', heavy: '#ff6a3d' };
    function tierColor(f, tier) { return tier === 'special' ? f.look.fx.glow : TIER_GLOW[tier] || '#ffe2a8'; }

    function impactFx(att, def, tier, kind, o) {
      const clip = att.clip;
      const c = contactPoint(att, def, clip);
      const big = tier === 'heavy' || tier === 'special';
      const col = tierColor(att, tier);
      const U = A.U, dirA = att.dir === 1 ? 0 : PI;
      if (kind === 'hit') {
        const n = tier === 'jab' ? 12 : tier === 'hook' ? 16 : tier === 'heavy' ? 24 : 34;
        sparks(c.x, c.y, n, '#fff3c4', 0.55 * U, dirA, 1.6, 1.6 * U * 0.5);
        sparks(c.x, c.y, (n / 2) | 0, col, 0.4 * U, dirA, 2.6, 1.4 * U * 0.5);
        star(c.x, c.y, (big ? 34 : 22) * U * 0.5, '#fff8e6', big ? 170 : 120);
        if (big) {
          ring(c.x, c.y, 6 * U * 0.5, 0.32 * U * 0.5, col, 3.5, 380);
          ring(c.x, c.y, 2 * U * 0.5, 0.2 * U * 0.5, '#ffffff', 2, 260);
          embers(c.x, c.y, 12, col, 0.2 * U * 0.5, 600);
        }
        if (tier === 'special') {
          if (att.look === LOOKS.lian) { inkSplash(c.x, c.y, 18, att.look.fx.ink, att.dir); feathers(c.x, c.y, 8); }
          if (att.look === LOOKS.bao) { fireBurst(c.x, def.ground, 36); ring(c.x, def.ground - 2, 10, 0.5 * U * 0.5, '#ffb35c', 4, 520); }
          if (att.look === LOOKS.mira) { inkSplash(c.x, c.y, 16, att.look.fx.ink, att.dir); ring(c.x, c.y, 8, 0.42 * U * 0.5, '#5ff2e6', 4, 520); embers(c.x, c.y, 20, '#5ff2e6', 0.35 * U * 0.5, 700); }
          flash(att.look.fx.glow, 0.35);
        } else if (big) flash('#ffffff', 0.12);
        def.flash = 1;
        def.jitter = big ? 2.2 : 1.2;
        shake(tier === 'jab' ? 0.28 : tier === 'hook' ? 0.42 : tier === 'heavy' ? 0.62 : 0.9);
        const hp = headPoint(def);
        if (o && o.damage > 0) {
          const crit = !!o.crit;
          const combo = o.combo | 0;
          number(hp.x, hp.y, String(Math.round(o.damage)), {
            color: crit ? '#ffd34a' : tier === 'special' ? mix(att.look.fx.glow, '#ffffff', 0.45) : '#fff4dc',
            size: (crit ? 1.45 : 1) * (tier === 'special' ? 1.35 : tier === 'heavy' ? 1.15 : 1),
            crit, sub: crit ? 'CRITICAL' : combo >= 2 ? combo + ' HIT COMBO' : '', subColor: crit ? '#ffd34a' : '#ffb35c',
          });
        }
      } else if (kind === 'block') {
        def.shield = 1;
        const sx = def.W[J_NECK] + def.dir * 10 * def.U, sy = lerp(def.W[J_NECK + 1], def.W[J_HIP + 1], 0.25);
        sparks(sx, sy, 10, '#bfe6ff', 0.4 * U, att.dir === 1 ? PI : 0, 2.2, 1.2 * U * 0.5);
        ring(sx, sy, 4, 0.18 * U * 0.5, '#9fd8ff', 2, 260);
        shake(big ? 0.3 : 0.15);
        const hp = headPoint(def);
        number(hp.x, hp.y, o && o.damage > 0 ? String(Math.round(o.damage)) : 'BLOCK', { color: '#bcd9ff', size: o && o.damage > 0 ? 0.8 : 0.7, sub: o && o.damage > 0 ? 'BLOCKED' : '', subColor: '#9fd8ff', life: 900 });
      }
    }
    function inkSplash(x, y, n, color, dir) {
      for (let i = 0; i < n; i++) {
        const a = (dir === 1 ? 0 : PI) + (Math.random() - 0.5) * 2.4, v = (0.1 + Math.random() * 0.35) * A.U;
        P.spawn(PK_INK, x, y, Math.cos(a) * v, Math.sin(a) * v - 0.05 * A.U, 500 + Math.random() * 400, (1.5 + Math.random() * 3.5) * A.U * 0.5, color, 0.0009 * A.U, 0.003);
      }
    }
    function feathers(x, y, n) {
      for (let i = 0; i < n; i++) {
        const p = P.spawn(PK_FEATHER, x, y, (Math.random() - 0.5) * 0.25 * A.U, -Math.random() * 0.2 * A.U, 1100 + Math.random() * 700, (3 + Math.random() * 2) * A.U * 0.5, '#fff6ea', 0.00005 * A.U, 0.004);
        p.vr = (Math.random() - 0.5) * 0.01;
      }
    }
    function fireBurst(x, y, n) {
      for (let i = 0; i < n; i++) {
        const a = -HALF_PI + (Math.random() - 0.5) * 1.8, v = (0.1 + Math.random() * 0.45) * A.U * 0.5;
        const p = P.spawn(PK_FIRE, x + (Math.random() - 0.5) * 30 * A.U * 0.5, y - Math.random() * 6, Math.cos(a) * v, Math.sin(a) * v, 500 + Math.random() * 500, (6 + Math.random() * 8) * A.U * 0.5, '#ffb35c', -0.0002 * A.U, 0.002);
        p.grow = -0.004 * A.U;
      }
    }

    // Clip events (dust on steps, mini hits during specials, Mira's glyph)
    A.clipEvent = function (f, ev) {
      const W = f.W, U = f.U;
      switch (ev.fx) {
        case 'stepDust': dust(W[J_ANR], f.ground, 4, -f.dir, false); break;
        case 'landDust': dust(W[J_ANL], f.ground, 5, f.dir, false); dust(W[J_ANR], f.ground, 5, -f.dir, false); break;
        case 'slideDust': dust(W[J_ANL], f.ground, 6, -f.dir, true); break;
        case 'palmWave': {
          const p = strikePoint(f, f.clip);
          ring(p.x, p.y, 4, 0.3 * U * 0.5, f.look.fx.glow, 3, 320);
          break;
        }
        case 'groundCrack': {
          const x = (W[J_FIR] + f.opp.W[J_HIP]) / 2;
          dust(x, f.ground, 10, f.dir, true);
          ring(x, f.ground - 1, 6, 0.35 * U * 0.5, '#ffcf8a', 3, 420);
          shake(0.2);
          break;
        }
        case 'mini': {
          const d = A.director;
          const out = d && d.kind === 'resolve' ? d.outcome : 'hit';
          const key = ev.limb;
          const ji = LIMB_IDX[key];
          const x = W[ji] + f.dir * 6 * U, y = W[ji + 1];
          if (out === 'hit') {
            sparks(x, y, 10, '#fff3c4', 0.5 * A.U, f.dir === 1 ? 0 : PI, 1.8, A.U * 0.7);
            star(x, y, 16 * A.U * 0.5, '#ffffff', 100);
            if (f.look === LOOKS.lian) inkSplash(x, y, 6, f.look.fx.ink, f.dir);
            if (f.look === LOOKS.bao) fireBurst(x, y + 10 * U, 10);
            f.opp.play('flinch', { next: 'guard' }); f.opp.flash = 0.7; shake(0.22);
          } else if (out === 'block') {
            f.opp.shield = 1; sparks(x, y, 8, '#bfe6ff', 0.4 * A.U, f.dir === 1 ? PI : 0, 2.2, A.U * 0.6); shake(0.1);
          }
          break;
        }
        case 'glyphForm': {
          A.glyphForm = { f, t: 0 };
          break;
        }
        case 'glyphLaunch': {
          const p = A.proj, o = f.opp;
          p.on = true; p.t = 0; p.dur = 180; p.side = f.side; p.f = f;
          p.x0 = (W[J_FIL] + W[J_FIR]) / 2 + f.dir * 6 * U; p.y0 = (W[J_FIL + 1] + W[J_FIR + 1]) / 2;
          p.x1 = o.W[J_NECK] - o.dir * 3 * o.U; p.y1 = lerp(o.W[J_NECK + 1], o.W[J_HIP + 1], 0.3);
          A.glyphForm = null;
          ring(p.x0, p.y0, 6, 0.3 * A.U * 0.5, '#5ff2e6', 3, 300);
          break;
        }
        case 'koLand': {
          dust(W[J_HIP], f.ground, 14, -f.dir, true);
          dust(W[J_NECK], f.ground, 10, -f.dir, true);
          shake(0.55); flash('#ffffff', 0.08);
          if (!A.reduced) A.slowmo = 1;
          break;
        }
        case 'koBounce': dust(W[J_HIP], f.ground, 6, -f.dir, false); shake(0.15); break;
      }
    };

    // ── director: timelines that return Promises and always settle
    function startDirector(kind, total, events, onImpact, extra) {
      cancelDirector();
      let resolveFn;
      const promise = new Promise((r) => { resolveFn = r; });
      const d = {
        id: ++A.dirSeq, kind, t: 0, total, events: events.sort((a, b) => a[0] - b[0]), idx: 0,
        resolve: resolveFn, onImpact: typeof onImpact === 'function' ? onImpact : null, impactDone: false, done: false,
        outcome: extra && extra.outcome, end: extra && extra.end,
        wall: performance.now(),
      };
      A.director = d;
      // fail-safe: settle even if frames stop (hidden tab, detached canvas)
      d.timer = setTimeout(() => { if (A.director === d) finishDirector(d, true); else settle(d); }, total + 1600);
      return promise;
    }
    function fireImpact(d) {
      if (!d || d.impactDone) return;
      d.impactDone = true;
      if (d.onImpact) { try { d.onImpact(); } catch (e) { setTimeout(() => { throw e; }); } }
    }
    function settle(d) {
      if (d.done) return;
      d.done = true;
      clearTimeout(d.timer);
      fireImpact(d);
      d.resolve();
    }
    function finishDirector(d, runEnd) {
      if (A.director === d) A.director = null;
      if (runEnd && d.end && !d.done) { try { d.end(); } catch (e) { /* ignore */ } }
      settle(d);
    }
    function cancelDirector() {
      const d = A.director;
      if (!d) return;
      A.director = null;
      settle(d);
    }
    function advanceDirector(gdt) {
      const d = A.director;
      if (!d) return;
      d.t += gdt;
      while (d.idx < d.events.length && d.events[d.idx][0] <= d.t && A.director === d) {
        const ev = d.events[d.idx++];
        try { ev[1](d); } catch (e) { setTimeout(() => { throw e; }); }
      }
      if (A.director === d && d.t >= d.total) finishDirector(d, true);
    }

    // ── main loop
    function step(dt) {
      A.time += dt;
      let gdt = dt;
      if (A.hitstop > 0) {
        A.hitstop -= dt;
        gdt = A.hitstop < 0 ? -A.hitstop : 0;
        if (A.hitstop < 0) A.hitstop = 0;
      }
      if (A.slowmoT > 0) { A.slowmoT -= dt; if (A.slowmoT <= 0) A.slowmo = 1; }
      const pdt = dt * A.slowmo;
      F[0].update(gdt, dt, A); F[1].update(gdt, dt, A);
      advanceDirector(gdt);
      for (let i = 0; i < 2; i++) if (F[i].dirty) { F[i].dirty = false; F[i].update(0, 0, A); }
      // projectile (Mira's glyph)
      const pj = A.proj;
      if (pj.on) {
        pj.t += gdt;
        if (pj.t >= pj.dur) pj.on = false;
        else if (Math.random() < 0.8) {
          const u = pj.t / pj.dur, x = lerp(pj.x0, pj.x1, u), y = lerp(pj.y0, pj.y1, u) - Math.sin(u * PI) * 8 * A.U * 0.5;
          P.spawn(PK_INK, x, y, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.05, 300, (1.5 + Math.random() * 2) * A.U * 0.5, '#101a3a', 0.0002, 0.002);
          P.spawn(PK_EMBER, x, y, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.06, 350, 3 + Math.random() * 3, '#5ff2e6', 0, 0.002);
        }
      }
      if (A.glyphForm) A.glyphForm.t += gdt;
      // continuous fighter effects
      for (let i = 0; i < 2; i++) fighterFx(F[i], dt);
      // clash lock sparks
      if (A.clashing) {
        A.clashAcc += dt;
        if (A.clashAcc > 90) {
          A.clashAcc = 0;
          const x = (F[0].W[J_FIR] + F[1].W[J_FIR]) / 2, y = (F[0].W[J_FIR + 1] + F[1].W[J_FIR + 1]) / 2;
          A.clashX = x; A.clashY = y;
          sparks(x, y, 3, '#fff3c4', 0.35 * A.U, -HALF_PI, 2.6, A.U * 0.6);
        }
      }
      P.update(pdt);
      for (let i = 0; i < A.nums.length; i++) {
        const n = A.nums[i];
        if (!n.on) continue;
        n.life -= dt;
        if (n.life <= 0) { n.on = false; continue; }
        n.y += n.vy * dt * A.U * 0.5; n.vy *= Math.max(0, 1 - 0.0025 * dt);
      }
      for (let i = 0; i < A.ambient.length; i++) {
        const a = A.ambient[i];
        a.x += (a.vx + Math.sin(A.time * 0.001 + a.ph) * 0.006) * pdt; a.y += a.vy * pdt;
        if (a.y < -10 || a.x < -10 || a.x > A.w + 10) resetAmbient(a, false);
      }
      // camera
      A.trauma = Math.max(0, A.trauma - dt * 0.0019);
      if (A.reduced) { A.trauma = 0; A.zoomT = 1; A.focusTX = A.w / 2; }
      const tr = A.trauma * A.trauma, mag = A.h * 0.035;
      A.shx = tr * mag * (Math.sin(A.time * 0.071) + Math.sin(A.time * 0.153) * 0.6) / 1.6;
      A.shy = tr * mag * (Math.sin(A.time * 0.083 + 1.7) + Math.sin(A.time * 0.137) * 0.6) / 1.6;
      const k = 1 - Math.pow(0.0025, dt / 1000);
      A.zoom += (A.zoomT - A.zoom) * k * 2.5;
      A.focusX += (A.focusTX - A.focusX) * k * 2.5;
      A.camX = A.w / 2 + (A.focusX - A.w / 2) * (A.zoom - 1) * 4;
      A.camY = A.h / 2 + (A.groundY - A.h * 0.35 - A.h / 2) * (A.zoom - 1) * 3;
      // never show past the painted layers
      const hw = A.w / (2 * A.zoom), hh = A.h / (2 * A.zoom), pad = (A.bgPad || 0) * 0.3;
      A.camX = clamp(A.camX, hw - pad, A.w - hw + pad);
      A.camY = clamp(A.camY, hh, A.h - hh);
      if (A.flashA > 0) A.flashA = Math.max(0, A.flashA - dt / 260);
      A.lastStep = performance.now();
    }

    function fighterFx(f, dt) {
      const c = f.clip, U = f.U, W = f.W;
      const g = f.pose[GLOW];
      if (c && g > 0.3 && (c.kind === 'windup' || c.kind === 'attack') && f.tier && f.tier !== 'jab') {
        f.spawnAcc += dt * g * (f.tier === 'special' ? (f.look === LOOKS.bao ? 0.12 : 0.07) : f.tier === 'heavy' ? 0.035 : 0.015);
        while (f.spawnAcc > 1) {
          f.spawnAcc -= 1;
          const lp = limbPoint(f, c.glowLimb);
          const col = tierColor(f, f.tier);
          if (f.tier === 'special' && f.look === LOOKS.bao) {
            // half the flames lick off the fists, half rise around the body
            const onFist = Math.random() < 0.5, fi = Math.random() < 0.5 ? J_FIL : J_FIR;
            const fx2 = onFist ? W[fi] : lp.x + (Math.random() - 0.5) * 26 * U;
            const fy2 = onFist ? W[fi + 1] : lp.y + (Math.random() - 0.3) * 24 * U;
            const p = P.spawn(PK_FIRE, fx2, fy2, (Math.random() - 0.5) * 0.03, -0.05 - Math.random() * 0.07, 650, (6 + Math.random() * 8) * U * 0.5, '#ffb35c', -0.00005, 0.001);
            p.grow = -0.004 * U;
          } else if (f.tier === 'special' && f.look === LOOKS.lian) {
            if (Math.random() < 0.35) feathers(lp.x + (Math.random() - 0.5) * 20 * U, lp.y, 1);
            else P.spawn(PK_INK, lp.x + (Math.random() - 0.5) * 22 * U, lp.y + (Math.random() - 0.3) * 30 * U, 0, -0.03 - Math.random() * 0.03, 600, (1.5 + Math.random() * 2.5) * U * 0.5, Math.random() < 0.5 ? '#2a0d18' : '#c8323f', -0.00003, 0.001);
          } else if (f.tier === 'special' && f.look === LOOKS.mira) {
            P.spawn(PK_EMBER, lp.x + (Math.random() - 0.5) * 24 * U, lp.y + (Math.random() - 0.2) * 30 * U, 0, -0.04 - Math.random() * 0.04, 700, 2 + Math.random() * 3, '#5ff2e6', -0.00002, 0.001);
          } else {
            P.spawn(PK_EMBER, lp.x + (Math.random() - 0.5) * 4 * U, lp.y + (Math.random() - 0.5) * 4 * U, (Math.random() - 0.5) * 0.04, -0.03 - Math.random() * 0.05, 420, 2 + Math.random() * 3, col, -0.00003, 0.002);
          }
        }
        if (f.tier === 'heavy' && c.kind === 'windup' && Math.random() < dt * 0.004) dust(W[J_ANR], f.ground, 1, -f.dir, false);
      }
      if (f.aura.secondWind) {
        f.auraAcc += dt * 0.03;
        while (f.auraAcc > 1) {
          f.auraAcc -= 1;
          P.spawn(PK_EMBER, W[J_HIP] + (Math.random() - 0.5) * 24 * U, W[J_HIP + 1] + (Math.random() - 0.2) * 40 * U, 0, -0.05 - Math.random() * 0.05, 650, 2 + Math.random() * 3.5, Math.random() < 0.5 ? '#ff5a3a' : '#ffae4a', -0.00002, 0.001);
        }
      }
    }
    const _lp = { x: 0, y: 0 };
    function limbPoint(f, key) {
      const W = f.W;
      if (key === 'L') { _lp.x = W[J_FIL]; _lp.y = W[J_FIL + 1]; }
      else if (key === 'R') { _lp.x = W[J_FIR]; _lp.y = W[J_FIR + 1]; }
      else if (key === 'FR') { _lp.x = W[J_ANR]; _lp.y = W[J_ANR + 1]; }
      else if (key === 'FL') { _lp.x = W[J_ANL]; _lp.y = W[J_ANL + 1]; }
      else if (key === 'both') { _lp.x = (W[J_FIL] + W[J_FIR]) / 2; _lp.y = (W[J_FIL + 1] + W[J_FIR + 1]) / 2; }
      else { _lp.x = (W[J_HIP] + W[J_NECK]) / 2; _lp.y = (W[J_HIP + 1] + W[J_NECK + 1]) / 2; }
      return _lp;
    }

    // ── rendering
    function drawLanterns() {
      const ls = A.lanternSize;
      ctx.lineWidth = 1;
      for (let s = 0; s < A.lanternStrings.length; s++) {
        const S = A.lanternStrings[s];
        const cx = (S.x0 + S.x1) / 2, cy = (S.y0 + S.y1) / 2 + S.sag;
        ctx.beginPath(); ctx.moveTo(S.x0, S.y0); ctx.quadraticCurveTo(cx, cy, S.x1, S.y1);
        ctx.strokeStyle = 'rgba(20,8,20,0.85)'; ctx.stroke();
        for (let i = 0; i < S.n; i++) {
          const u = (i + 0.7) / (S.n + 0.4);
          const x = (1 - u) * (1 - u) * S.x0 + 2 * u * (1 - u) * cx + u * u * S.x1;
          const y = (1 - u) * (1 - u) * S.y0 + 2 * u * (1 - u) * cy + u * u * S.y1;
          const sw = Math.sin(A.time * 0.0012 + i * 1.7 + s) * 0.09;
          const len = ls * (0.5 + (i % 2) * 0.35);
          const lx = x + Math.sin(sw) * len, ly = y + Math.cos(sw) * len;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lx, ly); ctx.strokeStyle = 'rgba(20,8,20,0.85)'; ctx.stroke();
          const fl = 0.85 + Math.sin(A.time * 0.009 + i * 3.1) * 0.06 + Math.sin(A.time * 0.023 + i) * 0.04;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.55 * fl;
          const gs = ls * 4.2;
          ctx.drawImage(glowSprite('#ff7a3a'), lx - gs / 2, ly + ls * 0.6 - gs / 2, gs, gs);
          ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
          ctx.save(); ctx.translate(lx, ly + ls * 0.6); ctx.rotate(-sw);
          ctx.fillStyle = '#2a1416'; ctx.fillRect(-ls * 0.28, -ls * 0.62, ls * 0.56, ls * 0.16); ctx.fillRect(-ls * 0.28, ls * 0.46, ls * 0.56, ls * 0.16);
          ctx.beginPath(); ctx.ellipse(0, 0, ls * 0.62, ls * 0.52, 0, 0, TAU);
          ctx.fillStyle = '#d8352f'; ctx.fill();
          ctx.beginPath(); ctx.ellipse(0, 0, ls * 0.36, ls * 0.5, 0, 0, TAU); ctx.fillStyle = 'rgba(255,190,90,' + (0.55 * fl) + ')'; ctx.fill();
          ctx.beginPath(); ctx.ellipse(0, 0, ls * 0.62, ls * 0.52, 0, 0, TAU); ctx.moveTo(ls * 0.14, -ls * 0.5); ctx.ellipse(0, 0, ls * 0.14, ls * 0.5, 0, -HALF_PI, HALF_PI * 3);
          ctx.strokeStyle = 'rgba(80,10,10,0.6)'; ctx.stroke();
          ctx.fillStyle = '#e7b34a'; ctx.fillRect(-ls * 0.2, -ls * 0.66, ls * 0.4, ls * 0.12); ctx.fillRect(-ls * 0.2, ls * 0.54, ls * 0.4, ls * 0.12);
          ctx.beginPath(); ctx.moveTo(0, ls * 0.66); ctx.lineTo(0, ls * 1.1); ctx.strokeStyle = '#e7b34a'; ctx.stroke();
          ctx.restore();
          // reflection on the deck
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.12 * fl;
          const ry = A.deckY + (A.h - A.deckY) * 0.35;
          ctx.drawImage(glowSprite('#ff7a3a'), lx - gs * 0.4, ry - gs * 0.2, gs * 0.8, gs * 0.4);
          ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        }
      }
    }

    function drawShadow(f) {
      const x = f.W[J_HIP], hip = f.ground - f.W[J_HIP + 1];
      const lift = clamp((hip / f.U - f.stance.hy) / 40, -0.5, 1);
      const wd = (f.look === LOOKS.bao ? 46 : 36) * f.U * (1 - lift * 0.35);
      const a = 0.55 * (1 - lift * 0.5);
      ctx.globalAlpha = clamp(a, 0.15, 0.6);
      ctx.drawImage(softSprite('#05020a', 'sh'), x - wd / 2, f.ground - wd * 0.09, wd, wd * 0.18);
      ctx.globalAlpha = 1;
    }

    function drawGlow(x, y, size, color, alpha) {
      ctx.globalAlpha = alpha;
      ctx.drawImage(glowSprite(color), x - size / 2, y - size / 2, size, size);
    }

    function drawFighterFx(f) {
      // additive glows that sit on top of a fighter: charge glow, aura sparkles, shield, parry flash
      const c = f.clip, g = f.pose[GLOW], U = f.U, W = f.W;
      ctx.globalCompositeOperation = 'lighter';
      if (g > 0.02 && c) {
        const col = tierColor(f, f.tier || 'jab');
        const lp = limbPoint(f, c.glowLimb || 'L');
        const pulse = 0.85 + Math.sin(A.time * 0.012) * 0.15;
        if (c.glowLimb === 'body') {
          drawGlow(lp.x, lp.y, 90 * U * pulse, col, 0.32 * g);
        } else {
          drawGlow(lp.x, lp.y, (14 + 20 * g) * U * pulse, col, 0.75 * g);
          if (c.glowLimb === 'both') { drawGlow(W[J_FIL], W[J_FIL + 1], (10 + 12 * g) * U, col, 0.5 * g); drawGlow(W[J_FIR], W[J_FIR + 1], (10 + 12 * g) * U, col, 0.5 * g); }
        }
        if ((f.tier === 'heavy' || f.tier === 'special') && c.kind === 'windup') {
          // pulsing charge ring
          const ph = (A.time % 700) / 700;
          ctx.globalAlpha = (1 - ph) * 0.6 * g;
          ctx.strokeStyle = col; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(lp.x, lp.y, (6 + ph * (f.tier === 'special' ? 40 : 22)) * U, 0, TAU); ctx.stroke();
        }
      }
      if (f.aura.secondWind) drawGlow(W[J_HIP] * 0.5 + W[J_NECK] * 0.5, (W[J_HIP + 1] + W[J_NECK + 1]) / 2, 85 * U * (0.9 + Math.sin(A.time * 0.009) * 0.1), '#ff4a2a', 0.22);
      if (f.aura.focusFull) {
        for (let i = 0; i < 3; i++) {
          const a = A.time * 0.003 + i * TAU / 3;
          const x = W[J_HIP] + Math.cos(a) * 22 * U, y = (W[J_HIP + 1] + W[J_NECK + 1]) / 2 + Math.sin(a) * 30 * U * 0.4 - 6 * U;
          drawGlow(x, y, 9 * U, i % 2 ? '#ffe28a' : f.look.fx.glow, 0.85);
        }
        drawGlow(W[J_FIL], W[J_FIL + 1], 12 * U, f.look.fx.glow, 0.4);
        drawGlow(W[J_FIR], W[J_FIR + 1], 12 * U, f.look.fx.glow, 0.4);
      }
      if (f.shield > 0) {
        const s = f.shield, x = W[J_NECK] + f.dir * 9 * U, y = lerp(W[J_NECK + 1], W[J_HIP + 1], 0.25);
        ctx.globalAlpha = s * 0.9;
        ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 2.5 * U * 0.6;
        const r = (24 + (1 - s) * 6) * U;
        const a0 = f.dir === 1 ? -0.95 : PI - 0.95, a1 = f.dir === 1 ? 0.95 : PI + 0.95;
        ctx.beginPath(); ctx.arc(x - f.dir * 14 * U, y, r, Math.min(a0, a1), Math.max(a0, a1)); ctx.stroke();
        ctx.lineWidth = 1; ctx.strokeStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x - f.dir * 14 * U, y, r * 0.92, Math.min(a0, a1) + 0.1, Math.max(a0, a1) - 0.1); ctx.stroke();
        drawGlow(x, y, 40 * U, '#7cc6ff', 0.35 * s);
      }
      if (f.parryFx > 0) {
        const s = f.parryFx, x = W[J_FIL], y = W[J_FIL + 1];
        drawGlow(x, y, (30 + (1 - s) * 50) * U, '#9ffcff', s * 0.9);
        ctx.globalAlpha = s; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, (8 + (1 - s) * 30) * U, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    function drawTrails(f) {
      ctx.lineCap = 'round';
      const inkStyle = f.look === LOOKS.lian && f.tier === 'special';
      for (let i = 0; i < 4; i++) {
        const T = f.trails[TRAIL_LIMBS[i]];
        if (T.on <= 0.02 || T.n < 3) continue;
        const col = inkStyle ? '#2a0d18' : f.tier === 'special' ? f.look.fx.trail : tierColor(f, f.tier || 'jab');
        ctx.globalCompositeOperation = inkStyle ? 'source-over' : 'lighter';
        let prevX = T.xs[T.head], prevY = T.ys[T.head];
        for (let k = 1; k < T.n; k++) {
          const idx = (T.head - k + TRAIL_N) % TRAIL_N;
          const x = T.xs[idx], y = T.ys[idx];
          const u = 1 - k / T.n;
          ctx.globalAlpha = u * T.on * (inkStyle ? 0.85 : 0.7);
          ctx.lineWidth = (inkStyle ? 7 : 5) * f.U * u;
          ctx.strokeStyle = col;
          ctx.beginPath(); ctx.moveTo(prevX, prevY); ctx.lineTo(x, y); ctx.stroke();
          if (inkStyle && k < 3) { ctx.strokeStyle = '#d6404e'; ctx.lineWidth *= 0.35; ctx.stroke(); }
          prevX = x; prevY = y;
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }

    function drawGhosts(f) {
      for (let i = 0; i < f.ghosts.length; i++) {
        const g = f.ghosts[i];
        if (!g.on) continue;
        fighterT(f, false, g.rootX, g.U, g.dir);
        ctx.globalAlpha = g.life * 0.2;
        ctx.fillStyle = f.look.fx.ghost;
        drawSilhouette(ctx, g.J, f.rig);
      }
      ctx.globalAlpha = 1;
    }

    function drawParticles(additive) {
      const a = P.a;
      for (let i = 0; i < a.length; i++) {
        const p = a[i];
        if (!p.on) continue;
        const u = p.life / p.max;
        switch (p.k) {
          case PK_SPARK:
            if (!additive) break;
            ctx.globalAlpha = u; ctx.strokeStyle = p.c; ctx.lineWidth = p.size * u + 0.4;
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 28 * p.w, p.y - p.vy * 28 * p.w); ctx.stroke();
            break;
          case PK_EMBER:
            if (!additive) break;
            drawGlow(p.x, p.y, p.size * (0.5 + 0.5 * u) * 2.2, p.c, u);
            break;
          case PK_FIRE: {
            if (!additive) break;
            const col = u > 0.6 ? '#ffd27a' : u > 0.3 ? '#ff7a2e' : '#c8321e';
            drawGlow(p.x, p.y, Math.max(1, p.size) * 2.6, col, Math.min(1, u * 1.4));
            break;
          }
          case PK_RING:
            if (!additive) break;
            ctx.globalAlpha = u; ctx.strokeStyle = p.c; ctx.lineWidth = p.w * u + 0.5;
            ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.1, p.size), 0, TAU); ctx.stroke();
            break;
          case PK_STAR: {
            if (!additive) break;
            ctx.globalAlpha = u; ctx.fillStyle = p.c;
            const s = p.size * (0.6 + (1 - u) * 0.6);
            ctx.beginPath();
            for (let k = 0; k < 8; k++) { const r = k % 2 ? s * 0.18 : s, ang = p.rot + k * PI / 4; if (k) ctx.lineTo(p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r); else ctx.moveTo(p.x + Math.cos(ang) * r, p.y + Math.sin(ang) * r); }
            ctx.closePath(); ctx.fill();
            drawGlow(p.x, p.y, s * 1.6, '#ffe7b0', u * 0.8);
            break;
          }
          case PK_DUST:
            if (additive) break;
            ctx.globalAlpha = u * 0.45;
            ctx.drawImage(softSprite(p.c), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
            break;
          case PK_INK:
            if (additive) break;
            ctx.globalAlpha = Math.min(1, u * 1.5); ctx.fillStyle = p.c;
            ctx.beginPath(); ctx.ellipse(p.x, p.y, p.size, p.size * 0.8, p.rot, 0, TAU); ctx.fill();
            break;
          case PK_FEATHER:
            if (additive) break;
            ctx.globalAlpha = Math.min(1, u * 2);
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + Math.sin(A.time * 0.006 + i) * 0.5);
            ctx.fillStyle = p.c; ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.32, 0, 0, TAU); ctx.fill();
            ctx.strokeStyle = 'rgba(120,100,110,0.7)'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(-p.size, 0); ctx.lineTo(p.size, 0); ctx.stroke();
            ctx.restore();
            break;
        }
      }
      ctx.globalAlpha = 1;
    }

    function drawGlyph(x, y, size, alpha, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(0, 0, size * 3, '#39cfc6', 0.55 * alpha);
      ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#bff9f3'; ctx.lineWidth = Math.max(1, size * 0.06);
      ctx.beginPath(); ctx.arc(0, 0, size * 0.82, 0.3, TAU - 0.4); ctx.stroke();
      ctx.font = '700 ' + Math.round(size) + 'px ' + FONT_CJK;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, size * 0.12); ctx.strokeStyle = '#0d1a3a'; ctx.strokeText('文', 0, size * 0.04);
      ctx.fillStyle = '#e9fffd'; ctx.fillText('文', 0, size * 0.04);
      ctx.restore(); ctx.globalAlpha = 1;
    }

    function drawNumbers() {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < A.nums.length; i++) {
        const n = A.nums[i];
        if (!n.on) continue;
        const t = 1 - n.life / n.max;
        const sc = t < 0.1 ? lerp(0.3, 1.3, t / 0.1) : t < 0.2 ? lerp(1.3, 1, (t - 0.1) / 0.1) : 1;
        const al = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
        const px = Math.max(12, Math.round(11 * A.U * n.size * sc));
        ctx.globalAlpha = al;
        ctx.font = '800 ' + px + 'px ' + FONT_UI;
        ctx.lineWidth = Math.max(3, px * 0.16); ctx.strokeStyle = 'rgba(20,6,24,0.92)'; ctx.lineJoin = 'round';
        ctx.strokeText(n.text, n.x, n.y);
        ctx.fillStyle = n.color; ctx.fillText(n.text, n.x, n.y);
        if (n.sub) {
          const sp = Math.max(9, Math.round(px * 0.36));
          ctx.font = '800 ' + sp + 'px ' + FONT_UI;
          ctx.lineWidth = Math.max(2.5, sp * 0.22);
          ctx.strokeText(n.sub, n.x, n.y - px * 0.72);
          ctx.fillStyle = n.subColor; ctx.fillText(n.sub, n.x, n.y - px * 0.72);
        }
      }
      ctx.globalAlpha = 1;
    }

    function render() {
      const w = A.w, h = A.h, d = A.dpr;
      if (!w || !h || !A.layerBack) return;
      // background layers with parallax and slow drift
      const drift = Math.sin(A.time * 0.00009) * A.bgPad * 0.5;
      const z = A.zoom;
      const par = (k) => {
        const zz = 1 + (z - 1) * k;
        const ox = -A.bgPad + drift * k - (A.camX - w / 2) * zz * k + A.shx * k;
        ctx.setTransform(d * zz, 0, 0, d * zz, d * (ox * 1 + w / 2 * (1 - zz)), d * (h / 2 * (1 - zz) + A.shy * k - (A.camY - h / 2) * zz * k));
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      par(0.15); ctx.drawImage(A.layerBack.c, 0, 0, A.layerBack.w, A.layerBack.h);
      par(0.4); ctx.drawImage(A.layerMid.c, 0, 0, A.layerMid.w, A.layerMid.h);
      camT(false);
      drawLanterns();
      ctx.drawImage(A.layerFloor.c, -A.bgPad, 0, A.layerFloor.w, A.layerFloor.h);

      // reflections on the glossy deck
      ctx.save();
      camT(false);
      ctx.beginPath(); ctx.rect(-A.bgPad, A.groundY, w + A.bgPad * 2, h); ctx.clip();
      ctx.globalAlpha = 0.2;
      for (let i = 0; i < 2; i++) { const f = F[i]; fighterT(f, true, f.rootX, f.U, f.dir); drawFighterBody(ctx, f, false); }
      ctx.restore();
      ctx.globalAlpha = 1;

      camT(false);
      drawShadow(F[0]); drawShadow(F[1]);
      // floor rune for Mira's special
      for (let i = 0; i < 2; i++) {
        const f = F[i];
        if (f.look === LOOKS.mira && f.tier === 'special' && f.clip && (f.clip.kind === 'windup' || (f.clip.kind === 'attack' && f.ct < 900))) {
          const k = f.pose[GLOW];
          ctx.save(); ctx.translate(f.W[J_HIP], f.ground); ctx.scale(1, 0.22);
          ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.7 * k;
          ctx.strokeStyle = '#39cfc6'; ctx.lineWidth = 2.2;
          const r = 34 * f.U;
          ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, TAU); ctx.stroke();
          ctx.rotate(A.time * 0.0015);
          for (let k2 = 0; k2 < 12; k2++) { const a = k2 * TAU / 12; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98); ctx.stroke(); }
          ctx.restore();
        }
      }
      // aura glows behind the bodies
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 2; i++) {
        const f = F[i];
        if (f.clip && f.tier === 'special' && f.clip.kind === 'windup') {
          const W = f.W;
          drawGlow((W[J_HIP] + W[J_NECK]) / 2, (W[J_HIP + 1] + W[J_NECK + 1]) / 2, 120 * f.U * (0.92 + Math.sin(A.time * 0.01) * 0.08), f.look.fx.aura, 0.45 * f.pose[GLOW]);
        }
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;

      const order = A.top === 0 ? [1, 0] : [0, 1];
      for (let k = 0; k < 2; k++) {
        const f = F[order[k]];
        drawGhosts(f);
        fighterT(f, false, f.rootX, f.U, f.dir);
        drawFighterBody(ctx, f, true);
        if (f.flash > 0) {
          ctx.globalAlpha = f.flash * 0.5; ctx.fillStyle = '#ffffff';
          drawSilhouette(ctx, f.J, f.rig);
          ctx.globalAlpha = 1;
        }
        camT(false);
        drawTrails(f);
      }
      camT(false);
      for (let i = 0; i < 2; i++) drawFighterFx(F[i]);
      drawParticles(false);
      ctx.globalCompositeOperation = 'lighter';
      drawParticles(true);
      ctx.globalCompositeOperation = 'source-over';
      // Mira's glyph
      if (A.glyphForm) {
        const f = A.glyphForm.f, u = clamp(A.glyphForm.t / 170, 0, 1);
        const x = (f.W[J_FIL] + f.W[J_FIR]) / 2 + f.dir * 14 * f.U, y = (f.W[J_FIL + 1] + f.W[J_FIR + 1]) / 2 - 4 * f.U;
        drawGlyph(x, y, 20 * f.U * EASE.back(u), u, 0);
      }
      const pj = A.proj;
      if (pj.on) {
        const u = pj.t / pj.dur;
        drawGlyph(lerp(pj.x0, pj.x1, u), lerp(pj.y0, pj.y1, u) - Math.sin(u * PI) * 8 * A.U * 0.5, 22 * A.U * (1 + u * 0.3), 1, u * 0.6);
      }
      // ambient embers
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < A.ambient.length; i++) {
        const a = A.ambient[i];
        drawGlow(a.x, a.y, a.s * 4, '#ff9a4a', a.a * (0.6 + 0.4 * Math.sin(A.time * 0.004 + a.ph)));
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      camT(false);
      drawNumbers();
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.drawImage(A.layerVig.c, 0, 0, w, h);
      if (A.flashA > 0) { ctx.globalAlpha = A.flashA; ctx.fillStyle = A.flashC; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
    }

    function frame(now) {
      if (A.destroyed) return;
      A.raf = root.requestAnimationFrame(frame);
      const dt = A.lastT ? Math.min(100, now - A.lastT) : 16.7;
      A.lastT = now;
      if (!A.w) resize();
      if (!A.paused) step(dt);
      render();
    }
    // Watchdog: keeps timelines (and their Promises) moving when frames stop, e.g. in a hidden tab.
    A.watch = setInterval(() => {
      if (A.destroyed) return;
      const now = performance.now();
      const gap = now - (A.lastStep || now);
      if (gap > 250 && !A.paused) { step(Math.min(gap, 2000)); A.lastT = 0; }
    }, 200);

    let ro = null;
    if (root.ResizeObserver) { ro = new root.ResizeObserver(() => resize()); ro.observe(canvas); }
    resize();
    A.lastStep = performance.now();
    A.raf = root.requestAnimationFrame(frame);
    // test hooks: pause the clock and advance it by hand for exact frames
    A.step = step; A.render = render;

    // ── public API helpers
    const done = () => Promise.resolve();
    function sideOf(s) { return s === 1 || s === '1' ? 1 : 0; }
    function tierOf(t) { return TIERS.indexOf(t) >= 0 ? t : 'jab'; }

    const api = {
      setFighters(ids) {
        if (A.destroyed) return;
        cancelDirector();
        A.clashing = false;
        const a = Array.isArray(ids) ? ids : [];
        for (let i = 0; i < 2; i++) { F[i].setLook(validId(a[i], i)); F[i].aura = { secondWind: false, focusFull: false }; }
        layout();
        for (let i = 0; i < 2; i++) F[i].update(0, 0, A);
      },
      intro() {
        if (A.destroyed) return done();
        cancelDirector();
        A.clashing = false; A.proj.on = false; A.glyphForm = null;
        for (let i = 0; i < 2; i++) {
          const f = F[i];
          f.ko = false; f.tier = null; f.loopName = 'idle';
          const edge = i === 0 ? f.base : A.w - f.base;
          const startX = -(edge + 40 * f.U) / f.U;
          f.offset = startX;
          f.play(compileClip('intro', buildIntroDef(f, startX), f.stance), { resetS: true, blend: 0 });
          f.chains.forEach((c) => { c.init = false; });
        }
        A.zoomT = 1; A.focusTX = A.w / 2;
        return startDirector('intro', INTRO_DUR, [], null, { end: () => { F[0].play('idle'); F[1].play('idle'); } });
      },
      idle() {
        if (A.destroyed) return;
        cancelDirector();
        A.clashing = false; A.zoomT = 1; A.focusTX = A.w / 2;
        for (let i = 0; i < 2; i++) { const f = F[i]; f.ko = false; f.tier = null; f.loopName = 'idle'; f.play('idle'); }
      },
      windup(side, tier) {
        if (A.destroyed) return;
        if (A.director && A.director.kind !== 'ko') cancelDirector();
        const f = F[sideOf(side)], t = tierOf(tier);
        A.clashing = false;
        f.tier = t; f.loopName = 'windup_' + t;
        f.play(f.loopName);
        A.top = f.side;
        const W = f.W;
        if (t === 'special') {
          A.zoomT = 1.05; A.focusTX = W[J_HIP];
          flash(f.look.fx.glow, 0.12);
          ring(W[J_HIP], (W[J_HIP + 1] + W[J_NECK + 1]) / 2, 10, 0.3 * A.U, f.look.fx.glow, 3, 500);
        } else if (t === 'heavy') {
          dust(W[J_ANL], f.ground, 4, f.dir, false); dust(W[J_ANR], f.ground, 4, -f.dir, false);
        }
      },
      guard(side) {
        if (A.destroyed) return;
        if (A.director && A.director.kind !== 'ko') cancelDirector();
        const f = F[sideOf(side)];
        A.clashing = false;
        f.loopName = 'guard'; f.play('guard');
      },
      clashStart() {
        if (A.destroyed) return done();
        cancelDirector();
        A.clashing = false; A.top = 0;
        const meet = (f) => ((A.w / 2 - f.dir * f.look.reach.clash * f.U) - f.base) / (f.dir * f.U);
        for (let i = 0; i < 2; i++) { const f = F[i]; f.tier = 'hook'; f.loopName = 'lock'; f.play('clash', { target: meet(f), next: 'lock' }); }
        const ev = [[CLASH.impact, () => {
          const x = (F[0].W[J_FIR] + F[1].W[J_FIR]) / 2, y = (F[0].W[J_FIR + 1] + F[1].W[J_FIR + 1]) / 2;
          A.clashX = x; A.clashY = y;
          A.hitstop = HITSTOP.clash;
          flash('#ffffff', 0.32);
          star(x, y, 44 * A.U * 0.5, '#ffffff', 220);
          ring(x, y, 6, 0.5 * A.U * 0.5, '#ffe2a8', 5, 520);
          ring(x, y, 3, 0.3 * A.U * 0.5, '#ffffff', 2.5, 400);
          sparks(x, y, 30, '#fff3c4', 0.6 * A.U, -HALF_PI, TAU, A.U * 0.8);
          dust(F[0].W[J_ANR], A.groundY, 5, -1, true); dust(F[1].W[J_ANR], A.groundY, 5, 1, true);
          shake(0.6);
          F[0].jitter = F[1].jitter = 1.2;
        }]];
        return startDirector('clash', CLASH.dur, ev, null, { end: () => { A.clashing = true; for (let i = 0; i < 2; i++) if (F[i].clip && F[i].clip.name === 'clash') F[i].play('lock'); } });
      },
      stagger(side) {
        if (A.destroyed) return done();
        const f = F[sideOf(side)];
        return new Promise((res) => {
          f.play('stagger', { next: f.loopName, onEnd: res });
        });
      },
      resolve(o) {
        o = o || {};
        if (A.destroyed) { if (typeof o.onImpact === 'function') { try { o.onImpact(); } catch (e) { /* ignore */ } } return done(); }
        const a = sideOf(o.attacker), Att = F[a], Def = F[1 - a];
        const tier = tierOf(o.tier);
        const outcome = ['hit', 'block', 'parry', 'whiff'].indexOf(o.outcome) >= 0 ? o.outcome : 'hit';
        const wasClash = A.clashing || (A.director && A.director.kind === 'clash');
        cancelDirector();
        A.clashing = false;
        A.top = a;
        Att.tier = tier; Att.loopName = 'idle'; Def.loopName = 'idle';
        const tm = timingFor(tier, outcome);
        const ev = [];
        if (wasClash) Def.play('guard');
        const attackClip = (name, speed) => Att.play(name, { speed: speed || 1 });
        if (tier === 'special') { A.zoomT = 1.06; A.focusTX = (Att.W[J_HIP] + Def.W[J_HIP]) / 2; }

        if (outcome === 'parry') {
          const useName = tier === 'special' ? 'heavy' : tier;
          const ci = Att.clips[useName].impact;
          const delay = Math.max(0, PARRY.deflect - ci), speed = ci > PARRY.deflect ? ci / PARRY.deflect : 1;
          if (delay > 0) ev.push([delay, () => attackClip(useName, 1)]); else attackClip(useName, speed);
          if (Def.clip !== Def.clips.guard) Def.play('guard');
          ev.push([PARRY.deflect - PARRY.clipDeflect, () => Def.play('parry')]);
          ev.push([PARRY.deflect, () => {
            const W = Def.W;
            A.hitstop = HITSTOP.deflect;
            Def.parryFx = 1;
            sparks(W[J_FIL], W[J_FIL + 1], 18, '#d9fbff', 0.6 * A.U, -HALF_PI - Def.dir * 0.6, 1.8, A.U * 0.7);
            star(W[J_FIL], W[J_FIL + 1], 30 * A.U * 0.5, '#e9feff', 180);
            ring(W[J_FIL], W[J_FIL + 1], 5, 0.42 * A.U * 0.5, '#9ffcff', 3, 360);
            flash('#bff9ff', 0.25); shake(0.3);
            Att.play('parried');
            const hp = headPoint(Def);
            number(hp.x, hp.y, 'PARRY', { color: '#bff9ff', size: 0.75, life: 900 });
          }]);
          ev.push([PARRY.counter, (d) => {
            Def.tier = 'hook';
            Att.play('hitL');
            A.hitstop = HITSTOP.counter;
            impactFx(Def, Att, 'hook', 'hit', { damage: o.counterDamage, crit: false, combo: 0 });
            const n = A.nums.find((q) => q.on && q.text === String(Math.round(o.counterDamage || 0)));
            if (n) { n.sub = 'COUNTER'; n.subColor = '#9ffcff'; }
            fireImpact(d);
          }]);
          return startDirector('resolve', PARRY.dur, ev, o.onImpact, { outcome, end: endResolve });
        }

        attackClip(tier);
        const impact = CLIP_T[tier].impact;
        if (outcome === 'hit') {
          ev.push([impact, (d) => {
            Def.play(tier === 'jab' ? 'hitL' : tier === 'hook' ? 'hitL2' : tier === 'heavy' ? 'hitH' : 'hitS');
            A.hitstop = HITSTOP[tier];
            impactFx(Att, Def, tier, 'hit', o);
            if (tier === 'special') { A.zoomT = 1.1; A.focusTX = Def.W[J_HIP]; }
            fireImpact(d);
          }]);
          ev.push([impact + 260, () => { A.zoomT = 1; A.focusTX = A.w / 2; }]);
          return startDirector('resolve', tm.total - HITSTOP[tier], ev, o.onImpact, { outcome, end: endResolve });
        }
        if (outcome === 'block') {
          ev.push([impact, (d) => {
            Def.play('block'); Att.play('recoil');
            A.hitstop = HITSTOP.block;
            impactFx(Att, Def, tier, 'block', o);
            fireImpact(d);
          }]);
          ev.push([impact + 200, () => { A.zoomT = 1; A.focusTX = A.w / 2; }]);
          return startDirector('resolve', tm.total - HITSTOP.block, ev, o.onImpact, { outcome, end: endResolve });
        }
        // whiff
        ev.push([Math.max(0, impact - EVADE_LEAD), () => Def.play('evade')]);
        ev.push([impact, (d) => {
          Att.play('whiffTail');
          const p = strikePoint(Att, Att.clip);
          sparks(p.x, p.y, 4, '#ffffff', 0.25 * A.U, Att.dir === 1 ? 0 : PI, 0.6, A.U * 0.4);
          const hp = headPoint(Att);
          number(hp.x, hp.y, 'MISS', { color: '#c9c3d6', size: 0.7, life: 800 });
          fireImpact(d);
        }]);
        ev.push([impact + 200, () => { A.zoomT = 1; A.focusTX = A.w / 2; }]);
        return startDirector('resolve', tm.total, ev, o.onImpact, { outcome, end: endResolve });
      },
      setAura(side, aura) {
        if (A.destroyed) return;
        const f = F[sideOf(side)];
        aura = aura || {};
        f.aura.secondWind = !!aura.secondWind;
        f.aura.focusFull = !!aura.focusFull;
      },
      ko(loserSide) {
        if (A.destroyed) return done();
        const l = sideOf(loserSide), Lf = F[l], Wf = F[1 - l];
        cancelDirector();
        A.clashing = false;
        A.top = 1 - l;
        Lf.ko = true; Lf.loopName = 'idle'; Wf.loopName = 'idle';
        // knock distance limited so the body stays on screen
        const edge = l === 0 ? Lf.rootX : A.w - Lf.rootX;
        const dist = clamp((edge - 46 * Lf.U) / Lf.U, 8, 64);
        Lf.play(compileClip('ko', buildKODef(Lf, dist, A.reduced), Lf.stance), { blend: 0 });
        Lf.flash = 1;
        flash('#ffffff', 0.35);
        const hp = Lf.W;
        sparks(hp[J_NECK], hp[J_NECK + 1], 26, '#fff3c4', 0.6 * A.U, Lf.dir === 1 ? PI : 0, 2, A.U * 0.8);
        star(hp[J_NECK], hp[J_NECK + 1], 40 * A.U * 0.5, '#ffffff', 220);
        shake(0.7);
        if (!A.reduced) { A.slowmo = 0.35; A.slowmoT = 1200; A.zoomT = 1.12; A.focusTX = Lf.rootX - Lf.dir * dist * 0.6 * Lf.U; }
        const ev = [[1700, () => { A.zoomT = 1; A.focusTX = A.w / 2; }]];
        return startDirector('ko', KO_DUR, ev, null, {});
      },
      victory(side) {
        if (A.destroyed) return done();
        if (A.director && A.director.kind !== 'ko') cancelDirector();
        const f = F[sideOf(side)];
        f.tier = null; f.loopName = 'victory';
        return new Promise((res) => {
          f.play('victory');
          setTimeout(res, VICTORY_DUR);
          const W = f.W;
          embers(W[J_HEAD], W[J_HEAD + 1], 14, '#ffd27a', 0.12 * A.U, 900);
        });
      },
      setReducedMotion(b) { A.reduced = !!b; if (A.reduced) { A.slowmo = 1; A.trauma = 0; A.zoomT = 1; } },
      resize() { A.w = 0; resize(); },
      destroy() {
        if (A.destroyed) return;
        cancelDirector();
        A.destroyed = true;
        root.cancelAnimationFrame(A.raf);
        clearInterval(A.watch);
        if (ro) ro.disconnect();
        for (let i = 0; i < 2; i++) { const cb = F[i].onEnd; F[i].onEnd = null; if (cb) cb(); }
      },
      // additive extras
      get reducedMotion() { return A.reduced; },
      getFighters() { return [F[0].id, F[1].id]; },
      _debug: A,
    };

    function endResolve() {
      A.zoomT = 1; A.focusTX = A.w / 2;
      for (let i = 0; i < 2; i++) if (!F[i].ko) { F[i].loopName = 'idle'; F[i].play('idle'); }
    }

    return api;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Portrait (character select, HUD badges)
  // ─────────────────────────────────────────────────────────────────────────────
  const PORTRAIT_GLYPH = { lian: '鹤', bao: '牛', mira: '书' };
  function drawPortrait(canvas, id, o) {
    if (!canvas || !canvas.getContext) return;
    o = o || {};
    const lk = LOOKS[id] ? id : 'lian';
    const info = ROSTER.find((r) => r.id === lk);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    let w, h, dpr;
    if (cw > 0 && ch > 0) { dpr = Math.min(2, root.devicePixelRatio || 1); w = cw; h = ch; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    else { dpr = 1; w = canvas.width || 120; h = canvas.height || 120; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // backdrop: deep gradient in the fighter's colour, an ink enso and a big faint glyph
    const c = info.colors;
    const gr = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    gr.addColorStop(0, shade(c.primary, -0.25)); gr.addColorStop(1, shade(c.primary, -0.8));
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 0.16; ctx.fillStyle = c.secondary;
    ctx.font = '700 ' + Math.round(h * 0.9) + 'px ' + FONT_CJK;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(PORTRAIT_GLYPH[lk], o.mirror ? w * 0.3 : w * 0.7, h * 0.52);
    ctx.globalAlpha = 0.5; ctx.strokeStyle = c.accent; ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.035);
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.4, -2.4, 3.0); ctx.stroke();
    ctx.restore();
    // fighter bust: head and shoulders, hands kept clear of the face
    const f = new Fighter(o.mirror ? 1 : 0);
    f.setLook(lk);
    const st = f.stance;
    sampleClip(f.clips.idle, 2000, f.pose);
    f.pose[HLX] = 8; f.pose[HLY] = 14; f.pose[HRX] = 6; f.pose[HRY] = 16; f.pose[HAND] = 0;
    f.pose[LEAN] = 0.04; f.pose[HEAD] = -0.04; f.pose[HY] = st.hy;
    f.pose[EX] = lk === 'bao' ? EXFIERCE : lk === 'mira' ? EXHAPPY : EXFOCUS;
    const r = f.rig;
    f.U = 1; f.rootX = 0; f.ground = 0; f.computeJoints();
    const top = f.J[J_HEAD + 1] - r.headR * 1.55, bot = f.J[J_NECK + 1] + r.torso * 0.5;
    const scale = h / (bot - top);
    const cx = f.J[J_HEAD] - r.headR * 0.15;
    f.U = scale; f.rootX = w / 2 - f.dir * cx * scale; f.ground = -top * scale; f.base = f.rootX; f.offset = 0;
    f.computeJoints();
    // settle the cloth chains
    for (let i = 0; i < 90; i++) {
      f.chains.forEach((chn) => {
        const a = f.anchor(chn.def);
        chn.step(f.rootX + f.dir * a[0] * f.U, f.ground + a[1] * f.U, 16.7, f.U, f.dir, i * 16.7);
      });
    }
    f.chains.forEach((chn) => { for (let j = 0; j < chn.def.n; j++) { chn.lx[j] = (chn.px[j] - f.rootX) / (f.dir * f.U); chn.ly[j] = (chn.py[j] - f.ground) / f.U; } });
    ctx.setTransform(dpr * f.dir * scale, 0, 0, dpr * scale, dpr * f.rootX, dpr * f.ground);
    drawFighterBody(ctx, f, true);
    // bottom fade so the bust sits in the frame
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fade = ctx.createLinearGradient(0, h * 0.78, 0, h);
    fade.addColorStop(0, rgba(shade(c.primary, -0.8), 0)); fade.addColorStop(1, rgba(shade(c.primary, -0.8), 0.9));
    ctx.fillStyle = fade; ctx.fillRect(0, h * 0.78, w, h * 0.22);
  }

  root.DuelFighters = {
    version: '1.0.0',
    ROSTER,
    TIMING,
    createArena,
    drawPortrait,
    timingFor, // additive: exact {impact,total} of resolve() for a tier and outcome
    get: (id) => ROSTER.find((r) => r.id === id) || null, // additive
  };
})(typeof window !== 'undefined' ? window : this);
