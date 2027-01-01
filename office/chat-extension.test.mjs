import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = name => readFileSync(new URL('./chat-extension/' + name, import.meta.url), 'utf8');
const code = 'gx_' + 'a'.repeat(64);
const office = 'https://gear-xr-office.onrender.com/api/';

function fixture(url = 'https://chatgpt.com/c/chat-one', issue = () => Response.json({ code })) {
  const requests = [], begins = [], store = {}, tab = { id: 101, active: true, url };
  let listener, updated;
  const chrome = {
    runtime: {
      id: 'test',
      getURL: file => 'chrome-extension://test/' + file,
      onMessage: { addListener: fn => { listener = fn; } },
    },
    storage: { session: {
      get: async key => ({ [key]: store[key] }),
      set: async item => Object.assign(store, structuredClone(item)),
      remove: async key => delete store[key],
    } },
    action: { setBadgeText: async () => {} },
    tabs: {
      onRemoved: { addListener() {} },
      onUpdated: { addListener: fn => { updated = fn; } },
      get: async () => ({ ...tab }),
      sendMessage: async (id, msg, target) => {
        assert.equal(target.documentId, 'original');
        begins.push(msg);
        return { ok: true };
      },
    },
    scripting: { executeScript: async () => [{ documentId: 'original' }] },
  };
  const fetch = async (path, options) => {
    requests.push({ path, ...options });
    if (path === office + 'ai-upload-code') return issue(tab);
    assert.equal(path, office + 'chat-journal');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.Authorization, 'Bearer ' + code);
    return Response.json({ ok: true });
  };
  runInNewContext(source('scope.js') + '\n' + source('worker.js'), {
    URL, AbortSignal, chrome, crypto, fetch, importScripts() {},
  });
  const popup = { id: 'test', url: chrome.runtime.getURL('popup.html') };
  const send = (msg, sender) => new Promise(resolve => listener(msg, sender, resolve));
  return {
    requests, begins, tab, store,
    start: extra => send({ action: 'start', tab: tab.id, url, ...extra }, popup),
    stop: () => send({ action: 'stop', tab: tab.id }, popup),
    reload: () => updated(tab.id, { status: 'loading' }),
    save: (extra = {}) => send(
      { action: 'save', nonce: begins[0]?.nonce, text: 'visible message', role: 'User', turn: 'b'.repeat(64) },
      { id: 'test', frameId: 0, url, tab, documentId: 'original', ...extra },
    ),
  };
}

test('connecting one selected chat requests a cookie-scoped code without sending text or URL', async () => {
  const f = fixture();
  assert.equal(f.requests.length, 0);
  assert.equal((await f.start()).error, undefined);
  const [request, pair] = f.requests;
  assert.equal(request.path, office + 'ai-upload-code');
  assert.equal(request.method, 'POST');
  assert.equal(request.credentials, 'include');
  assert.equal(request.redirect, 'error');
  assert.equal(request.headers['X-Gear-Extension'], '1');
  assert.deepEqual(JSON.parse(request.body), { provider: 'ChatGPT' });
  assert.equal(JSON.parse(pair.body).provider, 'ChatGPT');
  assert.equal(f.begins[0].history, false);
  assert.ok(!JSON.stringify(f.begins).includes(code));
  assert.ok((await f.save()).ok);
  assert.equal(JSON.parse(f.requests[2].body).text, 'visible message');
  await f.stop();
  assert.match((await f.save()).error, /stopped/);
  assert.equal(f.requests.length, 3);
});

test('blocked session fails closed, optional code fallback and explicit history still work', async () => {
  const f = fixture('https://claude.ai/chat/chat-one', () => Response.json({ error: 'Reconnect Claude' }, { status: 401 }));
  assert.match((await f.start()).error, /Reconnect Claude.*one-time upload code/);
  assert.equal(f.begins.length, 0);
  assert.equal((await f.start({ key: code, history: true })).error, undefined);
  assert.equal(f.begins[0].history, true);
  assert.equal(f.requests.length, 2);
  assert.equal(JSON.parse(f.requests[1].body).provider, 'Claude');
});

