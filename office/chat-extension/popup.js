(async () => {
  const $ = (s) => document.querySelector(s);
  const [{ id: tab, url: href }] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = href && conversation(href);
  if (!url) {
    $('output').textContent = 'Open a saved conversation on chatgpt.com or claude.ai.';
    return;
  }
  $('#provider').textContent = new URL(url).hostname === 'claude.ai' ? 'Claude' : 'ChatGPT';
  const session = (await chrome.storage.session.get(String(tab)))[tab];
  $('#setup').hidden = session?.url === url;
  $('#stop').hidden = !$('#setup').hidden;
  $('#stop').onclick = async () => {
    await chrome.runtime.sendMessage({ action: 'stop', tab });
    await chrome.tabs.sendMessage(tab, { action: 'stop' }).catch(() => {});
    window.close();
  };
  $('#start').onclick = async () => {
    const key = $('#fallback').open ? $('#code').value.trim() : '';
    if ($('#fallback').open && !/^gx_[a-f0-9]{64}$/.test(key)) {
      $('output').textContent = 'Paste the one-time upload code, or close this section to use your AI connection.';
      return;
    }
    $('#start').disabled = true;
    $('output').textContent = 'Connecting…';
    try {
      const r = await chrome.runtime.sendMessage({
        action: 'start',
        tab,
        url,
        key,
        history: $('#history').checked,
      });
      if (r.error) throw Error(r.error);
      window.close();
    } catch (e) {
      $('output').textContent = e.message;
      $('#start').disabled = false;
    }
  };
})();
