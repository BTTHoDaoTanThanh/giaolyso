// DÁN LINK WEB APP GOOGLE APPS SCRIPT CỦA EM VÀO ĐÂY:
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwRZPy6eCXkvp4wq-rZ1KdzLGfXmenUJ4W4vFke8-K2Zc0J-g3cnQKdCxIvr3PGH9YwdA/exec";

let currentUser = null;
let allStudentsData = [];
let attendanceDraft = {};
let scoresDraft = {};
let evaluationsDraft = {};
let qrScannerInstance = null;
let lastScannedCode = "";
let lastScanTime = 0;
let currentQrStudent = null;
let audioCtx = null;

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

function isApiConfigured() {
  return typeof SCRIPT_URL === "string" && SCRIPT_URL.startsWith("https://script.google.com/");
}

function getRoleNormalized() {
  return String(currentUser?.vaiTro || "").trim().toLowerCase();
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

document.addEventListener("DOMContentLoaded", () => {
  const today = getTodayStr();
  const attDateInput = document.getElementById("att-date");
  const todayLabel = document.getElementById("today-label");
  if (attDateInput) attDateInput.value = today;
  if (todayLabel) todayLabel.textContent = today.split("-").reverse().join("/");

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
    localStorage.removeItem("tanthanh_user");
    sessionStorage.removeItem("tanthanh_user");
    currentUser = null;
    document.getElementById("dashboard-screen").classList.add("hidden");
    document.getElementById("login-screen").classList.remove("hidden");
  });

  const saved = localStorage.getItem("tanthanh_user") || sessionStorage.getItem("tanthanh_user");
  if (saved) {
    try {
      currentUser = JSON.parse(saved);
      if (currentUser && currentUser.hoTen) {
        openDashboard(false);
      }
    } catch (_) {}
  }
});

// ================= ĐĂNG NHẬP =================
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value.trim();
  const remember = document.getElementById("remember-me").checked;
  const errEl = document.getElementById("login-error");
  const btn = document.getElementById("btn-login");

  errEl.textContent = "";

  if (!isApiConfigured()) {
    const lower = username.toLowerCase();
    let vaiTro = "Admin";
    if (lower.includes("ph")) vaiTro = "PhuHuynh";
    else if (lower.includes("dd") || lower.includes("diemdanh")) vaiTro = "DiemDanh";
    else if (lower.includes("glv")) vaiTro = "GiaoLyVien";

    currentUser = {
      username: username || "admin",
      hoTen: vaiTro === "PhuHuynh" ? "Phụ Huynh Mẫu" : (vaiTro === "DiemDanh" ? "Cán Bộ Điểm Danh" : "Quản Trị Viên"),
      vaiTro,
      lopPhuTrach: vaiTro === "GiaoLyVien" ? "LOP 1" : "All"
    };
    openDashboard(true);
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<span>Đang đăng nhập...</span>';

  try {
    const res = await fetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ action: "login", username, password })
    });
    const data = await res.json();

    if (data.status === "success" && data.user) {
      currentUser = data.user;
      if (remember) {
        localStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
      } else {
        sessionStorage.setItem("tanthanh_user", JSON.stringify(currentUser));
      }
      openDashboard(false);
    } else {
      errEl.textContent = data.message || "Tên đăng nhập hoặc mật khẩu không đúng!";
    }
  } catch (err) {
    errEl.textContent = "Không kết nối được Google Sheets. Kiểm tra lại link Web App hoặc quyền truy cập.";
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Đăng nhập</span> <i class="fa-solid fa-arrow-right"></i>';
  }
});

