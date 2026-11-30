import {request} from './listings-api.js';
import {signOutOfCognito} from './cognito-auth.js';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials=n=>String(n||'TTU student').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
const date=v=>new Date(v).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
let rows=[],selected=null,messages=[],cursor='',user='',busy=false,sending=false,lastTyping=0,typingTimer,typingId='',pending=null,heartbeat=0,lastInbox=0,stopped=false,lastChatPoll=0;
const path=(id,suffix)=>'/conversations/'+encodeURIComponent(id)+'/'+suffix;
function error(e){$('messaging-error').hidden=false;$('messaging-error').textContent=e.message||'Messaging unavailable';}
function avatar(el,c){el.textContent=initials(c.name);if(c.avatarUrl){const img=new Image();img.alt='';img.src=c.avatarUrl;img.onerror=()=>{el.textContent=initials(c.name);};el.replaceChildren(img);}}
function renderList(){const term=$('conversation-search').value.toLowerCase();const filtered=rows.filter(c=>(c.name+' '+c.lastMessage).toLowerCase().includes(term));$('conversation-items').innerHTML=filtered.map(c=>`<button class="conversation-row ${selected===c.id?'selected':''}" data-id="${esc(c.id)}"><span class="person-avatar"></span><span class="conversation-info"><span class="conversation-topline"><strong>${esc(c.name)}</strong><time class="conversation-time">${esc(date(c.updatedAt))}</time></span><span class="conversation-topline"><span class="conversation-preview">${esc(c.lastMessage||'Start a conversation')}</span>${c.unreadCount?`<span class="unread-count">${esc(c.unreadCount)}</span>`:''}</span></span></button>`).join('');$('conversation-items').querySelectorAll('[data-id]').forEach((el,i)=>avatar(el.querySelector('.person-avatar'),filtered[i]));$('conversation-empty').hidden=!!rows.length;$('more-conversations').hidden=!cursor;}
async function inbox(more=false){const data=await request('/conversations'+(more&&cursor?'?cursor='+encodeURIComponent(cursor):''));if(more){rows=[...new Map([...rows,...data.conversations].map(c=>[c.id,c])).values()];}else{const map=new Map(rows.map(c=>[c.id,c]));data.conversations.forEach(c=>map.set(c.id,c));rows=[...map.values()];}if(more||!cursor)cursor=data.cursor;rows.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));renderList();}
function renderMessages(scroll){const el=$('chat-messages');const old=el.scrollHeight,top=el.scrollTop;el.innerHTML=messages.map(m=>`<article class="message-bubble ${m.senderId===user?'mine':'theirs'}"><p>${esc(m.text)}</p><time>${esc(date(m.createdAt))}</time></article>`).join('');el.scrollTop=scroll?el.scrollHeight:top+el.scrollHeight-old;}
async function fetchChat(id,mode='new'){const anchor=mode==='older'?messages[0]?.id:mode==='new'?messages.at(-1)?.id:null;const suffix=anchor?'?'+(mode==='older'?'before':'after')+'='+encodeURIComponent(anchor):'';const d=await request(path(id,'messages')+suffix);if(selected!==id)return;user=d.currentUserId;const c=rows.find(x=>x.id===id);$('chat-status').textContent=d.typing?'Typing…':d.online?'Online':'Offline';$('chat-status').classList.toggle('online',d.online);if(mode==='initial')messages=[];if(d.messages.length||mode==='initial'){messages=[...new Map([...messages,...d.messages].map(m=>[m.id,m])).values()].sort((a,b)=>a.id.localeCompare(b.id));renderMessages(mode!=='older');}if(mode!=='new')$('older-messages').hidden=d.messages.length<50;if(mode!=='older'&&c&&c.unreadCount&&messages.at(-1)?.createdAt===c.updatedAt){await request(path(id,'read'),'PUT',{updatedAt:c.updatedAt});c.unreadCount=0;renderList();window.dispatchEvent(new Event('market-notifications-changed'));}}
async function openChat(id){if(sending)return;const c=rows.find(x=>x.id===id);if(!c)return;clearTimeout(typingTimer);if(typingId)request(path(typingId,'typing'),'PUT',{typing:false}).catch(()=>{});typingId='';lastTyping=0;selected=id;document.body.classList.add('conversation-open');messages=[];pending=null;$('message-input').value='';$('chat-messages').replaceChildren();$('chat-empty').hidden=true;$('active-chat').hidden=false;avatar($('chat-avatar'),c);$('chat-name').textContent=c.name;$('chat-status').textContent='Connecting…';$('chat-profile').href='seller.html?id='+encodeURIComponent(c.peerId);$('chat-listing').hidden=!c.listing;$('chat-listing').innerHTML=!c.listing?'':`<a href="listing.html?id=${esc(c.listing.id)}">${esc(c.listing.title)} · $${esc(c.listing.price)}</a>`;$('message-input').disabled=false;document.querySelector('.composer-send').disabled=false;renderList();await fetchChat(id,'initial');}
$('conversation-items').onclick=e=>{const b=e.target.closest('[data-id]');if(b)openChat(b.dataset.id).catch(error);};$('conversation-search').oninput=renderList;$('more-conversations').onclick=()=>inbox(true).catch(error);$('older-messages').onclick=()=>{if(selected&&!busy){busy=true;fetchChat(selected,'older').catch(error).finally(()=>busy=false);}};
$('message-input').oninput=()=>{if(!selected)return;const id=selected;clearTimeout(typingTimer);if(Date.now()-lastTyping>=3000&&$('message-input').value.trim()){lastTyping=Date.now();typingId=id;request(path(id,'typing'),'PUT',{typing:true}).catch(()=>{});}typingTimer=setTimeout(()=>{request(path(id,'typing'),'PUT',{typing:false}).catch(()=>{});},2500);};
$('message-form').onsubmit=async e=>{e.preventDefault();const text=$('message-input').value.trim(),id=selected;if(!id||!text||sending)return;sending=true;const btn=document.querySelector('.composer-send');btn.disabled=true;$('message-input').disabled=true;try{if(!pending||pending.text!==text||pending.id!==id)pending={text,id,message_id:crypto.randomUUID()};await request(path(id,'messages'),'POST',{text,message_id:pending.message_id});pending=null;$('message-input').value='';clearTimeout(typingTimer);request(path(id,'typing'),'PUT',{typing:false}).catch(()=>{});await fetchChat(id);await inbox();}catch(e){error(e);}finally{sending=false;btn.disabled=false;$('message-input').disabled=false;}};
async function tick(){if(stopped||document.hidden||busy||sending)return;busy=true;try{if(Date.now()-heartbeat>=60000){await request('/messaging/presence','PUT',{});heartbeat=Date.now();}if(Date.now()-lastInbox>=30000){await inbox();lastInbox=Date.now();}if(selected && Date.now()-lastChatPoll>=10000){await fetchChat(selected);lastChatPoll=Date.now();}$('messaging-error').hidden=true;}catch(e){error(e);}finally{busy=false;}}
let timer;document.querySelector('.messages-logout').onclick=async e=>{e.preventDefault();stopped=true;clearInterval(timer);await signOutOfCognito();location.replace('index.html');};document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
(async()=>{try{await inbox();lastInbox=Date.now();const params=new URLSearchParams(location.search);const target=params.get('conversation');if(target){while(!rows.some(c=>c.id===target)&&cursor)await inbox(true);if(rows.some(c=>c.id===target))await openChat(target);else throw new Error('Conversation not found');}const listing=params.get('listing'),peer=params.get('peer');if(listing||peer){const d=await request('/conversations','POST',listing?{listing_id:listing}:{peer_id:peer});await inbox();while(!rows.some(c=>c.id===d.id)&&cursor)await inbox(true);await openChat(d.id);history.replaceState(null,'','messages.html');}await tick();}catch(e){error(e);}timer=setInterval(tick,5000);})();