test('unauthorized pages, tab navigation and reloaded documents cannot upload', async () => {
  for (const url of [undefined, 'https://chatgpt.com/', 'https://chatgpt.com.example/c/chat-one', 'https://claude.ai/projects/abc']) {
    const f = fixture();
    f.tab.url = url;
    assert.ok((await f.start()).error);
    assert.equal(f.requests.length, 0);
  }
  const race = fixture('https://chatgpt.com/c/chat-one', tab => {
    tab.url = 'https://chatgpt.com/c/chat-two';
    return Response.json({ code });
  });
  assert.match((await race.start()).error, /Chat changed/);
  assert.equal(race.begins.length, 0);
  const f = fixture();
  await f.start();
  assert.ok((await f.save({ frameId: 1 })).error);
  assert.ok((await f.save({ documentId: 'another-document' })).error);
  assert.ok((await f.save({ url: 'https://chatgpt.com/c/chat-two' })).error);
  await f.reload();
  assert.ok((await f.save()).error);
  assert.equal(f.requests.length, 2);
});

function chatFixture(history) {
  const url = 'https://chatgpt.com/c/chat-one';
  const saved = [], nodes = [];
  const status = {}, button = {};
  let listener, scan, active = true, busy = false;
  function append(role, content) {
    nodes.push({
      dataset: { messageId: 'id-' + nodes.length },
      parentElement: { closest: () => null },
      getClientRects: () => [1],
      closest: () => null,
      matches: selector => role === 'User' && selector.includes('[data-user-message-bubble]'),
      querySelectorAll: () => [],
      innerText: content,
    });
  }
  append('User', 'Older question');
  append('Assistant', 'Older answer');
  const bar = {
    style: {},
    get isConnected() { return active; },
    attachShadow: () => ({ querySelector: s => s === 'button' ? button : status }),
    remove() { active = false; },
  };
  const runtime = {
    id: 'test',
    onMessage: { addListener: fn => { listener = fn; } },
    sendMessage: async msg => {
      if (msg.action === 'save') saved.push([msg.role, msg.text]);
      return { ok: true };
    },
  };
  const location = new URL(url);
  runInNewContext(source('scope.js') + '\n' + source('capture.js'), {
    URL, crypto, TextEncoder, location, chrome: { runtime },
    document: {
      querySelectorAll: () => nodes,
      querySelector: () => busy,
      createElement: () => bar,
      body: { append() {} },
    },
    window: { addEventListener() {}, removeEventListener() {} },
    setTimeout: fn => { scan = fn; }, clearTimeout() { scan = null; },
  });
  listener({ action: 'begin', url, nonce: 'test', history }, {}, msg => assert.ok(msg.ok));
  return {
    append, saved, status, location,
    setBusy: value => { busy = value; },
    tick: async () => { if (scan) await scan(); },
  };
}

test('selected-chat capture ignores prior and streaming content, saves both sides once and stops on navigation', async () => {
  const chat = chatFixture(false);
  await chat.tick();
  assert.deepEqual(chat.saved, []);
  chat.setBusy(true);
  chat.append('User', 'New question');
  await chat.tick();
  await chat.tick();
  assert.deepEqual(chat.saved, []);
  chat.append('Assistant', 'Final answer');
  chat.setBusy(false);
  await chat.tick();
  await chat.tick();
  await chat.tick();
  assert.deepEqual(chat.saved, [['User', 'New question'], ['Assistant', 'Final answer']]);
  chat.location.href = 'https://chatgpt.com/c/private';
  chat.append('User', 'Other conversation');
  await chat.tick();
  await chat.tick();
  assert.equal(chat.saved.length, 2);
});

test('explicit history mode includes earlier loaded messages but stops before a suspected credential', async () => {
  const chat = chatFixture(true);
  await chat.tick();
  assert.deepEqual(chat.saved, [['User', 'Older question'], ['Assistant', 'Older answer']]);
  chat.append('User', 'api_key=private_test_value');
  await chat.tick();
  await chat.tick();
  assert.match(chat.status.textContent, /Possible credential/);
  assert.equal(chat.saved.length, 2);
});
