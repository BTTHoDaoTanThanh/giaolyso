// ================= CẤU HÌNH BACKEND THẬT =================
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycby0527JLnUOu1zVoWewMqYR5LSHZtHYfTk1dTnq4rN7xI7cq9Dd8naiC6_6-RYR0AOf6g/exec";
// ====== THÔNG TIN LIÊN HỆ (mục "Liên hệ với chúng tôi") - SỬA 2 DÒNG NÀY ======
const CONTACT_EMAIL = "nhathotanthanh.contact.vn@gmail.com";   // Ví dụ: "hodaotanthanh@gmail.com"
const FANPAGE_URL = "https://www.facebook.com/share/1AMyGQ7dvn/?mibextid=wwXIfr";     // Ví dụ: "https://www.facebook.com/ten-fanpage"
// ==========================================================================
let currentUser = null;
let pendingOtpToken = "";
let pendingLoginCreds = null;

let allStudentsData = [];
let noticesData = [];
let attendanceDraft = {};
let scoresDraft = {};
let evaluationsDraft = {};

let lastAttClass = "";
let qrScannerInstance = null;
let lastScannedCode = "";
let lastScanTime = 0;
let currentQrStudent = null;
let audioCtx = null;
let myAvatar = "";                 // ảnh đại diện lấy từ hệ thống (Google Sheet)
let parentTeachersCache = null;    // danh sách Giáo Lý Viên của phụ huynh
let parentTeachersFetchedAt = 0;
let parentTeachersLoading = false;

async function postApi(payload) {
  const res = await fetch(SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

function isApiConfigured() {
  return (
    typeof SCRIPT_URL === "string" &&
    /^https:\/\/script\.google\.com\/macros\/s\/[^/\s]+\/exec/.test(SCRIPT_URL.trim()) &&
    !SCRIPT_URL.includes("YOUR_DEPLOYMENT_ID")
  );
}

// =====================================================================
// LIÊN HỆ ADMIN: mọi câu kiểu "hãy liên hệ Admin" đều biến chữ Admin thành nút bấm
// để xem thông tin tài khoản Admin (áp dụng cho mọi tài khoản, trừ chính Admin).
// =====================================================================
const ADMIN_CONTACT_RE = /((?:liên hệ|liên lạc|báo|nhờ|hỏi|gặp)(?:\s+(?:với|cho))?\s+)(Admin)\b/gi;

function linkifyAdminContact(html) {
  const text = String(html === undefined || html === null ? "" : html);
  if (isAdminUser()) return text;
  return text.replace(ADMIN_CONTACT_RE, (m, pre, word) =>
    `${pre}<button type="button" class="admin-link" data-admin-contact title="Xem thông tin liên hệ Admin">${word}<i class="fa-solid fa-address-card"></i></button>`
  );
}

// Hiện thông báo lỗi dạng chữ thường (đã escape) nhưng chữ Admin vẫn bấm được
function setErrorMessage(el, msg) {
  if (!el) return;
  el.innerHTML = linkifyAdminContact(escapeHtml(msg));
}

let adminContactCache = null;
let adminContactFetchedAt = 0;

async function fetchAdminContacts(force = false) {
  if (!isApiConfigured()) throw new Error("API chưa cấu hình");
  if (adminContactCache && !force && Date.now() - adminContactFetchedAt < 120000) return adminContactCache;
  const data = await postApi({ action: "getAdminContact" });
  if (!data || data.status !== "success") throw new Error((data && data.message) || "Không tải được");
  adminContactCache = Array.isArray(data.admins) ? data.admins : [];
  adminContactFetchedAt = Date.now();
  return adminContactCache;
}

function renderAdminContactBody(list, targetId = "admin-contact-body") {
  const body = document.getElementById(targetId);
  if (!body) return;
  if (!list.length) {
    body.innerHTML = '<div class="ac-empty"><i class="fa-regular fa-face-meh"></i><span>Chưa có thông tin liên hệ của Admin.</span></div>';
    return;
  }
  body.innerHTML = list.map((a, idx) => {
    const avatar = safeAvatarSrc(a.avatar);
    const phone = String(a.sdt || "").trim();
    const digits = phone.replace(/[^\d+]/g, "");
    return `
      <article class="ac-card" style="--i:${Math.min(idx, 6)}">
        <div class="ac-avatar">
          ${avatar ? `<img src="${escapeHtml(avatar)}" alt="Ảnh Admin" />` : '<i class="fa-solid fa-user-shield"></i>'}
        </div>
        <div class="ac-info">
          <span class="ac-role"><i class="fa-solid fa-shield-halved"></i> Quản trị viên</span>
          <h4>${a.tenThanh ? `<small>${escapeHtml(a.tenThanh)}</small>` : ""}<span>${escapeHtml(a.hoTen)}</span></h4>
          <div class="ac-phone-row">
            ${phone
              ? `<a class="ac-call" href="tel:${escapeHtml(digits)}"><i class="fa-solid fa-phone"></i> ${escapeHtml(phone)}</a>
                 <button type="button" class="ac-copy" data-copy-phone="${escapeHtml(phone)}" title="Sao chép số điện thoại" aria-label="Sao chép số điện thoại"><i class="fa-regular fa-copy"></i></button>`
              : '<span class="ac-nophone"><i class="fa-solid fa-phone-slash"></i> Chưa cập nhật số điện thoại</span>'}
          </div>
        </div>
      </article>`;
  }).join("");
}

async function openAdminContact() {
  const modal = document.getElementById("admin-contact-modal");
  const body = document.getElementById("admin-contact-body");
  if (!modal || !body) return;
  if (adminContactCache) {
    renderAdminContactBody(adminContactCache);
  } else {
    body.innerHTML = '<div class="ac-skel"></div><div class="ac-skel short"></div>';
  }
  modal.classList.remove("hidden");
  try {
    const list = await fetchAdminContacts(true);
    renderAdminContactBody(list);
  } catch (_) {
    if (!adminContactCache) {
      body.innerHTML = '<div class="ac-error"><i class="fa-solid fa-wifi"></i><span>Không tải được thông tin Admin. Vui lòng kiểm tra mạng rồi thử lại.</span><button type="button" class="btn-outline" id="ac-retry"><i class="fa-solid fa-rotate-right"></i> Thử lại</button></div>';
    }
  }
}

function closeAdminContact(e) {
  const modal = document.getElementById("admin-contact-modal");
  if (!modal || modal.classList.contains("hidden")) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
}

document.addEventListener("click", (e) => {
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest("[data-admin-contact]")) {
    e.preventDefault();
    openAdminContact();
    return;
  }
  if (t.closest("#ac-retry")) {
    openAdminContact();
    return;
  }
  if (t.closest("#contact-retry")) {
    loadContactTab();
    return;
  }
  const cp = t.closest("[data-copy-phone]");
  if (cp) {
    const phone = cp.getAttribute("data-copy-phone") || "";
    const done = () => {
      cp.classList.add("copied");
      setTimeout(() => cp.classList.remove("copied"), 1200);
      showToast("Đã sao chép số điện thoại", "success");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(phone).then(done).catch(() => showToast("Không sao chép được, hãy chép thủ công.", "error"));
    } else {
      try {
        const ta = document.createElement("textarea");
        ta.value = phone;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        done();
      } catch (_) {
        showToast("Không sao chép được, hãy chép thủ công.", "error");
      }
    }
  }
}, true); // pha capture: các hộp thoại có stopPropagation nên cần bắt sự kiện sớm
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeAdminContact();
});

function shakeLogin() {
  const box = document.querySelector(".login-box");
  if (!box) return;
  box.classList.remove("shake");
  void box.offsetWidth;
  box.classList.add("shake");
}

function showToast(message, type = "info") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const iconMap = {
    success: "fa-circle-check",
    error: "fa-circle-xmark",
    info: "fa-circle-info"
  };
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  const linked = linkifyAdminContact(message);
  toast.innerHTML = `<i class="fa-solid ${iconMap[type] || iconMap.info}"></i><span>${linked}</span>`;
  root.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("out");
    setTimeout(() => toast.remove(), 350);
  }, linked !== String(message) ? 6500 : 3000);
}

function notify(msg) {
  const text = String(msg || "");
  const isErr = text.includes("⛔") || text.toLowerCase().includes("lỗi") || text.toLowerCase().includes("thất bại");
  showToast(text, isErr ? "error" : "success");
}

function avatarStorageKey() {
  return `tanthanh_avatar_${String(currentUser?.username || "guest").toLowerCase()}`;
}

function canEditAvatar() {
  return Boolean(currentUser && currentUser.username);
}

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (_) {
    return false;
  }
}

// Hiệu ứng đếm số mượt (easeOutCubic). Số đếm tiếp từ giá trị đang hiển thị, không nhảy về 0.
function animateNumber(target, endVal, duration = 800, formatter = null) {
  const el = typeof target === "string" ? document.getElementById(target) : target;
  if (!el) return;
  const num = Number(endVal) || 0;
  const fmt = formatter || (n => String(n));
  const prev = Number(el.dataset.animVal);
  const from = Number.isFinite(prev) ? prev : 0;
  el.dataset.animVal = String(num);

  if (el._numRaf) {
    cancelAnimationFrame(el._numRaf);
    el._numRaf = 0;
  }
  if (prefersReducedMotion() || document.hidden || from === num) {
    el.textContent = fmt(num);
    return;
  }

  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.round(from + (num - from) * eased));
    if (p < 1) el._numRaf = requestAnimationFrame(step);
    else el._numRaf = 0;
  };
  el._numRaf = requestAnimationFrame(step);
}

function setRing(done, total) {
  const fg = document.getElementById("ring-fg");
  const pctEl = document.getElementById("ring-pct");
  const circumference = 326.73;
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  if (fg) {
    fg.style.strokeDashoffset = String(circumference * (1 - ratio));
  }
  if (pctEl) {
    animateNumber(pctEl, Math.round(ratio * 100), 1100, n => `${n}%`);
  }
}

function updateAttSummary(rows) {
  const list = rows || [];
  let ok = 0;
  let bad = 0;
  let pend = 0;

  list.forEach(st => {
    const key = `${st.lop}_${st.maHS}`;
    const status = attendanceDraft[key]?.trangThai || "";
    if (status === "CoMat") ok++;
    else if (isAbsentStatus(status)) bad++;
    else pend++;
  });

  const total = list.length || 1;
  const nOk = document.getElementById("att-n-ok");
  const nBad = document.getElementById("att-n-bad");
  const nPend = document.getElementById("att-n-pend");
  const segOk = document.getElementById("att-seg-ok");
  const segBad = document.getElementById("att-seg-bad");

  if (nOk) nOk.textContent = String(ok);
  if (nBad) nBad.textContent = String(bad);
  if (nPend) nPend.textContent = String(pend);
  if (segOk) segOk.style.width = `${(ok / total) * 100}%`;
  if (segBad) segBad.style.width = `${(bad / total) * 100}%`;
}

function popStatus(key) {
  const row = document.querySelector(`tr[data-key="${key}"]`);
  row?.querySelectorAll(".st-btn").forEach(btn => {
    btn.classList.remove("pop");
    void btn.offsetWidth;
    btn.classList.add("pop");
  });
}

function flashRow(key, scrollIntoView = false) {
  const row = document.querySelector(`tr[data-key="${key}"]`);
  if (!row) return;
  row.classList.remove("flash");
  void row.offsetWidth;
  row.classList.add("flash");
  if (scrollIntoView) {
    row.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

function burstConfetti(el) {
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const colors = ["#1f7ae0", "#ffb629", "#12997a", "#e5484d", "#3b95ff"];

  for (let i = 0; i < 16; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti";
    const angle = (Math.PI * 2 * i) / 16;
    const dist = 45 + Math.random() * 55;
    piece.style.left = `${cx}px`;
    piece.style.top = `${cy}px`;
    piece.style.background = colors[i % colors.length];
    piece.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    piece.style.setProperty("--uy", `${-35 - Math.random() * 35}px`);
    piece.style.setProperty("--fy", `${50 + Math.random() * 60}px`);
    piece.style.setProperty("--rot", `${(Math.random() - 0.5) * 540}deg`);
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 1300);
  }
}

function tintAllScores() {
  document.querySelectorAll(".score-input").forEach(input => {
    input.classList.remove("tone-high", "tone-mid", "tone-low");
    const tone = toneOf(input.value);
    if (tone === "high") input.classList.add("tone-high");
    else if (tone === "mid") input.classList.add("tone-mid");
    else if (tone === "low") input.classList.add("tone-low");
  });
}

function toValidScores(arr) {
  return (arr || [])
    .filter(v => v !== "" && v !== null && v !== undefined && String(v).trim() !== "")
    .map(Number)
    .filter(n => Number.isFinite(n));
}

function isEmptyScoreVal(v) {
  return v === "" || v === null || v === undefined || String(v).trim() === "";
}

function toneOf(v) {
  if (isEmptyScoreVal(v)) return "none";
  const n = Number(v);
  if (!Number.isFinite(n)) return "none";
  if (n >= 8) return "high";
  if (n >= 5) return "mid";
  return "low";
}

function getSavedAvatar() {
  // Ảnh trên hệ thống là chính; localStorage chỉ là bản lưu tạm để hiển thị nhanh khi mới mở trang
  if (myAvatar) return myAvatar;
  try {
    return localStorage.getItem(avatarStorageKey()) || "";
  } catch (_) {
    return "";
  }
}

function applyAvatar(dataUrl) {
  const has = !!dataUrl;
  // [ảnh, biểu tượng thay thế] ở thanh trên cùng và trong hộp "Đổi thông tin tài khoản"
  [["avatar-img", "avatar-icon"], ["acc-avatar-img", "acc-avatar-icon"]].forEach(([imgId, iconId]) => {
    const img = document.getElementById(imgId);
    const icon = document.getElementById(iconId);
    if (img) {
      if (has) img.src = dataUrl; else img.removeAttribute("src");
      img.classList.toggle("hidden", !has);
      if (has) {
        img.style.animation = "none";
        void img.offsetWidth;
        img.style.animation = "";
      }
    }
    if (icon) icon.classList.toggle("hidden", has);
  });
  document.getElementById("btn-remove-avatar")?.classList.toggle("hidden", !has);
}

// Ảnh đại diện ở thanh trên chỉ để hiển thị (không còn icon camera).
// Muốn đổi ảnh: bấm vào TÊN ở góc phải -> mục "Ảnh đại diện" trong hộp đổi thông tin tài khoản.
function setupAvatar() {
  const btn = document.getElementById("avatar-btn");
  if (!btn) return;
  btn.classList.remove("editable");
  btn.removeAttribute("title");
  btn.tabIndex = -1;
  applyAvatar(canEditAvatar() ? getSavedAvatar() : "");
}

function getTodayStr() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().split("T")[0];
}

function getNowTimeHMS() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function getRoleNormalized() {
  return String(currentUser?.vaiTro || "").trim().toLowerCase();
}

function isAdminUser() {
  return getRoleNormalized() === "admin";
}

function isParentUser() {
  return getRoleNormalized() === "phuhuynh";
}

function isAttendanceOnlyUser() {
  return getRoleNormalized() === "diemdanh";
}

function isTeacherUser() {
  return getRoleNormalized() === "giaolyvien";
}

function canPostNotice() {
  return isAdminUser();
}

function canDeleteNotice() {
  return isAdminUser();
}

function canInspectStudentDetail() {
  const role = getRoleNormalized();
  return role === "admin" || role === "giaolyvien";
}

function isAbsentStatus(st) {
  return st === "VangMat" || st === "VangPhep" || st === "VangKhongPhep";
}

function getAssignedClassForStaff() {
  if (isParentUser() || isAttendanceOnlyUser()) return "";
  if (isTeacherUser()) {
    const raw = String(currentUser?.lopPhuTrach || "").trim();
    if (raw && raw.toLowerCase() !== "all") {
      return raw.toUpperCase();
    }
  }
  return "";
}

function canEditStudentEvaluation(studentClass) {
  if (isParentUser() || isAttendanceOnlyUser()) return false;
  const assigned = getAssignedClassForStaff();
  if (!assigned) return true;
  return String(studentClass || "").trim().toUpperCase() === assigned;
}

function unlockScanAudio() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) {
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    const buffer = audioCtx.createBuffer(1, 1, 22050);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start(0);
    return audioCtx;
  } catch (_) {
    return null;
  }
}

function playScanBeep(success = true) {
  try {
    const ctx = unlockScanAudio();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(success ? 1174.66 : 293.66, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.35, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.23);
  } catch (_) {}
}

function resetLoginForms() {
  pendingOtpToken = "";
  pendingLoginCreds = null;
  document.getElementById("otp-form")?.classList.add("hidden");
  document.getElementById("login-form")?.classList.remove("hidden");
  const userDisp = document.getElementById("otp-user-display");
  const otpInput = document.getElementById("otp-code");
  const otpErr = document.getElementById("otp-error");
  const loginErr = document.getElementById("login-error");
  if (userDisp) userDisp.textContent = "Giáo Lý Viên / Điểm Danh";
  if (otpInput) otpInput.value = "";
  if (otpErr) otpErr.textContent = "";
  if (loginErr) loginErr.textContent = "";
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showOtpStep(data, fallbackUsername = "") {
  const payload = typeof data === "string" ? { message: data } : (data || {});
  const token = payload.otpToken || "";
  if (!token) {
    const errEl = document.getElementById("login-error");
    if (errEl) errEl.textContent = "Thiếu mã phiên OTP từ máy chủ. Vui lòng thử lại.";
    return;
  }

  pendingOtpToken = token;
  const displayName =
    payload.displayName ||
    payload.user?.hoTen ||
    payload.user?.username ||
    pendingLoginCreds?.username ||
    fallbackUsername ||
    "Giáo Lý Viên / Điểm Danh";

  const maskedEmail =
    payload.maskedEmail ||
    (payload.message && payload.message.match(/[\w.*-]+@[\w.-]+/)?.[0]) ||
    "";

  document.getElementById("login-form")?.classList.add("hidden");
  document.getElementById("otp-form")?.classList.remove("hidden");

  const userEl = document.getElementById("otp-user-display");
  const hintEl = document.getElementById("otp-hint");
  const errEl = document.getElementById("otp-error");

  if (userEl) userEl.textContent = displayName;
  if (hintEl) {
    if (maskedEmail) {
      hintEl.innerHTML = `Xin chào <strong>${escapeHtml(displayName)}</strong>, mã OTP 6 số đã gửi tới <strong>${escapeHtml(maskedEmail)}</strong> (hiệu lực <strong>5 phút</strong>).`;
    } else if (payload.message) {
      hintEl.innerHTML = `Xin chào <strong>${escapeHtml(displayName)}</strong> — ${escapeHtml(payload.message)}`;
    } else {
      hintEl.innerHTML = `Xin chào <strong>${escapeHtml(displayName)}</strong>, mã OTP 6 số đã được gửi tới email của bạn.`;
    }
  }
  if (errEl) errEl.textContent = "";

  const otpInput = document.getElementById("otp-code");
  if (otpInput) {
    otpInput.value = "";
    otpInput.focus();
  }
}

function completeAuthenticatedLogin(user, remember = false) {
  if (!user || !user.hoTen || !user.vaiTro) return;
  currentUser = {
    ...user,
    matKhau: user.matKhau || pendingLoginCreds?.password || ""
  };
  try {
    if (remember) {
      localStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
    } else {
      sessionStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
    }
  } catch (_) {}
  resetLoginForms();
  openDashboard();
}

document.addEventListener("DOMContentLoaded", () => {
  loadSavedMaintenanceState();
  applyMaintenanceState();
  const today = getTodayStr();
  const attDateInput = document.getElementById("att-date");
  const todayLabel = document.getElementById("today-label");
  if (attDateInput) attDateInput.value = today;
  if (todayLabel) todayLabel.textContent = today.split("-").reverse().join("/");

  document.getElementById("btn-toggle-password")?.addEventListener("click", () => {
    const pwInput = document.getElementById("password");
    const eyeIcon = document.getElementById("eye-icon");
    if (!pwInput) return;
    const isHidden = pwInput.type === "password";
    pwInput.type = isHidden ? "text" : "password";
    if (eyeIcon) {
      eyeIcon.classList.toggle("fa-eye", !isHidden);
      eyeIcon.classList.toggle("fa-eye-slash", isHidden);
    }
  });

  document.getElementById("btn-back-login")?.addEventListener("click", () => {
    resetLoginForms();
  });

  document.getElementById("btn-resend-otp")?.addEventListener("click", async () => {
    if (!pendingLoginCreds || !isApiConfigured()) return;
    const resendBtn = document.getElementById("btn-resend-otp");
    const errEl = document.getElementById("otp-error");
    if (errEl) errEl.textContent = "";
    if (resendBtn) {
      resendBtn.disabled = true;
      resendBtn.textContent = "Đang gửi lại...";
    }
    try {
      const data = await postApi({
        action: "login",
        username: pendingLoginCreds.username,
        password: pendingLoginCreds.password
      });
      if (data.status === "otp_required") {
        showOtpStep(data, pendingLoginCreds.username);
        showToast("Đã gửi lại mã OTP mới", "info");
      } else if (errEl) {
        errEl.textContent = data.message || "Không gửi lại được mã OTP.";
      }
    } catch (_) {
      if (errEl) errEl.textContent = "Lỗi kết nối khi gửi lại OTP.";
    } finally {
      if (resendBtn) {
        resendBtn.disabled = false;
        resendBtn.textContent = "Gửi lại mã OTP";
      }
    }
  });

  document.getElementById("notice-form")?.addEventListener("submit", handleCreateNotice);

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      switchTab(btn.getAttribute("data-tab"));
    });
  });

  document.getElementById("att-date")?.addEventListener("change", e => loadDataByDate(e.target.value));
  document.getElementById("att-class-select")?.addEventListener("change", renderAttendanceTable);
  document.getElementById("score-class-select")?.addEventListener("change", renderScoresTable);
  document.getElementById("score-view-mode")?.addEventListener("change", renderScoresTable);
  document.getElementById("filter-student-class")?.addEventListener("change", e => renderAllStudentsTable(e.target.value));

  window.performLogout = () => {
    reportLogout();
    stopQrScanner();
    closeStudentDetailModal();
    document.getElementById("notice-composer")?.classList.add("hidden");
    try {
      localStorage.removeItem("tanthanh_user");
      sessionStorage.removeItem("tanthanh_user");
    } catch (_) {}
    currentUser = null;
    myAvatar = "";
    parentTeachersCache = null;
    parentTeachersFetchedAt = 0;
    applyAvatar("");
    noticesData = [];
    resetLoginForms();
    const pwInput = document.getElementById("password");
    const eyeIcon = document.getElementById("eye-icon");
    if (pwInput) pwInput.type = "password";
    if (eyeIcon) {
      eyeIcon.classList.add("fa-eye");
      eyeIcon.classList.remove("fa-eye-slash");
    }
    document.getElementById("dashboard-screen")?.classList.add("hidden");
    document.getElementById("login-screen")?.classList.remove("hidden");
  };
  document.getElementById("btn-logout")?.addEventListener("click", () => openLogoutConfirm());

  let saved = "";
  try {
    saved = localStorage.getItem("tanthanh_user") || sessionStorage.getItem("tanthanh_user") || "";
  } catch (_) {}
  if (saved) {
    try {
      currentUser = JSON.parse(saved);
      if (currentUser && currentUser.hoTen && currentUser.vaiTro && isApiConfigured()) {
        openDashboard();
      }
    } catch (_) {}
  }
});

// ================= ĐĂNG NHẬP & XÁC THỰC OTP (CHẠY THẬT) =================
document.getElementById("login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value.trim();
  const remember = Boolean(document.getElementById("remember-me")?.checked);
  const errEl = document.getElementById("login-error");
  const btn = document.getElementById("btn-login");

  if (errEl) errEl.textContent = "";

  if (!username || !password) {
    if (errEl) errEl.textContent = "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.";
    shakeLogin();
    return;
  }

  if (!isApiConfigured()) {
    if (errEl) {
      errEl.textContent = "Chưa cấu hình SCRIPT_URL Google Apps Script thật trong app.js.";
    }
    shakeLogin();
    return;
  }

  pendingLoginCreds = { username, password, remember };

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang đăng nhập...</span>';
  }

  try {
    const data = await postApi({ action: "login", username, password });

    if (data.status === "otp_required") {
      showOtpStep(data, username);
    } else if (data.status === "success" && data.user) {
      completeAuthenticatedLogin(data.user, remember);
    } else {
      setErrorMessage(errEl, data.message || "Tên đăng nhập hoặc mật khẩu không đúng!");
      shakeLogin();
    }
  } catch (_) {
    shakeLogin();
    if (errEl) {
      errEl.textContent = "Không kết nối được Google Apps Script. Kiểm tra lại link Web App hoặc quyền truy cập.";
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span>Đăng nhập</span> <i class="fa-solid fa-arrow-right"></i>';
    }
  }
});

document.getElementById("otp-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const otp = document.getElementById("otp-code").value.trim();
  const errEl = document.getElementById("otp-error");
  const btn = document.getElementById("btn-verify-otp");
  const remember = Boolean(pendingLoginCreds?.remember);

  if (errEl) errEl.textContent = "";

  if (!isApiConfigured() || !pendingOtpToken) {
    if (errEl) errEl.textContent = "Phiên OTP không hợp lệ hoặc chưa cấu hình SCRIPT_URL.";
    shakeLogin();
    return;
  }

  if (!/^\d{6}$/.test(otp)) {
    if (errEl) errEl.textContent = "Vui lòng nhập đủ 6 chữ số OTP.";
    shakeLogin();
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang xác thực...</span>';
  }

  try {
    const data = await postApi({
      action: "verifyOtp",
      otpToken: pendingOtpToken,
      otp
    });

    if (data.status === "success" && data.user) {
      completeAuthenticatedLogin(data.user, remember);
    } else {
      if (errEl) errEl.textContent = data.message || "Mã OTP không chính xác hoặc đã hết hạn!";
      shakeLogin();
    }
  } catch (_) {
    shakeLogin();
    if (errEl) errEl.textContent = "Không kết nối được máy chủ xác thực OTP.";
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<span>Xác nhận OTP</span> <i class="fa-solid fa-check"></i>';
    }
  }
});

function openDashboard() {
  if (!isApiConfigured() || !currentUser || !currentUser.hoTen || !currentUser.vaiTro) {
    currentUser = null;
    document.getElementById("dashboard-screen")?.classList.add("hidden");
    document.getElementById("login-screen")?.classList.remove("hidden");
    const errEl = document.getElementById("login-error");
    if (errEl && !isApiConfigured()) {
      errEl.textContent = "Chưa cấu hình SCRIPT_URL Google Apps Script thật trong app.js.";
    }
    return;
  }

  document.getElementById("login-screen")?.classList.add("hidden");
  document.getElementById("dashboard-screen")?.classList.remove("hidden");

  const nameEl = document.getElementById("display-name");
  const roleEl = document.getElementById("display-role");
  if (nameEl) nameEl.textContent = currentUser.hoTen || "Người dùng";
  if (roleEl) roleEl.textContent = currentUser.vaiTro || "Thành viên";
  syncAccountNameTrigger();
  setupAvatar();

  const isParent = isParentUser();
  const isAttendanceOnly = isAttendanceOnlyUser();

  document.querySelectorAll(".staff-only").forEach(el => {
    if (el.classList.contains("nav-btn")) el.classList.toggle("hidden", isParent);
  });
  document.querySelectorAll(".parent-only").forEach(el => {
    if (el.classList.contains("nav-btn")) el.classList.toggle("hidden", !isParent);
  });
  // Mục "Trợ giúp": mọi vai trò. "Liên hệ" và "Báo lỗi": không hiện với Admin
  const hasSupport = isParent || isAttendanceOnly || isTeacherUser();
  const hasHelp = hasSupport || isAdminUser();
  document.querySelectorAll(".help-only").forEach(el => {
    if (!el.classList.contains("nav-btn")) return;
    el.classList.toggle("hidden", el.id === "nav-help-btn" ? !hasHelp : !hasSupport);
  });
  document.querySelector(".nav-list")?.classList.toggle("is-admin", isAdminUser());
  renderHelp();

  applyMaintenanceState();
  setupAdminExtras();
  const composer = document.getElementById("notice-composer");
  if (composer) {
    composer.classList.toggle("hidden", !canPostNotice());
  }

  const attSelect = document.getElementById("att-class-select");
  const scoreSelect = document.getElementById("score-class-select");
  const filterStudentSelect = document.getElementById("filter-student-class");
  const btnSaveScores = document.getElementById("btn-save-scores");
  const btnSaveEval = document.getElementById("btn-save-evaluations");

  if (attSelect) attSelect.disabled = false;
  if (scoreSelect) scoreSelect.disabled = false;
  if (filterStudentSelect) filterStudentSelect.disabled = false;

  const assignedClass = getAssignedClassForStaff();
  if (assignedClass) {
    if (attSelect) {
      attSelect.value = assignedClass;
      attSelect.disabled = true;
    }
    if (scoreSelect) {
      scoreSelect.value = assignedClass;
      scoreSelect.disabled = true;
    }
    if (filterStudentSelect) {
      filterStudentSelect.value = assignedClass;
    }
  }

  if (btnSaveScores) {
    btnSaveScores.disabled = isAttendanceOnly;
    btnSaveScores.classList.toggle("hidden", isAttendanceOnly);
  }
  if (btnSaveEval) {
    btnSaveEval.disabled = isAttendanceOnly;
    btnSaveEval.classList.toggle("hidden", isAttendanceOnly);
  }

  const pageTitle = document.getElementById("page-title");
  if (pageTitle) {
    pageTitle.textContent = isParent ? "Con của tôi" : "Tổng quan";
  }

  switchTab(isParent ? "parent-children" : "overview");
  loadDataByDate(getTodayStr());
  syncMyProfile();   // lấy ảnh đại diện & thông tin cá nhân mới nhất từ hệ thống
  startLockWatch();  // phát hiện khi Admin vừa khóa tài khoản đang đăng nhập
}

