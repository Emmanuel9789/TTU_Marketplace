import { initializeApp } from "https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js";
import {
  getAuth,
  sendSignInLinkToEmail
} from "https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCCHVucEXI3Pk-0ph5efwGVetmp7UrX0QM",
  authDomain: "ttu-marketplace-54100.firebaseapp.com",
  projectId: "ttu-marketplace-54100",
  storageBucket: "ttu-marketplace-54100.firebasestorage.app",
  messagingSenderId: "310234466155",
  appId: "1:310234466155:web:9ce6f95c0396ee75e3ae2e",
  measurementId: "G-FLCF12X7TR"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const form = document.getElementById("signup-form");
const emailInput = document.getElementById("signup-email");
const button = document.getElementById("signup-submit");
const message = document.getElementById("signup-message");
const intro = document.querySelector(".auth-flow-intro");

if (intro) {
  intro.textContent =
    "Use your Texas Tech email address. We'll send you a secure sign-in link.";
}

if (button) {
  button.textContent = "Send verification link";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = emailInput.value.trim().toLowerCase();

  message.textContent = "";
  message.className = "auth-flow-message";

  if (!/^[^\s@]+@ttu\.edu$/i.test(email)) {
    message.textContent = "Please enter a valid @ttu.edu email address.";
    emailInput.focus();
    return;
  }

  button.disabled = true;
  button.textContent = "Sending link…";

  const actionCodeSettings = {
    url: new URL("verify-email.html", window.location.href).href,
    handleCodeInApp: true
  };

  try {
    await sendSignInLinkToEmail(auth, email, actionCodeSettings);

    sessionStorage.setItem("pendingSignupEmail", email);
    window.location.href = "verify-email.html";
  } catch (error) {
    console.error("Firebase email-link error:", error);

    message.textContent = error.code === "auth/quota-exceeded" || error.code === "auth/too-many-requests"
      ? "Verification email limit reached. Please try again later."
      : error.code === "auth/unauthorized-continue-uri" || error.code === "auth/unauthorized-domain"
      ? "Email verification is temporarily unavailable. Contact support."
      : "Unable to send the verification link. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Send verification link";
  }
});
