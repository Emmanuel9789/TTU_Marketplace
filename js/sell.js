(() => {
  const form = document.querySelector("#create-listing-form");
  if (!form) return;

  const photoInput = document.querySelector("#listing-photos");
  const preview = document.querySelector("#photo-preview");
  const count = document.querySelector("#photo-count");
  const drop = document.querySelector("#photo-drop");
  const message = document.querySelector("#sell-form-message");
  let selectedFiles = [];

  function showError(text) {
    message.textContent = text;
    message.classList.remove("success");
  }
  function setFiles(files) {
    const images = Array.from(files || []).filter(file => file.type.startsWith("image/"));
    if (images.length > 5) {
      showError("You can upload a maximum of 5 photos.");
      return;
    }
    if (images.length !== (files || []).length) {
      showError("Please select image files only.");
      return;
    }
    selectedFiles = images;
    count.textContent = `${selectedFiles.length} of 5 photos selected (${Math.max(0, 3 - selectedFiles.length)} more required)`;
    preview.replaceChildren();
    selectedFiles.forEach((file, index) => {
      const figure = document.createElement("figure");
      const img = document.createElement("img");
      const caption = document.createElement("figcaption");
      const url = URL.createObjectURL(file);
      img.src = url;
      img.alt = `Selected listing photo ${index + 1}`;
      img.onload = () => URL.revokeObjectURL(url);
      caption.textContent = `Photo ${index + 1}`;
      figure.append(img, caption);
      preview.appendChild(figure);
    });
    if (selectedFiles.length < 3) showError("At least 3 photos are required before you can create a listing.");
    else message.textContent = "";
  }

  photoInput.addEventListener("change", () => setFiles(photoInput.files));
  ["dragenter", "dragover"].forEach(type => drop.addEventListener(type, event => {
    event.preventDefault(); drop.classList.add("drag-over");
  }));
  ["dragleave", "drop"].forEach(type => drop.addEventListener(type, event => {
    event.preventDefault(); drop.classList.remove("drag-over");
  }));
  drop.addEventListener("drop", event => {
    const files = Array.from(event.dataTransfer.files || []);
    try {
      const transfer = new DataTransfer();
      files.forEach(file => transfer.items.add(file));
      photoInput.files = transfer.files;
    } catch (_) { /* File selection remains available if DataTransfer is restricted. */ }
    setFiles(files);
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    const title = form.elements.title.value.trim();
    const category = form.elements.category.value;
    const priceText = form.elements.price.value;
    const price = Number(priceText);
    const condition = form.elements.condition.value;
    const description = form.elements.description.value.trim();
    const location = form.elements.location.value.trim();

    if (selectedFiles.length < 3) return showError("Please upload at least 3 photos.");
    if (selectedFiles.length > 5) return showError("You can upload a maximum of 5 photos.");
    if (!title || !category || priceText === "" || !Number.isFinite(price) || price < 0 || !condition || !description) {
      return showError("Please complete all required fields with a valid price.");
    }

    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    submit.textContent = "Creating Listing...";
    try {
      const {upload,request}=await import('./listings-api.js');
      const photos=await upload(selectedFiles);
      const listing=await request('/listings','POST',{title,category,price:price.toFixed(2),condition,description,location,...photos});
      message.textContent = "Your listing has been created successfully!";
      message.classList.add("success");
      window.location.href = "listing.html?id="+encodeURIComponent(listing.id);
    } catch (error) {
      showError(error && error.name === "QuotaExceededError"
        ? "Your browser storage is full. Please use smaller photos and try again."
        : (error.message || "We couldn't save your listing. Please try again."));
    } finally {
      submit.disabled = false;
      submit.textContent = "Create Listing";
    }
  });
})();
