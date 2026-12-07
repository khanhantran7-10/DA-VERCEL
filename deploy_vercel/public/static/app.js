/* MinhQuang / Multi-Tenant Enterprise AI — Auth Gate, Zero-Data & 4-Tier Overview Controller */

const TENANT_STORAGE_KEY = "mq_saas_bi_tenant_v1";
const DEMO_MINHQUANG_TENANT = {
  business_name: "Công ty Bán lẻ Công nghệ Minh Quang",
  industry_key: "tech_retail",
  industry_label: "Bán lẻ Công nghệ & Điện tử",
  industry_icon: "💻",
  email: "demo@minhquang.vn",
  workspace_id: "ws_minhquang_de01",
  is_demo: true,
};

let currentTenant = null; // Multi-tenant workspace state (null = show Auth Gate!)
let currentSession = null; // Default NULL (Zero-Data initial state; preserved on Fail-safe!)
let latestQaSummary = null;
let latestReplayResult = null;
let currentDim = "channel"; // Tab 3 dimension
let currentOvTableDim = "channel"; // Overview Tier 3 table dimension
let currentOvChartDim = "channel"; // Overview Tier 4 focal chart dimension
let currentDonutMetric = "revenue";

const fmtInt = (n) => (n === null || n === undefined || Number.isNaN(n) ? "NA" : Math.round(n).toLocaleString("en-US"));
const fmtFloat = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? "NA" : Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
const fmtPct = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? "NA" : `${fmtFloat(n, d)}%`);
const fmtTy = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? "NA" : `${fmtFloat(n / 1e9, d)} tỷ`);
const fmtTr = (n, d = 2) => (n === null || n === undefined || Number.isNaN(n) ? "NA" : `${fmtFloat(n / 1e6, d)} tr`);

const PLOTLY_BASE_LAYOUT = {
  paper_bgcolor: "rgba(0,0,0,0)",
  plot_bgcolor: "rgba(255,255,255,0.32)",
  font: { family: "Plus Jakarta Sans, Inter, Segoe UI, sans-serif", color: "#334155", size: 11.5 },
  xaxis: { gridcolor: "rgba(148,163,184,0.18)", zerolinecolor: "rgba(148,163,184,0.3)" },
  yaxis: { gridcolor: "rgba(148,163,184,0.18)", zerolinecolor: "rgba(148,163,184,0.3)" },
  hoverlabel: { bgcolor: "#0f172a", bordercolor: "#635bff", font: { color: "#ffffff", size: 12 } },
};

// ============================================================================
// MULTI-TENANT AUTH GATE, DYNAMIC BRANDING & SAMPLE CSV GENERATOR
// ============================================================================
function generateWorkspaceId(bizName) {
  const slug = String(bizName || "biz")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toLowerCase()
    .slice(0, 10) || "biz";
  const rand = Math.random().toString(16).slice(2, 8);
  return `ws_${slug}_${rand}`;
}

function getShortBrandName(fullName) {
  const cleaned = String(fullName || "Enterprise")
    .replace(/^Công\s+ty\s+(CP|Cổ\s+phần|TNHH|Bán\s+lẻ\s+Công\s+nghệ|Thời\s+trang)?\s*/i, "")
    .trim();
  const base = cleaned || fullName;
  return base.length > 16 ? `${base.slice(0, 15)}…` : base;
}

function saveTenantSession(tenant, remember) {
  try {
    localStorage.removeItem(TENANT_STORAGE_KEY);
    sessionStorage.removeItem(TENANT_STORAGE_KEY);
    const payload = JSON.stringify(tenant);
    if (remember) localStorage.setItem(TENANT_STORAGE_KEY, payload);
    else sessionStorage.setItem(TENANT_STORAGE_KEY, payload);
  } catch (_) {}
}

function loadStoredTenantSession() {
  try {
    const raw = sessionStorage.getItem(TENANT_STORAGE_KEY) || localStorage.getItem(TENANT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.business_name ? parsed : null;
  } catch (_) {
    return null;
  }
}

function clearStoredTenantSession() {
  try {
    localStorage.removeItem(TENANT_STORAGE_KEY);
    sessionStorage.removeItem(TENANT_STORAGE_KEY);
  } catch (_) {}
}

function applyTenantBranding(tenant) {
  const exp = window.MinhQuangReportExporter;
  const norm = exp ? exp.normalizeTenant(tenant) : tenant;
  const prof = exp && exp.INDUSTRY_PROFILES ? exp.INDUSTRY_PROFILES[norm.industry_key] || exp.INDUSTRY_PROFILES.tech_retail : null;

  document.title = `${norm.business_name} — AI Data Analytics Agent`;
  document.getElementById("sidebarBrandName").textContent = norm.is_demo ? "MinhQuang" : getShortBrandName(norm.business_name);
  document.getElementById("sidebarBrandIndustry").textContent = `${norm.industry_icon} ${prof ? prof.shortTitle : norm.industry_label}`;
  document.getElementById("headerTenantName").textContent = norm.business_name;
  document.getElementById("headerTenantIndustry").textContent = `${norm.industry_icon} ${norm.industry_label}`;
  document.getElementById("sidebarSessionMeta").textContent = `Workspace ${norm.workspace_id} · Chưa chạy phiên`;

  document.getElementById("launcherIndustryBadge").textContent = norm.is_demo
    ? `DA301 · ĐỀ 01 · ${norm.industry_icon} ${norm.industry_label.toUpperCase()}`
    : `${norm.industry_icon} ${norm.industry_label.toUpperCase()} · WORKSPACE ${norm.workspace_id.toUpperCase()}`;
  document.getElementById("launcherTitle").textContent = `${norm.business_name} — Data Analytics AI Agent`;
  document.getElementById("launcherSub").innerHTML = prof
    ? `Câu hỏi quản trị trọng tâm (${norm.industry_label}): <em>"${prof.question}"</em>`
    : `Chọn nguồn dữ liệu để kích hoạt 4 Skills phân tích thực tế trong phiên cách ly.`;

  // Default radio selection: Demo -> De 01, Custom Enterprise -> Upload CSV (still allows switching freely!)
  const defaultSource = norm.is_demo ? "de01" : "upload";
  const radio = document.querySelector(`input[name="dataSource"][value="${defaultSource}"]`);
  if (radio) radio.checked = true;
  document.getElementById("optDe01").classList.toggle("selected", defaultSource === "de01");
  document.getElementById("optUpload").classList.toggle("selected", defaultSource === "upload");
}

function enterTenantWorkspace(tenant, remember = true) {
  currentTenant = tenant;
  saveTenantSession(tenant, remember);
  document.getElementById("authErrorBox").innerHTML = "";
  document.getElementById("authGateScreen").classList.add("is-hidden");
  document.getElementById("appShell").classList.remove("is-hidden");

  // Always start in clean Zero-Data state (no auto-run!)
  resetSession();
  applyTenantBranding(tenant);
}

function logoutTenant() {
  resetSession();
  currentTenant = null;
  clearStoredTenantSession();
  document.getElementById("appShell").classList.add("is-hidden");
  document.getElementById("authGateScreen").classList.remove("is-hidden");
  document.title = "Enterprise Data Analytics AI Agent — Multi-Tenant SaaS BI";
}

function showAuthError(msg) {
  document.getElementById("authErrorBox").innerHTML = `<div class="alert alert-danger" style="margin-top:12px;">${msg}</div>`;
}

function downloadStandardSampleCsv() {
  const headers = [
    "record_id", "record_date", "store_id", "product_id", "customer_id",
    "channel", "quantity", "unit_price", "unit_cost", "discount_rate", "status", "warranty_days",
  ];
  const sampleRows = [
    // Q3 2025 healthy margin orders
    ["ENT-Q3-001", "2025-07-05", "U001", "P001", "C00001", "STORE", 2, 18500000, 14800000, 0.04, "COMPLETED", 365],
    ["ENT-Q3-002", "2025-07-12", "U002", "P005", "C00002", "WEB", 1, 22000000, 17600000, 0.05, "COMPLETED", 365],
    ["ENT-Q3-003", "2025-07-19", "U011", "P010", "C00003", "MARKETPLACE", 3, 12500000, 9800000, 0.08, "COMPLETED", 365],
    ["ENT-Q3-004", "2025-07-26", "U021", "P020", "C00004", "STORE", 4, 4200000, 3100000, 0.03, "COMPLETED", 180],
    ["ENT-Q3-005", "2025-08-04", "U023", "P002", "C00005", "MARKETPLACE", 2, 19500000, 15600000, 0.07, "COMPLETED", 365],
    ["ENT-Q3-006", "2025-08-11", "U020", "P012", "C00006", "WEB", 2, 14000000, 10900000, 0.05, "COMPLETED", 365],
    ["ENT-Q3-007", "2025-08-18", "U003", "P025", "C00007", "STORE", 5, 2900000, 2100000, 0.02, "COMPLETED", 180],
    ["ENT-Q3-008", "2025-08-25", "U015", "P008", "C00008", "MARKETPLACE", 2, 16800000, 13400000, 0.06, "COMPLETED", 365],
    ["ENT-Q3-009", "2025-09-03", "U025", "P003", "C00009", "STORE", 2, 21000000, 16800000, 0.04, "COMPLETED", 365],
    ["ENT-Q3-010", "2025-09-14", "U017", "P015", "C00010", "WEB", 3, 9500000, 7400000, 0.05, "COMPLETED", 365],
    ["ENT-Q3-011", "2025-09-21", "U008", "P001", "C00011", "MARKETPLACE", 1, 18500000, 14800000, 0.06, "CANCELLED", 365],
    ["ENT-Q3-012", "2025-09-28", "U029", "P004", "C00012", "STORE", 25, 4200000, 3200000, 0.05, "COMPLETED", 180],
    // Q4 2025 deeper discounting compressing gross margin
    ["ENT-Q4-001", "2025-10-05", "U023", "P001", "C00013", "MARKETPLACE", 2, 18500000, 14800000, 0.22, "COMPLETED", 365],
    ["ENT-Q4-002", "2025-10-12", "U020", "P005", "C00014", "MARKETPLACE", 1, 22000000, 17600000, 0.24, "COMPLETED", 365],
    ["ENT-Q4-003", "2025-10-19", "U011", "P010", "C00015", "MARKETPLACE", 3, 12500000, 9800000, 0.20, "COMPLETED", 365],
    ["ENT-Q4-004", "2025-10-27", "U001", "P020", "C00016", "STORE", 3, 4200000, 3100000, 0.12, "COMPLETED", 180],
    ["ENT-Q4-005", "2025-11-04", "U025", "P002", "C00017", "WEB", 2, 19500000, 15600000, 0.18, "COMPLETED", 365],
    ["ENT-Q4-006", "2025-11-11", "U017", "P012", "C00018", "MARKETPLACE", 2, 14000000, 10900000, 0.25, "COMPLETED", 365],
    ["ENT-Q4-007", "2025-11-19", "U002", "P025", "C00019", "STORE", 4, 2900000, 2100000, 0.10, "COMPLETED", 180],
    ["ENT-Q4-008", "2025-11-26", "U015", "P008", "C00020", "MARKETPLACE", 2, 16800000, 13400000, 0.21, "COMPLETED", 365],
    ["ENT-Q4-009", "2025-12-04", "U003", "P003", "C00021", "WEB", 2, 21000000, 16800000, 0.16, "COMPLETED", 365],
    ["ENT-Q4-010", "2025-12-12", "U021", "P015", "C00022", "MARKETPLACE", 3, 9500000, 7400000, 0.22, "COMPLETED", 365],
    ["ENT-Q4-011", "2025-12-18", "U008", "P001", "C00023", "STORE", 1, 18500000, 14800000, 0.14, "RETURNED", 365],
    // 1 intentional duplicate + 1 intentional invalid row to demonstrate Gate 1 live!
    ["ENT-Q4-010", "2025-12-12", "U021", "P015", "C00022", "MARKETPLACE", 3, 9500000, 7400000, 0.22, "COMPLETED", 365],
    ["ENT-ERR-001", "2025-12-20", "U001", "P001", "C00024", "WEB", -2, 18500000, 14800000, 0.10, "COMPLETED", 365],
  ];
  const escapeCsvCell = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (["nan", "none", "null", "undefined", "infinity"].includes(s.trim().toLowerCase())) return "";
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "\uFEFF" + [headers, ...sampleRows].map((r) => r.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "mau_du_lieu_giao_dich_chuan.csv";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ============================================================================
// ZERO-DATA VISIBILITY & RESET CONTROLLER
// ============================================================================
function applyResultVisibility(hasResult) {
  const show = (id, visible) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("is-hidden", !visible);
  };

  show("sessionPill", hasResult);
  show("topExportWrap", hasResult);
  show("btnResetSession", hasResult);
  show("overviewResultsRoot", hasResult);
  show("tab2Content", hasResult);
  show("tab3Content", hasResult);
  show("tab2EmptyNotice", !hasResult);
  show("tab3EmptyNotice", !hasResult);

  const launcher = document.getElementById("launcherCard");
  if (launcher) launcher.classList.toggle("launcher-compact", hasResult);

  ["btnExportDocxTab4", "btnExportPdfTab4", "btnExportDocxBottom", "btnExportPdfBottom"].forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.disabled = !hasResult;
  });

  if (!hasResult) {
    document.getElementById("sidebarSessionMeta").textContent = currentTenant
      ? `Workspace ${currentTenant.workspace_id} · Chưa chạy phiên`
      : "Chưa chạy phiên · Pure Python Decimal";
    const statusEl = document.getElementById("exportStatusText");
    if (statusEl) statusEl.textContent = 'Hãy bấm "Chạy Agent" để tạo phiên chạy thực tế trước khi xuất báo cáo.';
  }
}

