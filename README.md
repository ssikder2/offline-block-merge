# Block Merge

A small sandbox where two simulated devices, **Laptop** and **Phone**, edit the same block-based page while offline, then reconnect and sync. It shows, block by block, which edits merged cleanly, which ones conflicted, and how each conflict was resolved.

Live demo: https://ssikder2.github.io/offline-block-merge/

*Inspired by problems in collaborative document editing. This is a personal portfolio project. It is not affiliated with any company or product.*

## What you can do

- Edit block text, tick to-dos, add, delete or reorder blocks on either device. Each change goes into that device's **pending edit queue** with a base version number.
- Tick **Stay offline during sync** on a device to leave it out of the next sync, then sync it later against a page that has moved on.
- Pick a **conflict policy**: *Last writer wins*, *Keep both* (duplicate block), or *Ask me*.
- Press **Sync** and look at the shared page: green blocks merged cleanly, amber blocks are open conflicts, blue blocks were resolved.
- Use the **conflict review** panel (side-by-side, word-level comparison) to choose a winner.
- Step through the **event log** with Prev / Next to replay the sync. The shared page shows a snapshot at each step.

The sample "Q3 Launch Plan" page loads with both queues filled in, so the first Sync shows every case: clean edits, a reorder, a new block, a same-block text conflict (both devices changed the beta milestone) and an edit vs delete conflict (Phone edited the open question while Laptop deleted it).

## How it works

### Data model

```
Block  { id, type, text, checked, version, lastEditedBy, lastEditedAt, deleted }
Edit   { kind: edit | add | delete | move, blockId, client, at, baseVersion, ... }
Device { name, base (page as last seen), queue (pending edits), status, held }
```

A page is an ordered array of blocks. Deleted blocks are kept as tombstones (`deleted: true`), so a late edit can still find the block and notice that someone deleted it.

### The merge rule (`js/merge.js`)

```
all pending edits from online devices
        │  sort oldest first
        ▼
for each edit ──► block changed since my base (version > baseVersion)
                  AND the change was made by someone else?
                     │ no                         │ yes
                     ▼                            ▼
               apply it: "clean"            conflict ──► policy
                                                         ├─ last writer wins: later time wins
                                                         ├─ keep both: duplicate block / keep deleted block alive
                                                         └─ ask me: leave the page as is, open in review panel
```

- `add` and `move` never conflict. A move changes position, not content, so it doesn't bump the version.
- Two deletes of the same block agree, so they don't conflict.
- After each step the merge stores a snapshot of the page. That snapshot is what the replay shows.

### Sync state machine (`js/sync-state.js`)

```
offline ──sync──► syncing ──cleanMerge──────► synced
                     └─────conflictsFound──► needs-review ──allResolved──► synced
synced ──localEdit / goOffline──► offline
```

Each state change is written to the event log.

### Files

| File | Purpose |
| --- | --- |
| `index.html` | Page layout and static controls |
| `styles.css` | Layout, block styles, responsive rules |
| `js/model.js` | Block helpers: apply an edit, insert, describe, format time |
| `js/sample-data.js` | The made-up page and the two offline queues |
| `js/merge.js` | Conflict detection, policies and the merge loop |
| `js/sync-state.js` | The per-device state machine |
| `js/diff.js` | Simple word comparison for the review panel |
| `js/view.js` | Turns state into DOM (React style: state in, DOM out) |
| `js/main.js` | State, event handlers, sync, render |

## Running it

No build step and no dependencies, and it makes no network requests.

- Open the live site above, **or**
- Serve the folder locally and open it: `python3 -m http.server` then visit `http://localhost:8000`.
  (The code uses ES modules. Some browsers block those when `index.html` is opened straight from disk as a `file://` URL, and a tiny local server avoids that.)

## Design decisions and tradeoffs

- **Block-level granularity.** A conflict is "two people changed the same block", not "the same characters". This is easy to explain and to review, but two edits to different words of one block still count as a conflict. Character-level merging (OT/CRDTs) would fix that, but it would make the project much bigger.
- **Version numbers, not vector clocks.** Each edit carries the block version the device last saw. With a central shared page this is enough, and the rule fits in one line.
- **Wall-clock times for last writer wins.** This is simple, but in real life device clocks drift. The demo uses a shared fake clock.
- **Tombstones for deletes.** They let an edit vs delete conflict be detected instead of silently dropped, at the cost of keeping deleted blocks around.
- **Ask me holds the sync.** While conflicts are open, Sync is disabled, so the review always refers to a stable page.
- **Full re-render on each change.** This is simple and predictable. A side effect is that focus doesn't carry over between blocks after an edit is committed.
- **Word comparison, not a real diff.** A word is highlighted if the other side doesn't contain it. That's good enough for short blocks.

## What I'd do next

- Merge non-overlapping text changes inside a block (three-way merge against the base text).
- Treat `checked` and `text` as separate fields so ticking a to-do never clashes with a text edit.
- Add a third device and a "sync one device at a time" mode.
- Save the sandbox state in `localStorage` and add unit tests for `merge.js`.

## Built with Claude Code

This project was built with [Claude Code](https://claude.com/claude-code) (AI-assisted). I directed the design, reviewed the code and can walk through every file.

Built by Shams Sikder.
