(() => {
  'use strict';
  const LISTINGS_KEY = 'ttuMarketplaceListings';
  const PROFILE_KEY = 'ttuMarketplaceProfile';
  const categories = ['Textbooks','Electronics','Furniture','Clothing','Entertainment','School Supplies','Sports & Outdoors','Appliances','Beauty & Personal Care','Services','Miscellaneous'];
  const params = new URLSearchParams(location.search);
  const keyOf = item => String(item.id ?? item.listingId ?? [item.title || '', item.createdAt || item.dateListed || '', item.sellerEmail || item.seller || ''].join('::'));
  const read = key => { try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value : []; } catch (_) { return []; } };
  const profile = () => { try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}'); } catch (_) { return {}; } };
  const write = listings => localStorage.setItem(LISTINGS_KEY, JSON.stringify(listings));
  const initials = name => { const p = String(name || '').trim().split(/\s+/).filter(Boolean); return p.length > 1 ? (p[0][0] + p[p.length - 1][0]).toUpperCase() : (p[0]?.[0] || 'T').toUpperCase(); };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let api, userId, currentItem, mineRows=[];
  const find = id => currentItem?.id===id?currentItem:null;
  const owner = item => { return item.sellerId === userId; };
  function safeEmpty(title, text, linkText, href) { return `<section class="empty-panel"><h2>${escape(title)}</h2><p>${escape(text)}</p>${linkText ? `<a href="${href}">${escape(linkText)}</a>` : ''}</section>`; }
  function renderDetail() {
    const root = document.querySelector('#listing-detail'); if (!root) return;
    const item = find(params.get('id'));
    if (!item) { root.innerHTML = `<a class="back-link" href="home.html">← Back to Marketplace</a>${safeEmpty('This listing is unavailable','It may have been removed or is no longer available.','Browse listings','home.html')}`; return; }
    const images = Array.isArray(item.images) && item.images.length ? item.images : (item.image ? [item.image] : []);
    const sellerName = item.sellerName || 'TTU student';
    const sellerPhoto = item.sellerPhoto || (owner(item) ? profile().photo : '');
    const sellerId = item.sellerId || '';
    const sold = item.status === 'sold';
    root.innerHTML = `<a class="back-link" href="home.html">← Back to listings</a><section class="detail-panel"><div class="detail-layout"><div class="photo-gallery"><img class="gallery-main" id="gallery-main" src="${escape(images[0] || '')}" alt="${escape(item.title || 'Listing photo')}" ${images.length ? '' : 'hidden'}>${images.length ? `<div class="gallery-thumbs">${images.map((src,i)=>`<button type="button" data-photo-index="${i}" aria-label="View photo ${i+1}" aria-current="${i===0}"><img src="${escape(src)}" alt="Photo ${i+1}"></button>`).join('')}</div>` : '<p class="empty-state">No photos were provided for this listing.</p>'}</div><div class="detail-info"><span class="status-pill ${sold?'sold':''}">${sold?'Sold':'Available'}</span><h1>${escape(item.title || 'Untitled listing')}</h1><div class="detail-price">$${escape(item.price ?? '')}</div><div class="detail-meta"><span class="detail-chip">${escape(item.category || 'Uncategorized')}</span><span class="detail-chip">${escape(item.condition || 'Condition not specified')}</span></div><h2>Description</h2><p class="listing-description">${escape(item.description || 'No description provided.')}</p>${item.location ? `<p><strong>Location:</strong> ${escape(item.location)}</p>` : ''}<div class="detail-actions"><button type="button" id="detail-save" class="secondary-action">${(window.isListingSaved && window.isListingSaved(item))?'♥ Saved':'♡ Save listing'}</button>${!sold && !owner(item) ? `<a href="messages.html?listing=${encodeURIComponent(keyOf(item))}" class="contact-action">Message Seller</a>` : ''}</div><div class="seller-summary"><div class="seller-avatar">${sellerPhoto?`<img src="${escape(sellerPhoto)}" alt="">`:escape(initials(sellerName))}</div><div><strong>${escape(sellerName)}</strong><br><a href="seller.html?id=${encodeURIComponent(sellerId || keyOf(item))}">View seller profile</a></div></div></div></div><section class="trust-panel"><h2>Stay safe on TTU Marketplace</h2><p>Protect yourself when arranging a transaction with another student.</p><ul><li>Meet in a busy, public campus location.</li><li>Inspect the item before paying.</li><li>Never share passwords, verification codes, or sensitive account information.</li><li>Be cautious of unusual payment requests or pressure to act quickly.</li></ul><p><strong>See something concerning?</strong> <a href="report-problem.html?listing=${encodeURIComponent(keyOf(item))}">Report this listing</a>.</p></section></section>`;
    root.querySelectorAll('[data-photo-index]').forEach(button => button.addEventListener('click',()=>{root.querySelector('#gallery-main').src=images[Number(button.dataset.photoIndex)];root.querySelectorAll('[data-photo-index]').forEach(b=>b.setAttribute('aria-current',String(b===button)));}));
    const mainPhoto = root.querySelector('#gallery-main');
    if (mainPhoto && images.length) {
      mainPhoto.tabIndex = 0; mainPhoto.setAttribute('role','button'); mainPhoto.setAttribute('aria-label','Enlarge listing photo');
      const openZoom = () => {
        let dialog = document.querySelector('#photo-zoom-dialog');
        if (!dialog) { dialog = document.createElement('dialog'); dialog.id='photo-zoom-dialog'; dialog.className='photo-zoom-dialog'; dialog.innerHTML='<button type="button" class="zoom-close" aria-label="Close enlarged photo">×</button><img alt="Enlarged listing photo">'; document.body.appendChild(dialog); dialog.querySelector('.zoom-close').addEventListener('click',()=>dialog.close()); dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();}); }
        dialog.querySelector('img').src = mainPhoto.src; dialog.querySelector('img').alt = mainPhoto.alt; if(!dialog.open) dialog.showModal();
      };
      mainPhoto.addEventListener('click',openZoom); mainPhoto.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openZoom();}});
    }
    window.bindSavedButton(root.querySelector('#detail-save'),item,true);
  }
  async function renderSeller() {
    const root=document.querySelector('#seller-profile');
    const id=params.get('id');
    if(!id) throw new Error('Missing seller ID');
    const seller=await api.sellerProfile(id);
    const name=seller.name||'TTU student';
    root.innerHTML=`<section class="detail-panel"><a class="back-link" href="home.html">← Marketplace</a><div class="public-profile-head"><div class="seller-avatar">${seller.photo?`<img src="${escape(seller.photo)}" alt="">`:escape(initials(name))}</div><div><h1>${escape(name)}</h1>${seller.username?`<p>@${escape(seller.username)}</p>`:''}<p>${escape([seller.major,seller.graduationYear].filter(Boolean).join(' · '))}</p><p>${escape(seller.activeCount)} available · ${escape(seller.soldCount)} sold</p></div></div>${seller.bio?`<p class="listing-description">${escape(seller.bio)}</p>`:''}${id!==userId?`<div class="people-actions"><a class="people-action" href="messages.html?peer=${encodeURIComponent(id)}">Message</a><button class="people-action" id="block-person" type="button">Block user</button></div>`:''}<h2>Available Listings</h2><div class="listing-grid" id="seller-listings"></div><p id="seller-listings-message" role="status"></p><button type="button" class="secondary-action" id="seller-more">Load more</button></section>`;
    root.querySelector('#block-person')?.addEventListener('click',async e=>{if(!confirm('Block this user?'))return;try{await api.request('/blocks/'+encodeURIComponent(id),'PUT',{});e.target.disabled=true;e.target.textContent='Blocked';}catch(err){alert(err.message);}});
    const grid=root.querySelector('#seller-listings');
    const msg=root.querySelector('#seller-listings-message');
    const more=root.querySelector('#seller-more');
    let cursor=null;
    async function load() {
      more.disabled=true; msg.textContent='Loading listings…';
      try {
        const result=await api.sellerListings(id,{limit:20,...(cursor?{cursor}:{})});
        result.listings.forEach(item=>grid.appendChild(window.createListingCard(item)));
        cursor=result.cursor;
        more.hidden=!cursor;
        msg.textContent=!grid.children.length&&!cursor?'No available listings.':'';
      } catch(error) { msg.textContent=error.message; }
      finally { more.disabled=false; }
    }
    more.addEventListener('click',load);
    await load();
  }
  function renderManagement() {
    const grid = document.querySelector('#my-listings-grid'); if (!grid) return;
    let mine = [...mineRows]; const statusFilter=document.querySelector('#management-status')?.value||'all'; if(statusFilter!=='all') mine=mine.filter(item=>(item.status==='sold'?'sold':'active')===statusFilter); const sort=document.querySelector('#management-sort')?.value||'newest'; const date=item=>new Date(item.createdAt||item.dateListed||0).getTime()||0; mine.sort((a,b)=>sort==='oldest'?date(a)-date(b):sort==='price-low'?Number(a.price)-Number(b.price):sort==='price-high'?Number(b.price)-Number(a.price):date(b)-date(a));
    grid.replaceChildren(); const empty=document.querySelector('#my-listings-empty'); if(empty) empty.hidden=mine.length>0;
    mine.forEach(item=>{const card=document.createElement('article');card.className='management-card';const img=document.createElement('img');img.src=(item.images&&item.images[0])||item.image||'';img.alt=item.title||'Listing photo';const body=document.createElement('div');const title=document.createElement('h3');title.textContent=item.title||'Untitled listing';const meta=document.createElement('p');meta.textContent=`$${item.price??''} · ${item.category||'Uncategorized'} · ${item.condition||'Condition not specified'}`;const status=document.createElement('span');status.className='status-pill '+(item.status==='sold'?'sold':'');status.textContent=item.status==='sold'?'Sold':'Active';body.append(title,meta,status);const actions=document.createElement('div');actions.className='management-actions';const view=document.createElement('a');view.href='listing.html?id='+encodeURIComponent(keyOf(item));view.textContent='View';const edit=document.createElement('a');edit.href='edit-listing.html?id='+encodeURIComponent(keyOf(item));edit.textContent='Edit';const sold=document.createElement('button');sold.type='button';sold.textContent=item.status==='sold'?'Mark Available':'Mark as Sold';sold.addEventListener('click',()=>mutate(sold,item,'PATCH','/status',{status:item.status==='sold'?'active':'sold'}));const del=document.createElement('button');del.type='button';del.className='danger-action';del.textContent='Delete';del.addEventListener('click',()=>{if(confirm('Delete this listing? This cannot be undone.'))mutate(del,item,'DELETE');});actions.append(view,edit,sold,del);card.append(img,body,actions);grid.appendChild(card);});
  }
  function renderEdit() {
    const form=document.querySelector('#edit-listing-form');if(!form)return;const id=params.get('id');const item=find(id);const msg=document.querySelector('#edit-message');
    if(!item || !owner(item)){form.hidden=true;msg.textContent='This listing cannot be edited from this profile.';return;}
    ['title','category','price','condition','description','location'].forEach(key=>{if(form.elements[key])form.elements[key].value=item[key]??'';});
    const photoBox=document.createElement('div');photoBox.className='wide-field';
    for(const src of item.images||[]){const img=document.createElement('img');img.src=src;img.alt='Current listing photo';img.width=100;photoBox.append(img);}
    const label=document.createElement('label');label.textContent='Replace all photos (optional, 3–5 images)';const input=document.createElement('input');input.type='file';input.accept='image/*';input.multiple=true;label.append(input);photoBox.append(label);msg.before(photoBox);
    form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;try{const data={};for(const key of ['title','category','price','condition','description','location'])data[key]=form.elements[key].value.trim();if(input.files.length)Object.assign(data,await api.upload(input.files,id));await api.request('/listings/'+encodeURIComponent(id),'PUT',data);msg.textContent='Your listing has been updated.';msg.classList.add('success');location.href='my-listings.html';}catch(error){msg.textContent=error.message;}finally{button.disabled=false;}});
  }
  document.querySelector('#management-status')?.addEventListener('change',renderManagement); document.querySelector('#management-sort')?.addEventListener('change',renderManagement);
  async function mutate(button,item,method,suffix='',data){button.disabled=true;try{const updated=await api.request('/listings/'+encodeURIComponent(item.id)+suffix,method,data);mineRows=method==='DELETE'?mineRows.filter(x=>x.id!==item.id):mineRows.map(x=>x.id===item.id?updated:x);renderManagement();}catch(error){alert(error.message);}finally{button.disabled=false;}}
  (async()=>{const root=document.querySelector('#listing-detail,#seller-profile,#my-listings-grid,#edit-message');if(!root)return;root.textContent='Loading…';try{api=await import('./listings-api.js');userId=await api.currentUser();if(document.querySelector('#seller-profile')){await renderSeller();return;}if(document.querySelector('#my-listings-grid')){mineRows=await api.all('/my-listings');renderManagement();return;}const id=params.get('id');if(!id)throw new Error('Missing listing ID');currentItem=await api.request('/listings/'+encodeURIComponent(id));root.textContent='';if(document.querySelector('#listing-detail')){try{const seller=await api.sellerProfile(currentItem.sellerId);currentItem.sellerName=seller.name||currentItem.sellerName;currentItem.sellerPhoto=seller.photo;}catch(error){console.warn('Seller profile unavailable',error.message);}}renderDetail();renderEdit();}catch(error){root.textContent=error.message;const form=document.querySelector('#edit-listing-form');if(form)form.querySelector('[type=submit]').disabled=true;}})();
})();
