/*
 * 投资项目财务评估系统 · 计算引擎（纯函数，不依赖 DOM）
 * ---------------------------------------------------------------------------
 * 口径：融资后财务分析（建设期利息、借款还本付息、所得税均计入）
 * 结构：复现课程案例工作簿 14 张报表 + 财务评价指标 + 敏感性分析
 * 约定：金额单位 万元；数组下标 = 项目年份 1..N；现金流量表数组下标 = 列 t (0..N)
 *       现金流时点沿用原表：投资类（建设投资、流动资金增加额）记当年年初 → 列 t = 年份-1；
 *                            经营类（收入、经营成本、税费、回收）记当年年末 → 列 t = 年份。
 * 导出：浏览器全局 FinEvalEngine；Node 下 module.exports。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  if (root) { root.FinEvalEngine = api; }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // -------------------------------------------------------------------------
  // 通用工具
  // -------------------------------------------------------------------------
  function zeros(n) {
    var a = new Array(n + 1);
    for (var i = 0; i <= n; i++) a[i] = 0;
    return a;
  }

  function clone(obj) {
    if (Array.isArray(obj)) return obj.map(clone);
    if (obj && typeof obj === 'object') {
      var out = {};
      for (var k in obj) { if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = clone(obj[k]); }
      return out;
    }
    return obj;
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // 保证数组长度：多余截断，不足用 fillValue 补齐（fillValue 为函数时按索引取值）
  function fitArray(arr, len, fillValue) {
    var a = Array.isArray(arr) ? arr.slice(0, len) : [];
    while (a.length < len) a.push(typeof fillValue === 'function' ? fillValue(a.length) : fillValue);
    return a;
  }

  // 参数年份数组长度跟随建设期 / 运营期（在修改年限时调用）
  function syncArrayLengths(input) {
    var B = Math.round(input.general.constructionYears);
    var O = Math.round(input.general.operationYears);
    if (!(B >= 1) || !(O >= 1)) return false;
    var loads = fitArray(input.general.loads, O, function (i) {
      var prev = input.general.loads && input.general.loads.length ? input.general.loads[input.general.loads.length - 1] : 1;
      return isNum(prev) ? prev : 1;
    });
    // 新增年份补 0：原各年占比保持不变、合计仍为 100%（新补年份默认不投资，由用户按需调整）
    var invS = fitArray(input.financing.investmentShares, B, function () {
      return 0;
    });
    var loanS = fitArray(input.financing.loanShares, B, function () {
      var prev = input.financing.loanShares && input.financing.loanShares.length ? input.financing.loanShares[input.financing.loanShares.length - 1] : 0.4;
      return isNum(prev) ? prev : 0.4;
    });
    input.general.loads = loads;
    input.financing.investmentShares = invS;
    input.financing.loanShares = loanS;
    return true;
  }

  // -------------------------------------------------------------------------
  // 输入校验：返回 { ok, errors: [{ path, message }] }
  // -------------------------------------------------------------------------
  var RULES = [
    ['general.constructionYears', '建设期', 'int', 1, 10],
    ['general.operationYears', '运营期', 'int', 1, 30],
    ['general.benchmarkRate', '基准收益率', 'rate', 0, 1],
    ['general.benchmarkPaybackStatic', '基准静态投资回收期', 'num', 0, 100],
    ['general.benchmarkPaybackDynamic', '基准动态投资回收期', 'num', 0, 100],
    ['investment.installRate', '安装费率', 'rate', 0, 1],
    ['investment.transportRate', '设备运杂费率', 'rate', 0, 1],
    ['investment.basicReserveRate', '基本预备费率', 'rate', 0, 1],
    ['investment.priceReserveRate', '涨价预备费率', 'rate', 0, 1],
    ['investment.building.mainQty', '主要项目工程量', 'num', 0, 1e12],
    ['investment.building.mainPrice', '主要项目建筑工程单价', 'num', 0, 1e12],
    ['investment.building.auxQty', '辅助项目工程量', 'num', 0, 1e12],
    ['investment.building.auxPrice', '辅助项目建筑工程单价', 'num', 0, 1e12],
    ['investment.equipment.main', '主要项目设备购置费', 'num', 0, 1e12],
    ['investment.equipment.aux', '辅助项目设备购置费', 'num', 0, 1e12],
    ['investment.other.land', '土地征用费', 'num', 0, 1e12],
    ['investment.other.startup', '开办费', 'num', 0, 1e12],
    ['investment.other.patent', '专利技术使用费', 'num', 0, 1e12],
    ['financing.longRate', '固定资产借款利率', 'rate', 0, 1],
    ['financing.wcLoanRatio', '流动资金借款比例', 'rate', 0, 1],
    ['financing.wcRate', '流动资金借款利率', 'rate', 0, 1],
    ['depreciation.buildingYears', '建筑工程折旧年限', 'int', 1, 100],
    ['depreciation.buildingSalvage', '建筑工程残值率', 'rate', 0, 0.999],
    ['depreciation.equipYears', '设备工程折旧年限', 'int', 1, 100],
    ['depreciation.equipSalvage', '设备工程残值率', 'rate', 0, 0.999],
    ['depreciation.landYears', '土地征用费折旧年限', 'int', 1, 100],
    ['depreciation.intangibleYears', '无形资产摊销年限', 'int', 1, 100],
    ['depreciation.otherAmortYears', '其他资产摊销年限', 'int', 1, 100],
    ['cost.designOutput', '年设计产量', 'num', 1e-9, 1e12],
    ['cost.unitMaterial', '单位产品外购原材料成本', 'num', 0, 1e12],
    ['cost.unitFuel', '单位产品外购燃料动力成本', 'num', 0, 1e12],
    ['cost.employees', '员工人数', 'num', 0, 1e12],
    ['cost.wagePerPerson', '人均年工资及福利费', 'num', 0, 1e12],
    ['cost.repairRate', '修理费率', 'rate', 0, 1],
    ['cost.otherCostRate', '其他费用综合费率', 'rate', 0, 1],
    ['cost.wcDays.receivable', '应收账款周转天数', 'num', 1e-9, 3600],
    ['cost.wcDays.material', '原材料周转天数', 'num', 1e-9, 3600],
    ['cost.wcDays.fuel', '燃料动力周转天数', 'num', 1e-9, 3600],
    ['cost.wcDays.wip', '在产品周转天数', 'num', 1e-9, 3600],
    ['cost.wcDays.finished', '产成品周转天数', 'num', 1e-9, 3600],
    ['cost.wcDays.cash', '现金周转天数', 'num', 1e-9, 3600],
    ['cost.wcDays.payable', '应付账款周转天数', 'num', 1e-9, 3600],
    ['revenueTax.productPrice', '产品单价', 'num', 0, 1e12],
    ['revenueTax.vatRate', '增值税率', 'rate', 0, 1],
    ['revenueTax.cityTaxRate', '城市维护建设税率', 'rate', 0, 1],
    ['revenueTax.eduSurchargeRate', '教育费附加税率', 'rate', 0, 1],
    ['revenueTax.incomeTaxRate', '所得税率', 'rate', 0, 1],
    ['revenueTax.surplusReserveRate', '盈余公积金比例', 'rate', 0, 1],
    ['revenueTax.surplusWelfareRate', '盈余公益金比例', 'rate', 0, 1]
  ];

  function getByPath(obj, path) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function validate(input) {
    var errors = [];
    function err(path, message) { errors.push({ path: path, message: message }); }

    RULES.forEach(function (rule) {
      var path = rule[0], name = rule[1], kind = rule[2], min = rule[3], max = rule[4];
      var v = getByPath(input, path);
      if (!isNum(v)) { err(path, '请输入有效数值'); return; }
      if (kind === 'int' && Math.abs(v - Math.round(v)) > 1e-9) { err(path, '应为整数'); return; }
      if (v < min || v > max) {
        var range = kind === 'rate' ? (min * 100) + '%～' + (max * 100) + '%' : min + '～' + max;
        err(path, (kind === 'int' ? '应为 ' + min + '～' + max + ' 的整数' : '应在 ' + range + ' 范围内'));
      }
    });

    var g = input.general || {};
    var B = g.constructionYears, O = g.operationYears;
    if (isNum(B) && isNum(O) && Math.abs(B - Math.round(B)) < 1e-9 && Math.abs(O - Math.round(O)) < 1e-9 && B + O > 30) {
      err('general.operationYears', '建设期与运营期之和不宜超过 30 年');
    }
    var loads = g.loads || [];
    if (isNum(O) && O >= 1 && Math.abs(O - Math.round(O)) < 1e-9) {
      if (loads.length !== Math.round(O)) {
        err('general.loads', '生产负荷年数应与运营期一致（' + Math.round(O) + ' 年）');
      }
      for (var k = 0; k < loads.length; k++) {
        var ld = loads[k];
        if (!isNum(ld)) err('general.loads.' + k, '请输入有效数值');
        else if (ld < 0 || ld > 1) err('general.loads.' + k, '生产负荷应在 0%～100% 之间');
      }
    }
    var fin = input.financing || {};
    if (isNum(B) && B >= 1 && Math.abs(B - Math.round(B)) < 1e-9) {
      var Bi = Math.round(B);
      var invS = fin.investmentShares || [], loanS = fin.loanShares || [];
      if (invS.length !== Bi) err('financing.investmentShares', '年度投资占比年数应与建设期一致（' + Bi + ' 年）');
      if (loanS.length !== Bi) err('financing.loanShares', '建设期借款比例年数应与建设期一致（' + Bi + ' 年）');
      var sum = 0, sumOk = true;
      for (var i = 0; i < invS.length; i++) {
        if (!isNum(invS[i]) || invS[i] < 0) { err('financing.investmentShares.' + i, '请输入不小于 0 的数值'); sumOk = false; }
        else sum += invS[i];
      }
      if (sumOk && invS.length && Math.abs(sum - 1) > 0.0005) {
        for (var i2 = 0; i2 < invS.length; i2++) {
          err('financing.investmentShares.' + i2, '各年建设投资占比之和应为 100%（当前 ' + (sum * 100).toFixed(1) + '%）');
        }
      }
      for (var j = 0; j < loanS.length; j++) {
        if (!isNum(loanS[j]) || loanS[j] < 0 || loanS[j] > 1) err('financing.loanShares.' + j, '借款比例应在 0%～100% 之间');
      }
    }
    if (!fin.repayMethod || ['equalPrincipal', 'equalPayment'].indexOf(fin.repayMethod) < 0) {
      err('financing.repayMethod', '请选择还款方式');
    }
    var rt = input.revenueTax || {};
    if (isNum(rt.surplusReserveRate) && isNum(rt.surplusWelfareRate) &&
        rt.surplusReserveRate + rt.surplusWelfareRate > 1 + 1e-9) {
      err('revenueTax.surplusWelfareRate', '盈余公积金与盈余公益金比例之和不应超过 100%');
    }
    var inv = input.investment || {};
    var ib = inv.building || {}, ie = inv.equipment || {}, io = inv.other || {};
    var invItems = [ib.mainQty, ib.mainPrice, ib.auxQty, ib.auxPrice, ie.main, ie.aux, io.land, io.startup, io.patent];
    if (invItems.every(isNum)) {
      var investBase = ib.mainQty * ib.mainPrice + ib.auxQty * ib.auxPrice + ie.main + ie.aux +
        io.land + io.startup + io.patent;
      if (investBase <= 0) err('investment.building.mainQty', '建设投资各项合计应大于 0，否则投资与收益类指标无意义');
    }
    var sens = input.sensitivity || {};
    if (!isNum(sens.delta) || sens.delta <= 0 || sens.delta > 0.5) {
      err('sensitivity.delta', '变动幅度应在 0%～50% 之间（不含 0）');
    }
    return { ok: errors.length === 0, errors: errors };
  }

  // -------------------------------------------------------------------------
  // 财务指标函数
  // -------------------------------------------------------------------------
  function npv(cf, rate) {
    var s = 0;
    for (var t = 0; t < cf.length; t++) s += cf[t] / Math.pow(1 + rate, t);
    return s;
  }

  // 内部收益率：扫描找根 + 二分精化；无解返回 null；多解时取最小非负根并给出全部根
  function irr(cf, lo, hi, n) {
    lo = lo === undefined ? -0.9999 : lo;
    hi = hi === undefined ? 10 : hi;
    n = n || 600;
    var hasPos = false, hasNeg = false, i;
    for (i = 0; i < cf.length; i++) { if (cf[i] > 0) hasPos = true; if (cf[i] < 0) hasNeg = true; }
    if (!hasPos || !hasNeg) return null;
    var grid = [], vals = [];
    for (i = 0; i <= n; i++) {
      var r = lo + (hi - lo) * i / n;
      grid.push(r);
      vals.push(npv(cf, r));
    }
    var roots = [];
    for (i = 0; i < n; i++) {
      var f0 = vals[i], f1 = vals[i + 1];
      if (Math.abs(f0) < 1e-12) { roots.push(grid[i]); continue; }
      if (f0 * f1 < 0) {
        var a = grid[i], b = grid[i + 1], fa = f0;
        for (var it = 0; it < 200; it++) {
          var m = (a + b) / 2, fm = npv(cf, m);
          if (fa * fm <= 0) { b = m; } else { a = m; fa = fm; }
          if (Math.abs(b - a) < 1e-14) break;
        }
        roots.push((a + b) / 2);
      }
    }
    var uniq = [];
    roots.sort(function (x, y) { return x - y; });
    roots.forEach(function (x) {
      if (!uniq.length || Math.abs(x - uniq[uniq.length - 1]) > 1e-6) uniq.push(x);
    });
    if (!uniq.length) return null;
    var pos = uniq.filter(function (x) { return x >= 0; });
    var chosen = pos.length ? pos[0] : uniq.reduce(function (best, x) { return Math.abs(x) < Math.abs(best) ? x : best; }, uniq[0]);
    return { value: chosen, multiple: uniq.length > 1, roots: uniq };
  }

  // 静态投资回收期（年）：累计净现金流量首次 ≥0 的时点，年内按均匀回收插值
  function payback(cf) {
    var cum = 0;
    for (var t = 0; t < cf.length; t++) {
      var prev = cum;
      cum += cf[t];
      if (cum >= -1e-12) {
        if (t === 0) return 0;
        if (prev < 0 && cf[t] > 0) return (t - 1) + (-prev) / cf[t];
        return t;
      }
    }
    return null;
  }

  function discountedPayback(cf, rate) {
    var dcf = cf.map(function (v, t) { return v / Math.pow(1 + rate, t); });
    return payback(dcf);
  }

  function indicator(cf, rate) {
    var ir = irr(cf);
    return {
      npv: npv(cf, rate),
      irr: ir ? ir.value : null,
      irrRoots: ir ? ir.roots : [],
      irrMultiple: ir ? ir.multiple : false,
      staticPayback: payback(cf),
      dynamicPayback: discountedPayback(cf, rate)
    };
  }

  // -------------------------------------------------------------------------
  // 主计算
  // -------------------------------------------------------------------------
  function computeCore(input) {
    var g = input.general, inv = input.investment, fin = input.financing, dep = input.depreciation,
        c = input.cost, rt = input.revenueTax, days = c.wcDays;
    var B = Math.round(g.constructionYears), O = Math.round(g.operationYears), N = B + O;
    var t, k;

    // ===== 附表1 建设投资估算表 =====
    var bldgItems = [inv.building.mainQty * inv.building.mainPrice, inv.building.auxQty * inv.building.auxPrice];
    var building = bldgItems[0] + bldgItems[1];
    var equipItems = [inv.equipment.main, inv.equipment.aux];
    var equipment = equipItems[0] + equipItems[1];
    var installItems = [
      equipItems[0] * (1 - inv.transportRate) * inv.installRate,
      equipItems[1] * (1 - inv.transportRate) * inv.installRate
    ];
    var install = installItems[0] + installItems[1];
    var engCost = building + equipment + install;
    var other = { land: inv.other.land, startup: inv.other.startup, patent: inv.other.patent };
    var otherTotal = other.land + other.startup + other.patent;
    var basicReserve = (engCost + otherTotal) * inv.basicReserveRate;
    var priceReserve = engCost * inv.priceReserveRate;
    var reserve = basicReserve + priceReserve;
    var constructionInvest = engCost + otherTotal + reserve;
    var t1 = {
      bldgItems: bldgItems, building: building, equipItems: equipItems, equipment: equipment,
      installItems: installItems, install: install, engCost: engCost, otherTotal: otherTotal,
      basicReserve: basicReserve, priceReserve: priceReserve, reserve: reserve,
      constructionInvest: constructionInvest
    };

    // ===== 附表4（建设期）：建设投资投放与建设期利息（复利、当年借款当年计息）=====
    var invYear = zeros(N), loanYear = zeros(N), cintYear = zeros(N);
    var capInvYear = zeros(N), debtYear = zeros(N);
    var balance = 0;
    for (t = 1; t <= B; t++) {
      invYear[t] = constructionInvest * fin.investmentShares[t - 1];
      loanYear[t] = invYear[t] * fin.loanShares[t - 1];
      cintYear[t] = (balance + loanYear[t]) * fin.longRate;
      capInvYear[t] = invYear[t] - loanYear[t];
      debtYear[t] = loanYear[t] + cintYear[t];
      balance += loanYear[t] + cintYear[t];
    }
    var constructionInterest = 0;
    for (t = 1; t <= B; t++) constructionInterest += cintYear[t];
    var longLoanTotal = balance;   // 建设期末长期借款本息和 = 借款本金 + 建设期利息（资本化）

    // ===== 附表5 固定资产折旧（平均年限法）=====
    var origBldg = building + reserve + constructionInterest;   // 建筑工程 + 预备费 + 建设期利息
    var origEquip = equipment + install;                        // 设备购置 + 安装工程
    var origLand = other.land;
    var fixedOrig = origBldg + origEquip + origLand;
    var intangibleOrig = other.patent, otherAssetOrig = other.startup;
    var depBldg = zeros(N), depEquip = zeros(N), depLand = zeros(N), depTotal = zeros(N);
    var netBldg = zeros(N), netEquip = zeros(N), netLand = zeros(N), fixedNet = zeros(N);
    var cumB = 0, cumE = 0, cumL = 0;
    for (k = 1; k <= O; k++) {
      t = B + k;
      var dB = k <= dep.buildingYears ? origBldg * (1 - dep.buildingSalvage) / dep.buildingYears : 0;
      var dE = k <= dep.equipYears ? origEquip * (1 - dep.equipSalvage) / dep.equipYears : 0;
      var dL = k <= dep.landYears ? origLand / dep.landYears : 0;
      depBldg[t] = dB; depEquip[t] = dE; depLand[t] = dL;
      depTotal[t] = dB + dE + dL;
      cumB += dB; cumE += dE; cumL += dL;
      netBldg[t] = origBldg - cumB;
      netEquip[t] = origEquip - cumE;
      netLand[t] = origLand - cumL;
      fixedNet[t] = netBldg[t] + netEquip[t] + netLand[t];
    }

    // ===== 附表6 无形资产及其他资产摊销 =====
    var amortIntan = zeros(N), amortOther = zeros(N), amortTotal = zeros(N);
    var netIntan = zeros(N), netOther = zeros(N), intanOtherNet = zeros(N);
    var perIntan = intangibleOrig / dep.intangibleYears;
    var perOther = otherAssetOrig / dep.otherAmortYears;
    for (k = 1; k <= O; k++) {
      t = B + k;
      amortIntan[t] = k <= dep.intangibleYears ? perIntan : 0;
      amortOther[t] = k <= dep.otherAmortYears ? perOther : 0;
      amortTotal[t] = amortIntan[t] + amortOther[t];
      // 净值 = 原值 − 每年摊销额 × 已摊年数（摊销期满后保持 0，不回升）
      netIntan[t] = intangibleOrig - perIntan * Math.min(k, dep.intangibleYears);
      netOther[t] = otherAssetOrig - perOther * Math.min(k, dep.otherAmortYears);
      intanOtherNet[t] = netIntan[t] + netOther[t];
    }

    // ===== 附表3 长期借款还本付息（还款期 = 运营期 O 年）=====
    var ltBegin = zeros(N), ltRepay = zeros(N), ltPayInt = zeros(N), ltEnd = zeros(N);
    balance = longLoanTotal;
    if (fin.repayMethod === 'equalPayment' && fin.longRate > 0) {
      var iRate = fin.longRate;
      var factor = Math.pow(1 + iRate, O);
      var annuity = longLoanTotal * iRate * factor / (factor - 1);
      for (k = 1; k <= O; k++) {
        t = B + k;
        ltBegin[t] = balance;
        ltPayInt[t] = balance * iRate;
        ltRepay[t] = k < O ? annuity - ltPayInt[t] : balance;
        balance -= ltRepay[t];
        ltEnd[t] = Math.abs(balance) < 1e-9 ? 0 : balance;
      }
    } else {
      var each = O > 0 ? longLoanTotal / O : 0;
      for (k = 1; k <= O; k++) {
        t = B + k;
        ltBegin[t] = balance;
        ltPayInt[t] = balance * fin.longRate;
        ltRepay[t] = each;
        balance -= each;
        ltEnd[t] = Math.abs(balance) < 1e-9 ? 0 : balance;
      }
    }
    for (t = 1; t < B; t++) {
      var e = 0;
      for (var tt = 1; tt <= t; tt++) e += loanYear[tt] + cintYear[tt];
      ltEnd[t] = e;
    }
    ltEnd[B] = longLoanTotal;

    // ===== 运营期：成本、收入、税金、流动资金、损益（附表 2/7/8/9 与附表3指标行）=====
    var a = {};
    ['rawMat', 'fuel', 'wages', 'repair', 'otherCost', 'opCost',
     'revenue', 'vat', 'cityTax', 'eduSurcharge', 'taxSurcharge',
     'wcReceivable', 'wcInventory', 'wcMaterial', 'wcFuel', 'wcWip', 'wcFinished', 'wcCash',
     'wcCurrentAssets', 'wcPayable', 'wcCurrentLiab', 'wc', 'wcInc', 'wcLoan', 'wcInterest',
     'ltInterest', 'totalInterest', 'totalCost', 'fixedCost', 'varCost',
     'profitTotal', 'incomeTax', 'afterTax', 'surplusReserve', 'surplusWelfare',
     'undistributed', 'cumUndistributed', 'bep'].forEach(function (name) { a[name] = zeros(N); });
    var prevWc = 0, prevUnd = 0;
    for (k = 1; k <= O; k++) {
      t = B + k;
      var load = g.loads[k - 1];
      a.rawMat[t] = c.designOutput * c.unitMaterial * load;
      a.fuel[t] = c.designOutput * c.unitFuel * load;
      a.wages[t] = c.employees * c.wagePerPerson * load;
      a.repair[t] = depTotal[t] * c.repairRate;
      a.otherCost[t] = (a.rawMat[t] + a.fuel[t] + a.wages[t]) * c.otherCostRate;
      a.opCost[t] = a.rawMat[t] + a.fuel[t] + a.wages[t] + a.repair[t] + a.otherCost[t];

      a.revenue[t] = c.designOutput * rt.productPrice * load;
      // 应纳增值税不为负：销项不足抵扣进项（算式为负）时按 0 计，差额留抵结转；附加税随之为 0
      a.vat[t] = Math.max(0, (a.revenue[t] - a.rawMat[t] - a.fuel[t]) * rt.vatRate / (1 + rt.vatRate));
      a.cityTax[t] = a.vat[t] * rt.cityTaxRate;
      a.eduSurcharge[t] = a.vat[t] * rt.eduSurchargeRate;
      a.taxSurcharge[t] = a.vat[t] + a.cityTax[t] + a.eduSurcharge[t];

      a.wcReceivable[t] = a.opCost[t] / (360 / days.receivable);
      a.wcMaterial[t] = a.rawMat[t] / (360 / days.material);
      a.wcFuel[t] = a.fuel[t] / (360 / days.fuel);
      a.wcWip[t] = (a.rawMat[t] + a.fuel[t] + a.wages[t] + a.repair[t] + a.otherCost[t]) / (360 / days.wip);
      a.wcFinished[t] = a.opCost[t] / (360 / days.finished);
      a.wcInventory[t] = a.wcMaterial[t] + a.wcFuel[t] + a.wcWip[t] + a.wcFinished[t];
      a.wcCash[t] = (a.wages[t] + a.otherCost[t]) / (360 / days.cash);
      a.wcCurrentAssets[t] = a.wcReceivable[t] + a.wcInventory[t] + a.wcCash[t];
      a.wcPayable[t] = (a.rawMat[t] + a.fuel[t]) / (360 / days.payable);
      a.wcCurrentLiab[t] = a.wcPayable[t];
      a.wc[t] = a.wcCurrentAssets[t] - a.wcCurrentLiab[t];
      a.wcInc[t] = a.wc[t] - prevWc;
      prevWc = a.wc[t];
      a.wcLoan[t] = a.wcInc[t] * fin.wcLoanRatio;
      a.wcInterest[t] = a.wc[t] * fin.wcLoanRatio * fin.wcRate;

      a.ltInterest[t] = ltPayInt[t];
      a.totalInterest[t] = a.ltInterest[t] + a.wcInterest[t];
      a.totalCost[t] = a.rawMat[t] + a.fuel[t] + a.wages[t] + a.repair[t] + depTotal[t]
        + amortTotal[t] + a.totalInterest[t] + a.otherCost[t];
      a.fixedCost[t] = a.repair[t] + depTotal[t] + amortTotal[t] + a.totalInterest[t];
      a.varCost[t] = a.totalCost[t] - a.fixedCost[t];

      a.profitTotal[t] = a.revenue[t] - a.taxSurcharge[t] - a.totalCost[t];
      a.incomeTax[t] = Math.max(0, a.profitTotal[t]) * rt.incomeTaxRate;
      a.afterTax[t] = a.profitTotal[t] - a.incomeTax[t];
      a.surplusReserve[t] = a.afterTax[t] > 0 ? a.afterTax[t] * rt.surplusReserveRate : 0;
      a.surplusWelfare[t] = a.afterTax[t] > 0 ? a.afterTax[t] * rt.surplusWelfareRate : 0;
      a.undistributed[t] = a.afterTax[t] - a.surplusReserve[t] - a.surplusWelfare[t];
      prevUnd += a.undistributed[t];
      a.cumUndistributed[t] = prevUnd;

      var denom = a.revenue[t] - a.taxSurcharge[t] - a.varCost[t];
      a.bep[t] = denom > 0 ? a.fixedCost[t] / denom : null;
    }

    // ===== 附表4 运营期资金筹措 =====
    var capWcYear = zeros(N), capYear = zeros(N), totalFundsYear = zeros(N);
    for (t = 1; t <= N; t++) {
      if (t <= B) { capYear[t] = capInvYear[t]; }
      else {
        capWcYear[t] = a.wcInc[t] - a.wcLoan[t];
        capYear[t] = capWcYear[t];
      }
      totalFundsYear[t] = invYear[t] + cintYear[t] + a.wcInc[t];
    }

    // ===== 附表10 资金来源与运用 =====
    var srcKeys = ['profit', 'dep', 'amort', 'lt', 'wcloan', 'own', 'recFa', 'recWc'];
    var useKeys = ['inv', 'cint', 'wc', 'tax', 'repay'];
    var src = {}, use = {};
    srcKeys.forEach(function (kk) { src[kk] = zeros(N); });
    useKeys.forEach(function (kk) { use[kk] = zeros(N); });
    var srcTotal = zeros(N), useTotal = zeros(N), surplus = zeros(N), cumSurplus = zeros(N);
    var recFa = fixedNet[N], recWc = a.wc[N];
    for (t = 1; t <= N; t++) {
      src.profit[t] = a.profitTotal[t];
      src.dep[t] = depTotal[t];
      src.amort[t] = amortTotal[t];
      src.lt[t] = debtYear[t];
      src.wcloan[t] = a.wcLoan[t];
      src.own[t] = capYear[t];
      if (t === N) { src.recFa[t] = recFa; src.recWc[t] = recWc; }
      srcTotal[t] = src.profit[t] + src.dep[t] + src.amort[t] + src.lt[t] + src.wcloan[t]
        + src.own[t] + src.recFa[t] + src.recWc[t];
      use.inv[t] = invYear[t];
      use.cint[t] = cintYear[t];
      use.wc[t] = a.wcInc[t];
      use.tax[t] = a.incomeTax[t];
      use.repay[t] = ltRepay[t];
      useTotal[t] = use.inv[t] + use.cint[t] + use.wc[t] + use.tax[t] + use.repay[t];
      surplus[t] = srcTotal[t] - useTotal[t];
      cumSurplus[t] = surplus[t] + (t > 1 ? cumSurplus[t - 1] : 0);
    }

    // ===== 附表11-1 全部投资现金流量表（列 t=0..N）=====
    function cfZeros() { return new Array(N + 1).fill(0); }
    var c1 = {
      inflow: cfZeros(), revenue: cfZeros(), recFa: cfZeros(), recWc: cfZeros(),
      outflow: cfZeros(), inv: cfZeros(), wc: cfZeros(), op: cfZeros(), tax: cfZeros(), itax: cfZeros(),
      ncf: cfZeros(), cum: cfZeros(), pre: cfZeros(), preCum: cfZeros()
    };
    for (t = 0; t <= N; t++) {
      if (t >= B + 1 && t <= N) {
        c1.revenue[t] = a.revenue[t];
        c1.op[t] = a.opCost[t];
        c1.tax[t] = a.taxSurcharge[t];
        c1.itax[t] = a.incomeTax[t];
      }
      if (t === N) { c1.recFa[t] = recFa; c1.recWc[t] = recWc; }
      c1.inflow[t] = c1.revenue[t] + c1.recFa[t] + c1.recWc[t];
      if (t + 1 <= B) c1.inv[t] = invYear[t + 1];                       // 投资类：列 t = 年份-1
      if (t + 1 >= B + 1 && t + 1 <= N) c1.wc[t] = a.wcInc[t + 1];
      c1.outflow[t] = c1.inv[t] + c1.wc[t] + c1.op[t] + c1.tax[t] + c1.itax[t];
      c1.ncf[t] = c1.inflow[t] - c1.outflow[t];
      c1.pre[t] = c1.ncf[t] + c1.itax[t];
    }
    for (t = 0; t <= N; t++) {
      c1.cum[t] = c1.ncf[t] + (t > 0 ? c1.cum[t - 1] : 0);
      c1.preCum[t] = c1.pre[t] + (t > 0 ? c1.preCum[t - 1] : 0);
    }

    // ===== 附表11-2 项目资本金现金流量表（列 t=0..N）=====
    var c2 = {
      inflow: cfZeros(), revenue: cfZeros(), recFa: cfZeros(), recWc: cfZeros(),
      outflow: cfZeros(), own: cfZeros(), repay: cfZeros(), interest: cfZeros(),
      op: cfZeros(), tax: cfZeros(), itax: cfZeros(),
      ncf: cfZeros(), cum: cfZeros(), pre: cfZeros(), preCum: cfZeros()
    };
    for (t = 0; t <= N; t++) {
      if (t >= B + 1 && t <= N) {
        c2.revenue[t] = a.revenue[t];
        c2.repay[t] = ltRepay[t];
        c2.interest[t] = a.totalInterest[t];
        c2.op[t] = a.opCost[t];
        c2.tax[t] = a.taxSurcharge[t];
        c2.itax[t] = a.incomeTax[t];
      }
      if (t === N) { c2.recFa[t] = recFa; c2.recWc[t] = recWc; }
      c2.inflow[t] = c2.revenue[t] + c2.recFa[t] + c2.recWc[t];
      if (t + 1 <= N) c2.own[t] = capYear[t + 1];                        // 资本金投入：列 t = 年份-1
      c2.outflow[t] = c2.own[t] + c2.repay[t] + c2.interest[t] + c2.op[t] + c2.tax[t] + c2.itax[t];
      c2.ncf[t] = c2.inflow[t] - c2.outflow[t];
      c2.pre[t] = c2.ncf[t] + c2.itax[t];
    }
    for (t = 0; t <= N; t++) {
      c2.cum[t] = c2.ncf[t] + (t > 0 ? c2.cum[t - 1] : 0);
      c2.preCum[t] = c2.pre[t] + (t > 0 ? c2.preCum[t - 1] : 0);
    }

    // ===== 附表12 资产负债表 =====
    var bs = {};
    ['curAssets', 'receivable', 'inventory', 'cash', 'cumSurplus', 'faNet', 'iaNet', 'cip',
     'totalAssets', 'curLiab', 'payable', 'wcloan', 'ltLoan', 'equity',
     'capCum', 'resCum', 'welCum', 'undCum', 'totalLE', 'debtRatio', 'currentRatio', 'quickRatio']
      .forEach(function (name) { bs[name] = zeros(N); });
    var cipCum = 0;
    for (t = 1; t <= N; t++) {
      if (t <= B) { cipCum += totalFundsYear[t]; bs.cip[t] = cipCum; }
      bs.receivable[t] = a.wcReceivable[t];
      bs.inventory[t] = a.wcInventory[t];
      bs.cash[t] = a.wcCash[t];
      bs.cumSurplus[t] = cumSurplus[t];
      bs.curAssets[t] = bs.receivable[t] + bs.inventory[t] + bs.cash[t] + bs.cumSurplus[t];
      bs.faNet[t] = fixedNet[t];
      bs.iaNet[t] = intanOtherNet[t];
      bs.totalAssets[t] = bs.curAssets[t] + bs.faNet[t] + bs.iaNet[t] + bs.cip[t];
      if (t === N) bs.totalAssets[t] -= (recFa + recWc);   // 年末回收后扣减（与原表口径一致）
      bs.payable[t] = a.wcPayable[t];
      bs.wcloan[t] = t > B ? a.wc[t] * fin.wcLoanRatio : 0;
      bs.curLiab[t] = bs.payable[t] + bs.wcloan[t];
      bs.ltLoan[t] = ltEnd[t];
      bs.capCum[t] = capYear[t] + (t > 1 ? bs.capCum[t - 1] : 0);
      bs.resCum[t] = a.surplusReserve[t] + (t > 1 ? bs.resCum[t - 1] : 0);
      bs.welCum[t] = a.surplusWelfare[t] + (t > 1 ? bs.welCum[t - 1] : 0);
      bs.undCum[t] = a.cumUndistributed[t];
      bs.equity[t] = bs.capCum[t] + bs.resCum[t] + bs.welCum[t] + bs.undCum[t];
      bs.totalLE[t] = bs.curLiab[t] + bs.ltLoan[t] + bs.equity[t];
      if (t > B) {
        bs.debtRatio[t] = (bs.curLiab[t] + bs.ltLoan[t]) / bs.totalAssets[t];
        if (bs.curLiab[t] > 0) {
          bs.currentRatio[t] = bs.curAssets[t] / bs.curLiab[t];
          bs.quickRatio[t] = (bs.curAssets[t] - bs.inventory[t]) / bs.curLiab[t];
        }
      }
    }

    // ===== 附表3 指标行：利息备付率 / 偿债备付率 =====
    var icr = zeros(N), dscr = zeros(N);
    for (t = B + 1; t <= N; t++) {
      icr[t] = a.totalInterest[t] > 0 ? (a.profitTotal[t] + a.totalInterest[t]) / a.totalInterest[t] : null;
      var ds = ltRepay[t] + a.totalInterest[t];
      dscr[t] = ds > 0 ? (a.afterTax[t] + depTotal[t] + amortTotal[t] + a.totalInterest[t]) / ds : null;
    }

    // ===== 财务评价指标 =====
    var ind = {
      all_pre: indicator(c1.pre, g.benchmarkRate),
      all_post: indicator(c1.ncf, g.benchmarkRate),
      eq_pre: indicator(c2.pre, g.benchmarkRate),
      eq_post: indicator(c2.ncf, g.benchmarkRate)
    };

    // 正常年：首个达产年（生产负荷 = 100%）；若无，取最后一年
    var normalK = O;
    for (k = 1; k <= O; k++) { if (Math.abs(g.loads[k - 1] - 1) < 1e-9) { normalK = k; break; } }
    var normalYear = B + normalK;
    var totalInvest = constructionInvest + constructionInterest + a.wc[N];
    var totalCapital = 0, totalDebtWc = 0;
    for (t = 1; t <= N; t++) { totalCapital += capYear[t]; totalDebtWc += a.wcLoan[t]; }
    var totalDebt = 0, totalBorrowBuild = 0;
    for (t = 1; t <= B; t++) { totalDebt += debtYear[t]; totalBorrowBuild += loanYear[t]; }
    totalDebt += totalDebtWc;
    var hasDebt = totalBorrowBuild + totalDebtWc > 1e-9;
    var ebitN = a.profitTotal[normalYear] + a.totalInterest[normalYear];

    // 合计（运营期各年之和）
    function sumOp(arr) { var s = 0; for (var tt = B + 1; tt <= N; tt++) s += (arr[tt] || 0); return s; }
    var totals = {
      revenue: sumOp(a.revenue), vat: sumOp(a.vat), cityTax: sumOp(a.cityTax), eduSurcharge: sumOp(a.eduSurcharge),
      taxSurcharge: sumOp(a.taxSurcharge), totalCost: sumOp(a.totalCost), fixedCost: sumOp(a.fixedCost),
      varCost: sumOp(a.varCost), opCost: sumOp(a.opCost), profitTotal: sumOp(a.profitTotal),
      incomeTax: sumOp(a.incomeTax), afterTax: sumOp(a.afterTax), surplusReserve: sumOp(a.surplusReserve),
      surplusWelfare: sumOp(a.surplusWelfare), rawMat: sumOp(a.rawMat), fuel: sumOp(a.fuel),
      wages: sumOp(a.wages), repair: sumOp(a.repair), otherCost: sumOp(a.otherCost),
      totalInterest: sumOp(a.totalInterest), depTotal: sumOp(depTotal), amortTotal: sumOp(amortTotal),
      cumSurplus: cumSurplus[N], srcTotal: sumOp(srcTotal), useTotal: sumOp(useTotal), surplus: sumOp(surplus)
    };
    // 资产负债表恒等校验（浮点容差）
    var balanceOk = true;
    for (t = 1; t <= N; t++) {
      if (Math.abs(bs.totalAssets[t] - bs.totalLE[t]) > 1e-6 * Math.max(1, Math.abs(bs.totalAssets[t]))) balanceOk = false;
    }

    var R = {
      B: B, O: O, N: N,
      opYears: (function () { var arr = []; for (var q = B + 1; q <= N; q++) arr.push(q); return arr; })(),
      normalYear: normalYear,
      t1: t1,
      invYear: invYear, loanYear: loanYear, cintYear: cintYear, capInvYear: capInvYear, debtYear: debtYear,
      capYear: capYear, capWcYear: capWcYear, totalFundsYear: totalFundsYear, debtWcYear: (function () {
        var d = zeros(N); for (var q = B + 1; q <= N; q++) d[q] = a.wcLoan[q]; return d;
      })(),
      constructionInterest: constructionInterest, longLoanTotal: longLoanTotal,
      ltBegin: ltBegin, ltRepay: ltRepay, ltPayInt: ltPayInt, ltEnd: ltEnd,
      origBldg: origBldg, origEquip: origEquip, origLand: origLand, fixedOrig: fixedOrig,
      intangibleOrig: intangibleOrig, otherAssetOrig: otherAssetOrig,
      depBldg: depBldg, depEquip: depEquip, depLand: depLand, depTotal: depTotal,
      netBldg: netBldg, netEquip: netEquip, netLand: netLand, fixedNet: fixedNet,
      amortIntan: amortIntan, amortOther: amortOther, amortTotal: amortTotal,
      netIntan: netIntan, netOther: netOther, intanOtherNet: intanOtherNet,
      a: a, src: src, use: use, srcTotal: srcTotal, useTotal: useTotal, surplus: surplus, cumSurplus: cumSurplus,
      c1: c1, c2: c2, bs: bs, icr: icr, dscr: dscr, ind: ind,
      totals: totals, balanceOk: balanceOk,
      recFa: recFa, recWc: recWc,
      summary: {
        normalYear: normalYear,
        totalInvest: totalInvest, totalCapital: totalCapital, totalDebt: totalDebt, wcTotal: a.wc[N],
        totalBorrowBuild: totalBorrowBuild,
        wcLoanTotal: totalDebtWc,
        roi: totalInvest > 0 ? ebitN / totalInvest : null,
        roe: totalCapital > 0 ? a.afterTax[normalYear] / totalCapital : null,
        icr: icr[normalYear], dscr: dscr[normalYear], bep: a.bep[normalYear],
        // 无建设期借款且无流动资金借款时，借款偿还期不适用
        repayPeriod: hasDebt ? O : null
      }
    };

    return R;
  }

  // -------------------------------------------------------------------------
  // 敏感性分析：默认指标 = 全部投资所得税后净现值（NPV）
  // 因素调整规则（与页面“口径说明”一致）：
  //   建设投资 ±δ：建筑工程单价、设备购置费、其他费用（土地/开办/专利）同比例 ×(1±δ)
  //   营业收入 ±δ：产品单价 ×(1±δ)
  //   经营成本 ±δ：单位原材料成本、单位燃料动力成本、人均年工资福利、修理费率 ×(1±δ)
  // 敏感度系数 S = [NPV(+δ) − NPV(−δ)] / NPV(0) / (2δ)
  // 临界点（线性估算）= −NPV(0) / ([NPV(+δ) − NPV(−δ)] / (2δ))
  // -------------------------------------------------------------------------
  // 按因素同比例缩放参数（返回新对象，不修改入参）；页面“单因素试算”与敏感性分析共用
  function perturbInput(input, factor, k) {
    var p = clone(input);
    if (factor === 'investment') {
      p.investment.building.mainPrice *= k;
      p.investment.building.auxPrice *= k;
      p.investment.equipment.main *= k;
      p.investment.equipment.aux *= k;
      p.investment.other.land *= k;
      p.investment.other.startup *= k;
      p.investment.other.patent *= k;
    } else if (factor === 'revenue') {
      p.revenueTax.productPrice *= k;
    } else if (factor === 'operatingCost') {
      p.cost.unitMaterial *= k;
      p.cost.unitFuel *= k;
      p.cost.wagePerPerson *= k;
      p.cost.repairRate *= k;
    }
    return p;
  }

  function perturbedNpv(input, factor, k) {
    return computeCore(perturbInput(input, factor, k)).ind.all_post.npv;
  }

  function computeSensitivity(input, baseResult) {
    var d = input.sensitivity && isNum(input.sensitivity.delta) ? input.sensitivity.delta : 0.10;
    var defs = [
      { key: 'revenue', label: '营业收入' },
      { key: 'operatingCost', label: '经营成本' },
      { key: 'investment', label: '建设投资' }
    ];
    var base = baseResult.ind.all_post.npv;
    var rows = defs.map(function (def) {
      var plus, minus;
      try { plus = perturbedNpv(input, def.key, 1 + d); minus = perturbedNpv(input, def.key, 1 - d); }
      catch (e) { plus = NaN; minus = NaN; }
      var slope = (plus - minus) / (2 * d);
      // 敏感度系数以基准 NPV 为分母：基准 NPV ≤ 0 时失去意义，记为空（不适用）
      var coef = base > 0 ? (plus - minus) / base / (2 * d) : null;
      var critical = slope !== 0 ? -base / slope : null;
      return {
        key: def.key, label: def.label, minus: minus, plus: plus, base: base,
        coef: coef, critical: critical
      };
    }).filter(function (row) { return isNum(row.minus) && isNum(row.plus); });
    rows.forEach(function (row) { row.absCoef = row.coef === null ? -1 : Math.abs(row.coef); });
    var sorted = rows.slice().sort(function (x, y) { return y.absCoef - x.absCoef; });
    sorted.forEach(function (row, i) { row.rank = i + 1; });
    return {
      delta: d,
      indicatorLabel: '全部投资·所得税后净现值（NPV，万元）',
      base: base,
      rows: rows,
      order: sorted.map(function (r) { return r.key; })
    };
  }

  function compute(input) {
    var R = computeCore(input);
    R.sensitivity = computeSensitivity(input, R);
    return R;
  }

  return {
    version: '1.0.0',
    compute: compute,
    validate: validate,
    syncArrayLengths: syncArrayLengths,
    npv: npv,
    irr: irr,
    payback: payback,
    discountedPayback: discountedPayback,
    indicator: indicator,
    clone: clone,
    getByPath: getByPath,
    perturbInput: perturbInput
  };
});
