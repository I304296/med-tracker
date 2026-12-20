// ═══════════════════════════════════════════════════════════════
// MedTracker — app.js
// Sections: Config → Storage → Schedule → UI → Notifications → Firebase → Auth → Boot
// ═══════════════════════════════════════════════════════════════

// ── 1. CONFIG ────────────────────────────────────────────────
const DEFAULT_MEDS = [
  { id:'tylenol',   name:'acetaMINophen',  brand:'Tylenol',   dosage:'325 mg',  quantity:'2 tablets', form:'tablet',  intervalHours:8, maxDailyDoses:3, indication:'mild pain',    color:'#58A6FF', firstDoseTime:'07:00', doseTimes:['07:00','15:00','23:00'] },
  { id:'ibuprofen', name:'ibuprofen',      brand:'Ibuprofen', dosage:'600 mg',  quantity:'1 tablet',  form:'tablet',  intervalHours:6, maxDailyDoses:3, indication:'mild pain',    color:'#F97316', firstDoseTime:'10:00', doseTimes:['10:00','16:00','22:00'] },
  { id:'colace',    name:'docusate sodium',brand:'Colace',    dosage:'100 mg',  quantity:'1 capsule', form:'capsule', intervalHours:8, maxDailyDoses:3, indication:'constipation', color:'#3FB950', firstDoseTime:'10:00', doseTimes:['10:00','16:00','22:00'] }
];

const NOTIF_COOLDOWN_MS = 20 * 60 * 1000;
const NOTIF_ADVANCE_MIN = 15;

