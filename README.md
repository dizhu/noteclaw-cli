# NoteClaw for Claude Code

Connect Claude Code to your [NoteClaw](https://noteclaw.ai/) account. The installer uses Node.js 18 or newer and npm on macOS or Linux, with the default Claude Code directory at `~/.claude`.

## Install

```sh
npx https://noteclaw.ai/cli/0.1.1.tgz init
```

Read the capture notice before confirming. Check the code in your browser against the terminal, then sign in or create an account. If the browser doesn't open, follow the URL printed in the terminal. The installer can also use a NoteClaw key from `NOTECLAW_API_KEY` or an existing local configuration.

Restart Claude Code. Try `/noteclaw recent`, `/noteclaw search keywords` or `/noteclaw recall context`.

## 中文安装说明

需要 macOS 或 Linux、Node.js 18 及以上版本和 npm。请使用 Claude Code 默认配置目录。运行上方命令后，先阅读提示。确认同意后核对网页和终端中的验证码，登录或注册。安装完成后重新启动 Claude Code，输入 `/noteclaw recent` 查看最近的会话。

安装器会为当前系统用户添加会话结束钩子。每次会话结束时，最多会上传最后 5 MiB 的对话记录，包括代码和工具输出，可能含有敏感信息。请只在允许分享会话内容时启用。输入 `/noteclaw pause` 暂停上传，输入 `/noteclaw resume` 恢复上传。卸载时，请删除下方列出的 NoteClaw 钩子和文件，并在网站撤销对应的 API 密钥。

## What gets installed

- Your API key is stored in `~/.noteclaw/config.json` with file permissions set to 0600. Keep the file private.
- The installer adds a user-wide SessionEnd hook in `~/.claude/settings.json` and installs the skill in `~/.claude/skills/noteclaw/`.
- On session end, the hook sends up to the last 5 MiB of that session's transcript to NoteClaw over HTTPS. Transcripts can contain messages, code, credentials and tool output. Enable capture only for conversations you can share. There is no historical import or automatic retry of failed uploads.
- To pause or resume capture, use `/noteclaw pause` or `/noteclaw resume`. You can also run `node "$HOME/.claude/skills/noteclaw/client.js" pause` directly. Pausing from the site alone stops storage on the server. See the [privacy policy](https://noteclaw.ai/privacy).

## Remove

Remove the command containing `/.claude/skills/noteclaw/client.js` from `hooks.SessionEnd` in `~/.claude/settings.json`, preserving unrelated hooks. Remove the NoteClaw skill directory and its local configuration file, then restart Claude Code. Revoke the associated key on the [API keys page](https://noteclaw.ai/api_keys). Uninstalling leaves previously uploaded conversations in your account.

## Check the package

Run `npm test` for local installation tests. `npm pack --dry-run` lists the distributed files. The CLI has no third-party runtime dependencies or install scripts.
