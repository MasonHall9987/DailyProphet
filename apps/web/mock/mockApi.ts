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
  interface Upload { id: string; name: string; status: 'processing' | 'ready' | 'failed'; file: string; templates: string[]; error?: string }
  const uploads: Upload[] = [];
  const TEMPLATE_ID = /^[a-z0-9-]{1,40}$/;
  const isClip = (f: string) => f.endsWith('.mp4') && !f.startsWith('.');
  /** Presets: media/clip.mp4 is for every template; media/<template-id>/clip.mp4 is tagged for it. */
  const presets = () => {
    const out: Array<{ id: string; name: string; url: string; templates: string[] }> = [];
    const top = readdirSync(mediaDir, { withFileTypes: true });
    for (const f of top.filter((e) => e.isFile() && isClip(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ id: f.name, name: f.name.replace(/\.mp4$/, ''), url: `/media/${f.name}`, templates: [] });
    }
    for (const d of top.filter((e) => e.isDirectory() && TEMPLATE_ID.test(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      for (const f of readdirSync(resolve(mediaDir, d.name)).filter(isClip).sort()) {
        out.push({ id: `${d.name}/${f}`, name: f.replace(/\.mp4$/, ''), url: `/media/${d.name}/${f}`, templates: [d.name] });
      }
    }
    return out;
  };
  const isPreset = (id: string) => presets().some((p) => p.id === id);
  /** Same rules as UploadService.parseTemplates; null means refused. */
  const parseTemplates = (header: string | undefined): string[] | null => {
    const tags = [...new Set((header ?? '').split(',').map((t) => t.trim()).filter(Boolean))];
    return tags.length > 20 || tags.some((t) => !TEMPLATE_ID.test(t)) ? null : tags;
  };
  const cleanName = (raw: string) => raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);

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
          const templates = parseTemplates(req.headers['x-templates'] as string | undefined);
          if (!templates) {
            res.statusCode = 400;
            res.end('Bad template list');
            return;
          }
          const name = decodeURIComponent(String(req.headers['x-filename'] ?? 'Video')).replace(/\.[^.]*$/, '') || 'Video';
          const id = `u-${Math.random().toString(16).slice(2, 12).padEnd(10, '0')}`;
          const file = resolve(uploadDir, `${id}.mp4`);
          const out = createWriteStream(file);
          req.pipe(out);
          out.on('finish', () => {
            const up: Upload = { id, name, status: 'processing', file, templates };
            uploads.unshift(up);
            // Like the tablet: answer 202 now, finish "preparing" a moment later.
            setTimeout(() => (up.status = name.toLowerCase().includes('bad') ? 'failed' : 'ready'), 2500);
            if (name.toLowerCase().includes('bad')) up.error = "That file doesn't look like a video";
            res.statusCode = 202;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ id, name, status: 'processing', templates }));
          });
          return;
        }
        if (url.startsWith('/videos/') && req.method === 'PATCH') {
          const id = decodeURIComponent(url.slice('/videos/'.length));
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            const send = (code: number, text: string, type = 'text/plain') => {
              res.statusCode = code;
              res.setHeader('content-type', type);
              res.end(text);
            };
            let j: { templates?: unknown; name?: unknown };
            try {
              j = JSON.parse(body);
            } catch {
              return send(400, 'Expected {"templates": [...], "name": "..."}');
            }
            if (isPreset(id)) return send(403, "Preset videos can't be changed");
            const up = uploads.find((u) => u.id === id);
            if (!up) return send(404, 'Not found');
            let templates = up.templates;
            if (j.templates !== undefined) {
              const t = Array.isArray(j.templates) && j.templates.every((x) => typeof x === 'string') ? parseTemplates((j.templates as string[]).join(',')) : null;
              if (!t) return send(400, 'Bad template list');
              templates = t;
            }
            let name = up.name;
            if (j.name !== undefined) {
              name = typeof j.name === 'string' ? cleanName(j.name) : '';
              if (!name) return send(400, "The name can't be empty");
            }
            up.templates = templates;
            up.name = name;
            send(200, JSON.stringify({ id, name, status: up.status, templates }), 'application/json');
          });
          return;
        }
        if (url.startsWith('/videos/') && req.method === 'DELETE') {
          const id = decodeURIComponent(url.slice('/videos/'.length));
          const i = uploads.findIndex((u) => u.id === id);
          if (i < 0) {
            res.statusCode = isPreset(id) ? 403 : 404;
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
          const items = [
            ...presets().map((p) => ({ ...p, preset: true, status: 'ready' })),
            ...uploads.map((u) => ({
              id: u.id,
              name: u.name,
              preset: false,
              status: u.status,
              templates: u.templates,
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
