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

describe("documents", () => {
    test("accepts text and PDF files, rejects the rest", () => {
        expect(lib.isSupportedDoc("report.pdf")).toBe(true);
        expect(lib.isSupportedDoc("notes.TXT")).toBe(true);
        expect(lib.isSupportedDoc("lab.md")).toBe(true);
        expect(lib.isSupportedDoc("data.csv")).toBe(true);
        expect(lib.isSupportedDoc("photo.png")).toBe(false);
        expect(lib.isSupportedDoc("report.docx")).toBe(false);
    });

    test("labels a file by its extension", () => {
        expect(lib.docKindFromName("scan.pdf")).toBe("PDF");
        expect(lib.docKindFromName("notes.md")).toBe("Markdown");
        expect(lib.docKindFromName("labs.csv")).toBe("Spreadsheet (CSV)");
        expect(lib.docKindFromName("plain.txt")).toBe("Text");
    });

    test("formats file sizes for the library list", () => {
        expect(lib.formatFileSize(512)).toBe("512 B");
        expect(lib.formatFileSize(2048)).toBe("2.0 KB");
        expect(lib.formatFileSize(3 * 1024 * 1024)).toBe("3.0 MB");
    });

    test("cleans document text and caps very long files", () => {
        expect(lib.cleanDocText("a\r\n\r\n\r\nb")).toBe("a\n\nb");
        const long = lib.cleanDocText("x".repeat(lib.MAX_DOC_CHARS + 500));
        expect(long.length).toBe(lib.MAX_DOC_CHARS);
    });

    test("truncates context at a line break and says so", () => {
        const text = "line one\nline two\n" + "x".repeat(20000);
        const out = lib.truncateForContext(text, 100);
        expect(out.length).toBeLessThan(200);
        expect(out).toMatch(/only the first part/i);
        expect(lib.truncateForContext("short text")).toBe("short text");
    });
});

describe("grounded questions and prompts", () => {
    const doc = "Patient: A. Sharma\nTotal cholesterol: 240 mg/dL (high).\nLDL: 160 mg/dL.";

    test("a grounded question carries the document and the question", () => {
        const q = lib.buildGroundedQuestion("lipid.pdf", doc, "Is my cholesterol high?");
        expect(q).toContain("lipid.pdf");
        expect(q).toContain("240 mg/dL");
        expect(q).toContain("Is my cholesterol high?");
        expect(q).toMatch(/only the document/i);
        expect(q).toMatch(/say so plainly/i);
    });

    test("Hindi answers ask for simple Hindi", () => {
        const q = lib.buildGroundedQuestion("lipid.pdf", doc, "Is it high?", "hindi");
        expect(q).toMatch(/Hindi/);
        expect(lib.languageInstruction("english")).toBe("");
    });

    test("summary and key-points prompts name the document", () => {
        expect(lib.buildSummaryPrompt("lipid.pdf", doc)).toMatch(/lipid\.pdf/);
        expect(lib.buildSummaryPrompt("lipid.pdf", doc)).toMatch(/summarise/i);
        expect(lib.buildKeyPointsPrompt("lipid.pdf", doc)).toMatch(/key points/i);
    });
});

describe("sessions and export", () => {
    test("a new session starts empty with a generated id", () => {
        const s = lib.newSession();
        expect(s.id).toMatch(/^chat-/);
        expect(s.title).toBe("New chat");
        expect(s.messages).toEqual([]);
    });

    test("the session title comes from its first question", () => {
        expect(lib.sessionTitleFor([])).toBe("New chat");
        expect(
            lib.sessionTitleFor([{ role: "user", text: "What is LDL?" }])
        ).toBe("What is LDL?");
        const long = lib.sessionTitleFor([
            { role: "user", text: "x".repeat(100) },
        ]);
        expect(long.length).toBeLessThan(60);
        expect(long.endsWith("…")).toBe(true);
    });

    test("exported chat Markdown contains the conversation", () => {
        const session = {
            title: "What is LDL?",
            messages: [
                { role: "user", text: "What is LDL?" },
                { role: "bot", text: "LDL is the **bad** cholesterol." },
            ],
        };
        const md = lib.exportSessionMarkdown(session, "Bhavesh");
        expect(md).toContain("# What is LDL?");
        expect(md).toContain("## You");
        expect(md).toContain("## DocAna");
        expect(md).toContain("LDL is the **bad** cholesterol.");
        expect(md).toContain("Bhavesh");
        expect(md).toMatch(/does not diagnose/i);
    });

    test("exported summary text carries summary and key points", () => {
        const doc = {
            name: "lipid.pdf",
            summary: "Cholesterol is high.",
            keyPoints: "- LDL 160 (high)",
        };
        const text = lib.exportSummaryText(doc);
        expect(text).toContain("lipid.pdf");
        expect(text).toContain("Cholesterol is high.");
        expect(text).toContain("- LDL 160 (high)");
    });
});
