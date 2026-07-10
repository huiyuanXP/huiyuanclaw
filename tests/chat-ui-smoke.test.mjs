import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const html = readFileSync(new URL("../templates/chat.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../static/chat.js", import.meta.url), "utf8");

function extractById(id) {
  const marker = `id="${id}"`;
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, `${id} should exist`);
  return html.slice(Math.max(0, start - 700), start + 3000);
}

test("workspace sidebar is folder-first and main Chat/Files/Git tabs stay above the content", () => {
  assert.match(html, /<h2>Workspaces <small>folder -> chats<\/small><\/h2>/);
  assert.match(extractById("sessionTabs"), /sessionTabChat[\s\S]*Chat[\s\S]*sessionTabFiles[\s\S]*Files[\s\S]*sessionTabGit[\s\S]*Git/);

  const sidebarTabs = html.match(/<div class="sidebar-tabs">([\s\S]*?)<\/div>/)?.[1] || "";
  assert.match(sidebarTabs, /Sessions/);
  assert.match(sidebarTabs, /Task Flow/);
  assert.match(sidebarTabs, /Tasks/);
  assert.doesNotMatch(sidebarTabs, /sessionTabChat|sessionTabFiles|sessionTabGit/);

  assert.doesNotMatch(html, /Command Workspace|Run State|FutureWork|Inspector/);
});

test("composer exposes quick replies above the message box with a real manager", () => {
  assert.match(extractById("inputArea"), /quickRepliesPanel[\s\S]*Quick Replies[\s\S]*quickManageBtn[\s\S]*Manage[\s\S]*input-wrapper/);
  assert.match(extractById("quickReplyModal"), /Manage Quick Replies[\s\S]*quickReplyInput[\s\S]*quickReplyAdd[\s\S]*quickReplyManagerList/);
  assert.match(js, /quickReplyManagerList\?\.addEventListener\("click"/);
  assert.match(js, /dataset\.action === "delete"|action === "delete"/);
  assert.match(js, /action === "up"/);
  assert.match(js, /action === "down"/);
  assert.doesNotMatch(js, /prompt\s*\(/);
});

test("provider, model, thinking, and attachment controls remain visible in one compact config row", () => {
  const inputArea = extractById("inputArea");
  assert.match(inputArea, /imgBtn/);
  assert.match(inputArea, /referenceBtn[\s\S]*Insert reference[\s\S]*@/);
  assert.match(inputArea, /Provider[\s\S]*inlineToolSelect/);
  assert.match(inputArea, /Model[\s\S]*inlineModelSelect/);
  assert.match(inputArea, /thinkingToggle/);
  assert.match(extractById("referenceModal"), /Insert Reference[\s\S]*Current workspace[\s\S]*Current session[\s\S]*Last assistant message/);
  assert.match(js, /referenceBtn\?\.addEventListener\("click", openReferenceModal\)/);
  assert.match(js, /imgFileInput\.accept = mobileLike \?/);
});

test("running state uses Stop plus Append and Interrupt Now without duplicate send handlers", () => {
  const inputArea = extractById("inputArea");
  assert.match(inputArea, /responseActions[\s\S]*appendBtn[\s\S]*Append[\s\S]*interruptBtn[\s\S]*Interrupt Now/);
  assert.match(inputArea, /runningNote/);
  assert.match(js, /sendBtn\.classList\.toggle\("stop", isRunning\)/);
  assert.match(js, /sendBtn\.textContent = isRunning \? "Stop" : "Send"/);
  assert.match(js, /appendBtn\?\.addEventListener\("click", \(\) => sendMessage\(\)\)/);
  assert.match(js, /interruptBtn\?\.addEventListener\("click", interruptAndSend\)/);
  assert.equal((js.match(/sendBtn\.addEventListener\("click"/g) || []).length, 1);
});

test("message secondary actions expand inline below the message", () => {
  assert.match(html, /message-more-panel[\s\S]*\.message-more-panel\.open/);
  assert.match(js, /moreBtn\.textContent = "More"/);
  assert.match(js, /panel\.classList\.toggle\("open"\)/);
  assert.match(js, /quoteBtn\.textContent = "Quote"/);
});
