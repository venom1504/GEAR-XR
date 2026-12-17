import { ccfToRas, rasToWorld } from './mouse-cells-utils.js';
export function cubeWorldCenter(bin, step, frame, template) {
  return rasToWorld(
    ccfToRas([(bin.layer + 0.5) * step, (bin.row + 0.5) * step, (bin.col + 0.5) * step], frame),
    template,
  );
}
export function visibleCubes(bins, field = 'value') {
  return bins.filter((b) => b.value !== null && Number.isFinite(b[field]));
}
