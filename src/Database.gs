/**
 * Database.gs
 * ชั้นอ่านเขียนชีตแบบ batch (BLUEPRINT 5.1)
 * - อ่านทั้งชีตด้วย getValues() ครั้งเดียว แล้วจับคู่คอลัมน์ด้วยชื่อหัวคอลัมน์
 * - เขียนเพิ่มด้วย setValues() ก้อนเดียวต่อครั้ง
 * - แก้หลายแถวด้วยการเขียนช่วงแถวต่อเนื่องที่ครอบทุกแถวที่แก้ ในการเรียก setValues() ครั้งเดียว
 * - ห้ามเรียกฟังก์ชันเขียนนอก withLock_()
 */

var DB_CACHE_ = { ss: null };

function db_() {
  if (DB_CACHE_.ss) return DB_CACHE_.ss;
  var id = PropertiesService.getScriptProperties().getProperty(CONFIG.PROP.DB_ID);
  if (!id) fail_(ERR.SETUP, 'ระบบยังไม่ได้ตั้งค่าฐานข้อมูล กรุณาแจ้งผู้ดูแลระบบ');
  DB_CACHE_.ss = SpreadsheetApp.openById(id);
  return DB_CACHE_.ss;
}

/** ตัวแทนของชีตหนึ่งแท็บ */
function Table_(name, ss) {
  this.name = name;
  this.sheet = (ss || db_()).getSheetByName(name);
  if (!this.sheet) fail_(ERR.SETUP, 'ไม่พบชีต ' + name + ' กรุณาแจ้งผู้ดูแลระบบให้รัน setup()');
  this.headers = null;
  this.col = null;
  this.values = null; // แถวข้อมูล (ไม่รวมหัว) ตามที่อ่านล่าสุด
}

Table_.prototype.load = function () {
  var values = this.sheet.getDataRange().getValues();
  this.headers = (values[0] || []).map(function (h) { return String(h).trim(); });
  this.col = {};
  for (var i = 0; i < this.headers.length; i++) if (this.headers[i]) this.col[this.headers[i]] = i;
  var expected = CONFIG.HEADERS[this.name];
  if (expected) {
    var missing = expected.filter(function (h) { return !(h in this.col); }, this);
    if (missing.length) fail_(ERR.SETUP, 'ชีต ' + this.name + ' ไม่มีคอลัมน์ ' + missing.join(', '));
  }
  this.values = values.slice(1).filter(function (r) {
    return r.some(function (c) { return c !== '' && c !== null; });
  });
  // เก็บเลขแถวจริงไว้ (แถวว่างระหว่างกลางไม่ถูกนับ แต่เลขแถวยังถูกต้อง)
  this.rowNumbers = [];
  var all = values.slice(1);
  for (var r = 0; r < all.length; r++) {
    if (all[r].some(function (c) { return c !== '' && c !== null; })) this.rowNumbers.push(r + 2);
  }
  return this;
};

Table_.prototype.ensureLoaded_ = function () {
  if (!this.values) this.load();
};

/** แถวทั้งหมดเป็น object พร้อม _row (เลขแถวในชีต) */
Table_.prototype.records = function () {
  this.ensureLoaded_();
  var self = this;
  return this.values.map(function (row, i) {
    var o = { _row: self.rowNumbers[i] };
    for (var h in self.col) o[h] = row[self.col[h]];
    return o;
  });
};

Table_.prototype.toRow_ = function (obj, base) {
  var row = base ? base.slice() : this.headers.map(function () { return ''; });
  for (var h in obj) {
    if (h === '_row' || !(h in this.col)) continue;
    row[this.col[h]] = obj[h] === undefined || obj[h] === null ? '' : obj[h];
  }
  return row;
};

/** เพิ่มหลายแถวในการเขียนครั้งเดียว */
Table_.prototype.append = function (objs) {
  this.ensureLoaded_();
  if (!objs.length) return;
  var rows = objs.map(function (o) { return this.toRow_(o); }, this);
  var start = this.sheet.getLastRow() + 1;
  this.sheet.getRange(start, 1, rows.length, this.headers.length).setValues(rows);
  for (var i = 0; i < rows.length; i++) {
    this.values.push(rows[i]);
    this.rowNumbers.push(start + i);
  }
};

/**
 * แก้หลายแถว: objs ต้องมี _row และมีเฉพาะคอลัมน์ที่จะเปลี่ยน
 * เขียนช่วงตั้งแต่แถวแรกถึงแถวสุดท้ายที่แก้ ด้วย setValues() ครั้งเดียว
 */
