/**
 * ทดสอบส่วนหลังบ้าน TA-Connect บนเครื่อง: node --test tests/
 * ใช้ตัวจำลองใน gas-mock.js แทนบริการของ Google
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeEnv } = require('./gas-mock');

/* ---------- ตัวช่วย ---------- */

const pad = n => String(n).padStart(2, '0');
function isoDay(offset) {
  const d = new Date(Date.now() + 7 * 3600e3 + offset * 86400e3); // วันตามเวลาไทย
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
const TODAY = isoDay(0);
const DATES = {
  TERM_START: isoDay(-60), TERM_END: isoDay(40),
  R1_START: isoDay(-60), R1_END: isoDay(-10),
  R2_START: isoDay(-11), R2_END: isoDay(40)
};

const ROSTER_HEADER = ['ลำดับที่', 'คำนำหน้า \n(Title)', "ชื่อ-สกุล ของนักศึกษา \n(Student's Full Name)", 'รหัสนักศึกษา (Student ID)',
  'สาขาวิชา (Major)', 'ชื่ออาจารย์/เจ้าหน้าที่', '', 'หมายเลขโทรศัพท์มือถือ (Mobile Phone Number)', 'ID LINE', 'Mail CMU Account'];
function rosterRow(no, title, name, sid, major, supName, supEmail, mail) {
  return [no, title, name, sid, major, supName, supEmail, '0800000000', 'line', mail];
}
const ROSTER = [
  ['ตารางสรุปทุนนักศึกษาช่วยงาน ภาค 2/2569'],
  ROSTER_HEADER,
  rosterRow(1, 'นาย (Mr.)', 'ทดสอบ หนึ่ง', '660610901', 'รัฐศาสตร์', 'ผศ.ดร.อาจารย์ เอ', 'sup.a@cmu.ac.th', 'ta.one@cmu.ac.th'),
  rosterRow(2, 'นางสาว (Ms.)', 'ทดสอบ สอง', 660610902, 'สาขาวิชารัฐประศาสนศาสตร์', 'ผู้ช่วยศาสตราจารย์ ดร.อาจารย์ เอ', 'SUP.A@cmu.ac.th', 'ta.two@cmu.ac.th'),
  rosterRow(3, 'น.ส.', 'ทดสอบ สาม', '660610903', 'IR', 'เจ้าหน้าที่ บี', 'sup.b@cmu.ac.th', 'ta.three@cmu.ac.th'),
  rosterRow(4, 'นาย', 'พิมพ์ ผิด', '66061091', 'รัฐศาสตร์', 'เจ้าหน้าที่ บี', 'sup.b@cmu.ac.th', 'ta.bad@cmu.ac.th')
];

// google.script.run ส่งข้อมูลผ่าน JSON จึงจำลองแบบเดียวกัน (และจับได้ถ้าคืนค่าที่ serialize ไม่ได้)
function call(env, action, token, payload) {
  return JSON.parse(JSON.stringify(env.ctx.api({ action, token, payload })));
}
function ok(res) {
  assert.equal(res.ok, true, res.error && `${res.error.code}: ${res.error.message}`);
  return res.data;
}
function err(res, code) {
  assert.equal(res.ok, false, 'expected an error');
  if (code) assert.equal(res.error.code, code, res.error.message);
  return res.error;
}

function login(env, email) {
  // ล้างตัวกันขอซ้ำ เพื่อให้ทดสอบหลายคนต่อกันได้
  for (const k of [...env.cache.keys()]) if (k.startsWith('tc:otpsent:')) env.cache.delete(k);
  const before = env.stats.mails.length;
  ok(call(env, 'auth.requestOtp', '', { email }));
  const mail = env.stats.mails[before];
  assert.ok(mail, 'OTP mail should be sent to ' + email);
  const code = mail.subject.match(/(\d{6})$/)[1];
  return ok(call(env, 'auth.verifyOtp', '', { email, code })).token;
}

/** ระบบพร้อมใช้: setup, ผู้ดูแล, วันที่รอบรอบวันนี้, นำเข้ารายชื่อ */
function bootstrap() {
  const env = makeEnv();
  env.ctx.setup();
  env.ctx.setupAdmin('admin@cmu.ac.th', 'ผู้ดูแล ทดสอบ');
  const admin = login(env, 'admin@cmu.ac.th');
  ok(call(env, 'admin.saveSettings', admin, DATES));
  const prev = ok(call(env, 'admin.importPreview', admin, { rows: ROSTER }));
  ok(call(env, 'admin.importCommit', admin, { rows: ROSTER, planHash: prev.planHash }));
  return { env, admin };
}

function logPayload(over) {
  return Object.assign({ roundNo: 2, workDate: TODAY, task: 'จัดเตรียมเอกสารประกอบการสอน', doneFor: '', hours: 2, mins: 30 }, over);
}

/* ---------- โหลดไฟล์และ setup ---------- */

test('ไฟล์ .gs โหลดได้ทุกลำดับ และ setup รันซ้ำได้โดยไม่ซ้ำข้อมูล', () => {
  const env = makeEnv();
  env.ctx.setup();
  env.ctx.setup();
  const ss = [...env.books.values()][0];
  for (const n of ['Settings', 'Users', 'Majors', 'Students', 'Work_Logs', 'Round_Status', 'Sessions', 'Audit_Log', 'Import_Roster']) {
    assert.ok(ss.getSheetByName(n), 'missing sheet ' + n);
  }
  assert.equal(ss.getSheetByName('Sheet1'), null);
  const keys = ss.getSheetByName('Settings').data.slice(1).map(r => r[0]);
  assert.equal(new Set(keys).size, keys.length, 'Settings keys duplicated');
  assert.equal(ss.getSheetByName('Majors').data.length, 4);
  assert.ok(env.props.get('SESSION_SECRET').length >= 64);
});

test('setupAdmin ไม่ใส่อีเมล (กด Run ในหน้าแก้ไข) เพิ่มเจ้าของสคริปต์เป็นผู้ดูแล', () => {
  const env = makeEnv();
  env.ctx.setup();
  env.ctx.setupAdmin();
  const admin = login(env, 'owner@cmu.ac.th');
  assert.deepEqual(ok(call(env, 'me', admin)).roles, ['ADMIN']);
});

test('setup และ setupAdmin เรียกผ่านเว็บโดยคนอื่นไม่ได้', () => {
  const env = makeEnv({ activeUser: '' });
  assert.throws(() => env.ctx.setup(), /เจ้าของสคริปต์/);
  assert.throws(() => env.ctx.setupAdmin('x@y.com', 'x'), /เจ้าของสคริปต์/);
});

/* ---------- เข้าสู่ระบบ ---------- */

test('ขอ OTP ด้วยอีเมลที่ไม่มีในระบบ ได้คำตอบเหมือนกันแต่ไม่ส่งอีเมล', () => {
  const { env } = bootstrap();
  const n = env.stats.mails.length;
  const a = ok(call(env, 'auth.requestOtp', '', { email: 'nobody@cmu.ac.th' }));
  for (const k of [...env.cache.keys()]) if (k.startsWith('tc:otpsent:')) env.cache.delete(k);
  const b = ok(call(env, 'auth.requestOtp', '', { email: 'ta.one@cmu.ac.th' }));
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  assert.equal(a.sent, true);
  assert.equal(env.stats.mails.length, n + 1);
  assert.equal(env.stats.mails[n].to, 'ta.one@cmu.ac.th');
});

test('ขอ OTP ถี่เกินไปถูกบล็อก ใส่รหัสผิดเกินกำหนดต้องขอใหม่', () => {
  const { env } = bootstrap();
  ok(call(env, 'auth.requestOtp', '', { email: 'ta.one@cmu.ac.th' }));
  err(call(env, 'auth.requestOtp', '', { email: 'ta.one@cmu.ac.th' }), 'RATE_LIMIT');
  const real = env.stats.mails.at(-1).subject.match(/(\d{6})$/)[1];
  const wrong = real === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) assert.match(err(call(env, 'auth.verifyOtp', '', { email: 'ta.one@cmu.ac.th', code: wrong }), 'AUTH').message, /ลองได้อีก/);
  assert.match(err(call(env, 'auth.verifyOtp', '', { email: 'ta.one@cmu.ac.th', code: wrong }), 'AUTH').message, /เกินจำนวนครั้ง/);
  err(call(env, 'auth.verifyOtp', '', { email: 'ta.one@cmu.ac.th', code: real }), 'AUTH');
});

