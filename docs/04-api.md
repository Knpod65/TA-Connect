# TA-Connect · API ส่วนหลังบ้าน (Phase 3)

> สถานะ: v1.0 · 30 พ.ย. 2569 · ตรงกับโค้ดใน `src/` และทดสอบด้วย `tests/backend.test.js`
> หน้าเว็บ (Phase 4) เรียกทุกอย่างผ่านฟังก์ชันเดียว ไม่มีฟังก์ชันอื่นที่ client เรียกได้

## 1. วิธีเรียก

```js
google.script.run
  .withSuccessHandler(res => { /* res.ok ? res.data : res.error */ })
  .api({ action: 'ta.saveLog', token: sessionToken, payload: { ... } });
```

คำตอบมีรูปเดียวเสมอ

| กรณี | รูปแบบ |
|---|---|
| สำเร็จ | `{ ok: true, data }` |
| ไม่สำเร็จ | `{ ok: false, error: { code, message, details, ref } }` |

- `message` เป็นภาษาไทย แสดงให้ผู้ใช้เห็นได้ทันที
- `details.fields` (ถ้ามี) บอกว่าช่องไหนผิด เช่น `{ workDate: '...', mins: '...' }` ใช้ทำข้อความใต้ช่องกรอก
- `ref` มีเฉพาะ `INTERNAL` ผู้ดูแลเอารหัสนี้ไปค้นใน Executions log ของ Apps Script ได้ รายละเอียดภายในไม่ถูกส่งไปที่ client
- คำขอที่ใหญ่เกิน 400,000 ตัวอักษรถูกปฏิเสธ

### รหัสข้อผิดพลาด

| code | ความหมาย | หน้าเว็บควรทำ |
|---|---|---|
| `AUTH` | ยังไม่เข้าสู่ระบบ session หมดอายุ หรือ OTP ผิด | กลับไปหน้าเข้าสู่ระบบ (ยกเว้นตอนกรอก OTP ให้แสดงข้อความ) |
| `FORBIDDEN` | บทบาทนี้เรียกคำสั่งนี้ไม่ได้ | แสดงข้อความ |
| `VALIDATION` | ข้อมูลไม่ผ่าน | แสดงใต้ช่องตาม `details.fields` |
| `NOT_FOUND` | ไม่พบ หรือไม่มีสิทธิ์ดู (ตอบเหมือนกันโดยตั้งใจ) | แสดงข้อความ |
| `CONFLICT` | สถานะไม่อนุญาต เช่น ช่วงยืนยันแล้ว หรือข้อมูลเปลี่ยนระหว่างตรวจกับยืนยัน | แสดงข้อความ แล้วโหลดข้อมูลใหม่ |
| `BUSY` | มีคนใช้งานพร้อมกันมาก รอคิวเขียนไม่ทัน | แสดง "ลองอีกครั้ง" ข้อมูลยังไม่ถูกบันทึก |
| `RATE_LIMIT` | ขอ OTP ถี่เกินไป หรือโควตาอีเมลของวันหมด | แสดงเวลาที่รอได้จาก `details.resendAfterSec` |
| `SETUP` | ยังไม่ได้ตั้งค่าระบบ | แจ้งผู้ดูแล |
| `INTERNAL` | ข้อผิดพลาดที่ไม่คาดคิด | แสดงข้อความพร้อม `ref` |

## 2. การเข้าสู่ระบบ

เว็บรันในนามบัญชีที่ deploy (@cmu.ac.th) ระบบจึงไม่ใช้ `Session.getActiveUser()` แต่ยืนยันตัวตนด้วยรหัส 6 หลักทางอีเมล

1. `auth.requestOtp` `{ email }` → `{ sent, email, ttlMin, resendAfterSec }`
   คำตอบเหมือนกันทุกกรณี ไม่ว่าอีเมลจะมีในระบบหรือไม่ เพื่อไม่ให้ใช้เดารายชื่อได้ ส่งอีเมลจริงเฉพาะผู้ใช้ที่เปิดใช้งาน
2. `auth.verifyOtp` `{ email, code }` → `{ token, expiresAt, me }`
   ผิดได้ 5 ครั้ง (ตั้งใน Settings `OTP_MAX_TRIES`) แล้วต้องขอรหัสใหม่ รหัสใช้ได้ครั้งเดียว อายุ 10 นาที
