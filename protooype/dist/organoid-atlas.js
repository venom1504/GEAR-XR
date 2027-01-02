import * as THREE from 'three';
import { OrbitControls } from './assets/OrbitControls.js';
import {
  BIN,
  cellCentre,
  expectedSoon,
  momentInputs,
  momentRates,
  prepareMoment,
  toRate,
  unpackDay,
  weekInputs,
  weekValue,
} from './organoid-net.js?v=1';
import { drawNetwork } from './organoid-network-view.js?v=1';

const ASSETS = 'assets/organoid/';
const RECORDED = new THREE.Color('#ffb347');
const PREDICTED = new THREE.Color('#58b4ff');
const MATCH = new THREE.Color('#ffffff');
const REST = new THREE.Color('#4a4a4a');
const SLOWDOWN = 10;
const SOON = 5; // 10 ms bins, so "the next 50 ms"
const EARLY = [28, 31, 35];

const markup = `
<div class="org-head">
  <div><p class="org-kicker">Mouse · dorsal forebrain organoids · early prototype</p>
  <h1 id="organoidTitle" tabindex="-1">Brain Organoids</h1></div>
  <label class="org-pick">Organoid<select id="orgSelect"></select></label>
</div>
<div class="org-tabs" role="group" aria-label="What to forecast">
  <button data-org-task="moments" aria-pressed="true"><b>Next moments</b><span>Where activity goes next</span></button>
  <button data-org-task="weeks" aria-pressed="false"><b>Weeks ahead</b><span>A later map from an early day</span></button>
</div>
<div class="org-body">
<div class="org-stage">
  <div id="orgScene" aria-label="3D view of the recording chip and organoid. Drag to rotate, tap an electrode or patch to inspect it."></div>
  <p id="orgBadge" aria-live="polite"></p>
  <p id="orgScale">Chip 3.85 × 2.1 mm</p>
  <p id="orgLoading" role="status">Loading recordings…</p>
</div>
<div class="org-controls">
  <div class="org-modes" role="group" aria-label="Recorded, predicted or compared">
    <button data-org-mode="recorded" aria-pressed="true"><i class="rec"></i>Recorded</button>
    <button data-org-mode="predicted" aria-pressed="false"><i class="pre"></i>Predicted</button>
    <button data-org-mode="compare" aria-pressed="false"><i class="both"></i>Compare</button>
  </div>
  <p id="orgReadout" aria-live="off"></p>
  <div id="orgMomentControls">
    <div class="org-row"><button id="orgPlay" class="org-main">Pause</button>
      <input id="orgTime" type="range" min="50" max="579" value="50" aria-label="Time in the recording" /><output id="orgTimeOut"></output></div>
    <p class="org-label">Recording day</p><div id="orgDays" class="org-days"></div>
  </div>
  <div id="orgWeekControls" hidden>
    <p class="org-label">Known: what was recorded on</p><div id="orgFrom" class="org-days"></div>
    <p class="org-label">Forecast for</p><div id="orgTo" class="org-days"></div>
  </div>
  <div class="org-toggles">
    <label><input type="checkbox" id="orgShell" checked /> Organoid shape (illustrative)</label>
    <label id="orgLinksWrap"><input type="checkbox" id="orgLinks" checked /> Synchronous pairs</label>
  </div>
</div>
</div>
<section class="org-net"><h2>Inside the network</h2><p id="orgNetText"></p>
  <canvas id="orgNet" role="img" aria-label="Diagram of the trained network with its current values"></canvas></section>
<section class="org-score"><h2>Does it work?</h2><div id="orgScore"></div></section>
<section class="org-notes"><h2>What you are looking at</h2><div id="orgNotes"></div></section>`;

const $ = (id) => document.getElementById(id);
let root, renderer, scene, camera, controls, columns, arcs, shell, marker, observer;
let results, nets, organoid, day, prepared, frame;
let active = false;
let started;
const state = {
  task: 'moments',
  mode: 'recorded',
  day: 0,
  from: 0,
  to: 0,
  bin: 50,
  play: true,
  pick: 0,
};
const cache = new Map();
const M = new THREE.Matrix4();
const C = new THREE.Color();
const toScene = (x, y) => [x / 1000 - 1.925, y / 1000 - 1.05];

