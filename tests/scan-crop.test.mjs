import assert from "node:assert/strict";
import { detectDocument, validCorners, fullCorners, projectiveMap, warpPixels } from "../src/lib/scan-crop.mjs";
const w=200,h=160;
function image(paper, bg=36, fg=235) {
  const bytes=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const v=paper(x,y)?fg:bg,k=(y*w+x)*4;
    bytes.set([v,v,v,255],k);
  }
  return bytes;
}
const rect=detectDocument(image((x,y)=>x>=30&&x<=170&&y>=20&&y<=140),w,h);
assert.ok(validCorners(rect));
assert.ok(Math.abs(rect[0][0]-30/(w-1))<.025);
assert.ok(Math.abs(rect[2][1]-140/(h-1))<.025);
const quad=[[40,25],[165,15],[177,133],[25,142]];
const inside=(x,y)=>quad.every((a,i)=>{const b=quad[(i+1)%4];return (b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0])>=0;});
const skew=detectDocument(image(inside),w,h);
assert.ok(validCorners(skew));
quad.forEach((p,i)=>{assert.ok(Math.abs(skew[i][0]-p[0]/(w-1))<.04);assert.ok(Math.abs(skew[i][1]-p[1]/(h-1))<.04);});
assert.equal(detectDocument(image(()=>true),w,h),null);
assert.equal(detectDocument(image(inside,200,215),w,h),null);
assert.equal(detectDocument(image((x,y)=>x<15&&y<15),w,h),null);
assert.equal(validCorners([[0,0],[1,1],[1,0],[0,1]]),false);
assert.equal(validCorners(fullCorners()),true);
const map=projectiveMap(skew);
fullCorners().forEach(([u,v],i)=>map(u,v).forEach((n,j)=>assert.ok(Math.abs(n-skew[i][j])<1e-8)));
const src=Uint8ClampedArray.from([255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255]);
assert.deepEqual(warpPixels(src,2,2,fullCorners(),2,2),src);
const cropped=warpPixels(image(inside),w,h,skew,100,100);
assert.ok(cropped[(50*100+50)*4]>220);
console.log("PASS: rectangular and skewed document detection, safe fallback, valid corners, perspective mapping and crop pixels.");
