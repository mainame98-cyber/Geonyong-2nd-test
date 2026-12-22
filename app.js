
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (cls, text, onclick) => { const b = el('button', cls, text); b.onclick = onclick; return b; };
// 실수로 눌리지 않게 두 번 눌러야 하는 버튼
function twice(cls, label, confirm, action) {
  const b = button(cls, label, () => {
    if (b.textContent === label) {
      b.textContent = confirm;
      setTimeout(() => { b.textContent = label; }, 3000);
    } else action();
  });
  return b;
}

// ---------- 저장: 학습 기록 전부를 한 묶음으로 기기에 저장 ----------
// 문제는 번호 대신 제목으로 기억 (자료를 다시 만들어 순서가 바뀌어도 기록이 유지됨)
const KEY = 'semusa2.v1';
const grades = { O: 'O', '△': 'T', X: 'X' };
const fresh = () => ({ v: 1, rec: {}, star: {}, days: {}, last: '', exam: null, picked: [], lastBackup: 0,
  settings: { fontSize: 16, limit: 20, grad: 3 } });
const stored = name => { try { return localStorage.getItem(name); } catch (e) { return null; } };
const parse = (text, fallback) => { try { return JSON.parse(text) ?? fallback; } catch (e) { return fallback; } };
const today = (date = new Date()) => date.toLocaleDateString('sv');

// 밖에서 읽은 값(저장분·백업)을 지금 형식에 맞춰 정리
function clean(d) {
  const s = fresh(), set = d.settings || {};
  Object.keys(d.star || {}).forEach(k => { s.star[k] = 1; });
  Object.entries(d.rec || {}).forEach(([k, r]) => { if (r && (grades[r.r] || r.n)) s.rec[k] = r; });
  Object.entries(d.days || {}).forEach(([k, v]) => { s.days[k] = { n: Number(v.n) || 0, c: Number(v.c) || 0 }; });
  s.last = String(d.last || '');
  if (d.exam && Array.isArray(d.exam.keys)) s.exam = d.exam;
  if (Array.isArray(d.picked)) s.picked = d.picked;
  s.lastBackup = Number(d.lastBackup) || 0;
  if (set.fontSize >= 14 && set.fontSize <= 24) s.settings.fontSize = Number(set.fontSize);
  if (set.limit > 0) s.settings.limit = Number(set.limit);
  if (set.grad >= 1 && set.grad <= 5) s.settings.grad = Number(set.grad);
  return s;
}
// 이전 형식(북마크·풀이 결과를 따로 저장)을 새 형식으로 옮김
function fromOld(d) {
  const rec = {}, star = {};
  (d.marks || []).forEach(k => { star[k] = 1; });
  Object.entries(d.results || {}).forEach(([k, r]) => {
    if (grades[r]) rec[k] = { r, n: 1, c: r === 'O' ? 1 : 0, wrong: r !== 'O', streak: 0, day: '', t: 0 };
  });
  return clean({ rec, star, last: d.last, exam: d.exam, picked: d.picked, settings: { fontSize: d.fontSize, limit: d.limit } });
}
let saveFailed = false;
const persist = () => {
  try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; } catch (e) { saveFailed = true; }
};
let S = parse(stored(KEY), null);
if (S && S.v === 1) S = clean(S);
else {
  S = fromOld({ marks: parse(stored('marks'), []), results: parse(stored('results'), {}), last: stored('last'),
    exam: parse(stored('exam'), null), picked: parse(stored('picked'), []), limit: stored('limit'), fontSize: stored('fontSize') });
  persist();
}
// 브라우저가 공간이 모자랄 때 기록을 지우지 않도록 요청
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// O △ X: 문제마다 하루에 한 번으로 셈. 같은 날 다시 누르면 바꾸고, 같은 것을 누르면 취소
function grade(key, mark) {
  const date = today(), day = S.days[date] ||= { n: 0, c: 0 };
  let r = S.rec[key];
  if (r && r.day === date) {
    const was = r.r;
    day.n = Math.max(0, day.n - 1);
    if (was === 'O') day.c = Math.max(0, day.c - 1);
    r = r.prev;
    if (was === mark) {
      r ? S.rec[key] = r : delete S.rec[key];
      persist();
      return;
    }
  }
  const prev = r ? { ...r } : null;
  if (prev) delete prev.prev;
  const next = { n: 0, c: 0, wrong: false, streak: 0, ...prev, prev, r: mark, day: date, t: Date.now() };
  next.n++;
  day.n++;
  if (mark === 'O') {
    next.c++;
    day.c++;
    // 틀렸던 문제는 정한 횟수만큼 연속으로 O면 오답에서 뺌
    if (next.wrong && ++next.streak >= S.settings.grad) { next.wrong = false; next.streak = 0; }
  } else {
    next.wrong = true;
    next.streak = 0;
  }
  S.rec[key] = next;
  persist();
}

