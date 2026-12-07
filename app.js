
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const today = () => new Date().toISOString().slice(0, 10);
const localToday = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const dateAfter = (dateValue, days) => {
  const date = new Date(`${dateValue}T00:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const feeDueDate = payment => payment.dueDate || payment.date || "";

const money = value =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(Number(value) || 0);

const esc = value =>
  String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

const initials = name =>
  String(name || "?").trim().split(/\s+/).slice(0, 2)
    .map(p => p[0] || "").join("").toUpperCase();

const uid = prefix =>
  prefix + "-" + Math.random().toString(36).slice(2, 7).toUpperCase();

const OFFLINE_STATE_KEY = "hostelHubOfflineStateV1";
const EXPORT_LABELS = {
  students: "Students", rooms: "Rooms", payments: "Payments",
  complaints: "Complaints", staff: "Staff", attendance: "Attendance",
  notices: "Notices", roomHistory: "Room change history", activity: "Activity log",
  staffTasks: "Assigned tasks"
};
const API_URL = ["localhost", "127.0.0.1"].includes(location.hostname) &&
  location.port && location.port !== "8082"
  ? `${location.protocol}//${location.hostname}:8082/api/state`
  : "/api/state";
const AUTH_URL = API_URL.replace(/\/api\/state$/, "/api/auth");
const STAFF_URL = API_URL.replace(/\/api\/state$/, "/api/admin/staff");
const STAFF_TASKS_URL = API_URL.replace(/\/api\/state$/, "/api/staff/tasks");

const emptyData = () => ({
  students: [], rooms: [], payments: [], complaints: [], staff: [], activity: [], attendance: [], notices: [], roomHistory: [], messMenu: [], messAttendance: [], studentRequests: [], entryExit: []
});

let data = emptyData();
let settings = {hostelName:"Hostel Hub",adminName:"Admin"};
let currentPage = "dashboard";
let editing = null;
let modalType = null;
let currentUser = null;
let staffDirectory = [];
let staffTasks = [];
let permissionCatalog = {modules:[], actions:[], roles:[]};

async function save() {
  const state = {data, settings};
  try {
    const response = await fetch(API_URL, {
      method: "PUT",
      credentials: "include",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(state)
    });
    if (response.status === 401) {
      showLogin("Your session expired. Sign in again.");
      return false;
    }
    if (response.status === 403) {
      const error = await response.json().catch(() => ({}));
      toast(error.error || "Your role cannot make that change.", true);
      return false;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    try { localStorage.removeItem(OFFLINE_STATE_KEY); } catch { /* Ignore unavailable browser storage. */ }
    renderAll();
    return "mysql";
  } catch (error) {
    console.error("Could not save hostel data:", error);
    if (currentUser?.role !== "ADMIN") {
      toast("Java/MySQL server is unavailable. This role requires a server connection to save changes.", true);
      return false;
    }
    try {
      localStorage.setItem(OFFLINE_STATE_KEY, JSON.stringify(state));
      renderAll();
      return "local";
    } catch (storageError) {
      console.error("Could not save hostel data in this browser:", storageError);
      toast("Save failed. Enable browser storage and start the Java/MySQL server.", true);
      return false;
    }
  }
}

function notifySaved(result, successMessage) {
  if (result === "mysql") toast(successMessage);
  else if (result === "local") {
    toast(`${successMessage} Saved in this browser only. Start Java/MySQL and reload to sync.`, true);
  }
}

async function saveSettings() {
  const saved = await save();
  applySettings();
  return saved;
}

async function initializeApp() {
  let offlineState = null;
  try { offlineState = JSON.parse(localStorage.getItem(OFFLINE_STATE_KEY)); }
  catch { /* No offline changes are waiting to sync. */ }

  try {
    const response = await fetch(API_URL, {credentials: "include"});
    if (response.status === 401) {
      showLogin("Your session expired. Sign in again.");
      return;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const stored = await response.json();
    if (offlineState?.data) {
      data = offlineState.data;
      settings = offlineState.settings || settings;
      const syncResponse = await fetch(API_URL, {
        method: "PUT",
        credentials: "include",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({data, settings})
      });
      if (!syncResponse.ok) throw new Error(`HTTP ${syncResponse.status}`);
      localStorage.removeItem(OFFLINE_STATE_KEY);
      const canonicalResponse = await fetch(API_URL, {credentials: "include"});
      if (!canonicalResponse.ok) throw new Error(`HTTP ${canonicalResponse.status}`);
      const canonicalState = await canonicalResponse.json();
      if (canonicalState?.data) data = canonicalState.data;
      if (canonicalState?.settings) settings = canonicalState.settings;
      toast("Saved browser changes synced to MySQL.");
    } else if (stored?.data) {
      data = stored.data;
      data.attendance ||= [];
      data.notices ||= [];
      data.roomHistory ||= [];
      data.messMenu ||= [];
      data.messAttendance ||= [];
      data.studentRequests ||= [];
      data.entryExit ||= [];
      if (stored?.settings) settings = stored.settings;
    } else {
      if (currentUser?.role === "ADMIN") {
        data = emptyData();
        notifySaved(await save(), "Hostel records initialized.");
      } else {
        data = {students:[],rooms:[],payments:[],complaints:[],staff:[],activity:[]};
        toast("An admin must sign in once to initialize the hostel records.", true);
      }
    }
  } catch (error) {
    console.error("Could not load hostel data:", error);
    if (offlineState?.data && currentUser?.role === "ADMIN") {
      data = offlineState.data;
      settings = offlineState.settings || settings;
    } else {
      data = emptyData();
    }
    toast("Java/MySQL server is unavailable. Changes stay in this browser; start the server and reload to sync.", true);
  }
  data.attendance ||= [];
  data.notices ||= [];
  data.roomHistory ||= [];
  data.messMenu ||= [];
  data.messAttendance ||= [];
  data.studentRequests ||= [];
  data.entryExit ||= [];
  applySettings();
  renderAll();
  await loadMyStaffTasks();
  loadStaffManagement();
}

async function refreshSharedState() {
  if (!currentUser || document.visibilityState === "hidden" || !$("#modalBackdrop").classList.contains("hidden")) return;
  const active = document.activeElement;
  if (active?.matches("input, select, textarea")) return;
  try {
    const response = await fetch(API_URL, {credentials:"include"});
    if (!response.ok) return;
    const latest = await response.json();
    if (!latest?.data || JSON.stringify(latest.data) === JSON.stringify(data)) return;
    data = latest.data;
    data.attendance ||= [];
    data.notices ||= [];
    data.roomHistory ||= [];
    data.messMenu ||= [];
    data.messAttendance ||= [];
    data.studentRequests ||= [];
    data.entryExit ||= [];
    settings = latest.settings || settings;
    renderAll();
    toast("Shared hostel records updated.");
  } catch (error) {
    console.debug("Shared record refresh skipped:", error);
  }
}

async function refreshAuthContext() {
  if (!currentUser || !["STAFF", "WARDEN"].includes(currentUser.role)) return;
  try {
    const response = await fetch(`${AUTH_URL}/me`, {credentials:"include"});
    if (response.status === 401 || response.status === 403) { showLogin("Your Staff account is inactive or your session has expired."); return; }
    if (!response.ok) return;
    const latest = await response.json();
    const changed = JSON.stringify(latest.permissions) !== JSON.stringify(currentUser.permissions);
    currentUser = latest;
    if (changed) {
      applyRoleAccess();
      if (allowedPages().length) {
        if (!allowedPages().includes(currentPage)) goTo(allowedPages()[0]);
      } else $$(".page-section").forEach(section => section.classList.add("hidden"));
      renderAll();
      toast("Admin updated your Staff permissions.");
    }
  } catch (error) { console.debug("Permission refresh skipped:", error); }
}

function addActivity(title, detail, kind = "blue") {
  data.activity.unshift({
    id: uid("ACT"),
    title,
    detail,
    kind,
    time: new Date().toISOString()
  });
  data.activity = data.activity.slice(0, 10);
}

function toast(message, error = false) {
  const el = document.createElement("div");
  el.className = "toast" + (error ? " error" : "");
  el.innerHTML = `<i class="fa-solid ${error ? "fa-circle-exclamation" : "fa-circle-check"}"></i><span>${esc(message)}</span>`;
  $("#toastContainer").append(el);
  setTimeout(() => el.remove(), 3200);
}

function applySettings() {
  $("#adminName").textContent = currentUser?.displayName || "Admin";
  $("#userRole").textContent = roleLabel(currentUser?.role);
  $(".avatar").textContent = initials(currentUser?.displayName || "Admin");
  $("#adminNameInput").value = settings.adminName || "Admin";
  $("#hostelNameInput").value = settings.hostelName || "Hostel Hub";
  document.title = (settings.hostelName || "Hostel Hub") + " | Management Dashboard";

  $(".brand span:last-child").innerHTML =
    esc(settings.hostelName || "Hostel Hub").replace(
      /^Hostel Hub$/,
      "Hostel <b>Hub</b>"
    );
}

function roleLabel(role) {
  return ({ADMIN:"Administrator", STAFF:"Staff", WARDEN:"Staff", ACCOUNTANT:"Staff", STUDENT:"Student"})[role] || "Signed out";
}

function canManage(type, action = "") {
  if (currentUser?.role === "ADMIN") return true;
  if (!["STAFF", "WARDEN"].includes(currentUser?.role)) return false;
  const module = ({studentPortal:"requests", messMenu:"mess", messAttendance:"mess", entryExit:"attendance", complaintStatus:"complaints", studentVerification:"students"})[type] || type;
  if (action) return (currentUser.permissions?.[module] || []).includes(action);
  return (currentUser.permissions?.[module] || []).some(value => ["add", "edit", "delete", "approve", "reject"].includes(value));
}

function canDo(module, action) {
  if (currentUser?.role === "ADMIN") return true;
  return ["STAFF", "WARDEN"].includes(currentUser?.role) && (currentUser.permissions?.[module] || []).includes(action);
}

function allowedPages() {
  if (!currentUser) return [];
  const readPages = ["dashboard", "students", "rooms", "attendance", "mess", "payments", "complaints", "notices", "reports", "staff", "studentPortal"];
  const pagesByRole = {
    ADMIN: [...readPages, "settings"],
    STAFF: readPages.filter(page => page !== "staff" && canDo(({studentPortal:"requests"})[page] || page, "view")),
    WARDEN: readPages.filter(page => page !== "staff" && canDo(({studentPortal:"requests"})[page] || page, "view")),
    STUDENT: ["dashboard", "profile", "rooms", "attendance", "mess", "notices", "payments", "studentPortal", "complaints", "reports"]
  };
  return pagesByRole[currentUser.role] || ["dashboard"];
}

function applyRoleAccess() {
  const pages = allowedPages();
  $("#noStaffModules").classList.toggle("hidden", !["STAFF", "WARDEN"].includes(currentUser?.role) || pages.length > 0);
  if (["STAFF", "WARDEN"].includes(currentUser?.role) && pages.length === 0) $$(".page-section").forEach(section => section.classList.add("hidden"));
  $$(".nav-link[data-page]").forEach(button => {
    button.classList.toggle("hidden", !pages.includes(button.dataset.page));
  });
  $("#profileNav").classList.toggle("hidden", currentUser?.role !== "STUDENT");
  $("#page-students [data-add]").classList.toggle("hidden", !canDo("students", "add"));
  $("#page-rooms [data-add]").classList.toggle("hidden", !canDo("rooms", "add"));
  $("#page-payments [data-add]").classList.toggle("hidden", !canDo("payments", "add"));
  $("#page-complaints [data-add]").classList.toggle("hidden", !canDo("complaints", "add"));
  $("#page-notices [data-add]").classList.toggle("hidden", currentUser?.role !== "ADMIN");
  $("#staffEmergencyNoticeForm").classList.toggle("hidden", !canDo("notices", "add"));
  $("#page-mess [data-add]").classList.toggle("hidden", !canDo("mess", "add"));
  $("#staffManagementForm").classList.toggle("hidden", currentUser?.role !== "ADMIN");
  $("#staffPermissionPanel").classList.add("hidden");
  $("#exportData").classList.toggle("hidden", currentUser?.role !== "ADMIN");
  $("#page-settings .settings-card:last-child").classList.toggle("hidden", currentUser?.role !== "ADMIN");
  $$(".student-request-form").forEach(form => form.classList.toggle("hidden", currentUser?.role !== "STUDENT"));
  $("#studentComplaintForm").classList.toggle("hidden", currentUser?.role !== "STUDENT");
  $("#studentRequestForm").classList.toggle("hidden", currentUser?.role !== "STUDENT");
  $("#staffRequestForm").classList.toggle("hidden", !["STAFF", "WARDEN"].includes(currentUser?.role) || !canDo("requests", "add"));
  $("#studentProfileRequestForm").classList.toggle("hidden", currentUser?.role !== "STUDENT");
  $$("#page-payments .stats-grid, #page-payments .table-panel").forEach(panel => panel.classList.remove("hidden"));
  $("#page-payments .page-subtitle").textContent = currentUser?.role === "STUDENT"
    ? "Send payment details to Admin for verification."
    : "Record payments and monitor outstanding balances.";
  $("#page-studentPortal h1").textContent = currentUser?.role === "ADMIN" ? "Student Requests" : "My Requests";
  $("#requestsPageEyebrow").textContent = ["STAFF", "WARDEN"].includes(currentUser?.role)
    ? "REQUEST CENTER"
    : currentUser?.role === "ADMIN"
      ? "REQUEST MANAGEMENT"
      : "STUDENT SERVICES";
  $("#requestsPageSubtitle").textContent = ["STAFF", "WARDEN"].includes(currentUser?.role)
    ? "Send operational issues to Admin and track each request."
    : currentUser?.role === "ADMIN"
      ? "Review incoming requests and follow their current status."
      : "Track complaint and payment request updates.";
  $("#page-studentPortal .page-subtitle").textContent = currentUser?.role === "ADMIN"
    ? "Review payment requests submitted by students."
    : currentUser?.role === "STAFF"
      ? "Review Leave and Room Change requests, or send an operational issue to Admin."
      : "Payment request status and complaint updates.";
  $("#page-dashboard h1").textContent = currentUser?.role === "STUDENT" ? "My Dashboard" : "Dashboard Overview";
  $("#page-dashboard .welcome-row .page-subtitle").textContent = currentUser?.role === "STUDENT"
    ? "Your profile, room, attendance and fee summary."
    : "Hereâ€™s whatâ€™s happening at your hostel today.";
  $("#saveMessAttendance").classList.toggle("hidden", !canDo("mess", "add") && !canDo("mess", "edit"));
  $("#markAllMeals").classList.toggle("hidden", !canDo("mess", "add") && !canDo("mess", "edit"));
  $("#saveAttendanceButton").classList.toggle("hidden", !canDo("attendance", "add") && !canDo("attendance", "edit"));
  const canEditSettings = currentUser?.role === "ADMIN";
  $("#settingsReadOnlyNotice").classList.toggle("hidden", canEditSettings);
  $$("#hostelSettingsForm input").forEach(input => { input.disabled = !canEditSettings; });
  $("#hostelSettingsForm button[type='submit']").classList.toggle("hidden", !canEditSettings);
  const staffExportTypes = ["students", "rooms", "attendance", "messAttendance", "payments", "complaints", "notices", "roomHistory", "activity"]
    .filter(type => canDo(({messAttendance:"mess",roomHistory:"rooms",activity:"reports"})[type] || type, "view"));
  const exportsByRole = {
    ADMIN: ["students", "rooms", "attendance", "payments", "complaints", "staff", "notices", "roomHistory", "activity"],
    STAFF: staffExportTypes,
    WARDEN: staffExportTypes,
    STUDENT: ["students", "rooms", "attendance", "payments", "complaints", "notices", "roomHistory"]
  };
  const exportTypes = exportsByRole[currentUser?.role] || [];
  $("#exportRecordType").innerHTML = exportTypes
    .map(type => `<option value="${type}">${EXPORT_LABELS[type]}</option>`).join("");
  $("#downloadRecords").disabled = exportTypes.length === 0;
  const staffReportTypes = ["attendance", "complaints", "payments", "students", "rooms", "notices", "activity", "staffTasks"]
    .filter(type => canDo(({activity:"reports",staffTasks:"reports"})[type] || type, "view"));
  const reportsByRole = {
    ADMIN: ["all", "students", "rooms", "attendance", "payments", "complaints", "notices", "roomHistory", "staff", "activity", "staffTasks"],
    STAFF: ["all", ...staffReportTypes],
    WARDEN: ["all", ...staffReportTypes],
    STUDENT: ["all", "attendance", "payments"]
  };
  const reportTypes = reportsByRole[currentUser?.role] || ["all"];
  const selectedReport = $("#reportType").value;
  $("#reportType").innerHTML = `<option value="all">All reports</option>` + reportTypes.slice(1)
    .map(type => `<option value="${type}">${EXPORT_LABELS[type]}</option>`).join("");
  if (reportTypes.includes(selectedReport)) $("#reportType").value = selectedReport;
  $("#quickAddButton").classList.toggle("hidden", currentUser?.role !== "ADMIN");
  $("#editProfile").classList.toggle("hidden", !["ADMIN", "STAFF", "WARDEN"].includes(currentUser?.role));
  $("#exportData").classList.toggle("hidden", currentUser?.role !== "ADMIN");
  $$('[data-quick]').forEach(button => button.classList.toggle("hidden", !canDo(button.dataset.quick, "add")));
}

function showLogin(message = "") {
  currentUser = null;
  setAuthMode("login");
  $("#appShell").classList.add("hidden");
  $("#loginScreen").classList.remove("hidden");
  $("#loginError").textContent = message;
  $("#loginError").classList.toggle("hidden", !message);
}

function setAuthMode(mode) {
  const registering = mode === "register";
  $("#loginHeader").classList.toggle("hidden", registering);
  $("#loginForm").classList.toggle("hidden", registering);
  $("#loginSwitch").classList.toggle("hidden", registering);
  $("#registerPanel").classList.toggle("hidden", !registering);
  $(".demo-logins").classList.toggle("hidden", registering);
  $("#loginError").classList.add("hidden");
  $("#registerError").classList.add("hidden");
}

function showSignedInApp(user) {
  currentUser = user;
  $("#loginScreen").classList.add("hidden");
  $("#appShell").classList.remove("hidden");
  applyRoleAccess();
  applySettings();
  const pages = allowedPages();
  if (pages.length) goTo(pages.includes(currentPage) ? currentPage : pages[0]);
}

async function checkLogin() {
  try {
    const response = await fetch(`${AUTH_URL}/me`, {credentials: "include"});
    if (!response.ok) {
      showLogin(response.status === 401 ? "" : "Could not reach the Java server. Start it from Eclipse and retry.");
      return;
    }
    showSignedInApp(await response.json());
    await initializeApp();
  } catch (error) {
    console.error("Could not check login session:", error);
    showLogin("Could not reach the Java server. Start it from Eclipse and retry.");
  }
}

function getStudent(id) {
  return data.students.find(s => s.id === id);
}

function getRoom(id) {
  return data.rooms.find(r => r.id === id);
}

function roomOccupancy(room) {
  return data.students.filter(
    s => s.roomId === room.id && s.status === "Active"
  ).length;
}

function renderAll() {
  renderDashboard();
  renderStudentProfile();
  renderStudents();
  renderRooms();
  renderAttendance();
  renderEntryExit();
  renderMess();
  renderStudentRequests();
  renderPayments();
  renderComplaints();
  renderNotices();
  renderStaff();
  renderReports();

  $("#studentNavCount").textContent = data.students.length;
  $("#complaintNavCount").textContent =
    data.complaints.filter(c => c.status !== "Resolved").length;

  applySettings();
}

function renderDashboard() {
  const isStudent = currentUser?.role === "STUDENT";
  const isStaff = ["STAFF", "WARDEN"].includes(currentUser?.role);
  $("#staffTasksPanel").classList.toggle("hidden", !isStaff);
  if (isStaff) $("#staffTaskList").innerHTML = renderStaffTaskItems(staffTasks, true);
  $("#dashboardGlobalStats").classList.toggle("hidden", isStudent);
  $("#dashboardGlobalGrid").classList.toggle("hidden", isStudent);
  $("#dashboardGlobalActivity").classList.toggle("hidden", isStudent);
  $("#dashboardGlobalBottom").classList.toggle("hidden", isStudent);
  $("#studentDashboard").classList.toggle("hidden", !isStudent);
  if (isStudent) {
    const student = data.students[0];
    const room = getRoom(student?.roomId);
    const pending = data.payments.filter(payment => payment.status !== "Paid").reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const present = data.attendance.filter(entry => entry.status === "Present").length;
    const latestNotice = [...data.notices].sort((a,b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
    $("#todayDate").textContent = new Date().toLocaleDateString("en-IN", {day:"2-digit", month:"short", year:"numeric"});
    $("#studentDashboard").innerHTML = `
      <div class="stats-grid student-home-stats">
        <article class="stat-card"><div class="stat-label">My profile</div><div class="stat-bottom"><strong>${esc(student?.name || currentUser.displayName)}</strong><span class="stat-foot">${student ? esc(student.id) : "Profile not linked"}</span></div></article>
        <article class="stat-card"><div class="stat-label">My room</div><div class="stat-bottom"><strong>${room ? `Room ${esc(room.number)}` : "Not assigned"}</strong><span class="stat-foot">${room ? `Floor ${esc(room.floor || "â€”")} Â· Bed ${esc(student?.bed || "Not assigned")}` : "Contact Admin for room details"}</span></div></article>
        <article class="stat-card"><div class="stat-label">Present attendance records</div><div class="stat-bottom"><strong>${present}</strong><span class="stat-foot">${data.attendance.length} total records</span></div></article>
        <article class="stat-card"><div class="stat-label">Pending fees</div><div class="stat-bottom"><strong>${money(pending)}</strong><span class="stat-foot">${data.payments.filter(payment => payment.status !== "Paid").length} unpaid record(s)</span></div></article>
      </div>
      <article class="panel student-home-notice"><div class="panel-heading"><div><h2>Latest notice</h2><p>Updates published by the hostel Admin</p></div><button class="text-button" data-goto="notices">All notices <i class="fa-solid fa-arrow-right"></i></button></div>${latestNotice ? `<h3>${esc(latestNotice.title)}</h3><p>${esc(latestNotice.description || "")}</p><small>${esc(latestNotice.date || "")}</small>` : `<div class="empty-state">No notices published yet.</div>`}</article>`;
    $("#studentDashboard [data-goto]").addEventListener("click", () => goTo("notices"));
    return;
  }
  const active = data.students.filter(s => s.status === "Active").length;

  const totalBeds = data.rooms
    .filter(r => r.status !== "Maintenance")
    .reduce((sum, r) => sum + Number(r.capacity || 0), 0);

  const occupied = data.rooms
    .filter(r => r.status !== "Maintenance")
    .reduce((sum, r) => sum + roomOccupancy(r), 0);

  const percent = totalBeds ? Math.round(occupied / totalBeds * 100) : 0;

  const pending = data.payments.filter(p => p.status !== "Paid");
  const pendingSum = pending.reduce((s, p) => s + Number(p.amount || 0), 0);

  const collected = data.payments
    .filter(p => p.status === "Paid")
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  const allPayments = collected + pendingSum;

  $("#totalStudents").textContent = active;
  $("#occupiedRooms").textContent = `${occupied}/${totalBeds}`;
  $("#occupancyFoot").textContent = `${percent}% occupancy`;
  $("#occupancyProgress").style.width = percent + "%";

  $("#pendingPayments").textContent = money(pendingSum);
  $("#pendingFoot").textContent =
    `${pending.length} unpaid record${pending.length === 1 ? "" : "s"}`;

  $("#activeComplaints").textContent =
    data.complaints.filter(c => c.status !== "Resolved").length;

  $("#donutPercent").textContent = percent + "%";
  $("#occupancyDonut").style.background =
    `conic-gradient(#3298d0 ${percent * 3.6}deg, var(--line) 0deg)`;

  $("#occupiedLegend").textContent = occupied;
  $("#availableLegend").textContent = Math.max(0, totalBeds - occupied);
  $("#roomsLegend").textContent = data.rooms.length;

  $("#collectedTotal").textContent = money(collected);
  $("#paidAmount").textContent = money(collected);
  $("#dueAmount").textContent = money(pendingSum);

  $("#paidBar").style.width =
    (allPayments ? collected / allPayments * 100 : 0) + "%";

  $("#dueBar").style.width =
    (allPayments ? pendingSum / allPayments * 100 : 0) + "%";

  $("#todayDate").textContent = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });

  const activities = data.activity.slice(0, 4);

  $("#recentActivity").innerHTML = activities.length
    ? activities.map(a => `
      <div class="activity-row">
        <div class="activity-icon ${
          a.kind === "amber" ? "amber-activity" :
          a.kind === "green" ? "green-activity" :
          a.kind === "rose" ? "rose-activity" : ""
        }">
          <i class="fa-solid ${
            a.kind === "amber" ? "fa-wallet" :
            a.kind === "green" ? "fa-user-plus" :
            a.kind === "rose" ? "fa-triangle-exclamation" : "fa-bolt"
          }"></i>
        </div>
        <div class="activity-copy">
          <strong>${esc(a.title)}</strong>
          <p>${esc(a.detail)}</p>
        </div>
        <span class="activity-time">${timeAgo(a.time)}</span>
      </div>
    `).join("")
    : `<div class="empty-state"><i class="fa-regular fa-clock"></i>No activity yet. Add a record to see updates here.</div>`;

  const recent = [...data.students].reverse().slice(0, 3);

  $("#recentStudents").innerHTML = recent.length
    ? recent.map(s => `
      <div class="mini-student">
        <div class="mini-avatar">${esc(initials(s.name))}</div>
        <div class="mini-student-copy">
          <strong>${esc(s.name)}</strong>
          <small>${esc(s.course || "Student")} Â· ${esc(s.id)}</small>
        </div>
        <span class="mini-room">${
          getRoom(s.roomId) ? `Room ${esc(getRoom(s.roomId).number)}` : "Unassigned"
        }</span>
      </div>
    `).join("")
    : `<div class="empty-state">No students registered yet.</div>`;
}

function timeAgo(value) {
  const diff = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 60000)
  );

  if (diff < 1) return "Just now";
  if (diff < 60) return diff + " min ago";
  if (diff < 1440) return Math.floor(diff / 60) + " hr ago";
  return Math.floor(diff / 1440) + " day ago";
}

function renderStudentProfile() {
  if (currentUser?.role !== "STUDENT") return;
  const student = data.students[0];
  const room = getRoom(student?.roomId);
  $("#studentProfileInfo").innerHTML = student ? `
    <div class="student-profile-grid">
      <div><small>Full name</small><strong>${esc(student.name)}</strong></div>
      <div><small>Student ID</small><strong>${esc(student.id)}</strong></div>
      <div><small>Email</small><strong>${esc(student.email || currentUser.username)}</strong></div>
      <div><small>Phone</small><strong>${esc(student.phone || "Not provided")}</strong></div>
      <div><small>Course / Department</small><strong>${esc(student.course || "Not provided")}</strong></div>
      <div><small>Academic year</small><strong>${esc(student.year || "Not provided")}</strong></div>
      <div><small>Room / Floor</small><strong>${room ? `${esc(room.number)} / ${esc(room.floor || "â€”")}` : "Not assigned"}</strong></div>
      <div><small>Bed</small><strong>${esc(student.bed || "Not assigned")}</strong></div>
      <div><small>Status</small><strong>${esc(student.status || "Active")}</strong></div>
    </div>` : `<div class="empty-state">Your Student record is not linked yet. Ask Admin to set your student record email to <strong>${esc(currentUser.username)}</strong>.</div>`;
}

function statusPill(status) {
  const cls = {
    Active: "available",
    Available: "available",
    Paid: "paid",
    Resolved: "resolved",
    Occupied: "occupied",
    Pending: "pending",
    "In Progress": "pending",
    Open: "open",
    Maintenance: "maintenance"
  }[status] || "pending";

  return `<span class="status-pill status-${cls}">${esc(status)}</span>`;
}

function actionButtons(type, id) {
  const module = ({messMenu:"mess"})[type] || type;
  const canEdit = canDo(module, "edit"), canDelete = canDo(module, "delete");
  if (!canEdit && !canDelete) return "";
  return `
    <div class="table-actions">
      ${canEdit ? `<button class="table-action" data-edit="${type}" data-id="${esc(id)}" title="Edit">
        <i class="fa-solid fa-pen"></i>
      </button>` : ""}
      ${canDelete ? `<button class="table-action delete" data-delete="${type}" data-id="${esc(id)}" title="Delete">
        <i class="fa-regular fa-trash-can"></i>
      </button>` : ""}
    </div>`;
}

function renderStudents(query = "") {
  const q = query.toLowerCase();

  const rows = data.students.filter(s =>
    [s.name, s.id, s.phone, s.email, s.course]
      .some(v => String(v || "").toLowerCase().includes(q))
  );

  $("#studentsCount").textContent = rows.length;

  $("#studentsTable").innerHTML = rows.length
    ? rows.map(s => `
      <tr>
        <td>
          <div class="person-cell">
            <div class="mini-avatar">${esc(initials(s.name))}</div>
            <div>
              <strong>${esc(s.name)}</strong>
              <small>${esc(s.email || "No email")}</small>
            </div>
          </div>
        </td>
        <td>${esc(s.id)}</td>
        <td>${getRoom(s.roomId) ? `Room ${esc(getRoom(s.roomId).number)}` : "Unassigned"}</td>
        <td>${esc(s.phone || "â€”")}</td>
        <td>${statusPill(s.status)}</td>
        <td>${["STAFF", "WARDEN"].includes(currentUser?.role) && canDo("students", "edit") ? `<button class="button button-secondary" data-verify-student="${esc(s.id)}" ${s.verifiedByStaff ? "disabled" : ""}>${s.verifiedByStaff ? "Verified" : "Verify info"}</button>` : actionButtons("students", s.id)}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="6"><div class="empty-state">No students found.</div></td></tr>`;
}

function renderRooms() {
  const isStudent = currentUser?.role === "STUDENT";
  const total = data.rooms.length;
  const assignedStudent = data.students[0];
  const assignedRoom = data.rooms[0];
  if (isStudent) {
    $("#roomSummary").innerHTML = `<div class="summary-chip"><span>My room</span><strong>${assignedRoom ? esc(assignedRoom.number) : "Not assigned"}</strong></div><div class="summary-chip"><span>Floor</span><strong>${esc(assignedRoom?.floor || "â€”")}</strong></div><div class="summary-chip"><span>Bed</span><strong>${esc(assignedStudent?.bed || "Not assigned")}</strong></div>`;
  } else {
  const occupied = data.rooms.filter(r => roomOccupancy(r) > 0).length;
  const available = data.rooms.filter(r => r.status === "Available").length;

  $("#roomSummary").innerHTML = `
    <div class="summary-chip"><span>Total rooms</span><strong>${total}</strong></div>
    <div class="summary-chip"><span>Rooms with residents</span><strong>${occupied}</strong></div>
    <div class="summary-chip"><span>Available rooms</span><strong>${available}</strong></div>
  `;
  }

  $("#roomGrid").innerHTML = total
    ? data.rooms.map(r => {
      const used = roomOccupancy(r);
      const pct = r.capacity ? Math.min(100, Math.round(used / r.capacity * 100)) : 0;
      const status = r.status === "Maintenance"
        ? "Maintenance"
        : used >= r.capacity ? "Occupied"
        : used ? "Occupied" : "Available";

      return `
        <article class="room-card">
          <div class="room-card-top">
            <div>
              <div class="room-number">Room ${esc(r.number)}</div>
              <div class="room-type">${esc(r.type)} Â· Floor ${esc(r.floor)}</div>
            </div>
            ${statusPill(status)}
          </div>
          <div class="room-occupancy">
            <span>Bed occupancy</span>
            <strong>${used}/${Number(r.capacity)}</strong>
          </div>
          <div class="room-progress">
            <span style="width:${pct}%;${status === "Maintenance" ? "background:#ed6d7b" : ""}"></span>
          </div>
          <div class="room-card-bottom">
            <small>${money(r.rent)} <span>/ month</span></small>
            <div class="table-actions">
              ${canDo("rooms", "edit") ? `<button class="table-action" data-edit="rooms" data-id="${esc(r.id)}" title="Edit"><i class="fa-solid fa-pen"></i></button>` : ""}
              ${canDo("rooms", "delete") ? `<button class="table-action delete" data-delete="rooms" data-id="${esc(r.id)}" title="Delete"><i class="fa-regular fa-trash-can"></i></button>` : ""}
            </div>
          </div>
        </article>`;
    }).join("")
    : `<div class="panel empty-state">${isStudent ? "No room has been assigned to your profile yet." : "No rooms added yet."}</div>`;
  $("#page-rooms [data-add]").classList.toggle("hidden", !canDo("rooms", "add"));
}

function renderAttendance() {
  const date = $("#attendanceDate").value || localToday();
  const attendanceForDate = (data.attendance || []).filter(entry => entry.date === date);
  const residents = data.students.filter(student => student.status === "Active");
  const present = residents.filter(student => attendanceForDate.find(entry => entry.studentId === student.id)?.status === "Present").length;
  const absent = residents.length - present;
  $("#attendanceSummary").innerHTML = `
    <div class="summary-chip"><span>Total students</span><strong>${residents.length}</strong></div>
    <div class="summary-chip attendance-present-summary"><span>Present</span><strong>${present}</strong></div>
    <div class="summary-chip attendance-absent-summary"><span>Absent</span><strong>${absent}</strong></div>
  `;
  renderAttendanceTable(attendanceForDate);
}

function renderAttendanceTable(attendanceForDate) {
  const residents = data.students.filter(student => student.status === "Active");
  $("#attendanceCount").textContent = residents.length;
  $("#attendanceTable").innerHTML = residents.length ? residents.map(student => {
    const record = attendanceForDate.find(entry => entry.studentId === student.id);
    const status = record?.status || "Absent";
    const canChange = record ? canDo("attendance", "edit") : canDo("attendance", "add");
    return `<tr>
      <td>${esc(student.id)}</td>
      <td>${esc(student.name)}</td>
      <td>${getRoom(student.roomId) ? `Room ${esc(getRoom(student.roomId).number)}` : "Unassigned"}</td>
      <td><select class="attendance-status-select" data-attendance-table-student="${esc(student.id)}" aria-label="${esc(student.name)} attendance" ${!canChange ? "disabled" : ""}><option ${status === "Present" ? "selected" : ""}>Present</option><option ${status === "Absent" ? "selected" : ""}>Absent</option></select></td>
    </tr>`;
  }).join("") : `<tr><td colspan="4"><div class="empty-state">No active students are assigned to a room.</div></td></tr>`;
  $("#saveAttendanceButton").classList.toggle("hidden", !canDo("attendance", "add") && !canDo("attendance", "edit"));
}

function renderEntryExit() {
  $("#staffEntryExitPanel").classList.toggle("hidden", !["STAFF", "WARDEN"].includes(currentUser?.role));
  $("#entryExitForm").classList.toggle("hidden", !canDo("attendance", "add"));
  $("#entryExitStudent").innerHTML = data.students.map(student => `<option value="${esc(student.id)}">${esc(student.name)} (${esc(student.id)})</option>`).join("");
  const rows = [...(data.entryExit || [])].sort((a,b) => String(b.time).localeCompare(String(a.time))).slice(0, 30);
  $("#entryExitTable").innerHTML = rows.length ? rows.map(event => `<tr><td>${esc(new Date(event.time).toLocaleString())}</td><td>${esc(getStudent(event.studentId)?.name || event.studentId)}</td><td>${esc(event.direction)}</td><td>${esc(event.note || "")}</td></tr>`).join("") : `<tr><td colspan="4"><div class="empty-state">No entry/exit records yet.</div></td></tr>`;
}

function renderMess() {
  const date = $("#messDate").value || localToday();
  const residents = data.students.filter(student => student.status === "Active");
  const entries = data.messAttendance || [];
  const count = meal => residents.filter(student => entries.find(entry => entry.studentId === student.id && entry.date === date)?.[meal]).length;
  $("#messSummary").innerHTML = ["breakfast", "lunch", "dinner"].map(meal => `<div class="summary-chip"><span>${meal[0].toUpperCase()+meal.slice(1)} bookings</span><strong>${count(meal)}</strong></div>`).join("");
  $("#messAttendanceTable").innerHTML = residents.length ? residents.map(student => {
    const record = entries.find(entry => entry.studentId === student.id && entry.date === date) || {};
    return `<tr><td><div class="person-cell"><div class="mini-avatar">${esc(initials(student.name))}</div><div><strong>${esc(student.name)}</strong><small>${esc(student.id)}</small></div></div></td><td>${getRoom(student.roomId) ? `Room ${esc(getRoom(student.roomId).number)}` : "Unassigned"}</td>${["breakfast","lunch","dinner"].map(meal => `<td><input type="checkbox" class="mess-meal-check" data-mess-student="${esc(student.id)}" data-meal="${meal}" aria-label="${esc(student.name)} ${meal}" ${record[meal] ? "checked" : ""} ${!canDo("mess", "add") && !canDo("mess", "edit") ? "disabled" : ""}></td>`).join("")}</tr>`;
  }).join("") : `<tr><td colspan="5"><div class="empty-state">Add students to record meal attendance.</div></td></tr>`;
  const menus = [...(data.messMenu || [])].filter(item => item.date === date).sort((a,b) => a.meal.localeCompare(b.meal));
  $("#messMenuCount").textContent = menus.length;
  $("#messMenuTable").innerHTML = menus.length ? menus.map(item => `<tr><td>${esc(item.date)}</td><td>${esc(item.meal)}</td><td>${esc(item.description)}</td><td>${actionButtons("messMenu", item.id)}</td></tr>`).join("") : `<tr><td colspan="4"><div class="empty-state">No menu planned for this date.</div></td></tr>`;
}

function renderStudentRequests() {
  const isAdmin = currentUser?.role === "ADMIN", isStaff = ["STAFF", "WARDEN"].includes(currentUser?.role);
  const requests = (data.studentRequests || []).filter(request => isAdmin || isStaff || request.username === currentUser?.username);
  $("#requestCountBadge").textContent = `${requests.length} ${requests.length === 1 ? "request" : "requests"}`;
  const labels = {APPLICATION:"Hostel application", PROFILE_EDIT:"Profile update", ROOM_CHANGE:"Room change", LEAVE:"Leave request", PAYMENT:"Payment request", EMERGENCY_NOTICE:"Emergency notice draft", ATTENDANCE_CORRECTION:"Attendance correction", ROOM_MAINTENANCE:"Room maintenance", MESS_COMPLAINT:"Mess problem"};
  $("#studentRequestsTable").innerHTML = requests.length ? requests.map(request => {
    const staffProcessable = ["LEAVE", "ROOM_CHANGE"].includes(request.type);
    const canProcess = isAdmin || (isStaff && staffProcessable && (canDo("requests", "edit") || canDo("requests", "approve") || canDo("requests", "reject")));
    const options = isAdmin ? ["Pending", "In Review", "Approved", "Rejected"] : ["Pending", ...(canDo("requests", "edit") ? ["In Review", "Forwarded to Admin"] : []), ...(canDo("requests", "approve") ? ["Approved"] : []), ...(canDo("requests", "reject") ? ["Rejected"] : [])];
    const control = canProcess ? `<select class="attendance-status-select" data-request-status="${esc(request.id)}">${options.map(status => `<option ${request.status === status ? "selected" : ""}>${status}</option>`)}</select>` : statusPill(request.status || "Pending");
    const requester = request.studentId ? getStudent(request.studentId)?.name || request.username : isAdmin && request.username !== currentUser?.username ? `Staff · ${request.username}` : request.username || "Student";
    return `<tr><td>${esc(requester)}</td><td>${labels[request.type] || "Request"}</td><td>${request.amount ? `${money(request.amount)} · ` : ""}${esc(request.details)}</td><td>${esc(request.date || "")}</td><td>${control}</td></tr>`;
  }).join("") : `<tr><td colspan="5"><div class="request-empty-state"><span><i class="fa-regular fa-folder-open"></i></span><strong>No requests yet</strong><small>New requests will appear here with their latest status.</small></div></td></tr>`;
}
const MODULE_LABELS = {dashboard:"Dashboard",students:"Students",rooms:"Rooms",attendance:"Attendance",mess:"Mess",notices:"Notices",payments:"Payments",requests:"Requests",complaints:"Complaints",reports:"Reports"};
const ACTION_LABELS = {view:"View",add:"Add",edit:"Edit",delete:"Delete",approve:"Approve",reject:"Reject"};

function renderPermissionGrid(target, selected = {}) {
  const modules = permissionCatalog.modules.length ? permissionCatalog.modules : Object.keys(MODULE_LABELS);
  const actions = permissionCatalog.actions.length ? permissionCatalog.actions : Object.keys(ACTION_LABELS);
  $(target).innerHTML = modules.map(module => `<tr><th>${MODULE_LABELS[module] || esc(module)}</th>${actions.map(action => {
    const grantable = staffPermissionGrantable(module, action);
    return `<td><label class="permission-check"><input type="checkbox" data-permission-check="${module}:${action}" ${grantable && selected[module]?.includes(action) ? "checked" : ""} ${grantable ? "" : "disabled"} aria-label="${MODULE_LABELS[module]} ${ACTION_LABELS[action]}${grantable ? "" : " (not allowed for Staff)"}"><span class="sr-only">${ACTION_LABELS[action]}</span></label></td>`;
  }).join("")}</tr>`).join("");
}

function staffPermissionGrantable(module, action) {
  const allowed = {
    dashboard:["view"], students:["view","edit"], rooms:["view"],
    attendance:["view","add"], mess:["view","add","edit","delete"],
    notices:["view","add"], payments:["view"],
    requests:["view","add","edit","approve","reject"], complaints:["view","edit"],
    reports:["view"]
  };
  return (allowed[module] || []).includes(action);
}

function selectedPermissions(target) {
  return $$("input[data-permission-check]:checked", $(target)).map(input => input.dataset.permissionCheck);
}

const ROLE_TEMPLATES = {
  WARDEN:{dashboard:["view"],students:["view","edit"],rooms:["view"],attendance:["view","add"],mess:["view","add","edit","delete"],notices:["view","add"],payments:["view"],requests:["view","add","edit","approve","reject"],complaints:["view","edit"],reports:["view"]},
  MESS_MANAGER:{dashboard:["view"],mess:["view","add","edit","delete"],notices:["view"],requests:["view","add"],complaints:["view","edit"],reports:["view"]},
  ACCOUNTANT:{dashboard:["view"],payments:["view"],reports:["view"]},
  SECURITY:{dashboard:["view"],students:["view","edit"],attendance:["view","add"],requests:["view","add"],reports:["view"]},
  GENERAL:{dashboard:["view"]}
};

function applyRoleTemplate() {
  const template = ROLE_TEMPLATES[$("#staffRoleKey").value] || {};
  renderPermissionGrid("#staffFormPermissionGrid", template);
}

async function loadStaffManagement() {
  if (currentUser?.role !== "ADMIN") return;
  try {
    const response = await fetch(STAFF_URL, {credentials:"include"});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not load Staff accounts.");
    staffDirectory = result.staff || [];
    permissionCatalog = {modules:result.modules || [], actions:result.actions || [], roles:result.roles || []};
    $("#staffRoleKey").innerHTML = permissionCatalog.roles.map(role => `<option value="${esc(role.key)}">${esc(role.name)}</option>`).join("");
    renderPermissionGrid("#staffFormPermissionGrid");
    renderStaff();
    renderReports();
  } catch (error) { toast(error.message, true); }
}

async function loadMyStaffTasks(silent = false) {
  if (!["STAFF", "WARDEN"].includes(currentUser?.role)) {
    staffTasks = [];
    return;
  }
  try {
    const response = await fetch(STAFF_TASKS_URL, {credentials:"include"});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not load assigned tasks.");
    staffTasks = result.tasks || [];
    renderDashboard();
    renderReports();
  } catch (error) {
    console.error("Could not load assigned Staff tasks:", error);
    if (!silent) toast(error.message, true);
  }
}

function clearStaffForm() {
  $("#staffManagementForm").reset();
  $("#staffRecordId").value = "";
  $("#staffLoginId").disabled = false;
  $("#staffPassword").required = true;
  $("#staffActive").checked = true;
  $("#staffFormTitle").textContent = "Add Staff";
  $("#staffSaveButton").textContent = "Create Staff";
  applyRoleTemplate();
}

function editManagedStaff(id) {
  const member = staffDirectory.find(staff => String(staff.id) === String(id));
  if (!member) return;
  $("#staffRecordId").value = member.id;
  $("#staffFullName").value = member.fullName;
  $("#staffEmail").value = member.email;
  $("#staffMobile").value = member.mobile;
  $("#staffDesignation").value = member.designation || "";
  $("#staffRoleKey").value = member.roleKey || "GENERAL";
  $("#staffLoginId").value = member.username;
  $("#staffLoginId").disabled = true;
  $("#staffPassword").value = "";
  $("#staffPassword").required = false;
  $("#staffActive").checked = member.active;
  $("#staffFormTitle").textContent = `Edit ${member.fullName}`;
  $("#staffSaveButton").textContent = "Save Staff Details";
  renderPermissionGrid("#staffFormPermissionGrid", member.permissions || {});
  $("#staffManagementForm").scrollIntoView({behavior:"smooth", block:"start"});
}

function openStaffPermissionEditor(id) {
  const member = staffDirectory.find(staff => String(staff.id) === String(id));
  if (!member) return;
  $("#permissionStaffId").value = member.id;
  $("#permissionStaffName").textContent = `${member.fullName} · ${member.designation}`;
  renderPermissionGrid("#staffAssignPermissionGrid", member.permissions || {});
  $("#staffPermissionPanel").classList.remove("hidden");
  $("#staffPermissionPanel").scrollIntoView({behavior:"smooth", block:"start"});
}

async function saveStaffPermissionSet(permissions) {
  const id = $("#permissionStaffId").value;
  if (!id || currentUser?.role !== "ADMIN") return;
  try {
    const response = await fetch(`${STAFF_URL}/${id}/permissions`, {method:"PUT", credentials:"include", headers:{"Content-Type":"application/json"}, body:JSON.stringify({permissions})});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not save permissions.");
    await loadStaffManagement();
    const member = staffDirectory.find(staff => String(staff.id) === String(id));
    renderPermissionGrid("#staffAssignPermissionGrid", member?.permissions || {});
    toast(permissions.length ? "Staff permissions saved." : "All Staff permissions reset.");
  } catch (error) { toast(error.message, true); }
}

async function updateStaffStatus(id, active) {
  if (currentUser?.role !== "ADMIN") return;
  try {
    const response = await fetch(`${STAFF_URL}/${id}/status`, {method:"PUT", credentials:"include", headers:{"Content-Type":"application/json"}, body:JSON.stringify({active})});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not update Staff status.");
    await loadStaffManagement();
    toast(active ? "Staff account activated." : "Staff account deactivated.");
  } catch (error) { toast(error.message, true); }
}

async function submitStudentRequest(type, details, amount) {
  data.studentRequests ||= [];
  data.studentRequests.push({id:uid("REQ"), username:currentUser.username, type, details, amount, date:localToday(), status:"Pending"});
  const saved = await save();
  notifySaved(saved, type === "PAYMENT" ? "Payment details sent to Admin for verification." : "Hostel application sent to Admin.");
  return saved;
}

async function submitStudentComplaint(event) {
  event.preventDefault();
  data.complaints ||= [];
  data.complaints.push({id:uid("CMP"), studentId:currentUser.username, studentName:currentUser.displayName, title:$("#studentComplaintTitle").value.trim(), category:$("#studentComplaintCategory").value, date:localToday(), status:"Open", description:$("#studentComplaintDescription").value.trim()});
  const result = await save();
  if (result) { event.target.reset(); notifySaved(result, "Complaint sent to Admin."); }
}

async function saveMessAttendance() {
  const date = $("#messDate").value || localToday();
  data.messAttendance ||= [];
  $$(".mess-meal-check").forEach(check => {
    let record = data.messAttendance.find(entry => entry.studentId === check.dataset.messStudent && entry.date === date);
    if (!record) { record = {studentId: check.dataset.messStudent, date, breakfast:false, lunch:false, dinner:false}; data.messAttendance.push(record); }
    record[check.dataset.meal] = check.checked;
  });
  notifySaved(await save(), "Mess attendance saved.");
}

async function saveAttendanceTable() {
  const date = $("#attendanceDate").value || localToday();
  data.attendance ||= [];
  $$("[data-attendance-table-student]").forEach(select => {
    const existing = data.attendance.find(entry => entry.studentId === select.dataset.attendanceTableStudent && entry.date === date);
    if (existing) existing.status = select.value;
    else data.attendance.push({studentId: select.dataset.attendanceTableStudent, date, status: select.value});
  });
  const saved = await save();
  notifySaved(saved, "Attendance saved successfully.");
}

function downloadAttendanceCsv() {
  const date = $("#attendanceDate").value || localToday();
  const rows = $$("[data-attendance-table-student]").map(select => {
    const student = getStudent(select.dataset.attendanceTableStudent);
    return [student?.id, student?.name, getRoom(student?.roomId)?.number || "Unassigned", select.value];
  });
  const escapeCsv = value => {
    let text = String(value ?? "");
    if (/^[\t\r ]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [["Student ID", "Name", "Room", "Status"], ...rows]
    .map(row => row.map(escapeCsv).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `hostel-hub-attendance-${date}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`${rows.length} attendance record(s) downloaded.`);
}

function renderPayments(query = "") {
  const q = query.toLowerCase();

  const filtered = data.payments.filter(p => {
    const s = getStudent(p.studentId);
    return [s?.name, p.studentName, p.description, p.id, p.status, p.dueDate]
      .some(v => String(v || "").toLowerCase().includes(q));
  });

  const paid = data.payments
    .filter(p => p.status === "Paid")
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  const pending = data.payments
    .filter(p => p.status !== "Paid")
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  $("#paymentsCollected").textContent = money(paid);
  $("#paymentsPending").textContent = money(pending);
  $("#paymentsRecords").textContent = data.payments.length;
  $("#paymentsUnpaid").textContent =
    data.payments.filter(p => p.status !== "Paid").length;

  $("#paymentsTable").innerHTML = filtered.length
    ? filtered.map(p => `
      <tr>
        <td>
          <div class="person-cell">
            <div class="mini-avatar">${esc(initials(getStudent(p.studentId)?.name || "NA"))}</div>
            <div>
              <strong>${esc(p.studentName || getStudent(p.studentId)?.name || "Unknown student")}</strong>
              <small>${esc(p.studentId || "")}</small>
            </div>
          </div>
        </td>
        <td>${esc(p.description)}</td>
        <td><strong>${money(p.amount)}</strong></td>
        <td>${esc(p.date || "â€”")}</td>
        <td>${esc(feeDueDate(p) || "â€”")}</td>
        <td>${statusPill(p.status)}</td>
        <td>${actionButtons("payments", p.id)}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="7"><div class="empty-state">No payment records found.</div></td></tr>`;
}

function renderComplaints() {
  $("#complaintGrid").innerHTML = data.complaints.length
    ? data.complaints.map(c => {
      const canUpdate = canDo("complaints", "edit");
      return `
      <article class="complaint-card">
        <div class="complaint-card-header">
          <div>
            <h3>${esc(c.title)}</h3>
            <div class="room-type">${esc(c.category)} Â· ${esc(c.date || "")}</div>
          </div>
          ${statusPill(c.status)}
        </div>
        <p>${esc(c.description || "No additional details.")}</p>
        <div class="complaint-meta">
          <span><i class="fa-regular fa-user"></i> ${esc(c.studentName || getStudent(c.studentId)?.name || "Unassigned")}</span>
          <div style="display:flex;gap:6px;align-items:center">
            ${canUpdate ? `<select data-complaint-status="${esc(c.id)}" aria-label="Complaint status">
              <option ${c.status === "Open" ? "selected" : ""}>Open</option>
              <option ${c.status === "In Progress" ? "selected" : ""}>In Progress</option>
              <option ${c.status === "Resolved" ? "selected" : ""}>Resolved</option>
            </select>` : statusPill(c.status)}
            ${actionButtons("complaints", c.id)}
          </div>
        </div>
      </article>
    `;
    }).join("")
    : `<div class="panel empty-state"><i class="fa-regular fa-circle-check"></i>No complaints. Everything looks good!</div>`;
}

function renderNotices() {
  const notices = [...(data.notices || [])].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  $("#noticeGrid").innerHTML = notices.length ? notices.map(notice => `
    <article class="notice-card">
      <div class="notice-card-top"><span class="notice-date"><i class="fa-regular fa-calendar"></i> ${esc(notice.date || "")}</span>${actionButtons("notices", notice.id)}</div>
      <h2>${esc(notice.title)}</h2>
      <p>${esc(notice.description || "")}</p>
    </article>
  `).join("") : `<div class="panel empty-state"><i class="fa-regular fa-bell"></i>No notices yet. Add a notice to share an update.</div>`;
}

function reportRows() {
  const start = $("#reportStartDate").value;
  const end = $("#reportEndDate").value;
  const inRange = date => date && (!start || date >= start) && (!end || date <= end);
  const rows = [];
  (data.attendance || []).filter(entry => inRange(entry.date)).forEach(entry => {
    const student = getStudent(entry.studentId);
    rows.push({category:"attendance", type:"Attendance", date:entry.date, details:`${student?.name || "Unknown student"} (${entry.studentId}) Â· Room ${getRoom(student?.roomId)?.number || "Unassigned"}`, status:entry.status, amount:""});
  });
  {
    data.payments.filter(payment => inRange(payment.date)).forEach(payment => {
      rows.push({category:"payments", type:"Payment", date:payment.date, details:`${payment.description} Â· ${getStudent(payment.studentId)?.name || "Unknown student"} Â· Due ${feeDueDate(payment) || "not set"}`, status:payment.status, amount:Number(payment.amount) || 0});
    });
  }
  data.complaints.filter(complaint => inRange(complaint.date)).forEach(complaint => {
    rows.push({category:"complaints", type:"Complaint", date:complaint.date, details:`${complaint.title} Â· ${complaint.category || "Other"}`, status:complaint.status, amount:""});
  });
  (data.notices || []).filter(notice => inRange(notice.date)).forEach(notice => {
    rows.push({category:"notices", type:"Notice", date:notice.date, details:`${notice.title} Â· ${notice.description || ""}`, status:"Published", amount:""});
  });
  (data.roomHistory || []).filter(change => inRange(change.date)).forEach(change => {
    const from = change.fromRoom === "Unassigned" ? "Unassigned" : `Room ${change.fromRoom}`;
    const to = change.toRoom === "Unassigned" ? "Unassigned" : `Room ${change.toRoom}`;
    rows.push({category:"roomHistory", type:"Room Change", date:change.date, details:`${change.studentName} (${change.studentId}) Â· ${from} â†’ ${to}`, status:"Changed", amount:""});
  });
  data.students.forEach(student => rows.push({category:"students", type:"Student", date:"", details:`${student.name} (${student.id}) Â· Room ${getRoom(student.roomId)?.number || "Unassigned"}`, status:student.status || "Active", amount:""}));
  data.rooms.forEach(room => rows.push({category:"rooms", type:"Room", date:"", details:`Room ${room.number} Â· ${room.type} Â· ${roomOccupancy(room)}/${room.capacity} beds Â· ${money(room.rent)}/month`, status:room.status, amount:""}));
  data.staff.forEach(member => rows.push({category:"staff", type:"Staff", date:"", details:`${member.name} Â· ${member.role}`, status:"Listed", amount:""}));
  data.activity.filter(entry => inRange(String(entry.time || "").slice(0, 10))).forEach(entry => rows.push({category:"activity", type:"Activity", date:String(entry.time || "").slice(0, 10), details:`${entry.title} Â· ${entry.detail || ""}`, status:"Recorded", amount:""}));
  const taskAssignments = currentUser?.role === "ADMIN"
    ? staffDirectory.flatMap(member => (member.tasks || []).map(task => ({...task, staffName:member.fullName})))
    : ["STAFF", "WARDEN"].includes(currentUser?.role) ? staffTasks : [];
  taskAssignments.filter(task => !task.dueDate || inRange(task.dueDate)).forEach(task => {
    rows.push({category:"staffTasks", type:"Assigned task", date:task.dueDate || "", details:`${task.staffName ? `${task.staffName} Â· ` : ""}${task.title} Â· ${task.description || ""}`, status:task.status, amount:""});
  });
  const selectedType = $("#reportType").value || "all";
  const staffReportCategories = ["attendance", "complaints", "payments", "students", "rooms", "notices", "activity", "staffTasks"]
    .filter(category => category === "staffTasks" ? canDo("reports", "view") : canDo(({activity:"reports",roomHistory:"rooms"})[category] || category, "view"));
  return rows.filter(row => ["STAFF", "WARDEN"].includes(currentUser?.role)
      ? (selectedType === "all" ? staffReportCategories.includes(row.category) : row.category === selectedType)
      : (selectedType === "all" || row.category === selectedType))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function renderReports() {
  const rows = reportRows();
  const start = $("#reportStartDate").value;
  const end = $("#reportEndDate").value;
  const inRange = date => date && (!start || date >= start) && (!end || date <= end);
  const attendance = (data.attendance || []).filter(entry => inRange(entry.date));
  const payments = data.payments.filter(payment => inRange(payment.date));
  const complaints = data.complaints.filter(complaint => inRange(complaint.date));
  const cards = [
    `<article class="stat-card"><div class="stat-top"><div class="stat-icon blue"><i class="fa-solid fa-users"></i></div></div><div class="stat-label">Active Students</div><div class="stat-bottom"><strong>${data.students.filter(student => student.status === "Active").length}</strong></div></article>`
  ];
  if (currentUser?.role !== "ACCOUNTANT") {
    cards.push(`<article class="stat-card"><div class="stat-top"><div class="stat-icon violet"><i class="fa-solid fa-bed"></i></div></div><div class="stat-label">Rooms</div><div class="stat-bottom"><strong>${data.rooms.length}</strong><span class="stat-foot">${data.rooms.reduce((sum, room) => sum + roomOccupancy(room), 0)} occupied beds</span></div></article>`);
    const present = attendance.filter(entry => entry.status === "Present").length;
    const absent = attendance.filter(entry => entry.status === "Absent").length;
    cards.push(`<article class="stat-card"><div class="stat-top"><div class="stat-icon blue"><i class="fa-solid fa-user-check"></i></div></div><div class="stat-label">Attendance Â· Present</div><div class="stat-bottom"><strong>${present}</strong><span class="stat-foot">${absent} absent in range</span></div></article>`);
  }
  if (currentUser?.role === "ADMIN") {
    const collected = payments.filter(payment => payment.status === "Paid").reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const pending = payments.filter(payment => payment.status !== "Paid").reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    cards.push(`<article class="stat-card"><div class="stat-top"><div class="stat-icon amber"><i class="fa-solid fa-indian-rupee-sign"></i></div></div><div class="stat-label">Payments</div><div class="stat-bottom"><strong>${money(collected)}</strong><span class="stat-foot">${money(pending)} pending</span></div></article>`);
  }
  if (currentUser?.role !== "ACCOUNTANT") {
    cards.push(`<article class="stat-card"><div class="stat-top"><div class="stat-icon rose"><i class="fa-solid fa-triangle-exclamation"></i></div></div><div class="stat-label">Complaints</div><div class="stat-bottom"><strong>${complaints.length}</strong><span class="stat-foot">${complaints.filter(complaint => complaint.status !== "Resolved").length} need attention</span></div></article>`);
  }
  $("#reportSummary").innerHTML = cards.join("");
  renderMonthlyCharts();
  $("#reportDetailsTitle").textContent = `${$("#reportType").selectedOptions[0]?.textContent || "All reports"} Details`;
  $("#reportCount").textContent = rows.length;
  $("#reportTable").innerHTML = rows.length ? rows.map(row => `<tr><td>${esc(row.type)}</td><td>${esc(row.date)}</td><td>${esc(row.details)}</td><td>${esc(row.status)}</td><td>${row.amount === "" ? "â€”" : money(row.amount)}</td></tr>`).join("") : `<tr><td colspan="5"><div class="empty-state">No report records for this date range.</div></td></tr>`;
}

function renderMonthlyCharts() {
  const base = new Date();
  base.setDate(1);
  const months = Array.from({length:6}, (_, index) => {
    const date = new Date(base);
    date.setMonth(date.getMonth() - (5 - index));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return {key, label:date.toLocaleDateString("en-IN", {month:"short"})};
  });
  const attendanceValues = months.map(month => (data.attendance || []).filter(entry => String(entry.date || "").startsWith(month.key) && entry.status === "Present").length);
  const paymentValues = months.map(month => data.payments.filter(payment => String(payment.date || "").startsWith(month.key) && payment.status === "Paid").reduce((sum, payment) => sum + Number(payment.amount || 0), 0));
  const renderBars = (values, formatter) => {
    const maximum = Math.max(...values, 1);
    return `<div class="report-bars">${months.map((month, index) => {
      const value = values[index];
      const height = value ? Math.max(5, Math.round(value / maximum * 100)) : 0;
      return `<div class="report-bar-column"><span class="report-bar-value">${esc(formatter(value))}</span><div class="report-bar-track"><span style="height:${height}%"></span></div><small>${esc(month.label)}</small></div>`;
    }).join("")}</div>`;
  };
  $("#attendanceMonthlyChart").innerHTML = renderBars(attendanceValues, value => String(value));
  $("#paymentMonthlyChart").innerHTML = renderBars(paymentValues, value => money(value));
  $(".report-attendance-chart").classList.toggle("hidden", currentUser?.role === "ACCOUNTANT");
  $(".report-payment-chart").classList.toggle("hidden", currentUser?.role !== "ADMIN");
}

function downloadReportCsv() {
  const rows = reportRows();
  const columns = ["type", "date", "details", "status", "amount"];
  const csvCell = value => {
    let text = String(value ?? "");
    if (/^[\t\r ]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [["Type", "Date", "Details", "Status", "Amount"], ...rows.map(row => columns.map(column => row[column]))]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `hostel-report-${$("#reportStartDate").value || "all"}-to-${$("#reportEndDate").value || "all"}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`${rows.length} report record(s) downloaded.`);
}

function renderStaff() {
  $("#staffDirectory").innerHTML = staffDirectory.length ? staffDirectory.map(member => `
    <article class="staff-card">
      <div class="staff-card-top"><div class="staff-avatar">${esc(initials(member.fullName))}</div><span class="status-pill status-${member.active ? "available" : "maintenance"}">${member.active ? "Active" : "Inactive"}</span></div>
      <div class="staff-details"><h3>${esc(member.fullName)}</h3><p>${esc(member.designation)} · ${esc(member.roleName || "Staff")}</p><p><i class="fa-regular fa-envelope"></i> ${esc(member.email)}</p><p><i class="fa-solid fa-phone"></i> ${esc(member.mobile)}</p><small>Login ID: ${esc(member.username)}</small></div>
      <div class="staff-card-actions"><button class="button button-secondary" data-managed-staff-edit="${member.id}">Edit</button><button class="button button-secondary" data-managed-staff-permissions="${member.id}">Assign Permissions</button><button class="button ${member.active ? "button-danger" : "button-primary"}" data-managed-staff-active="${member.id}" data-active="${!member.active}">${member.active ? "Deactivate" : "Activate"}</button></div>
      <div class="staff-task-list">${renderStaffTaskItems(member.tasks || [], false)}</div>
      <form class="staff-task-assignment" data-assign-task="${member.id}">
        <label>Task title<input name="title" required maxlength="120" placeholder="e.g. Inspect room plumbing"></label>
        <label>Details<textarea name="description" maxlength="1000" placeholder="Instructions for this Staff member"></textarea></label>
        <label>Due date<input name="dueDate" type="date"></label>
        <button class="button button-secondary" type="submit"><i class="fa-solid fa-list-check"></i> Assign task</button>
      </form>
    </article>`).join("") : `<div class="panel empty-state">No Staff accounts created yet.</div>`;
}

function renderStaffTaskItems(tasks, editable) {
  return tasks.length ? tasks.map(task => `
    <article class="staff-task-item">
      <div class="staff-task-copy"><strong>${esc(task.title)}</strong><p>${esc(task.description || "No additional instructions.")}</p><small>${task.dueDate ? `Due ${esc(task.dueDate)}` : "No due date"}</small></div>
      ${editable
        ? `<select data-staff-task-status="${task.id}" aria-label="Update status for ${esc(task.title)}">${["Pending", "In Progress", "Completed"].map(status => `<option ${task.status === status ? "selected" : ""}>${status}</option>`).join("")}</select>`
        : statusPill(task.status)}
    </article>`).join("") : `<div class="empty-state">No assigned tasks yet.</div>`;
}

async function updateOwnStaffTask(taskId, status) {
  try {
    const response = await fetch(`${STAFF_TASKS_URL}/${taskId}`, {
      method:"PUT", credentials:"include", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({status})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not update task status.");
    staffTasks = result.tasks || [];
    renderDashboard();
    renderReports();
    toast("Task status updated.");
  } catch (error) {
    toast(error.message, true);
    await loadMyStaffTasks();
  }
}
function goTo(page) {
  if (!allowedPages().includes(page)) {
    toast("Your role does not have access to that section.", true);
    return;
  }
  currentPage = page;

  $$(".page-section").forEach(section => {
    section.classList.toggle("hidden", section.id !== "page-" + page);
  });

  $$(".nav-link").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  $("#breadcrumbTitle").textContent = page[0].toUpperCase() + page.slice(1);
  $("#sidebar").classList.remove("open");
  window.scrollTo({top: 0, behavior: "smooth"});
}

const field = (name, label, type = "text", opts = {}) => ({
  name, label, type, ...opts
});

function fieldsFor(type) {
  const students = data.students.map(s => ({
    value: s.id,
    label: `${s.name} (${s.id})`
  }));

  const rooms = data.rooms.map(r => ({
    value: r.id,
    label: `Room ${r.number} Â· ${r.type}`
  }));

  if (type === "students") {
    return [
      field("name", "Full name", "text", {required: true}),
      field("id", "Student ID", "text", {required: true}),
      field("email", "Email address", "email"),
      field("phone", "Phone number", "tel"),
      field("bed", "Bed / cot number"),
      field("course", "Course / Department"),
      field("year", "Academic year", "select", {
        options: ["1st Year","2nd Year","3rd Year","4th Year","Other"]
          .map(v => ({value:v,label:v}))
      }),
      field("roomId", "Assign room", "select", {
        options: [{value:"",label:"Unassigned"}, ...rooms]
      }),
      field("status", "Status", "select", {
        options: ["Active","Inactive"].map(v => ({value:v,label:v}))
      })
    ];
  }

  if (type === "rooms") {
    return [
      field("number", "Room number", "text", {required:true}),
      field("type", "Room type", "select", {
        options: ["Single Sharing","Double Sharing","Triple Sharing","Dormitory"]
          .map(v => ({value:v,label:v}))
      }),
      field("capacity", "Bed capacity", "number", {required:true,min:1}),
      field("floor", "Floor"),
      field("rent", "Monthly rent (â‚¹)", "number", {required:true,min:0}),
      field("status", "Room status", "select", {
        options: ["Available","Occupied","Maintenance"].map(v => ({value:v,label:v}))
      })
    ];
  }

  if (type === "payments") {
    return [
      field("studentId", "Student", "select", {
        required:true,
        options: [{value:"",label:"Choose student"}, ...students]
      }),
      field("description", "Description", "text", {required:true}),
      field("amount", "Amount (â‚¹)", "number", {required:true,min:1}),
      field("date", "Payment date", "date", {required:true}),
      field("dueDate", "Fee due date", "date", {required:true}),
      field("status", "Payment status", "select", {
        options: ["Paid","Pending"].map(v => ({value:v,label:v}))
      })
    ];
  }

  if (type === "complaints") {
    return [
      field("title", "Complaint title", "text", {required:true}),
      field("studentId", "Student", "select", {
        options: [{value:"",label:"Choose student"}, ...students]
      }),
      field("category", "Category", "select", {
        options: ["Maintenance","Cleanliness","Internet","Security","Food","Other"]
          .map(v => ({value:v,label:v}))
      }),
      field("date", "Date reported", "date", {required:true}),
      field("status", "Status", "select", {
        options: ["Open","In Progress","Resolved"].map(v => ({value:v,label:v}))
      }),
      field("description", "Description", "textarea", {full:true})
    ];
  }

  if (type === "notices") {
    return [
      field("title", "Notice title", "text", {required:true, maxLength:120}),
      field("date", "Notice date", "date", {required:true}),
      field("description", "Message", "textarea", {required:true, full:true})
    ];
  }

  if (type === "messMenu") {
    return [
      field("date", "Menu date", "date", {required:true}),
      field("meal", "Meal", "select", {options:["Breakfast","Lunch","Dinner"].map(v => ({value:v,label:v}))}),
      field("description", "Menu items", "textarea", {required:true, full:true})
    ];
  }

  return [
    field("name", "Full name", "text", {required:true}),
    field("role", "Role / Designation", "select", {
      options: ["Hostel Warden","Security","Housekeeping","Maintenance","Accountant","Other"]
        .map(v => ({value:v,label:v}))
    }),
    field("phone", "Phone number", "tel"),
    field("email", "Email address", "email")
  ];
}

function openModal(type, id = null) {
  const module = ({messMenu:"mess"})[type] || type;
  if (!canDo(module, id ? "edit" : "add")) {
    toast("Your role cannot edit this section.", true);
    return;
  }
  modalType = type;
  editing = id;

  const item = id ? data[type].find(x => x.id === id) : {};

  if (!item) {
    toast("Record not found.", true);
    return;
  }

  if (type === "students" && !id) item.status = "Active";

  if (type === "rooms" && !id) {
    item.status = "Available";
    item.capacity = 2;
    item.rent = 6000;
  }

  if (type === "payments" && !id) {
    item.status = "Pending";
    item.date = localToday();
    item.dueDate = dateAfter(localToday(), 7);
  }
  if (type === "payments" && id && !item.dueDate) item.dueDate = item.date || localToday();

  if (type === "complaints" && !id) {
    item.status = "Open";
    item.date = today();
  }

  if (type === "notices" && !id) item.date = today();
  if (type === "messMenu" && !id) { item.date = localToday(); item.meal = "Breakfast"; }

  const labels = {
    students: "Student",
    rooms: "Room",
    payments: "Payment",
    complaints: "Complaint",
    notices: "Notice",
    staff: "Staff Member",
    messMenu: "Mess Menu"
  };

  $("#modalTitle").textContent = (id ? "Edit " : "Add ") + labels[type];
  $("#saveRecord").innerHTML =
    `<i class="fa-solid fa-check"></i> ${id ? "Save changes" : "Save record"}`;

  $("#modalFields").innerHTML = fieldsFor(type).map(f => {
    const val = item[f.name] ?? (
      f.name === "id" && type === "students" ? uid("STU") : ""
    );

    let control = "";

    if (f.type === "select") {
      control = `<select name="${f.name}" ${f.required ? "required" : ""}>
        ${(f.options || []).map(o => `
          <option value="${esc(o.value)}" ${String(val) === String(o.value) ? "selected" : ""}>${esc(o.label)}</option>
        `).join("")}
      </select>`;
    } else if (f.type === "textarea") {
      control = `<textarea name="${f.name}" ${f.required ? "required" : ""} ${f.maxLength ? `maxlength="${f.maxLength}"` : ""} placeholder="Add helpful details...">${esc(val)}</textarea>`;
    } else {
      control = `<input name="${f.name}" type="${f.type}" value="${esc(val)}" ${f.required ? "required" : ""} ${f.min !== undefined ? `min="${f.min}"` : ""} ${f.maxLength ? `maxlength="${f.maxLength}"` : ""} ${f.name === "id" && type === "students" && !id ? "readonly" : ""} placeholder="${f.type === "number" ? "0" : ""}">`;
    }

    return `<label class="${f.full ? "full-field" : ""}">${esc(f.label)}${control}</label>`;
  }).join("");

  $("#modalBackdrop").classList.remove("hidden");

  setTimeout(() => {
    $("#modalFields input:not([readonly]), #modalFields select, #modalFields textarea")?.focus();
  }, 60);
}

function closeModal() {
  $("#modalBackdrop").classList.add("hidden");
  editing = null;
  modalType = null;
}

async function handleSave(event) {
  event.preventDefault();

  const form = new FormData($("#recordForm"));
  const record = {};

  for (const [key, value] of form.entries()) {
    record[key] = value;
  }

  const type = modalType;
  if (!type) return;
  const wasEditing = Boolean(editing);
  const previousRoomId = type === "students" && editing ? (getStudent(editing)?.roomId || "") : "";

  if (type === "students") {
    record.id = record.id || uid("STU");

    if (data.students.some(s => s.id === record.id && s.id !== editing)) {
      toast("That student ID already exists.", true);
      return;
    }
  }

  if (type === "rooms") {
    record.id = editing || uid("ROOM");
    record.capacity = Number(record.capacity);
    record.rent = Number(record.rent);

    if (data.rooms.some(r => r.number === record.number && r.id !== editing)) {
      toast("Room number already exists.", true);
      return;
    }
  }

  if (type === "payments") {
    record.id = editing || uid("PAY");
    record.amount = Number(record.amount);
  }

  if (type === "complaints") record.id = editing || uid("CMP");
  if (type === "notices") record.id = editing || uid("NOT");
  if (type === "staff") record.id = editing || uid("STF");
  if (type === "messMenu") record.id = editing || uid("MENU");

  if (type === "messMenu" && data.messMenu.some(menu => menu.date === record.date && menu.meal === record.meal && menu.id !== editing)) {
    toast(`A ${record.meal.toLowerCase()} menu already exists for this date.`, true);
    return;
  }

  if (type === "students" && record.roomId) {
    const room = getRoom(record.roomId);

    if (room && roomOccupancy(room) >= Number(room.capacity) &&
        (!editing || getStudent(editing)?.roomId !== record.roomId)) {
      toast("This room has no available beds.", true);
      return;
    }
  }

  if (editing) {
    const index = data[type].findIndex(x => x.id === editing);
    if (index >= 0) data[type][index] = {...data[type][index], ...record};
  } else {
    data[type].push(record);
  }

  if (type === "students") {
    const nextRoomId = record.roomId || "";
    if (previousRoomId !== nextRoomId) {
      data.roomHistory ||= [];
      data.roomHistory.push({
        id: uid("RCH"), studentId: record.id, studentName: record.name,
        fromRoom: getRoom(previousRoomId)?.number || "Unassigned",
        toRoom: getRoom(nextRoomId)?.number || "Unassigned",
        date: localToday(), changedAt: new Date().toISOString()
      });
    }
  }

  const labels = {
    students: "Student",
    rooms: "Room",
    payments: "Payment",
    complaints: "Complaint",
    notices: "Notice",
    staff: "Staff member",
    messMenu: "Mess menu"
  };

  const detail = type === "students" ? record.name
    : type === "rooms" ? "Room " + record.number
    : type === "payments" ? record.description
    : type === "complaints" ? record.title
    : type === "notices" ? record.title
    : type === "messMenu" ? `${record.meal} Â· ${record.date}`
    : record.name;

  const kind = type === "payments" ? "amber"
    : type === "complaints" ? "rose" : "green";

  addActivity(`${labels[type]} ${editing ? "updated" : "added"}`, detail, kind);
  const saved = await save();
  closeModal();
  notifySaved(saved, `${labels[type]} ${wasEditing ? "updated" : "added"} successfully.`);
}

async function deleteRecord(type, id) {
  const item = data[type].find(x => x.id === id);
  if (!item) return;

  if (type === "rooms" && data.students.some(s => s.roomId === id)) {
    toast("Move residents out before deleting this room.", true);
    return;
  }

  if (!confirm(`Delete this ${type.slice(0, -1)} record? This cannot be undone.`)) {
    return;
  }

  data[type] = data[type].filter(x => x.id !== id);

  if (type === "students") {
    data.payments = data.payments.filter(p => p.studentId !== id);
    data.complaints = data.complaints.filter(c => c.studentId !== id);
    data.messAttendance = (data.messAttendance || []).filter(entry => entry.studentId !== id);
  }

  const detail = type === "students" ? item.name
    : type === "rooms" ? "Room " + item.number
    : item.title || item.description || item.name;

  addActivity("Record deleted", detail, "rose");
  notifySaved(await save(), "Record deleted.");
}

function setTheme(dark) {
  document.body.classList.toggle("dark", dark);
  $("#themeToggle").innerHTML =
    `<i class="fa-regular ${dark ? "fa-sun" : "fa-moon"}"></i>`;
  try { localStorage.setItem("hostelHubDark", dark ? "1" : "0"); } catch { /* Browser storage may be disabled. */ }
}

function exportData() {
  const blob = new Blob([
    JSON.stringify({data, settings, exportedAt:new Date().toISOString()}, null, 2)
  ], {type:"application/json"});

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "hostel-hub-backup.json";
  a.click();
  URL.revokeObjectURL(url);
  toast("Backup exported.");
}

function downloadRecords() {
  const type = $("#exportRecordType").value;
  const records = {
    students: data.students.map(student => ({
      studentId: student.id, name: student.name, email: student.email,
      phone: student.phone, course: student.course, year: student.year,
      room: getRoom(student.roomId)?.number || "Unassigned", status: student.status
    })),
    rooms: data.rooms.map(room => ({
      room: room.number, type: room.type, floor: room.floor,
      capacity: room.capacity, occupiedBeds: roomOccupancy(room),
      monthlyRent: room.rent, status: room.status
    })),
    payments: data.payments.map(payment => ({
      paymentId: payment.id, studentId: payment.studentId,
      student: getStudent(payment.studentId)?.name || "Unknown student",
      description: payment.description, amount: payment.amount,
      date: payment.date, dueDate: feeDueDate(payment), status: payment.status
    })),
    complaints: data.complaints.map(complaint => ({
      complaintId: complaint.id, title: complaint.title,
      student: getStudent(complaint.studentId)?.name || "Unassigned",
      category: complaint.category, date: complaint.date,
      status: complaint.status, description: complaint.description
    })),
    staff: data.staff.map(member => ({
      name: member.name, role: member.role, phone: member.phone, email: member.email
    })),
    attendance: (data.attendance || []).map(entry => ({
      studentId: entry.studentId,
      student: getStudent(entry.studentId)?.name || "Unknown student",
      room: getRoom(getStudent(entry.studentId)?.roomId)?.number || "Unassigned",
      date: entry.date, status: entry.status
    })),
    notices: (data.notices || []).map(notice => ({
      title: notice.title, date: notice.date, message: notice.description
    })),
    roomHistory: (data.roomHistory || []).map(change => ({
      studentId: change.studentId, studentName: change.studentName,
      fromRoom: change.fromRoom, toRoom: change.toRoom, date: change.date,
      changedAt: change.changedAt
    })),
    activity: data.activity.map(entry => ({
      time: entry.time, activity: entry.title, details: entry.detail
    }))
  }[type];

  if (!records) {
    toast("Choose a record type to download.", true);
    return;
  }
  const columns = records.length ? Object.keys(records[0]) : {
    students: ["studentId", "name", "email", "phone", "course", "year", "room", "status"],
    rooms: ["room", "type", "floor", "capacity", "occupiedBeds", "monthlyRent", "status"],
    payments: ["paymentId", "studentId", "student", "description", "amount", "date", "dueDate", "status"],
    complaints: ["complaintId", "title", "student", "category", "date", "status", "description"],
    staff: ["name", "role", "phone", "email"],
    attendance: ["studentId", "student", "room", "date", "status"],
    notices: ["title", "date", "message"],
    roomHistory: ["studentId", "studentName", "fromRoom", "toRoom", "date", "changedAt"],
    activity: ["time", "activity", "details"]
  }[type];
  const csvCell = value => {
    let text = String(value ?? "");
    if (/^[\t\r ]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [columns, ...records.map(record => columns.map(column => record[column] ?? ""))]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `hostel-hub-${type}-${today()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast(`${records.length} ${EXPORT_LABELS[type].toLowerCase()} record(s) downloaded.`);
}

function bindEvents() {
  const reportToday = localToday();
  $("#reportStartDate").value = `${reportToday.slice(0, 7)}-01`;
  $("#reportEndDate").value = reportToday;
  $("#reportStartDate").addEventListener("change", renderReports);
  $("#reportEndDate").addEventListener("change", renderReports);
  $("#reportType").addEventListener("change", renderReports);
  $("#downloadReport").addEventListener("click", downloadReportCsv);
  $("#newStaffButton").addEventListener("click", () => { clearStaffForm(); $("#staffManagementForm").scrollIntoView({behavior:"smooth", block:"start"}); });
  $("#staffRoleKey").addEventListener("change", applyRoleTemplate);
  $("#cancelStaffEdit").addEventListener("click", clearStaffForm);
  $("#closeStaffPermissions").addEventListener("click", () => $("#staffPermissionPanel").classList.add("hidden"));
  $("#staffManagementForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (currentUser?.role !== "ADMIN") return;
    const id = $("#staffRecordId").value;
    const payload = {fullName:$("#staffFullName").value.trim(), email:$("#staffEmail").value.trim(), mobile:$("#staffMobile").value.trim(), designation:$("#staffDesignation").value.trim(), roleKey:$("#staffRoleKey").value, username:$("#staffLoginId").value.trim(), password:$("#staffPassword").value, active:$("#staffActive").checked, permissions:selectedPermissions("#staffFormPermissionGrid")};
    try {
      const response = await fetch(id ? `${STAFF_URL}/${id}` : STAFF_URL, {method:id ? "PUT" : "POST", credentials:"include", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not save Staff details.");
      clearStaffForm(); await loadStaffManagement(); toast(id ? "Staff details and permissions saved." : "Staff account created with assigned permissions.");
    } catch (error) { toast(error.message, true); }
  });
  $("#staffDirectory").addEventListener("submit", async event => {
    const form = event.target.closest("[data-assign-task]");
    if (!form || currentUser?.role !== "ADMIN") return;
    event.preventDefault();
    const staffId = form.dataset.assignTask;
    const payload = {
      title:form.elements.title.value.trim(),
      description:form.elements.description.value.trim(),
      dueDate:form.elements.dueDate.value
    };
    try {
      const response = await fetch(`${STAFF_URL}/${staffId}/tasks`, {
        method:"POST", credentials:"include", headers:{"Content-Type":"application/json"},
        body:JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not assign this task.");
      await loadStaffManagement();
      toast("Task assigned to Staff.");
    } catch (error) { toast(error.message, true); }
  });
  $("#saveStaffPermissions").addEventListener("click", async () => saveStaffPermissionSet(selectedPermissions("#staffAssignPermissionGrid")));
  $("#resetStaffPermissions").addEventListener("click", async () => saveStaffPermissionSet([]));
  $("#attendanceDate").value = localToday();
  $("#attendanceDate").addEventListener("change", renderAttendance);
  $("#messDate").value = localToday();
  $("#messDate").addEventListener("change", renderMess);
  $("#saveMessAttendance").addEventListener("click", saveMessAttendance);
  $("#markAllMeals").addEventListener("click", () => $$(".mess-meal-check").forEach(check => { check.checked = true; }));
  $("#saveAttendanceButton").addEventListener("click", saveAttendanceTable);
  $("#downloadAttendance").addEventListener("click", downloadAttendanceCsv);
  $("#entryExitForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!canDo("attendance", "add")) return;
    data.entryExit ||= [];
    data.entryExit.unshift({id:uid("GATE"), studentId:$("#entryExitStudent").value, direction:$("#entryExitDirection").value, note:$("#entryExitNote").value.trim(), time:new Date().toISOString()});
    addActivity("Student movement recorded", `${getStudent($("#entryExitStudent").value)?.name || "Student"} · ${$("#entryExitDirection").value}`);
    notifySaved(await save(), "Student entry/exit saved.");
    event.target.reset();
    renderEntryExit();
  });
  $("#studentPaymentForm").addEventListener("submit", event => {
    event.preventDefault();
    const amount = Number($("#paymentRequestAmount").value);
    submitStudentRequest("PAYMENT", $("#paymentRequestNote").value.trim(), amount).then(result => { if (result) event.target.reset(); });
  });
  $("#studentApplicationForm").addEventListener("submit", event => {
    event.preventDefault();
    submitStudentRequest("APPLICATION", $("#applicationDetails").value.trim()).then(result => { if (result) event.target.reset(); });
  });
  $("#studentRequestForm").addEventListener("submit", event => {
    event.preventDefault();
    submitStudentRequest($("#studentRequestType").value, $("#studentRequestDetails").value.trim()).then(result => { if (result) event.target.reset(); });
  });
  $("#staffRequestForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!["STAFF", "WARDEN"].includes(currentUser?.role) || !canDo("requests", "add")) return;
    data.studentRequests ||= [];
    data.studentRequests.push({
      id:uid("REQ"), username:currentUser.username, studentId:"",
      type:$("#staffRequestType").value, details:$("#staffRequestDetails").value.trim(),
      date:localToday(), status:"Pending"
    });
    const saved = await save();
    if (saved) {
      event.target.reset();
      notifySaved(saved, "Request sent to Admin.");
    }
  });
  $("#studentProfileRequestForm").addEventListener("submit", event => {
    event.preventDefault();
    submitStudentRequest("PROFILE_EDIT", $("#studentProfileRequestDetails").value.trim()).then(result => { if (result) event.target.reset(); });
  });
  $("#studentComplaintForm").addEventListener("submit", submitStudentComplaint);
  $("#staffEmergencyNoticeForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!["STAFF", "WARDEN"].includes(currentUser?.role)) return;
    data.studentRequests ||= [];
    data.studentRequests.push({id:uid("REQ"), username:currentUser.username, type:"EMERGENCY_NOTICE", details:`${$("#emergencyNoticeTitle").value.trim()}\n${$("#emergencyNoticeMessage").value.trim()}`, date:localToday(), status:"Pending"});
    notifySaved(await save(), "Emergency notice sent to Admin for approval.");
    event.target.reset();
  });

  $("#showRegister").addEventListener("click", () => setAuthMode("register"));
  $("#showLogin").addEventListener("click", () => setAuthMode("login"));
  $("#registerForm").addEventListener("submit", async event => {
    event.preventDefault();
    const submit = $("#registerSubmit");
    submit.disabled = true;
    $("#registerError").classList.add("hidden");
    try {
      const response = await fetch(`${AUTH_URL}/register`, {
        method: "POST",
        credentials: "include",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          displayName: $("#registerName").value.trim(),
          username: $("#registerUsername").value.trim(),
          password: $("#registerPassword").value
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = response.status === 404
          ? "Registration API was not found. Eclipse is running an older build: stop the app, use Maven > Update Project, then Project > Clean and run HostelManagementApplication again."
          : result.error || "Account registration failed.";
        throw new Error(message);
      }
      showSignedInApp(result);
      await initializeApp();
      toast(`Account created. Welcome, ${result.displayName}.`);
    } catch (error) {
      $("#registerError").textContent = error instanceof TypeError
        ? "Java server is not reachable. Start the app from Eclipse and try again."
        : error.message;
      $("#registerError").classList.remove("hidden");
    } finally {
      submit.disabled = false;
    }
  });

  $("#loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const submit = $("#loginSubmit");
    submit.disabled = true;
    $("#loginError").classList.add("hidden");
    try {
      const response = await fetch(`${AUTH_URL}/login`, {
        method: "POST",
        credentials: "include",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          username: $("#loginUsername").value.trim(),
          password: $("#loginPassword").value
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Sign in failed.");
      showSignedInApp(result);
      await initializeApp();
      toast(`Welcome, ${result.displayName}.`);
    } catch (error) {
      const demoStaffLogin = $("#loginUsername").value.trim().toLowerCase() === "staff" && error.message === "Username or password is incorrect.";
      $("#loginError").textContent = error instanceof TypeError
        ? "Java server is not reachable. Start the app from Eclipse and try again."
        : demoStaffLogin
          ? "The Staff demo account is not initialized in the running server. Stop the current Java run, refresh the Maven project, clean it, and restart HostelHub. Then use staff / staff123."
          : error.message;
      $("#loginError").classList.remove("hidden");
    } finally {
      submit.disabled = false;
    }
  });

  $$('[data-demo-user]').forEach(button => button.addEventListener("click", () => {
    $("#loginUsername").value = button.dataset.demoUser;
    $("#loginPassword").value = button.dataset.demoPassword;
    $("#loginPassword").focus();
  }));

  $$(".nav-link").forEach(button =>
    button.addEventListener("click", () => goTo(button.dataset.page))
  );

  $$("[data-goto]").forEach(button =>
    button.addEventListener("click", () => goTo(button.dataset.goto))
  );

  $$("[data-quick]").forEach(button =>
    button.addEventListener("click", () => openModal(button.dataset.quick))
  );

  $$("[data-add]").forEach(button =>
    button.addEventListener("click", () => openModal(button.dataset.add))
  );

  $("#quickAddButton").addEventListener("click", () => openModal("students"));
  $("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));

  $("#themeToggle").addEventListener("click", () =>
    setTheme(!document.body.classList.contains("dark"))
  );

  $("#closeModal").addEventListener("click", closeModal);
  $("#cancelModal").addEventListener("click", closeModal);
  $("#recordForm").addEventListener("submit", handleSave);

  $("#modalBackdrop").addEventListener("click", event => {
    if (event.target === $("#modalBackdrop")) closeModal();
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeModal();
      $("#profileDropdown").classList.add("hidden");
    }
  });

  document.addEventListener("click", event => {
    const staffEdit = event.target.closest("[data-managed-staff-edit]");
    if (staffEdit) { editManagedStaff(staffEdit.dataset.managedStaffEdit); return; }
    const assignPermissions = event.target.closest("[data-managed-staff-permissions]");
    if (assignPermissions) { openStaffPermissionEditor(assignPermissions.dataset.managedStaffPermissions); return; }
    const activeToggle = event.target.closest("[data-managed-staff-active]");
    if (activeToggle) { updateStaffStatus(activeToggle.dataset.managedStaffActive, activeToggle.dataset.active === "true"); return; }
    const verify = event.target.closest("[data-verify-student]");
    if (verify && canDo("students", "edit")) {
      const student = data.students.find(item => item.id === verify.dataset.verifyStudent);
      if (student) { student.verifiedByStaff = true; student.verifiedAt = new Date().toISOString(); addActivity("Student information verified", student.name); save().then(saved => notifySaved(saved, "Student information verified.")); }
      return;
    }
    const edit = event.target.closest("[data-edit]");

    if (edit) {
      openModal(edit.dataset.edit, edit.dataset.id);
      return;
    }

    const del = event.target.closest("[data-delete]");

    if (del) {
      deleteRecord(del.dataset.delete, del.dataset.id);
    }
  });

  $$("[data-search]").forEach(input => {
    input.addEventListener("input", () => {
      if (input.dataset.search === "students") renderStudents(input.value);
      if (input.dataset.search === "payments") renderPayments(input.value);
    });
  });

  $("#globalSearch").addEventListener("input", event => {
    const value = event.target.value.trim();
    if (!value) return;

    if (currentPage === "students") {
      renderStudents(value);
    } else if (currentPage === "payments") {
      renderPayments(value);
    } else if (value.length > 1) {
      goTo("students");
      const input = $('[data-search="students"]');
      input.value = value;
      renderStudents(value);
    }
  });

  $("#profileButton").addEventListener("click", () =>
    $("#profileDropdown").classList.toggle("hidden")
  );

  $("#editProfile").addEventListener("click", () => {
    $("#profileDropdown").classList.add("hidden");
    if (currentUser?.role === "ADMIN") { goTo("settings"); $("#adminNameInput").focus(); return; }
    const name = prompt("Update your profile name:", currentUser?.displayName || "");
    if (name === null) return;
    fetch(`${AUTH_URL}/profile`, {method:"PUT", credentials:"include", headers:{"Content-Type":"application/json"}, body:JSON.stringify({displayName:name})})
      .then(async response => { const result = await response.json().catch(() => ({})); if (!response.ok) throw new Error(result.error || "Profile update failed."); currentUser = result; applySettings(); toast("Profile updated."); })
      .catch(error => toast(error.message, true));
  });

  $("#logoutButton").addEventListener("click", async () => {
    $("#profileDropdown").classList.add("hidden");
    try {
      await fetch(`${AUTH_URL}/logout`, {method:"POST", credentials:"include"});
    } catch (error) {
      console.error("Could not close login session:", error);
    }
    showLogin("You have signed out.");
  });

  $("#notificationButton").addEventListener("click", () => {
    const complaints = data.complaints.filter(complaint => complaint.status !== "Resolved").length;
    toast(`${complaints} complaint(s) need attention.`);
  });

  $("#hostelSettingsForm").addEventListener("submit", event => {
    event.preventDefault();

    settings.hostelName = $("#hostelNameInput").value.trim() || "Hostel Hub";
    settings.adminName = $("#adminNameInput").value.trim() || "Admin";

    saveSettings().then(saved => notifySaved(saved, "Settings saved."));
  });

  $("#exportData").addEventListener("click", exportData);
  $("#downloadRecords").addEventListener("click", downloadRecords);

  document.addEventListener("change", event => {
    const taskId = event.target.dataset.staffTaskStatus;
    if (taskId && ["STAFF", "WARDEN"].includes(currentUser?.role)) {
      updateOwnStaffTask(taskId, event.target.value);
      return;
    }
    const requestId = event.target.dataset.requestStatus;
    if (requestId && (currentUser?.role === "ADMIN" || canDo("requests", "edit") || canDo("requests", "approve") || canDo("requests", "reject"))) {
      const request = data.studentRequests.find(item => item.id === requestId);
      const statusActionAllowed = request && ((event.target.value === "Approved" && canDo("requests", "approve")) || (event.target.value === "Rejected" && canDo("requests", "reject")) || (!["Approved", "Rejected"].includes(event.target.value) && canDo("requests", "edit")));
      if (request && (currentUser?.role === "ADMIN" || statusActionAllowed)) {
        request.status = event.target.value;
        if ((currentUser?.role === "ADMIN" || canDo("notices", "add")) && request.type === "EMERGENCY_NOTICE" && request.status === "Approved" && !data.notices.some(notice => notice.requestId === request.id)) {
          const [title, ...message] = String(request.details || "").split("\n");
          data.notices.push({id:uid("NOT"), title:title.slice(0,100), description:message.join("\n").slice(0,1000), date:localToday(), requestId:request.id});
        }
        if ((currentUser?.role === "ADMIN" || canDo("payments", "add")) && request.type === "PAYMENT" && request.status === "Approved" && !data.payments.some(payment => payment.studentRequestId === request.id)) {
          const student = getStudent(request.studentId);
          data.payments.push({id:uid("PAY"), studentId:request.studentId || request.username, studentName:student?.name || request.username, studentRequestId:request.id, description:"Student fee payment Â· " + request.details, amount:Number(request.amount) || 0, date:localToday(), dueDate:localToday(), status:"Paid"});
        }
        save().then(saved => notifySaved(saved, "Request status updated."));
      }
      return;
    }
    if (event.target.matches(".mess-meal-check")) {
      const meal = event.target.dataset.meal;
      const date = $("#messDate").value || localToday();
      const residentId = event.target.dataset.messStudent;
      const summary = $("#messSummary").children[["breakfast","lunch","dinner"].indexOf(meal)]?.querySelector("strong");
      if (summary) summary.textContent = data.students.filter(student => student.status === "Active").filter(student => {
        if (student.id === residentId) return event.target.checked;
        return Boolean((data.messAttendance || []).find(entry => entry.studentId === student.id && entry.date === date)?.[meal]);
      }).length;
      return;
    }
    const id = event.target.dataset.complaintStatus;
    if (!id || !canDo("complaints", "edit")) return;

    const complaint = data.complaints.find(c => c.id === id);

    if (complaint) {
      complaint.status = event.target.value;

      addActivity(
        "Complaint status updated",
        `${complaint.title} Â· ${complaint.status}`,
        complaint.status === "Resolved" ? "green" : "rose"
      );

      save().then(saved => notifySaved(saved, "Complaint status updated."));
    }
  });
}

$("#yearNow").textContent = new Date().getFullYear();
try { setTheme(localStorage.getItem("hostelHubDark") === "1"); }
catch { setTheme(false); }
bindEvents();
checkLogin();
setInterval(refreshSharedState, 8000);
setInterval(refreshAuthContext, 12000);
setInterval(() => {
  if (["STAFF", "WARDEN"].includes(currentUser?.role)) loadMyStaffTasks(true);
}, 30000);
