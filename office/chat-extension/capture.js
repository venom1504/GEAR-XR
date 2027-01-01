(() => {
  if (globalThis.gearJournal) return;
  globalThis.gearJournal = true;
  let end;
  const claude = location.hostname === 'claude.ai';
  const selectors = claude
    ? '[data-testid="user-message"],.font-claude-response,[data-testid="assistant-message"]'
    : 'main [data-message-author-role="user"], main [data-message-author-role="assistant"], main [data-user-message-bubble], main [data-final-response] [data-response-body]';
  function messages() {
    const occurrences = new Map();
    return [...document.querySelectorAll(selectors)]
      .filter(
        (e) =>
          !e.parentElement.closest(selectors) &&
          e.getClientRects().length &&
          !e.closest('[hidden],[aria-hidden=true],aside,nav,[role=dialog]'),
      )
      .map((e) => {
        const role = e.matches(
          '[data-testid="user-message"],[data-message-author-role="user"],[data-user-message-bubble]',
        )
          ? 'User'
          : 'Assistant';
        const parts =
          role === 'Assistant'
            ? [
                ...e.querySelectorAll(
                  claude
                    ? '.standard-markdown, .progressive-markdown'
                    : '.markdown, [data-markdown-text-style="assistant-message"]',
                ),
              ].filter(
                (n) =>
                  n.getClientRects().length &&
                  !n.parentElement.closest(
                    '.markdown,.standard-markdown,.progressive-markdown,[data-markdown-text-style="assistant-message"]',
                  ),
              )
            : !claude && e.matches('[data-user-message-bubble]')
              ? [...e.querySelectorAll('.whitespace-pre-wrap')].filter(
                  (n) => n.getClientRects().length && !n.closest('[hidden],[aria-hidden=true]'),
                )
              : [];
        const text = (parts.length ? parts : [e]).map((p) => p.innerText.trim()).join('\n');
        const k = role + '\n' + text;
        const occurrence = (occurrences.get(k) || 0) + 1;
        occurrences.set(k, occurrence);
        return { role, text, identity: e.dataset.messageId || String(occurrence) };
      })
      .filter((m) => m.text);
  }
  const digest = async (s) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))),
      (v) => v.toString(16).padStart(2, '0'),
    ).join('');
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    if (m.action === 'stop') {
      end?.();
      reply({ ok: true });
      return;
    }
    if (m.action !== 'begin') return;
    end?.();
    const busy = () =>
      document.querySelector(
        '[data-testid="stop-button"],button[aria-label*="Stop generating"],button[aria-label="Stop Response"],[data-is-streaming="true"]',
      );
    if (conversation(location.href) !== m.url || busy()) {
      reply({ error: 'Wait for the reply to finish and reopen this chat.' });
      return;
    }
    const initial = messages();
    if (!initial.length) {
      reply({ error: 'No supported messages found. Wait for the saved conversation to load.' });
      return;
    }
    const signature = (x) => x.identity + '\n' + x.role + '\n' + x.text;
    let anchor = signature(initial.at(-1)),
      previous = '',
      stopped = false,
      count = 0,
      timer;
    const seen = new Set(m.history ? [] : initial.map(signature));
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;top:54px;right:14px;z-index:2147483647';
    const shadow = bar.attachShadow({ mode: 'closed' });
    shadow.innerHTML =
      '<div style="font:12px system-ui;background:#251610;color:#ffe9db;padding:9px 12px;border:1px solid #ff9055;border-radius:8px;max-width:300px"><span>GEAR-XR · Sharing this chat</span> <button style="cursor:pointer">Stop</button></div>';
    document.body.append(bar);
    const status = shadow.querySelector('span'),
      button = shadow.querySelector('button');
    const valid = () =>
      !stopped && bar.isConnected && chrome.runtime?.id && conversation(location.href) === m.url;
    function stop(error) {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('pagehide', leave);
      window.navigation?.removeEventListener('navigate', navigate);
      if (chrome.runtime?.id)
        chrome.runtime.sendMessage({ action: 'stop', nonce: m.nonce }).catch(() => {});
      if (error) {
        status.textContent = 'GEAR-XR stopped · ' + error;
        button.textContent = 'Dismiss';
        button.onclick = () => bar.remove();
      } else bar.remove();
    }
    const leave = () => stop();
    const navigate = (e) => {
      if (conversation(e.destination.url) !== m.url) leave();
    };
    end = leave;
    button.onclick = leave;
    window.addEventListener('pagehide', leave);
    window.navigation?.addEventListener('navigate', navigate);
    async function scan() {
      try {
        if (!valid()) return stop();
        const list = messages(),
          now = JSON.stringify(list);
        if (!busy() && now === previous) {
          const boundary = list.map(signature).lastIndexOf(anchor);
          if (!m.history && boundary === -1)
            return stop('Chat changed. Reopen the extension to resume.');
          for (let i = m.history ? 0 : boundary + 1; i < list.length; i++) {
            const item = list[i],
              key = signature(item);
            if (seen.has(key)) continue;
            if (
              /\b[\da-f]{64}\b|(?:gx_|gh[pousr]_|github_pat_|sk-|rnd_|xox[baprs]-)[\w-]{15,}|bearer\s+[\w.\-]{16,}|(?:password|api[_-]?key|client_secret|access_token)\s*[:=]\s*\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|https?:\/\/[^/\s]+\/api\/(?:v\d+\/)?webhooks\//i.test(
                item.text,
              )
            )
              return stop('Possible credential detected. Message skipped.');
            const turn = await digest(m.url + '\n' + key);
            const parts = messageParts(item.text);
            for (const [i, text] of parts.entries()) {
              if (!valid()) return stop();
              const r = await chrome.runtime.sendMessage({
                action: 'save',
                nonce: m.nonce,
                turn,
                role: item.role,
                text,
                ...(parts.length > 1 ? { part: i + 1, total: parts.length } : {}),
              });
              if (stopped) return;
              if (r.error) return stop(r.error);
            }
            seen.add(key);
            status.textContent = 'GEAR-XR · Sharing · ' + ++count + ' synced';
          }
          if (list.length) anchor = signature(list.at(-1));
        }
        previous = busy() ? '' : now;
        if (!stopped) timer = setTimeout(scan, 1800);
      } catch {
        stop('Check your connection and start again.');
      }
    }
    scan();
    reply({ ok: true });
  });
})();
