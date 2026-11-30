/**
 * Utils.gs
 * ฟังก์ชันกลาง: ข้อผิดพลาดที่ผู้ใช้อ่านเข้าใจ ทำความสะอาดข้อมูล ตรวจรูปแบบ วันเวลา และสร้าง ID
 * ทุกฟังก์ชันลงท้ายด้วย _ เพื่อให้ google.script.run เรียกจาก client ไม่ได้
 */

/**
 * ข้อผิดพลาดที่ตั้งใจส่งให้ผู้ใช้เห็น (message เป็นภาษาไทย)
 * code ใช้ให้หน้าเว็บตัดสินใจ เช่น AUTH ให้กลับไปหน้าเข้าสู่ระบบ
 */
function AppError(code, message, details) {
  this.name = 'AppError';
  this.code = code;
  this.message = message;
  this.details = details || null;
  this.stack = (new Error(message)).stack;
}
AppError.prototype = Object.create(Error.prototype);
AppError.prototype.constructor = AppError;

var ERR = Object.freeze({
  AUTH: 'AUTH',           // ไม่ได้เข้าสู่ระบบหรือ session หมดอายุ
  FORBIDDEN: 'FORBIDDEN', // ไม่มีสิทธิ์
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',   // สถานะไม่อนุญาต เช่น รอบยืนยันแล้ว
  BUSY: 'BUSY',           // รอ lock ไม่ได้
  RATE_LIMIT: 'RATE_LIMIT',
  SETUP: 'SETUP',
  INTERNAL: 'INTERNAL'
});

function fail_(code, message, details) {
  throw new AppError(code, message, details);
}

/* ---------- ข้อความ ---------- */

/**
 * ทำความสะอาดข้อความจากผู้ใช้ก่อนเขียนลงชีต
 * - ตัดอักขระควบคุม (ยกเว้นขึ้นบรรทัดใหม่เมื่อ multiline)
 * - ตัดช่องว่างหัวท้าย
 * - กัน formula injection: ขึ้นต้นด้วย = + - @ (หรือ tab/CR) ใส่ ' นำหน้า
 */
function sanitizeText_(value, opts) {
  opts = opts || {};
  if (value === null || value === undefined) return '';
  var s = String(value);
  s = s.replace(/\r\n?/g, '\n');
  s = opts.multiline
    ? s.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    : s.replace(/[\u0000-\u001F\u007F]/g, ' ');
  s = s.replace(/[​﻿]/g, '').trim();
  if (!opts.multiline) s = s.replace(/\s{2,}/g, ' ');
  return escapeFormula_(s);
}

/** 1000 -> "1,000" (ไม่พึ่ง locale ของเซิร์ฟเวอร์) */
function numText_(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function escapeFormula_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/** ข้อความที่อ่านจากชีตแล้วส่งให้ client: เอา ' ที่ใส่ไว้กันสูตรออก */
function unescapeFormula_(s) {
  s = s === null || s === undefined ? '' : String(s);
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

/**
 * นับคำ ใช้ Intl.Segmenter ถ้ามี (ตัดคำภาษาไทยได้) ไม่มีก็นับตามช่องว่าง
 * ผลบนเซิร์ฟเวอร์อาจต่างจากหน้าเว็บเล็กน้อย จึงตรวจจำนวนตัวอักษรควบคู่เสมอ
 */
function countWords_(text) {
  var t = String(text || '').trim();
  if (!t) return 0;
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      var seg = new Intl.Segmenter('th', { granularity: 'word' });
      var n = 0;
      var it = seg.segment(t)[Symbol.iterator]();
      for (var r = it.next(); !r.done; r = it.next()) if (r.value.isWordLike) n++;
      return n;
    }
  } catch (e) { /* ใช้วิธีสำรอง */ }
  return t.split(/\s+/).length;
}

function normalizeEmail_(email) {
  return String(email || '').trim().toLowerCase();
}

function isEmail_(email) {
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(String(email || ''));
}

function toBool_(v) {
  if (v === true || v === false) return v;
  var s = String(v || '').trim().toUpperCase();
  return s === 'TRUE' || s === '1' || s === 'YES' || s === 'Y';
}

function toInt_(v, fallback) {
  var n = parseInt(v, 10);
  return isNaN(n) ? fallback : n;
}

/* ---------- วันเวลา (Asia/Bangkok) ---------- */

var TZ = 'Asia/Bangkok';
var TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function nowIso_() {
  return new Date().toISOString();
}

/** วันนี้ตามเวลาไทย รูปแบบ YYYY-MM-DD */
function todayIso_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function isIsoDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  var p = s.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

/** ค่าที่อ่านจากชีตอาจกลายเป็น Date ถ้าคอลัมน์ไม่ใช่ Plain text: แปลงกลับเป็น YYYY-MM-DD */
function asIsoDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v || '').trim();
}

/** ค่าเวลาจากชีต (Date หรือข้อความ ISO) เป็น ISO string */
function asIsoDateTime_(v) {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** 2026-11-27 → 27 พ.ย. 2026 */
function formatThaiDate_(iso) {
  iso = asIsoDate_(iso);
  if (!isIsoDate_(iso)) return '';
  var p = iso.split('-');
  return Number(p[2]) + ' ' + TH_MONTHS[Number(p[1]) - 1] + ' ' + p[0];
}

/** ISO datetime → 27 พ.ย. 2026 13:03 น. (ฟังก์ชันกลางตาม design doc 12.2) */
function formatThaiDateTime_(isoOrDate) {
  if (!isoOrDate) return '';
  var d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return '';
  var day = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
  return formatThaiDate_(day) + ' ' + Utilities.formatDate(d, TZ, 'HH:mm') + ' น.';
}

/** 3150 → "52 ชม. 30 นาที" */
function formatMinutes_(minutes) {
  var m = Math.max(0, Math.round(Number(minutes) || 0));
  var h = Math.floor(m / 60);
  var r = m % 60;
  return h + ' ชม. ' + (r < 10 ? '0' : '') + r + ' นาที';
}

/** นาที → ชั่วโมงทศนิยม 2 ตำแหน่ง สำหรับไฟล์ส่งออกและตัวนำร่อง */
function minutesToHours_(minutes) {
  return Math.round((Number(minutes) || 0) / 60 * 100) / 100;
}

/* ---------- ID และความปลอดภัย ---------- */

var ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** ID สุ่มจาก UUID (ไม่ใช้ Math.random) เช่น LOG-7KQ2M9XW4P */
function newId_(prefix, length) {
  var hex = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var out = '';
  for (var i = 0; out.length < length && i + 1 < hex.length; i += 2) {
    out += ID_ALPHABET[parseInt(hex.substr(i, 2), 16) % ID_ALPHABET.length];
  }
  return prefix + out;
}

/** token สุ่ม 64 ตัวอักษรฐาน 16 */
function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/** OTP 6 หลัก */
function newOtp_() {
  var hex = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  return String(parseInt(hex, 16) % 1000000).padStart(6, '0');
}

function bytesToHex_(bytes) {
  return bytes.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function hmacHex_(value, secret) {
  return bytesToHex_(Utilities.computeHmacSha256Signature(String(value), String(secret)));
}

/** เทียบข้อความแบบใช้เวลาคงที่ */
function safeEqual_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** ตัด JSON ให้ไม่เกินความยาวที่กำหนด สำหรับ Audit_Log.Detail */
function compactJson_(obj, maxChars) {
  var s;
  try { s = JSON.stringify(obj); } catch (e) { s = String(obj); }
  if (s === undefined) s = '';
  return s.length > maxChars ? s.slice(0, maxChars - 1) + '…' : s;
}
