# `getCurrentLanguageServerSnapshot()` makes the language server discard the auto-import index it just built

After an edit, the TypeScript 7 language server (`tsc --lsp --stdio`) builds its auto-import index in the background and keeps
it for later edits. When a client of the API (`API.fromLSPConnection`) gets the current snapshot after an edit, the server
discards the index it built, although nothing changed in between, and builds it again after the next edit.

## Run

```sh
npm ci
npm run repro        # typescript 7.1.1-rc
npm run repro:next   # typescript 7.2.0-dev.20261216.1
```

`generate.mjs` writes `project/`: 400 modules and 150 declaration-only packages in `project/node_modules` (nothing is
downloaded), so that a build of the index takes about half a second. `repro.mjs` starts a fresh server on it twice and makes
the same 4 edits of `src/main.ts`, each followed by `textDocument/diagnostic` and a pause until the server is idle:

- CONTROL: only the edits.
- API: after each of the first three edits, `await (await api.getCurrentLanguageServerSnapshot()).dispose();` and nothing else.

After each edit it counts the builds of the whole index (`Built autoimport registry in ...`) and the discarded snapshots
(`Discarded snapshot ...`) in the server's log. The CPU time of the TypeScript process is shown on Linux only.

## Expected

The index is built once and kept in both cases: `PASS` twice.

## Actual

7.1.1-rc, Node 24.22.3, Linux x64:

```
CONTROL: edits only (typescript 7.1.1-rc, typescript)
  edit 1 then only a pause: index builds 1, thrown away 0, TypeScript CPU 520 ms
  edit 2 then only a pause: index builds 0, thrown away 0, TypeScript CPU 10 ms
  edit 3 then only a pause: index builds 0, thrown away 0, TypeScript CPU 0 ms
  edit 4 then only a pause: index builds 0, thrown away 0, TypeScript CPU 10 ms

API: edit, then getCurrentLanguageServerSnapshot() (typescript 7.1.1-rc, typescript)
  edit 1 then API snapshot  : index builds 1, thrown away 1, TypeScript CPU 570 ms
  edit 2 then API snapshot  : index builds 1, thrown away 1, TypeScript CPU 570 ms
  edit 3 then API snapshot  : index builds 1, thrown away 1, TypeScript CPU 460 ms
  edit 4 then only a pause: index builds 1, thrown away 0, TypeScript CPU 450 ms

PASS  CONTROL: edits only: index builds 1, thrown away 0 over 4 edits (PASS = one build, kept)
FAIL  API: edit, then getCurrentLanguageServerSnapshot(): index builds 4, thrown away 3 over 4 edits (PASS = one build, kept)
```

7.2.0-dev.20261216.1 gives the same counts.

The server's log after an edit of the API case:

```
Discarded snapshot 4 (parent 3); session has moved on to snapshot 5
--- Discarded snapshot 4 builder logs (NOT adopted) ---
		[01:52:58.614] Built autoimport registry in 654.907166ms
```