// Đổi tab có hiệu ứng: tab cũ mờ dần & trượt đi (tab-leaving) rồi tab mới trượt vào (anim-tab).
let tabSwapTimer = null;
let tabEnterTimer = null;
function showTabPanel(activePanel) {
  const panels = Array.from(document.querySelectorAll(".tab-panel"));
  clearTimeout(tabSwapTimer);

  const enter = () => {
    panels.forEach(p => {
      p.classList.add("hidden");
      p.classList.remove("anim-tab", "tab-leaving", "tab-entering");
    });
    if (!activePanel) return;
    activePanel.classList.remove("hidden");
    void activePanel.offsetWidth;
    activePanel.classList.add("anim-tab", "tab-entering");
    clearTimeout(tabEnterTimer);
    tabEnterTimer = setTimeout(() => activePanel.classList.remove("tab-entering"), 1300);
  };

  const leaving = panels.filter(p => p !== activePanel && !p.classList.contains("hidden"));
  if (!leaving.length || prefersReducedMotion()) {
    enter();
    return;
  }
  leaving.forEach(p => {
    p.classList.remove("anim-tab", "tab-entering");
    p.classList.add("tab-leaving");
  });
  tabSwapTimer = setTimeout(enter, 200);
}

function switchTab(tabName) {
  if ((tabName === "history" || tabName === "accounts") && !isAdminUser()) {
    tabName = "overview";
  }
  if ((tabName === "contact" || tabName === "bug") && isAdminUser()) {
    tabName = "overview";
  }
  if (tabName === "parent-teachers" && !isParentUser()) {
    tabName = "overview";
  }
  if (tabName !== "attendance") {
    stopQrScanner();
  }
  if (isParentUser() && tabName !== "notices" && tabName !== "parent-teachers" && tabName !== "help" && tabName !== "contact" && tabName !== "bug") {
    tabName = "parent-children";
  }

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
  });

  showTabPanel(document.getElementById(`tab-${tabName}`));

  const titles = {
    overview: "Tổng quan",
    attendance: "Điểm danh",
    scores: "Bảng điểm",
    students: "Danh sách thiếu nhi",
    "parent-children": "Con của tôi",
    "parent-teachers": "Giáo Lý Viên",
    help: "Trợ giúp",
    contact: "Liên hệ với chúng tôi",
    bug: "Báo lỗi",
    notices: isAdminUser() ? "Thông báo / Giao diện" : "Thông báo",
    history: "Lịch sử hoạt động",
    accounts: "Tất cả tài khoản"
  };
  const titleEl = document.getElementById("page-title");
  if (titleEl && titles[tabName] && titleEl.textContent !== titles[tabName]) {
    titleEl.textContent = titles[tabName];
    titleEl.classList.remove("swap");
    void titleEl.offsetWidth;
    titleEl.classList.add("swap");
  }

  if (tabName === "history") {
    loadHistory();
  }
  if (tabName === "accounts") {
    loadAccounts();
  }
  if (tabName === "parent-teachers") {
    loadTeachersForParent();
  }
  if (tabName === "help") {
    renderHelp();
  }
  if (tabName === "contact") {
    loadContactTab();
  }
  if (tabName === "bug") {
    initBugForm();
  }
}

// ================= LIÊN HỆ VỚI CHÚNG TÔI =================
async function loadContactTab() {
  const box = document.getElementById("contact-admin-body");
  const mail = document.getElementById("contact-mail-link");
  const fan = document.getElementById("contact-fanpage-link");
  if (mail) {
    const addr = String(CONTACT_EMAIL || "").trim();
    mail.classList.toggle("is-disabled", !addr);
    mail.setAttribute("href", addr ? "mailto:" + addr : "#");
    mail.onclick = addr ? null : (e) => { e.preventDefault(); showToast("Chưa cấu hình email liên hệ.", "info"); };
  }
  if (fan) {
    const url = String(FANPAGE_URL || "").trim();
    const ok = /^https?:\/\//i.test(url);
    fan.classList.toggle("is-disabled", !ok);
    fan.setAttribute("href", ok ? url : "#");
    fan.onclick = ok ? null : (e) => { e.preventDefault(); showToast("Chưa cấu hình link fanpage.", "info"); };
  }
  if (!box) return;
  if (adminContactCache) {
    renderAdminContactBody(adminContactCache, "contact-admin-body");
  } else {
    box.innerHTML = '<div class="ac-skel"></div><div class="ac-skel short"></div>';
  }
  try {
    const list = await fetchAdminContacts(!adminContactCache);
    renderAdminContactBody(list, "contact-admin-body");
  } catch (_) {
    if (!adminContactCache) {
      box.innerHTML = '<div class="ac-error"><i class="fa-solid fa-wifi"></i><span>Không tải được thông tin Admin. Vui lòng kiểm tra mạng rồi thử lại.</span><button type="button" class="btn-outline" id="contact-retry"><i class="fa-solid fa-rotate-right"></i> Thử lại</button></div>';
    }
  }
}

// ================= BÁO LỖI =================
let bugFormReady = false;
function initBugForm() {
  const u = document.getElementById("bug-username");
  const n = document.getElementById("bug-hoten");
  const prevUser = u ? u.textContent : "";
  if (currentUser?.username && prevUser && prevUser !== "-" && prevUser !== currentUser.username) {
    const t0 = document.getElementById("bug-content");
    if (t0) t0.value = "";
    const c0 = document.getElementById("bug-count");
    if (c0) c0.textContent = "0 / 2000";
    const m0 = document.getElementById("bug-msg");
    if (m0) m0.textContent = "";
  }
  if (u) u.textContent = currentUser?.username || "-";
  if (n) n.textContent = currentUser?.hoTen || "-";
  if (bugFormReady) return;
  const form = document.getElementById("bug-form");
  const ta = document.getElementById("bug-content");
  const cnt = document.getElementById("bug-count");
  if (!form || !ta) return;
  bugFormReady = true;
  ta.addEventListener("input", () => { if (cnt) cnt.textContent = `${ta.value.length} / 2000`; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = document.getElementById("bug-msg");
    const btn = document.getElementById("bug-submit");
    const text = ta.value.trim();
    const setMsg = (t, ok) => { if (msg) { msg.textContent = t; msg.className = "bug-msg " + (ok ? "ok" : "err"); } };
    if (text.length < 5) { setMsg("Vui lòng mô tả lỗi rõ hơn (ít nhất 5 ký tự).", false); return; }
    if (!isApiConfigured() || !currentUser) { setMsg("Chưa kết nối được hệ thống. Vui lòng đăng nhập lại.", false); return; }
    btn.disabled = true;
    const oldHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang gửi...';
    setMsg("", true);
    try {
      const data = await postApi({
        action: "reportBug",
        username: currentUser.username,
        password: currentUser.matKhau,
        noiDung: text
      });
      if (data && data.status === "success") {
        ta.value = "";
        if (cnt) cnt.textContent = "0 / 2000";
        setMsg(data.message || "Đã gửi báo lỗi tới Admin. Cảm ơn bạn!", true);
        showToast("Đã gửi báo lỗi tới Admin", "success");
      } else {
        setMsg((data && data.message) || "Gửi báo lỗi thất bại. Vui lòng thử lại.", false);
      }
    } catch (_) {
      setMsg("Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.", false);
    } finally {
      btn.disabled = false;
      btn.innerHTML = oldHtml;
    }
  });
}

// ================= TẢI DỮ LIỆU =================
async function loadDataByDate(dateStr) {
  if (!isApiConfigured()) return;

  const isParent = isParentUser();
  const parentBox = document.getElementById("parent-children-container");
  if (isParent && parentBox) {
    parentBox.innerHTML = '<div class="panel-card empty-cell"><i class="fa-solid fa-circle-notch fa-spin"></i> Đang tải thông tin học sinh...</div>';
  }

  try {
    const res = await fetch(`${SCRIPT_URL}?action=getData&date=${encodeURIComponent(dateStr)}`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || data.status !== "success") {
      if (isParent) {
        renderParentChildrenView([]);
      }
      noticesData = [];
      renderNoticesList();
      return;
    }

    let studentsList = Array.isArray(data.students) ? data.students : [];
    noticesData = Array.isArray(data.notices) ? data.notices : [];
    if (data.maintenance && typeof data.maintenance === "object") {
      applyMaintenanceState(data.maintenance);
    }
    if (data.theme && typeof data.theme === "object") {
      applyServerTheme(data.theme);
    }

    if (isParent) {
      const allowedIds = String(currentUser.lopPhuTrach || "")
        .split(",")
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);

      studentsList = studentsList.filter(st =>
        allowedIds.includes(String(st.maHS || "").trim().toUpperCase())
      );
      allStudentsData = studentsList;
      renderParentChildrenView(studentsList);
      renderNoticesList();
      return;
    }

    allStudentsData = studentsList;

    if (dateStr === getTodayStr() && data.stats) {
      const totalParishStudents = data.stats.totalStudents ?? allStudentsData.length;
      const markedToday = allStudentsData.filter(s => String(s.trangThai || "").trim() !== "").length;

      animateNumber("stat-comat", data.stats.coMat ?? 0, 1000);
      animateNumber("stat-vangmat", data.stats.vangMat ?? 0, 1000);

      const tongEl = document.getElementById("stat-tong");
      if (tongEl) {
        animateNumber(tongEl, markedToday, 1000, n => `${n}/${totalParishStudents}`);
        setRing(markedToday, totalParishStudents);
      }
    }

    attendanceDraft = {};
    scoresDraft = {};
    evaluationsDraft = {};
    allStudentsData.forEach(st => {
      const key = `${st.lop}_${st.maHS}`;
      const initStatus = st.trangThai === "DiMuon" ? "" : (st.trangThai || "");
      attendanceDraft[key] = {
        trangThai: initStatus,
        gioDiemDanh: st.gioDiemDanh || "",
        ghiChu: st.ghiChu || ""
      };
      scoresDraft[key] = {
        lessons: Array.isArray(st.lessons) && st.lessons.length === 30 ? [...st.lessons] : new Array(30).fill(""),
        tests: Array.isArray(st.tests) && st.tests.length === 3 ? [...st.tests] : ["", "", ""]
      };
      evaluationsDraft[key] = st.ketQuaCuoiNam || "DangHoc";
    });

    const currentFilter = document.getElementById("filter-student-class")?.value || "ALL";
    renderAttendanceTable();
    renderScoresTable();
    renderAllStudentsTable(currentFilter);
    renderNoticesList();
  } catch (err) {
    console.error("Lỗi tải dữ liệu:", err);
    if (isParent && parentBox) {
      parentBox.innerHTML = '<div class="panel-card empty-cell">Không tải được dữ liệu học sinh. Vui lòng thử lại.</div>';
    }
  }
}

// ================= THÔNG BÁO =================
function getVisibleNotices() {
  const role = getRoleNormalized();
  const assignedClass = getAssignedClassForStaff();
  const studentClasses = new Set(
    (allStudentsData || []).map(s => String(s.lop || "").trim().toUpperCase())
  );

  return (noticesData || []).filter(n => {
    const target = String(n.doiTuong || "ALL").trim().toUpperCase();
    if (!target || target === "ALL" || target === "TAT CA") return true;
    if (role === "admin") return true;
    if (role === "phuhuynh") {
      if (target === "PHUHUYNH" || target === "PHỤ HUYNH") return true;
      return studentClasses.has(target);
    }
    if (target === "NHANSU" || target === "GIAOLYVIEN" || target === "DIEMDANH") return true;
    if (assignedClass && target === assignedClass) return true;
    return false;
  });
}

function readNoticesStorageKey() {
  const userKey = String(currentUser?.username || currentUser?.hoTen || "guest")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  return `tanthanh_read_notices_${userKey}`;
}

function getNoticeItemKey(notice, index = 0) {
  if (notice && notice.id !== undefined && notice.id !== null && String(notice.id).trim() !== "") {
    return `id:${String(notice.id).trim()}`;
  }
  return `fallback:${String(notice?.tieuDe || "")}|${String(notice?.ngayDang || "")}|${index}`;
}

function getReadNoticeKeys() {
  try {
    const raw = localStorage.getItem(readNoticesStorageKey());
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch (_) {
    return new Set();
  }
}

function saveReadNoticeKeys(keySet) {
  try {
    localStorage.setItem(readNoticesStorageKey(), JSON.stringify(Array.from(keySet)));
  } catch (_) {}
}

function isNoticeRead(notice, index = 0, readSet = null) {
  if (isAdminUser()) return false;
  const set = readSet || getReadNoticeKeys();
  return set.has(getNoticeItemKey(notice, index));
}

function toggleNoticeRead(noticeKey) {
  if (isAdminUser()) return;
  if (!noticeKey) return;
  const set = getReadNoticeKeys();
  const nextRead = !set.has(noticeKey);
  if (nextRead) {
    set.add(noticeKey);
  } else {
    set.delete(noticeKey);
  }
  saveReadNoticeKeys(set);
  renderNoticesList();
  showToast(
    nextRead ? "Đã đánh dấu thông báo là đã đọc" : "Đã đánh dấu thông báo là chưa đọc",
    "info"
  );
}

function renderNoticesList() {
  const listEl = document.getElementById("notices-list");
  const badgeEl = document.getElementById("nav-notice-badge");
  const visible = getVisibleNotices();
  const isAdmin = isAdminUser();
  const canDelete = canDeleteNotice();
  const showReadControls = !isAdmin;
  const readSet = showReadControls ? getReadNoticeKeys() : new Set();

  const unreadEntries = showReadControls
    ? visible
        .map((n, idx) => ({ notice: n, key: getNoticeItemKey(n, idx) }))
        .filter(item => !readSet.has(item.key))
    : [];
  const unreadList = unreadEntries.map(item => item.notice);

  if (badgeEl) {
    if (isAdmin) {
      badgeEl.textContent = "0";
      badgeEl.classList.add("hidden");
    } else {
      badgeEl.textContent = String(unreadList.length);
      badgeEl.classList.toggle("hidden", unreadList.length === 0);
    }
  }

  if (showReadControls && unreadEntries.length > 0) {
    maybeShowNewNoticePopup(unreadEntries);
  }

  if (listEl) {
    if (!visible.length) {
      listEl.innerHTML = '<div class="empty-cell">Hiện chưa có thông báo nào dành cho bạn.</div>';
      return;
    }

    listEl.innerHTML = visible.map((n, idx) => {
      const isImportant = String(n.uuTien || "").trim().toLowerCase() === "quantrong";
      const isRead = showReadControls && isNoticeRead(n, idx, readSet);
      const noticeKey = getNoticeItemKey(n, idx);
      const targetLabel = formatNoticeTarget(n.doiTuong);
      const safeId = escapeHtml(n.id || "");
      const safeKey = escapeHtml(noticeKey);
      const safeTitle = escapeHtml(n.tieuDe || "Thông báo");

      return `
        <article class="notice-item ${isImportant ? "important" : ""} ${isRead ? "is-read" : ""}">
          <div class="notice-item-head">
            <div class="notice-tags">
              <span class="notice-badge ${isImportant ? "urgent" : "normal"}">
                <i class="fa-solid ${isImportant ? "fa-circle-exclamation" : "fa-bullhorn"}"></i>
                ${isImportant ? "Quan trọng" : "Thông báo"}
              </span>
              <span class="notice-target">${escapeHtml(targetLabel)}</span>
              ${showReadControls && isRead ? `
                <span class="notice-read-tag">
                  <i class="fa-solid fa-check-double"></i> Đã đọc
                </span>
              ` : ""}
            </div>
            <div class="notice-head-right">
              <span class="notice-date"><i class="fa-regular fa-calendar"></i> ${escapeHtml(n.ngayDang || "")}</span>
              ${showReadControls ? `
                <button
                  type="button"
                  class="btn-read-notice ${isRead ? "is-read" : ""}"
                  data-notice-key="${safeKey}"
                  onclick="toggleNoticeRead(this.dataset.noticeKey)"
                  title="${isRead ? "Đánh dấu là chưa đọc" : "Đánh dấu là đã đọc"}"
                  aria-label="${isRead ? "Đánh dấu chưa đọc" : "Đánh dấu đã đọc"} ${safeTitle}"
                >
                  <i class="fa-regular ${isRead ? "fa-envelope-open" : "fa-circle-check"}"></i>
                  <span>${isRead ? "Đã đọc" : "Đánh dấu đã đọc"}</span>
                </button>
              ` : ""}
              ${canDelete ? `
                <button type="button" class="btn-delete-notice" data-id="${safeId}" onclick="handleDeleteNotice(this.dataset.id)" title="Xóa thông báo" aria-label="Xóa thông báo ${safeTitle}">
                  <i class="fa-regular fa-trash-can"></i><span>Xóa</span>
                </button>
              ` : ""}
            </div>
          </div>
          <h4>${safeTitle}</h4>
          <p>${renderRichText(n.noiDung)}</p>
          <div class="notice-footer">
            <span><i class="fa-regular fa-user"></i> ${escapeHtml(n.nguoiDang || "Admin")}</span>
          </div>
        </article>
      `;
    }).join("");
  }
}


let activePopupNoticeKey = "";
let noticePopupTimer = null;
const NOTICE_POPUP_AUTO_CLOSE_MS = 6000;
const shownNoticePopupKeys = new Set();

function clearNoticePopupTimer() {
  if (noticePopupTimer) {
    clearTimeout(noticePopupTimer);
    noticePopupTimer = null;
  }
}

function scheduleNoticePopupAutoClose() {
  clearNoticePopupTimer();
  noticePopupTimer = setTimeout(() => {
    closeNoticePopup();
  }, NOTICE_POPUP_AUTO_CLOSE_MS);
}

function maybeShowNewNoticePopup(unreadEntries) {
  if (isAdminUser() || !Array.isArray(unreadEntries) || unreadEntries.length === 0) return;
  const modal = document.getElementById("notice-popup-modal");
  if (!modal || !modal.classList.contains("hidden")) return;

  const entry = unreadEntries.find(item => !shownNoticePopupKeys.has(item.key));
  if (!entry) return;

  activePopupNoticeKey = entry.key;
  shownNoticePopupKeys.add(entry.key);

  modal.classList.remove("is-closing");
  modal.classList.remove("hidden");

  modal.onmouseenter = () => clearNoticePopupTimer();
  modal.onmouseleave = () => {
    if (!modal.classList.contains("hidden")) {
      scheduleNoticePopupAutoClose();
    }
  };

  scheduleNoticePopupAutoClose();
}

function closeNoticePopup(e) {
  const modal = document.getElementById("notice-popup-modal");
  if (!modal) return;
  if (e && e.target !== modal) return;
  clearNoticePopupTimer();
  if (modal.classList.contains("hidden") || modal.classList.contains("is-closing")) return;
  modal.classList.add("is-closing");
  setTimeout(() => {
    modal.classList.add("hidden");
    modal.classList.remove("is-closing");
  }, 280);
}

function markPopupNoticeRead() {
  if (activePopupNoticeKey && !isAdminUser()) {
    const set = getReadNoticeKeys();
    set.add(activePopupNoticeKey);
    saveReadNoticeKeys(set);
    renderNoticesList();
    showToast("Đã đánh dấu thông báo là đã đọc", "success");
  }
  closeNoticePopup();
}

function openNoticesTabFromPopup() {
  closeNoticePopup();
  switchTab("notices");
}

function formatNoticeTarget(rawTarget) {
  const t = String(rawTarget || "ALL").trim().toUpperCase();
  if (!t || t === "ALL" || t === "TAT CA") return "Tất cả";
  if (t === "PHUHUYNH" || t === "PHỤ HUYNH") return "Phụ huynh";
  if (t === "NHANSU") return "Giáo Lý Viên / Điểm Danh";
  if (t === "KHAI TAM") return "Khai Tâm";
  if (t.startsWith("LOP ")) return "Lớp " + t.slice(4);
  return rawTarget;
}

async function handleCreateNotice(e) {
  e.preventDefault();
  if (!canPostNotice() || !isApiConfigured()) {
    notify("⛔ Chỉ Admin mới có quyền đăng thông báo.");
    return;
  }

  const titleInput = document.getElementById("notice-title");
  const targetInput = document.getElementById("notice-target");
  const priorityInput = document.getElementById("notice-priority");
  const contentInput = document.getElementById("notice-content");
  const btn = document.getElementById("btn-post-notice");

  const tieuDe = titleInput?.value.trim() || "";
  const doiTuong = targetInput?.value || "ALL";
  const uuTien = priorityInput?.value || "Thuong";
  const noiDung = rteGet("notice-content");

  if (!tieuDe || !noiDung) {
    notify("⛔ Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang đăng...</span>';
  }

  try {
    const data = await postApi({
      action: "createNotice",
      tieuDe,
      noiDung,
      doiTuong,
      uuTien,
      nguoiDang: currentUser.hoTen || currentUser.username || "Admin",
      username: currentUser.username || ""
    });

    if (data.status === "success") {
      if (titleInput) titleInput.value = "";
      rteSet("notice-content", "");
      if (Array.isArray(data.notices)) {
        noticesData = data.notices;
        renderNoticesList();
      }
      notify("Đã đăng thông báo mới!");
      burstConfetti(btn);
      await loadDataByDate(document.getElementById("att-date")?.value || getTodayStr());
    } else {
      notify(data.message || "Đăng thông báo thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi đăng thông báo.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Đăng thông báo';
    }
  }
}

async function handleDeleteNotice(noticeId) {
  if (!canDeleteNotice() || !isApiConfigured()) {
    notify("⛔ Chỉ Admin mới có quyền xóa thông báo.");
    return;
  }

  const targetNotice = (noticesData || []).find(n => String(n.id || "") === String(noticeId || ""));
  const label = targetNotice?.tieuDe ? `"${targetNotice.tieuDe}"` : "thông báo này";
  if (!window.confirm(`Bạn có chắc muốn xóa ${label} không?`)) {
    return;
  }

  const delBtn = document.querySelector(`.btn-delete-notice[data-id="${CSS.escape(String(noticeId || ""))}"]`);
  if (delBtn) {
    delBtn.disabled = true;
    delBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang xóa...</span>';
  }

  try {
    const data = await postApi({
      action: "deleteNotice",
      id: noticeId,
      username: currentUser.username || ""
    });

    if (data.status === "success") {
      if (Array.isArray(data.notices)) {
        noticesData = data.notices;
        renderNoticesList();
      }
      notify("Đã xóa thông báo!");
      await loadDataByDate(document.getElementById("att-date")?.value || getTodayStr());
    } else {
      notify(data.message || "Xóa thông báo thất bại.");
      if (delBtn) {
        delBtn.disabled = false;
        delBtn.innerHTML = '<i class="fa-regular fa-trash-can"></i><span>Xóa</span>';
      }
    }
  } catch (_) {
    notify("Lỗi kết nối khi xóa thông báo.");
    if (delBtn) {
      delBtn.disabled = false;
      delBtn.innerHTML = '<i class="fa-regular fa-trash-can"></i><span>Xóa</span>';
    }
  }
}

// ================= ĐIỂM DANH + VẮNG (PHÉP / KHÔNG PHÉP) + GIỜ PHÚT GIÂY =================
function renderAttendanceTable() {
  if (isParentUser()) return;
  const selectedClass = document.getElementById("att-class-select")?.value || "";
  const tbody = document.getElementById("attendance-table-body");
  if (!tbody) return;
  const rows = allStudentsData.filter(s => s.lop === selectedClass);

  const classChanged = selectedClass !== lastAttClass;
  lastAttClass = selectedClass;
  tbody.classList.toggle("stagger", classChanged);

  updateAttSummary(rows);

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Lớp ${selectedClass} chưa có học sinh.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((st, idx) => {
    const key = `${st.lop}_${st.maHS}`;
    const cur = attendanceDraft[key] || { trangThai: "", gioDiemDanh: "", ghiChu: "" };
    const absentActive = isAbsentStatus(cur.trangThai);

    return `
      <tr data-key="${key}" style="--i:${Math.min(idx, 14)}">
        <td><strong>${st.maHS}</strong></td>
        <td>
          <span style="color:#5e6785;font-size:12px;">${st.tenThanh || ""}</span><br/>
          <strong>${st.hoTen}</strong>
        </td>
        <td>
          <div class="status-group">
            <button type="button" class="st-btn ${cur.trangThai === "CoMat" ? "active-present" : ""}" onclick="selectStatus('${key}','CoMat')"><i class="fa-solid fa-check"></i> Có mặt</button>
            <button type="button" class="st-btn ${absentActive ? "active-absent" : ""}" onclick="selectStatus('${key}','VangPhep')"><i class="fa-solid fa-xmark"></i> Vắng</button>
            ${absentActive ? `
              <span class="sub-status-group">
                <button type="button" class="st-btn sub-btn ${cur.trangThai === "VangPhep" ? "active-excused" : ""}" onclick="selectStatus('${key}','VangPhep')">Phép</button>
                <button type="button" class="st-btn sub-btn ${cur.trangThai === "VangKhongPhep" ? "active-unexcused" : ""}" onclick="selectStatus('${key}','VangKhongPhep')">Không phép</button>
              </span>
            ` : ""}
          </div>
        </td>
        <td>
          <span class="time-badge">${cur.gioDiemDanh || "--:--:--"}</span>
        </td>
        <td>
          <input type="text" class="note-input" placeholder="Ghi chú..." value="${cur.ghiChu || ""}" oninput="updateNote('${key}', this.value)" />
        </td>
      </tr>
    `;
  }).join("");
}

function selectStatus(key, status, customTime = null) {
  if (!attendanceDraft[key]) attendanceDraft[key] = { trangThai: "", gioDiemDanh: "", ghiChu: "" };
  attendanceDraft[key].trangThai = status;
  attendanceDraft[key].gioDiemDanh = customTime || getNowTimeHMS();
  renderAttendanceTable();
  popStatus(key);
}

function updateNote(key, note) {
  if (!attendanceDraft[key]) attendanceDraft[key] = { trangThai: "", gioDiemDanh: "", ghiChu: "" };
  attendanceDraft[key].ghiChu = note;
}

function markAllPresent() {
  const selectedClass = document.getElementById("att-class-select")?.value || "";
  const nowTime = getNowTimeHMS();
  allStudentsData.filter(s => s.lop === selectedClass).forEach(st => {
    const key = `${st.lop}_${st.maHS}`;
    if (!attendanceDraft[key]) attendanceDraft[key] = { trangThai: "", gioDiemDanh: "", ghiChu: "" };
    attendanceDraft[key].trangThai = "CoMat";
    attendanceDraft[key].gioDiemDanh = nowTime;
  });
  renderAttendanceTable();
}

async function saveAttendance() {
  if (isParentUser() || !isApiConfigured()) return;
  const date = document.getElementById("att-date")?.value || getTodayStr();
  const assignedClass = getAssignedClassForStaff();
  const lop = assignedClass || document.getElementById("att-class-select")?.value || "";
  const btn = document.getElementById("btn-save-att");
  const nowFallback = getNowTimeHMS();

  const records = allStudentsData.filter(s => s.lop === lop).map(st => {
    const key = `${st.lop}_${st.maHS}`;
    const d = attendanceDraft[key] || {};
    return {
      maHS: st.maHS,
      tenThanh: st.tenThanh || "",
      hoTen: st.hoTen || "",
      trangThai: d.trangThai || "",
      gioDiemDanh: d.trangThai ? (d.gioDiemDanh || nowFallback) : "",
      ghiChu: d.ghiChu || ""
    };
  });

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang lưu...</span>';
  }

  try {
    const data = await postApi({
      action: "saveBulkAttendance",
      date,
      lop,
      records,
      username: currentUser.username || "",
      nguoiDiemDanh: currentUser.hoTen
    });
    if (data.status === "success") {
      notify(`Đã lưu điểm danh lớp ${lop} ngày ${date.split("-").reverse().join("/")}`);
      burstConfetti(btn);
      loadDataByDate(date);
    } else {
      notify(data.message || "Lưu điểm danh thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi lưu điểm danh.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu điểm danh';
    }
  }
}

// ================= QUÉT MÃ QR & TẠO MÃ QR HỌC SINH =================
async function toggleQrScanner() {
  unlockScanAudio();
  const box = document.getElementById("qr-scanner-box");
  if (!box) return;
  if (!box.classList.contains("hidden")) {
    await stopQrScanner();
    return;
  }

  if (typeof Html5Qrcode === "undefined") {
    notify("Thư viện quét QR chưa tải được. Kiểm tra kết nối mạng.");
    return;
  }

  box.classList.remove("hidden");
  const statusEl = document.getElementById("qr-scan-status");
  if (statusEl) statusEl.textContent = "Đang bật camera...";

  try {
    qrScannerInstance = new Html5Qrcode("qr-reader");
    await qrScannerInstance.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (decodedText) => handleQrDecoded(decodedText),
      () => {}
    );
    if (statusEl) statusEl.textContent = "Sẵn sàng quét: đưa mã QR của học sinh vào khung.";
  } catch (_) {
    if (statusEl) statusEl.textContent = "Không mở được camera. Hãy cấp quyền camera cho trình duyệt.";
  }
}

async function stopQrScanner() {
  const box = document.getElementById("qr-scanner-box");
  if (qrScannerInstance) {
    try {
      await qrScannerInstance.stop();
      await qrScannerInstance.clear();
    } catch (_) {}
    qrScannerInstance = null;
  }
  box?.classList.remove("scan-ok");
  box?.classList.add("hidden");
}

function handleQrDecoded(rawText) {
  const clean = String(rawText || "").trim();
  const nowMs = Date.now();
  if (!clean || (clean === lastScannedCode && nowMs - lastScanTime < 2000)) return;
  lastScannedCode = clean;
  lastScanTime = nowMs;

  const parts = clean.split("|").map(s => s.trim());
  const targetLop = parts.length >= 2 ? parts[0].toUpperCase() : "";
  const targetMaHS = (parts.length >= 2 ? parts[1] : parts[0]).toUpperCase();

  const student = allStudentsData.find(s => {
    const sameId = String(s.maHS || "").trim().toUpperCase() === targetMaHS;
    const sameClass = !targetLop || String(s.lop || "").trim().toUpperCase() === targetLop;
    return sameId && sameClass;
  });

  const statusEl = document.getElementById("qr-scan-status");
  if (!student) {
    playScanBeep(false);
    if (statusEl) statusEl.textContent = `Không tìm thấy học sinh cho mã QR: ${clean}`;
    return;
  }

  const assignedClass = getAssignedClassForStaff();
  if (assignedClass && String(student.lop || "").trim().toUpperCase() !== assignedClass) {
    playScanBeep(false);
    if (statusEl) {
      statusEl.textContent = `⛔ Học sinh ${student.hoTen} thuộc lớp ${student.lop}, không thuộc lớp ${assignedClass} bạn phụ trách!`;
    }
    return;
  }

  playScanBeep(true);

  const attSelect = document.getElementById("att-class-select");
  if (attSelect && !attSelect.disabled && attSelect.value !== student.lop) {
    attSelect.value = student.lop;
  }

  const scanTime = getNowTimeHMS();
  const key = `${student.lop}_${student.maHS}`;
  if (!attendanceDraft[key]) attendanceDraft[key] = { trangThai: "", gioDiemDanh: "", ghiChu: "" };
  attendanceDraft[key].trangThai = "CoMat";
  attendanceDraft[key].gioDiemDanh = scanTime;

  renderAttendanceTable();
  flashRow(key, true);
  const scanBox = document.getElementById("qr-scanner-box");
  if (scanBox) {
    scanBox.classList.remove("scan-ok");
    void scanBox.offsetWidth;
    scanBox.classList.add("scan-ok");
  }
  if (statusEl) {
    statusEl.textContent = `Đã điểm danh Có mặt: ${student.tenThanh ? student.tenThanh + " " : ""}${student.hoTen} (${student.maHS}) lúc ${scanTime}`;
  }
}

function openStudentQrModal(lop, maHS) {
  const st = allStudentsData.find(s => s.lop === lop && s.maHS === maHS);
  if (!st) return;

  currentQrStudent = st;
  const classEl = document.getElementById("qr-modal-class");
  const nameEl = document.getElementById("qr-modal-name");
  const idEl = document.getElementById("qr-modal-id");
  const qrBox = document.getElementById("qr-canvas-box");

  if (classEl) classEl.textContent = st.lop;
  if (nameEl) nameEl.textContent = `${st.tenThanh ? st.tenThanh + " " : ""}${st.hoTen}`;
  if (idEl) idEl.textContent = `Mã HS: ${st.maHS}`;

  if (qrBox && typeof QRCode !== "undefined") {
    qrBox.innerHTML = "";
    new QRCode(qrBox, {
      text: String(st.maHS || "").trim(),
      width: 190,
      height: 190,
      correctLevel: QRCode.CorrectLevel.M
    });
  }

  document.getElementById("qr-modal")?.classList.remove("hidden");
}

function closeQrModal(e) {
  const modal = document.getElementById("qr-modal");
  if (!modal) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
}

function downloadCurrentQr() {
  if (!currentQrStudent) return;
  const box = document.getElementById("qr-canvas-box");
  const img = box?.querySelector("img");
  const canvas = box?.querySelector("canvas");
  const dataUrl = img ? img.src : (canvas ? canvas.toDataURL("image/png") : "");
  if (!dataUrl) return;

  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `QR_${currentQrStudent.lop}_${currentQrStudent.maHS}.png`;
  a.click();
}

// ================= ĐIỂM SỐ (30 BÀI + 3 KIỂM TRA) =================
function calcAverage(lessons, tests) {
  const nums = [...toValidScores(lessons), ...toValidScores(tests)];
  if (nums.length === 0) return "-";
  return (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1);
}

function renderScoresTable() {
  _renderScoresTable();
  tintAllScores();
}

function _renderScoresTable() {
  if (isParentUser()) return;
  const selectedClass = document.getElementById("score-class-select")?.value || "";
  const viewMode = document.getElementById("score-view-mode")?.value || "tests";
  const thead = document.getElementById("scores-thead");
  const tbody = document.getElementById("scores-tbody");
  if (!thead || !tbody) return;
  const rows = allStudentsData.filter(s => s.lop === selectedClass);
  const readOnlyAttr = isAttendanceOnlyUser() ? "disabled" : "";

  if (viewMode === "tests") {
    thead.innerHTML = `
      <tr>
        <th>Mã</th>
        <th>Tên Thánh & Họ Tên</th>
        <th>KT Lần 1</th>
        <th>KT Lần 2</th>
        <th>KT Lần 3</th>
        <th>TB 30 Bài</th>
        <th>ĐTB Chung</th>
      </tr>
    `;
  } else {
    let cols = "";
    for (let i = 1; i <= 30; i++) cols += `<th>B${i}</th>`;
    thead.innerHTML = `<tr><th>Mã HS</th><th>Tên Thánh & Họ Tên</th>${cols}</tr>`;
  }

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${viewMode === "tests" ? 7 : 32}" class="empty-cell">Chưa có học sinh để xem điểm.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(st => {
    const key = `${st.lop}_${st.maHS}`;
    if (!scoresDraft[key]) {
      scoresDraft[key] = { lessons: new Array(30).fill(""), tests: ["", "", ""] };
    }
    const d = scoresDraft[key];

    if (viewMode === "tests") {
      const lessonNums = toValidScores(d.lessons);
      const avgL = lessonNums.length ? (lessonNums.reduce((a, b) => a + b, 0) / lessonNums.length).toFixed(1) : "-";
      const avgAll = calcAverage(d.lessons, d.tests);

      return `
        <tr>
          <td><strong>${st.maHS}</strong></td>
          <td><span style="color:#64748b;font-size:12px;">${st.tenThanh || ""}</span><br/><strong>${st.hoTen}</strong></td>
          <td><input type="number" step="0.5" min="0" max="10" class="score-input" ${readOnlyAttr} value="${d.tests[0]}" onchange="updateTestScore('${key}',0,this.value)" /></td>
          <td><input type="number" step="0.5" min="0" max="10" class="score-input" ${readOnlyAttr} value="${d.tests[1]}" onchange="updateTestScore('${key}',1,this.value)" /></td>
          <td><input type="number" step="0.5" min="0" max="10" class="score-input" ${readOnlyAttr} value="${d.tests[2]}" onchange="updateTestScore('${key}',2,this.value)" /></td>
          <td><strong>${avgL}</strong></td>
          <td><span class="avg-badge">${avgAll}</span></td>
        </tr>
      `;
    }

    let cells = `<td><strong>${st.maHS}</strong></td><td><strong>${st.hoTen}</strong></td>`;
    for (let i = 0; i < 30; i++) {
      cells += `<td><input type="number" step="0.5" min="0" max="10" class="score-input" ${readOnlyAttr} value="${d.lessons[i]}" onchange="updateLessonScore('${key}',${i},this.value)" /></td>`;
    }
    return `<tr>${cells}</tr>`;
  }).join("");
}

