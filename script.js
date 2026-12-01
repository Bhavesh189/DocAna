/**
 * DocAna — chat UI.
 *
 * Sends the user's question to the DocAna backend (`POST /ask`), which
 * calls the Google Gemini API and returns a Markdown reply. Replies are
 * rendered with DocAnaLib.renderMarkdown so formatting survives, and all
 * backend text is HTML-escaped first so it can never inject markup.
 *
 * To point the app at your own backend, change BACKEND_URL below.
 */
(function () {
    "use strict";

    var BACKEND_URL = "https://backend-eta-dusky.vercel.app";
    var REQUEST_TIMEOUT_MS = 60000;

    var lib = window.DocAnaLib;

    var chatsEl = document.getElementById("chats");
    var inputEl = document.getElementById("q");
    var sendBtn = document.getElementById("send");
    var newChatBtn = document.getElementById("new-chat");
    var menuBtn = document.getElementById("menu-btn");
    var sidebar = document.getElementById("sidebar");
    var overlay = document.getElementById("overlay");
    var welcomeEl = document.getElementById("welcome");

    var pending = false;

    function scrollToBottom() {
        chatsEl.scrollTop = chatsEl.scrollHeight;
    }

    function addMessage(text, className) {
        var el = document.createElement("div");
        el.className = "msg " + className;
        el.textContent = text;
        chatsEl.appendChild(el);
        scrollToBottom();
        return el;
    }

    /** Reveal a reply in chunks, then swap in formatted Markdown. */
    function typeReply(element, text) {
        var i = 0;
        // Keep the whole animation under ~4 seconds, whatever the length.
        var chunk = Math.max(1, Math.ceil(text.length / 300));
        element.textContent = "";
        element.classList.add("typing");

        (function tick() {
            if (i < text.length) {
                element.textContent += text.slice(i, i + chunk);
                i += chunk;
                scrollToBottom();
                setTimeout(tick, 12);
            } else {
                element.classList.remove("typing");
                element.innerHTML = lib.renderMarkdown(text);
                scrollToBottom();
            }
        })();
    }

    function setBusy(busy) {
        pending = busy;
        inputEl.disabled = busy;
        sendBtn.disabled = busy;
        sendBtn.classList.toggle("busy", busy);
    }

    async function sendQuestion(question) {
        if (pending || lib.isEmptyQuestion(question)) return;
        var msg = question.trim();

        if (welcomeEl) welcomeEl.remove();
        welcomeEl = null;

        addMessage(msg, "msg-user");
        inputEl.value = "";
        autoGrow();

        var replyEl = addMessage("Thinking…", "msg-bot msg-thinking");
        setBusy(true);

        var controller = new AbortController();
        var timeoutId = setTimeout(function () {
            controller.abort();
        }, REQUEST_TIMEOUT_MS);

        try {
            var response = await fetch(BACKEND_URL + "/ask", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(lib.buildRequestBody(msg)),
                signal: controller.signal,
            });

            var data = null;
            try {
                data = await response.json();
            } catch (e) {
                data = null;
            }

            if (response.ok && data && typeof data.reply === "string" && data.reply.trim() !== "") {
                replyEl.classList.remove("msg-thinking");
                typeReply(replyEl, data.reply);
            } else {
                replyEl.classList.remove("msg-thinking");
                replyEl.classList.add("msg-error");
                replyEl.textContent = lib.errorMessageFor(response.status, data);
            }
        } catch (error) {
            replyEl.classList.remove("msg-thinking");
            replyEl.classList.add("msg-error");
            replyEl.textContent =
                error && error.name === "AbortError"
                    ? "The request took too long. Please try again."
                    : lib.errorMessageFor(0, null);
        } finally {
            clearTimeout(timeoutId);
            setBusy(false);
            inputEl.focus();
        }
    }

    function sendFromInput() {
        sendQuestion(inputEl.value);
    }

    /** Grow the textarea with its content, up to five rows. */
    function autoGrow() {
        inputEl.style.height = "auto";
        inputEl.style.height = Math.min(inputEl.scrollHeight, 132) + "px";
    }

    /** Start a fresh conversation and show the welcome card again. */
    function newChat() {
        chatsEl.innerHTML = "";
        var template = document.getElementById("welcome-template");
        if (template) {
            welcomeEl = template.content.firstElementChild.cloneNode(true);
            chatsEl.appendChild(welcomeEl);
            wireWelcome(welcomeEl);
        }
        inputEl.value = "";
        autoGrow();
        inputEl.focus();
        closeSidebar();
    }

    function wireWelcome(root) {
        root.querySelectorAll("[data-question]").forEach(function (chip) {
            chip.addEventListener("click", function () {
                sendQuestion(chip.getAttribute("data-question"));
            });
        });
    }

    function openSidebar() {
        sidebar.classList.add("open");
        overlay.classList.add("show");
        menuBtn.setAttribute("aria-expanded", "true");
    }

    function closeSidebar() {
        sidebar.classList.remove("open");
        overlay.classList.remove("show");
        menuBtn.setAttribute("aria-expanded", "false");
    }

    // --- Events -----------------------------------------------------------
    sendBtn.addEventListener("click", sendFromInput);

    inputEl.addEventListener("input", autoGrow);
    inputEl.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendFromInput();
        }
    });

    newChatBtn.addEventListener("click", newChat);
    menuBtn.addEventListener("click", function () {
        if (sidebar.classList.contains("open")) {
            closeSidebar();
        } else {
            openSidebar();
        }
    });
    overlay.addEventListener("click", closeSidebar);
    sidebar.querySelectorAll("a").forEach(function (link) {
        link.addEventListener("click", closeSidebar);
    });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") closeSidebar();
    });

    if (welcomeEl) wireWelcome(welcomeEl);
    inputEl.focus();
})();
