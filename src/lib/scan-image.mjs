import { cropBitmap, detectOnBitmapDetailed, fullCorners } from "./scan-crop.mjs";

export async function openScanBitmap(file){
  let bitmap;
  try {
    bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});
    if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>64000000||Math.max(bitmap.width,bitmap.height)>16384){
      bitmap.close();throw new Error("Photo is too large. Use an image under 64 megapixels.");
    }
    return bitmap;
  } catch(error){
    if(bitmap)throw error;
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error("Cannot open this photo. Try JPG, PNG or WebP."));image.src=url;});
      if(!image.naturalWidth||image.naturalWidth*image.naturalHeight>64000000||Math.max(image.naturalWidth,image.naturalHeight)>16384)
        throw new Error("Photo is too large. Use an image under 64 megapixels.");
      return image;
    }finally{URL.revokeObjectURL(url);}
  }
}
const clamp=(n,lo=0,hi=255)=>Math.max(lo,Math.min(hi,n));
const luma=(d,i)=>.299*d[i]+.587*d[i+1]+.114*d[i+2];
export const SCAN_DEFAULTS={filter:"auto",rotate:"0",straighten:0,crop:0,brightness:0,contrast:0,sharpness:0,shadow:false};
export const SCAN_FILTERS=[["auto","Auto enhance"],["clean","Clean document"],["color","Original color"],["gray","Grayscale"],["bw","Black & white"],["adaptive","Adaptive B&W"]];

// A locally estimated bright-paper background compensates for gradual shadows
// instead of forcing every page to use one global threshold.
export function normalizeBackground(data,w,h,strength=1){
  const cell=Math.max(24,Math.round(Math.min(w,h)/12)),cols=Math.ceil(w/cell),rows=Math.ceil(h/cell),bg=new Float32Array(cols*rows);
  for(let gy=0;gy<rows;gy++)for(let gx=0;gx<cols;gx++){
    const hist=new Uint32Array(256);
    const x0=Math.max(0,(gx-1)*cell),x1=Math.min(w,(gx+2)*cell),y0=Math.max(0,(gy-1)*cell),y1=Math.min(h,(gy+2)*cell);
    const step=Math.max(1,Math.floor(cell/18));let count=0;
    for(let y=y0;y<y1;y+=step)for(let x=x0;x<x1;x+=step){hist[Math.round(luma(data,(y*w+x)*4))]++;count++;}
    let sum=0,v=255;
    for(let i=0;i<256;i++){sum+=hist[i];if(sum>=count*.82){v=i;break;}}
    bg[gy*cols+gx]=Math.max(75,v);
  }
  for(let y=0;y<h;y++){
    const sy=clamp(y/cell-.5,0,rows-1),iy=Math.floor(sy),ny=Math.min(rows-1,iy+1),fy=sy-iy;
    for(let x=0;x<w;x++){
      const sx=clamp(x/cell-.5,0,cols-1),ix=Math.floor(sx),nx=Math.min(cols-1,ix+1),fx=sx-ix;
      const b=(1-fy)*((1-fx)*bg[iy*cols+ix]+fx*bg[iy*cols+nx])+fy*((1-fx)*bg[ny*cols+ix]+fx*bg[ny*cols+nx]);
      const factor=1+(Math.min(2.8,245/b)-1)*strength,i=(y*w+x)*4;
      for(let c=0;c<3;c++)data[i+c]=clamp(data[i+c]*factor);
    }
  }
  return data;
}

export function enhanceScanPixels(data,w,h,options={},legacyEnhance=()=>{}){
  const {filter,shadow,brightness,contrast,sharpness}={...SCAN_DEFAULTS,...options};
  if(shadow||filter==="clean"||filter==="adaptive")normalizeBackground(data,w,h,1);
  if(filter==="adaptive"){
    for(let i=0;i<data.length;i+=4){const v=luma(data,i)>=200?255:0;data[i]=data[i+1]=data[i+2]=v;}
  }else if(filter==="clean"){
    // Gentle white-point cleanup without making text/fine lines binary.
    for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++)data[i+c]=clamp((data[i+c]-10)*255/230);
  }else if(filter!=="color")legacyEnhance(data,filter);
  const lift=Number(brightness)*1.8||0,factor=1+Number(contrast)/100;
  if(lift||Number(contrast))for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++)data[i+c]=clamp((data[i+c]-128)*factor+128+lift);
  if(Number(sharpness)>0&&w>2&&h>2){
    const original=new Uint8ClampedArray(data),amount=Number(sharpness)/100*.65;
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=(y*w+x)*4;
      for(let c=0;c<3;c++){
        const k=i+c,v=original[k],avg=(original[k-4]+original[k+4]+original[k-w*4]+original[k+w*4])/4;
        data[k]=clamp(v+(v-avg)*amount);
      }
    }
  }
  return data;
}
export function rotationDimensions(w,h,degrees,maxDimension=4096){
  const angle=degrees*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
  const width=w*c+h*s,height=w*s+h*c;
  const scale=Math.min(1,maxDimension/Math.max(width,height),Math.sqrt(12000000/(width*height)));
  return {width:Math.max(1,Math.ceil(width*scale-1e-8)),height:Math.max(1,Math.ceil(height*scale-1e-8)),scale,angle};
}

export function renderScanCanvas(bitmap,options={},legacyEnhance=()=>{}){
  const config={...SCAN_DEFAULTS,...options},limit=Number(config.maxDimension)||4096;
  const corners=config.corners||(config.autoCrop?detectOnBitmapDetailed(bitmap)?.corners:null)||fullCorners();
  const full=corners.every((p,i)=>p.every((v,j)=>v===fullCorners()[i][j]));
  const source=full?bitmap:cropBitmap(bitmap,corners,limit);
  try{
    const trim=clamp(Number(config.crop)||0,0,20)/100;
    const x=Math.floor(source.width*trim),y=Math.floor(source.height*trim),w=source.width-x*2,h=source.height-y*2;
    const {width,height,angle,scale}=rotationDimensions(w,h,Number(config.rotate)+Number(config.straighten),limit);
    const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);
    ctx.translate(width/2,height/2);ctx.rotate(angle);
    ctx.drawImage(source,x,y,w,h,-w*scale/2,-h*scale/2,w*scale,h*scale);
    const pixels=ctx.getImageData(0,0,width,height);
    enhanceScanPixels(pixels.data,width,height,config,legacyEnhance);
    ctx.putImageData(pixels,0,0);
    return canvas;
  }finally{if(source!==bitmap)source.width=source.height=1;}
}

export async function encodeScanCanvas(canvas,format="png",quality=.92){
  const mime=format==="jpeg"?"image/jpeg":"image/png";
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Unable to encode scan.")),mime,quality));
  return {bytes:new Uint8Array(await blob.arrayBuffer()),type:blob.type,format:blob.type==="image/jpeg"?"jpeg":"png",width:canvas.width,height:canvas.height};
}