test('OTP ใช้ได้ครั้งเดียว ไม่เก็บ token จริงในชีต และ logout แล้ว token ใช้ไม่ได้', () => {
  const { env } = bootstrap();
  ok(call(env, 'auth.requestOtp', '', { email: 'ta.one@cmu.ac.th' }));
  const code = env.stats.mails.at(-1).subject.match(/(\d{6})$/)[1];
  const res = ok(call(env, 'auth.verifyOtp', '', { email: 'TA.One@cmu.ac.th ', code }));
  assert.equal(res.me.studentId, '660610901');
  assert.equal(res.me.userId, undefined, 'internal User_ID must not leak');
  err(call(env, 'auth.verifyOtp', '', { email: 'ta.one@cmu.ac.th', code }), 'AUTH');
  const ss = [...env.books.values()][0];
  const stored = ss.getSheetByName('Sessions').data.flat().map(String);
  assert.ok(!stored.includes(res.token), 'raw token stored in sheet');
  ok(call(env, 'me', res.token));
  ok(call(env, 'auth.logout', res.token));
  err(call(env, 'me', res.token), 'AUTH');
});

test('ไม่มี token หรือ token ปลอม เรียกฟังก์ชันที่ต้องเข้าสู่ระบบไม่ได้', () => {
  const { env } = bootstrap();
  err(call(env, 'ta.home', ''), 'AUTH');
  err(call(env, 'ta.home', 'f'.repeat(64)), 'AUTH');
  err(call(env, 'admin.summary', undefined), 'AUTH');
});

/* ---------- ซองคำตอบ ---------- */

test('คำสั่งที่ไม่รู้จักและข้อผิดพลาดภายในไม่เผยรายละเอียด', () => {
  const { env, admin } = bootstrap();
  err(call(env, 'setupAdmin', admin), 'NOT_FOUND');
  err(call(env, '__proto__', admin), 'NOT_FOUND');
  env.ctx.getUsers_ = () => { throw new Error('secret internal detail'); };
  env.cache.clear();
  const e = err(call(env, 'admin.users', admin), 'INTERNAL');
  assert.ok(!/secret internal/.test(e.message));
  assert.match(e.message, /รหัส \d{12}-/);
});

/* ---------- RBAC ---------- */

