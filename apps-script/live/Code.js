/**
 * 비북스 b.moim Web App (모임 · 행사 · 대관 · 점주현황)
 *
 * 스프레드시트: 186sx_pR2M2chevM3HJtCNWnK0LJLrQGGCKj6YEjbYWM
 *
 * 배포 방법
 * 1. 스프레드시트 → 확장 프로그램 → Apps Script
 * 2. Code.gs 내용을 이 파일 전체로 교체
 * 3. 배포 → 새 배포 → 웹 앱 → 액세스: 모든 사용자
 * 4. 배포 URL이 july.html / june.html / host.html 의 API 와 같으면 HTML 수정 불필요
 */

var SPREADSHEET_ID = '186sx_pR2M2chevM3HJtCNWnK0LJLrQGGCKj6YEjbYWM';
var SHEET_APPLY = '모임신청';
var SHEET_RENT = '대관신청';
var SHEET_EVENT = '행사';
var SHEET_CODES = '점주코드';
var EVENT_HEADERS = ['신청일시', '월', '유형', '행사명', '회차', '이름', '연락처', '금액', '접수일', '비고', '도서주문'];

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Apps Script 편집기에서 1회 실행 → 권한 허용 (doGet 대신 이 함수 선택) */
function authorizeSetup() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  return 'OK: ' + ss.getName();
}

function parseBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  try {
    return JSON.parse(e.postData.contents);
  } catch (err) {
    return {};
  }
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || '';
    if (action === 'hostStatus') {
      return jsonOutput(getHostStatus_(e.parameter.code, e.parameter.month));
    }
    if (action === 'count') {
      return jsonOutput(getCounts_(e.parameter.month));
    }
    if (action === 'rentBlocks') {
      return jsonOutput(v14RentBlocks_());
    }
    return jsonOutput({ error: 'unknown action: ' + action });
  } catch (err) {
    return jsonOutput({ error: String(err) });
  }
}

function doPost(e) {
  try {
    var data = parseBody_(e);
    var action = data.action || '';

    if (action === 'setupHostFlow') {
      return jsonOutput(v16HostFlow_());
    }
    if (action === 'hostBoard') {
      return jsonOutput(v12Board_(data));
    }
    if (action === 'syncHostLinks') {
      return jsonOutput(v12Sync_(true));
    }
    if (action === 'setupStatusUi') {
      return jsonOutput(v11StatusUi_());
    }
    if (action === 'lookup') {
      return jsonOutput(v3Lookup_(data));
    }
    if (action === 'cancelRequest') {
      return jsonOutput(v3CancelRequest_(data));
    }
    if (action === 'resend') {
      return jsonOutput(v3Resend_(data));
    }
    if (action === 'applyV2') {
      return jsonOutput(appendApplyV2_(data));
    }
    if (action === 'rentV2') {
      return jsonOutput(appendRentV2_(data));
    }
    if (action === 'hostApply') {
      return jsonOutput(appendHostApply_(data));
    }
    if (action === 'apply') {
      return jsonOutput(appendApply_(data));
    }
    if (action === 'rent') {
      return jsonOutput(appendRent_(data));
    }
    if (action === 'eventApply') {
      return jsonOutput(appendEventApply_(data));
    }
    return jsonOutput({ error: 'unknown action: ' + action });
  } catch (err) {
    return jsonOutput({ error: String(err) });
  }
}

function appendApply_(data) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var month = String(data.month || '').trim();
  var reqDate = data.date || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy. M. d. a h:mm:ss');
  var sheet = ss.getSheetByName(SHEET_APPLY);
  if (!sheet) throw new Error('모임신청 시트 없음');

  sheet.appendRow([
    new Date(),
    month,
    data.moimName || '',
    data.session || '',
    data.name || '',
    data.phone || '',
    data.amount != null ? data.amount : '',
    reqDate,
    ''
  ]);
  return { ok: true };
}

function appendRent_(data) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_RENT);
  if (!sheet) throw new Error('대관신청 시트 없음');

  sheet.appendRow([
    new Date(),
    data.month || '',
    data.space || '',
    data.date || '',
    data.time || '',
    data.name || '',
    data.phone || '',
    data.purpose || '',
    data.count || '',
    '',
    data.reqDate || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy. M. d. a h:mm:ss')
  ]);
  return { ok: true };
}

function ensureEventSheet_(ss) {
  var sheet = ss.getSheetByName(SHEET_EVENT);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_EVENT);
  }
  if (sheet.getLastRow() === 0 || !String(sheet.getRange(1, 1).getValue() || '').trim()) {
    sheet.getRange(1, 1, 1, EVENT_HEADERS.length).setValues([EVENT_HEADERS]);
  } else if (String(sheet.getRange(1, EVENT_HEADERS.length).getValue() || '').trim() !== '도서주문') {
    sheet.getRange(1, EVENT_HEADERS.length).setValue('도서주문');
  }
  return sheet;
}

function appendEventApply_(data) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ensureEventSheet_(ss);

  sheet.appendRow([
    new Date(),
    data.month || '',
    data.eventType || '',
    data.eventName || '',
    data.session || '',
    data.name || '',
    data.phone || '',
    data.amount != null ? data.amount : '',
    data.date || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy. M. d. a h:mm:ss'),
    data.note || '',
    data.books || ''
  ]);
  return { ok: true };
}

function getCounts_(month) {
  month = String(month || '7월').trim();
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var counts = {};

  function addFromSheet_(sheet, nameCol, sessionCol, noteCol, statusCol, headCountCol) {
    if (!sheet) return;
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i];
      if (String(row[1] || '').trim() !== month) continue;
      var note = String(row[noteCol] || '');
      if (note.indexOf('취소') !== -1) continue;
      if (statusCol > -1 && String(row[statusCol] || '').indexOf('취소') === 0) continue;
      var moimName = String(row[nameCol] || '').trim();
      var session = String(row[sessionCol] || '').trim();
      var name = String(row[nameCol + 2] || '').trim(); // 모임신청: 이름=E(4)=nameCol+2, 행사: 이름=F(5)=nameCol+2
      if (!moimName || !name) continue;
      var persons = headCountCol > -1 ? Math.max(1, Math.round(Number(row[headCountCol]) || 1)) : 1;
      if (session) {
        counts[moimName + '_' + session] = (counts[moimName + '_' + session] || 0) + persons;
      }
      counts[moimName] = (counts[moimName] || 0) + persons;
    }
  }

  var applySheet = ss.getSheetByName(SHEET_APPLY);
  if (applySheet) {
    var head0 = applySheet.getLastRow() ? applySheet.getRange(1, 1, 1, applySheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); }) : [];
    addFromSheet_(applySheet, 2, 3, 7, head0.indexOf('상태'), head0.indexOf('참가 인원'));
  }

  // 행사 탭: A신청일시 B월 C유형 D행사명 E회차 F이름 G연락처 … J비고
  var eventSheet = ss.getSheetByName(SHEET_EVENT);
  if (eventSheet) {
    var headE = eventSheet.getLastRow() ? eventSheet.getRange(1, 1, 1, eventSheet.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); }) : [];
    addFromSheet_(eventSheet, 3, 4, 9, headE.indexOf('상태'), -1);
  }

  return { counts: counts };
}

function getHostStatus_(code, month) {
  code = String(code || '').trim().toUpperCase();
  month = String(month || '6월').trim();
  if (!code) {
    return { error: '코드를 입력해주세요.' };
  }

  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var codeSheet = ss.getSheetByName(SHEET_CODES);
  if (!codeSheet) {
    return { error: '점주코드 시트가 없습니다. 비북스 담당자에게 문의해주세요.' };
  }

  var codeRows = codeSheet.getDataRange().getValues();
  var matches = [];
  for (var i = 1; i < codeRows.length; i++) {
    var row = codeRows[i];
    var rowCode = String(row[0] || '').trim().toUpperCase();
    var rowMonth = String(row[3] || '6월').trim();
    if (!rowCode) continue;
    if (rowCode === code && rowMonth === month) {
      matches.push({
        hostName: String(row[1] || '').trim(),
        moimName: String(row[2] || '').trim()
      });
    }
  }

  if (!matches.length) {
    return { error: '코드가 올바르지 않거나 해당 월에 등록된 모임이 없습니다.' };
  }

  var hostName = matches[0].hostName || '점주';
  var moimNames = [];
  matches.forEach(function(m) {
    if (m.moimName && moimNames.indexOf(m.moimName) === -1) {
      moimNames.push(m.moimName);
    }
  });

  var applySheet = ss.getSheetByName(SHEET_APPLY);
  if (!applySheet) {
    return { error: '모임신청 시트를 찾을 수 없습니다.' };
  }

  var applyRows = applySheet.getDataRange().getValues();
  var applicants = [];

  for (var j = 1; j < applyRows.length; j++) {
    var r = applyRows[j];
    var rMonth = String(r[1] || '').trim();
    if (rMonth !== month) continue;

    var rMoim = String(r[2] || '').trim();
    var sessionRaw = r[3];
    var rName = String(r[4] || '').trim();
    var phoneRaw = r[5];
    var amountRaw = r[6];
    var note = String(r[7] || '').trim();

    if (!rMoim || !rName) continue;
    if (moimNames.indexOf(rMoim) === -1) continue;

    applicants.push({
      appliedAt: formatAppliedAt_(r[0]),
      moimName: rMoim,
      session: formatSession_(sessionRaw),
      name: rName,
      phone: formatPhone_(phoneRaw),
      amount: amountRaw || 0,
      note: note,
      cancelled: note.indexOf('취소') !== -1
    });
  }

  var total = applicants.length;
  var cancelled = applicants.filter(function(a) { return a.cancelled; }).length;
  var active = total - cancelled;

  var groups = moimNames.map(function(moimName) {
    var moimApps = applicants.filter(function(a) { return a.moimName === moimName; });
    var sessionKeys = [];
    moimApps.forEach(function(a) {
      var key = a.session || '(회차 미지정)';
      if (sessionKeys.indexOf(key) === -1) sessionKeys.push(key);
    });

    var sessions = sessionKeys.map(function(session) {
      var list = moimApps.filter(function(a) {
        return (a.session || '(회차 미지정)') === session;
      });
      return {
        session: session,
        count: list.length,
        applicants: list
      };
    });

    return {
      moimName: moimName,
      totalCount: moimApps.length,
      activeCount: moimApps.filter(function(a) { return !a.cancelled; }).length,
      sessions: sessions
    };
  });

  return {
    ok: true,
    hostName: hostName,
    month: month,
    moimNames: moimNames,
    stats: {
      total: total,
      active: active,
      cancelled: cancelled
    },
    groups: groups
  };
}

function formatAppliedAt_(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return Utilities.formatDate(value, 'Asia/Seoul', 'yyyy. M. d. a h:mm:ss');
  }
  return String(value).trim();
}

function formatSession_(value) {
  if (!value && value !== 0) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') {
    var m = value.getMonth() + 1;
    var d = value.getDate();
    return m + '월' + d + '일';
  }
  var s = String(value).trim();
  if (!s) return '';
  var dateMatch = s.match(/Date\((\d+),(\d+),(\d+)\)/);
  if (dateMatch) {
    return (parseInt(dateMatch[2], 10) + 1) + '월' + parseInt(dateMatch[3], 10) + '일';
  }
  return s.replace(/_bvoice$/, ' (b.voice)').replace(/_영어북클럽$/, ' (영어북클럽)').replace(/_책잇기$/, ' (책잇기)');
}

function formatPhone_(value) {
  if (!value && value !== 0) return '';
  var s = String(value).trim();
  if (s.indexOf('-') !== -1) return s;
  var d = s.replace(/\D/g, '');
  if (d.length === 11) {
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  }
  if (d.length === 10) {
    return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
  }
  return s;
}


// ══ v2 추가 (2026-09-30): 이메일·동의 수집 / 모임 개설 신청 / 뉴스레터 명단 ══════════
// 기존 열(모임신청 A~I, 대관신청 A~K)은 그대로 두고, 새 항목은 '제목으로 찾는 열'에 씁니다.
// 제목이 없으면 맨 오른쪽에 새로 만듭니다. (H열 '취소' 표시 등 기존 운영 방식에 영향 없음)

var V2_APPLY_COLS = ['신청 메모', '도서 요청', '이메일', '소식수신동의', '개인정보동의', '유입'];
var V2_RENT_COLS = ['이메일', '소식수신동의', '개인정보동의', '유입'];
var V2_HOST_SHEET = '개설신청';
var V2_HOST_HEADERS = ['접수일시', '월', '호스트', '연락처', '이메일', '인스타', '호스트소개', '모임제목', '한줄소개', '분야', '대상',
  '상세소개', '희망일정1', '희망일정2', '진행시간', '희망공간', '정원', '참가비', '재료', '정기', '포스터', '요청',
  '개인정보동의', '소식수신동의', '유입', '상태'];
