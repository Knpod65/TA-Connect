# HANDOFF · TA-Connect

> อัปเดต 30 พ.ย. 2569 (2026-11-30) · สำหรับผู้รับช่วงต่อ (Codex หรือคนถัดไป)
> อ่าน `BLUEPRINT.md` (ภาพรวม กฎ Decision Log) และ `docs/05-deploy.md` (ขั้นตอน deploy) ก่อนเริ่ม

## 1. สถานะตอนนี้

| เรื่อง | สถานะ |
|---|---|
| Branch ทำงาน | `claude/project-thread-hvta1u` (PR #1 เข้า `main` ยังไม่ merge) |
| Phase 1 ความต้องการและ schema | เสร็จ อนุมัติแล้ว (`docs/01-design-phase1.md`) |
| Phase 2 design system | เสร็จ อนุมัติแล้ว (`design/02-design-system.md`) |
| Phase 3 หลังบ้าน | เสร็จ เคย deploy ทดลองจากบัญชี Gmail ส่วนตัวของผู้ดูแล (ผิดบัญชี) วันที่ 1 ธ.ค. 2569 กำลังย้ายไป deploy ใหม่จาก**บัญชี Gmail กลางของงานบริการ** ตามที่ตกลงไว้ (สร้างโปรเจกต์และฐานข้อมูลใหม่ ไม่มีข้อมูลจริงต้องย้าย) |
| Phase 4 หน้าเว็บ | เขียนเสร็จ commit `bee2559` ทดสอบบนเครื่องแล้ว **ยังไม่ได้ push ขึ้น Apps Script และยังไม่ได้ทดสอบบนระบบจริง** |
| ชุดทดสอบ | `npm test` ผ่าน 37/37 (หลังบ้าน 33, ตรวจหน้าเว็บแบบคงที่ 4) |

## 2. ไฟล์ที่แก้ใน Phase 4 (commit `bee2559` และรอบตรวจความพร้อมนี้)

ใหม่
- `src/Styles.html` design tokens (CSS variables) และสไตล์ทั้งหมด รวม @media print A4
- `src/Assets.html` รูปประกอบเป็น data URI (สร้างจาก `tools/build-assets.js` ห้ามแก้มือ)
- `src/Api.html` `TA.session` (localStorage) และ `TA.api()` ห่อ `google.script.run` เป็น Promise ลองซ้ำเมื่อ BUSY
- `src/App.html` `TA.ui` (ส่วนประกอบกลาง), router `TA.route`/`TA.app.go`, หน้าเข้าสู่ระบบ OTP
- `src/View_TA.html` `ta.home`, `ta.log`, `ta.logs`
- `src/View_Supervisor.html` `sup.list`, `sup.ta` (ผู้ดูแลเปิด `sup.ta` ได้ด้วย)
- `src/View_Admin.html` `admin.summary`, `admin.settings` (+เริ่มเทอมใหม่), `admin.import` (SheetJS), `admin.users`, `admin.majors`
- `src/Print.html` route `print` (PDF รายช่วงและภาพรวมเทอม)
- `tools/build-assets.js`, `tools/dev-server.js` (`npm run dev`)
- `tests/frontend.test.js` ตรวจ include, syntax ของ JS ในไฟล์ HTML, route ที่ลิงก์ถึง, action ที่เรียก
- `HANDOFF.md` ไฟล์นี้

แก้
- `src/Index.html` รวมทุกไฟล์ด้วย `include()` โหลด SheetJS 0.18.5 จาก cdnjs
- `src/Controller.gs` `doGet` ส่ง `appTitle`, `facultyName` เข้า template, `INCLUDABLE_` ครบ 8 ไฟล์
- `src/Auth.gs` `meDto_` เพิ่ม `facultyName`, `targetMinutes`, `limits`
- `docs/05-deploy.md` (v1.1) รายชื่อไฟล์ครบ 19 ไฟล์ ขั้นตั้งค่าและนำเข้าผ่านหน้าเว็บ ข้อตรวจหลัง deploy เพิ่ม 5a 5b
- `docs/04-api.md` ฟิลด์ของ `me`
- `BLUEPRINT.md` ผังไฟล์ และ Decision Log แถวเพิ่มไฟล์ Phase 4
- `README.md`, `package.json` (`npm run dev`)

## 3. ผลตรวจความพร้อมก่อน deploy (ตาม docs/05-deploy.md)

| ข้อ | ผล |
|---|---|
| `appsscript.json` | ผ่าน: V8, Asia/Bangkok, scope 3 ตัว (spreadsheets, script.send_mail, userinfo.email), webapp `USER_DEPLOYING` + `ANYONE_ANONYMOUS` |
| ไฟล์ใน `src/` ครบและ include ได้ | ผ่าน: 9 .gs + 9 .html + manifest = 19 ไฟล์ (ทดสอบอัตโนมัติใน `tests/frontend.test.js`) |
| `doGet` ก่อน/หลัง `setup` | ผ่าน (มีเทสต์) ไม่เรียก `setXFrameOptionsMode` แล้ว |
| ข้อมูลส่วนบุคคลใน repo | ผ่าน: `.gitignore` กัน `*.xlsx`, `*.zip`, `.clasp.json` ไม่มีอีเมลจริง รหัสสเปรดชีต หรือรหัสสคริปต์ใน git (อีเมลในโค้ดเป็น `example.ac.th` และตัวอย่างใน Setup.gs) |
| หน้าเว็บบนเบราว์เซอร์ (dev server + Playwright) | ผ่าน: ทุกหน้าเปิดได้ ไม่มี JS error ลงงาน ยืนยัน พิมพ์ ใช้ได้ (ภาพหน้าจออยู่ในไฟล์โปรเจกต์ ไม่อยู่ใน repo) |
| ข้อ 6 ในเอกสาร deploy (OTP จริง, ทำงานพร้อมกันจริง, Executions) | **ยังไม่ได้ทำ** ต้องทำบน Apps Script จริง |

## 4. งานถัดไป (เรียงตามลำดับ)

0. **ย้ายบัญชี deploy (กำลังทำ 1 ธ.ค. 2569)**: `clasp logout` → `clasp login` ด้วยบัญชีกลาง → `rm .clasp.json` → `clasp create --type standalone --title "TA-Connect" --rootDir src` → `git checkout src/appsscript.json` → `clasp push -f` → ในหน้าแก้ไข (ล็อกอินบัญชีกลาง) ตั้ง Script property `ADMIN_EMAILS` = อีเมล Gmail ส่วนตัวและ @cmu.ac.th ของผู้ดูแล (คนเดียวกัน) → รัน `setupAdmin` แล้ว `checkMail` → New deployment (Web app, Me, Anyone)
   - บัญชีกลางมีหน้าที่**ส่งอีเมล OTP และเป็นเจ้าของไฟล์เท่านั้น** ไม่ใช่ผู้ดูแลในแอป (Kinom 1 ธ.ค. 2569) โปรเจกต์ใหม่สร้างแล้วและ push ครบ 19 ไฟล์
   - ถ้าอีเมล OTP ไม่มา: รัน `checkMail` (เพิ่มใน commit `6f49e28`) หน้าเว็บตอบ "ส่งแล้ว" เสมอแม้อีเมลไม่อยู่ใน Users
1. **ผู้ดูแล (Kinom) อัปเดตระบบจริง** บน Mac: `cd ~/TA-Connect && git pull && git checkout src/appsscript.json && clasp push -f` (ต้องได้ `Pushed 19 files`) แล้ว Deploy → Manage deployments → แก้ deployment เดิม → New version
2. **ทดสอบหลัง deploy** ตามตารางข้อ 6 ใน `docs/05-deploy.md` (รวม 5a, 5b) โดยเฉพาะ:
   - `<?= appTitle ?>` ใน `<script>` ของ `Index.html` อาศัย contextual escaping ของ Apps Script ที่แปลงเป็น string ของ JavaScript ให้เอง ถ้าเห็น `TA_APP_TITLE` ผิดหรือหน้าขาว ให้เปลี่ยนเป็น `<?!= JSON.stringify(appTitle) ?>`
   - SheetJS โหลดจาก cdnjs ภายใน iframe ของ Apps Script ได้หรือไม่
   - ทดสอบลงงานพร้อมกันสองเครื่อง (ข้อ 4)
3. **ความปลอดภัย**: เพิ่ม `integrity` (SRI sha384) และ `crossorigin="anonymous"` ให้ `<script>` ของ SheetJS ใน `Index.html` (เครื่องที่ทำรอบนี้เข้า cdnjs ไม่ได้ จึงยังไม่ได้คำนวณ hash)
4. แก้ตามผลทดสอบจริงและความเห็นของ Kinom แล้ว merge PR #1
5. ท้าย Phase 4: สไลด์ส่งมอบด้วย skill Frontend Slides (ดูทะเบียน skill ใน `BLUEPRINT.md`)

คำถามที่ยังค้าง: จำนวนช่วงต่อเทอมคงไว้ที่ 2 ในโค้ด (Kinom ยังไม่ได้ตอบ ใช้ค่านี้ไปก่อน)

## 5. กฎที่ต้องทำตาม

- Repo เป็น **public**: ห้าม commit ไฟล์ Excel/zip ต้นฉบับ อีเมลจริง รหัสสเปรดชีต รหัสสคริปต์ หรือข้อมูลนักศึกษา
- ค่าที่อาจเปลี่ยนต้องแก้ได้ในหน้าตั้งค่าของผู้ดูแล ไม่ใช่แก้โค้ด (เพิ่ม key ใหม่ที่ `CONFIG.DEFAULT_SETTINGS`, `CONFIG.EDITABLE_SETTINGS` และ `SETTING_RULES_` ใน Services.gs หน้าตั้งค่าสร้างช่องให้เอง)
- ทุกการเขียนชีตอยู่ใน `withLock_()` อ่าน/เขียนแบบ batch ผ่าน `table_()` ข้อความจากผู้ใช้ผ่าน `escapeFormula_`
- หน้าเว็บเรียกหลังบ้านผ่าน `api({action, token, payload})` เท่านั้น action ใหม่ต้องเพิ่มใน `ROUTES_` ของ Controller.gs และ `docs/04-api.md`
- ไฟล์ HTML ใหม่ต้องเพิ่มใน `INCLUDABLE_` และ `Index.html` (เทสต์จะฟ้องถ้าลืม) และบันทึกใน Decision Log ของ `BLUEPRINT.md`
- ทำงานบน branch `claude/project-thread-hvta1u` ไม่ push เข้า `main` เอง
- clasp: รันจากโฟลเดอร์ repo เสมอ, `git checkout src/appsscript.json` ก่อน `clasp push -f`, อย่าใส่ `#` ต่อท้ายคำสั่งใน zsh
- Kinom เขียนภาษาไทย ชอบรายละเอียด และอยากให้ถามเมื่อไม่ชัด

## 6. คำสั่งที่ใช้บ่อย

```bash
npm test          # ชุดทดสอบทั้งหมด (Node 18+ ไม่ต้องติดตั้งแพ็กเกจ)
npm run dev       # เปิด http://localhost:8787/?as=ta | sup | admin ด้วยข้อมูลสมมติ
node tools/build-assets.js   # สร้าง src/Assets.html ใหม่หลังเปลี่ยนรูปใน design/assets
```
