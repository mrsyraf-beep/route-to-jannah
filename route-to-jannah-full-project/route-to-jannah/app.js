import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";

import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged,
  updateProfile,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getDatabase,
  ref,
  get,
  set,
  update,
  onValue,
  push
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

import { firebaseConfig, workerConfig } from "./firebase-config.js";

// ==================================================
// 1. INITIAL CONFIGURATION
// ==================================================

const $ = id => document.getElementById(id);
const tg = window.Telegram?.WebApp;

tg?.ready();
tg?.expand();

const iso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

let app, auth, db, user;
let profile = {};
let tasks = [];
let records = {};
let selectedDate = iso();
let monthCursor = new Date();
let currentPage = "home";
let coupleMembers = {};
let partnerRecords = {};
let coupleIdListening = null;
let partnerDailyUid = null;
let partnerDailyUnsub = null;
let unsubs = [];
let authMode = "login";

const defaultTasks = [
  ["Fajr prayer", "Prayer"],
  ["Dhuhr prayer", "Prayer"],
  ["Asr prayer", "Prayer"],
  ["Maghrib prayer", "Prayer"],
  ["Isha prayer", "Prayer"],
  ["Quran — 2 pages", "Quran"],
  ["Morning adhkar", "Dhikr & dua"],
  ["Evening adhkar", "Dhikr & dua"],
  ["Witr prayer", "Prayer"],
  ["Dhuha prayer", "Prayer"],
  ["Tahajjud (when able)", "Prayer"],
  ["Istikharah (when needed)", "Prayer"],
  ["Islamic learning / class", "Learning"],
  ["Daily dua & istighfar", "Dhikr & dua"]
];

const dateLabel = d =>
  new Intl.DateTimeFormat("en-MY", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(d);

const clean = s =>
  String(s ?? "").replace(/[<>&"']/g, c => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

function toast(message) {
  const el = $("toast");
  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  setTimeout(() => el.classList.remove("show"), 2800);
}

function workerReady() {
  return typeof workerConfig?.baseUrl === "string" &&
    workerConfig.baseUrl.startsWith("https://");
}

// ==================================================
// 2. CLOUDFLARE WORKER API
// ==================================================

async function api(path, body = {}) {
  if (!workerReady()) {
    throw Error("Cloudflare Worker URL belum dikonfigurasi.");
  }

  if (!user) throw Error("Please log in first.");

  const token = await user.getIdToken();

  const response = await fetch(
    workerConfig.baseUrl.replace(/\/$/, "") + path,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token
      },
      body: JSON.stringify(body)
    }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw Error(result.error || "Worker request failed.");
  }

  return result;
}

// ==================================================
// 3. AUTHENTICATION
// ==================================================

function msg(message, good = false) {
  const el = $("authMessage");
  if (!el) return;

  el.textContent = message;
  el.style.color = good ? "#477b60" : "#a34a3d";
}

function switchAuth(mode) {
  authMode = mode;

  document.querySelectorAll("[data-auth]").forEach(button => {
    button.classList.toggle("active", button.dataset.auth === mode);
  });

  $("nameField").classList.toggle("hidden", mode !== "register");

  $("authSubmit").textContent =
    mode === "register" ? "Create account" : "Log in";

  $("authPassword").autocomplete =
    mode === "register" ? "new-password" : "current-password";

  msg("");
}

document.querySelectorAll("[data-auth]").forEach(button => {
  button.addEventListener("click", () => {
    switchAuth(button.dataset.auth);
  });
});

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  $("authSubmit").disabled = true;

  try {
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;

    if (authMode === "register") {
      const name = $("authName").value.trim();

      if (!name) throw Error("Please enter your display name.");

      const credential = await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

      await updateProfile(credential.user, {
        displayName: name
      });

      await set(
        ref(db, `users/${credential.user.uid}/profile`),
        {
          displayName: name,
          email,
          createdAt: Date.now()
        }
      );

    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }

    msg("Success.", true);

  } catch (error) {
    msg(friendly(error));

  } finally {
    $("authSubmit").disabled = false;
  }
});

