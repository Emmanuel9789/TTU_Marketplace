const moreCategories = [
  ["School Supplies", "pencil"],
  ["Sports & Outdoors", "dumbbell"],
  ["Appliances", "refrigerator"],
  ["Beauty & Personal Care", "sparkles"],
  ["Services", "wrench"],
  ["Miscellaneous", "ellipsis"]
];

const container = document.querySelector("#other-category-grid");

moreCategories.forEach(([name, icon]) => {
  const link = document.createElement("a");
  link.className = "category-card";
  link.href = `category.html?category=${encodeURIComponent(name)}`;

  const iconElement = document.createElement("i");
  iconElement.setAttribute("data-lucide", icon);

  const title = document.createElement("strong");
  title.textContent = name;

  link.append(iconElement, title);
  container.appendChild(link);
});

if (window.lucide) {
  window.lucide.createIcons();
}
