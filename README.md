# myTodo

A minimal, keyboard-first to-do list for macOS, with a global Quick Note popup, Persian/RTL support and a privacy mode for working in public.

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Platform: macOS 14+](https://img.shields.io/badge/platform-macOS%2014%2B%20(Apple%20silicon)-lightgrey.svg)
![Language: TypeScript](https://img.shields.io/badge/language-TypeScript-3178c6.svg)

## Overview

myTodo is a single-window task list built with React and wrapped in a small native macOS shell written in Swift (AppKit + WKWebView). There is no account, no sync and no network access: tasks are stored in a JSON file on your Mac.

A companion background helper, `myTodoQuickNote`, registers the global shortcut **⌃⌥N**. Press it from any app to open a small note field at the mouse cursor, type a task, press Enter, and it lands at the top of your list.

## Features

- **Fast keyboard entry**: Enter adds a task, Shift+Enter adds a sub-task, Enter on an empty new row turns it into a section divider.
- **Sections and sub-tasks**: group tasks under dividers and indent items as sub-tasks.
- **Drag to reorder**: tasks and section dividers can be dragged by their handle (mouse or keyboard).
- **Done list grouped by date**: completed tasks are hidden behind an "N Done items" toggle and grouped as Today, Yesterday, N days ago, Last week, and so on.
- **Text colors**: 10 colors per task (red, orange, amber, yellow, green, teal, cyan, blue, purple, pink) plus the default. Open the color dot, then scroll or use the arrow keys to choose.
- **Trackpad swipe to delete**: swipe a row horizontally with two fingers to reveal the delete action, or swipe further to delete it.
- **Pull-down note**: a free-form scratch note above the list. Scroll up past the top of the list, click the pill, or press ⌘. to open it.
- **Privacy mode (⌘B)**: task and note text is replaced by grey bars. Hovering or focusing a row reveals it. Switching away from the window locks everything again.
- **Undo / redo**: up to 50 steps for task edits (⌘Z / ⇧⌘Z). Rapid typing in one task is merged into a single undo step.
- **RTL and Persian**: one-click switch between LTR and RTL. In RTL mode the UI labels, dates and digits switch to Persian. The bundled Vazirmatn font is used for all text.
- **Light and dark themes**, synced with the native window appearance.
- **Zoom**: ⌘+ / ⌘- / ⌘0 (70% to 180%).
- **Trackpad haptics** on drag, reorder and completion (on Macs with a Force Touch trackpad).
- **Global Quick Note (⌃⌥N)**: add tasks from anywhere without switching apps. Notes added in the current popup session are listed under the input and can be removed again before you close it.

## How it works

```
┌──────────────────────── myTodo.app ────────────────────────┐
│                                                             │
│  Contents/MacOS/myTodo (Swift, AppKit + WKWebView)          │
│    ├─ serves Resources/web/ (Vite build) via app://mytodo/  │
│    ├─ mirrors localStorage "task-storage" to disk           │
│    ├─ JS bridge: storage, theme, windowDrag, zoom, haptic   │
│    └─ launches the helper below                             │
│                                                             │
│  Contents/MacOS/myTodoQuickNote (Swift, AppKit + Carbon)    │
│    ├─ global hotkey ⌃⌥N → floating panel at the cursor      │
│    └─ new task → writes task-storage.json                   │
│                  + DistributedNotification to main app      │
└─────────────────────────────────────────────────────────────┘
                  ~/Library/Application Support/myTodo/
                    task-storage.json      (current data)
                    task-storage.bak.json  (previous save)
                    window-frame.json      (window position)
```

- **Web UI** (`src/`): React 18 + Zustand. State is persisted with Zustand's `persist` middleware under the `task-storage` localStorage key. Loaded data is validated and sanitized, and unreadable data is kept in a `task-storage-corrupt-backup` key instead of being discarded.
- **Native shell** (`mac/main.swift`): loads the bundled web build through a custom `app://mytodo/` URL scheme and blocks navigation to any other origin. A user script injected at page start restores the saved JSON into localStorage and forwards every write back to Swift, which saves it to `task-storage.json` (mode `0600`) and keeps the previous version as `task-storage.bak.json`. It also provides the app menu, window dragging, native zoom and trackpad haptics.
- **Quick Note helper** (`mac/quicknote.swift`): an accessory (no Dock icon) process started by the main app and stopped when it quits. It registers ⌃⌥N with the Carbon hotkey API, shows a floating panel at the mouse cursor, and on submit both prepends the task to `task-storage.json` and notifies the running app through `DistributedNotificationCenter`, so the task appears immediately.
- The page's Content Security Policy sets `connect-src 'none'`, so the UI cannot make network requests.

## Tech stack

| Layer | Technology |
| --- | --- |
| UI | React 18, TypeScript, Tailwind CSS 3, lucide-react icons, clsx |
| State | Zustand 4 (with `persist`) |
| Drag and drop | @dnd-kit/core, @dnd-kit/sortable |
| Build | Vite 5, PostCSS, Autoprefixer |
| Native shell | Swift, AppKit, WebKit (WKWebView), Carbon (global hotkey) |
| Font | Vazirmatn (variable, `public/fonts/Vazirmatn-VF.woff2`) |

## Requirements

- macOS 14 (Sonoma) or later on **Apple silicon**. The build script compiles for `arm64-apple-macosx14.0`.
- Xcode or the Xcode Command Line Tools (`swiftc`, `swift`, `codesign`, `sips`).
- Node.js and npm.

## Getting started

### Build the macOS app

```bash
git clone https://github.com/helloalihaji/myTodo.git
cd myTodo
./build_mac_app.sh
open myTodo.app
```

`build_mac_app.sh` does the following:

1. `npm install` and `npm run build` (type-check + Vite build into `dist/`).
2. Quits any running `myTodo` / `myTodoQuickNote` processes.
3. Creates `myTodo.app`, copies `dist/` into `Contents/Resources/web/` and `mac/Info.plist` into the bundle.
4. Compiles `mac/main.swift` → `myTodo` and `mac/quicknote.swift` → `myTodoQuickNote`.
5. Draws the app icon (`mac/make_icon.swift`), resizes it with `sips` and packs it into `AppIcon.icns` (`mac/make_icns.swift`).
6. Ad-hoc signs the bundle (`codesign --sign -`).

To install, move `myTodo.app` into `/Applications`. Because the app is only ad-hoc signed, macOS may ask you to confirm the first launch (right-click the app → Open).

### Run the web UI in a browser

```bash
npm install
npm run dev
```

This starts the Vite dev server. In a browser the app runs fully, but data stays in that browser's localStorage, and the native features (haptics, file storage, window dragging, Quick Note) are not available.

## Usage

### In a task row

| Key | Action |
| --- | --- |
| Enter | New task below |
| Shift+Enter | New sub-task below |
| Enter on an empty new row | Turn it into a section divider and start a new task |
| Enter on an empty sub-task | Turn it back into a normal task |
| Backspace on an empty row | Delete the row |
| ⌘Backspace | Delete the row (with animation) |
| ↑ / ↓ | Move to previous / next task |
| Esc | Leave the row (and re-lock privacy mode) |

### Global shortcuts (inside the app)

| Shortcut | Action |
| --- | --- |
| ⌘Z / ⇧⌘Z | Undo / redo |
| ⌘B | Toggle privacy mode |
| ⌘. | Open / close the pull-down note |
| ⌘+ / ⌘- / ⌘0 | Zoom in / out / actual size |
| ⌃⌥N | Quick Note at cursor (also in the app menu) |

Shortcuts use physical key codes, so they work with a Persian keyboard layout as well.

### Quick Note popup

| Key | Action |
| --- | --- |
| ⌃⌥N | Open the popup at the mouse cursor (from any app) |
| Enter | Add the note as a task and keep the popup open for the next one |
| Shift+Enter | New line inside the note |
| Esc | Close the popup and return to the previous app |

The popup follows the app's current LTR/RTL setting.

### Footer buttons

At the bottom of the window: the done-items toggle, LTR/RTL switch, privacy mode, and light/dark theme.

## Data and privacy

- All data stays on your Mac in `~/Library/Application Support/myTodo/` (folder `0700`, files `0600`). Nothing is sent over the network.
- To back up or move your tasks, copy `task-storage.json`. To reset the app, quit it and delete that folder.
- Privacy mode only hides text visually on screen. It does not encrypt the stored data.

## Project structure

```
myTodo/
├── build_mac_app.sh          # builds myTodo.app
├── FONT-LICENSE              # SIL OFL 1.1 for the bundled Vazirmatn font
├── index.html                # Vite entry (with CSP)
├── mac/
│   ├── main.swift            # native window, WKWebView, storage bridge, menu, haptics
│   ├── quicknote.swift       # global ⌃⌥N Quick Note helper
│   ├── make_icon.swift       # draws the 1024px app icon
│   ├── make_icns.swift       # packs the iconset into AppIcon.icns
│   └── Info.plist
├── public/fonts/             # Vazirmatn variable font
└── src/
    ├── App.tsx               # layout, global shortcuts, drag and drop
    ├── store.ts              # Zustand store, persistence, undo/redo
    ├── types.ts
    ├── components/           # TaskItem, TaskGroup, SectionDividerItem,
    │                         # TopNoteDrawer, ColorPickerPopover, VaporizeText
    ├── hooks/                # useSwipeToDelete, useTopNoteGesture
    ├── constants/rowColors.ts
    └── utils/                # dates, haptics, native bridge, gesture coordination
```

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run typecheck` | TypeScript check for app and Node configs |
| `npm run build` | Type-check, then production build into `dist/` |
| `./build_mac_app.sh` | Full macOS app build into `myTodo.app` |

There is no automated test suite yet.

## Troubleshooting

- **⌃⌥N does nothing**: the shortcut is registered by `myTodoQuickNote`, which only runs while myTodo is open. Make sure the app is running and no other app has claimed ⌃⌥N.
- **Build fails on an Intel Mac**: the script targets `arm64`. Change `-target arm64-apple-macosx14.0` in `build_mac_app.sh` to `x86_64-apple-macosx14.0` to build for Intel.
- **No haptic feedback**: haptics need a Force Touch trackpad and use a private macOS framework, so they may not work on every Mac or macOS version.

## License

MIT — see [LICENSE](LICENSE).

The bundled **Vazirmatn** font (© The Vazirmatn Project Authors) is a separate work licensed under the SIL Open Font License, Version 1.1 — see [FONT-LICENSE](FONT-LICENSE).
