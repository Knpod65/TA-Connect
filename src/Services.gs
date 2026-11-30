/**
 * Services.gs
 * กฎธุรกิจทั้งหมด (design doc หัวข้อ 5 ถึง 12)
 * ทุกฟังก์ชันรับ ctx จาก requireSession_() และตรวจสิทธิ์ระดับแถวเอง ไม่เชื่อ ID จาก client
 * ทุกการเขียนอยู่ใน withLock_() และอ่านข้อมูลใหม่จากชีตภายใน lock ก่อนตัดสินใจ
 */

// ค่าเดียวกับ CONFIG.ROUND_STATUS (เขียนตรงไว้เพราะลำดับโหลดไฟล์ใน Apps Script ไม่แน่นอน)
var RS = Object.freeze({ OPEN: 'OPEN', CONFIRMED: 'CONFIRMED' });

/* =========================================================
 * ตัวช่วยร่วม
 * ========================================================= */

function requireStudent_(ctx) {
  if (!ctx.student) fail_(ERR.FORBIDDEN, 'บัญชีนี้ไม่ได้อยู่ในรายชื่อ TA ของเทอมนี้ กรุณาติดต่อเจ้าหน้าที่');
  return ctx.student;
}

function roundNoOrFail_(v) {
  var n = toInt_(v, 0);
  if (CONFIG.ROUNDS.indexOf(n) < 0) fail_(ERR.VALIDATION, 'ช่วงต้องเป็นช่วงที่ 1 หรือ 2');
  return n;
}

function roundRangeText_(r) {
  return formatThaiDate_(r.start) + ' – ' + formatThaiDate_(r.end);
}

function fullName_(s) {
  return (s.title || '') + s.firstName + ' ' + s.lastName;
}

function shortName_(s) {
  return s.firstName + ' ' + s.lastName;
}

/** TA คนนี้ ผู้ใช้ใน ctx ดูได้ไหม: ตัวเอง, ผู้มอบหมายงานของเขา, หรือ ADMIN */
function canViewStudent_(ctx, student) {
  if (!student) return false;
  if (ctx.is(CONFIG.ROLE.ADMIN)) return true;
  if (ctx.student && ctx.student.studentId === student.studentId) return true;
  return ctx.is(CONFIG.ROLE.SUPERVISOR) && student.supervisorUserId === ctx.userId;
}

function studentForViewer_(ctx, studentId) {
  var sid = String(studentId || '').replace(/\D/g, '');
  var s = sid ? findStudentById_(sid) : null;
  // ตอบแบบเดียวกันทั้งไม่พบและไม่มีสิทธิ์ เพื่อไม่บอกว่ารหัสนี้มีอยู่จริง
  if (!s || !canViewStudent_(ctx, s)) fail_(ERR.NOT_FOUND, 'ไม่พบข้อมูล TA คนนี้ หรือคุณไม่มีสิทธิ์ดู');
  return s;
}

function emptyRound_(studentId, roundNo) {
  return { _row: null, studentId: studentId, roundNo: roundNo, status: RS.OPEN, versionNo: 0, confirmedAt: '',
    isLate: false, lastUpdatedAt: '', snapshotMinutes: 0, uploadedMarked: false, uploadedMarkedAt: '' };
}

function sumMinutes_(logs) {
  return logs.reduce(function (a, l) { return a + l.minutes; }, 0);
}

function latestIso_(a, b) {
  if (!a) return b || '';
  if (!b) return a;
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b;
}

/** สรุปยอดของ TA หนึ่งคน ใช้ร่วมกันทุกหน้าจอ */
function studentTotals_(student, logs, roundMap, st) {
  logs = logs || [];
  roundMap = roundMap || {};
  var out = { rounds: {}, totalMinutes: 0, lastUpdatedAt: '' };
  CONFIG.ROUNDS.forEach(function (n) {
    var rl = logs.filter(function (l) { return l.roundNo === n; });
    var rs = roundMap[n] || emptyRound_(student.studentId, n);
    var minutes = sumMinutes_(rl);
    var updated = rs.lastUpdatedAt || rl.reduce(function (a, l) { return latestIso_(a, l.updatedAt); }, '');
    out.rounds[n] = {
      no: n,
      start: st.rounds[n].start,
      end: st.rounds[n].end,
      rangeText: roundRangeText_(st.rounds[n]),
      minutes: minutes,
      minutesText: formatMinutes_(minutes),
      logCount: rl.length,
      status: rs.status,
      versionNo: rs.versionNo,
      confirmedAt: rs.confirmedAt,
      confirmedAtText: formatThaiDateTime_(rs.confirmedAt),
      isLate: rs.isLate,
      uploadedMarked: rs.uploadedMarked,
      lastUpdatedAt: updated,
      lastUpdatedText: updated ? formatThaiDateTime_(updated) : 'ยังไม่ลงงาน',
      // เคยยืนยันแล้วกลับมาเปิด: ฉบับที่เซ็นไปแล้วใช้ไม่ได้
      needsReconfirm: rs.status === RS.OPEN && rs.versionNo > 0
    };
    out.totalMinutes += minutes;
    out.lastUpdatedAt = latestIso_(out.lastUpdatedAt, updated);
  });
  out.totalText = formatMinutes_(out.totalMinutes);
  out.targetMinutes = st.targetMinutes;
  out.remainingMinutes = Math.max(0, st.targetMinutes - out.totalMinutes);
  out.remainingText = formatMinutes_(out.remainingMinutes);
  out.percent = st.targetMinutes ? Math.min(100, Math.round(out.totalMinutes / st.targetMinutes * 1000) / 10) : 0;
  out.reachedTarget = out.totalMinutes >= st.targetMinutes;
  out.lastUpdatedText = out.lastUpdatedAt ? formatThaiDateTime_(out.lastUpdatedAt) : 'ยังไม่ลงงาน';
  return out;
}

function logDto_(l) {
  return {
    logId: l.logId,
    workDate: l.workDate,
    workDateText: formatThaiDate_(l.workDate),
    roundNo: l.roundNo,
    task: l.task,
    doneFor: l.doneFor,
    minutes: l.minutes,
    hours: Math.floor(l.minutes / 60),
    mins: l.minutes % 60,
    minutesText: formatMinutes_(l.minutes),
    updatedAtText: formatThaiDateTime_(l.updatedAt)
  };
}

function sortLogsDesc_(a, b) {
  return a.workDate === b.workDate ? (b.createdAt > a.createdAt ? 1 : -1) : (a.workDate < b.workDate ? 1 : -1);
}

function sortLogsAsc_(a, b) {
  return a.workDate === b.workDate ? (a.createdAt > b.createdAt ? 1 : -1) : (a.workDate > b.workDate ? 1 : -1);
}

/* =========================================================
 * TA
 * ========================================================= */

function taHome_(ctx) {
  var s = requireStudent_(ctx);
  var st = getSettings_();
  var logs = logsByStudent_()[s.studentId] || [];
  var rounds = roundsByStudent_()[s.studentId] || {};
  var totals = studentTotals_(s, logs, rounds, st);
  var warnings = [];
  CONFIG.ROUNDS.forEach(function (n) {
    var r = totals.rounds[n];
    if (r.status === RS.CONFIRMED && !r.uploadedMarked) {
      warnings.push({ kind: 'upload', roundNo: n, text: 'ช่วงที่ ' + n + ' ยืนยันแล้ว นำ PDF ไปให้ผู้มอบหมายงานเซ็น แล้วอัปโหลดเข้า Assignment ใน Teams' });
    }
    if (r.needsReconfirm) {
      warnings.push({ kind: 'reconfirm', roundNo: n, text: 'ช่วงที่ ' + n + ' ถูกเปิดให้แก้ ฉบับที่เซ็นไปแล้วใช้ไม่ได้ ต้องยืนยันและพิมพ์ใหม่' });
    }
  });
  var sup = findUserById_(s.supervisorUserId);
  return {
    termLabel: st.termLabel,
    student: { studentId: s.studentId, name: fullName_(s), shortName: shortName_(s), supervisorName: sup ? sup.displayName : '' },
    totals: totals,
    rounds: CONFIG.ROUNDS.map(function (n) {
      var r = totals.rounds[n];
      r.canConfirm = r.status === RS.OPEN && r.logCount > 0;
      r.canPrint = r.status === RS.CONFIRMED;
      return r;
    }),
    canPrintTerm: totals.rounds[2].status === RS.CONFIRMED,
    warnings: warnings,
    today: todayIso_(),
    asOfText: formatThaiDateTime_(new Date())
  };
}

function taListLogs_(ctx, payload) {
  var s = requireStudent_(ctx);
  var logs = (logsByStudent_()[s.studentId] || []).slice();
  if (payload && payload.roundNo) {
    var n = roundNoOrFail_(payload.roundNo);
    logs = logs.filter(function (l) { return l.roundNo === n; });
  }
  return { logs: logs.sort(sortLogsDesc_).map(logDto_) };
}

