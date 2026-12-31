import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { copySecret } from './public/journal.js';
import { createJournal } from './journal.mjs';

test('blocked clipboard can retry without creating a second key and clears on close', async (t) => {
  const buttons = [{}, {}, {}],
    fields = { input: { focus() {}, select() {} }, p: {}, h2: {} };
  const modal = {
    querySelector: (s) => fields[s],
    querySelectorAll: () => buttons,
    showModal() {},
    close() {
      this.onclose();
    },
    remove() {},
  };
  const doc = { createElement: () => modal, body: { append() {} } };
  const clipboard = {
    writeText: async () => {
      throw Error('blocked');
    },
  };
  for (const [name, value] of Object.entries({
    document: doc,
    window: new EventTarget(),
    navigator: { clipboard },
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }
  for (const token of ['a'.repeat(64), 'gx_' + 'b'.repeat(64)]) {
    clipboard.writeText = async () => {
      throw Error('blocked');
    };
    fields.input.type = 'password';
    await copySecret(token, 'Key');
    assert.match(fields.p.textContent, /blocked/);
    buttons[1].onclick();
    assert.equal(fields.input.type, 'text');
    assert.equal(fields.input.value, token);
    let copied;
    clipboard.writeText = async (x) => {
      copied = x;
    };
    await buttons[0].onclick();
    assert.equal(copied, token);
    buttons[2].onclick();
    assert.equal(fields.input.value, '');
  }
});
test('long selected-chat messages split without losing Unicode or whitespace', async () => {
  const split = runInNewContext(
    readFileSync(new URL('./chat-extension/scope.js', import.meta.url), 'utf8') + ';messageParts',
  );
  const message = 'x'.repeat(9999) + '🧬 ' + 'gene notes '.repeat(7000);
  const parts = split(message);
  assert.ok(parts.length > 1);
  const rows = [];
  const journal = createJournal({
    load: async () => [],
    save: async (entries) => rows.push(...entries),
  });
  for (const [i, part] of parts.entries()) {
    assert.ok(part.isWellFormed());
    await journal.add({ title: 'Text', body: part }, 'Tester', 'Shared chat', false, 'id' + i);
  }
  assert.equal(rows.map((r) => r.body).join(''), message);
  rows.length = 0;
  await journal.add({ title: 'Summary', body: message }, 'Tester', 'AI handoff');
  assert.ok(rows.length > 1);
  assert.equal(rows.map((r) => r.body).join(''), message.trim());
});