function parseScoreInput(val) {
  if (isEmptyScoreVal(val)) return "";
  const num = Number(val);
  if (!Number.isFinite(num)) return "";
  return Math.min(10, Math.max(0, num));
}

function updateTestScore(key, idx, val) {
  if (isAttendanceOnlyUser()) return;
  if (!scoresDraft[key]) scoresDraft[key] = { lessons: new Array(30).fill(""), tests: ["", "", ""] };
  scoresDraft[key].tests[idx] = parseScoreInput(val);
  renderScoresTable();
}

function updateLessonScore(key, idx, val) {
  if (isAttendanceOnlyUser()) return;
  if (!scoresDraft[key]) scoresDraft[key] = { lessons: new Array(30).fill(""), tests: ["", "", ""] };
  scoresDraft[key].lessons[idx] = parseScoreInput(val);
  tintAllScores();
}

async function saveScores() {
  if (isParentUser() || !isApiConfigured()) return;
  if (isAttendanceOnlyUser()) {
    notify("⛔ Tài khoản vai trò DiemDanh chỉ được điểm danh, không có quyền thay đổi điểm số!");
    return;
  }

  const assignedClass = getAssignedClassForStaff();
  const lop = assignedClass || document.getElementById("score-class-select")?.value || "";
  const btn = document.getElementById("btn-save-scores");

  const scores = allStudentsData.filter(s => s.lop === lop).map(st => {
    const key = `${st.lop}_${st.maHS}`;
    const d = scoresDraft[key] || { lessons: new Array(30).fill(""), tests: ["", "", ""] };
    return {
      maHS: st.maHS,
      tenThanh: st.tenThanh || "",
      hoTen: st.hoTen || "",
      lessons: d.lessons,
      tests: d.tests
    };
  });

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang lưu...</span>';
  }

  try {
    const data = await postApi({
      action: "saveScores",
      lop,
      scores,
      username: currentUser.username || ""
    });
    if (data.status === "success") {
      notify(`Đã lưu điểm cho ${lop}`);
      burstConfetti(btn);
      loadDataByDate(document.getElementById("att-date")?.value || getTodayStr());
    } else {
      notify(data.message || "Lưu điểm thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi lưu bảng điểm.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu bảng điểm';
    }
  }
}

// ================= DANH SÁCH THIẾU NHI & ĐÁNH GIÁ CUỐI NĂM =================
function renderAllStudentsTable(filterClass) {
  if (isParentUser()) return;
  const tbody = document.getElementById("all-students-body");
  if (!tbody) return;
  const rows = filterClass === "ALL" ? allStudentsData : allStudentsData.filter(s => s.lop === filterClass);
  const canInspect = canInspectStudentDetail();

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Chưa có dữ liệu thiếu nhi.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(st => {
    const key = `${st.lop}_${st.maHS}`;
    const rawEval = evaluationsDraft[key] || st.ketQuaCuoiNam || "DangHoc";
    const evalVal = (rawEval === "LenLop" || rawEval === "OLai" || rawEval === "DangHoc") ? rawEval : "DangHoc";
    const editable = canEditStudentEvaluation(st.lop);
    const evalClass = evalVal === "LenLop" ? "eval-pass" : (evalVal === "OLai" ? "eval-repeat" : "");

    const nameCellHtml = canInspect
      ? `<button type="button" class="student-name-link" onclick="openStudentDetailModal('${st.lop}','${st.maHS}')">${st.hoTen}</button>`
      : `<strong>${st.hoTen}</strong>`;

    return `
      <tr>
        <td><strong>${st.maHS}</strong></td>
        <td>${st.lop}</td>
        <td>${nameCellHtml}</td>
        <td>${st.ngaySinh || ""}</td>
        <td>${st.phuHuynh || ""}</td>
        <td>
          <select class="eval-select ${evalClass}" ${editable ? "" : "disabled"} onchange="updateEvaluation('${key}', this.value)">
            <option value="DangHoc" ${evalVal === "DangHoc" ? "selected" : ""}>Đang học</option>
            <option value="LenLop" ${evalVal === "LenLop" ? "selected" : ""}>Lên lớp</option>
            <option value="OLai" ${evalVal === "OLai" ? "selected" : ""}>Ở lại lớp</option>
          </select>
        </td>
        <td>
          <button type="button" class="btn-qr-mini" onclick="openStudentQrModal('${st.lop}','${st.maHS}')">
            <i class="fa-solid fa-qrcode"></i> Mã QR
          </button>
        </td>
      </tr>
    `;
  }).join("");
}

function updateEvaluation(key, val) {
  evaluationsDraft[key] = val;
  const currentFilter = document.getElementById("filter-student-class")?.value || "ALL";
  renderAllStudentsTable(currentFilter);
}

async function saveEvaluations() {
  if (isParentUser() || isAttendanceOnlyUser() || !isApiConfigured()) return;
  const btn = document.getElementById("btn-save-evaluations");

  const items = allStudentsData
    .filter(st => canEditStudentEvaluation(st.lop))
    .map(st => ({
      lop: st.lop,
      maHS: st.maHS,
      ketQuaCuoiNam: evaluationsDraft[`${st.lop}_${st.maHS}`] || "DangHoc"
    }));

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang lưu...</span>';
  }

  try {
    const data = await postApi({
      action: "saveEvaluations",
      items,
      username: currentUser.username || ""
    });
    if (data.status === "success") {
      notify("Đã lưu đánh giá cuối năm thành công!");
      burstConfetti(btn);
      loadDataByDate(document.getElementById("att-date")?.value || getTodayStr());
    } else {
      notify(data.message || "Lưu đánh giá thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi lưu đánh giá.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu đánh giá';
    }
  }
}

// ================= THỐNG KÊ CHUYÊN CẦN PHÉP / KHÔNG PHÉP =================
function getAttendanceCounts(summary) {
  const logs = Array.isArray(summary?.logs) ? summary.logs : [];
  let coMat = 0;
  let vangPhep = 0;
  let vangKhongPhep = 0;
  let vangKhac = 0;

  if (logs.length > 0) {
    logs.forEach(item => {
      if (item.trangThai === "CoMat") coMat++;
      else if (item.trangThai === "VangPhep") vangPhep++;
      else if (item.trangThai === "VangKhongPhep") vangKhongPhep++;
      else if (item.trangThai === "VangMat") vangKhac++;
    });
  } else {
    coMat = Number(summary?.coMat || 0);
    vangKhongPhep = Number(summary?.vangMat || 0);
  }

  const tongVang = vangPhep + vangKhongPhep + vangKhac;
  return { coMat, vangPhep, vangKhongPhep, tongVang };
}

function renderAbsentStatCard(counts) {
  return `
    <div class="mini-stat bad">
      <span>Vắng mặt</span>
      <strong>${counts.tongVang}</strong>
      <small class="absent-breakdown">Phép: ${counts.vangPhep} • Không phép: ${counts.vangKhongPhep}</small>
    </div>
  `;
}

// ================= CHI TIẾT THIẾU NHI (CHO ADMIN & GIAO LY VIEN) =================
function buildStudentDetailCardHtml(child) {
  const key = `${child.lop}_${child.maHS}`;
  const sum = child.attendanceSummary || { coMat: 0, vangMat: 0, logs: [] };
  const counts = getAttendanceCounts(sum);
  const draftScore = scoresDraft[key];
  const lessons = draftScore ? draftScore.lessons : (Array.isArray(child.lessons) ? child.lessons : new Array(30).fill(""));
  const tests = draftScore ? draftScore.tests : (Array.isArray(child.tests) ? child.tests : ["", "", ""]);
  const evalCode = evaluationsDraft[key] || child.ketQuaCuoiNam || "DangHoc";
  const avgAll = calcAverage(lessons, tests);

  const lessonsHtml = lessons.map((v, i) => `
    <div class="lesson-cell tone-${toneOf(v)}" style="animation:riseIn .45s var(--ease) both;animation-delay:${i * 14}ms"><span>B${i + 1}</span><strong>${isEmptyScoreVal(v) ? "-" : v}</strong></div>
  `).join("");

  return `
    <div class="panel-card">
      <div class="child-top">
        <div>
          <span class="kpi-tag teal">${child.lop} • Mã HS: ${child.maHS}</span>
          <h3>${child.tenThanh ? child.tenThanh + " " : ""}${child.hoTen}</h3>
          <p>Ngày sinh: ${child.ngaySinh || "-"}</p>
        </div>
        <div class="child-summary-right">
          <div class="child-status-box">
            <span>Kết quả</span>
            <div style="margin-top:6px;">${evaluationPill(evalCode)}</div>
          </div>
          <div class="child-avg"><span>ĐTB Chung</span><strong>${avgAll}</strong></div>
        </div>
      </div>

      <div class="sec-label">Chuyên cần</div>
      <div class="child-att-grid">
        <div class="mini-stat ok single-center"><span>Đi học đầy đủ</span><strong>${counts.coMat}</strong></div>
        ${renderAbsentStatCard(counts)}
        <div class="mini-stat neutral single-center"><span>Hôm nay</span><div style="margin-top:6px;">${statusPill(child.trangThai)}</div></div>
      </div>

      <div class="sec-label">3 Lần Kiểm tra</div>
      <div class="tests-grid">
        <div class="test-cell"><span>KT 1</span><strong>${isEmptyScoreVal(tests[0]) ? "-" : tests[0]}</strong></div>
        <div class="test-cell"><span>KT 2</span><strong>${isEmptyScoreVal(tests[1]) ? "-" : tests[1]}</strong></div>
        <div class="test-cell"><span>KT 3</span><strong>${isEmptyScoreVal(tests[2]) ? "-" : tests[2]}</strong></div>
      </div>

      <div class="sec-label">30 Bài học</div>
      <div class="lessons-grid">${lessonsHtml}</div>
    </div>
  `;
}

function openStudentDetailModal(lop, maHS) {
  if (!canInspectStudentDetail()) return;
  const st = allStudentsData.find(s => s.lop === lop && s.maHS === maHS);
  if (!st) return;

  const body = document.getElementById("student-detail-body");
  if (!body) return;
  body.innerHTML = buildStudentDetailCardHtml(st);
  document.getElementById("student-detail-modal")?.classList.remove("hidden");
}

function closeStudentDetailModal(e) {
  const modal = document.getElementById("student-detail-modal");
  if (!modal) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
}

// ================= GIAO DIỆN PHỤ HUYNH =================
function statusPill(st) {
  if (st === "CoMat") return '<span class="pill ok">✅ Có mặt</span>';
  if (st === "VangPhep" || st === "VangKhongPhep" || st === "VangMat") {
    return '<span class="pill bad">❌ Vắng mặt</span>';
  }
  return '<span class="pill none">Chưa điểm danh</span>';
}

function evaluationPill(code) {
  if (code === "LenLop") return '<span class="pill ok">🎓 Lên lớp</span>';
  if (code === "OLai") return '<span class="pill bad">📌 Ở lại lớp</span>';
  return '<span class="pill none">📚 Đang học</span>';
}

function renderParentChildrenView(list) {
  const box = document.getElementById("parent-children-container");
  if (!box) return;
  if (!Array.isArray(list) || list.length === 0) {
    box.innerHTML = '<div class="panel-card empty-cell">Tài khoản chưa liên kết với học sinh nào.</div>';
    return;
  }

  box.innerHTML = list.map(child => {
    const sum = child.attendanceSummary || { coMat: 0, vangMat: 0, logs: [] };
    const counts = getAttendanceCounts(sum);
    const lessons = Array.isArray(child.lessons) ? child.lessons.slice(0, 30) : new Array(30).fill("");
    while (lessons.length < 30) lessons.push("");
    const tests = Array.isArray(child.tests) ? child.tests.slice(0, 3) : ["", "", ""];
    while (tests.length < 3) tests.push("");
    const avgAll = calcAverage(lessons, tests);

    const lessonsHtml = lessons.map((v, i) => `
      <div class="lesson-cell tone-${toneOf(v)}" style="animation:riseIn .45s var(--ease) both;animation-delay:${i * 14}ms"><span>B${i + 1}</span><strong>${isEmptyScoreVal(v) ? "-" : v}</strong></div>
    `).join("");

    return `
      <div class="panel-card">
        <div class="child-top">
          <div>
            <span class="kpi-tag teal">${child.lop || ""} • Mã HS: ${child.maHS || ""}</span>
            <h3>${child.tenThanh ? child.tenThanh + " " : ""}${child.hoTen || ""}</h3>
            <p>Ngày sinh: ${child.ngaySinh || "-"}</p>
          </div>
          <div class="child-summary-right">
            <div class="child-status-box">
              <span>Kết quả</span>
              <div style="margin-top:6px;">${evaluationPill(child.ketQuaCuoiNam)}</div>
            </div>
            <div class="child-avg"><span>ĐTB Chung</span><strong>${avgAll}</strong></div>
          </div>
        </div>

        <div class="sec-label">Chuyên cần</div>
        <div class="child-att-grid">
          <div class="mini-stat ok single-center"><span>Đi học đầy đủ</span><strong>${counts.coMat}</strong></div>
          ${renderAbsentStatCard(counts)}
          <div class="mini-stat neutral single-center"><span>Hôm nay</span><div style="margin-top:6px;">${statusPill(child.trangThai)}</div></div>
        </div>

        <div class="sec-label">3 Lần Kiểm tra</div>
        <div class="tests-grid">
          <div class="test-cell"><span>KT 1</span><strong>${isEmptyScoreVal(tests[0]) ? "-" : tests[0]}</strong></div>
          <div class="test-cell"><span>KT 2</span><strong>${isEmptyScoreVal(tests[1]) ? "-" : tests[1]}</strong></div>
          <div class="test-cell"><span>KT 3</span><strong>${isEmptyScoreVal(tests[2]) ? "-" : tests[2]}</strong></div>
        </div>

        <div class="sec-label">30 Bài học</div>
        <div class="lessons-grid">${lessonsHtml}</div>
      </div>
    `;
  }).join("");
}


// ================= CHẾ ĐỘ BẢO TRÌ & PHẢN HỒI LÀM MỚI =================
const DEFAULT_MAINTENANCE_TITLE = "Hệ thống đang bảo trì";
const DEFAULT_MAINTENANCE_MESSAGE =
  "Cổng Giáo Lý Họ Đạo Tân Thành đang được bảo trì và cập nhật để hoạt động ổn định hơn. Vui lòng quay lại sau ít phút.";
const MAINTENANCE_STORAGE_KEY = "tanthanh_maintenance_state_v1";

let maintenanceState = {
  enabled: false,
  title: DEFAULT_MAINTENANCE_TITLE,
  message: DEFAULT_MAINTENANCE_MESSAGE,
  updatedAt: ""
};

let refreshFeedbackTimer = null;

function loadSavedMaintenanceState() {
  try {
    const raw = localStorage.getItem(MAINTENANCE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      maintenanceState = {
        enabled: Boolean(parsed.enabled),
        title: String(parsed.title || "").trim() || DEFAULT_MAINTENANCE_TITLE,
        message: String(parsed.message || "").trim() || DEFAULT_MAINTENANCE_MESSAGE,
        updatedAt: String(parsed.updatedAt || "")
      };
    }
  } catch (_) {}
}

function saveLocalMaintenanceState() {
  try {
    localStorage.setItem(MAINTENANCE_STORAGE_KEY, JSON.stringify(maintenanceState));
  } catch (_) {}
}

function applyMaintenanceState(nextState = null) {
  if (nextState && typeof nextState === "object") {
    maintenanceState = {
      enabled: nextState.enabled !== undefined ? Boolean(nextState.enabled) : maintenanceState.enabled,
      title:
        nextState.title !== undefined && String(nextState.title).trim() !== ""
          ? String(nextState.title).trim()
          : (maintenanceState.title || DEFAULT_MAINTENANCE_TITLE),
      message:
        nextState.message !== undefined && String(nextState.message).trim() !== ""
          ? String(nextState.message).trim()
          : (maintenanceState.message || DEFAULT_MAINTENANCE_MESSAGE),
      updatedAt: nextState.updatedAt || maintenanceState.updatedAt || getNowTimeHMS()
    };
    saveLocalMaintenanceState();
  }

  const overlay = document.getElementById("maintenance-overlay");
  const titleEl = document.getElementById("maint-title");
  const msgEl = document.getElementById("maint-message-text");
  const quickDisableBtn = document.getElementById("btn-maint-disable-quick");
  const adminBox = document.getElementById("maintenance-admin-box");
  const adminBadge = document.getElementById("maint-admin-badge");
  const toggleBtn = document.getElementById("btn-toggle-maintenance");
  const titleInput = document.getElementById("maintenance-custom-title");
  const msgInput = document.getElementById("maintenance-custom-message");
  const lastUpdatedEl = document.getElementById("maint-last-updated-text");

  const isAdmin = isAdminUser();
  const shouldShowOverlay = Boolean(maintenanceState.enabled) && !isAdmin;

  if (titleEl) {
    titleEl.textContent = maintenanceState.title || DEFAULT_MAINTENANCE_TITLE;
  }
  if (msgEl) {
    msgEl.innerHTML = renderRichText(maintenanceState.message || DEFAULT_MAINTENANCE_MESSAGE);
  }
  if (overlay) {
    overlay.classList.toggle("hidden", !shouldShowOverlay);
  }
  if (quickDisableBtn) {
    quickDisableBtn.classList.toggle("hidden", !(maintenanceState.enabled && isAdmin));
  }

  if (adminBox) {
    adminBox.classList.toggle("hidden", !isAdmin);
    adminBox.classList.toggle("is-active", Boolean(maintenanceState.enabled));
  }

  if (titleInput && document.activeElement !== titleInput && !titleInput.value) {
    titleInput.value = maintenanceState.title || DEFAULT_MAINTENANCE_TITLE;
  }
  if (msgInput && document.activeElement !== msgInput && !rteGet("maintenance-custom-message")) {
    rteSet("maintenance-custom-message", maintenanceState.message || DEFAULT_MAINTENANCE_MESSAGE);
  }

  if (adminBadge) {
    if (maintenanceState.enabled) {
      adminBadge.className = "maint-state-pill is-on";
      adminBadge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Đang bật bảo trì';
    } else {
      adminBadge.className = "maint-state-pill is-off";
      adminBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Đang hoạt động bình thường';
    }
  }

  if (toggleBtn) {
    toggleBtn.classList.toggle("is-maint-on", Boolean(maintenanceState.enabled));
    if (maintenanceState.enabled) {
      toggleBtn.innerHTML = '<i class="fa-solid fa-power-off"></i> <span>Tắt chế độ bảo trì</span>';
    } else {
      toggleBtn.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> <span>Bật chế độ bảo trì</span>';
    }
  }

  if (lastUpdatedEl) {
    lastUpdatedEl.textContent = maintenanceState.updatedAt
      ? `Cập nhật lúc ${maintenanceState.updatedAt}`
      : "Chưa có thay đổi trạng thái bảo trì";
  }
}

async function syncMaintenanceWithBackend(action, extra = {}) {
  const nowStr = getNowTimeHMS();
  const customTitle =
    (document.getElementById("maintenance-custom-title")?.value || "").trim() ||
    maintenanceState.title ||
    DEFAULT_MAINTENANCE_TITLE;
  const customMsg =
    rteGet("maintenance-custom-message") ||
    maintenanceState.message ||
    DEFAULT_MAINTENANCE_MESSAGE;

  const nextEnabled =
    action === "setMaintenance"
      ? Boolean(extra.enabled)
      : Boolean(maintenanceState.enabled);

  maintenanceState = {
    enabled: nextEnabled,
    title: customTitle,
    message: customMsg,
    updatedAt: nowStr
  };
  saveLocalMaintenanceState();
  applyMaintenanceState();

  if (!isApiConfigured()) {
    return { ok: true, localOnly: true };
  }

  try {
    const res = await postApi({
      action: "setMaintenance",
      enabled: maintenanceState.enabled,
      title: maintenanceState.title,
      message: maintenanceState.message,
      updatedAt: nowStr,
      username: currentUser?.username || ""
    });
    if (res && res.maintenance && typeof res.maintenance === "object") {
      applyMaintenanceState(res.maintenance);
    }
    return { ok: true, serverData: res };
  } catch (_) {
    return { ok: true, localOnly: true };
  }
}

