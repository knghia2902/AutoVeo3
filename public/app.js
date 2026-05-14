const FLOW_URL = "https://labs.google/fx/tools/flow";

const $ = (id) => document.getElementById(id);

const els = {
  promptInput: $("promptInput"),
  aspect: $("aspect"),
  count: $("count"),
  openFlow: $("openFlow"),
  syncQueue: $("syncQueue"),
  runNextFlow: $("runNextFlow"),
  markDone: $("markDone"),
  status: $("status"),
  jobCount: $("jobCount"),
  queueStats: $("queueStats"),
  queueBoard: $("queueBoard")
};

let queue = [];

function log(message) {
  const now = new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  els.status.textContent += `\n[${now}] ${message}`;
  els.status.scrollTop = els.status.scrollHeight;
}

function prompts() {
  return els.promptInput.value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildFlowPrompt(prompt) {
  return [
    prompt,
    "Photorealistic premium real-estate interior photography.",
    "Natural perspective, clean vertical lines, realistic light.",
    "No people, no text, no watermark."
  ].join("\n");
}

function renderQueue() {
  const done = queue.filter((job) => job.status === "done").length;
  els.jobCount.textContent = `${prompts().length} ảnh`;
  els.queueStats.textContent = `${done}/${queue.length}`;
  els.queueBoard.innerHTML = "";

  if (!queue.length) {
    const empty = document.createElement("span");
    empty.textContent = "Chưa đồng bộ prompt.";
    els.queueBoard.append(empty);
    return;
  }

  queue.forEach((job, index) => {
    const row = document.createElement("div");
    row.className = `queue-row ${job.status}`;
    row.innerHTML = `<strong>${String(index + 1).padStart(2, "0")}</strong><span></span><em>${job.status}</em>`;
    row.querySelector("span").textContent = job.prompt;
    if (job.resultSrc) {
      const img = document.createElement("img");
      img.src = job.resultSrc;
      img.alt = job.prompt;
      row.append(img);
    }
    els.queueBoard.append(row);
  });
}

async function syncQueue() {
  queue = prompts().map((prompt, index) => ({
    id: crypto.randomUUID(),
    prompt,
    flowPrompt: buildFlowPrompt(prompt),
    aspect: els.aspect.value,
    count: els.count.value,
    status: "pending",
    outputName: `flow-image-${String(index + 1).padStart(3, "0")}`
  }));

  const response = await fetch("/api/queue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ queue, activeIndex: 0 })
  });

  if (!response.ok) {
    throw new Error("Không đồng bộ được queue.");
  }

  renderQueue();
  log(`Đã đồng bộ ${queue.length} prompt cho Flow extension.`);
}

async function sendCommand(type) {
  const response = await fetch("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type })
  });

  if (!response.ok) throw new Error("Không gửi được lệnh cho Flow extension.");
  log(`Đã gửi lệnh: ${type}.`);
}

async function refreshQueue() {
  const response = await fetch("/api/queue");
  if (!response.ok) return;
  const data = await response.json();
  queue = data.queue || queue;
  renderQueue();
}

els.promptInput.addEventListener("input", renderQueue);
els.openFlow.addEventListener("click", () => window.open(FLOW_URL, "_blank", "noopener,noreferrer"));
els.syncQueue.addEventListener("click", () => syncQueue().catch((error) => log(error.message)));
els.runNextFlow.addEventListener("click", () => sendCommand("run-next").catch((error) => log(error.message)));
els.markDone.addEventListener("click", () => sendCommand("mark-done").catch((error) => log(error.message)));

setInterval(refreshQueue, 2500);
renderQueue();
