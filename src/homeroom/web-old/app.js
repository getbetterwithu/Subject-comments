(function () {
  'use strict';

  var STEPS = [
    { id: 1, title: '학년·반', headline: '학년, 학기, 반을 정하세요' },
    { id: 2, title: '설문 만들기', headline: '학생들에게 보낼 생활 설문을 다듬고 만드세요' },
    { id: 3, title: '설문 응답 업로드하기', headline: '설문 응답을 올리고 이름 가림 결과를 확인하세요' },
    { id: 4, title: '생활역량 순서', headline: '생활역량 우선순위를 끌어 옮겨 정하세요' },
    { id: 5, title: '표현 정하기', headline: '두 문장 중 마음에 드는 쪽 10개를 고르세요' },
    { id: 6, title: '항목·메모', headline: '초안에 쓸 답을 고르세요' },
    { id: 7, title: '초안·내보내기', headline: '완성된 초안을 읽고 엑셀용 파일(CSV)로 내보내세요' }
  ];

  /* ── 서버 API 클라이언트 (7차/api.md 준수) ── */
  async function requestJson(path, options) {
    var opts = options || {};
    var headers = {};
    var body = opts.body;
    if (opts.rawBinary) {
      headers['Content-Type'] = 'application/octet-stream';
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    var res = await fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: body
    });
    var data = null;
    var ct = res.headers.get('content-type') || '';
    if (ct.indexOf('application/json') >= 0) {
      data = await res.json();
    } else {
      var txt = await res.text();
      data = txt ? { message: txt } : null;
    }
    if (!res.ok) {
      var errObj = (data && data.error) ? data.error : null;
      var msg = (errObj && errObj.message) || (data && data.message) || ('서버 요청에 실패했습니다. (상태 ' + res.status + ')');
      var err = new Error(msg);
      err.status = res.status;
      err.code = errObj && errObj.code ? errObj.code : '';
      throw err;
    }
    return data;
  }

  var api = {
    getApp: function () { return requestJson('/api/app'); },
    getAi: function (refresh) { return requestJson('/api/ai' + (refresh ? '?refresh=1' : '')); },
    chooseAi: function (id) { return requestJson('/api/ai', { method: 'POST', body: { id: id } }); },
    loginAi: function (id) { return requestJson('/api/ai/login', { method: 'POST', body: { id: id } }); },

    getClasses: function () { return requestJson('/api/classes'); },
    createClass: function (settings) { return requestJson('/api/classes', { method: 'POST', body: settings }); },
    getClass: function (cId) { return requestJson('/api/classes/' + encodeURIComponent(cId)); },
    patchClass: function (cId, partial) { return requestJson('/api/classes/' + encodeURIComponent(cId), { method: 'PATCH', body: partial }); },

    putSurvey: function (cId, survey) { return requestJson('/api/classes/' + encodeURIComponent(cId) + '/survey', { method: 'PUT', body: survey }); },
    getSurveyScript: function (cId) { return requestJson('/api/classes/' + encodeURIComponent(cId) + '/survey/script'); },
    getGoogle: function () { return requestJson('/api/google'); },
    putGoogle: function (clientId) { return requestJson('/api/google', { method: 'PUT', body: { clientId: clientId } }); },
    makeGoogleForm: function (cId, token) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/survey/google', { method: 'POST', body: { token: token } });
    },
    uploadSheet: function (cId, url, token, replace) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/responses/sheet', { method: 'POST', body: { url: url, token: token, replace: !!replace } });
    },

    uploadResponses: function (cId, file, replace) {
      var q = '?name=' + encodeURIComponent(file.name) + (replace ? '&replace=1' : '');
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/responses' + q, {
        method: 'POST',
        rawBinary: true,
        body: file
      });
    },
    decideName: function (cId, sId, payload) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/names', { method: 'POST', body: payload });
    },

    putRanks: function (cId, order, cutoff) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/ranks', { method: 'PUT', body: { order: order, cutoff: cutoff } });
    },
    putTone: function (cId, payload) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/tone', { method: 'PUT', body: payload });
    },
    rewriteTone: function (cId, note, sample) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/tone/rewrite', { method: 'POST', body: { note: note, sample: sample } });
    },

    getSummary: function (cId) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/summary');
    },
    getStudent: function (cId, sId) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId));
    },
    patchStudent: function (cId, sId, payload) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId), { method: 'PATCH', body: payload });
    },
    putStudentItem: function (cId, sId, itemId, text) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/items/' + encodeURIComponent(itemId), { method: 'PUT', body: { text: text } });
    },

    /* 학생을 고르지 않으면 반 전체. fresh면 실패한 학생은 다시 부르지 않음 */
    postDrafts: function (cId, studentIds, fresh) {
      var body = studentIds ? { studentIds: studentIds } : {};
      if (fresh) body.fresh = true;
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/drafts', { method: 'POST', body: body });
    },
    putDraft: function (cId, sId, text) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/draft', { method: 'PUT', body: { text: text } });
    },
    restoreDraft: function (cId, sId) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/draft/restore', { method: 'POST' });
    },
    resolveOverlap: function (cId, sId, sentence) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/draft/overlap', { method: 'POST', body: { sentence: sentence } });
    },
    dismissProblem: function (cId, sId, key, dismissed) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/draft/dismiss', { method: 'POST', body: { key: key, dismissed: dismissed } });
    },
    checkDraft: function (cId, sId, text) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/students/' + encodeURIComponent(sId) + '/draft/check', { method: 'POST', body: { text: text } });
    },

    getExportPreview: function (cId) {
      return requestJson('/api/classes/' + encodeURIComponent(cId) + '/export');
    },
    exportCsvUrl: function (cId) {
      return '/api/classes/' + encodeURIComponent(cId) + '/export.csv';
    }
  };

  /* ── 앱 상태 (서버 값만 반영, 화면 재계산 없음) ── */
  var state = {
    step: 1,
    loading: true,
    loadError: '',
    serverConnected: false,
    busyAction: '',
    actionError: '',

    appInfo: { competencies: [], tonePairs: [], dataDir: '' },
    aiStatus: { chosen: null, chosenLabel: null, list: [] },
    classes: [],
    classView: null,

    draftSettings: {
      level: 'hs',
      grade: 2,
      semester: '2학기',
      classNo: '3',
      charLimit: 300,
      hasPrevTerm: 'none'
    },

    surveyScriptData: null,
    pendingReplace: null, // { kind: 'file', file } 또는 { kind: 'sheet', url }
    google: { clientId: '', scopes: null },
    googleForm: null, // 방금 만든 구글 설문 { formId, responderUrl, editUrl }
    sheetUrl: '',
    previewOpen: false,
    exportFileName: '',

    showDiff: true,
    toneNote: '',

    activeStudentId6: '',
    filter6: 'all',
    search6: '',
    editingKey6: null,

    activeStudentId7: '',
    filter7: 'all',
    search7: '',
    open7: false, // 7단계: 거짓이면 반 전체 초안 목록, 참이면 한 학생 화면
    memoDraft7: null, // { studentId, prevMemo, draftMemo }
    regenNotice7: '',

    studentCache: {},
    studentLoadingId: '',
    studentLoadError: ''
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatKoreanTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      var parts = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(d);
      var map = {};
      parts.forEach(function (p) { map[p.type] = p.value; });
      if (map.year && map.month && map.day && map.hour && map.minute) {
        return map.year + '-' + map.month + '-' + map.day + ' ' + map.hour + ':' + map.minute;
      }
    } catch (_) {}
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function highlightDiffHtml(text, diff) {
    var t = String(text || '');
    var d = String(diff || '');
    if (!d) return esc(t);
    var idx = t.indexOf(d);
    if (idx < 0) return esc(t);
    return esc(t.slice(0, idx)) + '<span class="diff">' + esc(d) + '</span>' + esc(t.slice(idx + d.length));
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function getSettings() {
    return state.classView ? state.classView.settings : state.draftSettings;
  }

  function getStudentsSummary() {
    return (state.classView && state.classView.summary && state.classView.summary.students) || [];
  }

  function getActiveStudentId(stepNum) {
    var list = getStudentsSummary();
    if (!list.length) return '';
    var cur = stepNum === 7 ? state.activeStudentId7 : state.activeStudentId6;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === cur) return cur;
    }
    return list[0].id;
  }

  /* ── 폴링 (AI 상태 확인 / 초안 생성 중) ── */
  var aiPollTimer = null;
  var summaryPollTimer = null;

  function syncAiPolling() {
    var checking = state.aiStatus && Array.isArray(state.aiStatus.list) &&
      state.aiStatus.list.some(function (a) { return a.state === 'checking'; });
    if (checking && !aiPollTimer) {
      aiPollTimer = setTimeout(async function () {
        aiPollTimer = null;
        try {
          var before = aiGate();
          state.aiStatus = await api.getAi(false);
          renderAiDrawer();
          updateChrome();
          if (state.step === 1 && aiGate() !== before) redrawStep1Safely();
        } catch (_) {}
        syncAiPolling();
      }, 2000);
    } else if (!checking && aiPollTimer) {
      clearTimeout(aiPollTimer);
      aiPollTimer = null;
    }
  }

  function syncSummaryPolling() {
    var busy = state.classView && state.classView.summary && state.classView.summary.busy > 0;
    if (busy && !summaryPollTimer) {
      summaryPollTimer = setTimeout(async function () {
        summaryPollTimer = null;
        if (!state.classView) return;
        var cId = state.classView.id;
        try {
          var prevMap = {};
          getStudentsSummary().forEach(function (st) { prevMap[st.id] = st.draft; });
          var res = await api.getSummary(cId);
          if (state.classView && state.classView.id === cId && res && res.summary) {
            state.classView.summary = res.summary;
            var ae = document.activeElement;
            var typingIds = { s7DraftTa: 1, s7AddMemo: 1, memo6: 1, prev6: 1, stuSearch6: 1, stuSearch7: 1 };
            var keepId = (ae && typingIds[ae.id]) ? ae.id : '';
            var keepStart = keepId && typeof ae.selectionStart === 'number' ? ae.selectionStart : null;
            var keepEnd = keepId && typeof ae.selectionEnd === 'number' ? ae.selectionEnd : null;
            var editingBody = keepId === 's7DraftTa' || keepId === 's7AddMemo' || keepId === 'memo6' || keepId === 'prev6';
            var curId = state.step === 7 ? (state.open7 ? getActiveStudentId(7) : '') : (state.step === 6 ? getActiveStudentId(6) : '');
            res.summary.students.forEach(function (st) {
              if (prevMap[st.id] !== st.draft && !(editingBody && st.id === curId)) delete state.studentCache[st.id];
            });
            if (editingBody) {
              updateChrome();
              syncSummaryPolling();
              return;
            }
            if (curId && !state.studentCache[curId]) {
              await loadStudent(curId, true);
            } else {
              updateChrome();
              renderCurrentScreen();
            }
            if (keepId) {
              var back = $('#' + keepId, $('#screenHost'));
              if (back) {
                back.focus();
                if (keepStart !== null && keepEnd !== null && back.setSelectionRange) {
                  back.setSelectionRange(keepStart, keepEnd);
                }
              }
            }
          }
        } catch (_) {}
        syncSummaryPolling();
      }, 2500);
    } else if (!busy && summaryPollTimer) {
      clearTimeout(summaryPollTimer);
      summaryPollTimer = null;
    }
  }

  /* ── 초안 입력 디바운스 저장 ── */
  var draftSaveTimer = null;
  var pendingDraftSave = null; // { cId, sId, text }
  var inFlightDraftSave = null;

  function clearDraftDebounce() {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
  }

  async function flushPendingDraftSave() {
    clearDraftDebounce();
    while (inFlightDraftSave || pendingDraftSave) {
      if (inFlightDraftSave) {
        var prevOk = await inFlightDraftSave;
        if (!pendingDraftSave) return prevOk;
      }
      if (!pendingDraftSave) return true;
      var job = pendingDraftSave;
      pendingDraftSave = null;
      inFlightDraftSave = (async function () {
        var activeEl = document.activeElement;
        var hadFocus = activeEl && activeEl.id === 's7DraftTa';
        var selStart = hadFocus ? activeEl.selectionStart : 0;
        var selEnd = hadFocus ? activeEl.selectionEnd : 0;
        var res = await runAction('고친 초안을 저장하고 검사하는 중...', function () {
          return api.putDraft(job.cId, job.sId, job.text);
        });
        if (hadFocus) {
          var nd = $('#s7DraftTa', $('#screenHost'));
          if (nd) {
            nd.focus();
            if (nd.setSelectionRange) nd.setSelectionRange(selStart, selEnd);
          }
        }
        return !!res;
      })();
      try {
        var ok = await inFlightDraftSave;
        if (!pendingDraftSave) return ok;
      } finally {
        inFlightDraftSave = null;
      }
    }
    return true;
  }

  /* ── 서버 데이터 적용 ── */
  function applyClassView(cv) {
    if (!cv) return;
    var classChanged = !state.classView || state.classView.id !== cv.id;
    state.classView = cv;
    state.draftSettings = Object.assign({}, cv.settings);
    if (classChanged) state.surveyScriptData = null;
    if (cv.summary && Array.isArray(cv.summary.students) && cv.summary.students.length > 0) {
      if (!getActiveStudentId(6)) state.activeStudentId6 = cv.summary.students[0].id;
      else state.activeStudentId6 = getActiveStudentId(6);
      if (!getActiveStudentId(7)) state.activeStudentId7 = cv.summary.students[0].id;
      else state.activeStudentId7 = getActiveStudentId(7);
    } else {
      state.activeStudentId6 = '';
      state.activeStudentId7 = '';
    }
    syncSettingsDrawerInputs();
    syncSummaryPolling();
  }

  function applyStudentReply(reply) {
    if (!reply) return;
    if (reply.student) {
      state.studentCache[reply.student.id] = reply.student;
      if (state.classView && Array.isArray(state.classView.names)) {
        // 3단계 목록 동기화를 위해 필요 시 최신 반영
        reply.student.items.forEach(function (it) {
          state.classView.names.forEach(function (n) {
            if (n.studentId === reply.student.id && n.itemId === it.id && n.text === it.text && n.decision === '') {
              // 서버 결정은 GET classView로 정확히 동기화됨
            }
          });
        });
      }
    }
    if (reply.summary && state.classView) {
      state.classView.summary = reply.summary;
      syncSummaryPolling();
    }
  }

  async function loadStudent(sId, silent) {
    if (!state.classView || !sId) return null;
    var cId = state.classView.id;
    state.studentLoadingId = sId;
    state.studentLoadError = '';
    if (!silent) renderCurrentScreen();
    try {
      var reply = await api.getStudent(cId, sId);
      if (state.classView && state.classView.id === cId) {
        applyStudentReply(reply);
      }
      return reply;
    } catch (err) {
      state.studentLoadError = (err && err.message) || '학생 정보를 불러오지 못했습니다.';
      return null;
    } finally {
      if (state.studentLoadingId === sId) state.studentLoadingId = '';
      updateChrome();
      renderCurrentScreen();
    }
  }

  async function runAction(label, fn, onError) {
    state.busyAction = label;
    state.actionError = '';
    renderCurrentScreen();
    try {
      var res = await fn();
      if (res && res.id && res.settings && res.summary) {
        applyClassView(res);
      } else if (res && res.student && res.summary) {
        applyStudentReply(res);
      } else if (res && res.summary && state.classView) {
        state.classView.summary = res.summary;
        syncSummaryPolling();
      }
      return res;
    } catch (err) {
      if (err && err.code === 'no-ai') {
        openDrawer();
      }
      if (onError && onError(err) === true) {
        return null;
      }
      var msg = (err && err.message) || '요청을 처리하지 못했습니다.';
      state.actionError = msg;
      showToast(msg);
      return null;
    } finally {
      state.busyAction = '';
      updateChrome();
      renderCurrentScreen();
    }
  }

  async function bootApp() {
    state.loading = true;
    state.loadError = '';
    updateChrome();
    renderCurrentScreen();
    try {
      var results = await Promise.all([api.getApp(), api.getAi(false), api.getClasses(), loadGoogle()]);
      state.serverConnected = true;
      state.appInfo = results[0] || { competencies: [], tonePairs: [], dataDir: '' };
      state.aiStatus = results[1] || { chosen: null, chosenLabel: null, list: [] };
      state.classes = (results[2] && results[2].classes) || [];
      if (state.classView && state.classView.id) {
        var fresh = await api.getClass(state.classView.id);
        applyClassView(fresh);
      }
    } catch (err) {
      state.serverConnected = false;
      state.loadError = (err && err.message) || '로컬 서버에 연결하지 못했습니다.';
    } finally {
      state.loading = false;
      syncSettingsDrawerInputs();
      renderAiDrawer();
      syncAiPolling();
      updateChrome();
      renderCurrentScreen();
    }
  }

  /* ── 설정 서랍 & AI 상태 ── */
  function openDrawer() {
    var drawer = $('#settingsDrawer');
    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
      // 서랍은 화면 맨 위에 붙고 길면 화면 전체가 스크롤됨
      if (window.scrollTo) window.scrollTo({ top: 0 });
    }
  }

  function closeDrawer() {
    var drawer = $('#settingsDrawer');
    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
    }
  }

  function syncSettingsDrawerInputs() {
    var st = getSettings();
    var dd = $('#dataDirNote');
    if (dd && state.appInfo && state.appInfo.dataDir) {
      dd.textContent = '자료 저장 폴더: ' + state.appInfo.dataDir;
    }
  }

  function renderAiDrawer() {
    var box = $('#aiStatusList');
    if (!box) return;
    var ai = state.aiStatus || { chosen: null, list: [] };
    if (!ai.list || !ai.list.length) {
      box.innerHTML = '<div class="empty-notice">확인된 AI 도구가 없습니다. 「새로 확인」을 눌러 주세요.</div>';
      return;
    }
    box.innerHTML = ai.list.map(function (item) {
      var isChosen = ai.chosen === item.id;
      var badgeCls = item.state === 'ready' ? 'acc' : (item.state === 'checking' ? '' : 'warn');
      var badgeTxt = item.state === 'ready' ? (isChosen ? '선택됨 · 사용 가능' : '사용 가능')
        : (item.state === 'login' ? '로그인 필요'
          : (item.state === 'checking' ? '확인 중' : '설치 필요'));
      var btnHtml = '';
      if (item.state === 'ready') {
        btnHtml = '<button type="button" class="btn xs ' + (isChosen ? 'soft' : 'primary') + '" data-choose-ai="' + esc(item.id) + '"' + (isChosen ? ' disabled' : '') + '>' + (isChosen ? '사용 중' : '이 AI 쓰기') + '</button>';
      } else if (item.state === 'login') {
        btnHtml = '<button type="button" class="btn xs primary" data-login-ai="' + esc(item.id) + '">로그인 창 열기</button>';
      }
      return '<div class="ai-item' + (isChosen ? ' chosen' : '') + '">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
          '<strong style="font-size:13px;">' + esc(item.label) + '</strong>' +
          '<span class="chip ' + badgeCls + '">' + esc(badgeTxt) + '</span>' +
        '</div>' +
        (item.hint ? '<div style="font-size:12px;color:var(--muted);">' + esc(item.hint) + '</div>' : '') +
        (btnHtml ? '<div style="display:flex;justify-content:flex-end;">' + btnHtml + '</div>' : '') +
      '</div>';
    }).join('');

    $$('[data-choose-ai]', box).forEach(function (b) {
      b.addEventListener('click', async function () {
        try {
          state.aiStatus = await api.chooseAi(b.dataset.chooseAi);
          renderAiDrawer();
          updateChrome();
          renderCurrentScreen();
          showToast('AI 도구를 선택했습니다.');
        } catch (err) {
          showToast((err && err.message) || '이 AI 도구를 선택할 수 없습니다.');
        }
      });
    });
    $$('[data-login-ai]', box).forEach(function (b) {
      b.addEventListener('click', async function () {
        try {
          state.aiStatus = await api.loginAi(b.dataset.loginAi);
          renderAiDrawer();
          syncAiPolling();
          updateChrome();
        } catch (err) {
          showToast((err && err.message) || '로그인 창을 열지 못했습니다.');
        }
      });
    });
  }

  /* ── AI 먼저 확인하기 (web/aiGate.js와 같은 흐름·문구) ── */
  var Gate = window.AiGate;

  function aiGate() {
    return Gate.gateOf(state.aiStatus);
  }

  function renderAiGateCard() {
    var gate = aiGate();
    if (gate === 'ready') return '';
    var T = Gate.TEXT;
    if (gate === 'checking') {
      return '<section class="card ai-gate" id="aiGateCard">' +
        '<div style="display:flex;align-items:center;gap:12px;">' +
          '<div class="spinner" aria-hidden="true"></div>' +
          '<div><h2 class="sec-title">' + esc(T.checkingTitle) + '</h2>' +
          '<p class="sec-sub">' + esc(T.checkingLead) + '</p></div>' +
        '</div>' +
      '</section>';
    }
    var list = (state.aiStatus && state.aiStatus.list) || [];
    return '<section class="card ai-gate" id="aiGateCard">' +
      '<div class="sec-head">' +
        '<div><h2 class="sec-title">' + esc(T.title) + '</h2>' +
        '<p class="sec-lead sec-sub">' + esc(T.lead) + '</p></div>' +
        '<button type="button" class="btn sm primary" id="aiGateRecheck">' + esc(T.recheck) + '</button>' +
      '</div>' +
      '<div class="ai-gate-list">' +
        list.map(function (item) {
          var url = Gate.INSTALL_URL[item.id];
          var action = item.state === 'login'
            ? '<button type="button" class="btn xs primary" data-gate-login="' + esc(item.id) + '">' + esc(T.loginBtn) + '</button>'
            : (item.state === 'install' && url
              ? '<a class="btn xs" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(T.installGuide) + '</a>'
              : '');
          var note = item.state === 'login' ? T.loginNote : (item.state === 'install' ? T.installNote : '');
          return '<div class="ai-item">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
              '<strong style="font-size:14px;">' + esc(item.label) + '</strong>' +
              '<span class="chip ' + (item.state === 'checking' ? '' : 'warn') + '">' + esc(Gate.labelOf(item.state)) + '</span>' +
            '</div>' +
            (note ? '<div style="font-size:12.5px;color:var(--muted);">' + esc(note) + '</div>' : '') +
            (action ? '<div style="display:flex;justify-content:flex-end;">' + action + '</div>' : '') +
          '</div>';
        }).join('') +
      '</div>' +
    '</section>';
  }

  function bindAiGateCard(host) {
    var re = $('#aiGateRecheck', host);
    if (re) {
      re.addEventListener('click', async function () {
        re.disabled = true;
        try {
          state.aiStatus = await api.getAi(true);
        } catch (err) {
          showToast((err && err.message) || 'AI 상태를 확인하지 못했습니다.');
        }
        renderAiDrawer();
        syncAiPolling();
        updateChrome();
        renderCurrentScreen();
      });
    }
    $$('[data-gate-login]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        try {
          state.aiStatus = await api.loginAi(b.dataset.gateLogin);
          renderAiDrawer();
          syncAiPolling();
          updateChrome();
        } catch (err) {
          showToast((err && err.message) || '로그인 창을 열지 못했습니다.');
        }
      });
    });
  }

  /** 1단계를 다시 그림. 선생님이 칸에 입력하는 중이면 그 칸을 떠난 뒤에 그림(입력 보호) */
  function redrawStep1Safely() {
    var ae = document.activeElement;
    var host = $('#screenHost');
    if (ae && host && host.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) {
      ae.addEventListener('blur', function () { if (state.step === 1) renderCurrentScreen(); }, { once: true });
      return;
    }
    renderCurrentScreen();
  }

  /** 연결 전에 새 작업을 시작하려 하면 AI 카드로 돌려보냄 */
  function needAiFirst() {
    if (aiGate() === 'ready') return false;
    if (state.step !== 1) goStep(1);
    else renderCurrentScreen();
    var card = $('#aiGateCard');
    if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start' });
    showToast(Gate.TEXT.blocked);
    return true;
  }

  /* ── 공통 상태 카드 (대기 · 실패 · 빈 목록) ── */
  function renderLoadingPanel(title, desc) {
    return '<section class="state-panel">' +
      '<div class="spinner" aria-hidden="true"></div>' +
      '<h2 class="sec-title">' + esc(title || '불러오는 중입니다') + '</h2>' +
      '<p class="sec-sub">' + esc(desc || '로컬 서버에서 작업 내용을 가져오고 있습니다. 잠시만 기다려 주세요.') + '</p>' +
    '</section>';
  }

  function renderErrorPanel(title, desc, retryId) {
    return '<section class="state-panel error">' +
      '<h2 class="sec-title" style="color:var(--danger);">' + esc(title || '불러오지 못했습니다') + '</h2>' +
      '<p class="sec-sub" style="color:#7E1D15;max-width:620px;">' + esc(desc) + '</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">' +
        '<button type="button" class="btn sm primary" id="' + esc(retryId || 'btnRetryBoot') + '">다시 시도</button>' +
      '</div>' +
    '</section>';
  }

  function renderEmptyPanel(title, desc, actionHtml) {
    return '<section class="state-panel empty">' +
      '<h2 class="sec-title">' + esc(title) + '</h2>' +
      '<p class="sec-sub" style="max-width:620px;">' + esc(desc) + '</p>' +
      (actionHtml ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">' + actionHtml + '</div>' : '') +
    '</section>';
  }

  function renderActionFeedbackBanner() {
    var html = '';
    if (state.busyAction) {
      html += '<div class="inline-loading"><span class="spinner" style="width:16px;height:16px;border-width:2px;"></span><span>' + esc(state.busyAction) + '</span></div>';
    }
    if (state.actionError) {
      html += '<div class="notice-box danger"><div style="flex:1;"><strong>처리하지 못했습니다</strong><br>' + esc(state.actionError) + '</div><button type="button" class="btn xs" id="btnDismissErr">닫기</button></div>';
    }
    return html;
  }

  /* ── 상단 바 & 7단계 막대 갱신 ── */
  function updateChrome() {
    var st = getSettings();
    var stuCount = getStudentsSummary().length;
    var pill = $('#classPill');
    if (pill) {
      pill.textContent = state.classView
        ? (st.grade + '학년 ' + st.classNo + '반 · ' + st.semester + ' · ' + stuCount + '명')
        : (st.grade + '학년 ' + st.classNo + '반 · ' + st.semester + ' (준비 중)');
    }
    var aiPill = $('#aiTopPill');
    if (aiPill) {
      var chosenLabel = state.aiStatus && state.aiStatus.chosenLabel;
      aiPill.className = 'conn-pill ' + (chosenLabel ? 'ok' : '');
      aiPill.textContent = chosenLabel ? ('AI: ' + chosenLabel) : 'AI 미선택';
    }
    var srvPill = $('#serverStatusPill');
    if (srvPill) {
      srvPill.className = 'conn-pill ' + (state.loading ? '' : (state.serverConnected ? 'ok' : 'err'));
      srvPill.textContent = state.loading ? '서버 확인 중' : (state.serverConnected ? '로컬 서버 연결됨' : '서버 연결 안 됨');
    }

    var nav = $('#stepsNav');
    if (nav) {
      // 완료·하는 중·아직 안 함을 큰 칸의 색과 글로 구별함
      var WORD = { done: '완료', cur: '하는 중', todo: '아직 안 함' };
      nav.innerHTML = STEPS.map(function (s) {
        var cls = s.id === state.step ? 'cur' : (s.id < state.step ? 'done' : 'todo');
        return '<button type="button" class="step-btn ' + cls + '" data-step="' + s.id + '"' + (s.id === state.step ? ' aria-current="step"' : '') + '>' +
          '<span class="step-num">' + s.id + '단계</span>' +
          '<span class="step-label">' + esc(s.title) + '</span>' +
          '<span class="step-state">' + WORD[cls] + '</span>' +
        '</button>';
      }).join('');
    }

    var cur = STEPS[state.step - 1];
    var eye = $('#taskEyebrow');
    var hl = $('#taskHeadline');
    if (eye) eye.textContent = '지금 할 일 · ' + state.step + ' / ' + STEPS.length;
    if (hl) hl.textContent = cur.headline;

    var prev = state.step > 1 ? STEPS[state.step - 2] : null;
    var next = state.step < STEPS.length ? STEPS[state.step] : null;
    var nextDisabled = false;
    var noteHtml = '';
    var sum = state.classView && state.classView.summary;

    if (sum) {
      if (state.step === 5 && sum.steps && sum.steps.toneLeft > 0) {
        nextDisabled = true;
        noteHtml = '<span class="next-step-note">' + sum.steps.toneLeft + '문제를 더 고르면 다음으로 갈 수 있습니다</span>';
      } else if (state.step === 6 && sum.counts7 && sum.counts7.pending > 0) {
        noteHtml = '<span class="next-step-note">다음 단계로 가면 <strong>' + sum.counts7.pending + '명</strong>의 초안을 한꺼번에 만듭니다</span>';
      } else if (state.step === 7 && sum.counts7) {
        noteHtml = '<span class="next-step-note">읽고 확인한 <strong>' + sum.counts7.checked + '명</strong>만 채우고, ' + (sum.counts7.total - sum.counts7.checked) + '명은 빈칸으로 두어 내보냅니다</span>';
      }
      if (sum.busy > 0 && (state.step === 6 || state.step === 7)) {
        noteHtml += '<span class="chip acc">AI 초안 작성 중 ' + sum.busy + '명</span>';
      }
    }

    var tnav = $('#taskNav');
    if (tnav) {
      tnav.innerHTML =
        (prev ? '<button type="button" class="btn step-nav-btn" data-step="' + prev.id + '"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3L5 8l5 5"/></svg>이전: ' + esc(prev.title) + '</button>' : '') +
        noteHtml +
        (next ? '<button type="button" class="btn step-nav-btn primary" data-step="' + next.id + '"' + (nextDisabled ? ' disabled' : '') + '>다음: ' + esc(next.title) + '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3l5 5-5 5"/></svg></button>' : '');
    }
  }

  /* ── 1단계: 학교급·학년·학기·반 ── */
  function renderStep1(host) {
    var st = getSettings();
    var grades = [1, 2, 3];
    var semesters = ['1학기', '2학기', '학년 전체'];
    var classesHtml = state.classes.length === 0
      ? '<div class="empty-notice"><strong style="font-size:13px;">저장된 반 작업이 아직 없습니다.</strong><span class="sec-sub">왼쪽에서 학년·학기·반을 정해 시작해 주세요.</span></div>'
      : state.classes.map(function (c) {
          var isCur = state.classView && state.classView.id === c.id;
          return '<div class="wait-item">' +
            '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">' +
              '<strong>' + esc(c.title || (c.settings.grade + '학년 ' + c.settings.classNo + '반')) + '</strong>' +
              '<span class="chip acc">' + c.answered + ' / ' + c.students + '명 응답</span>' +
            '</div>' +
            '<div class="sec-sub">초안 ' + (c.drafted || 0) + '명 · 읽고 확인 ' + c.checked + '명 · ' + esc(formatKoreanTime(c.updatedAt)) + '</div>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">' +
              '<button type="button" class="btn sm ' + (isCur ? 'soft' : 'primary') + '" data-open-class="' + esc(c.id) + '">' + (isCur ? '현재 열린 반' : '이 작업 이어 열기') + '</button>' +
            '</div>' +
          '</div>';
        }).join('');

    var aiLabel = (state.aiStatus && state.aiStatus.chosenLabel) || '아직 고르지 않음 (설정에서 선택)';

    host.innerHTML =
      renderActionFeedbackBanner() +
      renderAiGateCard() +
      '<div class="s1-grid">' +
        '<section class="card">' +
          '<div class="sec-head">' +
            '<div><h2 class="sec-title">우리 반 기본 정보 정하기</h2>' +
            '<p class="sec-lead sec-sub">학년·학기·반만 정하면 생활 설문 기본판이 바로 열립니다.</p></div>' +
            '<button type="button" class="btn sm primary" id="s1StartBtn">이 반으로 설문 고치기 →</button>' +
          '</div>' +
          '<div class="field-grid">' +
            '<div>' +
              '<span class="field-lbl">학년</span>' +
              '<div class="choice-row">' +
                grades.map(function (g) {
                  return '<button type="button" class="choice-btn' + (st.grade === g ? ' on' : '') + '" data-s1-grade="' + g + '">' + g + '학년</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div>' +
              '<span class="field-lbl">작성 시기 (학기)</span>' +
              '<div class="choice-row">' +
                semesters.map(function (sem) {
                  return '<button type="button" class="choice-btn' + (st.semester === sem ? ' on' : '') + '" data-s1-sem="' + esc(sem) + '">' + esc(sem) + '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
            '<div>' +
              '<span class="field-lbl">반 번호</span>' +
              '<div style="display:flex;align-items:center;gap:8px;">' +
                '<input type="text" class="input" id="s1ClassInput" value="' + esc(st.classNo) + '" style="width:90px;">' +
                '<span class="dim">반</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line);">' +
            '<span class="field-lbl">이미 적은 다른 학기 글이 있나요?</span>' +
            '<div class="choice-row">' +
              '<button type="button" class="choice-btn' + (st.hasPrevTerm === 'none' ? ' on' : '') + '" data-s1-prev="none">없음 (학년 전체 300자 사용)</button>' +
              '<button type="button" class="choice-btn' + (st.hasPrevTerm === 'some' ? ' on' : '') + '" data-s1-prev="some">일부 학생 있음 (6·7단계에서 남은 바이트 자동 계산)</button>' +
            '</div>' +
          '</div>' +
          '<div class="notice-box info" style="margin-top:16px;">' +
            '<div><strong>개인정보와 AI 전송 안내</strong><br>학생 이름과 학번은 이 컴퓨터에서 먼저 가린 뒤 선생님이 고른 AI(<strong>' + esc(aiLabel) + '</strong>)로 보냅니다. 완전한 오프라인이 아니므로 학교 밖으로 나가면 안 되는 말은 보내기 전에 걸러 냅니다.</div>' +
          '</div>' +
        '</section>' +
        '<aside class="side-stack">' +
          '<section class="card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">' +
              '<h2 class="sec-title">저장된 반 작업 이어 열기</h2>' +
              '<span class="chip">' + state.classes.length + '개</span>' +
            '</div>' +
            '<div style="display:flex;flex-direction:column;gap:8px;">' + classesHtml + '</div>' +
          '</section>' +
        '</aside>' +
      '</div>';

    async function ensureClassAndPatch(partial) {
      if (state.classView) {
        return runAction('반 설정을 저장하는 중...', function () { return api.patchClass(state.classView.id, partial); });
      }
      if (needAiFirst()) return null;
      var next = Object.assign({}, state.draftSettings, partial);
      state.draftSettings = next;
      return runAction('새 반 작업을 만드는 중...', async function () {
        var cv = await api.createClass(next);
        var clsRes = await api.getClasses();
        state.classes = (clsRes && clsRes.classes) || state.classes;
        return cv;
      });
    }

    $$('[data-s1-grade]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var g = Number(b.dataset.s1Grade);
        if (state.classView) ensureClassAndPatch({ grade: g });
        else { state.draftSettings.grade = g; updateChrome(); renderCurrentScreen(); }
      });
    });
    $$('[data-s1-sem]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var sem = b.dataset.s1Sem;
        if (state.classView) ensureClassAndPatch({ semester: sem });
        else { state.draftSettings.semester = sem; updateChrome(); renderCurrentScreen(); }
      });
    });
    $$('[data-s1-prev]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.dataset.s1Prev;
        if (state.classView) ensureClassAndPatch({ hasPrevTerm: p });
        else { state.draftSettings.hasPrevTerm = p; renderCurrentScreen(); }
      });
    });
    $('#s1ClassInput', host).addEventListener('input', function (e) {
      var val = e.target.value.trim() || '1';
      state.draftSettings.classNo = val;
      if (state.classView) state.classView.settings.classNo = val;
      updateChrome();
    });
    $('#s1ClassInput', host).addEventListener('change', function (e) {
      var val = e.target.value.trim() || '1';
      if (state.classView) ensureClassAndPatch({ classNo: val });
    });

    $('#s1StartBtn', host).addEventListener('click', async function () {
      var cv = await ensureClassAndPatch({
        grade: getSettings().grade,
        semester: getSettings().semester,
        classNo: getSettings().classNo,
        hasPrevTerm: getSettings().hasPrevTerm
      });
      if (cv) goStep(2);
    });

    bindAiGateCard(host);

    $$('[data-open-class]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        state.studentCache = {};
        var cv = await runAction('반 작업을 불러오는 중...', function () { return api.getClass(b.dataset.openClass); });
        if (cv) {
          var nextStep = (cv.summary && cv.summary.students && cv.summary.students.length > 0) ? 3 : 2;
          goStep(nextStep);
        }
      });
    });
  }

  /* ── 구글 연결(권한 허용 창) ── */
  // 구글 권한 창에서 받은 토큰은 이 화면의 메모리에서 한 번 쓰고 버림. 저장하지 않음
  var OAUTH_CHANNEL = 'haengteuk.google.oauth';
  var OAUTH_FAILED = '구글 권한 허용을 마치지 못했습니다. 단추를 다시 눌러 주세요.';

  function googleRedirectUri() {
    return location.origin + '/oauth.html';
  }

  function googleToken(scope) {
    return new Promise(function (resolve, reject) {
      var clientId = state.google && state.google.clientId;
      if (!clientId) { reject(new Error('구글 연결 설정이 없습니다. 클라이언트 ID를 먼저 넣어 주세요.')); return; }
      if (typeof BroadcastChannel === 'undefined' || !window.crypto || !crypto.getRandomValues) {
        reject(new Error('이 브라우저에서는 구글 권한 창을 쓸 수 없습니다. 크롬이나 엣지에서 열어 주세요.'));
        return;
      }
      var bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      var st = Array.prototype.map.call(bytes, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
      var params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: googleRedirectUri(),
        response_type: 'token',
        scope: scope,
        state: st
      });
      var ch = new BroadcastChannel(OAUTH_CHANNEL);
      var timer = null;
      var poll = null;
      function done() {
        ch.onmessage = null;
        ch.close();
        if (timer) clearTimeout(timer);
        if (poll) clearInterval(poll);
      }
      ch.onmessage = function (ev) {
        var m = ev.data;
        if (!m || typeof m !== 'object' || m.state !== st || (!m.accessToken && !m.error)) return;
        ch.postMessage({ type: 'ack', state: st });
        done();
        if (m.error || !m.accessToken) reject(new Error(OAUTH_FAILED));
        else resolve(m.accessToken);
      };
      var win = window.open('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString(), 'haengteuk-google', 'width=500,height=650');
      if (!win) {
        done();
        reject(new Error('구글 권한 창이 막혔습니다. 이 주소의 팝업을 허용한 뒤 다시 눌러 주세요.'));
        return;
      }
      timer = setTimeout(function () { done(); reject(new Error(OAUTH_FAILED)); }, 15 * 60 * 1000);
      // 구글 화면의 창 격리 때문에 열린 창도 닫힌 것으로 보일 수 있어, 이 화면이 앞에 있을 때만 셈
      var closedTicks = 0;
      poll = setInterval(function () {
        var closed = false;
        try { closed = !!win.closed; } catch (_) { closed = false; }
        if (!closed || !document.hasFocus()) { closedTicks = 0; return; }
        if (++closedTicks < 3) return;
        done();
        reject(new Error(OAUTH_FAILED));
      }, 500);
    });
  }

  async function loadGoogle() {
    try {
      var g = await api.getGoogle();
      state.google = g || state.google;
    } catch (_) {}
  }

  /** 클라이언트 ID가 없을 때 보이는 설정 칸 */
  function renderGoogleSetup(idPrefix) {
    return '<div class="google-setup">' +
      '<strong>구글 연결 설정 (처음 한 번)</strong>' +
      '<p class="sec-sub">구글 클라우드 콘솔에서 만든 OAuth 클라이언트 ID(웹 애플리케이션)를 넣어 주세요. 승인된 리디렉션 URI에는 <code>' + esc(googleRedirectUri()) + '</code>를 등록합니다.</p>' +
      '<div class="google-setup-row">' +
        '<input type="text" class="input" id="' + idPrefix + 'ClientId" placeholder="….apps.googleusercontent.com" aria-label="구글 클라이언트 ID">' +
        '<button type="button" class="btn sm" id="' + idPrefix + 'SaveClientId">저장</button>' +
      '</div>' +
    '</div>';
  }

  function bindGoogleSetup(host, idPrefix) {
    var btn = $('#' + idPrefix + 'SaveClientId', host);
    if (!btn) return;
    btn.addEventListener('click', async function () {
      var val = ($('#' + idPrefix + 'ClientId', host).value || '').trim();
      var res = await runAction('구글 연결 설정을 저장하는 중...', function () { return api.putGoogle(val); });
      if (res) {
        state.google = res;
        showToast('구글 연결 설정을 저장했습니다.');
        renderCurrentScreen();
      }
    });
  }

  /** 학생 설문에 들어갈 차례. 서버가 준 formItems(고정 1~3번 포함)에 지금 고치는 중인 제목을 입힘 */
  function surveyItems(cv) {
    var sv = cv.survey;
    var list = cv.formItems && cv.formItems.length ? cv.formItems : sv.questions.map(function (q) {
      return { id: q.id, title: q.title, required: q.required, paragraph: true, fixed: false };
    });
    return list.map(function (it) {
      var q = it.id ? sv.questions.filter(function (x) { return x.id === it.id; })[0] : null;
      return {
        id: it.id,
        fixed: !!it.fixed,
        paragraph: it.paragraph,
        title: q && !it.fixed ? q.title : it.title,
        required: q && !it.fixed ? !!q.required : !!it.required,
        competencies: q ? q.competencies : []
      };
    });
  }

  /* ── 가운데 크게 띄우는 미리보기 창. 창 안에서 스크롤하지 않고 화면 전체가 스크롤됨 ── */
  function renderPreviewModal(title, bodyHtml) {
    if (!state.previewOpen) return '';
    return '<div class="preview-modal" id="previewModal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="preview-modal-card">' +
        '<div class="preview-modal-head"><h2 class="sec-title">' + esc(title) + '</h2><button type="button" class="btn sm" data-close-preview="1">닫기</button></div>' +
        bodyHtml +
        '<div class="preview-modal-foot"><button type="button" class="btn sm" data-close-preview="1">닫기</button></div>' +
      '</div>' +
    '</div>';
  }

  function setPreviewOpen(open) {
    state.previewOpen = open;
    document.body.classList.toggle('preview-on', open);
    renderCurrentScreen();
    if (window.scrollTo) window.scrollTo({ top: 0 });
  }

  function bindPreviewModal(host, openSel) {
    var openBtn = $(openSel, host);
    if (openBtn) openBtn.addEventListener('click', function () { setPreviewOpen(true); });
    $$('[data-close-preview]', host).forEach(function (b) { b.addEventListener('click', function () { setPreviewOpen(false); }); });
    var m = $('#previewModal', host);
    if (m) m.addEventListener('click', function (e) { if (e.target === m) setPreviewOpen(false); });
  }

  /* ── 2단계: 설문 고치고 만들기 ── */
  function renderStep2Preview(host) {
    var pv = $('#s2Preview', host);
    if (!pv || !state.classView) return;
    var sv = state.classView.survey;
    var st = state.classView.settings;
    if (!sv || !sv.questions || !sv.questions.length) {
      pv.innerHTML = '<div class="empty-notice">설문 문항이 비어 있습니다.</div>';
      return;
    }
    // 문항 아래 보조설명은 보이지 않음. 안내는 첫머리 안내문 한 곳에서만
    pv.innerHTML =
      '<div class="pv-form-title">' +
        '<h4>' + esc(st.grade + '학년 ' + st.classNo + '반 · ' + sv.title) + '</h4>' +
        '<p>' + esc(sv.notice) + '</p>' +
      '</div>' +
      surveyItems(state.classView).map(function (q, idx) {
        return '<div class="pv-q">' +
          '<div class="pv-q-title">' + (idx + 1) + '. ' + esc(q.title) + (q.required ? ' <span style="color:var(--danger);">*</span>' : ' <span class="dim">(선택)</span>') + '</div>' +
          '<div class="pv-write-box' + (q.paragraph ? ' long' : '') + '"></div>' +
        '</div>';
      }).join('');
  }

  function renderStep2(host) {
    if (!state.classView) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '열린 반 작업이 없습니다',
        '먼저 1단계에서 학급을 정하거나 저장된 반을 열어 주세요.',
        '<button type="button" class="btn sm primary" data-step="1">1단계로 가기</button>'
      );
      return;
    }
    var cv = state.classView;
    var sv = cv.survey;
    var problems = cv.surveyProblems || [];
    if (!sv || !sv.questions || !sv.questions.length) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel('설문 문항이 비어 있습니다', '서버에서 기본 설문틀을 불러오지 못했습니다.');
      return;
    }
    var items = surveyItems(cv);
    var qIndex = function (id) {
      for (var i = 0; i < sv.questions.length; i++) if (sv.questions[i].id === id) return i;
      return -1;
    };
    var fixedAt = function (i) {
      var q = sv.questions[i];
      return !q || items.some(function (it) { return it.id === q.id && it.fixed; });
    };

    var qsHtml = items.map(function (it, n) {
      var num = '<span class="q-num">' + (n + 1) + '번</span>';
      if (it.fixed) {
        return '<article class="q-card fixed">' +
          '<div class="q-card-head">' + num + '<span class="chip">고정 · ' + (it.required ? '필수' : '선택') + '</span></div>' +
          '<div class="q-fixed-title">' + esc(it.title) + '</div>' +
        '</article>';
      }
      var idx = qIndex(it.id);
      var q = sv.questions[idx];
      var compChips = (q.competencies && q.competencies.length)
        ? q.competencies.map(function (c) { return '<span class="chip acc">' + esc(c) + '</span>'; }).join('')
        : '<span class="chip">자유 경험</span>';
      var qProbs = problems.filter(function (pr) { return pr.where === q.id; });
      return '<article class="q-card">' +
        '<div class="q-card-head">' +
          num +
          compChips +
          '<div class="seg-mini" role="group" aria-label="필수 여부">' +
            '<button type="button" class="' + (q.required ? 'on' : '') + '" data-req="' + idx + ':1">필수</button>' +
            '<button type="button" class="' + (!q.required ? 'on' : '') + '" data-req="' + idx + ':0">선택</button>' +
          '</div>' +
          '<div style="margin-left:auto;display:flex;gap:4px;">' +
            '<button type="button" class="btn xs" data-qmv="' + idx + ':-1"' + (fixedAt(idx - 1) ? ' disabled' : '') + '>위로</button>' +
            '<button type="button" class="btn xs" data-qmv="' + idx + ':1"' + (fixedAt(idx + 1) ? ' disabled' : '') + '>아래로</button>' +
          '</div>' +
        '</div>' +
        '<input type="text" class="input" data-qtitle="' + idx + '" value="' + esc(q.title) + '" aria-label="질문 제목">' +
        qProbs.map(function (pr) {
          return '<div class="flag-reason block">' + esc(pr.reason) + ' (' + esc(pr.text) + ')</div>';
        }).join('') +
      '</article>';
    }).join('');

    var topProbs = problems.filter(function (pr) { return pr.where === 'title' || pr.where === 'notice'; });
    var reqCount = items.filter(function (it) { return it.required; }).length;
    var allRequired = items.every(function (it) { return it.fixed || it.required; });

    var makeArea;
    if (problems.length > 0) {
      makeArea = '<div class="notice-box danger"><div><strong>설문 문구를 먼저 고쳐 주세요 (' + problems.length + '건)</strong><br>학생에게 생기부에 들어갈 문장을 직접 쓰게 하는 말이 남아 있으면 설문을 만들 수 없습니다.</div></div>';
    } else if (!state.google.clientId) {
      makeArea = renderGoogleSetup('s2');
    } else {
      makeArea =
        '<button type="button" class="btn primary make-form-btn" id="s2MakeForm">구글 설문 만들기</button>' +
        '<p class="sec-sub">구글 권한 창에서 허용을 누르면 선생님 구글 드라이브에 설문이 바로 생깁니다.</p>';
    }
    if (state.googleForm && state.googleForm.classId === cv.id) {
      makeArea +=
        '<div class="notice-box info made-form"><div>' +
          '<strong>설문을 만들었습니다.</strong> 아래 주소를 학생에게 보내 주세요.' +
          '<div class="google-setup-row"><input type="text" class="input" id="s2FormUrl" readonly value="' + esc(state.googleForm.responderUrl) + '" aria-label="학생에게 보낼 주소">' +
          '<button type="button" class="btn sm" id="s2CopyFormUrl">주소 복사</button></div>' +
          '<a href="' + esc(state.googleForm.editUrl) + '" target="_blank" rel="noopener noreferrer">설문 고치기(선생님만)</a>' +
          ' · 응답이 모이면 <button type="button" class="btn xs" data-step="3">3단계: 설문 응답 업로드하기</button>' +
        '</div></div>';
    }

    var scriptArea = '';
    if (!problems.length) {
      scriptArea = '<details class="script-fallback"' + (state.surveyScriptData ? ' open' : '') + '>' +
        '<summary>구글 연결 없이 만들기 (스크립트 붙여 넣기)</summary>' +
        (state.surveyScriptData
          ? '<ol class="question-list">' +
              (state.surveyScriptData.steps || []).map(function (stLine) { return '<li>' + esc(stLine) + '</li>'; }).join('') +
            '</ol>' +
            '<div class="script-box">' + esc(state.surveyScriptData.script) + '</div>' +
            '<button type="button" class="btn sm" id="s2CopyScript">스크립트 복사</button>'
          : '<button type="button" class="btn sm" id="s2GetScript">스크립트 받기</button>') +
      '</details>';
    }

    host.innerHTML =
      renderActionFeedbackBanner() +
      '<div class="s2-grid">' +
        '<div>' +
          '<div class="card" style="margin-bottom:12px;">' +
            '<div class="sec-head" style="margin-bottom:8px;">' +
              '<div><h2 class="sec-title">설문 제목과 첫머리 안내문</h2>' +
              '<p class="sec-sub">안내는 여기 한 곳에만 씁니다. 문항 아래에는 설명을 붙이지 않습니다.</p></div>' +
            '</div>' +
            '<input type="text" class="input" id="s2Title" value="' + esc(sv.title) + '" style="margin-bottom:8px;font-weight:700;">' +
            '<textarea class="ta" id="s2Notice" rows="3">' + esc(sv.notice) + '</textarea>' +
            topProbs.map(function (pr) { return '<div class="flag-reason block" style="margin-top:8px;">' + esc(pr.reason) + ' (' + esc(pr.text) + ')</div>'; }).join('') +
          '</div>' +
          '<div class="q-list-head">' +
            '<span class="sec-sub">필수 ' + reqCount + '문항 · 선택 ' + (items.length - reqCount) + '문항 (1~3번은 고정)</span>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn sm" id="s2AllRequired"' + (allRequired ? ' disabled' : '') + '>바꿀 수 있는 문항 모두 필수</button>' +
              '<button type="button" class="btn sm" id="s2SaveSurvey">설문 저장</button>' +
            '</div>' +
          '</div>' +
          '<div class="q-list">' + qsHtml + '</div>' +
        '</div>' +
        '<aside class="preview-panel">' +
          '<div class="preview-top">' +
            '<strong>구글 설문 만들기 · 학생에게 보일 모습</strong>' +
            '<span>' + items.length + '문항</span>' +
          '</div>' +
          '<div class="make-area">' + makeArea + scriptArea + '</div>' +
          '<div class="preview-open-row"><button type="button" class="btn sm" id="s2OpenPreview">학생에게 보일 설문 크게 보기</button></div>' +
        '</aside>' +
      '</div>' +
      renderPreviewModal('학생에게 보일 설문', '<div class="preview-body" id="s2Preview"></div>');

    renderStep2Preview(host);
    bindGoogleSetup(host, 's2');
    bindPreviewModal(host, '#s2OpenPreview');

    var changed = function () { state.surveyScriptData = null; renderStep2Preview(host); };
    $('#s2Title', host).addEventListener('input', function (e) { sv.title = e.target.value; changed(); });
    $('#s2Notice', host).addEventListener('input', function (e) { sv.notice = e.target.value; changed(); });
    $$('[data-qtitle]', host).forEach(function (inp) {
      inp.addEventListener('input', function () { sv.questions[Number(inp.dataset.qtitle)].title = inp.value; changed(); });
    });
    $$('[data-req]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        var p = b.dataset.req.split(':');
        sv.questions[Number(p[0])].required = p[1] === '1';
        state.surveyScriptData = null;
        await runAction('설문 변경 사항을 저장하는 중...', function () { return api.putSurvey(cv.id, sv); });
      });
    });
    $('#s2AllRequired', host).addEventListener('click', async function () {
      sv.questions.forEach(function (q, i) { if (!fixedAt(i)) q.required = true; });
      state.surveyScriptData = null;
      var res = await runAction('바꿀 수 있는 문항을 모두 필수로 바꾸는 중...', function () { return api.putSurvey(cv.id, sv); });
      if (res) showToast('바꿀 수 있는 문항을 모두 필수로 바꿨습니다.');
    });
    $$('[data-qmv]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        var p = b.dataset.qmv.split(':').map(Number);
        var i = p[0], j = i + p[1];
        if (j < 0 || j >= sv.questions.length || fixedAt(j)) return;
        var tmp = sv.questions[i];
        sv.questions[i] = sv.questions[j];
        sv.questions[j] = tmp;
        state.surveyScriptData = null;
        await runAction('문항 순서를 저장하는 중...', function () { return api.putSurvey(cv.id, sv); });
      });
    });
    $('#s2SaveSurvey', host).addEventListener('click', async function () {
      state.surveyScriptData = null;
      var res = await runAction('설문 문항을 저장하는 중...', function () { return api.putSurvey(cv.id, sv); });
      if (res) showToast('설문 문항을 저장했습니다.');
    });
    var makeBtn = $('#s2MakeForm', host);
    if (makeBtn) makeBtn.addEventListener('click', async function () {
      // 설문 문구 검사를 권한 창보다 먼저 수행(브라우저 팝업 차단 방지 위해 동기 검사 먼저)
      var RECORD_REQ = /(?:생기부|생활기록부|학생부|행동\s*특성)[^.?!\n]{0,20}?(?:써\s*(?:줄|주)|쓸|쓰일|적힐|적어\s*(?:줄|주)|들어갈|들어갔|들어가(?!지)|실릴|기재될|기재할|남길|반영)/;
      var textsToCheck = [sv.title, sv.notice].concat((sv.questions || []).map(function (q) { return q.title; }));
      var hasProblem = (cv.surveyProblems && cv.surveyProblems.length > 0) || textsToCheck.some(function (t) { return RECORD_REQ.test(String(t || '')); });
      if (hasProblem) {
        var saved = await runAction('설문 문구를 확인하는 중...', function () { return api.putSurvey(cv.id, sv); });
        var cnt = (saved && saved.surveyProblems) ? saved.surveyProblems.length : (cv.surveyProblems ? cv.surveyProblems.length : 1);
        showToast('고쳐야 할 설문 문구가 ' + cnt + '건 있습니다.');
        return;
      }
      // 권한 창은 누른 그 순간에 열어야 막히지 않음
      var tokenWait = googleToken(state.google.scopes && state.google.scopes.form);
      var res = await runAction('구글 권한 허용을 기다리는 중... 허용하면 설문을 만듭니다.', async function () {
        var token = await tokenWait;
        var updated = await api.putSurvey(cv.id, sv);
        applyClassView(updated);
        if (updated.surveyProblems && updated.surveyProblems.length > 0) return { problems: updated.surveyProblems.length };
        var made = await api.makeGoogleForm(cv.id, token);
        token = '';
        return made;
      });
      if (res && res.form) {
        state.googleForm = Object.assign({ classId: cv.id }, res.form);
        renderCurrentScreen();
        showToast('구글 설문을 만들었습니다.');
      } else if (res && res.problems) {
        showToast('고쳐야 할 설문 문구가 ' + res.problems + '건 있습니다.');
      }
    });
    var urlCopy = $('#s2CopyFormUrl', host);
    if (urlCopy) urlCopy.addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(state.googleForm.responderUrl).catch(function () {});
      showToast('학생에게 보낼 주소를 복사했습니다.');
    });
    var scriptBtn = $('#s2GetScript', host);
    if (scriptBtn) scriptBtn.addEventListener('click', async function () {
      var res = await runAction('설문을 확인하고 스크립트를 받는 중...', async function () {
        var updated = await api.putSurvey(cv.id, sv);
        applyClassView(updated);
        if (updated.surveyProblems && updated.surveyProblems.length > 0) {
          return { updated: updated, scriptData: null };
        }
        var scriptData = await api.getSurveyScript(cv.id);
        return { updated: updated, scriptData: scriptData };
      });
      if (res && res.scriptData) {
        state.surveyScriptData = res.scriptData;
        renderCurrentScreen();
        showToast('구글 설문 스크립트를 받았습니다.');
      } else if (res && res.updated && res.updated.surveyProblems && res.updated.surveyProblems.length > 0) {
        showToast('고쳐야 할 설문 문구가 ' + res.updated.surveyProblems.length + '건 있습니다.');
      }
    });
    var cpBtn = $('#s2CopyScript', host);
    if (cpBtn) cpBtn.addEventListener('click', function () {
      if (state.surveyScriptData && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(state.surveyScriptData.script).catch(function () {});
      }
      showToast('구글 설문 만들기 스크립트를 복사했습니다.');
    });
  }

  /* ── 3단계: 설문 응답 올리기(파일 또는 응답 시트 주소) ── */
  function renderUploadSection(cv, hasStudents) {
    var pend = state.pendingReplace;
    var replaceNotice = pend
      ? '<div class="notice-box warn replace-ask"><div><strong>이미 응답을 올린 반입니다.</strong><br>' +
          esc(pend.kind === 'file' ? '「' + pend.file.name + '」 파일' : '응답 시트') + '로 바꾸면 학생별로 고른 항목, 관찰 메모, 이미 적은 다른 학기 글, 초안이 모두 지워집니다.' +
          '<div style="display:flex;gap:6px;margin-top:8px;">' +
            '<button type="button" class="btn xs primary" id="s3ConfirmReplace">새 응답으로 바꾸기</button>' +
            '<button type="button" class="btn xs" id="s3CancelReplace">그대로 두기</button>' +
          '</div></div></div>'
      : '';
    var sheetBox = state.google.clientId
      ? '<div class="google-setup-row">' +
          '<input type="url" class="input" id="s3SheetUrl" placeholder="https://docs.google.com/spreadsheets/d/…" value="' + esc(state.sheetUrl) + '" aria-label="응답 스프레드시트 주소">' +
          '<button type="button" class="btn sm primary" id="s3SheetBtn">시트에서 읽어 오기</button>' +
        '</div>' +
        '<p class="sec-sub">구글 권한 창에서 허용을 누르면 시트를 읽기만 합니다.</p>'
      : renderGoogleSetup('s3');
    return '<section class="card upload-card">' +
      '<div class="sec-head"><div>' +
        '<h2 class="sec-title">' + (hasStudents ? '다른 응답으로 바꾸기' : '설문 응답 올리기') + '</h2>' +
        '<p class="sec-sub">구글 설문 응답 파일을 올리거나, 응답 스프레드시트 주소를 넣어 주세요.</p>' +
      '</div>' +
      (cv.file ? '<span class="chip acc">올린 응답: ' + esc(cv.file.name) + ' (' + esc(formatKoreanTime(cv.file.at)) + ')</span>' : '') +
      '</div>' +
      replaceNotice +
      '<div class="upload-two">' +
        '<div class="upload-box" id="s3Drop">' +
          '<strong>응답 파일(.xlsx · .csv)</strong>' +
          '<span class="sec-sub">여기에 끌어다 놓거나 골라 주세요. .xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.</span>' +
          '<input type="file" id="s3File" accept=".xlsx,.csv" class="hide">' +
          '<button type="button" class="btn sm soft" id="s3FileBtn">컴퓨터에서 파일 고르기</button>' +
        '</div>' +
        '<div class="upload-box sheet">' +
          '<strong>응답 스프레드시트 주소</strong>' +
          sheetBox +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function bindUploadSection(host) {
    var cv = state.classView;
    bindGoogleSetup(host, 's3');

    async function afterUpload(res, label) {
      state.pendingReplace = null;
      state.studentCache = {};
      try {
        var clsRes = await api.getClasses();
        state.classes = (clsRes && clsRes.classes) || state.classes;
      } catch (_) {}
      showToast(label + ' 응답을 불러왔습니다.');
      renderCurrentScreen();
    }
    var askReplace = function (pend) {
      return function (err) {
        if (err && err.status === 409 && err.code === 'already-uploaded') {
          state.pendingReplace = pend;
          return true;
        }
        return false;
      };
    };

    async function sendFile(file, replace) {
      if (!file) return;
      var res = await runAction('응답 파일을 올리고 이름을 가리는 중...', function () {
        return api.uploadResponses(cv.id, file, replace);
      }, askReplace({ kind: 'file', file: file }));
      if (res) afterUpload(res, '「' + file.name + '」');
    }

    async function sendSheet(url, replace) {
      url = (url || '').trim();
      if (!url) { showToast('응답 스프레드시트 주소를 넣어 주세요.'); return; }
      state.sheetUrl = url;
      // 이미 올린 반이면 구글 권한 창을 열기 전에 먼저 확인 창을 띄움
      if (cv.summary && cv.summary.students && cv.summary.students.length > 0 && !replace) {
        state.pendingReplace = { kind: 'sheet', url: url };
        renderCurrentScreen();
        return;
      }
      // 권한 창은 누른 그 순간에 열어야 막히지 않음
      var tokenWait = googleToken(state.google.scopes && state.google.scopes.sheet);
      var res = await runAction('구글 권한 허용을 기다리는 중... 허용하면 시트를 읽습니다.', async function () {
        var token = await tokenWait;
        var out = await api.uploadSheet(cv.id, url, token, replace);
        token = '';
        return out;
      }, askReplace({ kind: 'sheet', url: url }));
      if (res) afterUpload(res, '응답 시트의');
    }

    var yes = $('#s3ConfirmReplace', host);
    if (yes) yes.addEventListener('click', function () {
      var p = state.pendingReplace;
      if (!p) return;
      if (p.kind === 'file') sendFile(p.file, true);
      else sendSheet(p.url, true);
    });
    var no = $('#s3CancelReplace', host);
    if (no) no.addEventListener('click', function () {
      state.pendingReplace = null;
      renderCurrentScreen();
    });

    var fi = $('#s3File', host);
    $('#s3FileBtn', host).addEventListener('click', function () { fi.click(); });
    fi.addEventListener('change', function () {
      if (fi.files && fi.files[0]) sendFile(fi.files[0], false);
    });
    var dz = $('#s3Drop', host);
    dz.addEventListener('dragover', function (e) { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', function () { dz.classList.remove('drag'); });
    dz.addEventListener('drop', function (e) {
      e.preventDefault(); dz.classList.remove('drag');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) sendFile(f, false);
    });
    var sheetInp = $('#s3SheetUrl', host);
    if (sheetInp) sheetInp.addEventListener('input', function () { state.sheetUrl = sheetInp.value; });
    var sheetBtn = $('#s3SheetBtn', host);
    if (sheetBtn) sheetBtn.addEventListener('click', function () { sendSheet(sheetInp.value, false); });
  }

  /* ── 3단계: 응답 올리기(이름 가림 결과 보기) ── */
  function renderStep3(host) {
    if (!state.classView) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '열린 반 작업이 없습니다',
        '먼저 1단계에서 학년·반을 정해 주세요.',
        '<button type="button" class="btn sm primary" data-step="1">1단계로 가기</button>'
      );
      return;
    }
    var cv = state.classView;
    var stuList = getStudentsSummary();
    if (!stuList.length) {
      host.innerHTML = renderActionFeedbackBanner() + renderUploadSection(cv, false);
      bindUploadSection(host);
      return;
    }

    var aiLabel = (state.aiStatus && state.aiStatus.chosenLabel) || '설정한 AI 도구';

    var uploadNoticeHtml = (cv.upload && cv.upload.notices && cv.upload.notices.length)
      ? '<div class="notice-box info" style="margin-bottom:12px;"><div><strong>방금 올린 응답 안내 (' + cv.upload.students + '명 중 ' + cv.upload.answered + '명 응답)</strong><br>' +
          cv.upload.notices.map(function (n) { return esc(n); }).join('<br>') + '</div></div>'
      : '';

    var maskSampleHtml = (!cv.maskSample || !cv.maskSample.length)
      ? '<div class="empty-notice"><strong style="font-size:14px;">가린 이름이 없습니다.</strong><span class="sec-sub">응답에 우리 반 학생 이름이나 학번이 없었습니다.</span></div>'
      : cv.maskSample.map(function (ms) {
          return '<div class="mask-pair">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:14px;">' + esc(ms.label) + '</strong><span class="chip acc">자동으로 가림</span></div>' +
            '<div class="mask-diff">' +
              '<div class="mask-col"><div class="chip" style="margin-bottom:4px;">학생이 쓴 글</div><div>' + esc(ms.before) + '</div></div>' +
              '<div class="mask-col"><div class="chip acc" style="margin-bottom:4px;">AI로 보내는 글</div><div>' + esc(ms.after) + '</div></div>' +
            '</div>' +
          '</div>';
        }).join('');

    // 명단에 없는 성+이름 꼴은 참고로만 보임. 정하지 않아도 다음 단계로 갈 수 있음
    var namesList = cv.names || [];
    var suspectHtml = !namesList.length
      ? '<div class="empty-notice"><strong style="font-size:14px;">따로 볼 이름이 없습니다.</strong></div>'
      : namesList.map(function (x, i) {
          var res = x.decision;
          var bodyTxt = res === 'mask' ? x.after : x.before;
          return '<div class="suspect-card' + (res ? ' resolved' : '') + '">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<strong style="font-size:14px;">' + esc(x.label) + '</strong>' +
              (res === 'mask' ? '<span class="chip acc">「' + esc(x.replacement) + '」로 가림</span>'
                : (res === 'not-name' ? '<span class="chip">그대로 둠</span>'
                  : '<span class="chip">「' + esc(x.text) + '」</span>')) +
            '</div>' +
            '<div style="font-size:14px;color:var(--ink-2);">' + esc(bodyTxt) + '</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
              '<button type="button" class="btn xs ' + (res === 'mask' ? 'primary' : '') + '" data-sus="' + i + ':mask">가리기 (→ ' + esc(x.replacement) + ')</button>' +
              '<button type="button" class="btn xs ' + (res === 'not-name' ? 'soft' : '') + '" data-sus="' + i + ':not-name">그대로 두기</button>' +
            '</div>' +
          '</div>';
        }).join('');

    host.innerHTML =
      renderActionFeedbackBanner() +
      renderUploadSection(cv, true) +
      uploadNoticeHtml +
      '<div class="s3-grid">' +
        '<section class="card">' +
          '<div class="sec-head">' +
            '<div><h2 class="sec-title">이름·학번 가림</h2>' +
            '<p class="sec-sub">응답 파일의 이름 칸에 있는 우리 반 이름은 AI로 보내기 전에 「친구」로 바꿉니다. 「민준이가」처럼 이름만 쓰거나 뒤에 말이 붙어도 바꿉니다. 학번·전화번호·메일 주소도 지웁니다.</p></div>' +
            '<span class="chip acc">' + (cv.file ? esc(cv.file.name) + ' · ' : '') + stuList.length + '명 불러옴</span>' +
          '</div>' +
          '<div class="notice-box warn" style="margin-bottom:12px;">' +
            '<div>가린 글만 선생님이 고른 AI(<strong>' + esc(aiLabel) + '</strong>)로 보냅니다. 병·가정 사정·상담처럼 개인 사정이 적힌 답은 보내지 않습니다.</div>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:10px;">' + maskSampleHtml + '</div>' +
        '</section>' +
        '<aside class="side-stack">' +
          '<section class="card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">' +
              '<h2 class="sec-title">명단에 없는 이름 (참고)</h2>' +
              (namesList.length ? '<span class="chip">' + namesList.length + '건</span>' : '') +
            '</div>' +
            '<p class="sec-sub" style="margin-bottom:10px;">우리 반 명단에는 없지만 성과 이름처럼 보이는 말입니다. 다른 사람 이름이면 「가리기」를 누르세요. 그대로 두어도 다음으로 갈 수 있습니다.</p>' +
            '<div style="display:flex;flex-direction:column;gap:9px;">' + suspectHtml + '</div>' +
            '<div style="display:flex;justify-content:flex-end;margin-top:12px;">' +
              '<button type="button" class="btn sm primary" id="s3NextBtn" data-step="4">다음: ' + esc(STEPS[3].title) + ' →</button>' +
            '</div>' +
          '</section>' +
        '</aside>' +
      '</div>';

    bindUploadSection(host);

    $$('[data-sus]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        var p = b.dataset.sus.split(':');
        var item = namesList[Number(p[0])];
        var action = p[1];
        if (!item) return;
        await runAction('저장하는 중...', async function () {
          var reply = await api.decideName(cv.id, item.studentId, { itemId: item.itemId, text: item.text, action: action });
          applyStudentReply(reply);
          return api.getClass(cv.id);
        });
      });
    });
  }

  /* ── 4단계: 생활역량 순서 끌어 옮기기 ── */
  function renderStep4(host) {
    if (!state.classView) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '열린 반 작업이 없습니다',
        '먼저 1단계에서 반을 정해 주세요.',
        '<button type="button" class="btn sm primary" data-step="1">1단계로 가기</button>'
      );
      return;
    }
    var cv = state.classView;
    var ranks = cv.ranks || [];
    if (!ranks.length) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel('생활역량 목록이 비어 있습니다', '서버에서 생활역량 목록을 받아오지 못했습니다.');
      return;
    }

    var cutoff = typeof cv.cutoff === 'number' ? cv.cutoff : 20;
    var listHtml = '';
    ranks.forEach(function (item, idx) {
      if (idx === cutoff) {
        listHtml += '<div class="cutoff-line" data-cutoff-line="1"><span class="cutoff-badge">이 선 아래는 일반 역량 · 근거가 있으면 초안에 사용</span></div>';
      }
      var unused = idx >= cutoff;
      listHtml +=
        '<div class="rank-item' + (unused ? ' unused' : ' used') + '" data-rank-idx="' + idx + '" tabindex="0">' +
          '<span class="drag-handle" data-drag-handle="1" title="끌어서 순서 바꾸기" aria-hidden="true">' +
            '<svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><circle cx="5.5" cy="4" r="1.2"/><circle cx="10.5" cy="4" r="1.2"/><circle cx="5.5" cy="8" r="1.2"/><circle cx="10.5" cy="8" r="1.2"/><circle cx="5.5" cy="12" r="1.2"/><circle cx="10.5" cy="12" r="1.2"/></svg>' +
          '</span>' +
          '<span class="rank-no">' + (unused ? '일반' : String(idx + 1)) + '</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<strong class="rank-name">' + (unused ? '' : '<span class="pick-mark" aria-hidden="true">✓</span>') + esc(item.name) + '</strong>' +
            '<span class="dim rank-hint">' + esc(item.hint) + '</span>' +
          '</div>' +
          '<span class="chip acc">응답 ' + item.count + '명</span>' +
          '<div style="display:flex;gap:4px;">' +
            '<button type="button" class="btn xs" data-r-top="' + idx + '"' + (idx === 0 ? ' disabled' : '') + '>맨 위로</button>' +
            '<button type="button" class="btn xs" data-r-mv="' + idx + ':-1"' + (idx === 0 ? ' disabled' : '') + ' aria-label="위로">▲</button>' +
            '<button type="button" class="btn xs" data-r-mv="' + idx + ':1"' + (idx === ranks.length - 1 ? ' disabled' : '') + ' aria-label="아래로">▼</button>' +
            '<button type="button" class="btn xs" data-r-toggle="' + idx + '">' + (unused ? '우선으로' : '일반으로') + '</button>' +
          '</div>' +
        '</div>';
    });
    if (cutoff >= ranks.length) {
      listHtml += '<div class="cutoff-line" data-cutoff-line="1"><span class="cutoff-badge">이 선 아래는 일반 역량 · 근거가 있으면 초안에 사용</span></div>';
    }

    host.innerHTML =
      renderActionFeedbackBanner() +
      '<div class="s4-wrap">' +
        '<section class="card">' +
          '<div class="sec-head">' +
            '<div><h2 class="sec-title">생활역량 ' + ranks.length + '개 우선순위 정하기</h2>' +
            '<p class="sec-sub">점 여섯 개 손잡이를 잡아 끌거나 ▲/▼, 맨 위로 단추로 옮기세요.</p></div>' +
            '<button type="button" class="btn sm" id="s4ResetBtn">응답 많은 순으로 되돌리기</button>' +
          '</div>' +
          '<div class="rank-list" id="rankList">' + listHtml + '</div>' +
        '</section>' +
        '<aside class="side-stack" style="position:sticky;top:54px;">' +
          '<section class="card">' +
            '<h3 class="sec-title" style="margin-bottom:8px;">어디에 쓰이나요?</h3>' +
            '<p style="font-size:13px;color:var(--ink-2);line-height:1.55;">학생이 실제로 한 일에서 역량을 최대 3개 고릅니다. 고른 역량 중 선 위에 있는 것은 정하신 순서대로 먼저 쓰고, 선 아래 역량도 근거가 있으면 씁니다.</p>' +
            '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:12px;">' +
              ranks.slice(0, 5).map(function (r, i) { return '<span class="chip acc">' + (i + 1) + '순위 ' + esc(r.name) + '</span>'; }).join('') +
            '</div>' +
          '</section>' +
          '<section class="card soft">' +
            '<div style="font-size:13.5px;font-weight:800;margin-bottom:6px;">현재 기준</div>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">' +
              '<span class="chip acc">우선순위에 둠 ' + cutoff + '개</span>' +
              '<span class="chip">일반 역량 ' + Math.max(0, ranks.length - cutoff) + '개</span>' +
            '</div>' +
            '<button type="button" class="btn sm primary" data-step="5" style="width:100%;">이 순서로 표현 정하기 →</button>' +
          '</section>' +
        '</aside>' +
      '</div>';

    async function saveRanksOrder(nextList, nextCutoff) {
      var order = nextList.map(function (x) { return x.name; });
      await runAction('역량 순서를 저장하는 중...', function () { return api.putRanks(cv.id, order, nextCutoff); });
    }

    function moveRank(from, to) {
      if (to < 0 || to >= ranks.length || from === to) return;
      var copy = ranks.slice();
      var item = copy.splice(from, 1)[0];
      copy.splice(to, 0, item);
      var nextCut = cutoff;
      if (from < nextCut && to >= nextCut) nextCut--;
      else if (from >= nextCut && to < nextCut) nextCut++;
      saveRanksOrder(copy, nextCut);
    }

    $$('[data-r-mv]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.dataset.rMv.split(':').map(Number);
        moveRank(p[0], p[0] + p[1]);
      });
    });
    $$('[data-r-top]', host).forEach(function (b) {
      b.addEventListener('click', function () { moveRank(Number(b.dataset.rTop), 0); });
    });
    $$('[data-r-toggle]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        var idx = Number(b.dataset.rToggle);
        var copy = ranks.slice();
        var item = copy.splice(idx, 1)[0];
        var nextCut = cutoff;
        if (idx < nextCut) {
          nextCut = Math.max(1, nextCut - 1);
          copy.splice(nextCut, 0, item);
        } else {
          copy.splice(nextCut, 0, item);
          nextCut++;
        }
        saveRanksOrder(copy, nextCut);
      });
    });
    $('#s4ResetBtn', host).addEventListener('click', function () {
      runAction('응답 많은 순으로 되돌리는 중...', function () { return api.putRanks(cv.id, null, 20); });
    });

    var listEl = $('#rankList', host);
    listEl.addEventListener('pointerdown', function (e) {
      var handle = e.target.closest('[data-drag-handle]');
      if (!handle) return;
      var row = handle.closest('.rank-item');
      if (!row) return;
      e.preventDefault();
      var startIdx = Number(row.dataset.rankIdx);
      var startY = e.clientY;
      var rowRect = row.getBoundingClientRect();
      var rows = $$('.rank-item', listEl);
      var rects = rows.map(function (r) { return r.getBoundingClientRect(); });
      var cutoffEl = $('[data-cutoff-line]', listEl);
      var cutoffRect = cutoffEl ? cutoffEl.getBoundingClientRect() : null;
      row.classList.add('dragging');
      handle.setPointerCapture(e.pointerId);
      var targetIdx = startIdx;
      var targetUnused = startIdx >= cutoff;

      function onMove(ev) {
        var dy = ev.clientY - startY;
        row.style.transform = 'translateY(' + dy + 'px) scale(1.01)';
        var centerY = rowRect.top + rowRect.height / 2 + dy;
        var newIdx = startIdx;
        for (var i = 0; i < rects.length; i++) if (centerY > rects[i].top + rects[i].height / 2) newIdx = i;
        if (dy < 0) {
          newIdx = startIdx;
          for (var j = rects.length - 1; j >= 0; j--) if (centerY < rects[j].top + rects[j].height / 2) newIdx = j;
        }
        targetIdx = newIdx;
        if (cutoffRect) targetUnused = centerY > (cutoffRect.top + cutoffRect.height / 2);
        rows.forEach(function (r, idx) {
          if (r === row) return;
          var shift = 0;
          if (startIdx < targetIdx && idx > startIdx && idx <= targetIdx) shift = -(rowRect.height + 6);
          else if (startIdx > targetIdx && idx >= targetIdx && idx < startIdx) shift = (rowRect.height + 6);
          r.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        });
      }
      function onUp() {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        row.classList.remove('dragging');
        row.style.transform = '';
        rows.forEach(function (r) { r.style.transform = ''; });
        var copy = ranks.slice();
        var movedItem = copy.splice(startIdx, 1)[0];
        copy.splice(targetIdx, 0, movedItem);
        var nextCut = cutoff;
        if (startIdx < nextCut && targetUnused) {
          nextCut = Math.max(1, nextCut - 1);
          if (targetIdx < nextCut) { copy.splice(targetIdx, 1); copy.splice(nextCut, 0, movedItem); }
        } else if (startIdx >= nextCut && !targetUnused) {
          nextCut = Math.min(copy.length, nextCut + 1);
          if (targetIdx >= nextCut) { copy.splice(targetIdx, 1); copy.splice(nextCut - 1, 0, movedItem); }
        }
        saveRanksOrder(copy, nextCut);
      }
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  /* ── 5단계: 표현 정하기(두 문장 고르기 10문제 + 본보기 확정) ── */
  /** 두 문장 고르기 카드. 고른 쪽은 진한 테두리·배경과 체크 표시, 고르지 않은 쪽은 흐리게 */
  function sentBtnHtml(p, side, picked, diffCls) {
    var opt = p[side];
    var on = picked === side;
    var off = !!picked && !on;
    return '<button type="button" class="sent-btn' + (on ? ' on' : '') + (off ? ' off' : '') + '" data-pick="' + p.id + ':' + side + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<span class="pick-mark" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
      '<div class="sent-text' + diffCls + '">' + highlightDiffHtml(opt.text, opt.diff) + '</div>' +
      '<div class="sent-foot"><span>' + (on ? '고른 문장' : '이 문장 고르기') + '</span></div>' +
    '</button>';
  }

  function renderStep5(host) {
    if (!state.classView) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '열린 반 작업이 없습니다',
        '먼저 1단계에서 반을 정해 주세요.',
        '<button type="button" class="btn sm primary" data-step="1">1단계로 가기</button>'
      );
      return;
    }
    var cv = state.classView;
    var pairs = state.appInfo.tonePairs || [];
    if (!pairs.length) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel('표현 정하기 문항이 없습니다', '서버에서 10개 문항을 불러오지 못했습니다.');
      return;
    }

    var tone = cv.tone || { picks: {}, sample: '', confirmed: false };
    var picks = tone.picks || {};
    var totalPairs = pairs.length;
    var chosenCount = Object.keys(picks).length;
    var aCount = 0;
    Object.keys(picks).forEach(function (k) { if (picks[k] === 'a') aCount++; });
    var bCount = chosenCount - aCount;
    var mixed = chosenCount >= 6 && Math.abs(aCount - bCount) <= 2;
    var toneLeft = (cv.summary && cv.summary.steps && typeof cv.summary.steps.toneLeft === 'number')
      ? cv.summary.steps.toneLeft
      : Math.max(0, totalPairs - chosenCount);
    var allChosen = toneLeft === 0;

    var pairsHtml = pairs.map(function (p) {
      var picked = picks[String(p.id)];
      var diffCls = state.showDiff ? ' sent-diff' : '';
      return '<article class="pair-card' + (picked ? ' decided' : '') + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
          '<span style="font-size:14.5px;font-weight:800;color:var(--primary);">문제 ' + p.id + ' / ' + totalPairs + '</span>' +
          '<span style="font-size:13.5px;color:var(--muted);">다른 점: ' + esc(p.focus) + '</span>' +
        '</div>' +
        '<div class="pair-opts">' +
          sentBtnHtml(p, 'a', picked, diffCls) +
          sentBtnHtml(p, 'b', picked, diffCls) +
        '</div>' +
      '</article>';
    }).join('');

    var ruleSummary = chosenCount === 0
      ? '<div>• ' + totalPairs + '문제를 고르면 선생님이 고른 문장 순서와 표현 기준이 여기에 정리됩니다.</div>'
      : '<div>• ' + (mixed ? '선택이 고르게 섞여 있어 한쪽 흐름으로 억지 고정하지 않습니다.' : (aCount >= bCount ? '역량·태도 판단을 문장 앞쪽에 두고 구체적 근거 행동을 뒤에 잇습니다.' : '구체적 근거 행동을 먼저 두고 뒤에서 태도 판단으로 맺습니다.')) + '</div>' +
        '<div>• 오래 반복한 행동은 「~한 학생으로」, 한 번 있었던 일은 「~하는 모습을 보임」으로 구별합니다.</div>';

    host.innerHTML =
      renderActionFeedbackBanner() +
      '<div class="s5-sticky">' +
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<strong style="font-size:14.5px;">' + (allChosen ? totalPairs + '문제를 모두 골랐습니다' : '고른 문제 ' + chosenCount + ' / ' + totalPairs) + '</strong>' +
          '<span class="chip acc">앞쪽 판단 ' + aCount + ' · 뒤쪽 판단 ' + bCount + '</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<button type="button" class="btn sm" id="s5DiffBtn">' + (state.showDiff ? '다른 부분 표시 켜짐' : '다른 부분 표시 꺼짐') + '</button>' +
          '<button type="button" class="btn sm primary" data-step="6"' + (!allChosen ? ' disabled' : '') + '>항목 고르기로 가기 →</button>' +
        '</div>' +
      '</div>' +
      '<div class="s5-grid">' +
        '<div style="display:flex;flex-direction:column;gap:10px;">' + pairsHtml + '</div>' +
        '<aside class="tone-panel">' +
          '<section class="card">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">' +
              '<h2 class="sec-title">정한 표현과 본보기</h2>' +
              '<span class="chip ' + (tone.confirmed ? 'acc' : 'warn') + '" id="s5ToneStatusChip">' + (chosenCount === 0 ? '아직 고르기 전' : (tone.confirmed ? '표현 확정됨' : '확정 전')) + '</span>' +
            '</div>' +
            '<p class="sec-sub" id="s5ToneDesc" style="margin-bottom:10px;">' +
              (tone.confirmed
                ? '확정한 표현입니다. 바꾸려면 아래 글을 고친 뒤 다시 확정해 주세요.'
                : (allChosen
                  ? '고른 문장으로 만든 본보기 글입니다. 직접 고치거나 AI에게 말로 다듬어 달라고 한 뒤 확정해 주세요.'
                  : (totalPairs + '문제를 다 고르면 본보기 글이 나옵니다. 직접 고치거나 AI에게 말로 다듬어 달라고 한 뒤 확정할 수 있습니다.'))) +
            '</p>' +
            '<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;font-size:12.5px;color:var(--ink-2);">' + ruleSummary + '</div>' +
            '<label class="field-lbl" for="s5ExampleInput">표현 본보기 글 (직접 고칠 수 있습니다)</label>' +
            '<textarea class="ta" id="s5ExampleInput" rows="5" placeholder="' + totalPairs + '문제를 모두 고르면 표현 본보기 글이 나옵니다.">' + esc(tone.sample || '') + '</textarea>' +
            '<label class="field-lbl" for="s5ToneNote" style="margin-top:10px;">말로 다듬기 요청 (선택 · 1분쯤 걸릴 수 있음)</label>' +
            '<input type="text" class="input" id="s5ToneNote" value="' + esc(state.toneNote) + '" placeholder="예: 문장을 조금 더 짧게 끊어 주세요">' +
            '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">' +
              '<button type="button" class="btn sm" id="s5ApplyTone"' + (!String(tone.sample || '').trim() ? ' disabled' : '') + '>요청 반영해 다시 보기</button>' +
              '<button type="button" class="btn sm primary" id="s5ConfirmTone"' + (!allChosen ? ' disabled' : '') + '>' + (tone.confirmed ? '확정됨 · 이 표현으로 쓰기' : '이 표현으로 확정하기') + '</button>' +
            '</div>' +
          '</section>' +
        '</aside>' +
      '</div>';

    $$('[data-pick]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        var p = b.dataset.pick.split(':');
        var nextPicks = Object.assign({}, picks);
        nextPicks[String(p[0])] = p[1];
        await runAction('고른 문장을 저장하는 중...', function () {
          return api.putTone(cv.id, { picks: nextPicks, confirmed: false });
        });
      });
    });
    $('#s5DiffBtn', host).addEventListener('click', function () { state.showDiff = !state.showDiff; renderCurrentScreen(); });
    $('#s5ExampleInput', host).addEventListener('input', function (e) {
      tone.sample = e.target.value;
      if (tone.confirmed) {
        tone.confirmed = false;
        var chip = $('#s5ToneStatusChip', host);
        if (chip) { chip.className = 'chip warn'; chip.textContent = '확정 전'; }
        var desc = $('#s5ToneDesc', host);
        if (desc) desc.textContent = '본보기 글을 고쳤습니다. 다시 「이 표현으로 확정하기」를 눌러 주세요.';
        var cbtn = $('#s5ConfirmTone', host);
        if (cbtn) cbtn.textContent = '이 표현으로 확정하기';
      }
    });
    $('#s5ToneNote', host).addEventListener('input', function (e) { state.toneNote = e.target.value; });
    $('#s5ApplyTone', host).addEventListener('click', async function () {
      var note = $('#s5ToneNote', host).value.trim();
      var sample = $('#s5ExampleInput', host).value.trim();
      state.toneNote = note;
      if (!note) { showToast('다듬을 요청을 먼저 적어 주세요.'); return; }
      var res = await runAction('AI가 요청을 반영해 본보기를 다시 쓰는 중입니다...', function () {
        return api.rewriteTone(cv.id, note, sample);
      });
      if (res && res.sample !== undefined) {
        await runAction('바뀐 본보기를 저장하는 중...', function () {
          return api.putTone(cv.id, { sample: res.sample, confirmed: false });
        });
        showToast('요청을 반영해 아래 본보기 문장을 바꿨습니다.');
      }
    });
    $('#s5ConfirmTone', host).addEventListener('click', async function () {
      var sample = $('#s5ExampleInput', host).value;
      var res = await runAction('표현을 확정하는 중...', function () {
        return api.putTone(cv.id, { sample: sample, confirmed: true });
      });
      if (res) showToast('이 표현으로 확정했습니다.');
    });
  }

  /* ── 6단계: 초안에 쓸 답 고르기 + 관찰 메모(선택) ── */
  function matchesFilter6(st) {
    if (state.filter6 === 'few' && !st.fewAnswers) return false;
    if (state.filter6 === 'memo' && !st.hasMemo) return false;
    var q = state.search6.trim().toLowerCase();
    if (!q) return true;
    return String(st.no || '').toLowerCase().indexOf(q) >= 0 || String(st.name || '').toLowerCase().indexOf(q) >= 0;
  }

  function openStudent6(id) {
    state.activeStudentId6 = id;
    if (state.studentCache[id]) renderCurrentScreen();
    else loadStudent(id, false);
  }

  function renderStep6(host) {
    if (!state.classView) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '열린 반 작업이 없습니다',
        '먼저 1단계에서 반을 정하고 학생 응답을 올려 주세요.',
        '<button type="button" class="btn sm primary" data-step="1">1단계로 가기</button>'
      );
      return;
    }
    var cv = state.classView;
    var sum = cv.summary;
    var stuList = getStudentsSummary();
    if (!stuList.length) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '학생 응답이 없습니다',
        '설문 응답을 올리면 여기에서 학생마다 초안에 쓸 답을 고를 수 있습니다.',
        '<button type="button" class="btn sm primary" data-step="3">응답 올리러 가기</button>'
      );
      return;
    }

    var activeId = getActiveStudentId(6);
    state.activeStudentId6 = activeId;
    var c6 = sum.counts6 || { total: stuList.length, few: 0, memo: 0 };
    var filtered = stuList.filter(matchesFilter6);
    var filters = [
      { id: 'all', label: '전체', cnt: c6.total },
      { id: 'few', label: '근거 부족', cnt: c6.few },
      { id: 'memo', label: '메모 있음', cnt: c6.memo }
    ];

    var railRows = filtered.length ? filtered.map(function (st) {
      var cls = 'stu-row' + (st.fewAnswers ? ' has-block' : '') + (st.id === activeId ? ' active' : '');
      return '<button type="button" class="' + cls + '" data-stu6="' + esc(st.id) + '">' +
        '<span class="stu-id-name"><span class="stu-sid">' + esc(st.no) + '</span><span class="stu-sname">' + esc(st.name) + '</span></span>' +
        '<span class="stu-dots">' + (st.fewAnswers ? '<span class="chip warn">근거 부족</span>' : '<span class="stu-pick-cnt">' + st.picked + '개</span>') + '</span>' +
      '</button>';
    }).join('') : '<div style="padding:18px 8px;text-align:center;color:var(--muted);font-size:13px;">해당 학생 없음</div>';

    var s = state.studentCache[activeId];
    if (!s && state.studentLoadingId !== activeId && !state.studentLoadError) {
      loadStudent(activeId, false);
    }

    var rightColHtml = '';
    if (state.studentLoadingId === activeId && !s) {
      rightColHtml = renderLoadingPanel('학생 내용을 불러오는 중입니다', '잠시만 기다려 주세요.');
    } else if (state.studentLoadError && !s) {
      rightColHtml = renderErrorPanel('학생 내용을 불러오지 못했습니다', state.studentLoadError, 'btnRetryStu6');
    } else if (!s) {
      rightColHtml = renderLoadingPanel('학생 내용을 준비하고 있습니다', '');
    } else {
      var pickable = s.items.filter(function (it) { return !it.blocked; });
      var allOn = pickable.length > 0 && pickable.every(function (it) { return it.selected; });
      var noneOn = !s.items.some(function (it) { return it.selected; });

      var cardsHtml = s.items.length === 0
        ? '<div class="empty-notice"><strong>설문 응답이 비어 있습니다.</strong><p>보신 모습이 있으면 관찰 메모에 적어 주세요. 비워 두면 「근거 부족」으로 표시합니다.</p></div>'
        : '<div class="pick-list">' + s.items.map(function (it) {
            var cls = 'pick-card' + (it.selected ? ' on' : '') + (it.lowEffort ? ' low' : '') + (it.blocked ? ' locked' : '');
            return '<button type="button" class="' + cls + '" data-pick="' + esc(it.id) + '" aria-pressed="' + (it.selected ? 'true' : 'false') + '"' + (it.blocked ? ' disabled' : '') + '>' +
              '<span class="pick-check" aria-hidden="true"></span>' +
              '<span class="pick-text">' + esc(it.text) + '</span>' +
              (it.blocked ? '<span class="pick-tag">보내지 않음</span>' : (it.competency ? '<span class="pick-tag">' + esc(it.competency) + '</span>' : '')) +
            '</button>';
          }).join('') + '</div>';

      var stuIdx = stuList.findIndex(function (x) { return x.id === activeId; });
      var showPrev = cv.settings.hasPrevTerm === 'some' || s.existing.text.trim();

      // 1안: 가운데에 학생 이름·일괄 단추·답 카드, 오른쪽에 메모
      rightColHtml =
        '<div class="workspace-split">' +
          '<section class="items-card">' +
            '<div class="pick-head">' +
              '<h2 class="sh-num">' + esc(s.no + ' ' + s.name) + '</h2>' +
              (s.fewAnswers ? '<span class="chip warn">근거 부족</span>' : '') +
              '<span class="pick-head-gap"></span>' +
              '<button type="button" class="btn sm" id="pickAll6"' + (allOn || !pickable.length ? ' disabled' : '') + '>일괄 선택</button>' +
              '<button type="button" class="btn sm" id="pickNone6"' + (noneOn ? ' disabled' : '') + '>일괄 선택 해제</button>' +
            '</div>' +
            '<p class="sec-sub pick-hint">누르면 고르고, 다시 누르면 뺍니다.</p>' +
            (s.problem ? '<div class="flag-reason block">' + esc(s.problem) + '</div>' : '') +
            cardsHtml +
          '</section>' +
          '<aside class="memo-card">' +
            '<h3 class="sec-title">관찰 메모 <span class="dim" style="font-weight:600;">(선택)</span></h3>' +
            '<textarea class="ta" id="memo6" rows="3" placeholder="직접 보신 일이 있으면 적어 주세요.">' + esc(s.memo.text) + '</textarea>' +
            (s.memo.messages || []).filter(function (m) { return m.level === 'block'; }).map(function (m) {
              return '<div class="flag-reason block">' + esc(m.text) + '</div>';
            }).join('') +
            (showPrev
              ? '<div class="byte-panel' + (s.existing.problem ? ' over' : '') + '">' +
                  '<div class="byte-top"><strong>이미 적은 다른 학기 글</strong><span class="chip ' + (s.existing.problem ? 'danger' : 'acc') + '">남은 분량 약 ' + s.existing.remainChars + '자</span></div>' +
                  '<textarea class="ta" id="prev6" rows="2" placeholder="있으면 붙여 넣으세요.">' + esc(s.existing.text) + '</textarea>' +
                  (s.existing.problem ? '<div class="flag-reason block">' + esc(s.existing.problem) + '</div>' : '') +
                '</div>'
              : '') +
            '<div class="bottom-nav-row">' +
              '<button type="button" class="btn sm" id="prevStu6"' + (stuIdx <= 0 ? ' disabled' : '') + '>← 이전 학생</button>' +
              '<button type="button" class="btn sm" id="nextStu6"' + (stuIdx < 0 || stuIdx >= stuList.length - 1 ? ' disabled' : '') + '>다음 학생 →</button>' +
            '</div>' +
          '</aside>' +
        '</div>';
    }

    host.innerHTML =
      renderActionFeedbackBanner() +
      '<div class="work-toolbar">' +
        '<div class="wt-left">' +
          '<div class="filter-pills">' + filters.map(function (f) {
            return '<button type="button" class="fpill' + (state.filter6 === f.id ? ' on' : '') + '" data-f6="' + f.id + '">' + esc(f.label) + '<span class="fpill-cnt">' + f.cnt + '</span></button>';
          }).join('') + '</div>' +
        '</div>' +
        '<div class="wt-right">' +
          '<input type="search" class="input search-box" id="stuSearch6" value="' + esc(state.search6) + '" placeholder="학번·이름 찾기">' +
        '</div>' +
      '</div>' +
      '<div class="layout-1">' +
        '<aside class="roster-rail">' +
          '<div class="rail-head"><span class="rail-title">' + filtered.length + '명</span></div>' +
          '<div class="rail-list">' + railRows + '</div>' +
        '</aside>' +
        '<div class="detail-col">' + rightColHtml + '</div>' +
      '</div>';

    $$('[data-f6]', host).forEach(function (b) { b.addEventListener('click', function () { state.filter6 = b.dataset.f6; renderCurrentScreen(); }); });
    var se = $('#stuSearch6', host);
    se.addEventListener('input', function () {
      state.search6 = se.value;
      var pos = se.selectionStart;
      renderCurrentScreen();
      var n = $('#stuSearch6', $('#screenHost'));
      if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    });
    $$('[data-stu6]', host).forEach(function (b) {
      b.addEventListener('click', function () { openStudent6(b.dataset.stu6); });
    });
    var retryBtn = $('#btnRetryStu6', host);
    if (retryBtn) retryBtn.addEventListener('click', function () { loadStudent(activeId, false); });

    if (!s) return;

    function saveSelected(ids, label) {
      runAction(label, function () { return api.patchStudent(cv.id, s.id, { selected: ids }); });
    }
    $$('[data-pick]', host).forEach(function (card) {
      card.addEventListener('click', function () {
        var id = card.dataset.pick;
        var ids = s.items.filter(function (it) {
          return it.id === id ? !it.selected : it.selected;
        }).map(function (it) { return it.id; });
        saveSelected(ids, '고른 답을 저장하는 중...');
      });
    });
    $('#pickAll6', host).addEventListener('click', function () {
      saveSelected(s.items.filter(function (it) { return !it.blocked; }).map(function (it) { return it.id; }), '모두 고르는 중...');
    });
    $('#pickNone6', host).addEventListener('click', function () {
      saveSelected([], '고른 답을 모두 빼는 중...');
    });

    var memoEl = $('#memo6', host);
    memoEl.addEventListener('input', function (e) { s.memo.text = e.target.value; });
    memoEl.addEventListener('change', function () {
      runAction('관찰 메모를 저장하는 중...', function () { return api.patchStudent(cv.id, s.id, { memo: memoEl.value }); });
    });
    var prevEl = $('#prev6', host);
    if (prevEl) {
      prevEl.addEventListener('input', function (e) { s.existing.text = e.target.value; });
      prevEl.addEventListener('change', function () {
        runAction('다른 학기 글을 반영하는 중...', function () { return api.patchStudent(cv.id, s.id, { existingText: prevEl.value }); });
      });
    }
    $('#prevStu6', host).addEventListener('click', function () {
      var idx = stuList.findIndex(function (st) { return st.id === activeId; });
      if (idx > 0) openStudent6(stuList[idx - 1].id);
    });
    $('#nextStu6', host).addEventListener('click', function () {
      var idx = stuList.findIndex(function (st) { return st.id === activeId; });
      if (idx >= 0 && idx < stuList.length - 1) openStudent6(stuList[idx + 1].id);
    });
  }

  /* ── 7단계: 초안 확인·고치기 → 엑셀용 파일(CSV) 내보내기 ── */
  function matchesFilter7(st) {
    if (state.filter7 === 'checked' && !(st.draft === 'ok' && st.checked)) return false;
    if (state.filter7 === 'unchecked' && !(st.draft === 'ok' && !st.checked)) return false;
    if (state.filter7 === 'issue' && !st.issue) return false;
    if (state.filter7 === 'pending' && st.draft !== 'none') return false;
    var q = state.search7.trim().toLowerCase();
    if (!q) return true;
    return String(st.no || '').toLowerCase().indexOf(q) >= 0 || String(st.name || '').toLowerCase().indexOf(q) >= 0;
  }

  /* 7단계 반 전체 초안 목록(1안). 카드마다 글과 「읽고 확인함」, 「글 고치기」를 누르면 그 학생 화면으로 */
  function renderDraftList7(c7, filtered) {
    var total = c7.total || 0;
    var donePct = total ? Math.round((c7.ok / total) * 100) : 0;
    var notes = [];
    if (c7.writing > 0) notes.push('한 번에 3명씩 쓰는 중');
    if (c7.insufficient > 0) notes.push('근거 부족 ' + c7.insufficient + '명');
    var FAIL = { rejected: '검사 미통과', 'fix-source': '원문 수정 필요', error: '작성 오류' };
    var cards = filtered.map(function (st) {
      var who = '<strong>' + esc(st.no + ' ' + st.name) + '</strong><span class="grow"></span>';
      if (st.draft === 'ok') {
        return '<article class="draft-card">' +
          '<header>' + who +
            '<label class="draft-check' + (st.canCheck || st.checked ? '' : ' off') + '"><input type="checkbox" data-check7="' + esc(st.id) + '"' + (st.checked ? ' checked' : '') + (st.canCheck || st.checked ? '' : ' disabled') + '> 읽고 확인함</label>' +
          '</header>' +
          '<p>' + esc(st.text) + '</p>' +
          (st.problem ? '<div class="flag-reason block">' + esc(st.problem) + '</div>' : '') +
          '<footer><span class="num' + (st.chars > (c7.charLimit || 300) ? ' over' : '') + '">' + st.chars + ' / ' + (c7.charLimit || 300) + '자</span><button type="button" class="btn sm" data-open7="' + esc(st.id) + '">글 고치기</button></footer>' +
        '</article>';
      }
      if (st.draft === 'writing') {
        return '<article class="draft-card waiting"><header>' + who + '<span class="dim">쓰는 중…</span></header><p>초안을 쓰는 중입니다.</p></article>';
      }
      if (st.draft === 'none') {
        return '<article class="draft-card waiting"><header>' + who + '<span class="chip">아직 없음</span></header><p>아직 초안이 없습니다.</p>' +
          '<footer><span></span><button type="button" class="btn sm" data-make7="' + esc(st.id) + '">이 학생 초안 만들기</button></footer></article>';
      }
      if (st.draft === 'insufficient') {
        return '<article class="draft-card waiting"><header>' + who + '<span class="chip warn">근거 부족</span></header>' +
          '<p>쓸 만한 답이 거의 없어 초안을 쓰지 않았습니다. 보신 일을 메모로 적으면 그 메모로 만듭니다.</p>' +
          '<footer><span></span><button type="button" class="btn sm" data-open7="' + esc(st.id) + '">메모 적기</button></footer></article>';
      }
      return '<article class="draft-card waiting"><header>' + who + '<span class="chip danger">' + esc(FAIL[st.draft] || '확인 필요') + '</span></header>' +
        '<p>초안을 보이지 않습니다. 이유를 보고 다시 만들 수 있습니다.</p>' +
        '<footer><span></span><button type="button" class="btn sm" data-open7="' + esc(st.id) + '">자세히 보기</button></footer></article>';
    }).join('');
    return '<section class="draft-progress">' +
        '<strong class="num">' + c7.ok + ' / ' + total + '명 완성</strong>' +
        '<div class="draft-progress-bar"><i style="width:' + donePct + '%"></i></div>' +
        '<span class="dim">' + esc(notes.join(' · ')) + '</span>' +
      '</section>' +
      (filtered.length ? '<div class="draft-grid">' + cards + '</div>' : '<div class="empty-notice">해당 학생 없음</div>');
  }

  function bindDraftList7(host, cv) {
    $$('[data-open7]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        state.open7 = true;
        state.activeStudentId7 = b.dataset.open7;
        state.memoDraft7 = null;
        if (state.studentCache[b.dataset.open7]) renderCurrentScreen();
        else loadStudent(b.dataset.open7, false);
        if (window.scrollTo) window.scrollTo({ top: 0 });
      });
    });
    $$('[data-make7]', host).forEach(function (b) {
      b.addEventListener('click', function () {
        runAction('초안을 만들기 시작하는 중...', function () { return api.postDrafts(cv.id, [b.dataset.make7]); });
      });
    });
    $$('[data-check7]', host).forEach(function (chk) {
      chk.addEventListener('change', function () {
        var st = getStudentsSummary().find(function (x) { return x.id === chk.dataset.check7; });
        if (!st) return;
        var text = chk.checked ? st.text : null;
        runAction('확인 상태를 저장하는 중...', function () { return api.checkDraft(cv.id, st.id, text); });
      });
    });
  }

  function renderStep7(host) {
    if (!state.classView) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '열린 반 작업이 없습니다',
        '먼저 1단계에서 반을 정하고 학생 응답을 올려 주세요.',
        '<button type="button" class="btn sm primary" data-step="1">1단계로 가기</button>'
      );
      return;
    }
    var cv = state.classView;
    var sum = cv.summary;
    var stuList = getStudentsSummary();
    if (!stuList.length) {
      host.innerHTML = renderActionFeedbackBanner() + renderEmptyPanel(
        '초안을 확인할 학생이 없습니다',
        '설문 응답을 올리면 학생 초안이 여기에 나타납니다.',
        '<button type="button" class="btn sm primary" data-step="3">응답 올리러 가기</button>'
      );
      return;
    }

    var activeId = getActiveStudentId(7);
    state.activeStudentId7 = activeId;
    var c7 = sum.counts7 || { total: stuList.length, ok: 0, checked: 0, issue: 0, unchecked: 0, pending: stuList.length, writing: 0 };
    var pct = c7.ok ? Math.round((c7.checked / c7.ok) * 100) : 0;
    var filtered = stuList.filter(matchesFilter7);

    var filters = [
      { id: 'all', label: '전체', cnt: c7.total },
      { id: 'issue', label: '겹침·근거부족·미통과', cnt: c7.issue },
      { id: 'unchecked', label: '읽고 확인 전', cnt: c7.unchecked },
      { id: 'checked', label: '읽고 확인함', cnt: c7.checked },
      { id: 'pending', label: '아직 없음', cnt: c7.pending }
    ];

    var railRows = filtered.length ? filtered.map(function (st) {
      var dotCls = 'wait';
      if (st.draft === 'ok' && st.checked && st.exportable) dotCls = 'ok';
      else if (st.issue || st.draft === 'rejected' || st.draft === 'insufficient' || st.draft === 'fix-source' || st.draft === 'error') dotCls = 'blk';
      var cls = 'stu-row' + (st.checked ? ' is-confirmed' : '') + (dotCls === 'blk' ? ' has-block' : '') + (st.id === activeId ? ' active' : '');
      return '<button type="button" class="' + cls + '" data-stu7="' + esc(st.id) + '">' +
        '<span class="stu-id-name"><span class="stu-sid">' + esc(st.no) + '</span><span class="stu-sname">' + esc(st.name) + '</span></span>' +
        '<span class="stu-dots"><i class="dot-ico ' + dotCls + '"></i></span>' +
      '</button>';
    }).join('') : '<div style="padding:18px 8px;text-align:center;color:var(--muted);font-size:12px;">해당 학생 없음</div>';

    var s = state.open7 ? state.studentCache[activeId] : null;
    if (state.open7 && !s && state.studentLoadingId !== activeId && !state.studentLoadError) {
      loadStudent(activeId, false);
    }

    var rightColHtml = '';
    if (!state.open7) {
      rightColHtml = '';
    } else if (state.studentLoadingId === activeId && !s) {
      rightColHtml = renderLoadingPanel('학생 초안을 불러오는 중입니다', '잠시만 기다려 주세요.');
    } else if (state.studentLoadError && !s) {
      rightColHtml = renderErrorPanel('학생 초안을 불러오지 못했습니다', state.studentLoadError, 'btnRetryStu7');
    } else if (!s) {
      rightColHtml = renderLoadingPanel('학생 초안을 준비하고 있습니다', '');
    } else {
      var d = s.draft || { status: 'none', message: '', questions: [], fixItems: [], text: '', sentences: [], unused: [], problems: [], overlaps: [] };
      var detailBodyHtml = '';

      if (d.status === 'writing') {
        detailBodyHtml =
          '<section class="special-state-card writing">' +
            '<div style="display:flex;align-items:center;gap:10px;"><div class="spinner" aria-hidden="true"></div><h3 class="sec-title">초안을 쓰는 중입니다</h3></div>' +
            '<p style="font-size:13.5px;color:var(--ink-2);">' + esc(d.message || '한 학생에 1~4분쯤 걸릴 수 있습니다. 다 써지면 자동으로 바뀝니다.') + '</p>' +
          '</section>';
      } else if (d.status === 'insufficient') {
        detailBodyHtml =
          '<section class="special-state-card insufficient">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<h3 class="sec-title" style="color:#7D4E09;">근거가 모자라 초안을 쓰지 않았습니다</h3>' +
              '<span class="chip warn">근거 부족</span>' +
            '</div>' +
            (d.message ? '<p style="font-size:14px;color:var(--ink-2);">' + esc(d.message) + '</p>' : '') +
            '<div class="card" style="padding:14px 16px;">' +
              ((d.questions && d.questions.length) ? '<ol class="question-list">' + d.questions.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ol>' : '') +
              '<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">' +
                '<label class="field-lbl" for="s7AddMemo">보신 일을 적으면 그 메모로 초안을 만듭니다</label>' +
                '<textarea class="ta" id="s7AddMemo" rows="3" placeholder="예: 2학기 동안 아침마다 교실 창문을 열었음.">' + esc((state.memoDraft7 && state.memoDraft7.studentId === s.id) ? state.memoDraft7.draftMemo : s.memo.text) + '</textarea>' +
                (s.memo.messages || []).filter(function (m) { return m.level === 'block'; }).map(function (m) {
                  return '<div class="flag-reason block" style="margin-top:6px;">' + esc(m.text) + '</div>';
                }).join('') +
                '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">' +
                  '<button type="button" class="btn sm" id="s7GoStep6">6단계에서 답 고르기</button>' +
                  '<button type="button" class="btn sm primary" id="s7MakeFromMemo">메모로 초안 만들기</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</section>';
      } else if (d.status === 'rejected') {
        detailBodyHtml =
          '<section class="special-state-card failed">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<h3 class="sec-title" style="color:var(--danger);">검사를 통과하지 못해 초안을 보이지 않습니다</h3>' +
              '<span class="chip danger">검사 미통과 · 글 숨김</span>' +
            '</div>' +
            (d.message ? '<p style="font-size:13.5px;color:var(--ink);">' + esc(d.message) + '</p>' : '') +
            ((d.questions && d.questions.length) ? '<ol class="question-list">' + d.questions.map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ol>' : '') +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="btn sm primary" id="s7GoStep6">6단계에서 장면·메모 고치기 →</button>' +
              '<button type="button" class="btn sm" id="s7RetryOneDraft">다시 만들기</button>' +
            '</div>' +
          '</section>';
      } else if (d.status === 'fix-source') {
        detailBodyHtml =
          '<section class="special-state-card failed">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<h3 class="sec-title" style="color:var(--danger);">고른 칸에 쓸 수 없는 말이 남아 있습니다</h3>' +
              '<span class="chip danger">원문 수정 필요</span>' +
            '</div>' +
            (d.message ? '<p style="font-size:13.5px;color:var(--ink);">' + esc(d.message) + '</p>' : '') +
            '<ul class="question-list">' + (d.fixItems || []).map(function (fi) {
              return '<li><strong>' + esc(fi.label) + '</strong>: ' + esc(fi.reason) + '</li>';
            }).join('') + '</ul>' +
            '<div><button type="button" class="btn sm primary" id="s7GoStep6">6단계에서 고치기 →</button></div>' +
          '</section>';
      } else if (d.status === 'error') {
        detailBodyHtml =
          '<section class="special-state-card failed">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<h3 class="sec-title" style="color:var(--danger);">초안을 완성하지 못했습니다</h3>' +
              '<span class="chip danger">연결·작성 오류</span>' +
            '</div>' +
            '<p style="font-size:13.5px;color:var(--ink);">' + esc(d.message || 'AI 연결이 끊겼거나 응답을 받지 못했습니다.') + '</p>' +
            '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
              '<button type="button" class="btn sm primary" id="s7RetryOneDraft">다시 만들기</button>' +
              '<button type="button" class="btn sm" id="s7GoStep6">6단계에서 다시 보기</button>' +
            '</div>' +
          '</section>';
      } else if (d.status === 'none') {
        detailBodyHtml =
          '<section class="card soft">' +
            '<h3 class="sec-title">아직 초안이 없습니다</h3>' +
            '<p class="sec-sub" style="margin:6px 0 12px;">' + esc(d.message || '') + '</p>' +
            '<button type="button" class="btn sm primary" id="s7RetryOneDraft">이 학생 초안 만들기</button>' +
          '</section>';
      } else {
        // status === 'ok'
        var overlapHtml = (d.overlaps || []).map(function (ov, oi) {
          return '<div class="notice-box warn">' +
            '<div style="flex:1;"><strong>같은 반에서 판단 문구가 겹칩니다</strong><br>' +
              esc(ov.otherNo + ' ' + ov.otherName) + ' 학생의 글과 <strong>「' + esc(ov.phrase) + '」</strong> 문구가 같습니다.' +
            '</div>' +
            (ov.canReplace
              ? '<button type="button" class="btn sm primary" data-fix-ov="' + oi + '">다른 표현으로 바꾸기</button>'
              : '<span class="chip warn">직접 표현을 고쳐 주세요</span>') +
          '</div>';
        }).join('');

        var seenProb = {};
        var dedupedProblems = [];
        (d.problems || []).forEach(function (pr, pi) {
          var sig = (pr.level || '') + '|' + String(pr.text || '').trim();
          if (seenProb[sig] !== undefined) {
            var eIdx = seenProb[sig];
            if (!dedupedProblems[eIdx].pr.key && pr.key) {
              dedupedProblems[eIdx] = { pr: pr, pi: pi };
            }
            return;
          }
          seenProb[sig] = dedupedProblems.length;
          dedupedProblems.push({ pr: pr, pi: pi });
        });
        var problemsHtml = dedupedProblems.map(function (entry) {
          var pr = entry.pr;
          var pi = entry.pi;
          return '<div class="flag-reason' + (pr.level === 'block' && !pr.dismissed ? ' block' : '') + '" style="justify-content:space-between;width:100%;">' +
            '<span>' + (pr.dismissed ? '[해제됨] ' : '') + esc(pr.text) + '</span>' +
            (pr.key ? '<button type="button" class="btn xs" data-dismiss-prob="' + pi + '">' + (pr.dismissed ? '다시 켜기' : '잘못 걸림') + '</button>' : '') +
          '</div>';
        }).join('');

        var sentCardsHtml = (d.sentences || []).map(function (sent, idx) {
          return '<div class="sent-map-card"' + (d.edited ? ' style="opacity:0.65;"' : '') + '>' +
            '<div class="sent-map-head">' +
              '<span class="chip">문장 ' + (idx + 1) + '</span>' +
              '<span class="chip acc">역량: ' + esc(sent.competency) + '</span>' +
              '<span class="chip ' + (sent.strength === 'repeated' ? 'acc' : '') + '">' + (sent.strength === 'repeated' ? '오래·반복 근거' : '한 번·단일 장면') + '</span>' +
            '</div>' +
            '<div style="font-size:13.5px;font-weight:700;color:var(--ink);">' + esc(sent.text) + '</div>' +
            '<div style="font-size:12px;color:var(--primary);font-weight:700;">판단 문구: ' + esc(sent.judgment) + '</div>' +
            (sent.evidence || []).map(function (ev) {
              return '<div class="sent-map-quote"><strong>' + esc(ev.label) + ':</strong> ' + esc(ev.quote) + '</div>';
            }).join('') +
          '</div>';
        }).join('');

        var unusedHtml = (d.unused && d.unused.length)
          ? '<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line);">' +
              '<div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">글에 들지 않은 근거</div>' +
              d.unused.map(function (u) {
                return '<div class="sec-sub">• <strong>' + esc(u.label) + '</strong>: ' + esc(u.reason) + '</div>';
              }).join('') +
            '</div>'
          : '';

        detailBodyHtml =
          overlapHtml +
          '<div class="s7-split">' +
            '<section class="draft-editor-card">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
                '<div><h3 class="sec-title">선생님 확인 및 직접 고치기</h3><span class="sec-sub">글을 고치면 「읽고 확인함」 표시가 풀리니 다시 확인해 주세요.</span></div>' +
                '<div style="display:flex;gap:6px;align-items:center;">' +
                  '<span class="chip ' + (d.overLimit ? 'danger' : 'acc') + ' num">' + d.chars + ' / ' + d.charLimit + '자</span>' +
                  '<span class="chip ' + (d.overLimit ? 'danger' : '') + ' num">학년 합계 ' + d.totalBytes + ' / ' + d.limitBytes + '바이트</span>' +
                '</div>' +
              '</div>' +
              '<textarea class="draft-ta" id="s7DraftTa" rows="6">' + esc(d.text) + '</textarea>' +
              (d.overLimit ? '<div class="flag-reason block">글자 수(' + d.charLimit + '자) 또는 학년 합계(' + d.limitBytes + '바이트)를 넘어 「읽고 확인함」과 내보내기에서 빠집니다. 글자를 줄여 주세요.</div>' : '') +
              (!d.overLimit && d.exportProblem ? '<div class="flag-reason block">' + esc(d.exportProblem) + '</div>' : '') +
              problemsHtml +
              (d.previousText ? '<div class="notice-box info" style="padding:8px 10px;font-size:12px;"><div><strong>다시 만들기 전에 직접 고쳤던 글:</strong><br>' + esc(d.previousText) + '</div></div>' : '') +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
                '<div style="display:flex;gap:6px;">' +
                  '<button type="button" class="btn sm" id="s7RestoreDraft"' + (!d.canRestore ? ' disabled' : '') + '>처음 초안으로 되돌리기</button>' +
                  '<button type="button" class="btn sm" id="s7GoStep6">근거 다시 고르기</button>' +
                '</div>' +
                '<label class="read-check-box' + (d.checked && d.canCheck ? ' checked' : '') + '"' + (!d.canCheck && !d.checked ? ' style="opacity:0.55;cursor:not-allowed;"' : '') + '>' +
                  '<input type="checkbox" id="s7ReadCheck"' + (d.checked ? ' checked' : '') + (!d.canCheck && !d.checked ? ' disabled' : '') + ' style="width:17px;height:17px;accent-color:var(--primary);">' +
                  '<span>' + (!d.canCheck && !d.checked ? '기준·검사 통과 후 확인 가능' : '읽고 확인함 (엑셀용 파일 포함)') + '</span>' +
                '</label>' +
              '</div>' +
            '</section>' +
            '<aside class="card" style="padding:14px 16px;">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
                '<h3 class="sec-title">문장마다 연결된 역량과 근거</h3>' +
                '<span class="chip">' + (d.edited ? '고치기 전 초안 기준' : (d.sentences || []).length + '문장') + '</span>' +
              '</div>' +
              (d.edited ? '<div class="notice-box warn" style="margin-bottom:10px;padding:8px 10px;font-size:12.5px;"><div>선생님이 직접 고친 글은 문장별 근거 연결이 풀립니다. 아래는 처음 초안 기준 근거입니다.</div></div>' : '') +
              '<div class="sent-map-list">' + sentCardsHtml + '</div>' +
              unusedHtml +
            '</aside>' +
          '</div>';
      }

      var stuIdx7 = stuList.findIndex(function (x) { return x.id === activeId; });
      rightColHtml =
        '<section class="student-head-card">' +
          '<div class="sh-top">' +
            '<div class="sh-title-group">' +
              '<h2 class="sh-num">' + esc(s.no + ' ' + s.name) + '</h2>' +
              (d.status === 'ok' ? (!d.exportable ? '<span class="chip danger">내보내기 제외</span>' : (d.checked ? '<span class="chip acc">읽고 확인함</span>' : '<span class="chip warn">읽고 확인 전</span>')) : '') +
              (d.status === 'writing' ? '<span class="chip acc">쓰는 중</span>' : '') +
              (d.status === 'insufficient' ? '<span class="chip warn">근거 부족</span>' : '') +
              (d.status === 'rejected' ? '<span class="chip danger">검사 미통과</span>' : '') +
              (d.status === 'fix-source' ? '<span class="chip danger">원문 수정 필요</span>' : '') +
              (d.status === 'error' ? '<span class="chip danger">작성 오류</span>' : '') +
              (d.status === 'none' ? '<span class="chip">아직 없음</span>' : '') +
            '</div>' +
            '<div class="sh-acts">' +
              '<button type="button" class="btn sm" id="prevStu7"' + (stuIdx7 <= 0 ? ' disabled' : '') + '>← 이전</button>' +
              '<button type="button" class="btn sm" id="nextStu7"' + (stuIdx7 < 0 || stuIdx7 >= stuList.length - 1 ? ' disabled' : '') + '>다음 →</button>' +
            '</div>' +
          '</div>' +
        '</section>' +
        detailBodyHtml;
    }

    host.innerHTML =
      renderActionFeedbackBanner() +
      (state.regenNotice7 ? '<div class="notice-box info" style="margin-bottom:10px;"><div>' + esc(state.regenNotice7) + '</div></div>' : '') +
      '<div class="work-toolbar">' +
        '<div class="wt-left">' +
          (state.open7 ? '<button type="button" class="btn sm" id="back7">← 반 전체 초안</button>' : '') +
          '<div class="prog-box">' +
            '<div style="font-size:12.5px;font-weight:800;white-space:nowrap;">읽고 확인 <span class="num">' + c7.checked + '/' + c7.ok + '</span></div>' +
            '<div class="prog-bar"><i style="width:' + pct + '%"></i></div>' +
          '</div>' +
          '<div class="filter-pills">' + filters.map(function (f) {
            return '<button type="button" class="fpill' + (state.filter7 === f.id ? ' on' : '') + '" data-f7="' + f.id + '">' + esc(f.label) + '<span class="fpill-cnt">' + f.cnt + '</span></button>';
          }).join('') + '</div>' +
        '</div>' +
        '<div class="wt-right">' +
          '<input type="search" class="input search-box" id="stuSearch7" value="' + esc(state.search7) + '" placeholder="학번·이름 찾기">' +
          '<button type="button" class="btn sm" id="btnRetryAllMissing"' + (c7.writing > 0 ? ' disabled' : '') + '>남은 초안 모두 만들기</button>' +
          '<button type="button" class="btn sm primary" id="btnOpenExport">엑셀용 파일(CSV) 내보내기 (' + c7.checked + '명 / 전체 ' + c7.total + '명)</button>' +
        '</div>' +
      '</div>' +
      (state.open7
        ? '<div class="layout-1">' +
            '<aside class="roster-rail">' +
              '<div class="rail-head"><span class="rail-title">' + filtered.length + '명</span><span class="rail-legend"><i class="dot-ico ok"></i>확인<i class="dot-ico wait"></i>전<i class="dot-ico blk"></i>주의</span></div>' +
              '<div class="rail-list">' + railRows + '</div>' +
            '</aside>' +
            '<div class="detail-col">' + rightColHtml + '</div>' +
          '</div>'
        : renderDraftList7(c7, filtered));

    $$('[data-f7]', host).forEach(function (b) { b.addEventListener('click', function () { state.filter7 = b.dataset.f7; renderCurrentScreen(); }); });
    var se7 = $('#stuSearch7', host);
    se7.addEventListener('input', function () {
      state.search7 = se7.value;
      var pos = se7.selectionStart;
      renderCurrentScreen();
      var n = $('#stuSearch7', $('#screenHost'));
      if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    });
    $$('[data-stu7]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        await flushPendingDraftSave();
        state.activeStudentId7 = b.dataset.stu7;
        state.memoDraft7 = null;
        if (state.studentCache[state.activeStudentId7]) renderCurrentScreen();
        else loadStudent(state.activeStudentId7, false);
      });
    });
    $('#btnRetryAllMissing', host).addEventListener('click', function () {
      runAction('남은 학생의 초안을 만들기 시작하는 중...', function () { return api.postDrafts(cv.id); });
    });
    $('#btnOpenExport', host).addEventListener('click', async function () {
      await flushPendingDraftSave();
      openExportModal();
    });
    var retryBtn7 = $('#btnRetryStu7', host);
    if (retryBtn7) retryBtn7.addEventListener('click', function () { loadStudent(activeId, false); });
    var back7 = $('#back7', host);
    if (back7) back7.addEventListener('click', async function () {
      await flushPendingDraftSave();
      state.open7 = false;
      state.memoDraft7 = null;
      renderCurrentScreen();
    });

    if (!state.open7) { bindDraftList7(host, cv); return; }
    if (!s) return;

    $('#prevStu7', host).addEventListener('click', async function () {
      var idx = stuList.findIndex(function (st) { return st.id === activeId; });
      if (idx > 0) {
        await flushPendingDraftSave();
        state.activeStudentId7 = stuList[idx - 1].id;
        state.memoDraft7 = null;
        if (state.studentCache[state.activeStudentId7]) renderCurrentScreen();
        else loadStudent(state.activeStudentId7, false);
      }
    });
    $('#nextStu7', host).addEventListener('click', async function () {
      var idx = stuList.findIndex(function (st) { return st.id === activeId; });
      if (idx >= 0 && idx < stuList.length - 1) {
        await flushPendingDraftSave();
        state.activeStudentId7 = stuList[idx + 1].id;
        state.memoDraft7 = null;
        if (state.studentCache[state.activeStudentId7]) renderCurrentScreen();
        else loadStudent(state.activeStudentId7, false);
      }
    });

    var go6 = $('#s7GoStep6', host);
    if (go6) go6.addEventListener('click', async function () {
      await flushPendingDraftSave();
      state.activeStudentId6 = s.id;
      goStep(6);
    });
    var retryOne = $('#s7RetryOneDraft', host);
    if (retryOne) retryOne.addEventListener('click', function () {
      runAction('초안을 다시 만드는 중...', function () { return api.postDrafts(cv.id, [s.id]); });
    });

    var addMemoEl = $('#s7AddMemo', host);
    if (addMemoEl) {
      addMemoEl.addEventListener('input', function () {
        state.memoDraft7 = { studentId: s.id, prevMemo: s.memo.text, draftMemo: addMemoEl.value };
      });
    }
    var makeMemoBtn = $('#s7MakeFromMemo', host);
    if (makeMemoBtn) makeMemoBtn.addEventListener('click', async function () {
      var memoVal = $('#s7AddMemo', host).value.trim();
      if (!memoVal) { showToast('관찰 메모를 먼저 적어 주세요.'); return; }
      var reply = await runAction('메모를 저장하는 중...', function () {
        return api.patchStudent(cv.id, s.id, { memo: memoVal });
      });
      if (!reply) return;
      state.memoDraft7 = null;
      if (reply.student && reply.student.problem) { showToast(reply.student.problem); return; }
      var r2 = await runAction('메모로 초안을 쓰기 시작합니다...', function () { return api.postDrafts(cv.id, [s.id]); });
      if (r2) showToast('초안을 쓰기 시작했습니다. 다 써지면 이 자리에 나타납니다.');
    });

    var d7 = s.draft;
    $$('[data-fix-ov]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        await flushPendingDraftSave();
        var ov = d7.overlaps[Number(b.dataset.fixOv)];
        if (!ov) return;
        var reply = await runAction('겹치는 문구를 바꾸는 중...', function () {
          return api.resolveOverlap(cv.id, s.id, ov.sentence);
        });
        if (reply) {
          // 짝 학생 알림도 함께 갱신되도록 캐시 초기화
          state.studentCache = {};
          state.studentCache[s.id] = reply.student;
          renderCurrentScreen();
          showToast('겹치는 판단 문구를 바꾸고 짝 학생 알림도 갱신했습니다.');
        }
      });
    });
    $$('[data-dismiss-prob]', host).forEach(function (b) {
      b.addEventListener('click', async function () {
        var idx = Number(b.dataset.dismissProb);
        var oldPr = d7.problems[idx];
        var savedOk = await flushPendingDraftSave();
        if (!savedOk) return;
        var latest = state.studentCache[s.id] || s;
        var latestProblems = (latest.draft && latest.draft.problems) || [];
        var pr = (oldPr && latestProblems.find(function (p) { return p.text === oldPr.text && p.key; })) || latestProblems[idx];
        if (!pr || !pr.key) {
          if (oldPr) showToast('고친 글에 맞게 검사 결과가 바뀌었습니다. 다시 확인해 주세요.');
          return;
        }
        runAction('검사 표시를 바꾸는 중...', function () { return api.dismissProblem(cv.id, s.id, pr.key, !pr.dismissed); });
      });
    });

    var dta = $('#s7DraftTa', host);
    if (dta) {
      dta.addEventListener('input', function () {
        d7.text = dta.value;
        d7.edited = true;
        d7.checked = false;
        pendingDraftSave = { cId: cv.id, sId: s.id, text: dta.value };
        clearDraftDebounce();
        draftSaveTimer = setTimeout(function () {
          flushPendingDraftSave();
        }, 600);
      });
    }

    var restBtn = $('#s7RestoreDraft', host);
    if (restBtn) restBtn.addEventListener('click', async function () {
      pendingDraftSave = null;
      clearDraftDebounce();
      var res = await runAction('처음 초안으로 되돌리는 중...', function () { return api.restoreDraft(cv.id, s.id); });
      if (res) showToast('처음 초안으로 되돌렸습니다.');
    });

    var rchk = $('#s7ReadCheck', host);
    if (rchk) rchk.addEventListener('change', async function () {
      var wantCheck = rchk.checked;
      var savedOk = await flushPendingDraftSave();
      if (!savedOk) { rchk.checked = !wantCheck; return; }
      var latest = state.studentCache[s.id] || s;
      var sendText = wantCheck ? latest.draft.text : null;
      await runAction('확인 상태를 저장하는 중...', function () { return api.checkDraft(cv.id, s.id, sendText); });
    });
  }

  /* ── 내보내기 모달 ── */
  async function openExportModal() {
    var modal = $('#exportModal');
    var sub = $('#exportModalSub');
    var body = $('#exportModalBody');
    var dl = $('#btnDownloadCsv');
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    if (window.scrollTo) window.scrollTo({ top: 0 });

    if (!state.classView) {
      sub.textContent = '열린 반이 없습니다.';
      body.innerHTML = renderEmptyPanel('내보낼 반 작업이 없습니다', '먼저 1단계에서 반을 정해 주세요.');
      dl.disabled = true;
      state.exportFileName = '';
      return;
    }

    sub.textContent = '내보내기 목록을 불러오는 중입니다...';
    body.innerHTML = renderLoadingPanel('내보내기 미리보기를 만드는 중입니다', '반 전체 명단과 확인 상태를 불러옵니다.');
    dl.disabled = true;
    state.exportFileName = '';

    try {
      var pv = await api.getExportPreview(state.classView.id);
      sub.textContent = '반 전체 ' + pv.total + '명 행을 모두 만들며, 읽고 확인한 ' + pv.ready + '명만 글이 들어가고 나머지 ' + (pv.total - pv.ready) + '명은 빈칸으로 남습니다.';
      if (!pv.rows || !pv.rows.length) {
        body.innerHTML = renderEmptyPanel('내보낼 학생 명단이 없습니다', '1단계에서 응답 파일을 먼저 올려 주세요.');
      } else {
        body.innerHTML =
          '<table class="export-preview-table"><thead><tr><th style="width:72px;">학번</th><th style="width:82px;">이름</th><th>행동특성 및 종합의견</th><th style="width:94px;">상태</th></tr></thead><tbody>' +
            pv.rows.map(function (r) {
              var filled = Boolean(r.text);
              return '<tr><td class="num">' + esc(r.no) + '</td><td><strong>' + esc(r.name) + '</strong></td><td>' +
                (filled ? esc(r.text) : '<span class="dim">(빈칸으로 남김)</span>') +
                '</td><td><span class="chip ' + (filled ? 'acc num' : '') + '">' + esc(r.status) + '</span></td></tr>';
            }).join('') +
          '</tbody></table>';
        state.exportFileName = pv.fileName || (state.classView.settings.grade + '학년_' + state.classView.settings.classNo + '반_행동특성_엑셀용(CSV).csv');
        dl.disabled = false;
      }
    } catch (err) {
      sub.textContent = '미리보기를 불러오지 못했습니다.';
      body.innerHTML = renderErrorPanel('내보내기 목록을 불러오지 못했습니다', (err && err.message) || '서버 오류가 발생했습니다.', 'btnRetryExport');
      var rb = $('#btnRetryExport', body);
      if (rb) rb.addEventListener('click', openExportModal);
    }
  }

  function closeExportModal() {
    var modal = $('#exportModal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  /* ── 전체 렌더링 & 전역 이벤트 ── */
  function renderCurrentScreen() {
    var host = $('#screenHost');
    if (!host) return;
    if (state.loading) {
      host.innerHTML = renderLoadingPanel('앱을 준비하고 있습니다', '로컬 서버에서 학급 정보와 진행 상태를 불러오는 중입니다.');
      return;
    }
    if (state.loadError && !state.serverConnected) {
      host.innerHTML = renderErrorPanel('로컬 서버에 연결할 수 없습니다', state.loadError + ' (서버가 켜져 있는지 확인한 뒤 다시 시도해 주세요.)', 'btnRetryBoot');
      return;
    }
    if (state.step === 1) renderStep1(host);
    else if (state.step === 2) renderStep2(host);
    else if (state.step === 3) renderStep3(host);
    else if (state.step === 4) renderStep4(host);
    else if (state.step === 5) renderStep5(host);
    else if (state.step === 6) renderStep6(host);
    else renderStep7(host);
  }

  async function goStep(stepId) {
    await flushPendingDraftSave();
    state.step = Math.max(1, Math.min(7, Number(stepId)));
    state.actionError = '';
    state.previewOpen = false;
    state.open7 = false;
    document.body.classList.remove('preview-on');
    updateChrome();
    renderCurrentScreen();
    if (window.scrollTo) window.scrollTo({ top: 0, behavior: 'smooth' });
    if (state.step === 7) startPendingDrafts();
  }

  /* 7단계에 들어오면 아직 초안이 없는 학생을 모두 만듦(서버가 한 번에 3명씩 씀). 이미 쓴 초안은 서버가 덮지 않음 */
  async function startPendingDrafts() {
    var sum = state.classView && state.classView.summary;
    state.regenNotice7 = '';
    if (!sum || !sum.counts7 || sum.counts7.pending === 0) return;
    if (!(state.aiStatus && state.aiStatus.chosen)) return;
    var hadEdited = sum.counts7.editedPending > 0;
    var cId = state.classView.id;
    var res = await runAction('초안을 한꺼번에 만들기 시작하는 중...', function () { return api.postDrafts(cId, null, true); }, function (err) {
      return !!(err && err.code === 'nothing');
    });
    if (res && res.started) {
      if (hadEdited) {
        state.regenNotice7 = '바뀐 재료로 다시 씁니다. 고친 글은 이전 글로 남습니다.';
        renderCurrentScreen();
        showToast(state.regenNotice7);
      } else {
        showToast(res.started + '명의 초안을 만들기 시작했습니다. 한 번에 3명씩 씁니다.');
      }
    }
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest('#btnRetryBoot')) { bootApp(); return; }
    if (e.target.closest('#btnDismissErr')) { state.actionError = ''; renderCurrentScreen(); return; }
    var sBtn = e.target.closest('[data-step]');
    if (sBtn && !sBtn.disabled) { goStep(sBtn.dataset.step); return; }
  });

  $('#btnSettings').addEventListener('click', openDrawer);
  $('#closeDrawer').addEventListener('click', closeDrawer);
  $('#settingsDrawer').addEventListener('click', function (e) {
    if (e.target === $('#settingsDrawer')) closeDrawer();
  });
  $('#btnRefreshAi').addEventListener('click', async function () {
    try {
      state.aiStatus = await api.getAi(true);
      renderAiDrawer();
      syncAiPolling();
      updateChrome();
      showToast('AI 도구 상태를 다시 확인했습니다.');
    } catch (err) {
      showToast((err && err.message) || 'AI 상태를 확인하지 못했습니다.');
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if ($('#exportModal').classList.contains('open')) closeExportModal();
      if (state.previewOpen) setPreviewOpen(false);
      if ($('#settingsDrawer').classList.contains('open')) closeDrawer();
    }
  });

  $('#closeExportModal').addEventListener('click', closeExportModal);
  $('#btnCancelExport').addEventListener('click', closeExportModal);
  $('#exportModal').addEventListener('click', function (e) {
    if (e.target === $('#exportModal')) closeExportModal();
  });
  $('#btnDownloadCsv').addEventListener('click', async function () {
    if (!state.classView) { showToast('내보낼 반 작업이 없습니다.'); return; }
    var btn = $('#btnDownloadCsv');
    btn.disabled = true;
    try {
      var res = await fetch(api.exportCsvUrl(state.classView.id));
      if (!res.ok) {
        var txt = await res.text();
        var msg = '파일을 내려받지 못했습니다.';
        try {
          var parsed = JSON.parse(txt);
          if (parsed && parsed.error && parsed.error.message) msg = parsed.error.message;
        } catch (_) {
          if (txt) msg = txt;
        }
        throw new Error(msg);
      }
      var blob = await res.blob();
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = state.exportFileName || '행동특성_엑셀용(CSV).csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      closeExportModal();
      showToast('엑셀용 파일(CSV)을 내려받았습니다.');
    } catch (err) {
      showToast((err && err.message) || '파일을 내려받지 못했습니다.');
      btn.disabled = false;
    }
  });

  bootApp();
})();
