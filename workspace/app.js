// ==========================================================================
// whatareaidoing 작업실 (Project Merge)
//  - 볼트 노트(/api/vault)로 진행 상황 · AI 비서 · 연결 현황을 보여 준다
//  - 우주(Company Agent Universe)에서 넘어온 핸드오프 프롬프트(?handoff=<id>)를 받아
//    Claude 앱 · 제미나이 · ChatGPT 로 작업을 이어간다
// ==========================================================================

// ==========================================================================
// 1. 유틸리티 함수 (날짜 포맷, D-day 계산, 상태 매핑, XSS 방지)
// ==========================================================================

/** HTML 이스케이프 처리 */
function escapeHTML(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 오늘 날짜 문자열 반환 (예: 2026-11-22 (일)) */
function getTodayFormatted() {
  const now = new Date();
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} (${days[now.getDay()]})`;
}

/** 목표일 기준 D-day 텍스트 및 기한 초과 여부 반환 */
function calcDDay(dueStr) {
  if (!dueStr) return { label: '날짜 미정', isOverdue: false };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = dueStr.split('-').map(Number);
  const dueDate = new Date(y, m - 1, d);
  const diffDays = Math.round((dueDate - today) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return { label: 'D-Day', isOverdue: false };
  if (diffDays > 0) return { label: `D-${diffDays}`, isOverdue: false };
  return { label: `D+${Math.abs(diffDays)}`, isOverdue: true };
}

/** 상태 이모지를 CSS 클래스 및 한국어 라벨로 매핑 */
function getStatusInfo(symbol) {
  switch (symbol) {
    case '✅': return { className: 'status-ok', label: '✅ 됨' };
    case '⚠️':
    case '⚠': return { className: 'status-warn', label: '⚠️ 막힘' };
    case '❌': return { className: 'status-no', label: '❌ 아직' };
    case '⏸':
    case '⏸️': return { className: 'status-hold', label: '⏸ 보류' };
    default: return { className: 'status-no', label: escapeHTML(symbol) };
  }
}

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const SHIP_COLORS = { commander: '#f97316', atelier: '#60a5fa', scribe: '#10b981', scout: '#34d399', cargo: '#eab308' };

let planetsByName = {};   // 프로젝트 이름 → 우주의 행성 (/api/state)
let firstRender = true;   // 처음 그릴 때만 등장 모션
const riseCls = () => (firstRender ? ' rise' : '');
const riseDelay = (i) => (firstRender ? `animation-delay:${i * 60}ms;` : '');

// ==========================================================================
// 2. 대시보드 렌더링
// ==========================================================================
function renderDashboard(data) {
  const app = document.getElementById('app');

  const projectCount = data.projects.length;
  const totalDone = data.projects.reduce((acc, p) => acc + p.done, 0);
  const totalTasks = data.projects.reduce((acc, p) => acc + p.total, 0);
  const completionRate = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;
  const blockedConnections = data.connections.filter(c => String(c.status).startsWith('⚠')).length;

  const summaryHTML = `
    <header class="summary-bar${riseCls()}" style="${riseDelay(0)}" aria-label="전체 요약">
      <div class="summary-item">
        <span class="summary-label">오늘 날짜</span>
        <span class="summary-value">${escapeHTML(getTodayFormatted())}</span>
      </div>
      <div class="summary-item">
        <span class="summary-label">진행 중 프로젝트</span>
        <span class="summary-value">${projectCount}개</span>
      </div>
      <div class="summary-item">
        <span class="summary-label">전체 할 일 완료율</span>
        <span class="summary-value">${completionRate}% <small style="font-size:14px;font-weight:500;color:var(--text-secondary);">(${totalDone}/${totalTasks})</small></span>
      </div>
      <div class="summary-item">
        <span class="summary-label">막힌 연결 (⚠️)</span>
        <span class="summary-value ${blockedConnections > 0 ? 'has-warning' : ''}">${blockedConnections}건</span>
      </div>
    </header>`;

  const projectsCardsHTML = data.projects.map((project, i) => {
    const planet = planetsByName[project.name] || {};
    const percent = project.total > 0 ? Math.round((project.done / project.total) * 100) : 0;
    const dday = calcDDay(project.due);
    const suggestionClass = project.dueIsSuggestion ? 'is-suggestion' : '';
    const overdueClass = dday.isOverdue ? 'is-overdue' : '';
    const dueSuffix = project.dueIsSuggestion ? ' (제안)' : '';
    return `
      <article class="project-card is-link${riseCls()}" style="${riseDelay(i + 1)}--pc:${escapeHTML(planet.color || '#7dd3fc')}"
        role="button" tabindex="0" data-project="${escapeHTML(project.name)}"
        title="클릭하면 함대 역할을 반영한 핸드오프 프롬프트를 만들어요"
        aria-label="${escapeHTML(project.name)} — 핸드오프 프롬프트 만들기">
        <div class="project-top">
          ${planet.planet ? `<span class="planet-chip"><i></i>${escapeHTML(planet.planet)} 행성</span>` : ''}
          <div class="project-title-row">
            <h3 class="project-name">${escapeHTML(project.name)}</h3>
            <span class="due-badge ${suggestionClass} ${overdueClass}" title="목표일${dueSuffix}">
              ${project.due ? escapeHTML(project.due) + ' · ' : ''}${dday.label}${project.due ? dueSuffix : ''}
            </span>
          </div>
          <p class="project-goal">${escapeHTML(project.goal)}</p>
        </div>
        <div class="progress-area">
          <div class="progress-info">
            <span>진행률 ${percent}%</span>
            <span>${project.total ? project.done + ' / ' + project.total : '-'}</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-bar" style="width: ${percent}%;${firstRender ? '' : 'animation:none'}"></div>
          </div>
        </div>
        <div class="project-footer">
          <div class="next-task ${project.next ? '' : 'is-empty'}">
            <span class="next-label">다음</span>
            <span>${project.next ? escapeHTML(project.next) : (project.total ? '할 일 모두 끝' : '할 일 노트 없음')}</span>
          </div>
          <div class="card-bottom-row">
            <span class="open-hint">프롬프트 만들어 이어가기 <span class="launch-arrow" aria-hidden="true">↗</span></span>
            <span class="last-edited">마지막 노트 수정: ${escapeHTML(project.lastEdited)}</span>
          </div>
        </div>
      </article>`;
  }).join('');

  const projectsSectionHTML = `
    <section class="section" aria-labelledby="sec-projects">
      <div class="section-header"><h2 id="sec-projects" class="section-title">진행 중인 프로젝트</h2></div>
      <div class="projects-grid">${projectsCardsHTML}</div>
    </section>`;

  const assistantsCardsHTML = data.assistants.map(assistant => {
    const statusInfo = getStatusInfo(assistant.status);
    return `
      <article class="assistant-card">
        <div class="assistant-header">
          <div class="assistant-name-wrap">
            <h3 class="assistant-name">${escapeHTML(assistant.name)}</h3>
            <span class="where-badge">${escapeHTML(assistant.where)}</span>
          </div>
          <span class="status-badge ${statusInfo.className}">${statusInfo.label}</span>
        </div>
        <p class="assistant-role">${escapeHTML(assistant.role)}</p>
        <div class="assistant-projects">쓰는 프로젝트: <span>${escapeHTML(assistant.projects)}</span></div>
      </article>`;
  }).join('');

  const assistantsSectionHTML = `
    <section class="section" aria-labelledby="sec-assistants">
      <div class="section-header"><h2 id="sec-assistants" class="section-title">AI 비서 역할</h2></div>
      <div class="assistants-grid">${assistantsCardsHTML}</div>
    </section>`;

  const connectionsCardsHTML = data.connections.map(conn => {
    const statusInfo = getStatusInfo(conn.status);
    const memoHTML = conn.memo && conn.memo.trim() !== '' ? `<span class="conn-memo">${escapeHTML(conn.memo)}</span>` : '';
    return `
      <article class="connection-card ${statusInfo.className}">
        <div class="conn-top">
          <h3 class="conn-name">${escapeHTML(conn.name)}</h3>
          <span class="status-badge ${statusInfo.className}">${statusInfo.label}</span>
        </div>
        <div class="conn-link">${escapeHTML(conn.link)}</div>
        <div class="conn-bottom">
          <span class="conn-used">사용처: ${escapeHTML(conn.usedBy)}</span>
          ${memoHTML}
        </div>
      </article>`;
  }).join('');

  const connectionsSectionHTML = `
    <section class="section" aria-labelledby="sec-connections">
      <div class="section-header"><h2 id="sec-connections" class="section-title">연결 현황</h2></div>
      <div class="connections-grid">${connectionsCardsHTML}</div>
    </section>`;

  const footerHTML = `<footer class="footer-updated">마지막 갱신 시각: ${escapeHTML(data.updated)}${data.warning ? ' · ⚠️ 볼트를 못 읽어 마지막 기록을 보여 주는 중' : ''}</footer>`;

  app.innerHTML = summaryHTML + projectsSectionHTML + assistantsSectionHTML + connectionsSectionHTML + footerHTML;
  firstRender = false;
}

// ==========================================================================
// 3. 데이터 읽기 — 서버가 부를 때마다 볼트 노트를 다시 읽는다
// ==========================================================================
const REFRESH_MS = 60 * 1000; // 1분마다 다시 읽기

function showMessage(text) {
  document.getElementById('app').innerHTML = `<div class="status-box">${text}</div>`;
}

async function load() {
  try {
    const [res, st] = await Promise.all([
      fetch('/api/vault', { cache: 'no-store' }),
      fetch('/api/state', { cache: 'no-store' }).then(r => r.json()).catch(() => null),
    ]);
    const data = await res.json();
    if (st) planetsByName = Object.fromEntries(st.projects.map(p => [p.project, p]));
    if (data.error) { showMessage(escapeHTML(data.error)); return; }
    renderDashboard(data);
  } catch (e) {
    showMessage('데이터를 읽지 못했어요.<br>projectmerge 폴더에서 <code>python server.py</code>를 실행하면 이 페이지가 열려요.');
  }
}

// ==========================================================================
// 4. 핸드오프 패널 — 우주(커맨더호)가 넘긴 프롬프트로 작업 이어가기
// ==========================================================================
let currentHandoff = null;

function toast(text, isError) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.toggle('is-error', !!isError);
  el.classList.add('is-visible');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('is-visible'), 2600);
}

function promptText() {
  const ta = document.getElementById('hoEdit');
  return ta && !ta.hidden ? ta.value : (ta && ta.value) || currentHandoff.prompt;
}

async function copyPrompt(msg) {
  try { await navigator.clipboard.writeText(promptText()); toast(msg || '프롬프트를 복사했어요'); return true; }
  catch { toast('복사하지 못했어요 — 직접 선택해서 복사해 주세요', true); return false; }
}

function logMission(agent, text) {
  return fetch('/api/log', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Merge': '1' },
    body: JSON.stringify({ agent, text }),
  }).catch(() => { /* 기록 실패는 무시 */ });
}

async function showHandoff(id) {
  const box = document.getElementById('handoff');
  let h;
  try {
    const res = await fetch('/api/handoff/' + encodeURIComponent(id), { cache: 'no-store' });
    h = await res.json();
    if (!res.ok) throw new Error(h.error);
  } catch (e) {
    box.innerHTML = '';
    toast('핸드오프를 찾지 못했어요', true);
    return;
  }
  currentHandoff = h;
  const planet = planetsByName[h.project] || {};
  const done = JSON.parse(localStorage.getItem('ho-done-' + h.id) || '[]');
  const orb = planet.image
    ? `background-image:url('/${planet.image}')`
    : `background:radial-gradient(circle at 35% 30%, #ffffff88, ${h.color} 45%, #000 100%)`;
  box.innerHTML = `
    <section class="handoff-panel rise" style="--pc:${escapeHTML(h.color)}" aria-labelledby="hoTitle">
      <div class="ho-head">
        <div class="ho-orb" style="${orb}" aria-hidden="true"></div>
        <div>
          <small>📡 미션 핸드오프 수신 · ${escapeHTML(h.time)} · 커맨더호 → 작업실</small>
          <h2 id="hoTitle">「${escapeHTML(h.project)}」 <span>${escapeHTML(h.planet)} 행성</span></h2>
        </div>
        <button class="ho-close" id="hoClose" aria-label="핸드오프 닫기">✕</button>
      </div>
      ${h.intent ? `<div class="ho-hint">🎯 이번에 하고 싶은 것: ${escapeHTML(h.intent)}</div>` : ''}
      ${h.blocked && h.blocked.length ? `<div class="ho-blocked">⚠️ 막힌 연결: ${h.blocked.map(escapeHTML).join(', ')} — 먼저 확인이 필요해요</div>` : ''}
      <div class="ho-grid">
        <ol class="ho-steps" aria-label="이번 작업 순서 (누르면 완료 표시)">
          ${h.steps.map((s, i) => `
            <li class="rise ${done.includes(i) ? 'done' : ''}" data-i="${i}" tabindex="0"
              style="--c:${SHIP_COLORS[s.agent] || '#7dd3fc'};animation-delay:${300 + i * 110}ms">
              <span class="n">${i + 1}</span>
              <span class="t"><b>${escapeHTML(s.ship)} · ${escapeHTML(s.ai)}</b>${escapeHTML(s.text)}</span>
            </li>`).join('')}
        </ol>
        <div class="ho-prompt">
          <pre id="hoPre" tabindex="0" aria-label="핸드오프 프롬프트"></pre>
          <textarea id="hoEdit" hidden aria-label="프롬프트 고치기"></textarea>
          <div class="ho-actions">
            <button class="primary" id="hoClaude">🛸 Paseo의 Claude로 보내기</button>
            <button id="hoCopy">📋 복사</button>
            <button id="hoGemini">🎨 제미나이로</button>
            <button id="hoGpt">📝 ChatGPT로</button>
            <button id="hoEditBtn">✏️ 고치기</button>
            <button id="hoPlanet">🪐 우주에서 보기</button>
          </div>
          <div class="ho-hint">Paseo: 이 프로젝트의 Claude 대화에 프롬프트가 바로 전달돼요(없으면 볼트 폴더에서 새로 열림). Paseo 앱(PC · 폰)에서 이어 가세요. 제미나이 · ChatGPT: 프롬프트를 복사한 뒤 사이트를 열어요.</div>
        </div>
      </div>
    </section>`;
  Motion.type(document.getElementById('hoPre'), h.prompt, 1600);
}

function toggleStep(li) {
  li.classList.toggle('done');
  const done = [...document.querySelectorAll('.ho-steps li.done')].map(x => +x.dataset.i);
  localStorage.setItem('ho-done-' + currentHandoff.id, JSON.stringify(done));
}

async function onHandoffAction(id, btn) {
  const h = currentHandoff;
  if (id === 'hoClose') {
    document.getElementById('handoff').innerHTML = '';
    currentHandoff = null;
    history.replaceState(null, '', location.pathname);
  } else if (id === 'hoCopy') {
    copyPrompt();
  } else if (id === 'hoClaude') {
    if (btn.disabled) return;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '📡 Paseo로 보내는 중…';
    try {
      const res = await fetch('/api/paseo', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Merge': '1' },
        body: JSON.stringify({ handoff: h.id, prompt: promptText() }),
      });
      const r = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(r.error || res.status);
      toast('✅ ' + r.message);
      btn.textContent = '✅ Paseo로 보냄 — 다시 보내기';
    } catch (e) {
      toast(e.message, true);
      btn.textContent = label;
    } finally {
      btn.disabled = false;
    }
  } else if (id === 'hoGemini' || id === 'hoGpt') {
    const gem = id === 'hoGemini';
    // 새 탭은 클릭 직후에 열어야 팝업 차단을 피한다
    const win = window.open(gem ? 'https://gemini.google.com/app' : 'https://chatgpt.com/', '_blank', 'noopener');
    await copyPrompt(`복사했어요 — ${gem ? '제미나이' : 'ChatGPT'} 입력창에 붙여 넣으세요`);
    logMission(gem ? 'atelier' : 'scribe', `「${h.project}」 핸드오프 프롬프트 받음 (${gem ? '제미나이' : 'ChatGPT'})`);
    if (!win) toast('팝업이 막혔어요 — 프롬프트는 복사됐어요', true);
  } else if (id === 'hoEditBtn') {
    const pre = document.getElementById('hoPre'), ta = document.getElementById('hoEdit');
    const startEdit = ta.hidden;
    if (startEdit) ta.value = ta.value || h.prompt;
    else pre.textContent = ta.value;
    ta.hidden = !startEdit;
    pre.hidden = startEdit;
    btn.textContent = startEdit ? '✅ 고치기 끝' : '✏️ 고치기';
    if (startEdit) ta.focus();
  } else if (id === 'hoPlanet') {
    window.location.href = '/#' + h.planetId;
  }
}

