import React,{useEffect,useState} from 'react';
import {api,json,money} from './api';
import {indianStates,indianUnionTerritories} from '../server/india-regions.js';

export type Customer={name:string;email:string;customerNumber?:number};
export type SavedAddress={_id:string;name:string;phone:string;address:string;city:string;state:string;pin:string;isDefault:boolean;version:number;createdAt:string;updatedAt:string};
type CustomerOrder={
 orderId:string;orderNumber?:number;status:string;tracking?:string;courierName?:string;trackingId?:string;createdAt:string;updatedAt:string;
 lines:{name:string;size:string;quantity:number;unitPricePaise:number;image?:string}[];
 subtotalPaise:number;shippingPaise:number;totalPaise:number;
};
type Verification={verificationRequired:true;email:string;expiresIn:number;resendIn:number;demoOtp:boolean};
type AuthResult={customer:Customer}|Verification;
type OrdersPage={orders:CustomerOrder[];page:number;hasMore:boolean};
const stateLabels:Record<string,string>={pending_payment:'Awaiting payment',confirmed:'Payment confirmed',shipped:'Shipped',completed:'Delivered',cancelled:'Cancelled'};
const steps=['pending_payment','confirmed','shipped','completed'];
const date=(s:string)=>new Date(s).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'});

export function Account({customer,onChange,returnToCheckout=false}:{customer:Customer|null|undefined;onChange:(c:Customer|null)=>void;returnToCheckout?:boolean}){
 const [register,setRegister]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[verification,setVerification]=useState<Verification|null>(null),[code,setCode]=useState(''),[resendAt,setResendAt]=useState(0),[expiresAt,setExpiresAt]=useState(0),[now,setNow]=useState(Date.now());
 function showVerification(v:Verification){const time=Date.now();setVerification(v);setCode('');setNow(time);setResendAt(time+v.resendIn*1000);setExpiresAt(time+v.expiresIn*1000)}
 useEffect(()=>{if(customer!==null)return;let active=true;api<{verification:Verification|null}>('/customer/verification').then(r=>{if(active&&r.verification)showVerification(r.verification)}).catch(()=>{});return()=>{active=false}},[customer]);
 useEffect(()=>{if(!verification)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[verification]);
 const resendSeconds=Math.max(0,Math.ceil((resendAt-now)/1000)),expiresSeconds=Math.max(0,Math.ceil((expiresAt-now)/1000));
 function signedIn(c:Customer){setVerification(null);setCode('');onChange(c);if(returnToCheckout)location.hash='/checkout'}
 async function verify(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');
  try{const {customer:c}=await api<{customer:Customer}>('/customer/verification/verify',json('POST',{code}));signedIn(c)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function resend(){setBusy(true);setError('');try{showVerification(await api<Verification>('/customer/verification/resend',json('POST',{})))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function cancelVerification(){setBusy(true);setError('');try{await api('/customer/verification/cancel',json('POST',{}));setVerification(null);setCode('')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');
  try{
   const result=await api<AuthResult>('/customer/'+(register?'register':'login'),json('POST',Object.fromEntries(new FormData(e.currentTarget))));
   if('verificationRequired' in result)showVerification(result);else signedIn(result.customer);
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function logout(){
  setBusy(true);setError('');
  try{await api('/customer/logout',json('POST',{}));onChange(null);setRegister(false)}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 if(customer===undefined)return <section className="section narrow"><p role="status">Checking your session…</p></section>;
 return <section className="section narrow customer-page">
  <h1>{returnToCheckout?'Sign in to checkout':'My account'}</h1>
  {customer?<div className="account-panel">
   <h2>Hello, {customer.name}</h2><p className="muted">{customer.email}{customer.customerNumber?' · Customer #'+customer.customerNumber:''}</p>
   <p>View your order history and delivery updates.</p>
   <div className="customer-actions"><a className="btn" href="#/orders">My orders →</a>{returnToCheckout&&<a className="text-link" href="#/checkout">Back to checkout</a>}<button type="button" disabled={busy} onClick={logout}>{busy?'Signing out…':'Sign out'}</button></div>
   {error&&<p role="alert" className="error">{error}</p>}
   <SavedAddresses defaultName={customer.name}/>
  </div>:verification?<div className="account-panel verification-panel">
   <h2>Verify your email</h2>
   <p>Enter the 6-digit code sent to <strong>{verification.email}</strong>.</p>
   {verification.demoOtp&&<p className="notice">Demo verification code: <strong>123456</strong>. No email is sent.</p>}
   <form className="form" onSubmit={verify}>
    <label>Verification code<input className="otp-input" autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,6))} placeholder="000000"/></label>
    <p className="muted">{expiresSeconds? 'Code expires in '+Math.floor(expiresSeconds/60)+':'+String(expiresSeconds%60).padStart(2,'0'):'Code expired. Request a new one.'}</p>
    {error&&<p className="error" role="alert">{error}</p>}
    <button className="btn" disabled={busy||code.length!==6||!expiresSeconds}>{busy?'Please wait…':'Verify email →'}</button>
   </form>
   <div className="customer-actions"><button type="button" disabled={busy||resendSeconds>0} onClick={resend}>{resendSeconds?'Resend code in '+resendSeconds+'s':'Resend code'}</button><button type="button" disabled={busy} onClick={cancelVerification}>Use a different email</button></div>
  </div>:<div className="account-panel">
   <div className="account-tabs" aria-label="Account access">
    <button type="button" className={!register?'active':''} aria-pressed={!register} disabled={busy} onClick={()=>{setRegister(false);setError('')}}>Sign in</button>
    <button type="button" className={register?'active':''} aria-pressed={register} disabled={busy} onClick={()=>{setRegister(true);setError('')}}>Create account</button>
   </div>
   <form className="form" onSubmit={submit} key={String(register)}>
    <h2>{register?'Create your account':'Welcome back'}</h2>
    {register&&<label>Full name<input name="name" autoComplete="name" required minLength={2} maxLength={100}/></label>}
    <label>Email<input name="email" type="email" autoComplete="username" maxLength={180} required/></label>
    <label>Password<input name="password" type="password" autoComplete={register?'new-password':'current-password'} minLength={register?8:1} maxLength={128} required/></label>
    {register&&<p className="muted">Choose a unique password with at least 8 characters.</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    <button className="btn" type="submit" disabled={busy}>{busy?'Please wait…':register?'Create account →':'Sign in →'}</button>
   </form>
   {returnToCheckout&&<p className="account-note">A verified account is required to place an order. <a href="#/bag">Back to your bag</a></p>}
  </div>}
 </section>;
}

function OrderDetails({order:o,whatsapp}:{order:CustomerOrder;whatsapp:string}){
 const stage=steps.indexOf(o.status);
 return <article className="customer-order">
  <div className="customer-order-head"><div><h2>Order details</h2><p className="muted">Placed on {date(o.createdAt)}</p></div><span className={'order-status '+o.status}>{stateLabels[o.status]||o.status}</span></div>
  <p className="order-reference">Reference: <strong>{o.orderId}</strong></p>
  {o.status==='cancelled'?<p className="notice">This order has been cancelled. Contact Riwayat if you need help.</p>:<ol className="order-progress" aria-label="Order progress">{steps.map((step,i)=><li key={step} className={i<=stage?'reached':''} aria-current={i===stage?'step':undefined}><span aria-hidden="true">{i<=stage?'✓':'○'}</span>{stateLabels[step]}</li>)}</ol>}
  {o.status==='pending_payment'&&<p className="muted">We will confirm availability and send payment instructions on WhatsApp.</p>}
  {(o.status==='shipped'||o.status==='completed')&&(o.courierName||o.trackingId)?<div className="tracking-note"><strong>Shipping details</strong>{o.courierName&&<p>Courier: {o.courierName}</p>}{o.trackingId&&<p>Tracking ID: {o.trackingId}</p>}</div>:o.tracking&&<div className="tracking-note"><strong>Courier / tracking</strong><p>{o.tracking}</p></div>}
  {o.lines.map((l,i)=><div className="customer-order-line" key={i}>{l.image&&<img src={l.image} alt="" loading="lazy"/>}<div><strong>{l.name}</strong><p className="muted">Size {l.size} · Qty {l.quantity}</p></div><strong>{money(l.unitPricePaise*l.quantity)}</strong></div>)}
  <div className="summary"><p>Subtotal <strong>{money(o.subtotalPaise)}</strong></p><p>Shipping <strong>{o.shippingPaise?money(o.shippingPaise):'Free'}</strong></p><p>Total <strong>{money(o.totalPaise)}</strong></p></div>
  {whatsapp&&<a className="btn" target="_blank" rel="noreferrer" href={'https://wa.me/'+whatsapp+'?text='+encodeURIComponent('Hi Riwayat, I need help with order '+o.orderId+'.')}>Contact on WhatsApp ↗</a>}
 </article>;
}

export function MyOrders({customer,reference,whatsapp}:{customer:Customer|null|undefined;reference:string;whatsapp:string}){
 const [orders,setOrders]=useState<OrdersPage|null>(null),[detail,setDetail]=useState<CustomerOrder|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!customer)return;
  let active=true;setLoading(true);setError('');setOrders(null);setDetail(null);
  const request=reference?api<CustomerOrder>('/customer/orders/'+encodeURIComponent(reference)).then(o=>{if(active)setDetail(o)}):api<OrdersPage>('/customer/orders?page='+page).then(o=>{if(active)setOrders(o)});
  request.catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[customer,reference,page,refresh]);
 return <section className="section narrow customer-page">
  <div className="customer-page-heading"><h1>{reference?'Track order':'My orders'}</h1>{reference&&<a className="text-link" href="#/orders">← All orders</a>}</div>
  {customer===undefined?<p role="status">Checking your session…</p>:customer?<><div className="customer-actions order-tools"><a className="text-link" href="#/account">My account</a><button onClick={()=>setRefresh(r=>r+1)} disabled={loading}>Refresh</button></div>
   {loading&&<p role="status">Loading orders…</p>}
   {error&&<p className="error" role="alert">{error} <a href="#/account">My account</a></p>}
   {detail&&<OrderDetails order={detail} whatsapp={whatsapp}/>}
   {orders&&<>{!orders.orders.length?<div className="empty"><h3>No account orders yet</h3><p>Your account orders will appear here.</p><a href="#/shop" className="btn">Explore collections</a></div>:orders.orders.map(o=><a key={o.orderId} href={'#/orders/'+o.orderId} className="customer-order-preview">
    <div><strong>{o.lines[0]?.name||'Order'}</strong><p className="muted">{date(o.createdAt)} · {o.lines.reduce((total,l)=>total+l.quantity,0)} item(s)</p><span className="order-status">{stateLabels[o.status]||o.status}</span></div>
    <div className="preview-total"><strong>{money(o.totalPaise)}</strong><span>View order →</span></div>
   </a>)}
   {(page>1||orders.hasMore)&&<div className="customer-actions pagination"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page}</span><button disabled={!orders.hasMore} onClick={()=>setPage(p=>p+1)}>Next</button></div>}</>}
  </>:<div className="account-panel"><h2>Order history</h2><p>Sign in to view the orders placed with your account.</p><a className="btn" href="#/account">Sign in / Create account →</a></div>}
 </section>;
}

function SavedAddresses({defaultName}:{defaultName:string}){
 const [addresses,setAddresses]=useState<SavedAddress[]>([]);
 const [loading,setLoading]=useState(true);
 const [editing,setEditing]=useState<SavedAddress|null>(null);
 const [adding,setAdding]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 async function load(){
  setLoading(true);
  try{const r=await api<{addresses:SavedAddress[]}>('/customer/addresses');setAddresses(r.addresses);setError('');}
  catch(e){setError((e as Error).message);}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');
  const fd=new FormData(e.currentTarget);
  const body={name:String(fd.get('name')||''),phone:String(fd.get('phone')||''),address:String(fd.get('address')||''),city:String(fd.get('city')||''),state:String(fd.get('state')||''),pin:String(fd.get('pin')||''),isDefault:fd.get('isDefault')==='on',...(editing?{version:editing.version}:{})};
  try{
   if(editing)await api('/customer/addresses/'+editing._id,json('PUT',body));
   else await api('/customer/addresses',json('POST',body));
   setEditing(null);setAdding(false);await load();
  }catch(err){setError((err as Error).message);}
  finally{setBusy(false);}
 }
 async function setDefault(id:string){
  setBusy(true);setError('');
  try{await api('/customer/addresses/'+id+'/default',json('POST',{}));await load();}
  catch(err){setError((err as Error).message);}
  finally{setBusy(false);}
 }
 async function remove(id:string){
  setBusy(true);setError('');
  try{await api('/customer/addresses/'+id,{method:'DELETE'});await load();}
  catch(err){setError((err as Error).message);}
  finally{setBusy(false);}
 }
 return <div className="saved-addresses">
  <div className="admin-heading"><h3>Saved addresses</h3>{!adding&&!editing&&<button type="button" onClick={()=>{setAdding(true);setError('');}}>+ Add address</button>}</div>
  {error&&<p role="alert" className="error">{error}</p>}
  {(adding||editing)&&<form key={editing?editing._id:'new'} className="form" onSubmit={save}>
   <label>Full name<input name="name" defaultValue={editing?.name||defaultName} required minLength={2} maxLength={100}/></label>
   <label>WhatsApp number (+91)<input name="phone" inputMode="numeric" pattern="[6-9][0-9]{9}" defaultValue={editing?.phone||''} placeholder="10-digit mobile number" required/></label>
   <label>Complete address<textarea name="address" defaultValue={editing?.address||''} required minLength={8} maxLength={250}/></label>
   <div className="form-row">
    <label>City<input name="city" defaultValue={editing?.city||''} required minLength={2} maxLength={80}/></label>
    <label>State / Union territory<select name="state" defaultValue={editing?.state||''} required><option value="" disabled>Select state or union territory</option><optgroup label="States">{indianStates.map(s=><option key={s} value={s}>{s}</option>)}</optgroup><optgroup label="Union territories">{indianUnionTerritories.map(s=><option key={s} value={s}>{s}</option>)}</optgroup></select></label>
   </div>
   <label>PIN code<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} title="Enter a valid 6-digit Indian PIN code" defaultValue={editing?.pin||''} required/></label>
   <label className="check"><input type="checkbox" name="isDefault" defaultChecked={editing?editing.isDefault:addresses.length===0}/> Set as default address</label>
   <div className="customer-actions"><button className="btn" disabled={busy}>{busy?'Saving…':'Save address'}</button><button type="button" disabled={busy} onClick={()=>{setAdding(false);setEditing(null);setError('');}}>Cancel</button></div>
  </form>}
  {loading?<p className="muted">Loading saved addresses…</p>:!addresses.length&&!adding?<p className="muted">No saved addresses yet. Addresses used at checkout are saved here automatically.</p>:<div className="address-list">{addresses.map(a=><article key={a._id} className="address-card">
   <div><strong>{a.name}</strong>{a.isDefault&&<span className="order-status">Default</span>}<p>{a.phone}</p><p>{a.address}, {a.city}, {a.state} {a.pin}</p></div>
   <div className="customer-actions">{!a.isDefault&&<button type="button" disabled={busy} onClick={()=>setDefault(a._id)}>Set default</button>}<button type="button" disabled={busy} onClick={()=>{setEditing(a);setAdding(false);setError('');}}>Edit</button><button type="button" disabled={busy} onClick={()=>remove(a._id)}>Delete</button></div>
  </article>)}</div>}
 </div>;
}
