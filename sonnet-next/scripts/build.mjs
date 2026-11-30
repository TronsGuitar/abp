// Bundle src/main.js (+ three.js) into one self-contained index.html: no network, no image files, no model files.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({
  entryPoints: [path.join(root, 'src/main.js')], bundle: true, format: 'iife', minify: true, write: false, target: 'es2022', legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
writeFileSync(path.join(root, 'index.html'), tpl.replace('/*APP*/', () => js));
console.log(`index.html written (${(js.length / 1024).toFixed(0)} KB of script)`);
