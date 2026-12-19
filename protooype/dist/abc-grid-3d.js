import * as THREE from 'three';
import { OrbitControls } from './assets/OrbitControls.js';
import { cubeWorldCenter, visibleCubes } from './abc-grid-3d-utils.js';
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
    mesh,
    shell,
    selected,
    bins = [],
    currentStep = 0.05,
    raf = 0,
    active = false,
    allKey = null;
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
    if (!mesh) return;
    const ap =
      ((Number(cut.value) / 100) * template.preview_dimensions[1] * template.preview_spacing_um) /
      1000;
    const z = rasToWorld(ccfToRas([ap, 0, 0], frame), template)[2];
    clip.constant = -z;
    const planes = Number(cut.value) > 0 ? [clip] : [];
    for (const object of [mesh, shell, selected])
      if (object) {
        object.material.clippingPlanes = planes;
        object.material.needsUpdate = true;
      }
    const retained = bins.filter(
      (b) => Number(cut.value) === 0 || (b.layer + 1) * currentStep > ap,
    ).length;
    cutReadout.textContent =
      Number(cut.value) > 0
        ? `Keeping posterior to AP ${ap.toFixed(2)} mm · ${retained.toLocaleString()} intersecting cubes`
        : `${bins.length.toLocaleString()} cubes · no cut`;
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
    controls.addEventListener('change', request);
    reset();
    let down;
    renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        (-(e.clientY - r.top) / r.height) * 2 + 1,
      );
      ray.setFromCamera(pointer, camera);
      const hit = ray
        .intersectObject(mesh, false)
        .find((h) => Number(cut.value) === 0 || clip.distanceToPoint(h.point) >= -1e-6);
      if (!hit) return;
      const bin = bins[hit.instanceId];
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
    *update(options) {
      active = true;
      host.hidden = false;
      try {
        init();
        const { sourceBins, step, color, field, key } = options;
        currentStep = step;
        const rebuild = allKey !== key;
        if (rebuild) {
          const nextBins = visibleCubes(sourceBins, field);
          const nextMesh = new THREE.InstancedMesh(
            new THREE.BoxGeometry(1, 1, 1),
            new THREE.MeshLambertMaterial({ vertexColors: false }),
            nextBins.length,
          );
          nextMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
          const matrix = new THREE.Matrix4(),
            scale = step * template.display_scale_world_units_per_mm;
          const colors = new Map();
          for (let i = 0; i < nextBins.length; i++) {
            if (i % 16384 === 0) yield i / nextBins.length;
            const b = nextBins[i];
            const c = cubeWorldCenter(b, step, frame, template);
            matrix.makeScale(scale, scale, scale);
            matrix.setPosition(...c);
            nextMesh.setMatrixAt(i, matrix);
            const value = b[field];
            let rgb = colors.get(value);
            if (!rgb) {
              rgb = new THREE.Color(color(b));
              if (colors.size < 4096) colors.set(value, rgb);
            }
            nextMesh.setColorAt(i, rgb);
          }
          nextMesh.instanceMatrix.needsUpdate = true;
          if (nextMesh.instanceColor) nextMesh.instanceColor.needsUpdate = true;
          nextMesh.computeBoundingSphere();
          if (mesh) {
            scene.remove(mesh);
            mesh.dispose();
            mesh.geometry.dispose();
            mesh.material.dispose();
          }
          bins = nextBins;
          mesh = nextMesh;
          scene.add(mesh);
          selected.visible = false;
          allKey = key;
        }
        info.textContent = `${bins.length.toLocaleString()} eligible 3D cubes · ${step} mm sides · ${(step ** 3).toPrecision(3)} mm³ per cube. No missing cubes are filled. Reference shell is an approximate template surface.`;
        applyCut();
        resize();
        request();
      } catch (e) {
        info.textContent =
          '3D view unavailable: ' + e.message + '. Choose a coronal preview to open a 2D heatmap.';
      }
    },
  };
}