/** ตรวจข้อมูลงานหนึ่งบรรทัด คืนค่าที่สะอาดแล้ว */
function validateLog_(payload, st) {
  payload = payload || {};
  var problems = {};
  var roundNo = toInt_(payload.roundNo, 0);
  if (CONFIG.ROUNDS.indexOf(roundNo) < 0) problems.roundNo = 'เลือกช่วงที่ 1 หรือ 2';

  var workDate = String(payload.workDate || '').trim();
  var today = todayIso_();
  if (!isIsoDate_(workDate)) problems.workDate = 'เลือกวันที่ทำงาน';
  else if (workDate > today) problems.workDate = 'ลงงานล่วงหน้าไม่ได้ เลือกวันที่ไม่เกินวันนี้';
  else if (workDate < st.termStart || workDate > st.termEnd) {
    problems.workDate = 'วันที่ต้องอยู่ในภาคการศึกษา (' + formatThaiDate_(st.termStart) + ' – ' + formatThaiDate_(st.termEnd) + ')';
  } else if (!problems.roundNo) {
    var r = st.rounds[roundNo];
    if (workDate < r.start || workDate > r.end) {
      problems.workDate = 'วันที่นี้อยู่นอกช่วงที่ ' + roundNo + ' (' + roundRangeText_(r) + ') ตรวจวันที่ หรือเลือกช่วงให้ถูกต้องก่อนบันทึก';
    }
  }

  var task = sanitizeText_(payload.task, { multiline: true });
  if (!task) problems.task = 'กรอกภาระงานที่ได้รับมอบหมาย';
  else if (task.length > st.taskMaxChars) problems.task = 'ภาระงานยาวเกิน ' + numText_(st.taskMaxChars) + ' ตัวอักษร';
  else if (countWords_(task) > st.taskMaxWords) problems.task = 'ภาระงานยาวเกิน ' + numText_(st.taskMaxWords) + ' คำ';

  var doneFor = sanitizeText_(payload.doneFor);
  if (doneFor.length > st.doneForMaxChars) problems.doneFor = 'ช่อง "ทำให้ใคร" ยาวได้ไม่เกิน ' + numText_(st.doneForMaxChars) + ' ตัวอักษร';

  var h = String(payload.hours === undefined ? '' : payload.hours).trim();
  var m = String(payload.mins === undefined ? '' : payload.mins).trim();
  var hours = h === '' ? 0 : Number(h);
  var mins = m === '' ? 0 : Number(m);
  var minutes = 0;
  if (!Number.isInteger(hours) || hours < 0 || hours > 24) problems.hours = 'ชั่วโมงต้องเป็นจำนวนเต็ม 0 ถึง 24';
  else if (!Number.isInteger(mins) || mins < 0 || mins > 59) problems.mins = 'นาทีต้องเป็นจำนวนเต็ม 0 ถึง 59';
  else {
    minutes = hours * 60 + mins;
    if (minutes < CONFIG.LIMIT.MINUTES_MIN) problems.hours = 'ใส่เวลาที่ใช้อย่างน้อย 1 นาที';
    else if (minutes > CONFIG.LIMIT.MINUTES_MAX) problems.hours = 'งานหนึ่งบรรทัดใช้เวลาได้ไม่เกิน 24 ชั่วโมง';
  }

  var keys = Object.keys(problems);
  if (keys.length) fail_(ERR.VALIDATION, problems[keys[0]], { fields: problems });
  return { roundNo: roundNo, workDate: workDate, task: task, doneFor: doneFor, minutes: minutes };
}

/** โหลดสถานะรอบของ TA คนหนึ่งจากตาราง (ภายใน lock) */
function roundRowsFor_(roundsTable, studentId) {
  var map = {};
  roundsTable.records().forEach(function (r) {
    var rs = roundFromRecord_(r);
    if (rs.studentId === studentId) map[rs.roundNo] = rs;
  });
  return map;
}

/** บันทึกเวลาอัปเดตล่าสุดของรอบ (สร้างแถว Round_Status ถ้ายังไม่มี) */
function touchRounds_(roundsTable, roundMap, studentId, roundNos, userId, nowIso) {
  var updates = [], inserts = [];
  roundNos.forEach(function (n) {
    var rs = roundMap[n];
    if (rs && rs._row) {
      updates.push(withUpdateAudit_({ _row: rs._row, Last_Updated_At: nowIso }, userId));
    } else {
      inserts.push(withCreateAudit_({ Student_ID: studentId, Round_No: n, Status: RS.OPEN, Version_No: 0,
        Is_Late: false, Last_Updated_At: nowIso, Snapshot_Minutes: 0, Uploaded_Marked: false }, userId));
    }
  });
  if (updates.length) roundsTable.update(updates);
  if (inserts.length) roundsTable.append(inserts);
}

function assertRoundOpen_(roundMap, n) {
  var rs = roundMap[n];
  if (rs && rs.status === RS.CONFIRMED) {
    fail_(ERR.CONFLICT, 'ช่วงที่ ' + n + ' ยืนยันแล้ว ถ้าต้องการแก้ ให้กด "ยกเลิกการยืนยัน" ของช่วงนั้นก่อน');
  }
}

/** เพิ่มหรือแก้งาน: payload.logId ว่าง = เพิ่มใหม่ */
function taSaveLog_(ctx, payload) {
  var s = requireStudent_(ctx);
  var st = getSettings_();
  var v = validateLog_(payload, st);
  var logId = String((payload && payload.logId) || '').trim();

  return withLock_(function () {
    var logsT = table_(CONFIG.SHEET.LOGS);
    var roundsT = table_(CONFIG.SHEET.ROUNDS);
    var roundMap = roundRowsFor_(roundsT, s.studentId);
    var now = nowIso_();
    var row = {
      Work_Date: v.workDate, Round_No: v.roundNo, Task: v.task, Done_For: v.doneFor, Minutes: v.minutes
    };
    var touched = [v.roundNo];
    var saved;
    assertRoundOpen_(roundMap, v.roundNo);

    if (logId) {
      var existing = null;
      logsT.records().some(function (r) {
        if (String(r.Log_ID) === logId) { existing = logFromRecord_(r); return true; }
        return false;
      });
      if (!existing || existing.isDeleted || existing.studentId !== s.studentId) {
        fail_(ERR.NOT_FOUND, 'ไม่พบงานนี้ อาจถูกลบไปแล้ว กรุณาโหลดหน้าใหม่');
      }
      assertRoundOpen_(roundMap, existing.roundNo);
      row._row = existing._row;
      logsT.update([withUpdateAudit_(row, ctx.userId)]);
      if (existing.roundNo !== v.roundNo) touched.push(existing.roundNo);
      auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.LOG_UPDATE, entity: 'Work_Logs', entityId: logId,
        detail: { from: { d: existing.workDate, r: existing.roundNo, m: existing.minutes }, to: { d: v.workDate, r: v.roundNo, m: v.minutes } } }]);
      saved = { logId: logId, created: false };
    } else {
      logId = newId_(CONFIG.ID_PREFIX.LOG, 10);
      row.Log_ID = logId;
      row.Student_ID = s.studentId;
      row.Is_Deleted = false;
      logsT.append([withCreateAudit_(row, ctx.userId)]);
      auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.LOG_CREATE, entity: 'Work_Logs', entityId: logId,
        detail: { d: v.workDate, r: v.roundNo, m: v.minutes } }]);
      saved = { logId: logId, created: true };
    }
    touchRounds_(roundsT, roundMap, s.studentId, touched, ctx.userId, now);

    var roundLogs = logsByStudent_(logsT)[s.studentId] || [];
    var roundMinutes = sumMinutes_(roundLogs.filter(function (l) { return l.roundNo === v.roundNo; }));
    saved.roundNo = v.roundNo;
    saved.roundMinutesText = formatMinutes_(roundMinutes);
    saved.message = 'บันทึกแล้ว ช่วงที่ ' + v.roundNo + ' รวม ' + saved.roundMinutesText;
    return saved;
  });
}

function taDeleteLog_(ctx, payload) {
  var s = requireStudent_(ctx);
  var logId = String((payload && payload.logId) || '').trim();
  if (!logId) fail_(ERR.VALIDATION, 'ไม่ได้ระบุงานที่จะลบ');
  return withLock_(function () {
    var logsT = table_(CONFIG.SHEET.LOGS);
    var roundsT = table_(CONFIG.SHEET.ROUNDS);
    var existing = null;
    logsT.records().some(function (r) {
      if (String(r.Log_ID) === logId) { existing = logFromRecord_(r); return true; }
      return false;
    });
    if (!existing || existing.isDeleted || existing.studentId !== s.studentId) {
      fail_(ERR.NOT_FOUND, 'ไม่พบงานนี้ อาจถูกลบไปแล้ว กรุณาโหลดหน้าใหม่');
    }
    var roundMap = roundRowsFor_(roundsT, s.studentId);
    assertRoundOpen_(roundMap, existing.roundNo);
    logsT.update([withUpdateAudit_({ _row: existing._row, Is_Deleted: true }, ctx.userId)]);
    touchRounds_(roundsT, roundMap, s.studentId, [existing.roundNo], ctx.userId, nowIso_());
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.LOG_DELETE, entity: 'Work_Logs', entityId: logId,
      detail: { d: existing.workDate, r: existing.roundNo, m: existing.minutes } }]);
    return { logId: logId, deleted: true };
  });
}

