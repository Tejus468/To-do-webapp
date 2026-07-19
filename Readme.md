# TaskFlow

A clean, productivity-focused task dashboard built with **vanilla HTML, CSS, and JavaScript** — no frameworks, no build step. Inspired by tools like Notion, Linear, and Todoist.

Open `index.html` in any modern browser and everything works. All data lives in your browser via **LocalStorage**, so your tasks, categories, theme, and streak persist between visits.

## Run it

```
taskflow/
├── index.html
├── css/styles.css
└── js/app.js
```

Just double-click `index.html` (or serve the folder with any static server). No installation required.

## Features

**Task management** — add, edit, delete, and complete tasks. Each task supports a title, description, category, priority, due date, and due time. Double-click a task to edit it.

**Priorities** — High (red), Medium (orange), Low (green), shown as a colored rail and tag. Filter the list down to a single priority from the sidebar.

**Categories** — five built-ins (Personal, Study, Internship, Projects, Health) plus your own custom categories. Click a category to filter by it.

**Search** — instant, as-you-type filtering across titles, descriptions, and categories.

**Smart views** — All, Today, Pending, Completed, Overdue, and High priority. Counts update live in the sidebar.

**Dashboard** — six stat cards (total, completed, pending, due today, overdue, completion rate), a circular completion ring, and a blended productivity score.

**Drag & drop** — reorder tasks by dragging; the order is saved.

**Streak & celebration** — a daily completion streak, plus confetti when every task is done.

**Dark mode** — light and dark themes, remembered across sessions. Respects your system preference on first load.

**Toasts** — quiet confirmations for adding, updating, completing, and deleting.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Ctrl` / `⌘` + `F` | Focus search |
| `N` | New task |
| `Enter` | Save (inside the task dialog) |
| `Esc` | Close dialog / clear selection |
| `Delete` | Delete the selected task (click a task to select it) |

## Notes on the code

The JavaScript is organized into clearly labeled sections — store, state, derived data, rendering, CRUD, modals, filters, drag-and-drop, toasts, theme, and keyboard — using event delegation and a single render pass so state and UI stay in sync. There are no external dependencies.