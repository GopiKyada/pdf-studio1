import { useEffect, useRef, useState } from "react";
import { decodeImage } from "../lib/pdf-tools.mjs";
import { detectOnBitmap, fullCorners, validCorners } from "../lib/scan-crop.mjs";

const names=["Top left","Top right","Bottom right","Bottom left"];
export default function ScanCropEditor({file, corners, autoCrop, onChange, disabled}) {
  const [image,setImage]=useState(null);
  const [error,setError]=useState("");
  const stage=useRef(null);
  useEffect(()=>{
    let active=true, url=null;
    setImage(null);setError("");
    (async()=>{
      let bitmap;
      try {
        const decoded=await decodeImage(file);
        bitmap=await createImageBitmap(new Blob([decoded.bytes],{type:"image/png"}));
        const detected=detectOnBitmap(bitmap);
        const canvas=document.createElement("canvas");
        const scale=Math.min(1,1000/Math.max(bitmap.width,bitmap.height));
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Cannot preview image.")),"image/png"));
        if(!active)return;
        url=URL.createObjectURL(blob);
        setImage({url,detected});
      }catch(e){if(active)setError(e.message);}
      finally{bitmap?.close();}
    })();
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[file]);
  const points=corners || (autoCrop?image?.detected:null) || fullCorners();
  const move=(i,x,y)=>{
    const next=points.map((p,j)=>j===i?[Math.max(0,Math.min(1,x)),Math.max(0,Math.min(1,y))]:p);
    if(validCorners(next))onChange(next);
  };
  const pointer=(e,i)=>{
    const rect=stage.current.getBoundingClientRect();
    move(i,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height);
  };
  if(error)return <p role="alert" className="tool-hint">{error}</p>;
  if(!image)return <p role="status" className="tool-hint">Detecting document edges…</p>;
  const polygon=points.map(([x,y])=>x*100+"% "+y*100+"%").join(",");
  return <div className="scan-crop-editor">
    <div className="crop-heading">
      <strong>Crop document</strong>
      <div className="crop-buttons">
        <button type="button" className="btn secondary" disabled={disabled||!image.detected} onClick={()=>onChange(image.detected)}>Auto detect</button>
        <button type="button" className="btn secondary" disabled={disabled} onClick={()=>onChange(fullCorners())}>Reset to full image</button>
      </div>
    </div>
    <p className="tool-hint">{corners?"Custom crop.":autoCrop&&image.detected?"Document edges detected.":autoCrop?"No confident document edges detected.":"Automatic crop is off."} Drag the four corners to keep the entire document.</p>
    <div className="crop-stage" ref={stage}>
      <img src={image.url} alt="Original scan with crop selection" draggable="false"/>
      <div className="crop-dark" aria-hidden="true"/>
      <div className="crop-selected" aria-hidden="true" style={{clipPath:"polygon("+polygon+")",backgroundImage:"url("+image.url+")"}}/>
      {points.map(([x,y],i)=><button key={i} type="button" className="crop-handle"
        style={{left:x*100+"%",top:y*100+"%"}} aria-label={names[i]+" crop corner"} disabled={disabled}
        onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);}}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))pointer(e,i);}}
        onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
        onKeyDown={e=>{const d={ArrowLeft:[-.01,0],ArrowRight:[.01,0],ArrowUp:[0,-.01],ArrowDown:[0,.01]}[e.key];if(d){e.preventDefault();move(i,x+d[0],y+d[1]);}}}/>)}
    </div>
    <p className="tool-hint">The selected area will be flattened into a straight page. Adjust corners using touch, mouse or arrow keys.</p>
  </div>;
}