function friendly(error) {
  const messages = {
    "auth/email-already-in-use": "This email is already registered.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/too-many-requests": "Too many attempts. Try again later.",
    "auth/network-request-failed": "Network error. Check your connection."
  };

  return messages[error.code] || error.message || "Something went wrong.";
}

// ==================================================
// 4. USER SESSION
// ==================================================

function clearListeners() {
  unsubs.forEach(unsubscribe => unsubscribe());
  unsubs = [];

  if (partnerDailyUnsub) {
    partnerDailyUnsub();
    partnerDailyUnsub = null;
  }

  coupleMembers = {};
  partnerRecords = {};
  coupleIdListening = null;
  partnerDailyUid = null;
}

async function startUser(currentUser) {
  user = currentUser;
  clearListeners();

  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");

  $("sideName").textContent = currentUser.displayName || "Member";
  $("sideEmail").textContent = currentUser.email || "";

  $("sideAvatar").textContent =
    (currentUser.displayName || "R")[0].toUpperCase();

  $("mobileProfile").textContent =
    (currentUser.displayName || "R")[0].toUpperCase();

  $("greeting").textContent =
    `Assalamualaikum, ${currentUser.displayName || "friend"} 🤍`;

  $("dateLabel").textContent = dateLabel(new Date()).toUpperCase();

  $("telegramPill").textContent =
    tg?.initData ? "Telegram Mini App" : "Web preview";

  $("connectionLabel").textContent = "Firebase connected";
  $("settingsName").value = currentUser.displayName || "";
  $("accountEmail").textContent = currentUser.email || "";

  await loadProfile();
  listenData();
  showPage("home");
}

async function loadProfile() {
  const snapshot = await get(
    ref(db, `users/${user.uid}/profile`)
  );

  profile = snapshot.val() || {
    displayName: user.displayName || "Member"
  };

  const customSnapshot = await get(
    ref(db, `users/${user.uid}/customTasks`)
  );

  const custom = customSnapshot.val() || {};

  tasks = [
    ...defaultTasks.map((task, index) => ({
      id: "d" + index,
      name: task[0],
      category: task[1],
      builtIn: true
    })),

    ...Object.entries(custom).map(([id, task]) => ({
      id,
      ...task,
      builtIn: false
    }))
  ];
}

// ==================================================
// 5. REALTIME LISTENERS
// ==================================================

function listenData() {
  const base = `users/${user.uid}`;

  unsubs.push(
    onValue(ref(db, `${base}/daily`), snapshot => {
      records = snapshot.val() || {};
      renderAll();
    }, error => toast(error.message))
  );

  unsubs.push(
    onValue(ref(db, `${base}/profile`), snapshot => {
      profile = snapshot.val() || profile;
      listenCouple(profile.coupleId || null);
      renderCouple();
    }, error => {
      console.error("Profile listener:", error);
      toast(error.message);
    })
  );

  unsubs.push(
    onValue(ref(db, `${base}/donations`), snapshot => {
      renderDonations(snapshot.val() || {});
    })
  );

  unsubs.push(
    onValue(ref(db, `${base}/reminders`), snapshot => {
      renderReminderRows(snapshot.val() || {});
    })
  );
}

// ==================================================
// 6. DAILY TRACKER
// ==================================================

function dayData(day = selectedDate) {
  return records[day] || {};
}

function doneCount(day = iso()) {
  return tasks.filter(task => dayData(day)[task.id] === true).length;
}

function percent(day = iso()) {
  return tasks.length
    ? Math.round(doneCount(day) / tasks.length * 100)
    : 0;
}

function renderAll() {
  renderStats();
  renderTaskLists();
  renderCalendar();
  renderReports();
  renderCouple();
}

function calcStreak() {
  let streak = 0;
  const date = new Date();

  for (let i = 0; i < 366; i++) {
    if (doneCount(iso(date)) > 0) {
      streak++;
      date.setDate(date.getDate() - 1);
    } else {
      break;
    }
  }

  return streak;
}

