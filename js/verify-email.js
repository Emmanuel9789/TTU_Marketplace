import { confirmSignup, resendCode, normalizeEmail, isTtuEmail, PENDING_EMAIL } from "./cognito-signup.js";
import { showMessage } from "./signup-ui.js";

const form = document.getElementById("verify-form");
const emailInput = document.getElementById("verification-email");
const codeInput = document.getElementById("verification-code");
const verifyButton = document.getElementById("verify-button");
const resendButton = document.getElementById("resend-code");
const message = document.getElementById("verify-message");
let busy = false;
let resendUntil = 0;
let interval;

emailInput.value = sessionStorage.getItem(PENDING_EMAIL) || "";
codeInput.addEventListener("input", () => {
  codeInput.value = codeInput.value.replace(/[^0-9]/g, "").slice(0, 6);
});

function updateButtons() {
  verifyButton.disabled = busy;
  const remaining = Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000));
  resendButton.disabled = busy || remaining > 0;
  resendButton.textContent = remaining > 0 ? `Resend code (${remaining}s)` : "Resend code";
  if (remaining === 0 && interval) {
    clearInterval(interval);
    interval = undefined;
  }
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (busy) return;
  const email = normalizeEmail(emailInput.value);
  const code = codeInput.value.trim();
  showMessage(message, "");
  if (!isTtuEmail(email) || !/^[0-9]{6}$/.test(code)) {
    showMessage(message, "Enter your TTU email and six-digit verification code.");
    return;
  }
  busy = true;
  updateButtons();
  verifyButton.textContent = "Verifying…";
  try {
    await confirmSignup(email, code);
    sessionStorage.setItem(PENDING_EMAIL, email);
    window.location.replace("verified.html");
  } catch (error) {
    const detail = error.code === "NotAuthorizedException"
      ? "This account might already be confirmed. Try signing in on the login page."
      : error.message;
    showMessage(message, detail);
  } finally {
    busy = false;
    verifyButton.textContent = "Verify email";
    updateButtons();
  }
});

resendButton.addEventListener("click", async () => {
  if (busy || Date.now() < resendUntil) return;
  const email = normalizeEmail(emailInput.value);
  showMessage(message, "");
  if (!isTtuEmail(email)) {
    showMessage(message, "Enter a valid @ttu.edu email first.");
    emailInput.focus();
    return;
  }
  busy = true;
  updateButtons();
  try {
    const result = await resendCode(email);
    if (result.CodeDeliveryDetails?.DeliveryMedium !== "EMAIL") {
      throw new Error("Cognito did not report email delivery. Check your marketplace pool settings.");
    }
    sessionStorage.setItem(PENDING_EMAIL, email);
    codeInput.value = "";
    showMessage(message, "Cognito accepted the resend request. Check your TTU inbox and junk folder.", true);
    resendUntil = Date.now() + 30000;
    interval = setInterval(updateButtons, 1000);
    codeInput.focus();
  } catch (error) {
    showMessage(message, error.message);
  } finally {
    busy = false;
    updateButtons();
  }
});
