import * as THREE from 'three';
import { fitDistance, wheelZoomRequested } from './viewer-utils.js?v=black-1';
import { selectedSurfaceIndices, isSelectionBorder } from './mouse-selection.js';
import { createMouseCells } from './mouse-cells.js?v=fine-1';
import { createCutaway } from './mouse-cutaway.js?v=grid-9';
import { corticalLayers } from './mouse-cutaway-utils.js';
import { applyBrainOpacity } from './brain-display.js?v=2';
import { createMouseExpression } from './mouse-expression.js?v=black-1';
import { OrbitControls } from './assets/OrbitControls.js';
import { planes, voxelOffset, slicePixelToVoxel, regionValues } from './mouse-annotation-utils.js';

const $ = (id) => document.getElementById(id),
  ASSETS = 'assets/mouse-ccf/';
let expression,
  cutaway,
  cells,
  selectionMask,
  selectionScene,
  selectionTarget,
  outlineScene,
  outlineCamera,
  outlineMaterial;
let outlinedRegion = null;
let metadata, annotation, volume, labels, regions, parts, renderer, scene, camera, controls, mesh;
let frame = 0,
  needsRender = true,
  rendering = false,
  pending,
  active = false,
  selected = null,
  point = null,
  isolated = false,
  browseAll = false;
let byValue,
  byId,
  baseIndices,
  faceValues,
  colors,
  selectedValues = new Set();
const selectedSlices = {},
  ray = new THREE.Raycaster(),
  pointer = new THREE.Vector2();
