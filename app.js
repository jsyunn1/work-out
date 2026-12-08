/**
 * 점심운동 40분 관리 웹앱 로직
 */

const STORAGE_KEYS = {
  LOGS: 'lunchWorkout.logs.v1',
  YOUTUBE: 'lunchWorkout.youtube.v1',
  THEME: 'lunchWorkout.theme.v1',
};

const DOW_LABELS = ['일', '월', '화', '수', '목', '금', '토'];
const LUNCH_LIMIT_SEC = 40 * 60; // 40분

// ==================== App State ====================
const state = {
  selectedDate: getTodayDateObj(),
  calendarYear: getTodayDateObj().getFullYear(),
  calendarMonth: getTodayDateObj().getMonth(),
  logs: loadJSON(STORAGE_KEYS.LOGS, {}),
  customYoutube: loadJSON(STORAGE_KEYS.YOUTUBE, {}),
  catalogFilter: 'all',
  catalogQuery: '',
  catalogSwapIndex: null, // null = browse/add mode, number = replace exercise at index
  ytEditExerciseId: null,

  // 40-min Lunch Timer
  lunchTimer: {
    running: false,
    elapsedSec: 0,
    intervalId: null,
    warned35: false,
    warned40: false,
  },

  // Rest Timer
  restTimer: {
    remainingSec: 0,
    intervalId: null,
  },
};

// ==================== Helpers ====================
function getTodayDateObj() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatKoreanDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = dateObj.getMonth() + 1;
  const d = dateObj.getDate();
  const dow = DOW_LABELS[dateObj.getDay()];
  return `${y}년 ${m}월 ${d}일 ${dow}요일`;
}

function addDays(dateObj, delta) {
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + delta);
}

function getMondayOfWeek(dateObj) {
  const dow = dateObj.getDay(); // 0=Sun..6=Sat
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDays(dateObj, diff);
}

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    console.error('Storage error:', e);
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._tid);
  showToast._tid = setTimeout(() => el.classList.remove('show'), 2600);
}

function playBeep(freq = 880, durationMs = 180, count = 1) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    for (let i = 0; i < count; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.24);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.24 + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.24);
      osc.stop(ctx.currentTime + i * 0.24 + durationMs / 1000);
    }
  } catch {
    // Audio playback blocked or unavailable
  }
}

// ==================== Workout Log Creation & Retrieval ====================
function buildStrengthExercises(routineId) {
  const routine = STRENGTH_ROUTINES[routineId] || STRENGTH_ROUTINES.frontA;
  return routine.exerciseIds.map((exId) => {
    const ex = EXERCISE_BY_ID[exId];
    return {
      exerciseId: ex.id,
      sets: ex.defaultSets.map((s) => ({ ...s })),
    };
  });
}

function buildSwimBlocks(swimId, presetKey) {
  const prog = SWIM_PROGRAMS[swimId] || SWIM_PROGRAMS.tuesday;
  const key = prog.presets[presetKey] ? presetKey : prog.defaultPreset;
  const preset = prog.presets[key];
  return preset.blocks.map((b) => ({
    blockId: b.id,
    phase: b.phase,
    title: b.title,
    detail: b.detail,
    meters: b.meters,
    estMin: b.estMin,
    restSec: b.restSec,
    strokes: { ...b.strokes },
    done: false,
    note: '',
  }));
}

function createDefaultLogForDate(dateObj) {
  const sched = getDefaultScheduleForDate(dateObj);
  if (sched.mode === 'strength') {
    return {
      mode: 'strength',
      routineId: sched.routineId,
      exercises: buildStrengthExercises(sched.routineId),
      completed: false,
      durationMin: '',
      rpe: '',
      memo: '',
      updatedAt: null,
    };
  }
  if (sched.mode === 'swim') {
    return {
      mode: 'swim',
      swimId: sched.swimId,
      preset: sched.preset,
      blocks: buildSwimBlocks(sched.swimId, sched.preset),
      completed: false,
      durationMin: '',
      rpe: '',
      memo: '',
      updatedAt: null,
    };
  }
  return {
    mode: 'rest',
    completed: false,
    durationMin: '',
    rpe: '',
    memo: '',
    updatedAt: null,
  };
}

function getLogForDate(dateObj) {
  const key = formatDateKey(dateObj);
  if (state.logs[key]) {
    return state.logs[key];
  }
  return createDefaultLogForDate(dateObj);
}

function persistCurrentLog(log) {
  const key = formatDateKey(state.selectedDate);
  log.updatedAt = new Date().toISOString();
  state.logs[key] = log;
  saveJSON(STORAGE_KEYS.LOGS, state.logs);

  const ind = document.getElementById('save-indicator-text');
  if (ind) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    ind.textContent = `${hh}:${mm} 자동 저장됨`;
  }
}

function getYoutubeUrl(exId) {
  if (state.customYoutube[exId]) return state.customYoutube[exId];
  return EXERCISE_BY_ID[exId]?.youtubeUrl || 'https://www.youtube.com';
}

function findLastWeightForExercise(exId, excludeDateKey) {
  const keys = Object.keys(state.logs)
    .filter((k) => k < excludeDateKey)
    .sort()
    .reverse();
  for (const k of keys) {
    const log = state.logs[k];
    if (log.mode === 'strength' && Array.isArray(log.exercises)) {
      const found = log.exercises.find((e) => e.exerciseId === exId);
      if (found) {
        const withWeight = found.sets.find((s) => s.weight !== '' && s.weight != null);
        if (withWeight) return withWeight.weight;
      }
    }
  }
  return null;
}

function estimateStrengthDuration(log) {
  const routine = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
  const warmup = routine.warmupMin || 3;
  const cooldown = routine.cooldownMin || 2;
  let mainMin = 0;
  for (const item of log.exercises || []) {
    const ex = EXERCISE_BY_ID[item.exerciseId];
    if (!ex) continue;
    const restSec = ex.restSec || 60;
    const setCount = item.sets.length;
    // ~45s work per set + rest between sets + ~40s machine transition
    const sec = setCount * 45 + Math.max(0, setCount - 1) * restSec + 40;
    mainMin += Math.round(sec / 60);
  }
  return warmup + mainMin + cooldown;
}

function computeSwimStats(blocks) {
  let totalMeters = 0;
  let doneMeters = 0;
  let estMin = 0;
  const strokeTotals = { butterfly: 0, backstroke: 0, breaststroke: 0, freestyle: 0 };

  for (const b of blocks || []) {
    const m = Number(b.meters) || 0;
    totalMeters += m;
    if (b.done) doneMeters += m;
    estMin += Number(b.estMin) || 0;
    if (b.strokes) {
      for (const [st, val] of Object.entries(b.strokes)) {
        if (strokeTotals[st] !== undefined) strokeTotals[st] += Number(val) || 0;
      }
    }
  }
  return { totalMeters, doneMeters, estMin, strokeTotals };
}

function getLogProgress(log) {
  if (log.mode === 'strength') {
    let total = 0;
    let done = 0;
    for (const item of log.exercises || []) {
      total += item.sets.length;
      done += item.sets.filter((s) => s.done).length;
    }
    const pct = total ? Math.round((done / total) * 100) : 0;
    return { done, total, pct, text: `${done} / ${total} 세트 완료` };
  }
  if (log.mode === 'swim') {
    const { totalMeters, doneMeters } = computeSwimStats(log.blocks);
    const pct = totalMeters ? Math.round((doneMeters / totalMeters) * 100) : 0;
    return {
      done: doneMeters,
      total: totalMeters,
      pct,
      text: `${doneMeters.toLocaleString()}m / ${totalMeters.toLocaleString()}m`,
    };
  }
  return { done: 0, total: 0, pct: log.completed ? 100 : 0, text: '회복 & 스트레칭' };
}