test('สิทธิ์ตามบทบาท: TA เรียกของผู้ดูแลไม่ได้ ผู้มอบหมายงานเห็นเฉพาะ TA ของตัวเอง', () => {
  const { env } = bootstrap();
  const ta1 = login(env, 'ta.one@cmu.ac.th');
  const supA = login(env, 'sup.a@cmu.ac.th');
  const supB = login(env, 'sup.b@cmu.ac.th');
  err(call(env, 'admin.summary', ta1), 'FORBIDDEN');
  err(call(env, 'sup.tas', ta1), 'FORBIDDEN');
  err(call(env, 'ta.home', supA), 'FORBIDDEN');

  const a = ok(call(env, 'sup.tas', supA));
  assert.deepEqual(a.tas.map(t => t.studentId).sort(), ['660610901', '660610902']);
  const b = ok(call(env, 'sup.tas', supB));
  assert.deepEqual(b.tas.map(t => t.studentId), ['660610903']);
  ok(call(env, 'sup.ta', supA, { studentId: '660610901' }));
  err(call(env, 'sup.ta', supB, { studentId: '660610901' }), 'NOT_FOUND');
});

test('TA แก้หรือลบงานของคนอื่นไม่ได้ แม้รู้ Log_ID', () => {
  const { env } = bootstrap();
  const ta1 = login(env, 'ta.one@cmu.ac.th');
  const ta2 = login(env, 'ta.two@cmu.ac.th');
  const saved = ok(call(env, 'ta.saveLog', ta1, logPayload()));
  err(call(env, 'ta.saveLog', ta2, logPayload({ logId: saved.logId, task: 'แอบแก้' })), 'NOT_FOUND');
  err(call(env, 'ta.deleteLog', ta2, { logId: saved.logId }), 'NOT_FOUND');
  // TA คนที่ 2 พิมพ์ PDF ของคนที่ 1 ไม่ได้
  ok(call(env, 'ta.confirmRound', ta1, { roundNo: 2 }));
  err(call(env, 'print.data', ta2, { kind: 'round', roundNo: 2, studentId: '660610901' }), 'NOT_FOUND');
});

/* ---------- ลงงาน ---------- */

test('ตรวจข้อมูลงาน: วันอนาคต นอกช่วง เวลา และความยาว', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  const cases = [
    [{ workDate: isoDay(1) }, /ล่วงหน้า/],
    [{ workDate: 'not-a-date' }, /เลือกวันที่/],
    [{ workDate: isoDay(-61), roundNo: 1 }, /ภาคการศึกษา/],
    [{ workDate: isoDay(-30), roundNo: 2 }, /นอกช่วงที่ 2/],
    [{ roundNo: 3 }, /ช่วงที่ 1 หรือ 2/],
    [{ hours: 0, mins: 0 }, /อย่างน้อย 1 นาที/],
    [{ hours: 25, mins: 0 }, /0 ถึง 24/],
    [{ hours: 24, mins: 30 }, /ไม่เกิน 24 ชั่วโมง/],
    [{ hours: 1.5, mins: 0 }, /จำนวนเต็ม/],
    [{ mins: 60 }, /0 ถึง 59/],
    [{ task: '   ' }, /กรอกภาระงาน/],
    [{ task: 'คำ '.repeat(1001) }, /1,000 คำ/],
    [{ doneFor: 'ก'.repeat(121) }, /120/]
  ];
  for (const [over, re] of cases) {
    const e = err(call(env, 'ta.saveLog', ta, logPayload(over)), 'VALIDATION');
    assert.match(e.message, re, JSON.stringify(over));
    assert.ok(e.details && e.details.fields);
  }
});

test('วันที่ซ้อนกันของสองช่วงลงได้ทั้งสองช่วง', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  ok(call(env, 'ta.saveLog', ta, logPayload({ workDate: isoDay(-10), roundNo: 1 })));
  ok(call(env, 'ta.saveLog', ta, logPayload({ workDate: isoDay(-10), roundNo: 2 })));
});

test('กัน formula injection: เก็บแบบมี \' นำหน้า แต่ส่งกลับเป็นข้อความเดิม', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  const evil = '=IMPORTXML("http://evil","//a")';
  ok(call(env, 'ta.saveLog', ta, logPayload({ task: evil, doneFor: '+cmd' })));
  const ss = [...env.books.values()][0];
  const cells = ss.getSheetByName('Work_Logs').data.flat().map(String);
  assert.ok(!cells.some(c => c.startsWith('#FORMULA')), 'formula reached the sheet');
  assert.ok(cells.includes("'" + evil));
  const logs = ok(call(env, 'ta.logs', ta, {})).logs;
  assert.equal(logs[0].task, evil);
  assert.equal(logs[0].doneFor, '+cmd');
});

test('บันทึก แก้ ลบ แล้วยอดรวมและเวลาอัปเดตถูกต้อง', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  const a = ok(call(env, 'ta.saveLog', ta, logPayload({ hours: 2, mins: 30 })));
  assert.equal(a.created, true);
  assert.match(a.logId, /^LOG-[A-Z2-9]{10}$/);
  ok(call(env, 'ta.saveLog', ta, logPayload({ hours: 1, mins: 15, workDate: isoDay(-1) })));
  ok(call(env, 'ta.saveLog', ta, logPayload({ logId: a.logId, hours: 3, mins: 0 })));
  let home = ok(call(env, 'ta.home', ta));
  assert.equal(home.rounds[1].minutes, 255);
  assert.equal(home.totals.totalText, '4 ชม. 15 นาที');
  assert.equal(home.totals.remainingMinutes, 4800 - 255);
  assert.match(home.rounds[1].lastUpdatedText, /^\d{1,2} \S+ \d{4} \d{2}:\d{2} น\.$/);
  ok(call(env, 'ta.deleteLog', ta, { logId: a.logId }));
  home = ok(call(env, 'ta.home', ta));
  assert.equal(home.rounds[1].minutes, 75);
  // ลบแบบ soft delete: แถวยังอยู่
  const ss = [...env.books.values()][0];
  assert.equal(ss.getSheetByName('Work_Logs').getLastRow(), 3);
  // วันที่ยังเป็นข้อความ (คอลัมน์ Plain text) ไม่ถูกแปลงเป็น Date
  assert.equal(typeof ss.getSheetByName('Work_Logs').data[1][2], 'string');
});

