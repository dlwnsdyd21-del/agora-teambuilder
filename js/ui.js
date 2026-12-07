/* ============================================================
 * ui.js — 화면 렌더링과 이벤트
 * ============================================================ */
(function (root) {
  'use strict';

  var Q = root.AgoraQuestions, S = root.AgoraScoring, A = root.AgoraAlgorithm,
      P = root.AgoraParse, St = root.AgoraState, X = root.AgoraExport, T = root.AgoraPapsTable;
  var VK = Q.VIRTUE_KEYS;
  var TEAM_COLORS = ['#1f6feb', '#e4572e', '#17a398', '#f0a202', '#8e44ad', '#2e86de', '#d35400', '#27ae60', '#c2185b', '#607d8b', '#00897b', '#6d4c41'];

  /* ---------- DOM 도우미 ---------- */
  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    if (c instanceof Node) el.appendChild(c); else el.appendChild(document.createTextNode(String(c)));
  }
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
      else if (k === 'style') el.style.cssText = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function svg(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); return el; }
  /* 이미 화면에 있는 요소 a 를 새로 만든 b 와 같아지도록 고침. 요소를 갈아 끼우지 않으므로
   * 입력 중인 칸의 포커스·화면 위치·누르려던 버튼이 그대로 남는다. (이벤트는 위임으로 처리하는 곳에만 사용) */
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.parentNode.replaceChild(b, a); return b; }
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return a; }
    var i, at;
    for (i = a.attributes.length - 1; i >= 0; i--) { at = a.attributes[i]; if (!b.hasAttribute(at.name)) a.removeAttribute(at.name); }
    for (i = 0; i < b.attributes.length; i++) { at = b.attributes[i]; if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value); }
    var ac = a.firstChild, bc = b.firstChild, an, bn;
    while (bc) {
      bn = bc.nextSibling;
      if (ac) { an = ac.nextSibling; morph(ac, bc); ac = an; } else a.appendChild(bc);
      bc = bn;
    }
    while (ac) { an = ac.nextSibling; a.removeChild(ac); ac = an; }
    /* 사용자가 한 번 건드린 입력 칸은 속성만 바꿔서는 표시 값이 따라오지 않음 */
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(a.nodeName) && a.value !== b.value) a.value = b.value;
    return a;
  }
  /* body 의 줄(data-id 로 구분)을 rows 와 같게 맞춤: 같은 학생의 줄은 그대로 두고 내용만 고치며, 순서가 바뀐 줄만 옮김 */
  function syncRows(body, rows) {
    var want = {}, old = {};
    rows.forEach(function (r) { if (r.dataset.id) want[r.dataset.id] = true; });
    $$('tr', body).forEach(function (r) {
      var id = r.dataset.id;
      if (r.parentNode !== body) return;
      if (!id || !want[id] || old[id]) body.removeChild(r); else old[id] = r;
    });
    var act = document.activeElement, ref = body.firstChild;
    rows.forEach(function (r) {
      var cur = r.dataset.id ? old[r.dataset.id] : null;
      if (!cur) { body.insertBefore(r, ref); return; }
      delete old[r.dataset.id];
      morph(cur, r);
      if (cur === ref) ref = ref.nextSibling; else body.insertBefore(cur, ref);
    });
    /* 줄이 옮겨지면서 포커스를 잃었으면 돌려놓음 (화면은 움직이지 않게) */
    if (act && act !== document.activeElement && body.contains(act)) { try { act.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function fmt(x, d) { return (typeof x === 'number' && isFinite(x)) ? x.toFixed(d === undefined ? 2 : d) : '–'; }
  function fz(x) { return (typeof x === 'number' && isFinite(x)) ? (x >= 0 ? '+' : '') + x.toFixed(2) : '–'; }
  var toastTimer = null;
  function toast(msg, isError) {
    var el = $('#toast');
    el.textContent = msg; el.hidden = false; el.classList.toggle('error', !!isError);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, isError ? 5000 : 2800);
  }
  function teamColor(t) { return TEAM_COLORS[t % TEAM_COLORS.length]; }
  /* 남녀 따로 설정: {남: Km, 여: Kf} 또는 null (결과가 있으면 결과 기준, 없으면 설정 기준) */
  function splitOf(s) {
    if (s.result && s.result.split) return s.result.split;
    if (s.result) return null;
    return s.options.genderSeparate ? { 남: Math.max(1, s.options.teamCountM | 0), 여: Math.max(1, s.options.teamCountF | 0) } : null;
  }
  function totalTeamCount(s) { var sp = splitOf(s); return sp ? sp['남'] + sp['여'] : Math.max(1, s.options.teamCount | 0); }
  function teamName(t) { var s = St.get(); return (s.teamNames && s.teamNames[t]) || A.teamLabel(t, splitOf(s)); }
  function label(s) { return (s.no !== null && s.no !== undefined ? s.no + ' ' : '') + (s.name || '(이름 없음)'); }
  function keyOf(r) {
    if (r.no !== null && r.no !== undefined && r.no !== '') return 'n' + r.no;
    if (r.name) return 'm' + String(r.name).replace(/\s/g, '').toLowerCase();
    return null;
  }

  /* ---------- 파생 데이터 ---------- */
  /* 편성 대상 = 참여 학생만 (결석·활동 제한·기록/심판 제외). 결측 대체(학급 평균)도 참여 학생 기준 */
  function prepare(session) { return S.prepareStudents(St.activeStudents(session), session.options); }
  /* 결과 팀에서 명단에 없는 학생·불참 학생·중복을 걷어냄. 불참 학생은 result.teams 에는 남아 있어 복귀하면 원래 팀으로 돌아감 */
  function sanitizeTeamsReport(session) {
    if (!session.result || !Array.isArray(session.result.teams)) return { teams: null, dups: 0 };
    var ids = {}; St.activeStudents(session).forEach(function (s) { ids[s.id] = true; });
    var seen = {}, dups = 0;
    var teams = session.result.teams.map(function (t) {
      return t.filter(function (id) { if (!ids[id]) return false; if (seen[id]) { dups++; return false; } seen[id] = true; return true; });
    });
    return { teams: teams, dups: dups };
  }
  function sanitizeTeams(session) { return sanitizeTeamsReport(session).teams; }
  function unassignedIds(session, teams) {
    var inTeam = {};
    (teams || []).forEach(function (t) { t.forEach(function (id) { inTeam[id] = true; }); });
    return St.activeStudents(session).filter(function (s) { return !inTeam[s.id]; }).map(function (s) { return s.id; });
  }
  function normName(s) { return String(s || '').replace(/\s/g, '').toLowerCase(); }
  function classLabelOf(ci) { return ci.grade !== null && ci.grade !== undefined ? ci.grade + '-' + ci.cls : ci.cls + '반'; }
  function sameClass(a, b) {
    if (!a || !b || a.cls === null || a.cls === undefined || b.cls === null || b.cls === undefined) return false;
    if (a.cls !== b.cls) return false;
    return a.grade === null || a.grade === undefined || b.grade === null || b.grade === undefined || a.grade === b.grade;
  }
  function currentClassInfo(s) { return s.classInfo || (s.classLabel ? P.parseClass(s.classLabel) : null); }

  /* ============================================================
   * 1. 데이터 불러오기
   * ============================================================ */
  var pending = { paps: null, survey: null };   // {fileName, sheets:[{name,rows}], sheetIndex, det}

  function loadRowsFromFile(kind, file) {
    var name = file.name || '파일';
    var ext = (name.split('.').pop() || '').toLowerCase();
    var reader = new FileReader();
    reader.onerror = function () { toast('파일을 읽지 못했습니다.', true); };
    if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
      reader.onload = function () {
        var text = reader.result;
        try { setPending(kind, name, [{ name: 'CSV', rows: P.parseDelimitedText(text) }]); }
        catch (e) { toast('표를 읽지 못했습니다: ' + e.message, true); }
      };
      reader.readAsText(file, 'utf-8');
    } else {
      reader.onload = function () {
        try { setPending(kind, name, P.readWorkbook(new Uint8Array(reader.result))); }
        catch (e) { toast('엑셀 파일을 읽지 못했습니다: ' + e.message, true); }
      };
      reader.readAsArrayBuffer(file);
    }
  }

  var lastImport = { paps: null, survey: null };  // 자동 반영한 파일의 매핑 (수정용)

  /* 열 인식이 확실한가: 학생 식별 열 + 점수 열이 있고 경고가 없음 */
  function isConfident(det) {
    var m = det.mapping;
    var hasId = m.no !== undefined || m.hakbun !== undefined || m.name !== undefined;
    var hasData = (det.meta && det.meta.neis) || m.run !== undefined || m.papsGiven !== undefined || m.itemCount === 32 || m['v_성실'] !== undefined;
    return hasId && hasData && det.warnings.length === 0;
  }

  function setPending(kind, fileName, sheets) {
    sheets = (sheets || []).filter(function (sh) { return sh.rows && sh.rows.length; });
    if (!sheets.length) { toast('읽을 수 있는 표가 없습니다.', true); return; }
    /* 종목 수행능력 점수는 명단의 학생에게 바로 넣음 (열 매핑·학급 선택 없음) */
    if (kind === 'skill') {
      if (applySkillSheets(sheets, fileName, $('#import-status-skill'))) { var ps = $('.paste-box[data-kind=skill]'); ps.hidden = true; $('textarea', ps).value = ''; }
      return;
    }
    /* 가장 잘 인식되는 시트를 기본 선택 */
    var bestIdx = 0, bestScore = -1;
    sheets.forEach(function (sh, i) { var d = P.detectTable(sh.rows); if (d.score > bestScore) { bestScore = d.score; bestIdx = i; } });
    pending[kind] = { fileName: fileName, sheets: sheets, sheetIndex: bestIdx, det: P.detectTable(sheets[bestIdx].rows), allSheets: false };
    /* 확실하면 확인 없이 바로 반영 (시트가 여러 개면 읽을 범위를 먼저 확인) */
    if (sheets.length === 1 && isConfident(pending[kind].det)) {
      lastImport[kind] = pending[kind];
      var r = applyPending(kind, true);
      if (r === true) {
        var roster = $('#sec-roster');
        /* 단계별 화면이면 1단계에 머물며 '다음' 버튼을 강조, 한 페이지 보기면 명단으로 스크롤 */
        if (root.AgoraWizard && root.AgoraWizard.isOn()) { var nv = $('#sec-import .step-nav'); if (nv) nv.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        else if (roster) roster.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (r === 'panel') return;   // 학급 선택 패널이 떠 있음
      pending[kind] = lastImport[kind]; lastImport[kind] = null;
    }
    renderMapping(kind);
  }

  function renderMapping(kind) {
    var box = $('#map-' + kind);
    clear(box);
    var pd = pending[kind];
    if (!pd) return;
    var sheet = pd.sheets[pd.sheetIndex], rows = sheet.rows, det = pd.det, m = det.mapping;
    var headers = det.headers;
    var wrap = h('div', { class: 'map-box' });
    wrap.appendChild(h('div', { class: 'row wrap' },
      h('b', { text: pd.fileName }),
      pd.sheets.length > 1 ? h('label', { class: 'inline' }, '시트(학급) ',
        h('select', { onchange: function (e) { pd.sheetIndex = +e.target.value; pd.det = P.detectTable(pd.sheets[pd.sheetIndex].rows); renderMapping(kind); } },
          pd.sheets.map(function (sh, i) { return h('option', { value: i, selected: i === pd.sheetIndex, text: sh.name + ' (' + sh.rows.length + '행)' }); }))) : h('span', { class: 'hint', text: rows.length + '행' })
    ));
    det.warnings.forEach(function (w) { wrap.appendChild(h('div', { class: 'warn', text: w })); });
    if (pd.sheets.length > 1) wrap.appendChild(h('div', { class: 'warn', text: '시트가 ' + pd.sheets.length + '개입니다. "이 자료 반영"은 위에서 고른 시트 하나만 읽습니다. 시트마다 반이 다르면 "모든 시트 합쳐 반영"을 누르세요 — 반별로 나눠 학급 목록이 뜹니다(시트 이름이 "3"·"1-3"처럼 반이면 반으로 인식).' }));
    /* 인식 요약 + 적용 버튼을 먼저, 세부 매핑은 접어 둠 */
    var found = [];
    if (m.no !== undefined) found.push('번호'); if (m.hakbun !== undefined) found.push('학번'); if (m.name !== undefined) found.push('이름'); if (m.gender !== undefined) found.push('성별');
    if (det.meta && det.meta.neis) found.push('나이스 영역 점수'); else if (m.run !== undefined || m.flex1 !== undefined) found.push('PAPS 원기록');
    if (m.papsGiven !== undefined) found.push('PAPS 총점');
    if (m.itemCount) found.push('인성 ' + m.itemCount + '문항'); if (m['v_성실'] !== undefined) found.push('4덕목');
    var recCount = P.extractStudents(rows, det).length;
    wrap.appendChild(h('div', { class: 'row wrap', style: 'margin:.5rem 0' },
      h('span', { class: 'hint', text: '인식된 열: ' + (found.join(' · ') || '없음') + ' · 학생 ' + recCount + '명' }),
      h('button', { class: 'btn primary', type: 'button', onclick: function () { pd.allSheets = false; applyPending(kind); } }, '이 자료 반영'),
      pd.sheets.length > 1 ? h('button', { class: 'btn', type: 'button', title: '모든 시트의 학생을 읽어 반별로 나눕니다', onclick: function () { pd.allSheets = true; applyPending(kind); } }, '모든 시트 합쳐 반영') : null,
      h('button', { class: 'btn ghost', type: 'button', onclick: function () { detail.hidden = !detail.hidden; this.textContent = detail.hidden ? '열 매핑 보기' : '열 매핑 닫기'; } }, '열 매핑 보기'),
      h('button', { class: 'btn ghost', type: 'button', onclick: function () { pending[kind] = null; clear(box); } }, '취소')
    ));
    var detail = h('div', { hidden: true });
    wrap.appendChild(detail);
    var wrapOuter = wrap; wrap = detail;

    /* 필드 매핑 표 */
    var colOptions = function (selected) {
      var opts = [h('option', { value: -1, text: '— 없음 —' })];
      headers.forEach(function (hd, c) { opts.push(h('option', { value: c, selected: selected === c, text: colLetter(c) + ': ' + (hd || '(빈 헤더)') })); });
      return opts;
    };
    var table = h('table');
    var groups = {};
    P.FIELD_DEFS.forEach(function (f) { (groups[f.group] = groups[f.group] || []).push(f); });
    var relevant = kind === 'paps' ? ['기본', 'PAPS 원기록', 'PAPS 계산값', '인성 4덕목'] : ['기본', '인성 4덕목', 'PAPS 원기록', 'PAPS 계산값'];
    relevant.forEach(function (g) {
      var detailsOpen = (kind === 'paps') ? (g !== '인성 4덕목') : (g === '기본' || g === '인성 4덕목');
      table.appendChild(h('tr', { class: 'group' }, h('td', { colspan: 2, text: g + (detailsOpen ? '' : ' (필요하면 지정)') })));
      groups[g].forEach(function (f) {
        var sel = h('select', { onchange: function (e) { var v = +e.target.value; if (v < 0) delete m[f.key]; else m[f.key] = v; } }, colOptions(m[f.key] === undefined ? -1 : m[f.key]));
        table.appendChild(h('tr', null, h('td', { text: f.label }), h('td', null, sel)));
      });
    });
    /* 32문항 */
    table.appendChild(h('tr', { class: 'group' }, h('td', { colspan: 2, text: '인성 32문항' })));
    var itemInfo = h('span', { class: 'hint' });
    function refreshItemInfo() { itemInfo.textContent = m.itemCount + '개 문항 열 인식'; }
    refreshItemInfo();
    var startSel = h('select', { onchange: function (e) {
      var start = +e.target.value;
      if (start < 0) { m.items = new Array(32).fill(-1); m.itemCount = 0; }
      else { m.items = Array.from({ length: 32 }, function (_, i) { return start + i < headers.length ? start + i : -1; }); m.itemCount = m.items.filter(function (c) { return c >= 0; }).length; }
      refreshItemInfo();
    } }, [h('option', { value: -1, text: '— 자동 인식 사용 —' })].concat(headers.map(function (hd, c) { return h('option', { value: c, text: colLetter(c) + ': ' + (hd || '(빈 헤더)') + ' 부터 32열' }); })));
    table.appendChild(h('tr', null, h('td', null, '문항 1 시작 열 ', itemInfo), h('td', null, startSel)));
    wrap.appendChild(table);

    /* 미리보기 */
    var prev = h('div', { class: 'preview' });
    var pt = h('table');
    pt.appendChild(h('tr', null, headers.slice(0, 40).map(function (hd, c) { return h('th', { text: colLetter(c) + ' ' + (hd || '') }); })));
    rows.slice(det.headerRow + 1, det.headerRow + 5).forEach(function (r) {
      pt.appendChild(h('tr', null, headers.slice(0, 40).map(function (_, c) { return h('td', { text: r && r[c] !== null && r[c] !== undefined ? String(r[c]) : '' }); })));
    });
    prev.appendChild(pt);
    wrap.appendChild(prev);
    box.appendChild(wrapOuter);
  }
  function colLetter(c) { var s = ''; c = c + 1; while (c > 0) { var r = (c - 1) % 26; s = String.fromCharCode(65 + r) + s; c = Math.floor((c - 1) / 26); } return s; }

  /* pending 의 시트(들)에서 학생 레코드 수집 + 검증 보고 */
  function collectRecords(pd) {
    var idxs = pd.allSheets ? pd.sheets.map(function (_, i) { return i; }) : [pd.sheetIndex];
    var recs = [], skipped = [], dups = [], noData = 0, partial = 0, rows = 0, names = [];
    idxs.forEach(function (i) {
      var sh = pd.sheets[i];
      var det = i === pd.sheetIndex ? pd.det : P.detectTable(sh.rows);
      if (det.mapping.no === undefined && det.mapping.name === undefined && det.mapping.hakbun === undefined) return;
      det.meta = det.meta || {};
      det.meta.sheetClass = (pd.allSheets && pd.sheets.length > 1) ? P.parseClass(sh.name) : null;
      var rep = P.extractReport(sh.rows, det);
      var tag = pd.allSheets && pd.sheets.length > 1 ? '[' + sh.name + '] ' : '';
      recs = recs.concat(rep.records);
      rep.skipped.forEach(function (x) { skipped.push({ row: x.row, reason: x.reason, text: x.text, sheet: tag }); });
      dups = dups.concat(rep.duplicates);
      noData += rep.noData; partial += rep.partial; rows += Math.max(0, sh.rows.length - det.headerRow - 1); names.push(sh.name);
    });
    return { recs: recs, skipped: skipped, duplicates: dups, noData: noData, partial: partial, rows: rows, sheetName: names.join(', ') };
  }
  /* 레코드를 반별로 묶기 (반을 모르는 레코드는 key null 그룹) */
  function groupByClass(recs) {
    var map = {}, order = [];
    recs.forEach(function (r) {
      var k = P.classKeyOf(r) || '';
      if (!map[k]) { map[k] = { key: k || null, grade: r.grade, cls: r.cls, recs: [], label: k ? classLabelOf(r) : '반 미상', uniq: 0, seen: {} }; order.push(k); }
      map[k].recs.push(r);
      var sk = keyOf(r) || ('r' + map[k].recs.length);
      if (!map[k].seen[sk]) { map[k].seen[sk] = true; map[k].uniq++; }
    });
    return order.map(function (k) { return map[k]; }).sort(function (a, b) {
      if (!a.key) return 1; if (!b.key) return -1;
      return (a.grade || 0) - (b.grade || 0) || (a.cls || 0) - (b.cls || 0);
    });
  }
  function nameOverlap(students, recs) {
    var set = {}; students.forEach(function (s) { if (s.name) set[normName(s.name)] = true; });
    var n = 0; recs.forEach(function (r) { if (r.name && set[normName(r.name)]) n++; });
    return n;
  }

  /*
   * quiet: 자동 반영 시 실패해도 토스트 대신 false 반환.
   * 반환 true(반영) / false(열 지정 필요) / 'panel'(학급 선택 패널 표시)
   */
  function applyPending(kind, quiet) {
    var pd = pending[kind];
    if (!pd) return false;
    var det = pd.det;
    det.mapping.itemCount = det.mapping.items.filter(function (c) { return c >= 0; }).length;
    if (det.mapping.no === undefined && det.mapping.name === undefined && det.mapping.hakbun === undefined) { if (!quiet) toast('번호, 학번 또는 이름 열을 지정해 주세요.', true); return false; }
    var col = collectRecords(pd);
    var recs = col.recs;
    if (!recs.length) { if (!quiet) toast('학생 행을 찾지 못했습니다. 헤더 행과 번호/이름 열을 확인하세요.', true); return false; }
    var hasData = recs.some(function (r) { return r.papsRaw || r.papsGiven !== null || r.items || r.virtuesGiven; });
    if (!hasData) { if (!quiet) toast('점수 열(PAPS 원기록/총점 또는 32문항/4덕목)을 지정해 주세요.', true); return false; }

    /* 학급 구분: 파일에 반 정보가 있으면 현재 학급과 맞는 반만 반영 (다른 반 혼입 방지) */
    var groups = groupByClass(recs);
    var known = groups.filter(function (g) { return g.key; });
    var s = St.get();
    var cur = currentClassInfo(s);
    var choice = null;
    var unknownCount = known.length && groups.length > known.length ? groups[groups.length - 1].recs.length : 0;
    if (known.length) {
      if (cur) {
        /* 학년을 모르는 학급 이름("3반")에 "1-3"과 "2-3"처럼 둘 이상이 맞으면 직접 고르게 함 */
        var hits = known.filter(function (g) { return sameClass(g, cur); });
        if (hits.length === 1) choice = hits[0];
      }
      if (!choice && !cur && known.length === 1) choice = known[0];
      if (!choice && !cur && known.length >= 2 && s.students.length) {
        /* 현재 명단과 이름이 가장 많이 겹치는 반을 자동 선택 */
        var best = null, bestN = 0;
        known.forEach(function (g) { var n = nameOverlap(s.students, g.recs); if (n > bestN) { bestN = n; best = g; } });
        if (best && bestN >= Math.max(3, Math.ceil(0.6 * Math.min(s.students.length, best.recs.length)))) choice = best;
      }
      if (!choice) { renderClassPanel(kind, pd, col, groups, cur); return 'panel'; }
      recs = choice.recs.slice();
      /*
       * 고른 반 안에도 명단에 없는 학생이 있으면 확인.
       * 설문(구글폼)은 학번을 학생이 직접 적으므로, 다른 반 학생이 이 반 학번을 적으면 여기서 걸림.
       * 나이스(PAPS) 파일의 반은 공식이므로 그대로 반영(전학생 등 새 학생 추가가 정상).
       */
      if (kind === 'survey' && s.students.length) {
        var mtc = P.matchToRoster(s.students, recs);
        if (mtc.unmatched.length) {
          renderUnmatchedPanel(kind, pd, col, recs, mtc, { excluded: col.recs.length - recs.length, classCount: known.length, unknownCount: unknownCount, chosen: choice });
          return 'panel';
        }
      }
    } else if (s.students.length) {
      /* 파일에 반 정보가 없으면(나이스 조회 파일 등) 이름으로 학급을 확인: 현재 명단과 거의 안 겹치면
       * 저장된 학급 중 이름이 맞는 반으로 전환하고, 명단에 없는 학생은 섞기 전에 물어봄 */
      var named = recs.filter(function (r) { return r.name; });
      var switched = null;
      if (named.length >= 3) {
        var curHit = nameOverlap(s.students, named);
        if (curHit < Math.ceil(named.length * 0.5)) {
          var bestSaved = null, bestHit = 0;
          St.listSaved().forEach(function (e) {
            if (e.label === s.classLabel) return;
            var hit = nameOverlap((e.session && e.session.students) || [], named);
            if (hit > bestHit) { bestHit = hit; bestSaved = e; }
          });
          if (bestSaved && bestHit > curHit && bestHit >= Math.ceil(named.length * 0.6)) { switchClass(bestSaved.label); switched = bestSaved.label; }
        }
      }
      var s2 = St.get();
      if (s2.students.length) {
        var mt = P.matchToRoster(s2.students, recs);
        if (mt.unmatched.length) {
          renderUnmatchedPanel(kind, pd, col, recs, mt, { classCount: 0, unknownCount: 0, chosen: null, switched: switched });
          return 'panel';
        }
      }
      finishApply(kind, pd, recs, col, { excluded: 0, classCount: 0, chosen: null, switched: switched });
      return true;
    }
    finishApply(kind, pd, recs, col, { excluded: col.recs.length - recs.length, classCount: known.length, unknownCount: unknownCount, chosen: choice });
    return true;
  }

  /* 선택된 레코드를 현재 세션에 반영하고 검증 보고를 남김 */
  function finishApply(kind, pd, recs, col, extra) {
    var det = pd.det;
    var meta = { fileName: pd.fileName, sheetName: col.sheetName, papsGivenType: det.mapping.papsGivenType, neis: det.meta && det.meta.neis };
    var inferMsg = '';
    St.update(function (ss) {
      /* 고른 반의 학급 정보가 비어 있으면 채움 (학급 이름은 교사가 정한 것을 그대로 둔다) */
      if (extra.chosen && !ss.classInfo) { ss.classInfo = { grade: extra.chosen.grade, cls: extra.chosen.cls }; if (!ss.classLabel) ss.classLabel = extra.chosen.label; }
      var report = applyRecordsTo(ss, kind, recs, meta);
      report.skipped = col.skipped; report.duplicates = col.duplicates; report.noData = col.noData; report.partial = col.partial; report.rows = col.rows;
      report.excluded = extra.excluded || 0; report.classCount = extra.classCount || 0; report.unknownCount = extra.unknownCount || 0; report.chosen = extra.chosen ? extra.chosen.label : null;
      report.notInRoster = extra.notInRoster || 0; report.notInRosterNames = extra.notInRosterNames || [];
      ss.imports[kind] = report;
      if (meta.neis) {
        var inf = inferGenderInto(ss);
        if (inf.applied) inferMsg = ' 나이스 점수로 기준표를 대조해 ' + (inf.inf.gradeKeyShare >= 0.8 ? inf.inf.gradeKey + ' 기준표, ' : '') + '성별 ' + inf.applied + '명(남 ' + inf.inf.counts['남'] + ' 여 ' + inf.inf.counts['여'] + ')을 추정했습니다. 명단에서 확인하세요.';
      }
    });
    lastImport[kind] = pd;
    pending[kind] = null;
    clear($('#map-' + kind));
    var rep = St.get().imports[kind] || {};
    var msg = (extra.switched ? '이름이 맞는 ' + extra.switched + ' 학급으로 전환했습니다. ' : '') + (rep.added + rep.updated || recs.length) + '명의 자료를 반영했습니다' + (extra.chosen ? ' (' + extra.chosen.label + ' 학급)' : '') + (extra.excluded ? ' · 다른 반 ' + extra.excluded + '명은 제외' : '') + (extra.notInRoster ? ' · 명단에 없는 ' + extra.notInRoster + '명은 제외' : '') + '.';
    if (col.skipped.length) msg += ' 건너뛴 행 ' + col.skipped.length + '개는 1단계 검증 결과에서 확인하세요.';
    toast(msg + inferMsg);
  }

  /* 나이스 영역 점수와 기준표를 대조해 성별·학년(기준표) 추정 — 세션 객체를 직접 바꿈 */
  function inferGenderInto(ss) {
    var inf = S.inferFromNeis(ss.students, ss.options);
    var applied = 0;
    if (inf.inferred) {
      ss.students.forEach(function (st) {
        var r = inf.byId[st.id];
        if (r && !st.gender) { st.gender = r.gender; st.genderInferred = true; applied++; }
      });
      if (inf.gradeKey && inf.gradeKeyShare >= 0.8) {
        ss.options.schoolLevel = inf.gradeKey.charAt(0);
        ss.options.defaultGrade = parseInt(inf.gradeKey.slice(1), 10) || ss.options.defaultGrade;
      }
    }
    return { applied: applied, inf: inf };
  }

  /*
   * 파일에 명단(현재 학급)에 없는 학생이 있을 때: 섞기 전에 확인.
   * 다른 반 파일, 다른 반 학생의 학번 오기재, 전학생 등이 여기로 들어온다.
   * 기본 동작은 "명단 학생만 반영" — 다른 반 학생이 조용히 명단에 들어오지 않게 한다.
   */
  function renderUnmatchedPanel(kind, pd, col, recs, mt, extra) {
    var box = clear($('#map-' + kind));
    var s = St.get();
    var un = mt.unmatched, matched = mt.matched;
    var names = un.map(function (r) { return (r.no !== null && r.no !== undefined ? r.no + '번 ' : '') + (r.name || '(이름 없음)'); });
    var papsLike = kind === 'paps';   // 나이스 파일이면 전학생 추가가 정상일 수 있음
    var wrap = h('div', { class: 'map-box class-panel' },
      h('div', { class: 'row wrap' }, h('b', { text: '⚠ 명단에 없는 학생 ' + un.length + '명' })),
      h('p', { class: 'hint', text: '현재 화면' + (s.classLabel ? '(' + s.classLabel + ' 학급, ' : '(') + s.students.length + '명)의 명단과 이 파일(' + pd.fileName + ')을 맞춰 보니, 파일의 ' + un.length + '명이 명단에 없습니다'
        + (matched.length ? ' (명단과 연결된 학생 ' + matched.length + '명)' : '') + '. '
        + (kind === 'survey' ? '다른 반 학생이 이 반 학번을 적었거나, 번호를 잘못 적었을 수 있습니다.' : '다른 반 파일이거나, 전학생처럼 명단에 없는 학생일 수 있습니다.') }),
      h('p', { class: 'hint', text: '명단에 없는 학생: ' + names.slice(0, 20).join(' · ') + (names.length > 20 ? ' … 외 ' + (names.length - 20) + '명' : '') }));
    var cf = mt.conflicts || [];
    if (cf.length) wrap.appendChild(h('p', { class: 'hint', text: '번호는 같은데 이름이 다른 학생 ' + cf.length + '명: '
      + cf.slice(0, 10).map(function (x) { return (x.rec.no !== null && x.rec.no !== undefined ? x.rec.no + '번 ' : '') + '명단 "' + (x.student.name || '') + '" / 파일 "' + (x.rec.name || '') + '"'; }).join(' · ')
      + (cf.length > 10 ? ' …' : '') + ' — 그대로 합치면 명단 학생의 점수가 다른 학생 점수로 덮어써집니다.' }));
    if ((col.duplicates || []).length) wrap.appendChild(h('p', { class: 'hint', text: '이 파일에는 번호가 겹치는 행이 ' + col.duplicates.length + '건 있습니다 — 여러 반이 한 시트에 섞여 있을 수 있습니다.' }));
    var onlyRoster = h('button', { class: 'btn' + (papsLike ? '' : ' primary'), type: 'button', title: '명단에 있는 학생의 점수만 갱신하고, 명단에 없는 학생은 추가하지 않습니다',
      onclick: function () { finishApply(kind, pd, matched, col, { excluded: extra.excluded || 0, classCount: extra.classCount || 0, unknownCount: extra.unknownCount || 0, chosen: extra.chosen || null, switched: extra.switched || null, notInRoster: un.length, notInRosterNames: names }); } },
      '명단 학생만 반영 (' + matched.length + '명)');
    var all = h('button', { class: 'btn' + (papsLike ? ' primary' : ''), type: 'button', title: '명단에 없는 학생도 이 학급 명단에 추가합니다',
      onclick: function () { finishApply(kind, pd, recs, col, { excluded: extra.excluded || 0, classCount: extra.classCount || 0, unknownCount: extra.unknownCount || 0, chosen: extra.chosen || null, switched: extra.switched || null }); } },
      '모두 반영 (' + un.length + '명 추가)');
    var row = h('div', { class: 'row wrap', style: 'margin-top:.4rem' });
    if (papsLike) { row.appendChild(all); row.appendChild(onlyRoster); } else { row.appendChild(onlyRoster); row.appendChild(all); }
    row.appendChild(h('button', { class: 'btn', type: 'button', title: '현재 학급은 저장하고, 이 파일로 새 학급을 만듭니다', onclick: function () {
      var lbl = prompt('새 학급 이름을 입력하세요 (예: 1-3)', '');
      if (!lbl || !lbl.trim()) return;
      switchClass(lbl.trim());
      finishApply(kind, pd, recs, col, { excluded: 0, classCount: 0, chosen: extra.chosen || null });
    } }, '새 학급으로 불러오기'));
    row.appendChild(h('button', { class: 'btn ghost', type: 'button', onclick: function () { pending[kind] = null; clear(box); } }, '취소'));
    wrap.appendChild(row);
    box.appendChild(wrap);
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* 여러 반 파일: 어느 반을 불러올지 고르는 패널 (또는 현재 학급과 다른 반 경고) */
  function renderClassPanel(kind, pd, col, groups, cur) {
    var box = clear($('#map-' + kind));
    var s = St.get();
    var known = groups.filter(function (g) { return g.key; });
    var wrap = h('div', { class: 'map-box class-panel' });
    var title, desc;
    if (known.length >= 2) {
      title = '📚 ' + pd.fileName + ' — ' + known.length + '개 반 · ' + groups.reduce(function (a, g) { return a + g.uniq; }, 0) + '명';
      desc = '여러 반이 들어 있는 자료입니다. 반이 섞이지 않도록 한 반씩 불러옵니다. 불러올 반을 고르거나, "모든 반을 각각 저장"한 뒤 상단 학급 전환에서 반을 바꿔 가며 편성하세요.';
    } else {
      title = '⚠ 학급이 다릅니다';
      desc = '현재 화면은 ' + (s.classLabel || (cur ? classLabelOf(cur) : '')) + ' 학급(' + s.students.length + '명)인데, 이 파일은 ' + known[0].label + ' 자료(' + known[0].recs.length + '명)입니다. 다른 반 자료가 섞이지 않도록 아직 반영하지 않았습니다.';
    }
    wrap.appendChild(h('div', { class: 'row wrap' }, h('b', { text: title })));
    wrap.appendChild(h('p', { class: 'hint', text: desc }));
    if (s.students.length) wrap.appendChild(h('p', { class: 'hint', text: '현재 화면: ' + (s.classLabel || '학급 이름 없음') + ' · ' + s.students.length + '명' + (cur ? '' : ' — 상단 학급 칸에 "1-3"처럼 적어 두면 다음부터 맞는 반만 자동으로 들어옵니다.') }));
    var saved = St.listSaved();
    var table = h('table', { class: 'class-table' });
    table.appendChild(h('thead', null, h('tr', null, h('th', { text: '반' }), h('th', { text: '인원' }), h('th', { text: '번호 범위' }), h('th', { text: '저장본' }), h('th'))));
    var tb = h('tbody');
    groups.forEach(function (g) {
      var nos = g.recs.map(function (r) { return r.no; }).filter(function (n) { return n !== null; });
      var range = nos.length ? Math.min.apply(null, nos) + '~' + Math.max.apply(null, nos) : '–';
      var isCur = cur && g.key && sameClass(g, cur);
      var sv = g.key ? saved.find(function (e) { return e.label === g.label; }) : null;
      var btnLabel = !g.key ? '현재 학급에 합치기' : isCur ? '현재 학급에 반영' : (s.students.length ? '이 반으로 전환해 불러오기' : '이 반 불러오기');
      tb.appendChild(h('tr', { class: isCur ? 'cur' : '' },
        h('td', null, h('b', { text: g.label }), !g.key ? h('span', { class: 'hint', text: ' (학번에 반이 없는 응답)' }) : null),
        h('td', { text: g.uniq + '명' + (g.recs.length > g.uniq ? ' (중복 ' + (g.recs.length - g.uniq) + ')' : '') }), h('td', { text: range }),
        h('td', { class: 'hint', text: sv ? '있음 · ' + ((sv.session && sv.session.students) || []).length + '명' + (sv.session && sv.session.result ? ' · 편성됨' : '') : '' }),
        h('td', null, h('button', { class: 'btn small' + (isCur ? ' primary' : ''), type: 'button', onclick: function () { importGroup(kind, pd, col, groups, g, cur); } }, btnLabel))));
    });
    table.appendChild(tb);
    wrap.appendChild(table);
    var actions = h('div', { class: 'row wrap', style: 'margin-top:.6rem' });
    if (known.length >= 2) actions.appendChild(h('button', { class: 'btn primary', type: 'button', title: '반마다 학급 저장본을 만들거나 갱신합니다 (이미 저장된 반은 자료를 합침)', onclick: function () { saveAllClasses(kind, pd, col, groups); } }, '모든 반을 각각 저장 (' + known.length + '개 반)'));
    if (known.length === 1 && s.students.length) actions.appendChild(h('button', { class: 'btn ghost', type: 'button', onclick: function () {
      if (confirm('정말 다른 반 자료를 현재 학급에 합칠까요? 번호가 같은 학생이 덮어써질 수 있습니다.')) finishApply(kind, pd, col.recs, col, { excluded: 0, classCount: groups.length, chosen: null });
    } }, '그래도 현재 학급에 합치기'));
    actions.appendChild(h('button', { class: 'btn ghost', type: 'button', onclick: function () { pending[kind] = null; clear(box); } }, '취소'));
    wrap.appendChild(actions);
    if (col.skipped.length) wrap.appendChild(h('div', { class: 'warn', text: '건너뛴 행 ' + col.skipped.length + '개: ' + col.skipped.slice(0, 5).map(function (x) { return (x.sheet || '') + x.row + '행 ' + x.reason + (x.text ? ' "' + x.text + '"' : ''); }).join(' · ') + (col.skipped.length > 5 ? ' …' : '') }));
    box.appendChild(wrap);
  }
  function importGroup(kind, pd, col, groups, g, cur) {
    var isCur = cur && g.key && sameClass(g, cur);
    /* 현재 화면과 다른 반을 고르면 명단이 비어 있어도 그 반으로 전환 — 다른 반 이름 아래에 이 반 자료가 들어가지 않게 */
    if (g.key && !isCur) switchClass(g.label, { grade: g.grade, cls: g.cls });
    var recs = g.recs.slice(), extra = { excluded: col.recs.length - recs.length, classCount: groups.length, chosen: g.key ? g : null };
    var cs = St.get();
    /* "반 미상" 줄을 현재 학급에 합칠 때도 명단에 없는 학생은 먼저 확인 */
    if (!g.key && cs.students.length) {
      var mt = P.matchToRoster(cs.students, recs);
      if (mt.unmatched.length) { renderUnmatchedPanel(kind, pd, col, recs, mt, extra); return; }
    }
    finishApply(kind, pd, recs, col, extra);
  }
  /* 학급 전환: 현재 화면을 학급 이름으로 저장하고, 저장본(없으면 새 세션)을 불러옴 */
  function switchClass(label, classInfo, quiet) {
    var s = St.get();
    var savedPrev = false;
    if (s.students.length) {
      var curLabel = s.classLabel || (s.classInfo ? classLabelOf(s.classInfo) : '');
      if (!curLabel) curLabel = prompt('현재 화면의 학급 이름을 정해 저장합니다 (예: 1-3). 비우면 저장하지 않습니다.', '') || '';
      if (curLabel.trim()) { St.putSaved(curLabel.trim(), s); savedPrev = true; }
    }
    var target = St.getSaved(label);
    if (!target) { target = St.newSession(); target.classLabel = label; target.classInfo = classInfo || P.parseClass(label) || null; }
    St.replace(target);
    pending = { paps: null, survey: null }; lastImport = { paps: null, survey: null };
    clear($('#map-paps')); clear($('#map-survey'));
    if (!quiet) toast(label + ' 학급으로 전환했습니다' + (savedPrev ? ' (이전 학급은 저장됨)' : '') + '.');
    return savedPrev;
  }
  /* ---------- 새 반 추가 ---------- */
  /* 다음 반 이름 제안: 현재·저장된 학급이 "1-3" 꼴이면 같은 학년의 가장 큰 반 + 1 */
  function suggestNextClass(s) {
    var cur = currentClassInfo(s);
    if (!cur || cur.cls === null || cur.cls === undefined || cur.grade === null || cur.grade === undefined) return '';
    var mx = cur.cls;
    St.listSaved().forEach(function (e) { var pc = P.parseClass(e.label); if (pc && pc.grade === cur.grade && pc.cls > mx) mx = pc.cls; });
    return cur.grade + '-' + (mx + 1);
  }
  /* 학생과 무관한 편성 설정은 새 반에도 이어받음 (제약·주장처럼 학생에 묶인 설정은 제외) */
  var CARRY_OPTIONS = ['teamCount', 'genderBalance', 'genderSeparate', 'teamCountM', 'teamCountF', 'papsTolerance', 'includeBmi', 'schoolLevel', 'defaultGrade', 'papsGivenType', 'draftMode', 'creditFitnessWeight', 'draftTimerSec', 'draftAnonymous'];
  function addNewClass() {
    var s = St.get();
    var lbl = prompt('새로 추가할 반 이름을 입력하세요 (예: 1-4)\n현재 학급은 저장해 두고, 비어 있는 새 반을 엽니다.', suggestNextClass(s));
    if (lbl === null) return;
    lbl = lbl.trim();
    if (!lbl) return;
    if (lbl === (s.classLabel || '')) { toast('지금 화면이 이미 "' + lbl + '" 학급입니다.'); return; }
    if (St.listSaved().some(function (e) { return e.label === lbl; })) {
      if (confirm('"' + lbl + '" 학급은 이미 저장되어 있습니다. 그 학급으로 전환할까요?')) switchClass(lbl);
      return;
    }
    var keep = {};
    CARRY_OPTIONS.forEach(function (k) { if (s.options[k] !== undefined) keep[k] = s.options[k]; });
    var savedPrev = switchClass(lbl, null, true);
    St.update(function (ss) { Object.assign(ss.options, keep); }, { noUndo: true });
    St.putSaved(lbl, St.get());   // 학급 전환 목록에 바로 보이도록
    render();
    if (root.AgoraWizard && root.AgoraWizard.isOn()) root.AgoraWizard.go(0);
    toast('새 반 "' + lbl + '"을(를) 추가했습니다' + (savedPrev ? ' (이전 학급은 저장됨)' : '') + '. 1단계에서 자료를 올리세요.');
  }
  /* ---------- 학급 목록 순서 바꾸기 ---------- */
  var orderDrag = null;
  function renderOrderList() {
    var list = clear($('#class-order-list'));
    var saved = St.listSaved(), cur = St.get().classLabel || '';
    if (!saved.length) { list.appendChild(h('li', { class: 'empty', text: '저장된 학급이 없습니다. "학급 저장"이나 "＋ 새 반"으로 학급을 만들면 여기에 나타납니다.' })); }
    saved.forEach(function (e, i) {
      var ss = e.session || {};
      var li = h('li', { class: e.label === cur ? 'cur' : '', draggable: true, dataset: { label: e.label } },
        h('span', { class: 'grip', text: '⠿', title: '끌어서 옮기기' }),
        h('span', { class: 'nm' }, h('b', { text: e.label }), h('span', { class: 'hint', text: ' ' + (ss.students || []).length + '명' + (ss.result ? ' · 편성됨' : '') + (e.label === cur ? ' · 현재' : '') })),
        h('button', { class: 'btn small', type: 'button', disabled: i === 0, title: '위로', 'aria-label': e.label + ' 위로', onclick: function () { St.moveSaved(e.label, -1); afterOrderChange(e.label, -1); } }, '▲'),
        h('button', { class: 'btn small', type: 'button', disabled: i === saved.length - 1, title: '아래로', 'aria-label': e.label + ' 아래로', onclick: function () { St.moveSaved(e.label, 1); afterOrderChange(e.label, 1); } }, '▼'));
      li.addEventListener('dragstart', function (ev) { orderDrag = e.label; ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', e.label); } catch (err) { /* ignore */ } li.classList.add('dragging'); });
      li.addEventListener('dragend', function () { orderDrag = null; li.classList.remove('dragging'); $$('#class-order-list li').forEach(function (x) { x.classList.remove('over'); }); });
      li.addEventListener('dragover', function (ev) { if (orderDrag && orderDrag !== e.label) { ev.preventDefault(); li.classList.add('over'); } });
      li.addEventListener('dragleave', function () { li.classList.remove('over'); });
      li.addEventListener('drop', function (ev) {
        ev.preventDefault();
        if (!orderDrag || orderDrag === e.label) return;
        var labels = St.listSaved().map(function (x) { return x.label; });
        var from = labels.indexOf(orderDrag), to = labels.indexOf(e.label);
        if (from < 0 || to < 0) return;
        labels.splice(to, 0, labels.splice(from, 1)[0]);   // 끌어온 줄을 놓은 줄 자리에
        St.reorderSaved(labels);
        orderDrag = null;
        afterOrderChange();
      });
      list.appendChild(li);
    });
    $('#btn-order-sort').disabled = saved.length < 2;
  }
  /* 순서를 바꾼 뒤: 목록·상단 선택 칸을 다시 그리고, 방금 누른 ▲▼에 초점을 돌려줌 */
  function afterOrderChange(label, dir) {
    renderOrderList(); renderTop(St.get());
    if (!label) return;
    var li = $$('#class-order-list li').filter(function (x) { return x.dataset.label === label; })[0];
    if (!li) return;
    var btns = $$('button', li), b = btns[dir < 0 ? 0 : 1];
    if (b && b.disabled) b = btns[dir < 0 ? 1 : 0];
    if (b) b.focus();
  }
  function openOrderDialog() {
    var s = St.get();
    /* 현재 학급도 이름이 있으면 저장본을 갱신해 목록에 함께 보이게 */
    if (s.classLabel && s.students.length) St.putSaved(s.classLabel, s);
    renderOrderList(); renderTop(St.get());
    var dlg = $('#class-order');
    if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', '');
  }
  function closeOrderDialog() { var dlg = $('#class-order'); if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); }
  /* 여러 반 파일의 모든 반을 각각 학급 저장본으로 (현재 학급과 같은 반은 현재 화면에 반영) */
  function saveAllClasses(kind, pd, col, groups) {
    var s = St.get();
    var cur = currentClassInfo(s);
    var det = pd.det;
    var meta = { fileName: pd.fileName, sheetName: col.sheetName, papsGivenType: det.mapping.papsGivenType, neis: det.meta && det.meta.neis };
    var known = groups.filter(function (g) { return g.key; }), done = [], curGroup = null;
    known.forEach(function (g) {
      if (cur && s.students.length && sameClass(g, cur)) { curGroup = g; return; }
      var ses = St.getSaved(g.label) || St.newSession();
      ses.classLabel = g.label;
      if (!ses.classInfo) ses.classInfo = { grade: g.grade, cls: g.cls };
      var rep = applyRecordsTo(ses, kind, g.recs, meta);
      rep.skipped = []; rep.duplicates = []; rep.rows = g.recs.length; rep.excluded = 0; rep.classCount = groups.length; rep.chosen = g.label;
      ses.imports[kind] = rep;
      if (meta.neis) inferGenderInto(ses);
      St.putSaved(g.label, ses);
      done.push(g.label);
    });
    if (curGroup) finishApply(kind, pd, curGroup.recs, col, { excluded: col.recs.length - curGroup.recs.length, classCount: groups.length, chosen: curGroup });
    else {
      pending[kind] = null; clear($('#map-' + kind));
      if (!s.students.length && done.length) St.loadSaved(done[0]);
    }
    render();
    toast(done.length + '개 반을 각각 저장했습니다' + (!s.students.length && done.length ? ' · ' + done[0] + ' 학급을 열었습니다' : '') + '. 상단 학급 전환에서 반을 바꿔 가며 편성하세요.');
  }

  /* 레코드를 세션 객체에 합침 (번호 기준, 없으면 이름). 반환: 검증 보고 */
  function applyRecordsTo(s, kind, recs, meta) {
    var byKey = {};
    s.students.forEach(function (st) { var k = keyOf(st); if (k) byKey[k] = st; });
    /*
     * 학생 연결 순서: ① 이름이 명단에 한 명뿐이면 이름으로 (학생이 설문에 학번을 잘못 적어도 연결)
     *               ② 아니면 번호로. 같은 번호인데 이름이 다르고 그 이름이 파일 안의 다른 학생이면 새 학생으로 둠.
     * 나이스(PAPS) 파일의 번호는 공식이므로, 이름으로 연결된 학생의 번호가 다르면 나이스 번호로 고침.
     */
    var byName = {};
    s.students.forEach(function (st) { if (st.name) { var nk = normName(st.name); (byName[nk] = byName[nk] || []).push(st); } });
    var fileNames = {}; recs.forEach(function (r) { if (r.name) fileNames[normName(r.name)] = (fileNames[normName(r.name)] || 0) + 1; });
    var added = 0, updated = 0, mism = [], touched = {}, renumbered = [], usedBy = {};
    recs.forEach(function (r) {
      var k = keyOf(r);
      var st = null;
      var nk = r.name ? normName(r.name) : null;
      if (nk && byName[nk] && byName[nk].length === 1 && fileNames[nk] === 1) st = byName[nk][0];
      if (!st && k && byKey[k]) {
        var cand = byKey[k];
        /*
         * 번호는 같은데 이름이 다를 때:
         *  - 나이스(PAPS) 파일의 번호·이름은 공식이므로 같은 학생으로 보고 이름을 고침
         *    (단, 명단 그 학생의 이름이 파일에 따로 있으면 서로 다른 학생)
         *  - 설문은 다른 반 학생이 이 반 학번·번호를 적은 경우가 많아 다른 학생으로 둠
         *    (그러지 않으면 명단 학생의 점수가 다른 반 학생 점수로 덮어써짐)
         */
        if (cand.name && nk && normName(cand.name) !== nk) { if (kind === 'paps' && !fileNames[normName(cand.name)]) st = cand; }
        else st = cand;
      }
      if (st && usedBy[st.id] && usedBy[st.id] !== (nk || k)) st = null;   // 한 학생에 두 행이 붙지 않도록
      if (st && kind === 'paps' && r.no !== null && r.no !== undefined && st.no !== r.no && nk && st.name && normName(st.name) === nk) {
        renumbered.push({ name: st.name, from: st.no, to: r.no });
        st.no = r.no;
      }
      if (!st) {
        st = { id: k || ('u' + Date.now() + Math.floor(Math.random() * 1e6)), no: r.no === undefined ? null : r.no, name: r.name || null, gender: null,
               papsRaw: null, papsGiven: null, items: null, virtuesGiven: null, source: { paps: false, survey: false } };
        if (s.students.some(function (x) { return x.id === st.id; })) st.id = 'u' + Date.now().toString(36) + Math.floor(Math.random() * 1e6);
        s.students.push(st); if (k && !byKey[k]) byKey[k] = st; added++; touched[st.id] = true;
      } else {
        if (!touched[st.id]) { updated++; touched[st.id] = true; }   // 같은 학생이 두 행이면 한 명으로 셈
        /* 같은 번호인데 이름이 다르면 보고 (나이스 이름을 공식으로 봄) */
        if (st.name && r.name && normName(st.name) !== normName(r.name)) {
          mism.push({ no: r.no, roster: st.name, file: r.name, kept: kind === 'paps' ? 'file' : 'roster' });
          if (kind === 'paps') st.name = r.name;
        }
      }
      usedBy[st.id] = nk || k;
      if (!st.source) st.source = { paps: false, survey: false };
      if (!st.name && r.name) st.name = r.name;
      if (r.gender) { st.gender = r.gender; st.genderInferred = false; }
      if (r.grade && !st.grade) st.grade = r.grade;
      if (r.cls !== null && r.cls !== undefined && (st.cls === null || st.cls === undefined)) st.cls = r.cls;
      if (kind === 'paps') {
        st.source.paps = true;
        if (r.papsRaw) st.papsRaw = r.papsRaw;
        if (r.papsGiven !== null && r.papsGiven !== undefined) st.papsGiven = r.papsGiven;
        st.papsNeis = r.papsNeis || null;
        if (r.items && !st.items) st.items = r.items;
        if (r.virtuesGiven && !st.virtuesGiven) st.virtuesGiven = r.virtuesGiven;
      } else {
        st.source.survey = true;
        if (r.items) st.items = r.items;
        if (r.virtuesGiven) st.virtuesGiven = r.virtuesGiven;
        if (r.papsRaw && !st.papsRaw) st.papsRaw = r.papsRaw;
        if (r.papsGiven !== null && r.papsGiven !== undefined && st.papsGiven === null) st.papsGiven = r.papsGiven;
        if (r.papsNeis && !st.papsNeis) st.papsNeis = r.papsNeis;
      }
    });
    sortStudents(s.students);
    /* 학급 식별 정보 보완 */
    var withCls = recs.find(function (r) { return r.cls !== null && r.cls !== undefined; });
    if (!s.classInfo && withCls) s.classInfo = { grade: withCls.grade, cls: withCls.cls };
    else if (s.classInfo && (s.classInfo.grade === null || s.classInfo.grade === undefined)) {
      var wg = recs.find(function (r) { return r.cls === s.classInfo.cls && r.grade !== null && r.grade !== undefined; });
      if (wg) s.classInfo.grade = wg.grade;
    }
    if (!s.classLabel && s.classInfo) s.classLabel = classLabelOf(s.classInfo);
    if (meta.papsGivenType) s.options.papsGivenType = meta.papsGivenType;
    return { fileName: meta.fileName, sheetName: meta.sheetName, rowCount: recs.length, added: added, updated: updated, nameMismatch: mism, renumbered: renumbered, at: new Date().toISOString() };
  }
  function applyImport(kind, recs, meta) {
    St.update(function (s) { s.imports[kind] = applyRecordsTo(s, kind, recs, meta); });
  }
  function sortStudents(list) {
    list.sort(function (a, b) {
      var an = a.no === null || a.no === undefined, bn = b.no === null || b.no === undefined;
      if (!an && !bn) return a.no - b.no;
      if (!an) return -1; if (!bn) return 1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });
  }

  function renderImportStatus(s) {
    ['paps', 'survey'].forEach(function (kind) {
      var el = clear($('#import-status-' + kind));
      var im = s.imports && s.imports[kind];
      var cnt = s.students.filter(function (st) { return st.source && st.source[kind]; }).length;
      if (im) {
        var nStu = (im.added !== undefined && im.updated !== undefined) ? im.added + im.updated : im.rowCount;
        var line = h('div', { class: 'ok' }, '✔ ' + im.fileName + (im.sheetName && im.sheetName !== 'CSV' && im.sheetName !== 'sheet1' ? ' / ' + im.sheetName : '') + ' · ' + nStu + '명 반영'
          + (im.added !== undefined && im.updated !== undefined ? ' (새로 ' + im.added + (im.updated ? ' · 기존 갱신 ' + im.updated : '') + (im.rowCount > nStu ? ' · ' + im.rowCount + '행' : '') + ')' : '') + (im.chosen ? ' · ' + im.chosen + ' 학급' : '') + ' · 현재 ' + cnt + '명');
        if (lastImport[kind] && lastImport[kind].fileName === im.fileName) {
          line.appendChild(h('button', { class: 'btn ghost small adv', type: 'button', style: 'margin-left:.5rem', title: '열 인식이 잘못됐다면 직접 고쳐 다시 반영', onclick: function () { pending[kind] = lastImport[kind]; renderMapping(kind); } }, '열 매핑 수정'));
          if (im.excluded) line.appendChild(h('button', { class: 'btn ghost small', type: 'button', style: 'margin-left:.3rem', title: '이 파일의 다른 반을 불러오거나 모든 반을 각각 저장', onclick: function () {
            var pd = lastImport[kind]; pending[kind] = pd; var col = collectRecords(pd); renderClassPanel(kind, pd, col, groupByClass(col.recs), currentClassInfo(St.get()));
          } }, '다른 반 보기'));
        }
        el.appendChild(line);
        /* 검증 보고 */
        var issues = [];
        if (im.excluded) issues.push('다른 반 ' + (im.excluded - (im.unknownCount || 0)) + '명 제외' + (im.classCount ? ' (파일에 ' + im.classCount + '개 반)' : '') + (im.unknownCount ? ' · 반 미상 ' + im.unknownCount + '명 제외' : ''));
        if (im.notInRoster) issues.push('명단에 없는 ' + im.notInRoster + '명 제외');
        if (im.skipped && im.skipped.length) issues.push('건너뛴 행 ' + im.skipped.length);
        if (im.duplicates && im.duplicates.length) issues.push('번호 중복 ' + im.duplicates.length + '건');
        if (im.nameMismatch && im.nameMismatch.length) issues.push('이름 불일치 ' + im.nameMismatch.length + '건');
        if (im.renumbered && im.renumbered.length) issues.push('번호 정정 ' + im.renumbered.length + '명');
        if (im.partial) issues.push('응답 일부 누락 ' + im.partial + '명');
        if (im.noData) issues.push('점수 없는 행 ' + im.noData);
        if (issues.length) {
          var dt = h('details', { class: 'import-detail' }, h('summary', { text: '⚠ 검증: ' + issues.join(' · ') }));
          var ul = h('ul');
          (im.skipped || []).slice(0, 30).forEach(function (x) { ul.appendChild(h('li', { text: (x.sheet || '') + x.row + '행 건너뜀 — ' + x.reason + (x.text ? ' "' + x.text + '"' : '') })); });
          if ((im.skipped || []).length > 30) ul.appendChild(h('li', { class: 'hint', text: '… 외 ' + (im.skipped.length - 30) + '행' }));
          (im.duplicates || []).forEach(function (d) { ul.appendChild(h('li', { text: (d.key ? d.key + ' ' : '') + (d.no !== null && d.no !== undefined ? d.no + '번' : d.name) + ' — ' + d.rows.join(', ') + '행에 중복 (마지막 행 적용)' })); });
          (im.nameMismatch || []).forEach(function (x) { ul.appendChild(h('li', { text: x.no + '번 이름 불일치 — 명단 "' + x.roster + '" / 파일 "' + x.file + '" → ' + (x.kept === 'file' ? '나이스 파일 이름으로 바꿈' : '명단 이름 유지') + '. 같은 번호의 다른 학생이라면 반이 섞였는지 확인하세요.' })); });
          (im.renumbered || []).forEach(function (x) { ul.appendChild(h('li', { text: x.name + ' — 설문의 번호 ' + x.from + '번을 나이스 번호 ' + x.to + '번으로 고쳤습니다 (이름으로 연결).' })); });
          if (im.partial) ul.appendChild(h('li', { text: '32문항 중 일부에 응답이 없는 학생 ' + im.partial + '명 — 덕목별 5문항 이상이면 평균을 쓰고, 미만이면 학급 평균으로 대체합니다.' }));
          if (im.noData) ul.appendChild(h('li', { text: '점수 열이 비어 있는 행 ' + im.noData + '개 — 명단에는 들어가며 결측(대체)으로 표시됩니다.' }));
          if (im.notInRoster) ul.appendChild(h('li', { text: '명단에 없는 ' + im.notInRoster + '명은 반영하지 않았습니다' + ((im.notInRosterNames || []).length ? ' — ' + im.notInRosterNames.slice(0, 20).join(' · ') + (im.notInRosterNames.length > 20 ? ' …' : '') : '') + '. 다른 반 학생이 이 반 학번을 적었거나, 전학생처럼 명단에 없는 학생입니다.' }));
          if (im.excluded) ul.appendChild(h('li', { text: '다른 반 ' + im.excluded + '명은 반영하지 않았습니다. 그 반을 편성하려면 "다른 반 보기"에서 반을 고르거나 모든 반을 각각 저장하세요.' }));
          dt.appendChild(ul);
          el.appendChild(dt);
        }
      }
      else el.appendChild(h('div', { class: 'hint' }, cnt ? cnt + '명에게 자료가 있습니다.' : '아직 불러온 자료가 없습니다.'));
    });
  }

  function bindImportEvents() {
    $$('.file-input').forEach(function (inp) {
      inp.addEventListener('change', function () { if (inp.files && inp.files[0]) loadRowsFromFile(inp.dataset.kind, inp.files[0]); inp.value = ''; });
    });
    $$('.dropzone').forEach(function (dz) {
      dz.addEventListener('dragover', function (e) { e.preventDefault(); dz.classList.add('over'); });
      dz.addEventListener('dragleave', function () { dz.classList.remove('over'); });
      dz.addEventListener('drop', function (e) {
        e.preventDefault(); dz.classList.remove('over');
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) loadRowsFromFile(dz.dataset.kind, f);
      });
    });
    $$('.btn-paste').forEach(function (b) { b.addEventListener('click', function () { var box = $('.paste-box[data-kind=' + b.dataset.kind + ']'); box.hidden = !box.hidden; if (!box.hidden) $('textarea', box).focus(); }); });
    $$('.btn-paste-cancel').forEach(function (b) { b.addEventListener('click', function () { $('.paste-box[data-kind=' + b.dataset.kind + ']').hidden = true; }); });
    $$('.btn-paste-apply').forEach(function (b) {
      b.addEventListener('click', function () {
        var box = $('.paste-box[data-kind=' + b.dataset.kind + ']');
        var text = $('textarea', box).value;
        if (!text.trim()) { toast('붙여넣은 내용이 없습니다.', true); return; }
        setPending(b.dataset.kind, '붙여넣은 표', [{ name: 'CSV', rows: P.parseDelimitedText(text) }]);
        box.hidden = true;
      });
    });
  }

  /* ============================================================
   * 2. 명단
   * ============================================================ */
  function renderRoster(s, prep) {
    /* 줄을 새로 만든 뒤 화면의 표와 맞춰 고침(syncRows) — 표를 지우고 다시 그리면 화면이 위로 튀고 입력 중인 칸이 풀림 */
    var body = $('#roster-body'), rows = [];
    var byId = {}; prep.forEach(function (p) { byId[p.id] = p; });
    /* 종목 수행능력 열: 종목이 있거나 기준이 PAPS가 아닐 때 (오늘 종목) */
    /* 1차 기준에 쓰는 종목·항목마다 한 칸 (여러 개면 칸도 여러 개) */
    var items = S.itemsOf(s.options), sport = items.length ? S.sportLabel(s.options) : '';
    var showSkill = !!((s.sports && s.sports.length) || (s.options.fitnessBasis && s.options.fitnessBasis !== 'paps'));
    var thS = $('#th-skill');
    $$('th.th-skill-extra').forEach(function (x) { x.parentNode.removeChild(x); });
    thS.hidden = !showSkill;
    thS.textContent = items.length ? items[0] + (items.length === 1 ? ' 수행' : '') : '수행능력';
    var thAfter = thS;
    items.slice(1).forEach(function (it) { var th = h('th', { class: 'th-skill-extra', text: it, title: it + ' 기록 (원점수 그대로)' }); thAfter.parentNode.insertBefore(th, thAfter.nextSibling); thAfter = th; th.hidden = !showSkill; });
    $('#skill-tools').hidden = !showSkill;
    $('#skill-tools-hint').textContent = !items.length ? '3단계에서 "＋ 종목 추가"로 종목을 먼저 만드세요.'
      : (s.sports.length > items.length ? '표에는 3단계에서 고른 항목(' + sport + ')만 보입니다. ' : '') + '⏎ 칸에 기록(원점수)을 넣고 Enter를 누르면 다음 학생 칸으로 넘어갑니다.';
    if (!s.students.length) {
      rows.push(h('tr', null, h('td', { colspan: 11, class: 'empty', text: '1단계에서 자료를 불러오거나 "학생 추가"로 직접 입력하세요.' })));
    }
    s.students.forEach(function (st) {
      var p = byId[st.id];
      var inactive = !St.isActive(st);
      var tr = h('tr', { dataset: { id: st.id }, class: inactive ? 'inactive' : '', title: inactive ? (St.STATUS_LABEL[st.status] || '') + ' — 오늘 편성에서 제외' : '' });
      tr.appendChild(h('td', null, h('input', { type: 'number', min: 1, 'data-field': 'no', value: st.no === null || st.no === undefined ? '' : st.no, title: '출석번호 (파일의 번호 그대로)' })));
      tr.appendChild(h('td', null, h('input', { type: 'text', 'data-field': 'name', value: st.name || '', placeholder: '이름' })));
      /* 성별: 한 번 누르는 남·여 버튼 (고르는 목록 대신). 추정한 성별은 옅게 표시하고, 한 번 누르면 확정 */
      var guess = !!(st.gender && st.genderInferred);
      tr.appendChild(h('td', null, h('div', { class: 'gcell' },
        h('div', { class: 'gseg' + (st.gender ? '' : ' blank') + (guess ? ' guess' : ''), role: 'group', 'aria-label': '성별' },
          ['남', '여'].map(function (g) {
            var on = st.gender === g;
            return h('button', { type: 'button', 'data-g': g, class: (g === '남' ? 'm' : 'f') + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false',
              title: on ? (guess ? '나이스 점수와 기준표를 대조해 추정한 성별입니다. 맞으면 한 번 눌러 확정하고, 틀리면 다른 쪽을 누르세요.' : null)
                : g + '학생으로 표시 · Shift를 누른 채 누르면 방금 누른 학생부터 이 학생까지 한꺼번에 바뀝니다' }, g);
          })),
        guess ? h('span', { class: 'badge', text: '추정', title: '나이스 점수와 기준표를 대조해 추정한 성별' }) : null)));
      /* PAPS */
      var papsTd = h('td', { class: 'num' });
      var d = p.papsDetail;
      if (st.papsRaw) {
        var lines = d && d.items ? Object.keys(d.items).map(function (k) {
          var it = d.items[k];
          return T.ITEMS[k].label + ' ' + it.value + T.ITEMS[k].unitLabel + ' → ' + it.points + '점 (' + it.grade + '등급' + (it.category ? ' · ' + it.category : '') + ')';
        }).join('\n') : '';
        var srcText = d && d.source === 'neis' ? '나이스 조회 양식의 영역별 점수를 그대로 사용'
          : d && d.source === 'official' ? '공식 기준표 (' + d.gradeKey + ' ' + d.gender + ')' : (d && d.source === 'relative' ? '학급 내 상대점수 (성별 또는 학년 기준표 없음)' : '');
        var scaledText = d && d.scaled ? '\n※ ' + d.nAreas + '개 영역만 있어 100점 만점으로 환산 (없음: ' + d.missing.join(', ') + ')' : '';
        /* 총점 칸은 교사가 직접 고칠 수 있음 (기록과 실제 수행 능력의 차이가 클 때). 원래 점수는 data-base 에 두고, 비우거나 같은 값이면 수정 해제 */
        var over = !!(d && d.overridden);
        var baseTotal = over ? d.computedTotal : (p.papsTotalImputed ? null : p.papsTotal);
        var hasBase = typeof baseTotal === 'number' && isFinite(baseTotal);
        var shown = over ? st.papsOverride : (hasBase ? Math.round(baseTotal * 10) / 10 : '');
        papsTd.appendChild(h('input', { type: 'number', step: 'any', min: 0, max: 100, 'data-field': 'papsOverride', 'data-base': hasBase ? baseTotal : '', value: shown,
          class: 'paps-edit' + (over ? ' edited' : ''), placeholder: p.papsTotalImputed ? fmt(p.papsTotal, 0) : '',
          title: srcText + '\n' + lines + scaledText + '\n\n숫자를 고치면 교사 수정 점수로 편성합니다. 칸을 비우면 원래 점수로 돌아갑니다.' }));
        papsTd.appendChild(h('span', { class: 'unit', text: '점' }));
        papsTd.appendChild(h('span', { class: 'badge', text: p.papsTotalGrade + '등급' }));
        if (over) {
          papsTd.appendChild(h('span', { class: 'badge warn', text: '교사 수정', title: '교사가 직접 고친 점수입니다.' + (hasBase ? ' 원래 점수 ' + fmt(baseTotal, 1) + '점' : '') }));
          papsTd.appendChild(h('button', { class: 'btn ghost small', type: 'button', 'data-action': 'reset-paps', title: hasBase ? '원래 점수(' + fmt(baseTotal, 1) + '점)로 되돌리기' : '수정한 점수 지우기' }, '↺'));
        }
        if (d && d.source === 'neis') papsTd.appendChild(h('span', { class: 'badge ok', text: '나이스', title: '나이스가 계산한 점수' }));
        if (d && d.source === 'relative') papsTd.appendChild(h('span', { class: 'badge warn', text: '상대', title: '성별(또는 학년) 기준표가 없어 학급 내 백분위로 매긴 점수입니다. 성별을 입력하면 공식 점수로 바뀝니다.' }));
        if (d && d.scaled) papsTd.appendChild(h('span', { class: 'badge warn', text: '환산', title: '일부 영역 기록이 없어 100점 만점으로 환산했습니다' }));
      } else {
        papsTd.appendChild(h('input', { type: 'number', step: 'any', 'data-field': 'papsGiven', value: st.papsGiven === null || st.papsGiven === undefined ? '' : st.papsGiven, placeholder: s.options.papsGivenType === 'grade' ? '등급' : '총점', style: 'max-width:5.5em' }));
        if (!p.papsTotalImputed) papsTd.appendChild(h('span', { class: 'hint', text: ' → ' + fmt(p.papsTotal, 0) + '점' }));
      }
      if (p.papsTotalImputed) papsTd.appendChild(h('span', { class: 'badge warn', text: '대체', title: 'PAPS 자료가 없어 학급 평균 점수로 채웠습니다' }));
      tr.appendChild(papsTd);
      /* 종목 수행능력 (오늘 종목) */
      if (!items.length) {
        var skTd = h('td', { class: 'num' });
        if (!showSkill) skTd.hidden = true; else skTd.appendChild(h('span', { class: 'hint', text: '종목 없음' }));
        tr.appendChild(skTd);
      }
      items.forEach(function (it, ii) {
        var td = h('td', { class: 'num' });
        if (!showSkill) td.hidden = true;
        var sv = S.skillValue(st, it), info = p.skillItems && p.skillItems[ii];
        var conv = info && info.points !== null && sv !== null && Math.abs(info.points - sv) > 0.05 ? ' → 편성용 ' + fmt(info.points, 0) + '점' : '';
        td.appendChild(h('input', { type: 'number', step: 'any', 'data-field': 'skill', 'data-sport': it, class: 'skill-edit', value: sv === null ? '' : sv,
          placeholder: ii === 0 && p.skillImputed && p.skillPoints !== null ? fmt(p.skillPoints, 0) : '',
          title: it + ' 기록 (원점수 그대로. 100이 넘어도 됩니다)' + conv + (items.length > 1 ? '\n' + sport + ' 평균(편성용) ' + fmt(p.skillPoints, 0) + '점' : '') + '\n비우면 ' + (items.length > 1 ? '나머지 항목 평균으로, 모두 비면 ' : '') + '학급 평균으로 채웁니다.' }));
        if (ii === 0 && p.skillImputed) td.appendChild(h('span', { class: 'badge warn', text: '대체', title: sport + ' 기록이 없어 학급 평균으로 채웁니다' }));
        tr.appendChild(td);
      });
      /* 덕목 */
      VK.forEach(function (k) {
        var td = h('td', { class: 'num' });
        if (st.items) td.appendChild(h('span', { title: '32문항 응답에서 계산' }, fmt(p.virtues[k], 2)));
        else td.appendChild(h('input', { type: 'number', step: '0.01', min: 1, max: 5, 'data-field': 'v_' + k, value: st.virtuesGiven && st.virtuesGiven[k] !== null && st.virtuesGiven[k] !== undefined ? st.virtuesGiven[k] : '', placeholder: '1~5', style: 'max-width:4.5em' }));
        tr.appendChild(td);
      });
      /* 참여 상태 + 자료 상태 */
      var stTd = h('td');
      stTd.appendChild(h('select', { 'data-field': 'status', class: 'status-select' + (inactive ? ' off' : ''), title: '결석·활동 제한·기록/심판 학생은 오늘 편성에서 빠집니다. 다시 "참여"로 바꾸면 원래 팀으로 돌아옵니다.' },
        h('option', { value: '', text: '참여', selected: !inactive }),
        Object.keys(St.STATUS_LABEL).map(function (k) { return h('option', { value: k, text: St.STATUS_LABEL[k], selected: st.status === k }); })));
      var src = st.source || {};
      stTd.appendChild(h('span', { class: 'badge ' + (src.paps || st.papsRaw || st.papsGiven !== null ? 'ok' : 'bad'), text: (src.paps || st.papsRaw || st.papsGiven !== null) ? 'PAPS' : 'PAPS 없음' }));
      stTd.appendChild(h('span', { class: 'badge ' + (st.items || st.virtuesGiven ? 'ok' : 'bad'), text: (st.items || st.virtuesGiven) ? (st.items ? '32문항' : '4덕목') : '설문 없음' }));
      if (p.virtueImputed) stTd.appendChild(h('span', { class: 'badge warn', text: '인성 대체', title: '일부 덕목이 결측이라 학급 평균으로 채웠습니다' }));
      if (!st.gender) stTd.appendChild(h('span', { class: 'badge', text: '성별 미상' }));
      tr.appendChild(stTd);
      tr.appendChild(h('td', null, h('button', { class: 'btn ghost small danger', type: 'button', title: '삭제', 'data-action': 'delete' }, '✕')));
      rows.push(tr);
    });
    syncRows(body, rows);
    /* 요약 */
    var m = s.students.filter(function (x) { return x.gender === '남'; }).length;
    var f = s.students.filter(function (x) { return x.gender === '여'; }).length;
    var u = s.students.length - m - f;
    renderGenderTools(s, m, f, u);
    var hasP = prep.filter(function (p) { return !p.papsTotalImputed; }).length;
    var hasK = sport ? prep.filter(function (p) { return !p.skillImputed; }).length : 0;
    var hasV = prep.filter(function (p) { return !p.virtueImputed && (p.items || p.virtuesGiven); }).length;
    var rel = prep.filter(function (p) { return p.papsDetail && p.papsDetail.source === 'relative'; }).length;
    var both = s.students.filter(function (x) { return x.source && x.source.paps && x.source.survey; }).length;
    var onlyP = s.students.filter(function (x) { return x.source && x.source.paps && !x.source.survey; }).length;
    var onlyS = s.students.filter(function (x) { return x.source && !x.source.paps && x.source.survey; }).length;
    var inact = St.inactiveStudents(s).length;
    var edited = prep.filter(function (p) { return p.papsDetail && p.papsDetail.overridden; }).length;
    var link =(s.imports && s.imports.paps && s.imports.survey) ? ' · 두 자료 연결 ' + both + '명' + (onlyP ? ' · PAPS만 ' + onlyP : '') + (onlyS ? ' · 설문만 ' + onlyS : '') : '';
    renderRosterCheck(s);
    $('#roster-summary').textContent = s.students.length ? ((s.classLabel ? s.classLabel + ' 학급 · ' : '') + '총 ' + s.students.length + '명 · 남 ' + m + ' 여 ' + f + (u ? ' 미상 ' + u : '') + ' · PAPS ' + hasP + '명' + (rel ? ' (상대점수 ' + rel + '명)' : '') + (edited ? ' (교사 수정 ' + edited + '명)' : '') + (showSkill && sport ? ' · ' + sport + ' ' + hasK + '명' : '') + ' · 인성 ' + hasV + '명' + link + (inact ? ' · 오늘 불참 ' + inact + '명 (편성 ' + (s.students.length - inact) + '명)' : '')) : '';
  }

  /* ---------- 다른 반 학생 점검 ----------
   * 이미 만들어 둔 명단에 다른 반 학생이 섞여 있는지 확인한다.
   *  (1) 자료에 적힌 반(학생.cls)이 이 학급과 다른 학생 → 지우기 대상
   *  (2) 출석번호가 겹치는 학생 (한 반에 같은 번호는 없음) → 나이스(PAPS) 자료가 있는 쪽을 이 반 학생으로 보고,
   *      설문만 있는 쪽을 지우기 대상으로. 가릴 수 없으면 지우지 않고 "확인하세요"로만 보여 준다.
   * 교사가 "이 반 학생"이라고 확인한 학생(crossClassOk)은 다시 묻지 않는다. */
  function crossClassSuspects(s) {
    var cur = currentClassInfo(s);
    var ok = {}; (s.crossClassOk || []).forEach(function (id) { ok[id] = true; });
    var remove = [], review = [], picked = {};
    function clsOf(st) { return { grade: st.grade === undefined ? null : st.grade, cls: st.cls }; }
    function otherClass(st) { return cur && st.cls !== null && st.cls !== undefined && !sameClass(clsOf(st), cur); }
    /* (1) 반이 다른 학생 */
    s.students.forEach(function (st) {
      if (ok[st.id] || picked[st.id]) return;
      if (otherClass(st)) { remove.push({ st: st, why: '자료에 ' + classLabelOf(clsOf(st)) + ' 반으로 적혀 있음' }); picked[st.id] = true; }
    });
    /* (2) 출석번호가 겹치는 묶음 */
    var byNo = {};
    s.students.forEach(function (st) { if (st.no !== null && st.no !== undefined) (byNo[st.no] = byNo[st.no] || []).push(st); });
    Object.keys(byNo).forEach(function (no) {
      var grp = byNo[no].filter(function (st) { return !ok[st.id] && !picked[st.id]; });
      if (byNo[no].length < 2 || !grp.length) return;
      /* 이미 "반이 다름"으로 걸린 학생은 기준으로 삼지 않는다 (둘 다 지우게 되지 않도록) */
      var official = byNo[no].filter(function (st) { return st.source && st.source.paps && !picked[st.id]; });
      if (official.length === 1) {
        /* 나이스 자료가 있는 한 명만 이 반 학생 — 나머지는 다른 반 학생이 번호를 잘못 적은 쪽 */
        grp.forEach(function (st) {
          if (st.id === official[0].id) return;
          remove.push({ st: st, why: '출석번호 ' + no + '번이 ' + (official[0].name || '') + ' 학생과 겹침 (나이스 자료 없음)' });
          picked[st.id] = true;
        });
      } else {
        grp.forEach(function (st) { review.push({ st: st, why: '출석번호 ' + no + '번이 겹침 — 어느 쪽이 이 반 학생인지 확인하세요' }); picked[st.id] = true; });
      }
    });
    return { remove: remove, review: review };
  }
  function renderRosterCheck(s) {
    var box = $('#roster-check');
    if (!box) return;
    clear(box);
    var sus = crossClassSuspects(s);
    var all = sus.remove.concat(sus.review);
    box.hidden = !all.length;
    if (!all.length) return;
    var rmIds = sus.remove.map(function (x) { return x.st.id; });
    var allIds = all.map(function (x) { return x.st.id; });
    box.appendChild(h('div', { class: 'row wrap' }, h('b', { text: '⚠ 다른 반 학생으로 보이는 ' + all.length + '명' }),
      h('span', { class: 'hint', text: (s.classLabel ? s.classLabel + ' 학급' : '이 학급') + ' 명단(' + s.students.length + '명)에 다른 반 자료가 섞인 것 같습니다. 확인한 뒤 지우거나, 이 반 학생이면 그대로 두세요.' })));
    var ul = h('ul', { class: 'check-list' });
    all.slice(0, 30).forEach(function (x) { ul.appendChild(h('li', null, h('b', { text: label(x.st) }), h('span', { class: 'hint', text: ' — ' + x.why }))); });
    if (all.length > 30) ul.appendChild(h('li', { class: 'hint', text: '… 외 ' + (all.length - 30) + '명' }));
    box.appendChild(ul);
    var row = h('div', { class: 'row wrap' });
    if (rmIds.length) row.appendChild(h('button', { class: 'btn primary small', type: 'button', title: '반이 다른 학생만 명단에서 지웁니다 (되돌리기로 복구할 수 있습니다)', onclick: function () {
      if (!confirm(sus.remove.length + '명을 명단에서 지울까요?\n\n' + sus.remove.slice(0, 15).map(function (x) { return label(x.st) + ' (' + x.why + ')'; }).join('\n') + (sus.remove.length > 15 ? '\n…' : '') + '\n\n잘못 지웠으면 위의 "되돌리기"를 누르세요.')) return;
      removeStudents(rmIds);
      toast(rmIds.length + '명을 명단에서 지웠습니다. 잘못 지웠으면 "되돌리기"를 누르세요.');
    } }, '다른 반 학생 지우기 (' + rmIds.length + '명)'));
    row.appendChild(h('button', { class: 'btn ghost small', type: 'button', title: '모두 이 반 학생입니다 — 다시 묻지 않습니다', onclick: function () {
      St.update(function (ss) { ss.crossClassOk = (ss.crossClassOk || []).concat(allIds).filter(function (v, i, a) { return a.indexOf(v) === i; }); });
      toast('이 반 학생으로 확인했습니다. 명단에서 학생을 지우려면 각 줄의 삭제 단추를 누르세요.');
    } }, '모두 이 반 학생입니다'));
    box.appendChild(row);
  }
  /* 학생을 명단에서 지움 (결과 팀·제약·주장·드래프트에서도 뺌) */
  function removeStudents(ids) {
    var pick = {}; ids.forEach(function (id) { pick[id] = true; });
    St.update(function (s) {
      s.students = s.students.filter(function (x) { return !pick[x.id]; });
      if (s.result && Array.isArray(s.result.teams)) s.result.teams = s.result.teams.map(function (t) { return t.filter(function (x) { return !pick[x]; }); });
      s.options.together = (s.options.together || []).filter(function (p) { return !p.some(function (x) { return pick[x]; }); });
      s.options.apart = (s.options.apart || []).filter(function (p) { return !p.some(function (x) { return pick[x]; }); });
      if (s.options.pinned) Object.keys(s.options.pinned).forEach(function (k) { if (pick[k]) delete s.options.pinned[k]; });
      if (s.options.captains) Object.keys(s.options.captains).forEach(function (k) { if (pick[s.options.captains[k]]) delete s.options.captains[k]; });
      s.crossClassOk = (s.crossClassOk || []).filter(function (id) { return !pick[id]; });
    });
  }

  /* 성별 한 번에 넣기 막대 (표 아래): 빈칸이 있으면 화면 아래에 붙어 따라다님 */
  function renderGenderTools(s, m, f, u) {
    var box = $('#gender-tools');
    if (!box) return;
    var n = s.students.length;
    var guess = s.students.filter(function (x) { return x.gender && x.genderInferred; }).length;
    box.hidden = !n;
    box.classList.toggle('todo', u > 0);
    $('#btn-gfill-m').hidden = $('#btn-gfill-f').hidden = !u;
    $('#btn-gconfirm').hidden = !guess;
    $('#gender-tools-msg').textContent = u ? '성별 빈칸 ' + u + '명' : (guess ? '성별 추정 ' + guess + '명 — 맞는지 확인하세요' : '✔ 성별 입력 완료 · 남 ' + m + '명 · 여 ' + f + '명');
    $('#gender-tools-hint').textContent = u
      ? (m + f ? '남은 학생이 모두 같은 성별이면 한 번에 채우세요.' : '남녀 합반이면 한쪽 성별만 먼저 눌러 표시한 뒤, 나머지를 한 번에 채우면 빠릅니다.') + ' Shift를 누른 채 누르면 방금 누른 학생부터 그 학생까지 함께 바뀝니다.'
      : (guess ? '옅게 표시된 성별은 나이스 점수로 추정한 것입니다. 틀린 학생만 고친 뒤 확정하세요.' : '');
  }

  /* ids 학생의 성별을 g 로 (추정 표시는 해제). 바뀐 학생 수를 돌려줌 — 바뀔 것이 없으면 아무것도 하지 않음 */
  function setGender(ids, g) {
    var pick = {}; ids.forEach(function (id) { pick[id] = true; });
    function need(x) { return pick[x.id] && (x.gender !== g || x.genderInferred); }
    if (!St.get().students.some(need)) return 0;
    var n = 0;
    St.update(function (s) { s.students.forEach(function (x) { if (need(x)) { x.gender = g; x.genderInferred = false; n++; } }); });
    return n;
  }
  var lastGenderId = null;   // Shift+누르기 범위의 시작 (방금 성별을 누른 학생)

  /* ---------- 종목 수행능력 점수 붙여넣기 / 파일 ----------
   * 명단의 학생과 연결(이름이 한 명뿐이면 이름, 아니면 번호). 명단에 없는 학생은 추가하지 않음 */
  function applySkillSheets(sheets, from, box) {
    box = box || $('#skill-report');
    var typed = $('#skill-import-sport') ? $('#skill-import-sport').value.trim() : '';
    var cur = typed || St.get().options.sport || '', res = null;
    if (!St.get().students.length) {
      box.hidden = false;
      box.textContent = '⚠ 아직 명단이 없습니다. 먼저 PAPS 자료나 인성 설문 자료를 올려 명단을 만든 뒤 수행능력 점수를 올려 주세요 (명단에 없는 학생은 추가하지 않습니다).';
      toast('명단을 먼저 만들어 주세요.', true);
      return false;
    }
    for (var i = 0; i < sheets.length; i++) { var r = P.extractSkillTable(sheets[i].rows || [], cur); if (r.records.length) { res = r; break; } if (!res) res = r; }
    if (!res || !res.records.length) {
      box.hidden = false;
      box.textContent = '⚠ 점수를 읽지 못했습니다. ' + ((res && res.warnings.join(' ')) || '머리글(번호 · 이름 · 종목)이 있는 표인지 확인해 주세요.');
      return false;
    }
    var linked = 0, unmatched = [], perSport = {};
    St.update(function (s) {
      var byName = {}, byNo = {};
      s.students.forEach(function (st) {
        if (st.name) { var nk = normName(st.name); (byName[nk] = byName[nk] || []).push(st); }
        if (st.no !== null && st.no !== undefined) (byNo[st.no] = byNo[st.no] || []).push(st);
      });
      if (!Array.isArray(s.sports)) s.sports = [];
      res.sports.forEach(function (sp) { if (s.sports.indexOf(sp) < 0) s.sports.push(sp); });
      /* 파일에 든 종목·항목을 모두 편성에 씀 (3단계에서 빼거나 더할 수 있음) */
      s.options.sportItems = res.sports.slice();
      s.options.sport = res.sports[0];
      res.records.forEach(function (r) {
        var st = null, nk = r.name ? normName(r.name) : null;
        if (nk && byName[nk] && byName[nk].length === 1) st = byName[nk][0];
        if (!st && r.no !== null && byNo[r.no] && byNo[r.no].length === 1) {
          var c = byNo[r.no][0];
          if (!(nk && c.name && normName(c.name) !== nk)) st = c;
        }
        if (!st) { unmatched.push((r.no !== null ? r.no + ' ' : '') + (r.name || '')); return; }
        st.skills = st.skills || {};
        Object.keys(r.scores).forEach(function (sp) { st.skills[sp] = r.scores[sp]; perSport[sp] = (perSport[sp] || 0) + 1; });
        linked++;
      });
    });
    var msg = '✔ ' + (from || '표') + '에서 ' + linked + '명의 점수를 넣었습니다 (' + res.sports.map(function (sp) { return sp + ' ' + (perSport[sp] || 0) + '명'; }).join(' · ') + ').';
    if (res.sports.length > 1) msg += ' ' + res.sports.length + '개 항목을 모두 편성에 씁니다 (항목마다 0~100점으로 바꿔 평균). 3단계에서 항목을 빼거나 "낮을수록 좋음"(시간 기록)을 고를 수 있습니다.';
    if (res.over100) msg += ' 100이 넘는 기록 ' + res.over100 + '개는 그대로 두고, 편성할 때 우리 반 최고 기록(또는 3단계에서 넣은 만점)을 100점으로 바꿔 씁니다.';
    if (res.skipped) msg += ' 번호·이름이나 점수가 없는 행 ' + res.skipped + '개는 건너뛰었습니다.';
    if (unmatched.length) msg += ' ⚠ 명단에서 찾지 못한 ' + unmatched.length + '명: ' + unmatched.slice(0, 8).join(', ') + (unmatched.length > 8 ? ' …' : '') + ' (명단에 먼저 학생을 넣은 뒤 다시 붙여넣으세요)';
    if (res.warnings.length) msg += ' ' + res.warnings.join(' ');
    box.hidden = false;
    box.textContent = msg;
    toast(linked + '명의 수행능력 점수를 넣었습니다.');
    return true;
  }
  function bindSkillEvents() {
    $('#btn-skill-paste').addEventListener('click', function () { var b = $('#skill-paste-box'); b.hidden = !b.hidden; if (!b.hidden) $('textarea', b).focus(); });
    $('#btn-skill-cancel').addEventListener('click', function () { $('#skill-paste-box').hidden = true; });
    $('#btn-skill-apply').addEventListener('click', function () {
      var ta = $('#skill-paste-box textarea'), text = ta.value;
      if (!text.trim()) { toast('붙여넣은 내용이 없습니다.', true); return; }
      if (applySkillSheets([{ name: 'CSV', rows: P.parseDelimitedText(text) }], '붙여넣은 표')) { ta.value = ''; $('#skill-paste-box').hidden = true; }
    });
    $('#skill-file').addEventListener('change', function (e) {
      var inp = e.target, file = inp.files && inp.files[0];
      if (!file) return;
      var name = file.name || '파일', ext = (name.split('.').pop() || '').toLowerCase(), reader = new FileReader();
      reader.onerror = function () { toast('파일을 읽지 못했습니다.', true); };
      if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
        reader.onload = function () { try { applySkillSheets([{ name: 'CSV', rows: P.parseDelimitedText(reader.result) }], name); } catch (err) { toast('표를 읽지 못했습니다: ' + err.message, true); } };
        reader.readAsText(file, 'utf-8');
      } else {
        reader.onload = function () { try { applySkillSheets(P.readWorkbook(new Uint8Array(reader.result)), name); } catch (err) { toast('엑셀 파일을 읽지 못했습니다: ' + err.message, true); } };
        reader.readAsArrayBuffer(file);
      }
      inp.value = '';
    });
  }

  /* 명단 표에서 Enter: 지금 칸을 반영하고 다음 학생의 같은 칸으로 (Shift+Enter는 위 학생). 한 명씩 점수를 빠르게 넣기 */
  function bindRosterEnter() {
    $('#roster-body').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      var inp = e.target;
      if (inp.tagName !== 'INPUT' || !inp.dataset.field) return;
      var td = inp.closest('td'), tr = td && td.closest('tr');
      if (!tr) return;
      e.preventDefault();
      var col = Array.prototype.indexOf.call(tr.children, td), id = tr.dataset.id, up = e.shiftKey;
      inp.blur();   // 바뀐 값 반영 (change → 명단 다시 그림)
      var body = $('#roster-body'), cur = body.querySelector('tr[data-id="' + id + '"]'), nx = cur, target = null;
      while (cur && !target) {
        nx = up ? nx.previousElementSibling : nx.nextElementSibling;
        if (!nx) break;
        var c = nx.children[col], t = c && c.querySelector('input[data-field]');
        if (t && !t.disabled) target = t;
      }
      if (target) { target.focus(); try { target.select(); } catch (err) { /* number 칸은 select 미지원일 수 있음 */ } }
      else toast(up ? '첫 학생입니다.' : '마지막 학생까지 넣었습니다.');
    });
  }

  function bindRosterEvents() {
    bindSkillEvents();
    bindRosterEnter();
    $('#roster-body').addEventListener('change', function (e) {
      var inp = e.target, tr = inp.closest('tr'), field = inp.dataset.field;
      if (!tr || !field) return;
      var id = tr.dataset.id, val = inp.value;
      St.update(function (s) {
        var st = s.students.find(function (x) { return x.id === id; });
        if (!st) return;
        if (field === 'no') st.no = P.parseNo(val);
        else if (field === 'name') st.name = String(val).trim() || null;
        else if (field === 'status') st.status = val || '';
        else if (field === 'papsGiven') st.papsGiven = S.toNum(val);
        else if (field === 'skill') {
          var sp = inp.dataset.sport || s.options.sport, sv = S.toNum(val);
          if (!sp) return;
          if (sv === null) { if (st.skills) { delete st.skills[sp]; if (!Object.keys(st.skills).length) delete st.skills; } }
          else { st.skills = st.skills || {}; st.skills[sp] = sv; }
        }
        else if (field === 'papsOverride') {
          /* 교사 수정 총점: 비우거나 원래 점수와 같으면 수정 해제 */
          var ov = S.toNum(val), base = S.toNum(inp.dataset.base);
          if (ov !== null) ov = Math.max(0, Math.min(100, ov));
          st.papsOverride = (ov === null || (base !== null && Math.abs(ov - base) < 0.05)) ? null : ov;
        }
        else if (field.slice(0, 2) === 'v_') { st.virtuesGiven = st.virtuesGiven || {}; st.virtuesGiven[field.slice(2)] = S.toNum(val); if (VK.every(function (k) { return st.virtuesGiven[k] === null || st.virtuesGiven[k] === undefined; })) st.virtuesGiven = null; }
        if (field === 'no' || field === 'name') sortStudents(s.students);
      });
    });
    $('#roster-body').addEventListener('click', function (e) {
      var gb = e.target.closest('button[data-g]');
      if (gb) {
        var gid = gb.closest('tr').dataset.id, g = gb.dataset.g, list = St.get().students, ids = [gid];
        if (e.shiftKey && lastGenderId && lastGenderId !== gid) {
          var a = list.findIndex(function (x) { return x.id === lastGenderId; }), b = list.findIndex(function (x) { return x.id === gid; });
          if (a >= 0 && b >= 0) ids = list.slice(Math.min(a, b), Math.max(a, b) + 1).map(function (x) { return x.id; });
        }
        setGender(ids, g);
        lastGenderId = gid;
        if (ids.length > 1) toast(ids.length + '명을 ' + g + '학생으로 표시했습니다.');
        return;
      }
      var rst = e.target.closest('button[data-action=reset-paps]');
      if (rst) {
        var rid = rst.closest('tr').dataset.id;
        St.update(function (s) { var x = s.students.find(function (y) { return y.id === rid; }); if (x) x.papsOverride = null; });
        toast('원래 PAPS 점수로 되돌렸습니다.');
        return;
      }
      var btn = e.target.closest('button[data-action=delete]');
      if (!btn) return;
      var id = btn.closest('tr').dataset.id;
      var st = St.get().students.find(function (x) { return x.id === id; });
      if (!st || !confirm(label(st) + ' 학생을 명단에서 삭제할까요?')) return;
      removeStudents([id]);
    });
    ['남', '여'].forEach(function (g) {
      $(g === '남' ? '#btn-gfill-m' : '#btn-gfill-f').addEventListener('click', function () {
        var ids = St.get().students.filter(function (x) { return !x.gender; }).map(function (x) { return x.id; });
        if (!ids.length) return;
        setGender(ids, g);
        toast('성별이 비어 있던 ' + ids.length + '명을 ' + g + '학생으로 채웠습니다. 잘못 눌렀으면 위의 "되돌리기"를 누르세요.');
      });
    });
    $('#btn-gconfirm').addEventListener('click', function () {
      var n = 0;
      St.update(function (s) { s.students.forEach(function (x) { if (x.gender && x.genderInferred) { x.genderInferred = false; n++; } }); });
      toast('추정한 성별 ' + n + '명을 그대로 확정했습니다.');
    });
    $('#btn-add-row').addEventListener('click', function () {
      St.update(function (s) {
        var maxNo = s.students.reduce(function (mx, x) { return x.no !== null && x.no > mx ? x.no : mx; }, 0);
        s.students.push({ id: 'u' + Date.now(), no: maxNo + 1, name: '', gender: null, papsRaw: null, papsGiven: null, items: null, virtuesGiven: null, source: { paps: false, survey: false } });
      });
      var rows = $$('#roster-body tr'); var last = rows[rows.length - 1];
      if (last) { var nm = $('input[data-field=name]', last); if (nm) nm.focus(); }
    });
  }

  /* ============================================================
   * 3. 설정·제약
   * ============================================================ */
  function setIfIdle(el, val, prop) {
    if (document.activeElement === el) return;
    if (prop === 'checked') el.checked = !!val; else el.value = val;
  }
  function renderSettings(s, prep) {
    var o = s.options;
    setIfIdle($('#opt-teamCount'), o.teamCount);
    setIfIdle($('#opt-genderBalance'), o.genderBalance, 'checked');
    setIfIdle($('#opt-papsTolerance'), o.papsTolerance);
    $('#tau-value').textContent = Number(o.papsTolerance).toFixed(1);
    setIfIdle($('#opt-includeBmi'), o.includeBmi, 'checked');
    setIfIdle($('#opt-schoolLevel'), o.schoolLevel || '중');
    setIfIdle($('#opt-defaultGrade'), o.defaultGrade || 1);
    setIfIdle($('#opt-papsGivenType'), o.papsGivenType);
    $$('input[name=draftMode]').forEach(function (r) { r.checked = (o.draftMode || 'auto') === r.value; });
    renderBasis(s, prep);
    var N = prep.length, K = Math.max(1, o.teamCount | 0), inact = s.students.length - N;
    $('#team-size-hint').textContent = N ? ('참여 학생 ' + N + '명' + (inact ? ' (불참 ' + inact + '명 제외)' : '') + ' → 팀당 ' + Math.floor(N / K) + (N % K ? '~' + Math.ceil(N / K) : '') + '명') : '';
    /* 남녀 따로 편성 */
    var sep = !!o.genderSeparate;
    setIfIdle($('#opt-genderSeparate'), sep, 'checked');
    setIfIdle($('#opt-teamCountM'), o.teamCountM || Math.max(1, Math.round(K / 2)));
    setIfIdle($('#opt-teamCountF'), o.teamCountF || Math.max(1, Math.round(K / 2)));
    $('#split-counts').hidden = !sep;
    $('#teamCount-wrap').hidden = sep;
    $('#genderBalance-wrap').hidden = sep;
    var sw = $('#split-hint');
    if (sep) {
      var nm = prep.filter(function (p) { return p.gender === '남'; }).length, nf = prep.filter(function (p) { return p.gender === '여'; }).length, nu = N - nm - nf;
      var Km = Math.max(1, o.teamCountM | 0), Kf = Math.max(1, o.teamCountF | 0);
      var per = function (n, k) { return n ? Math.floor(n / k) + (n % k ? '~' + Math.ceil(n / k) : '') : 0; };
      sw.textContent = N ? ('남학생 ' + nm + '명 → 남자 팀 ' + Km + '개 (팀당 ' + per(nm, Km) + '명) · 여학생 ' + nf + '명 → 여자 팀 ' + Kf + '개 (팀당 ' + per(nf, Kf) + '명). 팀 간 균형은 같은 성별 안에서 맞춥니다.' + (nu ? ' ⚠ 성별 미상 ' + nu + '명 — 2단계 명단에서 성별을 채워야 편성할 수 있습니다.' : '')) : '';
      sw.classList.toggle('warn-text', nu > 0);
    } else sw.textContent = '';
    /* 자료 누락 경고 */
    var missV = prep.filter(function (p) { return p.virtueImputed; }).length, missP = prep.filter(function (p) { return p.papsImputed; }).length;
    var mw = $('#missing-warn');
    if (mw) {
      var ratio = N ? Math.max(missV, missP) / N : 0;
      mw.hidden = !(missV || missP);
      mw.textContent = (missV || missP) ? ('⚠ 자료가 없어 학급 평균으로 채운 학생: 인성 ' + missV + '명 · ' + S.fitnessLabel(o) + ' ' + missP + '명 (' + Math.round(ratio * 100) + '%). ' + (ratio >= 0.2 ? '누락이 많으면 균형 수치가 실제보다 좋게 보입니다. 편성 전에 설문을 다시 받거나, 명단에서 해당 학생을 팀 고정으로 직접 배치하는 것을 권장합니다.' : '해당 학생은 어느 팀에 가도 균형 수치를 바꾸지 않습니다.')) : '';
    }
    renderConstraints(s);
  }

  /* 1차 균등 기준 (PAPS / 종목 수행능력 / 섞기) + 종목 관리 */
  function renderBasis(s, prep) {
    var o = s.options, basis = o.fitnessBasis || 'paps', sports = s.sports || [];
    $$('input[name=fitnessBasis]').forEach(function (r) { r.checked = basis === r.value; });
    $('#sport-row').hidden = basis === 'paps';
    renderSportItems(s);
    $('#skillWeight-wrap').hidden = basis !== 'mix';
    setIfIdle($('#opt-skillWeight'), Math.round((typeof o.skillWeight === 'number' ? o.skillWeight : 0.5) * 100));
    $('#skillWeight-value').textContent = Math.round((typeof o.skillWeight === 'number' ? o.skillWeight : 0.5) * 100) + '%';
    var hint = $('#sport-hint'), warn = false, msg = '';
    if (basis !== 'paps') {
      var lab = S.sportLabel(o);
      if (!lab) { msg = '⚠ "＋ 종목 추가"로 종목(예: 배구)을 만들거나 1단계에서 수행능력 점수 파일을 올린 뒤, 학생마다 기록을 넣어 주세요. 종목을 고르기 전에는 PAPS 총점으로 편성합니다.'; warn = true; }
      else {
        var have = prep.filter(function (p) { return !p.skillImputed; }).length, part = prep.filter(function (p) { return p.skillPartial; }).length;
        if (!have) { msg = '⚠ 아직 ' + lab + ' 기록이 있는 학생이 없습니다. 2단계 명단의 칸에 기록을 넣거나 "수행능력 점수 붙여넣기"로 한 번에 넣어 주세요.'; warn = true; }
        else msg = lab + ' 기록 ' + have + '명 / 참여 ' + prep.length + '명' + (have < prep.length ? ' — 기록이 없는 ' + (prep.length - have) + '명은 학급 평균으로 채웁니다.' : '') +
          (part ? ' 일부 항목만 있는 ' + part + '명은 있는 항목의 평균을 씁니다.' : '') +
          (basis === 'mix' ? ' 섞은 점수 = 수행능력 × ' + Math.round(o.skillWeight * 100) + '% + PAPS × ' + Math.round((1 - o.skillWeight) * 100) + '%' : '');
      }
    }
    hint.textContent = msg;
    hint.classList.toggle('warn-text', warn);
    var name = S.fitnessLabel(o);
    $$('.basis-name').forEach(function (el) { el.textContent = name; });
  }
  /* 3단계: 편성에 쓸 종목·항목 고르기 (여러 개 가능) · 낮을수록 좋음 · 만점 · 이름 바꾸기 · 삭제 */
  function renderSportItems(s) {
    var box = $('#sport-items');
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'number') return;   // 만점 입력 중
    var o = s.options, sports = s.sports || [], on = S.itemsOf(o);
    clear(box);
    if (!sports.length) { box.appendChild(h('span', { class: 'hint', text: '(종목 없음)' })); return; }
    sports.forEach(function (sp) {
      var raw = s.students.map(function (st) { return S.skillValue(st, sp); });
      var have = raw.filter(function (v) { return v !== null; });
      var lower = !!(o.skillLower && o.skillLower[sp]), full = o.skillFull && o.skillFull[sp] !== undefined ? o.skillFull[sp] : '';
      var sc = S.itemScaler(raw, sp, o);
      var how = !have.length ? '기록 없음'
        : '기록 ' + have.length + '명 · ' + fmt(Math.min.apply(null, have), 0) + '~' + fmt(Math.max.apply(null, have), 0) + ' → '
          + (sc.lower ? '가장 빠른(낮은) ' + fmt(sc.best, 1) + '이 100점' : sc.full ? '만점 ' + fmt(sc.full, 0) + '이 100점' : '반 최고 ' + fmt(sc.best, 0) + '이 100점');
      var checked = on.indexOf(sp) >= 0;
      box.appendChild(h('div', { class: 'sport-item' + (checked ? ' on' : ''), dataset: { sport: sp } },
        h('label', { class: 'si-name' }, h('input', { type: 'checkbox', class: 'si-on', checked: checked }), ' ' + sp),
        h('label', { class: 'si-opt', title: '시간 기록처럼 숫자가 작을수록 잘한 항목' }, h('input', { type: 'checkbox', class: 'si-low', checked: lower }), ' 낮을수록 좋음'),
        h('label', { class: 'si-opt', title: '비우면 우리 반 최고 기록을 100점으로 바꿉니다. 정해진 만점(예: 200점, 10개)이 있으면 넣으세요' }, '만점 ',
          h('input', { type: 'number', class: 'si-full', step: 'any', min: 0, value: full, placeholder: '반 최고', disabled: lower })),
        h('span', { class: 'hint si-how', text: how }),
        h('button', { class: 'btn ghost small si-ren', type: 'button', title: '이름 바꾸기' }, '✎'),
        h('button', { class: 'btn ghost small danger si-del', type: 'button', title: '이 항목과 학생 기록 지우기' }, '✕')));
    });
  }
  function renameSportIn(sess, from, to) {
    sess.sports = (sess.sports || []).map(function (x) { return x === from ? to : x; });
    sess.students.forEach(function (st) {
      if (st.skills && st.skills[from] !== undefined) { st.skills[to] = st.skills[from]; delete st.skills[from]; }
    });
    if (sess.options.sport === from) sess.options.sport = to;
    sess.options.sportItems = (sess.options.sportItems || []).map(function (x) { return x === from ? to : x; });
    ['skillLower', 'skillFull'].forEach(function (k) { var m = sess.options[k]; if (m && m[from] !== undefined) { m[to] = m[from]; delete m[from]; } });
  }
  function addSport(name, select) {
    name = String(name || '').trim();
    if (!name) return false;
    St.update(function (s) {
      if (!Array.isArray(s.sports)) s.sports = [];
      if (s.sports.indexOf(name) < 0) s.sports.push(name);
      if (!Array.isArray(s.options.sportItems)) s.options.sportItems = [];
      if (select || !s.options.sport) {
        if (s.options.sportItems.indexOf(name) < 0) s.options.sportItems.push(name);
        s.options.sport = s.options.sportItems[0];
      }
    });
    return true;
  }
  function bindBasisEvents() {
    $$('input[name=fitnessBasis]').forEach(function (r) {
      r.addEventListener('change', function () { if (r.checked) St.update(function (s) { s.options.fitnessBasis = r.value; }); });
    });
    var items = $('#sport-items');
    items.addEventListener('change', function (e) {
      var row = e.target.closest('.sport-item'); if (!row) return;
      var sp = row.dataset.sport, t = e.target;
      if (t.classList.contains('si-on')) {
        var cur = S.itemsOf(St.get().options);
        if (!t.checked && cur.length === 1 && cur[0] === sp) { t.checked = true; toast('항목을 하나 이상 골라야 합니다. PAPS만 쓰려면 위에서 "PAPS 총점"을 고르세요.', true); return; }
        St.update(function (s) {
          var list = S.itemsOf(s.options).slice();
          if (t.checked && list.indexOf(sp) < 0) list.push(sp);
          if (!t.checked) list = list.filter(function (x) { return x !== sp; });
          list.sort(function (a, b) { return s.sports.indexOf(a) - s.sports.indexOf(b); });
          s.options.sportItems = list; s.options.sport = list[0] || '';
        });
      } else if (t.classList.contains('si-low')) {
        St.update(function (s) { s.options.skillLower = Object.assign({}, s.options.skillLower); if (t.checked) s.options.skillLower[sp] = true; else delete s.options.skillLower[sp]; });
      } else if (t.classList.contains('si-full')) {
        var v = S.toNum(t.value);
        t.blur();
        St.update(function (s) { s.options.skillFull = Object.assign({}, s.options.skillFull); if (v !== null && v > 0) s.options.skillFull[sp] = v; else delete s.options.skillFull[sp]; });
      }
    });
    items.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('si-full')) e.target.blur(); });
    items.addEventListener('click', function (e) {
      var row = e.target.closest('.sport-item'); if (!row) return;
      var sp = row.dataset.sport;
      if (e.target.closest('.si-ren')) {
        var to = prompt('새 이름', sp);
        if (to === null) return;
        to = to.trim();
        if (!to || to === sp) return;
        if ((St.get().sports || []).indexOf(to) >= 0) { toast('같은 이름의 종목이 이미 있습니다.', true); return; }
        St.update(function (s) { renameSportIn(s, sp, to); });
      } else if (e.target.closest('.si-del')) {
        var n = St.get().students.filter(function (st) { return S.skillValue(st, sp) !== null; }).length;
        if (!confirm(sp + (n ? '과 학생 ' + n + '명의 기록' : '') + '을 지울까요? (상단 되돌리기로 되살릴 수 있습니다)')) return;
        St.update(function (s) {
          s.sports = (s.sports || []).filter(function (x) { return x !== sp; });
          s.students.forEach(function (st) { if (st.skills) { delete st.skills[sp]; if (!Object.keys(st.skills).length) delete st.skills; } });
          s.options.sportItems = (s.options.sportItems || []).filter(function (x) { return x !== sp; });
          if (!s.options.sportItems.length && s.sports.length) s.options.sportItems = [s.sports[0]];
          s.options.sport = s.options.sportItems[0] || '';
          if (s.options.skillLower) delete s.options.skillLower[sp];
          if (s.options.skillFull) delete s.options.skillFull[sp];
        });
      }
    });
    $('#opt-skillWeight').addEventListener('input', function (e) { $('#skillWeight-value').textContent = e.target.value + '%'; });
    $('#opt-skillWeight').addEventListener('change', function (e) { var v = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) / 100; St.update(function (s) { s.options.skillWeight = v; }, { noUndo: true }); });
    $('#btn-sport-add').addEventListener('click', function () {
      var name = prompt('종목 이름을 입력하세요 (예: 배구, 농구, 플로어볼)');
      if (name === null) return;
      name = name.trim();
      if (!name) return;
      if ((St.get().sports || []).indexOf(name) >= 0) { addSport(name, true); toast(name + ' 항목을 골랐습니다.'); return; }
      addSport(name, true);
      toast(name + ' 항목을 만들었습니다. 2단계 명단에서 학생마다 기록을 넣어 주세요 (Enter로 다음 학생).');
    });
  }
  function bindSettingsEvents() {
    bindBasisEvents();
    function upd(key, parse) {
      return function (e) {
        var v = parse ? parse(e.target) : e.target.value;
        St.update(function (s) { s.options[key] = v; }, { noUndo: true });
      };
    }
    $('#opt-teamCount').addEventListener('change', upd('teamCount', function (el) { var v = parseInt(el.value, 10); return isNaN(v) || v < 1 ? 1 : Math.min(20, v); }));
    $('#opt-genderBalance').addEventListener('change', upd('genderBalance', function (el) { return el.checked; }));
    $('#opt-genderSeparate').addEventListener('change', upd('genderSeparate', function (el) { return el.checked; }));
    $('#opt-teamCountM').addEventListener('change', upd('teamCountM', function (el) { var v = parseInt(el.value, 10); return isNaN(v) || v < 1 ? 1 : Math.min(12, v); }));
    $('#opt-teamCountF').addEventListener('change', upd('teamCountF', function (el) { var v = parseInt(el.value, 10); return isNaN(v) || v < 1 ? 1 : Math.min(12, v); }));
    $('#opt-papsTolerance').addEventListener('input', function (e) { $('#tau-value').textContent = Number(e.target.value).toFixed(1); });
    $('#opt-papsTolerance').addEventListener('change', upd('papsTolerance', function (el) { return parseFloat(el.value); }));
    $('#opt-includeBmi').addEventListener('change', upd('includeBmi', function (el) { return el.checked; }));
    $('#opt-schoolLevel').addEventListener('change', upd('schoolLevel'));
    $('#opt-defaultGrade').addEventListener('change', upd('defaultGrade', function (el) { var v = parseInt(el.value, 10); return isNaN(v) || v < 1 ? 1 : Math.min(6, v); }));
    $('#opt-papsGivenType').addEventListener('change', upd('papsGivenType'));
    $$('input[name=draftMode]').forEach(function (r) { r.addEventListener('change', function () { if (r.checked) St.update(function (s) { s.options.draftMode = r.value; }, { noUndo: true }); }); });
    /* 편성 화면은 이름 붙인 창 하나로 열어 창이 쌓이지 않게 하고, 저장 후 스스로 닫을 수 있게 함 */
    $$('a[href="draft.html"]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        St.persistNow();
        var w = null;
        try { w = window.open('draft.html', 'agora-draft'); } catch (err) { w = null; }
        if (w) { e.preventDefault(); try { w.focus(); } catch (err) { /* ignore */ } }
      });
    });
    /* 편성 화면(다른 탭)에서 저장하면 즉시 반영 */
    window.addEventListener('storage', function (e) { if (e.key === St.KEY) { St.load(); render(); } });
  }

  function studentSelect(s, attrs) {
    return h('select', attrs, [h('option', { value: '', text: '학생 선택' })].concat(s.students.map(function (st) { return h('option', { value: st.id, text: label(st) }); })));
  }
  function renderConstraints(s) {
    var box = clear($('#constraints'));
    var byId = {}; s.students.forEach(function (st) { byId[st.id] = st; });
    var o = s.options;
    var grid = h('div', { class: 'cons-grid' });

    function pairBox(title, key, hint) {
      var ul = h('ul');
      (o[key] || []).forEach(function (pr, i) {
        var a = byId[pr[0]], b = byId[pr[1]];
        ul.appendChild(h('li', null, h('span', null, (a ? label(a) : pr[0]) + (key === 'together' ? ' + ' : ' ↔ ') + (b ? label(b) : pr[1])),
          h('button', { class: 'btn ghost small', type: 'button', onclick: function () { St.update(function (ss) { ss.options[key].splice(i, 1); }); } }, '✕')));
      });
      if (!(o[key] || []).length) ul.appendChild(h('li', { class: 'hint', text: hint }));
      var selA = studentSelect(s), selB = studentSelect(s);
      var add = h('button', { class: 'btn small', type: 'button', onclick: function () {
        if (!selA.value || !selB.value || selA.value === selB.value) { toast('서로 다른 두 학생을 고르세요.', true); return; }
        St.update(function (ss) { ss.options[key] = ss.options[key] || []; ss.options[key].push([selA.value, selB.value]); });
      } }, '추가');
      return h('div', { class: 'cons-box' }, h('h4', { text: title }), ul, h('div', { class: 'row' }, selA, selB, add));
    }
    grid.appendChild(pairBox('함께 넣기', 'together', '같은 팀에 넣을 두 학생'));
    grid.appendChild(pairBox('떨어뜨리기', 'apart', '다른 팀에 넣을 두 학생'));

    /* 고정 */
    var ul = h('ul');
    var pinned = o.pinned || {};
    Object.keys(pinned).forEach(function (id) {
      var st = byId[id]; if (!st) return;
      ul.appendChild(h('li', null, h('span', null, label(st) + ' → ' + teamName(+pinned[id])),
        h('button', { class: 'btn ghost small', type: 'button', onclick: function () { St.update(function (ss) { delete ss.options.pinned[id]; }); } }, '✕')));
    });
    if (!Object.keys(pinned).length) ul.appendChild(h('li', { class: 'hint', text: '특정 팀에 고정할 학생' }));
    var selS = studentSelect(s);
    var selT = h('select', null, Array.from({ length: totalTeamCount(s) }, function (_, t) { return h('option', { value: t, text: teamName(t) }); }));
    var addP = h('button', { class: 'btn small', type: 'button', onclick: function () {
      if (!selS.value) { toast('학생을 고르세요.', true); return; }
      St.update(function (ss) { ss.options.pinned = ss.options.pinned || {}; ss.options.pinned[selS.value] = +selT.value; });
    } }, '추가');
    grid.appendChild(h('div', { class: 'cons-box' }, h('h4', { text: '팀 고정' }), ul, h('div', { class: 'row' }, selS, selT, addP)));
    box.appendChild(grid);
  }

  /* ============================================================
   * 편성 (편성 화면 draft.html 에서 진행) — 여기서는 수동 조정만
   * ============================================================ */
  function build(seed) {
    /* 개발·검증용: 편성 화면 없이 바로 자동 편성 */
    var s = St.get();
    if (!s.students.length) { toast('먼저 학생 자료를 불러오세요.', true); return; }
    var prep = prepare(s);
    var opt = Object.assign({}, s.options, { seed: seed === undefined ? s.options.seed : seed });
    var res = A.buildTeams(prep, opt);
    St.update(function (ss) {
      ss.options.seed = opt.seed;
      ss.result = { teams: res.teams, original: res.teams.map(function (t) { return t.slice(); }), seed: res.seed, log: res.log, builtAt: new Date().toISOString(), meta: res.meta, source: 'auto', split: (res.meta && res.meta.separate) || null, note: '', basis: S.basisSnapshot(ss.options) };
      ss.manualEdits = false;
    });
    toast('팀 편성 완료');
  }
  /*
   * 새로운 조합으로 다시 편성 (교사 편성): 팀 평균은 비슷하게 유지하면서, 지금·지난 편성에서 같은 팀이었던
   * 학생들이 되도록 다시 만나지 않게 새로 짬. 3단계의 현재 설정(팀 수·성별·허용편차·제약)을 그대로 씀.
   */
  function remix() {
    var s = St.get();
    var teamsNow = sanitizeTeams(s);
    if (!teamsNow) { toast('먼저 3단계에서 편성을 마치세요.', true); return; }
    var prep = prepare(s);
    if (!prep.length) { toast('참여 학생이 없습니다.', true); return; }
    var lose = [];
    if (s.result.source === 'draft' && s.result.mode && s.result.mode !== 'auto') lose.push('학생들이 직접 지명한 ' + ({ pick: '팀별 드래프트', credit: '크레딧 드래프트' }[s.result.mode] || '드래프트') + ' 결과');
    if (s.manualEdits) lose.push('수동으로 옮긴 내용');
    if (lose.length && !confirm('앱이 균형에 맞춰 팀을 새로 짭니다. ' + lose.join(' · ') + '은(는) 새 편성으로 바뀝니다. 계속할까요?\n(상단 "되돌리기"로 되돌릴 수 있습니다)')) return;
    var opt = Object.assign({}, s.options, { seed: 1 + Math.floor(Math.random() * 1e6), avoid: St.pastTeams(s) });
    var res = A.buildTeams(prep, opt);
    var sh = A.sharedPairs(teamsNow, res.teams);
    var msg = '새로운 조합으로 편성했습니다 — 지난번과 또 같은 팀이 된 짝은 ' + sh.shared + '쌍입니다.';
    St.update(function (ss) {
      St.rememberResult(ss, res.teams);   // 바뀌기 전 결과는 지난 편성으로 남김 (다음에도 덜 겹치게)
      var wasSplit = !!(ss.result && ss.result.split), isSplit = !!(res.meta && res.meta.separate);
      if (wasSplit !== isSplit) ss.teamNames = [];   // "남 1팀"·"1팀" 이름 체계가 달라짐
      ss.options.seed = opt.seed;
      ss.result = { teams: res.teams, original: res.teams.map(function (t) { return t.slice(); }), seed: res.seed, log: res.log.concat([msg]), builtAt: new Date().toISOString(),
        meta: res.meta, source: 'auto', mode: 'auto', remix: true, split: (res.meta && res.meta.separate) || null, note: '', basis: S.basisSnapshot(ss.options) };
      ss.manualEdits = false;
      ss.draft = null;                    // 편성 화면에 남아 있던 이전 진행 상태는 지움
      if (ss.teamNames && ss.teamNames.length !== res.teams.length) ss.teamNames = [];
    });
    selectedMember = null;
    toast(msg);
  }
  /* 수동 조정 전 편성 직후 상태를 남겨 둠 (복원용) */
  function keepOriginal(s) { if (s.result && !s.result.original) s.result.original = s.result.teams.map(function (t) { return t.slice(); }); }
  function moveStudent(id, toTeam) {
    St.update(function (s) {
      if (!s.result) return;
      keepOriginal(s);
      s.result.teams = s.result.teams.map(function (t) { return t.filter(function (x) { return x !== id; }); });
      while (s.result.teams.length <= toTeam) s.result.teams.push([]);
      s.result.teams[toTeam].push(id);
      s.manualEdits = true;
    });
  }
  function swapStudents(a, b) {
    St.update(function (s) {
      if (!s.result) return;
      var ta = -1, tb = -1;
      s.result.teams.forEach(function (t, i) { if (t.indexOf(a) >= 0) ta = i; if (t.indexOf(b) >= 0) tb = i; });
      if (ta < 0 || tb < 0 || ta === tb) return;
      keepOriginal(s);
      s.result.teams[ta][s.result.teams[ta].indexOf(a)] = b;
      s.result.teams[tb][s.result.teams[tb].indexOf(b)] = a;
      s.manualEdits = true;
    });
  }
  function restoreOriginal() {
    St.update(function (s) {
      if (!s.result || !s.result.original) return;
      s.result.teams = s.result.original.map(function (t) { return t.slice(); });
      s.manualEdits = false;
    });
    toast('편성 직후 상태로 복원했습니다.');
  }
  /* 미배정(늦게 온·복귀한) 학생을 기존 팀은 그대로 두고 가장 균형에 맞는 팀에 넣음: 인원 → 성별 → 목적함수 J 순 */
  function autoPlace(ids) {
    var placed = 0;
    St.update(function (s) {
      if (!s.result) return;
      keepOriginal(s);
      var prep = prepare(s), byId = {}; prep.forEach(function (p) { byId[p.id] = p; });
      var tau = Number(s.options.papsTolerance) || 3;
      var split = s.result.split || null;
      var K = Math.max(s.result.teams.length, split ? (split['남'] | 0) + (split['여'] | 0) : (s.options.teamCount | 0));
      while (s.result.teams.length < K) s.result.teams.push([]);
      ids.forEach(function (id) {
        var p = byId[id]; if (!p) return;
        var teams = s.result.teams, best = -1, bestKey = null;
        for (var t = 0; t < teams.length; t++) {
          /* 남녀 따로: 같은 성별 팀에만 */
          if (split && ((p.gender === '여' ? '여' : '남') === '남') !== (t < (split['남'] | 0))) continue;
          var trial = teams.map(function (x, i) { return i === t ? x.concat([id]) : x; });
          var st = split ? A.evaluateGroups(prep, trial, split).groups.find(function (g) { return g.idx.indexOf(t) >= 0; }).stats : A.evaluateTeams(prep, trial);
          var size = trial[t].filter(function (x) { return byId[x]; }).length;
          var tl = split ? (t < (split['남'] | 0) ? t : t - (split['남'] | 0)) : t;   // 그룹 안 팀 번호
          var gcnt = (s.options.genderBalance && !split && p.gender) ? (p.gender === '남' ? st.teams[tl].male : st.teams[tl].female) : 0;
          var J = 1000 * Math.max(0, st.Dp - tau) + st.Dc + 0.01 * st.Dp;
          var key = [size, gcnt, J];
          if (best < 0 || key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2] - 1e-12)))) { best = t; bestKey = key; }
        }
        if (best >= 0) { teams[best].push(id); placed++; }
      });
      s.manualEdits = true;
    });
    toast(placed + '명을 기존 팀은 그대로 두고 균형에 맞춰 배치했습니다.');
  }

  /* ============================================================
   * 4. 결과
   * ============================================================ */
  var selectedMember = null;

  function renderResult(s, prep) {
    var byId = {}; prep.forEach(function (p) { byId[p.id] = p; });
    var summary = clear($('#result-summary')), log = clear($('#result-log')), un = clear($('#unassigned')),
        teamsEl = clear($('#teams')), bal = clear($('#balance')), charts = clear($('#charts')),
        absentEl = clear($('#result-absent')), checks = clear($('#result-checks'));
    $('#result-class').textContent = (s.classLabel ? s.classLabel + ' 학급' : '') + (s.result && s.result.builtAt ? ' · 편성 ' + X.localTime(s.result.builtAt, true) : '');
    $('#dnd-hint').textContent = '';
    /* 오늘 불참·역할 학생 (학생용 보기에도 표시 — 점수 없음) */
    var ina = St.inactiveStudents(s);
    if (ina.length) absentEl.appendChild(h('div', { class: 'absent' }, h('b', { text: '오늘 불참·역할 ' + ina.length + '명 ' }),
      ina.map(function (st) { return h('span', { class: 'badge', text: label(st) + ' · ' + (St.STATUS_LABEL[st.status] || st.status) }); }),
      h('span', { class: 'hint teacher-only', text: ' — 편성에서 제외. 2단계 명단에서 "참여"로 바꾸면 원래 팀으로 돌아옵니다.' })));
    var noteWrap = $('#result-note-wrap');
    var sr = sanitizeTeamsReport(s), teams = sr.teams;
    var remixBtn = $('#btn-remix'); if (remixBtn) remixBtn.hidden = !teams;
    if (!teams) {
      if (noteWrap) noteWrap.hidden = true;
      teamsEl.appendChild(h('div', { class: 'empty', text: s.studentView ? '아직 편성 결과가 없습니다.' : '3단계에서 편성 방식을 고르고 "편성 화면 열기"로 편성을 마치면 결과가 여기에 나타납니다.' }));
      return;
    }
    if (noteWrap) { noteWrap.hidden = false; setIfIdle($('#result-note'), (s.result && s.result.note) || ''); }
    var split = s.result.split || null;
    var ev = A.evaluateGroups(prep, teams, split);
    var stats = ev.groups[0].stats;   // 남녀 따로가 아니면 전체 통계
    var o = s.options;
    var unIds = unassignedIds(s, teams);

    /* 한눈에 보는 판정: 숫자 대신 얼굴·문장·네 칸 눈금으로 (다섯 항목 가운데 가장 차이 나는 항목 기준) */
    var fm = setMetricBasis(o);
    var ov = overallVerdict(ev), lv = ov.level;
    var fix = '더 고르게 하려면 "새로운 조합으로 다시 편성"을 누르거나 학생을 직접 옮겨 보세요.';
    var say = lv === 3 ? { face: '😀', title: '아주 고르게 나뉘었습니다', text: fm.and + ' 인성 모두 팀끼리 거의 차이가 없습니다. 어느 팀끼리 겨뤄도 비슷한 수준입니다.' }
      : lv === 2 ? { face: '🙂', title: '고르게 나뉘었습니다', text: fm.and + ' 인성이 팀끼리 비슷합니다. 이대로 수업에 써도 좋습니다.' }
      : lv === 1 ? { face: '😐', title: '대체로 고르지만, 조금 차이 나는 항목이 있습니다', text: '조금 차이 나는 항목: ' + ov.weak.join(', ') + '. 아래 그림에서 점이 벌어진 줄을 확인하세요.', tip: fix }
      : lv === 0 ? { face: '⚠️', title: '팀 사이에 차이가 큰 항목이 있습니다', text: '차이가 큰 항목: ' + ov.bad.join(', ') + (ov.weak.length ? ' · 조금 차이 나는 항목: ' + ov.weak.join(', ') : '') + '. 학생을 직접 옮겼거나 함께·떨어뜨리기·고정 조건이 많을 때, 팀 인원이 아주 적을 때 생깁니다.', tip: fix }
      : { face: '❔', title: '비교할 자료가 부족합니다', text: '체력·인성 자료가 없거나 모두 같아서 팀끼리 비교할 수 없습니다. 1단계에서 자료를 올리면 판정이 나옵니다.' };
    summary.className = 'result-summary';
    summary.appendChild(h('div', { class: 'verdict lv' + (lv < 0 ? 'x' : lv) },
      h('div', { class: 'face', 'aria-hidden': 'true', text: say.face }),
      h('div', { class: 'vd-body' }, h('div', { class: 'vd-title', text: say.title }),
        h('p', { class: 'vd-text' }, say.text, say.tip ? h('span', { class: 'teacher-only', text: ' ' + say.tip }) : null)),
      h('div', { class: 'meter', role: 'img', 'aria-label': '팀 균형: ' + say.title },
        VERDICT_WORDS.map(function (w, i) { return h('span', { class: 's' + i + (i === lv ? ' on' : ''), text: w }); }))));
    summary.appendChild(h('div', { class: 'kv' },
      h('div', null, split ? ['남자 팀 ', h('b', { text: split['남'] }), '개 · 여자 팀 ', h('b', { text: split['여'] }), '개'] : ['팀 ', h('b', { text: teams.length }), '개'], ' · 학생 ', h('b', { text: prep.length }), '명',
        split ? h('span', { class: 'badge', text: '남녀 따로 편성', title: '남자 팀끼리, 여자 팀끼리 따로 비교합니다' }) : null,
        s.manualEdits ? h('span', { class: 'badge warn', text: '수동 조정됨' }) : null,
        s.result.source === 'draft' ? h('span', { class: 'badge', text: ({ auto: '교사 편성', pick: '팀별 드래프트', credit: '크레딧 드래프트' }[s.result.mode] || '드래프트') + ' 결과' }) : null,
        s.result.remix ? h('span', { class: 'badge', text: '🔀 새로운 조합', title: '지난 편성에서 같은 팀이었던 학생들이 덜 겹치게 다시 짠 편성' }) : null,
        h('span', { class: 'badge teacher-only', text: fm.icon + ' ' + S.fitnessLabel(o) + ' 기준', title: '1차로 팀 평균을 맞춘 점수: ' + fm.sub }),
        (function () {
          var rb = s.result.basis;
          if (!rb) return null;
          var was = S.fitnessLabel(rb), now = S.fitnessLabel(o);
          return was !== now ? h('span', { class: 'badge warn teacher-only', text: '편성은 ' + was + ' 기준', title: '이 편성은 ' + was + ' 기준으로 만들었습니다. 아래 판정·그림은 지금 고른 ' + now + ' 기준으로 다시 잰 것입니다. ' + now + ' 기준으로 새로 짜려면 "새로운 조합으로 다시 편성"을 누르거나 편성 화면에서 다시 편성하세요.' }) : null;
        })(),
        (s.manualEdits && s.result.original && !s.studentView) ? h('button', { class: 'btn ghost small', type: 'button', style: 'margin-left:.4rem', title: '수동 조정을 모두 되돌려 편성 직후(추천안) 상태로', onclick: restoreOriginal }, '편성 직후로 복원') : null),
      (function () {
        var impP = prep.filter(function (p) { return p.papsImputed; }).length, impV = prep.filter(function (p) { return p.virtueImputed; }).length;
        return (impP || impV) ? h('div', { class: 'teacher-only' }, h('span', { class: 'badge warn', text: '대체' }), ' ' + fm.name + ' ' + impP + '명 · 인성 ' + impV + '명은 자료가 없어 우리 반 평균으로 채웠습니다. 그만큼 실제보다 고르게 보일 수 있습니다.') : null;
      })()
    ));
    (s.result.log || []).forEach(function (m) { log.appendChild(h('div', { class: 'log adv', text: m })); });

    /* 편성 검사: 중복·미배정·인원/성별 균형·제약 조건 */
    (function () {
      var warns = [];
      if (sr.dups) warns.push('한 학생이 두 팀에 들어 있어 중복 ' + sr.dups + '건을 제거했습니다.');
      var sizes = teams.map(function (t) { return t.length; });
      var mn = Math.min.apply(null, sizes), mx = Math.max.apply(null, sizes);
      var absNote = ina.length ? ' 오늘 불참 ' + ina.length + '명을 뺀 결과일 수 있습니다 — 수업에 지장이 없으면 그대로 두고, 필요하면 학생을 끌어 옮기세요.' : '';
      if (split) {
        ev.groups.forEach(function (g) {
          var gs = g.teams.map(function (t) { return t.length; });
          var gmn = Math.min.apply(null, gs), gmx = Math.max.apply(null, gs);
          if (gs.length && gmx - gmn > 1) warns.push(g.label + ' 인원 차이가 ' + (gmx - gmn) + '명입니다 (최소 ' + gmn + ' · 최대 ' + gmx + ').' + absNote);
          g.teams.forEach(function (t, j) {
            var wrong = t.filter(function (id) { return byId[id] && (byId[id].gender === '여' ? '여' : '남') !== g.gender; });
            if (wrong.length) warns.push(teamName(g.idx[j]) + '(' + g.label + ')에 ' + (g.gender === '남' ? '여' : '남') + '학생이 들어 있습니다: ' + wrong.map(nm).join(', '));
          });
        });
      } else {
        if (sizes.length && mx - mn > 1) warns.push('팀 인원 차이가 ' + (mx - mn) + '명입니다 (최소 ' + mn + ' · 최대 ' + mx + ').' + absNote);
        if (o.genderBalance) ['남', '여'].forEach(function (g) {
          var c = stats.teams.map(function (tm) { return g === '남' ? tm.male : tm.female; });
          var d = Math.max.apply(null, c) - Math.min.apply(null, c);
          if (c.length && d > 1) warns.push('팀별 ' + g + '학생 수 차이가 ' + d + '명입니다.' + absNote);
        });
      }
      var teamOf = {}; teams.forEach(function (t, i) { t.forEach(function (id) { teamOf[id] = i; }); });
      var nm = function (id) { return byId[id] ? label(byId[id]) : id; };
      (o.together || []).forEach(function (pr) { if (teamOf[pr[0]] !== undefined && teamOf[pr[1]] !== undefined && teamOf[pr[0]] !== teamOf[pr[1]]) warns.push('함께 넣기 조건과 다릅니다: ' + nm(pr[0]) + ' + ' + nm(pr[1])); });
      (o.apart || []).forEach(function (pr) { if (teamOf[pr[0]] !== undefined && teamOf[pr[0]] === teamOf[pr[1]]) warns.push('떨어뜨리기 조건과 다릅니다: ' + nm(pr[0]) + ' ↔ ' + nm(pr[1]) + ' (' + teamName(teamOf[pr[0]]) + ')'); });
      Object.keys(o.pinned || {}).forEach(function (id) { if (teamOf[id] !== undefined && teamOf[id] !== +o.pinned[id]) warns.push('팀 고정과 다릅니다: ' + nm(id) + ' → ' + teamName(+o.pinned[id]) + '이어야 하는데 ' + teamName(teamOf[id]) + '에 있습니다.'); });
      if (unIds.length) warns.push('미배정 ' + unIds.length + '명이 있습니다. 아래에서 자동 배치하거나 팀 카드로 끌어다 놓으세요.');
      if (warns.length) warns.forEach(function (w) { checks.appendChild(h('div', { class: 'log', text: '⚠ ' + w })); });
      else checks.appendChild(h('div', { class: 'checks-ok', text: '✔ 검사 통과 — 중복·미배정 없음 · 팀 인원 균형' + (split ? ' · 남녀 팀 분리' : (o.genderBalance ? ' · 성별 균형' : '')) + ' · 제약 조건 충족' }));
    })();

    /* 미배정 (편성 뒤 추가·복귀한 학생) */
    if (unIds.length) {
      un.appendChild(h('div', { class: 'unassigned' }, h('b', { text: '미배정 ' + unIds.length + '명' }), h('span', { class: 'hint', text: ' — 편성 뒤 추가되거나 참여로 바뀐 학생입니다. ' }),
        s.studentView ? null : h('button', { class: 'btn small primary', type: 'button', title: '기존 팀은 그대로 두고, 인원·성별·균형 수치가 가장 좋아지는 팀에 넣습니다', onclick: function () { autoPlace(unIds); } }, '균형에 맞춰 자동 배치'),
        s.studentView ? null : h('span', { class: 'hint', text: ' 또는 팀 카드로 끌어다 놓으세요.' }),
        h('ul', { class: 'members' }, unIds.map(function (id) { return memberEl(byId[id], s, -1); }))));
    }

    /* 팀 카드 (번호순 — 체력 서열이 드러나지 않도록). 남녀 따로면 그룹 제목으로 구분 */
    var noOf = function (id) { var p = byId[id]; return p && p.no !== null && p.no !== undefined ? p.no : 1e9; };
    var statOf = {}; ev.groups.forEach(function (g) { g.idx.forEach(function (t, j) { statOf[t] = g.stats.teams[j]; }); });
    /* 남녀 따로: 그룹(남자 팀·여자 팀)마다 묶음을 만들어 나란히 배치. 묶음 폭은 팀 수에 비례, 모자라면 다음 줄로 */
    teamsEl.classList.toggle('split', !!split);
    /* 한 줄의 카드 수: 실제 폭에 들어가는 만큼, 줄이 나뉘면 줄마다 고르게 (6팀 → 5+1 이 아니라 3+3) */
    var gridW = teamsEl.clientWidth || 1150;
    var maxCols = Math.max(1, Math.floor((gridW + 13) / (230 + 13)));
    var balance = function (k) { var c = Math.max(1, Math.min(k, maxCols)); return Math.ceil(k / Math.ceil(k / c)); };
    teamsEl.style.setProperty('--cols', balance(teams.length));
    var rowOf = {};
    if (split) {
      var sideBySide = teams.length <= Math.max(1, Math.floor((gridW - 26 + 13) / (220 + 13)));   // 두 묶음을 나란히 놓을 수 있는가
      ev.groups.forEach(function (g) {
        var k = g.idx.length, row = h('div', { class: 'team-row', style: '--gcols:' + (sideBySide ? k : balance(k)) });
        teamsEl.appendChild(h('section', { class: 'team-group', style: 'flex:' + (sideBySide ? k + ' 1 0' : '1 1 100%') },
          h('h3', { class: 'group-title', text: (g.gender === '남' ? '👦 ' : '👧 ') + g.label + ' · ' + k + '팀 · ' + g.size + '명' }), row));
        g.idx.forEach(function (t) { rowOf[t] = row; });
      });
    }
    teams.forEach(function (rawIds, t) {
      var ids = rawIds.slice().sort(function (a, b) { return (isCaptain(s, b, t) - isCaptain(s, a, t)) || (noOf(a) - noOf(b)); });   // 주장이 맨 위, 나머지는 번호순
      var tm = statOf[t] || { size: ids.length, male: 0, female: 0, unknown: 0, meanPaps: NaN, meanVirtues: {} };
      var card = h('div', { class: 'team', dataset: { team: t } },
        h('div', { class: 'team-head', style: 'background:' + teamColor(t) },
          h('h3', { text: teamName(t) }), h('span', { class: 'meta', text: tm.size + '명 · 남 ' + tm.male + ' 여 ' + tm.female + (tm.unknown ? ' ?' + tm.unknown : '') })),
        h('ul', { class: 'members' }, ids.map(function (id) { return memberEl(byId[id], s, t); }))
      );
      if (!s.studentView) {
        card.addEventListener('dragover', function (e) { e.preventDefault(); card.classList.add('over'); });
        card.addEventListener('dragleave', function () { card.classList.remove('over'); });
        card.addEventListener('drop', function (e) {
          e.preventDefault(); card.classList.remove('over');
          var id = e.dataTransfer.getData('text/plain');
          if (id && ids.indexOf(id) < 0) moveStudent(id, t);
        });
        card.addEventListener('click', function (e) {
          if (e.target.closest('.member')) return;
          if (selectedMember && ids.indexOf(selectedMember) < 0) { var id = selectedMember; selectedMember = null; moveStudent(id, t); }
        });
      }
      (rowOf[t] || teamsEl).appendChild(card);
    });
    if (!s.studentView) $('#dnd-hint').textContent = '학생을 다른 팀 카드로 끌어다 놓으면 이동하고, 학생을 클릭한 뒤 다른 학생을 클릭하면 서로 교환됩니다. 맨 위 판정과 아래 그림이 바로 바뀝니다.';

    /* 팀 균형 그림 (남녀 따로면 성별 그룹마다 따로 — 팀 간 비교는 같은 성별 안에서). 숫자 표 대신 그림과 설명 */
    bal.className = 'balance';
    ev.groups.forEach(function (g) {
      bal.appendChild(balanceFigure(g, o.papsTolerance, !s.studentView, !!split));
      /* 자세히 보기: 4덕목 모양 */
      charts.appendChild(radar(g.stats, g.students, g.idx, split ? g.label : ''));
    });
  }

  /* 드래프트에서 정한 팀 주장인가 (그 팀에 그대로 있을 때만) */
  function isCaptain(s, id, team) { return team >= 0 && !!(s.result && s.result.captains && s.result.captains[team] === id); }
  function memberEl(p, s, team) {
    if (!p) return null;
    var pinned = s.options.pinned && s.options.pinned[p.id] !== undefined;
    var cap = isCaptain(s, p.id, team);
    var el = h('li', { class: 'member' + (selectedMember === p.id ? ' selected' : '') + (cap ? ' captain' : ''), dataset: { id: p.id }, draggable: !s.studentView,
      /* 개인 점수는 화면에 적지 않고, 교사가 마우스를 올렸을 때만 보임 (학생용 보기에서는 없음) */
      title: (cap ? '팀 주장\n' : '') + (s.studentView ? '' : '체력(PAPS) ' + fmt(p.papsTotal, 0) + '점 · ' + p.papsTotalGrade + '등급' + (p.papsTotalImputed ? ' (자료 없음 — 반 평균)' : '') + (p.papsDetail && p.papsDetail.overridden ? ' (교사 수정)' : '') +
        (p.skillSport ? '\n' + p.skillSport + ' 수행 ' + fmt(p.skillPoints, 0) + '점' + (p.skillImputed ? ' (자료 없음 — 반 평균)' : '') : '') +
        (p.fitnessBasis === 'mix' ? '\n섞은 점수 ' + fmt(p.papsPoints, 0) + '점' : '') + '\n인성(5점 만점) ' + VK.map(function (k) { return k + ' ' + fmt(p.virtues[k], 1); }).join(' · ') + (p.virtueImputed ? '\n(인성 일부는 자료가 없어 반 평균)' : '')) },
      h('span', { class: 'no', text: p.no === null || p.no === undefined ? '' : p.no }),
      h('span', { class: 'nm', text: p.name || '(이름 없음)' }),
      p.gender ? h('span', { class: 'g ' + (p.gender === '남' ? 'm' : 'f'), text: p.gender }) : null,
      cap ? h('span', { class: 'cap', title: '팀 주장', text: '👑 주장' }) : null,
      pinned ? h('span', { class: 'pin', title: '팀 고정', text: '📌' }) : null
    );
    if (!s.studentView) {
      el.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move'; selectedMember = null; });
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        if (selectedMember === null) { selectedMember = p.id; el.classList.add('selected'); return; }
        if (selectedMember === p.id) { selectedMember = null; el.classList.remove('selected'); return; }
        var a = selectedMember; selectedMember = null;
        if (team < 0) { moveStudent(a, 0); return; }
        var teams = sanitizeTeams(St.get());
        var ta = -1; teams.forEach(function (t, i) { if (t.indexOf(a) >= 0) ta = i; });
        if (ta < 0) moveStudent(a, team); else swapStudents(a, p.id);
      });
    }
    return el;
  }

  /* ---------- 팀 균형 판정 ----------
   * 항목(체력 + 4덕목)마다 '팀 평균이 벌어진 폭'을 '학생들이 퍼진 정도'와 견주어 네 단계로 나눈다.
   * 화면에는 숫자 없이 말(아주 비슷 … 차이 큼)과 그림으로만 보여 준다. */
  var VERDICT_WORDS = ['차이 큼', '조금 차이', '비슷', '아주 비슷'];   // level 0..3
  var METRICS = [
    { key: 'PAPS', icon: '💪', name: '체력', sub: 'PAPS 종합 점수' },
    { key: '성실', icon: '🔥', name: '성실', sub: '끝까지, 꾸준히' },
    { key: '협동', icon: '🤝', name: '협동', sub: '맡은 역할, 겸손' },
    { key: '정의', icon: '⚖️', name: '정의', sub: '정정당당, 도전' },
    { key: '배려', icon: '💙', name: '배려', sub: '존중, 받아들임' }
  ];
  /* 첫 줄(1차 기준)의 이름을 지금 기준에 맞춤: PAPS → 체력 · 수행능력 → 종목 이름 · 섞기 → PAPS+종목 */
  function setMetricBasis(o) {
    var b = S.basisOf(o), m = METRICS[0];
    var sl = S.sportLabel(o);
    if (b === 'skill') { m.icon = '🎯'; m.name = sl; m.sub = sl + ' 수행능력 점수'; m.and = sl + ' 실력과'; }
    else if (b === 'mix') { var w = Math.round((typeof o.skillWeight === 'number' ? o.skillWeight : 0.5) * 100); m.icon = '🎯'; m.name = '체력+' + sl; m.sub = sl + ' 수행능력 ' + w + '% + PAPS ' + (100 - w) + '%'; m.and = '체력·' + sl + ' 실력과'; }
    else { m.icon = '💪'; m.name = '체력'; m.sub = 'PAPS 종합 점수'; m.and = '체력과'; }
    return m;
  }
  function verdict(ratio) {
    if (!isFinite(ratio)) return { level: -1, text: '자료 없음' };
    var level = ratio <= 0.25 ? 3 : ratio <= 0.5 ? 2 : ratio <= 1.0 ? 1 : 0;
    return { level: level, text: VERDICT_WORDS[level] };
  }
  function metricVerdict(m) { return verdict(m && m.studentSd > 1e-9 ? m.range / m.studentSd : Infinity); }
  function vchip(v) { return h('span', { class: 'vchip v' + (v.level < 0 ? 'x' : v.level), text: v.text }); }
  function metricValues(prep, mk) { return prep.map(function (p) { return mk === 'PAPS' ? p.papsPoints : p.virtues[mk]; }); }
  /* 전체 판정 = 가장 차이 나는 항목의 단계. weak: 조금 차이 나는 항목, bad: 차이 큰 항목 (남녀 따로면 그룹 이름을 붙임) */
  function overallVerdict(ev) {
    var worst = 9, weak = [], bad = [];
    ev.groups.forEach(function (g) {
      METRICS.forEach(function (mt) {
        var v = metricVerdict(g.stats.metrics[mt.key]);
        if (v.level < 0) return;
        if (v.level < worst) worst = v.level;
        var nm = (g.label ? g.label + ' ' : '') + mt.name;
        if (v.level === 1) weak.push(nm); else if (v.level === 0) bad.push(nm);
      });
    });
    return { level: worst === 9 ? -1 : worst, weak: weak, bad: bad };
  }

  /* 가까이 모인 점이 서로 가리지 않게 위아래(모자라면 옆)로 비켜 놓음. xs: 가로 위치(%), 반환: [{x(%), y(px)}] */
  function dodge(xs) {
    /* 줄 너비를 300px 로 보고(좁은 화면 기준) 지름 11px 원을 벌집 모양으로 쌓음: 짝수 열은 가운데부터, 홀수 열은 반 칸 어긋나게 */
    var W = 300, D = 11, COLS = [0, 1, -1, 2, -2, 3, -3, 4, -4], EVEN = [0, -D, D, -2 * D, 2 * D], ODD = [-D / 2, D / 2, -1.5 * D, 1.5 * D];
    var placed = [], out = [];
    xs.map(function (x, i) { return { x: x / 100 * W, i: i }; }).sort(function (a, b) { return a.x - b.x; }).forEach(function (d) {
      var best = null, c, k, ys, x, y;
      var free = function (px, py) { return !placed.some(function (q) { var dx = q.x - px, dy = q.y - py; return dx * dx + dy * dy < D * D - 0.01; }); };
      for (c = 0; c < COLS.length && !best; c++) {
        ys = COLS[c] % 2 ? ODD : EVEN; x = d.x + COLS[c] * D * 0.87;
        for (k = 0; k < ys.length && !best; k++) { y = ys[k]; if (free(x, y)) best = { x: x, y: y }; }
      }
      if (!best) best = { x: d.x, y: 0 };
      placed.push(best); out[d.i] = { x: best.x / W * 100, y: best.y };
    });
    return out;
  }

  /* 한 그룹(전체, 또는 남자 팀·여자 팀)의 균형 그림: 항목마다 한 줄 — 팀 평균 점 · 초록 띠 · 판정 말 */
  function balanceFigure(g, tau, showStudents, isSplit) {
    var stats = g.stats, prep = g.students, idx = g.idx;
    var rows = h('div', { class: 'bal-rows' });
    rows.appendChild(h('div', { class: 'bal-row bal-axis', 'aria-hidden': 'true' }, h('span'), h('div', { class: 'bal-ends' }, h('span', { text: '◀ 낮음' }), h('span', { text: '높음 ▶' })), h('span')));
    METRICS.forEach(function (mt) {
      var m = stats.metrics[mt.key], sd = m.studentSd || 0, vals = metricValues(prep, mt.key);
      var mean = vals.reduce(function (a, b) { return a + b; }, 0) / (vals.length || 1);
      var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
      if (!(hi - lo > 1e-9)) { lo = mean - 1; hi = mean + 1; }
      var pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
      var pct = function (v) { return Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100)); };
      var half = mt.key === 'PAPS' ? (tau || 4) / 2 : 0.25 * sd;   // '비슷하다'고 보는 폭 (우리 반 평균 ±)
      var v = metricVerdict(m);
      var track = h('div', { class: 'bal-track' },
        h('i', { class: 'bal-band', style: 'left:' + pct(mean - half).toFixed(2) + '%;width:' + Math.max(1.5, pct(mean + half) - pct(mean - half)).toFixed(2) + '%' }),
        h('i', { class: 'bal-mean', style: 'left:' + pct(mean).toFixed(2) + '%' }));
      if (showStudents) vals.forEach(function (x, j) {
        track.appendChild(h('i', { class: 'bal-stu', style: 'left:' + pct(x).toFixed(2) + '%;top:calc(50% + ' + (((j % 5) - 2) * 4) + 'px)' }));
      });
      dodge(m.teamMeans.map(pct)).forEach(function (pos, t) {
        var z = sd > 1e-9 ? (m.teamMeans[t] - mean) / sd : 0;
        var where = Math.abs(z) < 0.125 ? '우리 반 평균과 거의 같음' : '우리 반 평균보다 ' + (Math.abs(z) < 0.5 ? '조금 ' : '') + (z > 0 ? '높음' : '낮음');
        track.appendChild(h('i', { class: 'bal-dot', style: 'left:' + pos.x.toFixed(2) + '%;top:calc(50% + ' + pos.y + 'px);background:' + teamColor(idx[t]), title: teamName(idx[t]) + ' · ' + mt.name + ': ' + where }));
      });
      rows.appendChild(h('div', { class: 'bal-row' },
        h('div', { class: 'bal-name' }, h('b', { text: mt.icon + ' ' + mt.name }), h('span', { text: mt.sub })),
        track,
        h('div', { class: 'bal-verdict' }, vchip(v))));
    });

    /* 팀 인원: 사람 한 명을 칸 하나로 (파랑 = 남, 분홍 = 여) */
    var comp = h('div', { class: 'comp' });
    stats.teams.forEach(function (tm, j) {
      var people = [], k;
      for (k = 0; k < tm.male; k++) people.push(h('i', { class: 'm' }));
      for (k = 0; k < tm.female; k++) people.push(h('i', { class: 'f' }));
      for (k = 0; k < (tm.unknown || 0); k++) people.push(h('i'));
      comp.appendChild(h('div', { class: 'comp-row' },
        h('span', { class: 'comp-name', title: teamName(idx[j]) }, h('i', { class: 'dot', style: 'background:' + teamColor(idx[j]) }), teamName(idx[j])),
        h('span', { class: 'comp-people' }, people),
        h('span', { class: 'comp-n', text: tm.size + '명' })));
    });

    return h('section', { class: 'bal-fig' },
      h('h3', { text: (isSplit ? g.label + ' — ' : '') + '팀끼리 얼마나 비슷한가요?' }),
      h('p', { class: 'bal-how' }, h('b', { text: '색 점 하나가 한 팀의 평균' }), '입니다. 점들이 ', h('b', { class: 'band-word', text: '초록 띠' }), ' 안에 모여 있을수록 팀끼리 비슷하다는 뜻이고, 한 점만 멀리 떨어져 있으면 그 팀이 다른 팀과 차이 난다는 뜻입니다.' + (isSplit ? ' ' + g.label + '끼리만 비교합니다.' : '')),
      h('div', { class: 'bal-grid' },
        h('div', null, rows,
          h('div', { class: 'bal-legend' },
            h('span', null, h('i', { class: 'lg-band' }), '초록 띠 = 비슷하다고 보는 범위'),
            h('span', null, h('i', { class: 'lg-mean' }), '점선 = 우리 반 평균'),
            showStudents ? h('span', null, h('i', { class: 'lg-stu' }), '작은 회색 점 = 학생 한 명 한 명 (이름 없음)') : null),
          showStudents ? h('p', { class: 'bal-note' }, '회색 점처럼 학생들은 넓게 퍼져 있어도, 색 점(팀 평균)이 가운데로 모여 있으면 잘 섞인 편성입니다.') : null),
        h('div', { class: 'comp-box' },
          h('h4', { text: '팀 인원' }), comp,
          h('div', { class: 'bal-legend' }, h('span', null, h('i', { class: 'lg-m' }), '남'), h('span', null, h('i', { class: 'lg-f' }), '여'),
            stats.teams.some(function (tm) { return tm.unknown; }) ? h('span', null, h('i', { class: 'lg-u' }), '성별 빈칸') : null),
          h('p', { class: 'bal-note', text: '칸 하나가 학생 한 명입니다. 줄의 길이와 색이 비슷하면 인원과 남녀가 고르게 나뉜 것입니다.' }))));
  }

  /* ---------- 자세히 보기: 4덕목 팀 모양 (가운데 초록 점선 = 우리 반 평균, 바깥쪽일수록 높음) ---------- */
  /* idx: 그룹 안 팀 순번 → 전체 팀 번호 (남녀 따로일 때 색·이름용) */
  function radar(stats, prep, idx, groupLabel) {
    var gi = function (t) { return idx ? idx[t] : t; };
    var size = 320, cx = size / 2, cy = size / 2 + 6, R = 112, ZMAX = 1.5;
    var means = {}, sds = {};
    VK.forEach(function (k) { var v = metricValues(prep, k); means[k] = v.reduce(function (a, b) { return a + b; }, 0) / (v.length || 1); sds[k] = stats.metrics[k].studentSd || 1e-9; });
    var root_ = svg('svg', { viewBox: '0 0 ' + size + ' ' + (size + 10), role: 'img', 'aria-label': '4덕목 팀 모양' });
    var ang = function (i) { return -Math.PI / 2 + i * Math.PI / 2; };
    var zOf = function (k, v) { return Math.max(-ZMAX, Math.min(ZMAX, (v - means[k]) / sds[k])); };
    var ptZ = function (i, z) { var r = R * (z + ZMAX) / (2 * ZMAX); return [cx + r * Math.cos(ang(i)), cy + r * Math.sin(ang(i))]; };
    var ring = function (z) { return VK.map(function (_, i) { return ptZ(i, z).join(','); }).join(' '); };
    /* 비슷하다고 보는 띠 */
    root_.appendChild(svg('polygon', { points: ring(0.25), fill: '#1e8e5a', 'fill-opacity': 0.14, stroke: 'none' }));
    root_.appendChild(svg('polygon', { points: ring(-0.25), fill: '#ffffff', 'fill-opacity': 0.9, stroke: 'none' }));
    [-1, -0.5, 0.5, 1, ZMAX].forEach(function (z) { root_.appendChild(svg('polygon', { points: ring(z), fill: 'none', stroke: '#e3e8f0' })); });
    root_.appendChild(svg('polygon', { points: ring(0), fill: 'none', stroke: '#1e8e5a', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
    root_.appendChild(svg('text', { x: cx + 5, y: ptZ(0, 0)[1] - 2, 'font-size': 9, fill: '#1e8e5a' }, '우리 반 평균'));
    VK.forEach(function (k, i) {
      var p = ptZ(i, ZMAX);
      root_.appendChild(svg('line', { x1: cx, y1: cy, x2: p[0], y2: p[1], stroke: '#dde3ec' }));
      var lx = cx + (R + 20) * Math.cos(ang(i)), ly = cy + (R + 20) * Math.sin(ang(i));
      root_.appendChild(svg('text', { x: lx, y: ly + 4, 'font-size': 12, 'font-weight': 600, fill: '#1b2430', 'text-anchor': 'middle' }, k));
    });
    var word = function (z) { return Math.abs(z) < 0.125 ? '평균과 비슷' : (Math.abs(z) < 0.5 ? '조금 ' : '') + (z > 0 ? '높음' : '낮음'); };
    stats.teams.forEach(function (tm, t) {
      var pts = VK.map(function (k, i) { return ptZ(i, zOf(k, tm.meanVirtues[k])).join(','); }).join(' ');
      var poly = svg('polygon', { points: pts, fill: teamColor(gi(t)), 'fill-opacity': 0.06, stroke: teamColor(gi(t)), 'stroke-width': 2 });
      poly.appendChild(svg('title', null, teamName(gi(t)) + ' — ' + VK.map(function (k) { return k + ' ' + word(zOf(k, tm.meanVirtues[k])); }).join(', ')));
      root_.appendChild(poly);
    });
    return h('div', { class: 'chart' }, h('h4', { text: (groupLabel ? groupLabel + ' — ' : '') + '네 덕목의 팀 모양' }), root_,
      h('div', { class: 'legend' }, stats.teams.map(function (_, t) { return h('span', null, h('i', { style: 'background:' + teamColor(gi(t)) }), teamName(gi(t))); })),
      h('div', { class: 'legend' }, h('span', { text: '색 선 하나가 한 팀입니다. 바깥쪽일수록 그 덕목이 높고, 모양이 초록 점선(우리 반 평균)과 겹칠수록 네 덕목이 고르게 들어간 팀입니다.' })));
  }

  /* ============================================================
   * 5. 내보내기·상단
   * ============================================================ */
  function bindExportEvents() {
    function doXlsx(includeScores) {
      var s = St.get();
      var teams = sanitizeTeams(s);
      if (!teams) { toast('먼저 팀을 편성하세요.', true); return; }
      var prep = prepare(s);
      var ev = A.evaluateGroups(prep, teams, s.result.split || null);
      try { var f = X.exportTeamsXlsx(s, prep, teams, ev.groups[0].stats, { includeScores: includeScores, teamNames: s.teamNames, groups: ev.groups, split: s.result.split || null, equity: ev.equity }); toast(f + ' 저장'); }
      catch (e) { toast(e.message, true); }
    }
    $('#btn-xlsx').addEventListener('click', function () { doXlsx(false); });
    $('#btn-xlsx-teacher').addEventListener('click', function () { doXlsx(true); });
    $('#btn-xlsx-all').addEventListener('click', function () {
      var s = St.get();
      /* 현재 학급도 이름이 있으면 저장본을 갱신해 함께 포함 */
      if (s.classLabel && s.students.length) St.putSaved(s.classLabel, s);
      try { var r = X.exportAllClassesXlsx(St.listSaved()); toast(r.fname + ' 저장 — ' + r.count + '개 학급' + (r.skipped.length ? ' (편성 결과 없는 학급 제외: ' + r.skipped.join(', ') + ')' : '')); }
      catch (e) { toast(e.message, true); }
      render();
    });
    $('#result-note').addEventListener('change', function (e) { St.update(function (s) { if (s.result) s.result.note = e.target.value; }, { noUndo: true }); });
    $('#btn-json').addEventListener('click', function () { toast(X.exportSessionJSON(St.get()) + ' 저장'); });
    $('#json-input').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () { try { St.importJSON(r.result); toast('세션을 불러왔습니다.'); } catch (err) { toast(err.message, true); } };
      r.readAsText(f, 'utf-8'); e.target.value = '';
    });
    $$('.btn-template').forEach(function (b) { b.addEventListener('click', function () { try { var ss = St.get(); X.exportTemplateXlsx(b.dataset.kind, b.dataset.kind === 'skill' ? { students: ss.students, sports: ss.sports } : null); } catch (e) { toast(e.message, true); } }); });
    /* 인쇄 버튼(4단계 '인쇄', 5단계 인쇄물 버튼들)은 print.js 가 미리보기를 열어 처리 */
    var remixBtn = $('#btn-remix'); if (remixBtn) remixBtn.addEventListener('click', remix);
  }

  /* 간단/자세히 보기 (브라우저별 설정) */
  var UI_DETAIL_KEY = 'agora.ui.detail', UI_INTRO_KEY = 'agora.ui.intro';
  function isDetail() { try { return localStorage.getItem(UI_DETAIL_KEY) === '1'; } catch (e) { return false; } }
  function setDetail(on) { try { localStorage.setItem(UI_DETAIL_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } }

  function renderTop(s) {
    setIfIdle($('#class-label'), s.classLabel || '');
    $('#student-view-toggle').checked = !!s.studentView;
    document.body.classList.toggle('student-view', !!s.studentView);
    $('#detail-toggle').checked = isDetail();
    document.body.classList.toggle('simple', !isDetail());
    /* 학급 전환 선택: 저장된 학급 + 현재 학급 */
    var sel = $('#saved-select');
    clear(sel);
    var saved = St.listSaved(), curLbl = s.classLabel || '', hasCur = false;
    sel.appendChild(h('option', { value: '', text: saved.length ? '학급 전환…' : '저장된 학급 없음' }));
    saved.forEach(function (e) {
      if (e.label === curLbl) hasCur = true;
      var ss = e.session || {};
      sel.appendChild(h('option', { value: e.label, text: e.label + ' (' + (ss.students || []).length + '명' + (ss.result ? ' · 편성됨' : '') + ')' }));
    });
    if (curLbl && !hasCur) sel.appendChild(h('option', { value: curLbl, text: curLbl + ' (현재 · 저장 안 됨)' }));
    sel.value = curLbl && Array.prototype.some.call(sel.options, function (o) { return o.value === curLbl; }) ? curLbl : '';
    sel.title = '저장된 학급으로 전환합니다. 현재 학급은 이름이 있으면 자동으로 저장됩니다.';
    var del = $('#btn-del-class'); if (del) del.disabled = !(curLbl && hasCur);
    var ord = $('#btn-order-class'); if (ord) ord.disabled = saved.length + (curLbl && !hasCur && s.students.length ? 1 : 0) < 2;   // 학급이 둘 이상일 때만
    $('#btn-undo').disabled = !St.canUndo();
  }
  function bindTopEvents() {
    $('#class-label').addEventListener('change', function (e) {
      var v = e.target.value.trim();
      var s0 = St.get();
      /*
       * 저장된 다른 학급 이름을 적으면 "전환"인지 "이름만 바꾸기"인지 먼저 물어봄.
       * 그냥 이름만 바꾸면 지금 화면(다른 반 학생들)이 그 학급 저장본을 덮어써 반이 섞인다.
       */
      if (v && v !== (s0.classLabel || '') && St.listSaved().some(function (x) { return x.label === v; })) {
        if (confirm('"' + v + '" 학급은 이미 저장되어 있습니다.\n\n[확인] 저장된 "' + v + '" 학급을 엽니다 (지금 화면은 저장됩니다).\n[취소] 지금 화면의 학급 이름만 "' + v + '"로 바꿉니다 — 저장하면 "' + v + '" 학급이 지금 화면 내용으로 덮어써집니다.')) {
          switchClass(v);
          return;
        }
      }
      St.update(function (s) {
        s.classLabel = v;
        var pc = P.parseClass(v);
        if (pc && pc.cls) s.classInfo = { grade: pc.grade, cls: pc.cls };   // "1-3" 처럼 적으면 그 반 자료만 들어오도록
      }, { noUndo: true });
    });
    $('#student-view-toggle').addEventListener('change', function (e) { selectedMember = null; St.update(function (s) { s.studentView = e.target.checked; }, { noUndo: true }); });
    $('#detail-toggle').addEventListener('change', function (e) { setDetail(e.target.checked); render(); });
    /* 첫 화면 소개: 접어 두면 다음에도 접힌 채로 */
    var intro = $('#intro-box');
    if (intro) {
      try { if (localStorage.getItem(UI_INTRO_KEY) === '0') intro.open = false; } catch (e) { /* ignore */ }
      intro.addEventListener('toggle', function () { try { localStorage.setItem(UI_INTRO_KEY, intro.open ? '1' : '0'); } catch (e) { /* ignore */ } });
    }
    $('#btn-save-class').addEventListener('click', function () {
      var lbl = $('#class-label').value.trim() || prompt('학급 이름을 입력하세요 (예: 1-3)');
      if (!lbl) return;
      St.saveAs(lbl); toast('"' + lbl + '" 학급으로 저장했습니다.');
    });
    $('#saved-select').addEventListener('change', function (e) {
      var lbl = e.target.value;
      if (!lbl || lbl === St.get().classLabel) return;
      switchClass(lbl);
    });
    $('#btn-new-class').addEventListener('click', addNewClass);
    $('#btn-order-class').addEventListener('click', openOrderDialog);
    $('#btn-order-close').addEventListener('click', closeOrderDialog);
    $('#btn-order-sort').addEventListener('click', function () { St.sortSaved(); afterOrderChange(); toast('이름순으로 정렬했습니다.'); });
    $('#class-order').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeOrderDialog(); });   // 바깥(배경) 클릭으로 닫기
    var delBtn = $('#btn-del-class');
    if (delBtn) delBtn.addEventListener('click', function () {
      var lbl = St.get().classLabel;
      if (lbl && confirm('"' + lbl + '" 학급 저장본을 삭제할까요? (현재 화면의 자료는 그대로 남습니다)')) { St.deleteSaved(lbl); render(); toast('저장본을 삭제했습니다.'); }
    });
    $('#btn-undo').addEventListener('click', function () { if (!St.undo()) toast('되돌릴 작업이 없습니다.'); });
    $('#btn-wipe').addEventListener('click', function () {
      var n = St.listSaved().length, cur = St.get().students.length;
      if (!confirm('이 컴퓨터(이 브라우저)에 저장된 팀빌딩 자료를 모두 지울까요?\n\n· 현재 화면 ' + cur + '명\n· 저장된 학급 ' + n + '개\n\n지운 자료는 되돌릴 수 없습니다. 다른 컴퓨터에서 계속 쓰려면 먼저 "💾 백업 · 옮기기"로 백업 파일을 만들어 두세요.')) return;
      St.wipeAll();
      location.replace(location.pathname);   // 화면·메모리에 남은 자료까지 비우도록 새로 열기
    });
    $('#btn-reset').addEventListener('click', function () {
      if (confirm('현재 화면의 학급 자료·설정·결과를 지우고 새로 시작할까요? (되돌리기 가능)\n저장된 다른 학급까지 모두 지우려면 "자료 모두 지우기"를 쓰세요.')) { pending = { paps: null, survey: null }; clear($('#map-paps')); clear($('#map-survey')); St.reset(); }
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); St.undo(); }
      if (e.key === 'Escape' && selectedMember) { selectedMember = null; $$('.member.selected').forEach(function (el) { el.classList.remove('selected'); }); }
    });
  }

  /* ============================================================ */
  function render() {
    var s = St.get();
    var prep = prepare(s);                                                                   // 참여 학생 (편성 대상)
    var prepAll = St.inactiveStudents(s).length ? S.prepareStudents(s.students, s.options) : prep; // 명단 표시용 (불참 포함)
    var sx = root.scrollX, sy = root.scrollY;
    renderTop(s);
    renderImportStatus(s);
    renderRoster(s, prepAll);
    renderSettings(s, prep);
    renderResult(s, prep);
    /* 다시 그리는 동안 화면이 밀렸으면 보던 자리로 (값을 바꿀 때 화면이 움직이지 않게) */
    if (root.scrollY !== sy || root.scrollX !== sx) root.scrollTo({ left: sx, top: sy, behavior: 'instant' });
  }

  function init() {
    bindTopEvents(); bindImportEvents(); bindRosterEvents(); bindSettingsEvents(); bindExportEvents();
    St.onChange(render);
    render();
    /* 창 폭이 바뀌면 카드 줄 나눔을 다시 계산 (휴대폰의 주소창 높이 변화는 무시) */
    var lastW = window.innerWidth, rt = null;
    window.addEventListener('resize', function () {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth; clearTimeout(rt);
      rt = setTimeout(function () { if (!/input|textarea|select/i.test((document.activeElement || {}).tagName || '')) render(); }, 200);
    });
    if (!root.XLSX) toast('엑셀 라이브러리를 불러오지 못했습니다. xlsx 파일 대신 CSV/붙여넣기를 사용하세요.', true);
  }

  root.AgoraUI = { init: init, render: render, build: build, loadFile: loadRowsFromFile };
})(window);
