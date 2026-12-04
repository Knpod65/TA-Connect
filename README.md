# TA-Connect

ระบบลงชั่วโมงงานของนักศึกษาช่วยปฏิบัติงาน (TA) บน Google Apps Script + Google Sheets

## สถานะ

| Phase | เนื้อหา | สถานะ |
|---|---|---|
| 1 | ความต้องการและโครงข้อมูล | อนุมัติแล้ว (v1.0) |
| 2 | ชุดออกแบบและโครงหน้าจอ | อนุมัติแล้ว (v1.0) |
| 3 | ส่วนหลังบ้าน (Config, Auth, Lock, CRUD) | เขียนและทดสอบเสร็จ รอตรวจ |
| 4 | หน้าเว็บและเชื่อมต่อ | ยังไม่เริ่ม |

## ไฟล์ในโปรเจกต์

- [`BLUEPRINT.md`](BLUEPRINT.md) โครงตั้งต้น มาตรฐานทางเทคนิค ทะเบียน skill และบันทึกการตัดสินใจ
- [`docs/01-design-phase1.md`](docs/01-design-phase1.md) ความต้องการ workflow และ schema (Phase 1)
- [`design/02-design-system.md`](design/02-design-system.md) ชุดสี ฟอนต์ และชิ้นส่วนหน้าจอ (Phase 2)
- `design/canvas/project/` หน้าจอตัวอย่าง 8 หน้า
- `design/assets/` ภาพตัวการ์ตูน 3D ที่ใช้ในหน้าจอ
- `review/requirements-review.html` หน้าที่ใช้ให้เจ้าหน้าที่ทบทวนความต้องการ
- `src/` โค้ด Apps Script (Phase 3: ส่วนหลังบ้าน)
- [`docs/04-api.md`](docs/04-api.md) คำสั่งที่หน้าเว็บเรียกได้ สิทธิ์ และรูปแบบข้อมูล
- [`docs/05-deploy.md`](docs/05-deploy.md) ขั้นตอนติดตั้ง deploy และตรวจหลัง deploy
- `tests/` ชุดทดสอบบนเครื่อง รันด้วย `npm test` (Node 18+) ใช้ข้อมูลสมมติทั้งหมด
- `npm run dev` เปิดหน้าเว็บบนเครื่องที่ http://localhost:8787/?as=ta (หรือ sup, admin) ใช้หลังบ้านจำลองและข้อมูลสมมติ ไม่ต้อง deploy

ไฟล์ต้นฉบับจากงานทุน (มีข้อมูลส่วนบุคคล) ไม่เก็บใน repo นี้