/* ---------- ยืนยันรอบ ---------- */

test('ยืนยันรอบ: ล็อกการแก้ ยกเลิกแล้วฉบับเพิ่ม ติ๊กอัปโหลดถูกล้าง และ PDF ตรงกับยอด', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  err(call(env, 'ta.confirmRound', ta, { roundNo: 2 }), 'CONFLICT'); // ไม่มีงาน
  const a = ok(call(env, 'ta.saveLog', ta, logPayload()));
  err(call(env, 'print.data', ta, { kind: 'round', roundNo: 2 }), 'CONFLICT');
  const c1 = ok(call(env, 'ta.confirmRound', ta, { roundNo: 2 }));
  assert.equal(c1.versionNo, 1);
  assert.equal(c1.isLate, false);
  err(call(env, 'ta.confirmRound', ta, { roundNo: 2 }), 'CONFLICT');
  err(call(env, 'ta.saveLog', ta, logPayload()), 'CONFLICT');
  err(call(env, 'ta.saveLog', ta, logPayload({ logId: a.logId, hours: 5 })), 'CONFLICT');
  err(call(env, 'ta.deleteLog', ta, { logId: a.logId }), 'CONFLICT');
  // ย้ายงานจากรอบที่ยืนยันแล้วไปรอบอื่นก็ไม่ได้
  err(call(env, 'ta.saveLog', ta, logPayload({ logId: a.logId, roundNo: 1, workDate: isoDay(-20) })), 'CONFLICT');

  ok(call(env, 'ta.markUploaded', ta, { roundNo: 2, uploaded: true }));
  let home = ok(call(env, 'ta.home', ta));
  assert.equal(home.rounds[1].uploadedMarked, true);
  assert.equal(home.warnings.length, 0);

  const pdf = ok(call(env, 'print.data', ta, { kind: 'round', roundNo: 2 }));
  assert.equal(pdf.refCode, 'R2-660610901-v1');
  assert.equal(pdf.totalText, '2 ชม. 30 น.');
  assert.equal(pdf.rows.length, 1);
  assert.equal(pdf.notes.length, 3);
  assert.equal(pdf.supervisorName, 'ผู้ช่วยศาสตราจารย์ ดร.อาจารย์ เอ');

  ok(call(env, 'ta.cancelRound', ta, { roundNo: 2 }));
  home = ok(call(env, 'ta.home', ta));
  assert.equal(home.rounds[1].uploadedMarked, false);
  assert.equal(home.rounds[1].needsReconfirm, true);
  assert.ok(home.warnings.some(w => w.kind === 'reconfirm'));
  ok(call(env, 'ta.saveLog', ta, logPayload({ logId: a.logId, hours: 4, mins: 0 })));
  const c2 = ok(call(env, 'ta.confirmRound', ta, { roundNo: 2 }));
  assert.equal(c2.versionNo, 2);
  assert.equal(c2.replacesSigned, true);
  assert.equal(ok(call(env, 'print.data', ta, { kind: 'round', roundNo: 2 })).refCode, 'R2-660610901-v2');
  home = ok(call(env, 'ta.home', ta));
  assert.ok(home.warnings.some(w => w.kind === 'upload'));
});

test('ยืนยันหลังวันสิ้นสุดช่วงได้ แต่ติดป้ายยืนยันหลังกำหนด และ PDF ภาพรวมต้องยืนยันช่วงที่ 2 ก่อน', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  ok(call(env, 'ta.saveLog', ta, logPayload({ roundNo: 1, workDate: isoDay(-20) })));
  assert.equal(ok(call(env, 'ta.confirmRound', ta, { roundNo: 1 })).isLate, true);
  err(call(env, 'print.data', ta, { kind: 'term' }), 'CONFLICT');
  ok(call(env, 'ta.saveLog', ta, logPayload({ doneFor: 'งานกิจการนักศึกษา' })));
  ok(call(env, 'ta.confirmRound', ta, { roundNo: 2 }));
  const term = ok(call(env, 'print.data', ta, { kind: 'term' }));
  assert.equal(term.totals.totalMinutes, 300);
  assert.equal(term.workDays, 2);
  assert.equal(term.byDoneFor.length, 2);
  assert.equal(term.rows[0].workDate <= term.rows[1].workDate, true);
});

/* ---------- ผู้ดูแล: นำเข้า ---------- */

