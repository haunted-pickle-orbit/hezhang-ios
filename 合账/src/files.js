// Keep all statement bytes on the device. Ledger.parse handles the accounting rules.
;(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const MAX_FILE = 16 * MiB, MAX_EXPANDED = 32 * MiB, MAX_ENTRIES = 512;
  const MAX_ROWS = 20000, MAX_COLS = 256, MAX_CELLS = 300000;
  const tooLarge = '账单太大，请缩短导出时间范围，分几次导入。';
  const corrupt = '压缩包或表格不完整，请重新下载原始账单。';
  const encrypted = '请先用账单密码解压，再选择里面的微信 XLSX 或支付宝 CSV 文件。';
  const invalid = '请选择微信或支付宝「用于个人对账」的 XLSX 或 CSV 文件。';
  const fail = message => { throw new Error(message); };

  function identify(rows, name) {
    for (const row of rows.slice(0, 100)) {
      const fields = row.map(v => v.trim());
      if (fields.some(s => /微信支付账单|微信支付交易明细/.test(s))) return '微信';
      if (fields.some(s => /支付宝(?:交易记录|交易明细|账单|账户)/.test(s))) return '支付宝';
      if (fields.includes('交易时间')) {
        if (fields.includes('交易分类') || fields.includes('对方账号')) return '支付宝';
        if (fields.includes('当前状态') || fields.includes('交易单号')) return '微信';
      }
    }
    if (/微信|wechat|weixin|wxpay|tenpay/i.test(name)) return '微信';
    if (/支付宝|alipay/i.test(name)) return '支付宝';
    return '';
  }

  function decode(bytes, allowGB) {
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      if (allowGB) {
        try { return new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
        catch { /* report a readable error below */ }
      }
      fail('账单文字无法读取，请选择未经编辑的原始文件，或另存为 UTF-8 CSV。');
    }
  }

  function parseCSV(bytes) {
    const text = decode(bytes, true);
    if (/\x00|^\s*(?:%PDF-|<!doctype html|<html)/i.test(text)) fail(invalid);
    // The first few lines of a statement may contain prose and no separators.
    const header = text.slice(0, 65536).split(/[\r\n]/).find(line =>
      /时间|日期/.test(line) && line.includes('金额'));
    const delimiter = header && header.split('\t').length > header.split(',').length ? '\t' : ',';
    const rows = [];
    let row = [], value = '', quoted = false, cells = 0;
    function pushCell() {
      if (row.length >= MAX_COLS || ++cells > MAX_CELLS) fail(tooLarge);
      row.push(value);
      value = '';
    }
    function pushRow() {
      if (rows.length >= MAX_ROWS) fail(tooLarge);
      pushCell();
      rows.push(row);
      row = [];
    }
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') value += ch;
        else if (text[i + 1] === '"') { value += '"'; i++; }
        else quoted = false;
      } else if (ch === '"' && (!value || /^\s*=?$/.test(value))) {
        value = '';
        quoted = true;
      } else if (ch === delimiter) pushCell();
      else if (ch === '\r' || ch === '\n') {
        pushRow();
        if (ch === '\r' && text[i + 1] === '\n') i++;
      } else value += ch;
      if (value.length > 100000) fail('账单中有异常长的字段，请检查文件格式。');
    }
    if (quoted) fail('CSV 引号没有闭合，请重新导出完整的账单。');
    if (row.length || value || text.endsWith('"')) pushRow();
    return rows;
  }

  // Inspect the central directory before JSZip loads any compressed entries.
  function preflight(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = p => view.getUint16(p, true);
    const u32 = p => view.getUint32(p, true);
    let end = bytes.length - 22;
    for (; end >= Math.max(0, bytes.length - 65557); end--) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    }
    if (end < Math.max(0, bytes.length - 65557)) fail(corrupt);
    const count = u16(end + 10);
    if (count > MAX_ENTRIES) fail(tooLarge);
    if (!count || u16(end + 4) || u16(end + 6) || u16(end + 8) !== count) fail(corrupt);
    let p = u32(end + 16), expanded = 0;
    if (p + u32(end + 12) !== end) fail(corrupt);
    for (let n = 0; n < count; n++) {
      if (p + 46 > end || u32(p) !== 0x02014b50) fail(corrupt);
      if (u16(p + 8) & 1 || u16(p + 10) === 99) fail(encrypted);
      const local = u32(p + 42);
      if (local + 30 > end || u32(local) !== 0x04034b50) fail(corrupt);
      if (u16(local + 6) & 1) fail(encrypted);
      if (local + 30 + u16(local + 26) + u16(local + 28) + u32(p + 20) > end) fail(corrupt);
      expanded += u32(p + 24);
      if (expanded > MAX_EXPANDED || u32(p + 24) > MAX_FILE) fail(tooLarge);
      p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
    }
    if (p !== end) fail(corrupt);
  }

  // Enforce a second limit on the actual inflated bytes, including nested XLSX files.
  function unpack(entry, budget) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      const stream = entry.internalStream('uint8array');
      stream.on('data', chunk => {
        size += chunk.length;
        budget.left -= chunk.length;
        if (size > MAX_FILE || budget.left < 0) {
          stream.pause();
          reject(new Error(tooLarge));
        } else chunks.push(chunk);
      });
      stream.on('error', () => reject(new Error(corrupt)));
      stream.on('end', () => {
        const data = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
        resolve(data);
      });
      stream.resume();
    });
  }

  const descendants = (node, name) => node.getElementsByTagNameNS('*', name);
  async function xml(entry, budget) {
    const text = decode(await unpack(entry, budget), false);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail(corrupt);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (descendants(doc, 'parsererror').length) fail(corrupt);
    return doc;
  }

  function richText(cell) {
    let value = '';
    for (const part of descendants(cell, 't')) {
      if (part.parentNode.localName !== 'rPh') value += part.textContent;
    }
    return value.replace(/_x(000A|000D|0009|005F)_/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
  }

  function dateStyles(doc) {
    const formats = new Set(), styles = new Set();
    for (const fmt of descendants(doc, 'numFmt')) {
      const code = (fmt.getAttribute('formatCode') || '').replace(/"[^"]*"|\[[^\]]*\]/g, '');
      if (/[yd]/i.test(code)) formats.add(Number(fmt.getAttribute('numFmtId')));
    }
    const xfs = descendants(doc, 'cellXfs')[0];
    if (xfs) Array.from(descendants(xfs, 'xf')).forEach((xf, i) => {
      const id = Number(xf.getAttribute('numFmtId'));
      if (formats.has(id) || (id >= 14 && id <= 22) || (id >= 27 && id <= 36)
          || (id >= 50 && id <= 58)) styles.add(i);
    });
    return styles;
  }

  function excelDate(value, from1904) {
    const serial = Number(value);
    if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return value;
    // Preserve the wall-clock time. An Excel serial has no timezone.
    const base = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    return new Date(base + Math.round(serial * 86400) * 1000).toISOString().slice(0, 19).replace('T', ' ');
  }

  function sheetRows(doc, shared, styles, from1904) {
    const rows = [], dates = new Set();
    let cells = 0;
    const sheet = descendants(doc, 'sheetData')[0];
    if (!sheet) return rows;
    for (const sourceRow of sheet.children) {
      if (sourceRow.localName !== 'row') continue;
      if (rows.length >= MAX_ROWS) fail(tooLarge);
      const row = [];
      for (const c of sourceRow.children) {
        if (c.localName !== 'c') continue;
        const ref = (c.getAttribute('r') || '').match(/^[A-Z]+/i);
        let column = 0;
        if (ref) for (const ch of ref[0].toUpperCase()) column = column * 26 + ch.charCodeAt(0) - 64;
        const i = column ? column - 1 : row.length;
        if (i >= MAX_COLS) fail(tooLarge);
        while (row.length < i) row.push('');
        const type = c.getAttribute('t');
        let value = descendants(c, 'v')[0]?.textContent ?? '';
        if (type === 'inlineStr') value = richText(c);
        else if (type === 's' && value !== '') {
          const s = shared[Number(value)];
          if (s === undefined) fail(corrupt);
          value = s;
        } else if (type === 'd') value = value.replace('T', ' ').slice(0, 19);
        else if ((!type || type === 'n') && (dates.has(i) || styles.has(Number(c.getAttribute('s'))))) {
          value = excelDate(value, from1904);
        }
        if (/^(交易时间|交易日期时间|交易日期|支付时间|付款时间|交易创建时间|创建时间)$/.test(value.trim())) dates.add(i);
        row[i] = value;
      }
      cells += row.length;
      if (cells > MAX_CELLS) fail(tooLarge);
      if (row.length) rows.push(row);
    }
    return rows;
  }

  async function readSheet(zip, sheets, budget) {
    const shared = [];
    const strings = zip.file('xl/sharedStrings.xml');
    if (strings) {
      const data = await xml(strings, budget);
      for (const s of descendants(data, 'si')) {
        if (shared.length >= MAX_CELLS) fail(tooLarge);
        shared.push(richText(s));
      }
    }
    const stylesFile = zip.file('xl/styles.xml'), workbook = zip.file('xl/workbook.xml');
    const styles = stylesFile ? dateStyles(await xml(stylesFile, budget)) : new Set();
    const props = workbook && descendants(await xml(workbook, budget), 'workbookPr')[0];
    const from1904 = /^(1|true)$/i.test(props?.getAttribute('date1904') || '');
    let first = [];
    for (const sheet of sheets.slice(0, 8)) {
      const rows = sheetRows(await xml(sheet, budget), shared, styles, from1904);
      if (rows.some(row => row.some(v => v.includes('时间')) && row.some(v => v.includes('金额')))) return rows;
      if (!first.length) first = rows;
    }
    return first;
  }

  async function readBytes(bytes, name, budget, nested) {
    if (!bytes.length) fail('文件是空的，请重新下载账单。');
    if (bytes.length > MAX_FILE) fail(tooLarge);
    let rows;
    if (bytes[0] === 80 && bytes[1] === 75) {
      preflight(bytes);
      if (!globalThis.JSZip) fail('表格读取组件尚未加载，请刷新后重试。');
      let zip;
      try { zip = await globalThis.JSZip.loadAsync(bytes); }
      catch (e) { fail(/encrypt/i.test(e.message) ? encrypted : corrupt); }
      const sheets = zip.file(/^xl\/worksheets\/[^/]+\.xml$/i);
      if (!sheets.length) {
        const candidates = zip.file(/\.(?:csv|xlsx)$/i).filter(f => !/(?:^|\/)(?:__MACOSX\/|\.)/.test(f.name));
        if (nested || candidates.length !== 1) fail('请先解压，再分别选择里面的 XLSX 或 CSV 账单。');
        const entry = candidates[0];
        return readBytes(await unpack(entry, budget), entry.name, budget, true);
      }
      rows = await readSheet(zip, sheets, budget);
    } else {
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) fail('不支持旧版 XLS 或加密表格，请导入已解压的原始 XLSX 或 CSV。');
      if (/\.(xlsx|zip)$/i.test(name)) fail(corrupt);
      if (name.includes('.') && !/\.(csv|txt)$/i.test(name)) fail(invalid);
      rows = parseCSV(bytes);
    }
    if (!rows.some(row => row.some(v => v.trim()))) fail('文件中没有可读取的账单。');
    return { rows, sourceHint: identify(rows, name) };
  }

  globalThis.BillFiles = {
    async read(file) {
      if (!file || typeof file.arrayBuffer !== 'function') fail(invalid);
      if (file.size > MAX_FILE) fail(tooLarge);
      let data;
      try { data = await file.arrayBuffer(); }
      catch { fail('无法读取文件，请先将账单下载到本机后再选择。'); }
      return readBytes(new Uint8Array(data), file.name || '', { left: MAX_EXPANDED }, false);
    },
  };
})();
