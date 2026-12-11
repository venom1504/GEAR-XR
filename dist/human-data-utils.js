// Pure data operations shared by the human viewer and verification tests.
export function finiteMean(values) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}
export function probesForGene(data, gene) {
  return data.probes.filter((p) => p.display_gene === gene).sort((a, b) => a.id - b.id);
}
export function summarizeHumanRna(data, probeId, donor = 'all') {
  const probe = data.probes.find((p) => p.id === Number(probeId));
  if (!probe) throw Error('Unknown human microarray probe');
  const rows = data.samples.flatMap((s, i) => {
    const value = probe.expression_level[i];
    return (donor === 'all' || String(s.donor.id) === String(donor)) &&
      typeof value === 'number' &&
      Number.isFinite(value)
      ? [{ ...s, value, index: i }]
      : [];
  });
  const regions = {};
  for (const [id, mapping] of Object.entries(data.mapping)) {
    const samples = rows.filter((r) => mapping.source_structure_ids.includes(r.structure.id));
    const byDonor = new Map();
    for (const r of samples) {
      if (!byDonor.has(r.donor.id)) byDonor.set(r.donor.id, []);
      byDonor.get(r.donor.id).push(r.value);
    }
    const donorMeans = [...byDonor].map(([id, values]) => ({
      id,
      n: values.length,
      mean: finiteMean(values),
    }));
    regions[id] = {
      value: finiteMean(donorMeans.map((d) => d.mean)),
      sampleCount: samples.length,
      donorCount: donorMeans.length,
      donorMeans,
      samples,
      mapping,
    };
  }
  const values = Object.values(regions)
    .map((r) => r.value)
    .filter((v) => v !== null);
  return {
    probe,
    rows,
    regions,
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
  };
}
export const RNA_COLORS = ['#133b63', '#366e88', '#65a29a', '#b6cc8a', '#f9e76a'];
export function rnaColor(value, min, max) {
  if (value === null || !Number.isFinite(value) || min === null || max === null) return '#737373';
  const t = max === min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const p = t * (RNA_COLORS.length - 1),
    a = Math.min(Math.floor(p), RNA_COLORS.length - 2),
    f = p - a;
  const parse = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const c = parse(RNA_COLORS[a]),
    d = parse(RNA_COLORS[a + 1]);
  return (
    '#' +
    c
      .map((v, i) =>
        Math.round(v + (d[i] - v) * f)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function filterHumanCells(data, { donor = 'all', className = 'all', type = 'all' } = {}) {
  return data.cells.filter(
    (c) =>
      (donor === 'all' || data.donors[c[4]].id === donor) &&
      (className === 'all' || data.types[c[3]].class === className) &&
      (type === 'all' || String(c[3]) === String(type)),
  );
}
export function filterHumanIsh(data, { gene = 'NRXN1', condition = 'all', age = 'all' } = {}) {
  return data.experiments.filter(
    (e) =>
      e.gene === gene &&
      (condition === 'all' || e.condition === condition) &&
      (age === 'all' || e.age_years === Number(age)),
  );
}
export function csv(rows) {
  return (
    rows
      .map((row) => row.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(','))
      .join('\n') + '\n'
  );
}

// Request the Allen image service's original-color image, never a recolored rendering.
export function sourceIshImageUrl(imageId, view = 'stain') {
  if (!Number.isSafeInteger(Number(imageId)) || Number(imageId) <= 0)
    throw Error('Invalid Allen section image ID');
  if (!['stain', 'mask'].includes(view)) throw Error('Unknown Allen image view');
  const url = new URL(`https://api.brain-map.org/api/v2/image_download/${imageId}`);
  url.searchParams.set('downsample', '3');
  url.searchParams.set('quality', '100');
  if (view === 'mask') url.searchParams.set('view', 'expression');
  return url.href;
}
export function fitIshImage(imageWidth, imageHeight, frameWidth, frameHeight, zoom = 1) {
  if (
    ![imageWidth, imageHeight, frameWidth, frameHeight, zoom].every(
      (v) => Number.isFinite(v) && v > 0,
    )
  )
    return null;
  const fitScale = Math.min(frameWidth / imageWidth, frameHeight / imageHeight);
  return { width: imageWidth * fitScale * zoom, height: imageHeight * fitScale * zoom, fitScale };
}
