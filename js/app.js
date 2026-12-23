/*
 * 投资项目财务评估系统 · 页面逻辑
 * 依赖（按顺序加载）：engine.js（计算）、example.js（示例数据）、charts.js（SVG 图表）
 * 原则：同一份最新参数 → 一套计算结果 → 同步驱动摘要卡片、图表与全部明细表；参数无效时隐藏全部结果并标明“旧结果已失效”。
 */
(function () {
  'use strict';

  var Engine = window.FinEvalEngine;
  var Charts = window.FinEvalCharts;
  var Exporter = window.FinEvalExport;
  var EXAMPLE = window.FinEvalExample;

  // -------------------------------------------------------------------------
  // 基础工具
  // -------------------------------------------------------------------------
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function attrEsc(s) { return esc(s).replace(/\n/g, '&#10;'); }
  function fmtMoney(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmt2(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return Number(v).toFixed(2);
  }
  function fmtPct(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v * 100).toFixed(2) + '%';
  }
  function fmtPctPlain(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return String(+(v * 100).toFixed(4)) + '%';
  }
  function trimNum(v) { return String(+Number(v).toFixed(6)); }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.abs(v - Math.round(v)) < 1e-9; }
  function parseNum(raw) {
    var s = String(raw).trim().replace(/,/g, '');
    if (s === '') return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function getPath(path) { return Engine.getByPath(state.input, path); }
  function setPath(path, value) {
    var parts = path.split('.');
    var cur = state.input;
    for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
    cur[parts[parts.length - 1]] = value;
  }
  function sameAsExample() {
    return JSON.stringify(state.input) === JSON.stringify(EXAMPLE);
  }

  // -------------------------------------------------------------------------
  // 表单结构定义
  // -------------------------------------------------------------------------
  var SECTIONS = [
    {
      idx: '一', title: '项目与计算期', blocks: [
        { grid: [
          { path: 'general.constructionYears', label: '建设期（年）', kind: 'int', half: true },
          { path: 'general.operationYears', label: '运营期（年）', kind: 'int', half: true }
        ] },
        { dyn: 'loads' },
        { grid: [
          { path: 'general.benchmarkRate', label: '基准收益率', kind: 'pct', half: true },
          { path: 'general.benchmarkPaybackStatic', label: '基准静态回收期（年）', kind: 'num', half: true },
          { path: 'general.benchmarkPaybackDynamic', label: '基准动态回收期（年）', kind: 'num', half: true }
        ] },
        { note: '建设期 + 运营期 = 计算期（不超过 30 年）。生产负荷按运营年份填写；基准收益率与基准回收期用于右侧“是否满足基准”的判断。' }
      ]
    },
    {
      idx: '二', title: '建设投资估算', blocks: [
        { grid: [
          { path: 'investment.installRate', label: '安装费率', kind: 'pct', half: true },
          { path: 'investment.transportRate', label: '设备运杂费率', kind: 'pct', half: true },
          { path: 'investment.basicReserveRate', label: '基本预备费率', kind: 'pct', half: true },
          { path: 'investment.priceReserveRate', label: '涨价预备费率', kind: 'pct', half: true },
          { path: 'investment.building.mainQty', label: '主要项目工程量（m²）', kind: 'num', half: true },
          { path: 'investment.building.mainPrice', label: '主要项目单价（万元/m²）', kind: 'num', half: true },
          { path: 'investment.building.auxQty', label: '辅助项目工程量（m²）', kind: 'num', half: true },
          { path: 'investment.building.auxPrice', label: '辅助项目单价（万元/m²）', kind: 'num', half: true },
          { path: 'investment.equipment.main', label: '主要项目设备购置费（万元）', kind: 'num', half: true },
          { path: 'investment.equipment.aux', label: '辅助项目设备购置费（万元）', kind: 'num', half: true },
          { path: 'investment.other.land', label: '土地征用费（万元）', kind: 'num', half: true },
          { path: 'investment.other.startup', label: '开办费（万元）', kind: 'num', half: true },
          { path: 'investment.other.patent', label: '专利技术使用费（万元）', kind: 'num', half: true }
        ] },
        { note: '建筑工程费 = 工程量 × 单价；安装工程费 = 设备购置费 ×（1 − 运杂费率）× 安装费率；基本预备费 =（工程费用 + 其他费用）× 费率；涨价预备费 = 工程费用 × 费率。' }
      ]
    },
    {
      idx: '三', title: '资金筹措与建设期利息', blocks: [
        { dyn: 'shares' },
        { dyn: 'loans' },
        { grid: [
          { path: 'financing.longRate', label: '长期借款年利率', kind: 'pct', half: true },
          { path: 'financing.repayMethod', label: '还款方式', kind: 'select', half: true, options: [['equalPrincipal', '等额本金偿还'], ['equalPayment', '等额本息偿还']] },
          { path: 'financing.wcLoanRatio', label: '流动资金借款比例', kind: 'pct', half: true },
          { path: 'financing.wcRate', label: '流动资金借款年利率', kind: 'pct', half: true }
        ] },
        { note: '各年建设投资占比之和须为 100%。建设期利息按当年借款当年计息、复利累计并计入长期借款本金；运营期按所选方式在运营期内还清。' }
      ]
    },
    {
      idx: '四', title: '折旧与摊销', blocks: [
        { grid: [
          { path: 'depreciation.buildingYears', label: '建筑工程折旧年限（年）', kind: 'int', half: true },
          { path: 'depreciation.buildingSalvage', label: '建筑工程残值率', kind: 'pct', half: true },
          { path: 'depreciation.equipYears', label: '设备工程折旧年限（年）', kind: 'int', half: true },
          { path: 'depreciation.equipSalvage', label: '设备工程残值率', kind: 'pct', half: true },
          { path: 'depreciation.landYears', label: '土地征用费折旧年限（年）', kind: 'int', half: true },
          { path: 'depreciation.intangibleYears', label: '无形资产摊销年限（年）', kind: 'int', half: true },
          { path: 'depreciation.otherAmortYears', label: '其他资产摊销年限（年）', kind: 'int', half: true }
        ] },
        { note: '平均年限法。建筑工程原值 = 建筑工程 + 预备费 + 建设期利息；设备工程原值 = 设备购置 + 安装；土地征用费不计残值；无形资产为专利技术使用费，其他资产为开办费。' }
      ]
    },
    {
      idx: '五', title: '成本费用与流动资金', blocks: [
        { grid: [
          { path: 'cost.designOutput', label: '年设计产量（吨）', kind: 'num', half: true },
          { path: 'cost.unitMaterial', label: '单位产品外购原材料成本（万元/吨）', kind: 'num', half: true },
          { path: 'cost.unitFuel', label: '单位产品外购燃料动力成本（万元/吨）', kind: 'num', half: true },
          { path: 'cost.employees', label: '员工人数（人）', kind: 'num', half: true },
          { path: 'cost.wagePerPerson', label: '人均年工资及福利费（万元/人·年）', kind: 'num', half: true },
          { path: 'cost.repairRate', label: '修理费率（占折旧费）', kind: 'pct', half: true },
          { path: 'cost.otherCostRate', label: '其他费用综合费率', kind: 'pct', half: true },
          { subhead: '流动资金周转天数（天，一年按 360 天）' },
          { path: 'cost.wcDays.receivable', label: '应收账款', kind: 'num', half: true },
          { path: 'cost.wcDays.material', label: '原材料', kind: 'num', half: true },
          { path: 'cost.wcDays.fuel', label: '燃料动力', kind: 'num', half: true },
          { path: 'cost.wcDays.wip', label: '在产品', kind: 'num', half: true },
          { path: 'cost.wcDays.finished', label: '产成品', kind: 'num', half: true },
          { path: 'cost.wcDays.cash', label: '现金', kind: 'num', half: true },
          { path: 'cost.wcDays.payable', label: '应付账款', kind: 'num', half: true }
        ] },
        { note: '外购原材料/燃料动力 = 年设计产量 × 单位成本 × 生产负荷；工资及福利费 = 员工人数 × 人均年工资福利 × 生产负荷；修理费 = 折旧费 × 修理费率；其他费用 =（外购原材料 + 外购燃料动力 + 工资及福利费）× 综合费率。' }
      ]
    },
    {
      idx: '六', title: '营业收入与税费', blocks: [
        { grid: [
          { path: 'revenueTax.productPrice', label: '产品单价（万元/吨）', kind: 'num', half: true },
          { path: 'revenueTax.vatRate', label: '增值税率', kind: 'pct', half: true },
          { path: 'revenueTax.cityTaxRate', label: '城市维护建设税率', kind: 'pct', half: true },
          { path: 'revenueTax.eduSurchargeRate', label: '教育费附加率', kind: 'pct', half: true },
          { path: 'revenueTax.incomeTaxRate', label: '所得税率', kind: 'pct', half: true },
          { path: 'revenueTax.surplusReserveRate', label: '盈余公积金比例', kind: 'pct', half: true },
          { path: 'revenueTax.surplusWelfareRate', label: '盈余公益金比例', kind: 'pct', half: true },
          { path: 'sensitivity.delta', label: '敏感性分析变动幅度（±）', kind: 'pct', half: true }
        ] },
        { note: '营业收入 = 年设计产量 × 产品单价 × 生产负荷；增值税 =（营业收入 − 外购原材料 − 外购燃料动力）× 税率 ÷（1 + 税率），算式为负时按 0 计（进项留抵结转）；城建税、教育费附加按增值税计征；盈余公积金、公益金按税后利润计提。' }
      ]
    }
  ];

  var FIELD_LABELS = {};
  SECTIONS.forEach(function (sec) {
    sec.blocks.forEach(function (b) {
      if (!b.grid) return;
      b.grid.forEach(function (f) { if (f.path) FIELD_LABELS[f.path] = f.label.replace(/（[^）]*）/g, ''); });
    });
  });

  var TABS = [
    { key: 'summary', label: '评价汇总' },
    { key: 't1', label: '附表1 建设投资估算' },
    { key: 't2', label: '附表2 流动资金估算' },
    { key: 't3', label: '附表3 借款还本付息' },
    { key: 't4', label: '附表4 投资使用与资金筹措' },
    { key: 't5', label: '附表5 固定资产折旧' },
    { key: 't6', label: '附表6 无形及其他资产摊销' },
    { key: 't7', label: '附表7 总成本费用' },
    { key: 't8', label: '附表8 营业收入及税金' },
    { key: 't9', label: '附表9 损益表' },
    { key: 't10', label: '附表10 资金来源与运用' },
    { key: 't11_1', label: '附表11-1 全部投资现金流量' },
    { key: 't11_2', label: '附表11-2 资本金现金流量' },
    { key: 't12', label: '附表12 资产负债表' },
    { key: 'sens', label: '敏感性分析' }
  ];

  // -------------------------------------------------------------------------
  // 状态与 DOM 引用
  // -------------------------------------------------------------------------
  var state = {
    input: Engine.clone(EXAMPLE),
    errors: [],
    result: null,
    activeTab: 'summary',
    yearFilter: 0,
    filterN: 0,
    trial: { factor: 'revenue', pct: 0 }
  };
  var els = {};

  function cacheEls() {
    ['inputForm', 'errorSummary', 'inputPanel', 'stateBadge', 'btnReset', 'btnPrint', 'btnAbout',
     'btnExportDocx', 'btnExportXlsx', 'btnHelp', 'modalHelp', 'diffTableBody', 'trialChip', 'toast', 'printReport',
     'resultContent', 'invalidState', 'verdictBox', 'cardsBox', 'insightsBox', 'caliberSelect',
     'cashFlowChart', 'cfSub', 'sensChart', 'sensHint', 'tabBar', 'tabContent',
     'yearFilterWrap', 'yearFilter', 'modalAbout', 'chartTip', 'resultNav',
     'trialFactor', 'trialRange', 'trialVal', 'trialResult', 'trialApply', 'trialReset', 'trialMinus', 'trialPlus'
    ].forEach(function (id) {
      els[id] = document.getElementById(id);
    });
  }

  // -------------------------------------------------------------------------
  // 输入表单渲染
  // -------------------------------------------------------------------------
  function fmtInput(v, kind) {
    if (typeof v !== 'number' || !isFinite(v)) return '';
    if (kind === 'pct') return trimNum(v * 100);
    if (kind === 'int') return String(Math.round(v) === v ? v : v);
    return trimNum(v);
  }

  function fieldHTML(f) {
    var v = getPath(f.path);
    var cls = 'field' + (f.half ? ' half' : ' full');
    if (f.kind === 'select') {
      var opts = f.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (v === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('');
      return '<label class="' + cls + '" data-field="' + f.path + '"><span class="field-label">' + esc(f.label) + '</span>' +
        '<span class="input-wrap"><select data-path="' + f.path + '" data-kind="select">' + opts + '</select></span>' +
        '<span class="field-error" aria-live="polite"></span></label>';
    }
    var suffix = f.kind === 'pct' ? '<span class="suffix">%</span>' : '';
    return '<label class="' + cls + '" data-field="' + f.path + '"><span class="field-label">' + esc(f.label) + '</span>' +
      '<span class="input-wrap"><input type="text" autocomplete="off" spellcheck="false" inputmode="decimal" data-path="' + f.path + '" data-kind="' + f.kind + '" value="' + esc(fmtInput(v, f.kind)) + '">' + suffix + '</span>' +
      '<span class="field-error" aria-live="polite"></span></label>';
  }

  function dynHTML(name) {
    var g = state.input.general, fin = state.input.financing;
    var B = isInt(g.constructionYears) ? Math.round(g.constructionYears) : 0;
    var O = isInt(g.operationYears) ? Math.round(g.operationYears) : 0;
    var items = [], head = '';
    if (name === 'loads') {
      head = '<div class="dyn-head"><span class="dyn-title">生产负荷（%）</span><span class="dyn-hint">按运营年份（第 ' + (B + 1) + ' 年起）</span></div>';
      for (var k = 0; k < O; k++) {
        items.push(fieldHTML({ path: 'general.loads.' + k, label: '第' + (B + 1 + k) + '年', kind: 'pct', half: true }));
      }
      if (!items.length) items.push('<div class="dyn-empty">请先填写有效的建设期 / 运营期</div>');
    } else if (name === 'shares') {
      head = '<div class="dyn-head"><span class="dyn-title">建设投资年度占比（%）</span><span class="dyn-hint">合计须为 100%</span></div>';
      for (var i = 0; i < B; i++) {
        items.push(fieldHTML({ path: 'financing.investmentShares.' + i, label: '第' + (i + 1) + '年', kind: 'pct', half: true }));
      }
    } else if (name === 'loans') {
      head = '<div class="dyn-head"><span class="dyn-title">建设期各年借款比例（%）</span><span class="dyn-hint">占当年建设投资</span></div>';
      for (var j = 0; j < B; j++) {
        items.push(fieldHTML({ path: 'financing.loanShares.' + j, label: '第' + (j + 1) + '年', kind: 'pct', half: true }));
      }
    }
    return head + '<div class="dyn-grid">' + items.join('') + '</div>';
  }

  function renderForm() {
    var html = '';
    SECTIONS.forEach(function (sec) {
      html += '<details class="sec" open><summary><span class="sec-idx">' + sec.idx + '</span><span class="sec-title">' + esc(sec.title) + '</span><span class="sec-mod" hidden></span><span class="chev" aria-hidden="true"></span></summary><div class="sec-body">';
      sec.blocks.forEach(function (b) {
        if (b.dyn) {
          html += '<div class="dyn-block" data-dyn="' + b.dyn + '">' + dynHTML(b.dyn) + '</div>';
        } else if (b.grid) {
          html += '<div class="grid">';
          b.grid.forEach(function (item) {
            if (item.subhead) html += '<div class="subhead">' + esc(item.subhead) + '</div>';
            else html += fieldHTML(item);
          });
          html += '</div>';
        }
        if (b.note) html += '<p class="sec-note">' + esc(b.note) + '</p>';
      });
      html += '</div></details>';
    });
    els.inputForm.innerHTML = html;
  }

  function refreshDynBlocks() {
    var blocks = els.inputForm.querySelectorAll('[data-dyn]');
    for (var i = 0; i < blocks.length; i++) {
      var name = blocks[i].getAttribute('data-dyn');
      blocks[i].innerHTML = dynHTML(name);
    }
  }

  // 与示例值对比：标记被修改的字段，并在分节标题上显示“已改 N”
  function markModified() {
    var secs = els.inputForm.querySelectorAll('details.sec');
    for (var i = 0; i < secs.length; i++) {
      var fields = secs[i].querySelectorAll('.field[data-field]');
      var cnt = 0;
      for (var j = 0; j < fields.length; j++) {
        var path = fields[j].getAttribute('data-field');
        var cur = getPath(path), ex = Engine.getByPath(EXAMPLE, path);
        var diff = (typeof cur === 'number' && typeof ex === 'number')
          ? !(Math.abs(cur - ex) <= 1e-12) : cur !== ex;
        fields[j].classList.toggle('is-modified', diff);
        if (diff) cnt++;
      }
      var badge = secs[i].querySelector('.sec-mod');
      if (badge) { badge.hidden = !cnt; badge.textContent = cnt ? '已改 ' + cnt : ''; }
    }
  }

  // -------------------------------------------------------------------------
  // 校验错误的定位与展示
  // -------------------------------------------------------------------------
  function errorLabel(path) {
    if (FIELD_LABELS[path]) return FIELD_LABELS[path];
    var m = /^general\.loads\.(\d+)$/.exec(path);
    if (m) return '第' + (Math.round(state.input.general.constructionYears) + Number(m[1]) + 1) + '年生产负荷';
    m = /^financing\.investmentShares\.(\d+)$/.exec(path);
    if (m) return '第' + (Number(m[1]) + 1) + '年建设投资占比';
    m = /^financing\.loanShares\.(\d+)$/.exec(path);
    if (m) return '第' + (Number(m[1]) + 1) + '年借款比例';
    return path || '参数';
  }

  function applyErrors() {
    var panel = els.inputForm;
    var fields = panel.querySelectorAll('.field');
    for (var i = 0; i < fields.length; i++) {
      fields[i].classList.remove('is-invalid');
      var errEl = fields[i].querySelector('.field-error');
      if (errEl) errEl.textContent = '';
      var ctl = fields[i].querySelector('input,select');
      if (ctl) ctl.removeAttribute('aria-invalid');
    }
    var firstByField = {}, order = [];
    state.errors.forEach(function (er) {
      if (er.path && !firstByField[er.path]) { firstByField[er.path] = er.message; order.push(er.path); }
    });
    order.forEach(function (path) {
      var f = panel.querySelector('.field[data-field="' + path + '"]');
      if (!f) return;
      f.classList.add('is-invalid');
      var e = f.querySelector('.field-error');
      if (e) e.textContent = firstByField[path];
      var ctl = f.querySelector('input,select');
      if (ctl) ctl.setAttribute('aria-invalid', 'true');
    });
    // 左侧错误摘要
    var box = els.errorSummary;
    if (!state.errors.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var html = '<div class="es-title">参数校验未通过（' + state.errors.length + ' 处），评价结果已失效</div><ul>';
    state.errors.forEach(function (er) {
      html += '<li><button type="button" class="es-link" data-goto="' + esc(er.path) + '"><b>' + esc(errorLabel(er.path)) + '</b>：' + esc(er.message) + '</button></li>';
    });
    html += '</ul><p class="es-hint">点击条目可定位到对应输入框。</p>';
    box.innerHTML = html;
  }

  function gotoField(path) {
    if (!path) return;
    var el = els.inputForm.querySelector('[data-path="' + path + '"]');
    if (!el) return;
    var det = el.closest('details');
    if (det) det.open = true;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try { el.focus({ preventScroll: true }); if (el.select) el.select(); } catch (e) { el.focus(); }
  }

  // -------------------------------------------------------------------------
  // 失效状态 / 状态徽标
  // -------------------------------------------------------------------------
  function renderInvalid() {
    els.resultContent.hidden = true;
    els.invalidState.hidden = false;
    var items = state.errors.map(function (er) {
      return '<li><button type="button" class="es-link" data-goto="' + esc(er.path) + '"><b>' + esc(errorLabel(er.path)) + '</b>：' + esc(er.message) + '</button></li>';
    }).join('');
    els.invalidState.innerHTML =
      '<div class="invalid-badge">!</div>' +
      '<h2>参数校验未通过，旧评价结果已失效</h2>' +
      '<p class="invalid-lead">共 <b>' + state.errors.length + '</b> 处问题。修正前本页<b>不展示任何评价结果</b>——财务指标卡片、现金流量图、敏感性图与年度明细表均已隐藏，避免误用旧结果。</p>' +
      '<ul class="invalid-list">' + items + '</ul>' +
      '<p class="invalid-hint">点击条目可定位到左侧对应输入框；也可以点右上角「恢复示例」回到初始算例（参数、摘要、图表、明细一并恢复）。</p>';
  }

  function updateBadge() {
    var modified = !sameAsExample();
    var b = els.stateBadge;
    if (!state.result) {
      b.textContent = '参数有误 · 旧结果已失效';
      b.className = 'state-badge is-invalid';
    } else if (modified) {
      b.textContent = '已修改';
      b.className = 'state-badge is-modified';
    } else {
      b.textContent = '示例数据';
      b.className = 'state-badge is-example';
    }
  }

  // -------------------------------------------------------------------------
  // 主流程：校验 → 计算 → 渲染
  // -------------------------------------------------------------------------
  function evaluateNow() {
    markModified();
    var v = Engine.validate(state.input);
    state.errors = v.errors;
    applyErrors();
    if (!v.ok) {
      state.result = null;
      renderInvalid();
      updateBadge();
      updateExportButtons();
      return;
    }
    var R;
    try {
      R = Engine.compute(state.input);
    } catch (err) {
      state.errors = [{ path: '', message: '计算出错：' + (err && err.message ? err.message : err) }];
      applyErrors();
      state.result = null;
      renderInvalid();
      updateBadge();
      updateExportButtons();
      return;
    }
    state.result = R;
    els.invalidState.hidden = true;
    els.resultContent.hidden = false;
    renderVerdict(R);
    renderCards(R);
    renderInsights(R);
    renderCharts(R);
    renderTrial(R);
    renderDetail(R);
    updateBadge();
    updateExportButtons();
  }

  // -------------------------------------------------------------------------
  // 判定与摘要
  // -------------------------------------------------------------------------
  function tagPayback(actual, bench) {
    if (actual === null) return '<em class="tag bad">计算期内未回收</em>';
    return actual <= bench + 1e-12
      ? '<em class="tag ok">≤ ' + fmt2(bench) + ' 满足</em>'
      : '<em class="tag bad">&gt; ' + fmt2(bench) + ' 不满足</em>';
  }
  function tagIrr(actual, bench) {
    if (actual === null) return '<em class="tag bad">无法求解</em>';
    return actual >= bench - 1e-12
      ? '<em class="tag ok">≥ ' + fmtPct(bench) + ' 满足</em>'
      : '<em class="tag bad">&lt; ' + fmtPct(bench) + ' 不满足</em>';
  }
  function tagNpv(v) {
    return v >= 0 ? '<em class="tag ok">≥ 0 满足</em>' : '<em class="tag bad">&lt; 0 不满足</em>';
  }

  // 4 项基准判断（结论区、评价解读、单因素试算共用，保证同一口径）
  function judgeCriteria(p, g) {
    var N = g.constructionYears + g.operationYears;
    // 回收期未回收（null）时：计算期已超过基准回收期 → 必然不满足；计算期短于基准 → 确实无法判断
    var spNa = p.staticPayback === null && N <= g.benchmarkPaybackStatic + 1e-12;
    var dpNa = p.dynamicPayback === null && N <= g.benchmarkPaybackDynamic + 1e-12;
    return [
      { name: '全部投资税后 NPV ≥ 0', short: 'NPV', pass: p.npv >= 0, na: false, val: fmtMoney(p.npv) + ' 万元' },
      { name: '全部投资税后 IRR ≥ ' + fmtPct(g.benchmarkRate), short: 'IRR', pass: p.irr !== null && p.irr >= g.benchmarkRate - 1e-12, na: p.irr === null, val: p.irr === null ? '无法求解' : fmtPct(p.irr) },
      { name: '静态回收期 ≤ ' + fmt2(g.benchmarkPaybackStatic) + ' 年', short: '静态回收期', pass: p.staticPayback !== null && p.staticPayback <= g.benchmarkPaybackStatic + 1e-12, na: spNa, val: p.staticPayback === null ? '计算期内未回收' : fmt2(p.staticPayback) + ' 年' },
      { name: '动态回收期 ≤ ' + fmt2(g.benchmarkPaybackDynamic) + ' 年', short: '动态回收期', pass: p.dynamicPayback !== null && p.dynamicPayback <= g.benchmarkPaybackDynamic + 1e-12, na: dpNa, val: p.dynamicPayback === null ? '计算期内未回收' : fmt2(p.dynamicPayback) + ' 年' }
    ];
  }

  function debtAssessment(R) {
    var s = R.summary, tn = R.normalYear;
    var icr = s.icr, dscr = s.dscr;
    var na = icr === null && dscr === null;
    var ok = (icr === null || icr >= 2) && (dscr === null || dscr >= 1.3);
    var text;
    if (na) {
      text = '正常年无借款利息与还本，偿债指标不适用。';
    } else {
      text = '正常年（第 ' + tn + ' 年）利息备付率 ' + (icr === null ? '—' : fmt2(icr) + ' 倍') +
        '、偿债备付率 ' + (dscr === null ? '—' : fmt2(dscr) + ' 倍') +
        (ok ? '，满足参考标准（ICR ≥ 2、DSCR ≥ 1.3）。' : '，低于参考标准（ICR ≥ 2、DSCR ≥ 1.3），需关注偿债风险。');
    }
    return { ok: ok, na: na, text: text };
  }

  function renderVerdict(R) {
    var g = state.input.general;
    var criteria = judgeCriteria(R.ind.all_post, g);
    var nFail = criteria.filter(function (c) { return !c.pass && !c.na; }).length;
    var nNa = criteria.filter(function (c) { return c.na; }).length;
    // 三态结论：存在不满足项 → 未达基准；无不满足但存在无法判断项 → 无法完全判断；全部满足 → 可行
    var vState = nFail > 0 ? 'bad' : (nNa > 0 ? 'na' : 'ok');
    var vCls = vState === 'ok' ? 'is-ok' : (vState === 'bad' ? 'is-bad' : 'is-na');
    var vTag = vState === 'ok' ? '✓ 财务可行' : (vState === 'bad' ? '✕ 未达基准' : '! 无法完全判断');
    var vTitle = vState === 'ok' ? '项目在财务上可行' : (vState === 'bad' ? '项目未达到基准要求' : '项目无法完全判断');
    var vSub;
    if (vState === 'ok') vSub = '全部投资·所得税后 4 项基准判断全部满足。';
    else if (vState === 'bad') vSub = '共有 ' + nFail + ' 项基准判断未满足' + (nNa ? '、' + nNa + ' 项无法判断' : '') + '，详见右侧判定依据。';
    else vSub = '全部投资·所得税后 4 项基准判断中，' + (4 - nNa) + ' 项满足、' + nNa + ' 项无法判断（详见右侧判定依据），不据此判定为可行或不可行。';

    var debtText = debtAssessment(R).text;

    var critHTML = criteria.map(function (c) {
      var st = c.pass ? 'ok' : (c.na ? 'na' : 'bad');
      var ic = c.pass ? '✓' : (c.na ? '–' : '✕');
      var stateText = c.pass ? '满足' : (c.na ? '无法判断' : '不满足');
      return '<div class="crit is-' + st + '"><span class="crit-ic" aria-hidden="true">' + ic + '</span>' +
        '<span class="crit-body"><span class="crit-name">' + esc(c.name) + '</span>' +
        '<span class="crit-line"><b class="crit-val">' + esc(c.val) + '</b><span class="crit-state">' + stateText + '</span></span></span></div>';
    }).join('');

    var multi = [];
    [['all_pre', '全部投资·税前'], ['all_post', '全部投资·税后'], ['eq_pre', '资本金·税前'], ['eq_post', '资本金·税后']].forEach(function (pair) {
      var ind = R.ind[pair[0]];
      if (ind.irrMultiple) multi.push(pair[1] + ' ' + ind.irrRoots.map(fmtPct).join(' / '));
    });

    els.verdictBox.innerHTML =
      '<div class="verdict ' + vCls + '">' +
        '<div class="verdict-main">' +
          '<div class="verdict-tag">' + vTag + '</div>' +
          '<h2>' + vTitle + '</h2>' +
          '<p class="verdict-sub">' + vSub + '</p>' +
          '<p class="verdict-debt">' + esc(debtText) + '</p>' +
        '</div>' +
        '<div class="verdict-crits">' + critHTML + '</div>' +
      '</div>' +
      '<p class="verdict-note">判断口径：全部投资·所得税后；基准收益率、基准回收期取自左侧参数（可修改）。判定项：NPV ≥ 0、IRR ≥ 基准收益率、静态回收期 ≤ 基准、动态回收期 ≤ 基准（结果“无法求解/未回收”且计算期未超过基准时记为无法判断）。' +
      (multi.length ? ' <span class="warn-inline">注意：IRR 存在多个解（' + esc(multi.join('；')) + '），已取最小非负根。</span>' : '') + '</p>';
  }

  function kv(label, num, unit, tag, hero) {
    return '<div class="kv' + (hero ? ' hero' : '') + '"><span class="k">' + label + '</span>' +
      '<span class="v"><b class="num">' + num + '</b><i class="unit">' + unit + '</i>' + (tag || '') + '</span></div>';
  }
  function kvSub(label, num, unit) {
    return '<div class="kv sub"><span class="k">' + label + '</span><span class="v"><span class="num">' + num + '</span><i class="unit">' + unit + '</i></span></div>';
  }

  function flowCard(title, ind, post) {
    var g = state.input.general;
    var preTxt = '所得税前：NPV <b>' + fmtMoney(ind.npv) + '</b> 万元 · IRR <b>' + (ind.irr === null ? '无法求解' : fmtPct(ind.irr)) + '</b> · 静态 <b>' + (ind.staticPayback === null ? '未回收' : fmt2(ind.staticPayback)) + '</b> 年 · 动态 <b>' + (ind.dynamicPayback === null ? '未回收' : fmt2(ind.dynamicPayback)) + '</b> 年';
    return '<div class="card">' +
      '<h3><span>' + title + '</span><span class="pill">' + post + '</span></h3>' +
      kv('财务净现值 NPV', fmtMoney(ind.npv), '万元', tagNpv(ind.npv), true) +
      kv('财务内部收益率 IRR', ind.irr === null ? '—' : fmt2(ind.irr * 100), '%', tagIrr(ind.irr, g.benchmarkRate), true) +
      kv('静态投资回收期', ind.staticPayback === null ? '—' : fmt2(ind.staticPayback), '年', tagPayback(ind.staticPayback, g.benchmarkPaybackStatic), false) +
      kv('动态投资回收期', ind.dynamicPayback === null ? '—' : fmt2(ind.dynamicPayback), '年', tagPayback(ind.dynamicPayback, g.benchmarkPaybackDynamic), false) +
      (ind.irrMultiple ? '<p class="card-warn">IRR 存在多个解：' + ind.irrRoots.map(fmtPct).join('、') + '，已取最小非负根。</p>' : '') +
      '<div class="pre-row">' + preTxt + '</div>' +
      '</div>';
  }

  function renderCards(R) {
    var s = R.summary, g = state.input.general;
    var tn = R.normalYear;
    var preAll = R.ind.all_pre, postAll = R.ind.all_post;
    var preEq = R.ind.eq_pre, postEq = R.ind.eq_post;

    var html = '';
    html += flowCard('全部投资现金流量指标', postAll, '所得税后');
    html += flowCard('项目资本金现金流量指标', postEq, '所得税后');

    // 投资与融资结构
    html += '<div class="card">' +
      '<h3><span>投资与融资结构</span><span class="pill pill-plain">融资后口径</span></h3>' +
      kv('项目总投资', fmtMoney(s.totalInvest), '万元', '', true) +
      kvSub('建设投资', fmtMoney(R.t1.constructionInvest), '万元') +
      kvSub('建设期利息', fmtMoney(R.constructionInterest), '万元') +
      kvSub('流动资金', fmtMoney(s.wcTotal), '万元') +
      '<div class="divider"></div>' +
      kv('项目资本金', fmtMoney(s.totalCapital), '万元', '', false) +
      kv('债务资金', fmtMoney(s.totalDebt), '万元', '', false) +
      kvSub('其中：建设投资借款（含建设期利息）', fmtMoney(R.longLoanTotal), '万元') +
      kvSub('流动资金借款', fmtMoney(s.wcLoanTotal), '万元') +
      '</div>';

    // 收益与偿债能力
    var icrTag = s.icr === null ? '' : (s.icr >= 2 ? '<em class="tag ok">参考 ≥ 2 满足</em>' : '<em class="tag bad">参考 ≥ 2 不满足</em>');
    var dscrTag = s.dscr === null ? '' : (s.dscr >= 1.3 ? '<em class="tag ok">参考 ≥ 1.3 满足</em>' : '<em class="tag bad">参考 ≥ 1.3 不满足</em>');
    html += '<div class="card">' +
      '<h3><span>收益与偿债能力</span><span class="pill pill-plain">正常年：第 ' + tn + ' 年</span></h3>' +
      kv('总投资收益率 ROI', fmtPct(s.roi), '', '', true).replace('<i class="unit"></i>', '') +
      kv('资本金净利润率 ROE', fmtPct(s.roe), '', '', true).replace('<i class="unit"></i>', '') +
      kv('利息备付率 ICR', s.icr === null ? '—' : fmt2(s.icr), '倍', icrTag, false) +
      kv('偿债备付率 DSCR', s.dscr === null ? '—' : fmt2(s.dscr), '倍', dscrTag, false) +
      kv('盈亏平衡点 BEP', s.bep === null ? '—' : fmtPct(s.bep), '', '', false).replace('<i class="unit"></i>', '') +
      (s.repayPeriod === null
        ? kv('借款偿还期', '—', '', '<em class="tag na">无借款·不适用</em>', false)
        : kv('借款偿还期', fmt2(s.repayPeriod), '年', '', false)) +
      '<p class="card-foot">正常年 = 首个达产年（生产负荷 100%）；ICR、DSCR 的 2 倍 / 1.3 倍为参考标准；无借款时借款偿还期不适用。公式见「口径说明」。</p>' +
      '</div>';

    els.cardsBox.innerHTML = html;
  }

  // -------------------------------------------------------------------------
  // 评价解读（由当前参数自动生成，与判定 / 卡片 / 明细同源）
  // -------------------------------------------------------------------------
  function fmtSignedPct(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%';
  }
  function fmtSignedMoney(v) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v > 0 ? '+' : '') + fmtMoney(v);
  }
  function insightItem(kind, ic, title, html) {
    return '<li class="insight is-' + kind + '"><span class="ins-ic" aria-hidden="true">' + ic + '</span>' +
      '<div class="ins-body"><b>' + title + '</b><p>' + html + '</p></div></li>';
  }

  function renderInsights(R) {
    var g = state.input.general, s = R.summary;
    var p = R.ind.all_post, eq = R.ind.eq_post;
    var criteria = judgeCriteria(p, g);
    var failed = criteria.filter(function (c) { return !c.pass && !c.na; });
    var unsure = criteria.filter(function (c) { return c.na; });
    var items = [];

    // ① 盈利能力
    var profOk = failed.length === 0 && unsure.length === 0;
    var profKind = profOk ? 'ok' : (p.npv < 0 ? 'bad' : 'watch');
    var profHtml = '全部投资税后 NPV <b>' + fmtMoney(p.npv) + '</b> 万元，IRR <b>' + (p.irr === null ? '无法求解' : fmtPct(p.irr)) +
      '</b>（基准 ' + fmtPct(g.benchmarkRate) + '）；资本金税后 IRR <b>' + (eq.irr === null ? '无法求解' : fmtPct(eq.irr)) + '</b>。' +
      (profOk ? 'NPV、IRR、静态回收期、动态回收期四项基准全部满足。'
        : (failed.length ? '未满足项：' + failed.map(function (c) { return esc(c.short) + '（' + esc(c.val) + '）'; }).join('、') + '。' : '') +
          (unsure.length ? '无法判断项：' + unsure.map(function (c) { return esc(c.short) + '（' + esc(c.val) + '）'; }).join('、') + '。' : ''));
    items.push(insightItem(profKind, profOk ? '✓' : (profKind === 'bad' ? '✕' : '!'),
      '盈利能力 · ' + (profOk ? '达到基准' : (failed.length ? '未达基准' : '无法完全判断')), profHtml));

    // ② 偿债能力
    var debt = debtAssessment(R);
    var debtHtml = debt.na
      ? '正常年（第 ' + R.normalYear + ' 年）无借款利息与还本，利息备付率与偿债备付率不适用。'
      : '正常年（第 ' + R.normalYear + ' 年）利息备付率 ' + (s.icr === null ? '不适用' : '<b>' + fmt2(s.icr) + '</b> 倍') +
        '、偿债备付率 ' + (s.dscr === null ? '不适用' : '<b>' + fmt2(s.dscr) + '</b> 倍') +
        (debt.ok ? '，满足参考标准（ICR ≥ 2、DSCR ≥ 1.3）。' : '，低于参考标准（ICR ≥ 2、DSCR ≥ 1.3），需关注偿债风险。');
    items.push(insightItem(debt.na ? 'info' : (debt.ok ? 'ok' : 'watch'), debt.na ? 'i' : (debt.ok ? '✓' : '!'),
      '偿债能力 · ' + (debt.na ? '不适用' : (debt.ok ? '满足参考标准' : '低于参考标准')), debtHtml));

    // ③ 财务生存能力（附表10 累计盈余资金）
    var minT = R.B + 1, minV = Infinity;
    for (var t = R.B + 1; t <= R.N; t++) {
      if (R.cumSurplus[t] < minV) { minV = R.cumSurplus[t]; minT = t; }
    }
    var survOk = minV >= -1e-9;
    var survHtml = survOk
      ? '运营期各年末累计盈余资金最低为第 <b>' + minT + '</b> 年 <b>' + fmtMoney(minV) + '</b> 万元，均不为负，资金可自我平衡，无需依赖短期融资。'
      : '第 <b>' + minT + '</b> 年末累计盈余资金为 <b>' + fmtMoney(minV) + '</b> 万元，出现资金缺口，需补充筹措资金或调整融资方案。';
    items.push(insightItem(survOk ? 'ok' : 'bad', survOk ? '✓' : '✕',
      '财务生存能力 · ' + (survOk ? '可自我平衡' : '存在资金缺口'), survHtml));

    // ④ 盈亏平衡
    var bep = s.bep, bepKind, bepTitle, bepHtml;
    if (bep === null) {
      bepKind = 'info'; bepTitle = '盈亏平衡 · 不适用';
      bepHtml = '正常年（第 ' + R.normalYear + ' 年）营业收入不足以覆盖可变成本与税金及附加，盈亏平衡点不适用。';
    } else if (bep > 1) {
      bepKind = 'bad'; bepTitle = '盈亏平衡 · 超过设计负荷';
      bepHtml = '正常年（第 ' + R.normalYear + ' 年）盈亏平衡点为 <b>' + fmtPct(bep) + '</b>，超过 100% 设计负荷：按现有设计规模无法保本。';
    } else {
      bepKind = bep <= 0.7 ? 'ok' : 'info';
      bepTitle = '盈亏平衡 · ' + (bep <= 0.7 ? '抗风险空间较充足' : '可保本但空间有限');
      bepHtml = '正常年（第 ' + R.normalYear + ' 年）盈亏平衡点为 <b>' + fmtPct(bep) + '</b>（生产能力利用率）：负荷达到该比例即可保本，设计负荷 100%。';
    }
    items.push(insightItem(bepKind, bepKind === 'ok' ? '✓' : (bepKind === 'bad' ? '✕' : 'i'), bepTitle, bepHtml));

    // ⑤ 敏感性
    var sens = R.sensitivity, byKey = {};
    sens.rows.forEach(function (r) { byKey[r.key] = r; });
    var top = byKey[sens.order[0]];
    var sensKind, sensTitle, sensHtml;
    if (top && top.coef !== null) {
      var near = top.critical !== null && isFinite(top.critical) && Math.abs(top.critical) < 0.10;
      sensKind = near ? 'watch' : 'info';
      sensTitle = '敏感性 · 最敏感因素：' + esc(top.label) + (near ? '（临界点较近，需关注）' : '');
      var critTxt;
      if (top.critical === null || !isFinite(top.critical)) {
        critTxt = '临界点不可求（NPV 对变动的线性斜率近似为 0）';
      } else if (top.critical <= -1) {
        critTxt = '线性临界点为 <b>' + (top.critical * 100).toFixed(2) + '%</b>，即该因素需下降超过 100%（线性外推，超出可行范围）才会使 NPV 降至 0 以下，说明项目对该因素的大幅变动仍有承受力';
      } else {
        critTxt = '该因素' + (top.critical < 0 ? '下降' : '上升') + '超过 <b>' + Math.abs(top.critical * 100).toFixed(2) +
          '%</b>（临界点，线性近似）时，全部投资税后 NPV 将降至 0 以下';
      }
      var others = sens.order.slice(1).map(function (k) {
        var r = byKey[k];
        if (!r) return null;
        return esc(r.label) + ' ' + (r.coef === null ? '不适用' : (r.coef >= 0 ? '+' : '') + r.coef.toFixed(4));
      }).filter(Boolean);
      sensHtml = '按 ±' + fmtPctPlain(sens.delta) + ' 扰动测算，最敏感因素为<b>' + esc(top.label) + '</b>（S = <b>' +
        (top.coef >= 0 ? '+' : '') + top.coef.toFixed(4) + '</b>，' + (top.coef >= 0 ? '同向' : '反向') + '变动）：' + critTxt + '。' +
        (others.length ? '其余因素 S：' + others.join('、') + '。' : '');
    } else {
      sensKind = 'watch';
      sensTitle = '敏感性 · 敏感度系数不适用';
      var critList = sens.rows.map(function (r) {
        return esc(r.label) + ' ' + (r.critical === null || !isFinite(r.critical) ? '—' : fmtSignedPct(r.critical));
      }).join('、');
      var farCrit = sens.rows.some(function (r) { return r.critical !== null && isFinite(r.critical) && Math.abs(r.critical) >= 1; });
      sensHtml = '基准 NPV ≤ 0，敏感度系数（以基准 NPV 为分母）不适用。各因素使 NPV 归零所需的变动幅度（临界点，线性近似）：' +
        (critList || '—') + '。可拖动下方“单因素试算”滑杆观察变动后的指标。' +
        (farCrit ? '其中 |临界点| ≥ 100% 的为线性外推，仅供参考。' : '');
    }
    items.push(insightItem(sensKind, sensKind === 'watch' ? '!' : 'i', sensTitle, sensHtml));

    // ⑥ 增值税留抵提示（仅当存在应纳增值税为 0 且营业收入 > 0 的运营年）
    var vatRate = state.input.revenueTax.vatRate;
    if (vatRate > 0) {
      var zeroVat = 0;
      for (var y = R.B + 1; y <= R.N; y++) {
        if (R.a.vat[y] <= 1e-9 && R.a.revenue[y] > 1e-9) zeroVat++;
      }
      if (zeroVat > 0) {
        items.push(insightItem('watch', '!', '增值税 · 存在留抵（' + zeroVat + ' 个运营年应纳增值税为 0）',
          '销项税额不大于进项税额的运营年，应纳增值税按 <b>0</b> 计（差额留抵结转），城建税与教育费附加随之为 0。'));
      }
    }

    els.insightsBox.innerHTML = '<div class="card insights-card">' +
      '<h3><span>评价解读</span><span class="pill pill-plain">由当前参数自动生成</span></h3>' +
      '<ul class="insights">' + items.join('') + '</ul>' +
      '<p class="card-foot">解读与左侧参数、摘要卡片、明细表使用同一套计算结果，修改任一参数后同步更新。</p></div>';
  }

  // -------------------------------------------------------------------------
  // 图表
  // -------------------------------------------------------------------------
  var CALIBERS = {
    all_post: { label: '全部投资 · 所得税后', ncf: function (R) { return R.c1.ncf; }, cum: function (R) { return R.c1.cum; }, itax: function (R) { return R.c1.itax; } },
    all_pre: { label: '全部投资 · 所得税前', ncf: function (R) { return R.c1.pre; }, cum: function (R) { return R.c1.preCum; }, itax: null },
    eq_post: { label: '项目资本金 · 所得税后', ncf: function (R) { return R.c2.ncf; }, cum: function (R) { return R.c2.cum; }, itax: function (R) { return R.c2.itax; } },
    eq_pre: { label: '项目资本金 · 所得税前', ncf: function (R) { return R.c2.pre; }, cum: function (R) { return R.c2.preCum; }, itax: null }
  };
  var CAL_LABEL = { all_post: '全部投资税后净现金流量', all_pre: '全部投资税前净现金流量', eq_post: '项目资本金税后净现金流量', eq_pre: '项目资本金税前净现金流量' };

  function timeLabel(t) { return t === 0 ? '第1年初' : '第' + t + '年末'; }

  function renderCharts(R) {
    var key = els.caliberSelect.value;
    if (!CALIBERS[key]) key = 'all_post';
    var cal = CALIBERS[key];
    var ncf = cal.ncf(R), cum = cal.cum(R);
    var labels = [], tips = [];
    for (var t = 0; t <= R.N; t++) {
      labels.push({ top: 't=' + t, sub: timeLabel(t) });
      var lines = ['t=' + t + '（' + timeLabel(t) + '）'];
      lines.push((key === 'all_post' || key === 'eq_post' ? '净现金流量：' : '税前净现金流量：') + fmtMoney(ncf[t]) + ' 万元');
      lines.push('累计净现金流量：' + fmtMoney(cum[t]) + ' 万元');
      if (cal.itax) lines.push('所得税：' + fmtMoney(cal.itax(R)[t]) + ' 万元');
      if (t > R.B) lines.push('生产负荷：' + fmtPct(state.input.general.loads[t - R.B - 1]));
      tips.push(lines.join('\n'));
    }
    els.cashFlowChart.innerHTML = Charts.cashFlowSVG({
      ncf: ncf, cum: cum, tips: tips, labels: labels, B: R.B, N: R.N, unit: '万元',
      title: '年度现金流量图（' + cal.label + '）',
      bandBuild: '建设期（第1—' + R.B + '年）',
      bandOp: '运营期（第' + (R.B + 1) + '—' + R.N + '年）'
    });
    els.cfSub.innerHTML = '<b>' + cal.label + '</b> · 单位：万元 · 柱：净现金流量（正=净流入，负=净流出）· 线：累计净现金流量 · 横轴 t 为现金流时点（t=0 为第1年初，t=k 为第 k 年末）。鼠标悬停或 Tab 聚焦某列可读取当年数值。';

    // 敏感性图
    var sens = R.sensitivity;
    var dTxt = fmtPctPlain(sens.delta);
    var byKey = {};
    sens.rows.forEach(function (r) { byKey[r.key] = r; });
    var ordered = sens.order.map(function (k, i) {
      var r = byKey[k];
      if (!r) return null;
      var tip = [
        r.label + '（±' + dTxt + '）',
        'NPV（−' + dTxt + '）：' + fmtMoney(r.minus) + ' 万元',
        'NPV（基准）：' + fmtMoney(r.base) + ' 万元',
        'NPV（+' + dTxt + '）：' + fmtMoney(r.plus) + ' 万元',
        '敏感度系数 S：' + (r.coef === null ? '不适用（基准 NPV ≤ 0）' : r.coef.toFixed(4)),
        '临界点：' + (r.critical === null ? '—' : (r.critical >= 0 ? '+' : '') + (r.critical * 100).toFixed(2) + '%')
      ].join('\n');
      return { label: r.label, coef: r.coef, critical: r.critical, minus: r.minus, plus: r.plus, base: r.base, rank: i + 1, tip: tip, key: r.key };
    }).filter(Boolean);
    els.sensChart.innerHTML = Charts.sensitivitySVG({ rows: ordered });
    els.sensHint.textContent = '指标：全部投资·所得税后 NPV（基准 ' + fmtMoney(sens.base) + ' 万元），因素变动 ±' + dTxt;
  }

  // -------------------------------------------------------------------------
  // 单因素试算（仅试算，不修改左侧参数与明细表；点“应用到参数”才写入）
  // -------------------------------------------------------------------------
  function renderTrial(R) {
    var tr = state.trial;
    var pct = tr.pct;
    var done = pct === 0;
    els.trialFactor.value = tr.factor;
    els.trialRange.value = String(pct);
    els.trialVal.textContent = (pct > 0 ? '+' : '') + pct + '%';
    els.trialRange.setAttribute('aria-valuetext', (pct > 0 ? '+' : '') + pct + '%');

    var rt = null, invalidMsg = '';
    if (!done) {
      var cand = Engine.perturbInput(state.input, tr.factor, 1 + pct / 100);
      var vc = Engine.validate(cand);
      if (!vc.ok) {
        invalidMsg = vc.errors.length ? vc.errors[0].message : '参数超出允许范围';
      } else {
        try {
          rt = Engine.compute(cand);
        } catch (err) {
          invalidMsg = '计算出错：' + (err && err.message ? err.message : err);
        }
      }
    } else {
      rt = R;
    }
    els.trialApply.disabled = done || !!invalidMsg;
    if (invalidMsg) {
      if (els.trialChip) { els.trialChip.hidden = true; els.trialChip.innerHTML = ''; }
      els.trialResult.innerHTML = '<p class="trial-err">按当前幅度试算会使部分参数超出允许范围（' + esc(invalidMsg) + '），请减小幅度、更换因素或点“归零”。</p>';
      return;
    }

    var g = state.input.general;
    var base = R.ind.all_post, tp = rt.ind.all_post;
    var dn = tp.npv - base.npv;
    var dpct = base.npv > 0 ? dn / base.npv : null;
    var criteria = judgeCriteria(tp, g);
    var failed = criteria.filter(function (c) { return !c.pass && !c.na; });
    var unsure = criteria.filter(function (c) { return c.na; });
    var notOk = failed.length || unsure.length;
    var trialState = failed.length ? 'bad' : (unsure.length ? 'na' : 'ok');
    var trialTag = failed.length ? '未达基准' : (unsure.length ? '无法完全判断' : '财务可行');
    var sel = els.trialFactor.options[els.trialFactor.selectedIndex];
    var optText = sel ? sel.text : tr.factor;

    if (els.trialChip) {
      if (done) {
        els.trialChip.hidden = true;
        els.trialChip.innerHTML = '';
      } else {
        els.trialChip.hidden = false;
        els.trialChip.innerHTML = '试算中：<b>' + esc(optText) + '</b>（' + (pct > 0 ? '+' : '') + pct + '%）→ 全部投资税后 NPV <b>' +
          fmtMoney(tp.npv) + '</b> 万元' +
          (dpct !== null ? '（较当前 ' + fmtSignedMoney(dn) + ' 万元 / ' + fmtSignedPct(dpct) + '）' : '') +
          '，试算判定 <b>' + trialTag + '</b>。上方图表与明细仍为当前参数。';
      }
    }

    var lead = done
      ? '<b>未变动</b>：滑杆为 0%，下方结果与上方当前参数一致。拖动滑杆或点 ±10% 可按单因素试算；试算不修改左侧参数与明细表。'
      : '假设<b>' + esc(optText) + '</b>变动 <b>' + (pct > 0 ? '+' : '') + pct + '%</b>（其余参数不变）的试算结果。仅用于观察，左侧参数与明细表仍为当前参数；如需写入请点“应用到参数”。';

    function stat(k, vHtml, vCls, sHtml, sCls) {
      return '<div class="tstat"><span class="tk">' + k + '</span><span class="tv' + (vCls ? ' ' + vCls : '') + '">' + vHtml +
        '</span><span class="ts' + (sCls ? ' ' + sCls : '') + '">' + sHtml + '</span></div>';
    }

    var npvSub = done ? '与当前参数一致'
      : '较当前 <b>' + fmtSignedMoney(dn) + '</b> 万元' + (dpct !== null ? '（' + fmtSignedPct(dpct) + '）' : '');
    var npvSubCls = done ? '' : (dn < 0 ? 'is-bad' : (dn > 0 ? 'is-ok' : ''));

    // 副指标与判定表同口径三态：满足 / 不满足 / 无法判断（na 仅在计算期未超过基准且未回收、或 IRR 无解时出现）
    function st3(c) { return c.na ? 'na' : (c.pass ? 'ok' : 'bad'); }
    function txt3(c) { return c.na ? '无法判断' : (c.pass ? '满足' : '不满足'); }

    var irrVal = tp.irr === null ? '无法求解' : fmtPct(tp.irr);
    var irrSub = '标准 ≥ ' + fmtPct(g.benchmarkRate) + ' · ' + txt3(criteria[1]);

    var spVal = tp.staticPayback === null ? '计算期内未回收' : fmt2(tp.staticPayback) + ' <span class="unit">年</span>';
    var spSub = '标准 ≤ ' + fmt2(g.benchmarkPaybackStatic) + ' 年 · ' + txt3(criteria[2]);

    var dpVal = tp.dynamicPayback === null ? '计算期内未回收' : fmt2(tp.dynamicPayback) + ' <span class="unit">年</span>';
    var dpSub = '标准 ≤ ' + fmt2(g.benchmarkPaybackDynamic) + ' 年 · ' + txt3(criteria[3]);

    var trialSub = notOk
      ? (failed.length ? '未满足：' + failed.map(function (c) { return esc(c.short); }).join('、') : '') +
        (unsure.length ? (failed.length ? '；' : '') + '无法判断：' + unsure.map(function (c) { return esc(c.short); }).join('、') : '')
      : '四项基准全部满足';

    var html = '<p class="trial-lead">' + lead + '</p><div class="trial-stats">' +
      stat('全部投资税后 NPV', fmtMoney(tp.npv) + ' <span class="unit">万元</span>', tp.npv < 0 ? 'is-neg' : '', npvSub, npvSubCls) +
      stat('全部投资税后 IRR', irrVal, tp.irr === null ? 'is-neg' : '', irrSub, 'is-' + st3(criteria[1])) +
      stat('静态投资回收期', spVal, tp.staticPayback === null ? 'is-neg' : '', spSub, 'is-' + st3(criteria[2])) +
      stat('动态投资回收期', dpVal, tp.dynamicPayback === null ? 'is-neg' : '', dpSub, 'is-' + st3(criteria[3])) +
      stat('试算方案判定', '<span class="tag ' + trialState + '">' + trialTag + '</span>', '', trialSub, 'is-' + trialState) +
      '</div>';

    // 敏感性参考（同一口径：全部投资税后 NPV，±δ 中心差分）
    var row = null;
    R.sensitivity.rows.forEach(function (r) { if (r.key === tr.factor) row = r; });
    if (row) {
      var slope = (row.plus - row.minus) / (2 * R.sensitivity.delta);
      var lin = row.base + slope * (pct / 100);
      html += '<p class="trial-info">敏感性参考（±' + fmtPctPlain(R.sensitivity.delta) + '，线性近似）：S = <b>' +
        (row.coef === null ? '不适用（基准 NPV ≤ 0）' : (row.coef >= 0 ? '+' : '') + row.coef.toFixed(4)) + '</b>' +
        ' · 临界点 <b>' + (row.critical === null || !isFinite(row.critical) ? '—' : fmtSignedPct(row.critical)) + '</b>' +
        ' · 线性估算 NPV ≈ <b>' + fmtMoney(lin) + '</b> 万元' +
        (done ? '' : '（实际试算 ' + fmtMoney(tp.npv) + ' 万元，差异来自非线性）') + '</p>';
    }
    els.trialResult.innerHTML = html;
  }

  // -------------------------------------------------------------------------
  // 提示浮层（悬停 / 键盘聚焦）
  // -------------------------------------------------------------------------
  var tipHost = null, tipByMouse = false;
  function showTip(text, x, y, byMouse) {
    tipHost = text; tipByMouse = byMouse;
    els.chartTip.textContent = text;
    els.chartTip.hidden = false;
    moveTip(x, y);
  }
  function moveTip(x, y) {
    var tip = els.chartTip;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var vw = window.innerWidth, vh = window.innerHeight;
    var left = x + 16, top = y + 16;
    if (left + w > vw - 8) left = Math.max(8, x - w - 16);
    if (top + h > vh - 8) top = Math.max(8, y - h - 14);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip() {
    tipHost = null;
    els.chartTip.hidden = true;
  }
  function bindTipEvents() {
    document.addEventListener('mouseover', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (el && el.getAttribute('data-tip')) showTip(el.getAttribute('data-tip'), e.clientX, e.clientY, true);
    });
    document.addEventListener('mousemove', function (e) {
      if (tipHost !== null && tipByMouse) moveTip(e.clientX, e.clientY);
    });
    document.addEventListener('mouseout', function (e) {
      if (tipHost === null || !tipByMouse) return;
      var el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (!el) return;
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      hideTip();
    });
    document.addEventListener('focusin', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (el && el.getAttribute('data-tip')) {
        var r = el.getBoundingClientRect();
        showTip(el.getAttribute('data-tip'), Math.min(r.left + r.width / 2, window.innerWidth - 280), r.top + 12, false);
      }
    });
    document.addEventListener('focusout', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (el) hideTip();
    });
    window.addEventListener('scroll', function () { if (tipHost !== null) hideTip(); }, true);
  }

  // -------------------------------------------------------------------------
  // 明细表：通用表格构造
  // -------------------------------------------------------------------------
  function sumArr(arr) {
    if (!arr) return null;
    var s = 0;
    for (var i = 0; i < arr.length; i++) if (typeof arr[i] === 'number' && isFinite(arr[i])) s += arr[i];
    return s;
  }
  function cellHTML(v, kind, cls, allowZero) {
    var c = 'num' + (cls ? ' ' + cls : '');
    if (kind === 'html') return '<td class="' + c + '">' + (v == null ? '' : v) + '</td>';
    if (v === null || v === undefined || !isFinite(v)) return '<td class="' + c + '"><span class="zero">—</span></td>';
    if (kind === 'pct') return '<td class="' + c + '">' + (v * 100).toFixed(2) + '%</td>';
    if (kind === 'num2') return '<td class="' + c + '">' + v.toFixed(2) + '</td>';
    if (kind === 'days') return '<td class="' + c + '">' + trimNum(v) + '</td>';
    if (v === 0 && !allowZero) return '<td class="' + c + '"><span class="zero">—</span></td>';
    return '<td class="' + c + '">' + (v < 0 ? '<span class="neg">' + fmtMoney(v) + '</span>' : fmtMoney(v)) + '</td>';
  }

  /**
   * 通用报表渲染
   * rows: [{ no, name, lv, cls, kind, def(R)->数组, total:'sum'|'none', lead: 对象|fn(R) }]
   * extraCols: [{ key, label, kind }]
   * periods: [{ key:'total'|'year'|'cf', label, sub, y, t, cls, allowZero }]（已按年份筛选）
   */
  function renderStmt(R, rows, extraCols, periods) {
    var html = '<thead><tr><th class="c-no">序号</th><th class="c-name">项目</th>';
    extraCols.forEach(function (c) { html += '<th class="num">' + c.label + '</th>'; });
    periods.forEach(function (pc) {
      var cls = 'num' + (pc.cls ? ' ' + pc.cls : '');
      var attr = pc.y !== undefined ? ' data-year="' + pc.y + '"' : (pc.t !== undefined ? ' data-t="' + pc.t + '"' : '');
      var lab = esc(pc.label) + (pc.sub ? '<span class="th-sub">' + esc(pc.sub) + '</span>' : '');
      html += '<th class="' + cls + '"' + attr + '>' + lab + '</th>';
    });
    html += '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var trCls = r.cls ? ' class="' + r.cls + '"' : '';
      html += '<tr' + trCls + '><td class="c-no">' + (r.no || '') + '</td><td class="c-name lv' + (r.lv || 1) + '">' + r.name + '</td>';
      var lead = typeof r.lead === 'function' ? r.lead(R) : (r.lead || {});
      extraCols.forEach(function (c) { html += cellHTML(lead[c.key], c.kind || 'money', '', true); });
      var arr = r.def ? r.def(R) : null;
      periods.forEach(function (pc) {
        if (pc.key === 'total') {
          var tv = null;
          if (r.total !== 'none') tv = typeof r.total === 'function' ? r.total(R) : sumArr(arr);
          html += cellHTML(tv, r.kind || 'money', 'total-col', true);
        } else if (pc.t !== undefined) {
          html += cellHTML(arr ? arr[pc.t] : null, r.kind || 'money', '', !!pc.allowZero);
        } else {
          html += cellHTML(arr ? arr[pc.y] : null, r.kind || 'money', '', !!pc.allowZero);
        }
      });
      html += '</tr>';
    });
    html += '</tbody>';
    return html;
  }

  function yearPeriods(R, filter, opts) {
    opts = opts || {};
    var out = [];
    if (opts.total) out.push({ key: 'total', label: '合计', cls: 'total-col', allowZero: true });
    for (var y = opts.opOnly ? R.B + 1 : 1; y <= R.N; y++) {
      if (filter && filter !== y) continue;
      out.push({ key: 'year', label: '第' + y + '年', y: y });
    }
    return out;
  }
  function cfPeriods(R, filter, withTotal) {
    var out = [];
    if (withTotal !== false) out.push({ key: 'total', label: '合计', cls: 'total-col', allowZero: true });
    for (var t = 0; t <= R.N; t++) {
      if (filter && t !== filter - 1 && t !== filter) continue;
      out.push({ key: 'cf', label: 't=' + t, sub: timeLabel(t), t: t });
    }
    return out;
  }

  function tblOpen(title, unit) {
    return '<div class="tbl"><div class="tbl-meta"><h4>' + title + '</h4><span class="tbl-unit">' + unit + '</span></div><div class="table-scroll"><table class="fin-table">';
  }
  function tblClose(note) {
    return '</table></div>' + (note ? '<p class="tbl-note">' + note + '</p>' : '') + '</div>';
  }

  // 供各表复用的取值函数
  function loadYearArr() {
    return function (R) {
      var g = state.input.general, a = [];
      for (var t = 0; t <= R.N; t++) a[t] = null;
      for (var k = 1; k <= R.O; k++) a[R.B + k] = g.loads[k - 1];
      return a;
    };
  }
  function opOnlyArr(arrOfR) {
    return function (R) {
      var src = arrOfR(R), a = [];
      for (var t = 0; t <= R.N; t++) a[t] = t > R.B ? src[t] : null;
      return a;
    };
  }

  // -------------------------------------------------------------------------
  // 各明细表
  // -------------------------------------------------------------------------
  function tabT1(R) {
    var t = R.t1, inv = state.input.investment, o = inv.other;
    var total = t.constructionInvest;
    function pc(v) { return total > 0 ? (v / total * 100).toFixed(2) + '%' : '—'; }
    function row(no, name, lv, cls, b, e, ins, ot, sum) {
      var html = '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td class="c-no">' + no + '</td><td class="c-name lv' + lv + '">' + name + '</td>';
      [b, e, ins, ot].forEach(function (v) {
        html += v === null ? '<td class="num"><span class="zero">—</span></td>' : '<td class="num">' + fmtMoney(v) + '</td>';
      });
      html += '<td class="num total-col">' + fmtMoney(sum) + '</td><td class="num">' + pc(sum) + '</td></tr>';
      return html;
    }
    var m0 = t.bldgItems[0], m1 = t.bldgItems[1], e0 = t.equipItems[0], e1 = t.equipItems[1], i0 = t.installItems[0], i1 = t.installItems[1];
    var html = tblOpen('附表1　建设投资估算表', '单位：万元');
    html += '<thead><tr><th class="c-no">序号</th><th class="c-name">工程或费用名称</th><th class="num">建筑工程费</th><th class="num">设备购置费</th><th class="num">安装工程费</th><th class="num">其他费用</th><th class="num total-col">合计</th><th class="num">占总值比</th></tr></thead><tbody>';
    html += row('1', '第一部分：工程费用', 1, 'major', t.building, t.equipment, t.install, null, t.engCost);
    html += row('1.1', '主要项目', 2, '', m0, e0, i0, null, m0 + e0 + i0);
    html += row('1.2', '辅助项目', 2, '', m1, e1, i1, null, m1 + e1 + i1);
    html += row('2', '第二部分：其他费用', 1, 'major', null, null, null, t.otherTotal, t.otherTotal);
    html += row('2.1', '土地征用费', 2, '', null, null, null, o.land, o.land);
    html += row('2.2', '开办费', 2, '', null, null, null, o.startup, o.startup);
    html += row('2.3', '专利技术使用费', 2, '', null, null, null, o.patent, o.patent);
    html += row('', '第一、二部分费用合计', 1, 'subtotal-row', t.building, t.equipment, t.install, t.otherTotal, t.engCost + t.otherTotal);
    html += row('3', '预备费用', 1, 'major', null, null, null, t.reserve, t.reserve);
    html += row('3.1', '基本预备费', 2, '', null, null, null, t.basicReserve, t.basicReserve);
    html += row('3.2', '涨价预备费', 2, '', null, null, null, t.priceReserve, t.priceReserve);
    html += row('4', '建设投资合计（1+2+3）', 1, 'key-row', t.building, t.equipment, t.install, t.otherTotal + t.reserve, total);
    html += '</tbody>';
    var note = '费率：安装费率 ' + fmtPctPlain(inv.installRate) + '、设备运杂费率 ' + fmtPctPlain(inv.transportRate) + '、基本预备费率 ' + fmtPctPlain(inv.basicReserveRate) + '、涨价预备费率 ' + fmtPctPlain(inv.priceReserveRate) + '。公式：建筑工程费 = 工程量 × 单价；安装工程费 = 设备购置费 ×（1 − 运杂费率）× 安装费率；基本预备费 =（工程费用 + 其他费用）× 基本预备费率；涨价预备费 = 工程费用 × 涨价预备费率；占总值比 = 各项合计 ÷ 建设投资合计。原表 1.3 公共工程、1.4 环境工程 无数据（为 0），未单列。';
    return html + tblClose(note);
  }

  function tabT2(R, filter) {
    var d = state.input.cost.wcDays, a = R.a;
    var periods = yearPeriods(R, filter, { opOnly: true });
    var extra = [{ key: 'days', label: '最低周转天数', kind: 'days' }, { key: 'turns', label: '周转次数', kind: 'num2' }];
    function ld(days) { return { days: days, turns: 360 / days }; }
    var rows = [
      { no: '1', name: '流动资产', lv: 1, cls: 'major', def: function (R) { return a.wcCurrentAssets; } },
      { no: '1.1', name: '应收账款', lv: 2, lead: ld(d.receivable), def: function () { return a.wcReceivable; } },
      { no: '1.2', name: '存货', lv: 2, def: function () { return a.wcInventory; } },
      { no: '1.2.1', name: '原材料', lv: 3, lead: ld(d.material), def: function () { return a.wcMaterial; } },
      { no: '1.2.2', name: '燃料动力', lv: 3, lead: ld(d.fuel), def: function () { return a.wcFuel; } },
      { no: '1.2.3', name: '在产品', lv: 3, lead: ld(d.wip), def: function () { return a.wcWip; } },
      { no: '1.2.4', name: '产成品', lv: 3, lead: ld(d.finished), def: function () { return a.wcFinished; } },
      { no: '1.3', name: '现金', lv: 2, lead: ld(d.cash), def: function () { return a.wcCash; } },
      { no: '2', name: '流动负债', lv: 1, cls: 'major', def: function () { return a.wcCurrentLiab; } },
      { no: '2.1', name: '应付账款', lv: 2, lead: ld(d.payable), def: function () { return a.wcPayable; } },
      { no: '3', name: '流动资金（1−2）', lv: 1, cls: 'subtotal-row', def: function () { return a.wc; } },
      { no: '4', name: '流动资金本年增加额', lv: 1, cls: 'major', def: function () { return a.wcInc; } },
      { no: '5', name: '流动资金借款（本年增加额 × 借款比例 ' + fmtPctPlain(state.input.financing.wcLoanRatio) + '）', lv: 1, def: function () { return a.wcLoan; } },
      { no: '6', name: '流动资金利息（流动资金 × 借款比例 × 年利率 ' + fmtPctPlain(state.input.financing.wcRate) + '）', lv: 1, def: function () { return a.wcInterest; } }
    ];
    rows.forEach(function (r) { r.total = 'none'; });
    var html = tblOpen('附表2　流动资金估算表', '单位：万元');
    html += renderStmt(R, rows, extra, periods);
    var note = '周转次数 = 360 ÷ 最低周转天数。应收账款 = 年经营成本 ÷ 周转次数；原材料（燃料动力）= 年外购原材料（燃料动力）÷ 周转次数；在产品 = 经营成本 ÷ 周转次数；产成品 = 经营成本 ÷ 周转次数；现金 =（工资及福利费 + 其他费用）÷ 周转次数；应付账款 =（外购原材料 + 外购燃料动力）÷ 周转次数。流动资金 = 流动资产 − 流动负债；流动资金借款 = 本年增加额 × 借款比例；流动资金利息 = 当年流动资金 × 借款比例 × 年利率（当年新增借款当年计息）。';
    return html + tblClose(note);
  }

  function tabT3(R, filter) {
    var B = R.B, a = R.a;
    var periods = yearPeriods(R, filter, { total: true });
    var extra = [{ key: 'rate', label: '利率', kind: 'pct' }];
    var rows = [
      { no: '1', name: '借款及还本付息', lv: 1, cls: 'major', lead: { rate: state.input.financing.longRate } },
      { no: '1.1', name: '年初借款本息和', lv: 2, def: function (R) { var arr = []; for (var t = 1; t <= R.N; t++) arr[t] = t === 1 ? 0 : R.ltEnd[t - 1]; return arr; } },
      { no: '1.2', name: '当期借款', lv: 2, def: function (R) { return R.loanYear; } },
      { no: '1.3', name: '当期应计利息', lv: 2, def: function (R) { return R.cintYear; } },
      { no: '1.4', name: '当期还本付息', lv: 2, def: function (R) { var arr = []; for (var t = 1; t <= R.N; t++) arr[t] = t > R.B ? R.ltRepay[t] + R.ltPayInt[t] : 0; return arr; } },
      { no: '1.4.1', name: '其中：还本', lv: 3, def: function (R) { return R.ltRepay; } },
      { no: '1.4.2', name: '付息', lv: 3, def: function (R) { return R.ltPayInt; } },
      { no: '1.5', name: '期末借款余额', lv: 2, cls: 'subtotal-row', def: function (R) { return R.ltEnd; } },
      { no: '2', name: '偿还借款本金资金来源', lv: 1, cls: 'major', def: function (R) { var arr = []; for (var t = 0; t <= R.N; t++) arr[t] = R.a.profitTotal[t] + R.depTotal[t] + R.amortTotal[t]; return arr; } },
      { no: '2.1', name: '净利润', lv: 2, def: function (R) { return R.a.profitTotal; } },
      { no: '2.2', name: '折旧', lv: 2, def: function (R) { return R.depTotal; } },
      { no: '2.3', name: '摊销', lv: 2, def: function (R) { return R.amortTotal; } },
      { no: '', name: '利息备付率（倍）', lv: 1, cls: 'subtotal-row', kind: 'num2', total: 'none', def: function (R) { return R.icr; } },
      { no: '', name: '偿债备付率（倍）', lv: 1, cls: 'subtotal-row', kind: 'num2', total: 'none', def: function (R) { return R.dscr; } }
    ];
    var html = tblOpen('附表3　借款还本付息表', '单位：万元');
    html += renderStmt(R, rows, extra, periods);
    var method = state.input.financing.repayMethod === 'equalPayment' ? '等额本息偿还' : '等额本金偿还';
    var note = '还款方式：<b>' + method + '</b>（运营期 ' + R.O + ' 年还清）。建设期利息按当年借款当年计息、逐年复利累计（第 1 年 ' + fmtMoney(R.cintYear[1]) + '、第 2 年 ' + (R.B >= 2 ? fmtMoney(R.cintYear[2]) : '—') + '，合计 ' + fmtMoney(R.constructionInterest) + '），计入长期借款本金（合计 ' + fmtMoney(R.longLoanTotal) + ' 万元）。运营期付息 = 期初余额 × 年利率（' + fmtPctPlain(state.input.financing.longRate) + '）。<br>口径说明：「2.1 净利润」沿用原表口径，实际取损益表「利润总额」（未扣所得税），本行仅作偿还本金来源的参考。利息备付率 =（利润总额 + 利息支出）÷ 利息支出；偿债备付率 =（税后利润 + 折旧 + 摊销 + 利息支出）÷（还本 + 付息）。';
    return html + tblClose(note);
  }

  function tabT4(R, filter) {
    var periods = yearPeriods(R, filter, { total: true });
    var rows = [
      { no: '1', name: '资金总额', lv: 1, cls: 'key-row', def: function (R) { return R.totalFundsYear; } },
      { no: '1.1', name: '建设投资', lv: 2, def: function (R) { return R.invYear; } },
      { no: '1.2', name: '建设期利息', lv: 2, def: function (R) { return R.cintYear; } },
      { no: '1.3', name: '流动资金', lv: 2, def: function (R) { return R.a.wcInc; } },
      { no: '2', name: '资金筹措', lv: 1, cls: 'key-row', def: function (R) { var arr = []; for (var t = 0; t <= R.N; t++) arr[t] = R.capYear[t] + R.debtYear[t] + R.a.wcLoan[t]; return arr; } },
      { no: '2.1', name: '项目资本金', lv: 2, def: function (R) { return R.capYear; } },
      { no: '2.1.1', name: '用于建设投资', lv: 3, def: function (R) { return R.capInvYear; } },
      { no: '2.1.2', name: '用于流动资金', lv: 3, def: function (R) { return R.capWcYear; } },
      { no: '2.2', name: '债务资金', lv: 2, def: function (R) { var arr = []; for (var t = 0; t <= R.N; t++) arr[t] = R.debtYear[t] + R.a.wcLoan[t]; return arr; } },
      { no: '2.2.1', name: '用于建设投资', lv: 3, def: function (R) { return R.loanYear; } },
      { no: '2.2.2', name: '用于建设期利息', lv: 3, def: function (R) { return R.cintYear; } },
      { no: '2.2.3', name: '用于流动资金', lv: 3, def: function (R) { return R.a.wcLoan; } }
    ];
    var html = tblOpen('附表4　投资使用计划与资金筹措表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    var g = state.input.general, fin = state.input.financing;
    var note = '建设投资年度投资占比：' + fin.investmentShares.map(function (v, i) { return '第' + (i + 1) + '年 ' + fmtPctPlain(v); }).join('、') +
      '；建设期各年借款占当年建设投资比例：' + fin.loanShares.map(function (v, i) { return '第' + (i + 1) + '年 ' + fmtPctPlain(v); }).join('、') +
      '。建设期利息由债务资金支付（用于建设期利息 = 当年应计利息）。资金筹措（资本金 + 债务资金）逐年等于资金总额。';
    return html + tblClose(note);
  }

  function tabT5(R, filter) {
    var periods = yearPeriods(R, filter, { total: false });
    var extra = [{ key: 'orig', label: '原值', kind: 'money' }];
    var rows = [
      { no: '1', name: '建筑工程（含预备费及建设期利息）', lv: 1, cls: 'major', lead: function (R) { return { orig: R.origBldg }; } },
      { no: '1.1', name: '折旧费', lv: 2, def: function (R) { return R.depBldg; } },
      { no: '1.2', name: '净值', lv: 2, def: function (R) { return R.netBldg; } },
      { no: '2', name: '设备工程（含安装工程）', lv: 1, cls: 'major', lead: function (R) { return { orig: R.origEquip }; } },
      { no: '2.1', name: '折旧费', lv: 2, def: function (R) { return R.depEquip; } },
      { no: '2.2', name: '净值', lv: 2, def: function (R) { return R.netEquip; } },
      { no: '3', name: '土地征用费', lv: 1, cls: 'major', lead: function (R) { return { orig: R.origLand }; } },
      { no: '3.1', name: '折旧费', lv: 2, def: function (R) { return R.depLand; } },
      { no: '3.2', name: '净值', lv: 2, def: function (R) { return R.netLand; } },
      { no: '4', name: '固定资产合计', lv: 1, cls: 'key-row', lead: function (R) { return { orig: R.fixedOrig }; } },
      { no: '4.1', name: '折旧费', lv: 2, cls: 'subtotal-row', def: function (R) { return R.depTotal; } },
      { no: '4.2', name: '净值（第 N 年末即回收固定资产余值）', lv: 2, cls: 'subtotal-row', def: function (R) { return R.fixedNet; } }
    ];
    rows.forEach(function (r) { r.total = 'none'; });
    var html = tblOpen('附表5　固定资产折旧估算表（平均年限法）', '单位：万元');
    html += renderStmt(R, rows, extra, periods);
    var d = state.input.depreciation;
    var note = '年折旧费 = 原值 ×（1 − 残值率）÷ 折旧年限，自投产年（第 ' + (R.B + 1) + ' 年）起计提。建筑工程原值 ' + fmtMoney(R.origBldg) + ' = 建筑工程 ' + fmtMoney(R.t1.building) + ' + 预备费 ' + fmtMoney(R.t1.reserve) + ' + 建设期利息 ' + fmtMoney(R.constructionInterest) + '（折旧年限 ' + d.buildingYears + ' 年、残值率 ' + fmtPctPlain(d.buildingSalvage) + '）；设备工程原值 ' + fmtMoney(R.origEquip) + ' = 设备购置 ' + fmtMoney(R.t1.equipment) + ' + 安装 ' + fmtMoney(R.t1.install) + '（折旧年限 ' + d.equipYears + ' 年、残值率 ' + fmtPctPlain(d.equipSalvage) + '）；土地征用费 ' + fmtMoney(R.origLand) + '（' + d.landYears + ' 年、不计残值）。期末固定资产净值 ' + fmtMoney(R.recFa) + ' 即附表 10、11 中的「回收固定资产余值」；原表附表 11-1 中 3,253.12 为失效外部链接，本系统按本表期末净值列示。';
    return html + tblClose(note);
  }

  function tabT6(R, filter) {
    var periods = yearPeriods(R, filter, { total: false });
    var extra = [{ key: 'orig', label: '原值', kind: 'money' }];
    var rows = [
      { no: '1', name: '无形资产（专利技术使用费）', lv: 1, cls: 'major', lead: function (R) { return { orig: R.intangibleOrig }; } },
      { no: '1.1', name: '摊销费', lv: 2, def: function (R) { return R.amortIntan; } },
      { no: '1.2', name: '净值', lv: 2, def: function (R) { return R.netIntan; } },
      { no: '2', name: '其他资产（开办费）', lv: 1, cls: 'major', lead: function (R) { return { orig: R.otherAssetOrig }; } },
      { no: '2.1', name: '摊销费', lv: 2, def: function (R) { return R.amortOther; } },
      { no: '2.2', name: '净值', lv: 2, def: function (R) { return R.netOther; } },
      { no: '3', name: '无形资产及其他资产合计', lv: 1, cls: 'key-row', lead: function (R) { return { orig: R.intangibleOrig + R.otherAssetOrig }; } },
      { no: '3.1', name: '摊销合计', lv: 2, cls: 'subtotal-row', def: function (R) { return R.amortTotal; } },
      { no: '3.2', name: '净值合计', lv: 2, cls: 'subtotal-row', def: function (R) { return R.intanOtherNet; } }
    ];
    rows.forEach(function (r) { r.total = 'none'; });
    var html = tblOpen('附表6　无形资产及其他资产摊销表', '单位：万元');
    html += renderStmt(R, rows, extra, periods);
    var d = state.input.depreciation;
    var note = '直线法摊销：年摊销费 = 原值 ÷ 摊销年限（无残值）。无形资产（专利技术使用费）摊销年限 ' + d.intangibleYears + ' 年；其他资产（开办费）摊销年限 ' + d.otherAmortYears + ' 年；自投产年（第 ' + (R.B + 1) + ' 年）起摊销，期满后净值保持 0。';
    return html + tblClose(note);
  }

  function tabT7(R, filter) {
    var periods = yearPeriods(R, filter, { total: true });
    var ld = loadYearArr(), bep = opOnlyArr(function (R) { return R.a.bep; });
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '外购原材料', lv: 1, def: function (R) { return R.a.rawMat; } },
      { no: '2', name: '外购燃料动力', lv: 1, def: function (R) { return R.a.fuel; } },
      { no: '3', name: '工资及福利费', lv: 1, def: function (R) { return R.a.wages; } },
      { no: '4', name: '修理费', lv: 1, def: function (R) { return R.a.repair; } },
      { no: '5', name: '折旧费', lv: 1, def: function (R) { return R.depTotal; } },
      { no: '6', name: '摊销费', lv: 1, def: function (R) { return R.amortTotal; } },
      { no: '7', name: '利息支出', lv: 1, cls: 'major', def: function (R) { return R.a.totalInterest; } },
      { no: '7.1', name: '长期借款利息', lv: 2, def: function (R) { return R.a.ltInterest; } },
      { no: '7.2', name: '流动资金利息', lv: 2, def: function (R) { return R.a.wcInterest; } },
      { no: '8', name: '其他费用', lv: 1, def: function (R) { return R.a.otherCost; } },
      { no: '9', name: '总成本费用（1+2+3+4+5+6+7+8）', lv: 1, cls: 'key-row', def: function (R) { return R.a.totalCost; } },
      { no: '9.1', name: '固定成本（4+5+6+7）', lv: 2, def: function (R) { return R.a.fixedCost; } },
      { no: '9.2', name: '可变成本（9−9.1）', lv: 2, def: function (R) { return R.a.varCost; } },
      { no: '9.3', name: '经营成本（1+2+3+4+8）', lv: 2, cls: 'subtotal-row', def: function (R) { return R.a.opCost; } },
      { no: '10', name: '盈亏平衡点（%）', lv: 1, kind: 'pct', total: 'none', def: bep }
    ];
    var html = tblOpen('附表7　总成本费用估算表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    var c = state.input.cost;
    var note = '外购原材料（燃料动力）= 年设计产量 × 单位成本 × 生产负荷；工资及福利费 = 员工人数 × 人均年工资福利 × 生产负荷；修理费 = 折旧费 × 修理费率（' + fmtPctPlain(c.repairRate) + '）；其他费用 =（外购原材料 + 外购燃料动力 + 工资及福利费）× 其他费用综合费率（' + fmtPctPlain(c.otherCostRate) + '）；总成本费用 = 经营成本 + 折旧费 + 摊销费 + 利息支出；固定成本 = 修理费 + 折旧费 + 摊销费 + 利息支出；盈亏平衡点 = 固定成本 ÷（营业收入 − 税金及附加 − 可变成本）。<br>合计列按运营期各年未舍入数据汇总。原表「其他费用」合计误将修理费纳入计费基数（得 1,261.21，较各年之和多 20.21），本系统按各年之和列示，经营成本合计与附表 11-1 一致。';
    return html + tblClose(note);
  }

  function tabT8(R, filter) {
    var periods = yearPeriods(R, filter, { total: true });
    var ld = loadYearArr(), rt = state.input.revenueTax;
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '营业收入', lv: 1, cls: 'major', def: function (R) { return R.a.revenue; } },
      { no: '2', name: '营业税金及附加', lv: 1, cls: 'major', def: function (R) { return R.a.taxSurcharge; } },
      { no: '2.1', name: '增值税（' + fmtPctPlain(rt.vatRate) + '）', lv: 2, def: function (R) { return R.a.vat; } },
      { no: '2.2', name: '城市维护建设税（' + fmtPctPlain(rt.cityTaxRate) + '）', lv: 2, def: function (R) { return R.a.cityTax; } },
      { no: '2.3', name: '教育费附加（' + fmtPctPlain(rt.eduSurchargeRate) + '）', lv: 2, def: function (R) { return R.a.eduSurcharge; } }
    ];
    var html = tblOpen('附表8　营业收入、营业税金及附加表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    var note = '营业收入 = 年设计产量 × 产品单价 × 生产负荷；增值税 =（营业收入 − 外购原材料 − 外购燃料动力）× 增值税率 ÷（1 + 增值税率），算式为负时按 0 计（进项留抵结转，当期应纳增值税不为负）；城市维护建设税 = 增值税 × 城建税率；教育费附加 = 增值税 × 教育费附加率；营业税金及附加 = 增值税 + 城市维护建设税 + 教育费附加。';
    return html + tblClose(note);
  }

  function tabT9(R, filter) {
    var periods = yearPeriods(R, filter, { total: true });
    var ld = loadYearArr(), rt = state.input.revenueTax;
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '营业收入', lv: 1, def: function (R) { return R.a.revenue; } },
      { no: '2', name: '营业税金及附加', lv: 1, def: function (R) { return R.a.taxSurcharge; } },
      { no: '3', name: '总成本费用', lv: 1, def: function (R) { return R.a.totalCost; } },
      { no: '4', name: '利润总额（1−2−3）', lv: 1, cls: 'key-row', def: function (R) { return R.a.profitTotal; } },
      { no: '5', name: '所得税', lv: 1, def: function (R) { return R.a.incomeTax; } },
      { no: '6', name: '税后利润（4−5）', lv: 1, cls: 'subtotal-row', def: function (R) { return R.a.afterTax; } },
      { no: '7', name: '可供分配利润', lv: 1, def: function (R) { return R.a.afterTax; } },
      { no: '7.1', name: '盈余公积金', lv: 2, def: function (R) { return R.a.surplusReserve; } },
      { no: '7.2', name: '盈余公益金', lv: 2, def: function (R) { return R.a.surplusWelfare; } },
      { no: '7.3', name: '未分配利润（7−7.1−7.2）', lv: 2, def: function (R) { return R.a.undistributed; } },
      { no: '8', name: '累计未分配利润', lv: 1, cls: 'subtotal-row', total: 'none', def: function (R) { return R.a.cumUndistributed; } }
    ];
    var html = tblOpen('附表9　损益表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    var note = '利润总额 = 营业收入 − 营业税金及附加 − 总成本费用；所得税 = max（利润总额，0）× 所得税率（' + fmtPctPlain(rt.incomeTaxRate) + '）；税后利润 = 利润总额 − 所得税；可供分配利润 = 税后利润；盈余公积金、盈余公益金 = 税后利润 × 比例（' + fmtPctPlain(rt.surplusReserveRate) + '、' + fmtPctPlain(rt.surplusWelfareRate) + '，税后利润 ≤ 0 时不计提）；累计未分配利润逐年累加。';
    return html + tblClose(note);
  }

  function tabT10(R, filter) {
    var periods = yearPeriods(R, filter, { total: true });
    var ld = loadYearArr();
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '资金来源', lv: 1, cls: 'key-row', def: function (R) { return R.srcTotal; } },
      { no: '1.1', name: '利润总额', lv: 2, def: function (R) { return R.src.profit; } },
      { no: '1.2', name: '折旧费', lv: 2, def: function (R) { return R.src.dep; } },
      { no: '1.3', name: '摊销费', lv: 2, def: function (R) { return R.src.amort; } },
      { no: '1.4', name: '固定资产借款（长期借款）', lv: 2, def: function (R) { return R.src.lt; } },
      { no: '1.5', name: '流动资金借款', lv: 2, def: function (R) { return R.src.wcloan; } },
      { no: '1.6', name: '自有资金', lv: 2, def: function (R) { return R.src.own; } },
      { no: '1.7', name: '回收固定资产余值', lv: 2, def: function (R) { return R.src.recFa; } },
      { no: '1.8', name: '回收流动资金', lv: 2, def: function (R) { return R.src.recWc; } },
      { no: '2', name: '资金应用', lv: 1, cls: 'key-row', def: function (R) { return R.useTotal; } },
      { no: '2.1', name: '建设投资', lv: 2, def: function (R) { return R.use.inv; } },
      { no: '2.2', name: '建设期利息', lv: 2, def: function (R) { return R.use.cint; } },
      { no: '2.3', name: '流动资金', lv: 2, def: function (R) { return R.use.wc; } },
      { no: '2.4', name: '所得税', lv: 2, def: function (R) { return R.use.tax; } },
      { no: '2.5', name: '长期借款本金偿还', lv: 2, def: function (R) { return R.use.repay; } },
      { no: '3', name: '盈余资金（1−2）', lv: 1, cls: 'subtotal-row', def: function (R) { return R.surplus; } },
      { no: '4', name: '累计盈余资金', lv: 1, cls: 'key-row', total: 'none', def: function (R) { return R.cumSurplus; } }
    ];
    var html = tblOpen('附表10　资金来源与运用表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    var note = '1.4 固定资产借款 = 建设期债务资金（借款本金 + 建设期利息）；1.6 自有资金 = 项目资本金（建设期用于建设投资 + 运营期用于流动资金）；2.3 流动资金 = 流动资金本年增加额；4 累计盈余资金作为流动资产计入附表 12 资产负债表（平衡校验：资产总计 = 负债及所有者权益）。原表 2.3 流动资金「合计」列引用错误显示为 0，本系统按各年之和列示。';
    return html + tblClose(note);
  }

  // 指标格（附表 11-1 / 11-2 底部指标）
  function indGrid(ind) {
    function pb(v) {
      if (v === null) return '<span class="neg">计算期内未回收</span>';
      return fmt2(v);
    }
    function ir(v) {
      if (v === null) return '<span class="neg">无法求解</span>';
      return fmtPct(v) + (ind.irrMultiple ? ' <span class="warn-inline">（多解）</span>' : '');
    }
    function nv(v) {
      return v < 0 ? '<span class="neg">' + fmtMoney(v) + '</span>' : fmtMoney(v);
    }
    return '<div class="ind-grid"><div class="ind-title">指标计算 <span>（按未舍入现金流计算；基准收益率 ' + fmtPctPlain(state.input.general.benchmarkRate) + '）</span></div>' +
      '<table class="fin-table plain ind-table"><thead><tr><th>指标</th><th class="num">所得税前</th><th class="num">所得税后</th></tr></thead><tbody>' +
      '<tr><td>静态投资回收期（年）</td><td class="num">' + pb(ind.pre.staticPayback) + '</td><td class="num">' + pb(ind.post.staticPayback) + '</td></tr>' +
      '<tr><td>动态投资回收期（年）</td><td class="num">' + pb(ind.pre.dynamicPayback) + '</td><td class="num">' + pb(ind.post.dynamicPayback) + '</td></tr>' +
      '<tr><td>财务内部收益率 IRR</td><td class="num">' + ir(ind.pre.irr) + '</td><td class="num">' + ir(ind.post.irr) + '</td></tr>' +
      '<tr><td>财务净现值 NPV（万元）</td><td class="num">' + nv(ind.pre.npv) + '</td><td class="num">' + nv(ind.post.npv) + '</td></tr>' +
      '</tbody></table></div>';
  }

  function tabT11_1(R, filter) {
    var periods = cfPeriods(R, filter, true);
    var ld = loadYearArr();
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '现金流入', lv: 1, cls: 'key-row', def: function (R) { return R.c1.inflow; } },
      { no: '1.1', name: '营业收入', lv: 2, def: function (R) { return R.c1.revenue; } },
      { no: '1.2', name: '回收固定资产余值', lv: 2, def: function (R) { return R.c1.recFa; } },
      { no: '1.3', name: '回收流动资金', lv: 2, def: function (R) { return R.c1.recWc; } },
      { no: '2', name: '现金流出', lv: 1, cls: 'key-row', def: function (R) { return R.c1.outflow; } },
      { no: '2.1', name: '建设投资', lv: 2, def: function (R) { return R.c1.inv; } },
      { no: '2.2', name: '流动资金', lv: 2, def: function (R) { return R.c1.wc; } },
      { no: '2.3', name: '经营成本', lv: 2, def: function (R) { return R.c1.op; } },
      { no: '2.4', name: '营业税金及附加', lv: 2, def: function (R) { return R.c1.tax; } },
      { no: '2.5', name: '所得税', lv: 2, def: function (R) { return R.c1.itax; } },
      { no: '3', name: '净现金流量（1−2）', lv: 1, cls: 'key-row', def: function (R) { return R.c1.ncf; } },
      { no: '4', name: '累计现金流量', lv: 1, cls: 'subtotal-row', total: 'none', def: function (R) { return R.c1.cum; } },
      { no: '5', name: '所得税前净现金流量（3+2.5）', lv: 1, def: function (R) { return R.c1.pre; } },
      { no: '6', name: '所得税前累计净现金流量', lv: 1, cls: 'subtotal-row', total: 'none', def: function (R) { return R.c1.preCum; } }
    ];
    var html = tblOpen('附表11-1　项目全部投资现金流量表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    html += tblClose('');
    html += indGrid({ pre: R.ind.all_pre, post: R.ind.all_post });
    var note = '列 t 口径：t=0 为建设起点（第 1 年初），t=k 为第 k 年末；投资类支出（建设投资、流动资金增加额）按年初计（列 t = 年份 − 1），经营类收支（营业收入、经营成本、税金及附加、所得税）按年末计（列 t = 年份），回收固定资产余值与流动资金在计算期末（t = ' + R.N + '）。<br>回收固定资产余值取 ' + fmtMoney(R.recFa) + '（第 ' + R.N + ' 年末固定资产净值；原表 J7 为失效外部链接 3,253.12，已按打印版与附表 5 修正）。原表税后静态回收期 4.11 为手工填写的常数，与表内数据不符（应为 4 + 2,286.21 ÷ 3,992.22 = 4.57 年），本系统按表内数据重算。';
    return html + '<p class="tbl-note">' + note + '</p></div>';
  }

  function tabT11_2(R, filter) {
    var periods = cfPeriods(R, filter, true);
    var ld = loadYearArr();
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '现金流入', lv: 1, cls: 'key-row', def: function (R) { return R.c2.inflow; } },
      { no: '1.1', name: '营业收入', lv: 2, def: function (R) { return R.c2.revenue; } },
      { no: '1.2', name: '回收固定资产余值', lv: 2, def: function (R) { return R.c2.recFa; } },
      { no: '1.3', name: '回收流动资金', lv: 2, def: function (R) { return R.c2.recWc; } },
      { no: '2', name: '现金流出', lv: 1, cls: 'key-row', def: function (R) { return R.c2.outflow; } },
      { no: '2.1', name: '项目资本金', lv: 2, def: function (R) { return R.c2.own; } },
      { no: '2.2', name: '借款本金偿还', lv: 2, def: function (R) { return R.c2.repay; } },
      { no: '2.3', name: '借款利息支付', lv: 2, def: function (R) { return R.c2.interest; } },
      { no: '2.4', name: '经营成本', lv: 2, def: function (R) { return R.c2.op; } },
      { no: '2.5', name: '营业税金及附加', lv: 2, def: function (R) { return R.c2.tax; } },
      { no: '2.6', name: '所得税', lv: 2, def: function (R) { return R.c2.itax; } },
      { no: '3', name: '净现金流量（1−2）', lv: 1, cls: 'key-row', def: function (R) { return R.c2.ncf; } },
      { no: '4', name: '累计现金流量', lv: 1, cls: 'subtotal-row', total: 'none', def: function (R) { return R.c2.cum; } },
      { no: '5', name: '所得税前净现金流量（3+2.6）', lv: 1, def: function (R) { return R.c2.pre; } },
      { no: '6', name: '所得税前累计净现金流量', lv: 1, cls: 'subtotal-row', total: 'none', def: function (R) { return R.c2.preCum; } }
    ];
    var html = tblOpen('附表11-2　项目资本金现金流量表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    html += tblClose('');
    html += indGrid({ pre: R.ind.eq_pre, post: R.ind.eq_post });
    var note = '列 t 口径同附表 11-1。项目资本金 = 用于建设投资的资本金 + 用于流动资金的资本金，按年初投入（列 t = 年份 − 1）；借款本金偿还 = 长期借款还本；借款利息支付 = 长期借款利息 + 流动资金利息。本表从项目资本金（自有资金）角度评价盈利能力，融资方案（借款比例、利率、还款方式）变化会直接影响本表指标。';
    return html + '<p class="tbl-note">' + note + '</p></div>';
  }

  function tabT12(R, filter) {
    var periods = yearPeriods(R, filter, { total: false });
    var ld = loadYearArr(), bs = R.bs;
    function arr(key) { return function (R2) { return R2.bs[key]; }; }
    var rows = [
      { no: '', name: '生产负荷（%）', lv: 1, cls: 'sub-row', kind: 'pct', total: 'none', def: ld },
      { no: '1', name: '资产', lv: 1, cls: 'key-row', def: arr('totalAssets') },
      { no: '1.1', name: '流动资产总额', lv: 2, def: arr('curAssets') },
      { no: '1.1.1', name: '应收账款', lv: 3, def: arr('receivable') },
      { no: '1.1.2', name: '存货', lv: 3, def: arr('inventory') },
      { no: '1.1.3', name: '现金', lv: 3, def: arr('cash') },
      { no: '1.1.4', name: '累计盈余资金', lv: 3, def: arr('cumSurplus') },
      { no: '1.2', name: '固定资产净值', lv: 2, def: arr('faNet') },
      { no: '1.3', name: '无形及其他资产净值', lv: 2, def: arr('iaNet') },
      { no: '1.4', name: '在建工程', lv: 2, def: arr('cip') },
      { no: '2', name: '负债及所有者权益', lv: 1, cls: 'key-row', def: arr('totalLE') },
      { no: '2.1', name: '流动负债总额', lv: 2, def: arr('curLiab') },
      { no: '2.1.1', name: '应付账款', lv: 3, def: arr('payable') },
      { no: '2.1.2', name: '流动资金借款', lv: 3, def: arr('wcloan') },
      { no: '2.2', name: '长期借款', lv: 2, def: arr('ltLoan') },
      { no: '2.3', name: '所有者权益', lv: 2, def: arr('equity') },
      { no: '2.3.1', name: '累计资本金', lv: 3, def: arr('capCum') },
      { no: '2.3.2', name: '累计盈余公积金', lv: 3, def: arr('resCum') },
      { no: '2.3.3', name: '累计盈余公益金', lv: 3, def: arr('welCum') },
      { no: '2.3.4', name: '累计未分配利润', lv: 3, def: arr('undCum') },
      { no: '', name: '计算指标：资产负债率', lv: 2, cls: 'subtotal-row', kind: 'pct', total: 'none', def: opOnlyArr(arr('debtRatio')) },
      { no: '', name: '流动比率', lv: 2, cls: 'subtotal-row', kind: 'num2', total: 'none', def: opOnlyArr(arr('currentRatio')) },
      { no: '', name: '速动比率', lv: 2, cls: 'subtotal-row', kind: 'num2', total: 'none', def: opOnlyArr(arr('quickRatio')) }
    ];
    rows.forEach(function (r) { r.total = 'none'; });
    var html = tblOpen('附表12　资产负债表', '单位：万元');
    html += renderStmt(R, rows, [], periods);
    var note = '在建工程 = 建设期累计投入资金；第 N 年资产总计扣除年末回收的固定资产余值与流动资金（与原表口径一致）。资产负债率 =（流动负债 + 长期借款）÷ 资产总计；流动比率 = 流动资产 ÷ 流动负债；速动比率 =（流动资产 − 存货）÷ 流动负债。平衡校验（资产总计 = 负债及所有者权益）：<b class="' + (R.balanceOk ? 'ok-text' : 'neg') + '">' + (R.balanceOk ? '全部 ' + R.N + ' 年通过' : '未通过，请检查输入') + '</b>。';
    return html + tblClose(note);
  }

  function tabSens(R) {
    var s = R.sensitivity;
    var byKey = {};
    s.rows.forEach(function (r) { byKey[r.key] = r; });
    function fmtCoef(v) {
      if (v === null) return '<span class="zero">不适用</span>';
      return (v >= 0 ? '+' : '') + v.toFixed(4);
    }
    function fmtCrit(v) {
      if (v === null || !isFinite(v)) return '—';
      return (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%';
    }
    function npvStr(v) { return v < 0 ? '<span class="neg">' + fmtMoney(v) + '</span>' : fmtMoney(v); }
    var html = '<div class="tbl"><div class="tbl-meta"><h4>敏感性分析表</h4><span class="tbl-unit">指标：全部投资·所得税后 NPV（万元）</span></div><div class="table-scroll"><table class="fin-table plain sens-table">';
    html += '<thead><tr><th>排序</th><th>因素</th><th class="num">NPV（−' + fmtPctPlain(s.delta) + '）</th><th class="num">NPV（基准）</th><th class="num">NPV（+' + fmtPctPlain(s.delta) + '）</th><th class="num">敏感度系数 S</th><th class="num">临界点</th></tr></thead><tbody>';
    // 只有至少一个因素的 S 可计算时才标注“最敏感”；基准 NPV ≤ 0 时全为不适用，按因素原始顺序列示
    var hasCoef = s.rows.some(function (r) { return r.coef !== null; });
    s.order.forEach(function (k, i) {
      var r = byKey[k];
      if (!r) return;
      var top = hasCoef && i === 0;
      html += '<tr' + (top ? ' class="key-row"' : '') + '><td class="num">' + (i + 1) + '</td><td>' + esc(r.label) + (top ? ' <em class="tag ok">最敏感</em>' : '') + '</td>' +
        '<td class="num">' + npvStr(r.minus) + '</td><td class="num">' + npvStr(r.base) + '</td><td class="num">' + npvStr(r.plus) + '</td>' +
        '<td class="num">' + fmtCoef(r.coef) + '</td><td class="num">' + fmtCrit(r.critical) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    var note = '分析指标：全部投资·所得税后净现值 NPV（基准 ' + fmtMoney(s.base) + ' 万元），各因素按 ±' + fmtPctPlain(s.delta) + ' 变动后按同一套报表逻辑重新计算全部附表。<br>敏感度系数 S = [NPV(+δ) − NPV(−δ)] ÷ NPV(0) ÷ (2δ)，S > 0 表示同向变动，|S| 越大越敏感；临界点 = −NPV(0) ÷ [（NPV(+δ) − NPV(−δ)）÷ (2δ)]（线性近似，即使基准 NPV ≤ 0 也可计算）。基准 NPV ≤ 0 时 S 不适用，本表按因素原始顺序列示、不标注“最敏感”。<br>因素调整规则：<b>建设投资</b> → 建筑工程单价、设备购置费、其他费用（土地征用费、开办费、专利技术使用费）同比例变动（建设期利息、折旧随之变动）；<b>营业收入</b> → 产品单价；<b>经营成本</b> → 单位产品原材料成本、单位产品燃料动力成本、人均年工资福利费、修理费率同比例变动（其他费用综合费率不变）。<br>提示：原工作簿「盈亏平衡分析和敏感行分析」页为教材例 3-3 的旧数据（NPV 328.91 等），与本案例无关；本系统按本案例参数重新计算。';
    return html + tblClose(note);
  }

  // -------------------------------------------------------------------------
  // 评价汇总表
  // -------------------------------------------------------------------------
  function tabSummary(R) {
    var t = R.t1, s = R.summary, T = R.totals, g = state.input.general;
    function row3(no, name, lv, cls, val) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td class="c-no">' + no + '</td><td class="c-name lv' + lv + '">' + name + '</td><td class="num">' + val + '</td></tr>';
    }
    var html = tblOpen('评价汇总表（一）经济数据', '单位：万元');
    html += '<thead><tr><th class="c-no">序号</th><th class="c-name">指标名称</th><th class="num">指标值</th></tr></thead><tbody>';
    html += row3('1', '项目总投资', 1, 'key-row', '<b>' + fmtMoney(s.totalInvest) + '</b>');
    html += row3('1.1', '建设投资', 2, '', fmtMoney(t.constructionInvest));
    html += row3('1.1.1', '建筑工程', 3, '', fmtMoney(t.building));
    html += row3('1.1.2', '设备及安装工程', 3, '', fmtMoney(t.equipment + t.install));
    html += row3('1.1.3', '预备费', 3, '', fmtMoney(t.reserve));
    html += row3('1.1.4', '其他费用', 3, '', fmtMoney(t.otherTotal));
    html += row3('1.2', '建设期利息', 2, '', fmtMoney(R.constructionInterest));
    html += row3('1.3', '流动资金', 2, '', fmtMoney(s.wcTotal));
    html += row3('2', '项目资金来源', 1, 'key-row', '<b>' + fmtMoney(s.totalCapital + s.totalDebt) + '</b>');
    html += row3('2.1', '资本金', 2, '', fmtMoney(s.totalCapital));
    html += row3('2.2', '建设投资借款（含建设期利息）', 2, '', fmtMoney(R.longLoanTotal));
    html += row3('2.3', '流动资金借款', 2, '', fmtMoney(s.wcLoanTotal));
    html += row3('3', '营业收入（运营期合计）', 1, '', fmtMoney(T.revenue));
    html += row3('4', '营业税金及附加', 1, '', fmtMoney(T.taxSurcharge));
    html += row3('4.1', '增值税', 2, '', fmtMoney(T.vat));
    html += row3('4.2', '城市维护建设税', 2, '', fmtMoney(T.cityTax));
    html += row3('4.3', '教育费附加', 2, '', fmtMoney(T.eduSurcharge));
    html += row3('5', '总成本费用', 1, '', fmtMoney(T.totalCost));
    html += row3('5.1', '其中：固定成本', 2, '', fmtMoney(T.fixedCost));
    html += row3('5.2', '可变成本', 2, '', fmtMoney(T.varCost));
    html += row3('5.3', '经营成本', 2, '', fmtMoney(T.opCost));
    html += row3('6', '利润总额', 1, '', fmtMoney(T.profitTotal));
    html += row3('7', '所得税', 1, '', fmtMoney(T.incomeTax));
    html += row3('8', '税后利润', 1, '', fmtMoney(T.afterTax));
    html += row3('9', '提取盈余公积金', 1, '', fmtMoney(T.surplusReserve));
    html += row3('10', '提取盈余公益金', 1, '', fmtMoney(T.surplusWelfare));
    html += '</tbody>';
    html += tblClose('经济数据为运营期各年合计（除总投资、资金来源、建设期利息等时点存量指标外）。资本金 = 用于建设投资的资本金 + 用于流动资金的资本金；建设投资借款含资本化的建设期利息，与流动资金借款合计即债务资金。');

    function indVal(v, type) {
      if (type === 'pct') return v === null ? '—' : fmtPct(v);
      if (type === 'money') return v === null ? '—' : (v < 0 ? '<span class="neg">' + fmtMoney(v) + '</span>' : fmtMoney(v)) + ' 万元';
      if (type === 'years') return v === null ? '<span class="neg">计算期内未回收</span>' : fmt2(v) + ' 年';
      if (type === 'times') return v === null ? '—' : fmt2(v) + ' 倍';
      return '—';
    }
    function row4(no, name, lv, cls, val, ref) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td class="c-no">' + no + '</td><td class="c-name lv' + lv + '">' + name + '</td><td class="num">' + val + '</td><td class="ref">' + (ref || '') + '</td></tr>';
    }
    function irrTxt(v) { return v === null ? '<span class="neg">无法求解</span>' : fmtPct(v); }
    var benchR = fmtPct(g.benchmarkRate), benchS = fmt2(g.benchmarkPaybackStatic) + ' 年', benchD = fmt2(g.benchmarkPaybackDynamic) + ' 年';
    html += tblOpen('评价汇总表（二）财务评价指标', '单位：万元 / % / 年 / 倍');
    html += '<thead><tr><th class="c-no">序号</th><th class="c-name">指标名称</th><th class="num">指标值</th><th class="ref">基准 / 说明</th></tr></thead><tbody>';
    html += row4('1', '总投资收益率 ROI', 1, '', fmtPct(s.roi), '正常年（第 ' + R.normalYear + ' 年）');
    html += row4('2', '项目资本金净利润率 ROE', 1, '', fmtPct(s.roe), '正常年（第 ' + R.normalYear + ' 年）');
    html += row4('3', '全部投资财务指标', 1, 'major', '', '');
    html += row4('3.1', '所得税前', 2, 'subtotal-row', '', '');
    html += row4('3.1.1', '财务内部收益率 IRR', 3, '', irrTxt(R.ind.all_pre.irr), '基准收益率 ' + benchR);
    html += row4('3.1.2', '财务净现值 NPV', 3, '', indVal(R.ind.all_pre.npv, 'money'), '≥ 0 可行');
    html += row4('3.1.3', '静态投资回收期', 3, '', indVal(R.ind.all_pre.staticPayback, 'years'), '基准 ' + benchS);
    html += row4('3.1.4', '动态投资回收期', 3, '', indVal(R.ind.all_pre.dynamicPayback, 'years'), '基准 ' + benchD);
    html += row4('3.2', '所得税后', 2, 'subtotal-row', '', '');
    html += row4('3.2.1', '财务内部收益率 IRR', 3, '', irrTxt(R.ind.all_post.irr), '基准收益率 ' + benchR);
    html += row4('3.2.2', '财务净现值 NPV', 3, '', indVal(R.ind.all_post.npv, 'money'), '≥ 0 可行');
    html += row4('3.2.3', '静态投资回收期', 3, '', indVal(R.ind.all_post.staticPayback, 'years'), '基准 ' + benchS);
    html += row4('3.2.4', '动态投资回收期', 3, '', indVal(R.ind.all_post.dynamicPayback, 'years'), '基准 ' + benchD);
    html += row4('4', '资本金财务指标', 1, 'major', '', '');
    html += row4('4.1', '所得税前', 2, 'subtotal-row', '', '');
    html += row4('4.1.1', '财务内部收益率 IRR', 3, '', irrTxt(R.ind.eq_pre.irr), '基准收益率 ' + benchR);
    html += row4('4.1.2', '财务净现值 NPV', 3, '', indVal(R.ind.eq_pre.npv, 'money'), '≥ 0 可行');
    html += row4('4.1.3', '静态投资回收期', 3, '', indVal(R.ind.eq_pre.staticPayback, 'years'), '基准 ' + benchS);
    html += row4('4.1.4', '动态投资回收期', 3, '', indVal(R.ind.eq_pre.dynamicPayback, 'years'), '基准 ' + benchD);
    html += row4('4.2', '所得税后', 2, 'subtotal-row', '', '');
    html += row4('4.2.1', '财务内部收益率 IRR', 3, '', irrTxt(R.ind.eq_post.irr), '基准收益率 ' + benchR);
    html += row4('4.2.2', '财务净现值 NPV', 3, '', indVal(R.ind.eq_post.npv, 'money'), '≥ 0 可行');
    html += row4('4.2.3', '静态投资回收期', 3, '', indVal(R.ind.eq_post.staticPayback, 'years'), '基准 ' + benchS);
    html += row4('4.2.4', '动态投资回收期', 3, '', indVal(R.ind.eq_post.dynamicPayback, 'years'), '基准 ' + benchD);
    html += row4('5', '盈亏平衡点 BEP（生产能力利用率）', 1, '', indVal(s.bep, 'pct'), '正常年（第 ' + R.normalYear + ' 年）');
    html += row4('6', '利息备付率 ICR', 1, '', indVal(s.icr, 'times'), '正常年；参考 ≥ 2');
    html += row4('7', '偿债备付率 DSCR', 1, '', indVal(s.dscr, 'times'), '正常年；参考 ≥ 1.3');
    html += row4('8', '借款偿还期', 1, '', s.repayPeriod === null ? '—' : fmt2(s.repayPeriod) + ' 年', s.repayPeriod === null ? '无借款，不适用' : '运营期 ' + R.O + ' 年内还清');
    html += '</tbody>';
    html += tblClose('本表对应原工作簿「汇总表」（原表该页为空，指标由本系统按各附表数据计算）。ROI = 正常年息税前利润（利润总额 + 利息支出）÷ 项目总投资；ROE = 正常年税后利润 ÷ 项目资本金；BEP = 固定成本 ÷（营业收入 − 税金及附加 − 可变成本）；ICR、DSCR 公式见附表 3 脚注。全部投资/资本金的 IRR、NPV、回收期与右侧摘要卡片一致。借款偿还期：存在建设投资借款或流动资金借款时按运营期上限列示（期内还清）；无借款时为“—”（不适用）。');
    return html;
  }

  function buildTab(key, R, filter) {
    switch (key) {
      case 'summary': return tabSummary(R);
      case 't1': return tabT1(R);
      case 't2': return tabT2(R, filter);
      case 't3': return tabT3(R, filter);
      case 't4': return tabT4(R, filter);
      case 't5': return tabT5(R, filter);
      case 't6': return tabT6(R, filter);
      case 't7': return tabT7(R, filter);
      case 't8': return tabT8(R, filter);
      case 't9': return tabT9(R, filter);
      case 't10': return tabT10(R, filter);
      case 't11_1': return tabT11_1(R, filter);
      case 't11_2': return tabT11_2(R, filter);
      case 't12': return tabT12(R, filter);
      case 'sens': return tabSens(R);
      default: return tabSummary(R);
    }
  }

  // -------------------------------------------------------------------------
  // 明细区：标签页、年份筛选
  // -------------------------------------------------------------------------
  function buildTabBar() {
    els.tabBar.innerHTML = TABS.map(function (tb) {
      return '<button type="button" class="tab" role="tab" id="tab-' + tb.key + '" aria-controls="tabContent" aria-selected="false" tabindex="-1" data-tab="' + tb.key + '">' + esc(tb.label) + '</button>';
    }).join('');
  }
  function syncTabs() {
    var btns = els.tabBar.querySelectorAll('.tab');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-tab') === state.activeTab;
      btns[i].classList.toggle('is-active', on);
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      btns[i].setAttribute('tabindex', on ? '0' : '-1');
      if (on && els.tabContent) els.tabContent.setAttribute('aria-labelledby', btns[i].id);
    }
  }
  function activateTab(key) {
    if (!key || key === state.activeTab) return false;
    state.activeTab = key;
    syncTabs();
    if (state.result) renderDetail(state.result);
    return true;
  }
  function renderDetail(R) {
    if (state.filterN !== R.N) {
      state.filterN = R.N;
      var opt = '<option value="0">全部年份</option>';
      for (var y = 1; y <= R.N; y++) opt += '<option value="' + y + '">第' + y + '年</option>';
      els.yearFilter.innerHTML = opt;
    }
    if (state.yearFilter > R.N) state.yearFilter = 0;
    els.yearFilter.value = String(state.yearFilter);
    var tab = state.activeTab;
    var filterable = !(tab === 'summary' || tab === 'sens');
    els.yearFilterWrap.hidden = !filterable;
    els.tabContent.innerHTML = buildTab(tab, R, filterable ? state.yearFilter : 0);
  }

  // -------------------------------------------------------------------------
  // 导出 / 打印：Word 详细报告（.docx）、Excel 数据表（.xlsx）、打印 / PDF
  // 单一数据源：全部由当前 state.result 与 buildTab(key, R, 0) 的 HTML 表格实时生成，
  // 与页面显示同一数据版本；参数无效（state.result === null）时导出按钮禁用。
  // -------------------------------------------------------------------------
  var CALIBER_DIFFS = [
    [1, '附表 11-1「回收固定资产余值」J7 = 3,253.12，为失效外部链接（打印版、附表 11-2、附表 5 均为 3,370.39616）', '统一采用期末固定资产净值 3,370.40'],
    [2, '附表 11-1 税后静态投资回收期 D21 = 4.11 为手工常数，与表内累计净现金流量不符', '按表内数据插值重算 4.57 年（= 4 + 2,286.21 ÷ 3,992.22）'],
    [3, '附表 7 合计列 C14（其他费用）把修理费纳入计费基数，得 1,261.21；导致 C15 总成本 29,816.80、C18 经营成本 26,485.38 偏高 20.21', '其他费用按各年之和 1,241.00，总成本合计 29,796.60、经营成本合计 26,465.17，与附表 11-1 一致'],
    [4, '「盈亏平衡分析和敏感行分析」页为教材例 3-3 的旧数据（NPV 228.91、因素「期初投资/营业收入/经营成本」、S 为 −4.36/216.11/−10.74），与本案例无关', '按本案例参数重新计算盈亏平衡点与敏感性（指标 NPV，因素 营业收入/经营成本/建设投资）'],
    [5, '汇总表备注写基准回收期 4.5 / 5.0 年，与基础数据 C15 = 5、C16 = 5.7 不一致', '默认取基础数据 5.0 / 5.7 年（左侧可改）'],
    [6, '附表 3 第 2.1 行名为「净利润」，实际引用的是损益表「利润总额」', '沿用原表口径并加注说明（仅作偿还本金来源参考）'],
    [7, '汇总表给利息备付率/偿债备付率标注「%」单位', '按倍数列示（倍），参考标准 2 倍 / 1.3 倍'],
    [8, '附表 10 第 2.3 行流动资金「合计」列引用附表 2 的 I15（=0）', '按各年之和列示 1,961.71'],
    [9, '汇总表页为空；「20261124.xls」「20261124（空）.xls」不含汇总指标/为空白模板', '按各附表数据计算全部汇总指标并展示在「评价汇总」标签页与摘要卡片'],
    [10, '20261124.xls 与 820 版核心数据一致（仅清理了失效链接、设备运杂费率 C23 = 0 等）', '示例参数取值与两版一致，结果相同'],
    [11, '增值税简化算式（收入 − 原材料 − 燃料）× 税率 ÷（1 + 税率）未处理负值：单价低于单位材料与燃料成本时会出现负增值税与负附加，虚增利润', '算式为负时按 0 计（应纳增值税不为负，差额留抵结转），附加税随之为 0；示例与所有增值税为正的方案结果不变']
  ];

  function renderDiffTable() {
    var tb = els.diffTableBody;
    if (!tb) return;
    tb.innerHTML = CALIBER_DIFFS.map(function (d) {
      return '<tr><td>' + d[0] + '</td><td>' + esc(d[1]) + '</td><td>' + esc(d[2]) + '</td></tr>';
    }).join('');
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function dateTimeNow() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fileStamp() {
    var d = new Date();
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
  }

  function diffInputPaths(a, b) {
    var diffs = [];
    function walk(x, y, path) {
      if (x && typeof x === 'object') {
        var keys = {}, k;
        for (k in x) if (Object.prototype.hasOwnProperty.call(x, k)) keys[k] = 1;
        if (y && typeof y === 'object') for (k in y) if (Object.prototype.hasOwnProperty.call(y, k)) keys[k] = 1;
        Object.keys(keys).forEach(function (kk) {
          walk(x[kk], (y && typeof y === 'object') ? y[kk] : undefined, path ? path + '.' + kk : kk);
        });
      } else if (x !== y) {
        diffs.push(path);
      }
    }
    walk(a, b, '');
    return diffs;
  }
  function dataStatusText() {
    if (sameAsExample()) return '示例数据（未修改）';
    return '已修改 ' + diffInputPaths(state.input, EXAMPLE).length + ' 项参数';
  }

  var toastTimer = null;
  function showToast(msg, isErr) {
    var t = els.toast;
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' is-err' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  }

  function updateExportButtons() {
    var ok = !!state.result;
    ['btnExportDocx', 'btnExportXlsx', 'btnPrint'].forEach(function (id) {
      var b = els[id];
      if (!b) return;
      if (!b.getAttribute('data-title')) b.setAttribute('data-title', b.title || '');
      b.disabled = !ok;
      b.title = ok ? b.getAttribute('data-title') : '参数校验未通过，修正后可导出 / 打印';
    });
  }

  function downloadBytes(filename, bytes, mime) {
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 2500);
  }

  // ---- 明细表 HTML → 结构（单一数据源：Word / Excel / 打印共用） ----
  function cleanText(s) {
    return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
  }
  function thText(th) {
    var out = '';
    for (var i = 0; i < th.childNodes.length; i++) {
      var n = th.childNodes[i];
      if (n.nodeType === 1 && n.classList && n.classList.contains('th-sub')) {
        out += ' ' + (n.textContent || '');
      } else {
        out += n.textContent || '';
      }
    }
    return cleanText(out);
  }
  function parseTableEl(tbl) {
    var head = [];
    var trh = tbl.querySelector('thead tr');
    if (trh) {
      for (var i = 0; i < trh.children.length; i++) {
        var th = trh.children[i];
        head.push({ text: thText(th), align: th.classList.contains('num') ? 'right' : 'left' });
      }
    }
    var rows = [];
    var trs = tbl.querySelectorAll('tbody tr');
    for (var r = 0; r < trs.length; r++) {
      var tr = trs[r], cells = [];
      for (var c = 0; c < tr.children.length; c++) {
        var td = tr.children[c];
        cells.push({
          text: cleanText(td.textContent),
          cls: td.className || '',
          num: td.classList.contains('num')
        });
      }
      rows.push({ cls: tr.className || '', cells: cells });
    }
    return { head: head, rows: rows };
  }
  function parseTabHTML(html) {
    var doc = new DOMParser().parseFromString('<div id="__r">' + html + '</div>', 'text/html');
    var root = doc.getElementById('__r');
    var blocks = [];
    if (!root) return blocks;
    function pushNotes(block, p) {
      var parts = p.innerHTML.split(/<br\s*\/?>/i);
      for (var k = 0; k < parts.length; k++) {
        var tmp = doc.createElement('div');
        tmp.innerHTML = parts[k];
        var txt = cleanText(tmp.textContent);
        if (txt) block.notes.push(txt);
      }
    }
    function pushIndGrid(block, g) {
      var it = g.querySelector('.ind-title');
      var t = g.querySelector('table');
      if (t) block.tables.push({ subtitle: it ? cleanText(it.textContent) : '', table: parseTableEl(t) });
    }
    function collect(el, block) {
      for (var j = 0; j < el.children.length; j++) {
        var ch = el.children[j];
        if (ch.classList.contains('tbl-meta')) {
          var h4 = ch.querySelector('h4'), un = ch.querySelector('.tbl-unit');
          if (h4) block.title = cleanText(h4.textContent);
          if (un) block.unit = cleanText(un.textContent);
        } else if (ch.classList.contains('table-scroll')) {
          var t = ch.querySelector('table');
          if (t) block.tables.push({ subtitle: '', table: parseTableEl(t) });
        } else if (ch.classList.contains('ind-grid')) {
          pushIndGrid(block, ch);
        } else if (ch.classList.contains('tbl-note')) {
          pushNotes(block, ch);
        }
      }
    }
    for (var i = 0; i < root.children.length; i++) {
      var el = root.children[i];
      if (el.classList.contains('tbl')) {
        var blk = { title: '', unit: '', tables: [], notes: [] };
        blocks.push(blk);
        collect(el, blk);
      } else if (el.classList.contains('ind-grid')) {
        if (blocks.length) pushIndGrid(blocks[blocks.length - 1], el);
      } else if (el.classList.contains('tbl-note')) {
        if (blocks.length) pushNotes(blocks[blocks.length - 1], el);
      }
    }
    return blocks;
  }
  function parseNumericCell(text) {
    var t = String(text === null || text === undefined ? '' : text).replace(/\s+/g, '');
    if (!t || t === '—' || t === '-' || t === '−') return null;
    var m;
    if ((m = /^([+-]?\d+(?:\.\d+)?)%$/.exec(t))) {
      var decP = m[1].indexOf('.') >= 0 ? m[1].split('.')[1].length : 0;
      var pv = parseFloat(m[1]) / 100;
      if (!isFinite(pv)) return null;
      return { v: pv, fmt: decP > 2 ? 'pct4' : 'pct' };
    }
    // 指标值单元格可能带单位后缀（如「4,515.68 万元」「4.57 年」「36.31 倍」）：Excel 中仍存为数值（单位见指标名称/表头）
    if ((m = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:万元|年|倍)$/.exec(t))) {
      var uv = parseFloat((m[1] || '') + m[2].replace(/,/g, '') + (m[3] ? '.' + m[3] : ''));
      if (!isFinite(uv)) return null;
      return { v: uv, fmt: 'money' };
    }
    if ((m = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(t))) {
      var nv = parseFloat((m[1] || '') + m[2].replace(/,/g, '') + (m[3] ? '.' + m[3] : ''));
      if (!isFinite(nv)) return null;
      var decs = m[3] ? m[3].length : 0;
      if (decs > 2) return { v: nv, fmt: 'money4' };
      if (decs === 0) return { v: nv, fmt: 'int' };
      return { v: nv, fmt: 'money' };
    }
    return null;
  }

  // ---- Excel 工作簿（17 个工作表：评价汇总 / 附表1–12 / 敏感性分析 / 输入参数 / 说明） ----
  function dataRowCells(r) {
    return r.cells.map(function (c) {
      if (c.num) {
        var n = parseNumericCell(c.text);
        if (n) return { v: n.v, fmt: n.fmt };
      }
      return c.text;
    });
  }
  function detailSheet(name, key, R, overrideTitle) {
    var blocks = parseTabHTML(buildTab(key, R, 0));
    var rows = [];
    var firstTitle = overrideTitle || (blocks[0] && blocks[0].title) || name;
    rows.push({ kind: 'title', cells: [firstTitle] });
    rows.push({ kind: 'meta', cells: ['生成时间：' + dateTimeNow() + ' ｜ 数据状态：' + dataStatusText() + ' ｜ 金额单位：万元（表内另有标注除外）'] });
    var headerRow = -1;
    blocks.forEach(function (blk, bi) {
      if (bi > 0) rows.push({ kind: 'blank' });
      if (blocks.length > 1) rows.push({ kind: 'section', cells: [blk.title + (blk.unit ? '（' + blk.unit + '）' : '')] });
      blk.tables.forEach(function (t, ti) {
        if (blk.tables.length > 1) rows.push({ kind: 'section', cells: [t.subtitle || (ti === 0 ? '主表' : '续表')] });
        if (t.table.head.length) {
          if (headerRow < 0) headerRow = rows.length;
          rows.push({ kind: 'header', cells: t.table.head.map(function (h) { return h.text; }) });
        }
        t.table.rows.forEach(function (r) {
          rows.push({ kind: 'data', cls: r.cls, cells: dataRowCells(r) });
        });
      });
      blk.notes.forEach(function (n, ni) {
        rows.push({ kind: 'note', cells: [(ni === 0 ? '注：' : '') + n] });
      });
    });
    var single = blocks.length === 1 && blocks[0].tables.length === 1;
    return { name: name, rows: rows, freeze: (single && headerRow >= 0) ? headerRow + 1 : 0 };
  }

  function inputValCell(v, kind) {
    if (v === undefined || v === null) return '—';
    if (kind === 'pct' || kind === 'int' || kind === 'num') {
      if (typeof v !== 'number' || !isFinite(v)) return '—';
      return { v: v, fmt: kind === 'pct' ? 'pct' : (kind === 'int' ? 'int' : 'money') };
    }
    return String(v);
  }
  function collectInputRows() {
    var list = [];
    function push(cat, name, kind, curV, exV) {
      list.push({
        cat: cat, name: name,
        cur: inputValCell(curV, kind), ex: inputValCell(exV, kind),
        mod: curV === exV ? '否' : '是'
      });
    }
    SECTIONS.forEach(function (sec) {
      var cat = sec.idx + '、' + sec.title, first = true;
      function useCat() { var c = first ? cat : ''; first = false; return c; }
      sec.blocks.forEach(function (b) {
        if (b.dyn === 'loads') {
          var O = state.input.general.operationYears, B = state.input.general.constructionYears;
          for (var k = 0; k < O; k++) {
            push(useCat(), '生产负荷 第' + (B + 1 + k) + '年（%）', 'pct', state.input.general.loads[k], EXAMPLE.general.loads[k]);
          }
        } else if (b.dyn === 'shares') {
          var Bs = state.input.general.constructionYears;
          for (var i = 0; i < Bs; i++) {
            push(useCat(), '建设投资年度占比 第' + (i + 1) + '年（%）', 'pct', state.input.financing.investmentShares[i], EXAMPLE.financing.investmentShares[i]);
          }
        } else if (b.dyn === 'loans') {
          var Bl = state.input.general.constructionYears;
          for (var j = 0; j < Bl; j++) {
            push(useCat(), '建设期各年借款比例 第' + (j + 1) + '年（%）', 'pct', state.input.financing.loanShares[j], EXAMPLE.financing.loanShares[j]);
          }
        } else if (b.grid) {
          b.grid.forEach(function (f) {
            if (!f.path) return;
            if (f.kind === 'select') {
              var curV = getPath(f.path), exV = Engine.getByPath(EXAMPLE, f.path);
              function labOf(val) {
                var out = val;
                (f.options || []).forEach(function (o) { if (o[0] === val) out = o[1]; });
                return out;
              }
              list.push({ cat: useCat(), name: f.label, cur: String(labOf(curV)), ex: String(labOf(exV)), mod: curV === exV ? '否' : '是' });
            } else {
              push(useCat(), f.label, f.kind, getPath(f.path), Engine.getByPath(EXAMPLE, f.path));
            }
          });
        }
      });
    });
    return list;
  }
  function inputSheet() {
    var list = collectInputRows();
    var rows = [];
    rows.push({ kind: 'title', cells: ['输入参数（导出时左侧表单的当前值）'] });
    rows.push({ kind: 'meta', cells: ['生成时间：' + dateTimeNow() + ' ｜ 数据状态：' + dataStatusText() + ' ｜ 百分数按数值存储并显示为百分比'] });
    rows.push({ kind: 'header', cells: ['分类', '参数', '当前值', '示例值', '是否修改'] });
    list.forEach(function (it) {
      rows.push({ kind: 'data', cells: [it.cat, it.name, it.cur, it.ex, it.mod] });
    });
    return { name: '输入参数', rows: rows, freeze: 3, cols: [18, 34, 16, 16, 9] };
  }
  function notesSheet() {
    var rows = [];
    function sec(t) { rows.push({ kind: 'section', cells: [t] }); }
    function note(t) { rows.push({ kind: 'note', cells: [t] }); }
    rows.push({ kind: 'title', cells: ['导出说明'] });
    rows.push({ kind: 'meta', cells: ['生成时间：' + dateTimeNow() + ' ｜ 数据状态：' + dataStatusText()] });
    sec('一、工作簿内容');
    note('1. 评价汇总：经济数据与财务评价指标两张表（对应页面「评价汇总」标签页）。');
    note('2. 附表1～附表12：全部年份的明细报表（对应页面「年度明细表」各标签页；附表11-1、附表11-2 含指标计算块）。');
    note('3. 敏感性分析：全部投资·所得税后 NPV 对营业收入、经营成本、建设投资 ±δ 变动的敏感度系数与临界点。');
    note('4. 输入参数：导出时左侧表单中的全部参数（当前值与示例值对照，并标注是否修改）。');
    note('5. 说明：本页。');
    note('窗口冻结：单表结构的明细表（附表1～附表12 与敏感性分析，共 13 个工作表）冻结顶部 3 行（标题、元信息、表头）；「输入参数」冻结前 3 行；「评价汇总」、附表11-1、附表11-2（含多块内容）与「说明」不冻结。');
    sec('二、数据说明');
    note('金额单位为万元；金额、百分比、系数等按页面显示精度（金额与百分数 2 位小数、敏感度系数及 4 位小数百分数 4 位）以数值存储并设置对应显示格式；评价汇总中带「万元 / 年 / 倍」后缀的指标值同样以数值存储（单位见指标名称），均可直接排序、汇总或继续计算；分项与合计可能因显示舍入存在 ±0.01 级尾差，精确关系以未舍入计算（页面、Word 报告）为准；「—」表示该格无数据、不适用或为 0（见表下注释）。');
    note('特殊文字：「无法求解」= IRR 在 −99.99%～1000% 内无解（含无变号或根高于 1000% 的极端情形）；「计算期内未回收」= 累计净现金流量始终为负，回收期无解；「不适用」= 指标分母 ≤ 0（如 ICR/DSCR、无借款时的借款偿还期、基准 NPV ≤ 0 时的敏感度系数）。');
    note('IRR 求解口径：在 −99.99%～1000% 内扫描净现值变号区间并二分求根；现金流多次变号时可能存在多个根，取最小非负根并在页面与报告中提示；净现值始终不变号（如各期现金流全为非负）则视为无解。');
    note('页面、Word 报告与本工作簿均使用同一份当前参数与同一套计算模型实时生成；中间计算采用未舍入数据，显示值为四舍五入结果。');
    note('时点口径：现金流量表列 t 中，投资类支出按年初计入（t = 年份 − 1），经营类收支按年末计入（t = 年份），回收固定资产余值与流动资金在期末 t = N。');
    sec('三、与原工作簿的差异（均已核对并在对应附表脚注说明）');
    CALIBER_DIFFS.forEach(function (d) { note(d[0] + '. 【原】' + d[1] + '　【本系统】' + d[2]); });
    sec('四、案例声明');
    note('本算例为工程经济学课程教学案例（虚拟项目），仅用于财务评价方法的演示与练习，不构成对真实项目的投资结论或决策依据。');
    note('本系统为纯前端离线工具（HTML/CSS/JS），不加载外部资源、不上传数据、不保存历史方案；刷新页面即回到示例算例。');
    note('本工作簿由页面「导出 Excel 数据」按钮自动生成；完整文字报告见「导出 Word 报告」或「打印 / 导出 PDF」。');
    return { name: '说明', rows: rows, cols: [120] };
  }
  function buildWorkbook(R) {
    var sheets = [];
    sheets.push(detailSheet('评价汇总', 'summary', R, '投资项目财务评估报告 · 评价汇总'));
    TABS.forEach(function (tb) {
      if (tb.key === 'summary') return;
      sheets.push(detailSheet(tb.label, tb.key, R, null));
    });
    sheets.push(inputSheet());
    sheets.push(notesSheet());
    return { sheets: sheets };
  }

  // ---- Word 报告块 ----
  function parsedTableToDocxBlock(blk, t, ti) {
    var head = t.table.head;
    var n = head.length;
    var align = head.map(function (h) { return h.align; });
    var widths;
    if (n <= 3) widths = head.map(function (h, i) { return i === 0 ? 2.6 : 1.2; });
    else if (n === 4) widths = [0.6, 2.2, 1.5, 1.7];
    else widths = head.map(function (h, i) { return i === 0 ? 0.55 : (i === 1 ? 2.1 : 1.0); });
    var rows = t.table.rows.map(function (r) {
      var kind = 'data';
      if (/(^|\s)key-row(\s|$)/.test(r.cls)) kind = 'key';
      else if (/(^|\s)(major|subtotal-row)(\s|$)/.test(r.cls)) kind = 'sub';
      return { kind: kind, cells: r.cells.map(function (c) { return c.text; }) };
    });
    return {
      type: 'table',
      title: ti === 0 ? blk.title : (t.subtitle || blk.title),
      unit: ti === 0 ? blk.unit : '',
      head: head.map(function (h) { return h.text; }),
      rows: rows, align: align, widths: widths
    };
  }
  function buildReportBlocks(R) {
    var g = state.input.general;
    var s = R.summary, ind = R.ind, t1 = R.t1;
    var blocks = [];
    var i;
    blocks.push({ type: 'title', text: '投资项目财务评估报告' });
    blocks.push({ type: 'subtitle', text: '融资后财务分析 · 某新建工业项目（课程教学案例）' });
    blocks.push({ type: 'meta', text: '生成时间：' + dateTimeNow() + '　｜　数据状态：' + dataStatusText() + '　｜　金额单位：万元' });
    blocks.push({ type: 'meta', text: '计算期：建设期 ' + R.B + ' 年 + 运营期 ' + R.O + ' 年 = ' + R.N + ' 年　｜　基准收益率 ' + fmtPct(g.benchmarkRate) + '　｜　基准静态回收期 ' + fmt2(g.benchmarkPaybackStatic) + ' 年、基准动态回收期 ' + fmt2(g.benchmarkPaybackDynamic) + ' 年' });
    blocks.push({ type: 'meta', text: '本报告由《投资项目财务评估系统》依据当前参数实时计算生成；算例为课程教学案例（虚拟项目），不构成真实项目投资结论。' });

    // 一、评价结论
    blocks.push({ type: 'heading', level: 1, text: '一、评价结论' });
    var criteria = judgeCriteria(ind.all_post, g);
    var nFail = criteria.filter(function (c) { return !c.pass && !c.na; }).length;
    var nNa = criteria.filter(function (c) { return c.na; }).length;
    // 三态结论与页面 verdict 同口径
    var rState = nFail > 0 ? 'bad' : (nNa > 0 ? 'na' : 'ok');
    var rConcl = rState === 'ok' ? '项目在财务上可行。' : (rState === 'bad' ? '项目未达到基准要求。' : '项目无法完全判断。');
    var rConclColor = rState === 'ok' ? '0E7A55' : (rState === 'bad' ? 'B91C1C' : 'B45309');
    var rConclSub;
    if (rState === 'ok') rConclSub = '全部投资·所得税后 4 项基准判断全部满足。';
    else if (rState === 'bad') rConclSub = '共有 ' + nFail + ' 项基准判断未满足' + (nNa ? '、' + nNa + ' 项无法判断' : '') + '（见下表）。';
    else rConclSub = '全部投资·所得税后 4 项基准判断中，' + (4 - nNa) + ' 项满足、' + nNa + ' 项无法判断（见下表），不据此判定为可行或不可行。';
    blocks.push({
      type: 'para', size: 22,
      runs: [
        { t: '结论：', b: true },
        { t: rConcl, b: true, color: rConclColor },
        { t: rConclSub }
      ]
    });
    blocks.push({
      type: 'table', title: '基准判断（全部投资 · 所得税后）',
      head: ['判定项', '实际值', '结果'],
      rows: criteria.map(function (c) {
        return { kind: 'data', cells: [c.name, c.val, c.pass ? '满足' : (c.na ? '无法判断' : '不满足')] };
      }),
      align: ['left', 'right', 'center'], widths: [3.4, 1.7, 1.0]
    });
    var multi = [];
    [['all_pre', '全部投资·税前'], ['all_post', '全部投资·税后'], ['eq_pre', '资本金·税前'], ['eq_post', '资本金·税后']].forEach(function (pair) {
      var x = R.ind[pair[0]];
      if (x.irrMultiple) multi.push(pair[1] + ' ' + x.irrRoots.map(fmtPct).join(' / '));
    });
    if (multi.length) {
      blocks.push({ type: 'para', size: 19, runs: [{ t: '注意：', b: true, color: 'B45309' }, { t: 'IRR 存在多个解（' + multi.join('；') + '），已取最小非负根。', color: 'B45309' }] });
    }
    blocks.push({ type: 'para', runs: [{ t: '偿债能力：', b: true }, { t: debtAssessment(R).text }] });
    blocks.push({ type: 'para', text: '盈利能力、财务生存能力、盈亏平衡、敏感性与增值税留抵提示等其余解读见第三章「评价解读」；各指标的计算口径与特殊显示（不适用 / 计算期内未回收 / 无法求解）见第七章。' });

    // 二、主要财务评价指标
    blocks.push({ type: 'heading', level: 1, text: '二、主要财务评价指标' });
    var calRows = [['全部投资 · 所得税前', ind.all_pre], ['全部投资 · 所得税后', ind.all_post], ['项目资本金 · 所得税前', ind.eq_pre], ['项目资本金 · 所得税后', ind.eq_post]];
    blocks.push({
      type: 'table', title: '现金流量折现指标（四口径）', unit: '单位：万元 / % / 年',
      head: ['口径', '财务净现值 NPV', '财务内部收益率 IRR', '静态投资回收期', '动态投资回收期'],
      rows: calRows.map(function (d) {
        var x = d[1];
        return {
          kind: 'data',
          cells: [
            d[0], fmtMoney(x.npv),
            x.irr === null ? '无法求解' : fmtPct(x.irr) + (x.irrMultiple ? '（多解）' : ''),
            x.staticPayback === null ? '计算期内未回收' : fmt2(x.staticPayback) + ' 年',
            x.dynamicPayback === null ? '计算期内未回收' : fmt2(x.dynamicPayback) + ' 年'
          ]
        };
      }),
      align: ['left', 'right', 'right', 'right', 'right'], widths: [2.3, 1.4, 1.5, 1.3, 1.3],
      note: ['静态 / 动态投资回收期按年内均匀回收插值；「计算期内未回收」表示累计净现金流量始终为负；「无法求解」表示 IRR 在 −99.99%～1000% 内无解。']
    });
    blocks.push({
      type: 'table', title: '投资、收益与偿债指标', unit: '正常年为第 ' + R.normalYear + ' 年',
      head: ['指标', '指标值', '口径 / 基准'],
      rows: [
        { cells: ['项目总投资', fmtMoney(s.totalInvest) + ' 万元', '建设投资 ' + fmtMoney(t1.constructionInvest) + ' + 建设期利息 ' + fmtMoney(R.constructionInterest) + ' + 流动资金 ' + fmtMoney(s.wcTotal)] },
        { cells: ['项目资本金', fmtMoney(s.totalCapital) + ' 万元', '用于建设投资的资本金 + 用于流动资金的资本金'] },
        { cells: ['债务资金', fmtMoney(s.totalDebt) + ' 万元', '建设投资借款（含建设期利息）' + fmtMoney(R.longLoanTotal) + ' + 流动资金借款 ' + fmtMoney(s.wcLoanTotal)] },
        { cells: ['总投资收益率 ROI', s.roi === null ? '—' : fmtPct(s.roi), '正常年息税前利润 ÷ 项目总投资'] },
        { cells: ['资本金净利润率 ROE', s.roe === null ? '—' : fmtPct(s.roe), '正常年税后利润 ÷ 项目资本金'] },
        { cells: ['盈亏平衡点 BEP', s.bep === null ? '不适用' : fmtPct(s.bep), '正常年固定成本 ÷（营业收入 − 税金及附加 − 可变成本）'] },
        { cells: ['利息备付率 ICR', s.icr === null ? '不适用' : fmt2(s.icr) + ' 倍', '参考标准 ≥ 2'] },
        { cells: ['偿债备付率 DSCR', s.dscr === null ? '不适用' : fmt2(s.dscr) + ' 倍', '参考标准 ≥ 1.3'] },
        { cells: ['借款偿还期', s.repayPeriod === null ? '—' : fmt2(s.repayPeriod) + ' 年', s.repayPeriod === null ? '无建设投资借款与流动资金借款，不适用' : '运营期 ' + R.O + ' 年内还清'] }
      ].map(function (r) { return { kind: 'data', cells: r.cells }; }),
      align: ['left', 'right', 'left'], widths: [1.6, 1.3, 3.6]
    });

    // 三、评价解读（取自当前页面已渲染的解读，保证与页面同口径）
    blocks.push({ type: 'heading', level: 1, text: '三、评价解读' });
    var insNodes = els.insightsBox ? els.insightsBox.querySelectorAll('.insight') : [];
    if (insNodes.length) {
      for (i = 0; i < insNodes.length; i++) {
        var node = insNodes[i];
        var tEl = node.querySelector('.ins-body b');
        var pEl = node.querySelector('.ins-body p');
        var title = tEl ? cleanText(tEl.textContent) : '';
        var body = pEl ? cleanText(pEl.textContent) : '';
        if (!title && !body) continue;
        blocks.push({
          type: 'para', spaceAfter: 90,
          runs: [{ t: (i + 1) + '. ', b: true }, { t: title, b: true }, (body ? { t: '　' + body } : { t: '' })]
        });
      }
    }

    // 四、敏感性分析
    blocks.push({ type: 'heading', level: 1, text: '四、敏感性分析' });
    var sens = R.sensitivity;
    var dTxt = fmtPctPlain(sens.delta);
    var byKey = {};
    sens.rows.forEach(function (r) { byKey[r.key] = r; });
    var sensRows = [];
    var hasCoefW = sens.rows.some(function (r) { return r.coef !== null; });
    sens.order.forEach(function (k, idx) {
      var r = byKey[k];
      if (!r) return;
      var top = hasCoefW && idx === 0;
      sensRows.push({
        kind: top ? 'key' : 'data',
        cells: [
          String(idx + 1), r.label + (top ? '（最敏感）' : ''),
          fmtMoney(r.minus), fmtMoney(r.base), fmtMoney(r.plus),
          r.coef === null ? '不适用' : (r.coef >= 0 ? '+' : '') + r.coef.toFixed(4),
          r.critical === null || !isFinite(r.critical) ? '—' : (r.critical >= 0 ? '+' : '') + (r.critical * 100).toFixed(2) + '%'
        ]
      });
    });
    blocks.push({
      type: 'table', title: '敏感性分析表', unit: '指标：全部投资·所得税后 NPV（万元）；变动幅度 ±' + dTxt,
      head: ['排序', '因素', 'NPV（−' + dTxt + '）', 'NPV（基准）', 'NPV（+' + dTxt + '）', '敏感度系数 S', '临界点'],
      rows: sensRows, align: ['center', 'left', 'right', 'right', 'right', 'right', 'right'],
      widths: [0.5, 1.6, 1.1, 1.1, 1.1, 1.1, 0.9],
      note: [
        '敏感度系数 S = [NPV(+δ) − NPV(−δ)] ÷ NPV(0) ÷ (2δ)，S > 0 同向变动，|S| 越大越敏感；基准 NPV ≤ 0 时 S 不适用，此时按因素原始顺序列示、不标注“最敏感”。临界点 = −NPV(0) ÷ 斜率（线性近似），即使基准 NPV ≤ 0 也可计算。',
        '因素调整规则：建设投资 → 建筑工程单价、设备购置费、其他费用（土地征用费、开办费、专利技术使用费）同比例变动；营业收入 → 产品单价；经营成本 → 单位产品原材料成本、单位产品燃料动力成本、人均年工资福利费、修理费率同比例变动。'
      ]
    });

    // 五、评价汇总表
    blocks.push({ type: 'heading', level: 1, text: '五、评价汇总表', pageBreak: true });
    parseTabHTML(buildTab('summary', R, 0)).forEach(function (blk) {
      blk.tables.forEach(function (t, ti) { blocks.push(parsedTableToDocxBlock(blk, t, ti)); });
      blk.notes.forEach(function (n) { blocks.push({ type: 'para', text: '注：' + n, size: 16, color: '64748B', spaceAfter: 60 }); });
    });

    // 六、明细附表
    blocks.push({ type: 'heading', level: 1, text: '六、明细附表（附表 1～12，全部年份）', pageBreak: true });
    blocks.push({ type: 'para', text: '以下附表与页面「年度明细表」一致（全部年份，未作年份筛选）。金额单位：万元；百分数、回收期与倍数保留 2 位小数，敏感度系数保留 4 位；「—」表示无数据、不适用或为 0（视行而定，见表下注释）。', size: 19, color: '475569', spaceAfter: 100 });
    var detailKeys = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10', 't11_1', 't11_2', 't12'];
    detailKeys.forEach(function (key, ki) {
      parseTabHTML(buildTab(key, R, 0)).forEach(function (blk) {
        blk.tables.forEach(function (t, ti) {
          var tb = parsedTableToDocxBlock(blk, t, ti);
          if (ki > 0 && ti === 0) tb.pageBreakBefore = true;
          blocks.push(tb);
        });
        blk.notes.forEach(function (n) { blocks.push({ type: 'para', text: '注：' + n, size: 16, color: '64748B', spaceAfter: 50 }); });
      });
    });

    // 七、口径说明与原工作簿差异
    blocks.push({ type: 'heading', level: 1, text: '七、口径说明与原工作簿差异', pageBreak: true });
    blocks.push({ type: 'para', size: 20, text: '基本口径：按融资后财务评价口径复现课程案例；金额单位万元，显示保留 2 位小数，所有中间计算按未舍入数据进行。时点约定：计算期 N = 建设期 B + 运营期 O；t = 0 为建设起点（第 1 年初），t = k 为第 k 年末；投资类支出按年初计入（列 t = 年份 − 1），经营类收支按年末计入（列 t = 年份），回收固定资产余值与流动资金在期末 t = N。' });
    blocks.push({ type: 'para', size: 20, text: '主要规则：① 建设期利息按当年借款当年全年计息（与原工作簿一致，不采用按半年计息的惯例），逐年复利并计入长期借款本金；② 增值税 =（营业收入 − 外购原材料 − 外购燃料动力）× 税率 ÷（1 + 税率），算式为负时按 0 计（进项留抵结转，附加税随之为 0）；③ 所得税 = max（利润总额，0）× 所得税率；④ IRR 在 −99.99%～1000% 内扫描变号并二分求根：存在多个根时取最小非负根并提示，无变号（净现值始终同号）或根高于 1000% 的极端情形显示「无法求解」；计算期内累计净现金流量始终为负时回收期显示「计算期内未回收」；分母 ≤ 0 的指标显示「不适用」，无建设投资借款且无流动资金借款时借款偿还期显示「—」；⑤ 判定基准：全部投资·所得税后 NPV ≥ 0、IRR ≥ 基准收益率、静态 / 动态回收期 ≤ 各自基准；结果「无法求解 / 未回收」且计算期未超过对应基准时记为「无法判断」，此时 4 项中无不满足项则结论为「无法完全判断」；正常年 ICR ≥ 2、DSCR ≥ 1.3 仅作偿债能力参考提示。' });
    blocks.push({
      type: 'table', title: '与原工作簿的差异（均已核对并在对应附表脚注说明）',
      head: ['#', '原工作簿位置 / 问题', '本系统处理'],
      rows: CALIBER_DIFFS.map(function (d) { return { kind: 'data', cells: [String(d[0]), d[1], d[2]] }; }),
      align: ['center', 'left', 'left'], widths: [0.4, 3.3, 2.8], fontHalf: 15
    });

    // 八、编制说明
    blocks.push({ type: 'heading', level: 1, text: '八、编制说明' });
    [
      '本报告由《投资项目财务评估系统》基于当前输入参数实时计算生成，页面、Word 报告、Excel 数据表与 PDF 打印版使用同一数据版本。',
      '数据来源：课程案例工作簿《项目融资后财务分析报表—案例（最终稿820）.xls》的「基础数据」表（示例参数），并与《20261124.xls》《20261125（打印）.docx》核对一致。',
      '本算例为工程经济学课程教学案例（虚拟项目），仅用于财务评价方法的演示与练习，不构成对任何真实项目的投资结论或决策依据。',
      '系统为纯前端离线工具（HTML + CSS + JavaScript），不加载外部资源、不上传数据、不保存历史方案；刷新页面即回到示例算例。',
      '特殊显示约定：不适用（分母 ≤ 0 等）、计算期内未回收（回收期无解）、无法求解（IRR 在 −99.99%～1000% 内无解）；IRR 多解时提示并取最小非负根。图表（年度现金流量图、敏感性图）以网页与 PDF 打印版展示为准，本报告与 Excel 数据表提供结构化表格。'
    ].forEach(function (t) { blocks.push({ type: 'bullet', text: t, size: 19 }); });
    blocks.push({ type: 'para', text: '—— 报告完 ——', align: 'center', color: '64748B', size: 18, spaceBefore: 200 });

    return blocks;
  }

  function exportDocx() {
    if (!state.result) { showToast('当前参数校验未通过，无法导出', true); return; }
    if (!Exporter || !Exporter.buildDocx) { showToast('导出模块未加载，无法生成 Word 报告', true); return; }
    try {
      var bytes = Exporter.buildDocx(buildReportBlocks(state.result));
      var fn = '投资项目财务评估报告_' + fileStamp() + '.docx';
      downloadBytes(fn, bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      showToast('已生成 Word 报告：' + fn + '（' + (bytes.length / 1024).toFixed(1) + ' KB）');
    } catch (err) {
      showToast('导出 Word 失败：' + (err && err.message ? err.message : err), true);
    }
  }
  function exportXlsx() {
    if (!state.result) { showToast('当前参数校验未通过，无法导出', true); return; }
    if (!Exporter || !Exporter.buildXlsx) { showToast('导出模块未加载，无法生成 Excel 数据表', true); return; }
    try {
      var wb = buildWorkbook(state.result);
      var bytes = Exporter.buildXlsx(wb);
      var fn = '投资项目财务评估数据_' + fileStamp() + '.xlsx';
      downloadBytes(fn, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      showToast('已生成 Excel 数据表：' + fn + '（' + (bytes.length / 1024).toFixed(1) + ' KB，共 ' + wb.sheets.length + ' 个工作表）');
    } catch (err) {
      showToast('导出 Excel 失败：' + (err && err.message ? err.message : err), true);
    }
  }

  // ---- 打印 / 导出 PDF：生成完整打印报告（含全部附表） ----
  function chartCardHTML(id) {
    var src = document.getElementById(id);
    if (!src) return '';
    var c = src.cloneNode(true);
    var drop = c.querySelectorAll('.trial, .sel-wrap, .btn, .result-nav');
    for (var i = drop.length - 1; i >= 0; i--) if (drop[i].parentNode) drop[i].parentNode.removeChild(drop[i]);
    var withId = c.querySelectorAll('[id]');
    for (var j = 0; j < withId.length; j++) withId[j].removeAttribute('id');
    c.removeAttribute('id');
    return c.outerHTML;
  }
  // 打印宽表拆分：年份/时点列超过 13 列时，按“固定列（序号、项目、合计等）+ 最多 10 个年份/时点列”分为多个分片（续表），
  // 避免宽表在 A4 纵向打印时被压缩到不可读或溢出页宽。仅作用于打印报告 DOM（#printReport），不影响页面明细表与 Word / Excel 导出。
  var PRINT_MAX_PERIOD_COLS = 10;
  function splitWidePrintTables(host) {
    if (!host) return false;
    var tables = host.querySelectorAll('.pr-detail table.fin-table');
    var anySplit = false;
    for (var i = 0; i < tables.length; i++) {
      (function (tbl) {
        var theadRow = tbl.querySelector('thead tr');
        if (!theadRow) return;
        var ths = Array.prototype.slice.call(theadRow.children);
        var period = [], c;
        for (c = 0; c < ths.length; c++) {
          if (ths[c].hasAttribute('data-year') || ths[c].hasAttribute('data-t')) period.push(c);
        }
        if (period.length <= 13) return;
        var isFixed = [];
        for (c = 0; c < ths.length; c++) isFixed[c] = true;
        period.forEach(function (ci) { isFixed[ci] = false; });
        var chunks = [];
        for (var p = 0; p < period.length; p += PRINT_MAX_PERIOD_COLS) chunks.push(period.slice(p, p + PRINT_MAX_PERIOD_COLS));
        function lab(th) {
          var first = '';
          for (var k = 0; k < th.childNodes.length; k++) {
            if (th.childNodes[k].nodeType === 3) { first += th.childNodes[k].textContent; break; }
          }
          return cleanText(first || th.textContent);
        }
        function rangeText(idxs) {
          var a = lab(ths[idxs[0]]), b = lab(ths[idxs[idxs.length - 1]]);
          return idxs.length === 1 ? a : a + ' – ' + b;
        }
        var tblWrap = tbl.closest ? tbl.closest('.tbl') : null;
        var h4 = tblWrap ? tblWrap.querySelector('.tbl-meta h4') : null;
        var title = h4 ? cleanText(h4.textContent) : '明细表';
        var scroll = tbl.parentNode;
        var frag = document.createDocumentFragment();
        chunks.forEach(function (idxs, k) {
          var keep = [];
          for (var x = 0; x < ths.length; x++) keep[x] = isFixed[x];
          idxs.forEach(function (ci) { keep[ci] = true; });
          var clone = tbl.cloneNode(true);
          clone.classList.add('is-split');
          var trs = clone.querySelectorAll('tr');
          for (var r = 0; r < trs.length; r++) {
            var cells = trs[r].children;
            for (var j = cells.length - 1; j >= 0; j--) {
              if (j < ths.length && !keep[j]) trs[r].removeChild(cells[j]);
            }
          }
          var head = document.createElement('p');
          head.className = 'pseg-head';
          head.textContent = title + '（' + (k + 1) + '/' + chunks.length + '）' + rangeText(idxs);
          frag.appendChild(head);
          frag.appendChild(clone);
        });
        scroll.insertBefore(frag, tbl);
        scroll.removeChild(tbl);
        anySplit = true;
      })(tables[i]);
    }
    return anySplit;
  }
  function preparePrint() {
    var host = els.printReport;
    if (!host) return;
    var R = state.result;
    if (!R) {
      host.innerHTML = '<div class="pr-cover"><h1>投资项目财务评估报告</h1><p class="pr-meta">生成时间：' + dateTimeNow() + '</p></div>' +
        '<div class="pr-invalid">当前参数校验未通过，无法生成评估报告。请在页面修正参数（见错误提示）后再打印或导出。</div>';
      host.className = 'print-report';
      document.body.classList.add('print-ready');
      return;
    }
    var g = state.input.general;
    var html = '<div class="pr-cover"><h1>投资项目财务评估报告</h1>' +
      '<p class="pr-sub">融资后财务分析 · 某新建工业项目（课程教学案例）</p>' +
      '<p class="pr-meta">生成时间：' + dateTimeNow() + '　｜　数据状态：' + esc(dataStatusText()) + '　｜　金额单位：万元</p>' +
      '<p class="pr-meta">计算期：建设期 ' + R.B + ' 年 + 运营期 ' + R.O + ' 年 = ' + R.N + ' 年　｜　基准收益率 ' + fmtPct(g.benchmarkRate) + '　｜　基准静态回收期 ' + fmt2(g.benchmarkPaybackStatic) + ' 年、基准动态回收期 ' + fmt2(g.benchmarkPaybackDynamic) + ' 年</p>' +
      '<p class="pr-meta">本报告由《投资项目财务评估系统》依据当前参数实时计算生成；算例为课程教学案例（虚拟项目），不构成真实项目投资结论。</p></div>';
    html += '<section class="pr-sec">' + els.verdictBox.innerHTML + '</section>';
    html += '<section class="pr-sec">' + els.cardsBox.innerHTML + '</section>';
    html += '<section class="pr-sec">' + els.insightsBox.innerHTML + '</section>';
    html += '<section class="pr-sec">' + chartCardHTML('cfCard') + '</section>';
    html += '<section class="pr-sec">' + chartCardHTML('sensCard') + '</section>';
    html += '<section class="pr-sec pr-detail">';
    html += '<h2 class="pr-detail-title">评价汇总与明细附表（全部年份，不受页面标签页与年份筛选影响）</h2>';
    TABS.forEach(function (tb) {
      html += '<div class="pr-tab">' + buildTab(tb.key, R, 0) + '</div>';
    });
    html += '</section>';
    html += '<p class="pr-end">—— 报告完 ——<br>本报告由《投资项目财务评估系统》依据当前参数实时计算生成；算例为课程教学案例（虚拟项目），不构成真实项目投资结论。</p>';
    host.innerHTML = html;
    var split = splitWidePrintTables(host);
    host.className = 'print-report' + (R.N > 10 ? ' is-wide' : '') + (split ? ' has-split' : '');
    document.body.classList.add('print-ready');
  }

  // -------------------------------------------------------------------------
  // 事件绑定
  // -------------------------------------------------------------------------
  function onFormEdit(e) {
    var t = e.target;
    var path = t && t.getAttribute ? t.getAttribute('data-path') : null;
    if (!path) return;
    var kind = t.getAttribute('data-kind');
    if (kind === 'select') {
      setPath(path, t.value);
    } else {
      var num = parseNum(t.value);
      if (kind === 'pct') num = num / 100;
      setPath(path, num);
      if (path === 'general.constructionYears' || path === 'general.operationYears') {
        var g = state.input.general;
        if (isInt(g.constructionYears) && isInt(g.operationYears) &&
            g.constructionYears >= 1 && g.constructionYears <= 10 &&
            g.operationYears >= 1 && g.operationYears <= 30 &&
            g.constructionYears + g.operationYears <= 30) {
          Engine.syncArrayLengths(state.input);
          refreshDynBlocks();
        }
      }
    }
    evaluateNow();
  }

  function onFormBlur(e) {
    var t = e.target;
    var path = t && t.getAttribute ? t.getAttribute('data-path') : null;
    if (!path) return;
    var kind = t.getAttribute('data-kind');
    if (kind === 'select') return;
    var v = getPath(path);
    if (typeof v === 'number' && isFinite(v)) t.value = fmtInput(v, kind);
  }

  function resetToExample(scroll) {
    state.input = Engine.clone(EXAMPLE);
    state.errors = [];
    state.result = null;
    state.activeTab = 'summary';
    state.yearFilter = 0;
    state.filterN = 0;
    state.trial.factor = 'revenue';
    state.trial.pct = 0;
    els.caliberSelect.value = 'all_post';
    els.trialFactor.value = 'revenue';
    renderForm();
    syncTabs();
    evaluateNow();
    if (scroll) {
      els.inputPanel.scrollTop = 0;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function bindEvents() {
    els.inputForm.addEventListener('input', onFormEdit);
    els.inputForm.addEventListener('change', function (e) {
      if (e.target && e.target.tagName === 'SELECT') onFormEdit(e);
    });
    els.inputForm.addEventListener('focusout', onFormBlur);

    els.inputForm.addEventListener('click', function (e) {
      var no = e.target && e.target.closest ? e.target.closest('summary') : null;
      if (no) { /* details 默认展开/收起，无需处理 */ }
    });

    function onErrorLinkClick(e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-goto]') : null;
      if (!btn) return;
      gotoField(btn.getAttribute('data-goto'));
    }
    els.errorSummary.addEventListener('click', onErrorLinkClick);
    els.invalidState.addEventListener('click', onErrorLinkClick);

    els.btnReset.addEventListener('click', function () {
      if (!sameAsExample() && !window.confirm('当前参数已修改。恢复示例将放弃全部修改，把参数、评价摘要、图表和明细表一并恢复到初始示例算例，是否继续？')) return;
      resetToExample(true);
    });

    // 弹窗（口径说明 / 使用说明）：打开、关闭、Esc、点遮罩、Tab 焦点陷阱、焦点归还触发按钮
    function modalFocusables(modal) {
      var dlg = modal.querySelector('.modal-dialog') || modal;
      var nodes = dlg.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      var out = [];
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n.disabled || n.hidden) continue;
        if (n.getClientRects && n.getClientRects().length === 0) continue;
        out.push(n);
      }
      return out;
    }
    function openModal(modal, opener) {
      if (!modal || !modal.hidden) return;
      var active = opener || document.activeElement;
      modal._opener = (active && active !== document.body) ? active : null;
      modal.hidden = false;
      document.body.classList.add('modal-open');
      var closeBtn = modal.querySelector('.modal-close');
      if (closeBtn) closeBtn.focus();
    }
    function closeModal(modal) {
      if (!modal) return;
      modal.hidden = true;
      var anyOpen = (els.modalAbout && !els.modalAbout.hidden) || (els.modalHelp && !els.modalHelp.hidden);
      if (!anyOpen) document.body.classList.remove('modal-open');
      var opener = modal._opener || ((modal === els.modalHelp) ? els.btnHelp : els.btnAbout);
      modal._opener = null;
      if (opener && typeof opener.focus === 'function') opener.focus();
    }
    els.btnAbout.addEventListener('click', function () { openModal(els.modalAbout, els.btnAbout); });
    if (els.btnHelp) els.btnHelp.addEventListener('click', function () { openModal(els.modalHelp, els.btnHelp); });
    [els.modalAbout, els.modalHelp].forEach(function (m) {
      if (!m) return;
      m.addEventListener('click', function (e) {
        if (e.target === m || (e.target && e.target.closest && e.target.closest('[data-close]'))) closeModal(m);
      });
    });
    document.addEventListener('keydown', function (e) {
      var open = null;
      if (els.modalAbout && !els.modalAbout.hidden) open = els.modalAbout;
      else if (els.modalHelp && !els.modalHelp.hidden) open = els.modalHelp;
      if (!open) return;
      if (e.key === 'Escape') { e.preventDefault(); closeModal(open); return; }
      if (e.key !== 'Tab') return;
      var f = modalFocusables(open);
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (!open.contains(cur)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    });

    // 图表口径
    els.caliberSelect.addEventListener('change', function () {
      if (state.result) renderCharts(state.result);
    });

    // 结果区快捷导航
    els.resultNav.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-goto-sec]') : null;
      if (!b) return;
      var sec = document.getElementById(b.getAttribute('data-goto-sec'));
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // 导出 Word / Excel 与打印（PDF）完整报告
    els.btnPrint.addEventListener('click', function () {
      if (!state.result) return;
      preparePrint();
      window.print();
    });
    if (els.btnExportDocx) els.btnExportDocx.addEventListener('click', exportDocx);
    if (els.btnExportXlsx) els.btnExportXlsx.addEventListener('click', exportXlsx);
    window.addEventListener('beforeprint', preparePrint);

    // 单因素试算滑杆
    function trialSet(pct) {
      state.trial.pct = Math.max(-30, Math.min(30, Math.round(Number(pct) || 0)));
      if (state.result) renderTrial(state.result);
    }
    els.trialRange.addEventListener('input', function () { trialSet(els.trialRange.value); });
    els.trialFactor.addEventListener('change', function () {
      state.trial.factor = els.trialFactor.value;
      if (state.result) renderTrial(state.result);
    });
    els.trialMinus.addEventListener('click', function () { trialSet(state.trial.pct - 10); });
    els.trialPlus.addEventListener('click', function () { trialSet(state.trial.pct + 10); });
    els.trialReset.addEventListener('click', function () { trialSet(0); });
    els.trialApply.addEventListener('click', function () {
      if (els.trialApply.disabled || !state.result || state.trial.pct === 0) return;
      var cand = Engine.perturbInput(state.input, state.trial.factor, 1 + state.trial.pct / 100);
      if (!Engine.validate(cand).ok) return;
      state.input = cand;
      state.trial.pct = 0;
      renderForm();
      evaluateNow();
    });

    // 明细标签页（点击 + 键盘方向键，WAI-ARIA Tabs 手动激活模式）
    els.tabBar.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.tab') : null;
      if (!btn) return;
      if (activateTab(btn.getAttribute('data-tab'))) els.tabContent.scrollIntoView({ block: 'nearest' });
    });
    els.tabBar.addEventListener('keydown', function (e) {
      var btns = Array.prototype.slice.call(els.tabBar.querySelectorAll('.tab'));
      var idx = btns.indexOf(document.activeElement);
      if (idx < 0) return;
      var next = -1;
      if (e.key === 'ArrowRight') next = (idx + 1) % btns.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + btns.length) % btns.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = btns.length - 1;
      if (next < 0) return;
      e.preventDefault();
      var nb = btns[next];
      activateTab(nb.getAttribute('data-tab'));
      nb.focus();
      els.tabContent.scrollIntoView({ block: 'nearest' });
    });
    // 年份筛选
    els.yearFilter.addEventListener('change', function () {
      state.yearFilter = Number(els.yearFilter.value) || 0;
      if (state.result) renderDetail(state.result);
    });

    bindTipEvents();
  }

  // -------------------------------------------------------------------------
  // 启动
  // -------------------------------------------------------------------------
  function init() {
    cacheEls();
    buildTabBar();
    renderDiffTable();
    bindEvents();
    resetToExample(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
