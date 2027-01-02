/* TradeMemo V2 page menus are plain <details>. */
(function () {
  "use strict";
  var parentWindow = window.parent;
  if (parentWindow !== window) {
    parentWindow.postMessage({ type: "tradememo:session-check", source: "handoff-v2" }, location.origin);
  }
  window.addEventListener("message", function (event) {
    if (event.origin !== location.origin || event.source !== parentWindow) return;
    if (!event.data || event.data.type !== "tradememo:session-status" || event.data.source !== "handoff-v2") return;
    if (!event.data.authenticated) return;
    document.querySelectorAll("[data-web-label][data-again]").forEach(function (el) {
      el.textContent = el.getAttribute("data-again");
    });
  });

  // Header menus (language, mobile menu): one open at a time; Escape or a click outside
  // closes them; a tap on a menu link closes the mobile menu.
  var menus = document.querySelectorAll(".head details");
  function closeAll(except) {
    menus.forEach(function (d) {
      if (d !== except) d.open = false;
    });
  }
  menus.forEach(function (d) {
    d.addEventListener("toggle", function () {
      if (d.open) closeAll(d);
      document.documentElement.classList.toggle(
        "menu-open",
        !!document.querySelector(".menu[open]")
      );
    });
  });
  document.addEventListener("click", function (e) {
    menus.forEach(function (d) {
      if (d.open && !d.contains(e.target)) d.open = false;
    });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    menus.forEach(function (d) {
      if (d.open) {
        d.open = false;
        var s = d.querySelector("summary");
        if (s) s.focus();
      }
    });
  });
  document.querySelectorAll(".menu a").forEach(function (a) {
    a.addEventListener("click", function () {
      var d = a.closest("details");
      if (d) d.open = false;
    });
  });
})();
