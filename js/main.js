document.querySelectorAll(".toggle-password").forEach(button => {
  button.addEventListener("click", () => {
    const input = button.parentElement.querySelector("input");

    if (!input) return;

    const isHidden = input.type === "password";

    input.type = isHidden ? "text" : "password";

    button.textContent = isHidden ? "🙈" : "👁";

    button.setAttribute(
      "aria-label",
      isHidden ? "Hide password" : "Show password"
    );
  });
});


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
  status.textContent = "(demo — Firebase not connected)";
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
  button.addEventListener("click", () => {
    const saved = button.textContent.trim() === "♥";
    button.textContent = saved ? "♡" : "♥";
    button.setAttribute("aria-label", saved ? "Save item" : "Remove saved item");
  });
});
const markAllRead = document.querySelector("#mark-all-read");
if (markAllRead) markAllRead.addEventListener("click", () => {
  document.querySelectorAll(".notification").forEach(item => item.classList.add("read"));
});
const homeSearch = document.querySelector("#home-search");
if (homeSearch) homeSearch.addEventListener("submit", event => {
  event.preventDefault();
  const query = homeSearch.querySelector("input").value.trim();
  alert(query ? `Search design demo: ${query}` : "Enter a search term.");
});
