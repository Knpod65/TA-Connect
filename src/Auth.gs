/**
 * Auth.gs
 * เข้าสู่ระบบด้วย OTP ทางอีเมล + session token (design doc 5, 10.7, 13)
 *
 * - เว็บรันในนามเจ้าของสคริปต์ จึงใช้ Session.getActiveUser() ระบุตัวผู้ใช้ไม่ได้
 * - OTP เก็บใน CacheService เป็น HMAC ไม่เก็บตัวเลขจริง ใช้ได้ OTP_TTL_MIN นาที ผิดได้ OTP_MAX_TRIES ครั้ง
 * - token สุ่ม 64 ตัวอักษร client เก็บไว้ ฝั่งเซิร์ฟเวอร์เก็บแค่ HMAC ของ token ในชีต Sessions
 * - ขอ OTP ด้วยอีเมลที่ไม่มีในระบบ ได้คำตอบเหมือนกันทุกกรณี (กันการเดาว่าใครมีในระบบ)
 */

function secret_() {
  var s = PropertiesService.getScriptProperties().getProperty(CONFIG.PROP.SECRET);
  if (!s) fail_(ERR.SETUP, 'ระบบยังไม่ได้ตั้งค่ารหัสลับ กรุณาแจ้งผู้ดูแลระบบให้รัน setup()');
  return s;
}

/** ขั้นที่ 1: ขอรหัส 6 หลัก */
function authRequestOtp_(payload) {
  var email = normalizeEmail_(payload && payload.email);
  if (!isEmail_(email)) fail_(ERR.VALIDATION, 'รูปแบบอีเมลไม่ถูกต้อง');
  var st = getSettings_();
  var K = CONFIG.CACHE.KEY;
  var cache = cache_();
  var answer = { sent: true, email: email, ttlMin: st.otpTtlMin, resendAfterSec: st.otpResendSec };

  // กันกดขอซ้ำถี่ ๆ (ใช้กับทุกอีเมล ไม่ว่าจะมีในระบบหรือไม่)
  var sentKey = K.OTP_SENT + hmacHex_(email, secret_()).slice(0, 40);
  var lastSent = cache.get(sentKey);
  if (lastSent) {
    var wait = st.otpResendSec - Math.floor((Date.now() - Number(lastSent)) / 1000);
    if (wait > 0) fail_(ERR.RATE_LIMIT, 'ขอรหัสใหม่ได้อีกครั้งใน ' + wait + ' วินาที', { resendAfterSec: wait });
  }
  cache.put(sentKey, String(Date.now()), st.otpResendSec);

  var user = findUserByEmail_(email);
  if (!user || !user.isActive) return answer;

  if (MailApp.getRemainingDailyQuota() < 1) {
    fail_(ERR.RATE_LIMIT, 'วันนี้ระบบส่งอีเมลครบโควตาแล้ว กรุณาลองใหม่พรุ่งนี้ หรือแจ้งผู้ดูแลระบบ');
  }
  var otp = newOtp_();
  var expiresAt = Date.now() + st.otpTtlMin * 60000;
  cachePutJson_(K.OTP + otpKey_(email), { h: hmacHex_(email + ':' + otp, secret_()), tries: 0, exp: expiresAt },
    st.otpTtlMin * 60);
  sendOtpMail_(user, otp, st);
  return answer;
}

function otpKey_(email) {
  return hmacHex_('otp:' + email, secret_()).slice(0, 40);
}

function sendOtpMail_(user, otp, st) {
  var url = webAppUrl_();
  var subject = 'รหัสเข้าสู่ระบบ ' + st.appTitle + ': ' + otp;
  var lines = [
    st.appTitle + (st.facultyName ? ' · ' + st.facultyName : ''),
    '',
    'สวัสดี ' + user.displayName,
    '',
    'รหัสเข้าสู่ระบบของคุณคือ ' + otp,
    'รหัสนี้ใช้ได้ ' + st.otpTtlMin + ' นาที และใช้ได้ครั้งเดียว',
    '',
    'ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร บัญชีของคุณยังปลอดภัย และอย่าส่งรหัสนี้ให้ใคร'
  ];
  if (url) lines.push('', 'เว็บ ' + st.appTitle + ': ' + url);
  var mail = { to: user.email, subject: subject, body: lines.join('\n'),
    htmlBody: otpMailHtml_(user.displayName, otp, st, url), name: st.mailSenderName };
  if (isEmail_(st.mailReplyTo)) mail.replyTo = st.mailReplyTo;
  MailApp.sendEmail(mail);
}

