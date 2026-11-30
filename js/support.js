import {request} from './listings-api.js';
const $=id=>document.getElementById(id);
const reasons={listing:['Suspected scam','Misleading listing','Prohibited item','Inappropriate content','Other'],user:['Harassment','Suspected scam','Misleading profile','Other'],conversation:['Harassment','Suspicious payment request','Inappropriate messages','Other'],technical:['Page error','Listing problem','Photo upload problem','Other']};
const form=$('report-form')||$('support-form');
const type=$('report-type');
if(!type && new URLSearchParams(location.search).get('topic')==='deletion') form.elements.topic.value='Account deletion';
if(type){
  function update(){
    $('report-reason').replaceChildren(new Option('Choose a reason',''),...(reasons[type.value]||[]).map(x=>new Option(x,x)));
    $('related-field').hidden=type.value==='technical';
    form.elements.related.required=['listing','user','conversation'].includes(type.value);
  }
  type.addEventListener('change',()=>{form.elements.related.value='';update();});
  const p=new URLSearchParams(location.search);
  for(const k of ['listing','user','conversation']) if(p.has(k)){type.value=k;form.elements.related.value=p.get(k);break;}
  update();
}
const search=$('help-search');
if(search) search.oninput=()=>{let count=0;document.querySelectorAll('.faq-item').forEach(el=>{el.hidden=!el.textContent.toLowerCase().includes(search.value.toLowerCase());if(!el.hidden)count++;});$('help-search-count').textContent=`${count} matching topics`;};
let cursor='',busy=false;
async function history(more=false){
  if(busy)return;busy=true;
  try{
    const r=await request('/support/tickets'+(more&&cursor?'?cursor='+encodeURIComponent(cursor):''));
    const root=$('ticket-history');if(!more)root.replaceChildren();
    if(!more&&!r.tickets.length)root.textContent='No submissions yet.';
    for(const t of r.tickets){const article=document.createElement('article');article.className='account-panel';const h=document.createElement('h3');h.textContent=t.reason;const p=document.createElement('p');p.textContent=t.details;const meta=document.createElement('small');meta.textContent=`${t.status} · ${new Date(t.createdAt).toLocaleString()} · ${t.ticketId}`;article.append(h,p,meta);if(t.adminResponse){const reply=document.createElement('p');reply.textContent='Support response: '+t.adminResponse;article.append(reply);}root.append(article);}
    cursor=r.cursor;$('ticket-more').hidden=!cursor;
  }catch(e){$('ticket-history').textContent=e.message;}finally{busy=false;}
}
$('ticket-more').onclick=()=>history(true);
form.addEventListener('submit',async e=>{
  e.preventDefault();const f=new FormData(form);const msg=$(type?'report-message':'support-message');const button=form.querySelector('[type=submit],button[type=submit]');button.disabled=true;
  try{const r=await request('/support/tickets','POST',{kind:type?f.get('reportType'):'support',reason:f.get(type?'reason':'topic'),details:f.get('details'),target:type?f.get('related'):''});msg.textContent='Submitted. Reference: '+r.ticketId;form.reset();if(type)type.dispatchEvent(new Event('change'));await history();}catch(err){msg.textContent=err.message;}finally{button.disabled=false;}
});
history();
