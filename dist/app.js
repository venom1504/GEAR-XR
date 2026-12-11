import * as THREE from 'three';
import { immersiveVRAvailable, wheelZoomRequested } from './viewer-utils.js?v=black-1';
import { OrbitControls } from './assets/OrbitControls.js';
import { VRButton } from './assets/VRButton.js';
import { HumanDataModes } from './human-data-modes.js?v=presentation-1';
import { ExpressionPanel } from './expression-ui.js?v=presentation-1';
const $ = (id) => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#000000');
scene.fog = new THREE.FogExp2('#000000', 0.025);
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.01, 100);
camera.position.set(2.8, 1.3, 3.3);
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
} catch (e) {
  $('loading').textContent = 'A WebGL-capable browser is required. ' + e.message;
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.xr.enabled = true;
$('viewport').append(renderer.domElement);
const rig = new THREE.Group();
scene.add(rig);
rig.add(camera);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.minDistance = 0.4;
controls.maxDistance = 10;
controls.target.set(0, 1.35, 0);
controls.autoRotateSpeed = 0.45;
renderer.domElement.addEventListener(
  'wheel',
  (event) => {
    if (!wheelZoomRequested(event)) event.stopImmediatePropagation();
  },
  { capture: true, passive: true },
);
scene.add(new THREE.HemisphereLight(0xffffff, 0x353535, 2.0));
const key = new THREE.DirectionalLight(0xffffff, 3.1);
key.position.set(3, 5, 4);
scene.add(key);
const rim = new THREE.DirectionalLight(0xffffff, 2);
rim.position.set(-3, 2, -3);
scene.add(rim);
const brain = new THREE.Group(),
  molecule = new THREE.Group(),
  cell = new THREE.Group();
scene.add(brain, molecule, cell);
brain.position.y = molecule.position.y = cell.position.y = 1.35;
molecule.visible = cell.visible = false;
const grid = new THREE.GridHelper(12, 36, 0x23414a, 0x14242d);
grid.position.y = 0.15;
grid.material.transparent = true;
grid.material.opacity = 0.18;
scene.add(grid);
const ring = new THREE.Mesh(
  new THREE.RingGeometry(1.05, 1.055, 100),
  new THREE.MeshBasicMaterial({
    color: 0x49676b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.3,
  }),
);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 0.16;
scene.add(ring);
grid.visible = ring.visible = false;
const cortexColor = '#d0d0d0';
const palette = [
  '#739fa5',
  '#a9bac6',
  '#9db79f',
  '#c2aa96',
  '#7eaac4',
  '#af9fbf',
  '#b4ba96',
  '#85b9ae',
];
let expressionPanel = null;
let humanModes = null;
let currentLowPercent = 0;
let currentProteinData;
let parcels = [],
  manifest = [],
  selected = null,
  currentGene = 'ASH1L',
  mode = 'brain',
  busy = false,
  tween = null,
  proteinToken = 0,
  vrButtons = [];
const ray = new THREE.Raycaster(),
  mouse = new THREE.Vector2();
let down = null;
const friendly = {
  bankssts: 'Banks of superior temporal sulcus',
  caudalanteriorcingulate: 'Caudal anterior cingulate',
  caudalmiddlefrontal: 'Caudal middle frontal',
  cuneus: 'Cuneus',
  entorhinal: 'Entorhinal cortex',
  fusiform: 'Fusiform gyrus',
  inferiorparietal: 'Inferior parietal',
  inferiortemporal: 'Inferior temporal',
  isthmuscingulate: 'Isthmus cingulate',
  lateraloccipital: 'Lateral occipital',
  lateralorbitofrontal: 'Lateral orbitofrontal',
  lingual: 'Lingual gyrus',
  medialorbitofrontal: 'Medial orbitofrontal',
  middletemporal: 'Middle temporal',
  parahippocampal: 'Parahippocampal gyrus',
  paracentral: 'Paracentral lobule',
  parsopercularis: 'Pars opercularis',
  parsorbitalis: 'Pars orbitalis',
  parstriangularis: 'Pars triangularis',
  pericalcarine: 'Pericalcarine cortex',
  postcentral: 'Postcentral gyrus',
  posteriorcingulate: 'Posterior cingulate',
  precentral: 'Precentral gyrus',
  precuneus: 'Precuneus',
  rostralanteriorcingulate: 'Rostral anterior cingulate',
  rostralmiddlefrontal: 'Rostral middle frontal',
  superiorfrontal: 'Superior frontal',
  superiorparietal: 'Superior parietal',
  superiortemporal: 'Superior temporal',
  supramarginal: 'Supramarginal gyrus',
  frontalpole: 'Frontal pole',
  temporalpole: 'Temporal pole',
  transversetemporal: 'Transverse temporal',
  insula: 'Insula',
  unknown: 'Medial wall / unassigned',
};
const geneInfo = {
  SHANK3: [
    'Synaptic scaffold',
    'Supports organization of protein complexes at excitatory synapses.',
  ],
  SYNGAP1: ['Synaptic signaling', 'A signaling regulator associated with excitatory synapses.'],
  GRIN2B: [
    'Receptor subunit',
    'A subunit of NMDA-type glutamate receptors; the isolated model is not the assembled receptor.',
  ],
  NRXN1: ['Cell adhesion', 'A presynaptic adhesion protein involved in synaptic organization.'],
  NLGN3: ['Cell adhesion', 'A postsynaptic adhesion protein involved in synaptic organization.'],
  CNTNAP2: ['Cell adhesion', 'A membrane-associated protein involved in neuronal organization.'],
  CHD8: ['Chromatin regulation', 'An ATP-dependent chromatin-remodeling protein.'],
  ADNP: [
    'Gene regulation',
    'A regulatory protein involved in development and chromatin-associated processes.',
  ],
  ARID1B: ['Chromatin regulation', 'A subunit of BAF chromatin-remodeling complexes.'],
  ASH1L: [
    'Histone modification',
    'A histone lysine methyltransferase. This structure shows its catalytic domain.',
  ],
  KMT5B: [
    'Histone modification',
    'A histone lysine methyltransferase associated with H4 lysine 20 modification.',
  ],
  POGZ: [
    'Chromatin-associated regulation',
    'A zinc-finger-containing protein involved in chromatin-associated processes.',
  ],
  MECP2: [
    'Chromatin regulation',
    'A methylated-DNA-binding protein that influences gene regulation.',
  ],
  FOXP1: [
    'Transcription regulation',
    'A transcription factor involved in developmental gene regulation.',
  ],
  TBR1: [
    'Transcription regulation',
    'A T-box transcription factor involved in neuronal development.',
  ],
  SCN2A: ['Electrical signaling', 'Encodes the NaV1.2 voltage-gated sodium channel.'],
  PTEN: ['Cell signaling', 'A phosphatase involved in regulation of cellular signaling.'],
  DYRK1A: ['Protein phosphorylation', 'A protein kinase involved in multiple cellular processes.'],
  MET: [
    'Receptor signaling',
    'A receptor tyrosine kinase; this structure shows its kinase domain.',
  ],
  WDFY3: [
    'Cellular clearance',
    'An autophagy-associated scaffold. This file shows only its FYVE domain.',
  ],
};
// Close the final tuple explicitly to keep descriptive content separate from structure data.
const uniprot = {
  SYNGAP1: 'Q96PV0',
  NRXN1: 'Q9ULB1',
  CHD8: 'Q9HCK8',
  ADNP: 'Q9H2P0',
  ARID1B: 'Q8NFD5',
  KMT5B: 'Q4FZB7',
  POGZ: 'Q7Z3K3',
  MECP2: 'P51608',
  SHANK3: 'Q9BYB0',
  GRIN2B: 'Q13224',
  FOXP1: 'Q9H334',
  TBR1: 'Q16650',
  SCN2A: 'Q99250',
};
const pdbIds = {
  ASH1L: '3OPE',
  WDFY3: '6W9N',
  MET: '3DKC',
  DYRK1A: '2VX3',
  PTEN: '5BZZ',
  CNTNAP2: '5Y4M',
  NLGN3: '8GS3',
};
function pretty(p) {
  return friendly[p.userData.name] || p.userData.name;
}
function setHint(s) {
  $('hint').textContent = s;
}
function disposeGroup(g) {
  while (g.children.length) {
    const c = g.children.pop();
    c.traverse((x) => {
      x.geometry?.dispose();
      if (x.material) {
        for (const m of Array.isArray(x.material) ? x.material : [x.material]) m.dispose();
      }
    });
    c.removeFromParent();
  }
}
function animateTo(pos, target, duration = 900, done) {
  tween = {
    start: performance.now(),
    duration,
    from: camera.position.clone(),
    to: pos.clone(),
    tf: controls.target.clone(),
    tt: target.clone(),
    done,
  };
}
function defaultCamera() {
  if (mode === 'protein')
    return innerWidth < 760 ? new THREE.Vector3(3, 1.7, 3.7) : new THREE.Vector3(2.4, 1.7, 2.8);
  const d = innerWidth < 760 ? 4.7 : 4.0;
  const views = {
    right: [d, 1.35, 0],
    left: [-d, 1.35, 0],
    front: [0, 1.35, -d],
    top: [0, 1.35 + d, 0.02],
    oblique: [d * 0.7, 2.1, -d * 0.7],
  };
  return new THREE.Vector3(...(views[$('brainView').value] || views.right));
}
function showBrainOrientation() {
  const label =
    {
      right: 'Right lateral',
      left: 'Left lateral',
      front: 'Anterior',
      top: 'Superior',
      oblique: 'Anterior oblique',
    }[$('brainView').value] || 'Region focus';
  $('sceneLabel').textContent = label + ' · human cortex';
}
function restoreCortexView() {
  for (const mesh of parcels) mesh.visible = true;
  if ($('brainView').value === 'focus')
    $('brainView').value = selected?.userData.hemisphere === 'left' ? 'left' : 'right';
  tween = null;
  controls.autoRotate = false;
  $('rotate').setAttribute('aria-pressed', 'false');
  camera.up.set(0, 1, 0);
  controls.target.set(0, 1.35, 0);
  camera.position.copy(defaultCamera());
  controls.update();
  showBrainOrientation();
  $('sceneCaption').textContent = 'BigBrain cortical surface · DKT anatomical regions';
}
$('brainView').onchange = () => {
  if (mode === 'brain') {
    restoreCortexView();
    humanModes?.refreshSurface();
  }
};
controls.addEventListener('start', () => {
  if (!busy) tween = null;
  if (mode === 'brain') $('sceneLabel').textContent = 'FREE ORBIT / HUMAN CORTEX';
});
function resize() {
  const mobile = innerWidth < 760 && document.body.dataset.atlas === 'human';
  const width = mobile ? $('viewport').clientWidth : innerWidth;
  const height = mobile ? $('viewport').clientHeight : innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  if (!renderer.xr.isPresenting) {
    if (mobile) camera.clearViewOffset();
    else camera.setViewOffset(width, height, -25, 0, width, height);
  }
}
addEventListener('resize', resize);
resize();
function listRegions() {
  const query = $('search').value.toLowerCase();
  $('regionList').replaceChildren();
  parcels
    .filter(
      (p) =>
        p.userData.name !== 'unknown' &&
        (pretty(p) + ' ' + p.userData.hemisphere).toLowerCase().includes(query),
    )
    .sort(
      (a, b) =>
        pretty(a).localeCompare(pretty(b)) ||
        a.userData.hemisphere.localeCompare(b.userData.hemisphere),
    )
    .forEach((p) => {
      const b = document.createElement('button');
      b.className = selected === p ? 'selected' : '';
      b.innerHTML = `<span class="swatch" style="background:${p.userData.displayColor || (selected === p ? '#85cebd' : p.userData.color)}"></span><span>${pretty(p)}</span><small>${p.userData.hemisphere === 'left' ? 'LH' : 'RH'}</small>`;
      b.onclick = () => chooseRegion(p, true, true);
      $('regionList').append(b);
    });
}
function chooseRegion(p, zoom = true, fromList = false) {
  if (mode !== 'brain' || busy) return;
  selected = p;
  controls.autoRotate = false;
  $('rotate').setAttribute('aria-pressed', 'false');
  for (const m of parcels) {
    m.userData.displayColor = m === p ? '#85cebd' : cortexColor;
    m.material.color.set(m.userData.displayColor);
    m.material.emissive.set(m === p ? '#1c5349' : '#000000');
    m.material.emissiveIntensity = m === p ? 0.18 : 0;
  }
  $('regionTitle').textContent = pretty(p);
  $('regionDescription').textContent =
    `${p.userData.hemisphere === 'left' ? 'Left' : 'Right'} hemisphere · human reference RNA`;
  if (expressionPanel) expressionPanel.setRegion(p.userData.name);
  listRegions();
  if (zoom && !renderer.xr.isPresenting) {
    const center = p.userData.center.clone().applyMatrix4(brain.matrixWorld);
    if (fromList) {
      for (const mesh of parcels) mesh.visible = mesh.userData.hemisphere === p.userData.hemisphere;
      const direction = p.userData.outward.clone();
      const distance = Math.max(1.9, p.geometry.boundingSphere.radius * brain.scale.x * 2.7);
      const position = center.clone().addScaledVector(direction, distance);
      ray.set(position, center.clone().sub(position).normalize());
      const hit = ray.intersectObjects(
        parcels.filter((mesh) => mesh.visible),
        false,
      )[0];
      const isolated = hit && hit.object !== p;
      if (isolated) for (const mesh of parcels) mesh.visible = mesh === p;
      tween = null;
      camera.up.set(0, 1, 0);
      camera.position.copy(position);
      controls.target.copy(center);
      controls.update();
      $('brainView').value = 'focus';
      $('sceneLabel').textContent =
        p.userData.hemisphere.toUpperCase() + ' HEMISPHERE / Region focus';
      $('sceneCaption').textContent =
        (isolated ? 'Isolated ' + pretty(p) : 'Showing ' + p.userData.hemisphere + ' hemisphere') +
        ' · Reset view restores the full cortex.';
    } else {
      const direction = camera.position.clone().sub(controls.target).normalize();
      animateTo(center.clone().addScaledVector(direction, 1.9), center, 800);
      $('brainView').value = 'focus';
      $('sceneLabel').textContent = 'SELECTED REGION / CORTICAL SURFACE';
    }
  }
  $('hover').hidden = true;
  humanModes?.setRegion(p);
  updateVRLabel();
}
function updateMeta() {
  const m = manifest.find((x) => x.gene === currentGene);
  if (!m) {
    $('explore').textContent = 'No qualifying candidate';
    $('geneMeta').textContent = 'No gene meets the current ranking and filter.';
    $('proteinSource').replaceChildren();
    return;
  }
  const [type, description] = geneInfo[currentGene] || ['Protein structure', ''];
  const overview = $('proteinOverview');
  overview.replaceChildren();
  const heading = document.createElement('h2');
  heading.textContent = currentGene + ' · ' + type;
  const model = document.createElement('p');
  model.textContent =
    (m.predicted ? 'AlphaFold prediction' : 'Experimental structure') +
    ' · ' +
    m.residues.toLocaleString() +
    ' Cα positions' +
    (m.fragment ? ' · partial structure' : '');
  overview.append(heading, model);
  $('geneMeta').innerHTML =
    mode === 'brain'
      ? `<strong>${currentGene}</strong> · ${m.predicted ? 'predicted protein' : 'experimental protein'}${m.fragment ? ' · fragment' : ''}`
      : `<strong>${currentGene} · ${type}</strong>${m.predicted ? 'AlphaFold prediction' : 'Experimental structure'} · ${m.fragment ? 'partial structure' : 'reference-sequence model'}<br>${m.residues.toLocaleString()} Cα positions${currentGene === 'WDFY3' ? ' · first NMR conformer' : ''}`;
  const link = m.predicted
    ? `https://alphafold.ebi.ac.uk/entry/${uniprot[currentGene]}`
    : pdbIds[currentGene]
      ? `https://www.rcsb.org/structure/${pdbIds[currentGene]}`
      : null;
  $('proteinSource').replaceChildren();
  const p = $('proteinSource');
  p.append(`${currentGene}: ${m.predicted ? 'predicted' : 'experimental'} model. `);
  if (link) {
    const a = document.createElement('a');
    a.href = link;
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.textContent = 'Original database entry';
    p.append(a, document.createElement('br'));
  } else
    p.append(
      'Original archive metadata is incomplete; further construct/species verification is required. ',
    );
  const a = document.createElement('a');
  a.href = 'assets/' + m.file;
  a.download = m.file;
  a.textContent = 'Download original structure';
  p.append(a);
  if (mode === 'protein') {
    $('sceneCaption').textContent = `${currentGene} · reference protein structure`;
    $('regionTitle').textContent = currentGene;
    $('regionDescription').textContent = description;
  } else $('explore').innerHTML = 'Explore ' + currentGene + ' ';
}
function confidenceColor(score) {
  return score >= 90
    ? new THREE.Color('#4895f5')
    : score >= 70
      ? new THREE.Color('#65d7e8')
      : score >= 50
        ? new THREE.Color('#e9c77b')
        : new THREE.Color('#df847b');
}
function drawProtein(data) {
  currentProteinData = data;
  $('proteinConfidenceControl').hidden = !data.predicted;
  const hideLow = data.predicted && !$('showLowConfidence').checked;
  disposeGroup(molecule);
  const coords = data.chains.flat();
  const displayed = hideLow ? coords.filter((p) => p[3] >= 50) : coords;
  const framing = displayed.length ? displayed : coords;
  const center = new THREE.Vector3();
  framing.forEach((p) => center.add(new THREE.Vector3(...p)));
  center.divideScalar(framing.length);
  let radius = 0;
  framing.forEach((p) => (radius = Math.max(radius, new THREE.Vector3(...p).distanceTo(center))));
  const scale = 1 / Math.max(radius, 1);
  let low = 0;
  for (const [ci, chain] of data.chains.entries()) {
    const positions = [],
      colors = [];
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1],
        b = chain[i];
      const av = new THREE.Vector3(a[0], a[1], a[2]),
        bv = new THREE.Vector3(b[0], b[1], b[2]);
      if (av.distanceTo(bv) > 6 || (hideLow && (a[3] < 50 || b[3] < 50))) continue;
      if (!data.predicted || (a[3] >= 50 && b[3] >= 50)) continue;
      for (const v of [a, b]) {
        const p = new THREE.Vector3(v[0], v[1], v[2]).sub(center).multiplyScalar(scale);
        positions.push(p.x, p.y, p.z);
        const c = data.predicted
          ? confidenceColor(v[3])
          : new THREE.Color(palette[ci % palette.length]);
        colors.push(c.r, c.g, c.b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    if (positions.length)
      molecule.add(
        new THREE.LineSegments(
          geometry,
          new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92 }),
        ),
      );
    // Smooth backbone tubes for reliable stretches; chain breaks and uncertain regions remain visibly distinct.
    let segment = [],
      segScores = [];
    const flush = () => {
      if (segment.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(segment);
        const g = new THREE.TubeGeometry(
          curve,
          Math.min(segment.length * 2, 1200),
          0.009,
          6,
          false,
        );
        if (data.predicted) {
          const colors = [];
          for (let n = 0; n < g.attributes.position.count; n++) {
            const t = Math.floor(n / 7) / g.parameters.tubularSegments;
            const c = confidenceColor(
              segScores[Math.min(segScores.length - 1, Math.round(t * (segScores.length - 1)))],
            );
            colors.push(c.r, c.g, c.b);
          }
          g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        }
        const mat = new THREE.MeshStandardMaterial({
          color: data.predicted ? '#ffffff' : palette[ci % palette.length],
          vertexColors: data.predicted,
          roughness: 0.45,
          metalness: 0.1,
        });
        molecule.add(new THREE.Mesh(g, mat));
      }
      segment = [];
      segScores = [];
    };
    for (let i = 0; i < chain.length; i++) {
      const p = chain[i],
        v = new THREE.Vector3(p[0], p[1], p[2]).sub(center).multiplyScalar(scale);
      if (data.predicted && p[3] < 50) {
        flush();
        continue;
      }
      if (segment.length && v.distanceTo(segment.at(-1)) > 6 * scale) flush();
      segment.push(v);
      segScores.push(p[3]);
    }
    flush();
  }
  for (const p of coords) if (p[3] < 50) low++;
  currentLowPercent = Math.round((low / coords.length) * 100);
  const panel = document.createElement('div');
  panel.id = 'confidenceText';
  panel.textContent = data.predicted
    ? `${currentLowPercent}% of residues have very low local confidence (<50). ${hideLow ? 'These are hidden; use the checkbox to show the full chain.' : 'The full chain is shown; thin coral traces have very low confidence.'}`
    : 'Backbone trace from experimental coordinates. Distinct chains are colored separately.';
  document.querySelector('#confidenceText')?.remove();
  document.querySelector('.confidence')?.remove();
  if (data.predicted) {
    const legend = document.createElement('div');
    legend.className = 'confidence';
    ['#4895f5', '#65d7e8', '#e9c77b', '#df847b'].forEach((c) => {
      const s = document.createElement('span');
      s.style.background = c;
      legend.append(s);
    });
    $('geneMeta').append(legend);
  }
  $('geneMeta').append(panel);
}
function makeCell() {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#6faaa5',
    transparent: true,
    opacity: 0.1,
    roughness: 0.6,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  cell.add(new THREE.Mesh(new THREE.SphereGeometry(1.5, 32, 24), m));
  const nucleus = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 24, 16),
    new THREE.MeshPhysicalMaterial({
      color: '#b6a5d0',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  cell.add(nucleus);
  for (let k = 0; k < 9; k++) {
    const a = (k * Math.PI * 2) / 9;
    const pts = [
      new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(1.1),
      new THREE.Vector3(Math.cos(a) * 2, Math.sin(a) * 1.6, 0.2),
      new THREE.Vector3(Math.cos(a) * 2.9, Math.sin(a) * 2.1, -0.1),
    ];
    cell.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.045, 6, false),
        new THREE.MeshStandardMaterial({ color: '#6faaa5', transparent: true, opacity: 0.3 }),
      ),
    );
  }
}
makeCell();
async function loadProtein() {
  const token = ++proteinToken;
  $('loading').hidden = false;
  $('loading').textContent = 'Loading ' + currentGene + ' structure…';
  try {
    const response = await fetch(`assets/${currentGene}.json`);
    if (!response.ok) throw Error('Structure unavailable');
    const data = await response.json();
    if (token !== proteinToken) return;
    updateMeta();
    drawProtein(data);
    $('loading').hidden = true;
    updateVRLabel();
  } catch (e) {
    $('loading').textContent = e.message;
  }
}
function enterProtein(requestedGene = currentGene) {
  if (busy || !manifest.some((m) => m.gene === requestedGene)) return;
  currentGene = requestedGene;
  if (!selected) {
    const entry = parcels.find(
      (x) => x.userData.name === 'postcentral' && x.userData.hemisphere === 'right',
    );
    if (!entry) return;
    chooseRegion(entry, false);
  }
  busy = true;
  expressionPanel?.setLocked(true);
  controls.enabled = false;
  $('brainView').disabled = true;
  $('reset').disabled = true;
  controls.autoRotate = false;
  $('rotate').setAttribute('aria-pressed', 'false');
  setHint('Opening protein structure');
  const finish = () => {
    mode = 'protein';
    $('brainView').disabled = true;
    brain.visible = false;
    cell.visible = false;
    grid.visible = ring.visible = false;
    molecule.visible = true;
    document.querySelector('.right').scrollTop = 0;
    document.body.classList.add('protein');
    $('brainNav').classList.remove('active');
    $('proteinNav').classList.add('active');
    $('back').hidden = false;
    $('headline').innerHTML = 'Protein<br>structure';
    $('intro').textContent =
      'Inspect the selected protein structure. Colors on predicted models show local confidence.';
    $('detailEyebrow').textContent = 'Protein structure';
    $('detailTag').textContent = 'Protein';
    $('sceneLabel').textContent = 'Protein structure · Cα backbone';
    $('sceneCaption').textContent = `${currentGene} · reference protein structure`;
    $('contextText').textContent =
      'Independent protein structure; regional RNA evidence remains available under Details.';
    $('step1').classList.remove('current');
    $('step3').classList.add('current');
    $('explore').innerHTML = 'Recenter protein ';
    controls.target.set(0, 1.35, 0);
    if (!renderer.xr.isPresenting) camera.position.copy(defaultCamera());
    setHint('Drag to rotate · +/− to zoom · select another protein to compare');
    busy = false;
    expressionPanel?.setLocked(false);
    controls.enabled = !renderer.xr.isPresenting;
    $('reset').disabled = false;
    const select = $('geneSelect');
    select.replaceChildren(
      ...manifest.map((m) => {
        const option = document.createElement('option');
        option.value = m.gene;
        option.textContent = m.gene;
        return option;
      }),
    );
    select.disabled = false;
    select.value = currentGene;
    select.onchange = () => {
      currentGene = select.value;
      updateMeta();
      loadProtein();
    };
    loadProtein();
  };
  if (renderer.xr.isPresenting || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finish();
    return;
  }
  const target = selected.userData.center.clone().applyMatrix4(brain.matrixWorld);
  animateTo(target.clone().add(new THREE.Vector3(0, 0.1, 0.35)), target, 1000, () => {
    brain.visible = false;
    cell.visible = true;
    $('sceneLabel').textContent = 'REPRESENTATIVE CELL / SCHEMATIC';
    $('step2').classList.add('current');
    camera.position.set(0, 1.6, 4);
    controls.target.set(0, 1.35, 0);
    animateTo(new THREE.Vector3(0, 1.35, 0.6), new THREE.Vector3(0, 1.35, 0), 1100, () => {
      $('step2').classList.remove('current');
      finish();
    });
  });
}
function returnBrain() {
  $('geneSelect').onchange = () => expressionPanel?.selectGene($('geneSelect').value);
  proteinToken++;
  mode = 'brain';
  $('brainView').disabled = false;
  $('reset').disabled = false;
  busy = false;
  expressionPanel?.setLocked(false);
  controls.enabled = !renderer.xr.isPresenting;
  tween = null;
  brain.visible = true;
  grid.visible = ring.visible = false;
  molecule.visible = cell.visible = false;
  document.querySelector('.right').scrollTop = 0;
  document.body.classList.remove('protein');
  $('brainNav').classList.add('active');
  $('proteinNav').classList.remove('active');
  $('headline').innerHTML = 'Human cortex';
  $('intro').textContent = 'Regional RNA measurements for 20 autism-associated genes.';
  $('back').hidden = true;
  $('detailEyebrow').textContent = 'Regional candidates';
  $('detailTag').textContent = 'Human RNA';
  showBrainOrientation();
  $('sceneCaption').textContent = 'BigBrain cortical surface · DKT anatomical regions';
  $('step1').classList.add('current');
  $('step2').classList.remove('current');
  $('step3').classList.remove('current');
  $('explore').innerHTML = 'Explore protein ';
  $('contextText').textContent =
    'Mint marks the selected region. RNA values are shown in nTPM in the evidence panel.';
  $('loading').hidden = true;
  if (selected) chooseRegion(selected, false);
  controls.target.set(0, 1.35, 0);
  if (!renderer.xr.isPresenting) restoreCortexView();
  else for (const mesh of parcels) mesh.visible = true;
  listRegions();
  updateMeta();
  setHint('Drag to rotate · +/− to zoom · click a region to select');
  humanModes?.setMode('hpa');
  updateVRLabel();
}
function pointerHits(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouse.set(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  ray.setFromCamera(mouse, camera);
  return ray.intersectObjects(
    parcels.filter((mesh) => mesh.visible),
    false,
  )[0];
}
renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  down = null;
  if (mode === 'brain' && !busy) {
    const hit = pointerHits(e);
    if (hit) chooseRegion(hit.object);
  }
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (mode !== 'brain' || busy) return;
  const hit = pointerHits(e);
  $('hover').hidden = !hit;
  if (hit) {
    $('hover').textContent = pretty(hit.object) + ' · ' + hit.object.userData.hemisphere;
    $('hover').style.left = Math.min(e.clientX + 14, innerWidth - 230) + 'px';
    $('hover').style.top = e.clientY + 12 + 'px';
    renderer.domElement.style.cursor = 'pointer';
  } else renderer.domElement.style.cursor = 'grab';
});
renderer.domElement.addEventListener('pointerleave', () => ($('hover').hidden = true));
$('search').oninput = listRegions;
$('explore').onclick = () =>
  mode === 'brain' ? enterProtein() : animateTo(defaultCamera(), new THREE.Vector3(0, 1.35, 0));