async function toggleMaintenanceMode() {
  if (!isAdminUser()) {
    notify("⛔ Chỉ Admin mới có quyền bật hoặc tắt chế độ bảo trì.");
    return;
  }
  const msgInput = document.getElementById("maintenance-custom-message");
  const typedMsg = rteGet("maintenance-custom-message");
  if (!typedMsg && !maintenanceState.enabled) {
    notify("⛔ Vui lòng nhập nội dung thông báo bảo trì trước khi bật.");
    msgInput?.focus();
    return;
  }

  const nextEnabled = !maintenanceState.enabled;
  const btn = document.getElementById("btn-toggle-maintenance");
  if (btn) btn.disabled = true;

  try {
    await syncMaintenanceWithBackend("setMaintenance", { enabled: nextEnabled });
    notify(
      nextEnabled
        ? "Đã bật chế độ bảo trì và cập nhật nội dung thông báo."
        : "Đã tắt chế độ bảo trì, hệ thống hoạt động bình thường."
    );
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function saveMaintenanceMessageOnly() {
  if (!isAdminUser()) {
    notify("⛔ Chỉ Admin mới có quyền chỉnh sửa nội dung bảo trì.");
    return;
  }
  const titleInput = document.getElementById("maintenance-custom-title");
  const msgInput = document.getElementById("maintenance-custom-message");
  const typedTitle = (titleInput?.value || "").trim() || DEFAULT_MAINTENANCE_TITLE;
  const typedMsg = rteGet("maintenance-custom-message");
  if (!typedMsg) {
    notify("⛔ Nội dung thông báo bảo trì không được để trống.");
    msgInput?.focus();
    return;
  }

  maintenanceState.title = typedTitle;
  maintenanceState.message = typedMsg;
  await syncMaintenanceWithBackend("updateMaintenanceMessage", { enabled: maintenanceState.enabled });
  notify("Đã lưu tiêu đề và nội dung thông báo bảo trì.");
}

function closeMaintenanceToLogin() {
  reportLogout();
  const overlay = document.getElementById("maintenance-overlay");
  if (overlay) overlay.classList.add("hidden");
  stopQrScanner();
  closeStudentDetailModal();
  closeNoticePopup();
  try {
    localStorage.removeItem("tanthanh_user");
    sessionStorage.removeItem("tanthanh_user");
  } catch (_) {}
  currentUser = null;
  noticesData = [];
  shownNoticePopupKeys.clear();
  resetLoginForms();
  document.getElementById("dashboard-screen")?.classList.add("hidden");
  document.getElementById("login-screen")?.classList.remove("hidden");
}

async function disableMaintenanceFromOverlay() {
  if (!isAdminUser()) return;
  await syncMaintenanceWithBackend("setMaintenance", { enabled: false });
  notify("Đã tắt chế độ bảo trì.");
}

async function retryMaintenanceCheck() {
  const btn = document.getElementById("btn-maint-retry");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Đang kiểm tra...';
  }
  try {
    loadSavedMaintenanceState();
    await loadDataByDate(document.getElementById("att-date")?.value || getTodayStr());
    applyMaintenanceState();
    if (!maintenanceState.enabled) {
      showToast("Hệ thống đã hoạt động trở lại!", "success");
    } else {
      showToast("Hệ thống vẫn đang trong thời gian bảo trì.", "info");
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Kiểm tra lại ngay';
    }
  }
}

function setRefreshUiState(state, timeLabel = "") {
  const btn = document.getElementById("btn-refresh-notices");
  const icon = document.getElementById("icon-refresh-notices");
  const label = document.getElementById("label-refresh-notices");
  const badge = document.getElementById("notice-refresh-indicator");
  const badgeText = document.getElementById("notice-refresh-text");

  if (refreshFeedbackTimer) {
    clearTimeout(refreshFeedbackTimer);
    refreshFeedbackTimer = null;
  }

  if (state === "loading") {
    if (btn) {
      btn.disabled = true;
      btn.classList.remove("is-refreshed");
    }
    if (icon) {
      icon.className = "fa-solid fa-circle-notch fa-spin";
    }
    if (label) {
      label.textContent = "Đang làm mới...";
    }
    if (badge && badgeText) {
      badge.classList.remove("hidden");
      badge.classList.add("is-loading");
      badgeText.textContent = "Đang tải dữ liệu mới...";
    }
  } else if (state === "done") {
    const stamp = timeLabel || getNowTimeHMS();
    if (btn) {
      btn.disabled = false;
      btn.classList.add("is-refreshed");
    }
    if (icon) {
      icon.className = "fa-solid fa-check";
    }
    if (label) {
      label.textContent = "Đã làm mới";
    }
    if (badge && badgeText) {
      badge.classList.remove("hidden", "is-loading");
      badgeText.textContent = `Đã làm mới lúc ${stamp}`;
    }

    refreshFeedbackTimer = setTimeout(() => {
      if (btn) btn.classList.remove("is-refreshed");
      if (icon) icon.className = "fa-solid fa-rotate-right";
      if (label) label.textContent = "Làm mới";
    }, 2500);
  } else {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("is-refreshed");
    }
    if (icon) {
      icon.className = "fa-solid fa-rotate-right";
    }
    if (label) {
      label.textContent = "Làm mới";
    }
  }
}

async function handleRefreshNotices() {
  setRefreshUiState("loading");
  const targetDate = document.getElementById("att-date")?.value || getTodayStr();
  try {
    await loadDataByDate(targetDate);
    const doneTime = getNowTimeHMS();
    setRefreshUiState("done", doneTime);
    showToast(`Đã làm mới bảng thông báo lúc ${doneTime}`, "success");
  } catch (_) {
    setRefreshUiState("idle");
    showToast("Không thể làm mới thông báo lúc này.", "error");
  }
}

// ================= ĐỔI THÔNG TIN TÀI KHOẢN (ADMIN / DIEMDANH / GIAOLYVIEN) =================
function canEditAccountProfile() {
  const role = getRoleNormalized().replace(/\s+/g, "");
  return ["admin", "diemdanh", "giaolyvien", "giáo lý viên", "điểm danh", "phuhuynh"].includes(getRoleNormalized())
    || role === "admin" || role === "diemdanh" || role === "giaolyvien" || role === "phuhuynh";
}

function syncAccountNameTrigger() {
  const nameEl = document.getElementById("display-name");
  if (!nameEl) return;
  const allowed = canEditAccountProfile();
  nameEl.classList.toggle("profile-name-editable", allowed);
  nameEl.title = allowed
    ? (isParentUser() ? "Bấm để đổi Ảnh đại diện, Họ tên, Mật khẩu" : "Bấm để đổi Ảnh đại diện, Email (tên đăng nhập), Họ tên, Mật khẩu, Email nhận OTP")
    : "";
  nameEl.onclick = allowed ? openAccountModal : null;
}

function openAccountModal() {
  if (!canEditAccountProfile()) return;
  const emailEl = document.getElementById("acc-email");
  const hotenEl = document.getElementById("acc-hoten");
  const otpEmailEl = document.getElementById("acc-otp-email");
  const pwEl = document.getElementById("acc-matkhau");

  const currentLoginEmail = currentUser?.username || "";
  const currentOtpEmail = currentUser?.otpEmail || currentUser?.email || "";
  const currentPassword = currentUser?.matKhau || pendingLoginCreds?.password || "";

  if (emailEl) emailEl.value = currentLoginEmail;
  if (hotenEl) hotenEl.value = currentUser?.hoTen || "";
  if (otpEmailEl) otpEmailEl.value = currentOtpEmail;
  if (pwEl) pwEl.value = currentPassword;

  document.getElementById("account-modal")?.classList.remove("hidden");
}

function closeAccountModal(e) {
  const modal = document.getElementById("account-modal");
  if (!modal) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
}

let accountUpdateBusy = false;
let lastAccountSubmitAt = 0;
let pendingAccountUpdate = null; // { payload, otpToken, matKhau } khi đang chờ OTP đổi mật khẩu

function applyAccountUpdateSuccess(user, newPassword, message) {
  currentUser = {
    ...currentUser,
    ...user,
    matKhau: newPassword || currentUser.matKhau || ""
  };
  try {
    if (localStorage.getItem("tanthanh_user")) {
      localStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
    }
    if (sessionStorage.getItem("tanthanh_user")) {
      sessionStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
    }
  } catch (_) {}

  const nameEl = document.getElementById("display-name");
  if (nameEl) nameEl.textContent = currentUser.hoTen || "Người dùng";
  syncAccountNameTrigger();
  closeAccountModal();
  notify(message || "Đã cập nhật thông tin tài khoản thành công!");
}

function showAccountOtpStep(data) {
  document.getElementById("account-form")?.classList.add("hidden");
  document.getElementById("account-otp-form")?.classList.remove("hidden");

  const hintEl = document.getElementById("acc-otp-hint");
  if (hintEl) {
    const masked = data && data.maskedEmail ? escapeHtml(data.maskedEmail) : "email của bạn";
    hintEl.innerHTML =
      `Để bảo mật, mã OTP 6 số đã được gửi tới <strong>${masked}</strong> (hiệu lực <strong>5 phút</strong>). ` +
      `Nhập mã này để hoàn tất đổi mật khẩu.`;
  }
  const errEl = document.getElementById("acc-otp-error");
  if (errEl) errEl.textContent = "";
  const codeEl = document.getElementById("acc-otp-code");
  if (codeEl) {
    codeEl.value = "";
    codeEl.focus();
  }
}

function resetAccountOtpStep() {
  pendingAccountUpdate = null;
  document.getElementById("account-otp-form")?.classList.add("hidden");
  document.getElementById("account-form")?.classList.remove("hidden");
  const errEl = document.getElementById("acc-otp-error");
  if (errEl) errEl.textContent = "";
  const codeEl = document.getElementById("acc-otp-code");
  if (codeEl) codeEl.value = "";
}

async function handleUpdateAccountProfile(e) {
  if (e && e.preventDefault) e.preventDefault();

  // Form này được gắn sự kiện submit ở 2 nơi nên chặn gọi trùng (tránh gửi 2 email OTP)
  const nowTs = Date.now();
  if (accountUpdateBusy || nowTs - lastAccountSubmitAt < 600) return;
  lastAccountSubmitAt = nowTs;

  if (!canEditAccountProfile() || !isApiConfigured()) {
    notify("⛔ Bạn không có quyền thực hiện thao tác này.");
    return;
  }

  const hoTen = (document.getElementById("acc-hoten")?.value || "").trim();
  const parentMode = isParentUser();
  // Phụ huynh không được đổi tên đăng nhập: luôn giữ nguyên tên đăng nhập hiện tại
  const emailLogin = parentMode
    ? String(currentUser?.username || "").trim()
    : (document.getElementById("acc-email")?.value || "").trim();
  const otpEmail = parentMode
    ? String(currentUser?.otpEmail || currentUser?.email || "").trim()
    : (document.getElementById("acc-otp-email")?.value || "").trim();
  const matKhau = (document.getElementById("acc-matkhau")?.value || "").trim();
  const btn = document.getElementById("btn-save-account");

  if (!emailLogin || !hoTen || (!parentMode && !otpEmail)) {
    notify(parentMode
      ? "⛔ Vui lòng nhập Họ tên."
      : "⛔ Vui lòng nhập đầy đủ Email (tên đăng nhập), Họ tên và Email nhận mã OTP.");
    return;
  }

  accountUpdateBusy = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang lưu...</span>';
  }

  try {
    const payload = {
      action: "updateAccountProfile",
      username: currentUser.username || "",
      newUsername: emailLogin,
      hoTen,
      email: otpEmail,
      otpEmail,
      matKhau
    };
    const data = await postApi(payload);

    if (data.status === "otp_required" && data.otpToken) {
      pendingAccountUpdate = { payload, otpToken: data.otpToken, matKhau };
      showAccountOtpStep(data);
      showToast(data.message || "Đã gửi mã OTP tới email của bạn.", "info");
    } else if (data.status === "success" && data.user) {
      applyAccountUpdateSuccess(data.user, matKhau);
    } else {
      notify(data.message || "Cập nhật tài khoản thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi cập nhật tài khoản.");
  } finally {
    accountUpdateBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi';
    }
  }
}

async function handleAccountOtpSubmit() {
  if (!pendingAccountUpdate || accountUpdateBusy) return;
  const codeEl = document.getElementById("acc-otp-code");
  const errEl = document.getElementById("acc-otp-error");
  const btn = document.getElementById("btn-acc-otp-verify");
  const otp = (codeEl?.value || "").trim();
  if (errEl) errEl.textContent = "";

  if (!/^\d{6}$/.test(otp)) {
    if (errEl) errEl.textContent = "Vui lòng nhập đủ 6 chữ số OTP.";
    return;
  }

  accountUpdateBusy = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang xác thực...</span>';
  }

  try {
    const data = await postApi({
      action: "verifyPasswordOtp",
      otpToken: pendingAccountUpdate.otpToken,
      otp,
      username: pendingAccountUpdate.payload.username
    });

    if (data.status === "success" && data.user) {
      const newPass = pendingAccountUpdate.matKhau;
      applyAccountUpdateSuccess(data.user, newPass, "Đã đổi mật khẩu thành công!");
    } else if (data.expired) {
      resetAccountOtpStep();
      notify(data.message || "Mã OTP đã hết hạn. Vui lòng bấm lưu để nhận mã mới.");
    } else if (errEl) {
      errEl.textContent = data.message || "Mã OTP không chính xác!";
    }
  } catch (_) {
    if (errEl) errEl.textContent = "Lỗi kết nối khi xác thực OTP.";
  } finally {
    accountUpdateBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-check"></i><span>Xác nhận đổi mật khẩu</span>';
    }
  }
}

async function resendAccountOtp() {
  if (!pendingAccountUpdate || accountUpdateBusy) return;
  const errEl = document.getElementById("acc-otp-error");
  const resendBtn = document.getElementById("btn-acc-otp-resend");
  if (errEl) errEl.textContent = "";
  accountUpdateBusy = true;
  if (resendBtn) {
    resendBtn.disabled = true;
    resendBtn.textContent = "Đang gửi lại...";
  }
  try {
    const data = await postApi(pendingAccountUpdate.payload);
    if (data.status === "otp_required" && data.otpToken) {
      pendingAccountUpdate.otpToken = data.otpToken;
      showAccountOtpStep(data);
      showToast("Đã gửi lại mã OTP mới", "info");
    } else if (errEl) {
      errEl.textContent = data.message || "Không gửi lại được mã OTP.";
    }
  } catch (_) {
    if (errEl) errEl.textContent = "Lỗi kết nối khi gửi lại OTP.";
  } finally {
    accountUpdateBusy = false;
    if (resendBtn) {
      resendBtn.disabled = false;
      resendBtn.textContent = "Gửi lại mã OTP";
    }
  }
}

(function bindAccountOtpEvents() {
  document.addEventListener("submit", (e) => {
    if (e.target && e.target.id === "account-otp-form") {
      e.preventDefault();
      handleAccountOtpSubmit();
    }
  });
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#btn-acc-otp-back")) {
      resetAccountOtpStep();
    } else if (t.closest("#btn-acc-otp-resend")) {
      resendAccountOtp();
    }
  }, true);
  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "acc-otp-code") {
      e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
    }
  });
})();