// ---------- 문제 찾기 ----------
const keyOf = (subject, set, p) => [subject.name, set.part || set.name, p.title].join('|');
const ALL = SUBJECTS.flatMap((subject, si) => subject.sets.flatMap((set, ti) =>
  set.problems.map((p, pi) => ({ subject, set, p, path: [si, ti, pi], key: keyOf(subject, set, p) }))));
const BY = new Map(ALL.map(x => [x.key, x]));
const find = keys => keys.map(k => BY.get(k)).filter(Boolean);
const where = (subject, set) => [subject.name, set.part, set.name].filter(Boolean).join(' · ');
const isWrong = key => !!(S.rec[key] && S.rec[key].wrong);

// 화면 상태를 주소(#)에 담아 안드로이드 뒤로가기가 그대로 동작하게 함
const read = () => location.hash.slice(1).split('/').filter(Boolean).map(Number);
const go = (...path) => { location.hash = path.join('/'); };
let open = false;
// 복습·찾기·모의고사 결과에서 연 문제: 그 목록 안에서 이전/다음, 뒤로 가면 목록으로
let queue = null;
const names = { review: '복습', find: '검색', exam: '결과' };
function openFrom(back, list, x) {
  queue = { back, keys: list.map(y => y.key) };
  go(...x.path);
}

// ---------- 문제별 시간제한 ----------
// 다른 화면으로 가거나 해설을 열면 멈춤 (앱을 닫으면 지워짐)
const times = {};
const elapsed = t => t.ms + (t.since ? Date.now() - t.since : 0);
const pause = t => { t.ms = elapsed(t); t.since = 0; };
const clock = ms => {
  const n = Math.floor(ms / 1000), two = v => String(v).padStart(2, '0');
  return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + two(Math.floor(n / 60) % 60) + ':' + two(n % 60);
};
// 남은 시간 표시. 시간이 지나면 +초과 시간
const count = ms => (ms < 0 ? '+' : '') + clock(ms < 0 ? -ms : ms + 999);
const rest = t => t.limit * 60000 - elapsed(t);
const buzz = () => { if (navigator.vibrate) navigator.vibrate([500, 200, 500]); };
let shown = null; // 지금 화면의 타이머
setInterval(() => {
  if (!shown || !shown.since) return;
  const time = document.querySelector('.time');
  time.textContent = count(rest(shown));
  time.classList.toggle('over', rest(shown) < 0);
  if (rest(shown) < 0 && !shown.buzzed) { shown.buzzed = true; buzz(); }
}, 500);

// 시간제한과 풀이 결과 줄. 누를 때 문제 내용은 그대로 두고 이 줄만 다시 그림
function tools(key, points) {
  const bar = el('div', 'tools');
  // 기본 시간: 배점이 있으면 2차 시험 비율(90분에 100점), 없으면 마지막에 고른 값
  const t = shown = times[key] ||= { ms: 0, since: 0, limit: points ? Math.round(points * 0.9) : S.settings.limit };
  const redraw = () => bar.replaceWith(tools(key, points));
  const started = t.ms > 0 || t.since > 0;
  const r = S.rec[key], now = r && r.day === today();
  const rate = el('div', 'rate');
  if (r && !now && r.r) rate.append(el('span', 'sub', '지난 결과 ' + r.r));
  Object.entries(grades).forEach(([mark, cls]) => {
    const on = now && r.r === mark;
    const b = button(cls + (on ? ' on' : ''), mark, () => { grade(key, mark); redraw(); });
    b.setAttribute('aria-pressed', on);
    rate.append(b);
  });
  const time = el('span', 'time' + (rest(t) < 0 ? ' over' : ''), count(rest(t)));
  bar.append(time);
  // 시간 설정은 시작하기 전에만
  if (!started) {
    const set = m => {
      t.limit = m;
      if (!points) { S.settings.limit = m; persist(); }
    };
    const input = el('input', 'limit');
    input.type = 'number';
    input.min = 1;
    input.value = t.limit;
    input.setAttribute('aria-label', '제한 시간(분)');
    input.oninput = () => {
      const m = Math.round(Number(input.value));
      if (m > 0) { set(m); time.textContent = count(rest(t)); }
    };
    bar.append(input, el('span', 'sub', '분'));
    [10, 20, 30].forEach(m => bar.append(button('', m + '분', () => { set(m); redraw(); })));
  }
  bar.append(button(t.since ? '' : 'g', t.since ? '일시정지' : t.ms ? '계속' : '시작', () => { t.since ? pause(t) : t.since = Date.now(); redraw(); }));
  if (started) bar.append(button('', '초기화', () => { t.ms = t.since = 0; t.buzzed = false; redraw(); }));
  bar.append(rate);
  return bar;
}