$('back-to-inbox').addEventListener('click',()=>{if(sending)return;document.body.classList.remove('conversation-open');selected=null;clearTimeout(typingTimer);if(typingId)request(path(typingId,'typing'),'PUT',{typing:false}).catch(()=>{});typingId='';});

// New conversation picker: search both existing indexes without leaving Messages.
const picker = $('new-message-dialog');
const pickerInput = $('new-message-query');
const pickerStatus = $('new-message-status');
const pickerResults = $('new-message-results');
const pickerMore = $('new-message-more');
let searchVersion = 0, searchTimer, searchBusy = false, starting = false;
let searchPages = [], found = new Map();
function resetPicker() {
  clearTimeout(searchTimer);
  searchVersion++;
  searchBusy = false;
  searchPages = [];
  found = new Map();
  pickerResults.replaceChildren();
  pickerMore.hidden = true;
}
$('new-message').onclick = () => {
  resetPicker();
  pickerInput.value = '';
  pickerStatus.textContent = 'Enter at least two characters.';
  picker.showModal();
  pickerInput.focus();
};
$('new-message-close').onclick = () => { if (!starting) picker.close(); };
picker.addEventListener('cancel', e => { if (starting) e.preventDefault(); });
picker.addEventListener('close', () => { resetPicker(); $('new-message').focus(); });
function showPeople() {
  pickerResults.replaceChildren();
  for (const p of found.values()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'new-message-person';
    const picture = document.createElement('span');
    picture.className = 'person-avatar';
    avatar(picture, p);
    const details = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = p.name || p.username || 'TTU student';
    const username = document.createElement('small');
    username.textContent = p.username ? '@' + p.username : '';
    details.append(name, username);
    button.append(picture, details);
    button.onclick = () => startDirect(p.id);
    pickerResults.append(button);
  }
}
async function searchPeople(version) {
  if (searchBusy || version !== searchVersion || !picker.open) return;
  searchBusy = true;
  pickerMore.hidden = true;
  pickerStatus.textContent = 'Searching…';
  const term = pickerInput.value.trim();
  const pages = searchPages.filter(p => !p.done);
  const results = await Promise.allSettled(pages.map(async page => {
    const data = await request('/people?' + new URLSearchParams({q:term, mode:page.mode, cursor:page.cursor}));
    return {page, data};
  }));
  if (version !== searchVersion || !picker.open) return;
  searchBusy = false;
  let failed = false;
  for (const result of results) {
    if (result.status === 'rejected') { failed = true; continue; }
    const {page, data} = result.value;
    for (const p of data.people) found.set(p.id, p);
    page.cursor = data.cursor || '';
    page.done = !page.cursor;
  }
  showPeople();
  pickerMore.hidden = !searchPages.some(p => !p.done);
  pickerMore.textContent = failed ? 'Retry / load more' : 'Load more';
  pickerStatus.textContent = failed ? 'Some results could not load. Please retry.' : found.size ? '' : pickerMore.hidden ? 'No matching students.' : 'No matches on this page. Load more to continue.';
}
pickerInput.oninput = () => {
  resetPicker();
  const term = pickerInput.value.trim();
  if (term.replace(/^@/, '').length < 2) { pickerStatus.textContent = 'Enter at least two characters.'; return; }
  searchPages = (term.startsWith('@') ? ['username'] : ['name', 'username']).map(mode => ({mode, cursor:'', done:false}));
  pickerStatus.textContent = 'Searching…';
  const version = searchVersion;
  searchTimer = setTimeout(() => searchPeople(version), 500);
};
pickerMore.onclick = () => searchPeople(searchVersion);
async function startDirect(peer) {
  if (starting || sending) return;
  starting = true;
  pickerInput.disabled = true;
  pickerResults.inert = true;
  pickerMore.disabled = true;
  pickerStatus.textContent = 'Opening conversation…';
  try {
    const data = await request('/conversations', 'POST', {peer_id:peer});
    await inbox();
    while (!rows.some(c => c.id === data.id) && cursor) await inbox(true);
    if (!rows.some(c => c.id === data.id)) throw new Error('Conversation not found. Please retry.');
    await openChat(data.id);
    picker.close();
    $('message-input').focus();
  } catch (e) { pickerStatus.textContent = e.message || 'Unable to open conversation.'; }
  finally { starting = false; pickerInput.disabled = false; pickerResults.inert = false; pickerMore.disabled = false; }
}
