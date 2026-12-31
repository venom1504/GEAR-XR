(async () => {
  const $ = (s) => document.querySelector(s);
  const [{ id: tab, url: href }] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = href && conversation(href);
  if (!url) {
    $('output').textContent = 'Open a saved conversation on chatgpt.com or claude.ai.';
    return;
  }
  const session = (await chrome.storage.session.get(String(tab)))[tab];
  $('#setup').hidden = session?.url === url;
  $('#stop').hidden = !$('#setup').hidden;
  $('#stop').onclick = async () => {
    await chrome.runtime.sendMessage({ action: 'stop', tab });
    await chrome.tabs.sendMessage(tab, { action: 'stop' }).catch(() => {});
    window.close();
  };
  $('#start').onclick = async () => {
    $('#start').disabled = true;
    $('output').textContent = 'Connecting…';
    try {
      const r = await chrome.runtime.sendMessage({
        action: 'start',
        tab,
        url,
        key: $('#code').value.trim(),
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
