// AWS Terrain Tiles (terrarium) indirir: node fetch-dem.mjs
import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'cache','dem'); fs.mkdirSync(dir,{recursive:true});
const Z=11,[W,S,E,N]=[26.1,37.75,28.6,39.45];
const tx=l=>Math.floor((l+180)/360*2**Z), ty=l=>{const r=l*Math.PI/180;return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*2**Z)};
const jobs=[];for(let x=tx(W);x<=tx(E);x++)for(let y=ty(N);y<=ty(S);y++)jobs.push([x,y]);
let i=0,ok=0;await Promise.all(Array.from({length:16},async()=>{while(i<jobs.length){const[x,y]=jobs[i++];const f=path.join(dir,`${Z}_${x}_${y}.png`);if(fs.existsSync(f)){ok++;continue}
for(let t=0;t<4;t++){try{const r=await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`);if(!r.ok)throw r.status;fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()));ok++;break}catch(e){if(t==3)console.log('fail',x,y,e)}}}}));
console.log('tiles',ok,'/',jobs.length);
