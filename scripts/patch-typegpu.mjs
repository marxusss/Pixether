import { readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const patch = resolve('patches/unplugin-typegpu.patch');
function find(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isFile() && entry.name === 'common-BCs4Tyq-.cjs') return path;
    if (entry.isDirectory()) {
      const match = find(path);
      if (match) return match;
    }
  }
}
const root = resolve('node_modules/unplugin-typegpu');
if (!existsSync(root)) throw new Error('Pinned TypeGPU plugin is missing');
const target = find(root);
if (!target) throw new Error('Pinned TypeGPU plugin patch target is missing');
const git = (...args) =>
  spawnSync('git', ['apply', '--unsafe-paths', ...args, patch], {
    cwd: dirname(target),
    encoding: 'utf8',
  });
if (git('--reverse', '--check').status !== 0) {
  const result = git();
  if (result.status !== 0)
    throw new Error(result.stderr || result.error?.message || 'TypeGPU patch failed');
}
