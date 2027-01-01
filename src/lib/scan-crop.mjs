// Crop coordinates are normalized to the EXIF-corrected image.
// Ordered clockwise: top-left, top-right, bottom-right, bottom-left.
export const fullCorners = () => [[0,0],[1,0],[1,1],[0,1]];
export function validCorners(points) {
  if (!Array.isArray(points) || points.length !== 4 || points.some(p =>
    !Array.isArray(p) || p.length !== 2 || p.some(v => !Number.isFinite(v) || v < 0 || v > 1))) return false;
  let twiceArea = 0;
  for (let i=0;i<4;i++) {
    const a=points[i], b=points[(i+1)%4], c=points[(i+2)%4];
    if ((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]) < .00009) return false;
    twiceArea += a[0]*b[1]-a[1]*b[0];
  }
  return twiceArea > .0018;
}
function quantile(hist, n, p) {
  let count=0;
  for(let i=0;i<256;i++) { count+=hist[i]; if(count>=n*p) return i; }
  return 255;
}

const clamp = (value, lo=0, hi=1) => Math.max(lo,Math.min(hi,value));
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const polygonArea = p => Math.abs(p.reduce((sum,v,i)=>sum+v[0]*p[(i+1)%p.length][1]-v[1]*p[(i+1)%p.length][0],0))/2;

