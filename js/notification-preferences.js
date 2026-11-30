import {request} from './listings-api.js';
const input=document.querySelector('[data-pref="messages"]'), status=document.getElementById('notification-pref-status');
input.disabled=true;
function addRetry(target) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'profile-secondary-button';
  button.textContent = 'Retry';
  button.onclick = () => { button.disabled = true; loadPreferences(); };
  target.append(button);
}
async function loadPreferences(){try{const p=await request('/notifications/preferences');input.checked=p.messages;input.disabled=false;status.textContent='';}catch(e){status.textContent='Could not load notification settings. '; addRetry(status);}}
loadPreferences();
input.addEventListener('change',async()=>{const desired=input.checked;input.disabled=true;try{await request('/notifications/preferences','PUT',{messages:desired});status.textContent='Notification preference saved to your account.';window.dispatchEvent(new Event('market-notifications-changed'));}catch(e){input.checked=!desired;status.textContent=e.message;}finally{input.disabled=false;}});
