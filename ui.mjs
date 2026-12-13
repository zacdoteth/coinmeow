// The browser loads the released CoinMeow client. This adapter only reads
// static resources from the app origin. It never passes browser queries,
// request headers, cookies or the local API key to that origin.
const asset = /^\/(?:index\.html|account-sdk\.js|manifest\.webmanifest|cm-[a-f0-9]+\.(?:css|js)|(?:brand|icons|toys|fonts|oto)\/[a-zA-Z0-9_@-]+\.(?:json|svg|webp|png|woff2|m4a))$/;

export async function ui(path, res) {
  if (path !== '/' && !asset.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const resource = await fetch('https://coinmeow.app' + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    if (!resource.ok) {
      res.writeHead(resource.status).end();
      return;
    }
    const bytes = new Uint8Array(await resource.arrayBuffer());
    res.writeHead(200, {
      'content-type': resource.headers.get('content-type') || 'application/octet-stream',
      'cache-control': path.startsWith('/cm-') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer'
    });
    res.end(bytes);
  } catch {
    res.writeHead(502, {'content-type': 'text/plain'}).end('CoinMeow client unavailable. Check your network and reload.');
  }
}
