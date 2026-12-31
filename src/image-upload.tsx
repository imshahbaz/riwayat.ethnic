import React,{useEffect,useRef,useState} from 'react';
import {api} from './api';
import {optimizeImage,formatBytes,TARGET_BYTES,type OptimizedImage} from './image-compression.js';

type PendingImage=OptimizedImage&{id:number;preview:string};
type UploadedImage=OptimizedImage&{url:string;id:number};
export function ImageUpload({label,capacity,multiple,disabled,folder='products',onUploaded,onBlocked}:{label:string;capacity:number;multiple?:boolean;disabled?:boolean;folder?:'products'|'categories';onUploaded:(url:string)=>void;onBlocked:(blocked:boolean)=>void}){
 const [pending,setPending]=useState<PendingImage[]>([]),[completed,setCompleted]=useState<UploadedImage[]>([]),[errors,setErrors]=useState<string[]>([]),[working,setWorking]=useState('');
 const previews=useRef(new Set<string>()),nextId=useRef(0),mounted=useRef(true),locked=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;for(const url of previews.current)URL.revokeObjectURL(url);previews.current.clear()}},[]);
 function release(url:string){URL.revokeObjectURL(url);previews.current.delete(url)}
 async function select(e:React.ChangeEvent<HTMLInputElement>){
  const files=Array.from(e.target.files||[]);e.target.value='';
  if(!files.length||locked.current)return;
  const available=Math.max(0,capacity-pending.length),selected=files.slice(0,available);
  const notices=files.length>available?['Only '+available+' more image(s) can be added. Extra selections were skipped.']:[];
  if(!selected.length){setErrors(notices);return}
  setErrors(notices);locked.current=true;onBlocked(true);
  const additions:PendingImage[]=[];
  try{
   for(const [index,file] of selected.entries()){
    if(!mounted.current)return;
    setWorking('Optimizing '+(index+1)+' of '+selected.length+'…');
    try{
     const result=await optimizeImage(file);
     if(!mounted.current)return;
     const preview=URL.createObjectURL(result.blob);previews.current.add(preview);
     additions.push({...result,id:nextId.current++,preview});
    }catch(e){notices.push(file.name+': '+(e as Error).message)}
   }
   if(mounted.current){setPending(old=>[...old,...additions]);setErrors([...notices])}
  }finally{locked.current=false;if(mounted.current){setWorking('');onBlocked(pending.length+additions.length>0)}}
 }
 function discard(item:PendingImage){
  release(item.preview);
  const rest=pending.filter(p=>p.id!==item.id);setPending(rest);onBlocked(rest.length>0);
 }
 async function upload(){
  if(locked.current||!pending.length)return;
  locked.current=true;onBlocked(true);setErrors([]);
  const remaining=[...pending],notices:string[]=[];
  try{
   for(const [index,item] of pending.entries()){
    if(!mounted.current)return;
    setWorking('Uploading '+(index+1)+' of '+pending.length+'…');
    try{
     const result=await api<{url:string}>('/admin/uploads?folder='+folder,{method:'POST',headers:{'Content-Type':'image/webp'},body:item.blob});
     if(!mounted.current)return;
     onUploaded(result.url);
     release(item.preview);remaining.splice(remaining.findIndex(p=>p.id===item.id),1);
     setPending([...remaining]);setCompleted(old=>[...old,{...item,url:result.url}]);
    }catch(e){notices.push(item.name+': '+(e as Error).message+' — retry or remove this image.')}
   }
  }finally{locked.current=false;if(mounted.current){setErrors(notices);setWorking('');onBlocked(remaining.length>0)}}
 }
 const stats=(im:OptimizedImage)=>{
  const percent=Math.round((1-im.compressedBytes/im.originalBytes)*100);
  return <><p className="muted">{im.originalWidth} × {im.originalHeight} → {im.width} × {im.height} px</p><p><strong>{formatBytes(im.originalBytes)}</strong> → <strong>{formatBytes(im.compressedBytes)} WebP</strong></p><p className={percent>0?'image-savings':'muted'}>{percent>0?percent+'% smaller':percent<0?-percent+'% larger (WebP conversion)':'Same size'}{im.compressedBytes>TARGET_BYTES?' · Above 400 KB target':''}</p></>;
 };
 return <div className="image-upload">
  <label>{label}<input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple={multiple} disabled={disabled||!!working||capacity<=pending.length} onChange={select}/></label>
  <p className="muted">JPEG, PNG or WebP up to 20 MB each. Images are resized and compressed in your browser; only the optimized WebP is uploaded.</p>
  {working&&<p className="notice" role="status">{working}</p>}
  {pending.length>0&&<div className="image-preview-list">{pending.map(im=><div className="image-preview-row" key={im.id}>
   <img src={im.preview} alt={'Optimized preview of '+im.name}/><div><strong>{im.name}</strong>{stats(im)}<button type="button" disabled={!!working||disabled} onClick={()=>discard(im)}>Remove</button></div>
  </div>)}<button className="btn" type="button" disabled={!!working||disabled} onClick={upload}>Upload optimized {pending.length===1?'image':pending.length+' images'}</button></div>}
  {errors.length>0&&<div className="notice error" role="alert">{errors.map((e,i)=><p key={i}>{e}</p>)}</div>}
  {completed.length>0&&<details className="image-upload-results"><summary>Compression results ({completed.length})</summary>{completed.map(im=><div className="image-upload-result" key={im.id}><strong>{im.name}</strong>{stats(im)}</div>)}</details>}
 </div>;
}
