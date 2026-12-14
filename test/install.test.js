const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");

const cli = path.resolve(__dirname, "../bin/noteclaw.js");

function run(home, args, input = "", env = {}, script = cli) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [script, ...args], {
      env: { PATH: process.env.PATH, HOME: home, NOTECLAW_NO_BROWSER: "1", ...env },
      timeout: 15000
    });
    let output = "";
    proc.stdout.on("data", data => output += data);
    proc.stderr.on("data", data => output += data);
    proc.on("error", reject);
    proc.on("close", code => resolve({ code, output }));
    proc.stdin.end(input);
  });
}

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "noteclaw test-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test("help, version and cancellation make no changes", async t => {
  const home = fixture(t);
  for (const arg of ["--help", "--version", "init"]) {
    const result = await run(home, [arg], "n\n");
    assert.equal(result.code, 0, result.output);
    if (arg === "init") assert.match(result.output, /Cancelled/);
    if (arg === "--version") assert.equal(result.output.trim(), require("../package.json").version);
  }
  assert.deepEqual(fs.readdirSync(home), []);
});

test("malformed Claude settings are never overwritten", async t => {
  const home = fixture(t);
  fs.mkdirSync(path.join(home, ".claude"));
  const settingsFile = path.join(home, ".claude/settings.json");
  fs.writeFileSync(settingsFile, "{broken");
  const result = await run(home, ["init"], "y\n");
  assert.equal(result.code, 1);
  assert.equal(fs.readFileSync(settingsFile, "utf8"), "{broken");
});

test("device authorization, reinstall, transcript, pause, resume and search", async t => {
  const home = fixture(t);
  const calls = [];
  const key = "test-key-not-for-printing";
  const server = http.createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    calls.push([req.method, req.url, req.headers.authorization, data && JSON.parse(data)]);
    if (req.url === "/api/v1/auth/device") return res.end(JSON.stringify({
      user_code: "ABCD-1234", device_code: "a".repeat(64), expires_in: 10
    }));
    if (req.url.startsWith("/api/v1/auth/device/status?")) {
      return res.end(JSON.stringify({ status: "authorized", api_key: key }));
    }
    if (req.headers.authorization !== "Bearer " + key) res.statusCode = 401;
    res.end(JSON.stringify({ claws: [{ title: "Example" }] }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = { NOTECLAW_API_URL: "http://127.0.0.1:" + server.address().port };
  const claude = path.join(home, ".claude");
  const settingsFile = path.join(claude, "settings.json");
  fs.mkdirSync(path.join(claude, "projects/test"), { recursive: true });
  const unrelated = { hooks: [{ type: "command", command: "echo done" }] };
  fs.writeFileSync(settingsFile, JSON.stringify({ hooks: { SessionEnd: [unrelated] }, theme: "dark" }));
  for (let i = 0; i < 2; i++) {
    const result = await run(home, ["init"], "y\n", env);
    assert.equal(result.code, 0, result.output);
    assert.ok(result.output.includes("is connected"));
    assert.ok(!result.output.includes(key));
  }
  const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  assert.equal(settings.theme, "dark");
  assert.equal(settings.hooks.SessionEnd.length, 2);
  assert.deepEqual(settings.hooks.SessionEnd[0], unrelated);
  assert.equal(fs.statSync(path.join(home, ".noteclaw/config.json")).mode & 0o777, 0o600);
  const client = path.join(claude, "skills/noteclaw/client.js");
  assert.ok(fs.existsSync(path.join(claude, "skills/noteclaw/SKILL.md")));
  assert.ok(settings.hooks.SessionEnd[1].hooks[0].command.includes("client.js"));
  const file = path.join(claude, "projects/test/one session.jsonl");
  const transcript = JSON.stringify({ message: "测试" });
  fs.writeFileSync(file, transcript);
  const event = JSON.stringify({ hook_event_name: "SessionEnd", transcript_path: file });
  for (const [action, input] of [["capture", event], ["pause"], ["capture", event], ["resume"], ["capture", event]]) {
    const result = await run(home, [action], input, {}, client);
    assert.equal(result.code, 0, result.output);
  }
  const uploads = calls.filter(call => call[1] === "/api/v1/claws");
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0][3].claw.raw_content, transcript);
  assert.equal(uploads[0][3].claw.source, "claude_code");
  const result = await run(home, ["search", "a & b"], "", {}, client);
  assert.match(result.output, /Example/);
  assert.equal(calls.at(-1)[1], "/api/v1/claws/search?q=a+%26+b");
});