Table_.prototype.update = function (objs) {
  this.ensureLoaded_();
  if (!objs.length) return;
  var minRow = Infinity, maxRow = 0;
  objs.forEach(function (o) {
    if (!o._row || o._row < 2) fail_(ERR.INTERNAL, 'แก้ข้อมูลไม่ได้ เพราะไม่รู้ตำแหน่งแถว');
    minRow = Math.min(minRow, o._row);
    maxRow = Math.max(maxRow, o._row);
  });
  var block = this.sheet.getRange(minRow, 1, maxRow - minRow + 1, this.headers.length).getValues();
  objs.forEach(function (o) {
    var i = o._row - minRow;
    block[i] = this.toRow_(o, block[i]);
    var vi = this.rowNumbers.indexOf(o._row);
    if (vi >= 0) this.values[vi] = block[i];
  }, this);
  this.sheet.getRange(minRow, 1, block.length, this.headers.length).setValues(block);
};

/** แทนข้อมูลทั้งชีต (ใช้กับ Sessions ตอนล้างรายการหมดอายุ และตอนเริ่มเทอมใหม่) */
Table_.prototype.replaceAll = function (objs) {
  this.ensureLoaded_();
  var last = this.sheet.getLastRow();
  if (last > 1) this.sheet.getRange(2, 1, last - 1, this.headers.length).clearContent();
  this.values = [];
  this.rowNumbers = [];
  if (objs.length) {
    var rows = objs.map(function (o) { return this.toRow_(o); }, this);
    this.sheet.getRange(2, 1, rows.length, this.headers.length).setValues(rows);
    this.values = rows;
    this.rowNumbers = rows.map(function (_, i) { return i + 2; });
  }
};

function table_(name) {
  return new Table_(name);
}

/** เติมคอลัมน์ audit ตอนสร้าง */
function withCreateAudit_(obj, userId) {
  var now = nowIso_();
  obj.Created_By = userId; obj.Created_At = now;
  obj.Updated_By = userId; obj.Updated_At = now;
  return obj;
}

/** เติมคอลัมน์ audit ตอนแก้ */
function withUpdateAudit_(obj, userId) {
  obj.Updated_By = userId; obj.Updated_At = nowIso_();
  return obj;
}

/* ---------- Repository ของข้อมูลอ้างอิง (อ่านผ่าน cache) ---------- */

function loadSettingsMap_() {
  return cached_(CONFIG.CACHE.KEY.SETTINGS, function () {
    var map = {};
    table_(CONFIG.SHEET.SETTINGS).records().forEach(function (r) {
      var key = String(r.Key).trim();
      if (key) map[key] = r.Value instanceof Date ? asIsoDate_(r.Value) : String(r.Value);
    });
    return map;
  });
}

/** Settings ในรูปที่โค้ดใช้งานได้ทันที */
function getSettings_() {
  var m = loadSettingsMap_();
  var d = CONFIG.DEFAULT_SETTINGS;
  var get = function (k) { return unescapeFormula_(k in m && m[k] !== '' ? m[k] : (d[k] || '')); };
  return {
    appTitle: get('APP_TITLE'),
    facultyName: get('FACULTY_NAME'),
    termLabel: get('TERM_LABEL'),
    termStart: asIsoDate_(get('TERM_START')),
    termEnd: asIsoDate_(get('TERM_END')),
    rounds: {
      1: { no: 1, start: asIsoDate_(get('R1_START')), end: asIsoDate_(get('R1_END')) },
      2: { no: 2, start: asIsoDate_(get('R2_START')), end: asIsoDate_(get('R2_END')) }
    },
    targetMinutes: toInt_(get('TARGET_MINUTES'), 4800),
    pdfNotes: String(get('PDF_NOTES')).split('\n').filter(function (s) { return s.trim(); }),
    mailSenderName: get('MAIL_SENDER_NAME'),
    mailReplyTo: unescapeFormula_(m.MAIL_REPLY_TO || ''),
    otpTtlMin: toInt_(get('OTP_TTL_MIN'), 10),
    otpMaxTries: toInt_(get('OTP_MAX_TRIES'), 5),
    otpResendSec: toInt_(get('OTP_RESEND_SEC'), 60),
    sessionDays: toInt_(get('SESSION_DAYS'), 7),
    pilotSheetId: m.PILOT_SHEET_ID || '',
    pilotTab: get('PILOT_TAB'),
    taskMaxWords: toInt_(get('TASK_MAX_WORDS'), 1000),
    taskMaxChars: toInt_(get('TASK_MAX_CHARS'), 8000),
    doneForMaxChars: toInt_(get('DONE_FOR_MAX_CHARS'), 120),
    raw: m
  };
}

function getUsers_() {
  return cached_(CONFIG.CACHE.KEY.USERS, function () {
    return table_(CONFIG.SHEET.USERS).records().map(function (r) {
      return {
        userId: String(r.User_ID),
        email: normalizeEmail_(r.Email),
        displayName: unescapeFormula_(r.Display_Name),
        roles: String(r.Roles || '').split(',').map(function (s) { return s.trim().toUpperCase(); }).filter(String),
        unit: unescapeFormula_(r.Unit),
        isActive: toBool_(r.Is_Active)
      };
    });
  });
}

function findUserById_(userId) {
  var users = getUsers_();
  for (var i = 0; i < users.length; i++) if (users[i].userId === userId) return users[i];
  return null;
}

