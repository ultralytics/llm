// Ultralytics 🚀 AGPL-3.0 License - https://ultralytics.com/license

// High-level tests for js/chat.js: the real widget in a happy-dom DOM, with only fetch stubbed at the network boundary.

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterEach, expect, spyOn, test } from "bun:test";

GlobalRegistrator.register({ settings: { handleDisabledFileLoadingAsSuccess: true } });
await import("../js/chat.js");

const API = "https://chat.test/api/chat";
const enc = new TextEncoder();
const calls = [];
let chat;

const until = async (cond, ms = 2000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${cond}`);
    await Bun.sleep(5);
  }
};

// SSE response whose body arrives in the given raw chunks (strings or bytes), like a real network stream
const sse = (chunks, headers = {}) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const chunk of chunks) c.enqueue(typeof chunk === "string" ? enc.encode(chunk) : chunk);
        c.close();
      },
    }),
    { headers },
  );
const event = (data) => `data: ${JSON.stringify(data)}\n\n`;

// Route fetch by URL suffix; each handler receives the parsed JSON body and request init
const serve = (routes) => {
  globalThis.fetch = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, body });
    const route = Object.keys(routes).find((k) => url.endsWith(k));
    return routes[route](body, init);
  };
};

const press = (target, key, opts = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
const type = (text) => {
  chat.refs.input.value = text;
  chat.refs.input.dispatchEvent(new Event("input", { bubbles: true }));
};
const groups = () => chat.qsa(".ult-message-group", chat.refs.messages);

afterEach(() => {
  chat?.destroy();
  calls.length = 0;
  document.documentElement.className = "";
  delete document.documentElement.dataset.theme;
  localStorage.clear();
  delete window.hljs;
});

test("opens, closes, follows the page theme, and tears down cleanly", async () => {
  chat = new UltralyticsChat({
    apiUrl: API,
    branding: { name: "Test AI", pillText: "Ask <AI>" },
    welcome: { title: "Hi", message: "<b>Welcome</b>", examples: ["First?", "Second?"] },
    shouldHandleShortcut: (e) => !e.altKey,
  });
  expect(new UltralyticsChat()).toBe(chat); // singleton
  expect(chat.feedbackUrl).toBe("https://chat.test/api/feedback");
  const { pill, modal, backdrop } = chat.refs;
  expect(pill.innerHTML).toContain("<span>Ask &lt;AI&gt;</span>");
  expect(document.getElementById("hljs-script")).not.toBeNull();
  expect(document.querySelector('meta[name="viewport"]').content).toContain("maximum-scale=1");

  // Pill opens the chat modal with welcome text and examples; Escape closes it
  pill.click();
  expect(chat.isOpen).toBe(true);
  expect(modal.style.display).toBe("flex");
  expect(document.body.classList.contains("ult-modal-open")).toBe(true);
  expect(chat.refs.welcome.style.display).toBe("block");
  expect(chat.refs.welcome.innerHTML).toContain("<b>Welcome</b>");
  expect(chat.qsa(".ult-example", modal).map((b) => b.textContent)).toEqual(["First?", "Second?"]);
  await until(() => modal.classList.contains("open") && pill.classList.contains("hidden"));
  press(document, "Escape");
  expect(chat.isOpen).toBe(false);
  expect(modal.classList.contains("open")).toBe(false);
  await until(() => modal.style.display === "none" && backdrop.style.display === "none");

  // Cmd/Ctrl+K opens unless typing in a field or the host vetoes it
  const field = document.body.appendChild(document.createElement("input"));
  press(field, "k", { metaKey: true });
  press(document, "k", { ctrlKey: true, altKey: true });
  expect(chat.isOpen).toBe(false);
  press(document, "k", { ctrlKey: true });
  expect(chat.isOpen).toBe(true);
  backdrop.click();
  expect(chat.isOpen).toBe(false);
  field.remove();

  // Header tooltips follow the pointer
  const close = chat.qs(".ult-chat-close", modal);
  close.dispatchEvent(new MouseEvent("mouseenter"));
  expect(chat.refs.tooltip.classList.contains("show")).toBe(true);
  expect(chat.refs.tooltip.textContent).toBe("Close");
  close.dispatchEvent(new MouseEvent("mouseleave"));
  expect(chat.refs.tooltip.classList.contains("show")).toBe(false);

  // Explicit page themes override the OS preference for the widget and the code highlighting theme
  const light = document.getElementById("hljs-theme-light");
  const dark = document.getElementById("hljs-theme-dark");
  expect([pill.style.colorScheme, light.media]).toEqual(["", "(prefers-color-scheme: light)"]);
  document.documentElement.classList.add("dark");
  await until(() => modal.style.colorScheme === "dark");
  expect([light.media, dark.media]).toEqual(["not all", "all"]);
  document.documentElement.className = "";
  document.documentElement.dataset.theme = "light";
  await until(() => pill.style.colorScheme === "light");
  expect([light.media, dark.media]).toEqual(["all", "not all"]);

  // Host pages that wipe the body get the widget back
  pill.remove();
  await until(() => pill.parentNode === document.body);

  // Dragging parks the pill and remembers the spot; a click right after a drag does not open the chat
  pill.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 900, clientY: 700, pointerId: 1 }));
  document.dispatchEvent(new PointerEvent("pointermove", { clientX: 902, clientY: 701 })); // below drag threshold
  expect(pill.style.left).toBe("");
  document.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 100 }));
  document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
  pill.click();
  expect(chat.isOpen).toBe(false);
  const saved = JSON.parse(localStorage.getItem("ultralytics-chat-pill-position"));
  expect(saved.left).toMatch(/px$/);
  window.dispatchEvent(new Event("resize"));

  // destroy() removes everything and a new instance restores the parked pill
  chat.destroy();
  expect(document.querySelector(".ultralytics-chat-pill, .ult-chat-modal, .ult-backdrop")).toBeNull();
  chat = new UltralyticsChat({ apiUrl: `${API}/` });
  expect(chat).not.toBe(pill);
  expect(chat.refs.pill.style.left).toBe(saved.left);
  expect(chat.feedbackUrl).toBe("https://chat.test/api/chat/feedback");
});

test("renders assistant markdown safely", () => {
  chat = new UltralyticsChat({ apiUrl: API });
  const md = [
    "# Title",
    "## Section with `code`",
    "### Sub",
    "First line",
    "second line with **bold**, __strong__, *em*, _also em_ and <script>alert(1)</script>",
    "",
    "See [**docs**](https://docs.ultralytics.com/a_b) or https://ultralytics.com/x_y_z.",
    "",
    "- one",
    "* two",
    "1. first",
    "2. second",
    "> quoted *text*",
    "> more",
    "",
    "| Model | mAP |",
    "|:---|---:|",
    "| YOLO11n | 39.5 |",
    "",
    "  ```python",
    "  print('<hi>')",
    "  ```",
    "```",
    "plain",
    "```",
  ].join("\r\n");
  const html = chat.renderMarkdown(md);
  for (const fragment of [
    "<h1>Title</h1>",
    "<h2>Section with <code>code</code></h2>",
    "<h3>Sub</h3>",
    "<p>First line\nsecond line with <strong>bold</strong>, <strong>strong</strong>, <em>em</em>, <em>also em</em> and &lt;script&gt;alert(1)&lt;/script&gt;</p>",
    '<a href="https://docs.ultralytics.com/a_b" target="_blank" rel="noopener noreferrer"><strong>docs</strong></a>',
    '<a href="https://ultralytics.com/x_y_z" target="_blank" rel="noopener noreferrer">https://ultralytics.com/x_y_z</a>.',
    "<ul><li>one</li><li>two</li></ul><ol><li>first</li><li>second</li></ol>",
    "<blockquote><p>quoted <em>text</em>\nmore</p></blockquote>",
    '<div class="ult-table-wrap"><table><thead><tr><th>Model</th><th>mAP</th></tr></thead><tbody><tr><td>YOLO11n</td><td>39.5</td></tr></tbody></table></div>',
    '<div class="ult-code-block"><pre><code class="lang-python">print(&#039;&lt;hi&gt;&#039;)\n</code></pre><button class="ult-code-copy"',
    '<code class="lang-">plain\n</code>',
  ])
    expect(html).toContain(fragment);
  expect(html).not.toContain("<script>");
  expect(chat.renderMarkdown("```js\nx\n```", true)).toBe(
    '<div class="ult-code-block"><pre><code class="lang-js">x\n</code></pre></div>',
  );
  expect(chat.renderMarkdown("")).toBe("");
  // Text that looks like an internal placeholder is shown as written, not swapped for a link or code span
  expect(chat.renderInline("@@ULTLINK0@@ @@ULTCODE0@@ [a](https://x.io) `b`")).toBe(
    '&#64;@ULTLINK0@@ &#64;@ULTCODE0@@ <a href="https://x.io" target="_blank" rel="noopener noreferrer">a</a> <code>b</code>',
  );
});

