importScripts('scope.js');
const storage = chrome.storage.session;
const get = async (id) => (await storage.get(String(id)))[String(id)];
async function clear(id) {
  await storage.remove(String(id));
  await chrome.action.setBadgeText({ tabId: id, text: '' }).catch(() => {});
}
chrome.tabs.onRemoved.addListener((id) => clear(id));
chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (!change.url && change.status !== 'loading') return;
  const session = await get(id);
  if (session && (change.status === 'loading' || conversation(change.url) !== session.url))
    await clear(id);
});
async function upload(key, data) {
  const res = await fetch('https://gear-xr-office.onrender.com/api/chat-journal', {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw Error(
      res.status === 401
        ? 'Upload code expired. Get a new one in Office.'
        : (await res.json()).error || 'Upload failed',
    );
  return res.json();
}
async function handle(m, sender) {
  if (sender.id !== chrome.runtime.id) throw Error('Unknown sender');
  if (sender.url === chrome.runtime.getURL('popup.html')) {
    const id = m.tab,
      tab = await chrome.tabs.get(id);
    if (m.action === 'stop') {
      await clear(id);
      return {};
    }
    const url = conversation(tab.url);
    if (!url || m.action !== 'start' || url !== m.url || !/^gx_[a-f0-9]{64}$/.test(m.key))
      throw Error('Choose a saved chat and paste a new journal upload code.');
    const session = { url, key: m.key, nonce: crypto.randomUUID() };
    const provider = new URL(url).hostname === 'claude.ai' ? 'Claude' : 'ChatGPT';
    await upload(m.key, { provider, nonce: session.nonce });
    await storage.set({ [id]: session });
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: id },
        files: ['scope.js', 'capture.js'],
      });
      const ack = await chrome.tabs.sendMessage(
        id,
        { action: 'begin', url, nonce: session.nonce, history: m.history },
        { documentId: result.documentId },
      );
      if (!ack?.ok) throw Error(ack?.error || 'Reload the chat and try again.');
      await chrome.action.setBadgeText({ tabId: id, text: 'ON' });
    } catch (e) {
      await clear(id);
      throw e;
    }
    return {};
  }
  const id = sender.tab?.id;
  if (!id || sender.frameId !== 0) throw Error('Invalid tab');
  const s = await get(id);
  if (
    !s ||
    s.nonce !== m.nonce ||
    conversation(sender.url) !== s.url ||
    conversation((await chrome.tabs.get(id)).url) !== s.url
  )
    throw Error('Sharing stopped');
  if (m.action === 'stop') {
    await clear(id);
    return {};
  }
  if (m.action !== 'save') throw Error('Unknown action');
  return upload(s.key, {
    nonce: s.nonce,
    turn: m.turn,
    role: m.role,
    text: m.text,
    part: m.part,
    total: m.total,
  });
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  handle(m, s).then(reply, (e) => reply({ error: e.message }));
  return true;
});
