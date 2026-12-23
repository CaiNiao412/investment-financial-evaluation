/*
 * 导出模块（纯函数，不依赖 DOM / 外部库 / 网络）
 *   FinEvalExport.buildDocx(blocks)  → Uint8Array（WordprocessingML 文档包）
 *   FinEvalExport.buildXlsx(workbook) → Uint8Array（SpreadsheetML 工作簿包）
 *   FinEvalExport.zipStore(files)    → Uint8Array（store 方式 ZIP，UTF-8 文件名）
 * 说明：
 *   - XML 元素顺序严格遵循 OOXML schema（pPr / rPr / tcPr / tblPr 等子元素顺序），
 *     保证 Word / WPS / Excel / LibreOffice 打开不报修复提示。
 *   - 文件包仅含最小必要部件，无外链、无宏、无外部关系。
 *   - 浏览器挂到 window.FinEvalExport，Node 走 module.exports。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  if (root) { root.FinEvalExport = api; }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  // =========================================================================
  // 基础工具
  // =========================================================================
  function utf8(str) {
    str = String(str);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var out = [], i, c, c2, cp;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        c2 = str.charCodeAt(++i);
        cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return new Uint8Array(out);
  }

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (typeof data === 'string') return utf8(data);
    if (data && data.buffer) return new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
    return utf8(String(data));
  }

  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function xmlEsc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function colName(i) {
    var s = '', n = i + 1;
    while (n > 0) {
      var r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function dispWidth(s) {
    var str = String(s === null || s === undefined ? '' : s), w = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      w += c >= 0x2E80 ? 2 : 1;
    }
    return w;
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // =========================================================================
  // ZIP（store 方式，无压缩；文件名 UTF-8 标志 0x0800）
  // =========================================================================
  function dosDateTime(d) {
    var y = d.getFullYear();
    if (y < 1980) y = 1980;
    return {
      time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31),
      date: (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
    };
  }

  function zipStore(files, when) {
    var dt = dosDateTime(when || new Date());
    var entries = [];
    var offset = 0, i;
    for (i = 0; i < files.length; i++) {
      var nameBytes = utf8(files[i].name);
      var data = toBytes(files[i].data);
      var crc = crc32(data);
      entries.push({ nameBytes: nameBytes, data: data, crc: crc, offset: offset });
      offset += 30 + nameBytes.length + data.length;
    }
    var localSize = offset;
    var cdSize = 0;
    for (i = 0; i < entries.length; i++) cdSize += 46 + entries[i].nameBytes.length;
    var out = new Uint8Array(localSize + cdSize + 22);
    var dv = new DataView(out.buffer);
    var pos = 0;
    // local headers + data
    var c;
    for (i = 0; i < entries.length; i++) {
      c = entries[i];
      dv.setUint32(pos, 0x04034b50, true); pos += 4;
      dv.setUint16(pos, 20, true); pos += 2;            // version needed
      dv.setUint16(pos, 0x0800, true); pos += 2;        // flags: UTF-8 name
      dv.setUint16(pos, 0, true); pos += 2;             // method: store
      dv.setUint16(pos, dt.time, true); pos += 2;
      dv.setUint16(pos, dt.date, true); pos += 2;
      dv.setUint32(pos, c.crc, true); pos += 4;
      dv.setUint32(pos, c.data.length, true); pos += 4;
      dv.setUint32(pos, c.data.length, true); pos += 4;
      dv.setUint16(pos, c.nameBytes.length, true); pos += 2;
      dv.setUint16(pos, 0, true); pos += 2;
      out.set(c.nameBytes, pos); pos += c.nameBytes.length;
      out.set(c.data, pos); pos += c.data.length;
    }
    // central directory
    var cdStart = pos;
    for (i = 0; i < entries.length; i++) {
      c = entries[i];
      dv.setUint32(pos, 0x02014b50, true); pos += 4;
      dv.setUint16(pos, 20, true); pos += 2;            // version made by
      dv.setUint16(pos, 20, true); pos += 2;            // version needed
      dv.setUint16(pos, 0x0800, true); pos += 2;
      dv.setUint16(pos, 0, true); pos += 2;
      dv.setUint16(pos, dt.time, true); pos += 2;
      dv.setUint16(pos, dt.date, true); pos += 2;
      dv.setUint32(pos, c.crc, true); pos += 4;
      dv.setUint32(pos, c.data.length, true); pos += 4;
      dv.setUint32(pos, c.data.length, true); pos += 4;
      dv.setUint16(pos, c.nameBytes.length, true); pos += 2;
      dv.setUint16(pos, 0, true); pos += 2;             // extra len
      dv.setUint16(pos, 0, true); pos += 2;             // comment len
      dv.setUint16(pos, 0, true); pos += 2;             // disk number
      dv.setUint16(pos, 0, true); pos += 2;             // internal attrs
      dv.setUint32(pos, 0, true); pos += 4;             // external attrs
      dv.setUint32(pos, c.offset, true); pos += 4;
      out.set(c.nameBytes, pos); pos += c.nameBytes.length;
    }
    // end of central directory
    dv.setUint32(pos, 0x06054b50, true); pos += 4;
    dv.setUint16(pos, 0, true); pos += 2;
    dv.setUint16(pos, 0, true); pos += 2;
    dv.setUint16(pos, entries.length, true); pos += 2;
    dv.setUint16(pos, entries.length, true); pos += 2;
    dv.setUint32(pos, cdSize, true); pos += 4;
    dv.setUint32(pos, cdStart, true); pos += 4;
    dv.setUint16(pos, 0, true); pos += 2;
    return out;
  }

  // =========================================================================
  // Excel（.xlsx）生成
  // 工作簿：{ sheets: [{ name, freeze?, cols?:[width], rows:[row] }] }
  // 行：{ kind: 'title'|'meta'|'section'|'blank'|'header'|'data'|'note', cls?, span?, cells:[cell] }
  // 单元格：string | { v:number, fmt:'money'|'money4'|'pct'|'pct4'|'int' }
  // =========================================================================
  var STYLE_DEFS = [
    { font: 0 },                                                                                   // 0 default
    { font: 2, align: 'left' },                                                                    // 1 title
    { font: 3, align: 'left', wrap: true },                                                        // 2 meta
    { font: 1, align: 'left' },                                                                    // 3 section
    { font: 1, fill: 2, border: 1, align: 'center', wrap: true },                                  // 4 header
    { font: 0, border: 1, align: 'left', wrap: true },                                             // 5 text
    { font: 0, border: 1, fmt: 164, align: 'right' },                                              // 6 money2
    { font: 1, fill: 4, border: 1, align: 'left', wrap: true },                                    // 7 textSub
    { font: 1, fill: 4, border: 1, fmt: 164, align: 'right' },                                     // 8 money2Sub
    { font: 0, border: 1, fmt: 165, align: 'right' },                                              // 9 num4
    { font: 0, border: 1, fmt: 10, align: 'right' },                                               // 10 pct2
    { font: 0, border: 1, fmt: 166, align: 'right' },                                              // 11 pct4
    { font: 3, align: 'left', wrap: true },                                                        // 12 note
    { font: 0, border: 1, fmt: 167, align: 'right' },                                              // 13 int
    { font: 1, fill: 3, border: 1, align: 'left', wrap: true },                                    // 14 textKey
    { font: 1, fill: 3, border: 1, fmt: 164, align: 'right' },                                     // 15 money2Key
    { font: 1, fill: 3, border: 1, fmt: 165, align: 'right' },                                     // 16 num4Key
    { font: 1, fill: 3, border: 1, fmt: 10, align: 'right' },                                      // 17 pct2Key
    { font: 1, fill: 4, border: 1, fmt: 165, align: 'right' },                                     // 18 num4Sub
    { font: 1, fill: 4, border: 1, fmt: 10, align: 'right' },                                      // 19 pct2Sub
    { font: 1, fill: 4, border: 1, fmt: 167, align: 'right' },                                     // 20 intSub
    { font: 1, fill: 3, border: 1, fmt: 167, align: 'right' },                                     // 21 intKey
    { font: 1, fill: 4, border: 1, fmt: 166, align: 'right' },                                     // 22 pct4Sub
    { font: 1, fill: 3, border: 1, fmt: 166, align: 'right' }                                      // 23 pct4Key
  ];
  var STYLE_MAP = {
    '': { money: 6, money4: 9, pct: 10, pct4: 11, 'int': 13 },
    'Sub': { money: 8, money4: 18, pct: 19, pct4: 22, 'int': 20 },
    'Key': { money: 15, money4: 16, pct: 17, pct4: 23, 'int': 21 }
  };

  function xfXML(def) {
    var attrs = 'numFmtId="' + (def.fmt || 0) + '" fontId="' + (def.font || 0) + '" fillId="' + (def.fill || 0) +
      '" borderId="' + (def.border || 0) + '" xfId="0"';
    if (def.fmt) attrs += ' applyNumberFormat="1"';
    if (def.font) attrs += ' applyFont="1"';
    if (def.fill) attrs += ' applyFill="1"';
    if (def.border) attrs += ' applyBorder="1"';
    var align = '';
    if (def.align || def.wrap) {
      align = '<alignment' + (def.align ? ' horizontal="' + def.align + '"' : '') +
        ' vertical="' + (def.border ? 'center' : 'top') + '"' + (def.wrap ? ' wrapText="1"' : '') + '/>';
      attrs += ' applyAlignment="1"';
    }
    return '<xf ' + attrs + (align ? '>' + align + '</xf>' : '/>');
  }

  function xlsxStylesXML() {
    var numFmts = '<numFmts count="4">' +
      '<numFmt numFmtId="164" formatCode="#,##0.00;[Red]-#,##0.00"/>' +
      '<numFmt numFmtId="165" formatCode="#,##0.0000;[Red]-#,##0.0000"/>' +
      '<numFmt numFmtId="166" formatCode="0.0000%"/>' +
      '<numFmt numFmtId="167" formatCode="#,##0;[Red]-#,##0"/>' +
      '</numFmts>';
    var fonts = '<fonts count="4">' +
      '<font><sz val="10"/><name val="Microsoft YaHei"/><family val="2"/></font>' +
      '<font><b/><sz val="10"/><name val="Microsoft YaHei"/><family val="2"/></font>' +
      '<font><b/><sz val="14"/><color rgb="FF1F2937"/><name val="Microsoft YaHei"/><family val="2"/></font>' +
      '<font><sz val="9"/><color rgb="FF64748B"/><name val="Microsoft YaHei"/><family val="2"/></font>' +
      '</fonts>';
    var fills = '<fills count="5">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFE8F7F1"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F6F9"/><bgColor indexed="64"/></patternFill></fill>' +
      '</fills>';
    var borders = '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFB8C4D0"/></left><right style="thin"><color rgb="FFB8C4D0"/></right>' +
      '<top style="thin"><color rgb="FFB8C4D0"/></top><bottom style="thin"><color rgb="FFB8C4D0"/></bottom><diagonal/></border>' +
      '</borders>';
    var xfs = '';
    for (var i = 0; i < STYLE_DEFS.length; i++) xfs += xfXML(STYLE_DEFS[i]);
    return XML_DECL +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      numFmts + fonts + fills + borders +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + STYLE_DEFS.length + '">' + xfs + '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';
  }

  function sanitizeSheetName(name, used) {
    var n = String(name || 'Sheet').replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!n) n = 'Sheet';
    if (n.length > 31) n = n.slice(0, 31);
    var base = n, k = 2;
    while (used[n]) {
      var suf = ' (' + k + ')';
      n = base.slice(0, 31 - suf.length) + suf;
      k++;
    }
    used[n] = true;
    return n;
  }

  function cellText(c) {
    if (c === null || c === undefined) return '';
    if (typeof c === 'object') return c.v === null || c.v === undefined ? '' : String(c.v);
    return String(c);
  }
  function cellNum(c) {
    if (c !== null && typeof c === 'object' && typeof c.v === 'number' && isFinite(c.v)) return c;
    return null;
  }

  function strCellXml(ref, text, style) {
    if (text === '') return '<c r="' + ref + '" s="' + style + '"/>';
    return '<c r="' + ref + '" s="' + style + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(text) + '</t></is></c>';
  }

  function buildSheetXML(sheet) {
    var rows = sheet.rows || [];
    var colCount = 1, i;
    rows.forEach(function (row) {
      var len = row.cells ? row.cells.length : 0;
      if (row.span && row.span > len) len = row.span;
      if (len > colCount) colCount = len;
    });
    // 列宽估算（CJK 记 2 字符）
    var widths = [];
    for (i = 0; i < colCount; i++) widths[i] = 0;
    rows.forEach(function (row) {
      var k = row.kind || 'data';
      if (k === 'title' || k === 'meta' || k === 'note' || k === 'section' || !row.cells) return;
      for (var ci = 0; ci < row.cells.length; ci++) {
        var w = dispWidth(cellText(row.cells[ci]));
        if (w > widths[ci]) widths[ci] = w;
      }
    });
    var cols = [], totalW = 0;
    for (i = 0; i < colCount; i++) {
      var cw = sheet.cols && sheet.cols[i] ? sheet.cols[i] : clamp(widths[i] + 2, 8, 46);
      cols[i] = cw;
      totalW += cw;
    }
    var colsXml = '<cols>';
    for (i = 0; i < colCount; i++) {
      colsXml += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + cols[i] + '" customWidth="1"/>';
    }
    colsXml += '</cols>';

    var rowsXml = [], merges = [];
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r], kind = row.kind || 'data', rn = r + 1;
      if (kind === 'blank') continue;
      var cells = row.cells || [];
      if (kind === 'title' || kind === 'meta' || kind === 'note') {
        var span = row.span || colCount;
        if (span > colCount) span = colCount;
        var style = kind === 'title' ? 1 : (kind === 'meta' ? 2 : 12);
        var txt = cells.length ? cellText(cells[0]) : '';
        var lines = Math.max(1, Math.ceil(dispWidth(txt) / Math.max(10, totalW)));
        var ht = kind === 'title' ? 22 : Math.max(15, lines * 14 + 4);
        var attrs = ' r="' + rn + '"';
        if (ht !== 15) attrs += ' ht="' + ht + '" customHeight="1"';
        rowsXml.push('<row' + attrs + '>' + strCellXml('A' + rn, txt, style) + '</row>');
        if (span > 1) merges.push('A' + rn + ':' + colName(span - 1) + rn);
        continue;
      }
      if (kind === 'section') {
        rowsXml.push('<row r="' + rn + '">' + strCellXml('A' + rn, cellText(cells[0]), 3) + '</row>');
        continue;
      }
      var hi = '';
      var cls = ' ' + (row.cls || '') + ' ';
      if (kind === 'data' || kind === 'header') {
        if (cls.indexOf(' key-row ') >= 0) hi = 'Key';
        else if (cls.indexOf(' major ') >= 0 || cls.indexOf(' subtotal-row ') >= 0) hi = 'Sub';
      }
      var xml = '';
      for (var c = 0; c < cells.length; c++) {
        var ref = colName(c) + rn, cell = cells[c];
        if (kind === 'header') {
          xml += strCellXml(ref, cellText(cell), 4);
          continue;
        }
        var num = cellNum(cell);
        if (num) {
          var sid = STYLE_MAP[hi][num.fmt || 'money'] || STYLE_MAP[hi].money;
          var nv = Math.abs(num.v) < 1e-12 ? 0 : num.v;
          xml += '<c r="' + ref + '" s="' + sid + '"><v>' + String(nv) + '</v></c>';
        } else {
          xml += strCellXml(ref, cellText(cell), hi === 'Key' ? 14 : (hi === 'Sub' ? 7 : 5));
        }
      }
      rowsXml.push('<row r="' + rn + '">' + xml + '</row>');
    }

    var freeze = sheet.freeze || 0;
    var view = '<sheetViews><sheetView workbookViewId="0">';
    if (freeze > 0) {
      view += '<pane ySplit="' + freeze + '" topLeftCell="A' + (freeze + 1) + '" activePane="bottomLeft" state="frozen"/>' +
        '<selection pane="bottomLeft" activeCell="A' + (freeze + 1) + '" sqref="A' + (freeze + 1) + '"/>';
    }
    view += '</sheetView></sheetViews>';

    return XML_DECL +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      view + '<sheetFormatPr defaultRowHeight="15"/>' + colsXml +
      '<sheetData>' + rowsXml.join('') + '</sheetData>' +
      (merges.length ? '<mergeCells count="' + merges.length + '">' + merges.map(function (m) {
        return '<mergeCell ref="' + m + '"/>';
      }).join('') + '</mergeCells>' : '') +
      '</worksheet>';
  }

  function buildXlsx(workbook) {
    var sheets = (workbook && workbook.sheets) || [];
    var used = {};
    var names = sheets.map(function (s) { return sanitizeSheetName(s.name, used); });
    var files = [];
    var types = XML_DECL + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    var wbSheets = '', wbRels = '';
    for (var i = 0; i < sheets.length; i++) {
      var n = i + 1;
      types += '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      wbSheets += '<sheet name="' + xmlEsc(names[i]) + '" sheetId="' + n + '" r:id="rId' + n + '"/>';
      wbRels += '<Relationship Id="rId' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/>';
      files.push({ name: 'xl/worksheets/sheet' + n + '.xml', data: buildSheetXML(sheets[i]) });
    }
    types += '</Types>';
    wbRels += '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
    files.unshift(
      { name: '[Content_Types].xml', data: types },
      { name: '_rels/.rels', data: XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: XML_DECL + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + wbSheets + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRels + '</Relationships>' },
      { name: 'xl/styles.xml', data: xlsxStylesXML() }
    );
    return zipStore(files);
  }

  // =========================================================================
  // Word（.docx）生成
  // blocks：
  //   { type:'title', text } / { type:'subtitle', text } / { type:'meta', text }
  //   { type:'heading', level:1|2|3, text, pageBreak? }
  //   { type:'para', text? | runs:[{t,b?,color?}], bold?, size?, color?, align?, indent?, spaceAfter?, keepNext? }
  //   { type:'bullet', text }
  //   { type:'table', title?, unit?, head:[], rows:[{cells:[], kind:'data'|'major'|'sub'|'key'}], align?:[], widths?:[], note?:[lines], pageBreakBefore? }
  //   { type:'pagebreak' }
  // =========================================================================
  var CONTENT_W = 9858; // A4 宽 11906 − 左右边距 1024×2（twips）
  var FONT_BODY = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="宋体" w:cs="Times New Roman"/>';
  var FONT_HEAD = '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="黑体" w:cs="Times New Roman"/>';

  function dRun(text, rPr) {
    return '<w:r>' + (rPr ? '<w:rPr>' + rPr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + xmlEsc(text) + '</w:t></w:r>';
  }
  function dPara(pPr, runsXml) {
    return '<w:p>' + (pPr ? '<w:pPr>' + pPr + '</w:pPr>' : '') + runsXml + '</w:p>';
  }
  function rPrBody(size, bold, color, head) {
    return (head ? FONT_HEAD : FONT_BODY) + (bold ? '<w:b/>' : '') +
      (color ? '<w:color w:val="' + color + '"/>' : '') +
      '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/>';
  }

  function docParaXML(b) {
    var align = b.align || '';
    var size = b.size || 21;
    var color = b.color || '';
    var pPr, runs;
    if (b.type === 'title') {
      pPr = '<w:pStyle w:val="Title"/><w:spacing w:before="200" w:after="80" w:line="300" w:lineRule="auto"/><w:jc w:val="center"/>';
      return dPara(pPr, dRun(b.text || '', rPrBody(44, true, '0F172A', true)));
    }
    if (b.type === 'subtitle') {
      pPr = '<w:pStyle w:val="Subtitle"/><w:spacing w:before="0" w:after="80" w:line="300" w:lineRule="auto"/><w:jc w:val="center"/>';
      return dPara(pPr, dRun(b.text || '', rPrBody(26, true, '0F766E', true)));
    }
    if (b.type === 'meta') {
      pPr = '<w:spacing w:before="0" w:after="40" w:line="260" w:lineRule="auto"/><w:jc w:val="center"/>';
      return dPara(pPr, dRun(b.text || '', rPrBody(18, false, '64748B', false)));
    }
    if (b.type === 'heading') {
      var lv = b.level || 1;
      var hsz = lv === 1 ? 30 : lv === 2 ? 24 : 22;
      var before = lv === 1 ? 320 : lv === 2 ? 240 : 160;
      var after = lv === 1 ? 140 : 90;
      // CT_PPr 顺序：pStyle, keepNext, pageBreakBefore, pBdr, spacing
      pPr = '<w:pStyle w:val="Heading' + lv + '"/><w:keepNext/>' +
        (b.pageBreak ? '<w:pageBreakBefore/>' : '') +
        (lv === 1 ? '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="0F766E"/></w:pBdr>' : '') +
        '<w:spacing w:before="' + before + '" w:after="' + after + '" w:line="290" w:lineRule="auto"/>';
      return dPara(pPr, dRun(b.text || '', rPrBody(hsz, true, lv === 1 ? '0F172A' : '134E4A', true)));
    }
    // para / bullet
    var isBullet = b.type === 'bullet';
    pPr = (b.keepNext ? '<w:keepNext/>' : '') +
      '<w:spacing w:before="' + (b.spaceBefore || 0) + '" w:after="' + (b.spaceAfter === undefined ? 80 : b.spaceAfter) + '" w:line="300" w:lineRule="auto"/>' +
      (b.indent || isBullet ? '<w:ind w:left="' + (b.indent || 300) + '"' + (isBullet ? ' w:hanging="180"' : '') + '/>' : '') +
      (align ? '<w:jc w:val="' + align + '"/>' : '');
    if (b.runs && b.runs.length) {
      var rr = '';
      for (var i = 0; i < b.runs.length; i++) {
        var r = b.runs[i];
        rr += dRun(r.t || '', rPrBody(size, r.b || b.bold, r.color || color, false));
      }
      runs = rr;
    } else {
      runs = dRun((isBullet ? '• ' : '') + (b.text || ''), rPrBody(size, b.bold, color, false));
    }
    return dPara(pPr, runs);
  }

  function docTableXML(b) {
    var head = b.head || [], n = head.length;
    if (!n) return '';
    var rows = b.rows || [];
    var align = (b.align && b.align.length) ? b.align : head.map(function () { return 'left'; });
    var weights = b.widths || [];
    var sumW = 0, i;
    for (i = 0; i < n; i++) sumW += (weights[i] || 1);
    var widths = [], acc = 0;
    for (i = 0; i < n; i++) {
      var cw = i === n - 1 ? CONTENT_W - acc : Math.round(CONTENT_W * (weights[i] || 1) / sumW);
      widths[i] = cw; acc += cw;
    }
    var fontHalf = b.fontHalf || (n <= 4 ? 18 : (n <= 7 ? 15 : (n <= 14 ? 14 : 12)));
    var out = [];
    if (b.title) {
      var titleRuns = dRun(b.title, rPrBody(21, true, '0F172A', true));
      if (b.unit) titleRuns += dRun('　' + b.unit, rPrBody(17, false, '64748B', false));
      // CT_PPr 顺序：pStyle, keepNext, pageBreakBefore, spacing
      var tpPr = '<w:pStyle w:val="Heading3"/><w:keepNext/>' +
        (b.pageBreakBefore ? '<w:pageBreakBefore/>' : '') +
        '<w:spacing w:before="' + (b.pageBreakBefore ? 0 : 160) + '" w:after="60" w:line="280" w:lineRule="auto"/>';
      out.push(dPara(tpPr, titleRuns));
    } else if (b.pageBreakBefore) {
      out.push('<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>');
    }
    // 边框顺序：top, left, bottom, right, insideH, insideV
    var borders = '<w:tblBorders>' +
      '<w:top w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>' +
      '<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>' +
      '<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
      '</w:tblBorders>';
    // CT_TblPr 顺序：tblW, jc, tblBorders, tblLayout, tblCellMar
    var tbl = '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:jc w:val="center"/>' +
      borders +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar><w:top w:w="20" w:type="dxa"/><w:left w:w="50" w:type="dxa"/><w:bottom w:w="20" w:type="dxa"/><w:right w:w="50" w:type="dxa"/></w:tblCellMar>' +
      '</w:tblPr><w:tblGrid>' +
      widths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') +
      '</w:tblGrid>';

    function cellXml(text, ci, kind, isHead) {
      var al;
      if (isHead) al = align[ci] === 'right' ? 'center' : (align[ci] || 'left');
      else al = align[ci] || 'left';
      var fill = isHead ? 'E1E9F2' : (kind === 'key' ? 'E8F7F1' : ((kind === 'sub' || kind === 'major') ? 'F3F6F9' : 'FFFFFF'));
      var bold = isHead || kind === 'key' || kind === 'sub' || kind === 'major';
      var rPr = rPrBody(fontHalf, bold, isHead ? '1E293B' : '0F172A', false);
      var pPr = '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="' + al + '"/>';
      return '<w:tc><w:tcPr><w:tcW w:w="' + widths[ci] + '" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="' + fill + '"/><w:vAlign w:val="center"/></w:tcPr>' +
        dPara(pPr, dRun(text === null || text === undefined ? '' : String(text), rPr)) + '</w:tc>';
    }

    tbl += '<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>';
    for (i = 0; i < n; i++) tbl += cellXml(head[i], i, 'head', true);
    tbl += '</w:tr>';
    rows.forEach(function (row) {
      var kind = row.kind || 'data';
      var cells = row.cells || [];
      var tr = '<w:tr><w:trPr><w:cantSplit/></w:trPr>';
      for (var ci = 0; ci < n; ci++) tr += cellXml(cells[ci] === undefined ? '' : cells[ci], ci, kind, false);
      tbl += tr + '</w:tr>';
    });
    tbl += '</w:tbl>';
    out.push(tbl);
    (b.note || []).forEach(function (line) {
      out.push(dPara('<w:spacing w:before="40" w:after="30" w:line="250" w:lineRule="auto"/>', dRun(line, rPrBody(16, false, '64748B', false))));
    });
    out.push(dPara('<w:spacing w:before="0" w:after="60" w:line="120" w:lineRule="auto"/>', ''));
    return out.join('');
  }

  function docxStylesXML() {
    return XML_DECL + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults>' +
      '<w:rPrDefault><w:rPr>' + FONT_BODY + '<w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
      '</w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="200" w:after="80"/><w:jc w:val="center"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="黑体"/><w:b/><w:color w:val="0F172A"/><w:sz w:val="44"/><w:szCs w:val="44"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="0F766E"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="0F766E"/></w:pBdr><w:spacing w:before="320" w:after="140"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="黑体"/><w:b/><w:color w:val="0F172A"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="90"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="黑体"/><w:b/><w:color w:val="134E4A"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="黑体"/><w:b/><w:color w:val="134E4A"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
      '</w:styles>';
  }

  function buildDocx(blocks) {
    var body = '';
    (blocks || []).forEach(function (b) {
      if (!b) return;
      if (b.type === 'pagebreak') { body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; return; }
      if (b.type === 'blank') { body += '<w:p/>'; return; }
      if (b.type === 'table') { body += docTableXML(b); return; }
      body += docParaXML(b);
    });
    body += '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1024" w:bottom="1134" w:left="1024" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
    var doc = XML_DECL + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:body>' + body + '</w:body></w:document>';
    var files = [
      {
        name: '[Content_Types].xml',
        data: XML_DECL + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
          '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
          '</Types>'
      },
      {
        name: '_rels/.rels',
        data: XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
          '</Relationships>'
      },
      { name: 'word/document.xml', data: doc },
      { name: 'word/styles.xml', data: docxStylesXML() },
      {
        name: 'word/_rels/document.xml.rels',
        data: XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '</Relationships>'
      }
    ];
    return zipStore(files);
  }

  return {
    version: '1.0.0',
    utf8: utf8,
    crc32: crc32,
    xmlEsc: xmlEsc,
    colName: colName,
    zipStore: zipStore,
    buildXlsx: buildXlsx,
    buildDocx: buildDocx
  };
});