(function bindAccountProfileClickRobust() {
  function tryOpenFromTarget(target) {
    if (!target) return false;
    const nameEl = target.closest && target.closest("#display-name");
    if (!nameEl) return false;
    if (typeof openAccountModal === "function") {
      openAccountModal();
      return true;
    }
    return false;
  }

  document.addEventListener("click", (e) => {
    if (tryOpenFromTarget(e.target)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  document.addEventListener("submit", (e) => {
    if (e.target && e.target.id === "account-form" && typeof handleUpdateAccountProfile === "function") {
      handleUpdateAccountProfile(e);
    }
  }, true);
})();

(function ensureAccountModalGlobal() {
  const _origOpen = typeof openAccountModal === "function" ? openAccountModal : null;
  window.openAccountModal = function() {
    if (_origOpen) {
      try { _origOpen(); } catch (_) {}
    }
    const modal = document.getElementById("account-modal");
    if (!modal) return;
    const emailEl = document.getElementById("acc-email");
    const hotenEl = document.getElementById("acc-hoten");
    const otpEmailEl = document.getElementById("acc-otp-email");
    const pwEl = document.getElementById("acc-matkhau");
    if (emailEl && !emailEl.value) emailEl.value = currentUser?.username || "";
    if (hotenEl && !hotenEl.value) hotenEl.value = currentUser?.hoTen || "";
    if (otpEmailEl && !otpEmailEl.value) otpEmailEl.value = currentUser?.otpEmail || currentUser?.email || "";
    if (pwEl) pwEl.value = "";
    modal.classList.remove("hidden");
  };
  window.closeAccountModal = function(e) {
    const modal = document.getElementById("account-modal");
    if (!modal) return;
    if (e && e.target !== modal) return;
    modal.classList.add("hidden");
  };
})();

(function upgradeAccountModalUX() {
  let closingTimer = null;

  function resetEyeToggle() {
    const pwInput = document.getElementById("acc-matkhau");
    const eyeIcon = document.getElementById("acc-eye-icon");
    if (pwInput) pwInput.type = "password";
    if (eyeIcon) {
      eyeIcon.classList.add("fa-eye");
      eyeIcon.classList.remove("fa-eye-slash");
    }
  }

  window.openAccountModal = function() {
    if (typeof canEditAccountProfile === "function" && !canEditAccountProfile()) return;
    const modal = document.getElementById("account-modal");
    if (!modal) return;
    if (closingTimer) {
      clearTimeout(closingTimer);
      closingTimer = null;
    }
    const emailEl = document.getElementById("acc-email");
    const hotenEl = document.getElementById("acc-hoten");
    const otpEmailEl = document.getElementById("acc-otp-email");
    const pwEl = document.getElementById("acc-matkhau");

    if (emailEl) {
      emailEl.type = "text";
      emailEl.value = currentUser?.username || "";
    }
    if (hotenEl) hotenEl.value = currentUser?.hoTen || "";
    if (otpEmailEl) otpEmailEl.value = currentUser?.otpEmail || currentUser?.email || "";
    if (pwEl) pwEl.value = currentUser?.matKhau || pendingLoginCreds?.password || "";
    resetEyeToggle();

    modal.classList.remove("closing");
    modal.classList.remove("hidden");
  };

  window.closeAccountModal = function(e) {
    const modal = document.getElementById("account-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    if (e && e.target !== modal) return;
    modal.classList.add("closing");
    if (closingTimer) clearTimeout(closingTimer);
    closingTimer = setTimeout(() => {
      modal.classList.add("hidden");
      modal.classList.remove("closing");
      closingTimer = null;
    }, 185);
  };

  document.addEventListener("click", (e) => {
    const toggleBtn = e.target && e.target.closest && e.target.closest("#btn-toggle-acc-password");
    if (!toggleBtn) return;
    e.preventDefault();
    const pwInput = document.getElementById("acc-matkhau");
    const eyeIcon = document.getElementById("acc-eye-icon");
    if (!pwInput) return;
    const show = pwInput.type === "password";
    pwInput.type = show ? "text" : "password";
    if (eyeIcon) {
      eyeIcon.classList.toggle("fa-eye", !show);
      eyeIcon.classList.toggle("fa-eye-slash", show);
    }
  }, true);
})();

(function polishAccountModalOpenV7() {
  const prevOpen = window.openAccountModal;
  window.openAccountModal = function() {
    if (typeof prevOpen === "function") prevOpen();
    const pwEl = document.getElementById("acc-matkhau");
    if (pwEl && !currentUser?.matKhau && !pendingLoginCreds?.password) {
      pwEl.value = "";
    }
    const emailEl = document.getElementById("acc-email");
    if (emailEl) emailEl.type = "text";
  };
})();


// Mở/đóng hộp tài khoản luôn quay về bước nhập thông tin (không kẹt ở bước OTP)
(function hookAccountOtpReset() {
  const prevOpen = window.openAccountModal;
  const prevClose = window.closeAccountModal;
  window.openAccountModal = function () {
    resetAccountOtpStep();
    if (typeof prevOpen === "function") prevOpen.apply(this, arguments);
    applyAccountModalRoleUi();
  };
  window.closeAccountModal = function (e) {
    const modal = document.getElementById("account-modal");
    const willClose = modal && !modal.classList.contains("hidden") && !(e && e.target !== modal);
    if (typeof prevClose === "function") prevClose.apply(this, arguments);
    if (willClose) setTimeout(resetAccountOtpStep, 230);
  };
})();

// ================= GHI LỊCH SỬ ĐĂNG XUẤT =================
function reportLogout() {
  if (!currentUser || !isApiConfigured()) return;
  try {
    postApi({ action: "logout", username: currentUser.username || "" }).catch(() => {});
  } catch (_) {}
}

// ================= HIỆU ỨNG RƠI: HOA MAI / HOA ĐÀO / TUYẾT =================
const FX = (function () {
  let canvas = null;
  let ctx = null;
  let raf = 0;
  let mode = "";
  let parts = [];
  let W = 0;
  let H = 0;
  let DPR = 1;
  let lastT = 0;
  let resizeTimer = null;
  const spriteCache = {};

  const rand = (a, b) => a + Math.random() * (b - a);

  function reducedMotion() {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (_) {
      return false;
    }
  }

  function makeSprite(size, drawFn) {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const g = c.getContext("2d");
    g.translate(size / 2, size / 2);
    drawFn(g, size / 2);
    return c;
  }

  // ----- Tuyết -----
  function drawSnowDot(g, r) {
    // Viền xanh nhạt + bóng mờ để bông tuyết trắng vẫn nhìn rõ trên nền sáng
    g.shadowColor = "rgba(60, 110, 190, 0.75)";
    g.shadowBlur = r * 0.32;
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(0, 0, r * 0.5, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    g.lineWidth = r * 0.07;
    g.strokeStyle = "rgba(110, 160, 220, 0.9)";
    g.stroke();
  }

  function drawSnowCrystal(g, r) {
    g.shadowColor = "rgba(60, 110, 190, 0.9)";
    g.shadowBlur = r * 0.2;
    g.strokeStyle = "#ffffff";
    g.lineWidth = r * 0.13;
    g.lineCap = "round";
    for (let k = 0; k < 6; k++) {
      g.save();
      g.rotate((k * Math.PI) / 3);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -r * 0.82);
      g.moveTo(0, -r * 0.46);
      g.lineTo(-r * 0.2, -r * 0.64);
      g.moveTo(0, -r * 0.46);
      g.lineTo(r * 0.2, -r * 0.64);
      g.stroke();
      g.restore();
    }
  }

  // ----- Hoa đào / hoa mai -----
  function petalPath(g, len, notch) {
    g.beginPath();
    g.moveTo(0, 0);
    if (notch) {
      g.bezierCurveTo(-len * 0.55, -len * 0.3, -len * 0.55, -len * 0.98, -len * 0.09, -len * 0.95);
      g.lineTo(0, -len * 0.84);
      g.lineTo(len * 0.09, -len * 0.95);
      g.bezierCurveTo(len * 0.55, -len * 0.98, len * 0.55, -len * 0.3, 0, 0);
    } else {
      g.bezierCurveTo(-len * 0.62, -len * 0.22, -len * 0.52, -len * 1.0, 0, -len * 0.98);
      g.bezierCurveTo(len * 0.52, -len * 1.0, len * 0.62, -len * 0.22, 0, 0);
    }
    g.closePath();
  }

  function fillPetal(g, len, notch, deep, light, edge, lineW) {
    const grad = g.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, deep);
    grad.addColorStop(1, light);
    g.fillStyle = grad;
    petalPath(g, len, notch);
    g.fill();
    g.lineWidth = lineW;
    g.strokeStyle = edge;
    g.stroke();
  }

  function drawFlower(g, r, cfg) {
    const len = r * 0.9;
    for (let k = 0; k < 5; k++) {
      g.save();
      g.rotate((k * 2 * Math.PI) / 5);
      fillPetal(g, len, cfg.notch, cfg.deep, cfg.light, cfg.edge, r * 0.035);
      g.restore();
    }
    g.fillStyle = cfg.center;
    g.beginPath();
    g.arc(0, 0, r * 0.13, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = cfg.stamen;
    for (let k = 0; k < 9; k++) {
      const a = (k * 2 * Math.PI) / 9;
      g.beginPath();
      g.arc(Math.cos(a) * r * 0.24, Math.sin(a) * r * 0.24, r * 0.04, 0, Math.PI * 2);
      g.fill();
    }
  }

  // ----- Mùa Vọng / Mùa Chay: chấm sáng tím - vàng + cánh hoa tím nhạt -----
  function drawGlow(g, r, rgb) {
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.95);
    grad.addColorStop(0, `rgba(${rgb}, 0.95)`);
    grad.addColorStop(0.35, `rgba(${rgb}, 0.55)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    g.fill();
  }

  function drawSparkle(g, r, fill, edge) {
    g.fillStyle = fill;
    g.strokeStyle = edge;
    g.lineWidth = r * 0.05;
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 - Math.PI / 2;
      const rad = k % 2 === 0 ? r * 0.9 : r * 0.24;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  }

  // ----- Mùa Chay: hạt tro, hạt tím, thánh giá nhỏ, lá khô -----
  function drawGrain(g, r, inner, outer, edge) {
    const grad = g.createRadialGradient(-r * 0.15, -r * 0.2, r * 0.05, 0, 0, r * 0.62);
    grad.addColorStop(0, inner);
    grad.addColorStop(1, outer);
    g.fillStyle = grad;
    g.strokeStyle = edge;
    g.lineWidth = r * 0.06;
    g.beginPath();
    // hạt hơi méo cho tự nhiên, không tròn đều như bi
    g.ellipse(0, 0, r * 0.56, r * 0.48, 0.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.45)";
    g.beginPath();
    g.arc(-r * 0.18, -r * 0.18, r * 0.1, 0, Math.PI * 2);
    g.fill();
  }

  function drawCross(g, r, fill, edge) {
    const a = r * 0.16;
    const v = r * 0.82;
    const h = r * 0.5;
    g.fillStyle = fill;
    g.strokeStyle = edge;
    g.lineWidth = r * 0.07;
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(-a, -v);
    g.lineTo(a, -v);
    g.lineTo(a, -h * 0.55);
    g.lineTo(h, -h * 0.55);
    g.lineTo(h, -h * 0.55 + a * 2);
    g.lineTo(a, -h * 0.55 + a * 2);
    g.lineTo(a, v);
    g.lineTo(-a, v);
    g.lineTo(-a, -h * 0.55 + a * 2);
    g.lineTo(-h, -h * 0.55 + a * 2);
    g.lineTo(-h, -h * 0.55);
    g.lineTo(-a, -h * 0.55);
    g.closePath();
    g.fill();
    g.stroke();
  }

  // ----- Phục Sinh: hoa huệ trắng, hoa vàng, cánh hoa -----
  const LILY  = { notch: false, deep: "#f1e6c6", light: "#ffffff", edge: "rgba(190,145,50,0.75)", center: "#f2a900", stamen: "#c98400" };
  const GOLDF = { notch: false, deep: "#ffcf4a", light: "#fff3b0", edge: "rgba(184,120,0,0.75)", center: "#e07b00", stamen: "#fffbe6" };

  const DAO = { notch: true, deep: "#ff6f98", light: "#ffd0de", edge: "rgba(214,70,110,0.6)", center: "#ffd54f", stamen: "#ff4f7f" };
  const MAI = { notch: false, deep: "#ffb800", light: "#ffe97a", edge: "rgba(184,120,0,0.75)", center: "#e07b00", stamen: "#fff6c8" };

  function buildSprites(m) {
    if (spriteCache[m]) return spriteCache[m];
    let list;
    if (m === "tet") {
      list = [
        { c: makeSprite(72, (g, r) => drawFlower(g, r * 0.95, MAI)), w: 3, min: 17, max: 30, vmin: 34, vmax: 62, spin: 1.1, tumble: 1.2 },
        { c: makeSprite(72, (g, r) => drawFlower(g, r * 0.95, DAO)), w: 3, min: 17, max: 30, vmin: 34, vmax: 62, spin: 1.1, tumble: 1.2 },
        {
          c: makeSprite(64, (g, r) => { g.translate(0, r * 0.5); fillPetal(g, r * 1.05, true, "#ff7ea3", "#ffd6e2", "rgba(214,70,110,0.55)", r * 0.04); }),
          w: 2.2, min: 12, max: 22, vmin: 40, vmax: 74, spin: 2.2, tumble: 3
        },
        {
          c: makeSprite(64, (g, r) => { g.translate(0, r * 0.5); fillPetal(g, r * 1.05, false, "#ffc300", "#fff08a", "rgba(184,120,0,0.7)", r * 0.04); }),
          w: 1.6, min: 12, max: 20, vmin: 40, vmax: 74, spin: 2.2, tumble: 3
        }
      ];
    } else if (m === "advent") {
      list = [
        { c: makeSprite(56, (g, r) => drawGlow(g, r, "150, 100, 210")), w: 5, min: 14, max: 30, vmin: 16, vmax: 38, spin: 0, tumble: 0 },
        { c: makeSprite(56, (g, r) => drawGlow(g, r, "232, 176, 60")), w: 3, min: 12, max: 26, vmin: 16, vmax: 38, spin: 0, tumble: 0 },
        { c: makeSprite(48, (g, r) => drawSparkle(g, r, "#ffe9a6", "rgba(170,115,10,0.8)")), w: 1.4, min: 10, max: 17, vmin: 18, vmax: 40, spin: 0.5, tumble: 0 },
        {
          c: makeSprite(64, (g, r) => { g.translate(0, r * 0.5); fillPetal(g, r * 1.05, false, "#a77bdc", "#eadffb", "rgba(100,60,160,0.6)", r * 0.04); }),
          w: 1.6, min: 11, max: 19, vmin: 22, vmax: 46, spin: 1.2, tumble: 2
        }
      ];
    } else if (m === "lent") {
      list = [
        { c: makeSprite(40, (g, r) => drawGrain(g, r, "#b9b0a6", "#7d7268", "rgba(70,60,55,0.55)")), w: 5.5, min: 5, max: 12, vmin: 18, vmax: 42, spin: 0.35, tumble: 0 },
        { c: makeSprite(40, (g, r) => drawGrain(g, r, "#9a7bd0", "#5b3f86", "rgba(40,22,70,0.6)")), w: 4.5, min: 5, max: 12, vmin: 18, vmax: 42, spin: 0.35, tumble: 0 },
        { c: makeSprite(40, (g, r) => drawGrain(g, r, "#e6d5b8", "#a58a6a", "rgba(110,88,54,0.6)")), w: 2.2, min: 5, max: 10, vmin: 18, vmax: 40, spin: 0.35, tumble: 0 },
        { c: makeSprite(48, (g, r) => drawCross(g, r, "#6b4a9c", "rgba(255,255,255,0.85)")), w: 1, min: 12, max: 20, vmin: 20, vmax: 38, spin: 0.55, tumble: 0.8 },
        {
          c: makeSprite(64, (g, r) => { g.translate(0, r * 0.5); fillPetal(g, r * 1.05, false, "#8a7a5a", "#d9cfb2", "rgba(90,75,45,0.6)", r * 0.04); }),
          w: 1.4, min: 10, max: 17, vmin: 20, vmax: 40, spin: 1, tumble: 2
        }
      ];
    } else if (m === "easter") {
      list = [
        { c: makeSprite(72, (g, r) => drawFlower(g, r * 0.95, LILY)), w: 3, min: 17, max: 30, vmin: 30, vmax: 56, spin: 1.0, tumble: 1.1 },
        { c: makeSprite(72, (g, r) => drawFlower(g, r * 0.95, GOLDF)), w: 2.4, min: 15, max: 26, vmin: 30, vmax: 56, spin: 1.0, tumble: 1.1 },
        {
          c: makeSprite(64, (g, r) => { g.translate(0, r * 0.5); fillPetal(g, r * 1.05, false, "#f5edd0", "#ffffff", "rgba(190,145,50,0.7)", r * 0.04); }),
          w: 2.2, min: 12, max: 22, vmin: 36, vmax: 66, spin: 2, tumble: 3
        },
        { c: makeSprite(48, (g, r) => drawSparkle(g, r, "#fff3b0", "rgba(184,120,0,0.8)")), w: 1.2, min: 10, max: 18, vmin: 24, vmax: 50, spin: 0.6, tumble: 0 }
      ];
    } else {
      list = [
        { c: makeSprite(48, drawSnowDot), w: 8, min: 8, max: 20, vmin: 26, vmax: 66, spin: 0.2, tumble: 0 },
        { c: makeSprite(64, drawSnowCrystal), w: 2, min: 14, max: 24, vmin: 24, vmax: 52, spin: 0.7, tumble: 0 }
      ];
    }
    const total = list.reduce((a, b) => a + b.w, 0);
    spriteCache[m] = { list, total };
    return spriteCache[m];
  }

  function pickSprite() {
    const set = buildSprites(mode);
    let n = Math.random() * set.total;
    for (const item of set.list) {
      n -= item.w;
      if (n <= 0) return item;
    }
    return set.list[0];
  }

  function spawn(p, initial) {
    const t = pickSprite();
    const slow = reducedMotion() ? 0.5 : 1;
    p.img = t.c;
    p.size = rand(t.min, t.max);
    p.x = rand(0, W);
    p.y = initial ? rand(-20, H) : -p.size * 1.5 - rand(0, H * 0.12);
    p.vy = rand(t.vmin, t.vmax) * slow;
    p.amp = rand(10, 40);
    p.freq = rand(0.5, 1.3);
    p.phase = rand(0, Math.PI * 2);
    p.rot = rand(0, Math.PI * 2);
    p.vr = rand(-t.spin, t.spin) * slow;
    p.tumble = t.tumble ? rand(t.tumble * 0.6, t.tumble * 1.4) : 0;
    p.alpha = rand(0.78, 1);
    p.t = rand(0, 10);
    return p;
  }

  function targetCount() {
    const area = W * H;
    const cfg = {
      tet:    { div: 42000, lo: 14, hi: 36 },
      advent: { div: 52000, lo: 12, hi: 30 },
      lent:   { div: 20000, lo: 26, hi: 70 },
      easter: { div: 44000, lo: 14, hi: 36 }
    }[mode] || { div: 22000, lo: 30, hi: 80 };
    const base = area / cfg.div;
    const lo = cfg.lo;
    const hi = cfg.hi;
    let n = Math.max(lo, Math.min(hi, Math.round(base)));
    if (reducedMotion()) n = Math.max(8, Math.round(n / 3));
    return n;
  }

  function resize() {
    if (!canvas) return;
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    const want = targetCount();
    while (parts.length < want) parts.push(spawn({}, true));
    if (parts.length > want) parts.length = want;
  }

  function frame(ts) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (ts - lastT) / 1000 || 0.016);
    lastT = ts;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.t += dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.y - p.size > H) {
        spawn(p, false);
        continue;
      }
      const px = p.x + Math.sin(p.t * p.freq + p.phase) * p.amp;
      const sx = p.tumble ? 0.35 + 0.65 * Math.abs(Math.cos(p.t * p.tumble)) : 1;

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(px, p.y);
      ctx.rotate(p.rot);
      if (sx !== 1) ctx.scale(sx, 1);
      ctx.drawImage(p.img, -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  function loginShowing() {
    const el = document.getElementById("login-screen");
    return !!el && !el.classList.contains("hidden");
  }

  function start() {
    if (raf || !canvas || document.hidden || loginShowing()) return;
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement("canvas");
    canvas.id = "fx-canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    ctx = canvas.getContext("2d");
  }

  let modeToken = 0;

  function fadeCanvasIn() {
    if (!canvas) return;
    canvas.style.opacity = "0";
    void canvas.offsetWidth;
    canvas.style.opacity = "1";
  }

  function setMode(next) {
    next = next || "";
    if (next === mode) return;
    const token = ++modeToken;
    const hadCanvas = !!canvas;

    const apply = () => {
      if (token !== modeToken) return;
      mode = next;
      stop();
      parts = [];
      if (!mode) {
        if (canvas) {
          canvas.remove();
          canvas = null;
          ctx = null;
        }
        return;
      }
      const fresh = !canvas;
      ensureCanvas();
      if (fresh) {
        canvas.style.opacity = "0";
        void canvas.offsetWidth; // chốt trạng thái mờ trước khi cho hiện dần
      }
      resize();
      start();
      requestAnimationFrame(() => { if (canvas && token === modeToken) canvas.style.opacity = "1"; });
    };

    // Đang có hiệu ứng cũ: cho mờ dần rồi mới đổi sang hiệu ứng mới
    if (hadCanvas && !reducedMotion()) {
      canvas.style.opacity = "0";
      setTimeout(apply, 420);
    } else {
      apply();
    }
  }

  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 150);
  });

  // Màn đăng nhập: không chạy hiệu ứng rơi (giảm lag); vào trong rồi mới chạy
  (function watchLogin() {
    const el = document.getElementById("login-screen");
    if (!el || !window.MutationObserver) return;
    new MutationObserver(() => {
      if (loginShowing()) {
        stop();
        if (canvas) canvas.style.visibility = "hidden";
      } else {
        if (canvas) canvas.style.visibility = "";
        if (mode) start();
      }
    }).observe(el, { attributes: true, attributeFilter: ["class"] });
  })();

  // Tạm dừng khi chuyển tab để tiết kiệm pin
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (mode) start();
  });

  return { setMode };
})();

// ================= GIAO DIỆN THEO MÙA (ADMIN ĐỔI, MỌI NGƯỜI THẤY) =================
const THEME_STORAGE_KEY = "tanthanh_theme_v1";
const THEME_CODES = ["default", "tet", "noel", "advent", "lent", "easter"];
const THEME_META_COLORS = { default: "#1f7ae0", tet: "#d62839", noel: "#16895a", advent: "#7a4bb8", lent: "#5b3f86", easter: "#c98400" };
let currentTheme = "default";
let themeSaving = false;

function normalizeTheme(val) {
  const t = String(val || "").trim().toLowerCase();
  return THEME_CODES.includes(t) ? t : "default";
}

function updateThemePickerUi() {
  document.querySelectorAll("[data-theme-choice]").forEach(btn => {
    btn.classList.toggle("is-active", btn.getAttribute("data-theme-choice") === currentTheme);
  });
}

function applyTheme(theme, options = {}) {
  const next = normalizeTheme(theme);
  const root = document.documentElement;

  const willAnimate = !!options.animate && next !== currentTheme;
  if (willAnimate) {
    root.classList.add("theme-switching");
    setTimeout(() => root.classList.remove("theme-switching"), 900);
  }
  currentTheme = next;

  if (next === "default") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", next);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch (_) {}

  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_META_COLORS[next]);
  updateThemePickerUi();
  FX.setMode(next === "default" ? "" : next);

  if (willAnimate && !prefersReducedMotion()) {
    const wash = document.createElement("div");
    wash.className = "theme-wash";
    wash.setAttribute("aria-hidden", "true");
    document.body.appendChild(wash);
    setTimeout(() => wash.remove(), 1100);
  }
}

function applyServerTheme(themeState) {
  if (themeSaving || !themeState) return;
  applyTheme(themeState.theme, { animate: true });
}

async function syncThemeFromServer() {
  if (!isApiConfigured()) return;
  try {
    const res = await fetch(`${SCRIPT_URL}?action=getTheme`);
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.status === "success" && data.theme) {
      applyServerTheme(data.theme);
    }
  } catch (_) {}
}

async function chooseSiteTheme(choice) {
  if (!isAdminUser()) {
    showToast("Chỉ Admin mới có quyền thay đổi giao diện.", "error");
    return;
  }
  const next = normalizeTheme(choice);
  if (next === currentTheme || themeSaving || !isApiConfigured()) return;

  const prev = currentTheme;
  const buttons = document.querySelectorAll("[data-theme-choice]");
  themeSaving = true;
  buttons.forEach(b => (b.disabled = true));
  applyTheme(next, { animate: true });

  try {
    const data = await postApi({
      action: "setTheme",
      theme: next,
      username: currentUser?.username || ""
    });
    if (data.status === "success") {
      showToast(data.message || "Đã đổi giao diện.", "success");
    } else {
      applyTheme(prev, { animate: true });
      showToast(data.message || "Đổi giao diện thất bại.", "error");
    }
  } catch (_) {
    applyTheme(prev, { animate: true });
    showToast("Lỗi kết nối khi đổi giao diện.", "error");
  } finally {
    themeSaving = false;
    buttons.forEach(b => (b.disabled = false));
  }
}

document.addEventListener("click", (e) => {
  const btn = e.target && e.target.closest && e.target.closest("[data-theme-choice]");
  if (btn) chooseSiteTheme(btn.getAttribute("data-theme-choice"));
});

// Bật các mục chỉ dành cho Admin (khung chọn giao diện + tab Lịch sử)
function setupAdminExtras() {
  const admin = isAdminUser();
  document.getElementById("theme-admin-box")?.classList.toggle("hidden", !admin);
  document.getElementById("nav-history-btn")?.classList.toggle("hidden", !admin);
  document.getElementById("nav-accounts-btn")?.classList.toggle("hidden", !admin);
  const noticesLabel = document.getElementById("nav-notices-label");
  if (noticesLabel) noticesLabel.textContent = admin ? "Thông báo / Giao diện" : "Thông báo";
  if (!admin) {
    accountsData = [];
    const accBody = document.getElementById("accounts-table-body");
    if (accBody) accBody.innerHTML = '<tr><td colspan="12" class="empty-cell">Chưa có dữ liệu tài khoản.</td></tr>';
    historyData = [];
    const body = document.getElementById("history-table-body");
    if (body) body.innerHTML = '<tr><td colspan="5" class="empty-cell">Chưa có dữ liệu lịch sử.</td></tr>';
  }
  updateThemePickerUi();
}

// ================= LỊCH SỬ HOẠT ĐỘNG (CHỈ ADMIN) =================
let historyData = [];
let historyLoading = false;

const HISTORY_TYPES = {
  LOGIN:         { label: "Đăng nhập",         icon: "fa-right-to-bracket",   cls: "t-login",   group: "login" },
  LOGOUT:        { label: "Đăng xuất",         icon: "fa-right-from-bracket", cls: "t-logout",  group: "logout" },
  PROFILE:       { label: "Đổi thông tin",     icon: "fa-user-pen",           cls: "t-account", group: "account" },
  PASSWORD:      { label: "Đổi mật khẩu",      icon: "fa-key",                cls: "t-account", group: "account" },
  ACCOUNT_ADMIN: { label: "Admin sửa tài khoản", icon: "fa-user-gear",        cls: "t-account", group: "account" },
  ATTENDANCE:    { label: "Điểm danh",         icon: "fa-clipboard-check",    cls: "t-update",  group: "update" },
  SCORES:        { label: "Cập nhật điểm số",  icon: "fa-star",               cls: "t-update",  group: "update" },
  EVALUATION:    { label: "Đánh giá cuối năm", icon: "fa-award",              cls: "t-update",  group: "update" },
  NOTICE_ADD:    { label: "Đăng thông báo",    icon: "fa-bullhorn",           cls: "t-update",  group: "update" },
  NOTICE_DELETE: { label: "Xóa thông báo",     icon: "fa-trash-can",          cls: "t-danger",  group: "update" },
  MAINTENANCE:   { label: "Bảo trì hệ thống",  icon: "fa-screwdriver-wrench", cls: "t-update",  group: "update" },
  THEME:         { label: "Đổi giao diện",     icon: "fa-palette",            cls: "t-update",  group: "update" },
  AVATAR:        { label: "Đổi ảnh đại diện",  icon: "fa-image",              cls: "t-account", group: "account" },
  LOCKED:        { label: "Khóa tài khoản",    icon: "fa-lock",               cls: "t-danger",  group: "account" },
  LOCK:          { label: "Admin khóa tài khoản", icon: "fa-user-lock",       cls: "t-danger",  group: "account" },
  UNLOCK:        { label: "Mở khóa tài khoản", icon: "fa-lock-open",          cls: "t-account", group: "account" },
  BUG_REPORT:    { label: "Báo lỗi",           icon: "fa-bug",                cls: "t-update",  group: "update" }
};

const HISTORY_ROLE_LABELS = {
  admin: "Admin",
  giaolyvien: "Giáo lý viên",
  diemdanh: "Điểm danh",
  phuhuynh: "Phụ huynh"
};

function historyRoleLabel(role) {
  const key = String(role || "").trim().toLowerCase();
  return HISTORY_ROLE_LABELS[key] || String(role || "") || "—";
}

function getFilteredHistory() {
  const type = document.getElementById("hist-filter-type")?.value || "ALL";
  const keyword = (document.getElementById("hist-search")?.value || "").trim().toLowerCase();

  return historyData.filter(item => {
    const meta = HISTORY_TYPES[item.hanhDong];
    if (type !== "ALL" && (!meta || meta.group !== type)) return false;
    if (!keyword) return true;
    const haystack = [
      item.hoTen,
      item.username,
      item.chiTiet,
      item.thoiGian,
      historyRoleLabel(item.vaiTro),
      meta ? meta.label : item.hanhDong
    ].join(" ").toLowerCase();
    return haystack.includes(keyword);
  });
}

function renderHistoryTable() {
  const body = document.getElementById("history-table-body");
  const metaEl = document.getElementById("hist-meta");
  if (!body) return;

  const list = getFilteredHistory();

  if (metaEl) {
    metaEl.textContent = historyData.length
      ? `Hiển thị ${list.length}/${historyData.length} hoạt động gần nhất (mới nhất ở trên cùng).`
      : "";
  }

  if (!list.length) {
    body.innerHTML = `<tr><td colspan="5" class="empty-cell">${
      historyData.length ? "Không có hoạt động nào khớp bộ lọc." : "Chưa có dữ liệu lịch sử."
    }</td></tr>`;
    return;
  }

  body.innerHTML = list.map(item => {
    const meta = HISTORY_TYPES[item.hanhDong] || { label: item.hanhDong || "Khác", icon: "fa-circle-info", cls: "" };
    const name = item.hoTen || item.username || "Không rõ";
    return `
      <tr>
        <td class="hist-time">${escapeHtml(item.thoiGian)}</td>
        <td class="hist-user"><strong>${escapeHtml(name)}</strong>${
          item.username && item.hoTen ? `<span>${escapeHtml(item.username)}</span>` : ""
        }</td>
        <td>${escapeHtml(historyRoleLabel(item.vaiTro))}</td>
        <td><span class="hist-pill ${meta.cls}"><i class="fa-solid ${meta.icon}"></i> ${escapeHtml(meta.label)}</span></td>
        <td class="hist-detail">${escapeHtml(item.chiTiet)}</td>
      </tr>`;
  }).join("");
}

async function loadHistory(force = false) {
  if (!isAdminUser() || !isApiConfigured() || historyLoading) return;
  const body = document.getElementById("history-table-body");
  const icon = document.getElementById("icon-refresh-history");

  historyLoading = true;
  icon?.classList.add("fa-spin");
  if (body && (force || !historyData.length)) {
    body.innerHTML = '<tr><td colspan="5" class="empty-cell"><i class="fa-solid fa-circle-notch fa-spin"></i> Đang tải lịch sử...</td></tr>';
  }

  try {
    const data = await postApi({ action: "getHistory", username: currentUser?.username || "" });
    if (data.status === "success") {
      historyData = Array.isArray(data.history) ? data.history : [];
      renderHistoryTable();
      if (force) showToast("Đã làm mới lịch sử hoạt động", "success");
    } else {
      if (body) body.innerHTML = `<tr><td colspan="5" class="empty-cell">${escapeHtml(data.message || "Không tải được lịch sử.")}</td></tr>`;
    }
  } catch (_) {
    if (body) body.innerHTML = '<tr><td colspan="5" class="empty-cell">Không tải được lịch sử. Vui lòng thử lại.</td></tr>';
  } finally {
    historyLoading = false;
    icon?.classList.remove("fa-spin");
  }
}

(function bindHistoryFilters() {
  let timer = null;
  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "hist-filter-type") renderHistoryTable();
  });
  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "hist-search") {
      clearTimeout(timer);
      timer = setTimeout(renderHistoryTable, 180);
    }
  });
})();

// ================= KHỞI TẠO GIAO DIỆN KHI TẢI TRANG =================
(function initSiteTheme() {
  let saved = "default";
  try {
    saved = localStorage.getItem(THEME_STORAGE_KEY) || "default";
  } catch (_) {}
  applyTheme(saved);   // hiện ngay giao diện đã lưu
  syncThemeFromServer(); // rồi đồng bộ với giao diện Admin đang đặt
})();


// ================= HỘP XÁC NHẬN ĐĂNG XUẤT =================
function openLogoutConfirm() {
  const modal = document.getElementById("logout-confirm-modal");
  if (!modal) {
    window.performLogout && window.performLogout();
    return;
  }
  modal.classList.remove("hidden");
  document.getElementById("btn-logout-cancel")?.focus(); // mặc định chọn "Ở lại" cho an toàn
}

function closeLogoutConfirm(e) {
  const modal = document.getElementById("logout-confirm-modal");
  if (!modal) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
}

document.addEventListener("click", (e) => {
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest("#btn-logout-cancel")) {
    closeLogoutConfirm();
  } else if (t.closest("#btn-logout-confirm")) {
    closeLogoutConfirm();
    if (typeof window.performLogout === "function") window.performLogout();
  }
}, true);

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeLogoutConfirm();
  closeAdminAccountModal();
});

// ================= HỘP ĐỔI THÔNG TIN: GIAO DIỆN RIÊNG CHO PHỤ HUYNH =================
function applyAccountModalRoleUi() {
  const parent = isParentUser();
  const field = document.getElementById("acc-otp-email-field");
  const input = document.getElementById("acc-otp-email");
  const sub = document.getElementById("acc-subtitle-text");
  const userEl = document.getElementById("acc-email");
  const lockHint = document.getElementById("acc-username-lock-hint");
  if (field) field.classList.toggle("hidden", parent);
  if (input) input.required = !parent;
  // Phụ huynh: khóa ô Tên đăng nhập (chỉ xem, không sửa được)
  if (userEl) {
    if (parent) userEl.value = currentUser?.username || "";
    userEl.readOnly = parent;
    userEl.classList.toggle("acc-input-locked", parent);
    if (parent) userEl.setAttribute("aria-readonly", "true");
    else userEl.removeAttribute("aria-readonly");
    userEl.tabIndex = parent ? -1 : 0;
  }
  if (lockHint) lockHint.classList.toggle("hidden", !parent);
  if (sub) {
    sub.textContent = parent
      ? "Cập nhật họ tên & mật khẩu"
      : "Cập nhật hồ sơ đăng nhập, email OTP & mật khẩu";
  }
}

function persistCurrentUser() {
  try {
    if (localStorage.getItem("tanthanh_user")) {
      localStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
    }
    if (sessionStorage.getItem("tanthanh_user")) {
      sessionStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
    }
  } catch (_) {}
}

// ================= TẤT CẢ TÀI KHOẢN (CHỈ ADMIN) =================
let accountsData = [];
let accountsLoading = false;
let editingAccountRow = 0;

const ACCOUNT_ROLE_OPTIONS = [
  ["Admin", "Admin"],
  ["GiaoLyVien", "Giáo lý viên"],
  ["DiemDanh", "Điểm danh"],
  ["PhuHuynh", "Phụ huynh"]
];

const ACCOUNT_TABLE_COLS = 11;
function accountColSpanRow(text) {
  return `<tr><td colspan="${ACCOUNT_TABLE_COLS}" class="empty-cell">${text}</td></tr>`;
}

function isSelfAccount(acc) {
  return String(acc?.username || "").trim().toLowerCase() === String(currentUser?.username || "").trim().toLowerCase();
}

function getFilteredAccounts() {
  const role = document.getElementById("accs-filter-role")?.value || "ALL";
  const keyword = (document.getElementById("accs-search")?.value || "").trim().toLowerCase();

  // Giữ nguyên thứ tự như trong Google Sheet
  return accountsData.filter(acc => {
    if (role !== "ALL" && String(acc.vaiTro || "").trim().toLowerCase() !== role) return false;
    if (!keyword) return true;
    return [acc.username, acc.tenThanh, acc.hoTen, acc.sdt, acc.lopPhuTrach, acc.email, historyRoleLabel(acc.vaiTro), acc.locked ? "khóa" : ""]
      .join(" ")
      .toLowerCase()
      .includes(keyword);
  });
}

const ACCOUNT_PW_MASK = "••••••••";

// Mật khẩu chỉ được đưa vào trang khi bấm con mắt; vẽ lại bảng / đổi tab là ẩn hết
function setAccountPasswordVisible(btn, visible) {
  const cell = btn.closest(".acc-pw-cell");
  const textEl = cell?.querySelector(".acc-pw-text");
  if (!cell || !textEl) return;
  if (visible) {
    const acc = accountsData.find(a => a.row === Number(btn.getAttribute("data-toggle-pw")));
    textEl.textContent = acc && String(acc.matKhau || "") !== "" ? String(acc.matKhau) : "(trống)";
  } else {
    textEl.textContent = ACCOUNT_PW_MASK;
  }
  cell.classList.toggle("is-hidden", !visible);
  btn.classList.toggle("is-on", visible);
  btn.setAttribute("aria-label", visible ? "Ẩn mật khẩu" : "Hiện mật khẩu");
  btn.setAttribute("title", visible ? "Ẩn mật khẩu" : "Hiện mật khẩu");
  const icon = btn.querySelector("i");
  if (icon) icon.className = visible ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
}

function hideAllAccountPasswords() {
  document.querySelectorAll("#accounts-table-body .acc-eye-btn.is-on").forEach(btn => setAccountPasswordVisible(btn, false));
}

function setAdminModalPasswordVisible(visible) {
  const input = document.getElementById("aam-password");
  const icon = document.querySelector("#aam-pw-eye i");
  if (input) input.type = visible ? "text" : "password";
  if (icon) icon.className = visible ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
}

function accountStatusPill(acc) {
  if (acc.locked && acc.lockedBy === "admin") return '<span class="acc-lock-pill locked by-admin" title="Admin đã khóa thủ công"><i class="fa-solid fa-user-lock"></i> Admin đã khóa</span>';
  if (acc.locked) return '<span class="acc-lock-pill locked"><i class="fa-solid fa-lock"></i> Bị khóa</span>';
  if (Number(acc.soLanSai) > 0) return `<span class="acc-lock-pill warn">Sai mật khẩu ${Number(acc.soLanSai)}/3</span>`;
  return '<span class="acc-lock-pill ok">Bình thường</span>';
}

// Admin khóa / mở khóa tài khoản (Giáo Lý Viên, Điểm Danh, Phụ Huynh)
let lockBusy = false;
let lockConfirmTimer = 0;

function resetLockConfirm() {
  clearTimeout(lockConfirmTimer);
  lockConfirmTimer = 0;
  const btn = document.getElementById("btn-toggle-lock-aam");
  if (btn) btn.classList.remove("is-confirm");
}

async function setAccountLock(row, wantLock) {
  if (lockBusy) return;
  const acc = accountsData.find(a => a.row === Number(row));
  if (!acc) return;
  if (!currentUser?.matKhau) {
    showToast("Phiên đăng nhập cũ. Vui lòng đăng xuất rồi đăng nhập lại bằng Admin.", "error");
    return;
  }
  lockBusy = true;
  resetLockConfirm();
  const btn = document.getElementById("btn-toggle-lock-aam");
  if (btn) {
    btn.disabled = true;
    btn.classList.add("is-busy");
  }
  try {
    const data = await postApi({
      action: "adminSetAccountLock",
      username: currentUser.username || "",
      password: currentUser.matKhau || "",
      row: acc.row,
      targetUsername: acc.username,
      lock: Boolean(wantLock)
    });
    if (data.status === "success") {
      acc.locked = Boolean(data.locked);
      acc.lockedBy = data.lockedBy || "";
      if (!acc.locked) acc.soLanSai = 0;
      renderAccountsTable();
      refreshAdminLockBox(acc, true);
      showToast(data.message || (acc.locked ? "Đã khóa tài khoản!" : "Đã mở khóa tài khoản!"), "success");
    } else {
      showToast(data.message || "Thao tác thất bại.", "error");
    }
  } catch (_) {
    showToast("Lỗi kết nối khi khóa / mở khóa.", "error");
  } finally {
    lockBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("is-busy");
    }
  }
}

// Nút "Mở khóa" ngoài bảng
function unlockAccount(row) {
  return setAccountLock(row, false);
}

// Nút Khóa / Mở khóa trong hộp "Sửa": khóa phải bấm 2 lần (lần 1 hỏi lại) để tránh bấm nhầm
function handleLockToggleClick() {
  const acc = accountsData.find(a => a.row === editingAccountRow);
  if (!acc || lockBusy) return;
  if (acc.locked) {
    setAccountLock(acc.row, false);
    return;
  }
  const btn = document.getElementById("btn-toggle-lock-aam");
  if (btn && !btn.classList.contains("is-confirm")) {
    btn.classList.add("is-confirm");
    const label = btn.querySelector("span");
    if (label) label.textContent = "Bấm lần nữa để khóa";
    clearTimeout(lockConfirmTimer);
    lockConfirmTimer = setTimeout(() => refreshAdminLockBox(acc), 3500);
    return;
  }
  setAccountLock(acc.row, true);
}

function refreshAdminLockBox(acc, animate = false) {
  const box = document.getElementById("aam-lock-box");
  if (!box) return;
  resetLockConfirm();
  const roleKey = String(acc?.vaiTro || "").trim().toLowerCase();
  const canLock = Boolean(acc) && editingAccountRow === acc.row && !isSelfAccount(acc) && roleKey !== "admin";
  box.classList.toggle("hidden", !canLock);
  if (!canLock) return;

  const locked = Boolean(acc.locked);
  box.classList.toggle("is-locked", locked);
  const icon = document.getElementById("aam-lock-icon");
  const title = document.getElementById("aam-lock-title");
  const desc = document.getElementById("aam-lock-desc");
  const btn = document.getElementById("btn-toggle-lock-aam");

  if (icon) icon.className = locked ? "fa-solid fa-lock" : "fa-solid fa-lock-open";
  if (title) title.textContent = locked ? "Tài khoản đang bị khóa" : "Tài khoản đang hoạt động";
  if (desc) {
    desc.textContent = locked
      ? (acc.lockedBy === "admin"
          ? "Admin đã khóa tài khoản này. Người dùng không thể đăng nhập cho đến khi được mở khóa."
          : "Do nhập sai mật khẩu quá 3 lần. Bấm \"Mở khóa\" để người dùng đăng nhập lại.")
      : "Bấm \"Khóa tài khoản\" để chặn người này đăng nhập. Bạn có thể mở khóa lại bất cứ lúc nào.";
  }
  if (btn) {
    btn.innerHTML = locked
      ? '<i class="fa-solid fa-lock-open"></i> <span>Mở khóa</span>'
      : '<i class="fa-solid fa-lock"></i> <span>Khóa tài khoản</span>';
  }
  if (animate) {
    const ico = box.querySelector(".aam-lock-ico");
    if (ico) {
      ico.classList.remove("flip");
      void ico.offsetWidth;
      ico.classList.add("flip");
    }
  }
}

function renderAccountsTable() {
  const body = document.getElementById("accounts-table-body");
  const metaEl = document.getElementById("accs-meta");
  if (!body) return;

  const list = getFilteredAccounts();
  if (metaEl) {
    metaEl.textContent = accountsData.length
      ? `Hiển thị ${list.length}/${accountsData.length} tài khoản (theo thứ tự trong Google Sheet).`
      : "";
  }

  if (!list.length) {
    body.innerHTML = accountColSpanRow(accountsData.length ? "Không có tài khoản nào khớp bộ lọc." : "Chưa có dữ liệu tài khoản.");
    return;
  }

  body.innerHTML = list.map(acc => {
    const roleKey = String(acc.vaiTro || "").trim().toLowerCase();
    return `
      <tr>
        <td class="hist-time">${acc.row}</td>
        <td><strong>${escapeHtml(acc.username)}</strong>${isSelfAccount(acc) ? '<span class="acc-you-tag">Bạn</span>' : ""}</td>
        <td class="acc-pw-cell is-hidden">
          <span class="acc-pw-inner">
            <span class="acc-pw-text">••••••••</span>
            <button type="button" class="acc-eye-btn" data-toggle-pw="${acc.row}" aria-label="Hiện mật khẩu" title="Hiện mật khẩu"><i class="fa-regular fa-eye"></i></button>
          </span>
        </td>
        <td>${escapeHtml(acc.hoTen)}</td>
        <td>${escapeHtml(acc.ngaySinh) || "—"}</td>
        <td>${escapeHtml(acc.sdt) || "—"}</td>
        <td><span class="acc-role-pill r-${escapeHtml(roleKey)}">${escapeHtml(historyRoleLabel(acc.vaiTro))}</span></td>
        <td>${escapeHtml(acc.lopPhuTrach) || "—"}</td>
        <td class="acc-email-cell">${escapeHtml(acc.email) || "—"}</td>
        <td>${accountStatusPill(acc)}</td>
        <td class="acc-actions-cell">
          <button type="button" class="btn-row-edit" data-edit-account="${acc.row}"><i class="fa-solid fa-pen"></i> Sửa</button>
          ${acc.locked ? `<button type="button" class="btn-row-edit btn-row-unlock" data-unlock-account="${acc.row}"><i class="fa-solid fa-lock-open"></i> Mở khóa</button>` : ""}
        </td>
      </tr>`;
  }).join("");
}

async function loadAccounts(force = false) {
  if (!isAdminUser() || !isApiConfigured() || accountsLoading) return;
  const body = document.getElementById("accounts-table-body");
  const icon = document.getElementById("icon-refresh-accounts");

  if (!currentUser?.matKhau) {
    if (body) body.innerHTML = accountColSpanRow("Phiên đăng nhập cũ nên chưa xác minh được quyền. Vui lòng đăng xuất rồi đăng nhập lại.");
    return;
  }

  accountsLoading = true;
  icon?.classList.add("fa-spin");
  if (body && (force || !accountsData.length)) {
    body.innerHTML = accountColSpanRow('<i class="fa-solid fa-circle-notch fa-spin"></i> Đang tải danh sách tài khoản...');
  }

  try {
    const data = await postApi({
      action: "getAccounts",
      username: currentUser.username || "",
      password: currentUser.matKhau || ""
    });
    if (data.status === "success") {
      accountsData = Array.isArray(data.accounts) ? data.accounts : [];
      renderAccountsTable();
      if (force) showToast("Đã làm mới danh sách tài khoản", "success");
    } else if (body) {
      body.innerHTML = accountColSpanRow(escapeHtml(data.message || "Không tải được danh sách tài khoản."));
    }
  } catch (_) {
    if (body) body.innerHTML = accountColSpanRow("Không tải được danh sách tài khoản. Vui lòng thử lại.");
  } finally {
    accountsLoading = false;
    icon?.classList.remove("fa-spin");
  }
}

function openAdminAccountModal(row) {
  const acc = accountsData.find(a => a.row === Number(row));
  const modal = document.getElementById("acc-admin-modal");
  if (!acc || !modal) return;

  editingAccountRow = acc.row;
  const self = isSelfAccount(acc);

  document.getElementById("aam-sub").textContent = `Dòng ${acc.row} trên Google Sheet`;
  // Ảnh đại diện của tài khoản (chỉ xem)
  (function () {
    const box = document.getElementById("aam-avatar");
    const note = document.getElementById("aam-avatar-note");
    const nm = document.getElementById("aam-avatar-name");
    if (!box) return;
    const src = safeAvatarSrc(acc.avatar);
    box.innerHTML = "";
    if (src) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "Ảnh đại diện của " + (acc.hoTen || acc.username);
      img.decoding = "async";
      box.appendChild(img);
    } else {
      box.innerHTML = '<i class="fa-solid fa-user"></i>';
    }
    if (nm) nm.textContent = acc.hoTen || acc.username;
    if (note) note.textContent = src ? "Ảnh đại diện hiện tại của tài khoản" : "Tài khoản này chưa có ảnh đại diện";
  })();
  document.getElementById("aam-username").value = acc.username;
  document.getElementById("aam-password").value = acc.matKhau;
  setAdminModalPasswordVisible(false);
  document.getElementById("aam-hoten").value = acc.hoTen;
  document.getElementById("aam-ngaysinh").value = acc.ngaySinh || "";
  document.getElementById("aam-sdt").value = acc.sdt || "";
  refreshAdminLockBox(acc);
  document.getElementById("aam-lop").value = acc.lopPhuTrach;
  document.getElementById("aam-email").value = acc.email;
  document.getElementById("aam-error").textContent = "";

  // Danh sách vai trò; nếu vai trò trong sheet lạ thì thêm đúng giá trị đó để không bị mất
  const roleSel = document.getElementById("aam-role");
  const current = String(acc.vaiTro || "").trim();
  const options = ACCOUNT_ROLE_OPTIONS.slice();
  if (current && !options.some(([v]) => v.toLowerCase() === current.toLowerCase())) {
    options.push([current, current]);
  }
  roleSel.innerHTML = options.map(([v, label]) => `<option value="${escapeHtml(v)}">${escapeHtml(label)}</option>`).join("");
  const match = options.find(([v]) => v.toLowerCase() === current.toLowerCase());
  roleSel.value = match ? match[0] : options[0][0];

  // Tài khoản của chính Admin: khóa vai trò & mật khẩu
  roleSel.disabled = self;
  document.getElementById("aam-password").disabled = self;
  const pwEye = document.getElementById("aam-pw-eye");
  if (pwEye) pwEye.disabled = self;
  document.getElementById("aam-self-note").classList.toggle("hidden", !self);

  modal.classList.remove("hidden");
  document.getElementById("aam-username").focus();
}

function closeAdminAccountModal(e) {
  const modal = document.getElementById("acc-admin-modal");
  if (!modal || modal.classList.contains("hidden")) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
  editingAccountRow = 0;
  resetLockConfirm();
  setAdminModalPasswordVisible(false);
  const pwInput = document.getElementById("aam-password");
  if (pwInput) pwInput.value = "";
}

let adminAccountSaving = false;
async function saveAdminAccount() {
  if (adminAccountSaving || !editingAccountRow) return;
  const acc = accountsData.find(a => a.row === editingAccountRow);
  if (!acc) return;

  const errEl = document.getElementById("aam-error");
  const btn = document.getElementById("btn-save-aam");
  const fields = {
    username: document.getElementById("aam-username").value.trim(),
    matKhau: document.getElementById("aam-password").value.trim(),
    hoTen: document.getElementById("aam-hoten").value.trim(),
    ngaySinh: document.getElementById("aam-ngaysinh").value.trim(),
    sdt: document.getElementById("aam-sdt").value.trim(),
    vaiTro: document.getElementById("aam-role").value,
    lopPhuTrach: document.getElementById("aam-lop").value.trim(),
    email: document.getElementById("aam-email").value.trim()
  };
  errEl.textContent = "";

  if (!fields.username || !fields.matKhau || !fields.hoTen) {
    errEl.textContent = "Tên đăng nhập, mật khẩu và họ tên không được để trống.";
    return;
  }

  adminAccountSaving = true;
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Đang lưu...';
  }

  try {
    const data = await postApi({
      action: "adminUpdateAccount",
      username: currentUser.username || "",
      password: currentUser.matKhau || "",
      row: acc.row,
      originalUsername: acc.username,
      fields
    });

    if (data.status === "success" && data.account) {
      const idx = accountsData.findIndex(a => a.row === acc.row);
      if (idx >= 0) accountsData[idx] = data.account;

      // Admin sửa chính mình (tên đăng nhập / họ tên / email...) -> cập nhật phiên đang dùng
      if (data.isSelf) {
        currentUser = {
          ...currentUser,
          username: data.account.username,
          hoTen: data.account.hoTen,
          lopPhuTrach: data.account.lopPhuTrach,
          tenThanh: data.account.tenThanh || "",
          ngaySinh: data.account.ngaySinh || "",
          sdt: data.account.sdt || "",
          email: data.account.email,
          otpEmail: data.account.email
        };
        persistCurrentUser();
        const nameEl = document.getElementById("display-name");
        if (nameEl) nameEl.textContent = currentUser.hoTen || "Người dùng";
      }

      renderAccountsTable();
      closeAdminAccountModal();
      showToast(data.message || "Đã lưu thay đổi tài khoản!", "success");
    } else {
      errEl.textContent = data.message || "Lưu thất bại.";
    }
  } catch (_) {
    errEl.textContent = "Lỗi kết nối khi lưu tài khoản.";
  } finally {
    adminAccountSaving = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi';
    }
  }
}

(function bindAccountsTab() {
  let timer = null;
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const editBtn = t.closest("[data-edit-account]");
    if (editBtn) {
      openAdminAccountModal(editBtn.getAttribute("data-edit-account"));
      return;
    }
    const unlockBtn = t.closest("[data-unlock-account]");
    if (unlockBtn) {
      unlockAccount(unlockBtn.getAttribute("data-unlock-account"));
      return;
    }
    if (t.closest("#btn-toggle-lock-aam")) {
      handleLockToggleClick();
      return;
    }
    const eyeBtn = t.closest("[data-toggle-pw]");
    if (eyeBtn) {
      setAccountPasswordVisible(eyeBtn, !eyeBtn.classList.contains("is-on"));
      return;
    }
    if (t.closest("#aam-pw-eye")) {
      const input = document.getElementById("aam-password");
      setAdminModalPasswordVisible(input ? input.type === "password" : false);
      return;
    }
    // Chuyển sang mục khác: ẩn lại toàn bộ mật khẩu đang hiện
    if (t.closest(".nav-btn")) hideAllAccountPasswords();
  }, true); // pha capture: hộp "Sửa" có stopPropagation nên nút bên trong cần bắt sự kiện sớm
  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "accs-filter-role") renderAccountsTable();
  });
  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "aam-ngaysinh") {
      // Bàn phím số trên điện thoại không có "/", nên tự chèn khi gõ
      if (!String(e.inputType || "").startsWith("delete")) {
        const max = [2, 2, 4];
        const out = [""];
        for (const ch of e.target.value.replace(/[^0-9\/]/g, "")) {
          let i = out.length - 1;
          if (ch === "/") { if (out[i] && i < 2) out.push(""); continue; }
          if (out[i].length >= max[i]) { if (i === 2) continue; out.push(""); i++; }
          out[i] += ch;
        }
        e.target.value = out.join("/");
      }
    }
    if (e.target && e.target.id === "accs-search") {
      clearTimeout(timer);
      timer = setTimeout(renderAccountsTable, 180);
    }
  });
  document.addEventListener("focusout", (e) => {
    if (e.target && e.target.id === "aam-ngaysinh") {
      e.target.value = e.target.value.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
        (_, d, m, y) => `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`);
    }
  });
  document.addEventListener("submit", (e) => {
    if (e.target && e.target.id === "aam-form") {
      e.preventDefault();
      saveAdminAccount();
    }
  });
})();

// =====================================================================
// Ô SOẠN THẢO CÓ ĐỊNH DẠNG CHỮ (IN ĐẬM / NGHIÊNG / GẠCH DƯỚI)
// Dùng cho: "Đăng thông báo mới" và "Chế độ bảo trì website".
// Nội dung lưu dạng văn bản thường, chỉ chèn thêm 4 thẻ an toàn: <b> <i> <u> <br>
// Khi hiển thị, mọi thứ khác đều bị escape nên không thể chèn mã độc.
// Thông báo cũ (chữ thường, có xuống dòng) vẫn hiển thị bình thường.
// =====================================================================
function renderRichText(raw) {
  const src = String(raw === undefined || raw === null ? "" : raw).replace(/\r\n?/g, "\n");
  const re = /<(\/?)(b|i|u)>|<br\s*\/?>|\n/gi;
  const stack = [];
  let out = "";
  let last = 0;
  let m;

  while ((m = re.exec(src)) !== null) {
    out += escapeHtml(src.slice(last, m.index));
    last = m.index + m[0].length;

    if (m[2]) {
      const tag = m[2].toLowerCase();
      if (!m[1]) {
        stack.push(tag);
        out += `<${tag}>`;
      } else if (stack.includes(tag)) {
        // đóng đúng thẻ, tự đóng các thẻ con đang mở bên trong
        while (stack.length) {
          const top = stack.pop();
          out += `</${top}>`;
          if (top === tag) break;
        }
      }
      // thẻ đóng không có thẻ mở: bỏ qua
    } else {
      out += "<br>";
    }
  }
  out += escapeHtml(src.slice(last));
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

// Chuyển nội dung đang soạn (DOM) thành chuỗi chỉ gồm chữ + <b> <i> <u> <br>
function rteSerialize(root) {
  function walk(node) {
    let out = "";
    node.childNodes.forEach(ch => {
      if (ch.nodeType === 3) {
        out += String(ch.nodeValue || "")
          .replace(/[\u200b\ufeff]/g, "")
          .replace(/\u00a0/g, " ")
          .replace(/\r\n?|\n/g, "<br>");
        return;
      }
      if (ch.nodeType !== 1) return;

      const name = ch.nodeName;
      if (name === "BR") {
        out += "<br>";
        return;
      }

      let inner = walk(ch);

      if ((name === "DIV" || name === "P" || name === "LI") && out && !/<br>$/.test(out)) {
        out += "<br>";
      }

      if (inner) {
        const st = ch.style || {};
        const weight = String(st.fontWeight || "");
        const deco = String(st.textDecorationLine || st.textDecoration || "");
        const bold = name === "B" || name === "STRONG" || weight === "bold" || Number(weight) >= 600;
        const italic = name === "I" || name === "EM" || st.fontStyle === "italic";
        const underline = name === "U" || deco.indexOf("underline") >= 0;
        if (underline) inner = `<u>${inner}</u>`;
        if (italic) inner = `<i>${inner}</i>`;
        if (bold) inner = `<b>${inner}</b>`;
      }
      out += inner;
    });
    return out;
  }

  return walk(root)
    .replace(/^(?:<br>|\s)+/, "")
    .replace(/(?:<br>|\s)+$/, "");
}

function rteGet(id) {
  const el = document.getElementById(id);
  if (!el) return "";
  return rteSerialize(el);
}

function rteSet(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = value ? renderRichText(value) : "";
}

function updateRteToolbars() {
  const sel = window.getSelection ? window.getSelection() : null;
  document.querySelectorAll("[data-rte]").forEach(box => {
    const editor = box.querySelector(".rte-editor");
    const inside = !!(sel && sel.rangeCount && editor && editor.contains(sel.anchorNode));
    box.querySelectorAll("[data-rte-cmd]").forEach(btn => {
      let on = false;
      if (inside) {
        try {
          on = document.queryCommandState(btn.getAttribute("data-rte-cmd"));
        } catch (_) {}
      }
      btn.classList.toggle("is-on", on);
    });
  });
}

(function bindRichTextEditors() {
  // Giữ nguyên vùng bôi đen khi bấm nút định dạng
  document.addEventListener("mousedown", (e) => {
    if (e.target && e.target.closest && e.target.closest(".rte-btn")) e.preventDefault();
  });

  document.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest(".rte-btn") : null;
    if (!btn) return;
    const box = btn.closest("[data-rte]");
    const editor = box && box.querySelector(".rte-editor");
    if (!editor) return;
    editor.focus();
    try {
      document.execCommand("styleWithCSS", false, false);
    } catch (_) {}
    document.execCommand(btn.getAttribute("data-rte-cmd"), false, null);
    updateRteToolbars();
  });

  // Enter = xuống dòng gọn bằng <br>; dán vào luôn là chữ thường
  document.addEventListener("keydown", (e) => {
    const editor = e.target && e.target.closest ? e.target.closest(".rte-editor") : null;
    if (!editor) return;
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      document.execCommand("insertLineBreak");
    }
  });

  document.addEventListener("paste", (e) => {
    const editor = e.target && e.target.closest ? e.target.closest(".rte-editor") : null;
    if (!editor) return;
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData("text/plain") || "";
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    lines.forEach((line, idx) => {
      if (idx > 0) document.execCommand("insertLineBreak");
      if (line) document.execCommand("insertText", false, line);
    });
  });

  // Ô trống hẳn để hiện chữ gợi ý (placeholder)
  document.addEventListener("input", (e) => {
    const editor = e.target && e.target.closest ? e.target.closest(".rte-editor") : null;
    if (!editor) return;
    if (!editor.textContent.replace(/[\u200b\ufeff\s]/g, "") && !editor.querySelector("img")) {
      editor.innerHTML = "";
    }
  });

  document.addEventListener("selectionchange", updateRteToolbars);
})();

// =====================================================================
// IN THẺ ĐIỂM DANH (CHỈ ADMIN) - chọn khổ thẻ 54x86mm (dọc) hoặc 85x54mm (ngang), xuất file PDF
// Thẻ KHÔNG bo góc. Tên thánh nằm một dòng riêng, họ tên ở dòng dưới.
// Mỗi thẻ là 1 trang PDF 54x86mm. Thẻ được vẽ bằng canvas (độ nét 300 dpi)
// nên chữ tiếng Việt có dấu hiển thị đúng, mã QR cùng nội dung "LỚP|MÃ HS"
// với mã QR trong mục Danh sách thiếu nhi.
// =====================================================================
// Các khổ thẻ hỗ trợ (độ nét 300 dpi): thẻ dọc 54x86mm và thẻ ngang 85x54mm
const PRINT_CARD_SIZES = {
  portrait:  { key: "portrait",  label: "54mm × 86mm", file: "54x86", mm: { w: 54, h: 86 }, px: { w: 638,  h: 1016 }, orientation: "portrait" },
  landscape: { key: "landscape", label: "85mm × 54mm", file: "85x54", mm: { w: 85, h: 54 }, px: { w: 1004, h: 638  }, orientation: "landscape" }
};
const PRINT_CARD_SIZE_KEY = "tanthanh_card_size_v1";
let printCardSizeKey = "portrait";

function getPrintCardSize() {
  return PRINT_CARD_SIZES[printCardSizeKey] || PRINT_CARD_SIZES.portrait;
}

function setPrintCardSize(key, persist = true) {
  printCardSizeKey = PRINT_CARD_SIZES[key] ? key : "portrait";
  if (persist) {
    try { localStorage.setItem(PRINT_CARD_SIZE_KEY, printCardSizeKey); } catch (_) {}
  }
  const label = document.getElementById("pc-size-label");
  if (label) label.textContent = getPrintCardSize().label;
  document.querySelectorAll('input[name="pc-size"]').forEach(r => {
    r.checked = r.value === printCardSizeKey;
  });
}
const PRINT_CARD_FONT = '"Be Vietnam Pro", "Segoe UI", Arial, sans-serif';
const printCardSelected = new Set();
let printCardExporting = false;

function pcClassOrder(lop) {
  const t = String(lop || "").trim().toUpperCase();
  if (t === "KHAI TAM") return 0;
  const m = t.match(/^LOP\s*(\d+)/);
  return m ? Number(m[1]) : 100;
}

function pcClassLabel(lop) {
  const t = String(lop || "").trim().toUpperCase();
  if (t === "KHAI TAM") return "Khai Tâm";
  const m = t.match(/^LOP\s*(\d+)/);
  return m ? `Lớp ${m[1]}` : String(lop || "Chưa phân lớp");
}

function pcKey(st) {
  return String(st.maHS || "").trim();
}

function pcStudentName(st) {
  return `${st.tenThanh ? String(st.tenThanh).trim() + " " : ""}${String(st.hoTen || "").trim()}`.trim();
}

// Sắp xếp: Khai Tâm, Lớp 1 ... Lớp 9; trong lớp giữ đúng thứ tự trên Google Sheet
function pcSortedStudents() {
  return (allStudentsData || [])
    .map((st, idx) => ({ st, idx }))
    .sort((a, b) => {
      const d = pcClassOrder(a.st.lop) - pcClassOrder(b.st.lop);
      if (d !== 0) return d;
      const c = String(a.st.lop || "").localeCompare(String(b.st.lop || ""));
      return c !== 0 ? c : a.idx - b.idx;
    })
    .map(x => x.st);
}

function pcVisibleStudents() {
  const cls = document.getElementById("pc-filter-class")?.value || "ALL";
  const kw = (document.getElementById("pc-search")?.value || "").trim().toLowerCase();
  return pcSortedStudents().filter(st => {
    if (cls !== "ALL" && st.lop !== cls) return false;
    if (!kw) return true;
    return `${pcStudentName(st)} ${st.maHS} ${pcClassLabel(st.lop)}`.toLowerCase().includes(kw);
  });
}

function updatePrintCardCount() {
  const el = document.getElementById("pc-count");
  if (el) el.textContent = `Đã chọn ${printCardSelected.size} em`;
}

function renderPrintCardList() {
  const box = document.getElementById("pc-list");
  if (!box) return;
  const prevScroll = box.scrollTop;
  const list = pcVisibleStudents();

  if (!list.length) {
    box.innerHTML = '<div class="pc-empty">Không có em nào khớp bộ lọc.</div>';
    updatePrintCardCount();
    return;
  }

  const groups = [];
  list.forEach(st => {
    let g = groups[groups.length - 1];
    if (!g || g.lop !== st.lop) {
      g = { lop: st.lop, items: [] };
      groups.push(g);
    }
    g.items.push(st);
  });

  box.innerHTML = groups.map(g => {
    const picked = g.items.filter(st => printCardSelected.has(pcKey(st))).length;
    const rows = g.items.map(st => {
      const key = pcKey(st);
      return `
        <label class="pc-row">
          <input type="checkbox" data-pc-key="${escapeHtml(key)}" ${printCardSelected.has(key) ? "checked" : ""} />
          <span class="pc-name">${escapeHtml(pcStudentName(st))}</span>
          <span class="pc-id">${escapeHtml(st.maHS)}</span>
        </label>`;
    }).join("");
    return `
      <label class="pc-group-head">
        <input type="checkbox" data-pc-class="${escapeHtml(g.lop)}" />
        <span>${escapeHtml(pcClassLabel(g.lop))}</span>
        <small>${picked}/${g.items.length} em</small>
      </label>${rows}`;
  }).join("");

  // Ô chọn cả lớp: tick đủ / tick một phần
  box.querySelectorAll("input[data-pc-class]").forEach(cb => {
    const lop = cb.getAttribute("data-pc-class");
    const items = list.filter(st => st.lop === lop);
    const picked = items.filter(st => printCardSelected.has(pcKey(st))).length;
    cb.checked = items.length > 0 && picked === items.length;
    cb.indeterminate = picked > 0 && picked < items.length;
  });

  box.scrollTop = prevScroll;
  updatePrintCardCount();
}

function openPrintCardsModal() {
  if (!isAdminUser()) {
    showToast("Chỉ Admin mới có quyền in thẻ điểm danh.", "error");
    return;
  }
  if (!Array.isArray(allStudentsData) || !allStudentsData.length) {
    showToast("Chưa có dữ liệu thiếu nhi. Vui lòng bấm Làm mới hoặc đăng nhập lại rồi thử lại.", "error");
    return;
  }

  const select = document.getElementById("pc-filter-class");
  if (select) {
    const classes = [];
    pcSortedStudents().forEach(st => {
      if (!classes.includes(st.lop)) classes.push(st.lop);
    });
    select.innerHTML =
      '<option value="ALL">Tất cả các lớp</option>' +
      classes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(pcClassLabel(c))}</option>`).join("");
    select.value = "ALL";
  }
  const search = document.getElementById("pc-search");
  if (search) search.value = "";

  let savedSize = "portrait";
  try { savedSize = localStorage.getItem(PRINT_CARD_SIZE_KEY) || "portrait"; } catch (_) {}
  setPrintCardSize(savedSize, false);

  printCardSelected.clear();
  renderPrintCardList();
  document.getElementById("print-cards-modal")?.classList.remove("hidden");
}

function closePrintCardsModal(e) {
  const modal = document.getElementById("print-cards-modal");
  if (!modal || modal.classList.contains("hidden")) return;
  if (e && e.target !== modal) return;
  if (printCardExporting) return;
  modal.classList.add("hidden");
}

(function bindPrintCardsModal() {
  let timer = null;

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (!t || !t.getAttribute) return;

    if (t.id === "pc-filter-class") {
      renderPrintCardList();
      return;
    }

    if (t.name === "pc-size") {
      setPrintCardSize(t.value);
      return;
    }

    if (t.hasAttribute("data-pc-key")) {
      const key = t.getAttribute("data-pc-key");
      if (t.checked) printCardSelected.add(key);
      else printCardSelected.delete(key);
      renderPrintCardList();
      return;
    }

    if (t.hasAttribute("data-pc-class")) {
      const lop = t.getAttribute("data-pc-class");
      pcVisibleStudents()
        .filter(st => st.lop === lop)
        .forEach(st => {
          if (t.checked) printCardSelected.add(pcKey(st));
          else printCardSelected.delete(pcKey(st));
        });
      renderPrintCardList();
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "pc-search") {
      clearTimeout(timer);
      timer = setTimeout(renderPrintCardList, 150);
    }
  });

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#pc-select-all")) {
      pcVisibleStudents().forEach(st => printCardSelected.add(pcKey(st)));
      renderPrintCardList();
    } else if (t.closest("#pc-clear-all")) {
      printCardSelected.clear();
      renderPrintCardList();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closePrintCardsModal();
  });
})();