async function json(name) {
  const r = await fetch(ASSETS + name);
  if (!r.ok) throw Error(`Organoid data unavailable (${r.status})`);
  return r.json();
}

function buildScene() {
  const box = $('orgScene');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  box.append(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 1, 0.01, 60);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 1;
  controls.maxDistance = 14;
  scene.add(new THREE.HemisphereLight('#ffffff', '#404040', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(4.15, 0.08, 2.4),
    new THREE.MeshStandardMaterial({ color: '#171717', roughness: 0.7, metalness: 0.3 }),
  );
  plate.position.y = -0.045;
  scene.add(plate);
  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(3.85, 0.001, 2.1)),
    new THREE.LineBasicMaterial({ color: '#6b6b6b' }),
  );
  scene.add(edge);
  shell = makeShell();
  scene.add(shell);
  marker = new THREE.Mesh(
    new THREE.RingGeometry(0.05, 0.065, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }),
  );
  marker.renderOrder = 5;
  scene.add(marker);
  let down;
  renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) pickAt(e);
  });
  observer = new ResizeObserver(resize);
  observer.observe(box);
  resize(true);
}

function resize(first) {
  const box = $('orgScene');
  const w = box.clientWidth;
  const h = box.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (first === true || !camera.userData.placed) {
    const reach = Math.max(5.1, 6.1 / Math.min(1.5, camera.aspect));
    camera.position.set(0.12 * reach, 0.68 * reach, 0.74 * reach);
    controls.target.set(0, 0.3, 0.1);
    camera.userData.placed = true;
  }
}

