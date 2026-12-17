# Threadweaver

A private Earthdawn 4th Edition character manager for your gaming group. It's like SecondStep, but it runs in the browser, keeps every sheet saved in a cloud folder, and updates live when another player changes a character.

## Run it

Requires [Node.js](https://nodejs.org) 18 or newer. There is nothing else to install. `start.bat` also finds Node in `C:\Program Files\nodejs` when it isn't on your PATH. Keep that window open while you play: closing it stops the app.

```
start.bat            (or: node server.js)
```

Open http://localhost:3000. The console also prints a LAN address, such as `http://192.168.1.20:3000`. Players on the same network open that address. If Windows Firewall asks, allow Node.js on **private** networks.

## Where characters are saved

Every edit is saved about a second after you stop typing, as one JSON file per character:

```
<storageDir>/characters/<id>.json     current sheet
<storageDir>/history/<id>/*.json       earlier versions (at most one per 10 minutes, newest 50 kept)
<storageDir>/trash/                    deleted characters (restore from Settings)
```

`storageDir` defaults to `%USERPROFILE%\OneDrive\Threadweaver`, so OneDrive backs it up and syncs it. If OneDrive isn't present, it falls back to Google Drive, then Dropbox, then `./saves`. You can change the folder in **Settings** (only from the host computer) or in `config.json`.

If the cloud folder changes (for example, OneDrive syncs an edit made on another PC running Threadweaver), open sheets reload automatically. If two people save the same character at the same moment, the second person is asked which version to keep. The other version is kept in History.

## config.json

| key | default | meaning |
| --- | --- | --- |
| `port` | 3000 | web port |
| `host` | 0.0.0.0 | `127.0.0.1` restricts the app to this computer |
| `storageDir` | OneDrive\Threadweaver | save folder |
| `groupPassword` | "" | players must enter this password to open the app (set it in Settings) |
| `historyLimit` | 50 | versions kept per character |
| `historyIntervalMinutes` | 10 | minimum gap between automatic versions |

`node server.js --storage <dir>` uses a different save folder for one run, which is useful for testing.

## Importing

On the Characters page, drop a **SecondStep** export (`.json`) or a Threadweaver export onto the page, or use the import button. Talents, skills, spells, matrices, knacks, equipment, thread items, LP and house-rule options are converted. Anything not in the book data is kept as a custom entry, and you get a list of those.

## Game data

`data/*.json` was extracted from your own copies of the *Player's Guide* and *Companion* by `tools/extract.js`. That's 238 talents, 92 skills, 214 spells, 142 knacks, 276 equipment entries, 43 thread items, 15 disciplines and 8 races. This text is copyrighted by its publisher: keep it within your group and don't host the app publicly.

To rebuild the data (needs `pdftotext` from xpdf/poppler on the PATH, e.g. Git Bash's `/ucrt64/bin`):

```
node tools/extract.js "../Earthdawn Player's Guide.pdf" ../430265448-Earthdawn-4E-Companion.pdf
```

## Rules implemented

* Point-buy creation (25 points, PG costs), with talent points (8, max rank 3), skill pools (General 8, Knowledge 2, Artisan 1, languages) and spell points (Perception step, Circle 1–2). Leftover attribute points become extra Karma.
* Characteristics: defenses, armor (forged bonuses, shields, natural armor), initiative with armor penalties, Unconsciousness/Death with durability, blood magic and wound threshold, recovery, carrying capacity and Karma.
* LP costs by tier for talents, options, skills, spells, knacks, thread ranks and attribute increases. A Circle-advancement checklist adds each new Circle's talents and upgrades the Enhanced Matrix.
* A step dice roller with exploding dice, Karma, success levels against a DN, the Rule of One and automatic wound penalties.
* House rules (per character, on the Advancement tab): free attribute increases, a free spell per Circle, and custom creation pools.
