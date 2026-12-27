import { request } from "./listings-api.js";
import { signInWithCognito as signIn, forgotCognitoPassword as sendPasswordReset, clearCognitoSession } from "./cognito-auth.js";

const form = document.getElementById("login-form");
const message = document.getElementById("form-message");
const emailInput = document.getElementById("login-email");
const passwordInput = document.getElementById("login-password");
const submitButton = form.querySelector('button[type="submit"]');
const resetButton = document.getElementById("forgot-password");
const pendingEmail = sessionStorage.getItem("ttuCognitoSignupPendingEmail");
if (pendingEmail && /^[^\s@]+@ttu\.edu$/i.test(pendingEmail)) emailInput.value = pendingEmail;

resetButton.addEventListener("click", async () => {
  const email = emailInput.value.trim().toLowerCase();
  if (!/^[^\s@]+@ttu\.edu$/i.test(email)) {
    message.textContent = "Enter your @ttu.edu email above, then select Forgot password.";
    emailInput.focus();
    return;
  }
  resetButton.disabled = true;
  message.textContent = "Requesting password reset…";
  message.classList.remove("success");
  try {
    message.textContent = await sendPasswordReset(email);
    message.classList.add("success");
  } catch (error) {
    message.textContent = error.message || "Unable to reset your password right now.";
  } finally {
    resetButton.disabled = false;
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  message.textContent = "";
  message.classList.remove("success");
  submitButton.disabled = true;
  const email = emailInput.value.trim().toLowerCase();
  if (!/^[^\s@]+@ttu\.edu$/i.test(email)) {
    message.textContent = "Please sign in using your @ttu.edu email address.";
    submitButton.disabled = false;
    return;
  }
  let signedIn = false;
  try {
    const result = await signIn(email, passwordInput.value, askCode);
    signedIn = true;
    const part = result.AccessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const groups = JSON.parse(atob(part))["cognito:groups"] || [];
    if (groups.includes("Administrators")) {
      await request("/admin/session");
      sessionStorage.removeItem("ttuCognitoSignupPendingEmail");
      window.location.replace("admin.html");
      return;
    }
    await request("/profile"); // Validate live membership; recover a missing verified profile.
    sessionStorage.removeItem("ttuCognitoSignupPendingEmail");
    message.textContent = "Login successful!";
    message.classList.add("success");
    window.location.href = "home.html";
  } catch (error) {
    if (signedIn) clearCognitoSession();
    if (error.code === "UserNotConfirmedException") {
      sessionStorage.setItem("ttuCognitoSignupPendingEmail", email);
      window.location.assign("verify-email.html");
      return;
    }
    message.textContent = error.message || "Login failed. Please try again.";
  } finally {
    submitButton.disabled = false;
  }
});

function askCode() {
  return new Promise((resolve, reject) => {
    const dialog = document.getElementById("mfa-dialog");
    const form = document.getElementById("mfa-form");
    const input = document.getElementById("mfa-code");
    const error = document.getElementById("mfa-error");
    let code = null;
    form.reset();
    error.textContent = "";
    input.oninput = () => {
      input.value = input.value.replace(/[^0-9]/g, "").slice(0, 6);
      error.textContent = "";
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (!/^[0-9]{6}$/.test(input.value)) {
        error.textContent = "Enter all six digits.";
        return;
      }
      code = input.value;
      dialog.close();
    };
    dialog.querySelector(".mfa-cancel").onclick = () => dialog.close();
    dialog.addEventListener("close", () => {
      form.reset();
      if (code === null) reject(new Error("Sign-in cancelled."));
      else resolve(code);
    }, { once: true });
    dialog.showModal();
    input.focus();
  });
}
