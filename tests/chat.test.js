/**
 * End-to-end tests for the DocAna chat flow (script.js + index.html),
 * running in jsdom with fetch mocked. Run with: npm test
 */
const fs = require("fs");
const path = require("path");
// jsdom (via whatwg-url) needs these on the Node global under Jest 29.
const { TextEncoder, TextDecoder } = require("util");
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;
const { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const libSrc = fs.readFileSync(path.join(root, "lib.js"), "utf8");
const scriptSrc = fs.readFileSync(path.join(root, "script.js"), "utf8");

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildDom() {
    const dom = new JSDOM(html, {
        url: "http://localhost/",
        runScripts: "outside-only",
    });
    dom.window.fetch = jest.fn();
    dom.window.eval(libSrc);
    dom.window.eval(scriptSrc);
    return dom;
}

describe("chat flow", () => {
    test("clicking a sample question sends it and renders the Markdown reply", async () => {
        const dom = buildDom();
        const { document } = dom.window;

        dom.window.fetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                reply: "A reading of **120/80 mmHg** is generally normal.",
            }),
        });

        document.querySelector(".chip").click();
        await sleep(1200);

        // The question was sent to POST /ask with the right body.
        expect(dom.window.fetch).toHaveBeenCalledTimes(1);
        const [url, opts] = dom.window.fetch.mock.calls[0];
        expect(url).toMatch(/\/ask$/);
        expect(opts.method).toBe("POST");
        expect(JSON.parse(opts.body)).toEqual({
            question: "What does a blood pressure reading of 120/80 mean?",
        });

        // The user message and the formatted reply are on screen.
        const messages = [...document.querySelectorAll(".msg")];
        expect(messages.some((m) => m.classList.contains("msg-user"))).toBe(true);
        const bot = document.querySelector(".msg-bot");
        expect(bot.innerHTML).toContain("<strong>120/80 mmHg</strong>");
        expect(bot.textContent).not.toContain("**");
    });

    test("a failed request shows a plain-English error, not Hinglish", async () => {
        const dom = buildDom();
        const { document } = dom.window;

        dom.window.fetch.mockRejectedValue(new Error("network down"));

        const input = document.getElementById("q");
        input.value = "What is LDL?";
        document.getElementById("send").click();
        await sleep(300);

        const error = document.querySelector(".msg-error");
        expect(error).not.toBeNull();
        expect(error.textContent).toMatch(/couldn't reach/i);
        expect(error.textContent).not.toMatch(/net chala|abe|recharge/i);
    });

    test("an empty question is ignored — no request is made", async () => {
        const dom = buildDom();
        const { document } = dom.window;

        document.getElementById("q").value = "   ";
        document.getElementById("send").click();
        await sleep(200);

        expect(dom.window.fetch).not.toHaveBeenCalled();
        expect(document.querySelectorAll(".msg")).toHaveLength(0);
    });

    test("New conversation clears the chat and restores the welcome card", async () => {
        const dom = buildDom();
        const { document } = dom.window;

        dom.window.fetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ reply: "Short reply." }),
        });

        document.querySelector(".chip").click();
        await sleep(900);
        expect(document.querySelectorAll(".msg").length).toBeGreaterThan(0);

        document.getElementById("new-chat").click();

        expect(document.querySelectorAll(".msg")).toHaveLength(0);
        expect(document.getElementById("welcome")).not.toBeNull();
        // The restored welcome card's chips work too.
        expect(document.querySelectorAll("#welcome .chip")).toHaveLength(3);
    });

    test("the menu button opens and closes the sidebar", () => {
        const dom = buildDom();
        const { document } = dom.window;

        const sidebar = document.getElementById("sidebar");
        const menuBtn = document.getElementById("menu-btn");

        expect(sidebar.classList.contains("open")).toBe(false);
        menuBtn.click();
        expect(sidebar.classList.contains("open")).toBe(true);
        expect(menuBtn.getAttribute("aria-expanded")).toBe("true");
        menuBtn.click();
        expect(sidebar.classList.contains("open")).toBe(false);
    });
});
