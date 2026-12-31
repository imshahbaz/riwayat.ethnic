import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import jwt from 'jsonwebtoken';
import {z} from 'zod';
import {VerificationError} from './email-verification.js';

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

export function mountCustomerRoutes(app,{repo,secret,cookie,limiter,fail,verification}){
 const sessionCookie='riwayat_customer',verificationCookie='riwayat_verify';
 const verificationCookieOptions={...cookie,maxAge:60*60*1000};
 const options={algorithms:['HS256'],issuer:'riwayat',audience:'customer'};
 const customerCookie={...cookie,maxAge:7*24*60*60*1000};
 const issue=(res,c)=>res.cookie(sessionCookie,jwt.sign({role:'customer',emailVerified:true},secret,{algorithm:'HS256',issuer:'riwayat',audience:'customer',subject:c._id,expiresIn:'7d'}),customerCookie);
 async function getCustomer(req){
  let token;
  try{token=jwt.verify(req.cookies[sessionCookie]||'',secret,options);}catch{return null;}
  if(token.role!=='customer'||token.emailVerified!==true||typeof token.sub!=='string'||! /^[a-f0-9]{64}$/.test(token.sub))return null;
  const record=await repo.get('customers',token.sub);return record?.emailVerifiedAt?record:null;
 }
 async function requireCustomer(req,res,next){
  const c=await getCustomer(req);
  if(!c)return fail(res,'Please sign in to view your orders.',401);
  req.customer=c;next();
 }

 // Claim only unassigned orders after verified email ownership, including prior browsers.
 async function linkAfterAuth(record){
  try{await repo.claimVerifiedOrders(record._id,record.email);}catch{console.error('Unable to link verified guest orders');}
 }
 const authLimit=limiter(12,15*60*1000);
 const verificationLimit=limiter(30,15*60*1000);
 const handleVerification=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){if(e instanceof VerificationError)return fail(res,e.message,e.status);throw e;}};
 const pending=(res,result)=>res.cookie(verificationCookie,result.token,verificationCookieOptions).status(202).json(result.verification);
 app.post('/api/customer/register',authLimit,handleVerification(async(req,res)=>{
  const p=registerSchema.parse(req.body),id=customerKey(p.email);
  if(await repo.get('customers',id))return fail(res,'An account with this email already exists. Please sign in to continue.',409);
  const passwordHash=await hashPassword(p.password);
  return pending(res,await verification.start(id,{flow:'register',email:p.email,name:p.name,passwordHash}));
 }));
 app.post('/api/customer/login',authLimit,handleVerification(async(req,res)=>{
  const p=loginSchema.parse(req.body);
  const record=await repo.get('customers',customerKey(p.email));
  const matches=await verifyPassword(p.password,record?.passwordHash);
  if(!record||!matches)return fail(res,'Invalid email or password.',401);
  if(!record.emailVerifiedAt)return pending(res,await verification.start(record._id,{flow:'legacy',email:record.email,name:record.name,passwordHash:record.passwordHash}));
  await linkAfterAuth(record);
  issue(res,record).json({customer:safeCustomer(record)});
 }));
 app.get('/api/customer/verification',async(req,res)=>res.json({verification:await verification.pending(req.cookies[verificationCookie])}));
 app.post('/api/customer/verification/resend',verificationLimit,handleVerification(async(req,res)=>{
  return pending(res,await verification.resend(req.cookies[verificationCookie]));
 }));
 app.post('/api/customer/verification/cancel',(_,res)=>res.clearCookie(verificationCookie,{...verificationCookieOptions,maxAge:undefined}).json({ok:true}));
 app.post('/api/customer/verification/verify',verificationLimit,handleVerification(async(req,res)=>{
  const {code}=z.object({code:z.string().regex(/^\d{6}$/,'Enter the 6-digit verification code.')}).parse(req.body);
  const challenge=await verification.verify(req.cookies[verificationCookie],code);
  const verifiedAt=new Date().toISOString();
  let record;
  if(challenge.flow==='register'){
   record={_id:challenge._id,name:challenge.name,email:challenge.email,passwordHash:challenge.passwordHash,createdAt:verifiedAt,emailVerifiedAt:verifiedAt};
   try{await repo.insert('customers',record);}catch(e){if(e.code===11000)return fail(res,'An account with this email already exists. Please sign in to continue.',409);throw e;}
  }else{
   record=await repo.markEmailVerified(challenge._id,challenge.passwordHash,verifiedAt);
   if(!record?.emailVerifiedAt)return fail(res,'Account changed. Please sign in again.',409);
  }
  await linkAfterAuth(record);
  res.clearCookie(verificationCookie,{...verificationCookieOptions,maxAge:undefined});
  issue(res,record).json({customer:safeCustomer(record)});
 }));
 app.post('/api/customer/logout',(_,res)=>res.clearCookie(verificationCookie,{...verificationCookieOptions,maxAge:undefined}).clearCookie(sessionCookie,{...customerCookie,maxAge:undefined}).json({ok:true}));
 app.get('/api/customer/session',async(req,res)=>{
  const c=await getCustomer(req);res.json({customer:c?safeCustomer(c):null});
 });
 app.get('/api/customer/orders',requireCustomer,async(req,res)=>{
  const page=z.coerce.number().int().min(1).max(10000).default(1).parse(req.query.page);
  const limit=20;
  await linkAfterAuth(req.customer);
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
