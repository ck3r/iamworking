# iamwork.ing
A status light: a small USB light on your desk that tells people whether you're free, busy, in a meeting or away. Set it from your browser, a toolbar button or a script, or let [Claude Code](#claude-code-status-light) set it while it works.

**[Try the demo, no light needed](https://iamwork.ing/?demo)** · [Open the web app](https://iamwork.ing/) · [Browser extension](#browser-extension) · [Claude Code light](#claude-code-status-light) · [How it's built](#how-its-built)

<!-- Add a short clip of the light changing status here, for example:
![The status light switching from available to do not disturb](docs/media/demo.gif)
Keep it under about 5 MB; docs/media/ is outside the web app's offline cache. -->

Parts List (not affiliate links)
- [fit statUSB light](https://www.amazon.com/dp/B07CKFLQ5V) | [Manufacturer Docs](http://fit-pc.com/wiki/index.php/Fit-statUSB)
  - [price history ](https://camelcamelcamel.com/product/B07CKFLQ5V)
- [USB extension cable](https://www.amazon.com/dp/B097Q99K1P) or similar
- [Gooseneck USB (optional)](https://www.amazon.com/dp/B003PFBB4G) or similar   
   
The four core statuses
- red (do not disturb)
- green (available)
- blue (in a meeting)
- purple (away)

The web app adds busy (solid red), yellow, party, police, off and any custom color.

## Two ways to use it
| | [Web app](#web-app) | [Scripts](#scripts) |
|---|---|---|
| **Best for** | Setting your status by hand | Automation: other programs changing the light |
| **Setup** | Open a link, click **Connect light** | Download per OS, set the serial port, run from a terminal or scheduler |
| **Works on** | Chrome or Edge on Windows, macOS, Linux, ChromeOS | Windows (`.bat`), macOS (`.command`), Linux (serial terminal) |
| **How you change it** | Buttons, keys `1`–`8`/`0`, pop-out window, address bar (`status dnd`), app icon menu | Double-click a file, or call it from another tool |
| **Finds the light** | Automatically, remembers it | You set the port |
| **Statuses** | 9 presets + any color | The files in each folder |
| **Runs without you** | Only the Claude outage alert, while the page is open | Yes: anything that can run a command |

**Rule of thumb:** use the web app to set your status. Use the scripts when something else should set it for you, such as a scheduled task, a Slack integration, or [Claude Code](#claude-code-status-light). Both can share one light; whichever changes it last wins.

Prefer a toolbar button? The [browser extension](#browser-extension) does what the web app does without keeping a tab open.

Every way to set it, with setup steps: [iamwork.ing/delivery](https://iamwork.ing/delivery/).

Working with an AI agent? [Give it a light](https://iamwork.ing/agents/) that shows when it's waiting for you.

Have a Stream Deck, or want hotkeys? The [local helper](#local-helper) sets the light from any button, key or program.

The light keeps showing the last status even after the page or script closes, until it's unplugged.

## How it's built
No frameworks, no build step and no dependencies: plain JavaScript, HTML and CSS, served as is.
- **Talking to hardware from the browser:** the web app and extension drive the light over [Web Serial](https://developer.mozilla.org/docs/Web/API/Web_Serial_API), opening the port only for the moment of each write so other programs can share the light.
- **One core, three apps:** [`docs/core.js`](./docs/core.js) holds the statuses, command checking, text parsing and the Claude status check. The extension and the local helper use copies, kept in step by a script and checked in CI.
- **Installable and offline:** a web app manifest and a service worker that caches only the app's own files.
- **Locked down:** a strict Content Security Policy, Trusted Types (no HTML built from text), a refusal to run inside other sites' frames, and every command checked against the light's format before it's sent. See [Security and privacy](#security-and-privacy).
- **Browser extension (Manifest V3):** a toolbar popup, an address-bar keyword and a background worker. Extension backgrounds can't reach USB, so a small window does the writing and closes itself.
- **Local helper:** a Node command and a token-protected local web address that write to the serial port directly, with no packages to install.
- **Claude Code integration:** PowerShell and bash scripts run from Claude Code's hooks and status line, combining activity, usage limits and service status into one color.
- **Tested and released by CI:** Node's built-in test runner covers the shared core and the local helper. A [Checks](.github/workflows/checks.yml) workflow runs the tests on every push, and an [Extension release](.github/workflows/extension-release.yml) workflow builds the same zip from the same commit every time and publishes it with its SHA-256.

## Web app
**[iamwork.ing](https://iamwork.ing/)** · [try the demo without a light](https://iamwork.ing/?demo)

### Get started
1. Plug in the fit-statUSB.
2. Open the page in **Chrome, Edge or Brave** on Windows, macOS, Linux or ChromeOS. Firefox and Safari can't talk to USB devices, so the page tells you if your browser isn't supported.
3. Click **Connect light**. The browser lists the USB devices it can see; pick the fit-statUSB (it may show as a USB serial device or "fit-statUSB") and click **Connect**.
4. Click a status, or press its number key (see [Keyboard shortcuts](#keyboard-shortcuts)). The light changes right away. You can also turn the dial: scroll over it, drag it, or use the arrow keys. The light changes one second after the dial stops, so it doesn't flash through every status on the way.
5. For any other color, click the big round light (or **Colors**). Pick a color, solid or blinking. A color that already means a status picks that status: solid red is Busy, blinking red is Do not disturb. **Save as a status** keeps the color you're using under a name of your own.

The page remembers the light and your last status. Next time, just open it: it reconnects on its own and puts your last status back on the light. If you set a status before the light is connected, the page keeps it and sends it as soon as you connect.

**More than one light?** Allow each one once with **connect light**, then **Add light** under **manage** in the menu under the dot. After that the menu under the dot at the top lists them, and one click switches between them. Each light keeps its own status, shown beside it in the menu: switching to a light brings its status back, and the other one keeps showing what it had. A newly added light takes your current status. Lights of the same model look identical to the browser, so they start out as Light 1 and Light 2. Under **Preferences** → **Lights** you can name them, switch between them, add and remove them, and click **Find** to blink one white for a few seconds. Two lights, names included, may trade places after you restart the browser or replug one; **Find** shows which is which.

If the light doesn't respond, unplug it and plug it back in, then choose your status again. If it still isn't connected, pick it in the menu under the dot. Only one program can talk to the light at a time, so close any serial terminal that has it open.

The tab's icon follows the light, blinking included, and its title scrolls slowly between your status and the site's name, so you can see your status from the tab strip. Fast flashing, as in Police and Party, is slowed down on the page because it fills a large area; the light itself keeps its speed. With "reduce motion" turned on in your system settings, the on-screen previews hold still; the light itself still blinks.

### Keyboard shortcuts
With the page (or the installed app, or the pop-out) focused, press a single key. No Ctrl, Alt or Cmd needed. These are the keys to start with; change them in **Preferences**.

| Key | Status | The light |
|---|---|---|
| `1` | Do not disturb | Blinking red |
| `2` | Available | Solid green |
| `3` | In a meeting | Solid blue |
| `4` | Away | Solid purple |
| `5` | Yellow | Pulsing yellow |
| `6` | Party | Red, green and blue cycle |
| `7` | Police | Red and blue flashes |
| `8` | Busy | Solid red |
| `0` | Off | Off |

- Keys are ignored while you're typing in a field, such as the color picker, and when held down, so they never fire twice by accident.
- Pressing the key of the status you're already on sends it to the light again. That's handy if another program changed the light in the meantime.
- Each status on the dial shows its key, beside its mark. In the pop-out, hover over a button to see it.

### Install as an app
Open **Preferences → Setup** and click **Install app**, or use the install icon in the address bar. You get a status light app with its own window that works offline. Right-click its taskbar or dock icon to jump straight to **Do not disturb**, **Available**, **In a meeting** or **Away**.

The app's icon is a fixed picture, so it's a plain ring that doesn't look like a status. A dot on the icon means a light is connected and on. There's no dot when the light is off or unplugged, or the app is closed. The system picks the dot's color.

### Your own statuses
Click the **+** under the dial, or **new status** at the end of the status menu, and give it a name, a color (solid or blinking) and a key. It joins the dial, the menu and the pop-out. Add a command too and it works as a short link: a status named Recording a video with the command `onair` opens with `iamwork.ing/onair`. The name works as well: `iamwork.ing/recording-a-video`. In **Preferences** (the person icon at the top right) you can edit or delete it, drag every status into your order, and choose a number or letter key for each, built-in ones included.

They're saved in this browser only. The extension and the local helper have the built-in statuses and don't know yours.

### The bar
The top of the page reads as an address, `iamwork.ing / dnd`, with your current status as its last part. Click it to change the status; the words in its menu are the same ones the short links use. The dot before it is your light: it shows the same color, in time with the light itself, with a ring when it's blinking. It opens a menu of your lights: click another one to switch to it, or the highlighted one to turn it off and back on. **manage** goes to **Preferences → Lights**, to add, rename or remove them. The tab icon, the dial and the pop-out keep the same time; in a background tab the icon holds still. If your computer is set to reduce motion, nothing on the page blinks, and the ring still shows that the light does.

A word after `#` opens one part of the page: `iamwork.ing/#preferences`, `#appearance`, `#clock`, `#workday`, `#statuses`, `#lights`, `#setup`, `#shortcuts`, `#install`, `#outages`, `#activity`, `#colors`, `#new-status`, `#day` or `#plan`.

### Your day
Below the dial, one line shows your day so far, what's planned (fainter), and what's next. Click it for the rest: the date, and your day in 90-minute blocks. Click the number for a calendar, or the arrows beside **Now** to look ahead; see [Plan a day](#plan-a-day). Each dot is five minutes, in the color of your status, and time runs down each column, so a column is half an hour. If the day doesn't fit, scroll to see earlier or later, or click **Expand** to see every block. The timeline shows your workday, 7:30 to 5:30 unless you change it in **Preferences**; the **Workday** button switches between that and all 24 hours. **Preferences** also hides the clock in the dial, which then fills with your color (blinking statuses stay a ring), and sets the time zone for the clock, date, timeline and workday. Rings are blinking statuses. It records changes made on the page, so it misses any made by the extension, the helper or a script. The history stays in your browser and is dropped when the day ends; **Clear today** removes it sooner. The wheel under the date shows how the day divides between the statuses you used; point at a slice for its time and share.

### Plan a day
Open **Your day** and click the pencil, or press `\`. The dial, its keys and the color pane now pick what to paint with, and the light itself doesn't change until you're done.
- **Drag** across the dots, over as much of the day as you like. Click for five minutes, or hold `Shift` and click to paint from the last dot to that one.
- **Erase** turns the pencil into an eraser. The two arrows undo and redo. **From … to** paints by time, without dragging.
- **Keys while painting:** a status's own key picks it, as usual.

| Key | Does |
|---|---|
| `\` | Starts or finishes painting |
| `[` and `]` | Previous and next status on the dial |
| `Backspace` | Eraser, and back to your status |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` or `Ctrl+Y` | Redo |
| `Esc` | Done |

- **Done** or `Esc` finishes. Planned time shows as smaller dots until it happens.

The light follows today's plan while the page is open. Each planned stretch starts once, so a status you set by hand stays until the next planned change. When a stretch ends with nothing after it, the light goes back to what it showed before.

**What's kept:** plans stay in this browser until their day is over, up to 60 days ahead. Days gone by aren't kept at all. **Copy link** puts a day in a link, such as `iamwork.ing/#plan=2026-12-21~0900-1030.dnd~1100-1130.meeting`. Opening one shows the plan first and lets you pick the day, so the same link can be your usual day. Browsers don't send the part after `#` to any server, but anyone who has the link can read it, names of your own statuses included.

### Pop-out controller
Click **Pop out**, beside **Colors**, to get a small window that stays on top of everything else, with all nine statuses one click away. It closes when you close the page or app. Needs Chrome or Edge 116+ on a computer.

### From the address bar or a link
Any link to the page with `?s=` sets the light, for example `https://iamwork.ing/?s=dnd`. The page sets the status, then tidies the address back to plain `iamwork.ing/` so a reload doesn't repeat it.

There's a short form too: `iamwork.ing/dnd`, `iamwork.ing/brb` or `iamwork.ing/orange`. Built-in statuses show their own picture when you share the short form. **Share**, at the top right, copies the link for your current status. Opening one sets the light of whoever opens it, not yours.

**Set up the `status` shortcut (once).** This lets you type `status dnd` in the address bar from any tab:
1. Open your browser's search engine settings:
   - Chrome: go to `chrome://settings/searchEngines`, or Settings → Search engine → **Manage search engines and site search**.
   - Edge: go to `edge://settings/searchEngines`, or Settings → Privacy, search, and services → Address bar and search → **Manage search engines**.
   - Brave: go to `brave://settings/searchEngines`, or Settings → Search engine → **Manage search engines and site search**.
2. Next to **Site search**, click **Add**.
3. Fill in:
   - Name: `iamwork.ing`
   - Shortcut: `status`
   - URL: `https://iamwork.ing/?s=%s` (**Preferences → Setup** has a **Copy** button for this URL). If you host it yourself, use your own address with `?s=%s` on the end.
4. Click **Add**.

If you've visited the page before, Chrome may already list it under **Inactive shortcuts**. Click **Activate** and change its shortcut to `status` instead.

**Use it:**
1. Click the address bar, or press `Ctrl+L` (`Cmd+L` on a Mac).
2. Type `status`, then press **Space** or **Tab**. The address bar shows "Search iamwork.ing".
3. Type a status or color, for example `dnd` or `/dnd`, and press **Enter**.

The page opens in the current tab and sets the light. You can leave that tab open or close it; the light keeps the status either way.

Typing is forgiving: capitals, extra spaces, dashes and underscores don't matter, so `DND`, `do not disturb` and `do-not-disturb` all work. So does a slash in front, as in Microsoft Teams: `/available`, `/busy`, `/dnd`, `/brb`, `/away`, `/offline`. Text the page doesn't recognize shows an error and leaves the light alone.

| Type | Sets |
|---|---|
| `dnd`, `do not disturb` | Do not disturb |
| `busy` | Busy |
| `available`, `free`, `online`, `avail` | Available |
| `meeting`, `call`, `mtg` | In a meeting |
| `away`, `brb`, `be right back`, `afk`, `lunch` | Away |
| `yellow` | Yellow |
| `party`, `rgb`, `rainbow` | Party |
| `police` | Police |
| `off`, `offline`, `none`, `dark` | Off |
| `orange`, `hot pink`, `teal` | Any [CSS color name](https://developer.mozilla.org/docs/Web/CSS/named-color), shown solid |
| `ff8800`, `f80` | Any hex code, 6 or 3 digits, shown solid. In a link, leave out the `#` or write it as `%23`. |

The same links work for bookmarks, desktop shortcuts, or anything that can open a URL. They open a tab, so for fully hands-off changes, use the scripts.

### Claude outage alert
Open **Preferences → Setup** and tick the box under **Claude outages** to have the light flash red and blue while [Claude](https://status.claude.com) has a partial or major outage, then go back to your status. It checks every 5 minutes while the page is open.

### Run or host it yourself
- The app lives in [`docs/`](./docs): `index.html` (page and security policy), `app.js`, `dial.js`, `colors.js`, `today.js`, `wheel.js`, `pulse.js`, `statuses.js`, `theme.js` (light or dark), `title.js` (the tab's title), `core.js` (shared with the extension), `app.css`, `pip.css` (the pop-out), `manifest.webmanifest`, `sw.js` (offline support), `opensearch.xml`, `404.html` and `404.js` (short links like `/orange`), one small page for each status link (`dnd.html`; made by `node tools/make-status-pages.mjs`) and `icons/`. No build step or dependencies.
- Browsers only allow USB access on `https://` or `localhost`. To run it locally: `python -m http.server --directory docs`, then open http://localhost:8000.
- Hosting (repo owner, once): Settings → Pages → Deploy from a branch → `main`, folder `/docs`. The custom domain comes from [`docs/CNAME`](./docs/CNAME) (`iamwork.ing`); once its DNS is set up and the certificate is issued, turn on **Enforce HTTPS**. GitHub then redirects `ck3r.github.io/iamworking` to `iamwork.ing`.
- Self-hosting on your own domain: change `docs/CNAME` and the two addresses in `docs/opensearch.xml`. Short links need a host that opens `dnd.html` for `/dnd` and shows `404.html` for missing pages, with the app at the top of the domain.
- After changing any file in `docs/`, bump `CACHE` in `sw.js` (for example `status-light-v7`) so installed copies drop their old files.

### Security and privacy
- **Your statuses stay on your computer.** There are no accounts, cookies or analytics. The web host (GitHub) sees visits like any other host would, including the word in a status link the first time a browser opens the site. After that the service worker keeps the word off the network. status.claude.com is asked only if you turn that on, without cookies or referrer.
- **You can delete it all:** Preferences → Setup → Privacy. The [privacy page](https://iamwork.ing/privacy/) lists what's saved and what's sent; `tests/security.test.mjs` fails if a new saved setting isn't accounted for.
- **Guardrails:** the same tests fail if a page loosens its security policy, loads something from another site, builds HTML from text, or if the extension asks for more permissions. GitHub Actions are pinned to exact versions.
- **Report a problem:** see [SECURITY.md](./SECURITY.md).
- **Locked-down page:** a strict Content Security Policy allows only the app's own files and status.claude.com, and Trusted Types blocks building HTML or script from text. There are no third-party scripts, fonts, analytics or trackers.
- **Only valid light commands are sent.** Every command is checked against the light's format (`#RRGGBB` or a short `B#…` blink sequence) before writing, including ones from links and from saved settings. `?s=` text is capped and only ever shown as plain text.
- **No clickjacking:** the app refuses to run inside another site's frame.
- **The light stays yours:** the browser asks before a site can use a USB device, and only this site gets the light you pick. To revoke it, click the icon left of the address bar → Site settings → remove the device.
- **Offline cache** holds only this app's own files, never other sites on the same host.
- A `?s=` link from anywhere can change your light, just like a bookmark. That's the feature; it can't do anything else.

## Browser extension
The same controls in your browser's toolbar, for Chrome, Edge and Brave. It lives in [`extension/`](./extension).

**Install.** It isn't in the Chrome Web Store, so you load it yourself. This takes about a minute:
1. Download the latest `status-light-extension-v….zip` from [Releases](https://github.com/ck3r/iamworking/releases?q=extension&expanded=true).
2. Unzip it somewhere it can stay, such as `Documents\status-light-extension`. The browser runs the extension from that folder, so if you delete or move it, the extension stops working. Avoid Downloads, which some cleanup tools empty.
3. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`) and turn on **Developer mode** (top right in Chrome and Brave, left side in Edge).
4. Click **Load unpacked** and pick the unzipped `status-light-extension` folder, the one that contains `manifest.json`.
5. Click the puzzle-piece icon in the toolbar and pin **iamwork.ing**. Click it, then **Connect light**, and pick the fit-statUSB.

To check the download, compare its SHA-256 with the one on the release page. In PowerShell: `Get-FileHash status-light-extension-v1.0.1.zip`. On Mac or Linux: `shasum -a 256 status-light-extension-v1.0.1.zip`.

**Updating:** unpacked extensions don't update on their own. Download the new zip, unzip it over the same folder (replace the files), then click the reload icon on the iamwork.ing card in `chrome://extensions`. Your status and settings are kept.

**Good to know about unpacked extensions:**
- Chrome may show a "Disable developer mode extensions" message when it starts. Choose to keep it (close the message); clicking **Disable** turns the extension off until you turn it back on in `chrome://extensions`.
- On a work-managed computer, Developer mode may be turned off by your IT team. See [Network use and work computers](#network-use-and-work-computers).
- Prefer the source? Clone the repo and pick its `extension` folder in step 4 instead.

**Using it:**
- Click the toolbar icon for the status buttons, keys `1`–`8`/`0`, and a custom color. While the menu is open, the icon blinks like the light; when it's closed, it shows your status color with a short badge (DND, BUSY, MTG, AWAY, OFF).
- Type `status` then a space in the address bar, then `dnd`, `away`, `orange` or any word from the [table above](#from-the-address-bar-or-a-link), and press Enter. A small window sets the light and closes itself. No search-engine setup needed.
- **Open in a tab** at the bottom of the menu gives the same controls in a full tab.
- Tick **Alert me during Claude outages** to have the icon turn red and blue, with one notification, while status.claude.com reports a Claude Code outage. Unlike the web app, the extension can't flash the light itself during an outage: browsers don't let an extension's background reach USB devices, only its open windows.

**Permissions:** storage (your status and settings), alarms (the outage check every 5 minutes), notifications (the outage alert). It can't read or change any website, and asks for no site access. The USB device is granted separately when you pick the light, and can be removed at `chrome://extensions` → iamwork.ing → Details → Site settings.

**Developing:** run the tests with `node --test` (Node 22 or later; no install needed). `extension/core.js` is a copy of `docs/core.js`. After changing the web app's core, run `node tools/sync-core.mjs` (or `--check` to verify). Icons come from `python tools/make-icons.py extension/icons 16,32,48,128`.

**Releasing (repo owner):**
1. Bump `version` in `extension/manifest.json`, for example to `1.0.2`, and commit it.
2. Optional: run `python tools/package-extension.py` to check it builds. It writes `dist/status-light-extension-v1.0.2.zip`; `dist/` isn't committed.
3. Tag and push: `git tag extension-v1.0.2` then `git push origin extension-v1.0.2`.

The [Extension release](.github/workflows/extension-release.yml) workflow then checks that the tag matches the manifest and that `core.js` is in sync, builds the zip and publishes a GitHub release with install steps and the SHA-256.

## Local helper
`iamworking` is a small command that sets the light without a browser, for Stream Deck, AutoHotkey, scripts and agents. It finds the light by itself, and needs only [Node.js](https://nodejs.org) 22 or later. In a copy of this repo:

```sh
npm install -g ./helper
iamworking dnd
```

`iamworking serve` adds a web address that only your own computer can reach, for tools that can open an address but not run a command. Setup, Stream Deck steps and hotkeys: [helper/README.md](./helper/README.md).

## Network use and work computers
**What goes over the network:**

| | Traffic |
|---|---|
| Changing the light | None. It's local USB, so VPNs, proxies and firewalls never see it. |
| Opening the web app | One HTTPS page load. After that it runs from its offline cache. |
| Claude outage alert (off by default) | One request to `status.claude.com` every 5 minutes, without cookies or referrer. |
| Browser extension | Only the outage alert, if you turn it on. |
| Local helper | None. `iamworking serve` can be reached only from your own computer. |
| Scripts | None for the status scripts. The [Claude Code scripts](#claude-code-status-light) check `status.claude.com`. |

There are no analytics, trackers or third-party requests.

**VPNs:** no effect. The light is local and the only web request is to a public status page.

**Monitored networks:**
- `status.claude.com` is usually filed under AI services. Networks that block or log AI tools may block it or list it in reports. If it's blocked, the alert says it couldn't reach the status page and everything else keeps working. Leave the alert off to send no traffic at all.
- Some network security tools watch for regular check-ins to the same host. The 5-minute interval keeps this quiet, but it's the one pattern that could stand out.
- `iamwork.ing` is a newly registered domain, and some web filters block new domains for their first few weeks. If it's blocked, the scripts and an unpacked copy of the extension still work.

**Work-managed computers** are more likely to be limited by the computer's own policies than by the network:
- **Browser policy** can turn off USB serial access for websites, block extension installs, or turn off Developer mode, which unpacked extensions need.
- **USB device control** in security software can block unknown USB devices, including the light.
- **Scripts:** a PowerShell execution policy or Constrained Language Mode can stop the Windows scripts (the latter blocks the serial-port code). macOS Gatekeeper can stop downloaded `.command` files.

If you're unsure, ask your IT team before using it on a work computer.

## Claude Code status light
The light can also follow Claude Code: whether Claude is working or waiting for you, your usage limit and when it resets, and Claude service outages. It runs from Claude Code's status line and hooks, so it changes the light on its own while you work. Windows, macOS and Linux: see [claude/README.md](./claude/README.md).

## Scripts
Small files that each send one status to the light. Use them for double-click shortcuts without a browser, or to let other tools change the light: Task Scheduler or cron, a Slack integration, or Claude Code hooks. Each needs the light's serial port set once.

### Windows Setup
1. Download and unzip the [Windows zip file](https://github.com/ck3r/iamworking/raw/main/windows/status-light.zip) containing
    - _config.bat (the light's serial port)
    - red.bat (do not disturb)
    - green.bat (available)
    - blue.bat (in a meeting)
    - purple.bat (away)
    - yellow.bat
    - red-blue.bat (police)
    - party.bat
2. Find the serial port of the LED
    - Open terminal (`⊞ + R`, type `cmd` and press `Enter`) and run `mode` to return the serial ports
    - Scroll until you see `Status for device COM##:`. This is the USB!
    - Copy the port name, for example `COM5`
    - Open `_config.bat` in Notepad or similar and replace `COM##` with your port. The other files read it from there.
3. Double click any batch file to see the status light change
### Mac Setup
1. Download and unzip the [Mac zip file](https://github.com/ck3r/iamworking/raw/main/mac/status-light.zip) containing
    - red-dnd.command
    - green-available.command
    - blue-meeting.command
    - purple-away.command
2. Find the serial port of the LED
    - Open terminal and run `ls /dev`
    - Scroll until you see `/dev/cu.usbmodem####`
    - Get the ending number `####`
    - add it to the command files by opening in `nano` or similar code editor and replacing `####`
3. Give executing access to each command
    - In terminal, `cd` the directory containing the command files
        - `chmod a+x red-dnd.command`
        - `chmod a+x green-available.command`
        - `chmod a+x blue-meeting.command`
        - `chmod a+x purple-away.command`
4. Set up the files to always open in terminal
    - In the File Explorer, select `options` and then `open with`, then select `terminal`
    - Click yes through the following popups
5. Double click any command file to see the status light change
    - The command does not currently execute silently, a terminal window opens every time a command is clicked. These can be closed at any time.
### Linux Setup
If you are on Linux, you know what to do... Here is [some documentation](https://www.fit-iot.com/forum/viewtopic.php?f=175&t=6335&p=21219&hilit=linux#p21219) to get started on your DIY journey.
#### Ubuntu Setup
Welcome, DIY adventure penguin! 🐧 - noot noot!
1. Install minicom ([doc](https://help.ubuntu.com/community/Minicom)) `sudo apt-get install minicom`
2. Find the serial port name `dmesg | grep tty` and copy it for step 3 (eg. ttyS0 or ttyACM0)
3. `sudo minicom -s`, choose `A - Serial Device` and set it to `/dev/PASTE_SERIAL_PORT`
4. Exit minicom via `ctrl + A` then `X`, then run `sudo minicom` then simply enter `#hexcode` to change status
    - Red (DND) `B#FF0000-0600#000000-0200`
    - Green (available) `#00FF00`
    - Purple (away) `#FF0066`
    - Blue (meeting) `#00FFFF`
## Development
The web app already covers several of these for manual use: it finds the port automatically, runs silently on every OS, installs as a light desktop app, and has the yellow, party and police statuses. The items below are for the scripts.
### Windows
- Fetch serial port automatically on startup
- Add port number to batch files automatically on startup
- Refactor into a light desktop app
### Mac
- Execute commands silently
- Fetch serial port automatically on startup
- Add port number to command files automatically on startup
- Preset the execute access
- Default open files with terminal (consider other filetypes)
- Refactor into a light MacOS app
### Slack Integration
Change status light depending on your slack status. See [Status sync](#status-sync): following an app you already use comes first.
### Multiple lights
Everything drives one light at a time today. Supporting several would mean:
- Web app: send each status to all lights, or a different one to each. Switching between them already works.
- Extension: choose between lights. Today its popup and address-bar window use the first light the browser lists.
- Claude Code scripts: accept a list of ports. Auto-detect gives up when it finds more than one.
- Batch and command files: a list of ports in the config.
### Agent status light
The [Claude Code status light](./claude/README.md) already shows working, waiting for you, idle and outages. Next:
- Any agent, not just Claude Code: add agent states such as `iamworking set waiting` to the [local helper](#local-helper), which any tool can already call.
- An MCP server so agents can set the light themselves.
- On the [agents page](https://iamwork.ing/agents/), steps for more agents, and what yours is doing now.
- Several agents at once: one light, or one LED on a multi-LED board, per agent session. Builds on [Multiple lights](#multiple-lights).
- A short flash when a long job finishes: green for success, red for an error.
### Integrations page
`/integrations`, one place to turn each one on or off and see what it may read, once there's more than the Claude outage alert. The link is already set aside, so no custom status can take it.
### App notifications
Blink when an app you picked needs you, such as a message from your manager, and press a hotkey to go to that app.
- A web page can't see other apps' notifications, so this belongs in the [local helper](#local-helper). Windows can let a program read the notification center, after the user allows it. Check what macOS and Linux allow.
- Simplest first step: apps that can already call a web address or run a command on a new message can use the helper today.
- It should read only which app it was, never the message.
### Weather and daylight
A setting where the light follows the sky instead of your status, with data from [wxr.fm](https://wxr.fm) if it offers a feed.
- Sunrise, sunset, golden hour, blue hour and the moon can be worked out on the computer from a rough location, with no network. Start there.
- Rain, cloud, lightning nearby and brightness outside need a live source, so the page would have to ask for one more address and say so.
- Decide who wins: daylight as the color while you're Available, and any other status over it.
### Set it from your phone
- On the same Wi-Fi: the [local helper](#local-helper) shows a code to scan, and the phone opens a small page served by the computer itself. No account, and nothing leaves the network. It's off by default, because today only the computer itself can reach the helper.
- From anywhere: needs a server in between, which would see each change. Only as part of [Status sync](#status-sync), if at all.
### Stream Deck and hotkeys
- A native Stream Deck plugin, built on the [local helper](#local-helper): keys that show the current status, and one that shows what Claude Code is doing.
- Global keyboard shortcuts in the browser extension.
- The local helper as a single download that doesn't need Node.js, and an option to start it with the computer.
### Scheduler and calendars
[Planning a day](#plan-a-day) works today. An earlier version, tagged [`full-planner`](https://github.com/ck3r/iamworking/tree/full-planner), also had 25 + 5 minute focus rounds, buffers around meetings and an end-of-day reminder to plan ahead. They're out until someone misses them. Next:
- Repeating plans, such as lunch at 12:00 on weekdays.
- Join calendars (Google, Outlook, or any calendar's private `.ics` link): meetings fill in as In a meeting.
- The page has to be open to change the light. Running a plan with it closed needs the [local helper](#local-helper).
- Calendar access needs sign-in and shows private details, so use only free/busy times where possible, and keep them in the browser.
### Automatic status
- Microphone or camera in use: red while on a call or recording.
- Developer signals: CI builds, deploys, on-call alerts.
### Online status page
- A public page, such as `iamwork.ing/yourname`, that shows the same status as your light.
- A team view with everyone's status on one page.
- Privacy first: opt-in only, and vague statuses ("busy", not "at the dentist"), since a public status shows when you're home, away or on holiday.
### Status sync
Set your status once and send it everywhere: the light, Slack, Teams, GitHub, Zoom and the online status page. Like Gravatar for profile pictures, other apps could look up your status.
- Follow first, send later: read the status you already set in Slack, Teams or a calendar and show it on the light. It needs only read access, and there's no question of which change wins.
- A `/status` command in Slack is the next step up. It needs a server to receive it.
- For sending, start with one destination, Slack, to test demand. Then add others where their APIs allow setting a user's status; check each one first.
- Needs a server that stores people's sign-in tokens for each service, unlike today where nothing leaves your computer. Treat that as a security responsibility.
- Two-way sync needs a clear rule for which change wins, so updates don't loop.
- Lookup by email or username is opt-in, vague by default, and shown only to people you approve.
- Calendar tools such as Reclaim and Clockwise already sync calendar events to Slack status; check where they stop before building.
### Morse code easter egg
Type a message and the light blinks it. [dot-da.sh](https://dot-da.sh) makes the Morse and links here with it; this page owns the light, so nothing else needs access to it.
- A blink command holds up to 16 steps, and the light fades for about 0.3 seconds on each, so a message has to be sent in pieces and slowly: roughly 2 or 3 words a minute.
- Share only the small letter-to-Morse table, not a whole library.
### Future Status Options
- RGB cycle (party)
- yellow
- yellow pulsing
- red-blue (police)
- random ("screensaver")
- pulse intervals
- pulsing between statuses

## Feedback
[Open an issue](https://github.com/ck3r/iamworking/issues/new) for a problem or an idea. Issues are public; for a security problem, see [SECURITY.md](./SECURITY.md).

## License
[MIT](./LICENSE): use, change and share it, and keep the copyright notice.