// ==========================================================================
// 5. 프로젝트 카드 → 핸드오프 프롬프트 만들기
// ==========================================================================
async function openCard(card) {
  if (!card || card.classList.contains('is-opening')) return;
  card.classList.add('is-opening');
  setTimeout(() => card.classList.remove('is-opening'), 1200);
  try {
    const res = await fetch('/api/handoff', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Merge': '1' },
      body: JSON.stringify({ project: card.dataset.project }),
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || res.status);
    history.replaceState(null, '', '?handoff=' + r.id);
    await showHandoff(r.id);
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  } catch (e) {
    toast('프롬프트를 만들지 못했어요: ' + e.message, true);
  }
}

document.addEventListener('click', (e) => {
  const card = e.target.closest('.project-card.is-link');
  if (card) return openCard(card);
  if (!currentHandoff) return;
  const step = e.target.closest('.ho-steps li');
  if (step) return toggleStep(step);
  const btn = e.target.closest('.handoff-panel button');
  if (btn) onHandoffAction(btn.id, btn);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest && e.target.closest('.project-card.is-link');
  const step = e.target.closest && e.target.closest('.ho-steps li');
  if (!card && !step) return;
  e.preventDefault();
  if (card) openCard(card); else toggleStep(step);
});

document.addEventListener('DOMContentLoaded', async () => {
  Motion.arrive();                                     // 우주에서 워프해 왔으면 감속 빛줄기
  Motion.starfield(document.getElementById('stars'));  // 잔잔한 별 배경
  await load();
  const hid = new URLSearchParams(location.search).get('handoff');
  if (hid) showHandoff(hid);
  setInterval(load, REFRESH_MS);
  // 다른 창에 있다가 돌아오면 바로 다시 읽기
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') load();
  });
});

// 등장 모션이 끝나면 클래스를 떼서 눌림 · hover 효과가 다시 먹게 한다
document.addEventListener('animationend', (e) => {
  if (e.animationName === 'rise') e.target.classList.remove('rise');
});
