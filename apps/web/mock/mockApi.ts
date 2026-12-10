import { createReadStream, createWriteStream, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  const uploadDir = resolve(tmpdir(), 'dp-mock-uploads');
  mkdirSync(uploadDir, { recursive: true });
  interface Upload { id: string; name: string; status: 'processing' | 'ready' | 'failed'; file: string; error?: string }
  const uploads: Upload[] = [];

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
        if (url === '/videos' && req.method === 'POST') {
          const name = decodeURIComponent(String(req.headers['x-filename'] ?? 'Video')).replace(/\.[^.]*$/, '') || 'Video';
          const id = `u-${Math.random().toString(16).slice(2, 12).padEnd(10, '0')}`;
          const file = resolve(uploadDir, `${id}.mp4`);
          const out = createWriteStream(file);
          req.pipe(out);
          out.on('finish', () => {
            const up: Upload = { id, name, status: 'processing', file };
            uploads.unshift(up);
            // Like the tablet: answer 202 now, finish "preparing" a moment later.
            setTimeout(() => (up.status = name.toLowerCase().includes('bad') ? 'failed' : 'ready'), 2500);
            if (name.toLowerCase().includes('bad')) up.error = "That file doesn't look like a video";
            res.statusCode = 202;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ id, name, status: 'processing' }));
          });
          return;
        }
        if (url.startsWith('/videos/') && req.method === 'DELETE') {
          const id = decodeURIComponent(url.slice('/videos/'.length));
          const i = uploads.findIndex((u) => u.id === id);
          if (i < 0) {
            res.statusCode = readdirSync(mediaDir).includes(id) ? 403 : 404;
            res.end();
            return;
          }
          rmSync(uploads[i]!.file, { force: true });
          uploads.splice(i, 1);
          res.statusCode = 204;
          res.end();
          return;
        }
        if (url.startsWith('/library')) {
          const files = readdirSync(mediaDir).filter((f) => f.endsWith('.mp4'));
          const items = [
            ...files.map((f) => ({ id: f, name: f.replace(/\.mp4$/, ''), url: `/media/${f}`, preset: true, status: 'ready' })),
            ...uploads.map((u) => ({
              id: u.id,
              name: u.name,
              preset: false,
              status: u.status,
              ...(u.status === 'ready' ? { url: `/api/mock-media/${u.id}.mp4` } : {}),
              ...(u.error ? { error: u.error } : {}),
            })),
          ];
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(items));
          return;
        }
        if (url.startsWith('/mock-media/')) {
          const file = resolve(uploadDir, url.slice('/mock-media/'.length).replace(/[^\w.-]/g, ''));
          try {
            const size = statSync(file).size;
            res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': size });
            createReadStream(file).pipe(res);
          } catch {
            res.statusCode = 404;
            res.end();
          }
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