// ----- Vẽ thẻ -----
function pcFitFont(ctx, text, maxW, startPx, minPx, weight) {
  for (let px = startPx; px >= minPx; px--) {
    ctx.font = `${weight} ${px}px ${PRINT_CARD_FONT}`;
    if (ctx.measureText(text).width <= maxW) return px;
  }
  ctx.font = `${weight} ${minPx}px ${PRINT_CARD_FONT}`;
  return minPx;
}

function pcWrapText(ctx, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  words.forEach(w => {
    const test = cur ? `${cur} ${w}` : w;
    if (!cur || ctx.measureText(test).width <= maxW) {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
    }
  });
  if (cur) lines.push(cur);
  return lines;
}

function pcMakeQr(text, size) {
  return new Promise((resolve, reject) => {
    if (typeof QRCode === "undefined") {
      reject(new Error("Thiếu thư viện QR"));
      return;
    }
    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;";
    document.body.appendChild(holder);
    try {
      new QRCode(holder, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
    } catch (err) {
      holder.remove();
      reject(err);
      return;
    }

    const cv = holder.querySelector("canvas");
    if (cv && cv.width > 0) {
      const copy = document.createElement("canvas");
      copy.width = cv.width;
      copy.height = cv.height;
      copy.getContext("2d").drawImage(cv, 0, 0);
      holder.remove();
      resolve(copy);
      return;
    }

    const img = holder.querySelector("img");
    if (!img) {
      holder.remove();
      reject(new Error("Không tạo được mã QR"));
      return;
    }
    const done = () => {
      holder.remove();
      resolve(img);
    };
    if (img.complete && img.naturalWidth) done();
    else {
      img.onload = done;
      img.onerror = () => {
        holder.remove();
        reject(new Error("Không tạo được mã QR"));
      };
    }
  });
}

async function pcDrawCard(st, size) {
  const sz = size || getPrintCardSize();
  if (sz.key === "landscape") return pcDrawCardLandscape(st, sz);
  return pcDrawCardPortrait(st, sz);
}

// Tên thánh nằm riêng một dòng, rồi mới tới họ tên.
// Ví dụ:  Phanxicô
//         Nguyễn Văn A
function pcStudentLines(st) {
  return {
    saint: String(st.tenThanh || "").trim(),
    name: String(st.hoTen || "").trim()
  };
}

// Dựng các dòng chữ của khối tên, tự co chữ cho vừa chiều rộng và tối đa maxLines dòng
function pcLayoutName(ctx, st, maxW, startPx, minPx, maxLines) {
  const { saint, name } = pcStudentLines(st);
  let px = startPx;
  let lines = [];
  for (; px >= minPx; px -= 2) {
    ctx.font = `800 ${px}px ${PRINT_CARD_FONT}`;
    const saintLines = saint ? pcWrapText(ctx, saint, maxW).map(t => ({ text: t, kind: "saint" })) : [];
    const nameLines = name ? pcWrapText(ctx, name, maxW).map(t => ({ text: t, kind: "name" })) : [];
    lines = saintLines.concat(nameLines);
    if (lines.length <= maxLines) break;
  }
  if (px < minPx) px = minPx;
  return { lines, px };
}

// Vẽ khối tên, canh giữa theo cả chiều ngang (cx) lẫn chiều dọc trong ô [slotTop, slotTop + slotH]
function pcDrawNameBlock(ctx, layout, cx, slotTop, slotH, color) {
  const lineH = layout.px * 1.25;
  const startY = slotTop + (slotH - layout.lines.length * lineH) / 2;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  layout.lines.forEach((ln, i) => {
    ctx.font = `${ln.kind === "saint" ? 700 : 800} ${layout.px}px ${PRINT_CARD_FONT}`;
    ctx.fillText(ln.text, cx, startY + lineH * (i + 0.5));
  });
  ctx.textBaseline = "alphabetic";
}

// Khung mã QR (vuông vức, không bo góc)
function pcDrawQrFrame(ctx, x, y, size) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = "#cfe3fb";
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, size, size);
}

