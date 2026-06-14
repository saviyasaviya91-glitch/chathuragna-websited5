/* =============================================================
 * Chathuranga AI — Floating launcher button.
 * Shown only when a Firebase user is signed in.
 * Clicking opens the AI tutor page.
 * Relies on the firebase compat SDK already initialized in the host page.
 * ============================================================= */
(function () {
  if (typeof firebase === "undefined" || !firebase.auth) {
    // Firebase not on this page — skip (e.g. raw static asset).
    return;
  }

  // Determine paths relative to current page.
  var inPages = location.pathname.indexOf("/pages/") !== -1;
  var aiHref = inPages ? "../ai-tutor.html" : "ai-tutor.html";
  var imgSrc = inPages ? "../images/ai-tutor.png" : "images/ai-tutor.png";
  var loginHref = inPages ? "login.html" : "pages/login.html";

  // Build the floating button.
  var btn = document.createElement("button");
  btn.className = "cai-fab";
  btn.type = "button";
  btn.setAttribute("aria-label", "Open Chathuranga AI");
  btn.innerHTML = '<img class="cai-fab-img" src="' + imgSrc + '" alt="" aria-hidden="true" /><span class="cai-fab-label">Chathuranga AI</span>';
  btn.addEventListener("click", function () {
    window.location.href = aiHref;
  });
  document.body.appendChild(btn);

  // Reveal only when user is logged in.
  firebase.auth().onAuthStateChanged(function (user) {
    if (user) {
      btn.classList.add("cai-show");
    } else {
      btn.classList.remove("cai-show");
    }
  });
})();