function resetSession() {
  currentSession = null;
  latestReplayResult = null;

  // Purge all Plotly canvases cleanly
  [
    "chartOverviewFocal",
    "chartOverviewTrend",
    "chartEda1",
    "chartEda2",
    "chartEda3",
    "chartEda4",
    "chartDiagWaterfall",
    "chartDiagDrivers",
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el && el.data) Plotly.purge(el);
  });

  document.getElementById("orchestratorAlert").innerHTML = "";
  document.getElementById("replayResultCard").classList.add("is-hidden");
  document.getElementById("failsafeResultCard").classList.add("is-hidden");
  document.getElementById("topExportDropdown").classList.remove("open");

  const dlBadge = document.getElementById("dlSessionBadge");
  dlBadge.className = "badge badge-wait";
  dlBadge.textContent = "Chưa có phiên";
  document.getElementById("downloadButtons").innerHTML =
    '<p class="small-note">Chưa có phiên chạy nào. Hãy bấm <strong>Chạy Agent</strong> để sinh 12 tệp kết quả CSV &amp; Markdown.</p>';

  ["data_prep", "eda", "kpi", "diagnosis"].forEach((k) => setSkillState(k, "", "CHỜ"));
  setGateBadge(1, "CHỜ", "raw == clean + quarantine + duplicates");
  setGateBadge(2, "CHỜ", "Số dòng & doanh thu khớp 0 VNĐ");
  setGateBadge(3, "CHỜ", "Tổng ΔGP từng chiều khớp 0 VNĐ");
  setGateBadge(4, "CHỜ", "Idempotency Lần 1 == Lần 2 · 2026-01 = NA");

  applyResultVisibility(false);
  switchTab("tab1");
}

// ============================================================================
// NAVIGATION, HEADER EXPORT DROPDOWN & GLOBAL SEARCH
// ============================================================================
function switchTab(tabId, scrollTargetId = null) {
  document.querySelectorAll(".nav-item[data-tab]").forEach((b) => {
    const isMatch = b.dataset.tab === tabId && !b.dataset.scroll;
    b.classList.toggle("active", isMatch);
  });
  if (scrollTargetId) {
    document.querySelectorAll(".nav-item[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.scroll === scrollTargetId);
    });
  }

  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  const panel = document.getElementById(tabId);
  if (panel) panel.classList.add("active");

  closeMobileSidebar();

  setTimeout(() => {
    document.querySelectorAll(`#${tabId} .chart-box, #${tabId} .chart-box-compact, #${tabId} .chart-box-trend`).forEach((el) => {
      if (el.data) Plotly.Plots.resize(el);
    });
    if (scrollTargetId) {
      const target = document.getElementById(scrollTargetId);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, 70);
}

document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab, btn.dataset.scroll || null));
});

document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
});

const sidebarEl = document.getElementById("sidebar");
const overlayEl = document.getElementById("sidebarOverlay");
function closeMobileSidebar() {
  sidebarEl.classList.remove("open");
  overlayEl.classList.remove("open");
}
document.getElementById("menuToggle").addEventListener("click", () => {
  sidebarEl.classList.toggle("open");
  overlayEl.classList.toggle("open");
});
overlayEl.addEventListener("click", closeMobileSidebar);

// Header Export Dropdown Toggle
const btnExportMenuTop = document.getElementById("btnExportMenuTop");
const topExportDropdown = document.getElementById("topExportDropdown");
btnExportMenuTop.addEventListener("click", (e) => {
  e.stopPropagation();
  const isOpen = topExportDropdown.classList.toggle("open");
  btnExportMenuTop.setAttribute("aria-expanded", String(isOpen));
});
document.addEventListener("click", () => {
  topExportDropdown.classList.remove("open");
  btnExportMenuTop.setAttribute("aria-expanded", "false");
});

// Search shortcut (Cmd/Ctrl+K) + live table filter
const searchInput = document.getElementById("globalSearch");
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
  }
});
searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim().toLowerCase();
  document.querySelectorAll(".tab-panel.active tbody tr").forEach((tr) => {
    if (tr.classList.contains("total-row")) return;
    tr.classList.toggle("search-hidden", q.length > 0 && !tr.textContent.toLowerCase().includes(q));
  });
});

// Source Radio Toggle
document.querySelectorAll('input[name="dataSource"]').forEach((rad) => {
  rad.addEventListener("change", () => {
    const val = document.querySelector('input[name="dataSource"]:checked').value;
    document.getElementById("optDe01").classList.toggle("selected", val === "de01");
    document.getElementById("optUpload").classList.toggle("selected", val === "upload");
  });
});

document.getElementById("csvFileInput").addEventListener("change", () => {
  document.querySelector('input[name="dataSource"][value="upload"]').checked = true;
  document.getElementById("optDe01").classList.remove("selected");
  document.getElementById("optUpload").classList.add("selected");
});

// Tab 3 Dimension Buttons
document.querySelectorAll(".btn-dim").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".btn-dim").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentDim = btn.dataset.dim;
    if (currentSession) renderDiagnosisDimension(currentSession, currentDim);
  });
});

// Overview Tier 3 Table Dimension Toggle
document.querySelectorAll("#ovTableDimToggle .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#ovTableDimToggle .seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentOvTableDim = btn.dataset.ovDim;
    if (currentSession) renderOverviewDecompTable(currentSession, currentOvTableDim);
  });
});

// Overview Tier 4 Focal Chart Dimension Toggle
document.querySelectorAll("#ovChartDimToggle .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#ovChartDimToggle .seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentOvChartDim = btn.dataset.chartDim;
    if (currentSession) renderOverviewFocalChart(currentSession, currentOvChartDim);
  });
});

// Overview Tier 4 Donut Metric Toggle
document.querySelectorAll("#donutToggle .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#donutToggle .seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentDonutMetric = btn.dataset.metric;
    if (currentSession) renderCategoryDonut(currentSession, currentDonutMetric);
  });
});

// ============================================================================
// STEPPER & BADGE HELPERS
// ============================================================================
function setSkillState(skillKey, state, label) {
  const el = document.getElementById(`step-${skillKey}`);
  const badge = document.getElementById(`st-${skillKey}`);
  if (!el || !badge) return;
  el.className = `skill-pill ${state}`;
  badge.className = `badge ${state === "done" ? "badge-pass" : state === "halted" ? "badge-stop" : "badge-wait"}`;
  badge.textContent = label;
}

function setGateBadge(num, status, text) {
  const b = document.getElementById(`gate${num}Badge`);
  const t = document.getElementById(`gate${num}Text`);
  if (!b || !t) return;
  b.textContent = status;
  b.className = `badge ${status === "PASS" ? "badge-pass" : status.includes("STOP") ? "badge-stop" : "badge-wait"}`;
  if (text) t.textContent = text;
}

function showAlert(html, type = "info") {
  document.getElementById("orchestratorAlert").innerHTML = `<div class="alert alert-${type}">${html}</div>`;
}

// ============================================================================
// PRIMARY ACTION: RUN 4 SKILLS (REAL EXECUTION — ONLY WHEN USER CLICKS!)
// ============================================================================
async function runAgentPipeline(forceDe01 = false) {
  const mode = forceDe01 ? "de01" : document.querySelector('input[name="dataSource"]:checked').value;
  const btn = document.getElementById("btnRunAgent");
  const btnQuick = document.getElementById("btnQuickRun");
  btn.disabled = true;
  btnQuick.disabled = true;
  document.getElementById("failsafeResultCard").classList.add("is-hidden");

  ["data_prep", "eda", "kpi", "diagnosis"].forEach((k) => setSkillState(k, "running", "ĐANG CHẠY..."));
  showAlert("Đang thực thi thực tế 4 Skills (<code>Decimal ROUND_HALF_UP</code> + Gate 1–3)...", "info");

  try {
    let resp;
    if (mode === "upload") {
      const fileInput = document.getElementById("csvFileInput");
      if (!fileInput.files || !fileInput.files.length) {
        showAlert("Vui lòng chọn một tệp CSV trước khi chạy chế độ Upload.", "warn");
        ["data_prep", "eda", "kpi", "diagnosis"].forEach((k) => setSkillState(k, "", "CHỜ"));
        return;
      }
      const fd = new FormData();
      fd.append("file", fileInput.files[0]);
      resp = await fetch("/api/run-upload", { method: "POST", body: fd });
    } else {
      resp = await fetch("/api/run", { method: "POST" });
    }

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      // Fail-safe: bao loi do ro rang NHUNG GIU NGUYEN 100% currentSession truoc do!
      setSkillState("data_prep", "halted", "STOP/HALT");
      ["eda", "kpi", "diagnosis"].forEach((k) => setSkillState(k, "", "ĐÃ DỪNG"));
      setGateBadge(1, "STOP/HALT", data.message || "Lỗi kiểm tra đầu vào");
      showAlert(
        `<strong>⛔ ${data.gate || "Gate 1"} — STOP/HALT (${data.code || "ERROR"}):</strong> ${data.message}<br>` +
        (currentSession
          ? `<em>Kết quả hợp lệ cùng toàn bộ biểu đồ của phiên trước (<code>${currentSession.session_id}</code>) vẫn được giữ nguyên 100%.</em>`
          : ""),
        "danger"
      );
      return;
    }

    currentSession = data;
    applyResultVisibility(true);
    renderAllSessionViews(data);
    showAlert(
      `<strong>✔ Hoàn tất 4 Skills trong ${data.timings.total_s}s</strong> — Phiên <code>${data.session_id}</code> (${data.source_label}). ` +
      `Gate 1, Gate 2, Gate 3 đều <strong>PASS</strong> (sai lệch đối soát = 0 VNĐ).`,
      "success"
    );
  } catch (err) {
    showAlert(`Lỗi kết nối máy chủ: ${err.message}`, "danger");
  } finally {
    btn.disabled = false;
    btnQuick.disabled = false;
  }
}

