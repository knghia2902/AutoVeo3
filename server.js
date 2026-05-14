import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const PORT = Number(process.env.PORT || 4173);
const PUBLIC_DIR = join(process.cwd(), "public");
const OUTPUT_DIR = join(PUBLIC_DIR, "outputs");
const FLOW_URL = "https://labs.google/fx/tools/flow";

const batchState = {
  queue: [],
  activeIndex: 0,
  updatedAt: "",
  commands: [],
  agent: {
    status: "offline",
    message: "",
    seenAt: ""
  }
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    ...extra
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, corsHeaders({ "Content-Type": "application/json; charset=utf-8" }));
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

function nextPendingIndex() {
  const fromActive = batchState.queue.findIndex((job, index) => index >= batchState.activeIndex && job.status !== "done");
  if (fromActive !== -1) return fromActive;
  return batchState.queue.findIndex((job) => job.status !== "done");
}

function snapshot() {
  const done = batchState.queue.filter((job) => job.status === "done").length;
  return {
    queue: batchState.queue,
    activeIndex: batchState.activeIndex,
    total: batchState.queue.length,
    done,
    remaining: batchState.queue.length - done,
    updatedAt: batchState.updatedAt,
    agent: batchState.agent
  };
}

function touch() {
  batchState.updatedAt = new Date().toISOString();
}

async function serveStatic(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const cleanPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const target = normalize(join(PUBLIC_DIR, cleanPath));

  if (!target.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  try {
    const content = await readFile(target);
    res.writeHead(200, { "Content-Type": MIME_TYPES[extname(target)] || "application/octet-stream" });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

async function handleApi(req, res, url) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  if (url.pathname === "/api/queue" && req.method === "GET") {
    sendJson(res, 200, snapshot());
    return;
  }

  if (url.pathname === "/api/queue" && req.method === "POST") {
    const body = await readJson(req);
    batchState.queue = Array.isArray(body.queue) ? body.queue : [];
    batchState.activeIndex = Number(body.activeIndex || 0);
    touch();
    sendJson(res, 200, snapshot());
    return;
  }

  if (url.pathname === "/api/next" && req.method === "POST") {
    const index = nextPendingIndex();
    if (index === -1) {
      sendJson(res, 200, { job: null, ...snapshot() });
      return;
    }
    batchState.activeIndex = index;
    const job = batchState.queue[index];
    job.status = "in-flow";
    job.sentAt = new Date().toISOString();
    touch();
    sendJson(res, 200, { job: { ...job, index }, ...snapshot() });
    return;
  }

  if (url.pathname === "/api/job" && req.method === "POST") {
    const body = await readJson(req);
    const index = Number(body.index);
    const status = String(body.status || "");
    if (!batchState.queue[index] || !status) {
      sendJson(res, 400, { error: "Invalid job index or status." });
      return;
    }
    batchState.queue[index].status = status;
    if (body.resultSrc) batchState.queue[index].resultSrc = String(body.resultSrc);
    if (status === "done") batchState.queue[index].completedAt = new Date().toISOString();
    if (status === "pending") batchState.queue[index].completedAt = "";
    batchState.activeIndex = Math.min(Math.max(index, 0), Math.max(batchState.queue.length - 1, 0));
    touch();
    sendJson(res, 200, snapshot());
    return;
  }

  if (url.pathname === "/api/save-result" && req.method === "POST") {
    const body = await readJson(req);
    const index = Number.isFinite(Number(body.index)) ? Number(body.index) : Math.max(batchState.queue.length - 1, 0);
    const base64 = String(body.base64 || "");
    if (!base64) {
      sendJson(res, 400, { error: "Invalid result payload." });
      return;
    }
    if (!batchState.queue[index]) {
      batchState.queue[index] = {
        id: crypto.randomUUID(),
        prompt: body.prompt || "Captured from Flow",
        flowPrompt: body.prompt || "Captured from Flow",
        status: "in-flow",
        outputName: `flow-capture-${String(index + 1).padStart(3, "0")}`
      };
      batchState.activeIndex = index;
    }
    await mkdir(OUTPUT_DIR, { recursive: true });
    const filename = `flow-result-${Date.now()}-${String(index + 1).padStart(3, "0")}.png`;
    await writeFile(join(OUTPUT_DIR, filename), Buffer.from(base64, "base64"));
    const resultSrc = `/outputs/${filename}`;
    batchState.queue[index].resultSrc = resultSrc;
    batchState.queue[index].status = "done";
    batchState.queue[index].completedAt = new Date().toISOString();
    touch();
    sendJson(res, 200, { resultSrc, ...snapshot() });
    return;
  }

  if (url.pathname === "/api/command" && req.method === "POST") {
    const body = await readJson(req);
    const type = String(body.type || "");
    if (!type) {
      sendJson(res, 400, { error: "Command type is required." });
      return;
    }
    const command = {
      id: crypto.randomUUID(),
      type,
      createdAt: new Date().toISOString()
    };
    batchState.commands.push(command);
    sendJson(res, 200, { command, pending: batchState.commands.length });
    return;
  }

  if (url.pathname === "/api/command" && req.method === "GET") {
    const command = batchState.commands.shift() || null;
    sendJson(res, 200, { command, pending: batchState.commands.length });
    return;
  }

  if (url.pathname === "/api/agent" && req.method === "POST") {
    const body = await readJson(req);
    batchState.agent = {
      status: String(body.status || "online"),
      message: String(body.message || ""),
      seenAt: new Date().toISOString()
    };
    sendJson(res, 200, snapshot());
    return;
  }

  sendJson(res, 404, { error: "API route not found." });
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);

  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url).catch((error) => {
      sendJson(res, 500, { error: error.message || "API error." });
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method not allowed");
    return;
  }

  if (url.pathname === "/login-flow") {
    res.writeHead(302, {
      Location: FLOW_URL,
      "Cache-Control": "no-store"
    });
    res.end();
    return;
  }

  serveStatic(req, res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`AutoReals Flow Companion is running at http://localhost:${PORT}`);
});
