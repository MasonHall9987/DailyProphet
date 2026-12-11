/**
 * Spike: which fal.ai start+end-frame video endpoint makes the best seamless loop?
 *
 * Passes the SAME picture as start frame and end frame, so a clip that obeys both ends on exactly
 * where it began. For every (picture x endpoint x length) it records time, estimated cost and
 * measures from the finished mp4:
 *   - seam:   how big the jump is from the last frame back to the first, vs. a normal frame step
 *             (ratio ~1 = invisible, >>1 = a visible pop)
 *   - colour: drift in average colour between the first and last 0.3 s, and the worst drift mid-clip
 *   - motion: how far frames wander from frame 0 (near 0 = a frozen photo, no motion at all)
 * and, with --fixseam, also builds a crossfaded version of each clip to show whether a transcode-time
 * seam fix would rescue a drifting endpoint.
 * It writes the clips plus a report.html (every clip on loop, side by side) to scripts/spike-out/.
 *
 * Run it (Node 22; TypeScript is stripped natively, nothing to install; needs ffmpeg on PATH):
 *
 *   # 1. dry run: prints exactly what would be sent and the estimated cost; spends nothing
 *   node --experimental-strip-types scripts/loop-spike.ts pic1.jpg pic2.jpg
 *
 *   # 2. for real: export the key yourself in your own terminal first (it is read from the environment
 *   #    only, never printed, never written anywhere)
 *   export FAL_KEY=...            # a fal.ai API key
 *   node --experimental-strip-types scripts/loop-spike.ts --yes pic1.jpg pic2.jpg
 *
 * Options:
 *   --yes                  actually submit (otherwise dry run)
 *   --seconds 5,10         clip lengths to try (default 5,10)
 *   --endpoints a,b,c      subset of: wan22, wan27, wan3, veo31 (default wan22,wan27,wan3; veo31 is
 *                          a yardstick: it only does 4/6/8 s, so 5 -> 6 s and 10 -> 8 s)
 *   --resolution 720p      default 720p
 *   --prompt "..."         use one motion prompt for every picture (default: two built-in ones, alternating)
 *   --expand               let the endpoint rewrite the prompt itself (default off: we write loop-safe prompts)
 *   --fixseam              also produce and measure a crossfaded version of each clip
 *   --max-spend 8          refuse to run if the estimate is above this many dollars (default 8)
 *   --out DIR              output folder (default scripts/spike-out/<timestamp>)
 *   --analyze a.mp4 b.mp4  spend nothing: just measure existing clips (seam / colour / motion)
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- endpoints (checked against fal's OpenAPI schemas)

interface Endpoint {
  key: string;
  id: string;
  label: string;
  /** Fallback $ per second of output video if the live pricing API can't be read. */
  rate: number;
  /** Seconds this endpoint can actually do for a requested length. */
  seconds(requested: number): number;
  input(o: { image: string; prompt: string; negative: string; seconds: number; resolution: string; expand: boolean }): Record<string, unknown>;
}

const NEGATIVE =
  'camera movement, zoom, pan, cut, scene change, text, subtitles, watermark, new objects appearing, people entering the frame, morphing, flicker';

