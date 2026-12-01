/**
 * DocAna — chat UI, document library, sessions and settings.
 *
 * The app is a static frontend. Answers come from the DocAna backend
 * (`POST /ask`), which calls the Google Gemini API and returns a Markdown
 * reply. Everything else — chat sessions, uploaded documents, summaries
 * and settings — lives in localStorage on this device, so the app works
 * as a complete product without an account.
 *
 * Documents are read in the browser: text files directly, PDFs through
 * pdf.js (loaded on demand from a CDN). When a question is asked about a
 * document, the document text travels with the question so the answer is
 * grounded in that document; the document itself is never uploaded
 * anywhere except to the answering backend, as part of the question.
 *
 * To point the app at your own backend, change BACKEND_URL below, or set
 * the service address in Settings (stored on this device).
 */
(function () {
    "use strict";

    var BACKEND_URL = "https://backend-eta-dusky.vercel.app";
    var REQUEST_TIMEOUT_MS = 60000;
    var PDFJS_CDN =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    var PDFJS_WORKER_CDN =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    var SESSIONS_KEY = "docana.sessions.v1";
    var DOCS_KEY = "docana.docs.v1";
    var SETTINGS_KEY = "docana.settings.v1";
    var ACTIVE_KEY = "docana.active.v1";
    var MAX_SESSIONS = 30;
    var MAX_DOCS = 20;

    var lib = window.DocAnaLib;

    var chatsEl = document.getElementById("chats");
    var inputEl = document.getElementById("q");
    var sendBtn = document.getElementById("send");
    var newChatBtn = document.getElementById("new-chat");
    var menuBtn = document.getElementById("menu-btn");
    var sidebar = document.getElementById("sidebar");
    var overlay = document.getElementById("overlay");
    var welcomeEl = document.getElementById("welcome");
    var exportBtn = document.getElementById("export-chat");
    var sessionListEl = document.getElementById("session-list");
    var docListEl = document.getElementById("doc-list");
    var uploadBtn = document.getElementById("upload-btn");
    var fileInput = document.getElementById("file-input");
    var settingsLink = document.getElementById("settings-link");
    var docChipRow = document.getElementById("doc-chip-row");
    var docChipName = document.getElementById("doc-chip-name");
    var docChipX = document.getElementById("doc-chip-x");
    var chatView = document.getElementById("chat-view");
    var docView = document.getElementById("doc-view");
    var settingsView = document.getElementById("settings-view");

    var pending = false;
    var sessions = loadSessions();
    var docs = loadDocs();
    var settings = loadSettings();
    var activeSession = restoreActiveSession();

    /* ---------- Toasts ---------------------------------------------------- */

    var TOAST_ICON =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    var TOAST_ICON_ERROR =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>';

    /** A small dark notice at the bottom of the screen (replaces alert()). */
    function showToast(message, isError) {
        var region = document.getElementById("toast-region");
        if (!region) return;
        var toast = document.createElement("div");
        toast.className = "toast" + (isError ? " toast--error" : "");
        var icon = document.createElement("span");
        icon.innerHTML = isError ? TOAST_ICON_ERROR : TOAST_ICON;
        icon.setAttribute("aria-hidden", "true");
        var text = document.createElement("span");
        text.textContent = message;
        toast.appendChild(icon);
        toast.appendChild(text);
        toast.addEventListener("click", function () {
            dismissToast(toast);
        });
        region.appendChild(toast);
        setTimeout(function () {
            dismissToast(toast);
        }, 4200);
    }

    function dismissToast(toast) {
        if (!toast.parentNode || toast.classList.contains("toast--out")) return;
        toast.classList.add("toast--out");
        setTimeout(function () {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 220);
    }

    /* ---------- Confirm dialog (replaces confirm()) ---------------------- */

    var confirmResolve = null;

    /** Styled confirm dialog; resolves true when the action is confirmed. */
    function askConfirm(title, body, confirmLabel) {
        return new Promise(function (resolve) {
            document.getElementById("confirm-title").textContent = title;
            document.getElementById("confirm-body").textContent = body;
            document.getElementById("confirm-ok").textContent = confirmLabel || "Delete";
            confirmResolve = resolve;
            document.getElementById("confirm-overlay").classList.add("show");
            document.getElementById("confirm-cancel").focus();
        });
    }

    function closeConfirm(result) {
        document.getElementById("confirm-overlay").classList.remove("show");
        if (confirmResolve) {
            var resolve = confirmResolve;
            confirmResolve = null;
            resolve(result);
        }
    }

    /* ---------- Storage ------------------------------------------------- */

    function readJson(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    }

    function writeJson(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            return false;
        }
    }

    function loadSessions() {
        var list = readJson(SESSIONS_KEY, []);
        return Array.isArray(list) ? list : [];
    }

    function loadDocs() {
        var list = readJson(DOCS_KEY, []);
        return Array.isArray(list) ? list : [];
    }

    function loadSettings() {
        var saved = readJson(SETTINGS_KEY, {});
        return {
            displayName: typeof saved.displayName === "string" ? saved.displayName : "",
            language: saved.language === "hindi" ? "hindi" : "english",
            backendUrl: typeof saved.backendUrl === "string" ? saved.backendUrl.trim() : "",
        };
    }

    function saveSessions() {
        writeJson(SESSIONS_KEY, sessions);
    }

    function saveDocs() {
        return writeJson(DOCS_KEY, docs);
    }

    function saveSettings() {
        writeJson(SETTINGS_KEY, settings);
    }

    function backendUrl() {
        return settings.backendUrl || BACKEND_URL;
    }

    function restoreActiveSession() {
        var activeId = null;
        try {
            activeId = localStorage.getItem(ACTIVE_KEY);
        } catch (e) {
            activeId = null;
        }
        var found = null;
        if (activeId) {
            found = sessions.filter(function (s) { return s.id === activeId; })[0];
        }
        if (!found) {
            found = sessions[0] || lib.newSession();
            if (sessions.indexOf(found) === -1) sessions.unshift(found);
            saveSessions();
        }
        return found;
    }

    function setActiveSession(session) {
        activeSession = session;
        try {
            localStorage.setItem(ACTIVE_KEY, session.id);
        } catch (e) {
            /* Private mode — the chat still works, it just won't resume. */
        }
        renderChat();
        renderSessionList();
        renderDocChip();
    }

    function findDoc(id) {
        return docs.filter(function (d) { return d.id === id; })[0] || null;
    }

    /* ---------- Views --------------------------------------------------- */

    function showView(name) {
        chatView.hidden = name !== "chat";
        docView.hidden = name !== "doc";
        settingsView.hidden = name !== "settings";
        exportBtn.style.display = name === "chat" ? "" : "none";
        if (name === "settings") renderSettings();
        closeSidebar();
    }

    /* ---------- Chat rendering ------------------------------------------ */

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

    function addBotMessage(text) {
        var el = document.createElement("div");
        el.className = "msg msg-bot";
        el.innerHTML = lib.renderMarkdown(text);
        appendCopyButton(el, text);
        chatsEl.appendChild(el);
        scrollToBottom();
        return el;
    }

    var COPY_SVG =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

    /** "Copy answer" action under an assistant reply. */
    function appendCopyButton(el, text) {
        var row = document.createElement("div");
        row.className = "msg-actions";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "msg-copy";
        btn.innerHTML = COPY_SVG + "<span>Copy answer</span>";
        btn.addEventListener("click", function () {
            copyText(text, btn);
        });
        row.appendChild(btn);
        el.appendChild(row);
    }

    function copyText(text, btn) {
        var label = btn.querySelector("span");
        function done() {
            if (label) label.textContent = "Copied";
            showToast("Answer copied to the clipboard.");
            setTimeout(function () {
                if (label) label.textContent = "Copy answer";
            }, 2000);
        }
        function fallbackCopy() {
            try {
                var area = document.createElement("textarea");
                area.value = text;
                area.style.position = "fixed";
                area.style.opacity = "0";
                document.body.appendChild(area);
                area.select();
                document.execCommand("copy");
                document.body.removeChild(area);
                done();
            } catch (e) {
                showToast("Copy did not work in this browser — select the text to copy it.", true);
            }
        }
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done, fallbackCopy);
            } else {
                fallbackCopy();
            }
        } catch (e) {
            fallbackCopy();
        }
    }

    /** Animated "thinking" bubble shown while the backend answers. */
    function addThinkingMessage() {
        var el = document.createElement("div");
        el.className = "msg msg-bot msg-thinking";
        el.setAttribute("role", "status");
        el.setAttribute("aria-label", "DocAna is thinking");
        el.innerHTML =
            '<span class="thinking-dots" aria-hidden="true"><span></span><span></span><span></span></span>';
        chatsEl.appendChild(el);
        scrollToBottom();
        return el;
    }

    /** Render the active session: its messages, or the welcome card. */
    function renderChat() {
        chatsEl.innerHTML = "";
        welcomeEl = null;
        if (!activeSession.messages || activeSession.messages.length === 0) {
            var template = document.getElementById("welcome-template");
            if (template) {
                welcomeEl = template.content.firstElementChild.cloneNode(true);
                chatsEl.appendChild(welcomeEl);
                wireWelcome(welcomeEl);
            }
        } else {
            activeSession.messages.forEach(function (m) {
                if (m.role === "user") addMessage(m.text, "msg-user");
                else addBotMessage(m.text);
            });
        }
        renderDocChip();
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
                appendCopyButton(element, text);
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

    /** The prompt actually sent: plain, grounded in a document, or both. */
    function promptFor(question) {
        var doc = activeSession.docId ? findDoc(activeSession.docId) : null;
        if (doc) {
            return lib.buildGroundedQuestion(doc.name, doc.text, question, settings.language);
        }
        if (settings.language === "hindi") {
            return question + "\n\n" + lib.languageInstruction("hindi");
        }
        return question;
    }

    async function sendQuestion(question) {
        if (pending || lib.isEmptyQuestion(question)) return;
        var msg = question.trim();

        if (welcomeEl) welcomeEl.remove();
        welcomeEl = null;

        addMessage(msg, "msg-user");
        activeSession.messages.push({ role: "user", text: msg, at: new Date().toISOString() });
        activeSession.title = lib.sessionTitleFor(activeSession.messages);
        activeSession.updatedAt = new Date().toISOString();
        saveSessions();
        renderSessionList();

        inputEl.value = "";
        autoGrow();

        var replyEl = addThinkingMessage();
        setBusy(true);

        var controller = new AbortController();
        var timeoutId = setTimeout(function () {
            controller.abort();
        }, REQUEST_TIMEOUT_MS);

        try {
            var response = await fetch(backendUrl() + "/ask", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(lib.buildRequestBody(promptFor(msg))),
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
                activeSession.messages.push({ role: "bot", text: data.reply, at: new Date().toISOString() });
                activeSession.updatedAt = new Date().toISOString();
                saveSessions();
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
        var session = lib.newSession();
        sessions.unshift(session);
        if (sessions.length > MAX_SESSIONS) sessions.length = MAX_SESSIONS;
        saveSessions();
        setActiveSession(session);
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
        var upload = root.querySelector("#welcome-upload-btn");
        if (upload) upload.addEventListener("click", openFilePicker);
    }

    /* ---------- Sessions list ------------------------------------------- */

    function renderSessionList() {
        sessionListEl.innerHTML = "";
        sessions.forEach(function (session) {
            var li = document.createElement("li");
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "session-item" + (session.id === activeSession.id ? " is-active" : "");
            btn.textContent = session.title;
            btn.title = session.title;
            btn.addEventListener("click", function () {
                setActiveSession(session);
                showView("chat");
            });
            var del = document.createElement("button");
            del.type = "button";
            del.className = "session-del";
            del.textContent = "×";
            del.setAttribute("aria-label", "Delete chat: " + session.title);
            del.addEventListener("click", function (event) {
                event.stopPropagation();
                deleteSession(session.id);
            });
            li.appendChild(btn);
            li.appendChild(del);
            sessionListEl.appendChild(li);
        });
        var note = document.getElementById("no-sessions-note");
        if (note) note.hidden = sessions.length > 0;
    }

    function deleteSession(id) {
        sessions = sessions.filter(function (s) { return s.id !== id; });
        if (activeSession.id === id) {
            activeSession = sessions[0] || lib.newSession();
            if (sessions.indexOf(activeSession) === -1) sessions.unshift(activeSession);
        }
        saveSessions();
        setActiveSession(activeSession);
    }

    /* ---------- Documents ------------------------------------------------ */

    function renderDocList() {
        docListEl.innerHTML = "";
        docs.forEach(function (doc) {
            var li = document.createElement("li");
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "doc-item" + (activeSession.docId === doc.id ? " is-active" : "");
            var name = document.createElement("span");
            name.className = "doc-item-name";
            name.textContent = doc.name;
            var meta = document.createElement("span");
            meta.className = "doc-item-meta";
            meta.textContent = doc.kind + " · " + lib.formatFileSize(doc.size);
            btn.appendChild(name);
            btn.appendChild(meta);
            btn.addEventListener("click", function () {
                openDoc(doc.id);
            });
            li.appendChild(btn);
            docListEl.appendChild(li);
        });
        var noDocs = document.getElementById("no-docs-note");
        if (noDocs) noDocs.hidden = docs.length > 0;
    }

    function renderDocChip() {
        var doc = activeSession.docId ? findDoc(activeSession.docId) : null;
        docChipRow.hidden = !doc;
        if (doc) docChipName.textContent = doc.name;
    }

    function openFilePicker() {
        fileInput.click();
    }

    function handleFiles(files) {
        Array.prototype.forEach.call(files || [], function (file) {
            addDocument(file);
        });
        fileInput.value = "";
    }

    function loadPdfJs() {
        if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
        return new Promise(function (resolve, reject) {
            var script = document.createElement("script");
            script.src = PDFJS_CDN;
            script.onload = function () {
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
                resolve(window.pdfjsLib);
            };
            script.onerror = function () {
                reject(new Error("PDF reader failed to load"));
            };
            document.head.appendChild(script);
        });
    }

    function extractPdfText(file) {
        return loadPdfJs()
            .then(function (pdfjsLib) {
                return file.arrayBuffer().then(function (buffer) {
                    return pdfjsLib.getDocument({ data: buffer }).promise;
                });
            })
            .then(function (pdf) {
                var pages = [];
                for (var i = 1; i <= pdf.numPages; i++) pages.push(i);
                var texts = [];
                var chain = Promise.resolve();
                pages.forEach(function (pageNum) {
                    chain = chain.then(function () {
                        return pdf.getPage(pageNum).then(function (page) {
                            return page.getTextContent().then(function (content) {
                                texts.push(
                                    content.items.map(function (item) { return item.str; }).join(" ")
                                );
                            });
                        });
                    });
                });
                return chain.then(function () {
                    return texts.join("\n");
                });
            });
    }

    function addDocument(file) {
        if (!lib.isSupportedDoc(file.name)) {
            showToast(
                "DocAna can read text files (.txt, .md, .csv, .json) and PDFs. That file type is not supported yet.",
                true
            );
            return;
        }
        if (docs.length >= MAX_DOCS) {
            showToast("The library holds up to " + MAX_DOCS + " documents. Delete one first.", true);
            return;
        }
        var isPdf = /\.pdf$/i.test(file.name);
        var read = isPdf
            ? extractPdfText(file)
            : file.text().then(function (text) { return text; });
        read.then(
            function (rawText) {
                var text = lib.cleanDocText(rawText);
                if (!text) {
                    showToast("That file looks empty — DocAna could not read any text from it.", true);
                    return;
                }
                var doc = lib.newDocRecord(
                    file.name,
                    lib.docKindFromName(file.name),
                    file.size,
                    text
                );
                docs.unshift(doc);
                if (!saveDocs()) {
                    docs.shift();
                    showToast(
                        "This document is too large to store on this device. " +
                        "Try a shorter document, or delete an old one first.",
                        true
                    );
                    return;
                }
                renderDocList();
                showToast('"' + file.name + '" added to your library.');
                openDoc(doc.id);
            },
            function () {
                showToast(
                    isPdf
                        ? "The PDF reader could not load. Check your internet connection and try again."
                        : "That file could not be read. Please try again.",
                    true
                );
            }
        );
    }

    /* ---------- Document view ------------------------------------------- */

    var openDocId = null;
    var docBusy = false;

    function openDoc(id) {
        openDocId = id;
        renderDocView();
        showView("doc");
    }

    function renderDocView() {
        var doc = findDoc(openDocId);
        if (!doc) {
            showView("chat");
            return;
        }
        document.getElementById("doc-title").textContent = doc.name;
        document.getElementById("doc-meta").textContent =
            doc.kind + " · " + lib.formatFileSize(doc.size) + " · added " +
            new Date(doc.addedAt).toLocaleDateString(undefined, {
                year: "numeric",
                month: "long",
                day: "numeric",
            });
        var textEl = document.getElementById("doc-text");
        textEl.textContent =
            doc.text.slice(0, 4000) + (doc.text.length > 4000 ? "\n\n[… text continues — the full document is used when you ask questions.]" : "");
        renderDocResults(doc);
        setDocStatus("");
    }

    function renderDocResults(doc) {
        var summarySection = document.getElementById("doc-summary-section");
        var keypointsSection = document.getElementById("doc-keypoints-section");
        summarySection.hidden = !doc.summary;
        keypointsSection.hidden = !doc.keyPoints;
        if (doc.summary) {
            document.getElementById("doc-summary").innerHTML = lib.renderMarkdown(doc.summary);
        }
        if (doc.keyPoints) {
            document.getElementById("doc-keypoints").innerHTML = lib.renderMarkdown(doc.keyPoints);
        }
    }

    function setDocStatus(text, busy) {
        var el = document.getElementById("doc-status");
        el.textContent = text;
        el.classList.toggle("is-busy", !!busy);
    }

    function setDocButtonsDisabled(disabled) {
        document.getElementById("doc-summary-btn").disabled = disabled;
        document.getElementById("doc-keypoints-btn").disabled = disabled;
    }

    function askBackend(prompt) {
        var controller = new AbortController();
        var timeoutId = setTimeout(function () {
            controller.abort();
        }, REQUEST_TIMEOUT_MS);
        return fetch(backendUrl() + "/ask", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(lib.buildRequestBody(prompt)),
            signal: controller.signal,
        })
            .then(function (response) {
                clearTimeout(timeoutId);
                return response.json().catch(function () { return null; }).then(function (data) {
                    if (response.ok && data && typeof data.reply === "string" && data.reply.trim() !== "") {
                        return data.reply;
                    }
                    throw new Error(lib.errorMessageFor(response.status, data));
                });
            })
            .catch(function (error) {
                clearTimeout(timeoutId);
                throw error;
            });
    }

    function generateDocResult(kind) {
        var doc = findDoc(openDocId);
        if (!doc || docBusy) return;
        docBusy = true;
        setDocButtonsDisabled(true);
        setDocStatus(kind === "summary" ? "Writing the summary…" : "Pulling out the key points…", true);
        var prompt =
            kind === "summary"
                ? lib.buildSummaryPrompt(doc.name, doc.text, settings.language)
                : lib.buildKeyPointsPrompt(doc.name, doc.text, settings.language);
        askBackend(prompt).then(
            function (reply) {
                if (kind === "summary") doc.summary = reply;
                else doc.keyPoints = reply;
                saveDocs();
                renderDocResults(doc);
                setDocStatus("");
                setDocButtonsDisabled(false);
                docBusy = false;
                showToast(kind === "summary" ? "Summary ready." : "Key points ready.");
            },
            function (error) {
                setDocStatus(error && error.message ? error.message : lib.errorMessageFor(0, null));
                setDocButtonsDisabled(false);
                docBusy = false;
            }
        );
    }

    /* ---------- Export --------------------------------------------------- */

    function download(filename, text, mime) {
        var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 1000);
    }

    function exportChat() {
        var date = new Date().toISOString().slice(0, 10);
        download(
            "docana-chat-" + date + ".md",
            lib.exportSessionMarkdown(activeSession, settings.displayName),
            "text/markdown;charset=utf-8"
        );
        showToast("Chat exported as a Markdown file.");
    }

    /* ---------- Settings -------------------------------------------------- */

    function renderSettings() {
        document.getElementById("settings-name").value = settings.displayName;
        document.getElementById("settings-language").value = settings.language;
        document.getElementById("settings-backend").value = settings.backendUrl;
        document.getElementById("settings-backend").placeholder = BACKEND_URL;
        var bytes = lib.storageSizeEstimate({ sessions: sessions, docs: docs });
        document.getElementById("settings-storage").textContent =
            sessions.length + " chat" + (sessions.length === 1 ? "" : "s") + " · " +
            docs.length + " document" + (docs.length === 1 ? "" : "s") +
            " · about " + lib.formatFileSize(bytes) + " stored on this device.";
    }

    function clearAllData() {
        askConfirm(
            "Delete everything?",
            "This erases every saved chat and uploaded document from this device. It cannot be undone.",
            "Delete everything"
        ).then(function (confirmed) {
            if (!confirmed) return;
            sessions = [lib.newSession()];
            docs = [];
            activeSession = sessions[0];
            saveSessions();
            saveDocs();
            try {
                localStorage.setItem(ACTIVE_KEY, activeSession.id);
            } catch (e) {
                /* ignore */
            }
            renderSessionList();
            renderDocList();
            renderChat();
            showView("chat");
            showToast("All chats and documents deleted.");
        });
    }

    /* ---------- Sidebar --------------------------------------------------- */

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
    exportBtn.addEventListener("click", exportChat);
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
        if (event.key === "Escape") {
            if (confirmResolve) closeConfirm(false);
            closeSidebar();
        }
    });

    document.getElementById("confirm-cancel").addEventListener("click", function () {
        closeConfirm(false);
    });
    document.getElementById("confirm-ok").addEventListener("click", function () {
        closeConfirm(true);
    });
    document.getElementById("confirm-overlay").addEventListener("click", function (event) {
        if (event.target === this) closeConfirm(false);
    });

    document.getElementById("composer-upload-btn").addEventListener("click", openFilePicker);

    /* Drag-and-drop upload anywhere on the page. */
    var dragDepth = 0;
    function hasFiles(event) {
        var types = (event.dataTransfer && event.dataTransfer.types) || [];
        return Array.prototype.indexOf.call(types, "Files") !== -1;
    }
    document.addEventListener("dragenter", function (event) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        dragDepth++;
        document.body.classList.add("dragging");
    });
    document.addEventListener("dragleave", function (event) {
        if (!hasFiles(event)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) document.body.classList.remove("dragging");
    });
    document.addEventListener("dragover", function (event) {
        if (hasFiles(event)) event.preventDefault();
    });
    document.addEventListener("drop", function (event) {
        dragDepth = 0;
        document.body.classList.remove("dragging");
        if (!event.dataTransfer || !event.dataTransfer.files) return;
        event.preventDefault();
        if (event.dataTransfer.files.length > 0) {
            handleFiles(event.dataTransfer.files);
        }
    });

    settingsLink.addEventListener("click", function () {
        showView("settings");
    });
    document.getElementById("settings-back").addEventListener("click", function () {
        showView("chat");
    });
    document.getElementById("settings-name").addEventListener("input", function (event) {
        settings.displayName = event.target.value.trim();
        saveSettings();
    });
    document.getElementById("settings-language").addEventListener("change", function (event) {
        settings.language = event.target.value === "hindi" ? "hindi" : "english";
        saveSettings();
    });
    document.getElementById("settings-backend").addEventListener("change", function (event) {
        settings.backendUrl = event.target.value.trim();
        saveSettings();
    });
    document.getElementById("settings-clear").addEventListener("click", clearAllData);

    uploadBtn.addEventListener("click", openFilePicker);
    fileInput.addEventListener("change", function () {
        handleFiles(fileInput.files);
    });
    docChipX.addEventListener("click", function () {
        activeSession.docId = null;
        activeSession.updatedAt = new Date().toISOString();
        saveSessions();
        renderDocChip();
        renderDocList();
        inputEl.focus();
    });

    document.getElementById("doc-back").addEventListener("click", function () {
        showView("chat");
    });
    document.getElementById("doc-ask-btn").addEventListener("click", function () {
        var doc = findDoc(openDocId);
        if (!doc) return;
        if (activeSession.messages.length > 0 && activeSession.docId !== doc.id) {
            newChat();
        }
        activeSession.docId = doc.id;
        activeSession.updatedAt = new Date().toISOString();
        saveSessions();
        renderDocList();
        showView("chat");
        inputEl.placeholder = "Ask about " + doc.name + "…";
        inputEl.focus();
    });
    document.getElementById("doc-summary-btn").addEventListener("click", function () {
        generateDocResult("summary");
    });
    document.getElementById("doc-keypoints-btn").addEventListener("click", function () {
        generateDocResult("keypoints");
    });
    document.getElementById("doc-export-btn").addEventListener("click", function () {
        var doc = findDoc(openDocId);
        if (!doc) return;
        if (!doc.summary && !doc.keyPoints) {
            setDocStatus("Generate a summary or key points first — there is nothing to export yet.");
            return;
        }
        var date = new Date().toISOString().slice(0, 10);
        var safe = doc.name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 40);
        download("docana-summary-" + safe + "-" + date + ".txt", lib.exportSummaryText(doc));
        showToast("Summary exported as a text file.");
    });
    document.getElementById("doc-delete-btn").addEventListener("click", function () {
        var doc = findDoc(openDocId);
        if (!doc) return;
        askConfirm(
            "Delete this document?",
            '"' + doc.name + '" will be removed from your library.',
            "Delete"
        ).then(function (confirmed) {
            if (!confirmed) return;
            docs = docs.filter(function (d) { return d.id !== doc.id; });
            saveDocs();
            sessions.forEach(function (s) {
                if (s.docId === doc.id) s.docId = null;
            });
            saveSessions();
            renderDocList();
            renderChat();
            showView("chat");
            showToast("Document deleted.");
        });
    });

    renderSessionList();
    renderDocList();
    renderChat();
    inputEl.focus();
})();
