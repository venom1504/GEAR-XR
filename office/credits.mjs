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
export function readProfile(form) {
  const name = (typeof form.realName === 'string' ? form.realName : '')
    .normalize('NFC')
    .trim()
    .replace(/ +/g, ' ');
  const github = normalize(typeof form.github === 'string' ? form.github : '');
  if (name.length > 60 || !/^\p{L}[\p{L}\p{M} .’'\-‐‑]*$/u.test(name))
    return {
      error:
        'Enter your real name using up to 60 letters, spaces, periods, hyphens or apostrophes.',
    };
  if (github.length > 39 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(github))
    return {
      error:
        'Enter your GitHub username, with or without @. Use up to 39 letters, digits and single hyphens. Leave out the profile URL.',
    };
  return { name, github };
}

export function profileConflict(profile, owner, access) {
  if (!access) return;
  const current = access.get(owner);
  if (current?.github && current.github !== profile.github)
    return 'This key is linked to a different GitHub username. Check the spelling or ask the owner for a replacement key.';
  if (current?.profileSet && current.name !== profile.name)
    return 'This key already has a real name. Use the same spelling as your first AI connection or request a replacement key.';
  for (const [id, other] of access) {
    if (owner === id || other.role === 'worker' || other.until <= Date.now()) continue;
    if (
      other.github === profile.github ||
      normalize(other.name) === normalize(profile.name) ||
      normalize(other.alias) === normalize(profile.name) ||
      (!other.github &&
        aliases.has(profile.github) &&
        displayName(other.name) === aliases.get(profile.github))
    )
      return 'That name or GitHub username belongs to another Office key. Use your own key or ask the owner to check the invitation.';
  }
}

export function creditIndex(profiles) {
  const handles = new Map(),
    authors = new Map(),
    members = new Map();
  function add(map, key, name) {
    key = normalize(key);
    if (!key) return;
    if (map.has(key) && map.get(key) !== name) map.set(key, null);
    else map.set(key, name);
  }
  for (const { name, github, alias } of profiles) {
    if (!name || !github) continue;
    const key = normalize(github);
    add(handles, key, name);
    add(members, name, name);
    add(members, alias, name);
    // A first name alone is too weak to identify an unfamiliar Git author.
    if (name.includes(' ') && !aliases.has(normalize(name))) add(authors, name, name);
    for (const [author, label] of aliases) {
      if (label !== aliases.get(key)) continue;
      add(authors, author, name);
      add(members, author, name);
    }
  }
  function credit(row) {
    const push = row.source === 'GitHub push';
    const login = row.login && row.login !== 'noreply' ? row.login : undefined;
    const key = normalize(login || row.author);
    // A known GitHub login takes priority over the free-form commit author.
    const person = handles.has(key)
      ? handles.get(key)
      : !login && !push && authors.has(key)
        ? authors.get(key)
        : aliases.get(key);
    return {
      ...row,
      credit: person || row.author || login,
      linkedCredit: Boolean(person),
      attribution: push ? 'Pushed by' : 'Authored by',
    };
  }
  credit.member = (name) =>
    members.has(normalize(name)) ? members.get(normalize(name)) || name : displayName(name);
  return credit;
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