function renderStats() {
  const count = doneCount();
  const completion = percent();

  $("statDone").textContent = `${count}/${tasks.length}`;
  $("statPercent").textContent = completion + "%";
  $("trackerCount").textContent = count + " completed";
  $("trackerProgress").style.width = completion + "%";
  $("statStreak").textContent = calcStreak() + " days";

  $("heroSub").textContent = completion === 100
    ? "All activities checked. Alhamdulillah!"
    : `${count} of ${tasks.length} activities completed today.`;
}

function taskRow(task, day = iso()) {
  const label = document.createElement("label");

  label.className =
    "task-row" + (dayData(day)[task.id] ? " done" : "");

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = dayData(day)[task.id] === true;

  checkbox.addEventListener("change", async () => {
    try {
      await set(
        ref(db, `users/${user.uid}/daily/${day}/${task.id}`),
        checkbox.checked
      );

      toast("Progress saved");

    } catch (error) {
      checkbox.checked = !checkbox.checked;
      toast("Could not save: " + error.message);
    }
  });

  const span = document.createElement("span");
  span.textContent = task.name;

  label.append(checkbox, span);
  return label;
}

function renderTaskLists() {
  const home = $("homeTasks");
  const full = $("fullTasks");

  home.innerHTML = "";
  full.innerHTML = "";

  tasks.slice(0, 5).forEach(task => home.append(taskRow(task)));
  tasks.forEach(task => full.append(taskRow(task)));

  $("trackerDate").textContent =
    dateLabel(new Date(selectedDate + "T12:00:00"));
}

// ==================================================
// 7. NAVIGATION
// ==================================================

function showPage(page) {
  currentPage = page;

  document.querySelectorAll(".page").forEach(element => {
    element.classList.toggle(
      "active",
      element.id === "page-" + page
    );
  });

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  if (page === "calendar") renderCalendar();
  if (page === "progress") renderReports();
  if (page === "couple") renderCouple();
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-goto]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.goto));
});

$("menuToggle").addEventListener("click", () => {
  document.querySelector(".sidebar")?.classList.toggle("mobile-open");
});

$("logoutBtn").addEventListener("click", () => signOut(auth));
$("settingsLogout").addEventListener("click", () => signOut(auth));
$("mobileProfile").addEventListener("click", () => showPage("settings"));

$("refreshBtn").addEventListener("click", () => {
  renderAll();
  toast("Updated");
});

// ==================================================
// 8. CUSTOM TASKS
// ==================================================

$("addTaskBtn").addEventListener("click", () => {
  $("taskDialog").showModal();
});

$("taskForm").addEventListener("submit", async event => {
  if (event.submitter?.value === "cancel") return;

  event.preventDefault();

  const name = $("newTaskName").value.trim();
  if (!name) return;

  try {
    await push(ref(db, `users/${user.uid}/customTasks`), {
      name,
      category: $("newTaskCategory").value,
      createdAt: Date.now()
    });

    await loadProfile();
    renderAll();

    $("taskDialog").close();
    $("newTaskName").value = "";

    toast("Activity added");

  } catch (error) {
    toast(error.message);
  }
});

// ==================================================
// 9. CALENDAR & HISTORY
// ==================================================

function renderCalendar() {
  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();

  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);

  $("monthTitle").textContent = first.toLocaleDateString("en", {
    month: "long",
    year: "numeric"
  });

  const grid = $("calendarGrid");
  grid.innerHTML = "";

  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].forEach(day => {
    const cell = document.createElement("div");
    cell.className = "calendar-cell head";
    cell.textContent = day;
    grid.append(cell);
  });

  for (let i = 0; i < first.getDay(); i++) {
    grid.append(document.createElement("div"));
  }

  for (let day = 1; day <= last.getDate(); day++) {
    const key = iso(new Date(year, month, day));
    const cell = document.createElement("button");

    cell.className =
      "calendar-cell" +
      (key === iso() ? " today" : "") +
      (key === selectedDate ? " selected" : "") +
      (doneCount(key) > 0 ? " has-record" : "");

    cell.textContent = day;

    cell.addEventListener("click", () => {
      selectedDate = key;
      renderCalendar();

      const completed = tasks
        .filter(task => dayData(key)[task.id])
        .map(task => task.name);

      $("selectedDay").textContent =
        `${dateLabel(new Date(key + "T12:00:00"))}: ${
          completed.join(", ") || "No completed activities recorded."
        }`;
    });

    grid.append(cell);
  }
}

