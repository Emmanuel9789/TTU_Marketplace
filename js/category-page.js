(() => {
  const params = new URLSearchParams(location.search);
  const category = params.get("category") || "";
  const search = (params.get("search") || "").trim().toLowerCase();
  const title = document.querySelector("#category-title");
  const description = document.querySelector("#category-description");
  const grid = document.querySelector("#category-listings");
  const empty = document.querySelector("#category-empty");
  if (!title || !grid) return;
  title.textContent = search ? `Search results for “${search}”` : category || "Listings";
  description.textContent = search ? "Matching listings and students." : `Browse ${category} listings from TTU students.`;
  const controls = { condition: document.querySelector('#filter-condition'), min: document.querySelector('#filter-min-price'), max: document.querySelector('#filter-max-price'), sort: document.querySelector('#sort-listings') };
  let generation=0, cursor=null, rows=[];
  const more=document.createElement('button'); more.type='button'; more.className='profile-secondary-button'; more.textContent='Load more'; more.hidden=true; grid.after(more);
  async function render(append=false) {
    const run=++generation; more.disabled=true;
    if(!append){rows=[];cursor=null;grid.textContent='Loading listings…';}
    if(empty)empty.hidden=true;
    try {
      const {page,all}=await import('./listings-api.js');
      const sort=controls.sort?.value||'newest';
      const query={limit:20,sort:sort==='oldest'?'oldest':'newest'};
      if(category)query.category=category;if(search)query.q=search;
      if(controls.condition?.value)query.condition=controls.condition.value;
      if(controls.min?.value)query.minPrice=controls.min.value;
      if(controls.max?.value)query.maxPrice=controls.max.value;
      const priceSort=sort.startsWith('price-');
      const result=priceSort?{listings:await all('/listings',query),cursor:null}:await page('/listings',{...query,...(cursor?{cursor}:{})});
      if(run!==generation)return;
      rows.push(...result.listings);cursor=result.cursor;
      if(priceSort)rows.sort((a,b)=>(Number(a.price)-Number(b.price))*(sort==='price-low'?1:-1));
      grid.replaceChildren();rows.forEach(item=>grid.appendChild(createListingCard(item)));
      if(empty){empty.hidden=rows.length>0||!!cursor;empty.textContent='No matching listings found.';}
      more.hidden=!cursor;
    }catch(error){if(run===generation){grid.textContent=error.message;more.hidden=true;}}
    finally{if(run===generation)more.disabled=false;}
  }
  more.addEventListener('click',()=>render(true));
  Object.values(controls).forEach(control => control?.addEventListener('change', ()=>render()));
  document.querySelector('#clear-listing-filters')?.addEventListener('click', () => { Object.values(controls).forEach(control => { if(control) control.value = ''; }); if(controls.sort) controls.sort.value = 'newest'; render(); });
  window.addEventListener('storage', event => { if(event.key === 'ttuMarketplaceListings') location.reload(); });
  render();
})();
