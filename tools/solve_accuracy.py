"""Camera solver against 12 exact known cameras, then the trainer gradient check.
Values on 2026-12-15 (commit a84620c): standard = 0.044 % position, 0.022 deg, 0.12 % focal. quick = 0.072 %, 0.051 deg, 0.27 %."""
import json, sys, numpy as np
from lib import ROOT, OUT, browser
gt = json.load(open(ROOT/'vendor/splatjs/data/synthetic/cameras.json'))['cameras']
def score(r):
    I = [c['i'] for c in r['cams']]; A = np.array([c['R'] for c in r['cams']]).reshape(-1,3,3); t = np.array([c['t'] for c in r['cams']])
    B = np.array([gt[i]['R_w2c_rowmajor'] for i in I]).reshape(-1,3,3); G = np.array([gt[i]['camera_center_world'] for i in I])
    C = -np.einsum('nji,nj->ni', A, t); a = C-C.mean(0); b = G-G.mean(0)
    U,D,V = np.linalg.svd(b.T@a/len(a)); S = np.diag([1,1,np.sign(np.linalg.det(U@V))]); Q = U@S@V; s = np.trace(np.diag(D)@S)/(a**2).sum(1).mean()
    pos = 100*np.sqrt(((b-s*a@Q.T)**2).sum(1).mean())/np.linalg.norm(G,axis=1).mean()
    U,_,V = np.linalg.svd(sum(x.T@y for x,y in zip(A,B))); Q = U@np.diag([1,1,np.linalg.det(U@V)])@V
    rot = np.mean([np.degrees(np.arccos(min(1,(np.trace((x@Q).T@y)-1)/2))) for x,y in zip(A,B)])
    f = 100*abs(r['cams'][0]['f']*r['w']/r['fw']/620-1)
    return len(I), pos, rot, f
LIM = dict(quick=(.12,.09,.6), standard=(.08,.05,.35)); bad = 0
with browser() as (pg, base, _):
    pg.goto(base+'/tools/harness.html'); pg.wait_for_function('window.ready')
    for tier in ('quick','standard'):
        r = pg.evaluate('t=>solve(t)', tier); (OUT/f'solve_{tier}.json').write_text(json.dumps(r)); n,p,a,f = score(r); ok = n==12 and all(x<=y for x,y in zip((p,a,f),LIM[tier])); bad |= not ok
        print('PASS' if ok else 'FAIL', f'{tier:9s} cameras {n}/12, position {p:.3f} %, angle {a:.3f} deg, focal {f:.2f} %, error {r["rms"]:.3f} px, {r["sec"]:.0f} s', flush=True)
    for k,v in pg.evaluate('grad()').items(): ok = isinstance(v,dict) and v.get('ok'); bad |= not ok; print('PASS' if ok else 'FAIL','gradient',k)
sys.exit(bad)