$("prevMonth").addEventListener("click", () => {
  monthCursor.setMonth(monthCursor.getMonth() - 1);
  renderCalendar();
});

$("nextMonth").addEventListener("click", () => {
  monthCursor.setMonth(monthCursor.getMonth() + 1);
  renderCalendar();
});

// ==================================================
// 10. PROGRESS & REPORTS
// ==================================================

function renderReports() {
  const now = new Date();

  const prefix = iso(
    new Date(now.getFullYear(), now.getMonth(), 1)
  ).slice(0, 7);

  const days = Object.keys(records).filter(key =>
    key.startsWith(prefix)
  );

  const average = days.length
    ? Math.round(
        days.reduce((sum, key) => sum + percent(key), 0) / days.length
      )
    : 0;

  $("monthPercent").textContent = average + "%";

  $("activeDays").textContent =
    days.filter(key => doneCount(key) > 0).length;

  $("bestDay").textContent = days.length
    ? Math.max(...days.map(key => doneCount(key))) + "/" + tasks.length
    : "—";

  const bars = $("weeklyBars");
  bars.innerHTML = "";

  for (let i = 6; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);

    const completion = percent(iso(date));
    const column = document.createElement("div");
    column.className = "bar-col";

    const bar = document.createElement("div");
    bar.className = "bar";
    bar.style.height = Math.max(3, completion * 1.05) + "px";

    const value = document.createElement("b");
    value.textContent = completion + "%";

    const label = document.createElement("small");
    label.textContent = date.toLocaleDateString("en", {
      weekday: "short"
    });

    column.append(value, bar, label);
    bars.append(column);
  }
}

// ==================================================
// 11. COUPLE CONNECTION
// ==================================================

async function createInvitation() {
  try {
    const result = await api("/api/pair/create", {});

    $("inviteResult").classList.remove("hidden");

    $("inviteResult").innerHTML = `
      <div class="fine-print">SHARE THIS ONE-TIME CODE WITH YOUR PARTNER</div>
      <div class="invite-code">${clean(result.code)}</div>
      <div class="fine-print">Expires in 24 hours</div>
      <button class="secondary" id="copyInvite">Copy code</button>
    `;

    $("copyInvite").onclick = () => {
      navigator.clipboard.writeText(result.code)
        .then(() => toast("Code copied"))
        .catch(() => toast("Unable to copy code"));
    };

    toast("Invitation created");

  } catch (error) {
    toast(error.message);
  }
}

$("createInvite").addEventListener("click", createInvitation);

$("joinInvite").addEventListener("click", async () => {
  const code = $("inviteInput").value.trim().toUpperCase();

  if (!code) return toast("Enter an invitation code");

  try {
    await api("/api/pair/join", { code });
    toast("Partner connected!");
    $("inviteInput").value = "";

  } catch (error) {
    toast(error.message);
  }
});

// ==================================================
// 12. SHARED JOURNEY DASHBOARD STYLES
// ==================================================

