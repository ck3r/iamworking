# Claude status light

Windows: `claude-light.ps1`. macOS / Linux: `claude-light.sh` ([setup below](#macos--linux-setup)).

Turns the fit-statUSB into a Claude Code indicator: service outages, your usage limit, and what Claude is doing right now.

| Light | Meaning |
|---|---|
| Red-blue blink | Claude Code outage on [status.claude.com](https://status.claude.com) (partial or major) |
| Blinking red | 5-hour usage at 90% or more |
| Blinking yellow | Claude is waiting for your permission or input |
| Blue | Claude is working |
| Orange | Idle, 5-hour usage at 75% or more |
| Green | Idle, all good |
| Party cycle | Your 5-hour window just reset (shown for about 20 s) |

Higher rows win. The status bar in Claude Code also shows the numbers, for example:
`Opus 5.5 | 5h 23% (resets 14:00) | 7d 41% | Claude OK | light: working`

## What it needs
- Windows PowerShell 5.1 (built in)
- A Claude Pro, Max or Ultra plan for the usage numbers. Without one, the light still shows outages and activity.
- Claude Code. The light only updates while a Claude Code session is open; the claude.ai app and desktop chat don't report activity.

## Windows setup
1. Copy this folder somewhere without spaces in the path, for example `C:\status\claude`.
2. Plug in the light. If it's the only USB serial device, the script finds it on its own.
   Otherwise copy `claude-light.config.example.json` to `claude-light.config.json` and set the port (`mode` in cmd lists them).
3. Check the hardware: this cycles through every color, 3 seconds each.
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\status\claude\claude-light.ps1 -Event test
   ```
4. Add this to `%USERPROFILE%\.claude\settings.json` (merge with what's already there; change the path if you used a different folder):

```json
{
  "statusLine": {
    "type": "command",
    "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event statusline",
    "refreshInterval": 30
  },
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event working" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event working" }] }],
    "PermissionRequest":[{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event waiting" }] }],
    "Elicitation":      [{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event waiting" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event idle" }] }],
    "StopFailure":      [{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event idle" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "async": true, "command": "powershell -NoProfile -ExecutionPolicy Bypass -File C:/status/claude/claude-light.ps1 -Event idle" }] }]
  }
}
```

The status line runs at least every 30 seconds (`refreshInterval`), which keeps the outage check and the reset party up to date. Hooks run in the background (`"async": true`), so the light never slows Claude down.

## macOS / Linux setup
Needs `jq` and `curl`. macOS 15 and later include both; otherwise `brew install jq` or `sudo apt install jq`.
Works with the bash that ships with macOS.

1. Copy this folder somewhere, for example `~/status/claude`, and make the script executable:
   ```sh
   chmod +x ~/status/claude/claude-light.sh
   ```
2. Plug in the light. The script looks for a single `/dev/cu.usbmodem*` (macOS) or `/dev/ttyACM*` (Linux).
   If there are several, copy `claude-light.config.example.json` to `claude-light.config.json` and set
   `"port"` to the device path, for example `"/dev/cu.usbmodem1101"`.
   - Linux: your user needs access to the port: `sudo usermod -aG dialout $USER`, then log out and back in.
3. Check the hardware:
   ```sh
   ~/status/claude/claude-light.sh test
   ```
4. Add this to `~/.claude/settings.json` (merge with what's already there):

```json
{
  "statusLine": {
    "type": "command",
    "command": "~/status/claude/claude-light.sh statusline",
    "refreshInterval": 30
  },
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh working" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh working" }] }],
    "PermissionRequest":[{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh waiting" }] }],
    "Elicitation":      [{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh waiting" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh idle" }] }],
    "StopFailure":      [{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh idle" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "async": true, "command": "~/status/claude/claude-light.sh idle" }] }]
  }
}
```

State and the log are in `~/.local/state/claude-light/`. Use `--dry-run` to log instead of sending, and `--port PATH` to pick a device for one run.

## How it works
- `-Event statusline` reads `rate_limits.five_hour` / `seven_day` from what Claude Code sends the status line, checks status.claude.com at most once a minute, and prints the status bar.
- `-Event working|waiting|idle` (from hooks) records what Claude is doing.
- Each call works out one color and writes to the light only when the color changes, plus every 5 minutes in case the light was unplugged. A lock keeps two calls from using the port at once.
- If a turn is interrupted and no `Stop` arrives, blue falls back to idle after 15 minutes.
- State and a log are kept in `%LOCALAPPDATA%\claude-light\` (Windows) or `~/.local/state/claude-light/` (macOS / Linux). Check `claude-light.log` there if the light doesn't change.
- Colors and thresholds are at the top of each script; keep the two in step if you change them.
- With several Claude Code sessions open, the most recent event wins.

## Trying it without the light
Add `-DryRun` (Windows) or `--dry-run` (macOS / Linux) to any command; it logs the color instead of sending it. `-Event show` / `show` prints the current status bar from the saved state.
