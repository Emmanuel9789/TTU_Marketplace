(() => {
  const params = new URLSearchParams(location.search);
  const category = params.get("category") || "";
  const search = (params.get("search") || "").trim().toLowerCase();
  const title = document.querySelector("#category-title");
  const description = document.querySelector("#category-description");
  const grid = document.querySelector("#category-listings");
  const empty = document.querySelector("#category-empty");
  const listings = (() => {
    try { const x = JSON.parse(localStorage.getItem("ttuMarketplaceListings") || "[]"); return Array.isArray(x) ? x : []; }
    catch { return []; }
  })();

  title.textContent = search ? `Search results for “${search}”` : category || "Listings";
  description.textContent = search ? "Matching student listings." : `Browse ${category} listings from TTU students.`;

  const filtered = listings.filter(item => {
    const matchesCategory = !category || String(item.category || "").toLowerCase() === category.toLowerCase();
    const searchable = `${item.title || ""} ${item.description || ""} ${item.category || ""}`.toLowerCase();
    return matchesCategory && (!search || searchable.includes(search));
  }).sort((a,b) => new Date(b.createdAt || b.dateListed || 0) - new Date(a.createdAt || a.dateListed || 0));

  if (filtered.length) filtered.forEach(item => {
    const card = document.createElement("article");
    card.className = "listing-card";
    const wrap = document.createElement("div");
    wrap.className = "listing-image";
    if (item.image) {
      const img = document.createElement("img");
      img.src = item.image; img.alt = item.title || "Product photo"; wrap.appendChild(img);
    } else {
      wrap.classList.add("image-placeholder"); wrap.textContent = "No photo available";
    }
    const name = document.createElement("strong"); name.textContent = item.title || "Untitled listing";
    const price = document.createElement("b"); price.textContent = item.price ? `$${item.price}` : "Price not set";
    const seller = document.createElement("small"); seller.textContent = item.sellerName || item.seller || "TTU student";
    card.append(wrap,name,price,seller); grid.appendChild(card);
  });
  else empty.hidden = false;
})();