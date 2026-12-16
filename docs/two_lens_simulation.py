"""Record only. This gave the decision to use one camera: two lenses at 1 m = one lens at 0.5 m."""
import numpy as np, sys
rng=np.random.default_rng(1)
def look(C,T=np.zeros(3)):
    z=T-C; z/=np.linalg.norm(z); x=np.cross(z,[0,0,1.]); x/=np.linalg.norm(x); return np.stack([x,np.cross(z,x),z])
NP=500
P=rng.normal(size=(NP,3)); n=P/np.linalg.norm(P,axis=1)[:,None]; P=n*.17*(1+.25*rng.random((NP,1)))   # object about 0.4 m wide
core=np.ones(NP,bool)
def orbit(M,rad,seed):
    r=np.random.default_rng(seed); o=[]
    for i in range(M):
        e=np.radians([10,35,60][i%3]); a=2*np.pi*i/M*3+r.normal()*.03; o.append(rad*(1+r.normal()*.05)*np.array([np.cos(e)*np.cos(a),np.cos(e)*np.sin(a),np.sin(e)])+0)
    return o
W=(1280.,960.,720.); T=(3840.,960.,720.)   # focal px, half sizes for 1920x1440
def sk(v): return np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]])
def run(name,wide,tele=None,rig='fixed',sig=.3,vis=.35,draws=30):
    # params: poses(6 each) | lens W (f,cx,cy,k1,k2) | lens T | rig 6 | tele free poses / shifts | points
    M=len(wide); b=np.array([.015,0,0]); rows=[];cols=[];vals=[];k=0
    nT=0 if tele is None else M
    oL=6*M; oR=oL+10; oX=oR+6; ex={'fixed':0,'shift':2,'free':6}[rig]*nT; oP=oX+ex; N=oP+3*NP
    r=np.random.default_rng(5); J=[];nw=nt=0
    for i,C in enumerate(wide):
        R=look(C); Xc=(P-C)@R.T; cosv=((C-P)*n).sum(1)/np.linalg.norm(C-P,axis=1); ok=cosv>.35
        for L,(f,hw,hh),on in((0,W,True),(1,T,tele is not None)):
            if not on: continue
            for j in np.nonzero(ok)[0]:
                if r.random()>vis: continue
                q=Xc[j]-(b if L else 0); x,y=q[0]/q[2],q[1]/q[2]
                if abs(f*x)>hw or abs(f*y)>hh: continue
                dp=f/q[2]*np.array([[1,0,-x],[0,1,-y]]); r2=x*x+y*y
                row=np.zeros((2,N)) if False else {}
                def put(o,A):
                    for a in range(2):
                        for c in range(A.shape[1]): J.append((k+a,o+c,A[a,c]))
                if L and rig=='free': put(oX+6*i,np.hstack([-dp@sk(q),dp]))
                else:
                    put(6*i,np.hstack([-dp@sk(Xc[j]),dp]))
                    if L: put(oR,np.hstack([-dp@sk(q),dp]))
                    if L and rig=='shift': put(oX+2*i,np.eye(2))
                put(oL+5*L,np.array([[f*x/1000,1,0,f*x*r2,f*x*r2*r2],[f*y/1000,0,1,f*y*r2,f*y*r2*r2]]))
                put(oP+3*j,dp@R); k+=2
                if L: nt+=1
                else: nw+=1
    import scipy.sparse as s
    J=np.array(J); pt=J[:,1]>=oP; rowpt=np.zeros(k,int); rowpt[J[pt,0].astype(int)]=((J[pt,1]-oP)//3).astype(int)
    cnt=np.bincount(rowpt,minlength=NP)/2; use=cnt>=4; J=J[use[rowpt[J[:,0].astype(int)]]]
    a=np.array(J); A=s.csr_matrix((a[:,2]/sig,(a[:,0].astype(int),a[:,1].astype(int))),(k,N))
    H=(A.T@A).toarray(); d=np.zeros(N)
    d[:]=1e-6; d[oL:oL+10]=np.tile([1/50**2*1e0,1/10**2,1/10**2,1/.2**2,1/.2**2],2)  # weak lens priors (f 5%, centre 10 px)
    metric = tele is not None and rig!='free'
    if tele is not None and rig!='free':
        d[oR+3]=1/.0002**2; d[oR+4]=d[oR+5]=1/.001**2     # calibrated lens distance: 0.2 mm
        d[oR:oR+3]+=1/.02**2
    if rig=='shift' and nT: d[oX:oX+2*nT]=1/10**2
    hd=H.diagonal()[oP:].copy(); d[d==1e-6]=0; H[np.diag_indices(N)]+=d
    z=np.nonzero(H.diagonal()==0)[0]; H[z,z]=1
    seen=use.copy(); bad=np.nonzero(~np.repeat(seen,3))[0]+oP; H[bad,:]=0;H[:,bad]=0;H[bad,bad]=1
    q0=P-P[seen].mean(0); G0=np.zeros((3*NP,6 if metric else 7)); G0[0::3,0]=G0[1::3,1]=G0[2::3,2]=1
    for jj in range(NP):
        G0[3*jj:3*jj+3,3:6]=-sk(q0[jj])
        if not metric: G0[3*jj:3*jj+3,6]=q0[jj]
    G0[~np.repeat(seen,3)]=0; G0/=np.linalg.norm(G0,axis=0); H[oP:,oP:]+=1e4*G0@G0.T
    C=np.linalg.inv(H)[oP:,oP:]
    sn=seen; q=P-P[sn].mean(0); I=np.repeat(sn,3); C=C[np.ix_(I,I)]; q=q[sn]; m=len(q)
    G=np.zeros((3*m,7)); G[0::3,0]=G[1::3,1]=G[2::3,2]=1
    for jj in range(m): G[3*jj:3*jj+3,3:6]=-sk(q[jj]); G[3*jj:3*jj+3,6]=q[jj]
    Gp=np.linalg.pinv(G); K=np.eye(3*m)-G@Gp; V=(K@C*K).sum(1).reshape(-1,3).sum(1); E=np.sqrt(V)*1000; sc=np.sqrt((Gp@C@Gp.T)[6,6])
    full=np.full(NP,np.nan); full[sn]=E; RES.append((name,full,sc if metric else None,M+nT,nw,nt)); 0 and print(f"{name:52s} images {M+nT:4d} obs {nw:6d}+{nt:6d} | pts {sn.sum()} median {np.median(E):.3f} p90 {np.quantile(E,.9):.3f} mm"+(f" | size err {100*sc:.2f}%" if metric else ''),flush=True)
RES=[]
w1=orbit(100,1.,1)
run('1 wide, 100 images, 1.0 m',w1)
run('1 wide, 200 images, 1.0 m',orbit(200,1.,2))
run('1 wide, 60 at 1.0 m + 40 at 0.5 m',orbit(60,1.,1)+orbit(40,.5,3))
run('1 wide, 100 at 0.5 m',orbit(100,.5,3))
run('2 lenses, perfect rig, 100 moments, 1.0 m',w1,1,'fixed')
run('2 lenses, stabilized lens shift, 100 moments',w1,1,'shift')
run('2 lenses, time offset not known (free poses)',w1,1,'free')

w5=orbit(100,.5,3)
run('1 wide, 200 at 0.5 m',orbit(200,.5,3))
run('1 wide, 50 at 1.0 m + 150 at 0.5 m',orbit(50,1.,1)+orbit(150,.5,3))
run('2 lenses, perfect rig, 50 moments, 1.0 m',orbit(50,1.,1),1,'fixed')

com=np.all([~np.isnan(r[1]) for r in RES],0); print('common points',com.sum())
for n_,e,sc,m,nw,nt in RES: print(f"{n_:50s} images {m:4d} obs {nw:5d}+{nt:5d} median {np.median(e[com]):.3f} p90 {np.quantile(e[com],.9):.3f} mm all-pts {np.isfinite(e).sum()}"+(f" | size err {100*sc:.2f}%" if sc else ''))
