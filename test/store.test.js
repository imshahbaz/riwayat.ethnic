import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {calculateOrder,shippingUpdate,orderUpdateSchema} from '../server/domain.js';
import {customerOrder} from '../server/customer.js';
import {makeRepository} from '../server/repository.js';
import {migrateCategories} from '../server/categories.js';
const port=39177,base='http://127.0.0.1:'+port;let child,dir,cookie,guestOrderId;
async function call(url,method='GET',body,auth=false){const r=await fetch(base+'/api'+url,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(auth?{Cookie:typeof auth==='string'?auth:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie'),cookies:r.headers.getSetCookie()};}
const cookieNamed=(response,name)=>response.cookies.find(c=>c.startsWith(name+'='))?.split(';')[0];
const verifyCode=(response,code='123456')=>call('/customer/verification/verify','POST',{code},cookieNamed(response,'riwayat_verify'));
before(async()=>{dir=await mkdtemp(path.join(os.tmpdir(),'riwayat-test-'));child=spawn(process.execPath,['server/index.js'],{env:{...process.env,NODE_ENV:'development',DEMO_MODE:'true',PORT:String(port),PUBLIC_ORIGIN:base,ADMIN_EMAIL:'test@example.com',ADMIN_PASSWORD:'test-password-unique-123',JWT_SECRET:'test-only-long-secret-not-production-1234',SHIPPING_PAISE:'9900',UPLOAD_DIR:dir,SMTP_HOST:'',EMAIL_PROVIDER:'demo'},stdio:'inherit'});for(let i=0;i<60;i++){try{if((await call('/health')).status===200)return;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('Server did not start');});
after(async()=>{child?.kill();await rm(dir,{recursive:true,force:true});});
test('guest checkout: server pricing, idempotency, payment verification and shipping validation',async()=>{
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
 const id=r.data.orderId;guestOrderId=id;assert.equal((await call('/admin/orders/'+id,'PATCH',{status:'confirmed',version:0},true)).status,400);
 const shipment={courierName:'Test Courier',trackingId:'TEST-123'};
 const patch=(body,auth=true)=>call('/admin/orders/'+id,'PATCH',body,auth);
 assert.equal((await patch({status:'shipped',version:0,...shipment})).status,409);
 assert.equal((await patch({status:'confirmed',version:0,paymentVerified:true,...shipment})).status,400);
 const confirmed=await patch({status:'confirmed',version:0,paymentVerified:true});assert.equal(confirmed.status,200);
 assert.equal(confirmed.data.status,'confirmed');assert.equal(confirmed.data.courierName,'');assert.equal(confirmed.data.trackingId,'');
 assert.equal((await patch({status:'shipped',version:0,...shipment})).status,409);
 assert.equal((await patch({status:'shipped',version:1,...shipment},false)).status,401);
 for(const invalid of [{},{tracking:'TEST-123'},{courierName:shipment.courierName},{trackingId:shipment.trackingId},{...shipment,courierName:'  '},{...shipment,trackingId:'  '},{...shipment,courierName:'a'.repeat(101)},{...shipment,trackingId:'a'.repeat(251)}]){
  assert.equal((await patch({status:'shipped',version:1,...invalid})).status,400);
 }
 const missing=await patch({status:'shipped',version:1});assert.match(missing.data.error,/courier name and tracking ID/i);
 const shipped=await patch({status:'shipped',version:1,courierName:' Test Courier ',trackingId:' TEST-123 '});assert.equal(shipped.status,200);
 assert.equal(shipped.data.courierName,shipment.courierName);assert.equal(shipped.data.trackingId,shipment.trackingId);assert.equal(shipped.data.status,'shipped');
 assert.equal((await patch({status:'shipped',version:2,trackingId:' '})).status,400);
 const stored=(await call('/admin/orders','GET',undefined,true)).data.find(o=>o._id===id);
 assert.equal(stored.courierName,shipment.courierName);assert.equal(stored.trackingId,shipment.trackingId);assert.equal(stored.version,2);
});
test('admin can create and update a product; hidden products stay private',async()=>{
 const product={name:'Example test product',category:'open-jodhpuri',description:'Example description',pricePaise:300000,images:['/images/open-jodhpuri.webp'],variants:[{size:'40',stock:2}],active:false};
 const r=await call('/admin/products','POST',product,true);assert.equal(r.status,201);
 assert.ok(!(await call('/products')).data.find(p=>p._id===r.data._id));
 assert.equal((await call('/admin/products/'+r.data._id,'PUT',{...product,version:0,active:true},true)).status,200);
 assert.ok((await call('/products')).data.find(p=>p._id===r.data._id));
});
test('duplicate line quantities are combined before stock checks',()=>{const id=randomUUID();assert.throws(()=>calculateOrder([{productId:id,size:'40',quantity:2},{productId:id,size:'40',quantity:2}],[{_id:id,active:true,variants:[{size:'40',stock:3}]}],0),/unavailable/);});

test('customer registration, login, guest tracking and isolated order history',async()=>{
 const buyer={name:'Test Customer',email:'testbuyer@example.com',password:'unique-test-password'};
 const second={name:'Second Customer',email:'otherbuyer@example.com',password:'another-test-password'};
 const reg=await call('/customer/register','POST',{...buyer,email:'TestBuyer@EXAMPLE.COM'});
 assert.equal(reg.status,202);assert.equal(reg.data.email,buyer.email);assert.equal(reg.data.demoOtp,true);assert.equal(reg.data.customer,undefined);
 const pendingCookie=cookieNamed(reg,'riwayat_verify');assert.ok(pendingCookie);assert.ok(reg.cookie.includes('HttpOnly'));assert.ok(reg.cookie.includes('SameSite=Strict'));
 assert.equal((await call('/customer/session','GET',undefined,pendingCookie)).data.customer,null);
 assert.equal((await call('/customer/orders','GET',undefined,pendingCookie)).status,401);
 assert.equal((await call('/customer/verification')).data.verification,null);
 assert.equal((await call('/customer/verification','GET',undefined,pendingCookie)).data.verification.email,buyer.email);
 assert.equal((await call('/customer/verification/verify','POST',{code:'123456'})).status,401);
 assert.equal((await verifyCode(reg,'999999')).status,400);
 assert.equal((await call('/customer/verification/resend','POST',{},pendingCookie)).status,429);
 // A pending registration cannot claim guest orders or open a session.
 const proof={orderId:guestOrderId,email:buyer.email,phone:'9876543210'};
 const guest=await call('/orders/track','POST',proof);
 assert.equal(guest.status,200);assert.equal(guest.data.status,'shipped');assert.equal(guest.data.courierName,'Test Courier');assert.equal(guest.data.trackingId,'TEST-123');
 assert.equal(guest.data.customer,undefined);assert.equal(guest.data.requestHash,undefined);
 assert.equal((await call('/orders/track','POST',{...proof,email:second.email})).status,404);
 assert.equal((await call('/orders/track','POST',{...proof,phone:'9876543211'})).status,404);
 const verified=await verifyCode(reg);assert.equal(verified.status,200);assert.deepEqual(verified.data.customer,{name:buyer.name,email:buyer.email});
 const firstCookie=cookieNamed(verified,'riwayat_customer');assert.ok(firstCookie);
 assert.equal((await verifyCode(reg)).status,401);
 assert.equal((await call('/customer/register','POST',buyer)).status,409);
 const other=await call('/customer/register','POST',second);assert.equal(other.status,202);
 const otherVerified=await verifyCode(other);assert.equal(otherVerified.status,200);
 const secondCookie=cookieNamed(otherVerified,'riwayat_customer');
 assert.equal((await call('/customer/login','POST',{email:buyer.email,password:'wrong-password'})).status,401);
 const login=await call('/customer/login','POST',{email:'TESTBUYER@example.com',password:buyer.password});
 assert.equal(login.status,200);assert.deepEqual(login.data.customer,{name:buyer.name,email:buyer.email});
 assert.equal((await call('/customer/session','GET',undefined,firstCookie)).data.customer.email,buyer.email);
 assert.equal((await call('/customer/session')).data.customer,null);
 assert.equal((await call('/customer/orders')).status,401);
 assert.equal((await call('/customer/orders','GET',undefined,true)).status,401);
 assert.equal((await call('/admin/orders','GET',undefined,firstCookie)).status,401);
 // Verification links historical orders even without the original guest cookie.
 assert.deepEqual((await call('/customer/orders','GET',undefined,firstCookie)).data.orders.map(o=>o.orderId),[guestOrderId]);
 assert.equal((await call('/customer/orders/'+guestOrderId,'GET',undefined,secondCookie)).status,404);
 assert.equal((await call('/orders/track','POST',proof)).status,404);

 const product=(await call('/products')).data[0];
 const order={customer:{name:buyer.name,email:buyer.email,phone:proof.phone,address:'Test delivery address',city:'Indore',state:'Madhya Pradesh',pin:'452001'},items:[{productId:product._id,size:product.variants[0].size,quantity:1}],requestId:randomUUID(),accountCheckout:true};
 assert.equal((await call('/orders','POST',order)).status,401);
 assert.equal((await call('/orders','POST',{...order,customer:{...order.customer,email:second.email}},firstCookie)).status,400);
 const placed=await call('/orders','POST',order,firstCookie);assert.equal(placed.status,201);
 assert.equal((await call('/orders','POST',order,firstCookie)).status,200);
 assert.equal((await call('/orders','POST',{...order,accountCheckout:false})).status,409);
 const own=await call('/customer/orders','GET',undefined,firstCookie);
 assert.equal(own.status,200);assert.equal(own.data.orders.length,2);assert.ok(own.data.orders.some(o=>o.orderId===placed.data.orderId));
 assert.equal(own.data.orders[0].customer,undefined);assert.equal(own.data.orders[0].customerId,undefined);
 assert.equal(own.data.hasMore,false);
 assert.deepEqual((await call('/customer/orders?page=2','GET',undefined,firstCookie)).data.orders,[]);
 assert.deepEqual((await call('/customer/orders','GET',undefined,secondCookie)).data.orders,[]);
 assert.equal((await call('/customer/orders/'+placed.data.orderId,'GET',undefined,secondCookie)).status,404);
 assert.equal((await call('/orders/track','POST',{...proof,orderId:placed.data.orderId})).status,404);
 const confirmed=await call('/admin/orders/'+placed.data.orderId,'PATCH',{status:'confirmed',version:0,paymentVerified:true},true);assert.equal(confirmed.status,200);
 const detail=await call('/customer/orders/'+placed.data.orderId,'GET',undefined,firstCookie);
 assert.equal(detail.status,200);assert.equal(detail.data.status,'confirmed');assert.equal(detail.data.totalPaise,placed.data.totalPaise);
 assert.equal(detail.data.courierName,'');assert.equal(detail.data.trackingId,'');
 const shipAccount=await call('/admin/orders/'+placed.data.orderId,'PATCH',{status:'shipped',version:1,courierName:'Example Courier',trackingId:'ACCOUNT-123'},true);
 assert.equal(shipAccount.status,200);
 const delivered=await call('/admin/orders/'+placed.data.orderId,'PATCH',{status:'completed',version:2},true);
 assert.equal(delivered.status,200);
 const deliveredDetail=await call('/customer/orders/'+placed.data.orderId,'GET',undefined,firstCookie);
 assert.equal(deliveredDetail.status,200);assert.equal(deliveredDetail.data.status,'completed');assert.equal(deliveredDetail.data.courierName,'Example Courier');assert.equal(deliveredDetail.data.trackingId,'ACCOUNT-123');
 // An existing guest order can be linked, but only with matching account and proof.
 assert.equal((await call('/customer/orders/claim','POST',proof,secondCookie)).status,404);
 assert.equal((await call('/customer/orders/claim','POST',{...proof,phone:'9876543211'},firstCookie)).status,404);
 const linked=await call('/customer/orders/claim','POST',proof,firstCookie);assert.equal(linked.status,200);assert.equal(linked.data.courierName,'Test Courier');assert.equal(linked.data.trackingId,'TEST-123');
 assert.equal((await call('/customer/orders/claim','POST',proof,firstCookie)).status,200);
 assert.equal((await call('/customer/orders/'+guestOrderId,'GET',undefined,firstCookie)).status,200);
 assert.equal((await call('/customer/orders','GET',undefined,firstCookie)).data.orders.length,2);
 assert.equal((await call('/customer/orders/'+guestOrderId,'GET',undefined,secondCookie)).status,404);
 assert.equal((await call('/orders/track','POST',proof)).status,404);
 const logout=await call('/customer/logout','POST',{},firstCookie);
 assert.equal(logout.status,200);assert.ok(logout.cookie.includes('riwayat_customer=;'));assert.ok(logout.cookie.includes('Expires='));
});

test('verified emails link matching guest orders regardless of browser',async()=>{
 const email='browserbuyer@example.com';
 const product=(await call('/products')).data[0];
 const makeOrder=(email)=>({customer:{name:'Browser Customer',email,phone:'9876543210',address:'Test delivery address',city:'Indore',state:'Madhya Pradesh',pin:'452001'},items:[{productId:product._id,size:product.variants[0].size,quantity:1}],requestId:randomUUID()});
 const guest=await call('/orders','POST',makeOrder('BrowserBuyer@EXAMPLE.COM'));
 assert.equal(guest.status,201);assert.ok(guest.cookie.includes('riwayat_guest='));assert.ok(guest.cookie.includes('HttpOnly'));
 const browserCookie=guest.cookie.split(';')[0];
 // Another email on the same device must not be attached to the new account.
 const different=await call('/orders','POST',makeOrder('otherbuyer@example.com'),browserCookie);
 assert.equal(different.status,201);
 const register=await call('/customer/register','POST',{name:'Browser Customer',email,password:'unique-test-password'},browserCookie);
 assert.equal(register.status,202);
 const verified=await verifyCode(register);assert.equal(verified.status,200);
 const browserAccount=cookieNamed(verified,'riwayat_customer');
 const own=(await call('/customer/orders','GET',undefined,browserAccount)).data.orders;
 assert.deepEqual(own.map(o=>o.orderId),[guest.data.orderId]);
 assert.equal((await call('/customer/orders/'+different.data.orderId,'GET',undefined,browserAccount)).status,404);
 const otherLogin=await call('/customer/login','POST',{email:'otherbuyer@example.com',password:'another-test-password'},browserCookie);
 assert.equal(otherLogin.status,200);
 const otherAccount=otherLogin.cookie.split(';')[0];
 assert.deepEqual((await call('/customer/orders','GET',undefined,otherAccount)).data.orders.map(o=>o.orderId),[different.data.orderId]);
 assert.equal((await call('/customer/orders/'+guest.data.orderId,'GET',undefined,otherAccount)).status,404);
 const admin=(await call('/admin/orders','GET',undefined,true)).data;
 assert.ok(admin.every(o=>o.guestKey===undefined&&o.guestEmail===undefined));
});


test('category migration retains legacy product references and never recreates deleted defaults',async()=>{
 const repo=await makeRepository({demo:true});
 await repo.insert('products',{_id:'legacy-product',category:'open-jodhpuri',active:true});
 await migrateCategories(repo);await migrateCategories(repo);
 assert.equal((await repo.list('categories')).length,3);
 assert.equal((await repo.get('products','legacy-product')).category,'open-jodhpuri');
 assert.equal((await repo.get('categories','open-jodhpuri')).name,'Open Jodhpuri');
 await repo.update('categories','open-jodhpuri',0,{name:'Renamed',slug:'royal-jodhpuri'});
 await repo.remove('categories','celebrity-inspired',0);
 await migrateCategories(repo);
 assert.equal((await repo.list('categories')).length,2);
 assert.equal((await repo.get('categories','open-jodhpuri')).slug,'royal-jodhpuri');
 assert.equal(await repo.get('categories','celebrity-inspired'),null);
});

test('admin categories: CRUD, slug uniqueness, version checks, product visibility and deletion protection',async()=>{
 const defaults=(await call('/categories')).data;
 assert.deepEqual(defaults.map(c=>c.slug),['open-jodhpuri','indo-western','celebrity-inspired']);
 const value={name:'Wedding Wear',slug:'wedding-wear',description:'Wedding collection',image:'/images/open-jodhpuri.webp',active:true,displayOrder:1};
 assert.equal((await call('/admin/categories')).status,401);
 assert.equal((await call('/admin/categories','POST',value)).status,401);
 assert.equal((await call('/admin/categories/open-jodhpuri','PUT',{...value,version:0})).status,401);
 assert.equal((await call('/admin/categories/open-jodhpuri','DELETE',{version:0})).status,401);
 assert.equal((await call('/admin/categories','POST',{...value,slug:'Bad Slug'},true)).status,400);
 assert.equal((await call('/admin/categories','POST',{...value,image:'javascript:alert(1)'},true)).status,400);
 assert.equal((await call('/admin/categories','POST',{...value,displayOrder:-1},true)).status,400);
 const creates=await Promise.all([call('/admin/categories','POST',value,true),call('/admin/categories','POST',value,true)]);
 assert.deepEqual(creates.map(r=>r.status).sort(),[201,409]);
 const created=creates.find(r=>r.status===201).data;
 const catPath='/admin/categories/'+created._id;
 const editable=(await call('/admin/categories','GET',undefined,true)).data;
 assert.equal(editable[0]._id,created._id);assert.equal(editable[0].version,0);
 assert.equal((await call('/categories')).data[0].slug,value.slug);
 const publicCat=(await call('/categories')).data[0];assert.equal(publicCat.version,undefined);
 assert.equal((await call(catPath,'PUT',{...value,slug:'open-jodhpuri',version:0},true)).status,409);
 const product={name:'Wedding jacket',category:created._id,description:'Test wedding outfit',pricePaise:350000,images:['/images/open-jodhpuri.webp'],variants:[{size:'40',stock:3}],active:true};
 assert.equal((await call('/admin/products','POST',{...product,category:'does-not-exist'},true)).status,400);
 const added=await call('/admin/products','POST',product,true);assert.equal(added.status,201);
 assert.equal((await call('/admin/products/'+added.data._id,'PUT',{...product,category:'unknown',version:0},true)).status,400);
 assert.equal((await call(catPath,'DELETE',{version:0},true)).status,409);
 // An edited slug never changes the stable product/category relationship.
 const edited=await call(catPath,'PUT',{...value,slug:'royal-wedding',name:'Royal Wedding',version:0},true);
 assert.equal(edited.status,200);assert.equal(edited.data._id,created._id);
 assert.equal((await call('/products')).data.find(p=>p._id===added.data._id).category,created._id);
 assert.equal((await call(catPath,'PUT',{...value,version:0},true)).status,409);
 const hidden=await call(catPath,'PUT',{...value,slug:'royal-wedding',active:false,version:1},true);assert.equal(hidden.status,200);
 assert.ok(!(await call('/categories')).data.some(c=>c._id===created._id));
 assert.ok(!(await call('/products')).data.some(p=>p._id===added.data._id));
 assert.ok((await call('/admin/products','GET',undefined,true)).data.some(p=>p._id===added.data._id));
 const order={customer:{name:'Test Customer',email:'testbuyer@example.com',phone:'9876543210',address:'Test delivery address',city:'Indore',state:'Madhya Pradesh',pin:'452001'},items:[{productId:added.data._id,size:'40',quantity:1}],requestId:randomUUID()};
 assert.equal((await call('/orders','POST',order)).status,409);
 // Hidden products still protect their category from deletion.
 assert.equal((await call('/admin/products/'+added.data._id,'PUT',{...product,active:false,version:0},true)).status,200);
 assert.equal((await call(catPath,'DELETE',{version:2},true)).status,409);
 assert.equal((await call('/admin/products/'+added.data._id,'PUT',{...product,category:'open-jodhpuri',version:1},true)).status,200);
 assert.equal((await call(catPath,'DELETE',{version:1},true)).status,409);
 assert.equal((await call(catPath,'DELETE',{version:2},true)).status,200);
 assert.ok(!(await call('/admin/categories','GET',undefined,true)).data.some(c=>c._id===created._id));
 assert.equal((await call('/products')).data.find(p=>p._id===added.data._id).category,'open-jodhpuri');
});


test('admin WebP uploads require authentication, validate format and preserve optimized bytes',async()=>{
 const image=await readFile(new URL('../public/images/open-jodhpuri.webp',import.meta.url));
 const upload=async(body,type='image/webp',auth=true)=>{
  const r=await fetch(base+'/api/admin/uploads',{method:'POST',headers:{'Content-Type':type,...(auth?{Cookie:cookie}:{})},body});
  return {status:r.status,data:await r.json()};
 };
 assert.equal((await upload(image,'image/webp',false)).status,401);
 assert.equal((await upload(image,'image/jpeg')).status,415);
 assert.equal((await upload(Buffer.from('RIFFbrokenWEBP'))).status,400);
 assert.equal((await upload(image.subarray(0,25))).status,400);
 const large=Buffer.from(image);large.writeUInt16LE(1700,26);
 assert.equal((await upload(large)).status,400);
 assert.equal((await upload(Buffer.alloc(2*1024*1024+1))).status,413);
 const saved=await upload(image);assert.equal(saved.status,200);assert.match(saved.data.url,/^\/uploads\/[a-f0-9-]+\.webp$/);
 assert.equal(saved.data.bytes,image.length);assert.equal(saved.data.width,900);assert.equal(saved.data.height,1200);
 const retrieved=await fetch(base+saved.data.url);
 assert.equal(retrieved.status,200);assert.match(retrieved.headers.get('content-type'),/image\/webp/);
 assert.deepEqual(Buffer.from(await retrieved.arrayBuffer()),image);
});

test('legacy shipped orders retain tracking on completion and can add structured details',async()=>{
 const repo=await makeRepository({demo:true});
 try{
  const legacy={_id:randomUUID(),status:'shipped',tracking:'Old Courier / OLD-123',version:0,lines:[],createdAt:new Date().toISOString()};
  await repo.insert('orders',legacy);
  const p=orderUpdateSchema.parse({status:'completed',version:0});
  const update=shippingUpdate(legacy,p);assert.deepEqual(update,{fields:{}});
  const delivered=await repo.update('orders',legacy._id,0,{status:p.status,...update.fields});
  assert.equal(delivered.tracking,legacy.tracking);
  assert.equal(customerOrder(delivered).tracking,legacy.tracking);assert.equal(customerOrder(delivered).courierName,'');assert.equal(customerOrder(delivered).trackingId,'');
  assert.ok(shippingUpdate(delivered,{status:'completed',courierName:'Old Courier'}).error);
  const corrected=shippingUpdate(delivered,orderUpdateSchema.parse({status:'completed',version:1,courierName:'Old Courier',trackingId:'OLD-123'}));
  const updated=await repo.update('orders',legacy._id,1,corrected.fields);
  assert.equal(customerOrder(updated).courierName,'Old Courier');assert.equal(customerOrder(updated).trackingId,'OLD-123');assert.equal(updated.tracking,legacy.tracking);
 }finally{await repo.close();}
});