// ----- Thẻ ngang 85mm x 54mm: chữ bên trái, mã QR bên phải -----
// Cột chữ gồm 3 cụm (họ đạo / tiêu đề / tên) cách đều nhau, trải từ mép trên tới mép dưới của khung QR
// nên chữ và mã QR thẳng hàng, bố cục cân đối ở mọi thẻ (kể cả tên dài hay ngắn).
async function pcDrawCardLandscape(st, sz) {
  const W = sz.px.w;
  const H = sz.px.h;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const BRAND = "#1457b3";
  const INK = "#14233f";

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Viền thẻ (cũng là đường dẫn cắt) - không bo góc
  ctx.lineWidth = 5;
  ctx.strokeStyle = BRAND;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  // Khung mã QR bên phải, canh giữa theo chiều dọc
  const QR = 380;
  const PAD = 18;
  const frameSize = QR + PAD * 2;
  const frameX = W - 52 - frameSize;
  const frameY = Math.round((H - frameSize) / 2);

  // Cột chữ bên trái (lề trái 52 = lề phải 52 của khung QR)
  const leftX0 = 52;
  const leftX1 = frameX - 30;
  const leftW = leftX1 - leftX0;
  const cx = (leftX0 + leftX1) / 2;

  // Vùng dọc của cột chữ = đúng bằng khung QR
  const top = frameY;
  const bottom = frameY + frameSize;
  const G1 = 48;   // cụm 1: dòng họ đạo + đường kẻ
  const G2 = 78;   // cụm 2: tiêu đề + gạch vàng
  const gap = Math.round((bottom - top - G1 - G2 - 150) / 2); // khoảng cách đều giữa các cụm (ô tên cao 150)

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Cụm 1
  ctx.fillStyle = INK;
  const hdr = "Họ Đạo Tân Thành - Giáo Phận Cần Thơ";
  pcFitFont(ctx, hdr, leftW, 28, 15, 600);
  ctx.fillText(hdr, cx, top + 17);
  ctx.strokeStyle = "#cfe3fb";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(leftX0 + 8, top + 46);
  ctx.lineTo(leftX1 - 8, top + 46);
  ctx.stroke();

  // Cụm 2
  const g2Top = top + G1 + gap;
  ctx.fillStyle = BRAND;
  const ttl = "THẺ ĐIỂM DANH";
  pcFitFont(ctx, ttl, leftW, 52, 26, 800);
  ctx.fillText(ttl, cx, g2Top + 31);
  ctx.fillStyle = "#ffb629";
  ctx.fillRect(Math.round(cx - 45), g2Top + 72, 90, 6);

  // Cụm 3: tên thánh (1 dòng) rồi họ tên, canh giữa trong ô tên
  const g3Top = g2Top + G2 + gap;
  const layout = pcLayoutName(ctx, st, leftW, 46, 24, 3);
  pcDrawNameBlock(ctx, layout, cx, g3Top, bottom - g3Top, INK);

  // Mã QR (cùng nội dung "LỚP|MÃ HS")
  pcDrawQrFrame(ctx, frameX, frameY, frameSize);
  const qrSource = await pcMakeQr(String(st.maHS || "").trim(), QR);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrSource, frameX + PAD, frameY + PAD, QR, QR);
  ctx.imageSmoothingEnabled = true;

  return canvas;
}

// ----- Thẻ dọc 54mm x 86mm -----
async function pcDrawCardPortrait(st, sz) {
  const W = sz.px.w;
  const H = sz.px.h;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const BRAND = "#1457b3";
  const INK = "#14233f";

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Viền thẻ (cũng là đường dẫn cắt) - không bo góc
  ctx.lineWidth = 5;
  ctx.strokeStyle = BRAND;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Dòng 1: Họ Đạo Tân Thành - Giáo Phận Cần Thơ (1 dòng, tự co chữ cho vừa)
  ctx.fillStyle = INK;
  pcFitFont(ctx, "Họ Đạo Tân Thành - Giáo Phận Cần Thơ", W - 90, 31, 18, 600);
  ctx.fillText("Họ Đạo Tân Thành - Giáo Phận Cần Thơ", W / 2, 98);

  ctx.strokeStyle = "#cfe3fb";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(60, 134);
  ctx.lineTo(W - 60, 134);
  ctx.stroke();

  // Dòng 2: THẺ ĐIỂM DANH
  ctx.fillStyle = BRAND;
  pcFitFont(ctx, "THẺ ĐIỂM DANH", W - 100, 64, 30, 800);
  ctx.fillText("THẺ ĐIỂM DANH", W / 2, 222);

  ctx.fillStyle = "#ffb629";
  ctx.fillRect(Math.round(W / 2 - 45), 244, 90, 6);

  // Dòng 3: Tên thánh (1 dòng) rồi xuống hàng tới Họ tên (tối đa 3 dòng tổng cộng, tự co chữ)
  const layout = pcLayoutName(ctx, st, W - 90, 50, 26, 3);
  pcDrawNameBlock(ctx, layout, W / 2, 268, 222, INK);

  // Dòng 4: Mã QR (cùng nội dung "LỚP|MÃ HS" với mã QR trong Danh sách thiếu nhi)
  const QR = 420;
  const PAD = 20;
  const frameX = (W - QR - PAD * 2) / 2;
  const frameY = 500;
  pcDrawQrFrame(ctx, frameX, frameY, QR + PAD * 2);

  const qrSource = await pcMakeQr(String(st.maHS || "").trim(), QR);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrSource, frameX + PAD, frameY + PAD, QR, QR);
  ctx.imageSmoothingEnabled = true;

  return canvas;
}