test("streams a chat reply and supports copy, feedback, retry, edit, download and new chat", async () => {
  window.hljs = { highlightElement: (b) => (b.dataset.highlighted = "yes") };
  chat = new UltralyticsChat({ apiUrl: API, instructions: "Be brief", pageContent: true });
  document.title = "Docs page";
  const main = document.body.appendChild(document.createElement("main"));
  main.innerHTML = "<h1>Quickstart</h1><script>ignored()</script><p data-chat-ignore>skip</p><p>Install it</p>";
  // JSON events split across network chunks, one of them in the middle of a multibyte character
  const emoji = enc.encode('ld 😀"}\n\n');
  const firstReply = [
    "data: [DONE]\n",
    'data: {"content":"Hello ',
    'wor"}\n\ndata: {"content":"',
    emoji.slice(0, 5),
    emoji.slice(5),
    event({ content: "\n\n```python\nprint(1)\n```" }),
    "data: [DONE]\n\n",
  ];
  let n = 0;
  serve({
    "/chat": () =>
      n++ === 0
        ? sse(firstReply, {
            "X-Session-ID": "sess-1",
            "X-Total-User-Messages": "3",
            "X-Active-User-Messages": "2",
          })
        : sse([event({ content: `Reply ${n}` })]),
    "/feedback": () => new Response("{}"),
  });

  chat.toggle(true);
  type("What is YOLO?");
  await until(() => chat.refs.send.style.display === "flex");
  expect(chat.refs.send.getAttribute("aria-label")).toBe("Send");
  press(chat.refs.input, "Enter");
  expect(chat.isStreaming).toBe(true);
  expect(chat.refs.send.getAttribute("aria-label")).toBe("Stop");
  await until(() => !chat.isStreaming);

  expect(calls[0].url).toBe(API);
  expect(calls[0].body).toEqual({
    messages: [{ role: "user", content: "What is YOLO?" }],
    session_id: null,
    context: { url: location.href, title: "Docs page", description: "Quickstart Install it", path: location.pathname },
    analytics: true,
    instructions: "Be brief",
  });
  expect(chat.messages).toEqual([
    { role: "user", content: "What is YOLO?" },
    { role: "assistant", content: "Hello world 😀\n\n```python\nprint(1)\n```" },
  ]);
  expect(chat.sessionId).toBe("sess-1");
  expect(chat.refs.input.value).toBe("");
  const answer = chat.qs(".ult-message.assistant", chat.refs.messages);
  expect(answer.innerHTML).toContain("<p>Hello world 😀</p>");
  expect(chat.qs("pre code", answer).className).toBe("lang-python language-python");
  expect(chat.qs(".ult-chat-footer", chat.refs.modal).textContent).toStartWith("3 messages (2 active) · Powered by");
  expect(chat.qs(".ult-message[contenteditable]", chat.refs.messages).contentEditable).toBe("true");

  // Copy the code block, the response, and the whole thread
  chat.qs(".ult-code-copy", answer).click();
  await Bun.sleep(5);
  expect(await navigator.clipboard.readText()).toBe("print(1)\n");
  chat.qs('[data-action="copy"]', chat.refs.messages).click();
  await Bun.sleep(5);
  expect(await navigator.clipboard.readText()).toBe(chat.messages[1].content);
  chat.qs(".ult-chat-copy", chat.refs.modal).click();
  await Bun.sleep(5);
  expect(await navigator.clipboard.readText()).toBe(
    `You: What is YOLO?\n\n---\n\nUltralytics AI: ${chat.messages[1].content}`,
  );
  expect(chat.qs(".ult-chat-copy", chat.refs.modal).classList.contains("success")).toBe(true);

  // Action tooltips inside the thread
  const like = chat.qs('[data-action="like"]', chat.refs.messages);
  like.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  expect(chat.refs.tooltip.textContent).toBe("Good response");
  like.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  expect(chat.refs.tooltip.classList.contains("show")).toBe(false);

  // Feedback votes on the latest query of this session
  like.click();
  await until(() => calls.length === 2);
  expect(calls[1]).toEqual({
    url: "https://chat.test/api/feedback",
    body: { session_id: "sess-1", query_index: 0, vote: true },
  });
  await until(() => like.classList.contains("success"));

  // Retry re-asks the same question as an edit of message 0
  chat.qs('[data-action="retry"]', chat.refs.messages).click();
  await until(() => calls.length === 3 && !chat.isStreaming);
  expect(calls[2].body).toMatchObject({
    messages: [{ role: "user", content: "What is YOLO?" }],
    session_id: "sess-1",
    edit_index: 0,
  });
  expect(chat.messages.map((m) => m.content)).toEqual(["What is YOLO?", "Reply 2"]);
  expect(groups()).toHaveLength(2);

  // Editing the user message in place and pressing the edit button restarts from it
  const userMsg = chat.qs(".ult-message[contenteditable]", chat.refs.messages);
  userMsg.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(userMsg.classList.contains("ult-message-editing")).toBe(true);
  userMsg.textContent = "What is YOLO11?";
  userMsg.dispatchEvent(new Event("input", { bubbles: true }));
  chat.qs('[data-action="edit"]', chat.refs.messages).click();
  await until(() => calls.length === 4 && !chat.isStreaming);
  expect(calls[3].body).toMatchObject({ messages: [{ role: "user", content: "What is YOLO11?" }], edit_index: 0 });
  expect(chat.messages.map((m) => m.content)).toEqual(["What is YOLO11?", "Reply 3"]);

  // Escape reverts an unsent edit; Enter submits one
  userMsg.textContent = "draft";
  press(userMsg, "Escape");
  expect(userMsg.textContent).toBe("What is YOLO11?");
  userMsg.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  expect(userMsg.classList.contains("ult-message-editing")).toBe(false);
  userMsg.textContent = "Explain YOLO11";
  press(userMsg, "Enter");
  await until(() => calls.length === 5 && !chat.isStreaming);
  expect(chat.messages.map((m) => m.content)).toEqual(["Explain YOLO11", "Reply 4"]);

  // A vote on an earlier answer is recorded against that answer's query, not the latest one
  await chat.sendMessage("And YOLO26?");
  chat.qs('[data-action="dislike"]', chat.refs.messages).click();
  await until(() => calls.length === 7);
  expect(calls[6].body).toEqual({ session_id: "sess-1", query_index: 0, vote: false });

  // Download saves the thread as a dated text file
  let downloaded;
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    downloaded = this.download;
  };
  chat.qs(".ult-chat-download", chat.refs.modal).click();
  HTMLAnchorElement.prototype.click = click;
  expect(downloaded).toMatch(/^ultralytics-ai-chat-\d{4}-\d{2}-\d{2}\.txt$/);

  // New chat clears the thread and the server session
  chat.qs(".ult-chat-clear", chat.refs.modal).click();
  expect([chat.messages, chat.sessionId, groups().length]).toEqual([[], null, 0]);
  expect(chat.refs.welcome.style.display).toBe("block");
  expect(chat.qs(".ult-chat-footer", chat.refs.modal).textContent).toBe("Powered by Ultralytics Chat");

  // Example buttons send their question; reopening re-renders the stored history
  chat.qs(".ult-example", chat.refs.modal).click();
  await until(() => calls.length === 8 && !chat.isStreaming);
  expect(calls[7].body.messages[0].content).toBe("What's new in YOLO11?");
  chat.toggle(false);
  chat.toggle(true, "chat");
  expect(groups().map((g) => g.dataset.role)).toEqual(["user", "assistant"]);
  main.remove();
});

