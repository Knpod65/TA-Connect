/**
 * ตรวจหน้าเว็บแบบคงที่: include ครบ, JavaScript ในไฟล์ HTML ไม่มี syntax error, ทุกหน้าที่ลิงก์ถึงมีอยู่จริง
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '..', 'src');
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const controller = read('Controller.gs');
const includable = Object.keys(eval('(' + controller.match(/INCLUDABLE_ = (\{[^}]*\})/)[1] + ')'));
const index = read('Index.html');
const included = [...index.matchAll(/include\('(\w+)'\)/g)].map(m => m[1]);

test('Index include เฉพาะไฟล์ที่อนุญาตและมีไฟล์อยู่จริง', () => {
  for (const n of included) {
    assert.ok(includable.includes(n), n + ' ไม่อยู่ใน INCLUDABLE_');
    assert.ok(fs.existsSync(path.join(SRC, n + '.html')), n + '.html หายไป');
  }
  for (const n of includable) assert.ok(included.includes(n), n + ' อนุญาตไว้แต่ Index ไม่ได้ include');
});

test('JavaScript ในไฟล์ HTML ไม่มี syntax error', () => {
  for (const n of included.concat(['Index'])) {
    const html = read(n + '.html');
    [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => {
      const code = m[1].replace(/<\?=\s*\w+\s*\?>/g, '""');
      assert.doesNotThrow(() => new Function(code), n + '.html script #' + (i + 1));
    });
  }
});

test('ทุกหน้าที่ปุ่มหรือโค้ดพาไป มี TA.route รองรับ', () => {
  const all = included.map(n => read(n + '.html')).join('\n');
  const routes = new Set([...all.matchAll(/TA\.route\('([\w.]+)'/g)].map(m => m[1]));
  const targets = new Set([
    ...[...all.matchAll(/data-go="([\w.]+)"/g)].map(m => m[1]),
    ...[...all.matchAll(/app\.go\('([\w.]+)'/g)].map(m => m[1]),
    ...[...all.matchAll(/\[\s*'([a-z]+\.[a-z]+)'\s*,\s*'[^']+'\s*\]/gi)].map(m => m[1]),
    ...Object.values({ a: 'ta.home', b: 'sup.list', c: 'admin.summary' })
  ]);
  for (const t of targets) assert.ok(routes.has(t), 'ไม่มีหน้า ' + t);
});

test('ทุก action ที่หน้าเว็บเรียก มีใน Controller', () => {
  const all = included.map(n => read(n + '.html')).join('\n');
  const calls = new Set([...all.matchAll(/TA\.api\('([\w.]+)'/g)].map(m => m[1]));
  calls.add('auth.logout');
  for (const a of calls) assert.ok(controller.includes("'" + a + "':"), 'Controller ไม่มี action ' + a);
});