var V2_NEWS_SHEET = '뉴스레터';
var V2_NEWS_HEADERS = ['이메일', '이름', '연락처', '최근 신청', '출처', '동의 기록'];

function v2Clean_(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').replace(/^[=+\-@]/, "'$&").trim().slice(0, max || 300);
}
function v2Email_(s) {
  var e = String(s || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e.slice(0, 120) : '';
}
function v2Stamp_(yes) {
  return yes ? 'Y ' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm') : 'N';
}
function v2RequirePrivacy_(data) {
  if (!data.consent || !data.consent.privacy) throw new Error('개인정보 수집·이용에 동의해 주세요.');
}

/** 1행 제목에서 열 위치 찾기 — 없으면 오른쪽 끝에 제목 추가. { 제목: 열번호(1부터) } */
function v2Columns_(sheet, names) {
  var last = Math.max(sheet.getLastColumn(), 1);
  var head = sheet.getRange(1, 1, 1, last).getValues()[0].map(function (h) { return String(h || '').trim(); });
  var map = {};
  names.forEach(function (n) {
    var i = head.indexOf(n);
    if (i === -1) {
      head.push(n);
      i = head.length - 1;
      sheet.getRange(1, i + 1).setValue(n);
    }
    map[n] = i + 1;
  });
  return map;
}

/** 기존 앞부분 열(base) + 제목으로 찾은 뒷부분 열(extra)을 한 줄로 기록 */
function v2Append_(sheet, base, extra) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) { /* 동시에 몰려도 계속 진행 */ }
  try {
    var cols = v2Columns_(sheet, Object.keys(extra));
    var width = base.length;
    Object.keys(cols).forEach(function (k) { width = Math.max(width, cols[k]); });
    var row = [];
    for (var i = 0; i < width; i++) row.push(i < base.length ? base[i] : '');
    Object.keys(extra).forEach(function (k) { row[cols[k] - 1] = extra[k]; });
    // Date 객체가 빈 칸으로 저장되는 사고(2026-11) 방지: 서울 시각 문자열로 바꿔 쓰면 시트가 날짜로 읽는다
    row = row.map(function (v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss') : v; });
    // 맨 아래 빈 줄을 직접 찾아 그 줄에 쓰고, 실제로 들어갔는지 다시 읽어 확인한다 (appendRow가 조용히 안 들어가는 사고 방지)
    var colA = sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 1), 1).getValues();
    var last = colA.length;
    while (last > 1 && String(colA[last - 1][0] === '' ? '' : colA[last - 1][0]).trim() === '') last--;
    var target = Math.max(last, sheet.getLastRow()) + 1;
    if (target > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), target - sheet.getMaxRows());
    sheet.getRange(target, 1, 1, width).setValues([row]);
    SpreadsheetApp.flush();
    var back = sheet.getRange(target, 1, 1, 1).getValues()[0][0];
    if (back === '' || back === null) throw new Error('시트에 저장되지 않았어요. 잠시 후 다시 시도해 주세요.');
    return target;
  } finally { try { lock.releaseLock(); } catch (e2) {} }
}

/** 모임 신청 v2 — A~I는 기존 apply와 똑같이, 새 항목은 제목 열에 */
function appendApplyV2_(data) {
  v2RequirePrivacy_(data);
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_APPLY);
  if (!sheet) throw new Error('모임신청 시트 없음');
  var reqDate = data.date || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy. M. d. a h:mm:ss');
  // 패키지처럼 여러 줄로 기록되는 신청은 같은 신청번호를 공유 (두 번째 줄부터는 안내를 다시 보내지 않음)
  var follow = /^BM-[A-Z2-9]{6}$/.test(String(data.code || ''));
  var code = follow ? String(data.code) : v3NewCode_('BM');
  var amount = Number(data.amount) || 0;
  var deadline = new Date(Date.now() + Number(v3Prop_('PAY_DEADLINE_HOURS', '24')) * 3600e3);
  var newRow = v2Append_(sheet, [
    new Date(),
    v2Clean_(data.month, 10),
    v2Clean_(data.moimName, 120),
    v2Clean_(data.session, 60),
    v2Clean_(data.name, 40),
    v2Clean_(data.phone, 20),
    data.amount != null ? data.amount : '',
    reqDate,
    ''
  ], v16ExtraApply_(data, {
    '신청 메모': v2Clean_(data.note, 500),
    '도서 요청': v2Clean_(data.books, 300),
    '이메일': v2Email_(data.email),
    '소식수신동의': v2Stamp_(data.consent.marketing),
    '개인정보동의': v2Stamp_(true),
    '유입': v2Clean_(data.ref, 40),
    '신청번호': code,
    '상태': follow ? '' : (amount > 0 ? '입금대기' : '신청확정'),
    '입금기한': follow || amount <= 0 ? '' : deadline,
    '메일정보': follow ? '' : JSON.stringify(v3MailInfo_(data))
  }));
  var notified = follow ? {} : v3NotifyApply_(data, code, deadline, newRow);
  return { ok: true, v: 3, code: code, amount: amount, deadline: deadline.getTime(), notified: notified };
}

/** 대관 신청 v2 — A~K는 기존 rent와 똑같이 */
function appendRentV2_(data) {
  v2RequirePrivacy_(data);
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_RENT);
  if (!sheet) throw new Error('대관신청 시트 없음');
  var code = v3NewCode_('BR');
  var amount = Math.max(0, Math.round(Number(data.amount) || 0));
  var deadline = new Date(Date.now() + Number(v3Prop_('PAY_DEADLINE_HOURS', 24)) * 3600e3);
  v2Append_(sheet, [
    new Date(),
    v2Clean_(data.month, 10),
    v2Clean_(data.space, 20),
    v2Clean_(data.date, 20),
    v2Clean_(data.time, 20),
    v2Clean_(data.name, 40),
    v2Clean_(data.phone, 20),
    v2Clean_(data.purpose, 300),
    v2Clean_(data.count, 10),
    '',
    data.reqDate || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy. M. d. a h:mm:ss')
  ], {
    '이메일': v2Email_(data.email),
    '소식수신동의': v2Stamp_(data.consent.marketing),
    '개인정보동의': v2Stamp_(true),
    '유입': v2Clean_(data.ref, 40),
    '신청번호': code,
    '금액': amount || '',
    '입금기한': amount > 0 ? deadline : '',
    '상태': amount > 0 ? '입금대기' : '접수'
  });
  v11StatusUi_(true);
  var notified = v3NotifyRent_(data, code, sheet.getLastRow(), amount, deadline);
  return { ok: true, v: 3, code: code, amount: amount, deadline: amount > 0 ? deadline.getTime() : 0, notified: notified };
}

/** 모임 개설 신청 — '개설신청' 탭 (없으면 생성) */
function v2HostSheet_() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sh = ss.getSheetByName(V2_HOST_SHEET);
  if (!sh) {
    sh = ss.insertSheet(V2_HOST_SHEET);
    sh.getRange(1, 1, 1, V2_HOST_HEADERS.length).setValues([V2_HOST_HEADERS]).setFontWeight('bold').setBackground('#f3e8d8');
    sh.setFrozenRows(1);
  }
  return sh;
}
function appendHostApply_(data) {
  v2RequirePrivacy_(data);
  ['hostName', 'phone', 'title', 'oneLiner', 'description', 'date1', 'capacity'].forEach(function (k) {
    if (!String(data[k] || '').trim()) throw new Error('필수 항목이 비어 있어요.');
  });
  var d = data;
  var hsh = v2HostSheet_();
  var code = v3NewCode_('BH');
  v2Append_(hsh, [
    new Date(), v2Clean_(d.month, 10), v2Clean_(d.hostName, 40), v2Clean_(d.phone, 20), v2Email_(d.email), v2Clean_(d.insta, 40),
    v2Clean_(d.hostBio, 500), v2Clean_(d.title, 100), v2Clean_(d.oneLiner, 60), v2Clean_(d.category, 20), v2Clean_(d.audience, 60),
    v2Clean_(d.description, 3000), v2Clean_(d.date1, 20), v2Clean_(d.date2, 20), v2Clean_(d.duration, 20), v2Clean_(d.space, 20),
    v2Clean_(d.capacity, 10), v2Clean_(d.price, 10), v2Clean_(d.materials, 10), v2Clean_(d.regular, 10), v2Clean_(d.posterUrl, 300),
    v2Clean_(d.request, 1000), v2Stamp_(true), v2Stamp_(d.consent.marketing), v2Clean_(d.ref, 40), '접수'
  ], { '신청번호': code });
  v16HostFlow_once_();
  var notified;
  try { notified = v16SendHost_('received', { name: d.hostName, title: d.title, date1: d.date1, date2: d.date2, space: d.space, capacity: d.capacity, price: d.price }, code, d.phone, d.email); }
  catch (err) { notified = { email: 'failed', alimtalk: 'skipped', sms: 'skipped' }; }  // 안내 실패가 신청 자체를 막지 않게
  v3Log_(V2_HOST_SHEET, hsh.getLastRow(), '접수 메일 ' + notified.email + ' · 알림톡 ' + notified.alimtalk + ' · 문자 ' + notified.sms);
  v3Ops_({ kind: '개설 신청', headline: String(d.title || '') + ' · ' + String(d.hostName || ''), sub: String(d.oneLiner || ''),
    rows: [['신청번호', code], ['호스트', d.hostName], ['연락처', d.phone], ['이메일', v2Email_(d.email)], ['인스타', d.insta || ''], ['분야', d.category || ''], ['회차 일정', [d.date1, d.date2].filter(String).join(' / ')],
      ['공간', d.space || ''], ['정원', d.capacity ? d.capacity + '명' : ''], ['참가비', d.price ? v3Won_(d.price) : ''], ['재료', d.materials || ''], ['포스터', d.posterUrl || ''], ['요청', d.request || '']],
    todo: '개설신청 탭에서 상세 소개를 확인하세요. 신청자에게는 접수 확인 메일이 이미 나갔어요.<br>확인을 마치면 <b>상태</b>를 <b>접수완료</b>로, 모임을 사이트에 올린 뒤에는 <b>모임등록</b>으로 바꿔 주세요. 바꿀 때마다 신청자에게 안내가 자동으로 나가요.' });
  return { ok: true, v: 3, code: code, notified: notified };
}

/** 새 열 제목·개설신청 탭 미리 만들기 (편집기에서 한 번 실행해도 되고, 첫 신청 때 자동으로도 생김) */
function setupSheetV2() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  v2Columns_(ss.getSheetByName(SHEET_APPLY), V2_APPLY_COLS);
  v2Columns_(ss.getSheetByName(SHEET_RENT), V2_RENT_COLS);
  v2HostSheet_();
}

/** 뉴스레터 명단 — 소식수신동의가 Y인 이메일만, 중복 없이 '뉴스레터' 탭에 정리 (편집기에서 실행 / 주 1회 트리거 권장) */
function buildNewsletterList() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var list = {};
  function collect(sheetName, nameCol, phoneCol, whatCol, source) {
    var sh = ss.getSheetByName(sheetName);
    if (!sh || sh.getLastRow() < 2) return;
    var rows = sh.getDataRange().getValues();
    var head = rows[0].map(function (h) { return String(h || '').trim(); });
    var ei = head.indexOf('이메일'), ci = head.indexOf('소식수신동의');
    if (ei === -1 || ci === -1) return;
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      var email = v2Email_(r[ei]);
      var consent = String(r[ci] || '');
      if (!email || consent.indexOf('Y') !== 0) continue;
      var key = email.toLowerCase();
      var at = r[0] instanceof Date ? r[0] : new Date(r[0]);
      if (!list[key] || at > list[key].at) {
        list[key] = { email: email, name: r[nameCol] || '', phone: r[phoneCol] || '', at: at, source: source + ' · ' + (r[whatCol] || ''), consent: consent };
      }
    }
  }
  collect(SHEET_APPLY, 4, 5, 2, '모임');
  collect(SHEET_RENT, 5, 6, 2, '대관');
  collect(V2_HOST_SHEET, 2, 3, 7, '개설');
  var out = Object.keys(list).map(function (k) { var x = list[k]; return [x.email, x.name, x.phone, x.at, x.source, x.consent]; });
  out.sort(function (a, b) { return b[3] - a[3]; });
  var sh = ss.getSheetByName(V2_NEWS_SHEET) || ss.insertSheet(V2_NEWS_SHEET);
  sh.clearContents();
  sh.getRange(1, 1, 1, V2_NEWS_HEADERS.length).setValues([V2_NEWS_HEADERS]).setFontWeight('bold');
  if (out.length) sh.getRange(2, 1, out.length, V2_NEWS_HEADERS.length).setValues(out);
  sh.setFrozenRows(1);
  return out.length;
}


