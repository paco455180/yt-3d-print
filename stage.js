// 從 G-code 取出列印路徑，精簡成動畫用的小檔。座標單位 0.05 mm，高度單位 0.01 mm。
// 另外存一份完整路徑（含空跑、換料停頓和每段時間），分段打包，給真實速度的動畫用。
// 層：[頂部高度, 這層厚度, 開始時的進度 0-10000, 原始層號, [[顏色, 類型, x, y, dx, dy, ...], ...]]
{
const U=20,MAIN=/^(Outer wall|Overhang wall|Bridge|Support|Support interface|Support transition|Prime tower|Brim|Skirt)$/,TOP=/^(Top surface|Bottom surface)$/,FILL=/^(Inner wall|Sparse infill|Internal solid infill|Gap infill|Floating vertical shell)$/;
function simplify(p,tol){
  if(p.length<6)return p;const keep=new Uint8Array(p.length/2),st=[[0,p.length/2-1]];keep[0]=keep[p.length/2-1]=1;
  while(st.length){const[a,b]=st.pop();if(b-a<2)continue;const ax=p[2*a],ay=p[2*a+1],dx=p[2*b]-ax,dy=p[2*b+1]-ay,l=Math.hypot(dx,dy);let m=0,k=0;
    for(let i=a+1;i<b;i++){const ex=p[2*i]-ax,ey=p[2*i+1]-ay,d=l>.01?Math.abs(ex*dy-ey*dx)/l:Math.hypot(ex,ey);if(d>m){m=d;k=i}}
    if(m>tol){keep[k]=1;st.push([a,k],[k,b])}}
  const o=[];for(let i=0;i<keep.length;i++)if(keep[i])o.push(p[2*i],p[2*i+1]);return o;
}
class Reader{
  constructor(){Object.assign(this,{x:0,y:0,e:0,abs:false,type:'',tool:0,P:0,z:0,h:.2,L:null,all:[],cur:null,rest:'',v:100,est:0,mv:null,anc:[[0,0]]})}
  pause(s){this.est+=s;if(!this.L||s<.05)return;this.flush();this.L.m.push(JSON.stringify([this.tool,4,Math.round(s*1e3),Math.round(this.x*U),Math.round(this.y*U)]))}
  flush(){const m=this.mv;this.mv=null;if(!m||!this.L||m.p.length<4)return;const o=[m.c,m.k,Math.max(1,Math.round(m.t*1e3))],p=simplify(m.p,m.k===3?.3:.05);let x=0,y=0;for(let j=0;j<p.length;j+=2){const a=Math.round(p[j]*U),b=Math.round(p[j+1]*U);o.push(a-x,b-y);x=a;y=b}this.L.m.push(JSON.stringify(o))}
  move(k,pts){const v=this.v;if(!this.mv||this.mv.k!==k||this.mv.c!==this.tool||Math.abs(this.mv.v-v)>v*.15||this.mv.p.length>800){this.flush();this.mv={k,c:this.tool,v,t:0,p:[this.x,this.y]}}
    const m=this.mv.p;let l=0,x=this.x,y=this.y;for(let i=0;i<pts.length;i+=2){l+=Math.hypot(pts[i]-x,pts[i+1]-y);x=pts[i];y=pts[i+1];m.push(x,y)}
    const t=l/v+Math.min(.02,l/v*.5);this.mv.t+=t;this.est+=t}
  end(){if(this.cur&&this.cur.p.length>=4&&this.L)this.L.s.push([this.cur.c,this.cur.k,simplify(this.cur.p,.06)]);this.cur=null}
  line(s){
    const c=s.charCodeAt(0);
    if(c===59){
      if(s.startsWith('; model printing time:')){const[a,b]=s.split('total estimated time:').map(t=>{const u={d:86400,h:3600,m:60,s:1};let v=0;for(const m of t.matchAll(/(\d+)([dhms])\b/g))v+=m[1]*u[m[2]];return v});if(b>a&&a>0)this.prep=(b-a)/b*100}
      else if(s.startsWith('; CHANGE_LAYER')){this.end();this.flush();if(!this.L)this.anc.push([this.P,this.est,1]);this.L={z:0,h:.2,e:this.est,s:[],m:[]};this.all.push(this.L)}
      else if(s.startsWith('; Z_HEIGHT:')){if(this.L)this.L.z=parseFloat(s.slice(11))}
      else if(s.startsWith('; LAYER_HEIGHT:')){if(this.L)this.L.h=parseFloat(s.slice(15))}
      else if(s.startsWith('; FEATURE:')){this.end();this.type=s.slice(10).trim()}
      return}
    if(c===84){const t=/^T(\d+)/.exec(s);if(t&&+t[1]<32){this.end();if(+t[1]!==this.tool){this.pause(20);this.tool=+t[1]}}return}
    if(c===77){const m=/^M73 P(\d+)/.exec(s);if(m){if(+m[1]>this.P)this.anc.push([+m[1],this.est]);this.P=Math.max(this.P,+m[1])}else if(s.startsWith('M400')){const w=/ ([SP])([\d.]+)/.exec(s);if(w)this.pause(w[1]==='S'?+w[2]:w[2]/1e3)}else if(/^M82\b/.test(s))this.abs=true;else if(/^M83\b/.test(s))this.abs=false;return}
    if(c!==71)return;
    const g=/^G0*(\d+)\b/.exec(s);if(!g)return;const n=+g[1];
    if(n===92){const e=/E(-?[\d.]+)/.exec(s);if(e)this.e=+e[1];return}
    if(n===4){const w=/ ([SP])([\d.]+)/.exec(s);if(w)this.pause(w[1]==='S'?+w[2]:w[2]/1e3);return}
    if(n>3)return;
    const i=s.indexOf(';'),t=i<0?s:s.slice(0,i),v={};for(const m of t.matchAll(/([XYEIJF])(-?\d*\.?\d+)/g))v[m[1]]=+m[2];
    if(v.F>0)this.v=Math.max(1,v.F/60);
    const nx=v.X??this.x,ny=v.Y??this.y;let ex=0;if(v.E!=null){ex=this.abs?v.E-this.e:v.E;this.e=v.E}
    const moved=nx!==this.x||ny!==this.y||(n>1&&v.I!=null&&v.X!=null);
    const k=TOP.test(this.type)?2:MAIN.test(this.type)?0:FILL.test(this.type)?1:-1;
    const arc=[];
    if(ex>0&&moved&&k>=0&&this.L){
      if(!this.cur||this.cur.k!==k)this.end(),this.cur={c:this.tool,k,p:[this.x,this.y]};
      if(n>1&&(v.I||v.J)){
        const cx=this.x+(v.I||0),cy=this.y+(v.J||0),r=Math.hypot(this.x-cx,this.y-cy),a=Math.atan2(this.y-cy,this.x-cx);let d=Math.atan2(ny-cy,nx-cx)-a;
        if(n===2&&d>=-1e-6)d-=2*Math.PI;if(n===3&&d<=1e-6)d+=2*Math.PI;
        const q=Math.min(64,Math.max(2,Math.ceil(Math.abs(d)/(2*Math.acos(Math.max(.5,1-.06/Math.max(r,.07)))))));
        for(let j=1;j<q;j++)arc.push(cx+r*Math.cos(a+d*j/q),cy+r*Math.sin(a+d*j/q))}
      arc.push(nx,ny);for(const w of arc)this.cur.p.push(w);this.move(k,arc);
    }else if(moved){this.end();this.move(3,[nx,ny])}
    else if(v.E&&!moved)this.pause(Math.min(20,Math.abs(ex)/this.v));
    this.x=nx;this.y=ny;
  }
  text(t){const a=(this.rest+t).split('\n');this.rest=a.pop();for(const s of a)this.line(s)}
  finish(sec,budget){
    this.line(this.rest);this.end();this.flush();const A=this.all.filter(l=>l.s.length&&l.z>0);if(!A.length)return null;
    // 切片軟體寫入的進度點（M73）當時間基準，中間照每段路徑的速度分配
    const an=[[0,0]];const pre=this.anc.findIndex(a=>a[2]);for(const[i,[p0,e,must]]of this.anc.entries()){const p=must?this.prep??p0:p0,q=an[an.length-1];if(i<pre&&this.prep!=null)continue;if(p>q[0]&&(e>q[1]||must)&&p<100&&(must||p-q[0]>=5))an.push([p,Math.max(e,q[1]+1e-6)])}
    if(an.length>1&&100-an[an.length-1][0]<3)an.pop();an.push([100,Math.max(this.est,an[an.length-1][1]+1e-3)]);
    const real=e=>{let k=1;while(k<an.length-1&&an[k][1]<=e+1e-5)k++;const a=an[k-1],b=an[k];return(a[0]+(b[0]-a[0])*Math.min(1,Math.max(0,(e-a[1])/(b[1]-a[1]))))/100*sec};
    const tm=A.map(l=>real(l.e));tm.push(sec);A.forEach((l,i)=>l.f=tm[i]/sec*100);
    const cnt=(l,k)=>l.s.reduce((a,s)=>a+(k(s[1])?s[2].length/2-1:0),0),tot=A.reduce((a,l)=>a+cnt(l,k=>k!==1),0);
    let tol=.06,scale=1;if(tot>budget*3){tol=.2;for(const l of A)for(const s of l.s)if(s[1]!==1)s[2]=simplify(s[2],tol);scale=A.reduce((a,l)=>a+cnt(l,k=>k!==1),0)/tot}
    const step=Math.max(1,Math.ceil(tot*scale/(budget*.72))),out=[];let carry=[],pz=Math.max(0,A[0].z-A[0].h),first=null;
    A.forEach((l,i)=>{first??=l;if(i%step!==step-1&&i!==A.length-1){carry.push(...l.s.filter(s=>s[1]===2));return}
      out.push({z:l.z,h:Math.max(.05,l.z-pz),f:first.f,n:i+1,s:[...carry.filter(()=>step>1),...l.s]});pz=l.z;carry=[];first=null});
    const inner=out.reduce((a,l)=>a+cnt(l,k=>k===1),0),every=Math.max(1,Math.ceil(inner/(budget*.28)));
    // 完整路徑分段：每段約 250 KB，切在精簡層的邊界
    const chunks=[],ks=new Set(out.map(l=>l.n));let from=0,buf=[],size=0;A.forEach((l,i)=>{const t='['+Math.round(l.z*100)+','+Math.round(l.h*100)+',['+l.m.join(',')+']]';buf.push(t);size+=t.length;if(size>25e4&&ks.has(i+1)||i===A.length-1){chunks.push([from,i,'['+buf.join(',')+']']);from=i+1;buf=[];size=0}});
    return{chunks,t:Math.round(sec),n:A.length,tm:tm.map(x=>Math.round(x*10)),L:out.map((l,i)=>[Math.round(l.z*100),Math.round(l.h*100),Math.round(l.f*100),l.n,l.s.filter(s=>s[1]!==1||i%every===0).map(([c,k,p])=>{const o=[c,k];let x=0,y=0;for(let j=0;j<p.length;j+=2){const a=Math.round(p[j]*U),b=Math.round(p[j+1]*U);o.push(a-x,b-y);x=a;y=b}return o})])};
  }
}
const zip1=async s=>{const z=new JSZip();z.file('p',s);return z.generateAsync({type:'base64',compression:'DEFLATE',compressionOptions:{level:6}})};
const unzip1=async s=>JSON.parse(await(await JSZip.loadAsync(s,{base64:true})).file('p').async('string'));
async function wrap(cols,out){const ix=[],local=[];for(const[k,p]of out.entries()){for(const[a,b,s]of p.chunks){ix.push([k,a,b]);local.push(await zip1(s))}delete p.chunks}return{v:1,cols,plates:out,ix,local}}
async function fromZip(z,plates,cols,onp){
  const out=[];
  for(const[i,p]of plates.entries()){
    const r=new Reader(),td=new TextDecoder();
    await new Promise((ok,no)=>{z.file(`Metadata/plate_${p.index}.gcode`).internalStream('uint8array').on('data',(d,m)=>{try{r.text(td.decode(d,{stream:true}))}catch(e){no(e)}onp((i+m.percent/100)/plates.length)}).on('error',no).on('end',ok).resume()});
    const q=r.finish(p.sec,26000/plates.length);if(q)out.push(q);
  }
  return out.length?wrap(cols,out):null;
}
const pack=d=>zip1(JSON.stringify({...d,local:undefined}));
const unpack=async s=>{const d=JSON.parse(await(await JSZip.loadAsync(s,{base64:true})).file('p').async('string'));if(d.v!==1||!Array.isArray(d.plates)||!d.plates.length)throw Error('bad');return d};
// 沒有檔案時的示範：產生一只扭轉花瓶的 G-code，走同一套解析
function sample(col){
  const r=new Reader(),N=440,o=['M83'];
  for(let i=0;i<N;i++){const u=i/N,R=30+13*Math.sin(u*4.4+.4);o.push('; CHANGE_LAYER','; Z_HEIGHT: '+((i+1)*.24).toFixed(2),'; LAYER_HEIGHT: 0.24');
    if(i<4){o.push('; FEATURE: Bottom surface');for(let q=-24;q<=24;q+=.5){const w=Math.sqrt(Math.max(0,1100-q*q));o.push(`G1 X${128-w} Y${128+q} F18000`,`G1 X${128+w} Y${128+q} E1 F6000`)}}
    for(const w of[1.35,.9,.45,0]){o.push('; FEATURE: '+(w?'Inner wall':'Outer wall'));for(let j=0;j<=96;j++){const a=j/96*Math.PI*2,d=R*(1+.1*Math.cos(6*a+u*5.2))-w;o.push(`G1 X${(128+d*Math.cos(a)).toFixed(2)} Y${(128+d*Math.sin(a)).toFixed(2)} ${j?'E.1 F'+(w?9000:6000):'F18000'}`)}}}
  r.text(o.join('\n'));return wrap([col],[r.finish(3600,26000)]);
}
// 圖案轉立體：描出每個顏色的輪廓，底板 3 mm，圖案再往上長 12 mm
function contours(m,w,h,skip){
  const next=new Map(),at=(x,y)=>x<0||y<0||x>=w||y>=h?0:m[y*w+x],id=(x,y,v)=>((y+1)*(w+2)+x+1)*2+v,P=new Map();
  const cut=(a,b)=>(.5-a)/(b-a);
  for(let y=-1;y<h;y++)for(let x=-1;x<w;x++){
    const a=at(x,y),b=at(x+1,y),c=at(x+1,y+1),d=at(x,y+1),k=(a>.5)|(b>.5)<<1|(c>.5)<<2|(d>.5)<<3;if(!k||k===15)continue;
    const T=id(x,y,0),B=id(x,y+1,0),L=id(x,y,1),R=id(x+1,y,1);
    if((a>.5)!==(b>.5))P.set(T,[x+cut(a,b),y]);if((d>.5)!==(c>.5))P.set(B,[x+cut(d,c),y+1]);if((a>.5)!==(d>.5))P.set(L,[x,y+cut(a,d)]);if((b>.5)!==(c>.5))P.set(R,[x+1,y+cut(b,c)]);
    for(const[s,e]of{1:[[L,T]],2:[[T,R]],3:[[L,R]],4:[[R,B]],5:[[L,T],[R,B]],6:[[T,B]],7:[[L,B]],8:[[B,L]],9:[[B,T]],10:[[T,R],[B,L]],11:[[B,R]],12:[[R,L]],13:[[R,T]],14:[[T,L]]}[k])next.set(s,e)}
  const out=[];while(next.size){let s=next.keys().next().value,p=[],ar=0,q=null;while(next.has(s)){const e=next.get(s);next.delete(s);const v=P.get(s);if(q)ar+=q[0]*v[1]-v[0]*q[1];p.push(...v);q=v;s=e}
    p.push(p[0],p[1]);if(p.length>8&&Math.abs(ar/2)>skip)out.push(p)}
  return out;
}
function relief(masks,cols,w,h,tops){
  const s=Math.min(168/w,120/h),ox=128-w*s/2,oy=128+h*s/2,X=x=>(ox+x*s).toFixed(2),Y=y=>(oy-y*s).toFixed(2),r=new Reader(),o=['M83'],LH=.3,base=10,N=50;
  const paths=masks.map(m=>contours(m,w,h,3/(s*s)).map(p=>simplify(p,.12/s)));
  if(!paths.some(p=>p.length))return null;
  const M=9,rx=w*s/2+M,ry=h*s/2+M,rr=9,pl=[];for(const[cx,cy,a0]of[[rx-rr,ry-rr,0],[rr-rx,ry-rr,1],[rr-rx,rr-ry,2],[rx-rr,rr-ry,3]])for(let i=0;i<=8;i++){const a=(a0+i/8)*Math.PI/2;pl.push([128+cx+rr*Math.cos(a),128+cy+rr*Math.sin(a)])}pl.push(pl[0]);
  const seg=(x0,y0,x1,y1)=>o.push(`G1 X${x0} Y${y0} F18000`,`G1 X${x1} Y${y1} E1 F9000`);
  for(let i=0;i<N;i++){
    o.push('; CHANGE_LAYER','; Z_HEIGHT: '+((i+1)*LH).toFixed(2),'; LAYER_HEIGHT: '+LH);
    if(i<base){o.push('T0','; FEATURE: Outer wall');pl.forEach((p,j)=>o.push(`G1 X${p[0].toFixed(2)} Y${p[1].toFixed(2)} ${j?'E1 F6000':'F18000'}`));
      const end=i===0||i===base-1;o.push('; FEATURE: '+(end?'Top surface':'Sparse infill'));for(let y=-ry+.4,f=0;y<ry-.3;y+=end?.6:5,f^=1){const c=Math.max(0,Math.abs(y)-(ry-rr)),x=rx-rr+Math.sqrt(Math.max(0,rr*rr-c*c))-.4;f?seg((128+x).toFixed(2),(128+y).toFixed(2),(128-x).toFixed(2),(128+y).toFixed(2)):seg((128-x).toFixed(2),(128+y).toFixed(2),(128+x).toFixed(2),(128+y).toFixed(2))}continue}
    masks.forEach((m,k)=>{const E=tops?tops[k]:N;if(!paths[k].length||i>=E)return;o.push('T'+(k+1),'; FEATURE: Outer wall');for(const p of paths[k])for(let j=0;j<p.length;j+=2)o.push(`G1 X${X(p[j])} Y${Y(p[j+1])} ${j?'E1 F6000':'F18000'}`);
      const top=i===E-1;o.push('; FEATURE: '+(top?'Top surface':'Sparse infill'));
      for(let y=.3/s;y<h;y+=(top?.5:3.5)/s){const q=Math.min(h-1,y|0);let a=-1;for(let x=0;x<=w;x++){const on=x<w&&m[q*w+x]>.5;if(on&&a<0)a=x;else if(!on&&a>=0){if((x-a)*s>.8)seg(X(a+.2/s),Y(y),X(x-.2/s),Y(y));a=-1}}}});
  }
  r.text(o.join('\n'));const f=r.finish(Math.round(r.est*1.05),30000);return f&&wrap(cols,[f]);
}
// YT Vibe Studio 的 YT 標誌，照原圖重描的向量
function fromMark(){
  const K=4,X0=76,Y0=95,W=166*K,H=99*K,mask=f=>{const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});g.scale(K,K);g.translate(-X0,-Y0);f(g);const d=g.getImageData(0,0,W,H).data,m=new Float32Array(W*H);for(let i=0;i<m.length;i++)m[i]=d[i*4+3]/255;return m};
  const poly=(g,p)=>{const n=p.length,a=p[n-1],b=p[0];g.beginPath();g.moveTo((a[0]+b[0])/2,(a[1]+b[1])/2);p.forEach((v,i)=>{const q=p[(i+1)%n];g.arcTo(v[0],v[1],q[0],q[1],v[2]??1.8)});g.closePath();g.fill()};
  const L=[[[77,96],[101.6,96],[125.6,135.6,.6],[113.2,156.2,.4]],[[151.4,96],[175,96],[162,118.4,0],[136.4,158.6,5],[136.4,192.4],[114,192.4],[114,157.8,2]],[[177.4,96,.6],[202.2,96,.6],[181.2,117.4,7],[164.2,117.4,.6]],[[204,96,3],[240.6,96],[240.6,117.6],[203.8,117.6],[203.8,192.4],[182.2,192.4,.4],[182.2,117.8,5]]];
  const letters=g=>L.forEach(p=>poly(g,p)),cut=(g,f)=>{g.globalCompositeOperation='destination-out';f(g);g.globalCompositeOperation='source-over'},face=g=>poly(g,[[158.5,137,0],[182.6,157.6,0],[182.6,192.4,0],[158.5,172.4,0]]);
  const edge=g=>{g.lineWidth=2.2;g.lineJoin='round';for(const p of[[[150.4,96.4],[113.4,157.4]],[[176.2,96.4],[163,118.4],[137.2,158.8],[137.2,192]],[[163.4,118.4],[178,118.4],[183,116],[203,96.4]]]){g.beginPath();p.forEach((v,i)=>i?g.lineTo(...v):g.moveTo(...v));g.stroke()}};
  // [遮罩, 前緣深度, 後緣深度]，單位 mm，往前為正
  return standing([[mask(letters),13,-13],[mask(g=>{face(g);cut(g,letters)}),5,-13],[mask(g=>{edge(g);cut(g,letters);cut(g,face)}),9,-9]],['#26262b','#f4f1e8','#8b8d92','#7cc9c0'],W,H);
}
// 直立列印：把圖案一列一列當成水平切片，從底部往上印
function standing(parts,cols,w,h){
  const s=152/w,LH=.4,base=8,top=h*s,N=base+Math.ceil(top/LH),r=new Reader(),o=['M83'],X=x=>128-w*s/2+x*s;
  const runs=(m,y)=>{const q=Math.round(y);if(q<0||q>=h)return[];const R=[];let a=-1;const v=x=>m[q*w+x];for(let x=0;x<=w;x++){const on=x<w&&v(x)>.5;if(on&&a<0)a=x;else if(!on&&a>=0){if((x-a)*s>.7)R.push([X(a),X(x)]);a=-1}}return R};
  const go=(x,y)=>o.push(`G1 X${x.toFixed(2)} Y${y.toFixed(2)} F18000`),ln=(x,y,f=6000)=>o.push(`G1 X${x.toFixed(2)} Y${y.toFixed(2)} E1 F${f}`);
  const block=(x0,x1,y0,y1,full,rr=.6)=>{rr=Math.min(rr,(x1-x0)/3);o.push('; FEATURE: Outer wall');go(x0+rr,y0);ln(x1-rr,y0);ln(x1,y0+rr);ln(x1,y1-rr);ln(x1-rr,y1);ln(x0+rr,y1);ln(x0,y1-rr);ln(x0,y0+rr);ln(x0+rr,y0);
    fill(x0,x1,y0,y1,full?.6:4,rr,full)};
  const fill=(x0,x1,y0,y1,d,rr,top)=>{o.push('; FEATURE: '+(top?'Top surface':'Sparse infill'));let f=0;for(let x=x0+.4;x<x1-.2;x+=d,f^=1){const c=Math.max(0,rr-Math.min(x-x0,x1-x))+.4;go(x,f?y1-c:y0+c);ln(x,f?y0+c:y1-c,9000)}};
  for(let i=0;i<N;i++){
    o.push('; CHANGE_LAYER','; Z_HEIGHT: '+((i+1)*LH).toFixed(2),'; LAYER_HEIGHT: '+LH);
    if(i<base){o.push('T0');block(128-w*s/2-7,128+w*s/2+7,128-23,128+23,i===0||i===base-1,7);continue}
    const row=k=>h-1-(k-base+.5)*LH/s;
    parts.forEach(([m,front,back],k)=>{const R=runs(m,row(i));if(!R.length)return;o.push('T'+(k+1));const up=i+1<N?runs(m,row(i+1)):[];
      for(const[a,b]of R){const y0=128-front,y1=128-back;block(a,b,y0,y1,false);
        // 上一層沒蓋到的地方補滿，斜面才不會破洞
        let p=a;for(const[c,d]of[...up.filter(u=>u[1]>a&&u[0]<b),[b,b]]){if(c-p>.3)fill(p,Math.min(b,c),y0,y1,.5,0,true);p=Math.max(p,d)}}});
  }
  r.text(o.join('\n'));return wrap(cols,[r.finish(Math.round(r.est*1.05),30000)]);
}
async function fromText(t){
  const L=String(t||'').trim().split(/\s+/).slice(0,3).map(x=>x.slice(0,14));if(!L[0])return null;
  try{await Promise.race([document.fonts.load('100px "Archivo Black"',t),new Promise(r=>setTimeout(r,3000))])}catch(e){}
  const c=document.createElement('canvas'),W=c.width=640,F=k=>`${k}px "Archivo Black","Arial Black","Noto Sans TC","PingFang TC",sans-serif`;let g=c.getContext('2d');
  const sz=L.map(x=>{g.font=F(100);return Math.min(230,100*W*.98/g.measureText(x).width)});const mt=L.map((x,i)=>{g.font=F(sz[i]);const m=g.measureText(x);return[m.actualBoundingBoxAscent,m.actualBoundingBoxDescent]});
  c.height=Math.ceil(mt.reduce((a,m)=>a+m[0]+m[1]+18,-14));g=c.getContext('2d',{willReadFrequently:true});g.textAlign='center';let y=2;L.forEach((x,i)=>{g.font=F(sz[i]);y+=mt[i][0];g.fillText(x,W/2,y);y+=mt[i][1]+18});
  const d=g.getImageData(0,0,W,c.height).data,A=L.length>1?[new Float32Array(W*c.height),new Float32Array(W*c.height)]:[new Float32Array(W*c.height)],cut=mt[0][0]+mt[0][1]+11;
  for(let i=0;i<W*c.height;i++)A[A.length>1&&i/W>=cut?1:0][i]=d[i*4+3]/255;
  return relief(A,['#26262b','#ff5a2a','#f4f0e8'],W,c.height);
}
async function fromImage(src){
  const im=new Image();await new Promise((ok,no)=>{im.onload=ok;im.onerror=()=>no(Error('圖片打不開，請換 PNG 或 JPG。'));im.src=src});
  const iw=im.naturalWidth||512,ih=im.naturalHeight||512,k=560/Math.max(iw,ih),W=Math.max(8,Math.round(iw*k)),H=Math.max(8,Math.round(ih*k)),c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(im,0,0,W,H);
  const d=g.getImageData(0,0,W,H).data,n=W*H,on=new Float32Array(n);let clear=0;for(let i=0;i<n;i++)if(d[i*4+3]<40)clear++;
  const cor=[0,W-1,n-W,n-1].map(i=>[d[i*4],d[i*4+1],d[i*4+2]]),bg=cor[0].map((_,j)=>cor.map(x=>x[j]).sort((a,b)=>a-b)[1]);
  for(let i=0;i<n;i++)on[i]=clear>n*.02?d[i*4+3]/255:Math.min(1,Math.hypot(d[i*4]-bg[0],d[i*4+1]-bg[1],d[i*4+2]-bg[2])/110);
  let x0=W,x1=0,y0=H,y1=0,area=0;const his=new Map();for(let i=0;i<n;i++)if(on[i]>.5){const x=i%W,y=i/W|0;area++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);const q=(d[i*4]>>4)<<8|(d[i*4+1]>>4)<<4|d[i*4+2]>>4,v=his.get(q)||[0,0,0,0];v[0]++;v[1]+=d[i*4];v[2]+=d[i*4+1];v[3]+=d[i*4+2];his.set(q,v)}
  if(area<n*.003)throw Error('看不出圖案，請用背景透明或單色背景的圖片。');
  const pal=[];for(const v of[...his.values()].sort((a,b)=>b[0]-a[0])){if(pal.length>2||v[0]<area*.03&&pal.length)break;const p=[v[1]/v[0],v[2]/v[0],v[3]/v[0]];if(pal.every(q=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])>75))pal.push(p)}
  const w=x1-x0+1,h=y1-y0+1,M=pal.map(()=>new Float32Array(w*h));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y+y0)*W+x+x0;let b=0,bd=1e9;pal.forEach((p,j)=>{const e=Math.hypot(d[i*4]-p[0],d[i*4+1]-p[1],d[i*4+2]-p[2]);if(e<bd){bd=e;b=j}});M[b][y*w+x]=on[i]}
  const hx=pal.map(p=>'#'+p.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('')),lum=pal.reduce((a,p)=>a+p[0]*.3+p[1]*.59+p[2]*.11,0)/pal.length;
  const r=await relief(M,[lum<95?'#efece5':'#26262b',...hx],w,h);if(!r)throw Error('圖案太細，轉不成立體模型。');return r;
}
window.PrintPath={fromMark,fromText,fromImage,fromZip,unzip1,pack,unpack,sample,U};
}
// 立體印表機：畫面以熱床為準不動，橫樑帶著噴頭往上升（實機是噴頭高度固定、熱床下降，相對動作相同）
window.Stage=(()=>{
  const cv=document.getElementById('cv');if(!window.THREE)return null;
  let R;try{R=new THREE.WebGLRenderer({canvas:cv,antialias:true,alpha:true})}catch(e){return null}
  const T=THREE,V=(x,y,z)=>new T.Vector3(x,y,z),big=innerWidth>900,calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
  R.outputEncoding=T.sRGBEncoding;R.toneMapping=T.ACESFilmicToneMapping;R.toneMappingExposure=1.05;R.shadowMap.enabled=big;R.shadowMap.type=T.PCFSoftShadowMap;
  const S=new T.Scene(),cam=new T.PerspectiveCamera(30,1,10,4000);
  {const e=new T.Scene();e.add(new T.Mesh(new T.BoxGeometry(20,20,20),new T.MeshBasicMaterial({color:0x26262a,side:T.BackSide})));
   for(const[x,y,z,w,h,i]of[[0,9.5,0,9,9,5],[-9.5,2,3,5,12,2.2],[9.5,3,-2,4,9,1.6],[0,2,9.5,12,3,1.2]]){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(i,i,i*.97),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);e.add(m)}
   const g=new T.PMREMGenerator(R);S.environment=g.fromScene(e,.03).texture}
  const key=new T.DirectionalLight(0xfff4e8,1.5);key.position.set(-160,330,260);key.castShadow=big;key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-190,right:190,top:190,bottom:-190,near:50,far:900});key.shadow.bias=-.0015;key.shadow.normalBias=.6;S.add(key);
  const M=(c,r,m,o)=>new T.MeshStandardMaterial({color:new T.Color(c).convertSRGBToLinear(),roughness:r,metalness:m,...o});
  const shell=M('#55565c',.42,.75),dark=M('#2a2a2e',.55,.4),steel=M('#c9cbd0',.22,1),brass=M('#d8a24a',.25,1),plate=M('#3a352c',.85,.35),pale=M('#d9d7d2',.45,.1),glass=M('#9fb0b8',.05,.1,{transparent:true,opacity:.1,side:T.DoubleSide,depthWrite:false});
  const rb=(w,h,d,r,m)=>{const s=new T.Shape(),x=-w/2,y=-h/2;s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
    const b=Math.min(2,r/3),g=new T.ExtrudeGeometry(s,{depth:d-2*b,bevelSize:b,bevelThickness:b,bevelSegments:2,curveSegments:6});g.translate(0,0,-d/2+b);const o=new T.Mesh(g,m);o.castShadow=o.receiveShadow=true;return o};
  const put=(p,o,x,y,z)=>{o.position.set(x,y,z);p.add(o);return o};
  // 機身：寬 392、深 406、高 478 mm
  const Y0=-70,Y1=408,front=[],lift=new T.Group();S.add(lift);
  for(const x of[-184,184])for(const z of[-190,190]){const o=put(S,rb(24,Y1-Y0,24,7,shell),x,(Y0+Y1)/2,z);if(z>0)front.push(o)}
  for(const y of[Y0+14,Y1-12]){for(const z of[-190,190]){const o=put(S,rb(392,28,24,7,shell),0,y,z);if(z>0&&y>0)front.push(o)}for(const x of[-184,184]){const o=rb(380,28,24,7,shell);o.rotation.y=Math.PI/2;put(S,o,x,y,0)}}
  put(S,rb(360,460,6,3,dark),0,169,-196);put(S,rb(360,8,370,3,dark),0,Y0+20,0);
  for(const x of[-184,184]){const o=new T.Mesh(new T.PlaneGeometry(356,430),glass);o.rotation.y=Math.PI/2;put(S,o,x,169,0)}
  const led=new T.Mesh(new T.BoxGeometry(250,3,3),new T.MeshBasicMaterial({color:0xfff6ea}));put(S,led,0,372,-186);
  for(const[x,z]of[[-160,-150],[160,-150],[0,-178]]){const o=new T.Mesh(new T.CylinderGeometry(4,4,430,16),steel);put(S,o,x,160,z)}
  for(const x of[-164,164]){const o=new T.Mesh(new T.CylinderGeometry(4.5,4.5,366,16),steel);o.rotation.x=Math.PI/2;put(lift,o,x,62,0)}
  const gan=new T.Group();lift.add(gan);put(gan,rb(328,17,15,3,steel),0,62,-22);for(const x of[-164,164])put(gan,rb(30,34,48,5,dark),x,62,-12);
  const hd=new T.Group();lift.add(hd);put(hd,rb(58,78,46,9,dark),0,58,0);put(hd,rb(46,50,5,6,pale),0,64,25);
  {const f=new T.Mesh(new T.CylinderGeometry(15,15,3,32),dark);f.rotation.x=Math.PI/2;put(hd,f,0,66,28);for(let i=0;i<7;i++){const b=new T.Mesh(new T.BoxGeometry(3.5,12,1),steel);b.position.set(Math.sin(i*.9)*7.5,66+Math.cos(i*.9)*7.5,30);b.rotation.z=-i*.9+.5;hd.add(b)}}
  for(const[x,y]of[[0,0],[21,4]]){put(hd,new T.Mesh(new T.CylinderGeometry(6,6,11,20),steel),x,y+13.5,0);put(hd,new T.Mesh(new T.CylinderGeometry(4.6,.5,8,20),brass),x,y+4,0)}
  const hot=new T.PointLight(0xff9a55,.5,60);put(hd,hot,0,3,9);
  const tubeG=new T.BufferGeometry();tubeG.setAttribute('position',new T.BufferAttribute(new Float32Array(25*3),3));const tube=new T.Line(tubeG,new T.LineBasicMaterial({color:0xe9e7e2}));tube.frustumCulled=false;lift.add(tube);
  const bed=new T.Group();S.add(bed);put(bed,rb(262,262,3,6,plate),0,-1.6,0).rotation.x=-Math.PI/2;put(bed,rb(270,270,9,8,dark),0,-8,0).rotation.x=-Math.PI/2;put(bed,rb(70,8,16,3,steel),0,-7,138);
  {const p=[];for(let i=-112;i<=112;i+=32)p.push(-124,.05,i,124,.05,i,i,.05,-124,i,.05,124);const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));bed.add(new T.LineSegments(g,new T.LineBasicMaterial({color:0x8d8371,transparent:true,opacity:.28})))}
  const geo=new T.CylinderGeometry(.5,.5,1,6,1,true);geo.rotateX(Math.PI/2);
  // 鏡頭只在正面左右擺，不會繞到背板後面
  const lim=a=>Math.max(-.85,Math.min(.85,a));let home=.34,sw=0,el=.36,D=null,plates=[],act=-1,mesh=null,mode='loop',p=0,play=!calm,near=true,ang=.42,drag=null,vis=true,last=0,look=V(0,40,0),dist=600,hx=0,hz=0,onT=()=>{},dirty=true;
  function build(i){
    if(act===i)return;act=i;if(mesh){bed.remove(mesh);mesh.material.dispose();mesh.dispose()}
    const P=plates[i];mesh=new T.InstancedMesh(geo,new T.MeshStandardMaterial({roughness:.5,envMapIntensity:.5,metalness:0,side:T.DoubleSide}),P.n);mesh.frustumCulled=false;mesh.castShadow=mesh.receiveShadow=big;
    const m=new T.Matrix4(),q=new T.Quaternion(),up=V(0,1,0),a=V(0,0,0),s=V(1,1,1),c=P.cols;
    for(let j=0;j<P.n;j++){const o=j*7,G=P.g,dx=G[o+2]-G[o],dz=G[o+3]-G[o+1],l=Math.hypot(dx,dz);q.setFromAxisAngle(up,Math.atan2(dx,dz));a.set((G[o]+G[o+2])/2,G[o+4]-G[o+5]/2,(G[o+1]+G[o+3])/2);s.set(.62,G[o+5]*1.12,l+.35);m.compose(a,q,s);mesh.setMatrixAt(j,m);mesh.setColorAt(j,c[G[o+6]]||c[0])}
    bed.add(mesh);
  }
  function load(d){
    D=d;act=-1;clearFine();const U=PrintPath.U,cols=(d.cols.length?d.cols:['#ff7a45']).map(c=>{const k=new T.Color(/^#[0-9a-f]{6}/i.test(c)?c.slice(0,7):'#ff7a45');const h={};k.getHSL(h);k.setHSL(h.h,h.s,Math.min(.93,Math.max(.09,h.l)));return k.convertSRGBToLinear()});
    plates=d.plates.map(P=>{let n=0;for(const l of P.L)for(const s of l[4])n+=Math.max(0,(s.length-4)/2);n=Math.min(n,60000);
      const g=new Float32Array(n*7),cum=new Float32Array(n+1),L=[];let i=0,x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;
      for(const l of P.L){const st=i;for(const s of l[4]){let x=s[2],y=s[3];for(let j=4;j<s.length&&i<n;j+=2){const a=x+s[j],b=y+s[j+1],X=x/U-128,Z=128-y/U,X2=a/U-128,Z2=128-b/U;g.set([X,Z,X2,Z2,l[0]/100,l[1]/100,s[0]],i*7);cum[i+1]=cum[i]+Math.hypot(X2-X,Z2-Z);i++;x=a;y=b;x0=Math.min(x0,X,X2);x1=Math.max(x1,X,X2);z0=Math.min(z0,Z,Z2);z1=Math.max(z1,Z,Z2)}}
        if(i>st)L.push({st,en:i,z:l[0]/100,f:l[2]/1e4,n:l[3]})}
      return{t:P.t||1,tm:Array.isArray(P.tm)&&P.tm.length===P.n+1?P.tm:null,total:P.n,n:i,g,cum,L,cols,cx:(x0+x1)/2,cz:(z0+z1)/2,w:Math.max(x1-x0,z1-z0),top:L.length?L[L.length-1].z:1}}).filter(P=>P.L.length);
    if(!plates.length){D=null;return}
    const sum=plates.reduce((a,P)=>a+P.t,0);let a=0;for(const P of plates){P.a=a/sum;a+=P.t;P.b=a/sum}
    dirty=true;force=true;ang=plates[0].top<plates[0].w*.25?.16:.34;home=ang;sw=0;aim(true);
  }
  const at=q=>{const i=Math.max(0,plates.findIndex(P=>q<P.b)),k=q>=1?plates.length-1:i,P=plates[k],u=Math.min(1,Math.max(0,(q-P.a)/(P.b-P.a)));let j=P.L.length-1;while(j>0&&P.L[j].f>u)j--;const l=P.L[j],to=P.L[j+1]?P.L[j+1].f:1;return{k,P,j,l,r:u<l.f?0:Math.min(1,(u-l.f)/Math.max(1e-6,to-l.f)),pre:u<P.L[0].f}};
  function aim(now){
    const P=plates[Math.max(0,act)]||plates[0];if(!P)return;const flat=P.top<P.w*.25,s=Math.max(P.w,P.top,42);for(const o of front)o.visible=!near;const asp=cam.aspect||1,k=asp<1?1/Math.max(.55,asp):1;
    const to=near?V(P.cx*.7,flat?P.top:Math.max(P.top*.5,12),P.cz*.6):V(0,169,0),d=near?Math.min(900,flat?s*2.05*k+130:s*2.25*k+130):1180*Math.max(1,k*.92);
    if(now){look.copy(to);dist=d}else{look.lerp(to,.06);dist+=(d-dist)*.06}
  }
  let bed0=0;
  function frame(dt){
    if(!D)return;let a,r,done=false;
    if(mode==='loop'){if(play&&!drag2){p+=dt/26;if(p>1.14)p=0}a=at(Math.min(1,p));r=a.r;done=p>=1}
    else if(mode==='done'){a=at(1);r=1;done=true}
    else{if(clock)p=clock();if(p>=1){a=at(1);r=1;done=true}else{if(real(p))return;a=at(p);r=a.r}}
    if(fine)fine.visible=false;
    build(a.k);const P=a.P,c0=P.cum[a.l.st],c=c0+(P.cum[a.l.en]-c0)*r;let lo=a.l.st,hi=a.l.en;while(lo<hi){const m=(lo+hi)>>1;P.cum[m+1]<c?lo=m+1:hi=m}
    const i=Math.min(lo,a.l.en-1),o=i*7,G=P.g,u=Math.min(1,(c-P.cum[i])/Math.max(1e-6,P.cum[i+1]-P.cum[i]));
    mesh.count=done?P.n:a.pre?0:i+(u>.5?1:0);
    let tx=G[o]+(G[o+2]-G[o])*u,tz=G[o+1]+(G[o+3]-G[o+1])*u,ty=a.l.z;if(done){tx=-120;tz=-120;ty=P.top+38}
    const k=Math.min(1,dt*9);hx+=(tx-hx)*k;hz+=(tz-hz)*k;bed0+=(ty-bed0)*(calm||dt>1?1:Math.min(1,dt*6));
    pose(done);
    if(done&&play&&!drag&&!calm){sw+=dt*.45;ang=lim(home+.6*Math.sin(sw))}aim(dt>1);view();onT({p:done?1:mode==='loop'?Math.min(1,p):p,layer:done?P.total:a.pre?0:a.l.n,total:P.total,plate:a.k+1,plates:plates.length});
  }
  function pose(done){
    lift.position.y=bed0;gan.position.z=hz;hd.position.set(hx,.15,hz);hot.intensity=done?0:.5;
    const q=tubeG.attributes.position;for(let n=0;n<25;n++){const t=n/24,s=1-t;q.setXYZ(n,s*s*hx+2*s*t*hx*.6+t*t*130,s*s*97+2*s*t*205+t*t*120,s*s*hz+2*s*t*(hz-60)-t*t*186)}q.needsUpdate=true;
  }
  function view(){
    const Q=plates[Math.max(0,act)],et=near?(Q&&Q.top<Q.w*.25?.92:.36):.24;el+=(et-el)*(calm||force?1:.08);force=false;const e=el;cam.position.set(look.x+Math.sin(ang)*dist*Math.cos(e),look.y+Math.sin(e)*dist,look.z+Math.cos(ang)*dist*Math.cos(e));cam.lookAt(look);
    R.render(S,cam);
  }
  // 真實速度：照完整路徑和每段時間，算出這一秒噴頭該在哪
  let clock=null,src=null,fine=null,fk='',fl=null;
  function clearFine(){if(fine){bed.remove(fine);fine.material.dispose();fine.dispose();fine=null}fk='';fl=null}
  function real(q){
    let k=plates.findIndex(P=>q<P.b);if(k<0)k=plates.length-1;const P=plates[k],tm=P.tm;if(!tm||!src)return false;
    const t=(q-P.a)/(P.b-P.a)*P.t*10;let n=-1,hi=P.total;while(hi-n>1){const m=(n+hi)>>1;tm[m]<=t?n=m:hi=m}
    if(n<0)return false;const L=src(k,n);if(!L)return false;
    build(k);const U=PrintPath.U;
    if(fk!==k+':'+n){
      clearFine();fk=k+':'+n;let kept=0;for(const l of P.L)if(l.n<=n)kept=l.n;const ls=[];for(let i=kept;i<n;i++){const l=src(k,i);if(l)ls.push(l)}ls.push(L);
      let c=0;for(const l of ls)for(const s of l[2])if(s[1]<3)c+=(s.length-5)/2;
      fine=new T.InstancedMesh(geo,new T.MeshStandardMaterial({roughness:.5,envMapIntensity:.5,side:T.DoubleSide}),Math.max(1,c));fine.frustumCulled=false;fine.receiveShadow=big;
      const M4=new T.Matrix4(),Q=new T.Quaternion(),up=V(0,1,0),A=V(0,0,0),B=V(1,1,1);let i=0;const mv=[];let e=0;
      for(const l of ls)for(const s of l[2]){const cur=l===L;let x=s[3],y=s[4],len=0;const m=cur?{k:s[1],t0:e,t1:e+s[2],i0:i,p:[x/U-128,128-y/U],d:[0]}:null;
        for(let j=5;j<s.length;j+=2){const a=x+s[j],b=y+s[j+1],X=x/U-128,Z=128-y/U,dx=s[j]/U,dz=-s[j+1]/U,w=Math.hypot(dx,dz);
          if(s[1]<3){Q.setFromAxisAngle(up,Math.atan2(dx,dz));A.set(X+dx/2,l[0]/100-l[1]/200,Z+dz/2);B.set(.52,l[1]/100*1.1,w+.3);M4.compose(A,Q,B);fine.setMatrixAt(i,M4);fine.setColorAt(i,P.cols[s[0]]||P.cols[0]);i++}
          len+=w;if(m){m.p.push(X+dx,Z+dz);m.d.push(len)}x=a;y=b}
        if(m){mv.push(m);e+=s[2]}}
      bed.add(fine);let base=0;for(const l of P.L)if(l.n<=n)base=l.en;fl={mv,e:Math.max(1,e),z:L[0]/100,base};
    }
    const T1=(t-tm[n])/Math.max(1,tm[n+1]-tm[n])*fl.e;let lo=0,h2=fl.mv.length-1;while(lo<h2){const m=(lo+h2)>>1;fl.mv[m].t1<T1?lo=m+1:h2=m}
    const m=fl.mv[lo];let x=hx,z=hz,cnt=fine.count;
    if(m){const D2=m.d,s=Math.min(1,Math.max(0,(T1-m.t0)/Math.max(1,m.t1-m.t0)))*D2[D2.length-1];let i=1;while(i<D2.length-1&&D2[i]<s)i++;
      if(D2.length<2){x=m.p[0];z=m.p[1]}else{const u=Math.min(1,Math.max(0,(s-D2[i-1])/Math.max(1e-6,D2[i]-D2[i-1])));x=m.p[2*i-2]+(m.p[2*i]-m.p[2*i-2])*u;z=m.p[2*i-1]+(m.p[2*i+1]-m.p[2*i-1])*u}
      cnt=m.i0+(m.k<3?i-1+(s>=D2[D2.length-1]?1:0):0)}
    mesh.count=fl.base;fine.visible=true;fine.count=cnt;hx=x;hz=z;bed0=fl.z;pose(false);aim(false);view();
    onT({p:q,layer:n+1,total:P.total,plate:k+1,plates:plates.length,real:true,sec:(tm[n+1]-tm[n])/10});return true;
  }
  let drag2=false,force=true;
  const size=()=>{const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;R.setPixelRatio(Math.min(devicePixelRatio||1,big?2:1.6));R.setSize(w,h,false);cam.aspect=w/h;const lift=h<700?-.02:0;cam.setViewOffset(w,h,big?-w*.05:0,h*lift,w,h);cam.updateProjectionMatrix();dirty=true;if(D)aim(true)};
  const ro=new ResizeObserver(size);ro.observe(cv);size();
  const io=new IntersectionObserver(e=>{vis=e[0].isIntersecting});io.observe(cv);
  cv.onpointerdown=e=>{drag={x:e.clientX,a:ang};cv.setPointerCapture(e.pointerId)};cv.onpointermove=e=>{if(drag){home=ang=lim(drag.a-(e.clientX-drag.x)*.008);sw=0;dirty=true}};cv.onpointerup=cv.onpointercancel=()=>drag=null;
  const api={auto:true,load,frame,
    set(o){if('mode'in o)mode=o.mode;if('clock'in o)clock=o.clock;if('src'in o)src=o.src;if('p'in o)p=o.p;if('play'in o)play=o.play;if('near'in o){near=o.near;if(!near)ang=Math.max(-.5,Math.min(.5,Math.atan2(Math.sin(ang),Math.cos(ang))));if(calm)aim(true)}if('hold'in o)drag2=o.hold;dirty=true},
    get p(){return Math.min(1,p)},get play(){return play},get near(){return near},get mode(){return mode},onTick(f){onT=f}};
  const tick=t=>{if(calm&&mode==='live'&&t-last<2000){requestAnimationFrame(tick);return}const dt=Math.min(.1,(t-last)/1000||0);last=t;if(api.auto&&vis&&!document.hidden&&(dirty||play||mode==='live'||drag||drag2)){dirty=false;frame(dt)}requestAnimationFrame(tick)};requestAnimationFrame(tick);
  return api;
})();
