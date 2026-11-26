/* Existing TTU Marketplace scripts remain below; category/recent listing support added. */

document.querySelectorAll(".toggle-password").forEach(button => {
  button.addEventListener("click", () => {
    const input = button.parentElement.querySelector("input");
    if (!input) return;
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    button.textContent = isHidden ? "🙈" : "👁";
    button.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
  });
});

if (window.lucide) lucide.createIcons();

document.querySelectorAll("[data-demo-form]").forEach(form => {
  form.addEventListener("submit", event => {
    event.preventDefault();
    showMessage(form, "This is a visual demo. Firebase login will be connected later.");
  });
});

document.querySelectorAll("[data-signup-form]").forEach(form => {
  form.addEventListener("submit", event => {
    event.preventDefault();
    const email = document.querySelector("#signup-email").value.trim().toLowerCase();
    const password = document.querySelector("#signup-password").value;
    const confirm = document.querySelector("#confirm-password").value;
    if (!email.endsWith("@ttu.edu")) {
      showMessage(form, "Please use your @ttu.edu email address.");
      return;
    }
    if (password !== confirm) {
      showMessage(form, "Passwords do not match.");
      return;
    }
    sessionStorage.setItem("ttuMarketplaceEmail", email);
    window.location.href = "verify.html";
  });
});

document.querySelectorAll("[data-verify-form]").forEach(form => {
  const inputs = [...form.querySelectorAll("input")];
  inputs.forEach((input, index) => {
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\D/g, "").slice(0, 1);
      if (input.value && inputs[index + 1]) inputs[index + 1].focus();
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Backspace" && !input.value && inputs[index - 1]) inputs[index - 1].focus();
    });
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    showMessage(form, "Demo only: connect Firebase email verification to verify real codes.");
  });
});

const emailDisplay = document.querySelector("#verification-email");
if (emailDisplay) emailDisplay.textContent = sessionStorage.getItem("ttuMarketplaceEmail") || "youremail@ttu.edu";

const resend = document.querySelector("#resend-code");
if (resend) resend.addEventListener("click", () => {
  const status = document.querySelector("#resend-status");
  if (status) status.textContent = "(demo — Firebase not connected)";
});

document.querySelectorAll("[data-translate]").forEach(button => {
  button.addEventListener("click", () => {
    alert("Translation can be connected later. This button is currently a design placeholder.");
  });
});

function showMessage(form, message) {
  const target = form.parentElement.querySelector(".form-message") || form.querySelector(".form-message");
  if (target) {
    target.textContent = message;
    target.classList.remove("success");
  }
}

document.querySelectorAll(".save-item").forEach(button => {
  button.addEventListener("click", event => {
    event.preventDefault();
    const saved = button.classList.toggle("is-saved");
    button.setAttribute("aria-label", saved ? "Remove saved item" : "Save item");
    button.innerHTML = saved ? "♥" : "♡";
  });
});

/* Home page search */
const homeSearch = document.querySelector("#home-search");
if (homeSearch) homeSearch.addEventListener("submit", event => {
  event.preventDefault();
  const query = homeSearch.querySelector("input").value.trim();
  if (!query) {
    homeSearch.querySelector("input").focus();
    return;
  }
  window.location.href = "category.html?search=" + encodeURIComponent(query);
});

/* Listings are read from this browser's localStorage for this front-end demo.
   A connected backend will be needed for listings shared across users/devices. */
const LISTINGS_KEY = "ttuMarketplaceListings";
const MAIN_CATEGORIES = ["Textbooks", "Electronics", "Furniture", "Clothing", "Entertainment"];
const OTHER_CATEGORIES = ["School Supplies", "Sports & Outdoors", "Appliances", "Beauty & Personal Care", "Services", "Miscellaneous"];

function getMarketplaceListings() {
  try {
    const data = JSON.parse(localStorage.getItem(LISTINGS_KEY) || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function listingIsRecent(item) {
  const date = new Date(item.createdAt || item.dateListed || 0).getTime();
  return Number.isFinite(date) && date > 0 && Date.now() - date <= 7 * 24 * 60 * 60 * 1000;
}

function createListingCard(item) {
  const card = document.createElement("article");
  card.className = "listing-card";
  const imageWrap = document.createElement("div");
  imageWrap.className = "listing-image";
  if (item.image) {
    const image = document.createElement("img");
    image.src = item.image;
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
  return card;
}

const recentSection = document.querySelector("#recently-listed");
const recentGrid = document.querySelector("#recent-listings");
if (recentSection && recentGrid) {
  const recent = getMarketplaceListings().filter(listingIsRecent)
    .sort((a, b) => new Date(b.createdAt || b.dateListed) - new Date(a.createdAt || a.dateListed))
    .slice(0, 8);
  if (recent.length) {
    recent.forEach(item => recentGrid.appendChild(createListingCard(item)));
    recentSection.hidden = false;
  } else {
    recentSection.hidden = true;
  }
}

const markAllRead = document.querySelector("#mark-all-read");
if (markAllRead) markAllRead.addEventListener("click", () => {
  document.querySelectorAll(".notification").forEach(item => item.classList.add("read"));
});
