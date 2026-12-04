/**
 * ตัวจำลองบริการของ Google Apps Script สำหรับรันทดสอบบนเครื่อง (Node 18+)
 * จำลองเฉพาะส่วนที่ TA-Connect ใช้ และนับจำนวนการอ่านเขียนชีตไว้ตรวจว่าเป็นแบบ batch
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function makeEnv(opts = {}) {
  const stats = { getValues: 0, setValues: 0, mails: [], lockAcquired: 0, lockReleased: 0 };
  const state = {
    activeUser: opts.activeUser === undefined ? 'owner@cmu.ac.th' : opts.activeUser,
    effectiveUser: 'owner@cmu.ac.th',
    lockBusy: false,
    mailQuota: 1500,
    webAppUrl: 'https://script.google.com/macros/s/EXAMPLE/exec'
  };
  const books = new Map();
  let ctxRef = null;
  let idSeq = 0;

  class Range {
    constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
    getValues() {
      stats.getValues++;
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          const v = (this.sheet.data[this.r - 1 + i] || [])[this.c - 1 + j];
          row.push(v === undefined || v === null ? '' : v);
        }
        out.push(row);
      }
      return out;
    }
    getDisplayValues() { return this.getValues().map(r => r.map(v => String(v))); }
    setValues(values) {
      stats.setValues++;
      if (values.length !== this.nr || values.some(r => r.length !== this.nc)) {
        throw new Error(`setValues size mismatch: range ${this.nr}x${this.nc}, data ${values.length}x${values[0] && values[0].length}`);
      }
      for (let i = 0; i < this.nr; i++) {
        const ri = this.r - 1 + i;
        while (this.sheet.data.length <= ri) this.sheet.data.push([]);
        for (let j = 0; j < this.nc; j++) {
          let v = values[i][j];
          // ชีตจริงตีความข้อความที่ขึ้นต้นด้วย = เป็นสูตร: จำลองให้เห็นปัญหาถ้าไม่ได้ escape
          if (typeof v === 'string' && v.startsWith('=')) v = '#FORMULA:' + v;
          // คอลัมน์ที่ไม่ใช่ Plain text แปลงข้อความวันที่เป็น Date เหมือนชีตจริง
          const col = this.c + j;
          if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !this.sheet.textCols.has(col)) {
            v = new ctxRef.Date(v + 'T00:00:00+07:00');
          }
          this.sheet.data[ri][this.c - 1 + j] = v;
        }
      }
      return this;
    }
    clearContent() {
      for (let i = 0; i < this.nr; i++) {
        const row = this.sheet.data[this.r - 1 + i];
        if (row) for (let j = 0; j < this.nc; j++) row[this.c - 1 + j] = '';
      }
      return this;
    }
    setNumberFormat(fmt) {
      if (fmt === '@') for (let j = 0; j < this.nc; j++) this.sheet.textCols.add(this.c + j);
      return this;
    }
    setFontWeight() { return this; }
  }

  class Sheet {
    constructor(name) { this.name = name; this.data = []; this.textCols = new Set(); }
    getName() { return this.name; }
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error(`bad range ${r},${c},${nr},${nc}`);
      return new Range(this, r, c, nr, nc);
    }
    getLastRow() {
      for (let i = this.data.length - 1; i >= 0; i--) {
        if ((this.data[i] || []).some(v => v !== '' && v !== null && v !== undefined)) return i + 1;
      }
      return 0;
    }
    getLastColumn() { return this.data.reduce((a, r) => Math.max(a, (r || []).reduce((b, v, j) => (v !== '' && v !== undefined ? j + 1 : b), 0)), 0); }
    getMaxRows() { return Math.max(1000, this.data.length); }
    getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
    setFrozenRows() { return this; }
    clearContents() { this.data = []; return this; }
  }

  class Spreadsheet {
    constructor(name) { this.id = 'SS' + (++idSeq) + 'xxxxxxxxxxxxxxxxxxxxxx'; this.name = name; this.sheets = [new Sheet('Sheet1')]; }
    getId() { return this.id; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
    getSheets() { return this.sheets.slice(); }
    insertSheet(n) {
      if (this.getSheetByName(n)) throw new Error('sheet exists ' + n);
      const s = new Sheet(n); this.sheets.push(s); return s;
    }
    deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
  }

  const cacheStore = new Map();
  const cache = {
    get(k) { const e = cacheStore.get(k); if (!e) return null; if (e.exp < Date.now()) { cacheStore.delete(k); return null; } return e.v; },
    put(k, v, ttl = 600) {
      if (String(k).length > 250) throw new Error('cache key too long');
      if (String(v).length > 100000) throw new Error('cache value too large');
      cacheStore.set(k, { v: String(v), exp: Date.now() + ttl * 1000 });
    },
    remove(k) { cacheStore.delete(k); },
    removeAll(ks) { ks.forEach(k => cacheStore.delete(k)); }
  };

  const props = new Map();
  let lockHeld = false;

  const fmtParts = (date, tz) => {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const p = {};
    f.formatToParts(date).forEach(x => { p[x.type] = x.value; });
    if (p.hour === '24') p.hour = '00';
    return p;
  };

  const ctx = {
    console: { log() {}, error: (...a) => { stats.lastError = a.join(' '); }, warn() {} },
    Logger: { log() {} },
    SpreadsheetApp: {
      create(name) { const s = new Spreadsheet(name); books.set(s.id, s); return s; },
      openById(id) { const s = books.get(id); if (!s) throw new Error('not found ' + id); return s; },
      flush() {}
    },
    LockService: {
      getScriptLock() {
        return {
          tryLock() { if (state.lockBusy || lockHeld) return false; lockHeld = true; stats.lockAcquired++; return true; },
          releaseLock() { if (lockHeld) { lockHeld = false; stats.lockReleased++; } }
        };
      }
    },
    CacheService: { getScriptCache: () => cache },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { props.set(k, String(v)); }
      })
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      sleep() {},
      computeHmacSha256Signature(value, key) {
        return Array.from(crypto.createHmac('sha256', key).update(value, 'utf8').digest()).map(b => (b > 127 ? b - 256 : b));
      },
      formatDate(date, tz, pattern) {
        const p = fmtParts(date, tz);
        return pattern.replace('yyyy', p.year).replace('yy', p.year.slice(2)).replace('MM', p.month)
          .replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
      }
    },
    MailApp: {
      sendEmail(m) { stats.mails.push(m); state.mailQuota--; },
      getRemainingDailyQuota: () => state.mailQuota
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => state.activeUser }),
      getEffectiveUser: () => ({ getEmail: () => state.effectiveUser })
    },
    ScriptApp: { getService: () => ({ getUrl: () => state.webAppUrl || null }) },
    HtmlService: {
      createTemplateFromFile() {
        const nn = (v, name) => { if (v === undefined || v === null) throw new Error('Argument cannot be null: ' + name); };
        const out = {
          setTitle(t) { nn(t, 'title'); out.title = t; return out; },
          addMetaTag(n, c) { nn(n, 'name'); nn(c, 'content'); return out; },
          setXFrameOptionsMode(m) { nn(m, 'mode'); return out; }
        };
        return { evaluate: () => out };
      },
      createHtmlOutputFromFile: () => ({ getContent: () => '' }),
      // Apps Script จริงมีแค่ 2 ค่านี้
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' }
    }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  ctxRef = { Date: vm.runInContext('Date', ctx) };

  // โหลดไฟล์ตามลำดับตัวอักษร (ลำดับที่ไม่เป็นใจที่สุด: Auth/Cache/Controller มาก่อน Config)
  const srcDir = path.join(__dirname, '..', 'src');
  const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.gs')).sort();
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(srcDir, f), 'utf8'), ctx, { filename: f });

  return { ctx, stats, state, books, cache: cacheStore, props, isLocked: () => lockHeld };
}

module.exports = { makeEnv };
