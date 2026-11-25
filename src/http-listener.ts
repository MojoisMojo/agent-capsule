import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

interface ListenOptions { hostname: string; port: number; maximum: number; }
type Handler = (request: Request) => Promise<Response>;

/** Host one Web Request handler on the native listener for either runtime. */
export function listenHTTP({hostname, port, maximum}: ListenOptions, handle: Handler) {
  if (typeof Bun !== 'undefined') {
    const server = Bun.serve({hostname, port, idleTimeout: 120, maxRequestBodySize: maximum, fetch: handle});
    return {ready: Promise.resolve(), get url() { return server.url.href.replace(/\/$/, ''); }, stop: () => server.stop(true)};
  }
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method ?? 'GET';
      const headers = new Headers();
      for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
        headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
      }
      if (Number(headers.get('content-length')) > maximum) {
        outgoing.writeHead(413, {'connection': 'close'}).end();
        return;
      }
      const authority = headers.get('host');
      const path = incoming.url ?? '/';
      if (!authority || !path.startsWith('/') || path.startsWith('//')) {
        outgoing.writeHead(400).end();
        return;
      }
      const init: RequestInit & {duplex?: 'half'} = {method, headers};
      if (method !== 'GET' && method !== 'HEAD') {
        init.body = Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>;
        init.duplex = 'half';
      }
      const response = await handle(new Request('http://' + authority + path, init));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.from(response.body), outgoing);
      else outgoing.end();
    } catch {
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(400, {'connection': 'close'}).end();
    }
  });
  server.requestTimeout = 120_000;
  const ready = new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, hostname, () => { server.off('error', reject); resolve(); });
  });
  return {
    ready,
    get url() {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Registry has not started listening');
      return 'http://' + (hostname.includes(':') ? '[' + hostname + ']' : hostname) + ':' + address.port;
    },
    stop() { server.close(); server.closeAllConnections(); },
  };
}
