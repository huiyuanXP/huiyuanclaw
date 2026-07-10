import { readFileSync } from "node:fs";
import {
  clearInterval as nodeClearInterval,
  clearTimeout as nodeClearTimeout,
  setInterval as nodeSetInterval,
  setTimeout as nodeSetTimeout,
} from "node:timers";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";

const html = readFileSync(new URL("../templates/chat.html", import.meta.url), "utf8");
const script = readFileSync(new URL("../static/chat.js", import.meta.url), "utf8");

const session = {
  id: "s-runtime",
  folder: "/Users/huiyuan/Desktop/projects/huiyuanclaw",
  name: "Runtime smoke",
  tool: "codex",
  model: "gpt-5.5",
  status: "idle",
  queuedMessageCount: 0,
  queuedMessages: [],
};

function stripScripts(value) {
  return value
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<link rel="stylesheet" href="https:\/\/cdn\.jsdelivr\.net[\s\S]*?>/g, "");
}

function jsonResponse(window, value) {
  return new window.Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });
}

function waitFor(assertion, { timeoutMs = 1000 } = {}) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      try {
        resolve(assertion());
      } catch (error) {
        if (Date.now() - started > timeoutMs) {
          reject(error);
          return;
        }
        setTimeout(tick, 10);
      }
    };
    tick();
  });
}

function setInput(window, element, value) {
  element.value = value;
  element.dispatchEvent(new window.Event("input", { bubbles: true }));
}

function createStorage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key) {
      const normalizedKey = String(key);
      return values.has(normalizedKey) ? values.get(normalizedKey) : null;
    },
    key(index) {
      return [...values.keys()][index] ?? null;
    },
    removeItem(key) {
      values.delete(String(key));
    },
    setItem(key, value) {
      values.set(String(key), String(value));
    },
  };
}

function installLocation(window, initialHref) {
  let current = new URL(initialHref);
  const update = (href) => {
    current = new URL(href, current.href);
  };
  const location = {
    get hash() { return current.hash; },
    set hash(value) { current.hash = value; },
    get host() { return current.host; },
    get hostname() { return current.hostname; },
    get href() { return current.href; },
    set href(value) { update(value); },
    get origin() { return current.origin; },
    get pathname() { return current.pathname; },
    set pathname(value) { current.pathname = value; },
    get port() { return current.port; },
    get protocol() { return current.protocol; },
    get search() { return current.search; },
    set search(value) { current.search = value; },
    assign(value) { update(value); },
    reload() {},
    replace(value) { update(value); },
    toString() { return current.href; },
  };
  const history = {
    pushState(_state, _title, url) {
      if (url) update(url);
    },
    replaceState(_state, _title, url) {
      if (url) update(url);
    },
  };
  Object.defineProperty(window, "location", { configurable: true, value: location });
  Object.defineProperty(window, "history", { configurable: true, value: history });
}

function installTrackedTimers(window) {
  const timeouts = new Set();
  const intervals = new Set();
  window.setTimeout = (callback, ms = 0, ...args) => {
    const id = nodeSetTimeout(() => {
      timeouts.delete(id);
      callback(...args);
    }, ms);
    timeouts.add(id);
    return id;
  };
  window.clearTimeout = (id) => {
    timeouts.delete(id);
    nodeClearTimeout(id);
  };
  window.setInterval = (callback, ms = 0, ...args) => {
    const id = nodeSetInterval(callback, ms, ...args);
    intervals.add(id);
    return id;
  };
  window.clearInterval = (id) => {
    intervals.delete(id);
    nodeClearInterval(id);
  };
  return () => {
    for (const id of timeouts) nodeClearTimeout(id);
    for (const id of intervals) nodeClearInterval(id);
    timeouts.clear();
    intervals.clear();
  };
}

