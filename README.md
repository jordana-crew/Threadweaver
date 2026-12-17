# Threadweaver

A private Earthdawn 4th Edition character manager for your gaming group. It's like SecondStep, but it runs in your browser, saves every sheet automatically on your own computer, and updates live when another player changes a character.

## Run it on your computer

Threadweaver runs on **Windows** and **macOS** (and Linux). Only the computer that hosts the game needs these steps. Players just open a web address.

### 1. Install Node.js (once)

Download the **LTS** version from https://nodejs.org and install it with the default options. Threadweaver needs Node 18 or newer and nothing else: no `npm install`, no database. (On a Mac, `brew install node` also works.)

To check that it worked, run `node --version` in PowerShell (Windows) or Terminal (Mac). If it isn't recognized, that's usually fine: the launchers below also look where the installers put Node.

### 2. Start the server

**Windows:** double-click **`start.bat`** in this folder.

**Mac:** double-click **`start.command`** in this folder. A Terminal window opens and runs it.

* The first time, macOS may say it "cannot be opened because it is from an unidentified developer". If so, right-click (or Control-click) `start.command`, choose **Open**, then **Open** again. You only need to do this once.
* If it says you don't have permission, open Terminal in this folder and run `chmod +x start.command` once. (A ZIP download can drop the permission; a `git clone` keeps it.)

The window prints something like:

```
  Threadweaver is running
  This computer:   http://localhost:3000
  Your group (LAN): http://192.168.x.x:3000
  Saving to:       .../threadweaver/saves
```

Or start it yourself from a terminal in this folder, on any system:

```
node server.js
```

On Windows, if `node` isn't on your PATH, use `& 'C:\Program Files\nodejs\node.exe' server.js` instead.

**Keep that window open while you play.** Closing it, or pressing Ctrl+C in it, stops the app. Your characters are already saved, so nothing is lost when you stop it. If you start it a second time by mistake, it tells you it's already running.

### 3. Open it in your browser

On the same computer, go to **http://localhost:3000** in Chrome, Edge, Firefox or Safari, and bookmark it.

* **Other players at the table** can open the `Your group (LAN)` address on their own phone or laptop, as long as they're on the same Wi-Fi. When a firewall asks about Node.js, allow it: on Windows choose **private** networks; on a Mac click **Allow** when asked whether `node` may accept incoming connections. To keep the app on this computer only, set `"host": "127.0.0.1"` in `config.json`.
* **Port already in use?** Another program is using port 3000. Change `"port"` in `config.json` (e.g. `3001`), restart, and open `http://localhost:3001`.
* **"Can't reach the Threadweaver server"** in the app means the window from step 2 was closed. Start it again.
* After updating Threadweaver's files, restart the server and reload the page.

## Where characters are saved

Characters are saved **only on this computer**, in the `saves` folder next to `server.js`. Every edit is written about a second after you stop typing, as one JSON file per character:

```
saves/characters/<id>.json     current sheet
saves/history/<id>/*.json       earlier versions (at most one per 10 minutes, newest 50 kept)
saves/trash/                    deleted characters (restore from Settings)
```

* **Back up** by copying the `saves` folder somewhere safe. To move to another computer, copy the whole `threadweaver` folder, including `saves`.
* `saves/` is listed in `.gitignore`, so characters are never committed to git.
* To save somewhere else (for example, a OneDrive folder for cloud backup later), change the folder in **Settings** on the host computer, or set `storageDir` in `config.json`. A relative path is relative to this folder. When you change it in Settings, existing characters are copied to the new folder.

If a character file changes on disk while the app is open, open sheets reload automatically. If two people save the same character at the same moment, the second person is asked which version to keep. The other version is kept in History.

## config.json

| key | default | meaning |
| --- | --- | --- |
| `port` | 3000 | web port |
| `host` | 0.0.0.0 | `0.0.0.0` lets players on your network connect; `127.0.0.1` restricts the app to this computer |
| `storageDir` | saves | save folder (relative to this folder, or a full path) |
| `groupPassword` | "" | players must enter this password to open the app (set it in Settings) |
| `historyLimit` | 50 | versions kept per character |
| `historyIntervalMinutes` | 10 | minimum gap between automatic versions |

`node server.js --storage <dir>` uses a different save folder for one run, which is useful for testing.

## Importing

On the Characters page, drop a **SecondStep** export (`.json`) or a Threadweaver export onto the page, or use the import button. Talents, skills, spells, matrices, knacks, equipment, thread items, LP and house-rule options are converted. Anything not in the book data is kept as a custom entry, and you get a list of those.

## Game data

`data/*.json` was extracted from your own copies of the *Player's Guide* and *Companion* by `tools/extract.js`. That's 238 talents, 92 skills, 214 spells, 142 knacks, 276 equipment entries, 43 thread items, 15 disciplines and 8 races. This text is copyrighted by its publisher: keep it within your group and don't host the app publicly.

To rebuild the data (needs `pdftotext` from xpdf/poppler on the PATH: Git Bash's `/ucrt64/bin` on Windows, `brew install poppler` on a Mac):

```
node tools/extract.js "../Earthdawn Player's Guide.pdf" ../430265448-Earthdawn-4E-Companion.pdf
```

## Rules implemented

* Point-buy creation (25 points, PG costs), with talent points (8, max rank 3), skill pools (General 8, Knowledge 2, Artisan 1, languages) and spell points (Perception step, Circle 1–2). Leftover attribute points become extra Karma.
* Characteristics: defenses, armor (forged bonuses, shields, natural armor), initiative with armor penalties, Unconsciousness/Death with durability, blood magic and wound threshold, recovery, carrying capacity and Karma.
* LP costs by tier for talents, options, skills, spells, knacks, thread ranks and attribute increases. A Circle-advancement checklist adds each new Circle's talents and upgrades the Enhanced Matrix.
* A step dice roller with exploding dice, Karma, success levels against a DN, the Rule of One and automatic wound penalties.
* House rules (per character, on the Advancement tab): free attribute increases, a free spell per Circle, and custom creation pools.
