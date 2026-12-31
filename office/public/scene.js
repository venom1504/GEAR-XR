import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Coordinates in deck units. Positive Z points towards the home camera.
const bays = [
  ['sites', 'Uptime', '#61f4b2', -5.85, -3.16],
  ['release', 'Releases', '#ffbd62', 5.85, -3.16],
  ['ids', 'Cell IDs', '#62a9ff', -5.85, 3.16],
  ['ml', 'ML lab', '#c196ff', 5.85, 3.16],
  ['team', 'Team', '#ff8980', 0, 4],
  ['brain', 'Second brain', '#56e5ff', 0, -1.16],
];
const V = T.Vector3;
const tau = Math.PI * 2;
const cube = new T.BoxGeometry();
const disk = new T.CylinderGeometry(0.5, 0.5, 1, 48);
const ball = new T.SphereGeometry(0.5, 20, 14);
const torus = new T.TorusGeometry(0.5, 0.004, 6, 160);
const flat = new T.MeshBasicMaterial({ toneMapped: false });
const lit = new T.MeshPhongMaterial({ specular: 0x223148, shininess: 22 });
const dark = 0x19283f,
  ink = 0x0a1324,
  metal = 0x385173,
  white = 0xc3d5ed;
const panels = new Map();

// Beveled deck pieces, furniture and robot shells share normalized molds.
function bevel(w, h, d, r) {
  const key = [w, h, d, r].join();
  if (panels.has(key)) return panels.get(key);
  const x = w / 2 - r,
    y = d / 2 - r;
  const s = new T.Shape();
  s.moveTo(-x, -y - r);
  s.lineTo(x, -y - r);
  s.quadraticCurveTo(x + r, -y - r, x + r, -y);
  s.lineTo(x + r, y);
  s.quadraticCurveTo(x + r, y + r, x, y + r);
  s.lineTo(-x, y + r);
  s.quadraticCurveTo(-x - r, y + r, -x - r, y);
  s.lineTo(-x - r, -y);
  s.quadraticCurveTo(-x - r, -y - r, -x, -y - r);
  const b = Math.min(h * 0.25, r * 0.56, 0.06);
  const geo = new T.ExtrudeGeometry(s, {
    depth: h - 2 * b,
    bevelSize: b,
    bevelThickness: b,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.center().rotateX(-Math.PI / 2);
  panels.set(key, geo);
  return geo;
}
function radial() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const pen = c.getContext('2d');
  const g = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [p, a] of [
    [0, 1],
    [0.25, 0.68],
    [0.58, 0.2],
    [1, 0],
  ])
    g.addColorStop(p, 'rgba(255,255,255,' + a + ')');
  pen.fillStyle = g;
  pen.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(c);
}
const glowMap = radial();
const plane = new T.PlaneGeometry();
function glow(parent, x, y, z, size, color, intensity) {
  const m = new T.Sprite(
    new T.SpriteMaterial({
      map: glowMap,
      color,
      opacity: intensity,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  m.position.set(x, y, z);
  m.scale.setScalar(size);
  parent.add(m);
  return m;
}
function board(parent, x, y, z, w, h, material) {
  const m = new T.Mesh(plane, material);
  m.scale.set(w, h, 1);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
const contact = new T.MeshBasicMaterial({
  color: 0x000008,
  transparent: true,
  opacity: 0.86,
  map: glowMap,
  depthWrite: false,
});
function shadow(parent, x, z, w, d, y = 0.012) {
  board(parent, x, y, z, w, d, contact).rotation.x = -Math.PI / 2;
}

// Batch opaque parts by geometry for one draw per mold, including all desks.
// A separate batch can follow a moving parent (e.g. robots or crew members).
function parts() {
  const shapes = new Map();
  const obj = new T.Object3D(),
    color = new T.Color();
  function add(parent, geo, x, y, z, w, h, d, c, light = false, rx = 0, ry = 0, rz = 0) {
    const key = geo.id + '-' + light;
    if (!shapes.has(key)) shapes.set(key, { geo, light, items: [] });
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.rotation.set(rx, ry, rz);
    obj.updateMatrix();
    shapes.get(key).items.push({ parent, matrix: obj.matrix.clone(), c });
  }
  const box = (p, ...args) => add(p, cube, ...args);
  const dot = (p, x, y, z, w, c, light = false) => add(p, ball, x, y, z, w, w, w, c, light);
  const cyl = (p, x, y, z, diam, height, c, light = false) =>
    add(p, disk, x, y, z, diam, height, diam, c, light);
  const slab = (p, x, y, z, w, h, d, r, c, light = false) =>
    add(p, bevel(w, h, d, r), x, y, z, 1, 1, 1, c, light);
  function build(root) {
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert(),
      mat = new T.Matrix4();
    for (const { geo, items, light } of shapes.values()) {
      const batch = new T.InstancedMesh(geo, light ? flat : lit, items.length);
      items.forEach(({ parent, matrix, c }, i) => {
        mat.multiplyMatrices(inverse, parent.matrixWorld).multiply(matrix);
        batch.setMatrixAt(i, mat);
        batch.setColorAt(i, color.set(c));
      });
      root.add(batch);
    }
    shapes.clear();
  }
  return { add, box, dot, cyl, slab, build };
}
function group(parent, x = 0, y = 0, z = 0, angle = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  g.rotation.y = angle;
  parent.add(g);
  return g;
}
function lines(root, points, color, opacity = 1) {
  const geometry = new T.BufferGeometry().setFromPoints(points);
  const mesh = new T.LineSegments(
    geometry,
    new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false }),
  );
  root.add(mesh);
  return mesh;
}

function graphics(p, id, tint) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 220;
  const pen = c.getContext('2d');
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  board(p, 0, 1.93, -0.97, 2.76, 1.12, new T.MeshBasicMaterial({ map: tex }));
  function path(coords) {
    pen.beginPath();
    for (const [x, y] of coords) pen.lineTo(x, y);
    pen.stroke();
  }
  function dot(x, y, r) {
    pen.beginPath();
    pen.arc(x, y, r, 0, tau);
    pen.fill();
  }
  return (state) => {
    pen.fillStyle = '#061326';
    pen.fillRect(0, 0, 512, 220);
    pen.fillStyle = pen.strokeStyle = tint;
    pen.lineWidth = 1;
    pen.globalAlpha = 0.22;
    for (let i = 12; i < 512; i += 30)
      path([
        [i, 0],
        [i, 220],
      ]);
    for (let i = 12; i < 220; i += 30)
      path([
        [0, i],
        [512, i],
      ]);
    pen.globalAlpha = 1;
    pen.lineWidth = 6;
    pen.lineJoin = 'round';
    pen.lineCap = 'round';
    pen.shadowColor = tint;
    pen.shadowBlur = 9;
    // Station symbols, never made-up plots or progress percentages.
    if (id === 'sites') {
      path([
        [40, 107],
        [98, 107],
        [119, 83],
        [146, 151],
        [188, 35],
        [229, 174],
        [252, 86],
        [270, 107],
        [313, 107],
      ]);
    } else if (id === 'release') {
      path([
        [75, 174],
        [155, 94],
        [235, 94],
        [292, 37],
      ]);
      path([
        [75, 174],
        [240, 174],
        [292, 122],
      ]);
      for (const [x, y] of [
        [75, 174],
        [155, 94],
        [292, 37],
        [292, 122],
        [240, 174],
      ])
        dot(x, y, 12);
    } else if (id === 'ids') {
      for (let i = 0; i < 2; i++) {
        const strand = Array.from({ length: 65 }, (_, j) => [
          40 + j * 4.3,
          106 + 62 * Math.cos((j * Math.PI) / 32 + i * Math.PI),
        ]);
        path(strand);
        pen.lineWidth = 3;
        for (let j = 0; j < 65; j += 4) path([strand[j], [strand[j][0], 106]]);
        pen.lineWidth = 6;
      }
    } else {
      const columns = [
        [49, 110, 171],
        [28, 83, 137, 192],
        [76, 143],
      ];
      columns.forEach((ys, i) =>
        ys.forEach((y) => {
          const x = 64 + 112 * i;
          pen.globalAlpha = 0.6;
          pen.lineWidth = 2;
          for (const next of columns[i + 1] || [])
            path([
              [x, y],
              [x + 112, next],
            ]);
          pen.globalAlpha = 1;
          dot(x, y, 11);
        }),
      );
    }
    pen.shadowBlur = 0;
    pen.fillRect(346, 39, 2, 140);
    pen.font = 'bold 41px monospace';
    pen.fillText({ sites: 'WEB', release: 'GIT', ml: 'ML', ids: 'ID' }[id], 372, 104);
    pen.font = 'bold 24px monospace';
    pen.fillText(state.toUpperCase(), 372, 143, 126);
    tex.needsUpdate = true;
  };
}
function desk(b, g, id, tint) {
  const { box, slab, cyl, dot, add } = b;
  const side = id === 'ids' || id === 'release' ? 1 : -1;
  shadow(g, 0, -0.76, 5.9, 3.4);
  // Low cutaway wall with a colored inset and safety rail.
  box(g, 0, 0.73, -2.25, 5.12, 1.48, 0.18, dark);
  box(g, 0, 1.47, -2.25, 5.18, 0.08, 0.23, metal);
  box(g, 0, 1.41, -2.145, 5.08, 0.036, 0.02, tint, true);
  for (let x = -2.35; x <= 2.36; x += 0.59) box(g, x, 0.75, -2.14, 0.04, 1.25, 0.03, metal);
  for (const s of [-1, 1]) {
    box(g, 2.62 * s, 0.45, -1.04, 0.12, 0.9, 2.42, dark);
    box(g, 2.62 * s, 0.92, -1.04, 0.12, 0.04, 2.4, tint, true);
    box(g, 2.62 * s, 0.52, 0.13, 0.17, 1, 0.16, metal);
    box(g, s * 1.74, 0.5, -0.76, 0.22, 1, 1.42, metal);
    box(g, s * 1.74, 0.08, -0.76, 0.36, 0.1, 1.46, ink);
  }
  slab(g, 0, 1, -0.75, 4.29, 0.15, 1.64, 0.18, 0x536889);
  box(g, 0, 0.902, 0.06, 3.83, 0.044, 0.04, tint, true);
  box(g, 0, 1.32, -1.1, 0.16, 0.6, 0.22, metal);
  box(g, 0, 1.93, -1.07, 2.92, 1.27, 0.145, ink);
  box(g, 0, 2.58, -1.07, 1.42, 0.031, 0.13, tint, true);
  box(g, 0, 1.13, -0.32, 1.29, 0.05, 0.41, ink);
  for (let i = -5; i <= 5; i++)
    for (let z = 0; z < 3; z++)
      box(
        g,
        i * 0.109,
        1.165,
        -0.45 + z * 0.11,
        0.088,
        0.025,
        0.076,
        z === 2 && Math.abs(i) < 3 ? tint : metal,
        z === 2,
      );
  add(g, ball, 0.94, 1.16, -0.36, 0.2, 0.13, 0.3, white);
  cyl(g, -1.3, 1.29, -0.49, 0.31, 0.35, white);
  cyl(g, -1.3, 1.47, -0.49, 0.25, 0.016, 0x562919);
  dot(g, -1.46, 1.29, -0.49, 0.14, white);
  // Plant on the desk and a corner equipment cabinet.
  const px = side * 1.76;
  cyl(g, px, 1.29, -1, 0.38, 0.38, 0x95adc1);
  for (let i = 0; i < 7; i++) {
    const r = i * 2.4;
    add(
      g,
      ball,
      px + 0.145 * Math.cos(r),
      1.67 + 0.09 * Math.sin(i),
      -1 + 0.145 * Math.sin(r),
      0.15,
      0.67,
      0.16,
      [0x3daf8d, 0x7adfb5, 0x50b9a0][i % 3],
      false,
      0.52 * Math.sin(r),
      0,
      -0.52 * Math.cos(r),
    );
  }
  const x = -side * 2.13;
  shadow(g, x, 1.03, 1.64, 1.72);
  box(g, x, 0.55, 0.98, 0.78, 1.08, 0.81, metal);
  box(g, x, 0.56, 1.4, 0.69, 0.92, 0.04, ink);
  for (let j = 0; j < 5; j++) {
    box(g, x - 0.06, 0.26 + j * 0.15, 1.437, 0.42, 0.049, 0.02, metal);
    box(g, x + 0.23, 0.26 + j * 0.15, 1.437, 0.05, 0.049, 0.02, tint, true);
  }
  box(g, x, 1.13, 0.98, 0.77, 0.05, 0.79, dark);
  const spill = glow(g, 0, 1.7, -0.86, 4.85, tint, 0.18);
  spill.scale.y = 3;
  glow(g, 0.22, 0.02, 1.34, 3.68, tint, 0.33);
  return graphics(g, id, tint);
}
function robot(g, accent, side) {
  const body = group(g, 0.34 * side, 0, 1.16, -side * 0.19);
  const head = group(body, 0, 1.47, 0);
  head.rotation.x = -0.39;
  const eye = group(head, 0, 0, 0.55);
  const b = parts(),
    { slab, dot, cyl, add } = b;
  shadow(g, 0.34 * side, 1.16, 2.65, 1.65);
  for (const s of [-1, 1]) {
    slab(body, 0.24 * s, 0.166, 0.05, 0.405, 0.214, 0.56, 0.13, white);
    cyl(body, 0.24 * s, 0.34, 0, 0.24, 0.29, dark);
    dot(body, s * 0.485, 0.9, 0, 0.3, ink);
    add(body, ball, s * 0.555, 0.742, 0.02, 0.31, 0.5, 0.34, white, false, 0, 0, 0.23 * s);
    dot(body, s * 0.6, 0.52, 0.05, 0.23, dark);
    dot(head, s * 0.631, 0, 0, 0.32, metal);
    dot(head, s * 0.675, 0, 0.034, 0.23, accent, true);
    // Eyes are individually transformed as a pair for blinking.
    const eyes = new T.Mesh(ball, new T.MeshBasicMaterial({ color: accent }));
    eyes.position.x = s * 0.204;
    eyes.scale.set(0.104, 0.191, 0.055);
    eye.add(eyes);
  }
  slab(body, 0, 0.72, 0, 0.842, 0.613, 0.595, 0.224, white);
  cyl(body, 0, 1.073, 0, 0.48, 0.2, metal);
  dot(body, 0, 0.77, 0.298, 0.184, accent, true);
  slab(head, 0, 0, 0, 1.248, 0.77, 0.888, 0.293, white);
  slab(head, 0, -0.01, 0.144, 1.098, 0.548, 0.681, 0.254, ink);
  cyl(head, 0.315, 0.533, 0, 0.042, 0.32, dark);
  dot(head, 0.315, 0.73, 0, 0.156, accent, true);
  glow(head, 0.315, 0.73, 0, 0.54, accent, 0.38);
  glow(head, 0, 0.015, 0.58, 1.15, accent, 0.22);
  b.build(body);
  const glowRing = glow(body, 0, 0.86, 0, 3.3, accent, 0.21);
  return { body, eye, glowRing };
}

// Paint the central star once at high resolution. A single additive sprite
// supplies the hot core, corona and fine rays without full-scene postprocessing.
function starTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 768;
  const pen = canvas.getContext('2d');
  pen.translate(384, 384);
  const haze = pen.createRadialGradient(0, 0, 0, 0, 0, 384);
  for (const [stop, col] of [
    [0, '#ffffff'],
    [0.072, '#fffdf3'],
    [0.117, '#fff5ab'],
    [0.17, '#ffbf4a'],
    [0.265, '#ff7825e3'],
    [0.43, '#ff59157a'],
    [0.67, '#ff5e192c'],
    [1, '#ff5e0f00'],
  ])
    haze.addColorStop(stop, col);
  pen.fillStyle = haze;
  pen.fillRect(-384, -384, 768, 768);
  pen.globalCompositeOperation = 'lighter';
  const beam = pen.createLinearGradient(0, 0, 330, 0);
  beam.addColorStop(0, '#fff9bbcf');
  beam.addColorStop(0.42, '#ffce754f');
  beam.addColorStop(1, '#ffa62500');
  pen.fillStyle = beam;
  for (let i = 0; i < 148; i++) {
    pen.save();
    pen.rotate(i * 2.39996);
    pen.scale(0.69 + 0.3 * Math.sin(233 * i), i % 12 ? 0.16 : 1.48);
    pen.beginPath();
    pen.moveTo(0, -5);
    pen.lineTo(330, 0);
    pen.lineTo(0, 5);
    pen.fill();
    pen.restore();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

function brain(b, g, c) {
  const { add, cyl } = b;
  shadow(g, 0, 0, 6, 6);
  for (const [diam, y, h, col, lit] of [
    [5, 0.15, 0.3, ink],
    [4.82, 0.31, 0.08, c, true],
    [4.67, 0.43, 0.17, metal],
    [4.25, 0.56, 0.13, dark],
    [3.65, 0.64, 0.045, c, true],
    [3.53, 0.68, 0.05, ink],
    [2, 0.72, 0.052, 0xff8f39, true],
    [1.84, 0.762, 0.05, 0x401e22],
    [0.98, 0.8, 0.04, 0xffbd57, true],
  ]) {
    cyl(g, 0, y, 0, diam, h, col, lit);
  }
  for (let i = 0; i < 36; i++) {
    const a = (i * tau) / 36;
    add(
      g,
      cube,
      1.98 * Math.sin(a),
      0.665,
      1.98 * Math.cos(a),
      0.063,
      0.02,
      0.19,
      i % 3 ? metal : c,
      i % 3 === 0,
      0,
      a,
    );
  }
  const core = group(g, 0, 2.83, 0);
  const network = group(core);
  const nodes = parts(),
    verts = [],
    edges = [],
    rays = [];
  const gold = 0xffb74e,
    pink = 0xff3991;
  // Fibonacci distribution keeps the outer network legible at phone scale.
  for (let i = 0; i < 128; i++) {
    const t = i * 2.39996,
      v = (i + 0.5) / 64 - 1,
      r = Math.sqrt(1 - v * v);
    const p = new V(Math.sin(t) * r, v, Math.cos(t) * r).multiplyScalar(
      1.84 + 0.28 * Math.sin(i * 48),
    );
    for (const q of verts) if (q.distanceTo(p) < 0.76) edges.push(q, p);
    verts.push(p);
    if (i % 3 === 0) rays.push(p, new V());
    const size = i % 8 ? 0.044 : 0.092,
      col = i % 5 ? 0xffd190 : 0xffb5bb;
    nodes.dot(network, ...p.toArray(), size, col, true);
    if (i % 8 === 0) glow(network, ...p.toArray(), 0.48, gold, 0.68);
  }
  nodes.build(network);
  lines(network, edges, gold, 0.37);
  lines(network, rays, 0xffd682, 0.42);
  const star = glow(core, 0, 0, 0, 6.74, 0xffffff, 1);
  star.renderOrder = 5;
  star.material.map = starTexture();
  star.material.needsUpdate = true;
  const halo = glow(core, 0, 0, 0, 6, 0xff7314, 0.33);
  glow(g, 0, 0.93, 0, 3.7, 0xff6f13, 0.49);
  const tracks = [];
  // Tilt each orbital plane independently. The emissive path and the moving
  // satellite share a transform so they stay registered during camera orbits.
  for (const [radius, angle, tilt, speed, phase, color] of [
    [2.43, 0.48, 1.13, 0.64, 2.89, pink],
    [2.18, -0.67, 1.18, -0.54, 0.45, gold],
    [1.93, 1.14, 0.81, 0.43, -0.23, 0xffec95],
  ]) {
    const mount = group(core);
    mount.rotation.set(-0.76, 0, angle);
    const track = group(mount);
    track.rotation.x = tilt;
    const orbit = new T.Mesh(
      torus,
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.94,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    orbit.scale.setScalar(2 * radius);
    track.add(orbit);
    const satellite = group(track);
    const moon = new T.Mesh(ball, new T.MeshBasicMaterial({ color: 0xfff8ed }));
    moon.scale.setScalar(0.117);
    satellite.add(moon);
    glow(satellite, 0, 0, 0, 0.45, color, 1);
    glow(satellite, 0, 0, 0, 1.39, color, 0.76);
    tracks.push({ satellite, radius, speed, phase });
  }
  return (seconds) => {
    network.rotation.y = seconds * 0.13;
    core.position.y = 2.83 + 0.07 * Math.sin(seconds * 1.57);
    halo.material.opacity = 0.33 + 0.1 * Math.cos(seconds * 2.42);
    star.material.rotation = seconds * 0.06;
    for (const { satellite, radius, speed, phase } of tracks) {
      const angle = phase + seconds * speed;
      satellite.position.set(radius * Math.cos(angle), radius * Math.sin(angle), 0);
    }
  };
}
function crew(g, b, c) {
  const { box, slab, dot } = b;
  shadow(g, 0, 0, 4.6, 2.5);
  slab(g, 0, 0.385, -0.51, 3.83, 0.62, 1.05, 0.31, metal);
  slab(g, 0, 1.09, -1, 3.88, 0.92, 0.39, 0.13, 0x954d62);
  for (let i = -1; i <= 1; i++) slab(g, 1.24 * i, 0.73, -0.45, 1.14, 0.18, 0.85, 0.13, 0xd06a74);
  slab(g, 0, 0.51, 0.72, 2.16, 0.13, 0.82, 0.26, white);
  box(g, 0, 0.27, 0.72, 1.12, 0.5, 0.38, dark);
  box(g, 0, 0.6, 0.72, 0.81, 0.04, 0.54, metal);
  box(g, 0, 0.84, 0.958, 0.81, 0.48, 0.045, dark);
  dot(g, 0, 0.84, 0.989, 0.095, c, true);
  const people = group(g);
  return (devices) => {
    for (const child of people.children) child.dispose();
    people.clear();
    const humans = parts();
    // Seat up to three and show additional devices around the meeting table.
    devices.slice(0, 9).forEach((dev, i) => {
      const seated = i < 3;
      const x = seated ? [0, -1.24, 1.24][i] : Math.sign((i % 2) - 0.5) * 1.66;
      const z = seated ? -0.41 : 0.38 + 0.54 * Math.floor((i - 3) / 2);
      const avatar = group(people, x, seated ? 0.5 : 0, z, seated ? -x * 0.2 : -x * 0.48);
      if (dev.kind === 'worker') {
        // A worker is a machine, not another person in the office.
        humans.box(avatar, 0, 0.76, 0, 0.54, 0.81, 0.49, ink);
        humans.box(avatar, 0, 0.75, 0.25, 0.48, 0.67, 0.026, metal);
        for (let k = 0; k < 4; k++)
          humans.box(
            avatar,
            0,
            0.54 + k * 0.133,
            0.268,
            0.33,
            0.05,
            0.018,
            dev.compute ? 0x67ecff : dark,
            dev.compute,
          );
        return;
      }
      const skin = [0xd2966b, 0xfac9a5, 0x975730][i % 3];
      const shirt = dev.compute ? 0x559fe2 : 0xce7b60;
      for (let j of [-1, 1]) {
        humans.box(avatar, 0.13 * j, 0.31, seated ? 0.24 : 0, 0.19, 0.57, 0.24, ink);
        humans.dot(avatar, 0.27 * j, 0.62, 0.13, 0.17, skin);
      }
      humans.slab(avatar, 0, 0.73, 0, 0.52, 0.53, 0.43, 0.1, shirt);
      humans.dot(avatar, 0, 1.25, 0, 0.54, skin);
      humans.slab(avatar, 0, 1.43, -0.012, 0.53, 0.228, 0.53, 0.2, dark);
      for (let j of [-1, 1]) humans.dot(avatar, 0.095 * j, 1.25, 0.244, 0.051, ink);
    });
    humans.build(people);
  };
}

export function createOffice(container, onSelect) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
  const canvas = renderer.domElement;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
  canvas.setAttribute(
    'aria-label',
    '3D office. Drag to orbit, scroll to zoom or select a station.',
  );
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const stage = document.createElement('div');
  stage.style.cssText =
    'position:absolute;inset:0;overflow:hidden;background:radial-gradient(ellipse at center,#10233e99,transparent 75%)';
  stage.append(canvas);
  container.append(stage);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-10, 10, 7, -7, 0.1, 100);
  const home = new V(0, 0.88, 0),
    offset = new V(0, 22, 23);
  cam.position.copy(home).add(offset);
  const controls = new OrbitControls(cam, canvas);
  controls.target.copy(home);
  controls.minPolarAngle = 0.37;
  controls.maxPolarAngle = 1.37;
  controls.enableDamping = true;
  controls.dampingFactor = 0.13;
  controls.minZoom = 0.6;
  controls.maxZoom = 3.4;
  controls.zoomSpeed = 1.13;
  const sun = new T.DirectionalLight(0xffefe5, 2.1);
  sun.position.set(-2, 7, 4);
  const rim = new T.DirectionalLight(0xb0ceff, 2.5);
  rim.position.set(1, 3, -4);
  scene.add(sun, rim, new T.HemisphereLight(0xe8f2ff, 0x6c8bb4, 1.26));
  const grid = new T.GridHelper(80, 80, 0x324f78, 0x324f78);
  grid.material.transparent = true;
  grid.material.opacity = 0.19;
  grid.position.y = -1.44;
  scene.add(grid);
  const b = parts(),
    { slab, box, dot, add } = b;
  const stations = [],
    hits = [];
  const pickMat = new T.MeshBasicMaterial({ visible: false });
  const trace = (ax, az, bx, bz, w, y, color, on) => {
    const theta = Math.atan2(az - bz, bx - ax);
    add(
      scene,
      cube,
      (ax + bx) / 2,
      y,
      (az + bz) / 2,
      Math.hypot(bx - ax, bz - az),
      0.03,
      w,
      color,
      on,
      0,
      theta,
    );
  };
  // Central spine, and four docking bridges with color coded power traces.
  slab(scene, 0, -0.64, 0.15, 8.4, 0.46, 8.75, 0.88, ink);
  slab(scene, 0, -0.359, 0.15, 8.28, 0.14, 8.62, 0.84, metal);
  slab(scene, 0, -0.23, 0.15, 8.19, 0.14, 8.52, 0.82, dark);
  for (const x of [-1.4, -0.75, 0, 0.75, 1.4])
    box(scene, x, -0.146, 0.3, 0.035, 0.027, 7.64, metal);
  let neural, seat;
  for (const [id, title, tint, x, z] of bays) {
    const g = group(scene, x, 0, z, -Math.sign(x) * 0.236);
    const center = id === 'brain',
      team = id === 'team';
    const r = center ? 2.74 : team ? 2.25 : 2.79;
    const depth = team ? 1.85 : 2.49;
    if (!center) {
      trace(0, -1.16, x, z, 0.42, -0.14, ink, false);
      trace(0, -1.16, x, z, 0.065, -0.1, tint, true);
      slab(g, 0, -0.64, 0, 2 * r, 0.5, depth * 2, 0.41, ink);
      slab(g, 0, -0.36, 0, 2 * r - 0.04, 0.06, depth * 2 - 0.04, 0.4, tint, true);
      slab(g, 0, -0.22, 0, 2 * r, 0.2, depth * 2, 0.4, metal);
      slab(g, 0, -0.08, 0, 2 * r - 0.05, 0.1, depth * 2 - 0.05, 0.38, 0x263a54);
      for (let k = -2; k <= 2; k++)
        box(g, k * 0.91, -0.013, 0, 0.02, 0.012, depth * 2 - 0.36, dark);
      for (let k = -1; k <= 1; k++) box(g, 0, -0.013, k * 1.15, r * 2 - 0.42, 0.012, 0.02, dark);
      for (const s of [-1, 1]) {
        box(g, s * (r - 0.24), 0.004, 0.44, 0.062, 0.02, depth * 0.93, tint, true);
        for (let j = 0; j < 4; j++)
          box(g, s * (r - 0.61 - j * 0.17), -0.57, depth + 0.04, 0.071, 0.127, 0.044, metal);
        glow(g, s * (r - 0.71), -0.32, depth, 2.8, tint, 0.3);
      }
      box(g, 0, -0.57, depth + 0.04, 1.37, 0.036, 0.044, tint, true);
    } else {
      b.cyl(g, 0, -0.16, 0, 5.64, 0.32, dark);
      neural = brain(b, g, tint);
    }
    const station = { id, title, tint, g, point: new V(x, 1, z), state: 'idle' };
    if (team) seat = crew(g, b, tint);
    if (x) {
      station.paint = desk(b, g, id, tint);
      station.robot = robot(g, tint, Math.sign(x));
      station.paint('idle');
    }
    const hit = new T.Mesh(cube, pickMat);
    hit.position.y = center ? 1.94 : 0.92;
    hit.scale.set(r * 2, center ? 4.88 : 3.12, 2 * depth);
    hit.userData.id = id;
    g.add(hit);
    hits.push(hit);
    const led = glow(g, 0, 0.1, 0, 7.85, tint, 0.21);
    if (!center) {
      const strip = glow(g, 0, -0.3, depth + 0.12, 6, tint, 0.35);
      strip.scale.y = 1.35;
    }
    station.led = led;
    const tag = document.createElement('button');
    tag.type = 'button';
    tag.style.cssText =
      'position:absolute;top:0;left:0;display:flex;align-items:center;gap:6px;white-space:nowrap;min-height:0;line-height:1.22;font-weight:600;letter-spacing:.01em;color:#edf6ff;background:#081323f2;border-radius:8px;cursor:pointer;box-sizing:border-box;width:auto;touch-action:manipulation';
    const marker = document.createElement('span');
    marker.style.cssText = 'width:7px;height:7px;border-radius:50%;display:block';
    marker.setAttribute('aria-hidden', 'true');
    tag.append(marker, document.createTextNode(title));
    tag.onclick = () => onSelect(id);
    stage.append(tag);
    station.label = tag;
    station.marker = marker;
    station.anchor = new V(
      x,
      z < 0 ? (center ? 5.57 : 3.87) : -0.92,
      z < 0 ? z - 1.32 : z + depth + 0.84,
    );
    stations.push(station);
  }
  b.build(scene);
  let width = 0,
    height = 0,
    current = null,
    transition = null,
    previous = 0,
    roster = '';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  function resize() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const fit = Math.min(width / 18.8, Math.max(height - 110, height * 0.68) / 13.55);
    cam.left = -width / (2 * fit);
    cam.right = -cam.left;
    cam.top = height / (2 * fit);
    cam.bottom = -cam.top;
    cam.updateProjectionMatrix();
    for (const s of stations) {
      s.label.style.fontSize = width < 520 ? '11px' : '13px';
      s.label.style.padding = width < 520 ? '5px 6px' : '7px 11px';
      s.w = s.label.offsetWidth;
      s.h = s.label.offsetHeight;
    }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  const projected = new V();
  function labels() {
    const placed = [];
    for (const s of [...stations].sort((a, b) => (b.id === current) - (a.id === current))) {
      projected.copy(s.anchor).project(cam);
      const left =
          (1 + projected.x) * width * 0.5 -
          s.w * 0.5 +
          (width < 375 ? Math.sign(s.anchor.x) * 10 : 0),
        top = (1 - projected.y) * height * 0.5 - s.h * 0.5;
      const hide =
        left < 0 ||
        left + s.w > width ||
        top < 4 ||
        top + s.h > height ||
        placed.some(
          ([x, y, w, h]) =>
            left < x + w + 3 && left + s.w + 3 > x && top < y + h + 3 && top + s.h + 3 > y,
        );
      s.label.style.visibility = hide ? 'hidden' : 'visible';
      if (hide) continue;
      s.label.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(top) + 'px)';
      placed.push([left, top, s.w, s.h]);
    }
  }
  function update({ jobs = [], sites = [], devices = [] } = {}, selected) {
    current = selected;
    const online = devices.filter((d) => d.online);
    online.sort((a, b) => Number(a.kind === 'worker') - Number(b.kind === 'worker'));
    const key = JSON.stringify(online.map((d) => [d.id, d.kind, d.compute]));
    if (key !== roster) {
      seat(online);
      roster = key;
    }
    for (const s of stations) {
      const relevant = jobs.filter((j) => j.station === s.id);
      const state =
        s.id === 'sites'
          ? sites.some((site) => site.status === 'down')
            ? 'down'
            : sites.length && sites.every((site) => site.status === 'up')
              ? 'up'
              : 'unknown'
          : relevant.some((j) => j.status === 'running')
            ? 'running'
            : relevant.some((j) => j.status === 'queued')
              ? 'queued'
              : relevant[0]?.status || 'idle';
      if (state !== s.state) s.paint?.(state);
      s.state = state;
      const chosen = s.id === current;
      const color = state === 'down' || state === 'failed' ? '#ff646b' : s.tint;
      const symbol =
        { running: '▶', queued: '…', failed: '!', down: '!', passed: '✓', cancelled: '×' }[
          state
        ] || '';
      s.marker.textContent = symbol;
      s.marker.style.lineHeight = '7px';
      s.marker.style.fontSize = '10px';
      s.marker.style.color = color;
      s.marker.style.background = symbol ? 'transparent' : color;
      s.marker.style.boxShadow = symbol ? 'none' : '0 0 9px ' + color + 'ad';
      s.led.material.opacity = chosen ? 0.4 : 0.13;
      s.label.style.border = '1px solid ' + (chosen ? s.tint : s.tint + '62');
      s.label.style.boxShadow = chosen
        ? '0 0 18px ' + s.tint + '66, inset 0 0 14px ' + s.tint + '36'
        : '0 3px 8px #0006';
      s.label.setAttribute('aria-pressed', String(chosen));
      const title =
        s.id === 'team'
          ? online.length + ' connected'
          : s.id === 'brain'
            ? 'Project knowledge'
            : state;
      s.label.setAttribute('aria-label', s.title + ' · ' + title);
      s.label.title =
        s.id === 'team' && online.length
          ? title + ' · ' + online.map((d) => d.name).join(', ')
          : title;
    }
  }
  const ray = new T.Raycaster(),
    pointer = new T.Vector2();
  function pick(e) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      (2 * (e.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (e.clientY - rect.top)) / rect.height,
    );
    ray.setFromCamera(pointer, cam);
    return ray.intersectObjects(hits, false)[0]?.object.userData.id;
  }
  let start = null;
  canvas.addEventListener('pointerdown', (e) => {
    start = e.button || !e.isPrimary ? null : e;
  });
  canvas.addEventListener('pointercancel', () => {
    start = null;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!e.buttons) canvas.style.cursor = pick(e) ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointerup', (e) => {
    if (start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) {
      const id = pick(e);
      if (id) onSelect(id);
    }
    start = null;
  });
  controls.addEventListener('start', () => {
    transition = null;
  });
  function go(id) {
    const target = stations.find((s) => s.id === id)?.point;
    transition = {
      from: controls.target.clone(),
      to: target || home,
      dir: cam.position.clone().sub(controls.target),
      zoom: cam.zoom,
      end: target ? 1.86 : 1,
      start: performance.now(),
    };
  }
  let visible = true;
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  observer.observe(stage);
  function draw(now) {
    if (!visible || !width || !height || now - previous < (transition ? 12 : 33)) return;
    previous = now;
    if (transition) {
      const t = transition,
        k = reduce.matches ? 1 : Math.min(1, Math.max(0, (now - t.start) / 490)),
        p = k * k * (3 - 2 * k);
      controls.target.lerpVectors(t.from, t.to, p);
      cam.position.lerpVectors(t.dir, offset, p).add(controls.target);
      cam.zoom = T.MathUtils.lerp(t.zoom, t.end, p);
      cam.updateProjectionMatrix();
      if (k === 1) transition = null;
    }
    controls.update();
    const seconds = reduce.matches ? 0 : now / 1000;
    neural(seconds);
    stations.forEach((s, i) => {
      if (!s.robot) return;
      const r = s.robot,
        active = s.state === 'running',
        t = seconds + i * 2.74;
      r.body.position.y = Math.sin(t * (active ? 6 : 1.45)) * (active ? 0.07 : 0.024);
      r.eye.scale.y = t % 5.1 > 4.96 ? 0.14 : 1;
      r.glowRing.material.opacity = active ? 0.45 + 0.24 * Math.sin(t * 5) : 0.08;
    });
    renderer.render(scene, cam);
    labels();
  }
  update();
  resize();
  renderer.setAnimationLoop(draw);
  function pause(paused) {
    renderer.setAnimationLoop(paused ? null : draw);
    if (!paused) resize();
  }
  return { update, focus: go, reset: () => go(null), pause };
}
