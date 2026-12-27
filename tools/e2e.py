"""Runs the built index.html as a phone user. Usage: python3 tools/e2e.py bad | run [video ...]"""
import base64, sys, time
from lib import ROOT, OUT, GPU, browser
D = ROOT / 'test-data'; mode = sys.argv[1] if len(sys.argv) > 1 else 'run'
PHONE = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=1, permissions=['camera'], accept_downloads=True, has_touch=True, is_mobile=True)
# Headless Chromium cannot show a WebGPU canvas, so this renders to a texture and reads it back.
SNAP = """async()=>{const S=__ns.S,v=S.view,c=document.getElementById('view'),w=c.width,h=c.height,d=S.trainer.device,F=S.trainer.canvasFormat;const tx=d.createTexture({size:[w,h],format:F,usage:17});const old=v.ctx;v.ctx={getCurrentTexture:()=>tx};v.renderNow();v.ctx=old;const bpr=Math.ceil(w*4/256)*256,b=d.createBuffer({size:bpr*h,usage:9});const e=d.createCommandEncoder();e.copyTextureToBuffer({texture:tx},{buffer:b,bytesPerRow:bpr},[w,h]);d.queue.submit([e.finish()]);await b.mapAsync(1);const a=new Uint8Array(b.getMappedRange()),g=F.startsWith('bgra')?2:0;const k=document.createElement('canvas');k.width=w;k.height=h;const x=k.getContext('2d'),m=x.createImageData(w,h);let lit=0;for(let y=0;y<h;y++)for(let q=0;q<w;q++){const s=y*bpr+q*4,o=(y*w+q)*4;m.data[o]=a[s+g];m.data[o+1]=a[s+1];m.data[o+2]=a[s+2-g];m.data[o+3]=255;if(a[s]+a[s+1]+a[s+2]>30)lit++}x.putImageData(m,0,0);return [k.toDataURL(),lit/(w*h)]}"""
def go(pg, base, files, args, limit):
    pg.goto(f'{base}/index.html?log&q=fast&{args}'); pg.set_input_files('#file', [str(f) for f in files]); pg.wait_for_timeout(500); pg.tap('#go')
    t0 = time.time(); last = ''
    while time.time() - t0 < limit:
        if not pg.is_visible('#work'): return 'HOME ' + pg.inner_text('#err')
        a, b = pg.inner_text('#st'), pg.inner_text('#sub')
        if a != last: print(f'{time.time()-t0:5.0f} s  {a}  {b}', flush=True); last = a
        if a == 'Splat complete': return a + ' ' + b
        pg.wait_for_timeout(500)
    return 'TIMEOUT'
ok = True
def check(name, good, info=''):
    global ok; ok &= bool(good); print('PASS' if good else 'FAIL', name, info, flush=True)
with browser(**PHONE) as (pg, base, blocked):
    pg.on('dialog', lambda d: d.accept())
    if mode == 'bad':
        for files, want in (([D/'scene-1.webm', D/'bad-size.webm'], 'same size'), ([D/'bad-short.webm'], 'too short'), ([ROOT/'package.json'], 'cannot be read')):
            r = go(pg, base, files, 'steps=10&px=256', 90); check('bad input: ' + want, want in r, r)
        pg.goto(base + '/index.html'); pg.tap('#openCam'); pg.wait_for_timeout(1200); pg.tap('#rec'); pg.wait_for_timeout(2500); pg.tap('#rec'); pg.wait_for_selector('.vid'); check('camera recording', pg.locator('.vid').count() == 1)
    else:
        files = sys.argv[2:] or [D/'scene-1.webm', D/'scene-2.webm']
        r = go(pg, base, files, '' if GPU else 'steps=40&px=256&splats=12000&frames=48', 3600); check('splat made', r.startswith('Splat complete'), r)
        if r.startswith('Splat complete'):
            check('frames connected', 'Not connected' not in pg.inner_text('#info'), pg.inner_text('#info'))
            for i in range(2):
                if i: pg.mouse.move(150, 300); pg.mouse.down(); pg.mouse.move(230, 340, steps=4); pg.mouse.up()
                u, lit = pg.evaluate(SNAP); (OUT/f'view-{i}.png').write_bytes(base64.b64decode(u.split(',')[1])); check(f'view {i} has a picture', lit > .05, f'{lit:.0%} of pixels, out/view-{i}.png')
            with pg.expect_download() as d: pg.tap('#ply')
            d.value.save_as(OUT/'out.ply'); b = (OUT/'out.ply').read_bytes(); h = b.index(b'end_header') + 11; n = int(b.split(b'vertex ')[1].split()[0]); check('PLY file', len(b) - h == n * b[:h].count(b'property') * 4, f'{n} splats')
    check('no outside network calls', not blocked, str(blocked[:3]))
sys.exit(not ok)
