/*
 * 示例数据：取自课程案例《项目融资后财务分析报表—案例（最终稿820）.xls》
 * （与《20261124.xls》核心数据一致）「基础数据」表。
 * 金额单位：万元；比率类参数以小数存储（0.10 = 10%）。
 */
(function (root) {
  'use strict';
  var example = {
    meta: {
      name: '某新建工业项目（课程案例）',
      source: '项目融资后财务分析报表—案例（最终稿820）.xls / 20261124.xls',
      unit: '万元',
      note: '建设期 2 年、运营期 4 年；第 3 年负荷 60%、第 4 年 80%、第 5—6 年 100%。'
    },
    general: {
      constructionYears: 2,
      operationYears: 4,
      loads: [0.6, 0.8, 1.0, 1.0],
      benchmarkRate: 0.10,
      benchmarkPaybackStatic: 5.0,
      benchmarkPaybackDynamic: 5.7
    },
    investment: {
      installRate: 0.10,
      transportRate: 0.0,
      basicReserveRate: 0.10,
      priceReserveRate: 0.10,
      building: { mainQty: 100, mainPrice: 10, auxQty: 100, auxPrice: 10 },
      equipment: { main: 200, aux: 200 },
      other: { land: 2000, startup: 800, patent: 0 }
    },
    financing: {
      investmentShares: [0.5, 0.5],
      loanShares: [0.4, 0.4],
      longRate: 0.05,
      wcLoanRatio: 0.70,
      wcRate: 0.04,
      repayMethod: 'equalPrincipal'
    },
    depreciation: {
      buildingYears: 10,
      buildingSalvage: 0.10,
      equipYears: 10,
      equipSalvage: 0.10,
      landYears: 10,
      intangibleYears: 4,
      otherAmortYears: 4
    },
    cost: {
      designOutput: 100,
      unitMaterial: 60,
      unitFuel: 3,
      employees: 100,
      wagePerPerson: 10,
      repairRate: 0.20,
      otherCostRate: 0.05,
      wcDays: { receivable: 60, material: 30, fuel: 30, wip: 20, finished: 30, cash: 30, payable: 60 }
    },
    revenueTax: {
      productPrice: 140,
      vatRate: 0.17,
      cityTaxRate: 0.04,
      eduSurchargeRate: 0.02,
      incomeTaxRate: 0.25,
      surplusReserveRate: 0.10,
      surplusWelfareRate: 0.10
    },
    sensitivity: {
      delta: 0.10
    }
  };

  if (typeof module === 'object' && module.exports) { module.exports = example; }
  if (root) { root.FinEvalExample = example; }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