const ENDPOINTS: Endpoint[] = [
  {
    key: 'wan22',
    id: 'fal-ai/wan/v2.2-a14b/image-to-video', // image_url + end_image_url; priced per video second at 16 fps
    label: 'Wan 2.2 A14B',
    rate: 0.08,
    seconds: (s) => s,
    input: (o) => ({
      image_url: o.image,
      end_image_url: o.image,
      prompt: o.prompt,
      negative_prompt: o.negative,
      resolution: o.resolution === '1080p' ? '720p' : o.resolution, // 480p | 580p | 720p only
      aspect_ratio: 'auto',
      num_frames: Math.min(161, o.seconds * 16 + 1),
      frames_per_second: 16,
      interpolator_model: 'film', // 16 fps -> 32 fps
      num_interpolated_frames: 1,
      enable_prompt_expansion: o.expand,
      enable_safety_checker: true,
    }),
  },
  {
    key: 'wan27',
    id: 'fal-ai/wan/v2.7/image-to-video', // image_url (first frame) + end_image_url
    label: 'Wan 2.7',
    rate: 0.1,
    seconds: (s) => s,
    input: (o) => ({
      image_url: o.image,
      end_image_url: o.image,
      prompt: o.prompt,
      negative_prompt: o.negative,
      resolution: o.resolution,
      duration: o.seconds,
      enable_prompt_expansion: o.expand,
      enable_safety_checker: true,
    }),
  },
  {
    key: 'wan3',
    id: 'alibaba/wan-3.0/image-to-video', // start_image_url + end_image_url
    label: 'Wan 3.0',
    rate: 0.1, // $0.05 / 0.10 / 0.20 per second at 480 / 720 / 1080p
    seconds: (s) => s,
    input: (o) => ({
      start_image_url: o.image,
      end_image_url: o.image,
      prompt: o.prompt,
      resolution: o.resolution,
      aspect_ratio: 'adaptive',
      duration: o.seconds,
      audio: false,
      enable_prompt_expansion: o.expand,
      enable_safety_checker: true,
    }),
  },
  {
    key: 'veo31',
    id: 'fal-ai/veo3.1/first-last-frame-to-video', // first_frame_url + last_frame_url; 4s/6s/8s; 16:9 or 9:16 only
    label: 'Veo 3.1 (yardstick)',
    rate: 0.2, // audio off
    seconds: (s) => (s <= 4 ? 4 : s <= 6 ? 6 : 8),
    input: (o) => ({
      first_frame_url: o.image,
      last_frame_url: o.image,
      prompt: o.prompt,
      negative_prompt: o.negative,
      resolution: o.resolution,
      duration: `${o.seconds <= 4 ? 4 : o.seconds <= 6 ? 6 : 8}s`,
      aspect_ratio: 'auto',
      generate_audio: false,
      auto_fix: false,
    }),
  },
];

const PROMPTS = [
  'Still camera, no zoom, no pan. The subject makes a small, gentle movement: slow breathing, a soft blink, hair or fabric stirring slightly. Everything ends exactly where it started. Nothing enters or leaves the frame. No cuts, no text. Like a moving photograph in a wizarding newspaper.',
  'Still camera, locked off. Candlelight flickers softly and dust motes drift slowly through the light; the scene settles back to exactly how it began. No new objects, nobody enters or leaves. No cuts, no text. The feel of a magical moving photograph.',
];

// ---------------------------------------------------------------- cli

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const valueFlags = new Set(['seconds', 'endpoints', 'resolution', 'prompt', 'max-spend', 'out']);
const images: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!;
  if (a.startsWith('--')) {
    if (valueFlags.has(a.slice(2))) i++;
    continue;
  }
  images.push(a);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = resolve(opt('out') ?? join(root, 'scripts', 'spike-out', stamp));
const seconds = (opt('seconds') ?? '5,10').split(',').map(Number).filter((n) => n > 0);
const resolution = opt('resolution') ?? '720p';
const wanted = (opt('endpoints') ?? 'wan22,wan27,wan3').split(',');
const endpoints = wanted.map((k) => {
  const e = ENDPOINTS.find((x) => x.key === k);
  if (!e) die(`Unknown endpoint "${k}". Choose from: ${ENDPOINTS.map((x) => x.key).join(', ')}`);
  return e;
});
const maxSpend = Number(opt('max-spend') ?? '8');
const expand = flag('expand');
const go = flag('yes');
const FAL_KEY = process.env.FAL_KEY ?? '';