function taConfirmRound_(ctx, payload) {
  var s = requireStudent_(ctx);
  var n = roundNoOrFail_(payload && payload.roundNo);
  var st = getSettings_();
  return withLock_(function () {
    var logsT = table_(CONFIG.SHEET.LOGS);
    var roundsT = table_(CONFIG.SHEET.ROUNDS);
    var roundMap = roundRowsFor_(roundsT, s.studentId);
    assertRoundOpen_(roundMap, n);
    var logs = (logsByStudent_(logsT)[s.studentId] || []).filter(function (l) { return l.roundNo === n; });
    if (!logs.length) fail_(ERR.CONFLICT, 'ยังไม่มีงานในช่วงที่ ' + n + ' ลงงานอย่างน้อยหนึ่งบรรทัดก่อนยืนยัน');
    var minutes = sumMinutes_(logs);
    var now = nowIso_();
    var isLate = todayIso_() > st.rounds[n].end;
    var rs = roundMap[n];
    var version = (rs ? rs.versionNo : 0) + 1;
    var row = { Status: RS.CONFIRMED, Version_No: version, Confirmed_At: now, Is_Late: isLate,
      Snapshot_Minutes: minutes, Uploaded_Marked: false, Uploaded_Marked_At: '' };
    if (rs && rs._row) {
      row._row = rs._row;
      roundsT.update([withUpdateAudit_(row, ctx.userId)]);
    } else {
      row.Student_ID = s.studentId; row.Round_No = n; row.Last_Updated_At = now;
      roundsT.append([withCreateAudit_(row, ctx.userId)]);
    }
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.ROUND_CONFIRM, entity: 'Round_Status',
      entityId: s.studentId + ':' + n, detail: { v: version, m: minutes, late: isLate } }]);
    return { roundNo: n, versionNo: version, minutesText: formatMinutes_(minutes), isLate: isLate,
      replacesSigned: version > 1,
      message: version > 1
        ? 'ยืนยันช่วงที่ ' + n + ' แล้ว (ฉบับที่ ' + version + ') ฉบับที่เซ็นไปแล้วเป็นฉบับเก่า ต้องพิมพ์และเซ็นใหม่'
        : 'ยืนยันช่วงที่ ' + n + ' แล้ว พิมพ์ PDF ไปให้ผู้มอบหมายงานเซ็นได้เลย' };
  });
}

function taCancelRound_(ctx, payload) {
  var s = requireStudent_(ctx);
  var n = roundNoOrFail_(payload && payload.roundNo);
  return withLock_(function () {
    var roundsT = table_(CONFIG.SHEET.ROUNDS);
    var rs = roundRowsFor_(roundsT, s.studentId)[n];
    if (!rs || rs.status !== RS.CONFIRMED) fail_(ERR.CONFLICT, 'ช่วงที่ ' + n + ' ยังไม่ได้ยืนยัน');
    roundsT.update([withUpdateAudit_({ _row: rs._row, Status: RS.OPEN, Uploaded_Marked: false, Uploaded_Marked_At: '' }, ctx.userId)]);
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.ROUND_CANCEL, entity: 'Round_Status',
      entityId: s.studentId + ':' + n, detail: { v: rs.versionNo } }]);
    return { roundNo: n, status: RS.OPEN, message: 'ยกเลิกการยืนยันช่วงที่ ' + n + ' แล้ว แก้งานได้ เมื่อแก้เสร็จให้ยืนยันและพิมพ์ใหม่' };
  });
}

function taMarkUploaded_(ctx, payload) {
  var s = requireStudent_(ctx);
  var n = roundNoOrFail_(payload && payload.roundNo);
  var uploaded = toBool_(payload && payload.uploaded);
  return withLock_(function () {
    var roundsT = table_(CONFIG.SHEET.ROUNDS);
    var rs = roundRowsFor_(roundsT, s.studentId)[n];
    if (!rs || rs.status !== RS.CONFIRMED) fail_(ERR.CONFLICT, 'ยืนยันช่วงที่ ' + n + ' ก่อน แล้วจึงติ๊กว่าอัปโหลดแล้ว');
    var now = nowIso_();
    roundsT.update([withUpdateAudit_({ _row: rs._row, Uploaded_Marked: uploaded, Uploaded_Marked_At: uploaded ? now : '' }, ctx.userId)]);
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.UPLOAD_MARK, entity: 'Round_Status',
      entityId: s.studentId + ':' + n, detail: { uploaded: uploaded } }]);
    return { roundNo: n, uploadedMarked: uploaded };
  });
}

/* =========================================================
 * PDF (ข้อมูลสำหรับหน้าพิมพ์)
 * ========================================================= */

/**
 * payload: { kind: 'round' | 'term', roundNo, studentId }
 * TA ไม่ต้องส่ง studentId (ใช้ของตัวเองเสมอ)
 */
function printData_(ctx, payload) {
  payload = payload || {};
  var s = ctx.student && (!payload.studentId || payload.studentId === ctx.student.studentId)
    ? ctx.student
    : studentForViewer_(ctx, payload.studentId);
  var st = getSettings_();
  var logs = (logsByStudent_()[s.studentId] || []).slice().sort(sortLogsAsc_);
  var rounds = roundsByStudent_()[s.studentId] || {};
  var sup = findUserById_(s.supervisorUserId);
  var major = getMajors_().filter(function (m) { return m.code === s.majorCode; })[0];
  var termParts = String(st.termLabel).split('/');
  var base = {
    facultyName: st.facultyName,
    termLabel: st.termLabel,
    semester: termParts[0] || '',
    academicYear: termParts[1] || '',
    student: { studentId: s.studentId, name: fullName_(s), majorName: major ? major.nameTh : s.majorCode },
    supervisorName: sup ? sup.displayName : '',
    printedAtText: formatThaiDateTime_(new Date())
  };

  if (payload.kind === 'term') {
    if (!rounds[2] || rounds[2].status !== RS.CONFIRMED) {
      fail_(ERR.CONFLICT, 'PDF ภาพรวมทั้งเทอมพิมพ์ได้หลังยืนยันช่วงที่ 2');
    }
    var totals = studentTotals_(s, logs, rounds, st);
    var days = {};
    var byFor = {};
    logs.forEach(function (l) {
      days[l.workDate] = true;
      var k = l.doneFor || base.supervisorName || 'ผู้มอบหมายงาน';
      byFor[k] = (byFor[k] || 0) + l.minutes;
    });
    base.kind = 'term';
    base.totals = totals;
    base.workDays = Object.keys(days).length;
    base.byDoneFor = Object.keys(byFor).map(function (k) {
      return { name: k, minutes: byFor[k], minutesText: formatMinutes_(byFor[k]),
        percent: totals.totalMinutes ? Math.round(byFor[k] / totals.totalMinutes * 1000) / 10 : 0 };
    }).sort(function (a, b) { return b.minutes - a.minutes; });
    base.rows = logs.map(function (l, i) { var d = logDto_(l); d.no = i + 1; return d; });
    base.refCode = 'T-' + s.studentId + '-' + st.termLabel.replace(/\W/g, '');
    return base;
  }

  var n = roundNoOrFail_(payload.roundNo);
  var rs = rounds[n];
  if (!rs || rs.status !== RS.CONFIRMED) fail_(ERR.CONFLICT, 'ยืนยันช่วงที่ ' + n + ' ก่อน จึงพิมพ์ PDF ได้');
  var rl = logs.filter(function (l) { return l.roundNo === n; });
  base.kind = 'round';
  base.roundNo = n;
  base.rangeText = formatThaiDate_(st.rounds[n].start) + ' ถึง ' + formatThaiDate_(st.rounds[n].end);
  base.rows = rl.map(function (l, i) {
    var d = logDto_(l);
    d.no = i + 1;
    d.timeText = Math.floor(l.minutes / 60) + ' ชม. ' + (l.minutes % 60 < 10 ? '0' : '') + (l.minutes % 60) + ' น.';
    return d;
  });
  base.totalMinutes = sumMinutes_(rl);
  base.totalText = Math.floor(base.totalMinutes / 60) + ' ชม. ' + (base.totalMinutes % 60 < 10 ? '0' : '') + (base.totalMinutes % 60) + ' น.';
  base.versionNo = rs.versionNo;
  base.isLate = rs.isLate;
  base.notes = st.pdfNotes;
  base.refCode = 'R' + n + '-' + s.studentId + '-v' + rs.versionNo;
  // ยอดต้องตรงกับตอนยืนยัน ถ้าไม่ตรงแสดงว่าข้อมูลถูกแก้ผิดทาง ให้หยุดดีกว่าพิมพ์เอกสารผิด
  if (base.totalMinutes !== rs.snapshotMinutes) {
    fail_(ERR.CONFLICT, 'ยอดของช่วงที่ ' + n + ' ไม่ตรงกับตอนยืนยัน กรุณายกเลิกการยืนยันแล้วยืนยันใหม่');
  }
  return base;
}

/* =========================================================
 * ผู้มอบหมายงาน (ดูอย่างเดียว)
 * ========================================================= */

function supListTas_(ctx) {
  var st = getSettings_();
  var mine = getStudents_().filter(function (s) { return s.isActive && s.supervisorUserId === ctx.userId; });
  var logs = logsByStudent_();
  var rounds = roundsByStudent_();
  return {
    termLabel: st.termLabel,
    asOfText: formatThaiDateTime_(new Date()),
    tas: mine.map(function (s) {
      var l = logs[s.studentId] || [];
      var t = studentTotals_(s, l, rounds[s.studentId], st);
      return {
        studentId: s.studentId, name: shortName_(s), totals: t,
        recent: l.slice().sort(sortLogsDesc_).slice(0, 3).map(logDto_)
      };
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'th'); })
  };
}

function supGetTa_(ctx, payload) {
  var s = studentForViewer_(ctx, payload && payload.studentId);
  var st = getSettings_();
  var l = (logsByStudent_()[s.studentId] || []).slice().sort(sortLogsDesc_);
  return {
    student: { studentId: s.studentId, name: fullName_(s) },
    totals: studentTotals_(s, l, roundsByStudent_()[s.studentId], st),
    logs: l.map(logDto_)
  };
}

