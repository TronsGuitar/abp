// Downloads real reference photos of trains in golden-hour countryside into refs/, with attribution + licence,
// using the Wikimedia Commons search API (no hard-coded file names to go stale).   node scripts/fetch-refs.mjs [count]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './lib.mjs';

const COUNT = +(process.argv[2] ?? 8), dir = path.join(root, 'refs'); mkdirSync(dir, { recursive: true });
const QUERIES = ['steam train sunset countryside', 'steam locomotive golden hour fields', 'passenger train sunset viaduct', 'railway viaduct evening light', 'steam train smoke low sun', 'train leaving tunnel sunlight', 'steam train dusk lights', 'heritage railway sunset'];
const UA = { 'User-Agent': 'golden-line-reference-fetch/1.0 (open-source demo)' };
const strip = (h = '') => h.replace(/<[^>]+>/g, '').trim();

const found = new Map();
for (const q of QUERIES) {
  const url = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: q + ' filetype:bitmap', gsrnamespace: '6', gsrlimit: '12', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1600' });
  const j = await (await fetch(url, { headers: UA })).json();
  for (const p of Object.values(j.query?.pages ?? {})) {
    const ii = p.imageinfo?.[0]; if (!ii || ii.mime !== 'image/jpeg' || ii.width < 1600 || ii.width < ii.height) continue;
    if (!found.has(p.title)) found.set(p.title, { title: p.title, src: ii.thumburl || ii.url, page: ii.descriptionurl, author: strip(ii.extmetadata?.Artist?.value), license: strip(ii.extmetadata?.LicenseShortName?.value), q });
  }
  if (found.size >= COUNT * 2) break;
}
const picks = [...found.values()].filter((p) => /^(CC|Public|PD)/i.test(p.license)).slice(0, COUNT);
let credits = '# Reference photo credits\n\nFetched from Wikimedia Commons by `scripts/fetch-refs.mjs`. Used only for visual comparison during development.\n\n';
let n = 0;
for (const p of picks) {
  const file = `ref-${String(++n).padStart(2, '0')}.jpg`, buf = Buffer.from(await (await fetch(p.src, { headers: UA })).arrayBuffer());
  writeFileSync(path.join(dir, file), buf);
  credits += `- **${file}** — ${p.title.replace('File:', '')} — ${p.author || 'unknown author'} — ${p.license} — ${p.page}\n`; console.log('saved', file, p.title);
}
writeFileSync(path.join(dir, 'CREDITS.md'), credits);
console.log(n ? `${n} references saved to refs/` : 'No suitable images found (check network access to commons.wikimedia.org).');
