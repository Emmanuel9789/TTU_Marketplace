import {request} from './listings-api.js';
const form = document.getElementById('discovery-form');
const status = document.getElementById('discovery-status');
const list = document.getElementById('blocked-people');
async function blocks() {
  const data = await request('/blocks'); list.replaceChildren();
  for (const p of data.people) {
    const row = document.createElement('div'); row.className = 'people-row';
    const name = document.createElement('span'); name.textContent = p.name;
    const button = document.createElement('button'); button.className = 'people-action'; button.textContent = 'Unblock';
    button.onclick = async () => { button.disabled = true; try { await request('/blocks/'+encodeURIComponent(p.id),'DELETE'); await blocks(); } catch(e) { status.textContent = e.message; button.disabled = false; } };
    row.append(name,button); list.append(row);
  }
  if (!data.people.length) list.textContent = 'No blocked users.';
}
for (const el of form.elements) el.disabled = true;
(async () => { try { const p = await request('/settings/discovery'); form.elements.find.value = p.find; form.elements.messages.value = p.messages; for (const el of form.elements) el.disabled = false; await blocks(); } catch(e) { status.textContent = e.message; } })();
form.onsubmit = async e => { e.preventDefault(); try { await request('/settings/discovery','PUT',{find:form.elements.find.value,messages:form.elements.messages.value}); status.textContent = 'Preferences saved.'; } catch(e) { status.textContent = e.message; } };
