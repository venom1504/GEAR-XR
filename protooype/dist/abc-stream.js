import * as THREE from 'three';
import { assemble, sha256, unpack, validateBlocks } from './abc-block.js?v=abc2-stream-1';
import { cellMarkerSettings, roundCellFragment, decodeCellPoints } from './mouse-cells-utils.js';
import { expressionPalette } from './mouse-cell-expression-utils.js?v=projection-1';

function decoder(signal) {
  let worker;
  try {
    worker = new Worker(new URL('./abc-worker.js', import.meta.url), { type: 'module' });
  } catch {}
  const waiting = new Map();
  function close(reason = new Error('Worker stopped')) {
    worker?.terminate();
    worker = null;
    for (const { reject } of waiting.values()) reject(reason);
    waiting.clear();
  }
  if (worker) {
    worker.onerror = (e) => close(Error(e.message || 'Block decoding failed'));
    worker.onmessage = ({ data }) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) job.reject(Error(data.error));
      else job.resolve(data);
    };
  }
  signal.addEventListener('abort', () => close(signal.reason), { once: true });
  return {
    close,
    read(bytes, block, frame) {
      if (!worker) return unpack(bytes, block, frame);
      return new Promise((resolve, reject) => {
        waiting.set(block.start, { resolve, reject });
        worker.postMessage({ id: block.start, bytes, block, frame }, [bytes]);
      });
    },
  };
}