3. เก็บ `token` ไว้ใน `sessionStorage` แล้วส่งมากับทุกคำขอ อายุ 7 วัน (`SESSION_DAYS`)
4. `auth.logout` (ส่ง token) → `{ ok: true }`

ในชีต `Sessions` เก็บเฉพาะ HMAC ของ token ถ้าชีตหลุดก็เอาไปเข้าสู่ระบบไม่ได้

`me` (ทุกบทบาท) → `{ displayName, email, roles, studentId, termLabel, appTitle, facultyName, targetMinutes, limits: { taskMaxWords, taskMaxChars, doneForMaxChars } }` (หน้าลงงานใช้ limits นับคำและจำกัดความยาวตามค่าที่ตั้งไว้)

## 3. คำสั่งทั้งหมด

บทบาท: **TA**, **SUP** (ผู้มอบหมายงาน), **ADM** (ผู้ดูแล) ผู้ใช้หนึ่งคนมีได้หลายบทบาท

### 3.1 TA

| action | payload | data |
|---|---|---|
| `ta.home` | – | `{ termLabel, student, totals, rounds[2], canPrintTerm, warnings[], today, asOfText }` |
| `ta.logs` | `{ roundNo? }` | `{ logs: Log[] }` เรียงวันล่าสุดก่อน |
| `ta.saveLog` | `{ logId?, roundNo, workDate, task, doneFor, hours, mins }` | `{ logId, created, roundNo, roundMinutesText, message }` ไม่ส่ง `logId` = เพิ่มใหม่ |
| `ta.deleteLog` | `{ logId }` | `{ logId, deleted }` (soft delete) |
| `ta.confirmRound` | `{ roundNo }` | `{ roundNo, versionNo, minutesText, isLate, replacesSigned, message }` |
| `ta.cancelRound` | `{ roundNo }` | `{ roundNo, status: 'OPEN', message }` |
| `ta.markUploaded` | `{ roundNo, uploaded }` | `{ roundNo, uploadedMarked }` |

กติกาของ `ta.saveLog` (ตรวจที่ server ทุกข้อ)
- `roundNo` 1 หรือ 2 และ `workDate` (`YYYY-MM-DD`) ต้องอยู่ในช่วงนั้น อยู่ในเทอม และไม่เป็นวันในอนาคต
- วันที่ในช่วงที่ซ้อนกันลงได้ทั้งสองช่วง TA เป็นคนเลือก
- `hours` 0–24 `mins` 0–59 จำนวนเต็ม รวม 1–1,440 นาที
- `task` ไม่ว่าง ไม่เกิน 1,000 คำ และ 8,000 ตัวอักษร `doneFor` ไม่เกิน 120 ตัวอักษร (ค่าเริ่มต้น ผู้ดูแลปรับได้ในหน้าตั้งค่า)
- ช่วงที่ยืนยันแล้วเพิ่ม แก้ ลบ หรือย้ายงานเข้าออกไม่ได้ (`CONFLICT`) ต้องยกเลิกการยืนยันก่อน
- แก้หรือลบได้เฉพาะงานของตัวเอง งานของคนอื่นตอบ `NOT_FOUND`

`warnings[]` มี `{ kind: 'upload' | 'reconfirm', roundNo, text }` ใช้ทำแถบเตือนหน้าแรก

### 3.2 ใช้ร่วมกัน

| action | บทบาท | payload | data |
|---|---|---|---|
| `print.data` | TA SUP ADM | `{ kind: 'round', roundNo, studentId? }` | ข้อมูลหน้า PDF ของช่วง: `rows[]` `totalText` `versionNo` `isLate` `notes[]` `refCode` (เช่น `R2-<รหัส>-v1`) |
| `print.data` | TA SUP ADM | `{ kind: 'term', studentId? }` | ข้อมูล PDF ภาพรวม: `totals` `workDays` `byDoneFor[]` `rows[]` `refCode` |

- พิมพ์ได้เมื่อช่วงนั้นยืนยันแล้ว PDF ภาพรวมพิมพ์ได้หลังยืนยันช่วงที่ 2
- ถ้ายอดไม่ตรงกับตอนยืนยัน ระบบหยุดและตอบ `CONFLICT` แทนการพิมพ์เอกสารผิด
- TA ส่ง `studentId` ของคนอื่นไม่ได้ (`NOT_FOUND`)

### 3.3 ผู้มอบหมายงาน

