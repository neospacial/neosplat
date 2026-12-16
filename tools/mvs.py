"""Prototype of dense depth (plane sweep). Phase v0.3 must do this in WebGPU. train_compare.py calls it."""
import json,numpy as np,cv2,sys
from lib import ROOT,OUT
r=json.load(open(OUT/'solve_quick.json')); cams={c['i']:c for c in r['cams']}
hold=set(json.load(open(OUT/'split.json'))); ids=[i for i in sorted(cams) if i not in hold]; print('train',ids,'test',sorted(hold))
D=str(ROOT/'vendor/splatjs/data/synthetic/synthetic_%02d.png'); im={i:cv2.imread(D%i) for i in ids}; g={i:cv2.cvtColor(im[i],6).astype(np.float32) for i in ids}
f=cams[0]['f']; K=np.array([[f,0,320],[0,f,240],[0,0,1]]); Ki=np.linalg.inv(K)
R={i:np.array(cams[i]['R']).reshape(3,3) for i in ids}; t={i:np.array(cams[i]['t']) for i in ids}; Cc={i:-R[i].T@t[i] for i in ids}
pts=np.array(json.load(open(OUT/'sparse.json')))[:, :3]
box=lambda a:cv2.blur(a,(9,9)); yy,xx=np.mgrid[0:480,0:640].astype(np.float32)
dep={};sc={}
for i in ids:
    z=(pts@R[i].T+t[i])[:,2]; z=z[z>0]; lo,hi=np.quantile(z,.02)*.8,np.quantile(z,.98)*1.25
    src=sorted((j for j in ids if j!=i),key=lambda j:np.linalg.norm(Cc[j]-Cc[i]))[:4]; inv=np.linspace(1/hi,1/lo,160)
    a=g[i]; ma=box(a); va=box(a*a)-ma*ma; vol=[]
    for w in inv:
        S=[]
        for j in src:
            Rr=R[j]@R[i].T; tr=t[j]-Rr@t[i]; H=K@(Rr+np.outer(tr,[0,0,w]))@Ki
            b=cv2.warpPerspective(g[j],H,(640,480),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP,borderValue=-1000)
            ok=b>=0; b=np.maximum(b,0); mb=box(b); vb=box(b*b)-mb*mb; n=(box(a*b)-ma*mb)/np.sqrt(np.maximum(va*vb,4)); n[~ok]=-1; S.append(n)
        S=np.sort(np.stack(S),0); vol.append(S[-2:].mean(0))     # best two sources: handles occlusion
    V=np.stack(vol); k=V.argmax(0); kk=np.clip(k,1,158); p=np.take_along_axis
    c0,c1,c2=(p(V,(kk+o)[None],0)[0] for o in(-1,0,1)); den=c0-2*c1+c2; off=np.where(abs(den)>1e-6,.5*(c0-c2)/den,0).clip(-.5,.5)
    iv=inv[0]+(kk+off)*(inv[1]-inv[0]); dep[i]=(1/iv).astype(np.float32); sc[i]=V.max(0)
out=[]
for i in ids:
    X=np.stack([(xx-320)/f,(yy-240)/f,np.ones_like(xx)],-1)*dep[i][...,None]; Xw=(X-t[i])@R[i]; n=np.zeros((480,640))
    for j in ids:
        if j==i: continue
        q=Xw@R[j].T+t[j]; u=(f*q[...,0]/q[...,2]+320).astype(np.float32); v=(f*q[...,1]/q[...,2]+240).astype(np.float32)
        d=cv2.remap(dep[j],u,v,cv2.INTER_NEAREST,borderValue=0); n+=(abs(d-q[...,2])<.01*q[...,2])
    m=(n>=2)&(sc[i]>.6); print(i,'kept %.0f%%'%(100*m.mean())); out.append(np.hstack([Xw[m],im[i][m][:,::-1]/255.]))
A=np.vstack(out); ext=np.quantile(A[:,:3],.95,0)-np.quantile(A[:,:3],.05,0); s=ext.max()/35
while 1:
    _,ix=np.unique(np.floor(A[:,:3]/s).astype(int),axis=0,return_index=True)
    if len(ix)<=4080: break
    s*=1.05
B=A[ix]; print('dense',len(A),'->',len(B)); json.dump(np.round(B,5).tolist(),open(OUT/'dense.json','w'))