function die(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (images.length === 0 && !flag('analyze')) die('Give at least one picture (JPEG or PNG), e.g.\n  node --experimental-strip-types scripts/loop-spike.ts pic1.jpg pic2.jpg');
if (spawnSync('ffmpeg', ['-version']).status !== 0) die('ffmpeg is needed on PATH to measure the clips (brew install ffmpeg).');

// ---------------------------------------------------------------- jobs + estimate

interface Job {
  n: number;
  image: string;
  imageName: string;
  prompt: string;
  ep: Endpoint;
  requested: number;
  billedSeconds: number;
  rate: number;
  estimate: number;
  name: string;
}

let rates: Record<string, number> = {};

async function fetchLiveRates(): Promise<void> {
  if (!FAL_KEY) return;
  try {
    const qs = endpoints.map((e) => `endpoint_id=${encodeURIComponent(e.id)}`).join('&');
    const res = await fetch(`https://api.fal.ai/v1/models/pricing?${qs}`, { headers: { Authorization: `Key ${FAL_KEY}` } });
    if (!res.ok) return;
    const j = (await res.json()) as { prices?: Array<{ endpoint_id: string; unit_price: number; unit: string }> };
    for (const p of j.prices ?? []) if (p.unit?.includes('second')) rates[p.endpoint_id] = p.unit_price;
  } catch {
    /* fall back to the built-in table */
  }
}

function buildJobs(): Job[] {
  const jobs: Job[] = [];
  const oneBuiltIn = opt('prompt');
  images.forEach((image, i) => {
    const prompt = oneBuiltIn ?? PROMPTS[i % PROMPTS.length]!;
    for (const ep of endpoints) {
      for (const requested of seconds) {
        const billedSeconds = ep.seconds(requested);
        const rate = rates[ep.id] ?? ep.rate;
        const n = jobs.length + 1;
        jobs.push({
          n,
          image,
          imageName: basename(image, extname(image)),
          prompt,
          ep,
          requested,
          billedSeconds,
          rate,
          estimate: rate * billedSeconds,
          name: `${String(n).padStart(2, '0')}-${basename(image, extname(image))}-${ep.key}-${billedSeconds}s`,
        });
      }
    }
  });
  return jobs;
}

// ---------------------------------------------------------------- fal queue api

function dataUri(path: string): string {
  const ext = extname(path).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : null;
  if (!mime) die(`${path}: use a JPEG, PNG or WebP picture.`);
  const bytes = readFileSync(path);
  if (bytes.length > 8 * 1024 * 1024) die(`${path} is over 8 MB; downscale it first (fal's limits are 8-20 MB per image).`);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

const auth = () => ({ Authorization: `Key ${FAL_KEY}`, 'Content-Type': 'application/json' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Never include request headers (the key) in an error. */
async function falFetch(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, { ...init, headers: { ...auth(), ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`fal ${res.status}: ${(await res.text()).slice(0, 400)}`);
  return res;
}

interface Outcome {
  job: Job;
  ok: boolean;
  error?: string;
  file?: string;
  queuedSeconds?: number;
  totalSeconds?: number;
  videoSeconds?: number;
  cost?: number;
  fixedFile?: string;
  metrics?: Metrics;
  fixedMetrics?: Metrics;
}

async function runJob(job: Job, dir: string): Promise<Outcome> {
  const t0 = Date.now();
  try {
    const input = job.ep.input({
      image: dataUri(job.image),
      prompt: job.prompt,
      negative: NEGATIVE,
      seconds: job.billedSeconds,
      resolution,
      expand,
    });
    const sub = (await (await falFetch(`https://queue.fal.run/${job.ep.id}`, { method: 'POST', body: JSON.stringify(input) })).json()) as {
      request_id: string;
      status_url: string;
      response_url: string;
    };
    let startedAt: number | null = null;
    for (;;) {
      await sleep(4000);
      const st = (await (await falFetch(sub.status_url)).json()) as { status: string };
      if (st.status === 'IN_PROGRESS' && startedAt === null) startedAt = Date.now();
      if (st.status === 'COMPLETED') break;
      if (Date.now() - t0 > 25 * 60_000) throw new Error('timed out after 25 minutes');
    }
    const result = (await (await falFetch(sub.response_url)).json()) as { video?: { url: string; duration?: number } };
    if (!result.video?.url) throw new Error(`no video in result: ${JSON.stringify(result).slice(0, 300)}`);
    const bytes = Buffer.from(await (await fetch(result.video.url)).arrayBuffer());
    const file = join(dir, `${job.name}.mp4`);
    writeFileSync(file, bytes);
    const videoSeconds = result.video.duration ?? job.billedSeconds;
    return {
      job,
      ok: true,
      file,
      queuedSeconds: ((startedAt ?? t0) - t0) / 1000,
      totalSeconds: (Date.now() - t0) / 1000,
      videoSeconds,
      cost: job.rate * videoSeconds,
    };
  } catch (e) {
    return { job, ok: false, error: e instanceof Error ? e.message : String(e), totalSeconds: (Date.now() - t0) / 1000 };
  }
}

// ---------------------------------------------------------------- measuring a clip with ffmpeg

interface Metrics {
  width: number;
  height: number;
  fps: number;
  frames: number;
  duration: number;
  /** Mean abs difference (0-255) between consecutive frames: how much moves per frame, typically. */
  medianStep: number;
  /** Same measure from the last frame back to the first: what the viewer sees when it loops. */
  seamStep: number;
  /** seamStep / medianStep. ~1 invisible, 2-3 noticeable, more is a pop. */
  seamRatio: number;
  /** Colour distance (RGB, 0-441) between the average of the first and last 0.3 s. */
  endColourDrift: number;
  /** Largest colour distance of any frame's average from frame 0's. */
  maxColourDrift: number;
  /** Average difference of each frame from frame 0: how far things wander (0 = frozen photo). */
  motion: number;
}

const SIDE = 64;

function probe(file: string): { width: number; height: number; fps: number; duration: number } {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout) as { streams: Array<{ width: number; height: number; r_frame_rate: string }>; format: { duration: string } };
  const [a, b] = j.streams[0]!.r_frame_rate.split('/').map(Number) as [number, number];
  return { width: j.streams[0]!.width, height: j.streams[0]!.height, fps: a / (b || 1), duration: Number(j.format.duration) };
}

function measure(file: string): Metrics {
  const info = probe(file);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${SIDE}:${SIDE}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30 });
  const buf = r.stdout;
  const size = SIDE * SIDE * 3;
  const n = Math.floor(buf.length / size);
  if (n < 3) throw new Error('could not decode frames');
  const frame = (i: number) => buf.subarray(i * size, (i + 1) * size);
  const diff = (a: Buffer, b: Buffer) => {
    let s = 0;
    for (let i = 0; i < size; i++) s += Math.abs(a[i]! - b[i]!);
    return s / size;
  };
  const mean = (f: Buffer): [number, number, number] => {
    let r0 = 0, g = 0, b = 0;
    for (let i = 0; i < size; i += 3) {
      r0 += f[i]!;
      g += f[i + 1]!;
      b += f[i + 2]!;
    }
    const px = size / 3;
    return [r0 / px, g / px, b / px];
  };
  const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
  const steps: number[] = [];
  for (let i = 1; i < n; i++) steps.push(diff(frame(i - 1), frame(i)));
  const sorted = [...steps].sort((x, y) => x - y);
  const medianStep = Math.max(sorted[Math.floor(sorted.length / 2)]!, 0.05);
  const seamStep = diff(frame(n - 1), frame(0));
  const means = Array.from({ length: n }, (_, i) => mean(frame(i)));
  const k = Math.max(1, Math.round(info.fps * 0.3));
  const avg = (from: number, to: number): [number, number, number] => {
    const acc: [number, number, number] = [0, 0, 0];
    for (let i = from; i < to; i++) for (let c = 0; c < 3; c++) acc[c] += means[i]![c]!;
    return [acc[0] / (to - from), acc[1] / (to - from), acc[2] / (to - from)];
  };
  const endColourDrift = dist(avg(0, k), avg(n - k, n));
  const maxColourDrift = Math.max(...means.map((m) => dist(m, means[0]!)));
  let motion = 0;
  for (let i = 0; i < n; i++) motion += diff(frame(i), frame(0));
  motion /= n;
  return { width: info.width, height: info.height, fps: info.fps, frames: n, duration: info.duration, medianStep, seamStep, seamRatio: seamStep / medianStep, endColourDrift, maxColourDrift, motion };
}

/** A loop with its seam crossfaded: the last 0.3 s melts into the first 0.3 s, and the clip starts at 0.3 s. */
function crossfade(file: string, out: string): boolean {
  const { duration: d, fps } = probe(file);
  const x = 0.3;
  if (d < 2) return false;
  const filter = [
    `[0:v]fps=${Math.round(fps)},split=3[a][b][c]`,
    `[a]trim=${x}:${d - x},setpts=PTS-STARTPTS[mid]`,
    `[b]trim=${d - x}:${d},setpts=PTS-STARTPTS,fps=${Math.round(fps)}[tail]`,
    `[c]trim=0:${x},setpts=PTS-STARTPTS,fps=${Math.round(fps)}[head]`,
    `[tail][head]xfade=transition=fade:duration=${x - 0.04}:offset=0[fade]`,
    `[mid][fade]concat=n=2:v=1:a=0[v]`,
  ].join(';');
  return spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-filter_complex', filter, '-map', '[v]', '-an', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', out]).status === 0;
}

