// 아미뷰티 프로급 클라우드 CRM v2.9 핵심 로직
(function () {
  const APP_VERSION = "2.9";
  const STORE_KEY = "ami_cloud_crm_v2";
  const LEGACY_STORE_KEY = "ami_cloud_crm_v1";
  const AUTH_KEY = "ami_crm_auth_v2";
  const ICLOUD_API_BASE = "https://teammaster0824--amibeauty-icloud-bridge-web.us-east.modal.run";

  let state = loadState();
  let icloudEvents = [];
  let icloudMeta = { updatedAt: "", count: 0, error: "" };
  let weekOffset = 0;
  let hideCalendarSales = localStorage.getItem("ami_hide_cal_sales") === "1";
  let selectedCustId = null;
  let lastCloudLoadAt = 0;
  let memoAutoTimer = null;
  let versionTimerStarted = false;

  // 고객 목록 필터 · 페이징 상태 (1,153명+ 대응)
  let custFilter = "all"; // all | member | vip | recent
  let custPageSize = 30;
  let selectedVisitDate = "ALL";

  // 매출 정산판 조회 기간 상태 (v2.7)
  let salesPreset = "month"; // today | yesterday | week | month | prev_month | all | custom
  let salesStartDate = "";
  let salesEndDate = "";

  // 예약 추가/수정 겸용 상태
  let editingBookingUid = null;
  let editingBookingHref = "";

  // 메뉴판 불러오기 상태
  let menuPickerOpen = false;
  let activeMenuCat = window.AMI_MENU_CATEGORIES[0].key;
  let selectedMenuItem = window.AMI_MENU_CATEGORIES[0].items[1];
  let selectedSessionType = "p3";

  // 전후 비교 사진 선택 상태
  let pickedBeforeId = null;
  let pickedAfterId = null;

  // 사진 확대 뷰어 상태
  let photoViewerList = [];
  let photoViewerIdx = 0;
  let photoZoomed = false;

  let guestMode = false;

  // ================= 날짜 유틸 (로컬 KST 기준) =================
  function formatLocalDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function todayISO(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return formatLocalDate(d);
  }

  function parseLocalISO(iso) {
    const [y, m, d] = (iso || todayISO(0)).split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cleanMethodName(m) {
    if (!m) return "카드";
    return String(m).replace(/\(NPC-1000\)/gi, "").trim() || "카드";
  }

  function parseMoney(val) {
    const cleaned = String(val == null ? "" : val).replace(/[^0-9-]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }

  function formatMoney(num) {
    const n = Number(num || 0);
    return (Number.isFinite(n) ? n : 0).toLocaleString("ko-KR");
  }

  window.formatMoneyInput = function (el) {
    if (!el) return;
    const raw = String(el.value || "");
    if (!raw.trim()) return;
    const isNeg = raw.trim().startsWith("-");
    const digits = raw.replace(/[^0-9]/g, "");
    if (!digits) {
      el.value = isNeg ? "-" : "";
      return;
    }
    el.value = (isNeg ? "-" : "") + Number(digits).toLocaleString("ko-KR");
  };

  // ================= 순수 JS SHA-256 & iCloud 복호화 =================
  function sha256Bytes(msgBytes) {
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);
    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const len = msgBytes.length;
    const bitLen = len * 8;
    const paddedLen = Math.ceil((len + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(msgBytes);
    padded[len] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    const W = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < paddedLen; i += 64) {
      for (let t = 0; t < 16; t++) W[t] = dv.getUint32(i + t * 4, false);
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
        const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const outDv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) outDv.setUint32(i * 4, H[i], false);
    return out;
  }

  function decryptICloudPayload(payloadB64, pin) {
    const binStr = atob(payloadB64);
    const cipherBytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) cipherBytes[i] = binStr.charCodeAt(i);
    const enc = new TextEncoder();
    const plainBytes = new Uint8Array(cipherBytes.length);
    let idx = 0;
    for (let offset = 0; offset < cipherBytes.length; offset += 32) {
      const keyBlock = sha256Bytes(enc.encode(`${pin}:${idx}`));
      const blockLen = Math.min(32, cipherBytes.length - offset);
      for (let j = 0; j < blockLen; j++) {
        plainBytes[offset + j] = cipherBytes[offset + j] ^ keyBlock[j];
      }
      idx += 1;
    }
    return JSON.parse(new TextDecoder("utf-8").decode(plainBytes));
  }

  window.syncICloudEvents = async function (showToast) {
    const badge = document.getElementById("icloudSyncBadge");
    if (badge) badge.textContent = "iCloud 직장 캘린더 실시간 연결 중...";
    try {
      const apiUrl = `${ICLOUD_API_BASE}/events?pin=${encodeURIComponent(state.pin || "7972")}&t=${Date.now()}`;
      const res = await fetch(apiUrl, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const doc = await res.json();
      if (!doc.ok || !Array.isArray(doc.events)) throw new Error("응답 형식 오류");
      icloudEvents = doc.events;
      icloudMeta = { updatedAt: doc.updatedAt || "", count: icloudEvents.length, error: "" };
      if (badge) {
        badge.textContent = `iCloud 직장 캘린더 양방향 연동됨 · 실시간 ${icloudMeta.updatedAt} (총 ${icloudMeta.count}건)`;
      }
      renderCalendar();
      if (showToast) alert(`iCloud 직장 캘린더 실시간 일정 ${icloudMeta.count}건을 불러왔습니다.`);
      return;
    } catch (apiErr) {
      console.warn("실시간 브릿지 연결 실패, 암호화 백업으로 폴백합니다:", apiErr);
    }

    try {
      const res = await fetch("icloud-events.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const doc = await res.json();
      const events = decryptICloudPayload(doc.payload, "7972");
      icloudEvents = Array.isArray(events) ? events : [];
      icloudMeta = { updatedAt: doc.updatedAt || "", count: icloudEvents.length, error: "" };
      if (badge) {
        badge.textContent = `iCloud 직장 캘린더 백업 연동 · ${icloudMeta.updatedAt} (총 ${icloudMeta.count}건)`;
      }
      renderCalendar();
      if (showToast) alert(`iCloud 직장 캘린더 일정 ${icloudMeta.count}건을 불러왔습니다.`);
    } catch (err) {
      console.warn("iCloud 캘린더 로드 실패:", err);
      icloudMeta.error = err.message || "로드 실패";
      if (badge) {
        badge.textContent = `iCloud 연동 대기 (${icloudMeta.error}) · 로컬 예약만 표시`;
      }
      renderCalendar();
    }
  };

  // ================= 상태 저장 & 정규화 (팅커뷰 전체 항목 수용) =================
  function recalcLastVisitDate(c) {
    const dates = (c.visits || []).map((v) => v.date).filter(Boolean).sort((a, b) => b.localeCompare(a));
    c.last_visit_date = dates[0] || "";
    return c.last_visit_date;
  }

  function calcRealBreakdown(v) {
    const m = cleanMethodName(v.method);
    const amt = Number(v.amount || 0);
    if (m === "회원권 차감" || m === "선불액 차감" || m === "포인트 차감" || m === "전액할인") {
      return { card: 0, cash: 0, transfer: 0, naverPay: 0, unpaid: 0, realTotal: 0 };
    }
    if (m === "미수금") {
      const unp = Number(v.unpaidAmount || 0) || amt;
      return { card: 0, cash: 0, transfer: 0, naverPay: 0, unpaid: unp, realTotal: unp };
    }
    if (m === "카드+현금" || m === "복합결제") {
      const card = Number(v.cardAmount || 0);
      const cash = Number(v.cashAmount || 0);
      const transfer = Number(v.transferAmount || 0);
      const naverPay = Number(v.naverPayAmount || 0);
      const unpaid = Number(v.unpaidAmount || 0);
      const sum = card + cash + transfer + naverPay + unpaid;
      if (card !== 0 || cash !== 0 || transfer !== 0 || naverPay !== 0 || unpaid !== 0) return { card, cash, transfer, naverPay, unpaid, realTotal: sum };
      return { card: amt, cash: 0, transfer: 0, naverPay: 0, unpaid: 0, realTotal: amt };
    }
    if (m === "현금") return { card: 0, cash: amt, transfer: 0, naverPay: 0, unpaid: 0, realTotal: amt };
    if (m === "계좌이체") return { card: 0, cash: 0, transfer: amt, naverPay: 0, unpaid: 0, realTotal: amt };
    if (m === "네이버페이") return { card: 0, cash: 0, transfer: 0, naverPay: amt, unpaid: 0, realTotal: amt };
    return { card: amt, cash: 0, transfer: 0, naverPay: 0, unpaid: 0, realTotal: amt };
  }

  function formatMethodDetail(v) {
    const m = cleanMethodName(v.method);
    if (m === "카드+현금" || m === "복합결제") {
      const parts = [];
      if (Number(v.cardAmount || 0) !== 0) parts.push(`카드 ${Number(v.cardAmount).toLocaleString()}`);
      if (Number(v.cashAmount || 0) !== 0) parts.push(`현금 ${Number(v.cashAmount).toLocaleString()}`);
      if (Number(v.transferAmount || 0) !== 0) parts.push(`이체 ${Number(v.transferAmount).toLocaleString()}`);
      if (Number(v.naverPayAmount || 0) !== 0) parts.push(`네페 ${Number(v.naverPayAmount).toLocaleString()}`);
      if (Number(v.unpaidAmount || 0) !== 0) parts.push(`미수 ${Number(v.unpaidAmount).toLocaleString()}`);
      if (parts.length) return parts.join(" + ");
    }
    return escapeHtml(m || "카드");
  }

  function normalizeCustomer(c) {
    const visits = (Array.isArray(c.visits) ? c.visits : []).map((v) => ({
      ...v,
      method: cleanMethodName(v.method),
      cardAmount: Number(v.cardAmount || 0),
      cashAmount: Number(v.cashAmount || 0),
      transferAmount: Number(v.transferAmount || 0),
      naverPayAmount: Number(v.naverPayAmount || 0),
      unpaidAmount: Number(v.unpaidAmount || 0),
      deductAmount: Number(v.deductAmount || 0),
      packageId: v.packageId || null,
      packageUsedDelta: Number(v.packageUsedDelta || 0),
      isPrepaidCharge: Boolean(v.isPrepaidCharge),
      isRefund: Boolean(v.isRefund)
    }));
    const packages = (Array.isArray(c.packages) ? c.packages : []).map((p) => ({
      ...p,
      method: cleanMethodName(p.method),
      used_dates: Array.isArray(p.used_dates) ? p.used_dates : []
    }));
    return {
      id: c.id || Date.now() + Math.floor(Math.random() * 1000),
      thinkofyou_id: c.thinkofyou_id || "",
      name: c.name || "이름없음",
      phone: c.phone || "",
      birth: c.birth || "",
      job: c.job || "",
      address: c.address || "",
      gender: c.gender || "",
      staff: c.staff || "조서윤 대표원장",
      grade: c.grade || "기본등급",
      tags: Array.isArray(c.tags) ? c.tags : [],
      visit_path: c.visit_path || "",
      skin_type: c.skin_type || [],
      skin_concern: c.skin_concern || [],
      body_concern: c.body_concern || [],
      body_goal: c.body_goal || [],
      photo_consent: Boolean(c.photo_consent),
      memo: c.memo || "",
      prepaid: Number(c.prepaid || 0),
      prepaid_history: Array.isArray(c.prepaid_history) ? c.prepaid_history : [],
      points: Number(c.points || 0),
      unpaid: Number(c.unpaid || 0),
      last_visit_date: c.last_visit_date || "",
      diagrams: c.diagrams || {},
      signature: c.signature || "",
      packages,
      visits,
      photos: Array.isArray(c.photos) ? c.photos : [],
      ba_cards: Array.isArray(c.ba_cards) ? c.ba_cards : []
    };
  }

  function loadState() {
    try {
      const rawV2 = localStorage.getItem(STORE_KEY);
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        parsed.customers = (parsed.customers || []).map(normalizeCustomer);
        parsed.bookings = Array.isArray(parsed.bookings) ? parsed.bookings : [];
        parsed.portfolio = Array.isArray(parsed.portfolio) ? parsed.portfolio : [];
        return parsed;
      }
      const rawV1 = localStorage.getItem(LEGACY_STORE_KEY);
      if (rawV1) {
        const old = JSON.parse(rawV1);
        return {
          pin: old.pin || "7972",
          bookings: [],
          portfolio: [],
          customers: (old.customers || []).map(normalizeCustomer)
        };
      }
    } catch (e) {
      console.warn("저장된 CRM 데이터 파싱 실패로 기본 상태로 복구합니다:", e);
      localStorage.removeItem(STORE_KEY);
    }
    return {
      pin: "7972",
      bookings: [],
      portfolio: [],
      customers: []
    };
  }

  let cloudSyncTimer = null;
  function setCloudBadge(txt) {
    const el = document.getElementById("cloudSyncBadge");
    if (el) el.textContent = txt;
  }

  async function uploadMediaToCloud(dataUrl, ext = "jpg") {
    const res = await fetch(`${ICLOUD_API_BASE}/crm/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: state.pin || "7972", dataUrl, ext })
    });
    if (!res.ok) throw new Error("미디어 업로드 실패: HTTP " + res.status);
    const data = await res.json();
    return `${ICLOUD_API_BASE}${data.url}`;
  }

  async function pushStateToCloud() {
    try {
      setCloudBadge("☁️ 클라우드 저장 중...");
      const res = await fetch(`${ICLOUD_API_BASE}/crm/state`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: state.pin || "7972", state })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      setCloudBadge(`☁️ 클라우드 실시간 저장됨 (${data.savedAt || "완료"})`);
    } catch (e) {
      console.warn("클라우드 상태 저장 실패:", e);
      setCloudBadge("⚠️ 클라우드 저장 대기 (네트워크 확인)");
    }
  }

  window.loadCloudState = async function (showToast = false) {
    try {
      setCloudBadge("☁️ 클라우드 불러오는 중...");
      const res = await fetch(`${ICLOUD_API_BASE}/crm/state?pin=${encodeURIComponent(state.pin || "7972")}&t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const doc = await res.json();
      if (doc.ok && doc.state) {
        state = {
          ...doc.state,
          pin: doc.state.pin || state.pin || "7972",
          bookings: Array.isArray(doc.state.bookings) ? doc.state.bookings : [],
          customers: (doc.state.customers || []).map(normalizeCustomer),
          portfolio: Array.isArray(doc.state.portfolio) ? doc.state.portfolio : []
        };
        try {
          localStorage.setItem(STORE_KEY, JSON.stringify(state));
        } catch (err) {
          console.warn("로컬 보조 캐시 생략(용량 초과):", err.name || err);
        }
        renderAll();
        lastCloudLoadAt = Date.now();
        setCloudBadge(`☁️ 클라우드 실시간 저장됨 (고객 ${state.customers.length}명)`);
        if (showToast) alert(`클라우드 최신 고객 차트(${state.customers.length}명)와 사진을 불러왔습니다.`);
      } else {
        await pushStateToCloud();
      }
    } catch (e) {
      console.warn("클라우드 불러오기 실패:", e);
      setCloudBadge("⚠️ 클라우드 연결 대기 (오프라인 모드)");
    }
  };

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("로컬 보조 캐시 생략(클라우드 저장 사용):", e.name || e);
    }
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => { pushStateToCloud(); }, 150);
    return true;
  }

  // ================= 새 버전 자동 알림 & 탭 복귀 자동 동기화 (v2.8) =================
  window.showUpdateBanner = function (newVer) {
    const banner = document.getElementById("updateBanner");
    const txt = document.getElementById("updateBannerText");
    if (txt) txt.textContent = `🔄 새 버전(v${newVer || "최신"})이 나왔습니다! 눌러서 바로 적용하세요.`;
    if (banner) banner.classList.remove("hidden");
  };

  window.applyAppUpdate = function () {
    const nextUrl = `${location.pathname}?v=${encodeURIComponent(APP_VERSION)}&t=${Date.now()}`;
    location.replace(nextUrl);
  };

  async function checkAppVersion() {
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const doc = await res.json();
      if (doc && doc.version && doc.version !== APP_VERSION) {
        window.showUpdateBanner(doc.version);
      }
    } catch (e) { /* 버전 확인 실패 무시 */ }
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") return;
    checkAppVersion();
    const shell = document.getElementById("appShell");
    if (!shell || shell.classList.contains("hidden") || guestMode) return;
    const modalOpen = Boolean(document.querySelector(".modal-bg.open"));
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (!modalOpen && !isTyping && Date.now() - lastCloudLoadAt > 60000) {
      window.loadCloudState(false);
    }
  });

  // ================= 로그인 (30일 자동 로그인 유지) =================
  function enterApp() {
    guestMode = false;
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    document.getElementById("guestBackBtn").classList.add("hidden");
    switchView("calendar");
    renderAll();
    syncICloudEvents(false);
    loadCloudState(false);
    checkAppVersion();
    if (!versionTimerStarted) {
      versionTimerStarted = true;
      setInterval(checkAppVersion, 180000);
    }
  }

  window.tryLogin = function () {
    const val = document.getElementById("pinInput").value.trim();
    if (val === state.pin) {
      try {
        localStorage.setItem(AUTH_KEY, JSON.stringify({ pin: state.pin, exp: Date.now() + 30 * 86400000 }));
      } catch (e) { /* 저장 무시 */ }
      enterApp();
    } else {
      alert("비밀번호가 올바르지 않습니다. (초기 비밀번호: 7972)");
    }
  };

  document.getElementById("pinInput").addEventListener("keydown", function (e) {
    if (e.key === "Enter") window.tryLogin();
  });

  window.openGuestConsent = function () {
    guestMode = true;
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    document.getElementById("guestBackBtn").classList.remove("hidden");
    switchView("consent");
  };

  window.logoutApp = function () {
    try { localStorage.removeItem(AUTH_KEY); } catch (e) { /* 무시 */ }
    document.getElementById("pinInput").value = "";
    document.getElementById("appShell").classList.add("hidden");
    document.getElementById("loginScreen").classList.remove("hidden");
  };

  window.switchView = function (name) {
    if (guestMode && name !== "consent") {
      alert("손님용 동의서 모드입니다. 관리자 화면은 잠금 해제 후 이용하세요.");
      return;
    }
    document.querySelectorAll(".tab-view").forEach((v) => v.classList.remove("active"));
    document.getElementById("view-" + name).classList.add("active");
    document.querySelectorAll(".side-btn, .mobile-nav button").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-view") === name);
    });
    if (name === "calendar") renderCalendar();
    if (name === "portfolio") renderPortfolioView();
    if (name === "chart") renderChartView();
    if (name === "settings") renderSalesAndFollowup();
  };

  // ================= 주간 예약 캘린더 (iCloud 직장 양방향 등록·수정·삭제) =================
  function getWeekDates(offset) {
    const now = new Date();
    const day = now.getDay();
    const sun = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day + offset * 7);
    const list = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + i);
      list.push({
        iso: formatLocalDate(d),
        label: `${d.getMonth() + 1}/${d.getDate()} (${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]})`
      });
    }
    return list;
  }

  window.shiftWeek = function (dir) {
    weekOffset = dir === 0 ? 0 : weekOffset + dir;
    renderCalendar();
  };

  window.toggleCalendarSales = function () {
    hideCalendarSales = !hideCalendarSales;
    try { localStorage.setItem("ami_hide_cal_sales", hideCalendarSales ? "1" : "0"); } catch (e) { /* 무시 */ }
    renderCalendar();
  };

  window.jumpToSalesDate = function (iso) {
    if (!iso) return;
    salesPreset = "custom";
    salesStartDate = iso;
    salesEndDate = iso;
    switchView("settings");
  };

  function collectCalendarSalesStats(days, today) {
    const weekSet = new Set(days.map((d) => d.iso));
    const dailySales = {};
    const dailyCustPay = {};
    let weekReal = 0;
    let todayReal = 0;

    (state.customers || []).forEach((c) => {
      const cname = String(c.name || "").trim();
      (c.visits || []).forEach((v) => {
        const dt = v.date || "";
        if (!dt) return;
        const needWeek = weekSet.has(dt);
        const needToday = dt === today;
        if (!needWeek && !needToday) return;
        const bd = calcRealBreakdown(v);
        if (needToday) todayReal += bd.realTotal;
        if (needWeek) {
          weekReal += bd.realTotal;
          dailySales[dt] = (dailySales[dt] || 0) + bd.realTotal;
          if (cname) {
            if (!dailyCustPay[dt]) dailyCustPay[dt] = {};
            if (!dailyCustPay[dt][cname]) dailyCustPay[dt][cname] = { realTotal: 0, hasPkg: false };
            dailyCustPay[dt][cname].realTotal += bd.realTotal;
            if (cleanMethodName(v.method) === "회원권 차감") dailyCustPay[dt][cname].hasPkg = true;
          }
        }
      });
    });
    return { dailySales, dailyCustPay, weekReal, todayReal };
  }

  function renderCalendar() {
    const days = getWeekDates(weekOffset);
    const today = todayISO(0);
    document.getElementById("weekRangeLabel").textContent = `${days[0].iso} ~ ${days[6].iso} (일~토)`;

    const { dailySales, dailyCustPay, weekReal, todayReal } = collectCalendarSalesStats(days, today);
    const salesBar = document.getElementById("weekSalesBar");
    if (salesBar) {
      if (hideCalendarSales) {
        salesBar.innerHTML = `<button type="button" class="btn btn-sm btn-outline" onclick="toggleCalendarSales()">👁 매출 보기</button>`;
      } else {
        salesBar.innerHTML = `
          <span class="cal-sales-pill">이번 주 실매출: <b>${formatMoney(weekReal)}원</b></span>
          <span class="cal-sales-pill today-pill">오늘(${today.slice(5)}): <b>${formatMoney(todayReal)}원</b></span>
          <button type="button" class="btn btn-sm btn-outline" onclick="toggleCalendarSales()">👁 매출 숨기기</button>
        `;
      }
    }

    const weekSet = new Set(days.map((d) => d.iso));
    const allDayEvts = icloudEvents.filter((e) => e.allDay && weekSet.has(e.date));

    let html = `<thead><tr><th style="width:68px;">시간</th>`;
    days.forEach((d) => {
      const dayAmt = dailySales[d.iso] || 0;
      const salesSub = hideCalendarSales
        ? ""
        : dayAmt !== 0
          ? `<br /><span class="cal-day-sales" onclick="jumpToSalesDate('${d.iso}')" title="클릭 시 해당 날짜 매출 상세 보기">${formatMoney(dayAmt)}원</span>`
          : `<br /><span class="cal-day-sales zero">-</span>`;
      html += `<th class="${d.iso === today ? "today" : ""}">${d.label}${salesSub}</th>`;
    });
    html += `</tr></thead><tbody>`;

    if (allDayEvts.length) {
      html += `<tr><td class="time-col">종일</td>`;
      days.forEach((d) => {
        const items = allDayEvts.filter((e) => e.date === d.iso);
        const cellHtml = items
          .map((e) => `<div class="cal-evt" onclick="openICloudEventModal('${escapeHtml(e.id)}')"><b>${escapeHtml(e.title)}</b><span>하루 종일</span></div>`)
          .join("");
        html += `<td>${cellHtml}</td>`;
      });
      html += `</tr>`;
    }

    for (let h = 9; h <= 21; h++) {
      const hLabel = h < 12 ? `오전 ${h}시` : h === 12 ? "정오" : `오후 ${h - 12}시`;
      html += `<tr><td class="time-col">${hLabel}</td>`;
      days.forEach((d) => {
        const icList = icloudEvents.filter((e) => !e.allDay && e.date === d.iso && Number(e.hour) === h);
        const locList = (state.bookings || []).filter((b) => b.date === d.iso && Number(b.hour) === h);
        const custMap = dailyCustPay[d.iso] || {};

        const icHtml = icList
          .map((e) => {
            let payBadge = "";
            if (!hideCalendarSales) {
              const gName = guessNameFromTitle(e.title);
              const payInfo = custMap[gName];
              if (payInfo) {
                if (payInfo.realTotal > 0) payBadge = `<div><span class="cal-evt-paid">✓ ${formatMoney(payInfo.realTotal)}원</span></div>`;
                else if (payInfo.hasPkg) payBadge = `<div><span class="cal-evt-paid pkg">✓ 회원권</span></div>`;
              }
            }
            return `
          <div class="cal-evt" onclick="openICloudEventModal('${escapeHtml(e.id)}')">
            <b>${escapeHtml(e.title)}</b>
            <span>${e.startTime}~${e.endTime}</span>
            ${payBadge}
          </div>`;
          })
          .join("");

        const locHtml = locList
          .map((b) => `
          <div class="cal-evt local ${b.status === "완료" ? "done" : ""}" onclick="toggleBookingStatus(${b.id})">
            <b>${escapeHtml(b.name)} ${escapeHtml(b.title)}</b>
            <span>${escapeHtml(b.staff.slice(0, 3))} · ${b.status}</span>
          </div>`)
          .join("");

        html += `<td onclick="if(event.target===this) openBookingModal('${d.iso}', ${h})">${icHtml}${locHtml}</td>`;
      });
      html += `</tr>`;
    }
    html += `</tbody>`;
    document.getElementById("calTable").innerHTML = html;
  }

  function guessNameFromTitle(title) {
    const cleaned = String(title || "").replace(/^[ㅊ*★☆\s]+/, "").trim();
    if (!cleaned) return "";
    const firstWord = cleaned.split(/\s+/)[0];
    return firstWord.replace(/[0-9.]+$/, "").trim() || firstWord;
  }

  function buildSmsHref(phone, body) {
    const clean = String(phone || "").replace(/[^0-9+]/g, "");
    if (!clean) return "";
    const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ? "&" : "?";
    return `sms:${clean}${sep}body=${encodeURIComponent(body || "")}`;
  }

  window.openTomorrowSmsModal = function () {
    const tomorrow = todayISO(1);
    const list = icloudEvents
      .filter((e) => e.date === tomorrow && !e.allDay)
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));

    const rowsHtml = list
      .map((ev, idx) => {
        const guessed = guessNameFromTitle(ev.title);
        const matches = state.customers.filter(
          (c) => guessed && (c.name === guessed || c.name.startsWith(guessed) || ev.title.includes(c.name))
        );
        const cust = matches.find((c) => c.phone && c.phone !== "연락처 미등록") || matches[0];
        const custName = (cust && cust.name) || guessed || ev.title;
        const phone = (cust && cust.phone) || "";
        const msg = `안녕하세요 ${custName}님, 아미뷰티센터입니다 :) 내일(${tomorrow}) ${ev.startTime} 예약 확인 안내드립니다. 편히 방문해 주세요!`;
        const smsHref = buildSmsHref(phone, msg);
        return `
        <div class="visit-row" style="flex-wrap:wrap;">
          <div style="flex:1; min-width:200px;">
            <b style="color:var(--taupe-dark);">${escapeHtml(ev.startTime)} · ${escapeHtml(ev.title)}</b><br />
            <span style="font-size:12px; color:var(--muted);">${phone ? escapeHtml(phone) : "연락처 미등록"}${matches.length > 1 ? ` (동명이인 ${matches.length}명)` : ""}</span>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${smsHref ? `<a class="btn btn-sm" style="text-decoration:none;" href="${smsHref}">💬 문자 보내기</a>` : ""}
            <button type="button" class="btn btn-sm btn-outline" onclick="copyTextMsg(${idx}, '${escapeHtml(msg)}')">📋 문구 복사</button>
          </div>
        </div>`;
      })
      .join("");

    document.getElementById("tomorrowSmsBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h3>📩 내일(${tomorrow}) 예약 확인 문자 (${list.length}건)</h3>
        <button class="btn btn-sm btn-outline" onclick="closeTomorrowSmsModal()">닫기</button>
      </div>
      <p style="font-size:12px; color:var(--muted); margin-bottom:12px;">
        아이폰/아이패드에서 [💬 문자 보내기]를 누르면 고객 번호와 예약 안내 문구가 자동으로 입력되어 비용 0원으로 바로 보낼 수 있습니다.
      </p>
      ${rowsHtml || '<p style="font-size:13px; color:var(--muted); text-align:center; padding:24px 0;">내일 등록된 예약이 없습니다.</p>'}
    `;
    document.getElementById("tomorrowSmsModal").classList.add("open");
  };

  window.closeTomorrowSmsModal = function () {
    document.getElementById("tomorrowSmsModal").classList.remove("open");
  };

  window.copyTextMsg = function (_idx, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(() => alert("문자 문구가 복사되었습니다:\n\n" + msg));
    } else {
      alert(msg);
    }
  };

  window.openICloudEventModal = function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!ev) return;
    const guessed = guessNameFromTitle(ev.title);
    const matches = state.customers.filter(
      (c) => guessed && (c.name === guessed || c.name.startsWith(guessed) || ev.title.includes(c.name))
    );

    let actionArea = "";
    if (matches.length === 0) {
      actionArea = `<button class="btn" onclick="createCustomerFromEvent('${escapeHtml(guessed)}', '${escapeHtml(ev.title)}')">+ '${escapeHtml(guessed || ev.title)}' 새 고객 등록</button>`;
    } else if (matches.length === 1) {
      const m = matches[0];
      actionArea = `<button class="btn" onclick="jumpToCustomer(${m.id})">👤 '${escapeHtml(m.name)}' 고객 차트 열기</button>`;
    } else {
      const candBtns = matches
        .slice(0, 6)
        .map((m) => {
          const rem = (m.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
          return `<button class="btn btn-sm" style="width:100%; text-align:left; margin-top:6px;" onclick="jumpToCustomer(${m.id})">👤 ${escapeHtml(m.name)} (${escapeHtml(m.phone || "연락처 없음")} · 선불 ${Number(m.prepaid || 0).toLocaleString()}원 · 잔여 ${rem}회)</button>`;
        })
        .join("");
      actionArea = `<div style="width:100%; margin-top:8px; padding-top:8px; border-top:1px solid var(--line);"><b style="font-size:12px; color:#b52b4f;">동명이인 ${matches.length}명 — 열 차트를 선택하세요:</b>${candBtns}</div>`;
    }

    document.getElementById("eventDetailBody").innerHTML = `
      <h3 style="margin-bottom:8px;">📅 ${escapeHtml(ev.title)}</h3>
      <p style="font-size:13px; color:var(--muted); margin-bottom:12px;">
        일시: <b>${ev.date}</b> ${ev.allDay ? "하루 종일" : `${ev.startTime} ~ ${ev.endTime}`}<br />
        출처: iCloud 「직장」 캘린더
      </p>
      ${ev.desc ? `<div style="background:#faf8f5; border:1px solid var(--line); padding:10px; border-radius:8px; font-size:13px; margin-bottom:14px;">${escapeHtml(ev.desc)}</div>` : ""}
      <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:space-between; align-items:center;">
        <div style="display:flex; gap:6px;">
          <button class="btn btn-sm btn-outline" onclick="openEditICloudEvent('${escapeHtml(ev.id)}')">✏️ 일정 수정</button>
          <button class="btn btn-sm btn-danger" onclick="deleteICloudEvent('${escapeHtml(ev.id)}')">🗑 삭제</button>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-outline" onclick="closeEventModal()">닫기</button>
          ${matches.length <= 1 ? actionArea : ""}
        </div>
        ${matches.length > 1 ? actionArea : ""}
      </div>
    `;
    document.getElementById("eventDetailModal").classList.add("open");
  };

  window.closeEventModal = function () {
    document.getElementById("eventDetailModal").classList.remove("open");
  };

  window.jumpToCustomer = function (cid) {
    closeEventModal();
    selectedCustId = cid;
    selectedVisitDate = "ALL";
    switchView("chart");
  };

  window.createCustomerFromEvent = function (name, fullTitle) {
    const cleanName = (name || fullTitle || "신규고객").trim();
    const newCust = normalizeCustomer({
      id: Date.now(),
      name: cleanName,
      phone: "연락처 미등록",
      memo: `예약 메모: ${fullTitle}`
    });
    state.customers.unshift(newCust);
    saveState();
    closeEventModal();
    selectedCustId = newCust.id;
    selectedVisitDate = "ALL";
    switchView("chart");
  };

  window.deleteICloudEvent = async function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!confirm("이 일정을 iCloud 「직장」 캘린더에서 실제로 삭제할까요?")) return;
    try {
      const hrefQ = ev && ev.href ? `&href=${encodeURIComponent(ev.href)}` : "";
      const res = await fetch(
        `${ICLOUD_API_BASE}/events/${encodeURIComponent(evId)}?pin=${encodeURIComponent(state.pin || "7972")}${hrefQ}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      icloudEvents = icloudEvents.filter((e) => e.id !== evId);
      closeEventModal();
      renderCalendar();
      alert("iCloud 「직장」 캘린더에서 삭제되었습니다.");
    } catch (err) {
      alert("iCloud 삭제 실패: " + (err.message || err));
    }
  };

  window.toggleBookingStatus = function (id) {
    const b = state.bookings.find((x) => x.id === id);
    if (!b) return;
    const order = ["예약", "방문", "완료"];
    b.status = order[(order.indexOf(b.status) + 1) % order.length];
    saveState();
    renderCalendar();
  };

  function ensureBookingHourOptions() {
    const hourSel = document.getElementById("bkHour");
    if (!hourSel.options.length) {
      for (let h = 9; h <= 21; h++) {
        const op = document.createElement("option");
        op.value = h;
        op.textContent = `${h}:00`;
        hourSel.appendChild(op);
      }
    }
  }

  window.openBookingModal = function (dateStr, hourNum) {
    ensureBookingHourOptions();
    editingBookingUid = null;
    editingBookingHref = "";
    document.getElementById("bkModalTitle").textContent = "새 iCloud 「직장」 예약 등록";
    document.getElementById("bkSaveBtn").textContent = "iCloud에 바로 저장";
    document.getElementById("bkName").value = "";
    document.getElementById("bkTitle").value = "";
    document.getElementById("bkDate").value = dateStr || todayISO(0);
    document.getElementById("bkHour").value = hourNum || 11;
    document.getElementById("bkMin").value = "00";
    document.getElementById("bkDur").value = "60";
    document.getElementById("bookingModal").classList.add("open");
  };

  window.openEditICloudEvent = function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!ev) return;
    closeEventModal();
    ensureBookingHourOptions();
    editingBookingUid = ev.id;
    editingBookingHref = ev.href || "";
    document.getElementById("bkModalTitle").textContent = "✏️ iCloud 「직장」 일정 수정";
    document.getElementById("bkSaveBtn").textContent = "수정 내용 iCloud에 저장";
    document.getElementById("bkName").value = ev.title || "";
    document.getElementById("bkTitle").value = (ev.desc || "").replace(/^담당:\s*/, "");
    document.getElementById("bkDate").value = ev.date || todayISO(0);
    document.getElementById("bkHour").value = Math.min(21, Math.max(9, Number(ev.hour || 11)));
    document.getElementById("bkMin").value = Number(ev.minute || 0) >= 30 ? "30" : "00";
    const durOpt = [60, 90, 120].includes(Number(ev.durationMin)) ? String(ev.durationMin) : "60";
    document.getElementById("bkDur").value = durOpt;
    document.getElementById("bookingModal").classList.add("open");
  };

  window.closeBookingModal = function () {
    document.getElementById("bookingModal").classList.remove("open");
  };

  window.openBookingModalForCust = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    openBookingModal(todayISO(14), 11);
    if (c) {
      document.getElementById("bkName").value = c.name || "";
      document.getElementById("bkTitle").value = "재방문 관리";
    }
  };

  window.saveBooking = async function () {
    const name = document.getElementById("bkName").value.trim();
    const titleExtra = document.getElementById("bkTitle").value.trim();
    const date = document.getElementById("bkDate").value;
    const hour = Number(document.getElementById("bkHour").value);
    const min = document.getElementById("bkMin").value || "00";
    const dur = Number(document.getElementById("bkDur").value || 60);
    const staff = document.getElementById("bkStaff").value;
    if (!name) {
      alert("고객명 · 예약 제목을 입력해 주세요.");
      return;
    }

    const startTime = `${String(hour).padStart(2, "0")}:${min}`;
    const fullTitle = editingBookingUid ? name : `${name} ${titleExtra || "맞춤 상담"}`.trim();
    const descVal = titleExtra ? `담당: ${staff} / ${titleExtra}` : `담당: ${staff}`;
    const btn = document.getElementById("bkSaveBtn");
    if (btn) { btn.disabled = true; btn.textContent = "iCloud 저장 중..."; }

    try {
      const isEdit = Boolean(editingBookingUid);
      const url = isEdit
        ? `${ICLOUD_API_BASE}/events/${encodeURIComponent(editingBookingUid)}`
        : `${ICLOUD_API_BASE}/events`;
      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: state.pin || "7972",
          date,
          startTime,
          durationMin: dur,
          title: fullTitle,
          desc: descVal,
          href: editingBookingHref || ""
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const endMinTotal = hour * 60 + Number(min) + dur;
      const endH = String(Math.floor(endMinTotal / 60) % 24).padStart(2, "0");
      const endM = String(endMinTotal % 60).padStart(2, "0");

      if (isEdit) {
        const idx = icloudEvents.findIndex((e) => e.id === editingBookingUid);
        if (idx >= 0) {
          icloudEvents[idx] = {
            ...icloudEvents[idx],
            date,
            startTime,
            endTime: `${endH}:${endM}`,
            hour,
            minute: Number(min),
            durationMin: dur,
            title: fullTitle,
            desc: descVal
          };
        }
      } else {
        icloudEvents.push({
          id: data.uid,
          href: data.href || "",
          date,
          startTime,
          endTime: `${endH}:${endM}`,
          hour,
          minute: Number(min),
          durationMin: dur,
          allDay: false,
          title: fullTitle,
          desc: descVal,
          source: "icloud"
        });
      }
      closeBookingModal();
      renderCalendar();
      setTimeout(() => syncICloudEvents(false), 1200);
    } catch (err) {
      alert("iCloud 저장 실패: " + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = editingBookingUid ? "수정 내용 iCloud에 저장" : "iCloud에 바로 저장"; }
    }
  };

  // ================= 페이스 · 바디 2탭 터치 도안 =================
  let currentDiag = "face";
  let diagMode = "dot";
  const diagData = { face: null, body: null };
  const diagMarked = { face: false, body: false };
  const diagCanvas = document.getElementById("diagramCanvas");
  const dCtx = diagCanvas.getContext("2d");
  let diagDrawing = false;

  const DIAG_IMG_MAP = {
    face: "assets/diagram_face.png?v=2.5",
    body: "assets/diagram_body.png?v=2.5"
  };

  window.switchDiagram = function (key) {
    diagData[currentDiag] = diagCanvas.toDataURL("image/png");
    currentDiag = key;
    document.querySelectorAll(".d-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-diag") === key));
    document.getElementById("diagBgImg").src = DIAG_IMG_MAP[key];
    dCtx.clearRect(0, 0, diagCanvas.width, diagCanvas.height);
    if (diagData[key]) {
      const img = new Image();
      img.onload = () => dCtx.drawImage(img, 0, 0);
      img.src = diagData[key];
    }
  };

  window.setDiagramMode = function (m) {
    diagMode = m;
    document.getElementById("btnModeDot").style.background = m === "dot" ? "#675b56" : "#fff";
    document.getElementById("btnModeDot").style.color = m === "dot" ? "#fff" : "#493f3b";
    document.getElementById("btnModePen").style.background = m === "pen" ? "#675b56" : "#fff";
    document.getElementById("btnModePen").style.color = m === "pen" ? "#fff" : "#493f3b";
  };

  window.clearCurrentDiagram = function () {
    dCtx.clearRect(0, 0, diagCanvas.width, diagCanvas.height);
    diagData[currentDiag] = null;
    diagMarked[currentDiag] = false;
  };

  function getDiagPos(e) {
    const r = diagCanvas.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((cx - r.left) / r.width) * diagCanvas.width,
      y: ((cy - r.top) / r.height) * diagCanvas.height
    };
  }

  function onDiagStart(e) {
    const p = getDiagPos(e);
    diagMarked[currentDiag] = true;
    if (diagMode === "dot") {
      dCtx.fillStyle = "rgba(210, 48, 68, 0.88)";
      dCtx.beginPath();
      dCtx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      dCtx.fill();
      dCtx.strokeStyle = "#ffffff";
      dCtx.lineWidth = 2;
      dCtx.stroke();
    } else {
      diagDrawing = true;
      dCtx.strokeStyle = "#d23044";
      dCtx.lineWidth = 3;
      dCtx.lineCap = "round";
      dCtx.beginPath();
      dCtx.moveTo(p.x, p.y);
    }
    e.preventDefault();
  }
  function onDiagMove(e) {
    if (!diagDrawing || diagMode !== "pen") return;
    const p = getDiagPos(e);
    dCtx.lineTo(p.x, p.y);
    dCtx.stroke();
    e.preventDefault();
  }
  function onDiagEnd() {
    diagDrawing = false;
    diagData[currentDiag] = diagCanvas.toDataURL("image/png");
  }
  diagCanvas.addEventListener("mousedown", onDiagStart);
  diagCanvas.addEventListener("mousemove", onDiagMove);
  window.addEventListener("mouseup", onDiagEnd);
  diagCanvas.addEventListener("touchstart", onDiagStart, { passive: false });
  diagCanvas.addEventListener("touchmove", onDiagMove, { passive: false });
  window.addEventListener("touchend", onDiagEnd);

  function loadImageUrl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (/^https?:\/\//i.test(src)) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function composeDiagramWithBg(bgSrc, overlayDataUrl) {
    const cv = document.createElement("canvas");
    cv.width = 360;
    cv.height = 480;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 360, 480);
    const bgImg = await loadImageUrl(bgSrc);
    const scale = Math.min(360 / bgImg.width, 480 / bgImg.height);
    const dw = bgImg.width * scale;
    const dh = bgImg.height * scale;
    ctx.drawImage(bgImg, (360 - dw) / 2, (480 - dh) / 2, dw, dh);
    if (overlayDataUrl) {
      const ovImg = await loadImageUrl(overlayDataUrl);
      ctx.drawImage(ovImg, 0, 0, 360, 480);
    }
    return cv.toDataURL("image/jpeg", 0.85);
  }

  // ================= 전자 동의서 칩 & 서명 =================
  const CHIPS = {
    visit_path: ["블로그", "SNS(인스타그램 등)", "지인소개", "간판", "기타"],
    skin_type: ["정상", "민감성", "아토피/습진", "색소질환", "지성", "건성", "여드름"],
    skin_concern: ["이마", "눈가", "볼", "턱선", "모공", "팔자주름", "여드름", "피부톤", "건조/민감/붉은기"],
    face_note: ["없음", "임신/수유", "당뇨질환", "혈압(고/저)", "심장질환", "음주", "흡연", "운동"],
    body_concern: ["복부", "허벅지", "종아리", "등", "팔뚝", "셀룰라이트"],
    body_exp: ["없음", "다이어트주사", "기기관리", "지방흡입", "다이어트약복용", "마사지", "물리치료"],
    body_goal: ["치수", "라인", "탄력", "피로회복", "피부결&미백"],
    medical_history: ["없음", "고혈압", "심장질환", "당뇨", "임파선염", "갑상선", "자궁질환"],
    medications: ["없음", "호르몬제", "항생제", "혈액응고억제제"],
    allergy: ["없음", "화장품", "음식/약물"],
    photo_consent: ["예", "아니오"]
  };

  document.querySelectorAll(".chips[data-group]").forEach((box) => {
    const grp = box.getAttribute("data-group");
    const single = box.getAttribute("data-mode") === "single";
    (CHIPS[grp] || []).forEach((opt) => {
      const lbl = document.createElement("label");
      lbl.className = "chip";
      const inp = document.createElement("input");
      inp.type = single ? "radio" : "checkbox";
      inp.name = grp;
      inp.value = opt;
      if (grp === "photo_consent" && opt === "예") {
        inp.checked = true;
        lbl.classList.add("checked");
      }
      inp.addEventListener("change", () => {
        if (single) box.querySelectorAll(".chip").forEach((c) => c.classList.remove("checked"));
        lbl.classList.toggle("checked", inp.checked);
      });
      lbl.appendChild(inp);
      lbl.appendChild(document.createTextNode(opt));
      box.appendChild(lbl);
    });
  });

  const sigCanvas = document.getElementById("sigCanvas");
  const sCtx = sigCanvas.getContext("2d");
  let sigDraw = false;
  let sigSigned = false;
  sCtx.lineWidth = 3;
  sCtx.lineCap = "round";
  sCtx.strokeStyle = "#221d1a";
  document.getElementById("todayTxt").textContent = "작성일: " + todayISO(0);

  function getSigPos(e) {
    const r = sigCanvas.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: ((cx - r.left) / r.width) * sigCanvas.width, y: ((cy - r.top) / r.height) * sigCanvas.height };
  }
  function sStart(e) {
    sigDraw = true;
    sigSigned = true;
    const p = getSigPos(e);
    sCtx.beginPath();
    sCtx.moveTo(p.x, p.y);
    e.preventDefault();
  }
  function sMove(e) {
    if (!sigDraw) return;
    const p = getSigPos(e);
    sCtx.lineTo(p.x, p.y);
    sCtx.stroke();
    e.preventDefault();
  }
  function sEnd() { sigDraw = false; }
  sigCanvas.addEventListener("mousedown", sStart);
  sigCanvas.addEventListener("mousemove", sMove);
  window.addEventListener("mouseup", sEnd);
  sigCanvas.addEventListener("touchstart", sStart, { passive: false });
  sigCanvas.addEventListener("touchmove", sMove, { passive: false });
  window.addEventListener("touchend", sEnd);

  window.clearSig = function () {
    sCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
    sigSigned = false;
  };

  function getChecked(grp) {
    return Array.from(document.querySelectorAll(`input[name="${grp}"]:checked`)).map((i) => i.value);
  }

  document.getElementById("consentForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!document.getElementById("agreeTerms").checked) {
      alert("회원약관 동의에 체크해 주세요.");
      return;
    }
    if (!sigSigned) {
      alert("전자 서명을 해 주세요.");
      return;
    }
    diagData[currentDiag] = diagCanvas.toDataURL("image/png");
    const name = document.getElementById("cName").value.trim();
    const phone = document.getElementById("cPhone").value.trim();
    let cust = state.customers.find((c) => c.phone === phone && phone !== "");
    if (!cust) {
      cust = normalizeCustomer({ id: Date.now(), name, phone });
      state.customers.unshift(cust);
    }
    cust.name = name;
    cust.birth = document.getElementById("cBirth").value.trim();
    cust.job = document.getElementById("cJob").value.trim();
    cust.address = document.getElementById("cAddr").value.trim();
    cust.visit_path = getChecked("visit_path").join(", ");
    cust.skin_type = getChecked("skin_type");
    cust.skin_concern = getChecked("skin_concern");
    cust.body_concern = getChecked("body_concern");
    cust.body_goal = getChecked("body_goal");
    cust.photo_consent = getChecked("photo_consent")[0] === "예";

    const composedDiag = {};
    for (const k of ["face", "body"]) {
      if (diagMarked[k] && diagData[k]) {
        const dUrl = await composeDiagramWithBg(DIAG_IMG_MAP[k], diagData[k]);
        composedDiag[k] = await uploadMediaToCloud(dUrl, "jpg");
      }
    }
    cust.diagrams = { ...(cust.diagrams || {}), ...composedDiag };
    cust.signature = await uploadMediaToCloud(sigCanvas.toDataURL("image/png"), "png");
    selectedCustId = cust.id;
    selectedVisitDate = "ALL";
    saveState();
    alert("동의서 저장 및 고객 자동 등록이 완료되었습니다!");
    if (!guestMode) switchView("chart");
  });

  // ================= 고객 목록 (1,153명 필터 + 페이징) =================
  function renderChartView() {
    renderCustomerList();
    if (!selectedCustId && state.customers.length) selectedCustId = state.customers[0].id;
    renderCustomerDetail();
  }

  window.setCustFilter = function (f) {
    custFilter = f;
    custPageSize = 30;
    renderCustomerList();
  };

  window.resetCustPageAndRender = function () {
    custPageSize = 30;
    renderCustomerList();
  };

  window.loadMoreCusts = function () {
    custPageSize += 30;
    renderCustomerList();
  };

  window.openQuickCustModal = function () {
    document.getElementById("qName").value = "";
    document.getElementById("qPhone").value = "";
    document.getElementById("qMemo").value = "";
    document.getElementById("quickCustModal").classList.add("open");
  };
  window.closeQuickCustModal = function () {
    document.getElementById("quickCustModal").classList.remove("open");
  };
  window.saveQuickCust = function () {
    const name = document.getElementById("qName").value.trim();
    if (!name) {
      alert("고객명을 입력해 주세요.");
      return;
    }
    const phone = document.getElementById("qPhone").value.trim() || "연락처 미등록";
    const memo = document.getElementById("qMemo").value.trim();
    const cust = normalizeCustomer({ id: Date.now(), name, phone, memo });
    state.customers.unshift(cust);
    selectedCustId = cust.id;
    selectedVisitDate = "ALL";
    saveState();
    closeQuickCustModal();
    renderChartView();
  };

  window.renderCustomerList = function () {
    const filters = [
      { k: "all", label: "전체" },
      { k: "member", label: "선불·횟수권" },
      { k: "vip", label: "VIP" },
      { k: "recent", label: "최근방문" }
    ];
    const bar = document.getElementById("custFilterBar");
    if (bar) {
      bar.innerHTML = filters
        .map((f) => `<button type="button" class="c-filter-btn ${custFilter === f.k ? "active" : ""}" onclick="setCustFilter('${f.k}')">${f.label}</button>`)
        .join("");
    }

    const q = (document.getElementById("custSearch").value || "").trim().toLowerCase();
    let filtered = state.customers.filter((c) => {
      if (q) {
        const hay = `${c.name} ${c.phone} ${c.memo} ${(c.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (custFilter === "member") {
        const rem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
        return Number(c.prepaid || 0) > 0 || rem > 0;
      }
      if (custFilter === "vip") {
        return (c.grade || "").includes("VIP") || (c.tags || []).some((t) => t.includes("VIP"));
      }
      if (custFilter === "recent") {
        return Boolean(c.last_visit_date || (c.visits && c.visits.length));
      }
      return true;
    });

    if (custFilter === "recent") {
      filtered = [...filtered].sort((a, b) => {
        const da = a.last_visit_date || (a.visits[0] && a.visits[0].date) || "";
        const db = b.last_visit_date || (b.visits[0] && b.visits[0].date) || "";
        return db.localeCompare(da);
      });
    }

    const infoEl = document.getElementById("custCountInfo");
    if (infoEl) infoEl.textContent = `검색 결과 ${filtered.length.toLocaleString()}명 / 전체 ${state.customers.length.toLocaleString()}명`;

    const shown = filtered.slice(0, custPageSize);
    const listHtml = shown
      .map((c) => {
        const rem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
        const prep = Number(c.prepaid || 0);
        return `
        <div class="cust-item ${c.id === selectedCustId ? "active" : ""}" onclick="selectCust(${c.id})">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <b>${escapeHtml(c.name)}</b>
            <span class="badge ${c.grade && c.grade !== "기본등급" ? "b-ok" : ""}" style="background:#f3ede5; color:var(--taupe-dark);">${escapeHtml(c.grade || "기본등급")}</span>
          </div>
          <div style="font-size:12px; color:var(--muted); margin-top:3px;">
            ${escapeHtml(c.phone || "연락처 없음")}
            ${prep > 0 ? ` · 선불 ${prep.toLocaleString()}원` : ""}
            ${rem > 0 ? ` · 잔여 ${rem}회` : ""}
          </div>
        </div>`;
      })
      .join("");

    const moreBtn = filtered.length > custPageSize
      ? `<button type="button" class="btn btn-outline" style="width:100%; margin-top:6px;" onclick="loadMoreCusts()">더 보기 (${shown.length} / ${filtered.length}명)</button>`
      : "";

    document.getElementById("custList").innerHTML = (listHtml || '<p style="font-size:12px; color:var(--muted); text-align:center;">검색 결과가 없습니다.</p>') + moreBtn;
  };

  window.selectCust = function (id) {
    selectedCustId = id;
    pickedBeforeId = null;
    pickedAfterId = null;
    selectedVisitDate = "ALL";
    renderCustomerList();
    renderCustomerDetail();
  };

  window.setVisitDateTab = function (d) {
    selectedVisitDate = d;
    renderCustomerDetail();
  };

  // ================= 고객 상세 차트 렌더링 =================
  function renderCustomerDetail() {
    const c = state.customers.find((x) => x.id === selectedCustId);
    if (!c) {
      document.getElementById("custDetail").innerHTML = '<p style="color:var(--muted); text-align:center; padding:40px 0;">좌측에서 고객을 선택해 주세요.</p>';
      return;
    }

    const totalVisits = (c.visits || []).length;
    const totalPaid = (c.visits || []).reduce((acc, v) => acc + (Number(v.amount) || 0), 0);
    const totalRem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
    const prepaid = Number(c.prepaid || 0);
    const points = Number(c.points || 0);
    const unpaid = Number(c.unpaid || 0);

    // 날짜별 탭 수집 (방문 + 사진 + 비교카드 날짜 통합)
    const dateCountMap = {};
    (c.visits || []).forEach((v) => { if (v.date) dateCountMap[v.date] = (dateCountMap[v.date] || 0) + 1; });
    (c.photos || []).forEach((p) => { if (p.date) dateCountMap[p.date] = (dateCountMap[p.date] || 0) + 1; });
    (c.ba_cards || []).forEach((b) => { if (b.date) dateCountMap[b.date] = (dateCountMap[b.date] || 0) + 1; });
    const allDates = Object.keys(dateCountMap).sort((a, b) => b.localeCompare(a));
    if (selectedVisitDate !== "ALL" && !dateCountMap[selectedVisitDate]) selectedVisitDate = "ALL";

    const dateTabsHtml = allDates.length
      ? `<div class="visit-date-tabs">
          <button type="button" class="v-date-tab ${selectedVisitDate === "ALL" ? "active" : ""}" onclick="setVisitDateTab('ALL')">전체 날짜 (${allDates.length}일)</button>
          ${allDates.map((d) => `<button type="button" class="v-date-tab ${selectedVisitDate === d ? "active" : ""}" onclick="setVisitDateTab('${d}')">${d.slice(5)} (${dateCountMap[d]})</button>`).join("")}
        </div>`
      : "";

    const catsHtml = window.AMI_MENU_CATEGORIES.map(
      (cat) => `<button type="button" class="m-cat-btn ${cat.key === activeMenuCat ? "active" : ""}" onclick="setMenuCat('${cat.key}')">${escapeHtml(cat.label)}</button>`
    ).join("");
    const curCat = window.AMI_MENU_CATEGORIES.find((cat) => cat.key === activeMenuCat) || window.AMI_MENU_CATEGORIES[0];
    const itemsHtml = curCat.items
      .map((it) => `
      <button type="button" class="m-item-btn ${selectedMenuItem && selectedMenuItem.id === it.id ? "selected" : ""}" onclick="pickMenuItem('${it.id}')">
        <b>${escapeHtml(it.name)}</b>
        <span>1회 ${it.p1 ? it.p1.toLocaleString() + "원" : "상담"} · ${escapeHtml(it.note)}</span>
      </button>`)
      .join("");

    // 보유 회원권 (횟수권) + 사용 날짜 배지 + +1/-1 조정 + 환불 + 수정/양도/삭제
    const pkgRows = (c.packages || [])
      .map((p) => {
        const usedDates = Array.isArray(p.used_dates) ? p.used_dates : [];
        const datesHtml = usedDates.length
          ? `<div style="margin-top:4px; display:flex; flex-wrap:wrap; gap:4px;">${usedDates.map((ud, i) => `<span style="font-size:10px; background:#f3ede5; padding:1px 6px; border-radius:4px;">${i + 1}회: ${escapeHtml(ud)}</span>`).join("")}</div>`
          : "";
        const refundTag = p.refunded ? `<span class="badge badge-refund" style="margin-left:4px;">환불완료</span>` : "";
        const transferTag = p.transferredTo ? `<span class="badge" style="background:#eee; color:#555; margin-left:4px;">${escapeHtml(p.transferredTo)}님 양도</span>` : "";
        return `
      <div class="visit-row" style="flex-wrap:wrap;">
        <div style="flex:1; min-width:200px;">
          <b>${escapeHtml(p.name)}</b> ${refundTag}${transferTag} <span style="font-size:12px; color:var(--muted);">(${escapeHtml(p.method || "카드")} · ${Number(p.amount || 0).toLocaleString()}원)</span><br />
          <span style="font-size:11px; color:var(--muted);">등록일 ${escapeHtml(p.date || "-")} · 남은 횟수 <b>${Math.max(0, p.total - p.used)}회</b></span>
          ${datesHtml}
        </div>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          <b>${p.used} / ${p.total}회</b>
          <button type="button" class="btn btn-sm" onclick="deductSession(${c.id}, ${p.id})" ${p.used >= p.total ? "disabled style='opacity:0.4'" : ""}>오늘 1회 사용</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="openAdjustPackageModal(${c.id}, ${p.id}, 1)" title="횟수 추가 또는 오차감 복구">+1 추가</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="openAdjustPackageModal(${c.id}, ${p.id}, -1)" title="노쇼·수동 차감" ${p.used >= p.total ? "disabled style='opacity:0.4'" : ""}>-1 차감</button>
          ${!p.refunded && p.used < p.total ? `<button type="button" class="btn btn-sm btn-danger" onclick="openRefundPackageModal(${c.id}, ${p.id})">↩ 환불</button>` : ""}
          <button type="button" class="btn btn-sm btn-outline" onclick="openEditPackageModal(${c.id}, ${p.id})">✏️ 수정</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="deletePackage(${c.id}, ${p.id})">🗑</button>
        </div>
      </div>`;
      })
      .join("");

    // 방문 · 시술 · 결제 이력 (날짜 탭 필터 적용)
    const sortedVisits = [...(c.visits || [])]
      .filter((v) => selectedVisitDate === "ALL" || v.date === selectedVisitDate)
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);

    const visitRows = sortedVisits
      .map((v) => {
        const payDetail = formatMethodDetail(v);
        const amtNum = Number(v.amount || 0);
        const isRef = Boolean(v.isRefund) || amtNum < 0;
        const amtColor = isRef ? "#b52b4f" : "var(--taupe-dark)";
        const refBadge = isRef ? `<span class="badge badge-refund" style="margin-right:4px;">환불</span>` : "";
        return `
      <div class="visit-row" style="flex-wrap:wrap;">
        <div style="flex:1; min-width:200px;">
          <span style="font-size:11px; color:var(--muted);">${escapeHtml(v.date)} · ${escapeHtml(v.staff || "")}</span><br />
          ${refBadge}<b>${escapeHtml(v.name)}</b> — <span style="color:${amtColor}; font-weight:700;">${amtNum.toLocaleString()}원</span> (${payDetail})
          ${v.memo ? `<div style="font-size:12px; color:var(--muted); margin-top:4px; white-space:pre-wrap;">📝 ${escapeHtml(v.memo)}</div>` : ""}
        </div>
        <div style="display:flex; gap:6px;">
          ${amtNum > 0 && !isRef ? `<button type="button" class="btn btn-sm btn-danger" onclick="openRefundVisitModal(${c.id}, ${v.id})">↩ 환불</button>` : ""}
          <button type="button" class="btn btn-sm btn-outline" onclick="openEditVisitModal(${c.id}, ${v.id})">✏️ 수정</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="deleteVisit(${c.id}, ${v.id})">🗑</button>
        </div>
      </div>`;
      })
      .join("");

    const diagImgs = ["face", "body"]
      .filter((k) => c.diagrams && c.diagrams[k])
      .map((k) => `<img src="${c.diagrams[k]}" alt="${k} 도안" style="width:120px; border:1px solid var(--line); border-radius:8px; background:#fff;" />`)
      .join("");

    // 고객 사진첩 (날짜 탭 필터 적용, 클릭 시 확대 모달 / 좌상단 체크로 수동 비교 선택)
    const filteredPhotos = (c.photos || []).filter((p) => selectedVisitDate === "ALL" || p.date === selectedVisitDate);
    const photosHtml = filteredPhotos
      .map((p) => {
        const isB = p.id === pickedBeforeId;
        const isA = p.id === pickedAfterId;
        const cls = isB ? "pick-before" : isA ? "pick-after" : "";
        return `
        <div class="photo-card ${cls}" onclick="openPhotoViewer(${c.id}, 'photo', ${p.id})">
          <img src="${p.url}" alt="${p.tag}" />
          <button type="button" class="photo-pick-btn ${isB ? "picked-b" : isA ? "picked-a" : ""}" onclick="event.stopPropagation(); togglePhotoPick(${p.id}, '${p.tag}')">${isB ? "✓전" : isA ? "✓후" : "비교선택"}</button>
          <button type="button" style="position:absolute; top:5px; right:5px; background:rgba(0,0,0,0.65); color:#fff; border:none; border-radius:6px; font-size:11px; padding:2px 6px; cursor:pointer;" onclick="event.stopPropagation(); deleteCustPhoto(${c.id}, ${p.id})">✕</button>
          <div class="p-meta">
            <span class="${p.tag === "BEFORE" ? "tag-b" : "tag-a"}">${p.tag}${p.angle ? " · " + escapeHtml(p.angle) : ""}</span>
            <span style="color:var(--muted);">${(p.date || "").slice(5)}</span>
          </div>
        </div>`;
      })
      .join("");

    // 전후 비교카드 (날짜 탭 필터 적용, 클릭 시 확대 + 수정/삭제 + 카톡 공유)
    const filteredCards = (c.ba_cards || []).filter((b) => selectedVisitDate === "ALL" || b.date === selectedVisitDate);
    const baHtml = filteredCards
      .map((b) => `
      <div style="margin-bottom:12px; border:1px solid var(--line); border-radius:10px; padding:10px; background:#fff;">
        <img src="${b.url}" alt="${escapeHtml(b.prog)}" style="width:100%; border-radius:8px; margin-bottom:8px; cursor:zoom-in;" onclick="openPhotoViewer(${c.id}, 'ba', ${b.id})" />
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <span style="font-size:12px; color:var(--muted);"><b>${escapeHtml(b.prog)}</b> ${b.angle ? `(${escapeHtml(b.angle)})` : ""} · ${escapeHtml(b.date || "")}</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-kakao" onclick="shareBACard(${c.id}, ${b.id})">💬 카톡으로 보내기</button>
            <a class="btn btn-sm btn-outline" href="${b.url}" download="amibeauty_${escapeHtml(c.name)}_BA.jpg">저장</a>
            <button type="button" class="btn btn-sm btn-outline" onclick="openEditBACardModal(${c.id}, ${b.id})">✏️ 수정</button>
            <button type="button" class="btn btn-sm btn-danger" onclick="deleteBACard(${c.id}, ${b.id})">🗑</button>
          </div>
        </div>
      </div>`)
      .join("");

    document.getElementById("custDetail").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; padding-bottom:12px; border-bottom:1px solid var(--line); margin-bottom:14px; flex-wrap:wrap; gap:8px;">
        <div>
          <h3 style="font-size:20px;">
            ${escapeHtml(c.name)}
            <span style="font-size:13px; color:var(--muted); font-weight:400;">(${escapeHtml(c.phone || "연락처 없음")})</span>
            <span class="badge" style="background:#f3ede5; color:var(--taupe-dark); margin-left:4px;">${escapeHtml(c.grade || "기본등급")}</span>
          </h3>
          <div style="font-size:12px; color:var(--muted); margin-top:4px;">
            담당: ${escapeHtml(c.staff || "-")} · 생일: ${escapeHtml(c.birth || "-")} · 태그: ${(c.tags || []).join(", ") || "-"}<br />
            피부고민: ${(c.skin_concern || []).join(", ") || "-"} · 바디고민: ${(c.body_concern || []).join(", ") || "-"}
          </div>
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <span class="badge ${c.photo_consent ? "b-ok" : "b-no"}">사진동의: ${c.photo_consent ? "예" : "아니오"}</span>
          ${c.phone && c.phone !== "연락처 미등록" ? `<a class="btn btn-sm btn-outline" style="text-decoration:none;" href="tel:${escapeHtml(String(c.phone).replace(/[^0-9+]/g, ""))}">📞 전화</a>` : ""}
          ${buildSmsHref(c.phone, `안녕하세요 ${c.name}님, 아미뷰티센터입니다 :)`) ? `<a class="btn btn-sm btn-outline" style="text-decoration:none;" href="${buildSmsHref(c.phone, `안녕하세요 ${c.name}님, 아미뷰티센터입니다 :)`)}">💬 문자</a>` : ""}
          <button type="button" class="btn btn-sm" onclick="openBookingModalForCust(${c.id})">📅 다음 예약</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="openEditCustModal(${c.id})">✏️ 정보 수정</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="deleteCustomer(${c.id})">🗑 고객 삭제</button>
        </div>
      </div>

      <!-- 요약 배지 5칸 -->
      <div class="stat-row-5">
        <div class="stat-box"><span>총 방문</span><b>${totalVisits}회</b></div>
        <div class="stat-box"><span>누적 결제</span><b>${totalPaid.toLocaleString()}원</b></div>
        <div class="stat-box"><span>잔여 선불액</span><b>${prepaid.toLocaleString()}원</b></div>
        <div class="stat-box"><span>잔여 횟수권</span><b>${totalRem}회</b></div>
        <div class="stat-box"><span>포인트 / 미수금</span><b>${points.toLocaleString()}P / ${unpaid.toLocaleString()}</b></div>
      </div>

      ${dateTabsHtml}

      ${diagImgs || c.signature ? `<div style="margin-bottom:16px;"><b style="font-size:13px;">표시 도안 &amp; 전자 서명</b><div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:8px;">${diagImgs}${c.signature ? `<img src="${c.signature}" alt="서명" style="height:80px; border:1px solid var(--line); border-radius:8px; background:#fff;" />` : ""}</div></div>` : ""}

      <!-- 원장님 큰 메모칸 (1초 자동 저장) -->
      <div style="margin-bottom:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:8px; flex-wrap:wrap;">
          <b style="font-size:13px;">원장님 상단 메모</b>
          <div>
            <span id="memoSaveStatus" class="memo-status-txt"></span>
            <button type="button" class="btn btn-sm" onclick="saveCustMemo(${c.id})">메모 저장</button>
          </div>
        </div>
        <textarea id="memoField" class="big-memo" rows="4" oninput="scheduleMemoAutoSave(${c.id})" placeholder="특이사항·줄수·반응·주의점을 넓게 기록하세요 (적으시면 1초 뒤 자동 저장)">${escapeHtml(c.memo || "")}</textarea>
      </div>

      <!-- 선불액 관리 -->
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div>
            <b style="font-size:13px; color:var(--taupe-dark);">💰 선불액 관리</b>
            <span style="margin-left:8px; font-size:15px; font-weight:700; color:#b52b4f;">${prepaid.toLocaleString()}원</span>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" onclick="adjustPrepaid(${c.id}, 'add')">+ 선불 충전</button>
            <button type="button" class="btn btn-sm btn-outline" onclick="adjustPrepaid(${c.id}, 'use')">- 선불 차감</button>
            ${prepaid > 0 ? `<button type="button" class="btn btn-sm btn-danger" onclick="openRefundPrepaidModal(${c.id})">↩ 선불 환불</button>` : ""}
            <button type="button" class="btn btn-sm btn-outline" onclick="adjustPrepaid(${c.id}, 'set')">✏️ 금액 수정</button>
          </div>
        </div>
      </div>

      <!-- + 오늘 관리 · 결제 바로 기록 (카드 / 카드+현금 복합결제 지원) -->
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
          <b style="font-size:14px; color:var(--taupe-dark);">+ 오늘 관리 · 결제 바로 기록</b>
          <button type="button" class="btn btn-sm btn-outline" onclick="toggleMenuPicker()">
            ${menuPickerOpen ? "📋 메뉴판 접기" : "📋 메뉴판에서 불러오기"}
          </button>
        </div>

        <div id="menuPickerBox" style="display:${menuPickerOpen ? "block" : "none"}; background:#fff; border:1px solid var(--line); border-radius:10px; padding:12px; margin-bottom:12px;">
          <div class="menu-cats">${catsHtml}</div>
          <div class="menu-items-grid">${itemsHtml}</div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <span style="font-size:12px; font-weight:700;">횟수 선택:</span>
            <button type="button" class="btn btn-sm ${selectedSessionType === "p1" ? "" : "btn-outline"}" onclick="applyMenuToForm('p1')">1회</button>
            <button type="button" class="btn btn-sm ${selectedSessionType === "p3" ? "" : "btn-outline"}" onclick="applyMenuToForm('p3')">3회 (20%↓)</button>
            <button type="button" class="btn btn-sm ${selectedSessionType === "p5" ? "" : "btn-outline"}" onclick="applyMenuToForm('p5')">5회 (30%↓)</button>
          </div>
        </div>

        <div class="grid-2">
          <div class="field"><label>날짜</label><input type="date" id="recDate" value="${selectedVisitDate !== "ALL" ? selectedVisitDate : todayISO(0)}" /></div>
          <div class="field"><label>시술 · 관리명 (자유 입력)</label><input type="text" id="recName" placeholder="예: 이중턱 내돈내산, 뷰파, 10만줄" /></div>
        </div>
        <div class="grid-3">
          <div class="field"><label>총 결제금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="recAmount" placeholder="예: 100,000" value="100,000" oninput="formatMoneyInput(this)" /></div>
          <div class="field">
            <label>유형</label>
            <select id="recType" onchange="onRecTypeChange()">
              <option value="single">단건 관리·결제</option>
              <option value="package">회원권(횟수권) 등록</option>
            </select>
          </div>
          <div class="field" id="recSesWrap" style="display:none;"><label>회원권 총 횟수</label><input type="number" id="recTotalSes" value="3" min="1" /></div>
        </div>
        <div id="recUseFirstWrap" style="display:none; margin-bottom:10px;">
          <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; color:var(--taupe-dark); cursor:pointer;">
            <input type="checkbox" id="recUseFirstNow" style="width:auto;" />
            오늘 1회차 바로 사용 (등록과 동시에 1회차 차감)
          </label>
        </div>
        <div class="grid-2">
          <div class="field">
            <label>결제수단</label>
            <select id="recMethod" onchange="onRecMethodChange(${c.id})">
              <option value="카드">카드</option>
              <option value="현금">현금</option>
              <option value="계좌이체">계좌이체</option>
              <option value="네이버페이">네이버페이</option>
              <option value="카드+현금">카드+현금 (복합결제)</option>
              <option value="회원권 차감">회원권 차감 (0원)</option>
              <option value="선불액 차감">선불액 차감</option>
            </select>
          </div>
          <div class="field">
            <label>담당 원장</label>
            <select id="recStaff">
              <option value="조서윤 대표원장">조서윤 대표원장</option>
              <option value="강다영 부원장">강다영 부원장</option>
            </select>
          </div>
        </div>
        <div id="recPkgWrap" class="field" style="display:none; background:#fff; border:1px solid var(--line); border-radius:8px; padding:10px; margin-bottom:10px;">
          <label>차감할 보유 회원권 선택 (저장 시 자동으로 1회 차감됩니다)</label>
          <select id="recPkgId" onchange="onRecPkgChange(${c.id})">
            ${(c.packages || []).filter((p) => p.used < p.total).length
              ? (c.packages || []).filter((p) => p.used < p.total).map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (현재 ${p.used}/${p.total}회 · 남은 ${p.total - p.used}회)</option>`).join("")
              : '<option value="">차감 가능한 보유 회원권이 없습니다</option>'
            }
          </select>
        </div>
        <div id="recPrepaidHint" class="prepaid-hint-box" style="display:none;">
          현재 잔여 선불액: <b>${prepaid.toLocaleString()}원</b> (잔액 초과 시 차감 불가)
        </div>
        <div id="splitPayWrap" class="grid-2" style="display:none; background:#fff; border:1px solid var(--line); border-radius:8px; padding:10px; margin-bottom:10px;">
          <div class="field" style="margin-bottom:0;"><label>카드 결제 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="recCardAmt" value="50,000" oninput="formatMoneyInput(this); syncSplitTotal()" /></div>
          <div class="field" style="margin-bottom:0;"><label>현금 결제 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="recCashAmt" value="50,000" oninput="formatMoneyInput(this); syncSplitTotal()" /></div>
        </div>
        <div class="field"><label>관리 메모</label><textarea id="recMemo" class="big-memo" rows="3" placeholder="부위·샷수·피부반응 등 자유 메모"></textarea></div>
        <button type="button" class="btn-full" onclick="saveVisitOrPackage(${c.id})">관리 · 결제 기록 저장</button>
      </div>

      <!-- 보유 회원권 (횟수권) -->
      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:8px;">보유 회원권 · 잔여 횟수 (${(c.packages || []).length}건)</b>
        ${pkgRows || '<div style="font-size:12px; color:var(--muted);">보유 회원권 없음</div>'}
      </div>

      <!-- 날짜별 방문 · 관리 · 결제 타임라인 -->
      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:8px;">방문 · 관리 · 결제 이력 (${sortedVisits.length}건)</b>
        ${visitRows || '<div style="font-size:12px; color:var(--muted);">기록된 관리 이력 없음</div>'}
      </div>

      <!-- 고객 사진첩 · AI 정면·좌·우 비교세트 + 확대 뷰어 -->
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:14px;">
        <b style="font-size:14px; display:block; margin-bottom:6px; color:var(--taupe-dark);">📷 고객 사진첩 · 전후 비교 (클릭 시 크게 확대)</b>
        <p style="font-size:12px; color:var(--muted); margin-bottom:10px;">
          폰 앨범에서 정면·좌·우 여러 장을 한꺼번에 선택해 올릴 수 있습니다. 사진을 누르면 크게 확대됩니다.
        </p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:10px;">
          <select id="photoAngleSel" style="width:auto; min-width:110px;">
            <option value="">각도: 자동</option>
            <option value="정면">정면</option>
            <option value="좌측">좌측</option>
            <option value="우측">우측</option>
            <option value="바디">바디</option>
          </select>
          <label class="upload-label-btn upload-before">
            📷 시술 전(BEFORE) 올리기
            <input type="file" accept="image/*" multiple style="display:none;" onchange="handleCustPhotoUpload(${c.id}, 'BEFORE', event)" />
          </label>
          <label class="upload-label-btn upload-after">
            📷 시술 후(AFTER) 올리기
            <input type="file" accept="image/*" multiple style="display:none;" onchange="handleCustPhotoUpload(${c.id}, 'AFTER', event)" />
          </label>
        </div>

        <div class="photo-grid">${photosHtml || '<div style="font-size:12px; color:var(--muted); grid-column:1/-1;">저장된 사진 없음</div>'}</div>

        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:12px; padding-top:12px; border-top:1px solid var(--line);">
          <input type="text" id="baProgInline" value="아미뷰티 1:1 맞춤 케어" placeholder="비교카드 시술명" style="flex:1; min-width:170px;" />
          <button type="button" class="btn" id="aiCompareBtn" onclick="generateAICompareSet(${c.id})">✨ AI 정면·좌·우 비교세트 만들기</button>
          <button type="button" class="btn btn-outline" onclick="generateBACardForCust(${c.id})">2장 수동 비교</button>
        </div>

        <div style="margin-top:14px;">
          <b style="font-size:13px; display:block; margin-bottom:8px;">생성된 전후 비교카드 (${filteredCards.length}장)</b>
          ${baHtml || '<div style="font-size:12px; color:var(--muted);">생성된 비교카드 없음</div>'}
        </div>
      </div>
    `;
  }

  window.onRecTypeChange = function () {
    const isPkg = document.getElementById("recType").value === "package";
    const sesWrap = document.getElementById("recSesWrap");
    const firstWrap = document.getElementById("recUseFirstWrap");
    if (sesWrap) sesWrap.style.display = isPkg ? "block" : "none";
    if (firstWrap) firstWrap.style.display = isPkg ? "block" : "none";
  };

  window.onRecPkgChange = function (cid) {
    const sel = document.getElementById("recPkgId");
    const nameEl = document.getElementById("recName");
    if (!sel || !nameEl) return;
    const c = state.customers.find((x) => x.id === cid);
    const pkg = c && (c.packages || []).find((p) => String(p.id) === String(sel.value));
    if (pkg && (!nameEl.value.trim() || nameEl.dataset.autofilled === "1")) {
      nameEl.value = `${pkg.name} (${pkg.used + 1}/${pkg.total}회차)`;
      nameEl.dataset.autofilled = "1";
    }
  };

  window.onRecMethodChange = function (cid) {
    const m = document.getElementById("recMethod").value;
    const wrap = document.getElementById("splitPayWrap");
    const pkgWrap = document.getElementById("recPkgWrap");
    const prepHint = document.getElementById("recPrepaidHint");
    const amt = document.getElementById("recAmount");
    if (wrap) wrap.style.display = m === "카드+현금" ? "grid" : "none";
    if (pkgWrap) pkgWrap.style.display = m === "회원권 차감" ? "block" : "none";
    if (prepHint) prepHint.style.display = m === "선불액 차감" ? "block" : "none";
    if (m === "회원권 차감") {
      if (amt) amt.value = "0";
      if (cid) window.onRecPkgChange(cid);
    }
  };

  window.syncSplitTotal = function () {
    const ca = parseMoney(document.getElementById("recCardAmt").value);
    const ch = parseMoney(document.getElementById("recCashAmt").value);
    document.getElementById("recAmount").value = formatMoney(ca + ch);
  };

  window.toggleMenuPicker = function () {
    menuPickerOpen = !menuPickerOpen;
    const box = document.getElementById("menuPickerBox");
    if (box) box.style.display = menuPickerOpen ? "block" : "none";
  };

  window.setMenuCat = function (key) {
    activeMenuCat = key;
    const cat = window.AMI_MENU_CATEGORIES.find((c) => c.key === key);
    if (cat && cat.items.length) selectedMenuItem = cat.items[0];
    renderCustomerDetail();
  };

  window.pickMenuItem = function (id) {
    const cat = window.AMI_MENU_CATEGORIES.find((c) => c.key === activeMenuCat);
    selectedMenuItem = cat.items.find((i) => i.id === id) || selectedMenuItem;
    applyMenuToForm(selectedSessionType);
    renderCustomerDetail();
    fillFormFromMenu(selectedSessionType);
  };

  window.applyMenuToForm = function (sesType) {
    selectedSessionType = sesType;
    renderCustomerDetail();
    fillFormFromMenu(sesType);
  };

  function fillFormFromMenu(sesType) {
    if (!selectedMenuItem) return;
    const sesMap = { p1: 1, p3: 3, p5: 5 };
    const cnt = sesMap[sesType] || 1;
    const price = selectedMenuItem[sesType] || 0;
    const recName = document.getElementById("recName");
    const recAmount = document.getElementById("recAmount");
    const recType = document.getElementById("recType");
    const recTotalSes = document.getElementById("recTotalSes");
    const recSesWrap = document.getElementById("recSesWrap");
    if (recName) recName.value = selectedMenuItem.name;
    if (recAmount) recAmount.value = formatMoney(price);
    if (recType) {
      recType.value = cnt > 1 ? "package" : "single";
      if (recSesWrap) recSesWrap.style.display = cnt > 1 ? "block" : "none";
    }
    if (recTotalSes) recTotalSes.value = cnt;
  }

  window.scheduleMemoAutoSave = function (cid) {
    const statusEl = document.getElementById("memoSaveStatus");
    if (statusEl) statusEl.textContent = "입력 중...";
    clearTimeout(memoAutoTimer);
    memoAutoTimer = setTimeout(() => {
      const c = state.customers.find((x) => x.id === cid);
      const field = document.getElementById("memoField");
      if (!c || !field) return;
      c.memo = field.value;
      saveState();
      const nowTxt = new Date().toTimeString().slice(0, 8);
      const stEl = document.getElementById("memoSaveStatus");
      if (stEl) stEl.textContent = `✓ 자동 저장됨 (${nowTxt})`;
    }, 1000);
  };

  window.saveCustMemo = function (cid) {
    clearTimeout(memoAutoTimer);
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.memo = document.getElementById("memoField").value;
    saveState();
    const stEl = document.getElementById("memoSaveStatus");
    if (stEl) stEl.textContent = `✓ 저장됨 (${new Date().toTimeString().slice(0, 8)})`;
    alert("메모가 저장되었습니다.");
  };

  window.adjustPrepaid = function (cid, mode) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    if (mode === "add") {
      document.getElementById("editModalBody").innerHTML = `
        <h3 style="margin-bottom:12px;">💰 선불액 충전 (${escapeHtml(c.name)} 님)</h3>
        <div class="grid-2">
          <div class="field"><label>충전 날짜</label><input type="date" id="apDate" value="${todayISO(0)}" /></div>
          <div class="field"><label>충전 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="apAmount" value="300,000" oninput="formatMoneyInput(this)" /></div>
          <div class="field">
            <label>결제수단 (실매출 반영)</label>
            <select id="apMethod" onchange="document.getElementById('apSplit').style.display = this.value === '카드+현금' ? 'grid' : 'none'">
              <option value="카드">카드</option>
              <option value="현금">현금</option>
              <option value="계좌이체">계좌이체</option>
              <option value="네이버페이">네이버페이</option>
              <option value="카드+현금">카드+현금</option>
            </select>
          </div>
          <div class="field">
            <label>담당 원장</label>
            <select id="apStaff">
              <option value="조서윤 대표원장">조서윤 대표원장</option>
              <option value="강다영 부원장">강다영 부원장</option>
            </select>
          </div>
        </div>
        <div id="apSplit" class="grid-2" style="display:none; margin-bottom:10px;">
          <div class="field"><label>카드 금액</label><input type="text" inputmode="numeric" class="amt-input" id="apCardAmt" value="150,000" oninput="formatMoneyInput(this)" /></div>
          <div class="field"><label>현금 금액</label><input type="text" inputmode="numeric" class="amt-input" id="apCashAmt" value="150,000" oninput="formatMoneyInput(this)" /></div>
        </div>
        <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
          <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
          <button class="btn" onclick="savePrepaidCharge(${c.id})">충전 및 매출 기록</button>
        </div>
      `;
      document.getElementById("editModal").classList.add("open");
      return;
    }

    const isUse = mode === "use";
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">${isUse ? "➖ 선불액 차감" : "✏️ 잔여 선불액 수정"} (${escapeHtml(c.name)} 님)</h3>
      <p style="font-size:12px; color:var(--muted); margin-bottom:10px;">현재 잔여 선불액: <b>${formatMoney(c.prepaid || 0)}원</b></p>
      <div class="field"><label>${isUse ? "차감할 금액 (원)" : "수정 후 잔여 선불액 (원)"}</label><input type="text" inputmode="numeric" class="amt-input" id="apDirectAmt" value="${isUse ? "50,000" : formatMoney(c.prepaid || 0)}" oninput="formatMoneyInput(this)" /></div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="savePrepaidAdjust(${c.id}, '${mode}')">적용</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.savePrepaidAdjust = function (cid, mode) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const val = Math.max(0, parseMoney(document.getElementById("apDirectAmt").value));
    if (mode === "use") {
      if (val > Number(c.prepaid || 0)) {
        alert(`잔여 선불액(${Number(c.prepaid || 0).toLocaleString()}원)보다 큰 금액은 차감할 수 없습니다.`);
        return;
      }
      c.prepaid = Math.max(0, Number(c.prepaid || 0) - val);
    } else {
      c.prepaid = val;
    }
    c.prepaid_history = c.prepaid_history || [];
    c.prepaid_history.unshift({ id: Date.now(), date: todayISO(0), mode, amount: val, balance: c.prepaid });
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.savePrepaidCharge = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const date = document.getElementById("apDate").value || todayISO(0);
    const method = document.getElementById("apMethod").value;
    const cardAmount = method === "카드+현금" ? parseMoney(document.getElementById("apCardAmt").value) : 0;
    const cashAmount = method === "카드+현금" ? parseMoney(document.getElementById("apCashAmt").value) : 0;
    const val = method === "카드+현금" ? (cardAmount + cashAmount) : Math.max(0, parseMoney(document.getElementById("apAmount").value));
    const staff = document.getElementById("apStaff").value;
    if (val <= 0) {
      alert("충전 금액을 1원 이상 입력해 주세요.");
      return;
    }
    c.prepaid = Number(c.prepaid || 0) + val;
    c.prepaid_history = c.prepaid_history || [];
    c.prepaid_history.unshift({ id: Date.now(), date, mode: "add", amount: val, method, balance: c.prepaid });
    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now() + 1,
      date,
      name: `선불액 충전 (+${val.toLocaleString()}원)`,
      amount: val,
      method,
      cardAmount,
      cashAmount,
      transferAmount: 0,
      naverPayAmount: 0,
      staff,
      memo: `충전 후 잔액 ${c.prepaid.toLocaleString()}원`,
      isPrepaidCharge: true
    });
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.saveVisitOrPackage = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const date = document.getElementById("recDate").value || todayISO(0);
    let name = document.getElementById("recName").value.trim();
    const method = document.getElementById("recMethod").value;
    const cardAmount = method === "카드+현금" ? parseMoney(document.getElementById("recCardAmt").value) : 0;
    const cashAmount = method === "카드+현금" ? parseMoney(document.getElementById("recCashAmt").value) : 0;
    const amount = method === "카드+현금" ? (cardAmount + cashAmount) : parseMoney(document.getElementById("recAmount").value);
    const type = document.getElementById("recType").value;
    const totalSes = Math.max(1, Number(document.getElementById("recTotalSes").value || 1));
    const useFirstNow = Boolean(document.getElementById("recUseFirstNow") && document.getElementById("recUseFirstNow").checked);
    const staff = document.getElementById("recStaff").value;
    const memo = document.getElementById("recMemo").value.trim();

    c.visits = c.visits || [];
    c.packages = c.packages || [];

    if (method === "선불액 차감") {
      if (amount <= 0) {
        alert("선불액에서 차감할 금액을 입력해 주세요.");
        return;
      }
      if (amount > Number(c.prepaid || 0)) {
        alert(`잔여 선불액(${Number(c.prepaid || 0).toLocaleString()}원)보다 큰 금액은 차감할 수 없습니다.`);
        return;
      }
    }

    if (type === "single" && method === "회원권 차감") {
      const pkgSel = document.getElementById("recPkgId");
      const pkgId = pkgSel ? pkgSel.value : "";
      const pkg = c.packages.find((p) => String(p.id) === String(pkgId));
      if (!pkg) {
        alert("차감할 보유 회원권이 없습니다. 먼저 회원권을 등록해 주세요.");
        return;
      }
      if (pkg.used >= pkg.total) {
        alert("선택하신 회원권은 이미 모두 사용되었습니다.");
        return;
      }
      pkg.used += 1;
      pkg.used_dates = pkg.used_dates || [];
      pkg.used_dates.push(date);
      if (!name) name = `${pkg.name} (${pkg.used}/${pkg.total}회차 사용)`;
      c.visits.unshift({
        id: Date.now(),
        date,
        name,
        amount: 0,
        method: "회원권 차감",
        cardAmount: 0,
        cashAmount: 0,
        transferAmount: 0,
        naverPayAmount: 0,
        staff,
        memo,
        packageId: pkg.id,
        packageUsedDelta: 1
      });
      recalcLastVisitDate(c);
      saveState();
      renderCustomerList();
      renderCustomerDetail();
      return;
    }

    if (!name) {
      alert("시술 · 관리명을 입력해 주세요.");
      return;
    }

    if (method === "선불액 차감" && amount > 0) {
      c.prepaid = Math.max(0, Number(c.prepaid || 0) - amount);
    }

    if (type === "package") {
      const newPkgId = Date.now();
      const usedInit = useFirstNow ? 1 : 0;
      const usedDatesInit = useFirstNow ? [date] : [];
      c.packages.unshift({ id: newPkgId, name, total: totalSes, used: usedInit, amount, method, date, used_dates: usedDatesInit });
      c.visits.unshift({
        id: newPkgId + 1,
        date,
        name: useFirstNow ? `${name} (${totalSes}회 등록 · 1회차 사용)` : `${name} (${totalSes}회 등록)`,
        amount,
        method,
        cardAmount,
        cashAmount,
        transferAmount: 0,
        naverPayAmount: 0,
        staff,
        memo,
        packageId: useFirstNow ? newPkgId : null,
        packageUsedDelta: useFirstNow ? 1 : 0
      });
    } else {
      c.visits.unshift({
        id: Date.now(),
        date,
        name,
        amount,
        method,
        cardAmount,
        cashAmount,
        transferAmount: 0,
        naverPayAmount: 0,
        staff,
        memo
      });
    }

    recalcLastVisitDate(c);
    saveState();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.deductSession = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const p = (c.packages || []).find((x) => x.id === pid);
    if (p && p.used < p.total) {
      const today = todayISO(0);
      p.used += 1;
      p.used_dates = p.used_dates || [];
      p.used_dates.push(today);
      c.visits = c.visits || [];
      c.visits.unshift({
        id: Date.now(),
        date: today,
        name: `${p.name} (${p.used}/${p.total}회차 사용)`,
        amount: 0,
        method: "회원권 차감",
        cardAmount: 0,
        cashAmount: 0,
        transferAmount: 0,
        naverPayAmount: 0,
        staff: c.staff || "조서윤 대표원장",
        memo: "",
        packageId: p.id,
        packageUsedDelta: 1
      });
      recalcLastVisitDate(c);
      saveState();
      renderCustomerList();
      renderCustomerDetail();
    }
  };

  window.deletePackage = function (cid, pid) {
    if (!confirm("이 회원권을 삭제할까요?")) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.packages = (c.packages || []).filter((p) => p.id !== pid);
    saveState();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.deleteVisit = function (cid, vid) {
    if (!confirm("이 방문/결제 기록을 삭제할까요?\n(회원권 차감·선불액 차감 기록이면 횟수/잔액이 자동 복구됩니다)")) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const target = (c.visits || []).find((v) => v.id === vid);
    if (target) {
      if (target.packageId && Number(target.packageUsedDelta || 0) > 0) {
        const pkg = (c.packages || []).find((p) => String(p.id) === String(target.packageId));
        if (pkg) {
          pkg.used = Math.max(0, Number(pkg.used || 0) - Number(target.packageUsedDelta || 1));
          if (Array.isArray(pkg.used_dates) && target.date) {
            const dIdx = pkg.used_dates.lastIndexOf(target.date);
            if (dIdx >= 0) pkg.used_dates.splice(dIdx, 1);
            else if (pkg.used_dates.length) pkg.used_dates.pop();
          }
        }
      }
      if (cleanMethodName(target.method) === "선불액 차감" && Number(target.amount || 0) > 0) {
        c.prepaid = Number(c.prepaid || 0) + Number(target.amount || 0);
      }
      if (target.isPrepaidCharge && Number(target.amount || 0) > 0) {
        c.prepaid = Math.max(0, Number(c.prepaid || 0) - Number(target.amount || 0));
      }
    }
    c.visits = (c.visits || []).filter((v) => v.id !== vid);
    recalcLastVisitDate(c);
    saveState();
    renderCustomerList();
    renderCustomerDetail();
  };

  // ================= 7곳 전체 수정 모달 (#editModal) =================
  window.closeEditModal = function () {
    document.getElementById("editModal").classList.remove("open");
  };

  window.openEditCustModal = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">✏️ 고객 기본 정보 수정</h3>
      <div class="grid-2">
        <div class="field"><label>고객명 *</label><input type="text" id="ecName" value="${escapeHtml(c.name)}" /></div>
        <div class="field"><label>연락처</label><input type="tel" id="ecPhone" value="${escapeHtml(c.phone)}" /></div>
        <div class="field"><label>등급</label><input type="text" id="ecGrade" value="${escapeHtml(c.grade || "기본등급")}" /></div>
        <div class="field"><label>담당자</label><input type="text" id="ecStaff" value="${escapeHtml(c.staff || "조서윤 대표원장")}" /></div>
        <div class="field"><label>생일</label><input type="text" id="ecBirth" value="${escapeHtml(c.birth || "")}" /></div>
        <div class="field"><label>홍보 사진동의</label><select id="ecConsent"><option value="1" ${c.photo_consent ? "selected" : ""}>예</option><option value="0" ${!c.photo_consent ? "selected" : ""}>아니오</option></select></div>
        <div class="field"><label>포인트</label><input type="text" inputmode="numeric" class="amt-input" id="ecPoints" value="${formatMoney(c.points || 0)}" oninput="formatMoneyInput(this)" /></div>
        <div class="field"><label>미수금</label><input type="text" inputmode="numeric" class="amt-input" id="ecUnpaid" value="${formatMoney(c.unpaid || 0)}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="field"><label>태그 (쉼표 구분)</label><input type="text" id="ecTags" value="${escapeHtml((c.tags || []).join(", "))}" /></div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveEditCust(${c.id})">저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveEditCust = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const name = document.getElementById("ecName").value.trim();
    if (!name) return alert("고객명을 입력해 주세요.");
    c.name = name;
    c.phone = document.getElementById("ecPhone").value.trim();
    c.grade = document.getElementById("ecGrade").value.trim() || "기본등급";
    c.staff = document.getElementById("ecStaff").value.trim();
    c.birth = document.getElementById("ecBirth").value.trim();
    c.photo_consent = document.getElementById("ecConsent").value === "1";
    c.points = parseMoney(document.getElementById("ecPoints").value);
    c.unpaid = parseMoney(document.getElementById("ecUnpaid").value);
    c.tags = document.getElementById("ecTags").value.split(",").map((s) => s.trim()).filter(Boolean);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.deleteCustomer = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    if (!confirm(`'${c.name}' 고객 차트를 완전히 삭제할까요? (복구 불가)`)) return;
    state.customers = state.customers.filter((x) => x.id !== cid);
    selectedCustId = state.customers.length ? state.customers[0].id : null;
    saveState();
    renderChartView();
  };

  window.openEditPackageModal = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    const rem = Math.max(0, Number(p.total || 0) - Number(p.used || 0));
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">✏️ 회원권(횟수권) 수정 · 양도</h3>
      <div class="field"><label>회원권명</label><input type="text" id="epName" value="${escapeHtml(p.name)}" /></div>
      <div class="grid-3">
        <div class="field"><label>총 횟수</label><input type="number" id="epTotal" value="${Number(p.total || 1)}" min="1" /></div>
        <div class="field"><label>사용 횟수</label><input type="number" id="epUsed" value="${Number(p.used || 0)}" min="0" /></div>
        <div class="field"><label>결제 금액</label><input type="text" inputmode="numeric" class="amt-input" id="epAmt" value="${formatMoney(p.amount || 0)}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>등록일</label><input type="date" id="epDate" value="${escapeHtml(p.date || todayISO(0))}" /></div>
        <div class="field"><label>결제수단</label><input type="text" id="epMethod" value="${escapeHtml(p.method || "카드")}" /></div>
      </div>
      ${rem > 0 ? `
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:10px; padding:10px 12px; margin-top:8px;">
        <b style="font-size:12px; color:var(--taupe-dark); display:block; margin-bottom:6px;">🔄 다른 고객에게 남은 ${rem}회 양도</b>
        <div style="display:flex; gap:6px; margin-bottom:6px;">
          <input type="text" id="trSearch" placeholder="받을 고객 이름·연락처 입력..." oninput="searchTransferTarget(${cid})" />
        </div>
        <div id="trTargetList" style="max-height:110px; overflow-y:auto;"></div>
      </div>` : ""}
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveEditPackage(${cid}, ${pid})">저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
    if (rem > 0) window.searchTransferTarget(cid, pid);
  };

  window.searchTransferTarget = function (cid, pid) {
    const inp = document.getElementById("trSearch");
    const box = document.getElementById("trTargetList");
    if (!box) return;
    const q = (inp ? inp.value : "").trim().toLowerCase();
    if (!q) {
      box.innerHTML = '<span style="font-size:11px; color:var(--muted);">양도받을 고객 이름을 검색해 선택하세요.</span>';
      return;
    }
    const list = state.customers.filter((x) => x.id !== cid && ((x.name || "").toLowerCase().includes(q) || (x.phone || "").includes(q))).slice(0, 6);
    box.innerHTML = list.length
      ? list.map((t) => `<div style="display:flex; justify-content:space-between; align-items:center; padding:4px 0; border-bottom:1px solid #eee; font-size:12px;"><span><b>${escapeHtml(t.name)}</b> (${escapeHtml(t.phone || "-")})</span><button type="button" class="btn btn-sm" onclick="transferPackageToCustomer(${cid}, ${pid}, ${t.id})">양도</button></div>`).join("")
      : '<span style="font-size:11px; color:var(--muted);">일치하는 고객이 없습니다.</span>';
  };

  window.transferPackageToCustomer = function (fromCid, pid, toCid) {
    const fromC = state.customers.find((x) => x.id === fromCid);
    const toC = state.customers.find((x) => x.id === toCid);
    const p = fromC && (fromC.packages || []).find((x) => x.id === pid);
    if (!fromC || !toC || !p) return;
    const rem = Math.max(0, Number(p.total || 0) - Number(p.used || 0));
    if (rem <= 0) return alert("양도할 남은 횟수가 없습니다.");
    if (!confirm(`'${p.name}' 남은 ${rem}회를 '${toC.name}'님에게 양도할까요?`)) return;
    const today = todayISO(0);
    p.total = p.used;
    p.transferredTo = toC.name;
    toC.packages = toC.packages || [];
    toC.packages.unshift({ id: Date.now(), name: `${p.name} (${fromC.name}님 양도)`, total: rem, used: 0, amount: 0, method: "양도", date: today, used_dates: [] });
    fromC.visits = fromC.visits || [];
    fromC.visits.unshift({ id: Date.now() + 1, date: today, name: `[양도 출고] ${p.name} (${rem}회 → ${toC.name}님)`, amount: 0, method: "회원권 차감", cardAmount: 0, cashAmount: 0, transferAmount: 0, naverPayAmount: 0, staff: fromC.staff || "조서윤 대표원장", memo: "" });
    toC.visits = toC.visits || [];
    toC.visits.unshift({ id: Date.now() + 2, date: today, name: `[양도 수령] ${p.name} (${rem}회 ← ${fromC.name}님)`, amount: 0, method: "회원권 차감", cardAmount: 0, cashAmount: 0, transferAmount: 0, naverPayAmount: 0, staff: toC.staff || "조서윤 대표원장", memo: "" });
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
    alert(`${toC.name}님에게 ${rem}회 양도가 완료되었습니다.`);
  };

  window.saveEditPackage = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    p.name = document.getElementById("epName").value.trim() || p.name;
    p.total = Math.max(1, Number(document.getElementById("epTotal").value || 1));
    p.used = Math.max(0, Math.min(p.total, Number(document.getElementById("epUsed").value || 0)));
    p.amount = parseMoney(document.getElementById("epAmt").value);
    p.date = document.getElementById("epDate").value || p.date;
    p.method = cleanMethodName(document.getElementById("epMethod").value);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  // ================= v2.9: 횟수권 빠른 조정(+1/-1) & 3종 환불 =================
  window.openAdjustPackageModal = function (cid, pid, dir) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    const isPlus = dir > 0;
    const rem = Math.max(0, Number(p.total || 0) - Number(p.used || 0));
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:10px;">${isPlus ? "➕ 횟수권 추가 / 복구" : "➖ 횟수권 차감"}</h3>
      <p style="font-size:12px; color:var(--muted); margin-bottom:12px;">
        <b>${escapeHtml(p.name)}</b> (현재 ${p.used}/${p.total}회 · 잔여 ${rem}회)
      </p>
      ${isPlus ? `
      <div class="field">
        <label>조정 방식</label>
        <select id="adjPkgKind">
          <option value="undo_use">사용 횟수 되돌리기 (오차감 복구 · 사용 -N)</option>
          <option value="add_total">총 횟수 늘리기 (서비스 증정/연장 · 총 +N)</option>
        </select>
      </div>` : ""}
      <div class="grid-2">
        <div class="field"><label>조정 횟수</label><input type="number" id="adjPkgCnt" value="1" min="1" max="${isPlus ? 20 : Math.max(1, rem)}" /></div>
        <div class="field"><label>날짜</label><input type="date" id="adjPkgDate" value="${todayISO(0)}" /></div>
      </div>
      <div class="field">
        <label>조정 사유</label>
        <select id="adjPkgReasonSel" onchange="if(this.value==='직접 입력'){document.getElementById('adjPkgReasonTxt').style.display='block';}else{document.getElementById('adjPkgReasonTxt').style.display='none';document.getElementById('adjPkgReasonTxt').value=this.value;}">
          ${isPlus
            ? '<option value="오차감 복구">오차감 복구</option><option value="서비스 증정">서비스 증정</option><option value="횟수 연장">횟수 연장</option><option value="직접 입력">직접 입력</option>'
            : '<option value="당일 취소 차감">당일 취소 차감</option><option value="수동 회차 차감">수동 회차 차감</option><option value="직접 입력">직접 입력</option>'
          }
        </select>
        <input type="text" id="adjPkgReasonTxt" style="display:none; margin-top:6px;" placeholder="사유 직접 입력" value="${isPlus ? "오차감 복구" : "당일 취소 차감"}" />
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveAdjustPackage(${cid}, ${pid}, ${dir})">조정 저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveAdjustPackage = function (cid, pid, dir) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    const cnt = Math.max(1, Number(document.getElementById("adjPkgCnt").value || 1));
    const date = document.getElementById("adjPkgDate").value || todayISO(0);
    const reasonSel = document.getElementById("adjPkgReasonSel").value;
    const reasonTxt = document.getElementById("adjPkgReasonTxt").value.trim();
    const reason = reasonSel === "직접 입력" ? (reasonTxt || "수동 조정") : reasonSel;
    let label = "";

    if (dir > 0) {
      const kind = document.getElementById("adjPkgKind").value;
      if (kind === "undo_use") {
        const back = Math.min(Number(p.used || 0), cnt);
        p.used = Math.max(0, Number(p.used || 0) - back);
        p.used_dates = Array.isArray(p.used_dates) ? p.used_dates : [];
        for (let i = 0; i < back; i++) if (p.used_dates.length) p.used_dates.pop();
        label = `[횟수권 복구] ${p.name} (+${back}회 · ${reason})`;
      } else {
        p.total = Number(p.total || 0) + cnt;
        label = `[횟수권 추가] ${p.name} (+${cnt}회 · ${reason})`;
      }
    } else {
      const rem = Math.max(0, Number(p.total || 0) - Number(p.used || 0));
      const useCnt = Math.min(rem, cnt);
      p.used = Number(p.used || 0) + useCnt;
      p.used_dates = Array.isArray(p.used_dates) ? p.used_dates : [];
      for (let i = 0; i < useCnt; i++) p.used_dates.push(date);
      label = `[횟수권 차감] ${p.name} (-${useCnt}회 · ${reason})`;
    }

    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now(),
      date,
      name: label,
      amount: 0,
      method: "회원권 차감",
      cardAmount: 0,
      cashAmount: 0,
      transferAmount: 0,
      naverPayAmount: 0,
      staff: c.staff || "조서윤 대표원장",
      memo: `현재 ${p.used}/${p.total}회 (잔여 ${Math.max(0, p.total - p.used)}회)`
    });
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.openRefundVisitModal = function (cid, vid) {
    const c = state.customers.find((x) => x.id === cid);
    const v = c && (c.visits || []).find((x) => x.id === vid);
    if (!v) return;
    const origMethod = ["카드", "현금", "계좌이체", "네이버페이"].includes(cleanMethodName(v.method)) ? cleanMethodName(v.method) : "카드";
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:10px; color:#b52b4f;">↩ 결제 환불 처리</h3>
      <p style="font-size:12px; color:var(--muted); margin-bottom:12px;">
        원본: <b>${escapeHtml(v.name)}</b> (${escapeHtml(v.date)} · ${formatMoney(v.amount)}원)
      </p>
      <div class="grid-2">
        <div class="field"><label>환불 날짜</label><input type="date" id="rfDate" value="${todayISO(0)}" /></div>
        <div class="field"><label>환불 금액 (원 · 부분환불 수정 가능)</label><input type="text" inputmode="numeric" class="amt-input" id="rfAmount" value="${formatMoney(Math.abs(v.amount || 0))}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>환불 수단 (매출 정산 차감)</label>
          <select id="rfMethod">
            ${["카드", "현금", "계좌이체", "네이버페이"].map((m) => `<option value="${m}" ${m === origMethod ? "selected" : ""}>${m}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>환불 사유</label><input type="text" id="rfReason" placeholder="예: 고객 변심 / 일정 취소" /></div>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn btn-danger" onclick="saveRefundVisit(${cid}, ${vid})">환불 기록 및 매출 차감</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveRefundVisit = function (cid, vid) {
    const c = state.customers.find((x) => x.id === cid);
    const v = c && (c.visits || []).find((x) => x.id === vid);
    if (!v) return;
    const rfAmt = Math.abs(parseMoney(document.getElementById("rfAmount").value));
    if (rfAmt <= 0) return alert("환불 금액을 1원 이상 입력해 주세요.");
    const rfDate = document.getElementById("rfDate").value || todayISO(0);
    const rfMethod = document.getElementById("rfMethod").value;
    const rfReason = document.getElementById("rfReason").value.trim();

    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now(),
      date: rfDate,
      name: `[환불] ${v.name}`,
      amount: -rfAmt,
      method: rfMethod,
      cardAmount: rfMethod === "카드" ? -rfAmt : 0,
      cashAmount: rfMethod === "현금" ? -rfAmt : 0,
      transferAmount: rfMethod === "계좌이체" ? -rfAmt : 0,
      naverPayAmount: rfMethod === "네이버페이" ? -rfAmt : 0,
      staff: v.staff || c.staff || "조서윤 대표원장",
      memo: rfReason || `원결제(${v.date} · ${formatMoney(v.amount)}원) 환불`,
      isRefund: true,
      refundOfVisitId: vid
    });
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.openRefundPackageModal = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    const totalAmt = Number(p.amount || 0);
    const total = Math.max(1, Number(p.total || 1));
    const rem = Math.max(0, total - Number(p.used || 0));
    const rawRemAmt = Math.round(totalAmt * (rem / total));
    const suggested = Math.max(0, rawRemAmt - Math.round(totalAmt * 0.1));
    const origMethod = ["카드", "현금", "계좌이체", "네이버페이"].includes(cleanMethodName(p.method)) ? cleanMethodName(p.method) : "카드";

    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:10px; color:#b52b4f;">↩ 회원권 환불 처리</h3>
      <div class="prepaid-hint-box">
        <b>${escapeHtml(p.name)}</b> (결제 ${formatMoney(totalAmt)}원 · ${p.used}/${total}회 사용 · 잔여 ${rem}회)<br />
        • 잔여 비율 금액: ${formatMoney(rawRemAmt)}원 / 약관 10% 공제 참고액: <b>${formatMoney(suggested)}원</b>
      </div>
      <div class="grid-2">
        <div class="field"><label>환불 날짜</label><input type="date" id="rfDate" value="${todayISO(0)}" /></div>
        <div class="field"><label>실제 환불 금액 (원 · 자유 수정)</label><input type="text" inputmode="numeric" class="amt-input" id="rfAmount" value="${formatMoney(suggested || rawRemAmt)}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>환불 수단</label>
          <select id="rfMethod">
            ${["카드", "현금", "계좌이체", "네이버페이"].map((m) => `<option value="${m}" ${m === origMethod ? "selected" : ""}>${m}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>환불 사유</label><input type="text" id="rfReason" placeholder="예: 개인 사정 중도 환불" /></div>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn btn-danger" onclick="saveRefundPackage(${cid}, ${pid})">회원권 환불 완료 및 매출 차감</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveRefundPackage = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    const rfAmt = Math.abs(parseMoney(document.getElementById("rfAmount").value));
    const rfDate = document.getElementById("rfDate").value || todayISO(0);
    const rfMethod = document.getElementById("rfMethod").value;
    const rfReason = document.getElementById("rfReason").value.trim();

    p.used = p.total;
    p.refunded = true;
    p.refundAmount = rfAmt;
    p.refundDate = rfDate;

    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now(),
      date: rfDate,
      name: `[회원권 환불] ${p.name}`,
      amount: -rfAmt,
      method: rfMethod,
      cardAmount: rfMethod === "카드" ? -rfAmt : 0,
      cashAmount: rfMethod === "현금" ? -rfAmt : 0,
      transferAmount: rfMethod === "계좌이체" ? -rfAmt : 0,
      naverPayAmount: rfMethod === "네이버페이" ? -rfAmt : 0,
      staff: c.staff || "조서윤 대표원장",
      memo: rfReason || `회원권(${p.date} · ${formatMoney(p.amount)}원) 중도 환불`,
      isRefund: true
    });
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.openRefundPrepaidModal = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const curBal = Number(c.prepaid || 0);
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:10px; color:#b52b4f;">↩ 선불액 환불 (${escapeHtml(c.name)} 님)</h3>
      <p style="font-size:12px; color:var(--muted); margin-bottom:12px;">현재 잔여 선불액: <b>${formatMoney(curBal)}원</b></p>
      <div class="grid-2">
        <div class="field"><label>환불 날짜</label><input type="date" id="rfDate" value="${todayISO(0)}" /></div>
        <div class="field"><label>환불 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="rfAmount" value="${formatMoney(curBal)}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>환불 수단</label>
          <select id="rfMethod">
            <option value="계좌이체">계좌이체</option>
            <option value="카드">카드</option>
            <option value="현금">현금</option>
            <option value="네이버페이">네이버페이</option>
          </select>
        </div>
        <div class="field"><label>환불 사유</label><input type="text" id="rfReason" placeholder="예: 잔여 선불액 환급" /></div>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn btn-danger" onclick="saveRefundPrepaid(${cid})">선불 환불 완료 및 매출 차감</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveRefundPrepaid = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const rfAmt = Math.abs(parseMoney(document.getElementById("rfAmount").value));
    if (rfAmt <= 0) return alert("환불 금액을 1원 이상 입력해 주세요.");
    if (rfAmt > Number(c.prepaid || 0)) return alert(`잔여 선불액(${formatMoney(c.prepaid || 0)}원)을 초과할 수 없습니다.`);
    const rfDate = document.getElementById("rfDate").value || todayISO(0);
    const rfMethod = document.getElementById("rfMethod").value;
    const rfReason = document.getElementById("rfReason").value.trim();

    c.prepaid = Math.max(0, Number(c.prepaid || 0) - rfAmt);
    c.prepaid_history = c.prepaid_history || [];
    c.prepaid_history.unshift({ id: Date.now(), date: rfDate, mode: "refund", amount: rfAmt, method: rfMethod, balance: c.prepaid });
    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now() + 1,
      date: rfDate,
      name: `[선불 환불] (-${formatMoney(rfAmt)}원)`,
      amount: -rfAmt,
      method: rfMethod,
      cardAmount: rfMethod === "카드" ? -rfAmt : 0,
      cashAmount: rfMethod === "현금" ? -rfAmt : 0,
      transferAmount: rfMethod === "계좌이체" ? -rfAmt : 0,
      naverPayAmount: rfMethod === "네이버페이" ? -rfAmt : 0,
      staff: c.staff || "조서윤 대표원장",
      memo: rfReason || `선불 환불 후 잔액 ${formatMoney(c.prepaid)}원`,
      isRefund: true
    });
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.openEditVisitModal = function (cid, vid) {
    const c = state.customers.find((x) => x.id === cid);
    const v = c && (c.visits || []).find((x) => x.id === vid);
    if (!v) return;
    const m = cleanMethodName(v.method);
    const isSplit = m === "카드+현금" || m === "복합결제";
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">✏️ 방문 · 시술 · 결제 기록 수정</h3>
      <div class="grid-2">
        <div class="field"><label>날짜</label><input type="date" id="evDate" value="${escapeHtml(v.date || todayISO(0))}" /></div>
        <div class="field"><label>시술명</label><input type="text" id="evName" value="${escapeHtml(v.name)}" /></div>
        <div class="field"><label>총 금액(원)</label><input type="text" inputmode="numeric" class="amt-input" id="evAmt" value="${formatMoney(v.amount || 0)}" oninput="formatMoneyInput(this)" /></div>
        <div class="field">
          <label>결제수단</label>
          <select id="evMethod" onchange="document.getElementById('evSplit').style.display = (this.value === '카드+현금' || this.value === '복합결제') ? 'grid' : 'none'">
            ${["카드", "현금", "계좌이체", "네이버페이", "카드+현금", "복합결제", "회원권 차감", "선불액 차감"].map((opt) => `<option value="${opt}" ${m === opt ? "selected" : ""}>${opt}</option>`).join("")}
          </select>
        </div>
      </div>
      <div id="evSplit" class="grid-2" style="display:${isSplit ? "grid" : "none"}; margin-bottom:10px;">
        <div class="field"><label>카드 금액</label><input type="text" inputmode="numeric" class="amt-input" id="evCardAmt" value="${formatMoney(v.cardAmount || 0)}" oninput="formatMoneyInput(this)" /></div>
        <div class="field"><label>현금 금액</label><input type="text" inputmode="numeric" class="amt-input" id="evCashAmt" value="${formatMoney(v.cashAmount || 0)}" oninput="formatMoneyInput(this)" /></div>
        <div class="field"><label>계좌이체 금액</label><input type="text" inputmode="numeric" class="amt-input" id="evTransAmt" value="${formatMoney(v.transferAmount || 0)}" oninput="formatMoneyInput(this)" /></div>
        <div class="field"><label>네이버페이 금액</label><input type="text" inputmode="numeric" class="amt-input" id="evNaverAmt" value="${formatMoney(v.naverPayAmount || 0)}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="field"><label>담당 원장</label><input type="text" id="evStaff" value="${escapeHtml(v.staff || "")}" /></div>
      <div class="field"><label>관리 메모</label><textarea id="evMemo" class="big-memo" rows="3">${escapeHtml(v.memo || "")}</textarea></div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveEditVisit(${cid}, ${vid})">저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveEditVisit = function (cid, vid) {
    const c = state.customers.find((x) => x.id === cid);
    const v = c && (c.visits || []).find((x) => x.id === vid);
    if (!v) return;
    const oldMethod = cleanMethodName(v.method);
    const oldAmt = Number(v.amount || 0);
    const newMethod = document.getElementById("evMethod").value;
    let newAmt = parseMoney(document.getElementById("evAmt").value);
    let cardA = 0, cashA = 0, transA = 0, naverA = 0;
    if (newMethod === "카드+현금" || newMethod === "복합결제") {
      cardA = parseMoney(document.getElementById("evCardAmt").value);
      cashA = parseMoney(document.getElementById("evCashAmt").value);
      transA = parseMoney(document.getElementById("evTransAmt").value);
      naverA = parseMoney(document.getElementById("evNaverAmt").value);
      newAmt = cardA + cashA + transA + naverA;
    }

    // 선불액 차감 변동분 자동 보정
    let deltaPrepaid = 0;
    if (oldMethod === "선불액 차감") deltaPrepaid += oldAmt;
    if (newMethod === "선불액 차감") deltaPrepaid -= newAmt;
    if (Number(c.prepaid || 0) + deltaPrepaid < 0) {
      alert(`잔여 선불액이 부족합니다. (필요 금액 초과)`);
      return;
    }
    c.prepaid = Number(c.prepaid || 0) + deltaPrepaid;

    v.date = document.getElementById("evDate").value || v.date;
    v.name = document.getElementById("evName").value.trim() || v.name;
    v.method = newMethod;
    v.cardAmount = cardA;
    v.cashAmount = cashA;
    v.transferAmount = transA;
    v.naverPayAmount = naverA;
    v.amount = newAmt;
    v.staff = document.getElementById("evStaff").value.trim();
    v.memo = document.getElementById("evMemo").value.trim();
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.openEditBACardModal = function (cid, cardId) {
    const c = state.customers.find((x) => x.id === cid);
    const b = c && (c.ba_cards || []).find((x) => x.id === cardId);
    if (!b) return;
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">✏️ 전후 비교카드 정보 수정</h3>
      <div class="field"><label>시술명 / 제목</label><input type="text" id="ebProg" value="${escapeHtml(b.prog)}" /></div>
      <div class="grid-2">
        <div class="field"><label>각도 라벨</label><input type="text" id="ebAngle" value="${escapeHtml(b.angle || "")}" placeholder="예: 정면 전체" /></div>
        <div class="field"><label>날짜</label><input type="date" id="ebDate" value="${escapeHtml(b.date || todayISO(0))}" /></div>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveEditBACard(${cid}, ${cardId})">저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveEditBACard = function (cid, cardId) {
    const c = state.customers.find((x) => x.id === cid);
    const b = c && (c.ba_cards || []).find((x) => x.id === cardId);
    if (!b) return;
    b.prog = document.getElementById("ebProg").value.trim() || b.prog;
    b.angle = document.getElementById("ebAngle").value.trim();
    b.date = document.getElementById("ebDate").value || b.date;
    saveState();
    closeEditModal();
    renderCustomerDetail();
  };

  window.deleteBACard = function (cid, cardId) {
    if (!confirm("이 비교카드를 삭제할까요?")) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.ba_cards = (c.ba_cards || []).filter((x) => x.id !== cardId);
    saveState();
    renderCustomerDetail();
  };

  // ================= 고객 사진첩 업로드 · 확대 뷰어 · AI 3각도 정렬 =================
  function compressPhotoFile(file, maxW = 1280, quality = 0.84) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const ratio = Math.min(1, maxW / img.width);
          const w = Math.round(img.width * ratio);
          const h = Math.round(img.height * ratio);
          const cv = document.createElement("canvas");
          cv.width = w;
          cv.height = h;
          cv.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  window.handleCustPhotoUpload = async function (cid, tag, event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const angle = (document.getElementById("photoAngleSel") && document.getElementById("photoAngleSel").value) || "";
    const targetDate = selectedVisitDate !== "ALL" ? selectedVisitDate : todayISO(0);
    try {
      setCloudBadge(`☁️ 사진 ${files.length}장 업로드 중...`);
      c.photos = c.photos || [];
      for (let i = 0; i < files.length; i++) {
        const compressedUrl = await compressPhotoFile(files[i]);
        const cloudUrl = await uploadMediaToCloud(compressedUrl, "jpg");
        const newPhoto = { id: Date.now() + i, tag, angle, date: targetDate, url: cloudUrl };
        c.photos.unshift(newPhoto);
        if (tag === "BEFORE") pickedBeforeId = newPhoto.id;
        if (tag === "AFTER") pickedAfterId = newPhoto.id;
      }
      saveState();
      renderCustomerDetail();
    } catch (err) {
      alert("사진 업로드 중 오류가 발생했습니다: " + (err.message || err));
    }
  };

  window.togglePhotoPick = function (pid, tag) {
    if (tag === "BEFORE") pickedBeforeId = pickedBeforeId === pid ? null : pid;
    else pickedAfterId = pickedAfterId === pid ? null : pid;
    renderCustomerDetail();
  };

  window.deleteCustPhoto = function (cid, pid) {
    if (!confirm("이 사진을 삭제할까요?")) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.photos = (c.photos || []).filter((p) => p.id !== pid);
    if (pickedBeforeId === pid) pickedBeforeId = null;
    if (pickedAfterId === pid) pickedAfterId = null;
    saveState();
    closePhotoViewer();
    renderCustomerDetail();
  };

  // 전체화면 사진 확대 뷰어 모달
  window.openPhotoViewer = function (cid, kind, itemId) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const list = kind === "photo"
      ? (c.photos || []).map((p) => ({ kind: "photo", cid, id: p.id, url: p.url, title: `${p.tag}${p.angle ? " · " + p.angle : ""}`, date: p.date, raw: p }))
      : (c.ba_cards || []).map((b) => ({ kind: "ba", cid, id: b.id, url: b.url, title: `${b.prog}${b.angle ? " (" + b.angle + ")" : ""}`, date: b.date, raw: b }));
    photoViewerList = list;
    const idx = list.findIndex((x) => x.id === itemId);
    photoViewerIdx = idx >= 0 ? idx : 0;
    photoZoomed = false;
    renderPhotoViewerModal();
    document.getElementById("photoViewerModal").classList.add("open");
  };

  function renderPhotoViewerModal() {
    const item = photoViewerList[photoViewerIdx];
    if (!item) return;
    const editBtn = item.kind === "photo"
      ? `<button type="button" class="btn btn-sm btn-outline" onclick="openEditPhotoModal(${item.cid}, ${item.id})">✏️ 수정</button>
         <button type="button" class="btn btn-sm btn-danger" onclick="deleteCustPhoto(${item.cid}, ${item.id})">🗑 삭제</button>`
      : `<button type="button" class="btn btn-sm btn-kakao" onclick="shareBACard(${item.cid}, ${item.id})">💬 카톡 보내기</button>
         <button type="button" class="btn btn-sm btn-outline" onclick="closePhotoViewer(); openEditBACardModal(${item.cid}, ${item.id})">✏️ 수정</button>
         <button type="button" class="btn btn-sm btn-danger" onclick="closePhotoViewer(); deleteBACard(${item.cid}, ${item.id})">🗑 삭제</button>`;

    document.getElementById("photoViewerBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px; flex-wrap:wrap;">
        <b>${escapeHtml(item.title)} (${escapeHtml(item.date || "")})</b>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-outline" onclick="togglePhotoZoom()">${photoZoomed ? "🔍 원래 크기" : "🔍 크게 확대"}</button>
          <a class="btn btn-sm btn-outline" href="${item.url}" download="amibeauty_${item.id}.jpg">📱 폰에 저장</a>
          ${editBtn}
          <button type="button" class="btn btn-sm" onclick="closePhotoViewer()">닫기</button>
        </div>
      </div>
      <div class="zoom-wrap">
        <img src="${item.url}" class="${photoZoomed ? "zoomed" : ""}" onclick="togglePhotoZoom()" alt="확대 사진" />
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="btn btn-outline" onclick="stepPhotoViewer(-1)">◀ 이전</button>
        <span style="font-size:12px; color:var(--muted);">${photoViewerIdx + 1} / ${photoViewerList.length} (사진 터치 시 확대/축소)</span>
        <button type="button" class="btn btn-outline" onclick="stepPhotoViewer(1)">다음 ▶</button>
      </div>
    `;
  }

  window.togglePhotoZoom = function () {
    photoZoomed = !photoZoomed;
    renderPhotoViewerModal();
  };

  window.stepPhotoViewer = function (dir) {
    if (!photoViewerList.length) return;
    photoViewerIdx = (photoViewerIdx + dir + photoViewerList.length) % photoViewerList.length;
    photoZoomed = false;
    renderPhotoViewerModal();
  };

  window.closePhotoViewer = function () {
    document.getElementById("photoViewerModal").classList.remove("open");
  };

  window.openEditPhotoModal = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.photos || []).find((x) => x.id === pid);
    if (!p) return;
    closePhotoViewer();
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">✏️ 사진 정보 수정</h3>
      <div class="grid-3">
        <div class="field"><label>구분</label><select id="epTag"><option value="BEFORE" ${p.tag === "BEFORE" ? "selected" : ""}>BEFORE</option><option value="AFTER" ${p.tag === "AFTER" ? "selected" : ""}>AFTER</option></select></div>
        <div class="field"><label>각도</label><input type="text" id="epAngle" value="${escapeHtml(p.angle || "")}" placeholder="정면/좌측/우측" /></div>
        <div class="field"><label>날짜</label><input type="date" id="epPDate" value="${escapeHtml(p.date || todayISO(0))}" /></div>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveEditPhoto(${cid}, ${pid})">저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveEditPhoto = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.photos || []).find((x) => x.id === pid);
    if (!p) return;
    p.tag = document.getElementById("epTag").value;
    p.angle = document.getElementById("epAngle").value.trim();
    p.date = document.getElementById("epPDate").value || p.date;
    saveState();
    closeEditModal();
    renderCustomerDetail();
  };

  // 옆방 AI 68점 얼굴 랜드마크 정면·좌·우 비교세트 생성
  window.generateAICompareSet = async function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const photos = c.photos || [];
    const beforeUrls = photos.filter((p) => p.tag === "BEFORE").map((p) => p.url);
    const afterUrls = photos.filter((p) => p.tag === "AFTER").map((p) => p.url);
    if (!beforeUrls.length || !afterUrls.length) {
      alert("시술 전(BEFORE) 사진과 시술 후(AFTER) 사진을 각각 1장 이상 올려주세요.");
      return;
    }
    const prog = (document.getElementById("baProgInline").value || "").trim() || "아미뷰티 1:1 맞춤 케어";
    const btn = document.getElementById("aiCompareBtn");
    if (btn) { btn.disabled = true; btn.textContent = "AI 정면·좌·우 정렬 생성 중..."; }
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/crm/ai-compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: state.pin || "7972", beforeUrls, afterUrls, prog })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const cards = data.cards || [];
      if (!cards.length) throw new Error("생성된 비교사진이 없습니다.");
      c.ba_cards = c.ba_cards || [];
      const today = todayISO(0);
      cards.reverse().forEach((item, idx) => {
        c.ba_cards.unshift({
          id: Date.now() + idx,
          prog,
          angle: item.angle || "AI 정렬",
          url: `${ICLOUD_API_BASE}${item.url}`,
          date: today
        });
      });
      saveState();
      renderCustomerDetail();
      alert(`AI 정면·좌·우 정렬 비교사진 ${cards.length}장이 생성되었습니다!`);
    } catch (err) {
      alert("AI 비교세트 생성 중 오류가 발생했습니다: " + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "✨ AI 정면·좌·우 비교세트 만들기"; }
    }
  };

  function drawCover(ctx, img, x, y, w, h) {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
  }

  window.generateBACardForCust = async function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const photos = c.photos || [];
    const bPhoto = photos.find((p) => p.id === pickedBeforeId) || photos.find((p) => p.tag === "BEFORE");
    const aPhoto = photos.find((p) => p.id === pickedAfterId) || photos.find((p) => p.tag === "AFTER");
    if (!bPhoto || !aPhoto) {
      alert("사진첩에서 시술 전(BEFORE) 1장과 시술 후(AFTER) 1장을 먼저 올리거나 선택해 주세요.");
      return;
    }
    const prog = (document.getElementById("baProgInline").value || "").trim() || "아미뷰티 맞춤 케어";
    const [bImg, aImg] = await Promise.all([loadImageUrl(bPhoto.url), loadImageUrl(aPhoto.url)]);

    const cv = document.createElement("canvas");
    cv.width = 1600;
    cv.height = 900;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#36302d";
    ctx.fillRect(0, 0, 1600, 900);
    ctx.fillStyle = "#221e1c";
    ctx.fillRect(0, 0, 1600, 118);

    ctx.fillStyle = "#eee0c6";
    ctx.font = "bold 36px 'Malgun Gothic', sans-serif";
    ctx.fillText("AMI BEAUTY CENTER", 48, 58);
    ctx.fillStyle = "#cdc6be";
    ctx.font = "20px 'Malgun Gothic', sans-serif";
    ctx.fillText(`1:1 맞춤 케어 전후 비교  |  ${prog}`, 48, 94);

    drawCover(ctx, bImg, 48, 148, 738, 660);
    drawCover(ctx, aImg, 814, 148, 738, 660);

    ctx.fillStyle = "#1e1b19";
    ctx.fillRect(68, 168, 150, 44);
    ctx.fillStyle = "#a67c52";
    ctx.fillRect(834, 168, 150, 44);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("BEFORE", 95, 198);
    ctx.fillText("AFTER", 865, 198);

    ctx.fillStyle = "#d2cbc4";
    ctx.font = "18px 'Malgun Gothic', sans-serif";
    ctx.fillText(`${c.name} 님 케어 기록  ·  아미뷰티센터 (053-475-7972)`, 48, 862);

    const cardDataUrl = cv.toDataURL("image/jpeg", 0.88);
    const cardCloudUrl = await uploadMediaToCloud(cardDataUrl, "jpg");
    c.ba_cards = c.ba_cards || [];
    c.ba_cards.unshift({ id: Date.now(), prog, url: cardCloudUrl, date: todayISO(0) });
    saveState();
    renderCustomerDetail();
  };

  window.shareBACard = async function (cid, cardId) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const card = (c.ba_cards || []).find((b) => b.id === cardId);
    if (!card) return;
    try {
      let blob;
      if (card.url.startsWith("data:")) {
        const parts = card.url.split(",");
        const bin = atob(parts[1]);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        blob = new Blob([arr], { type: "image/jpeg" });
      } else {
        const resp = await fetch(card.url);
        blob = await resp.blob();
      }
      const fileName = `amibeauty_${c.name}_비교사진.jpg`;
      const file = new File([blob], fileName, { type: "image/jpeg" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "아미뷰티 전후 비교사진",
          text: `${c.name}님 오늘 케어 전후 비교사진입니다 :)`
        });
        return;
      }
      const a = document.createElement("a");
      a.href = card.url;
      a.download = fileName;
      a.click();
      alert("PC에서는 이미지가 다운로드되었습니다.\n카카오톡 PC 창에 그대로 끌어다 놓으시면 바로 전송됩니다.");
    } catch (err) {
      if (err && err.name === "AbortError") return;
      alert("공유 중 오류가 발생했습니다: " + (err.message || err));
    }
  };

  // ================= 상담 포트폴리오 (수정 · 삭제 지원) =================
  const DEFAULT_PORTFOLIO = [
    { id: "pf1", title: "이중턱 · 턱선 V라인 집중", cat: "이중턱·턱선", dev: "티리온X 온다", img: "assets/portfolio/ai_front_lower.jpg", note: "AI 68점 정밀 정렬 · 하관 이중턱 라인 변화 비교" },
    { id: "pf2", title: "정면 얼굴 전체 윤곽 리프팅", cat: "리프팅·윤곽", dev: "티리온X 온다", img: "assets/portfolio/ai_front_full.jpg", note: "정면 눈높이·턱선 비율 자동 정렬 전후 비교" },
    { id: "pf3", title: "좌45도 턱선 · 심부볼 라인", cat: "이중턱·턱선", dev: "티리온X 온다", img: "assets/portfolio/ai_left45.jpg", note: "좌측 45도 턱선 경계 및 볼처짐 개선 비교" },
    { id: "pf4", title: "우45도 윤곽 · 탄력 리프팅", cat: "리프팅·윤곽", dev: "티리온X 온다", img: "assets/portfolio/ai_right45.jpg", note: "우측 45도 하관 리프팅 라인 비교" },
    { id: "pf5", title: "윤곽 · 피부결 토탈 케어 1", cat: "리프팅·윤곽", dev: "엑스터", img: "assets/portfolio/ba_01.jpg", note: "피부 탄력 및 윤곽 라인 맞춤 관리 사례" },
    { id: "pf6", title: "모공 · 광채 피부결 개선 2", cat: "모공·피부결", dev: "셀룩스", img: "assets/portfolio/ba_02.jpg", note: "모공 타이트닝 및 맑은 피부톤 관리 사례" },
    { id: "pf7", title: "이중턱 · 턱선 슬림 케어 3", cat: "이중턱·턱선", dev: "티리온X 온다", img: "assets/portfolio/ba_03.jpg", note: "고주파·초음파 복합 턱선 집중 케어" },
    { id: "pf8", title: "수분 · 진정 물광 케어 4", cat: "모공·피부결", dev: "하이드론에어", img: "assets/portfolio/ba_04.jpg", note: "건조·홍조 피부 진정 및 수분 채움 관리" },
    { id: "pf9", title: "바디 라인 · 탄력 슬림 5", cat: "바디·슬림", dev: "티리온X 온다", img: "assets/portfolio/ba_05.jpg", note: "바디 국소 부위 슬림 및 탄력 집중 케어" },
    { id: "pf10", title: "눈매 · 스페셜 포인트 케어 6", cat: "눈매·스페셜", dev: "플라즈마", img: "assets/portfolio/ba_06.jpg", note: "국소 부위 집중 플라즈마 스페셜 케어" }
  ];
  let pfCatFilter = "전체";
  let pfDevFilter = "전체";
  let pfFilteredIds = [];
  let pfViewerIndex = 0;

  function getAllPortfolio() {
    return [...(state.portfolio || []), ...DEFAULT_PORTFOLIO];
  }

  window.renderPortfolioView = function () {
    const cats = ["전체", "이중턱·턱선", "리프팅·윤곽", "모공·피부결", "바디·슬림", "눈매·스페셜"];
    const devs = ["전체", "티리온X 온다", "엑스터", "셀룩스", "하이드론에어", "플라즈마"];

    document.getElementById("pfCatChips").innerHTML = cats
      .map((c) => `<button type="button" class="m-cat-btn ${pfCatFilter === c ? "active" : ""}" onclick="setPfFilter('cat', '${c}')">${c}</button>`)
      .join("");
    document.getElementById("pfDevChips").innerHTML = devs
      .map((d) => `<button type="button" class="m-cat-btn ${pfDevFilter === d ? "active" : ""}" onclick="setPfFilter('dev', '${d}')">${d}</button>`)
      .join("");

    const list = getAllPortfolio().filter(
      (item) => (pfCatFilter === "전체" || item.cat === pfCatFilter) && (pfDevFilter === "전체" || item.dev === pfDevFilter)
    );
    pfFilteredIds = list.map((x) => x.id);

    document.getElementById("pfGrid").innerHTML =
      list
        .map((item) => `
      <div class="pf-card" onclick="openPfViewer('${item.id}')">
        <img src="${item.img}" alt="${escapeHtml(item.title)}" />
        <div class="pf-card-body">
          <div class="pf-tags">
            <span class="pf-tag">${escapeHtml(item.cat)}</span>
            <span class="pf-tag" style="background:#fdf0f3; color:#b52b4f;">${escapeHtml(item.dev)}</span>
          </div>
          <b>${escapeHtml(item.title)}</b>
          <span style="font-size:12px; color:var(--muted);">${escapeHtml(item.note)}</span>
        </div>
      </div>`)
        .join("") || '<div class="card" style="grid-column:1/-1; text-align:center; color:var(--muted);">선택한 조건의 상담 사진이 없습니다.</div>';
  };

  window.setPfFilter = function (kind, val) {
    if (kind === "cat") pfCatFilter = val;
    if (kind === "dev") pfDevFilter = val;
    renderPortfolioView();
  };

  window.openPfViewer = function (id) {
    const idx = pfFilteredIds.indexOf(id);
    pfViewerIndex = idx >= 0 ? idx : 0;
    renderPfViewerModal();
    document.getElementById("pfViewerModal").classList.add("open");
  };

  function renderPfViewerModal() {
    const all = getAllPortfolio();
    const id = pfFilteredIds[pfViewerIndex];
    const item = all.find((x) => x.id === id) || all[0];
    if (!item) return;
    const isCustom = String(item.id).startsWith("custom_");
    document.getElementById("pfViewerBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px; flex-wrap:wrap;">
        <div>
          <span class="pf-tag">${escapeHtml(item.cat)}</span>
          <span class="pf-tag" style="background:#fdf0f3; color:#b52b4f;">${escapeHtml(item.dev)}</span>
        </div>
        <div style="display:flex; gap:6px;">
          ${isCustom ? `<button type="button" class="btn btn-sm btn-outline" onclick="openEditPortfolioModal('${item.id}')">✏️ 수정</button><button type="button" class="btn btn-sm btn-danger" onclick="deleteCustomPortfolio('${item.id}')">🗑 삭제</button>` : ""}
          <button type="button" class="btn btn-sm btn-outline" onclick="closePfViewer()">닫기</button>
        </div>
      </div>
      <img src="${item.img}" alt="${escapeHtml(item.title)}" style="width:100%; max-height:62vh; object-fit:contain; border-radius:10px; background:#1c1917; margin-bottom:12px;" />
      <h3 style="font-size:18px; color:var(--taupe-dark); margin-bottom:4px;">${escapeHtml(item.title)}</h3>
      <p style="font-size:13px; color:var(--muted); margin-bottom:14px;">${escapeHtml(item.note)}</p>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="btn btn-outline" onclick="stepPfViewer(-1)">◀ 이전 사진</button>
        <span style="font-size:12px; color:var(--muted);">${pfViewerIndex + 1} / ${pfFilteredIds.length}</span>
        <button type="button" class="btn btn-outline" onclick="stepPfViewer(1)">다음 사진 ▶</button>
      </div>
    `;
  }

  window.stepPfViewer = function (dir) {
    if (!pfFilteredIds.length) return;
    pfViewerIndex = (pfViewerIndex + dir + pfFilteredIds.length) % pfFilteredIds.length;
    renderPfViewerModal();
  };

  window.closePfViewer = function () {
    document.getElementById("pfViewerModal").classList.remove("open");
  };

  window.openPfAddModal = function () {
    document.getElementById("pfNewTitle").value = "";
    document.getElementById("pfNewNote").value = "";
    document.getElementById("pfNewFile").value = "";
    document.getElementById("pfAddModal").classList.add("open");
  };
  window.closePfAddModal = function () {
    document.getElementById("pfAddModal").classList.remove("open");
  };

  window.saveNewPortfolio = async function () {
    const title = document.getElementById("pfNewTitle").value.trim();
    const cat = document.getElementById("pfNewCat").value;
    const dev = document.getElementById("pfNewDev").value;
    const note = document.getElementById("pfNewNote").value.trim() || `${cat} · ${dev} 상담 사례`;
    const file = document.getElementById("pfNewFile").files[0];
    if (!title || !file) {
      alert("제목과 사진을 선택해 주세요.");
      return;
    }
    const imgData = await compressPhotoFile(file, 1000, 0.82);
    const cloudImgUrl = await uploadMediaToCloud(imgData, "jpg");
    state.portfolio = state.portfolio || [];
    state.portfolio.unshift({ id: "custom_" + Date.now(), title, cat, dev, img: cloudImgUrl, note });
    saveState();
    closePfAddModal();
    renderPortfolioView();
  };

  window.openEditPortfolioModal = function (id) {
    const item = (state.portfolio || []).find((x) => x.id === id);
    if (!item) return;
    closePfViewer();
    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:12px;">✏️ 상담 포트폴리오 수정</h3>
      <div class="field"><label>제목</label><input type="text" id="epfTitle" value="${escapeHtml(item.title)}" /></div>
      <div class="grid-2">
        <div class="field"><label>부위 · 시술별</label><input type="text" id="epfCat" value="${escapeHtml(item.cat)}" /></div>
        <div class="field"><label>기계 · 장비별</label><input type="text" id="epfDev" value="${escapeHtml(item.dev)}" /></div>
      </div>
      <div class="field"><label>상담 설명</label><input type="text" id="epfNote" value="${escapeHtml(item.note)}" /></div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button class="btn" onclick="saveEditPortfolio('${id}')">저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveEditPortfolio = function (id) {
    const item = (state.portfolio || []).find((x) => x.id === id);
    if (!item) return;
    item.title = document.getElementById("epfTitle").value.trim() || item.title;
    item.cat = document.getElementById("epfCat").value.trim() || item.cat;
    item.dev = document.getElementById("epfDev").value.trim() || item.dev;
    item.note = document.getElementById("epfNote").value.trim();
    saveState();
    closeEditModal();
    renderPortfolioView();
  };

  window.deleteCustomPortfolio = function (id) {
    if (!confirm("이 상담 사진을 삭제할까요?")) return;
    state.portfolio = (state.portfolio || []).filter((x) => x.id !== id);
    saveState();
    closePfViewer();
    renderPortfolioView();
  };

  // ================= 일/월/기간 매출 정산판 · 상세표 · 엑셀 · 재방문 알림 (v2.7) =================
  function getSalesRangeBounds(preset) {
    const today = todayISO(0);
    const d = parseLocalISO(today);
    if (preset === "today") return [today, today];
    if (preset === "yesterday") {
      const y = todayISO(-1);
      return [y, y];
    }
    if (preset === "week") {
      const sun = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
      return [formatLocalDate(sun), today];
    }
    if (preset === "month") return [today.slice(0, 7) + "-01", today];
    if (preset === "prev_month") {
      const firstPrev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
      const lastPrev = new Date(d.getFullYear(), d.getMonth(), 0);
      return [formatLocalDate(firstPrev), formatLocalDate(lastPrev)];
    }
    if (preset === "all") return ["", ""];
    return [salesStartDate, salesEndDate];
  }

  window.setSalesPreset = function (preset) {
    salesPreset = preset;
    const [s, e] = getSalesRangeBounds(preset);
    salesStartDate = s;
    salesEndDate = e;
    renderSalesAndFollowup();
  };

  window.applySalesDateRange = function () {
    const f = document.getElementById("salesFrom");
    const t = document.getElementById("salesTo");
    salesPreset = "custom";
    salesStartDate = f ? f.value : "";
    salesEndDate = t ? t.value : "";
    renderSalesAndFollowup();
  };

  let lastSalesRows = [];

  window.downloadSalesCsv = function () {
    if (!lastSalesRows.length) {
      alert("선택한 기간에 내보낼 내역이 없습니다.");
      return;
    }
    const header = ["날짜", "고객명", "시술·관리명", "결제수단", "실매출금액", "차감금액", "담당원장", "메모"];
    const escCsv = (val) => `"${String(val || "").replace(/"/g, '""')}"`;
    const lines = [header.map(escCsv).join(",")];
    lastSalesRows.forEach((r) => {
      lines.push([r.date, r.custName, r.name, r.methodDisplay, r.realTotal, r.deductAmt, r.staff, r.memo].map(escCsv).join(","));
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `amibeauty_매출_${salesStartDate || "전체"}_${salesEndDate || "전체"}.csv`;
    a.click();
  };

  function renderSalesAndFollowup() {
    const sBox = document.getElementById("salesSummaryBox");
    const fBox = document.getElementById("followupBox");
    if (!sBox || !fBox) return;

    if (!salesStartDate && !salesEndDate && salesPreset === "month") {
      const [s, e] = getSalesRangeBounds("month");
      salesStartDate = s;
      salesEndDate = e;
    }

    const today = todayISO(0);
    let todayReal = 0;
    let periodReal = 0;
    let allReal = 0;
    let periodDeductAmt = 0;
    let periodDeductCnt = 0;
    const byMethod = { "카드": 0, "현금": 0, "계좌이체": 0, "네이버페이": 0, "미수금": 0 };
    const byStaff = {}; // { staff: { cnt, amt } }
    const rows = [];

    const todayMs = parseLocalISO(today).getTime();
    const followups = [];

    state.customers.forEach((c) => {
      let lastDate = c.last_visit_date || "";
      (c.visits || []).forEach((v) => {
        const bd = calcRealBreakdown(v);
        const m = cleanMethodName(v.method);
        const vDate = v.date || "";
        allReal += bd.realTotal;
        if (vDate === today) todayReal += bd.realTotal;

        const inRange = (!salesStartDate || vDate >= salesStartDate) && (!salesEndDate || vDate <= salesEndDate);
        if (inRange) {
          periodReal += bd.realTotal;
          byMethod["카드"] += bd.card;
          byMethod["현금"] += bd.cash;
          byMethod["계좌이체"] += bd.transfer;
          byMethod["네이버페이"] += bd.naverPay;
          byMethod["미수금"] += bd.unpaid;

          const isDeduct = m === "회원권 차감" || m === "선불액 차감" || m === "포인트 차감";
          const deductAmt = Number(v.deductAmount || 0) > 0 ? Number(v.deductAmount) : (isDeduct ? Number(v.amount || 0) : 0);
          if (deductAmt > 0 || isDeduct) {
            periodDeductCnt += 1;
            periodDeductAmt += deductAmt;
          }
          const st = v.staff || "미지정";
          if (!byStaff[st]) byStaff[st] = { cnt: 0, amt: 0 };
          byStaff[st].cnt += 1;
          byStaff[st].amt += bd.realTotal;

          rows.push({
            cid: c.id,
            custName: c.name,
            date: vDate,
            name: v.name || "",
            methodDisplay: formatMethodDetail(v),
            realTotal: bd.realTotal,
            deductAmt,
            staff: st,
            memo: v.memo || ""
          });
        }
        if (vDate && vDate > lastDate) lastDate = vDate;
      });

      const rem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
      const daysDiff = lastDate ? Math.floor((todayMs - parseLocalISO(lastDate).getTime()) / 86400000) : 0;
      if (rem === 1 || (lastDate && daysDiff >= 14 && daysDiff <= 180)) {
        const reason = rem === 1 ? "잔여 회원권 1회" : `마지막 방문 ${daysDiff}일 경과`;
        followups.push({ name: c.name, phone: c.phone, reason, id: c.id });
      }
    });

    rows.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.realTotal - a.realTotal);
    lastSalesRows = rows;

    const presets = [
      { k: "today", label: "오늘" },
      { k: "yesterday", label: "어제" },
      { k: "week", label: "이번 주" },
      { k: "month", label: "이번 달" },
      { k: "prev_month", label: "지난 달" },
      { k: "all", label: "전체" }
    ];
    const presetHtml = presets
      .map((p) => `<button type="button" class="c-filter-btn ${salesPreset === p.k ? "active" : ""}" onclick="setSalesPreset('${p.k}')">${p.label}</button>`)
      .join("");

    const rangeTitle = salesStartDate || salesEndDate ? `${salesStartDate || "처음"} ~ ${salesEndDate || "오늘"}` : "전체 기간";
    const methodHtml = Object.entries(byMethod)
      .map(([k, v]) => `<div class="stat-box"><span>${escapeHtml(k)}</span><b>${v.toLocaleString()}원</b></div>`)
      .join("");
    const staffTxt = Object.entries(byStaff)
      .map(([k, info]) => `${escapeHtml(k)} <b>${info.cnt}건 · ${info.amt.toLocaleString()}원</b>`)
      .join(" &nbsp;|&nbsp; ") || "선택 기간 기록 없음";

    const tableRowsHtml = rows.slice(0, 150).map((r) => `
      <tr>
        <td>${escapeHtml(r.date)}</td>
        <td><span class="sales-cust-link" onclick="jumpToCustomer(${r.cid})">${escapeHtml(r.custName)}</span></td>
        <td>${escapeHtml(r.name)}</td>
        <td>${r.methodDisplay}</td>
        <td style="font-weight:700; color:${r.realTotal < 0 ? "#b52b4f" : (r.realTotal > 0 ? "var(--taupe-dark)" : "var(--muted)")};">${r.realTotal !== 0 ? r.realTotal.toLocaleString() + "원" : (r.deductAmt > 0 ? `차감 ${r.deductAmt.toLocaleString()}원` : "0원")}</td>
        <td>${escapeHtml(r.staff)}</td>
      </tr>
    `).join("");

    sBox.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <h3>📊 일 · 월 · 기간 매출 정산판 (${escapeHtml(rangeTitle)})</h3>
        <button type="button" class="btn btn-sm btn-outline" onclick="downloadSalesCsv()">📥 엑셀(CSV) 내려받기</button>
      </div>
      <div class="sales-filter-bar">
        ${presetHtml}
        <input type="date" id="salesFrom" value="${escapeHtml(salesStartDate)}" />
        <span>~</span>
        <input type="date" id="salesTo" value="${escapeHtml(salesEndDate)}" />
        <button type="button" class="btn btn-sm" onclick="applySalesDateRange()">조회</button>
      </div>
      <div class="stat-row-5" style="grid-template-columns: repeat(4, 1fr);">
        <div class="stat-box"><span>선택 기간 실매출</span><b>${periodReal.toLocaleString()}원</b></div>
        <div class="stat-box"><span>오늘 실매출 (${today})</span><b>${todayReal.toLocaleString()}원</b></div>
        <div class="stat-box"><span>선불·회원권 사용 (${periodDeductCnt}건)</span><b>${periodDeductAmt.toLocaleString()}원</b></div>
        <div class="stat-box"><span>전체 누적 실매출</span><b>${allReal.toLocaleString()}원</b></div>
      </div>
      <div class="grid-2" style="margin-bottom:10px;">
        ${methodHtml}
      </div>
      <div style="font-size:13px; color:var(--muted); margin-bottom:8px;">선택 기간 원장님별 실적: ${staffTxt}</div>
      <div class="sales-table-wrap">
        <table class="sales-table">
          <thead><tr><th>날짜</th><th>고객명 (클릭 시 차트)</th><th>시술·관리명</th><th>결제수단</th><th>금액</th><th>담당 원장</th></tr></thead>
          <tbody>${tableRowsHtml || '<tr><td colspan="6" style="text-align:center; color:var(--muted); padding:20px;">선택한 기간에 결제·시술 내역이 없습니다.</td></tr>'}</tbody>
        </table>
      </div>
      ${rows.length > 150 ? `<p style="font-size:11px; color:var(--muted); margin-top:6px;">※ 화면에는 최신 150건까지 표시되며, 전체 ${rows.length}건은 [📥 엑셀(CSV) 내려받기]로 모두 확인하실 수 있습니다.</p>` : ""}
    `;

    const fHtml = followups
      .slice(0, 50)
      .map((f) => {
        const msg = `안녕하세요 ${f.name}님, 아미뷰티센터입니다 :) 지난번 관리 후 컨디션은 어떠신가요? 편하신 시간에 들러주시면 상태 체크 도와드릴게요!`;
        const smsHref = buildSmsHref(f.phone, msg);
        return `
      <div class="visit-row">
        <div><b>${escapeHtml(f.name)}</b> (${escapeHtml(f.phone || "-")}) <span class="badge b-no" style="margin-left:6px;">${escapeHtml(f.reason)}</span></div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${smsHref ? `<a class="btn btn-sm" style="text-decoration:none;" href="${smsHref}">💬 문자</a>` : ""}
          <button type="button" class="btn btn-sm btn-outline" onclick="copyFollowupMsg('${escapeHtml(f.name)}')">멘트 복사</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="jumpToCustomer(${f.id})">차트</button>
        </div>
      </div>`;
      })
      .join("");

    fBox.innerHTML = `
      <h3 style="margin-bottom:10px;">🔔 연락할 손님 (${followups.length}명)</h3>
      ${fHtml || '<p style="font-size:13px; color:var(--muted);">현재 재방문 안내 대상 고객이 없습니다.</p>'}
    `;
  }

  window.copyFollowupMsg = function (name) {
    const msg = `안녕하세요 ${name}님, 아미뷰티센터입니다 :) 지난번 관리 후 컨디션은 어떠신가요? 편하신 시간에 들러주시면 상태 체크 도와드릴게요!`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(() => alert("재방문 안내 멘트가 복사되었습니다:\n\n" + msg));
    } else {
      alert(msg);
    }
  };

  // ================= 설정 · 백업 =================
  window.changePin = function () {
    const np = document.getElementById("newPinInput").value.trim();
    if (np.length < 4) {
      alert("4자리 이상 입력해 주세요.");
      return;
    }
    state.pin = np;
    saveState();
    alert("비밀번호가 변경되었습니다.");
  };

  window.downloadBackup = function () {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `amibeauty_crm_backup_${todayISO(0)}.json`;
    a.click();
  };

  window.restoreBackup = function (e) {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const parsed = JSON.parse(r.result);
        parsed.customers = (parsed.customers || []).map(normalizeCustomer);
        state = parsed;
        saveState();
        renderAll();
        alert("복원이 완료되었습니다.");
      } catch (err) {
        alert("백업 파일 형식이 올바르지 않습니다: " + (err.message || err));
      }
    };
    r.readAsText(f);
  };

  function renderAll() {
    renderCalendar();
    renderPortfolioView();
    renderChartView();
    renderSalesAndFollowup();
    setDiagramMode("dot");
  }

  // 30일 자동 로그인 복원
  try {
    const savedAuth = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
    if (savedAuth && savedAuth.pin === state.pin && savedAuth.exp > Date.now()) {
      enterApp();
    }
  } catch (e) { /* 무시 */ }
})();
