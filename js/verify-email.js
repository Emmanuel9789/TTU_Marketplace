import { initializeApp } from "https://www.gstatic.com/firebasejs/13.1.0/firebase-app.js";
import {
  getAuth,
  isSignInWithEmailLink,
  signInWithEmailLink
} from "https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js";
import { verifyFirebaseEmail } from "./api.js";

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

const form = document.getElementById("verify-form");
const message = document.getElementById("verify-message");
const emailDisplay = document.getElementById("email-display");
const intro = document.querySelector(".auth-flow-intro");

// The old six-digit code form is no longer used with Firebase email links.
if (form) {
  form.hidden = true;
}

if (intro) {
  intro.textContent =
    "Check your Texas Tech inbox and open the secure sign-in link. This page will finish verifying your email automatically.";
}

async function completeEmailVerification() {
  if (!isSignInWithEmailLink(auth, window.location.href)) {
    const savedEmail = sessionStorage.getItem("pendingSignupEmail");

    if (savedEmail) {
      emailDisplay.textContent = savedEmail;
    }

    message.textContent =
      "A verification link has been sent. Open the link in your email to continue.";
    return;
  }

  const email = sessionStorage.getItem("pendingSignupEmail");

  if (!email) {
    message.textContent =
      "Your email address is missing. Please return to signup and request a new verification link.";
    return;
  }

  emailDisplay.textContent = email;
  message.textContent = "Verifying your email…";

  try {
    const credential = await signInWithEmailLink(
      auth,
      email,
      window.location.href
    );

    const firebaseIdToken = await credential.user.getIdToken(true);
    const result = await verifyFirebaseEmail(firebaseIdToken);

    if (!result.registrationTicket) {
      throw new Error("The server did not return a registration ticket.");
    }

    sessionStorage.setItem("registrationTicket", result.registrationTicket);
    sessionStorage.setItem(
      "registrationTicketExpiresAt",
      String(result.expiresAt || "")
    );

    window.location.replace("create-account.html");
  } catch (error) {
    console.error("Email verification error:", error);
    message.textContent =
      error.message ||
      "Email verification failed. Please return to signup and try again.";
  }
}

completeEmailVerification();