// ==================== Rendering ====================
function renderAll() {
  renderTopDate();
  renderWeekStrip();
  renderCalendar();
  renderStats();
  renderMainSession();
}

function renderTopDate() {
  document.getElementById('current-date-text').textContent = formatKoreanDate(state.selectedDate);
  document.getElementById('date-picker-input').value = formatDateKey(state.selectedDate);
}

function renderWeekStrip() {
  const monday = getMondayOfWeek(state.selectedDate);
  const sunday = addDays(monday, 6);
  const label = `${monday.getMonth() + 1}월 ${monday.getDate()}일(월) ~ ${sunday.getMonth() + 1}월 ${sunday.getDate()}일(일) 주간 스케줄`;
  document.getElementById('week-range-label').textContent = label;

  const container = document.getElementById('week-strip');
  const todayKey = formatDateKey(getTodayDateObj());
  const selectedKey = formatDateKey(state.selectedDate);

  let html = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const key = formatDateKey(d);
    const saved = state.logs[key];
    const log = saved || createDefaultLogForDate(d);

    let tagClass = 'tag-rest';
    let tagLabel = '휴식';
    if (log.mode === 'strength') {
      const r = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
      tagClass = r.split === 'front' ? 'tag-front' : 'tag-back';
      tagLabel = r.shortLabel;
    } else if (log.mode === 'swim') {
      tagClass = 'tag-swim';
      tagLabel = log.swimId === 'thursday' ? '자유형 집중' : '수영 4영법';
    }

    const prog = getLogProgress(log);
    const isDone = Boolean(saved && (saved.completed || (prog.total > 0 && prog.done === prog.total)));
    const isSelected = key === selectedKey;
    const isToday = key === todayKey;

    html += `
      <button
        type="button"
        class="week-day-btn ${isSelected ? 'selected' : ''} ${isToday ? 'is-today' : ''}"
        data-date="${key}"
        role="tab"
        aria-selected="${isSelected}"
      >
        <div class="week-day-top">
          <span class="week-dow">${DOW_LABELS[d.getDay()]}</span>
          <span class="week-date-num">${d.getDate()}</span>
        </div>
        <span class="week-day-tag ${tagClass}">${escapeHtml(tagLabel)}</span>
        ${
          isDone
            ? `<span class="week-done-check">✓ 완료</span>`
            : prog.done > 0
            ? `<span class="week-done-check" style="color:var(--text-light)">${prog.pct}% 진행</span>`
            : ''
        }
      </button>
    `;
  }
  container.innerHTML = html;
}

function renderCalendar() {
  const year = state.calendarYear;
  const month = state.calendarMonth;
  document.getElementById('calendar-month-label').textContent = `${year}년 ${month + 1}월`;

  const firstDay = new Date(year, month, 1);
  const startDow = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const todayKey = formatDateKey(getTodayDateObj());
  const selectedKey = formatDateKey(state.selectedDate);

  let html = '';
  const totalCells = Math.ceil((startDow + daysInMonth) / 7) * 7;

  for (let i = 0; i < totalCells; i++) {
    let d;
    let outside = false;
    if (i < startDow) {
      d = new Date(year, month - 1, prevMonthDays - startDow + 1 + i);
      outside = true;
    } else if (i >= startDow + daysInMonth) {
      d = new Date(year, month + 1, i - (startDow + daysInMonth) + 1);
      outside = true;
    } else {
      d = new Date(year, month, i - startDow + 1);
    }

    const key = formatDateKey(d);
    const saved = state.logs[key];
    const log = saved || createDefaultLogForDate(d);

    let dotColor = '';
    if (log.mode === 'strength') {
      const r = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
      dotColor = r.split === 'front' ? 'var(--front)' : 'var(--back)';
    } else if (log.mode === 'swim') {
      dotColor = 'var(--swim)';
    }

    const prog = getLogProgress(log);
    const isCompleted = Boolean(saved && (saved.completed || (prog.total > 0 && prog.done === prog.total)));

    html += `
      <button
        type="button"
        class="cal-cell ${outside ? 'outside' : ''} ${key === todayKey ? 'today' : ''} ${key === selectedKey ? 'selected' : ''} ${isCompleted ? 'completed' : ''}"
        data-date="${key}"
      >
        <span>${d.getDate()}</span>
        ${dotColor ? `<span class="cal-dot" style="background:${dotColor}"></span>` : '<span class="cal-dot" style="opacity:0"></span>'}
      </button>
    `;
  }

  document.getElementById('calendar-grid').innerHTML = html;
}

