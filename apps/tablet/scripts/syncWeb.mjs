// Builds apps/web and copies it into the kiosk-server module's Android assets, where the
// tablet's HTTP server serves it from. Run before every Android build (`pnpm build:android`).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const dist = resolve(repo, 'apps/web/dist');
const target = resolve(here, '../modules/kiosk-server/android/src/main/assets/web');

execFileSync('pnpm', ['--filter', '@dp/web', 'build'], { cwd: repo, stdio: 'inherit' });
if (!existsSync(resolve(dist, 'index.html')) || !existsSync(resolve(dist, 'display.html'))) {
  throw new Error('apps/web build is missing index.html or display.html');
}
rmSync(target, { recursive: true, force: true });
cpSync(dist, target, { recursive: true });
console.log(`Synced web build -> ${target}`);

// Keys for the "moving photo" feature come from the repo's git-ignored `.env` and ride along in the
// app as an asset, which the tablet puts into its encrypted store on first launch (see MagicSettings.applySeed).
const seedFile = resolve(here, '../modules/kiosk-server/android/src/main/assets/magic-seed.json');
const envFile = resolve(repo, '.env');
rmSync(seedFile, { force: true });
if (existsSync(envFile)) {
  const env = {};
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  const seed = {};
  if (env.FAL_KEY) seed.fal = env.FAL_KEY;
  if (env.ANTHROPIC_API_KEY) console.log('ANTHROPIC_API_KEY in .env is no longer used (the fal.ai key does it all); you can delete that line.');
  if (env.MONTHLY_CAP_DOLLARS) seed.capCents = Math.round(Number(env.MONTHLY_CAP_DOLLARS) * 100);
  if (Object.keys(seed).length > 0) {
    writeFileSync(seedFile, JSON.stringify(seed));
    console.log(`Keys from .env will be loaded on the tablet: ${Object.keys(seed).join(', ')}`);
  }
}