async function exportAttendanceCardsPdf() {
  if (printCardExporting) return;

  const students = pcSortedStudents().filter(st => printCardSelected.has(pcKey(st)));
  if (!students.length) {
    showToast("Vui lòng chọn ít nhất 1 em để in thẻ.", "error");
    return;
  }

  const JsPdf = window.jspdf && window.jspdf.jsPDF;
  if (!JsPdf) {
    showToast("Chưa tải được thư viện tạo PDF. Vui lòng kiểm tra mạng, tải lại trang rồi thử lại.", "error");
    return;
  }

  const size = getPrintCardSize();
  const btn = document.getElementById("btn-export-cards");
  const btnLabel = btn?.querySelector("span");
  const iconEl = btn?.querySelector("i");
  printCardExporting = true;
  if (btn) btn.disabled = true;
  if (iconEl) iconEl.className = "fa-solid fa-circle-notch fa-spin";

  try {
    // Đảm bảo font chữ đã tải xong trước khi vẽ lên canvas
    try {
      await Promise.all([
        document.fonts.load(`600 30px "Be Vietnam Pro"`, "Họ Đạo Tân Thành - Giáo Phận Cần Thơ"),
        document.fonts.load(`800 60px "Be Vietnam Pro"`, "THẺ ĐIỂM DANH Ắ Ệ Ữ"),
        document.fonts.load(`800 40px "Be Vietnam Pro"`, "Nguyễn Thị Thanh Trúc"),
        document.fonts.load(`700 40px "Be Vietnam Pro"`, "Phanxicô Maria Giuse")
      ]);
    } catch (_) {}

    // jsPDF nhận khổ giấy dạng [cạnh ngắn, cạnh dài] kèm hướng giấy
    const pageFormat = [Math.min(size.mm.w, size.mm.h), Math.max(size.mm.w, size.mm.h)];
    const doc = new JsPdf({
      orientation: size.orientation,
      unit: "mm",
      format: pageFormat,
      compress: true
    });

    for (let i = 0; i < students.length; i++) {
      if (btnLabel) btnLabel.textContent = `Đang tạo ${i + 1}/${students.length}...`;
      const canvas = await pcDrawCard(students[i], size);
      if (i > 0) doc.addPage(pageFormat, size.orientation);
      doc.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, size.mm.w, size.mm.h, undefined, "FAST");
      if (i % 3 === 2) await new Promise(r => setTimeout(r, 0)); // nhường giao diện không bị đơ
    }

    const d = new Date();
    const stamp = `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
    doc.save(`The-diem-danh_${size.file}_${stamp}.pdf`);
    showToast(`Đã xuất ${students.length} thẻ điểm danh (${size.label}) ra file PDF.`, "success");
  } catch (err) {
    console.error("Lỗi xuất thẻ điểm danh:", err);
    showToast("Không tạo được file PDF. Vui lòng thử lại.", "error");
  } finally {
    printCardExporting = false;
    if (btn) btn.disabled = false;
    if (iconEl) iconEl.className = "fa-solid fa-file-pdf";
    if (btnLabel) btnLabel.textContent = "Xuất PDF";
  }
}


// =====================================================================
// HIỆU ỨNG BỔ SUNG: gợn sóng khi bấm nút + hiệu ứng khi rời trang
// =====================================================================
(function initExtraMotion() {
  const RIPPLE_SEL = ".btn-grad, .btn-outline, .btn-soft, .btn-ghost, .acc-btn-save, .acc-btn-cancel, .acc-avatar-btn, .nav-btn";

  document.addEventListener("pointerdown", (e) => {
    if (prefersReducedMotion()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const btn = e.target && e.target.closest ? e.target.closest(RIPPLE_SEL) : null;
    if (!btn || btn.disabled) return;

    btn.classList.add("fx-ripple-host");
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2.1;
    const dot = document.createElement("span");
    dot.className = "fx-ripple";
    dot.style.width = dot.style.height = `${size}px`;
    dot.style.left = `${e.clientX - rect.left - size / 2}px`;
    dot.style.top = `${e.clientY - rect.top - size / 2}px`;
    btn.appendChild(dot);
    setTimeout(() => dot.remove(), 700);
  }, { passive: true });

  // Trình duyệt thường đóng tab ngay nên hiệu ứng này chỉ chạy khi tải lại / chuyển trang.
  // Dùng pagehide (không chặn việc đóng tab, không ảnh hưởng bộ nhớ đệm quay lại trang).
  window.addEventListener("pagehide", () => {
    if (prefersReducedMotion()) return;
    document.documentElement.classList.add("page-leaving");
  });
  window.addEventListener("pageshow", () => {
    document.documentElement.classList.remove("page-leaving");
  });
})();


// =====================================================================
// ẢNH ĐẠI DIỆN: CĂN CHỈNH TRONG KHUNG LƯỚI & LƯU TRÊN HỆ THỐNG
// - Chọn ảnh -> mở khung căn chỉnh (kéo, phóng to / thu nhỏ, xoay, có lưới 3x3)
// - Lưu lên Google Sheet (cột "AnhDaiDien") nên đăng nhập ở thiết bị khác vẫn có ảnh
// - localStorage chỉ còn là bản lưu tạm để hiển thị nhanh
// =====================================================================
function setMyAvatar(dataUrl) {
  myAvatar = dataUrl || "";
  try {
    if (myAvatar) localStorage.setItem(avatarStorageKey(), myAvatar);
    else localStorage.removeItem(avatarStorageKey());
  } catch (_) {}
  applyAvatar(myAvatar);
}

function needPasswordForServerAction() {
  if (currentUser && currentUser.matKhau) return false;
  notify("⛔ Phiên đăng nhập cũ nên chưa lưu được lên hệ thống. Vui lòng đăng xuất rồi đăng nhập lại.");
  return true;
}

async function syncMyProfile() {
  if (!currentUser || !currentUser.matKhau || !isApiConfigured()) return;
  try {
    const data = await postApi({
      action: "getMyProfile",
      username: currentUser.username || "",
      password: currentUser.matKhau || ""
    });
    if (data && data.status === "success" && data.profile) {
      const p = data.profile;
      currentUser = {
        ...currentUser,
        tenThanh: p.tenThanh || "",
        ngaySinh: p.ngaySinh || "",
        sdt: p.sdt || ""
      };
      persistCurrentUser();
      setMyAvatar(p.avatar || "");
    } else if (data && data.locked) {
      const msg = data.message || "Tài khoản đã bị khóa. Vui lòng liên hệ Admin.";
      if (typeof window.performLogout === "function") window.performLogout();
      setErrorMessage(document.getElementById("login-error"), msg);
      showToast(msg, "error");
    }
  } catch (_) {
    /* mất mạng: vẫn dùng ảnh lưu tạm */
  }
}

// Kiểm tra định kỳ (mỗi 60 giây khi đang mở trang) xem tài khoản có vừa bị Admin khóa không
let lockWatchTimer = 0;
let lockWatchLastRun = 0;
function startLockWatch() {
  if (lockWatchTimer) return;
  lockWatchTimer = setInterval(() => {
    if (!currentUser || isAdminUser()) {
      clearInterval(lockWatchTimer);
      lockWatchTimer = 0;
      return;
    }
    if (document.hidden) return;
    lockWatchLastRun = Date.now();
    syncMyProfile();
  }, 60000);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !currentUser || isAdminUser()) return;
  if (Date.now() - lockWatchLastRun < 20000) return;
  lockWatchLastRun = Date.now();
  syncMyProfile();
});

function pickAvatarFile() {
  document.getElementById("avatar-input")?.click();
}

function handleAvatarFile(file) {
  if (!file || !canEditAvatar()) return;
  if (!file.type.startsWith("image/")) {
    notify("⛔ Vui lòng chọn một tệp ảnh (JPG, PNG, WebP...).");
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    notify("⛔ Ảnh lớn hơn 15MB. Hãy chọn ảnh nhỏ hơn.");
    return;
  }
  AvatarCrop.open(file);
}

async function removeAvatar() {
  if (needPasswordForServerAction()) return;
  try {
    const data = await postApi({
      action: "saveAvatar",
      username: currentUser.username || "",
      password: currentUser.matKhau || "",
      avatar: ""
    });
    if (data.status === "success") {
      setMyAvatar("");
      notify("Đã gỡ ảnh đại diện.");
    } else {
      notify(data.message || "Gỡ ảnh thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi gỡ ảnh.");
  }
}

const AvatarCrop = (function () {
  const VIEW = 320;       // hệ toạ độ logic của khung căn chỉnh
  const PREVIEW_PX = 640; // số điểm ảnh thật của canvas xem trước (nét hơn trên màn hình Retina)
  const MAX_LEN = 42000;  // giới hạn độ dài chuỗi ảnh gửi lên (ô Google Sheet tối đa 50.000 ký tự)

  let img = null;
  let objUrl = "";
  let rot = 0;
  let zoom = 1;
  let offX = 0;
  let offY = 0;
  let saving = false;
  let pinch = null;
  const pointers = new Map();

  const $ = (id) => document.getElementById(id);

  function dims() {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    return rot % 2 === 0 ? { w, h } : { w: h, h: w };
  }
  function baseScale() {
    const d = dims();
    return VIEW / Math.min(d.w, d.h);
  }
  function clampOffsets() {
    const d = dims();
    const sc = baseScale() * zoom;
    const maxX = Math.max(0, (d.w * sc - VIEW) / 2);
    const maxY = Math.max(0, (d.h * sc - VIEW) / 2);
    offX = Math.min(maxX, Math.max(-maxX, offX));
    offY = Math.min(maxY, Math.max(-maxY, offY));
  }
  function drawTo(ctx, size) {
    const k = size / VIEW;
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2 + offX * k, size / 2 + offY * k);
    ctx.rotate((rot * Math.PI) / 2);
    const sc = baseScale() * zoom * k;
    ctx.scale(sc, sc);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
  }
  function render() {
    if (!img) return;
    clampOffsets();
    const cv = $("crop-canvas");
    if (!cv) return;
    cv.width = PREVIEW_PX;
    cv.height = PREVIEW_PX;
    drawTo(cv.getContext("2d"), PREVIEW_PX);
  }
  function setZoom(z) {
    zoom = Math.min(4, Math.max(1, z));
    const slider = $("crop-zoom");
    if (slider) slider.value = String(Math.round(zoom * 100));
  }
  function resetView() {
    rot = 0;
    offX = 0;
    offY = 0;
    setZoom(1);
    render();
  }

  function exportDataUrl() {
    const sizes = [256, 224, 192, 160];
    const qualities = [0.88, 0.8, 0.7, 0.6, 0.5];
    for (const size of sizes) {
      const cv = document.createElement("canvas");
      cv.width = size;
      cv.height = size;
      drawTo(cv.getContext("2d"), size);
      for (const q of qualities) {
        const url = cv.toDataURL("image/jpeg", q);
        if (url.length <= MAX_LEN) return url;
      }
    }
    return "";
  }

  function close() {
    $("avatar-crop-modal")?.classList.add("hidden");
    pointers.clear();
    pinch = null;
    if (objUrl) {
      URL.revokeObjectURL(objUrl);
      objUrl = "";
    }
    img = null;
  }

  function open(file) {
    if (objUrl) URL.revokeObjectURL(objUrl);
    objUrl = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      img = im;
      resetView();
      $("avatar-crop-modal")?.classList.remove("hidden");
    };
    im.onerror = () => {
      URL.revokeObjectURL(objUrl);
      objUrl = "";
      notify("⛔ Không đọc được ảnh này. Hãy chọn ảnh khác.");
    };
    im.src = objUrl;
  }

  async function save() {
    if (saving || !img) return;
    if (needPasswordForServerAction()) return;
    const url = exportDataUrl();
    if (!url) {
      notify("⛔ Ảnh quá phức tạp để lưu. Hãy chọn ảnh khác.");
      return;
    }
    const btn = $("btn-crop-save");
    const label = btn?.querySelector("span");
    const icon = btn?.querySelector("i");
    saving = true;
    if (btn) btn.disabled = true;
    if (icon) icon.className = "fa-solid fa-circle-notch fa-spin";
    if (label) label.textContent = "Đang lưu...";
    try {
      const data = await postApi({
        action: "saveAvatar",
        username: currentUser.username || "",
        password: currentUser.matKhau || "",
        avatar: url
      });
      if (data.status === "success") {
        setMyAvatar(url);
        close();
        notify("Đã lưu ảnh đại diện!");
      } else {
        notify(data.message || "Lưu ảnh thất bại.");
      }
    } catch (_) {
      notify("Lỗi kết nối khi lưu ảnh.");
    } finally {
      saving = false;
      if (btn) btn.disabled = false;
      if (icon) icon.className = "fa-solid fa-check";
      if (label) label.textContent = "Lưu ảnh";
    }
  }

  function bind() {
    const stage = $("crop-stage");
    if (!stage || stage.dataset.bound) return;
    stage.dataset.bound = "1";

    stage.addEventListener("pointerdown", (e) => {
      if (!img) return;
      try { stage.setPointerCapture(e.pointerId); } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom };
      }
    });
    stage.addEventListener("pointermove", (e) => {
      if (!img || !pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId);
      const ratio = VIEW / (stage.getBoundingClientRect().width || VIEW);
      if (pointers.size === 1) {
        offX += (e.clientX - prev.x) * ratio;
        offY += (e.clientY - prev.y) * ratio;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2 && pinch) {
        const [a, b] = Array.from(pointers.values());
        setZoom(pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist));
      }
      render();
    });
    const release = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
    };
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);
    stage.addEventListener("wheel", (e) => {
      if (!img) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.06 : 0.94));
      render();
    }, { passive: false });

    $("crop-zoom")?.addEventListener("input", (e) => {
      setZoom(Number(e.target.value) / 100);
      render();
    });
    $("crop-zoom-in")?.addEventListener("click", () => { setZoom(zoom + 0.2); render(); });
    $("crop-zoom-out")?.addEventListener("click", () => { setZoom(zoom - 0.2); render(); });
    $("crop-reset")?.addEventListener("click", resetView);
    $("crop-rotate")?.addEventListener("click", () => {
      rot = (rot + 1) % 4;
      offX = 0;
      offY = 0;
      render();
    });
    $("btn-crop-save")?.addEventListener("click", save);
    $("btn-crop-cancel")?.addEventListener("click", close);
    $("btn-crop-close")?.addEventListener("click", close);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("avatar-crop-modal")?.classList.contains("hidden")) close();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();

  return { open, close };
})();

document.getElementById("avatar-input")?.addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  handleAvatarFile(file);
});


// =====================================================================
// PHỤ HUYNH: XEM THÔNG TIN GIÁO LÝ VIÊN DẠY CON (CHỈ XEM)
// =====================================================================
function safeAvatarSrc(src) {
  const s = String(src || "");
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(s) ? s : "";
}

function renderTeachersView(list, classes) {
  const box = document.getElementById("parent-teachers-container");
  if (!box) return;
  if (!Array.isArray(list) || !list.length) {
    const hasClass = Array.isArray(classes) && classes.length;
    box.innerHTML = `<div class="panel-card empty-cell">${linkifyAdminContact(
      hasClass
        ? "Lớp của con bạn chưa có thông tin Giáo Lý Viên. Vui lòng liên hệ Admin."
        : "Tài khoản chưa liên kết với học sinh nào nên chưa có thông tin Giáo Lý Viên."
    )}</div>`;
    return;
  }

  box.innerHTML = list.map((t, idx) => {
    const avatar = safeAvatarSrc(t.avatar);
    const phoneDigits = String(t.sdt || "").replace(/[^\d+]/g, "");
    const lopLabel = String(t.lop || "")
      .split(",")
      .map(x => (x.trim().toUpperCase() === "ALL" ? "Tất cả các lớp" : pcClassLabel(x.trim())))
      .join(", ");
    const isAdminCard = /quản trị|admin/i.test(String(t.vaiTro || ""));
    return `
      <article class="panel-card teacher-card${isAdminCard ? " is-admin" : ""}" style="--i:${Math.min(idx, 8)}">
        <div class="teacher-avatar">
          ${avatar
            ? `<img src="${escapeHtml(avatar)}" alt="Ảnh Giáo Lý Viên" />`
            : '<i class="fa-regular fa-user"></i>'}
        </div>
        <div class="teacher-info">
          <span class="kpi-tag teal">${escapeHtml(lopLabel)}</span>${isAdminCard ? '<span class="teacher-admin-badge"><i class="fa-solid fa-shield-halved"></i> Admin</span>' : ""}
          <h3 class="teacher-fullname">
            ${t.tenThanh ? `<span class="teacher-saint">${escapeHtml(t.tenThanh)}</span>` : ""}
            <span class="teacher-name">${escapeHtml(t.hoTen)}</span>
          </h3>
          <ul class="teacher-meta">
            <li><i class="fa-solid fa-user-tag"></i><span>Vai trò</span><strong>${escapeHtml(t.vaiTro || "Giáo Lý Viên")}</strong></li>
            <li><i class="fa-solid fa-cake-candles"></i><span>Ngày sinh</span><strong>${escapeHtml(t.ngaySinh || "Chưa cập nhật")}</strong></li>
            <li><i class="fa-solid fa-phone"></i><span>Số điện thoại</span>
              <strong>${t.sdt
                ? `<a href="tel:${escapeHtml(phoneDigits)}">${escapeHtml(t.sdt)}</a>`
                : "Chưa cập nhật"}</strong>
            </li>
          </ul>
        </div>
      </article>`;
  }).join("");
}

async function loadTeachersForParent(force = false) {
  if (!isParentUser() || !isApiConfigured()) return;
  const box = document.getElementById("parent-teachers-container");
  if (!box) return;

  if (!currentUser?.matKhau) {
    box.innerHTML = '<div class="panel-card empty-cell">Phiên đăng nhập cũ nên chưa xác minh được tài khoản. Vui lòng đăng xuất rồi đăng nhập lại.</div>';
    return;
  }

  const fresh = parentTeachersCache && Date.now() - parentTeachersFetchedAt < 60000;
  if (fresh && !force) return;
  if (parentTeachersLoading) return;

  parentTeachersLoading = true;
  if (!parentTeachersCache) {
    box.innerHTML = '<div class="panel-card empty-cell"><i class="fa-solid fa-circle-notch fa-spin"></i> Đang tải thông tin Giáo Lý Viên...</div>';
  }
  try {
    const data = await postApi({
      action: "getTeachersForParent",
      username: currentUser.username || "",
      password: currentUser.matKhau || ""
    });
    if (data.status === "success") {
      parentTeachersCache = { teachers: data.teachers || [], classes: data.classes || [] };
      parentTeachersFetchedAt = Date.now();
      renderTeachersView(parentTeachersCache.teachers, parentTeachersCache.classes);
    } else if (!parentTeachersCache) {
      box.innerHTML = `<div class="panel-card empty-cell">${escapeHtml(data.message || "Không tải được thông tin Giáo Lý Viên.")}</div>`;
    }
  } catch (_) {
    if (!parentTeachersCache) {
      box.innerHTML = '<div class="panel-card empty-cell">Không tải được thông tin Giáo Lý Viên. Vui lòng thử lại.</div>';
    }
  } finally {
    parentTeachersLoading = false;
  }
}


// =====================================================================
// TRỢ GIÚP: HƯỚNG DẪN SỬ DỤNG THEO TỪNG LOẠI TÀI KHOẢN
// (Admin / Điểm Danh / Giáo Lý Viên / Phụ Huynh)
// =====================================================================
function helpSection(icon, title, bodyHtml, open) {
  return `
    <details class="help-item" ${open ? "open" : ""}>
      <summary>
        <span class="help-ico"><i class="fa-solid ${icon}"></i></span>
        <span class="help-sum-title">${title}</span>
        <i class="fa-solid fa-chevron-down help-chev"></i>
      </summary>
      <div class="help-body">${bodyHtml}</div>
    </details>`;
}

// ---------- TRỢ GIÚP DÀNH CHO ADMIN ----------
function buildAdminHelpContent() {
  return [
    helpSection("fa-rocket", "Bắt đầu nhanh", `
      <p>Admin có toàn quyền trên cổng giáo lý. Các việc thường làm:</p>
      <ul>
        <li><b>Tổng quan, Điểm danh, Điểm số, Thiếu nhi</b>: theo dõi và nhập dữ liệu cho mọi lớp.</li>
        <li><b>Thông báo / Giao diện</b>: đăng thông báo, bật bảo trì, đổi giao diện theo mùa.</li>
        <li><b>Lịch sử</b>: xem ai đã làm gì.</li>
        <li><b>Tài khoản</b>: sửa, khóa, mở khóa tài khoản và in thẻ điểm danh.</li>
      </ul>`, true),

    helpSection("fa-right-to-bracket", "Đăng nhập & mã OTP", `
      <ol>
        <li>Nhập <b>Tên đăng nhập</b>, <b>Mật khẩu</b> rồi bấm <b>Đăng nhập</b>.</li>
        <li>Nhập <b>mã OTP 6 số</b> gửi tới email (hiệu lực <b>5 phút</b>). Không thấy thì xem <b>Spam</b> hoặc bấm <b>Gửi lại mã OTP</b>.</li>
      </ol>
      <p class="help-tip">Tài khoản Admin không tự khóa khi nhập sai mật khẩu, vì vậy hãy đặt mật khẩu mạnh, không chia sẻ cho người khác và đăng xuất khi dùng chung máy.</p>`),

    helpSection("fa-user-plus", "Thêm tài khoản mới (trên Google Sheet)", `
      <p>Web chỉ <b>sửa</b> tài khoản. Muốn thêm, mở Google Sheet, trang <b>TAI KHOAN</b>, thêm một dòng mới:</p>
      <ul>
        <li><b>Cột A</b>: tên đăng nhập (không trùng).</li>
        <li><b>Cột B</b>: mật khẩu.</li>
        <li><b>Cột C</b>: họ tên (ghi chung cả tên thánh).</li>
        <li><b>Cột D</b>: vai trò, ghi đúng <b>Admin</b>, <b>GiaoLyVien</b>, <b>DiemDanh</b> hoặc <b>PhuHuynh</b>.</li>
        <li><b>Cột E</b>: lớp phụ trách hoặc mã học sinh (xem mục "Phân lớp và gắn con cho phụ huynh").</li>
        <li><b>Cột F</b>: email nhận OTP (bắt buộc với Admin, GiaoLyVien, DiemDanh).</li>
        <li><b>Cột G</b>: để trống.</li>
      </ul>
      <p>Lưu xong, vào mục <b>Tài khoản</b> bấm <b>Làm mới</b>, rồi bấm <b>Sửa</b> để thêm ngày sinh, số điện thoại.</p>`),

    helpSection("fa-users-gear", "Sửa thông tin tài khoản", `
      <ol>
        <li>Mở mục <b>Tài khoản</b>. Lọc theo <b>Vai trò</b> hoặc gõ vào ô <b>Tìm kiếm</b>.</li>
        <li>Bấm <b>Sửa</b>, chỉnh thông tin rồi bấm <b>Lưu thay đổi</b>.</li>
        <li>Ngày sinh chỉ cần gõ số: <b>25121995</b> thành <b>25/12/1995</b>.</li>
        <li>Người dùng quên mật khẩu: nhập mật khẩu mới vào ô <b>Mật khẩu</b>, lưu rồi báo lại cho họ.</li>
        <li>Bấm <b>biểu tượng con mắt</b> trong bảng để xem mật khẩu.</li>
      </ol>
      <p class="help-tip">Trong hộp Sửa, bạn không đổi được vai trò và mật khẩu của chính mình. Đổi mật khẩu của bạn bằng cách bấm vào <b>tên</b> ở góc trên bên phải (có xác thực OTP).</p>`),

    helpSection("fa-user-lock", "Khóa & mở khóa tài khoản", `
      <ul>
        <li><b>Tự khóa</b>: Giáo Lý Viên và Điểm Danh nhập sai mật khẩu <b>3 lần</b> thì bị khóa.</li>
        <li><b>Mở khóa</b>: ở mục Tài khoản, bấm <b>Mở khóa</b> ngay trên dòng đó.</li>
        <li><b>Khóa thủ công</b> (Giáo Lý Viên, Điểm Danh, Phụ Huynh): bấm <b>Sửa</b>, bấm <b>Khóa tài khoản</b>, rồi bấm thêm lần nữa để xác nhận.</li>
        <li>Không khóa được tài khoản Admin.</li>
      </ul>`),

    helpSection("fa-link", "Phân lớp và gắn con cho phụ huynh", `
      <p>Dùng ô <b>Lớp phụ trách</b> trong hộp Sửa tài khoản:</p>
      <ul>
        <li><b>Giáo Lý Viên</b>: ghi <b>KHAI TAM</b> hoặc <b>LOP 1</b> đến <b>LOP 9</b>. Ghi <b>ALL</b> nếu được xem mọi lớp.</li>
        <li><b>Phụ Huynh</b>: ghi <b>mã học sinh</b> của con. Nhiều con thì cách nhau bằng dấu phẩy, ví dụ <b>L101, L305</b>.</li>
      </ul>
      <p class="help-tip">Mã học sinh không được trùng giữa các lớp, nếu trùng phụ huynh có thể thấy nhầm em khác.</p>`),

    helpSection("fa-children", "Thêm hoặc sửa thiếu nhi (trên Google Sheet)", `
      <p>Mở trang của lớp (<b>KHAI TAM</b>, <b>LOP 1</b> ... <b>LOP 9</b>), mỗi em một dòng:</p>
      <ul>
        <li><b>Cột A</b>: mã học sinh (bắt buộc, không trùng).</li>
        <li><b>Cột B</b>: để trống, không xóa cột.</li>
        <li><b>Cột C</b>: họ tên (ghi chung cả tên thánh).</li>
        <li><b>Cột D</b>: ngày sinh.</li>
        <li><b>Cột E</b>: tên phụ huynh.</li>
        <li><b>Cột F</b>: kết quả cuối năm (chọn trên web).</li>
      </ul>
      <p>Sau đó tải lại trang web để thấy dữ liệu mới.</p>
      <div class="help-warn">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <div>Điểm danh và điểm số được lưu theo <b>lớp + mã học sinh</b>. Đổi lớp hoặc đổi mã giữa năm thì dữ liệu cũ của em đó sẽ không hiện theo.</div>
      </div>`),

    helpSection("fa-clipboard-check", "Điểm danh, điểm số & đánh giá", `
      <ul>
        <li><b>Điểm danh</b>: chọn ngày và lớp, đánh dấu <b>Có mặt</b> / <b>Vắng</b> (hoặc <b>Quét mã QR</b>), rồi bấm <b>Lưu điểm danh</b>.</li>
        <li><b>Điểm số</b>: chọn lớp và chế độ xem, nhập điểm 0 đến 10, rồi bấm <b>Lưu bảng điểm</b>.</li>
        <li><b>Thiếu nhi</b>: bấm tên em để xem chi tiết. Chọn đánh giá cuối năm rồi bấm <b>Lưu đánh giá</b>.</li>
      </ul>
      <p class="help-tip">Mỗi mục có nút Lưu riêng. Chưa bấm Lưu thì dữ liệu chưa được ghi.</p>`),

    helpSection("fa-id-card", "In thẻ điểm danh & mã QR", `
      <ol>
        <li>Mở mục <b>Tài khoản</b>, bấm <b>In thẻ điểm danh</b>.</li>
        <li>Chọn <b>Thẻ dọc</b> (54 × 86mm) hoặc <b>Thẻ ngang</b> (85 × 54mm).</li>
        <li>Lọc lớp hoặc tìm tên, tick các em cần in (hoặc <b>Chọn tất cả</b>).</li>
        <li>Bấm <b>Xuất PDF</b>. Khi in chọn tỉ lệ <b>100% / Kích thước thực</b> để thẻ đúng khổ.</li>
      </ol>
      <p>Cần mã QR của một em: vào mục <b>Thiếu nhi</b>, bấm <b>Mã QR</b>, rồi <b>Tải ảnh QR</b>.</p>`),

    helpSection("fa-bullhorn", "Đăng & xóa thông báo", `
      <ol>
        <li>Mở mục <b>Thông báo / Giao diện</b>.</li>
        <li>Nhập <b>tiêu đề</b>, chọn <b>đối tượng nhận</b> và <b>mức độ</b>, nhập <b>nội dung</b> (bôi đen chữ để in đậm, nghiêng, gạch dưới).</li>
        <li>Bấm <b>Đăng thông báo</b>.</li>
        <li>Muốn gỡ, bấm <b>Xóa</b> trên thông báo đó rồi xác nhận. Đã xóa thì không khôi phục được trên web.</li>
      </ol>`),

    helpSection("fa-screwdriver-wrench", "Chế độ bảo trì", `
      <ol>
        <li>Ở mục <b>Thông báo / Giao diện</b>, nhập tiêu đề và nội dung bảo trì.</li>
        <li>Bấm <b>Bật chế độ bảo trì</b>. Người dùng khác sẽ thấy màn hình bảo trì, Admin vẫn dùng bình thường.</li>
        <li>Làm xong nhớ bấm <b>Tắt chế độ bảo trì</b>.</li>
        <li>Chỉ muốn sửa câu chữ thì bấm <b>Lưu nội dung</b>.</li>
      </ol>`),

    helpSection("fa-palette", "Đổi giao diện theo mùa", `
      <ul>
        <li>Ở mục <b>Thông báo / Giao diện</b>, khung <b>Giao diện trang chủ</b>, bấm vào một giao diện: Mặc định, Tết, Giáng sinh, Mùa Vọng, Mùa Chay, Phục Sinh.</li>
        <li>Giao diện được áp dụng cho <b>tất cả người dùng</b>.</li>
      </ul>`),

    helpSection("fa-clock-rotate-left", "Xem lịch sử hoạt động", `
      <ul>
        <li>Mục <b>Lịch sử</b> cho biết ai đăng nhập, đăng xuất, đổi tài khoản hoặc cập nhật hệ thống.</li>
        <li>Lọc theo <b>Loại hoạt động</b> hoặc tìm theo tên, nội dung. Bấm <b>Làm mới</b> để tải mới nhất.</li>
        <li>Web hiện tối đa <b>500</b> dòng gần nhất, cũ hơn xem ở trang <b>LICH SU</b> trên Google Sheet.</li>
      </ul>`),

    helpSection("fa-database", "Sao lưu & an toàn dữ liệu", `
      <ul>
        <li>Thỉnh thoảng vào Google Sheet, chọn <b>Tệp → Tạo bản sao</b>, nhất là trước khi sửa nhiều hoặc cập nhật web.</li>
        <li>Không đổi tên các trang, không xóa hay chèn thêm cột ở giữa.</li>
        <li>Không chia sẻ Google Sheet cho người không phụ trách, vì trong đó có mật khẩu.</li>
      </ul>`),

    helpSection("fa-triangle-exclamation", "Gặp sự cố thường gặp", `
      <ul>
        <li><b>"Phiên đăng nhập cũ" hoặc "Không đủ quyền"</b>: đăng xuất rồi đăng nhập lại.</li>
        <li><b>"Dữ liệu tài khoản đã thay đổi"</b>: bấm <b>Làm mới</b> rồi sửa lại.</li>
        <li><b>Người dùng không nhận được OTP</b>: kiểm tra email trong tài khoản và nhắc họ xem Spam.</li>
        <li><b>Người dùng gửi báo lỗi</b>: nội dung được gửi tới email nhận OTP của Admin.</li>
        <li><b>Không tải được dữ liệu</b>: kiểm tra mạng rồi tải lại trang.</li>
      </ul>`)
  ].join("");
}

function buildHelpContent(role) {
  if (role === "admin") return buildAdminHelpContent();
  const parent = role === "phuhuynh";
  const teacher = role === "giaolyvien";
  const att = role === "diemdanh";
  const out = [];

  // ---------- BẮT ĐẦU NHANH ----------
  if (att) {
    out.push(helpSection("fa-rocket", "Bắt đầu nhanh", `
      <ol>
        <li>Mở mục <b>Điểm danh</b> ở thanh bên (trên điện thoại là thanh nút dưới cùng).</li>
        <li>Chọn <b>ngày</b> và chọn <b>lớp</b> cần điểm danh.</li>
        <li>Bấm <b>Có mặt</b> hoặc <b>Vắng</b> cho từng em, hoặc dùng <b>Quét mã QR</b> cho nhanh.</li>
        <li>Bấm <b>Lưu điểm danh</b>. <u>Chưa bấm Lưu thì dữ liệu chưa được ghi lại.</u></li>
      </ol>`, true));
  } else if (teacher) {
    out.push(helpSection("fa-rocket", "Bắt đầu nhanh", `
      <ol>
        <li><b>Điểm danh</b>: mở mục Điểm danh, đánh dấu từng em rồi bấm <b>Lưu điểm danh</b>.</li>
        <li><b>Nhập điểm</b>: mở mục Điểm số, nhập điểm 30 bài học và 3 lần kiểm tra rồi bấm <b>Lưu bảng điểm</b>.</li>
        <li><b>Đánh giá cuối năm</b>: mở mục Thiếu nhi, chọn Đang học / Lên lớp / Ở lại lớp rồi bấm <b>Lưu đánh giá</b>.</li>
        <li>Mỗi mục có nút <b>Lưu</b> riêng, hãy nhớ bấm Lưu trước khi chuyển sang mục khác hoặc đăng xuất.</li>
      </ol>`, true));
  } else if (parent) {
    out.push(helpSection("fa-rocket", "Bắt đầu nhanh", `
      <ol>
        <li>Mở mục <b>Con của tôi</b> để xem tình hình học giáo lý của con: chuyên cần, điểm số, kết quả cuối năm.</li>
        <li>Mở mục <b>Giáo Lý Viên</b> để xem thông tin và số điện thoại của Giáo Lý Viên dạy con bạn.</li>
        <li>Mở mục <b>Thông báo</b> để đọc thông báo mới từ Admin.</li>
      </ol>
      <p class="help-tip">Bạn chỉ có quyền xem. Mọi thay đổi về thông tin học sinh hoặc Giáo Lý Viên do Admin thực hiện.</p>`, true));
  }

  // ---------- ĐĂNG NHẬP ----------
  if (parent) {
    out.push(helpSection("fa-right-to-bracket", "Đăng nhập & quên mật khẩu", `
      <ol>
        <li>Nhập <b>Tên đăng nhập</b> và <b>Mật khẩu</b> do Admin cấp, rồi bấm <b>Đăng nhập</b>.</li>
        <li>Tài khoản Phụ Huynh <b>không cần mã OTP</b>.</li>
        <li>Tick <b>Ghi nhớ tài khoản</b> nếu muốn lần sau không phải đăng nhập lại (chỉ nên dùng trên điện thoại của riêng bạn).</li>
      </ol>
      <p class="help-tip">Quên mật khẩu? Hãy liên hệ Admin để được cấp lại.</p>`));
  } else {
    out.push(helpSection("fa-right-to-bracket", "Đăng nhập, mã OTP & khóa tài khoản", `
      <ol>
        <li>Nhập <b>Tên đăng nhập</b> và <b>Mật khẩu</b>, bấm <b>Đăng nhập</b>.</li>
        <li>Hệ thống gửi <b>mã OTP 6 số</b> tới email đã đăng ký (có hiệu lực <b>5 phút</b>). Nhập mã rồi bấm <b>Xác nhận OTP</b>.</li>
        <li>Chưa thấy email? Kiểm tra mục <b>Thư rác / Spam</b>, hoặc bấm <b>Gửi lại mã OTP</b>.</li>
        <li>Nhập sai mã OTP quá 5 lần thì phải đăng nhập lại từ đầu.</li>
      </ol>
      <div class="help-warn">
        <i class="fa-solid fa-lock"></i>
        <div><b>Cẩn thận khi nhập mật khẩu:</b> nhập sai mật khẩu <b>3 lần</b> thì tài khoản sẽ bị <b>khóa</b>. Khi đó chỉ <b>Admin</b> mới mở khóa được, hãy liên hệ Admin. Hệ thống sẽ báo bạn còn mấy lần thử.</div>
      </div>
      <p class="help-tip">Tick <b>Ghi nhớ tài khoản</b> chỉ nên dùng trên thiết bị của riêng bạn.</p>`));
  }

  // ---------- RIÊNG THEO VAI TRÒ ----------
  if (att) {
    out.push(helpSection("fa-house", "Màn hình Tổng quan", `
      <ul>
        <li>Hiển thị <b>điểm danh hôm nay</b>: số em có mặt, số em vắng, tổng số em đã được điểm danh và vòng tròn phần trăm.</li>
        <li>Bấm <b>Điểm danh ngay trên web</b> để chuyển nhanh sang mục Điểm danh.</li>
        <li>Con số được cập nhật sau mỗi lần bạn bấm Lưu điểm danh.</li>
      </ul>`));
    out.push(helpSection("fa-clipboard-check", "Điểm danh bằng tay", `
      <ol>
        <li><b>Chọn ngày</b>: mặc định là hôm nay. Chọn ngày khác để điểm danh bù hoặc xem lại.</li>
        <li><b>Chọn lớp</b>: Khai Tâm, Lớp 1 đến Lớp 9. Tài khoản Điểm Danh được chọn bất kỳ lớp nào.</li>
        <li>Với mỗi em, bấm <b>Có mặt</b>, hoặc bấm <b>Vắng</b> rồi chọn tiếp <b>Phép</b> (có xin phép) hay <b>Không phép</b>.</li>
        <li>Có thể ghi lý do vào ô <b>Ghi chú</b> (không bắt buộc). Giờ điểm danh tự động ghi.</li>
        <li>Lớp đi đủ? Bấm <b>Tất cả có mặt</b> rồi chỉ sửa riêng các em vắng.</li>
        <li>Cuối cùng bấm <b>Lưu điểm danh</b>. Thấy thông báo "Đã lưu điểm danh" là thành công.</li>
      </ol>
      <p class="help-tip">Phía trên bảng có 3 ô tóm tắt: <b>Có mặt</b>, <b>Vắng</b>, <b>Chưa điểm danh</b> và một thanh màu giúp bạn biết còn sót em nào. Điểm danh lại cùng ngày sẽ ghi đè lên lần trước.</p>`));
    out.push(helpSection("fa-qrcode", "Quét mã QR để điểm danh nhanh", `
      <ol>
        <li>Ở mục Điểm danh bấm <b>Quét mã QR</b>, cho phép trình duyệt dùng camera.</li>
        <li>Đưa <b>mã QR trên thẻ điểm danh</b> của em vào khung camera.</li>
        <li>Nghe tiếng "bíp", em đó được đánh dấu <b>Có mặt</b> và dòng của em nháy sáng.</li>
        <li>Quét xong cả lớp thì bấm <b>Lưu điểm danh</b>, rồi bấm <b>Tắt camera</b>.</li>
      </ol>
      <ul>
        <li>Quét em thuộc lớp khác, bảng sẽ tự chuyển sang lớp đó.</li>
        <li>Báo "Không tìm thấy học sinh": mã QR không đúng hoặc dữ liệu chưa tải xong, hãy tải lại trang rồi quét lại.</li>
        <li>Không bật được camera: vào phần cài đặt của trình duyệt và cho phép dùng camera cho trang web này.</li>
      </ul>`));
    out.push(helpSection("fa-star", "Xem điểm số (chỉ xem)", `
      <ul>
        <li>Mục <b>Điểm số</b>: chọn lớp và chế độ xem (3 lần kiểm tra &amp; điểm trung bình, hoặc 30 bài học).</li>
        <li>Tài khoản Điểm Danh <b>chỉ xem, không sửa được điểm</b>. Cần nhập hoặc sửa điểm, hãy nhờ Giáo Lý Viên của lớp.</li>
      </ul>`));
    out.push(helpSection("fa-users", "Danh sách thiếu nhi & mã QR", `
      <ul>
        <li>Mục <b>Thiếu nhi</b>: xem mã, lớp, họ tên, ngày sinh, phụ huynh của các em. Có thể lọc theo lớp.</li>
        <li>Bấm <b>Mã QR</b> cạnh tên em để xem mã, bấm <b>Tải ảnh QR</b> để lưu về máy.</li>
        <li>Cột đánh giá cuối năm chỉ để xem, tài khoản Điểm Danh không sửa được.</li>
      </ul>`));
  }

  if (teacher) {
    out.push(helpSection("fa-chalkboard-user", "Lớp bạn phụ trách", `
      <ul>
        <li>Ô chọn lớp đã được <b>khóa theo lớp Admin giao cho bạn</b>. Bạn chỉ xem và nhập dữ liệu cho lớp đó.</li>
        <li>Thấy sai lớp? Hãy báo Admin sửa trong phần quản lý tài khoản.</li>
        <li>Nếu bạn được giao quyền "ALL" thì được chọn mọi lớp.</li>
      </ul>`));
    out.push(helpSection("fa-clipboard-check", "Điểm danh lớp", `
      <ol>
        <li>Mở mục <b>Điểm danh</b>, chọn <b>ngày</b> (mặc định hôm nay).</li>
        <li>Bấm <b>Có mặt</b> hoặc <b>Vắng</b> cho từng em. Với em vắng, chọn tiếp <b>Phép</b> hoặc <b>Không phép</b>.</li>
        <li>Ghi chú nếu cần. Bấm <b>Tất cả có mặt</b> để đánh dấu nhanh cả lớp rồi sửa các em vắng.</li>
        <li>Bấm <b>Lưu điểm danh</b> để ghi lại.</li>
      </ol>
      <p class="help-tip">Có thể điểm danh bằng <b>Quét mã QR</b>: bấm nút Quét mã QR, cho phép camera rồi đưa mã trên thẻ của em vào khung. Quét nhầm em lớp khác, hệ thống sẽ báo không thuộc lớp bạn phụ trách. Nhớ bấm Lưu điểm danh sau khi quét.</p>`));
    out.push(helpSection("fa-star", "Nhập điểm (30 bài & 3 lần kiểm tra)", `
      <ol>
        <li>Mở mục <b>Điểm số</b>.</li>
        <li>Chọn <b>Chế độ xem</b>: "3 lần kiểm tra &amp; điểm TB" (nhập KT lần 1, 2, 3 và xem điểm trung bình) hoặc "30 bài học" (nhập Bài 1 đến Bài 30).</li>
        <li>Nhập điểm từ <b>0 đến 10</b> (có thể có số lẻ 0,5). Để trống nghĩa là chưa có điểm.</li>
        <li>Điểm trung bình chung được tính tự động từ các ô đã có điểm.</li>
        <li>Bấm <b>Lưu bảng điểm</b>. Phụ huynh sẽ thấy điểm của con sau khi bạn lưu.</li>
      </ol>
      <p class="help-tip">Chuyển qua lại giữa 2 chế độ xem không làm mất điểm đã nhập, nhưng vẫn phải bấm Lưu. Đăng xuất hoặc tải lại trang khi chưa Lưu sẽ mất điểm vừa nhập.</p>`));
    out.push(helpSection("fa-users", "Danh sách thiếu nhi & đánh giá cuối năm", `
      <ol>
        <li>Mở mục <b>Thiếu nhi</b>. Bấm vào <b>tên em</b> (chữ màu xanh) để xem chi tiết: chuyên cần, kết quả, điểm trung bình, 3 lần kiểm tra và 30 bài học.</li>
        <li>Ở cột <b>Đánh giá / trạng thái</b> chọn <b>Đang học</b>, <b>Lên lớp</b> hoặc <b>Ở lại lớp</b> cho từng em.</li>
        <li>Bấm <b>Lưu đánh giá</b> để ghi lại.</li>
        <li>Bấm <b>Mã QR</b> để xem hoặc tải mã QR của em.</li>
      </ol>`));
    out.push(helpSection("fa-address-card", "Thông tin của bạn hiển thị cho phụ huynh", `
      <ul>
        <li>Phụ huynh có con trong lớp bạn sẽ xem được ở mục <b>Giáo Lý Viên</b>: ảnh đại diện, họ tên, vai trò, ngày sinh và số điện thoại của bạn.</li>
        <li>Bạn tự đổi <b>ảnh đại diện</b> được. Còn <b>ngày sinh, số điện thoại, vai trò</b> do Admin cập nhật. Cần sửa hãy báo Admin.</li>
      </ul>`));
  }

  if (parent) {
    out.push(helpSection("fa-child-reaching", "Xem tình hình học của con", `
      <p>Mục <b>Con của tôi</b> hiển thị một thẻ cho mỗi con của bạn:</p>
      <ul>
        <li><b>Lớp, mã học sinh, ngày sinh</b> ở phía trên cùng.</li>
        <li><b>Kết quả</b>: Đang học, Lên lớp hoặc Ở lại lớp (do Giáo Lý Viên đánh giá cuối năm).</li>
        <li><b>ĐTB chung</b>: điểm trung bình của các bài học và các lần kiểm tra đã có điểm.</li>
        <li><b>Chuyên cần</b>: số buổi đi học đầy đủ, số buổi vắng (chia ra có phép và không phép) và tình trạng điểm danh <b>hôm nay</b>.</li>
        <li><b>3 lần kiểm tra</b> và <b>30 bài học</b>: mỗi ô là một điểm. Ô màu khác nhau theo mức điểm (từ 8 trở lên, từ 5 đến dưới 8, dưới 5). Dấu <b>-</b> nghĩa là chưa có điểm.</li>
      </ul>`));
    out.push(helpSection("fa-circle-info", "Không thấy con của mình?", `
      <p>Nếu mục Con của tôi báo "chưa liên kết với học sinh nào", tài khoản của bạn chưa được gắn mã học sinh. Hãy liên hệ Admin để được gắn.</p>
      <p>Nếu số liệu chưa cập nhật, hãy tải lại trang. Điểm danh và điểm số xuất hiện sau khi Giáo Lý Viên bấm Lưu.</p>`));
    out.push(helpSection("fa-person-chalkboard", "Xem thông tin Giáo Lý Viên", `
      <ol>
        <li>Mở mục <b>Giáo Lý Viên</b> ở thanh bên.</li>
        <li>Bạn sẽ thấy thẻ của các Giáo Lý Viên phụ trách lớp con bạn đang học: <b>ảnh đại diện, họ tên, vai trò, ngày sinh, số điện thoại</b>.</li>
        <li>Bấm vào số điện thoại để gọi nhanh (trên điện thoại).</li>
      </ol>
      <p class="help-tip">Mục này chỉ để xem. Thông tin do Admin quản lý, nếu có sai sót hãy báo Admin.</p>`));
  }

  // ---------- CHUNG ----------
  out.push(helpSection("fa-bullhorn", "Xem thông báo", `
    <ul>
      <li>Mở mục <b>Thông báo</b>. Số màu đỏ trên nút cho biết có bao nhiêu thông báo <b>chưa đọc</b>.</li>
      <li>Khi có thông báo mới, một khung nhỏ hiện lên, bấm vào để đọc ngay.</li>
      <li>Bấm <b>Đánh dấu đã đọc</b> khi đọc xong. Thông báo <b>Quan trọng</b> được tô nổi bật.</li>
      <li>Bấm <b>Làm mới</b> để tải thông báo mới nhất.</li>
    </ul>`));

  if (parent) {
    out.push(helpSection("fa-user-pen", "Đổi ảnh, họ tên, mật khẩu", `
      <ol>
        <li>Bấm vào <b>tên của bạn</b> ở góc trên bên phải.</li>
        <li><b>Đổi ảnh đại diện</b>: bấm <b>Đổi ảnh</b>, chọn ảnh, kéo và phóng to trong khung lưới cho vừa ý rồi bấm <b>Lưu ảnh</b>. Ảnh được lưu trên hệ thống nên đăng nhập ở thiết bị khác vẫn thấy.</li>
        <li>Có thể sửa <b>Họ tên</b> và <b>Mật khẩu mới</b> rồi bấm <b>Lưu thay đổi</b>. Đổi mật khẩu của Phụ Huynh không cần mã OTP.</li>
        <li><b>Tên đăng nhập không thể thay đổi</b>.</li>
      </ol>`));
  } else {
    out.push(helpSection("fa-user-pen", "Đổi ảnh, họ tên, email & mật khẩu", `
      <ol>
        <li>Bấm vào <b>tên của bạn</b> ở góc trên bên phải.</li>
        <li><b>Đổi ảnh đại diện</b>: bấm <b>Đổi ảnh</b>, chọn ảnh, <b>kéo ảnh</b> và dùng thanh trượt (hoặc 2 ngón tay) để phóng to trong khung lưới, bấm <b>Xoay</b> nếu ảnh bị nghiêng, rồi bấm <b>Lưu ảnh</b>. Ảnh được lưu trên hệ thống nên đăng nhập ở thiết bị khác vẫn thấy.</li>
        <li>Có thể sửa <b>Tên đăng nhập</b>, <b>Họ tên</b>, <b>Email nhận mã OTP</b> và <b>Mật khẩu mới</b>, rồi bấm <b>Lưu thay đổi</b>.</li>
        <li>Khi <b>đổi mật khẩu</b>, hệ thống gửi mã OTP tới email đang lưu trong hệ thống. Nhập mã đó để xác nhận.</li>
      </ol>
      <p class="help-tip">Ngày sinh, số điện thoại và vai trò do Admin cập nhật. Cần sửa hãy báo Admin.</p>`));
  }

  out.push(helpSection("fa-mobile-screen-button", "Thêm ứng dụng ra màn hình chính", `
    <ul>
      <li><b>Android (Chrome)</b>: bấm dấu <b>3 chấm</b> ở góc trên, chọn <b>Cài đặt ứng dụng</b> hoặc <b>Thêm vào màn hình chính</b>.</li>
      <li><b>iPhone (Safari)</b>: bấm nút <b>Chia sẻ</b> (hình vuông có mũi tên), chọn <b>Thêm vào MH chính</b>.</li>
      <li>Sau đó mở bằng biểu tượng trên màn hình chính, trang sẽ hiện toàn màn hình như một ứng dụng.</li>
    </ul>`));

  out.push(helpSection("fa-right-from-bracket", "Đăng xuất", `
    <ul>
      <li>Bấm nút <b>đăng xuất</b> ở góc trên bên phải, rồi xác nhận.</li>
      ${parent ? "" : "<li>Những thay đổi chưa bấm <b>Lưu</b> sẽ bị mất, hãy lưu trước khi đăng xuất.</li>"}
      <li>Dùng chung thiết bị với người khác thì nên đăng xuất sau khi dùng xong.</li>
    </ul>`));

  out.push(helpSection("fa-triangle-exclamation", "Gặp sự cố thường gặp", `
    <ul>
      <li><b>Không tải được dữ liệu</b>: kiểm tra Wi-Fi hoặc 4G rồi tải lại trang.</li>
      <li><b>Màn hình "Hệ thống đang bảo trì"</b>: Admin đang cập nhật, hãy đợi ít phút rồi bấm <b>Kiểm tra lại ngay</b>.</li>
      ${parent ? "" : "<li><b>Tài khoản bị khóa</b>: do nhập sai mật khẩu 3 lần, liên hệ Admin để được mở khóa.</li>"}
      <li><b>Quên mật khẩu hoặc cần sửa thông tin</b>: liên hệ Admin.</li>
    </ul>`));

  return out.join("");
}

function renderHelp() {
  const box = document.getElementById("help-content");
  if (!box) return;
  const role = getRoleNormalized();
  const titleEl = document.getElementById("help-title");
  const subEl = document.getElementById("help-subtitle");
  const meta = {
    admin: ["Hướng dẫn dành cho Admin", "Quản lý tài khoản, thiếu nhi, thông báo và hệ thống. Bấm vào từng mục để xem cách làm."],
    diemdanh: ["Hướng dẫn dành cho tài khoản Điểm Danh", "Bạn phụ trách điểm danh thiếu nhi mỗi buổi học. Bấm vào từng mục để xem cách làm."],
    giaolyvien: ["Hướng dẫn dành cho Giáo Lý Viên", "Điểm danh, nhập điểm và đánh giá cuối năm cho lớp của bạn. Bấm vào từng mục để xem cách làm."],
    phuhuynh: ["Hướng dẫn dành cho Phụ Huynh", "Theo dõi việc học giáo lý của con và liên lạc với Giáo Lý Viên. Bấm vào từng mục để xem cách làm."]
  }[role] || ["Hướng dẫn sử dụng", "Bấm vào từng mục bên dưới để xem cách làm."];
  if (titleEl) titleEl.textContent = meta[0];
  if (subEl) subEl.textContent = meta[1];
  const html = buildHelpContent(role);
  box.innerHTML = role === "admin" ? html : linkifyAdminContact(html); // Admin không cần link "liên hệ Admin"
}