// ---------- 목록 한 줄 (모의고사 문제를 고르는 중이면 눌러서 담고 뺌) ----------
let picking = false;
function row(p, title, key, onclick, pickable) {
  const choosing = pickable && picking;
  const b = button('card item', undefined, choosing ? () => {
    S.picked = S.picked.includes(key) ? S.picked.filter(k => k !== key) : [...S.picked, key];
    persist();
    paint();
  } : onclick);
  b.append(el('span', '', title));
  const check = el('span', 'check');
  const paint = () => {
    const on = S.picked.includes(key);
    check.textContent = on ? '☑' : '☐';
    b.classList.toggle('picked', on);
    b.setAttribute('aria-pressed', on);
    $('pickDone').textContent = S.picked.length + '문제 선택 · 완료';
  };
  if (choosing) {
    if (p.note) b.disabled = true;
    b.append(check);
    paint();
  }
  const r = S.rec[key];
  if (r && r.r) b.append(el('span', 'result ' + grades[r.r], r.r));
  if (S.star[key]) b.append(el('span', 'star', '★'));
  if (p.note) b.append(el('span', 'pill', '안내'));
  if (p.points) b.append(el('span', 'pill', p.points + '점'));
  return b;
}
const placed = (b, x) => { b.firstChild.append(el('div', 'sub', where(x.subject, x.set))); return b; };

// ---------- 복습 ----------
let kind = 'wrong';
function reviewPage(body) {
  const tests = { wrong: x => isWrong(x.key), star: x => S.star[x.key], both: x => isWrong(x.key) || S.star[x.key] };
  const bar = el('div', 'tabs parts');
  [['wrong', '오답'], ['star', '★ 북마크'], ['both', '모두']].forEach(([k, label]) =>
    bar.append(button(kind === k ? 'g' : '', label + ' ' + ALL.filter(tests[k]).length, () => { kind = k; draw(); })));
  body.append(bar, el('p', 'sub', '△·X를 표시한 문제가 오답에 모입니다. 서로 다른 날 ' + S.settings.grad + '번 연속 O면 빠집니다.'));
  const list = ALL.filter(tests[kind]);
  if (!list.length) body.append(el('p', 'sub', kind === 'star' ? '문제 화면 위의 ☆를 누르면 여기에 모입니다.' : '해당하는 문제가 없습니다.'));
  list.forEach(x => body.append(placed(row(x.p, x.p.title, x.key, () => openFrom('review', list, x), true), x)));
}

// ---------- 찾기: 제목·문제·해설에서 낱말 검색 ----------
let query = '';
const texts = new Map();
function textOf(x) {
  if (!texts.has(x.key)) texts.set(x.key, (x.p.title + ' ' + x.p.question + ' ' + x.p.answer)
    .replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').toLowerCase());
  return texts.get(x.key);
}
function findPage(body) {
  const input = el('input', 'search');
  input.type = 'search';
  input.placeholder = '낱말 검색 (예: 감가상각 간주임대료)';
  input.value = query;
  const results = el('div');
  const run = () => {
    results.textContent = '';
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) {
      results.append(el('p', 'sub', '회계학 1부는 원본이 그림이라 제목으로만 찾을 수 있습니다.'));
      return;
    }
    const hits = ALL.filter(x => terms.every(t => textOf(x).includes(t)));
    results.append(el('p', '', '검색 결과 ' + hits.length + '개' + (hits.length > 80 ? ' (80개까지 표시)' : '')));
    hits.slice(0, 80).forEach(x => results.append(placed(row(x.p, x.p.title, x.key, () => openFrom('find', hits, x), true), x)));
  };
  let wait;
  input.oninput = () => { query = input.value; clearTimeout(wait); wait = setTimeout(run, 250); };
  body.append(input, results);
  run();
}

