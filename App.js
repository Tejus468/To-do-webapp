/* ============================================================
   TaskFlow — app.js
   Vanilla JS productivity dashboard. No frameworks.
   Sections:
     1. Constants & helpers
     2. Store (LocalStorage persistence)
     3. State
     4. Derived data (stats, filtering, streak, score)
     5. Rendering
     6. Task CRUD
     7. Modals
     8. Filters & search
     9. Drag & drop
    10. Toasts & confetti
    11. Theme
    12. Keyboard shortcuts
    13. Boot
   ============================================================ */
(() => {
  "use strict";

  /* ---------- 1. Constants & helpers ---------- */
  const KEYS = {
    tasks: "taskflow.tasks",
    categories: "taskflow.categories",
    theme: "taskflow.theme",
    streak: "taskflow.streak",
  };

  const DEFAULT_CATEGORIES = ["Personal", "Study", "Internship", "Projects", "Health"];
  const CATEGORY_COLORS = ["#10b981", "#6366f1", "#f59e0b", "#06b6d4", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"];
  const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  const todayKey = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  function dueDateTime(task) {
    if (!task.dueDate) return null;
    const t = task.dueTime || "23:59";
    return new Date(`${task.dueDate}T${t}`);
  }
  const isToday = (task) => task.dueDate === todayKey();
  function isOverdue(task) {
    const d = dueDateTime(task);
    return !!d && !task.completed && d < new Date();
  }

  function formatDue(task) {
    if (!task.dueDate) return null;
    const d = dueDateTime(task);
    const now = new Date();
    const days = Math.round((new Date(task.dueDate) - new Date(todayKey())) / 86400000);
    let label;
    if (days === 0) label = "Today";
    else if (days === 1) label = "Tomorrow";
    else if (days === -1) label = "Yesterday";
    else label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    if (task.dueTime) {
      const [h, m] = task.dueTime.split(":");
      const hr = ((+h % 12) || 12), ap = +h < 12 ? "AM" : "PM";
      label += ` · ${hr}:${m} ${ap}`;
    }
    return label;
  }

  function relativeTime(ts) {
    const diff = Date.now() - ts, m = 60000, h = 3600000, day = 86400000;
    if (diff < m) return "just now";
    if (diff < h) return `${Math.floor(diff / m)}m ago`;
    if (diff < day) return `${Math.floor(diff / h)}h ago`;
    if (diff < day * 7) return `${Math.floor(diff / day)}d ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  /* ---------- 2. Store ---------- */
  const Store = {
    read(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    write(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
    },
  };

  /* ---------- 3. State ---------- */
  const state = {
    tasks: Store.read(KEYS.tasks, []),
    categories: Store.read(KEYS.categories, [...DEFAULT_CATEGORIES]),
    theme: Store.read(KEYS.theme, null),
    streak: Store.read(KEYS.streak, { count: 0, lastDate: null }),
    filter: { type: "all", category: null, priority: null, search: "" },
    selectedId: null,
    drag: { id: null, overId: null },
  };

  const persist = {
    tasks: () => Store.write(KEYS.tasks, state.tasks),
    categories: () => Store.write(KEYS.categories, state.categories),
    theme: () => Store.write(KEYS.theme, state.theme),
    streak: () => Store.write(KEYS.streak, state.streak),
  };

  /* ---------- 4. Derived data ---------- */
  function computeStats() {
    const total = state.tasks.length;
    const completed = state.tasks.filter((t) => t.completed).length;
    const pending = total - completed;
    const today = state.tasks.filter((t) => isToday(t) && !t.completed).length;
    const overdue = state.tasks.filter(isOverdue).length;
    const rate = total ? Math.round((completed / total) * 100) : 0;
    return { total, completed, pending, today, overdue, rate };
  }

  // Productivity score: blends completion rate, overdue penalty, and streak bonus (0–100).
  function productivityScore(stats) {
    if (!stats.total) return 0;
    const base = stats.rate * 0.75;
    const overduePenalty = Math.min(20, stats.overdue * 5);
    const streakBonus = Math.min(15, state.streak.count * 1.5);
    const activityBonus = Math.min(10, stats.completed * 0.5);
    return Math.max(0, Math.min(100, Math.round(base - overduePenalty + streakBonus + activityBonus)));
  }

  function filteredTasks() {
    const { type, category, priority, search } = state.filter;
    const q = search.trim().toLowerCase();

    let list = state.tasks.filter((t) => {
      // view filter
      if (type === "completed" && !t.completed) return false;
      if (type === "pending" && t.completed) return false;
      if (type === "today" && !isToday(t)) return false;
      if (type === "overdue" && !isOverdue(t)) return false;
      if (type === "high" && t.priority !== "high") return false;
      // category & priority refiners
      if (category && t.category !== category) return false;
      if (priority && t.priority !== priority) return false;
      // search
      if (q) {
        const hay = `${t.title} ${t.description || ""} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Manual order preserved via array position; pending before completed for "all".
    if (type === "all" && !q) {
      list = [...list].sort((a, b) => Number(a.completed) - Number(b.completed));
    }
    return list;
  }

  function recentlyCompleted() {
    return state.tasks
      .filter((t) => t.completed && t.completedAt)
      .sort((a, b) => b.completedAt - a.completedAt)
      .slice(0, 5);
  }

  function updateStreak() {
    const tk = todayKey();
    const completedToday = state.tasks.some((t) => t.completed && t.completedAt && todayKey(new Date(t.completedAt)) === tk);
    const s = state.streak;
    if (completedToday) {
      if (s.lastDate === tk) return;            // already counted today
      const yesterday = todayKey(new Date(Date.now() - 86400000));
      s.count = s.lastDate === yesterday ? s.count + 1 : 1;
      s.lastDate = tk;
      persist.streak();
    } else if (s.lastDate) {
      // break streak if a full day was skipped with nothing completed
      const yesterday = todayKey(new Date(Date.now() - 86400000));
      if (s.lastDate !== tk && s.lastDate !== yesterday) {
        s.count = 0; s.lastDate = null; persist.streak();
      }
    }
  }

  /* ---------- 5. Rendering ---------- */
  const el = {
    taskList: $("#taskList"),
    emptyState: $("#emptyState"),
    emptyText: $("#emptyText"),
    listTitle: $("#listTitle"),
    filterHint: $("#activeFilterHint"),
    categoryList: $("#categoryList"),
    categorySelect: $("#categorySelect"),
    recentSection: $("#recentSection"),
    recentList: $("#recentList"),
    recentCount: $("#recentCount"),
    greeting: $("#greeting"),
    heroSub: $("#heroSub"),
  };

  const VIEW_TITLES = {
    all: "All tasks", today: "Due today", pending: "Pending",
    completed: "Completed", overdue: "Overdue", high: "High priority",
  };

  function checkSvg() {
    return `<svg viewBox="0 0 24 24" width="13" height="13" fill="none"><path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function render() {
    updateStreak();
    renderStats();
    renderSidebarCounts();
    renderCategories();
    renderCategorySelect();
    renderTasks();
    renderRecent();
    renderGreeting();
  }

  function animateNumber(node, to, suffix = "") {
    const from = parseInt(node.dataset.cur || "0", 10);
    if (from === to) { node.textContent = to + suffix; return; }
    const steps = 18; let i = 0;
    const inc = (to - from) / steps;
    clearInterval(node._t);
    node._t = setInterval(() => {
      i++;
      const v = Math.round(from + inc * i);
      node.textContent = (i >= steps ? to : v) + suffix;
      if (i >= steps) { clearInterval(node._t); node.dataset.cur = to; }
    }, 18);
  }

  function renderStats() {
    const s = computeStats();
    $('[data-stat="total"]').textContent = s.total;       $('[data-stat="total"]').dataset.cur = s.total;
    $('[data-stat="completed"]').textContent = s.completed;
    $('[data-stat="pending"]').textContent = s.pending;
    $('[data-stat="today"]').textContent = s.today;
    $('[data-stat="overdue"]').textContent = s.overdue;
    $('[data-stat="rate"]').textContent = s.rate + "%";
    $("#rateBar").style.width = s.rate + "%";

    // ring
    const C = 2 * Math.PI * 52; // 326.7
    $("#ringProgress").style.strokeDashoffset = String(C - (s.rate / 100) * C);
    $("#ringPct").textContent = s.rate + "%";

    // score
    const score = productivityScore(s);
    animateNumber($("#prodScore"), score);

    // streak
    $("#streakCount").textContent = state.streak.count;
  }

  function renderSidebarCounts() {
    const counts = {
      all: state.tasks.length,
      today: state.tasks.filter((t) => isToday(t) && !t.completed).length,
      pending: state.tasks.filter((t) => !t.completed).length,
      completed: state.tasks.filter((t) => t.completed).length,
      overdue: state.tasks.filter(isOverdue).length,
      high: state.tasks.filter((t) => t.priority === "high" && !t.completed).length,
    };
    $$("[data-count]").forEach((n) => { n.textContent = counts[n.dataset.count] ?? 0; });
  }

  function renderCategories() {
    el.categoryList.innerHTML = state.categories.map((cat, i) => {
      const color = CATEGORY_COLORS[i % CATEGORY_COLORS.length];
      const count = state.tasks.filter((t) => t.category === cat && !t.completed).length;
      const active = state.filter.category === cat ? " is-active" : "";
      return `<li><button class="nav__item${active}" data-category="${escapeAttr(cat)}">
        <span class="cat-dot" style="background:${color}"></span>${escapeHtml(cat)}
        <span class="nav__count">${count}</span></button></li>`;
    }).join("");
  }

  function renderCategorySelect() {
    el.categorySelect.innerHTML = state.categories
      .map((c) => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join("");
  }

  function renderGreeting() {
    const h = new Date().getHours();
    const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
    el.greeting.textContent = part;
    const s = computeStats();
    el.heroSub.textContent = s.total === 0
      ? "A clean slate. Add a task to begin."
      : s.pending === 0
        ? "Everything's done. Beautiful work."
        : `You have ${s.pending} task${s.pending > 1 ? "s" : ""} to go${s.today ? `, ${s.today} due today` : ""}.`;
  }

  function renderTasks() {
    const list = filteredTasks();
    el.listTitle.textContent = state.filter.category || VIEW_TITLES[state.filter.type] || "Tasks";

    const hints = [];
    if (state.filter.priority) hints.push(`${state.filter.priority} priority`);
    if (state.filter.search) hints.push(`“${state.filter.search}”`);
    el.filterHint.textContent = list.length ? `${list.length} task${list.length > 1 ? "s" : ""}${hints.length ? " · " + hints.join(" · ") : ""}` : "";

    if (!list.length) {
      el.taskList.innerHTML = "";
      el.emptyState.hidden = false;
      el.emptyText.textContent = state.tasks.length
        ? "No tasks match this view. Try a different filter or clear your search."
        : "Add your first task and start building momentum.";
    } else {
      el.emptyState.hidden = true;
      el.taskList.innerHTML = list.map(taskMarkup).join("");
    }
  }

  function taskMarkup(t) {
    const overdue = isOverdue(t), today = isToday(t) && !t.completed;
    const due = formatDue(t);
    const dueClass = overdue ? " is-overdue" : today ? " is-today" : "";
    const selected = state.selectedId === t.id ? " is-selected" : "";
    const catColor = CATEGORY_COLORS[state.categories.indexOf(t.category) % CATEGORY_COLORS.length] || "#8a929d";

    return `
    <li class="task task--${t.priority}${t.completed ? " is-done" : ""}${selected}" data-id="${t.id}" draggable="true">
      <button class="task__check" data-action="toggle" aria-label="Mark complete">${checkSvg()}</button>
      <div class="task__body">
        <div class="task__top"><span class="task__title">${escapeHtml(t.title)}</span></div>
        ${t.description ? `<p class="task__desc">${escapeHtml(t.description)}</p>` : ""}
        <div class="task__meta">
          <span class="tag"><span class="cat-dot" style="background:${catColor}"></span>${escapeHtml(t.category)}</span>
          <span class="tag tag--prio ${t.priority}"><span class="dot dot--${t.priority}"></span>${t.priority}</span>
          ${due ? `<span class="tag tag--due${dueClass}">📅 ${due}</span>` : ""}
        </div>
      </div>
      <div class="task__actions">
        <button class="task__act" data-action="edit" aria-label="Edit task" title="Edit">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 00-3-3L5 17v3z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
        </button>
        <button class="task__act task__act--del" data-action="delete" aria-label="Delete task" title="Delete">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 7h14M10 7V5h4v2M6 7l1 13h10l1-13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      <span class="task__grip" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>
      </span>
    </li>`;
  }

  function renderRecent() {
    const list = recentlyCompleted();
    if (!list.length) { el.recentSection.hidden = true; return; }
    el.recentSection.hidden = false;
    el.recentCount.textContent = list.length;
    el.recentList.innerHTML = list.map((t) => `
      <li class="recent__item">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none"><circle cx="12" cy="12" r="10" fill="currentColor" opacity=".12"/><path d="M8 12.5l2.5 2.5L16 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="recent__item-title">${escapeHtml(t.title)}</span>
        <span class="recent__time">${relativeTime(t.completedAt)}</span>
      </li>`).join("");
  }

  function escapeHtml(s = "") {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  const escapeAttr = escapeHtml;

  /* ---------- 6. Task CRUD ---------- */
  function addTask(data) {
    const task = {
      id: uid(),
      title: data.title.trim(),
      description: data.description.trim(),
      category: data.category,
      priority: data.priority,
      dueDate: data.dueDate || null,
      dueTime: data.dueTime || null,
      completed: false,
      createdAt: Date.now(),
      completedAt: null,
    };
    state.tasks.unshift(task);
    persist.tasks();
    render();
    toast("added", "Task added", task.title);
  }

  function updateTask(id, data) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    Object.assign(t, {
      title: data.title.trim(),
      description: data.description.trim(),
      category: data.category,
      priority: data.priority,
      dueDate: data.dueDate || null,
      dueTime: data.dueTime || null,
    });
    persist.tasks();
    render();
    toast("updated", "Task updated", t.title);
  }

  function toggleTask(id) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    t.completed = !t.completed;
    t.completedAt = t.completed ? Date.now() : null;
    persist.tasks();

    const node = $(`.task[data-id="${id}"]`);
    if (t.completed && node) node.classList.add("completing");

    render();
    if (t.completed) {
      toast("completed", "Task completed", t.title);
      maybeCelebrate();
    }
  }

  function deleteTask(id) {
    const idx = state.tasks.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const [removed] = state.tasks.splice(idx, 1);
    if (state.selectedId === id) state.selectedId = null;
    persist.tasks();
    render();
    toast("deleted", "Task deleted", removed.title);
  }

  /* ---------- 7. Modals ---------- */
  const taskModal = $("#taskModal");
  const categoryModal = $("#categoryModal");
  let editingId = null;
  let formPriority = "medium";

  function openTaskModal(task = null) {
    editingId = task ? task.id : null;
    $("#modalTitle").textContent = task ? "Edit task" : "New task";
    $("#saveTaskBtn").textContent = task ? "Save changes" : "Save task";
    $("#taskId").value = task ? task.id : "";
    $("#titleInput").value = task ? task.title : "";
    $("#descInput").value = task ? task.description : "";
    renderCategorySelect();
    $("#categorySelect").value = task ? task.category : (state.filter.category || state.categories[0]);
    $("#dateInput").value = task ? (task.dueDate || "") : (state.filter.type === "today" ? todayKey() : "");
    $("#timeInput").value = task ? (task.dueTime || "") : "";
    setFormPriority(task ? task.priority : "medium");

    taskModal.hidden = false;
    requestAnimationFrame(() => $("#titleInput").focus());
  }

  function setFormPriority(p) {
    formPriority = p;
    $$("#prioritySeg .seg__btn").forEach((b) => {
      const on = b.dataset.prio === p;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", String(on));
    });
  }

  function closeModals() {
    taskModal.hidden = true;
    categoryModal.hidden = true;
    editingId = null;
  }

  function submitTaskForm(e) {
    e.preventDefault();
    const title = $("#titleInput").value.trim();
    if (!title) { $("#titleInput").focus(); return; }
    const data = {
      title,
      description: $("#descInput").value,
      category: $("#categorySelect").value,
      priority: formPriority,
      dueDate: $("#dateInput").value,
      dueTime: $("#timeInput").value,
    };
    if (editingId) updateTask(editingId, data);
    else addTask(data);
    closeModals();
  }

  function openCategoryModal() {
    categoryModal.hidden = false;
    requestAnimationFrame(() => { $("#categoryInput").value = ""; $("#categoryInput").focus(); });
  }

  function submitCategoryForm(e) {
    e.preventDefault();
    const name = $("#categoryInput").value.trim();
    if (!name) return;
    if (state.categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      toast("updated", "Category exists", `“${name}” is already in your list`);
      categoryModal.hidden = true;
      return;
    }
    state.categories.push(name);
    persist.categories();
    render();
    toast("added", "Category added", name);
    categoryModal.hidden = true;
  }

  /* ---------- 8. Filters & search ---------- */
  function setView(type) {
    state.filter.type = type;
    state.filter.category = null;
    $$("#smartFilters .nav__item").forEach((b) => b.classList.toggle("is-active", b.dataset.filter === type));
    renderCategories();
    renderTasks();
    closeSidebarMobile();
  }

  function setCategory(cat) {
    const same = state.filter.category === cat;
    state.filter.category = same ? null : cat;
    if (!same) {
      state.filter.type = "all";
      $$("#smartFilters .nav__item").forEach((b) => b.classList.toggle("is-active", b.dataset.filter === "all"));
    }
    renderCategories();
    renderTasks();
    closeSidebarMobile();
  }

  function setPriority(p) {
    state.filter.priority = state.filter.priority === p ? null : p;
    $$("#priorityFilters .chip").forEach((c) => c.classList.toggle("is-active", c.dataset.priority === state.filter.priority));
    renderTasks();
  }

  function setSearch(q) {
    state.filter.search = q;
    renderTasks();
  }

  /* ---------- 9. Drag & drop ---------- */
  function onDragStart(e) {
    const li = e.target.closest(".task");
    if (!li) return;
    state.drag.id = li.dataset.id;
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", li.dataset.id); } catch {}
  }

  function onDragOver(e) {
    e.preventDefault();
    const li = e.target.closest(".task");
    if (!li || li.dataset.id === state.drag.id) return;
    const rect = li.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    state.drag.overId = li.dataset.id;
    state.drag.after = after;
    $$(".task.drop-target").forEach((n) => n.classList.remove("drop-target"));
    li.classList.add("drop-target");
  }

  function onDrop(e) {
    e.preventDefault();
    const { id, overId, after } = state.drag;
    if (!id || !overId || id === overId) return cleanupDrag();
    // Reorder in the master tasks array so order persists.
    const from = state.tasks.findIndex((t) => t.id === id);
    const [moved] = state.tasks.splice(from, 1);
    let to = state.tasks.findIndex((t) => t.id === overId);
    if (after) to += 1;
    state.tasks.splice(to, 0, moved);
    persist.tasks();
    cleanupDrag();
    renderTasks();
  }

  function cleanupDrag() {
    $$(".task.dragging, .task.drop-target").forEach((n) => n.classList.remove("dragging", "drop-target"));
    state.drag = { id: null, overId: null };
  }

  /* ---------- 10. Toasts & confetti ---------- */
  const toastIcons = {
    added: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    updated: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 00-3-3L5 17v3z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`,
    completed: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    deleted: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M5 7h14M10 7V5h4v2M6 7l1 13h10l1-13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };
  const toastTitles = { added: "Task added", updated: "Saved", completed: "Nice work", deleted: "Removed" };

  function toast(type, title, sub) {
    const box = $("#toasts");
    const node = document.createElement("div");
    node.className = "toast";
    node.innerHTML = `
      <span class="toast__icon toast__icon--${type}">${toastIcons[type]}</span>
      <span class="toast__text">
        <span class="toast__title">${escapeHtml(title)}</span>
        ${sub ? `<span class="toast__sub">${escapeHtml(sub.length > 42 ? sub.slice(0, 42) + "…" : sub)}</span>` : ""}
      </span>`;
    box.appendChild(node);
    setTimeout(() => {
      node.classList.add("out");
      node.addEventListener("animationend", () => node.remove(), { once: true });
    }, 2600);
  }

  function maybeCelebrate() {
    const s = computeStats();
    if (s.total > 0 && s.completed === s.total) {
      confetti();
      setTimeout(() => toast("completed", "All clear! 🎉", "Every task is done."), 250);
    }
  }

  // Lightweight self-contained confetti (canvas).
  function confetti() {
    const canvas = $("#confetti");
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    canvas.style.width = innerWidth + "px"; canvas.style.height = innerHeight + "px";
    ctx.scale(dpr, dpr);

    const colors = ["#10b981", "#34d399", "#6ee7b7", "#f59e0b", "#6366f1", "#ef4444"];
    const N = 140;
    const parts = Array.from({ length: N }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 120,
      y: innerHeight / 3,
      vx: (Math.random() - 0.5) * 11,
      vy: Math.random() * -13 - 4,
      size: Math.random() * 7 + 4,
      color: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      life: 1,
    }));

    let frame = 0;
    (function tick() {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      frame++;
      let alive = false;
      for (const p of parts) {
        p.vy += 0.32;               // gravity
        p.x += p.vx; p.y += p.vy;
        p.rot += p.vr;
        if (frame > 90) p.life -= 0.02;
        if (p.life > 0 && p.y < innerHeight + 40) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
        }
      }
      if (alive) requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, innerWidth, innerHeight);
    })();
  }

  /* ---------- 11. Theme ---------- */
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    persist.theme();
  }

  function initTheme() {
    const saved = state.theme;
    const prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
  }

  /* ---------- 12. Keyboard shortcuts ---------- */
  function onKeydown(e) {
    const inField = /^(input|textarea|select)$/i.test(e.target.tagName);

    // Ctrl/Cmd + F → focus search
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      $("#searchInput").focus();
      $("#searchInput").select();
      return;
    }

    // Esc → close modal / clear selection
    if (e.key === "Escape") {
      if (!taskModal.hidden || !categoryModal.hidden) { closeModals(); return; }
      if (state.selectedId) { state.selectedId = null; renderTasks(); }
      closeSidebarMobile();
      return;
    }

    // Enter inside task modal (not in textarea) → submit
    if (e.key === "Enter" && !taskModal.hidden && e.target.id !== "descInput" && inField) {
      e.preventDefault();
      $("#taskForm").requestSubmit();
      return;
    }

    if (inField) return; // below shortcuts only when not typing

    // Delete / Backspace → delete selected task
    if ((e.key === "Delete" || e.key === "Backspace") && state.selectedId) {
      e.preventDefault();
      deleteTask(state.selectedId);
      return;
    }

    // "n" → new task (handy extra)
    if (e.key.toLowerCase() === "n" && taskModal.hidden) {
      e.preventDefault();
      openTaskModal();
    }
  }

  /* ---------- Mobile sidebar ---------- */
  function openSidebarMobile() { $("#sidebar").classList.add("open"); $("#scrim").hidden = false; }
  function closeSidebarMobile() { $("#sidebar").classList.remove("open"); $("#scrim").hidden = true; }

  /* ---------- 13. Boot / event wiring ---------- */
  function bindEvents() {
    // Smart filters
    $("#smartFilters").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-filter]");
      if (btn) setView(btn.dataset.filter);
    });

    // Category filter
    el.categoryList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-category]");
      if (btn) setCategory(btn.dataset.category);
    });

    // Priority chips
    $("#priorityFilters").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-priority]");
      if (chip) setPriority(chip.dataset.priority);
    });

    // Search (instant)
    $("#searchInput").addEventListener("input", (e) => setSearch(e.target.value));

    // New task buttons
    $("#newTaskBtn").addEventListener("click", () => openTaskModal());
    $("#emptyAddBtn").addEventListener("click", () => openTaskModal());
    $("#addCategoryBtn").addEventListener("click", openCategoryModal);

    // Modal close (scrim + close buttons)
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) closeModals();
    });

    // Forms
    $("#taskForm").addEventListener("submit", submitTaskForm);
    $("#categoryForm").addEventListener("submit", submitCategoryForm);

    // Priority segmented control
    $("#prioritySeg").addEventListener("click", (e) => {
      const btn = e.target.closest(".seg__btn");
      if (btn) setFormPriority(btn.dataset.prio);
    });

    // Task list interactions (event delegation)
    el.taskList.addEventListener("click", (e) => {
      const li = e.target.closest(".task");
      if (!li) return;
      const id = li.dataset.id;
      const action = e.target.closest("[data-action]")?.dataset.action;

      if (action === "toggle") return toggleTask(id);
      if (action === "edit") return openTaskModal(state.tasks.find((t) => t.id === id));
      if (action === "delete") return deleteTask(id);

      // select (for keyboard delete)
      state.selectedId = state.selectedId === id ? null : id;
      renderTasks();
    });

    // Double-click a task to edit
    el.taskList.addEventListener("dblclick", (e) => {
      const li = e.target.closest(".task");
      if (li && !e.target.closest("[data-action]")) openTaskModal(state.tasks.find((t) => t.id === li.dataset.id));
    });

    // Drag & drop
    el.taskList.addEventListener("dragstart", onDragStart);
    el.taskList.addEventListener("dragover", onDragOver);
    el.taskList.addEventListener("drop", onDrop);
    el.taskList.addEventListener("dragend", cleanupDrag);

    // Theme
    $("#themeToggle").addEventListener("click", () => applyTheme(state.theme === "dark" ? "light" : "dark"));

    // Mobile sidebar
    $("#menuBtn").addEventListener("click", openSidebarMobile);
    $("#scrim").addEventListener("click", closeSidebarMobile);

    // Keyboard
    document.addEventListener("keydown", onKeydown);

    // Refresh due/overdue tags every minute so deadlines stay accurate.
    setInterval(() => { renderStats(); renderSidebarCounts(); renderTasks(); }, 60000);
  }

  function seedIfEmpty() {
    if (state.tasks.length) return;
    const t = todayKey();
    const tomorrow = todayKey(new Date(Date.now() + 86400000));
    state.tasks = [
      { id: uid(), title: "Welcome to TaskFlow 👋", description: "Click the circle to complete a task. Drag tasks to reorder them.", category: "Personal", priority: "low", dueDate: t, dueTime: null, completed: false, createdAt: Date.now(), completedAt: null },
      { id: uid(), title: "Submit internship onboarding form", description: "HR portal · takes about 10 minutes.", category: "Internship", priority: "high", dueDate: t, dueTime: "17:00", completed: false, createdAt: Date.now() - 1000, completedAt: null },
      { id: uid(), title: "Review data structures notes", description: "", category: "Study", priority: "medium", dueDate: tomorrow, dueTime: null, completed: false, createdAt: Date.now() - 2000, completedAt: null },
      { id: uid(), title: "30-minute walk", description: "", category: "Health", priority: "low", dueDate: null, dueTime: null, completed: true, createdAt: Date.now() - 90000, completedAt: Date.now() - 60000 },
    ];
    persist.tasks();
  }

  let booted = false;
  function init() {
    if (booted) return;          // guard against double initialization
    booted = true;
    initTheme();
    seedIfEmpty();
    bindEvents();
    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();