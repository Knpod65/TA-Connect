/**
 * Controller.gs
 * ทางเข้าเดียวจากหน้าเว็บ: google.script.run.api({ action, token, payload })
 * - ทุก action ประกาศบทบาทที่ต้องมีในตาราง ROUTES_ แล้วตรวจ session ก่อนเรียก service
 * - ตอบกลับเป็นซองเดียวกันเสมอ: { ok: true, data } หรือ { ok: false, error: { code, message, details, ref } }
 *   ข้อผิดพลาดที่ไม่ได้ตั้งใจจะไม่ส่งรายละเอียดภายในไปที่ client แต่มีรหัสอ้างอิงให้ผู้ดูแลค้นใน log
 * - ฟังก์ชันอื่นทุกตัวลงท้ายด้วย _ จึงถูกเรียกจาก client ตรง ๆ ไม่ได้
 */

var ROUTES_CACHE_ = null;

/** สร้างตารางเส้นทางตอนเรียกครั้งแรก (ไม่อ้าง CONFIG ตอนโหลดไฟล์ เพราะลำดับไฟล์ไม่แน่นอน) */
function routes_() {
  if (ROUTES_CACHE_) return ROUTES_CACHE_;
  var R_ = CONFIG.ROLE;
  ROUTES_CACHE_ = {
    // ไม่ต้องเข้าสู่ระบบ
    'auth.requestOtp': { public: true, fn: function (ctx, p) { return authRequestOtp_(p); } },
    'auth.verifyOtp': { public: true, fn: function (ctx, p) { return authVerifyOtp_(p); } },
    'auth.logout': { public: true, fn: function (ctx, p, token) { return authLogout_(token); } },

    // ทุกบทบาท
    'me': { roles: [R_.TA, R_.SUPERVISOR, R_.ADMIN], fn: function (ctx) { return meDto_(ctx); } },
    'print.data': { roles: [R_.TA, R_.SUPERVISOR, R_.ADMIN], fn: printData_ },

    // TA
    'ta.home': { roles: [R_.TA], fn: taHome_ },
    'ta.logs': { roles: [R_.TA], fn: taListLogs_ },
    'ta.saveLog': { roles: [R_.TA], fn: taSaveLog_ },
    'ta.deleteLog': { roles: [R_.TA], fn: taDeleteLog_ },
    'ta.confirmRound': { roles: [R_.TA], fn: taConfirmRound_ },
    'ta.cancelRound': { roles: [R_.TA], fn: taCancelRound_ },
    'ta.markUploaded': { roles: [R_.TA], fn: taMarkUploaded_ },

    // ผู้มอบหมายงาน (ADMIN ดูได้ด้วย)
    'sup.tas': { roles: [R_.SUPERVISOR], fn: supListTas_ },
    'sup.ta': { roles: [R_.SUPERVISOR, R_.ADMIN], fn: supGetTa_ },

    // ผู้ดูแล
    'admin.summary': { roles: [R_.ADMIN], fn: adminSummary_ },
    'admin.export': { roles: [R_.ADMIN], fn: adminExport_ },
    'admin.pushPilot': { roles: [R_.ADMIN], fn: adminPushToPilot_ },
    'admin.settings': { roles: [R_.ADMIN], fn: adminGetSettings_ },
    'admin.previewSettings': { roles: [R_.ADMIN], fn: adminPreviewSettings_ },
    'admin.saveSettings': { roles: [R_.ADMIN], fn: adminUpdateSettings_ },
    'admin.users': { roles: [R_.ADMIN], fn: adminListUsers_ },
    'admin.saveUser': { roles: [R_.ADMIN], fn: adminSaveUser_ },
    'admin.majors': { roles: [R_.ADMIN], fn: adminListMajors_ },
    'admin.saveMajor': { roles: [R_.ADMIN], fn: adminSaveMajor_ },
    'admin.importPreview': { roles: [R_.ADMIN], fn: adminImportPreview_ },
    'admin.importCommit': { roles: [R_.ADMIN], fn: adminImportCommit_ },
    'admin.startNewTerm': { roles: [R_.ADMIN], fn: adminStartNewTerm_ }
  };
  return ROUTES_CACHE_;
}

var MAX_REQUEST_CHARS_ = 400000;

/** ทางเข้าเดียวที่ client เรียก */
function api(request) {
  var action = request && typeof request.action === 'string' ? request.action : '';
  try {
    var routes = routes_();
    var route = Object.prototype.hasOwnProperty.call(routes, action) ? routes[action] : null;
    if (!route) fail_(ERR.NOT_FOUND, 'ไม่รู้จักคำสั่งนี้');
    var size = JSON.stringify(request).length;
    if (size > MAX_REQUEST_CHARS_) fail_(ERR.VALIDATION, 'ข้อมูลที่ส่งมามีขนาดใหญ่เกินไป');
    var payload = request.payload && typeof request.payload === 'object' ? request.payload : {};
    var token = typeof request.token === 'string' ? request.token : '';
    var ctx = route.public ? null : requireSession_(token, route.roles);
    var data = route.fn(ctx, payload, token);
    return { ok: true, data: data === undefined ? null : data };
  } catch (e) {
    return errorEnvelope_(e, action);
  }
}

function errorEnvelope_(e, action) {
  if (e instanceof AppError) {
    return { ok: false, error: { code: e.code, message: e.message, details: e.details || null } };
  }
  var ref = Utilities.formatDate(new Date(), TZ, 'yyMMddHHmmss') + '-' + newId_('', 4);
  console.error(JSON.stringify({ ref: ref, action: action, error: String(e && e.message || e), stack: e && e.stack }));
  return { ok: false, error: { code: ERR.INTERNAL, message: 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่ ถ้ายังไม่ได้ แจ้งผู้ดูแลพร้อมรหัส ' + ref, ref: ref } };
}

/** หน้าเว็บ SPA (Index.html รวมไฟล์ใน INCLUDABLE_) */
function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.appTitle = CONFIG.DEFAULT_SETTINGS.APP_TITLE;
  t.facultyName = CONFIG.DEFAULT_SETTINGS.FACULTY_NAME;
  try {
    var st = getSettings_();
    t.appTitle = st.appTitle;
    t.facultyName = st.facultyName;
  } catch (err) { /* ยังไม่ได้ setup ก็แสดงหน้าได้ */ }
  return t.evaluate()
    .setTitle(t.appTitle)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
  // ไม่ต้องตั้ง XFrameOptionsMode: ค่า DEFAULT ของ Apps Script กันเว็บอื่นฝังหน้านี้อยู่แล้ว (มีแค่ DEFAULT กับ ALLOWALL)
}

var INCLUDABLE_ = { Styles: true, Assets: true, Api: true, App: true, View_TA: true, View_Supervisor: true, View_Admin: true, Print: true };

/** ใช้ใน template: <?!= include('Styles'); ?> (รับเฉพาะไฟล์ในรายการ) */
function include(filename) {
  if (!INCLUDABLE_[filename]) return '';
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