test('นำเข้ารายชื่อ: หาหัวตาราง คอลัมน์อีเมลที่ไม่มีหัว คำนำหน้า สาขา และแถวที่ต้องแก้', () => {
  const env = makeEnv();
  env.ctx.setup();
  env.ctx.setupAdmin('admin@cmu.ac.th', 'ผู้ดูแล');
  const admin = login(env, 'admin@cmu.ac.th');
  const p = ok(call(env, 'admin.importPreview', admin, { rows: ROSTER }));
  assert.deepEqual(p.counts, { new: 3, update: 0, same: 0, deactivate: 0, fix: 1, supervisorChanged: 0 });
  const bad = p.items.find(i => i.action === 'fix');
  assert.equal(bad.studentId, '66061091');
  assert.match(bad.problems[0], /9 หลัก/);
  const two = p.items.find(i => i.studentId === '660610902');
  assert.equal(two.name, 'นางสาวทดสอบ สอง');
  assert.equal(two.majorName, 'รัฐประศาสนศาสตร์');
  assert.equal(p.items.find(i => i.studentId === '660610903').name.startsWith('นางสาว'), true);

  const res = ok(call(env, 'admin.importCommit', admin, { rows: ROSTER, planHash: p.planHash }));
  assert.equal(res.added, 3);
  assert.equal(res.skipped.length, 1);
  const users = ok(call(env, 'admin.users', admin)).users;
  const supA = users.filter(u => u.email === 'sup.a@cmu.ac.th');
  assert.equal(supA.length, 1, 'supervisor email matched case-insensitively');
  assert.equal(supA[0].displayName, 'ผู้ช่วยศาสตราจารย์ ดร.อาจารย์ เอ', 'longest name kept');
  assert.deepEqual(supA[0].roles, ['SUPERVISOR']);
  assert.equal(users.find(u => u.email === 'ta.one@cmu.ac.th').studentId, '660610901');
  // ไม่เก็บเบอร์โทรและ LINE
  const ss = [...env.books.values()][0];
  const all = ss.sheets.filter(s => s.name !== 'Import_Roster').flatMap(s => s.data.flat()).map(String);
  assert.ok(!all.includes('0800000000') && !all.includes('line'));
});

test('นำเข้าซ้ำกลางเทอม: อัปเดต เปลี่ยนผู้มอบหมาย ปิดการใช้งาน และงานเดิมไม่หาย', () => {
  const { env, admin } = bootstrap();
  const ta1 = login(env, 'ta.one@cmu.ac.th');
  ok(call(env, 'ta.saveLog', ta1, logPayload()));
  const roster2 = [ROSTER[0], ROSTER[1],
    rosterRow(1, 'นาย', 'ทดสอบ หนึ่ง', '660610901', 'รัฐศาสตร์', 'เจ้าหน้าที่ บี', 'sup.b@cmu.ac.th', 'ta.one@cmu.ac.th'),
    rosterRow(2, 'นางสาว', 'ทดสอบ สอง', '660610902', 'รัฐประศาสนศาสตร์', 'ผศ.ดร.อาจารย์ เอ', 'sup.a@cmu.ac.th', 'ta.two@cmu.ac.th')];
  const p = ok(call(env, 'admin.importPreview', admin, { rows: roster2 }));
  assert.equal(p.counts.update, 1);
  assert.equal(p.counts.same, 1);
  assert.equal(p.counts.deactivate, 1);
  assert.equal(p.counts.supervisorChanged, 1);
  // ข้อมูลเปลี่ยนระหว่างตรวจกับยืนยัน
  err(call(env, 'admin.importCommit', admin, { rows: roster2, planHash: 'stale' }), 'CONFLICT');
  err(call(env, 'admin.importCommit', admin, { rows: roster2 }), 'VALIDATION');
  ok(call(env, 'admin.importCommit', admin, { rows: roster2, planHash: p.planHash }));
  const supB = login(env, 'sup.b@cmu.ac.th');
  const tas = ok(call(env, 'sup.tas', supB)).tas;
  assert.deepEqual(tas.map(t => t.studentId), ['660610901']);
  assert.equal(tas[0].totals.totalMinutes, 150, 'new supervisor sees existing work');
  // TA ที่ถูกปิดใช้งานเข้าใช้ส่วนของ TA ไม่ได้
  const ta3 = login(env, 'ta.three@cmu.ac.th');
  err(call(env, 'ta.home', ta3), 'FORBIDDEN');
});

/* ---------- ผู้ดูแล: สรุป ส่งออก ตั้งค่า ---------- */

test('ตารางสรุปและไฟล์ส่งออกใช้หัวตารางที่แอปตรวจสอบชั่วโมงอ่านได้', () => {
  const { env, admin } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  ok(call(env, 'ta.saveLog', ta, logPayload({ roundNo: 1, workDate: isoDay(-20), hours: 8, mins: 15 })));
  ok(call(env, 'ta.saveLog', ta, logPayload({ hours: 1, mins: 20 })));
  const s = ok(call(env, 'admin.summary', admin, {}));
  assert.equal(s.count, 3);
  assert.deepEqual(s.rows.map(r => r.no), [1, 2, 3]);
  assert.equal(s.rows[0].total.text, '9 ชม. 35 นาที');
  assert.equal(s.rows[1].r1.updatedText, 'ยังไม่ลงงาน');
  assert.equal(ok(call(env, 'admin.summary', admin, { q: 'สอง' })).count, 1);
  assert.equal(ok(call(env, 'admin.summary', admin, { filter: 'below' })).count, 3);

  const x = ok(call(env, 'admin.export', admin));
  assert.deepEqual(x.table[0], ['ลำดับที่', 'ชื่อ-สกุล', 'รหัสนักศึกษา', 'จำนวนชั่วโมง รอบที่ 1', 'อัปเดตล่าสุด รอบที่ 1',
    'จำนวนชั่วโมง รอบที่ 2', 'อัปเดตล่าสุด รอบที่ 2', 'รวม', 'อัปเดตล่าสุด รวม']);
  assert.equal(x.table[1][3], 8.25);
  assert.equal(x.table[1][5], 1.33);
  assert.equal(x.table[1][7], 9.58);
  assert.ok(x.csv.startsWith('﻿'));
});

