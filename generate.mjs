// Writes ./project: MODULES modules of EXPORTS exports each, and one file (src/main.ts) to be edited.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
const MODULES = 400, EXPORTS = 40, PACKAGES = 150;
rmSync('project', { recursive: true, force: true });
mkdirSync('project/src', { recursive: true });
writeFileSync('project/tsconfig.json', JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', target: 'esnext', strict: true, noEmit: true }, include: ['src'] }, null, '\t'));
for (let m = 0; m < MODULES; m++) {
	let text = '';
	for (let e = 0; e < EXPORTS; e++) text += `export const value${m}x${e} = ${e};\nexport interface Shape${m}x${e} { a${e}: number }\n`;
	writeFileSync(`project/src/mod${m}.ts`, text);
}
writeFileSync('project/src/main.ts', 'export const main = 1;\n');
// local stand-ins for dependencies: declaration-only packages under project/node_modules
const dependencies = {};
for (let p = 0; p < PACKAGES; p++) {
	const dir = `project/node_modules/pkg${p}`;
	mkdirSync(dir, { recursive: true });
	dependencies[`pkg${p}`] = '1.0.0';
	writeFileSync(`${dir}/package.json`, JSON.stringify({ name: `pkg${p}`, version: '1.0.0', types: 'index.d.ts' }));
	let text = '';
	for (let e = 0; e < 150; e++) text += `export declare function fn${p}x${e}(a: number): string;\nexport interface Opt${p}x${e} { b${e}: string }\n`;
	writeFileSync(`${dir}/index.d.ts`, text);
}
writeFileSync('project/package.json', JSON.stringify({ name: 'project', private: true, dependencies }, null, '\t'));