test("shows errors, stops generation, and handles feedback failures", async () => {
  chat = new UltralyticsChat({ apiUrl: API, maxMessageLength: 20 });
  let release;
  serve({
    "/chat": (body, init) => {
      const q = body.messages[0].content;
      if (q === "fail") return new Response("", { status: 500 });
      if (q === "server error") return sse([event({ content: "Partial" }), event({ error: "Model overloaded" })]);
      if (q === "ok") return sse([event({ content: "Fine" })]);
      // Hang until the client aborts, like a slow model
      return new Response(
        new ReadableStream({
          start(c) {
            release = () => c.error(new DOMException("aborted", "AbortError"));
            init.signal.addEventListener("abort", release);
          },
        }),
      );
    },
    "/feedback": () => new Response("", { status: 503 }),
  });
  chat.toggle(true);
  const lastText = () => groups().at(-1).textContent;

  await chat.sendMessage("fail");
  expect(lastText()).toContain("Sorry, I encountered an error");
  expect(chat.messages).toEqual([{ role: "user", content: "fail" }]);

  // An error event in the stream is reported instead of leaving a silent partial answer
  await chat.sendMessage("server error");
  expect(lastText()).toContain("Sorry, I encountered an error");
  expect(chat.messages.map((m) => m.role)).toEqual(["user", "user"]);

  // A vote on an answer that follows failed questions names its own question, live and after reopening
  await chat.sendMessage("ok");
  for (const expected of [4, 5]) {
    chat.qsa('[data-action="like"]', chat.refs.messages).at(-1).click();
    await until(() => calls.length === expected);
    expect(calls.at(-1).body.query_index).toBe(2);
    chat.toggle(false);
    chat.toggle(true, "chat");
  }

  // Over-long input is shortened with a warning; the stop button aborts a slow reply
  type("x".repeat(25));
  expect(chat.refs.tooltip.textContent).toBe(""); // the textarea's maxlength stops typing past the limit in browsers
  const pending = chat.sendMessage("y".repeat(25));
  expect(chat.refs.tooltip.textContent).toBe("⚠️ Message shortened to fit");
  await until(() => calls.length === 6);
  expect(calls[5].body.messages[0].content).toBe("y".repeat(20));
  expect(await chat.editAndRestart(0, "busy")).toBe(false); // edits wait for the stream to finish
  chat.refs.send.click();
  await pending;
  expect(lastText()).toContain("Generation stopped.");
  expect(chat.isStreaming).toBe(false);

  // Feedback is not sent before any question or when the server rejects it
  chat.clearSession();
  expect(await chat.feedback("up")).toBe(false);
  chat.messages.push({ role: "user", content: "q" });
  expect(await chat.feedback("down")).toBe(false);
  expect(calls.at(-1).body).toEqual({ session_id: null, query_index: 0, vote: false });
});