/* =========================================================
 * ADMIN: ตารางสรุปและส่งออก (design doc 12.1, 12.3)
 * ========================================================= */

function summaryRows_(st) {
  var logs = logsByStudent_();
  var rounds = roundsByStudent_();
  return getStudents_().filter(function (s) { return s.isActive; })
    .sort(function (a, b) { return a.studentId < b.studentId ? -1 : 1; })
    .map(function (s) {
      return { student: s, totals: studentTotals_(s, logs[s.studentId], rounds[s.studentId], st) };
    });
}

function adminSummary_(ctx, payload) {
  payload = payload || {};
  var st = getSettings_();
  var q = String(payload.q || '').trim().toLowerCase();
  var filter = String(payload.filter || 'all');
  var rows = summaryRows_(st).filter(function (r) {
    if (q && (r.student.studentId + ' ' + shortName_(r.student)).toLowerCase().indexOf(q) < 0) return false;
    if (filter === 'below') return !r.totals.reachedTarget;
    if (filter === 'unconfirmed') return CONFIG.ROUNDS.some(function (n) { return r.totals.rounds[n].status !== RS.CONFIRMED; });
    return true;
  });
  var users = {};
  getUsers_().forEach(function (u) { users[u.userId] = u.displayName; });
  return {
    termLabel: st.termLabel,
    rangeText: 'ช่วงที่ 1 ถึง ' + formatThaiDate_(st.rounds[1].end) + ' · ช่วงที่ 2 ถึง ' + formatThaiDate_(st.rounds[2].end),
    asOf: nowIso_(),
    asOfText: formatThaiDateTime_(new Date()),
    count: rows.length,
    rows: rows.map(function (r, i) {
      var t = r.totals;
      return {
        no: i + 1,
        name: shortName_(r.student),
        studentId: r.student.studentId,
        supervisorName: users[r.student.supervisorUserId] || '',
        r1: { text: t.rounds[1].minutesText, updatedText: t.rounds[1].lastUpdatedText, status: t.rounds[1].status, uploaded: t.rounds[1].uploadedMarked },
        r2: { text: t.rounds[2].minutesText, updatedText: t.rounds[2].lastUpdatedText, status: t.rounds[2].status, uploaded: t.rounds[2].uploadedMarked },
        total: { text: t.totalText, updatedText: t.lastUpdatedText, reachedTarget: t.reachedTarget, percent: t.percent }
      };
    })
  };
}

/** ตาราง 2 มิติตามหัวตาราง EXPORT_HEADERS (ชั่วโมงเป็นทศนิยม 2 ตำแหน่ง) */
function exportTable_(st) {
  var body = summaryRows_(st).map(function (r, i) {
    var t = r.totals;
    return [
      i + 1, shortName_(r.student), r.student.studentId,
      minutesToHours_(t.rounds[1].minutes), t.rounds[1].lastUpdatedAt ? formatThaiDateTime_(t.rounds[1].lastUpdatedAt) : '',
      minutesToHours_(t.rounds[2].minutes), t.rounds[2].lastUpdatedAt ? formatThaiDateTime_(t.rounds[2].lastUpdatedAt) : '',
      minutesToHours_(t.totalMinutes), t.lastUpdatedAt ? formatThaiDateTime_(t.lastUpdatedAt) : ''
    ];
  });
  return [CONFIG.EXPORT_HEADERS.slice()].concat(body);
}

function adminExport_(ctx) {
  var st = getSettings_();
  var table = exportTable_(st);
  var csv = table.map(function (row) {
    return row.map(function (c) {
      var s = escapeFormula_(String(c));
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',');
  }).join('\r\n');
  return {
    filename: 'TA-Connect_' + st.termLabel.replace(/\//g, '-') + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmm'),
    asOfText: formatThaiDateTime_(new Date()),
    table: table,
    csv: '﻿' + csv
  };
}

/** เขียนตารางสรุปลงแท็บ import_TA ของสเปรดชีตตัวนำร่อง (ไม่แก้โค้ดตัวนำร่อง) */
function adminPushToPilot_(ctx) {
  var st = getSettings_();
  if (!st.pilotSheetId) fail_(ERR.VALIDATION, 'ยังไม่ได้ใส่รหัสสเปรดชีตของแอปตรวจสอบชั่วโมงในหน้าตั้งค่า');
  var table = exportTable_(st);
  var pilot;
  try {
    pilot = SpreadsheetApp.openById(st.pilotSheetId);
  } catch (e) {
    fail_(ERR.FORBIDDEN, 'เปิดสเปรดชีตของแอปตรวจสอบชั่วโมงไม่ได้ บัญชีที่ deploy TA-Connect ต้องมีสิทธิ์แก้ไขสเปรดชีตนั้น หรือใช้ปุ่มส่งออกแล้ววางเองแทน');
  }
  var sh = pilot.getSheetByName(st.pilotTab) || pilot.insertSheet(st.pilotTab);
  sh.clearContents();
  // ชื่อมาจากไฟล์ที่นำเข้า กัน formula injection ในสเปรดชีตปลายทางด้วย (ตัวเลขชั่วโมงคงเป็นตัวเลข)
  var safe = table.map(function (row) {
    return row.map(function (c) { return typeof c === 'string' ? escapeFormula_(c) : c; });
  });
  sh.getRange(1, 1, safe.length, safe[0].length).setValues(safe);
  withLock_(function () {
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.PILOT_PUSH, entity: 'Pilot', entityId: st.pilotTab,
      detail: { rows: table.length - 1 } }]);
  });
  return { rows: table.length - 1, message: 'ส่งยอด ' + (table.length - 1) + ' คนไปแท็บ ' + st.pilotTab + ' แล้ว ไปรัน importHours() ในแอปตรวจสอบชั่วโมงต่อได้เลย' };
}

/* =========================================================
 * ADMIN: ตั้งค่าเทอมและช่วง
 * ========================================================= */

function adminGetSettings_(ctx) {
  var st = getSettings_();
  var out = {};
  CONFIG.EDITABLE_SETTINGS.forEach(function (k) {
    out[k] = k in st.raw ? unescapeFormula_(st.raw[k]) : String(CONFIG.DEFAULT_SETTINGS[k] || '');
  });
  var updated = table_(CONFIG.SHEET.SETTINGS).records().reduce(function (a, r) {
    return latestIso_(a, asIsoDateTime_(r.Updated_At));
  }, '');
  var rules = {};
  CONFIG.EDITABLE_SETTINGS.forEach(function (k) { rules[k] = SETTING_RULES_[k]; });
  return { values: out, rules: rules, order: CONFIG.EDITABLE_SETTINGS.slice(), updatedAtText: formatThaiDateTime_(updated) };
}

/**
 * กติกาของแต่ละค่าในหน้าตั้งค่า (หน้าเว็บใช้ label/min/max/type สร้างฟอร์มได้เลย)
 * type: date | int | text | multiline | email | termLabel | sheetId
 */
var SETTING_RULES_ = {
  TERM_LABEL: { type: 'termLabel', label: 'ภาคการศึกษา (ภาค/ปี พ.ศ.)' },
  TERM_START: { type: 'date', label: 'วันเริ่มภาคการศึกษา' },
  TERM_END: { type: 'date', label: 'วันสิ้นสุดภาคการศึกษา' },
  R1_START: { type: 'date', label: 'วันเริ่มช่วงที่ 1' },
  R1_END: { type: 'date', label: 'วันสิ้นสุดช่วงที่ 1' },
  R2_START: { type: 'date', label: 'วันเริ่มช่วงที่ 2' },
  R2_END: { type: 'date', label: 'วันสิ้นสุดช่วงที่ 2' },
  TARGET_MINUTES: { type: 'int', min: 60, max: 20000, label: 'เป้าเวลาทั้งเทอม (นาที)' },
  PDF_NOTES: { type: 'multiline', max: 3000, label: 'หมายเหตุท้าย PDF (บรรทัดละข้อ)' },
  TASK_MAX_WORDS: { type: 'int', min: 50, max: 5000, label: 'ภาระงานยาวได้ไม่เกิน (คำ)' },
  TASK_MAX_CHARS: { type: 'int', min: 200, max: 40000, label: 'ภาระงานยาวได้ไม่เกิน (ตัวอักษร)' },
  DONE_FOR_MAX_CHARS: { type: 'int', min: 20, max: 500, label: 'ช่อง "ทำให้ใคร" ยาวได้ไม่เกิน (ตัวอักษร)' },
  APP_TITLE: { type: 'text', min: 1, max: 60, label: 'ชื่อระบบ' },
  FACULTY_NAME: { type: 'text', min: 1, max: 200, label: 'ชื่อคณะ/หน่วยงาน (แสดงบน PDF)' },
  MAIL_SENDER_NAME: { type: 'text', min: 1, max: 60, label: 'ชื่อผู้ส่งอีเมล' },
  MAIL_REPLY_TO: { type: 'email', label: 'อีเมลสำหรับตอบกลับ (เว้นว่างได้)' },
  OTP_TTL_MIN: { type: 'int', min: 3, max: 30, label: 'รหัส OTP ใช้ได้นาน (นาที)' },
  OTP_MAX_TRIES: { type: 'int', min: 3, max: 10, label: 'ใส่รหัสผิดได้ (ครั้ง)' },
  OTP_RESEND_SEC: { type: 'int', min: 30, max: 600, label: 'ขอรหัสใหม่ได้หลัง (วินาที)' },
  SESSION_DAYS: { type: 'int', min: 1, max: 30, label: 'ล็อกอินค้างไว้ได้ (วัน)' },
  PILOT_SHEET_ID: { type: 'sheetId', label: 'ลิงก์สเปรดชีตแอปตรวจสอบชั่วโมง' },
  PILOT_TAB: { type: 'text', min: 1, max: 100, label: 'ชื่อแท็บที่ส่งยอดไป' }
};

