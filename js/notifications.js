import {request} from './listings-api.js';
const list=document.getElementById('notification-list'), controls=document.getElementById('notification-controls'), mark=document.getElementById('mark-all-read'), more=document.getElementById('notification-more'), feedback=document.getElementById('notification-feedback');
let cursor='',rows=[],busy=false;
function render(){
 list.replaceChildren();controls.hidden=!rows.some(n=>!n.read);more.hidden=!cursor;
 for(const n of rows){
  const row=document.createElement('div');row.className='notification-row'+(n.read?' is-read':'');
  const avatar=document.createElement('span');avatar.className='notification-symbol message-symbol';const initials=(n.name||'TTU student').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();avatar.textContent=initials;
  if(n.avatarUrl){const img=new Image();img.alt='';img.onerror=()=>avatar.textContent=initials;img.src=n.avatarUrl;avatar.replaceChildren(img);}
  const copy=document.createElement('a');copy.className='notification-copy';copy.href='messages.html?conversation='+encodeURIComponent(n.id);const title=document.createElement('strong');title.textContent='Message from '+n.name;const msg=document.createElement('span');msg.textContent=n.message;copy.append(title,msg);
  const time=document.createElement('time');time.textContent=new Date(n.createdAt).toLocaleString();const button=document.createElement('button');button.type='button';button.textContent='✓';button.title='Mark as read';button.setAttribute('aria-label','Mark as read');button.disabled=n.read;
  async function read(){await request('/notifications/'+encodeURIComponent(n.id)+'/read','PUT',{createdAt:n.createdAt});n.read=true;window.dispatchEvent(new Event('market-notifications-changed'));}
  button.onclick=async()=>{button.disabled=true;try{await read();render();}catch(e){feedback.textContent=e.message;button.disabled=false;}};
  copy.onclick=async e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();try{if(!n.read)await read();location.href=copy.href;}catch(err){feedback.textContent=err.message;}};
  row.append(avatar,copy,time,button);list.append(row);
 }
 feedback.textContent=rows.length?'':'No notifications yet.';
}
async function load(append=false){if(busy||document.hidden)return;busy=true;try{const d=await request('/notifications'+(append&&cursor?'?cursor='+encodeURIComponent(cursor):''));rows=append?[...new Map([...rows,...d.notifications].map(n=>[n.id,n])).values()]:d.notifications;cursor=d.cursor;render();}catch(e){feedback.textContent=e.message;}finally{busy=false;}}
mark.onclick=async()=>{mark.disabled=true;try{await request('/notifications/read-all','PUT',{});await load();window.dispatchEvent(new Event('market-notifications-changed'));}catch(e){feedback.textContent=e.message;}finally{mark.disabled=false;}};
more.onclick=()=>load(true);load();setInterval(()=>{if(rows.length<=20)load();},60000);