// ---------- 모의고사: 고른 문제를 정한 시간 안에 순서대로 풂. 앱을 닫아도 이어짐 ----------
let minutes = 0, buzzed = false;
const running = () => S.exam && !S.exam.end;
const left = () => S.exam.minutes * 60000 - (Date.now() - S.exam.start);
setInterval(() => {
  const t = document.querySelector('.remain');
  if (!t || !running()) return;
  t.textContent = count(left());
  t.classList.toggle('over', left() < 0);
  if (left() < 0 && !buzzed) { buzzed = true; buzz(); }
}, 500);
const submitButton = cls => twice(cls, '제출', '한 번 더 누르면 제출', () => {
  S.exam.end = Date.now();
  persist();
  location.hash === '#exam' ? draw() : go('exam');
});
const remainTime = () => el('span', 'time remain' + (left() < 0 ? ' over' : ''), count(left()));

function examPage(body) {
  const number = (b, i) => { b.firstChild.prepend((i + 1) + '. '); return b; };
  if (running()) {
    const bar = el('div', 'tools');
    bar.append(el('span', 'sub', '남은 시간'), remainTime(), submitButton('g wide'));
    body.append(bar);
    find(S.exam.keys).forEach((x, i) => body.append(placed(number(row(x.p, x.p.title, x.key, () => go('run', i)), i), x)));
  } else if (S.exam) {
    const used = S.exam.end - S.exam.start;
    body.append(el('p', '', '걸린 시간 ' + clock(used) + ' / 제한 ' + S.exam.minutes + '분' + (used > S.exam.minutes * 60000 ? ' (시간 초과)' : '')),
      el('p', 'sub', '문제를 눌러 해설을 확인하고 O △ X를 표시하세요.'));
    const list = find(S.exam.keys);
    list.forEach((x, i) => body.append(placed(number(row(x.p, x.p.title, x.key, () => openFrom('exam', list, x)), i), x)));
    body.append(button('g wide', '새 모의고사 만들기', () => { S.exam = null; S.picked = []; minutes = 0; persist(); draw(); }));
  } else {
    const list = find(S.picked);
    // 2차는 과목당 90분에 100점: 배점이 모두 있으면 그 비율로 제안
    const points = list.every(x => x.p.points) ? list.reduce((n, x) => n + x.p.points, 0) : 0;
    const suggested = points ? Math.round(points * 0.9) : 90;
    body.append(button('wide', '＋ 문제 고르기', () => { picking = true; go(); }));
    if (!list.length) { body.append(el('p', 'sub', '풀 문제를 먼저 골라주세요. 고른 순서대로 나옵니다.')); return; }
    list.forEach((x, i) => {
      const line = el('div', 'line');
      line.append(placed(number(row(x.p, x.p.title, x.key, () => {}), i), x),
        button('', '빼기', () => { S.picked = S.picked.filter(k => k !== x.key); persist(); draw(); }));
      body.append(line);
    });
    const bar = el('div', 'set');
    const input = el('input');
    input.type = 'number';
    input.min = 1;
    input.value = minutes || suggested;
    const start = button('g wide', '', () => {
      S.exam = { keys: list.map(x => x.key), minutes: minutes || suggested, start: Date.now(), end: 0 };
      buzzed = false;
      persist();
      go('run', 0);
    });
    const label = () => { start.textContent = '시작 · ' + list.length + '문제 ' + (minutes || suggested) + '분'; };
    const choose = m => { minutes = m; input.value = m || suggested; label(); };
    input.oninput = () => { minutes = Math.max(0, Math.round(Number(input.value))); label(); };
    bar.append(el('span', '', '제한 시간'), input, el('span', '', '분'));
    [30, 60, 90].forEach(m => bar.append(button('', m + '분', () => choose(m))));
    if (points) bar.append(button('', '배점 맞춤 ' + suggested + '분', () => choose(0)));
    label();
    body.append(bar, start);
  }
}