$('back').onclick = returnBrain;
function zoomHuman(factor) {
  const offset = camera.position.clone().sub(controls.target),
    distance = offset.length();
  if (!distance || busy) return;
  offset.multiplyScalar(
    Math.max(controls.minDistance, Math.min(controls.maxDistance, distance * factor)) / distance,
  );
  camera.position.copy(controls.target).add(offset);
  controls.update();
}
$('showLowConfidence').onchange = () => {
  if (currentProteinData) drawProtein(currentProteinData);
};
$('zoomIn').onclick = () => zoomHuman(0.8);
$('zoomOut').onclick = () => zoomHuman(1.25);
$('brainNav').onclick = () => {
  if (manifest.length) returnBrain();
};
$('proteinNav').onclick = async () => {
  if (manifest.length && mode === 'brain') {
    if (humanModes && humanModes.mode !== 'hpa') await humanModes.setMode('hpa');
    enterProtein('NRXN1');
  }
};
$('reset').onclick = () => {
  if (mode === 'brain') {
    $('brainView').value = 'right';
    restoreCortexView();
    humanModes?.refreshSurface();
  } else animateTo(defaultCamera(), new THREE.Vector3(0, 1.35, 0));
};
$('rotate').onclick = () => {
  controls.autoRotate = !controls.autoRotate;
  $('rotate').setAttribute('aria-pressed', String(controls.autoRotate));
};
$('fullscreen').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
};
$('sourcesButton').onclick = () => $('about').showModal();
$('closeAbout').onclick = () => $('about').close();
// Headset interaction: controller raycasting and large world-space action buttons.
function textTexture(text) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#142b35';
  ctx.fillRect(0, 0, 1024, 160);
  ctx.strokeStyle = '#6fa99f';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 1016, 152);
  ctx.fillStyle = '#c3f5e8';
  ctx.font = '42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 80);
  return new THREE.CanvasTexture(c);
}
const vrUI = new THREE.Group();
vrUI.visible = false;
scene.add(vrUI);
function addVRButton(text, x, action) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 0.13),
    new THREE.MeshBasicMaterial({ map: textTexture(text), side: THREE.DoubleSide }),
  );
  m.position.set(x, 0.85, 1.1);
  m.userData.action = action;
  vrUI.add(m);
  vrButtons.push(m);
  return m;
}
const vrLabel = addVRButton('Select a brain region', 0, () =>
  mode === 'brain' ? enterProtein() : returnBrain(),
);
addVRButton('Brain atlas', -0.8, returnBrain);
addVRButton('Next gene', 0.8, () => {
  const records = expressionPanel?.records || [];
  if (!records.length) return;
  const i = records.findIndex((x) => x.gene === currentGene);
  expressionPanel.selectGene(records[(i + 1) % records.length].gene);
});
const vrStatus = new THREE.Mesh(
  new THREE.PlaneGeometry(1.7, 0.53),
  new THREE.MeshBasicMaterial({
    map: textTexture('Human cortex · reference anatomy'),
    side: THREE.DoubleSide,
  }),
);
vrStatus.position.set(0, 2.14, 1.1);
vrUI.add(vrStatus);
function updateVRLabel() {
  const records = expressionPanel?.records || [],
    record = expressionPanel?.currentRecord;
  const text =
    mode === 'protein'
      ? currentGene + ' · return to brain'
      : selected && records.length
        ? currentGene + ' → protein'
        : selected
          ? 'No regional RNA evidence'
          : 'Select a region → gene list';
  vrLabel.material.map.dispose();
  vrLabel.material.map = textTexture(text);
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 400;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#10232d';
  ctx.fillRect(0, 0, 1280, 400);
  ctx.strokeStyle = '#508478';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, 1274, 394);
  ctx.fillStyle = '#c3f5e8';
  ctx.textAlign = 'left';
  const model = manifest.find((x) => x.gene === currentGene);
  const lines =
    mode === 'protein' && model
      ? [
          currentGene +
            ' · ' +
            (model.predicted ? 'AlphaFold prediction' : 'Experimental structure') +
            (model.fragment ? ' · FRAGMENT' : ''),
          (record
            ? record.nTPM.toFixed(1) + ' nTPM · source-area gene RNA'
            : 'Gene RNA evidence unavailable') + '; independent model.',
          'RNA evidence does not localize protein molecules.',
        ]
      : selected
        ? [
            pretty(selected) + ' · ' + records.length + ' gene RNAs',
            record
              ? currentGene +
                ': ' +
                (expressionPanel.records
                  .find((r) => r.gene === currentGene)
                  ?.enrichment?.toFixed(2) || '?') +
                'x regional enrichment · ' +
                (expressionPanel.region.match === 'named' ? 'named region' : 'approximate region')
              : 'No eligible measured gene under this filter.',
            'Genes: ' +
              records
                .slice(0, 6)
                .map((x) => x.gene)
                .join(', '),
            records.length > 6
              ? 'Also: ' +
                records
                  .slice(6, 12)
                  .map((x) => x.gene)
                  .join(', ')
              : 'Next gene cycles the measured list.',
            'HPA human RNA; same evidence on both sides.',
            'Next gene cycles all; protein placement is illustrative.',
          ]
        : [
            'BigBrain human cortex · select a labeled region',
            'Human RNA data linked by anatomical names.',
            'Not measured in this reference specimen.',
          ];
  lines.forEach((line, i) => {
    ctx.font = (i === 0 ? 'bold 37px' : '30px') + ' sans-serif';
    ctx.fillText(line, 35, 55 + i * 58, 1210);
  });
  if (mode === 'protein' && model?.predicted) {
    ctx.font = '28px sans-serif';
    ctx.fillStyle = '#b5c8d0';
    ctx.fillText(currentLowPercent + '% of residues have very low local confidence.', 35, 250);
    ['#4895f5', '#65d7e8', '#e9c77b', '#df847b'].forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(35 + i * 300, 280, 285, 20);
    });
    ctx.fillStyle = '#b5c8d0';
    ctx.font = '26px sans-serif';
    ctx.fillText(
      'High ≥90                 70–90                   50–70                   Very low <50',
      35,
      337,
    );
    ctx.fillText('Coral coordinates are uncertain; domain placement needs validation.', 35, 377);
  } else if (mode === 'protein' && model) {
    ctx.fillStyle = '#b5c8d0';
    ctx.font = '29px sans-serif';
    ctx.fillText(
      model.fragment
        ? 'Partial / engineered structure, not the complete protein.'
        : 'Cα backbone trace from reference coordinates.',
      35,
      260,
    );
    if (currentGene === 'WDFY3') ctx.fillText('FYVE domain only · first NMR conformer.', 35, 310);
  }
  vrStatus.material.map.dispose();
  vrStatus.material.map = new THREE.CanvasTexture(c);
}
for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  rig.add(controller);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: '#9de8dd' }),
  );
  line.scale.z = 6;
  line.visible = false;
  renderer.xr.addEventListener('sessionstart', () => {
    line.visible = true;
  });
  renderer.xr.addEventListener('sessionend', () => {
    line.visible = false;
  });
  controller.add(line);
  controller.addEventListener('squeezestart', () => {
    const g = mode === 'brain' ? brain : molecule;
    g.scale.setScalar(g.scale.x > 1.2 ? 0.8 : g.scale.x + 0.3);
  });
  controller.addEventListener('selectstart', () => {
    const rot = new THREE.Matrix4().extractRotation(controller.matrixWorld);
    ray.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    ray.ray.direction.set(0, 0, -1).applyMatrix4(rot);
    const hits = ray.intersectObjects(
      [...vrButtons, ...(mode === 'brain' ? parcels.filter((mesh) => mesh.visible) : [])],
      false,
    );
    if (!hits.length) return;
    const obj = hits[0].object;
    if (obj.userData.action) obj.userData.action();
    else if (selected === obj) enterProtein();
    else chooseRegion(obj, false);
  });
}
let vrButton;
async function syncVRAvailability() {
  const available = await immersiveVRAvailable(navigator.xr);
  if (available && !vrButton) {
    vrButton = VRButton.createButton(renderer);
    document.body.append(vrButton);
  } else if (!available && vrButton && !renderer.xr.isPresenting) {
    vrButton.remove();
    vrButton = null;
  }
}
syncVRAvailability();
navigator.xr?.addEventListener('devicechange', syncVRAvailability);
renderer.xr.addEventListener('sessionstart', () => {
  if (busy) returnBrain();
  vrUI.visible = true;
  tween = null;
  for (const mesh of parcels) mesh.visible = true;
  updateVRLabel();
  controls.enabled = false;
  rig.position.set(0, 0, 2.8);
  camera.position.set(0, 0, 0);
  camera.clearViewOffset();
  $('hover').hidden = true;
});
renderer.xr.addEventListener('sessionend', () => {
  vrUI.visible = false;
  controls.enabled = true;
  rig.position.set(0, 0, 0);
  resize();
  if (mode === 'brain') restoreCortexView();
  else camera.position.copy(defaultCamera());
});
async function init() {
  try {
    const [atlas, p, expression, ranking] = await Promise.all([
      fetch('assets/brain.json').then((r) => {
        if (!r.ok) throw Error('Brain asset unavailable');
        return r.json();
      }),
      fetch('assets/proteins.json').then((r) => r.json()),
      fetch('assets/expression.json').then((r) => {
        if (!r.ok) throw Error('Expression evidence unavailable');
        return r.json();
      }),
      fetch('assets/regional-ranking.json').then((r) => {
        if (!r.ok) throw Error('Regional ranking evidence unavailable');
        return r.json();
      }),
    ]);
    if (atlas.version !== 2) throw Error('Brain data format is outdated. Refresh this page.');
    const response = await fetch('assets/' + atlas.binary);
    if (!response.ok) throw Error('Anatomical surface unavailable');
    const binary = await response.arrayBuffer();
    manifest = p;
    const all = new THREE.Box3();
    const atlasToWorld = new THREE.Matrix4()
      .makeRotationX(-Math.PI / 2)
      .scale(new THREE.Vector3(0.009, 0.009, 0.009));
    for (const part of atlas.regions) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array(binary, part.positionOffset, part.vertexCount * 3),
          3,
        ),
      );
      geometry.setAttribute(
        'normal',
        new THREE.BufferAttribute(
          new Float32Array(binary, part.normalOffset, part.vertexCount * 3),
          3,
        ),
      );
      geometry.setIndex(
        new THREE.BufferAttribute(new Uint32Array(binary, part.indexOffset, part.indexCount), 1),
      );
      geometry.applyMatrix4(atlasToWorld);
      geometry.computeBoundingBox();
      all.union(geometry.boundingBox);
      const material = new THREE.MeshStandardMaterial({
        color: cortexColor,
        roughness: 0.74,
        metalness: 0,
        transparent: false,
        opacity: 1,
        side: THREE.FrontSide,
      });
      const outward = new THREE.Vector3(),
        va = new THREE.Vector3(),
        vb = new THREE.Vector3(),
        vc = new THREE.Vector3(),
        positions = geometry.attributes.position,
        index = geometry.index;
      for (let i = 0; i < index.count; i += 3) {
        va.fromBufferAttribute(positions, index.getX(i));
        vb.fromBufferAttribute(positions, index.getX(i + 1)).sub(va);
        vc.fromBufferAttribute(positions, index.getX(i + 2)).sub(va);
        outward.add(vb.cross(vc));
      }
      if (outward.lengthSq() < 1e-12) outward.set(part.hemisphere === 'left' ? -1 : 1, 0, 0);
      outward.normalize();
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData = {
        id: part.id,
        name: part.name,
        hemisphere: part.hemisphere,
        color: cortexColor,
        outward,
        center: geometry.boundingBox.getCenter(new THREE.Vector3()),
      };
      brain.add(mesh);
      parcels.push(mesh);
    }
    const center = all.getCenter(new THREE.Vector3());
    for (const m of parcels) {
      m.geometry.translate(-center.x, -center.y, -center.z);
      m.userData.center.sub(center);
    }
    brain.updateMatrixWorld(true);
    manifest.sort((a, b) => a.gene.localeCompare(b.gene));
    expressionPanel = new ExpressionPanel(
      expression,
      manifest,
      (gene) => {
        currentGene = gene;
        if (mode === 'protein' && !gene) returnBrain();
        updateMeta();
        updateVRLabel();
        if (mode === 'protein' && gene) loadProtein();
      },
      ranking,
    );
    document.body.classList.add('expression-ready');
    const initial = parcels.find(
      (x) => x.userData.name === 'postcentral' && x.userData.hemisphere === 'right',
    );
    chooseRegion(initial, false);
    showBrainOrientation();
    $('loading').hidden = true;
    camera.position.copy(defaultCamera());
    humanModes = new HumanDataModes({
      pretty,
      native: () => {
        if (selected) chooseRegion(selected, false);
      },
      restoreView: () => {
        if (mode === 'brain') restoreCortexView();
      },
      selectRegion: (name, hemisphere) => {
        const p = parcels.find(
          (p) => p.userData.name === name && p.userData.hemisphere === hemisphere,
        );
        if (p) chooseRegion(p, false);
      },
      caption: (text) => {
        $('sceneCaption').textContent = text;
      },
      paint: (colorFor, opacity = 1) => {
        for (const p of parcels) {
          const color = colorFor ? colorFor(p) : p === selected ? '#85cebd' : cortexColor;
          p.userData.displayColor = color;
          p.material.color.set(color);
          p.material.emissive.set(p === selected ? color : '#000000');
          p.material.emissiveIntensity = p === selected ? 0.08 : 0;
          p.material.transparent = opacity < 1;
          p.material.opacity = opacity;
          p.material.depthWrite = opacity === 1;
        }
        listRegions();
      },
    });
    humanModes.selected = selected;
    $('humanMode').disabled = false;
    const requestedHumanMode = new URLSearchParams(location.search).get('humanMode');
    if (['anatomy', 'allen', 'cells', 'ish'].includes(requestedHumanMode))
      humanModes.setMode(requestedHumanMode);
    window.neuroatlas = {
      getState: () => ({
        mode,
        selectedRegion: selected ? pretty(selected) : null,
        currentGene,
        parcels: parcels.length,
        proteins: manifest.length,
        molecularObjects: molecule.children.length,
        brainVisible: brain.visible,
        busy,
        regionGeneCount: expressionPanel?.records.length || 0,
        expressionMatch: expressionPanel?.region?.match || null,
      }),
      selectRegion: (name) => {
        const p = parcels.find((x) => x.userData.name === name);
        if (p) chooseRegion(p);
      },
      enterProtein,
      returnBrain,
    };
  } catch (e) {
    $('loading').hidden = false;
    $('loading').textContent = 'Could not load the model: ' + e.message;
    console.error(e);
  }
}
init();
renderer.setAnimationLoop(() => {
  if (document.body.dataset.atlas !== 'human' || humanModes?.studyView) return;
  if (tween && !renderer.xr.isPresenting) {
    const t = Math.min((performance.now() - tween.start) / tween.duration, 1),
      s = t * t * (3 - 2 * t);
    camera.position.lerpVectors(tween.from, tween.to, s);
    controls.target.lerpVectors(tween.tf, tween.tt, s);
    if (t === 1) {
      const done = tween.done;
      tween = null;
      done?.();
    }
  }
  if (!renderer.xr.isPresenting) controls.update();
  renderer.render(scene, camera);
});
