# DocAna

**DocAna is an AI clinical document assistant.** It explains lab reports,
prescriptions and discharge summaries in plain language — what a value
means, what to look out for, and what to ask your doctor next.

Live demo: **https://bhavesh189.github.io/DocAna/**

> DocAna provides general health information only. It does not diagnose,
> prescribe, or replace professional medical advice.

## Features

- **Document upload & library** — upload lab reports, prescriptions and discharge summaries (text, Markdown, CSV, JSON, or PDF — PDFs are read in the browser with pdf.js), or drag a file anywhere onto the page. Uploaded documents are kept in a library on the device, with name, type, size and date.
- **Q&A grounded in the document** — pick a document and ask about it; the document travels with the question, so the answer comes from that document and says so when the document does not contain the answer.
- **Summary & key points** — one tap asks the backend to summarise a document in plain language, or pull out the key points (notable values, medicines, follow-ups, questions for your doctor). Results are saved with the document, and the buttons show a busy state while the answer is being written.
- **Multiple chat sessions** — every conversation is saved on the device, listed in the sidebar by its first question, and can be reopened or deleted. New conversation starts fresh at any time. On wide screens the sidebar stays docked beside the chat; on phones it slides in from the menu button.
- **Export & share** — export any chat as a Markdown file, or a document's summary and key points as a text file, to share or keep. Assistant replies also have a one-tap "Copy answer" action.
- **Settings & profile** — your name (used in exported files), answer language (English or simple Hindi), an optional custom backend address, storage usage, and one-tap delete of all local data, confirmed in a styled dialog instead of a browser popup.
- **Plain-language answers** — ask about a report, a result, or a medical term and get a clear explanation, with the reply's formatting (bold, lists, headings) rendered properly.
- **Sample questions** — one-tap starter questions on the welcome screen, so the app is useful before you type anything.
- **Typing effect** — replies stream in, then settle into their formatted form; the chat auto-scrolls as they arrive. While waiting, an animated thinking indicator shows instead of a static "Thinking…" line.
- **Toast feedback** — uploads, exports, copies and deletions confirm themselves with a short notice at the bottom of the screen; errors explain themselves the same way instead of a browser alert.
- **Graceful failure** — if the backend is unreachable, busy, or slow, the chat says so in plain English instead of failing silently or showing a raw error.
- **Auto-growing input** — the question box grows with long questions; Enter sends, Shift + Enter adds a line. An attach button in the composer opens the document picker without leaving the chat.
- **Slide-in menu** — Home / About / Contact / Settings navigation, closable with Escape or by tapping outside.
- **Responsive** — designed mobile-first; the chat column, bubbles and composer all adapt down to small phones, with full-width tap targets and stacked suggestion chips at 390px, a docked sidebar at desktop widths, and a comfortable layout in between.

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
│                     # + document view and settings view
├── about.html        # About page: what DocAna does, how it works, limits
├── favicon.svg       # Teal/coral "D" mark
├── style.css         # All styling — warm paper / deep teal / coral identity
├── script.js         # App logic: chat, sessions, documents, export, settings
├── lib.js            # Pure, tested helpers: Markdown, prompts, sessions,
│                     # documents, export — no DOM, no network
├── package.json      # Dev tooling only (Jest) — no runtime dependencies
└── tests/
    ├── lib.test.js   # Unit tests for the helpers in lib.js
    └── chat.test.js  # jsdom tests for the chat + session flow in the browser
```

There is no build step and no runtime framework: the site is plain HTML,
CSS and JavaScript served as static files. Chat sessions and documents
are stored in `localStorage` (`docana.sessions.v1`, `docana.docs.v1`,
`docana.settings.v1`) — the app is a complete product without accounts
or a database of its own.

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
npm test      # runs the suite — 32 tests
```

What is covered:

- `tests/lib.test.js` — the Markdown renderer (bold, italic, lists,
  headings, code, HTML escaping), the request body builder, and the
  plain-English error messages for network, rate-limit and server failures;
  plus the document helpers (supported types, text cleaning, context
  truncation), the grounded-question / summary / key-points prompts, and
  session titles and Markdown/text export.
- `tests/chat.test.js` — the real page in jsdom with `fetch` mocked:
  sending a question posts the right body to `/ask` and renders the
  Markdown reply, a failed request shows a readable error, empty
  questions are ignored, New Conversation restores the welcome card,
  and the sidebar opens and closes; plus sessions appearing in the
  sidebar and reopening, and chat export producing a Markdown download.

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

Every button in the app is one of three styles from a single system in
`style.css`: `.btn-primary` (deep teal, the one action that matters),
`.btn-ghost` (secondary actions) and `.btn-danger` (destructive actions).
All three share a 48px tap target, a hover lift, a press state, a coral
focus ring and a disabled state — nothing renders as a default browser
control. Toasts and the confirm dialog replace the browser's `alert()` and
`confirm()` popups. Chat bubbles carry a small "You" / "DocAna" label so
the two sides are unmistakable, and the sidebar docks beside the chat on
screens 1024px and wider.

## Notes

- The "Contact" link in the menu opens WhatsApp.
- The backend URL is hardcoded as `BACKEND_URL` in `script.js` — change
  that one constant to point the app at a different backend.