| action | บทบาท | payload | data |
|---|---|---|---|
| `sup.tas` | SUP | – | `{ termLabel, asOfText, tas: [{ studentId, name, totals, recent: Log[3] }] }` เฉพาะ TA ของตัวเอง |
| `sup.ta` | SUP ADM | `{ studentId }` | `{ student, totals, logs }` |

### 3.4 ผู้ดูแล

| action | payload | data |
|---|---|---|
| `admin.summary` | `{ q?, filter?: 'all' \| 'below' \| 'unconfirmed' }` | `{ termLabel, rangeText, asOfText, count, rows: [{ no, name, studentId, supervisorName, r1, r2, total }] }` |
| `admin.export` | – | `{ filename, asOfText, table, csv }` หัวตารางตรงกับแท็บ `import_TA` ชั่วโมงเป็นทศนิยม 2 ตำแหน่ง CSV มี BOM ให้ Excel อ่านภาษาไทยได้ |
| `admin.pushPilot` | – | `{ rows, message }` เขียนตารางเดียวกันลงแท็บ `import_TA` ของสเปรดชีตตัวนำร่อง |
| `admin.settings` | – | `{ values, rules, order, updatedAtText }` `rules` มีชื่อช่อง ชนิด และค่าต่ำสุดสูงสุด ใช้สร้างฟอร์มได้เลย |
| `admin.previewSettings` | ค่าที่จะเปลี่ยน | `{ logsOutside, studentsAffected, roundsToReopen, message }` ยังไม่บันทึก |
| `admin.saveSettings` | ค่าที่จะเปลี่ยน | `{ changed[], reopened, message }` |
| `admin.users` | – | `{ users: [{ userId, email, displayName, roles, unit, isActive, studentId }] }` |
| `admin.saveUser` | `{ userId?, email, displayName, roles, unit?, isActive? }` | `{ userId, message }` |
| `admin.majors` | – | `{ majors: [{ code, nameTh, nameEn, aliases[], activeStudents }] }` |
| `admin.saveMajor` | `{ code, nameTh, nameEn?, aliases? }` | `{ code, created, message }` รหัสใหม่ = เพิ่ม รหัสเดิม = แก้ ไม่มีลบ |
| `admin.importPreview` | `{ rows? }` | `{ counts, planHash, items[] }` ไม่ส่ง `rows` = อ่านจากชีต `Import_Roster` |
| `admin.importCommit` | `{ rows?, planHash }` | `{ added, updated, deactivated, skipped[], message }` |
| `admin.startNewTerm` | `{ confirmText, newTermLabel? }` | `{ archivedAs, rows, message }` |

รายละเอียดสำคัญ
- **ตั้งค่า** ทุกค่าในชีต Settings แก้ผ่านหน้าเว็บได้ ไม่ต้องแก้โค้ด (ตามที่ Kinom กำหนด 30 พ.ย. 2569)

  | กลุ่ม | Key |
  |---|---|
  | เทอมและช่วง | `TERM_LABEL` `TERM_START` `TERM_END` `R1_START` `R1_END` `R2_START` `R2_END` |
  | เป้าและเอกสาร | `TARGET_MINUTES` (นาที) `PDF_NOTES` `FACULTY_NAME` `APP_TITLE` |
  | เพดานการกรอก | `TASK_MAX_WORDS` (1,000) `TASK_MAX_CHARS` (8,000) `DONE_FOR_MAX_CHARS` (120) |
  | อีเมลและล็อกอิน | `MAIL_SENDER_NAME` `MAIL_REPLY_TO` `OTP_TTL_MIN` `OTP_MAX_TRIES` `OTP_RESEND_SEC` `SESSION_DAYS` |
  | แอปตรวจสอบชั่วโมง | `PILOT_SHEET_ID` (ใส่ URL เต็มก็ได้) `PILOT_TAB` |

  ที่ยังอยู่ในโค้ดโดยตั้งใจ: จำนวนช่วงต่อเทอม (2), งานหนึ่งบรรทัดไม่เกิน 24 ชั่วโมง, หัวตาราง `import_TA` (ต้องตรงกับโค้ดแอปตัวนำร่อง), ค่าทางเทคนิคของ lock และ cache

  ถ้าเปลี่ยนช่วงแล้วมีงานของช่วงที่ยืนยันแล้วหลุดออกนอกช่วง ระบบเปิดช่วงนั้นให้ TA ยืนยันและพิมพ์ใหม่ ควรเรียก `previewSettings` ให้ผู้ดูแลเห็นผลก่อน