function openDashboard(isDemoWithoutApi = false) {
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("dashboard-screen").classList.remove("hidden");

  document.getElementById("display-name").textContent = currentUser.hoTen || "Người dùng";
  document.getElementById("display-role").textContent = currentUser.vaiTro || "Thành viên";

  const isParent = isParentUser();
  const isAttendanceOnly = isAttendanceOnlyUser();

  document.querySelectorAll(".staff-only").forEach(el => {
    if (el.classList.contains("nav-btn")) el.classList.toggle("hidden", isParent);
  });
  document.querySelectorAll(".parent-only").forEach(el => {
    if (el.classList.contains("nav-btn")) el.classList.toggle("hidden", !isParent);
  });

  const attSelect = document.getElementById("att-class-select");
  const scoreSelect = document.getElementById("score-class-select");
  const filterStudentSelect = document.getElementById("filter-student-class");
  const btnSaveScores = document.getElementById("btn-save-scores");
  const btnSaveEval = document.getElementById("btn-save-evaluations");

  attSelect.disabled = false;
  scoreSelect.disabled = false;
  if (filterStudentSelect) filterStudentSelect.disabled = false;

  const assignedClass = getAssignedClassForStaff();
  if (assignedClass) {
    attSelect.value = assignedClass;
    scoreSelect.value = assignedClass;
    attSelect.disabled = true;
    scoreSelect.disabled = true;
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

  document.getElementById("page-title").textContent = isParent
    ? "Danh Sách Học Sinh"
    : "Bảng Điều Khiển Giáo Lý";

  switchTab(isParent ? "parent-children" : "overview");

  if (!isDemoWithoutApi && isApiConfigured()) {
    loadDataByDate(getTodayStr());
  }
}

function switchTab(tabName) {
  if (tabName !== "attendance") {
    stopQrScanner();
  }
  if (isParentUser()) {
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
}

// ================= TẢI DỮ LIỆU =================
async function loadDataByDate(dateStr) {
  if (!isApiConfigured()) return;

  try {
    const res = await fetch(`${SCRIPT_URL}?action=getData&date=${encodeURIComponent(dateStr)}`);
    const data = await res.json();
    if (data.status !== "success") return;

    let studentsList = data.students || [];

    if (isParentUser()) {
      const allowedIds = String(currentUser.lopPhuTrach || "")
        .split(",")
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);

      studentsList = studentsList.filter(st =>
        allowedIds.includes(String(st.maHS || "").trim().toUpperCase())
      );
      allStudentsData = studentsList;
      renderParentChildrenView(studentsList);
      return;
    }

    allStudentsData = studentsList;

    if (dateStr === getTodayStr() && data.stats) {
      const totalParishStudents = data.stats.totalStudents ?? allStudentsData.length;
      const markedToday = allStudentsData.filter(s => String(s.trangThai || "").trim() !== "").length;

      document.getElementById("stat-students").textContent = totalParishStudents;
      document.getElementById("stat-classes").textContent = data.stats.activeClasses ?? 0;
      document.getElementById("stat-comat").textContent = data.stats.coMat ?? 0;
      document.getElementById("stat-vangmat").textContent = data.stats.vangMat ?? 0;

      const tongEl = document.getElementById("stat-tong");
      if (tongEl) {
        tongEl.textContent = `${markedToday}/${totalParishStudents}`;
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
  } catch (err) {
    console.error("Lỗi tải dữ liệu:", err);
  }
}

// ================= ĐIỂM DANH + VẮNG (PHÉP / KHÔNG PHÉP) + GIỜ PHÚT GIÂY =================
function renderAttendanceTable() {
  if (isParentUser()) return;
  const selectedClass = document.getElementById("att-class-select").value;
  const tbody = document.getElementById("attendance-table-body");
  const rows = allStudentsData.filter(s => s.lop === selectedClass);

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Lớp ${selectedClass} chưa có học sinh.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(st => {
    const key = `${st.lop}_${st.maHS}`;
    const cur = attendanceDraft[key] || { trangThai: "", gioDiemDanh: "", ghiChu: "" };
    const absentActive = isAbsentStatus(cur.trangThai);

    return `
      <tr>
        <td><strong>${st.maHS}</strong></td>
        <td>
          <span style="color:#64748b;font-size:12px;">${st.tenThanh}</span><br/>
          <strong>${st.hoTen}</strong>
        </td>
        <td>
          <div class="status-group">
            <button type="button" class="st-btn ${cur.trangThai === "CoMat" ? "active-present" : ""}" onclick="selectStatus('${key}','CoMat')">✅ Có mặt</button>
            <button type="button" class="st-btn ${absentActive ? "active-absent" : ""}" onclick="selectStatus('${key}','VangPhep')">❌ Vắng</button>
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
}

function updateNote(key, note) {
  if (!attendanceDraft[key]) attendanceDraft[key] = { trangThai: "", gioDiemDanh: "", ghiChu: "" };
  attendanceDraft[key].ghiChu = note;
}

function markAllPresent() {
  const selectedClass = document.getElementById("att-class-select").value;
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
  const date = document.getElementById("att-date").value;
  const assignedClass = getAssignedClassForStaff();
  const lop = assignedClass || document.getElementById("att-class-select").value;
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

  btn.disabled = true;
  btn.innerHTML = '<span>Đang lưu...</span>';

  try {
    const res = await fetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveBulkAttendance",
        date,
        lop,
        records,
        username: currentUser.username || "",
        nguoiDiemDanh: currentUser.hoTen
      })
    });
    const data = await res.json();
    if (data.status === "success") {
      alert(`✅ Đã lưu điểm danh lớp ${lop} ngày ${date.split("-").reverse().join("/")}`);
      loadDataByDate(date);
    } else {
      alert(data.message || "Lưu điểm danh thất bại.");
    }
  } catch (err) {
    alert("Lỗi kết nối khi lưu điểm danh.");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu điểm danh';
  }
}

// ================= QUÉT MÃ QR & TẠO MÃ QR HỌC SINH =================
async function toggleQrScanner() {
  unlockScanAudio();
  const box = document.getElementById("qr-scanner-box");
  if (!box.classList.contains("hidden")) {
    await stopQrScanner();
    return;
  }

  if (typeof Html5Qrcode === "undefined") {
    alert("Thư viện quét QR chưa tải được. Kiểm tra kết nối mạng.");
    return;
  }

  box.classList.remove("hidden");
  document.getElementById("qr-scan-status").textContent = "Đang bật camera...";

  try {
    qrScannerInstance = new Html5Qrcode("qr-reader");
    await qrScannerInstance.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (decodedText) => handleQrDecoded(decodedText),
      () => {}
    );
    document.getElementById("qr-scan-status").textContent = "Sẵn sàng quét: đưa mã QR của học sinh vào khung.";
  } catch (err) {
    document.getElementById("qr-scan-status").textContent = "Không mở được camera. Hãy cấp quyền camera cho trình duyệt.";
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
    statusEl.textContent = `Không tìm thấy học sinh cho mã QR: ${clean}`;
    return;
  }

  const assignedClass = getAssignedClassForStaff();
  if (assignedClass && String(student.lop || "").trim().toUpperCase() !== assignedClass) {
    playScanBeep(false);
    statusEl.textContent = `⛔ Học sinh ${student.hoTen} thuộc lớp ${student.lop}, không thuộc lớp ${assignedClass} bạn phụ trách!`;
    return;
  }

  playScanBeep(true);

  const attSelect = document.getElementById("att-class-select");
  if (!attSelect.disabled && attSelect.value !== student.lop) {
    attSelect.value = student.lop;
  }

  const scanTime = getNowTimeHMS();
  const key = `${student.lop}_${student.maHS}`;
  if (!attendanceDraft[key]) attendanceDraft[key] = { trangThai: "", gioDiemDanh: "", ghiChu: "" };
  attendanceDraft[key].trangThai = "CoMat";
  attendanceDraft[key].gioDiemDanh = scanTime;

  renderAttendanceTable();
  statusEl.textContent = `✅ Đã điểm danh Có mặt: ${student.tenThanh ? student.tenThanh + " " : ""}${student.hoTen} (${student.maHS}) lúc ${scanTime}`;
}

function openStudentQrModal(lop, maHS) {
  const st = allStudentsData.find(s => s.lop === lop && s.maHS === maHS);
  if (!st) return;

  currentQrStudent = st;
  document.getElementById("qr-modal-class").textContent = st.lop;
  document.getElementById("qr-modal-name").textContent = `${st.tenThanh ? st.tenThanh + " " : ""}${st.hoTen}`;
  document.getElementById("qr-modal-id").textContent = `Mã HS: ${st.maHS}`;

  const qrBox = document.getElementById("qr-canvas-box");
  qrBox.innerHTML = "";
  new QRCode(qrBox, {
    text: `${st.lop}|${st.maHS}`,
    width: 190,
    height: 190,
    correctLevel: QRCode.CorrectLevel.M
  });

  document.getElementById("qr-modal").classList.remove("hidden");
}

function closeQrModal(e) {
  if (e && e.target !== document.getElementById("qr-modal")) return;
  document.getElementById("qr-modal").classList.add("hidden");
}

function downloadCurrentQr() {
  if (!currentQrStudent) return;
  const box = document.getElementById("qr-canvas-box");
  const img = box.querySelector("img");
  const canvas = box.querySelector("canvas");
  const dataUrl = img ? img.src : (canvas ? canvas.toDataURL("image/png") : "");
  if (!dataUrl) return;

  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `QR_${currentQrStudent.lop}_${currentQrStudent.maHS}.png`;
  a.click();
}

// ================= ĐIỂM SỐ (30 BÀI + 3 KIỂM TRA) =================
function calcAverage(lessons, tests) {
  const nums = [...(lessons || []), ...(tests || [])]
    .map(Number)
    .filter(n => !Number.isNaN(n) && n !== "");
  if (nums.length === 0) return "-";
  return (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1);
}

function renderScoresTable() {
  if (isParentUser()) return;
  const selectedClass = document.getElementById("score-class-select").value;
  const viewMode = document.getElementById("score-view-mode").value;
  const thead = document.getElementById("scores-thead");
  const tbody = document.getElementById("scores-tbody");
  const rows = allStudentsData.filter(s => s.lop === selectedClass);
  const readOnlyAttr = isAttendanceOnlyUser() ? "disabled" : "";

  if (viewMode === "tests") {
    thead.innerHTML = `
      <tr>
        <th>Mã HS</th>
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
      const lessonNums = d.lessons.map(Number).filter(n => !Number.isNaN(n) && n !== "");
      const avgL = lessonNums.length ? (lessonNums.reduce((a, b) => a + b, 0) / lessonNums.length).toFixed(1) : "-";
      const avgAll = calcAverage(d.lessons, d.tests);

      return `
        <tr>
          <td><strong>${st.maHS}</strong></td>
          <td><span style="color:#64748b;font-size:12px;">${st.tenThanh}</span><br/><strong>${st.hoTen}</strong></td>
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

function updateTestScore(key, idx, val) {
  if (isAttendanceOnlyUser()) return;
  scoresDraft[key].tests[idx] = val === "" ? "" : Number(val);
  renderScoresTable();
}

function updateLessonScore(key, idx, val) {
  if (isAttendanceOnlyUser()) return;
  scoresDraft[key].lessons[idx] = val === "" ? "" : Number(val);
}

async function saveScores() {
  if (isParentUser() || !isApiConfigured()) return;
  if (isAttendanceOnlyUser()) {
    alert("⛔ Tài khoản vai trò DiemDanh chỉ được điểm danh, không có quyền thay đổi điểm số!");
    return;
  }

  const assignedClass = getAssignedClassForStaff();
  const lop = assignedClass || document.getElementById("score-class-select").value;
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

  btn.disabled = true;
  btn.innerHTML = '<span>Đang lưu...</span>';

  try {
    const res = await fetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveScores",
        lop,
        scores,
        username: currentUser.username || ""
      })
    });
    const data = await res.json();
    if (data.status === "success") {
      alert(`✅ Đã lưu điểm cho ${lop}`);
      loadDataByDate(document.getElementById("att-date").value);
    } else {
      alert(data.message || "Lưu điểm thất bại.");
    }
  } catch (err) {
    alert("Lỗi kết nối khi lưu bảng điểm.");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu bảng điểm';
  }
}

// ================= DANH SÁCH THIẾU NHI & ĐÁNH GIÁ CUỐI NĂM =================
function renderAllStudentsTable(filterClass) {
  if (isParentUser()) return;
  const tbody = document.getElementById("all-students-body");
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
        <td>${st.tenThanh}</td>
        <td>${nameCellHtml}</td>
        <td>${st.ngaySinh}</td>
        <td>${st.phuHuynh}</td>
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

  btn.disabled = true;
  btn.innerHTML = '<span>Đang lưu...</span>';

  try {
    const res = await fetch(SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({
        action: "saveEvaluations",
        items,
        username: currentUser.username || ""
      })
    });
    const data = await res.json();
    if (data.status === "success") {
      alert("✅ Đã lưu đánh giá cuối năm thành công!");
      loadDataByDate(document.getElementById("att-date").value);
    } else {
      alert(data.message || "Lưu đánh giá thất bại.");
    }
  } catch (err) {
    alert("Lỗi kết nối khi lưu đánh giá.");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu đánh giá';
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

  const logsHtml = (sum.logs || [])
    .filter(item => item.trangThai !== "DiMuon")
    .slice(-5)
    .reverse()
    .map(item => `
      <div class="log-item">
        <strong>${item.date}</strong>
        ${item.gioDiemDanh ? `<span class="time-badge">${item.gioDiemDanh}</span>` : ""}
        ${statusPill(item.trangThai)}
        ${item.ghiChu ? `<span style="color:#64748b;">(${item.ghiChu})</span>` : ""}
      </div>
    `).join("");

  const lessonsHtml = lessons.map((v, i) => `
    <div class="lesson-cell"><span>B${i + 1}</span><strong>${v === "" ? "-" : v}</strong></div>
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
      ${logsHtml ? `<div class="logs-box">${logsHtml}</div>` : ""}

      <div class="sec-label">3 Lần Kiểm tra</div>
      <div class="tests-grid">
        <div class="test-cell"><span>KT 1</span><strong>${tests[0] === "" ? "-" : tests[0]}</strong></div>
        <div class="test-cell"><span>KT 2</span><strong>${tests[1] === "" ? "-" : tests[1]}</strong></div>
        <div class="test-cell"><span>KT 3</span><strong>${tests[2] === "" ? "-" : tests[2]}</strong></div>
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
  if (st === "VangPhep") return '<span class="pill bad">❌ Vắng có phép</span>';
  if (st === "VangKhongPhep") return '<span class="pill bad">❌ Vắng không phép</span>';
  if (st === "VangMat") return '<span class="pill bad">❌ Vắng mặt</span>';
  return '<span class="pill none">Chưa điểm danh</span>';
}

function evaluationPill(code) {
  if (code === "LenLop") return '<span class="pill ok">🎓 Lên lớp</span>';
  if (code === "OLai") return '<span class="pill bad">📌 Ở lại lớp</span>';
  return '<span class="pill none">📚 Đang học</span>';
}

function renderParentChildrenView(list) {
  const box = document.getElementById("parent-children-container");
  if (!list || list.length === 0) {
    box.innerHTML = '<div class="panel-card empty-cell">Tài khoản chưa liên kết với học sinh nào.</div>';
    return;
  }

  box.innerHTML = list.map(child => {
    const sum = child.attendanceSummary || { coMat: 0, vangMat: 0, logs: [] };
    const counts = getAttendanceCounts(sum);
    const lessons = Array.isArray(child.lessons) ? child.lessons : new Array(30).fill("");
    const tests = Array.isArray(child.tests) ? child.tests : ["", "", ""];
    const avgAll = calcAverage(lessons, tests);

    const logsHtml = (sum.logs || [])
      .filter(item => item.trangThai !== "DiMuon")
      .slice(-5)
      .reverse()
      .map(item => `
        <div class="log-item">
          <strong>${item.date}</strong>
          ${item.gioDiemDanh ? `<span class="time-badge">${item.gioDiemDanh}</span>` : ""}
          ${statusPill(item.trangThai)}
          ${item.ghiChu ? `<span style="color:#64748b;">(${item.ghiChu})</span>` : ""}
        </div>
      `).join("");

    const lessonsHtml = lessons.map((v, i) => `
      <div class="lesson-cell"><span>B${i + 1}</span><strong>${v === "" ? "-" : v}</strong></div>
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
        ${logsHtml ? `<div class="logs-box">${logsHtml}</div>` : ""}

        <div class="sec-label">3 Lần Kiểm tra</div>
        <div class="tests-grid">
          <div class="test-cell"><span>KT 1</span><strong>${tests[0] === "" ? "-" : tests[0]}</strong></div>
          <div class="test-cell"><span>KT 2</span><strong>${tests[1] === "" ? "-" : tests[1]}</strong></div>
          <div class="test-cell"><span>KT 3</span><strong>${tests[2] === "" ? "-" : tests[2]}</strong></div>
        </div>

        <div class="sec-label">30 Bài học</div>
        <div class="lessons-grid">${lessonsHtml}</div>
      </div>
    `;
  }).join("");
}
