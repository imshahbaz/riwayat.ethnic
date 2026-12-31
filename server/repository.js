import {MongoClient} from 'mongodb';
const copy=x=>structuredClone(x);
export async function makeRepository({demo,uri,dbName}){
 if(demo){
  const stores={products:new Map(),orders:new Map(),customers:new Map()};
  return {async list(name){return [...stores[name].values()].map(copy)},async listOrdersByCustomer(id,skip,limit){return [...stores.orders.values()].filter(o=>o.customerId===id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||b._id.localeCompare(a._id)).slice(skip,skip+limit).map(copy)},async get(name,id){const v=stores[name].get(id);return v?copy(v):null},async insert(name,value){if(stores[name].has(value._id))throw Object.assign(Error('Duplicate'),{code:11000});stores[name].set(value._id,copy(value));return copy(value)},async update(name,id,version,fields){const v=stores[name].get(id);if(!v||v.version!==version)return null;const next={...v,...copy(fields),version:version+1};stores[name].set(id,next);return copy(next)},async health(){return true},async close(){}};
 }
 const client=new MongoClient(uri,{serverSelectionTimeoutMS:10000});
 await client.connect();const db=client.db(dbName);
 await db.command({ping:1});
 return {async list(name){return db.collection(name).find({}).limit(5000).toArray()},async listOrdersByCustomer(id,skip,limit){return db.collection('orders').find({customerId:id}).sort({createdAt:-1,_id:-1}).skip(skip).limit(limit).toArray()},async get(name,id){return db.collection(name).findOne({_id:id})},async insert(name,value){await db.collection(name).insertOne(value);return value},async update(name,id,version,fields){const r=await db.collection(name).updateOne({_id:id,version},{$set:{...fields,version:version+1}});return r.matchedCount?db.collection(name).findOne({_id:id}):null},async health(){await db.command({ping:1});return true},async close(){await client.close()}};
}
