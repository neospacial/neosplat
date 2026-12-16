"""Makes test-data/scene-1.webm and scene-2.webm again from the synthetic scene. Needs ffmpeg with VP9."""
import base64, subprocess
from lib import ROOT, OUT, browser
d = OUT/'frames'; d.mkdir(exist_ok=True)
with browser() as (pg, base, _):
    pg.goto(base+'/tools/harness.html')
    n = pg.evaluate("async()=>{const g=await import('/vendor/splatjs/src/synthetic.js');window.R=g.generateSyntheticRaw(90);return R.length}")
    for i in range(n):
        u = pg.evaluate("async i=>{const c=R[i].canvas,b=c.convertToBlob?await c.convertToBlob():await new Promise(r=>c.toBlob(r));return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)})}", i)
        (d/f'{i:03d}.png').write_bytes(base64.b64decode(u.split(',')[1]))
for name, start, count, vf in (('scene-1', 0, 55, 'null'), ('scene-2', 38, 52, 'reverse')):
    subprocess.run(['ffmpeg','-y','-loglevel','error','-framerate','10','-start_number',str(start),'-i',str(d/'%03d.png'),'-frames:v',str(count),'-vf',vf,'-c:v','libvpx-vp9','-b:v','6M',str(ROOT/'test-data'/f'{name}.webm')], check=True)
