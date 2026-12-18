// ================= CẤU HÌNH BACKEND THẬT =================
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzqg8QJzpoZxG7K4XspZe6k1hPy02ExlzFpdJVuJxVLccW9lWjSRIOb8w2i0S1wTvye5Q/exec";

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
  toast.innerHTML = `<i class="fa-solid ${iconMap[type] || iconMap.info}"></i><span>${message}</span>`;
  root.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("out");
    setTimeout(() => toast.remove(), 350);
  }, 3000);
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

function animateNumber(target, endVal, duration = 800, formatter = null) {
  const el = typeof target === "string" ? document.getElementById(target) : target;
  if (!el) return;
  const num = Number(endVal) || 0;
  el.textContent = formatter ? formatter(num) : String(num);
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
    pctEl.textContent = `${Math.round(ratio * 100)}%`;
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
  try {
    return localStorage.getItem(avatarStorageKey()) || currentUser?.avatar || "";
  } catch (_) {
    return currentUser?.avatar || "";
  }
}

function applyAvatar(dataUrl) {
  const img = document.getElementById("avatar-img");
  const icon = document.getElementById("avatar-icon");
  const prev = document.getElementById("avatar-preview-img");
  const removeBtn = document.getElementById("btn-remove-avatar");
  const has = !!dataUrl;

  if (img) {
    if (has) img.src = dataUrl; else img.removeAttribute("src");
    img.classList.toggle("hidden", !has);
  }
  if (icon) icon.classList.toggle("hidden", has);
  if (prev) {
    if (has) prev.src = dataUrl; else prev.removeAttribute("src");
    prev.classList.toggle("hidden", !has);
  }
  if (removeBtn) removeBtn.classList.toggle("hidden", !has);
}

function setupAvatar() {
  const btn = document.getElementById("avatar-btn");
  const badge = document.getElementById("avatar-badge");
  if (!btn) return;
  const editable = canEditAvatar();
  btn.classList.toggle("editable", editable);
  btn.title = editable ? "Đổi ảnh đại diện" : "";
  btn.tabIndex = editable ? 0 : -1;
  if (badge) badge.classList.toggle("hidden", !editable);
  applyAvatar(editable ? getSavedAvatar() : "");
}

function openAvatarModal() {
  if (!canEditAvatar()) return;
  document.getElementById("avatar-modal")?.classList.remove("hidden");
}

function closeAvatarModal(e) {
  const modal = document.getElementById("avatar-modal");
  if (!modal) return;
  if (e && e.target !== modal) return;
  modal.classList.add("hidden");
}

function pickAvatarFile() {
  document.getElementById("avatar-input")?.click();
}

function resizeImageToDataUrl(file, size = 256) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Không đọc được ảnh"));
    };
    img.src = url;
  });
}

async function handleAvatarFile(file) {
  if (!file || !canEditAvatar()) return;
  if (!file.type.startsWith("image/")) {
    notify("⛔ Vui lòng chọn một tệp ảnh (JPG, PNG, WebP...).");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    notify("⛔ Ảnh lớn hơn 10MB. Hãy chọn ảnh nhỏ hơn.");
    return;
  }
  try {
    const dataUrl = await resizeImageToDataUrl(file);
    localStorage.setItem(avatarStorageKey(), dataUrl);
    applyAvatar(dataUrl);
    notify("Đã cập nhật ảnh đại diện!");
    closeAvatarModal();
  } catch (_) {
    notify("⛔ Không lưu được ảnh. Thử một ảnh khác hoặc kiểm tra trình duyệt có chặn lưu dữ liệu không.");
  }
}

function removeAvatar() {
  try { localStorage.removeItem(avatarStorageKey()); } catch (_) {}
  applyAvatar("");
  notify("Đã gỡ ảnh đại diện.");
  closeAvatarModal();
}

document.getElementById("avatar-btn")?.addEventListener("click", openAvatarModal);
document.getElementById("avatar-input")?.addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  handleAvatarFile(file);
});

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

  document.getElementById("btn-logout")?.addEventListener("click", () => {
    stopQrScanner();
    closeStudentDetailModal();
    document.getElementById("notice-composer")?.classList.add("hidden");
    try {
      localStorage.removeItem("tanthanh_user");
      sessionStorage.removeItem("tanthanh_user");
    } catch (_) {}
    currentUser = null;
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
  });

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
      if (errEl) errEl.textContent = data.message || "Tên đăng nhập hoặc mật khẩu không đúng!";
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

  applyMaintenanceState();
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
    pageTitle.textContent = isParent ? "Danh sách học sinh" : "Bảng điều khiển giáo lý";
  }

  switchTab(isParent ? "parent-children" : "overview");
  loadDataByDate(getTodayStr());
}

