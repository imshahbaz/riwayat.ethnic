import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import jwt from 'jsonwebtoken';
import {z} from 'zod';

const derive=promisify(scrypt);
const scryptOptions={N:32768,r:8,p:3,maxmem:48*1024*1024};
export const normalizeEmail=email=>email.trim().toLowerCase();
const emailSchema=z.string().trim().email().max(180).transform(normalizeEmail);
const passwordSchema=z.string().min(8,'Use at least 8 characters.').max(128);
const loginSchema=z.object({email:emailSchema,password:z.string().min(1).max(128)});
const registerSchema=z.object({name:z.string().trim().min(2).max(100),email:emailSchema,password:passwordSchema});
const lookupSchema=z.object({orderId:z.string().uuid('Invalid order reference.'),email:emailSchema,phone:z.string().regex(/^[6-9]\d{9}$/,'Enter the 10-digit checkout phone number.')});
// The browser receives a random possession token; only its hash is stored.
export const guestCookieName='riwayat_guest';
export const guestCookieOptions=cookie=>({...cookie,maxAge:30*24*60*60*1000});
export const readGuestToken=req=>typeof req.cookies[guestCookieName]==='string'&&/^[a-f0-9]{64}$/.test(req.cookies[guestCookieName])?req.cookies[guestCookieName]:null;
export const newGuestToken=()=>randomBytes(32).toString('hex');
export const guestTokenHash=token=>createHash('sha256').update(token).digest('hex');
const customerKey=email=>createHash('sha256').update(email).digest('hex');
const safeCustomer=c=>({name:c.name,email:c.email});
const equal=(a,b)=>timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());

async function hashPassword(password){
 const salt=randomBytes(16).toString('hex');
 const key=await derive(password,salt,64,scryptOptions);
 return salt+':'+key.toString('hex');
}
async function verifyPassword(password,stored){
 // Run the same expensive derivation for unknown accounts.
 const [salt,expected]=(stored||'0'.repeat(32)+':'+ '0'.repeat(128)).split(':');
 const actual=await derive(password,salt,64,scryptOptions);
 const expectedBuffer=Buffer.from(expected,'hex');
 return expectedBuffer.length===actual.length&&timingSafeEqual(actual,expectedBuffer);
}
export const customerOrder=o=>({
 orderId:o._id,status:o.status,tracking:o.tracking||'',courierName:o.courierName||'',trackingId:o.trackingId||'',createdAt:o.createdAt,updatedAt:o.updatedAt||o.createdAt,
 lines:o.lines.map(l=>({name:l.name,size:l.size,quantity:l.quantity,unitPricePaise:l.unitPricePaise,image:l.image})),
 subtotalPaise:o.subtotalPaise,shippingPaise:o.shippingPaise,totalPaise:o.totalPaise
});

export function mountCustomerRoutes(app,{repo,secret,cookie,limiter,fail}){
 const sessionCookie='riwayat_customer';
 const options={algorithms:['HS256'],issuer:'riwayat',audience:'customer'};
 const customerCookie={...cookie,maxAge:7*24*60*60*1000};
 const issue=(res,c)=>res.cookie(sessionCookie,jwt.sign({role:'customer'},secret,{algorithm:'HS256',issuer:'riwayat',audience:'customer',subject:c._id,expiresIn:'7d'}),customerCookie);
 async function getCustomer(req){
  let token;
  try{token=jwt.verify(req.cookies[sessionCookie]||'',secret,options);}catch{return null;}
  if(token.role!=='customer'||typeof token.sub!=='string'||! /^[a-f0-9]{64}$/.test(token.sub))return null;
  return await repo.get('customers',token.sub);
 }
 async function requireCustomer(req,res,next){
  const c=await getCustomer(req);
  if(!c)return fail(res,'Please sign in to view your orders.',401);
  req.customer=c;next();
 }

 async function linkBrowserOrders(req,record){
  const token=readGuestToken(req);
  if(token)await repo.claimBrowserOrders(record._id,record.email,guestTokenHash(token));
 }
 // Do not block account access if the optional linking operation fails.
 async function linkAfterAuth(req,record){
  try{await linkBrowserOrders(req,record);}catch{console.error('Unable to link browser guest orders');}
 }
 const authLimit=limiter(8,15*60*1000);
 app.post('/api/customer/register',authLimit,async(req,res)=>{
  const p=registerSchema.parse(req.body);
  const record={_id:customerKey(p.email),name:p.name,email:p.email,passwordHash:await hashPassword(p.password),createdAt:new Date().toISOString()};
  try{await repo.insert('customers',record);}
  catch(e){if(e.code===11000)return fail(res,'An account with this email already exists. Please sign in to continue.',409);throw e;}
  await linkAfterAuth(req,record);
  issue(res,record).status(201).json({customer:safeCustomer(record)});
 });
 app.post('/api/customer/login',authLimit,async(req,res)=>{
  const p=loginSchema.parse(req.body);
  const record=await repo.get('customers',customerKey(p.email));
  const matches=await verifyPassword(p.password,record?.passwordHash);
  if(!record||!matches)return fail(res,'Invalid email or password.',401);
  await linkAfterAuth(req,record);
  issue(res,record).json({customer:safeCustomer(record)});
 });
 app.post('/api/customer/logout',(_,res)=>res.clearCookie(sessionCookie,{...customerCookie,maxAge:undefined}).json({ok:true}));
 app.get('/api/customer/session',async(req,res)=>{
  const c=await getCustomer(req);res.json({customer:c?safeCustomer(c):null});
 });
 app.get('/api/customer/orders',requireCustomer,async(req,res)=>{
  const page=z.coerce.number().int().min(1).max(10000).default(1).parse(req.query.page);
  const limit=20;
  const orders=await repo.listOrdersByCustomer(req.customer._id,(page-1)*limit,limit+1);
  res.json({orders:orders.slice(0,limit).map(customerOrder),page,hasMore:orders.length>limit});
 });
 app.get('/api/customer/orders/:id',requireCustomer,async(req,res)=>{
  const id=z.string().uuid('Invalid order reference.').parse(req.params.id);
  const order=await repo.get('orders',id);
  // A reference alone never grants access to another account's orders.
  if(!order||order.customerId!==req.customer._id)return fail(res,'Order not found.',404);
  res.json(customerOrder(order));
 });
 app.post('/api/customer/orders/claim',requireCustomer,limiter(8,15*60*1000),async(req,res)=>{
  const p=lookupSchema.parse(req.body);
  const order=await repo.get('orders',p.orderId);
  if(!order||!equal(req.customer.email,p.email)||!equal(normalizeEmail(order.customer.email),p.email)||!equal(order.customer.phone,p.phone)||(order.customerId&&order.customerId!==req.customer._id))return fail(res,'No matching guest order for this account. Check your reference and checkout phone number.',404);
  if(order.customerId===req.customer._id)return res.json(customerOrder(order));
  const claimed=await repo.claimGuestOrder(order._id,req.customer._id);
  if(!claimed)return fail(res,'Unable to link order. Refresh and try again.',409);
  res.json(customerOrder(claimed));
 });
 app.post('/api/orders/track',limiter(8,15*60*1000),async(req,res)=>{
  const p=lookupSchema.parse(req.body);
  const order=await repo.get('orders',p.orderId);
  if(!order||order.customerId||!equal(normalizeEmail(order.customer.email),p.email)||!equal(order.customer.phone,p.phone))return fail(res,'No matching guest order. Check the details, or sign in for account orders.',404);
  res.json(customerOrder(order));
 });

 return getCustomer;
}
