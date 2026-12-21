// 아미뷰티 프로급 클라우드 CRM v2.3 핵심 로직
(function () {
  const STORE_KEY = "ami_cloud_crm_v2";
  const LEGACY_STORE_KEY = "ami_cloud_crm_v1";
  const ICLOUD_API_BASE = "https://teammaster0824--amibeauty-icloud-bridge-web.us-east.modal.run";

  let state = loadState();
  let icloudEvents = [];
  let icloudMeta = { updatedAt: "", count: 0, error: "" };
  let weekOffset = 0;
  let selectedCustId = null;

  // 메뉴판 불러오기 상태
  let menuPickerOpen = false;
  let activeMenuCat = window.AMI_MENU_CATEGORIES[0].key;
  let selectedMenuItem = window.AMI_MENU_CATEGORIES[0].items[1];
  let selectedSessionType = "p3";

  // 전후 비교 사진 선택 상태
  let pickedBeforeId = null;
  let pickedAfterId = null;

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
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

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
      renderTodayGuests();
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
      renderTodayGuests();
      if (showToast) alert(`iCloud 직장 캘린더 일정 ${icloudMeta.count}건을 불러왔습니다.`);
    } catch (err) {
      console.warn("iCloud 캘린더 로드 실패:", err);
      icloudMeta.error = err.message || "로드 실패";
      if (badge) {
        badge.textContent = `iCloud 연동 대기 (${icloudMeta.error}) · 로컬 예약만 표시`;
      }
      renderCalendar();
      renderTodayGuests();
    }
  };

  // ================= 상태 저장 & 마이그레이션 =================
  function normalizeCustomer(c) {
    return {
      id: c.id || Date.now(),
      name: c.name || "이름없음",
      phone: c.phone || "",
      birth: c.birth || "",
      job: c.job || "",
      address: c.address || "",
      visit_path: c.visit_path || "",
      skin_type: c.skin_type || [],
      skin_concern: c.skin_concern || [],
      body_concern: c.body_concern || [],
      body_goal: c.body_goal || [],
      photo_consent: Boolean(c.photo_consent),
      memo: c.memo || "",
      diagrams: c.diagrams || {},
      signature: c.signature || "",
      packages: Array.isArray(c.packages) ? c.packages : [],
      visits: Array.isArray(c.visits) ? c.visits : [],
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
        return parsed;
      }
      const rawV1 = localStorage.getItem(LEGACY_STORE_KEY);
      if (rawV1) {
        const old = JSON.parse(rawV1);
        return {
          pin: old.pin || "7972",
          bookings: [],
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
      customers: [
        normalizeCustomer({
          id: 101,
          name: "이민지",
          phone: "010-1234-5678",
          birth: "1991.08.20",
          job: "직장인",
          address: "대구 남구",
          visit_path: "SNS(인스타그램 등)",
          photo_consent: true,
          memo: "티리온 바디 팔 40만줄 2회차 완료",
          skin_concern: ["턱선", "탄력"],
          body_concern: ["팔뚝"],
          packages: [
            { id: 1, name: "티리온 ONDA 바디 40만줄", total: 3, used: 2, amount: 1584000, method: "카드(NPC-1000)", date: todayISO(-14) }
          ],
          visits: [
            { id: 11, date: todayISO(-14), name: "티리온 ONDA 바디 40만줄 (3회 등록)", amount: 1584000, method: "카드(NPC-1000)", staff: "조서윤 대표원장", memo: "팔뚝 1회차 진행" },
            { id: 12, date: todayISO(-7), name: "티리온 ONDA 바디 40만줄 (회원권 차감)", amount: 0, method: "회원권 차감", staff: "조서윤 대표원장", memo: "팔 2회차" }
          ]
        })
      ]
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
        setCloudBadge("☁️ 클라우드 실시간 저장됨 (동기화 완료)");
        if (showToast) alert("클라우드 최신 고객 차트와 사진을 불러왔습니다.");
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

  // ================= 로그인 =================
  window.tryLogin = function () {
    const val = document.getElementById("pinInput").value.trim();
    if (val === state.pin) {
      guestMode = false;
      document.getElementById("loginScreen").classList.add("hidden");
      document.getElementById("appShell").classList.remove("hidden");
      document.getElementById("guestBackBtn").classList.add("hidden");
      switchView("calendar");
      renderAll();
      syncICloudEvents(false);
      loadCloudState(false);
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
    if (name === "calendar") { renderTodayGuests(); renderCalendar(); }
    if (name === "portfolio") renderPortfolioView();
    if (name === "chart") renderChartView();
    if (name === "settings") renderSalesAndFollowup();
  };

  // ================= 주간 예약 캘린더 (일~토 7일, iCloud 직장 캘린더) =================
  function getWeekDates(offset) {
    const now = new Date();
    const day = now.getDay(); // 0=일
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

  function renderCalendar() {
    const days = getWeekDates(weekOffset);
    const today = todayISO(0);
    document.getElementById("weekRangeLabel").textContent = `${days[0].iso} ~ ${days[6].iso} (일~토)`;

    const weekSet = new Set(days.map((d) => d.iso));
    const allDayEvts = icloudEvents.filter((e) => e.allDay && weekSet.has(e.date));

    let html = `<thead><tr><th style="width:68px;">시간</th>`;
    days.forEach((d) => {
      html += `<th class="${d.iso === today ? "today" : ""}">${d.label}</th>`;
    });
    html += `</tr></thead><tbody>`;

    if (allDayEvts.length) {
      html += `<tr><td class="time-col">종일</td>`;
      days.forEach((d) => {
        const items = allDayEvts.filter((e) => e.date === d.iso);
        const cellHtml = items
          .map(
            (e) => `<div class="cal-evt" onclick="openICloudEventModal('${escapeHtml(e.id)}')"><b>${escapeHtml(e.title)}</b><span>하루 종일</span></div>`
          )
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

        const icHtml = icList
          .map(
            (e) => `
          <div class="cal-evt" onclick="openICloudEventModal('${escapeHtml(e.id)}')">
            <b>${escapeHtml(e.title)}</b>
            <span>${e.startTime}~${e.endTime}</span>
          </div>`
          )
          .join("");

        const locHtml = locList
          .map(
            (b) => `
          <div class="cal-evt local ${b.status === "완료" ? "done" : ""}" onclick="toggleBookingStatus(${b.id})">
            <b>${escapeHtml(b.name)} ${escapeHtml(b.title)}</b>
            <span>${escapeHtml(b.staff.slice(0, 3))} · ${b.status}</span>
          </div>`
          )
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

  window.openICloudEventModal = function (evId) {
    const ev = icloudEvents.find((e) => e.id === evId);
    if (!ev) return;
    const guessed = guessNameFromTitle(ev.title);
    const matched = state.customers.find(
      (c) => guessed && (c.name === guessed || ev.title.includes(c.name))
    );
    const actionBtn = matched
      ? `<button class="btn" onclick="jumpToCustomer(${matched.id})">👤 '${escapeHtml(matched.name)}' 고객 차트 바로 열기</button>`
      : `<button class="btn" onclick="createCustomerFromEvent('${escapeHtml(guessed)}', '${escapeHtml(ev.title)}')">+ '${escapeHtml(guessed || ev.title)}' 새 고객으로 등록 후 열기</button>`;

    document.getElementById("eventDetailBody").innerHTML = `
      <h3 style="margin-bottom:8px;">📅 ${escapeHtml(ev.title)}</h3>
      <p style="font-size:13px; color:var(--muted); margin-bottom:12px;">
        일시: <b>${ev.date}</b> ${ev.allDay ? "하루 종일" : `${ev.startTime} ~ ${ev.endTime}`}<br />
        출처: iCloud 「직장」 캘린더
      </p>
      ${ev.desc ? `<div style="background:#faf8f5; border:1px solid var(--line); padding:10px; border-radius:8px; font-size:13px; margin-bottom:14px;">${escapeHtml(ev.desc)}</div>` : ""}
      <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:space-between; align-items:center;">
        <button class="btn btn-sm btn-danger" onclick="deleteICloudEvent('${escapeHtml(ev.id)}')">🗑 iCloud 일정 삭제</button>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-outline" onclick="closeEventModal()">닫기</button>
          ${actionBtn}
        </div>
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
    switchView("chart");
  };

  window.deleteICloudEvent = async function (evId) {
    if (!confirm("이 일정을 iCloud 「직장」 캘린더에서 실제로 삭제할까요?")) return;
    try {
      const res = await fetch(
        `${ICLOUD_API_BASE}/events/${encodeURIComponent(evId)}?pin=${encodeURIComponent(state.pin || "7972")}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      icloudEvents = icloudEvents.filter((e) => e.id !== evId);
      closeEventModal();
      renderTodayGuests();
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

  window.openBookingModal = function (dateStr, hourNum) {
    const hourSel = document.getElementById("bkHour");
    if (!hourSel.options.length) {
      for (let h = 9; h <= 21; h++) {
        const op = document.createElement("option");
        op.value = h;
        op.textContent = `${h}:00`;
        hourSel.appendChild(op);
      }
    }
    document.getElementById("bkDate").value = dateStr || todayISO(0);
    document.getElementById("bkHour").value = hourNum || 11;
    document.getElementById("bookingModal").classList.add("open");
  };
  window.closeBookingModal = function () {
    document.getElementById("bookingModal").classList.remove("open");
  };
  window.saveBooking = async function () {
    const name = document.getElementById("bkName").value.trim();
    const title = document.getElementById("bkTitle").value.trim() || "맞춤 상담";
    const date = document.getElementById("bkDate").value;
    const hour = Number(document.getElementById("bkHour").value);
    const min = document.getElementById("bkMin") ? document.getElementById("bkMin").value : "00";
    const dur = document.getElementById("bkDur") ? Number(document.getElementById("bkDur").value) : 60;
    const staff = document.getElementById("bkStaff").value;
    if (!name) {
      alert("고객명을 입력해 주세요.");
      return;
    }

    const startTime = `${String(hour).padStart(2, "0")}:${min}`;
    const fullTitle = `${name} ${title}`.trim();
    const btn = document.getElementById("bkSaveBtn");
    if (btn) { btn.disabled = true; btn.textContent = "iCloud 저장 중..."; }

    try {
      const res = await fetch(`${ICLOUD_API_BASE}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: state.pin || "7972",
          date,
          startTime,
          durationMin: dur,
          title: fullTitle,
          desc: `담당: ${staff}`
        })
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const endMinTotal = hour * 60 + Number(min) + dur;
      const endH = String(Math.floor(endMinTotal / 60) % 24).padStart(2, "0");
      const endM = String(endMinTotal % 60).padStart(2, "0");
      icloudEvents.push({
        id: data.uid,
        date,
        startTime,
        endTime: `${endH}:${endM}`,
        hour,
        minute: Number(min),
        durationMin: dur,
        allDay: false,
        title: fullTitle,
        desc: `담당: ${staff}`,
        source: "icloud"
      });
      closeBookingModal();
      renderTodayGuests();
      renderCalendar();
      setTimeout(() => syncICloudEvents(false), 1200);
    } catch (err) {
      console.warn("iCloud 등록 실패, 로컬로 저장합니다:", err);
      state.bookings.push({ id: Date.now(), date, hour, name, title, staff, status: "예약" });
      saveState();
      closeBookingModal();
      renderTodayGuests();
      renderCalendar();
      alert("iCloud 연결 오류로 로컬에만 임시 저장되었습니다: " + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "iCloud에 바로 저장"; }
    }
  };

  // ================= 페이스 · 바디 2탭 터치 도안 (Nano Banana 이미지 배경) =================
  let currentDiag = "face";
  let diagMode = "dot";
  const diagData = { face: null, body: null };
  const diagMarked = { face: false, body: false };
  const diagCanvas = document.getElementById("diagramCanvas");
  const dCtx = diagCanvas.getContext("2d");
  let diagDrawing = false;

  const DIAG_IMG_MAP = {
    face: "assets/diagram_face.png",
    body: "assets/diagram_body.png"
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
    let cust = state.customers.find((c) => c.phone === phone);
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
    saveState();
    alert("동의서 저장 및 고객 자동 등록이 완료되었습니다!");
    if (!guestMode) {
      switchView("chart");
    }
  });

  // ================= 고객 차트 · 자유 결제/이력 · 사진첩 통합 =================
  function renderChartView() {
    renderCustomerList();
    if (!selectedCustId && state.customers.length) selectedCustId = state.customers[0].id;
    renderCustomerDetail();
  }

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
    saveState();
    closeQuickCustModal();
    renderChartView();
  };

  window.renderCustomerList = function () {
    const q = (document.getElementById("custSearch").value || "").trim();
    const filtered = state.customers.filter((c) => !q || c.name.includes(q) || c.phone.includes(q));
    document.getElementById("custList").innerHTML =
      filtered
        .map((c) => {
          const rem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
          return `
        <div class="cust-item ${c.id === selectedCustId ? "active" : ""}" onclick="selectCust(${c.id})">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <b>${escapeHtml(c.name)}</b>
            <span class="badge ${c.photo_consent ? "b-ok" : "b-no"}">사진동의 ${c.photo_consent ? "O" : "X"}</span>
          </div>
          <div style="font-size:12px; color:var(--muted); margin-top:4px;">${escapeHtml(c.phone)} · 잔여 ${rem}회</div>
        </div>`;
        })
        .join("") || '<p style="font-size:12px; color:var(--muted); text-align:center;">검색 결과가 없습니다.</p>';
  };

  window.selectCust = function (id) {
    selectedCustId = id;
    pickedBeforeId = null;
    pickedAfterId = null;
    renderCustomerList();
    renderCustomerDetail();
  };

  function renderCustomerDetail() {
    const c = state.customers.find((x) => x.id === selectedCustId);
    if (!c) {
      document.getElementById("custDetail").innerHTML = '<p style="color:var(--muted); text-align:center; padding:40px 0;">좌측에서 고객을 선택해 주세요.</p>';
      return;
    }

    const totalVisits = (c.visits || []).length;
    const totalPaid = (c.visits || []).reduce((acc, v) => acc + (Number(v.amount) || 0), 0);
    const totalRem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);

    const catsHtml = window.AMI_MENU_CATEGORIES.map(
      (cat) => `<button type="button" class="m-cat-btn ${cat.key === activeMenuCat ? "active" : ""}" onclick="setMenuCat('${cat.key}')">${escapeHtml(cat.label)}</button>`
    ).join("");
    const curCat = window.AMI_MENU_CATEGORIES.find((cat) => cat.key === activeMenuCat) || window.AMI_MENU_CATEGORIES[0];
    const itemsHtml = curCat.items
      .map(
        (it) => `
      <button type="button" class="m-item-btn ${selectedMenuItem && selectedMenuItem.id === it.id ? "selected" : ""}" onclick="pickMenuItem('${it.id}')">
        <b>${escapeHtml(it.name)}</b>
        <span>1회 ${it.p1 ? it.p1.toLocaleString() + "원" : "상담"} · ${escapeHtml(it.note)}</span>
      </button>`
      )
      .join("");

    const pkgRows = (c.packages || [])
      .map(
        (p) => `
      <div class="visit-row">
        <div>
          <b>${escapeHtml(p.name)}</b> (${escapeHtml(p.method)} · ${Number(p.amount).toLocaleString()}원)<br />
          <span style="font-size:11px; color:var(--muted);">등록일 ${p.date}</span>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <b>${p.used} / ${p.total}회</b>
          <button class="btn btn-sm" onclick="deductSession(${c.id}, ${p.id})" ${p.used >= p.total ? "disabled style='opacity:0.4'" : ""}>오늘 1회 사용</button>
        </div>
      </div>`
      )
      .join("");

    const sortedVisits = [...(c.visits || [])].sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);
    const visitRows = sortedVisits
      .map(
        (v) => `
      <div class="visit-row">
        <div>
          <span style="font-size:11px; color:var(--muted);">${escapeHtml(v.date)} · ${escapeHtml(v.staff || "")}</span><br />
          <b>${escapeHtml(v.name)}</b> — <span style="color:var(--taupe-dark); font-weight:700;">${Number(v.amount || 0).toLocaleString()}원</span> (${escapeHtml(v.method || "")})
          ${v.memo ? `<div style="font-size:12px; color:var(--muted); margin-top:2px;">📝 ${escapeHtml(v.memo)}</div>` : ""}
        </div>
        <button class="btn btn-sm btn-danger" onclick="deleteVisit(${c.id}, ${v.id})">삭제</button>
      </div>`
      )
      .join("");

    const diagImgs = ["face", "body"]
      .filter((k) => c.diagrams && c.diagrams[k])
      .map((k) => `<img src="${c.diagrams[k]}" alt="${k} 도안" style="width:120px; border:1px solid var(--line); border-radius:8px; background:#fff;" />`)
      .join("");

    const photosHtml = (c.photos || [])
      .map((p) => {
        const isB = p.id === pickedBeforeId;
        const isA = p.id === pickedAfterId;
        const cls = isB ? "pick-before" : isA ? "pick-after" : "";
        return `
        <div class="photo-card ${cls}" onclick="togglePhotoPick(${p.id}, '${p.tag}')">
          <img src="${p.url}" alt="${p.tag}" />
          <div class="p-meta">
            <span class="${p.tag === "BEFORE" ? "tag-b" : "tag-a"}">${p.tag}${isB ? " ✓전" : isA ? " ✓후" : ""}</span>
            <span style="color:var(--muted);">${p.date.slice(5)}</span>
          </div>
          <button type="button" style="position:absolute; top:4px; right:4px; background:rgba(0,0,0,0.55); color:#fff; border:none; border-radius:4px; font-size:10px; padding:2px 5px; cursor:pointer;" onclick="event.stopPropagation(); deleteCustPhoto(${c.id}, ${p.id})">✕</button>
        </div>`;
      })
      .join("");

    const baHtml = (c.ba_cards || [])
      .map(
        (b) => `
      <div style="margin-bottom:12px; border:1px solid var(--line); border-radius:10px; padding:10px; background:#fff;">
        <img src="${b.url}" alt="${escapeHtml(b.prog)}" style="width:100%; border-radius:8px; margin-bottom:8px;" />
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <span style="font-size:12px; color:var(--muted);"><b>${escapeHtml(b.prog)}</b> (${b.date})</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-kakao" onclick="shareBACard(${c.id}, ${b.id})">💬 카톡으로 보내기</button>
            <a class="btn btn-sm btn-outline" href="${b.url}" download="amibeauty_${escapeHtml(c.name)}_BA.jpg">이미지 저장</a>
          </div>
        </div>
      </div>`
      )
      .join("");

    document.getElementById("custDetail").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; padding-bottom:12px; border-bottom:1px solid var(--line); margin-bottom:14px; flex-wrap:wrap; gap:8px;">
        <div>
          <h3 style="font-size:20px;">${escapeHtml(c.name)} <span style="font-size:13px; color:var(--muted); font-weight:400;">(${escapeHtml(c.phone)})</span></h3>
          <div style="font-size:12px; color:var(--muted);">피부고민: ${(c.skin_concern || []).join(", ") || "-"} · 바디고민: ${(c.body_concern || []).join(", ") || "-"}</div>
        </div>
        <span class="badge ${c.photo_consent ? "b-ok" : "b-no"}">홍보 사진동의: ${c.photo_consent ? "예" : "아니오"}</span>
      </div>

      <!-- 요약 배지 3개 -->
      <div class="stat-row">
        <div class="stat-box"><span>총 방문</span><b>${totalVisits}회</b></div>
        <div class="stat-box"><span>누적 결제</span><b>${totalPaid.toLocaleString()}원</b></div>
        <div class="stat-box"><span>잔여 회원권</span><b>${totalRem}회</b></div>
      </div>

      ${diagImgs || c.signature ? `<div style="margin-bottom:16px;"><b style="font-size:13px;">표시 도안 &amp; 전자 서명</b><div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:8px;">${diagImgs}${c.signature ? `<img src="${c.signature}" alt="서명" style="height:80px; border:1px solid var(--line); border-radius:8px; background:#fff;" />` : ""}</div></div>` : ""}

      <div style="margin-bottom:16px;">
        <b style="font-size:13px; display:block; margin-bottom:6px;">원장님 상단 메모</b>
        <div style="display:flex; gap:8px;">
          <input type="text" id="memoField" value="${escapeHtml(c.memo || "")}" placeholder="특이사항·줄수·반응 기록" />
          <button class="btn" onclick="saveCustMemo(${c.id})">저장</button>
        </div>
      </div>

      <!-- + 오늘 관리 · 결제 바로 기록 (자유 입력 + 메뉴판 불러오기) -->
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
          <div class="field"><label>날짜</label><input type="date" id="recDate" value="${todayISO(0)}" /></div>
          <div class="field"><label>시술 · 관리명 (자유 입력)</label><input type="text" id="recName" placeholder="예: 이중턱 내돈내산, 뷰파, 10만줄" /></div>
        </div>
        <div class="grid-3">
          <div class="field"><label>실제 결제금액 (원)</label><input type="number" id="recAmount" placeholder="예: 100000" value="100000" /></div>
          <div class="field">
            <label>유형</label>
            <select id="recType" onchange="document.getElementById('recSesWrap').style.display = this.value === 'package' ? 'block' : 'none'">
              <option value="single">단건 관리·결제</option>
              <option value="package">회원권 등록</option>
            </select>
          </div>
          <div class="field" id="recSesWrap" style="display:none;"><label>회원권 총 횟수</label><input type="number" id="recTotalSes" value="3" min="1" /></div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label>결제수단</label>
            <select id="recMethod">
              <option value="카드(NPC-1000)">카드(NPC-1000)</option>
              <option value="네이버페이">네이버페이</option>
              <option value="계좌이체">계좌이체</option>
              <option value="현금">현금</option>
              <option value="회원권 차감">회원권 차감 (0원)</option>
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
        <div class="field"><label>관리 메모</label><input type="text" id="recMemo" placeholder="부위·샷수·피부반응 등 자유 메모" /></div>
        <button type="button" class="btn-full" onclick="saveVisitOrPackage(${c.id})">관리 · 결제 기록 저장</button>
      </div>

      <!-- 보유 회원권 -->
      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:8px;">보유 회원권 · 잔여 횟수</b>
        ${pkgRows || '<div style="font-size:12px; color:var(--muted);">보유 회원권 없음</div>'}
      </div>

      <!-- 날짜별 방문 · 관리 · 결제 타임라인 -->
      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:8px;">날짜별 방문 · 관리 · 결제 이력 (${totalVisits}건)</b>
        ${visitRows || '<div style="font-size:12px; color:var(--muted);">기록된 관리 이력 없음</div>'}
      </div>

      <!-- 고객 사진첩 · 전후 비교 (통합) -->
      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:14px;">
        <b style="font-size:14px; display:block; margin-bottom:6px; color:var(--taupe-dark);">📷 고객 사진첩 · 전후 비교카드</b>
        <p style="font-size:12px; color:var(--muted); margin-bottom:10px;">
          아래 버튼으로 찍거나 올리면 이 고객 차트에 즉시 자동 저장됩니다. 사진 2장(전 1장 + 후 1장)을 터치해 비교카드를 만드세요.
        </p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
          <label class="upload-label-btn upload-before">
            📷 시술 전(BEFORE) 찍기/올리기
            <input type="file" accept="image/*" capture="environment" style="display:none;" onchange="handleCustPhotoUpload(${c.id}, 'BEFORE', event)" />
          </label>
          <label class="upload-label-btn upload-after">
            📷 시술 후(AFTER) 찍기/올리기
            <input type="file" accept="image/*" capture="environment" style="display:none;" onchange="handleCustPhotoUpload(${c.id}, 'AFTER', event)" />
          </label>
        </div>

        <div class="photo-grid">${photosHtml || '<div style="font-size:12px; color:var(--muted); grid-column:1/-1;">저장된 사진 없음</div>'}</div>

        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:12px; padding-top:12px; border-top:1px solid var(--line);">
          <input type="text" id="baProgInline" value="아미뷰티 1:1 맞춤 케어" placeholder="비교카드 시술명" style="flex:1; min-width:180px;" />
          <button type="button" class="btn" onclick="generateBACardForCust(${c.id})">✨ 전후 비교카드 1초 만들기</button>
        </div>

        <div style="margin-top:14px;">
          <b style="font-size:13px; display:block; margin-bottom:8px;">생성된 전후 비교카드 (${(c.ba_cards || []).length}장)</b>
          ${baHtml || '<div style="font-size:12px; color:var(--muted);">생성된 비교카드 없음</div>'}
        </div>
      </div>
    `;
  }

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
    // renderCustomerDetail 직후 입력칸에 채움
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
    if (recAmount) recAmount.value = price;
    if (recType) {
      recType.value = cnt > 1 ? "package" : "single";
      if (recSesWrap) recSesWrap.style.display = cnt > 1 ? "block" : "none";
    }
    if (recTotalSes) recTotalSes.value = cnt;
  }

  window.saveCustMemo = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.memo = document.getElementById("memoField").value;
    saveState();
    alert("메모가 저장되었습니다.");
  };

  window.saveVisitOrPackage = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const date = document.getElementById("recDate").value || todayISO(0);
    const name = document.getElementById("recName").value.trim();
    const amount = Number(document.getElementById("recAmount").value || 0);
    const type = document.getElementById("recType").value;
    const totalSes = Math.max(1, Number(document.getElementById("recTotalSes").value || 1));
    const method = document.getElementById("recMethod").value;
    const staff = document.getElementById("recStaff").value;
    const memo = document.getElementById("recMemo").value.trim();

    if (!name) {
      alert("시술 · 관리명을 입력해 주세요.");
      return;
    }

    c.visits = c.visits || [];
    c.packages = c.packages || [];

    if (type === "package") {
      c.packages.unshift({ id: Date.now(), name, total: totalSes, used: 0, amount, method, date });
      c.visits.unshift({ id: Date.now() + 1, date, name: `${name} (${totalSes}회 등록)`, amount, method, staff, memo });
    } else {
      c.visits.unshift({ id: Date.now(), date, name, amount, method, staff, memo });
    }

    saveState();
    renderCustomerList();
    renderCustomerDetail();
  };

  window.deductSession = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    const p = (c.packages || []).find((x) => x.id === pid);
    if (p && p.used < p.total) {
      p.used += 1;
      c.visits = c.visits || [];
      c.visits.unshift({
        id: Date.now(),
        date: todayISO(0),
        name: `${p.name} (${p.used}/${p.total}회차 사용)`,
        amount: 0,
        method: "회원권 차감",
        staff: "조서윤 대표원장",
        memo: ""
      });
      saveState();
      renderCustomerList();
      renderCustomerDetail();
    }
  };

  window.deleteVisit = function (cid, vid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.visits = (c.visits || []).filter((v) => v.id !== vid);
    saveState();
    renderCustomerDetail();
  };

  // ================= 고객 차트 내 사진첩 · 전후 비교카드 통합 =================
  function compressPhotoFile(file, maxW = 960, quality = 0.78) {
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
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    try {
      setCloudBadge("☁️ 사진 클라우드 업로드 중...");
      const compressedUrl = await compressPhotoFile(file);
      const cloudUrl = await uploadMediaToCloud(compressedUrl, "jpg");
      const newPhoto = { id: Date.now(), tag, date: todayISO(0), url: cloudUrl };
      c.photos = c.photos || [];
      c.photos.unshift(newPhoto);
      saveState();
      if (tag === "BEFORE") pickedBeforeId = newPhoto.id;
      if (tag === "AFTER") pickedAfterId = newPhoto.id;
      renderCustomerDetail();
    } catch (err) {
      alert("사진 업로드 중 오류가 발생했습니다: " + (err.message || err));
    }
  };

  window.togglePhotoPick = function (pid, tag) {
    if (tag === "BEFORE") {
      pickedBeforeId = pickedBeforeId === pid ? null : pid;
    } else {
      pickedAfterId = pickedAfterId === pid ? null : pid;
    }
    renderCustomerDetail();
  };

  window.deleteCustPhoto = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.photos = (c.photos || []).filter((p) => p.id !== pid);
    if (pickedBeforeId === pid) pickedBeforeId = null;
    if (pickedAfterId === pid) pickedAfterId = null;
    saveState();
    renderCustomerDetail();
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

  // ================= 무료 2초 카톡 공유 (Web Share API + PC 폴백) =================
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
      // PC 등 Web Share 미지원 환경: 자동 다운로드 + 안내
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

  // ================= 오늘의 손님 원클릭 대시보드 =================
  function findOrCreateCustomerByTitle(fullTitle) {
    const guessed = guessNameFromTitle(fullTitle) || fullTitle;
    let cust = state.customers.find(
      (c) => guessed && (c.name === guessed || fullTitle.includes(c.name))
    );
    if (!cust) {
      cust = normalizeCustomer({
        id: Date.now(),
        name: guessed,
        phone: "연락처 미등록",
        memo: `예약 메모: ${fullTitle}`
      });
      state.customers.unshift(cust);
      saveState();
    }
    return cust;
  }

  window.quickActionToday = function (fullTitle, action) {
    const guessed = guessNameFromTitle(fullTitle) || fullTitle;
    if (action === "consent") {
      document.getElementById("cName").value = guessed;
      switchView("consent");
      return;
    }
    const cust = findOrCreateCustomerByTitle(fullTitle);
    selectedCustId = cust.id;
    switchView("chart");
    if (action === "photo") {
      setTimeout(() => {
        const el = document.querySelector(".upload-before");
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 150);
    }
  };

  function renderTodayGuests() {
    const box = document.getElementById("todayGuestsBox");
    if (!box) return;
    const today = todayISO(0);
    const icToday = icloudEvents
      .filter((e) => e.date === today)
      .map((e) => ({ time: e.allDay ? "종일" : e.startTime, title: e.title, sub: "iCloud 직장" }));
    const locToday = (state.bookings || [])
      .filter((b) => b.date === today)
      .map((b) => ({ time: `${String(b.hour).padStart(2, "0")}:00`, title: `${b.name} ${b.title}`, sub: b.staff }));
    const list = [...icToday, ...locToday].sort((a, b) => a.time.localeCompare(b.time));

    const cardsHtml = list
      .map(
        (g) => `
      <div class="today-card">
        <div>
          <span style="font-size:11px; color:#b52b4f; font-weight:700;">${escapeHtml(g.time)} · ${escapeHtml(g.sub)}</span>
          <b style="display:block; font-size:15px; color:var(--taupe-dark); margin-top:2px;">${escapeHtml(g.title)}</b>
        </div>
        <div class="today-actions">
          <button type="button" class="btn btn-sm btn-outline" onclick="quickActionToday('${escapeHtml(g.title)}', 'consent')">✍️ 동의서</button>
          <button type="button" class="btn btn-sm" onclick="quickActionToday('${escapeHtml(g.title)}', 'chart')">👤 차트·결제</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="quickActionToday('${escapeHtml(g.title)}', 'photo')">📷 사진</button>
        </div>
      </div>`
      )
      .join("");

    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <h3 style="font-size:17px; color:var(--taupe-dark);">☀️ 오늘의 손님 (${today} · ${list.length}명)</h3>
        <span style="font-size:12px; color:var(--muted);">이름 옆 버튼을 누르면 동의서·차트·사진으로 바로 이동합니다</span>
      </div>
      ${list.length ? `<div class="today-list">${cardsHtml}</div>` : '<p style="font-size:13px; color:var(--muted); margin-top:10px;">오늘 등록된 예약이 없습니다.</p>'}
    `;
  }

  // ================= 상담 포트폴리오 (시술별 · 기계별 전후사진) =================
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
        .map(
          (item) => `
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
      </div>`
        )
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
          ${isCustom ? `<button type="button" class="btn btn-sm btn-danger" onclick="deleteCustomPortfolio('${item.id}')">삭제</button>` : ""}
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

  window.deleteCustomPortfolio = function (id) {
    state.portfolio = (state.portfolio || []).filter((x) => x.id !== id);
    saveState();
    closePfViewer();
    renderPortfolioView();
  };

  // ================= 일/월 매출 정산판 · 재방문 알림 =================
  function renderSalesAndFollowup() {
    const sBox = document.getElementById("salesSummaryBox");
    const fBox = document.getElementById("followupBox");
    if (!sBox || !fBox) return;

    const today = todayISO(0);
    const ym = today.slice(0, 7);
    let todayTotal = 0;
    let monthTotal = 0;
    let allTotal = 0;
    const byMethod = { "카드(NPC-1000)": 0, "네이버페이": 0, "계좌이체": 0, "현금": 0 };
    const byStaff = {};

    const todayMs = parseLocalISO(today).getTime();
    const followups = [];

    state.customers.forEach((c) => {
      let lastDate = "";
      (c.visits || []).forEach((v) => {
        const amt = Number(v.amount) || 0;
        allTotal += amt;
        if (v.date === today) todayTotal += amt;
        if ((v.date || "").startsWith(ym)) {
          monthTotal += amt;
          if (Object.prototype.hasOwnProperty.call(byMethod, v.method)) {
            byMethod[v.method] += amt;
          }
          const st = v.staff || "미지정";
          byStaff[st] = (byStaff[st] || 0) + 1;
        }
        if (v.date && v.date > lastDate) lastDate = v.date;
      });

      const rem = (c.packages || []).reduce((acc, p) => acc + Math.max(0, p.total - p.used), 0);
      const daysDiff = lastDate ? Math.floor((todayMs - parseLocalISO(lastDate).getTime()) / 86400000) : 0;
      if (rem === 1 || (lastDate && daysDiff >= 14)) {
        const reason = rem === 1 ? "잔여 회원권 1회" : `마지막 방문 ${daysDiff}일 경과`;
        followups.push({ name: c.name, phone: c.phone, reason, id: c.id });
      }
    });

    const methodHtml = Object.entries(byMethod)
      .map(([k, v]) => `<div class="stat-box"><span>${escapeHtml(k)}</span><b>${v.toLocaleString()}원</b></div>`)
      .join("");
    const staffTxt = Object.entries(byStaff)
      .map(([k, v]) => `${escapeHtml(k)} <b>${v}건</b>`)
      .join(" · ") || "이번 달 기록 없음";

    sBox.innerHTML = `
      <h3 style="margin-bottom:12px;">📊 일 · 월 매출 정산판 (${ym} 기준)</h3>
      <div class="stat-row">
        <div class="stat-box"><span>오늘 매출 (${today})</span><b>${todayTotal.toLocaleString()}원</b></div>
        <div class="stat-box"><span>이번 달 총매출</span><b>${monthTotal.toLocaleString()}원</b></div>
        <div class="stat-box"><span>전체 누적 매출</span><b>${allTotal.toLocaleString()}원</b></div>
      </div>
      <div class="grid-2" style="margin-bottom:10px;">
        ${methodHtml}
      </div>
      <div style="font-size:13px; color:var(--muted);">이번 달 원장님별 시술 건수: ${staffTxt}</div>
    `;

    const fHtml = followups
      .map(
        (f) => `
      <div class="visit-row">
        <div><b>${escapeHtml(f.name)}</b> (${escapeHtml(f.phone)}) <span class="badge b-no" style="margin-left:6px;">${escapeHtml(f.reason)}</span></div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="btn btn-sm btn-outline" onclick="copyFollowupMsg('${escapeHtml(f.name)}')">멘트 복사</button>
          <button type="button" class="btn btn-sm" onclick="jumpToCustomer(${f.id})">차트</button>
        </div>
      </div>`
      )
      .join("");

    fBox.innerHTML = `
      <h3 style="margin-bottom:10px;">🔔 연락할 손님 (재방문 · 잔여 1회 알림)</h3>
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
    renderTodayGuests();
    renderCalendar();
    renderPortfolioView();
    renderChartView();
    renderSalesAndFollowup();
    setDiagramMode("dot");
  }
})();