test("adds tools to the request and searches the docs", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  serve({
    "/chat": () => sse([event({ content: "ok" })]),
    "/search": (body) => {
      if (body.query === "nothing") return Response.json({ results: [] });
      if (body.query === "broken") return new Response("", { status: 502 });
      return Response.json({
        results: [
          {
            title: "Train <mode>",
            url: "https://docs.ultralytics.com/modes/train/",
            text: "t".repeat(200),
            score: 0.876,
          },
          { title: "Local", url: "not a url", text: "short" },
        ],
      });
    },
  });
  chat.toggle(true);
  const { toolAdd, toolsDropdown, toolBadges } = chat.refs;

  // Tools dropdown: open, pick GitHub, close on outside click, remove via its badge
  toolAdd.click();
  expect(toolsDropdown.classList.contains("open")).toBe(true);
  chat.qs('[data-tool="github"]', toolsDropdown).click();
  expect(toolsDropdown.classList.contains("open")).toBe(false);
  expect(toolBadges.classList.contains("hidden")).toBe(false);
  expect(toolBadges.textContent).toBe("GitHub");
  toolAdd.click();
  expect(chat.qs('[data-tool="github"]', toolsDropdown).classList.contains("selected")).toBe(true);
  document.body.click();
  expect(toolsDropdown.classList.contains("open")).toBe(false);
  await chat.sendMessage("Latest release?");
  expect(calls[0].body.tools).toEqual(["github"]);
  const badge = chat.qs(".ult-tool-badge", toolBadges);
  badge.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  expect(chat.refs.tooltip.textContent).toBe("Remove");
  badge.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
  badge.click();
  expect(toolBadges.classList.contains("hidden")).toBe(true);

  // Search mode posts to /search and renders result cards
  chat.toggle(true, "search");
  expect(chat.refs.modal.dataset.mode).toBe("search");
  expect(chat.refs.input.placeholder).toBe("Search for...");
  expect(chat.qsa(".ult-example", chat.refs.modal).map((b) => b.textContent)).toContain("export formats");
  await chat.sendMessage("training");
  expect(calls.at(-1)).toEqual({ url: "https://chat.test/api/search", body: { query: "training" } });
  const cards = chat.qsa(".ult-search-result", chat.refs.messages);
  expect(cards).toHaveLength(2);
  expect(cards[0].innerHTML).toContain("Train &lt;mode&gt;</a>");
  expect(cards[0].innerHTML).toContain("favicons?sz=32&amp;domain=docs.ultralytics.com");
  expect(chat.qs(".ult-search-result-snippet", cards[0]).textContent).toBe(`${"t".repeat(150)}...`);
  expect(chat.qs(".ult-search-result-meta", cards[0]).textContent).toBe("Match: 88%docs.ultralytics.com");
  expect(chat.qs(".ult-search-result-meta", cards[1]).textContent).toBe("Match: 0%");
  await chat.sendMessage("nothing");
  expect(chat.refs.messages.textContent).toBe("No results found. Try different keywords.");
  await chat.sendMessage("broken");
  expect(chat.refs.messages.textContent).toBe("Search error: HTTP 502");
  expect(chat.messages.map((m) => m.content)).toEqual(["Latest release?", "ok"]); // search does not touch the chat thread
});

