// Runs before the page paints, so a saved dark theme doesn't flash white.
(function () {
  var m = matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    var t;
    try {
      t = localStorage.getItem("theme");
    } catch (e) {}
    document.documentElement.dataset.theme = t === "dark" || (t !== "light" && m.matches) ? "dark" : "light";
  }
  apply();
  m.addEventListener("change", apply);
  addEventListener("theme-changed", apply);
})();