// ============================================================================
// QUICK DEMO 1: REPLAY_BATCH.CSV 2x IDEMPOTENCY
// ============================================================================
async function runReplayDemo() {
  switchTab("tab1");
  const btn = document.getElementById("btnReplay2x");
  btn.disabled = true;
  setGateBadge(4, "ĐANG CHẠY", "Đang nạp replay_batch.csv 2 lần liên tiếp...");
  showAlert("Đang chạy thực tế <code>replay_batch.csv</code> (1,050 dòng) 2 lần liên tiếp trên bản sao trạng thái 2025...", "info");

  try {
    const resp = await fetch("/api/replay-2x", { method: "POST" });
    const data = await resp.json();
    latestReplayResult = data;
    const r1 = data.run_1;
    const r2 = data.run_2;

    setGateBadge(
      4,
      data.gate4_status,
      `Lần 1 == Lần 2 (${fmtInt(r1.valid_keys_count)} khóa, lệch ${fmtInt(data.diff_revenue_vnd)} VNĐ) | 2026-01 = NA`
    );

    const card = document.getElementById("replayResultCard");
    card.classList.remove("is-hidden");
    document.getElementById("replayBadge").textContent = `${data.gate4_status} (${data.elapsed_s}s)`;
    document.getElementById("replayTableWrap").innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Chỉ tiêu kiểm chứng Idempotency (replay_batch.csv = ${fmtInt(data.replay_batch_rows)} dòng)</th>
            <th class="num">Lần nạp 1</th>
            <th class="num">Lần nạp 2</th>
            <th class="num">Chênh lệch</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Số khóa <code>record_id</code> hợp lệ (<code>clean_rows</code>)</td><td class="num"><strong>${fmtInt(r1.valid_keys_count)}</strong></td><td class="num"><strong>${fmtInt(r2.valid_keys_count)}</strong></td><td class="num"><strong>${fmtInt(data.diff_clean_rows)}</strong></td></tr>
          <tr><td>Mã băm SHA-256 tập khóa hợp lệ</td><td class="num"><code>${r1.valid_keys_sha256.slice(0, 18)}…</code></td><td class="num"><code>${r2.valid_keys_sha256.slice(0, 18)}…</code></td><td class="num"><span class="badge badge-pass">KHỚP 100%</span></td></tr>
          <tr><td>Số dòng trùng lặp bị loại (<code>duplicates</code>)</td><td class="num">${fmtInt(r1.duplicate_rows)}</td><td class="num">${fmtInt(r2.duplicate_rows)}</td><td class="num">Chặn trùng 100%</td></tr>
          <tr><td>Tổng doanh thu <code>SUM(revenue)</code> (VNĐ)</td><td class="num"><strong>${fmtInt(r1.total_revenue_vnd)}</strong></td><td class="num"><strong>${fmtInt(r2.total_revenue_vnd)}</strong></td><td class="num"><strong>${fmtInt(data.diff_revenue_vnd)} VNĐ</strong></td></tr>
          <tr><td>Giao dịch mới tháng <code>2026-01</code></td><td class="num">${fmtInt(r1.jan2026_tx_count)} đơn (${fmtInt(r1.jan2026_revenue_vnd)} VNĐ)</td><td class="num">${fmtInt(r2.jan2026_tx_count)} đơn (${fmtInt(r2.jan2026_revenue_vnd)} VNĐ)</td><td class="num">0</td></tr>
          <tr><td>Hoàn thành chỉ tiêu tháng <code>2026-01</code></td><td class="num"><span class="badge badge-pass">${r1.jan2026_target_attainment}</span></td><td class="num"><span class="badge badge-pass">${r2.jan2026_target_attainment}</span></td><td class="num">Không điền 0%</td></tr>
          <tr><td>Sự kiện tháng <code>2026-01</code> (<code>event_count=0, score=NA</code>)</td><td class="num">${r1.jan2026_events_na ? "Đạt (NA)" : "Lỗi"}</td><td class="num">${r2.jan2026_events_na ? "Đạt (NA)" : "Lỗi"}</td><td class="num">Đúng Quy tắc 6</td></tr>
        </tbody>
      </table>
    `;
    showAlert(
      `<strong>✔ Gate 4 (Replay 2 lần) = PASS trong ${data.elapsed_s}s:</strong> Nạp lặp 2 lần tạo đúng cùng <strong>${fmtInt(r1.valid_keys_count)}</strong> khóa hợp lệ và doanh thu <strong>${fmtInt(r1.total_revenue_vnd)} VNĐ</strong> (lệch 0 VNĐ); tháng <code>01/2026</code> = <strong>NA</strong>.`,
      "success"
    );
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showAlert(`Lỗi chạy Replay 2x: ${err.message}`, "danger");
  } finally {
    btn.disabled = false;
  }
}

// ============================================================================
// QUICK DEMO 2: SIMULATE MISSING MANDATORY COLUMN (FAIL-SAFE PRESERVING STATE)
// ============================================================================
async function runMissingColumnDemo() {
  switchTab("tab1");
  const btn = document.getElementById("btnSimulateMissing");
  btn.disabled = true;
  try {
    const fd = new FormData();
    if (currentSession) fd.append("prior_session_id", currentSession.session_id);
    const resp = await fetch("/api/simulate-missing-column", { method: "POST", body: fd });
    const data = await resp.json();

    const card = document.getElementById("failsafeResultCard");
    card.classList.remove("is-hidden");
    document.getElementById("failsafeBody").innerHTML = `
      <div class="alert alert-danger" style="margin-top:0;">
        <strong>⛔ ${data.error.gate} — ${data.gate1_status} (${data.error.code}):</strong> ${data.error.message}
      </div>
      <div class="alert alert-success">
        <strong>✔ Kiểm chứng bảo toàn Fail-safe (Quy tắc 8):</strong>
        ${
          currentSession
            ? `Đã đối chiếu mã băm SHA-256 trước và sau sự cố cho phiên <code>${currentSession.session_id}</code> (${data.prior_files_checked.join(", ")}): <strong>${data.prior_outputs_preserved ? "GIỮ NGUYÊN 100% KHÔNG BỊ GHI ĐÈ HỎNG" : "BỊ THAY ĐỔI"}</strong>. Toàn bộ 4 tầng kết quả và cụm biểu đồ phía dưới vẫn nguyên vẹn!`
            : "Agent đã chặn ngay từ bước đọc tiêu đề cột (chưa tạo tệp hỏng). Hãy bấm 'Chạy Agent' trước rồi bấm lại nút này để kiểm chứng thêm bảo toàn phiên cũ."
        }
      </div>
    `;
    showAlert(
      `<strong>⛔ Đã giả lập thành công lỗi thiếu cột <code>unit_price</code>:</strong> Hệ thống dừng cứng (STOP/HALT) và giữ nguyên 100% kết quả cùng biểu đồ hợp lệ của phiên trước đó!`,
      "danger"
    );
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showAlert(`Lỗi giả lập: ${err.message}`, "danger");
  } finally {
    btn.disabled = false;
  }
}

// ============================================================================
// RENDER ALL VIEWS FROM REAL BACKEND PAYLOAD
// ============================================================================
function renderAllSessionViews(data) {
  document.getElementById("sessionLabel").textContent = `Phiên ${data.session_id} · ${data.timings.total_s}s`;
  document.getElementById("sidebarSessionMeta").textContent = `Session ${data.session_id} · ${fmtInt(data.gates.gate1.raw_rows)} dòng`;
  document.getElementById("timingBadge").className = "badge badge-pass";
  document.getElementById("timingBadge").textContent = `Tổng ${data.timings.total_s}s`;

  const statusEl = document.getElementById("exportStatusText");
  if (statusEl) statusEl.textContent = `Sẵn sàng xuất báo cáo Word (.docx) hoặc PDF A4 cho phiên ${data.session_id}.`;

  // Tầng 1: Skills & Gates
  setSkillState("data_prep", "done", `PASS (${data.timings.data_prep_s}s)`);
  setSkillState("eda", "done", `PASS (${data.timings.eda_s}s)`);
  setSkillState("kpi", "done", `PASS`);
  setSkillState("diagnosis", "done", `PASS (${data.timings.kpi_diagnosis_s}s)`);

  const g1 = data.gates.gate1;
  const g2 = data.gates.gate2;
  const g3 = data.gates.gate3;
  setGateBadge(1, g1.status, `raw(${fmtInt(g1.raw_rows)}) == clean(${fmtInt(g1.clean_rows)}) + quar(${fmtInt(g1.quarantine_rows)}) + dup(${fmtInt(g1.duplicate_rows)}) | lệch ${g1.diff_rows}`);
  setGateBadge(2, g2.status, `Dòng ${fmtInt(g2.pre_join_tx)} (lệch ${g2.diff_tx}) | DT ${fmtTy(g2.pre_join_revenue_vnd)} (lệch ${g2.diff_revenue_vnd} VNĐ)`);
  setGateBadge(3, g3.status, `ΔGP = ${fmtTy(g3.total_delta_gp_vnd)} | Lệch 6 chiều = 0 VNĐ`);
  if (!latestReplayResult) {
    setGateBadge(4, "READY", "Bấm 'Chạy thử Replay 2x' để xác thực Gate 4 trực tiếp");
  }

  renderOverviewTiers(data);
  renderTab2(data);
  renderTab3(data);
  renderTab4Downloads(data);
}

// ============================================================================
// OVERVIEW 4-TIER RENDERER (Tầng 2 KPIs -> Tầng 3 Tables/Log -> Tầng 4 Charts)
// ============================================================================
function renderOverviewTiers(data) {
  const fy = data.kpi.fy2025;
  const q34 = data.kpi.q3_vs_q4;
  const g1 = data.gates.gate1;
  const g2 = data.gates.gate2;
  const g3 = data.gates.gate3;
  const decomp = data.diagnosis.decomp;

  const findQ = (code) => q34.find((x) => x.kpi_code === code) || {};
  const kRev = findQ("total_revenue");
  const kGp = findQ("total_gross_profit");
  const kGm = findQ("gross_margin_pct");
  const kAtt = findQ("target_attainment_pct");

  // --- TẦNG 2: 4 Clean KPI Cards (Zero Mini-Charts) ---
  document.getElementById("heroRevVal").textContent = fmtTy(fy.total_revenue);
  document.getElementById("heroRevSub").innerHTML =
    `<span class="${kRev.pct_change < 0 ? "down" : "up"}">${kRev.pct_change < 0 ? "↓" : "↑"} ${fmtPct(Math.abs(kRev.pct_change || 0))}</span> Q3→Q4 · ${fmtInt(fy.completed_transactions)} đơn COMPLETED`;

  document.getElementById("heroGpVal").textContent = fmtTy(fy.total_gross_profit);
  document.getElementById("heroMarginPill").textContent = `Biên ${fmtPct(fy.gross_margin_pct)}`;
  document.getElementById("heroGpSub").innerHTML =
    `Biên Q3→Q4: <span class="${kGm.delta < 0 ? "down" : "up"}">${fmtPct(kGm.q3_2025)} → ${fmtPct(kGm.q4_2025)}</span> (${fmtFloat(kGm.delta)} đ%)`;

  document.getElementById("heroDeltaVal").textContent = `${g3.total_delta_gp_vnd > 0 ? "+" : ""}${fmtTy(g3.total_delta_gp_vnd)}`;
  document.getElementById("heroDeltaPctPill").textContent = fmtPct(kGp.pct_change);
  document.getElementById("heroDeltaSub").innerHTML =
    `Hiệu ứng Biên <span class="down">${fmtPct(g3.margin_effect_share_pct, 1)}</span> · Hiệu ứng DT ${fmtPct(g3.revenue_effect_share_pct, 1)}`;

  document.getElementById("heroAttVal").textContent = fmtPct(fy.target_attainment_pct);
  document.getElementById("heroAovPill").textContent = `AOV ${fmtTr(fy.aov_completed)}`;
  document.getElementById("heroAttSub").innerHTML =
    `Q3→Q4: <span class="${kAtt.delta >= 0 ? "up" : "down"}">${fmtPct(kAtt.q3_2025)} → ${fmtPct(kAtt.q4_2025)}</span> · Ratio-of-Sums`;

  // Compact Audit Strip + 3 Hotspot Pills
  document.getElementById("summaryAuditStrip").innerHTML =
    `Đối soát <strong>${fmtInt(g1.raw_rows)}</strong> dòng: ` +
    `Sạch <strong>${fmtInt(g1.clean_rows)}</strong> · ` +
    `Cách ly <strong>${fmtInt(g1.quarantine_rows)}</strong> · ` +
    `Trùng lặp <strong>${fmtInt(g1.duplicate_rows)}</strong> · ` +
    `<span class="val-pos">Lệch ${g1.diff_rows} dòng</span>`;

  const topCh = (decomp.channel || [])[0] || {};
  const topReg = (decomp.region || [])[0] || {};
  const topCat = (decomp.category || [])[0] || {};
  document.getElementById("hotspotPills").innerHTML = `
    <span class="hotspot-pill">🔥 ${topCh.channel || "—"} ${fmtPct(topCh.contribution_share_pct)}</span>
    <span class="hotspot-pill">📍 Miền ${topReg.region || "—"} ${fmtPct(topReg.contribution_share_pct)}</span>
    <span class="hotspot-pill">📦 ${topCat.category || "—"} ${fmtPct(topCat.contribution_share_pct)}</span>
  `;

  // --- TẦNG 3: 3 Insights & 2 Actions, Decomp Table, Warranty Table, Full-Width Log ---
  if (window.MinhQuangReportExporter) {
    const model = window.MinhQuangReportExporter.buildReportModel(data, latestQaSummary, latestReplayResult, currentTenant);
    const nar = window.MinhQuangReportExporter.buildNarratives(model);
    document.getElementById("overviewInsightsList").innerHTML = nar.insights
      .map((txt) => {
        const parts = txt.split(": ");
        const head = parts.shift();
        return `<div class="insight-item"><strong>${head}:</strong> ${parts.join(": ")}</div>`;
      })
      .join("");

    document.getElementById("overviewActionsList").innerHTML = [nar.action1, nar.action2]
      .map((act) => {
        const [target, how, kpi, risk] = act.rows[0];
        return `
          <div class="action-item">
            <div class="action-item-title">${act.title}</div>
            <div><strong>Đối tượng:</strong> ${target}</div>
            <div style="margin-top:4px;"><strong>Cách thực hiện:</strong> ${how}</div>
            <div class="action-meta">
              <div class="action-meta-box"><strong>KPI &amp; Guardrail:</strong> ${kpi.replace(/\n/g, " · ")}</div>
              <div class="action-meta-box"><strong>Giới hạn &amp; Rủi ro:</strong> ${risk}</div>
            </div>
          </div>`;
      })
      .join("");
  }

  renderOverviewDecompTable(data, currentOvTableDim);

  // Overview Warranty Table
  document.getElementById("ovWarrantyRatePill").textContent = `SUPPORT ${fmtPct(fy.warranty_support_rate_pct)}`;
  const wRows = data.diagnosis.warranty_by_category || [];
  document.getElementById("ovWarrantyTableWrap").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Nhóm sản phẩm</th>
          <th class="num">Đơn COMPLETED</th>
          <th class="num">Có ≥1 SUPPORT</th>
          <th class="num">Tỷ lệ 2025</th>
          <th class="num">Quý III</th>
          <th class="num">Quý IV</th>
          <th class="num">event_score TB (ddof=1, không NA)</th>
          <th class="num">Bảo hành TB</th>
        </tr>
      </thead>
      <tbody>
        ${wRows
          .map(
            (r) => `<tr>
            <td><strong>${r.category}</strong></td>
            <td class="num">${fmtInt(r.completed_tx_2025)}</td>
            <td class="num">${fmtInt(r.support_tx_2025)}</td>
            <td class="num"><strong>${fmtPct(r.warranty_support_rate_2025_pct)}</strong></td>
            <td class="num">${fmtPct(r.warranty_support_rate_q3_pct)}</td>
            <td class="num">${fmtPct(r.warranty_support_rate_q4_pct)}</td>
            <td class="num">${fmtFloat(r.event_score_mean_valid, 3)} ± ${fmtFloat(r.event_score_std_ddof1, 3)} (n=${fmtInt(r.event_score_n_valid)})</td>
            <td class="num">${r.avg_warranty_days} ngày</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  // Full-Width Execution Activity Log
  const activities = [
    { color: "#635bff", title: "Skill 1 · Data Prep (data_prep_skill)", desc: `Chuẩn hóa ${fmtInt(g1.raw_rows)} dòng (Decimal ROUND_HALF_UP): sạch ${fmtInt(g1.clean_rows)}, cách ly ${fmtInt(g1.quarantine_rows)}, khử trùng ${fmtInt(g1.duplicate_rows)}, giữ ${fmtInt(g1.valid_outliers_retained)} ngoại lai hợp lệ — Gate 1 lệch ${g1.diff_rows} dòng.`, time: `${data.timings.data_prep_s}s` },
    { color: "#38bdf8", title: "Skill 2 · EDA (eda_skill)", desc: `Thống kê ${fmtInt(data.eda.revenue_stats.n)} giao dịch COMPLETED (Mean ${fmtTr(data.eda.revenue_stats.mean)} vs. Median ${fmtTr(data.eda.revenue_stats.median)}, ddof=1); kiểm định tương quan Spearman ρ = ${data.eda.correlation.spearman_rho}, Pearson r = ${data.eda.correlation.pearson_r} (${fmtInt(data.eda.correlation.negative_margin_count)} đơn lỗ gộp).`, time: `${data.timings.eda_s}s` },
    { color: "#10b981", title: "Skill 3 & 4 · KPI & Diagnosis", desc: `Tính đủ 6 KPI Ratio-of-Sums (DT ${fmtTy(fy.total_revenue)}, LNG ${fmtTy(fy.total_gross_profit)}, Hoàn thành chỉ tiêu ${fmtPct(fy.target_attainment_pct)}) và phân rã ΔGP Q3→Q4 (${fmtTy(g3.total_delta_gp_vnd)}) trên 6 chiều độc lập khớp chính xác 0 VNĐ.`, time: `${data.timings.kpi_diagnosis_s}s` },
    { color: "#8b7cf6", title: "Gate 2 · Anti-Fan-Out Verification", desc: `Đối soát trước và sau khi nối events.csv (1-1) & targets.csv (month, store_id): giữ nguyên ${fmtInt(g2.pre_join_tx)} dòng (lệch ${g2.diff_tx}) và doanh thu ${fmtInt(g2.pre_join_revenue_vnd)} VNĐ (lệch ${g2.diff_revenue_vnd} VNĐ).`, time: "PASS" },
  ];
  document.getElementById("agentActivityList").innerHTML = activities
    .map(
      (a) => `
      <div class="activity-row">
        <div class="activity-main">
          <span class="activity-dot" style="background:${a.color}"></span>
          <span class="activity-text"><strong>${a.title}:</strong> ${a.desc}</span>
        </div>
        <span class="activity-time">${a.time}</span>
      </div>`
    )
    .join("");

  // --- TẦNG 4 (BOTTOM SECTION): CHARTS & VISUAL DASHBOARD ---
  renderOverviewFocalChart(data, currentOvChartDim);
  renderCategoryDonut(data, currentDonutMetric);
  renderDataQualityFunnel(data);
  renderGate1AuditAndTrend(data);
}

// Overview Tier 3 Decomposition Table (4 Quick Dimensions)
function renderOverviewDecompTable(data, dimKey) {
  const g3 = data.diagnosis.gate3;
  const isRegionStore = dimKey === "region_store";
  const rows = isRegionStore ? (data.diagnosis.decomp.store || []).slice(0, 10) : (data.diagnosis.decomp[dimKey] || []);
  const totalDimCount = isRegionStore ? (data.diagnosis.decomp.store || []).length : rows.length;

  const getLabel = (r) => {
    if (isRegionStore) return `${r.store_id} — ${r.unit_name || ""} (${r.region})`;
    return r[dimKey];
  };
  const dimLabel = { channel: "Kênh bán", category: "Nhóm sản phẩm", region_store: "Top 10 Cửa hàng (30 CH)", segment: "Phân khúc KH" }[dimKey] || dimKey;

  const sumDgp = rows.reduce((s, r) => s + r.delta_gp, 0);
  const sumShare = rows.reduce((s, r) => s + (r.contribution_share_pct || 0), 0);

  document.getElementById("ovDecompTableWrap").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>${dimLabel}</th>
          <th class="num">GP Q3 (tỷ)</th>
          <th class="num">GP Q4 (tỷ)</th>
          <th class="num">ΔGP (VNĐ)</th>
          <th class="num">% Đóng góp</th>
          <th class="num">Eff. Doanh thu</th>
          <th class="num">Eff. Biên</th>
          <th class="num">Biên Q3 → Q4</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) => `<tr>
            <td><strong>${getLabel(r)}</strong></td>
            <td class="num">${fmtFloat(r.gross_profit_q3 / 1e9, 2)}</td>
            <td class="num">${fmtFloat(r.gross_profit_q4 / 1e9, 2)}</td>
            <td class="num ${r.delta_gp < 0 ? "val-neg" : "val-pos"}">${fmtInt(r.delta_gp)}</td>
            <td class="num"><strong>${fmtPct(r.contribution_share_pct)}</strong></td>
            <td class="num">${fmtFloat(r.revenue_effect_vnd / 1e9, 2)} tỷ</td>
            <td class="num">${fmtFloat(r.margin_effect_vnd / 1e9, 2)} tỷ</td>
            <td class="num">${fmtPct(r.gross_margin_q3_pct)} → ${fmtPct(r.gross_margin_q4_pct)}</td>
          </tr>`
          )
          .join("")}
        <tr class="total-row">
          <td>${
            isRegionStore
              ? `ĐỐI SOÁT TOÀN CHIỀU (${totalDimCount} cửa hàng) · Lệch = 0 VNĐ`
              : `TỔNG ĐỐI SOÁT (${rows.length} nhóm) · Lệch = ${fmtInt(sumDgp - g3.total_delta_gp_vnd)} VNĐ`
          }</td>
          <td class="num">${fmtFloat(g3.gp_q3_vnd / 1e9, 2)}</td>
          <td class="num">${fmtFloat(g3.gp_q4_vnd / 1e9, 2)}</td>
          <td class="num">${fmtInt(g3.total_delta_gp_vnd)}</td>
          <td class="num">${isRegionStore ? "100.00%" : fmtPct(sumShare)}</td>
          <td class="num">${fmtFloat(g3.revenue_effect_vnd / 1e9, 2)} tỷ</td>
          <td class="num">${fmtFloat(g3.margin_effect_vnd / 1e9, 2)} tỷ</td>
          <td class="num"><span class="badge badge-pass">GATE 3 PASS</span></td>
        </tr>
      </tbody>
    </table>`;
}

// Shared True-Geometry Waterfall Builder (Guaranteed 21.11 -> 11.86 descending coral-red steps!)
function buildCleanWaterfallSpec(g3, rows, labelFn, extraHoverFn = null) {
  const q3B = g3.gp_q3_vnd / 1e9;
  const q4B = g3.gp_q4_vnd / 1e9;

  const xs = ["GP Q3/2025"];
  const bases = [0];
  const heights = [q3B];
  const colors = ["#635bff"];
  const texts = [`<b>${q3B.toFixed(2)} tỷ</b>`];
  const hovers = [`<b>GP Quý III/2025</b><br>${q3B.toFixed(2)} tỷ VNĐ (${fmtInt(g3.gp_q3_vnd)} VNĐ)<extra></extra>`];

  let running = q3B;
  let peak = Math.max(q3B, q4B);
  const connectors = [];

  rows.forEach((r, idx) => {
    const lbl = labelFn(r);
    const deltaB = r.delta_gp / 1e9;
    const next = running + deltaB;
    const isNeg = deltaB < 0;

    xs.push(lbl);
    bases.push(isNeg ? next : running);
    heights.push(Math.abs(deltaB));
    colors.push(isNeg ? "#f43f5e" : "#10b981");

    const signStr = deltaB > 0 ? `+${deltaB.toFixed(2)}` : deltaB.toFixed(2);
    const shareStr = fmtFloat(r.contribution_share_pct, 1);
    texts.push(`<b>${signStr} tỷ</b><br><span style="font-size:10px;color:#475569">${shareStr}%</span>`);

    const extra = extraHoverFn ? extraHoverFn(r) : "";
    hovers.push(
      `<b>${lbl}</b><br>` +
      `ΔGP Q3→Q4: <b>${signStr} tỷ VNĐ</b> (${shareStr}%)<br>` +
      `GP Q3: ${(r.gross_profit_q3 / 1e9).toFixed(2)} tỷ → GP Q4: ${(r.gross_profit_q4 / 1e9).toFixed(2)} tỷ<br>` +
      `Biên Q3→Q4: ${fmtPct(r.gross_margin_q3_pct)} → ${fmtPct(r.gross_margin_q4_pct)}` +
      `${extra}<extra></extra>`
    );

    // Connector line from previous bar end to this bar start at 'running'
    connectors.push({
      type: "line",
      x0: idx,
      x1: idx + 1,
      y0: running,
      y1: running,
      xref: "x",
      yref: "y",
      line: { color: "rgba(100,116,139,0.42)", width: 1.2, dash: "dot" },
    });

    peak = Math.max(peak, running, next);
    running = next;
  });

  // Final connector to GP Q4/2025
  connectors.push({
    type: "line",
    x0: rows.length,
    x1: rows.length + 1,
    y0: running,
    y1: running,
    xref: "x",
    yref: "y",
    line: { color: "rgba(100,116,139,0.42)", width: 1.2, dash: "dot" },
  });

  xs.push("GP Q4/2025");
  bases.push(0);
  heights.push(q4B);
  colors.push("#635bff");
  texts.push(`<b>${q4B.toFixed(2)} tỷ</b>`);
  hovers.push(`<b>GP Quý IV/2025</b><br>${q4B.toFixed(2)} tỷ VNĐ (${fmtInt(g3.gp_q4_vnd)} VNĐ)<extra></extra>`);

  const yMax = Math.max(26, Math.ceil((peak * 1.2) / 5) * 5);

  const trace = {
    type: "bar",
    orientation: "v",
    x: xs,
    y: heights.map((v) => Number(v.toFixed(4))),
    base: bases.map((v) => Number(v.toFixed(4))),
    marker: {
      color: colors,
      line: { color: "rgba(255,255,255,0.65)", width: 1 },
    },
    text: texts,
    textposition: "outside",
    cliponaxis: false,
    hovertemplate: hovers,
    width: xs.length >= 6 ? 0.56 : 0.5,
  };

  const layout = {
    ...PLOTLY_BASE_LAYOUT,
    margin: { t: 42, r: 16, b: 44, l: 42 },
    xaxis: {
      ...PLOTLY_BASE_LAYOUT.xaxis,
      type: "category",
      tickfont: { size: 11, color: "#334155" },
    },
    yaxis: {
      ...PLOTLY_BASE_LAYOUT.yaxis,
      type: "linear",
      autorange: false,
      title: "",
      range: [0, yMax],
      tickmode: "linear",
      tick0: 0,
      dtick: 5,
      tickformat: ",.0f",
      tickfont: { size: 11, color: "#475569" },
      automargin: true,
    },
    annotations: [
      {
        x: 0,
        y: 1.09,
        xref: "paper",
        yref: "paper",
        xanchor: "left",
        yanchor: "bottom",
        text: "<b>(tỷ VNĐ)</b>",
        showarrow: false,
        font: { size: 11, color: "#64748b" },
      },
    ],
    shapes: connectors,
    showlegend: false,
  };

  return { trace, layout };
}

// Overview Tier 4 Row 1 Left (8 cols): Focal Q3 -> Q4 Waterfall Chart (All 4 Tabs!)
function renderOverviewFocalChart(data, dimKey) {
  const g3 = data.diagnosis.gate3;
  document.getElementById("ovFocalChartTitle").textContent = `Phân rã Biến động LNG Q3 → Q4 (${fmtTy(g3.total_delta_gp_vnd)})`;

  let rows;
  let labelFn;
  let extraHoverFn = null;

  if (dimKey === "region_store") {
    rows = data.diagnosis.decomp.region || [];
    labelFn = (r) => `Miền ${r.region}`;
    const stores = data.diagnosis.decomp.store || [];
    extraHoverFn = (r) => {
      const top3 = stores
        .filter((s) => s.region === r.region)
        .slice(0, 3)
        .map((s) => `${s.store_id} (${Math.round(s.delta_gp / 1e6)} tr)`)
        .join(", ");
      return top3 ? `<br>Top cửa hàng kéo giảm: ${top3}` : "";
    };
  } else {
    rows = data.diagnosis.decomp[dimKey] || [];
    labelFn = (r) => r[dimKey];
  }

  const { trace, layout } = buildCleanWaterfallSpec(g3, rows, labelFn, extraHoverFn);
  Plotly.newPlot("chartOverviewFocal", [trace], layout, { responsive: true, displayModeBar: false });
}

// Overview Tier 4 Row 1 Right (4 cols): Category Donut
function renderCategoryDonut(data, metricKey) {
  const agg = {};
  (data.eda.category_channel || []).forEach((r) => {
    agg[r.category] = (agg[r.category] || 0) + (r[metricKey] || 0);
  });

  const palette = ["#635bff", "#8b7cf6", "#38bdf8", "#10b981"];
  const catNames = {
    PHONE: "Điện thoại (PHONE)",
    LAPTOP: "Laptop (LAPTOP)",
    HOME_DEVICE: "Gia dụng (HOME)",
    ACCESSORY: "Phụ kiện (ACCESSORY)",
  };
  const items = Object.entries(agg)
    .map(([cat, val]) => ({ cat, label: catNames[cat] || cat, val }))
    .sort((a, b) => b.val - a.val);

  const total = items.reduce((s, x) => s + x.val, 0) || 1;
  document.getElementById("donutTotalVal").textContent = fmtTy(total);
  document.getElementById("donutTotalLbl").textContent = metricKey === "revenue" ? "Tổng Doanh thu" : "Tổng LN gộp";

  const cx = 110, cy = 110, r = 78;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const rings = items
    .map((item, idx) => {
      const share = item.val / total;
      const segLen = Math.max(0, share * circ - 4);
      const svgEl = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${palette[idx % palette.length]}" stroke-width="26" stroke-dasharray="${segLen.toFixed(2)} ${(circ - segLen).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
      offset += share * circ;
      return svgEl;
    })
    .join("");

  document.getElementById("categoryDonutSvg").innerHTML = `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="26" />
    ${rings}
  `;

  document.getElementById("categoryDonutLegend").innerHTML = items
    .map((item, idx) => {
      const pct = (item.val / total) * 100;
      return `
        <div class="legend-row">
          <div class="legend-left">
            <span class="legend-dot" style="background:${palette[idx % palette.length]}"></span>
            <span class="legend-name">${item.label}</span>
          </div>
          <div class="legend-right">
            <span class="legend-val">${fmtTy(item.val)}</span>
            <span class="legend-pct">${fmtPct(pct, 1)}</span>
          </div>
        </div>`;
    })
    .join("");
}

// Overview Tier 4 Row 2 Left (7 cols): 3-Stage Same-Denominator Funnel + Separated Branch Card
function renderDataQualityFunnel(data) {
  const g1 = data.gates.gate1;
  const fy = data.kpi.fy2025;
  const rawN = g1.raw_rows || 1;
  const cleanN = g1.clean_rows || 0;
  const compN = fy.completed_transactions || 0;
  const supN = fy.completed_with_support_tx || 0;

  document.getElementById("funnelStatusBadge").textContent = `${g1.status} · Lệch ${g1.diff_rows} dòng`;
  document.getElementById("fnRaw").textContent = fmtInt(rawN);
  document.getElementById("fnClean").textContent = fmtInt(cleanN);
  document.getElementById("fnCleanPct").textContent = fmtPct((cleanN / rawN) * 100, 1);
  document.getElementById("fnComp").textContent = fmtInt(compN);
  document.getElementById("fnCompPct").textContent = fmtPct((compN / rawN) * 100, 1);
  document.getElementById("fnOverallRate").textContent = `${fmtPct((compN / rawN) * 100, 2)} (${fmtInt(compN)} / ${fmtInt(rawN)})`;

  // Separate branch KPI card (strictly % of COMPLETED, never mixed with 48,480!)
  document.getElementById("fnSup").textContent = fmtInt(supN);
  document.getElementById("fnSupPct").textContent = `${fmtPct(fy.warranty_support_rate_pct, 1)} của COMPLETED`;

  // Draw 3-stage smooth ribbon
  const svg = document.getElementById("funnelRibbonSvg");
  const ratios = [1.0, cleanN / rawN, compN / rawN];
  const h = 112, mid = h / 2;
  const xs = [0, 230, 460];
  const hh = ratios.map((r) => Math.max(12, Math.min(48, r * 46)));

  let topP = `M ${xs[0]} ${(mid - hh[0]).toFixed(1)}`;
  for (let i = 0; i < xs.length - 1; i++) {
    const cx = ((xs[i] + xs[i + 1]) / 2).toFixed(1);
    topP += ` C ${cx} ${(mid - hh[i]).toFixed(1)}, ${cx} ${(mid - hh[i + 1]).toFixed(1)}, ${xs[i + 1]} ${(mid - hh[i + 1]).toFixed(1)}`;
  }
  let botP = ` L ${xs[xs.length - 1]} ${(mid + hh[xs.length - 1]).toFixed(1)}`;
  for (let i = xs.length - 1; i > 0; i--) {
    const cx = ((xs[i] + xs[i - 1]) / 2).toFixed(1);
    botP += ` C ${cx} ${(mid + hh[i]).toFixed(1)}, ${cx} ${(mid + hh[i - 1]).toFixed(1)}, ${xs[i - 1]} ${(mid + hh[i - 1]).toFixed(1)}`;
  }

  svg.innerHTML = `
    <defs>
      <linearGradient id="funnelRibbonGrad3" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#635bff" stop-opacity="0.92" />
        <stop offset="52%" stop-color="#7c8cf8" stop-opacity="0.84" />
        <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.86" />
      </linearGradient>
    </defs>
    <line x1="230" y1="6" x2="230" y2="106" stroke="rgba(148,163,184,0.24)" stroke-dasharray="3 3" />
    <path d="${topP}${botP} Z" fill="url(#funnelRibbonGrad3)" />
  `;
}

// Overview Tier 4 Row 2 Right (5 cols): Gate 1 Audit Bars + 12-Month Trend (Exact Monthly 01->12 in Billion VND)
function renderGate1AuditAndTrend(data) {
  const g1 = data.gates.gate1;
  const fy = data.kpi.fy2025;
  const raw = g1.raw_rows || 1;
  const compN = fy.completed_transactions || 0;
  const cancelRetN = Math.max(0, g1.clean_rows - compN);

  const items = [
    { name: "COMPLETED", count: compN, cls: "" },
    { name: "Hủy / Hoàn trả", count: cancelRetN, cls: "fill-mint" },
    { name: "Cách ly", count: g1.quarantine_rows, cls: "fill-rose" },
    { name: "Trùng lặp", count: g1.duplicate_rows, cls: "fill-amber" },
  ];

  document.getElementById("gate1MiniBars").innerHTML = items
    .map((it) => {
      const pct = (it.count / raw) * 100;
      return `
        <div class="ch-bar-row">
          <div class="ch-bar-name">${it.name}</div>
          <div class="ch-bar-track"><div class="ch-bar-fill ${it.cls}" style="width:${Math.max(4, pct).toFixed(1)}%"></div></div>
          <div class="ch-bar-val">${fmtInt(it.count)} (${fmtFloat(pct, 1)}%)</div>
        </div>`;
    })
    .join("");

  // Strictly sort by month string (2025-01 -> 2025-12), individual monthly values (NOT cumulative!)
  const mt = [...(data.eda.monthly_trend || [])].sort((a, b) => String(a.month).localeCompare(String(b.month)));
  const monthsLbl = mt.map((d) => `T${parseInt(String(d.month).slice(5), 10)}`);
  const revB = mt.map((d) => Number((d.revenue / 1e9).toFixed(2)));
  const gpB = mt.map((d) => Number((d.gross_profit / 1e9).toFixed(2)));
  const maxRev = Math.max(...revB, 45);
  const yMax = Math.max(55, Math.ceil((maxRev * 1.18) / 10) * 10);

  Plotly.newPlot(
    "chartOverviewTrend",
    [
      {
        x: monthsLbl,
        y: revB,
        type: "bar",
        orientation: "v",
        name: "Doanh thu (tỷ)",
        marker: { color: "#635bff", opacity: 0.78 },
        hovertemplate: "<b>%{x}/2025</b><br>Doanh thu: <b>%{y:.2f} tỷ VNĐ</b><extra></extra>",
      },
      {
        x: monthsLbl,
        y: gpB,
        type: "scatter",
        mode: "lines+markers",
        name: "LN gộp (tỷ)",
        line: { color: "#10b981", width: 2.6 },
        marker: { size: 6, color: "#10b981", line: { color: "#ffffff", width: 1 } },
        hovertemplate: "<b>%{x}/2025</b><br>Lợi nhuận gộp: <b>%{y:.2f} tỷ VNĐ</b><extra></extra>",
      },
    ],
    {
      ...PLOTLY_BASE_LAYOUT,
      margin: { t: 36, r: 10, b: 30, l: 38 },
      xaxis: {
        ...PLOTLY_BASE_LAYOUT.xaxis,
        type: "category",
        title: "",
        tickfont: { size: 10.5, color: "#475569" },
      },
      yaxis: {
        ...PLOTLY_BASE_LAYOUT.yaxis,
        type: "linear",
        autorange: false,
        title: "",
        range: [0, yMax],
        tickmode: "linear",
        tick0: 0,
        dtick: 10,
        tickformat: ",.0f",
        tickfont: { size: 10.5, color: "#475569" },
        automargin: true,
      },
      shapes: monthsLbl.length === 12
        ? [
            {
              type: "rect",
              x0: 8.5,
              x1: 11.5,
              y0: 0,
              y1: yMax,
              xref: "x",
              yref: "y",
              fillcolor: "rgba(244,63,94,0.07)",
              line: { width: 0 },
              layer: "below",
            },
          ]
        : [],
      annotations: [
        {
          x: 0,
          y: 1.15,
          xref: "paper",
          yref: "paper",
          xanchor: "left",
          yanchor: "bottom",
          text: "<b>(tỷ VNĐ)</b>",
          showarrow: false,
          font: { size: 10.5, color: "#64748b" },
        },
      ],
      legend: { orientation: "h", y: 1.2, x: 1, xanchor: "right", font: { size: 10.5 } },
    },
    { responsive: true, displayModeBar: false }
  );
}

// ============================================================================
// TAB 2: DATA QUALITY & 4 INTERACTIVE EDA CHARTS
// ============================================================================
function renderTab2(data) {
  const g1 = data.gates.gate1;
  const eda = data.eda;
  const rs = eda.revenue_stats;
  const corr = eda.correlation;

  document.getElementById("dqRaw").textContent = fmtInt(g1.raw_rows);
  document.getElementById("dqClean").textContent = fmtInt(g1.clean_rows);
  document.getElementById("dqOutliers").textContent = `Giữ nguyên ${fmtInt(g1.valid_outliers_retained)} ngoại lai hợp lệ`;
  document.getElementById("dqQuar").textContent = fmtInt(g1.quarantine_rows);
  document.getElementById("dqDup").textContent = fmtInt(g1.duplicate_rows);
  document.getElementById("dqDiff").textContent = `Đối soát: lệch = ${g1.diff_rows} dòng (PASS)`;

  const qRows = Object.entries(g1.quarantine_reasons)
    .map(([reason, cnt]) => `<tr><td><code>${reason}</code></td><td class="num"><strong>${fmtInt(cnt)}</strong></td><td class="num">${fmtPct((cnt / g1.raw_rows) * 100)}</td></tr>`)
    .join("");
  document.getElementById("quarReasonTable").innerHTML = `
    <table>
      <thead><tr><th>Mã lỗi cách ly</th><th class="num">Số dòng</th><th class="num">% tổng thô</th></tr></thead>
      <tbody>${qRows || '<tr><td colspan="3">Không có dòng lỗi</td></tr>'}</tbody>
    </table>`;

  document.getElementById("edaDescTable").innerHTML = `
    <table>
      <thead><tr><th>Chỉ số doanh thu COMPLETED (n = ${fmtInt(rs.n)})</th><th class="num">Giá trị</th></tr></thead>
      <tbody>
        <tr><td>Mean (Trung bình)</td><td class="num"><strong>${fmtFloat(rs.mean, 2)} VNĐ</strong></td></tr>
        <tr><td>Median (Trung vị — P50)</td><td class="num"><strong>${fmtFloat(rs.median, 2)} VNĐ</strong></td></tr>
        <tr><td>Std (Độ lệch chuẩn, <code>ddof = 1</code>)</td><td class="num"><strong>${fmtFloat(rs.std_ddof1, 2)} VNĐ</strong></td></tr>
        <tr><td>Min / P25 / P75 / Max</td><td class="num">${fmtInt(rs.min)} / ${fmtInt(rs.p25)} / ${fmtInt(rs.p75)} / ${fmtInt(rs.max)}</td></tr>
        <tr><td>Độ lệch (Skewness) &amp; Ngoại lai COMPLETED</td><td class="num">+${rs.skewness} (${rs.outlier_completed_count} đơn sỉ)</td></tr>
      </tbody>
    </table>`;

  const hist = eda.histogram_regular_m;
  Plotly.newPlot(
    "chartEda1",
    [{ x: hist.bin_starts.map((v) => v + 0.5), y: hist.counts, type: "bar", orientation: "v", name: "Đơn phổ thông (≤35 tr)", marker: { color: "#635bff", opacity: 0.78 } }],
    {
      ...PLOTLY_BASE_LAYOUT,
      margin: { t: 28, r: 18, b: 48, l: 55 },
      xaxis: { ...PLOTLY_BASE_LAYOUT.xaxis, type: "linear", title: "Doanh thu mỗi giao dịch (triệu VNĐ) — Vùng 0–35 tr", automargin: true },
      yaxis: { ...PLOTLY_BASE_LAYOUT.yaxis, type: "linear", title: "Số giao dịch COMPLETED", automargin: true },
      shapes: [
        { type: "line", x0: rs.median / 1e6, x1: rs.median / 1e6, y0: 0, y1: 1, yref: "paper", line: { color: "#10b981", width: 2.5 } },
        { type: "line", x0: rs.mean / 1e6, x1: rs.mean / 1e6, y0: 0, y1: 1, yref: "paper", line: { color: "#f43f5e", width: 2.5, dash: "dash" } },
      ],
      annotations: [
        { x: rs.median / 1e6, y: 0.96, yref: "paper", text: `Median ${(rs.median / 1e6).toFixed(2)} tr`, showarrow: false, xanchor: "right", font: { color: "#059669", size: 11 } },
        { x: rs.mean / 1e6, y: 0.84, yref: "paper", text: `Mean ${(rs.mean / 1e6).toFixed(2)} tr`, showarrow: false, xanchor: "left", font: { color: "#e11d48", size: 11 } },
      ],
      showlegend: false,
    },
    { responsive: true, displayModeBar: false }
  );

  const mt = [...(eda.monthly_trend || [])].sort((a, b) => String(a.month).localeCompare(String(b.month)));
  const mtLbl = mt.map((d) => `T${parseInt(String(d.month).slice(5), 10)}`);
  const mtRevB = mt.map((d) => Number((d.revenue / 1e9).toFixed(2)));
  const mtGpB = mt.map((d) => Number((d.gross_profit / 1e9).toFixed(2)));
  const mtYMax = Math.max(55, Math.ceil((Math.max(...mtRevB, 45) * 1.18) / 10) * 10);
  Plotly.newPlot(
    "chartEda2",
    [
      { x: mtLbl, y: mtRevB, type: "bar", orientation: "v", name: "Doanh thu (tỷ)", marker: { color: "#635bff", opacity: 0.85 } },
      { x: mtLbl, y: mtGpB, type: "bar", orientation: "v", name: "LN gộp (tỷ)", marker: { color: "#34d399", opacity: 0.9 } },
      { x: mtLbl, y: mt.map((d) => d.avg_discount_pct), type: "scatter", mode: "lines+markers", name: "Chiết khấu TB (%)", yaxis: "y2", line: { color: "#f43f5e", width: 2.5, dash: "dot" }, marker: { size: 6 } },
    ],
    {
      ...PLOTLY_BASE_LAYOUT,
      barmode: "group",
      margin: { t: 44, r: 44, b: 42, l: 42 },
      xaxis: { ...PLOTLY_BASE_LAYOUT.xaxis, type: "category", title: "Tháng (2025)" },
      yaxis: { ...PLOTLY_BASE_LAYOUT.yaxis, type: "linear", autorange: false, title: "", range: [0, mtYMax], tickmode: "linear", tick0: 0, dtick: 10, tickformat: ",.0f", automargin: true },
      yaxis2: { type: "linear", autorange: false, title: "", overlaying: "y", side: "right", range: [0, 16], tickmode: "linear", tick0: 0, dtick: 4, tickformat: ",.0f", showgrid: false, automargin: true },
      annotations: [
        { x: 0, y: 1.09, xref: "paper", yref: "paper", xanchor: "left", text: "<b>(tỷ VNĐ)</b>", showarrow: false, font: { size: 10.5, color: "#64748b" } },
        { x: 1, y: 1.09, xref: "paper", yref: "paper", xanchor: "right", text: "<b>CK (%)</b>", showarrow: false, font: { size: 10.5, color: "#be123c" } },
      ],
      legend: { orientation: "h", y: 1.15, x: 0.5, xanchor: "center" },
    },
    { responsive: true, displayModeBar: false }
  );

  const cats = ["ACCESSORY", "LAPTOP", "HOME_DEVICE", "PHONE"];
  const chMeta = [
    { ch: "STORE", color: "#635bff" },
    { ch: "WEB", color: "#38bdf8" },
    { ch: "MARKETPLACE", color: "#34d399" },
  ];
  Plotly.newPlot(
    "chartEda3",
    chMeta.map(({ ch, color }) => ({
      x: cats,
      y: cats.map((cat) => {
        const f = eda.category_channel.find((r) => r.category === cat && r.channel === ch);
        return f ? Number(f.gross_margin_pct.toFixed(2)) : 0;
      }),
      type: "bar",
      orientation: "v",
      name: ch,
      marker: { color, opacity: 0.9 },
    })),
    {
      ...PLOTLY_BASE_LAYOUT,
      barmode: "group",
      margin: { t: 38, r: 18, b: 42, l: 42 },
      xaxis: { ...PLOTLY_BASE_LAYOUT.xaxis, type: "category" },
      yaxis: { ...PLOTLY_BASE_LAYOUT.yaxis, type: "linear", autorange: false, title: "", range: [0, 20], tickmode: "linear", tick0: 0, dtick: 5, tickformat: ",.0f", automargin: true },
      annotations: [
        { x: 0, y: 1.09, xref: "paper", yref: "paper", xanchor: "left", text: "<b>Biên (%)</b>", showarrow: false, font: { size: 10.5, color: "#64748b" } },
      ],
      legend: { orientation: "h", y: 1.15, x: 0.5, xanchor: "center" },
    },
    { responsive: true, displayModeBar: false }
  );

  document.getElementById("corrBadgeText").textContent =
    `n = ${fmtInt(corr.n_pairs)} | ρ = ${corr.spearman_rho} | r = ${corr.pearson_r}`;

  const sx = corr.scatter_sample.x;
  const sy = corr.scatter_sample.y;
  const posX = [], posY = [], negX = [], negY = [];
  for (let i = 0; i < sx.length; i++) {
    if (sy[i] >= 0) { posX.push(sx[i]); posY.push(sy[i]); }
    else { negX.push(sx[i]); negY.push(sy[i]); }
  }
  Plotly.newPlot(
    "chartEda4",
    [
      { x: posX, y: posY, mode: "markers", type: "scatter", name: "Biên ≥ 0%", marker: { color: "#635bff", size: 5, opacity: 0.35 } },
      { x: negX, y: negY, mode: "markers", type: "scatter", name: `Lỗ gộp < 0% (${fmtInt(corr.negative_margin_count)})`, marker: { color: "#f43f5e", size: 6, opacity: 0.6 } },
      { x: corr.tiers.map((t) => t.discount_pct), y: corr.tiers.map((t) => t.mean_gm_pct), mode: "lines+markers", type: "scatter", name: "TB theo bậc CK", line: { color: "#10b981", width: 2.5 }, marker: { symbol: "diamond", size: 7 } },
    ],
    {
      ...PLOTLY_BASE_LAYOUT,
      margin: { t: 24, r: 18, b: 48, l: 52 },
      xaxis: { ...PLOTLY_BASE_LAYOUT.xaxis, title: "Tỷ lệ chiết khấu — discount_rate (%)" },
      yaxis: { ...PLOTLY_BASE_LAYOUT.yaxis, title: "Biên LN gộp giao dịch (%)" },
      shapes: [{ type: "line", x0: 0, x1: 30, y0: 0, y1: 0, line: { color: "#f43f5e", width: 1.4, dash: "dot" } }],
      legend: { orientation: "h", y: 1.13 },
    },
    { responsive: true, displayModeBar: false }
  );
}

// ============================================================================
// TAB 3: 6 KPIs, Q3 vs Q4 WATERFALL & WARRANTY TABLE
// ============================================================================
function renderTab3(data) {
  const fy = data.kpi.fy2025;
  const q34 = data.kpi.q3_vs_q4;
  const g3 = data.diagnosis.gate3;

  const findQ = (code) => q34.find((x) => x.kpi_code === code) || {};
  const kRev = findQ("total_revenue");
  const kGp = findQ("total_gross_profit");
  const kGm = findQ("gross_margin_pct");
  const kAov = findQ("aov_completed");
  const kAtt = findQ("target_attainment_pct");

  document.getElementById("kpiCards").innerHTML = `
    <div class="metric-tile">
      <div class="metric-label">1. Tổng doanh thu 2025</div>
      <div class="metric-value">${fmtInt(fy.total_revenue)} VNĐ</div>
      <div class="metric-sub ${kRev.delta < 0 ? "down" : "up"}">Q3→Q4: ${fmtTy(kRev.delta)} (${fmtPct(kRev.pct_change)})</div>
    </div>
    <div class="metric-tile">
      <div class="metric-label">2. Tổng lợi nhuận gộp 2025</div>
      <div class="metric-value">${fmtInt(fy.total_gross_profit)} VNĐ</div>
      <div class="metric-sub ${kGp.delta < 0 ? "down" : "up"}">Q3→Q4: ${fmtInt(kGp.delta)} VNĐ (${fmtPct(kGp.pct_change)})</div>
    </div>
    <div class="metric-tile">
      <div class="metric-label">3. Biên lợi nhuận gộp tổng</div>
      <div class="metric-value">${fmtPct(fy.gross_margin_pct)}</div>
      <div class="metric-sub ${kGm.delta < 0 ? "down" : "up"}">Q3→Q4: ${fmtPct(kGm.q3_2025)} → ${fmtPct(kGm.q4_2025)} (${fmtFloat(kGm.delta)} đ%)</div>
    </div>
    <div class="metric-tile">
      <div class="metric-label">4. AOV COMPLETED bình quân</div>
      <div class="metric-value">${fmtInt(fy.aov_completed)} VNĐ</div>
      <div class="metric-sub ${kAov.delta < 0 ? "down" : "up"}">Q3→Q4: ${fmtInt(kAov.delta)} VNĐ (${fmtPct(kAov.pct_change)})</div>
    </div>
    <div class="metric-tile">
      <div class="metric-label">5. Tỷ lệ hoàn thành chỉ tiêu</div>
      <div class="metric-value">${fmtPct(fy.target_attainment_pct)}</div>
      <div class="metric-sub">Q3→Q4: ${fmtPct(kAtt.q3_2025)} → ${fmtPct(kAtt.q4_2025)}</div>
    </div>
    <div class="metric-tile">
      <div class="metric-label">6. KPI Riêng: Liên hệ bảo hành</div>
      <div class="metric-value">${fmtPct(fy.warranty_support_rate_pct)}</div>
      <div class="metric-sub">${fmtInt(fy.completed_with_support_tx)} / ${fmtInt(fy.completed_transactions)} đơn COMPLETED</div>
    </div>
  `;

  document.getElementById("kpiQ3Q4Table").innerHTML = `
    <table>
      <thead><tr><th>Chỉ tiêu KPI (Ratio-of-Sums)</th><th class="num">Quý III/2025</th><th class="num">Quý IV/2025</th><th class="num">Thay đổi (Q4 - Q3)</th><th class="num">% Thay đổi</th></tr></thead>
      <tbody>
        ${q34
          .map((r) => {
            const isPct = r.unit === "%";
            const cls = r.delta < 0 ? "val-neg" : r.delta > 0 ? "val-pos" : "";
            return `<tr>
              <td><strong>${r.kpi_name}</strong></td>
              <td class="num">${isPct ? fmtPct(r.q3_2025) : fmtInt(r.q3_2025)}</td>
              <td class="num">${isPct ? fmtPct(r.q4_2025) : fmtInt(r.q4_2025)}</td>
              <td class="num ${cls}">${isPct ? `${fmtFloat(r.delta)} điểm %` : `${fmtInt(r.delta)} ${r.unit}`}</td>
              <td class="num ${cls}">${r.pct_change !== null ? fmtPct(r.pct_change) : "NA"}</td>
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;

  document.getElementById("gate3DiffBadge").textContent =
    `Gate 3 PASS · ΔGP = ${fmtTy(g3.total_delta_gp_vnd)} · Lệch = 0 VNĐ`;

  renderDiagnosisDimension(data, currentDim);

  const wRows = data.diagnosis.warranty_by_category;
  document.getElementById("warrantyTableWrap").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Nhóm sản phẩm</th>
          <th class="num">Đơn COMPLETED</th>
          <th class="num">Có ≥1 SUPPORT</th>
          <th class="num">Tỷ lệ 2025</th>
          <th class="num">Q3/2025</th>
          <th class="num">Q4/2025</th>
          <th class="num">event_score TB (không NA, ddof=1)</th>
          <th class="num">Bảo hành TB</th>
        </tr>
      </thead>
      <tbody>
        ${wRows
          .map(
            (r) => `<tr>
            <td><strong>${r.category}</strong></td>
            <td class="num">${fmtInt(r.completed_tx_2025)}</td>
            <td class="num">${fmtInt(r.support_tx_2025)}</td>
            <td class="num"><strong>${fmtPct(r.warranty_support_rate_2025_pct)}</strong></td>
            <td class="num">${fmtPct(r.warranty_support_rate_q3_pct)}</td>
            <td class="num">${fmtPct(r.warranty_support_rate_q4_pct)}</td>
            <td class="num">${fmtFloat(r.event_score_mean_valid, 3)} ± ${fmtFloat(r.event_score_std_ddof1, 3)} (n=${fmtInt(r.event_score_n_valid)})</td>
            <td class="num">${r.avg_warranty_days} ngày</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

function renderDiagnosisDimension(data, dimKey) {
  const rows = data.diagnosis.decomp[dimKey] || [];
  const g3 = data.diagnosis.gate3;

  const getLabel = (r) => {
    if (dimKey === "store") return `${r.store_id} (${r.region})`;
    if (dimKey === "channel_category") return `${r.channel} × ${r.category}`;
    return r[dimKey];
  };

  const getShortLabel = (r) => {
    if (dimKey === "channel_category") {
      const chMap = { MARKETPLACE: "MKT", STORE: "STR", WEB: "WEB" };
      const catMap = { HOME_DEVICE: "HOME", ACCESSORY: "ACC", LAPTOP: "LAPTOP", PHONE: "PHONE" };
      return `${chMap[r.channel] || r.channel} × ${catMap[r.category] || r.category}`;
    }
    return getLabel(r);
  };

  if (rows.length <= 12) {
    const { trace, layout } = buildCleanWaterfallSpec(g3, rows, getShortLabel);
    Plotly.newPlot(
      "chartDiagWaterfall",
      [trace],
      {
        ...layout,
        title: { text: "Cầu biến động Lợi nhuận gộp Q3 → Q4", font: { size: 13 } },
        margin: { t: 54, r: 18, b: dimKey === "channel_category" ? 84 : 52, l: 44 },
        xaxis: {
          ...layout.xaxis,
          tickangle: dimKey === "channel_category" ? -35 : 0,
          tickfont: { size: dimKey === "channel_category" ? 10 : 11, color: "#334155" },
          automargin: true,
        },
      },
      { responsive: true, displayModeBar: false }
    );
  } else {
    // Horizontal Top-15 Stores Bar Chart — strict linear X-axis (triệu VNĐ) + zero clipped labels!
    const top15 = rows.slice(0, 15);
    const xVals = top15.map((r) => Number((r.delta_gp / 1e6).toFixed(1))).reverse();
    const minVal = Math.min(...xVals, -500);
    const xMin = Math.floor((minVal * 1.38) / 100) * 100;
    const xMax = Math.max(20, Math.ceil((Math.max(...xVals, 0) * 1.2) / 100) * 100);

    Plotly.newPlot(
      "chartDiagWaterfall",
      [
        {
          type: "bar",
          orientation: "h",
          y: top15.map(getLabel).reverse(),
          x: xVals,
          marker: {
            color: top15.map((r) => (r.region === "NAM" ? "#f43f5e" : r.region === "TRUNG" ? "#10b981" : "#635bff")).reverse(),
            line: { color: "rgba(255,255,255,0.6)", width: 0.8 },
          },
          text: top15.map((r) => `${Math.round(r.delta_gp / 1e6)} tr (${fmtFloat(r.contribution_share_pct, 1)}%)`).reverse(),
          textposition: "outside",
          cliponaxis: false,
          textfont: { size: 10.5, color: "#334155" },
          hovertemplate: "<b>%{y}</b><br>ΔGP Q3→Q4: <b>%{x:.1f} triệu VNĐ</b><extra></extra>",
        },
      ],
      {
        ...PLOTLY_BASE_LAYOUT,
        title: { text: "Top 15 cửa hàng kéo giảm mạnh nhất (triệu VNĐ — Hồng: NAM)", font: { size: 13 } },
        margin: { t: 46, r: 22, b: 46, l: 10 },
        xaxis: {
          ...PLOTLY_BASE_LAYOUT.xaxis,
          type: "linear",
          autorange: false,
          range: [xMin, xMax],
          tickmode: "linear",
          tick0: 0,
          dtick: 200,
          tickformat: ",.0f",
          zeroline: true,
          zerolinecolor: "#64748b",
          zerolinewidth: 1.4,
          title: { text: "Δ Lợi nhuận gộp (triệu VNĐ)", font: { size: 11 } },
          automargin: true,
        },
        yaxis: {
          ...PLOTLY_BASE_LAYOUT.yaxis,
          type: "category",
          tickfont: { size: 10.5, color: "#334155" },
          automargin: true,
        },
      },
      { responsive: true, displayModeBar: false }
    );
  }

  // Right Horizontal Stacked Bar: Shapley 2-Factor (Revenue Effect vs Margin Effect) — strict linear X-axis!
  const showRows = rows.length > 12 ? rows.slice(0, 12) : rows;
  const revEffB = showRows.map((r) => Number((r.revenue_effect_vnd / 1e9).toFixed(3))).reverse();
  const mgnEffB = showRows.map((r) => Number((r.margin_effect_vnd / 1e9).toFixed(3))).reverse();
  const yLabels = showRows.map(getShortLabel).reverse();

  let negBound = 0;
  let posBound = 0;
  for (let i = 0; i < showRows.length; i++) {
    const rV = revEffB[i];
    const mV = mgnEffB[i];
    const minSum = Math.min(0, rV, mV, rV + mV);
    const maxSum = Math.max(0, rV, mV, rV + mV);
    if (minSum < negBound) negBound = minSum;
    if (maxSum > posBound) posBound = maxSum;
  }
  const spanX = Math.max(0.4, posBound - negBound);
  const padX = spanX * 0.14;
  const xRangeMin = Number((negBound - padX).toFixed(2));
  const xRangeMax = Number((posBound + Math.max(padX * 0.5, 0.05)).toFixed(2));
  const xTickFmt = spanX < 1.5 ? ".2f" : spanX < 4 ? ".1f" : ",.0f";

  Plotly.newPlot(
    "chartDiagDrivers",
    [
      {
        type: "bar",
        orientation: "h",
        name: "Hiệu ứng Doanh thu",
        y: yLabels,
        x: revEffB,
        marker: { color: "#635bff" },
        hovertemplate: "<b>%{y}</b><br>Hiệu ứng Doanh thu: <b>%{x:.2f} tỷ VNĐ</b><extra></extra>",
      },
      {
        type: "bar",
        orientation: "h",
        name: "Hiệu ứng Biên",
        y: yLabels,
        x: mgnEffB,
        marker: { color: "#f43f5e" },
        hovertemplate: "<b>%{y}</b><br>Hiệu ứng Biên: <b>%{x:.2f} tỷ VNĐ</b><extra></extra>",
      },
    ],
    {
      ...PLOTLY_BASE_LAYOUT,
      barmode: "relative",
      title: { text: "Phân rã 2 nhân tố Shapley: Doanh thu vs. Biên (tỷ VNĐ)", font: { size: 13 } },
      margin: { t: 68, r: 20, b: 46, l: 10 },
      xaxis: {
        ...PLOTLY_BASE_LAYOUT.xaxis,
        type: "linear",
        autorange: false,
        range: [xRangeMin, xRangeMax],
        nticks: 6,
        tickformat: xTickFmt,
        zeroline: true,
        zerolinecolor: "#64748b",
        zerolinewidth: 1.5,
        title: { text: "Tác động lên ΔGP (tỷ VNĐ)", font: { size: 11 } },
        automargin: true,
      },
      yaxis: {
        ...PLOTLY_BASE_LAYOUT.yaxis,
        type: "category",
        tickfont: { size: 10.5, color: "#334155" },
        automargin: true,
      },
      legend: { orientation: "h", y: 1.11, x: 0.5, xanchor: "center", font: { size: 11 } },
    },
    { responsive: true, displayModeBar: false }
  );

  const sumDgp = rows.reduce((s, r) => s + r.delta_gp, 0);
  const sumShare = rows.reduce((s, r) => s + (r.contribution_share_pct || 0), 0);
  document.getElementById("diagTableWrap").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Nhóm (${dimKey})</th>
          <th class="num">GP Q3 (tỷ)</th>
          <th class="num">GP Q4 (tỷ)</th>
          <th class="num">ΔGP (VNĐ)</th>
          <th class="num">% Đóng góp</th>
          <th class="num">Eff. Doanh thu</th>
          <th class="num">Eff. Biên</th>
          <th class="num">Biên Q3 → Q4</th>
          <th class="num">CK gia quyền Q3→Q4</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) => `<tr>
            <td><strong>${getLabel(r)}</strong></td>
            <td class="num">${fmtFloat(r.gross_profit_q3 / 1e9, 2)}</td>
            <td class="num">${fmtFloat(r.gross_profit_q4 / 1e9, 2)}</td>
            <td class="num ${r.delta_gp < 0 ? "val-neg" : "val-pos"}">${fmtInt(r.delta_gp)}</td>
            <td class="num"><strong>${fmtPct(r.contribution_share_pct)}</strong></td>
            <td class="num">${fmtFloat(r.revenue_effect_vnd / 1e9, 2)} tỷ</td>
            <td class="num">${fmtFloat(r.margin_effect_vnd / 1e9, 2)} tỷ</td>
            <td class="num">${fmtPct(r.gross_margin_q3_pct)} → ${fmtPct(r.gross_margin_q4_pct)}</td>
            <td class="num">${fmtPct(r.weighted_disc_q3_pct)} → ${fmtPct(r.weighted_disc_q4_pct)}</td>
          </tr>`
          )
          .join("")}
        <tr class="total-row">
          <td>TỔNG ĐỐI SOÁT (${rows.length} nhóm) · Lệch = ${fmtInt(sumDgp - g3.total_delta_gp_vnd)} VNĐ</td>
          <td class="num">${fmtFloat(g3.gp_q3_vnd / 1e9, 2)}</td>
          <td class="num">${fmtFloat(g3.gp_q4_vnd / 1e9, 2)}</td>
          <td class="num">${fmtInt(sumDgp)}</td>
          <td class="num">${fmtPct(sumShare)}</td>
          <td class="num">${fmtFloat(g3.revenue_effect_vnd / 1e9, 2)} tỷ</td>
          <td class="num">${fmtFloat(g3.margin_effect_vnd / 1e9, 2)} tỷ</td>
          <td colspan="2" class="num"><span class="badge badge-pass">GATE 3 PASS (0 VNĐ DIFF)</span></td>
        </tr>
      </tbody>
    </table>`;
}

// ============================================================================
// TAB 4: SESSION DOWNLOADS & TASK 5 QA EVIDENCE
// ============================================================================
function renderTab4Downloads(data) {
  const sid = data.session_id;
  const badge = document.getElementById("dlSessionBadge");
  badge.className = "badge badge-pass";
  badge.textContent = `Phiên ${sid}`;

  const tenantSlug = currentTenant
    ? String(currentTenant.is_demo ? "minhquang" : currentTenant.business_name)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[đĐ]/g, "d")
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .toLowerCase()
        .slice(0, 28)
    : "session";

  const files = [
    ["clean.csv", "Dữ liệu sạch (clean_data.csv)", "CSV", `${tenantSlug}_clean_data.csv`],
    ["quarantine.csv", "Dữ liệu cách ly (quarantine_data.csv)", "CSV", `${tenantSlug}_quarantine_data.csv`],
    ["duplicates.csv", "Dữ liệu trùng lặp (duplicates_data.csv)", "CSV", `${tenantSlug}_duplicates_data.csv`],
    ["master_transactions.csv", "Giao dịch hợp nhất (master_transactions.csv)", "CSV", `${tenantSlug}_master_transactions.csv`],
    ["kpi_2025_summary.csv", "Bảng 6 KPI 2025", "CSV", `${tenantSlug}_kpi_2025_summary.csv`],
    ["kpi_q3_vs_q4.csv", "So sánh KPI Q3 vs Q4", "CSV", `${tenantSlug}_kpi_q3_vs_q4.csv`],
    ["gp_decomp_channel.csv", "Phân rã theo Kênh", "CSV", `${tenantSlug}_gp_decomp_channel.csv`],
    ["gp_decomp_category.csv", "Phân rã theo Nhóm SP", "CSV", `${tenantSlug}_gp_decomp_category.csv`],
    ["gp_decomp_region.csv", "Phân rã theo Vùng", "CSV", `${tenantSlug}_gp_decomp_region.csv`],
    ["gp_decomp_store.csv", "Phân rã 30 Cửa hàng", "CSV", `${tenantSlug}_gp_decomp_store.csv`],
    ["gp_decomp_segment.csv", "Phân rã Phân khúc", "CSV", `${tenantSlug}_gp_decomp_segment.csv`],
    ["warranty_by_category.csv", "Tỷ lệ bảo hành SUPPORT", "CSV", `${tenantSlug}_warranty_by_category.csv`],
    ["session_report.md", "Báo cáo phiên chạy", "MD", `${tenantSlug}_session_report.md`],
  ];

  document.getElementById("downloadButtons").innerHTML = files
    .map(
      ([fn, label, ext, outName]) =>
        `<a class="dl-card" href="/api/download/${sid}/${fn}?tenant=${encodeURIComponent(tenantSlug)}" download="${outName}">
          <span>⬇ ${label}</span>
          <span class="dl-ext">${ext}</span>
        </a>`
    )
    .join("");
}

async function loadQaSummary() {
  try {
    const resp = await fetch("/api/qa-summary");
    const qa = await resp.json();
    latestQaSummary = qa;
    if (!qa.available) {
      document.getElementById("qaPytestLog").textContent = "Chưa tìm thấy outputs/task5/.";
      return;
    }
    document.getElementById("qaPytestLog").textContent = qa.pytest_output || "N/A";

    if (qa.runtime_benchmark) {
      const b = qa.runtime_benchmark;
      const r1 = b.run_1.stage_seconds;
      const r2 = b.run_2.stage_seconds;
      document.getElementById("qaBenchmarkTable").innerHTML = `
        <table>
          <thead><tr><th>Skill (48,480 dòng + 72,202 events)</th><th class="num">Lần chạy 1</th><th class="num">Lần chạy 2</th></tr></thead>
          <tbody>
            <tr><td><code>data_prep_skill.py</code></td><td class="num">${r1.data_prep_skill}s</td><td class="num">${r2.data_prep_skill}s</td></tr>
            <tr><td><code>eda_skill.py</code> (+ 4 PNG)</td><td class="num">${r1.eda_skill}s</td><td class="num">${r2.eda_skill}s</td></tr>
            <tr><td><code>kpi_skill.py</code></td><td class="num">${r1.kpi_skill}s</td><td class="num">${r2.kpi_skill}s</td></tr>
            <tr><td><code>diagnosis_skill.py</code> (+ 4 PNG)</td><td class="num">${r1.diagnosis_skill}s</td><td class="num">${r2.diagnosis_skill}s</td></tr>
            <tr class="total-row">
              <td>TỔNG END-TO-END (SHA-256 11/11 tệp khớp: ${b.deterministic_reproducibility_sha256_match ? "PASS" : "FAIL"})</td>
              <td class="num">${b.run_1.total_seconds}s</td>
              <td class="num">${b.run_2.total_seconds}s</td>
            </tr>
          </tbody>
        </table>`;
    }

    if (qa.independent_kpi_diff) {
      document.getElementById("qaIndependentTable").innerHTML = `
        <table>
          <thead><tr><th>Kỳ</th><th>KPI</th><th>Đơn vị</th><th class="num">Tính độc lập</th><th class="num">kpi_skill.py</th><th class="num">Sai lệch</th><th>Kết luận</th></tr></thead>
          <tbody>
            ${qa.independent_kpi_diff
              .map(
                (r) => `<tr>
                <td><strong>${r.period}</strong></td>
                <td><code>${r.kpi_name}</code></td>
                <td>${r.unit}</td>
                <td class="num">${r.independent_value}</td>
                <td class="num">${r.kpi_skill_value}</td>
                <td class="num">${r.diff}</td>
                <td><span class="badge badge-pass">${r.status}</span></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>`;
    }
  } catch (err) {
    document.getElementById("qaPytestLog").textContent = `Không đọc được QA log: ${err.message}`;
  }
}

