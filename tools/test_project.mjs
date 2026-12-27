// Test of src/project.js: write a project ZIP, read it back, and (if Python is there) check it with zipfile.
import { makeZip, readZip } from '../src/project.js';
import { writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
let bad = 0; const check = (name, ok, got) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${got === undefined ? '' : ': ' + JSON.stringify(got)}`); if (!ok) bad++; };
const rnd = n => { const a = new Uint8Array(n); let s = 7; for (let i = 0; i < n; i++) a[i] = (s = (s * 16807) % 2147483647) & 255; return a; };
const v1 = rnd(9_000_000), v2 = rnd(12345);
const json = JSON.stringify({ app: 'neosplat', videos: ['video 1.mp4', 'vidéo 2.webm'] });
const files = [{ name: 'project.json', blob: new Blob([json]) }, { name: 'video 1.mp4', blob: new Blob([v1]) }, { name: 'vidéo 2.webm', blob: new Blob([v2]) }];
let last = 0; const zip = await makeZip(files, (d, t) => { last = d / t; });
check('progress reaches 1', last === 1, last);
const back = await readZip(zip);
check('names', back.map(f => f.name).join('|') === files.map(f => f.name).join('|'), back.map(f => f.name));
const same = async (a, b) => Buffer.compare(Buffer.from(await a.arrayBuffer()), Buffer.from(await b.arrayBuffer())) === 0;
check('contents', (await same(back[0].blob, files[0].blob)) && (await same(back[1].blob, files[1].blob)) && (await same(back[2].blob, files[2].blob)));
let err = ''; try { await readZip(new Blob([rnd(1000)])); } catch (e) { err = e.message; }
check('not a ZIP file', /not a ZIP/.test(err), err);
const p = `${tmpdir()}/neosplat-test-project.zip`; writeFileSync(p, Buffer.from(await zip.arrayBuffer()));
try {
  const r = execFileSync('python3', ['-I', '-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip() is None, json.dumps(z.namelist(), ensure_ascii=False))', p]).toString().trim();
  check('Python zipfile reads it, CRC correct', r.startsWith('True') && r.includes('vidéo 2.webm'), r);
} catch (e) { console.log('skip  Python zipfile check: ' + e.message.split('\n')[0]); }
// a ZIP from another tool (Python, stored) must also read
try {
  const q = `${tmpdir()}/neosplat-test-py.zip`;
  execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("a/b.mp4", b"x"*1000); z.writestr("a/", b""); z.close()', q]);
  const r = await readZip(new Blob([readFileSync(q)]));
  check('ZIP from Python', r.length === 1 && r[0].name === 'a/b.mp4' && r[0].blob.size === 1000, r.map(f => [f.name, f.blob.size]));
} catch (e) { console.log('skip  ZIP from Python: ' + e.message.split('\n')[0]); }
if (bad) { console.log(`${bad} failed`); process.exit(1); } else console.log('all passed');
