/** Nhật ký thời gian & toggle cache Redis dùng chung (so sánh hiệu năng). */
(function (global) {
  'use strict';

  var MAX = 40;

  function roundMs(n) {
    return Math.round(n * 10) / 10;
  }

  function useRedisCache() {
    var el = document.getElementById('useRedis');
    if (el) return el.checked;
    var lab = document.getElementById('cache');
    return lab ? lab.checked : true;
  }

  function syncLabCheckbox() {
    var top = document.getElementById('useRedis');
    var lab = document.getElementById('cache');
    if (top && lab) lab.checked = top.checked;
  }

  function cell(text, className) {
    var td = document.createElement('td');
    if (className) td.className = className;
    td.textContent = text == null || text === '' ? '—' : text;
    return td;
  }

  function log(label, info) {
    var tb = document.getElementById('perfLog');
    if (!tb) return;
    var tr = document.createElement('tr');
    var t = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (info.ok === false) tr.className = 'fail';
    else if (info.source === 'redis') tr.className = 'hit';

    var cacheCol = info.cache_status || '—';
    if (info.ok === false && info.extra) cacheCol = String(info.extra);

    tr.appendChild(cell(t, 'perf-time'));
    tr.appendChild(cell(label, 'perf-label'));
    tr.appendChild(cell(info.clientMs != null ? roundMs(info.clientMs) + ' ms' : null, 'perf-num'));
    tr.appendChild(cell(info.serverMs != null ? info.serverMs + ' ms' : null, 'perf-num'));
    tr.appendChild(cell(info.source, 'perf-src'));
    tr.appendChild(cell(cacheCol, 'perf-cache'));

    tb.insertBefore(tr, tb.firstChild);
    while (tb.children.length > MAX) tb.removeChild(tb.lastChild);
  }

  async function fetchJson(label, url, options) {
    options = options || {};
    var t0 = performance.now();
    var res = await fetch(url, options);
    var clientMs = performance.now() - t0;
    var data = await res.json().catch(function () {
      return { error: 'Phản hồi không phải JSON' };
    });
    log(label, {
      clientMs: clientMs,
      serverMs: data.ms,
      source: data.source,
      cache_status: data.cache_status,
      ok: res.ok,
      extra: res.ok ? '' : (data.detail || 'HTTP ' + res.status),
    });
    return { res: res, data: data, clientMs: clientMs };
  }

  function clearLog() {
    var tb = document.getElementById('perfLog');
    if (tb) tb.innerHTML = '';
  }

  function perfSummary(data, clientMs) {
    var p = [];
    if (data && data.ms != null) p.push('server ' + data.ms + ' ms');
    if (clientMs != null) p.push('client ' + roundMs(clientMs) + ' ms');
    if (data && data.source) p.push('nguồn: ' + data.source);
    if (data && data.cache_status) p.push('cache: ' + data.cache_status);
    return p.join(' · ');
  }

  global.BankPerf = {
    useRedisCache: useRedisCache,
    syncLabCheckbox: syncLabCheckbox,
    log: log,
    fetchJson: fetchJson,
    clearLog: clearLog,
    perfSummary: perfSummary,
    roundMs: roundMs,
  };

  document.addEventListener('DOMContentLoaded', function () {
    var top = document.getElementById('useRedis');
    var clr = document.getElementById('clearPerf');
    if (top) {
      top.addEventListener('change', function () {
        syncLabCheckbox();
      });
      syncLabCheckbox();
    }
    if (clr) clr.addEventListener('click', clearLog);
  });
})(window);