const sha = "a".repeat(40);
const blob = `https://github.com/ultralytics/inference/blob/${sha}/src/matching.rs`;
const raw = `https://raw.githubusercontent.com/ultralytics/inference/${sha}/src/matching.rs`;

test("previews distinct pinned Ultralytics links on demand and preserves the original reply", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  const href = blob + "#L2-L3";
  const links = [
    href,
    href,
    blob,
    blob + "#L0",
    blob + "#L3-L2",
    href.replace(sha, "main"),
    href.replace(sha, sha.slice(0, 7)),
    href.replace("ultralytics", "other"),
    href.replace("github.com", "github.com.example.org"),
  ];
  const content = links.map((link) => `[file](${link})`).join(" ");
  const bytes = enc.encode("α\r\n\r\n<img src=x>\r\nlast\r\n");
  serve({
    "/chat": () => sse([event({ content })]),
    [raw]: (_, init) => {
      expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
      return sse([bytes.slice(0, 1), bytes.slice(1)]);
    },
  });
  chat.toggle(true);
  await chat.sendMessage("Show source");
  const cards = chat.qsa("details.ult-source", chat.refs.messages);
  expect(cards).toHaveLength(1);
  expect(chat.qsa(".ult-message.assistant a", chat.refs.messages).map((a) => a.href)).toEqual(links);
  const [card] = cards;
  expect(card.querySelector("summary").textContent).toBe("src/matching.rs · L2-L3");
  expect(card.open).toBe(false);
  expect(calls).toHaveLength(1);
  card.open = true;
  await until(() => card.querySelector("footer"));
  expect(card.querySelector("code").textContent).toBe("α\n\n<img src=x>\nlast");
  expect(card.querySelector("img")).toBeNull();
  expect(card.querySelector("code").classList.contains("nohighlight")).toBe(true);
  expect(card.querySelectorAll(".ult-source-gutter button")).toHaveLength(4);
  const { style } = card.querySelector("pre");
  const height = parseFloat(getComputedStyle(card.querySelector("code")).lineHeight);
  expect(height).toBeGreaterThan(0);
  expect(style.getPropertyValue("--source-y")).toBe(`${height}px`);
  expect(style.getPropertyValue("--source-height")).toBe(`${2 * height}px`);
  expect(card.querySelector("footer a").href).toBe(href);
  expect(chat.formatThread()).toEndWith(content);
  card.open = false;
  card.open = true;
  expect(calls.map((c) => c.url)).toEqual([API, raw]);
});