export function createStream(meta, template, camera, requestRender) {
  validateBlocks(meta);
  const group = new THREE.Group(),
    material = new THREE.PointsMaterial(cellMarkerSettings());
  group.material = material;
  const ramp = (signed) => new Uint8Array(expressionPalette(signed).flatMap((c) => [...c, 255]));
  const lut = new THREE.DataTexture(ramp(false), 256, 1);
  lut.colorSpace = THREE.SRGBColorSpace;
  lut.needsUpdate = true;
  const uniforms = { abcMinimum: { value: 0 }, abcScale: { value: 0 }, abcRamp: { value: lut } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      'attribute float abcValue; uniform float abcMinimum; uniform float abcScale; uniform sampler2D abcRamp;\n' +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        `
 #include <color_vertex>
 if (abcScale > 0.0) {
   float t = floor(255.0 * clamp((abcValue - abcMinimum) / abcScale, 0.0, 1.0) + 0.5);
   vColor.rgb = abcValue >= abcMinimum ? texture2D(abcRamp,vec2((t+0.5)/256.0,0.5)).rgb : vec3(0.209,0.25,0.283);
 }`,
      );
    shader.fragmentShader = roundCellFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => 'abc-projection-1';
  const frame = {
    center: template.display_ras_center_mm,
    scale: template.display_scale_world_units_per_mm,
    affine: meta.coordinate_frame.ras_affine_from_ccf_mm,
  };
  const target = new ArrayBuffer(meta.uncompressed_bytes);
  const clusters = new Uint16Array(target, meta.point_layout.clusters.offset, meta.rendered_cells);
  const palette = new Map();
  let state = { level: 'class' },
    lastFrame = 0,
    idleTimer,
    slow = 0;
  function paint(mesh) {
    const { start, count, rows } = mesh.userData,
      { level, rna, gene } = state;
    const { color, abcValue } = mesh.geometry.attributes;
    if (gene) {
      if (rna && rows) {
        for (let i = 0; i < count; i++) abcValue.array[i] = rna[rows[i]];
      } else if (rna) abcValue.array.set(rna.subarray(start, start + count));
      else abcValue.array.fill(-1);
      abcValue.needsUpdate = true;
    } else if (mesh.userData.level !== level) {
      if (!palette.has(level))
        palette.set(
          level,
          meta.clusters.map((c) => new THREE.Color(c[level + '_color'] || '#99aabb')),
        );
      const colors = palette.get(level);
      for (let i = 0; i < count; i++)
        colors[clusters[rows ? rows[i] : start + i]].toArray(color.array, i * 3);
      mesh.userData.level = level;
      color.needsUpdate = true;
    }
  }
  function add(block, world, rows) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(world, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(world.length), 3));
    geometry.setAttribute('abcValue', new THREE.BufferAttribute(new Float32Array(block.count), 1));
    const indices = new Uint32Array(block.count);
    for (let i = 0; i < indices.length; i++) indices[i] = i;
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Points(geometry, material);
    if (block.start === 0) {
      mesh.onAfterRender = () => {
        performance.mark('abc-first-draw');
        mesh.onAfterRender = () => {};
      };
    }
    mesh.userData = { rows, start: block.start, count: block.count, matched: block.count };
    paint(mesh);
    mesh.renderOrder = 2;
    group.add(mesh);
    requestRender();
  }
  const frustum = new THREE.Frustum(),
    matrix = new THREE.Matrix4();
  function priority(block) {
    const [x, y, z] = block.min,
      [u, v, w] = block.max,
      { affine: a, center: c, scale: s } = frame;
    const box = new THREE.Box3(
      new THREE.Vector3(z + a[0][3] - c[0], a[2][3] - v - c[2], x - a[1][3] + c[1]).multiplyScalar(
        s,
      ),
      new THREE.Vector3(w + a[0][3] - c[0], a[2][3] - y - c[2], u - a[1][3] + c[1]).multiplyScalar(
        s,
      ),
    );
    return (frustum.intersectsBox(box) ? 0 : 1000) + box.distanceToPoint(camera.position);
  }
  function detail(moving) {
    const now = performance.now();
    if (moving) {
      if (lastFrame && now - lastFrame < 250) slow = 0.8 * slow + 0.2 * (now - lastFrame);
      lastFrame = now;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        lastFrame = 0;
        detail(false);
        requestRender();
      }, 140);
    }
    const stride = moving ? (slow > 35 ? 8 : slow > 21 ? 4 : 2) : 1;

    for (const mesh of group.children) {
      const { matched, start } = mesh.userData;
      const near = camera.position.distanceTo(mesh.geometry.boundingSphere.center) < 1.4;
      const divisor = near || matched < 10000 || !start ? 1 : stride;
      mesh.geometry.setDrawRange(0, Math.ceil(matched / divisor));
    }
  }
  return {
    group,
    detail,
    async load(base, signal, progress) {
      const d = decoder(signal);
      let done = 0;
      const [overview, ...rest] = meta.chunks;
      async function loadBlock(block) {
        const res = await fetch(base + block.file, { signal });
        if (!res.ok) throw Error(block.file + ' HTTP ' + res.status);
        const bytes = await res.arrayBuffer();
        signal.throwIfAborted();
        const { raw, world } = await d.read(bytes, block, frame);
        signal.throwIfAborted();
        const rows = assemble(target, meta, block, raw);
        add(block, world, rows);
        if (!done) performance.mark('abc-first-block');
        done += block.bytes;
        progress('download', done, meta.point_compressed_bytes);
      }
      async function next() {
        while (rest.length) {
          signal.throwIfAborted();
          camera.updateMatrixWorld();
          frustum.setFromProjectionMatrix(
            matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
          );
          rest.sort((a, b) => priority(a) - priority(b));
          await loadBlock(rest.shift());
        }
      }
      try {
        await loadBlock(overview);
        await Promise.all([next(), next(), next()]);
        progress('verify');
        if ((await sha256(target)) !== meta.point_sha256)
          throw Error('Cell block alignment mismatch');
        return decodeCellPoints(target, meta);
      } finally {
        d.close();
      }
    },
    filter(visibility) {
      for (const mesh of group.children) {
        const { start, count, rows } = mesh.userData;
        const index = mesh.geometry.index;
        let n = 0;
        for (let i = 0; i < count; i++)
          if (visibility[rows ? rows[i] : start + i]) index.array[n++] = i;
        index.needsUpdate = true;
        mesh.userData.matched = n;
        mesh.geometry.setDrawRange(0, n);
      }
    },
    color(next) {
      if (
        next.gene === state.gene &&
        next.rna === state.rna &&
        next.maximum === state.maximum &&
        next.minimum === state.minimum &&
        next.level === state.level
      )
        return;
      const minimum = next.minimum ?? 0;
      if (minimum < 0 !== uniforms.abcMinimum.value < 0) {
        lut.image.data.set(ramp(minimum < 0));
        lut.needsUpdate = true;
      }
      state = next;
      uniforms.abcMinimum.value = minimum;
      uniforms.abcScale.value = next.gene ? next.maximum - minimum || 1 : 0;
      group.children.forEach(paint);
      requestRender();
    },
    dispose() {
      clearTimeout(idleTimer);
      for (const mesh of group.children) mesh.geometry.dispose();
      lut.dispose();
      material.dispose();
      group.clear();
    },
  };
}
