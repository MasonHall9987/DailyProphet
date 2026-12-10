import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Dev-only stand-in for the tablet's Kotlin server: same /api shapes, in-memory state.
 * The real server must keep these routes identical.
 */
export function mockApi(): Plugin {
  let state: unknown = null;
  const listeners = new Set<(s: string) => void>();
  const mediaDir = resolve(__dirname, '../public/media');

  return {
    name: 'dp-mock-api',
    configureServer(server) {
      server.middlewares.use('/api', (req, res, next) => {
        const url = req.url ?? '/';
        if (url.startsWith('/state') && req.method === 'GET') {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(state));
          return;
        }
        if (url.startsWith('/state') && req.method === 'PUT') {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            state = JSON.parse(body);
            listeners.forEach((l) => l(body));
            res.statusCode = 204;
            res.end();
          });
          return;
        }
        if (url.startsWith('/library')) {
          const files = readdirSync(mediaDir).filter((f) => f.endsWith('.mp4'));
          res.setHeader('content-type', 'application/json');
          res.end(
            JSON.stringify(
              files.map((f) => ({ id: f, name: f.replace(/\.mp4$/, ''), url: `/media/${f}`, preset: true })),
            ),
          );
          return;
        }
        if (url.startsWith('/events')) {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
          const send = (s: string) => res.write(`data: ${s}\n\n`);
          listeners.add(send);
          if (state) send(JSON.stringify(state));
          req.on('close', () => listeners.delete(send));
          return;
        }
        next();
      });
    },
  };
}