test("auto-opens only the first source in a new reply, never when restoring history", async () => {
  chat = new UltralyticsChat({ apiUrl: API, ui: { autoOpenSource: true } });
  window.hljs = { getLanguage: (lang) => lang === "rs", highlightElement: (el) => (el.dataset.highlighted = "yes") };
  const content = `[first](${blob}#L1) [second](${blob}#L2)`;
  let stream;
  const body = new ReadableStream({
    start(controller) {
      stream = controller;
    },
  });
  serve({
    "/chat": () => new Response(body),
    [raw]: () => new Response("one\ntwo"),
  });
  chat.toggle(true);
  const reply = chat.sendMessage("Show both");
  stream.enqueue(enc.encode(event({ content })));
  await until(() => chat.qs(".ult-message.assistant a", chat.refs.messages));
  expect(chat.qs(".ult-source", chat.refs.messages)).toBeNull();
  expect(calls).toHaveLength(1);
  stream.close();
  await reply;
  const cards = () => chat.qsa("details.ult-source", chat.refs.messages);
  await until(() => chat.qs(".ult-source footer", chat.refs.messages));
  expect(cards().map((card) => card.open)).toEqual([true, false]);
  expect(cards()[0].querySelector("code.language-rs").dataset.highlighted).toBe("yes");
  expect(cards()[0].querySelector("footer a").hash).toBe("#L1");
  chat.renderChatHistory();
  expect(cards().map((card) => card.open)).toEqual([false, false]);
  expect(calls.map((c) => c.url)).toEqual([API, raw]);
});