function installBrowserAPIs(window) {
  installLocation(window, "http://127.0.0.1/chat");
  const cleanupTimers = installTrackedTimers(window);
  Object.assign(window, {
    window,
    self: window,
    globalThis: window,
    innerWidth: 1280,
    innerHeight: 800,
    localStorage: createStorage(),
    sessionStorage: createStorage(),
  });
  Object.defineProperty(window.document, "visibilityState", { configurable: true, value: "visible" });
  window.document.execCommand = () => true;
  Object.assign(window.navigator, {
    clipboard: { writeText: async () => {} },
    maxTouchPoints: 0,
  });
  window.NodeFilter = {
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
    FILTER_SKIP: 3,
    SHOW_TEXT: 4,
  };
  window.matchMedia = (query) => ({
    matches: /\(min-width:\s*768px\)/.test(query),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  window.getComputedStyle = () => ({
    getPropertyValue: () => "",
    lineHeight: "24px",
  });
  window.focus = () => {};
  window.open = () => null;
  window.alert = () => {};
  window.confirm = () => true;
  window.Notification = class {
    static permission = "denied";
    static requestPermission() { return Promise.resolve("denied"); }
    close() {}
  };
  window.URL.createObjectURL = () => "blob:runtime-smoke";
  window.URL.revokeObjectURL = () => {};

  const elementPrototype = window.HTMLElement?.prototype;
  if (elementPrototype) {
    elementPrototype.scrollIntoView = () => {};
    for (const [name, value] of [["scrollHeight", 120], ["clientHeight", 100], ["offsetHeight", 32], ["offsetWidth", 160]]) {
      Object.defineProperty(elementPrototype, name, { configurable: true, get: () => value });
    }
  }
  for (const prototype of [window.HTMLInputElement?.prototype, window.HTMLTextAreaElement?.prototype]) {
    if (!prototype) continue;
    prototype.select = function () {
      this.selectionStart = 0;
      this.selectionEnd = this.value.length;
    };
    prototype.setSelectionRange = function (start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    };
  }
  if (window.HTMLSelectElement?.prototype) {
    Object.defineProperty(window.HTMLSelectElement.prototype, "value", {
      configurable: true,
      get() {
        return this._value ?? this.querySelector("option")?.value ?? "";
      },
      set(value) {
        this._value = String(value);
      },
    });
  }
  return cleanupTimers;
}

async function loadRuntimeApp() {
  Object.assign(session, {
    status: "idle",
    queuedMessageCount: 0,
    queuedMessages: [],
  });
  const window = parseHTML(stripScripts(html));
  const { document } = window;
  const cleanupTimers = installBrowserAPIs(window);
  const quickReplies = ["Continue", "Verify UI", "Show diff"];
  const fetchCalls = [];
  const sentMessages = [];

  window.HTMLCanvasElement.prototype.getContext = () => ({
    clearRect() {},
    save() {},
    translate() {},
    rotate() {},
    drawImage() {},
    restore() {},
  });
  window.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
  window.Audio = class {
    pause() {}
    play() { return Promise.resolve(); }
    addEventListener() {}
    removeEventListener() {}
  };
  window.Image = class {
    set src(value) { this._src = value; }
    get src() { return this._src; }
  };
  window.marked = { parse: (value) => `<p>${String(value).replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch])}</p>` };
  window.hljs = { highlightElement() {} };
  window.renderMathInElement = () => {};
  window.katex = { renderToString: (value) => value };

  window.fetch = async (input, init = {}) => {
    const url = String(typeof input === "string" ? input : input.url);
    fetchCalls.push({ url, init });
    if (url.startsWith("/api/tools")) {
      return jsonResponse(window, { tools: [
        { id: "codex", name: "Codex", available: true },
        { id: "claude", name: "Claude Code", available: true },
      ] });
    }
    if (url.startsWith("/api/models")) {
      const tool = new URL(url, window.location.href).searchParams.get("tool") || "codex";
      const models = tool === "claude"
        ? [{ id: "opus[1m]", label: "opus[1m]" }, { id: "sonnet", label: "sonnet" }]
        : [{ id: "gpt-5.5", label: "gpt-5.5" }, { id: "gpt-5.4", label: "gpt-5.4" }];
      return jsonResponse(window, { models, defaultModel: models[0].id });
    }
    if (url.startsWith("/api/quick-replies")) {
      if (init.method === "PUT") {
        const body = JSON.parse(init.body || "{}");
        quickReplies.splice(0, quickReplies.length, ...(body.buttons || []));
        return jsonResponse(window, { ok: true });
      }
      return jsonResponse(window, { buttons: quickReplies });
    }
    if (url.startsWith("/api/session-labels")) return jsonResponse(window, { labels: [] });
    if (url.startsWith("/api/ui-settings")) return jsonResponse(window, {});
    if (url.startsWith("/api/reports")) return jsonResponse(window, []);
    if (url.startsWith("/api/restart/pending")) return jsonResponse(window, { pending: false });
    if (url.startsWith("/api/schedules")) return jsonResponse(window, { schedules: [] });
    if (url.startsWith("/api/workflow-runs")) return jsonResponse(window, { runs: [] });
    return jsonResponse(window, {});
  };

  class FakeWebSocket {
    static OPEN = 1;
    static CLOSED = 3;

    constructor() {
      this.readyState = FakeWebSocket.OPEN;
      this.listeners = new Map();
      window.setTimeout(() => this.onopen?.(), 0);
    }

    send(raw) {
      const msg = JSON.parse(raw);
      sentMessages.push(msg);
      if (msg.action === "list") {
        this.emit("sessions", { sessions: [session] });
      } else if (msg.action === "attach") {
        this.emit("session", { session });
        this.emit("history", { events: [
          { type: "message", role: "user", content: "Please apply the new UI." },
          { type: "message", role: "assistant", content: "Quick Replies are above the composer and message actions expand inline." },
        ] });
      } else if (msg.action === "send") {
        session.status = "running";
        session.queuedMessageCount = 1;
        session.queuedMessages = [{ text: msg.text, queuedAt: new Date().toISOString() }];
        this.emit("session", { session });
      } else if (msg.action === "cancel") {
        session.status = "idle";
        session.queuedMessageCount = 0;
        session.queuedMessages = [];
        this.emit("session", { session });
      }
    }

    close() {
      this.readyState = FakeWebSocket.CLOSED;
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    emit(type, payload) {
      const event = { data: JSON.stringify({ type, serverTime: Date.now(), ...payload }) };
      this.onmessage?.(event);
      for (const listener of this.listeners.get("message") || []) listener(event);
    }
  }
  window.WebSocket = FakeWebSocket;

  vm.runInContext(script, vm.createContext(window), { filename: "static/chat.js" });

  await waitFor(() => assert.equal(document.getElementById("statusText").textContent, "connected"));
  return { cleanup: cleanupTimers, document, fetchCalls, sentMessages, window };
}

test("runtime UI smoke exercises reference, quick manager, tabs, and running controls", async () => {
  const { cleanup, document, fetchCalls, sentMessages, window } = await loadRuntimeApp();
  try {
    document.querySelector(".session-item").click();
    await waitFor(() => assert.equal(document.getElementById("quickRepliesPanel").style.display, "block"));
    await waitFor(() => assert.equal(document.querySelectorAll("#quickReplies .qr-btn").length, 3));

    document.getElementById("sessionTabFiles").click();
    assert.equal(document.getElementById("filesView").classList.contains("visible"), true);
    document.getElementById("sessionTabGit").click();
    assert.equal(document.getElementById("gitView").classList.contains("visible"), true);
    document.getElementById("sessionTabChat").click();

    document.getElementById("referenceBtn").click();
    assert.equal(document.getElementById("referenceModal").classList.contains("open"), true);
    document.querySelector('[data-reference="workspace"]').click();
    assert.match(document.getElementById("msgInput").value, /@workspace\(/);

    document.getElementById("quickManageBtn").click();
    assert.equal(document.getElementById("quickReplyModal").classList.contains("open"), true);
    setInput(window, document.getElementById("quickReplyInput"), "Runtime reply");
    document.getElementById("quickReplyAdd").click();
    assert.equal(document.querySelectorAll(".quick-manager-row").length, 4);
    document.querySelector('.quick-manager-btn[data-action="delete"]').click();
    assert.equal(document.querySelectorAll(".quick-manager-row").length, 3);
    assert.ok(fetchCalls.some((call) => call.url === "/api/quick-replies" && call.init.method === "PUT"));
    document.getElementById("quickReplyDone").click();

    setInput(window, document.getElementById("msgInput"), "first runtime send");
    document.getElementById("sendBtn").click();
    await waitFor(() => assert.equal(document.getElementById("sendBtn").textContent, "Stop"));
    assert.equal(document.getElementById("sendBtn").classList.contains("stop"), true);
    setInput(window, document.getElementById("msgInput"), "queued runtime send");
    assert.equal(document.getElementById("responseActions").classList.contains("visible"), true);
    document.getElementById("appendBtn").click();
    assert.ok(sentMessages.some((msg) => msg.action === "send" && msg.text === "queued runtime send"));

    setInput(window, document.getElementById("msgInput"), "interrupt runtime send");
    document.getElementById("interruptBtn").click();
    await waitFor(() => assert.ok(sentMessages.some((msg) => msg.action === "cancel")));

    const moreButton = [...document.querySelectorAll(".message-toolbar-btn")].find((button) => button.textContent === "More");
    assert.ok(moreButton);
    moreButton.click();
    assert.equal(document.querySelector(".message-more-panel").classList.contains("open"), true);
  } finally {
    window.close?.();
    cleanup();
  }
});
