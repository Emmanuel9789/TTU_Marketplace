import { readApiResponse } from "./api-errors.js";
import { requireCognitoSession } from './cognito-auth.js';
const base = 'https://5zlby4eoak.execute-api.us-east-1.amazonaws.com/dev';
export async function request(path, method='GET', data) {
  const token = await requireCognitoSession();
  const response = await fetch(base + path, {method, headers: {Authorization: `Bearer ${token}`, 'Content-Type':'application/json'}, ...(data === undefined ? {} : {body:JSON.stringify(data)})});
  return readApiResponse(response, path);
}
export async function currentUser() {
  const token = await requireCognitoSession();
  const part = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  return JSON.parse(atob(part)).sub;
}
export async function page(path='/listings', params={}) {
  return request(path+'?'+new URLSearchParams(params));
}
export async function all(path, params={}) {
  const rows=[]; let cursor;
  do { const result=await page(path,{...params,limit:50,...(cursor?{cursor}:{})}); rows.push(...result.listings); cursor=result.cursor; } while(cursor);
  return rows;
}
async function compress(file) {
  const img=await createImageBitmap(file);
  try {
    const canvas=document.createElement('canvas'); const scale=Math.min(1,1200/Math.max(img.width,img.height));
    canvas.width=Math.max(1,Math.round(img.width*scale)); canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext('2d'); ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height);
    for (const quality of [.78,.65,.5,.35]) { const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality)); if(blob && blob.size<=2*1024*1024) return blob; }
    throw new Error('Photo is too large. Choose a smaller image.');
  } finally { img.close(); }
}
export async function upload(files,id) {
  if(files.length<3 || files.length>5) throw new Error('Choose 3–5 photos.');
  const blobs=await Promise.all(Array.from(files,compress));
  const result=await request('/listings/upload-urls','POST',{count:blobs.length,...(id?{listing_id:id}:{})});
  await Promise.all(result.uploads.map(async (entry,i)=>{const form=new FormData(); Object.entries(entry.fields).forEach(([k,v])=>form.append(k,v)); form.append('file',blobs[i],'photo.jpg'); const r=await fetch(entry.uploadUrl,{method:'POST',body:form}); if(!r.ok) throw new Error('Photo upload failed. Please retry.');}));
  return {listing_id:result.listing_id,photoKeys:result.uploads.map(x=>x.photoKey)};
}

export function sellerProfile(id) { return request('/public-profiles/'+encodeURIComponent(id)); }
export function sellerListings(id, params={}) { return page('/public-profiles/'+encodeURIComponent(id)+'/listings',params); }