test("selects and copies source ranges by keyboard, mouse and touch with one tab stop", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  serve({ [raw]: () => new Response("one\ntwo\nthree\nfour") });
  const card = chat.addMessageToUI("assistant", `[file](${blob}#L2-L3)`).querySelector("details");
  card.open = true;
  await until(() => card.querySelector("footer"));
  const lines = chat.qsa(".ult-source-gutter button", card);
  const selection = () => card.querySelector("footer a").hash;
  const tabStops = () => lines.filter((button) => button.tabIndex === 0).map((button) => button.textContent);
  expect(tabStops()).toEqual(["2"]);
  lines[1].focus();
  for (const [key, shiftKey, line, hash] of [
    ["ArrowDown", false, 3, "#L3"],
    ["ArrowUp", true, 2, "#L2-L3"],
    ["Home", true, 1, "#L1-L3"],
    ["ArrowUp", false, 1, "#L1-L3"],
    ["End", false, 4, "#L4"],
    ["ArrowDown", false, 4, "#L4"],
  ]) {
    press(document.activeElement, key, { shiftKey });
    expect(document.activeElement).toBe(lines[line - 1]);
    expect(tabStops()).toEqual([String(line)]);
    expect(selection()).toBe(hash);
  }
  expect(press(lines[3], "Tab")).toBe(true);
  expect(press(lines[3], "ArrowUp", { ctrlKey: true })).toBe(true);
  expect(selection()).toBe("#L4");
  lines[1].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  expect(selection()).toBe("#L2-L4");
  expect(chat.qs(".ult-message.assistant a", chat.refs.messages).hash).toBe("#L2-L3");
  card.querySelector('[aria-label="Copy GitHub link"]').click();
  expect(await navigator.clipboard.readText()).toBe(blob + "#L2-L4");
  for (const i of [2, 0]) lines[i].dispatchEvent(new PointerEvent("click", { bubbles: true, pointerType: "touch" }));
  expect(selection()).toBe("#L1-L3");
  card.open = false;
  card.open = true;
  expect(selection()).toBe("#L2-L3");
  expect(tabStops()).toEqual(["2"]);
});

test("loads a source at both the character and line limits", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  const text = ("a".repeat(63) + "\n").repeat(4000);
  serve({ [raw]: () => new Response(text) });
  const card = chat.addMessageToUI("assistant", `[last](${blob}#L4000)`).querySelector("details");
  card.open = true;
  await until(() => card.querySelector("footer"));
  expect(card.querySelector("footer a").hash).toBe("#L4000");
  expect(card.querySelector("code").textContent).toBe(text.slice(0, -1));
});