function installCoupleDashboardStyles() {
  if ($("coupleDashboardStyles")) return;

  const style = document.createElement("style");
  style.id = "coupleDashboardStyles";

  style.textContent = `
    .journey-dashboard {
      display: grid;
      gap: 20px;
      margin-top: 22px;
    }

    .journey-member-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }

    .journey-member-card {
      background: #fbf8f6;
      border: 1px solid #eee5e1;
      border-radius: 17px;
      padding: 21px;
      min-width: 0;
    }

    .journey-member-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .journey-member-name {
      color: #45202d;
      font-weight: 750;
      font-size: 14px;
    }

    .journey-member-label {
      color: #9b7b80;
      font-size: 11px;
      margin-top: 5px;
    }

    .journey-percent {
      color: #542438;
      font-size: 27px;
      font-weight: 800;
      white-space: nowrap;
    }

    .journey-progress-track {
      height: 9px;
      background: #eadfe1;
      border-radius: 99px;
      overflow: hidden;
      margin: 15px 0 10px;
    }

    .journey-progress-fill {
      height: 100%;
      background: linear-gradient(90deg, #762f4a, #c18b65);
      border-radius: 99px;
      transition: width .4s ease;
    }

    .journey-member-meta {
      color: #927f7e;
      font-size: 12px;
    }

    .journey-section {
      border: 1px solid #eee5e1;
      background: white;
      border-radius: 17px;
      padding: 20px;
    }

    .journey-section-title {
      color: #45202d;
      font-weight: 750;
      font-size: 15px;
      margin-bottom: 5px;
    }

    .journey-section-subtitle {
      color: #9b8c89;
      font-size: 12px;
      margin-bottom: 17px;
    }

    .journey-stats-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }

    .journey-stat {
      background: #fbf8f6;
      border-radius: 13px;
      padding: 16px;
    }

    .journey-stat strong {
      display: block;
      font-size: 23px;
      color: #542438;
      margin-bottom: 5px;
    }

    .journey-stat span {
      color: #998783;
      font-size: 11px;
      line-height: 1.4;
    }

    .journey-activity-list {
      display: grid;
      gap: 9px;
    }

    .journey-activity {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 12px;
      border-radius: 11px;
      background: #fbf8f6;
      font-size: 12px;
    }

    .journey-activity-name {
      color: #543b40;
      font-weight: 600;
    }

    .journey-activity-status {
      color: #65866c;
      font-weight: 700;
      white-space: nowrap;
    }

    .journey-activity-status.pending {
      color: #b28b63;
    }

    .journey-week-grid {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 8px;
    }

    .journey-week-day {
      text-align: center;
      background: #fbf8f6;
      padding: 12px 4px;
      border-radius: 11px;
    }

    .journey-week-day strong {
      display: block;
      color: #542438;
      font-size: 14px;
      margin: 7px 0;
    }

    .journey-week-day span {
      color: #998783;
      font-size: 10px;
    }

    .journey-week-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #e6dadd;
      display: inline-block;
    }

    .journey-week-dot.active {
      background: #789879;
    }

    @media (max-width: 650px) {
      .journey-member-grid {
        grid-template-columns: 1fr;
      }

      .journey-stats-grid {
        grid-template-columns: 1fr;
      }

      .journey-week-grid {
        gap: 4px;
      }

      .journey-member-card,
      .journey-section {
        padding: 15px;
      }
    }
  `;

  document.head.appendChild(style);
}

// ==================================================
// 13. COUPLE REALTIME LISTENERS
// ==================================================

function listenCouple(coupleId) {
  if (coupleIdListening === coupleId) return;

  if (partnerDailyUnsub) {
    partnerDailyUnsub();
    partnerDailyUnsub = null;
  }

  coupleMembers = {};
  partnerRecords = {};
  partnerDailyUid = null;
  coupleIdListening = coupleId;

  if (!coupleId) {
    renderCouple();
    return;
  }

  const unsubscribe = onValue(
    ref(db, `couples/${coupleId}/members`),

    snapshot => {
      coupleMembers = snapshot.val() || {};

      const nextPartnerUid = Object.keys(coupleMembers)
        .find(uid => uid !== user.uid) || null;

      if (nextPartnerUid !== partnerDailyUid) {
        if (partnerDailyUnsub) {
          partnerDailyUnsub();
          partnerDailyUnsub = null;
        }

        partnerDailyUid = nextPartnerUid;
        partnerRecords = {};

        if (nextPartnerUid) {
          partnerDailyUnsub = onValue(
            ref(db, `users/${nextPartnerUid}/daily`),

            dailySnapshot => {
              partnerRecords = dailySnapshot.val() || {};
              renderCouple();
            },

            error => {
              console.error("Partner daily listener:", error);
              toast("Cannot read partner progress: " + error.message);
            }
          );
        }
      }

      renderCouple();
    },

    error => {
      console.error("Couple listener:", error);

      $("coupleStatus").textContent =
        "Unable to load couple members: " + error.message;

      toast(error.message);
    }
  );

  unsubs.push(unsubscribe);
}

