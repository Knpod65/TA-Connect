/**
 * dev-server.js: เปิดหน้าเว็บ TA-Connect บนเครื่องโดยไม่ต้อง deploy
 * ใช้ตัวจำลองบริการ Google จาก tests/gas-mock.js เป็นหลังบ้าน และใส่ข้อมูลตัวอย่างให้
 *   node tools/dev-server.js        แล้วเปิด http://localhost:8787/?as=ta|sup|admin
 * ข้อมูลตัวอย่างทั้งหมดเป็นของปลอม ไม่มีข้อมูลนักศึกษาจริง
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('../tests/gas-mock');

const SRC = path.join(__dirname, '..', 'src');
const PORT = Number(process.env.PORT || 8787);
const pad = n => String(n).padStart(2, '0');
function isoDay(offset) {
  const d = new Date(Date.now() + 7 * 3600e3 + offset * 86400e3);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

const env = makeEnv();
const call = (action, token, payload) => JSON.parse(JSON.stringify(env.ctx.api({ action, token, payload })));
function must(res) { if (!res.ok) throw new Error(res.error.code + ': ' + res.error.message); return res.data; }
function login(email) {
  for (const k of [...env.cache.keys()]) if (k.startsWith('tc:otpsent:')) env.cache.delete(k);
  const before = env.stats.mails.length;
  must(call('auth.requestOtp', '', { email }));
  const code = env.stats.mails[before].subject.match(/(\d{6})$/)[1];
  return must(call('auth.verifyOtp', '', { email, code }));
}

/* ---------- ข้อมูลตัวอย่าง ---------- */
env.ctx.setup();
env.ctx.setupAdmin('admin@example.ac.th', 'ผู้ดูแล ตัวอย่าง');
const adminS = login('admin@example.ac.th');
must(call('admin.saveSettings', adminS.token, {
  TERM_LABEL: '2/2569', TERM_START: isoDay(-60), TERM_END: isoDay(40),
  R1_START: isoDay(-60), R1_END: isoDay(-10), R2_START: isoDay(-9), R2_END: isoDay(40)
}));
const H = ['ลำดับที่', 'คำนำหน้า', 'ชื่อ-สกุล ของนักศึกษา', 'รหัสนักศึกษา (Student ID)', 'สาขาวิชา (Major)', 'ชื่ออาจารย์/เจ้าหน้าที่', '', 'โทรศัพท์', 'ID LINE', 'Mail CMU Account'];
const ROSTER = [['ตารางตัวอย่าง'], H,
  [1, 'นางสาว', 'นักศึกษา ตัวอย่าง', '660610901', 'รัฐศาสตร์', 'อ.ตัวอย่าง ใจดี', 'sup@example.ac.th', '', '', 'ta@example.ac.th'],
  [2, 'นาย', 'สมมติ ทดลอง', '660610902', 'รัฐประศาสนศาสตร์', 'อ.ตัวอย่าง ใจดี', 'sup@example.ac.th', '', '', 'ta2@example.ac.th'],
  [3, 'นาย', 'จำลอง ระบบ', '660610903', 'IR', 'เจ้าหน้าที่ บี', 'staff@example.ac.th', '', '', 'ta3@example.ac.th']];
const pv = must(call('admin.importPreview', adminS.token, { rows: ROSTER }));
must(call('admin.importCommit', adminS.token, { rows: ROSTER, planHash: pv.planHash }));
const taS = login('ta@example.ac.th');
const tasks = ['จัดเตรียมเอกสารประกอบการสอน วิชาการเมืองการปกครองไทย', 'ตรวจรายชื่อนักศึกษาเข้าเรียนและบันทึกคะแนนเก็บ', 'ช่วยจัดสัมมนาวิชาการ ลงทะเบียนผู้เข้าร่วม', 'สแกนเอกสารงานวิจัยเข้าระบบ'];
[-50, -40, -30, -20, -15].forEach((d, i) => must(call('ta.saveLog', taS.token, { roundNo: 1, workDate: isoDay(d), task: tasks[i % 4], doneFor: i === 2 ? 'งานบริการการศึกษา' : '', hours: 3 + i, mins: 30 })));
must(call('ta.confirmRound', taS.token, { roundNo: 1 }));
[-5, -2, 0].forEach((d, i) => must(call('ta.saveLog', taS.token, { roundNo: 2, workDate: isoDay(d), task: tasks[(i + 1) % 4], doneFor: '', hours: 2, mins: 15 * i })));
const ta2 = login('ta2@example.ac.th');
must(call('ta.saveLog', ta2.token, { roundNo: 1, workDate: isoDay(-45), task: tasks[0], doneFor: '', hours: 6, mins: 0 }));
const supS = login('sup@example.ac.th');
const SESSIONS = { ta: taS, sup: supS, admin: adminS };

/* ---------- เทียบเท่า HtmlService template ---------- */
function file(name) { return fs.readFileSync(path.join(SRC, name + '.html'), 'utf8'); }
function render() {
  const st = env.ctx.getSettings_();
  const vars = { appTitle: st.appTitle, facultyName: st.facultyName };
  return file('Index')
    .replace(/<\?!=\s*include\('(\w+)'\);?\s*\?>/g, (m, n) => file(n))
    .replace(/(<script>[\s\S]*?<\/script>)|<\?=\s*(\w+)\s*\?>/g, (m, script, v) => script
      ? script.replace(/<\?=\s*(\w+)\s*\?>/g, (x, k) => JSON.stringify(vars[k]))
      : String(vars[v]).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
}
const SHIM = `<script>
window.google={script:{run:(function mk(ok,fail){return{withSuccessHandler:f=>mk(f,fail),withFailureHandler:f=>mk(ok,f),
api:req=>fetch('/api',{method:'POST',body:JSON.stringify(req)}).then(r=>r.json()).then(ok||(()=>{}),fail||(()=>{}))};})()}};
var as=new URLSearchParams(location.search).get('as');
if(as){fetch('/session?as='+as).then(r=>r.json()).then(s=>{localStorage.setItem('ta-connect.session',JSON.stringify(s));sessionStorage.clear();history.replaceState(null,'','/');location.reload();});}
</script>`;

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(env.ctx.api(JSON.parse(body)))); });
    return;
  }
  if (u.pathname === '/session') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(SESSIONS[u.searchParams.get('as')] || null)); }
  if (u.pathname === '/mail') { res.setHeader('content-type', 'text/html; charset=utf-8'); const m = env.stats.mails[env.stats.mails.length - 1]; return res.end(m ? m.htmlBody || m.body : 'no mail'); }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(render().replace('<head>', '<head>' + SHIM));
}).listen(PORT, () => console.log('TA-Connect dev: http://localhost:' + PORT + '/?as=ta | sup | admin'));
