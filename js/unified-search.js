import { request } from './listings-api.js';

const term = (new URLSearchParams(location.search).get('search') || '').trim();
const section = document.getElementById('search-people');
const status = document.getElementById('search-people-status');
const results = document.getElementById('search-people-results');
const more = document.getElementById('search-people-more');
const seen = new Set();
const streams = (term.startsWith('@') ? ['username'] : ['name', 'username'])
  .map(mode => ({ mode, cursor: '', done: false }));
let busy = false;

function addPerson(person) {
  if (seen.has(person.id)) return;
  seen.add(person.id);
  const row = document.createElement('div');
  row.className = 'unified-person';
  const link = document.createElement('a');
  link.href = 'seller.html?id=' + encodeURIComponent(person.id);
  const avatar = document.createElement(person.avatarUrl ? 'img' : 'span');
  avatar.className = 'unified-avatar';
  if (person.avatarUrl) {
    avatar.src = person.avatarUrl;
    avatar.alt = '';
  } else {
    avatar.textContent = (person.name || person.username || 'TT').split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
    avatar.setAttribute('aria-hidden', 'true');
  }
  const info = document.createElement('span');
  const name = document.createElement('strong');
  name.textContent = person.name || person.username || 'TTU student';
  const username = document.createElement('small');
  username.textContent = person.username ? '@' + person.username : '';
  info.append(name, username);
  link.append(avatar, info);
  const message = document.createElement('a');
  message.className = 'unified-message';
  message.href = 'messages.html?peer=' + encodeURIComponent(person.id);
  message.textContent = 'Message';
  row.append(link, message);
  results.append(row);
}

async function loadPeople() {
  if (busy) return;
  busy = true;
  more.disabled = true;
  status.textContent = 'Searching people…';
  const active = streams.filter(stream => !stream.done);
  const responses = await Promise.allSettled(active.map(async stream => {
    const params = new URLSearchParams({ q: term, mode: stream.mode });
    if (stream.cursor) params.set('cursor', stream.cursor);
    const data = await request('/people?' + params);
    data.people.forEach(addPerson);
    stream.cursor = data.cursor || '';
    stream.done = !stream.cursor;
  }));
  const failed = responses.some(response => response.status === 'rejected');
  more.hidden = streams.every(stream => stream.done);
  more.textContent = failed ? 'Retry / load more people' : 'Load more people';
  status.textContent = failed ? 'Some people results could not be loaded. Please retry.' : seen.size ? '' : more.hidden ? 'No matching students.' : 'No matches on this page. Load more to continue.';
  more.disabled = false;
  busy = false;
}

if (term) {
  document.getElementById('search-listings-title').hidden = false;
  section.hidden = false;
  if (term.replace(/^@/, '').length >= 2 && term.length <= 60) {
    more.addEventListener('click', loadPeople);
    loadPeople();
  } else {
    status.textContent = 'Enter 2–60 characters to search for people.';
  }
}