// ══ v3 추가 (2026-10): 신청번호 · 내 신청 조회/취소 · 메일·알림톡 ══════════════════
// 설정은 [프로젝트 설정 → 스크립트 속성]. 없으면 기본값을 씁니다.
//   OPERATOR_EMAIL   운영자 알림 메일 (기본: 이 스크립트를 배포한 계정)
//   SITE_URL         https://bbooks.co.kr/moim/  (비워 두면 기본값)
//   BANK_TEXT        카카오뱅크 7942-33-45474 (예금주 경규환)
//   INSTAGRAM        @b_books2026
//   PAY_DEADLINE_HOURS  24
//   알림톡(솔라피): SOLAPI_API_KEY · SOLAPI_API_SECRET · SOLAPI_PFID · SOLAPI_SENDER · TPL_APPLY · TPL_PAID · TPL_RENT · TPL_RESEND
//                  (없으면 알림톡은 건너뛰고 메일만 보냅니다)
// 처음 한 번: 편집기에서 setupV3 실행 → 메일·외부요청·트리거 권한 승인 + '상태' 변경 알림 트리거 생성

var V3_APPLY_COLS = ['신청번호', '상태', '입금기한', '알림'];
var V3_RENT_COLS = ['신청번호', '상태', '금액', '입금기한', '알림'];
var V3_WD = ['일', '월', '화', '수', '목', '금', '토'];

function v3Prop_(k, d) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  return v === null || v === '' ? d : v;
}
var V3_SITE = 'https://bbooks.co.kr/moim/';  // 2026-10-05: moim.bbooks.co.kr → bbooks.co.kr/moim/ 이전
function v3Site_(path) {
  var u = String(v3Prop_('SITE_URL', V3_SITE));
  if (u.indexOf('moim.bbooks.co.kr') > -1) u = V3_SITE;  // 예전 속성값이 남아 있어도 새 주소로
  return u.replace(/\/?$/, '/') + (path || '');
}
function v3Bank_() { return v3Prop_('BANK_TEXT', '카카오뱅크 7942-33-45474 (예금주 경규환)'); }
function v3Insta_() { return v3Prop_('INSTAGRAM', '@b_books2026'); }
function v3Digits_(s) { return String(s || '').replace(/\D/g, ''); }
function v3Won_(n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; }
function v3Esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function v3Fmt_(d) {
  if (!(d instanceof Date)) d = new Date(d);
  if (isNaN(d)) return '';
  var k = new Date(d.getTime() + 9 * 3600e3);
  return (k.getUTCMonth() + 1) + '월 ' + k.getUTCDate() + '일 (' + V3_WD[k.getUTCDay()] + ') ' +
    ('0' + k.getUTCHours()).slice(-2) + ':' + ('0' + k.getUTCMinutes()).slice(-2);
}
function v3Session_(v) {
  if (v instanceof Date) { var k = new Date(v.getTime() + 9 * 3600e3); return (k.getUTCMonth() + 1) + '월' + k.getUTCDate() + '일'; }
  return String(v || '');
}
function v3NewCode_(prefix) {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', c = prefix + '-';
  for (var i = 0; i < 6; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}
function v3RateLimit_(key, max) {
  var cache = CacheService.getScriptCache(), k = 'rl:' + key, n = Number(cache.get(k) || 0) + 1;
  cache.put(k, String(n), 600);
  if (n > (max || 8)) throw new Error('요청이 너무 많아요. 10분 뒤 다시 시도해 주세요.');
}
function v3Log_(sheetKey, row, text) {
  try {
    var sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetKey);
    var col = v2Columns_(sh, ['알림'])['알림'];
    var prev = String(sh.getRange(row, col).getValue() || '');
    sh.getRange(row, col).setValue(prev ? prev + ' / ' + text : text);
  } catch (e) { /* 기록 실패는 무시 */ }
}

// ── 알림: 메일 ──
function v3Mail_(to, subject, inner) {
  var email = v2Email_(to);
  if (!email) return 'none';
  try {
    var opts = {
      to: email, subject: subject, name: '비북스 b.moim',
      htmlBody: '<div style="font-family:-apple-system,\'Apple SD Gothic Neo\',\'Noto Sans KR\',sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#2b211b;line-height:1.65">' +
        '<p style="font-weight:700;color:#a8491a;margin:0 0 16px">비북스 b.moim</p>' + inner +
        '<hr style="border:0;border-top:1px solid #ebe3d7;margin:24px 0 12px"><p style="font-size:12px;color:#85766a">비북스 · 경기도 부천시 원미구 부천로136번길 24 지하 B02호 · 문의 인스타그램 ' + v3Esc_(v3Insta_()) + '</p></div>'
    };
    var reply = v3Prop_('OPERATOR_EMAIL', '');
    if (reply) opts.replyTo = reply;
    MailApp.sendEmail(opts);
    return 'sent';
  } catch (e) { return 'failed'; }
}
/** 운영자·매니저 받는 사람: OPERATOR_EMAIL(기본: 스크립트 소유 계정) + MANAGER_EMAILS(기본: 써든리 joyfulldelivery@naver.com)
 *  예전 매니저 주소(yorokobi720@gmail.com)가 스크립트 속성에 남아 있어도 새 주소로 바꿔 보냄 (2026-12-05) */
function v3OpsTo_() {
  var list = [];
  var owner = '';
  try { owner = Session.getEffectiveUser().getEmail(); } catch (e) { /* 무시 */ }
  String(v3Prop_('OPERATOR_EMAIL', owner) + ',' + v3Prop_('MANAGER_EMAILS', 'joyfulldelivery@naver.com')).split(',').forEach(function (x) {
    var e = v2Email_(x);
    if (e && e.toLowerCase() === 'yorokobi720@gmail.com') e = 'joyfulldelivery@naver.com';
    if (e && list.indexOf(e.toLowerCase()) === -1) list.push(e.toLowerCase());
  });
  return list.join(',');
}

/** 운영자 알림 (디자인 메일). o = { kind, headline, sub, rows: [[항목, 값]], todo } */
function v3Ops_(o) {
  try {
    var to = v3OpsTo_();
    if (!to) return;
    var m = m4OperatorMail_({ kind: o.kind, headline: o.headline, sub: o.sub, rows: o.rows, todo: o.todo,
      sheetUrl: 'https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID });
    MailApp.sendEmail({ to: to, subject: m.subject, htmlBody: m.html, name: '비모임 알림' });
  } catch (e) { /* 무시 */ }
}

/** (예전 형식 호환) 글자만 있는 운영자 알림 */
function v3Operator_(subject, text) {
  v3Ops_({ kind: '알림', headline: subject, rows: String(text || '').split('\n').filter(String).map(function (l) { return ['', l]; }) });
}

/** 디자인 메일을 그대로 보내기 */
function v3MailHtml_(to, m) {
  var email = v2Email_(to);
  if (!email) return 'none';
  try {
    var opts = { to: email, subject: m.subject, htmlBody: m.html, name: '비북스 b.moim' };
    var reply = v3Prop_('OPERATOR_EMAIL', '');
    if (reply) opts.replyTo = reply;
    MailApp.sendEmail(opts);
    return 'sent';
  } catch (e) { return 'failed'; }
}

// ── 알림: 카카오 알림톡 (솔라피). 설정이 없으면 'skipped' ──
function v3Alimtalk_(phone, tplKey, vars) {
  var key = v3Prop_('SOLAPI_API_KEY', ''), secret = v3Prop_('SOLAPI_API_SECRET', ''), pfId = v3Prop_('SOLAPI_PFID', ''), tpl = v3Prop_(tplKey, '');
  if (!key || !secret || !pfId || !tpl) return 'skipped';
  try {
    var date = new Date().toISOString(), salt = Utilities.getUuid().replace(/-/g, '');
    var sig = Utilities.computeHmacSha256Signature(date + salt, secret).map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
    var res = UrlFetchApp.fetch('https://api.solapi.com/messages/v4/send', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'HMAC-SHA256 apiKey=' + key + ', date=' + date + ', salt=' + salt + ', signature=' + sig },
      payload: JSON.stringify({ message: { to: v3Digits_(phone), from: v3Prop_('SOLAPI_SENDER', ''), kakaoOptions: { pfId: pfId, templateId: tpl, variables: vars, disableSms: v3Prop_('SMS_FALLBACK', 'Y') !== 'Y' } } })
    });
    return res.getResponseCode() < 300 ? 'sent' : 'failed';
  } catch (e) { return 'failed'; }
}


// ── v5: 솔라피 문자(SMS/LMS) ── 스크립트 속성 SOLAPI_API_KEY · SOLAPI_API_SECRET · SOLAPI_SENDER(등록된 발신번호)
// 알림톡 템플릿(TPL_*)이 설정돼 있으면 알림톡을 먼저 보내고(실패 시 문자로 대체), 없으면 바로 문자로 보냅니다.
// 문자를 끄려면 스크립트 속성 SMS_ENABLED 를 N 으로.
function v5Solapi_(message) {
  var key = v3Prop_('SOLAPI_API_KEY', ''), secret = v3Prop_('SOLAPI_API_SECRET', '');
  var date = new Date().toISOString(), salt = Utilities.getUuid().replace(/-/g, '');
  var sig = Utilities.computeHmacSha256Signature(date + salt, secret).map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  var res = UrlFetchApp.fetch('https://api.solapi.com/messages/v4/send', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'HMAC-SHA256 apiKey=' + key + ', date=' + date + ', salt=' + salt + ', signature=' + sig },
    payload: JSON.stringify({ message: message })
  });
  return { ok: res.getResponseCode() < 300, code: res.getResponseCode(), body: res.getContentText() };
}

function v5Sms_(phone, text, subject) {
  if (v3Prop_('SMS_ENABLED', 'Y') === 'N') return 'off';
  var from = v3Digits_(v3Prop_('SOLAPI_SENDER', '')), to = v3Digits_(phone);
  if (!v3Prop_('SOLAPI_API_KEY', '') || !v3Prop_('SOLAPI_API_SECRET', '') || !from) return 'skipped';
  if (!/^01\d{8,9}$/.test(to)) return 'none';
  try {
    var msg = { to: to, from: from, text: String(text) };
    if (subject) msg.subject = subject;   // 길면 솔라피가 장문(LMS)으로 자동 전환
    return v5Solapi_(msg).ok ? 'sent' : 'failed';
  } catch (e) { return 'failed'; }
}

/** 알림톡(설정 시) → 아니면 문자. 결과: { alimtalk, sms } */
function v5Notify_(phone, tplKey, vars, smsText, smsSubject) {
  var at = v3Alimtalk_(phone, tplKey, vars);
  var sms = at === 'sent' ? 'skipped' : v5Sms_(phone, smsText, smsSubject);
  return { alimtalk: at, sms: sms };
}

/** 문자 문구 */
function v5SmsApply_(v, amount) {
  return '[비북스] ' + v['#{이름}'] + '님, ' + v['#{모임명}'] + ' 신청이 접수됐어요.\n' +
    '신청번호 ' + v['#{신청번호}'] + '\n' +
    (amount > 0 ? '입금 ' + v['#{금액}'] + '\n' + v['#{계좌}'] + '\n입금기한 ' + v['#{기한}'] + '\n' : '') +
    '확인·취소 ' + v['#{확인링크}'];
}
function v5SmsPaid_(v) {
  return '[비북스] ' + v['#{이름}'] + '님, ' + v['#{모임명}'] + ' 참가가 확정됐어요.\n' +
    '일정 ' + v['#{일정}'] + '\n장소 비북스 (부천로136번길 24 지하 B02호)\n신청번호 ' + v['#{신청번호}'];
}
function v5SmsRent_(v, amount) {
  return '[비북스] ' + v['#{이름}'] + '님, ' + v['#{공간}'] + ' 대관 신청이 접수됐어요.\n' +
    '일정 ' + v['#{일정}'] + '\n신청번호 ' + v['#{신청번호}'] + '\n' +
    (amount > 0 ? '입금 ' + v['#{금액}'] + '\n' + v['#{계좌}'] + '\n입금기한 ' + v['#{기한}'] + '\n입금이 확인되면 신청이 완료돼요.\n' : '담당자가 확인 후 금액과 입금 방법을 안내드려요.\n') +
    '확인 ' + v['#{확인링크}'];
}
function v11SmsRentPaid_(v) {
  return '[비북스] ' + v['#{이름}'] + '님, ' + v['#{공간}'] + ' 대관 신청이 완료됐어요.\n' +
    '일정 ' + v['#{일정}'] + '\n장소 비북스 (부천로136번길 24 지하 B02호)\n신청번호 ' + v['#{신청번호}'];
}

