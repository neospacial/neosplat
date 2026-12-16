"""Sparse start against dense start, with an equal number of splats. Score on 3 unseen images (dB, larger is better).
Values on 2026-12-15: sparse 21.6 at 350 steps and 22.7 at 500. Dense 23.4 at 350 and 24.3 at 500.
About 20 minutes on the software GPU. Give a smaller last step for a fast check: python3 tools/train_compare.py 20"""
import json,subprocess,sys
from lib import ROOT,OUT,browser
LAST=int(sys.argv[1]) if len(sys.argv)>1 else 500
STOPS=[x for x in (0,50,100,200,350,500) if x<LAST]+[LAST]
with browser() as (pg,base,_):
    pg.goto(base+'/tools/harness.html'); pg.wait_for_function('window.ready')
    MK="""async(o)=>{const {solveTierOpts}=await import('/vendor/splatjs/src/index.js');const s=window.S=await load({maxIters:500,evalSplit:4,holdout:-1,initTarget:12000,frames:{trainMaxDim:256},trainer:{shDeg:0},sfm:solveTierOpts('quick')});const r=await s.solve();return {rms:r.rmsBA,fw:640,w:640,tier:'quick',sec:0,npts:r.points.length,cams:r.cams.map(c=>({i:c.imgIdx,R:[...c.R],t:[...c.t],f:c.f})),P:r.points.map(p=>[...p.X,...p.rgb])}}"""
    r=pg.evaluate(MK,{}); json.dump(r,open(OUT/'solve_quick.json','w')); json.dump(r['P'],open(OUT/'sparse.json','w'))
    json.dump([0,4,8],open(OUT/'split.json','w'))
    for seed in ('sparse','dense'):
        if seed=='dense': print(subprocess.run([sys.executable,str(ROOT/'tools/mvs.py')],capture_output=True,text=True).stdout,flush=True)
        n=pg.evaluate("""async(seed)=>{const s=S;if(seed=='dense'){const d=await(await fetch('/out/dense.json')).json();s.recon.points=d.map(q=>({X:q.slice(0,3),rgb:q.slice(3)}))}
          await s.seed();return [s.model.n,s.testCams.map(c=>s.trainer.camMeta[c].imgIdx)]}""",seed); print(seed,'splats,test images',n,flush=True)
        for stop in STOPS:
            q=pg.evaluate("""async(stop)=>{const s=S;const t=performance.now();const T=s.trainer;while(T.iter<stop){for(let k=0;k<5&&T.iter<stop;k++)T.stepOnce();await T.device.queue.onSubmittedWorkDone()}const e=await s.evalTestPsnr();return [s.trainer.iter,+e.psnr.toFixed(2),e.frames.map(f=>+f.psnr.toFixed(2)),s.trainer.n,+((performance.now()-t)/1000).toFixed(0)]}""",stop); print(seed,q,flush=True)
