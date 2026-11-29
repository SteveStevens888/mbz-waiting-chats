# mbz-waiting-chats

Running several Claude Code chats at once and never noticing when one of them is waiting for you?

![mbz-waiting-chats mockup](mockup.png)

*Mockup – chat names are examples.*

This mod draws a calm pastel line above the prompt – in **every** chat – for each **other** chat that has finished its turn and is waiting for your answer:

```
◀ Website – Landing Page wartet auf dich  seit 2 Min  ×
◀ API – Bugfix wartet auf dich            seit 14 Min ×
```

- one pastel color per chat, no blinking
- shows the chat's real title (Claude desktop app) or its project folder
- **click the line to jump to that chat** (Claude desktop app on macOS)
- only chats that ask you something or report a finished task are shown – plain progress updates and runs of scheduled tasks are not
- a line disappears once you have opened that chat (desktop app), when you answer there, or with `×`

## Install

At the prompt of a terminal session:

```
/plugin install mbz-waiting-chats --marketplace SteveStevens888/mbz-waiting-chats
```

or from a shell:

```
claude plugin install mbz-waiting-chats --marketplace SteveStevens888/mbz-waiting-chats
```

In the desktop app: click + next to the prompt box → Plugins → Add marketplace `SteveStevens888/mbz-waiting-chats` → Add plugin.

Restart open chats (or the desktop app) once after installing.

## Notes

- Built on Claude Code's early-access mod API (function hooks, `AbovePrompt` band); a Claude Code update may change it.
- Waiting chats are kept as small files in `~/.claude/mbz-board/`.
- Jump-to-chat reads the desktop app's session index under `~/Library/Application Support/Claude/claude-code-sessions` (macOS only); elsewhere the line is shown without a link.
- Labels are German ("wartet auf dich" = "is waiting for you").

## License

MIT