// ---------------------------------------------------------------- reporting

const f1 = (n: number | undefined) => (n === undefined ? '-' : n.toFixed(1));
const money = (n: number) => `$${n.toFixed(2)}`;

function verdict(m: Metrics): string {
  const bad: string[] = [];
  if (m.motion < 1.5) bad.push('barely moves');
  if (m.seamRatio > 3) bad.push('visible pop at the loop point');
  else if (m.seamRatio > 1.8) bad.push('slight seam');
  if (m.endColourDrift > 6) bad.push('colour drifts by the end');
  return bad.length === 0 ? 'clean' : bad.join(', ');
}

function table(outcomes: Outcome[]): string {
  const rows = [['#', 'endpoint', 'picture', 'sec', 'wait s', 'est $', 'seam x', 'colour', 'motion', 'verdict']];
  for (const o of outcomes) {
    const j = o.job;
    if (!o.ok || !o.metrics) {
      rows.push([String(j.n), j.ep.label, j.imageName, String(j.billedSeconds), f1(o.totalSeconds), '-', '-', '-', '-', `FAILED: ${(o.error ?? '').slice(0, 70)}`]);
      continue;
    }
    const m = o.metrics;
    rows.push([String(j.n), j.ep.label, j.imageName, String(j.billedSeconds), f1(o.totalSeconds), money(o.cost ?? 0), f1(m.seamRatio), f1(m.endColourDrift), f1(m.motion), verdict(m)]);
    if (o.fixedMetrics) {
      const fm = o.fixedMetrics;
      rows.push(['', '  + crossfade', '', '', '', '', f1(fm.seamRatio), f1(fm.endColourDrift), f1(fm.motion), verdict(fm)]);
    }
  }
  const w = rows[0]!.map((_, c) => Math.max(...rows.map((r) => (r[c] ?? '').length)));
  return rows.map((r) => r.map((cell, c) => cell.padEnd(w[c]!)).join('  ')).join('\n');
}

