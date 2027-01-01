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

// Advanced scan regression cases.
const darkPage=detectDocument(image(inside,235,65),w,h);
assert.ok(validCorners(darkPage),"dark paper on light surface");
quad.forEach((p,i)=>assert.ok(Math.abs(darkPage[i][0]-p[0]/(w-1))<.04));
const colored=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  // Similar luminance but very different color.
  colored.set(inside(x,y)?[34,155,213,255]:[183,93,116,255],(y*w+x)*4);
}
assert.ok(validCorners(detectDocument(colored,w,h)),"color contrast detection");
const small=detectDocument(image((x,y)=>x>=85&&x<=143&&y>=63&&y<=102),w,h);
assert.ok(validCorners(small),"small receipt/card detection");
const { rectangleCorners, aspectCorners, translateCorners, adjustCorners }=await import("../src/lib/scan-crop.mjs");
const rectMode=rectangleCorners(skew);
assert.equal(rectMode[0][0],rectMode[3][0]);
assert.equal(rectMode[0][1],rectMode[1][1]);
const square=aspectCorners(1,200,160,skew);
assert.ok(validCorners(square));
assert.ok(Math.abs((square[1][0]-square[0][0])*200-(square[3][1]-square[0][1])*160)<1e-6);
const moved=translateCorners(rectMode,2,-2);assert.ok(validCorners(moved));assert.ok(moved.every(p=>p.every(v=>v>=0&&v<=1)));
const edge=adjustCorners(rectMode,"edge",0,0,.05,true);
assert.ok(validCorners(edge));assert.equal(edge[0][1],edge[1][1]);assert.ok(edge[0][1]>rectMode[0][1]);
const corner=adjustCorners(rectMode,"corner",0,.03,.04,true);
assert.ok(validCorners(corner));assert.equal(corner[0][0],corner[3][0]);assert.equal(corner[0][1],corner[1][1]);
assert.deepEqual(adjustCorners(fullCorners(),"corner",0,.99,.99,false),fullCorners(),"reject crossing corners");
const {normalizeBackground,enhanceScanPixels,rotationDimensions}=await import("../src/lib/scan-image.mjs");
const shaded=new Uint8ClampedArray(120*80*4);
for(let y=0;y<80;y++)for(let x=0;x<120;x++){
 const v=y%14===2?25:Math.round(110+x*1.1);shaded.set([v,v,v,255],(y*120+x)*4);
}
normalizeBackground(shaded,120,80);
assert.ok(shaded[(30*120+10)*4]<110,"dark text preserved");
assert.ok(shaded[(31*120+10)*4]>170,"shadow reduced");
const pixels=new Uint8ClampedArray([30,30,30,255,200,200,200,255]);
enhanceScanPixels(pixels,2,1,{filter:"color",brightness:10});assert.ok(pixels[0]>30&&pixels[4]>200);
assert.deepEqual(rotationDimensions(800,1000,90),{width:1000,height:800,scale:1,angle:Math.PI/2});
const fine=rotationDimensions(800,1000,8);assert.ok(fine.width>800&&fine.height>1000,"fine rotation keeps full crop");
assert.ok(rotationDimensions(9000,7000,0,1600).width<=1600,"resolution limit");
console.log("PASS: dark and colored paper, small receipt, rectangle and aspect presets, crop movement, shadow removal, adjustments, and rotation bounds.");
