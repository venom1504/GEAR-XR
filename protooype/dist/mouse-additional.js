import { makeCellLookup, pointAt } from './mouse-cells-utils.js?v=cell-id-1';
const base = 'assets/mouse-additional/';

async function read(record) {
  const response = await fetch(base + record.file);
  if (!response.ok) throw Error('Cell download HTTP ' + response.status);
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  if (
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') !==
    record.sha256
  )
    throw Error('Cell file checksum mismatch');
  const raw = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  if (raw.byteLength !== record.bytes) throw Error('Unexpected cell file length');
  return raw;
}
export function appendRegistered(points, data, release, raw) {
  const n = release.count;
  if (
    release.base !== data.point_sha256 ||
    raw.byteLength !== 41 * n ||
    points.length + n !== data.joined_registered_cells ||
    points.length + n + release.other !== release.total
  )
    throw Error('Incompatible cell release');
  const additions = {
    positions: new Float32Array(raw, 0, n * 3),
    clusters: new Uint16Array(raw, 12 * n, n),
    regions: new Uint16Array(n),
    sections: new Uint16Array(raw, 14 * n, n),
    confidence: new Float32Array(raw, 16 * n, n * 2),
    quality: new Uint8Array(raw, 24 * n, n),
    ids: new Uint8Array(raw, 25 * n, n * 16),
  };
  for (const [name, extra] of Object.entries(additions)) {
    const original = points[name],
      joined = new original.constructor(original.length + extra.length);
    joined.set(original);
    joined.set(extra, original.length);
    points[name] = joined;
  }
  points.length += n;
  data.clusters.push(...release.clusters);
  data.region_cluster_counts.push(...release.counts);
  data.additional = release;
}
export async function loadRegistered(points, data) {
  const response = await fetch(base + 'release.json');
  if (!response.ok) throw Error('Cell release HTTP ' + response.status);
  const release = await response.json();
  appendRegistered(points, data, release, await read(release.registered));
}
export async function appendRNA(values, release, symbol) {
  const extra = new Float32Array(await read(release.genes[symbol]));
  if (extra.length !== release.count || !extra.every((x) => Number.isFinite(x) && x >= 0))
    throw Error('Invalid additional RNA');
  const result = new Float32Array(values.length + extra.length);
  result.set(values);
  result.set(extra, values.length);
  return result;
}
export function catalogFrom(raw, release) {
  const n = release.other;
  if (raw.byteLength !== 19 * n) throw Error('Invalid ID catalog');
  const ids = new Uint8Array(raw, 0, 16 * n),
    sections = new Uint8Array(raw, 16 * n, n),
    alias = new DataView(raw, 17 * n);
  const lookup = makeCellLookup({ ids, length: n });
  return {
    lookup,
    record(i) {
      let id = 0n;
      for (let j = i * 16; j < (i + 1) * 16; j++) id = id * 256n + BigInt(ids[j]);
      return {
        id: String(id),
        section: release.sections[sections[i]],
        cluster: release.labels[alias.getUint16(i * 2, true)],
      };
    },
  };
}
export function sparseValue(raw, i) {
  const n = raw.byteLength / 8;
  if (!Number.isInteger(n)) throw Error('Invalid sparse RNA');
  const rows = new Uint32Array(raw, 0, n),
    values = new Float32Array(raw, n * 4, n);
  let lo = 0,
    hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid] < i) lo = mid + 1;
    else hi = mid;
  }
  return rows[lo] === i ? values[lo] : 0;
}
export function createCatalog({ points, data, select }) {
  const r = data.additional;
  let pending, gene, vector;
  function catalog() {
    return (pending ??= read(r.catalog)
      .then((raw) => catalogFrom(raw, r))
      .catch((error) => {
        pending = null;
        throw error;
      }));
  }
  const details = document.createElement('details');
  details.className = 'source-catalog';
  details.innerHTML =
    '<summary>Browse all source cells</summary><select aria-label="Cell coverage"></select><p></p><div></div><button type="button">Previous</button> <button type="button">Next</button>';
  const group = details.querySelector('select'),
    status = details.querySelector('p'),
    list = details.querySelector('div'),
    [prev, next] = details.querySelectorAll('button');
  const groups = [
    ['Verified region', 0, data.rendered_cells],
    ['Position only · no region', data.rendered_cells, r.count],
    ['No position · typed', points.length, r.typed],
    ['RNA only', points.length + r.typed, r.other - r.typed],
  ];
  for (const [label, , n] of groups) group.add(new Option(label + ' · ' + n.toLocaleString()));
  let page = 0,
    serial = 0;
  async function show() {
    const job = ++serial;
    const [, start, n] = groups[group.selectedIndex];
    const first = page * 10,
      end = Math.min(n, first + 10);
    list.replaceChildren();
    prev.disabled = page === 0;
    next.disabled = end === n;
    status.textContent = 'Loading source IDs…';
    try {
      const other = start >= points.length ? await catalog() : null;
      if (job !== serial) return;
      status.textContent =
        (first + 1).toLocaleString() + '–' + end.toLocaleString() + ' of ' + n.toLocaleString();
      for (let i = first; i < end; i++) {
        const id = other
          ? other.record(start + i - points.length).id
          : pointAt(points, start + i)[0];
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = id;
        button.onclick = () => select(id);
        list.append(button);
      }
    } catch (e) {
      if (job === serial) status.textContent = e.message;
    }
  }
  group.onchange = () => {
    page = 0;
    show();
  };
  prev.onclick = () => {
    page--;
    show();
  };
  next.onclick = () => {
    page++;
    show();
  };
  details.ontoggle = () => {
    if (details.open) show();
  };
  return {
    details,
    async find(id) {
      const c = await catalog(),
        index = c.lookup(id);
      if (index < 0) return null;
      return { ...c.record(index), index };
    },
    async value(symbol, index) {
      if (symbol !== gene) {
        gene = symbol;
        vector = read(r.sparse[symbol]).catch((e) => {
          if (gene === symbol) gene = null;
          throw e;
        });
      }
      return sparseValue(await vector, index);
    },
  };
}
