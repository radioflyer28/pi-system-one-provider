import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'pi-system-one-package-'));
try {
  assert.ok(process.env.npm_execpath, 'Run through npm run verify:package');
  const packed = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts', '--offline', '--pack-destination', temp], { cwd: root, encoding: 'utf8' }))[0];
  const paths = packed.files.map(f => f.path).sort();
  assert.deepEqual(paths, ['README.md', 'docs/verification.md', 'examples/arc.json', 'examples/local.json', 'package.json', 'src/config.ts', 'src/extension.ts']);
  execFileSync('tar', ['-xf', join(temp, packed.filename), '-C', temp]);
  const installed = join(temp, 'package');
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json')));
  assert.equal(manifest.dependencies, undefined);
  assert.deepEqual(manifest.peerDependencies, { '@earendil-works/pi-ai': '*', '@earendil-works/pi-coding-agent': '*' });
  execFileSync(process.execPath, ['--import', pathToFileURL(join(root, 'test/offline.mjs')).href, join(root, 'scripts/check-installed.mjs'), installed], { cwd: root, stdio: 'inherit' });
  console.log(`Package verified: ${packed.files.length} allowlisted files; ${packed.integrity}`);
} finally { rmSync(temp, { recursive: true, force: true }); }
