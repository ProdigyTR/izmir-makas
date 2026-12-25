// OSM bina ayak izlerini ızgara halinde indirir, yönlü dikdörtgene indirger -> cache/bld/*.json
import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'cache','bld25'); fs.mkdirSync(dir,{recursive:true});
const roads=JSON.parse(fs.readFileSync(path.join(dir,'..','roads.json')));
const D=0.025, cells=new Set();
const [shard=0,shards=1,url='https://overpass-api.de/api/interpreter',budget=55]=process.argv.slice(2);
const keep=new Set();for(const e of roads.elements)if(e.type==='way'&&/^(motorway|trunk|primary)/.test(e.tags.highway))for(const n of e.nodes)keep.add(n);
for(const e of roads.elements)if(e.type==='node'&&keep.has(e.id)){for(const dx of[-.006,.006])for(const dy of[-.005,.005])cells.add(Math.floor((e.lat+dy)/D)+'_'+Math.floor((e.lon+dx)/D))}
const jobs=[...cells].sort((a,b)=>{const f=c=>{const[q,w]=c.split('_').map(Number);return Math.hypot((q+.5)*D-38.43,((w+.5)*D-27.14)*.78)};return f(a)-f(b)}).filter((c,k)=>k%shards==shard&&!fs.existsSync(path.join(dir,c+'.json')));console.log('cells',cells.size,'todo',jobs.length);
let i=0,tot=0;const t0=Date.now();
await Promise.all(Array.from({length:2},async()=>{while(i<jobs.length&&Date.now()-t0<budget*1000){const c=jobs[i++];const[a,b]=c.split('_').map(Number);
const bb=[(a*D).toFixed(4),(b*D).toFixed(4),((a+1)*D).toFixed(4),((b+1)*D).toFixed(4)].join(',');
for(let t=0;t<3;t++){try{const r=await fetch(url,{signal:AbortSignal.timeout(45000),method:'POST',headers:{'User-Agent':'osm-road-extract/1.0','Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(`[out:json][timeout:90];way[building](${bb});out geom qt;`)});
if(!r.ok)throw r.status;const j=await r.json();const out=[];
for(const w of j.elements){const g=w.geometry;if(!g||g.length<4)continue;const la0=g[0].lat,lo0=g[0].lon,kx=111320*Math.cos(la0*Math.PI/180),ky=110950;const p=g.map(q=>[(q.lon-lo0)*kx,(q.lat-la0)*ky]);
let best=null;for(let k=1;k<p.length;k++){const dx=p[k][0]-p[k-1][0],dy=p[k][1]-p[k-1][1],l=Math.hypot(dx,dy);if(l<1)continue;const ux=dx/l,uy=dy/l;let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;for(const q of p){const u=q[0]*ux+q[1]*uy,v=-q[0]*uy+q[1]*ux;a0=Math.min(a0,u);a1=Math.max(a1,u);b0=Math.min(b0,v);b1=Math.max(b1,v)}const A=(a1-a0)*(b1-b0);if(!best||A<best.A)best={A,ux,uy,a0,a1,b0,b1}}
if(!best||best.A<25)continue;const cu=(best.a0+best.a1)/2,cv=(best.b0+best.b1)/2;const cx=cu*best.ux-cv*best.uy,cy=cu*best.uy+cv*best.ux;
out.push([+(la0+cy/ky).toFixed(6),+(lo0+cx/kx).toFixed(6),+(best.a1-best.a0).toFixed(1),+(best.b1-best.b0).toFixed(1),+Math.atan2(best.uy,best.ux).toFixed(3),+(w.tags['building:levels']||0)||0,+(parseFloat(w.tags.height)||0),w.tags.building==='yes'?0:w.tags.building])}
fs.writeFileSync(path.join(dir,c+'.json'),JSON.stringify(out));tot+=out.length;if(i%20==0)console.log(i,tot);break}catch(e){if(t==2)console.log('fail',c,String(e.cause?.code||e));await new Promise(r=>setTimeout(r,2000*(t+1)))}}}}));
console.log('done',i,'/',jobs.length,'buildings',tot,((Date.now()-t0)/1000)|0,'s');
