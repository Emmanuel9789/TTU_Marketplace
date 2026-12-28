import { getAccessToken } from "./cognito-auth.js";

import {
  apiGetProtected,
  apiPutProtected,
  apiDeleteProtected
} from "./api.js";

const button = document.getElementById("push-device-action");
const status = document.getElementById("push-device-status");

let registration;
let applicationServerKey;
let subscription;
let subscribed = false;

async function accessToken() {
  const token = await getAccessToken();

  if (!token) {
    throw new Error("Please sign in again.");
  }

  return token;
}

function decodeKey(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);

  const encoded = (value + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  return Uint8Array.from(
    atob(encoded),
    character => character.charCodeAt(0)
  );
}

async function subscriptionId(current) {
  const bytes = new TextEncoder().encode(current.endpoint);

  const hash = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(hash))
    .map(value => value.toString(16).padStart(2, "0"))
    .join("");
}

async function refreshState() {
  subscription = await registration.pushManager.getSubscription();
  subscribed = false;

  if (subscription) {
    const id = await subscriptionId(subscription);

    const result = await apiGetProtected(
      `/push/subscriptions/${id}`,
      await accessToken()
    );

    subscribed = result.subscribed === true;
  }

  button.disabled = false;

  if (subscribed) {
    button.textContent = "Disable notifications";
    status.textContent = "Notifications enabled on this device.";
  } else if (subscription) {
    button.textContent = "Reset device subscription";
    status.textContent = "This device needs to be registered again.";
  } else {
    button.textContent = "Enable notifications";
    status.textContent = "Notifications are disabled.";

    if (Notification.permission === "denied") {
      button.disabled = true;
      status.textContent =
        "Notification access is blocked in your browser settings.";
    }
  }
}

async function initialize() {
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    status.textContent =
      "Push notifications are unavailable in this browser. Try installing the app first.";
    return;
  }

  try {
    registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error("Service worker unavailable.")),
          10000
        )
      )
    ]);

    const result = await apiGetProtected(
      "/push/public-key",
      await accessToken()
    );

    applicationServerKey = decodeKey(result.publicKey);

    await refreshState();

  } catch (error) {
    status.textContent = error.message;
    button.disabled = true;
  }
}

button.addEventListener("click", async () => {
  button.disabled = true;

  try {
    if (subscription) {
      let serverRemoved = !subscribed;

      if (subscribed) {
        try {
          const id = await subscriptionId(subscription);

          await apiDeleteProtected(
            `/push/subscriptions/${id}`,
            await accessToken()
          );

          serverRemoved = true;

        } catch {
          serverRemoved = false;
        }
      }

      await subscription.unsubscribe();

      const browserRemoved = !(
        await registration.pushManager.getSubscription()
      );

      if (!serverRemoved && !browserRemoved) {
        throw new Error("Could not disable notifications.");
      }

      await refreshState();
      return;
    }

    const created = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey
    });

    try {
      await apiPutProtected(
        "/push/subscriptions",
        created.toJSON(),
        await accessToken()
      );
    } catch (error) {
      await created.unsubscribe().catch(() => {});
      throw error;
    }

    await refreshState();

  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
  }
});

initialize();