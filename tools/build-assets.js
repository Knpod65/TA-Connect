/**
 * สร้าง src/Assets.html จากภาพใน design/assets/
 * Apps Script ไม่มีที่วางไฟล์ภาพ จึงฝังภาพเป็น data URI ในหน้าเว็บ
 * รันใหม่ทุกครั้งที่เปลี่ยนภาพ: node tools/build-assets.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'design', 'assets');
const pick = { hero: 'hero.webp', mascot: 'float-prop.webp', cardBg: 'card-grad-pink.webp', lineup: 'cta-lineup.webp' };
const out = {};
for (const [k, f] of Object.entries(pick)) {
  out[k] = 'data:image/webp;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
}
const html = '<script>\n/* สร้างโดย tools/build-assets.js ห้ามแก้มือ */\nwindow.TA_ASSETS = ' + JSON.stringify(out) + ';\n</script>\n';
fs.writeFileSync(path.join(__dirname, '..', 'src', 'Assets.html'), html);
console.log('src/Assets.html', Math.round(html.length / 1024) + ' KB');
