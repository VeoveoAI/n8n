// napi-gnu.mjs <rootDir>: build-n8n.mjs adds the musl bindings of @napi-rs/canvas and @napi-rs/image, which
// upstream's Alpine image loads. This Debian (glibc) image loads the linux-x64-gnu bindings, so add those the same
// way: the version the wrapper pins, the tarball checked against the integrity pnpm-lock.yaml records, unpacked
// into the top-level node_modules of the compiled closure. Run in the build environment after build-n8n.mjs.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = process.argv[2];
const compiled = path.join(root, 'compiled');
const lock = fs.readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8');
const store = path.join(compiled, 'node_modules/.pnpm');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'napi-gnu-'));
for (const name of ['canvas', 'image']) {
	const entries = fs.readdirSync(store).filter((e) => e.startsWith(`@napi-rs+${name}@`));
	if (entries.length !== 1) throw new Error(`expected one @napi-rs/${name}, found ${entries.length}`);
	const pkg = JSON.parse(fs.readFileSync(path.join(store, entries[0], 'node_modules/@napi-rs', name, 'package.json'), 'utf8'));
	const binding = `@napi-rs/${name}-linux-x64-gnu`;
	const version = pkg.optionalDependencies?.[binding];
	if (!version) throw new Error(`@napi-rs/${name} does not list ${binding}`);
	const m = lock.match(new RegExp(`\\n  '${binding.replace('/', '\\/')}@${version.replace(/\./g, '\\.')}':\\n    resolution: \\{integrity: ([^,}]+)`));
	if (!m) throw new Error(`pnpm-lock.yaml has no integrity for ${binding}@${version}`);
	const [{ filename, integrity }] = JSON.parse(execFileSync('npm', ['pack', `${binding}@${version}`, '--pack-destination', tmp, '--json'], { encoding: 'utf8' }));
	if (integrity !== m[1]) throw new Error(`${binding}@${version}: integrity ${integrity} != lock ${m[1]}`);
	const dir = path.join(compiled, 'node_modules/@napi-rs', `${name}-linux-x64-gnu`);
	fs.mkdirSync(dir, { recursive: true });
	execFileSync('tar', ['-xzf', path.join(tmp, filename), '-C', dir, '--strip-components=1']);
	const nodeFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.node'));
	if (nodeFiles.length === 0) throw new Error(`${binding} has no .node file`);
	console.log(`${binding}@${version} ${integrity} ${nodeFiles.join(',')}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
