/* =============================================================
 * Chathuranga AI — Chat page logic.
 *
 * - Uses the existing Firebase Auth session (no re-login).
 * - Stores chat history per user in Firestore:
 *     users/{uid}/aiChats/{chatId}
 *       { title, createdAt, updatedAt, messages: [{role, content, ts}] }
 * - Calls the server endpoint /api/public/ai-chat which proxies to
 *   the Lovable AI Gateway (server-side LOVABLE_API_KEY).
 * - All user-rendered text is HTML-escaped to prevent XSS.
 * ============================================================= */
(function () {
  "use strict";

  // ----- DOM refs
  var $messages = document.getElementById("caiMessages");
  var $welcome  = document.getElementById("caiWelcome");
  var $welcomeText = document.getElementById("caiWelcomeText");
  var $form     = document.getElementById("caiForm");
  var $input    = document.getElementById("caiInput");
  var $send     = document.getElementById("caiSend");
  var $history  = document.getElementById("caiHistory");
  var $newChat  = document.getElementById("caiNewChat");
  var $clear    = document.getElementById("caiClear");

  // ----- State
  var currentUser = null;          // firebase user
  var currentChatId = null;        // active chat doc id
  var currentMessages = [];        // {role:'user'|'assistant', content}
  var sending = false;

  // ----- Utilities
  function esc(v) {
    if (v == null) return "";
    return String(v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  // Tiny markdown-ish formatter (bold + inline code + line breaks).
  // Operates on already-escaped strings so it cannot inject HTML.
  function fmt(escaped) {
    return escaped
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }
  function scrollBottom() { $messages.scrollTop = $messages.scrollHeight; }

  // ----- Render a message bubble
  function renderMsg(role, content, animate) {
    if ($welcome) { $welcome.style.display = "none"; }
    var wrap = document.createElement("div");
    wrap.className = "cai-msg " + (role === "user" ? "user" : "bot");
    var avatar = role === "user"
      ? '<div class="cai-msg-avatar user">🧑‍🎓</div>'
      : '<div class="cai-msg-avatar bot"><img src="images/ai-tutor.png" alt="" /></div>';
    wrap.innerHTML = avatar + '<div class="cai-bubble">' + fmt(esc(content)) + "</div>";
    if (!animate) wrap.style.animation = "none";
    $messages.appendChild(wrap);
    scrollBottom();
    return wrap;
  }

  // Typing indicator
  function showTyping() {
    var wrap = document.createElement("div");
    wrap.className = "cai-msg bot";
    wrap.id = "caiTyping";
    wrap.innerHTML =
      '<div class="cai-msg-avatar bot"><img src="images/ai-tutor.png" alt="" /></div>' +
      '<div class="cai-bubble"><span class="cai-typing"><span></span><span></span><span></span></span></div>';
    $messages.appendChild(wrap);
    scrollBottom();
  }
  function hideTyping() {
    var t = document.getElementById("caiTyping");
    if (t) t.remove();
  }

  // ----- Firestore helpers (scoped to current user)
  function userChatsRef() {
    return db.collection("users").doc(currentUser.uid).collection("aiChats");
  }

  async function loadHistoryList() {
    if (!currentUser) return;
    $history.innerHTML = '<div style="color:#9aa4b2;font-size:12px;padding:8px;">Loading…</div>';
    try {
      var snap = await userChatsRef().orderBy("updatedAt", "desc").limit(40).get();
      $history.innerHTML = "";
      if (snap.empty) {
        $history.innerHTML = '<div style="color:#9aa4b2;font-size:12px;padding:8px;">No conversations yet.</div>';
        return;
      }
      snap.forEach(function (doc) {
        var data = doc.data();
        var item = document.createElement("div");
        item.className = "cai-history-item" + (doc.id === currentChatId ? " active" : "");
        item.textContent = data.title || "Untitled chat";
        item.title = data.title || "Untitled chat";
        item.addEventListener("click", function () { openChat(doc.id); });
        $history.appendChild(item);
      });
    } catch (e) {
      console.warn("History load failed:", e);
      $history.innerHTML = '<div style="color:#9aa4b2;font-size:12px;padding:8px;">Could not load history.</div>';
    }
  }

  async function openChat(chatId) {
    try {
      var doc = await userChatsRef().doc(chatId).get();
      if (!doc.exists) return;
      var data = doc.data();
      currentChatId = chatId;
      currentMessages = Array.isArray(data.messages) ? data.messages.slice() : [];
      $messages.innerHTML = "";
      if ($welcome) $welcome.style.display = "none";
      currentMessages.forEach(function (m) { renderMsg(m.role, m.content, false); });
      loadHistoryList();
    } catch (e) {
      console.warn("Open chat failed:", e);
    }
  }

  function newChat() {
    currentChatId = null;
    currentMessages = [];
    $messages.innerHTML = "";
    if ($welcome) { $messages.appendChild($welcome); $welcome.style.display = ""; }
    loadHistoryList();
  }

  async function persistChat() {
    if (!currentUser || currentMessages.length === 0) return;
    var firstUserMsg = currentMessages.find(function (m) { return m.role === "user"; });
    var title = (firstUserMsg ? firstUserMsg.content : "New chat").slice(0, 60);
    var payload = {
      title: title,
      messages: currentMessages,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    try {
      if (!currentChatId) {
        payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
        var ref = await userChatsRef().add(payload);
        currentChatId = ref.id;
      } else {
        await userChatsRef().doc(currentChatId).set(payload, { merge: true });
      }
    } catch (e) {
      console.warn("Persist failed (check Firestore rules for users/{uid}/aiChats):", e);
    }
  }

  // ----- Send message
  async function sendMessage(text) {
    if (sending) return;
    text = (text || "").trim();
    if (!text) return;

    sending = true;
    $send.disabled = true;

    currentMessages.push({ role: "user", content: text, ts: Date.now() });
    renderMsg("user", text, true);
    $input.value = "";
    autoSize();

    showTyping();

    try {
      var token = await currentUser.getIdToken();
      var res = await fetch("/api/public/ai-chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + token,
        },
        body: JSON.stringify({
          // Send only role+content; never include UIDs/emails/tokens.
          messages: currentMessages.map(function (m) {
            return { role: m.role, content: m.content };
          }),
          studentName: currentUser.displayName || null,
        }),
      });

      hideTyping();

      if (!res.ok) {
        var errText = "Sorry — something went wrong. Please try again.";
        if (res.status === 429) errText = "⚠️ Too many requests. Please wait a moment and try again.";
        else if (res.status === 402) errText = "⚠️ AI credits exhausted. Please contact admin.";
        renderMsg("assistant", errText, true);
        return;
      }

      var data = await res.json();
      var reply = (data && data.reply) ? data.reply : "(No response)";
      currentMessages.push({ role: "assistant", content: reply, ts: Date.now() });
      renderMsg("assistant", reply, true);

      persistChat();
    } catch (e) {
      hideTyping();
      console.error(e);
      renderMsg("assistant", "⚠️ Network error. Please check your connection and try again.", true);
    } finally {
      sending = false;
      $send.disabled = $input.value.trim().length === 0;
      $input.focus();
    }
  }

  // ----- Composer behaviour
  function autoSize() {
    $input.style.height = "auto";
    $input.style.height = Math.min($input.scrollHeight, 160) + "px";
    $send.disabled = sending || $input.value.trim().length === 0;
  }
  $input.addEventListener("input", autoSize);
  $input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage($input.value);
    }
  });
  $form.addEventListener("submit", function (e) {
    e.preventDefault();
    sendMessage($input.value);
  });
  $newChat.addEventListener("click", newChat);
  $clear.addEventListener("click", function () {
    if (!confirm("Clear this conversation from view? (Saved chats remain in history.)")) return;
    newChat();
  });

  // ----- Auth gate — use the existing Firebase session
  firebase.auth().onAuthStateChanged(function (user) {
    if (!user) {
      // Not logged in → redirect to existing login page
      alert("Please login to access Chathuranga AI.");
      window.location.href = "pages/login.html";
      return;
    }
    currentUser = user;
    if ($welcomeText && user.displayName) {
      $welcomeText.innerHTML =
        "👋 Welcome back, <strong>" + esc(user.displayName) + "</strong>!<br />" +
        "Sinhala | Singlish | English භාෂා තුනෙන්ම ඔබට උදව් කළ හැකිය.<br /><br />" +
        "<strong>අද ඔබ ඉගෙන ගැනීමට කැමති මොනවාද?</strong>";
    }
    $input.focus();
    loadHistoryList();
  });
})();
