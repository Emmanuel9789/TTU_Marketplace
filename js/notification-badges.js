import {request} from './listings-api.js';
let busy=false;
export async function refreshBadges(){
 if(document.hidden||busy)return;
 busy=true;
 try{
  const counts=await request('/notifications/counts');
  for(const [href,key] of [['notification.html','notifications'],['messages.html','messages']]){
   document.querySelectorAll(`a[href="${href}"]`).forEach(a=>{
    let b=a.querySelector('.nav-bell-count,.market-unread-badge');
    if(!b){b=document.createElement('span');b.className='market-unread-badge';a.append(b);}
    b.classList.add('market-unread-badge');b.textContent=counts[key]>99?'99+':String(counts[key]);b.hidden=!counts[key];b.classList.toggle('visible',!!counts[key]);b.setAttribute('aria-label',`${counts[key]} unread ${key}`);
   });
  }
 }catch(e){console.warn('Unread counts unavailable',e);}finally{busy=false;}
}
refreshBadges();setInterval(refreshBadges,60000);document.addEventListener('visibilitychange',refreshBadges);window.addEventListener('market-notifications-changed',refreshBadges);