/** 편집기에서 실행: 발신번호(또는 스크립트 속성 TEST_PHONE)로 테스트 문자 1통. 결과는 실행 로그에 표시 */
function testSmsV5() {
  var to = v3Prop_('TEST_PHONE', v3Prop_('SOLAPI_SENDER', ''));
  if (!v3Prop_('SOLAPI_API_KEY', '') || !v3Prop_('SOLAPI_API_SECRET', '') || !v3Prop_('SOLAPI_SENDER', '')) {
    Logger.log('스크립트 속성에 SOLAPI_API_KEY · SOLAPI_API_SECRET · SOLAPI_SENDER 를 먼저 넣어 주세요.');
    return 'missing';
  }
  var r = v5Solapi_({ to: v3Digits_(to), from: v3Digits_(v3Prop_('SOLAPI_SENDER', '')), text: '[비북스] 비모임 문자 발송 테스트입니다. 이 문자를 받으셨다면 연결이 잘 된 거예요.' });
  Logger.log((r.ok ? '성공' : '실패') + ' (' + r.code + ') ' + r.body);
  return r.ok ? 'sent' : 'failed';
}

// ── 신청 직후 안내 ──
function v3MailInfo_(data) {
  return { title: String(data.title || data.moimName || ''), kindLabel: String(data.kindLabel || '비모임'), when: String(data.optionLabel || data.session || ''),
    place: String(data.place || ''), poster: String(data.poster || ''), pageUrl: String(data.pageUrl || '') };
}

function v3NotifyApply_(data, code, deadline, sheetRow) {
  var amount = Number(data.amount) || 0;
  var info = v3MailInfo_(data);
  var vars = {
    '#{이름}': String(data.name || ''), '#{모임명}': info.title, '#{일정}': info.when,
    '#{신청번호}': code, '#{금액}': v3Won_(amount), '#{계좌}': v3Bank_(), '#{기한}': v3Fmt_(deadline), '#{확인링크}': v3Site_('my/?code=' + code)
  };
  var mail = m4ApplyMail_({
    name: vars['#{이름}'], title: info.title, kindLabel: info.kindLabel, when: info.when, place: info.place, poster: info.poster, pageUrl: info.pageUrl,
    code: code, myUrl: vars['#{확인링크}'], amount: vars['#{금액}'], amountNum: amount, bank: vars['#{계좌}'], deadline: vars['#{기한}'],
    memo: String(data.memo || ''), books: String(data.books || ''), payNote: v2Clean_(data.payNote, 160), participant: v16Participant_(data), refund: String(data.refund || ''), instagram: v3Insta_(), siteUrl: v3Site_('')
  });
  var t = v5Notify_(data.phone, 'TPL_APPLY', vars, v5SmsApply_(vars, amount), '비모임 신청 접수');
  var n = { email: v3MailHtml_(data.email, mail), alimtalk: t.alimtalk, sms: t.sms };
  v3Ops_({
    kind: '신청', headline: info.title + ' · ' + vars['#{이름}'], sub: info.when,
    rows: [['신청번호', code], ['이름', vars['#{이름}']], ['연락처', data.phone], ['이메일', v2Email_(data.email)], ['참가 아이', v16Participant_(data)], ['금액', vars['#{금액}']], ['결제 내역', v2Clean_(data.payNote, 160)],
      ['입금 기한', amount > 0 ? vars['#{기한}'] : ''], ['메모', data.memo || ''], ['도서 요청', data.books || ''], ['유입', data.ref || '']],
    todo: amount > 0 ? '입금이 확인되면 모임신청 탭 <b>상태</b>를 <b>입금확인</b>으로 바꿔 주세요. 참가 확정 메일이 자동으로 나가요.<br>기한까지 입금이 없으면 <b>취소</b>로 바꾸면 남은 자리로 돌아가요.' : ''
  });
  v3Log_(SHEET_APPLY, sheetRow, '접수 메일 ' + n.email + ' · 알림톡 ' + n.alimtalk + ' · 문자 ' + n.sms);
  return n;
}

function v3NotifyRent_(data, code, sheetRow, amount, deadline) {
  amount = Number(amount) || 0;
  var vars = { '#{이름}': String(data.name || ''), '#{공간}': String(data.space || ''), '#{일정}': String(data.date || '') + ' ' + String(data.time || ''), '#{신청번호}': code, '#{확인링크}': v3Site_('my/?code=' + code),
    '#{금액}': v3Won_(amount), '#{계좌}': v3Bank_(), '#{기한}': amount > 0 ? v3Fmt_(deadline) : '' };
  var mail = m4RentMail_({ name: vars['#{이름}'], code: code, myUrl: vars['#{확인링크}'], space: vars['#{공간}'], date: String(data.date || ''), time: String(data.time || ''),
    count: data.count || '', purpose: String(data.purpose || ''), amount: vars['#{금액}'], amountNum: amount, bank: vars['#{계좌}'], deadline: vars['#{기한}'],
    instagram: v3Insta_(), siteUrl: v3Site_('') });
  var t = v5Notify_(data.phone, 'TPL_RENT', vars, v5SmsRent_(vars, amount), '대관 신청 접수');
  var n = { email: v3MailHtml_(data.email, mail), alimtalk: t.alimtalk, sms: t.sms };
  v3Ops_({
    kind: '대관', headline: vars['#{공간}'] + ' · ' + vars['#{일정}'], sub: vars['#{이름}'] + '님 신청',
    rows: [['신청번호', code], ['이름', vars['#{이름}']], ['연락처', data.phone], ['이메일', v2Email_(data.email)], ['공간', vars['#{공간}']], ['일정', vars['#{일정}']],
      ['인원', data.count ? data.count + '명' : ''], ['예상 금액', amount > 0 ? vars['#{금액}'] : '담당자 안내'], ['입금 기한', vars['#{기한}']], ['목적', data.purpose || ''], ['유입', data.ref || '']],
    todo: '입금이 확인되면 대관신청 탭 <b>상태</b>를 <b>입금확인</b>으로 바꿔 주세요. 신청 완료 안내가 자동으로 나가고, 내 신청 조회에도 <b>신청 완료</b>로 보여요.<br>금액이 다르면 <b>금액</b> 칸을 고친 뒤 신청자에게 알려 주세요. 기한까지 입금이 없으면 <b>취소</b>로 바꿔 주세요.'
  });
  v3Log_(SHEET_RENT, sheetRow, '접수 메일 ' + n.email + ' · 알림톡 ' + n.alimtalk + ' · 문자 ' + n.sms);
  return n;
}

// ── 시트 읽기 (신청번호가 있는 줄만) ──
function v3Rows_(sheetName) {
  var sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 2) return { sh: sh, head: [], rows: [] };
  var v = sh.getDataRange().getValues();
  var head = v[0].map(function (h) { return String(h || '').trim(); });
  return { sh: sh, head: head, rows: v.slice(1).map(function (r, i) { r._row = i + 2; return r; }) };
}
function v3Mine_(phone) {
  var out = [];
  var a = v3Rows_(SHEET_APPLY), ai = { code: a.head.indexOf('신청번호'), st: a.head.indexOf('상태'), dl: a.head.indexOf('입금기한'), em: a.head.indexOf('이메일') };
  if (ai.code > -1) a.rows.forEach(function (r) {
    if (!r[ai.code] || v3Digits_(r[5]) !== phone) return;
    out.push({ sheet: SHEET_APPLY, row: r._row, email: ai.em > -1 ? r[ai.em] : '', name: r[4], pub: {
      kind: 'moim', code: String(r[ai.code]), at: new Date(r[0]).getTime(), title: String(r[2] || ''), optionLabel: v3Session_(r[3]),
      amount: Number(r[6]) || 0, status: String(r[ai.st] || '입금대기'), name: String(r[4] || ''), deadline: ai.dl > -1 && r[ai.dl] ? new Date(r[ai.dl]).getTime() : 0 } });
  });
  var b = v3Rows_(SHEET_RENT), bi = { code: b.head.indexOf('신청번호'), st: b.head.indexOf('상태'), em: b.head.indexOf('이메일'), amt: b.head.indexOf('금액'), dl: b.head.indexOf('입금기한') };
  if (bi.code > -1) b.rows.forEach(function (r) {
    if (!r[bi.code] || v3Digits_(r[6]) !== phone) return;
    var d = r[3] instanceof Date ? Utilities.formatDate(r[3], 'Asia/Seoul', 'yyyy-MM-dd') : String(r[3] || '');
    out.push({ sheet: SHEET_RENT, row: r._row, email: bi.em > -1 ? r[bi.em] : '', name: r[5], pub: {
      kind: 'rent', code: String(r[bi.code]), at: new Date(r[0]).getTime(), title: '대관 · ' + r[2], optionLabel: d + ' ' + r[4],
      amount: bi.amt > -1 ? Number(r[bi.amt]) || 0 : 0, status: String(r[bi.st] || '접수'), name: String(r[5] || ''),
      deadline: bi.dl > -1 && r[bi.dl] ? new Date(r[bi.dl]).getTime() : 0 } });
  });
  return out;
}

/** 내 신청 조회: 신청번호 + 휴대폰이 맞으면 그 번호로 한 신청 전체 */
function v3Lookup_(data) {
  var phone = v3Digits_(data.phone), code = String(data.code || '').trim().toUpperCase();
  if (!/^01\d{8,9}$/.test(phone) || !code) throw new Error('신청번호와 휴대폰 번호를 확인해 주세요.');
  v3RateLimit_('lookup:' + phone, 10);
  var mine = v3Mine_(phone);
  if (!mine.some(function (m) { return m.pub.code === code; })) throw new Error('일치하는 신청이 없어요. 신청번호와 휴대폰 번호를 확인해 주세요.');
  return { ok: true, apps: mine.map(function (m) { return m.pub; }) };
}

/** 취소 요청: 상태를 '취소요청'으로, 운영자에게 알림 (환불·최종 취소는 운영자가 처리) */
function v3CancelRequest_(data) {
  var phone = v3Digits_(data.phone), auth = String(data.code || '').trim().toUpperCase(), target = String(data.target || auth).trim().toUpperCase();
  v3RateLimit_('cancel:' + phone, 6);
  var mine = v3Mine_(phone);
  if (!mine.some(function (m) { return m.pub.code === auth; })) throw new Error('본인 확인에 실패했어요.');
  var rows = mine.filter(function (m) { return m.pub.code === target; });
  if (!rows.length) throw new Error('신청을 찾지 못했어요.');
  rows.forEach(function (m) {
    if (m.pub.status.indexOf('취소') === 0) return;
    var sh = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(m.sheet);
    sh.getRange(m.row, v2Columns_(sh, ['상태'])['상태']).setValue('취소요청');
    v3Log_(m.sheet, m.row, '취소요청 ' + v3Fmt_(new Date()));
  });
  var p = rows[0].pub;
  v3Ops_({ kind: '취소요청', headline: p.title + ' · ' + p.name, sub: p.optionLabel,
    rows: [['신청번호', target], ['이름', p.name], ['연락처', data.phone], ['금액', p.amount ? v3Won_(p.amount) : ''], ['신청일', v3Fmt_(p.at)]],
    todo: '환불 규정에 맞춰 환불한 뒤 <b>상태</b>를 <b>취소</b>로 바꿔 주세요. 취소로 시작하는 상태는 남은 자리에서 빠져요.' });
  return { ok: true, status: '취소요청' };
}

/** 신청번호 다시 받기: 이름+휴대폰이 맞는 신청이 있으면 메일·알림톡으로만 보냄 (화면엔 표시 안 함) */
function v3Resend_(data) {
  var phone = v3Digits_(data.phone), name = String(data.name || '').trim();
  v3RateLimit_('resend:' + phone, 3);
  var mine = v3Mine_(phone).filter(function (m) { return String(m.name).trim() === name && m.pub.status.indexOf('취소') !== 0; });
  if (mine.length) {
    var list = mine.map(function (m) { return m.pub.title + ' ' + m.pub.code; }).join('\n');
    v5Notify_(phone, 'TPL_RESEND', { '#{이름}': name, '#{신청목록}': list, '#{확인링크}': v3Site_('my/') },
      '[비북스] ' + name + '님의 신청번호\n' + list + '\n확인 ' + v3Site_('my/'), '신청번호 안내');
    var email = mine.map(function (m) { return v2Email_(m.email); }).filter(String)[0];
    if (email) v3MailHtml_(email, m4ResendMail_({ name: name, list: mine.map(function (m) { return { code: m.pub.code, title: m.pub.title + ' · ' + m.pub.optionLabel }; }), myUrl: v3Site_('my/'), instagram: v3Insta_(), siteUrl: v3Site_('') }));
  }
  return { ok: true };
}

