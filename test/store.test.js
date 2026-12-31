import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {calculateOrder} from '../server/domain.js';
const port=39177,base='http://127.0.0.1:'+port;let child,dir,cookie;
async function call(url,method='GET',body,auth=false){const r=await fetch(base+'/api'+url,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(auth?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};}
before(async()=>{dir=await mkdtemp(path.join(os.tmpdir(),'riwayat-test-'));child=spawn(process.execPath,['server/index.js'],{env:{...process.env,NODE_ENV:'development',DEMO_MODE:'true',PORT:String(port),PUBLIC_ORIGIN:base,ADMIN_EMAIL:'test@example.com',ADMIN_PASSWORD:'test-password-unique-123',JWT_SECRET:'test-only-long-secret-not-production-1234',SHIPPING_PAISE:'9900',UPLOAD_DIR:dir,SMTP_HOST:''},stdio:'inherit'});for(let i=0;i<60;i++){try{if((await call('/health')).status===200)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('Server did not start');});
after(async()=>{child?.kill();await rm(dir,{recursive:true,force:true});});
test('guest checkout: server pricing, idempotency and admin payment transition',async()=>{
 const {data:p}=await call('/products');assert.equal(p.length,3);const product=p[0];const item={productId:product._id,size:product.variants[0].size,quantity:2,pricePaise:1};
 const customer={name:'Test Customer',email:'testbuyer@example.com',phone:'9876543210',address:'Test example address',city:'Indore',state:'Madhya Pradesh',pin:'452001'};
 const order={customer,items:[item],requestId:randomUUID()};
 let r=await call('/orders','POST',order);assert.equal(r.status,201);assert.equal(r.data.totalPaise,product.pricePaise*2+9900);assert.equal(r.data.status,'pending_payment');assert.equal(r.data.customer,undefined);
 assert.equal((await call('/orders','POST',order)).status,200);
 assert.equal((await call('/orders','POST',{...order,customer:{...customer,name:'Other Customer'}})).status,409);
 assert.equal((await call('/orders','POST',{...order,requestId:randomUUID(),items:[{...item,quantity:10}]})).status,409);
 assert.equal((await call('/admin/orders')).status,401);
 const login=await call('/admin/login','POST',{email:'test@example.com',password:'test-password-unique-123'});assert.equal(login.status,200);cookie=login.cookie.split(';')[0];assert.ok(login.cookie.includes('HttpOnly'));
 const orders=await call('/admin/orders','GET',undefined,true);assert.equal(orders.data.length,1);assert.equal(orders.data[0].customer.email,customer.email);
 const id=r.data.orderId;assert.equal((await call('/admin/orders/'+id,'PATCH',{status:'confirmed',version:0},true)).status,400);
 const confirmed=await call('/admin/orders/'+id,'PATCH',{status:'confirmed',version:0,paymentVerified:true},true);assert.equal(confirmed.status,200);
 assert.equal((await call('/admin/orders/'+id,'PATCH',{status:'shipped',version:0},true)).status,409);
 assert.equal((await call('/admin/orders/'+id,'PATCH',{status:'shipped',version:1,tracking:'TEST-123'},true)).status,200);
});
test('admin can create and update a product; hidden products stay private',async()=>{
 const product={name:'Example test product',category:'open-jodhpuri',description:'Example description',pricePaise:300000,images:['/images/open-jodhpuri.webp'],variants:[{size:'40',stock:2}],active:false};
 const r=await call('/admin/products','POST',product,true);assert.equal(r.status,201);
 assert.ok(!(await call('/products')).data.find(p=>p._id===r.data._id));
 assert.equal((await call('/admin/products/'+r.data._id,'PUT',{...product,version:0,active:true},true)).status,200);
 assert.ok((await call('/products')).data.find(p=>p._id===r.data._id));
});
test('duplicate line quantities are combined before stock checks',()=>{const id=randomUUID();assert.throws(()=>calculateOrder([{productId:id,size:'40',quantity:2},{productId:id,size:'40',quantity:2}],[{_id:id,active:true,variants:[{size:'40',stock:3}]}],0),/unavailable/);});
