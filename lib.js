/**
 * DocAna — pure helpers.
 *
 * These functions have no DOM or network dependencies, so they are unit
 * tested (see tests/). They are loaded in the browser as a plain script
 * that exposes `window.DocAnaLib`, and in Node via `module.exports`.
 */
(function (root, factory) {
    var lib = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = lib;
    }
    root.DocAnaLib = lib;
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    /** Escape HTML so backend text can never inject markup into the page. */
    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /** Apply inline Markdown (bold, italic, code) to already-escaped text. */
    function inlineMarkdown(escaped) {
        return escaped
            .replace(/`([^`]+)`/g, "<code>$1</code>")
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    }

    /**
     * Render the small Markdown subset the backend returns (Gemini replies):
     * headings, bold, italic, inline code, unordered/ordered lists and
     * paragraphs. Everything else is treated as plain text.
     */
    function renderMarkdown(md) {
        var lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
        var html = [];
        var i = 0;

        function flushList(items, ordered) {
            var tag = ordered ? "ol" : "ul";
            html.push("<" + tag + ">");
            items.forEach(function (item) {
                html.push("<li>" + inlineMarkdown(escapeHtml(item)) + "</li>");
            });
            html.push("</" + tag + ">");
        }

        while (i < lines.length) {
            var line = lines[i];

            if (/^\s*$/.test(line)) {
                i++;
                continue;
            }

            var heading = line.match(/^(#{1,3})\s+(.*)$/);
            if (heading) {
                var level = heading[1].length;
                html.push(
                    "<h" + level + ">" +
                        inlineMarkdown(escapeHtml(heading[2].trim())) +
                        "</h" + level + ">"
                );
                i++;
                continue;
            }

            var listMatch = line.match(/^\s*[-*]\s+(.*)$/);
            var orderedMatch = line.match(/^\s*\d+[.)]\s+(.*)$/);
            if (listMatch || orderedMatch) {
                var ordered = !!orderedMatch;
                var items = [];
                while (i < lines.length) {
                    var m = ordered
                        ? lines[i].match(/^\s*\d+[.)]\s+(.*)$/)
                        : lines[i].match(/^\s*[-*]\s+(.*)$/);
                    if (!m) break;
                    items.push(m[1]);
                    i++;
                }
                flushList(items, ordered);
                continue;
            }

            // Plain paragraph: gather consecutive non-blank, non-block lines.
            var para = [];
            while (
                i < lines.length &&
                !/^\s*$/.test(lines[i]) &&
                !/^(#{1,3})\s+/.test(lines[i]) &&
                !/^\s*[-*]\s+/.test(lines[i]) &&
                !/^\s*\d+[.)]\s+/.test(lines[i])
            ) {
                para.push(lines[i].trim());
                i++;
            }
            html.push("<p>" + inlineMarkdown(escapeHtml(para.join(" "))) + "</p>");
        }

        return html.join("\n");
    }

    /** The JSON body sent to the backend for each question. */
    function buildRequestBody(question) {
        return { question: question };
    }

    /** True when there is nothing worth sending. */
    function isEmptyQuestion(question) {
        return !question || question.trim() === "";
    }

    /**
     * A plain-English message for a failed request. `status` is the HTTP
     * status (0 when the request never reached the server); `data` is the
     * parsed error body, if any.
     */
    function errorMessageFor(status, data) {        var detail =
            data && (data.details || data.error || data.message)
                ? String(data.details || data.error || data.message)
                : "";
        if (status === 0) {
            return "I couldn't reach the DocAna service. Please check your internet connection and try again.";
        }
        if (status === 429) {
            return "The service is busy right now. Please wait a moment and try again.";
        }
        if (status >= 500) {
            return "The DocAna service ran into a problem. Please try again in a little while.";
        }
        if (detail) {
            return "Something went wrong (" + status + "): " + detail;
        }
        return "Something went wrong. Please try again.";
    }

    /* --- Documents, sessions and export -------------------------------- */

    var MAX_DOC_CHARS = 200000; // cap on stored document text (~100 pages)
    var MAX_CONTEXT_CHARS = 12000; // document text sent with one question
    var SUPPORTED_DOC = /\.(txt|md|markdown|csv|json|pdf)$/i;

    /** Short unique id, e.g. "doc-k3j9f2". */
    function uid(prefix) {
        return (
            prefix +
            "-" +
            Date.now().toString(36) +
            "-" +
            Math.random().toString(36).slice(2, 8)
        );
    }

    /** True when the file name is a document type DocAna can read. */
    function isSupportedDoc(name) {
        return SUPPORTED_DOC.test(String(name || ""));
    }

    /** Human label for a file, from its extension. */
    function docKindFromName(name) {
        var lower = String(name || "").toLowerCase();
        if (/\.pdf$/.test(lower)) return "PDF";
        if (/\.md$|\.markdown$/.test(lower)) return "Markdown";
        if (/\.csv$/.test(lower)) return "Spreadsheet (CSV)";
        if (/\.json$/.test(lower)) return "Data (JSON)";
        return "Text";
    }

    /** "1.2 KB" style size for the library list. */
    function formatFileSize(bytes) {
        var n = Number(bytes) || 0;
        if (n < 1024) return n + " B";
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
        return (n / (1024 * 1024)).toFixed(1) + " MB";
    }

    /**
     * Clean pasted or extracted document text: normalise line endings,
     * collapse long runs of blank lines, trim, and cap the length so a
     * huge file cannot blow up localStorage.
     */
    function cleanDocText(text) {
        var cleaned = String(text || "")
            .replace(/\r\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        if (cleaned.length > MAX_DOC_CHARS) {
            cleaned = cleaned.slice(0, MAX_DOC_CHARS);
        }
        return cleaned;
    }

    /**
     * The slice of a document sent with a question: cut at a line break
     * near the budget so the prompt ends mid-sentence as rarely as
     * possible, and say so when the document was cut short.
     */
    function truncateForContext(text, maxChars) {
        var budget = maxChars || MAX_CONTEXT_CHARS;
        var body = String(text || "");
        if (body.length <= budget) return body;
        var cut = body.slice(0, budget);
        var breakAt = Math.max(cut.lastIndexOf("\n\n"), cut.lastIndexOf("\n"));
        if (breakAt > budget * 0.5) cut = cut.slice(0, breakAt);
        return cut + "\n\n[Document continues — only the first part is shown here.]";
    }

    /** Extra instruction for the answer language. Empty = default English. */
    function languageInstruction(language) {
        if (language === "hindi") {
            return "Answer in simple, everyday Hindi (Devanagari script).";
        }
        return "";
    }

    /**
     * Wrap a question with the active document so the backend answers
     * from the document, not from general knowledge — and says so when
     * the document does not contain the answer.
     */
    function buildGroundedQuestion(docName, docText, question, language) {
        var lang = languageInstruction(language);
        var parts = [
            "Answer the question below using ONLY the document provided.",
            "If the document does not contain the answer, say so plainly",
            "instead of guessing.",
            lang,
            "",
            'Document: "' + docName + '"',
            "---",
            truncateForContext(docText),
            "---",
            "",
            "Question: " + question,
        ];
        return parts.filter(function (p) { return p !== ""; }).join("\n").replace(/\n{3,}/g, "\n\n");
    }

    /** Prompt asking the backend to summarise a document. */
    function buildSummaryPrompt(docName, docText, language) {
        var lang = languageInstruction(language);
        return [
            'Summarise this clinical document, "' + docName + '", in plain language.',
            "Give a short overview paragraph, then the most important facts",
            "as a short bullet list. Keep it clear enough for a patient to",
            "understand. If anything is unclear in the document, say so",
            "instead of guessing.",
            lang,
            "",
            "---",
            truncateForContext(docText, 20000),
            "---",
        ].filter(function (p) { return p !== ""; }).join("\n");
    }

    /** Prompt asking the backend for the document's key points. */
    function buildKeyPointsPrompt(docName, docText, language) {
        var lang = languageInstruction(language);
        return [
            'List the key points of this clinical document, "' + docName + '".',
            "Return only a short bullet list: abnormal or notable values,",
            "medicines or dosages mentioned, follow-up actions, and anything",
            "a patient should ask their doctor about. Plain language only.",
            lang,
            "",
            "---",
            truncateForContext(docText, 20000),
            "---",
        ].filter(function (p) { return p !== ""; }).join("\n");
    }

    /** A fresh, empty chat session. */
    function newSession() {
        var now = new Date().toISOString();
        return {
            id: uid("chat"),
            title: "New chat",
            createdAt: now,
            updatedAt: now,
            docId: null,
            messages: [],
        };
    }

    /** Title for a session: its first question, shortened. */
    function sessionTitleFor(messages) {
        var first = (messages || []).filter(function (m) { return m.role === "user"; })[0];
        if (!first) return "New chat";
        var text = String(first.text || "").trim().replace(/\s+/g, " ");
        return text.length > 48 ? text.slice(0, 48) + "…" : text;
    }

    /** A fresh document record. `text` must already be cleaned. */
    function newDocRecord(name, kind, size, text) {
        return {
            id: uid("doc"),
            name: name,
            kind: kind,
            size: size,
            addedAt: new Date().toISOString(),
            text: text,
            summary: "",
            keyPoints: "",
        };
    }

    /** The whole chat as a Markdown file, for export / sharing. */
    function exportSessionMarkdown(session, authorName) {
        var lines = [];
        lines.push("# " + (session.title || "DocAna chat"));
        lines.push("");
        lines.push(
            "Exported from DocAna on " +
                new Date().toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                }) +
                (authorName ? " by " + authorName : "") +
                "."
        );
        lines.push("");
        lines.push(
            "> DocAna provides general health information only. It does not diagnose, prescribe, or replace professional medical advice."
        );
        lines.push("");
        (session.messages || []).forEach(function (m) {
            lines.push(m.role === "user" ? "## You" : "## DocAna");
            lines.push("");
            lines.push(String(m.text || ""));
            lines.push("");
        });
        return lines.join("\n").trim() + "\n";
    }

    /** A document's summary and key points as a plain-text file. */
    function exportSummaryText(doc) {
        var lines = [];
        lines.push(doc.name);
        lines.push("Summary exported from DocAna");
        lines.push("");
        if (doc.summary) {
            lines.push("SUMMARY");
            lines.push("-------");
            lines.push(doc.summary);
            lines.push("");
        }
        if (doc.keyPoints) {
            lines.push("KEY POINTS");
            lines.push("----------");
            lines.push(doc.keyPoints);
            lines.push("");
        }
        lines.push(
            "Note: DocAna provides general health information only. It does not diagnose, prescribe, or replace professional medical advice."
        );
        return lines.join("\n");
    }

    /** Rough stored size of a value, for the settings page. */
    function storageSizeEstimate(value) {
        try {
            return JSON.stringify(value).length;
        } catch (e) {
            return 0;
        }
    }

    return {
        escapeHtml: escapeHtml,
        renderMarkdown: renderMarkdown,
        buildRequestBody: buildRequestBody,
        isEmptyQuestion: isEmptyQuestion,
        errorMessageFor: errorMessageFor,
        uid: uid,
        isSupportedDoc: isSupportedDoc,
        docKindFromName: docKindFromName,
        formatFileSize: formatFileSize,
        cleanDocText: cleanDocText,
        truncateForContext: truncateForContext,
        languageInstruction: languageInstruction,
        buildGroundedQuestion: buildGroundedQuestion,
        buildSummaryPrompt: buildSummaryPrompt,
        buildKeyPointsPrompt: buildKeyPointsPrompt,
        newSession: newSession,
        sessionTitleFor: sessionTitleFor,
        newDocRecord: newDocRecord,
        exportSessionMarkdown: exportSessionMarkdown,
        exportSummaryText: exportSummaryText,
        storageSizeEstimate: storageSizeEstimate,
        MAX_DOC_CHARS: MAX_DOC_CHARS,
        MAX_CONTEXT_CHARS: MAX_CONTEXT_CHARS,
    };
});
