#!/bin/bash
# Serbest kamera: tools/look.sh cikti.png saat X Y Z hedefX hedefY hedefZ [oyuncuX oyuncuZ] [hava]
cd "$(dirname "$0")/.."; PX=${9:-$3}; PZ=${10:-$5}
W0=600 TMO=${TMO:-60} MAX=${MAX:-62000} bash tools/play.sh a --eval="(()=>{S.tod='$2';S.wx='${11:-acik}';G.todA=null;const n=G.rn,c=n.nearest($PX,$PZ,3000),o=n.at(c.e,c.s);G.place({x:o.x,y:o.y,z:o.z,h:0,why:'test'});document.getElementById('hud').style.display='none';G.camDrive=()=>{const w=G.world.origin;G.cam.position.set($3-w.x,$4,$5-w.z);G.cam.lookAt($6-w.x,$7,$8-w.z)};return [o.x,o.y,o.z].map(Math.round).join()})()" --sleep=${SL:-6500} --shot="$1" --eval="JSON.stringify([G.world.chunks.has(''0_0''),G.world.pending.size,G.world.wBusy,G.world.lmY,G.lmk&&G.lmk.tl.length,G.lmk&&G.lmk.fe.map(f=>f.m.visible)])"
