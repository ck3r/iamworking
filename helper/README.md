# Local helper
A small command, `iamworking`, that sets the light from a terminal, a Stream Deck, a hotkey or any other program. It finds the fit-statUSB by itself. No browser needed.

```sh
iamworking dnd
iamworking /brb
iamworking "hot pink"
```

## Install
Needs [Node.js](https://nodejs.org) 22 or later, and nothing else.

1. Download or clone this repo somewhere it can stay. The command runs from that folder.
2. In the repo folder, run `npm install -g ./helper`.
3. Plug in the light and run `iamworking set available`. It should turn green.

On Linux, your user needs access to the light: `sudo usermod -aG dialout $USER`, then log out and back in.

If PowerShell says running scripts is disabled, use `iamworking.cmd` instead of `iamworking`.

To uninstall: `npm uninstall -g iamworking`, then delete the `.iamworking` folder in your home folder.

## Commands
| Command | What it does |
|---|---|
| `iamworking <status>` | Sets the light: a status, a color name or a hex code. `iamworking set <status>` does the same |
| `iamworking list` | Shows the statuses you can use |
| `iamworking status` | Shows the last status this helper set |
| `iamworking lights` | Shows the lights attached |
| `iamworking use COM5` | Chooses a light when several are attached; `use auto` undoes it |
| `iamworking serve` | Starts the [local web address](#local-web-address) |
| `iamworking url <status>` | Prints the address that sets a status |
| `iamworking new-token` | Replaces the secret token |

Add `--light COM6` when setting a status to use another light just once. The light can't be asked what it's showing, so `status` doesn't know about changes made by the web app or other programs.

In Git Bash, leave out the slash: it turns `/dnd` into a file path before the command sees it.

### Even shorter
To type just `dnd` or `brb`, add shortcuts to your shell.

PowerShell: run `notepad $PROFILE`, add these lines, save, and open a new window. If Notepad says the path doesn't exist, run `New-Item $PROFILE -Force` first.
```powershell
function dnd  { iamworking.cmd dnd }
function busy { iamworking.cmd busy }
function free { iamworking.cmd available }
function brb  { iamworking.cmd brb }
```

Mac and Linux: add these to `~/.zshrc` or `~/.bashrc`, then open a new terminal.
```sh
alias dnd='iamworking dnd'
alias busy='iamworking busy'
alias brb='iamworking brb'
```

## Stream Deck
**Through the web address (no window appears):**
1. Run `iamworking serve` and leave it running.
2. Run `iamworking url dnd` and copy the address it prints.
3. In the Stream Deck app, add a **System → Website** action, paste the address, and tick **GET request in background**.
4. Repeat for each status.

Some people report that the background option occasionally misses a press. If that happens to you, use a web request plugin from Elgato's Marketplace with the same address.

Bitfocus Companion, Touch Portal and anything else that can request a web address work the same way.

## AutoHotkey (Windows)
[`examples/iamworking.ahk`](./examples/iamworking.ahk) sets the light with `Ctrl+Alt+1` to `4`, and `Ctrl+Alt+0` for off. Install [AutoHotkey v2](https://www.autohotkey.com), then double-click the file. To start it with Windows, put a shortcut to it in the folder that `Win+R`, `shell:startup` opens. It can start `iamworking serve` for you too; see the last line of the file.

On a Mac, a **Run Shell Script** action in Shortcuts, or a Raycast script, can run `iamworking set dnd`. These may need the full path, which `which iamworking` prints.

## Local web address
`iamworking serve` listens on `http://127.0.0.1:4826`. Add a number for a different port: `iamworking serve 4827`.

| Request | Answer |
|---|---|
| `GET` or `POST /set?s=dnd` | Sets the light and returns the status |
| `GET /status` | The last status this helper set |
| `GET /statuses` | All the statuses |

Send the token as `?token=…` or as an `Authorization: Bearer …` header. Answers are JSON; errors look like `{"error": "…"}`.

**Security**
- Only programs on this computer can connect.
- Every request needs the secret token, so a website or another program can't change your light by guessing the address. Requests sent by a website's code are refused even with it.
- The addresses from `iamworking url` contain the token. Don't share them or post screenshots of them. If one gets out, run `iamworking new-token` and restart `serve`.
- The helper never connects to the internet.

## Good to know
- **Settings** are in `.iamworking` in your home folder. Set `IAMWORKING_HOME` to use another folder, or `IAMWORKING_LIGHT` to choose a light.
- **Sharing the light:** the port is open only for the moment of each write, so the web app, the extension and the Claude Code scripts can use the same light. The last change wins.
- **Tested** with real lights on Windows. The macOS and Linux code hasn't been tried on hardware yet.
- **On a Mac,** the helper can't tell a fit-statUSB from other USB serial devices. If you have more than one, choose the light with `iamworking use`.
- `core.js` is a copy of `docs/core.js`; run `node tools/sync-core.mjs` after changing that.
