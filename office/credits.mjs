// Display aliases only. Neither Git names nor GitHub handles authorize Office access.
const aliases = new Map([
  ['ritvik', 'Ritvik'],
  ['ronav', 'Ronav'],
  ['ritvik srivastava', 'Ritvik'],
  ['venom1504', 'Ritvik'],
  ['ronav kataria', 'Ronav'],
  ['ronavkataria2405-ops', 'Ronav'],
]);
const normalize = (s) => (s || '').trim().toLowerCase().replace(/^@/, '');
export const displayName = (s) => aliases.get(normalize(s)) || s;
export function creditIndex(profiles) {
  const names = new Map();
  for (const { name, github } of profiles) {
    if (!name || !github) continue;
    const key = normalize(github);
    const old = names.get(key);
    names.set(key, old === undefined || old === name ? name : null);
  }
  return (row) => {
    const push = row.source === 'GitHub push';
    const handle = row.login && row.login !== 'noreply' ? row.login : row.author;
    const key = normalize(handle);
    const person = names.has(key) ? names.get(key) : aliases.get(key);
    return {
      ...row,
      credit: person || row.author || handle,
      linkedCredit: Boolean(person),
      attribution: push ? 'Pushed by' : 'Authored by',
    };
  };
}

// A note's contents are only available through the journal. Keep them out of
// the map, including anything that looks like a run ID or an author in the body.
export const notes = new Set(['Team note', 'Reviewed import', 'Shared chat', 'AI handoff']);
export function noteRecord(r) {
  if (!/^(note|import):.+:0$/.test(r.id)) return;
  const ai = r.source === 'AI handoff';
  const match = ai && r.author.match(/^(.+) · (ChatGPT|Claude) · ([\w-]+)$/);
  const by = ai ? match?.[1] : r.author.split(' · via ').at(-1);
  return {
    id: r.id,
    at: r.at,
    topic: 'team',
    source: r.source,
    journal: true,
    title: r.title,
    text: r.source + ' · Open the journal for details.',
    author: r.author,
    credit: by,
    agent: match?.[3] || undefined,
    attribution: ai ? 'AI note for' : r.source === 'Shared chat' ? 'Shared by' : 'Added by',
  };
}
