// 아미뷰티 프로급 클라우드 CRM v3.11.4 핵심 로직
(function () {
  const APP_VERSION = "3.11.4";
  const STORE_KEY = "ami_cloud_crm_v2";
  const LEGACY_STORE_KEY = "ami_cloud_crm_v1";
  const AUTH_KEY = "ami_crm_auth_v2";
  const API_PIN = "7972";
  const ICLOUD_API_BASE = "https://teammaster0824--amibeauty-icloud-bridge-web.us-east.modal.run";

  let state = loadState();
  let icloudEvents = [];
  let icloudMeta = { updatedAt: "", count: 0, error: "" };
  let weekOffset = 0;
  let calViewMode = window.innerWidth <= 768 ? "month" : "week"; // day | week | month
  let selectedCalDate = todayISO(0);
  let calMonthOffset = 0;
  let calMonthRange = { start: 0, end: 5 };
  let calMonthNeedScroll = true;
  let calMonthSavedScrollTop = null;
  let calAtBadgeState = { text: "", ok: false };
  let calSwipeBound = false;
  let calLongPressBound = false;
  let hideCalendarSales = localStorage.getItem("ami_hide_cal_sales") === "1";
  let loginRole = "staff"; // admin | staff | guest
  let tomorrowSmsMessages = [];
  let selectedCustId = null;
  let consentTargetCustId = null;
  let activeTabletQueue = null;
  let tabletPollTimer = null;
  let tabletLastReqId = null;
  let notebookWatchTimer = null;
  let notebookWatchReqId = null;
  let notebookWatchCount = 0;
  let memoDirtyCustId = null;
  let adminTabletPollTimer = null;
  let pendingAdminTabletQueue = null;
  let dismissedAdminReqId = null;
  const mySentTabletReqIds = new Set();
  let lastCloudLoadAt = 0;
  let memoAutoTimer = null;
  let versionTimerStarted = false;

  // 고객 목록 필터 · 페이징 상태 (1,153명+ 대응)
  let custFilter = "all"; // all | member | vip | trial | recent
  let custPageSize = 30;
  let selectedVisitDate = "ALL";
  let custListDrawerOpen = false;
  let mobileCustDetailOpen = false;

  // 매출 정산판 조회 기간 상태 (v2.7)
  let salesPreset = "month"; // today | yesterday | week | month | prev_month | all | custom
  let salesStartDate = "";
  let salesEndDate = "";

  // 예약 추가/수정 겸용 상태
  let editingBookingUid = null;
  let editingBookingHref = "";
  let selectedBookingCustId = null;

  // 메뉴판 불러오기 상태
  let menuPickerOpen = false;
  let activeMenuCat = window.AMI_MENU_CATEGORIES[0].key;
  let selectedMenuItem = window.AMI_MENU_CATEGORIES[0].items[1];
  let selectedSessionType = "p3";

  // 전후 비교 사진 선택 상태 (레거시 호환 유지) & 카톡 전송용 사진 선택 상태
  let pickedBeforeId = null;
  let pickedAfterId = null;
  let selectedPhotoIds = new Set();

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
      const apiUrl = `${ICLOUD_API_BASE}/events?pin=${encodeURIComponent(API_PIN)}&t=${Date.now()}`;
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
    if (v.isUnpaidWriteOff || m === "미수금 정리" || m === "회원권 차감" || m === "선불액 차감" || m === "포인트 차감" || m === "전액할인") {
      return { card: 0, cash: 0, transfer: 0, naverPay: 0, unpaid: 0, realTotal: 0 };
    }
    if (m === "미수금") {
      const unp = Number(v.unpaidAmount || 0) || amt;
      return { card: 0, cash: 0, transfer: 0, naverPay: 0, unpaid: unp, realTotal: 0 };
    }
    if (m === "카드+현금" || m === "복합결제") {
      const card = Number(v.cardAmount || 0);
      const cash = Number(v.cashAmount || 0);
      const transfer = Number(v.transferAmount || 0);
      const naverPay = Number(v.naverPayAmount || 0);
      const unpaid = Number(v.unpaidAmount || 0);
      const realSum = card + cash + transfer + naverPay;
      if (card !== 0 || cash !== 0 || transfer !== 0 || naverPay !== 0 || unpaid !== 0) {
        return { card, cash, transfer, naverPay, unpaid, realTotal: realSum };
      }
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
      isRefund: Boolean(v.isRefund),
      isUnpaidCollect: Boolean(v.isUnpaidCollect),
      isUnpaidWriteOff: Boolean(v.isUnpaidWriteOff),
      writeOffAmount: Number(v.writeOffAmount || 0)
    }));
    const packages = (Array.isArray(c.packages) ? c.packages : []).map((p) => {
      const usedDates = Array.isArray(p.used_dates) ? p.used_dates : [];
      const total = Math.max(1, Number(p.total || 1));
      const used = Math.min(total, Math.max(0, Number(p.used || 0), usedDates.length));
      return {
        ...p,
        total,
        used,
        method: cleanMethodName(p.method),
        used_dates: usedDates
      };
    });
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
      face_custom: c.face_custom || "",
      face_note: c.face_note || [],
      recent_proc: Array.isArray(c.recent_proc) ? c.recent_proc : [],
      body_concern: c.body_concern || [],
      body_exp: c.body_exp || [],
      body_goal: c.body_goal || [],
      body_custom: c.body_custom || "",
      medical_history: c.medical_history || [],
      medications: c.medications || [],
      allergy: c.allergy || [],
      lifestyle: c.lifestyle || [],
      consent_date: c.consent_date || "",
      photo_consent: Boolean(c.photo_consent),
      consents: Array.isArray(c.consents) ? c.consents : [],
      memo: c.memo || "",
      audio_notes: Array.isArray(c.audio_notes) ? c.audio_notes : [],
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
      adminPin: "2936",
      staffPin: "7972",
      pin: "7972",
      smsTemplate: "",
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
      body: JSON.stringify({ pin: API_PIN, dataUrl, ext })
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
        body: JSON.stringify({ pin: API_PIN, state })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      setCloudBadge(`☁️ 클라우드 실시간 저장됨 (${data.savedAt || "완료"})`);
      return true;
    } catch (e) {
      console.warn("클라우드 상태 저장 실패:", e);
      setCloudBadge("⚠️ 클라우드 저장 대기 (네트워크 확인)");
      return false;
    }
  }

  window.loadCloudState = async function (showToast = false) {
    try {
      setCloudBadge("☁️ 클라우드 불러오는 중...");
      const res = await fetch(`${ICLOUD_API_BASE}/crm/state?pin=${encodeURIComponent(API_PIN)}&t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const doc = await res.json();
      if (doc.ok && doc.state) {
        state = {
          ...doc.state,
          adminPin: doc.state.adminPin || state.adminPin || "2936",
          staffPin: doc.state.staffPin || state.staffPin || "7972",
          pin: doc.state.pin || state.pin || "7972",
          smsTemplate: doc.state.smsTemplate || state.smsTemplate || "",
          bookings: Array.isArray(doc.state.bookings) ? doc.state.bookings : [],
          customers: (doc.state.customers || []).map(normalizeCustomer),
          portfolio: Array.isArray(doc.state.portfolio) ? doc.state.portfolio : []
        };
        try {
          localStorage.setItem(STORE_KEY, JSON.stringify(state));
        } catch (err) {
          console.warn("로컬 보조 캐시 생략(용량 초과):", err.name || err);
        }
        if (!guestMode) renderAll();
        lastCloudLoadAt = Date.now();
        setCloudBadge(`☁️ 클라우드 실시간 저장됨 (고객 ${state.customers.length}명)`);
        if (showToast) alert(`클라우드 최신 고객 차트(${state.customers.length}명)와 사진을 불러왔습니다.`);
      } else {
        await pushStateToCloud();
      }
      return true;
    } catch (e) {
      console.warn("클라우드 불러오기 실패:", e);
      setCloudBadge("⚠️ 클라우드 연결 대기 (오프라인 모드)");
      return false;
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

  async function fetchTabletQueue() {
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/crm/tablet-queue?pin=${encodeURIComponent(API_PIN)}&t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const doc = await res.json();
      return doc && doc.queue ? doc.queue : null;
    } catch (e) {
      return null;
    }
  }

  async function saveTabletQueue(queueObj) {
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/crm/tablet-queue`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: API_PIN, queue: queueObj })
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  // ================= 새 버전 자동 알림 & 탭 복귀 자동 동기화 (v2.8) =================
  window.showUpdateBanner = function (newVer) {
    if (newVer) window._latestAppVer = newVer;
    const banner = document.getElementById("updateBanner");
    const txt = document.getElementById("updateBannerText");
    if (txt) txt.textContent = `🔄 새 버전(v${newVer || "최신"})이 나왔습니다! 눌러서 바로 적용하세요.`;
    if (banner) banner.classList.remove("hidden");
  };

  window.applyAppUpdate = async function () {
    try {
      if (window.caches && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch (e) { /* 캐시 정리 실패 무시 */ }
    const ver = window._latestAppVer || APP_VERSION;
    const nextUrl = `${location.pathname}?v=${encodeURIComponent(ver)}&t=${Date.now()}`;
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
    pollAdminTabletAlert();
  });

  // ================= 로그인 (30일 자동 로그인 유지) =================
  function applyRoleUI() {
    const isAdmin = loginRole === "admin";
    document.querySelectorAll("[data-view='settings']").forEach((btn) => {
      btn.style.display = isAdmin ? "" : "none";
    });
    const mNav = document.getElementById("mobileNav");
    if (mNav) mNav.classList.toggle("staff-mode", !isAdmin);
    const rBadge = document.getElementById("roleBadge");
    if (rBadge) {
      rBadge.textContent = guestMode ? "손님 동의서 모드" : (isAdmin ? "👑 원장님 모드" : "👤 직원 모드");
    }
  }

  function hasValidPhone(p) {
    const d = String(p || "").replace(/\D/g, "");
    return (d.length === 10 || d.length === 11) && d.startsWith("01");
  }

  function enterApp() {
    guestMode = false;
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    document.getElementById("guestBackBtn").classList.add("hidden");
    applyRoleUI();
    switchView("calendar");
    renderAll();
    syncICloudEvents(false);
    loadCloudState(false);
    loadCalAlimtalkBadge();
    checkAppVersion();
    if (!versionTimerStarted) {
      versionTimerStarted = true;
      setInterval(checkAppVersion, 180000);
    }
    dismissedAdminReqId = null;
    hideAdminTabletAlert();
    pollAdminTabletAlert();
    startAdminTabletAlertPolling();
  }

  window.tryLogin = function () {
    const val = document.getElementById("pinInput").value.trim();
    const adminPin = state.adminPin || "2936";
    const staffPin = state.staffPin || "7972";
    if (val === adminPin) {
      loginRole = "admin";
    } else if (val === staffPin) {
      loginRole = "staff";
    } else {
      alert("비밀번호가 올바르지 않습니다.");
      return;
    }
    try {
      localStorage.setItem(AUTH_KEY, JSON.stringify({ role: loginRole, pin: val, exp: Date.now() + 30 * 86400000 }));
    } catch (e) { /* 저장 무시 */ }
    enterApp();
  };

  document.getElementById("pinInput").addEventListener("keydown", function (e) {
    if (e.key === "Enter") window.tryLogin();
  });

  window.openGuestConsent = function () {
    stopAdminTabletAlertPolling();
    hideAdminTabletAlert();
    guestMode = true;
    loginRole = "guest";
    tabletLastReqId = null;
    activeTabletQueue = null;
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    document.getElementById("guestBackBtn").classList.remove("hidden");
    resetConsentForm(false);
    applyRoleUI();
    switchView("consent");
    loadCloudState(false);
    pollTabletQueue();
    startTabletQueuePolling();
  };

  window.logoutApp = function () {
    stopTabletQueuePolling();
    stopNotebookTabletWatch();
    stopAdminTabletAlertPolling();
    hideAdminTabletAlert();
    try { localStorage.removeItem(AUTH_KEY); } catch (e) { /* 무시 */ }
    document.getElementById("pinInput").value = "";
    document.getElementById("appShell").classList.add("hidden");
    document.getElementById("loginScreen").classList.remove("hidden");
  };

  window.toggleCustListDrawer = function (forceState) {
    custListDrawerOpen = typeof forceState === "boolean" ? forceState : !custListDrawerOpen;
    mobileCustDetailOpen = !custListDrawerOpen;
    const split = document.getElementById("crmSplit");
    if (split) split.classList.toggle("list-open", custListDrawerOpen);
    const btn = document.getElementById("toggleCustListBtn");
    if (btn) btn.textContent = custListDrawerOpen ? "✕ 목록 닫기" : "📋 전체 목록";
    if (custListDrawerOpen) renderCustomerList();
  };

  window.openMobileCustList = function () {
    window.toggleCustListDrawer(true);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  window.openMobileCustDetail = function () {
    window.toggleCustListDrawer(false);
    if (window.innerWidth <= 960) window.scrollTo({ top: 0, behavior: "instant" });
  };

  window.switchView = function (name, keepDetail) {
    if (guestMode && name !== "consent") {
      alert("손님용 동의서 모드입니다. 관리자 화면은 잠금 해제 후 이용하세요.");
      return;
    }
    if (name === "settings" && loginRole !== "admin") {
      alert("원장님 전용 메뉴입니다. 원장님 비밀번호로 로그인해 주세요.");
      return;
    }
    const targetView = document.getElementById("view-" + name);
    if (!targetView) return;
    document.querySelectorAll(".tab-view").forEach((v) => v.classList.remove("active"));
    targetView.classList.add("active");
    document.querySelectorAll(".side-btn, .mobile-nav button").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-view") === name);
    });
    if (name === "calendar") renderCalendar();
    if (name === "chart") {
      renderChartView();
      if (keepDetail || selectedCustId || state.customers.length) {
        window.toggleCustListDrawer(false);
      } else {
        window.toggleCustListDrawer(true);
      }
    }
    if (name === "settings") renderSalesAndFollowup();
  };

  // ================= 예약 캘린더 (PC 주간 + 모바일 아이폰 iCloud 스타일 일간·월간) =================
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

  function getWeekDatesAround(isoStr) {
    const base = parseLocalISO(isoStr || todayISO(0));
    const day = base.getDay();
    const sun = new Date(base.getFullYear(), base.getMonth(), base.getDate() - day);
    const list = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + i);
      list.push({
        iso: formatLocalDate(d),
        dayNum: d.getDate(),
        dowIdx: d.getDay(),
        dowLabel: ["일", "월", "화", "수", "목", "금", "토"][d.getDay()]
      });
    }
    return list;
  }

  window.setCalViewMode = function (mode) {
    calViewMode = mode || "week";
    if (calViewMode === "month") calMonthNeedScroll = true;
    renderCalendar();
  };

  window.selectCalDay = function (iso) {
    selectedCalDate = iso || todayISO(0);
    renderCalendar();
  };

  window.openIosDayFromMonth = function (iso) {
    selectedCalDate = iso || todayISO(0);
    calViewMode = "day";
    renderCalendar();
  };

  window.expandMonthRange = function (deltaStart, deltaEnd) {
    calMonthRange.start += deltaStart;
    calMonthRange.end += deltaEnd;
    calMonthNeedScroll = false;
    renderCalendar();
  };

  window.shiftWeek = function (dir) {
    const isMob = window.innerWidth <= 768;
    if (calViewMode === "month") {
      if (dir === 0) {
        selectedCalDate = todayISO(0);
        calMonthOffset = 0;
        calMonthNeedScroll = true;
      } else {
        calMonthOffset += dir;
      }
    } else if (calViewMode === "day") {
      if (dir === 0) {
        selectedCalDate = todayISO(0);
      } else {
        const cur = parseLocalISO(selectedCalDate);
        cur.setDate(cur.getDate() + dir);
        selectedCalDate = formatLocalDate(cur);
      }
    } else if (isMob && calViewMode === "week") {
      if (dir === 0) {
        selectedCalDate = todayISO(0);
      } else {
        const cur = parseLocalISO(selectedCalDate);
        cur.setDate(cur.getDate() + dir * 3);
        selectedCalDate = formatLocalDate(cur);
      }
    } else {
      weekOffset = dir === 0 ? 0 : weekOffset + dir;
    }
    renderCalendar();
  };

  window.shiftStripWeek = function (dir) {
    const cur = parseLocalISO(selectedCalDate);
    cur.setDate(cur.getDate() + dir * 7);
    selectedCalDate = formatLocalDate(cur);
    renderCalendar();
  };

  window.toggleCalendarSales = function () {
    hideCalendarSales = !hideCalendarSales;
    try { localStorage.setItem("ami_hide_cal_sales", hideCalendarSales ? "1" : "0"); } catch (e) { /* 무시 */ }
    renderCalendar();
  };

  window.jumpToSalesDate = function (iso) {
    if (!iso || loginRole !== "admin") return;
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
          if (!dailyCustPay[dt]) dailyCustPay[dt] = { byId: {}, byName: {} };
          if (!dailyCustPay[dt].byId[c.id]) dailyCustPay[dt].byId[c.id] = { realTotal: 0, hasPkg: false };
          dailyCustPay[dt].byId[c.id].realTotal += bd.realTotal;
          if (cleanMethodName(v.method) === "회원권 차감") dailyCustPay[dt].byId[c.id].hasPkg = true;
          if (cname) {
            if (!dailyCustPay[dt].byName[cname]) dailyCustPay[dt].byName[cname] = { realTotal: 0, hasPkg: false };
            dailyCustPay[dt].byName[cname].realTotal += bd.realTotal;
            if (cleanMethodName(v.method) === "회원권 차감") dailyCustPay[dt].byName[cname].hasPkg = true;
          }
        }
      });
    });
    return { dailySales, dailyCustPay, weekReal, todayReal };
  }

  function extractCoreName(name) {
    const clean = String(name || "").split("(")[0].trim();
    const first = clean.split(/\s+/)[0] || "";
    const core = first.replace(/님$/, "").replace(/[0-9.]+$/, "").trim();
    return core.length >= 2 ? core : "";
  }

  function findCustomersForEvent(ev) {
    const cidMatch = String((ev && ev.desc) || "").match(/\[CID:(\d+)\]/);
    if (cidMatch) {
      const byCid = (state.customers || []).find((c) => String(c.id) === cidMatch[1]);
      if (byCid) return [byCid];
    }
    const title = String((ev && ev.title) || "");
    if (/^(휴무|치과|병원|네일|미용실|개인|회의|세미나|교육|점심|저녁|약속)/.test(title.trim())) return [];
    const guessed = guessNameFromTitle(title);
    if (!guessed || guessed.length < 2) return [];
    return (state.customers || []).filter((c) => {
      const cname = String(c.name || "").trim();
      if (!cname) return false;
      if (cname === guessed || cname.startsWith(guessed) || (cname.length >= 2 && title.includes(cname))) return true;
      const core = extractCoreName(cname);
      return Boolean(core && (guessed === core || guessed.startsWith(core)));
    });
  }

  function matchCustomerForEvent(ev, custMap) {
    const matches = findCustomersForEvent(ev);
    if (!matches.length) return null;
    if (matches.length === 1) return matches[0];
    if (custMap && custMap.byId) {
      const paidMatch = matches.find((c) => {
        const p = custMap.byId[c.id];
        return p && (p.realTotal > 0 || p.hasPkg);
      });
      if (paidMatch) return paidMatch;
    }
    const evDate = String((ev && ev.date) || "");
    if (evDate) {
      const visitMatch = matches.find((c) => (c.visits || []).some((v) => v.date === evDate));
      if (visitMatch) return visitMatch;
    }
    return matches.slice().sort((a, b) => String(b.last_visit_date || "").localeCompare(String(a.last_visit_date || "")))[0];
  }

  function isPersonalCalendarEvent(ev, cust) {
    if (cust) return false;
    const title = String(ev.title || "").trim();
    if (String(ev.id || "").startsWith("ami-naver-") || title.includes("[네이버예약]")) return false;
    if (/^(휴무|치과|병원|네일|미용실|개인|회의|세미나|교육|점심|저녁|약속)/.test(title)) return true;
    if (/(휴무|치과|병원|네일보수)$/.test(title)) return true;
    const gName = guessNameFromTitle(title);
    return gName.length < 2;
  }

  function getEventVisualMeta(e, today, nowHM, dailyCustPay) {
    const isNaver = String(e.id || "").startsWith("ami-naver-") || String(e.title || "").includes("[네이버예약]");
    const custMap = (dailyCustPay && dailyCustPay[e.date]) || { byId: {}, byName: {} };
    const cust = matchCustomerForEvent(e, custMap);
    const isPersonal = isPersonalCalendarEvent(e, cust);
    const gName = guessNameFromTitle(e.title);
    const payInfo = (cust && custMap.byId[cust.id]) || custMap.byName[gName];
    const isPaid = Boolean(payInfo && (payInfo.realTotal > 0 || payInfo.hasPkg));
    const endHM = e.endTime || e.startTime || "23:59";
    const isPastEnd = e.date < today || (e.date === today && endHM <= nowHM);
    const isUnpaid = !isPersonal && !isPaid && isPastEnd;
    let statusType = "normal";
    if (isPersonal) statusType = "personal";
    else if (isPaid) statusType = "done";
    else if (isUnpaid) statusType = "unpaid";
    else if (isNaver) statusType = "naver";
    return { isNaver, cust, isPersonal, payInfo, isPaid, isUnpaid, statusType };
  }

  function buildEventCardHtml(e, today, nowHM, dailyCustPay) {
    const meta = getEventVisualMeta(e, today, nowHM, dailyCustPay);
    const { isNaver, cust, isPersonal, payInfo, isPaid, isUnpaid, statusType } = meta;

    let evtCls = "cal-evt";
    if (statusType !== "normal") evtCls += ` ${statusType}`;

    const badges = [];
    if (isNaver) badges.push(`<span class="cal-b cal-b-naver">N 네이버</span>`);
    if (state.alimtalkSentEvents && state.alimtalkSentEvents[e.id]) {
      badges.push(`<span class="cal-b cal-b-talk">✓톡발송</span>`);
    }
    if (isPaid) {
      if (!hideCalendarSales && payInfo.realTotal > 0) {
        badges.push(`<span class="cal-b cal-b-paid">✓ ${formatMoney(payInfo.realTotal)}원</span>`);
      } else if (payInfo.hasPkg) {
        badges.push(`<span class="cal-b cal-b-paid">✓ 회원권</span>`);
      } else {
        badges.push(`<span class="cal-b cal-b-paid">✓ 결제완료</span>`);
      }
    } else if (isUnpaid) {
      badges.push(`<span class="cal-b cal-b-unpaid">⚠ 미결제</span>`);
    }

    if (!isPersonal && cust) {
      const activePkgs = (cust.packages || []).filter((p) => (Number(p.total) || 0) - (Number(p.used) || 0) > 0);
      if (activePkgs.length) {
        const p = activePkgs[0];
        const used = Number(p.used) || 0;
        const total = Number(p.total) || 0;
        const rem = Math.max(0, total - used);
        badges.push(rem === 1
          ? `<span class="cal-b cal-b-pkg-warn">🎫 잔여 1회·연장안내</span>`
          : `<span class="cal-b cal-b-pkg">🎫 ${used}/${total}회 (잔여 ${rem}회)</span>`);
      }
      const prep = Number(cust.prepaid || 0);
      if (prep > 0) {
        const prepLabel = prep >= 10000
          ? (prep % 10000 === 0 ? `${prep / 10000}만` : `${(prep / 10000).toFixed(1)}만`)
          : `${formatMoney(prep)}원`;
        badges.push(`<span class="cal-b cal-b-prepaid">💳 잔여 ${prepLabel}</span>`);
      }
      const unp = Number(cust.unpaid || 0);
      if (unp > 0) {
        const unpLabel = unp >= 10000
          ? (unp % 10000 === 0 ? `${unp / 10000}만` : `${(unp / 10000).toFixed(1)}만`)
          : `${formatMoney(unp)}원`;
        badges.push(`<span class="cal-b cal-b-debt">🔴 미수 ${unpLabel}</span>`);
      }
    }

    if (!isPersonal) {
      const hasConsent = Boolean(cust && (cust.consent_date || cust.sig_data || cust.diagram_data || cust.consent_type));
      if (!hasConsent) badges.push(`<span class="cal-b cal-b-noconsent">📝 미작성</span>`);
    }

    const badgeHtml = badges.length ? `<div class="cal-badges">${badges.join("")}</div>` : "";
    const timeTxt = e.allDay ? "하루 종일" : `${e.startTime}~${e.endTime}`;
    return `
      <div class="${evtCls}" onclick="openICloudEventModal('${escapeHtml(e.id)}')">
        <b>${escapeHtml(e.title)}</b>
        <span>${timeTxt}</span>
        ${badgeHtml}
      </div>`;
  }

  function buildIosTopHeader(titleText, showBackMonth) {
    const isMob = window.innerWidth <= 768;
    const atBadgeHtml = calAtBadgeState.text
      ? `<button type="button" class="ios-at-mini ${calAtBadgeState.ok ? "at-ok" : ""}" onclick="if(loginRole==='admin') switchView('settings')">${escapeHtml(calAtBadgeState.text)}</button>`
      : "";
    const row2 = isMob
      ? `<div class="ios-top-row2">
           <button type="button" class="ios-chip-btn" onclick="shiftWeek(0)">오늘</button>
           <button type="button" class="ios-chip-btn" onclick="openTomorrowSmsModal()">📩 내일</button>
           <button type="button" class="ios-chip-btn" onclick="syncICloudEvents(true)">🔄 새로고침</button>
           ${atBadgeHtml}
         </div>`
      : "";
    const leftCtrl = showBackMonth
      ? `<button type="button" class="ios-back-month-btn" onclick="setCalViewMode('month')">‹ ${escapeHtml(titleText)}</button>`
      : `<span class="ios-top-title" id="iosTopMonthTitle">${titleText}</span>`;
    const rightCtrl = isMob
      ? `<div class="ios-top-right">
           <div class="cal-mode-seg">
             <button type="button" class="cal-seg-btn ${calViewMode === "month" ? "active" : ""}" onclick="setCalViewMode('month')">월</button>
             <button type="button" class="cal-seg-btn ${calViewMode === "week" ? "active" : ""}" onclick="setCalViewMode('week')">주</button>
             <button type="button" class="cal-seg-btn ${calViewMode === "day" ? "active" : ""}" onclick="setCalViewMode('day')">일</button>
           </div>
           <button type="button" class="ios-add-circle" onclick="openBookingModal('${selectedCalDate}', 11)" aria-label="예약 추가">+</button>
         </div>`
      : `<div style="display:flex; gap:6px;">
           ${showBackMonth ? `<button type="button" class="btn btn-sm btn-outline" onclick="setCalViewMode('month')">◀ 월간</button>` : ""}
           <button type="button" class="btn btn-sm btn-outline" onclick="shiftWeek(-1)">◀ 이전</button>
           <button type="button" class="btn btn-sm btn-outline" onclick="shiftWeek(1)">다음 ▶</button>
         </div>`;

    return `
      <div class="ios-top-header">
        <div class="ios-top-row1">
          ${leftCtrl}
          ${rightCtrl}
        </div>
        ${row2}
      </div>`;
  }

  function initCalendarSwipe() {
    if (calSwipeBound) return;
    const box = document.getElementById("calIosContainer");
    if (!box) return;
    calSwipeBound = true;
    let sx = 0;
    let sy = 0;
    let inStrip = false;
    box.addEventListener("touchstart", (ev) => {
      if (calViewMode === "month" || !ev.touches || !ev.touches.length) return;
      sx = ev.touches[0].clientX;
      sy = ev.touches[0].clientY;
      inStrip = Boolean(ev.target && ev.target.closest && ev.target.closest(".ios-week-strip"));
    }, { passive: true });
    box.addEventListener("touchend", (ev) => {
      if (calViewMode === "month" || !ev.changedTouches || !ev.changedTouches.length) return;
      const dx = ev.changedTouches[0].clientX - sx;
      const dy = ev.changedTouches[0].clientY - sy;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        const dir = dx < 0 ? 1 : -1;
        if (inStrip && calViewMode === "day") window.shiftStripWeek(dir);
        else window.shiftWeek(dir);
      }
    }, { passive: true });
  }

  function initSlotLongPress() {
    if (calLongPressBound) return;
    const box = document.getElementById("calIosContainer");
    if (!box) return;
    calLongPressBound = true;
    let timer = null;
    let activeSlot = null;
    let sx = 0;
    let sy = 0;

    const cancelPress = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (activeSlot) { activeSlot.classList.remove("pressing"); activeSlot = null; }
    };

    const startPress = (target, cx, cy) => {
      cancelPress();
      if (!target || !target.closest) return;
      if (target.closest(".cal-evt")) return;
      const slot = target.closest(".ios-hour-slot, .ios-w3-cell");
      if (!slot) return;
      const sDate = slot.getAttribute("data-slot-date");
      const sHour = Number(slot.getAttribute("data-slot-hour"));
      if (!sDate || !Number.isFinite(sHour)) return;
      activeSlot = slot;
      sx = cx;
      sy = cy;
      slot.classList.add("pressing");
      timer = setTimeout(() => {
        const d = sDate;
        const h = sHour;
        cancelPress();
        if (navigator.vibrate) {
          try { navigator.vibrate(25); } catch (e) { /* 무시 */ }
        }
        window.openBookingModal(d, h);
      }, 450);
    };

    box.addEventListener("touchstart", (ev) => {
      if (ev.touches && ev.touches.length === 1) {
        startPress(ev.target, ev.touches[0].clientX, ev.touches[0].clientY);
      }
    }, { passive: true });
    box.addEventListener("touchmove", (ev) => {
      if (!timer || !ev.touches || !ev.touches.length) return;
      const dx = ev.touches[0].clientX - sx;
      const dy = ev.touches[0].clientY - sy;
      if (Math.hypot(dx, dy) > 10) cancelPress();
    }, { passive: true });
    box.addEventListener("touchend", cancelPress, { passive: true });
    box.addEventListener("touchcancel", cancelPress, { passive: true });

    box.addEventListener("mousedown", (ev) => {
      if (ev.button === 0) startPress(ev.target, ev.clientX, ev.clientY);
    });
    box.addEventListener("mousemove", (ev) => {
      if (!timer) return;
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) cancelPress();
    });
    box.addEventListener("mouseup", cancelPress);
    box.addEventListener("mouseleave", cancelPress);
  }

  function renderIosDayCalendar(today, nowHM) {
    const stripDays = getWeekDatesAround(selectedCalDate);
    const selDt = parseLocalISO(selectedCalDate);
    const backLabel = `${selDt.getMonth() + 1}월`;
    const stats = collectCalendarSalesStats(stripDays, today);
    const evtDates = new Set(icloudEvents.map((e) => e.date));

    const stripHtml = stripDays.map((d) => {
      const cls = [
        "ios-day-pill",
        d.dowIdx === 0 ? "sun" : (d.dowIdx === 6 ? "sat" : ""),
        d.iso === today ? "today" : "",
        d.iso === selectedCalDate ? "selected" : ""
      ].filter(Boolean).join(" ");
      const hasEvt = evtDates.has(d.iso);
      return `
        <button type="button" class="${cls}" onclick="selectCalDay('${d.iso}')">
          <span class="dow">${d.dowLabel}</span>
          <span class="num">${d.dayNum}</span>
          <span class="ios-day-dot ${hasEvt ? "" : "empty"}"></span>
        </button>`;
    }).join("");

    const dayEvents = icloudEvents.filter((e) => e.date === selectedCalDate);
    const timedCount = dayEvents.filter((e) => !e.allDay).length;
    const allDayList = dayEvents.filter((e) => e.allDay);
    const dayAmt = stats.dailySales[selectedCalDate] || 0;
    const salesTxt = (!hideCalendarSales && dayAmt !== 0) ? `<span>매출 <b>${formatMoney(dayAmt)}원</b></span>` : "";

    const allDayHtml = allDayList.length
      ? `<div class="ios-allday-bar"><span style="font-size:11px; color:var(--muted); font-weight:700;">하루 종일</span>${allDayList.map((e) => buildEventCardHtml(e, today, nowHM, stats.dailyCustPay)).join("")}</div>`
      : "";

    const nowDt = new Date();
    const curHour = nowDt.getHours();
    const curMin = nowDt.getMinutes();

    let rowsHtml = "";
    for (let h = 9; h <= 21; h++) {
      const hLabel = h < 12 ? `오전 ${h}시` : h === 12 ? "정오" : `오후 ${h - 12}시`;
      const icList = dayEvents.filter((e) => !e.allDay && Number(e.hour) === h).sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
      const locList = (state.bookings || []).filter((b) => b.date === selectedCalDate && Number(b.hour) === h);
      const icHtml = icList.map((e) => buildEventCardHtml(e, today, nowHM, stats.dailyCustPay)).join("");
      const locHtml = locList.map((b) => `
        <div class="cal-evt local ${b.status === "완료" ? "done" : ""}" onclick="toggleBookingStatus(${b.id})">
          <b>${escapeHtml(b.name)} ${escapeHtml(b.title)}</b>
          <span>${escapeHtml(b.staff.slice(0, 3))} · ${b.status}</span>
        </div>`).join("");
      const nowLine = (selectedCalDate === today && curHour === h)
        ? `<div class="ios-now-line" style="top:${Math.round((curMin / 60) * 100)}%;"></div>`
        : "";
      rowsHtml += `
        <div class="ios-hour-row">
          ${nowLine}
          <div class="ios-hour-label">${hLabel}</div>
          <div class="ios-hour-slot" data-slot-date="${selectedCalDate}" data-slot-hour="${h}">${icHtml}${locHtml}</div>
        </div>`;
    }

    return `
      ${buildIosTopHeader(backLabel, true)}
      <div class="ios-week-strip">${stripHtml}</div>
      <div class="ios-day-summary">
        <span>${formatKoreanDate(selectedCalDate)} · 예약 ${timedCount}건</span>
        ${salesTxt || '<span class="ios-longpress-hint">💡 시간을 꾹~ 누르면 바로 예약/메모</span>'}
      </div>
      ${allDayHtml}
      <div class="ios-timeline">${rowsHtml}</div>
    `;
  }

  function renderIosMobileWeek3(today, nowHM) {
    const base = parseLocalISO(selectedCalDate);
    const cols = [];
    for (let i = 0; i < 3; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      const yoil = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
      cols.push({ iso: formatLocalDate(d), label: `${d.getMonth() + 1}/${d.getDate()}(${yoil})` });
    }
    const stats = collectCalendarSalesStats(cols, today);
    const titleText = `${base.getFullYear()}년 ${base.getMonth() + 1}월`;
    const headHtml = cols.map((c) => `
      <div class="ios-w3-head-cell ${c.iso === today ? "today" : ""}" onclick="openIosDayFromMonth('${c.iso}')">${c.label}</div>
    `).join("");

    let bodyHtml = "";
    for (let h = 9; h <= 21; h++) {
      const hShort = h < 12 ? `${h}시` : (h === 12 ? "12시" : `후${h - 12}`);
      const cells = cols.map((c) => {
        const list = icloudEvents.filter((e) => !e.allDay && e.date === c.iso && Number(e.hour) === h);
        const cards = list.map((e) => buildEventCardHtml(e, today, nowHM, stats.dailyCustPay)).join("");
        return `<div class="ios-w3-cell" data-slot-date="${c.iso}" data-slot-hour="${h}">${cards}</div>`;
      }).join("");
      bodyHtml += `<div class="ios-w3-row"><div class="ios-w3-time">${hShort}</div>${cells}</div>`;
    }

    return `
      ${buildIosTopHeader(titleText, false)}
      <div class="ios-w3-head"><div></div>${headHtml}</div>
      <div>${bodyHtml}</div>
    `;
  }

  function renderIosMonthCalendar(today, nowHM) {
    const now = new Date();
    const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const byDate = {};
    const allDatesForStats = [];
    icloudEvents.forEach((e) => {
      if (!byDate[e.date]) byDate[e.date] = [];
      byDate[e.date].push(e);
    });

    const monthsData = [];
    for (let off = calMonthRange.start; off <= calMonthRange.end; off++) {
      const first = new Date(now.getFullYear(), now.getMonth() + off, 1);
      const y = first.getFullYear();
      const m = first.getMonth();
      const ym = `${y}-${String(m + 1).padStart(2, "0")}`;
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const leadingEmpty = first.getDay();
      for (let d = 1; d <= daysInMonth; d++) {
        allDatesForStats.push({ iso: `${ym}-${String(d).padStart(2, "0")}` });
      }
      monthsData.push({ y, m, ym, daysInMonth, leadingEmpty });
    }
    const stats = collectCalendarSalesStats(allDatesForStats, today);

    const blocksHtml = monthsData.map((md) => {
      const weeks = Math.ceil((md.leadingEmpty + md.daysInMonth) / 7);
      const maxPills = weeks <= 5 ? 4 : 3;
      let cells = "";
      for (let i = 0; i < md.leadingEmpty; i++) {
        cells += `<div class="ios-month-cell other-month"></div>`;
      }
      for (let d = 1; d <= md.daysInMonth; d++) {
        const iso = `${md.ym}-${String(d).padStart(2, "0")}`;
        const dow = (md.leadingEmpty + d - 1) % 7;
        const list = (byDate[iso] || []).slice().sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
        const pills = list.slice(0, maxPills).map((e) => {
          const meta = getEventVisualMeta(e, today, nowHM, stats.dailyCustPay);
          const shortName = guessNameFromTitle(e.title) || String(e.title || "").slice(0, 4);
          return `<span class="ios-m-pill ${meta.statusType}">${escapeHtml(shortName)}</span>`;
        }).join("");
        const moreHtml = list.length > maxPills ? `<span class="ios-m-more">+${list.length - maxPills}</span>` : "";
        const cls = [
          "ios-month-cell",
          dow === 0 ? "sun" : (dow === 6 ? "sat" : ""),
          iso === today ? "today" : "",
          iso === selectedCalDate ? "selected" : ""
        ].filter(Boolean).join(" ");
        cells += `
          <div class="${cls}" data-cal-date="${iso}" onclick="openIosDayFromMonth('${iso}')">
            <span class="ios-m-num">${d}</span>
            <div class="ios-m-pills">${pills}${moreHtml}</div>
          </div>`;
      }
      const rem = (md.leadingEmpty + md.daysInMonth) % 7;
      if (rem > 0) {
        for (let i = 0; i < 7 - rem; i++) cells += `<div class="ios-month-cell other-month"></div>`;
      }
      const isCur = md.ym === curYm;
      return `
        <div class="ios-m-banner ${isCur ? "cur-month" : ""}" data-month-anchor="${md.ym}" data-month-label="${md.y}년 ${md.m + 1}월">${md.y}년 ${md.m + 1}월</div>
        <div class="ios-month-grid" data-weeks="${weeks}">${cells}</div>`;
    }).join("");

    const initTitle = `${now.getFullYear()}년 ${now.getMonth() + 1}월`;
    return `
      ${buildIosTopHeader(initTitle, false)}
      <div class="ios-month-dow ios-month-dow-sticky"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
      <div class="ios-month-scroll" id="iosMonthScroll">
        <div class="ios-m-more-bar"><button type="button" class="btn btn-sm btn-outline" onclick="expandMonthRange(-3, 0)">▲ 이전 3개월 더 보기</button></div>
        ${blocksHtml}
        <div class="ios-m-more-bar"><button type="button" class="btn btn-sm btn-outline" onclick="expandMonthRange(0, 3)">▼ 다음 3개월 더 보기</button></div>
      </div>
    `;
  }

  function setupMonthScrollObserver() {
    const scroller = document.getElementById("iosMonthScroll");
    if (!scroller || scroller.clientHeight === 0) return;
    const syncTitle = () => {
      const titleEl = document.getElementById("iosTopMonthTitle");
      if (!titleEl) return;
      const topY = scroller.getBoundingClientRect().top + 48;
      const banners = scroller.querySelectorAll(".ios-m-banner");
      let activeLabel = "";
      banners.forEach((b) => {
        const rect = b.getBoundingClientRect();
        if (rect.height > 0 && rect.top <= topY) {
          activeLabel = b.getAttribute("data-month-label") || "";
        }
      });
      if (activeLabel) titleEl.textContent = activeLabel;
    };

    const alignToCurMonth = () => {
      const now = new Date();
      const targetYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const anchor = scroller.querySelector(`[data-month-anchor="${targetYm}"]`);
      if (anchor) {
        scroller.scrollTop = Math.max(0, anchor.offsetTop);
        calMonthSavedScrollTop = scroller.scrollTop;
        syncTitle();
      }
    };

    if (calMonthNeedScroll) {
      calMonthNeedScroll = false;
      alignToCurMonth();
      requestAnimationFrame(() => {
        if (!calMonthSavedScrollTop) alignToCurMonth();
      });
    } else if (calMonthSavedScrollTop !== null) {
      scroller.scrollTop = calMonthSavedScrollTop;
      syncTitle();
    }

    scroller.addEventListener("scroll", () => {
      calMonthSavedScrollTop = scroller.scrollTop;
      syncTitle();
    }, { passive: true });
  }

  function renderCalendar() {
    document.querySelectorAll(".cal-seg-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-mode") === calViewMode);
    });

    const today = todayISO(0);
    const nowDt = new Date();
    const nowHM = `${String(nowDt.getHours()).padStart(2, "0")}:${String(nowDt.getMinutes()).padStart(2, "0")}`;
    const isMob = window.innerWidth <= 768;

    const days = calViewMode === "day"
      ? getWeekDatesAround(selectedCalDate)
      : getWeekDates(weekOffset);
    const rangeLabel = calViewMode === "month"
      ? (() => {
          const n = new Date();
          const m = new Date(n.getFullYear(), n.getMonth() + calMonthOffset, 1);
          return `${m.getFullYear()}년 ${m.getMonth() + 1}월 전체`;
        })()
      : `${days[0].iso} ~ ${days[6].iso} (일~토)`;
    document.getElementById("weekRangeLabel").textContent = rangeLabel;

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

    const weekWrap = document.getElementById("calWeekWrap");
    const iosWrap = document.getElementById("calIosContainer");

    if (calViewMode === "day" || calViewMode === "month" || (isMob && calViewMode === "week")) {
      if (weekWrap) weekWrap.classList.add("hidden");
      if (iosWrap) {
        iosWrap.classList.remove("hidden");
        if (calViewMode === "day") iosWrap.innerHTML = renderIosDayCalendar(today, nowHM);
        else if (calViewMode === "month") {
          iosWrap.innerHTML = renderIosMonthCalendar(today, nowHM);
          setupMonthScrollObserver();
        } else {
          iosWrap.innerHTML = renderIosMobileWeek3(today, nowHM);
        }
        initCalendarSwipe();
        initSlotLongPress();
      }
      return;
    }

    if (iosWrap) iosWrap.classList.add("hidden");
    if (weekWrap) weekWrap.classList.remove("hidden");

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
        const cellHtml = items.map((e) => buildEventCardHtml(e, today, nowHM, dailyCustPay)).join("");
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
        const icHtml = icList.map((e) => buildEventCardHtml(e, today, nowHM, dailyCustPay)).join("");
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
    let cleaned = String(title || "").replace(/^\[네이버예약\]\s*/i, "").trim();
    cleaned = cleaned.replace(/^[ㅊㅋ*★☆\s]+/, "").trim();
    if (!cleaned) return "";
    const firstWord = cleaned.split(/\s+/)[0];
    return firstWord.replace(/님$/, "").replace(/[0-9.]+$/, "").trim() || firstWord;
  }

  function buildSmsHref(phone, body) {
    const clean = String(phone || "").replace(/[^0-9+]/g, "");
    if (!clean) return "";
    const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ? "&" : "?";
    return `sms:${clean}${sep}body=${encodeURIComponent(body || "")}`;
  }

  const DEFAULT_SMS_TEMPLATE = [
    "안녕하세요, 아미뷰티센터입니다 :)",
    "내일 {날짜} {시간} 예약 안내드립니다.",
    "",
    "📍 오시는 길 (주차 가능)",
    "대구 남구 중앙대로 212, 2층 아미뷰티",
    "https://map.naver.com/p/place/1112502392"
  ].join("\n");

  function formatKoreanDate(iso) {
    const d = parseLocalISO(iso);
    const yoil = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
    return `${d.getMonth() + 1}월 ${d.getDate()}일(${yoil})`;
  }

  function renderTomorrowSmsText(iso, startTime) {
    const tpl = (state.smsTemplate && state.smsTemplate.trim()) ? state.smsTemplate : DEFAULT_SMS_TEMPLATE;
    return tpl
      .replace(/\{날짜\}/g, formatKoreanDate(iso))
      .replace(/\{시간\}/g, startTime || "");
  }

  window.toggleSmsTplBox = function () {
    const box = document.getElementById("smsTplBox");
    if (box) box.classList.toggle("hidden");
  };

  window.saveSmsTemplate = function () {
    const inp = document.getElementById("smsTplInput");
    if (!inp) return;
    const val = inp.value.trim();
    if (!val) {
      alert("안내 문구를 입력해 주세요.");
      return;
    }
    state.smsTemplate = val;
    saveState();
    window.openTomorrowSmsModal();
    alert("예약 안내 문구가 저장되었습니다! (폰·아이패드·PC 전체 자동 반영)");
  };

  window.resetSmsTemplate = function () {
    state.smsTemplate = "";
    saveState();
    window.openTomorrowSmsModal();
  };

  window.openTomorrowSmsModal = function () {
    const tomorrow = todayISO(1);
    const list = icloudEvents
      .filter((e) => e.date === tomorrow && !e.allDay)
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
    tomorrowSmsMessages = [];
    const curTpl = (state.smsTemplate && state.smsTemplate.trim()) ? state.smsTemplate : DEFAULT_SMS_TEMPLATE;

    const rowsHtml = list
      .map((ev, idx) => {
        const matches = findCustomersForEvent(ev);
        const cust = matches.find((c) => hasValidPhone(c.phone)) || matches[0];
        const phone = (cust && hasValidPhone(cust.phone)) ? cust.phone : "";
        const msg = renderTomorrowSmsText(tomorrow, ev.startTime);
        tomorrowSmsMessages.push(msg);
        const smsHref = buildSmsHref(phone, msg);
        const canAlimtalk = Boolean(phone);
        const quickPhoneBox = !canAlimtalk
          ? `<div style="display:flex; gap:4px; align-items:center; width:100%; margin-top:6px;">
               <input type="tel" id="tmPhone_${idx}" placeholder="010-0000-0000 입력" oninput="formatPhoneInput(this)" style="flex:1; min-width:130px; padding:5px 8px; font-size:12px;" />
               <button type="button" class="btn btn-sm" onclick="saveTomorrowQuickPhone(${idx})">📞 번호 저장</button>
             </div>`
          : "";
        return `
        <div class="visit-row" style="flex-wrap:wrap;">
          <div style="flex:1; min-width:190px;">
            <b style="color:var(--taupe-dark);">${escapeHtml(ev.startTime)} · ${escapeHtml(ev.title)}</b><br />
            <span style="font-size:12px; color:var(--muted);">${phone ? escapeHtml(phone) : "연락처 미등록"}${matches.length > 1 ? ` (동명이인 ${matches.length}명)` : ""}</span>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${canAlimtalk ? `<button type="button" class="btn btn-sm btn-kakao" onclick="sendTomorrowAlimtalkOne(${idx}, this)">💛 알림톡</button>` : ""}
            ${smsHref ? `<a class="btn btn-sm" style="text-decoration:none;" href="${smsHref}">💬 문자 보내기</a>` : ""}
            <button type="button" class="btn btn-sm btn-kakao" onclick="shareTomorrowKakao(${idx}, this)">💛 카톡 보내기</button>
            <button type="button" class="btn btn-sm btn-outline" onclick="copyTextMsg(${idx})">📋 문구 복사</button>
          </div>
          ${quickPhoneBox}
        </div>`;
      })
      .join("");

    document.getElementById("tomorrowSmsBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px; flex-wrap:wrap;">
        <h3>📩 내일(${formatKoreanDate(tomorrow)}) 예약 안내 (${list.length}건)</h3>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-kakao" onclick="sendTomorrowAlimtalkBatch(this)">💛 내일 예약 알림톡 일괄 발송</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="toggleSmsTplBox()">✏️ 안내 문구 수정</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="closeTomorrowSmsModal()">닫기</button>
        </div>
      </div>
      <div id="smsTplBox" class="hidden" style="background:#faf8f5; border:1px solid var(--line); border-radius:10px; padding:12px; margin-bottom:12px;">
        <b style="font-size:12px; color:var(--taupe-dark); display:block; margin-bottom:4px;">예약 안내 기본 문구 편집 ({날짜}, {시간}은 자동 치환)</b>
        <textarea id="smsTplInput" rows="6" style="font-size:13px; line-height:1.5; margin-bottom:8px;">${escapeHtml(curTpl)}</textarea>
        <div style="display:flex; gap:6px; justify-content:flex-end;">
          <button type="button" class="btn btn-sm btn-outline" onclick="resetSmsTemplate()">기본 문구 복원</button>
          <button type="button" class="btn btn-sm" onclick="saveSmsTemplate()">문구 저장</button>
        </div>
      </div>
      <p style="font-size:12px; color:var(--muted); margin-bottom:10px;">
        • <b>[💛 카톡 보내기]</b>: 휴대폰에서 공유창이 바로 떠서 카카오톡 손님 톡방에 바로 보냅니다.<br />
        • <b>[💬 문자 보내기]</b>: 고객 번호와 문구가 자동 입력되어 무료 문자(0원)로 보냅니다.
      </p>
      ${rowsHtml || '<p style="font-size:13px; color:var(--muted); text-align:center; padding:24px 0;">내일 등록된 예약이 없습니다.</p>'}
    `;
    document.getElementById("tomorrowSmsModal").classList.add("open");
  };

  window.closeTomorrowSmsModal = function () {
    document.getElementById("tomorrowSmsModal").classList.remove("open");
  };

  window.shareTomorrowKakao = async function (idx, btnEl) {
    const msg = tomorrowSmsMessages[idx] || "";
    if (!msg) return;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    if (isMobile && navigator.share) {
      try {
        await navigator.share({ text: msg });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(msg);
      if (btnEl) {
        const orig = btnEl.textContent;
        btnEl.textContent = "✓ 복사됨! (Ctrl+V)";
        setTimeout(() => { btnEl.textContent = orig; }, 2000);
      }
    } else {
      alert(msg);
    }
  };

  window.copyTextMsg = function (idx) {
    const msg = tomorrowSmsMessages[idx] || "";
    if (!msg) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(() => alert("안내 문구가 복사되었습니다:\n\n" + msg));
    } else {
      alert(msg);
    }
  };

  window.openICloudEventModal = function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!ev) return;
    const guessed = guessNameFromTitle(ev.title);
    const matches = findCustomersForEvent(ev);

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
          return `<button class="btn btn-sm" style="width:100%; text-align:left; margin-top:6px;" onclick="jumpToCustomer(${m.id})">👤 ${escapeHtml(m.name)} (${escapeHtml(m.phone || "연락처 없음")} · 최근방문: ${escapeHtml(m.last_visit_date || "-")} · 선불 ${Number(m.prepaid || 0).toLocaleString()}원 · 잔여 ${rem}회)</button>`;
        })
        .join("");
      actionArea = `<div style="width:100%; margin-top:8px; padding-top:8px; border-top:1px solid var(--line);"><b style="font-size:12px; color:#b52b4f;">동명이인 ${matches.length}명 — 열 차트를 선택하세요:</b>${candBtns}</div>`;
    }

    const cleanDesc = String(ev.desc || "").replace(/\s*\[CID:\d+\]/g, "").trim();
    const firstCustWithPhone = matches.find((m) => hasValidPhone(m.phone));
    const alreadySentMark = (state.alimtalkSentEvents && state.alimtalkSentEvents[ev.id]) ? " (발송됨)" : "";
    const alimtalkBtn = firstCustWithPhone
      ? `<button type="button" class="btn btn-sm btn-kakao" onclick="sendEventBookingAlimtalk('${escapeHtml(ev.id)}', ${firstCustWithPhone.id}, this)">💛 예약확정 알림톡${alreadySentMark}</button>`
      : "";
    const noPhoneQuickBox = !firstCustWithPhone
      ? `<div style="width:100%; margin-top:10px; padding:10px; background:#fff9e6; border:1px solid #f0dc9c; border-radius:8px;">
           <b style="font-size:12px; color:#5a4100; display:block; margin-bottom:6px;">📵 등록된 휴대폰 번호가 없습니다. 아래에 입력하면 바로 저장·알림톡 발송이 가능합니다.</b>
           <div style="display:flex; gap:6px; flex-wrap:wrap;">
             <input type="tel" id="evQuickPhone" placeholder="010-0000-0000" oninput="formatPhoneInput(this)" style="flex:1; min-width:140px; padding:6px 10px; font-size:13px;" />
             <button type="button" class="btn btn-sm btn-outline" onclick="saveQuickPhoneForEvent('${escapeHtml(ev.id)}', false)">📞 번호 저장</button>
             <button type="button" class="btn btn-sm btn-kakao" onclick="saveQuickPhoneForEvent('${escapeHtml(ev.id)}', true)">💛 저장 후 알림톡</button>
           </div>
         </div>`
      : "";
    document.getElementById("eventDetailBody").innerHTML = `
      <h3 style="margin-bottom:8px;">📅 ${escapeHtml(ev.title)}</h3>
      <p style="font-size:13px; color:var(--muted); margin-bottom:12px;">
        일시: <b>${ev.date}</b> ${ev.allDay ? "하루 종일" : `${ev.startTime} ~ ${ev.endTime}`}<br />
        출처: iCloud 「직장」 캘린더
      </p>
      ${cleanDesc ? `<div style="background:#faf8f5; border:1px solid var(--line); padding:10px; border-radius:8px; font-size:13px; margin-bottom:14px;">${escapeHtml(cleanDesc)}</div>` : ""}
      <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:space-between; align-items:center;">
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="btn btn-sm btn-outline" onclick="openEditICloudEvent('${escapeHtml(ev.id)}')">✏️ 일정 수정</button>
          ${alimtalkBtn}
          <button class="btn btn-sm btn-danger" onclick="deleteICloudEvent('${escapeHtml(ev.id)}')">🗑 삭제</button>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-outline" onclick="closeEventModal()">닫기</button>
          ${matches.length <= 1 ? actionArea : ""}
        </div>
        ${matches.length > 1 ? actionArea : ""}
        ${noPhoneQuickBox}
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
    switchView("chart", true);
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
    switchView("chart", true);
  };

  window.deleteICloudEvent = async function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!confirm("이 일정을 iCloud 「직장」 캘린더에서 실제로 삭제할까요?")) return;
    try {
      const hrefQ = ev && ev.href ? `&href=${encodeURIComponent(ev.href)}` : "";
      const res = await fetch(
        `${ICLOUD_API_BASE}/events/${encodeURIComponent(evId)}?pin=${encodeURIComponent(API_PIN)}${hrefQ}`,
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

  function resetBookingSuggestUI() {
    selectedBookingCustId = null;
    const sug = document.getElementById("bkCustSuggest");
    const info = document.getElementById("bkSelectedCustInfo");
    if (sug) { sug.innerHTML = ""; sug.classList.add("hidden"); }
    if (info) { info.innerHTML = ""; info.classList.add("hidden"); }
  }

  window.onBookingCustSearch = function (rawQ) {
    const sug = document.getElementById("bkCustSuggest");
    const info = document.getElementById("bkSelectedCustInfo");
    if (info) info.classList.add("hidden");
    if (!sug) return;
    const q = String(rawQ || "").trim().toLowerCase();
    const digits = q.replace(/[^0-9]/g, "");
    if (!q) {
      sug.innerHTML = "";
      sug.classList.add("hidden");
      return;
    }
    const matches = (state.customers || []).filter((c) => {
      const cname = String(c.name || "").toLowerCase();
      const cphone = String(c.phone || "").replace(/[^0-9]/g, "");
      return cname.includes(q) || (digits.length >= 2 && cphone.includes(digits));
    }).slice(0, 8);

    if (!matches.length) {
      sug.innerHTML = '<div class="bk-suggest-item" style="color:var(--muted); cursor:default;">일치하는 기존 고객 없음 (입력한 제목 그대로 신규 예약 저장 가능)</div>';
      sug.classList.remove("hidden");
      return;
    }

    sug.innerHTML = matches.map((c) => {
      const rem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, Number(p.total || 0) - Number(p.used || 0)), 0);
      const prep = Number(c.prepaid || 0);
      return `
        <div class="bk-suggest-item" onclick="selectBookingCustomer(${c.id})">
          <span><b>${escapeHtml(c.name)}</b> <span style="color:var(--muted);">(${escapeHtml(c.phone || "번호없음")})</span></span>
          <span style="color:var(--taupe-dark); font-weight:700;">잔여 ${rem}회 · 선불 ${prep.toLocaleString()}원</span>
        </div>`;
    }).join("");
    sug.classList.remove("hidden");
  };

  window.selectBookingCustomer = function (cid) {
    const c = (state.customers || []).find((x) => x.id === cid);
    if (!c) return;
    selectedBookingCustId = c.id;
    document.getElementById("bkName").value = c.name || "";
    const bkPhoneEl = document.getElementById("bkPhone");
    if (bkPhoneEl) bkPhoneEl.value = hasValidPhone(c.phone) ? c.phone : "";
    const sug = document.getElementById("bkCustSuggest");
    if (sug) { sug.innerHTML = ""; sug.classList.add("hidden"); }

    const staffSel = document.getElementById("bkStaff");
    if (staffSel && c.staff) {
      const hasOpt = Array.from(staffSel.options).some((o) => o.value === c.staff);
      if (hasOpt) staffSel.value = c.staff;
    }

    const info = document.getElementById("bkSelectedCustInfo");
    if (info) {
      const remPkgs = (c.packages || []).filter((p) => Number(p.used || 0) < Number(p.total || 0));
      const pkgBtns = remPkgs.map((p) => {
        const nextNum = Number(p.used || 0) + 1;
        const txt = `${p.name} (${nextNum}/${p.total}회차)`;
        return `<button type="button" class="btn btn-sm btn-outline" style="margin-top:4px; margin-right:4px;" onclick="document.getElementById('bkTitle').value='${escapeHtml(txt)}'">+ ${escapeHtml(txt)}</button>`;
      }).join("");
      info.innerHTML = `
        <div><b>✓ ${escapeHtml(c.name)}</b> (${escapeHtml(c.phone || "번호없음")}) · 선불 <b>${Number(c.prepaid || 0).toLocaleString()}원</b></div>
        ${pkgBtns ? `<div style="margin-top:4px;"><span style="color:var(--muted);">보유 회원권 (누르면 시술칸 자동 입력):</span><br />${pkgBtns}</div>` : `<div style="color:var(--muted);">보유 중인 잔여 회원권 없음</div>`}
      `;
      info.classList.remove("hidden");
    }
  };

  // ================= v3.8.7: 시술·관리명 자동완성 (초성 + 영타 인식 + 다빈도 칩) =================
  const CHO_LIST = ["ㄱ","ㄲ","ㄴ","ㄷ","ㄸ","ㄹ","ㅁ","ㅂ","ㅃ","ㅅ","ㅆ","ㅇ","ㅈ","ㅉ","ㅊ","ㅋ","ㅌ","ㅍ","ㅎ"];
  const JUNG_LIST = ["ㅏ","ㅐ","ㅑ","ㅒ","ㅓ","ㅔ","ㅕ","ㅖ","ㅗ","ㅘ","ㅙ","ㅚ","ㅛ","ㅜ","ㅝ","ㅞ","ㅟ","ㅠ","ㅡ","ㅢ","ㅣ"];
  const JONG_LIST = ["","ㄱ","ㄲ","ㄳ","ㄴ","ㄵ","ㄶ","ㄷ","ㄹ","ㄺ","ㄻ","ㄼ","ㄽ","ㄾ","ㄿ","ㅀ","ㅁ","ㅂ","ㅄ","ㅅ","ㅆ","ㅇ","ㅈ","ㅊ","ㅋ","ㅌ","ㅍ","ㅎ"];
  const ENG_MAP = {
    r:"ㄱ",R:"ㄲ",s:"ㄴ",e:"ㄷ",E:"ㄸ",f:"ㄹ",a:"ㅁ",q:"ㅂ",Q:"ㅃ",t:"ㅅ",T:"ㅆ",d:"ㅇ",w:"ㅈ",W:"ㅉ",c:"ㅊ",z:"ㅋ",x:"ㅌ",v:"ㅍ",g:"ㅎ",
    k:"ㅏ",o:"ㅐ",i:"ㅑ",O:"ㅒ",j:"ㅓ",p:"ㅔ",u:"ㅕ",P:"ㅖ",h:"ㅗ",y:"ㅛ",n:"ㅜ",b:"ㅠ",m:"ㅡ",l:"ㅣ"
  };
  const DBL_VOWEL = {
    "ㅗㅏ":"ㅘ","ㅗㅐ":"ㅙ","ㅗㅣ":"ㅚ","ㅜㅓ":"ㅝ","ㅜㅔ":"ㅞ","ㅜㅣ":"ㅟ","ㅡㅣ":"ㅢ"
  };
  const DBL_JONG = {
    "ㄱㅅ":"ㄳ","ㄴㅈ":"ㄵ","ㄴㅎ":"ㄶ","ㄹㄱ":"ㄺ","ㄹㅁ":"ㄻ","ㄹㅂ":"ㄼ","ㄹㅅ":"ㄽ","ㄹㅌ":"ㄾ","ㄹㅍ":"ㄿ","ㄹㅎ":"ㅀ","ㅂㅅ":"ㅄ"
  };

  function extractChosung(str) {
    let out = "";
    for (const ch of String(str || "")) {
      const code = ch.charCodeAt(0);
      if (code >= 0xac00 && code <= 0xd7a3) {
        out += CHO_LIST[Math.floor((code - 0xac00) / 588)];
      } else {
        out += ch;
      }
    }
    return out;
  }

  function engToKo(str) {
    const tokens = [];
    for (const ch of String(str || "")) {
      const j = ENG_MAP[ch] || ENG_MAP[ch.toLowerCase()];
      tokens.push(j ? { j, isV: JUNG_LIST.includes(j) } : { raw: ch });
    }
    let res = "";
    let cho = -1, jung = -1, jong = 0, jong1 = "", jong2 = "";
    const flush = () => {
      if (cho >= 0 && jung >= 0) {
        res += String.fromCharCode(0xac00 + cho * 588 + jung * 28 + jong);
      } else if (cho >= 0) {
        res += CHO_LIST[cho];
      } else if (jung >= 0) {
        res += JUNG_LIST[jung];
      }
      cho = -1; jung = -1; jong = 0; jong1 = ""; jong2 = "";
    };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.raw !== undefined) { flush(); res += t.raw; continue; }
      if (!t.isV) {
        if (cho < 0) {
          cho = CHO_LIST.indexOf(t.j);
        } else if (jung < 0) {
          flush();
          cho = CHO_LIST.indexOf(t.j);
        } else if (jong === 0) {
          const nextV = tokens[i + 1] && tokens[i + 1].isV;
          const ji = JONG_LIST.indexOf(t.j);
          if (!nextV && ji > 0) { jong = ji; jong1 = t.j; }
          else { flush(); cho = CHO_LIST.indexOf(t.j); }
        } else if (!jong2 && DBL_JONG[jong1 + t.j]) {
          const nextV = tokens[i + 1] && tokens[i + 1].isV;
          if (!nextV) {
            const dj = DBL_JONG[jong1 + t.j];
            jong = JONG_LIST.indexOf(dj);
            jong2 = t.j;
          } else {
            flush();
            cho = CHO_LIST.indexOf(t.j);
          }
        } else {
          flush();
          cho = CHO_LIST.indexOf(t.j);
        }
      } else {
        if (cho >= 0 && jung < 0) {
          jung = JUNG_LIST.indexOf(t.j);
        } else if (cho >= 0 && jung >= 0 && jong === 0) {
          const dv = DBL_VOWEL[JUNG_LIST[jung] + t.j];
          if (dv) jung = JUNG_LIST.indexOf(dv);
          else { flush(); jung = JUNG_LIST.indexOf(t.j); }
        } else if (cho >= 0 && jung >= 0 && jong > 0) {
          if (jong2) {
            const keep = jong1, move = jong2;
            jong = JONG_LIST.indexOf(keep); jong2 = "";
            flush();
            cho = CHO_LIST.indexOf(move);
            jung = JUNG_LIST.indexOf(t.j);
          } else {
            const move = jong1;
            jong = 0; jong1 = "";
            flush();
            cho = CHO_LIST.indexOf(move);
            jung = JUNG_LIST.indexOf(t.j);
          }
        } else if (cho < 0 && jung >= 0) {
          const dv = DBL_VOWEL[JUNG_LIST[jung] + t.j];
          if (dv) jung = JUNG_LIST.indexOf(dv);
          else { flush(); jung = JUNG_LIST.indexOf(t.j); }
        } else {
          flush();
          jung = JUNG_LIST.indexOf(t.j);
        }
      }
    }
    flush();
    return res;
  }

  function getTreatmentCandidates() {
    const map = new Map();
    const upsert = (name, count, p1, note) => {
      const clean = String(name || "").trim();
      if (!clean) return;
      const cur = map.get(clean) || { name: clean, count: 0, p1: 0, note: "" };
      cur.count += count;
      if (!cur.p1 && p1) cur.p1 = p1;
      if (!cur.note && note) cur.note = note;
      map.set(clean, cur);
    };
    (state.customers || []).forEach((c) => {
      (c.visits || []).forEach((v) => {
        if (!v.isRefund && v.name) upsert(v.name, 1, 0, "");
      });
      (c.packages || []).forEach((p) => {
        if (p.name) upsert(p.name, 1, 0, "");
      });
    });
    (window.AMI_MENU_CATEGORIES || []).forEach((cat) => {
      (cat.items || []).forEach((it) => upsert(it.name, 0, it.p1 || 0, it.note || ""));
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"));
  }

  function searchTreatmentCandidates(rawQuery, limit = 10) {
    const list = getTreatmentCandidates();
    const q = String(rawQuery || "").trim().toLowerCase();
    if (!q) return list.slice(0, limit);
    const hasEng = /[a-zA-Z]/.test(q);
    const koFromEng = hasEng ? engToKo(String(rawQuery || "").trim()).toLowerCase() : "";
    const qCho = extractChosung(q);
    const engCho = koFromEng ? extractChosung(koFromEng) : "";

    return list.filter((it) => {
      const n = it.name.toLowerCase();
      const nNoSp = n.replace(/\s+/g, "");
      const nCho = extractChosung(nNoSp);
      if (n.includes(q) || nNoSp.includes(q.replace(/\s+/g, ""))) return true;
      if (qCho && nCho.includes(qCho)) return true;
      if (koFromEng && (n.includes(koFromEng) || nNoSp.includes(koFromEng.replace(/\s+/g, "")))) return true;
      if (engCho && nCho.includes(engCho)) return true;
      return false;
    }).slice(0, limit);
  }

  function renderQuickTreatChipsHtml(targetFn, limit) {
    const top = getTreatmentCandidates().slice(0, limit);
    return top.map((it) => `<button type="button" class="quick-treat-chip" data-name="${escapeHtml(it.name)}" data-p1="${it.p1 || 0}" onclick="${targetFn}(this.dataset.name, Number(this.dataset.p1 || 0))">${escapeHtml(it.name)}</button>`).join("");
  }

  window.onRecNameInput = function (rawVal) {
    const sug = document.getElementById("recNameSuggest");
    if (!sug) return;
    const matches = searchTreatmentCandidates(rawVal, 10);
    if (!matches.length) {
      sug.innerHTML = "";
      sug.classList.add("hidden");
      return;
    }
    sug.innerHTML = matches.map((it) => `
      <div class="bk-suggest-item" data-name="${escapeHtml(it.name)}" data-p1="${it.p1 || 0}" onclick="pickRecName(this.dataset.name, Number(this.dataset.p1 || 0))">
        <span><b>${escapeHtml(it.name)}</b>${it.note ? ` <span style="color:var(--muted);">· ${escapeHtml(it.note)}</span>` : ""}</span>
        <span style="color:var(--taupe-dark); font-weight:700;">${it.p1 ? it.p1.toLocaleString() + "원" : (it.count ? `${it.count}회` : "")}</span>
      </div>`).join("");
    sug.classList.remove("hidden");
  };

  window.pickRecName = function (name, p1) {
    const inp = document.getElementById("recName");
    if (inp) inp.value = name;
    const amtEl = document.getElementById("recAmount");
    if (amtEl && p1 > 0 && (!amtEl.value || amtEl.value === "0")) {
      amtEl.value = formatMoney(p1);
    }
    const sug = document.getElementById("recNameSuggest");
    if (sug) { sug.innerHTML = ""; sug.classList.add("hidden"); }
  };

  window.onBkTitleInput = function (rawVal) {
    const sug = document.getElementById("bkTitleSuggest");
    if (!sug) return;
    const matches = searchTreatmentCandidates(rawVal, 8);
    if (!matches.length) {
      sug.innerHTML = "";
      sug.classList.add("hidden");
      return;
    }
    sug.innerHTML = matches.map((it) => `
      <div class="bk-suggest-item" data-name="${escapeHtml(it.name)}" onclick="pickBkTitle(this.dataset.name)">
        <span><b>${escapeHtml(it.name)}</b></span>
        <span style="color:var(--muted); font-size:11px;">${it.count ? `사용 ${it.count}회` : "메뉴"}</span>
      </div>`).join("");
    sug.classList.remove("hidden");
  };

  window.pickBkTitle = function (name) {
    const inp = document.getElementById("bkTitle");
    if (inp) inp.value = name;
    const sug = document.getElementById("bkTitleSuggest");
    if (sug) { sug.innerHTML = ""; sug.classList.add("hidden"); }
  };

  function resetTreatmentSuggests() {
    ["recNameSuggest", "bkTitleSuggest"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.innerHTML = ""; el.classList.add("hidden"); }
    });
    const bkChips = document.getElementById("bkQuickTreatChips");
    if (bkChips) bkChips.innerHTML = renderQuickTreatChipsHtml("pickBkTitle", 6);
  }

  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t.closest || (!t.closest("#recName") && !t.closest("#recNameSuggest"))) {
      const s1 = document.getElementById("recNameSuggest");
      if (s1) s1.classList.add("hidden");
    }
    if (!t.closest || (!t.closest("#bkTitle") && !t.closest("#bkTitleSuggest"))) {
      const s2 = document.getElementById("bkTitleSuggest");
      if (s2) s2.classList.add("hidden");
    }
  });

  window.openBookingModal = function (dateStr, hourNum) {
    ensureBookingHourOptions();
    resetBookingSuggestUI();
    resetTreatmentSuggests();
    editingBookingUid = null;
    editingBookingHref = "";
    document.getElementById("bkModalTitle").textContent = "새 iCloud 「직장」 예약 등록";
    document.getElementById("bkSaveBtn").textContent = "iCloud에 바로 저장";
    document.getElementById("bkName").value = "";
    const bkPhoneEl = document.getElementById("bkPhone");
    if (bkPhoneEl) bkPhoneEl.value = "";
    document.getElementById("bkTitle").value = "";
    document.getElementById("bkDate").value = dateStr || todayISO(0);
    document.getElementById("bkHour").value = hourNum || 11;
    document.getElementById("bkMin").value = "00";
    document.getElementById("bkDur").value = "60";
    const bkChk = document.getElementById("bkSendAlimtalk");
    if (bkChk) bkChk.checked = false;
    document.getElementById("bookingModal").classList.add("open");
  };

  window.openEditICloudEvent = function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!ev) return;
    closeEventModal();
    ensureBookingHourOptions();
    resetBookingSuggestUI();
    resetTreatmentSuggests();
    editingBookingUid = ev.id;
    editingBookingHref = ev.href || "";
    const cidM = String(ev.desc || "").match(/\[CID:(\d+)\]/);
    if (cidM) selectedBookingCustId = Number(cidM[1]);
    document.getElementById("bkModalTitle").textContent = "✏️ iCloud 「직장」 일정 수정";
    document.getElementById("bkSaveBtn").textContent = "수정 내용 iCloud에 저장";
    document.getElementById("bkName").value = ev.title || "";
    const bkPhoneEl = document.getElementById("bkPhone");
    if (bkPhoneEl) {
      const mCust = cidM ? state.customers.find((x) => x.id === Number(cidM[1])) : findCustomersForEvent(ev).find((m) => hasValidPhone(m.phone));
      bkPhoneEl.value = (mCust && hasValidPhone(mCust.phone)) ? mCust.phone : "";
    }
    document.getElementById("bkTitle").value = String(ev.desc || "").replace(/\s*\[CID:\d+\]/g, "").replace(/^담당:\s*/, "");
    document.getElementById("bkDate").value = ev.date || todayISO(0);
    document.getElementById("bkHour").value = Math.min(21, Math.max(9, Number(ev.hour || 11)));
    document.getElementById("bkMin").value = Number(ev.minute || 0) >= 30 ? "30" : "00";
    const durOpt = [60, 90, 120].includes(Number(ev.durationMin)) ? String(ev.durationMin) : "60";
    document.getElementById("bkDur").value = durOpt;
    const bkChk = document.getElementById("bkSendAlimtalk");
    if (bkChk) bkChk.checked = false;
    document.getElementById("bookingModal").classList.add("open");
  };

  window.closeBookingModal = function () {
    document.getElementById("bookingModal").classList.remove("open");
  };

  window.openBookingModalForCust = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    openBookingModal(todayISO(14), 11);
    if (c) {
      selectedBookingCustId = c.id;
      document.getElementById("bkName").value = c.name || "";
      const bkPhoneEl = document.getElementById("bkPhone");
      if (bkPhoneEl) bkPhoneEl.value = hasValidPhone(c.phone) ? c.phone : "";
      document.getElementById("bkTitle").value = "재방문 관리";
    }
  };

  window.saveBooking = async function () {
    const name = document.getElementById("bkName").value.trim();
    const rawPhone = (document.getElementById("bkPhone") ? document.getElementById("bkPhone").value : "").trim();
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

    // 연락처가 입력되었으면 기존 고객 업데이트 또는 신규 고객 자동 등록
    let targetCust = selectedBookingCustId ? state.customers.find((x) => x.id === selectedBookingCustId) : null;
    if (hasValidPhone(rawPhone)) {
      if (targetCust) {
        if (!hasValidPhone(targetCust.phone)) {
          targetCust.phone = rawPhone;
          saveState();
        }
      } else {
        const cleanDigits = rawPhone.replace(/\D/g, "");
        targetCust = state.customers.find((x) => String(x.phone || "").replace(/\D/g, "") === cleanDigits);
        if (!targetCust) {
          const cleanCustName = name.split(/\s+/)[0].replace(/님$/, "").trim() || name;
          targetCust = normalizeCustomer({
            id: Date.now(),
            name: cleanCustName,
            phone: rawPhone,
            staff,
            memo: titleExtra ? `예약 등록: ${titleExtra}` : "예약 창 신규 등록"
          });
          state.customers.unshift(targetCust);
          saveState();
        }
        selectedBookingCustId = targetCust.id;
      }
    }

    const startTime = `${String(hour).padStart(2, "0")}:${min}`;
    const fullTitle = editingBookingUid ? name : `${name} ${titleExtra || "맞춤 상담"}`.trim();
    const cidTag = selectedBookingCustId ? ` [CID:${selectedBookingCustId}]` : "";
    const descVal = (titleExtra ? `담당: ${staff} / ${titleExtra}` : `담당: ${staff}`) + cidTag;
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
          pin: API_PIN,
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
      const shouldSendAt = Boolean(document.getElementById("bkSendAlimtalk") && document.getElementById("bkSendAlimtalk").checked);
      const savedCustId = selectedBookingCustId;
      const savedEvId = isEdit ? editingBookingUid : data.uid;
      closeBookingModal();
      renderCalendar();
      setTimeout(() => syncICloudEvents(false), 1200);
      if (shouldSendAt) {
        const matchedCust = savedCustId
          ? state.customers.find((x) => x.id === savedCustId)
          : state.customers.find((x) => String(x.name || "").replace(/\s+/g, "") === name.split(/\s+/)[0].replace(/\s+/g, "") && hasValidPhone(x.phone));
        if (matchedCust && hasValidPhone(matchedCust.phone)) {
          const atRes = await apiSendAlimtalk({
            kind: "booking",
            phone: matchedCust.phone,
            customerName: matchedCust.name,
            variables: {
              "#{고객명}": matchedCust.name,
              "#{예약일시}": `${formatKoreanDate(date)} ${startTime}`,
              "#{시술명}": titleExtra || "맞춤 관리"
            }
          });
          if (atRes.ok && savedEvId) {
            state.alimtalkSentEvents = state.alimtalkSentEvents || {};
            state.alimtalkSentEvents[savedEvId] = todayISO(0);
            saveState();
            renderCalendar();
          }
          alert(atRes.ok ? `💛 ${matchedCust.name}님께 예약 확정 알림톡을 발송했습니다!` : `예약은 저장되었으나 알림톡 발송 안내:\n${atRes.error || "발송 실패"}`);
        } else {
          alert("예약은 저장되었으나, 고객 연락처가 등록되어 있지 않아 알림톡을 보내지 못했습니다.");
        }
      }
    } catch (err) {
      alert("iCloud 저장 실패: " + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = editingBookingUid ? "수정 내용 iCloud에 저장" : "iCloud에 바로 저장"; }
    }
  };

  // ================= 페이스 · 바디 와이드 터치 필기 도안 =================
  let currentDiag = "face";
  let diagMode = "pen";
  let diagColor = "#d23044";
  let diagLineWidth = 2.5;
  const diagData = { face: null, body: null };
  const diagMarked = { face: false, body: false };
  const diagCanvas = document.getElementById("diagramCanvas");
  const dCtx = diagCanvas ? diagCanvas.getContext("2d") : null;
  let diagDrawing = false;

  const DIAG_IMG_MAP = {
    face: "assets/diagram_face.png?v=2.5",
    body: "assets/diagram_body.png?v=2.5"
  };

  window.switchDiagram = function (key) {
    if (!diagCanvas || !dCtx) return;
    diagData[currentDiag] = diagCanvas.toDataURL("image/png");
    currentDiag = key;
    document.querySelectorAll(".d-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-diag") === key));
    const bgImg = document.getElementById("diagBgImg");
    if (bgImg) bgImg.src = DIAG_IMG_MAP[key];
    dCtx.clearRect(0, 0, diagCanvas.width, diagCanvas.height);
    if (diagData[key]) {
      const img = new Image();
      img.onload = () => {
        const prevOp = dCtx.globalCompositeOperation;
        dCtx.globalCompositeOperation = "source-over";
        dCtx.drawImage(img, 0, 0);
        dCtx.globalCompositeOperation = prevOp;
      };
      img.src = diagData[key];
    }
  };

  window.setDiagramMode = function (m) {
    diagMode = m || "pen";
    const erBtn = document.getElementById("btnModeEraser");
    if (erBtn) erBtn.classList.toggle("diag-tool-active", diagMode === "eraser");
  };

  window.setDiagramColor = function (color, btn) {
    diagColor = color || "#d23044";
    setDiagramMode("pen");
    document.querySelectorAll(".diag-color-btn").forEach((b) => b.classList.toggle("diag-tool-active", b === btn));
  };

  window.setDiagramWidth = function (w, btn) {
    diagLineWidth = Number(w) || 2.5;
    setDiagramMode("pen");
    document.querySelectorAll(".diag-width-btn").forEach((b) => b.classList.toggle("diag-tool-active", b === btn));
  };

  window.clearCurrentDiagram = function () {
    if (dCtx && diagCanvas) dCtx.clearRect(0, 0, diagCanvas.width, diagCanvas.height);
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
    if (!diagCanvas || !dCtx) return;
    const p = getDiagPos(e);
    diagMarked[currentDiag] = true;
    diagDrawing = true;
    if (diagMode === "eraser") {
      dCtx.globalCompositeOperation = "destination-out";
      dCtx.strokeStyle = "rgba(0,0,0,1)";
      dCtx.lineWidth = 18;
    } else {
      dCtx.globalCompositeOperation = "source-over";
      dCtx.strokeStyle = diagColor;
      dCtx.lineWidth = diagLineWidth;
    }
    dCtx.lineCap = "round";
    dCtx.lineJoin = "round";
    dCtx.beginPath();
    dCtx.moveTo(p.x, p.y);
    e.preventDefault();
  }
  function onDiagMove(e) {
    if (!diagDrawing || !diagCanvas || !dCtx) return;
    const p = getDiagPos(e);
    dCtx.lineTo(p.x, p.y);
    dCtx.stroke();
    e.preventDefault();
  }
  function onDiagEnd() {
    if (!diagDrawing || !diagCanvas || !dCtx) return;
    diagDrawing = false;
    dCtx.globalCompositeOperation = "source-over";
    diagData[currentDiag] = diagCanvas.toDataURL("image/png");
  }
  if (diagCanvas) {
    diagCanvas.addEventListener("mousedown", onDiagStart);
    diagCanvas.addEventListener("mousemove", onDiagMove);
    window.addEventListener("mouseup", onDiagEnd);
    diagCanvas.addEventListener("touchstart", onDiagStart, { passive: false });
    diagCanvas.addEventListener("touchmove", onDiagMove, { passive: false });
    window.addEventListener("touchend", onDiagEnd);
  }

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
    const W = 960;
    const H = 540;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    const bgImg = await loadImageUrl(bgSrc);
    const scale = Math.min(W / bgImg.width, H / bgImg.height);
    const dw = bgImg.width * scale;
    const dh = bgImg.height * scale;
    ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    if (overlayDataUrl) {
      const ovImg = await loadImageUrl(overlayDataUrl);
      ctx.drawImage(ovImg, 0, 0, W, H);
    }
    return cv.toDataURL("image/jpeg", 0.88);
  }

  // ================= 전자 동의서 3종 탭 · 칩 · 플라즈마 문진 · 서명 =================
  let currentConsentType = "general";
  let consentAreaMode = "face";

  window.switchConsentAreaMode = function (mode) {
    consentAreaMode = mode === "body" || mode === "both" ? mode : "face";
    document.querySelectorAll(".area-mode-tabs .ctype-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-area") === consentAreaMode);
    });
    const fBox = document.getElementById("consentAreaFace");
    const bBox = document.getElementById("consentAreaBody");
    if (fBox) fBox.classList.toggle("hidden", consentAreaMode === "body");
    if (bBox) bBox.classList.toggle("hidden", consentAreaMode === "face");
  };

  const CHIPS = {
    visit_path: ["블로그", "SNS(인스타그램 등)", "지인소개", "간판", "기타"],
    skin_type: ["정상", "민감성", "아토피/습진", "색소질환", "지성", "건성", "여드름"],
    skin_concern: ["이마", "눈가", "볼", "턱선", "모공", "팔자주름", "여드름", "피부톤", "건조/민감/붉은기"],
    face_note: ["없음", "임신/수유", "당뇨질환", "혈압(고/저)", "심장질환", "술(음주)", "담배(흡연)", "운동"],
    body_concern: ["복부", "허벅지", "종아리", "등", "팔뚝", "셀룰라이트"],
    body_exp: ["없음", "다이어트주사", "기기관리", "지방흡입", "다이어트약복용", "마사지", "물리치료"],
    body_goal: ["치수", "라인", "탄력", "피로회복", "피부결&미백"],
    medical_history: ["없음", "임신/수유", "고혈압/저혈압", "심장질환", "당뇨", "임파선염", "갑상선", "자궁질환"],
    medications: ["없음", "호르몬제", "항생제", "혈액응고억제제"],
    allergy: ["없음", "화장품", "음식/약물"],
    lifestyle: ["술(음주)", "담배(흡연)", "운동", "해당 없음"],
    photo_consent: ["예", "아니오"],
    trial_skin_type: ["정상", "민감성", "아토피/습진", "색소질환", "지성", "건성", "여드름"],
    trial_skin_concern: ["이마", "눈가", "볼", "턱선", "모공", "팔자주름", "여드름", "피부톤", "건조/민감/붉은기"],
    trial_face_note: ["없음", "임신/수유", "당뇨질환", "혈압(고/저)", "심장질환", "술(음주)", "담배(흡연)", "운동"],
    trial_recent_proc: ["없음", "필링", "레이저", "보톡스/필러"],
    trial_medications: ["없음", "호르몬제", "항생제", "혈액응고억제제"],
    trial_allergy: ["없음", "화장품", "음식/약물"],
    trial_photo_consent: ["동의함", "동의하지 않음"]
  };

  const PLASMA_QUESTIONS = [
    { id: "pq1", text: "18세 미만 또는 65세 이상입니까?", warnOnYes: true },
    { id: "pq2", text: "리도카인 알러지가 있습니까?", warnOnYes: true },
    { id: "pq3", text: "(여성) 현재 임신중이거나 수유중입니까?", warnOnYes: true },
    { id: "pq4", text: "아토피(콜드플라즈마 가능) 타입입니까?", warnOnYes: true },
    { id: "pq5", text: "켈로이드 피부(패치테스트 후 가능) 타입입니까?", warnOnYes: true },
    { id: "pq6", text: "당뇨병, 심질환(스텐트, 심박기), 간질 등을 앓고 있습니까?", warnOnYes: true },
    { id: "pq7", text: "현재 몸상태가 좋지 않거나, 어떤 시술을 받고 있습니까?", warnOnYes: true },
    { id: "pq8", text: "항생제, 스테로이드, 라텍스에 대한 알레르기가 있습니까?", warnOnYes: true },
    { id: "pq9", text: "최근 3개월 이내 레이저, 보톡스, 필러, 필링 등을 받은 적이 있습니까?", warnOnYes: true },
    { id: "pq10", text: "항우울제, 스테로이드, 아스피린, 항응고제 등을 복용하고 있습니까?", warnOnYes: true },
    { id: "pq11", text: "피부 감염(활동하지 않더라도 헤르페스, 화농성 여드름) 등이 있습니까? (콜드플라즈마 가능)", warnOnYes: true },
    { id: "pq12", text: "자가면역질환이나 면역 체계에 영향을 미치는 질병을 앓은 적이 있습니까?", warnOnYes: true },
    { id: "pq13", text: "술(음주) 또는 담배(흡연)를 하십니까?", warnOnYes: false },
    {
      id: "pq_photo",
      text: "홍보용 사진촬영에 동의하십니까? *",
      sub: "시술부위만 부분적으로 편집하여 사용합니다.\n동의해 주시고 네이버 포토 리뷰 작성 시 5만원 상당 사은품을 증정해 드립니다.",
      warnOnYes: false
    }
  ];

  const pqBox = document.getElementById("plasmaQuestionsBox");
  if (pqBox) {
    pqBox.innerHTML = "";
    PLASMA_QUESTIONS.forEach((q, idx) => {
      const row = document.createElement("div");
      row.className = "plasma-q-row";
      const txt = document.createElement("div");
      txt.className = "plasma-q-text";
      txt.textContent = `${idx + 1}. ${q.text}`;
      if (q.sub) {
        const subEl = document.createElement("div");
        subEl.style.cssText = "font-size:11.5px; color:var(--muted); font-weight:400; margin-top:4px; line-height:1.5; white-space:pre-line;";
        subEl.textContent = q.sub;
        txt.appendChild(subEl);
      }
      const opts = document.createElement("div");
      opts.className = "plasma-q-opts";
      ["예", "아니오"].forEach((val) => {
        const lbl = document.createElement("label");
        lbl.className = "plasma-opt";
        const inp = document.createElement("input");
        inp.type = "radio";
        inp.name = q.id;
        inp.value = val;
        inp.addEventListener("change", () => {
          opts.querySelectorAll(".plasma-opt").forEach((o) => o.classList.remove("checked"));
          lbl.classList.add("checked");
        });
        lbl.appendChild(inp);
        lbl.appendChild(document.createTextNode(val));
        opts.appendChild(lbl);
      });
      row.appendChild(txt);
      row.appendChild(opts);
      pqBox.appendChild(row);
    });
  }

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
      inp.addEventListener("change", () => {
        if (single) box.querySelectorAll(".chip").forEach((c) => c.classList.remove("checked"));
        lbl.classList.toggle("checked", inp.checked);
      });
      lbl.appendChild(inp);
      lbl.appendChild(document.createTextNode(opt));
      box.appendChild(lbl);
    });
  });

  window.switchConsentType = function (ctype) {
    currentConsentType = ctype || "general";
    document.querySelectorAll(".ctype-tab").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-ctype") === currentConsentType);
    });
    const secGen = document.getElementById("consentSecGeneral");
    const secPla = document.getElementById("consentSecPlasma");
    const secTri = document.getElementById("consentSecTrial");
    const tGen = document.getElementById("termsGeneralTrial");
    const tPla = document.getElementById("termsPlasma");
    if (secGen) secGen.classList.toggle("hidden", currentConsentType !== "general");
    if (secPla) secPla.classList.toggle("hidden", currentConsentType !== "plasma");
    if (secTri) secTri.classList.toggle("hidden", currentConsentType !== "trial");
    if (tGen) tGen.classList.toggle("hidden", currentConsentType === "plasma");
    if (tPla) tPla.classList.toggle("hidden", currentConsentType !== "plasma");
    if (currentConsentType !== "general") switchDiagram("face");
  };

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

  window.formatPhoneInput = function (el) {
    if (!el) return;
    const d = String(el.value || "").replace(/\D/g, "").slice(0, 11);
    if (d.length <= 3) el.value = d;
    else if (d.length <= 7) el.value = `${d.slice(0, 3)}-${d.slice(3)}`;
    else el.value = `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  };

  window.resetConsentForm = function (askConfirm) {
    if (askConfirm && !confirm("작성 중인 동의서 내용을 모두 지우고 새로 시작할까요?")) return;
    ["cName", "cPhone", "cBirth", "cJob", "cAddr", "cFaceCustom", "cBodyCustom"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    if (typeof window.switchConsentAreaMode === "function") window.switchConsentAreaMode("face");
    document.querySelectorAll("#consentForm .chips input").forEach((inp) => {
      inp.checked = false;
      if (inp.parentElement) inp.parentElement.classList.remove("checked", "on");
    });
    document.querySelectorAll("#plasmaQuestionsBox input[type='radio']").forEach((inp) => {
      inp.checked = false;
      if (inp.parentElement) inp.parentElement.classList.remove("checked");
    });
    document.querySelectorAll(".plasma-term-chk").forEach((chk) => {
      chk.checked = false;
    });
    diagData.face = null;
    diagData.body = null;
    diagMarked.face = false;
    diagMarked.body = false;
    currentDiag = "face";
    document.querySelectorAll(".d-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-diag") === "face"));
    const bgImg = document.getElementById("diagBgImg");
    if (bgImg) bgImg.src = DIAG_IMG_MAP.face;
    if (dCtx && diagCanvas) dCtx.clearRect(0, 0, diagCanvas.width, diagCanvas.height);
    setDiagramMode("pen");
    clearSig();
    const agree = document.getElementById("agreeTerms");
    if (agree) agree.checked = false;
    consentTargetCustId = null;
    updateConsentTargetBanner();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  function updateConsentTargetBanner() {
    const banner = document.getElementById("consentTargetBanner");
    const txt = document.getElementById("consentTargetBannerText");
    const subBtn = document.getElementById("consentSubmitBtn");
    const backBtn = document.getElementById("consentBackChartBtn");
    if (backBtn) backBtn.classList.toggle("hidden", guestMode);
    const c = consentTargetCustId != null ? (state.customers || []).find((x) => x.id === consentTargetCustId) : null;
    const targetName = c ? c.name : (activeTabletQueue && activeTabletQueue.custId === consentTargetCustId ? activeTabletQueue.name : "");
    const targetPhone = c ? c.phone : (activeTabletQueue && activeTabletQueue.custId === consentTargetCustId ? activeTabletQueue.phone : "");
    if (targetName) {
      if (txt) {
        txt.innerHTML = guestMode
          ? `🔗 <b>${escapeHtml(targetName)}</b>님 시술동의서 — 아래 내용 확인 후 서명해 주세요.`
          : `🔗 기존 고객 차트 연결됨: <b>${escapeHtml(targetName)}</b> (${escapeHtml(targetPhone || "연락처 없음")}) — 저장 시 신규 생성 없이 이 고객 차트에 바로 반영됩니다.`;
      }
      if (banner) banner.classList.remove("hidden");
      if (subBtn && !subBtn.disabled) subBtn.textContent = guestMode ? `${targetName}님 동의서 제출` : `${targetName}님 차트에 동의서 저장`;
    } else {
      if (banner) banner.classList.add("hidden");
      if (subBtn && !subBtn.disabled) subBtn.textContent = "동의서 제출 및 저장";
    }
  }

  window.clearConsentTargetCust = function () {
    consentTargetCustId = null;
    activeTabletQueue = null;
    updateConsentTargetBanner();
  };

  function applyTabletQueueToForm(q) {
    if (!q) return;
    resetConsentForm(false);
    activeTabletQueue = q;
    tabletLastReqId = q.reqId;
    consentTargetCustId = q.custId;
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v || "";
    };
    setVal("cName", q.name);
    setVal("cPhone", q.phone && q.phone !== "연락처 미등록" ? q.phone : "");
    setVal("cBirth", q.birth);
    setVal("cJob", q.job);
    setVal("cAddr", q.address);
    updateConsentTargetBanner();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function pollTabletQueue() {
    if (!guestMode) return;
    const q = await fetchTabletQueue();
    if (!q || q.status !== "pending") return;
    if (q.reqId === tabletLastReqId) return;
    if (sigSigned) return;
    applyTabletQueueToForm(q);
  }

  function startTabletQueuePolling() {
    stopTabletQueuePolling();
    tabletPollTimer = setInterval(pollTabletQueue, 3000);
  }

  function stopTabletQueuePolling() {
    if (tabletPollTimer) {
      clearInterval(tabletPollTimer);
      tabletPollTimer = null;
    }
  }

  function stopNotebookTabletWatch() {
    if (notebookWatchTimer) {
      clearInterval(notebookWatchTimer);
      notebookWatchTimer = null;
    }
    notebookWatchReqId = null;
    notebookWatchCount = 0;
  }

  function setTabletSendBanner(htmlText, isDone) {
    const banner = document.getElementById("tabletSendBanner");
    const txt = document.getElementById("tabletSendBannerText");
    const actions = document.getElementById("tabletSendBannerActions");
    if (!banner || !txt) return;
    txt.innerHTML = htmlText;
    banner.classList.toggle("done", Boolean(isDone));
    if (actions) actions.classList.toggle("hidden", Boolean(isDone));
    banner.classList.remove("hidden");
  }

  function startNotebookTabletWatch(reqId, custId, custName) {
    stopNotebookTabletWatch();
    notebookWatchReqId = reqId;
    notebookWatchCount = 0;
    notebookWatchTimer = setInterval(async () => {
      if (++notebookWatchCount > 600) {
        stopNotebookTabletWatch();
        return;
      }
      const q = await fetchTabletQueue();
      if (!q || q.reqId !== reqId) {
        stopNotebookTabletWatch();
        const b = document.getElementById("tabletSendBanner");
        if (b) b.classList.add("hidden");
        return;
      }
      if (q.status === "done") {
        stopNotebookTabletWatch();
        const memoEl = document.getElementById("memoField");
        const keepMemo = (memoDirtyCustId != null && selectedCustId === memoDirtyCustId && memoEl)
          ? { custId: memoDirtyCustId, text: memoEl.value }
          : null;
        await window.loadCloudState(false);
        if (keepMemo) {
          const tc = (state.customers || []).find((x) => x.id === keepMemo.custId);
          if (tc && tc.memo !== keepMemo.text) {
            tc.memo = keepMemo.text;
            saveState();
            renderCustomerDetail();
          }
        }
        setTabletSendBanner(`✅ <b>${escapeHtml(custName)}</b>님 태블릿 동의서 작성이 완료되어 차트에 자동 반영되었습니다!`, true);
        await saveTabletQueue(null);
        setTimeout(() => {
          if (!notebookWatchTimer) {
            const b = document.getElementById("tabletSendBanner");
            if (b) b.classList.add("hidden");
          }
        }, 6000);
      }
    }, 3000);
  }

  window.sendConsentToTablet = async function (custId) {
    const c = (state.customers || []).find((x) => x.id === custId);
    if (!c) return;
    const memoEl = document.getElementById("memoField");
    if (selectedCustId === custId && memoEl && c.memo !== memoEl.value) {
      c.memo = memoEl.value;
    }
    const pushed = await pushStateToCloud();
    if (!pushed) {
      alert("클라우드 저장에 실패해 태블릿 전송을 중단했습니다. 네트워크를 확인해 주세요.");
      return;
    }
    if (memoDirtyCustId === custId) memoDirtyCustId = null;
    const reqId = String(Date.now());
    mySentTabletReqIds.add(reqId);
    const q = {
      reqId,
      custId: c.id,
      name: c.name || "",
      phone: c.phone && c.phone !== "연락처 미등록" ? c.phone : "",
      birth: c.birth || "",
      job: c.job || "",
      address: c.address || "",
      status: "pending",
      createdAt: new Date().toISOString()
    };
    const ok = await saveTabletQueue(q);
    if (!ok) {
      alert("태블릿 전송에 실패했습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    setTabletSendBanner(`📱 태블릿으로 <b>${escapeHtml(c.name)}</b>님 동의서를 보냈습니다 — 손님 서명이 끝나면 자동으로 차트에 반영됩니다.`, false);
    startNotebookTabletWatch(reqId, c.id, c.name);
  };

  window.cancelTabletConsentSend = async function () {
    stopNotebookTabletWatch();
    await saveTabletQueue(null);
    const banner = document.getElementById("tabletSendBanner");
    if (banner) banner.classList.add("hidden");
  };

  function hideAdminTabletAlert() {
    pendingAdminTabletQueue = null;
    const el = document.getElementById("adminTabletAlert");
    if (el) el.classList.add("hidden");
  }

  async function pollAdminTabletAlert() {
    if (guestMode || document.visibilityState === "hidden") return;
    const shell = document.getElementById("appShell");
    if (!shell || shell.classList.contains("hidden")) return;
    const q = await fetchTabletQueue();
    if (!q || q.status !== "pending" || mySentTabletReqIds.has(q.reqId) || q.reqId === dismissedAdminReqId || notebookWatchReqId === q.reqId) {
      hideAdminTabletAlert();
      return;
    }
    pendingAdminTabletQueue = q;
    const txt = document.getElementById("adminTabletAlertText");
    if (txt) {
      txt.innerHTML = `📱 <b>${escapeHtml(q.name || "고객")}</b>님 (${escapeHtml(q.phone || "연락처 없음")}) 시술동의서 요청이 도착했습니다!`;
    }
    const el = document.getElementById("adminTabletAlert");
    if (el) el.classList.remove("hidden");
  }

  function startAdminTabletAlertPolling() {
    stopAdminTabletAlertPolling();
    adminTabletPollTimer = setInterval(pollAdminTabletAlert, 4000);
  }

  function stopAdminTabletAlertPolling() {
    if (adminTabletPollTimer) {
      clearInterval(adminTabletPollTimer);
      adminTabletPollTimer = null;
    }
  }

  window.dismissAdminTabletAlert = function () {
    if (pendingAdminTabletQueue) dismissedAdminReqId = pendingAdminTabletQueue.reqId;
    hideAdminTabletAlert();
  };

  window.acceptAdminTabletConsent = function () {
    const q = pendingAdminTabletQueue;
    if (!q) return;
    stopAdminTabletAlertPolling();
    hideAdminTabletAlert();
    guestMode = true;
    loginRole = "guest";
    document.getElementById("guestBackBtn").classList.remove("hidden");
    applyRoleUI();
    switchView("consent");
    applyTabletQueueToForm(q);
    startTabletQueuePolling();
  };

  window.openConsentForCust = function (custId) {
    const c = (state.customers || []).find((x) => x.id === custId);
    if (!c) return;
    resetConsentForm(false);
    consentTargetCustId = c.id;
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v || "";
    };
    setVal("cName", c.name);
    setVal("cPhone", c.phone && c.phone !== "연락처 미등록" ? c.phone : "");
    setVal("cBirth", c.birth);
    setVal("cJob", c.job);
    setVal("cAddr", c.address);
    updateConsentTargetBanner();
    switchView("consent", true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  function getChecked(grp) {
    return Array.from(document.querySelectorAll(`input[name="${grp}"]:checked`)).map((i) => i.value);
  }

  document.getElementById("consentForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (currentConsentType === "general" && !getChecked("photo_consent").length) {
      alert("홍보용 사진 촬영 동의 여부를 선택해 주세요.");
      return;
    }
    if (currentConsentType === "trial" && !getChecked("trial_photo_consent").length) {
      alert("촬영본 마케팅 활용 동의 여부를 선택해 주세요.");
      return;
    }
    if (currentConsentType === "plasma") {
      const unanswered = PLASMA_QUESTIONS.find((q) => !getChecked(q.id).length);
      if (unanswered) {
        alert(`플라즈마 안전 문진 항목을 모두 선택해 주세요.\n(${unanswered.text})`);
        return;
      }
      const termChks = Array.from(document.querySelectorAll(".plasma-term-chk"));
      if (termChks.some((chk) => !chk.checked)) {
        alert("플라즈마 시술 동의 체크박스 5가지를 모두 체크해 주세요.");
        return;
      }
    }
    if (!document.getElementById("agreeTerms").checked) {
      alert("위 기재된 내용 및 약관 동의에 체크해 주세요.");
      return;
    }
    if (!sigSigned) {
      alert("전자 서명을 해 주세요.");
      return;
    }
    const subBtn = document.getElementById("consentSubmitBtn");
    if (subBtn && subBtn.disabled) return;
    if (subBtn) {
      subBtn.disabled = true;
      subBtn.textContent = "저장 중...";
    }
    try {
      const synced = await window.loadCloudState(false);
      if (!synced && guestMode && !(state.customers && state.customers.length)) {
        alert("클라우드 고객 목록 연결에 실패해 저장을 중단했습니다.\n네트워크(와이파이)를 확인한 뒤 다시 눌러주세요.");
        return;
      }
      if (diagCanvas) diagData[currentDiag] = diagCanvas.toDataURL("image/png");
      const name = document.getElementById("cName").value.trim();
      const phone = document.getElementById("cPhone").value.trim();
      const normPhone = phone.replace(/\D/g, "");
      const normName = name.replace(/\s+/g, "").toLowerCase();
      let cust = null;
      if (consentTargetCustId != null) {
        cust = state.customers.find((c) => c.id === consentTargetCustId) || null;
      }
      const isLinkedTarget = Boolean(consentTargetCustId != null && cust && cust.id === consentTargetCustId);
      if (!cust) {
        cust = state.customers.find((c) => {
          const cp = String(c.phone || "").replace(/\D/g, "");
          return (normPhone && cp === normPhone) || (phone && c.phone === phone);
        }) || null;
      }
      if (!cust && normName) {
        cust = state.customers.find((c) => {
          const cn = String(c.name || "").replace(/\s+/g, "").toLowerCase();
          const cp = String(c.phone || "").replace(/\D/g, "");
          const noPhone = !cp || String(c.phone || "").trim() === "연락처 미등록";
          return cn === normName && noPhone;
        }) || null;
      }
      if (!cust) {
        cust = normalizeCustomer({ id: Date.now(), name, phone });
        state.customers.unshift(cust);
      }
      cust.name = name;
      if (phone) cust.phone = phone;
      const birthVal = document.getElementById("cBirth").value.trim();
      const jobVal = document.getElementById("cJob").value.trim();
      const addrVal = document.getElementById("cAddr").value.trim();
      const visitPathVal = getChecked("visit_path").join(", ");
      if (birthVal) cust.birth = birthVal;
      if (jobVal) cust.job = jobVal;
      if (addrVal) cust.address = addrVal;
      if (visitPathVal) cust.visit_path = visitPathVal;
      cust.consent_date = todayISO(0);

      let typeLabel = "일반 관리 동의서";
      let photoAgree = false;
      let warnings = [];

      if (currentConsentType === "general") {
        if (consentAreaMode !== "body") {
          cust.skin_type = getChecked("skin_type");
          cust.skin_concern = getChecked("skin_concern");
          const fc = document.getElementById("cFaceCustom");
          if (fc && fc.value.trim()) cust.face_custom = fc.value.trim();
        }
        if (consentAreaMode !== "face") {
          cust.body_concern = getChecked("body_concern");
          cust.body_exp = getChecked("body_exp");
          cust.body_goal = getChecked("body_goal");
          const bc = document.getElementById("cBodyCustom");
          if (bc && bc.value.trim()) cust.body_custom = bc.value.trim();
        }
        cust.medical_history = getChecked("medical_history");
        cust.medications = getChecked("medications");
        cust.allergy = getChecked("allergy");
        cust.lifestyle = getChecked("lifestyle");
        photoAgree = getChecked("photo_consent")[0] === "예";
      } else if (currentConsentType === "plasma") {
        typeLabel = "플라즈마 시술 동의서";
        photoAgree = getChecked("pq_photo")[0] === "예";
        PLASMA_QUESTIONS.forEach((q) => {
          const ans = getChecked(q.id)[0];
          if (q.warnOnYes && ans === "예") warnings.push(q.text.replace(/\?$/, ""));
          if (q.id === "pq13" && ans === "예") {
            cust.lifestyle = Array.from(new Set([...(cust.lifestyle || []), "술/담배 있음"]));
          }
        });
      } else if (currentConsentType === "trial") {
        typeLabel = "체험단 고객 관리 동의서";
        cust.skin_type = getChecked("trial_skin_type");
        cust.skin_concern = getChecked("trial_skin_concern");
        cust.face_note = getChecked("trial_face_note");
        cust.recent_proc = getChecked("trial_recent_proc");
        cust.medications = getChecked("trial_medications");
        cust.allergy = getChecked("trial_allergy");
        photoAgree = getChecked("trial_photo_consent")[0] === "동의함";
        if (!Array.isArray(cust.tags)) cust.tags = [];
        if (!cust.tags.includes("체험단")) cust.tags.push("체험단");
      }
      cust.photo_consent = photoAgree;

      const composedDiag = {};
      for (const k of ["face", "body"]) {
        if (diagMarked[k] && diagData[k]) {
          const dUrl = await composeDiagramWithBg(DIAG_IMG_MAP[k], diagData[k]);
          composedDiag[k] = await uploadMediaToCloud(dUrl, "jpg");
        }
      }
      cust.diagrams = { ...(cust.diagrams || {}), ...composedDiag };
      cust.signature = await uploadMediaToCloud(sigCanvas.toDataURL("image/png"), "png");
      if (!Array.isArray(cust.consents)) cust.consents = [];
      cust.consents.unshift({
        type: currentConsentType,
        typeLabel,
        date: todayISO(0),
        photo_consent: photoAgree,
        warnings
      });

      selectedCustId = cust.id;
      selectedVisitDate = "ALL";
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state));
      } catch (storageErr) {
        console.warn("로컬 보조 캐시 생략(클라우드 저장 사용):", storageErr.name || storageErr);
      }
      clearTimeout(cloudSyncTimer);
      const cloudOk = await pushStateToCloud();
      if (!cloudOk) {
        alert("이 기기에는 임시 저장되었으나 클라우드 서버 전송에 실패했습니다.\n네트워크 확인 후 다시 한 번 제출하거나 동기화를 눌러주세요.");
        return;
      }
      if (activeTabletQueue && activeTabletQueue.reqId) {
        await saveTabletQueue({ ...activeTabletQueue, status: "done", completedAt: new Date().toISOString() });
        activeTabletQueue = null;
      }
      resetConsentForm(false);
      renderCalendar();
      renderCustomerList();
      renderCustomerDetail();
      alert(guestMode
        ? `감사합니다! ${cust.name}님 ${typeLabel} 제출이 완료되었습니다.`
        : (isLinkedTarget ? `${cust.name}님 차트에 ${typeLabel} 저장이 완료되었습니다!` : `${typeLabel} 저장 및 고객 등록이 완료되었습니다!`));
      if (!guestMode) switchView("chart", true);
    } catch (err) {
      console.error("전자동의서 저장 실패:", err);
      alert("전자동의서 저장 중 오류가 발생했습니다.\n(" + (err && err.message ? err.message : err) + ")\n잠시 후 다시 눌러주세요.");
    } finally {
      if (subBtn) {
        subBtn.disabled = false;
        updateConsentTargetBanner();
      }
    }
  });

  // ================= 고객 목록 (1,153명 필터 + 페이징 + 상단 빠른 검색) =================
  window.onQuickChartSearch = function (rawQ) {
    const box = document.getElementById("quickChartSuggest");
    if (!box) return;
    const q = String(rawQ || "").trim().toLowerCase();
    if (!q) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    const digitsQ = q.replace(/\D/g, "");
    const hits = state.customers.filter((c) => {
      const name = String(c.name || "").toLowerCase();
      const phone = String(c.phone || "").toLowerCase();
      const phoneDigits = phone.replace(/\D/g, "");
      const memo = String(c.memo || "").toLowerCase();
      const tags = (c.tags || []).join(" ").toLowerCase();
      return name.includes(q) || phone.includes(q) || (digitsQ.length >= 2 && phoneDigits.includes(digitsQ)) || memo.includes(q) || tags.includes(q);
    }).slice(0, 10);

    if (!hits.length) {
      box.innerHTML = `<div class="bk-suggest-item" style="color:var(--muted); cursor:default;">검색 결과 없음 — 「+ 고객 추가」로 등록할 수 있습니다.</div>`;
      box.classList.remove("hidden");
      return;
    }
    box.innerHTML = hits.map((c) => {
      const phoneTxt = hasValidPhone(c.phone) ? escapeHtml(c.phone) : "연락처 없음";
      return `<div class="bk-suggest-item" onclick="selectCust(${c.id})">
        <b>${escapeHtml(c.name)}</b> <span style="font-size:12px; color:var(--muted);">${phoneTxt}</span>
      </div>`;
    }).join("");
    box.classList.remove("hidden");
  };

  document.addEventListener("click", (e) => {
    const wrap = document.querySelector(".quick-chart-search-wrap");
    const box = document.getElementById("quickChartSuggest");
    if (box && wrap && !wrap.contains(e.target)) {
      box.classList.add("hidden");
    }
  });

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

  function isTrialCustomer(c) {
    if (!c) return false;
    if ((c.tags || []).some((t) => String(t).includes("체험단"))) return true;
    if ((c.consents || []).some((cs) => cs.type === "trial" || String(cs.typeLabel || "").includes("체험단"))) return true;
    if (String(c.grade || "").includes("체험단")) return true;
    if (String(c.memo || "").includes("체험단")) return true;
    return false;
  }

  window.openQuickCustModal = function () {
    document.getElementById("qName").value = "";
    document.getElementById("qPhone").value = "";
    document.getElementById("qMemo").value = "";
    const qTrialEl = document.getElementById("qIsTrial");
    if (qTrialEl) qTrialEl.checked = false;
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
    const isTrial = Boolean(document.getElementById("qIsTrial") && document.getElementById("qIsTrial").checked);
    const cust = normalizeCustomer({ id: Date.now(), name, phone, memo, tags: isTrial ? ["체험단"] : [] });
    state.customers.unshift(cust);
    selectedCustId = cust.id;
    selectedVisitDate = "ALL";
    saveState();
    closeQuickCustModal();
    renderChartView();
  };

  window.renderCustomerList = function () {
    const unpaidCustCnt = state.customers.filter((c) => Number(c.unpaid || 0) > 0).length;
    const noPhoneCnt = state.customers.filter((c) => !hasValidPhone(c.phone)).length;
    const filters = [
      { k: "all", label: "전체" },
      { k: "member", label: "선불·횟수권" },
      { k: "vip", label: "VIP" },
      { k: "trial", label: "체험단" },
      { k: "unpaid", label: unpaidCustCnt > 0 ? `미수금 (${unpaidCustCnt})` : "미수금" },
      { k: "nophone", label: noPhoneCnt > 0 ? `📵 번호없음 (${noPhoneCnt})` : "📵 번호없음" },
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
      if (custFilter === "trial") {
        return isTrialCustomer(c);
      }
      if (custFilter === "unpaid") {
        return Number(c.unpaid || 0) > 0;
      }
      if (custFilter === "nophone") {
        return !hasValidPhone(c.phone);
      }
      if (custFilter === "recent") {
        return Boolean(c.last_visit_date || (c.visits && c.visits.length));
      }
      return true;
    });

    if (custFilter === "unpaid") {
      filtered = [...filtered].sort((a, b) => Number(b.unpaid || 0) - Number(a.unpaid || 0));
    } else if (custFilter === "recent") {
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
        const unp = Number(c.unpaid || 0);
        const trialBadge = isTrialCustomer(c) ? `<span class="badge b-trial">체험단</span>` : "";
        const debtBadge = unp > 0 ? `<span class="badge b-debt">미수 ${unp.toLocaleString()}원</span>` : "";
        return `
        <div class="cust-item ${c.id === selectedCustId ? "active" : ""}" onclick="selectCust(${c.id})">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
            <b>${escapeHtml(c.name)}</b>
            <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
              ${debtBadge}
              ${trialBadge}
              <span class="badge ${c.grade && c.grade !== "기본등급" ? "b-ok" : ""}" style="background:#f3ede5; color:var(--taupe-dark);">${escapeHtml(c.grade || "기본등급")}</span>
            </div>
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
    selectedPhotoIds.clear();
    selectedVisitDate = "ALL";
    const qs = document.getElementById("quickChartSearch");
    if (qs) qs.value = "";
    const qbox = document.getElementById("quickChartSuggest");
    if (qbox) qbox.classList.add("hidden");
    window.toggleCustListDrawer(false);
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

    // 보유 회원권 (횟수권) + 상단 강조 카드 + 접힘 관리 메뉴
    const availPkgs = (c.packages || []).filter((p) => Number(p.used || 0) < Number(p.total || 0));
    const pkgRows = (c.packages || [])
      .map((p) => {
        const usedDates = Array.isArray(p.used_dates) ? p.used_dates : [];
        const datesHtml = usedDates.length
          ? `<div style="margin-top:5px; display:flex; flex-wrap:wrap; gap:4px;">${usedDates.map((ud, i) => `<span style="display:inline-flex; align-items:center; gap:3px; font-size:10px; background:#f3ede5; padding:1px 6px; border-radius:4px;">${i + 1}회: ${escapeHtml(ud)}<button type="button" onclick="removePackageUsedDate(${c.id}, ${p.id}, ${i})" title="이 회차 날짜 삭제" style="border:none; background:none; color:#a33; font-weight:700; cursor:pointer; padding:0 2px; font-size:11px; line-height:1;">×</button></span>`).join("")}</div>`
          : "";
        const refundTag = p.refunded ? `<span class="badge badge-refund" style="margin-left:4px;">환불완료</span>` : "";
        const transferTag = p.transferredTo ? `<span class="badge" style="background:#eee; color:#555; margin-left:4px;">${escapeHtml(p.transferredTo)}님 양도</span>` : "";
        const rem = Math.max(0, Number(p.total || 0) - Number(p.used || 0));
        const remPill = rem > 0
          ? `<span class="pkg-rem-pill">남은 ${rem}회</span>`
          : `<span class="pkg-rem-pill empty">소진 완료</span>`;
        return `
      <div class="pkg-card-top">
        <div style="flex:1; min-width:200px;">
          <b>${escapeHtml(p.name)}</b> ${remPill}${refundTag}${transferTag}<br />
          <span style="font-size:11px; color:var(--muted);">${p.used}/${p.total}회 사용 · 등록일 ${escapeHtml(p.date || "-")} · ${escapeHtml(p.method || "카드")} ${Number(p.amount || 0).toLocaleString()}원</span>
          ${datesHtml}
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" style="background:#2f855a; color:#fff; border-color:#2f855a;" onclick="startUsePackageInForm(${c.id}, ${p.id})" ${rem <= 0 ? "disabled style='opacity:0.4; background:#2f855a; color:#fff;'" : ""}>✅ 오늘 1회 사용 + 메모</button>
          <details class="pkg-more-menu">
            <summary class="btn btn-sm btn-outline">⚙️ 관리</summary>
            <div class="pkg-more-pop">
              <button type="button" class="btn btn-sm" onclick="deductSession(${c.id}, ${p.id})" ${rem <= 0 ? "disabled style='opacity:0.4'" : ""}>⚡ 메모 없이 즉시 1회 차감</button>
              <button type="button" class="btn btn-sm btn-outline" onclick="openAdjustPackageModal(${c.id}, ${p.id}, 1)">+1 추가 (복구)</button>
              <button type="button" class="btn btn-sm btn-outline" onclick="openAdjustPackageModal(${c.id}, ${p.id}, -1)" ${rem <= 0 ? "disabled style='opacity:0.4'" : ""}>-1 수동 차감</button>
              ${!p.refunded && rem > 0 ? `<button type="button" class="btn btn-sm btn-danger" onclick="openRefundPackageModal(${c.id}, ${p.id})">↩ 환불</button>` : ""}
              <button type="button" class="btn btn-sm btn-outline" onclick="openEditPackageModal(${c.id}, ${p.id})">✏️ 수정 · 양도</button>
              <button type="button" class="btn btn-sm btn-danger" onclick="deletePackage(${c.id}, ${p.id})">🗑 회원권 삭제</button>
            </div>
          </details>
        </div>
      </div>`;
      })
      .join("");

    // 방문 · 시술 · 결제 이력 (날짜별 묶음 + 유형 뱃지)
    const sortedVisits = [...(c.visits || [])]
      .filter((v) => selectedVisitDate === "ALL" || v.date === selectedVisitDate)
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);

    const usedLegacyPhotoDates = new Set();
    const visitDayMap = new Map();
    sortedVisits.forEach((v) => {
      const dt = v.date || "날짜 미상";
      if (!visitDayMap.has(dt)) visitDayMap.set(dt, []);
      visitDayMap.get(dt).push(v);
    });
    const visitRows = Array.from(visitDayMap.entries())
      .map(([dt, dayItems]) => {
        const dayPaid = dayItems.reduce((sum, x) => {
          const a = Number(x.amount || 0);
          return a > 0 && !x.isRefund ? sum + a : sum;
        }, 0);
        const rowsHtml = dayItems
          .map((v) => {
            const payDetail = formatMethodDetail(v);
            const amtNum = Number(v.amount || 0);
            const isRef = Boolean(v.isRefund) || amtNum < 0;
            const amtColor = isRef ? "#b52b4f" : "var(--taupe-dark)";
            const cleanM = cleanMethodName(v.method);
            let typeBadge = `<span class="badge vbadge-memo">📝 관리</span>`;
            if (isRef) typeBadge = `<span class="badge badge-refund">↩ 환불</span>`;
            else if (cleanM === "회원권 차감") typeBadge = `<span class="badge vbadge-use">✅ 횟수권 사용</span>`;
            else if (String(v.name || "").includes("회 등록")) typeBadge = `<span class="badge vbadge-newpkg">🎟️ 횟수권 등록</span>`;
            else if (v.isPrepaidCharge || cleanM === "선불액 차감") typeBadge = `<span class="badge vbadge-prepaid">💰 선불</span>`;
            else if (amtNum > 0) typeBadge = `<span class="badge vbadge-pay">💳 결제</span>`;

            const linkedPhotos = (c.photos || []).filter((p) => p.visitId != null && String(p.visitId) === String(v.id));
            let legacyPhotos = [];
            if (!usedLegacyPhotoDates.has(v.date)) {
              legacyPhotos = (c.photos || []).filter((p) => p.visitId == null && p.date === v.date);
              if (legacyPhotos.length) usedLegacyPhotoDates.add(v.date);
            }
            const dayPhotos = [...linkedPhotos, ...legacyPhotos];
            const dayPhotoHtml = dayPhotos.length
              ? `<div class="visit-photo-strip">${dayPhotos.map((p) => `<img src="${p.url}" class="visit-photo-thumb" title="눌러서 크게 보기 · 터치 필기" onclick="openPhotoViewer(${c.id}, 'photo', ${p.id})" alt="관리 사진" />`).join("")}</div>`
              : "";
            return `
          <div class="visit-row" style="flex-wrap:wrap;">
            <div style="flex:1; min-width:200px;">
              ${typeBadge}<span style="font-size:11px; color:var(--muted);">${escapeHtml(v.staff || "")}</span><br />
              <b>${escapeHtml(v.name)}</b> — <span style="color:${amtColor}; font-weight:700;">${amtNum.toLocaleString()}원</span> (${payDetail})
              ${v.memo ? `<div style="font-size:12px; color:var(--muted); margin-top:4px; white-space:pre-wrap;">📝 ${escapeHtml(v.memo)}</div>` : ""}
              ${dayPhotoHtml}
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:flex-start;">
              <label class="btn btn-sm btn-outline" style="cursor:pointer; margin:0;">📷 사진 추가<input type="file" accept="image/*" multiple style="display:none;" onchange="handleCustPhotoUpload(${c.id}, 'PHOTO', event, '${escapeHtml(v.date)}', ${v.id})" /></label>
              ${amtNum > 0 && !isRef ? `<button type="button" class="btn btn-sm btn-danger" onclick="openRefundVisitModal(${c.id}, ${v.id})">↩ 환불</button>` : ""}
              <button type="button" class="btn btn-sm btn-outline" onclick="openEditVisitModal(${c.id}, ${v.id})">✏️ 수정</button>
              <button type="button" class="btn btn-sm btn-danger" onclick="deleteVisit(${c.id}, ${v.id})">🗑</button>
            </div>
          </div>`;
          })
          .join("");
        return `
      <div class="visit-day-group">
        <div class="visit-day-head">
          <span>📅 ${escapeHtml(dt)}</span>
          <span>${dayPaid > 0 ? `결제 ${dayPaid.toLocaleString()}원 · ` : ""}${dayItems.length}건</span>
        </div>
        ${rowsHtml}
      </div>`;
      })
      .join("");

    const hasConsentDoc = Boolean((c.consents && c.consents.length) || c.signature || c.consent_date || (c.diagrams && (c.diagrams.face || c.diagrams.body)));
    const consentStatusHtml = hasConsentDoc
      ? `<span class="badge b-ok">✅ 동의서 작성완료</span><button type="button" class="btn btn-sm btn-outline" onclick="openConsentDocModal(${c.id})">📄 동의서 보기</button><button type="button" class="btn btn-sm" style="background:#1976d2; color:#fff; border-color:#1976d2;" onclick="sendConsentToTablet(${c.id})">📱 태블릿 추가전송</button><button type="button" class="btn btn-sm btn-outline" onclick="openConsentForCust(${c.id})">✍️ 여기서 추가</button>`
      : `<span class="badge" style="background:#eee8e1; color:#7a6f67;">동의서 미작성</span><button type="button" class="btn btn-sm" style="background:#2f855a; color:#fff; border-color:#2f855a;" onclick="sendConsentToTablet(${c.id})">📱 태블릿 전송</button><button type="button" class="btn btn-sm btn-outline" onclick="openConsentForCust(${c.id})">✍️ 여기서 작성</button>`;

    // 고객 사진첩 (날짜 탭 필터 적용, 클릭 시 확대 모달 / 좌상단 선택 버튼으로 카톡 전송 사진 선택)
    const filteredPhotos = (c.photos || []).filter((p) => selectedVisitDate === "ALL" || p.date === selectedVisitDate);
    const photosHtml = filteredPhotos
      .map((p) => {
        const isSel = selectedPhotoIds.has(p.id);
        return `
        <div class="photo-card ${isSel ? "pick-send" : ""}" onclick="openPhotoViewer(${c.id}, 'photo', ${p.id})">
          <img src="${p.url}" alt="고객 사진" />
          <button type="button" class="photo-pick-btn ${isSel ? "picked-send" : ""}" onclick="event.stopPropagation(); toggleCustPhotoSelect(${p.id})">${isSel ? "✓ 선택됨" : "선택"}</button>
          <button type="button" style="position:absolute; top:5px; right:5px; background:rgba(0,0,0,0.65); color:#fff; border:none; border-radius:6px; font-size:11px; padding:2px 6px; cursor:pointer;" onclick="event.stopPropagation(); deleteCustPhoto(${c.id}, ${p.id})">✕</button>
          <div class="p-meta">
            <span style="color:var(--muted);">${escapeHtml((p.date || "").slice(5))}</span>
          </div>
        </div>`;
      })
      .join("");
    const selCount = filteredPhotos.filter((p) => selectedPhotoIds.has(p.id)).length;

    document.getElementById("custDetail").innerHTML = `
      <button type="button" class="btn btn-sm btn-outline mobile-back-list-btn" style="margin-bottom:10px;" onclick="openMobileCustList()">◀ 고객 목록으로</button>
      <div style="display:flex; justify-content:space-between; align-items:flex-start; padding-bottom:12px; border-bottom:1px solid var(--line); margin-bottom:14px; flex-wrap:wrap; gap:8px;">
        <div>
          <h3 style="font-size:20px;">
            ${escapeHtml(c.name)}
            <span style="font-size:13px; color:var(--muted); font-weight:400;">(${escapeHtml(c.phone || "연락처 없음")})</span>
            <span class="badge" style="background:#f3ede5; color:var(--taupe-dark); margin-left:4px;">${escapeHtml(c.grade || "기본등급")}</span>
            ${isTrialCustomer(c) ? `<span class="badge b-trial" style="margin-left:4px;">체험단</span>` : ""}
          </h3>
          <div style="font-size:12px; color:var(--muted); margin-top:4px;">
            담당: ${escapeHtml(c.staff || "-")} · 생일: ${escapeHtml(c.birth || "-")} · 태그: ${(c.tags || []).join(", ") || "-"}${c.consent_date ? ` · 동의서: ${escapeHtml(c.consent_date)}` : ""}<br />
            피부고민: ${(c.skin_concern || []).join(", ") || "-"}${c.face_custom ? ` (${escapeHtml(c.face_custom)})` : ""} · 바디고민: ${(c.body_concern || []).join(", ") || "-"}${c.body_custom ? ` (${escapeHtml(c.body_custom)})` : ""}${(c.lifestyle && c.lifestyle.length) ? ` · 생활습관: ${escapeHtml(c.lifestyle.join(", "))}` : ""}
            ${(c.medical_history && c.medical_history.length) || (c.medications && c.medications.length) || (c.allergy && c.allergy.length) ? `<br /><span style="color:#a83232; font-weight:700;">⚠️ 주의(병력/복용약/알러지): ${escapeHtml([...(c.medical_history || []), ...(c.medications || []), ...(c.allergy || [])].join(", "))}</span>` : ""}
            ${(c.consents && c.consents.some((cs) => cs.warnings && cs.warnings.length)) ? `<br /><span style="color:#a83232; font-weight:700;">⚠️ 플라즈마 주의 체크: ${escapeHtml(c.consents.flatMap((cs) => cs.warnings || []).join(", "))}</span>` : ""}
            ${(c.consents && c.consents.length) ? `<br />작성 동의서: ${escapeHtml(c.consents.map((cs) => `${cs.typeLabel}(${cs.date})`).join(" · "))}` : ""}
            ${(c.face_note && c.face_note.length) || (c.body_exp && c.body_exp.length) ? `<br />참고·시술경험: ${escapeHtml([...(c.face_note || []), ...(c.body_exp || [])].join(", "))}` : ""}
          </div>
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          ${consentStatusHtml}
          <span class="badge ${c.photo_consent ? "b-ok" : "b-no"}">사진동의: ${c.photo_consent ? "예" : "아니오"}</span>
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

      ${unpaid > 0 ? `
      <div class="unpaid-alert-bar">
        <div>
          <b>🔴 미수금 ${unpaid.toLocaleString()}원 남음</b>
          <span>다음 방문 시 또는 입금 확인 후 오른쪽 버튼으로 수금 처리하세요.</span>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-debt" onclick="openCollectUnpaidModal(${c.id})">💳 미수금 받기</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="openWriteOffUnpaidModal(${c.id})">✕ 정리/삭제</button>
        </div>
      </div>` : ""}

      ${dateTabsHtml}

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

      <!-- 상담 녹음 & AI 자동 요약 -->
      <div class="audio-note-box">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <b style="font-size:13px; color:var(--taupe-dark);">🎙 상담 녹음 · 자동 요약 (${(c.audio_notes || []).length}건)</b>
          <div class="audio-rec-bar">
            <button type="button" id="audioRecBtn" class="btn btn-sm" onclick="toggleConsultRecording(${c.id})">🎙 상담 녹음 시작</button>
            <span id="audioRecTimer" style="font-size:12px; font-weight:700; color:#c53030;"></span>
            <label class="btn btn-sm btn-outline" style="cursor:pointer; margin:0;">
              📂 녹음 파일 올려서 요약
              <input type="file" accept="audio/*,.m4a,.mp3,.wav,.webm" style="display:none;" onchange="handleConsultAudioFile(${c.id}, event)" />
            </label>
          </div>
        </div>
        <div id="audioRecStatus" style="font-size:12px; color:var(--muted);"></div>
        ${(c.audio_notes || []).map((an) => `
          <div class="audio-note-item">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <span style="font-size:11px; color:var(--muted);">🗓 ${escapeHtml(an.date || "")} · ${an.duration ? `${an.duration}초` : "녹음"}</span>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-outline" onclick="appendAudioSummaryToMemo(${c.id}, ${an.id})">📋 메모에 붙여넣기</button>
                <button type="button" class="btn btn-sm btn-danger" onclick="deleteAudioNote(${c.id}, ${an.id})">🗑</button>
              </div>
            </div>
            <div class="audio-summary-pre">${escapeHtml(an.summary || "")}</div>
            ${an.audioUrl ? `<audio controls preload="none" src="${escapeHtml(an.audioUrl)}" style="width:100%; height:34px;"></audio>` : ""}
            ${an.transcript ? `<details style="margin-top:6px; font-size:12px; color:var(--muted);"><summary style="cursor:pointer;">전체 녹취록 보기</summary><div style="margin-top:4px; white-space:pre-wrap; line-height:1.5;">${escapeHtml(an.transcript)}</div></details>` : ""}
          </div>
        `).join("")}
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

      <!-- 보유 회원권 (횟수권) — 상단 강조 배치 -->
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:12px 14px; margin-bottom:16px;">
        <b style="font-size:13px; display:block; margin-bottom:8px; color:var(--taupe-dark);">🎟️ 보유 회원권 · 잔여 횟수 (${(c.packages || []).length}건)</b>
        ${pkgRows || '<div style="font-size:12px; color:var(--muted);">보유 회원권 없음 (아래에서 「🎟️ 새 횟수권 등록」을 눌러 등록할 수 있습니다)</div>'}
      </div>

      <!-- + 오늘 관리 · 결제 바로 기록 (3탭: 횟수권 사용 / 단건 결제 / 새 횟수권 등록) -->
      <div id="recFormBox" style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:18px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
          <b style="font-size:14px; color:var(--taupe-dark);">+ 오늘 관리 · 결제 바로 기록</b>
          <button type="button" class="btn btn-sm btn-outline" onclick="toggleMenuPicker()">
            ${menuPickerOpen ? "📋 메뉴판 접기" : "📋 메뉴판에서 불러오기"}
          </button>
        </div>

        <div class="rec-mode-tabs">
          <button type="button" id="recTabUsePkg" class="rec-mode-tab ${availPkgs.length ? "has-pkg" : ""}" onclick="setRecMode(${c.id}, 'use_pkg')">✅ 횟수권 사용${availPkgs.length ? ` (${availPkgs.length})` : ""}</button>
          <button type="button" id="recTabSingle" class="rec-mode-tab" onclick="setRecMode(${c.id}, 'single')">💳 단건 결제</button>
          <button type="button" id="recTabNewPkg" class="rec-mode-tab" onclick="setRecMode(${c.id}, 'new_pkg')">🎟️ 새 횟수권 등록</button>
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

        <div id="recPkgWrap" class="field" style="display:none; background:#fff; border:1.5px solid #8bc49f; border-radius:8px; padding:10px; margin-bottom:10px;">
          <label>차감할 보유 회원권 선택 (저장 시 자동으로 1회 차감됩니다)</label>
          <select id="recPkgId" onchange="onRecPkgChange(${c.id})">
            ${availPkgs.length
              ? availPkgs.map((p) => `<option value="${p.id}">${escapeHtml(p.name)} (현재 ${p.used}/${p.total}회 · 남은 ${p.total - p.used}회)</option>`).join("")
              : '<option value="">차감 가능한 보유 회원권이 없습니다</option>'
            }
          </select>
        </div>

        <div class="grid-2">
          <div class="field"><label>날짜</label><input type="date" id="recDate" value="${selectedVisitDate !== "ALL" ? selectedVisitDate : todayISO(0)}" /></div>
          <div class="field" style="position:relative;">
            <label>시술 · 관리명 (자유 입력 · 초성/영타 자동완성)</label>
            <input type="text" id="recName" autocomplete="off" placeholder="예: 티리온, ㅌㄹㅇ, xlfldhs, 10만줄" oninput="onRecNameInput(this.value)" onfocus="onRecNameInput(this.value)" />
            <div id="recNameSuggest" class="bk-suggest-list hidden"></div>
            <div class="quick-treat-chips">${renderQuickTreatChipsHtml("pickRecName", 8)}</div>
          </div>
        </div>
        <div class="grid-3">
          <div class="field" id="recAmountField"><label>총 결제금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="recAmount" placeholder="0" value="0" onfocus="if(this.value==='0')this.value=''" onblur="if(this.value==='')this.value='0'" oninput="formatMoneyInput(this)" /></div>
          <div class="field" id="recTypeField" style="display:none;">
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
          <div class="field" id="recMethodField">
            <label>결제수단</label>
            <select id="recMethod" onchange="onRecMethodChange(${c.id})">
              <option value="카드">카드</option>
              <option value="현금">현금</option>
              <option value="계좌이체">계좌이체</option>
              <option value="네이버페이">네이버페이</option>
              <option value="카드+현금">카드+현금 (복합결제)</option>
              <option value="미수금">미수금 (외상)</option>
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
        <div id="recPrepaidHint" class="prepaid-hint-box" style="display:none;">
          현재 잔여 선불액: <b>${prepaid.toLocaleString()}원</b> (잔액 초과 시 차감 불가)
        </div>
        <div id="splitPayWrap" class="grid-3" style="display:none; background:#fff; border:1px solid var(--line); border-radius:8px; padding:10px; margin-bottom:10px;">
          <div class="field" style="margin-bottom:0;"><label>카드 결제 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="recCardAmt" value="0" onfocus="if(this.value==='0')this.value=''" onblur="if(this.value==='')this.value='0'" oninput="formatMoneyInput(this); syncSplitTotal()" /></div>
          <div class="field" style="margin-bottom:0;"><label>현금 결제 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="recCashAmt" value="0" onfocus="if(this.value==='0')this.value=''" onblur="if(this.value==='')this.value='0'" oninput="formatMoneyInput(this); syncSplitTotal()" /></div>
          <div class="field" style="margin-bottom:0;"><label>미수금 (외상 · 원)</label><input type="text" inputmode="numeric" class="amt-input" id="recUnpaidAmt" value="0" onfocus="if(this.value==='0')this.value=''" onblur="if(this.value==='')this.value='0'" oninput="formatMoneyInput(this); syncSplitTotal()" /></div>
        </div>
        <div class="field"><label>관리 메모</label><textarea id="recMemo" class="big-memo" rows="3" placeholder="부위·샷수·피부반응 등 자유 메모"></textarea></div>
        <button type="button" id="recSubmitBtn" class="btn-full" onclick="saveVisitOrPackage(${c.id})">관리 · 결제 기록 저장</button>
      </div>

      <!-- 날짜별 방문 · 관리 · 결제 타임라인 -->
      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:8px;">방문 · 관리 · 결제 이력 (${sortedVisits.length}건)</b>
        ${visitRows || '<div style="font-size:12px; color:var(--muted);">기록된 관리 이력 없음</div>'}
      </div>

      <!-- 고객 사진첩 (1버튼 업로드 · 선택 사진 카톡 전송 · 확대 뷰어) -->
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:14px;">
        <b style="font-size:14px; display:block; margin-bottom:6px; color:var(--taupe-dark);">📷 고객 사진첩 (클릭 시 크게 확대)</b>
        <p style="font-size:12px; color:var(--muted); margin-bottom:10px;">
          원하는 사진을 여러 장 올려두고, 카톡으로 보낼 사진만 선택해 「시술 후 안내」와 함께 바로 보낼 수 있습니다.
        </p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:10px;">
          <label class="upload-label-btn upload-single">
            📷 사진 올리기
            <input type="file" accept="image/*" multiple style="display:none;" onchange="handleCustPhotoUpload(${c.id}, 'PHOTO', event)" />
          </label>
          <button type="button" class="btn btn-kakao" onclick="${hasValidPhone(c.phone) ? `openAftercareAlimtalkModal(${c.id})` : `alert('고객 연락처가 등록되어 있어야 카톡 알림톡을 보낼 수 있습니다.')`}">💛 선택한 사진 카톡 알림톡 보내기 (${selCount}장)</button>
          ${selCount > 0 ? `<button type="button" class="btn btn-sm btn-outline" onclick="clearSelectedCustPhotos()">선택 해제</button>` : ""}
        </div>

        <div class="photo-grid">${photosHtml || '<div style="font-size:12px; color:var(--muted); grid-column:1/-1;">저장된 사진 없음</div>'}</div>
      </div>
    `;
    setRecMode(c.id, availPkgs.length ? "use_pkg" : "single");
    renderAlimtalkPanel();
  }

  window.setRecMode = function (cid, mode, pkgId) {
    const tabUse = document.getElementById("recTabUsePkg");
    const tabSingle = document.getElementById("recTabSingle");
    const tabNew = document.getElementById("recTabNewPkg");
    if (tabUse) tabUse.classList.toggle("active", mode === "use_pkg");
    if (tabSingle) tabSingle.classList.toggle("active", mode === "single");
    if (tabNew) tabNew.classList.toggle("active", mode === "new_pkg");

    const recType = document.getElementById("recType");
    const recMethod = document.getElementById("recMethod");
    const recAmount = document.getElementById("recAmount");
    const amtField = document.getElementById("recAmountField");
    const methodField = document.getElementById("recMethodField");
    const pkgWrap = document.getElementById("recPkgWrap");
    const sesWrap = document.getElementById("recSesWrap");
    const firstWrap = document.getElementById("recUseFirstWrap");
    const splitWrap = document.getElementById("splitPayWrap");
    const prepHint = document.getElementById("recPrepaidHint");
    const submitBtn = document.getElementById("recSubmitBtn");
    const nameEl = document.getElementById("recName");

    if (mode === "use_pkg") {
      if (recType) recType.value = "single";
      if (recMethod) recMethod.value = "회원권 차감";
      if (recAmount) recAmount.value = "0";
      if (amtField) amtField.style.display = "none";
      if (methodField) methodField.style.display = "none";
      if (splitWrap) splitWrap.style.display = "none";
      if (prepHint) prepHint.style.display = "none";
      if (sesWrap) sesWrap.style.display = "none";
      if (firstWrap) firstWrap.style.display = "none";
      if (pkgWrap) pkgWrap.style.display = "block";
      const sel = document.getElementById("recPkgId");
      if (sel && pkgId != null) sel.value = String(pkgId);
      if (submitBtn) submitBtn.textContent = "✅ 횟수권 1회 차감 + 기록 저장";
      window.onRecPkgChange(cid);
    } else if (mode === "new_pkg") {
      if (recType) recType.value = "package";
      if (recMethod && recMethod.value === "회원권 차감") recMethod.value = "카드";
      if (amtField) amtField.style.display = "block";
      if (methodField) methodField.style.display = "block";
      if (pkgWrap) pkgWrap.style.display = "none";
      if (sesWrap) sesWrap.style.display = "block";
      if (firstWrap) firstWrap.style.display = "block";
      if (nameEl && nameEl.dataset.autofilled === "1") {
        nameEl.value = "";
        nameEl.dataset.autofilled = "";
      }
      if (submitBtn) submitBtn.textContent = "🎟️ 새 횟수권 등록 저장";
      window.onRecMethodChange(cid);
    } else {
      if (recType) recType.value = "single";
      if (recMethod && recMethod.value === "회원권 차감") recMethod.value = "카드";
      if (amtField) amtField.style.display = "block";
      if (methodField) methodField.style.display = "block";
      if (pkgWrap) pkgWrap.style.display = "none";
      if (sesWrap) sesWrap.style.display = "none";
      if (firstWrap) firstWrap.style.display = "none";
      if (nameEl && nameEl.dataset.autofilled === "1") {
        nameEl.value = "";
        nameEl.dataset.autofilled = "";
      }
      if (submitBtn) submitBtn.textContent = "💳 관리 · 결제 기록 저장";
      window.onRecMethodChange(cid);
    }
  };

  window.startUsePackageInForm = function (cid, pid) {
    window.setRecMode(cid, "use_pkg", pid);
    const box = document.getElementById("recFormBox");
    if (box) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const memoEl = document.getElementById("recMemo");
    if (memoEl) memoEl.focus();
  };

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
    const unpEl = document.getElementById("recUnpaidAmt");
    const unp = unpEl ? parseMoney(unpEl.value) : 0;
    document.getElementById("recAmount").value = formatMoney(ca + ch + unp);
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
    if (typeof window.setRecMode === "function" && selectedCustId != null) {
      window.setRecMode(selectedCustId, cnt > 1 ? "new_pkg" : "single");
    }
    const recName = document.getElementById("recName");
    const recAmount = document.getElementById("recAmount");
    const recType = document.getElementById("recType");
    const recTotalSes = document.getElementById("recTotalSes");
    const recSesWrap = document.getElementById("recSesWrap");
    if (recName) {
      recName.value = selectedMenuItem.name;
      recName.dataset.autofilled = "";
    }
    if (recAmount) recAmount.value = formatMoney(price);
    if (recType) {
      recType.value = cnt > 1 ? "package" : "single";
      if (recSesWrap) recSesWrap.style.display = cnt > 1 ? "block" : "none";
    }
    if (recTotalSes) recTotalSes.value = cnt;
  }

  window.scheduleMemoAutoSave = function (cid) {
    memoDirtyCustId = cid;
    const statusEl = document.getElementById("memoSaveStatus");
    if (statusEl) statusEl.textContent = "입력 중...";
    clearTimeout(memoAutoTimer);
    memoAutoTimer = setTimeout(() => {
      const c = state.customers.find((x) => x.id === cid);
      const field = document.getElementById("memoField");
      if (!c || !field) return;
      c.memo = field.value;
      saveState();
      if (memoDirtyCustId === cid) memoDirtyCustId = null;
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
    if (memoDirtyCustId === cid) memoDirtyCustId = null;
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
          <div class="field"><label>충전 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="apAmount" value="0" onfocus="if(this.value==='0')this.value=''" onblur="if(this.value==='')this.value='0'" oninput="formatMoneyInput(this)" /></div>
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
    const splitUnpaidEl = document.getElementById("recUnpaidAmt");
    const splitUnpaidAmt = method === "카드+현금" && splitUnpaidEl ? parseMoney(splitUnpaidEl.value) : 0;
    const rawAmount = parseMoney(document.getElementById("recAmount").value);
    const unpaidAmount = method === "미수금" ? rawAmount : splitUnpaidAmt;
    const amount = method === "카드+현금" ? (cardAmount + cashAmount + unpaidAmount) : rawAmount;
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
    if (unpaidAmount > 0) {
      c.unpaid = Number(c.unpaid || 0) + unpaidAmount;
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
        unpaidAmount,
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
        unpaidAmount,
        staff,
        memo
      });
    }

    recalcLastVisitDate(c);
    saveState();
    renderCalendar();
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
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const p = (c.packages || []).find((x) => x.id === pid);
    const pname = p ? p.name : "이 회원권";
    if (!confirm(`⚠️ 정말 '${pname}' 회원권을 삭제할까요?\n(남은 횟수 정보가 사라집니다. 실수였다면 취소를 누르세요)`)) return;
    c.packages = (c.packages || []).filter((x) => x.id !== pid);
    saveState();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.deleteVisit = function (cid, vid) {
    if (!confirm("이 방문/결제 기록을 삭제할까요?\n(회원권 차감·선불액 차감·미수금 기록이면 횟수/잔액이 자동 복구됩니다)")) return;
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
      const unpDelta = Number(target.unpaidAmount || 0) || (cleanMethodName(target.method) === "미수금" ? Number(target.amount || 0) : 0);
      if (unpDelta > 0) {
        c.unpaid = Math.max(0, Number(c.unpaid || 0) - unpDelta);
      }
      if (target.isUnpaidCollect && Number(target.amount || 0) > 0) {
        c.unpaid = Number(c.unpaid || 0) + Number(target.amount || 0);
      }
      if (target.isUnpaidWriteOff && Number(target.writeOffAmount || 0) > 0) {
        c.unpaid = Number(c.unpaid || 0) + Number(target.writeOffAmount || 0);
      }
    }
    c.visits = (c.visits || []).filter((v) => v.id !== vid);
    recalcLastVisitDate(c);
    saveState();
    renderCalendar();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.openCollectUnpaidModal = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const curUnpaid = Number(c.unpaid || 0);
    if (curUnpaid <= 0) {
      alert("현재 남은 미수금이 없습니다.");
      return;
    }
    document.getElementById("editModalBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h3>💳 미수금 수금 처리 (${escapeHtml(c.name)} 님)</h3>
        <button type="button" class="btn btn-sm btn-outline" onclick="closeEditModal()">닫기</button>
      </div>
      <div style="background:#fff3f5; border:1px solid #f0b6c3; border-radius:10px; padding:10px 14px; margin-bottom:12px; font-size:13px;">
        현재 남은 미수금: <b style="color:#b52b4f; font-size:15px;">${curUnpaid.toLocaleString()}원</b>
      </div>
      <div class="grid-2">
        <div class="field"><label>수금 날짜 (매출 반영일)</label><input type="date" id="colDate" value="${todayISO(0)}" /></div>
        <div class="field"><label>받은 금액 (원)</label><input type="text" inputmode="numeric" class="amt-input" id="colAmount" value="${formatMoney(curUnpaid)}" oninput="formatMoneyInput(this)" /></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>수금 결제수단</label>
          <select id="colMethod">
            <option value="카드">카드</option>
            <option value="현금">현금</option>
            <option value="계좌이체">계좌이체</option>
            <option value="네이버페이">네이버페이</option>
          </select>
        </div>
        <div class="field">
          <label>담당 원장</label>
          <select id="colStaff">
            <option value="조서윤 대표원장">조서윤 대표원장</option>
            <option value="강다영 부원장">강다영 부원장</option>
          </select>
        </div>
      </div>
      <div class="field"><label>메모 (선택)</label><input type="text" id="colMemo" placeholder="예: 잔금 입금 확인" /></div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button type="button" class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button type="button" class="btn btn-debt" onclick="saveCollectUnpaid(${c.id})">수금 완료 및 매출 기록</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveCollectUnpaid = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const prevUnpaid = Number(c.unpaid || 0);
    const collectAmt = parseMoney(document.getElementById("colAmount").value);
    if (collectAmt <= 0) {
      alert("받은 금액을 1원 이상 입력해 주세요.");
      return;
    }
    if (collectAmt > prevUnpaid) {
      alert(`남은 미수금(${prevUnpaid.toLocaleString()}원)보다 크게 수금할 수 없습니다.`);
      return;
    }
    const date = document.getElementById("colDate").value || todayISO(0);
    const method = document.getElementById("colMethod").value;
    const staff = document.getElementById("colStaff").value;
    const memo = document.getElementById("colMemo").value.trim();

    c.unpaid = Math.max(0, prevUnpaid - collectAmt);
    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now(),
      date,
      name: c.unpaid === 0 ? "미수금 완납 수금" : `미수금 일부 수금 (잔액 ${c.unpaid.toLocaleString()}원)`,
      amount: collectAmt,
      method,
      cardAmount: method === "카드" ? collectAmt : 0,
      cashAmount: method === "현금" ? collectAmt : 0,
      transferAmount: method === "계좌이체" ? collectAmt : 0,
      naverPayAmount: method === "네이버페이" ? collectAmt : 0,
      unpaidAmount: 0,
      isUnpaidCollect: true,
      staff,
      memo
    });
    recalcLastVisitDate(c);
    saveState();
    closeEditModal();
    renderCalendar();
    renderCustomerList();
    renderCustomerDetail();
    if (loginRole === "admin") renderSalesAndFollowup();
  };

  window.openWriteOffUnpaidModal = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const curUnpaid = Number(c.unpaid || 0);
    if (curUnpaid <= 0) {
      alert("정리할 미수금이 없습니다.");
      return;
    }
    document.getElementById("editModalBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h3>✕ 미수금 정리 / 삭제 (${escapeHtml(c.name)} 님)</h3>
        <button type="button" class="btn btn-sm btn-outline" onclick="closeEditModal()">닫기</button>
      </div>
      <div style="background:#fff8eb; border:1px solid #ead1a1; border-radius:10px; padding:10px 14px; margin-bottom:12px; font-size:12px; color:#6b4c14; line-height:1.6;">
        현재 남은 미수금: <b style="color:#b52b4f; font-size:15px;">${curUnpaid.toLocaleString()}원</b><br />
        ※ 실제 매출에는 <b>0원</b>으로 처리되며, 미수금 잔액에서만 깔끔하게 지워집니다.
      </div>
      <div class="field">
        <label>정리할 미수금 (원)</label>
        <input type="text" inputmode="numeric" class="amt-input" id="woAmount" value="${formatMoney(curUnpaid)}" oninput="formatMoneyInput(this)" />
      </div>
      <div class="field">
        <label>정리 사유 (선택 버튼 또는 직접 입력)</label>
        <div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:6px;">
          <button type="button" class="quick-treat-chip" onclick="document.getElementById('woReason').value='중도 미방문 종결'">중도 미방문 종결</button>
          <button type="button" class="quick-treat-chip" onclick="document.getElementById('woReason').value='미수금 취소·조정'">미수금 취소·조정</button>
          <button type="button" class="quick-treat-chip" onclick="document.getElementById('woReason').value='이전 데이터 정리'">이전 데이터 정리</button>
        </div>
        <input type="text" id="woReason" value="중도 미방문 종결" placeholder="예: 1회만 진행 후 미방문" />
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
        <button type="button" class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button type="button" class="btn btn-danger" onclick="saveWriteOffUnpaid(${c.id})">매출 0원으로 미수금 정리</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
  };

  window.saveWriteOffUnpaid = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const prevUnpaid = Number(c.unpaid || 0);
    const offAmt = parseMoney(document.getElementById("woAmount").value);
    if (offAmt <= 0) {
      alert("정리할 금액을 1원 이상 입력해 주세요.");
      return;
    }
    if (offAmt > prevUnpaid) {
      alert(`남은 미수금(${prevUnpaid.toLocaleString()}원)보다 크게 정리할 수 없습니다.`);
      return;
    }
    const reason = (document.getElementById("woReason").value || "").trim() || "중도 미방문 종결";
    c.unpaid = Math.max(0, prevUnpaid - offAmt);
    c.visits = c.visits || [];
    c.visits.unshift({
      id: Date.now(),
      date: todayISO(0),
      name: `미수금 정리 (${reason})`,
      amount: 0,
      method: "미수금 정리",
      cardAmount: 0,
      cashAmount: 0,
      transferAmount: 0,
      naverPayAmount: 0,
      unpaidAmount: 0,
      isUnpaidWriteOff: true,
      writeOffAmount: offAmt,
      staff: "조서윤 대표원장",
      memo: `미수 정리 ${offAmt.toLocaleString()}원 (실매출 0원)`
    });
    saveState();
    closeEditModal();
    renderCalendar();
    renderCustomerList();
    renderCustomerDetail();
    if (loginRole === "admin") renderSalesAndFollowup();
  };

  // ================= 7곳 전체 수정 모달 (#editModal) =================
  window.closeEditModal = function () {
    const modal = document.getElementById("editModal");
    if (modal) {
      modal.classList.remove("open");
      const panel = modal.querySelector(".modal-panel");
      if (panel) panel.classList.remove("annot-panel", "annot-fullscreen");
    }
  };

  window.openConsentDocModal = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const consentsList = (c.consents && c.consents.length)
      ? c.consents.map((cs) => `
          <div style="padding:8px 10px; background:#faf8f5; border:1px solid var(--line); border-radius:8px; margin-bottom:6px; font-size:12px;">
            <b>${escapeHtml(cs.typeLabel || "동의서")}</b> · 작성일: ${escapeHtml(cs.date || "-")} · 사진동의: ${cs.photo_consent ? "예" : "아니오"}
            ${cs.warnings && cs.warnings.length ? `<div style="color:#a83232; font-weight:700; margin-top:4px;">⚠️ 주의 문진: ${escapeHtml(cs.warnings.join(", "))}</div>` : ""}
          </div>`).join("")
      : `<div style="font-size:12px; color:var(--muted);">작성일: ${escapeHtml(c.consent_date || "기록됨")}</div>`;

    const diagHtml = ["face", "body"]
      .filter((k) => c.diagrams && c.diagrams[k])
      .map((k) => `<img src="${c.diagrams[k]}" alt="${k} 도안" style="width:180px; border:1px solid var(--line); border-radius:8px; background:#fff; cursor:zoom-in;" onclick="closeEditModal(); openPhotoViewer(${c.id}, 'doc', '${k}')" />`)
      .join("");

    const row = (lbl, val) => `
      <div style="display:flex; gap:10px; padding:6px 0; border-bottom:1px dashed var(--line); font-size:13px;">
        <span style="width:110px; flex-shrink:0; font-weight:700; color:var(--taupe-dark);">${lbl}</span>
        <span style="flex:1;">${escapeHtml(val || "-")}</span>
      </div>`;

    document.getElementById("editModalBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h3>📄 전자 시술동의서 원문 (${escapeHtml(c.name)} 님)</h3>
        <button type="button" class="btn btn-sm btn-outline" onclick="closeEditModal()">닫기</button>
      </div>
      <div style="margin-bottom:12px;">${consentsList}</div>
      <div style="background:#fff; border:1px solid var(--line); border-radius:10px; padding:10px 14px; margin-bottom:12px;">
        ${row("성함 / 연락처", `${c.name} (${c.phone || "-"})`)}
        ${row("생년월일 / 직업", `${c.birth || "-"} / ${c.job || "-"}`)}
        ${row("주소 / 방문경로", `${c.address || "-"} / ${c.visit_path || "-"}`)}
        ${row("피부 상태", (c.skin_type || []).join(", "))}
        ${row("피부 고민", (c.skin_concern || []).join(", "))}
        ${c.recent_proc && c.recent_proc.length ? row("최근 시술 이력", c.recent_proc.join(", ")) : ""}
        ${row("바디 고민", (c.body_concern || []).join(", "))}
        ${row("병력 / 복용약", [...(c.medical_history || []), ...(c.medications || [])].join(", "))}
        ${row("알러지 / 술·담배", [...(c.allergy || []), ...(c.lifestyle || [])].join(", "))}
        ${row("홍보 사진 동의", c.photo_consent ? "동의 (예)" : "미동의 (아니오)")}
      </div>
      ${diagHtml || c.signature ? `
        <div style="margin-bottom:12px;">
          <b style="font-size:12px; display:block; margin-bottom:6px;">시술 부위 메모 · 전자 서명 (누르면 확대)</b>
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
            ${diagHtml}
            ${c.signature ? `<img src="${c.signature}" alt="서명" style="height:76px; border:1px solid var(--line); border-radius:8px; background:#fff; cursor:zoom-in;" onclick="closeEditModal(); openPhotoViewer(${c.id}, 'doc', 'sig')" />` : ""}
          </div>
        </div>` : ""}
      <div style="display:flex; justify-content:flex-end;">
        <button type="button" class="btn" onclick="closeEditModal()">확인</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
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
      <label style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:700; color:#6b21a8; margin-bottom:10px; cursor:pointer;">
        <input type="checkbox" id="ecIsTrial" ${isTrialCustomer(c) ? "checked" : ""} style="width:16px; height:16px;" /> 체험단 고객 표시 (체험단 태그 자동 추가/제거)
      </label>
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
    const ecTrialEl = document.getElementById("ecIsTrial");
    if (ecTrialEl) {
      if (ecTrialEl.checked) {
        if (!c.tags.includes("체험단")) c.tags.push("체험단");
      } else {
        c.tags = c.tags.filter((t) => t !== "체험단");
      }
    }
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

  window.removePackageUsedDate = function (cid, pid, idx) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!c || !p || !Array.isArray(p.used_dates) || idx < 0 || idx >= p.used_dates.length) return;
    const removedDate = p.used_dates[idx];
    if (!confirm(`${idx + 1}회 사용 기록(${removedDate})을 삭제하고 남은 횟수를 되돌릴까요?`)) return;
    p.used_dates.splice(idx, 1);
    const vIdx = (c.visits || []).findIndex(
      (v) => String(v.packageId) === String(pid) && v.date === removedDate && Number(v.packageUsedDelta || 0) > 0
    );
    if (vIdx >= 0) c.visits.splice(vIdx, 1);
    const prevUsed = Number(p.used || 0);
    p.used = Math.max(p.used_dates.length, Math.max(0, prevUsed - 1));
    if (p.used > Number(p.total || 0)) p.used = Number(p.total || 0);
    recalcLastVisitDate(c);
    saveState();
    renderCustomerList();
    renderCustomerDetail();
    renderCalendar();
  };

  window.syncEditPkgUsedFromDates = function () {
    const datesEl = document.getElementById("epUsedDates");
    const usedEl = document.getElementById("epUsed");
    if (!datesEl || !usedEl) return;
    const parsed = datesEl.value.split(",").map((s) => s.trim()).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
    if (datesEl.value.trim() === "") usedEl.value = "0";
    else if (parsed.length) usedEl.value = String(parsed.length);
  };

  window.openEditPackageModal = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.packages || []).find((x) => x.id === pid);
    if (!p) return;
    const rem = Math.max(0, Number(p.total || 0) - Number(p.used || 0));
    const usedDatesStr = Array.isArray(p.used_dates) ? p.used_dates.join(", ") : "";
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
      <div class="field">
        <label>회차별 사용 날짜 (쉼표 구분, 예: 2026-12-04, 2026-12-23)</label>
        <input type="text" id="epUsedDates" value="${escapeHtml(usedDatesStr)}" placeholder="YYYY-MM-DD, YYYY-MM-DD" oninput="syncEditPkgUsedFromDates()" />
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
    const datesEl = document.getElementById("epUsedDates");
    if (datesEl) {
      const parsedDates = datesEl.value.split(",").map((s) => s.trim()).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
      p.used_dates = parsedDates.slice(0, p.used);
      if (parsedDates.length > p.used) {
        p.used = Math.min(p.total, parsedDates.length);
        p.used_dates = parsedDates.slice(0, p.used);
      }
    }
    saveState();
    closeEditModal();
    renderCustomerList();
    renderCustomerDetail();
    renderCalendar();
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

  window.handleCustPhotoUpload = async function (cid, tag, event, forcedDate, forcedVisitId) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const angle = (document.getElementById("photoAngleSel") && document.getElementById("photoAngleSel").value) || "";
    const targetDate = forcedDate || (selectedVisitDate !== "ALL" ? selectedVisitDate : todayISO(0));
    try {
      setCloudBadge(`☁️ 사진 ${files.length}장 업로드 중...`);
      c.photos = c.photos || [];
      for (let i = 0; i < files.length; i++) {
        const compressedUrl = await compressPhotoFile(files[i]);
        const cloudUrl = await uploadMediaToCloud(compressedUrl, "jpg");
        const newPhoto = { id: Date.now() + i, tag: tag || "PHOTO", angle, date: targetDate, url: cloudUrl };
        if (forcedVisitId != null) newPhoto.visitId = forcedVisitId;
        c.photos.unshift(newPhoto);
        selectedPhotoIds.add(newPhoto.id);
      }
      saveState();
      renderCustomerDetail();
    } catch (err) {
      alert("사진 업로드 중 오류가 발생했습니다: " + (err.message || err));
    }
  };

  window.toggleCustPhotoSelect = function (pid) {
    if (selectedPhotoIds.has(pid)) selectedPhotoIds.delete(pid);
    else selectedPhotoIds.add(pid);
    renderCustomerDetail();
  };

  window.clearSelectedCustPhotos = function () {
    selectedPhotoIds.clear();
    renderCustomerDetail();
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
    selectedPhotoIds.delete(pid);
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
    let list = [];
    if (kind === "doc") {
      if (c.diagrams && c.diagrams.face) list.push({ kind: "doc", cid, id: "face", url: c.diagrams.face, title: "페이스 시술 도안·메모", date: c.consent_date || "" });
      if (c.diagrams && c.diagrams.body) list.push({ kind: "doc", cid, id: "body", url: c.diagrams.body, title: "바디 시술 도안·메모", date: c.consent_date || "" });
      if (c.signature) list.push({ kind: "doc", cid, id: "sig", url: c.signature, title: "전자 서명", date: c.consent_date || "" });
    } else if (kind === "photo") {
      list = (c.photos || []).map((p) => ({ kind: "photo", cid, id: p.id, url: p.url, title: p.date ? `고객 사진 (${p.date})` : "고객 사진", date: p.date, raw: p }));
    } else {
      list = (c.ba_cards || []).map((b) => ({ kind: "ba", cid, id: b.id, url: b.url, title: `${b.prog}${b.angle ? " (" + b.angle + ")" : ""}`, date: b.date, raw: b }));
    }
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
    let editBtn = "";
    if (item.kind === "photo") {
      editBtn = `<button type="button" class="btn btn-sm" style="background:#2f855a; color:#fff; border-color:#2f855a;" onclick="openPhotoAnnotateModal(${item.cid}, ${item.id})">✏️ 사진 위에 표시</button>
         <button type="button" class="btn btn-sm btn-outline" onclick="openEditPhotoModal(${item.cid}, ${item.id})">✏️ 정보 수정</button>
         <button type="button" class="btn btn-sm btn-danger" onclick="deleteCustPhoto(${item.cid}, ${item.id})">🗑 삭제</button>`;
    } else if (item.kind === "ba") {
      editBtn = `<button type="button" class="btn btn-sm btn-kakao" onclick="shareBACard(${item.cid}, ${item.id})">💬 카톡 보내기</button>
         <button type="button" class="btn btn-sm btn-outline" onclick="closePhotoViewer(); openEditBACardModal(${item.cid}, ${item.id})">✏️ 수정</button>
         <button type="button" class="btn btn-sm btn-danger" onclick="closePhotoViewer(); deleteBACard(${item.cid}, ${item.id})">🗑 삭제</button>`;
    }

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
    renderAlimtalkPanel();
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

  let annotStrokes = [];
  let annotCurrStroke = null;
  let annotColor = "#d23044";
  let annotWidth = 4;
  let annotMode = "pen";
  let annotOrigBlobUrl = "";
  let annotScale = 1;
  let annotTx = 0;
  let annotTy = 0;
  const annotPointers = new Map();
  let annotPinchStart = null;

  function applyAnnotTransform() {
    const stage = document.getElementById("photoAnnotStage");
    if (stage) {
      stage.style.transform = `translate(${annotTx}px, ${annotTy}px) scale(${annotScale})`;
    }
    const badge = document.getElementById("annotZoomBadge");
    if (badge) badge.textContent = `${Math.round(annotScale * 100)}%`;
  }

  window.zoomAnnotBy = function (delta) {
    const next = Math.min(5, Math.max(1, Number((annotScale + delta).toFixed(2))));
    if (next === 1) {
      annotTx = 0;
      annotTy = 0;
    } else if (next !== annotScale) {
      const vp = document.getElementById("photoAnnotViewport");
      if (vp) {
        const cx = vp.clientWidth / 2;
        const cy = vp.clientHeight / 2;
        const ratio = next / annotScale;
        annotTx = cx - (cx - annotTx) * ratio;
        annotTy = cy - (cy - annotTy) * ratio;
      }
    }
    annotScale = next;
    applyAnnotTransform();
  };

  window.resetAnnotZoom = function () {
    annotScale = 1;
    annotTx = 0;
    annotTy = 0;
    applyAnnotTransform();
  };

  function redrawAnnotCanvas() {
    const cvs = document.getElementById("photoAnnotCanvas");
    if (!cvs) return;
    const ctx = cvs.getContext("2d");
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    const drawOne = (st) => {
      if (!st || !st.pts.length) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (st.mode === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        ctx.strokeStyle = "rgba(0,0,0,1)";
        ctx.lineWidth = st.width * 3.5;
      } else {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = st.color;
        ctx.lineWidth = st.width;
      }
      ctx.beginPath();
      ctx.moveTo(st.pts[0].x, st.pts[0].y);
      for (let i = 1; i < st.pts.length; i++) ctx.lineTo(st.pts[i].x, st.pts[i].y);
      if (st.pts.length === 1) ctx.lineTo(st.pts[0].x + 0.1, st.pts[0].y + 0.1);
      ctx.stroke();
      ctx.restore();
    };
    annotStrokes.forEach(drawOne);
    if (annotCurrStroke) drawOne(annotCurrStroke);
  }

  window.setAnnotColor = function (color, btn) {
    annotColor = color;
    annotMode = "pen";
    document.querySelectorAll(".annot-color-btn").forEach((b) => b.classList.toggle("diag-tool-active", b === btn));
  };

  window.setAnnotWidth = function (w, btn) {
    annotWidth = w;
    annotMode = "pen";
    document.querySelectorAll(".annot-width-btn").forEach((b) => b.classList.toggle("diag-tool-active", b === btn));
  };

  window.setAnnotMode = function (m) {
    annotMode = m || "pen";
    const er = document.getElementById("annotEraserBtn");
    if (er) er.classList.toggle("diag-tool-active", annotMode === "eraser");
  };

  window.undoAnnotStroke = function () {
    annotStrokes.pop();
    redrawAnnotCanvas();
  };

  window.clearAnnotCanvas = function () {
    annotStrokes = [];
    annotCurrStroke = null;
    redrawAnnotCanvas();
  };

  window.toggleAnnotFullscreen = function () {
    const panel = document.querySelector("#editModal .modal-panel");
    const btn = document.getElementById("annotFsBtn");
    if (!panel) return;
    const isFs = panel.classList.toggle("annot-fullscreen");
    if (btn) btn.textContent = isFs ? "🗗 원래 크기" : "⛶ 전체화면 확대";
  };

  window.openPhotoAnnotateModal = async function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.photos || []).find((x) => x.id === pid);
    if (!p) return;
    closePhotoViewer();
    annotStrokes = [];
    annotCurrStroke = null;
    annotColor = "#d23044";
    annotWidth = 4;
    annotMode = "pen";
    annotScale = 1;
    annotTx = 0;
    annotTy = 0;
    annotPointers.clear();
    annotPinchStart = null;
    if (annotOrigBlobUrl) {
      try { URL.revokeObjectURL(annotOrigBlobUrl); } catch (e) { /* 무시 */ }
      annotOrigBlobUrl = "";
    }
    const editModal = document.getElementById("editModal");
    const panel = editModal ? editModal.querySelector(".modal-panel") : null;
    if (panel) {
      panel.classList.add("annot-panel");
      panel.classList.remove("annot-fullscreen");
    }
    document.getElementById("editModalBody").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <h3 style="margin:0;">✏️ 고객 사진 위에 시술부위 표시</h3>
        <button type="button" class="btn btn-sm btn-outline" id="annotFsBtn" onclick="toggleAnnotFullscreen()">⛶ 전체화면 확대</button>
      </div>
      <p style="font-size:12px; color:var(--muted); margin-bottom:10px;">한 손가락·터치펜으로 표시하고, <b>두 손가락으로 확대·이동</b>할 수 있습니다.</p>
      <div style="text-align:center;">
        <div class="annotate-viewport" id="photoAnnotViewport">
          <div class="annotate-stage" id="photoAnnotStage">
            <img id="photoAnnotBg" src="" alt="원본 사진 불러오는 중..." />
            <canvas id="photoAnnotCanvas"></canvas>
          </div>
        </div>
      </div>
      <div class="annotate-tools">
        <button type="button" class="btn btn-sm btn-outline annot-color-btn diag-tool-active" onclick="setAnnotColor('#d23044', this)">🔴 빨강</button>
        <button type="button" class="btn btn-sm btn-outline annot-color-btn" onclick="setAnnotColor('#111111', this)">⚫ 검정</button>
        <button type="button" class="btn btn-sm btn-outline annot-color-btn" onclick="setAnnotColor('#1f5fbf', this)">🔵 파랑</button>
        <button type="button" class="btn btn-sm btn-outline annot-color-btn" onclick="setAnnotColor('#f59e0b', this)">🟡 노랑</button>
        <button type="button" class="btn btn-sm btn-outline annot-width-btn diag-tool-active" onclick="setAnnotWidth(4, this)">얇게</button>
        <button type="button" class="btn btn-sm btn-outline annot-width-btn" onclick="setAnnotWidth(9, this)">굵게</button>
        <button type="button" class="btn btn-sm btn-outline" id="annotEraserBtn" onclick="setAnnotMode('eraser')">🧽 지우개</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="undoAnnotStroke()">↩ 되돌리기</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="clearAnnotCanvas()">전체 지우기</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="zoomAnnotBy(-0.5)">🔍 -</button>
        <span id="annotZoomBadge" style="font-size:12px; font-weight:700; align-self:center; min-width:42px; text-align:center;">100%</span>
        <button type="button" class="btn btn-sm btn-outline" onclick="zoomAnnotBy(0.5)">🔍 +</button>
        <button type="button" class="btn btn-sm btn-outline" onclick="resetAnnotZoom()">100%</button>
      </div>
      <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap; margin-top:10px;">
        <button type="button" class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button type="button" class="btn btn-outline" id="annotSaveOverwriteBtn" onclick="savePhotoAnnotation(${cid}, ${pid}, true)">원본에 덮어쓰기</button>
        <button type="button" class="btn" id="annotSaveCopyBtn" onclick="savePhotoAnnotation(${cid}, ${pid}, false)">💾 표시본 추가 저장</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");

    try {
      const resp = await fetch(p.url, { mode: "cors" });
      if (!resp.ok) throw new Error("사진 로드 실패");
      const blob = await resp.blob();
      annotOrigBlobUrl = URL.createObjectURL(blob);
      const bgImg = document.getElementById("photoAnnotBg");
      const cvs = document.getElementById("photoAnnotCanvas");
      const vp = document.getElementById("photoAnnotViewport");
      if (!bgImg || !cvs) return;
      bgImg.onload = () => {
        cvs.width = bgImg.naturalWidth || 1000;
        cvs.height = bgImg.naturalHeight || 1000;
        applyAnnotTransform();
        const getPos = (ev) => {
          const r = cvs.getBoundingClientRect();
          return {
            x: ((ev.clientX - r.left) / r.width) * cvs.width,
            y: ((ev.clientY - r.top) / r.height) * cvs.height
          };
        };
        const getPinchInfo = () => {
          const pts = Array.from(annotPointers.values());
          const dx = pts[1].x - pts[0].x;
          const dy = pts[1].y - pts[0].y;
          return {
            dist: Math.hypot(dx, dy) || 1,
            midX: (pts[0].x + pts[1].x) / 2,
            midY: (pts[0].y + pts[1].y) / 2
          };
        };
        cvs.onpointerdown = (ev) => {
          ev.preventDefault();
          try { cvs.setPointerCapture(ev.pointerId); } catch (e) { /* 무시 */ }
          annotPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          if (annotPointers.size >= 2) {
            if (annotCurrStroke && annotCurrStroke.pts.length <= 5) {
              annotCurrStroke = null;
              redrawAnnotCanvas();
            } else if (annotCurrStroke) {
              annotStrokes.push(annotCurrStroke);
              annotCurrStroke = null;
            }
            const info = getPinchInfo();
            annotPinchStart = {
              dist: info.dist,
              midX: info.midX,
              midY: info.midY,
              scale: annotScale,
              tx: annotTx,
              ty: annotTy
            };
            return;
          }
          const scaleW = Math.max(1, cvs.width / 800);
          annotCurrStroke = {
            mode: annotMode,
            color: annotColor,
            width: (annotWidth * scaleW) / Math.sqrt(Math.max(1, annotScale)),
            pts: [getPos(ev)]
          };
          redrawAnnotCanvas();
        };
        cvs.onpointermove = (ev) => {
          if (annotPointers.has(ev.pointerId)) {
            annotPointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          }
          if (annotPointers.size >= 2 && annotPinchStart) {
            ev.preventDefault();
            const info = getPinchInfo();
            const nextScale = Math.min(5, Math.max(1, annotPinchStart.scale * (info.dist / annotPinchStart.dist)));
            const vpRect = vp ? vp.getBoundingClientRect() : { left: 0, top: 0 };
            const relMidX = info.midX - vpRect.left;
            const relMidY = info.midY - vpRect.top;
            const startRelX = annotPinchStart.midX - vpRect.left;
            const startRelY = annotPinchStart.midY - vpRect.top;
            const ratio = nextScale / annotPinchStart.scale;
            annotScale = nextScale;
            if (annotScale <= 1.01) {
              annotScale = 1;
              annotTx = 0;
              annotTy = 0;
            } else {
              annotTx = relMidX - (startRelX - annotPinchStart.tx) * ratio;
              annotTy = relMidY - (startRelY - annotPinchStart.ty) * ratio;
            }
            applyAnnotTransform();
            return;
          }
          if (!annotCurrStroke) return;
          ev.preventDefault();
          annotCurrStroke.pts.push(getPos(ev));
          redrawAnnotCanvas();
        };
        const endPtr = (ev) => {
          annotPointers.delete(ev.pointerId);
          if (annotPointers.size < 2) annotPinchStart = null;
          if (!annotCurrStroke) return;
          annotStrokes.push(annotCurrStroke);
          annotCurrStroke = null;
          redrawAnnotCanvas();
        };
        cvs.onpointerup = endPtr;
        cvs.onpointercancel = endPtr;
        if (vp) {
          vp.onwheel = (we) => {
            we.preventDefault();
            window.zoomAnnotBy(we.deltaY < 0 ? 0.35 : -0.35);
          };
        }
      };
      bgImg.src = annotOrigBlobUrl;
    } catch (err) {
      alert("사진을 불러오는 데 실패했습니다: " + (err.message || err));
      closeEditModal();
    }
  };

  window.savePhotoAnnotation = async function (cid, pid, overwrite) {
    const c = state.customers.find((x) => x.id === cid);
    const p = c && (c.photos || []).find((x) => x.id === pid);
    const bgImg = document.getElementById("photoAnnotBg");
    const cvs = document.getElementById("photoAnnotCanvas");
    if (!c || !p || !bgImg || !cvs) return;
    const copyBtn = document.getElementById("annotSaveCopyBtn");
    const overBtn = document.getElementById("annotSaveOverwriteBtn");
    if (copyBtn) copyBtn.disabled = true;
    if (overBtn) overBtn.disabled = true;
    try {
      const out = document.createElement("canvas");
      out.width = cvs.width;
      out.height = cvs.height;
      const oCtx = out.getContext("2d");
      oCtx.drawImage(bgImg, 0, 0, out.width, out.height);
      oCtx.drawImage(cvs, 0, 0, out.width, out.height);
      const dataUrl = out.toDataURL("image/jpeg", 0.92);
      const cloudUrl = await uploadMediaToCloud(dataUrl, "jpg");
      if (overwrite) {
        p.url = cloudUrl;
      } else {
        c.photos = c.photos || [];
        const np = { id: Date.now(), tag: p.tag || "PHOTO", angle: p.angle || "", date: p.date || todayISO(0), url: cloudUrl };
        c.photos.unshift(np);
        selectedPhotoIds.add(np.id);
      }
      saveState();
      closeEditModal();
      renderCustomerDetail();
    } catch (err) {
      alert("표시 사진 저장 중 오류: " + (err.message || err));
    } finally {
      if (copyBtn) copyBtn.disabled = false;
      if (overBtn) overBtn.disabled = false;
    }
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
        body: JSON.stringify({ pin: API_PIN, beforeUrls, afterUrls, prog })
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
      if (btn) { btn.disabled = false; btn.textContent = "✨ AI 6장 정밀 비교세트 만들기"; }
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
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
      if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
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

  let pendingShareKey = "";
  let pendingShareFiles = null;

  async function cardToFile(cName, card, idx) {
    let blob;
    if (card.url.startsWith("data:")) {
      const parts = card.url.split(",");
      const bin = atob(parts[1]);
      const arr = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
      blob = new Blob([arr], { type: "image/jpeg" });
    } else {
      const resp = await fetch(card.url);
      blob = await resp.blob();
    }
    const safeAngle = String(card.angle || idx + 1).replace(/[^0-9A-Za-z가-힣_-]/g, "");
    return new File([blob], `amibeauty_${cName}_${idx + 1}_${safeAngle}.jpg`, { type: "image/jpeg" });
  }

  window.shareAllBACards = async function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const cards = (c.ba_cards || []).filter((b) => selectedVisitDate === "ALL" || b.date === selectedVisitDate);
    if (!cards.length) {
      alert("보낼 비교사진이 없습니다.");
      return;
    }
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    const key = `${cid}_${selectedVisitDate}_${cards.length}`;
    const btn = document.getElementById("shareAllBABtn");

    // 모바일에서 1차 준비 완료 후 2번째 탭이면 지연 없이 즉시 공유창 호출
    if (isMobile && pendingShareFiles && pendingShareKey === key && navigator.canShare && navigator.canShare({ files: pendingShareFiles })) {
      const readyFiles = pendingShareFiles;
      pendingShareFiles = null;
      pendingShareKey = "";
      try {
        await navigator.share({
          files: readyFiles,
          title: "아미뷰티 전후 비교사진",
          text: `${c.name}님 케어 전후 비교사진 (${readyFiles.length}장)입니다 :)`
        });
      } catch (err) {
        if (err && err.name !== "AbortError") alert("전체 공유 중 오류가 발생했습니다: " + (err.message || err));
      } finally {
        if (btn) btn.textContent = `💬 전체 한 번에 카톡 보내기 (${cards.length}장)`;
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "사진 묶는 중...";
    }
    let waitingSecondTap = false;
    try {
      const files = await Promise.all(cards.map((card, i) => cardToFile(c.name, card, i)));
      if (isMobile && navigator.canShare && navigator.canShare({ files })) {
        try {
          await navigator.share({
            files,
            title: "아미뷰티 전후 비교사진",
            text: `${c.name}님 케어 전후 비교사진 (${files.length}장)입니다 :)`
          });
          return;
        } catch (shareErr) {
          if (shareErr && shareErr.name === "AbortError") return;
          // 사용자 제스처 만료 시 준비된 파일을 보관해 1회 탭으로 즉시 열리도록 전환
          pendingShareKey = key;
          pendingShareFiles = files;
          waitingSecondTap = true;
          if (btn) {
            btn.disabled = false;
            btn.textContent = `💬 준비 완료! 한 번 더 눌러 카톡 보내기 (${files.length}장)`;
          }
          return;
        }
      }
      for (let i = 0; i < files.length; i++) {
        const url = URL.createObjectURL(files[i]);
        const a = document.createElement("a");
        a.href = url;
        a.download = files[i].name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        await new Promise((r) => setTimeout(r, 250));
      }
      alert(`PC에서는 ${files.length}장이 다운로드되었습니다.\n카카오톡 PC 창에 한꺼번에 끌어다 놓으시면 바로 전송됩니다.`);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      alert("전체 공유 중 오류가 발생했습니다: " + (err.message || err));
    } finally {
      if (btn && !waitingSecondTap) {
        btn.disabled = false;
        btn.textContent = `💬 전체 한 번에 카톡 보내기 (${cards.length}장)`;
      }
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

  // ================= 일/월/기간 매출 정산판 · 세무신고용 장부 (v3.0) =================
  function getSalesRangeBounds(preset) {
    const today = todayISO(0);
    const d = parseLocalISO(today);
    const yr = d.getFullYear();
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
    if (preset === "q1") return [`${yr}-01-01`, `${yr}-03-31`];
    if (preset === "q2") return [`${yr}-04-01`, `${yr}-06-30`];
    if (preset === "q3") return [`${yr}-07-01`, `${yr}-09-30`];
    if (preset === "q4") return [`${yr}-10-01`, `${yr}-12-31`];
    if (preset === "h1") return [`${yr}-01-01`, `${yr}-06-30`];
    if (preset === "h2") return [`${yr}-07-01`, `${yr}-12-31`];
    if (preset === "year") return [`${yr}-01-01`, `${yr}-12-31`];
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
  let lastSalesMeta = { rangeTitle: "", periodReal: 0, byMethod: {} };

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

  window.downloadTaxCsv = function () {
    if (!lastSalesRows.length) {
      alert("선택한 기간에 세무 장부로 내보낼 내역이 없습니다.");
      return;
    }
    const escCsv = (val) => `"${String(val == null ? "" : val).replace(/"/g, '""')}"`;
    const netTotal = lastSalesMeta.periodReal || 0;
    const supplyTotal = Math.round(netTotal / 1.1);
    const vatTotal = netTotal - supplyTotal;
    const bm = lastSalesMeta.byMethod || {};

    let refundTotal = 0;
    const byMonth = {};
    lastSalesRows.forEach((r) => {
      const ym = (r.date || "").slice(0, 7) || "미상";
      if (!byMonth[ym]) byMonth[ym] = { cnt: 0, card: 0, cash: 0, transfer: 0, naverPay: 0, refund: 0, net: 0 };
      const mObj = byMonth[ym];
      mObj.cnt += 1;
      mObj.card += r.bd.card;
      mObj.cash += r.bd.cash;
      mObj.transfer += r.bd.transfer;
      mObj.naverPay += r.bd.naverPay;
      mObj.net += r.realTotal;
      if (r.realTotal < 0) {
        refundTotal += r.realTotal;
        mObj.refund += r.realTotal;
      }
    });

    const lines = [];
    lines.push(["[1. 아미뷰티 세무신고용 기간 요약]", lastSalesMeta.rangeTitle].map(escCsv).join(","));
    lines.push(["순매출 합계(VAT포함)", "공급가액", "부가세(10%)", "카드", "현금", "계좌이체", "네이버페이", "환불(차감)합계"].map(escCsv).join(","));
    lines.push([netTotal, supplyTotal, vatTotal, bm["카드"] || 0, bm["현금"] || 0, bm["계좌이체"] || 0, bm["네이버페이"] || 0, refundTotal].map(escCsv).join(","));
    lines.push("");
    lines.push(["[2. 월별 매출 요약표]"].map(escCsv).join(","));
    lines.push(["월", "건수", "카드", "현금", "계좌이체", "네이버페이", "환불액", "순매출(합계)", "공급가액", "부가세"].map(escCsv).join(","));
    Object.keys(byMonth).sort().forEach((ym) => {
      const m = byMonth[ym];
      const sup = Math.round(m.net / 1.1);
      lines.push([ym, m.cnt, m.card, m.cash, m.transfer, m.naverPay, m.refund, m.net, sup, m.net - sup].map(escCsv).join(","));
    });
    lines.push("");
    lines.push(["[3. 세무신고용 건별 상세 내역]"].map(escCsv).join(","));
    lines.push(["날짜", "구분", "고객명", "시술·관리명", "결제수단", "공급가액", "부가세", "합계금액", "담당원장", "메모"].map(escCsv).join(","));
    lastSalesRows.forEach((r) => {
      const kind = r.realTotal < 0 ? "환불" : (r.realTotal > 0 ? "매출" : "차감");
      const sup = Math.round(r.realTotal / 1.1);
      const vat = r.realTotal - sup;
      lines.push([r.date, kind, r.custName, r.name, r.methodDisplay, sup, vat, r.realTotal, r.staff, r.memo].map(escCsv).join(","));
    });

    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `amibeauty_세무신고장부_${salesStartDate || "전체"}_${salesEndDate || "전체"}.csv`;
    a.click();
  };

  function renderSalesAndFollowup() {
    const sBox = document.getElementById("salesSummaryBox");
    if (!sBox) return;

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
    const byStaff = {};
    const rows = [];

    state.customers.forEach((c) => {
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
            bd,
            deductAmt,
            staff: st,
            memo: v.memo || ""
          });
        }
      });
    });

    rows.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.realTotal - a.realTotal);
    lastSalesRows = rows;

    const presets = [
      { k: "today", label: "오늘" },
      { k: "yesterday", label: "어제" },
      { k: "week", label: "이번 주" },
      { k: "month", label: "이번 달" },
      { k: "prev_month", label: "지난 달" },
      { k: "q1", label: "1분기" },
      { k: "q2", label: "2분기" },
      { k: "q3", label: "3분기" },
      { k: "q4", label: "4분기" },
      { k: "h1", label: "상반기" },
      { k: "h2", label: "하반기" },
      { k: "year", label: "올해 전체" },
      { k: "all", label: "전체" }
    ];
    const presetHtml = presets
      .map((p) => `<button type="button" class="c-filter-btn ${salesPreset === p.k ? "active" : ""}" onclick="setSalesPreset('${p.k}')">${p.label}</button>`)
      .join("");

    const rangeTitle = salesStartDate || salesEndDate ? `${salesStartDate || "처음"} ~ ${salesEndDate || "오늘"}` : "전체 기간";
    lastSalesMeta = { rangeTitle, periodReal, byMethod };
    let totalUnpaidBalance = 0;
    const unpaidCustList = [];
    state.customers.forEach((c) => {
      const u = Number(c.unpaid || 0);
      if (u > 0) {
        totalUnpaidBalance += u;
        const debtVisit = (c.visits || []).find((v) => cleanMethodName(v.method) === "미수금" || Number(v.unpaidAmount || 0) > 0);
        unpaidCustList.push({
          id: c.id,
          name: c.name,
          phone: c.phone || "",
          unpaid: u,
          debtDate: (debtVisit && debtVisit.date) || c.last_visit_date || "-"
        });
      }
    });
    unpaidCustList.sort((a, b) => b.unpaid - a.unpaid);
    const unpaidCustCount = unpaidCustList.length;
    const unpaidLedgerRowsHtml = unpaidCustList.map((u) => {
      const smsHref = buildSmsHref(u.phone, `안녕하세요 ${u.name}님, 아미뷰티센터입니다 :)`);
      return `
        <tr>
          <td><span class="sales-cust-link" onclick="jumpToCustomer(${u.id})">${escapeHtml(u.name)}</span></td>
          <td>${escapeHtml(u.phone || "-")}</td>
          <td>${escapeHtml(u.debtDate)}</td>
          <td style="font-weight:800; color:#b52b4f;">${u.unpaid.toLocaleString()}원</td>
          <td>
            <div style="display:flex; gap:4px; align-items:center;">
              ${smsHref ? `<a class="btn btn-sm btn-outline" style="text-decoration:none;" href="${smsHref}">💬 문자</a>` : ""}
              <button type="button" class="btn btn-sm btn-debt" onclick="openCollectUnpaidModal(${u.id})">💳 바로 수금</button>
              <button type="button" class="btn btn-sm btn-outline" onclick="openWriteOffUnpaidModal(${u.id})">✕ 정리/삭제</button>
            </div>
          </td>
        </tr>`;
    }).join("");
    const methodHtml = Object.entries(byMethod)
      .map(([k, v]) => `<div class="stat-box ${k === "미수금" ? "stat-box-debt" : ""}"><span>${k === "미수금" ? "기간 내 신규 미수 (실매출 제외)" : escapeHtml(k)}</span><b>${v.toLocaleString()}원</b></div>`)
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
        <td style="font-weight:700; color:${r.realTotal < 0 ? "#b52b4f" : (r.realTotal > 0 ? "var(--taupe-dark)" : (r.bd.unpaid > 0 ? "#b52b4f" : "var(--muted)"))};">${r.realTotal !== 0 ? r.realTotal.toLocaleString() + "원" : (r.bd.unpaid > 0 ? `미수 ${r.bd.unpaid.toLocaleString()}원` : (r.deductAmt > 0 ? `차감 ${r.deductAmt.toLocaleString()}원` : "0원"))}</td>
        <td>${escapeHtml(r.staff)}</td>
      </tr>
    `).join("");

    sBox.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <h3>📊 일 · 월 · 기간 매출 정산판 (${escapeHtml(rangeTitle)})</h3>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" onclick="downloadTaxCsv()">🧾 세무신고용 장부(엑셀)</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="downloadSalesCsv()">📥 일반 매출 엑셀</button>
        </div>
      </div>
      <div class="sales-filter-bar">
        ${presetHtml}
        <input type="date" id="salesFrom" value="${escapeHtml(salesStartDate)}" />
        <span>~</span>
        <input type="date" id="salesTo" value="${escapeHtml(salesEndDate)}" />
        <button type="button" class="btn btn-sm" onclick="applySalesDateRange()">조회</button>
      </div>
      <div class="stat-row-5">
        <div class="stat-box"><span>선택 기간 실매출</span><b>${periodReal.toLocaleString()}원</b></div>
        <div class="stat-box"><span>오늘 실매출 (${today})</span><b>${todayReal.toLocaleString()}원</b></div>
        <div class="stat-box"><span>선불·회원권 사용 (${periodDeductCnt}건)</span><b>${periodDeductAmt.toLocaleString()}원</b></div>
        <div class="stat-box"><span>전체 누적 실매출</span><b>${allReal.toLocaleString()}원</b></div>
        <div class="stat-box stat-box-debt" style="cursor:pointer;" onclick="scrollToUnpaidLedger()"><span>현재 미수금 잔액 (${unpaidCustCount}명)</span><b>${totalUnpaidBalance.toLocaleString()}원</b></div>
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
      ${rows.length > 150 ? `<p style="font-size:11px; color:var(--muted); margin-top:6px;">※ 화면에는 최신 150건까지 표시되며, 전체 ${rows.length}건은 [🧾 세무신고용 장부(엑셀)]로 모두 확인하실 수 있습니다.</p>` : ""}
      <div id="unpaidLedgerBox" style="margin-top:20px; padding-top:16px; border-top:2px solid #f0d7dc;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
          <h4 style="color:#a51d3d; margin:0;">🔴 미수금 전용 리스트 (${unpaidCustCount}명 · 총 ${totalUnpaidBalance.toLocaleString()}원)</h4>
          <button type="button" class="btn btn-sm btn-outline" onclick="jumpToUnpaidFilter()">차트에서 모아보기</button>
        </div>
        <div class="sales-table-wrap" style="max-height:320px;">
          <table class="sales-table">
            <thead><tr><th>고객명 (클릭 시 차트)</th><th>연락처</th><th>최근 미수일</th><th>남은 미수금</th><th>빠른 처리</th></tr></thead>
            <tbody>${unpaidLedgerRowsHtml || '<tr><td colspan="5" style="text-align:center; color:var(--muted); padding:18px;">현재 남은 미수금이 없습니다. (0원)</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
    renderAlimtalkPanel();
  }

  window.scrollToUnpaidLedger = function () {
    const el = document.getElementById("unpaidLedgerBox");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    window.jumpToUnpaidFilter();
  };

  window.jumpToUnpaidFilter = function () {
    custFilter = "unpaid";
    custPageSize = 30;
    switchView("chart");
    window.toggleCustListDrawer(true);
    renderCustomerList();
  };

  // ================= 설정 · 권한별 비밀번호 · 백업 =================
  window.changeRolePins = function () {
    const ap = document.getElementById("newAdminPinInput").value.trim();
    const sp = document.getElementById("newStaffPinInput").value.trim();
    if (!ap && !sp) {
      alert("변경할 비밀번호를 입력해 주세요.");
      return;
    }
    const nextAdmin = ap || state.adminPin || "2936";
    const nextStaff = sp || state.staffPin || "7972";
    if (nextAdmin.length < 4 || nextStaff.length < 4) {
      alert("비밀번호는 4자리 이상 입력해 주세요.");
      return;
    }
    if (nextAdmin === nextStaff) {
      alert("원장님 비밀번호와 직원 비밀번호는 서로 달라야 합니다.");
      return;
    }
    state.adminPin = nextAdmin;
    state.staffPin = nextStaff;
    saveState();
    document.getElementById("newAdminPinInput").value = "";
    document.getElementById("newStaffPinInput").value = "";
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
    renderChartView();
    if (loginRole === "admin") renderSalesAndFollowup();
    setDiagramMode("pen");
  }

  // ================= v3.9.1: 카카오 알림톡 자동화 & 전후사진 보안 리포트 =================
  async function apiSendAlimtalk(payload) {
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/alimtalk/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: API_PIN, ...payload })
      });
      return await res.json();
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  }

  window.loadCalAlimtalkBadge = async function () {
    const el = document.getElementById("calAlimtalkBadge");
    if (!el) return;
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/alimtalk/status?pin=${encodeURIComponent(API_PIN)}`);
      const data = await res.json();
      if (!data.ok) return;
      const tpls = data.templates || [];
      const totalCash = Number(data.balance || 0) + Number(data.point || 0);
      const allOk = tpls.length > 0 && tpls.every((t) => t.status === "APPROVED");
      el.textContent = allOk
        ? `💛 알림톡 사용가능 · ${totalCash.toLocaleString()}원`
        : `💛 알림톡 심사중 · ${totalCash.toLocaleString()}원`;
      el.classList.toggle("at-ok", allOk);
      el.classList.remove("hidden");
      calAtBadgeState = { text: el.textContent, ok: allOk };
      if (window.innerWidth <= 768 && (calViewMode === "month" || calViewMode === "day" || calViewMode === "week")) {
        renderCalendar();
      }
    } catch (e) { /* 배지 조회 실패 무시 */ }
  };

  function upsertEventCustomerPhone(ev, phoneStr) {
    const matches = findCustomersForEvent(ev);
    let cust = matches[0];
    if (cust) {
      cust.phone = phoneStr;
    } else {
      const cleanName = guessNameFromTitle(ev.title) || ev.title || "신규고객";
      cust = normalizeCustomer({
        id: Date.now(),
        name: cleanName,
        phone: phoneStr,
        memo: `예약 등록: ${ev.title}`
      });
      state.customers.unshift(cust);
    }
    saveState();
    return cust;
  }

  window.saveQuickPhoneForEvent = async function (evId, sendAfter) {
    const ev = icloudEvents.find((e) => e.id === evId);
    const inp = document.getElementById("evQuickPhone");
    const phone = (inp ? inp.value : "").trim();
    if (!ev || !hasValidPhone(phone)) {
      alert("올바른 휴대폰 번호(010-0000-0000)를 입력해 주세요.");
      return;
    }
    const cust = upsertEventCustomerPhone(ev, phone);
    if (sendAfter) {
      await window.sendEventBookingAlimtalk(evId, cust.id, null);
    } else {
      alert(`📞 ${cust.name}님 연락처(${phone})가 저장되었습니다.`);
    }
    openICloudEventModal(evId);
  };

  window.saveTomorrowQuickPhone = function (idx) {
    const tomorrow = todayISO(1);
    const list = icloudEvents.filter((e) => e.date === tomorrow && !e.allDay).sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
    const ev = list[idx];
    const inp = document.getElementById(`tmPhone_${idx}`);
    const phone = (inp ? inp.value : "").trim();
    if (!ev || !hasValidPhone(phone)) {
      alert("올바른 휴대폰 번호(010-0000-0000)를 입력해 주세요.");
      return;
    }
    const cust = upsertEventCustomerPhone(ev, phone);
    alert(`📞 ${cust.name}님 연락처(${phone})가 저장되었습니다.`);
    window.openTomorrowSmsModal();
  };

  window.sendEventBookingAlimtalk = async function (evId, custId, btnEl) {
    const ev = icloudEvents.find((e) => e.id === evId);
    const c = state.customers.find((x) => x.id === custId);
    if (!ev || !c || !hasValidPhone(c.phone)) return;
    if (!confirm(`${c.name}님(${c.phone})께 [예약 확정 알림톡]을 발송할까요?`)) return;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "발송 중..."; }
    const cleanProg = String(ev.desc || "").replace(/\s*\[CID:\d+\]/g, "").replace(/^담당:\s*[^/]+\/?\s*/, "").trim() || ev.title || "맞춤 관리";
    const res = await apiSendAlimtalk({
      kind: "booking",
      phone: c.phone,
      customerName: c.name,
      variables: {
        "#{고객명}": c.name,
        "#{예약일시}": `${formatKoreanDate(ev.date)} ${ev.startTime || ""}`.trim(),
        "#{시술명}": cleanProg
      }
    });
    if (res.ok) {
      state.alimtalkSentEvents = state.alimtalkSentEvents || {};
      state.alimtalkSentEvents[ev.id] = todayISO(0);
      saveState();
      renderCalendar();
    }
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = res.ok ? "💛 예약확정 알림톡 (발송됨)" : "💛 예약확정 알림톡"; }
    alert(res.ok ? `💛 ${c.name}님께 예약 확정 알림톡을 발송했습니다!` : `알림톡 발송 안내:\n${res.error || "발송 실패"}`);
  };

  window.sendTomorrowAlimtalkOne = async function (idx, btnEl) {
    const tomorrow = todayISO(1);
    const list = icloudEvents.filter((e) => e.date === tomorrow && !e.allDay).sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
    const ev = list[idx];
    if (!ev) return;
    const matches = findCustomersForEvent(ev);
    const cust = matches.find((c) => hasValidPhone(c.phone));
    if (!cust) { alert("연락처가 등록되지 않은 고객입니다."); return; }
    if (!confirm(`${cust.name}님(${cust.phone})께 [내일 예약 안내 알림톡]을 발송할까요?`)) return;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "발송중..."; }
    const res = await apiSendAlimtalk({
      kind: "remind",
      phone: cust.phone,
      customerName: cust.name,
      variables: {
        "#{고객명}": cust.name,
        "#{예약일시}": `${formatKoreanDate(tomorrow)} ${ev.startTime || ""}`.trim(),
        "#{시술명}": ev.title || "맞춤 관리"
      }
    });
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = "💛 알림톡"; }
    alert(res.ok ? `💛 ${cust.name}님께 내일 예약 알림톡을 발송했습니다!` : `알림톡 발송 안내:\n${res.error || "발송 실패"}`);
  };

  window.sendTomorrowAlimtalkBatch = async function (btnEl) {
    if (!confirm("내일 예약된 고객(연락처 등록 완료)에게 방문 하루 전 알림톡을 일괄 발송할까요?\n(이미 발송된 고객은 자동으로 건너뜁니다.)")) return;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "일괄 발송 중..."; }
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/alimtalk/remind-tomorrow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: API_PIN, dryRun: false })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "실패");
      const errTxt = (data.errors && data.errors.length) ? `\n\n[안내/미발송]\n${data.errors.join("\n")}` : "";
      alert(`내일 예약 알림톡 처리 완료\n• 대상: ${data.targetCount}명\n• 발송 완료: ${data.sentCount}건\n• 중복 건너뜀: ${data.skippedCount}건${errTxt}`);
    } catch (err) {
      alert("일괄 발송 오류: " + (err.message || err));
    } finally {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = "💛 내일 예약 알림톡 일괄 발송"; }
    }
  };

  const DEFAULT_AFTERCARE_PRESETS = {
    "리프팅·티리온": "당일 사우나·찜질방·격한 운동·음주는 피해 주시고, 미온수 세안 후 보습·재생크림과 자외선 차단제를 충분히 발라 주세요.",
    "플라즈마": "시술 후 48시간 음주·흡연·사우나·수영을 피하시고, 미세 딱지·각질은 억지로 떼지 마세요. 수분·재생크림과 선크림을 꼭 발라 주세요.",
    "피부·물광": "당일 자극적인 각질제거·스크럽은 피하시고, 수분 진정팩과 보습크림을 듬뿍 발라 주시면 광채가 오래 유지됩니다.",
    "바디 슬림": "관리 후 2~3일간 따뜻한 물(하루 1.5L 이상)을 충분히 드시고, 당일 과식·음주·격한 사우나는 피해 주세요."
  };
  let activeAftercarePresetKey = "리프팅·티리온";
  let activeAftercareCustName = "";

  function getAftercarePresets() {
    return { ...DEFAULT_AFTERCARE_PRESETS, ...(state.aftercarePresets || {}) };
  }

  const DEFAULT_AFTERCARE_IMAGES = [
    { id: "def_1", name: "시크릿셀 주의사항", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/secretcell.jpg" },
    { id: "def_2", name: "브이젯 주의사항", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/vjet.jpg" },
    { id: "def_3", name: "메디컬스킨케어", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/medical_skincare.jpg" },
    { id: "def_4", name: "바디 온쎄라 주의사항", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/body_onthera_care.jpg" },
    { id: "def_5", name: "바디 온쎄라 타임라인", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/body_onthera_timeline.jpg" },
    { id: "def_6", name: "티리온X 정상반응", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/tirionx_reaction.jpg" },
    { id: "def_7", name: "티리온X 주의사항", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/tirionx_care.jpg" },
    { id: "def_8", name: "콜드 플라즈마", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/cold_plasma.jpg" },
    { id: "def_9", name: "플라즈마 블라스트", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/plasma_blast.jpg" },
    { id: "def_10", name: "리얼핑크 입술", url: "https://tion2233-ctrl.github.io/ami-beauty-crm/assets/aftercare/realpink_lip.jpg" }
  ];
  let selectedAftercareGuideUrls = new Set();

  function getAftercareImages() {
    const hiddenIds = new Set(state.hiddenDefaultAftercareIds || []);
    const defs = DEFAULT_AFTERCARE_IMAGES.filter((x) => !hiddenIds.has(x.id));
    const customs = Array.isArray(state.customAftercareImages) ? state.customAftercareImages : [];
    return [...defs, ...customs];
  }

  window.renderAftercareGuideChips = function () {
    const box = document.getElementById("atGuideChipsBox");
    if (!box) return;
    const list = getAftercareImages();
    if (!list.length) {
      box.innerHTML = '<p style="font-size:12px; color:var(--muted);">보관된 주의사항 이미지가 없습니다. 우측 [+ 추가]로 올려주세요.</p>';
      return;
    }
    box.innerHTML = list.map((item) => {
      const active = selectedAftercareGuideUrls.has(item.url);
      return `<button type="button" class="at-guide-chip ${active ? "active" : ""}" onclick="toggleAftercareGuideImage('${escapeHtml(item.url)}')">
        <span>${active ? "✓ " : ""}${escapeHtml(item.name)}</span>
        <span class="at-guide-del" title="보관함에서 삭제" onclick="event.stopPropagation(); deleteAftercareGuideImage('${escapeHtml(item.id)}', '${escapeHtml(item.url)}')">×</span>
      </button>`;
    }).join("");
  };

  window.toggleAftercareGuideImage = function (url) {
    if (selectedAftercareGuideUrls.has(url)) selectedAftercareGuideUrls.delete(url);
    else selectedAftercareGuideUrls.add(url);
    window.renderAftercareGuideChips();
    window.updateAftercarePreview();
  };

  window.handleAddAftercareGuideImage = async function (event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const defaultName = file.name.replace(/\.[^.]+$/, "").slice(0, 20) || "새 주의사항";
    const name = prompt("보관함에 표시할 주의사항 이름을 입력하세요.", defaultName);
    if (!name || !name.trim()) return;
    try {
      setCloudBadge("☁️ 주의사항 이미지 업로드 중...");
      const compressed = await compressPhotoFile(file, 1400, 0.88);
      const cloudUrl = await uploadMediaToCloud(compressed, "jpg");
      state.customAftercareImages = state.customAftercareImages || [];
      state.customAftercareImages.push({ id: "cus_" + Date.now(), name: name.trim(), url: cloudUrl });
      selectedAftercareGuideUrls.add(cloudUrl);
      saveState();
      window.renderAftercareGuideChips();
      window.updateAftercarePreview();
    } catch (err) {
      alert("주의사항 이미지 업로드 오류: " + (err.message || err));
    }
  };

  window.deleteAftercareGuideImage = function (id, url) {
    if (!confirm("이 주의사항 이미지를 보관함에서 뺄까요?")) return;
    selectedAftercareGuideUrls.delete(url);
    if (String(id).startsWith("def_")) {
      state.hiddenDefaultAftercareIds = state.hiddenDefaultAftercareIds || [];
      if (!state.hiddenDefaultAftercareIds.includes(id)) state.hiddenDefaultAftercareIds.push(id);
    } else {
      state.customAftercareImages = (state.customAftercareImages || []).filter((x) => x.id !== id);
    }
    saveState();
    window.renderAftercareGuideChips();
    window.updateAftercarePreview();
  };

  function buildAftercareFixedMessage() {
    return [
      "안녕하세요, 아미뷰티센터입니다 :)",
      "오늘 시술은 만족스러우셨나요?",
      "믿고 찾아주셔서 진심으로 감사드립니다.",
      "사진 비교해 보니 많이 좋아지셨네요!",
      "",
      "주의사항과 전후사진 함께 보내드립니다.",
      "후관리 잘 챙겨 주시고,",
      "궁금하신 점 있으시면 언제든 편하게 연락 주세요 😄",
      "",
      "시간 되실 때 소중한 리뷰 한 줄 남겨주시면 저희에게 큰 도움이 됩니다 😄",
      ...buildSelectedReviewLines()
    ].join("\n");
  }

  window.updateAftercarePreview = function () {
    const box = document.getElementById("atPreviewBox");
    if (!box) return;
    const hasPhoto = (document.querySelectorAll(".at-photo-chk:checked").length + selectedAftercareGuideUrls.size) > 0;
    const msg = buildAftercareFixedMessage();
    box.innerHTML = `
      <div class="at-preview-card">
        <div class="at-preview-head" style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
          <span>💛 카톡 안내 미리보기</span>
          <button type="button" class="btn btn-sm btn-outline" style="padding:2px 8px; font-size:11px;" onclick="copyAftercareMsgOnly(this)">📋 문구만 복사</button>
        </div>
        <div class="at-preview-body">${escapeHtml(msg)}</div>
        ${hasPhoto ? '<div class="at-preview-btn">내 관리 사진 확인하기</div>' : ""}
      </div>`;
  };

  window.applyAftercarePreset = function (key) {
    activeAftercarePresetKey = key;
    const presets = getAftercarePresets();
    const ta = document.getElementById("atAftercareNote");
    if (ta && presets[key]) ta.value = presets[key];
    window.updateAftercarePreview();
  };

  window.saveCurrentAftercarePreset = function () {
    const ta = document.getElementById("atAftercareNote");
    const val = (ta ? ta.value : "").trim();
    if (!val) { alert("저장할 주의사항 내용을 입력해 주세요."); return; }
    state.aftercarePresets = state.aftercarePresets || {};
    state.aftercarePresets[activeAftercarePresetKey] = val;
    saveState();
    alert(`'${activeAftercarePresetKey}' 주의사항 기본 문구가 저장되었습니다!`);
  };

  const DEFAULT_REVIEW_LINKS = {
    daangn: "",
    naver: "https://tion2233-ctrl.github.io/ami-beauty-crm/naver-review.html",
    google: "https://tion2233-ctrl.github.io/ami-beauty-crm/review.html"
  };
  const selectedReviewPlatforms = new Set();

  function getReviewLinks() {
    return { ...DEFAULT_REVIEW_LINKS, ...(state.reviewLinks || {}) };
  }

  function buildSelectedReviewLines() {
    const links = getReviewLinks();
    const labels = { daangn: "🥕 당근 후기", naver: "💚 네이버 후기", google: "🌐 구글 후기" };
    const picked = ["daangn", "naver", "google"]
      .filter((k) => selectedReviewPlatforms.has(k) && links[k])
      .map((k) => `• ${labels[k]} : ${links[k]}`);
    if (!picked.length) return [];
    return ["", "■ 소중한 후기 남기기 :", ...picked];
  }

  window.renderAftercareReviewChips = function () {
    const box = document.getElementById("atReviewChipsBox");
    if (!box) return;
    const links = getReviewLinks();
    const items = [
      { key: "daangn", label: "🥕 당근 후기" },
      { key: "naver", label: "💚 네이버 후기" },
      { key: "google", label: "🌐 구글 후기" }
    ];
    box.innerHTML = items.map((it) => {
      const on = selectedReviewPlatforms.has(it.key);
      const missing = !links[it.key];
      const style = on ? "background:var(--taupe); color:#fff; border-color:var(--taupe);" : "";
      return `<button type="button" class="quick-treat-chip" style="${style}" onclick="toggleAftercareReviewPlatform('${it.key}')">${it.label}${missing ? " (링크 등록)" : (on ? " ✓" : "")}</button>`;
    }).join("");
  };

  window.toggleAftercareReviewPlatform = function (key) {
    const links = getReviewLinks();
    if (!links[key]) {
      window.toggleReviewLinksEditor(true);
      alert("아직 링크가 등록되지 않았습니다. 아래 칸에 링크를 입력하고 [후기 링크 저장]을 눌러주세요!");
      return;
    }
    if (selectedReviewPlatforms.has(key)) selectedReviewPlatforms.delete(key);
    else selectedReviewPlatforms.add(key);
    window.renderAftercareReviewChips();
    window.updateAftercarePreview();
  };

  window.toggleReviewLinksEditor = function (forceOpen) {
    const ed = document.getElementById("atReviewLinksEditor");
    if (!ed) return;
    const openNow = typeof forceOpen === "boolean" ? forceOpen : ed.classList.contains("hidden");
    ed.classList.toggle("hidden", !openNow);
    if (openNow) {
      const links = getReviewLinks();
      const d = document.getElementById("revLinkDaangn");
      const n = document.getElementById("revLinkNaver");
      const g = document.getElementById("revLinkGoogle");
      if (d) d.value = links.daangn || "";
      if (n) n.value = links.naver || "";
      if (g) g.value = links.google || "";
    }
  };

  window.saveReviewLinksFromModal = function () {
    const d = (document.getElementById("revLinkDaangn")?.value || "").trim();
    const n = (document.getElementById("revLinkNaver")?.value || "").trim();
    const g = (document.getElementById("revLinkGoogle")?.value || "").trim();
    state.reviewLinks = { daangn: d, naver: n, google: g };
    saveState();
    if (d) selectedReviewPlatforms.add("daangn");
    window.toggleReviewLinksEditor(false);
    window.renderAftercareReviewChips();
    window.updateAftercarePreview();
  };

  window.openAftercareAlimtalkModal = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    selectedAftercareGuideUrls.clear();
    selectedReviewPlatforms.clear();
    activeAftercareCustName = c.name || "고객";
    activeAftercarePresetKey = "리프팅·티리온";
    const presets = getAftercarePresets();
    const latestVisit = (c.visits || [])[0];
    const defaultProg = (latestVisit && latestVisit.name) ? latestVisit.name : "아미뷰티 1:1 맞춤 관리";
    const remCnt = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
    const prepaid = Number(c.prepaid || 0);
    const remParts = [];
    if (remCnt > 0) remParts.push(`회원권 잔여 ${remCnt}회`);
    if (prepaid > 0) remParts.push(`선불액 ${prepaid.toLocaleString()}원`);
    const defaultRem = remParts.length ? remParts.join(" · ") : "일반 1회 관리 완료";

    const photoItems = (c.photos || []).slice(0, 20).map((p) => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px; border:1px solid var(--line); border-radius:8px; margin-bottom:6px;">
        <label style="display:flex; align-items:center; gap:8px; flex:1; min-width:0; cursor:pointer; margin:0;">
          <input type="checkbox" class="at-photo-chk" value="${escapeHtml(p.url)}" ${selectedPhotoIds.has(p.id) ? "checked" : ""} onchange="updateAftercarePreview()" />
          <img src="${escapeHtml(p.url)}" style="width:44px; height:44px; object-fit:cover; border-radius:6px; flex-shrink:0;" />
          <span style="font-size:12px;">고객 사진 (${escapeHtml(p.date || "")})</span>
        </label>
        <button type="button" class="btn btn-sm btn-outline" style="flex-shrink:0; font-size:11px; padding:4px 8px;" onclick="copyImageToClipboard('${escapeHtml(p.url)}', this)">📋 사진 복사</button>
      </div>`).join("");

    const presetBtns = Object.keys(presets).map((k) =>
      `<button type="button" class="quick-treat-chip" onclick="applyAftercarePreset('${escapeHtml(k)}')">${escapeHtml(k)}</button>`
    ).join("");

    document.getElementById("editModalBody").innerHTML = `
      <h3 style="margin-bottom:10px;">💛 시술 후 카톡 · 알림톡 보내기</h3>
      <div class="field">
        <label>1. 첨부할 사진 선택 (카톡 알림톡 버튼으로 비밀번호 없이 바로 열립니다)</label>
        <div style="max-height:170px; overflow-y:auto;">${photoItems || '<p style="font-size:12px; color:var(--muted);">등록된 사진이 없습니다. (안내 문구만 발송)</p>'}</div>
      </div>
      <div class="field">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <label style="margin:0;">2. 📋 시술 주의사항 이미지 보관함 (눌러서 함께 첨부)</label>
          <label class="btn btn-sm btn-outline" style="cursor:pointer; margin:0;">
            + 추가
            <input type="file" accept="image/*" style="display:none;" onchange="handleAddAftercareGuideImage(event)" />
          </label>
        </div>
        <div id="atGuideChipsBox" class="at-guide-chips"></div>
      </div>
      <div class="field">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <label style="margin:0;">3. ⭐ 후기 링크 함께 보내기 (선택)</label>
          <button type="button" class="btn btn-sm btn-outline" onclick="toggleReviewLinksEditor()">🔗 링크 설정</button>
        </div>
        <div id="atReviewChipsBox" class="quick-treat-chips" style="margin-top:6px;"></div>
        <div id="atReviewLinksEditor" class="hidden" style="background:#faf8f5; border:1px solid var(--line); border-radius:8px; padding:10px; margin-top:8px;">
          <div class="field" style="margin-bottom:6px;"><label style="font-size:11px;">🥕 당근 후기 링크</label><input type="url" id="revLinkDaangn" placeholder="https://www.daangn.com/..." /></div>
          <div class="field" style="margin-bottom:6px;"><label style="font-size:11px;">💚 네이버 후기 링크</label><input type="url" id="revLinkNaver" /></div>
          <div class="field" style="margin-bottom:8px;"><label style="font-size:11px;">🌐 구글 후기 링크</label><input type="url" id="revLinkGoogle" /></div>
          <button type="button" class="btn btn-sm" onclick="saveReviewLinksFromModal()">후기 링크 저장</button>
        </div>
      </div>
      <div id="atPreviewBox" class="at-preview-box"></div>
      <div class="modal-sticky-foot">
        <button type="button" class="btn btn-outline" onclick="closeEditModal()">취소</button>
        <button type="button" class="btn btn-outline" id="atMyKakaoBtn" onclick="shareAftercareToMyKakao(${c.id})">💬 내 카톡으로 보내기</button>
        <button type="button" class="btn btn-kakao" id="atSendBtn" onclick="submitAftercareAlimtalk(${c.id})">💛 알림톡 발송</button>
      </div>
    `;
    document.getElementById("editModal").classList.add("open");
    window.renderAftercareGuideChips();
    window.renderAftercareReviewChips();
    window.updateAftercarePreview();
  };

  let pendingMyKakaoFiles = null;
  let pendingMyKakaoKey = "";

  function buildAftercareShareText(custName) {
    return buildAftercareFixedMessage();
  }

  async function urlToPngBlob(url) {
    const resp = await fetch(url, { mode: "cors" });
    if (!resp.ok) throw new Error("사진을 불러오지 못했습니다.");
    const blob = await resp.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = objUrl;
      });
      const cv = document.createElement("canvas");
      cv.width = img.naturalWidth || img.width;
      cv.height = img.naturalHeight || img.height;
      cv.getContext("2d").drawImage(img, 0, 0);
      return await new Promise((resolve, reject) => {
        cv.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG 변환 실패"))), "image/png");
      });
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  window.copyAftercareMsgOnly = async function (btnEl) {
    const msg = buildAftercareShareText(activeAftercareCustName);
    try {
      await navigator.clipboard.writeText(msg);
      if (btnEl) {
        const old = btnEl.textContent;
        btnEl.textContent = "✓ 복사됨";
        setTimeout(() => { btnEl.textContent = old; }, 1500);
      }
    } catch (e) {
      alert("문구 복사 실패: 브라우저 권한을 확인해 주세요.");
    }
  };

  window.copyImageToClipboard = async function (url, btnEl) {
    if (!navigator.clipboard || !window.ClipboardItem) {
      alert("이 기기/브라우저에서는 사진 클립보드 복사가 지원되지 않습니다. [내 카톡으로 보내기]를 이용해 주세요.");
      return;
    }
    const oldTxt = btnEl ? btnEl.textContent : "";
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "복사 중..."; }
    try {
      const pngBlob = await urlToPngBlob(url);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      if (btnEl) {
        btnEl.textContent = "✓ 복사됨";
        setTimeout(() => { btnEl.textContent = oldTxt; }, 1500);
      }
    } catch (err) {
      alert("사진 복사 실패: " + (err.message || err));
      if (btnEl) btnEl.textContent = oldTxt;
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  };

  async function buildAftercareTextCardFile(custName, msg) {
    const W = 900;
    const padX = 56;
    const maxW = W - padX * 2;
    const tmp = document.createElement("canvas").getContext("2d");
    tmp.font = "600 28px 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";
    const rawLines = String(msg || "").split("\n");
    const wrapped = [];
    for (const line of rawLines) {
      if (!line.trim()) {
        wrapped.push("");
        continue;
      }
      let cur = "";
      for (const ch of line) {
        if (tmp.measureText(cur + ch).width > maxW) {
          wrapped.push(cur);
          cur = ch;
        } else {
          cur += ch;
        }
      }
      if (cur) wrapped.push(cur);
    }
    const lineH = 42;
    const H = Math.max(540, 175 + wrapped.length * lineH + 70);
    const cvs = document.createElement("canvas");
    cvs.width = W;
    cvs.height = H;
    const ctx = cvs.getContext("2d");
    ctx.fillStyle = "#fbf8f5";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#d8cabd";
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, W - 36, H - 36);
    ctx.fillStyle = "#5c4a3e";
    ctx.fillRect(18, 18, W - 36, 96);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 32px 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";
    ctx.fillText("AMI BEAUTY CENTER · 시술 후 관리 안내", padX, 78);
    ctx.fillStyle = "#2c2623";
    ctx.font = "600 28px 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";
    let y = 166;
    for (const l of wrapped) {
      if (l) ctx.fillText(l, padX, y);
      y += lineH;
    }
    const blob = await new Promise((resolve) => cvs.toBlob(resolve, "image/jpeg", 0.92));
    return new File([blob], `amibeauty_${custName || "care"}_00_안내문구.jpg`, { type: "image/jpeg" });
  }

  window.shareAftercareToMyKakao = async function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const custPhotoUrls = Array.from(document.querySelectorAll(".at-photo-chk:checked")).map((el) => el.value);
    const guideUrls = Array.from(selectedAftercareGuideUrls);
    const allUrls = [...custPhotoUrls, ...guideUrls];
    const msg = buildAftercareShareText(c.name);

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(msg);
      }
    } catch (e) { /* 클립보드 미지원 시 무시 */ }

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    const btn = document.getElementById("atMyKakaoBtn");

    if (!allUrls.length) {
      if (isMobile && navigator.share) {
        try {
          await navigator.share({ text: msg });
        } catch (err) {
          if (err && err.name !== "AbortError") alert("안내 문구가 클립보드에 복사되었습니다. 카톡 채팅창에 붙여넣기해 주세요.");
        }
      } else {
        alert("안내 문구가 클립보드에 복사되었습니다. 카톡 채팅창에 붙여넣기(Ctrl+V)해 보내세요!");
      }
      return;
    }

    const key = `${cid}_${allUrls.join("|")}`;
    if (isMobile && pendingMyKakaoFiles && pendingMyKakaoKey === key && navigator.canShare && navigator.canShare({ files: pendingMyKakaoFiles })) {
      const readyFiles = pendingMyKakaoFiles;
      pendingMyKakaoFiles = null;
      pendingMyKakaoKey = "";
      try {
        // 카톡은 files+text 동시 전달 시 사진이 누락되므로 files만 단독 전달 (문구는 클립보드에 이미 복사됨)
        await navigator.share({ files: readyFiles });
      } catch (err) {
        if (err && err.name !== "AbortError") alert("카톡 공유 오류: " + (err.message || err));
      } finally {
        if (btn) btn.textContent = "💬 내 카톡으로 보내기";
      }
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "사진 준비 중...";
    }
    let waitingSecondTap = false;
    try {
      const photoFiles = await Promise.all(allUrls.map(async (u, idx) => {
        const resp = await fetch(u, { mode: "cors" });
        if (!resp.ok) throw new Error("사진을 불러오지 못했습니다.");
        const rawBlob = await resp.blob();
        const jpgBlob = rawBlob.type && rawBlob.type.startsWith("image/") ? rawBlob : new Blob([rawBlob], { type: "image/jpeg" });
        return new File([jpgBlob], `amibeauty_${c.name || "care"}_${idx + 1}.jpg`, { type: "image/jpeg" });
      }));
      const textCardFile = await buildAftercareTextCardFile(c.name, msg);
      const files = [textCardFile, ...photoFiles];
      if (isMobile && navigator.canShare && navigator.canShare({ files })) {
        try {
          // 카톡 사진 누락 방지: files만 단독 공유 (안내 문구는 클립보드에 복사 완료)
          await navigator.share({ files });
          return;
        } catch (shareErr) {
          if (shareErr && shareErr.name === "AbortError") return;
          pendingMyKakaoKey = key;
          pendingMyKakaoFiles = files;
          waitingSecondTap = true;
          if (btn) {
            btn.disabled = false;
            btn.textContent = `💬 준비 완료! 한 번 더 눌러 사진 보내기 (${files.length}장)`;
          }
          return;
        }
      }
      if (!isMobile && allUrls.length === 1 && navigator.clipboard && window.ClipboardItem) {
        try {
          const pngBlob = await urlToPngBlob(allUrls[0]);
          await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
          alert("사진이 클립보드에 복사되었습니다!\n카톡 채팅창에 Ctrl+V로 바로 붙여넣기 하세요.\n(안내 문구는 우측 미리보기 [📋 문구만 복사]로 따로 복사할 수 있습니다.)");
          return;
        } catch (clipErr) {
          /* 클립보드 복사 실패 시 아래 다운로드 폴백 */
        }
      }
      for (let i = 0; i < files.length; i++) {
        const url = URL.createObjectURL(files[i]);
        const a = document.createElement("a");
        a.href = url;
        a.download = files[i].name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      alert(`안내 문구가 복사되었고 사진 ${files.length}장이 저장되었습니다.\n카톡 채팅창에 붙여넣기(Ctrl+V)하고 저장된 사진을 올려 보내세요!`);
    } catch (err) {
      alert("사진 준비 중 오류가 발생했습니다: " + (err.message || err));
    } finally {
      if (btn && !waitingSecondTap) {
        btn.disabled = false;
        btn.textContent = "💬 내 카톡으로 보내기";
      }
    }
  };

  window.submitAftercareAlimtalk = async function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c || !c.phone) return;
    const latestVisit = (c.visits || [])[0];
    const defaultProg = (latestVisit && latestVisit.name) ? latestVisit.name : "아미뷰티 1:1 맞춤 관리";
    const remCnt = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
    const prepaid = Number(c.prepaid || 0);
    const remParts = [];
    if (remCnt > 0) remParts.push(`회원권 잔여 ${remCnt}회`);
    if (prepaid > 0) remParts.push(`선불액 ${prepaid.toLocaleString()}원`);
    const defaultRem = remParts.length ? remParts.join(" · ") : "일반 1회 관리 완료";
    const prog = (document.getElementById("atProgInput")?.value || "").trim() || defaultProg;
    const note = (document.getElementById("atAftercareNote")?.value || "").trim() || "첨부된 주의사항 이미지를 확인해 주세요.";
    const rem = (document.getElementById("atRemInput")?.value || "").trim() || defaultRem;
    const custPhotoUrls = Array.from(document.querySelectorAll(".at-photo-chk:checked")).map((el) => el.value);
    const guideUrls = Array.from(selectedAftercareGuideUrls);
    const photoUrls = [...custPhotoUrls, ...guideUrls];
    const btn = document.getElementById("atSendBtn");
    if (btn) { btn.disabled = true; btn.textContent = "발송 중..."; }
    const res = await apiSendAlimtalk({
      kind: "aftercare",
      phone: c.phone,
      customerName: c.name,
      prog,
      aftercareNote: note,
      photoUrls,
      variables: {
        "#{고객명}": c.name,
        "#{시술명}": prog,
        "#{주의사항}": note,
        "#{잔여안내}": rem
      }
    });
    if (btn) { btn.disabled = false; btn.textContent = "💛 시술 후 알림톡 발송"; }
    if (res.ok) {
      closeEditModal();
      const linkInfo = res.reportCode ? `\n\n[전후사진 보안 링크]\nhttps://tion2233-ctrl.github.io/ami-beauty-crm/?report=${res.reportCode}` : "";
      alert(`💛 ${c.name}님께 시술 후 알림톡을 발송했습니다!${linkInfo}`);
    } else {
      alert(`알림톡 발송 안내:\n${res.error || "발송 실패"}`);
    }
  };

  window.renderAlimtalkPanel = async function () {
    const box = document.getElementById("alimtalkPanelBox");
    if (!box) return;
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/alimtalk/status?pin=${encodeURIComponent(API_PIN)}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "조회 실패");
      const totalCash = Number(data.balance || 0) + Number(data.point || 0);
      const tplsHtml = (data.templates || []).map((t) => {
        const st = t.status || "UNKNOWN";
        const badge = st === "APPROVED"
          ? `<span class="at-badge-ok">✅ 승인완료</span>`
          : (st === "REJECTED" ? `<span class="at-badge-err">❌ 반려</span>` : `<span class="at-badge-wait">⏳ 카카오 검수중</span>`);
        return `<div class="at-tpl-row"><span><b>${escapeHtml(t.name)}</b> <small style="color:var(--muted);">(${escapeHtml(t.templateId)})</small></span>${badge}</div>`;
      }).join("");
      const autoOn = Boolean(data.settings && data.settings.autoRemindEnabled);
      const logsHtml = (data.logs || []).slice(0, 10).map((l) => `
        <tr>
          <td>${escapeHtml(l.at || "")}</td>
          <td>${escapeHtml(l.kind || "")}</td>
          <td>${escapeHtml(l.customerName || "")}</td>
          <td>${escapeHtml(l.phone || "")}</td>
          <td>${l.ok ? '<span class="at-badge-ok">성공</span>' : `<span class="at-badge-err" title="${escapeHtml(l.error || "")}">실패</span>`}</td>
        </tr>`).join("");

      box.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <h3 style="margin:0;">💛 카카오 알림톡 연동 현황 (솔라피)</h3>
          <div style="display:flex; gap:8px; align-items:center;">
            <span style="font-size:13px; font-weight:700; color:var(--taupe-dark);">잔액/포인트: ${totalCash.toLocaleString()}원</span>
            <button type="button" class="btn btn-sm btn-outline" onclick="renderAlimtalkPanel()">🔄 상태 새로고침</button>
          </div>
        </div>
        <div style="border:1px solid var(--line); border-radius:10px; background:#faf8f5; margin-bottom:12px;">
          ${tplsHtml || '<p style="padding:10px; font-size:12px; color:var(--muted);">등록된 템플릿을 확인 중입니다.</p>'}
        </div>
        <label style="display:flex; align-items:center; gap:8px; font-size:13px; font-weight:700; margin-bottom:12px; cursor:pointer;">
          <input type="checkbox" ${autoOn ? "checked" : ""} onchange="toggleAutoRemindSetting(this.checked)" style="width:16px; height:16px;" />
          매일 오후 6시(18:00) 내일 예약 고객에게 [방문 하루 전 알림톡] 자동 발송
        </label>
        <div class="sales-table-wrap" style="max-height:220px;">
          <table class="sales-table">
            <thead><tr><th>발송시각</th><th>종류</th><th>고객명</th><th>연락처</th><th>결과</th></tr></thead>
            <tbody>${logsHtml || '<tr><td colspan="5" style="text-align:center; color:var(--muted); padding:14px;">아직 알림톡 발송 내역이 없습니다.</td></tr>'}</tbody>
          </table>
        </div>
      `;
    } catch (err) {
      box.innerHTML = `<p style="font-size:13px; color:#b52b4f;">알림톡 상태 조회 실패: ${escapeHtml(err.message || err)}</p>`;
    }
  };

  window.toggleAutoRemindSetting = async function (enabled) {
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/alimtalk/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: API_PIN, autoRemindEnabled: Boolean(enabled) })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || "저장 실패");
    } catch (err) {
      alert("자동 발송 설정 저장 실패: " + (err.message || err));
    }
  };

  const REPORT_CODE = new URLSearchParams(window.location.search).get("report");
  function renderPhotoReportContent(data) {
    document.getElementById("reportLockBox").classList.add("hidden");
    document.getElementById("reportLockMsg").textContent = `${data.customerName || "고객"}님의 맞춤 관리 리포트입니다.`;
    const photosHtml = (data.photoUrls || []).map((u, idx) => `
      <div class="report-photo-item">
        <img src="${escapeHtml(u)}" alt="관리 사진 ${idx + 1}" />
        <a class="btn btn-sm btn-outline" href="${escapeHtml(u)}" download="amibeauty_report_${idx + 1}.jpg" style="text-decoration:none;">⬇️ 고화질 저장</a>
      </div>`).join("");
    const box = document.getElementById("reportContentBox");
    box.innerHTML = `
      <div class="report-section">
        <b>■ 받으신 관리:</b> ${escapeHtml(data.prog || "-")}<br />
        <b>■ 시술 후 주의사항:</b><br />
        <span style="white-space:pre-wrap;">${escapeHtml(data.aftercareNote || "-")}</span>
      </div>
      ${photosHtml || '<p style="font-size:13px; color:var(--muted); text-align:center;">첨부된 사진이 없습니다.</p>'}
      <p style="font-size:11px; color:var(--muted); text-align:center; margin-top:8px;">개인정보 보호를 위해 생성일로부터 14일 후 자동 만료됩니다.</p>
    `;
    box.classList.remove("hidden");
  }

  window.loadPhotoReportDirect = async function () {
    const msgEl = document.getElementById("reportLockMsg");
    if (msgEl) msgEl.textContent = "관리 리포트를 불러오는 중입니다...";
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/report/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: REPORT_CODE || "", last4: "" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.error || "리포트를 불러올 수 없습니다.");
      renderPhotoReportContent(data);
    } catch (err) {
      if (msgEl) msgEl.textContent = err.message || "리포트를 찾을 수 없거나 열람 기한이 만료되었습니다.";
    }
  };

  window.verifyPhotoReport = async function () {
    const inp = document.getElementById("reportLast4Input");
    const last4 = (inp ? inp.value : "").replace(/\D/g, "");
    const btn = document.getElementById("reportVerifyBtn");
    if (btn) { btn.disabled = true; btn.textContent = "확인 중..."; }
    try {
      const res = await fetch(`${ICLOUD_API_BASE}/report/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: REPORT_CODE || "", last4 })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.error || "확인 실패");
      renderPhotoReportContent(data);
    } catch (err) {
      alert(err.message || err);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "내 관리 리포트 열기"; }
    }
  };

  if (REPORT_CODE) {
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("appShell").classList.add("hidden");
    document.getElementById("reportScreen").classList.remove("hidden");
    if (REPORT_CODE === "none") {
      document.getElementById("reportLockMsg").textContent = "첨부된 사진이 없는 일반 시술 안내입니다.";
      document.getElementById("reportLockBox").classList.add("hidden");
    } else {
      loadPhotoReportDirect();
    }
    return;
  }

  // ================= 상담 녹음 & AI 자동 요약 (v3.11.0) =================
  let activeMediaRecorder = null;
  let activeAudioChunks = [];
  let activeAudioStream = null;
  let activeRecCustId = null;
  let activeRecTimer = null;
  let activeRecSec = 0;

  async function uploadAndSummarizeAudioBlob(cid, blob, ext) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const st = document.getElementById("audioRecStatus");
    if (st) st.textContent = "☁️ 녹음 파일 업로드 및 AI 요약 중... (5~15초 소요)";
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
      const res = await fetch(`${ICLOUD_API_BASE}/crm/audio-summary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: API_PIN, dataUrl, ext: ext || "webm", custName: c.name || "" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`);
      c.audio_notes = c.audio_notes || [];
      c.audio_notes.unshift({
        id: Date.now(),
        date: `${todayISO(0)} ${new Date().toTimeString().slice(0, 5)}`,
        duration: data.duration || activeRecSec || 0,
        audioUrl: `${ICLOUD_API_BASE}${data.audioUrl}`,
        summary: data.summary || "",
        transcript: data.transcript || ""
      });
      saveState();
      renderCustomerDetail();
    } catch (err) {
      if (st) st.textContent = "⚠️ 요약 실패: " + (err.message || err);
      alert("상담 녹음 요약 중 오류가 발생했습니다: " + (err.message || err));
    }
  }

  window.toggleConsultRecording = async function (cid) {
    const btn = document.getElementById("audioRecBtn");
    const timerEl = document.getElementById("audioRecTimer");
    if (activeMediaRecorder && activeMediaRecorder.state === "recording") {
      activeMediaRecorder.stop();
      clearInterval(activeRecTimer);
      if (btn) {
        btn.classList.remove("btn-rec-active");
        btn.textContent = "🎙 상담 녹음 시작";
      }
      if (timerEl) timerEl.textContent = "";
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      alert("이 브라우저에서는 직접 녹음이 지원되지 않습니다. 오른쪽 [📂 녹음 파일 올려서 요약]을 이용해 주세요.");
      return;
    }
    try {
      activeAudioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      activeAudioChunks = [];
      activeRecCustId = cid;
      activeRecSec = 0;
      activeMediaRecorder = mimeType ? new MediaRecorder(activeAudioStream, { mimeType }) : new MediaRecorder(activeAudioStream);
      activeMediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) activeAudioChunks.push(e.data);
      };
      activeMediaRecorder.onstop = async () => {
        const usedMime = (activeMediaRecorder && activeMediaRecorder.mimeType) || mimeType || "audio/webm";
        const ext = usedMime.includes("mp4") ? "m4a" : (usedMime.includes("ogg") ? "ogg" : "webm");
        const blob = new Blob(activeAudioChunks, { type: usedMime });
        if (activeAudioStream) {
          activeAudioStream.getTracks().forEach((t) => t.stop());
          activeAudioStream = null;
        }
        await uploadAndSummarizeAudioBlob(activeRecCustId, blob, ext);
      };
      activeMediaRecorder.start(1000);
      if (btn) {
        btn.classList.add("btn-rec-active");
        btn.textContent = "⏹ 녹음 끝내고 요약하기";
      }
      if (timerEl) timerEl.textContent = "🔴 00:00";
      activeRecTimer = setInterval(() => {
        activeRecSec++;
        const mm = String(Math.floor(activeRecSec / 60)).padStart(2, "0");
        const ss = String(activeRecSec % 60).padStart(2, "0");
        if (timerEl) timerEl.textContent = `🔴 ${mm}:${ss}`;
      }, 1000);
    } catch (err) {
      alert("마이크 권한을 허용해 주세요.\n(" + (err.message || err) + ")");
    }
  };

  window.handleConsultAudioFile = async function (cid, event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const ext = (file.name.split(".").pop() || "m4a").toLowerCase();
    await uploadAndSummarizeAudioBlob(cid, file, ext);
    event.target.value = "";
  };

  window.appendAudioSummaryToMemo = function (cid, noteId) {
    const c = state.customers.find((x) => x.id === cid);
    const an = c && (c.audio_notes || []).find((x) => x.id === noteId);
    if (!c || !an) return;
    const block = `[상담 요약 ${an.date || ""}]\n${an.summary || ""}`;
    c.memo = c.memo ? `${c.memo.trim()}\n\n${block}` : block;
    saveState();
    renderCustomerDetail();
  };

  window.deleteAudioNote = function (cid, noteId) {
    if (!confirm("이 상담 녹음과 요약 기록을 삭제할까요?")) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.audio_notes = (c.audio_notes || []).filter((x) => x.id !== noteId);
    saveState();
    renderCustomerDetail();
  };

  // 30일 자동 로그인 복원
  try {
    const savedAuth = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
    const adminPin = state.adminPin || "2936";
    const staffPin = state.staffPin || "7972";
    if (savedAuth && savedAuth.exp > Date.now()) {
      if (savedAuth.pin === adminPin) {
        loginRole = "admin";
        enterApp();
      } else if (savedAuth.pin === staffPin) {
        loginRole = "staff";
        enterApp();
      }
    }
  } catch (e) { /* 무시 */ }
})();
