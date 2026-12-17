import * as THREE from 'three';
import { planes, voxelOffset } from './mouse-annotation-utils.js';
import {
  cutGeometry,
  cutVoxel,
  createSliceTexture,
  cutDepth,
  cutIndex,
  maskCutPixels,
} from './mouse-cutaway-utils.js?v=cut-fix-1';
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
  onFaceCut,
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
    'Move the cut, then click the exposed face to identify a deeper region. Face colors show anatomy; ABC dots show RNA or cell type. Cutaway changes visibility, not source measurements or counts. Cortical layers are under the selected region.',
  );
  function field(text, id, input) {
    const label = el('label', text);
    input.id = id;
    label.htmlFor = id;
    const w = el('div');
    w.append(label, input);
    fields.append(w);
  }
  const planeLabel = el('p', 'Coronal cut (front–back)');
  planeLabel.id = 'mouseCutPlane';
  fields.append(planeLabel);
  const position = el('input');
  position.type = 'range';
  position.min = 0;
  position.step = 1;
  field('Cut depth', 'mouseCutPosition', position);
  const depthEnds = el('div');
  depthEnds.className = 'mouse-cut-depth-ends';
  depthEnds.append(el('span', 'Less removed'), el('span', 'More removed'));
  position.after(depthEnds);
  const side = el('select');
  field('Remove from', 'mouseCutSide', side);
  const faceButton = el('button', 'Face cut');
  faceButton.type = 'button';
  faceButton.id = 'mouseFaceCut';
  fields.append(faceButton);
  const referenceLabel = el('label', 'Show anatomy slice in 3D');
  referenceLabel.className = 'mouse-cut-reference';
  const referenceToggle = el('input');
  referenceToggle.type = 'checkbox';
  referenceToggle.id = 'mouseCutReference';
  referenceLabel.htmlFor = referenceToggle.id;
  referenceLabel.prepend(referenceToggle);
  fields.append(referenceLabel);
  const referenceChoices = { abc: false, anatomy: true };
  referenceToggle.onchange = () => {
    referenceChoices[cells?.active ? 'abc' : 'anatomy'] = referenceToggle.checked;
    onChange();
  };
  const readout = el('p');
  readout.setAttribute('role', 'status');
  fields.append(readout, note);
  host.append(toggle, fields);
  document.getElementById('mouseCellControls').append(host);
  const textureCanvas = el('canvas');
  const textures = createSliceTexture(textureCanvas, (canvas) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    return texture;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const face = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: textures.resize(1, 1),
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
  function setEnabled(next) {
    enabled = next;
    fields.hidden = !enabled;
    toggle.textContent = enabled ? 'Close cutaway' : 'Explore inside brain';
    toggle.setAttribute('aria-pressed', String(enabled));
    onChange();
    if (enabled) onFaceCut(clip.normal.toArray());
  }
  toggle.onclick = () => setEnabled(!enabled);
  position.oninput = () => {
    sourcePosition.value = String(cutIndex(Number(position.value), Number(position.max), keepHigh));
    sourcePosition.dispatchEvent(new Event('input'));
  };
  side.onchange = () => {
    keepHigh = side.value === 'low';
    onChange();
    onFaceCut(clip.normal.toArray());
  };
  faceButton.onclick = () => onFaceCut(clip.normal.toArray());
  function update(canvas) {
    const name = sourcePlane.value,
      index = Number(sourcePosition.value),
      view = planes[name];
    const planeChanged = lastPlane !== name;
    const names = {
      coronal: ['back (posterior)', 'front (anterior)'],
    };
    if (planeChanged) {
      keepHigh = false;
      lastPlane = name;
      side.replaceChildren();
      for (const [value, label] of [
        ['low', names[name][0]],
        ['high', names[name][1]],
      ]) {
        const option = el('option', label);
        option.value = value;
        side.append(option);
      }
    }
    side.value = keepHigh ? 'low' : 'high';
    position.max = sourcePosition.max;
    position.value = String(cutDepth(index, Number(position.max), keepHigh));
    const shape = metadata.preview_dimensions,
      spec = cutGeometry(metadata, name, index, keepHigh);
    clip.normal.fromArray(spec.normal);
    clip.constant = spec.constant;
    clipping(mesh.material);
    clipping(selectionMask.material);
    cells?.setClippingPlane(enabled ? clip : null);
    const abc = !!cells?.active;
    referenceToggle.checked = referenceChoices[abc ? 'abc' : 'anatomy'];
    face.material.opacity = abc ? 0.18 : 1;
    face.material.depthWrite = !abc;
    note.textContent = abc
      ? 'Drag to rotate the recorded 3D cell centers. The cut removes cells on one side; cells on the kept side retain their measured positions. The optional transparent anatomy slice is a flat reference, not expression. The separate slice viewer remains available.'
      : 'Move the cut, then click the exposed anatomy face to identify a deeper region. Cortical layers are under the selected region. Cutaway changes visibility, not source measurements or counts.';
    face.visible = enabled && referenceToggle.checked;
    if (!enabled) return;
    const attr = geometry.attributes.position;
    spec.corners.forEach((p, i) => attr.setXYZ(i, ...p));
    attr.needsUpdate = true;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const texture = textures.resize(canvas.width, canvas.height);
    if (face.material.map !== texture) {
      face.material.map = texture;
      face.material.needsUpdate = true;
    }
    const ctx = textureCanvas.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const labeledPixels = maskCutPixels(image, labels, shape, name, index, includeLabel);
    face.visible = referenceToggle.checked && labeledPixels > 0;
    ctx.putImageData(image, 0, 0);
    texture.needsUpdate = true;
    readout.textContent = `${name} slice ${index + 1}/${shape[view.axis]} · removing from ${names[name][keepHigh ? 0 : 1]}, keeping ${names[name][keepHigh ? 1 : 0]}.${labeledPixels ? '' : ' No labeled tissue intersects this cut.'}`;
    if (planeChanged) onFaceCut(clip.normal.toArray());
  }
  return {
    update,
    close() {
      if (enabled) setEnabled(false);
    },
    get enabled() {
      return enabled;
    },
    get plane() {
      return enabled ? clip : null;
    },
    hit(ray) {
      if (!enabled || !face.visible) return null;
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
