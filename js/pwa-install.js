const installSection = document.querySelector("[data-pwa-install]");

let deferredPrompt = null;
let installed = false;

if (installSection) {
  const button = installSection.querySelector("button");
  const instructions = installSection.querySelector("p");

  const isIOS =
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);

  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone === true;

  function updateVisibility() {
    installSection.hidden = installed || isStandalone();
  }

  function showInstructions() {
    instructions.textContent = isIOS
      ? "Open Safari, tap Share, then Add to Home Screen."
      : "Open your browser menu and select Install app or Add to Home Screen.";

    instructions.hidden = false;
  }

  updateVisibility();

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    updateVisibility();
  });

  button.addEventListener("click", async () => {
    if (!deferredPrompt) {
      showInstructions();
      return;
    }

    const prompt = deferredPrompt;
    deferredPrompt = null;
    button.disabled = true;

    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;

      if (choice.outcome === "accepted") {
        installed = true;
        updateVisibility();
      }
    } catch {
      showInstructions();
    } finally {
      button.disabled = false;
    }
  });

  window.addEventListener("appinstalled", () => {
    installed = true;
    deferredPrompt = null;
    updateVisibility();
  });
}