// ==================================================
// 14. SHARED JOURNEY RENDER
// ==================================================

function renderCouple() {
  if (!user) return;

  installCoupleDashboardStyles();

  const paired = !!profile.coupleId;

  $("unpaired").classList.toggle("hidden", paired);
  $("paired").classList.toggle("hidden", !paired);

  const grid = $("coupleMembers");
  if (!grid) return;

  const oldDashboard = $("sharedJourneyDashboard");

  if (!paired) {
    $("coupleStatus").textContent =
      "Connect with your partner to see shared progress.";

    grid.innerHTML = "";
    oldDashboard?.remove();
    return;
  }

  const entries = Object.entries(coupleMembers);

  if (!entries.length) {
    grid.innerHTML = "";
    $("coupleStatus").textContent =
      "Connected. Loading both members…";
    return;
  }

  const today = iso();
  const partnerUid = entries.find(([uid]) => uid !== user.uid)?.[0];

  const myDaily = records[today] || {};
  const theirDaily = partnerRecords[today] || {};

  const sharedIds = defaultTasks.map((_, index) => "d" + index);

  const myDone = sharedIds.filter(id => myDaily[id] === true).length;
  const theirDone = sharedIds.filter(id => theirDaily[id] === true).length;

  const myPercent = Math.round(myDone / sharedIds.length * 100);
  const theirPercent = Math.round(theirDone / sharedIds.length * 100);

  const myName =
    profile.displayName || user.displayName || "You";

  const partnerName =
    coupleMembers[partnerUid]?.displayName || "Your partner";

  // ----------------------------------------------
  // MEMBER CARDS
  // ----------------------------------------------

  grid.classList.add("journey-member-grid");
  grid.innerHTML = "";

  const members = [
    {
      name: myName,
      done: myDone,
      percent: myPercent,
      label: "Your journey"
    },
    {
      name: partnerName,
      done: theirDone,
      percent: theirPercent,
      label: "Partner's journey"
    }
  ];

  members.forEach(member => {
    const card = document.createElement("div");
    card.className = "journey-member-card";

    card.innerHTML = `
      <div class="journey-member-top">
        <div>
          <div class="journey-member-name">${clean(member.name)}</div>
          <div class="journey-member-label">${member.label}</div>
        </div>
        <div class="journey-percent">${member.percent}%</div>
      </div>

      <div class="journey-progress-track">
        <div class="journey-progress-fill"
          style="width:${member.percent}%"></div>
      </div>

      <div class="journey-member-meta">
        ${member.done} of ${sharedIds.length} activities completed today
      </div>
    `;

    grid.append(card);
  });

  // ----------------------------------------------
  // DASHBOARD CONTAINER
  // ----------------------------------------------

  let dashboard = $("sharedJourneyDashboard");

  if (!dashboard) {
    dashboard = document.createElement("div");
    dashboard.id = "sharedJourneyDashboard";
    dashboard.className = "journey-dashboard";
    grid.insertAdjacentElement("afterend", dashboard);
  }

  const bothDone = sharedIds.filter(
    id => myDaily[id] === true && theirDaily[id] === true
  ).length;

  const eitherDone = sharedIds.filter(
    id => myDaily[id] === true || theirDaily[id] === true
  ).length;

  const sharedPercent = Math.round(
    bothDone / sharedIds.length * 100
  );

  // ----------------------------------------------
  // ACTIVITY COMPARISON
  // ----------------------------------------------

  const activityHTML = defaultTasks.map((task, index) => {
    const id = "d" + index;

    const mine = myDaily[id] === true;
    const theirs = theirDaily[id] === true;

    let status = "Not completed yet";
    let statusClass = "pending";

    if (mine && theirs) {
      status = "Both completed";
      statusClass = "";
    } else if (mine) {
      status = "You completed";
      statusClass = "";
    } else if (theirs) {
      status = "Partner completed";
      statusClass = "";
    }

    return `
      <div class="journey-activity">
        <span class="journey-activity-name">${clean(task[0])}</span>
        <span class="journey-activity-status ${statusClass}">
          ${status}
        </span>
      </div>
    `;
  }).join("");

  // ----------------------------------------------
  // LAST 7 DAYS
  // ----------------------------------------------

  const week = [];

  for (let i = 6; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);

    const key = iso(date);

    const mine = records[key] || {};
    const theirs = partnerRecords[key] || {};

    const mineCount = sharedIds.filter(
      id => mine[id] === true
    ).length;

    const theirCount = sharedIds.filter(
      id => theirs[id] === true
    ).length;

    week.push({
      label: date.toLocaleDateString("en", {
        weekday: "short"
      }),
      total: mineCount + theirCount,
      bothActive: mineCount > 0 && theirCount > 0
    });
  }

  const sharedActiveDays = week.filter(
    day => day.bothActive
  ).length;

  const weekHTML = week.map(day => `
    <div class="journey-week-day">
      <span>${day.label}</span>
      <strong>${day.total}</strong>
      <span class="journey-week-dot ${day.bothActive ? "active" : ""}"></span>
    </div>
  `).join("");

  // ----------------------------------------------
  // RENDER DASHBOARD
  // ----------------------------------------------

  dashboard.innerHTML = `
    <section class="journey-section">
      <div class="journey-section-title">
        Our progress together 🤍
      </div>

      <div class="journey-section-subtitle">
        Small steps, consistent efforts, one shared journey.
      </div>

      <div class="journey-stats-grid">
        <div class="journey-stat">
          <strong>${bothDone}</strong>
          <span>Activities completed by both</span>
        </div>

        <div class="journey-stat">
          <strong>${eitherDone}</strong>
          <span>Activities completed by at least one</span>
        </div>

        <div class="journey-stat">
          <strong>${sharedPercent}%</strong>
          <span>Shared completion today</span>
        </div>
      </div>
    </section>

    <section class="journey-section">
      <div class="journey-section-title">
        Today's activities
      </div>

      <div class="journey-section-subtitle">
        See which activities each of you has completed.
      </div>

      <div class="journey-activity-list">
        ${activityHTML}
      </div>
    </section>

    <section class="journey-section">
      <div class="journey-section-title">
        Our last 7 days
      </div>

      <div class="journey-section-subtitle">
        Days when both recorded at least one activity:
        ${sharedActiveDays} out of 7 days.
      </div>

      <div class="journey-week-grid">
        ${weekHTML}
      </div>
    </section>
  `;

  $("coupleStatus").textContent =
    "Your shared journey is active. Progress updates automatically.";
}