function hull(points) {
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const lower=[],upper=[];
  for(const p of points) {
    while(lower.length>1&&cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();
    lower.push(p);
  }
  for(let i=points.length-1;i>=0;i--){
    const p=points[i];
    while(upper.length>1&&cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();
    upper.push(p);
  }
  lower.pop();upper.pop();return lower.concat(upper);
}
function quadrilateral(poly,width,height) {
  if(poly.length<4)return null;
  const area=polygonArea(poly);
  const points=poly.slice();
  while(points.length>4){
    let loss=Infinity,index=0;
    for(let i=0;i<points.length;i++){
      const v=Math.abs(cross(points[(i+points.length-1)%points.length],points[i],points[(i+1)%points.length]));
      if(v<loss){loss=v;index=i;}
    }
    points.splice(index,1);
  }
  if(polygonArea(points)<area*.82)return null;
  const normalized=points.map(([x,y])=>[x/(width-1),y/(height-1)]);
  let first=0;
  for(let i=1;i<4;i++)if(normalized[i][0]+normalized[i][1]<normalized[first][0]+normalized[first][1])first=i;
  const ordered=normalized.slice(first).concat(normalized.slice(0,first));
  return validCorners(ordered)?ordered:null;
}

function components(mask,w,h,minFraction=.025) {
  const n=w*h,seen=new Uint8Array(n),queue=new Int32Array(n),out=[];
  for(let start=0;start<n;start++){
    if(seen[start]||!mask[start])continue;
    let head=0,tail=1;seen[start]=1;queue[0]=start;
    while(head<tail){
      const i=queue[head++],x=i%w,y=Math.floor(i/w);
      const add=k=>{if(!seen[k]&&mask[k]){seen[k]=1;queue[tail++]=k;}};
      if(x>0)add(i-1);if(x<w-1)add(i+1);if(y>0)add(i-w);if(y<h-1)add(i+w);
    }
    if(tail<n*minFraction||tail>n*.96)continue;
    const mins=new Int32Array(h).fill(w),maxs=new Int32Array(h).fill(-1);
    for(let j=0;j<tail;j++){
      const i=queue[j],x=i%w,y=Math.floor(i/w);
      mins[y]=Math.min(mins[y],x);maxs[y]=Math.max(maxs[y],x);
    }
    const pts=[];
    for(let y=0;y<h;y++)if(maxs[y]>=0){
      pts.push([mins[y],y]);if(maxs[y]!==mins[y])pts.push([maxs[y],y]);
    }
    out.push({size:tail,points:hull(pts)});
  }
  return out.sort((a,b)=>b.size-a.size).slice(0,5);
}

// Compare pixels just inside and outside each candidate border. Color differences
// count too, so equal-luminance paper on a colorful desk can still be detected.
function boundarySupport(rgba,w,h,p) {
  const radius=Math.max(3,Math.min(w,h)*.014);
  const distance=(a,b)=>Math.sqrt(((rgba[a]-rgba[b])**2+(rgba[a+1]-rgba[b+1])**2+(rgba[a+2]-rgba[b+2])**2)/3);
  const index=(x,y)=>(Math.round(clamp(y,0,h-1))*w+Math.round(clamp(x,0,w-1)))*4;
  const sides=[];
  for(let j=0;j<4;j++){
    const a=p[j],b=p[(j+1)%4], ax=a[0]*(w-1),ay=a[1]*(h-1),dx=(b[0]-a[0])*(w-1),dy=(b[1]-a[1])*(h-1),len=Math.hypot(dx,dy);
    const nx=-dy/len,ny=dx/len;
    let supported=0,available=0;
    for(let k=1;k<=16;k++){
      const t=k/17,x=ax+dx*t,y=ay+dy*t,ox=x-nx*radius,oy=y-ny*radius;
      if(ox<0||ox>w-1||oy<0||oy>h-1)continue;
      available++;
      if(distance(index(x+nx*radius,y+ny*radius),index(ox,oy))>=22)supported++;
    }
    sides.push(available>=5?supported/available:null);
  }
  const usable=sides.filter(v=>v!==null);
  return {sides:usable.length,good:usable.filter(v=>v>=.38).length,mean:usable.length?usable.reduce((a,b)=>a+b,0)/usable.length:0};
}

// Multiple luminance and RGB-background masks, ranked by four-sided shape,
// foreground coverage and visible edge evidence. Uncertain photos stay intact.
export function detectDocumentDetailed(rgba,width,height) {
  if(width<12||height<12||rgba.length!==width*height*4)return null;
  const w=width,h=height,n=w*h,gray=new Uint8Array(n),rgb=[new Uint8Array(n),new Uint8Array(n),new Uint8Array(n)];
  const all=new Uint32Array(256),border=[0,1,2,3].map(()=>new Uint32Array(256));
  let borderN=0;
  const band=Math.max(1,Math.floor(Math.min(w,h)*.045));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,k=i*4,alpha=rgba[k+3]/255;
    for(let c=0;c<3;c++)rgb[c][i]=Math.round(rgba[k+c]*alpha+255*(1-alpha));
    const v=gray[i]=Math.round(.299*rgb[0][i]+.587*rgb[1][i]+.114*rgb[2][i]);all[v]++;
    if(x<band||x>=w-band||y<band||y>=h-band){
      borderN++;border[0][v]++;for(let c=0;c<3;c++)border[c+1][rgb[c][i]]++;
    }
  }
  const bg=quantile(border[0],borderN,.5),bright=quantile(all,n,.95),dark=quantile(all,n,.05);
  const masks=[],build=(arr,test)=>Uint8Array.from(arr,v=>test(v)?1:0);
  for(const [ext,direction] of [[bright,1],[dark,-1]]){
    if(Math.abs(ext-bg)<22)continue;
    for(const f of [.35,.55,.72]){
      const t=bg+(ext-bg)*f;
      masks.push({mask:build(gray,v=>direction*(v-t)>=0),method:direction===1?"Light paper":"Dark paper"});
    }
  }
  const bgRGB=border.slice(1).map(hist=>quantile(hist,borderN,.5));
  const differences=new Uint8Array(n),diffHist=new Uint32Array(256),bHist=new Uint32Array(256);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    const d=differences[i]=Math.round(Math.sqrt(rgb.reduce((sum,a,c)=>sum+(a[i]-bgRGB[c])**2,0)/3));diffHist[d]++;
    if(x<band||x>=w-band||y<band||y>=h-band)bHist[d]++;
  }
  const noise=quantile(bHist,borderN,.8),far=quantile(diffHist,n,.95);
  if(far>=22&&far-noise>=15)for(const t of [Math.max(19,noise+8,far*.38),Math.max(22,noise+12,far*.60)])
    masks.push({mask:build(differences,v=>v>=t),method:"Color contrast"});
  let best=null;
  for(const {mask,method} of masks){
    for(const component of components(mask,w,h)){
      const points=quadrilateral(component.points,w,h);
      if(!points)continue;
      const area=polygonArea(points),fill=component.size/(area*n);
      if(area<.035||area>.94||fill<.53||fill>1.17)continue;
      const edge=boundarySupport(rgba,w,h,points);
      if(edge.sides<3||edge.good<3||edge.mean<.46)continue;
      const score=edge.mean*.58+Math.min(fill,1)*.20+Math.sqrt(area)*.22;
      if(!best||score>best.score)best={points,method,score};
    }
  }
  // Edge-connected fallback: a different cue for unevenly lit paper, where
  // threshold masks may split the document into multiple brightness regions.
  if(!best||best.score<.77){
    const edges=new Uint8Array(n),dilated=new Uint8Array(n);
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x;
      let dx=0,dy=0;
      for(const channel of rgb){dx+=(channel[i+1]-channel[i-1])**2;dy+=(channel[i+w]-channel[i-w])**2;}
      if(Math.sqrt(Math.max(dx,dy)/3)>28)edges[i]=1;
    }
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++)if(edges[y*w+x]){
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)dilated[(y+dy)*w+x+dx]=1;
    }
    for(const component of components(dilated,w,h,.003)){
      const points=quadrilateral(component.points,w,h);
      if(!points)continue;
      const area=polygonArea(points);if(area<.10||area>.91)continue;
      const edge=boundarySupport(rgba,w,h,points);
      if(edge.sides<3||edge.good<3||edge.mean<.57)continue;
      const score=edge.mean*.68+Math.sqrt(area)*.27;
      if(!best||score>best.score)best={points,method:"Document outline",score};
    }
  }
  if(!best)return null;
  const cx=best.points.reduce((s,p)=>s+p[0],0)/4,cy=best.points.reduce((s,p)=>s+p[1],0)/4;
  const corners=best.points.map(([x,y])=>[clamp(cx+(x-cx)*1.012),clamp(cy+(y-cy)*1.012)]);
  return validCorners(corners)?{corners,method:best.method,confidence:best.score>=.80?"high":"moderate"}:null;
}
export function detectDocument(rgba,w,h){return detectDocumentDetailed(rgba,w,h)?.corners??null;}
export function detectOnBitmapDetailed(bitmap) {
  const scale=Math.min(1,520/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const result=detectDocumentDetailed(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
  canvas.width=canvas.height=1;return result;
}
export function detectOnBitmap(bitmap){return detectOnBitmapDetailed(bitmap)?.corners??null;}

export function rectangleCorners(points=fullCorners()){
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys),r=Math.max(...xs),b=Math.max(...ys);
  return [[x,y],[r,y],[r,b],[x,b]];
}
export function aspectCorners(ratio,width,height,points=fullCorners()){
  if(!(ratio>0))return rectangleCorners(points);
  const [[l,t],,[r,b]]=rectangleCorners(points);
  // Expand the selection to fit where possible, retaining its center.
  const normalized=ratio*height/width,cx=(l+r)/2,cy=(t+b)/2;
  let w=Math.max(r-l,(b-t)*normalized),h=w/normalized;
  const scale=Math.min(1,1/w,1/h);w*=scale;h*=scale;
  const x=clamp(cx-w/2,0,1-w),y=clamp(cy-h/2,0,1-h);
  return [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
}
export function translateCorners(points,dx,dy){
  const [[l,t],,[r,b]]=rectangleCorners(points);
  dx=clamp(dx,-l,1-r);dy=clamp(dy,-t,1-b);
  return points.map(([x,y])=>[clamp(x+dx),clamp(y+dy)]);
}
export function adjustCorners(points,kind,index,dx,dy,rectangular=false){
  if(kind==="move")return translateCorners(points,dx,dy);
  let out=points.map(p=>p.slice());
  const next=(i)=>[clamp(points[i][0]+dx),clamp(points[i][1]+dy)];
  if(rectangular){
    const [[l,t],,[r,b]]=rectangleCorners(points);
    let x=l,y=t,right=r,bottom=b;
    if(kind==="corner"){
      if(index===0||index===3)x=clamp(l+dx,0,1);
      else right=clamp(r+dx,0,1);
      if(index===0||index===1)y=clamp(t+dy,0,1);
      else bottom=clamp(b+dy,0,1);
    }else{
      if(index===0)y=clamp(t+dy,0,1);if(index===1)right=clamp(r+dx,0,1);
      if(index===2)bottom=clamp(b+dy,0,1);if(index===3)x=clamp(l+dx,0,1);
    }
    if(right-x<.009||bottom-y<.009)return points;
    out=[[x,y],[right,y],[right,bottom],[x,bottom]];
  }else if(kind==="corner")out[index]=next(index);
  else if(kind==="edge"){
    const j=(index+1)%4, a=points[index],b=points[j],
      vx=b[0]-a[0],vy=b[1]-a[1],len=Math.hypot(vx,vy),nx=-vy/len,ny=vx/len,
      normal=dx*nx+dy*ny;
    dx=normal*nx;dy=normal*ny;
    out[index]=next(index);out[j]=next(j);
  }
  return validCorners(out)?out:points;
}
// Map a unit square onto the selected quadrilateral with a projective transform.
export function projectiveMap(points) {
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=points;
  const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3;
  const dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<1e-10) throw new Error("Crop corners are too close together.");
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  const a=x1-x0+g*x1,b=x3-x0+h*x3,c=x0,d=y1-y0+g*y1,e=y3-y0+h*y3,f=y0;
  return (u,v)=>{const z=g*u+h*v+1;return [(a*u+b*v+c)/z,(d*u+e*v+f)/z];};
}
export function warpPixels(source, sw, sh, corners, dw, dh) {
  const map=projectiveMap(corners), out=new Uint8ClampedArray(dw*dh*4);
  for(let y=0;y<dh;y++) for(let x=0;x<dw;x++) {
    const [u,v]=map(x/Math.max(1,dw-1),y/Math.max(1,dh-1));
    const sx=Math.max(0,Math.min(sw-1,u*(sw-1))),sy=Math.max(0,Math.min(sh-1,v*(sh-1)));
    const ix=Math.floor(sx),iy=Math.floor(sy),nx=Math.min(sw-1,ix+1),ny=Math.min(sh-1,iy+1),fx=sx-ix,fy=sy-iy;
    const a=(iy*sw+ix)*4,b=(iy*sw+nx)*4,c=(ny*sw+ix)*4,d=(ny*sw+nx)*4,k=(y*dw+x)*4;
    for(let j=0;j<4;j++) out[k+j]=(1-fy)*((1-fx)*source[a+j]+fx*source[b+j])+fy*((1-fx)*source[c+j]+fx*source[d+j]);
  }
  return out;
}
export function cropBitmap(bitmap, corners, maxDimension = 4096) {
  if(!validCorners(corners)) throw new Error("Adjust the four crop corners so they do not cross.");
  const dist=(a,b)=>Math.hypot((a[0]-b[0])*bitmap.width,(a[1]-b[1])*bitmap.height);
  let w=Math.max(dist(corners[0],corners[1]),dist(corners[3],corners[2]));
  let h=Math.max(dist(corners[0],corners[3]),dist(corners[1],corners[2]));
  const scale=Math.min(1,Math.sqrt(12000000/(w*h)),maxDimension/Math.max(w,h));
  w=Math.max(2,Math.round(w*scale));h=Math.max(2,Math.round(h*scale));
  const source=document.createElement("canvas");
  const s=Math.min(1,Math.sqrt(16000000/(bitmap.width*bitmap.height)),5000/Math.max(bitmap.width,bitmap.height));
  source.width=Math.max(2,Math.round(bitmap.width*s));source.height=Math.max(2,Math.round(bitmap.height*s));
  const ctx=source.getContext("2d",{willReadFrequently:true});
  ctx.fillStyle="#fff";ctx.fillRect(0,0,source.width,source.height);ctx.drawImage(bitmap,0,0,source.width,source.height);
  const pixels=warpPixels(ctx.getImageData(0,0,source.width,source.height).data,source.width,source.height,corners,w,h);
  const canvas=document.createElement("canvas");
  canvas.width=w;canvas.height=h;
  const output=canvas.getContext("2d");output.putImageData(new ImageData(pixels,w,h),0,0);
  source.width=source.height=1;
  return canvas;
}
