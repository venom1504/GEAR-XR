// Fit the projected bounding-box corners, rather than a larger enclosing sphere.
export function fitDistance(size, direction, fov, aspect, padding = 1.1) {
  if (
    ![aspect, fov, padding].every(Number.isFinite) ||
    !(aspect > 0 && fov > 0 && fov < Math.PI && padding >= 1)
  )
    throw Error('Invalid camera fitting parameters.');
  const length = Math.hypot(...direction);
  if (
    direction.length !== 3 ||
    size.length !== 3 ||
    !Number.isFinite(length) ||
    !length ||
    size.some((x) => !Number.isFinite(x) || x < 0)
  )
    throw Error('Invalid bounding box or view direction.');
  const d = direction.map((x) => x / length);
  let right = [d[2], 0, -d[0]],
    rLength = Math.hypot(...right);
  if (!rLength) {
    right = [1, 0, 0];
    rLength = 1;
  }
  right = right.map((x) => x / rLength);
  const up = [
    d[1] * right[2] - d[2] * right[1],
    d[2] * right[0] - d[0] * right[2],
    d[0] * right[1] - d[1] * right[0],
  ];
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  const tanV = Math.tan(fov / 2),
    tanH = tanV * aspect;
  let distance = 0;
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const corner = [(x * size[0]) / 2, (y * size[1]) / 2, (z * size[2]) / 2];
        distance = Math.max(
          distance,
          dot(corner, d) +
            padding *
              Math.max(Math.abs(dot(corner, right)) / tanH, Math.abs(dot(corner, up)) / tanV),
        );
      }
  return Math.max(distance, 0.01);
}

export async function immersiveVRAvailable(xr) {
  try {
    return Boolean(xr && (await xr.isSessionSupported('immersive-vr')));
  } catch {
    return false;
  }
}

export function wheelZoomRequested(event) {
  return Boolean(event.ctrlKey || event.metaKey);
}
