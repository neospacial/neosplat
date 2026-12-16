// Shows how much a wrong lens center and a rolling shutter damage the solver result (phase v0.2).
// Values on 2026-12-15: ideal 0.131 mm, lens center 0.209 mm, rolling shutter 0.192 mm.
import {bundleAdjust} from '../vendor/splatjs/src/sfm/ba.js';
let z=7;const rnd=()=>(z=(z*16807)%2147483647)/2147483647,ga=()=>Math.sqrt(-2*Math.log(rnd()))*Math.cos(2*Math.PI*rnd());
const nrm=v=>{const n=Math.hypot(...v);return v.map(x=>x/n)},cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function run(M,NP,off,rs){z=7;const cams=[],pts=[],obs=[];
 for(let i=0;i<M;i++){const e=[10,35,60][i%3]*Math.PI/180,a=i/M*6*Math.PI,C=[Math.cos(e)*Math.cos(a),Math.cos(e)*Math.sin(a),Math.sin(e)].map(v=>v*.6),f=nrm(C.map(v=>-v)),x=nrm(cr(f,[0,0,1])),y=cr(f,x),R=[...x,...y,...f];cams.push({R,t:[0,1,2].map(k=>-(R[k*3]*C[0]+R[k*3+1]*C[1]+R[k*3+2]*C[2]))})}
 for(let j=0;j<NP;j++){const d=nrm([ga(),ga(),ga()]),s=.12+.1*rnd();pts.push(d.map(v=>v*s))}
 for(let j=0;j<NP;j++)for(let i=0;i<M;i++){if(rnd()>.08)continue;const c=cams[i],p=pts[j],q=[0,1,2].map(k=>c.R[k*3]*p[0]+c.R[k*3+1]*p[1]+c.R[k*3+2]*p[2]+c.t[k]);let u=1280*q[0]/q[2]+960+off[0]+ga()*.3,v=1280*q[1]/q[2]+720+off[1]+ga()*.3;
   if(rs){const w=(v/1440-.5)*rs;u+=w*Math.sin(i*2.4)*1;v+=w*Math.cos(i*2.4)}obs.push({ci:i,pi:j,u,v})}
 const C=cams.map((c,i)=>({R:[...c.R],t:c.t.map(v=>v+(i?ga()*.003:0))})),P=pts.map(p=>p.map(v=>v+ga()*.003));
 return{C,P,pts,obs}}
async function go(name,M,NP,off,rs){const q=run(M,NP,off,rs);const t=performance.now();const r=await bundleAdjust({cams:q.C,points:q.P,obs:q.obs,f:1290,cx:960,cy:720},{maxIters:25});const s=(performance.now()-t)/1000;
 // similarity align via small-angle LSQ iterations
 let P=q.P.map(p=>[...p]);const G=q.pts;for(let it=0;it<6;it++){const n=P.length,m=k=>P.reduce((a,p)=>a+p[k],0)/n,mg=k=>G.reduce((a,p)=>a+p[k],0)/n,a=[0,1,2].map(m),b=[0,1,2].map(mg);let num=0,den=0,w=[0,0,0],I=0;P.forEach((p,i)=>{const x=p.map((v,k)=>v-a[k]),y=G[i].map((v,k)=>v-b[k]);num+=x[0]*y[0]+x[1]*y[1]+x[2]*y[2];den+=x[0]**2+x[1]**2+x[2]**2;const c=cr(x,y);w=w.map((v,k)=>v+c[k])});const sc=num/den;w=w.map(v=>v/(den*2/3));P=P.map(p=>{const x=p.map((v,k)=>v-a[k]),c=cr(w,x);return x.map((v,k)=>sc*(v+c[k])+b[k])})}
 const e=P.map((p,i)=>Math.hypot(...p.map((v,k)=>v-G[i][k]))*1000).sort((a,b)=>a-b);console.log(name.padEnd(46),`cams ${M} pts ${NP} obs ${q.obs.length} | ${s.toFixed(1)} s, iters ${r.iters} rms ${r.rmsAfter.toFixed(3)} px, point err median ${e[e.length>>1].toFixed(3)} p90 ${e[Math.floor(e.length*.9)].toFixed(3)} mm`)}
await go('ideal',60,3000,[0,0],0);await go('lens centre 10 px off',60,3000,[8,-6],0);await go('rolling shutter 4 px, random direction',60,3000,[0,0],4);await go('ideal, large',150,10000,[0,0],0);