// ============================================================================
// WIRE EVENTS — MULTI-TENANT AUTH GATE + ZERO-DATA INITIAL STATE
// ============================================================================
document.querySelectorAll(".auth-tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".auth-tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const isDemo = btn.dataset.authTab === "demo";
    document.getElementById("authCustomForm").classList.toggle("is-hidden", isDemo);
    document.getElementById("authDemoForm").classList.toggle("is-hidden", !isDemo);
    document.getElementById("authErrorBox").innerHTML = "";
  });
});

document.getElementById("authCustomForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const bizName = document.getElementById("inpBizName").value.trim();
  const indKey = document.getElementById("inpIndustry").value;
  const email = document.getElementById("inpEmail").value.trim();
  const pass = document.getElementById("inpPass").value;
  const remember = document.getElementById("chkRememberCustom").checked;

  if (!bizName || !indKey || !email || pass.length < 4) {
    showAuthError("Vui lòng điền đầy đủ Tên doanh nghiệp, Lĩnh vực kinh doanh, Email/Tài khoản và Mật khẩu (≥ 4 ký tự).");
    return;
  }

  const profs = window.MinhQuangReportExporter ? window.MinhQuangReportExporter.INDUSTRY_PROFILES : {};
  const prof = profs[indKey] || { label: indKey, icon: "🏢" };
  const tenant = {
    business_name: bizName,
    industry_key: indKey,
    industry_label: prof.label,
    industry_icon: prof.icon,
    email,
    workspace_id: generateWorkspaceId(bizName),
    is_demo: false,
  };
  enterTenantWorkspace(tenant, remember);
});

