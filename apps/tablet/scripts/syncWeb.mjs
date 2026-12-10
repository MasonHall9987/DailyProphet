// Builds apps/web and copies it into the kiosk-server module's Android assets, where the
// tablet's HTTP server serves it from. Run before every Android build (`pnpm build:android`).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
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
