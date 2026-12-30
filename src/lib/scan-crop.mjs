// Crop coordinates are normalized to the EXIF-corrected image.
// Ordered clockwise: top-left, top-right, bottom-right, bottom-left.
export const fullCorners = () => [[0,0],[1,0],[1,1],[0,1]];
export function validCorners(points) {
  if (!Array.isArray(points) || points.length !== 4 || points.some(p =>
    !Array.isArray(p) || p.length !== 2 || p.some(v => !Number.isFinite(v) || v < 0 || v > 1))) return false;
  let twiceArea = 0;
  for (let i=0;i<4;i++) {
    const a=points[i], b=points[(i+1)%4], c=points[(i+2)%4];
    if ((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]) < .0005) return false;
    twiceArea += a[0]*b[1]-a[1]*b[0];
  }
  return twiceArea > .04;
}
function quantile(hist, n, p) {
  let count=0;
  for(let i=0;i<256;i++) { count+=hist[i]; if(count>=n*p) return i; }
  return 255;
}

// Conservative bright-paper detector. Low contrast or unreliable shapes
// return null, leaving the whole image available rather than guessing a crop.
export function detectDocument(rgba, width, height) {
  if (width<12 || height<12 || rgba.length!==width*height*4) return null;
  const n=width*height, gray=new Uint8Array(n), all=new Uint32Array(256), border=new Uint32Array(256);
  let borderN=0;
  const band=Math.max(1,Math.floor(Math.min(width,height)*.05));
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=y*width+x, k=i*4;
    const v=Math.round((.299*rgba[k]+.587*rgba[k+1]+.114*rgba[k+2])*(rgba[k+3]/255)+255*(1-rgba[k+3]/255));
    gray[i]=v; all[v]++;
    if(x<band || x>=width-band || y<band || y>=height-band) { border[v]++; borderN++; }
  }
  const bg=quantile(border,borderN,.65), light=quantile(all,n,.85);
  if(light-bg<28 || light<115) return null;
  const threshold=Math.round(bg+(light-bg)*.55), seen=new Uint8Array(n), queue=new Int32Array(n);
  let best=null;
  for(let start=0;start<n;start++) {
    if(seen[start] || gray[start]<threshold) continue;
    let head=0, tail=1; queue[0]=start; seen[start]=1;
    const ext=[Infinity,-Infinity,-Infinity,Infinity], points=[null,null,null,null];
    let minX=width,minY=height,maxX=0,maxY=0;
    while(head<tail) {
      const i=queue[head++], x=i%width,y=Math.floor(i/width);
      minX=Math.min(minX,x); minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
      const u=x/(width-1),v=y/(height-1), scores=[u+v,u-v,u+v,u-v];
      for(let j=0;j<4;j++) if((j===0||j===3)?scores[j]<ext[j]:scores[j]>ext[j]) {
        ext[j]=scores[j];points[j]=[u,v];
      }
      const add=k=>{if(!seen[k]&&gray[k]>=threshold){seen[k]=1;queue[tail++]=k;}};
      if(x>0)add(i-1);if(x<width-1)add(i+1);if(y>0)add(i-width);if(y<height-1)add(i+width);
    }
    if(!best || tail>best.size) best={size:tail,points,minX,minY,maxX,maxY};
  }
  if(!best || best.size<n*.14 || !validCorners(best.points)) return null;
  const {points,size,minX,minY,maxX,maxY}=best;
  const bbox=(maxX-minX+1)*(maxY-minY+1);
  if(size/bbox<.45 || bbox>n*.97) return null;
  const area=Math.abs(points.reduce((sum,p,i)=>sum+p[0]*points[(i+1)%4][1]-p[1]*points[(i+1)%4][0],0))/2;
  if(size/n<area*.52 || area<.13 || area>.94) return null;
  // Add a small safety margin around detected paper edges.
  const cx=points.reduce((s,p)=>s+p[0],0)/4, cy=points.reduce((s,p)=>s+p[1],0)/4;
  const padded=points.map(([x,y])=>[Math.max(0,Math.min(1,cx+(x-cx)*1.025)),Math.max(0,Math.min(1,cy+(y-cy)*1.025))]);
  return validCorners(padded)?padded:null;
}

export function detectOnBitmap(bitmap) {
  const scale=Math.min(1,420/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return detectDocument(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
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
export function cropBitmap(bitmap, corners) {
  if(!validCorners(corners)) throw new Error("Adjust the four crop corners so they do not cross.");
  const dist=(a,b)=>Math.hypot((a[0]-b[0])*bitmap.width,(a[1]-b[1])*bitmap.height);
  let w=Math.max(dist(corners[0],corners[1]),dist(corners[3],corners[2]));
  let h=Math.max(dist(corners[0],corners[3]),dist(corners[1],corners[2]));
  const scale=Math.min(1,Math.sqrt(12000000/(w*h)),4096/Math.max(w,h));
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
