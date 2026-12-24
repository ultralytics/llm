# API Reference

Ultralytics LLM ships with a zero-dependency JavaScript widget and a Python package that will grow into our backend SDK. This document captures the public surface area of both components plus the HTTP contracts the widget expects.

## JavaScript API

### `UltralyticsChat` Class

#### Constructor

```javascript
const chat = new UltralyticsChat(config);
```

Creates a new widget instance. The constructor immediately injects the floating pill, modal, backdrop, tooltip, and global styles.

#### Configuration

All fields are optional—sane defaults are applied whenever a value is omitted.

```javascript
const chat = new UltralyticsChat({
    apiUrl: "https://chat-885297101091.us-east4.run.app/api/chat", // SSE endpoint
    maxMessageLength: 10000, // Character cap enforced before sending
    shouldHandleShortcut: (event, chat) => {
        return !(event.target instanceof Element && event.target.closest("[data-site-search]"));
    },

    branding: {
        name: "Ultralytics AI",
        tagline: "Ask anything about Ultralytics, YOLO, and more",
        logo: "https://cdn.../Ultralytics%20Logo.png.svg",
        logomark: "https://storage.googleapis.com/.../botAvatar.svg",
        logoUrl: "https://www.ultralytics.com",
        pillText: "Ask AI",
    },

    theme: {
        primary: "#042AFF",
        dark: "#111F68",
        accent: "#E1FF25", // falls back to theme.yellow for compatibility
        text: "#0b0b0f",
    },

    welcome: {
        title: "Hello 👋",
        message: "I'm an AI assistant trained on Ultralytics documentation - ask me anything!",
        chatExamples: [
            "What's new in YOLO11?",
            "How do I get started with YOLO?",
            "Tell me about Enterprise Licensing",
        ],
        searchExamples: ["YOLO quickstart", "model training parameters", "export formats", "dataset configuration"],
    },

    ui: {
        autoOpenSource: false,
        snippetSource: null,
        placeholder: "Ask anything…",
        copyText: "Copy thread",
        downloadText: "Download thread",
        clearText: "New chat",
    },
});
```

> `welcome.examples` is still supported as a fallback but the widget now differentiates between `chatExamples` and `searchExamples`.
>
> `shouldHandleShortcut(event, chat)` lets the host veto the widget shortcut by returning `false`.

The widget automatically snapshots the current page (`title`, `url`, `description`, and `path`) and forwards it to the backend as `context` on every chat request. Set `analytics: false` to keep chat responses enabled while asking the backend not to store chat analytics or feedback.

#### GitHub source previews

Assistant replies can preview public files under `github.com/ultralytics` when the link includes a full 40-character commit SHA and a line anchor such as `#L45` or `#L30-L42`. Set `ui.autoOpenSource` to `true` to open the first preview when a new reply finishes streaming. Previews are collapsed by default. The widget highlights the range from the link without checking whether it supports the answer.

When the host has the files used for an answer, pass one `{ url, text }` object or an array of these objects to `ui.snippetSource`. Each URL must point to a GitHub file pinned to a full commit SHA without a line anchor. The host supplies the original text for that revision.

```js
const chat = new UltralyticsChat({
    apiUrl,
    ui: {
        snippetSource: [
            { url: callerUrl, text: callerText },
            { url: implementationUrl, text: implementationText },
        ],
    },
});
```

Each fenced quote is matched independently. A source link attached to the quote can narrow the search to one file and commit. Otherwise the quote must match exactly one location across all supplied files. Identical entries are reused. Conflicting copies of the same URL are excluded from local matching. A unique match opens in place with surrounding lines and a **Copy code** button. Only the lines selected with **Ask AI** and their permalink are attached to a follow-up.

A GitHub citation can follow the snippet after explanatory paragraphs. When the answer has one code block, one matched range and one link to that file at the same commit, the widget also looks past simple **Explanation**, **Source** and **Permalink** headings. Other headings end the search.

The preview footer links to the matched lines. A standalone citation to the same range is folded into the preview. If a standalone citation points to a disjoint range, **Original link** in the header preserves that destination. Wider ranges, links to the whole file and links embedded in explanatory text remain in the answer. Matching allows a common indentation change, trailing whitespace and added line labels such as `// Line 73: …`. Separate labeled statements can resolve to separate ranges. Edited or ambiguous snippets retain their original formatting. This works locally without a download and leaves the original message intact for copying or export.

Other previews appear below the block that cites the source. In fenced code, a trailing `//` or `#` comment can contain a permalink, optionally prefixed with a label such as `Line 45:`. The original code stays unchanged. Each distinct range in a snippet can be opened separately. Previews of the same file and commit share one download and reuse syntax highlighting within a reply.

For each supplied file, the widget reuses its text for links to the same repository, commit and path. Opening a preview for any other file requests it from `https://raw.githubusercontent.com` without credentials or a referrer. If your site restricts `connect-src`, allow this origin for previews. The original link remains available if the request fails, the line range is invalid, or the file exceeds 256,000 characters or 4,000 lines.

Select line numbers or drag over code to reveal **Ask AI**. The button attaches one range to the draft. Selecting a different range and clicking **Ask AI** replaces the attachment. Remove it with **×**. Sending appends the commit permalink and numbered lines to the user message in `messages[0].content`. If the combined message exceeds `maxMessageLength`, the draft stays editable until it fits.

#### Methods

- `toggle(forceOpen = null, mode = null)`  
  Opens/closes the widget programmatically. Pass `"chat"` or `"search"` for the `mode` argument to choose which interface to render when opening.

