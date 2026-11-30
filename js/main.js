/* Existing TTU Marketplace scripts remain below; category/recent listing support added. */

document.querySelectorAll(".toggle-password").forEach(button => {
  button.addEventListener("click", () => {
    const input = button.parentElement.querySelector("input");
    if (!input) return;
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    button.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
    button.classList.toggle("is-visible", isHidden);
  });
});

if (window.lucide) lucide.createIcons();

/* Marketplace listing and saved-listing support */
const savedIds = new Set();
let savedReady = null;
function loadSavedState() {
  if (!savedReady) savedReady = import('./saved-api.js').then(api=>api.savedAll()).then(rows=>{
    savedIds.clear(); rows.forEach(row=>savedIds.add(row.id));
  }).catch(error=>{savedReady=null;throw error;});
  return savedReady;
}
function getListingKey(item) { return String(item.id ?? item.listing_id ?? item.listingId); }
function isListingSaved(item) { return savedIds.has(getListingKey(item)); }
function bindSavedButton(button,item,detail=false) {
  const id=getListingKey(item);
  const update=()=>{
    const saved=savedIds.has(id);
    button.textContent=detail?(saved?'♥ Saved':'♡ Save listing'):(saved?'♥':'♡');
    button.setAttribute('aria-pressed',String(saved));
    button.setAttribute('aria-label',saved?'Remove saved item':'Save item');
    button.disabled=!saved && ['sold','unavailable'].includes(item.status);
  };
  button.disabled=true;
  loadSavedState().then(update).catch(error=>{button.title=error.message;button.disabled=false;});
  button.addEventListener('click',async()=>{
    button.disabled=true;
    try {
      await loadSavedState();
      const api=await import('./saved-api.js');
      const result=await api.setSaved(id,!savedIds.has(id));
      if(result.saved)savedIds.add(id);else savedIds.delete(id);
      document.querySelectorAll('[data-saved-id]').forEach(b=>{if(b.dataset.savedId===id)b.dispatchEvent(new Event('saved-update'));});
      document.dispatchEvent(new CustomEvent('marketplace:saved-changed'));
    }catch(error){alert(error.message||'Unable to update saved item.');}
    finally{update();}
  });
  button.dataset.savedId=id;
  button.addEventListener('saved-update',update);
}

function createListingCard(item, options = {}) {
  const card = document.createElement("article");
  card.className = "listing-card";
  card.tabIndex = 0;
  card.setAttribute("role", "link");
  card.setAttribute("aria-label", `View listing: ${item.title || "Untitled listing"}`);
  const openListing = () => { window.location.href = "listing.html?id=" + encodeURIComponent(getListingKey(item)); };
  card.addEventListener("click", event => { if (item.status !== "unavailable" && !event.target.closest("button, a")) openListing(); });
  card.addEventListener("keydown", event => { if (item.status !== "unavailable" && (event.key === "Enter" || event.key === " ") && event.target === card) { event.preventDefault(); openListing(); } });
  const imageWrap = document.createElement("div");
  imageWrap.className = "listing-image";
  if (item.image) {
    const image = document.createElement("img");
    image.src = item.image;
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = item.title || "Product photo";
    imageWrap.appendChild(image);
  } else {
    imageWrap.classList.add("image-placeholder");
    imageWrap.textContent = "No photo available";
  }
  const title = document.createElement("strong");
  title.textContent = item.title || "Untitled listing";
  const price = document.createElement("b");
  price.textContent = item.price != null && item.price !== "" ? "$" + item.price : "Price not set";
  const seller = document.createElement("small");
  seller.textContent = item.sellerName || item.seller || "TTU student";
  card.append(imageWrap, title, price, seller);
  if (item.status === "sold") { const sold = document.createElement("span"); sold.className = "status-pill sold"; sold.textContent = "Sold"; card.appendChild(sold); }

  const save = document.createElement("button");
  save.type = "button";
  save.className = "save-item";
  bindSavedButton(save,item);
  imageWrap.appendChild(save);
  return card;
}

let recentGeneration=0;
async function renderRecentlyListed() {
  const section=document.querySelector('#recently-listed'), grid=document.querySelector('#recent-listings');
  if(!section || !grid) return;
  const generation=++recentGeneration;
  section.hidden=false; grid.textContent='Loading listings…';
  try { const {page}=await import('./listings-api.js'); const result=await page('/listings',{limit:8}); if(generation!==recentGeneration)return; grid.replaceChildren(); result.listings.forEach(item=>grid.appendChild(createListingCard(item))); if(!result.listings.length)grid.textContent='No listings yet.'; }
  catch(error){if(generation===recentGeneration)grid.textContent=error.message;}
}

let savedGeneration=0, savedCursor=null, savedRows=[];
async function renderSavedListings(append=false) {
  const grid=document.querySelector('#saved-listings'), empty=document.querySelector('#saved-empty'), more=document.querySelector('#saved-more');
  if(!grid)return;
  const run=++savedGeneration;
  if(!append){savedRows=[];savedCursor=null;grid.textContent='Loading saved listings…';}
  empty.hidden=true;more.disabled=true;
  try {
    const api=await import('./saved-api.js');
    await loadSavedState();
    const result=await api.savedPage('items',savedCursor);
    if(run!==savedGeneration)return;
    savedRows.push(...result.items);savedCursor=result.cursor;
    savedRows.sort((a,b)=>String(b.savedAt).localeCompare(String(a.savedAt)));
    grid.replaceChildren();savedRows.forEach(item=>grid.appendChild(createListingCard(item)));
    empty.hidden=!!savedRows.length||!!savedCursor;more.hidden=!savedCursor;
  }catch(error){if(run===savedGeneration){grid.textContent=error.message;more.hidden=true;}}
  finally{if(run===savedGeneration)more.disabled=false;}
}

function focusHomeSearch() {
  if (location.hash !== "#search") return;
  const search = document.querySelector("#home-search input");
  if (search) {
    document.querySelector("#search")?.scrollIntoView();
    search.focus({ preventScroll: true });
  }
}

const homeSearch = document.querySelector("#home-search");
if (homeSearch) homeSearch.addEventListener("submit", event => {
  event.preventDefault();
  const input = homeSearch.querySelector("input");
  const query = input.value.trim();
  if (!query) { input.focus(); return; }
  window.location.href = "category.html?search=" + encodeURIComponent(query);
});

renderRecentlyListed();
renderSavedListings();
document.addEventListener('marketplace:saved-changed',()=>renderSavedListings());
document.querySelector('#saved-more')?.addEventListener('click',()=>renderSavedListings(true));
window.addEventListener('hashchange',focusHomeSearch);
window.addEventListener('pageshow',event=>{
  if(event.persisted)location.reload();
  focusHomeSearch();
});
focusHomeSearch();