test("avoids duplicate requests while loading and ignores results from a cleared chat", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  const pending = Promise.withResolvers();
  serve({ [raw]: async () => new Response(await pending.promise) });
  const add = () => chat.addMessageToUI("assistant", `[file](${blob}#L1)`).querySelector("details");
  const old = add();
  old.open = true;
  old.open = false;
  old.open = true;
  expect(calls).toHaveLength(1);
  chat.clearSession();
  const current = add();
  current.open = true;
  pending.resolve("one");
  await until(() => current.querySelector("footer"));
  expect(calls).toHaveLength(2);
  expect(old.querySelector("code")).toBeNull();
  expect(current.querySelector("code").textContent).toBe("one");
});

test("keeps the GitHub link when a source is unavailable, invalid or too large", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  const href = blob + "#L2";
  const errors = spyOn(console, "error").mockImplementation(() => {});
  try {
    for (const respond of [
      () => new Response("missing", { status: 404 }),
      () => new Response(null),
      () => new Response(""),
      () => Promise.reject(new TypeError("offline")),
      () => Promise.reject(new DOMException("timeout", "TimeoutError")),
      () => Promise.reject(new DOMException("aborted", "AbortError")),
      () => new Response(new Uint8Array([255])),
      () => new Response("ab\0c\nd"),
      () => new Response("only one line\n"),
      () => new Response("a\n".repeat(4001)),
      () => sse(["a".repeat(255999), "\nb"]),
      () => Promise.reject(new ReferenceError("unexpected")),
    ]) {
      serve({ [raw]: respond });
      const answer = chat.addMessageToUI("assistant", `[file](${href})`);
      answer.querySelector("details").open = true;
      await until(() => !answer.querySelector("details"));
      expect(answer.querySelector("a").href).toBe(href);
    }
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledWith("Source preview failed", expect.any(ReferenceError));
  } finally {
    errors.mockRestore();
  }
});

test("attaches only the selected lines to one explicit follow-up and preserves the draft", async () => {
  chat = new UltralyticsChat({ apiUrl: API });
  serve({
    [raw]: () => new Response("before\nline two\n\nline four\nafter"),
    "/chat": () => sse([event({ content: "answer" })]),
  });
  chat.toggle(true);
  const card = chat.addMessageToUI("assistant", `[file](${blob}#L1)`).querySelector("details");
  card.open = true;
  await until(() => card.querySelector("footer"));
  const ask = card.querySelector(".ult-source-ask");
  const chip = () => chat.qs(".ult-source-context", chat.refs.modal);
  const lines = chat.qsa(".ult-source-gutter button", card);
  expect(ask.hidden).toBe(true);
  type("Why?");
  lines[3].click();
  expect(ask.hidden).toBe(false);
  ask.click();
  expect(chip().textContent).toContain("L4");
  chip().click();
  expect(chip()).toBeNull();
  const code = card.querySelector("code");
  const selection = window.getSelection();
  const range = document.createRange();
  range.setStart(code.firstChild, 8);
  range.setEnd(code.firstChild, 27);
  selection.addRange(range);
  code.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  expect(card.querySelector("footer a").hash).toBe("#L2-L4");
  selection.removeAllRanges();
  ask.click();
  expect(document.activeElement).toBe(chat.refs.input);
  expect(chat.refs.input.value).toBe("Why?");
  expect(calls).toHaveLength(1);
  const excerpt = chip().dataset.excerpt;
  expect(excerpt).toContain(blob + "#L2-L4");
  expect(excerpt).toEndWith("2: line two\n3: \n4: line four\n```");
  chat.config.maxMessageLength = excerpt.length;
  lines[0].click();
  lines[4].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  ask.click();
  chat.refs.send.click();
  expect(calls).toHaveLength(1);
  expect(chip().dataset.excerpt).toBe(excerpt);
  chat.config.maxMessageLength += 4;
  press(chat.refs.input, "Enter");
  await until(() => !chat.isStreaming);
  expect(calls.at(-1).body.messages[0].content).toBe("Why?" + excerpt);
  expect(chip()).toBeNull();
  type("Next");
  chat.refs.send.click();
  await until(() => !chat.isStreaming);
  expect(calls.at(-1).body.messages[0].content).toBe("Next");
});
