import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const LOCAL_URL = "http://localhost:4173";
const FLOW_URL = "https://labs.google/fx/tools/flow";
const PROFILE_DIR = resolve(".flow-chrome-profile");
const DEBUG_PORT = Number(process.env.FLOW_DEBUG_PORT || 9223);
const CHROME_PATH = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

let serverProcess = null;
let chromeProcess = null;

async function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function fetchJson(path, options = {}) {
  const response = await fetch(`${LOCAL_URL}${path}`, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

async function ensureServer() {
  try {
    await fetchJson("/api/queue");
    return;
  } catch {
    serverProcess = spawn(process.execPath, ["server.js"], {
      cwd: process.cwd(),
      stdio: "inherit"
    });
  }

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await fetchJson("/api/queue");
      return;
    } catch {
      await sleep(500);
    }
  }

  throw new Error("Không khởi động được local server.");
}

async function setAgentStatus(message) {
  await fetchJson("/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "online", message })
  }).catch(() => {});
}

async function findOrCreatePage(context, urlPart) {
  const existing = context.pages().find((page) => page.url().includes(urlPart));
  if (existing) return existing;
  return context.newPage();
}

async function waitForCdp() {
  const endpoint = `http://127.0.0.1:${DEBUG_PORT}/json/version`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(endpoint);
      if (response.ok) return;
    } catch {
      // Chrome is still starting.
    }
    await sleep(500);
  }
  throw new Error("Không kết nối được Chrome remote debugging.");
}

