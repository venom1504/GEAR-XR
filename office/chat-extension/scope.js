function conversation(href) {
  const url = new URL(href);
  if (url.protocol !== 'https:' || url.port) return null;
  const match =
    url.hostname === 'chatgpt.com'
      ? url.pathname.match(/^\/(?:g\/[\w-]+\/)?c\/([\w-]+)\/?$/)
      : url.hostname === 'claude.ai' && url.pathname.match(/^\/chat\/([\w-]+)\/?$/);
  return match ? url.origin + url.pathname.replace(/\/$/, '') : null;
}
