/**
 * Cache.gs
 * ห่อ CacheService.getScriptCache() ให้เก็บเป็น JSON
 * ข้อมูลอ้างอิงที่อ่านบ่อย (Settings, Users, Majors, Students) อ่านผ่าน cached_()
 * และทุกครั้งที่เขียนข้อมูลชุดนั้น ต้องเรียก cacheRemove_() ภายใน lock เดียวกัน
 * ค่าที่ยาวเกิน 100 KB ของ CacheService จะไม่ถูกเก็บ (อ่านจากชีตแทน ไม่ผิดพลาด)
 */

var CACHE_MAX_BYTES_ = 95000;

function cache_() {
  return CacheService.getScriptCache();
}

function cacheGetJson_(key) {
  var raw = cache_().get(key);
  if (raw === null || raw === undefined) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function cachePutJson_(key, value, ttlSec) {
  var raw = JSON.stringify(value);
  if (raw.length > CACHE_MAX_BYTES_) return false;
  cache_().put(key, raw, ttlSec || CONFIG.CACHE.TTL_SEC);
  return true;
}

function cacheRemove_(keys) {
  keys = Array.isArray(keys) ? keys : [keys];
  if (keys.length) cache_().removeAll(keys);
}

/** อ่านจาก cache ถ้าไม่มีให้ loader อ่านจริงแล้วเก็บไว้ */
function cached_(key, loader, ttlSec) {
  var hit = cacheGetJson_(key);
  if (hit !== null) return hit;
  var value = loader();
  cachePutJson_(key, value, ttlSec);
  return value;
}

/** ล้าง cache ของข้อมูลอ้างอิงทั้งหมด ใช้หลังนำเข้า ตั้งค่า หรือเริ่มเทอมใหม่ */
function cacheClearReference_() {
  var K = CONFIG.CACHE.KEY;
  cacheRemove_([K.SETTINGS, K.USERS, K.MAJORS, K.STUDENTS]);
}