function renderStats() {
  // 1. This week count (Mon-Fri completed out of 5) & weekly swim meters
  const monday = getMondayOfWeek(state.selectedDate);
  let weekDone = 0;
  let weekSwimMeters = 0;
  for (let i = 0; i < 7; i++) {
    const key = formatDateKey(addDays(monday, i));
    const saved = state.logs[key];
    if (!saved) continue;
    const prog = getLogProgress(saved);
    if (saved.completed || (prog.total > 0 && prog.done === prog.total)) {
      weekDone++;
    }
    if (saved.mode === 'swim') {
      const st = computeSwimStats(saved.blocks);
      weekSwimMeters += saved.completed && st.doneMeters === 0 ? st.totalMeters : st.doneMeters;
    }
  }
  document.getElementById('stat-week-count').textContent = `${weekDone}/5회`;
  document.getElementById('stat-week-swim').textContent = `${weekSwimMeters.toLocaleString()}m`;

  // 2. Selected month completed count
  const ymPrefix = `${state.calendarYear}-${String(state.calendarMonth + 1).padStart(2, '0')}`;
  let monthDone = 0;
  for (const [k, log] of Object.entries(state.logs)) {
    if (!k.startsWith(ymPrefix)) continue;
    const prog = getLogProgress(log);
    if (log.completed || (prog.total > 0 && prog.done === prog.total)) monthDone++;
  }
  document.getElementById('stat-month-count').textContent = `${monthDone}일`;

  // 3. Weekday streak (counting backwards from today, skipping Sat/Sun)
  let streak = 0;
  let cursor = getTodayDateObj();
  for (let i = 0; i < 60; i++) {
    const dow = cursor.getDay();
    if (dow === 0 || dow === 6) {
      cursor = addDays(cursor, -1);
      continue;
    }
    const key = formatDateKey(cursor);
    const saved = state.logs[key];
    const prog = saved ? getLogProgress(saved) : { done: 0, total: 0 };
    const isDone = Boolean(saved && (saved.completed || (prog.total > 0 && prog.done === prog.total)));
    if (isDone) {
      streak++;
      cursor = addDays(cursor, -1);
    } else if (i === 0) {
      // Today not yet completed doesn't break yesterday's streak
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }
  document.getElementById('stat-streak').textContent = `${streak}일`;
}

function renderMainSession() {
  const log = getLogForDate(state.selectedDate);
  const hero = document.getElementById('session-hero');
  const modeBadge = document.getElementById('hero-mode-badge');
  const timeBadge = document.getElementById('hero-time-badge');
  const statusPill = document.getElementById('hero-status-pill');
  const modeSwitch = document.getElementById('hero-mode-switch');
  const titleEl = document.getElementById('hero-title');
  const subtitleEl = document.getElementById('hero-subtitle');
  const progLabel = document.getElementById('hero-progress-label');
  const progValue = document.getElementById('hero-progress-value');
  const progBar = document.getElementById('hero-progress-bar');
  const selectorRow = document.getElementById('selector-row');
  const infoStrip = document.getElementById('info-strip');
  const contentEl = document.getElementById('workout-content');
  const logAddActions = document.getElementById('log-add-actions');

  const prog = getLogProgress(log);
  const isCompleted = Boolean(log.completed || (prog.total > 0 && prog.done === prog.total));

  progLabel.textContent = prog.text;
  progValue.textContent = `${prog.pct}%`;
  progBar.style.width = `${prog.pct}%`;

  statusPill.textContent = isCompleted ? '✓ 운동 완료' : prog.done > 0 ? '진행 중' : '진행 전';
  statusPill.className = `status-pill ${isCompleted ? 'done' : ''}`;

  // Populate footer log fields
  document.getElementById('input-duration').value = log.durationMin ?? '';
  document.getElementById('select-rpe').value = log.rpe ?? '';
  document.getElementById('input-memo').value = log.memo ?? '';
  const completeBtn = document.getElementById('btn-complete-day');
  completeBtn.textContent = log.completed ? '완료 취소' : '오늘 운동 완료 체크';

  // ===== MODE: STRENGTH =====
  if (log.mode === 'strength') {
    const routine = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
    const isFront = routine.split === 'front';
    hero.style.setProperty('--hero-accent', isFront ? 'var(--front)' : 'var(--back)');

    modeBadge.textContent = isFront ? '월·수·금 근력 · 앞부분' : '월·수·금 근력 · 뒷부분';
    modeBadge.className = `mode-badge ${isFront ? 'tag-front' : 'tag-back'}`;

    const estMin = estimateStrengthDuration(log);
    timeBadge.textContent =
      estMin <= 40 ? `예상 ${estMin}분 · 40분 이내 ✓` : `예상 ${estMin}분 · 40분 초과 주의`;
    timeBadge.className = `time-badge ${estMin > 40 ? 'over' : ''}`;

    titleEl.textContent = routine.title;
    subtitleEl.textContent = routine.subtitle;

    modeSwitch.innerHTML = `
      <button type="button" class="chip-btn" id="btn-switch-to-swim">수영으로 변경</button>
    `;

    selectorRow.classList.remove('hidden');
    selectorRow.innerHTML = `
      <div class="seg-group" aria-label="근력 루틴 선택">
        ${STRENGTH_ROTATION_ORDER.map((rid) => {
          const r = STRENGTH_ROUTINES[rid];
          const active = rid === log.routineId;
          const cls = r.split === 'front' ? 'seg-front' : 'seg-back';
          return `<button type="button" class="seg-btn ${active ? `active ${cls}` : ''}" data-routine="${rid}">${r.shortLabel}</button>`;
        }).join('')}
      </div>
      <button type="button" class="chip-btn" id="btn-add-ex-top">+ PDF 종목 추가</button>
    `;

    infoStrip.classList.remove('hidden');
    infoStrip.innerHTML = `
      <div class="warmup-row">
        <div class="muscle-chips">
          <span style="font-size:0.76rem;font-weight:800;color:var(--text-light);margin-right:2px;">오늘 타겟 부위</span>
          ${routine.targetMuscles
            .map((m) => `<span class="muscle-chip">${escapeHtml(m)}</span>`)
            .join('')}
        </div>
        <div class="warmup-notes">
          <span>🔥 ${escapeHtml(routine.warmupNote)}</span>
          <span>🧘 ${escapeHtml(routine.cooldownNote)}</span>
        </div>
      </div>
    `;

    logAddActions.innerHTML = `
      <button type="button" class="chip-btn" id="btn-add-ex-bottom">+ PDF 목록에서 종목 추가</button>
    `;

    renderStrengthExercises(log, contentEl);
    return;
  }

  // ===== MODE: SWIM =====
  if (log.mode === 'swim') {
    const progObj = SWIM_PROGRAMS[log.swimId] || SWIM_PROGRAMS.tuesday;
    const swimStats = computeSwimStats(log.blocks);
    hero.style.setProperty('--hero-accent', 'var(--swim)');

    modeBadge.textContent = log.swimId === 'thursday' ? '목요일 수영 · 자유형 집중' : '화요일 수영 · 4영법 균형';
    modeBadge.className = 'mode-badge tag-swim';

    timeBadge.textContent =
      swimStats.estMin <= 40
        ? `총 ${swimStats.totalMeters.toLocaleString()}m · 예상 ${swimStats.estMin}분 (40분 이내 ✓)`
        : `총 ${swimStats.totalMeters.toLocaleString()}m · 예상 ${swimStats.estMin}분`;
    timeBadge.className = `time-badge ${swimStats.estMin > 40 ? 'over' : ''}`;

    titleEl.textContent = progObj.title;
    subtitleEl.textContent = progObj.subtitle;

    modeSwitch.innerHTML = `
      <button type="button" class="chip-btn" id="btn-switch-to-strength">근력으로 변경</button>
    `;

    selectorRow.classList.remove('hidden');
    selectorRow.innerHTML = `
      <div class="seg-group" aria-label="수영 프로그램 선택">
        <button type="button" class="seg-btn ${log.swimId === 'tuesday' ? 'active seg-swim' : ''}" data-swim-id="tuesday">화 · 4영법 균형</button>
        <button type="button" class="seg-btn ${log.swimId === 'thursday' ? 'active seg-swim' : ''}" data-swim-id="thursday">목 · 자유형 집중</button>
      </div>
      <div class="seg-group" aria-label="수영 거리 프리셋 선택">
        ${Object.entries(progObj.presets)
          .map(
            ([pkey, pval]) =>
              `<button type="button" class="seg-btn ${log.preset === pkey ? 'active seg-swim' : ''}" data-swim-preset="${pkey}">${escapeHtml(pval.label)}</button>`
          )
          .join('')}
      </div>
    `;

    // Stroke breakdown bar
    const stTotal = Object.values(swimStats.strokeTotals).reduce((a, b) => a + b, 0) || 1;
    infoStrip.classList.remove('hidden');
    infoStrip.innerHTML = `
      <div class="stroke-dist-head">
        <span>영법별 거리 구성 (목표 1,000~1,200m)</span>
        <span style="color:var(--swim)">완료 ${swimStats.doneMeters.toLocaleString()}m / ${swimStats.totalMeters.toLocaleString()}m</span>
      </div>
      <div class="stroke-bar">
        ${Object.entries(swimStats.strokeTotals)
          .filter(([, m]) => m > 0)
          .map(([st, m]) => {
            const pct = ((m / stTotal) * 100).toFixed(1);
            return `<div class="stroke-seg" style="width:${pct}%;background:${STROKE_META[st].color}" title="${STROKE_META[st].label} ${m}m (${pct}%)"></div>`;
          })
          .join('')}
      </div>
      <div class="stroke-legend">
        ${Object.entries(swimStats.strokeTotals)
          .filter(([, m]) => m > 0)
          .map(([st, m]) => {
            const pct = Math.round((m / stTotal) * 100);
            return `
              <span class="stroke-legend-item">
                <i class="dot" style="background:${STROKE_META[st].color}"></i>
                ${STROKE_META[st].label} <strong>${m}m</strong> (${pct}%)
              </span>
            `;
          })
          .join('')}
      </div>
    `;

    logAddActions.innerHTML = `
      <button type="button" class="chip-btn" id="btn-swim-check-all">전체 세트 완료 체크</button>
    `;

    renderSwimBlocks(log, contentEl);
    return;
  }

  // ===== MODE: REST (Weekend) =====
  hero.style.setProperty('--hero-accent', 'var(--rest)');
  modeBadge.textContent = '주말 휴식 · 회복';
  modeBadge.className = 'mode-badge tag-rest';
  timeBadge.textContent = '가벼운 스트레칭 · 산책 권장';
  timeBadge.className = 'time-badge';
  titleEl.textContent = '주말 리커버리 데이';
  subtitleEl.textContent = '월~금 점심운동을 위해 충분히 회복하세요. 원하면 보충 운동을 시작할 수 있습니다.';
  modeSwitch.innerHTML = '';
  selectorRow.classList.add('hidden');
  infoStrip.classList.add('hidden');
  logAddActions.innerHTML = '';

  contentEl.innerHTML = `
    <div class="rest-day-card">
      <div class="rest-day-icon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 8h1a4 4 0 0 1 0 8h-1"></path>
          <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path>
          <line x1="6" y1="1" x2="6" y2="4"></line>
          <line x1="10" y1="1" x2="10" y2="4"></line>
          <line x1="14" y1="1" x2="14" y2="4"></line>
        </svg>
      </div>
      <h3>근육 회복과 컨디션 충전의 날</h3>
      <p>
        월·수·금 근력운동과 화·목 수영으로 쌓인 피로를 풀어주는 날입니다.
        혹시 평일에 빠진 운동이 있다면 아래 버튼으로 보충 루틴을 바로 열 수 있습니다.
      </p>
      <div class="rest-quick-actions">
        <button type="button" class="chip-btn" data-quick-start="frontA">근력 앞부분 A 시작</button>
        <button type="button" class="chip-btn" data-quick-start="backA">근력 뒷부분 A 시작</button>
        <button type="button" class="chip-btn" data-quick-start="swim-tue">수영 4영법 (1,100m)</button>
        <button type="button" class="chip-btn" data-quick-start="swim-thu">수영 자유형 집중 (1,150m)</button>
      </div>
    </div>
  `;
}

function renderStrengthExercises(log, container) {
  const dateKey = formatDateKey(state.selectedDate);
  if (!log.exercises || log.exercises.length === 0) {
    container.innerHTML = `
      <div class="rest-day-card">
        <h3>선택된 종목이 없습니다</h3>
        <p>상단의 '+ PDF 종목 추가' 버튼을 눌러 운동을 추가해보세요.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = log.exercises
    .map((item, exIdx) => {
      const ex = EXERCISE_BY_ID[item.exerciseId];
      if (!ex) return '';
      const allDone = item.sets.length > 0 && item.sets.every((s) => s.done);
      const prevWeight = findLastWeightForExercise(ex.id, dateKey);
      const ytUrl = getYoutubeUrl(ex.id);
      const isCustomYt = Boolean(state.customYoutube[ex.id]);
      const muscleInfo = MUSCLE_GROUPS[ex.muscle] || { color: '#64748b' };

      return `
        <article class="ex-card ${allDone ? 'all-done' : ''}" data-ex-idx="${exIdx}">
          <div class="ex-header">
            <button type="button" class="ex-thumb-btn" data-preview-ex="${ex.id}" title="예시 사진 크게 보기">
              <img src="${escapeHtml(ex.image)}" alt="${escapeHtml(ex.name)} 예시 이미지" loading="lazy" />
            </button>
            <div class="ex-info">
              <div class="ex-title-row">
                <span class="ex-order">${String(exIdx + 1).padStart(2, '0')}</span>
                <h3 class="ex-name">${escapeHtml(ex.name)}</h3>
                <span class="ex-muscle-tag" style="color:${muscleInfo.color};background:${muscleInfo.color}18;border:1px solid ${muscleInfo.color}38;">
                  ${escapeHtml(ex.muscle)}${ex.secondaryMuscle ? ` · ${escapeHtml(ex.secondaryMuscle)}` : ''}
                </span>
              </div>
              <div class="ex-meta">
                <span>PDF 원안: <strong>${escapeHtml(ex.pdfPrescription)}</strong> (DAY ${ex.pdfDay})</span>
                <span>·</span>
                <span>목표 강도 RPE 7</span>
                <span>·</span>
                <span>권장 휴식 ${ex.restSec}초</span>
              </div>
              <p class="ex-tip">💡 ${escapeHtml(ex.tip)}</p>
              <div class="ex-actions">
                <a class="yt-btn" href="${escapeHtml(ytUrl)}" target="_blank" rel="noopener noreferrer">
                  ▶ 영상 보기${isCustomYt ? ' ★' : ''}
                </a>
                <button type="button" class="chip-btn" data-edit-yt="${ex.id}" title="유튜브 URL 직접 설정">링크 편집</button>
                <button type="button" class="chip-btn" data-start-rest="${ex.restSec}">⏱ ${ex.restSec}초 휴식</button>
                <button type="button" class="chip-btn" data-swap-ex="${exIdx}">종목 교체</button>
                <button type="button" class="chip-btn danger-chip" data-remove-ex="${exIdx}">제거</button>
              </div>
            </div>
          </div>

          <div class="set-table">
            <div class="set-row set-head">
              <span>세트</span>
              <span style="text-align:center">목표 반복</span>
              <span style="text-align:center">무게 (kg)</span>
              <span style="text-align:center">수행 (회)</span>
              <span style="text-align:center">완료</span>
            </div>
            ${item.sets
              .map(
                (s, sIdx) => `
              <div class="set-row ${s.done ? 'set-done' : ''}">
                <span class="set-num">${sIdx + 1}세트</span>
                <span class="set-target">${escapeHtml(s.targetReps)}</span>
                <input
                  type="text"
                  inputmode="decimal"
                  class="set-input"
                  data-set-field="weight"
                  data-ex-idx="${exIdx}"
                  data-set-idx="${sIdx}"
                  value="${escapeHtml(s.weight)}"
                  placeholder="${prevWeight ? `이전 ${prevWeight}` : 'kg'}"
                  aria-label="${escapeHtml(ex.name)} ${sIdx + 1}세트 무게"
                />
                <input
                  type="text"
                  inputmode="numeric"
                  class="set-input"
                  data-set-field="reps"
                  data-ex-idx="${exIdx}"
                  data-set-idx="${sIdx}"
                  value="${escapeHtml(s.reps)}"
                  placeholder="${escapeHtml(s.targetReps)}"
                  aria-label="${escapeHtml(ex.name)} ${sIdx + 1}세트 반복수"
                />
                <button
                  type="button"
                  class="set-check-btn ${s.done ? 'checked' : ''}"
                  data-toggle-set="${exIdx}:${sIdx}"
                  aria-label="${escapeHtml(ex.name)} ${sIdx + 1}세트 완료"
                  aria-pressed="${s.done}"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                </button>
              </div>
            `
              )
              .join('')}
            <div class="set-footer-controls">
              ${
                item.sets.length > 1
                  ? `<button type="button" class="text-btn" data-remove-set="${exIdx}">- 세트 줄이기</button>`
                  : ''
              }
              <button type="button" class="text-btn" data-add-set="${exIdx}">+ 세트 추가</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderSwimBlocks(log, container) {
  container.innerHTML = (log.blocks || [])
    .map((b, idx) => {
      const strokeTags = Object.entries(b.strokes || {})
        .filter(([, m]) => m > 0)
        .map(
          ([st, m]) =>
            `<span class="stroke-pill" style="color:${STROKE_META[st].color};border-color:${STROKE_META[st].color}40">${STROKE_META[st].label} ${m}m</span>`
        )
        .join('');

      return `
        <article class="swim-card ${b.done ? 'done' : ''}" data-swim-idx="${idx}">
          <div class="swim-check-wrap">
            <button
              type="button"
              class="set-check-btn ${b.done ? 'checked' : ''}"
              data-toggle-swim="${idx}"
              aria-label="${escapeHtml(b.title)} 완료"
              aria-pressed="${b.done}"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </button>
          </div>
          <div class="swim-body">
            <div class="swim-top-row">
              <div class="swim-phase-group">
                <span class="phase-badge">${escapeHtml(b.phase)}</span>
                <h3 class="swim-title">${escapeHtml(b.title)}</h3>
              </div>
              <span class="swim-meters-badge">${b.meters}m · 약 ${b.estMin}분</span>
            </div>
            <p class="swim-detail">${escapeHtml(b.detail)}</p>
            <div class="swim-controls-row">
              <div class="swim-stroke-tags">
                ${strokeTags}
                ${
                  b.restSec > 0
                    ? `<button type="button" class="chip-btn" data-start-rest="${b.restSec}">⏱ 휴식 ${b.restSec}초</button>`
                    : ''
                }
              </div>
              <input
                type="text"
                class="swim-note-input"
                data-swim-note="${idx}"
                value="${escapeHtml(b.note || '')}"
                placeholder="랩타임/체감 메모 (예: 50m 55초)"
                aria-label="${escapeHtml(b.title)} 메모"
              />
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

// ==================== Catalog Modal ====================
function openCatalogModal(swapIndex = null, defaultFilter = 'all') {
  state.catalogSwapIndex = swapIndex;
  state.catalogFilter = defaultFilter;
  state.catalogQuery = '';
  document.getElementById('catalog-search').value = '';

  const title = document.getElementById('catalog-modal-title');
  const subtitle = document.getElementById('catalog-modal-subtitle');
  if (swapIndex !== null) {
    title.textContent = '대체 운동 선택 (PDF 46종)';
    subtitle.textContent = '교체할 운동을 선택하면 현재 종목과 바로 바뀝니다.';
  } else {
    title.textContent = '주 4일 운동목록 전체 (PDF 46종)';
    subtitle.textContent =
      '앞부분(가슴·복근·허벅지·이두·어깨) / 뒷부분(등·허리·엉덩이·햄스트링)별로 찾아 오늘 루틴에 추가하세요.';
  }

  document.querySelectorAll('#catalog-filters .filter-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === defaultFilter);
  });

  renderCatalogGrid();
  document.getElementById('catalog-modal').classList.remove('hidden');
}

function renderCatalogGrid() {
  const q = state.catalogQuery.trim().toLowerCase();
  const f = state.catalogFilter;

  const list = EXERCISE_CATALOG.filter((ex) => {
    if (f === 'front' && ex.split !== 'front') return false;
    if (f === 'back' && ex.split !== 'back') return false;
    if (f === 'day1' && ex.pdfDay !== 1) return false;
    if (f === 'day2' && ex.pdfDay !== 2) return false;
    if (f === 'day3' && ex.pdfDay !== 3) return false;
    if (f === 'day4' && ex.pdfDay !== 4) return false;
    if (q) {
      const hay = `${ex.name} ${ex.muscle} ${ex.secondaryMuscle || ''} ${ex.tip}`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  const grid = document.getElementById('catalog-grid');
  if (list.length === 0) {
    grid.innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--text-light);padding:24px 0;">검색 결과가 없습니다.</p>`;
    return;
  }

  const actionLabel = state.catalogSwapIndex !== null ? '이 종목으로 교체' : '+ 루틴에 추가';
  grid.innerHTML = list
    .map((ex) => {
      const m = MUSCLE_GROUPS[ex.muscle] || { color: '#64748b' };
      const splitLabel = ex.split === 'front' ? '앞부분' : '뒷부분';
      const ytUrl = getYoutubeUrl(ex.id);
      return `
        <div class="catalog-item">
          <img src="${escapeHtml(ex.image)}" alt="${escapeHtml(ex.name)}" loading="lazy" />
          <div class="catalog-item-body">
            <h3 class="catalog-item-title">${escapeHtml(ex.name)}</h3>
            <div class="catalog-item-meta">
              <strong style="color:${m.color}">${escapeHtml(ex.muscle)}</strong> · ${splitLabel} · PDF DAY ${ex.pdfDay} (${escapeHtml(ex.pdfPrescription)})
            </div>
            <div class="catalog-item-actions">
              <button type="button" class="chip-btn active" data-pick-catalog="${ex.id}">${actionLabel}</button>
              <a class="yt-btn" href="${escapeHtml(ytUrl)}" target="_blank" rel="noopener noreferrer">▶ 영상</a>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

// ==================== Timers ====================
function updateLunchTimerUI() {
  const { elapsedSec, running } = state.lunchTimer;
  const remaining = LUNCH_LIMIT_SEC - elapsedSec;
  const clockEl = document.getElementById('lunch-timer-display');
  const elapsedEl = document.getElementById('lunch-timer-elapsed');
  const barEl = document.getElementById('lunch-timer-bar');
  const statusEl = document.getElementById('timer-status-label');
  const startBtn = document.getElementById('btn-timer-start');

  const formatMMSS = (sec) => {
    const abs = Math.abs(sec);
    const m = String(Math.floor(abs / 60)).padStart(2, '0');
    const s = String(abs % 60).padStart(2, '0');
    return `${sec < 0 ? '+' : ''}${m}:${s}`;
  };

  clockEl.textContent = formatMMSS(remaining);
  elapsedEl.textContent = `경과 ${formatMMSS(elapsedSec)}`;

  const pct = Math.min(100, (elapsedSec / LUNCH_LIMIT_SEC) * 100);
  barEl.style.width = `${pct}%`;

  clockEl.classList.remove('warning', 'overtime');
  barEl.classList.remove('warning', 'overtime');

  if (remaining <= 0) {
    clockEl.classList.add('overtime');
    barEl.classList.add('overtime');
    statusEl.textContent = '40분 초과 — 마무리 후 복귀하세요!';
  } else if (elapsedSec >= 35 * 60) {
    clockEl.classList.add('warning');
    barEl.classList.add('warning');
    statusEl.textContent = '5분 남음 — 마무리 스트레칭 준비';
  } else if (running) {
    statusEl.textContent = '점심운동 진행 중...';
  } else if (elapsedSec > 0) {
    statusEl.textContent = '일시정지됨';
  } else {
    statusEl.textContent = '목표 시간 40분 이내';
  }

  startBtn.textContent = running ? '일시정지' : elapsedSec > 0 ? '계속' : '시작';
}

function toggleLunchTimer() {
  if (state.lunchTimer.running) {
    clearInterval(state.lunchTimer.intervalId);
    state.lunchTimer.running = false;
    updateLunchTimerUI();
    return;
  }
  state.lunchTimer.running = true;
  state.lunchTimer.intervalId = setInterval(() => {
    state.lunchTimer.elapsedSec++;
    if (state.lunchTimer.elapsedSec === 35 * 60 && !state.lunchTimer.warned35) {
      state.lunchTimer.warned35 = true;
      playBeep(660, 200, 2);
      showToast('⏰ 35분 경과! 마무리 스트레칭을 준비하세요.');
    }
    if (state.lunchTimer.elapsedSec === LUNCH_LIMIT_SEC && !state.lunchTimer.warned40) {
      state.lunchTimer.warned40 = true;
      playBeep(880, 220, 3);
      showToast('🎉 40분 완료! 점심운동 수고하셨습니다.');
    }
    updateLunchTimerUI();
  }, 1000);
  updateLunchTimerUI();
}

function resetLunchTimer() {
  clearInterval(state.lunchTimer.intervalId);
  state.lunchTimer = {
    running: false,
    elapsedSec: 0,
    intervalId: null,
    warned35: false,
    warned40: false,
  };
  updateLunchTimerUI();
}

function startRestTimer(seconds) {
  clearInterval(state.restTimer.intervalId);
  state.restTimer.remainingSec = seconds;
  document.getElementById('btn-rest-stop').classList.remove('hidden');
  updateRestTimerUI();

  state.restTimer.intervalId = setInterval(() => {
    state.restTimer.remainingSec--;
    if (state.restTimer.remainingSec <= 0) {
      clearInterval(state.restTimer.intervalId);
      state.restTimer.remainingSec = 0;
      document.getElementById('btn-rest-stop').classList.add('hidden');
      document.getElementById('rest-timer-display').textContent = '휴식 끝!';
      playBeep(1046, 180, 2);
      showToast('🔔 휴식 완료! 다음 세트를 시작하세요.');
      return;
    }
    updateRestTimerUI();
  }, 1000);
}

function stopRestTimer() {
  clearInterval(state.restTimer.intervalId);
  state.restTimer.remainingSec = 0;
  document.getElementById('rest-timer-display').textContent = '대기';
  document.getElementById('btn-rest-stop').classList.add('hidden');
}

function updateRestTimerUI() {
  const sec = state.restTimer.remainingSec;
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  document.getElementById('rest-timer-display').textContent = m > 0 ? `${m}:${s}` : `${sec}초`;
}

// ==================== Copy Summary ====================
function copyTodaySummary() {
  const log = getLogForDate(state.selectedDate);
  const dateStr = formatKoreanDate(state.selectedDate);
  const lines = [`[점심운동 기록] ${dateStr}`];

  if (log.mode === 'strength') {
    const r = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
    lines.push(`종류: ${r.title}`);
    for (const item of log.exercises || []) {
      const ex = EXERCISE_BY_ID[item.exerciseId];
      if (!ex) continue;
      const doneSets = item.sets.filter((s) => s.done);
      const setDesc = item.sets
        .map((s) => {
          const w = s.weight ? `${s.weight}kg` : '-';
          const rep = s.reps ? `${s.reps}회` : s.targetReps;
          return `${s.done ? '✓' : '○'}(${w}×${rep})`;
        })
        .join(' ');
      lines.push(`- ${ex.name} [${doneSets.length}/${item.sets.length}]: ${setDesc}`);
    }
  } else if (log.mode === 'swim') {
    const p = SWIM_PROGRAMS[log.swimId] || SWIM_PROGRAMS.tuesday;
    const st = computeSwimStats(log.blocks);
    lines.push(`종류: ${p.title} (${st.doneMeters.toLocaleString()}m / ${st.totalMeters.toLocaleString()}m)`);
    for (const b of log.blocks || []) {
      lines.push(`- ${b.done ? '✓' : '○'} [${b.phase}] ${b.title} (${b.meters}m)${b.note ? ` · ${b.note}` : ''}`);
    }
  } else {
    lines.push('종류: 주말 휴식 / 회복');
  }

  if (log.durationMin) lines.push(`소요시간: ${log.durationMin}분`);
  if (log.rpe) lines.push(`체감강도: RPE ${log.rpe}`);
  if (log.memo) lines.push(`메모: ${log.memo}`);

  const text = lines.join('\n');
  navigator.clipboard
    ?.writeText(text)
    .then(() => showToast('오늘 운동 기록이 클립보드에 복사되었습니다!'))
    .catch(() => showToast('복사에 실패했습니다.'));
}

// ==================== Theme ====================
function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.THEME);
  const theme = saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEYS.THEME, theme);
  document.getElementById('icon-moon').classList.toggle('hidden', theme === 'dark');
  document.getElementById('icon-sun').classList.toggle('hidden', theme !== 'dark');
}

// ==================== Date Selection ====================
function selectDate(dateObj) {
  state.selectedDate = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  state.calendarYear = state.selectedDate.getFullYear();
  state.calendarMonth = state.selectedDate.getMonth();
  renderAll();
}

// ==================== Event Listeners ====================
function bindEvents() {
  // Date navigation
  document.getElementById('btn-prev-day').addEventListener('click', () => {
    selectDate(addDays(state.selectedDate, -1));
  });
  document.getElementById('btn-next-day').addEventListener('click', () => {
    selectDate(addDays(state.selectedDate, 1));
  });
  document.getElementById('btn-today').addEventListener('click', () => {
    selectDate(getTodayDateObj());
  });
  document.getElementById('btn-date-label').addEventListener('click', () => {
    const picker = document.getElementById('date-picker-input');
    if (picker.showPicker) picker.showPicker();
    else picker.click();
  });
  document.getElementById('date-picker-input').addEventListener('change', (e) => {
    if (e.target.value) selectDate(parseDateKey(e.target.value));
  });

  // Theme & Topbar
  document.getElementById('btn-theme').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });
  document.getElementById('btn-open-catalog').addEventListener('click', () => openCatalogModal(null, 'all'));
  document.getElementById('btn-copy-summary').addEventListener('click', copyTodaySummary);

  // Mobile sidebar
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const closeSidebar = () => {
    sidebar.classList.remove('open');
    backdrop.classList.add('hidden');
  };
  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    sidebar.classList.add('open');
    backdrop.classList.remove('hidden');
  });
  document.getElementById('btn-close-sidebar').addEventListener('click', closeSidebar);
  backdrop.addEventListener('click', closeSidebar);

  // Calendar month nav
  document.getElementById('btn-cal-prev').addEventListener('click', () => {
    state.calendarMonth--;
    if (state.calendarMonth < 0) {
      state.calendarMonth = 11;
      state.calendarYear--;
    }
    renderCalendar();
    renderStats();
  });
  document.getElementById('btn-cal-next').addEventListener('click', () => {
    state.calendarMonth++;
    if (state.calendarMonth > 11) {
      state.calendarMonth = 0;
      state.calendarYear++;
    }
    renderCalendar();
    renderStats();
  });

  // Week strip & Calendar click delegation
  document.getElementById('week-strip').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-date]');
    if (btn) selectDate(parseDateKey(btn.dataset.date));
  });
  document.getElementById('calendar-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-date]');
    if (btn) {
      selectDate(parseDateKey(btn.dataset.date));
      closeSidebar();
    }
  });

  // 40-Min Timer & Rest Timer
  document.getElementById('btn-timer-start').addEventListener('click', toggleLunchTimer);
  document.getElementById('btn-timer-reset').addEventListener('click', resetLunchTimer);
  document.getElementById('btn-timer-apply').addEventListener('click', () => {
    const mins = Math.max(1, Math.round(state.lunchTimer.elapsedSec / 60));
    const log = getLogForDate(state.selectedDate);
    log.durationMin = String(mins);
    persistCurrentLog(log);
    document.getElementById('input-duration').value = log.durationMin;
    showToast(`소요 시간 ${mins}분이 오늘 기록에 반영되었습니다.`);
  });
  document.querySelectorAll('.rest-preset').forEach((btn) => {
    btn.addEventListener('click', () => startRestTimer(Number(btn.dataset.sec)));
  });
  document.getElementById('btn-rest-stop').addEventListener('click', stopRestTimer);

  // Hero & Selector Row delegation
  document.getElementById('session-hero').addEventListener('click', (e) => {
    const routineBtn = e.target.closest('[data-routine]');
    if (routineBtn) {
      const rid = routineBtn.dataset.routine;
      const log = getLogForDate(state.selectedDate);
      log.mode = 'strength';
      log.routineId = rid;
      log.exercises = buildStrengthExercises(rid);
      log.completed = false;
      persistCurrentLog(log);
      renderAll();
      showToast(`${STRENGTH_ROUTINES[rid].shortLabel} 루틴으로 전환했습니다.`);
      return;
    }

    const swimIdBtn = e.target.closest('[data-swim-id]');
    if (swimIdBtn) {
      const sid = swimIdBtn.dataset.swimId;
      const log = getLogForDate(state.selectedDate);
      const defPreset = SWIM_PROGRAMS[sid].defaultPreset;
      log.mode = 'swim';
      log.swimId = sid;
      log.preset = defPreset;
      log.blocks = buildSwimBlocks(sid, defPreset);
      log.completed = false;
      persistCurrentLog(log);
      renderAll();
      showToast(`${SWIM_PROGRAMS[sid].shortLabel} 프로그램으로 전환했습니다.`);
      return;
    }

    const presetBtn = e.target.closest('[data-swim-preset]');
    if (presetBtn) {
      const pkey = presetBtn.dataset.swimPreset;
      const log = getLogForDate(state.selectedDate);
      log.preset = pkey;
      log.blocks = buildSwimBlocks(log.swimId || 'tuesday', pkey);
      log.completed = false;
      persistCurrentLog(log);
      renderAll();
      showToast(`${Number(pkey).toLocaleString()}m 프리셋을 적용했습니다.`);
      return;
    }

    if (e.target.closest('#btn-switch-to-swim')) {
      const log = getLogForDate(state.selectedDate);
      const sid = state.selectedDate.getDay() === 4 ? 'thursday' : 'tuesday';
      const defPreset = SWIM_PROGRAMS[sid].defaultPreset;
      log.mode = 'swim';
      log.swimId = sid;
      log.preset = defPreset;
      log.blocks = buildSwimBlocks(sid, defPreset);
      log.completed = false;
      persistCurrentLog(log);
      renderAll();
      return;
    }

    if (e.target.closest('#btn-switch-to-strength')) {
      const log = getLogForDate(state.selectedDate);
      log.mode = 'strength';
      log.routineId = log.routineId || 'frontA';
      log.exercises = buildStrengthExercises(log.routineId);
      log.completed = false;
      persistCurrentLog(log);
      renderAll();
      return;
    }

    if (e.target.closest('#btn-add-ex-top')) {
      const log = getLogForDate(state.selectedDate);
      const r = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
      openCatalogModal(null, r.split);
    }
  });

  // Main Workout Content delegation (Strength & Swim & Rest)
  const contentEl = document.getElementById('workout-content');
  contentEl.addEventListener('click', (e) => {
    const log = getLogForDate(state.selectedDate);

    // Quick start from Rest Day
    const quick = e.target.closest('[data-quick-start]');
    if (quick) {
      const val = quick.dataset.quickStart;
      if (val === 'frontA' || val === 'backA') {
        log.mode = 'strength';
        log.routineId = val;
        log.exercises = buildStrengthExercises(val);
      } else {
        const sid = val === 'swim-thu' ? 'thursday' : 'tuesday';
        const p = SWIM_PROGRAMS[sid].defaultPreset;
        log.mode = 'swim';
        log.swimId = sid;
        log.preset = p;
        log.blocks = buildSwimBlocks(sid, p);
      }
      persistCurrentLog(log);
      renderAll();
      return;
    }

    // Rest timer shortcut
    const restBtn = e.target.closest('[data-start-rest]');
    if (restBtn) {
      const sec = Number(restBtn.dataset.startRest);
      startRestTimer(sec);
      showToast(`⏱ ${sec}초 휴식 타이머가 시작되었습니다.`);
      return;
    }

    // Image preview
    const previewBtn = e.target.closest('[data-preview-ex]');
    if (previewBtn) {
      const ex = EXERCISE_BY_ID[previewBtn.dataset.previewEx];
      if (ex) {
        document.getElementById('img-modal-title').textContent = `${ex.name} (${ex.muscle})`;
        document.getElementById('img-modal-src').src = ex.image;
        document.getElementById('img-modal-src').alt = ex.name;
        document.getElementById('img-modal-tip').textContent = `💡 ${ex.tip}`;
        document.getElementById('img-modal').classList.remove('hidden');
      }
      return;
    }

    // Edit YouTube URL
    const ytBtn = e.target.closest('[data-edit-yt]');
    if (ytBtn) {
      const exId = ytBtn.dataset.editYt;
      const ex = EXERCISE_BY_ID[exId];
      if (!ex) return;
      state.ytEditExerciseId = exId;
      document.getElementById('yt-modal-ex-name').textContent = ex.name;
      document.getElementById('yt-url-input').value = state.customYoutube[exId] || '';
      document.getElementById('yt-modal').classList.remove('hidden');
      return;
    }

    // Swap exercise
    const swapBtn = e.target.closest('[data-swap-ex]');
    if (swapBtn) {
      const idx = Number(swapBtn.dataset.swapEx);
      const curEx = EXERCISE_BY_ID[log.exercises[idx]?.exerciseId];
      openCatalogModal(idx, curEx?.split || 'all');
      return;
    }

    // Remove exercise
    const remExBtn = e.target.closest('[data-remove-ex]');
    if (remExBtn) {
      const idx = Number(remExBtn.dataset.removeEx);
      log.exercises.splice(idx, 1);
      persistCurrentLog(log);
      renderAll();
      showToast('종목을 제거했습니다.');
      return;
    }

    // Add set
    const addSetBtn = e.target.closest('[data-add-set]');
    if (addSetBtn) {
      const idx = Number(addSetBtn.dataset.addSet);
      const sets = log.exercises[idx].sets;
      const last = sets[sets.length - 1] || { targetReps: '8~12', weight: '', reps: '' };
      sets.push({ targetReps: last.targetReps, weight: last.weight, reps: '', done: false });
      persistCurrentLog(log);
      renderAll();
      return;
    }

    // Remove set
    const remSetBtn = e.target.closest('[data-remove-set]');
    if (remSetBtn) {
      const idx = Number(remSetBtn.dataset.removeSet);
      if (log.exercises[idx].sets.length > 1) {
        log.exercises[idx].sets.pop();
        persistCurrentLog(log);
        renderAll();
      }
      return;
    }

    // Toggle strength set check
    const setCheckBtn = e.target.closest('[data-toggle-set]');
    if (setCheckBtn) {
      const [exIdx, setIdx] = setCheckBtn.dataset.toggleSet.split(':').map(Number);
      const targetSet = log.exercises[exIdx]?.sets[setIdx];
      if (!targetSet) return;
      targetSet.done = !targetSet.done;
      const prog = getLogProgress(log);
      if (prog.total > 0 && prog.done === prog.total) {
        log.completed = true;
        showToast('🎉 모든 세트를 완료했습니다!');
      }
      persistCurrentLog(log);
      renderAll();
      return;
    }

    // Toggle swim block check
    const swimCheckBtn = e.target.closest('[data-toggle-swim]');
    if (swimCheckBtn) {
      const idx = Number(swimCheckBtn.dataset.toggleSwim);
      const block = log.blocks?.[idx];
      if (!block) return;
      block.done = !block.done;
      const prog = getLogProgress(log);
      if (prog.total > 0 && prog.done === prog.total) {
        log.completed = true;
        showToast('🏊‍♂️ 오늘 수영 목표 거리를 모두 완주했습니다!');
      }
      persistCurrentLog(log);
      renderAll();
    }
  });

  // Strength set inputs & Swim note inputs
  contentEl.addEventListener('input', (e) => {
    const log = getLogForDate(state.selectedDate);
    if (e.target.matches('[data-set-field]')) {
      const exIdx = Number(e.target.dataset.exIdx);
      const setIdx = Number(e.target.dataset.setIdx);
      const field = e.target.dataset.setField;
      if (log.exercises?.[exIdx]?.sets?.[setIdx]) {
        log.exercises[exIdx].sets[setIdx][field] = e.target.value;
        persistCurrentLog(log);
      }
    } else if (e.target.matches('[data-swim-note]')) {
      const idx = Number(e.target.dataset.swimNote);
      if (log.blocks?.[idx]) {
        log.blocks[idx].note = e.target.value;
        persistCurrentLog(log);
      }
    }
  });

  // Footer log actions
  document.getElementById('log-add-actions').addEventListener('click', (e) => {
    if (e.target.closest('#btn-add-ex-bottom')) {
      const log = getLogForDate(state.selectedDate);
      const r = STRENGTH_ROUTINES[log.routineId] || STRENGTH_ROUTINES.frontA;
      openCatalogModal(null, r.split);
    } else if (e.target.closest('#btn-swim-check-all')) {
      const log = getLogForDate(state.selectedDate);
      if (log.mode === 'swim') {
        log.blocks.forEach((b) => (b.done = true));
        log.completed = true;
        persistCurrentLog(log);
        renderAll();
        showToast('🏊‍♂️ 전체 수영 세트를 완료 처리했습니다!');
      }
    }
  });

  // Daily duration / RPE / Memo inputs
  ['input-duration', 'select-rpe', 'input-memo'].forEach((id) => {
    document.getElementById(id).addEventListener('input', () => {
      const log = getLogForDate(state.selectedDate);
      log.durationMin = document.getElementById('input-duration').value;
      log.rpe = document.getElementById('select-rpe').value;
      log.memo = document.getElementById('input-memo').value;
      persistCurrentLog(log);
    });
  });

  document.getElementById('btn-complete-day').addEventListener('click', () => {
    const log = getLogForDate(state.selectedDate);
    log.completed = !log.completed;
    persistCurrentLog(log);
    renderAll();
    showToast(log.completed ? '✅ 오늘 점심운동 완료!' : '완료 체크를 해제했습니다.');
  });

  document.getElementById('btn-reset-day').addEventListener('click', () => {
    if (!confirm('이 날짜의 운동 기록을 기본 루틴으로 초기화할까요?')) return;
    const key = formatDateKey(state.selectedDate);
    delete state.logs[key];
    saveJSON(STORAGE_KEYS.LOGS, state.logs);
    renderAll();
    showToast('오늘 기록을 초기화했습니다.');
  });

  // Catalog Modal events
  document.getElementById('catalog-search').addEventListener('input', (e) => {
    state.catalogQuery = e.target.value;
    renderCatalogGrid();
  });

  document.getElementById('catalog-filters').addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    state.catalogFilter = pill.dataset.filter;
    document.querySelectorAll('#catalog-filters .filter-pill').forEach((b) =>
      b.classList.toggle('active', b === pill)
    );
    renderCatalogGrid();
  });

  document.getElementById('catalog-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-catalog]');
    if (!btn) return;
    const exId = btn.dataset.pickCatalog;
    const ex = EXERCISE_BY_ID[exId];
    if (!ex) return;

    const log = getLogForDate(state.selectedDate);
    if (log.mode !== 'strength') {
      log.mode = 'strength';
      log.routineId = ex.split === 'back' ? 'backA' : 'frontA';
      log.exercises = [];
    }

    const newItem = {
      exerciseId: ex.id,
      sets: ex.defaultSets.map((s) => ({ ...s })),
    };

    if (state.catalogSwapIndex !== null && log.exercises[state.catalogSwapIndex]) {
      log.exercises[state.catalogSwapIndex] = newItem;
      showToast(`'${ex.name}' 종목으로 교체했습니다.`);
    } else {
      log.exercises.push(newItem);
      showToast(`'${ex.name}' 종목을 오늘 루틴에 추가했습니다.`);
    }

    persistCurrentLog(log);
    document.getElementById('catalog-modal').classList.add('hidden');
    renderAll();
  });

  // YouTube Modal save/reset
  document.getElementById('btn-yt-save').addEventListener('click', () => {
    const exId = state.ytEditExerciseId;
    if (!exId) return;
    const url = document.getElementById('yt-url-input').value.trim();
    if (url) {
      state.customYoutube[exId] = url;
    } else {
      delete state.customYoutube[exId];
    }
    saveJSON(STORAGE_KEYS.YOUTUBE, state.customYoutube);
    document.getElementById('yt-modal').classList.add('hidden');
    renderMainSession();
    showToast('유튜브 링크를 저장했습니다.');
  });

  document.getElementById('btn-yt-reset').addEventListener('click', () => {
    const exId = state.ytEditExerciseId;
    if (!exId) return;
    delete state.customYoutube[exId];
    saveJSON(STORAGE_KEYS.YOUTUBE, state.customYoutube);
    document.getElementById('yt-url-input').value = '';
    document.getElementById('yt-modal').classList.add('hidden');
    renderMainSession();
    showToast('기본 유튜브 검색 링크로 복원했습니다.');
  });

  // Close Modals
  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => {
      document.getElementById(el.dataset.close).classList.add('hidden');
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      ['catalog-modal', 'yt-modal', 'img-modal'].forEach((id) =>
        document.getElementById(id).classList.add('hidden')
      );
    }
  });

  // Backup Export / Import
  document.getElementById('btn-export-json').addEventListener('click', () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      logs: state.logs,
      customYoutube: state.customYoutube,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lunch-workout-backup-${formatDateKey(getTodayDateObj())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('운동 기록 백업 파일을 저장했습니다.');
  });

  document.getElementById('btn-import-json').addEventListener('click', () => {
    document.getElementById('input-import-file').click();
  });

  document.getElementById('input-import-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed.logs) {
          state.logs = { ...state.logs, ...parsed.logs };
          saveJSON(STORAGE_KEYS.LOGS, state.logs);
        }
        if (parsed.customYoutube) {
          state.customYoutube = { ...state.customYoutube, ...parsed.customYoutube };
          saveJSON(STORAGE_KEYS.YOUTUBE, state.customYoutube);
        }
        renderAll();
        showToast('백업 데이터를 성공적으로 불러왔습니다.');
      } catch {
        showToast('올바른 JSON 백업 파일이 아닙니다.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });
}

// ==================== Bootstrap ====================
initTheme();
bindEvents();
updateLunchTimerUI();
renderAll();
