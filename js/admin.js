import { signOutOfCognito, beginAuthenticator, finishAuthenticator, authenticatorStatus, globalSignOutStrict } from './cognito-auth.js';
import { request } from './listings-api.js';
const $ = id => document.getElementById(id);
let activityRows=[];
let view='stats', cursor='', pending=null, busy=false;
function message(text){ $('feedback').textContent=text; }
function node(tag,text,parent){const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;}
function button(parent,label,fn){const b=node('button',label,parent);b.type='button';b.onclick=fn;return b;}
function field(tag,id,label,options=[]){node('label',label,$('extra')).htmlFor=id;const n=node(tag,'',$('extra'));n.id=id;n.required=true;for(const [v,t] of options){const o=node('option',t,n);o.value=v;}return n;}
function action(a,target,extra={}){pending={action:a,target,...extra};$('action-title').textContent=a+' '+target;$('reason').value='';$('extra').replaceChildren();$('action').hidden=false;if(a==='suspend'){field('select','days','Duration',[['1','1 day'],['7','7 days'],['30','30 days'],['0','Indefinite']]);}if(a==='ticket'){field('select','status','Status',[['reviewing','Reviewing'],['resolved','Resolved'],['dismissed','Dismissed']]);}if(a==='announce'){field('input','title','Title').maxLength=100;}$('action').scrollIntoView();}
function render(r){const root=$('results');if(view==='stats'){renderOverview(r);return;}for(const x of r.items|| (r.item?[r.item]:[])){if(view==='suspensions'&&!(x.moderation?.suspended&&(!x.moderation.until||Number(x.moderation.until)>Date.now()/1000)))continue;const a=node('article','',root);if(['users','suspensions'].includes(view)){node('h3',x.email||x.id,a);node('p',x.id,a);const m=x.moderation||{};node('p',m.suspended&&(!m.until||Number(m.until)>Date.now()/1000)?'Suspended':'Not suspended',a);const controls=node('div','',a);controls.className='actions';for(const k of ['suspend','reinstate','warn'])button(controls,k,()=>action(k,x.id));}else if(view==='listing'){node('h3',x.title,a);node('p',`${x.status} · ${x.listing_id}`,a);node('p',x.description||'',a);const k=x.status==='removed'?'restore':'remove';button(a,k,()=>action(k,x.listing_id));}else if(view==='tickets'){node('h3',`${x.kind}: ${x.reason}`,a);node('p',x.details,a);node('p',`Status: ${x.status} · Target: ${x.target||'—'}`,a);node('p',x.adminResponse||'',a);if(x.kind==='listing')button(a,'View listing photo',()=>thumbnail(a,x.target));button(a,'Respond / update',()=>action('ticket',x.ticketId,{pk:x.pk,sk:x.sk}));}else{node('h3',x.action,a);node('p',`${x.sk} · ${x.actor} · ${x.target}`,a);node('p',x.reason,a);}}}
async function load(append=false){if(busy)return;busy=true;try{if(!append){$('results').replaceChildren();cursor='';}const q=new URLSearchParams();if(cursor)q.set('cursor',cursor);if(['users','suspensions'].includes(view))q.set('email',$('query').value);if(view==='listing'){if(!$('query').value)return;q.set('id',$('query').value);}if(view==='ownership'||view==='preferences'){renderSettings();return;}if(view==='announce'){action('announce','marketplace');return;}const r=await request('/admin/'+(view==='suspensions'?'users':view)+'?'+q);render(r);if(view!=='stats'&&!$('results').children.length)node('p','No matching records on this page.',$('results'));cursor=r.cursor||'';$('more').hidden=!cursor;message('');}catch(e){message(e.message);}finally{busy=false;}}
function navigate(next){if(!next||busy)return;view=next;document.querySelectorAll('[data-view]').forEach(b=>{if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});$('heading').textContent=({stats:'Administrator Dashboard',users:'Users',listing:'Listings',tickets:'Reports & Support',suspensions:'Suspensions',announce:'Announcements',audit:'Activity Logs',ownership:'Ownership transfer',preferences:'Administrator settings'})[view];$('overview').hidden=view!=='stats';$('sidebar').classList.remove('open');$('menu').setAttribute('aria-expanded','false');$('query').value='';$('search').hidden=!['users','suspensions','listing'].includes(view);$('search-label').textContent=view!=='listing'?'Email prefix':'Listing ID';$('action').hidden=true;$('more').hidden=true;load();}
$('tabs').onclick=e=>navigate(e.target.closest('[data-view]')?.dataset.view);
$('bottom-nav').onclick=e=>navigate(e.target.closest('[data-view]')?.dataset.view);
$('mobile-more').onclick=()=>$('menu').click();
document.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>navigate(b.dataset.jump));
$('menu').onclick=()=>{$('menu').setAttribute('aria-expanded',String($('sidebar').classList.toggle('open')));};
$('logout').onclick=async()=>{await signOutOfCognito();location.replace('index.html');};
$('search').onsubmit=e=>{e.preventDefault();load();};$('more').onclick=()=>load(true);$('cancel').onclick=()=>{$('action').hidden=true;pending=null;};
$('action').onsubmit=async e=>{e.preventDefault();if(!pending||busy)return;const b={...pending,reason:$('reason').value};for(const k of ['days','status','title'])if($(k))b[k]=k==='days'?Number($(k).value):$(k).value;busy=true;try{await request('/admin/action','POST',b);$('action').hidden=true;pending=null;message('Changes saved.');}catch(e){message(e.message);}finally{busy=false;}if(!pending&&view!=='announce')await load();};
try{await request('/admin/session');$('dashboard').hidden=false;$('sidebar').hidden=false;$('bottom-nav').hidden=false;await load();}catch(e){message(e.message || 'Administrator access is unavailable.');}

