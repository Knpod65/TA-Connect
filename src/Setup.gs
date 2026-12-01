/**
 * Setup.gs
 * รันจากหน้าแก้ไขสคริปต์โดยเจ้าของเท่านั้น (ฟังก์ชันลงท้าย _ ไม่ได้ เพราะต้องเลือกรันจากเมนู
 * แต่ทุกฟังก์ชันในไฟล์นี้ตรวจว่าเป็นการรันจากหน้าแก้ไข ไม่ใช่จากเว็บ)
 *
 * ลำดับครั้งแรก:
 *   1. setup()                       สร้างไฟล์ฐานข้อมูล ชีต หัวคอลัมน์ ค่าเริ่มต้น และรหัสลับ session
 *   2. setupAdmin()                  เพิ่มเจ้าของสคริปต์เป็นผู้ดูแลคนแรก (ปุ่ม Run ส่งค่าเข้าไม่ได้)
 *      ผู้ดูแลคนอื่นเพิ่มจากหน้าผู้ใช้ในเว็บ หรือ setupAdmin('อีเมล', 'ชื่อ') จากฟังก์ชันชั่วคราว
 *   3. Deploy เป็น Web app
 * รัน setup() ซ้ำได้เสมอ: เพิ่มเฉพาะสิ่งที่ยังไม่มี ไม่ลบหรือเขียนทับข้อมูลเดิม
 */

function setup() {
  assertEditorRun_();
  return withLock_(function () {
    var props = PropertiesService.getScriptProperties();
    var ss;
    var id = props.getProperty(CONFIG.PROP.DB_ID);
    if (id) {
      ss = SpreadsheetApp.openById(id);
    } else {
      ss = SpreadsheetApp.create('TA-Connect · ฐานข้อมูล');
      props.setProperty(CONFIG.PROP.DB_ID, ss.getId());
    }
    DB_CACHE_.ss = ss;

    Object.keys(CONFIG.HEADERS).forEach(function (name) { ensureSheet_(ss, name, CONFIG.HEADERS[name]); });
    if (!ss.getSheetByName(CONFIG.SHEET.IMPORT)) ss.insertSheet(CONFIG.SHEET.IMPORT);
    var first = ss.getSheetByName('Sheet1') || ss.getSheetByName('แผ่นงาน1');
    if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);

    seedSettings_(ss);
    seedMajors_(ss);

    if (!props.getProperty(CONFIG.PROP.SECRET)) props.setProperty(CONFIG.PROP.SECRET, newToken_() + newToken_());
    cacheClearReference_();
    var msg = 'setup เสร็จ ไฟล์ฐานข้อมูล: ' + ss.getUrl();
    Logger.log(msg);
    return msg;
  });
}

/**
 * เพิ่มหรืออัปเดตผู้ดูแลระบบ เช่น setupAdmin('someone@cmu.ac.th', 'ชื่อ นามสกุล')
 * กด Run โดยไม่ใส่อีเมล:
 * - ถ้าตั้ง Script property ADMIN_EMAILS (คั่นด้วยจุลภาค) จะเพิ่มทุกอีเมลในนั้นเป็นผู้ดูแล
 *   ใช้เมื่อบัญชีที่ deploy เป็นแค่บัญชีส่งอีเมล ไม่ใช่ผู้ดูแล
 * - ถ้าไม่ได้ตั้ง จะเพิ่มเจ้าของสคริปต์
 */
function setupAdmin(email, displayName) {
  assertEditorRun_();
  if (typeof email !== 'string' || !email) {
    var list = String(PropertiesService.getScriptProperties().getProperty(CONFIG.PROP.ADMIN_EMAILS) || '')
      .split(/[,\s]+/).filter(String);
    if (list.length) return list.map(function (e) { return setupAdmin(e); }).join('\n');
    email = Session.getActiveUser().getEmail();
  }
  // ยังไม่เคยรัน setup() ก็สร้างฐานข้อมูลให้ก่อน (ลำดับการกด Run จึงไม่สำคัญ)
  if (!PropertiesService.getScriptProperties().getProperty(CONFIG.PROP.DB_ID)) setup();
  email = normalizeEmail_(email);
  if (!isEmail_(email)) throw new Error('อีเมลไม่ถูกต้อง: ' + email);
  return withLock_(function () {
    var t = table_(CONFIG.SHEET.USERS);
    var existing = t.records().filter(function (r) { return normalizeEmail_(r.Email) === email; })[0];
    if (existing) {
      var roles = String(existing.Roles || '').split(',').map(function (s) { return s.trim(); }).filter(String);
      if (roles.indexOf(CONFIG.ROLE.ADMIN) < 0) roles.push(CONFIG.ROLE.ADMIN);
      t.update([withUpdateAudit_({ _row: existing._row, Roles: roles.join(','), Is_Active: true }, 'SETUP')]);
    } else {
      t.append([withCreateAudit_({
        User_ID: newId_(CONFIG.ID_PREFIX.USER, 8), Email: email,
        Display_Name: sanitizeText_(displayName || email), Roles: CONFIG.ROLE.ADMIN, Unit: '', Is_Active: true
      }, 'SETUP')]);
    }
    cacheRemove_(CONFIG.CACHE.KEY.USERS);
    var msg = 'เพิ่มผู้ดูแล ' + email + ' แล้ว';
    Logger.log(msg);
    return msg;
  });
}