function validateSettings_(payload) {
  payload = payload || {};
  var v = {};
  var problems = {};
  CONFIG.EDITABLE_SETTINGS.forEach(function (k) {
    if (!(k in payload)) return;
    var rule = SETTING_RULES_[k];
    var raw = payload[k] === null || payload[k] === undefined ? '' : String(payload[k]).trim();
    var bad = function (msg) { problems[k] = rule.label + ': ' + msg; };
    switch (rule.type) {
      case 'date':
        if (!isIsoDate_(raw)) bad('วันที่ไม่ถูกต้อง'); else v[k] = raw;
        break;
      case 'termLabel':
        if (!/^[1-3]\/25\d\d$/.test(raw)) bad('ต้องเป็นรูปแบบ ภาค/ปี พ.ศ. เช่น 2/2569'); else v[k] = raw;
        break;
      case 'int':
        var n = Number(raw);
        if (raw === '' || !Number.isInteger(n) || n < rule.min || n > rule.max) bad('ต้องเป็นจำนวนเต็ม ' + numText_(rule.min) + ' ถึง ' + numText_(rule.max));
        else v[k] = String(n);
        break;
      case 'text':
      case 'multiline':
        var t = sanitizeText_(raw, { multiline: rule.type === 'multiline' });
        if (t.length < (rule.min || 0)) bad('กรอกข้อความ');
        else if (t.length > rule.max) bad('ยาวเกิน ' + numText_(rule.max) + ' ตัวอักษร');
        else v[k] = t;
        break;
      case 'email':
        var e = normalizeEmail_(raw);
        if (e && !isEmail_(e)) bad('รูปแบบอีเมลไม่ถูกต้อง'); else v[k] = e;
        break;
      case 'sheetId':
        var mm = raw.match(/\/d\/([A-Za-z0-9_-]{20,})/);
        var id = mm ? mm[1] : raw;
        if (id && !/^[A-Za-z0-9_-]{20,}$/.test(id)) bad('รหัสหรือลิงก์สเปรดชีตไม่ถูกต้อง'); else v[k] = id;
        break;
    }
  });
  var keys = Object.keys(problems);
  if (keys.length) fail_(ERR.VALIDATION, problems[keys[0]], { fields: problems });
  return v;
}

/** รวมค่าใหม่กับค่าเดิม แล้วตรวจความสัมพันธ์ของวันที่ */
function mergedSettingsCheck_(st, v) {
  var g = function (k, cur) { return k in v ? v[k] : cur; };
  var x = {
    termStart: g('TERM_START', st.termStart), termEnd: g('TERM_END', st.termEnd),
    r1s: g('R1_START', st.rounds[1].start), r1e: g('R1_END', st.rounds[1].end),
    r2s: g('R2_START', st.rounds[2].start), r2e: g('R2_END', st.rounds[2].end)
  };
  if (x.termStart > x.termEnd) fail_(ERR.VALIDATION, 'วันเริ่มเทอมต้องไม่หลังวันสิ้นสุดเทอม');
  if (x.r1s > x.r1e) fail_(ERR.VALIDATION, 'วันเริ่มช่วงที่ 1 ต้องไม่หลังวันสิ้นสุดช่วงที่ 1');
  if (x.r2s > x.r2e) fail_(ERR.VALIDATION, 'วันเริ่มช่วงที่ 2 ต้องไม่หลังวันสิ้นสุดช่วงที่ 2');
  if (x.r1s < x.termStart || x.r2e > x.termEnd) fail_(ERR.VALIDATION, 'ทั้งสองช่วงต้องอยู่ภายในวันเริ่มและวันสิ้นสุดเทอม');
  if (x.r2s < x.r1s) fail_(ERR.VALIDATION, 'ช่วงที่ 2 ต้องเริ่มไม่ก่อนช่วงที่ 1');
  return { 1: { start: x.r1s, end: x.r1e }, 2: { start: x.r2s, end: x.r2e } };
}

/**
 * ผลกระทบของการเปลี่ยนช่วง: งานที่วันที่หลุดออกนอกช่วงที่เลือกไว้
 * รอบที่ยืนยันแล้วและมีงานหลุดช่วง จะถูกเปิดกลับเป็น OPEN (PDF ที่เซ็นแล้วไม่ตรงกับช่วงใหม่)
 */
function settingsImpact_(newRanges) {
  var logs = logsByStudent_();
  var rounds = roundsByStudent_();
  var outside = 0, studentsAffected = {}, reopen = [];
  Object.keys(logs).forEach(function (sid) {
    logs[sid].forEach(function (l) {
      var r = newRanges[l.roundNo];
      if (r && (l.workDate < r.start || l.workDate > r.end)) {
        outside++;
        studentsAffected[sid] = studentsAffected[sid] || {};
        studentsAffected[sid][l.roundNo] = true;
      }
    });
  });
  Object.keys(studentsAffected).forEach(function (sid) {
    Object.keys(studentsAffected[sid]).forEach(function (n) {
      var rs = rounds[sid] && rounds[sid][n];
      if (rs && rs.status === RS.CONFIRMED) reopen.push(rs);
    });
  });
  return { logsOutside: outside, studentsAffected: Object.keys(studentsAffected).length, reopen: reopen };
}

function adminPreviewSettings_(ctx, payload) {
  var st = getSettings_();
  var v = validateSettings_(payload);
  var ranges = mergedSettingsCheck_(st, v);
  var impact = settingsImpact_(ranges);
  return {
    ok: true,
    logsOutside: impact.logsOutside,
    studentsAffected: impact.studentsAffected,
    roundsToReopen: impact.reopen.length,
    message: impact.logsOutside
      ? 'มีงาน ' + impact.logsOutside + ' บรรทัดของ TA ' + impact.studentsAffected + ' คนจะอยู่นอกช่วงใหม่' +
        (impact.reopen.length ? ' และช่วงที่ยืนยันแล้ว ' + impact.reopen.length + ' รายการจะถูกเปิดให้ยืนยันและพิมพ์ใหม่' : '')
      : 'ไม่มีงานที่ได้รับผลกระทบ'
  };
}

function adminUpdateSettings_(ctx, payload) {
  var v = validateSettings_(payload);
  return withLock_(function () {
    cacheRemove_(CONFIG.CACHE.KEY.SETTINGS);
    var st = getSettings_();
    var ranges = mergedSettingsCheck_(st, v);
    var impact = settingsImpact_(ranges);
    var t = table_(CONFIG.SHEET.SETTINGS);
    var byKey = {};
    t.records().forEach(function (r) { byKey[String(r.Key)] = r; });
    var now = nowIso_(), updates = [], inserts = [], changed = {};
    Object.keys(v).forEach(function (k) {
      var cur = byKey[k];
      var old = cur ? String(cur.Value instanceof Date ? asIsoDate_(cur.Value) : cur.Value) : '';
      if (old === v[k]) return;
      changed[k] = { from: old.slice(0, 60), to: v[k].slice(0, 60) };
      if (cur) updates.push({ _row: cur._row, Value: v[k], Updated_By: ctx.userId, Updated_At: now });
      else inserts.push({ Key: k, Value: v[k], Updated_By: ctx.userId, Updated_At: now });
    });
    if (updates.length) t.update(updates);
    if (inserts.length) t.append(inserts);

    var reopened = 0;
    if (impact.reopen.length) {
      table_(CONFIG.SHEET.ROUNDS).update(impact.reopen.map(function (rs) {
        return withUpdateAudit_({ _row: rs._row, Status: RS.OPEN, Uploaded_Marked: false, Uploaded_Marked_At: '' }, ctx.userId);
      }));
      reopened = impact.reopen.length;
    }
    var audits = [];
    if (Object.keys(changed).length) {
      audits.push({ by: ctx.userId, action: CONFIG.AUDIT.SETTINGS_UPDATE, entity: 'Settings', entityId: Object.keys(changed).join(','), detail: changed });
    }
    impact.reopen.forEach(function (rs) {
      audits.push({ by: ctx.userId, action: CONFIG.AUDIT.ROUND_REOPEN, entity: 'Round_Status', entityId: rs.studentId + ':' + rs.roundNo, detail: { reason: 'settings' } });
    });
    auditAppend_(audits);
    cacheRemove_(CONFIG.CACHE.KEY.SETTINGS);
    return { changed: Object.keys(changed), reopened: reopened, message: 'บันทึกการตั้งค่าแล้ว' + (reopened ? ' เปิดช่วงที่ยืนยันแล้วให้ยืนยันใหม่ ' + reopened + ' รายการ' : '') };
  });
}

/* =========================================================
 * ADMIN: ผู้ใช้
 * ========================================================= */

