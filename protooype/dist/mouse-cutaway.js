import * as THREE from 'three';
import { planes, voxelOffset } from './mouse-annotation-utils.js';
import { cutGeometry, cutVoxel } from './mouse-cutaway-utils.js';
const el = (tag, text) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  return e;
};
export function createCutaway({
  metadata,
  labels,
  scene,
  renderer,
  mesh,
  selectionMask,
  cells,
  includeLabel,
  onChange,
}) {
  const sourcePlane = document.getElementById('mousePlane'),
    sourcePosition = document.getElementById('mouseSlicePosition');
  const host = el('section');
  host.className = 'mouse-cutaway-controls';
  host.setAttribute('aria-label', 'Explore internal brain regions');
  const toggle = el('button', 'Explore inside brain');
  toggle.id = 'mouseCutawayToggle';
  toggle.type = 'button';
  toggle.setAttribute('aria-pressed', 'false');
  const fields = el('div');
  fields.hidden = true;
  const note = el(
    'p',
    'Move the cut, then click the exposed face to identify a deeper region. Face colors show anatomy; ABC dots show RNA or cell type. Cutaway changes visibility, not source counts or grid statistics. Cortical layers are under the selected region.',
  );
  function field(text, id, input) {
    const label = el('label', text);
    input.id = id;
    label.htmlFor = id;
    const w = el('div');
    w.append(label, input);
    fields.append(w);
  }
  const plane = el('select');
  for (const [v, t] of [
    ['coronal', 'Coronal (front–back)'],
    ['horizontal', 'Horizontal (top–bottom)'],
    ['sagittal', 'Sagittal (left–right)'],
  ]) {
    const o = el('option', t);
    o.value = v;
    plane.append(o);
  }
  field('Cut plane', 'mouseCutPlane', plane);
  const position = el('input');
  position.type = 'range';
  position.min = 0;
  position.step = 1;
  field('Cut position', 'mouseCutPosition', position);
  const flip = el('button', 'Other side');
  flip.type = 'button';
  flip.id = 'mouseCutFlip';
  fields.append(flip);
  const readout = el('p');
  readout.setAttribute('role', 'status');
  fields.append(readout, note);
  host.append(toggle, fields);
  document.getElementById('mouseCellControls').append(host);
  const textureCanvas = el('canvas'),
    texture = new THREE.CanvasTexture(textureCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const face = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.01,
      toneMapped: false,
    }),
  );
  face.visible = false;
  face.renderOrder = 3;
  scene.add(face);
  const clip = new THREE.Plane();
  let enabled = false,
    keepHigh = true,
    lastPlane = null;
  renderer.localClippingEnabled = true;
  function clipping(material) {
    const next = enabled ? [clip] : [];
    if ((material.clippingPlanes?.length || 0) !== next.length) material.needsUpdate = true;
    material.clippingPlanes = next;
  }
  toggle.onclick = () => {
    enabled = !enabled;
    fields.hidden = !enabled;
    toggle.textContent = enabled ? 'Close cutaway' : 'Explore inside brain';
    toggle.setAttribute('aria-pressed', String(enabled));
    onChange();
  };
  plane.onchange = () => {
    sourcePlane.value = plane.value;
    sourcePlane.dispatchEvent(new Event('change'));
  };
  position.oninput = () => {
    sourcePosition.value = position.value;
    sourcePosition.dispatchEvent(new Event('input'));
  };
  flip.onclick = () => {
    keepHigh = !keepHigh;
    onChange();
  };
  function update(canvas) {
    const name = sourcePlane.value,
      index = Number(sourcePosition.value),
      view = planes[name];
    if (lastPlane !== name) {
      keepHigh = name === 'coronal';
      lastPlane = name;
    }
    plane.value = name;
    position.max = sourcePosition.max;
    position.value = String(index);
    const shape = metadata.preview_dimensions,
      spec = cutGeometry(metadata, name, index, keepHigh);
    clip.normal.fromArray(spec.normal);
    clip.constant = spec.constant;
    clipping(mesh.material);
    clipping(selectionMask.material);
    cells?.setClippingPlane(enabled ? clip : null);
    face.visible = enabled;
    if (!enabled) return;
    const attr = geometry.attributes.position;
    spec.corners.forEach((p, i) => attr.setXYZ(i, ...p));
    attr.needsUpdate = true;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    textureCanvas.width = canvas.width;
    textureCanvas.height = canvas.height;
    const ctx = textureCanvas.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height),
      p = [0, 0, 0];
    p[view.axis] = index;
    for (let y = 0; y < canvas.height; y++)
      for (let x = 0; x < canvas.width; x++) {
        p[view.u] = x;
        p[view.v] = canvas.height - 1 - y;
        if (!labels[voxelOffset(p, shape)] || !includeLabel(labels[voxelOffset(p, shape)]))
          image.data[(y * canvas.width + x) * 4 + 3] = 0;
      }
    ctx.putImageData(image, 0, 0);
    texture.needsUpdate = true;
    const names = {
      coronal: ['posterior', 'anterior'],
      horizontal: ['inferior', 'superior'],
      sagittal: ['left', 'right'],
    };
    readout.textContent = `${name} slice ${index + 1}/${shape[view.axis]} · keeping ${names[name][keepHigh ? 1 : 0]} side. This cuts through anatomy; it is not a cortical-layer number.`;
  }
  return {
    update,
    get enabled() {
      return enabled;
    },
    get plane() {
      return enabled ? clip : null;
    },
    hit(ray) {
      if (!enabled) return null;
      const h = ray.intersectObject(face, false)[0];
      if (!h) return null;
      const voxel = cutVoxel(
        h.point.toArray(),
        metadata,
        sourcePlane.value,
        Number(sourcePosition.value),
      );
      if (
        !voxel ||
        !labels[voxelOffset(voxel, metadata.preview_dimensions)] ||
        !includeLabel(labels[voxelOffset(voxel, metadata.preview_dimensions)])
      )
        return null;
      return { ...h, voxel };
    },
  };
}
