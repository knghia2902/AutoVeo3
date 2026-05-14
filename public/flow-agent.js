(() => {
  const API = "http://localhost:4173";
  const existing = document.getElementById("autoreals-flow-agent");
  if (existing) existing.remove();

  const panel = document.createElement("section");
  panel.id = "autoreals-flow-agent";
  panel.innerHTML = `
    <style>
      #autoreals-flow-agent {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 2147483647;
        width: 320px;
        color: #172026;
        background: #fff;
        border: 1px solid #cfd8df;
        border-radius: 10px;
        box-shadow: 0 18px 48px rgba(0,0,0,.28);
        font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        overflow: hidden;
      }
      #autoreals-flow-agent header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        padding: 12px 14px;
        background: #101820;
        color: #fff;
        font-weight: 900;
      }
      #autoreals-flow-agent main {
        display: grid;
        gap: 10px;
        padding: 12px;
      }
      #autoreals-flow-agent button {
        min-height: 40px;
        border: 1px solid #cfd8df;
        border-radius: 8px;
        background: #fff;
        color: #172026;
        font: inherit;
        font-weight: 850;
        cursor: pointer;
      }
      #autoreals-flow-agent .primary {
        background: #00796b;
        border-color: #00796b;
        color: #fff;
      }
      #autoreals-flow-agent .row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      #autoreals-flow-agent pre {
        max-height: 160px;
        overflow: auto;
        margin: 0;
        padding: 10px;
        background: #eef3f1;
        border-radius: 8px;
        white-space: pre-wrap;
        font-size: 12px;
        line-height: 1.4;
      }
      #autoreals-flow-agent small {
        color: #60717c;
        line-height: 1.4;
      }
      #autoreals-flow-agent [data-close] {
        width: 28px;
        min-height: 28px;
        border-color: rgba(255,255,255,.25);
        background: rgba(255,255,255,.12);
        color: #fff;
      }
    </style>
    <header>
      <span>AutoReals Flow Agent</span>
      <button data-close type="button">×</button>
    </header>
    <main>
      <button class="primary" data-run type="button">Lấy prompt kế tiếp + Tạo</button>
      <div class="row">
        <button data-fill type="button">Chỉ điền prompt</button>
        <button data-done type="button">Đánh dấu xong</button>
      </div>
      <small>Agent chạy trong trang Flow nên có thể thao tác ô prompt và nút Tạo sau khi bạn đã login.</small>
      <pre data-log>Sẵn sàng.</pre>
    </main>
  `;
  document.body.append(panel);

  let currentJob = null;
  let polling = false;
  const logBox = panel.querySelector("[data-log]");
  const log = (message) => {
    const now = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    logBox.textContent += `\n[${now}] ${message}`;
    logBox.scrollTop = logBox.scrollHeight;
  };

  const post = async (path, payload = {}) => {
    const response = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error(`Local API ${path} failed: ${response.status}`);
    return response.json();
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function visibleText(node) {
    return (node.textContent || node.getAttribute("aria-label") || "").trim();
  }

  function findPromptBox() {
    const candidates = [
      ...document.querySelectorAll('[role="textbox"], [contenteditable="true"], textarea')
    ].filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 120 && rect.height > 24 && rect.bottom > 0 && rect.right > 0;
    });
    return candidates[candidates.length - 1] || null;
  }

  function setPrompt(text) {
    const box = findPromptBox();
    if (!box) throw new Error("Không tìm thấy ô prompt của Flow.");
    box.focus();
    if ("value" in box) {
      box.value = text;
      box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    document.execCommand("selectAll", false, null);
    document.execCommand("insertText", false, text);
    box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  }

  function findCreateButton() {
    const buttons = [...document.querySelectorAll("button")].filter((button) => {
      const rect = button.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 24) return false;
      return /tạo|create|arrow_forward|add_2/i.test(visibleText(button));
    });
    return buttons[buttons.length - 1] || null;
  }

  async function fillNext() {
    const data = await post("/api/next");
    if (!data.job) {
      log("Không còn job pending.");
      return null;
    }
    currentJob = data.job;
    setPrompt(data.job.flowPrompt || data.job.prompt);
    log(`Đã điền job ${data.job.index + 1}: ${data.job.outputName || "untitled"}`);
    return data.job;
  }

  async function runNext() {
    const job = await fillNext();
    if (!job) return;
    await sleep(350);
    const create = findCreateButton();
    if (!create) throw new Error("Không tìm thấy nút Tạo trong Flow.");
    create.click();
    log(`Đã bấm Tạo cho job ${job.index + 1}.`);
  }

  async function markDone() {
    if (!currentJob) {
      log("Chưa có job hiện tại để đánh dấu.");
      return;
    }
    await post("/api/job", { index: currentJob.index, status: "done" });
    log(`Đã đánh dấu xong job ${currentJob.index + 1}.`);
    currentJob = null;
  }

  async function heartbeat(message = "online") {
    await post("/api/agent", { status: "online", message }).catch(() => {});
  }

  async function handleCommand(command) {
    if (!command) return;
    if (command.type === "run-next") {
      await runNext();
      return;
    }
    if (command.type === "fill-next") {
      await fillNext();
      return;
    }
    if (command.type === "mark-done") {
      await markDone();
      return;
    }
    log(`Lệnh không hỗ trợ: ${command.type}`);
  }

  async function pollCommands() {
    if (polling) return;
    polling = true;
    try {
      const response = await fetch(`${API}/api/command`);
      if (response.ok) {
        const data = await response.json();
        await handleCommand(data.command);
      }
      await heartbeat(currentJob ? `Đang giữ job ${currentJob.index + 1}` : "Sẵn sàng nhận lệnh");
    } catch (error) {
      log(`Không đọc được lệnh: ${error.message}`);
    } finally {
      polling = false;
    }
  }

  panel.querySelector("[data-close]").addEventListener("click", () => panel.remove());
  panel.querySelector("[data-fill]").addEventListener("click", () => fillNext().catch((error) => log(error.message)));
  panel.querySelector("[data-run]").addEventListener("click", () => runNext().catch((error) => log(error.message)));
  panel.querySelector("[data-done]").addEventListener("click", () => markDone().catch((error) => log(error.message)));

  log("Agent đã kết nối với localhost:4173.");
  heartbeat("Agent đã kết nối");
  setInterval(pollCommands, 1500);
})();