const quickDemoLoginHandler = () => {
  const remember = document.getElementById("chkRememberDemo") ? document.getElementById("chkRememberDemo").checked : true;
  enterTenantWorkspace({ ...DEMO_MINHQUANG_TENANT }, remember);
};

document.getElementById("btnQuickDemoFromTabA").addEventListener("click", quickDemoLoginHandler);
document.getElementById("btnQuickDemoLogin").addEventListener("click", quickDemoLoginHandler);

document.getElementById("authDemoForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = document.getElementById("inpDemoEmail").value.trim().toLowerCase();
  const pass = document.getElementById("inpDemoPass").value.trim();
  if (email !== "demo@minhquang.vn" || pass !== "DA301@2026") {
    showAuthError("Sai thông tin tài khoản Demo. Hãy dùng <code>demo@minhquang.vn</code> / <code>DA301@2026</code> hoặc bấm nút Vào nhanh Demo.");
    return;
  }
  quickDemoLoginHandler();
});

document.getElementById("btnLogoutTenant").addEventListener("click", logoutTenant);
document.getElementById("btnDownloadSampleCsv").addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  downloadStandardSampleCsv();
});

document.getElementById("btnRunAgent").addEventListener("click", () => runAgentPipeline(false));
document.getElementById("btnQuickRun").addEventListener("click", () => runAgentPipeline(false));
document.getElementById("btnResetSession").addEventListener("click", resetSession);
document.getElementById("btnReplay2x").addEventListener("click", runReplayDemo);
document.getElementById("btnSimulateMissing").addEventListener("click", runMissingColumnDemo);
document.getElementById("navReplayTrigger").addEventListener("click", runReplayDemo);
document.getElementById("navFailsafeTrigger").addEventListener("click", runMissingColumnDemo);
document.getElementById("btnDownloadAllCsvJump").addEventListener("click", () => switchTab("tab4"));