function adminListUsers_(ctx) {
  var students = {};
  getStudents_().forEach(function (s) { if (s.isActive) students[s.userId] = s.studentId; });
  return {
    users: getUsers_().map(function (u) {
      return { userId: u.userId, email: u.email, displayName: u.displayName, roles: u.roles, unit: u.unit,
        isActive: u.isActive, studentId: students[u.userId] || '' };
    }).sort(function (a, b) { return a.displayName.localeCompare(b.displayName, 'th'); })
  };
}

/** เพิ่มหรือแก้ผู้ใช้ (ใช้กับผู้มอบหมายงานและผู้ดูแล TA เพิ่มผ่านการนำเข้า) */
function adminSaveUser_(ctx, payload) {
  payload = payload || {};
  var email = normalizeEmail_(payload.email);
  if (!isEmail_(email)) fail_(ERR.VALIDATION, 'รูปแบบอีเมลไม่ถูกต้อง');
  var name = sanitizeText_(payload.displayName);
  if (!name || name.length > CONFIG.LIMIT.NAME_CHARS) fail_(ERR.VALIDATION, 'กรอกชื่อที่แสดง (ไม่เกิน 120 ตัวอักษร)');
  var roles = (Array.isArray(payload.roles) ? payload.roles : String(payload.roles || '').split(','))
    .map(function (r) { return String(r).trim().toUpperCase(); })
    .filter(function (r) { return r === CONFIG.ROLE.TA || r === CONFIG.ROLE.SUPERVISOR || r === CONFIG.ROLE.ADMIN; });
  if (!roles.length) fail_(ERR.VALIDATION, 'เลือกบทบาทอย่างน้อยหนึ่งบทบาท');
  var isActive = payload.isActive === undefined ? true : toBool_(payload.isActive);
  var unit = sanitizeText_(payload.unit).slice(0, CONFIG.LIMIT.NAME_CHARS);

  return withLock_(function () {
    var t = table_(CONFIG.SHEET.USERS);
    var recs = t.records();
    var target = payload.userId
      ? recs.filter(function (r) { return String(r.User_ID) === String(payload.userId); })[0]
      : recs.filter(function (r) { return normalizeEmail_(r.Email) === email; })[0];
    if (payload.userId && !target) fail_(ERR.NOT_FOUND, 'ไม่พบผู้ใช้นี้');
    var clash = recs.filter(function (r) { return normalizeEmail_(r.Email) === email && (!target || r._row !== target._row); })[0];
    if (clash) fail_(ERR.CONFLICT, 'อีเมลนี้มีผู้ใช้อื่นใช้อยู่แล้ว');
    // กันผู้ดูแลถอดสิทธิ์ตัวเองจนไม่มีใครเป็นผู้ดูแล
    if (target && String(target.User_ID) === ctx.userId && (roles.indexOf(CONFIG.ROLE.ADMIN) < 0 || !isActive)) {
      fail_(ERR.CONFLICT, 'ถอดสิทธิ์ผู้ดูแลหรือปิดบัญชีของตัวเองไม่ได้');
    }
    var row = { Email: email, Display_Name: name, Roles: roles.join(','), Unit: unit, Is_Active: isActive };
    var userId;
    if (target) {
      row._row = target._row;
      userId = String(target.User_ID);
      t.update([withUpdateAudit_(row, ctx.userId)]);
    } else {
      userId = newId_(CONFIG.ID_PREFIX.USER, 8);
      row.User_ID = userId;
      t.append([withCreateAudit_(row, ctx.userId)]);
    }
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.USER_UPDATE, entity: 'Users', entityId: userId, detail: { roles: roles, active: isActive } }]);
    cacheRemove_(CONFIG.CACHE.KEY.USERS);
    return { userId: userId, message: 'บันทึกผู้ใช้แล้ว' };
  });
}

/* =========================================================
 * ADMIN: นำเข้ารายชื่อจาก Excel (design doc 11)
 * ========================================================= */

/** หาแถวหัวตารางและตำแหน่งคอลัมน์จากข้อความ ไม่ยึดตำแหน่งตายตัว */
function detectRosterColumns_(rows) {
  var headerRow = -1;
  for (var i = 0; i < Math.min(rows.length, 15); i++) {
    if (rows[i].some(function (c) { return /รหัสนักศึกษา|student\s*id/i.test(String(c)); })) { headerRow = i; break; }
  }
  if (headerRow < 0) fail_(ERR.VALIDATION, 'ไม่พบแถวหัวตารางที่มีคำว่า "รหัสนักศึกษา" ตรวจว่าเลือกชีต "รายชื่อสรุปจริง"');
  var hdr = rows[headerRow].map(function (c) { return String(c || '').replace(/\s+/g, ' ').trim(); });
  var col = {};
  hdr.forEach(function (h, i) {
    var x = h.toLowerCase();
    if (!x) return;
    if (col.title === undefined && /คำนำหน้า|title/.test(x)) col.title = i;
    else if (col.studentId === undefined && /รหัสนักศึกษา|student id/.test(x)) col.studentId = i;
    else if (col.fullName === undefined && /ชื่อ.?-?.?สกุล|full name/.test(x) && !/อาจารย์|เจ้าหน้าที่/.test(x)) col.fullName = i;
    else if (col.major === undefined && /สาขา|major/.test(x)) col.major = i;
    else if (col.studentEmail === undefined && /mail cmu|cmu account|อีเมล.*นักศึกษา/.test(x)) col.studentEmail = i;
    else if (col.supEmail === undefined && /(อีเมล|e-?mail|mail)/.test(x) && /(อาจารย์|เจ้าหน้าที่|ผู้มอบหมาย|supervisor)/.test(x)) col.supEmail = i;
    else if (col.supName === undefined && /(อาจารย์|เจ้าหน้าที่|ผู้มอบหมาย|supervisor)/.test(x)) col.supName = i;
  });
  // ไฟล์จริงมีคอลัมน์อีเมลผู้มอบหมายงานที่ไม่มีหัว: หาคอลัมน์ที่ค่าส่วนใหญ่เป็นอีเมลและยังไม่ถูกใช้
  if (col.supEmail === undefined) {
    var used = {};
    Object.keys(col).forEach(function (k) { used[col[k]] = true; });
    var data = rows.slice(headerRow + 1, headerRow + 41);
    var width = rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    for (var c = 0; c < width; c++) {
      if (used[c]) continue;
      var vals = data.map(function (r) { return String(r[c] || '').trim(); }).filter(String);
      if (vals.length && vals.filter(isEmail_).length / vals.length >= 0.6) { col.supEmail = c; break; }
    }
  }
  var need = { studentId: 'รหัสนักศึกษา', fullName: 'ชื่อ-สกุล', supEmail: 'อีเมลผู้มอบหมายงาน', studentEmail: 'Mail CMU Account' };
  var missing = Object.keys(need).filter(function (k) { return col[k] === undefined; }).map(function (k) { return need[k]; });
  if (missing.length) fail_(ERR.VALIDATION, 'ไม่พบคอลัมน์: ' + missing.join(', '));
  return { headerRow: headerRow, col: col };
}

function normalizeTitle_(t) {
  t = String(t || '').trim();
  if (/^นางสาว|^น\.ส\.|ms\.?|miss/i.test(t)) return 'นางสาว';
  if (/^นาง(?!สาว)|mrs\.?/i.test(t)) return 'นาง';
  if (/^นาย|mr\.?/i.test(t)) return 'นาย';
  return '';
}

function matchMajor_(text, majors) {
  // ตรงทั้งคำก่อน ถ้าไม่มีจึงหาชื่อที่อยู่ในข้อความ โดยเลือกชื่อที่ยาวที่สุด
  // ชื่อสั้น (ไม่เกิน 3 ตัว เช่น POL, PA, IR) ต้องตรงทั้งคำเท่านั้น ไม่งั้น "Public Policy" จะไปตรงกับ POL
  var x = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!x) return null;
  var best = null, bestLen = 0;
  for (var i = 0; i < majors.length; i++) {
    var m = majors[i];
    var names = [m.code, m.nameTh, m.nameEn].concat(m.aliases)
      .map(function (s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }).filter(String);
    for (var j = 0; j < names.length; j++) {
      var n = names[j];
      if (x === n) return m;
      if (n.length > 3 && x.indexOf(n) >= 0 && n.length > bestLen) { best = m; bestLen = n.length; }
    }
  }
  return best;
}

/** แยก "ชื่อ นามสกุล" (ตัดคำนำหน้าที่ติดมาด้วย) */
function splitName_(full) {
  var s = String(full || '').replace(/\s+/g, ' ').trim()
    .replace(/^(นางสาว|นาย|นาง|น\.ส\.|mr\.?|ms\.?|mrs\.?|miss)\s*/i, '');
  var i = s.indexOf(' ');
  return i < 0 ? { first: s, last: '' } : { first: s.slice(0, i), last: s.slice(i + 1) };
}

