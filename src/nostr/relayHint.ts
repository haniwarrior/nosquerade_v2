/** Public DNS hosts over WSS only. No credentials, IP literals or local namespaces. */
export function safeRelayHint(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(input)) return;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (url.protocol !== 'wss:' || url.username || url.password || url.hash ||
        host.includes(':') || /^[\d.]+$/.test(host) || !host.includes('.') ||
        /(^|\.)(localhost|local|internal|lan|home|test|invalid|onion)$/.test(host) ||
        host.length>253 || !host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return;
    url.hostname = host;
    return url.pathname === '/' && !url.search ? url.href.slice(0,-1) : url.href;
  } catch { return; }
}
