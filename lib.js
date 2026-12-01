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
    function errorMessageFor(status, data) {
        var detail =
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

    return {
        escapeHtml: escapeHtml,
        renderMarkdown: renderMarkdown,
        buildRequestBody: buildRequestBody,
        isEmptyQuestion: isEmptyQuestion,
        errorMessageFor: errorMessageFor,
    };
});
