(() => {
  const API = "http://localhost:4173";
  let currentJob = null;
  let busy = false;

  function post(path, payload = {}) {
    return fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Local API ${path} failed`);
      return data;
    });
  }

  function get(path) {
    return fetch(`${API}${path}`).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Local API ${path} failed`);
      return data;
    });
  }

  function log(message) {
    ensurePanel().querySelector("[data-log]").textContent = message;
    post("/api/agent", { status: "online", message }).catch(() => {});
  }

  function ensurePanel() {
    let panel = document.getElementById("autoreals-flow-bridge");
    if (panel) return panel;

    panel = document.createElement("section");
    panel.id = "autoreals-flow-bridge";
    panel.innerHTML = `
      <style>
        #autoreals-flow-bridge {
          position: fixed;
          right: 18px;
          bottom: 18px;
          z-index: 2147483647;
          width: 300px;
          background: #ffffff;
          color: #172026;
          border: 1px solid #cfd8df;
          border-radius: 10px;
          box-shadow: 0 18px 48px rgba(0,0,0,.28);
          font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          overflow: hidden;
        }
        #autoreals-flow-bridge header {
          padding: 11px 13px;
          background: #101820;
          color: #fff;
          font-weight: 900;
        }
        #autoreals-flow-bridge main {
          display: grid;
          gap: 9px;
          padding: 12px;
        }
        #autoreals-flow-bridge button {
          min-height: 38px;
          border: 1px solid #cfd8df;
          border-radius: 8px;
          background: #fff;
          color: #172026;
          font: inherit;
          font-weight: 850;
          cursor: pointer;
        }
        #autoreals-flow-bridge .primary {
          background: #00796b;
          border-color: #00796b;
          color: #fff;
        }
        #autoreals-flow-bridge [data-log] {
          padding: 9px;
          background: #eef3f1;
          border-radius: 8px;
          font-size: 12px;
          line-height: 1.35;
        }
      </style>
      <header>AutoReals Flow Bridge</header>
      <main>
        <button class="primary" data-run type="button">Chạy job kế tiếp</button>
        <button data-done type="button">Đánh dấu xong</button>
        <div data-log>Đã kết nối tool local.</div>
      </main>
    `;
    document.body.append(panel);
    panel.querySelector("[data-run]").addEventListener("click", () => runNext().catch((error) => log(error.message)));
    panel.querySelector("[data-done]").addEventListener("click", () => markDone().catch((error) => log(error.message)));
    return panel;
  }

  function visibleText(node) {
    return (node.textContent || node.getAttribute("aria-label") || "").trim();
  }

  function findComposer() {
    const nodes = [...document.querySelectorAll('[role="textbox"], [contenteditable="true"], textarea')];
    const visible = nodes.filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 180 && rect.height > 24 && rect.bottom > 0 && rect.right > 0;
    });
    return visible[visible.length - 1] || null;
  }

  function setComposerText(text) {
    const composer = findComposer();
    if (!composer) throw new Error("Không tìm thấy ô prompt Flow.");
    composer.focus();
    document.getSelection()?.selectAllChildren(composer);
    document.execCommand("insertText", false, text);
    composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    composer.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function findCreateButton() {
    const buttons = [...document.querySelectorAll("button")].filter((button) => {
      const rect = button.getBoundingClientRect();
      if (rect.width < 28 || rect.height < 28 || rect.bottom < 0 || rect.right < 0) return false;
      return /tạo|create|arrow_forward/i.test(visibleText(button));
    });
    return buttons[buttons.length - 1] || null;
  }

  async function applyFlowOptions(job) {
    const modelButton = [...document.querySelectorAll("button")].find((button) => /Nano Banana/i.test(visibleText(button)));
    if (!modelButton) return;
    modelButton.click();
    await new Promise((resolve) => setTimeout(resolve, 400));

    const ratio = job.aspect || "9:16";
    const ratioTab = [...document.querySelectorAll('[role="tab"], button')].find((node) => visibleText(node).includes(ratio));
    if (ratioTab) ratioTab.click();

    const countTab = [...document.querySelectorAll('[role="tab"], button')].find((node) => visibleText(node).trim() === `${job.count || "1"}x`);
    if (countTab) countTab.click();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  async function runNext() {
    const data = await post("/api/next");
    if (!data.job) {
      log("Không còn job pending.");
      return;
    }

    currentJob = data.job;
    await applyFlowOptions(data.job);
    setComposerText(data.job.flowPrompt || data.job.prompt);
    await new Promise((resolve) => setTimeout(resolve, 450));

    const createButton = findCreateButton();
    if (!createButton) throw new Error("Không tìm thấy nút Tạo.");
    createButton.click();
    log(`Đã gửi job ${data.job.index + 1} sang Flow.`);
  }

  async function markDone() {
    if (!currentJob) {
      log("Chưa có job hiện tại.");
      return;
    }
    await post("/api/job", { index: currentJob.index, status: "done" });
    log(`Đã đánh dấu xong job ${currentJob.index + 1}.`);
    currentJob = null;
  }

  async function pollCommand() {
    if (busy) return;
    busy = true;
    try {
      const data = await get("/api/command");
      if (data.command?.type === "run-next") await runNext();
      if (data.command?.type === "mark-done") await markDone();
      if (!data.command) {
        await post("/api/agent", { status: "online", message: "Sẵn sàng" }).catch(() => {});
      }
    } catch {
      // Local app may be closed; stay quiet on Flow.
    } finally {
      busy = false;
    }
  }

  ensurePanel();
  log("Extension đã sẵn sàng.");
  setInterval(pollCommand, 1400);
})();