// ---------- 백업·불러오기: 파일로 저장하고, 불러오면 지금 기록을 덮어씀 ----------
let notice = '', pending = null;
const backupText = () => {
  const { lastBackup, ...data } = S;
  return JSON.stringify({ app: 'semusa2', version: 2, saved: new Date().toISOString(), ...data });
};
const backedUp = () => { S.lastBackup = Date.now(); persist(); };
function saveFile() {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([backupText()], { type: 'application/json' }));
  a.download = '세무사2차-백업-' + today() + '.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  backedUp();
  notice = '백업 파일을 저장했습니다. 다운로드 폴더를 확인하세요.';
  draw();
}
// 읽기만 하고, 확인 버튼을 눌러야 덮어씀
function load(text) {
  pending = null;
  try {
    const d = JSON.parse(text);
    if (d.app !== 'semusa2') throw new Error('형식');
    let data;
    if (d.version === 1 && Array.isArray(d.marks)) data = fromOld(d);
    else if (d.version === 2 && typeof d.rec === 'object' && typeof d.star === 'object') data = clean(d);
    else throw new Error('형식');
    pending = { data, date: d.saved ? today(new Date(d.saved)) : '' };
    notice = '';
  } catch (e) { notice = '올바른 백업 파일이 아닙니다. 아무것도 바꾸지 않았습니다.'; }
  draw();
}
function apply() {
  S = { ...pending.data, lastBackup: S.lastBackup };
  pending = null;
  Object.keys(times).forEach(k => delete times[k]);
  persist();
  notice = '불러왔습니다.' + (saveFailed ? ' (이 환경에서는 저장이 안 되어 앱을 닫으면 사라집니다)' : '');
  draw();
}
function box(body, title, text) {
  const d = el('section', 'card box');
  d.append(el('h3', '', title));
  if (text) d.append(el('div', 'sub', text));
  body.append(d);
  return d;
}
function backupBox(body) {
  const last = S.lastBackup ? ' 마지막 백업: ' + today(new Date(S.lastBackup)) : '';
  const d = box(body, '백업 / 복원', '기록은 이 기기에만 저장됩니다. 기기를 바꾸거나 브라우저 데이터를 지우기 전에 백업하세요.' + last);
  if (notice) d.append(el('p', 'banner', notice));
  const file = el('input');
  file.type = 'file';
  file.hidden = true;
  file.onchange = () => {
    if (!file.files[0]) return;
    const reader = new FileReader();
    reader.onload = () => load(reader.result);
    reader.readAsText(file.files[0]);
  };
  const line = el('div', 'row two');
  line.append(button('', '백업 파일 저장', saveFile), button('', '백업 불러오기', () => file.click()));
  d.append(line, file);
  if (pending) {
    d.append(el('p', 'banner', '백업 파일' + (pending.date ? '(' + pending.date + ')' : '') + '로 지금 기록을 덮어씁니다. 북마크 ' +
      Object.keys(pending.data.star).length + '개, 풀이 기록 ' + Object.keys(pending.data.rec).length + '개'));
    const choose = el('div', 'row two');
    choose.append(button('g', '덮어쓰기', apply), button('', '취소', () => { pending = null; draw(); }));
    d.append(choose);
  }

  // 태블릿에서 파일 저장·선택이 안 될 때를 위한 방법
  const more = el('details');
  more.append(el('summary', 'sub', '파일 저장이나 불러오기가 안 될 때'));
  const out = el('textarea');
  out.readOnly = true;
  out.value = backupText();
  const copy = button('', '글 복사', () => {
    out.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    if (ok) backedUp();
    copy.textContent = ok ? '복사했습니다' : '길게 눌러 직접 복사하세요';
  });
  const paste = el('textarea');
  paste.placeholder = '복사해 둔 백업 글을 여기에 붙여넣기';
  more.append(out, copy, paste, button('', '붙여넣은 글 불러오기', () => load(paste.value)));
  d.append(more);

  d.append(twice('danger wide', '모든 기록 지우기', '한 번 더 누르면 지웁니다 (되돌릴 수 없음)', () => {
    S = { ...fresh(), settings: S.settings };
    Object.keys(times).forEach(k => delete times[k]);
    persist();
    notice = '기록을 지웠습니다.';
    draw();
  }));
}