test('ส่งยอดไปแท็บ import_TA ของสเปรดชีตตัวนำร่อง', () => {
  const { env, admin } = bootstrap();
  err(call(env, 'admin.pushPilot', admin), 'VALIDATION');
  const pilot = env.ctx.SpreadsheetApp.create('pilot');
  ok(call(env, 'admin.saveSettings', admin, { PILOT_SHEET_ID: 'https://docs.google.com/spreadsheets/d/' + pilot.getId() + '/edit' }));
  const r = ok(call(env, 'admin.pushPilot', admin));
  assert.equal(r.rows, 3);
  const tab = pilot.getSheetByName('import_TA');
  assert.equal(tab.data[0][1], 'ชื่อ-สกุล');
  assert.equal(tab.data.length, 4);
  assert.equal(typeof tab.data[1][3], 'number', 'hours stay numeric');
  assert.ok(!tab.data.flat().map(String).some(c => c.startsWith('#FORMULA')));
});

test('ตั้งค่า: ตรวจวันที่ และเปลี่ยนช่วงแล้วเปิดรอบที่ยืนยันซึ่งมีงานหลุดช่วง', () => {
  const { env, admin } = bootstrap();
  err(call(env, 'admin.saveSettings', admin, { R1_START: isoDay(-5), R1_END: isoDay(-6) }), 'VALIDATION');
  err(call(env, 'admin.saveSettings', admin, { TERM_LABEL: 'ภาคสอง' }), 'VALIDATION');
  err(call(env, 'admin.saveSettings', admin, { TERM_START: '2026-02-30' }), 'VALIDATION');
  const ta = login(env, 'ta.one@cmu.ac.th');
  ok(call(env, 'ta.saveLog', ta, logPayload({ workDate: isoDay(-11) })));
  ok(call(env, 'ta.confirmRound', ta, { roundNo: 2 }));
  const prev = ok(call(env, 'admin.previewSettings', admin, { R2_START: isoDay(-5) }));
  assert.equal(prev.logsOutside, 1);
  assert.equal(prev.roundsToReopen, 1);
  const saved = ok(call(env, 'admin.saveSettings', admin, { R2_START: isoDay(-5) }));
  assert.equal(saved.reopened, 1);
  const home = ok(call(env, 'ta.home', ta));
  assert.equal(home.rounds[1].status, 'OPEN');
  assert.equal(home.rounds[1].start, isoDay(-5));
  const st = ok(call(env, 'admin.settings', admin));
  assert.equal(st.values.R2_START, isoDay(-5));
});

test('ผู้ดูแลถอดสิทธิ์ตัวเองไม่ได้ และอีเมลซ้ำไม่ได้', () => {
  const { env, admin } = bootstrap();
  const me = ok(call(env, 'admin.users', admin)).users.find(u => u.email === 'admin@cmu.ac.th');
  err(call(env, 'admin.saveUser', admin, { userId: me.userId, email: me.email, displayName: 'x', roles: ['SUPERVISOR'] }), 'CONFLICT');
  err(call(env, 'admin.saveUser', admin, { userId: me.userId, email: 'sup.a@cmu.ac.th', displayName: 'x', roles: ['ADMIN'] }), 'CONFLICT');
  ok(call(env, 'admin.saveUser', admin, { email: 'new.sup@cmu.ac.th', displayName: 'อาจารย์ ใหม่', roles: 'SUPERVISOR' }));
});

/* ---------- เริ่มเทอมใหม่ ---------- */

test('เริ่มเทอมใหม่: คัดลอกไป Archive แล้วล้าง เก็บผู้ดูแลและ Settings', () => {
  const { env, admin } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  ok(call(env, 'ta.saveLog', ta, logPayload()));
  err(call(env, 'admin.startNewTerm', admin, { confirmText: 'ผิด' }), 'VALIDATION');
  const r = ok(call(env, 'admin.startNewTerm', admin, { confirmText: '2/2569', newTermLabel: '1/2570' }));
  assert.equal(r.archivedAs, '2-2569_');
  const arc = env.ctx.SpreadsheetApp.openById(env.props.get('ARCHIVE_SPREADSHEET_ID'));
  assert.equal(arc.getSheetByName('2-2569_Work_Logs').getLastRow(), 2);
  assert.equal(arc.getSheetByName('2-2569_Students').getLastRow(), 4);
  const ss = [...env.books.values()][0];
  assert.equal(ss.getSheetByName('Work_Logs').getLastRow(), 1);
  assert.equal(ss.getSheetByName('Students').getLastRow(), 1);
  assert.equal(ss.getSheetByName('Users').getLastRow(), 2);
  // ผู้ดูแลยังใช้งานต่อได้ TA หลุด
  const me = ok(call(env, 'me', admin));
  assert.equal(me.termLabel, '1/2570');
  err(call(env, 'ta.home', ta), 'AUTH');
  // รันซ้ำด้วยชื่อเทอมเดิมไม่ได้ (กันเขียนทับ Archive)
  ok(call(env, 'admin.saveSettings', admin, { TERM_LABEL: '2/2569' }));
  err(call(env, 'admin.startNewTerm', admin, { confirmText: '2/2569', newTermLabel: '1/2570' }), 'CONFLICT');
});

/* ---------- ล็อกและการทำงานพร้อมกัน ---------- */