// A lumpy dome for orientation only. No scan of these organoids is public.
function makeShell() {
  const g = new THREE.SphereGeometry(1, 96, 64);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const bump =
      1 +
      0.035 * Math.sin(5 * x + 1.3) * Math.cos(4 * z) +
      0.03 * Math.sin(7 * z + 3 * y) +
      0.02 * Math.cos(9 * y + 4 * x);
    p.setXYZ(i, 2.0 * x * bump, y < 0 ? 0.02 * y : 1.35 * y * bump, 1.32 * z * bump);
  }
  g.computeVertexNormals();
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { tint: { value: new THREE.Color('#e8cfc4') } },
    vertexShader: `varying vec3 n; varying vec3 v;
      void main(){ vec4 q = modelViewMatrix * vec4(position,1.); n = normalize(normalMatrix*normal); v = normalize(-q.xyz); gl_Position = projectionMatrix*q; }`,
    fragmentShader: `varying vec3 n; varying vec3 v; uniform vec3 tint;
      void main(){ float f = pow(1.-abs(dot(n,v)), 2.2); gl_FragColor = vec4(tint, .035 + .42*f); }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = 3;
  return mesh;
}

function clear(object) {
  if (!object) return;
  scene.remove(object);
  object.geometry.dispose();
  object.material.dispose();
}

function makeColumns(count, width) {
  clear(columns);
  const g = new THREE.BoxGeometry(width, 1, width).translate(0, 0.5, 0);
  columns = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.6 }), count);
  columns.frustumCulled = false;
  for (let i = 0; i < count; i++) columns.setColorAt(i, REST);
  scene.add(columns);
}

function setColumn(i, x, z, height, color) {
  M.makeScale(1, Math.max(0.006, height), 1).setPosition(x, 0, z);
  columns.setMatrixAt(i, M);
  columns.setColorAt(i, color);
}

function makeArcs() {
  clear(arcs);
  arcs = undefined;
  const list = day.links;
  if (!list.length) return;
  const STEPS = 16;
  const position = [];
  for (const [a, b] of list) {
    const [ax, az] = toScene(day.x[a], day.y[a]);
    const [bx, bz] = toScene(day.x[b], day.y[b]);
    const lift = 0.1 + 0.35 * Math.hypot(ax - bx, az - bz);
    const at = (t) => [ax + (bx - ax) * t, 0.03 + 4 * lift * t * (1 - t), az + (bz - az) * t];
    for (let s = 0; s < STEPS; s++) position.push(...at(s / STEPS), ...at((s + 1) / STEPS));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(new Float32Array(position.length).fill(0.16), 3),
  );
  arcs = new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  arcs.userData.steps = STEPS;
  arcs.visible = $('orgLinks').checked;
  scene.add(arcs);
}

async function loadOrganoid(id) {
  $('orgLoading').hidden = false;
  if (!cache.has(id)) cache.set(id, json(`organoid-${id}.json`));
  const next = await cache.get(id);
  organoid = next;
  const days = organoid.days;
  state.day = Math.min(state.day, days.length - 1);
  state.from = days.findLastIndex((d) => EARLY.includes(d.day));
  state.to = days.length - 1;
  $('orgLoading').hidden = true;
  dayButtons();
  refresh();
}

function dayButtons() {
  const fill = (id, test, key) => {
    $(id).replaceChildren(
      ...organoid.days.flatMap((d, i) => {
        if (!test(d.day)) return [];
        const b = document.createElement('button');
        b.textContent = d.day;
        b.setAttribute('aria-label', `Day ${d.day}`);
        b.setAttribute('aria-pressed', String(state[key] === i));
        b.onclick = () => {
          state[key] = i;
          dayButtons();
          refresh();
        };
        return [b];
      }),
    );
  };
  fill('orgDays', () => true, 'day');
  fill('orgFrom', (d) => EARLY.includes(d), 'from');
  fill('orgTo', (d) => d >= 42, 'to');
}

function refresh() {
  if (!organoid) return;
  root.dataset.task = state.task;
  $('orgMomentControls').hidden = state.task !== 'moments';
  $('orgWeekControls').hidden = state.task !== 'weeks';

  clear(arcs);
  arcs = undefined;
  if (state.task === 'moments') {
    day = unpackDay(organoid.days[state.day], organoid.clip);
    prepared = prepareMoment(day);
    makeColumns(day.x.length, 0.026);
    makeArcs();
    state.pick = day.active.reduce(
      (best, i, k) => (day.base[i] > day.base[day.active[best]] ? k : best),
      0,
    );
    day.glow = new Float32Array(day.x.length);
    frame = undefined;
  } else buildWeeks();
  $('orgNetText').textContent =
    state.task === 'moments'
      ? 'This is the trained network working on the ringed electrode right now. It reads the last half second around that electrode and estimates how fast it will fire over the next 200 ms. Tap another electrode to see it think about that one.'
      : 'This is the trained network working on the ringed patch. It reads eight facts from the early recording and estimates the firing rate on the later day. Tap another patch to inspect it.';
  scores();
  badge();
  draw(true);
}

function badge() {
  $('orgLinksWrap').hidden = state.task !== 'moments' || state.mode !== 'recorded';
  const text = {
    recorded: 'Recorded data',
    predicted: 'Network prediction',
    compare: 'Predicted and recorded',
  };
  $('orgBadge').textContent = text[state.mode];
  $('orgBadge').dataset.mode = state.mode;
  root
    .querySelectorAll('[data-org-mode]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.orgMode === state.mode)));
  root
    .querySelectorAll('[data-org-task]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.orgTask === state.task)));
}

// ---------- next moments ----------
function computeMoment() {
  const inputs = momentInputs(day, prepared, state.bin);
  const made = inputs.map((v, k) => momentRates(nets.moments, v, day.base[day.active[k]]));
  const soon = made.map((m) => expectedSoon(m.rates));
  const fired = day.active.map((i) => day.counts[i][state.bin + SOON] - day.counts[i][state.bin]);
  const many = fired.filter((v) => v > 0).length;
  const top = (score) =>
    new Set(
      score
        .map((v, k) => [v, k])
        .sort((a, b) => b[0] - a[0])
        .slice(0, many)
        .map((v) => v[1]),
    );
  const guess = top(soon);
  const plain = top(day.active.map((i) => day.base[i]));
  const hits = (set) => [...set].filter((k) => fired[k] > 0).length;
  return { inputs, made, soon, fired, many, guess, hit: hits(guess), plainHit: hits(plain) };
}

function drawMoment() {
  if (!frame || frame.bin !== state.bin) frame = { ...computeMoment(), bin: state.bin };
  const slot = new Map(day.active.map((i, k) => [i, k]));
  for (let i = 0; i < day.x.length; i++) {
    const [x, z] = toScene(day.x[i], day.y[i]);
    const k = slot.get(i);
    let h = 0;
    C.copy(REST);
    if (state.mode === 'recorded') {
      const now = day.counts[i][state.bin + 1] - day.counts[i][state.bin];
      const before = day.counts[i][state.bin] - day.counts[i][Math.max(0, state.bin - 6)];
      const g = Math.min(1, now + before * 0.35);
      h = g * 0.42;
      C.lerp(RECORDED, g);
    } else if (k !== undefined && state.mode === 'predicted') {
      const p = 1 - Math.exp(-frame.soon[k]);
      h = p * 0.9;
      C.lerp(PREDICTED, Math.min(1, p * 2.2));
    } else if (k !== undefined) {
      const said = frame.guess.has(k);
      const did = frame.fired[k] > 0;
      h = said || did ? 0.36 : 0;
      if (said && did) C.copy(MATCH);
      else if (said) C.copy(PREDICTED);
      else if (did) C.copy(RECORDED);
    }
    setColumn(i, x, z, h, C);
  }
  // Linked pairs come from the recording, so they are never drawn over a prediction.
  if (arcs) arcs.visible = state.mode === 'recorded' && $('orgLinks').checked;
  if (arcs?.visible) {
    const color = arcs.geometry.attributes.color;
    const each = arcs.userData.steps * 2;
    day.links.forEach(([a, b], n) => {
      const s = state.bin;
      const lead = day.counts[a][s] - day.counts[a][Math.max(0, s - 3)];
      const follow = day.counts[b][s + 1] - day.counts[b][Math.max(0, s - 2)];
      const on = lead && follow && state.mode === 'recorded';
      for (let q = 0; q < each; q++) {
        const w = on ? 0.35 + (0.65 * q) / each : 0.045;
        color.setXYZ(n * each + q, w, on ? w * 0.72 : w, on ? w * 0.3 : w);
      }
    });
    color.needsUpdate = true;
  }
  const i = day.active[state.pick];
  const [x, z] = toScene(day.x[i], day.y[i]);
  marker.position.set(x, 0.012, z);
  $('orgTime').value = state.bin;
  $('orgTimeOut').textContent = (state.bin * BIN).toFixed(2) + ' s';
  const total = `${day.x.length} electrodes`;
  $('orgReadout').textContent =
    state.mode === 'recorded'
      ? `Real spikes from ${total}, slowed ${SLOWDOWN}×. Arcs light up when a linked pair fires in order.`
      : state.mode === 'predicted'
        ? `Column height is the network’s chance that each electrode fires in the next 50 ms.`
        : frame.many
          ? `Next 50 ms: ${frame.many} electrodes fire. Network picked ${frame.hit} of them; always picking the usual busiest gets ${frame.plainHit}.`
          : 'Next 50 ms: no active electrode fires.';
  drawNetwork($('orgNet'), {
    kind: 'moments',
    net: nets.moments,
    layers: frame.made[state.pick].layers,
    outputs: frame.made[state.pick].rates,
  });
}

// ---------- weeks ahead ----------
function buildWeeks() {
  const source = organoid.days[state.from];
  const target = organoid.days[state.to];
  const inputs = weekInputs(source, target.day);
  const truth = new Map(target.cells.map((c, i) => [c, target.values[i]]));
  const made = inputs.map((v) => weekValue(nets.weeks, v));
  const predicted = new Map(source.cells.map((c, i) => [c, made[i].value]));
  const both = source.cells.filter((c) => truth.has(c));
  const err = (f) => both.reduce((s, c) => s + Math.abs(f(c) - truth.get(c)), 0) / both.length;
  const early = new Map(source.cells.map((c, i) => [c, source.values[i]]));
  frame = {
    source,
    target,
    inputs,
    made,
    truth,
    predicted,
    both,
    error: err((c) => predicted.get(c)),
    same: err((c) => early.get(c)),
  };
  frame.cells = [...new Set([...source.cells, ...target.cells])];
  frame.height = new Float32Array(frame.cells.length);
  makeColumns(frame.cells.length, 0.15);
  state.pick = made.reduce((best, m, i) => (m.value > made[best].value ? i : best), 0);
}

function drawWeeks() {
  const { source, target, truth, predicted } = frame;
  let moving = false;
  const scale = (v) => 0.5 * Math.log10(1 + 6 * toRate(v));
  frame.cells.forEach((cell, i) => {
    const [cx, cy] = cellCentre(cell);
    const [x, z] = toScene(cx, cy);
    const t = truth.get(cell);
    const p = predicted.get(cell);
    let h = 0;
    C.copy(REST);
    if (state.mode === 'recorded' && t !== undefined) {
      h = scale(t);
      C.lerp(RECORDED, Math.min(1, 0.15 + h));
    } else if (state.mode === 'predicted' && p !== undefined) {
      h = scale(p);
      C.lerp(PREDICTED, Math.min(1, 0.15 + h));
    } else if (state.mode === 'compare' && t !== undefined && p !== undefined) {
      const d = p - t;
      h = scale(t);
      C.copy(MATCH).lerp(d > 0 ? PREDICTED : RECORDED, Math.min(1, Math.abs(d) * 1.4));
    }
    const now = frame.height[i] + (h - frame.height[i]) * 0.16;
    if (Math.abs(now - h) > 0.002) moving = true;
    frame.height[i] = now;
    setColumn(i, x, z, now, C);
  });
  const [x, z] = toScene(...cellCentre(source.cells[state.pick]));
  marker.position.set(x, 0.012, z);
  const away = target.day - source.day;
  $('orgReadout').textContent =
    state.mode === 'recorded'
      ? `What was really recorded on day ${target.day}. Taller patches fire more.`
      : state.mode === 'predicted'
        ? `The network’s map for day ${target.day}, made only from day ${source.day}: ${away} days ahead.`
        : `White patches match. Blue: predicted too high. Orange: too low. Typical miss ${(10 ** frame.error).toFixed(1)}× here; assuming nothing changes misses by ${(10 ** frame.same).toFixed(1)}×.`;
  drawNetwork($('orgNet'), {
    kind: 'weeks',
    net: nets.weeks,
    layers: frame.made[state.pick].layers,
    inputs: frame.inputs[state.pick],
    outputs: [toRate(frame.made[state.pick].value)],
    day: target.day,
  });
  return moving;
}

function draw(force) {
  if (!columns || (!frame && state.task === 'weeks')) return;
  if (state.task === 'moments') drawMoment();
  else frame.moving = drawWeeks();
  columns.instanceMatrix.needsUpdate = true;
  columns.instanceColor.needsUpdate = true;
  if (force) renderer.render(scene, camera);
}

let last = 0;
let carry = 0;
function loop(now) {
  if (!active) return;
  requestAnimationFrame(loop);
  const gap = Math.min(200, now - last);
  last = now;
  if (!organoid || document.hidden) return;
  if (state.task === 'moments' && state.play && day) {
    carry += gap / SLOWDOWN / (BIN * 1000);
    if (carry >= 1) {
      state.bin += Math.floor(carry);
      carry %= 1;
      if (state.bin > 579) state.bin = 50;
      draw();
    }
  } else if (state.task === 'weeks' && frame?.moving) draw();
  controls.update();
  renderer.render(scene, camera);
}

function pickAt(event) {
  const r = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(
    new THREE.Vector2(
      ((event.clientX - r.left) / r.width) * 2 - 1,
      1 - ((event.clientY - r.top) / r.height) * 2,
    ),
    camera,
  );
  const hit = ray.ray.intersectPlane(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
    new THREE.Vector3(),
  );
  if (!hit) return;
  const spots =
    state.task === 'moments'
      ? day.active.map((i) => toScene(day.x[i], day.y[i]))
      : frame.source.cells.map((c) => toScene(...cellCentre(c)));
  let best = -1;
  let near = 0.25;
  spots.forEach(([x, z], k) => {
    const d = Math.hypot(hit.x - x, hit.z - z);
    if (d < near) [near, best] = [d, k];
  });
  if (best < 0) return;
  state.pick = best;
  draw();
}

function scores() {
  const s = results[state.task];
  const box = $('orgScore');
  box.replaceChildren();
  const add = (tag, text, cls) => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    box.append(e);
    return e;
  };
  add('p', s.headline, 'org-lead');
  const top = Math.max(...s.bars.map((b) => b.value));
  for (const b of s.bars) {
    const row = add('div', '', 'org-bar' + (b.network ? ' net' : ''));
    const name = document.createElement('span');
    name.textContent = b.name;
    const track = document.createElement('i');
    track.style.setProperty('--w', (100 * b.value) / top + '%');
    const val = document.createElement('b');
    val.textContent = b.label;
    row.append(name, track, val);
  }
  add('p', s.caption, 'org-small');
}

function notes() {
  const box = $('orgNotes');
  box.replaceChildren(
    ...results.notes.map(([title, text]) => {
      const p = document.createElement('p');
      const b = document.createElement('b');
      b.textContent = title + ' ';
      p.append(b, text);
      return p;
    }),
  );
  const p = document.createElement('p');
  results.sources.forEach(([text, href], i) => {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.textContent = text;
    if (i) p.append(' · ');
    p.append(a);
  });
  box.append(p);
}

async function start() {
  root = $('organoidAtlas');
  root.innerHTML = markup;
  buildScene();
  [results, nets] = await Promise.all([json('results.json'), json('networks.json')]);
  $('orgSelect').replaceChildren(
    ...results.organoids.map((o) => new Option(`${o.line} line · chip ${o.id}`, o.id)),
  );
  $('orgSelect').onchange = (e) => loadOrganoid(e.target.value);
  root.querySelectorAll('[data-org-mode]').forEach(
    (b) =>
      (b.onclick = () => {
        state.mode = b.dataset.orgMode;
        badge();
        draw();
      }),
  );
  root.querySelectorAll('[data-org-task]').forEach(
    (b) =>
      (b.onclick = () => {
        state.task = b.dataset.orgTask;
        if (state.task === 'weeks' && state.mode === 'recorded') state.mode = 'predicted';
        refresh();
      }),
  );
  $('orgPlay').onclick = () => setPlay(!state.play);
  $('orgTime').oninput = (e) => {
    setPlay(false);
    state.bin = Number(e.target.value);
    draw();
  };
  $('orgShell').onchange = (e) => (shell.visible = e.target.checked);
  $('orgLinks').onchange = () => draw();
  new ResizeObserver(() => draw()).observe($('orgNet').parentElement);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPlay(false);
  notes();
  state.day = Math.max(0, results.organoids[0].days.indexOf(45));
  await loadOrganoid(results.organoids[0].id);
}

function setPlay(on) {
  state.play = on;
  $('orgPlay').textContent = on ? 'Pause' : 'Play';
}

export function showOrganoid() {
  active = true;
  started ??= start().catch((error) => {
    $('orgLoading').hidden = false;
    $('orgLoading').textContent = error.message + '. Please reload to try again.';
  });
  requestAnimationFrame((t) => {
    last = t;
    if (renderer) resize();
    loop(t);
  });
}
export function hideOrganoid() {
  active = false;
}