// ==================================================
// 15. DISCONNECT PARTNER
// ==================================================

$("disconnectBtn").addEventListener("click", async () => {
  if (!confirm("Disconnect this shared couple space?")) return;

  try {
    await api("/api/pair/disconnect", {});
    toast("Disconnected");

  } catch (error) {
    toast(error.message);
  }
});

// ==================================================
// 16. SEDEKAH TRACKER
// ==================================================

function renderDonations(data) {
  const list = $("donationList");
  const items = Object.entries(data);

  list.innerHTML = "";

  let total = 0;
  let month = 0;

  for (const [, item] of items) {
    const amount = Number(item.amount) || 0;

    total += amount;

    if ((item.date || "").startsWith(iso().slice(0, 7))) {
      month += amount;
    }

    const row = document.createElement("div");
    row.className = "donation-item";

    const left = document.createElement("span");
    left.textContent =
      `${item.date || ""} · ${item.note || "Sedekah"}`;

    const right = document.createElement("b");
    right.textContent = "RM" + amount.toFixed(2);

    row.append(left, right);
    list.append(row);
  }

  if (!items.length) {
    list.textContent = "No donations recorded yet.";
  }

  $("donationTotal").textContent = "RM" + total.toFixed(2);
  $("donationMonth").textContent = "RM" + month.toFixed(2);
  $("donationCount").textContent = items.length;
}