/** 설치형 트리거: 모임신청 '상태'를 '입금확인'으로 바꾸면 참가 확정 안내 */
function onStatusEditV3(e) {
  try {
    var sh = e.range.getSheet();
    if (sh.getName() === V2_HOST_SHEET) return v16HostStatusEdit_(e, sh);
    var v = String(e.value || '').trim();
    if ((sh.getName() !== SHEET_APPLY && sh.getName() !== SHEET_RENT) || e.range.getRow() < 2 || (v !== '입금확인' && v !== '신청완료')) return;
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
    if (head[e.range.getColumn() - 1] !== '상태') return;
    var r = sh.getRange(e.range.getRow(), 1, 1, head.length).getValues()[0];
    if (sh.getName() === SHEET_RENT) return v11RentPaid_(sh, e.range.getRow(), head, r);
    var code = r[head.indexOf('신청번호')] || '';
    var vars = { '#{이름}': String(r[4] || ''), '#{모임명}': String(r[2] || ''), '#{일정}': v3Session_(r[3]), '#{신청번호}': String(code), '#{확인링크}': v3Site_('my/?code=' + code) };
    var info = {};
    try { info = JSON.parse(r[head.indexOf('메일정보')] || '{}'); } catch (x) { info = {}; }
    if (info.when) vars['#{일정}'] = info.when;
    var em = v3MailHtml_(r[head.indexOf('이메일')], m4PaidMail_({ name: vars['#{이름}'], title: info.title || vars['#{모임명}'], kindLabel: info.kindLabel, when: vars['#{일정}'],
      place: info.place || '', poster: info.poster || '', pageUrl: info.pageUrl || '', code: String(code), myUrl: vars['#{확인링크}'], instagram: v3Insta_(), siteUrl: v3Site_('') }));
    var tt = v5Notify_(r[5], 'TPL_PAID', vars, v5SmsPaid_(vars), '참가 확정');
    var at = tt.alimtalk + ' · 문자 ' + tt.sms;
    v3Log_(SHEET_APPLY, e.range.getRow(), '확정 메일 ' + em + ' · 알림톡 ' + at);
  } catch (err) { /* 무시 */ }
}

/** 처음 한 번 편집기에서 실행: 권한 승인(메일·외부 요청·트리거) + 새 열 + 트리거 생성 */
function setupV3() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  v2Columns_(ss.getSheetByName(SHEET_APPLY), V2_APPLY_COLS.concat(V3_APPLY_COLS));
  v2Columns_(ss.getSheetByName(SHEET_RENT), V2_RENT_COLS.concat(V3_RENT_COLS));
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'onStatusEditV3') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onStatusEditV3').forSpreadsheet(SPREADSHEET_ID).onEdit().create();
  UrlFetchApp.fetch('https://api.solapi.com', { muteHttpExceptions: true });
  MailApp.getRemainingDailyQuota();
  return 'ok';
}

// ══ v4 메일 디자인 (2026-10) ═════════════════════════════════════════
// 순수 문자열 함수만 있습니다 (Apps Script 서비스 호출 없음) → 미리보기에서도 그대로 실행됩니다.
// 메일 프로그램 호환을 위해 표(table) + 인라인 스타일로 작성합니다.

var M4 = {
  ink: '#2b211b', ink2: '#4a3e36', muted: '#85766a', line: '#ebe3d7', paper: '#f7f2ea', bg: '#f3eee6',
  accent: '#d2642a', accentInk: '#a8491a', accentSoft: '#fbeee4', ok: '#3e7c59', okSoft: '#e8f2ea', wood: '#8b5e3c',
  font: "-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Pretendard','Noto Sans KR','Malgun Gothic',sans-serif",
  serif: "'Noto Serif KR','AppleMyungjo','Nanum Myeongjo',serif",
  address: '경기도 부천시 원미구 부천로136번길 24 지하 B02호',
  mapUrl: 'https://map.naver.com/p/search/%EB%B9%84%EB%B6%81%EC%8A%A4%20%EB%B6%80%EC%B2%9C'
};

function m4Esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

/** 공통 틀: 머리(로고·배지) · 본문 · 꼬리 */
function m4Layout_(o) {
  var c = M4;
  var badge = o.badge ? '<td align="right" style="font:700 12px ' + c.font + ';color:' + (o.badgeColor || c.accentInk) + ';">' +
    '<span style="display:inline-block;padding:5px 10px;border:1px solid ' + (o.badgeColor || c.accentInk) + ';border-radius:999px;">' + m4Esc_(o.badge) + '</span></td>' : '<td></td>';
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><title>' + m4Esc_(o.title) + '</title></head>' +
    '<body style="margin:0;padding:0;background:' + c.bg + ';">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">' + m4Esc_(o.preheader || '') + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + c.bg + ';"><tr><td align="center" style="padding:24px 12px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid ' + c.line + ';">' +
    // 머리
    '<tr><td style="padding:20px 24px;border-bottom:1px solid ' + c.line + ';">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="font:700 18px ' + c.serif + ';color:' + c.ink + ';">' +
    '<span style="display:inline-block;width:5px;height:15px;background:' + c.wood + ';border-radius:1px;vertical-align:-1px;"></span>' +
    '<span style="display:inline-block;width:5px;height:20px;background:' + c.accent + ';border-radius:1px;margin:0 2px;vertical-align:-1px;"></span>' +
    '<span style="display:inline-block;width:5px;height:12px;background:' + c.ink + ';border-radius:1px;margin-right:8px;vertical-align:-1px;"></span>' +
    '비북스 <span style="font-family:Georgia,serif;">b<span style="color:' + c.accent + ';">.</span>moim</span></td>' + badge +
    '</tr></table></td></tr>' +
    // 본문
    '<tr><td style="padding:28px 24px 8px;font:15px/1.7 ' + c.font + ';color:' + c.ink + ';">' + o.body + '</td></tr>' +
    // 꼬리
    '<tr><td style="padding:20px 24px 26px;background:' + c.paper + ';font:12.5px/1.7 ' + c.font + ';color:' + c.muted + ';">' +
    '<b style="color:' + c.ink2 + ';">비북스 BeeBooks</b> · 느슨하고 단단하게 함께 자라가는 모임<br>' +
    m4Esc_(c.address) + ' · <a href="' + c.mapUrl + '" style="color:' + c.accentInk + ';">지도</a><br>' +
    '문의 인스타그램 <a href="https://instagram.com/' + m4Esc_(String(o.instagram || '@b_books2026').replace('@', '')) + '" style="color:' + c.accentInk + ';">' + m4Esc_(o.instagram || '@b_books2026') + '</a>' +
    ' · <a href="' + m4Esc_(o.siteUrl || 'https://bbooks.co.kr/moim/') + '" style="color:' + c.accentInk + ';">bbooks.co.kr/moim</a><br>' +
    '<span style="font-size:11.5px;">' + m4Esc_(o.footnote || '이 메일은 비모임 신청 안내를 위해 발송되었습니다.') + '</span>' +
    '</td></tr></table></td></tr></table></body></html>';
}

function m4H1_(text, sub) {
  return '<h1 style="margin:0 0 6px;font:700 24px/1.35 ' + M4.serif + ';color:' + M4.ink + ';">' + m4Esc_(text) + '</h1>' +
    (sub ? '<p style="margin:0 0 22px;font:15px/1.7 ' + M4.font + ';color:' + M4.ink2 + ';">' + sub + '</p>' : '');
}

/** 포스터 썸네일 + 모임 이름 + 일정 */
function m4Moim_(d) {
  var img = d.poster ? '<td width="96" valign="top" style="padding-right:16px;"><a href="' + m4Esc_(d.pageUrl || '#') + '">' +
    '<img src="' + m4Esc_(d.poster) + '" width="96" alt="" style="display:block;width:96px;height:auto;border-radius:6px;border:1px solid ' + M4.line + ';"></a></td>' : '';
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;"><tr>' + img +
    '<td valign="top" style="font:14px/1.6 ' + M4.font + ';color:' + M4.ink2 + ';">' +
    '<div style="font:12px ' + M4.font + ';font-weight:700;color:' + M4.accentInk + ';letter-spacing:.04em;">' + m4Esc_(d.kindLabel || '비모임') + '</div>' +
    '<div style="font:700 19px/1.4 ' + M4.serif + ';color:' + M4.ink + ';margin:2px 0 6px;">' + m4Esc_(d.title) + '</div>' +
    (d.when ? '<div>' + m4Esc_(d.when) + '</div>' : '') +
    (d.place ? '<div>비북스 ' + m4Esc_(d.place) + '</div>' : '') +
    (d.pageUrl ? '<div style="margin-top:6px;"><a href="' + m4Esc_(d.pageUrl) + '" style="color:' + M4.accentInk + ';font-weight:700;text-decoration:none;">모임 페이지 보기 →</a></div>' : '') +
    '</td></tr></table>';
}

function m4Code_(code, hint) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:' + M4.paper + ';border-radius:12px;"><tr>' +
    '<td align="center" style="padding:16px 16px 14px;font:13px/1.6 ' + M4.font + ';color:' + M4.ink2 + ';">' +
    '<div style="font-weight:700;color:' + M4.accentInk + ';letter-spacing:.06em;">신청번호</div>' +
    '<div style="display:inline-block;margin:6px 0 8px;padding:8px 18px;background:#fff;border:1px dashed #d8cdbd;border-radius:10px;font:800 22px ' + M4.font + ';letter-spacing:.08em;color:' + M4.ink + ';">' + m4Esc_(code) + '</div>' +
    '<div>' + (hint || '이 번호와 휴대폰 번호로 <b>내 신청</b>에서 확인·취소할 수 있어요.') + '</div>' +
    '</td></tr></table>';
}