function switchTab(tabName) {
  if (tabName !== "attendance") {
    stopQrScanner();
  }
  if (isParentUser() && tabName !== "notices") {
    tabName = "parent-children";
  }

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
  });

  document.querySelectorAll(".tab-panel").forEach(panel => {
    panel.classList.add("hidden");
    panel.classList.remove("anim-tab");
  });

  const activePanel = document.getElementById(`tab-${tabName}`);
  if (activePanel) {
    activePanel.classList.remove("hidden");
    void activePanel.offsetWidth;
    activePanel.classList.add("anim-tab");
  }

  const titles = {
    overview: "Bảng điều khiển giáo lý",
    attendance: "Điểm danh",
    scores: "Bảng điểm",
    students: "Danh sách thiếu nhi",
    "parent-children": "Danh sách học sinh",
    notices: "Thông báo"
  };
  const titleEl = document.getElementById("page-title");
  if (titleEl && titles[tabName] && titleEl.textContent !== titles[tabName]) {
    titleEl.textContent = titles[tabName];
    titleEl.classList.remove("swap");
    void titleEl.offsetWidth;
    titleEl.classList.add("swap");
  }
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

      animateNumber("stat-students", totalParishStudents, 1200);
      animateNumber("stat-classes", data.stats.activeClasses ?? 0, 1000);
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
          <p>${escapeHtml(n.noiDung || "").replace(/\n/g, "<br/>")}</p>
          <div class="notice-footer">
            <span><i class="fa-regular fa-user"></i> ${escapeHtml(n.nguoiDang || "Ban Giáo Lý")}</span>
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
  const noiDung = contentInput?.value.trim() || "";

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
      if (contentInput) contentInput.value = "";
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
      text: `${st.lop}|${st.maHS}`,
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
        <th>Tên Thánh &amp; Họ Tên</th>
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
    thead.innerHTML = `<tr><th>Mã HS</th><th>Tên Thánh &amp; Họ Tên</th>${cols}</tr>`;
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
    tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">Chưa có dữ liệu thiếu nhi.</td></tr>`;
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
        <td>${st.tenThanh || ""}</td>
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
    msgEl.textContent = maintenanceState.message || DEFAULT_MAINTENANCE_MESSAGE;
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
  if (msgInput && document.activeElement !== msgInput && !msgInput.value) {
    msgInput.value = maintenanceState.message || DEFAULT_MAINTENANCE_MESSAGE;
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
    (document.getElementById("maintenance-custom-message")?.value || "").trim() ||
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
  const typedMsg = (msgInput?.value || "").trim();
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
  const typedMsg = (msgInput?.value || "").trim();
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
  return ["admin", "diemdanh", "giaolyvien", "giáo lý viên", "điểm danh"].includes(getRoleNormalized())
    || role === "admin" || role === "diemdanh" || role === "giaolyvien";
}

function syncAccountNameTrigger() {
  const nameEl = document.getElementById("display-name");
  if (!nameEl) return;
  const allowed = canEditAccountProfile();
  nameEl.classList.toggle("profile-name-editable", allowed);
  nameEl.title = allowed ? "Bấm để đổi Email (tên đăng nhập), Họ tên, Mật khẩu, Email nhận OTP" : "";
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

async function handleUpdateAccountProfile(e) {
  e.preventDefault();
  if (!canEditAccountProfile() || !isApiConfigured()) {
    notify("⛔ Bạn không có quyền thực hiện thao tác này.");
    return;
  }

  const emailLogin = (document.getElementById("acc-email")?.value || "").trim();
  const hoTen = (document.getElementById("acc-hoten")?.value || "").trim();
  const otpEmail = (document.getElementById("acc-otp-email")?.value || "").trim();
  const matKhau = (document.getElementById("acc-matkhau")?.value || "").trim();
  const btn = document.getElementById("btn-save-account");

  if (!emailLogin || !hoTen || !otpEmail) {
    notify("⛔ Vui lòng nhập đầy đủ Email (tên đăng nhập), Họ tên và Email nhận mã OTP.");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Đang lưu...</span>';
  }

  try {
    const data = await postApi({
      action: "updateAccountProfile",
      username: currentUser.username || "",
      newUsername: emailLogin,
      hoTen,
      email: otpEmail,
      otpEmail,
      matKhau
    });

    if (data.status === "success" && data.user) {
      currentUser = {
        ...currentUser,
        ...data.user,
        matKhau: matKhau || currentUser.matKhau || ""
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
      notify("Đã cập nhật thông tin tài khoản thành công!");
    } else {
      notify(data.message || "Cập nhật tài khoản thất bại.");
    }
  } catch (_) {
    notify("Lỗi kết nối khi cập nhật tài khoản.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu thay đổi';
    }
  }
}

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