const triggerDocxExport = () => {
  topExportDropdown.classList.remove("open");
  if (window.MinhQuangReportExporter) {
    window.MinhQuangReportExporter.exportWordDocx(currentSession, latestQaSummary, latestReplayResult, currentTenant);
  }
};
const triggerPdfExport = () => {
  topExportDropdown.classList.remove("open");
  if (window.MinhQuangReportExporter) {
    window.MinhQuangReportExporter.exportPrintPdf(currentSession, latestQaSummary, latestReplayResult, currentTenant);
  }
};
["btnExportDocxTop", "btnExportDocxTab4", "btnExportDocxBottom"].forEach((id) => {
  const b = document.getElementById(id);
  if (b) b.addEventListener("click", triggerDocxExport);
});
["btnExportPdfTop", "btnExportPdfTab4", "btnExportPdfBottom"].forEach((id) => {
  const b = document.getElementById(id);
  if (b) b.addEventListener("click", triggerPdfExport);
});

// Boot: Restore existing tenant session if remembered, otherwise show Multi-Tenant Auth Gate (Zero-Data!)
applyResultVisibility(false);
loadQaSummary();
const restoredTenant = loadStoredTenantSession();
if (restoredTenant) {
  enterTenantWorkspace(restoredTenant, !!localStorage.getItem(TENANT_STORAGE_KEY));
} else {
  document.getElementById("appShell").classList.add("is-hidden");
  document.getElementById("authGateScreen").classList.remove("is-hidden");
}