function m4Rows_(rows) {
  var html = rows.filter(function (r) { return r && r[1] !== '' && r[1] != null; }).map(function (r) {
    return '<tr><td width="88" valign="top" style="padding:9px 0;border-top:1px dotted #d8cdbd;font:13px ' + M4.font + ';color:' + M4.muted + ';">' + m4Esc_(r[0]) + '</td>' +
      '<td valign="top" style="padding:9px 0;border-top:1px dotted #d8cdbd;font:14.5px/1.55 ' + M4.font + ';color:' + M4.ink + ';">' + (r[2] ? r[1] : m4Esc_(r[1])) + '</td></tr>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-bottom:1px solid ' + M4.ink + ';border-top:3px double ' + M4.ink + ';">' + html + '</table>';
}

function m4Pay_(d) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;background:' + M4.accentSoft + ';border-radius:12px;"><tr><td style="padding:18px 18px 16px;font:14px/1.6 ' + M4.font + ';color:' + M4.ink2 + ';">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="font:13px ' + M4.font + ';color:' + M4.muted + ';">입금할 금액</td>' +
    '<td align="right" style="font:13px ' + M4.font + ';color:' + M4.accentInk + ';font-weight:700;">' + m4Esc_(d.deadline) + '까지</td></tr></table>' +
    '<div style="font:800 28px ' + M4.font + ';color:' + M4.ink + ';margin:2px 0 ' + (d.payNote ? '4px' : '12px') + ';letter-spacing:-.02em;">' + m4Esc_(d.amount) + '</div>' +
    (d.payNote ? '<div style="font:13px/1.5 ' + M4.font + ';color:' + M4.muted + ';margin:0 0 12px;">' + m4Esc_(d.payNote) + '</div>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;"><tr><td style="padding:12px 14px;font:14px/1.6 ' + M4.font + ';color:' + M4.ink + ';">' +
    '<b>' + m4Esc_(d.bank) + '</b><br><span style="color:' + M4.muted + ';font-size:13px;">입금자명은 <b style="color:' + M4.ink + ';">' + m4Esc_(d.name) + '</b>(신청자 이름)으로 해 주세요</span>' +
    '</td></tr></table></td></tr></table>';
}

function m4Steps_(steps) {
  var cells = steps.map(function (s, i) {
    var on = s.on;
    return '<td valign="top" width="' + Math.floor(100 / steps.length) + '%" style="padding:0 4px;text-align:center;font:12.5px/1.5 ' + M4.font + ';color:' + (on ? M4.ink : M4.muted) + ';">' +
      '<div style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:50%;background:' + (on ? M4.ink : '#e9e2d6') + ';color:' + (on ? '#fff' : M4.muted) + ';font-weight:800;font-size:13px;">' + (i + 1) + '</div>' +
      '<div style="margin-top:6px;font-weight:' + (on ? 700 : 500) + ';">' + m4Esc_(s.t) + '</div></td>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr>' + cells + '</tr></table>';
}

function m4Button_(href, label, secondary) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 10px;"><tr><td align="center" style="border-radius:10px;background:' + (secondary ? '#fff' : M4.accent) + ';border:1px solid ' + (secondary ? '#d8cdbd' : M4.accent) + ';">' +
    '<a href="' + m4Esc_(href) + '" style="display:inline-block;padding:13px 26px;font:700 15px ' + M4.font + ';color:' + (secondary ? M4.ink : '#fff') + ';text-decoration:none;">' + m4Esc_(label) + '</a></td></tr></table>';
}

function m4Small_(title, html) {
  return '<div style="margin:22px 0 0;padding:16px 0 0;border-top:1px solid ' + M4.line + ';font:13px/1.7 ' + M4.font + ';color:' + M4.ink2 + ';">' +
    '<div style="font-weight:700;color:' + M4.ink + ';margin-bottom:4px;">' + m4Esc_(title) + '</div>' + html + '</div>';
}

// ── 신청자에게 ────────────────────────────────────────

/** 모임 신청 접수 (입금 안내) */
function m4ApplyMail_(d) {
  var paid = Number(d.amountNum) > 0;
  var body = m4H1_('신청이 접수됐어요', m4Esc_(d.name) + '님, 비모임에 함께해 주셔서 고마워요.' + (paid ? '<br>아래 계좌로 입금해 주시면 입금 확인 후 신청이 완료돼요.' : '')) +
    m4Moim_(d) +
    m4Code_(d.code) +
    (paid ? m4Pay_(d) : '') +
    m4Steps_(paid ? [{ t: '신청 접수', on: true }, { t: '입금', on: false }, { t: '확정 메일', on: false }, { t: '비북스에서 만나요', on: false }]
      : [{ t: '신청 접수', on: true }, { t: '비북스에서 만나요', on: false }]) +
    m4Button_(d.myUrl, '내 신청 확인하기') +
    (d.participant ? m4Small_('참가하는 아이', m4Esc_(d.participant)) : '') +
    (d.books ? m4Small_('함께 신청한 도서', m4Esc_(d.books)) : '') +
    (d.memo ? m4Small_('남겨 주신 메모', m4Esc_(d.memo)) : '') +
    m4Small_('오시는 길', m4Esc_(M4.address) + '<br><a href="' + M4.mapUrl + '" style="color:' + M4.accentInk + ';">네이버 지도에서 보기</a>') +
    (d.refund ? m4Small_('환불 규정', m4Esc_(d.refund) + '<br>취소는 내 신청에서 요청하거나 인스타그램 DM으로 알려 주세요.') : '');
  return { subject: '[비북스 b.moim] ' + d.title + ' 신청이 접수됐어요 (' + d.code + ')',
    html: m4Layout_({ title: '신청 접수', badge: '신청 접수', preheader: (paid ? d.amount + ' 입금 안내 · ' : '') + '신청번호 ' + d.code, body: body, instagram: d.instagram, siteUrl: d.siteUrl }) };
}

/** 입금 확인 → 참가 확정 */
function m4PaidMail_(d) {
  var body = m4H1_('참가가 확정됐어요', m4Esc_(d.name) + '님, 입금이 확인되었어요.<br>모임 날 비북스에서 반갑게 만나요.') +
    m4Moim_(d) +
    m4Rows_([['신청번호', d.code], ['일시', d.when], ['장소', '비북스 ' + (d.place || '') + ' · ' + M4.address]]) +
    m4Steps_([{ t: '신청 접수', on: true }, { t: '입금', on: true }, { t: '확정', on: true }, { t: '비북스에서 만나요', on: false }]) +
    m4Button_(d.myUrl, '내 신청 확인하기') +
    m4Small_('오시는 길', m4Esc_(M4.address) + '<br><a href="' + M4.mapUrl + '" style="color:' + M4.accentInk + ';">네이버 지도에서 보기</a>');
  return { subject: '[비북스 b.moim] ' + d.title + ' 참가가 확정됐어요',
    html: m4Layout_({ title: '참가 확정', badge: '참가 확정', badgeColor: M4.ok, preheader: d.when + ' · 비북스에서 만나요', body: body, instagram: d.instagram, siteUrl: d.siteUrl }) };
}

/** 대관 신청 접수 */
function m4RentMail_(d) {
  var paid = Number(d.amountNum) > 0;
  var body = m4H1_('대관 신청이 접수됐어요', m4Esc_(d.name) + '님, 비북스 공간을 찾아 주셔서 고마워요.<br>' +
      (paid ? '아래 계좌로 입금해 주시면 입금 확인 후 신청이 완료돼요.' : '담당자가 일정을 확인한 뒤 금액과 입금 방법을 안내드려요.')) +
    m4Code_(d.code, '이 번호와 휴대폰 번호로 <b>내 신청</b>에서 대관 신청 상태를 확인할 수 있어요.') +
    m4Rows_([['공간', d.space], ['날짜', d.date], ['시간', d.time], ['인원', d.count ? d.count + '명' : ''], ['사용 목적', d.purpose]]) +
    (paid ? m4Pay_(d) : '') +
    m4Steps_(paid ? [{ t: '신청 접수', on: true }, { t: '입금', on: false }, { t: '신청 완료', on: false }, { t: '이용', on: false }]
      : [{ t: '신청 접수', on: true }, { t: '담당자 확인', on: false }, { t: '입금', on: false }, { t: '이용', on: false }]) +
    m4Button_(d.myUrl, '내 신청 확인하기') +
    m4Small_('오시는 길', m4Esc_(M4.address) + '<br><a href="' + M4.mapUrl + '" style="color:' + M4.accentInk + ';">네이버 지도에서 보기</a>');
  return { subject: '[비북스] 대관 신청이 접수됐어요 (' + d.date + ' ' + d.time + ')',
    html: m4Layout_({ title: '대관 신청 접수', badge: '대관 접수', preheader: d.space + ' · ' + d.date + ' ' + d.time, body: body, instagram: d.instagram, siteUrl: d.siteUrl }) };
}

/** 신청번호 다시 받기 */
function m4ResendMail_(d) {
  var rows = d.list.map(function (x) { return [x.code, x.title, false]; });
  var body = m4H1_('신청번호를 보내드려요', m4Esc_(d.name) + '님이 요청하신 신청번호예요.') + m4Rows_(rows) + m4Button_(d.myUrl, '내 신청 확인하기');
  return { subject: '[비북스 b.moim] 신청번호 안내', html: m4Layout_({ title: '신청번호 안내', badge: '신청번호', preheader: '요청하신 신청번호입니다', body: body, instagram: d.instagram, siteUrl: d.siteUrl }) };
}

// ── 운영자(매니저)에게 ─────────────────────────────────

/** 운영자 알림: 한눈에 보는 표 + 시트 바로가기 + 처리 방법 */
function m4OperatorMail_(d) {
  var body = '<div style="font:12px ' + M4.font + ';font-weight:700;color:' + M4.accentInk + ';letter-spacing:.06em;">' + m4Esc_(d.kind) + '</div>' +
    m4H1_(d.headline, d.sub ? m4Esc_(d.sub) : '') +
    m4Rows_(d.rows) +
    m4Button_(d.sheetUrl, '구글 시트에서 보기') +
    (d.todo ? m4Small_('처리 방법', d.todo) : '');
  return { subject: '[비모임 ' + d.kind + '] ' + d.headline, html: m4Layout_({ title: d.kind, badge: d.kind, preheader: d.headline, body: body, footnote: '비모임 운영자 알림 메일입니다.' }) };
}


// ══ v11 입금 후 신청 완료 · 시트 상태 관리 (2026-10) ═════════════════
// 상태 칸 드롭다운: 입금대기 → 입금확인(=신청 완료) / 취소요청 / 취소
// 입금확인으로 바꾸면 신청자에게 완료 안내(메일·문자)가 나가고, 내 신청 조회에 '신청 완료'로 보여요.
var V11_STATUS = ['입금대기', '입금확인', '취소요청', '취소'];

/** 대관 입금 확인 → 신청 완료 안내 */
function v11RentPaid_(sh, row, head, r) {
  var code = String(r[head.indexOf('신청번호')] || '');
  var d = r[3] instanceof Date ? Utilities.formatDate(r[3], 'Asia/Seoul', 'yyyy-MM-dd') : String(r[3] || '');
  var vars = { '#{이름}': String(r[5] || ''), '#{공간}': String(r[2] || ''), '#{일정}': d + ' ' + String(r[4] || ''), '#{신청번호}': code, '#{확인링크}': v3Site_('my/?code=' + code) };
  var em = v3MailHtml_(r[head.indexOf('이메일')], m4RentPaidMail_({ name: vars['#{이름}'], space: vars['#{공간}'], date: d, time: String(r[4] || ''), code: code,
    myUrl: vars['#{확인링크}'], instagram: v3Insta_(), siteUrl: v3Site_('') }));
  var tt = v5Notify_(r[6], 'TPL_RENT_PAID', vars, v11SmsRentPaid_(vars), '대관 신청 완료');
  v3Log_(SHEET_RENT, row, '완료 메일 ' + em + ' · 알림톡 ' + tt.alimtalk + ' · 문자 ' + tt.sms);
}

function m4RentPaidMail_(d) {
  var body = m4H1_('대관 신청이 완료됐어요', m4Esc_(d.name) + '님, 입금이 확인되었어요.<br>예약하신 날 비북스에서 반갑게 맞을게요.') +
    m4Rows_([['신청번호', d.code], ['공간', d.space], ['날짜', d.date], ['시간', d.time], ['장소', '비북스 · ' + M4.address]]) +
    m4Steps_([{ t: '신청 접수', on: true }, { t: '입금', on: true }, { t: '신청 완료', on: true }, { t: '이용', on: false }]) +
    m4Button_(d.myUrl, '내 신청 확인하기') +
    m4Small_('이용 안내', '모니터·프로젝터·앰프·복합기는 무료로 쓰실 수 있어요. 노트북만 챙겨 와 주세요.') +
    m4Small_('오시는 길', m4Esc_(M4.address) + '<br><a href="' + M4.mapUrl + '" style="color:' + M4.accentInk + ';">네이버 지도에서 보기</a>');
  return { subject: '[비북스] 대관 신청이 완료됐어요 (' + d.date + ' ' + d.time + ')',
    html: m4Layout_({ title: '대관 신청 완료', badge: '신청 완료', badgeColor: M4.ok, preheader: d.space + ' · ' + d.date + ' ' + d.time, body: body, instagram: d.instagram, siteUrl: d.siteUrl }) };
}

/** 모임신청·대관신청 탭의 '상태' 칸에 드롭다운 + 색 표시. once=true면 한 번만 (이후 신청 땐 건너뜀) */
function v11StatusUi_(once) {
  var props = PropertiesService.getScriptProperties();
  if (once && props.getProperty('V11_STATUS_UI') === '1') return { ok: true, skipped: true };
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID), done = [];
  [[SHEET_APPLY, V2_APPLY_COLS.concat(V3_APPLY_COLS)], [SHEET_RENT, V2_RENT_COLS.concat(V3_RENT_COLS)]].forEach(function (t) {
    var sh = ss.getSheetByName(t[0]);
    if (!sh) return;
    var col = v2Columns_(sh, t[1])['상태'];
    if (sh.getMaxRows() < 2000) sh.insertRowsAfter(sh.getMaxRows(), 2000 - sh.getMaxRows());
    var rng = sh.getRange(2, col, sh.getMaxRows() - 1, 1);
    rng.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(V11_STATUS, true).setAllowInvalid(true)
      .setHelpText('입금이 확인되면 입금확인으로 바꿔 주세요. 신청자에게 완료 안내가 나가고 내 신청에 "신청 완료"로 보여요.').build());
    var keep = sh.getConditionalFormatRules().filter(function (r) {
      return !r.getRanges().some(function (g) { return g.getColumn() === col && g.getNumColumns() === 1; });
    });
    function rule(fn, bg, fg) { return fn(SpreadsheetApp.newConditionalFormatRule()).setBackground(bg).setFontColor(fg).setRanges([rng]).build(); }
    keep.push(
      rule(function (b) { return b.whenTextEqualTo('입금대기'); }, '#fff4d6', '#8a5a00'),
      rule(function (b) { return b.whenTextEqualTo('입금확인'); }, '#dff3e4', '#1e6b3a'),
      rule(function (b) { return b.whenTextEqualTo('신청완료'); }, '#dff3e4', '#1e6b3a'),
      rule(function (b) { return b.whenTextEqualTo('취소요청'); }, '#fde3d6', '#a8491a'),
      rule(function (b) { return b.whenTextStartsWith('취소'); }, '#eeeeee', '#777777'));
    sh.setConditionalFormatRules(keep);
    sh.getRange(1, col).setNote('입금대기 → 입금확인(신청 완료)\n입금확인으로 바꾸면 신청자에게 완료 메일·문자가 자동 발송돼요.\n취소요청: 신청자가 내 신청에서 요청\n취소: 자리·시간이 다시 열려요');
    done.push(t[0]);
  });
  props.setProperty('V11_STATUS_UI', '1');
  return { ok: true, sheets: done };
}

// ══ v12 호스트 현황 링크 (점주코드 탭 기반, 2026-10) ═══════════════════
// 점주코드 탭: A 코드 · B 호스트 · C 모임명(시트 이름) · D 월 + '링크키' · '현황 링크' 열
// syncHostLinks: 사이트 catalog.json의 이번 달 모임 중 빠진 행을 추가하고, 호스트·월마다 링크키를 만들어 링크를 채움 (매일 자동 실행)
// hostBoard: 링크키로 그 호스트의 모임 신청자(이름·연락처·상태·메모)를 돌려줌
var V12_LINK_COLS = ['링크키', '현황 링크'];

function v12Catalog_(fresh) {
  var cache = CacheService.getScriptCache(), hit = fresh ? null : cache.get('v12cat2');
  if (hit) return JSON.parse(hit);
  var res = UrlFetchApp.fetch(v3Site_('data/catalog.json') + '?t=' + Date.now(), { muteHttpExceptions: true });
  var d = JSON.parse(res.getContentText());
  var month = String((d.config.sheet && d.config.sheet.month) || '');
  var slim = { month: month, items: d.items.filter(function (i) { return !i.applyUrl; }).map(function (i) {
    return { slug: i.slug, title: i.title, sheetName: i.sheetName || i.title, months: i.sheetMonths || [month], host: (i.host && i.host.name) || '',
      sessions: i.sessions.map(function (s) {
        var st = s.dates && s.dates[0] ? s.dates[0].start : '';
        return { label: s.name || (st ? Number(st.slice(5, 7)) + '/' + Number(st.slice(8, 10)) + ' ' + st.slice(11, 16) : ''), sheetSession: s.sheetSession || s.id, capacity: s.capacity || 0 };
      }) };
  }) };
  try { cache.put('v12cat2', JSON.stringify(slim), 600); } catch (e) {}
  return slim;
}
function v12Key_() {
  var abc = 'abcdefghijkmnpqrstuvwxyz23456789', k = '';
  for (var i = 0; i < 20; i++) k += abc[Math.floor(Math.random() * abc.length)];
  return k;
}

function syncHostLinksV12() { return v12Sync_(true); }
function v12Sync_(fresh) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sh = ss.getSheetByName(SHEET_CODES);
  if (!sh) { sh = ss.insertSheet(SHEET_CODES); sh.getRange(1, 1, 1, 4).setValues([['코드', '호스트', '모임명', '월']]).setFontWeight('bold'); sh.setFrozenRows(1); }
  var cols = v2Columns_(sh, V12_LINK_COLS);
  var cat = v12Catalog_(fresh), month = cat.month;
  if (!/^\d+월$/.test(month)) throw new Error('catalog month 확인 필요: ' + month);
  var v = sh.getDataRange().getValues();
  for (var x = v.length - 1; x >= 1; x--) if (String(v[x][3] || '').charAt(0) === '{') sh.deleteRow(x + 1);  // 잘못 들어간 행 정리
  v = sh.getDataRange().getValues();
  var have = {}, keyOf = {}, codeOf = {};
  for (var i = 1; i < v.length; i++) {
    var m = String(v[i][3] || '').trim(), host = String(v[i][1] || '').trim();
    have[m + '|' + String(v[i][2] || '').trim()] = true;
    if (v[i][cols['링크키'] - 1]) keyOf[m + '|' + host] = String(v[i][cols['링크키'] - 1]);
    if (v[i][0]) codeOf[m + '|' + host] = String(v[i][0]);
  }
  var added = 0, newMoims = [];
  cat.items.forEach(function (it) {
    if (it.months.indexOf(month) === -1 || have[month + '|' + it.sheetName]) return;
    var hk = month + '|' + it.host;
    if (!codeOf[hk]) codeOf[hk] = v3NewCode_('H').replace('-', '');
    sh.appendRow([codeOf[hk], it.host, it.sheetName, month]);
    have[month + '|' + it.sheetName] = true; added++; newMoims.push(it.sheetName);
  });
  // 링크키 · 링크 채우기 (같은 호스트·같은 월은 같은 링크)
  v = sh.getDataRange().getValues();
  var made = {};  // 이번에 새로 만든 링크: 호스트|월 → {host, moims, url, key}
  for (var r = 1; r < v.length; r++) {
    var mm = String(v[r][3] || '').trim(), hh = String(v[r][1] || '').trim();
    if (!v[r][2]) continue;
    var isNew = !v[r][cols['링크키'] - 1];
    var key = String(v[r][cols['링크키'] - 1] || '') || keyOf[mm + '|' + hh] || (keyOf[mm + '|' + hh] = v12Key_());
    if (isNew) sh.getRange(r + 1, cols['링크키']).setValue(key);
    var url = v3Site_('open/status/#k=' + key);
    if (v[r][cols['현황 링크'] - 1] !== url) sh.getRange(r + 1, cols['현황 링크']).setValue(url);
    if (isNew) {
      var mk = mm + '|' + hh;
      (made[mk] = made[mk] || { host: hh, moims: [], url: url, key: key }).moims.push(String(v[r][2]).trim());
    }
  }
  // 새 링크는 운영자(사장님·매니저)에게만 메일로 알림 — 호스트에게는 사람이 확인해 전달
  var links = Object.keys(made).map(function (k) { return made[k]; }), verified = 0;
  links.forEach(function (L) {
    var ok = false;
    try { ok = !!v12Board_({ k: L.key }).ok; } catch (e) { ok = false; }
    if (ok) verified++;
    v3Ops_({ kind: '호스트 링크', headline: L.host + ' · 현황 링크가 만들어졌어요', sub: L.moims.join(', '),
      rows: [['호스트', L.host], ['모임', L.moims.join(', ')], ['현황 링크', '<a href="' + v3Esc_(L.url) + '">' + v3Esc_(L.url) + '</a>', true]],
      todo: '이 링크를 호스트에게 전달해 주세요. 신청자 이름·연락처가 보이는 링크라 다른 분께는 공유하지 않도록 안내해 주세요.<br>링크를 바꾸려면 점주코드 탭에서 해당 행의 <b>링크키</b> 칸을 비우세요.' });
  });
  sh.getRange(1, cols['현황 링크']).setNote('호스트에게 이 링크만 보내 주세요. 링크를 가진 사람은 그 호스트 모임의 신청자 이름·연락처를 볼 수 있어요.\n링크를 바꾸려면 링크키 칸을 지우면 다음 동기화 때 새로 만들어져요.');
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'syncHostLinksV12'; })) {
    ScriptApp.newTrigger('syncHostLinksV12').timeBased().everyDays(1).atHour(9).create();
  }
  return { ok: true, added: added, newMoims: newMoims, newLinks: links.length, verified: verified };
}