$("addDonation").addEventListener("click", async () => {
  const amount = Number(prompt("Donation amount (RM):"));

  if (!Number.isFinite(amount) || amount <= 0) return;

  const note = prompt("Note (optional):") || "Sedekah";

  try {
    await push(ref(db, `users/${user.uid}/donations`), {
      amount,
      date: iso(),
      note,
      createdAt: Date.now()
    });

    toast("Donation recorded");

  } catch (error) {
    toast(error.message);
  }
});

// ==================================================
// 17. SETTINGS & PROFILE
// ==================================================

$("saveCommitment").addEventListener("click", async () => {
  const amount = Math.max(
    0,
    Number($("commitmentAmount").value) || 0
  );

  try {
    await set(
      ref(db, `users/${user.uid}/settings/commitmentAmount`),
      amount
    );

    toast("Saved");

  } catch (error) {
    toast(error.message);
  }
});

$("saveProfile").addEventListener("click", async () => {
  const name = $("settingsName").value.trim();

  if (!name) return;

  try {
    await updateProfile(user, {
      displayName: name
    });

    await update(
      ref(db, `users/${user.uid}/profile`),
      { displayName: name }
    );

    $("sideName").textContent = name;
    $("greeting").textContent =
      `Assalamualaikum, ${name} 🤍`;

    toast("Profile saved");

  } catch (error) {
    toast(error.message);
  }
});

// ==================================================
// 18. REMINDERS
// ==================================================

function renderSettings(rem = {}) {
  const container = $("reminderSettings");
  container.innerHTML = "";

  [
    ["fajr", "Fajr reminder", "05:45"],
    ["dhuhr", "Dhuhr reminder", "13:15"],
    ["asr", "Asr reminder", "16:30"],
    ["maghrib", "Maghrib reminder", "19:15"],
    ["isha", "Isha reminder", "20:30"],
    ["quran", "Quran reminder", "21:00"]
  ].forEach(([id, label, defaultTime]) => {
    const row = document.createElement("div");
    row.className = "reminder-row";

    const span = document.createElement("span");
    span.textContent = label;

    const input = document.createElement("input");
    input.type = "time";
    input.value = rem[id] || defaultTime;

    input.addEventListener("change", async () => {
      try {
        await set(
          ref(db, `users/${user.uid}/reminders/${id}`),
          input.value
        );

        toast("Reminder setting saved");

      } catch (error) {
        toast(error.message);
      }
    });

    row.append(span, input);
    container.append(row);
  });
}

function renderReminderRows(reminders) {
  if (user) renderSettings(reminders);
}

$("enableNotifications").addEventListener("click", async () => {
  if (!("Notification" in window)) {
    return toast("Browser notifications are not supported");
  }

  const permission = await Notification.requestPermission();

  $("settingsMessage").textContent =
    permission === "granted"
      ? "Notifications enabled while the app is open."
      : "Notification permission not granted.";
});

// ==================================================
// 19. FIREBASE INITIALIZATION
// ==================================================

async function boot() {
  if (
    !firebaseConfig?.apiKey ||
    firebaseConfig.apiKey.startsWith("REPLACE_")
  ) {
    msg("Add your Firebase web config in firebase-config.js before signing in.");
    return;
  }

  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getDatabase(app);

    onAuthStateChanged(
      auth,

      async currentUser => {
        if (currentUser) {
          try {
            await startUser(currentUser);

          } catch (error) {
            console.error("Account loading error:", error);
            toast("Account loading failed: " + error.message);
          }

        } else {
          user = null;
          clearListeners();

          $("appView").classList.add("hidden");
          $("authView").classList.remove("hidden");
          $("logoutBtn").classList.add("hidden");

          $("connectionLabel").textContent = "Not connected";
        }
      },

      error => {
        console.error("Firebase authentication error:", error);
        msg(error.message);
      }
    );

  } catch (error) {
    console.error("Firebase initialization error:", error);
    msg("Firebase initialization failed: " + error.message);
  }
}

boot();
