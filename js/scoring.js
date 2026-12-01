/* ============================================================
 * scoring.js — 점수 계산 (순수 함수)
 *  - PAPS 원기록 → 종목별 0~20점(공식 기준표, paps_table.js) → 5영역 합계 100점 만점
 *    · 성별·학년 기준표가 없으면 학급 내 상대점수(백분위×20)로 대체하고 표시
 *    · 일부 영역이 없으면 100점 만점으로 환산하고 표시
 *  - PAPS 총점/등급 직접 입력 → 총점 그대로 / 등급은 대표 점수
 *  - 인성 32문항 → 4덕목 평균 (8문항 중 5개 이상 응답 시)
 *  - 결측 대체 (PAPS → 학급 평균, 덕목 → 학급 평균) + 플래그
 * PAPS와 인성은 절대 합산하지 않는다.
 * ============================================================ */
(function (root) {
  'use strict';

  var Q = root.AgoraQuestions || (typeof require === 'function' ? require('./questions.js') : null);
  var T = root.AgoraPapsTable || (typeof require === 'function' ? require('./paps_table.js') : null);
  var VIRTUE_KEYS = Q.VIRTUE_KEYS;

  /* ---------- 기본 통계 ---------- */
  function toNum(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).trim().replace(/,/g, '');
    if (s === '' || s === '-' || s === '미측정' || s === '결측') return null;
    var m = s.match(/-?\d+(\.\d+)?/);
    if (!m) return null;
    var n = parseFloat(m[0]);
    return isFinite(n) ? n : null;
  }
  function mean(arr) {
    var s = 0, n = 0;
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i];
      if (v === null || v === undefined || isNaN(v)) continue;
      s += v; n++;
    }
    return n ? s / n : null;
  }
  /* 표본 표준편차 (n-1). n<2 → 0 */
  function sd(arr) {
    var vals = [];
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i];
      if (v === null || v === undefined || isNaN(v)) continue;
      vals.push(v);
    }
    if (vals.length < 2) return 0;
    var m = mean(vals), ss = 0;
    for (var j = 0; j < vals.length; j++) ss += (vals[j] - m) * (vals[j] - m);
    return Math.sqrt(ss / (vals.length - 1));
  }
  function zScores(arr) {
    var m = mean(arr), s = sd(arr);
    return arr.map(function (v) {
      if (v === null || v === undefined || isNaN(v) || m === null) return null;
      return s > 0 ? (v - m) / s : 0;
    });
  }
  function best(a, b) {
    var x = toNum(a), y = toNum(b);
    if (x === null) return y;
    if (y === null) return x;
    return Math.max(x, y);
  }

  /* ---------- PAPS ---------- */
  /* BMI = kg/m², 0.01 단위에서 올림하여 0.1 단위 기록 (공식 기록 규칙) */
  function bmiValue(height, weight) {
    var h = toNum(height), w = toNum(weight);
    if (h === null || w === null || h <= 0 || w <= 0) return null;
    var hm = h / 100;
    return Math.ceil(w / (hm * hm) * 10 - 1e-9) / 10;
  }

  var PAPS_ITEM_KEYS = ['run', 'flex', 'situp', 'pushup', 'grip', 'jump', 'run50', 'bmi'];
  var PAPS_ITEM_LABELS = {};
  PAPS_ITEM_KEYS.forEach(function (k) { PAPS_ITEM_LABELS[k] = T.ITEMS[k].label; });
  var AREA_ITEMS = {
    '심폐지구력': ['run'], '유연성': ['flex'], '근력·근지구력': ['situp', 'pushup', 'grip'],
    '순발력': ['jump', 'run50'], '체지방': ['bmi']
  };
  var AREA_SHORT = { '심폐지구력': '심폐', '유연성': '유연', '근력·근지구력': '근력', '순발력': '순발', '체지방': '체지방' };

  /* raw: {run, flex1, flex2, situp, pushup, grip, jump1, jump2, run50, height, weight, bmi} → 종목별 값 */
  function papsItemValues(raw, includeBmi) {
    if (!raw) return {};
    var out = {
      run: toNum(raw.run), flex: best(raw.flex1, raw.flex2), situp: toNum(raw.situp),
      pushup: toNum(raw.pushup), grip: toNum(raw.grip), jump: best(raw.jump1, raw.jump2), run50: toNum(raw.run50)
    };
    if (includeBmi !== false) {
      var direct = toNum(raw.bmi);
      out.bmi = direct !== null ? direct : bmiValue(raw.height, raw.weight);
    }
    return out;
  }

  var AREA_OF_ITEM = { run: '심폐', flex: '유연', situp: '근력', pushup: '근력', grip: '근력', jump: '순발', run50: '순발', bmi: '체지방' };
  var AREA_FULL = { '심폐': '심폐지구력', '유연': '유연성', '근력': '근력·근지구력', '순발': '순발력', '체지방': '체지방' };

  /*
   * NEIS 영역 점수와 기준표 계산을 대조해 성별(과 학년)을 추정.
   * students: [{id, gender, papsRaw, papsNeis}] → { byId: {id:{gender, gradeKey, matches, compared}}, gradeKey, counts }
   */
  function inferFromNeis(students, options) {
    options = options || {};
    var includeBmi = options.includeBmi !== false;
    var cand = [];
    students.forEach(function (s) {
      if (!s.papsNeis || !s.papsNeis.areas || !s.papsRaw) return;
      var values = papsItemValues(s.papsRaw, includeBmi);
      var keys = ['run', 'flex', 'situp', 'pushup', 'grip', 'jump', 'run50'].filter(function (k) {
        return values[k] !== null && values[k] !== undefined && s.papsNeis.areas[AREA_OF_ITEM[k]] !== undefined;
      });
      if (keys.length < 2) return;
      cand.push({ s: s, values: values, keys: keys });
    });
    function score(c, g, gk) {
      var matches = 0, compared = 0;
      c.keys.forEach(function (k) {
        var r = T.itemPoints(k, c.values[k], g, gk);
        if (!r) return;
        compared++;
        if (r.points === c.s.papsNeis.areas[AREA_OF_ITEM[k]]) matches++;
      });
      return { matches: matches, compared: compared };
    }
    /* 1차: 학년(기준표)을 학급 전체 일치 수로 결정 */
    var gkTotal = {};
    T.GRADE_KEYS.forEach(function (gk) {
      var sum = 0;
      cand.forEach(function (c) { sum += Math.max(score(c, '남', gk).matches, score(c, '여', gk).matches); });
      gkTotal[gk] = sum;
    });
    var gradeKey = null, max = -1, possible = 0;
    cand.forEach(function (c) { possible += c.keys.length; });
    T.GRADE_KEYS.forEach(function (gk) { if (gkTotal[gk] > max) { max = gkTotal[gk]; gradeKey = gk; } });
    /* 2차: 정해진 학년 아래에서 학생별 성별 */
    var byId = {}, genderCount = { 남: 0, 여: 0 }, n = 0;
    if (gradeKey) cand.forEach(function (c) {
      var m = score(c, '남', gradeKey), f = score(c, '여', gradeKey);
      var need = Math.max(2, m.compared - 1);
      var g = null;
      if (m.matches > f.matches && m.matches >= need) g = '남';
      else if (f.matches > m.matches && f.matches >= need) g = '여';
      if (!g) return;
      byId[c.s.id] = { gender: g, gradeKey: gradeKey, matches: g === '남' ? m.matches : f.matches, compared: m.compared };
      genderCount[g]++; n++;
    });
    return { byId: byId, gradeKey: gradeKey, gradeKeyShare: possible ? max / possible : 0, counts: genderCount, inferred: n, candidates: cand.length };
  }

  function gradeKeyFor(student, options) {
    options = options || {};
    var level = options.schoolLevel || '중';
    var g = toNum(student.grade);
    if (g === null || g < 1 || g > 6) g = toNum(options.defaultGrade) || 1;
    return level + Math.round(g);
  }

  /* 영역별로 사용 가능한 종목 하나를 골라 점수화 */
  function areaPoints(values, pointFn) {
    var areas = {}, items = {}, sum = 0, n = 0, missing = [];
    Object.keys(AREA_ITEMS).forEach(function (area) {
      var keys = AREA_ITEMS[area], chosen = null;
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], v = values[k];
        if (v === null || v === undefined) continue;
        var r = pointFn(k, v);
        if (!r) continue;
        items[k] = { value: v, points: r.points, grade: r.grade, category: r.category || null };
        if (!chosen) chosen = { key: k, points: r.points, grade: r.grade };
      }
      if (chosen) { areas[area] = chosen; sum += chosen.points; n++; }
      else missing.push(area);
    });
    var total = n ? sum * 5 / n : null;
    return { areas: areas, items: items, sum: sum, nAreas: n, total: total, scaled: n > 0 && n < 5, missing: missing };
  }

  /* 학급 내 상대점수: 종목별 백분위 × 20 (기준표가 없는 학생용) */
  function relativePointFn(distributions) {
    return function (k, v) {
      var arr = distributions[k];
      if (!arr || !arr.length) return null;
      var lower = T.ITEMS[k] && T.ITEMS[k].lowerIsBetter;
      var less = 0, eq = 0;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i] === v) eq++;
        else if (lower ? arr[i] > v : arr[i] < v) less++;
      }
      var pct = (less + 0.5 * eq) / arr.length;
      var pts = Math.round(pct * 20);
      var grade = pts >= 16 ? 1 : pts >= 12 ? 2 : pts >= 8 ? 3 : pts >= 4 ? 4 : 5;
      return { points: pts, grade: grade };
    };
  }

  var GRADE_REP_POINTS = { 1: 90, 2: 70, 3: 50, 4: 30, 5: 10 };

  /*
   * students: [{id, gender, grade, papsRaw|null, papsGiven|null, papsOverride|null(교사 수정 총점)}]
   * options: {includeBmi, schoolLevel, defaultGrade, papsGivenType:'score'|'grade'}
   * 반환 { byId: {id: 총점|null}, detail: {id: {...}} }
   */
  function computePapsPoints(students, options) {
    options = options || {};
    var includeBmi = options.includeBmi !== false;
    var valuesById = {}, dist = {};
    students.forEach(function (s) {
      var v = papsItemValues(s.papsRaw, includeBmi);
      valuesById[s.id] = v;
      PAPS_ITEM_KEYS.forEach(function (k) {
        if (v[k] !== null && v[k] !== undefined) (dist[k] = dist[k] || []).push(v[k]);
      });
    });
    var relFn = relativePointFn(dist);
    var byId = {}, detail = {};
    students.forEach(function (s) {
      var d = { source: null, gradeKey: null, gender: s.gender || null, areas: {}, items: {}, nAreas: 0, scaled: false, missing: [], total: null };
      var given = toNum(s.papsGiven);
      var neis = s.papsNeis && s.papsNeis.areas ? s.papsNeis.areas : null;
      if (neis && Object.keys(neis).length) {
        /* NEIS 조회 양식: 나이스가 계산한 영역 점수를 그대로 사용 */
        var values0 = valuesById[s.id] || {};
        var sum = 0, n = 0;
        Object.keys(AREA_FULL).forEach(function (a) {
          if (neis[a] === undefined) { d.missing.push(AREA_FULL[a]); return; }
          if (a === '체지방' && !includeBmi) { d.missing.push(AREA_FULL[a]); return; }
          var pts = neis[a];
          var grade = pts >= 16 ? 1 : pts >= 12 ? 2 : pts >= 8 ? 3 : pts >= 4 ? 4 : 5;
          var key = null;
          ['run', 'flex', 'situp', 'pushup', 'grip', 'jump', 'run50', 'bmi'].forEach(function (k) {
            if (!key && AREA_OF_ITEM[k] === a && values0[k] !== null && values0[k] !== undefined) key = k;
          });
          d.areas[AREA_FULL[a]] = { key: key || a, points: pts, grade: grade };
          if (key) d.items[key] = { value: values0[key], points: pts, grade: grade, category: a === '체지방' ? (s.papsNeis.bmiCat || null) : null };
          sum += pts; n++;
        });
        d.nAreas = n;
        d.scaled = n > 0 && n < 5;
        d.total = n ? (n === 5 && given !== null ? Math.max(0, Math.min(100, given)) : sum * 5 / n) : null;
        d.source = 'neis';
        d.gradeKey = gradeKeyFor(s, options);
      } else if (given !== null) {
        if (options.papsGivenType === 'grade') {
          var g = Math.max(1, Math.min(5, Math.round(given)));
          d.total = GRADE_REP_POINTS[g]; d.source = 'grade';
        } else { d.total = Math.max(0, Math.min(100, given)); d.source = 'given'; }
      } else {
        var values = valuesById[s.id];
        var any = PAPS_ITEM_KEYS.some(function (k) { return values[k] !== null && values[k] !== undefined; });
        if (any) {
          var gk = gradeKeyFor(s, options);
          d.gradeKey = gk;
          var gender = (s.gender === '남' || s.gender === '여') ? s.gender : null;
          var r;
          if (gender && T.hasTable(gender, gk)) {
            r = areaPoints(values, function (k, v) { return T.itemPoints(k, v, gender, gk); });
            d.source = 'official';
          } else {
            r = areaPoints(values, relFn);
            d.source = 'relative';
          }
          d.areas = r.areas; d.items = r.items; d.nAreas = r.nAreas; d.scaled = r.scaled; d.missing = r.missing; d.total = r.total;
        }
      }
      /* 교사 수정 점수: 기록과 실제 수행 능력의 차이가 클 때 총점을 직접 고침 (원래 점수는 computedTotal 에 남김) */
      var ov = toNum(s.papsOverride);
      if (ov !== null) { d.computedTotal = d.total; d.total = Math.max(0, Math.min(100, ov)); d.overridden = true; }
      d.grade = T.gradeFromTotal(d.total);
      byId[s.id] = d.total;
      detail[s.id] = d;
    });
    return { byId: byId, detail: detail };
  }

  /* ---------- 인성 ---------- */
  function computeVirtues(items) {
    var out = {};
    var minN = Q.MIN_ANSWERED_PER_VIRTUE;
    Q.VIRTUES.forEach(function (v) {
      var vals = [];
      v.items.forEach(function (no) {
        var x = items ? toNum(items[no - 1]) : null;
        if (x !== null && x >= 1 && x <= 5) vals.push(x);
      });
      out[v.key] = vals.length >= minN ? mean(vals) : null;
    });
    return out;
  }
  function virtuesFromGiven(given) {
    var out = {}, any = false;
    VIRTUE_KEYS.forEach(function (k) {
      var x = given ? toNum(given[k]) : null;
      if (x !== null && x >= 1 && x <= 5) { out[k] = x; any = true; } else out[k] = null;
    });
    return any ? out : null;
  }

  /* ---------- 전체 준비 (UI → 알고리즘 입력) ---------- */
  function prepareStudents(students, options) {
    options = options || {};
    var paps = computePapsPoints(students, options);
    var prepared = students.map(function (s) {
      var virt = null;
      if (s.items && s.items.length) virt = computeVirtues(s.items);
      if (!virt || VIRTUE_KEYS.every(function (k) { return virt[k] === null; })) {
        virt = virtuesFromGiven(s.virtuesGiven) || { 성실: null, 협동: null, 정의: null, 배려: null };
      }
      var p = paps.byId[s.id];
      return Object.assign({}, s, {
        papsPoints: (p === undefined ? null : p),
        papsDetail: paps.detail[s.id] || null,
        virtues: virt
      });
    });
    /* 결측 대체 */
    var pMean = mean(prepared.map(function (s) { return s.papsPoints; }));
    if (pMean === null) pMean = 50;
    var vMeans = {};
    VIRTUE_KEYS.forEach(function (k) {
      var m = mean(prepared.map(function (s) { return s.virtues[k]; }));
      vMeans[k] = m === null ? 3 : m;
    });
    prepared.forEach(function (s) {
      s.papsImputed = (s.papsPoints === null);
      if (s.papsImputed) s.papsPoints = pMean;
      s.papsGrade = T.gradeFromTotal(s.papsPoints);
      s.virtueImputed = false;
      VIRTUE_KEYS.forEach(function (k) {
        if (s.virtues[k] === null) { s.virtues[k] = vMeans[k]; s.virtueImputed = true; }
      });
    });
    applyFitnessBasis(prepared, options);
    return prepared;
  }

  /* ---------- 1차 균등 기준 (PAPS / 종목 수행능력 / 섞기) ----------
   * 편성 로직(알고리즘·드래프트·새로운 조합)은 papsPoints·papsGrade·papsImputed 만 읽으므로,
   * 여기서 이 세 값을 고른 기준 점수로 바꿔 넣는다. PAPS 원래 값은 papsTotal* 에 남김. */
  /* 1차 기준에 쓰는 종목(세부 항목) 목록: options.sportItems (여러 개면 환산 점수의 평균), 없으면 options.sport 하나 */
  function itemsOf(options) {
    options = options || {};
    var list = Array.isArray(options.sportItems) ? options.sportItems.filter(function (x) { return typeof x === 'string' && x; }) : [];
    if (!list.length && options.sport) list = [options.sport];
    return list;
  }
  /* 이름: 하나면 그 이름, 셋까지는 '슛·드리블', 넘으면 '슛·드리블 외 2' */
  function sportLabel(options) {
    var it = itemsOf(options);
    if (it.length <= 3) return it.join('·');
    return it.slice(0, 2).join('·') + ' 외 ' + (it.length - 2);
  }
  function basisOf(options) {
    var b = options && options.fitnessBasis;
    if ((b === 'skill' || b === 'mix') && itemsOf(options).length) return b;
    return 'paps';
  }
  /* 학생의 원점수 (자르지 않음: 줄넘기 150회, 200점 만점 등 그대로) */
  function skillValue(st, sport) {
    if (!sport || !st || !st.skills) return null;
    return toNum(st.skills[sport]);
  }
  /* 한 항목의 원점수 → 0~100 환산.
   * 높을수록 좋음: 만점(options.skillFull[항목])을 넣었으면 원점수 ÷ 만점, 아니면 우리 반 최고 기록을 100점으로.
   * 낮을수록 좋음(options.skillLower[항목], 시간 기록 등): 우리 반 최고(가장 낮은) 기록 ÷ 원점수. */
  function itemScaler(vals, item, options) {
    options = options || {};
    var lower = !!(options.skillLower && options.skillLower[item]);
    var full = options.skillFull ? toNum(options.skillFull[item]) : null;
    var have = vals.filter(function (v) { return v !== null; });
    if (lower) {
      var pos = have.filter(function (v) { return v > 0; });
      var best = pos.length ? Math.min.apply(null, pos) : null;
      return { lower: true, full: null, best: best, fn: function (v) { return v === null ? null : (best === null || v <= 0) ? 100 : Math.max(0, Math.min(100, best / v * 100)); } };
    }
    var top = have.length ? Math.max.apply(null, have) : null;
    var useFull = full !== null && full > 0;
    var den = useFull ? full : (top !== null && top > 0 ? top : 100);
    return { lower: false, full: useFull ? full : null, best: top, den: den, fn: function (v) { return v === null ? null : Math.max(0, Math.min(100, v / den * 100)); } };
  }
  function applyFitnessBasis(prepared, options) {
    options = options || {};
    var items = itemsOf(options), label = sportLabel(options);
    var basis = basisOf(options);
    /* 항목마다 환산 → 학생마다 있는 항목의 평균 */
    var per = items.map(function (it) {
      var raw = prepared.map(function (s) { return skillValue(s, it); });
      var sc = itemScaler(raw, it, options);
      return { item: it, raw: raw, pts: raw.map(sc.fn) };
    });
    var vals = prepared.map(function (s, i) {
      var got = per.map(function (x) { return x.pts[i]; }).filter(function (v) { return v !== null; });
      return got.length ? mean(got) : null;
    });
    var sm = mean(vals);
    if (sm === null) sm = 50;
    var w = typeof options.skillWeight === 'number' ? Math.max(0, Math.min(1, options.skillWeight)) : 0.5;
    prepared.forEach(function (s, i) {
      s.papsTotal = s.papsPoints; s.papsTotalGrade = s.papsGrade; s.papsTotalImputed = s.papsImputed;
      s.skillSport = items.length ? label : null;
      s.skillImputed = vals[i] === null;
      s.skillPoints = items.length ? (vals[i] === null ? sm : vals[i]) : null;
      s.skillItems = items.length ? per.map(function (x) { return { item: x.item, raw: x.raw[i], points: x.pts[i] }; }) : null;
      s.skillPartial = !s.skillImputed && !!s.skillItems && s.skillItems.some(function (x) { return x.raw === null; });
      s.fitnessBasis = basis;
      if (basis === 'skill') {
        s.papsPoints = s.skillPoints; s.papsImputed = s.skillImputed;
      } else if (basis === 'mix') {
        s.papsPoints = w * s.skillPoints + (1 - w) * s.papsTotal;
        s.papsImputed = s.skillImputed || s.papsTotalImputed;
      }
      if (basis !== 'paps') s.papsGrade = T.gradeFromTotal(s.papsPoints);
    });
    return prepared;
  }
  /* 기준 이름: 'PAPS' · '배구 수행능력' · 'PAPS+배구' (여러 항목이면 '슛·드리블') */
  function fitnessLabel(options, short) {
    var b = basisOf(options);
    if (b === 'skill') return sportLabel(options) + (short ? '' : ' 수행능력');
    if (b === 'mix') return 'PAPS+' + sportLabel(options);
    return 'PAPS';
  }
  /* 편성 결과에 남기는 기준 (나중에 기준을 바꿔도 어떤 기준으로 짠 편성인지 알 수 있게) */
  function basisSnapshot(options) {
    var b = basisOf(options);
    return { fitnessBasis: b, sport: b === 'paps' ? '' : options.sport, sportItems: b === 'paps' ? [] : itemsOf(options), skillWeight: options.skillWeight };
  }
  /* 기준을 수행능력/섞기로 골랐는데 종목이 없거나 점수가 있는 학생이 없으면 false */
  function skillReady(session) {
    var o = session.options || {};
    if (o.fitnessBasis !== 'skill' && o.fitnessBasis !== 'mix') return true;
    var it = itemsOf(o);
    if (!it.length) return false;
    return (session.students || []).some(function (st) { return it.some(function (x) { return skillValue(st, x) !== null; }); });
  }

  var api = {
    toNum: toNum, mean: mean, sd: sd, zScores: zScores, bmiValue: bmiValue, papsItemValues: papsItemValues,
    PAPS_ITEM_KEYS: PAPS_ITEM_KEYS, PAPS_ITEM_LABELS: PAPS_ITEM_LABELS, AREA_ITEMS: AREA_ITEMS, AREA_SHORT: AREA_SHORT,
    gradeKeyFor: gradeKeyFor, computePapsPoints: computePapsPoints, inferFromNeis: inferFromNeis,
    computeVirtues: computeVirtues, virtuesFromGiven: virtuesFromGiven, prepareStudents: prepareStudents,
    applyFitnessBasis: applyFitnessBasis, basisOf: basisOf, skillValue: skillValue, fitnessLabel: fitnessLabel, skillReady: skillReady, basisSnapshot: basisSnapshot, itemsOf: itemsOf, sportLabel: sportLabel, itemScaler: itemScaler
  };
  root.AgoraScoring = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