async function launchRealChrome() {
  chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    "--no-first-run",
    "--no-default-browser-check",
    LOCAL_URL,
    FLOW_URL
  ], {
    detached: false,
    stdio: "ignore"
  });

  await waitForCdp();
  return chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`);
}

async function openFlowProject(flowPage) {
  if (!flowPage.url().includes("labs.google")) {
    await flowPage.goto(FLOW_URL, { waitUntil: "domcontentloaded" });
  }

  await flowPage.waitForLoadState("domcontentloaded").catch(() => {});
  await sleep(1000);

  if (flowPage.url().includes("/project/")) return true;

  const createButton = flowPage.getByRole("button", { name: /Dự án mới|New project|Create with Flow|Get Started/i });
  if (await createButton.count().catch(() => 0)) {
    await createButton.first().click().catch(() => {});
    await sleep(2500);
    return flowPage.url().includes("/project/");
  }

  const projectLink = flowPage.locator('a[href*="/tools/flow/project/"], a[href*="/flow/project/"]');
  if (await projectLink.count().catch(() => 0)) {
    await projectLink.first().click();
    await flowPage.waitForLoadState("domcontentloaded").catch(() => {});
    await sleep(1500);
    return true;
  }

  return false;
}

async function fillComposer(flowPage, text) {
  const boxes = flowPage.getByRole("textbox");
  const count = await boxes.count();
  if (!count) throw new Error("Không tìm thấy ô prompt trong Flow.");
  const composer = boxes.nth(count - 1);
  await composer.click();
  await composer.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
  await composer.press("Backspace");
  await composer.type(text, { delay: 2 });
}

async function setFlowOptions(flowPage, job) {
  const modelButton = flowPage.getByRole("button", { name: /Nano Banana/i });
  if (!(await modelButton.count().catch(() => 0))) return;

  await modelButton.first().click().catch(() => {});
  await sleep(500);

  const ratio = job.aspect || "9:16";
  const ratioTab = flowPage.getByRole("tab", { name: new RegExp(ratio.replace(":", "\\s*:?\\s*"), "i") });
  if (await ratioTab.count().catch(() => 0)) {
    await ratioTab.first().click().catch(() => {});
  }

  const count = `${job.count || "1"}x`;
  const countTab = flowPage.getByRole("tab", { name: count });
  if (await countTab.count().catch(() => 0)) {
    await countTab.first().click().catch(() => {});
  }

  await flowPage.keyboard.press("Escape").catch(() => {});
  await sleep(300);
}

async function submitFlow(flowPage) {
  const submit = flowPage.getByRole("button", { name: /arrow_forward.*Tạo|Tạo|Create/i });
  const count = await submit.count();
  if (!count) throw new Error("Không tìm thấy nút Tạo trong Flow.");
  await submit.nth(count - 1).click({ force: true });
}

async function captureLatestResult(flowPage, index) {
  await flowPage.bringToFront().catch(() => {});
  await sleep(800);

  const candidates = [
    flowPage.locator('img[src^="blob:"], img[src^="data:"], img[src*="googleusercontent"], img[alt]').last(),
    flowPage.locator("canvas").last()
  ];

  for (const locator of candidates) {
    const count = await locator.count().catch(() => 0);
    if (!count) continue;
    const box = await locator.boundingBox().catch(() => null);
    if (!box || box.width < 80 || box.height < 80) continue;
    const buffer = await locator.screenshot({ type: "png" }).catch(() => null);
    if (!buffer) continue;
    const data = await fetchJson("/api/save-result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index, base64: buffer.toString("base64") })
    });
    return data.resultSrc;
  }

  const buffer = await flowPage.screenshot({ type: "png", fullPage: false });
  const data = await fetchJson("/api/save-result", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ index, base64: buffer.toString("base64") })
  });
  return data.resultSrc;
}

async function runNext(flowPage) {
  const opened = await openFlowProject(flowPage);
  if (!opened) {
    await setAgentStatus("Hãy login Flow hoặc tạo project trong cửa sổ Chrome vừa mở.");
    return;
  }

  const data = await fetchJson("/api/next", { method: "POST" });
  if (!data.job) {
    await setAgentStatus("Không còn prompt pending.");
    return;
  }

  await setAgentStatus(`Đang gửi job ${data.job.index + 1} sang Flow...`);
  await setFlowOptions(flowPage, data.job);
  await fillComposer(flowPage, data.job.flowPrompt || data.job.prompt);
  await sleep(600);
  await submitFlow(flowPage);
  await setAgentStatus(`Đã bấm Tạo cho job ${data.job.index + 1}.`);
}

async function markDone(flowPage) {
  const state = await fetchJson("/api/queue");
  const index = state.activeIndex || 0;
  if (!state.queue?.[index]) return;
  await setAgentStatus(`Đang lấy kết quả job ${index + 1} từ Flow...`);
  const resultSrc = await captureLatestResult(flowPage, index);
  await setAgentStatus(`Đã lưu kết quả job ${index + 1}: ${resultSrc}`);
}

async function pollCommands(flowPage) {
  while (true) {
    try {
      const { command } = await fetchJson("/api/command");
      if (command?.type === "run-next") await runNext(flowPage);
      if (command?.type === "mark-done") await markDone(flowPage);
      if (!command) await setAgentStatus("Desktop runner sẵn sàng.");
    } catch (error) {
      await setAgentStatus(`Runner lỗi: ${error.message}`);
    }
    await sleep(1400);
  }
}

async function main() {
  await mkdir(PROFILE_DIR, { recursive: true });
  await ensureServer();

  const browser = await launchRealChrome();
  const context = browser.contexts()[0];

  const dashboard = await findOrCreatePage(context, "localhost:4173");
  await dashboard.goto(LOCAL_URL, { waitUntil: "domcontentloaded" });

  const flowPage = await context.newPage();
  await flowPage.goto(FLOW_URL, { waitUntil: "domcontentloaded" });
  await setAgentStatus("Desktop runner sẵn sàng. Login Flow nếu Chrome yêu cầu.");

  process.on("SIGINT", async () => {
    await browser.close();
    if (chromeProcess) chromeProcess.kill();
    if (serverProcess) serverProcess.kill();
    process.exit(0);
  });

  await pollCommands(flowPage);
}

main().catch((error) => {
  console.error(error);
  if (chromeProcess) chromeProcess.kill();
  if (serverProcess) serverProcess.kill();
  process.exit(1);
});
