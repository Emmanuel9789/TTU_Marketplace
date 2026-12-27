export function setupPasswordToggles() {
  document.querySelectorAll("[data-toggle]").forEach(toggle => {
    toggle.addEventListener("click", () => {
      const input = document.getElementById(toggle.dataset.toggle);
      const visible = input.type === "password";
      input.type = visible ? "text" : "password";
      toggle.textContent = visible ? "Hide" : "Show";
      toggle.setAttribute("aria-pressed", String(visible));
    });
  });
}

export function showMessage(element, text, success = false) {
  element.textContent = text;
  element.classList.toggle("success", success);
}
