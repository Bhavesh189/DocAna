# DocAna

**DocAna is an AI clinical document assistant.** It explains lab reports,
prescriptions and discharge summaries in plain language — what a value
means, what to look out for, and what to ask your doctor next.

Live demo: **https://bhavesh189.github.io/DocAna/**

> DocAna provides general health information only. It does not diagnose,
> prescribe, or replace professional medical advice.

## Features

- **Plain-language answers** — ask about a report, a result, or a medical term and get a clear explanation, with the reply's formatting (bold, lists, headings) rendered properly.
- **Sample questions** — one-tap starter questions on the welcome screen, so the app is useful before you type anything.
- **Typing effect** — replies stream in, then settle into their formatted form; the chat auto-scrolls as they arrive.
- **New conversation** — start fresh at any time; the welcome screen comes back with its sample questions.
- **Graceful failure** — if the backend is unreachable, busy, or slow, the chat says so in plain English instead of failing silently or showing a raw error.
- **Auto-growing input** — the question box grows with long questions; Enter sends, Shift + Enter adds a line.
- **Slide-in menu** — Home / About / Contact navigation, closable with Escape or by tapping outside.
- **Responsive** — designed mobile-first; the chat column, bubbles and composer all adapt down to small phones.

## How the Gemini integration works

DocAna is split into two parts. This repo is only the **frontend**; the AI
runs on a separate backend so the API key never reaches the browser.

```
You ──POST /ask──▶  DocAna backend (Vercel) ──▶  Google Gemini API
         { question }        builds a clinical-documents prompt        │
You ◀── { reply } ──────── returns Gemini's Markdown reply ◀──────────┘
```

1. The frontend sends your question as `POST /ask` with the JSON body
   `{ "question": "..." }` to the backend at
   `https://backend-eta-dusky.vercel.app` (the `BACKEND_URL` constant in
   `script.js` — change it to point at your own backend).
2. The backend calls the **Google Gemini API** with a prompt tuned for
   clinical documents: explain terminology, flag values worth a doctor's
   attention, and say plainly when it is unsure instead of guessing.
3. The backend returns `{ "reply": "..." }` — Markdown text. The frontend
   renders that Markdown with `lib.js` (`renderMarkdown`), after HTML-escaping
   it, so backend text can never inject markup into the page.
4. Requests time out after 60 seconds (`REQUEST_TIMEOUT_MS` in `script.js`)
   and fail with a plain-English message.

The backend itself is not part of this repository.

## Project structure

```
DocAna/
├── index.html        # Chat page: top bar, sidebar, welcome card, composer
├── about.html        # About page: what DocAna does, how it works, limits
├── favicon.svg       # Teal/coral "D" mark
├── style.css         # All styling — warm paper / deep teal / coral identity
├── script.js         # Chat logic: send, typing effect, sidebar, new chat
├── lib.js            # Pure, tested helpers: Markdown rendering, error text
├── package.json      # Dev tooling only (Jest) — no runtime dependencies
└── tests/
    ├── lib.test.js   # Unit tests for the helpers in lib.js
    └── chat.test.js  # jsdom tests for the full chat flow in the browser
```

There is no build step and no runtime framework: the site is plain HTML,
CSS and JavaScript served as static files.

## Run it locally

```bash
# Any static file server works:
python3 -m http.server 8000
# or
npx serve .
```

Then open `http://localhost:8000`. Answers come from the live backend, so
you need an internet connection; without one, the app shows a
"couldn't reach the service" message in the chat.

## Testing

```bash
npm install   # installs Jest (dev only)
npm test      # runs the suite — 18 tests
```

What is covered:

- `tests/lib.test.js` — the Markdown renderer (bold, italic, lists,
  headings, code, HTML escaping), the request body builder, and the
  plain-English error messages for network, rate-limit and server failures.
- `tests/chat.test.js` — the real page in jsdom with `fetch` mocked:
  sending a question posts the right body to `/ask` and renders the
  Markdown reply, a failed request shows a readable error, empty
  questions are ignored, New Conversation restores the welcome card,
  and the sidebar opens and closes.

The tests exercise the frontend only. The backend and the Gemini call
itself are not covered here — verify those against the live backend
(see "Run it locally").

## Design

The interface is deliberately **not** a generic AI-app look: no purple/blue
gradients, no glowing orbs. The identity is clinical paper — a warm
off-white background, ink text, deep teal for the product, and the
original coral kept as a single accent (send button, eyebrow labels).
Headings use Fraunces (a serif with a human, editorial feel); UI text
uses Poppins.

## Notes

- The "Contact" link in the menu opens WhatsApp.
- The backend URL is hardcoded as `BACKEND_URL` in `script.js` — change
  that one constant to point the app at a different backend.
