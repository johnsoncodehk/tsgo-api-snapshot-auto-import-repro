// A minimal LSP client for `tsc --lsp --stdio`, and what is needed to watch it.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function startServer(pkg, root) {
	const require = createRequire(import.meta.url);
	const tsc = path.join(path.dirname(require.resolve(`${pkg}/package.json`)), 'bin/tsc');
	const child = spawn(process.execPath, [tsc, '--lsp', '--stdio'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'] });
	const log = [];
	const pending = new Map();
	let nextId = 0;
	let input = Buffer.alloc(0);
	const send = message => {
		const body = JSON.stringify({ jsonrpc: '2.0', ...message });
		child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
	};
	child.stdout.on('data', chunk => {
		input = Buffer.concat([input, chunk]);
		for (;;) {
			const header = input.indexOf('\r\n\r\n');
			if (header < 0) return;
			const end = header + 4 + Number(/Content-Length: (\d+)/i.exec(input.subarray(0, header))[1]);
			if (input.length < end) return;
			const message = JSON.parse(input.subarray(header + 4, end));
			input = input.subarray(end);
			if (message.method === undefined) {
				pending.get(message.id)?.(message);
				pending.delete(message.id);
			}
			else if (message.id !== undefined) {
				send({ id: message.id, result: message.method === 'workspace/configuration' ? message.params.items.map(() => ({})) : null });
			}
			else if (message.method === 'window/logMessage') {
				log.push(message.params.message);
			}
		}
	});
	const request = (method, params) =>
		new Promise((resolve, reject) => {
			const id = ++nextId;
			pending.set(id, m => m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result));
			send({ id, method, params });
		});
	const notify = (method, params) => send({ method, params });
	const init = await request('initialize', {
		processId: process.pid,
		rootUri: pathToFileURL(root).href,
		capabilities: {},
	});
	notify('initialized', {});

	// CPU time comes from /proc (Linux); elsewhere it is not measured. The native process is a child of the node launcher.
	const hasProc = existsSync('/proc/self/stat');
	const children = !hasProc ? [] : readdirSync('/proc').filter(p => /^\d+$/.test(p)).filter(p => {
		try {
			return readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' ')[1] === String(child.pid);
		}
		catch {
			return false;
		}
	});
	const pid = children[0] ?? child.pid;
	return {
		serverInfo: init.serverInfo,
		log,
		request,
		notify,
		/** CPU time (user + system, ms) of the TypeScript process so far; NaN without /proc. */
		cpu() {
			if (!hasProc) return NaN;
			const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
			return (Number(f[11]) + Number(f[12])) * 10;
		},
		async api() {
			const { pipe } = await request('custom/initializeAPISession', {});
			const { API } = await import(pathToFileURL(require.resolve(`${pkg}/async`)).href);
			return API.fromLSPConnection({ pipe });
		},
		close: () => child.kill(),
	};
}