- **นำเข้ารายชื่อ** ต้องตรวจก่อนเสมอ `planHash` จากผลตรวจเป็นค่าบังคับ ถ้าข้อมูลในระบบเปลี่ยนระหว่างตรวจกับยืนยันจะได้ `CONFLICT`
  - หาแถวหัวตารางเอง คอลัมน์อีเมลผู้มอบหมายงานที่ไม่มีหัวหาจากคอลัมน์ที่เป็นอีเมลเกือบทั้งหมด
  - `items[].action`: `new` `update` `same` `deactivate` (ไม่มีชื่อในไฟล์ใหม่ งานเดิมยังอยู่) `fix` (ข้ามไว้ เช่น รหัสไม่ครบ 9 หลัก)
  - ไม่เก็บเบอร์โทรและ LINE
- **เริ่มเทอมใหม่** ต้องพิมพ์ชื่อเทอมปัจจุบันให้ตรง คัดลอกชีตของเทอมไปไฟล์ Archive ตรวจจำนวนแถว แล้วจึงล้าง เก็บ Settings, Majors และผู้ดูแลไว้ (session ของผู้ดูแลไม่หลุด) ผู้มอบหมายงานและ TA กลับมาจากการนำเข้ารายชื่อของเทอมใหม่ ถ้าใน Archive มีชื่อเทอมนี้อยู่แล้วจะไม่เขียนทับ

### 3.5 ชนิดข้อมูลที่ใช้ซ้ำ

`Log` = `{ logId, workDate, workDateText, roundNo, task, doneFor, minutes, hours, mins, minutesText, updatedAtText }`

`totals` = `{ rounds: { 1: Round, 2: Round }, totalMinutes, totalText, targetMinutes, remainingMinutes, remainingText, percent, reachedTarget, lastUpdatedAt, lastUpdatedText }`

`Round` = `{ no, start, end, rangeText, minutes, minutesText, logCount, status: 'OPEN' | 'CONFIRMED', versionNo, confirmedAtText, isLate, uploadedMarked, lastUpdatedText, needsReconfirm }` และใน `ta.home` มี `canConfirm` `canPrint` เพิ่ม

ทุกข้อความวันเวลาเป็นรูปแบบ `27 พ.ย. 2026 13:03 น.` เวลาประเทศไทย ปี ค.ศ. ตามเอกสาร Phase 1

## 4. สิ่งที่ระบบรับประกัน

| เรื่อง | ทำอย่างไร | ทดสอบที่ |
|---|---|---|
| เขียนพร้อมกันไม่ชนกัน | ทุกการเขียนอยู่ใน `withLock_` (ScriptLock รอ 10 วินาที ลอง 3 ครั้ง หน่วงเพิ่มขึ้นเรื่อย ๆ) ปล่อย lock ใน `finally` เสมอ | lock ถูกปล่อยแม้ error, BUSY, 45 TA × 10 บรรทัด |
| อ่านเขียนเป็นชุด | `Table_` อ่านทั้งชีตครั้งเดียว เขียนต่อท้ายหรือแก้ช่วงแถวด้วย `setValues` ครั้งเดียว | จำนวนครั้งต่อการบันทึกคงที่ไม่ขึ้นกับจำนวนแถว |
| สิทธิ์ | ตรวจ session และบทบาทที่ `api()` ก่อนทุกคำสั่ง และตรวจความเป็นเจ้าของข้อมูลใน service อีกชั้น | RBAC, แก้งานคนอื่น |
| สูตรในเซลล์ | ข้อความที่ขึ้นต้นด้วย `= + - @` เก็บโดยมี `'` นำหน้า และเอาออกตอนส่งกลับ | formula injection, ส่งยอดไปตัวนำร่อง |
| ไม่เผยข้อมูลภายใน | ส่งกลับเฉพาะ DTO ไม่มีรหัสชีต แถว หรือ `User_ID` ของ TA | ซองคำตอบ |
| ประวัติ | ทุกการเปลี่ยนแปลงเขียน `Audit_Log` และคอลัมน์ `Created_By/At` `Updated_By/At` | Audit ครบ 450 รายการ |

สิ่งที่ทดสอบบนเครื่องไม่ได้ คือการทำงานพร้อมกันจริงหลายเครื่อง (Node รันทีละคำสั่ง) ต้องลองบน Apps Script จริงหลัง deploy ตามขั้นตอนใน `05-deploy.md`
