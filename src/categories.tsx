import React,{useState} from 'react';
import {api,json} from './api';

export type Category={_id:string;name:string;slug:string;description:string;image:string;active:boolean;displayOrder:number;version?:number};
const slugify=(value:string)=>value.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');

function CategoryForm({category,onSaved,onCancel}:{category:Category|null;onSaved:()=>void;onCancel:()=>void}){
 const [name,setName]=useState(category?.name||''),[slug,setSlug]=useState(category?.slug||''),[slugEdited,setSlugEdited]=useState(!!category),[image,setImage]=useState(category?.image||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function upload(e:React.ChangeEvent<HTMLInputElement>){
  const f=e.target.files?.[0];if(!f)return;setError('');setBusy(true);
  try{
   if(f.size>2*1024*1024)throw Error('Choose an image under 2 MB.');
   const {url}=await api<{url:string}>('/admin/uploads',{method:'POST',headers:{'Content-Type':f.type},body:f});setImage(url);
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setError('');setBusy(true);
  const data=new FormData(e.currentTarget);
  const body={name,slug,description:String(data.get('description')||''),image:image.trim(),active:data.get('active')==='on',displayOrder:Number(data.get('displayOrder')),version:category?.version};
  try{await api(category?'/admin/categories/'+category._id:'/admin/categories',json(category?'PUT':'POST',body));onSaved()}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <form className="form editor category-editor" onSubmit={save}>
  <h2>{category?'Edit category':'New category'}</h2>
  <div className="form-row">
   <label>Name<input value={name} required maxLength={100} minLength={2} onChange={e=>{setName(e.target.value);if(!slugEdited)setSlug(slugify(e.target.value))}}/></label>
   <label>URL slug<input value={slug} required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={e=>{setSlugEdited(true);setSlug(e.target.value)}}/></label>
  </div>
  <p className="muted">Storefront URL: /#/shop/{slug||'your-category'}</p>
  {category&&<p className="muted">Changing the slug changes the collection URL, but keeps all assigned products.</p>}
  <label>Description<textarea name="description" maxLength={500} defaultValue={category?.description||''}/></label>
  <label>Cover image (JPEG, PNG or WebP · up to 2 MB)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={upload}/></label>
  <label>Or image URL<input value={image} maxLength={500} placeholder="https://…" onChange={e=>setImage(e.target.value)}/></label>
  {image&&<div className="category-cover-preview"><img src={image} alt="Category cover preview"/><button type="button" onClick={()=>setImage('')}>Remove image</button></div>}
  <label>Display order<input type="number" name="displayOrder" min={0} max={100000} step={1} required defaultValue={category?.displayOrder??100}/></label>
  <p className="muted">Lower numbers appear first.</p>
  <label className="check"><input type="checkbox" name="active" defaultChecked={category?.active??true}/> Visible on storefront</label>
  <p className="muted">Inactive categories and their products are hidden from the storefront, but remain in administration.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="actions"><button className="btn" disabled={busy}>{busy?'Please wait…':'Save category'}</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
 </form>;
}

export function CategoryAdmin({categories,products,onChange}:{categories:Category[];products:{category:string}[];onChange:()=>void}){
 const [editing,setEditing]=useState<Category|null>(null),[creating,setCreating]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const reset=()=>{setEditing(null);setCreating(false)};
 const saved=()=>{reset();setMessage('Category saved.');onChange()};
 async function remove(c:Category){
  if(!window.confirm('Delete "'+c.name+'"? This cannot be undone.'))return;
  setBusy(true);setError('');setMessage('');
  try{await api('/admin/categories/'+c._id,json('DELETE',{version:c.version}));if(editing?._id===c._id)reset();setMessage('Category deleted.');onChange()}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <section className="admin-body">
  <div className="admin-heading"><h1>Categories</h1><button className="btn" onClick={()=>{setEditing(null);setCreating(true);setMessage('');setError('')}}>+ Add category</button></div>
  {error&&<p className="notice error" role="alert">{error}</p>}{message&&<p className="notice" role="status">{message}</p>}
  {(editing||creating)&&<CategoryForm key={editing?editing._id+':'+editing.version:'new'} category={editing} onCancel={reset} onSaved={saved}/>}
  <div className="admin-categories">{categories.map(c=>{
   const count=products.filter(p=>p.category===c._id).length;
   return <article className="category-row" key={c._id}>
    {c.image?<img src={c.image} alt={c.name}/>:<div className="category-cover-empty">No image</div>}
    <div className="category-info"><h3>{c.name}</h3><p className="muted">/{c.slug} · Order {c.displayOrder} · {count} {count===1?'product':'products'}</p><p>{c.description}</p><span className="status">{c.active?'Active':'Inactive'}</span></div>
    <div className="category-row-actions"><button disabled={busy} onClick={()=>{setEditing(c);setCreating(false);setError('');setMessage('');window.scrollTo(0,0)}}>Edit</button><button disabled={busy||count>0} title={count?'Move products to another category first':'Delete category'} onClick={()=>remove(c)}>Delete</button></div>
   </article>
  })}</div>
  {!categories.length&&<p className="empty">No categories yet. Add your first category.</p>}
 </section>;
}
