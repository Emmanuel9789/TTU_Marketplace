import {request} from './listings-api.js';
import {requireCognitoSession, changeCognitoPassword, globalSignOutStrict} from './cognito-auth.js';
const $=id=>document.getElementById(id);
const fields={showEducation:'show-education',showBio:'show-bio',showOnline:'show-online',showTyping:'show-typing'};
const controls=Object.values(fields).map($);
const disable=v=>controls.forEach(c=>c.disabled=v);
let prefs;
disable(true);
function addRetry(target) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'profile-secondary-button';
  button.textContent = 'Retry';
  button.onclick = () => { button.disabled = true; loadPreferences(); };
  target.append(button);
}
async function loadPreferences(){try{await requireCognitoSession(); $('settings-email').textContent=sessionStorage.getItem('ttuMarketplaceEmail')||'Unavailable'; prefs=await request('/settings/privacy'); for(const [k,id] of Object.entries(fields)) $(id).checked=prefs[k]; disable(false); $('privacy-status').textContent='';}catch(e){$('privacy-status').textContent='Could not load privacy settings. '; addRetry($('privacy-status'));}}
loadPreferences();
for(const c of controls)c.addEventListener('change',async()=>{disable(true);try{prefs=await request('/settings/privacy','PUT',Object.fromEntries(Object.entries(fields).map(([k,id])=>[k,$(id).checked])));$('privacy-status').textContent='Privacy settings saved.';}catch(e){$('privacy-status').textContent=e.message;}finally{for(const [k,id] of Object.entries(fields)) $(id).checked=prefs[k];disable(false);}});
$('password-action').addEventListener('click',()=>{$('password-form').hidden=!$('password-form').hidden;});
$('password-form').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button');if(f.elements.next.value!==f.elements.confirm.value){$('password-status').textContent='Passwords do not match.';return;}b.disabled=true;try{await changeCognitoPassword(f.elements.current.value,f.elements.next.value);f.reset();$('password-status').textContent='Password changed.';}catch(err){$('password-status').textContent=err.code==='NotAuthorizedException'?'Current password incorrect or session expired.':err.message;}finally{b.disabled=false;}});
$('global-signout').addEventListener('click',async()=>{if(!confirm('Sign out of all devices?'))return;try{await globalSignOutStrict();location.replace('index.html');}catch(e){$('session-status').textContent=e.message;}});