function summary(outcomes: Outcome[]): string {
  const lines: string[] = [];
  for (const ep of endpoints) {
    const mine = outcomes.filter((o) => o.job.ep === ep && o.ok && o.metrics);
    if (mine.length === 0) {
      lines.push(`${ep.label}: no successful clips`);
      continue;
    }
    const avg = (f: (o: Outcome) => number) => mine.reduce((s, o) => s + f(o), 0) / mine.length;
    lines.push(
      `${ep.label.padEnd(22)} seam x${f1(avg((o) => o.metrics!.seamRatio))}  colour ${f1(avg((o) => o.metrics!.endColourDrift))}  motion ${f1(avg((o) => o.metrics!.motion))}  wait ${f1(avg((o) => o.totalSeconds ?? 0))}s  avg ${money(avg((o) => o.cost ?? 0))}/clip  (${mine.length} clips)`,
    );
  }
  return lines.join('\n');
}

function html(outcomes: Outcome[]): string {
  const cell = (o: Outcome) => {
    const j = o.job;
    if (!o.ok || !o.file) return `<div class="c bad"><b>${j.ep.label} ${j.billedSeconds}s</b><br>FAILED: ${(o.error ?? '').replace(/</g, '&lt;')}</div>`;
    const m = o.metrics!;
    const vid = (f: string, tag: string) =>
      `<figure><video src="${basename(f)}" loop muted autoplay playsinline></video><figcaption>${tag}</figcaption></figure>`;
    return `<div class="c"><b>${j.ep.label} · ${j.imageName} · ${j.billedSeconds}s</b>
      <div class="pair">${vid(o.file, 'as generated')}${o.fixedFile ? vid(o.fixedFile, 'crossfaded') : ''}</div>
      <small>seam x${f1(m.seamRatio)} · colour ${f1(m.endColourDrift)} · motion ${f1(m.motion)} · ${f1(o.totalSeconds)}s wait · ${money(o.cost ?? 0)}<br>${verdict(m)}<br><i>${j.prompt.slice(0, 90)}…</i></small></div>`;
  };
  return `<!doctype html><meta charset="utf-8"><title>Loop spike</title>
<style>body{font:14px system-ui;margin:16px;background:#1b1712;color:#eee}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px}
.c{background:#2a241c;padding:10px;border-radius:8px}.c.bad{color:#f99}.pair{display:flex;gap:6px;margin:6px 0}figure{margin:0;flex:1}video{width:100%;display:block;background:#000}
figcaption{font-size:11px;opacity:.7}small{opacity:.85}</style>
<h1>Loop spike</h1><p>Watch each clip repeat: is there a pop, a flash or a colour shift where it restarts?</p>
<div class="g">${outcomes.map(cell).join('')}</div>`;
}