function v12Board_(data) {
  var key = String(data.k || '').trim();
  if (!/^[a-z0-9]{16,}$/.test(key)) throw new Error('링크가 올바르지 않아요. 비북스에 확인해 주세요.');
  v3RateLimit_('hb:' + key.slice(0, 8), 30);
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sh = ss.getSheetByName(SHEET_CODES);
  var v = sh.getDataRange().getValues(), head = v[0].map(function (h) { return String(h || '').trim(); }), kc = head.indexOf('링크키');
  var mine = v.slice(1).filter(function (r) { return kc > -1 && String(r[kc]) === key; });
  if (!mine.length) throw new Error('링크가 만료됐거나 올바르지 않아요. 비북스에 새 링크를 요청해 주세요.');
  var cat = v12Catalog_();
  var moims = mine.map(function (r) {
    var name = String(r[2] || '').trim(), it = cat.items.filter(function (i) { return i.sheetName === name; })[0];
    return { name: name, month: String(r[3] || '').trim(), it: it };
  });
  var a = v3Rows_(SHEET_APPLY), H = a.head;
  var ix = { st: H.indexOf('상태'), memo: H.indexOf('신청 메모'), books: H.indexOf('도서 요청'), code: H.indexOf('신청번호'), pn: H.indexOf('참가자 이름'), pa: H.indexOf('참가자 나이'), pc: H.indexOf('참가 인원') };
  var out = moims.map(function (m) {
    var months = m.it ? m.it.months : [m.month];
    var apps = a.rows.filter(function (r) { return String(r[2] || '').trim() === m.name && months.indexOf(String(r[1] || '').trim()) > -1 && String(r[4] || '').trim(); })
      .map(function (r) {
        var note = String(r[7] || '');
        var st = ix.st > -1 ? String(r[ix.st] || '').trim() : '';
        if (!st && note.indexOf('취소') > -1) st = '취소';
        return { session: formatSession_(r[3]), name: String(r[4]).trim(), phone: formatPhone_(r[5]), amount: Number(r[6]) || 0, status: st || '신청',
          at: r[0] instanceof Date ? r[0].getTime() : Date.parse(r[0]) || 0,
          memo: ix.memo > -1 ? String(r[ix.memo] || '') : '', books: ix.books > -1 ? String(r[ix.books] || '') : '',
          child: ix.pn > -1 ? v16Pair_(r[ix.pn], ix.pa > -1 ? r[ix.pa] : '') : '', age: '',
          count: ix.pc > -1 ? Math.max(1, Math.round(Number(r[ix.pc]) || 1)) : 1 };
      });
    var sess = m.it ? m.it.sessions : [{ label: '신청자', sheetSession: '', capacity: 0 }];
    return { slug: m.it ? m.it.slug : '', title: m.it ? m.it.title : m.name, sessions: sess.map(function (s) {
      return { label: s.label, capacity: s.capacity, applicants: apps.filter(function (x) { return sess.length === 1 || x.session === s.sheetSession; }) };
    }) };
  });
  return { ok: true, host: { name: String(mine[0][1] || '') }, month: String(mine[0][3] || ''), updatedAt: Date.now(), moims: out };
}


// ══ v14 대관 시간대 공개 조회 (시트 공개 공유 없이) ═══════════════════
// 대관신청 탭에서 날짜·공간·시간만 돌려줌 (이름·연락처 없음). 취소 건과 지난 날짜 제외.
function v14RentBlocks_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('v14blocks');
  if (hit) return JSON.parse(hit);
  var b = v3Rows_(SHEET_RENT), st = b.head.indexOf('상태');
  var today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  var out = [];
  b.rows.forEach(function (r) {
    if (String(r[9] || '').indexOf('취소') > -1) return;
    if (st > -1 && String(r[st] || '').indexOf('취소') === 0) return;
    var d = r[3] instanceof Date ? Utilities.formatDate(r[3], 'Asia/Seoul', 'yyyy-MM-dd') : v14Date_(r[3], r[0]);
    var t = r[4] instanceof Date ? '' : String(r[4] || '').trim();
    if (!d || !t || d < today) return;
    out.push({ date: d, space: String(r[2] || '').trim(), time: t });
  });
  var res = { ok: true, blocks: out };
  try { cache.put('v14blocks', JSON.stringify(res), 60); } catch (e) {}
  return res;
}
// '2026-10-05' · '10월5일' · '10/5' 같은 값을 yyyy-MM-dd로 (연도는 신청 시각 기준)
function v14Date_(v, at) {
  var s = String(v || '').trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = s.match(/(\d{1,2})\s*[월\/.]\s*(\d{1,2})/))) {
    var y = (at instanceof Date ? at : new Date()).getFullYear();
    return y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  }
  return '';
}

// ══ v16 모임 개설 신청 진행 상태 (2026-10) ═══════════════════════════
// 개설신청 탭 '상태' 칸 드롭다운: 접수 → 접수완료 → 모임등록 (+ 보류: 안내 없음)
// 접수완료·모임등록으로 바꾸면 신청자(이메일)에게 안내 메일(+문자 설정 시 문자)이 자동 발송.
// 신청 직후에는 접수 확인 메일이 나가고 '신청번호'(BH-…)가 시트에 기록됨.
var V16_STATUS = ['접수', '접수완료', '모임등록', '보류'];