test('lock ถูกปล่อยเสมอแม้เกิดข้อผิดพลาด และรอ lock ไม่ได้ตอบ BUSY', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  err(call(env, 'ta.confirmRound', ta, { roundNo: 2 }), 'CONFLICT'); // โยนข้อผิดพลาดภายใน lock
  assert.equal(env.isLocked(), false);
  assert.equal(env.stats.lockAcquired, env.stats.lockReleased);
  env.state.lockBusy = true;
  const e = err(call(env, 'ta.saveLog', ta, logPayload()), 'BUSY');
  assert.match(e.message, /อีกครั้ง/);
  env.state.lockBusy = false;
  ok(call(env, 'ta.saveLog', ta, logPayload()));
});

test('อ่านเขียนแบบ batch: บันทึกงานหนึ่งบรรทัดใช้การอ่านเขียนชีตจำนวนคงที่ ไม่ขึ้นกับจำนวนแถว', () => {
  const { env } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  const measure = () => {
    const g = env.stats.getValues, s = env.stats.setValues;
    ok(call(env, 'ta.saveLog', ta, logPayload({ hours: 0, mins: 10 })));
    return [env.stats.getValues - g, env.stats.setValues - s];
  };
  measure(); // ครั้งแรกโหลด cache
  const first = measure();
  for (let i = 0; i < 40; i++) measure();
  const later = measure();
  assert.deepEqual(later, first);
  assert.ok(first[0] <= 8 && first[1] <= 4, 'calls per save: ' + first);
});

test('จำลอง 45 TA บันทึกสลับกัน 450 บรรทัด: ID ไม่ซ้ำ ยอดตรง และ Audit ครบ', () => {
  const { env } = bootstrap();
  // เพิ่ม TA 42 คนให้ครบ 45
  const rows = [ROSTER[0], ROSTER_HEADER];
  for (let i = 1; i <= 45; i++) {
    const sid = '6606109' + pad(i);
    rows.push(rosterRow(i, 'นาย', 'ทีเอ คนที่' + i, sid, 'รัฐศาสตร์', 'อาจารย์ เอ', 'sup.a@cmu.ac.th', `ta${i}@cmu.ac.th`));
  }
  const adminTok = login(env, 'admin@cmu.ac.th');
  const p = ok(call(env, 'admin.importPreview', adminTok, { rows }));
  ok(call(env, 'admin.importCommit', adminTok, { rows, planHash: p.planHash }));
  const tokens = [];
  for (let i = 1; i <= 45; i++) tokens.push(login(env, `ta${i}@cmu.ac.th`));
  const ids = new Set();
  for (let round = 0; round < 10; round++) {
    tokens.forEach((t, i) => {
      const r = ok(call(env, 'ta.saveLog', t, logPayload({ hours: 0, mins: 5 + (i % 7) })));
      ids.add(r.logId);
    });
  }
  assert.equal(ids.size, 450);
  const s = ok(call(env, 'admin.summary', adminTok, {}));
  const sum = s.rows.reduce((a, r) => a + Number(r.total.text.split(' ')[0]) * 60 + Number(r.total.text.split(' ')[2]), 0);
  const expected = Array.from({ length: 45 }, (_, i) => 10 * (5 + (i % 7))).reduce((a, b) => a + b, 0);
  assert.equal(sum, expected);
  const ss = [...env.books.values()][0];
  const audits = ss.getSheetByName('Audit_Log').data.slice(1).filter(r => r[3] === 'LOG_CREATE');
  assert.equal(audits.length, 450);
  assert.equal(env.stats.lockAcquired, env.stats.lockReleased);
});

/* ---------- ค่าที่ผู้ดูแลปรับได้โดยไม่แก้โค้ด ---------- */

test('ทุกค่าใน Settings แก้ผ่านหน้าเว็บได้ มีกติกาตรวจ และมีผลทันที', () => {
  const { env, admin } = bootstrap();
  const st = ok(call(env, 'admin.settings', admin));
  const defaults = Object.keys(env.ctx.CONFIG.DEFAULT_SETTINGS);
  assert.deepEqual([...st.order].sort(), [...defaults].sort(), 'every Settings key is editable');
  for (const k of st.order) assert.ok(st.rules[k] && st.rules[k].label, 'rule for ' + k);

  const e = err(call(env, 'admin.saveSettings', admin, { OTP_TTL_MIN: 999, MAIL_REPLY_TO: 'not-mail', APP_TITLE: '' }), 'VALIDATION');
  assert.deepEqual(Object.keys(e.details.fields).sort(), ['APP_TITLE', 'MAIL_REPLY_TO', 'OTP_TTL_MIN']);

  ok(call(env, 'admin.saveSettings', admin, {
    TASK_MAX_WORDS: 50, DONE_FOR_MAX_CHARS: 20, APP_TITLE: 'ระบบลงชั่วโมง TA', MAIL_SENDER_NAME: 'งานทุน',
    MAIL_REPLY_TO: 'Office@cmu.ac.th', OTP_RESEND_SEC: 30, FACULTY_NAME: '=คณะทดสอบ'
  }));
  const ta = login(env, 'ta.one@cmu.ac.th');
  const mail = env.stats.mails.at(-1);
  assert.equal(mail.name, 'งานทุน');
  assert.equal(mail.replyTo, 'office@cmu.ac.th');
  assert.match(mail.subject, /ระบบลงชั่วโมง TA/);
  assert.match(err(call(env, 'ta.saveLog', ta, logPayload({ task: 'คำ '.repeat(51) })), 'VALIDATION').message, /50 คำ/);
  assert.match(err(call(env, 'ta.saveLog', ta, logPayload({ doneFor: 'ก'.repeat(21) })), 'VALIDATION').message, /20 ตัวอักษร/);
  ok(call(env, 'ta.saveLog', ta, logPayload()));
  ok(call(env, 'ta.confirmRound', ta, { roundNo: 2 }));
  assert.equal(ok(call(env, 'print.data', ta, { kind: 'round', roundNo: 2 })).facultyName, '=คณะทดสอบ');
  const cells = [...env.books.values()][0].getSheetByName('Settings').data.flat().map(String);
  assert.ok(cells.includes("'=คณะทดสอบ"), 'formula escaped in sheet');
  assert.equal(ok(call(env, 'admin.settings', admin)).values.FACULTY_NAME, '=คณะทดสอบ');
});

