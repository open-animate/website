/* The home page's snowman: a character rigged in Open Animate, posed and drawn live by Open Animate's own engine
 * (oa_engine.js and .wasm, the app's C++ as WebAssembly: GPL-3.0-or-later, its source at
 * https://github.com/open-animate/open-animate) from rig.json.
 *
 *   <div class="shot rig" data-rig="path/to/snowman/"> a picture to show until it is ready </div>
 *
 * Where it can't be drawn live (no WebGL2, or no graphics card behind it) or is too slow, the light one: pictures of the
 * head turned each way, made beforehand (light.webp), the nearest one shown. No bones to move there.
 *
 * The head turns to the mouse anywhere on the page. A click on the frame (or its button) stops that and shows the bones
 * and the line that bends the mouth, to drag, until Done, Escape or a click elsewhere. Positions are the document's: (0, 0)
 * the middle of the frame, y up, the frame 2 tall. */
(() => {
  'use strict';
  const frame = document.querySelector('[data-rig]');
  if (!frame) return;
  const base = frame.dataset.rig;
  const SVG = 'http://www.w3.org/2000/svg';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const touch = matchMedia('(hover: none)');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  let engine = null, rig = null, canvas = null, overlay = null, resetButton = null, modeButton = null;
  const HEAD = [0, 0.25];          // what looks at the mouse
  const look = { x: 0, y: 0 };     // the head's controller, -1 to 1 each way, as shown
  const aim = { x: 0, y: 0 };      // and where it is going
  const bones = [];                // {layer, bone, kind, move: [x, y], turn, stretch}: what the visitor changed
  const warps = [];                // lines that bend a drawing, the mouth's: {layer, points: [{move: [x, y]}], line}
  let mouse = null, posing = false, drag = null, ticking = false, dirty = true, last = 0, seen = false;
  let light = null, watched = false;   // the light one: {info, sheet, ctx, shown}

  /* ---------- The engine ---------- */

  function caller(mod) {
    const call = mod.cwrap('oa_call', 'number', ['number']);
    return (message) => {
      const text = JSON.stringify(message);
      const size = mod.lengthBytesUTF8(text) + 1;
      const at = mod._malloc(size);
      try {
        mod.stringToUTF8(text, at, size);
        return JSON.parse(mod.UTF8ToString(call(at)));
      } finally {
        mod._free(at);
      }
    };
  }

  function script(src) {
    return new Promise((done, fail) => {
      const tag = document.createElement('script');
      tag.src = src;
      tag.onload = done;
      tag.onerror = fail;
      document.head.append(tag);
    });
  }

  async function start() {
    const pack = fetch(base + 'rig.json').then((r) => { if (!r.ok) throw new Error('rig.json'); return r.json(); });
    pack.catch(() => {});   // (told of below, once the engine is here)
    await script(base + 'oa_engine.js');
    const mod = await window.OAEngine({ locateFile: (f) => base + f });
    rig = await pack;
    const ask = caller(mod);
    canvas = document.createElement('canvas');
    canvas.id = 'rig-canvas';
    frame.append(canvas);
    const must = (a) => { if (!a || a.error || a.ok === false) throw new Error(a && a.error || 'engine'); return a; };
    must(ask({ t: 'gl', canvas: '#rig-canvas', keep: true }));
    for (const m of [...rig.brushes, ...rig.papers]) must(ask(m));
    must(ask({ t: 'view', shell: rig.shell, tree: rig.tree, layers: rig.layers, frame: 1 }));
    engine = ask;
    bonesFind();
    overlayMake();
    resize();
    if (!draw()) throw new Error('render');
    frame.classList.add('ready');
    canvas.addEventListener('webglcontextlost', toLight);
    watch();
    listen();
  }

  function watch() {
    if (watched) return;
    watched = true;
    new ResizeObserver(() => { resize(); wake(); }).observe(frame);
    new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; if (!seen) posingSet(false); wake(); }).observe(frame);
  }

  /* ---------- The light one ---------- */

  /* Whether a graphics card draws WebGL2 here: without one, the engine takes half a second a frame. */
  function drawsLive() {
    if (typeof WebAssembly !== 'object') return false;
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  }

  async function startLight() {
    if (calm.matches) return;   // (it would only look ahead, as the still picture does)
    const got = await fetch(base + 'light.json');
    if (!got.ok) throw new Error('light.json');
    const info = await got.json();
    const picture = new Image();
    await new Promise((done, fail) => { picture.onload = done; picture.onerror = fail; picture.src = base + 'light.webp'; });
    const sheet = window.createImageBitmap ? await createImageBitmap(picture) : picture;
    /* Over the still picture and placed as it is, only the part that moves drawn. */
    const still = frame.querySelector('.rig-still'), over = document.createElement('canvas');
    over.width = still.getAttribute('width');
    over.height = still.getAttribute('height');
    over.className = 'rig-still rig-light';
    over.setAttribute('aria-hidden', 'true');
    frame.append(over);
    light = { info, sheet, ctx: over.getContext('2d'), shown: null };
    resize();
    lookAtMouse();
    watch();
    if (!listening) listen();
    wake();
  }

  function drawLight() {
    const { places, at, size, cell, edge } = light.info;
    const i = Math.round((look.x + 1) / 2 * (places[0] - 1)), j = Math.round((1 - look.y) / 2 * (places[1] - 1));
    dirty = false;
    if (light.shown === i + j * places[0]) return;
    light.shown = i + j * places[0];
    light.ctx.drawImage(light.sheet, i * cell[0] + edge, j * cell[1] + edge, size[0], size[1], at[0], at[1], size[0], size[1]);
  }

  /* From the live one, too slow here or its graphics gone, for good. */
  function toLight() {
    if (!engine) return;
    posingSet(false);
    engine = null;
    frame.classList.remove('ready', 'used');
    for (const el of [canvas, overlay, ...frame.querySelectorAll('.rig-hint, .rig-buttons')]) el.remove();
    startLight().catch((e) => console.warn('Snowman:', e));
  }

  /* The time between frames as the head turns, the first few left out while the graphics warm up. Under 10 a second, it goes
   * to the light one, unless the visitor has moved something. */
  const paces = [];
  function paceTake(ms) {
    if (!engine || posing || changed()) return;
    paces.push(ms);
    if (paces.length < 8) return;
    const late = paces.splice(0).slice(3).sort((a, b) => a - b);
    if (late[2] > 100) toLight();
  }

  /* ---------- The rig ---------- */

  function bonesFind() {
    for (const id in rig.layers) {
      for (const bone of rig.layers[id].bones || []) {
        const kind = bone.type === 'CONTROLLER_2D' ? 'controller' : bone.type === 'PIN' ? 'pin' : 'bone';
        /* The nose moves about the face; an arm turns at its shoulder. */
        bones.push({ layer: id, bone, kind, moves: kind === 'pin' || id !== mainLayer(), move: [0, 0], turn: 0, stretch: 0 });
      }
      for (const m of rig.layers[id].modifiers || []) {
        const guide = m.type === 'CURVE_DEFORM' && m.show && rig.layers[m.layer];
        if (!guide || warps.some((w) => w.layer === String(m.layer))) continue;
        const warp = { layer: String(m.layer) }, { points, curves } = guide.drawing;
        warp.points = curves[0].points.map((on) => ({ kind: 'point', warp, on, point: points[on.point], moves: true, move: [0, 0] }));
        warp.line = { kind: 'line', warp, moves: true };
        warps.push(warp);
      }
    }
  }
  const mainLayer = () => String(rig.tree[0][0]);
  const controller = () => bones.find((b) => b.kind === 'controller');

  /* How far the controller goes each way: its actions' last keys. */
  function reach() {
    const c = controller().bone, k = c.position_keys_actions, a = c.controller_actions;
    const end = (name, i) => Math.abs((k[a[name]] || [{ value: [0.3681212, 0.3322313] }]).at(-1).value[i]);
    return { x: end('LEFT', 0), y: end('UP', 1) };
  }

  /* What the controller's actions add to something keyed in them: straight from nothing to their last key. */
  function added(keys) {
    const actions = controller().bone.controller_actions, sum = [0, 0];
    for (const [way, amount] of [['RIGHT', look.x], ['LEFT', -look.x], ['UP', look.y], ['DOWN', -look.y]]) {
      const list = keys && keys[actions[way]];
      if (!list || amount <= 0) continue;
      sum[0] += list.at(-1).value[0] * amount;
      sum[1] += list.at(-1).value[1] * amount;
    }
    return sum;
  }

  /* A warp line now: each point's place and its handles as [angle, length], and what the visitor's moves turned and
   * lengthened them by. The middle's handles turn with the line's two ends. An end's turns with the way to its neighbour,
   * and bows as much more or less as the line does, so a smile pulled up in the middle is a clean frown. */
  function warpOf(w) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], n = w.points.length - 1;
    const turned = (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);   // from a to b
    const was = w.points.map((p) => { const a = added(p.point.pos_keys_actions); return [p.point.pos[0] + a[0], p.point.pos[1] + a[1]]; });
    const now = was.map((p, i) => [p[0] + w.points[i].move[0], p[1] + w.points[i].move[1]]);
    const rest = w.points.map((p) => p.point.pos);
    const long = (v) => Math.max(1e-6, Math.hypot(v[0], v[1]));
    const way = (all, i, side) => side === 'in' ? sub(all[i - 1], all[i]) : sub(all[i + 1], all[i]);
    const across = (all, i) => sub(all[Math.min(n, i + 1)], all[Math.max(0, i - 1)]);
    return w.points.map((p, i) => {
      const out = { at: now[i] };
      for (const side of ['in', 'out']) {
        const h = p.on['handle_' + side], length = Math.hypot(h[0], h[1]);
        if (length < 1e-6) continue;
        const a = added(p.on[`handle_${side}_keys_actions`]);
        const end = i === 0 || i === n, from = end ? way(was, i, side) : across(was, i), to = end ? way(now, i, side) : across(now, i);
        let turn = turned(from, to);
        if (end) {
          const ends = (all) => i ? sub(all[0], all[n]) : sub(all[n], all[0]);
          const bow = (all) => turned(ends(all), way(all, i, side));
          const share = turned(way(rest, i, side), h) / (bow(rest) || 1);
          turn += clamp(share, 0, 1) * (bow(now) - bow(was));
        }
        const posed = length + a[1], change = posed * (clamp(long(to) / long(from), 0.2, 4) - 1);
        out[side] = { angle: Math.atan2(h[1], h[0]) + a[0] + turn, length: posed + change, key: [turn, change] };
      }
      return out;
    });
  }

  /* A bone's place now: at rest, with what the controller's actions add (straight from nothing to their last key), and
   * what the visitor changed. Its own directions are turned as it is at rest. */
  function placeOf(b) {
    const at = b.bone.setup_position || b.bone.position;
    const more = b.kind === 'controller' ? [0, 0] : added(b.bone.position_keys_actions);
    const x = b.move[0] + more[0], y = b.move[1] + more[1];
    const r = b.bone.setup_angle, c = Math.cos(r), s = Math.sin(r);
    return b.kind === 'controller' ? [at[0], at[1]] : [at[0] + x * c - y * s, at[1] + x * s + y * c];
  }

  /* How a bone stands now: [its angle, its length's scale], the controller's part looked up in what the engine gave across its
   * box beforehand. */
  function standOf(b) {
    const list = rig.turns.bones[b.layer + '/' + b.bone.id];
    let angle = b.bone.setup_angle, scale = 1;
    if (list) {
      const { x: xs, y: ys } = rig.turns;
      const step = (all, v) => {
        let i = 0;
        while (i < all.length - 2 && all[i + 1] <= v) i++;
        return [i, clamp((v - all[i]) / (all[i + 1] - all[i]), 0, 1)];
      };
      const [i, fx] = step(xs, look.x), [j, fy] = step(ys, look.y);
      const at = (a, c) => list[(j + c) * xs.length + i + a];
      const mix = (k) => (at(0, 0)[k] * (1 - fx) + at(1, 0)[k] * fx) * (1 - fy) + (at(0, 1)[k] * (1 - fx) + at(1, 1)[k] * fx) * fy;
      angle = mix(0);
      scale = mix(1);
    }
    return [angle + b.turn, scale + b.stretch];
  }

  /* The pose as keys on the frame shown, given to the engine: only the bone layers and warp lines go. */
  function pose() {
    const layers = {}, r = reach();
    const keyed = (value, none) => [{ frame: 0, value: none, interp: 'LINEAR' }, { frame: 1, value, interp: 'LINEAR' }];
    for (const b of bones) {
      const key = (name, value, none) => { b.bone[name] = keyed(value, none); };
      if (b.kind === 'controller') key('position_keys', [look.x * r.x, look.y * r.y], [0, 0]);
      else if (b.moves) key('position_keys', b.move, [0, 0]);
      if (b.kind === 'bone') {
        key('angle_keys', b.turn, 0);
        key('scale_keys', [1, 1 + b.stretch], [1, 1]);
      }
      layers[b.layer] = rig.layers[b.layer];
    }
    for (const w of warps) {
      warpOf(w).forEach((now, i) => {
        const { point, on, move } = w.points[i];
        point.pos_keys = keyed(move, [0, 0]);
        for (const side of ['in', 'out']) if (now[side]) on[`handle_${side}_keys`] = keyed(now[side].key, [0, 0]);
      });
      layers[w.layer] = rig.layers[w.layer];
    }
    return engine({ t: 'view', tree: rig.tree, layers, frame: 1 });
  }

  /* ---------- Drawing ---------- */

  let box = { w: 1, h: 1, scale: 1, at: [0, 0] };
  const PHONE = matchMedia('(max-width: 760px)');

  function resize() {
    const w = frame.clientWidth, h = frame.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    /* On a phone, closer in: 2.1 across, centred between the snowman and its controller (snowman.css places the still
     * picture the same). */
    box = PHONE.matches ? { w, h, scale: w / 2.1, at: [0.22, -0.09] } : { w, h, scale: Math.max(h / 2, w / (32 / 9)), at: [0, 0] };
    dirty = true;
    if (!engine) return;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    overlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  const toFrame = ([x, y]) => [box.w / 2 + (x - box.at[0]) * box.scale, box.h / 2 - (y - box.at[1]) * box.scale];
  const fromFrame = ([x, y]) => [(x - box.w / 2) / box.scale + box.at[0], (box.h / 2 - y) / box.scale + box.at[1]];

  function draw() {
    pose();
    const k = canvas.width / box.w, [ox, oy] = toFrame([0, 0]);
    const a = engine({ t: 'render', w: canvas.width, h: canvas.height, guides: false, samples: 8,
                       to_pixels: [box.scale * k, 0, 0, box.scale * k, ox * k, canvas.height - oy * k] });
    dirty = a.complete === false;
    overlayPlace();
    return a.ok;
  }

  function overlayMake() {
    overlay = document.createElementNS(SVG, 'svg');
    overlay.classList.add('rig-bones');
    overlay.setAttribute('aria-hidden', 'true');
    const part = (parent, name, cls) => {
      const el = document.createElementNS(SVG, name);
      if (cls) el.setAttribute('class', cls);
      parent.append(el);
      return el;
    };
    for (const b of bones) {
      const g = b.el = part(overlay, 'g', 'rig-bone');
      if (b.kind === 'controller') {
        b.box = part(g, 'rect', 'rig-box');
        b.cross = part(g, 'path', 'rig-cross');
      }
      b.hit = part(g, 'path', 'rig-hit');
      b.shape = part(g, 'path', 'rig-shape');
      b.dots = part(g, 'path', 'rig-dots');
      if (b.kind === 'bone') {
        const end = part(g, 'g', 'rig-end');
        b.tipHit = part(end, 'path', 'rig-tip-hit');
        b.tip = part(end, 'path', 'rig-tip');
      }
      g.addEventListener('pointerdown', (e) => grab(e, b));
    }
    for (const w of warps) {
      const g = w.line.el = part(overlay, 'g', 'rig-warp');
      w.line.hit = part(g, 'path', 'rig-hit');
      w.line.shape = part(g, 'path', 'rig-line');
      g.addEventListener('pointerdown', (e) => grab(e, w.line));
      for (const p of w.points) {
        p.el = part(overlay, 'g', 'rig-warp');
        p.hit = part(p.el, 'path', 'rig-tip-hit');
        p.shape = part(p.el, 'path', 'rig-point');
        p.el.addEventListener('pointerdown', (e) => grab(e, p));
      }
    }
    frame.append(overlay);
    const hint = document.createElement('p');
    hint.className = 'rig-hint';
    hint.textContent = 'Drag the bones and the mouth. Drag a tip to stretch a bone.';
    frame.append(hint);
    const buttons = document.createElement('div');
    buttons.className = 'rig-buttons';
    const button = (text, does) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = text;
      el.addEventListener('click', (e) => { e.stopPropagation(); does(); });
      buttons.append(el);
      return el;
    };
    modeButton = button('Move the bones', () => posingSet(!posing));
    resetButton = button('Reset pose', reset);
    resetButton.hidden = true;
    frame.append(buttons);
  }

  const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

  function overlayPlace() {
    const small = PHONE.matches ? 0.65 : 1;
    for (const b of bones) {
      let [x, y] = toFrame(placeOf(b));
      if (b.kind === 'controller') {
        const r = reach(), w = r.x * box.scale, h = r.y * box.scale;
        for (const [k, v] of Object.entries({ x: x - w, y: y - h, width: 2 * w, height: 2 * h })) b.box.setAttribute(k, v);
        b.cross.setAttribute('d', `M${x - w} ${y}H${x + w}M${x} ${y - h}V${y + h}`);
        x += look.x * w;
        y -= look.y * h;
      }
      if (b.kind !== 'bone') {
        const r = (b.kind === 'pin' ? 9 : 11) * small;
        b.hit.setAttribute('d', circle(x, y, r + (touch.matches ? 10 : 7)));
        b.shape.setAttribute('d', circle(x, y, r));
        b.dots.setAttribute('d', circle(x, y, r * 0.3));
        continue;
      }
      const [a, scale] = standOf(b), len = b.bone.length * scale * box.scale;
      const dx = Math.cos(a), dy = -Math.sin(a), w = clamp(len * 0.1, 5, 10) * small;
      const tx = x + dx * len, ty = y + dy * len, mx = x + dx * len * 0.18, my = y + dy * len * 0.18;
      b.shape.setAttribute('d', `M${x} ${y}L${mx - dy * w} ${my + dx * w}L${tx} ${ty}L${mx + dy * w} ${my - dx * w}z`);
      b.hit.setAttribute('d', `M${x} ${y}L${tx} ${ty}`);
      b.dots.setAttribute('d', circle(x, y, 4.5 * small));
      b.tip.setAttribute('d', circle(tx, ty, 6 * small));
      b.tipHit.setAttribute('d', circle(tx, ty, touch.matches ? 16 : 13));
    }
    for (const w of warps) {
      const now = warpOf(w);
      const tip = (i, side) => {
        const h = now[i][side] || { angle: 0, length: 0 }, [x, y] = now[i].at;
        return toFrame([x + Math.cos(h.angle) * h.length, y + Math.sin(h.angle) * h.length]);
      };
      let d = 'M' + toFrame(now[0].at);
      for (let i = 1; i < now.length; i++) d += `C${tip(i - 1, 'out')} ${tip(i, 'in')} ${toFrame(now[i].at)}`;
      w.line.shape.setAttribute('d', d);
      w.line.hit.setAttribute('d', d);
      w.points.forEach((p, i) => {
        const [x, y] = toFrame(now[i].at);
        p.shape.setAttribute('d', circle(x, y, 7 * small));
        p.hit.setAttribute('d', circle(x, y, touch.matches ? 15 : 13));
      });
    }
  }

  /* ---------- Moving ---------- */

  function wake() {
    if (ticking || !(engine || light) || !seen) return;
    ticking = true;
    last = 0;
    requestAnimationFrame(tick);
  }

  function tick(now) {
    if (last) paceTake(now - last);
    const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 1 / 60;
    last = now;
    if (!engine && !light) {
      ticking = false;
      return;
    }
    /* The head eases to where it is going; dragged, it keeps up with the pointer. */
    const ease = 1 - Math.exp(-dt * (drag ? 40 : 9));
    const dx = aim.x - look.x, dy = aim.y - look.y;
    const moving = Math.hypot(dx, dy) > 0.002;
    if (moving) {
      look.x += dx * ease;
      look.y += dy * ease;
      dirty = true;
    }
    if (dirty) (engine ? draw : drawLight)();
    if ((moving || dirty) && seen) requestAnimationFrame(tick);
    else ticking = false;
  }

  /* Turned to the mouse: further off, turned further. */
  function lookAtMouse() {
    if (!mouse || posing || calm.matches) return;
    const r = frame.getBoundingClientRect(), [hx, hy] = toFrame(HEAD);
    const x = mouse[0] - r.left - hx, y = r.top + hy - mouse[1], far = Math.hypot(x, y);
    if (far < 1) return;
    const turn = Math.tanh(far / (0.55 * box.h));
    aim.x = clamp(x / far * turn * 1.15, -1, 1);
    aim.y = clamp(y / far * turn * 1.15, -1, 1);
    wake();
  }

  /* Clicked, the frame is posed: the head stays as it is and the bones show, to drag. Until Done, Escape, a click
   * outside it or the page scrolled past it. */
  function posingSet(now) {
    if (now === posing || !engine) return;
    posing = now;
    frame.classList.toggle('posing', now);
    modeButton.textContent = now ? 'Done' : 'Move the bones';
    resetButton.hidden = !now || !changed();
    if (now) {
      aim.x = look.x;
      aim.y = look.y;
    } else {
      if (drag) drop();
      lookAtMouse();
    }
  }

  function grab(e, b) {
    if (e.button) return;
    e.preventDefault();
    b.el.setPointerCapture(e.pointerId);
    b.el.classList.add('held');
    frame.classList.add('used');
    const at = pointer(e);
    if (b.warp) {
      drag = { b, id: e.pointerId, at, moved: (b.kind === 'line' ? b.warp.points : [b]).map((p) => [p, p.move.slice()]) };
      return;
    }
    const place = placeOf(b);
    /* Its tip turns and stretches it. A bone that moves about turns by its far half. */
    const tip = b.kind === 'bone' && e.target.closest('.rig-end') !== null;
    const reached = Math.hypot(at[0] - place[0], at[1] - place[1]), scale = b.kind === 'bone' ? standOf(b)[1] : 1;
    const far = tip || reached > b.bone.length * scale / 2;
    drag = { b, tip, off: b.bone.length * scale - reached, id: e.pointerId, at, place, moves: b.moves && !(b.kind === 'bone' && far), look: [look.x, look.y], move: b.move.slice(), turn: b.turn,
             angle: Math.atan2(at[1] - place[1], at[0] - place[0]) };
  }

  function pointer(e) {
    const r = frame.getBoundingClientRect();
    return fromFrame([e.clientX - r.left - frame.clientLeft, e.clientY - r.top - frame.clientTop]);
  }

  function dragTo(e) {
    const { b, at, place } = drag, now = pointer(e), d = [now[0] - at[0], now[1] - at[1]];
    if (b.warp) {
      for (const [p, was] of drag.moved) p.move = [was[0] + d[0], was[1] + d[1]];
    } else if (b.kind === 'controller') {
      const r = reach();
      aim.x = clamp(drag.look[0] + d[0] / r.x, -1, 1);
      aim.y = clamp(drag.look[1] + d[1] / r.y, -1, 1);
    } else if (drag.moves) {
      const c = Math.cos(b.bone.setup_angle), s = Math.sin(b.bone.setup_angle);
      b.move = [drag.move[0] + d[0] * c + d[1] * s, drag.move[1] - d[0] * s + d[1] * c];
    } else {
      const turned = Math.atan2(now[1] - place[1], now[0] - place[0]) - drag.angle;
      /* The short way round from the last place, so it can go past half a turn. */
      b.turn += Math.atan2(Math.sin(drag.turn + turned - b.turn), Math.cos(drag.turn + turned - b.turn));
      if (drag.tip) {
        const long = Math.hypot(now[0] - place[0], now[1] - place[1]) + drag.off;
        b.stretch += clamp(long / b.bone.length, 0.25, 2.5) - standOf(b)[1];
      }
    }
    resetButton.hidden = !changed();
    dirty = true;
    wake();
  }

  const changed = () => bones.some((b) => b.turn || b.stretch || b.move[0] || b.move[1])
    || warps.some((w) => w.points.some((p) => p.move[0] || p.move[1]));

  function drop() {
    if (!drag) return;
    drag.b.el.classList.remove('held');
    drag = null;
  }

  function reset() {
    for (const b of bones) { b.move = [0, 0]; b.turn = b.stretch = 0; }
    for (const w of warps) for (const p of w.points) p.move = [0, 0];
    aim.x = aim.y = 0;
    resetButton.hidden = true;
    dirty = true;
    wake();
  }

  let listening = false;
  function listen() {
    listening = true;
    addEventListener('pointermove', (e) => {
      if (drag) {
        if (e.pointerId !== drag.id) return;
        mouse = [e.clientX, e.clientY];
        dragTo(e);
        return;
      }
      mouse = [e.clientX, e.clientY];
      lookAtMouse();
    }, { passive: true });
    frame.addEventListener('click', () => posingSet(true));
    addEventListener('keydown', (e) => { if (e.key === 'Escape') posingSet(false); });
    addEventListener('pointerdown', (e) => {
      if (drag) return;
      mouse = [e.clientX, e.clientY];
      if (!frame.contains(e.target)) posingSet(false);
      lookAtMouse();
    }, { passive: true });
    for (const t of ['pointerup', 'pointercancel']) {
      addEventListener(t, (e) => { if (drag && e.pointerId === drag.id) drop(); });
    }
    /* The page scrolled under a still mouse. */
    addEventListener('scroll', () => {
      if (!touch.matches) lookAtMouse();
    }, { passive: true });
  }

  async function begin() {
    try {
      if (drawsLive()) return await start();
    } catch (e) {
      console.warn('Snowman:', e);
      engine = null;
      frame.classList.remove('ready');
      if (canvas) canvas.remove();
      if (overlay) for (const el of [overlay, ...frame.querySelectorAll('.rig-hint, .rig-buttons')]) el.remove();
    }
    /* Failing that too, the still picture stays. */
    await startLight().catch((e) => console.warn('Snowman:', e));
  }
  /* Once the page itself has loaded, as the frame comes near. */
  const near = new IntersectionObserver((e) => {
    if (!e.some((x) => x.isIntersecting)) return;
    near.disconnect();
    if (document.readyState === 'complete') begin();
    else addEventListener('load', begin, { once: true });
  }, { rootMargin: '400px' });
  near.observe(frame);
})();