function renderOverview(r) {
 const metrics=$('metrics'); metrics.replaceChildren();
 for(const [label,key] of [['Total users','users'],['Active listings','activeListings'],['Open reports','openReports'],['Suspended users','suspendedUsers']]) {
  const card=node('div','',metrics); card.className='metric'; node('div',label,card); node('strong',r[key]??'—',card);
 }
 if(r.stale) node('p','Statistics are being refreshed. Try again shortly.',metrics);
 activityRows=r.activity||[]; drawActivity(activityRows);
 $('health').replaceChildren();
 for(const [label,status] of Object.entries(r.health||{})) node('p',`${label}: ${status}`, $('health'));
 preview('/admin/tickets','reports',x=>[x.reason||x.kind,x.status]);
 preview('/admin/audit','audit-preview',x=>[x.action,x.sk]);
}
function drawActivity(rows) {
 const root=$('activity'); root.replaceChildren();
 rows=rows.slice(-Number($('period').value));
 if(!rows.length){node('p','No activity data available.',root);return;}
 const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 480 200'); svg.setAttribute('role','img'); svg.setAttribute('aria-label','Daily registrations and listing creations'); root.append(svg);
 const max=Math.max(1,...rows.flatMap(x=>[x.users,x.listings]));
 for(const [key,color] of [['listings','#b50920'],['users','#303640']]) {
  const line=document.createElementNS(ns,'polyline'); line.setAttribute('points',rows.map((x,i)=>`${35+i*420/Math.max(1,rows.length-1)},${170-145*x[key]/max}`).join(' ')); line.setAttribute('fill','none');line.setAttribute('stroke',color);line.setAttribute('stroke-width','3');svg.append(line);
 }
 node('p',`${rows[0].date} – ${rows.at(-1).date} · Red: listings · Black: registrations`,root);
 const details=node('details','',root);node('summary','Daily totals',details);for(const x of rows)node('p',`${x.date}: ${x.listings} listings, ${x.users} registrations`,details);
}
$('period').onchange=()=>drawActivity(activityRows);
function renderSettings(){
 const root=$('results');
 if(view==='ownership'){node('p','Administrator access is managed through account group membership.',root);return;}
 node('h3','Account security',root);
 const status=node('p','Checking authenticator status…',root); status.setAttribute('role','status');
 authenticatorStatus().then(v=>status.textContent=v?'Authenticator enabled':'Authenticator not enabled').catch(()=>status.textContent='Unable to check authenticator status.');
 const setup=button(root,'Set up authenticator',async()=>{
  if(root.querySelector('form'))return; setup.disabled=true;
  try{const result=await beginAuthenticator();const form=node('form','',root);node('p','Enter this setup key manually in your authenticator app. Keep it private.',form);const secret=node('code',result.SecretCode,form);const label=node('label','Six-digit code',form);const input=node('input','',label);input.required=true;input.pattern='[0-9]{6}';input.inputMode='numeric';const submit=node('button','Verify and enable',form);submit.type='submit';button(form,'Cancel',()=>{form.remove();setup.disabled=false;});form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await finishAuthenticator(input.value);secret.textContent='';form.remove();status.textContent='Authenticator enabled. Test sign-in before changing pool requirements.';}catch(e){status.textContent=e.message;}finally{submit.disabled=false;}};}catch(e){status.textContent=e.message;setup.disabled=false;}
 });
 button(root,'Sign out of all devices',async()=>{try{await globalSignOutStrict();location.replace('index.html');}catch(e){status.textContent=e.message;}});
 button(root,'Sign out',()=>$('logout').click());
}
async function preview(path,id,format){const root=$(id);root.replaceChildren();node('p','Loading…',root);try{const r=await request(path);root.replaceChildren();if(!r.items?.length)node('p','No records yet.',root);for(const item of (r.items||[]).slice(0,3)){const row=node('div','',root);row.className='preview-row';const [a,b]=format(item);node('strong',a||'—',row);node('p',b||'—',row).className='muted';}}catch{root.replaceChildren();node('p','Unable to load records.',root);}}

document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('sidebar').classList.contains('open')){$('sidebar').classList.remove('open');$('menu').setAttribute('aria-expanded','false');$('menu').focus();}});

async function thumbnail(root,id){
 if(root.querySelector('img'))return;
 const b=root.querySelector('button');if(b)b.disabled=true;
 try{const r=await request('/admin/listing?id='+encodeURIComponent(id));if(!r.thumbnail){node('p','No current listing photo available.',root);return;}const img=node('img','',root);img.alt='Current reported listing photo';img.loading='lazy';img.src=r.thumbnail;img.className='report-thumbnail';}catch(e){node('p','Listing photo unavailable.',root);}finally{if(b)b.disabled=false;}
}