function findUserByEmail_(email) {
  email = normalizeEmail_(email);
  var users = getUsers_();
  for (var i = 0; i < users.length; i++) if (users[i].email === email) return users[i];
  return null;
}

function getMajors_() {
  return cached_(CONFIG.CACHE.KEY.MAJORS, function () {
    return table_(CONFIG.SHEET.MAJORS).records().map(function (r) {
      return {
        code: String(r.Major_Code).trim(),
        nameTh: unescapeFormula_(r.Name_TH),
        nameEn: unescapeFormula_(r.Name_EN),
        aliases: String(r.Aliases || '').split('|').map(function (s) { return unescapeFormula_(s.trim()); }).filter(String)
      };
    });
  });
}

function getStudents_() {
  return cached_(CONFIG.CACHE.KEY.STUDENTS, function () {
    return table_(CONFIG.SHEET.STUDENTS).records().map(studentFromRecord_);
  });
}

function studentFromRecord_(r) {
  return {
    studentId: String(r.Student_ID).trim(),
    userId: String(r.User_ID || ''),
    title: String(r.Title || ''),
    firstName: unescapeFormula_(r.First_Name),
    lastName: unescapeFormula_(r.Last_Name),
    majorCode: String(r.Major_Code || ''),
    supervisorUserId: String(r.Supervisor_User_ID || ''),
    isActive: r.Is_Active === '' || r.Is_Active === undefined ? true : toBool_(r.Is_Active)
  };
}

function findStudentById_(studentId) {
  var list = getStudents_();
  for (var i = 0; i < list.length; i++) if (list[i].studentId === studentId) return list[i];
  return null;
}

function findStudentByUserId_(userId) {
  var list = getStudents_();
  for (var i = 0; i < list.length; i++) if (list[i].userId === userId && list[i].isActive) return list[i];
  return null;
}

/* ---------- งานและสถานะรอบ (ไม่ cache เพราะเปลี่ยนบ่อย) ---------- */

function logFromRecord_(r) {
  return {
    _row: r._row,
    logId: String(r.Log_ID),
    studentId: String(r.Student_ID).trim(),
    workDate: asIsoDate_(r.Work_Date),
    roundNo: toInt_(r.Round_No, 0),
    task: unescapeFormula_(r.Task),
    doneFor: unescapeFormula_(r.Done_For),
    minutes: toInt_(r.Minutes, 0),
    isDeleted: toBool_(r.Is_Deleted),
    createdAt: asIsoDateTime_(r.Created_At),
    updatedAt: asIsoDateTime_(r.Updated_At)
  };
}

function roundFromRecord_(r) {
  return {
    _row: r._row,
    studentId: String(r.Student_ID).trim(),
    roundNo: toInt_(r.Round_No, 0),
    status: String(r.Status || CONFIG.ROUND_STATUS.OPEN),
    versionNo: toInt_(r.Version_No, 0),
    confirmedAt: asIsoDateTime_(r.Confirmed_At),
    isLate: toBool_(r.Is_Late),
    lastUpdatedAt: asIsoDateTime_(r.Last_Updated_At),
    snapshotMinutes: toInt_(r.Snapshot_Minutes, 0),
    uploadedMarked: toBool_(r.Uploaded_Marked),
    uploadedMarkedAt: asIsoDateTime_(r.Uploaded_Marked_At)
  };
}

/** งานที่ยังไม่ถูกลบ จัดกลุ่มตามรหัสนักศึกษา */
function logsByStudent_(logsTable) {
  var out = {};
  (logsTable || table_(CONFIG.SHEET.LOGS)).records().forEach(function (r) {
    var l = logFromRecord_(r);
    if (l.isDeleted) return;
    (out[l.studentId] = out[l.studentId] || []).push(l);
  });
  return out;
}

/** สถานะรอบ: map[studentId][roundNo] */
function roundsByStudent_(roundsTable) {
  var out = {};
  (roundsTable || table_(CONFIG.SHEET.ROUNDS)).records().forEach(function (r) {
    var s = roundFromRecord_(r);
    (out[s.studentId] = out[s.studentId] || {})[s.roundNo] = s;
  });
  return out;
}

/* ---------- Audit ---------- */

/** เขียน Audit_Log หลายรายการในครั้งเดียว (เรียกภายใน lock) */
function auditAppend_(entries) {
  if (!entries.length) return;
  var now = nowIso_();
  table_(CONFIG.SHEET.AUDIT).append(entries.map(function (e) {
    return {
      Audit_ID: newId_(CONFIG.ID_PREFIX.AUDIT, 10),
      At: now,
      By_User_ID: e.by || '',
      Action: e.action,
      Entity: e.entity || '',
      Entity_ID: e.entityId || '',
      Detail: compactJson_(e.detail || {}, CONFIG.LIMIT.AUDIT_DETAIL_CHARS)
    };
  }));
}
