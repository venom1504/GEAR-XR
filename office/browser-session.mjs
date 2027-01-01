// A successful OAuth exchange authorizes the browser that approved it. The
// provider never receives this cookie, and it can't be used as an MCP token.
import { createHash } from 'node:crypto';

export const extensionOrigin = 'chrome-extension://jcijfhhkcjphppnaakkplamignjohfjd';
export function browserSession(origin, storage) {
  const secure = origin.startsWith('https:');
  const prefix = (secure ? '__Host-' : '') + 'gear-';
  const cookie = (name, value, seconds) =>
    prefix + name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + seconds +
    (secure ? '; Secure' : '');
  function resolve(req, res, promote = false) {
    const value = name => (req.headers.cookie || '').split(/;\s*/)
      .find(v => v.startsWith(prefix + name + '='))?.split('=')[1];
    const lookup = proof => {
      if (!proof || !/^[\w-]{43}$/.test(proof)) return;
      const key = createHash('sha256').update(proof).digest('base64url');
      return [...storage.grants.values()].find(g =>
        g.browser === key && g.until > Date.now() && storage.access.has(g.owner));
    };
    // Starting or cancelling another authorization must not sign the user out.
    const pending = value('consent');
    const next = promote && lookup(pending);
    if (next && pending !== value('view')) {
      res.setHeader('Set-Cookie', [
        cookie('view', pending, 31536000),
      ]);
      return next;
    }
    return lookup(value('view'));
  }
  function forget(res) {
    res.setHeader('Set-Cookie', [cookie('view', '', 0), cookie('consent', '', 0)]);
  }
  return { resolve, forget };
}