function v16Cell_(v) {
  if (v instanceof Date) {
    var k = new Date(v.getTime() + 9 * 3600e3);
    return (k.getUTCHours() === 0 && k.getUTCMinutes() === 0) ? (k.getUTCMonth() + 1) + '월 ' + k.getUTCDate() + '일 (' + V3_WD[k.getUTCDay()] + ')' : v3Fmt_(v);
  }
  return String(v == null ? '' : v).trim();
}
function v16Norm_(s) { return String(s || '').toLowerCase().replace(/[\s·.,:;!?'"“”‘’《》〈〉()\[\]\-_\/]/g, ''); }
/** 모임 제목이 사이트의 등록된 모임과 한 곳만 맞을 때 그 모임 (애매하면 null) */
function v16FindMoim_(title) {
  var n = v16Norm_(title);
  if (n.length < 3) return null;
  try {
    var items = v12Catalog_().items;
    // 제목이 똑같은 모임이 여러 개(매달 이어지는 모임)면 가장 최근에 올라온 모임
    var exact = items.filter(function (i) { return v16Norm_(i.title) === n || v16Norm_(i.sheetName) === n; });
    if (exact.length) return exact[exact.length - 1];
    var part = items.filter(function (i) {
      return [i.title, i.sheetName].some(function (t) {
        var m = v16Norm_(t);
        return m && Math.min(m.length, n.length) >= 4 && (m.indexOf(n) > -1 || n.indexOf(m) > -1);
      });
    });
    return part.length === 1 ? part[0] : null;
  } catch (e) { return null; }
}
function v16Price_(p) { var s = String(p == null ? '' : p).trim(); return /^\d+$/.test(s) ? v3Won_(Number(s)) : s; }

function v16Info_(d, code) {
  return { name: String(d.name || ''), code: code, title: String(d.title || ''),
    when: [d.date1, d.date2].map(v16Cell_).filter(String).join(' / '), space: String(d.space || ''), capacity: d.capacity || '', price: v16Price_(d.price),
    posterUrl: v3Site_('open/#poster'), instagram: v3Insta_(), siteUrl: v3Site_('') };
}
function v16Sms_(stage, v) {
  var head = '[비북스] ' + v.name + '님, ';
  if (stage === 'received') return head + '모임 개설 신청이 접수됐어요.\n모임 ' + v.title + '\n신청번호 ' + v.code + '\n확인 후 접수 완료 안내를 드릴게요.';
  if (stage === 'confirmed') return head + '모임 개설 접수가 완료됐어요.\n모임 ' + v.title + '\n신청번호 ' + v.code + '\n일정·공간을 맞춰 모임 등록을 준비할게요.';
  return head + v.title + ' 모임이 등록됐어요.\n' + (v.pageUrl || v.siteUrl) + '\n참가자에게 이 주소를 공유해 주세요.';
}
/** 한 단계 안내 보내기 → {email, alimtalk, sms} */
function v16SendHost_(stage, d, code, phone, email) {
  var v = v16Info_(d, code);
  if (stage === 'listed') { var m = v16FindMoim_(v.title); if (m) v.pageUrl = v3Site_('m/' + m.slug + '/'); }
  var mail = m4HostMail_(stage, v);
  var key = { received: 'TPL_HOST_RECEIVED', confirmed: 'TPL_HOST_CONFIRMED', listed: 'TPL_HOST_LISTED' }[stage];
  var t = v5Notify_(phone, key, { '#{이름}': v.name, '#{모임명}': v.title, '#{신청번호}': code, '#{확인링크}': v.pageUrl || v.siteUrl }, v16Sms_(stage, v), '모임 개설 안내');
  return { email: v3MailHtml_(email, mail), alimtalk: t.alimtalk, sms: t.sms };
}

/** 개설신청 '상태' 편집 → 접수완료 · 모임등록 안내 (onStatusEditV3에서 호출) */
function v16HostStatusEdit_(e, sh) {
  var v = String(e.value || '').trim();
  if (e.range.getRow() < 2 || (v !== '접수완료' && v !== '모임등록')) return;
  if (e.oldValue !== undefined && String(e.oldValue).trim() === v) return;
  var row = e.range.getRow();
  v2Columns_(sh, ['신청번호', '알림']);
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
  if (head[e.range.getColumn() - 1] !== '상태') return;
  var r = sh.getRange(row, 1, 1, head.length).getValues()[0];
  function f(n) { return r[head.indexOf(n)]; }
  var ci = head.indexOf('신청번호'), code = String(r[ci] || '');
  if (!code) { code = v3NewCode_('BH'); sh.getRange(row, ci + 1).setValue(code); }
  var d = { name: f('호스트'), title: f('모임제목'), date1: f('희망일정1'), date2: f('희망일정2'), space: f('희망공간'), capacity: f('정원'), price: f('참가비') };
  var stage = v === '접수완료' ? 'confirmed' : 'listed';
  var n = v16SendHost_(stage, d, code, f('연락처'), f('이메일'));
  v3Log_(V2_HOST_SHEET, row, v + ' 안내 메일 ' + n.email + ' · 알림톡 ' + n.alimtalk + ' · 문자 ' + n.sms);
}

/** 개설신청 탭 준비: 신청번호·알림 열, 상태 드롭다운·색, 기존 행 신청번호 채우기 (안내는 보내지 않음). 멱등 */
function v16HostFlow_() {
  var sh = v2HostSheet_();
  var cols = v2Columns_(sh, ['신청번호', '알림', '상태']);
  var last = sh.getLastRow(), filled = 0, statusSet = 0;
  if (last >= 2) {
    var v = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
    v.forEach(function (r, i) {
      if (!r[0]) return;
      if (!r[cols['신청번호'] - 1]) { sh.getRange(i + 2, cols['신청번호']).setValue(v3NewCode_('BH')); filled++; }
      if (!String(r[cols['상태'] - 1] || '').trim()) { sh.getRange(i + 2, cols['상태']).setValue('접수'); statusSet++; }
    });
  }
  if (sh.getMaxRows() < 2000) sh.insertRowsAfter(sh.getMaxRows(), 2000 - sh.getMaxRows());
  var col = cols['상태'], rng = sh.getRange(2, col, sh.getMaxRows() - 1, 1);
  rng.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(V16_STATUS, true).setAllowInvalid(true)
    .setHelpText('접수완료·모임등록으로 바꾸면 신청자에게 안내 메일이 자동으로 나가요.').build());
  var keep = sh.getConditionalFormatRules().filter(function (r) { return !r.getRanges().some(function (g) { return g.getColumn() === col && g.getNumColumns() === 1; }); });
  function rule(t, bg, fg) { return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(t).setBackground(bg).setFontColor(fg).setRanges([rng]).build(); }
  keep.push(rule('접수', '#fff4d6', '#8a5a00'), rule('접수완료', '#e3eefb', '#1f4e8c'), rule('모임등록', '#dff3e4', '#1e6b3a'), rule('보류', '#eeeeee', '#777777'));
  sh.setConditionalFormatRules(keep);
  sh.getRange(1, col).setNote('접수 → 접수완료 → 모임등록\n접수완료·모임등록으로 바꾸면 신청자(이메일)에게 안내가 자동 발송돼요.\n보류: 안내 없음(직접 연락)');
  return { ok: true, codesAdded: filled, statusFilled: statusSet };
}

/** 개설신청 탭 드롭다운·열을 처음 신청이 들어올 때 한 번만 준비 */
function v16HostFlow_once_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('V16_HOST_UI') === '1') return;
  v16HostFlow_();
  props.setProperty('V16_HOST_UI', '1');
}

// ── 모임 개설 신청 안내 (v16) ─────────────────────────────
/** stage: received(접수) · confirmed(접수완료) · listed(모임등록). d: name, code, title, when, space, capacity, price, pageUrl, siteUrl, posterUrl, instagram */
function m4HostMail_(stage, d) {
  var P = {
    received: { n: 1, badge: '개설 신청 접수', h: '개설 신청이 접수됐어요',
      sub: m4Esc_(d.name) + '님, 비북스에서 모임을 열어 주셔서 고마워요.<br>담당자가 내용을 확인한 뒤 접수 완료 안내를 드릴게요.',
      subject: '모임 개설 신청이 접수됐어요', pre: '신청번호 ' + d.code },
    confirmed: { n: 2, badge: '접수 완료', h: '접수가 완료됐어요',
      sub: m4Esc_(d.name) + '님, 보내 주신 내용을 확인했어요.<br>일정과 공간을 맞춰 모임 등록을 준비하고 있어요.',
      subject: '모임 개설 접수가 완료됐어요', pre: d.title },
    listed: { n: 3, badge: '모임 등록', badgeColor: M4.ok, h: '모임이 등록됐어요',
      sub: m4Esc_(d.name) + '님의 모임이 비모임에 등록됐어요.<br>이제 참가 신청을 받을 수 있어요.',
      subject: '모임이 등록됐어요', pre: d.title + ' · 비모임에 등록됐어요' }
  }[stage];
  var body = m4H1_(P.h, P.sub) +
    m4Code_(d.code, '문의하실 때 이 신청번호를 알려 주세요.') +
    m4Rows_([['모임', d.title], ['일정', d.when], ['희망 공간', d.space], ['정원', d.capacity ? d.capacity + '명' : ''], ['참가비', d.price]]) +
    m4Steps_([{ t: '접수', on: P.n >= 1 }, { t: '접수 완료', on: P.n >= 2 }, { t: '모임 등록', on: P.n >= 3 }]);
  if (stage === 'listed') {
    body += m4Button_(d.pageUrl || d.siteUrl, d.pageUrl ? '모임 페이지 보기' : '비모임 보러 가기') +
      m4Small_('이제 이렇게 해 주세요', '참가자에게 모임 페이지 주소를 공유해 주세요.<br>신청자 현황을 볼 수 있는 호스트 전용 링크는 담당자가 따로 보내 드려요.');
  } else if (stage === 'confirmed') {
    body += m4Small_('다음 단계', '일정과 공간이 정해지면 모임 페이지를 열고 다시 알려 드려요.<br>수정할 내용이 있으면 인스타그램 DM(' + m4Esc_(d.instagram) + ')으로 알려 주세요.');
  } else {
    body += m4Small_('이후 진행', '1. 접수 완료 — 내용을 확인하면 메일로 알려 드려요.<br>2. 모임 등록 — 일정과 공간을 정한 뒤 모임 페이지를 열어요.') +
      (d.posterUrl ? m4Small_('포스터 준비', '포스터는 <a href="' + m4Esc_(d.posterUrl) + '" style="color:' + M4.accentInk + ';">포스터 규격</a>에 맞춰 준비해 주세요.') : '');
  }
  return { subject: '[비북스 b.moim] ' + P.subject + ' (' + d.code + ')',
    html: m4Layout_({ title: P.badge, badge: P.badge, badgeColor: P.badgeColor, preheader: P.pre, body: body, instagram: d.instagram, siteUrl: d.siteUrl }) };
}


// ══ v20 참가 아이 이름·나이 (아동 대상 모임) ═══════════════════════════
// 클라이언트가 pName·pAge 를 보내면 모임신청 탭의 '참가자 이름'·'참가자 나이' 열(없으면 생성)에 기록. 허용 열은 이 둘뿐.
function v16People_(data) {
  var out = [];
  if (Object.prototype.toString.call(data.people) === '[object Array]') {
    data.people.slice(0, 8).forEach(function (p) {
      var n = v2Clean_(p && p.name, 40).replace(/,/g, ' '), a = v2Clean_(p && p.age, 20).replace(/,/g, ' ');
      if (n || a) out.push({ name: n, age: a });
    });
  } else if (data.pName || data.pAge) {
    out.push({ name: v2Clean_(data.pName, 40).replace(/,/g, ' '), age: v2Clean_(data.pAge, 20).replace(/,/g, ' ') });
  }
  return out;
}
function v16ExtraApply_(data, extra) {
  var ps = v16People_(data);
  if (ps.length) {
    extra['참가 인원'] = ps.length;
    extra['참가자 이름'] = ps.map(function (p) { return p.name; }).join(', ');
    extra['참가자 나이'] = ps.map(function (p) { return p.age; }).join(', ');
  }
  return extra;
}
function v16Pair_(names, ages) {
  var n = String(names || '').split(',').map(function (x) { return x.trim(); }).filter(String);
  var a = String(ages || '').split(',').map(function (x) { return x.trim(); });
  return n.map(function (x, i) { return x + (a[i] ? ' (' + a[i] + ')' : ''); }).join(', ');
}
function v16Participant_(data) {
  return v16People_(data).map(function (p) { return p.name + (p.age ? ' (' + p.age + ')' : ''); }).join(', ');
}