/**
 * setup() และ setupAdmin() ไม่มี _ ท้ายชื่อ จึงถูกเรียกผ่าน google.script.run ได้
 * กันไว้ด้วยการตรวจว่าผู้เรียกคือเจ้าของสคริปต์จริง: เว็บที่ deploy แบบ "ทุกคน" รันในนามเจ้าของ
 * แต่ Session.getActiveUser() ของผู้เข้าชมคนอื่นจะว่างเสมอ ส่วนตอนรันจากหน้าแก้ไขจะเป็นอีเมลเจ้าของ
 */
function assertEditorRun_() {
  var active = normalizeEmail_(Session.getActiveUser().getEmail());
  var owner = normalizeEmail_(Session.getEffectiveUser().getEmail());
  if (!active || active !== owner) throw new Error('ฟังก์ชันนี้รันได้โดยเจ้าของสคริปต์จากหน้าแก้ไขเท่านั้น');
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var current = sh.getLastRow() > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  if (!current.filter(String).length) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    var missing = headers.filter(function (h) { return current.indexOf(h) < 0; });
    if (missing.length) sh.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
  }
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
  var textCols = CONFIG.TEXT_COLUMNS[name] || [];
  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  textCols.forEach(function (h) {
    var c = hdr.indexOf(h) + 1;
    if (c > 0) sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@');
  });
  return sh;
}

function seedSettings_(ss) {
  var t = new Table_(CONFIG.SHEET.SETTINGS, ss);
  var have = {};
  t.records().forEach(function (r) { have[String(r.Key)] = true; });
  var now = nowIso_();
  var add = Object.keys(CONFIG.DEFAULT_SETTINGS).filter(function (k) { return !have[k]; }).map(function (k) {
    return { Key: k, Value: CONFIG.DEFAULT_SETTINGS[k], Updated_By: 'SETUP', Updated_At: now };
  });
  t.append(add);
}

function seedMajors_(ss) {
  var t = new Table_(CONFIG.SHEET.MAJORS, ss);
  var have = {};
  t.records().forEach(function (r) { have[String(r.Major_Code)] = true; });
  var add = CONFIG.DEFAULT_MAJORS.filter(function (m) { return !have[m[0]]; }).map(function (m) {
    return withCreateAudit_({ Major_Code: m[0], Name_TH: m[1], Name_EN: m[2], Aliases: m[3] }, 'SETUP');
  });
  t.append(add);
}

/**
 * ตรวจเรื่องอีเมล OTP: กด Run ในหน้าแก้ไข แล้วดู Execution log
 * - บอกโควตาอีเมลที่เหลือวันนี้ และรายชื่ออีเมลที่ขอรหัสได้ (อยู่ใน Users และเปิดใช้งาน)
 * - ส่งอีเมลทดสอบหน้าตาเดียวกับอีเมล OTP ไปที่บัญชีเจ้าของสคริปต์
 * ระบบตอบหน้าเว็บว่า "ส่งแล้ว" เสมอแม้อีเมลไม่มีในระบบ (กันคนเดาอีเมล) จึงใช้ฟังก์ชันนี้ตรวจแทน
 */
function checkMail() {
  assertEditorRun_();
  if (!PropertiesService.getScriptProperties().getProperty(CONFIG.PROP.DB_ID)) setup();
  var st = getSettings_();
  var owner = normalizeEmail_(Session.getEffectiveUser().getEmail());
  var quota = MailApp.getRemainingDailyQuota();
  cacheRemove_(CONFIG.CACHE.KEY.USERS);
  var users = getUsers_();
  var active = users.filter(function (u) { return u.isActive; });
  var lines = [
    'บัญชีที่ส่งอีเมล (เจ้าของสคริปต์): ' + owner,
    'โควตาอีเมลที่เหลือวันนี้: ' + quota + ' ฉบับ',
    'ผู้ใช้ทั้งหมด ' + users.length + ' บัญชี เปิดใช้งาน ' + active.length + ' บัญชี',
    'อีเมลที่ขอรหัสได้ (ต้องพิมพ์ให้ตรงตัวนี้):'
  ].concat(active.slice(0, 30).map(function (u) { return '  - ' + u.email + ' [' + u.roles.join(',') + ']'; }));
  if (active.length > 30) lines.push('  … และอีก ' + (active.length - 30) + ' บัญชี');
  if (quota < 1) {
    lines.push('ส่งอีเมลทดสอบไม่ได้: โควตาวันนี้หมดแล้ว (นับรวมทุกสคริปต์ในบัญชีนี้)');
  } else {
    var url = webAppUrl_();
    var me = findUserByEmail_(owner) || { displayName: owner, email: owner };
    MailApp.sendEmail({
      to: owner,
      subject: 'ทดสอบอีเมล ' + st.appTitle + ': 000000',
      body: 'อีเมลทดสอบจาก checkMail() ถ้าได้รับ แปลว่าระบบส่งอีเมลได้ รหัสในอีเมลนี้ใช้เข้าสู่ระบบไม่ได้',
      htmlBody: otpMailHtml_(me.displayName, '000000', st, url),
      name: st.mailSenderName
    });
    lines.push('ส่งอีเมลทดสอบไปที่ ' + owner + ' แล้ว (หัวเรื่อง "ทดสอบอีเมล ' + st.appTitle + '") ถ้าไม่เห็นใน Inbox ให้ดู Spam และ All Mail');
  }
  var msg = lines.join('\n');
  Logger.log(msg);
  return msg;
}
