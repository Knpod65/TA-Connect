/**
 * Lock.gs
 * ครอบทุกการเขียนด้วย LockService.getScriptLock() (BLUEPRINT 5.1)
 * - รอ lock ไม่ได้ ลองใหม่แบบ backoff เพิ่มเวลารอเป็นเท่าตัวพร้อมสุ่มเล็กน้อย
 * - ปล่อย lock ใน finally เสมอ แม้ fn จะโยนข้อผิดพลาด
 * - SpreadsheetApp.flush() ก่อนปล่อย เพื่อให้คนถัดไปอ่านค่าที่เขียนแล้วจริง
 */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  var attempts = CONFIG.LOCK.ATTEMPTS;
  var acquired = false;
  for (var i = 0; i < attempts && !acquired; i++) {
    acquired = lock.tryLock(CONFIG.LOCK.WAIT_MS);
    if (!acquired && i < attempts - 1) {
      var wait = CONFIG.LOCK.BACKOFF_MS * Math.pow(2, i);
      Utilities.sleep(wait + Math.floor(Math.random() * wait));
    }
  }
  if (!acquired) {
    fail_(ERR.BUSY, 'ตอนนี้มีคนบันทึกข้อมูลพร้อมกันหลายคน กรุณากดบันทึกอีกครั้งในไม่กี่วินาที');
  }
  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}
