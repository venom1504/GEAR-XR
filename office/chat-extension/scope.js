function conversation(href) {
  const url = new URL(href);
  if (url.protocol !== 'https:' || url.port) return null;
  const match =
    url.hostname === 'chatgpt.com'
      ? url.pathname.match(/^\/(?:g\/[\w-]+\/)?c\/([\w-]+)\/?$/)
      : url.hostname === 'claude.ai' && url.pathname.match(/^\/chat\/([\w-]+)\/?$/);
  return match ? url.origin + url.pathname.replace(/\/$/, '') : null;
}

// Bound individual requests even after JSON escaping, not the conversation.
function messageParts(text) {
  if (text.length <= 48000 && JSON.stringify(text).length <= 108000) return [text];
  const parts = [];
  for (let start = 0; start < text.length; ) {
    let end = Math.min(start + 10000, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}
