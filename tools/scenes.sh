#!/bin/bash
# Yarış güzergâhından kareler: tools/scenes.sh önek saat yarış d1 d2 ... (metre). env WX, CAMI, CAR
cd "$(dirname "$0")/.."; P=$1; H=$2; R=$3; shift 3; A=(--eval="S.tod='$H';S.wx='${WX:-acik}';G.todA=null;S.cam=${CAMI:-0};G.net.on('place',()=>0);1"); i=0
for d in "$@"; do i=$((i+1)); A+=(--eval="(()=>{const r=G.races.find(r=>r.id==='$R'),L=r.links.map(i=>G.rn.links[i]);let q=$d+r.s0,k=0;while(q>L[k].len){q-=L[k].len;k++;}const l=L[k],o=G.rn.linkAt(l,q,G.rn.laneLat(l,l.n>1?1:0),{});G.place({x:o.x,y:o.y,z:o.z,h:Math.atan2(o.tz,o.tx),why:'test'});return (l.e.name||'-')+' '+o.x.toFixed(0)+','+o.z.toFixed(0)})()" --sleep=${SL:-6500} --shot="${P}$i.png"); done
W0=600 TMO=${TMO:-75} MAX=${MAX:-72000} bash tools/play.sh a "${A[@]}"
