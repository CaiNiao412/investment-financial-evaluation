/*
 * 图表模块（纯函数，返回 SVG 字符串，不依赖任何外部库）
 *   FinEvalCharts.cashFlowSVG(opts)  → 年度现金流量柱状图 + 累计净现金流量折线
 *   FinEvalCharts.sensitivitySVG(opts) → 敏感性分析条形图
 * 交互：每个数据列/行带 tabindex 与 data-tip 属性，由页面统一绑定悬停/聚焦提示。
 */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmt(v, d) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: d === undefined ? 2 : d, maximumFractionDigits: d === undefined ? 2 : d });
  }

  function niceStep(span, count) {
    var raw = span / Math.max(1, count);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    return mult * mag;
  }

  function ticksBetween(lo, hi, step) {
    var out = [];
    var first = Math.ceil(lo / step - 1e-9) * step;
    for (var v = first; v <= hi + step * 1e-6; v += step) out.push(Math.round(v * 1e9) / 1e9);
    return out;
  }

  function axisFmt(v) {
    if (Math.abs(v) >= 1e6) return (v / 1e4).toLocaleString('zh-CN', { maximumFractionDigits: 0 }) + '万';
    return Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }

  // -------------------------------------------------------------------------
  // 年度现金流量图
  // opts: { ncf:[], cum:[], tips:[], aria:[]?, bandLabels:{build:'', op:''}, B, unit:'万元' }
  // -------------------------------------------------------------------------
  function cashFlowSVG(o) {
    var W = 820, H = 356;
    var m = { l: 74, r: 22, t: 40, b: 60 };
    var N = o.ncf.length - 1, B = o.B;
    var pw = W - m.l - m.r, ph = H - m.t - m.b;
    var lo = 0, hi = 0, t;
    for (t = 0; t <= N; t++) {
      lo = Math.min(lo, o.ncf[t], o.cum[t]);
      hi = Math.max(hi, o.ncf[t], o.cum[t]);
    }
    if (hi === lo) hi = lo + 1;
    var span = hi - lo;
    var step = niceStep(span * 1.18, 6);
    var yMin = Math.floor((lo - span * 0.06) / step) * step;
    var yMax = Math.ceil((hi + span * 0.12) / step) * step;
    if (yMax === yMin) yMax = yMin + step;
    function y(v) { return m.t + (yMax - v) / (yMax - yMin) * ph; }
    var colW = pw / (N + 1);
    function cx(k) { return m.l + colW * (k + 0.5); }
    var y0 = y(0);
    var out = [];
    out.push('<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="' + esc(o.title || '年度现金流量图') + '" preserveAspectRatio="xMidYMid meet">');

    // 阶段底色（建设期 / 运营期）
    var xB = m.l + B * colW;
    out.push('<rect x="' + m.l + '" y="' + m.t + '" width="' + (B * colW) + '" height="' + ph + '" fill="#fef3c7" opacity="0.42"></rect>');
    out.push('<rect x="' + xB + '" y="' + m.t + '" width="' + (pw - B * colW) + '" height="' + ph + '" fill="#ccfbf1" opacity="0.30"></rect>');
    out.push('<text x="' + (m.l + B * colW / 2) + '" y="' + (m.t - 22) + '" text-anchor="middle" class="cf-band">' + esc(o.bandBuild || '建设期') + '</text>');
    out.push('<text x="' + (xB + (pw - B * colW) / 2) + '" y="' + (m.t - 22) + '" text-anchor="middle" class="cf-band cf-band-op">' + esc(o.bandOp || '运营期') + '</text>');
    out.push('<text x="' + m.l + '" y="' + (m.t - 22) + '" text-anchor="end" class="cf-unit">金额（' + esc(o.unit || '万元') + '）</text>');

    // 横向网格与 Y 轴刻度
    var ticks = ticksBetween(yMin, yMax, step);
    ticks.forEach(function (tv) {
      var yy = y(tv);
      out.push('<line x1="' + m.l + '" y1="' + yy + '" x2="' + (m.l + pw) + '" y2="' + yy + '" class="cf-grid' + (Math.abs(tv) < 1e-9 ? ' cf-grid-zero-axis' : '') + '"></line>');
      out.push('<text x="' + (m.l - 8) + '" y="' + (yy + 3.5) + '" text-anchor="end" class="cf-tick">' + esc(axisFmt(tv)) + '</text>');
    });

    // 累计净现金流量折线
    var pts = [];
    for (t = 0; t <= N; t++) pts.push(cx(t).toFixed(2) + ',' + y(o.cum[t]).toFixed(2));
    out.push('<polyline points="' + pts.join(' ') + '" fill="none" stroke="#1d4ed8" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"></polyline>');

    // 柱体与交互列
    var bw = Math.min(colW * 0.54, 46);
    var showVal = (N + 1) <= 10;
    for (t = 0; t <= N; t++) {
      var v = o.ncf[t];
      var xL = m.l + t * colW;
      var tip = o.tips && o.tips[t] ? o.tips[t] : '';
      var aria = o.aria && o.aria[t] ? o.aria[t] : tip.replace(/\n/g, '；');
      out.push('<g class="cf-col" tabindex="0" role="listitem" aria-label="' + esc(aria) + '" data-tip="' + esc(tip) + '">');
      out.push('<rect x="' + xL + '" y="' + m.t + '" width="' + colW + '" height="' + ph + '" class="cf-hit"></rect>');
      out.push('<rect x="' + (xL + 1) + '" y="' + m.t + '" width="' + (colW - 2) + '" height="' + ph + '" class="cf-hi"></rect>');
      var bx = cx(t) - bw / 2;
      if (Math.abs(v) > 1e-9) {
        var by = v >= 0 ? y(v) : y0;
        var bh = Math.abs(y(v) - y0);
        out.push('<rect x="' + bx.toFixed(2) + '" y="' + by.toFixed(2) + '" width="' + bw.toFixed(2) + '" height="' + Math.max(bh, 1).toFixed(2) + '" rx="2.5" class="' + (v >= 0 ? 'cf-pos' : 'cf-neg') + '"></rect>');
        if (showVal) {
          var vy = v >= 0 ? (y(v) - 5) : (y(v) + 12);
          out.push('<text x="' + cx(t) + '" y="' + vy + '" text-anchor="middle" class="cf-val' + (v < 0 ? ' is-neg' : '') + '">' + esc(fmt(v, 0)) + '</text>');
        }
      }
      // 累计点
      out.push('<circle cx="' + cx(t) + '" cy="' + y(o.cum[t]).toFixed(2) + '" r="3.3" class="cf-dot"></circle>');
      out.push('</g>');
    }

    // X 轴时点标签
    var labelStep = (N + 1) > 15 ? Math.ceil((N + 1) / 12) : 1;
    for (t = 0; t <= N; t++) {
      if (t % labelStep !== 0 && t !== N) continue;
      var lb = o.labels && o.labels[t] ? o.labels[t] : { top: 't=' + t, sub: '' };
      out.push('<text x="' + cx(t) + '" y="' + (m.t + ph + 17) + '" text-anchor="middle" class="cf-xlab">' + esc(lb.top) + '</text>');
      if (lb.sub && labelStep === 1) {
        out.push('<text x="' + cx(t) + '" y="' + (m.t + ph + 31) + '" text-anchor="middle" class="cf-xsub">' + esc(lb.sub) + '</text>');
      }
    }
    out.push('<line x1="' + m.l + '" y1="' + (m.t + ph) + '" x2="' + (m.l + pw) + '" y2="' + (m.t + ph) + '" class="cf-axis"></line>');
    out.push('</svg>');
    return out.join('');
  }

  // -------------------------------------------------------------------------
  // 敏感性分析图
  // opts: { rows: [{label, coef, critical, plus, minus, base, delta, rank, tip, aria}], axisNote }
  // -------------------------------------------------------------------------
  function sensitivitySVG(o) {
    var rows = o.rows || [];
    var valid = rows.filter(function (r) { return r.coef !== null && isFinite(r.coef); });
    if (!valid.length) {
      return '<div class="chart-empty">基准 NPV ≤ 0 时敏感度系数（以基准 NPV 为分母）不适用。可调整参数使基准 NPV 为正后再观察敏感性；临界点仍可在下方敏感性分析表中查看。</div>';
    }
    var n = rows.length;
    var W = 820, rowH = 46, top = 14, bottom = 40;
    var H = top + n * rowH + bottom;
    var bx0 = 112, bx1 = 618;                  // 条形区
    var zero = (bx0 + bx1) / 2, half = (bx1 - bx0) / 2;
    var maxAbs = 0;
    valid.forEach(function (r) { maxAbs = Math.max(maxAbs, Math.abs(r.coef)); });
    var step = niceStep(maxAbs * 2.1, 4);
    var axisMax = Math.ceil(maxAbs * 1.05 / step) * step;
    var out = [];
    out.push('<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart-svg" role="img" aria-label="敏感性分析图" preserveAspectRatio="xMidYMid meet">');
    // 竖向刻度网格
    var tk = ticksBetween(-axisMax, axisMax, step);
    tk.forEach(function (tv) {
      var x = zero + tv / axisMax * half;
      out.push('<line x1="' + x.toFixed(1) + '" y1="' + top + '" x2="' + x.toFixed(1) + '" y2="' + (top + n * rowH) + '" class="' + (Math.abs(tv) < 1e-9 ? 'sens-zero' : 'sens-grid') + '"></line>');
      out.push('<text x="' + x.toFixed(1) + '" y="' + (top + n * rowH + 18) + '" text-anchor="middle" class="cf-tick">' + esc(Number(tv).toLocaleString('zh-CN', { maximumFractionDigits: 2 })) + '</text>');
    });
    out.push('<text x="' + zero + '" y="' + (top + n * rowH + 34) + '" text-anchor="middle" class="cf-xsub">敏感度系数 S（0 右侧：同向变动；0 左侧：反向变动）</text>');
    rows.forEach(function (r, i) {
      var cy = top + i * rowH + rowH / 2;
      var has = r.coef !== null && isFinite(r.coef);
      out.push('<g class="sens-row" tabindex="0" role="listitem" aria-label="' + esc(r.aria || r.tip || r.label) + '" data-tip="' + esc(r.tip || '') + '">');
      out.push('<rect x="0" y="' + (top + i * rowH) + '" width="' + W + '" height="' + rowH + '" class="sens-hit"></rect>');
      out.push('<text x="8" y="' + (cy + 4.5) + '" class="sens-label">' + esc((r.rank || i + 1) + '. ' + r.label) + '</text>');
      if (has) {
        var len = Math.abs(r.coef) / axisMax * half;
        var xFrom = r.coef >= 0 ? zero : zero - len;
        out.push('<rect x="' + xFrom.toFixed(1) + '" y="' + (cy - 10) + '" width="' + Math.max(len, 1.5).toFixed(1) + '" height="20" rx="3" class="' + (r.coef >= 0 ? 'sens-pos' : 'sens-neg') + '"></rect>');
        out.push('<text x="' + (bx1 + 12) + '" y="' + (cy - 2) + '" class="sens-val ' + (r.coef >= 0 ? 'is-pos' : 'is-neg') + '">S = ' + (r.coef >= 0 ? '+' : '') + r.coef.toFixed(4) + '</text>');
        out.push('<text x="' + (bx1 + 12) + '" y="' + (cy + 13) + '" class="sens-sub">临界点 ' + (r.critical === null || !isFinite(r.critical) ? '—' : (r.critical >= 0 ? '+' : '') + (r.critical * 100).toFixed(2) + '%') + '</text>');
      } else {
        out.push('<text x="' + (zero - 6) + '" y="' + (cy + 4) + '" text-anchor="end" class="sens-sub">基准 NPV ≤ 0，S 不适用</text>');
        out.push('<text x="' + (bx1 + 12) + '" y="' + (cy + 4) + '" class="sens-sub">临界点 ' + (r.critical === null || !isFinite(r.critical) ? '—' : (r.critical >= 0 ? '+' : '') + (r.critical * 100).toFixed(2) + '%') + '</text>');
      }
      out.push('</g>');
    });
    out.push('</svg>');
    return out.join('');
  }

  var api = { cashFlowSVG: cashFlowSVG, sensitivitySVG: sensitivitySVG, niceStep: niceStep };
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  if (root) { root.FinEvalCharts = api; }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
