import { apiPost } from "./api.js";

const email = sessionStorage.getItem("pendingSignupEmail");
const registrationTicket = sessionStorage.getItem("registrationTicket");
const registrationTicketExpiresAt = Number(
  sessionStorage.getItem("registrationTicketExpiresAt")
);

const form = document.getElementById("account-form");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirm-password");
const button = document.getElementById("create-button");
const message = document.getElementById("account-message");

const ticketIsExpired =
  !registrationTicketExpiresAt ||
  Date.now() >= registrationTicketExpiresAt * 1000;

if (
  !email ||
  !email.toLowerCase().endsWith("@ttu.edu") ||
  !registrationTicket ||
  ticketIsExpired
) {
  window.location.replace("signup.html");
} else {
  document.getElementById("account-email").textContent = email;
}

// Keep the existing show/hide password controls.
document.querySelectorAll("[data-toggle]").forEach((toggle) => {
  toggle.addEventListener("click", () => {
    const input = document.getElementById(toggle.dataset.toggle);
    const showPassword = input.type === "password";

    input.type = showPassword ? "text" : "password";
    toggle.textContent = showPassword ? "Hide" : "Show";
  });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  message.textContent = "";
  message.className = "auth-flow-message";

  if (passwordInput.value.length < 8) {
    message.textContent = "Password must contain at least 8 characters.";
    return;
  }

  if (passwordInput.value !== confirmInput.value) {
    message.textContent = "Your passwords do not match.";
    return;
  }

  button.disabled = true;
  button.textContent = "Creating account…";

  try {
    const result = await apiPost("/create-account", {
      password: passwordInput.value,
      registrationTicket
    });

    if (result.accountCreated !== true) {
      throw new Error(
        "Account creation is not ready on the server yet. Please try again later."
      );
    }

    ["pendingSignupEmail", "registrationTicket", "registrationTicketExpiresAt"]
      .forEach((key) => sessionStorage.removeItem(key));

    window.location.href = "index.html";
  } catch (error) {
    message.textContent =
      error.message || "Could not create your account. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Create account";
  }
});
