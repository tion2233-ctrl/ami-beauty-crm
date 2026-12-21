// 아미뷰티 프로급 클라우드 CRM 핵심 로직
(function () {
  const STORE_KEY = "ami_cloud_crm_v1";
  let state = loadState();
  let weekOffset = 0;
  let selectedCustId = null;
  let activeMenuCat = window.AMI_MENU_CATEGORIES[0].key;
  let selectedMenuItem = window.AMI_MENU_CATEGORIES[0].items[1]; // 기본: 티리온X 10만줄
  let selectedSessionType = "p3"; // 1회/3회/5회
  let guestMode = false;

  function todayISO(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.warn("저장된 CRM 데이터 파싱 실패로 기본 상태로 복구합니다:", e);
      localStorage.removeItem(STORE_KEY);
    }
    // 초기 예시 데이터 (사장님 실제 캘린더 형식 반영)
    return {
      pin: "7972",
      bookings: [
        { id: 1, date: todayISO(0), hour: 12, name: "원정미", title: "뷰파", staff: "조서윤 대표원장", status: "예약" },
        { id: 2, date: todayISO(0), hour: 14, name: "김나영", title: "뷰티파티", staff: "강다영 부원장", status: "예약" },
        { id: 3, date: todayISO(1), hour: 11, name: "박유진", title: "이중턱 내돈내산", staff: "조서윤 대표원장", status: "예약" },
        { id: 4, date: todayISO(1), hour: 18, name: "이민지", title: "팔2회차 40만줄", staff: "조서윤 대표원장", status: "예약" }
      ],
      customers: [
        {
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
          diagrams: {},
          signature: "",
          packages: [
            { id: 1, name: "티리온 ONDA 바디 40만줄", total: 3, used: 2, amount: 1584000, method: "카드(NPC-1000)", date: todayISO(-14) }
          ],
          ba_cards: []
        }
      ]
    };
  }

  function saveState() {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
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
    } else {
      alert("비밀번호가 올바르지 않습니다. (초기 비밀번호: 7972)");
    }
  };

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
    if (name === "calendar") renderCalendar();
    if (name === "chart") renderChartView();
    if (name === "ba") renderBACustSelect();
  };

  // ================= 주간 예약 캘린더 =================
  function getWeekDates(offset) {
    const now = new Date();
    const day = now.getDay(); // 0=일
    const diffToMon = (day === 0 ? -6 : 1 - day) + offset * 7;
    const mon = new Date(now);
    mon.setDate(now.getDate() + diffToMon);
    const list = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      list.push({
        iso: d.toISOString().slice(0, 10),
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
    document.getElementById("weekRangeLabel").textContent = `${days[0].iso} ~ ${days[5].iso} (월~토 영업)`;

    let html = `<thead><tr><th style="width:68px;">시간</th>`;
    days.forEach((d) => {
      html += `<th class="${d.iso === today ? "today" : ""}">${d.label}</th>`;
    });
    html += `</tr></thead><tbody>`;

    for (let h = 10; h <= 20; h++) {
      const hLabel = h < 12 ? `오전 ${h}시` : h === 12 ? "정오" : `오후 ${h - 12}시`;
      html += `<tr><td class="time-col">${hLabel}</td>`;
      days.forEach((d) => {
        const evts = state.bookings.filter((b) => b.date === d.iso && Number(b.hour) === h);
        const evtsHtml = evts
          .map(
            (e) => `
          <div class="cal-evt ${e.status === "완료" ? "done" : ""}" onclick="toggleBookingStatus(${e.id})">
            <b>${e.name} ${e.title}</b>
            <span>${e.staff.slice(0, 3)} · ${e.status}</span>
          </div>`
          )
          .join("");
        html += `<td onclick="if(event.target===this) openBookingModal('${d.iso}', ${h})">${evtsHtml}</td>`;
      });
      html += `</tr>`;
    }
    html += `</tbody>`;
    document.getElementById("calTable").innerHTML = html;
  }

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
      for (let h = 10; h <= 20; h++) {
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
  window.saveBooking = function () {
    const name = document.getElementById("bkName").value.trim();
    const title = document.getElementById("bkTitle").value.trim() || "맞춤 상담";
    const date = document.getElementById("bkDate").value;
    const hour = Number(document.getElementById("bkHour").value);
    const staff = document.getElementById("bkStaff").value;
    if (!name) {
      alert("고객명을 입력해 주세요.");
      return;
    }
    state.bookings.push({ id: Date.now(), date, hour, name, title, staff, status: "예약" });
    saveState();
    closeBookingModal();
    renderCalendar();
  };

  window.exportICS = function () {
    let ics = "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//AMI BEAUTY//CRM//KO\n";
    state.bookings.forEach((b) => {
      const ymd = b.date.replace(/-/g, "");
      const hh = String(b.hour).padStart(2, "0");
      const hhEnd = String(Number(b.hour) + 1).padStart(2, "0");
      ics += `BEGIN:VEVENT\nUID:ami-${b.id}@amibeauty\nDTSTART:${ymd}T${hh}0000\nDTEND:${ymd}T${hhEnd}0000\nSUMMARY:${b.name} ${b.title}\nDESCRIPTION:${b.staff}\nEND:VEVENT\n`;
    });
    ics += "END:VCALENDAR";
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "amibeauty_work_calendar.ics";
    a.click();
  };

  // ================= 페이스 + 전신 바디 터치 도안 =================
  let currentDiag = "face";
  let diagMode = "dot";
  const diagData = { face: null, bodyFront: null, bodyBack: null };
  const diagCanvas = document.getElementById("diagramCanvas");
  const dCtx = diagCanvas.getContext("2d");
  let diagDrawing = false;

  window.switchDiagram = function (key) {
    diagData[currentDiag] = diagCanvas.toDataURL("image/png");
    currentDiag = key;
    document.querySelectorAll(".d-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-diag") === key));
    ["face", "bodyFront", "bodyBack"].forEach((k) => {
      document.getElementById("svg-" + k).style.display = k === key ? "block" : "none";
    });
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
    if (diagMode === "dot") {
      dCtx.fillStyle = "rgba(210, 48, 68, 0.85)";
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

  document.getElementById("consentForm").addEventListener("submit", function (e) {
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
      cust = {
        id: Date.now(),
        name,
        phone,
        packages: [],
        ba_cards: [],
        memo: ""
      };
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
    cust.diagrams = { ...diagData };
    cust.signature = sigCanvas.toDataURL("image/png");
    selectedCustId = cust.id;
    saveState();
    alert("동의서 저장 및 고객 자동 등록이 완료되었습니다!");
    if (!guestMode) {
      switchView("chart");
    }
  });

  // ================= 고객 차트 & 아미뷰티 메뉴판 원클릭 =================
  function renderChartView() {
    renderCustomerList();
    if (!selectedCustId && state.customers.length) selectedCustId = state.customers[0].id;
    renderCustomerDetail();
  }

  window.renderCustomerList = function () {
    const q = (document.getElementById("custSearch").value || "").trim();
    const filtered = state.customers.filter((c) => !q || c.name.includes(q) || c.phone.includes(q));
    document.getElementById("custList").innerHTML = filtered
      .map((c) => {
        const rem = (c.packages || []).reduce((acc, p) => acc + (p.total - p.used), 0);
        return `
        <div class="cust-item ${c.id === selectedCustId ? "active" : ""}" onclick="selectCust(${c.id})">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <b>${c.name}</b>
            <span class="badge ${c.photo_consent ? "b-ok" : "b-no"}">사진동의 ${c.photo_consent ? "O" : "X"}</span>
          </div>
          <div style="font-size:12px; color:var(--muted); margin-top:4px;">${c.phone} · 잔여 ${rem}회</div>
        </div>`;
      })
      .join("");
  };

  window.selectCust = function (id) {
    selectedCustId = id;
    renderCustomerList();
    renderCustomerDetail();
  };

  function renderCustomerDetail() {
    const c = state.customers.find((x) => x.id === selectedCustId);
    if (!c) return;

    const catsHtml = window.AMI_MENU_CATEGORIES.map(
      (cat) => `<button class="m-cat-btn ${cat.key === activeMenuCat ? "active" : ""}" onclick="setMenuCat('${cat.key}')">${cat.label}</button>`
    ).join("");
    const curCat = window.AMI_MENU_CATEGORIES.find((cat) => cat.key === activeMenuCat) || window.AMI_MENU_CATEGORIES[0];
    const itemsHtml = curCat.items
      .map(
        (it) => `
      <button class="m-item-btn ${selectedMenuItem && selectedMenuItem.id === it.id ? "selected" : ""}" onclick="pickMenuItem('${it.id}')">
        <b>${it.name}</b>
        <span>1회 ${it.p1 ? it.p1.toLocaleString() + "원" : "상담"} · ${it.note}</span>
      </button>`
      )
      .join("");

    const sesMap = { p1: 1, p3: 3, p5: 5 };
    const autoPrice = selectedMenuItem ? selectedMenuItem[selectedSessionType] || 0 : 0;

    const pkgRows = (c.packages || [])
      .map(
        (p) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border:1px solid var(--line); border-radius:8px; margin-bottom:8px; font-size:13px;">
        <div><b>${p.name}</b> (${p.method} · ${Number(p.amount).toLocaleString()}원)<br /><span style="font-size:11px; color:var(--muted);">${p.date}</span></div>
        <div style="display:flex; gap:8px; align-items:center;">
          <b>${p.used} / ${p.total}회</b>
          <button class="btn btn-sm" onclick="deductSession(${c.id}, ${p.id})" ${p.used >= p.total ? "disabled style='opacity:0.4'" : ""}>1회 차감</button>
        </div>
      </div>`
      )
      .join("");

    const diagImgs = ["face", "bodyFront", "bodyBack"]
      .filter((k) => c.diagrams && c.diagrams[k])
      .map((k) => `<img src="${c.diagrams[k]}" style="width:120px; border:1px solid var(--line); border-radius:8px; background:#fff;" />`)
      .join("");

    const baHtml = (c.ba_cards || [])
      .map((b) => `<div style="margin-bottom:10px;"><img src="${b.url}" style="width:100%; border-radius:8px;" /><div style="font-size:12px; color:var(--muted);">${b.prog} (${b.date})</div></div>`)
      .join("");

    document.getElementById("custDetail").innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; padding-bottom:12px; border-bottom:1px solid var(--line); margin-bottom:16px;">
        <div>
          <h3 style="font-size:20px;">${c.name} <span style="font-size:13px; color:var(--muted); font-weight:400;">(${c.phone})</span></h3>
          <div style="font-size:12px; color:var(--muted);">피부고민: ${(c.skin_concern || []).join(", ") || "-"} · 바디고민: ${(c.body_concern || []).join(", ") || "-"}</div>
        </div>
        <span class="badge ${c.photo_consent ? "b-ok" : "b-no"}">홍보 사진동의: ${c.photo_consent ? "예" : "아니오"}</span>
      </div>

      ${diagImgs || c.signature ? `<div style="margin-bottom:18px;"><b style="font-size:13px;">표시 도안 &amp; 전자 서명</b><div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:8px;">${diagImgs}${c.signature ? `<img src="${c.signature}" style="height:80px; border:1px solid var(--line); border-radius:8px; background:#fff;" />` : ""}</div></div>` : ""}

      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:6px;">원장님 메모</b>
        <div style="display:flex; gap:8px;">
          <input type="text" id="memoField" value="${c.memo || ""}" placeholder="특이사항·줄수·반응 기록" />
          <button class="btn" onclick="saveCustMemo(${c.id})">저장</button>
        </div>
      </div>

      <div style="background:#faf8f5; border:1px solid var(--line); border-radius:12px; padding:14px; margin-bottom:18px;">
        <b style="font-size:14px; display:block; margin-bottom:10px;">아미뷰티 메뉴판 원클릭 결제 · 횟수 등록</b>
        <div class="menu-cats">${catsHtml}</div>
        <div class="menu-items-grid">${itemsHtml}</div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <select id="sesTypeSel" onchange="changeSessionType(this.value)" style="width:auto;">
            <option value="p1" ${selectedSessionType === "p1" ? "selected" : ""}>1회</option>
            <option value="p3" ${selectedSessionType === "p3" ? "selected" : ""}>3회 (20%↓)</option>
            <option value="p5" ${selectedSessionType === "p5" ? "selected" : ""}>5회 (30%↓)</option>
          </select>
          <input type="number" id="payAmountInput" value="${autoPrice}" style="width:140px;" />
          <select id="payMethodSel" style="width:auto;">
            <option value="카드(NPC-1000)">카드(NPC-1000)</option>
            <option value="네이버페이">네이버페이</option>
            <option value="계좌이체">계좌이체</option>
            <option value="현금">현금</option>
          </select>
          <button class="btn" onclick="registerMenuPay(${c.id}, ${sesMap[selectedSessionType]})">원클릭 결제 등록</button>
        </div>
      </div>

      <div style="margin-bottom:18px;">
        <b style="font-size:13px; display:block; margin-bottom:8px;">보유 패키지 · 잔여 횟수</b>
        ${pkgRows || '<div style="font-size:12px; color:var(--muted);">결제 내역 없음</div>'}
      </div>

      <div>
        <b style="font-size:13px; display:block; margin-bottom:8px;">전후 비교사진 (${(c.ba_cards || []).length}장)</b>
        ${baHtml || '<div style="font-size:12px; color:var(--muted);">생성된 비교사진 없음</div>'}
      </div>
    `;
  }

  window.setMenuCat = function (key) {
    activeMenuCat = key;
    const cat = window.AMI_MENU_CATEGORIES.find((c) => c.key === key);
    if (cat && cat.items.length) selectedMenuItem = cat.items[0];
    renderCustomerDetail();
  };
  window.pickMenuItem = function (id) {
    const cat = window.AMI_MENU_CATEGORIES.find((c) => c.key === activeMenuCat);
    selectedMenuItem = cat.items.find((i) => i.id === id) || selectedMenuItem;
    renderCustomerDetail();
  };
  window.changeSessionType = function (val) {
    selectedSessionType = val;
    renderCustomerDetail();
  };
  window.saveCustMemo = function (cid) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c) return;
    c.memo = document.getElementById("memoField").value;
    saveState();
    alert("메모가 저장되었습니다.");
  };
  window.registerMenuPay = function (cid, totalSes) {
    const c = state.customers.find((x) => x.id === cid);
    if (!c || !selectedMenuItem) return;
    const amount = Number(document.getElementById("payAmountInput").value || 0);
    const method = document.getElementById("payMethodSel").value;
    c.packages = c.packages || [];
    c.packages.unshift({ id: Date.now(), name: selectedMenuItem.name, total: totalSes, used: 0, amount, method, date: todayISO(0) });
    saveState();
    renderCustomerList();
    renderCustomerDetail();
  };
  window.deductSession = function (cid, pid) {
    const c = state.customers.find((x) => x.id === cid);
    const p = (c.packages || []).find((x) => x.id === pid);
    if (p && p.used < p.total) {
      p.used += 1;
      saveState();
      renderCustomerList();
      renderCustomerDetail();
    }
  };

  // ================= 전후 비교사진 합성기 (브라우저 Canvas 1600x900) =================
  function renderBACustSelect() {
    document.getElementById("baCustSelect").innerHTML = state.customers
      .map((c) => `<option value="${c.id}">${c.name} (${c.phone})</option>`)
      .join("");
  }

  function loadImgFile(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }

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

  window.generateBA = async function () {
    const cid = Number(document.getElementById("baCustSelect").value);
    const prog = document.getElementById("baProgInput").value.trim() || "아미뷰티 맞춤 케어";
    const bf = document.getElementById("baBefore").files[0];
    const af = document.getElementById("baAfter").files[0];
    if (!cid || !bf || !af) {
      alert("고객과 시술 전/후 사진 2장을 선택해 주세요.");
      return;
    }
    const cust = state.customers.find((x) => x.id === cid);
    const [bImg, aImg] = await Promise.all([loadImgFile(bf), loadImgFile(af)]);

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
    ctx.fillText(`${cust.name} 님 케어 기록  ·  아미뷰티센터 (053-475-7972)`, 48, 862);

    const dataUrl = cv.toDataURL("image/jpeg", 0.9);
    cust.ba_cards = cust.ba_cards || [];
    cust.ba_cards.unshift({ prog, url: dataUrl, date: todayISO(0) });
    saveState();

    document.getElementById("baResultBox").innerHTML = `
      <img src="${dataUrl}" style="width:100%; border-radius:8px; margin-bottom:12px;" />
      <a class="btn" href="${dataUrl}" download="amibeauty_${cust.name}_before_after.jpg">이미지 저장하기</a>`;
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
      state = JSON.parse(r.result);
      saveState();
      renderAll();
      alert("복원이 완료되었습니다.");
    };
    r.readAsText(f);
  };

  function renderAll() {
    renderCalendar();
    renderChartView();
    renderBACustSelect();
    setDiagramMode("dot");
  }
})();
