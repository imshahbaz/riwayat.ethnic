export async function api<T>(url:string,options:RequestInit={}):Promise<T>{
 const response=await fetch('/api'+url,{...options,credentials:'same-origin',headers:{...(typeof options.body==='string'?{'Content-Type':'application/json'}:{}),...options.headers}});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error||'Request failed');
 return data;
}
export const json=(method:string,body:unknown):RequestInit=>({method,body:JSON.stringify(body)});
export const money=(p:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(p/100);