/** สร้างแผนการนำเข้า (ไม่เขียนอะไร) */
function buildImportPlan_(rows) {
  if (!Array.isArray(rows) || !rows.length) fail_(ERR.VALIDATION, 'ไฟล์ไม่มีข้อมูล');
  if (rows.length > CONFIG.LIMIT.IMPORT_ROWS + 20) fail_(ERR.VALIDATION, 'ไฟล์มีแถวมากเกินไป (สูงสุด ' + CONFIG.LIMIT.IMPORT_ROWS + ' คน)');
  rows = rows.map(function (r) { return Array.isArray(r) ? r.map(function (c) { return c === null || c === undefined ? '' : String(c); }) : []; });
  var det = detectRosterColumns_(rows);
  var col = det.col;
  var majors = getMajors_();
  var students = {};
  getStudents_().forEach(function (s) { students[s.studentId] = s; });
  var users = getUsers_();
  var userByEmail = {}, userById = {};
  users.forEach(function (u) { userByEmail[u.email] = u; userById[u.userId] = u; });

  var seen = {};
  var items = [];
  rows.slice(det.headerRow + 1).forEach(function (r, idx) {
    var cell = function (k) { return col[k] === undefined ? '' : String(r[col[k]] || '').trim(); };
    var rawId = cell('studentId');
    var fullName = cell('fullName');
    if (!rawId && !fullName) return; // แถวว่าง
    var problems = [];
    var sid = rawId.replace(/\D/g, '');
    if (sid.length !== 9) problems.push('รหัสนักศึกษาต้องมี 9 หลัก');
    if (seen[sid]) problems.push('รหัสนักศึกษาซ้ำในไฟล์');
    seen[sid] = true;
    var name = splitName_(fullName);
    if (!name.first) problems.push('ไม่มีชื่อ-สกุล');
    var title = normalizeTitle_(cell('title') || fullName);
    var major = matchMajor_(cell('major'), majors);
    if (cell('major') && !major) problems.push('ไม่รู้จักสาขา "' + cell('major') + '"');
    var studentEmail = normalizeEmail_(cell('studentEmail'));
    if (!isEmail_(studentEmail)) problems.push('อีเมล CMU ของนักศึกษาไม่ถูกต้อง');
    var supEmail = normalizeEmail_(cell('supEmail'));
    if (!isEmail_(supEmail)) problems.push('อีเมลผู้มอบหมายงานไม่ถูกต้อง');
    var supName = sanitizeText_(cell('supName')) || supEmail;

    var existing = students[sid];
    var curSup = existing ? userById[existing.supervisorUserId] : null;
    var action = problems.length ? 'fix' : existing ? 'update' : 'new';
    var supervisorChanged = !!(existing && curSup && curSup.email !== supEmail);
    if (action === 'update' && existing.isActive && !supervisorChanged &&
        existing.firstName === name.first && existing.lastName === name.last &&
        existing.title === title && existing.majorCode === (major ? major.code : '') &&
        userById[existing.userId] && userById[existing.userId].email === studentEmail) {
      action = 'same';
    }
    items.push({
      line: det.headerRow + idx + 2, action: action, problems: problems,
      studentId: sid || rawId, title: title, firstName: sanitizeText_(name.first), lastName: sanitizeText_(name.last),
      majorCode: major ? major.code : '', majorName: major ? major.nameTh : cell('major'),
      studentEmail: studentEmail, supEmail: supEmail, supName: supName,
      supervisorChanged: supervisorChanged, previousSupervisor: supervisorChanged ? curSup.displayName : ''
    });
  });

  var inFile = {};
  items.forEach(function (it) { inFile[it.studentId] = true; });
  Object.keys(students).forEach(function (sid) {
    var s = students[sid];
    if (s.isActive && !inFile[sid]) {
      items.push({ line: '', action: 'deactivate', problems: [], studentId: sid, title: s.title, firstName: s.firstName,
        lastName: s.lastName, majorCode: s.majorCode, majorName: '', studentEmail: '', supEmail: '', supName: '',
        supervisorChanged: false, previousSupervisor: '' });
    }
  });

  var counts = { new: 0, update: 0, same: 0, deactivate: 0, fix: 0, supervisorChanged: 0 };
  items.forEach(function (it) { counts[it.action]++; if (it.supervisorChanged) counts.supervisorChanged++; });
  var hash = hmacHex_(JSON.stringify(items.map(function (it) { return [it.action, it.studentId, it.studentEmail, it.supEmail, it.firstName, it.lastName, it.majorCode]; })), 'plan');
  return { items: items, counts: counts, planHash: hash };
}

function adminImportPreview_(ctx, payload) {
  var rows = payload && payload.rows ? payload.rows : readImportSheet_();
  var plan = buildImportPlan_(rows);
  return {
    counts: plan.counts,
    planHash: plan.planHash,
    items: plan.items.map(function (it) {
      return { line: it.line, action: it.action, problems: it.problems, studentId: it.studentId,
        name: (it.title || '') + it.firstName + ' ' + it.lastName, majorName: it.majorName,
        supName: it.supName, supervisorChanged: it.supervisorChanged, previousSupervisor: it.previousSupervisor };
    })
  };
}

function readImportSheet_() {
  var sh = db_().getSheetByName(CONFIG.SHEET.IMPORT);
  if (!sh || sh.getLastRow() < 2) fail_(ERR.VALIDATION, 'ยังไม่มีข้อมูลในแท็บ Import_Roster และไม่ได้เลือกไฟล์');
  return sh.getDataRange().getDisplayValues();
}

/** เขียนจริงตามแผน: แถวที่ "ต้องแก้" ถูกข้ามและรายงานกลับ */
function adminImportCommit_(ctx, payload) {
  var rows = payload && payload.rows ? payload.rows : readImportSheet_();
  if (!payload || !payload.planHash) fail_(ERR.VALIDATION, 'กรุณากดตรวจผลก่อนยืนยันนำเข้า');
  return withLock_(function () {
    cacheClearReference_();
    var plan = buildImportPlan_(rows);
    if (payload.planHash !== plan.planHash) {
      fail_(ERR.CONFLICT, 'ข้อมูลในระบบเปลี่ยนไปตั้งแต่ตรวจครั้งก่อน กรุณากดตรวจผลอีกครั้ง');
    }
    var usersT = table_(CONFIG.SHEET.USERS);
    var studentsT = table_(CONFIG.SHEET.STUDENTS);
    var userRecs = usersT.records();
    var byEmail = {};
    userRecs.forEach(function (r) { byEmail[normalizeEmail_(r.Email)] = r; });
    var studentRecs = {};
    studentsT.records().forEach(function (r) { studentRecs[String(r.Student_ID).trim()] = r; });

    var userInserts = [], userUpdates = {}, stInserts = [], stUpdates = [];
    var pending = {}; // อีเมลที่สร้างในรอบนี้ → User_ID

    function ensureUser(email, name, role) {
      var r = byEmail[email];
      if (r) {
        var roles = String((userUpdates[r._row] && userUpdates[r._row].Roles) || r.Roles || '').split(',').map(function (x) { return x.trim(); }).filter(String);
        var u = userUpdates[r._row] || { _row: r._row };
        var changed = false;
        if (roles.indexOf(role) < 0) { roles.push(role); u.Roles = roles.join(','); changed = true; }
        if (!toBool_(r.Is_Active)) { u.Is_Active = true; changed = true; }
        // ชื่อผู้มอบหมายงาน: เก็บแบบที่ยาวที่สุด (เช่น "ผู้ช่วยศาสตราจารย์ ดร." แทน "ผศ.ดร.")
        if (role === CONFIG.ROLE.SUPERVISOR && name && name.length > String(u.Display_Name || r.Display_Name || '').length) {
          u.Display_Name = name; changed = true;
        }
        if (changed) userUpdates[r._row] = withUpdateAudit_(u, ctx.userId);
        return String(r.User_ID);
      }
      if (pending[email]) {
        var p = pending[email];
        if (String(p.Roles).split(',').indexOf(role) < 0) p.Roles += ',' + role;
        if (role === CONFIG.ROLE.SUPERVISOR && name.length > p.Display_Name.length) p.Display_Name = name;
        return p.User_ID;
      }
      var nu = withCreateAudit_({ User_ID: newId_(CONFIG.ID_PREFIX.USER, 8), Email: email, Display_Name: name || email,
        Roles: role, Unit: '', Is_Active: true }, ctx.userId);
      pending[email] = nu;
      userInserts.push(nu);
      return nu.User_ID;
    }

    var done = { new: 0, update: 0, deactivate: 0, skipped: [] };
    plan.items.forEach(function (it) {
      if (it.action === 'fix') { done.skipped.push({ line: it.line, studentId: it.studentId, problems: it.problems }); return; }
      if (it.action === 'same') return;
      if (it.action === 'deactivate') {
        var dr = studentRecs[it.studentId];
        if (dr) stUpdates.push(withUpdateAudit_({ _row: dr._row, Is_Active: false }, ctx.userId));
        done.deactivate++;
        return;
      }
      var supId = ensureUser(it.supEmail, it.supName, CONFIG.ROLE.SUPERVISOR);
      var taName = (it.title || '') + it.firstName + ' ' + it.lastName;
      var taUserId = ensureUser(it.studentEmail, taName, CONFIG.ROLE.TA);
      var row = { Title: it.title, First_Name: it.firstName, Last_Name: it.lastName, Major_Code: it.majorCode,
        Supervisor_User_ID: supId, User_ID: taUserId, Is_Active: true };
      var ex = studentRecs[it.studentId];
      if (ex) {
        row._row = ex._row;
        stUpdates.push(withUpdateAudit_(row, ctx.userId));
        done.update++;
      } else {
        row.Student_ID = it.studentId;
        stInserts.push(withCreateAudit_(row, ctx.userId));
        done.new++;
      }
    });

    var uu = Object.keys(userUpdates).map(function (k) { return userUpdates[k]; });
    if (uu.length) usersT.update(uu);
    if (userInserts.length) usersT.append(userInserts);
    if (stUpdates.length) studentsT.update(stUpdates);
    if (stInserts.length) studentsT.append(stInserts);
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.IMPORT, entity: 'Students', entityId: '',
      detail: { new: done.new, update: done.update, deactivate: done.deactivate, skipped: done.skipped.length, users: userInserts.length } }]);
    cacheClearReference_();
    return {
      added: done.new, updated: done.update, deactivated: done.deactivate, skipped: done.skipped,
      message: 'นำเข้าแล้ว เพิ่ม ' + done.new + ' คน อัปเดต ' + done.update + ' คน ปิดการใช้งาน ' + done.deactivate + ' คน' +
        (done.skipped.length ? ' ข้าม ' + done.skipped.length + ' แถวที่ต้องแก้' : '')
    };
  });
}

