import esbuild from 'esbuild'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url';
// Usage: npm run build. The version comes from package.json.
// Output: index.html (GitHub Pages) and dist/neosplat-v<version>.html (the same file, for delivery).
const here = path.dirname(fileURLToPath(import.meta.url)); process.chdir(here);
const V = JSON.parse(fs.readFileSync('package.json', 'utf8')).version, root = path.resolve('vendor/splatjs');
const lic = `Contains code from Splat.js (https://github.com/arrival-space/splat.js, commit a84620c), with this license:\n\n${fs.readFileSync(root + '/LICENSE', 'utf8').trim()}\n\nContains Mediabunny (https://github.com/Vanilagy/mediabunny), not changed, license MPL 2.0: https://mozilla.org/MPL/2.0/`;
const plug = { name: 'workers', setup(b) {
  b.onLoad({ filter: /sfm[\\/]sfm\.js$/ }, async a => {
    let s = fs.readFileSync(a.path, 'utf8'), n = 0;
    s = s.replace(/new Worker\(new URL\('\.\/(\w+)\.js', import\.meta\.url\), \{ type: 'module' \}\)/g, (_, w) => { n++; return `new Worker(__url_${w}())`; });
    if (n !== 3) throw new Error('worker count ' + n);
    for (const w of ['featworker', 'pairworker']) s += `\nimport __src_${w} from 'worker:${w}';\nlet __u_${w};function __url_${w}(){return __u_${w}||(__u_${w}=URL.createObjectURL(new Blob([__src_${w}],{type:'text/javascript'})));}`;
    return { contents: s, loader: 'js', resolveDir: path.dirname(a.path) };
  });
  b.onResolve({ filter: /^worker:/ }, a => ({ path: a.path.slice(7), namespace: 'wk' }));
  b.onLoad({ filter: /.*/, namespace: 'wk' }, async a => { const r = await esbuild.build({ entryPoints: [`${root}/src/sfm/${a.path}.js`], bundle: true, write: false, format: 'iife', minify: true, target: 'chrome120' }); return { contents: r.outputFiles[0].text, loader: 'text' }; });
} };
const r = await esbuild.build({ entryPoints: ['src/main.js'], bundle: true, write: false, format: 'iife', minify: true, legalComments: 'none', target: 'chrome120', plugins: [plug], define: { __VERSION__: JSON.stringify(V) }, logLevel: 'warning' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
let h = fs.readFileSync('src/index.html', 'utf8').replaceAll('__V__', V).replace('__LIC__', () => lic.replace(/--/g, '- -')).replace('__JS__', () => js);
fs.mkdirSync('dist', { recursive: true });
for (const f of ['index.html', `dist/neosplat-v${V}.html`]) { fs.writeFileSync(f, h); console.log(f, (h.length / 1e6).toFixed(2) + ' MB'); }
