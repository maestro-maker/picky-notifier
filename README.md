# Picky Notifier v0.1.1 (Chrome extension, Manifest V3)

**Download:** https://maestro-maker.github.io/picky-notifier/

Picky Notifier tracks **X accounts, YouTube channels, website page changes and public Telegram channels**, and only alerts you about what you choose. You set rules for each source. Only items that pass your rules show a Chrome notification. Everything else is dropped quietly, but you can still see it in **History** along with the reason it was dropped.

All filtering stays in your browser. There is no analytics, no remote code and no external CDN. Settings and history stay in `chrome.storage.local`. The only network traffic is fetching the sources you added.

---

## Install on Windows (Chrome, "Load unpacked")

1. **Download the zip:** [picky-notifier-v0.1.1.zip](https://github.com/maestro-maker/picky-notifier/releases/latest/download/picky-notifier-v0.1.1.zip) (or from the [download page](https://maestro-maker.github.io/picky-notifier/)).
2. **Unzip it** somewhere permanent, for example `C:\Users\<you>\Documents\picky-notifier`. Chrome loads the extension from this folder every time it starts, so don't leave it in Downloads if you clear that folder out. After unzipping you should see a folder named `extension` that contains `manifest.json`.
3. Open Chrome and go to **`chrome://extensions`** (type it into the address bar).
4. Turn on **Developer mode** with the toggle in the top-right corner.
5. Click **Load unpacked** (top-left).
6. **Pick the folder:** select the **`extension`** folder, the one that has `manifest.json` directly inside it, and click **Select Folder**.
7. **Pin it:** "Picky Notifier" appears in the list. Click the puzzle-piece icon in the toolbar, then the pin next to Picky Notifier.
8. The options page opens on first install. You can also right-click the toolbar icon and choose **Options**, or click **Sources & rules** in the popup.

**Windows notifications:** make sure Chrome can show them. Go to Windows Settings → System → Notifications → Google Chrome = On, and check that Do not disturb / Focus is off. To check that alerts show up, click **Send test notification** at the top of the options page or in the popup footer.

**Updating / reload tip:** replace the folder's contents with the new version, then open `chrome://extensions` and click the circular **reload** arrow on the Picky Notifier card. Your sources and history are kept. The same reload helps if the extension ever seems stuck. If Chrome shows an "Errors" button on the card, click it and copy the text into a bug report.

## Using it

- **Popup** (toolbar icon): recently matched items (click one to open it), a matched/seen counter per source, a **Pause** toggle and **Check now**.
- **Options**: add, edit, delete, enable or disable sources, snooze a source, set the check interval per source, build rules, try them in the **test rules** box, set quiet hours, set the X mode, and import or export your setup as JSON.
- **History**: every item that was fetched, with its status and reason: `matched` (notified), `dropped` (with the reason, e.g. `excluded word "airdrop"`), `baseline` (already there when you added the source), `quiet` / `snoozed` / `paused` (matched, but no pop-up).

### Rules (per source)
| Rule | Notes |
|---|---|
| Include keywords, any / all | comma or new-line separated, case-insensitive by default, optional whole-words mode |
| Exclude keywords | any hit drops the item, and exclude is checked before include |
| Regex | optional, JavaScript syntax, case-insensitive unless "case-sensitive" is ticked |
| Contract address | *Don't care* / *Solana or EVM* / *Solana only* / *EVM (0x…) only* |
| Only these cashtags | e.g. `$SOL, $BONK`. "must have a $cashtag" accepts any cashtag |
| Must have link / media | |
| X: replies, reposts on/off, min likes, min views | likes and views only when X shows them |
| YouTube: skip Shorts, min length | |

Global settings: **Pause all**, **quiet hours**, and the X mode. Every source remembers the IDs it has seen, so an item never notifies twice. When you add a source, its first check only takes a snapshot of what's already there, so you don't get a burst of old alerts.

## How each source works, and its limits

### X accounts
- **Default: the tab reader.** A content script on `x.com` reads posts as they render in **your own signed-in X tabs**. **X must be signed in in this Chrome profile, and you only get posts that actually load in a tab.**
- **Optional: background checks** (Options → Global settings). On each X source's interval, the extension opens that profile in a background tab, scrolls a few screens, and closes the tab. This is off unless you turn it on.
- **Optional: your own X API bearer token.** Reading posts needs a paid or credit X API plan. The token stays in this browser and is left out of exports unless you tick "include X token".

### Website page changes
- A URL plus an optional CSS selector. On each interval (minimum 1 min) the page is fetched and new or changed text blocks become items. Chrome asks for access to that one site when you save.
- JavaScript-built pages can use *Render in a background tab*.

### Telegram public channels
- Reads `https://t.me/s/<channel>` and parses new posts. Only public channels with web preview enabled.

### YouTube channels
- Uses the channel's RSS feed. You can enter an `@handle`, a channel URL or a `UC…` ID, or use **Pick from my subscriptions** (while signed in to YouTube) or **Search channels**.

## Permissions
`storage`, `alarms`, `notifications`, `offscreen`, and host access to `x.com`, `api.x.com`, `t.me`, `www.youtube.com`.
Optional, requested at runtime: individual website origins, and `scripting` for render-in-tab.

## Development
```
npm install          # jsdom (dev only)
npm test             # unit tests: rules, parsers, dedup, test notification (saved fixtures)
```
The download page lives in `docs/` and is served by GitHub Pages.