/* =========================================================
 * ADMIN: เริ่มเทอมใหม่ (design doc 9)
 * ========================================================= */

function archive_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(CONFIG.PROP.ARCHIVE_ID);
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.create('TA-Connect · Archive');
  props.setProperty(CONFIG.PROP.ARCHIVE_ID, ss.getId());
  return ss;
}

/**
 * payload: { confirmText: TERM_LABEL ปัจจุบัน (พิมพ์ยืนยัน), newTermLabel }
 * ขั้นตอน: คัดลอกทุกแท็บข้อมูลไป Archive → ตรวจจำนวนแถว → ล้างไฟล์หลัก (เก็บ Settings, Majors, ผู้ดูแล)
 * ถ้าจำนวนแถวไม่ตรง หยุดทันทีและไม่ล้างอะไร
 */
function adminStartNewTerm_(ctx, payload) {
  payload = payload || {};
  var st = getSettings_();
  if (String(payload.confirmText || '').trim() !== st.termLabel) {
    fail_(ERR.VALIDATION, 'พิมพ์ชื่อเทอมปัจจุบัน (' + st.termLabel + ') เพื่อยืนยัน');
  }
  var newLabel = String(payload.newTermLabel || '').trim();
  if (newLabel && !/^[1-3]\/25\d\d$/.test(newLabel)) fail_(ERR.VALIDATION, 'ชื่อเทอมใหม่ต้องเป็นรูปแบบ ภาค/ปี เช่น 1/2570');
  if (newLabel === st.termLabel) fail_(ERR.VALIDATION, 'ชื่อเทอมใหม่ต้องไม่ซ้ำกับเทอมปัจจุบัน');

  return withLock_(function () {
    var ss = db_();
    var arc = archive_();
    var prefix = st.termLabel.replace('/', '-') + '_';
    var names = CONFIG.TERM_DATA_SHEETS.concat([CONFIG.SHEET.USERS, CONFIG.SHEET.SETTINGS]);
    var copied = {};
    names.forEach(function (name) {
      var src = ss.getSheetByName(name);
      var values = src.getDataRange().getValues();
      var tabName = prefix + name;
      var old = arc.getSheetByName(tabName);
      if (old) fail_(ERR.CONFLICT, 'มีสำเนาของเทอม ' + st.termLabel + ' อยู่ใน Archive แล้ว (' + tabName + ') ตรวจก่อนว่าเริ่มเทอมใหม่ไปแล้วหรือยัง');
      var dst = arc.insertSheet(tabName);
      if (values.length && values[0].length) dst.getRange(1, 1, values.length, values[0].length).setValues(values);
      copied[name] = values.length;
    });
    SpreadsheetApp.flush();
    names.forEach(function (name) {
      var n = arc.getSheetByName(prefix + name).getLastRow();
      if (n !== copied[name] && !(copied[name] === 1 && n <= 1)) {
        fail_(ERR.INTERNAL, 'คัดลอก ' + name + ' ไป Archive ไม่ครบ (' + n + '/' + copied[name] + ' แถว) ยังไม่ได้ล้างข้อมูลใด ๆ');
      }
    });

    CONFIG.TERM_DATA_SHEETS.forEach(function (name) {
      if (name === CONFIG.SHEET.SESSIONS) {
        // เก็บ session ของผู้ดูแลไว้ ผู้ดูแลที่กำลังทำงานจะได้ไม่หลุด
        var sT = table_(name);
        var adminIds = {};
        getUsers_().forEach(function (u) { if (u.roles.indexOf(CONFIG.ROLE.ADMIN) >= 0) adminIds[u.userId] = true; });
        sT.replaceAll(sT.records().filter(function (r) { return adminIds[String(r.User_ID)]; }).map(function (r) {
          return { Token_Hash: r.Token_Hash, User_ID: r.User_ID, Expires_At: asIsoDateTime_(r.Expires_At), Created_At: asIsoDateTime_(r.Created_At) };
        }));
      } else {
        table_(name).replaceAll([]);
      }
    });
    // ผู้ใช้: เก็บเฉพาะผู้ดูแล และเหลือบทบาท ADMIN อย่างเดียว ผู้มอบหมายงานและ TA จะกลับมาจากการนำเข้ารอบใหม่
    var uT = table_(CONFIG.SHEET.USERS);
    var admins = uT.records().filter(function (r) {
      return String(r.Roles).split(',').map(function (x) { return x.trim(); }).indexOf(CONFIG.ROLE.ADMIN) >= 0;
    }).map(function (r) {
      var o = {};
      CONFIG.HEADERS.Users.forEach(function (h) { o[h] = r[h]; });
      o.Roles = CONFIG.ROLE.ADMIN;
      return o;
    });
    uT.replaceAll(admins);

    if (newLabel) {
      var sT2 = table_(CONFIG.SHEET.SETTINGS);
      var rec = sT2.records().filter(function (r) { return String(r.Key) === 'TERM_LABEL'; })[0];
      if (rec) sT2.update([{ _row: rec._row, Value: newLabel, Updated_By: ctx.userId, Updated_At: nowIso_() }]);
    }
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.TERM_ROLLOVER, entity: 'Archive', entityId: prefix,
      detail: { from: st.termLabel, to: newLabel || st.termLabel, rows: copied } }]);
    cacheClearReference_();
    return { archivedAs: prefix, rows: copied,
      message: 'เก็บข้อมูลเทอม ' + st.termLabel + ' ไว้ใน Archive แล้ว และล้างข้อมูลเพื่อเริ่มเทอม' + (newLabel ? ' ' + newLabel : 'ใหม่') + ' ขั้นต่อไปคือตั้งวันที่ของช่วงและนำเข้ารายชื่อ' };
  });
}

/* =========================================================
 * ADMIN: สาขาวิชา (ใช้จับคู่ตอนนำเข้า Excel และแสดงบน PDF)
 * ========================================================= */

function adminListMajors_(ctx) {
  var counts = {};
  getStudents_().forEach(function (s) { if (s.isActive) counts[s.majorCode] = (counts[s.majorCode] || 0) + 1; });
  return {
    majors: getMajors_().map(function (m) {
      return { code: m.code, nameTh: m.nameTh, nameEn: m.nameEn, aliases: m.aliases, activeStudents: counts[m.code] || 0 };
    })
  };
}

/**
 * payload: { code, nameTh, nameEn?, aliases?: string[] | 'a|b|c' }
 * รหัสใหม่ = เพิ่ม รหัสเดิม = แก้ (รหัสเปลี่ยนไม่ได้ เพราะ Students อ้างถึง) ไม่มีการลบ ป้องกันข้อมูลเทอมเดิมอ้างหาไม่เจอ
 */
function adminSaveMajor_(ctx, payload) {
  payload = payload || {};
  var problems = {};
  var code = String(payload.code || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(code)) problems.code = 'รหัสสาขาเป็นอักษรอังกฤษหรือตัวเลข 2–10 ตัว เช่น POL';
  var nameTh = sanitizeText_(payload.nameTh);
  if (!nameTh || nameTh.length > CONFIG.LIMIT.NAME_CHARS) problems.nameTh = 'กรอกชื่อสาขาภาษาไทย (ไม่เกิน 120 ตัวอักษร)';
  var nameEn = sanitizeText_(payload.nameEn).slice(0, CONFIG.LIMIT.NAME_CHARS);
  var aliases = (Array.isArray(payload.aliases) ? payload.aliases : String(payload.aliases || '').split(/[|\n]/))
    .map(function (a) { return sanitizeText_(String(a).replace(/\|/g, ' ')); })
    .filter(String);
  if (aliases.join('|').length > 1000) problems.aliases = 'คำที่ใช้จับคู่ยาวรวมเกิน 1,000 ตัวอักษร';
  var keys = Object.keys(problems);
  if (keys.length) fail_(ERR.VALIDATION, problems[keys[0]], { fields: problems });

  return withLock_(function () {
    var t = table_(CONFIG.SHEET.MAJORS);
    var cur = t.records().filter(function (r) { return String(r.Major_Code).trim().toUpperCase() === code; })[0];
    var row = { Name_TH: nameTh, Name_EN: nameEn, Aliases: aliases.join('|') };
    if (cur) {
      row._row = cur._row;
      t.update([withUpdateAudit_(row, ctx.userId)]);
    } else {
      row.Major_Code = code;
      t.append([withCreateAudit_(row, ctx.userId)]);
    }
    auditAppend_([{ by: ctx.userId, action: CONFIG.AUDIT.MAJOR_UPDATE, entity: 'Majors', entityId: code,
      detail: { created: !cur, nameTh: nameTh } }]);
    cacheRemove_(CONFIG.CACHE.KEY.MAJORS);
    return { code: code, created: !cur, message: (cur ? 'แก้' : 'เพิ่ม') + 'สาขา ' + code + ' แล้ว' };
  });
}
