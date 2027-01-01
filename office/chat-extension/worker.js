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
const codePattern = /^gx_[a-f0-9]{64}$/;
// Only the explicit popup action may request a scoped code. No chat text,
// conversation URL or team key goes to the cookie-authenticated endpoint.
async function issueCode(provider) {
  const res = await fetch('https://gear-xr-office.onrender.com/api/ai-upload-code', {
    method: 'POST',
    redirect: 'error',
    credentials: 'include',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json', 'X-Gear-Extension': '1' },
    body: JSON.stringify({ provider }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !codePattern.test(data?.code))
    throw Error((data?.error || 'Connect ' + provider + ' to Second Brain in this Chrome profile.') +
      ' You can also use a one-time upload code.');
  return data.code;
}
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
        ? 'Sharing expired. Open the extension to share this chat again.'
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
    if (!url || !tab.active || m.action !== 'start' || url !== m.url)
      throw Error('Choose a saved conversation and reopen the extension.');
    if (m.key && !codePattern.test(m.key)) throw Error('Invalid upload code.');
    const provider = new URL(url).hostname === 'claude.ai' ? 'Claude' : 'ChatGPT';
    const key = m.key || await issueCode(provider);
    const session = { url, key, nonce: crypto.randomUUID() };
    await upload(key, { provider, nonce: session.nonce });
    const selected = await chrome.tabs.get(id);
    if (!selected.active || conversation(selected.url) !== url)
      throw Error('Chat changed. Reopen the extension on the chat you want to share.');
    await storage.set({ [id]: session });
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: id },
        files: ['scope.js', 'capture.js'],
      });
      session.documentId = result.documentId;
      if (!session.documentId || (await get(id))?.nonce !== session.nonce)
        throw Error('Chat closed. Reopen the extension to share.');
      await storage.set({ [id]: session });
      const ack = await chrome.tabs.sendMessage(
        id,
        { action: 'begin', url, nonce: session.nonce, history: m.history === true },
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
    !s.documentId || sender.documentId !== s.documentId ||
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
