/**
 * Unit tests for DocAna's pure helpers (lib.js).
 * Run with: npm test
 */
const lib = require("../lib");

describe("escapeHtml", () => {
    test("escapes markup so backend text can never inject HTML", () => {
        expect(lib.escapeHtml('<script>alert("x")</script>')).toBe(
            "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
        );
        expect(lib.escapeHtml("a & b")).toBe("a &amp; b");
    });
});

describe("renderMarkdown", () => {
    test("renders bold and italic", () => {
        const out = lib.renderMarkdown("This is **bold** and *italic*.");
        expect(out).toContain("<strong>bold</strong>");
        expect(out).toContain("<em>italic</em>");
    });

    test("renders unordered and ordered lists", () => {
        const out = lib.renderMarkdown("- one\n- two\n\n1. first\n2. second");
        expect(out).toContain("<ul>");
        expect(out).toContain("<li>one</li>");
        expect(out).toContain("<ol>");
        expect(out).toContain("<li>first</li>");
    });

    test("renders headings", () => {
        expect(lib.renderMarkdown("## Blood pressure")).toContain(
            "<h2>Blood pressure</h2>"
        );
    });

    test("escapes raw HTML inside Markdown", () => {
        const out = lib.renderMarkdown("Hello <img src=x onerror=alert(1)>");
        expect(out).not.toContain("<img");
        expect(out).toContain("&lt;img");
    });

    test("renders inline code", () => {
        expect(lib.renderMarkdown("Use `POST /ask`.")).toContain(
            "<code>POST /ask</code>"
        );
    });

    test("handles empty input", () => {
        expect(lib.renderMarkdown("")).toBe("");
        expect(lib.renderMarkdown(null)).toBe("");
    });
});

describe("buildRequestBody / isEmptyQuestion", () => {
    test("builds the { question } body the backend expects", () => {
        expect(lib.buildRequestBody("What is LDL?")).toEqual({
            question: "What is LDL?",
        });
    });

    test("treats blank input as empty", () => {
        expect(lib.isEmptyQuestion("")).toBe(true);
        expect(lib.isEmptyQuestion("   ")).toBe(true);
        expect(lib.isEmptyQuestion(null)).toBe(true);
        expect(lib.isEmptyQuestion("hello")).toBe(false);
    });
});

describe("errorMessageFor", () => {
    test("network failure (status 0) asks the user to check their connection", () => {
        const msg = lib.errorMessageFor(0, null);
        expect(msg).toMatch(/couldn't reach/i);
        expect(msg).not.toMatch(/net chala|recharge/i);
    });

    test("rate limiting (429) asks the user to wait", () => {
        expect(lib.errorMessageFor(429, null)).toMatch(/busy|wait/i);
    });

    test("server errors (5xx) are reported as a service problem", () => {
        expect(lib.errorMessageFor(500, null)).toMatch(/service/i);
    });

    test("a backend error detail is surfaced in plain English", () => {
        const msg = lib.errorMessageFor(400, { error: "Question too long" });
        expect(msg).toContain("400");
        expect(msg).toContain("Question too long");
    });
});