- `sendMessage(text, isNew = true, editIndex = null)`  
  Sends a prompt to the chat endpoint. While streaming, all editable user bubbles are locked and you can call `abortController.abort()` via the Stop button. When `mode === "search"` this method automatically forwards the query to `/search` instead of the SSE endpoint.

- `clearSession()`  
  Clears the in-memory conversation and session ID, resets UI state, and focuses the composer.

- `setExamples(list)`  
  Replaces the welcome-example buttons with a new array of strings. Useful when the host site wants to control onboarding hints dynamically.

- `destroy()`  
  Tears down the widget, removes injected DOM, and detaches listeners. Call this before unmounting if you embed the widget into SPA routes.

Other helper methods (`copyThread`, `retryLast`, etc.) are exposed on the class and can be called if needed, but the list above represents the stable external surface.

#### Properties

```javascript
chat.isOpen; // boolean - modal state
chat.isStreaming; // boolean - actively receiving SSE chunks
chat.mode; // "chat" | "search"
chat.messages; // Array<{ role: "user" | "assistant", content: string }>
chat.sessionId; // string|null - persisted session identifier
```

#### Keyboard & Accessibility

- `Cmd/Ctrl + K` toggles the widget.
- The widget ignores its shortcut when the event was already prevented, is mid-composition, is auto-repeating, or originates inside editable fields.
- `Esc` closes it.
- `Enter` sends a message when not holding `Shift`.
- `Shift + Enter` inserts a newline.
- In a source preview, use `Tab` to reach the line numbers, `Up` and `Down` to move, and `Home` or `End` to jump to the first or last line. Hold `Shift` to select a range, then press `Tab` to reach its GitHub link.
- Buttons expose ARIA labels, and interactive elements are reachable via keyboard navigation. The layout respects reduced motion, prefers-color-scheme, safe areas, and screen reader semantics.

### Backend Contracts

#### `POST /api/chat`

```http
POST /api/chat
Content-Type: application/json
```

Request body:

```json
{
    "messages": [
        {
            "role": "user",
            "content": "What is YOLO11?"
        }
    ],
    "session_id": "optional-session-id",
    "context": {
        "url": "https://docs.ultralytics.com/models/yolov9",
        "title": "YOLOv9: A Leap Forward in Object Detection Technology",
        "description": "Meta description value",
        "path": "/models/yolov9/"
    },
    "analytics": false,
    "edit_index": 4
}
```

Response headers:

- `Content-Type: text/event-stream`
- `X-Session-ID: session-uuid` (save this for follow-up turns)

Response stream (SSE):

```
data: {"content": "You're on the Ultralytics docs page: "}
data: {"content": "\"YOLOv9: A Leap Forward in Object Detection Technology\" — "}
data: {"content": "URL: https://docs.ultralytics.com/models/yolov9"}
data: [DONE]
```

Errors should be emitted as `data: {"error": "...message..."}` so the widget can present a friendly fallback bubble.

#### `POST /api/search`

When the widget is switched into search mode (`chat.toggle(true, "search")` or via the UI tabs) it derives the search URL by swapping `/chat` for `/search` on `apiUrl`.

```json
{
    "query": "YOLO training parameters"
}
```

Response:

```json
{
    "results": [
        {
            "title": "Training Configuration",
            "url": "https://docs.ultralytics.com/usage/training",
            "text": "Step-by-step instructions for configuring Ultralytics training jobs…",
            "score": 0.95
        }
    ]
}
```

### Session Lifecycle

1. The first outbound message sends `"session_id": null`.
2. The backend returns `X-Session-ID`.
3. The widget keeps that value in memory (`chat.sessionId`) — it is not persisted, so each page load starts a new session.
4. All subsequent chat calls send the cached ID until `clearSession()` or a user-triggered thread reset.

### Security

All inbound and outbound text runs through HTML escaping prior to markdown rendering. Code blocks receive optional copy buttons, and links are forced to open in a new tab with `rel="noopener noreferrer"`. To keep CSP strict, serve `chat.min.js` from jsDelivr or host it yourself and allowlist the domain in `script-src`.

### Browser Support

- Chrome / Edge 90+
- Safari 14+
- Firefox 88+
- iOS Safari / Chrome
- Android Chrome / Samsung Internet / Firefox

## Python API

### Installation

The package is not yet published to PyPI; install it from GitHub:

```bash
pip install git+https://github.com/ultralytics/llm.git
```

### `LLMClient` Class (preview)

```python
from ultralytics_llm import LLMClient

client = LLMClient(api_key="your-api-key", api_url="https://api.ultralytics.com")

try:
    response = client.chat("What's new in YOLO11?")
except NotImplementedError:
    print("Python SDK functionality is coming soon.")
```

- `api_key` – Authentication token to use when backend helpers land.
- `api_url` – Override if you host your own bridge.
- `.chat(message: str)` – Placeholder that will expose streaming helpers in a future release. It currently raises `NotImplementedError`.

The package also exposes `ultralytics_llm.__version__` so you can pin features per deployment.

## Error Handling

### JavaScript

`sendMessage()` never rejects. In chat mode, network, HTTP and stream errors are shown as a fallback bubble with a bug-report link and logged with `console.error("Chat error:", err)`; in search mode, they are shown as a "Search error" message and logged with `console.error("Search error:", err)`.

### Python

```python
try:
    response = client.chat("test")
except NotImplementedError:
    # Current release is a stub
    pass
except Exception as exc:
    print(f"Unexpected error: {exc}")
```

## Examples

- [`examples/web/demo.html`](../examples/web/demo.html) – Browser integration demo.

For UI assets and release notes refer back to [`README.md`](../README.md).
