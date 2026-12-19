import * as THREE from 'three';
import { OrbitControls } from './assets/OrbitControls.js';
import { cubeWorldCenter } from './abc-grid-3d-utils.js';
import { gridScore } from './abc-grid-packed.js';
import { ccfToRas, rasToWorld } from './mouse-cells-utils.js';

export function createCubeViewer({ template, frame, onPick }) {
  const host = document.createElement('section');
  host.className = 'abc-grid-volume';
  host.hidden = true;
  host.setAttribute('aria-label', 'Rotatable 3D expression cubes');
  const toolbar = document.createElement('div');
  toolbar.className = 'abc-grid-volume-tools';
  function button(text, action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.onclick = action;
    toolbar.append(b);
    return b;
  }
  const mount = document.createElement('div');
  mount.className = 'abc-grid-volume-canvas';
  const info = document.createElement('p');
  info.className = 'abc-grid-small';
  info.setAttribute('role', 'status');
  const cutLabel = document.createElement('label');
  cutLabel.textContent = 'Reveal interior · remove from front';
  const cut = document.createElement('input');
  cut.type = 'range';
  cut.min = '0';
  cut.max = '100';
  cut.step = '1';
  cut.value = '0';
  cut.setAttribute('aria-label', '3D cube cut depth');
  cutLabel.append(cut);
  toolbar.append(cutLabel);
  const shellLabel = document.createElement('label');
  const shellInput = document.createElement('input');
  shellInput.type = 'checkbox';
  shellInput.checked = true;
  shellLabel.append(shellInput, ' Brain outline');
  toolbar.append(shellLabel);
  const help = document.createElement('p');
  help.className = 'abc-grid-small';
  help.textContent =
    'Scroll over the grid, pinch or use +/− to zoom. Drag to rotate. Click a cube for its measurements. Scroll outside the grid to move down the page.';
  host.append(toolbar, mount, info, help);
  let observer,
    disposed = false,
    renderer,
    scene,
    camera,
    controls,
    preview,
    current,
    restore,
    shell,
    selected,
    total = 0,
    raf = 0,
    active = false,
    allKey = null;
  const blocks = [];
  function dropPreview() {
    if (!preview) return;
    scene.remove(preview);
    preview.geometry.dispose();
    preview.material.dispose();
    preview = null;
  }
  function release() {
    clearTimeout(restore);
    dropPreview();
    for (const block of blocks) {
      scene.remove(block);
      block.dispose();
      block.material.dispose();
      block.geometry.dispose();
    }
    blocks.length = 0;
    if (selected) selected.visible = false;
    allKey = current = null;
    total = 0;
  }
  function motion() {
    // Each batch spans the entire cohort. Drop detail only during motion.
    if (blocks.length > 6) {
      for (let i = 0; i < blocks.length; i++) blocks[i].visible = i < 6;
      clearTimeout(restore);
      restore = setTimeout(() => {
        for (const mesh of blocks) mesh.visible = true;
        request();
      }, 140);
    }
    request();
  }
  const clip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
    ray = new THREE.Raycaster(),
    pointer = new THREE.Vector2();
  function request() {
    if (raf || !active || !renderer) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!active) return;
      controls.update();
      renderer.render(scene, camera);
    });
  }
  function resize() {
    if (!renderer || !mount.clientWidth || !mount.clientHeight) return;
    renderer.setSize(mount.clientWidth, mount.clientHeight, false);
    camera.aspect = mount.clientWidth / mount.clientHeight;
    camera.updateProjectionMatrix();
    request();
  }
  function reset() {
    if (!camera) return;
    controls.target.set(0, 0, 0);
    const aspect = mount.clientWidth / Math.max(1, mount.clientHeight);
    const distance = Math.max(3.6, 1.35 / (Math.tan((20 * Math.PI) / 180) * Math.min(aspect, 1)));
    camera.position.set(2.2, 1.6, 2.6).normalize().multiplyScalar(distance);
    camera.up.set(0, 1, 0);
    controls.update();
    request();
  }
  button('Reset grid', () => {
    cut.value = '0';
    if (selected) selected.visible = false;
    applyCut();
    reset();
  });
  button('+', () => {
    if (camera) {
      camera.position.sub(controls.target).multiplyScalar(0.8).add(controls.target);
      request();
    }
  }).setAttribute('aria-label', 'Zoom into cubes');
  button('−', () => {
    if (camera) {
      camera.position.sub(controls.target).multiplyScalar(1.25).add(controls.target);
      request();
    }
  }).setAttribute('aria-label', 'Zoom out of cubes');
  const cutReadout = document.createElement('span');
  toolbar.append(cutReadout);
  function applyCut() {
    if (!scene) return;
    const ap =
      ((Number(cut.value) / 100) * template.preview_dimensions[1] * template.preview_spacing_um) /
      1000;
    const z = rasToWorld(ccfToRas([ap, 0, 0], frame), template)[2];
    clip.constant = -z;
    const planes = Number(cut.value) > 0 ? [clip] : [];
    for (const object of [...blocks, preview, shell, selected])
      if (object) {
        const changed = (object.material.clippingPlanes?.length || 0) !== planes.length;
        object.material.clippingPlanes = planes;
        if (changed) object.material.needsUpdate = true;
      }
    let retained = 0;
    if (total && Number(cut.value) > 0)
      for (const [layer, n] of current.table.layerCounts)
        if ((layer + 1) * current.step > ap) retained += n;
    cutReadout.textContent = !allKey
      ? ''
      : Number(cut.value) > 0
        ? `Keeping posterior to AP ${ap.toFixed(2)} mm · ${retained.toLocaleString()} intersecting cubes`
        : `${total.toLocaleString()} cubes · no cut`;
    request();
  }
  cut.oninput = applyCut;
  shellInput.onchange = () => {
    if (shell) shell.visible = shellInput.checked;
    request();
  };
  function init() {
    if (renderer) return;
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.localClippingEnabled = true;
    renderer.domElement.setAttribute(
      'aria-label',
      '3D expression cube volume: scroll to zoom, drag to rotate, click to inspect',
    );
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.tabIndex = 0;
    renderer.domElement.onkeydown = (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const o = camera.position.clone().sub(controls.target);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
          o.applyAxisAngle(new THREE.Vector3(0, 1, 0), e.key === 'ArrowLeft' ? 0.12 : -0.12);
        else o.applyAxisAngle(new THREE.Vector3(1, 0, 0), e.key === 'ArrowUp' ? 0.12 : -0.12);
        camera.position.copy(controls.target).add(o);
        controls.update();
        request();
      }
    };
    mount.append(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#000');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x5b626c, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(3, 5, 4);
    scene.add(light);
    camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enableZoom = true;
    controls.minDistance = 0.1;
    controls.maxDistance = 18;
    controls.addEventListener('change', motion);
    reset();
    let down;
    renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (!allKey || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        (-(e.clientY - r.top) / r.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
      const hit = ray
        .intersectObjects(
          blocks.filter((b) => b.visible),
          false,
        )
        .find((h) => Number(cut.value) === 0 || clip.distanceToPoint(h.point) >= -1e-6);
      if (!hit) return;
      const mesh = hit.object;
      const { pass, stride } = mesh.userData;
      const bin = current.bin(current.table.order[pass + hit.instanceId * stride]);
      onPick(bin);
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(hit.instanceId, matrix);
      selected.matrix.copy(matrix);
      selected.matrixAutoUpdate = false;
      selected.visible = true;
      request();
    });
    selected = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02)),
      new THREE.LineBasicMaterial({ color: '#fff' }),
    );
    selected.visible = false;
    scene.add(selected);
    observer = new ResizeObserver(resize);
    observer.observe(mount);
    fetch('assets/mouse-ccf/' + template.surface_file)
      .then((r) => {
        if (!r.ok) throw Error('Reference surface unavailable');
        return r.arrayBuffer();
      })
      .then((b) => {
        if (disposed) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute(
          'position',
          new THREE.BufferAttribute(
            new Float32Array(b, template.position_offset, template.vertex_count * 3),
            3,
          ),
        );
        g.setIndex(
          new THREE.BufferAttribute(
            new Uint32Array(b, template.index_offset, template.index_count),
            1,
          ),
        );
        g.computeVertexNormals();
        shell = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({
            color: '#dedede',
            transparent: true,
            opacity: 0.035,
            depthWrite: false,
            side: THREE.FrontSide,
          }),
        );
        shell.renderOrder = 2;
        shell.visible = shellInput.checked;
        scene.add(shell);
        applyCut();
      })
      .catch(() => {
        info.textContent += ' Brain outline unavailable; cube data remain visible.';
      });
    resize();
  }
  return {
    host,
    dispose() {
      disposed = true;
      release();
      active = false;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      controls?.dispose();
      scene?.traverse((obj) => {
        obj.geometry?.dispose();
        obj.material?.dispose();
        if (obj.isInstancedMesh) obj.dispose();
      });
      renderer?.dispose();
    },
    show(yes) {
      active = yes;
      host.hidden = !yes;
      if (!yes && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (yes) {
        resize();
        request();
      }
    },
    resetData: release,
    has(key) {
      return key === allKey;
    },
    preview({ points, indices, values }) {
      active = true;
      host.hidden = false;
      release();
      try {
        init();
        resize();
        const stride = Math.max(1, Math.ceil(indices.length / 64000));
        const positions = new Float32Array(Math.ceil(indices.length / stride) * 3);
        let n = 0;
        for (let k = 0; k < indices.length; k += stride) {
          const i = indices[k];
          if (!Number.isFinite(values[i])) continue;
          const p = i * 3;
          const xyz = ccfToRas(
            [points.positions[p], points.positions[p + 1], points.positions[p + 2]],
            frame,
          );
          positions.set(rasToWorld(xyz, template), n++ * 3);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          'position',
          new THREE.BufferAttribute(positions.subarray(0, n * 3), 3),
        );
        preview = new THREE.Points(
          geometry,
          new THREE.PointsMaterial({ color: 0x97a7b6, size: 1.4, sizeAttenuation: false }),
        );
        scene.add(preview);
        info.textContent =
          'Preview of sampled cell positions. Rotate or zoom while the grid loads.';
        applyCut();
      } catch (e) {
        info.textContent = '3D preview unavailable. Choose 2D heatmaps to inspect a section.';
      }
    },
    *update({ result, field, color, key }) {
      active = true;
      host.hidden = false;
      try {
        init();
        if (allKey !== key) {
          release();
          current = result;
          const { step, table: t } = result,
            z = field === 'z';
          total = z && !(t.sd > 0) ? 0 : t.count;
          const stride = Math.ceil(total / 32768);
          // Transform the three grid basis vectors once instead of rebuilding
          // a Matrix4 and applying the CCF affine for every single instance.
          const origin = cubeWorldCenter({ layer: 0, row: 0, col: 0 }, step, frame, template);
          const axes = ['layer', 'row', 'col'].map((axis) =>
            cubeWorldCenter({ layer: 0, row: 0, col: 0, [axis]: 1 }, step, frame, template).map(
              (x, k) => x - origin[k],
            ),
          );
          const scale = step * template.display_scale_world_units_per_mm;
          const colors = new Map();
          info.textContent = 'Showing a subset of the final cubes. Rotate or zoom as detail loads.';
          for (let pass = 0; pass < stride; pass++) {
            const count = Math.ceil((total - pass) / stride);
            const mesh = new THREE.InstancedMesh(
              new THREE.BoxGeometry(1, 1, 1),
              new THREE.MeshLambertMaterial(),
              count,
            );
            mesh.userData = { pass, stride };
            const m = mesh.instanceMatrix.array;
            for (let i = 0; i < count; i++) {
              const j = t.order[pass + i * stride],
                offset = i * 16;
              m[offset] = m[offset + 5] = m[offset + 10] = scale;
              for (let k = 0; k < 3; k++)
                m[offset + 12 + k] =
                  origin[k] +
                  t.layer[j] * axes[0][k] +
                  t.row[j] * axes[1][k] +
                  t.col[j] * axes[2][k];
              const v = gridScore(t, j, z);
              let rgb = colors.get(v);
              if (!rgb) {
                rgb = new THREE.Color(color(v));
                if (colors.size < 8192) colors.set(v, rgb);
              }
              mesh.setColorAt(i, rgb);
            }
            mesh.computeBoundingSphere();
            mesh.material.clippingPlanes = Number(cut.value) > 0 ? [clip] : [];
            blocks.push(mesh);
            scene.add(mesh);
            request();
            yield (pass + 1) / stride;
          }
          allKey = key;
        }
        info.textContent = `${total.toLocaleString()} eligible 3D cubes · ${result.step} mm sides · ${(result.step ** 3).toPrecision(3)} mm³ per cube. Full detail returns after motion. Missing cubes stay empty.`;
        applyCut();
        resize();
        request();
      } catch (e) {
        release();
        info.textContent =
          '3D view unavailable: ' + e.message + '. Choose 2D heatmaps to open a section.';
      }
    },
  };
}
