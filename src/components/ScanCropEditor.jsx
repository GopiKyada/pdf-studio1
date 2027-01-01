import { useEffect, useRef, useState } from "react";
import { detectOnBitmapDetailed, fullCorners, validCorners, rectangleCorners, aspectCorners, adjustCorners } from "../lib/scan-crop.mjs";
import { openScanBitmap, renderScanCanvas } from "../lib/scan-image.mjs";
import { enhancePixels } from "../lib/extra-tools.mjs";

const cornerNames=["Top left","Top right","Bottom right","Bottom left"];
const edgeNames=["Top","Right","Bottom","Left"];
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
const interpolate=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const coords=([x,y])=>[x*1000,y*1000];
const ratios=[["free","Free"],["1","Square"],[String(210/297),"A4 portrait"],[String(297/210),"A4 landscape"],[String(8.5/11),"US Letter"],[String(85.6/54),"ID / card"]];
export default function ScanCropEditor({file, corners, autoCrop, onChange, onDetection, disabled, settings}) {
  const [image,setImage]=useState(null),[error,setError]=useState(""),[mode,setMode]=useState("perspective"),[zoom,setZoom]=useState(1),[grid,setGrid]=useState(true);
  const [ratio,setRatio]=useState("free"),[history,setHistory]=useState({undo:[],redo:[]}),[dragging,setDragging]=useState(null),[width,setWidth]=useState(420),[liveError,setLiveError]=useState("");
  const stage=useRef(null),viewport=useRef(null),liveCanvas=useRef(null),drag=useRef(null),imageCanvas=useRef(null),detectionCallback=useRef(onDetection);
  detectionCallback.current=onDetection;
  useEffect(()=>{
    let active=true, url=null, canvas=null;
    setImage(null);setError("");setMode("perspective");setRatio("free");setZoom(1);setHistory({undo:[],redo:[]});
    (async()=>{
      let bitmap;
      try {
        bitmap=await openScanBitmap(file);
        const detected=detectOnBitmapDetailed(bitmap);
        canvas=document.createElement("canvas");
        const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Cannot preview photo.")),"image/jpeg",.94));
        if(!active)return;
        url=URL.createObjectURL(blob);imageCanvas.current=canvas;
        setImage({url,detected,width:canvas.width,height:canvas.height,originalWidth:bitmap.width,originalHeight:bitmap.height});
        detectionCallback.current?.(detected);
      }catch(e){if(active)setError(e.message);}
      finally{bitmap?.close?.();if(!active&&canvas)canvas.width=canvas.height=1;}
    })();
    return()=>{active=false;if(url)URL.revokeObjectURL(url);if(canvas)canvas.width=canvas.height=1;imageCanvas.current=null;};
  },[file]);
  useEffect(()=>{
    if(!image||!viewport.current)return;
    const node=viewport.current,measure=()=>setWidth(Math.max(70,node.clientWidth-50));
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    return()=>observer.disconnect();
  },[image]);
  const points=corners || (autoCrop?image?.detected?.corners:null) || fullCorners();
  const pointsKey=JSON.stringify(points),settingsKey=JSON.stringify(settings);
  useEffect(()=>{
    if(!image||!imageCanvas.current||!liveCanvas.current)return;
    const timeout=setTimeout(()=>{
      try{
        const output=renderScanCanvas(imageCanvas.current,{...settings,corners:points,maxDimension:540},enhancePixels);
        const target=liveCanvas.current;
        if(target){
          target.width=output.width;target.height=output.height;target.getContext("2d").drawImage(output,0,0);
        }
        output.width=output.height=1;setLiveError("");
      }catch(e){setLiveError(e.message);}
    },120);
    return()=>clearTimeout(timeout);
  },[image,pointsKey,settingsKey]);
  const commit=(next)=>{
    if(!validCorners(next)||equal(next,points))return;
    setHistory(h=>({undo:[...h.undo,points].slice(-40),redo:[]}));onChange(next);
  };
  const undo=()=>{if(!history.undo.length)return;const next=history.undo.at(-1);if(!equal(next,rectangleCorners(next)))setMode("perspective");setRatio("free");onChange(next);setHistory(h=>({undo:h.undo.slice(0,-1),redo:[points,...h.redo]}));};
  const redo=()=>{if(!history.redo.length)return;const next=history.redo[0];if(!equal(next,rectangleCorners(next)))setMode("perspective");setRatio("free");onChange(next);setHistory(h=>({undo:[...h.undo,points],redo:h.redo.slice(1)}));};
  const changeMode=value=>{
    setMode(value);setRatio("free");if(value==="rectangle")commit(rectangleCorners(points));
  };
  const auto=()=>{setMode("perspective");setRatio("free");if(image.detected)commit(image.detected.corners);};
  const reset=()=>{setRatio("free");commit(fullCorners());};
  const preset=value=>{
    setRatio(value);setMode("rectangle");
    commit(value==="free"?rectangleCorners(points):aspectCorners(Number(value),image.width,image.height,points));
  };
  const start=(e,kind,index)=>{
    if(disabled||drag.current||(e.pointerType==="mouse"&&e.button!==0))return;
    e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
    const rect=stage.current.getBoundingClientRect();
    drag.current={kind,index,x:e.clientX,y:e.clientY,rect,start:points,last:points};
    setDragging({kind,index,point:kind==="corner"?points[index]:kind==="edge"?midpoint(points[index],points[(index+1)%4]):null});
  };
  const move=e=>{
    const d=drag.current;if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    let next=adjustCorners(d.start,d.kind,d.index,(e.clientX-d.x)/d.rect.width,(e.clientY-d.y)/d.rect.height,mode==="rectangle");
    // Aspect presets define the initial crop. Manual handles are freely adjustable.
    if(!equal(next,d.last)){
      onChange(next);d.last=next;setRatio("free");
      setDragging({kind:d.kind,index:d.index,point:d.kind==="corner"?next[d.index]:d.kind==="edge"?midpoint(next[d.index],next[(d.index+1)%4]):null});
    }
  };
  const finish=e=>{
    const d=drag.current;if(!d)return;
    if(!equal(d.start,d.last))setHistory(h=>({undo:[...h.undo,d.start].slice(-40),redo:[]}));
    drag.current=null;setDragging(null);
    if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const key=(e,kind,index)=>{
    const vector={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!vector)return;
    e.preventDefault();const step=e.shiftKey ? .025 : .004;
    const next=adjustCorners(points,kind,index,vector[0]*step,vector[1]*step,mode==="rectangle");
    setRatio("free");commit(next);
  };
  const handlers=(kind,index)=>({onPointerDown:e=>start(e,kind,index),onPointerMove:move,onPointerUp:finish,onPointerCancel:finish,onLostPointerCapture:finish,onKeyDown:e=>key(e,kind,index)});
  if(error)return <p role="alert" className="tool-hint">{error}</p>;
  if(!image)return <div className="scan-crop-editor"><p role="status" className="tool-hint">Analyzing document edges…</p></div>;
  const polygon=points.map(([x,y])=>x*100+"% "+y*100+"%").join(","),
    fit=Math.min(width/image.width,480/image.height),stageW=image.width*fit*zoom,stageH=image.height*fit*zoom;
  const loupe=dragging?.point, loupeScale=Math.max(2.4,1.5/zoom),lensW=stageW*loupeScale,lensH=stageH*loupeScale;
  const detectionText=corners?"Adjusted crop":!autoCrop?"Full image selected":image.detected?image.detected.method+" detected · "+image.detected.confidence+" confidence":"No reliable boundary found · Adjust manually";
  return <div className="scan-crop-editor">
    <div className="crop-heading">
      <div><strong>Document crop</strong><small>{image.originalWidth} × {image.originalHeight} px</small></div>
      <span className={"crop-detection"+(!corners&&autoCrop&&!image.detected?" warning":"")}>{detectionText}</span>
    </div>
    <div className="crop-action-bar">
      <button type="button" className="btn secondary" disabled={disabled||!image.detected} onClick={auto}>Auto detect</button>
      <button type="button" className="btn secondary" disabled={disabled} onClick={reset}>Full image</button>
      <button type="button" className="btn secondary" disabled={disabled||!history.undo.length} onClick={undo}>Undo</button>
      <button type="button" className="btn secondary" disabled={disabled||!history.redo.length} onClick={redo}>Redo</button>
    </div>
    <div className="crop-settings">
      <label>Crop mode<select value={mode} disabled={disabled} onChange={e=>changeMode(e.target.value)}><option value="perspective">4-corner perspective</option><option value="rectangle">Rectangle</option></select></label>
      <label>Crop preset<select value={ratio} disabled={disabled} onChange={e=>preset(e.target.value)}>{ratios.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={grid} onChange={e=>setGrid(e.target.checked)} /> Grid</label>
    </div>
    <div className="crop-workbench">
      <div className="crop-source">
        <div className="crop-panel-heading"><strong>Original photo</strong><div className="crop-zoom">
          <button type="button" aria-label="Zoom out" disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.5))}>−</button>
          <button type="button" aria-label="Fit image" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
          <button type="button" aria-label="Zoom in" disabled={zoom>=3} onClick={()=>setZoom(z=>Math.min(3,z+.5))}>+</button>
        </div></div>
        <div className="crop-viewport" ref={viewport}>
          <div className="crop-stage" ref={stage} style={{width:stageW,height:stageH}}>
            <img src={image.url} alt="Original photo" draggable="false"/>
            <div className="crop-dark" aria-hidden="true"/>
            <div className="crop-selected" aria-hidden="true" style={{clipPath:"polygon("+polygon+")",backgroundImage:"url("+image.url+")"}}/>
            <svg className="crop-overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
              <polygon points={points.map(p=>coords(p).join(",")).join(" ")} className="crop-outline" {...(!disabled?handlers("move",0):{})}/>
              {grid&&[1/3,2/3].flatMap(t=>[[interpolate(points[0],points[1],t),interpolate(points[3],points[2],t)],[interpolate(points[0],points[3],t),interpolate(points[1],points[2],t)]]).map(([a,b],i)=><line key={i} x1={a[0]*1000} y1={a[1]*1000} x2={b[0]*1000} y2={b[1]*1000} className="crop-gridline"/>)}
            </svg>
            {points.map(([x,y],i)=><button key={i} type="button" className="crop-handle"
              style={{left:x*100+"%",top:y*100+"%"}} aria-label={cornerNames[i]+" crop corner"} disabled={disabled} {...handlers("corner",i)}/>)}
            {points.map((p,i)=>{const [x,y]=midpoint(p,points[(i+1)%4]);return <button key={i} type="button" className="crop-edge-handle"
              style={{left:x*100+"%",top:y*100+"%"}} aria-label={edgeNames[i]+" crop edge"} disabled={disabled} {...handlers("edge",i)}/>;})}
          </div>
        </div>
        {loupe&&<div className="crop-loupe" aria-hidden="true" style={{backgroundImage:"url("+image.url+")",backgroundSize:lensW+"px "+lensH+"px",backgroundPosition:(55-loupe[0]*lensW)+"px "+(55-loupe[1]*lensH)+"px"}}><span/></div>}
      </div>
      <div className="crop-output">
        <div className="crop-panel-heading"><strong>Corrected preview</strong><span>Live</span></div>
        <div className="crop-preview-surface">{liveError?<p role="alert">{liveError}</p>:null}<canvas ref={liveCanvas} aria-label="Live perspective-corrected and enhanced scan"/></div>
      </div>
    </div>
    <p className="tool-hint crop-tip">Drag corners, edge handles, or the selection itself. Zoom in for precision; arrow keys nudge a focused handle. Presets create an initial selection that you can freely adjust.</p>
  </div>;
}