// ---------- 기록 ----------
const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
function summary(list) {
  const s = { total: 0, solved: 0, n: 0, c: 0, wrong: 0 };
  list.forEach(x => {
    if (x.p.note) return;
    s.total++;
    const r = S.rec[x.key];
    if (!r) return;
    s.solved++;
    s.n += r.n;
    s.c += r.c;
    if (r.wrong) s.wrong++;
  });
  return s;
}
function streak() {
  const d = new Date();
  let n = 0;
  const studied = () => (S.days[today(d)] || {}).n > 0;
  if (!studied()) d.setDate(d.getDate() - 1); // 오늘 아직 안 풀었으면 어제부터 셈
  while (studied()) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function statsPage(body) {
  const age = S.lastBackup ? Math.floor((Date.now() - S.lastBackup) / 864e5) : null;
  const has = Object.keys(S.rec).length || Object.keys(S.star).length;
  if (has && (age === null || age >= 14)) body.append(el('p', 'banner',
    (age === null ? '아직 백업한 적이 없습니다.' : '마지막 백업이 ' + age + '일 전입니다.') + ' 기록은 이 기기에만 저장됩니다.'));

  const groups = new Map();
  ALL.forEach(x => {
    const name = x.subject.name + (x.set.part ? ' · ' + x.set.part : '');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(x);
  });
  const progress = box(body, '진도', '푼 문제 / 전체 · 정답률(O의 비율) · 오답');
  groups.forEach((list, name) => {
    const s = summary(list);
    const line = el('div', 'bar'), fill = el('i');
    fill.style.width = pct(s.solved, s.total) + '%';
    line.append(fill);
    progress.append(el('div', 'stat', name + '  ' + s.solved + '/' + s.total + (s.n ? ' · ' + pct(s.c, s.n) + '% · 오답 ' + s.wrong : '')), line);
  });

  const units = new Map();
  ALL.forEach(x => {
    const name = where(x.subject, x.set);
    if (!units.has(name)) units.set(name, []);
    units.get(name).push(x);
  });
  const weak = [...units].map(([name, list]) => ({ name, list, s: summary(list) }))
    .filter(u => u.s.n >= 5 && pct(u.s.c, u.s.n) < 80)
    .sort((a, b) => a.s.c / a.s.n - b.s.c / b.s.n).slice(0, 5);
  const low = box(body, '약한 단원', '5번 이상 표시한 단원 중 정답률 80% 미만');
  if (!weak.length) low.append(el('div', 'stat', '아직 없습니다.'));
  weak.forEach(u => low.append(button('wide', u.name + ' · ' + pct(u.s.c, u.s.n) + '%', () => go(...u.list[0].path.slice(0, 2)))));

  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  const most = Math.max(1, ...days.map(d => (S.days[today(d)] || {}).n || 0));
  const week = box(body, '최근 7일', '연속 학습 ' + streak() + '일');
  const chart = el('div', 'days');
  days.forEach(d => {
    const n = (S.days[today(d)] || {}).n || 0;
    const col = el('div'), fill = el('i');
    fill.style.height = Math.round(n / most * 48) + 'px';
    col.append(el('span', '', n || ''), fill, el('span', 'sub', (d.getMonth() + 1) + '/' + d.getDate()));
    chart.append(col);
  });
  week.append(chart);

  backupBox(body);
  // 설치형 앱에서만: 자료를 새로 만들었을 때 문제 데이터 바꾸기 (풀이 기록은 그대로)
  if (window.pickData) box(body, '문제 데이터', '새로 만든 "문제데이터.json"으로 바꿉니다. 풀이 기록은 그대로 남습니다.')
    .append(button('wide', '새 문제 데이터 불러오기', window.pickData));

  const set = box(body, '설정', '오답에서 빠지려면 연속으로 O를 몇 번 해야 하는지');
  const line = el('div', 'row');
  [1, 2, 3, 4, 5].forEach(v => line.append(button(S.settings.grad === v ? 'g' : '', v + '번', () => { S.settings.grad = v; persist(); draw(); })));
  set.append(line);
}

// ---------- 화면 ----------
// 내용(html)은 tools/build.js가 자료를 변환해 만든 것
function pane(label, html) {
  const d = el('section', 'pane');
  d.style.fontSize = S.settings.fontSize + 'px';
  d.append(el('span', 'pill', label));
  const content = el('div');
  content.innerHTML = html;
  d.append(content);
  return d;
}

const TABS = [['', '◎', '풀기'], ['review', '↻', '복습'], ['find', '⌕', '찾기'], ['exam', '⏱', '모의고사'], ['stats', '▤', '기록']];
const titles = { review: '복습', find: '찾기', exam: '모의고사', stats: '기록' };

function draw() {
  const page = location.hash.slice(1);
  const run = page.startsWith('run/');
  if (page === 'exam' || page === 'stats') picking = false;
  if (page !== 'stats') { notice = ''; pending = null; }
  let [si, ti = 0, pi] = read(), at = -1;
  if (run) {
    at = read()[1];
    const x = running() && find(S.exam.keys)[at];
    if (!x) { location.replace('#exam'); return; }
    [si, ti, pi] = x.path;
    open = false;
  }
  const subject = SUBJECTS[si];
  const set = subject && subject.sets[ti];
  const problem = set && set.problems[pi];
  const body = $('body');
  const key = problem ? keyOf(subject, set, problem) : '';
  Object.entries(times).forEach(([k, t]) => { if (k !== key && t.since) pause(t); });
  shown = null;
  body.textContent = '';
  if (!problem) queue = null;
  $('back').hidden = !subject;
  $('mark').hidden = $('nav').hidden = $('minus').hidden = $('plus').hidden = !problem;
  $('tabs').hidden = !!problem;
  $('pick').hidden = !picking || !!problem;
  $('pickDone').textContent = S.picked.length + '문제 선택 · 완료';
  document.body.classList.toggle('picking', !$('pick').hidden);
  [...$('tabs').children].forEach((b, i) => b.classList.toggle('on', TABS[i][0] === (titles[page] ? page : '')));

  if (titles[page]) {
    $('head').textContent = titles[page];
    ({ review: reviewPage, find: findPage, exam: examPage, stats: statsPage })[page](body);
  } else if (!subject) {
    $('head').textContent = '세무사 2차 대비';
    const hero = el('div', 'hero');
    const h1 = el('h1', '', '문제를 풀고');
    h1.append(el('br'), el('span', 'gt', '해설까지 한 화면에'));
    hero.append(h1);
    body.append(hero);
    const last = BY.get(S.last);
    if (picking) body.append(el('p', 'sub', '과목·복습·찾기에서 모의고사에 넣을 문제를 고르세요.'));
    else if (last) {
      const b = placed(row(last.p, '▶ 이어서 풀기 · ' + last.p.title, last.key, () => go(...last.path)), last);
      b.id = 'resume';
      body.append(b);
    }
    const grid = el('div', 'subjects');
    SUBJECTS.forEach((s, i) => {
      const b = button('card', undefined, () => go(i, 0));
      const icon = el('div', 'icon', s.icon);
      icon.style.background = s.color;
      const n = s.sets.reduce((sum, x) => sum + x.problems.length, 0);
      b.append(icon, el('div', '', s.name), el('div', 'sub', n ? n + '문제' : '자료 준비 중'));
      grid.append(b);
    });
    body.append(grid);
  } else if (!problem) {
    $('head').textContent = subject.name;
    const tab = (i, label, on) => button(on ? 'g' : '', label, () => location.replace('#' + si + '/' + i));
    // 세목이 있는 과목(회계학 2부)은 세목 → 절 두 줄
    if (subject.parts) {
      const parts = el('div', 'tabs parts');
      subject.parts.forEach(part => parts.append(tab(subject.sets.findIndex(s => s.part === part), part, set.part === part)));
      body.append(parts);
    }
    // 묶음이 있는 세목(법인세)은 절 위에 한 줄 더
    if (set.group) {
      const groups = el('div', 'tabs parts');
      new Set(subject.sets.filter(s => s.part === set.part).map(s => s.group)).forEach(g =>
        groups.append(tab(subject.sets.findIndex(s => s.part === set.part && s.group === g), g, set.group === g)));
      body.append(groups);
    }
    const tabs = el('div', 'tabs');
    subject.sets.forEach((s, i) => { if (s.name && s.part === set.part && s.group === set.group) tabs.append(tab(i, s.name, i === ti)); });
    body.append(tabs);
    if (!set.problems.length) body.append(el('p', 'sub', '아직 넣은 문제가 없습니다.'));
    set.problems.forEach((p, i) => body.append(row(p, p.title, keyOf(subject, set, p), () => go(si, ti, i), true)));
  } else {
    const q = queue ? queue.keys.indexOf(key) : -1;
    $('head').textContent = run ? '모의고사 ' + (at + 1) + ' / ' + S.exam.keys.length
      : q >= 0 ? names[queue.back] + ' ' + (q + 1) + '/' + queue.keys.length + ' · ' + problem.title
      : subject.name + ' · ' + problem.title;
    const view = el('div', open ? 'view open' : 'view');
    view.append(pane(problem.note ? '안내' : '문제', problem.question));
    if (open) view.append(pane('해설', problem.answer));
    // 해설을 연 상태에서 원본 페이지를 누르면 한 단(크게) ↔ 두 단 전환
    view.onclick = e => {
      if (!open || e.target.tagName !== 'IMG') return;
      view.classList.toggle('open');
      (e.target.closest('.crop') || e.target).scrollIntoView();
    };
    if (run) {
      const bar = el('div', 'tools');
      bar.append(el('span', 'sub', '남은 시간'), remainTime(), el('span', 'sub', subject.name + ' · ' + problem.title), submitButton('wide'));
      body.append(bar);
    } else if (!problem.note) body.append(tools(key, problem.points));
    body.append(view);
    if (!run) { S.last = key; persist(); }
    const starred = !!S.star[key];
    $('mark').textContent = starred ? '★' : '☆';
    $('mark').className = starred ? 'star' : '';
    $('mark').setAttribute('aria-label', starred ? '북마크 해제' : '북마크');
    $('toggle').textContent = run ? '문제 목록' : problem.note ? '해설 없음' : open ? '해설 닫기' : '해설 보기';
    $('toggle').disabled = !run && !!problem.note;
    const [index, length] = run ? [at, S.exam.keys.length] : q >= 0 ? [q, queue.keys.length] : [pi, set.problems.length];
    $('prev').disabled = index === 0;
    $('next').disabled = index === length - 1;
  }
}

// 지금 화면의 문제
function current() {
  if (location.hash.startsWith('#run/')) return find(S.exam.keys)[read()[1]];
  const [si, ti, pi] = read();
  const set = SUBJECTS[si].sets[ti];
  return BY.get(keyOf(SUBJECTS[si], set, set.problems[pi]));
}
function move(step) {
  open = false;
  if (location.hash.startsWith('#run/')) location.replace('#run/' + (read()[1] + step));
  else {
    const q = queue ? queue.keys.indexOf(current().key) : -1;
    const [si, ti, pi] = read();
    location.replace('#' + (q >= 0 ? BY.get(queue.keys[q + step]).path : [si, ti, pi + step]).join('/'));
  }
  scrollTo(0, 0);
}
function resize(step) {
  S.settings.fontSize = Math.min(24, Math.max(14, S.settings.fontSize + step));
  persist();
  draw();
}

TABS.forEach(([page, icon, label]) => {
  const b = button('', undefined, () => { go(page); scrollTo(0, 0); });
  b.append(el('span', 'ic', icon), el('span', '', label));
  $('tabs').append(b);
});
$('back').onclick = () => {
  const path = read();
  if (location.hash.startsWith('#run/')) return go('exam');
  if (queue) return go(queue.back);
  path.length > 2 ? go(path[0], path[1]) : go();
};
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('toggle').onclick = () => {
  if (location.hash.startsWith('#run/')) return go('exam');
  open = !open;
  if (open && shown && shown.since) pause(shown);
  draw();
};
$('mark').onclick = () => {
  const { key } = current();
  S.star[key] ? delete S.star[key] : S.star[key] = 1;
  persist();
  draw();
};
$('pickDone').onclick = () => { picking = false; minutes = 0; go('exam'); };
$('minus').onclick = () => resize(-2);
$('plus').onclick = () => resize(2);
addEventListener('hashchange', () => { open = false; draw(); scrollTo(0, 0); });
draw();