async function response(path) {
  const r = await fetch(ASSETS + path);
  if (!r.ok) throw Error(`Mouse asset unavailable (${r.status})`);
  return r;
}
async function unpack(path) {
  const r = await response(path);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function requestRender() {
  needsRender = true;
  if (active && renderer && !frame && !rendering && !document.hidden)
    frame = requestAnimationFrame(animate);
}
function applyMouseResolution() {
  const quality = $('mouseRenderQuality');
  if (!renderer || !quality) return;
  quality.parentElement.hidden = !cells?.active;
  const cap = cells?.active && quality.value === 'balanced' ? 1.25 : 2;
  const ratio = Math.min(devicePixelRatio, cap);
  if (renderer.getPixelRatio() !== ratio) {
    renderer.setPixelRatio(ratio);
    resize();
  }
}
function resize() {
  if (!renderer) return;
  const rect = $('mouseScene').getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  renderer.setSize(rect.width, rect.height);
  requestRender();
  if (selectionTarget) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    selectionTarget.setSize(size.x, size.y);
    outlineMaterial.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    outlineMaterial.uniforms.radius.value = 2 * renderer.getPixelRatio();
  }
}
function fit(box) {
  resize();
  const target = box.getCenter(new THREE.Vector3());
  const direction = new THREE.Vector3(1.1, 0.75, 1.4).normalize();
  const distance = fitDistance(
    box.getSize(new THREE.Vector3()).toArray(),
    direction.toArray(),
    THREE.MathUtils.degToRad(camera.fov),
    camera.aspect,
  );
  controls.target.copy(target);
  camera.up.set(0, 1, 0);
  camera.position.copy(target).addScaledVector(direction, distance);
  controls.autoRotate = false;
  $('mouseRotate').setAttribute('aria-pressed', 'false');
  controls.update();
}
function reset() {
  if (!mesh) return;
  cutaway?.close();
  cells?.clearFilters();
  $('mouseRegionSearch').value = '';
  browseAll = false;
  delete selectedSlices.coronal;
  selectRegion(null, null, true);
  fit(mesh.geometry.boundingBox);
}
function updateGeometry() {
  if (!mesh) return;
  requestRender();
  mesh.visible = !cells?.active || cells.contextVisible;
  const index = mesh.geometry.index.array,
    positions = mesh.geometry.attributes.position.array;
  let indexOffset = 0;
  const box = new THREE.Box3(),
    v = new THREE.Vector3();
  for (const part of parts) {
    const included = !isolated || selectedValues.has(part.value),
      highlight = !selected || selectedValues.has(part.value);
    const color = new THREE.Color(
      cells?.active
        ? '#dedede'
        : expression?.colorForRegion(byValue.get(part.value)) || byValue.get(part.value).color,
    );
    if (!expression?.active && selected && !highlight) color.multiplyScalar(0.6);
    if (!expression?.active && selected && highlight) color.lerp(new THREE.Color('#ffffff'), 0.28);
    for (let i = part.vertex_start * 3, end = i + part.vertex_count * 3; i < end; i += 3) {
      colors[i] = color.r;
      colors[i + 1] = color.g;
      colors[i + 2] = color.b;
    }
    if (!included) continue;
    index.set(
      baseIndices.subarray(part.index_start, part.index_start + part.index_count),
      indexOffset,
    );
    faceValues.fill(part.value, indexOffset / 3, (indexOffset + part.index_count) / 3);
    indexOffset += part.index_count;
    if (isolated)
      for (let i = part.vertex_start * 3, end = i + part.vertex_count * 3; i < end; i += 3)
        box.expandByPoint(v.fromArray(positions, i));
  }
  mesh.geometry.index.needsUpdate = true;
  mesh.geometry.attributes.color.needsUpdate = true;
  mesh.geometry.setDrawRange(0, indexOffset);
  $('mouseIsolate').disabled = !selected;
  $('mouseIsolate').setAttribute('aria-pressed', String(isolated));
  $('mouseIsolate').textContent = isolated ? 'Show whole brain' : 'Isolate region';
  $('mouseSurfaceLabel').textContent = cells?.active
    ? 'ABC Atlas · Zhuang-ABCA-2 · registered cell centers'
    : expression?.active
      ? `${expression.gene} · RNA source-region summaries (earlier boundaries)`
      : selected
        ? `${selected.abbreviation} · ${selected.name}`
        : 'Allen CCFv3 · labeled anatomy';
  document.querySelector('.mouse-surface-caption p').textContent = cells?.active
    ? 'Recorded coronal sections: gaps and warped layers are retained. Round dots mark cell centers, not cell shapes. Gray is reference anatomy.'
    : 'Allen CCFv3 anatomical region colors. Drag to rotate; +/− or Ctrl/⌘ + scroll to zoom.';
  if (outlinedRegion !== selected) {
    outlinedRegion = selected;
    selectionMask.geometry.setIndex(
      new THREE.BufferAttribute(selectedSurfaceIndices(parts, baseIndices, selectedValues), 1),
    );
  }
  selectionMask.visible = Boolean(selected) && mesh.visible;
  if (isolated && !box.isEmpty()) fit(box);
}
function showRegionInfo(message) {
  const panel = $('mouseRegionInfo');
  panel.replaceChildren();
  if (!selected) {
    panel.append(
      el('h3', message ? 'No labeled region here' : 'Select a region'),
      el('p', message || 'Click the 3D brain, select a name, or click inside a slice.'),
    );
    return;
  }
  const identity = el('div', undefined, 'mouse-region-identity'),
    swatch = el('span', undefined, 'mouse-region-swatch');
  swatch.style.background = selected.color;
  identity.append(swatch, el('span', `${selected.abbreviation} · ${selected.identifier}`));
  panel.append(identity, el('h3', selected.name));
  panel.append(
    el(
      'p',
      selected.path
        .map((id) => byId.get(id)?.name)
        .filter(Boolean)
        .join(' › '),
      'mouse-region-path',
    ),
  );
  panel.append(el('p', 'Allen CCFv3 2020 anatomical annotation', 'mouse-region-provenance'));
  const layers = corticalLayers(selected, regions);
  if (layers.length) {
    const label = el('label', 'Cortical layer (Allen annotation)'),
      select = el('select');
    select.id = 'mouseCorticalLayer';
    label.htmlFor = select.id;
    const prompt = el('option', 'Choose an annotated layer');
    prompt.value = '';
    select.append(prompt);
    for (const layer of layers) {
      const option = el('option', layer.name);
      option.value = String(layer.value);
      option.selected = layer.value === selected.value;
      select.append(option);
    }
    select.onchange = () => {
      if (select.value) selectRegion(byValue.get(Number(select.value)));
    };
    panel.append(
      label,
      select,
      el(
        'p',
        'Choose a layer, then use Isolate region to see its complete boundary. Only layers present in this annotation are listed.',
      ),
    );
  }
}
function selectRegion(region, voxel = null, clearing = false) {
  selected = region;
  selectedValues = region ? regionValues(region) : new Set();
  point = voxel || region?.representative_voxel || null;
  if (!region) isolated = false;
  if (point)
    for (const [name, view] of Object.entries(planes)) selectedSlices[name] = point[view.axis];
  showRegionInfo(
    region || clearing
      ? null
      : 'The clicked point is background or has no annotation in this sampled volume.',
  );
  expression?.setRegion(region);
  cells?.setRegion(region);
  updateGeometry();
  setPlane();
  renderRegionList();
}
function renderRegionList() {
  if (!regions) return;
  const list = $('mouseRegionList'),
    query = $('mouseRegionSearch').value.trim().toLowerCase();
  list.replaceChildren();
  const available = regions.filter((r) => r.value > 0 && r.descendant_voxel_count > 0),
    featured = ['Isocortex', 'HPF', 'TH', 'HY', 'STR', 'MB', 'P', 'MY', 'CB', 'OLF'];
  const matches = query
    ? available.filter((r) =>
        `${r.name} ${r.abbreviation} ${r.identifier}`.toLowerCase().includes(query),
      )
    : browseAll
      ? available
      : featured.map((name) => available.find((r) => r.abbreviation === name)).filter(Boolean);
  $('mouseRegionCount').textContent =
    query || browseAll
      ? `${matches.length} matching regions${matches.length > 80 ? ' · first 80 shown; type to narrow' : ''}`
      : 'Start with a major region, or search by name.';
  for (const region of matches.slice(0, 80)) {
    const button = el('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(selected?.value === region.value));
    const swatch = el('span', undefined, 'mouse-region-swatch');
    swatch.style.background = region.color;
    const text = el('span', region.name);
    text.append(el('small', region.abbreviation));
    button.append(swatch, text);
    button.onclick = () => selectRegion(region);
    list.append(button);
  }
  if (!matches.length) list.append(el('p', 'No matching sampled regions. Try another name.'));
  $('mouseBrowseRegions').textContent = browseAll
    ? 'Show major regions'
    : `Browse all ${available.length} regions`;
}
function drawSlice() {
  if (!volume || !labels) return;
  const plane = $('mousePlane').value,
    view = planes[plane],
    shape = metadata.preview_dimensions,
    index = Number($('mouseSlicePosition').value);
  selectedSlices[plane] = index;
  const width = shape[view.u],
    height = shape[view.v],
    canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const selectionPixels = new Uint8Array(width * height);
  const context = canvas.getContext('2d'),
    image = context.createImageData(width, height),
    pos = [0, 0, 0],
    overlay = $('mouseShowLabels').checked;
  pos[view.axis] = index;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      pos[view.u] = x;
      pos[view.v] = height - 1 - y;
      const offset = voxelOffset(pos, shape),
        value = volume[offset],
        label = labels[offset],
        color = byValue.get(label)?.rgb;
      const alpha =
          overlay && label && color
            ? selected
              ? selectedValues.has(label)
                ? 0.65
                : 0.12
              : cells?.active
                ? 0.1
                : 0.36
            : 0,
        pixel = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++)
        image.data[pixel + channel] = value * (1 - alpha) + (color?.[channel] || 0) * alpha;
      selectionPixels[y * width + x] = selectedValues.has(label) ? 1 : 0;
      image.data[pixel + 3] = 255;
    }
  if (selected)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (isSelectionBorder(selectionPixels, width, height, x, y)) {
          const i = (y * width + x) * 4;
          image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
        }
  context.putImageData(image, 0, 0);
  // The cutaway uses the original anatomy raster, never projected dots.
  cutaway?.update(canvas);
  const display = $('mouseSlice');
  display.width = width * 6;
  display.height = height * 6;
  const ctx = display.getContext('2d');
  ctx.scale(6, 6);
  ctx.drawImage(canvas, 0, 0);
  const coverage = cells?.drawSlice(ctx, plane, index);
  $('sliceOverlay').hidden = !coverage;
  $('sliceCoverage').textContent = coverage || '';
  $('sliceRegion').textContent = selected?.name || 'Click the anatomy to identify a region';
  $('mouseExpandSlice').disabled = false;
  if (point && point[view.axis] === index) {
    const x = point[view.u] + 0.5,
      y = height - 1 - point[view.v] + 0.5;
    ctx.strokeStyle = '#ffffc2';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x - 5, y);
    ctx.lineTo(x + 5, y);
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y + 5);
    ctx.stroke();
  }
  display.setAttribute(
    'aria-label',
    `${plane} mouse brain slice ${index + 1} of ${shape[view.axis]}. Click to identify an Allen region.`,
  );
  $('mouseSliceReadout').textContent = `${index + 1} / ${shape[view.axis]}`;
  $('mouseSlicePosition').setAttribute(
    'aria-valuetext',
    `${plane} slice ${index + 1} of ${shape[view.axis]}`,
  );
  const affine = metadata.preview_affine_ras_mm,
    coordinate = affine[view.axis][view.axis] * index + affine[view.axis][3];
  $('mouseSliceCoordinate').textContent =
    `${view.coordinate} coordinate: ${coordinate.toFixed(2)} mm · source NIfTI frame`;
  cutaway?.update(canvas);
  requestRender();
  ['Top', 'Left', 'Right', 'Bottom'].forEach(
    (side, i) => ($('mouseSlice' + side).textContent = view.labels[i]),
  );
}
function setPlane() {
  if (!metadata) return;
  $('mousePlane').value = 'coronal';
  const plane = 'coronal',
    count = metadata.preview_dimensions[planes[plane].axis];
  $('mouseSlicePosition').max = count - 1;
  $('mouseSlicePosition').value = selectedSlices[plane] ?? Math.floor(count / 2);
  $('mouseSlicePosition').disabled = false;
  drawSlice();
}
function pickSlice(event) {
  const voxel = slicePixelToVoxel(
    event.clientX,
    event.clientY,
    $('mouseSlice').getBoundingClientRect(),
    metadata.preview_dimensions,
    $('mousePlane').value,
    Number($('mouseSlicePosition').value),
  );
  if (!voxel) return;
  const value = labels[voxelOffset(voxel, metadata.preview_dimensions)];
  if ($('sliceDialog').open && cells?.active) {
    // Inspection must not silently restrict the overlay to the clicked region.
    $('sliceRegion').textContent = byValue.get(value)?.name || 'Outside labeled tissue';
    return;
  }
  selectRegion(value ? byValue.get(value) : null, voxel);
}
function nearestVoxel(world, value) {
  const center = metadata.display_ras_center_mm,
    scale = metadata.display_scale_world_units_per_mm,
    affine = metadata.preview_affine_ras_mm;
  const ras = [
      world.x / scale + center[0],
      -world.z / scale + center[1],
      world.y / scale + center[2],
    ],
    voxel = ras.map((x, i) => Math.round((x - affine[i][3]) / affine[i][i]));
  let best = null,
    distance = Infinity;
  for (let x = -2; x <= 2; x++)
    for (let y = -2; y <= 2; y++)
      for (let z = -2; z <= 2; z++) {
        const p = [voxel[0] + x, voxel[1] + y, voxel[2] + z],
          offset = voxelOffset(p, metadata.preview_dimensions),
          d = x * x + y * y + z * z;
        if (offset >= 0 && labels[offset] === value && d < distance) {
          best = p;
          distance = d;
        }
      }
  return best || byValue.get(value).representative_voxel;
}
function animate() {
  frame = 0;
  if (!active || !renderer || document.hidden) return;
  rendering = true;
  const moved = controls.update();
  if (needsRender || moved) {
    if (selected && selectionMask.visible) {
      renderer.setRenderTarget(selectionTarget);
      renderer.render(selectionScene, camera);
      renderer.setRenderTarget(null);
    }
    renderer.render(scene, camera);
    if (selected && selectionMask.visible) {
      renderer.autoClear = false;
      renderer.render(outlineScene, outlineCamera);
      renderer.autoClear = true;
    }
    needsRender = false;
  }
  rendering = false;
  if (controls.autoRotate || moved) requestRender();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  } else requestRender();
});
function makeSelectionOutline(geometry) {
  const maskGeometry = new THREE.BufferGeometry();
  maskGeometry.setAttribute('position', geometry.attributes.position);
  maskGeometry.setIndex([]);
  selectionMask = new THREE.Mesh(
    maskGeometry,
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }),
  );
  selectionMask.visible = false;
  selectionScene = new THREE.Scene();
  selectionScene.add(selectionMask);
  selectionTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  outlineMaterial = new THREE.ShaderMaterial({
    uniforms: {
      mask: { value: selectionTarget.texture },
      texel: { value: new THREE.Vector2(1, 1) },
      radius: { value: 2 },
    },
    vertexShader:
      'varying vec2 uvPoint;void main(){uvPoint=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D mask;uniform vec2 texel;uniform float radius;varying vec2 uvPoint;
 void main(){float center=texture2D(mask,uvPoint).r;float edge=0.;
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){edge=max(edge,texture2D(mask,uvPoint+vec2(float(x),float(y))*texel*radius).r);}
 float alpha=(1.-center)*edge;if(alpha<.01)discard;gl_FragColor=vec4(1.,1.,1.,alpha);}`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  outlineScene = new THREE.Scene();
  outlineScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), outlineMaterial));
  outlineCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}
function fullscreenActive() {
  return (
    document.fullscreenElement === $('mouseAtlas') ||
    document.body.classList.contains('mouse-expanded')
  );
}
function syncFullscreen() {
  const active = fullscreenActive(),
    button = $('mouseFullscreen');
  if (!button) return;
  button.setAttribute('aria-pressed', String(active));
  button.setAttribute('aria-label', active ? 'Exit full screen' : 'Enter full screen');
  button.textContent = active ? '⤢ Exit full screen' : '⛶ Full screen';
  resize();
}
async function toggleFullscreen() {
  if (fullscreenActive()) {
    if (document.fullscreenElement === $('mouseAtlas')) await document.exitFullscreen();
    document.body.classList.remove('mouse-expanded');
  } else {
    try {
      if (!$('mouseAtlas').requestFullscreen) throw Error('Use expanded layout');
      await $('mouseAtlas').requestFullscreen();
    } catch {
      document.body.classList.add('mouse-expanded');
    }
  }
  syncFullscreen();
}
async function load() {
  $('mouseLoading').hidden = false;
  $('mouseLoading').textContent = 'Loading Allen region labels and anatomical surfaces…';
  [metadata, annotation] = await Promise.all([
    response('template.json').then((r) => r.json()),
    response('annotation.json').then((r) => r.json()),
  ]);
  if (JSON.stringify(metadata.preview_dimensions) !== JSON.stringify(annotation.preview_dimensions))
    throw Error('Annotation dimensions do not match the template.');
  if (
    metadata.preview_affine_ras_mm.some((row, i) =>
      row.some((value, j) => Math.abs(value - annotation.preview_affine_ras_mm[i][j]) > 1e-6),
    )
  )
    throw Error('Annotation coordinates do not match the template.');
  const [binary, intensity, annotationBuffer, ontology] = await Promise.all([
    unpack(annotation.surface_file),
    unpack(metadata.volume_file),
    unpack(annotation.volume_file),
    response(annotation.regions_file).then((r) => r.json()),
  ]);
  volume = new Uint8Array(intensity);
  labels = new Uint16Array(annotationBuffer);
  regions = ontology.regions;
  parts = ontology.parts;
  const expected = metadata.preview_dimensions.reduce((a, b) => a * b, 1);
  if (volume.length !== expected || labels.length !== expected)
    throw Error('Mouse volume length does not match its dimensions.');
  byValue = new Map(
    regions.map((r) => {
      r.rgb = [1, 3, 5].map((i) => parseInt(r.color.slice(i, i + 2), 16));
      return [r.value, r];
    }),
  );
  byId = new Map(regions.map((r) => [r.identifier, r]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array(
        binary,
        annotation.surface_position_offset,
        annotation.surface_vertex_count * 3,
      ),
      3,
    ),
  );
  baseIndices = new Uint32Array(
    binary,
    annotation.surface_index_offset,
    annotation.surface_index_count,
  );
  geometry.setIndex(new THREE.BufferAttribute(baseIndices.slice(), 1));
  colors = new Float32Array(annotation.surface_vertex_count * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  faceValues = new Uint16Array(annotation.surface_index_count / 3);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');
  scene.add(new THREE.HemisphereLight(0xdbf5ef, 0x223c45, 2));
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(3, 5, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x87c8d6, 1.2);
  rim.position.set(-3, 1, -2);
  scene.add(rim);
  mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.85,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
  );
  applyBrainOpacity(mesh.material, $('mouseBrainOpacity').value);
  scene.add(mesh);
  camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  $('mouseScene').replaceChildren(renderer.domElement);
  makeSelectionOutline(geometry);
  if ($('mouseFullscreen')) $('mouseFullscreen').onclick = toggleFullscreen;
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('mouse-expanded')) {
      document.body.classList.remove('mouse-expanded');
      syncFullscreen();
    }
  });
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 0.1;
  controls.maxDistance = 18;
  controls.autoRotateSpeed = 0.5;
  // Ordinary wheel events scroll the page; modified wheel events zoom the model.
  renderer.domElement.addEventListener(
    'wheel',
    (event) => {
      if (!wheelZoomRequested(event)) event.stopImmediatePropagation();
    },
    { capture: true, passive: true },
  );
  const zoom = (factor) => {
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length();
    if (!distance) return;
    offset.multiplyScalar(
      Math.max(controls.minDistance, Math.min(controls.maxDistance, distance * factor)) / distance,
    );
    camera.position.copy(controls.target).add(offset);
    controls.update();
    requestRender();
  };
  $('mouseZoomIn').onclick = () => zoom(0.8);
  $('mouseZoomOut').onclick = () => zoom(1.25);
  controls.addEventListener('change', requestRender);
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (event) => {
    if (event.button === 0) down = [event.clientX, event.clientY];
  });
  renderer.domElement.addEventListener('pointerup', (event) => {
    if (!down || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 5) {
      down = null;
      return;
    }
    down = null;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      (-(event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, camera);
    const cutHit = cutaway?.hit(ray);
    const hit = mesh.visible
      ? ray
          .intersectObject(mesh, false)
          .find((h) => !cutaway?.plane || cutaway.plane.distanceToPoint(h.point) >= -1e-6)
      : null;
    const firstSurface = cutHit && (!hit || cutHit.distance <= hit.distance + 1e-5) ? cutHit : hit;
    if (
      cells?.pick(ray, {
        maxDistance: cutaway?.enabled ? (cutHit?.distance ?? Infinity) : Infinity,
        clippingPlane: cutaway?.plane,
      })
    )
      return;
    if (firstSurface === cutHit && cutHit) {
      const value = labels[voxelOffset(cutHit.voxel, metadata.preview_dimensions)];
      selectRegion(byValue.get(value), cutHit.voxel);
      return;
    }
    if (!hit) return;
    const value = faceValues[hit.faceIndex];
    selectRegion(byValue.get(value), nearestVoxel(hit.point, value));
  });
  new ResizeObserver(resize).observe($('mouseScene'));
  $('mouseBrainOpacity').oninput = () => {
    const value = $('mouseBrainOpacity').value;
    $('mouseBrainOpacityValue').textContent = value + '%';
    applyBrainOpacity(mesh.material, value);
    if (cells?.active) mesh.material.depthWrite = false;
    requestRender();
  };
  $('mouseReset').onclick = reset;
  $('mouseIsolate').onclick = () => {
    if (selected) {
      isolated = !isolated;
      updateGeometry();
      if (!isolated) fit(mesh.geometry.boundingBox);
      drawSlice();
    }
  };
  $('mouseRotate').onclick = () => {
    controls.autoRotate = !controls.autoRotate;
    $('mouseRotate').setAttribute('aria-pressed', String(controls.autoRotate));
    requestRender();
  };
  $('mousePlane').onchange = setPlane;
  $('mouseSlicePosition').oninput = drawSlice;
  $('sliceMode').onchange = drawSlice;
  const dialog = $('sliceDialog');
  $('mouseExpandSlice').onclick = () => {
    dialog.append($('sliceContent'));
    dialog.showModal();
  };
  $('closeSlice').onclick = () => dialog.close();
  dialog.onclose = () => $('sliceDock').append($('sliceContent'));
  $('mouseShowLabels').onchange = drawSlice;
  $('mouseRegionSearch').oninput = renderRegionList;
  $('mouseBrowseRegions').onclick = () => {
    browseAll = !browseAll;
    renderRegionList();
  };
  $('mouseSlice').onclick = pickSlice;
  $('mouseSlice').onkeydown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const rect = $('mouseSlice').getBoundingClientRect();
      pickSlice({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 });
    }
  };
  reset();
  setPlane();
  renderRegionList();
  showRegionInfo();
  expression = await createMouseExpression(regions, updateGeometry);
  cells = createMouseCells({
    scene,
    template: metadata,
    anatomy: { labels, volume },
    regions,
    expression,
    onRender: requestRender,
    onEnterABC() {
      if (!selected && !cutaway?.enabled) return;
      cutaway?.close();
      delete selectedSlices.coronal;
      $('mouseRegionSearch').value = '';
      selectRegion(null, null, true);
      fit(mesh.geometry.boundingBox);
    },
    onChange({ dataOnly = false } = {}) {
      if (!dataOnly) {
        applyMouseResolution();
        applyBrainOpacity(mesh.material, $('mouseBrainOpacity').value);
        if (cells?.active) mesh.material.depthWrite = false;
        updateGeometry();
      }
      drawSlice();
      requestRender();
    },
  });
  cutaway = createCutaway({
    metadata,
    labels,
    scene,
    renderer,
    mesh,
    selectionMask,
    cells,
    includeLabel: (value) => !isolated || selectedValues.has(value),
    onChange: drawSlice,
    onFaceCut(normal) {
      const direction = new THREE.Vector3(...normal)
        .negate()
        .add(
          cells?.active ? new THREE.Vector3(0.8, 0.5, 0.65) : new THREE.Vector3(0.22, 0.16, 0.22),
        )
        .normalize();
      const distance = camera.position.distanceTo(controls.target);
      camera.position.copy(controls.target).addScaledVector(direction, distance);
      camera.up.set(0, 1, 0);
      controls.autoRotate = false;
      $('mouseRotate').setAttribute('aria-pressed', 'false');
      controls.update();
      requestRender();
    },
  });
  drawSlice();
  const qualityLabel = el('label', 'Display quality', 'mouse-render-quality'),
    quality = document.createElement('select');
  quality.id = 'mouseRenderQuality';
  qualityLabel.htmlFor = quality.id;
  for (const [value, text] of [
    ['balanced', 'Balanced'],
    ['high', 'High resolution'],
  ]) {
    const option = el('option', text);
    option.value = value;
    quality.append(option);
  }
  quality.onchange = applyMouseResolution;
  qualityLabel.append(quality);
  $('mouseCellControls').append(qualityLabel);
  applyMouseResolution();
  $('mouseLoading').hidden = true;
  requestRender();
}
export async function showMouse() {
  active = true;
  if (!pending)
    pending = load().catch((error) => {
      pending = null;
      $('mouseLoading').hidden = false;
      $('mouseLoading').textContent = `Could not open the mouse atlas. ${error.message}`;
      console.error(error);
    });
  await pending;
  if (renderer && active) {
    resize();
    requestRender();
  }
}
export function hideMouse() {
  if (document.fullscreenElement === $('mouseAtlas')) document.exitFullscreen().catch(() => {});
  document.body.classList.remove('mouse-expanded');
  active = false;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}
