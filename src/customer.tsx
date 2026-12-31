import React,{useEffect,useState} from 'react';
import {api,json,money} from './api';

export type Customer={name:string;email:string};
type CustomerOrder={
 orderId:string;status:string;tracking:string;createdAt:string;updatedAt:string;
 lines:{name:string;size:string;quantity:number;unitPricePaise:number;image?:string}[];
 subtotalPaise:number;shippingPaise:number;totalPaise:number;
};
type OrdersPage={orders:CustomerOrder[];page:number;hasMore:boolean};
const stateLabels:Record<string,string>={pending_payment:'Awaiting payment',confirmed:'Confirmed',shipped:'Shipped',completed:'Delivered',cancelled:'Cancelled'};
const steps=['pending_payment','confirmed','shipped','completed'];
const date=(s:string)=>new Date(s).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'});

export function Account({customer,onChange,returnToCheckout=false}:{customer:Customer|null|undefined;onChange:(c:Customer|null)=>void;returnToCheckout?:boolean}){
 const [register,setRegister]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');
  try{
   const {customer:c}=await api<{customer:Customer}>('/customer/'+(register?'register':'login'),json('POST',Object.fromEntries(new FormData(e.currentTarget))));
   onChange(c);if(returnToCheckout)location.hash='/checkout';
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function logout(){
  setBusy(true);setError('');
  try{await api('/customer/logout',json('POST',{}));onChange(null);setRegister(false)}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 if(customer===undefined)return <section className="section narrow"><p role="status">Checking your session…</p></section>;
 return <section className="section narrow customer-page">
  <h1>My account</h1>
  {customer?<div className="account-panel">
   <h2>Hello, {customer.name}</h2><p className="muted">{customer.email}</p>
   <p>View your order history and delivery updates.</p>
   <div className="customer-actions"><a className="btn" href="#/orders">My orders →</a>{returnToCheckout&&<a className="text-link" href="#/checkout">Back to checkout</a>}<button type="button" disabled={busy} onClick={logout}>{busy?'Signing out…':'Sign out'}</button></div>
   {error&&<p role="alert" className="error">{error}</p>}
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
   <p className="account-note">{returnToCheckout?<a href="#/checkout">Continue with guest checkout →</a>:<a href="#/orders">Track a guest order →</a>}</p>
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
  {o.tracking&&<div className="tracking-note"><strong>Courier / tracking</strong><p>{o.tracking}</p></div>}
  {o.lines.map((l,i)=><div className="customer-order-line" key={i}>{l.image&&<img src={l.image} alt="" loading="lazy"/>}<div><strong>{l.name}</strong><p className="muted">Size {l.size} · Qty {l.quantity}</p></div><strong>{money(l.unitPricePaise*l.quantity)}</strong></div>)}
  <div className="summary"><p>Subtotal <strong>{money(o.subtotalPaise)}</strong></p><p>Shipping <strong>{o.shippingPaise?money(o.shippingPaise):'Free'}</strong></p><p>Total <strong>{money(o.totalPaise)}</strong></p></div>
  {whatsapp&&<a className="btn" target="_blank" rel="noreferrer" href={'https://wa.me/'+whatsapp+'?text='+encodeURIComponent('Hi Riwayat, I need help with order '+o.orderId+'.')}>Contact on WhatsApp ↗</a>}
 </article>;
}

function GuestTracking({reference,whatsapp,customer,onClaim}:{reference:string;whatsapp:string;customer:Customer|null;onClaim:()=>void}){
 const [order,setOrder]=useState<CustomerOrder|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function track(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');setOrder(null);
  try{setOrder(await api<CustomerOrder>(customer?'/customer/orders/claim':'/orders/track',json('POST',Object.fromEntries(new FormData(e.currentTarget)))));if(customer)onClaim()}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <div className="guest-tracking">
  <div className="account-panel"><h2>{customer?'Link a guest order':'Track a guest order'}</h2><p className="muted">{customer?'Add an older guest order to your account using its reference and the checkout phone number. The checkout email must match your account.':'Enter your order reference and the email and mobile number used at checkout.'}</p>
   <form className="form" onSubmit={track}>
    <label>Order reference<input name="orderId" defaultValue={reference} placeholder="Your order reference" required maxLength={36} autoComplete="off"/></label>
    <label>Email<input type="email" name="email" autoComplete="email" defaultValue={customer?.email} readOnly={!!customer} required maxLength={180}/></label>
    <label>WhatsApp number (+91)<input name="phone" autoComplete="tel-national" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} required/></label>
    {error&&<p className="error" role="alert">{error}</p>}
    <button className="btn" disabled={busy}>{busy?'Checking…':customer?'Link order →':'Track order →'}</button>
   </form></div>
  {order&&(customer?<p className="notice" role="status">Order linked successfully. <a className="inline-link" href={'#/orders/'+order.orderId}>View order →</a></p>:<OrderDetails order={order} whatsapp={whatsapp}/>)}
 </div>;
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
   {orders&&<>{!orders.orders.length?<div className="empty"><h3>No account orders yet</h3><p>Orders placed while signed in appear here. Link any older guest orders below.</p><a href="#/shop" className="btn">Explore collections</a></div>:orders.orders.map(o=><a key={o.orderId} href={'#/orders/'+o.orderId} className="customer-order-preview">
    <div><strong>{o.lines[0]?.name||'Order'}</strong><p className="muted">{date(o.createdAt)} · {o.lines.reduce((total,l)=>total+l.quantity,0)} item(s)</p><span className="order-status">{stateLabels[o.status]||o.status}</span></div>
    <div className="preview-total"><strong>{money(o.totalPaise)}</strong><span>View order →</span></div>
   </a>)}
   {(page>1||orders.hasMore)&&<div className="customer-actions pagination"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page}</span><button disabled={!orders.hasMore} onClick={()=>setPage(p=>p+1)}>Next</button></div>}</>}
  </>:<div className="account-panel"><h2>Order history</h2><p>Sign in to view the orders placed with your account.</p><a className="btn" href="#/account">Sign in / Create account →</a></div>}
  {customer!==undefined&&(!reference||!detail)&&<GuestTracking reference={reference} whatsapp={whatsapp} customer={customer} onClaim={()=>{setPage(1);setRefresh(r=>r+1)}}/>}
 </section>;
}
