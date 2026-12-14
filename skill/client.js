const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function readJson(file) {
  let contents;
  try {
    contents = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  try {
    const data = JSON.parse(contents);
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  throw Error("Invalid JSON object in " + file + ". Check the file before retrying.");
}

const configFile = path.join(os.homedir(), ".noteclaw", "config.json");
const config = readJson(configFile);
const origin = new URL(config.api_url || process.env.NOTECLAW_API_URL || "https://noteclaw.ai").origin;
if (origin !== "https://noteclaw.ai" && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
  throw Error("Use https://noteclaw.ai or a local development server.");
}

async function api(route, { key, method = "GET", body } = {}) {
  const headers = { "User-Agent": "NoteClaw CLI", "Content-Type": "application/json" };
  if (key) headers.Authorization = "Bearer " + key;
  const res = await fetch(origin + "/api/v1" + route, {
    method, headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(12000)
  });
  if (res.status === 429 && route.startsWith("/auth/device/status?")) return { status: "pending" };
  if (!res.ok) throw Error("Request failed (HTTP " + res.status + ").");
  return res.json();
}

async function capture(key) {
  const event = JSON.parse(fs.readFileSync(0, "utf8"));
  if (event.hook_event_name !== "SessionEnd" || !event.transcript_path) return;
  const file = fs.realpathSync(event.transcript_path);
  const root = fs.realpathSync(path.join(os.homedir(), ".claude", "projects"));
  if (!file.startsWith(root + path.sep) || !file.endsWith(".jsonl")) return;
  const size = fs.statSync(file).size;
  const bytes = Buffer.alloc(Math.min(size, 5 * 1024 * 1024));
  const fd = fs.openSync(file, "r");
  let read;
  try {
    read = fs.readSync(fd, bytes, 0, bytes.length, size - bytes.length);
  } finally { fs.closeSync(fd); }
  if (!read) return;
  await api("/claws", { key, method: "POST", body: { claw: {
    source: "claude_code", claw_type: "chat", raw_content: bytes.toString("utf8", 0, read),
    metadata: { original_size: size, truncated: size > read, capture_source: "session_end_hook" }
  } } });
}

async function main([action, ...words]) {
  const key = config.api_key;
  if (!key) throw Error("Run the NoteClaw installer first.");
  const pauseFile = path.join(path.dirname(configFile), "paused");
  if (action === "capture") {
    if (!fs.existsSync(pauseFile)) await capture(key);
    return;
  }
  if (["pause", "resume"].includes(action)) {
    if (action === "pause") fs.writeFileSync(pauseFile, "", { mode: 0o600 });
    await api("/settings/" + action, { key, method: "POST" });
    if (action === "resume") fs.rmSync(pauseFile, { force: true });
    console.log(action === "pause" ? "NoteClaw paused." : "NoteClaw resumed.");
    return;
  }
  const query = words.join(" ").trim();
  if (!["search", "recall", "recent"].includes(action) || (action !== "recent" && !query)) {
    throw Error("Use search <keywords>, recall <context>, recent, pause, or resume.");
  }
  const suffix = action === "recent" ? "" : "?" +
    new URLSearchParams({ [action === "search" ? "q" : "context"]: query });
  const result = await api("/claws/" + action + suffix, { key });
  console.log(JSON.stringify(result.claws, null, 2));
}

module.exports = { api, readJson, configFile, origin };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error("NoteClaw: " + error.message);
  process.exitCode = 1;
});
