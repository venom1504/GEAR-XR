// Only operate on entries already scoped to the caller by journal.read.
export function isMessage(row) {
  return row.id.startsWith('chat:') || ['Shared chat', 'Discord', 'Reviewed import'].includes(row.source);
}

export function chronological(a, b) {
  if (a.at !== b.at) return a.at - b.at;
  const root = id => id.replace(/:\d+$/, '');
  const left = root(a.id), right = root(b.id);
  if (left !== right) return left < right ? -1 : 1;
  return Number(a.id.slice(left.length + 1)) - Number(b.id.slice(right.length + 1));
}

export function page(entries, scope, direction, anchor, link) {
  const rows = (scope === 'transcript' ? entries.filter(isMessage) : [...entries]).sort(chronological);
  const backwards = direction === 'latest';
  if (backwards) rows.reverse();
  // Anchor by record so new arrivals don't shift every subsequent page.
  const start = anchor ? rows.findIndex(e => e.id === anchor) + 1 : 0;
  if (anchor && !start) throw Error('Unavailable cursor');
  const records = [];
  let length = 0;
  for (let i = start; i < rows.length; i++) {
    const e = rows[i];
    if (records.length && (records.length >= 24 || length + e.body.length > 16000)) break;
    records.push({...link(e), at:e.at, author:e.author, source:e.source, text:e.body});
    length += e.body.length;
  }
  const next = start + records.length < rows.length
    ? scope + ':' + direction + ':' + records.at(-1).id : null;
  if (backwards) records.reverse();
  return {scope, direction, records, next, totalParts:rows.length};
}