// ── 2. STORAGE ───────────────────────────────────────────────
const Storage = {
  SCHEDULE_VERSION: '2026-12-20-v3',
  DB_VERSION:       '2026-12-20-v3',
  uid: null, // set after auth

  _key(base) { return this.uid ? `${base}_${this.uid}` : base; },

  getMeds() {
    try {
      const stored = JSON.parse(localStorage.getItem(this._key('meds')));
      if (!stored || localStorage.getItem(this._key('scheduleVersion')) !== this.SCHEDULE_VERSION) {
        this.saveMeds(DEFAULT_MEDS);
        localStorage.setItem(this._key('scheduleVersion'), this.SCHEDULE_VERSION);
        return DEFAULT_MEDS;
      }
      return stored;
    }
    catch { return DEFAULT_MEDS; }
  },
  saveMeds(meds) { localStorage.setItem(this._key('meds'), JSON.stringify(meds)); },

  getHistory() {
    try { return JSON.parse(localStorage.getItem(this._key('doseHistory'))) || []; }
    catch { return []; }
  },
  saveHistory(h) { localStorage.setItem(this._key('doseHistory'), JSON.stringify(h)); },

  addDose(record) {
    const h = this.getHistory();
    h.push(record);
    this.saveHistory(h);
  },

  migrateHistory() {
    if (localStorage.getItem(this._key('dbVersion')) === this.DB_VERSION) return;
    try {
      const history = this.getHistory();
      const fixed = history.map(r => {
        const t = new Date(r.takenAt || r.scheduledTime);
        const localDate = `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
        return { ...r, date: localDate };
      });
      this.saveHistory(fixed);
    } catch {}
    localStorage.setItem(this._key('dbVersion'), this.DB_VERSION);
  },

  getLastSync() { return localStorage.getItem(this._key('lastSync')) || null; },
  setLastSync(ts) { localStorage.setItem(this._key('lastSync'), ts); },

  getNotifLog() {
    try { return JSON.parse(localStorage.getItem(this._key('notifLog'))) || {}; }
    catch { return {}; }
  },
  saveNotifLog(log) { localStorage.setItem(this._key('notifLog'), JSON.stringify(log)); },

  clearForUser() {
    if (!this.uid) return;
    const keySuffixes = ['meds','doseHistory','scheduleVersion','dbVersion','lastSync','notifLog','fcmToken'];
    keySuffixes.forEach(k => localStorage.removeItem(`${k}_${this.uid}`));
  }
};

// ── 3. SCHEDULE ──────────────────────────────────────────────
const Schedule = {
  timeToDate(hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d;
  },

  getDoseSlots(med) {
    const slots = [];
    const history  = Storage.getHistory();
    const todayStr = this.todayStr();
    const now      = new Date();

    const times = med.doseTimes ||
      Array.from({ length: med.maxDailyDoses }, (_, i) => {
        const d = this.timeToDate(med.firstDoseTime);
        d.setMinutes(d.getMinutes() + i * med.intervalHours * 60);
        return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
      });

    times.forEach((hhmm, i) => {
      const [h, m] = hhmm.split(':').map(Number);
      const scheduled = new Date();
      scheduled.setHours(h, m, 0, 0);

      let windowEnd;
      if (i + 1 < times.length) {
        const [nh, nm] = times[i + 1].split(':').map(Number);
        windowEnd = new Date();
        windowEnd.setHours(nh, nm, 0, 0);
      } else {
        windowEnd = new Date();
        windowEnd.setHours(23, 59, 59, 999);
      }

      const taken = history.find(r =>
        r.medId      === med.id &&
        r.date       === todayStr &&
        r.doseNumber === i + 1
      );

      let status;
      if (taken && taken.skipped) {
        status = 'skipped';
      } else if (taken) {
        status = 'taken';
      } else if (now >= scheduled && now < windowEnd) {
        status = 'due';
      } else if (now >= windowEnd) {
        status = 'overdue';
      } else {
        status = 'upcoming';
      }

      slots.push({
        med,
        doseNumber:    i + 1,
        scheduledTime: scheduled,
        nextDoseTime:  windowEnd,
        status,
        takenAt:       taken ? taken.takenAt : null,
        isNextDay:     false
      });
    });

    return slots;
  },

  todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  },

  getAllSlots() {
    const meds = Storage.getMeds();
    return meds.flatMap(m => this.getDoseSlots(m))
               .sort((a, b) => a.scheduledTime - b.scheduledTime);
  },

  getNextDue() {
    const now = new Date();
    return this.getAllSlots()
      .filter(s => s.status !== 'taken' && s.status !== 'skipped' && s.status !== 'overdue')
      .find(s => s.scheduledTime >= now || s.status === 'due');
  },

  formatTime(date) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  },

  formatCountdown(ms) {
    if (ms <= 0) return 'Now';
    const totalMin = Math.floor(ms / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }
};

// ── 4. UI ────────────────────────────────────────────────────
const UI = {
  currentTab: 'home',
  editingMedId: null,

  init() {
    this.bindNav();
    this.renderAll();
    this.startClock();
    this.showTab('home');
    this.checkSyncBanner();
    this.bindSignOut();
  },

  bindNav() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => this.showTab(btn.dataset.tab));
    });
  },

  bindSignOut() {
    const btn = document.getElementById('signout-btn');
    if (btn) {
      btn.addEventListener('click', () => {
        if (!confirm('Sign out?')) return;
        Auth.signOut();
      });
    }
  },

  showTab(tab) {
    this.currentTab = tab;
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`panel-${tab}`).classList.add('active');
    document.querySelector(`.nav-btn[data-tab="${tab}"]`).classList.add('active');
    this.renderTab(tab);
  },

  renderTab(tab) {
    if (tab === 'home')    this.renderHome();
    if (tab === 'history') this.renderHistory();
    if (tab === 'meds')    this.renderMeds();
  },

  renderAll() {
    this.renderTab(this.currentTab);
  },

  setPatientName(name, dob, sex) {
    const sub = document.getElementById('patient-subtitle');
    if (sub) {
      sub.textContent = name || '';
      sub.style.display = name ? 'block' : 'none';
    }
    // Populate the patient info display in Meds tab
    const info = document.getElementById('patient-info-display');
    if (info && name) {
      let parts = [`👤 ${name}`];
      if (dob) parts.push(dob);
      if (sex) parts.push(sex);
      info.textContent = parts.join(' · ');
    }
  },

  // ── HOME ──────────────────────────────────────────────────
  renderHome() {
    this.renderCountdown();
    const container = document.getElementById('schedule-list');
    const slots = Schedule.getAllSlots();
    if (!slots.length) {
      container.innerHTML = '<p class="empty">No medications scheduled.</p>';
      return;
    }

    const byMed = {};
    slots.forEach(s => {
      if (!byMed[s.med.id]) byMed[s.med.id] = [];
      byMed[s.med.id].push(s);
    });

    container.innerHTML = Object.values(byMed).map(medSlots => {
      const med = medSlots[0].med;
      return `
        <div class="med-group" id="group-${med.id}">
          <div class="med-group-header" style="border-left:3px solid ${med.color}">
            <span class="med-name">${med.name}</span>
            <span class="med-brand">${med.brand}</span>
            <span class="med-meta">${med.dosage} · ${med.quantity}</span>
          </div>
          ${medSlots.map(s => this.renderSlot(s)).join('')}
        </div>`;
    }).join('');

    container.querySelectorAll('.confirm-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const { medId, doseNum, scheduled } = btn.dataset;
        this.showConfirmModal(medId, parseInt(doseNum), scheduled);
      });
    });

    container.querySelectorAll('.skip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const { medId, doseNum, scheduled } = btn.dataset;
        const med = Storage.getMeds().find(m => m.id === medId);
        if (!med) return;
        this.recordDose(med, parseInt(doseNum), new Date(scheduled), null, true);
      });
    });
  },

  renderSlot(s) {
    const timeStr = Schedule.formatTime(s.scheduledTime);
    const statusMap = {
      taken:    { label: '✓ Taken',    cls: 'badge-taken' },
      skipped:  { label: '— Skipped',  cls: 'badge-skipped' },
      due:      { label: '🔔 Due Now', cls: 'badge-due' },
      upcoming: { label: '🕐 Upcoming', cls: 'badge-upcoming' },
      overdue:  { label: '⚠ Overdue',  cls: 'badge-overdue' },
      nextday:  { label: 'Next Day',   cls: 'badge-nextday' }
    };
    const { label, cls } = statusMap[s.status];
    const isDue = s.status === 'due' || s.status === 'overdue';

    const takenLine = s.takenAt
      ? `<div class="taken-time">Taken at ${new Date(s.takenAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</div>`
      : s.status === 'skipped'
      ? `<div class="taken-time skipped-time">Skipped</div>`
      : '';

    const actionBtns = isDue
      ? `<div class="slot-actions">
           <button class="confirm-btn" data-med-id="${s.med.id}" data-dose-num="${s.doseNumber}" data-scheduled="${s.scheduledTime.toISOString()}">
             ✓ Taken
           </button>
           <button class="skip-btn" data-med-id="${s.med.id}" data-dose-num="${s.doseNumber}" data-scheduled="${s.scheduledTime.toISOString()}">
             — Skipped
           </button>
         </div>`
      : '';

    return `
      <div class="dose-slot ${isDue ? 'slot-due' : ''} ${s.status === 'taken' ? 'slot-taken' : ''} ${s.status === 'skipped' ? 'slot-skipped' : ''} ${s.isNextDay ? 'slot-nextday' : ''}"
           id="slot-${s.med.id}-${s.doseNumber}">
        <div class="slot-row">
          <span class="slot-time">${timeStr}</span>
          <span class="slot-dose">Dose ${s.doseNumber}</span>
          <span class="badge ${cls}">${label}</span>
        </div>
        ${takenLine}
        ${actionBtns}
      </div>`;
  },

  renderCountdown() {
    const el = document.getElementById('countdown');
    const todayLabel = Schedule.todayStr();
    const now = new Date();
    const next = Schedule.getNextDue();

    if (!next) {
      el.innerHTML = `All doses complete for today ✓ <small style="color:var(--muted);font-size:0.72rem;display:block;margin-top:4px">${todayLabel}</small>`;
      return;
    }

    const ms = next.scheduledTime - now;

    if (next.status === 'due' || ms <= 0) {
      el.innerHTML = `<span class="cd-label">Due now:</span> <strong>${next.med.brand}</strong> ${next.med.dosage}<small style="color:var(--muted);font-size:0.72rem;display:block;margin-top:4px">${todayLabel}</small>`;
    } else {
      el.innerHTML = `<span class="cd-label">Next dose in</span> <strong>${Schedule.formatCountdown(ms)}</strong> — ${next.med.brand} ${next.med.dosage}<small style="color:var(--muted);font-size:0.72rem;display:block;margin-top:4px">${todayLabel}</small>`;
    }
  },

  startClock() {
    const update = () => {
      const now = new Date();
      const el = document.getElementById('live-clock');
      if (el) el.textContent = now.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
      const de = document.getElementById('live-date');
      if (de) de.textContent = now.toLocaleDateString([], {weekday:'long',month:'long',day:'numeric'});
    };
    update();
    setInterval(() => { update(); this.renderCountdown(); }, 1000);
  },

  // ── CONFIRM MODAL ─────────────────────────────────────────
  showConfirmModal(medId, doseNum, scheduledISO) {
    const med = Storage.getMeds().find(m => m.id === medId);
    if (!med) return;
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const defaultTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal">
        <div class="modal-med-color" style="background:${med.color}"></div>
        <h3>Confirm Medication</h3>
        <div class="modal-detail">
          <div class="modal-name">${med.name}</div>
          <div class="modal-brand">${med.brand}</div>
          <div class="modal-dose">${med.dosage} · ${med.quantity}</div>
        </div>
        <div class="modal-time-edit">
          <label for="modal-time-input">Time taken</label>
          <input type="time" id="modal-time-input" value="${defaultTime}" />
          <div class="modal-time-hint">Pre-filled with current time — edit if needed</div>
        </div>
        <div class="modal-actions">
          <button class="btn-cancel" id="modal-cancel">Cancel</button>
          <button class="btn-confirm" id="modal-confirm">✓ Confirm Taken</button>
        </div>
      </div>`;

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('visible'));

    overlay.querySelector('#modal-cancel').addEventListener('click', () => {
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 250);
    });

    overlay.querySelector('#modal-confirm').addEventListener('click', () => {
      const timeVal = overlay.querySelector('#modal-time-input').value;
      let takenAt;
      if (timeVal) {
        const [h, m] = timeVal.split(':').map(Number);
        takenAt = new Date();
        takenAt.setHours(h, m, 0, 0);
      } else {
        takenAt = new Date();
      }
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 250);
      this.recordDose(med, doseNum, new Date(scheduledISO), takenAt);
    });

    overlay.addEventListener('click', e => {
      if (e.target === overlay) overlay.querySelector('#modal-cancel').click();
    });
  },

  recordDose(med, doseNum, scheduledTime, takenAt, skipped = false) {
    const record = {
      id:            `${med.id}-${Schedule.todayStr()}-${doseNum}-${Date.now()}`,
      medId:         med.id,
      medName:       med.name,
      medBrand:      med.brand,
      dosage:        med.dosage,
      quantity:      med.quantity,
      doseNumber:    doseNum,
      scheduledTime: scheduledTime.toISOString(),
      takenAt:       takenAt ? takenAt.toISOString() : null,
      skipped:       skipped,
      date:          Schedule.todayStr()
    };

    Storage.addDose(record);
    this.flashCard(med.id, doseNum);
    this.renderAll();
    if (skipped) {
      this.showToast(`— ${med.brand} dose ${doseNum} skipped`);
    } else {
      this.showToast(`✓ ${med.brand} recorded at ${takenAt.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}`);
    }
    Firebase.pushDose(record);
  },

  flashCard(medId, doseNum) {
    const el = document.getElementById(`slot-${medId}-${doseNum}`);
    if (!el) return;
    el.classList.add('flash-green');
    setTimeout(() => el.classList.remove('flash-green'), 1000);
  },

  showToast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('visible'));
    setTimeout(() => {
      t.classList.remove('visible');
      setTimeout(() => t.remove(), 300);
    }, 3000);
  },

  // ── HISTORY ──────────────────────────────────────────────
  renderHistory() {
    const container = document.getElementById('history-list');
    const filter    = document.getElementById('history-filter');
    const lastSync  = Storage.getLastSync();
    document.getElementById('last-sync').textContent = lastSync
      ? `Last sync: ${new Date(lastSync).toLocaleString()}`
      : 'Never synced';

    const meds = Storage.getMeds();
    if (filter) {
      const current = filter.value;
      filter.innerHTML = '<option value="">All medications</option>' +
        meds.map(m => `<option value="${m.id}" ${m.id===current?'selected':''}>${m.brand}</option>`).join('');
      if (!filter._bound) {
        filter.addEventListener('change', () => this.renderHistory());
        filter._bound = true;
      }
    }

    let history = [...Storage.getHistory()].sort((a,b) => new Date(b.takenAt) - new Date(a.takenAt));
    if (filter && filter.value) history = history.filter(r => r.medId === filter.value);

    if (!history.length) {
      container.innerHTML = '<p class="empty">No doses recorded yet.</p>';
      return;
    }

    const byDate = {};
    history.forEach(r => {
      const d = r.date || (() => { const t = new Date(r.takenAt); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; })();
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(r);
    });

    container.innerHTML = Object.entries(byDate).map(([date, records]) => {
      const label = date === Schedule.todayStr() ? 'Today' :
                    date === (() => { const y = new Date(); y.setDate(y.getDate()-1); return `${y.getFullYear()}-${String(y.getMonth()+1).padStart(2,'0')}-${String(y.getDate()).padStart(2,'0')}`; })() ? 'Yesterday' :
                    new Date(date + 'T12:00:00').toLocaleDateString([], {weekday:'long', month:'short', day:'numeric'});
      return `
        <div class="history-group">
          <div class="history-date">${label}</div>
          ${records.map(r => {
            const sched = new Date(r.scheduledTime);
            const med   = meds.find(m => m.id === r.medId);
            const color = med ? med.color : '#8B949E';
            const skippedColor = '#CBD5E0';
            if (r.skipped) {
              return `
                <div class="history-entry" style="border-left:3px solid ${skippedColor}; opacity:0.65;">
                  <div class="he-row">
                    <span class="he-name">${r.medBrand || r.medName}</span>
                    <span class="he-dosage">${r.dosage}</span>
                  </div>
                  <div class="he-row he-times">
                    <span>Scheduled: ${sched.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
                    <span class="he-diff" style="background:#F1F5F9;color:#94A3B8;">— Skipped</span>
                  </div>
                </div>`;
            }
            const taken   = new Date(r.takenAt);
            const diffMs  = taken - sched;
            const diffMin = Math.round(diffMs / 60000);
            const diffStr = diffMin === 0 ? 'on time'
              : diffMin > 0 ? `${diffMin} min late`
              : `${Math.abs(diffMin)} min early`;
            return `
              <div class="history-entry" style="border-left:3px solid ${color}">
                <div class="he-row">
                  <span class="he-name">${r.medBrand || r.medName}</span>
                  <span class="he-dosage">${r.dosage}</span>
                </div>
                <div class="he-row he-times">
                  <span>Scheduled: ${sched.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
                  <span>Taken: ${taken.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>
                  <span class="he-diff ${diffMin > 30 ? 'diff-late' : diffMin < -5 ? 'diff-early' : 'diff-ok'}">${diffStr}</span>
                </div>
              </div>`;
          }).join('')}
        </div>`;
    }).join('');
  },

  // ── MEDICATIONS TAB ───────────────────────────────────────
  renderMeds() {
    const meds = Storage.getMeds();
    const list = document.getElementById('med-list');
    list.innerHTML = meds.map(m => `
      <div class="med-card" style="border-left:3px solid ${m.color}">
        <div class="mc-top">
          <div>
            <span class="mc-name">${m.name}</span>
            <span class="mc-brand">${m.brand}</span>
          </div>
          <div class="mc-actions">
            <button class="icon-btn edit-btn" data-id="${m.id}" title="Edit">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="icon-btn delete-btn" data-id="${m.id}" title="Delete">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
            </button>
          </div>
        </div>
        <div class="mc-meta">
          <span>${m.dosage} · ${m.quantity}</span>
          <span>Every ${m.intervalHours}h · max ${m.maxDailyDoses}/day</span>
          <span>First dose: ${m.firstDoseTime}</span>
        </div>
        <div class="mc-indication">For: ${m.indication}</div>
      </div>`).join('');

    list.querySelectorAll('.edit-btn').forEach(btn =>
      btn.addEventListener('click', () => this.openMedForm(btn.dataset.id)));
    list.querySelectorAll('.delete-btn').forEach(btn =>
      btn.addEventListener('click', () => this.deleteMed(btn.dataset.id)));

    const addBtn = document.getElementById('add-med-btn');
    if (addBtn && !addBtn._bound) {
      addBtn.addEventListener('click', () => this.openMedForm(null));
      addBtn._bound = true;
    }
  },

  openMedForm(medId) {
    this.editingMedId = medId;
    const med = medId ? Storage.getMeds().find(m => m.id === medId) : null;
    const title = med ? 'Edit Medication' : 'Add Medication';

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal modal-form">
        <h3>${title}</h3>
        <form id="med-form">
          <label>Med Name<input name="name" value="${med?.name||''}" required placeholder="e.g. ibuprofen"/></label>
          <label>Brand Name<input name="brand" value="${med?.brand||''}" placeholder="e.g. Advil"/></label>
          <label>Dosage<input name="dosage" value="${med?.dosage||''}" required placeholder="e.g. 600 mg"/></label>
          <label>Quantity per dose<input name="quantity" value="${med?.quantity||''}" required placeholder="e.g. 1 tablet"/></label>
          <label>Form
            <select name="form">
              <option value="tablet"  ${med?.form==='tablet' ?'selected':''}>Tablet</option>
              <option value="capsule" ${med?.form==='capsule'?'selected':''}>Capsule</option>
              <option value="liquid"  ${med?.form==='liquid' ?'selected':''}>Liquid</option>
            </select>
          </label>
          <label>Interval (hours)<input name="intervalHours" type="number" min="1" max="24" value="${med?.intervalHours||8}" required/></label>
          <label>Max doses per day<input name="maxDailyDoses" type="number" min="1" max="12" value="${med?.maxDailyDoses||3}" required/></label>
          <label>Indication<input name="indication" value="${med?.indication||''}" placeholder="e.g. mild pain"/></label>
          <label>Accent colour<input name="color" type="color" value="${med?.color||'#58A6FF'}"/></label>
          <label>First dose time today<input name="firstDoseTime" type="time" value="${med?.firstDoseTime||'08:00'}" required/></label>
          <div class="form-actions">
            <button type="button" class="btn-cancel" id="form-cancel">Cancel</button>
            <button type="submit" class="btn-confirm">Save</button>
          </div>
        </form>
      </div>`;

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('visible'));

    overlay.querySelector('#form-cancel').addEventListener('click', () => {
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 250);
    });

    overlay.querySelector('#med-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const updated = {
        id:            med?.id || fd.get('name').toLowerCase().replace(/\s+/g,'-') + '-' + Date.now(),
        name:          fd.get('name'),
        brand:         fd.get('brand') || fd.get('name'),
        dosage:        fd.get('dosage'),
        quantity:      fd.get('quantity'),
        form:          fd.get('form'),
        intervalHours: parseFloat(fd.get('intervalHours')),
        maxDailyDoses: parseInt(fd.get('maxDailyDoses')),
        indication:    fd.get('indication'),
        color:         fd.get('color'),
        firstDoseTime: fd.get('firstDoseTime')
      };
      const meds = Storage.getMeds();
      const idx = meds.findIndex(m => m.id === updated.id);
      if (idx >= 0) meds[idx] = updated; else meds.push(updated);
      Storage.saveMeds(meds);
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 250);
      this.renderAll();
      this.showToast(`✓ ${updated.brand} saved`);
    });
  },

  deleteMed(medId) {
    const med = Storage.getMeds().find(m => m.id === medId);
    if (!med) return;
    if (!confirm(`Delete ${med.brand} from your medication list?`)) return;
    const meds = Storage.getMeds().filter(m => m.id !== medId);
    Storage.saveMeds(meds);
    this.renderAll();
    this.showToast(`${med.brand} removed`);
  },

  checkSyncBanner() {
    const banner = document.getElementById('sync-banner');
    if (!banner) return;
    banner.style.display = window.FIREBASE_ENABLED ? 'none' : 'flex';
  }
};

// ── 5. NOTIFICATIONS ─────────────────────────────────────────
const Notifs = {
  permission: 'default',

  async init() {
    if (!('Notification' in window)) return;
    this.permission = Notification.permission;
    this.updatePermissionBanner();
    if (this.permission === 'granted') {
      await this.registerSW();
      await this.registerFCM();
      setInterval(() => this.check(), 60000);
      this.check();
    }
  },

  async requestAndEnable() {
    if (!('Notification' in window)) return;
    const result = await Notification.requestPermission();
    this.permission = result;
    this.updatePermissionBanner();
    if (result === 'granted') {
      await this.registerSW();
      await this.registerFCM();
      setInterval(() => this.check(), 60000);
      this.check();
      UI.showToast('✓ Notifications enabled');
    } else {
      UI.showToast('⚠ Notifications blocked — enable in browser settings');
    }
  },

  updatePermissionBanner() {
    const el = document.getElementById('notif-banner');
    if (!el) return;
    if (this.permission === 'granted') {
      el.style.display = 'none';
    } else if (this.permission === 'denied') {
      el.style.display = 'flex';
      el.querySelector('#notif-banner-text').textContent = '🔕 Notifications blocked — enable in browser Settings then reload.';
      const btn = el.querySelector('#notif-allow-btn');
      if (btn) btn.style.display = 'none';
    } else {
      el.style.display = 'flex';
    }
  },

  async registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try {
      this.swReg = await navigator.serviceWorker.register('./sw.js');
    } catch(e) { console.warn('SW registration failed:', e); }
  },

  async registerFCM() {
    if (!window.FIREBASE_ENABLED) return;
    if (!window.FIREBASE_VAPID_KEY || window.FIREBASE_VAPID_KEY.includes('YOUR_')) return;
    try {
      const messaging = firebase.messaging();
      const token = await messaging.getToken({ vapidKey: window.FIREBASE_VAPID_KEY });
      if (token && Firebase.db && Firebase.currentUser) {
        const uid = Firebase.currentUser.uid;
        localStorage.setItem(Storage._key('fcmToken'), token);
        await Firebase.db.collection('users').doc(uid).collection('fcmTokens').doc('device').set({
          token,
          updatedAt: new Date().toISOString(),
          userAgent: navigator.userAgent
        });
        UI.showToast('✓ Push notifications enabled for this device');
      }
    } catch(e) { console.warn('FCM registration failed:', e); }
  },

  check() {
    if (this.permission !== 'granted') return;
    const slots = Schedule.getAllSlots();
    const now   = new Date();
    const log   = Storage.getNotifLog();

    slots.forEach(s => {
      if (s.status === 'taken' || s.isNextDay) return;

      const msUntil = s.scheduledTime - now;
      const advanceMs = NOTIF_ADVANCE_MIN * 60000;

      if (msUntil > 0 && msUntil <= advanceMs) {
        const key = `pre-${s.med.id}-${s.doseNumber}-${Schedule.todayStr()}`;
        if (!log[key] || now - new Date(log[key]) > NOTIF_COOLDOWN_MS) {
          this.send(
            `⏰ ${s.med.brand} in ${Math.ceil(msUntil/60000)} min`,
            `${s.med.dosage} · ${s.med.quantity} — for ${s.med.indication}`,
            key, log
          );
        }
      }

      if (s.status === 'due') {
        const key = `due-${s.med.id}-${s.doseNumber}-${Schedule.todayStr()}`;
        if (!log[key] || now - new Date(log[key]) > NOTIF_COOLDOWN_MS) {
          this.send(
            `🔔 Take ${s.med.brand} now`,
            `Dose ${s.doseNumber}: ${s.med.dosage} · ${s.med.quantity}`,
            key, log
          );
        }
      }

      if (s.status === 'overdue') {
        const key = `ovr-${s.med.id}-${s.doseNumber}-${Schedule.todayStr()}`;
        if (!log[key]) {
          this.send(
            `⚠ Missed: ${s.med.brand}`,
            `Dose ${s.doseNumber} was due at ${Schedule.formatTime(s.scheduledTime)}`,
            key, log
          );
        }
      }
    });

    Storage.saveNotifLog(log);
  },

  async send(title, body, key, log) {
    log[key] = new Date().toISOString();
    UI.showToast(`${title}`);
    try {
      const swReg = this.swReg || (await navigator.serviceWorker?.ready.catch(() => null));
      if (swReg) {
        swReg.showNotification(title, {
          body,
          icon: '',
          badge: '',
          tag: key,
          requireInteraction: true,
          vibrate: [300, 100, 300],
          data: { url: 'https://i304296.github.io/med-tracker/' }
        });
      } else {
        new Notification(title, { body, tag: key });
      }
    } catch(e) {
      try { new Notification(title, { body, tag: key }); } catch {}
    }
  }
};

// ── 6. FIREBASE SYNC ─────────────────────────────────────────
const Firebase = {
  db: null,
  currentUser: null,

  _userRef() {
    if (!this.db || !this.currentUser) return null;
    return this.db.collection('users').doc(this.currentUser.uid);
  },

  async getProfile() {
    const ref = this._userRef();
    if (!ref) return null;
    try {
      const doc = await ref.collection('profile').doc('data').get();
      return doc.exists ? doc.data() : null;
    } catch(e) { console.warn('getProfile failed:', e); return null; }
  },

  async saveProfile(profile) {
    const ref = this._userRef();
    if (!ref) return;
    try {
      await ref.collection('profile').doc('data').set(profile);
    } catch(e) { console.warn('saveProfile failed:', e); }
  },

  async push(record) {
    const ref = this._userRef();
    if (!ref) return;
    try {
      await ref.collection('doseHistory').doc(record.id).set(record);
      Storage.setLastSync(new Date().toISOString());
      UI.renderHistory();
    } catch(e) { console.warn('Firebase push failed:', e); }
  },

  pushDose(record) { this.push(record); },

  async pull() {
    const ref = this._userRef();
    if (!ref) return;
    try {
      const metaDoc = await ref.collection('meta').doc('history').get();
      const clearedAt = metaDoc.exists ? (metaDoc.data().clearedAt || null) : null;

      const snap = await ref.collection('doseHistory').get();
      const remote = snap.docs.map(d => d.data());
      const local  = Storage.getHistory();
      const localIds = new Set(local.map(r => r.id));
      let added = 0;
      remote.forEach(r => {
        if (!r.id || localIds.has(r.id)) return;
        if (clearedAt && r.takenAt && r.takenAt <= clearedAt) return;
        local.push(r);
        added++;
      });
      if (added > 0) Storage.saveHistory(local);
      Storage.setLastSync(new Date().toISOString());
      UI.renderHistory();
    } catch(e) { console.warn('Firebase pull failed:', e); }
  },

  async syncAll() {
    const ref = this._userRef();
    if (!ref) {
      UI.showToast('⚠ Firebase not configured');
      return;
    }
    UI.showToast('☁ Syncing…');
    const history = Storage.getHistory();
    for (const r of history) {
      try { await ref.collection('doseHistory').doc(r.id).set(r); }
      catch(e) { /* silent */ }
    }
    await this.pull();
    Storage.setLastSync(new Date().toISOString());
    UI.showToast('✓ Sync complete');
    UI.renderHistory();
  },

  async clearAll() {
    Storage.saveHistory([]);
    localStorage.removeItem(Storage._key('dbVersion'));
    UI.renderAll();

    const ref = this._userRef();
    if (!ref) {
      UI.showToast('History cleared (local only)');
      return;
    }

    try {
      UI.showToast('🗑 Clearing cloud history…');
      const clearedAt = new Date().toISOString();
      await ref.collection('meta').doc('history').set({ clearedAt });
      UI.showToast('🗑 Tombstone written, deleting records…');

      const snap = await ref.collection('doseHistory').get();
      UI.showToast(`🗑 Deleting ${snap.size} records…`);
      const deletes = snap.docs.map(doc => doc.ref.delete());
      await Promise.all(deletes);

      Storage.setLastSync(clearedAt);
      UI.showToast(`✓ Cleared ${snap.size} records from cloud`);
    } catch(e) {
      console.warn('Firebase clear failed:', e);
      UI.showToast(`⚠ Clear failed: ${e.message}`);
    }
  }
};

// ── 7. AUTH ──────────────────────────────────────────────────
const Auth = {
  showAuthScreen() {
    document.getElementById('app').style.display = 'none';
    document.getElementById('auth-screen').style.display = 'flex';
    document.getElementById('onboarding-screen').style.display = 'none';
    this.showPanel('signin');
  },

  showOnboarding() {
    document.getElementById('app').style.display = 'none';
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('onboarding-screen').style.display = 'flex';
  },

  hideAuthScreens() {
    document.getElementById('auth-screen').style.display = 'none';
    document.getElementById('onboarding-screen').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
  },

  showPanel(panel) {
    document.getElementById('signin-panel').style.display = panel === 'signin' ? 'block' : 'none';
    document.getElementById('signup-panel').style.display = panel === 'signup' ? 'block' : 'none';
    this.clearError();
  },

  showError(msg) {
    document.querySelectorAll('.auth-error').forEach(el => el.textContent = msg);
  },

  clearError() {
    document.querySelectorAll('.auth-error').forEach(el => el.textContent = '');
  },

  async signIn(email, password) {
    try {
      await firebase.auth().signInWithEmailAndPassword(email, password);
    } catch(e) {
      this.showError(this._friendlyError(e));
    }
  },

  async signUp(email, password, confirmPassword) {
    if (password !== confirmPassword) {
      this.showError('Passwords do not match');
      return;
    }
    if (password.length < 6) {
      this.showError('Password must be at least 6 characters');
      return;
    }
    try {
      await firebase.auth().createUserWithEmailAndPassword(email, password);
    } catch(e) {
      this.showError(this._friendlyError(e));
    }
  },

  signOut() {
    firebase.auth().signOut();
  },

  _friendlyError(e) {
    const map = {
      'auth/user-not-found': 'No account found with that email',
      'auth/wrong-password': 'Incorrect password',
      'auth/invalid-email': 'Invalid email address',
      'auth/email-already-in-use': 'An account already exists with that email',
      'auth/weak-password': 'Password must be at least 6 characters',
      'auth/too-many-requests': 'Too many attempts — try again later',
      'auth/invalid-credential': 'Invalid email or password'
    };
    return map[e.code] || e.message || 'Something went wrong';
  },

  bindAuthForms() {
    // Sign in form
    document.getElementById('signin-form').addEventListener('submit', async e => {
      e.preventDefault();
      const email    = document.getElementById('signin-email').value.trim();
      const password = document.getElementById('signin-password').value;
      const btn      = document.getElementById('signin-btn');
      btn.disabled = true; btn.textContent = 'Signing in…';
      await this.signIn(email, password);
      btn.disabled = false; btn.textContent = 'Sign In';
    });

    // Sign up form
    document.getElementById('signup-form').addEventListener('submit', async e => {
      e.preventDefault();
      const email    = document.getElementById('signup-email').value.trim();
      const password = document.getElementById('signup-password').value;
      const confirm  = document.getElementById('signup-confirm').value;
      const btn      = document.getElementById('signup-btn');
      btn.disabled = true; btn.textContent = 'Creating account…';
      await this.signUp(email, password, confirm);
      btn.disabled = false; btn.textContent = 'Create Account';
    });

    // Toggle links
    document.getElementById('goto-signup').addEventListener('click', e => {
      e.preventDefault(); this.showPanel('signup');
    });
    document.getElementById('goto-signin').addEventListener('click', e => {
      e.preventDefault(); this.showPanel('signin');
    });

    // Onboarding form
    document.getElementById('onboarding-form').addEventListener('submit', async e => {
      e.preventDefault();
      const name = document.getElementById('ob-name').value.trim();
      const dob  = document.getElementById('ob-dob').value;
      const sex  = document.getElementById('ob-sex').value;
      if (!name) { document.getElementById('ob-error').textContent = 'Please enter the patient name'; return; }
      const btn = document.getElementById('ob-btn');
      btn.disabled = true; btn.textContent = 'Saving…';
      const profile = { name, dob, sex, createdAt: new Date().toISOString() };
      await Firebase.saveProfile(profile);
      btn.disabled = false; btn.textContent = 'Save & Continue';
      // Boot app
      this.hideAuthScreens();
      UI.setPatientName(name, dob, sex);
      Storage.migrateHistory();
      await Firebase.pull();
      UI.init();
      Notifs.init();
    });
  }
};

// ── BOOT ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  if (!window.FIREBASE_ENABLED) {
    // Fallback: run without auth
    Storage.migrateHistory();
    UI.init();
    Notifs.init();
    return;
  }

  firebase.initializeApp(window.FIREBASE_CONFIG);
  Firebase.db = firebase.firestore();

  Auth.bindAuthForms();

  // Bind sync / clear / notif buttons
  const syncBtn = document.getElementById('sync-btn');
  if (syncBtn) syncBtn.addEventListener('click', () => Firebase.syncAll());

  const clearBtn = document.getElementById('clear-history-btn');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    if (!confirm('Clear all dose history from this device and cloud? This cannot be undone.')) return;
    Firebase.clearAll();
  });

  const notifBtn = document.getElementById('notif-allow-btn');
  if (notifBtn) notifBtn.addEventListener('click', () => Notifs.requestAndEnable());

  const fcmBanner = document.getElementById('fcm-banner');
  const fcmBtn    = document.getElementById('fcm-enable-btn');
  if (fcmBanner && window.FIREBASE_VAPID_KEY && !window.FIREBASE_VAPID_KEY.includes('YOUR_')) {
    if (!localStorage.getItem('fcmToken')) fcmBanner.style.display = 'flex';
  }
  if (fcmBtn) {
    fcmBtn.addEventListener('click', async () => {
      fcmBanner.style.display = 'none';
      await Notifs.registerFCM();
    });
  }

  // Auth state gate — entire app boots from here
  firebase.auth().onAuthStateChanged(async user => {
    if (!user) {
      Auth.showAuthScreen();
      return;
    }

    // Signed in
    Firebase.currentUser = user;
    Storage.uid = user.uid;

    // Check for patient profile
    const profile = await Firebase.getProfile();
    if (!profile) {
      Auth.showOnboarding();
      return;
    }

    // Show app
    Auth.hideAuthScreens();
    UI.setPatientName(profile.name, profile.dob, profile.sex);

    Storage.migrateHistory();
    await Firebase.pull();
    UI.init();
    Notifs.init();
  });
});
