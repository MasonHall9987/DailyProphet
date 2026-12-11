import { copyFileSync, createReadStream, createWriteStream, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Dev-only stand-in for the tablet's Kotlin server: same /api shapes, in-memory state.
 * The real server must keep these routes identical.
 *
 * "Make a moving photo" is faked here with canned ideas, prompts and words, and a sample clip after ~15 s, so the wizard
 * can be built and tried without spending money. Dev switches (open in a browser tab, or curl):
 *   /api/mock/magic?keys=0         pretend the fal.ai key isn't set (the button disappears)
 *   /api/mock/magic?keys=1         the key is set again
 *   /api/mock/magic?spent=1450     cents already spent this month (the cap is $15), e.g. to hit the cap
 *   /api/mock/magic?cap=300        the monthly cap in cents
 *   /api/mock/magic?offline=1      the tablet has no internet (starting a clip answers 'offline')
 * and in the wizard's idea box: a wish containing "fail" fails as refused, "timeout" as timed out.
 * "Make a new page" also asks for words and scene prompts: they are canned, built from what you type
 * (a wish or change containing "refuse" is refused).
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

  // ---- fake "Make a moving photo" ----
  // Wan 3.0 at 480p: $0.05 per second (the spike's pick).
  const MAGIC_PRICES: Record<string, number> = Object.fromEntries([5, 6, 7, 8, 9, 10].map((s) => [String(s), s * 5]));
  const WORDS_CENTS = 1;
  const magic = { keys: true, capCents: 1500, spentCents: 0, offline: false };
  const magicPhotos = new Map<string, { bytes: Buffer; aspect: number }>();
  interface MagicJob {
    id: string;
    photoId: string;
    wish: string;
    seconds: number;
    templates: string[];
    status: 'making' | 'done' | 'failed';
    videoId?: string;
    errorCode?: string;
    costCents: number;
    createdAt: number;
  }
  const magicJobs: MagicJob[] = [];
  const magicBudget = () => ({
    available: magic.keys,
    month: new Date().toISOString().slice(0, 7),
    capCents: magic.capCents,
    spentCents: magic.spentCents,
    leftCents: Math.max(0, magic.capCents - magic.spentCents),
    prices: MAGIC_PRICES,
    wordsCents: WORDS_CENTS,
  });
  const CANNED_PAGE_IDEAS = [
    'Dad caught stealing cookies at Christmas',
    'The family dog takes over the kitchen',
    'Grandma wins the village baking contest again',
  ];
  const FILLER = ['EXCLUSIVE', 'SHOCK REVELATION', 'THE MINISTRY RESPONDS', 'WITNESSES ASTONISHED', 'MORE INSIDE', 'DEVELOPING STORY'];
  const clip = (text: string, max: number) => {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    return (cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/[,;:\s]+$/, '');
  };
  /** Canned stand-in for the writer (Claude via fal.ai): plausible, in each slot's style and length, built from the idea. */
  const fakeWords = (idea: string, slots: Array<{ id: string; label: string; maxLength: number; multiline: boolean; example: string }>) => {
    const out: Record<string, string> = {};
    let n = Math.floor(Math.random() * FILLER.length); // a rewrite should differ from the last go
    for (const slot of slots) {
      const caps = slot.example === slot.example.toUpperCase();
      const as = (t: string) => (caps ? t.toUpperCase() : t);
      let text: string;
      if (slot.multiline) {
        text = `${idea}. Neighbours describe the scene as "frankly magnificent".\nThe Ministry has declined to comment, citing an overwhelming surplus of cookies.\nMore on this story as it develops.`;
      } else if (/headline|title/i.test(slot.id + slot.label) && !/side|lower|feature|ad/i.test(slot.id)) {
        text = as(idea);
      } else if (slot.maxLength <= 18) {
        text = as(FILLER[n++ % FILLER.length]!);
      } else {
        text = as(`${FILLER[n++ % FILLER.length]}: ${idea}`);
      }
      out[slot.id] = clip(text, slot.maxLength);
    }
    return out;
  };
  const CANNED_IDEAS = [
    ['The owl ruffles its feathers and blinks slowly', 'Candle flames flicker and a little dust drifts by', 'Their hair stirs in a soft breeze, then settles'],
    ['She smiles and gives a tiny nod, then rests', 'Leaves sway gently in the background', 'A curl of steam rises from the cup and fades'],
    ['The cat stretches one ear and blinks', 'Snow drifts slowly past the window', 'The scarf ripples softly and settles again'],
  ];
  const failMagicJob = (job: MagicJob, code: string) => {
    job.status = 'failed';
    job.errorCode = code;
    // Like the tablet: a job that fails before fal charges is refunded.
    magic.spentCents = Math.max(0, magic.spentCents - job.costCents);
  };
  const body = (req: import('node:http').IncomingMessage) =>
    new Promise<Buffer>((done) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => done(Buffer.concat(chunks)));
    });

  return {
    name: 'dp-mock-api',
    configureServer(server) {
      server.middlewares.use('/api', (req, res, next) => {
        const url = req.url ?? '/';
        const json = (code: number, value: unknown) => {
          res.statusCode = code;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(value));
        };
        if (url.startsWith('/mock/magic')) {
          const q = new URL(url, 'http://x').searchParams;
          if (q.has('keys')) magic.keys = q.get('keys') !== '0';
          if (q.has('spent')) magic.spentCents = Number(q.get('spent')) || 0;
          if (q.has('cap')) magic.capCents = Number(q.get('cap')) || 0;
          if (q.has('offline')) magic.offline = q.get('offline') === '1';
          return json(200, { ...magicBudget(), offline: magic.offline });
        }
        if (url === '/magic/budget' && req.method === 'GET') return json(200, magicBudget());
        if (url.startsWith('/magic/') && !magic.keys) return json(403, { error: 'no-keys' });
        if (url === '/magic/photo' && req.method === 'POST') {
          void body(req).then((bytes) => {
            if (bytes.length < 100) return json(400, { error: 'bad-photo' });
            const photoId = `p-${Math.random().toString(16).slice(2, 12).padEnd(10, '0')}`;
            magicPhotos.set(photoId, { bytes, aspect: Number(req.headers['x-aspect']) || 1 });
            json(200, { photoId, url: `/api/magic/photos/${photoId}` });
          });
          return;
        }
        if (url.startsWith('/magic/photos/') && req.method === 'GET') {
          const p = magicPhotos.get(url.slice('/magic/photos/'.length));
          if (!p) return json(404, { error: 'failed' });
          res.setHeader('content-type', 'image/jpeg');
          res.end(p.bytes);
          return;
        }
        if (url === '/magic/ideas' && req.method === 'POST') {
          void body(req).then((raw) => {
            const { photoIds, kind } = JSON.parse(raw.toString() || '{}') as { photoIds?: string[]; kind?: string };
            if (!photoIds?.length || !photoIds.every((id) => magicPhotos.has(id))) return json(404, { error: 'bad-photo' });
            if (magic.offline) return json(503, { error: 'offline' });
            const photoId = photoIds[0]!;
            const pick =
              kind === 'page' ? CANNED_PAGE_IDEAS : CANNED_IDEAS[[...photoId].reduce((a, c) => a + c.charCodeAt(0), 0) % CANNED_IDEAS.length]!;
            setTimeout(() => json(200, { ideas: pick }), 1200); // the writer takes a moment to look
          });
          return;
        }
        if (url === '/magic/words' && req.method === 'POST') {
          void body(req).then((raw) => {
            let j: { idea?: string; change?: string; slots?: Array<{ id: string; label: string; maxLength: number; multiline: boolean; example: string }> };
            try {
              j = JSON.parse(raw.toString());
            } catch {
              return json(400, { error: 'failed' });
            }
            if (!j.idea?.trim() || !Array.isArray(j.slots) || j.slots.length === 0) return json(400, { error: 'failed' });
            if (magic.offline) return json(503, { error: 'offline' });
            if (`${j.idea} ${j.change ?? ''}`.toLowerCase().includes('refuse')) return json(422, { error: 'refused' });
            if (magic.spentCents + WORDS_CENTS > magic.capCents) return json(402, { error: 'over-budget' });
            magic.spentCents += WORDS_CENTS;
            const change = j.change?.trim();
            const text = fakeWords(change ? `${j.idea.trim().split('\n')[0]} (${change})` : j.idea.trim().split('\n')[0]!, j.slots);
            setTimeout(() => json(200, { text, budget: magicBudget() }), 1500); // the writer takes a moment to write
          });
          return;
        }
        if (url === '/magic/scene' && req.method === 'POST') {
          void body(req).then((raw) => {
            let j: { photoId?: string; wish?: string; frameLabel?: string; current?: string; change?: string };
            try {
              j = JSON.parse(raw.toString());
            } catch {
              return json(400, { error: 'failed' });
            }
            const wish = j.wish?.trim() ?? '';
            const change = j.change?.trim();
            if (!wish || wish.length > 300 || (change && !j.current?.trim())) return json(400, { error: 'failed' });
            if (!j.photoId || !magicPhotos.has(j.photoId)) return json(404, { error: 'bad-photo' });
            if (magic.offline) return json(503, { error: 'offline' });
            if (`${wish} ${change ?? ''}`.toLowerCase().includes('refuse')) return json(422, { error: 'refused' });
            if (magic.spentCents + WORDS_CENTS > magic.capCents) return json(402, { error: 'over-budget' });
            magic.spentCents += WORDS_CENTS;
            const prompt = change
              ? `${j.current!.trim()} Also: ${change.replace(/[.!]+$/, '')}, keeping the camera still and ending exactly as it began.`
              : `A still sepia photograph${j.frameLabel ? ` (${j.frameLabel.toLowerCase()})` : ''}; the camera never moves. ${wish.replace(/[.!]+$/, '')}, slowly and gently, then everything settles back exactly where it started.`;
            setTimeout(() => json(200, { prompt: prompt.slice(0, 900), budget: magicBudget() }), 1200);
          });
          return;
        }
        if (url === '/magic/videos' && req.method === 'POST') {
          void body(req).then((raw) => {
            let j: {
              wish?: string;
              seconds?: number;
              templates?: string[];
              clips?: Array<{ photoId?: string; seconds?: number; prompt?: string; wish?: string }>;
            };
            try {
              j = JSON.parse(raw.toString());
            } catch {
              return json(400, { error: 'failed' });
            }
            const clips = j.clips ?? [];
            const each = clips.map((c) => ({ seconds: c.seconds ?? j.seconds, wish: (c.wish ?? j.wish)?.trim(), prompt: c.prompt?.trim() }));
            const prices = each.map((c) => MAGIC_PRICES[String(c.seconds)]);
            const photos = clips.map((c) => (c.photoId ? magicPhotos.get(c.photoId) : undefined));
            if (clips.length === 0 || clips.length > 4 || photos.some((p) => !p) || prices.some((p) => !p) || each.some((c) => !c.wish)) {
              return json(400, { error: 'failed' });
            }
            if (magic.offline) return json(503, { error: 'offline' });
            // All or nothing: the whole page has to fit in what is left this month.
            const total = prices.reduce((a, b) => a! + b!, 0)!;
            if (magic.spentCents + total > magic.capCents) return json(402, { error: 'over-budget' });
            const templates = (j.templates ?? []).filter((t) => TEMPLATE_ID.test(t));
            const jobIds = clips.map((c, i) => {
              const price = prices[i]!;
              magic.spentCents += price;
              const photo = photos[i]!;
              const job: MagicJob = {
                id: `m-${Math.random().toString(16).slice(2, 10).padEnd(8, '0')}`,
                photoId: c.photoId!,
                wish: each[i]!.wish!.slice(0, 300),
                seconds: each[i]!.seconds!,
                templates,
                status: 'making',
                costCents: price,
                createdAt: Date.now(),
              };
              magicJobs.unshift(job);
              const said = `${job.wish} ${each[i]!.prompt ?? ''}`;
              setTimeout(() => {
                const wish = said.toLowerCase();
                if (wish.includes('fail')) return failMagicJob(job, 'refused');
                if (wish.includes('timeout')) return failMagicJob(job, 'timeout');
                // "Adopt" a sample clip into the library, as the tablet does with the finished loop.
                const sample = photo.aspect < 1 ? 'sample-portrait.mp4' : 'sample-landscape.mp4';
                const id = `u-${Math.random().toString(16).slice(2, 12).padEnd(10, '0')}`;
                const file = resolve(uploadDir, `${id}.mp4`);
                copyFileSync(resolve(mediaDir, sample), file);
                const up: Upload = { id, name: job.wish.slice(0, 40), status: 'processing', file, templates: job.templates };
                uploads.unshift(up);
                setTimeout(() => (up.status = 'ready'), 1500);
                job.videoId = id;
                job.status = 'done';
              }, 15000 + i * 4000);
              return job.id;
            });
            json(202, { jobIds, budget: magicBudget() });
          });
          return;
        }
        if (url === '/magic/jobs' && req.method === 'GET') {
          return json(200, magicJobs.map(({ templates: _t, costCents: _c, ...job }) => job));
        }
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
          const mj = magicJobs.findIndex((m) => `magic-${m.id}` === id && m.status !== 'making');
          if (mj >= 0) {
            magicJobs.splice(mj, 1);
            res.statusCode = 204;
            res.end();
            return;
          }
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
            // A loop still being made (or one that failed) shows as a placeholder, like an upload.
            ...magicJobs
              .filter((m) => m.status !== 'done')
              .map((m) => ({
                id: `magic-${m.id}`,
                name: m.wish.slice(0, 40),
                preset: false,
                status: m.status === 'making' ? 'processing' : 'failed',
                templates: m.templates,
                ...(m.status === 'failed' ? { error: 'The moving photo could not be made' } : {}),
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