test('ผู้ดูแลเพิ่มและแก้สาขาได้ แล้วการนำเข้าใช้สาขาใหม่ทันที', () => {
  const { env, admin } = bootstrap();
  const ta = login(env, 'ta.one@cmu.ac.th');
  err(call(env, 'admin.majors', ta), 'FORBIDDEN');
  const list = ok(call(env, 'admin.majors', admin)).majors;
  assert.equal(list.find(m => m.code === 'POL').activeStudents, 1);
  err(call(env, 'admin.saveMajor', admin, { code: 'x', nameTh: '' }), 'VALIDATION');
  ok(call(env, 'admin.saveMajor', admin, { code: 'pp', nameTh: 'นโยบายสาธารณะ', aliases: ['Public Policy', 'นโยบาย'] }));
  ok(call(env, 'admin.saveMajor', admin, { code: 'POL', nameTh: 'รัฐศาสตร์', aliases: 'รัฐศาสตร์|การเมืองการปกครอง|Political Science|PS' }));
  const rows = [ROSTER_HEADER, rosterRow(1, 'นาย', 'ทดสอบ ใหม่', '660610950', 'Public Policy', 'อาจารย์ เอ', 'sup.a@cmu.ac.th', 'ta.new@cmu.ac.th')];
  const p = ok(call(env, 'admin.importPreview', admin, { rows }));
  assert.equal(p.items.find(i => i.studentId === '660610950').majorName, 'นโยบายสาธารณะ');
  const majors = ok(call(env, 'admin.majors', admin)).majors;
  assert.equal(majors.length, 4);
  assert.ok(majors.find(m => m.code === 'POL').aliases.includes('PS'));
});

test('อีเมล OTP เป็น HTML ธีมเดียวกับเว็บ มีชื่อระบบ ลิงก์เว็บ และกันโค้ดแปลกในชื่อ', () => {
  const env = makeEnv();
  env.ctx.setup();
  env.ctx.setupAdmin('admin@cmu.ac.th', '<b>ผู้ดูแล</b>');
  ok(call(env, 'auth.requestOtp', '', { email: 'admin@cmu.ac.th' }));
  const m = env.stats.mails.at(-1);
  const code = m.subject.match(/(\d{6})$/)[1];
  assert.match(m.htmlBody, /#1a2081/);
  assert.match(m.htmlBody, /TA-CONNECT/);
  assert.ok(code.split('').every(d => m.htmlBody.includes('>' + d + '</div>')));
  assert.ok(m.htmlBody.includes('https://script.google.com/macros/s/EXAMPLE/exec'));
  assert.ok(!m.htmlBody.includes('<b>ผู้ดูแล'), 'name escaped');
  assert.match(m.body, new RegExp(code));
});

test('doGet เปิดหน้าเว็บได้ทั้งก่อนและหลัง setup', () => {
  const env = makeEnv();
  assert.equal(env.ctx.doGet({}).title, 'TA-Connect');
  env.ctx.setup();
  assert.equal(env.ctx.doGet({}).title, 'TA-Connect');
});

test('กด Run setupAdmin ก่อน setup ได้ ระบบสร้างฐานข้อมูลให้เอง', () => {
  const env = makeEnv();
  env.ctx.setupAdmin();
  const admin = login(env, 'owner@cmu.ac.th');
  assert.deepEqual(ok(call(env, 'me', admin)).roles, ['ADMIN']);
  env.ctx.setup();
  assert.equal([...env.books.values()].length, 1, 'no second database');
});

test('checkMail() บอกโควตา รายชื่อที่ขอรหัสได้ และส่งอีเมลทดสอบให้เจ้าของ', () => {
  const env = makeEnv();
  env.ctx.setup();
  env.ctx.setupAdmin();
  const before = env.stats.mails.length;
  const msg = env.ctx.checkMail();
  assert.match(msg, /owner@cmu\.ac\.th \[ADMIN\]/);
  assert.match(msg, /โควตาอีเมลที่เหลือวันนี้/);
  assert.equal(env.stats.mails.length, before + 1);
  assert.equal(env.stats.mails[before].to, 'owner@cmu.ac.th');
});

test('setupAdmin() อ่าน ADMIN_EMAILS: บัญชีที่ deploy เป็นแค่ผู้ส่งอีเมล ไม่ถูกเพิ่มเป็นผู้ดูแล', () => {
  const env = makeEnv();
  env.ctx.setup();
  env.props.set('ADMIN_EMAILS', 'Admin.One@example.com, admin.two@example.ac.th');
  env.ctx.setupAdmin();
  const a = login(env, 'admin.one@example.com');
  const users = ok(call(env, 'admin.users', a)).users.map(u => u.email).sort();
  assert.deepEqual(users, ['admin.one@example.com', 'admin.two@example.ac.th']);
  login(env, 'admin.two@example.ac.th');
});