// ---------------------------------------------------------------- main

if (flag('analyze')) {
  for (const f of images) {
    const m = measure(f);
    console.log(`${basename(f)}: ${m.width}x${m.height} ${f1(m.fps)}fps ${f1(m.duration)}s  seam x${f1(m.seamRatio)}  colour ${f1(m.endColourDrift)} (max ${f1(m.maxColourDrift)})  motion ${f1(m.motion)}  => ${verdict(m)}`);
    if (flag('fixseam')) {
      const out = join(outDir, `${basename(f, '.mp4')}.fixed.mp4`);
      mkdirSync(outDir, { recursive: true });
      if (crossfade(f, out)) {
        const fm = measure(out);
        console.log(`   crossfaded: seam x${f1(fm.seamRatio)}  colour ${f1(fm.endColourDrift)}  motion ${f1(fm.motion)}  => ${verdict(fm)}  (${out})`);
      }
    }
  }
  process.exit(0);
}

await fetchLiveRates();
const jobs = buildJobs();
const estimate = jobs.reduce((s, j) => s + j.estimate, 0);

console.log(`\nPlan: ${jobs.length} clips from ${images.length} picture(s) at ${resolution}\n`);
for (const j of jobs) console.log(`  ${String(j.n).padStart(2)}  ${j.ep.label.padEnd(20)} ${j.imageName.padEnd(18)} ${String(j.billedSeconds).padStart(2)}s   ~${money(j.estimate)}  (${money(j.rate)}/s${rates[j.ep.id] ? ', live price' : ', built-in price'})`);
console.log(`\nEstimated spend: ${money(estimate)} (cap ${money(maxSpend)})`);
console.log(`Prompts: ${opt('prompt') ? 'yours' : 'built-in loop-safe prompts'}; start frame = end frame = the picture; prompt expansion ${expand ? 'on' : 'off'}.`);

if (!go) {
  console.log('\nDry run: nothing was sent. Add --yes (with FAL_KEY exported) to spend this.');
  process.exit(0);
}
if (!FAL_KEY) die('\nFAL_KEY is not set. Export it in this terminal first:  export FAL_KEY=...   (do not paste it anywhere else)');
if (estimate > maxSpend) die(`\nEstimate ${money(estimate)} is over --max-spend ${money(maxSpend)}. Trim --seconds / --endpoints / pictures, or raise --max-spend.`);

mkdirSync(outDir, { recursive: true });
console.log(`\nSubmitting ${jobs.length} jobs in parallel; each takes roughly 1-6 minutes. Output: ${outDir}\n`);

const outcomes = await Promise.all(
  jobs.map(async (job) => {
    const o = await runJob(job, outDir);
    console.log(`  #${job.n} ${job.ep.label} ${job.imageName} ${job.billedSeconds}s: ${o.ok ? `done in ${f1(o.totalSeconds)}s` : `FAILED ${o.error?.slice(0, 120)}`}`);
    return o;
  }),
);

for (const o of outcomes) {
  if (!o.ok || !o.file) continue;
  try {
    o.metrics = measure(o.file);
    if (flag('fixseam')) {
      const fixed = o.file.replace(/\.mp4$/, '.fixed.mp4');
      if (crossfade(o.file, fixed)) {
        o.fixedFile = fixed;
        o.fixedMetrics = measure(fixed);
      }
    }
  } catch (e) {
    o.error = `measure failed: ${e instanceof Error ? e.message : e}`;
  }
}

const actual = outcomes.reduce((s, o) => s + (o.cost ?? 0), 0);
console.log(`\n${table(outcomes)}\n\nPer endpoint (averages):\n${summary(outcomes)}\n`);
console.log(`Estimated spend for finished clips: ${money(actual)} (video seconds x fal's per-second price).`);
console.log('Check fal.ai/dashboard/usage for the true charge before and after; that is the number to trust.');

writeFileSync(join(outDir, 'results.json'), JSON.stringify(outcomes.map((o) => ({ ...o, job: { ...o.job, ep: o.job.ep.id, image: o.job.imageName } })), null, 2));
writeFileSync(join(outDir, 'report.html'), html(outcomes));
console.log(`\nOpen ${join(outDir, 'report.html')} to watch every clip loop.`);
