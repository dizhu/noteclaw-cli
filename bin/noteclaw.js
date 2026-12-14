#!/usr/bin/env node

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { createInterface } = require("node:readline/promises");
const { setTimeout: wait } = require("node:timers/promises");
const { version } = require("../package.json");
const { api, readJson, configFile, origin } = require("../skill/client");

const home = os.homedir();
const claudeDir = path.join(home, ".claude");
const settingsFile = path.join(claudeDir, "settings.json");
const skillDir = path.join(claudeDir, "skills", "noteclaw");
const command = 'node "$HOME/.claude/skills/noteclaw/client.js" capture';

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  fs.renameSync(temp, file);
}

function withHook(settings) {
  settings.hooks ??= {};
  if (typeof settings.hooks !== "object" || Array.isArray(settings.hooks)) {
    throw Error("Expected hooks to be an object.");
  }
  const groups = settings.hooks.SessionEnd ??= [];
  if (!Array.isArray(groups)) throw Error("Expected hooks.SessionEnd to be an array.");
  const legacy = path.join(home, ".local/bin/noteclaw-capture") + " $transcript_path";
  const existing = groups.flatMap(group => group.hooks || [])
    .find(hook => hook.type === "command" && [command, legacy].includes(hook.command));
  const hook = { type: "command", command, timeout: 15 };
  if (existing) Object.assign(existing, hook);
  else groups.push({ hooks: [hook] });
  return settings;
}

async function authorize() {
  const device = await api("/auth/device", { method: "POST" });
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(device.user_code) ||
      !/^[a-f0-9]{64}$/.test(device.device_code)) throw Error("Invalid device code.");
  const url = origin + "/auth/cli?code=" + device.user_code;
  console.log("Confirm the code " + device.user_code + " in your browser.");
  console.log("Open " + url);
  const launcher = { darwin: "open", linux: "xdg-open" }[process.platform];
  if (launcher && !process.env.NOTECLAW_NO_BROWSER) {
    execFile(launcher, [url], { timeout: 10000 }, () => {});
  }
  const deadline = Date.now() + Math.min(600, device.expires_in || 600) * 1000;
  while (Date.now() < deadline) {
    await wait(3100);
    const status = await api("/auth/device/status?device_code=" + device.device_code);
    if (status.status === "authorized" && status.api_key) return status.api_key;
    if (status.status === "expired") break;
  }
  throw Error("Authorization expired. Start setup again.");
}

async function main() {
  const arg = process.argv[2];
  if (["-v", "--version"].includes(arg)) return console.log(version);
  if (arg !== "init") {
    console.log("NoteClaw " + version + " for Claude Code\nUsage: noteclaw init");
    if (arg && !["--help", "-h"].includes(arg)) process.exitCode = 1;
    return;
  }
  if (process.env.CLAUDE_CONFIG_DIR && path.resolve(process.env.CLAUDE_CONFIG_DIR) !== claudeDir) {
    throw Error("This installer supports the default Claude Code directory (~/.claude).");
  }
  const settings = withHook(readJson(settingsFile));
  const config = readJson(configFile);
  const existing = config.api_key || process.env.NOTECLAW_API_KEY;
  if (existing && origin !== "https://noteclaw.ai" && !config.api_url) {
    throw Error("Existing keys cannot be sent to a different NoteClaw server.");
  }
  console.log("NoteClaw for Claude Code · " + origin);
  console.log("This installs a user-wide SessionEnd hook and /noteclaw skill.");
  console.log("When a session ends, its transcript (up to 5 MiB, including tool output) is sent to your NoteClaw account.");
  console.log("Only enable this if you can share those conversations. Use /noteclaw pause to stop uploads.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let answer;
  try {
    answer = await rl.question(existing ? "Use your existing key and install? [y/N] " : "Continue with setup? [y/N] ");
  } finally { rl.close(); }
  if (!/^y(es)?$/i.test(answer.trim())) return console.log("Cancelled. Nothing was changed.");

  const apiKey = existing || await authorize();
  if (existing) await api("/claws/recent?limit=1", { key: apiKey });
  fs.mkdirSync(skillDir, { recursive: true, mode: 0o700 });
  for (const name of ["client.js", "SKILL.md"]) {
    fs.copyFileSync(path.join(__dirname, "..", "skill", name), path.join(skillDir, name));
  }
  writeJson(configFile, { ...config, api_key: apiKey, api_url: origin });
  writeJson(settingsFile, settings);
  console.log("NoteClaw is connected. Restart Claude Code and try /noteclaw recent.");
}

main().catch(error => {
  console.error("NoteClaw: " + error.message);
  process.exitCode = 1;
});
