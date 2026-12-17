// node repro.mjs <typescript package name>
// Two fresh servers on the same generated project, the same edits; the API case asks the API for the current snapshot
// after each edit but the last, and disposes it at once. Nothing is asked through those snapshots.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer } from './lsp.mjs';

const pkg = process.argv[2] ?? 'typescript';
const root = path.resolve('project');
if (!existsSync(root)) execFileSync(process.execPath, ['generate.mjs'], { stdio: 'inherit' });
const file = path.join(root, 'src/main.ts');
const uri = pathToFileURL(file).href;
const EDITS = 4;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run(name, withApi) {
	const server = await startServer(pkg, root);
	let version = 1;
	server.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'typescript', version, text: 'export const main = 1;\n' } });
	await server.request('textDocument/diagnostic', { textDocument: { uri } });
	await sleep(3000);
	const api = withApi ? await server.api() : undefined;
	console.log(`\n${name} (${server.serverInfo?.name} ${server.serverInfo?.version}, ${pkg})`);
	let builds = 0, discarded = 0;
	for (let edit = 1; edit <= EDITS; edit++) {
		const from = server.log.length;
		const cpu = server.cpu();
		server.notify('textDocument/didChange', {
			textDocument: { uri, version: ++version },
			contentChanges: [{ text: `export const main = 1;\nvalue${'x'.repeat(edit)}\n` }],
		});
		await server.request('textDocument/diagnostic', { textDocument: { uri } });
		const snapshot = api && edit < EDITS;
		if (snapshot) await (await api.getCurrentLanguageServerSnapshot()).dispose();
		// wait until the server is quiet: no CPU used (where measured) and no new log line for 1.2 s
		if (Number.isNaN(server.cpu())) await sleep(2000);
		for (let last = '', quiet = 0; quiet < 3;) {
			await sleep(400);
			const now = `${server.cpu()}:${server.log.length}`;
			quiet = now === last ? quiet + 1 : 0;
			last = now;
		}
		const text = server.log.slice(from).join('\n');
		// "Built autoimport registry in <duration>": a build of the whole index takes about half a second here; the updates
		// that change nothing take well under a millisecond
		const ms = (n, unit) => (unit === 's' ? n * 1000 : unit === 'ms' ? n : 0);
		const b = [...text.matchAll(/Built autoimport registry in ([\d.]+)(\S*?s)\b/g)].filter(m => ms(Number(m[1]), m[2]) >= 50).length;
		const d = [...text.matchAll(/Discarded snapshot \d+ \(parent/g)].length;
		builds += b;
		discarded += d;
		console.log(
			`  edit ${edit} ${snapshot ? 'then API snapshot  ' : 'then only a pause'}: index builds ${b}, thrown away ${d}, TypeScript CPU ${Number.isNaN(cpu) ? 'n/a' : `${server.cpu() - cpu} ms`}`,
		);
	}
	server.close();
	return { name, builds, discarded };
}

const results = [await run('CONTROL: edits only', false), await run('API: edit, then getCurrentLanguageServerSnapshot()', true)];
console.log('');
let failed = false;
for (const { name, builds, discarded } of results) {
	const ok = builds === 1 && discarded === 0;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: index builds ${builds}, thrown away ${discarded} over ${EDITS} edits (PASS = one build, kept)`);
	if (!ok && name.startsWith('CONTROL')) failed = 'control';
}
if (failed) console.log('The control case must pass, otherwise this proves nothing.');
