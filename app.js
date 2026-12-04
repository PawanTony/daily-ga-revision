(() => {
  const STORAGE_KEY = 'ga_revision_hub_v2';
  const DAILY_GOAL = 10;
  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
  let hasServerApi = false;

  function todayStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function defaultState() {
    return { cardProgress: {}, wrongMcqs: [], dailyLog: {}, customCards: [], theme: 'light', localPin: null };
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('ga_revision_hub_v1');
      if (raw) {
        const p = JSON.parse(raw);
        return {
          cardProgress: p.cardProgress || {},
          wrongMcqs: Array.isArray(p.wrongMcqs) ? p.wrongMcqs : [],
          dailyLog: p.dailyLog || {},
          customCards: Array.isArray(p.customCards) ? p.customCards : [],
          theme: p.theme === 'dark' ? 'dark' : 'light',
          localPin: p.localPin || null
        };
      }
    } catch (_) {}
    return defaultState();
  }

  let state = loadLocalState();
  let syncTimer = null;

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (hasServerApi) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state })
        }).catch(() => {});
      }, 250);
    }
  }

  async function initServerSync() {
    if (isHttp) {
      try {
        const hRes = await fetch('/api/health');
        if (hRes.ok) {
          const hData = await hRes.json();
          if (hData && hData.ok) hasServerApi = true;
        }
      } catch (_) {}
    }

    if (!hasServerApi) {
      if (state.localPin) {
        document.getElementById('pinLockOverlay').classList.remove('hidden');
      }
      if (isHttp) await loadStaticDigestJson();
      return;
    }

    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data = await res.json();
      if (data.hasPin) {
        document.getElementById('pinLockOverlay').classList.remove('hidden');
      }
      if (data.settings) {
        digestState.settings = data.settings;
        syncSettingsUI();
      }
      if (data.state) {
        state = { ...defaultState(), ...data.state };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        applyTheme();
        renderStats();
        renderDailyView();
      }
      await loadDigest(todayStr(), true);
    } catch (_) {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const btn = document.getElementById('themeToggle');
    if (btn) btn.textContent = state.theme === 'dark' ? '☀️' : '🌙';
  }
  applyTheme();

  // PIN Unlock Form
  document.getElementById('pinUnlockForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pin = document.getElementById('pinUnlockInput').value.trim();
    const errEl = document.getElementById('pinUnlockError');
    if (hasServerApi) {
      try {
        const res = await fetch('/api/pin/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin })
        });
        const data = await res.json();
        if (data.ok) {
          document.getElementById('pinLockOverlay').classList.add('hidden');
          errEl.textContent = '';
          return;
        }
      } catch (_) {}
    } else if (state.localPin === pin) {
      document.getElementById('pinLockOverlay').classList.add('hidden');
      errEl.textContent = '';
      return;
    }
    errEl.textContent = 'Incorrect PIN. Try again.';
  });

  // Combined Cards & MCQs (Current Affairs + Extra Modules + Static GK + Custom)
  function getBuiltInCards() {
    const ca = window.GA_DATA?.cards || [];
    const ex = window.EXTRA_MODULES_DATA?.cards || [];
    const st = window.STATIC_GK_DATA?.cards || [];
    return [...ca, ...ex, ...st];
  }

  function getAllCards() {
    return [...getBuiltInCards(), ...state.customCards];
  }

  function getAllMcqs() {
    const ca = window.GA_DATA?.mcqs || [];
    const ex = window.EXTRA_MODULES_DATA?.mcqs || [];
    const st = window.STATIC_GK_DATA?.mcqs || [];
    return [...ca, ...ex, ...st];
  }

  let activeExam = 'ALL';
  let activeView = 'daily';

  function matchesExam(item) {
    if (activeExam === 'ALL') return true;
    return Array.isArray(item.exams) && item.exams.includes(activeExam);
  }

  function isCardDue(card) {
    const p = state.cardProgress[card.id];
    if (!p) return true;
    if (p.status === 'hard') return true;
    return !p.nextDue || p.nextDue <= todayStr();
  }

  function logReview(count = 1) {
    const t = todayStr();
    state.dailyLog[t] = (state.dailyLog[t] || 0) + count;
    saveState();
    renderStats();
    renderDailyView();
  }

  function computeStreak() {
    let streak = 0;
    let offset = 0;
    if ((state.dailyLog[todayStr(0)] || 0) === 0 && (state.dailyLog[todayStr(-1)] || 0) > 0) {
      offset = -1;
    }
    while ((state.dailyLog[todayStr(offset)] || 0) > 0) {
      streak++;
      offset--;
    }
    return streak;
  }

  function renderStats() {
    const cards = getAllCards().filter(matchesExam);
    const mastered = cards.filter(c => state.cardProgress[c.id]?.status === 'mastered').length;
    const due = cards.filter(isCardDue).length;
    const streak = computeStreak();

    document.getElementById('streakPill').textContent = `🔥 ${streak}-Day Streak`;
    document.getElementById('masteredPill').textContent = `✅ ${mastered} / ${cards.length} Mastered`;
    document.getElementById('duePill').textContent = `⏳ ${due} Due Today`;
    document.getElementById('wrongCountBadge').textContent = state.wrongMcqs.length;
  }

  // --- VIEW SWITCHING ---
  function switchView(viewName) {
    activeView = viewName;
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view').forEach(sec => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });
    if (viewName === 'daily') renderDailyView();
    if (viewName === 'study') renderStudyView();
    if (viewName === 'digest') renderDigestView();
    if (viewName === 'flashcards') renderFlashcard();
    if (viewName === 'quiz' && !quizState.questions.length) startQuiz();
    if (viewName === 'custom') renderCustomView();
  }

  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('examFilter').addEventListener('change', e => {
    activeExam = e.target.value;
    fcIndex = 0;
    fcFlipped = false;
    renderStats();
    renderDailyView();
    renderFlashcard();
    if (activeView === 'study') renderStudyView();
    if (activeView === 'digest') renderDigestView();
    if (activeView === 'quiz') startQuiz();
  });

  document.getElementById('themeToggle').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    saveState();
    applyTheme();
  });

  // --- DAILY CAPSULE VIEW ---
  function renderDailyView() {
    const today = todayStr();
    document.getElementById('todayDateTag').textContent = new Date().toLocaleDateString('en-IN', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    });
    document.getElementById('dataUpdatedBadge').textContent = `Baseline: ${window.GA_DATA.lastUpdated}`;

    const doneToday = state.dailyLog[today] || 0;
    const pct = Math.min(100, Math.round((doneToday / DAILY_GOAL) * 100));
    document.getElementById('dailyGoalPct').textContent = `${pct}%`;
    document.getElementById('dailyGoalText').textContent = `${doneToday} / ${DAILY_GOAL} reviews today`;
    document.getElementById('dailyProgressFill').style.width = `${pct}%`;

    const cards = getAllCards().filter(matchesExam);
    const priority = [...cards].sort((a, b) => {
      const dueA = isCardDue(a) ? 0 : 1;
      const dueB = isCardDue(b) ? 0 : 1;
      if (dueA !== dueB) return dueA - dueB;
      const rank = { hard: 0, undefined: 1, good: 2, mastered: 3 };
      return (rank[state.cardProgress[a.id]?.status] ?? 1) - (rank[state.cardProgress[b.id]?.status] ?? 1);
    }).slice(0, 6);

    const listEl = document.getElementById('dailyCardsList');
    if (priority.length === 0) {
      listEl.innerHTML = `<p class="muted small">No cards match the current exam filter.</p>`;
    } else {
      listEl.innerHTML = priority.map(c => {
        const st = state.cardProgress[c.id]?.status || 'new';
        const badgeCls = st === 'mastered' ? 'tag-green' : st === 'hard' ? 'tag-amber' : 'tag-blue';
        return `
          <div class="mini-item">
            <div>
              <div class="mini-item-title">${esc(c.front)}</div>
              <div class="mini-item-sub">${esc(c.category)} • ${esc(c.subtopic)}</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="tag ${badgeCls}">${esc(st.toUpperCase())}</span>
              <button class="btn btn-ghost btn-sm" data-open-card="${esc(c.id)}">Open</button>
            </div>
          </div>
        `;
      }).join('');
      listEl.querySelectorAll('[data-open-card]').forEach(b => {
        b.addEventListener('click', () => openSpecificCard(b.getAttribute('data-open-card')));
      });
    }

    const categories = ['Government Schemes', 'Recent Appointments', 'Banking & Budget', 'Awards, Indices & Summits', 'Static GK', 'Custom Notes'];
    const bdEl = document.getElementById('topicBreakdown');
    bdEl.innerHTML = categories.map(cat => {
      const catCards = cards.filter(c => c.category === cat);
      const catMastered = catCards.filter(c => state.cardProgress[c.id]?.status === 'mastered').length;
      const catPct = catCards.length ? Math.round((catMastered / catCards.length) * 100) : 0;
      return `
        <div class="breakdown-row">
          <div class="breakdown-head">
            <span>${esc(cat)}</span>
            <span class="muted">${catMastered} / ${catCards.length} mastered (${catPct}%)</span>
          </div>
          <div class="progress-track" style="margin:0;height:8px;">
            <div class="progress-fill" style="width:${catPct}%"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  document.getElementById('goStudyHubBtn').addEventListener('click', () => {
    switchView('study');
  });

  document.getElementById('goDigestBtn').addEventListener('click', () => {
    switchView('digest');
    if (hasServerApi && !digestState.current) collectNewsNow();
  });

  document.getElementById('startDueCardsBtn').addEventListener('click', () => {
    document.getElementById('fcCategory').value = 'ALL';
    document.getElementById('fcDueOnly').checked = true;
    fcIndex = 0;
    fcFlipped = false;
    switchView('flashcards');
  });

  document.getElementById('startMixedTestBtn').addEventListener('click', () => {
    document.getElementById('quizMode').value = 'MIXED';
    document.getElementById('quizLength').value = '10';
    document.getElementById('quizWrongOnly').checked = false;
    switchView('quiz');
    startQuiz();
  });

  // --- STUDY & PRACTICE BY SUB-SECTION ---
  let studyState = {
    activeSectionId: 'schemes',
    mode: 'read', // 'read' | 'practice'
    quiz: { questions: [], current: 0, score: 0, answered: false, selected: null }
  };

  function getSectionMcqs(sec) {
    return getAllMcqs().filter(q => sec.mcqFilter(q) && matchesExam(q));
  }

  function startSectionPractice(sec) {
    const pool = shuffle(getSectionMcqs(sec));
    studyState.mode = 'practice';
    studyState.quiz = { questions: pool, current: 0, score: 0, answered: false, selected: null };
    renderStudyView();
  }

  function renderStudyView() {
    const sections = window.STUDY_SECTIONS || [];
    const tabsEl = document.getElementById('studySectionTabs');
    const containerEl = document.getElementById('studySectionContainer');
    if (!sections.length || !tabsEl || !containerEl) return;

    const currentSec = sections.find(s => s.id === studyState.activeSectionId) || sections[0];
    studyState.activeSectionId = currentSec.id;

    tabsEl.innerHTML = sections.map(s => {
      const qCount = getSectionMcqs(s).length;
      const isAct = s.id === currentSec.id;
      return `<button class="section-pill-btn ${isAct ? 'active' : ''}" data-sec-id="${esc(s.id)}">${esc(s.title)} (${qCount} Qs)</button>`;
    }).join('');

    tabsEl.querySelectorAll('[data-sec-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        studyState.activeSectionId = btn.getAttribute('data-sec-id');
        studyState.mode = 'read';
        renderStudyView();
      });
    });

    const secMcqs = getSectionMcqs(currentSec);
    const headerHtml = `
      <div class="card study-header-card">
        <div style="flex:1;min-width:250px;">
          <div style="margin-bottom:6px;">
            ${currentSec.exams.map(e => `<span class="tag tag-amber">${esc(e)}</span>`).join(' ')}
          </div>
          <h2 style="margin:0 0 4px 0;font-size:1.25rem;">${esc(currentSec.title)}</h2>
          <p class="muted small" style="margin:0;">${esc(currentSec.subtitle)}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <button class="btn btn-sm ${studyState.mode === 'read' ? 'btn-primary' : 'btn-ghost'}" id="studyModeReadBtn">📖 Read in Detail</button>
          <button class="btn btn-sm ${studyState.mode === 'practice' ? 'btn-primary' : 'btn-secondary'}" id="studyModePracticeBtn">📝 Practice ${secMcqs.length} Qs</button>
          <button class="btn btn-sm btn-ghost" id="studyGoFcBtn">🃏 Flashcards</button>
        </div>
      </div>
    `;

    if (studyState.mode === 'read') {
      const blocksHtml = currentSec.blocks.map(b => {
        if (b.type === 'callout') {
          const cls = b.kind === 'IMPORTANT' ? 'important' : 'tip';
          return `
            <div class="study-callout ${cls}">
              <div style="font-weight:700;margin-bottom:4px;">${esc(b.title)}</div>
              <div>${esc(b.text)}</div>
            </div>
          `;
        }
        if (b.type === 'table') {
          return `
            <div class="card study-block">
              <h3>${esc(b.heading)}</h3>
              <div class="table-wrap">
                <table>
                  <thead><tr>${b.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
                  <tbody>
                    ${b.rows.map(r => `<tr>${r.map((c, idx) => `<td>${idx === 0 ? `<strong>${esc(c)}</strong>` : esc(c)}</td>`).join('')}</tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;
        }
        if (b.type === 'list') {
          return `
            <div class="card study-block">
              <h3>${esc(b.heading)}</h3>
              <ul class="study-list">
                ${b.items.map(it => {
                  const colon = it.indexOf(':');
                  if (colon > 0 && colon < 70) {
                    return `<li><strong>${esc(it.slice(0, colon + 1))}</strong>${esc(it.slice(colon + 1))}</li>`;
                  }
                  return `<li>${esc(it)}</li>`;
                }).join('')}
              </ul>
            </div>
          `;
        }
        return '';
      }).join('');

      const bottomCta = `
        <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:var(--primary-soft);">
          <div>
            <strong>Finished reading ${esc(currentSec.title)}?</strong>
            <div class="muted small">Test your recall immediately with ${secMcqs.length} targeted MCQs from this section.</div>
          </div>
          <button class="btn btn-primary" id="studyBottomPracticeBtn">Start ${esc(currentSec.title)} Practice →</button>
        </div>
      `;

      containerEl.innerHTML = headerHtml + blocksHtml + bottomCta;
      document.getElementById('studyBottomPracticeBtn')?.addEventListener('click', () => startSectionPractice(currentSec));
    } else {
      // Practice Mode inside the section
      const sq = studyState.quiz;
      let practiceHtml = '';
      if (!sq.questions.length) {
        practiceHtml = `
          <div class="card" style="text-align:center;padding:24px;">
            <h3>No questions match your current top-bar Exam Filter</h3>
            <p class="muted">Switch the top-bar Exam Filter to "All Exams" to practice all questions in this section.</p>
            <button class="btn btn-primary" id="studyBackReadBtn">← Back to Reading Notes</button>
          </div>
        `;
      } else if (sq.current >= sq.questions.length) {
        const acc = Math.round((sq.score / sq.questions.length) * 100);
        practiceHtml = `
          <div class="card quiz-card" style="text-align:center;padding:24px;">
            <span class="tag tag-green">${esc(currentSec.title)} Practice Complete</span>
            <h2 style="margin:10px 0;">Score: ${sq.score} / ${sq.questions.length} (${acc}%)</h2>
            <p class="muted">Any missed questions were automatically added to your Mistake Bank.</p>
            <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:14px;">
              <button class="btn btn-primary" id="studyRetryBtn">Practice Again</button>
              <button class="btn btn-ghost" id="studyBackReadBtn">📖 Review Notes Again</button>
            </div>
          </div>
        `;
      } else {
        const q = sq.questions[sq.current];
        practiceHtml = `
          <div class="card quiz-card">
            <div class="panel-header">
              <div>
                <span class="tag tag-blue">${esc(currentSec.title)}</span>
                ${q.exams.map(e => `<span class="tag tag-amber">${esc(e)}</span>`).join(' ')}
              </div>
              <span class="muted small">Question ${sq.current + 1} / ${sq.questions.length} • Score: ${sq.score}</span>
            </div>
            <h3 style="margin:10px 0;">${esc(q.question)}</h3>
            <div class="quiz-options">
              ${q.options.map((opt, idx) => {
                let cls = 'quiz-option';
                if (sq.answered) {
                  if (idx === q.answer) cls += ' correct';
                  else if (idx === sq.selected) cls += ' wrong';
                }
                return `<button class="${cls}" data-sec-opt="${idx}" ${sq.answered ? 'disabled' : ''}>${String.fromCharCode(65 + idx)}. ${esc(opt)}</button>`;
              }).join('')}
            </div>
            ${sq.answered ? `
              <div class="quiz-exp">
                <strong>${sq.selected === q.answer ? '✅ Correct!' : '❌ Incorrect.'}</strong> ${esc(q.explanation)}
              </div>
              <div style="display:flex;justify-content:space-between;gap:10px;">
                <button class="btn btn-ghost btn-sm" id="studyBackReadBtn">← Back to Notes</button>
                <button class="btn btn-primary" id="studyNextQBtn">${sq.current + 1 === sq.questions.length ? 'Finish Section Practice' : 'Next Question →'}</button>
              </div>
            ` : ''}
          </div>
        `;
      }
      containerEl.innerHTML = headerHtml + practiceHtml;

      containerEl.querySelectorAll('[data-sec-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.secOpt, 10);
          const q = sq.questions[sq.current];
          sq.answered = true;
          sq.selected = idx;
          if (idx === q.answer) {
            sq.score++;
            state.wrongMcqs = state.wrongMcqs.filter(id => id !== q.id);
          } else if (!state.wrongMcqs.includes(q.id)) {
            state.wrongMcqs.push(q.id);
          }
          saveState();
          logReview(1);
          renderStudyView();
        });
      });

      document.getElementById('studyNextQBtn')?.addEventListener('click', () => {
        sq.current++;
        sq.answered = false;
        sq.selected = null;
        renderStudyView();
      });
      document.getElementById('studyRetryBtn')?.addEventListener('click', () => startSectionPractice(currentSec));
      document.getElementById('studyBackReadBtn')?.addEventListener('click', () => {
        studyState.mode = 'read';
        renderStudyView();
      });
    }

    document.getElementById('studyModeReadBtn')?.addEventListener('click', () => {
      studyState.mode = 'read';
      renderStudyView();
    });
    document.getElementById('studyModePracticeBtn')?.addEventListener('click', () => startSectionPractice(currentSec));
    document.getElementById('studyGoFcBtn')?.addEventListener('click', () => {
      document.getElementById('fcCategory').value = currentSec.flashcardCategory;
      document.getElementById('fcDueOnly').checked = false;
      fcIndex = 0;
      fcFlipped = false;
      switchView('flashcards');
    });
  }

  // --- WORLD & INDIA DAILY DIGEST (EXAM-ONLY FILTERED) ---
  let digestState = {
    availableDates: [],
    current: null,
    loading: false,
    settings: {
      examOnly: true,
      targetExams: ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2']
    }
  };

  function syncSettingsUI() {
    const toggle = document.getElementById('examOnlyToggle');
    if (toggle) toggle.checked = Boolean(digestState.settings.examOnly);
    document.querySelectorAll('.target-exam-cb').forEach(cb => {
      cb.checked = digestState.settings.targetExams.includes(cb.value);
    });
  }

  let staticDigestsCache = {};

  async function loadStaticDigestJson(selectedDate = null) {
    if (!isHttp) return;
    try {
      const res = await fetch(`./daily_digest.json?t=${Date.now()}`);
      if (!res.ok) return;
      const data = await res.json();
      staticDigestsCache = data.digests || {};
      digestState.availableDates = data.availableDates || Object.keys(staticDigestsCache).sort().reverse();
      const targetDate = selectedDate || digestState.availableDates[0] || todayStr();
      digestState.current = staticDigestsCache[targetDate] || null;
      if (activeView === 'digest') renderDigestView();
    } catch (_) {}
  }

  async function saveCollectorSettings() {
    const examOnly = document.getElementById('examOnlyToggle').checked;
    const selected = Array.from(document.querySelectorAll('.target-exam-cb'))
      .filter(cb => cb.checked)
      .map(cb => cb.value);
    const targetExams = selected.length > 0 ? selected : ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2'];
    digestState.settings = { examOnly, targetExams };
    syncSettingsUI();
    if (hasServerApi) {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(digestState.settings)
      }).catch(() => {});
    }
  }

  async function loadDigest(date, autoCollectIfEmpty = false) {
    if (!hasServerApi) {
      if (isHttp) {
        if (staticDigestsCache[date]) {
          digestState.current = staticDigestsCache[date];
          if (activeView === 'digest') renderDigestView();
        } else {
          await loadStaticDigestJson(date);
        }
      }
      return;
    }
    try {
      const res = await fetch(`/api/daily-digest?date=${encodeURIComponent(date)}`);
      const data = await res.json();
      digestState.availableDates = data.availableDates || [];
      if (data.settings) {
        digestState.settings = data.settings;
        syncSettingsUI();
      }
      digestState.current = data.digest;
      if (!data.digest && autoCollectIfEmpty) {
        await collectNewsNow();
      } else if (activeView === 'digest') {
        renderDigestView();
      }
    } catch (_) {}
  }

  async function collectNewsNow() {
    await saveCollectorSettings();
    if (!hasServerApi) {
      if (isHttp) {
        digestState.loading = true;
        renderDigestView();
        await loadStaticDigestJson();
        digestState.loading = false;
        renderDigestView();
      } else {
        alert('Open via local server (start_hub.bat) or GitHub Pages to view collected daily news.');
      }
      return;
    }
    digestState.loading = true;
    renderDigestView();
    try {
      const res = await fetch('/api/collect-news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(digestState.settings)
      });
      const data = await res.json();
      if (data.ok) {
        digestState.current = data.digest;
        digestState.availableDates = data.availableDates || [data.digest.date];
      }
    } catch (_) {}
    digestState.loading = false;
    renderDigestView();
  }

  function renderDigestView() {
    const dateSel = document.getElementById('digestDateSelect');
    const dates = digestState.availableDates.length ? digestState.availableDates : [todayStr()];
    dateSel.innerHTML = dates.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    if (digestState.current?.date && dates.includes(digestState.current.date)) {
      dateSel.value = digestState.current.date;
    }

    const statusEl = document.getElementById('digestStatusLine');
    const listEl = document.getElementById('digestList');

    if (!isHttp) {
      statusEl.textContent = 'Running in offline file:// mode. Launch start_hub.bat (or host on GitHub Pages) to load daily news.';
      listEl.innerHTML = `<div class="card"><p class="muted" style="margin:0;">Open via <strong>http://127.0.0.1:3000</strong> or GitHub Pages to view daily exam-filtered Current Affairs.</p></div>`;
      return;
    }

    if (digestState.loading) {
      statusEl.textContent = 'Collecting & filtering headlines strictly for your selected exams…';
      listEl.innerHTML = `<div class="card"><p class="muted" style="margin:0;">Fetching & filtering exam-relevant news…</p></div>`;
      return;
    }

    if (!digestState.current || !digestState.current.items?.length) {
      statusEl.textContent = hasServerApi
        ? 'No exam-relevant digest saved for this date yet. Click "Collect Exam News" above.'
        : 'Static host mode: Run the "Daily Exam Current Affairs Digest" GitHub Action once to populate daily_digest.json.';
      listEl.innerHTML = `<div class="card"><p class="muted" style="margin:0;">${hasServerApi ? 'Click <strong>🔄 Collect Exam News</strong> above to fetch today\'s exam-only headlines.' : 'On GitHub Pages, open your repo → <strong>Actions → Daily Exam Current Affairs Digest → Run workflow</strong> (after that, it updates daily at 7:00 AM IST).'}</p></div>`;
      return;
    }

    const catFilter = document.getElementById('digestCatFilter').value;
    const selectedExams = digestState.settings.targetExams || [];
    const items = digestState.current.items.filter(it => {
      if (catFilter !== 'ALL' && it.category !== catFilter) return false;
      if (activeExam !== 'ALL' && Array.isArray(it.exams) && !it.exams.includes(activeExam)) return false;
      if (digestState.settings.examOnly && selectedExams.length > 0 && Array.isArray(it.exams)) {
        if (!it.exams.some(ex => selectedExams.includes(ex))) return false;
      }
      return true;
    });
    const okSources = (digestState.current.sourceStatus || []).filter(s => s.ok).length;
    const filteredCount = digestState.current.filteredOut || 0;
    statusEl.textContent = `Showing ${items.length} exam-relevant headlines for ${digestState.current.date} (${filteredCount} non-exam/noise items blocked • ${okSources}/${(digestState.current.sourceStatus || []).length} feeds active).`;

    listEl.innerHTML = items.map(it => {
      const savedId = `news-${it.id}`;
      const isSaved = state.customCards.some(c => c.id === savedId);
      const examTags = (it.exams || []).map(ex => `<span class="tag tag-green">${esc(ex)}</span>`).join(' ');
      return `
        <div class="card" style="padding:14px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
          <div>
            <div style="display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
              <span class="tag tag-blue">${esc(it.category)}</span>
              <span class="tag tag-amber">${esc(it.source)}</span>
            </div>
            <div style="margin-bottom:6px;">${examTags}</div>
            <div style="font-weight:700;font-size:0.95rem;margin-bottom:6px;">${esc(it.title)}</div>
            ${it.summary ? `<p class="muted small" style="margin:0;">${esc(it.summary)}</p>` : ''}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:6px;border-top:1px solid var(--border);">
            ${it.link ? `<a href="${esc(it.link)}" target="_blank" rel="noopener" class="small" style="color:var(--primary);text-decoration:none;font-weight:600;">Read Source ↗</a>` : '<span></span>'}
            <button class="btn btn-sm ${isSaved ? 'btn-ghost' : 'btn-secondary'}" data-save-news="${esc(it.id)}" ${isSaved ? 'disabled' : ''}>
              ${isSaved ? '✓ Saved as Card' : '+ Save Flashcard'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-save-news]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nid = btn.getAttribute('data-save-news');
        const item = digestState.current.items.find(x => x.id === nid);
        if (!item) return;
        state.customCards.unshift({
          id: `news-${item.id}`,
          category: 'Custom Notes',
          subtopic: `${item.category} (${digestState.current.date})`,
          exams: item.exams && item.exams.length ? item.exams : ['SBI / RRB Mains', 'RRB NTPC / SM', 'Group 2'],
          front: item.title,
          prompt: `Recall details from ${item.source} (${digestState.current.date}).`,
          back: {
            keyFact: `${item.source} • ${item.category} (${digestState.current.date})`,
            details: [item.summary || item.title]
          }
        });
        saveState();
        renderStats();
        renderDigestView();
      });
    });
  }

  document.getElementById('collectNewsBtn').addEventListener('click', collectNewsNow);
  document.getElementById('digestCatFilter').addEventListener('change', renderDigestView);
  document.getElementById('digestDateSelect').addEventListener('change', e => loadDigest(e.target.value, false));
  document.getElementById('examOnlyToggle').addEventListener('change', collectNewsNow);
  document.querySelectorAll('.target-exam-cb').forEach(cb => cb.addEventListener('change', collectNewsNow));

  // --- FLASHCARDS ---
  let fcIndex = 0;
  let fcFlipped = false;

  function getFilteredFlashcards() {
    const cat = document.getElementById('fcCategory').value;
    const dueOnly = document.getElementById('fcDueOnly').checked;
    return getAllCards().filter(c => {
      if (!matchesExam(c)) return false;
      if (cat !== 'ALL' && c.category !== cat) return false;
      if (dueOnly && !isCardDue(c)) return false;
      return true;
    });
  }

  function openSpecificCard(cardId) {
    document.getElementById('fcCategory').value = 'ALL';
    document.getElementById('fcDueOnly').checked = false;
    const list = getFilteredFlashcards();
    const idx = list.findIndex(c => c.id === cardId);
    fcIndex = idx >= 0 ? idx : 0;
    fcFlipped = false;
    switchView('flashcards');
  }

  function renderFlashcard() {
    const list = getFilteredFlashcards();
    const stage = document.getElementById('flashcardStage');
    const counter = document.getElementById('fcCounter');

    if (list.length === 0) {
      counter.textContent = '0 cards';
      stage.innerHTML = `
        <div class="card" style="text-align:center;padding:34px;">
          <h3>All caught up! 🎉</h3>
          <p class="muted">No cards match this filter (or all due cards are completed).</p>
          <button class="btn btn-secondary" id="showAllFcBtn">Show All Cards</button>
        </div>
      `;
      document.getElementById('showAllFcBtn')?.addEventListener('click', () => {
        document.getElementById('fcDueOnly').checked = false;
        document.getElementById('fcCategory').value = 'ALL';
        fcIndex = 0;
        renderFlashcard();
      });
      return;
    }

    if (fcIndex >= list.length) fcIndex = 0;
    if (fcIndex < 0) fcIndex = list.length - 1;
    const card = list[fcIndex];
    const prog = state.cardProgress[card.id];
    const statusLabel = prog ? prog.status.toUpperCase() : 'NEW';
    counter.textContent = `Card ${fcIndex + 1} of ${list.length}`;

    stage.innerHTML = `
      <div class="flashcard">
        <div>
          <div class="fc-meta">
            <div>
              <span class="tag tag-blue">${esc(card.category)}</span>
              <span class="muted small"> • ${esc(card.subtopic)}</span>
            </div>
            <div>
              ${card.exams.map(ex => `<span class="tag tag-amber">${esc(ex)}</span>`).join(' ')}
              <span class="tag tag-green">${esc(statusLabel)}</span>
            </div>
          </div>

          <div class="fc-title">${esc(card.front)}</div>
          <p class="muted">${esc(card.prompt || 'Recall key facts, dates, ministries & limits.')}</p>

          ${fcFlipped ? `
            <div class="fc-answer">
              <div class="fc-keyfact">${esc(card.back.keyFact)}</div>
              <ul class="fc-details">
                ${card.back.details.map(d => `<li>${esc(d)}</li>`).join('')}
              </ul>
            </div>
          ` : ''}
        </div>

        <div class="fc-actions">
          <button id="fcFlipBtn" class="btn btn-primary">${fcFlipped ? 'Hide Answer (Space)' : 'Reveal Answer (Space)'}</button>
          ${fcFlipped ? `
            <div class="rate-btns">
              <button class="btn btn-hard btn-sm" data-rate="hard">1: Needs Review</button>
              <button class="btn btn-good btn-sm" data-rate="good">2: Good (+2d)</button>
              <button class="btn btn-easy btn-sm" data-rate="mastered">3: Mastered (+6d)</button>
            </div>
          ` : `<span class="muted small">Tip: Press Space to flip, ←/→ to navigate</span>`}
        </div>
      </div>
    `;

    document.getElementById('fcFlipBtn').addEventListener('click', () => {
      fcFlipped = !fcFlipped;
      renderFlashcard();
    });

    stage.querySelectorAll('[data-rate]').forEach(btn => {
      btn.addEventListener('click', () => rateCurrentCard(card.id, btn.dataset.rate));
    });
  }

  function rateCurrentCard(cardId, rating) {
    const days = rating === 'mastered' ? 6 : rating === 'good' ? 2 : 0;
    const prev = state.cardProgress[cardId] || { reviews: 0 };
    state.cardProgress[cardId] = {
      status: rating,
      nextDue: todayStr(days),
      reviews: prev.reviews + 1
    };
    saveState();
    logReview(1);
    fcFlipped = false;
    const dueOnly = document.getElementById('fcDueOnly').checked;
    if (!dueOnly || rating === 'hard') fcIndex++;
    renderFlashcard();
  }

  document.getElementById('fcCategory').addEventListener('change', () => { fcIndex = 0; fcFlipped = false; renderFlashcard(); });
  document.getElementById('fcDueOnly').addEventListener('change', () => { fcIndex = 0; fcFlipped = false; renderFlashcard(); });
  document.getElementById('fcPrevBtn').addEventListener('click', () => { fcIndex--; fcFlipped = false; renderFlashcard(); });
  document.getElementById('fcNextBtn').addEventListener('click', () => { fcIndex++; fcFlipped = false; renderFlashcard(); });

  // --- STATIC & CURRENT AFFAIRS QUIZ ARENA ---
  let quizState = {
    questions: [],
    current: 0,
    score: 0,
    breakdown: {},
    answered: false,
    selected: null,
    seconds: 0,
    timerId: null
  };

  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function stopQuizTimer() {
    if (quizState.timerId) {
      clearInterval(quizState.timerId);
      quizState.timerId = null;
    }
  }

  function updateTimerUI() {
    const mins = String(Math.floor(quizState.seconds / 60)).padStart(2, '0');
    const secs = String(quizState.seconds % 60).padStart(2, '0');
    document.getElementById('quizTimerPill').textContent = `⏱ ${mins}:${secs}`;
  }

  function startQuiz() {
    stopQuizTimer();
    const mode = document.getElementById('quizMode').value;
    const len = parseInt(document.getElementById('quizLength').value, 10);
    const wrongOnly = document.getElementById('quizWrongOnly').checked;

    let pool = getAllMcqs().filter(q => {
      if (!matchesExam(q)) return false;
      if (mode === 'STATIC' && q.category !== 'Static GK') return false;
      if (mode === 'CURRENT' && q.category === 'Static GK') return false;
      if (wrongOnly && !state.wrongMcqs.includes(q.id)) return false;
      return true;
    });

    pool = shuffle(pool).slice(0, len);
    quizState = {
      questions: pool,
      current: 0,
      score: 0,
      breakdown: {},
      answered: false,
      selected: null,
      seconds: 0,
      timerId: null
    };
    updateTimerUI();
    if (pool.length > 0) {
      quizState.timerId = setInterval(() => {
        quizState.seconds++;
        updateTimerUI();
      }, 1000);
    }
    renderQuiz();
  }

  function renderQuiz() {
    const container = document.getElementById('quizContainer');
    const { questions, current, score, answered, selected, breakdown } = quizState;

    if (questions.length === 0) {
      container.innerHTML = `
        <div style="text-align:center;padding:20px;">
          <h3>No questions match these filters</h3>
          <p class="muted">Try unchecking "Mistake Bank Only" or changing Exam / Test Mode.</p>
          <button class="btn btn-primary" id="resetQuizFilterBtn">Load Mixed Test</button>
        </div>
      `;
      document.getElementById('resetQuizFilterBtn')?.addEventListener('click', () => {
        document.getElementById('quizWrongOnly').checked = false;
        document.getElementById('quizMode').value = 'MIXED';
        startQuiz();
      });
      return;
    }

    if (current >= questions.length) {
      stopQuizTimer();
      const acc = Math.round((score / questions.length) * 100);
      const bdRows = Object.entries(breakdown).map(([cat, stat]) => {
        const p = Math.round((stat.right / stat.total) * 100);
        return `<div class="mini-item"><span><strong>${esc(cat)}</strong></span><span>${stat.right} / ${stat.total} (${p}%)</span></div>`;
      }).join('');
      container.innerHTML = `
        <div style="text-align:center;padding:16px;">
          <span class="tag tag-green">Test Complete</span>
          <h2 style="margin:10px 0;">Score: ${score} / ${questions.length} (${acc}%)</h2>
          <p class="muted">Time taken: ${document.getElementById('quizTimerPill').textContent.replace('⏱ ', '')}</p>
          <div class="mini-list" style="max-width:440px;margin:14px auto;text-align:left;">${bdRows}</div>
          <div style="display:flex;justify-content:center;gap:10px;margin-top:16px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="retakeQuizBtn">Start New Test</button>
            ${state.wrongMcqs.length > 0 ? `<button class="btn btn-secondary" id="retryWrongBtn">Practice Mistake Bank (${state.wrongMcqs.length})</button>` : ''}
          </div>
        </div>
      `;
      document.getElementById('retakeQuizBtn').addEventListener('click', startQuiz);
      document.getElementById('retryWrongBtn')?.addEventListener('click', () => {
        document.getElementById('quizWrongOnly').checked = true;
        startQuiz();
      });
      return;
    }

    const q = questions[current];
    container.innerHTML = `
      <div class="panel-header">
        <div>
          <span class="tag tag-blue">${esc(q.category)}</span>
          ${q.exams.map(e => `<span class="tag tag-amber">${esc(e)}</span>`).join(' ')}
        </div>
        <span class="muted small">Question ${current + 1} / ${questions.length} • Score: ${score}</span>
      </div>
      <h3 style="margin:10px 0;">${esc(q.question)}</h3>
      <div class="quiz-options">
        ${q.options.map((opt, idx) => {
          let cls = 'quiz-option';
          if (answered) {
            if (idx === q.answer) cls += ' correct';
            else if (idx === selected) cls += ' wrong';
          }
          return `<button class="${cls}" data-opt="${idx}" ${answered ? 'disabled' : ''}>${String.fromCharCode(65 + idx)}. ${esc(opt)}</button>`;
        }).join('')}
      </div>
      ${answered ? `
        <div class="quiz-exp">
          <strong>${selected === q.answer ? '✅ Correct!' : '❌ Incorrect.'}</strong> ${esc(q.explanation)}
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button class="btn btn-primary" id="nextQBtn">${current + 1 === questions.length ? 'Finish Test' : 'Next Question →'}</button>
        </div>
      ` : ''}
    `;

    if (!answered) {
      container.querySelectorAll('[data-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.opt, 10);
          quizState.answered = true;
          quizState.selected = idx;
          if (!quizState.breakdown[q.category]) {
            quizState.breakdown[q.category] = { right: 0, total: 0 };
          }
          quizState.breakdown[q.category].total++;
          if (idx === q.answer) {
            quizState.score++;
            quizState.breakdown[q.category].right++;
            state.wrongMcqs = state.wrongMcqs.filter(id => id !== q.id);
          } else if (!state.wrongMcqs.includes(q.id)) {
            state.wrongMcqs.push(q.id);
          }
          saveState();
          logReview(1);
          renderQuiz();
        });
      });
    } else {
      document.getElementById('nextQBtn').addEventListener('click', () => {
        quizState.current++;
        quizState.answered = false;
        quizState.selected = null;
        renderQuiz();
      });
    }
  }

  document.getElementById('newQuizBtn').addEventListener('click', startQuiz);
  document.getElementById('quizMode').addEventListener('change', startQuiz);
  document.getElementById('quizLength').addEventListener('change', startQuiz);
  document.getElementById('quizWrongOnly').addEventListener('change', startQuiz);

  // --- GLOBAL SEARCH ---
  const searchInput = document.getElementById('globalSearch');
  const searchPanel = document.getElementById('searchResultsPanel');

  function runSearch() {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
      searchPanel.classList.add('hidden');
      return;
    }
    const matches = getAllCards().filter(c => {
      const hay = [c.front, c.category, c.subtopic, c.back.keyFact, ...c.back.details].join(' ').toLowerCase();
      return hay.includes(q);
    });
    document.getElementById('searchCount').textContent = matches.length;
    const listEl = document.getElementById('searchResultsList');
    if (matches.length === 0) {
      listEl.innerHTML = `<p class="muted">No matching cards found for "${esc(q)}".</p>`;
    } else {
      listEl.innerHTML = matches.map(c => `
        <div class="card" style="padding:14px;">
          <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <span class="tag tag-blue">${esc(c.category)}</span>
            <button class="btn btn-ghost btn-sm" data-jump-card="${esc(c.id)}">Flashcard</button>
          </div>
          <div style="font-weight:700;margin-bottom:4px;">${esc(c.front)}</div>
          <div class="small" style="color:var(--primary);font-weight:600;margin-bottom:6px;">${esc(c.back.keyFact)}</div>
          <ul class="fc-details small">${c.back.details.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
        </div>
      `).join('');
      listEl.querySelectorAll('[data-jump-card]').forEach(btn => {
        btn.addEventListener('click', () => {
          searchInput.value = '';
          searchPanel.classList.add('hidden');
          openSpecificCard(btn.getAttribute('data-jump-card'));
        });
      });
    }
    searchPanel.classList.remove('hidden');
  }

  searchInput.addEventListener('input', runSearch);
  document.getElementById('clearSearchBtn').addEventListener('click', () => {
    searchInput.value = '';
    searchPanel.classList.add('hidden');
  });

  // --- CUSTOM NOTES, PIN LOCK & BACKUP ---
  const modal = document.getElementById('modalOverlay');
  function openModal() { modal.classList.remove('hidden'); document.getElementById('cFront').focus(); }
  function closeModal() { modal.classList.add('hidden'); document.getElementById('customCardForm').reset(); }

  document.getElementById('addCardBtn').addEventListener('click', openModal);
  document.getElementById('addCardBtn2').addEventListener('click', openModal);
  document.getElementById('closeModalBtn').addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);

  document.getElementById('customCardForm').addEventListener('submit', e => {
    e.preventDefault();
    const front = document.getElementById('cFront').value.trim();
    const prompt = document.getElementById('cPrompt').value.trim() || 'Recall key details.';
    const category = document.getElementById('cCategory').value;
    const exam = document.getElementById('cExam').value;
    const keyFact = document.getElementById('cKeyFact').value.trim();
    const details = document.getElementById('cDetails').value
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean);

    state.customCards.unshift({
      id: `custom-${Date.now()}`,
      category,
      subtopic: 'User Note',
      exams: [exam],
      front,
      prompt,
      back: { keyFact, details }
    });
    saveState();
    closeModal();
    renderStats();
    renderCustomView();
    renderDailyView();
  });

  document.getElementById('pinSetForm').addEventListener('submit', async e => {
    e.preventDefault();
    const currentPin = document.getElementById('pinCurrentInput').value.trim();
    const newPin = document.getElementById('pinNewInput').value.trim();
    const msg = document.getElementById('pinStatusMsg');

    if (hasServerApi) {
      try {
        const res = await fetch('/api/pin/set', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPin, newPin })
        });
        const data = await res.json();
        if (!res.ok) {
          msg.textContent = data.error || 'Failed to update PIN.';
          return;
        }
        msg.textContent = data.hasPin ? 'PIN lock enabled!' : 'PIN lock removed.';
        document.getElementById('pinSetForm').reset();
        return;
      } catch (_) {}
    }

    if (state.localPin && state.localPin !== currentPin) {
      msg.textContent = 'Current PIN is incorrect.';
      return;
    }
    state.localPin = newPin || null;
    saveState();
    msg.textContent = newPin ? 'Local PIN lock enabled!' : 'PIN lock removed.';
    document.getElementById('pinSetForm').reset();
  });

  function renderCustomView() {
    document.getElementById('customCount').textContent = state.customCards.length;
    const list = document.getElementById('customCardsList');
    if (state.customCards.length === 0) {
      list.innerHTML = `<p class="muted small">No custom cards yet. Save headlines from the Daily Digest or click "+ Add New"!</p>`;
      return;
    }
    list.innerHTML = state.customCards.map(c => `
      <div class="mini-item">
        <div>
          <div class="mini-item-title">${esc(c.front)}</div>
          <div class="mini-item-sub">${esc(c.back.keyFact)}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-ghost btn-sm" data-open-custom="${esc(c.id)}">Study</button>
          <button class="btn btn-danger-outline btn-sm" data-del-custom="${esc(c.id)}">Delete</button>
        </div>
      </div>
    `).join('');
    list.querySelectorAll('[data-open-custom]').forEach(b => {
      b.addEventListener('click', () => openSpecificCard(b.getAttribute('data-open-custom')));
    });
    list.querySelectorAll('[data-del-custom]').forEach(b => {
      b.addEventListener('click', () => {
        const id = b.getAttribute('data-del-custom');
        state.customCards = state.customCards.filter(c => c.id !== id);
        delete state.cardProgress[id];
        saveState();
        renderStats();
        renderCustomView();
      });
    });
  }

  document.getElementById('exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ga-revision-backup-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('importInput').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(String(reader.result));
        state = {
          cardProgress: imported.cardProgress || {},
          wrongMcqs: Array.isArray(imported.wrongMcqs) ? imported.wrongMcqs : [],
          dailyLog: imported.dailyLog || {},
          customCards: Array.isArray(imported.customCards) ? imported.customCards : [],
          theme: imported.theme === 'dark' ? 'dark' : 'light',
          localPin: imported.localPin || null
        };
        saveState();
        applyTheme();
        renderStats();
        renderDailyView();
        renderCustomView();
        alert('Backup restored successfully!');
      } catch {
        alert('Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('resetProgressBtn').addEventListener('click', () => {
    if (confirm('Reset your card mastery, streak, and mistake bank? (Custom cards will be kept.)')) {
      state.cardProgress = {};
      state.wrongMcqs = [];
      state.dailyLog = {};
      saveState();
      renderStats();
      renderDailyView();
    }
  });

  // --- KEYBOARD SHORTCUTS ---
  document.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === '/') {
      e.preventDefault();
      searchInput.focus();
      return;
    }

    if (activeView === 'flashcards') {
      const list = getFilteredFlashcards();
      if (!list.length) return;
      const card = list[fcIndex];
      if (e.code === 'Space') {
        e.preventDefault();
        fcFlipped = !fcFlipped;
        renderFlashcard();
      } else if (e.key === 'ArrowRight') {
        fcIndex++; fcFlipped = false; renderFlashcard();
      } else if (e.key === 'ArrowLeft') {
        fcIndex--; fcFlipped = false; renderFlashcard();
      } else if (fcFlipped && e.key === '1') {
        rateCurrentCard(card.id, 'hard');
      } else if (fcFlipped && e.key === '2') {
        rateCurrentCard(card.id, 'good');
      } else if (fcFlipped && e.key === '3') {
        rateCurrentCard(card.id, 'mastered');
      }
    }
  });

  // Init
  renderStats();
  renderDailyView();
  initServerSync();
})();
