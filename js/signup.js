import { signup, normalizeEmail, isTtuEmail, PENDING_EMAIL } from "./cognito-signup.js";
import { setupPasswordToggles, showMessage } from "./signup-ui.js";

const form = document.getElementById("signup-form");
const emailInput = document.getElementById("signup-email");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirm-password");
const button = document.getElementById("signup-submit");
const message = document.getElementById("signup-message");
const resume = document.getElementById("resume-verification");

setupPasswordToggles();
emailInput.value = sessionStorage.getItem(PENDING_EMAIL) || "";

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  const email = normalizeEmail(emailInput.value);
  const password = passwordInput.value;
  showMessage(message, "");
  resume.hidden = true;

  if (!isTtuEmail(email)) {
    showMessage(message, "Please enter a valid @ttu.edu email address.");
    emailInput.focus();
    return;
  }
  if (password.length < 8) {
    showMessage(message, "Your password must contain at least 8 characters.");
    passwordInput.focus();
    return;
  }
  if (password !== confirmInput.value) {
    showMessage(message, "Your passwords do not match.");
    confirmInput.focus();
    return;
  }

  button.disabled = true;
  button.textContent = "Sending code…";
  try {
    const result = await signup(email, password);
    if (result.UserConfirmed !== false || result.CodeDeliveryDetails?.DeliveryMedium !== "EMAIL") {
      showMessage(message, "Unexpected signup response. Check that automatic email verification is enabled and that the pre-signup trigger does not auto-confirm users.");
      return;
    }
    sessionStorage.setItem(PENDING_EMAIL, email);
    form.reset();
    window.location.assign("verify-email.html");
  } catch (error) {
    showMessage(message, error.message);
    if (error.code === "UsernameExistsException") {
      sessionStorage.setItem(PENDING_EMAIL, email);
      resume.hidden = false;
    }
  } finally {
    button.disabled = false;
    button.textContent = "Send verification code";
  }
});