/** URL ของเว็บ (ถ้ายังไม่ได้ deploy จะว่าง) */
function webAppUrl_() {
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

/**
 * อีเมล OTP ในธีมเดียวกับหน้าเว็บ (design/02-design-system.md: พื้น navy, ปุ่ม blurple, ตัวอักษร Prompt/Noto Sans Thai)
 * โปรแกรมอีเมลไม่รองรับ CSS variable และ rgba ได้ไม่ทั่วถึง จึงใช้ตาราง + สีทึบ + inline style
 */
function otpMailHtml_(name, otp, st, url) {
  var C = { navy: '#1a2081', blue: '#161cbb', card: '#2a31a6', line: '#4148b4', blurple: '#5865f2',
    button: '#3442d9', muted: '#c9cbef', white: '#ffffff', warning: '#ffc94d' };
  var font = "'Noto Sans Thai','Prompt',Tahoma,Arial,sans-serif";
  var head = "'Prompt','Noto Sans Thai',Tahoma,Arial,sans-serif";
  var e = htmlEscape_;
  var digits = String(otp).split('').map(function (d) {
    return '<td style="padding:0 3px"><div style="width:40px;height:52px;background:' + C.white +
      ';border-radius:12px;color:' + C.navy + ';font:800 28px/52px ' + head + ';text-align:center">' + d + '</div></td>';
  }).join('');
  return '<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="dark light"><title>' + e(st.appTitle) + '</title></head>' +
    '<body style="margin:0;padding:0;background:' + C.navy + '">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0">รหัสเข้าสู่ระบบ ' + e(st.appTitle) + ' ใช้ได้ ' + st.otpTtlMin + ' นาที</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.navy +
      ';background-image:linear-gradient(180deg,' + C.blue + ' 0%,' + C.navy + ' 55%)"><tr><td align="center" style="padding:32px 16px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">' +
      // หัว: ชื่อระบบแบบเดียวกับโลโก้บนเว็บ
      '<tr><td style="padding:0 4px 20px">' +
        '<span style="display:inline-block;width:12px;height:12px;border-radius:4px;background:' + C.blurple + ';vertical-align:middle"></span>' +
        '<span style="font:800 18px ' + head + ';letter-spacing:1px;color:' + C.white + ';vertical-align:middle;margin-left:8px">' + e(String(st.appTitle).toUpperCase()) + '</span>' +
        (st.facultyName ? '<div style="font:400 13px ' + font + ';color:' + C.muted + ';margin-top:6px">' + e(st.facultyName) + '</div>' : '') +
      '</td></tr>' +
      // การ์ดรหัส
      '<tr><td style="background:' + C.card + ';border:1px solid ' + C.line + ';border-radius:24px;padding:28px 24px">' +
        '<div style="font:400 16px ' + font + ';color:' + C.white + '">สวัสดี ' + e(name) + '</div>' +
        '<div style="font:800 24px ' + head + ';letter-spacing:-0.3px;color:' + C.white + ';margin:8px 0 20px">รหัสเข้าสู่ระบบของคุณ</div>' +
        '<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>' + digits + '</tr></table>' +
        '<div style="font:400 15px ' + font + ';color:' + C.muted + ';text-align:center;margin-top:16px">ใช้ได้ ' + st.otpTtlMin + ' นาที และใช้ได้ครั้งเดียว</div>' +
        (url ? '<div style="text-align:center;margin-top:24px"><a href="' + e(url) + '" style="display:inline-block;background:' + C.button +
          ';color:' + C.white + ';font:600 16px ' + font + ';text-decoration:none;padding:14px 28px;border-radius:28px">เปิด ' + e(st.appTitle) + '</a></div>' : '') +
      '</td></tr>' +
      // คำเตือน
      '<tr><td style="padding:16px 4px 0">' +
        '<div style="font:400 14px ' + font + ';color:' + C.muted + ';line-height:1.6">' +
        '<span style="color:' + C.warning + ';font-weight:600">อย่าส่งรหัสนี้ให้ใคร</span> เจ้าหน้าที่จะไม่ขอรหัสจากคุณ ' +
        'ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร บัญชีของคุณยังปลอดภัย</div>' +
        '<div style="font:400 12px ' + font + ';color:' + C.muted + ';margin-top:16px">อีเมลนี้ส่งอัตโนมัติจาก ' + e(st.appTitle) +
        (st.mailSenderName && st.mailSenderName !== st.appTitle ? ' ในนาม ' + e(st.mailSenderName) : '') + '</div>' +
      '</td></tr>' +
    '</table></td></tr></table></body></html>';
}

function htmlEscape_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** ขั้นที่ 2: ตรวจรหัส แล้วออก session token */
function authVerifyOtp_(payload) {
  var email = normalizeEmail_(payload && payload.email);
  var code = String((payload && payload.code) || '').replace(/\D/g, '');
  var invalid = 'รหัสไม่ถูกต้องหรือหมดอายุ ตรวจรหัสในอีเมลล่าสุด หรือกดขอรหัสใหม่';
  if (!isEmail_(email) || code.length !== 6) fail_(ERR.AUTH, invalid);

  var st = getSettings_();
  var key = CONFIG.CACHE.KEY.OTP + otpKey_(email);
  var rec = cacheGetJson_(key);
  if (!rec || rec.exp < Date.now()) fail_(ERR.AUTH, invalid);
  if (!safeEqual_(rec.h, hmacHex_(email + ':' + code, secret_()))) {
    rec.tries += 1;
    var left = st.otpMaxTries - rec.tries;
    if (left <= 0) {
      cacheRemove_(key);
      fail_(ERR.AUTH, 'ใส่รหัสผิดเกินจำนวนครั้งที่กำหนด กรุณากดขอรหัสใหม่');
    }
    cachePutJson_(key, rec, Math.max(1, Math.floor((rec.exp - Date.now()) / 1000)));
    fail_(ERR.AUTH, 'รหัสไม่ถูกต้อง ลองได้อีก ' + left + ' ครั้ง');
  }
  cacheRemove_(key);

  var user = findUserByEmail_(email);
  if (!user || !user.isActive) fail_(ERR.AUTH, invalid);

  var token = newToken_();
  var tokenHash = hmacHex_(token, secret_());
  var expiresAt = new Date(Date.now() + st.sessionDays * 86400000).toISOString();
  withLock_(function () {
    var t = table_(CONFIG.SHEET.SESSIONS);
    var now = Date.now();
    var all = t.records();
    var live = all.filter(function (r) { return new Date(r.Expires_At).getTime() > now; });
    if (live.length !== all.length) {
      t.replaceAll(live.map(function (r) {
        return { Token_Hash: r.Token_Hash, User_ID: r.User_ID, Expires_At: asIsoDateTime_(r.Expires_At),
          Created_At: asIsoDateTime_(r.Created_At) };
      }));
    }
    t.append([{ Token_Hash: tokenHash, User_ID: user.userId, Expires_At: expiresAt, Created_At: nowIso_() }]);
    auditAppend_([{ by: user.userId, action: CONFIG.AUDIT.LOGIN, entity: 'Users', entityId: user.userId }]);
  });
  cachePutJson_(CONFIG.CACHE.KEY.SESSION + tokenHash, { userId: user.userId, exp: expiresAt }, 21600);
  return { token: token, expiresAt: expiresAt, me: meDto_(contextForUser_(user)) };
}

/** ออกจากระบบ: ลบ session นี้ */
function authLogout_(token) {
  if (!token) return { ok: true };
  var tokenHash = hmacHex_(String(token), secret_());
  cacheRemove_(CONFIG.CACHE.KEY.SESSION + tokenHash);
  withLock_(function () {
    var t = table_(CONFIG.SHEET.SESSIONS);
    var all = t.records();
    var keep = all.filter(function (r) { return String(r.Token_Hash) !== tokenHash; });
    if (keep.length !== all.length) {
      t.replaceAll(keep.map(function (r) {
        return { Token_Hash: r.Token_Hash, User_ID: r.User_ID, Expires_At: asIsoDateTime_(r.Expires_At),
          Created_At: asIsoDateTime_(r.Created_At) };
      }));
    }
  });
  return { ok: true };
}

/**
 * ตรวจ token ทุกครั้งที่ client เรียก แล้วคืน context ของผู้ใช้
 * roles: ถ้าระบุ ผู้ใช้ต้องมีอย่างน้อยหนึ่งบทบาทในรายการ
 */
function requireSession_(token, roles) {
  var expired = 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่';
  if (!token || typeof token !== 'string' || token.length > 200) fail_(ERR.AUTH, expired);
  var tokenHash = hmacHex_(token, secret_());
  var ck = CONFIG.CACHE.KEY.SESSION + tokenHash;
  var sess = cacheGetJson_(ck);
  if (!sess) {
    var row = table_(CONFIG.SHEET.SESSIONS).records().filter(function (r) {
      return String(r.Token_Hash) === tokenHash;
    })[0];
    if (row) {
      sess = { userId: String(row.User_ID), exp: asIsoDateTime_(row.Expires_At) };
      cachePutJson_(ck, sess, 21600);
    }
  }
  if (!sess || new Date(sess.exp).getTime() <= Date.now()) fail_(ERR.AUTH, expired);
  var user = findUserById_(sess.userId);
  if (!user || !user.isActive) fail_(ERR.AUTH, expired);
  var ctx = contextForUser_(user);
  if (roles && roles.length && !roles.some(function (r) { return ctx.roles.indexOf(r) >= 0; })) {
    fail_(ERR.FORBIDDEN, 'บัญชีนี้ไม่มีสิทธิ์ใช้งานส่วนนี้');
  }
  return ctx;
}

function contextForUser_(user) {
  var student = user.roles.indexOf(CONFIG.ROLE.TA) >= 0 ? findStudentByUserId_(user.userId) : null;
  return {
    userId: user.userId,
    user: user,
    roles: user.roles.slice(),
    student: student,
    is: function (role) { return this.roles.indexOf(role) >= 0; }
  };
}

/** ข้อมูลผู้ใช้ที่ส่งให้หน้าเว็บ (ไม่มี User_ID ภายใน) */
function meDto_(ctx) {
  var st = getSettings_();
  return {
    displayName: ctx.user.displayName,
    email: ctx.user.email,
    roles: ctx.roles,
    studentId: ctx.student ? ctx.student.studentId : null,
    termLabel: st.termLabel,
    appTitle: st.appTitle,
    facultyName: st.facultyName,
    targetMinutes: st.targetMinutes,
    limits: { taskMaxWords: st.taskMaxWords, taskMaxChars: st.taskMaxChars, doneForMaxChars: st.doneForMaxChars }
  };
}
